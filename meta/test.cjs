const assert = require('node:assert/strict');
const fs = require('node:fs');
const M = require('./search'),
  N = require('./network'),
  A = require('./artifacts');
const { predict } = require('../examples/meta/moons-42-r16/predict');
const compiler = require('../examples/meta/moons-42-r16/compiler');
const sim = M.create(),
  h = sim.finish();
assert.deepEqual(sim.history[1].adaptive.best, sim.history[1].fixed.best);
assert.equal(h.attempts, 264);
assert.ok(sim.history.some((x) => JSON.stringify(x.adaptive.strategy) !== JSON.stringify(M.constant)));
assert.ok(
  sim.history.some(
    (x) => JSON.stringify(x.adaptive.best.g.arch.widths) !== JSON.stringify(h.adaptive.best.g.arch.widths),
  ),
);
const checkpoint = JSON.parse(JSON.stringify(A.checkpoint(sim, 7)));
assert.deepEqual(A.resume(checkpoint).finish(), h);
const altered = JSON.parse(JSON.stringify(checkpoint));
altered.adaptive.network.weights[0][0].bias++;
assert.throws(() => A.resume(altered));
assert.throws(() => M.create({ epochs: 0 }));
assert.throws(() => M.create({ dataset: 'unknown' }));
const resume = A.resume(checkpoint);
resume.extend(4);
assert.deepEqual(resume.finish(), M.create({ rounds: 20 }).finish());
const leak = M.create();
for (const p of leak.data.test) p.label = 1 - p.label;
assert.deepEqual(leak.finish(), h, 'test data must not affect training, strategy scores or champions');
for (const row of sim.data.test) {
  const expected = N.logit(h.adaptive.best.net, row.x, row.y);
  const real = predict(row.x, row.y);
  assert.equal(real.score, expected / h.adaptive.best.net.scale);
  assert.equal(real.label, Number(expected >= 0));
}
assert.throws(() => predict(4, 0));
for (const [i, k] of h.adaptive.best.deployment.kernels.entries()) {
  const file = 'examples/meta/moons-42-r16/layer-' + (i + 1);
  assert.deepEqual(compiler.compile(fs.readFileSync(file + '.num', 'utf8'), k.inputs), [
    ...fs.readFileSync(file + '.bin'),
  ]);
}
for (const dataset of Object.keys(N.datasets))
  for (const budget of [48, 96, 192]) {
    const run = M.create({ dataset, seed: 97, budget, rounds: 8, epochs: 16 });
    const { train, validation, test } = run.data;
    assert.equal(new Set([...train, ...validation, ...test].map((p) => [p.x, p.y].join(','))).size, 480);
    run.finish();
    for (const [i, item] of run.history.entries()) {
      assert.deepEqual(item.fixed.strategy, M.constant);
      assert.equal(item.attempts, 8 + 16 * i);
      for (const arm of ['adaptive', 'fixed', 'outer']) {
        const { best, board } = item[arm];
        assert.equal(board.length, i ? 4 : 0);
        for (const trial of board) assert.equal(trial.scores.length, 4);
        assert.equal(N.paramCount(best.g.arch.widths), best.net.count);
        assert.equal(best.net.learning.length, 16);
        assert.ok(best.deployment.cost.area <= budget);
        if (i) assert.ok(best.score <= run.history[i - 1][arm].best.score);
        const checked = M.audit(best, test);
        assert.equal(checked.matches, 256);
        assert.equal(checked.correct, N.evaluate(best.net, test).correct);
      }
    }
  }
console.log(
  'PASS · paired populations, disjoint splits, held-out label isolation, checkpoint replay, 9 budget/task combinations, VM verification and exported model.',
);
