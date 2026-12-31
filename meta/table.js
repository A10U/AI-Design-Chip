// Turn a spreadsheet table into network inputs. The first five functions are also
// copied into exported apps, so they may only call each other.
(function (root) {
  'use strict';
  // Spreadsheets often save CSV in the system's old code page instead of UTF-8.
  function decode(bytes, language) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      const old = { th: 'windows-874', zh: 'gb18030', ja: 'shift_jis', ko: 'euc-kr' };
      return new TextDecoder(old[language.slice(0, 2)] || 'windows-1252').decode(bytes);
    }
  }
  // Comma, semicolon or tab separated text, as saved or copied from a spreadsheet.
  function parse(text) {
    text = text.replace(/\r\n?/g, '\n');
    // A title above the table may have no separators.
    const line =
      text
        .replace(/"[^"]*"/g, '')
        .split('\n')
        .find((s) => /[\t;,]/.test(s)) || '';
    const count = (c) => line.split(c).length;
    const mark = ['\t', ';', ','].reduce((a, b) => (count(b) > count(a) ? b : a));
    const rows = [[]];
    let cell = '',
      quoted = false;
    // Dashes, other signs for "no value" and spreadsheet errors are blanks.
    const none = /^(-|\?|na|#?n\/a|nan|null|#(div\/0|ref|value|num|null)!|#name\?)$/i;
    const push = () => {
      cell = cell.trim();
      rows.at(-1).push(none.test(cell) ? '' : cell);
      cell = '';
    };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') cell += text[i++];
        else quoted = false;
      } else if (c === '"' && !cell.trim()) {
        quoted = true;
        cell = '';
      } else if (c === mark) push();
      else if (c === '\n') {
        push();
        rows.push([]);
      } else cell += c;
    }
    push();
    return rows.filter((row) => row.some(Boolean));
  }
  // Copied cells keep their currency or percent sign.
  function toNumber(s) {
    const bare = s.replace(/^([+-]?)[$€£¥￥₩฿]\s*|\s*%$/g, '$1'),
      n = Number(/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(bare) ? bare.replace(/,/g, '') : bare || NaN);
    return Number.isFinite(n) ? n : NaN;
  }
  // Titles may stand above the table, so look for names in the first row that fills more
  // than half of it, then in the very first row. Most texts in a row of names never come
  // back as values further down. Names can be numbers too, such as years or questions.
  function read(text) {
    const cells = parse(text);
    if (!cells.length) return { names: [], rows: [] };
    const length = cells.reduce((n, row) => Math.max(n, row.length), 0),
      full = cells.findIndex((row) => row.filter(Boolean).length > length / 2);
    const top = [Math.max(0, full), 0].find((at) => {
      const texts = cells[at].flatMap((s, i) => (s && Number.isNaN(toNumber(s)) ? [i] : [])),
        repeated = texts.filter((i) => cells.some((row, k) => k > at && row[i] === cells[at][i]));
      return texts.length > 2 * repeated.length;
    });
    const start = top === undefined ? 0 : top + 1,
      seen = new Set();
    const names = Array.from({ length }, (_, i) => {
      // With two rows of names, a blank in the lower one takes the name above it.
      const base = cells.slice(0, start).reduce((name, row) => row[i] || name, '') || String(i + 1);
      let name = base;
      for (let k = 2; seen.has(name); k++) name = base + ' (' + k + ')';
      seen.add(name);
      return name;
    });
    return { names, rows: cells.slice(start).map((row) => names.map((_, i) => row[i] || '')) };
  }
  // Numbers are centred and scaled, each choice gets its own 0 or 1 input, and
  // blanks stay 0, which is the average. Unused inputs are 0 as well.
  function encode(columns, values, size) {
    const out = columns.flatMap((c, i) => {
      const v = values[i];
      if (c.choices) return c.choices.map((x) => Number(x === v));
      return v === null ? 0 : Math.max(-4, Math.min(4, (v - c.mean) / c.sd));
    });
    return [...out, ...Array(size - out.length).fill(0)];
  }

  const maxInputs = 64,
    maxChoices = 12,
    maxClasses = 10,
    minPerClass = 5,
    minRows = 30,
    maxRows = 3000;
  // What each column can be used for, or why it cannot.
  function inspect({ names, rows }) {
    return names.map((name, i) => {
      const cells = rows.map((row) => row[i]).filter(Boolean),
        count = new Set(cells).size,
        bad = cells.filter((s) => Number.isNaN(toNumber(s))),
        numbers = cells.map(toNumber).filter((n) => !Number.isNaN(n)),
        step = numbers[1] - numbers[0],
        // Row numbers, and codes that only ever rise, say more about the order of the
        // file than about the row, and a new row is always outside their range.
        serial = (v, k) => Number.isInteger(v) && (!k || (v - numbers[k - 1]) * step > 0);
      let kind = bad.length ? 'mixed' : 'number';
      if (count < 2) kind = 'constant';
      else if (bad.length && count <= 20) kind = 'choice';
      else if (bad.length > cells.length / 5) kind = 'text';
      else if (numbers.length >= minRows && numbers.every(serial)) kind = 'index';
      return { name, kind, count, bad: bad[0] };
    });
  }
  // Columns to use unless the user says otherwise. A few texts among numbers count as blanks.
  const usable = (c) => ['number', 'mixed', 'choice'].includes(c.kind);
  const width = (c) => (c.kind === 'choice' ? Math.min(maxChoices, c.count) : 1);
  function build(name, { names, rows }, columns, answer, used) {
    const fail = (code, ...values) => {
      throw Object.assign(Error(code), { values });
    };
    const known = rows.filter((row) => row[answer]);
    const total = new Map();
    for (const row of known) total.set(row[answer], (total.get(row[answer]) || 0) + 1);
    if (total.size > maxClasses) fail('many-classes', total.size);
    if (total.size < 2) fail('few-classes');
    if (known.length < minRows) fail('few-rows', known.length);
    for (const [c, n] of total) if (n < minPerClass) fail('small-class', c, n);
    if (!used.length) fail('no-inputs');
    const inputs = used.reduce((sum, i) => sum + width(columns[i]), 0);
    if (inputs > maxInputs) fail('many-inputs', inputs);
    // Sorting makes the class order independent of the order in the file.
    const classes = [...total.keys()].sort((a, b) => toNumber(a) - toNumber(b) || (a < b ? -1 : 1));
    // Large files: keep an even sample of every class.
    const seen = new Map();
    const kept = known.filter((row) => {
      const n = seen.get(row[answer]) || 0,
        share = Math.min(1, Math.max(maxRows / known.length, minPerClass / total.get(row[answer])));
      seen.set(row[answer], n + 1);
      return Math.floor((n + 1) * share) > Math.floor(n * share);
    });
    const kind = (i) => (columns[i].kind === 'choice' ? 'choice' : 'number');
    const value = (s, i) => {
      if (kind(i) === 'choice') return s || null;
      return Number.isNaN(toNumber(s)) ? null : toNumber(s);
    };
    return {
      name,
      answer: names[answer],
      classes,
      columns: used.map((i) => ({ name: names[i], kind: kind(i) })),
      rows: kept.map((row) => [...used.map((i) => value(row[i], i)), classes.indexOf(row[answer])]),
    };
  }
  // Saved experiments come from outside, so check them before use.
  function check(t) {
    const text = (s) => typeof s === 'string' && s.length > 0 && s.length < 1000;
    const list = (xs, low, high, test) =>
      Array.isArray(xs) && xs.length >= low && xs.length <= high && xs.every(test);
    const ok =
      t &&
      text(t.name) &&
      text(t.answer) &&
      list(t.classes, 2, maxClasses, text) &&
      list(t.columns, 1, maxInputs, (c) => text(c.name) && ['number', 'choice'].includes(c.kind)) &&
      list(t.rows, minRows, maxRows + maxClasses * minPerClass, (row) =>
        list(row, t.columns.length + 1, t.columns.length + 1, (v, i) => {
          if (i === t.columns.length) return Number.isInteger(v) && t.classes[v] !== undefined;
          return v === null || (t.columns[i].kind === 'number' ? Number.isFinite(v) : text(v));
        }),
      );
    if (!ok) throw Error('Invalid table');
    return t;
  }
  // Hold out a fifth of every class for testing and another fifth for choosing
  // designs. Averages, ranges and choices are learned from training rows only.
  function split(table, r) {
    const { columns, classes, rows } = check(table);
    const parts = [[], [], []];
    classes.forEach((_, label) => {
      const own = rows.filter((row) => row.at(-1) === label);
      for (let i = own.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [own[i], own[j]] = [own[j], own[i]];
      }
      const held = Math.max(1, Math.round(own.length / 5)),
        end = held + Math.max(2, held);
      [own.slice(0, held), own.slice(held, end), own.slice(end)].forEach((part, p) =>
        // Spread every class evenly, because validation is later cut in half.
        part.forEach((row, i) => parts[p].push({ row, at: (i + 0.5) / part.length })),
      );
    });
    const [test, validation, train] = parts.map((part) =>
      part.sort((a, b) => a.at - b.at || a.row.at(-1) - b.row.at(-1)).map((x) => x.row),
    );
    const coded = columns.map(({ name, kind }, i) => {
      const values = train.map((row) => row[i]).filter((v) => v !== null);
      if (kind === 'choice') {
        const count = new Map();
        for (const v of values) count.set(v, (count.get(v) || 0) + 1);
        // One or two examples are noise. Rare choices count as unknown.
        const common = [...count]
          .filter(([, n]) => n > 2)
          .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
        return { name, choices: common.slice(0, maxChoices).map(([v]) => v) };
      }
      const mean = values.reduce((a, b) => a + b, 0) / (values.length || 1),
        sd = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length || 1));
      return {
        name,
        mean,
        // A column that never varies in training must not move the answer later.
        sd: sd || 1e12,
        min: values.length ? Math.min(...values) : 0,
        max: values.length ? Math.max(...values) : 0,
      };
    });
    const used = coded.reduce((n, c) => n + (c.choices ? c.choices.length : 1), 0);
    // Kernels take up to 10 inputs at once, or 8 at a time.
    const size = used <= 10 ? Math.max(1, used) : 8 * Math.ceil(used / 8);
    const rowsOf = (part) => part.map((row) => ({ label: row.at(-1), v: encode(coded, row, size) }));
    return {
      train: rowsOf(train),
      validation: rowsOf(validation),
      test: rowsOf(test),
      columns: coded,
      size,
      outputs: classes.length === 2 ? 1 : classes.length,
    };
  }
  const api = { decode, parse, toNumber, read, encode, inspect, usable, width, build, split, maxInputs };
  if (typeof module !== 'undefined') module.exports = api;
  else root.SilicaTable = api;
})(globalThis);
