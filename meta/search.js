(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const E = node ? require('../engine') : root.Evo;
  const J = node ? require('../evolution/search') : root.CoEvolution;
  const B = node ? require('../bridge') : root.SilicaBridge;
  const factory = node ? require('../evolution/compiler') : root.createEvolvedCompiler;
  const N = node ? require('./network') : root.SilicaNet;
  const R = node ? require('./rules') : root.MetaRules;
  const C = node ? require('./core') : root.SilicaCore;
  const key = JSON.stringify,
    clone = (x) => JSON.parse(key(x)),
    pick = (a, r) => a[Math.floor(r() * a.length)];
  const defaults = { dataset: 'moons', seed: 42, rounds: 16, epochs: 32, budget: 96 };
  const rates = [0.012, 0.025, 0.045];
  const actions = ['width', 'depth', 'rate', 'hardware', 'compiler', 'fuse', 'language'];
  const constant = {
    selection: 'tournament',
    pressure: 3,
    cross: 0.35,
    edits: ['width', 'depth', 'rate', 'hardware', 'compiler', 'fuse', 'language'],
    steps: 2,
  };
  const groupSize = 8,
    policies = 4,
    children = 4;
  function neuron(n, hidden) {
    let tree = 'b';
    const inputs = ['b'];
    for (let i = 0; i < n; i++) {
      inputs.push('x' + i, 'w' + i);
      tree = ['add', ['mul', 'x' + i, 'w' + i], tree];
    }
    return { tree: hidden ? ['relu', tree] : tree, inputs };
  }
  // Registers have 8-bit addresses. A wide neuron is therefore a running sum
  // over 8 inputs at a time; only the last call may apply ReLU.
  const chunk = 8,
    wide = (n) => n > 10;
  // Kernel per layer. A single program is reused for each output neuron with
  // different parameters. Account for every invocation in the cost estimate.
  function deploy(g, io) {
    const spec = J.specFor(g),
      compiler = factory(spec),
      widths = [io.inputs, ...g.arch.widths, io.outputs];
    const cost = { cycles: 0, energy: 0, bytes: 0, chars: 0, instructions: 0, area: E.area(g.hardware) };
    function kernel(task, outputs) {
      const source = compiler.printProgram(task.tree);
      const program = B.translate(compiler, source, task.inputs, spec.ops);
      const estimate = E.estimate(g.hardware, program);
      cost.cycles += outputs * estimate.cycles;
      cost.energy += outputs * estimate.energy;
      cost.instructions += outputs * program.code.length;
      cost.bytes += program.bytes.length;
      cost.chars += source.length;
      return { inputs: task.inputs, source, program, outputs };
    }
    const kernels = widths.slice(1).flatMap((outputs, i) => {
      const n = widths[i],
        hidden = i < widths.length - 2;
      if (!wide(n)) return [kernel(neuron(n, hidden), outputs)];
      if (n % chunk) throw Error('Wide layers need multiples of 8 inputs');
      return [
        { ...kernel(neuron(chunk, false), outputs * (n / chunk - 1)), part: true },
        kernel(neuron(chunk, hidden), outputs),
      ];
    });
    return { spec, kernels, cost };
  }
  function execute(net, deploy, v) {
    let a = v.map((x) => Math.round(x * net.inputScale)),
      next = 0;
    for (const layer of net.weights) {
      const part = wide(a.length) ? deploy.kernels[next++] : null,
        last = deploy.kernels[next++],
        step = part ? chunk : a.length;
      a = layer.map((row) => {
        let sum = row.bias;
        for (let from = 0; from < a.length; from += step) {
          const args = { b: sum },
            kernel = from + step < a.length ? part : last;
          for (let i = 0; i < step; i++) {
            args['x' + i] = a[from + i];
            args['w' + i] = row.w[from + i];
          }
          sum = E.execute(kernel, kernel.program, args);
        }
        return sum;
      });
    }
    return a;
  }
  function audit(result, points) {
    let matches = 0,
      correct = 0;
    for (const p of points) {
      const v = N.vector(p),
        out = execute(result.net, result.deployment, v),
        expected = N.forward(result.net, v);
      matches += Number(out.every((z, i) => z === expected[i]));
      correct += Number(N.classify(out) === p.label);
    }
    return { matches, correct, total: points.length, accuracy: correct / points.length };
  }
  // Make neuron-specific primitives available to the same language/ISA machinery.
  const cut = null,
    mul = ['mul', cut, cut],
    mac = ['add', mul, cut];
  const patterns = [
    mac,
    ['relu', mac],
    ['relu', ['add', cut, cut]],
    ['add', mul, ['add', cut, cut]],
    ['add', cut, ['add', cut, cut]],
  ];
  function edit(g, a, r, sizes) {
    const w = g.arch.widths,
      j = Math.floor(r() * w.length);
    const other = (xs, x) =>
      pick(
        xs.filter((v) => v !== x),
        r,
      );
    if (a === 'depth') {
      if (w.length === 1 || (w.length < 3 && r() < 0.5)) w.splice(j, 0, pick(sizes, r));
      else w.splice(j, 1);
    } else if (a === 'width') w[j] = other(sizes, w[j]);
    else if (a === 'rate') g.arch.rate = other(rates, g.arch.rate);
    else if (a === 'fuse') {
      const pat = pick(patterns, r);
      if (!g.hardware.rules.some((s) => key(s.pat) === key(pat))) {
        if (g.hardware.rules.length >= 3) g.hardware.rules.shift();
        g.hardware.rules.push({ pat, hw: true });
      }
      const pass = J.selector(pat, r);
      if (!g.compiler.some((p) => key(p) === key(pass))) g.compiler.unshift(pass);
      g.compiler = g.compiler.slice(0, 9);
    } else if (a === 'language' && r() < 0.75) {
      const pat = pick([...patterns, ['add', mul, mac], ['relu', ['add', mul, mac]]], r);
      if (!g.language.some((t) => key(t.pat) === key(pat))) {
        if (g.language.length >= 5) g.language.shift();
        g.language.push({ pat, style: pick(['post', 'prefix', 'call'], r) });
      }
    } else J.editTools(r)[a](g);
  }
  // A strategy has its own inherited selection rule and variable-length list of
  // mutation operators. Duplicating an operator increases its sampling probability.
  function alter(policy, r, rule) {
    const p = clone(policy);
    const times = rule ? rule.strength : 1 + Math.floor(r() * 3);
    for (let i = 0; i < times; i++) {
      const field = pick(
        rule ? rule.edits : ['selection', 'pressure', 'cross', 'steps', 'add', 'drop', 'swap', 'swap'],
        r,
      );
      if (field === 'selection') p.selection = pick(['tournament', 'rank', 'uniform', 'elite'], r);
      if (field === 'pressure') p.pressure = pick([2, 3, 4, 6], r);
      if (field === 'cross') p.cross = pick([0, 0.15, 0.35, 0.6, 0.9], r);
      if (field === 'steps') p.steps = pick([1, 2, 3, 4], r);
      if (field === 'add' && p.edits.length < 12) p.edits.push(pick(actions, r));
      if (field === 'drop' && p.edits.length > 2) p.edits.splice(Math.floor(r() * p.edits.length), 1);
      if (field === 'swap') p.edits[Math.floor(r() * p.edits.length)] = pick(actions, r);
    }
    return p;
  }
  function parent(pool, p, r) {
    if (p.selection === 'elite') return pool[0];
    if (p.selection === 'uniform') return pick(pool, r);
    if (p.selection === 'rank') return pool[Math.floor(r() ** (p.pressure / 2) * pool.length)];
    let best = pick(pool, r);
    for (let i = 1; i < p.pressure; i++) {
      const other = pick(pool, r);
      if (other.score < best.score) best = other;
    }
    return best;
  }
  function propose(pool, p, r, budget, sizes) {
    const a = parent(pool, p, r),
      g = clone(a.g);
    if (r() < p.cross) {
      const b = parent(pool, p, r),
        layer = pick(['arch', 'hardware', 'compiler', 'language'], r);
      g[layer] = clone(b.g[layer]);
    }
    for (let i = 0; i < p.steps; i++) edit(g, pick(p.edits, r), r, sizes);
    // Repair over-budget designs deterministically for both methods.
    const h = g.hardware;
    while (E.area(h) > budget) {
      if (h.lanes > 1) h.lanes /= 2;
      else if (h.banks > 1) h.banks /= 2;
      else if (h.rules.length) h.rules.pop();
      else throw Error('Area budget infeasible');
    }
    g.compiler = g.compiler.filter(
      (p) => p.action !== 'lower' || h.rules.some((t) => key(t.pat) === key(p.target)),
    );
    return g;
  }
  function create(options = {}, { control = false, coreControl = false, guard = true } = {}) {
    const config = { ...defaults, ...options };
    for (const [name, low, high] of [
      ['seed', 0, 4294967295],
      ['rounds', 1, 80],
      ['epochs', 8, 80],
      ['budget', 48, 192],
    ]) {
      if (!Number.isInteger(config[name]) || config[name] < low || config[name] > high)
        throw Error('Invalid ' + name);
    }
    const data = N.dataset(config.dataset, config.seed, config.table),
      io = N.shape(config.dataset, data);
    // Reuse deterministic fits for identical architecture/rate pairs. Every
    // candidate still consumes one slot, including duplicate designs.
    const fits = new Map(),
      results = new Map();
    function evaluate(g) {
      const id = key(g);
      if (results.has(id)) return results.get(id);
      const model = key(g.arch);
      if (!fits.has(model)) {
        const net = N.train(g.arch, data.train, config.seed, config.epochs, io);
        fits.set(model, { net, validation: N.evaluate(net, data.validation) });
      }
      const { net, validation } = fits.get(model);
      const deployment = deploy(g, io),
        c = deployment.cost;
      const score =
        validation.loss +
        0.2 * (1 - validation.accuracy) +
        0.022 * Math.log(c.cycles / 1000) +
        0.016 * Math.log(c.energy / 10000) +
        0.009 * Math.log(net.count) +
        0.006 * Math.log(c.bytes) +
        0.005 * Math.log(c.chars) +
        (0.002 * c.area) / config.budget +
        0.0002 * (g.compiler.length + g.language.length);
      const result = { g, net, validation, deployment, score };
      // Failing candidates never enter the population. Check the compiled kernels
      // against an independent dense implementation before accepting the cost.
      const probe = audit(result, data.validation.slice(0, 6));
      if (probe.matches !== probe.total) throw Error('Kernel mismatch');
      results.set(id, result);
      return result;
    }
    const compare = (a, b) => a.score - b.score;
    const initial = io.start.map((widths) =>
      evaluate({
        arch: { widths, rate: 0.025 },
        hardware: {
          lanes: config.budget >= 70 ? 8 : 4,
          banks: config.budget >= 70 ? 8 : 4,
          regs: 2,
          overlap: true,
          rules: [],
        },
        language: [],
        compiler: [],
      }),
    );
    const unsorted = initial.slice();
    initial.sort(compare);
    const side = () => ({
      pool: initial.slice(),
      strategies: Array.from({ length: policies }, () => clone(constant)),
    });
    function coreSide(rules) {
      const engine = C.create(data, config.budget, config.seed, rules);
      const pool = engine.rank(C.base, unsorted).map((t) => unsorted[t.i]);
      return { ...side(), pool, engine, advance: R.create(config.seed) };
    }
    const core = coreSide({ guard }),
      locked = coreControl ? coreSide({ lock: true }) : null,
      free = coreControl && guard ? coreSide({}) : null;
    const adaptive = side(),
      fixed = side(),
      outer = { ...side(), advance: R.create(config.seed) },
      frozen = control ? { ...side(), advance: R.create(config.seed, true) } : null,
      history = [];
    const metaR = N.random(config.seed ^ 0xac9f4c3);
    function state(s, winner, board) {
      return {
        best: s.pool[0],
        strategy: winner,
        board,
        distinct: new Set(s.pool.map((x) => key(x.g))).size,
      };
    }
    history.push({
      round: 0,
      attempts: groupSize,
      adaptive: state(adaptive, constant, []),
      fixed: state(fixed, constant, []),
      outer: state(outer, constant, []),
      core: state(core, constant, []),
      ...(locked ? { locked: state(locked, constant, []) } : {}),
      ...(free ? { free: state(free, constant, []) } : {}),
      ...(control ? { frozen: state(frozen, constant, []) } : {}),
    });
    function streamFor(round, i, k) {
      return N.random(config.seed ^ Math.imul(0x9e3779b1, round * policies * children + i * children + k));
    }
    function compete(s, adapt, round) {
      const pool = s.pool,
        offspring = [];
      // All strategies in a round see the same frozen parent pool. All
      // methods also receive identical random streams for each proposal slot.
      const board = s.strategies
        .map((p, i) => {
          const scores = [];
          for (let k = 0; k < children; k++) {
            const stream = streamFor(round, i, k);
            const result = evaluate(propose(pool, p, stream, config.budget, io.sizes));
            offspring.push(result);
            scores.push(result.score);
          }
          const gain = scores.map((x) => Math.max(0, pool.at(-1).score - x));
          const reward =
            0.6 * (pool[0].score - Math.min(...scores)) + (0.4 * gain.reduce((a, b) => a + b, 0)) / children;
          const trial = { strategy: p, reward, top: Math.min(...scores), scores };
          if (s.advance) {
            trial.features = R.features(scores, pool[0].score, pool.at(-1).score);
            if (s.plans) Object.assign(trial, s.plans[i]);
          }
          return trial;
        })
        .sort((a, b) => b.reward - a.reward);
      const all = new Map([...pool, ...offspring].map((x) => [key(x.g), x]));
      s.pool = [...all.values()].sort(compare).slice(0, groupSize);
      if (adapt) {
        const [first, second] = board.map((x) => x.strategy);
        const mixed = {
          ...first,
          edits: [
            ...first.edits.slice(0, Math.ceil(first.edits.length / 2)),
            ...second.edits.slice(Math.floor(second.edits.length / 2)),
          ].slice(0, 12),
        };
        s.strategies = [first, alter(first, metaR), alter(mixed, metaR), alter(second, metaR)];
      }
      const snapshot = state(s, board[0].strategy, board);
      if (s.advance) {
        s.plans = s.advance(board, round, alter);
        s.strategies = s.plans.map((p) => p.strategy);
        snapshot.next = s.plans;
      }
      return snapshot;
    }
    function competeCore(s, round) {
      const programs = s.engine.programs();
      const batches = programs.map((c, i) => {
        // Tournament selection also uses the proposed objective, not the
        // external comparison score cached on the original model.
        const pool = s.engine.rank(c, s.pool).map((t) => ({ g: s.pool[t.i].g, score: t.value }));
        return Array.from({ length: children }, (_, k) => {
          const g = propose(pool, s.strategies[i], streamFor(round, i, k), config.budget, io.sizes);
          if (c.update === 'adam') delete g.arch.update;
          else g.arch.update = c.update;
          return evaluate(g);
        });
      });
      const { audit, pool, board } = s.engine.advance(s.pool, batches, round);
      s.pool = pool;
      const ranked = board
        .map((trial, i) => ({
          ...trial,
          strategy: s.strategies[i],
          ...s.plans?.[i],
          programId: programs[i].id,
        }))
        .sort((a, b) => b.reward - a.reward);
      const snapshot = state(s, ranked[0].strategy, ranked);
      snapshot.criteria = audit;
      s.plans = s.advance(ranked, round, alter);
      s.strategies = s.plans.map((p) => p.strategy);
      snapshot.next = s.plans;
      snapshot.programs = s.engine.programs();
      return snapshot;
    }
    function step() {
      if (history.length > config.rounds) return history.at(-1);
      const round = history.length;
      const a = compete(adaptive, true, round),
        f = compete(fixed, false, round);
      history.push({
        round,
        attempts: groupSize + round * policies * children,
        adaptive: a,
        fixed: f,
        outer: compete(outer, false, round),
        core: competeCore(core, round),
        ...(locked ? { locked: competeCore(locked, round) } : {}),
        ...(free ? { free: competeCore(free, round) } : {}),
        ...(control ? { frozen: compete(frozen, false, round) } : {}),
      });
      return history.at(-1);
    }
    function finish() {
      while (history.length <= config.rounds) step();
      return history.at(-1);
    }
    function extend(n) {
      if (!Number.isInteger(n) || n < 1 || n + config.rounds > 80) throw Error('Round limit');
      config.rounds += n;
    }
    return {
      data,
      history,
      config,
      guard,
      step,
      finish,
      extend,
      stats: () => ({ models: fits.size, designs: results.size }),
    };
  }
  const api = { defaults, constant, create, deploy, audit, execute };
  if (node) module.exports = api;
  else root.MetaSearch = api;
})(globalThis);
