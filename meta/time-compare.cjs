// Fresh seeds only: 0-29 suggested the time rule, so they cannot also judge it.
// usage: node meta/time-compare.cjs [firstSeed lastSeed]
const fs = require('node:fs');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const N = require('./network'),
  M = require('./search'),
  C = require('./core');
const methods = ['core', 'free', 'outer'];
const metrics = ['score', 'correct', 'cycles', 'energy'];
function run({ dataset, seed }) {
  const s = M.create({ dataset, seed }, { coreControl: true }),
    h = s.finish();
  const row = { dataset, seed };
  for (const x of s.history.slice(1))
    for (const t of x.core.criteria.trials) if (!C.timed(t.program.cost)) throw Error('Time rule broken');
  row.freeIgnoresTime = Number(!C.timed(h.free.criteria.trials[0].program.cost));
  for (const k of methods) {
    const b = h[k].best,
      a = M.audit(b, s.data.test);
    if (a.matches !== a.total) throw Error('VM mismatch');
    const { cycles, energy } = b.deployment.cost;
    Object.assign(row, {
      [k + '_score']: b.score,
      [k + '_correct']: a.correct,
      [k + '_cycles']: cycles,
      [k + '_energy']: energy,
    });
  }
  return row;
}
// Two-sided exact sign test, ties dropped.
function signTest(a, b) {
  const n = a + b;
  let term = Math.pow(0.5, n),
    p = 0;
  for (let i = 0; i <= Math.min(a, b); i++) {
    p += term;
    term *= (n - i) / (i + 1);
  }
  return Math.min(1, 2 * p);
}
const median = (xs) => {
  const s = xs.slice().sort((a, b) => a - b),
    i = s.length >> 1;
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
};
function summarize(rows) {
  const col = (k, m) => rows.map((r) => r[k + '_' + m]);
  const stats = Object.fromEntries(
    methods.map((k) => [
      k,
      Object.fromEntries(
        metrics.map((m) => {
          const xs = col(k, m);
          return [
            m,
            { mean: xs.reduce((a, b) => a + b, 0) / xs.length, median: median(xs), max: Math.max(...xs) },
          ];
        }),
      ),
    ]),
  );
  const against = {};
  for (const other of ['free', 'outer']) {
    against[other] = {};
    for (const m of metrics) {
      const d = rows.map((r) => (r['core_' + m] - r[other + '_' + m]) * (m === 'correct' ? -1 : 1));
      const better = d.filter((x) => x < -1e-10).length,
        worse = d.filter((x) => x > 1e-10).length;
      against[other][m] = { better, ties: d.length - better - worse, worse, p: signTest(better, worse) };
    }
  }
  return {
    runs: rows.length,
    freeIgnoresTime: rows.reduce((a, r) => a + r.freeIgnoresTime, 0),
    methods: stats,
    against,
  };
}
async function main() {
  const [first, last] = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [30, 129];
  if (![first, last].every(Number.isInteger) || first < 0 || last < first) throw Error('Invalid seed range');
  const jobs = Object.keys(N.datasets).flatMap((dataset) =>
    Array.from({ length: last - first + 1 }, (_, i) => ({ dataset, seed: first + i })),
  );
  const workers = Math.min(6, jobs.length);
  const parts = await Promise.all(
    Array.from(
      { length: workers },
      (_, w) =>
        new Promise((resolve, reject) =>
          new Worker(__filename, { workerData: jobs.filter((_, i) => i % workers === w) })
            .on('message', resolve)
            .on('error', reject),
        ),
    ),
  );
  const rows = jobs.map((_, i) => parts[i % workers][Math.floor(i / workers)]);
  const summary = { all: summarize(rows) };
  for (const d of Object.keys(N.datasets)) summary[d] = summarize(rows.filter((r) => r.dataset === d));
  fs.writeFileSync(
    'examples/core/time-comparison.csv',
    [Object.keys(rows[0]), ...rows.map(Object.values)].map((x) => x.join(',')).join('\n') + '\n',
  );
  fs.writeFileSync('examples/core/time-summary.json', JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 1));
}
if (isMainThread) main();
else parentPort.postMessage(workerData.map(run));
