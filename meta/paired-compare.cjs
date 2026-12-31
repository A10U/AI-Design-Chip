// Paired runs over many seeds, split across worker threads.
// usage: node meta/paired-compare.cjs time|digits [firstSeed lastSeed]
const fs = require('node:fs');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const N = require('./network'),
  M = require('./search'),
  C = require('./core');
const plans = {
  // Fresh seeds only: 0-29 suggested the time rule, so they cannot also judge it.
  time: { datasets: N.planar, seeds: [30, 129], epochs: 32, methods: ['core', 'free', 'outer'] },
  digits: {
    datasets: ['digits'],
    seeds: [0, 59],
    epochs: 16,
    methods: ['core', 'outer', 'adaptive', 'fixed', 'start'],
  },
};
const name = isMainThread ? process.argv[2] : workerData.name;
if (!Object.hasOwn(plans, name)) throw Error('Choose time or digits');
const { datasets, seeds, epochs, methods } = plans[name],
  control = methods.includes('free');
const metrics = ['score', 'correct', 'cycles', 'energy'];
function run({ dataset, seed }) {
  const s = M.create({ dataset, seed, epochs }, { coreControl: control }),
    h = { ...s.finish(), start: s.history[0].core };
  const row = { dataset, seed };
  for (const x of s.history.slice(1))
    for (const t of x.core.criteria.trials) if (!C.timed(t.program.cost)) throw Error('Time rule broken');
  if (control) row.freeIgnoresTime = Number(!C.timed(h.free.criteria.trials[0].program.cost));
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
  for (const other of methods.slice(1)) {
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
    ...(control ? { freeIgnoresTime: rows.reduce((a, r) => a + r.freeIgnoresTime, 0) } : {}),
    methods: stats,
    against,
  };
}
async function main() {
  const [first, last] = process.argv.length > 3 ? process.argv.slice(3).map(Number) : seeds;
  if (![first, last].every(Number.isInteger) || first < 0 || last < first) throw Error('Invalid seed range');
  const jobs = datasets.flatMap((dataset) =>
    Array.from({ length: last - first + 1 }, (_, i) => ({ dataset, seed: first + i })),
  );
  const workers = Math.min(6, jobs.length);
  const parts = await Promise.all(
    Array.from(
      { length: workers },
      (_, w) =>
        new Promise((resolve, reject) =>
          new Worker(__filename, {
            workerData: { name, jobs: jobs.filter((_, i) => i % workers === w) },
          })
            .on('message', resolve)
            .on('error', reject),
        ),
    ),
  );
  const rows = jobs.map((_, i) => parts[i % workers][Math.floor(i / workers)]);
  const summary = { all: summarize(rows) };
  if (datasets.length > 1)
    for (const d of datasets) summary[d] = summarize(rows.filter((r) => r.dataset === d));
  fs.writeFileSync(
    'examples/core/' + name + '-comparison.csv',
    [Object.keys(rows[0]), ...rows.map(Object.values)].map((x) => x.join(',')).join('\n') + '\n',
  );
  fs.writeFileSync('examples/core/' + name + '-summary.json', JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 1));
}
if (isMainThread) main();
else parentPort.postMessage(workerData.jobs.map(run));
