const assert = require('node:assert/strict');
const fs = require('node:fs');
const C = require('./core'),
  M = require('./search'),
  A = require('./artifacts'),
  N = require('./network');
const clone = (x) => JSON.parse(JSON.stringify(x));
const depth = (t) => (typeof t === 'string' ? 0 : 1 + Math.max(depth(t[1]), depth(t[2])));
assert.equal(N.compileUpdate(['blend', 'sign', 'adam'])(1, -0.5, 1), -0.875);
assert.equal(N.compileUpdate(['minAbs', 'sign', 'rms'])(0.25, -2, 1), 0.25);
assert.throws(() => N.compileUpdate(['bogus', 'sign', 'adam']));
const slow = { time: 2.9, area: 0.4, energy: 1, size: 1, bytes: 1 };
assert.equal(C.usesTime(C.base, slow), true);
assert.equal(C.usesTime({ cost: ['avg', 'size', 'energy'] }, slow), false);
assert.equal(C.usesTime({ cost: ['min', 'time', 'area'] }, slow), false);
assert.equal(C.timed(['min', 'time', 'area']), false);
assert.equal(C.timed(['blend', ['min', 'time', 'area'], 'time']), true);
const rng = N.random(7);
for (let i = 0, p = C.base; i < 5000; i++) {
  p = C.breed(p, C.base, i, 1, rng, true);
  assert.ok(C.timed(p.cost));
  assert.ok(
    C.usesTime(p, { time: rng() * 3, energy: rng() * 2, size: rng() * 2, area: rng(), bytes: rng() * 2 }),
  );
}
const s = M.create({}, { coreControl: true });
const h = s.finish();
for (const x of s.history.slice(1)) {
  const { criteria: c, board } = x.core;
  assert.equal(x.attempts, 8 + x.round * 16);
  assert.equal(c.trials.length, 4);
  assert.equal(c.selected, c.trials[0].nominee);
  assert.equal(c.internal, C.evaluateFormula(c.trials[0].program, c.measurements[c.selected].features));
  assert.ok(c.internal <= c.referenceUnderWinner);
  assert.equal(
    c.measurements[c.selected].features.loss,
    N.evaluate(x.core.best.net, s.data.validation.slice(0, 48)).loss,
  );
  for (const t of c.trials) {
    const p = t.program;
    assert.ok(C.timed(p.cost));
    for (const k of C.fields) assert.ok(depth(p[k]) <= (k === 'update' ? 2 : 3));
    const all = c.measurements.map((row) => C.evaluateFormula(p, row.features));
    assert.equal(t.nominee, all.indexOf(Math.min(...all)));
    const own = c.batches[t.slot].map((i) => all[i]);
    assert.equal(t.own, own.indexOf(Math.min(...own)));
    assert.equal(t.judgeGlobal, c.measurements[t.nominee].judge);
    assert.equal(t.judgeOwn, c.measurements[c.batches[t.slot][t.own]].judge);
    assert.equal(t.judge, (t.judgeGlobal + t.judgeOwn) / 2);
    assert.ok(t.judge >= c.trials[0].judge);
    const trial = board.find((r) => r.programId === p.id);
    assert.equal(trial.reward, C.calculate(c.trials[0].program.credit, trial.features));
  }
  assert.equal(x.core.programs[0].id, c.trials[0].program.id);
  for (const t of x.locked.criteria.trials)
    for (const k of C.fields) assert.deepEqual(t.program[k], C.base[k]);
}
const corrupted = clone(A.checkpoint(s, 9));
corrupted.history[4].criteria.trials[0].program.update = 'bogus';
assert.throws(() => A.resume(corrupted), /Core replay/);
const old = A.resume(require('../examples/outer/moons-42-r16/experiment.json'));
assert.deepEqual(old.finish().core, h.core);
const newFile = require('../examples/core/moons-42-r16/experiment.json');
assert.deepEqual(A.resume(newFile).finish().core, h.core);
// Archived v3 runs keep their original rules, also after saving again.
const archived = require('../examples/core/xor-26-r16/experiment.json');
assert.equal(archived.format, 'silica-meta-v3');
assert.equal(newFile.format, 'silica-meta-v4');
assert.deepEqual(clone(A.checkpoint(A.resume(archived))), archived);
assert.throws(() => A.resume({ ...archived, format: 'silica-meta-v4' }), /replay failed/);
// Keep A fixed, invert only B. First-round candidates and their A
// nominations stay identical although external scores change.
const reversed = M.create();
for (const row of reversed.data.validation.slice(48)) row.label = 1 - row.label;
const first = s.history[1].core.criteria,
  other = reversed.step().core.criteria;
assert.deepEqual(
  first.measurements.map((t) => t.features),
  other.measurements.map((t) => t.features),
);
assert.notDeepEqual(
  first.measurements.map((t) => t.judge),
  other.measurements.map((t) => t.judge),
);
for (const trial of first.trials) {
  const paired = other.trials.find((t) => t.slot === trial.slot);
  assert.equal(trial.nominee, paired.nominee);
  assert.equal(trial.own, paired.own);
}
for (const [dataset, seed, budget] of [
  ['moons', 42, 96],
  ['xor', 26, 96],
  ['rings', 4, 48],
  ['xor', 0, 192],
]) {
  const exp = M.create({ dataset, seed, budget }, { guard: seed !== 26 }),
    last = exp.finish().core;
  for (const { core } of exp.history) {
    assert.ok(core.best.deployment.cost.area <= budget);
    assert.equal(M.audit(core.best, exp.data.test).matches, 256);
  }
  if (budget !== 96) continue;
  const dir = '../examples/core/' + dataset + '-' + seed + '-r16/';
  const { predict } = require(dir + 'predict');
  for (const { x, y } of exp.data.test)
    assert.equal(predict(x, y).score, N.logit(last.best.net, x, y) / last.best.net.scale);
  const compiler = require(dir + 'compiler');
  for (const [i, k] of last.best.deployment.kernels.entries()) {
    const name = __dirname + '/' + dir + 'layer-' + (i + 1);
    assert.deepEqual(compiler.compile(fs.readFileSync(name + '.num', 'utf8'), k.inputs), [
      ...fs.readFileSync(name + '.bin'),
    ]);
  }
  if (dataset === 'xor') {
    assert.notEqual(last.criteria.selected, last.criteria.reference);
    assert.ok(!C.expression(last.criteria.trials[0].program.cost).includes('time'));
  }
}
console.log(
  'PASS · update programs, nominations, B isolation, rule credit, locked controls, audit, replay and exports',
);
