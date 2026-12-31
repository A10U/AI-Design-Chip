// EvoSilicon — synchronous, deterministic, dependency-free co-design experiment.
(function (root) {
  'use strict';
  const T = typeof I18N === 'undefined' ? (s, ...v) => String.raw({ raw: s }, ...v) : I18N.T;
  const primitives = ['mul', 'add', 'sub', 'relu'];
  const op = (name, ...args) => [name, ...args];
  const activation = (x) => op('relu', x);
  function dot(n, w = 'w', bias = 'b') {
    let acc = bias;
    for (let i = 0; i < n; i++) acc = op('add', op('mul', 'x' + i, w + i), acc);
    return acc;
  }
  const tasks = {
    residual: {
      title: 'Residual ReLU',
      formula: 'ReLU(x · w + b) + s',
      tree: op('add', activation(dot(4)), 's'),
      ref: (a) => Math.max(0, a.x0 * a.w0 + a.x1 * a.w1 + a.x2 * a.w2 + a.x3 * a.w3 + a.b) + a.s,
    },
    gate: {
      title: 'Gated MLP',
      formula: 'ReLU(x · w + b) × (x · v + c)',
      tree: op('mul', activation(dot(3)), dot(3, 'v', 'c')),
      ref: (a) =>
        Math.max(0, a.x0 * a.w0 + a.x1 * a.w1 + a.x2 * a.w2 + a.b) *
        (a.x0 * a.v0 + a.x1 * a.v1 + a.x2 * a.v2 + a.c),
    },
    distance: {
      title: 'Squared distance',
      formula: 'Σ (xᵢ − wᵢ)²',
      tree: Array.from({ length: 4 }, (_, i) => {
        const d = op('sub', 'x' + i, 'w' + i);
        return op('mul', d, d);
      }).reduce((a, b) => op('add', b, a)),
      ref: (a) => (a.x0 - a.w0) ** 2 + (a.x1 - a.w1) ** 2 + (a.x2 - a.w2) ** 2 + (a.x3 - a.w3) ** 2,
    },
  };
  const tree = Array.isArray,
    kids = (t) => t.slice(1);
  const leaves = (t) => (tree(t) ? kids(t).flatMap(leaves) : [t]);
  const size = (t) => (tree(t) ? 1 + kids(t).reduce((n, x) => n + size(x), 0) : 0);
  const shape = (t) => (tree(t) ? t[0] + '(' + kids(t).map(shape).join(',') + ')' : '_');
  const letter = (i) => String.fromCharCode(97 + i);
  function describe(t) {
    let i = 0;
    function pretty(x) {
      if (!tree(x)) return letter(i++);
      const [l, r] = kids(x).map(pretty);
      if (x[0] === 'relu') return 'relu(' + l + ')';
      return '(' + l + ' ' + { add: '+', sub: '−', mul: '×' }[x[0]] + ' ' + r + ')';
    }
    return pretty(t);
  }
  function random(seed) {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }
  function samples(task, n, seed) {
    const roll = random(seed);
    return Array.from({ length: n }, (_, i) =>
      Object.fromEntries(task.inputs.map((k) => [k, i < 3 ? [0, -8, 8][i] : Math.floor(roll() * 17) - 8])),
    );
  }
  // Grow connected fragments from the workload. Holes are arguments, not constants.
  function fragments(expr) {
    if (!tree(expr)) return [];
    let parts = [[expr[0]]];
    for (const child of kids(expr)) {
      parts = parts.flatMap((p) =>
        [null, ...fragments(child)]
          .map((c) => [...p, c])
          .filter((q) => size(q) <= 6 && leaves(q).length <= 7),
      );
    }
    return parts;
  }
  for (const task of Object.values(tasks)) {
    task.inputs = [...new Set(leaves(task.tree))].sort();
    const pool = new Map();
    (function visit(t) {
      if (!tree(t)) return;
      for (const p of fragments(t)) if (size(p) > 1) pool.set(shape(p), p);
      kids(t).forEach(visit);
    })(task.tree);
    task.pool = [...pool.values()];
    task.training = samples(task, 24, 472);
  }
  const baseline = () => ({ lanes: 1, banks: 1, regs: 1, overlap: false, rules: [] });
  const hardOK = (p) => size(p) <= 3 && leaves(p).length <= 4;
  function vocabulary(g) {
    const names = new Set();
    return [
      ...primitives.map((name, i) => ({
        name,
        pat: op(name, ...(i === 3 ? [null] : [null, null])),
        kind: 'base',
      })),
      ...g.rules.map(({ pat, hw }) => {
        const prefix = hw ? 'u' : 'f';
        const letters = (t) => (tree(t) ? kids(t).map(letters).join('') + t[0][0] : '');
        let name = prefix + '_' + letters(pat);
        while (names.has(name)) name += 'x';
        names.add(name);
        return { name, pat, kind: hw ? 'hardware' : 'macro' };
      }),
    ].map((r) => ({ ...r, arity: leaves(r.pat).length, expr: describe(r.pat) }));
  }
  function bind(pattern, t, params) {
    if (!tree(pattern)) {
      params.push(t);
      return true;
    }
    return tree(t) && pattern[0] === t[0] && kids(pattern).every((p, i) => bind(p, t[i + 1], params));
  }
  function expand(p, values) {
    let i = 0;
    const fill = (x) => (tree(x) ? op(x[0], ...kids(x).map(fill)) : values[i++]);
    return fill(p);
  }
  // Minimum-cost tree cover. A language macro can also lower to multiple native opcodes.
  function cover(expr, rules, native) {
    const memo = new Map();
    function choose(t) {
      if (!tree(t)) return { cost: 0, id: t };
      if (memo.has(t)) return memo.get(t);
      let best;
      for (const rule of rules) {
        if (native && rule.kind === 'macro') continue;
        const params = [];
        if (!bind(rule.pat, t, params)) continue;
        const args = params.map(choose);
        const cost = args.reduce((sum, a) => sum + a.cost, 1 + (native ? 0 : rule.arity * 0.08));
        if (!best || cost < best.cost - 1e-9) best = { rule, args, cost };
      }
      memo.set(t, best);
      return best;
    }
    const code = [],
      seen = new Map();
    function emit(node, top = false) {
      if (node.id) return node.id;
      if (seen.has(node)) return seen.get(node);
      const args = node.args.map((a) => emit(a));
      const dest = top ? 'y' : 'r' + code.length;
      code.push({ dest, name: node.rule.name, args });
      seen.set(node, dest);
      return dest;
    }
    emit(choose(expr), true);
    return code;
  }
  const sourceOf = (code) =>
    code.map((c) => c.dest + ' = ' + c.name + '(' + c.args.join(', ') + ')').join('\n');
  function parse(task, rules, source) {
    const env = new Map(task.inputs.map((k) => [k, k]));
    const rows = source.trim().split(/\n/);
    if (rows.length > 64 || source.length > 4096) throw Error(T`โปรแกรมยาวเกิน 64 บรรทัดหรือ 4,096 ตัวอักษร`);
    let count = 0;
    rows.forEach((line, i) => {
      const err = (msg) => {
        throw Error(T`บรรทัด ${i + 1}` + ' · ' + msg);
      };
      const match = /^\s*([a-z]\w*)\s*=\s*([a-z]\w*)\s*\(([^()]*)\)\s*$/.exec(line);
      if (!match) err(T`ใช้รูปแบบ r0 = mul(x0, w0)`);
      const [, out, name, list] = match,
        rule = rules.find((r) => r.name === name);
      if (!rule) err(T`ไม่มีคำสั่ง ${name} ในภาษารุ่นนี้`);
      if (env.has(out)) err(T`กำหนดชื่อตัวแปรซ้ำ`);
      if ((out === 'y') !== (i === rows.length - 1)) err(T`ต้องส่งผลลัพธ์ให้ y ในบรรทัดสุดท้าย`);
      const args = list.split(',').map((s) => s.trim());
      if (args.length !== rule.arity) err(T`${name} ต้องรับ ${rule.arity} ค่า`);
      for (const a of args) if (!env.has(a)) err(T`ไม่พบตัวแปร ${a}`);
      const t = expand(
        rule.pat,
        args.map((a) => env.get(a)),
      );
      // Bound expanded size before traversal, including shared expressions.
      count = sizeLimited(t, 256);
      if (count > 256) err(T`นิพจน์ใหญ่เกินขอบเขต`);
      env.set(out, t);
    });
    return env.get('y');
  }
  function sizeLimited(t, limit) {
    if (!tree(t)) return 0;
    let n = 1;
    for (const c of kids(t)) {
      n += sizeLimited(c, limit - n);
      if (n > limit) break;
    }
    return n;
  }
  function compile(task, rules, source) {
    const ops = rules.filter((r) => r.kind !== 'macro');
    const code = cover(parse(task, rules, source), ops, true);
    const ids = new Map(task.inputs.map((k, i) => [k, i]));
    const bytes = [];
    for (const { name, args, dest } of code) {
      if (ids.size >= 256) throw Error(T`เกินขีดจำกัดที่อยู่ 8 บิต`);
      ids.set(dest, ids.size);
      bytes.push(
        ops.findIndex((r) => r.name === name),
        ids.get(dest),
        ...args.map((a) => ids.get(a)),
      );
    }
    return { ops, code, bytes };
  }
  function execute(task, program, input) {
    const reg = task.inputs.map((k) => input[k]);
    const { bytes, ops } = program;
    let pc = 0,
      last;
    function read(p) {
      if (!tree(p)) return reg[bytes[pc++]];
      const a = read(p[1]);
      if (p[0] === 'relu') return Math.max(0, a);
      const b = read(p[2]);
      return p[0] === 'mul' ? a * b : p[0] === 'add' ? a + b : a - b;
    }
    while (pc < bytes.length) {
      const rule = ops[bytes[pc++]];
      last = bytes[pc++];
      reg[last] = read(rule.pat);
      if (!Number.isSafeInteger(reg[last])) throw Error(T`ผลคำนวณเกินขอบเขตจำนวนเต็มที่รองรับ`);
    }
    return reg[last];
  }
  function verify(task, program, rows) {
    let passed = 0,
      example;
    for (const [i, input] of rows.entries()) {
      const expected = task.ref(input),
        actual = execute(task, program, input);
      if (actual === expected) passed++;
      if (
        !example ||
        (i === 5 && example.actual === example.expected) ||
        (actual !== expected && example.actual === example.expected)
      )
        example = { input, expected, actual };
    }
    return { passed, total: rows.length, example };
  }
  const batch = 256;
  function area(g) {
    const fused = g.rules.reduce((s, r) => s + (r.hw ? (size(r.pat) - 1) * 1.25 : 0), 0);
    return 6 + g.banks * 3 + g.lanes * (3 + g.regs * 0.5 + fused) + (g.overlap ? 8 : 0);
  }
  // Streaming cost model, one independent sample per lane, single active tile.
  // First-fit registers for intermediate values, explicit spill traffic to SRAM.
  function estimate(g, program) {
    const last = new Map(),
      live = new Set();
    program.code.forEach((c, i) => c.args.forEach((a) => last.set(a, i)));
    let reads = 0,
      writes = 0,
      spills = 0,
      work = 0;
    program.code.forEach((c, i) => {
      for (const a of c.args) if (!live.has(a)) reads++;
      for (const a of c.args) if (last.get(a) === i) live.delete(a);
      if (c.dest === 'y') writes++;
      else if (live.size < g.regs) live.add(c.dest);
      else {
        spills++;
        writes++;
      }
      work += size(program.ops.find((o) => o.name === c.name).pat);
    });
    const tiles = batch / g.lanes;
    const math = program.code.length,
      mem = Math.ceil(((reads + writes) * g.lanes) / g.banks);
    const cycles = g.overlap ? math + mem + (tiles - 1) * Math.max(math, mem) : tiles * (math + mem);
    const footprint = area(g);
    const energy = Math.round(
      batch * (work + 3 * (reads + writes) + 0.6 * math) + cycles * (footprint * 0.014 + 0.15 * g.banks),
    );
    return { area: footprint, cycles, energy, spills, math, mem, reads, writes };
  }
  const defaults = {
    task: 'residual',
    budget: 96,
    goal: 'balanced',
    seed: 42,
    generations: 40,
    population: 24,
  };
  function build(task, g, custom) {
    const rules = vocabulary(g);
    const source = custom === undefined ? sourceOf(cover(task.tree, rules, false)) : custom;
    const program = compile(task, rules, source);
    const cost = estimate(g, program);
    return { g, rules, source, program, cost };
  }
  function audit(config, result) {
    const task = tasks[config.task];
    return verify(task, result.program, samples(task, 259, (config.seed ^ 0xb74832bf) >>> 0).slice(3));
  }
  function objective(config, result, base) {
    const g = result.g;
    const { cycles, energy, area: foot } = result.cost;
    const weights = { speed: [0.88, 0.05], energy: [0.04, 0.89], balanced: [0.56, 0.35] }[config.goal];
    const description = result.source.length + g.rules.reduce((s, r) => s + size(r.pat) * 2 + 4, 0);
    return (
      weights[0] * Math.log(cycles / base.cost.cycles) +
      weights[1] * Math.log(energy / base.cost.energy) +
      0.08 * Math.log(description / base.source.length) +
      (0.025 * foot) / config.budget
    );
  }
  // Fastest or best-scoring admissible design with only the four original instructions.
  // Identical source, compilation and memory scheduling for all 250 combinations.
  function fixedControl(config, byScore = false) {
    const base = build(tasks[config.task], baseline());
    let best;
    for (const lanes of [1, 2, 4, 8, 16])
      for (const banks of [1, 2, 4, 8, 16])
        for (const regs of [0, 1, 2, 4, 8])
          for (const overlap of [false, true]) {
            const g = { lanes, banks, regs, overlap, rules: [] };
            if (area(g) > config.budget) continue;
            const cost = estimate(g, base.program);
            const score = objective(config, { ...base, g, cost }, base);
            if (
              !best ||
              (byScore
                ? score < best.score
                : cost.cycles < best.cost.cycles ||
                  (cost.cycles === best.cost.cycles && cost.energy < best.cost.energy))
            )
              best = { ...base, g, cost, score };
          }
    return best;
  }
  function experiment(options = {}) {
    const config = { ...defaults, ...options },
      task = tasks[config.task];
    if (
      !Object.hasOwn(tasks, config.task) ||
      !['speed', 'energy', 'balanced'].includes(config.goal) ||
      !Number.isInteger(config.budget) ||
      config.budget < 16 ||
      config.budget > 512 ||
      !Number.isInteger(config.seed) ||
      config.seed < 0 ||
      config.seed > 4294967295 ||
      !Number.isInteger(config.generations) ||
      config.generations < 1 ||
      config.generations > 500 ||
      !Number.isInteger(config.population) ||
      config.population < 4 ||
      config.population > 128
    )
      throw Error('Invalid search parameters');
    const rand = random(config.seed),
      pick = (a) => a[Math.floor(rand() * a.length)];
    const base = build(task, baseline()),
      history = [],
      cache = new Map();
    let group = [],
      tried = 0,
      rejected = 0;
    const key = (g) =>
      [g.lanes, g.banks, g.regs, +g.overlap, ...g.rules.map((r) => +r.hw + shape(r.pat))].join('/');
    function evaluate(g) {
      const k = key(g);
      if (cache.has(k)) return cache.get(k);
      tried++;
      if (area(g) > config.budget) {
        rejected++;
        cache.set(k, null);
        return null;
      }
      const result = build(task, g);
      const check = verify(task, result.program, task.training);
      if (check.passed !== check.total) {
        rejected++;
        cache.set(k, null);
        return null;
      }
      const score = objective(config, result, base);
      const item = { ...result, score, training: check.passed, key: k };
      cache.set(k, item);
      return item;
    }
    function offspring(a, b) {
      const g = { ...a, rules: a.rules.slice() };
      if (rand() < 0.36) {
        const field = pick(['lanes', 'banks', 'regs', 'overlap', 'rules']);
        g[field] = field === 'rules' ? b.rules.slice() : b[field];
      }
      const n = rand() < 0.36 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const change = pick([
          'lanes',
          'banks',
          'regs',
          'overlap',
          'invent',
          'invent',
          'invent',
          'switch',
          'drop',
        ]);
        if (change === 'lanes' || change === 'banks') g[change] = pick([1, 2, 4, 8, 16]);
        if (change === 'regs') g.regs = pick([0, 1, 2, 4, 8]);
        if (change === 'overlap') g.overlap = !g.overlap;
        if (change === 'drop' && g.rules.length) g.rules.splice(Math.floor(rand() * g.rules.length), 1);
        if (change === 'switch' && g.rules.length) {
          const r = pick(g.rules);
          if (hardOK(r.pat)) g.rules[g.rules.indexOf(r)] = { pat: r.pat, hw: !r.hw };
        }
        if (change === 'invent') {
          const pat = pick(task.pool);
          if (g.rules.some((r) => r.pat === pat)) continue;
          if (g.rules.length >= 4) g.rules.splice(Math.floor(rand() * 4), 1);
          g.rules.push({ pat, hw: hardOK(pat) && rand() < 0.65 });
        }
      }
      g.rules.sort((a, b) => task.pool.indexOf(a.pat) - task.pool.indexOf(b.pat));
      return g;
    }
    function record() {
      const best = group[0];
      history.push({ gen: history.length, tried, rejected, best });
      return history.at(-1);
    }
    group = [evaluate(base.g)];
    record();
    function step() {
      if (history.length > config.generations) return history.at(-1);
      const next = new Map(group.slice(0, 4).map((x) => [x.key, x]));
      const parents = group.slice(0, Math.ceil(group.length / 2));
      for (let i = 0; next.size < config.population && i < config.population * 20; i++) {
        const child = evaluate(offspring(rand() < 0.09 ? base.g : pick(parents).g, pick(parents).g));
        if (child) next.set(child.key, child);
      }
      group = [...next.values()].sort((a, b) => a.score - b.score);
      return record();
    }
    return {
      config,
      history,
      step,
      finish() {
        while (history.length <= config.generations) step();
        return history.at(-1);
      },
    };
  }
  const api = {
    vocabulary,
    estimate,
    fixedControl,
    tasks,
    defaults,
    experiment,
    audit,
    build,
    execute,
    verify,
    compile,
    sourceOf,
    baseline,
    batch,
    area,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Evo = api;
})(globalThis);
