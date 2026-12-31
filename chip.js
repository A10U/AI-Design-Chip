// Isometric floorplan schematic. The tile counts follow the selected genotype.
function chipSVG(g) {
  const n = g.rules.filter((r) => r.hw).length;
  const colors = {
    die: ['#424867', '#262941', '#161b36'],
    edge: ['#939bb8', '#555f85', '#394261'],
    light: ['#e8e9fa', '#aaadce', '#868dae'],
    base: ['#242840', '#1c2139', '#0f1224'],
    core: ['#9581ff', '#6952de', '#4834b2'],
    memory: ['#56d6c3', '#259a99', '#116873'],
    fusion: ['#ffc66b', '#d7893d', '#ac5f30'],
    metal: ['#e5e2f2', '#8187a8', '#68718f'],
  };
  let svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 690 330" role="img" aria-label="แผนผังชิปจำลอง ' +
    g.lanes +
    ' เลน ' +
    g.banks +
    ' แบงก์หน่วยความจำ"><defs>';
  for (const [id, [high, low]] of Object.entries(colors))
    svg +=
      '<linearGradient id="g' +
      id +
      '" x2=".8" y2="1"><stop stop-color="' +
      high +
      '"/><stop offset="1" stop-color="' +
      low +
      '"/></linearGradient>';
  svg +=
    '<filter id="shadow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="10"/></filter><pattern id="dots" patternUnits="userSpaceOnUse" width="15" height="15"><circle r=".85" cx="1" cy="1" fill="#d7d9ec"/></pattern></defs><rect width="690" height="330" fill="url(#dots)"/>';
  const pt = (x, y, z = 0) => [345 + x - y, 185 + 0.51 * (x + y) - z];
  function path(points, color, w = 1, extra = '') {
    svg +=
      '<path d="M' +
      points.map((p) => p.join(',')).join(' L') +
      '" fill="none" stroke="' +
      color +
      '" stroke-width="' +
      w +
      '" ' +
      extra +
      '/>';
  }
  function plane(z, contents) {
    svg += '<g transform="matrix(1 .51 -1 .51 345 ' + (185 - z) + ')">' + contents + '</g>';
  }
  function rect(x, y, w, h, z, color, r = 0, attr = '') {
    plane(
      z,
      '<rect x="' +
        x +
        '" y="' +
        y +
        '" width="' +
        w +
        '" height="' +
        h +
        '" rx="' +
        r +
        '" fill="' +
        color +
        '" ' +
        attr +
        '/>',
    );
  }
  function block(x, y, w, h, z, d, id, stroke = '#ffffff55') {
    const p = (a, b, c) => pt(x + a, y + b, z + c);
    svg +=
      '<polygon points="' +
      [p(0, h, 0), p(w, h, 0), p(w, h, d), p(0, h, d)].join(' ') +
      '" fill="' +
      colors[id][1] +
      '"/><polygon points="' +
      [p(w, 0, 0), p(w, h, 0), p(w, h, d), p(w, 0, d)].join(' ') +
      '" fill="' +
      colors[id][2] +
      '"/>';
    rect(x, y, w, h, z + d, 'url(#g' + id + ')', 0, 'stroke="' + stroke + '" stroke-width=".85"');
  }
  for (const sx of [1, -1])
    for (const sy of [1, -1])
      for (let i = 0; i < 11; i++) {
        const x = 96 * sx,
          y = (i * 15 - 75) * sy;
        const line = [
          [x, y],
          [(127 + Math.abs(i - 5) * 4) * sx, y],
          [((i % 3) * 31 + 174) * sx, y - (11 + (i % 4) * 8) * sy],
          [(202 + (i % 4) * 34) * sx, y - (11 + (i % 4) * 8) * sy],
        ];
        const points = line.map(([a, b]) => (sy === 1 ? pt(a, b) : pt(b, a)));
        path(points, i % 4 === 0 ? '#b9b7ed' : '#d6d8ec', 1.25);
        const [a, b] = points.at(-1);
        svg +=
          '<circle cx="' + a + '" cy="' + b + '" r="2.6" fill="#fff" stroke="#bbbce0" stroke-width="1.25"/>';
      }
  rect(-111, -111, 222, 222, -12, '#242450', 7, 'opacity=".33" filter="url(#shadow)"');
  block(-111, -111, 222, 222, 0, 8, 'base');
  for (let i = 0; i < 28; i++) {
    const t = i * 7.5 - 104;
    block(109, t, 11, 4, 2, 4, 'metal');
    block(t, 109, 4, 11, 2, 4, 'metal');
  }
  block(-113, -113, 226, 226, 8, 5, 'edge');
  block(-113, -113, 226, 226, 13, 10, 'die');
  block(-107, -107, 214, 214, 23, 2, 'base');
  for (let i = 0; i < 39; i++) {
    const k = i * 5 - 96;
    for (const [x, y, w, h] of [
      [k, -104, 2, 13],
      [-104, k, 13, 2],
      [k, 91, 2, 13],
      [91, k, 13, 2],
    ])
      rect(x, y, w, h, 25, i % 4 === 0 ? '#d2bf91' : '#707797');
  }
  block(-95, -95, 190, 190, 25, 5, 'edge');
  block(-92, -92, 184, 184, 30, 3, 'base');
  // Memory strips
  const columns = Math.min(g.banks, 8);
  for (let i = 0; i < g.banks; i++) {
    const w = 170 / columns - 2,
      h = 38 / Math.ceil(g.banks / columns) - 2;
    const x = -84 + (i % columns) * (w + 2),
      y = -84 + Math.floor(i / columns) * (h + 2);
    block(x, y, w, h, 33, 7, 'memory');
    for (let j = 3; j < w - 1; j += 3) rect(x + j, y + 2, 0.8, h - 4, 40, '#befff36e');
  }
  const cols = Math.min(g.lanes, 4),
    rows = g.lanes / cols;
  const wide = (n ? 128 : 172) / cols,
    high = 124 / rows;
  for (let i = 0; i < g.lanes; i++) {
    const x = -84 + (i % cols) * wide,
      y = -39 + Math.floor(i / cols) * high,
      w = wide - 4,
      h = high - 4;
    block(x, y, w, h, 33, 9, 'core');
    rect(x + 2, y + 2, w - 4, h - 4, 42, 'none', 0, 'stroke="#dcd4ff99"');
    const lineCount = Math.max(2, Math.floor((h - 10) / 3));
    for (let j = 0; j < lineCount; j++) rect(x + 5, y + 5 + j * 3, (w - 10) * 0.38, 1.2, 42, '#e3dbff88');
    for (let k = 0; k < 2; k++)
      for (let j = 0; j < 2; j++)
        rect(x + w * 0.51 + k * w * 0.21, y + 4 + (j * (h - 7)) / 2, w * 0.17, (h - 10) / 2, 42, '#523bc080');
    rect(x + w - 6, y + 2, 3, 2, 42, '#eeebff');
  }
  for (let i = 0; i < n; i++) {
    const x = 49,
      y = -39 + (i * 124) / n,
      h = 124 / n - 4;
    block(x, y, 35, h, 33, 8, 'fusion');
    for (let j = 4; j < h - 3; j += 5) rect(x + 4, y + j, 27, 2, 41, '#ffedbb90');
    rect(x + 16, y + 2, 3, h - 4, 41, '#b5663277');
  }
  function callout(anchor, side, y, label, color) {
    const right = side === 1,
      x = right ? 571 : 119;
    path([anchor, [x - side * 28, y], [x, y]], color, 1.25);
    svg +=
      '<circle cx="' +
      anchor[0] +
      '" cy="' +
      anchor[1] +
      '" r="4" stroke="white" stroke-width="1.8" fill="' +
      color +
      '"/><rect x="' +
      (right ? x : x - 99) +
      '" y="' +
      (y - 14) +
      '" width="99" height="28" rx="6" fill="white" stroke="#e2e2f0"/><circle cx="' +
      (right ? x + 12 : x - 87) +
      '" cy="' +
      y +
      '" r="3.5" fill="' +
      color +
      '"/><text x="' +
      (right ? x + 22 : x - 77) +
      '" y="' +
      (y + 4) +
      '" fill="#313554" font-family="monospace" font-size="11.5" font-weight="600">' +
      label +
      '</text>';
  }
  callout(pt(-56, 34, 43), -1, 92, 'ALU × ' + g.lanes, '#7454e8');
  callout(pt(30, -69, 41), 1, 72, 'SRAM × ' + g.banks, '#18a693');
  if (n) callout(pt(65, 28, 42), 1, 242, 'FUSE × ' + n, '#db8c31');
  return svg + '</svg>';
}
