const assert = require('node:assert/strict'),
  fs = require('node:fs');
const R = require('./rules'),
  M = require('./search'),
  A = require('./artifacts'),
  N = require('./network');
const run = M.create({}, { control: true });
const result = run.finish();
const copy = (x) => JSON.parse(JSON.stringify(x));
// The same strategy board should yield different decisions under different reward programs.
const board = [
  { strategy: { id: 1 }, features: R.features([0, 5, 5, 5], 1, 2) },
  { strategy: { id: 2 }, features: R.features([1, 1, 1, 1], 1, 2) },
];
function choose(metric) {
  return R.plan(
    { code: { ...R.template, mix: 0, reward: [metric, metric] } },
    board,
    (p) => p,
    () => 0,
  ).strategy.id;
}
assert.equal(choose('peak'), 1);
assert.equal(choose('mean'), 2);
// Force an edit to the instruction list. With the same random input the
// child writes a different field than its parent would have written.
const parent = { id: 0, code: { ...R.template, rewrite: ['rewrite', 'rewrite'], depth: 1 } };
const original = copy(parent);
const stream = [0, 0, 0.9, 0];
const child = R.offspring(parent, null, 1, 1, () => stream.shift());
assert.deepEqual(parent, original);
assert.deepEqual(child.code.rewrite, ['reward', 'rewrite']);
assert.deepEqual(R.offspring(child, null, 2, 2, () => 0).ops, ['reward']);
assert.deepEqual(R.offspring(parent, null, 3, 2, () => 0).ops, ['rewrite']);
const warmup = run.history[1];
assert.deepEqual(warmup.outer.best, warmup.adaptive.best);
assert.deepEqual(warmup.outer.next, warmup.frozen.next);
assert.deepEqual(run.history[2].outer.board, run.history[2].frozen.board);
assert.notDeepEqual(run.history[2].outer.next, run.history[2].frozen.next);
const initial = warmup.frozen.next.map((p) => p.rule);
for (const h of run.history.slice(2)) {
  const last = run.history[h.round - 1].outer,
    { board, next } = h.outer;
  assert.deepEqual(
    h.frozen.next.map((p) => p.rule),
    initial,
  );
  assert.equal(new Set(board.map((x) => x.rule.id)).size, 4);
  for (const x of board) {
    const plan = last.next.find((p) => p.rule.id === x.rule.id);
    assert.deepEqual(x.strategy, plan.strategy);
    assert.deepEqual(x.rule, plan.rule);
    assert.equal(x.features.peak, last.best.score - Math.min(...x.scores));
    assert.equal(x.reward, 0.6 * x.features.peak + 0.4 * x.features.mean);
    assert.ok(x.reward <= board[0].reward);
  }
  const leader = board[0].rule.code;
  assert.deepEqual(
    next.slice(0, leader.keep).map((p) => p.rule),
    board.slice(0, leader.keep).map((x) => x.rule),
  );
  for (const { rule } of next.slice(leader.keep)) {
    const source = board.slice(0, leader.breeders).find((x) => x.rule.id === rule.parent).rule;
    assert.equal(rule.ops.length, source.code.depth);
    assert.ok(rule.ops.every((k) => source.code.rewrite.includes(k)));
    assert.equal(rule.born, h.round);
  }
}
const file = copy(A.checkpoint(run, 8));
file.history[5].outerBoard[0].rule.code.depth++;
assert.throws(() => A.resume(file), /Rule replay/);
const old = A.resume(require('../examples/meta/moons-42-r16/experiment.json'));
assert.deepEqual(old.finish().outer, result.outer);
const fixture = require('../examples/outer/moons-42-r16/experiment.json');
assert.deepEqual(A.resume(fixture).finish().outer, result.outer);
const b = result.outer.best,
  { predict } = require('../examples/outer/moons-42-r16/predict');
for (const { x, y } of run.data.test) assert.equal(predict(x, y).score, N.logit(b.net, x, y) / b.net.scale);
const compiler = require('../examples/outer/moons-42-r16/compiler');
for (const [i, k] of b.deployment.kernels.entries()) {
  const name = 'examples/outer/moons-42-r16/layer-' + (i + 1);
  assert.deepEqual(compiler.compile(fs.readFileSync(name + '.num', 'utf8'), k.inputs), [
    ...fs.readFileSync(name + '.bin'),
  ]);
}
console.log(
  'PASS · self-edit execution, credit timing, frozen control, inheritance, v1/v2 replay, model and compiler exports',
);
