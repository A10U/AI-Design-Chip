const fs = require('node:fs');
const M = require('./search'),
  A = require('./artifacts'),
  J = require('../evolution/search'),
  verilog = require('../rtl');
const opts = Object.fromEntries(
  process.argv.slice(2).map((pair) => {
    const [k, v] = pair.split('=');
    if (![...Object.keys(M.defaults), 'out', 'resume', 'extend'].includes(k) || !v)
      throw Error('Expected key=value option');
    return [k, ['dataset', 'resume', 'out'].includes(k) ? v : Number(v)];
  }),
);
const { out, resume, extend, ...args } = opts;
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
save('predict.js', A.modelJS(b));
save('compiler.js', J.exportJS(b.deployment.spec));
save('alu.v', verilog({ g: b.g.hardware, program: { ops: b.deployment.spec.ops } }));
for (const [i, k] of b.deployment.kernels.entries()) {
  save('layer-' + (i + 1) + '.num', k.source + '\n');
  save('layer-' + (i + 1) + '.bin', Buffer.from(k.program.bytes));
}
console.log(sim.config, sim.stats(), h.attempts, 'slots per method');
for (const side of ['core', 'outer', 'adaptive', 'fixed'])
  console.log(side, h[side].best.g.arch, h[side].best.deployment.cost, file[side].test);
