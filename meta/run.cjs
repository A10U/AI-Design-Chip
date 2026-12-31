const fs = require('node:fs'),
  path = require('node:path');
const M = require('./search'),
  A = require('./artifacts'),
  Tables = require('./table'),
  App = require('./app'),
  J = require('../evolution/search'),
  verilog = require('../rtl');
const opts = Object.fromEntries(
  process.argv.slice(2).map((pair) => {
    const [k, v] = pair.split('=');
    const texts = ['dataset', 'resume', 'out', 'table', 'answer'];
    if (![...Object.keys(M.defaults), ...texts, 'extend'].includes(k) || !v)
      throw Error('Expected key=value option');
    return [k, texts.includes(k) ? v : Number(v)];
  }),
);
const { out, resume, extend, table, answer, ...args } = opts;
// table=data.csv answer=column uses every other usable column as an input.
if (table) {
  const source = Tables.read(Tables.decode(fs.readFileSync(table), process.env.LANG || 'en')),
    columns = Tables.inspect(source),
    at = source.names.indexOf(answer);
  if (at < 0) throw Error('answer must be one of: ' + source.names.join(', '));
  const used = columns.flatMap((c, i) => (i !== at && Tables.usable(c) ? [i] : []));
  args.dataset = 'table';
  args.table = Tables.build(path.basename(table), source, columns, at, used);
}
if (resume && Object.keys(args).length) throw Error('Cannot override checkpoint settings');
const sim = resume ? A.resume(JSON.parse(fs.readFileSync(resume, 'utf8'))) : M.create(args);
if (extend) sim.extend(extend);
const h = sim.finish(),
  b = h.core.best,
  file = A.checkpoint(sim);
const dir = out || 'examples/core/' + sim.config.dataset + '-' + sim.config.seed + '-r' + h.round;
fs.mkdirSync(dir, { recursive: true });
const save = (name, content) => fs.writeFileSync(dir + '/' + name, content);
save('experiment.json', JSON.stringify(file, null, 2) + '\n');
const usable = ['table', 'pen'].includes(sim.config.dataset) && App.pack(sim, b);
save('predict.js', usable.columns ? App.library(usable) : A.modelJS(b));
if (usable) save('app.html', App.page(usable));
save('compiler.js', J.exportJS(b.deployment.spec));
save('alu.v', verilog({ g: b.g.hardware, program: { ops: b.deployment.spec.ops } }));
for (const [i, k] of b.deployment.kernels.entries()) {
  save('layer-' + (i + 1) + '.num', k.source + '\n');
  save('layer-' + (i + 1) + '.bin', Buffer.from(k.program.bytes));
}
const { table: _, ...shown } = sim.config;
console.log(shown, sim.stats(), h.attempts, 'slots per method');
for (const side of ['core', 'outer', 'adaptive', 'fixed'])
  console.log(side, h[side].best.g.arch, h[side].best.deployment.cost, file[side].test);
