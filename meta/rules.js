// Each rule writes a search policy for the NEXT batch. Its own offspring
// generator is part of the inherited data. No strings are executed as code.
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const N = node ? require('./network') : root.SilicaNet;
  const pick = (xs, r) => xs[Math.floor(r() * xs.length)];
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const different = (xs, x, r) =>
    pick(
      xs.filter((y) => y !== x),
      r,
    );
  const signals = ['peak', 'mean', 'median', 'floor'];
  const policyOps = ['selection', 'pressure', 'cross', 'steps', 'add', 'drop', 'swap'];
  const fields = [
    'reward',
    'parents',
    'mix',
    'edits',
    'strength',
    'keep',
    'breeders',
    'splice',
    'depth',
    'rewrite',
  ];
  const values = {
    parents: [1, 2, 3, 4],
    mix: [0, 0.25, 0.5, 0.75, 1],
    strength: [0, 1, 2, 3, 4],
    keep: [1, 2],
    breeders: [1, 2, 3, 4],
    splice: [0, 0.25, 0.5, 0.75, 1],
    depth: [1, 2, 3, 4],
  };
  const template = {
    reward: ['peak', 'peak', 'peak', 'mean', 'mean'],
    parents: 1,
    mix: 0.25,
    edits: [...policyOps, 'swap'],
    strength: 2,
    keep: 1,
    breeders: 2,
    splice: 0.25,
    depth: 2,
    rewrite: [...fields, 'rewrite', 'reward'],
  };
  function features(scores, best, worst) {
    const sorted = scores.slice().sort((a, b) => a - b);
    return {
      peak: best - sorted[0],
      mean: scores.reduce((s, x) => s + Math.max(0, worst - x), 0) / scores.length,
      median: worst - (sorted[1] + sorted[2]) / 2,
      floor: worst - sorted.at(-1),
    };
  }
  // A list is a discrete distribution. It can grow, shrink, or replace a
  // token, including the tokens that specify which fields to rewrite next.
  function editList(list, alphabet, r) {
    const i = Math.floor(r() * list.length),
      op = r();
    if (op < 0.25 && list.length < 12) list.push(pick(alphabet, r));
    else if (op < 0.5 && list.length > 2) list.splice(i, 1);
    else list[i] = different(alphabet, list[i], r);
  }
  function offspring(parent, mate, id, round, r) {
    const a = parent.code,
      code = clone(a);
    let donor = null;
    if (mate && r() < a.splice) {
      const field = pick(fields, r);
      code[field] = clone(mate.code[field]);
      donor = { id: mate.id, field };
    }
    // Read from the parent throughout. A rewritten instruction can first
    // affect reproduction when this child is itself selected as a parent.
    const ops = [];
    for (let i = 0; i < a.depth; i++) {
      const field = pick(a.rewrite, r);
      ops.push(field);
      if (field === 'rewrite') editList(code.rewrite, fields, r);
      else if (field === 'reward') editList(code.reward, signals, r);
      else if (field === 'edits') editList(code.edits, policyOps, r);
      else code[field] = different(values[field], code[field], r);
    }
    const changed = fields.filter((k) => JSON.stringify(code[k]) !== JSON.stringify(a[k]));
    return { id, born: round, parent: parent.id, donor, ops, changed, code };
  }
  function plan(rule, board, alter, r) {
    const c = rule.code;
    const ranked = board
      .map((x, i) => ({
        rank: i + 1,
        strategy: x.strategy,
        value: c.reward.reduce((s, k) => s + x.features[k], 0) / c.reward.length,
      }))
      .sort((a, b) => b.value - a.value);
    const first = pick(ranked.slice(0, c.parents), r);
    let strategy = first.strategy,
      mix = null;
    if (r() < c.mix) {
      const second = pick(
        ranked.filter((x) => x !== first),
        r,
      );
      mix = second.rank;
      const a = strategy.edits,
        b = second.strategy.edits;
      strategy = {
        ...strategy,
        edits: [...a.slice(0, Math.ceil(a.length / 2)), ...b.slice(Math.floor(b.length / 2))].slice(0, 12),
      };
    }
    return { rule, source: first.rank, mix, strategy: alter(strategy, r, c) };
  }
  function create(seed, frozen = false) {
    const r = N.random(seed ^ 0x85a43c8d);
    let serial = 0;
    const start = {
      id: ++serial,
      born: 1,
      parent: null,
      donor: null,
      ops: [],
      changed: [],
      code: clone(template),
    };
    let population = [start, ...Array.from({ length: 3 }, () => offspring(start, null, ++serial, 1, r))];
    return function advance(board, round, alter) {
      // Round 1 is shared warm-up. Later, order by realized external credit,
      // never by the mutable reward used inside plan().
      if (round > 1 && !frozen) {
        const ranked = board.map((x) => x.rule);
        const leader = ranked[0].code;
        population = ranked.slice(0, leader.keep);
        while (population.length < ranked.length) {
          const parent = pick(ranked.slice(0, leader.breeders), r);
          const mate = pick(
            ranked.filter((x) => x !== parent),
            r,
          );
          population.push(offspring(parent, mate, ++serial, round, r));
        }
      }
      return population.map((rule, i) =>
        plan(rule, board, alter, N.random(seed ^ Math.imul(0x7235df7b, round * 4 + i))),
      );
    };
  }
  const api = { create, features, offspring, plan, template };
  if (node) module.exports = api;
  else root.MetaRules = api;
})(globalThis);
