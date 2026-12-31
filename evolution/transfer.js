// Post-selection only. The search never sees the programs or scores from this suite.
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const E = node ? require('../engine') : root.Evo;
  const B = node ? require('../bridge') : root.SilicaBridge;
  const make = node ? require('./compiler') : root.createEvolvedCompiler;
  function transfer(sim, result) {
    let seed = 918273645;
    const sample = (n) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed * n) / 4294967296);
    };
    const inputs = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6'];
    function tree(depth) {
      if (!depth || (depth < 4 && sample(6) === 0)) return inputs[sample(inputs.length)];
      const op = ['add', 'sub', 'relu', 'mul'][sample(4)];
      return op === 'relu' ? [op, tree(depth - 1)] : [op, tree(depth - 1), tree(depth - 1)];
    }
    function evaluate(t, row) {
      if (typeof t === 'string') return row[t];
      const a = evaluate(t[1], row);
      if (t[0] === 'relu') return Math.max(0, a);
      const b = evaluate(t[2], row);
      if (t[0] === 'mul') return a * b;
      return t[0] === 'add' ? a + b : a - b;
    }
    const systems = [sim.base, result].map((b) => ({
      b,
      compiler: make(b.spec),
      metrics: { cycles: 0, energy: 0, spills: 0 },
    }));
    const seen = new Set(),
      report = {
        programs: 500,
        checks: 0,
        passed: 0,
        faster: 0,
        equal: 0,
        slower: 0,
        baseline: systems[0].metrics,
        selected: systems[1].metrics,
      };
    while (seen.size < report.programs) {
      const t = tree(4),
        id = JSON.stringify(t);
      if (seen.has(id)) continue;
      seen.add(id);
      const rows = Array.from({ length: 8 }, () => Object.fromEntries(inputs.map((k) => [k, sample(7) - 3])));
      const costs = systems.map(({ b, compiler, metrics }, i) => {
        const p = B.translate(compiler, compiler.printProgram(t), inputs, b.spec.ops);
        for (const row of rows) {
          const valid = E.execute({ inputs }, p, row) === evaluate(t, row);
          if (i) {
            report.checks++;
            if (valid) report.passed++;
          } else if (!valid) throw Error('Baseline mismatch');
        }
        const cost = E.estimate(b.g.hardware, p);
        for (const k of Object.keys(metrics)) metrics[k] += cost[k];
        return cost.cycles;
      });
      if (costs[1] < costs[0]) report.faster++;
      else if (costs[1] > costs[0]) report.slower++;
      else report.equal++;
    }
    return report;
  }
  if (node) module.exports = transfer;
  else root.measureTransfer = transfer;
})(globalThis);
