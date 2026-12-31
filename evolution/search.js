(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const E = node ? require('../engine') : root.Evo;
  const B = node ? require('../bridge') : root.SilicaBridge;
  const legacy = node ? require('../language/compiler') : root.createNumLang();
  const factory = node ? require('./compiler') : root.createEvolvedCompiler;
  const key = JSON.stringify,
    list = Array.isArray,
    tasks = Object.entries(E.tasks);
  const clone = (g) => JSON.parse(key(g));
  const count = (t) => (list(t) ? 1 + t.slice(1).reduce((s, x) => s + count(x), 0) : 0);
  const arity = (t) => (t === null ? 1 : t.slice(1).reduce((s, x) => s + arity(x), 0));
  const shape = (t) => (list(t) ? t[0] + '(' + t.slice(1).map(shape).join(',') + ')' : '_');
  const signature = (t) => (list(t) ? t.slice(1).map(signature).join('') + t[0][0] : '');
  const identity = (p) => Array.from({ length: arity(p) }, (_, i) => i);
  const enumerate = () => [1, 2, 4, 8, 16];
  const regs = [0, 1, 2, 4, 8];
  // Mine connected fragments from every training graph, deduplicating by shape.
  const fragments = new Map();
  for (const [, task] of tasks) for (const p of task.pool) fragments.set(key(p), p);
  const pool = [...fragments.values()];
  const hwPool = pool.filter((p) => count(p) <= 3 && arity(p) <= 4);

  const defaults = { seed: 42, budget: 96, goal: 'general', population: 24, generations: 40 };
  function specFor(g) {
    const ops = E.vocabulary(g.hardware);
    const seen = new Set(ops.slice(0, 4).map((o) => o.name));
    const grammar = g.language.map(({ pat, style }) => {
      let name = signature(pat);
      while (seen.has(name)) name += 'x';
      seen.add(name);
      return { name, style, pat, arity: arity(pat) };
    });
    const passes = g.compiler.flatMap((p) => {
      if (p.action !== 'lower') return [p];
      const op = ops.find((o) => key(o.pat) === key(p.target));
      return op ? [{ action: p.action, from: p.from, bind: p.bind, to: op.name, inside: p.inside }] : [];
    });
    return { grammar, passes, ops, hardware: g.hardware };
  }
  function exportJS(spec) {
    return (
      factory.toString() +
      '\nconst evolvedNumLang=createEvolvedCompiler(' +
      JSON.stringify(spec, null, 2) +
      ");\nif(typeof module!=='undefined')module.exports=evolvedNumLang;\n"
    );
  }
  function measure(g, original = false) {
    const spec = specFor(g),
      lang = original ? legacy : factory(spec),
      workloads = {};
    // A mnemonic alone can be ambiguous. Expose only the exact patterns
    // understood by the original NumLang compiler at their actual indices.
    const legacyISA = spec.ops.map((op, i) =>
      i < 4
        ? op.name
        : shape(op.pat) === 'add(mul(_,_),_)'
          ? 'u_ma'
          : shape(op.pat) === 'add(relu(_),_)'
            ? 'u_ra'
            : 'unknown',
    );
    const metrics = {
      cycles: 0,
      energy: 0,
      bytes: 0,
      chars: 0,
      instructions: 0,
      spills: 0,
      area: E.area(g.hardware),
    };
    for (const [name, t] of tasks) {
      const source = lang.printProgram(t.tree);
      const program = original
        ? B.decode(legacy.compile(source, t.inputs, legacyISA), t.inputs, spec.ops)
        : B.translate(lang, source, t.inputs, spec.ops);
      const cost = E.estimate(g.hardware, program);
      workloads[name] = { source, cost, program };
      metrics.cycles += cost.cycles;
      metrics.energy += cost.energy;
      metrics.spills += cost.spills;
      metrics.bytes += program.bytes.length;
      metrics.instructions += program.code.length;
      metrics.chars += source.length;
    }
    return { g, spec, metrics, workloads };
  }
  function correct(result) {
    for (const [name, t] of tasks) {
      const { program } = result.workloads[name];
      const trial = E.verify(t, program, t.training);
      if (trial.passed !== trial.total) return false;
    }
    return true;
  }
  // A separate stress suite for the optional general-purpose objective.
  // Neither the original 200 random tests nor the final blind set is used here.
  const diverse = (() => {
    const rand = rng(845612);
    const inputs = ['q0', 'q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7'];
    const pick = (xs) => xs[Math.floor(rand() * xs.length)];
    function expression(depth) {
      if (!depth || (depth < 3 && rand() < 0.18)) return pick(inputs);
      const op = pick(['add', 'mul', 'sub', 'relu']);
      return op === 'relu' ? [op, expression(depth - 1)] : [op, expression(depth - 1), expression(depth - 1)];
    }
    const rows = Array.from({ length: 3 }, () =>
      Object.fromEntries(inputs.map((k) => [k, Math.floor(rand() * 5) - 2])),
    );
    const base = E.vocabulary(E.baseline());
    return Array.from({ length: 12 }, (_, i) => {
      const source = printBase(expression(i % 3 === 0 ? 5 : 4));
      const program = B.translate(legacy, source, inputs, base);
      return { source, inputs, rows, expected: rows.map((row) => E.execute({ inputs }, program, row)) };
    });
  })();
  function probe(result) {
    const c = factory(result.spec);
    let cycles = 0,
      energy = 0,
      spills = 0;
    for (const t of diverse) {
      const p = B.translate(c, t.source, t.inputs, result.spec.ops);
      if (!t.rows.every((row, i) => E.execute(t, p, row) === t.expected[i]))
        throw Error('Invalid transfer probe');
      const cost = E.estimate(result.g.hardware, p);
      cycles += cost.cycles;
      energy += cost.energy;
      spills += cost.spills;
    }
    return { cycles, energy, spills };
  }
  function score(result, reference, config) {
    const m = result.metrics,
      b = reference.metrics;
    const [wTime, wPower] = {
      balanced: [0.4, 0.3],
      speed: [0.63, 0.07],
      energy: [0.07, 0.63],
      general: [0.4, 0.3],
    }[config.goal];
    const length = m.chars + result.spec.grammar.reduce((n, r) => n + count(r.pat) + 3, 0);
    const complexity = result.spec.passes.reduce((n, p) => n + 1 + (p.action === 'rewrite' ? 1 : 0), 0);
    let runtime = wTime * Math.log(m.cycles / b.cycles) + wPower * Math.log(m.energy / b.energy);
    if (config.goal === 'general') {
      const a = (result.probe ??= probe(result));
      const b = (reference.probe ??= probe(reference));
      runtime =
        runtime * 0.5 +
        0.5 * (wTime * Math.log(a.cycles / b.cycles) + wPower * Math.log(a.energy / b.energy));
    }
    return (
      runtime +
      0.14 * Math.log(m.bytes / b.bytes) +
      0.16 * Math.log(length / b.chars) +
      0.002 * complexity +
      (0.025 * m.area) / config.budget
    );
  }
  // Enumerate the same resource budget with the original four opcodes before searching.
  function control(config) {
    const reference = measure({ hardware: E.baseline(), language: [], compiler: [] });
    let best;
    for (const lanes of enumerate())
      for (const banks of enumerate())
        for (const r of regs)
          for (const overlap of [true, false]) {
            const hardware = { lanes, banks, regs: r, overlap, rules: [] };
            if (E.area(hardware) > config.budget) continue;
            const candidate = measure({ hardware, language: [], compiler: [] });
            candidate.loss = score(candidate, reference, config);
            if (!best || candidate.loss < best.loss) best = candidate;
          }
    if (!best) throw Error('Insufficient area');
    return best;
  }
  // A candidate selector may recognize a commuted tree. Preserve the permutation
  // back to the hardware operand order, including non-commutative descendants.
  function selector(pat, random) {
    let next = 0;
    function label(p) {
      if (p === null) return next++;
      const args = p.slice(1).map(label);
      if (['add', 'mul'].includes(p[0]) && random() < 0.22) args.reverse();
      return [p[0], ...args];
    }
    const bind = [];
    let offset = 0;
    function strip(p) {
      if (!list(p)) {
        bind[p] = offset++;
        return null;
      }
      return [p[0], ...p.slice(1).map(strip)];
    }
    return { action: 'lower', target: pat, from: strip(label(pat)), bind, inside: random() < 0.5 };
  }
  function rng(seed) {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }
  function breeder(random, editsOnly = false) {
    const pick = (a) => a[Math.floor(random() * a.length)],
      slot = (a) => Math.floor(random() * a.length);
    function insert(passes, pass) {
      if (passes.some((p) => key(p) === key(pass))) return;
      if (passes.length >= 9) passes.splice(slot(passes), 1);
      passes.splice(Math.floor(random() * (passes.length + 1)), 0, pass);
    }
    function changeLanguage(g) {
      const a = g.language;
      if (a.length && random() < 0.18) {
        a.splice(slot(a), 1);
        return;
      }
      if (a.length && random() < 0.22) {
        pick(a).style = pick(['prefix', 'call', 'post']);
        return;
      }
      const pat = g.hardware.rules.length && random() < 0.25 ? pick(g.hardware.rules).pat : pick(pool);
      if (a.some((f) => key(pat) === key(f.pat))) return;
      if (a.length >= 5) a.splice(slot(a), 1);
      a.push({ pat, style: pick(['prefix', 'call', 'post']) });
    }
    function changeHardware(g) {
      const h = g.hardware;
      const param = pick(['lanes', 'banks', 'regs', 'overlap', 'op', 'op', 'op', 'op']);
      if (param === 'op') {
        if (h.rules.length && random() < 0.2) {
          h.rules.splice(slot(h.rules), 1);
          return;
        }
        const pat = g.language.length && random() < 0.3 ? pick(g.language).pat : pick(hwPool);
        if (count(pat) > 3 || arity(pat) > 4 || h.rules.some((r) => key(r.pat) === key(pat))) return;
        if (h.rules.length >= 3) h.rules.splice(slot(h.rules), 1);
        h.rules.push({ pat, hw: true });
        if (random() < 0.85) insert(g.compiler, selector(pat, random));
      } else if (param === 'overlap') h.overlap = !h.overlap;
      else h[param] = pick(param === 'regs' ? regs : enumerate());
    }
    function changeProgram(g) {
      const a = g.compiler,
        h = g.hardware;
      const action = pick(['reuse', 'move', 'drop', 'schedule', 'rewrite', 'select', 'select', 'select']);
      if (action === 'drop' && a.length) a.splice(slot(a), 1);
      else if (action === 'move' && a.length) insert(a, a.splice(slot(a), 1)[0]);
      else if (action === 'reuse') insert(a, { action: 'reuse' });
      else if (action === 'schedule') {
        g.compiler = a.filter((p) => p.action !== 'schedule');
        insert(g.compiler, { action, order: pick(['right', 'heavy']) });
      } else if (action === 'select' && h.rules.length) insert(a, selector(pick(h.rules).pat, random));
      else {
        // Synthesize a local associativity or commutativity rewrite over holes.
        const op = pick(['add', 'mul']),
          inner = pick(['mul', 'add', 'sub', 'relu']);
        const x = inner === 'relu' ? [inner, null] : [inner, null, null];
        let from = [op, x, null],
          to = [op, null, x],
          bind = [arity(x), ...identity(x)];
        if (random() < 0.38) {
          from = [op, [op, null, null], null];
          to = [op, null, [op, null, null]];
          bind = [0, 1, 2];
        }
        if (random() < 0.5) {
          [from, to] = [to, from];
          bind = bind.map((_, i) => bind.indexOf(i));
        }
        insert(a, { action: 'rewrite', from, to, bind, inside: random() < 0.5 });
      }
    }
    if (editsOnly) return { language: changeLanguage, hardware: changeHardware, compiler: changeProgram };
    return (a, b) => {
      const g = clone(a);
      if (random() < 0.35) {
        const layer = pick(['language', 'compiler', 'hardware']);
        g[layer] = clone(b[layer]);
      }
      const k = random() < 0.18 ? 3 : random() < 0.4 ? 2 : 1;
      for (let i = 0; i < k; i++) pick([changeProgram, changeHardware, changeLanguage])(g);
      g.compiler = g.compiler.filter(
        (p) => p.action !== 'lower' || g.hardware.rules.some((r) => key(r.pat) === key(p.target)),
      );
      return g;
    };
  }
  function create(options = {}) {
    const config = { ...defaults, ...options };
    if (!['speed', 'energy', 'balanced', 'general'].includes(config.goal)) throw Error('Unknown goal');
    for (const [name, min, max] of [
      ['budget', 16, 256],
      ['population', 6, 64],
      ['seed', 0, 4294967295],
      ['generations', 1, 500],
    ]) {
      if (!Number.isInteger(config[name]) || config[name] < min || config[name] > max)
        throw Error('Invalid ' + name);
    }
    const random = rng(config.seed),
      breed = breeder(random);
    const base = control(config);
    base.loss = score(base, base, config);
    const seen = new Set([key(base.g)]),
      history = [];
    let invalid = 0,
      overBudget = 0,
      group = [base];
    function snapshot() {
      const best = group[0];
      const item = { gen: history.length, best, tried: seen.size, invalid, overBudget };
      history.push(item);
      return item;
    }
    snapshot();
    function step() {
      if (history.length > config.generations) return history.at(-1);
      const next = group.slice(0, Math.min(4, Math.floor(config.population / 3)));
      const parent = () => group[Math.floor(random() ** 2 * group.length)];
      for (let tries = 0; next.length < config.population && tries < config.population * 16; tries++) {
        const a = parent(),
          b = parent();
        const g = breed(a.g, b.g);
        const id = key(g);
        if (seen.has(id)) continue;
        seen.add(id);
        if (E.area(g.hardware) > config.budget) {
          overBudget++;
          continue;
        }
        const result = measure(g);
        if (!correct(result)) {
          invalid++;
          continue;
        }
        result.loss = score(result, base, config);
        next.push(result);
      }
      group = next.sort((a, b) => a.loss - b.loss);
      return snapshot();
    }
    function finish() {
      while (history.length <= config.generations) step();
      return history.at(-1);
    }
    function extend(n = 20) {
      if (!Number.isInteger(n) || n < 1 || config.generations + n > 500) throw Error('Generation limit');
      config.generations += n;
    }
    return { config, history, step, finish, base, extend };
  }
  function audit(r, seed = 42) {
    const compiler = factory(r.spec);
    let original = 0,
      passed = 0,
      total = 0;
    for (const [task, t] of tasks) {
      const legacy = B.translate(compiler, printBase(t.tree), t.inputs, r.spec.ops);
      original += E.audit({ task, seed }, { program: legacy }).passed;
      const check = E.audit({ task, seed }, r.workloads[task]);
      passed += check.passed;
      total += check.total;
    }
    return { original, passed, total };
  }
  function printBase(t) {
    return list(t) ? t[0] + '(' + t.slice(1).map(printBase).join(',') + ')' : t;
  }
  function comparisons(base, result) {
    const { language, compiler, hardware } = result.g;
    return {
      baseline: base.metrics,
      originalCompiler: measure({ language: [], compiler: [], hardware }, true).metrics,
      noLanguage: measure({ language: [], compiler, hardware }).metrics,
      noCompiler: measure({ language, compiler: [], hardware }).metrics,
      noHardware: measure({ language, compiler, hardware: base.g.hardware }).metrics,
      complete: result.metrics,
    };
  }
  function checkpoint(sim, index = sim.history.length - 1) {
    const h = sim.history[index],
      r = h.best;
    return {
      format: 'silica-joint-1',
      config: { ...sim.config },
      generation: index,
      tried: h.tried,
      overBudget: h.overBudget,
      invalid: h.invalid,
      genome: r.g,
      spec: r.spec,
      metrics: r.metrics,
      probe: r.probe,
      audit: audit(r, sim.config.seed),
      comparison: comparisons(sim.base, r),
      workloads: Object.fromEntries(
        tasks.map(([name, t]) => [
          name,
          {
            inputs: t.inputs,
            formula: t.formula,
            source: r.workloads[name].source,
            bytes: r.workloads[name].program.bytes,
            cost: r.workloads[name].cost,
          },
        ]),
      ),
      timeline: sim.history
        .slice(0, index + 1)
        .filter((v, i) => !i || v.best !== sim.history[i - 1].best)
        .map((v) => ({
          gen: v.gen,
          tried: v.tried,
          loss: v.best.loss,
          metrics: v.best.metrics,
          genome: v.best.g,
        })),
    };
  }
  // Rebuild the exact population, random stream and deduplication state without
  // trusting or executing any saved code or loading a user-supplied rule.
  function resume(data) {
    if (
      data?.format !== 'silica-joint-1' ||
      !data.config ||
      !Number.isInteger(data.generation) ||
      data.generation < 0 ||
      data.generation > data.config.generations
    )
      throw Error('Invalid checkpoint');
    const sim = create(Object.fromEntries(Object.keys(defaults).map((k) => [k, data.config[k]])));
    while (sim.history.length <= data.generation) sim.step();
    if (key(sim.history.at(-1).best.g) !== key(data.genome) || sim.history.at(-1).tried !== data.tried)
      throw Error('Checkpoint does not reproduce');
    return sim;
  }
  const api = {
    specFor,
    editTools: (random) => breeder(random, true),
    selector,
    create,
    measure,
    defaults,
    audit,
    comparisons,
    exportJS,
    shape,
    control,
    checkpoint,
    resume,
  };
  if (node) module.exports = api;
  else root.CoEvolution = api;
})(globalThis);
