const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const T = require('./table'),
  N = require('./network'),
  M = require('./search'),
  A = require('./artifacts'),
  App = require('./app'),
  I = require('../i18n'),
  pen = require('./pen'),
  sample = require('./sample');
const clone = (x) => JSON.parse(JSON.stringify(x));
const run = (code, result) => new Function('module', code + '\nreturn ' + result)({});

// Text saved by or copied from spreadsheets.
assert.deepEqual(T.parse('a,b\n"x, ""y""","two\nlines"\r\n 3 ,NA\n\n'), [
  ['a', 'b'],
  ['x, "y"', 'two\nlines'],
  ['3', ''],
]);
assert.deepEqual(T.read('a;b\n1,5;x').rows, [['1,5', 'x']]);
assert.deepEqual(T.read('ชื่อ\tอายุ\nก\t10').names, ['ชื่อ', 'อายุ']);
assert.deepEqual(T.read('1,2\n3,4').names, ['1', '2']);
assert.deepEqual(T.read('name,1,2,grade\nn0,3,4,pass\nn1,5,6,fail').names, ['name', '1', '2', 'grade']);
assert.deepEqual(T.read('name,size,male\nn0,3,male\nn1,4,female').names, ['name', 'size', 'male']);
assert.deepEqual(T.read('n0,5,yes\nn1,6,yes\nn2,7,no').names, ['1', '2', '3']);
assert.deepEqual(T.read('5.1,a\n4.9,a\n6,b').names, ['1', '2']);
assert.deepEqual(T.read('a,a,\n1,2,3').names, ['a', 'a (2)', '3']);
assert.deepEqual(T.read(' \n').rows, []);
// Titles above the table, two rows of names, old Mac line ends, and a file without names.
const plain = 'id,name,score,grade\n7,ก,90,A\n9,ข,45,B';
for (const text of [
  'รายงาน,,,\n,,,\n' + plain,
  'รายงาน,,2567,\n' + plain,
  'รายงาน\n' + plain,
  plain.replace(/\n/g, '\r'),
])
  assert.deepEqual(T.read(text), T.read(plain));
assert.deepEqual(T.read('id,score,,,,grade\n,oral,written,home,lab,\n1,2,3,4,5,A').names, [
  'id',
  'oral',
  'written',
  'home',
  'lab',
  'grade',
]);
assert.deepEqual(T.read('id,score,,,grade\n,1,2,3,\n7,2,3,4,A').names, ['id', 'score', '3', '4', 'grade']);
assert.equal(T.read(',,,1,yes\n1,2,3,4,yes\n2,2,3,4,yes').rows.length, 3);
assert.deepEqual(T.parse('#N/A,#DIV/0!,#1,-,-5'), [['', '', '#1', '', '-5']]);
assert.deepEqual(['฿1,200', '-$5', '85%', '8.5 %', '%', '฿'].map(T.toNumber), [1200, -5, 85, 8.5, NaN, NaN]);
assert.deepEqual(['1,234.5', '-.5', '1e3', '1,23', '12 kg', 'Infinity', ''].map(T.toNumber), [
  1234.5,
  -0.5,
  1000,
  NaN,
  NaN,
  NaN,
  NaN,
]);
const bytes = (...x) => Uint8Array.from(x);
assert.equal(T.decode(bytes(0xef, 0xbb, 0xbf, 0x61), 'th'), 'a');
assert.equal(T.decode(bytes(0xa1, 0xd2), 'th-TH'), 'กา');
assert.equal(T.decode(bytes(0xff, 0xfe, 0x01, 0x0e), 'en'), 'ก');

// Column kinds, and a named reason for every table that cannot be used.
const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('\n');
const read = (text) => {
  const source = T.read(text);
  return { source, columns: T.inspect(source) };
};
const mixed = read(
  'id,size,odd,name,same,answer\n' +
    lines(
      40,
      (i) =>
        `${i + (i >> 3)},${(i * 7) % 11},${i % 9 ? (i * 17) % 41 : '12 kg'},n${i},k,${i % 2 ? 'yes' : 'no'}`,
    ),
);
assert.deepEqual(
  mixed.columns.map((c) => c.kind),
  ['index', 'number', 'mixed', 'text', 'constant', 'choice'],
);
// Row numbers and codes are left out, unless the user picks them. A total below them
// changes nothing, and a few texts among numbers count as blanks.
assert.deepEqual(mixed.columns.map(T.usable), [false, true, true, false, false, true]);
const picked = T.build('t', mixed.source, mixed.columns, 5, [0, 2]);
assert.deepEqual(
  picked.columns.map((c) => c.kind),
  ['number', 'number'],
);
assert.deepEqual(
  [picked.rows[9], picked.rows[10]],
  [
    [10, null, 1],
    [11, 6, 0],
  ],
);
const total = read('id,g\n' + lines(40, (i) => `${i + 1},${i % 2 ? 'yes' : 'no'}`) + '\ntotal,');
assert.equal(total.columns[0].kind, 'index');
const fails = (code, text, answer = 1, used = [0]) => {
  const { source, columns } = read(text);
  assert.throws(() => T.build('t', source, columns, answer, used), { message: code });
};
const pairs = (n, label) => 'v,g\n' + lines(n, (i) => `${(i * 7) % 11},${label(i)}`);
fails(
  'few-classes',
  pairs(40, () => 'a'),
);
fails(
  'many-classes',
  pairs(66, (i) => 'g' + (i % 11)),
);
fails(
  'few-rows',
  pairs(20, (i) => 'g' + (i % 2)),
);
fails(
  'small-class',
  pairs(40, (i) => (i < 4 ? 'rare' : 'g' + (i % 2))),
);
fails(
  'no-inputs',
  pairs(40, (i) => 'g' + (i % 2)),
  1,
  [],
);
const wide = read(
  lines(40, (i) => Array.from({ length: 70 }, (_, k) => (i * k) % 13).join() + ',g' + (i % 2)),
);
assert.throws(() => T.build('t', wide.source, wide.columns, 70, [...Array(70).keys()]), {
  message: 'many-inputs',
});
// A long file keeps an even sample, including its rarest answer.
const long = read(pairs(20000, (i) => (i % 2000 ? 'g' + (i % 2) : 'rare')));
const sampled = T.build('t', long.source, long.columns, 1, [0]);
assert.ok(sampled.rows.length > 2990 && sampled.rows.length < 3010);
assert.ok(sampled.rows.filter((row) => sampled.classes[row[1]] === 'rare').length >= 5);

// Splits are disjoint, keep every answer, and learn their scaling from training rows only.
const { source, columns } = read(sample);
const answer = source.names.indexOf('species');
const table = T.build(
  'penguins.csv',
  source,
  columns,
  answer,
  columns.flatMap((_, i) => (i === answer ? [] : [i])),
);
const size = (part) => table.classes.map((_, k) => part.filter((row) => row.label === k).length);
const split = T.split(table, N.random(1));
assert.deepEqual([split.train, split.validation, split.test].map(size), [
  [92, 40, 74],
  [30, 14, 25],
  [30, 14, 25],
]);
const numbered = {
  ...table,
  columns: [{ name: 'n', kind: 'number' }],
  rows: table.rows.map((row, i) => [i, row.at(-1)]),
};
const { train, validation, test, columns: scale } = T.split(numbered, N.random(1));
const seen = [...train, ...validation, ...test].map((row) =>
  Math.round(row.v[0] * scale[0].sd + scale[0].mean),
);
assert.equal(new Set(seen).size, table.rows.length);
const inTraining = new Set(seen.slice(0, train.length));
const outliers = { ...numbered, rows: numbered.rows.map(([n, k]) => [inTraining.has(n) ? n : 1e6, k]) };
assert.deepEqual(T.split(outliers, N.random(1)).columns, scale);
assert.ok(T.split(outliers, N.random(1)).test.every((row) => row.v[0] === 4));
// Blank and unknown values read as 0. Rare choices are left out.
assert.deepEqual(
  T.encode([{ choices: ['a', 'b'] }, { mean: 5, sd: 2 }], ['b', null], 8),
  [0, 1, 0, 0, 0, 0, 0, 0],
);
assert.deepEqual(
  T.encode([{ choices: ['a', 'b'] }, { mean: 5, sd: 2 }], ['new', 7], 8),
  [0, 0, 1, 0, 0, 0, 0, 0],
);
const spelled = {
  ...table,
  rows: table.rows.map((row, i) => row.map((v, k) => (k === 5 && i < 2 ? 'Atlantis' : v))),
};
assert.ok(!T.split(spelled, N.random(1)).columns[5].choices.includes('Atlantis'));

// Fewer rows than one batch of 16 still train.
const { learning } = N.train(
  { widths: [4], rate: 0.045 },
  split.train.slice(0, 10),
  1,
  30,
  N.shape('table', split),
);
assert.ok(learning.at(-1) < learning[0] / 2);

// A whole run on the table: the simulated chip agrees, and a saved file replays.
const config = { dataset: 'table', table, seed: 5, rounds: 3, epochs: 16 };
const s = M.create(config),
  h = s.finish(),
  best = h.core.best;
for (const x of s.history)
  for (const side of ['core', 'outer', 'adaptive', 'fixed'])
    assert.equal(M.audit(x[side].best, s.data.test).matches, s.data.test.length);
assert.ok(M.audit(best, s.data.test).accuracy > 0.9);
const flipped = M.create(config);
for (const row of flipped.data.test) row.label = (row.label + 1) % 3;
assert.deepEqual(flipped.finish().core, h.core);
const file = clone(A.checkpoint(s));
assert.deepEqual(A.resume(file).finish(), h);
for (const spoil of [
  (t) => delete t.answer,
  (t) => (t.rows[0][0] = 'text'),
  (t) => (t.rows[0][6] = 9),
  (t) => t.rows[0].pop(),
  (t) => (t.columns[5].kind = 'other'),
  (t) => (t.classes = ['one']),
]) {
  const bad = clone(file);
  spoil(bad.config.table);
  assert.throws(() => A.resume(bad), /Invalid table/);
}

// predict.js and the app carry copies of the code, so they must work alone and agree.
const model = App.pack(s, best);
assert.equal(JSON.stringify(model).includes(JSON.stringify(table.rows[0]).slice(1, -1)), false);
const { predict } = run(App.library(model), '{ predict }');
const scriptOf = (html) => html.match(/<script>([\s\S]*?)const wanted/)[1];
const inside = (html) =>
  run(scriptOf(html), '{ model, texts, forward, encode, read, toNumber, pixels, decide }');
const app = inside(App.page(model));
for (const row of table.rows) {
  const expected = App.decide(model, T.encode(model.columns, row.slice(0, -1), model.size), N.forward);
  const filled = app.encode(app.model.columns, row.slice(0, -1), app.model.size);
  assert.deepEqual(app.decide(app.model, filled, app.forward), expected);
  const guess = predict(Object.fromEntries(table.columns.map((c, i) => [c.name, row[i]])));
  assert.equal(guess.answer, table.classes[expected.label]);
  assert.equal(guess.confidence, expected.odds[expected.label]);
}
assert.throws(() => predict({ body_mass_g: '3750' }), /Expected a number: body_mass_g/);
// The stated confidence drops when the validation rows disagree with the model.
const wrong = s.data.validation.map((row, i) => ({ ...row, label: (row.label + (i % 3)) % 3 }));
const unsure = App.pack({ ...s, data: { ...s.data, validation: wrong } }, best);
const sure = (m) => Math.max(...App.decide(m, s.data.test[0].v, N.forward).odds);
assert.ok(model.soft >= 1 && sure(model) > 0.8 && sure(unsure) < 0.6);
assert.deepEqual(Object.keys(app.texts), Object.keys(I.languages));
// Two answers use one score.
const two = {
  ...table,
  classes: table.classes.slice(0, 2),
  rows: table.rows.filter((row) => row.at(-1) < 2),
};
const small = M.create({ ...config, table: two, rounds: 1 });
const binary = App.pack(small, small.finish().core.best);
for (const row of small.data.test) {
  const { label, odds } = App.decide(binary, row.v, N.forward);
  assert.equal(label, N.read(binary.net, row).label);
  assert.ok(Math.abs(odds[0] + odds[1] - 1) < 1e-9 && odds[label] >= 0.5);
}
// Names come from the user's file and must never run as code.
const attack = clone(model);
attack.answer = 'a\u2028throw Error("ran") //';
attack.columns[0].name = 'b\u2029throw Error("ran") //</script><script>';
assert.equal(typeof run(App.library(attack), 'predict'), 'function');
const page = App.page(attack);
assert.equal(page.split('</script>').length, 2);
assert.equal(inside(page).model.columns[0].name, attack.columns[0].name);

// Drawn digits: size and place on the screen do not matter.
assert.equal(pen.train.length, 2400 * 65);
assert.equal(pen.test.length, 1000 * 65);
assert.match(pen.train + pen.test, /^([a-q]{64}[a-j])+$/);
const seven = [
  [100, 100],
  [300, 100],
  [180, 400],
];
const ink = App.pixels([seven]);
assert.ok(ink.length === 64 && ink.every((v) => Number.isInteger(v) && v >= 0 && v <= 16));
assert.deepEqual(App.pixels([seven.map(([x, y]) => [x / 4 + 32, y / 4 + 8])]), ink);
assert.ok(App.pixels([[[50, 50]]]).some(Boolean));

// The published apps match the current code, and the drawing app still reads well.
const ready = run(fs.readFileSync('apps/models.js', 'utf8'), 'SilicaReady');
const pages = fs.readdirSync('apps').filter((f) => f.endsWith('.html'));
assert.deepEqual(
  pages.sort(),
  Object.keys(ready).map((name) => name + '.html'),
);
for (const [name, model] of Object.entries(ready)) {
  const html = fs.readFileSync('apps/' + name + '.html', 'utf8');
  assert.deepEqual(model, inside(html).model, 'The menu has another model, run node bundle.js');
  assert.equal(html, App.page(model), name + ' is out of date, run node bundle.js');
}
// After an update, a refreshed page must not run with older code its browser has kept.
const files = [
  ...fs.readFileSync('index.html', 'utf8').matchAll(/(?:src|href)="([\w/-]+\.(?:js|css))(.*?)"/g),
];
assert.ok(files.length > 20);
for (const [, name, version] of files) {
  const hash = createHash('sha256').update(fs.readFileSync(name)).digest('hex');
  assert.equal(version, '?v=' + hash.slice(0, 8), name + ' has changed, run node bundle.js');
}
const reader = inside(fs.readFileSync('apps/draw.html', 'utf8'));
let right = 0;
for (let at = 0; at < pen.test.length; at += 65) {
  const row = Array.from(pen.test.slice(at, at + 65), (c) => c.charCodeAt(0) - 97),
    label = row.pop();
  right += Number(
    reader.decide(
      reader.model,
      row.map((v) => v / 16),
      reader.forward,
    ).label === label,
  );
}
assert.ok(right > 930, 'Drawing app reads ' + right + ' of 1000');
assert.equal(
  reader.decide(
    reader.model,
    ink.map((v) => v / 16),
    reader.forward,
  ).label,
  7,
);
console.log(
  'PASS · tables, splits, replay, chip agreement, exported code, hostile names and ready-made apps ·',
  right,
  'of 1000 drawn digits',
);
