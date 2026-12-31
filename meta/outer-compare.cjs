const fs = require('node:fs');
const N = require('./network'),
  M = require('./search');
const methods = ['outer', 'frozen', 'adaptive', 'fixed'];
const rows = [];
const summary = {};
const dir = 'examples/outer';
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
    usedModifiedRewriter: 0,
  };
}
summary.all = totals();
for (const dataset of Object.keys(N.datasets)) {
  summary[dataset] = totals();
  for (let seed = 0; seed < 30; seed++) {
    const s = M.create({ dataset, seed }, { control: true }),
      h = s.finish();
    const row = { dataset, seed, slots: h.attempts };
    // Count only rules that reproduced using an altered rewrite list or depth
    // and whose offspring went on to propose candidates.
    const modified = new Set();
    for (const step of s.history.slice(1, -1)) {
      for (const { rule } of step.outer.next) {
        if (rule.parent && modified.has(rule.parent)) row.usedModifiedRewriter = 1;
        if (rule.changed.some((k) => ['depth', 'rewrite'].includes(k))) modified.add(rule.id);
      }
    }
    row.usedModifiedRewriter ||= 0;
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
      stat.usedModifiedRewriter += row.usedModifiedRewriter;
      for (const [k, count] of Object.entries(stat.against)) {
        const d = row.outer_score - row[k + '_score'],
          a = row.outer_correct - row[k + '_correct'];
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
