const fs = require('node:fs');
const joint = require('./search');
const transfer = require('./transfer');
const lines = [
  'seed,goal,cycles,energy,reference_cycles,reference_energy,unseen_cycles,unseen_energy,unseen_reference_cycles,unseen_reference_energy,correct,checks',
];
for (const goal of ['balanced', 'general']) {
  let main = 0,
    extra = 0;
  for (let seed = 0; seed < 30; seed++) {
    const sim = joint.create({ seed, goal });
    const b = sim.finish().best,
      t = transfer(sim, b);
    if (t.passed !== t.checks) throw Error('Wrong output');
    const m = b.metrics,
      r = sim.base.metrics;
    if (m.cycles < r.cycles && m.energy < r.energy) main++;
    if (t.selected.cycles < t.baseline.cycles && t.selected.energy < t.baseline.energy) extra++;
    lines.push(
      [
        seed,
        goal,
        m.cycles,
        m.energy,
        r.cycles,
        r.energy,
        t.selected.cycles,
        t.selected.energy,
        t.baseline.cycles,
        t.baseline.energy,
        t.passed,
        t.checks,
      ].join(','),
    );
  }
  console.log(goal, 'lower cycles and energy: training', main, '/30, unseen', extra, '/30');
}
fs.writeFileSync('examples/joint-comparison.csv', lines.join('\n') + '\n');
