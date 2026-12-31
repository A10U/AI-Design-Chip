(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const N = node ? require('./network') : root.SilicaNet;
  const M = node ? require('./search') : root.MetaSearch;
  function checkpoint(s, round = s.history.length - 1) {
    const h = s.history[round];
    function save(side) {
      const b = h[side].best;
      const test = M.audit(b, s.data.test);
      if (test.matches !== test.total) throw Error('VM verification failed');
      return {
        test,
        validation: b.validation,
        score: b.score,
        strategy: h[side].strategy,
        genome: b.g,
        network: b.net,
        deployment: b.deployment,
      };
    }
    return {
      // v3 predates the time rule and keeps replaying without it.
      format: s.guard ? 'silica-meta-v4' : 'silica-meta-v3',
      core: save('core'),
      nextCore: h.core.next || [],
      nextPrograms: h.core.programs || [],
      outer: save('outer'),
      next: h.outer.next || [],
      config: { ...s.config },
      round,
      attemptsPerMethod: h.attempts,
      adaptive: save('adaptive'),
      fixed: save('fixed'),
      history: s.history.slice(0, round + 1).map((x) => ({
        round: x.round,
        strategies: x.adaptive.board,
        outerBoard: x.outer.board,
        coreBoard: x.core.board,
        criteria: x.core.criteria || null,
        coreScore: x.core.best.score,
        outerScore: x.outer.best.score,
        adaptiveScore: x.adaptive.best.score,
        fixedScore: x.fixed.best.score,
        arch: x.adaptive.best.g.arch,
        hardware: x.adaptive.best.g.hardware,
        validation: x.adaptive.best.validation,
        cost: x.adaptive.best.deployment.cost,
      })),
    };
  }
  // Node and browser math libraries can differ in the last bits of a
  // logarithm. Validate the replay, then use only the recomputed state.
  function equivalent(a, b) {
    if (a === b) return true;
    if (typeof a === 'number' && typeof b === 'number') {
      return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-12;
    }
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
      return false;
    const keys = Object.keys(b);
    return (
      Object.keys(a).length === keys.length &&
      keys.every((k) => Object.hasOwn(a, k) && equivalent(a[k], b[k]))
    );
  }
  function resume(file) {
    if (
      !['silica-meta-v1', 'silica-meta-v2', 'silica-meta-v3', 'silica-meta-v4'].includes(file?.format) ||
      !Number.isInteger(file.round) ||
      file.round < 0 ||
      file.round > file.config?.rounds
    )
      throw Error('Invalid history');
    const config = Object.fromEntries(Object.keys(M.defaults).map((k) => [k, file.config[k]]));
    if (typeof config.dataset !== 'string') throw Error('Invalid dataset');
    if (config.dataset === 'table') config.table = file.config.table;
    const s = M.create(config, { guard: file.format !== 'silica-meta-v3' });
    for (let i = 0; i < file.round; i++) s.step();
    const h = s.history.at(-1);
    const v3 = file.format === 'silica-meta-v3' || file.format === 'silica-meta-v4';
    const v2 = v3 || file.format === 'silica-meta-v2';
    if (v3) {
      const saved = [
        file.nextCore,
        file.nextPrograms,
        file.history.map((x) => [x.coreBoard, x.criteria, x.coreScore]),
      ];
      const replay = [
        h.core.next || [],
        h.core.programs || [],
        s.history.map((x) => [x.core.board, x.core.criteria || null, x.core.best.score]),
      ];
      if (!equivalent(saved, replay)) throw Error('Core replay failed');
    }
    if (
      v2 &&
      !equivalent(
        [file.next, file.history.map((x) => x.outerBoard)],
        [h.outer.next || [], s.history.map((x) => x.outer.board)],
      )
    )
      throw Error('Rule replay failed');
    for (const side of v3
      ? ['adaptive', 'fixed', 'outer', 'core']
      : v2
        ? ['adaptive', 'fixed', 'outer']
        : ['adaptive', 'fixed']) {
      const b = h[side].best;
      if (
        JSON.stringify([b.g, b.net.weights, h[side].strategy]) !==
        JSON.stringify([file[side].genome, file[side].network.weights, file[side].strategy])
      )
        throw Error('Reproduction failed');
    }
    return s;
  }
  function modelJS(result) {
    const { inputScale, weightScale, scale, weights } = result.net;
    const image = weights[0][0].w.length === 64;
    return (
      (image
        ? '// Silica · handwritten digit classifier, 64 pixels row by row, each 0 to 16\n'
        : '// Silica · two-feature binary classifier, domain [-2, 2] per feature\n') +
      'const model = ' +
      JSON.stringify({ inputScale, weightScale, scale, weights }, null, image ? 0 : 2) +
      ';\n' +
      N.forward.toString() +
      (image
        ? "\nfunction predict(pixels){\n  if (!Array.isArray(pixels)||pixels.length!==64||!pixels.every(n=>Number.isInteger(n)&&n>=0&&n<=16)) throw Error('Expected 64 integers from 0 to 16');\n  const scores = forward(model,pixels.map(n=>n/16)).map(n=>n/model.scale);\n  return {label:scores.indexOf(Math.max(...scores)), scores};\n}"
        : "\nfunction predict(x,y){\n  if (![x,y].every(n=>Number.isFinite(n)&&Math.abs(n)<=2)) throw Error('Expected two numbers in [-2, 2]');\n  const score = forward(model,[x,y])[0]/model.scale;\n  return {label:Number(score>=0), score, probability:1/(1+Math.exp(-score))};\n}") +
      "\nif(typeof module!=='undefined') module.exports={model,predict};\n"
    );
  }
  const api = { checkpoint, resume, modelJS };
  if (node) module.exports = api;
  else root.MetaFiles = api;
})(globalThis);
