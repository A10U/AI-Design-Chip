// Run with node experiment.js [residual|gate|distance] [seed] [balanced|speed|energy] [area budget]
const fs = require('node:fs');
const Evo = require('./engine');
const verilog = require('./rtl');
const [task = 'residual', seed = '42', goal = 'balanced', budget = '96'] = process.argv.slice(2);
const sim = Evo.experiment({ task, seed: +seed, goal, budget: +budget });
const result = sim.finish();
const audit = Evo.audit(sim.config, result.best);
if (audit.passed !== audit.total) throw Error('Failed independent tests');
const control = Evo.fixedControl(sim.config);
const matched = Evo.fixedControl(sim.config, true);
const prefix = 'examples/' + task + '-' + seed + '-' + goal + '-' + budget;
fs.mkdirSync('examples', { recursive: true });
fs.writeFileSync(prefix + '.v', verilog(result.best));
fs.writeFileSync(
  prefix + '.json',
  JSON.stringify(
    {
      config: sim.config,
      batch: Evo.batch,
      inputs: Evo.tasks[task].inputs,
      formula: Evo.tasks[task].formula,
      selected: result,
      audit,
      control,
      matched,
      history: sim.history.map((h) => ({
        gen: h.gen,
        score: h.best.score,
        cost: h.best.cost,
        source: h.best.source,
      })),
    },
    null,
    2,
  ) + '\n',
);
console.log(result.best.source);
console.table({
  initial: sim.history[0].best.cost,
  fixedISA: control.cost,
  matched: matched.cost,
  selected: result.best.cost,
});
console.log(audit.passed + '/' + audit.total, 'passed. Exported', prefix);
