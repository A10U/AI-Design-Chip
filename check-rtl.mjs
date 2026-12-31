// Optional: install @yowasp/yosys to reproduce the datapath check.
import { runYosys } from '@yowasp/yosys';
import assert from 'node:assert/strict';
import E from './engine.js';
import rtl from './rtl.js';
import joint from './evolution/search.js';
const core = process.argv.includes('--core');
const outer = core || process.argv.includes('--outer');
const neural = outer || process.argv.includes('--meta');
const shared = process.argv.includes('--joint');
const general = !process.argv.includes('--balanced');
const result = shared
  ? joint.create({ goal: general ? 'general' : 'balanced' }).finish().best
  : E.experiment().finish().best;
const trained = neural
  ? (await import('./meta/search.js')).default.create().finish()[core ? 'core' : outer ? 'outer' : 'adaptive']
      .best
  : null;
const design = neural
  ? { g: trained.g.hardware, program: { ops: trained.deployment.spec.ops } }
  : shared
    ? { g: result.g.hardware, program: { ops: result.spec.ops } }
    : result;
// Written by hand, independent of the RTL generator.
const meaning = {
  mul: (a, b) => a * b,
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  relu: (a) => Math.max(0, a),
  u_ra: (a, b) => Math.max(0, a) + b,
  u_ma: (a, b, c) => a * b + c,
  u_aa: (a, b, c) => a + b + c,
  u_mar: (a, b, c) => Math.max(0, a * b + c),
};
const gold = design.program.ops.map(({ name }) => {
  assert.ok(Object.hasOwn(meaning, name), 'No reference for ' + name);
  return meaning[name];
});
const lanes = design.g.lanes,
  pack = (arr) =>
    arr
      .slice()
      .reverse()
      .map((x) => (x >>> 0).toString(2).padStart(32, '0'))
      .join('');
const expected = [],
  cmds = ['read_verilog alu.v', 'prep -top silica_alu', 'check -assert'];
for (let op = 0; op < gold.length; op++)
  for (let i = 0; i < 12; i++) {
    const vectors = Array.from({ length: 4 }, (_, k) =>
      Array.from({ length: lanes }, (_, j) => ((i * 7 + j * (k + 3) + k * 5) % 17) - 8),
    );
    const inputs = vectors.map((v, k) => '-set in' + k + ' ' + lanes * 32 + "'b" + pack(v)).join(' ');
    cmds.push('eval -set opcode ' + op + ' ' + inputs + ' -show out');
    expected.push(pack(vectors[0].map((_, j) => gold[op](...vectors.map((v) => v[j])))));
  }
let log = '';
await runYosys(
  ['-s', 'run.ys'],
  { 'run.ys': cmds.join('\n') + '\n', 'alu.v': rtl(design) },
  {
    stdout: (b) => {
      if (b) log += Buffer.from(b).toString();
    },
  },
);
const outputs = [...log.matchAll(/Eval result: .*?\d+'([01xz]+)\./g)].map((m) => m[1]);
assert.deepEqual(outputs, expected);
console.log(
  'Yosys PASS',
  outputs.length,
  'vectors,',
  outputs.length * lanes,
  'lane outputs ·',
  design.program.ops.map((r) => r.name).join(' '),
);
