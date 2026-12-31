const assert = require('node:assert/strict');
const E = require('../engine'),
  B = require('../bridge');
const compiler = require('./compiler.js');
const chip = E.experiment().finish().best;
const all = chip.program.ops;
const architectures = [
  all.slice(0, 4),
  all.slice(0, 5),
  [...all.slice(0, 4), all[5]],
  all,
  [...all.slice(0, 4), all[5], all[4]],
];
const base = architectures[0];
const inputs = ['add', 'relu', 'mul', 'sub', 'x', 'x0', 'b1', 's', 'constructor'];
let seed = 0x15047;
const roll = (n) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return Math.floor((seed / 4294967296) * n);
};
function formula(depth) {
  if (depth === 0 || (depth < 4 && roll(6) === 0)) return inputs[roll(inputs.length)];
  const name = ['add', 'relu', 'mul', 'sub'][roll(4)];
  return name === 'relu' ? [name, formula(depth - 1)] : [name, formula(depth - 1), formula(depth - 1)];
}
function ref(node, row) {
  if (typeof node === 'string') return row[node];
  const a = ref(node[1], row);
  if (node[0] === 'relu') return Math.max(0, a);
  const b = ref(node[2], row);
  return { mul: a * b, add: a + b, sub: a - b }[node[0]];
}
const strings = new Set();
let checks = 0;
while (strings.size < 200) {
  const tree = formula(4),
    source = compiler.printProgram(tree);
  if (strings.has(source)) continue;
  strings.add(source);
  const rows = Array.from({ length: 16 }, () => Object.fromEntries(inputs.map((key) => [key, roll(7) - 3])));
  for (const ops of architectures) {
    const p = B.translate(compiler, source, inputs, ops);
    for (const row of rows) {
      assert.equal(E.execute({ inputs }, p, row), ref(tree, row), JSON.stringify({ tree, row, source }));
      checks++;
    }
  }
}
console.log('Independent expressions:', strings.size, 'checks:', checks);
for (const [name, task] of Object.entries(E.tasks)) {
  const s = E.experiment({ task: name }),
    b = s.finish().best;
  const source = compiler.printProgram(task.tree);
  const counts = [];
  for (const ops of [base, b.program.ops, all]) {
    const program = B.translate(compiler, source, task.inputs, ops);
    assert.equal(E.audit(s.config, { program }).passed, 256);
    counts.push(program.code.length);
  }
  console.log(name, counts, source);
}
const sample = compiler.printProgram(E.tasks.residual.tree);
const toBytes = (s) => B.translate(compiler, s, E.tasks.residual.inputs, all);
assert.ok(toBytes(sample).trace.some((i) => i.op === 'u_ma'));
assert.ok(toBytes(sample).trace.some((i) => i.op === 'u_ra'));
for (const bad of [
  '',
  '    ',
  '?',
  sample + ' ?',
  sample + ' ' + sample,
  sample.replace('w1', 'invalidname'),
  sample.slice(0, -1),
])
  assert.throws(() => toBytes(bad), undefined, bad);
assert.throws(() => B.decode([0, inputs.length, 0, inputs.length], inputs, all));
assert.throws(() => B.decode([0, inputs.length, 0], inputs, all));
console.log('PASS');
