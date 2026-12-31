// Build a complete chip from a saved experiment, simulate it clock by clock and
// compare every raw score with the original network. --fpga also places it.
// usage: node fpga/verify.mjs examples/core/digits-0-r16 [--fpga]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runYosys } from '@yowasp/yosys';
import N from '../meta/network.js';
import D from '../meta/digits.js';
import generator from './chip.js';
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2];
if (!dir) throw Error('Expected an experiment folder');
const file = JSON.parse(fs.readFileSync(path.join(dir, 'experiment.json'), 'utf8')),
  { network: net, deployment } = file.core;
const { source, ...spec } = generator.chip(file.core),
  { lanes, inputs, outputs } = spec,
  designed = file.core.genome.hardware.regs;
const collect = (log) => ({
  stdout: (b) => b && log.push(Buffer.from(b)),
  stderr: (b) => b && log.push(Buffer.from(b)),
});

// Digits: every image of the 13 unseen writers. Other data: the run's test split.
const rows =
  file.config.dataset === 'digits'
    ? Array.from({ length: D.test.length / 65 }, (_, i) => {
        const v = Array.from(D.test.slice(i * 65, i * 65 + 65), (c) => c.charCodeAt(0) - 97);
        return { label: v.pop(), v: v.map((x) => x / 16) };
      })
    : N.dataset(file.config.dataset, file.config.seed, file.config.table).test;
const count = rows.length;
const padded = [...rows, ...rows.slice(0, (lanes - (count % lanes)) % lanes)];
const stimulus = Int32Array.from(
  padded.flatMap((r) => N.vector(r).map((x) => Math.round(x * net.inputScale))),
);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'silica-'));
const log = [];
const built = await runYosys(
  ['-q', '-p', 'read_verilog chip.v; hierarchy -top silica_chip; check -assert; write_cxxrtl model.cc'],
  { 'chip.v': source },
  collect(log),
);
fs.writeFileSync(path.join(tmp, 'model.cc'), built['model.cc']);
const yosys = path.dirname(fileURLToPath(import.meta.resolve('@yowasp/yosys')));
execFileSync('tar', ['-xf', path.join(yosys, 'yosys-resources.0.tar'), '-C', tmp, 'include/backends/cxxrtl']);
execFileSync('clang++', [
  '-std=c++17',
  '-O2',
  '-w',
  '-I' + path.join(tmp, 'include/backends/cxxrtl/runtime'),
  '-I' + tmp,
  '-DLANES=' + lanes,
  '-DINPUTS=' + inputs,
  '-DOUTPUTS=' + outputs,
  '-DINPUT_BITS=' + spec.inputBits,
  '-DLABEL_BITS=' + spec.labelBits,
  path.join(here, 'sim.cpp'),
  '-o',
  path.join(tmp, 'sim'),
]);
const sim = spawnSync(path.join(tmp, 'sim'), { input: Buffer.from(stimulus.buffer), maxBuffer: 1 << 28 });
if (sim.status !== 0) throw Error('Simulation failed: ' + sim.stderr);
const out = new Int32Array(new Uint8Array(sim.stdout).buffer),
  width = outputs + 1;
assert.equal(out.length, padded.length * width);
let correct = 0;
padded.forEach((row, i) => {
  const expected = N.forward(net, N.vector(row)),
    got = out.slice(i * width, (i + 1) * width);
  assert.deepEqual([...got.slice(1)], expected, 'Scores differ for sample ' + i);
  assert.equal(got[0], N.classify(expected), 'Label differs for sample ' + i);
  if (i < count) correct += Number(got[0] === row.label);
});
const [samples, load, run] = String(sim.stderr).trim().split(' ').map(Number);
const per256 = (n) => Math.round((n / samples) * 256);
const report = {
  model: [inputs, ...file.core.genome.arch.widths, outputs].join(' -> '),
  lanes,
  // Only shown when the chip has more registers than the evolved design.
  ...(spec.registers > Math.max(1, designed) && { registers: { designed, built: spec.registers } }),
  samples: count,
  scoresMatched: samples * outputs,
  correct,
  accuracy: correct / count,
  cyclesPer256: { estimated: deployment.cost.cycles, run: per256(run), withLoading: per256(run + load) },
};
fs.writeFileSync(path.join(dir, 'chip.v'), source);
if (process.argv.includes('--fpga')) report.fpga = await place();
fs.writeFileSync(path.join(dir, 'chip-report.json'), JSON.stringify(report, null, 2) + '\n');
fs.rmSync(tmp, { recursive: true });
console.log(JSON.stringify(report, null, 1));

// Lattice ECP5 is the largest family with a fully open toolchain.
async function place() {
  const { runNextpnrEcp5 } = await import('@yowasp/nextpnr-ecp5');
  const logs = [];
  const netlist = await runYosys(
    ['-q', '-p', 'read_verilog chip.v; synth_ecp5 -top silica_top -json chip.json'],
    { 'chip.v': source },
    collect(logs),
  );
  const text = [];
  let result;
  try {
    result = await runNextpnrEcp5(
      [
        '--85k',
        '--package',
        'CABGA381',
        '--speed',
        '6',
        '--json',
        'chip.json',
        '--freq',
        '50',
        '--seed',
        '1',
        '--lpf-allow-unconstrained',
        '--timing-allow-fail',
        '--report',
        'report.json',
        '--textcfg',
        'chip.config',
      ],
      { 'chip.json': netlist['chip.json'] },
      collect(text),
    );
  } catch (error) {
    throw Error('Placement failed\n' + Buffer.concat(text).toString().slice(-3000), { cause: error });
  }
  const r = JSON.parse(result['report.json']);
  fs.writeFileSync(path.join(os.tmpdir(), 'nextpnr.log'), Buffer.concat(text));
  const mhz = Object.values(r.fmax)[0].achieved;
  return {
    device: 'LFE5U-85F-6CABGA381',
    fmaxMHz: Number(mhz.toFixed(2)),
    imagesPerSecond: Math.floor((mhz * 1e6) / ((run + load) / samples)),
    used: Object.fromEntries(
      Object.entries(r.utilization)
        .filter(([, u]) => u.used)
        .map(([k, u]) => [k, u.used + '/' + u.available]),
    ),
  };
}
