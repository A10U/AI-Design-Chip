const assert = require('node:assert/strict');
const N = require('./network'),
  M = require('./search'),
  A = require('./artifacts'),
  D = require('./digits');
const clone = (x) => JSON.parse(JSON.stringify(x));
assert.equal(D.train.length, 3823 * 65);
assert.equal(D.test.length, 1797 * 65);
assert.match(D.train + D.test, /^([a-q]{64}[a-j])+$/);
const id = (row) => row.v.join();
const s = M.create({ dataset: 'digits', seed: 1000, rounds: 2, epochs: 8 });
const { train, validation, test } = s.data;
assert.deepEqual(
  [train, validation, test].map((x) => x.length),
  [640, 320, 512],
);
assert.equal(new Set([...train, ...validation, ...test].map(id)).size, 1472);
const h = s.finish();
for (const x of s.history)
  for (const side of ['core', 'outer', 'adaptive', 'fixed']) {
    const b = x[side].best,
      checked = M.audit(b, test);
    assert.equal(checked.matches, 512);
    assert.equal(checked.correct, N.evaluate(b.net, test).correct);
    assert.equal(b.net.count, N.paramCount(b.g.arch.widths, N.shape('digits')));
    assert.ok(b.deployment.cost.area <= 96);
  }
const best = h.core.best;
assert.ok(M.audit(best, test).accuracy > 0.85);
// 64 inputs take 7 running sums and one final call per first-layer neuron.
const [part, last] = best.deployment.kernels;
assert.ok(part.part && !last.part);
assert.equal(part.outputs, 7 * last.outputs);
assert.equal(last.outputs, best.g.arch.widths[0]);
// Small steps on one fixed batch must lower the softmax loss.
const io = N.shape('digits'),
  tiny = { widths: [8], rate: 0.0001, update: 'sign' };
const before = N.train({ ...tiny, rate: 0 }, train.slice(0, 16), 5, 1, io).learning[0],
  after = N.train(tiny, train.slice(0, 16), 5, 9, io).learning[8];
assert.ok(after < before);
// Held-out labels never influence the search.
const flipped = M.create(s.config);
for (const row of flipped.data.test) row.label = (row.label + 1) % 10;
assert.deepEqual(flipped.finish().core, h.core);
assert.deepEqual(A.resume(clone(A.checkpoint(s))).finish(), h);
const file = { exports: {} };
new Function('module', A.modelJS(best))(file);
const { predict } = file.exports;
for (const row of test) assert.equal(predict(row.v.map((x) => x * 16)).label, N.read(best.net, row).label);
assert.throws(() => predict([1, 2]), /64 integers/);
assert.throws(() => predict(Array(64).fill(17)), /64 integers/);
console.log('PASS · digit data, writer split, chunked kernels, held-out isolation, replay and export');
