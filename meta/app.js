// A form or drawing pad around one finished model. The same functions run in the
// lab and, copied as text, in the single-file app that a user can hand over.
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined';
  const N = node ? require('./network') : root.SilicaNet;
  const Tables = node ? require('./table') : root.SilicaTable;
  const I = node ? require('../i18n') : root.I18N;
  // Redraw pen strokes like the scanned digits: upright, 20 dots wide, 32 high and
  // 5 thick. Each of the 64 values counts the ink dots in one 4 by 4 block.
  function pixels(strokes) {
    const lines = strokes.flatMap((s) => s.map((p, i) => [s[Math.max(0, i - 1)], p]));
    const long = lines.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) + 1e-9),
      total = long.reduce((a, b) => a + b);
    const middle = (k) => lines.reduce((sum, [a, b], i) => sum + (long[i] * (a[k] + b[k])) / 2, 0) / total;
    const cx = middle(0),
      cy = middle(1);
    let xy = 0,
      yy = 1e-9;
    lines.forEach(([a, b], i) => {
      const x = (a[0] + b[0]) / 2 - cx,
        y = (a[1] + b[1]) / 2 - cy;
      xy += long[i] * x * y;
      yy += long[i] * y * y;
    });
    const lean = Math.max(-1, Math.min(1, xy / yy)),
      upright = lines.map((line) => line.map(([x, y]) => [x - lean * (y - cy), y]));
    const range = (k) => {
      const all = upright.flat().map((p) => p[k]),
        low = all.reduce((a, b) => Math.min(a, b));
      return [low, all.reduce((a, b) => Math.max(a, b)) - low];
    };
    const [left, wide] = range(0),
      [top, high] = range(1);
    // A plain stroke such as 1 must not be stretched into a block.
    const ky = 27 / Math.max(high, wide / 3, 1),
      kx = Math.min(15 / Math.max(wide, 1e-6), 1.5 * ky);
    const drawn = upright.map((line) =>
      line.map(([x, y]) => [16 + (x - left - wide / 2) * kx, 16 + (y - top - high / 2) * ky]),
    );
    const ink = Array(64).fill(0);
    for (let y = 0.5; y < 32; y++)
      for (let x = 0.5; x < 32; x++) {
        const hit = drawn.some(([a, b]) => {
          const dx = b[0] - a[0],
            dy = b[1] - a[1];
          const at = ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1),
            t = Math.max(0, Math.min(1, at));
          return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy) <= 2.5;
        });
        if (hit) ink[8 * (y >> 2) + (x >> 2)]++;
      }
    return ink;
  }
  // The label comes from the exact integer scores, so it always matches the chip.
  function decide(model, input, forward) {
    const out = forward(model.net, input),
      z = out.map((x) => x / model.net.scale / model.soft);
    if (out.length === 1)
      return { label: Number(out[0] >= 0), odds: [1 / (1 + Math.exp(z[0])), 1 / (1 + Math.exp(-z[0]))] };
    const e = z.map((x) => Math.exp(x - Math.max(...z))),
      total = e.reduce((a, b) => a + b);
    return { label: out.indexOf(Math.max(...out)), odds: e.map((x) => x / total) };
  }
  // Build the form or pad inside an element. The lab may swap the model while it
  // keeps searching, so read it again on every refresh.
  function mount(root, model, text, tools) {
    const { forward, encode, read, toNumber, decode, pixels, decide } = tools;
    const { columns, classes, answer } = model();
    const make = (tag, props, ...children) => {
      const el = Object.assign(document.createElement(tag), props);
      el.append(...children);
      return el;
    };
    const fill = (s, ...values) => s.replace(/\{(\d)\}/g, (_, i) => values[i]);
    const percent = (p) => (p > 0.99 ? '>99' : p < 0.01 ? '<1' : Math.round(100 * p)) + '%';
    const short = (x) => String(Number(x.toPrecision(5)));
    const input = make('div', { className: 'tryIn' }),
      output = make('div', { className: 'tryOut' });
    output.setAttribute('role', 'status');
    let look;
    function refresh() {
      const found = look();
      if (!found) return output.replaceChildren(make('p', { textContent: columns ? text.empty : text.draw }));
      const { label, odds } = decide(model(), found.input, forward);
      const top = classes.map((_, i) => i).sort((a, b) => odds[b] - odds[a]);
      output.replaceChildren(
        make('small', { textContent: answer || text.digit }),
        make('strong', { textContent: classes[label] }),
        ...top.slice(0, 3).map((i) => {
          const bar = make('i');
          bar.style.width = 100 * odds[i] + '%';
          const name = make('span', { textContent: classes[i] });
          return make('div', {}, name, make('b', {}, bar), make('span', { textContent: percent(odds[i]) }));
        }),
        ...found.notes.map((note) => make('p', { textContent: note })),
      );
    }
    function form() {
      const values = (cells) =>
        columns.map((c, i) => {
          if (c.choices) return cells[i] || null;
          const n = toNumber(cells[i]);
          return Number.isNaN(n) ? null : n;
        });
      const outside = (c, v) => !c.choices && v !== null && (v < c.min || v > c.max);
      const fields = columns.map((c) =>
        c.choices
          ? make(
              'select',
              {},
              ...['', ...c.choices].map((v) => make('option', { value: v, textContent: v || '–' })),
            )
          : make('input', { type: 'number', step: 'any', placeholder: short(c.min) + ' – ' + short(c.max) }),
      );
      input.append(...columns.map((c, i) => make('label', { textContent: c.name }, fields[i])));
      input.oninput = refresh;
      look = () => {
        const v = values(fields.map((f) => f.value));
        if (v.every((x) => x === null)) return null;
        const notes = columns
          .filter((c, i) => outside(c, v[i]))
          .map((c) => fill(text.outside, c.name, short(c.min), short(c.max)));
        if (v.includes(null)) notes.push(text.blank);
        return { input: encode(columns, v, model().size), notes };
      };
      // Predict a whole file and hand it back with three more columns.
      const status = make('span', { className: 'tryStatus' });
      status.setAttribute('role', 'status');
      const file = make('input', { type: 'file', accept: '.csv,.tsv,.txt', hidden: true });
      file.onchange = async () => {
        const source = file.files[0];
        if (!source) return;
        const bytes = new Uint8Array(await source.arrayBuffer());
        const { names, rows } = read(decode(bytes, document.documentElement.lang));
        file.value = '';
        const where = columns.map((c) => names.indexOf(c.name)),
          lost = where.indexOf(-1);
        if (lost >= 0) return (status.textContent = fill(text.missing, columns[lost].name));
        let done = 0,
          odd = 0;
        const lines = rows.map((row) => {
          const v = values(where.map((k) => row[k])),
            check = columns.filter((c, i) =>
              c.choices ? !c.choices.includes(v[i]) : v[i] === null || outside(c, v[i]),
            ),
            note = check.map((c) => c.name).join('; ');
          odd += Number(check.length > 0);
          if (v.every((x) => x === null)) return [...row, '', '', note];
          done++;
          const { label, odds } = decide(model(), encode(columns, v, model().size), forward);
          return [...row, classes[label], percent(odds[label]), note];
        });
        const quote = (s) => (/[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
        const csv = [[...names, answer + ' (AI)', text.confidence, text.check], ...lines]
          .map((row) => row.map(quote).join(','))
          .join('\r\n');
        const name = source.name.replace(/\.\w+$/, '') + '-AI.csv';
        // The mark at the start lets Excel recognise UTF-8.
        const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
        make('a', { href: url, download: name }).click();
        setTimeout(() => URL.revokeObjectURL(url), 3000);
        status.textContent = fill(text.saved, done, name) + (odd ? ' · ' + fill(text.odd, odd) : '');
      };
      const button = make('button', { type: 'button', textContent: text.batch, onclick: () => file.click() });
      return [make('div', { className: 'tryFile' }, button, file, status)];
    }
    function pad() {
      const size = 480;
      let strokes = [];
      const board = make('canvas', { width: size, height: size, className: 'tryPad' }),
        seen = make('canvas', { width: 8, height: 8, className: 'trySeen' }),
        ctx = board.getContext('2d'),
        small = seen.getContext('2d');
      board.setAttribute('role', 'img');
      board.setAttribute('aria-label', text.pad);
      const at = (e) => {
        const box = board.getBoundingClientRect();
        return [((e.clientX - box.left) * size) / box.width, ((e.clientY - box.top) * size) / box.height];
      };
      look = () => {
        small.clearRect(0, 0, 8, 8);
        if (!strokes.length) return null;
        const ink = pixels(strokes);
        ink.forEach((v, i) => {
          small.fillStyle = 'rgba(43,35,100,' + v / 16 + ')';
          small.fillRect(i % 8, i >> 3, 1, 1);
        });
        return { input: ink.map((v) => v / 16), notes: [] };
      };
      function draw() {
        ctx.clearRect(0, 0, size, size);
        ctx.lineWidth = 32;
        ctx.lineCap = ctx.lineJoin = 'round';
        ctx.strokeStyle = '#2b2364';
        for (const s of strokes) {
          ctx.beginPath();
          ctx.moveTo(...s[0]);
          for (const p of s) ctx.lineTo(...p);
          ctx.stroke();
        }
        refresh();
      }
      board.onpointerdown = (e) => {
        if (!e.isPrimary) return;
        board.setPointerCapture(e.pointerId);
        strokes.push([at(e)]);
        draw();
      };
      board.onpointermove = (e) => {
        if (!e.isPrimary || !board.hasPointerCapture(e.pointerId)) return;
        strokes.at(-1).push(at(e));
        draw();
      };
      const clear = () => {
        strokes = [];
        draw();
      };
      const again = make('button', { type: 'button', textContent: text.clear, onclick: clear }),
        caption = make('span', { textContent: text.seen });
      input.append(board, make('div', { className: 'tryFile' }, again, seen, caption));
      return [];
    }
    const extra = columns ? form() : pad();
    root.className = columns ? 'tryModel' : 'tryModel tryDraw';
    root.replaceChildren(input, output, ...extra);
    refresh();
    return refresh;
  }

  const labels = {
    draw: 'วาดตัวเลขหนึ่งตัวในกรอบ',
    pad: 'พื้นที่วาดตัวเลข',
    clear: 'ล้างแล้ววาดใหม่',
    seen: 'ภาพที่ AI เห็น',
    digit: 'ตัวเลขที่อ่านได้',
    empty: 'กรอกค่าเพื่อดูคำตอบ',
    blank: 'ช่องที่เว้นว่างถือว่าไม่ทราบค่า คำตอบอาจแม่นน้อยลง',
    outside: '{0} อยู่นอกช่วงที่ AI เคยเรียน ({1} ถึง {2}) คำตอบอาจเชื่อถือไม่ได้',
    batch: 'ทายทั้งไฟล์ CSV',
    missing: 'ไฟล์นี้ไม่มีคอลัมน์ “{0}”',
    saved: 'ทายแล้ว {0} แถว บันทึกเป็น {1}',
    odd: '{0} แถวมีค่าว่างหรือค่าที่ AI ไม่เคยเรียน ควรตรวจซ้ำ',
    confidence: 'ความมั่นใจ',
    check: 'ค่าที่ควรตรวจ',
    tableTitle: 'ทาย {0}',
    drawTitle: 'วาดตัวเลขให้ AI อ่าน',
    tested: 'ทายถูก {0} จาก {1} ตัวอย่างที่ไม่ได้ใช้ฝึก',
    local: 'ทำงานในเครื่องนี้ ไม่ส่งข้อมูลออกไปไหน สร้างด้วย Silica',
  };
  const texts = (language) =>
    Object.fromEntries(Object.entries(labels).map(([k, s]) => [k, I.translate(s, language)]));
  const { decode, parse, toNumber, read, encode } = Tables,
    { forward } = N,
    tools = { forward, encode, read, toNumber, decode, pixels, decide };
  const css = `
.tryModel { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); gap: 20px 28px; align-items: start; }
.tryIn { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 13px; }
.tryIn label { font-size: 13px; color: var(--soft); overflow-wrap: anywhere; }
.tryIn input, .tryIn select { display: block; width: 100%; margin-top: 4px; padding: 9px 11px; border: 1px solid #dcdfea; border-radius: 9px; background: white; color: var(--ink); font-size: 16px; font-weight: 500; }
.tryOut { background: #f4f1ff; border-radius: 14px; padding: 18px 20px; min-height: 128px; overflow-wrap: anywhere; }
.tryOut small, .tryOut p { color: var(--soft); font-size: 13px; }
.tryOut p { margin-top: 10px; }
.tryOut > strong { display: block; font-size: 32px; line-height: 1.25; color: var(--purple); margin: 2px 0 12px; }
.tryOut div { display: grid; grid-template-columns: minmax(0, 1fr) 80px 44px; gap: 10px; align-items: center; font-size: 14px; margin-top: 6px; }
.tryOut div span:last-child { text-align: right; font-variant-numeric: tabular-nums; }
.tryOut b { height: 7px; border-radius: 9px; background: #ded6fb; overflow: hidden; }
.tryOut i { display: block; height: 100%; border-radius: 9px; background: var(--purple); }
.tryFile { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; font-size: 13px; color: var(--soft); }
.tryDraw { grid-template-columns: minmax(0, 300px) minmax(0, 1fr); }
.tryDraw .tryIn { display: block; }
.tryDraw .tryFile { margin-top: 12px; }
.tryPad { display: block; width: 100%; aspect-ratio: 1; border: 2px dashed #b9abf7; border-radius: 16px; background: white; touch-action: none; cursor: crosshair; }
.trySeen { width: 40px; height: 40px; border: 1px solid var(--line); border-radius: 6px; image-rendering: pixelated; background: white; }
.tryDraw .tryOut > strong { font-size: 76px; line-height: 1.1; }
@media (max-width: 640px) { .tryModel { grid-template-columns: minmax(0, 1fr); } .tryDraw { justify-items: center; } .tryDraw .tryIn { width: min(300px, 100%); } .tryDraw .tryOut { width: 100%; display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 24px; }
.tryDraw .tryOut small, .tryDraw .tryOut p { grid-column: 1 / -1; } .tryDraw .tryOut > strong { grid-row: 2 / span 3; } }
`;
  // Networks trained on few rows are far too sure of themselves. Divide the scores until
  // the odds fit the validation rows as if one more row had gone wrong, so that a small
  // table can hardly ever support "99% sure". The answer itself never changes.
  function soften(net, rows) {
    const outs = rows.map((row) => N.forward(net, row.v)),
      slip = 1 / (rows.length + 2);
    let best = 1,
      low = Infinity;
    for (let soft = 1; soft < 200; soft *= 1.1) {
      let loss = 0;
      outs.forEach((out, i) => {
        const { odds } = decide({ net, soft }, null, () => out),
          logs = odds.map((p) => Math.log(Math.max(p, 1e-300)));
        loss -= (1 - slip) * logs[rows[i].label] + (slip / logs.length) * logs.reduce((a, b) => a + b);
      });
      if (loss < low) [low, best] = [loss, soft];
    }
    return best;
  }
  // Only what a prediction needs. The rows of a table never leave the lab.
  function pack({ config, data }, best) {
    const { inputScale, scale, weights } = best.net,
      { correct, total } = N.evaluate(best.net, data.test);
    const soft = soften(best.net, data.validation),
      model = { net: { inputScale, scale, weights }, soft, tested: [correct, total] };
    if (config.dataset !== 'table') return { ...model, classes: Array.from('0123456789') };
    const { answer, classes } = config.table;
    return { ...model, answer, classes, columns: data.columns, size: data.size };
  }
  const embed = (x) => JSON.stringify(x).replace(/</g, '\\u003c');
  // A complete page in every language, chosen by the reader's browser.
  function page(model) {
    const all = Object.fromEntries(Object.keys(I.languages).map((id) => [id, texts(id)]));
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Silica</title>
<style>
:root { --ink: #1c2038; --soft: #656d87; --line: #e4e6ef; --purple: #6744e7; }
* { box-sizing: border-box; }
body { margin: 0; padding: 24px 16px; background: #f6f7fb; color: var(--ink); font: 15px/1.55 'Helvetica Neue', Arial, 'Thonburi', 'Leelawadee UI', sans-serif; }
main { max-width: 820px; margin: auto; padding: clamp(18px, 4vw, 34px); background: white; border: 1px solid var(--line); border-radius: 18px; }
h1 { margin: 0 0 4px; font-size: 26px; line-height: 1.3; overflow-wrap: anywhere; }
#tested { margin: 0 0 24px; color: var(--soft); }
button { font: inherit; font-weight: 600; color: white; background: var(--purple); border: 0; border-radius: 9px; padding: 10px 17px; cursor: pointer; }
:focus-visible { outline: 3px solid #ac9aff; }
footer { margin: 18px auto; text-align: center; font-size: 13px; color: var(--soft); }${css}</style>
</head>
<body>
<main><h1></h1><p id="tested"></p><div id="app"></div></main>
<footer></footer>
<script>
const model = ${embed(model)};
const texts = ${embed(all)};
${[forward, decode, parse, toNumber, read, encode, pixels, decide, mount].join('\n')}
const wanted = [new URLSearchParams(location.search).get('lang'), ...navigator.languages];
const language = wanted.map((x) => (x || '').toLowerCase().split('-')[0]).find((x) => texts[x]) || 'en';
const text = texts[language];
document.documentElement.lang = language;
document.querySelector('h1').textContent = document.title = model.answer ? text.tableTitle.replace('{0}', () => model.answer) : text.drawTitle;
document.getElementById('tested').textContent = text.tested.replace('{0}', model.tested[0]).replace('{1}', model.tested[1]);
document.querySelector('footer').textContent = text.local;
mount(document.getElementById('app'), () => model, text, { forward, encode, read, toNumber, decode, pixels, decide });
<\/script>
</body>
</html>
`;
  }
  // The same table model as a plain JavaScript function.
  function library(model) {
    const first = model.columns.find((c) => !c.choices) || model.columns[0],
      example = JSON.stringify({ [first.name]: first.choices ? first.choices[0] : first.min });
    // Names come from the user's file. A line break inside one would end the comment and run the rest.
    const line = (s) => s.replace(/\s+/g, ' ');
    return `// Silica: predict(row) guesses "${line(model.answer)}" from an object of column values.
// Example: predict(${line(example)}). Leave out what you do not know.
const model = ${JSON.stringify(model)};
${[forward, encode, decide].join('\n')}
function predict(row) {
  const values = model.columns.map((c) => {
    const v = row[c.name];
    if (v === undefined || v === null || v === '') return null;
    if (!c.choices && !Number.isFinite(v)) throw Error('Expected a number: ' + c.name);
    return c.choices ? String(v) : v;
  });
  const { label, odds } = decide(model, encode(model.columns, values, model.size), forward);
  return { answer: model.classes[label], confidence: odds[label], odds: Object.fromEntries(model.classes.map((c, i) => [c, odds[i]])) };
}
if (typeof module !== 'undefined') module.exports = { model, predict };
`;
  }
  const api = { pixels, decide, mount, pack, page, library, css, tools, texts };
  if (node) module.exports = api;
  else root.SilicaApp = api;
})(globalThis);
