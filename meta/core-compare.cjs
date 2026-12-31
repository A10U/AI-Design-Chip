const fs = require('node:fs');
const N = require('./network'),
  M = require('./search');
const methods = ['core', 'locked', 'outer'];
const rows = [];
const summary = {};
const dir = 'examples/core';
function totals() {
  return {
    runs: 0,
    points: 0,
    methods: Object.fromEntries(
      methods.map((k) => [k, { correct: 0, cycles: 0, energy: 0, parameters: 0, score: 0 }]),
    ),
    against: Object.fromEntries(
      methods
        .slice(1)
        .map((k) => [
          k,
          { wins: 0, ties: 0, losses: 0, accuracyWins: 0, accuracyTies: 0, accuracyLosses: 0 },
        ]),
    ),
    changedChoice: 0,
    changedCriterion: 0,
    changedTraining: 0,
    changedCredit: 0,
  };
}
summary.all = totals();
for (const dataset of Object.keys(N.datasets)) {
  summary[dataset] = totals();
  for (let seed = 0; seed < 30; seed++) {
    const s = M.create({ dataset, seed }, { coreControl: true, guard: false }),
      h = s.finish();
    const row = { dataset, seed, slots: h.attempts };
    const base = require('./core').base;
    const traces = s.history.slice(1).map((x) => x.core.criteria);
    const changed = (k) =>
      traces.some((x) => JSON.stringify(x.trials[0].program[k]) !== JSON.stringify(base[k]));
    row.changedChoice = Number(traces.some((t) => t.selected !== t.reference));
    row.changedCriterion = Number(changed('quality') || changed('cost'));
    row.changedTraining = Number(changed('update'));
    row.changedCredit = Number(changed('credit'));
    for (const k of methods) {
      const b = h[k].best,
        a = M.audit(b, s.data.test);
      if (a.matches !== a.total) throw Error('VM mismatch');
      const { cycles, energy } = b.deployment.cost;
      const metrics = { correct: a.correct, cycles, energy, parameters: b.net.count, score: b.score };
      for (const [key, value] of Object.entries(metrics)) {
        row[k + '_' + key] = value;
        for (const stat of [summary.all, summary[dataset]]) stat.methods[k][key] += value;
      }
    }
    rows.push(row);
    for (const stat of [summary.all, summary[dataset]]) {
      stat.runs++;
      stat.points += s.data.test.length;
      for (const key of ['changedChoice', 'changedCriterion', 'changedTraining', 'changedCredit'])
        stat[key] += row[key];
      for (const [k, count] of Object.entries(stat.against)) {
        const d = row.core_score - row[k + '_score'],
          a = row.core_correct - row[k + '_correct'];
        count[Math.abs(d) <= 1e-10 ? 'ties' : d < 0 ? 'wins' : 'losses']++;
        count[a === 0 ? 'accuracyTies' : a > 0 ? 'accuracyWins' : 'accuracyLosses']++;
      }
    }
  }
}
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(
  dir + '/comparison.csv',
  [Object.keys(rows[0]), ...rows.map(Object.values)].map((x) => x.join(',')).join('\n') + '\n',
);
fs.writeFileSync(dir + '/summary.json', JSON.stringify(summary, null, 2) + '\n');
console.log(summary.all);
