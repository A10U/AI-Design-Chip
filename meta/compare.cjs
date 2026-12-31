const fs = require('node:fs');
const N = require('./network'),
  M = require('./search');
const report = [
  'task,seed,proposals_per_arm,adaptive_cost,fixed_cost,adaptive_correct,fixed_correct,test_size,adaptive_cycles,fixed_cycles,adaptive_energy,fixed_energy,adaptive_parameters,fixed_parameters,adaptive_topology,fixed_topology,model_fits,unique_designs',
];
const summary = {};
for (const dataset of Object.keys(N.datasets)) {
  const stat = {
    validationWins: 0,
    validationTies: 0,
    accuracyWins: 0,
    accuracyTies: 0,
    adaptiveCorrect: 0,
    fixedCorrect: 0,
    adaptiveCycles: 0,
    fixedCycles: 0,
    adaptiveParams: 0,
    fixedParams: 0,
    policyChanged: 0,
  };
  for (let seed = 0; seed < 30; seed++) {
    const s = M.create({ dataset, seed }),
      h = s.finish(),
      a = h.adaptive.best,
      f = h.fixed.best;
    const ca = a.deployment.cost,
      cf = f.deployment.cost;
    const pa = M.audit(a, s.data.test),
      pf = M.audit(f, s.data.test);
    if (pa.matches !== 256 || pf.matches !== 256) throw Error('Bytecode mismatch');
    stat.policyChanged += Number(
      s.history.some((item) => JSON.stringify(item.adaptive.strategy) !== JSON.stringify(M.constant)),
    );
    stat.validationWins += Number(a.score < f.score - 1e-10);
    stat.validationTies += Number(Math.abs(a.score - f.score) <= 1e-10);
    stat.accuracyWins += Number(pa.correct > pf.correct);
    stat.accuracyTies += Number(pa.correct === pf.correct);
    stat.adaptiveCorrect += pa.correct;
    stat.fixedCorrect += pf.correct;
    stat.adaptiveCycles += ca.cycles;
    stat.fixedCycles += cf.cycles;
    stat.adaptiveParams += a.net.count;
    stat.fixedParams += f.net.count;
    report.push(
      [
        dataset,
        seed,
        h.attempts,
        a.score,
        f.score,
        pa.correct,
        pf.correct,
        256,
        ca.cycles,
        cf.cycles,
        ca.energy,
        cf.energy,
        a.net.count,
        f.net.count,
        a.g.arch.widths.join('-'),
        f.g.arch.widths.join('-'),
        s.stats().models,
        s.stats().designs,
      ].join(','),
    );
  }
  summary[dataset] = stat;
  console.log(dataset, stat);
}
fs.mkdirSync('examples/meta', { recursive: true });
fs.writeFileSync('examples/meta/comparison.csv', report.join('\n') + '\n');
fs.writeFileSync('examples/meta/summary.json', JSON.stringify(summary, null, 2) + '\n');
