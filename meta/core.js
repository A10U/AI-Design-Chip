// Typed, bounded expression trees. Evaluators never receive examples from
// validation B, test data, or the fixed score used in the comparison chart.
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const N = node ? require('./network') : root.SilicaNet;
  const R = node ? require('./rules') : root.MetaRules;
  const pick = (xs, r) => xs[Math.floor(r() * xs.length)];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const ops = {
    avg: (a, b) => (a + b) / 2,
    max: (a, b) => Math.max(a, b),
    min: (a, b) => Math.min(a, b),
    blend: (a, b) => 0.75 * a + 0.25 * b,
    sum: (a, b) => a + b,
  };
  const leaves = {
    quality: ['loss', 'error', 'brier', 'worstClass'],
    cost: ['time', 'energy', 'size', 'area', 'bytes'],
    credit: ['peak', 'mean', 'median', 'floor'],
    update: ['adam', 'rms', 'momentum', 'sign'],
  };
  const fields = Object.keys(leaves);
  const base = {
    id: 1,
    parent: null,
    donor: null,
    born: 0,
    quality: ['sum', 'loss', 'error'],
    cost: ['avg', 'time', 'energy'],
    credit: ['blend', 'peak', 'mean'],
    update: 'adam',
  };
  function calculate(tree, values) {
    if (typeof tree === 'string') return values[tree];
    const [op, l, r] = tree;
    return ops[op](calculate(l, values), calculate(r, values));
  }
  function evaluateFormula(c, v) {
    return calculate(c.quality, v) + 0.04 * calculate(c.cost, v);
  }
  // A formula can name time yet ignore it, as in min(time, area).
  function usesTime(c, v) {
    return calculate(c.cost, { ...v, time: v.time + 1 }) !== calculate(c.cost, v);
  }
  // True when time moves the cost at every point: min and max can hide one
  // branch, so both need time. The other operators always pass it through.
  function timed(t) {
    if (typeof t === 'string') return t === 'time';
    const test = t[0] === 'min' || t[0] === 'max' ? 'every' : 'some';
    return t.slice(1)[test](timed);
  }
  function expression(t) {
    return typeof t === 'string' ? t : t[0] + '(' + expression(t[1]) + ', ' + expression(t[2]) + ')';
  }
  // Replace a subtree or one instruction, allowing growth and pruning.
  function edit(tree, field, r, depth = 0) {
    const choices = leaves[field],
      limit = field === 'update' ? 2 : 3;
    const operators = field === 'update' ? ['avg', 'blend', 'minAbs', 'maxAbs'] : Object.keys(ops);
    if (Array.isArray(tree)) {
      const roll = r();
      if (roll < 0.16) return pick(tree.slice(1), r);
      if (roll < 0.43)
        return [
          pick(
            operators.filter((op) => op !== tree[0]),
            r,
          ),
          tree[1],
          tree[2],
        ];
      const i = r() < 0.5 ? 1 : 2,
        copy = tree.slice();
      copy[i] = edit(tree[i], field, r, depth + 1);
      return copy;
    }
    const other = pick(
      choices.filter((x) => x !== tree),
      r,
    );
    return depth < limit && r() < 0.62 ? [pick(operators, r), tree, other] : other;
  }
  function breed(parent, mate, id, born, r, guard = false) {
    const c = { ...parent, id, born, parent: parent.id, donor: null };
    function change(field) {
      let next;
      do next = edit(c[field], field, r);
      while (guard && field === 'cost' && !timed(next));
      c[field] = next;
    }
    if (mate && r() < 0.45) {
      const field = pick(fields, r);
      c[field] = mate[field];
      c.donor = { id: mate.id, field };
    }
    const key = pick(fields, r);
    change(key);
    if (r() < 0.45) {
      const second = pick(
        fields.filter((x) => x !== key),
        r,
      );
      change(second);
    }
    if (fields.every((k) => same(c[k], parent[k]))) change(key);
    return c;
  }
  function create(data, budget, seed, { lock = false, guard = false } = {}) {
    const half = data.validation.length / 2,
      a = data.validation.slice(0, half),
      b = data.validation.slice(half);
    const r = N.random(seed ^ 0x35a7fe11);
    const cache = new WeakMap();
    function measure(x) {
      if (cache.has(x)) return cache.get(x);
      const va = N.evaluate(x.net, a),
        vb = N.evaluate(x.net, b);
      let brier = 0;
      const errors = {},
        seen = {};
      for (const p of a) {
        const out = N.read(x.net, p);
        brier += out.brier;
        errors[p.label] = (errors[p.label] || 0) + Number(out.label !== p.label);
        seen[p.label] = (seen[p.label] || 0) + 1;
      }
      const c = x.deployment.cost;
      const features = {
        loss: va.loss,
        error: 1 - va.accuracy,
        brier: brier / a.length,
        worstClass: Math.max(...Object.keys(seen).map((k) => errors[k] / seen[k])),
        time: Math.log1p(c.cycles / 1000),
        energy: Math.log1p(c.energy / 30000),
        size: Math.log1p(x.net.count / 20),
        area: c.area / budget,
        bytes: Math.log1p(c.bytes / 30),
      };
      const judge =
        vb.loss +
        0.2 * (1 - vb.accuracy) +
        0.022 * features.time +
        0.016 * features.energy +
        0.009 * features.size;
      cache.set(x, { features, judge });
      return { features, judge };
    }
    function score(c, x) {
      return evaluateFormula(c, measure(x).features);
    }
    function rank(c, xs) {
      return xs.map((x, i) => ({ i, value: score(c, x) })).sort((x, y) => x.value - y.value);
    }
    let serial = 1;
    const copies = () => Array.from({ length: 3 }, () => ({ ...base, id: ++serial }));
    let kernels = [
      base,
      ...(lock ? copies() : Array.from({ length: 3 }, () => breed(base, null, ++serial, 1, r, guard))),
    ];
    function advance(parents, batches, round) {
      const models = [...new Set([...parents, ...batches.flat()])];
      // Each program nominates on exactly the same slate as its peers. Its
      // training rule also has to produce useful children in its own four slots.
      const trials = kernels
        .map((program, i) => {
          const global = rank(program, models)[0],
            own = rank(program, batches[i])[0];
          const judgeGlobal = measure(models[global.i]).judge,
            judgeOwn = measure(batches[i][own.i]).judge;
          return {
            program,
            slot: i,
            nominee: global.i,
            own: own.i,
            judgeGlobal,
            judgeOwn,
            judge: (judgeGlobal + judgeOwn) / 2,
          };
        })
        .sort((x, y) => x.judge - y.judge);
      const winner = trials[0].program;
      const ranking = rank(winner, models),
        pool = ranking.slice(0, 8).map((t) => models[t.i]);
      const before = rank(winner, parents);
      const board = batches.map((batch) => {
        const scores = batch.map((x) => score(winner, x));
        const features = R.features(scores, before[0].value, before.at(-1).value);
        return { scores, features, reward: calculate(winner.credit, features), top: Math.min(...scores) };
      });
      const reference = rank(base, models)[0];
      const audit = {
        trials,
        selected: ranking[0].i,
        reference: reference.i,
        internal: ranking[0].value,
        referenceUnderWinner: score(winner, models[reference.i]),
        measurements: models.map(measure),
        batches: batches.map((batch) => batch.map((x) => models.indexOf(x))),
      };
      if (!lock) {
        const runner = trials[1].program;
        kernels = [
          winner,
          breed(winner, runner, ++serial, round + 1, r, guard),
          breed(runner, winner, ++serial, round + 1, r, guard),
          breed(winner, null, ++serial, round + 1, r, guard),
        ];
      }
      return { audit, pool, board };
    }
    return { advance, programs: () => kernels, score, rank };
  }
  const api = { base, create, calculate, evaluateFormula, usesTime, timed, expression, breed, fields };
  if (node) module.exports = api;
  else root.SilicaCore = api;
})(globalThis);
