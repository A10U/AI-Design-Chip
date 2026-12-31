const assert = require('node:assert/strict');
const E = require('./engine'),
  rtl = require('./rtl');
let tested = 0;
for (const name in E.tasks) {
  const task = E.tasks[name];
  for (const goal of ['balanced', 'speed', 'energy']) {
    for (const budget of [16, 48, 96, 512]) {
      const sim = E.experiment({ task: name, budget, goal, seed: tested++, generations: 12 });
      const best = sim.finish().best;
      for (const [i, h] of sim.history.entries()) {
        assert.ok(h.best.cost.area <= budget);
        if (i) assert.ok(h.best.score <= sim.history[i - 1].best.score);
        assert.equal(E.audit(sim.config, h.best).passed, 256);
      }
      const control = E.fixedControl(sim.config);
      assert.ok(control.cost.area <= budget);
      assert.equal(E.audit(sim.config, control).passed, 256);
      assert.equal(E.build(task, best.g, best.source).source, best.source);
      assert.match(rtl(best), /module silica_alu/);
    }
  }
}
const sim = E.experiment(),
  winner = sim.finish().best;
assert.deepEqual(E.experiment().finish().best, winner);
const t = E.tasks.residual;
for (const bad of [
  'y = eval(x0)',
  'y = mul(x1)',
  'z = mul(x0, x2)',
  'y = add(missing, x2)',
  'x0 = add(x0, x1)\ny = relu(x0)',
  'y = mul(x0, w0); alert(0)',
]) {
  assert.throws(() => E.build(t, winner.g, bad));
}
assert.ok(E.audit(sim.config, E.build(t, winner.g, 'y = sub(x0, x0)')).passed < 256);
const huge = Array.from({ length: 30 }, (_, i) => 'r' + (i + 1) + ' = add(r' + i + ', r' + i + ')');
assert.throws(() => E.build(t, winner.g, ['r0 = add(x0, x0)', ...huge, 'y = relu(r30)'].join('\n')));
assert.equal(winner.program.code.length, 5);
assert.equal(winner.cost.cycles, 357);
assert.equal(winner.cost.energy, 12634);
assert.equal(E.fixedControl(sim.config).cost.cycles, 330);
console.log(
  'PASS',
  tested,
  'searches, 468 generation audits, parser limits, deterministic results and fixed-ISA controls.',
);
