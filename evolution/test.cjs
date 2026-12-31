const assert = require('node:assert/strict');
const fs = require('node:fs');
const E = require('../engine'),
  B = require('../bridge'),
  joint = require('./search'),
  factory = require('./compiler');
const sim = joint.create({ goal: 'balanced' }),
  h = sim.finish();
assert.equal(h.gen, 40);
assert.equal(h.best.metrics.cycles, 1142);
assert.ok(h.best.spec.grammar.length && h.best.spec.passes.length && h.best.g.hardware.rules.length);
assert.notEqual(joint.exportJS(h.best.spec), joint.exportJS(sim.base.spec));
const save = JSON.parse(JSON.stringify(joint.checkpoint(sim, 17)));
const reload = joint.resume(save);
assert.deepEqual(reload.finish().best, h.best);
assert.throws(() => joint.resume({ ...save, tried: 1 }));
reload.extend(20);
assert.deepEqual(reload.finish(), joint.create({ generations: 60, goal: 'balanced' }).finish());
assert.throws(() => sim.extend(500));
assert.throws(() => joint.create({ budget: 5 }));
const compile = factory(h.best.spec);
for (const invalid of [
  '',
  'x',
  'unknown(a,b)',
  'sub(a,)',
  'add(a,b) trailing',
  'mul(c,b)',
  'relu(a,b)',
  'relu(a) relu(b)',
  'ma[a b]',
  '{a b}mar',
])
  assert.throws(() => compile.compile(invalid, ['a', 'b']));

const general = joint.create();
const generalBest = general.finish().best;
assert.equal(generalBest.metrics.instructions, 30);
assert.deepEqual(joint.resume(joint.checkpoint(general)).finish().best, generalBest);
assert.equal(require('./transfer')(general, generalBest).passed, 4000);
const v = joint.checkpoint(sim).comparison;
assert.equal(v.noLanguage.instructions, v.complete.instructions);
assert.ok(v.noLanguage.chars > v.complete.chars);
const legacy = require('../language/compiler');
let state = 0x178439;
const roll = (n) => {
  state = (Math.imul(1664525, state) + 1013904223) >>> 0;
  return Math.floor((state / 4294967296) * n);
};
const inputs = ['x', 'w', 's', 'add', 'sub', 'ma', 'constructor'];
function expr(d) {
  if (!d || (d < 4 && roll(4) === 0)) return inputs[roll(inputs.length)];
  const name = ['add', 'sub', 'mul', 'relu'][roll(4)];
  return name === 'relu' ? [name, expr(d - 1)] : [name, expr(d - 1), expr(d - 1)];
}
function ref(t, row) {
  if (typeof t === 'string') return row[t];
  const a = ref(t[1], row);
  if (t[0] === 'relu') return Math.max(0, a);
  const b = ref(t[2], row);
  return { add: a + b, sub: a - b, mul: a * b }[t[0]];
}
const held = new Map();
while (held.size < 200) {
  const t = expr(4);
  const rows = Array.from({ length: 16 }, () => Object.fromEntries(inputs.map((n) => [n, roll(7) - 3])));
  held.set(legacy.printProgram(t), { t, rows, expected: rows.map((row) => ref(t, row)) });
}
const reference = factory(sim.base.spec);
const baseCost = new Map();
for (const [original] of held) {
  const p = B.translate(reference, original, inputs, sim.base.spec.ops);
  baseCost.set(original, E.estimate(sim.base.g.hardware, p));
}
let checks = 0;
const summary = [
  'seed,formulas,reference_cycles,cycles,reference_energy,energy,reference_spills,spills,faster,equal_cycles,slower',
];
function verifyIndependent(b, seed) {
  const sum = {
    baseCycles: 0,
    cycles: 0,
    baseEnergy: 0,
    energy: 0,
    baseSpills: 0,
    spills: 0,
    faster: 0,
    tie: 0,
    slower: 0,
  };
  const c = factory(b.spec);
  for (const [original, { t, rows, expected }] of held) {
    const source = c.printProgram(t);
    assert.deepEqual(c.parse(source, inputs), t);
    const p = B.translate(c, source, inputs, b.spec.ops);
    assert.deepEqual(c.compile(original, inputs), p.bytes);
    const cost = E.estimate(b.g.hardware, p),
      initial = baseCost.get(original);
    sum.baseCycles += initial.cycles;
    sum.cycles += cost.cycles;
    sum.baseEnergy += initial.energy;
    sum.energy += cost.energy;
    sum.baseSpills += initial.spills;
    sum.spills += cost.spills;
    if (cost.cycles < initial.cycles) sum.faster++;
    else if (cost.cycles === initial.cycles) sum.tie++;
    else sum.slower++;
    for (const [i, row] of rows.entries()) {
      assert.equal(E.execute({ inputs }, p, row), expected[i]);
      checks++;
    }
  }
  summary.push([seed, held.size, ...Object.values(sum)].join(','));
  if (seed === 42) console.log('Unseen formulas, seed 42', sum);
}
const report = [
  'seed,tried,over_budget,wrong,cycles,energy,bytes,characters,instructions,area,pass_count,language_count,new_opcodes,independent_tests',
];
let both = 0;
for (let seed = 0; seed < 30; seed++) {
  const run = joint.create({ seed, goal: 'balanced' });
  const { best, tried, invalid, overBudget } = run.finish();
  const m = best.metrics;
  for (let i = 1; i < run.history.length; i++) {
    assert.ok(run.history[i].best.loss <= run.history[i - 1].best.loss);
    assert.ok(run.history[i].best.metrics.area <= run.config.budget);
  }
  const a = joint.audit(best, seed);
  assert.equal(a.original, 768);
  assert.equal(a.passed, 768);
  verifyIndependent(best, seed);
  if (m.cycles < run.base.metrics.cycles && m.energy < run.base.metrics.energy) both++;
  report.push(
    [
      seed,
      tried,
      overBudget,
      invalid,
      m.cycles,
      m.energy,
      m.bytes,
      m.chars,
      m.instructions,
      m.area,
      best.spec.passes.length,
      best.spec.grammar.length,
      best.spec.ops.length - 4,
      3200,
    ].join(','),
  );
}
for (const goal of ['balanced', 'speed', 'energy'])
  for (const budget of [16, 48, 128, 256]) {
    const run = joint.create({ goal, budget, seed: 57, population: 16, generations: 15 });
    const best = run.finish().best;
    assert.ok(best.metrics.area <= budget);
    assert.equal(joint.audit(best, 57).passed, 768);
  }
verifyIndependent(h.best, 42);
if (process.argv.includes('--save')) fs.writeFileSync('examples/joint-unseen.csv', summary.join('\n') + '\n');
console.log(
  'Reduced cycles AND energy vs resource-optimized generation 0:',
  both,
  '/ 30. Independent checks:',
  checks,
);
if (process.argv.includes('--save')) fs.writeFileSync('examples/joint-sweep.csv', report.join('\n') + '\n');
if (fs.existsSync('examples/joint-42-g40/compiler.js')) {
  const exported = require('../examples/joint-42-g40/compiler');
  for (const [name, t] of Object.entries(E.tasks)) {
    const source = fs.readFileSync('examples/joint-42-g40/' + name + '.num', 'utf8');
    const bytes = exported.compile(source, t.inputs);
    assert.deepEqual(bytes, [...fs.readFileSync('examples/joint-42-g40/' + name + '.bin')]);
    assert.deepEqual(bytes, h.best.workloads[name].program.bytes);
  }
}
console.log(
  'PASS checkpoint replay, standalone compiler, variants, dynamic grammar, invalid expressions and compatibility',
);
