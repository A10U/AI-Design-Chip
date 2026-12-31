// Small classifiers. Training uses floating point on the host. Deployment uses
// integer dot products; the scale is carried through ReLU without division.
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined';
  const digits = node ? require('./digits') : root.SilicaDigits;
  const pen = node ? require('./pen') : root.SilicaPen;
  const tables = node ? require('./table') : root.SilicaTable;
  const weightScale = 16;
  function random(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const datasets = {
    moons: 'จันทร์เสี้ยว',
    rings: 'วงแหวน',
    xor: 'สลับสี่มุม',
    digits: 'ตัวเลขเขียนมือ',
    pen: 'ตัวเลขที่วาดบนจอ',
    table: 'ตารางข้อมูลของฉัน',
  };
  const planar = ['moons', 'rings', 'xor'];
  const plane = {
    inputs: 2,
    outputs: 1,
    inputScale: 128,
    sizes: [3, 4, 5, 6, 8, 10],
    start: [[3], [4], [6], [8], [4, 4], [6, 4], [4, 6], [6, 6]],
  };
  // Pixels are 0-16, so a scale of 16 keeps them exact. Widths are multiples
  // of the 8-input chunk used by the deployed kernels.
  const image = {
    inputs: 64,
    outputs: 10,
    inputScale: 16,
    sizes: [8, 16, 24, 32],
    start: [[8], [16], [24], [32], [8, 8], [16, 8], [16, 16], [24, 16]],
  };
  // Scaled table inputs stay within 4 x 64 = 256, like the planar tasks.
  const tabular = {
    inputScale: 64,
    sizes: [4, 6, 8, 16, 24],
    start: [[4], [8], [16], [24], [4, 4], [8, 8], [16, 8], [16, 16]],
  };
  const shape = (name, data) =>
    name === 'table'
      ? { ...tabular, inputs: data.size, outputs: data.outputs }
      : name === 'digits' || name === 'pen'
        ? image
        : plane;
  function images(text, n, r) {
    const rows = Array.from({ length: text.length / 65 }, (_, i) => i);
    for (let i = 0; i < n; i++) {
      const j = i + Math.floor(r() * (rows.length - i));
      [rows[i], rows[j]] = [rows[j], rows[i]];
    }
    return rows.slice(0, n).map((row) => {
      const v = Array.from(text.slice(row * 65, row * 65 + 65), (c) => c.charCodeAt(0) - 97);
      return { label: v.pop(), v: v.map((x) => x / 16) };
    });
  }
  function dataset(name, seed, table) {
    if (!Object.hasOwn(datasets, name)) throw Error('Unknown data');
    const r = random(seed ^ 0x347ab64),
      used = new Set(),
      { inputScale } = plane;
    if (name === 'table') return tables.split(table, r);
    const source = { digits: [digits, 640], pen: [pen, 1280] }[name];
    if (source) {
      const [{ train, test }, n] = source,
        seen = images(train, n + 320, r);
      return { train: seen.slice(0, n), validation: seen.slice(n), test: images(test, 512, r) };
    }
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
  function paramCount(widths, { inputs, outputs } = plane) {
    return [...widths, outputs].reduce((total, n, i) => total + n * (1 + (i ? widths[i - 1] : inputs)), 0);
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
  function train(arch, rows, seed, epochs, io = plane) {
    const update = arch.update && arch.update !== 'adam' ? compileUpdate(arch.update) : null;
    const { widths, rate } = arch,
      { inputScale } = io;
    const sizes = [io.inputs, ...widths, io.outputs],
      layers = sizes.length - 1;
    const rng = random(seed ^ 0x5ed7b3),
      shuffle = random(seed ^ 0xbaf224);
    const values = sizes.map((n) => new Float64Array(n)),
      grad = sizes.map((n) => new Float64Array(n));
    const offsets = [],
      count = paramCount(widths, io),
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
        const row = rows[order[n]],
          { label } = row;
        values[0].set(vector(row));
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
        if (io.outputs === 1) {
          loss += Math.max(z, 0) - z * label + Math.log1p(Math.exp(-Math.abs(z)));
          grad[layers][0] = 1 / (1 + Math.exp(-z)) - label;
        } else {
          const p = softmax(values[layers]);
          loss -= Math.log(Math.max(p[label], 1e-300));
          for (let j = 0; j < p.length; j++) grad[layers][j] = p[j] - Number(j === label);
        }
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
        if ((n + 1) % 16 === 0 || n + 1 === order.length) {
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
  function forward(net, v) {
    let a = v.map((x) => Math.round(x * net.inputScale));
    for (let l = 0; l < net.weights.length; l++) {
      const b = [];
      for (const { w, bias } of net.weights[l]) {
        let value = bias;
        for (let i = 0; i < w.length; i++) value += w[i] * a[i];
        b.push(l === net.weights.length - 1 ? value : Math.max(0, value));
      }
      a = b;
    }
    return a;
  }
  const vector = (row) => row.v || [row.x, row.y];
  const logit = (net, x, y) => forward(net, [x, y])[0];
  function softmax(z) {
    const top = Math.max(...z),
      e = Array.from(z, (x) => Math.exp(x - top)),
      total = e.reduce((a, b) => a + b, 0);
    return e.map((x) => x / total);
  }
  // One output is a two-class logit; several outputs are one score per class.
  const classify = (out) => (out.length === 1 ? Number(out[0] >= 0) : out.indexOf(Math.max(...out)));
  function read(net, row) {
    const out = forward(net, vector(row)),
      { label } = row,
      z = out[0] / net.scale;
    if (!out.every(Number.isFinite)) throw Error('Invalid activation');
    if (out.length === 1)
      return {
        label: classify(out),
        loss: Math.max(0, z) - label * z + Math.log1p(Math.exp(-Math.abs(z))),
        brier: (1 / (1 + Math.exp(-z)) - label) ** 2,
      };
    const p = softmax(out.map((x) => x / net.scale));
    return {
      label: classify(out),
      loss: -Math.log(Math.max(p[label], 1e-300)),
      brier: p.reduce((sum, x, j) => sum + (x - Number(j === label)) ** 2, 0) / 2,
    };
  }
  function evaluate(net, points) {
    let loss = 0,
      correct = 0;
    for (const row of points) {
      const out = read(net, row);
      correct += Number(out.label === row.label);
      loss += out.loss;
    }
    return { correct, total: points.length, accuracy: correct / points.length, loss: loss / points.length };
  }
  const api = {
    random,
    datasets,
    planar,
    shape,
    dataset,
    paramCount,
    compileUpdate,
    train,
    vector,
    forward,
    logit,
    classify,
    read,
    evaluate,
  };
  if (node) module.exports = api;
  else root.SilicaNet = api;
})(globalThis);
