const fs = require('node:fs');
const joint = require('./search');
const verilog = require('../rtl');
const opts = Object.fromEntries(
  process.argv.slice(2).map((pair) => {
    const [k, v] = pair.split('=');
    if (!['seed', 'goal', 'population', 'budget', 'generations', 'resume', 'extend', 'out'].includes(k) || !v)
      throw Error('Expected key=value option');
    return [k, ['goal', 'resume', 'out'].includes(k) ? v : Number(v)];
  }),
);
const { resume, extend, out, ...config } = opts;
if (resume && Object.keys(config).length) throw Error('Cannot override restored search settings');
const sim = resume ? joint.resume(JSON.parse(fs.readFileSync(resume, 'utf8'))) : joint.create(config);
if (extend !== undefined) sim.extend(extend);
const { gen, best } = sim.finish(),
  saved = joint.checkpoint(sim);
if (saved.audit.passed !== saved.audit.total || saved.audit.original !== saved.audit.total)
  throw Error('Audit failed');
const dir = out || 'examples/joint-' + sim.config.goal + '-' + sim.config.seed + '-g' + gen;
saved.transfer = require('./transfer')(sim, best);
if (saved.transfer.passed !== saved.transfer.checks) throw Error('Unseen program error');
console.log(saved.transfer);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(dir + '/experiment.json', JSON.stringify(saved, null, 2) + '\n');
fs.writeFileSync(dir + '/compiler.js', joint.exportJS(best.spec));
fs.writeFileSync(dir + '/alu.v', verilog({ g: best.g.hardware, program: { ops: best.spec.ops } }));
for (const [name, w] of Object.entries(saved.workloads)) {
  fs.writeFileSync(dir + '/' + name + '.num', w.source + '\n');
  fs.writeFileSync(dir + '/' + name + '.bin', Buffer.from(w.bytes));
}
console.table(saved.comparison);
console.log(
  'Generation',
  gen,
  'designs',
  saved.tried,
  'over budget',
  saved.overBudget,
  'wrong',
  saved.invalid,
  'audit',
  saved.audit,
  dir,
);
