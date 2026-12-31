// Binary classifiers. Training uses floating point on the host. Deployment uses
// integer dot products; the scale is carried through ReLU without division.
(function (root) {
  'use strict';
  const inputScale = 128,
    weightScale = 16;
  function random(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const datasets = { moons: 'จันทร์เสี้ยว', rings: 'วงแหวน', xor: 'สลับสี่มุม' };
  function dataset(name, seed) {
    if (!Object.hasOwn(datasets, name)) throw Error('Unknown data');
    const r = random(seed ^ 0x347ab64),
      used = new Set();
    const noise = () => 0.095 * Math.sqrt(-2 * Math.log(Math.max(r(), 1e-8))) * Math.cos(2 * Math.PI * r());
    function split(n) {
      const points = [];
      while (points.length < n) {
        const label = points.length % 2;
        let x, y;
        if (name === 'moons') {
          const t = r() * Math.PI;
          x = label ? 0.5 - Math.cos(t) : Math.cos(t) - 0.5;
          y = label ? 0.25 - Math.sin(t) : Math.sin(t) - 0.25;
          y *= 1.35;
        } else if (name === 'rings') {
          const t = r() * 2 * Math.PI,
            radius = (label ? 1.28 : 0.58) + 0.28 * (r() - 0.5);
          x = radius * Math.cos(t);
          y = radius * Math.sin(t);
        } else {
          const sign = r() < 0.5 ? -1 : 1;
          x = sign * (0.08 + 1.38 * r());
          y = sign * (label ? -1 : 1) * (0.08 + 1.38 * r());
        }
        const a = Math.round(inputScale * (x + noise())),
          b = Math.round(inputScale * (y + noise()));
        const id = a + ',' + b;
        if (used.has(id) || Math.max(Math.abs(a), Math.abs(b)) > 2 * inputScale) continue;
        used.add(id);
        points.push({ x: a / inputScale, y: b / inputScale, label });
      }
      return points;
    }
    return { train: split(128), validation: split(96), test: split(256) };
  }
  function paramCount(widths) {
    return [...widths, 1].reduce((total, n, i) => total + n * (1 + (i ? widths[i - 1] : 2)), 0);
  }
  // Compile a bounded update expression once per fit. Leaves read only
  // the current gradient and corrected moments, never validation targets.
  function compileUpdate(t) {
    if (typeof t === 'string') {
      const f = {
        adam: (d, m, v) => m / v,
        rms: (d, m, v) => d / v,
        momentum: (d, m) => m,
        sign: (d, m) => Math.sign(m),
      };
      if (!Object.hasOwn(f, t)) throw Error('Unknown update input');
      return f[t];
    }
    const ops = {
      avg: (a, b) => (a + b) / 2,
      blend: (a, b) => 0.75 * a + 0.25 * b,
      minAbs: (a, b) => (Math.abs(a) < Math.abs(b) ? a : b),
      maxAbs: (a, b) => (Math.abs(a) > Math.abs(b) ? a : b),
    };
    if (!Object.hasOwn(ops, t[0])) throw Error('Unknown update op');
    const l = compileUpdate(t[1]),
      r = compileUpdate(t[2]),
      op = ops[t[0]];
    return (d, m, v) => op(l(d, m, v), r(d, m, v));
  }
  function train(arch, rows, seed, epochs) {
    const update = arch.update && arch.update !== 'adam' ? compileUpdate(arch.update) : null;
    const { widths, rate } = arch;
    const sizes = [2, ...widths, 1],
      layers = sizes.length - 1;
    const rng = random(seed ^ 0x5ed7b3),
      shuffle = random(seed ^ 0xbaf224);
    const values = sizes.map((n) => new Float64Array(n)),
      grad = sizes.map((n) => new Float64Array(n));
    const offsets = [],
      count = paramCount(widths),
      params = new Float64Array(count);
    const sum = new Float64Array(count),
      m = new Float64Array(count),
      v = new Float64Array(count);
    let k = 0;
    for (let l = 0; l < layers; l++) {
      offsets.push(k);
      for (let j = 0; j < sizes[l + 1]; j++) {
        for (let i = 0; i < sizes[l]; i++) params[k++] = (2 * rng() - 1) * Math.sqrt(6 / sizes[l]);
        params[k++] = l === layers - 1 ? 0 : 0.03;
      }
    }
    const order = rows.map((_, i) => i);
    let tick = 0;
    const learning = [];
    for (let epoch = 0; epoch < epochs; epoch++) {
      for (let n = order.length - 1; n > 0; n--) {
        const i = Math.floor(shuffle() * (n + 1));
        [order[n], order[i]] = [order[i], order[n]];
      }
      let loss = 0;
      for (let n = 0; n < order.length; n++) {
        const { x, y, label } = rows[order[n]];
        values[0][0] = x;
        values[0][1] = y;
        for (let l = 0; l < layers; l++) {
          const a = values[l],
            b = values[l + 1];
          let pos = offsets[l];
          for (let j = 0; j < b.length; j++) {
            let z = 0;
            for (let i = 0; i < a.length; i++) z += a[i] * params[pos++];
            z += params[pos++];
            b[j] = l === layers - 1 ? z : Math.max(0, z);
          }
        }
        const z = values[layers][0];
        loss += Math.max(z, 0) - z * label + Math.log1p(Math.exp(-Math.abs(z)));
        grad[layers][0] = 1 / (1 + Math.exp(-z)) - label;
        for (let l = layers - 1; l >= 0; l--) {
          const a = values[l],
            b = values[l + 1],
            prev = grad[l],
            next = grad[l + 1];
          prev.fill(0);
          let pos = offsets[l];
          for (let j = 0; j < b.length; j++) {
            const d = l < layers - 1 && b[j] === 0 ? 0 : next[j];
            for (let i = 0; i < a.length; i++) {
              if (l) prev[i] += params[pos] * d;
              sum[pos++] += a[i] * d;
            }
            sum[pos++] += d;
          }
        }
        if ((n + 1) % 16 === 0) {
          tick++;
          const c1 = 1 - Math.pow(0.9, tick),
            c2 = 1 - Math.pow(0.999, tick);
          for (let i = 0; i < count; i++) {
            const d = sum[i] / 16;
            m[i] = 0.9 * m[i] + 0.1 * d;
            v[i] = 0.999 * v[i] + 0.001 * d * d;
            const denom = Math.sqrt(v[i] / c2) + 1e-8;
            const step = update
              ? rate * Math.max(-4, Math.min(4, update(d, m[i] / c1, denom)))
              : (rate * (m[i] / c1)) / denom;
            params[i] = Math.min(4, Math.max(-4, params[i] - step));
            sum[i] = 0;
          }
        }
      }
      learning.push(loss / rows.length);
    }
    const weights = offsets.map((start, l) => {
      let i = start;
      return Array.from({ length: sizes[l + 1] }, () => ({
        w: Array.from({ length: sizes[l] }, () => Math.round(params[i++] * weightScale)),
        bias: Math.round(params[i++] * inputScale * weightScale ** (l + 1)),
      }));
    });
    return {
      arch,
      learning,
      weights,
      count,
      inputScale,
      weightScale,
      scale: inputScale * weightScale ** layers,
    };
  }
  function logit(net, x, y) {
    let a = [Math.round(x * net.inputScale), Math.round(y * net.inputScale)];
    for (let l = 0; l < net.weights.length; l++) {
      const b = [];
      for (const { w, bias } of net.weights[l]) {
        let value = bias;
        for (let i = 0; i < w.length; i++) value += w[i] * a[i];
        b.push(l === net.weights.length - 1 ? value : Math.max(0, value));
      }
      a = b;
    }
    return a[0];
  }
  function evaluate(net, points) {
    let loss = 0,
      correct = 0;
    for (const { x, y, label } of points) {
      const z = logit(net, x, y) / net.scale;
      if (!Number.isFinite(z)) throw Error('Invalid activation');
      correct += Number(Number(z >= 0) === label);
      loss += Math.max(0, z) - label * z + Math.log1p(Math.exp(-Math.abs(z)));
    }
    return { correct, total: points.length, accuracy: correct / points.length, loss: loss / points.length };
  }
  const api = { random, datasets, dataset, paramCount, compileUpdate, train, logit, evaluate };
  if (typeof module !== 'undefined') module.exports = api;
  else root.SilicaNet = api;
})(globalThis);
