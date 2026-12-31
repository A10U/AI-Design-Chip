const E = require('./engine');
const fs = require('node:fs');
const results = [
  'task,seed,designs,rejected,cycles,energy,area,source_lines,machine_instructions,test_passed,fixed_cycles,fixed_energy,matched_cycles,matched_energy',
];
for (const task in E.tasks) {
  const fixed = E.fixedControl({ ...E.defaults, task });
  const matched = E.fixedControl({ ...E.defaults, task }, true);
  const data = [];
  for (let seed = 0; seed < 30; seed++) {
    const sim = E.experiment({ task, seed }),
      { tried, rejected, best } = sim.finish();
    const { passed, total } = E.audit(sim.config, best);
    if (passed !== total) throw Error('failed audit');
    const { cycles, energy, area } = best.cost;
    results.push(
      [
        task,
        seed,
        tried,
        rejected,
        cycles,
        energy,
        area,
        best.source.split('\n').length,
        best.program.code.length,
        passed,
        fixed.cost.cycles,
        fixed.cost.energy,
        matched.cost.cycles,
        matched.cost.energy,
      ].join(','),
    );
    data.push(best.cost);
  }
  function median(key) {
    const a = data.map((c) => c[key]).sort((a, b) => a - b);
    return (a[14] + a[15]) / 2;
  }
  console.log(
    task,
    'median cycles',
    median('cycles'),
    'energy',
    median('energy'),
    'fixed',
    fixed.cost.cycles,
    fixed.cost.energy,
    'matched',
    matched.cost.cycles,
    matched.cost.energy,
    'both better than matched',
    data.filter((c) => c.energy < matched.cost.energy && c.cycles < matched.cost.cycles).length,
  );
}
fs.mkdirSync('examples', { recursive: true });
fs.writeFileSync('examples/sweep.csv', results.join('\n') + '\n');
