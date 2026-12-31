(function () {
  'use strict';
  const M = MetaSearch,
    N = SilicaNet,
    A = MetaFiles,
    App = SilicaApp;
  const percent = (v) => (v * 100).toFixed(1) + '%';
  const topology = (b) =>
    [b.net.weights[0][0].w.length, ...b.net.weights.map((layer) => layer.length)].join(' → ');
  const isImage = () => ['digits', 'pen'].includes(run.config.dataset);
  const isTable = () => run.config.dataset === 'table';
  const unit = () => (isImage() ? T`ภาพ` : isTable() ? T`แถว` : T`จุด`);
  const selection = { elite: 'เลือกตัวที่ดีที่สุด', uniform: 'สุ่มเท่ากัน', rank: 'ถ่วงตามอันดับ', tournament: 'แข่งขัน' };
  const policyName = (p) =>
    tr(selection[p.selection]) +
    (p.selection === 'tournament'
      ? ' ' + T`${p.pressure} ตัว`
      : p.selection === 'rank'
        ? ' × ' + p.pressure / 2
        : '');
  const types = {
    width: ['ความกว้าง', '#7150d7'],
    depth: ['จำนวนชั้น', '#b292f6'],
    rate: ['อัตราเรียนรู้', '#447be2'],
    hardware: ['ชิป', '#149e9e'],
    fuse: ['วงจรรวม', '#5cc7a2'],
    language: ['ภาษา', '#f2ae54'],
    compiler: ['คอมไพเลอร์', '#e47752'],
  };
  let run = M.create(),
    cursor = 0,
    timer = null,
    point = null;
  const verified = new WeakMap();
  function audit(b) {
    if (!verified.has(b)) verified.set(b, M.audit(b, run.data.test));
    return verified.get(b);
  }
  const latest = () => run.history.length - 1;
  const chosen = () => run.history[cursor].core.best;
  const name = () => 'Silica-' + run.config.dataset + '-S' + run.config.seed + '-R' + cursor;
  const map = $('metaMap'),
    ctx = map.getContext('2d');
  const bg = document.createElement('canvas');
  bg.width = 300;
  bg.height = 164;
  const bgctx = bg.getContext('2d');
  let rendered = null;
  const violet = '#6641da',
    orange = '#e46d3f';
  function fillSurface(net) {
    if (net === rendered) return;
    const w = bg.width,
      h = bg.height,
      pixels = bgctx.createImageData(w, h);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const x = ((i + 0.5) / w) * 4 - 2,
          y = 1.8 - ((j + 0.5) / h) * 3.6;
        const value = N.logit(net, x, y) / net.scale;
        const alpha = 0.33 + 0.67 * Math.tanh(Math.abs(value) * 0.38);
        const base = value >= 0 ? [255, 222, 201] : [221, 212, 255];
        for (let k = 0; k < 3; k++)
          pixels.data[4 * (j * w + i) + k] = Math.round(255 + (base[k] - 255) * alpha);
        pixels.data[4 * (j * w + i) + 3] = 255;
      }
    bgctx.putImageData(pixels, 0, 0);
    rendered = net;
  }
  // Mistakes come first, so a small sheet shows what the model gets wrong.
  let sheet = [];
  const columns = 10,
    cells = 50;
  function drawDigits() {
    const b = chosen(),
      rows = run.data[$('metaSplit').value].map((row) => ({ row, label: N.read(b.net, row).label }));
    const wrong = rows.filter((t) => t.label !== t.row.label);
    sheet = [...wrong, ...rows.filter((t) => t.label === t.row.label)].slice(0, cells);
    const w = map.width / columns,
      h = map.height / (cells / columns);
    ctx.fillStyle = '#f8f9ff';
    ctx.fillRect(0, 0, map.width, map.height);
    ctx.textAlign = 'center';
    ctx.font = '600 24px system-ui, sans-serif';
    sheet.forEach(({ row, label }, i) => {
      const x = (i % columns) * w,
        y = Math.floor(i / columns) * h,
        bad = label !== row.label;
      if (point === row) {
        ctx.fillStyle = '#dcd4ff';
        ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
      }
      row.v.forEach((v, k) => {
        ctx.fillStyle = 'rgba(36,27,64,' + v + ')';
        ctx.fillRect(x + 15 + (k % 8) * 7.5, y + 6 + Math.floor(k / 8) * 7.5, 7.5, 7.5);
      });
      ctx.fillStyle = bad ? '#c2410c' : '#5b6078';
      ctx.fillText(bad ? row.label + ' → ' + label : label, x + w / 2, y + 90);
    });
    const summary = T`ทายผิด ${wrong.length} จาก ${rows.length} ภาพ`;
    map.setAttribute('aria-label', T`ภาพตัวเลขและผลทาย` + ' ' + summary);
    if (!point) return ($('metaPoint').textContent = summary + ' ' + T`เรียงไว้ก่อน (เฉลย → ที่ทาย)`);
    const out = M.execute(b.net, b.deployment, point.v).map((x) => x / b.net.scale),
      best = N.classify(out),
      top = Math.max(...out),
      total = out.reduce((sum, x) => sum + Math.exp(x - top), 0);
    $('metaPoint').textContent = T`ทาย ${best} · เฉลย ${point.label} · มั่นใจ ${percent(1 / total)}`;
  }
  // How often each answer in a table is right, and what it is mistaken for.
  function showAnswers() {
    const { classes } = run.config.table,
      rows = run.data[$('metaSplit').value],
      count = classes.map(() => classes.map(() => 0));
    for (const row of rows) count[row.label][N.read(chosen().net, row).label]++;
    const sizes = count.map((line) => line.reduce((a, b) => a + b, 0));
    $('metaAnswers').tBodies[0].replaceChildren(
      ...count.map((line, k) => {
        const wrong = line.map((n, i) => (i === k ? 0 : n)),
          most = Math.max(...wrong),
          tr = document.createElement('tr');
        for (const text of [
          classes[k],
          sizes[k],
          line[k] + ' (' + Math.round((100 * line[k]) / (sizes[k] || 1)) + '%)',
          most ? classes[wrong.indexOf(most)] + ' × ' + most : '–',
        ])
          tr.append(Object.assign(document.createElement('td'), { textContent: text }));
        return tr;
      }),
    );
    $('metaPoint').textContent =
      T`ถ้าตอบแบบที่พบบ่อยที่สุดเสมอ จะถูก ${percent(Math.max(...sizes) / rows.length)}` +
      (rows.length < 50 ? ' · ' + T`แถวมีน้อย ความแม่นจริงอาจต่างจากนี้มาก` : '');
  }
  function drawMap() {
    const b = chosen(),
      net = b.net,
      plane = !isImage() && !isTable();
    $('metaMapTitle').textContent = isImage()
      ? T`ตัวเลขที่ AI อ่าน`
      : isTable()
        ? T`ผลแยกตามคำตอบ`
        : T`ขอบเขตการจำแนก`;
    for (const e of document.querySelectorAll('.planeOnly')) e.hidden = !plane;
    map.hidden = isTable();
    $('metaAnswers').hidden = !isTable();
    if (isTable()) return showAnswers();
    if (isImage()) return drawDigits();
    map.setAttribute('aria-label', T`ภาพพื้นที่ทำนายสองกลุ่ม คลิกเพื่อทดลองทำนายจุดใหม่`);
    fillSurface(net);
    ctx.drawImage(bg, 0, 0, map.width, map.height);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#6c648b1e';
    for (let i = 1; i < 8; i++) {
      ctx.beginPath();
      ctx.moveTo((i * map.width) / 8, 0);
      ctx.lineTo((i * map.width) / 8, map.height);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, (i * map.height) / 8);
      ctx.lineTo(map.width, (i * map.height) / 8);
      ctx.stroke();
    }
    function dot(x, y, r, fill, border, weight) {
      ctx.beginPath();
      ctx.arc(((x + 2) * map.width) / 4, ((1.8 - y) * map.height) / 3.6, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = border;
      ctx.lineWidth = weight;
      ctx.stroke();
    }
    for (const { x, y, label } of run.data[$('metaSplit').value]) {
      const wrong = Number(N.logit(net, x, y) >= 0) !== label;
      dot(x, y, wrong ? 7.5 : 6.5, label ? orange : violet, wrong ? '#241b40' : 'white', wrong ? 3 : 2);
    }
    if (point) {
      const score = M.execute(net, b.deployment, [point.x, point.y])[0] / net.scale;
      dot(point.x, point.y, 13, 'white', '#1a193a', 3);
      dot(point.x, point.y, 8, score >= 0 ? orange : violet, 'white', 1);
      $('metaPoint').textContent =
        T`กลุ่ม ${Number(score >= 0)}` + ' · P(1) ' + percent(1 / (1 + Math.exp(-score)));
    } else $('metaPoint').textContent = T`คลิกจุดเพื่อทำนาย`;
  }
  map.onclick = (e) => {
    const box = map.getBoundingClientRect();
    if (isImage()) {
      const column = Math.floor((columns * (e.clientX - box.left)) / box.width),
        line = Math.floor(((cells / columns) * (e.clientY - box.top)) / box.height);
      point = sheet[line * columns + column]?.row || null;
      return drawMap();
    }
    point = {
      x: (4 * (e.clientX - box.left)) / box.width - 2,
      y: 1.8 - (3.6 * (e.clientY - box.top)) / box.height,
    };
    drawMap();
  };
  $('metaSplit').onchange = () => {
    if (isImage()) point = null;
    drawMap();
  };
  // 64 inputs are unreadable as lines. Show each first-layer neuron as the
  // 8 by 8 picture of its weights instead.
  function weightMaps(b) {
    const neurons = b.net.weights[0],
      columns = Math.min(8, neurons.length),
      lines = Math.ceil(neurons.length / columns),
      size = Math.min(62, 250 / lines, 540 / columns),
      cell = (size - 8) / 8;
    let svg =
      '<svg viewBox="0 0 600 326" role="img" aria-label="' + T`น้ำหนักชั้นแรก ${neurons.length} นิวรอน` + '">';
    neurons.forEach(({ w }, n) => {
      const x = 300 + ((n % columns) - columns / 2) * size + 4,
        y = 140 + (Math.floor(n / columns) - lines / 2) * size + 4,
        peak = Math.max(1, ...w.map(Math.abs));
      svg += '<g><title>' + T`นิวรอน ${n + 1}` + '</title>';
      svg +=
        '<rect x="' + x + '" y="' + y + '" width="' + cell * 8 + '" height="' + cell * 8 + '" fill="white"/>';
      w.forEach((v, i) => {
        if (v)
          svg +=
            '<rect x="' +
            (x + (i % 8) * cell) +
            '" y="' +
            (y + Math.floor(i / 8) * cell) +
            '" width="' +
            cell +
            '" height="' +
            cell +
            '" fill="' +
            (v > 0 ? violet : orange) +
            '" fill-opacity="' +
            (Math.abs(v) / peak).toFixed(2) +
            '"/>';
      });
      svg += '</g>';
    });
    $('networkDiagram').innerHTML =
      svg +
      '<text x="300" y="306" font-size="14" fill="#565e7b" text-anchor="middle">' +
      T`น้ำหนัก 64 พิกเซลของนิวรอนชั้นแรกแต่ละตัว` +
      '</text></svg>';
  }
  function diagram(b) {
    if (isImage()) return weightMaps(b);
    const net = b.net,
      sizes = [net.weights[0][0].w.length, ...net.weights.map((layer) => layer.length)];
    const at = (l, i) => [
      70 + (460 * l) / (sizes.length - 1),
      148 + (i - (sizes[l] - 1) / 2) * Math.min(76, 211 / Math.max(1, sizes[l] - 1)),
    ];
    let svg =
      '<svg viewBox="0 0 600 326" role="img" aria-label="' +
      T`โครงข่าย` +
      ' ' +
      topology(b) +
      '"><defs><pattern id="netDots" width="15" height="15" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r=".9" fill="#d0d5e8"/></pattern></defs><rect width="600" height="326" fill="url(#netDots)"/>';
    for (const [l, layer] of net.weights.entries())
      for (const [j, row] of layer.entries())
        for (const [i, weight] of row.w.entries()) {
          const [x, y] = at(l, i),
            [x1, y1] = at(l + 1, j),
            d = (x1 - x) * 0.48,
            power = Math.min(1, Math.abs(weight / net.weightScale) / 2);
          if (!weight) continue;
          svg +=
            '<path d="M' +
            x +
            ' ' +
            y +
            ' C' +
            (x + d) +
            ' ' +
            y +
            ' ' +
            (x1 - d) +
            ' ' +
            y1 +
            ' ' +
            x1 +
            ' ' +
            y1 +
            '" fill="none" stroke="' +
            (weight > 0 ? violet : orange) +
            '" stroke-opacity="' +
            (0.2 + 0.58 * power) +
            '" stroke-width="' +
            (0.75 + power * 3) +
            '"><title>' +
            weight / net.weightScale +
            '</title></path>';
        }
    sizes.forEach((n, l) => {
      const radius = n > 12 ? 80 / n : n > 6 ? 9 : n > 4 ? 13 : 18;
      const x = at(l, 0)[0],
        color = l === 0 ? '#454d75' : l === sizes.length - 1 ? '#138875' : violet;
      for (let i = 0; i < n; i++) {
        const y = at(l, i)[1];
        svg +=
          '<circle cx="' +
          x +
          '" cy="' +
          y +
          '" r="' +
          (radius + 3) +
          '" fill="' +
          color +
          '" opacity=".09"/><circle cx="' +
          x +
          '" cy="' +
          y +
          '" r="' +
          radius +
          '" fill="white" stroke="' +
          color +
          '" stroke-width="1.8"/>';
        if (!isTable() && (l === 0 || l === sizes.length - 1))
          svg +=
            '<text x="' +
            x +
            '" y="' +
            (y + 4) +
            '" font-size="14" fill="' +
            color +
            '" font-weight="600" text-anchor="middle">' +
            (l ? 'ŷ' : i ? 'y' : 'x') +
            '</text>';
        else svg += '<circle cx="' + x + '" cy="' + y + '" r="' + radius * 0.47 + '" fill="' + color + '"/>';
      }
      svg +=
        '<text text-anchor="middle" x="' +
        x +
        '" y="292" font-size="14" fill="#565e7b">' +
        (l === 0 ? T`อินพุต` : l === sizes.length - 1 ? T`ผลลัพธ์` : 'ReLU') +
        (isTable() || (l && l < sizes.length - 1) ? ' × ' + n : '') +
        '</text>';
    });
    $('networkDiagram').innerHTML = svg + '</svg>';
  }
  const words = {
    reward: 'สูตรรางวัล',
    parents: 'กลุ่มกลยุทธ์ต้นทาง',
    mix: 'โอกาสผสมกลยุทธ์',
    edits: 'รายการแก้กลยุทธ์',
    strength: 'จำนวนครั้งที่แก้กลยุทธ์',
    keep: 'จำนวนกฎที่เก็บ',
    breeders: 'กลุ่มกฎพ่อแม่',
    splice: 'โอกาสผสมกฎ',
    depth: 'จำนวนครั้งที่แก้กฎ',
    rewrite: 'รายการแก้กฎ',
    peak: 'ลูกเก่งสุด',
    mean: 'เฉลี่ย',
    median: 'มัธยฐาน',
    floor: 'ลูกท้ายสุด',
    selection: 'วิธีคัด',
    pressure: 'แรงคัดเลือก',
    cross: 'การผสม',
    steps: 'จำนวนครั้ง',
    add: 'เพิ่ม',
    drop: 'ลบ',
    swap: 'สลับ',
  };
  const showField = (field, v) =>
    Array.isArray(v)
      ? v.map((k) => tr(words[k])).join(' · ')
      : ['mix', 'splice'].includes(field)
        ? Math.round(100 * v) + '%'
        : v;
  function showCore(h) {
    const c = h.core.criteria,
      C = SilicaCore,
      selected = c?.trials[0].program || C.base;
    const tag = (p) => 'K' + p.id;
    $('coreWinner').textContent = T`รอบ ${h.round}` + ' · ' + tag(selected);
    $('coreDetails').hidden = !c;
    $('coreNote').textContent = c
      ? T`เลือกดูสูตรที่แข่งกันในรอบนี้ · ${tag(selected)} ชนะด้วยคะแนนชุด B ${c.trials[0].judge.toFixed(5)} (ยิ่งต่ำยิ่งดี)`
      : T`เริ่มจากสูตร K1 และโมเดลตั้งต้น 8 แบบ`;
    const tabs = $('coreTabs');
    tabs.replaceChildren();
    const options = c ? [...c.trials.map((t) => t.program), C.base] : [C.base];
    function show(i) {
      const p = options[i];
      Array.from(tabs.children).forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
      $('coreInfo').innerHTML = [
        [T`เกณฑ์เลือกโมเดล` + ' · ' + tag(p), C.expression(p.quality) + ' + 0.04 × ' + C.expression(p.cost)],
        [T`วิธีปรับน้ำหนักระหว่างฝึก`, C.expression(p.update)],
        [T`รางวัลสำหรับกฎชั้นนอก`, C.expression(p.credit)],
      ]
        .map(([label, formula]) => '<div>' + label + '<code>' + formula + '</code></div>')
        .join('');
      if (!c) {
        $('coreCaution').hidden = true;
        $('coreVerdict').textContent = '';
        return;
      }
      const nominee = c.trials[i]?.nominee ?? c.reference;
      const points = c.measurements[nominee].features;
      const ownScore = C.evaluateFormula(p, points);
      const lineage = p.parent
        ? p.donor
          ? T`สืบจาก K${p.parent} และรับส่วนหนึ่งจาก K${p.donor.id}`
          : T`สืบจาก K${p.parent}`
        : T`สูตรตั้งต้น`;
      $('coreVerdict').textContent = [
        tag(p) + ' · ' + lineage,
        T`เลือก M${nominee + 1} ด้วยคะแนนชุด A ${ownScore.toFixed(6)}`,
        ...(p === C.base
          ? []
          : [nominee === c.reference ? T`เหมือนสูตรตั้งต้น` : T`ต่างจากสูตรตั้งต้นที่เลือก M${c.reference + 1}`]),
        T`โมเดลที่แสดงฝึกด้วย ${C.expression(h.core.best.g.arch.update || 'adam')}`,
      ].join(' · ');
      $('coreCaution').hidden = C.usesTime(p, points);
      $('coreChoices').innerHTML = c.measurements
        .map(({ features, judge }, j) => ({
          j,
          judge,
          score: C.evaluateFormula(p, features),
          base: C.evaluateFormula(C.base, features),
          cycles: Math.round(Math.expm1(features.time) * 1000),
          error: features.error,
        }))
        .sort((a, b) => a.score - b.score)
        .slice(0, 5)
        .map(
          (x) =>
            '<tr>' +
            [
              'M' + (x.j + 1),
              x.score.toFixed(6),
              x.base.toFixed(6),
              percent(x.error),
              fmt(x.cycles),
              x.judge.toFixed(6),
            ]
              .map((v) => '<td>' + v + '</td>')
              .join('') +
            '</tr>',
        )
        .join('');
      $('coreSelected').textContent =
        T`5 อันดับแรกตามสูตร ${tag(p)} · เปรียบเทียบอันดับภายในแต่ละสูตร เพราะคะแนนต่างสูตรใช้สเกลต่างกัน`;
    }
    options.forEach((p, i) => {
      const b = document.createElement('button');
      b.textContent = c && i < c.trials.length ? tag(p) + (i === 0 ? ' · ' + T`ชนะ` : '') : T`สูตรตั้งต้น`;
      b.onclick = () => show(i);
      tabs.append(b);
    });
    show(0);
    $('coreRanks').innerHTML = (c?.trials || [])
      .map(
        (t) =>
          '<tr>' +
          [
            tag(t.program),
            'M' + (t.nominee + 1),
            t.judgeGlobal.toFixed(6),
            t.judgeOwn.toFixed(6),
            t.judge.toFixed(6),
          ]
            .map((v) => '<td>' + v + '</td>')
            .join('') +
          '</tr>',
      )
      .join('');
  }
  function rules(h, selected) {
    const winner = h.core.board[0]?.rule;
    $('ruleWinner').textContent = T`รอบ ${h.round}` + (winner ? ' · R' + winner.id : '');
    $('ruleDetails').hidden = !winner;
    $('ruleLine').replaceChildren();
    $('ruleInfo').replaceChildren();
    if (!winner) {
      $('ruleNote').textContent = h.round
        ? T`ทุกวิธีทดลองด้วยกลยุทธ์เดียวกันก่อน กฎทั้ง 4 จะเริ่มสร้างผลงานในรอบที่ 2`
        : T`เริ่มจากโครงข่าย 8 แบบ รอผลรุ่นลูกชุดแรกเพื่อนำไปสร้างกลยุทธ์`;
      return;
    }
    const byId = new Map(
      run.history.slice(1, h.round).flatMap((step) => step.core.next.map((x) => [x.rule.id, x.rule])),
    );
    const chain = [];
    for (let p = winner; p; p = byId.get(p.parent)) chain.unshift(p);
    const rule = selected || winner,
      c = rule.code,
      parent = byId.get(rule.parent);
    $('ruleNote').textContent =
      T`เลือกกฎในสายตระกูลหลักเพื่อดูวิธีสร้างรุ่นลูก · R${winner.id} ชนะรอบนี้และเก็บกฎเดิมไว้ ${winner.code.keep} จาก 4 กฎ`;
    for (const p of chain) {
      const b = document.createElement('button');
      b.textContent = 'R' + p.id;
      b.setAttribute('aria-pressed', String(p === rule));
      b.onclick = () => rules(h, p);
      if (p.parent) $('ruleLine').append('→');
      $('ruleLine').append(b);
    }
    const weights = [...new Set(c.reward)]
      .map(
        (k) =>
          tr(words[k]) +
          ' ' +
          Math.round((c.reward.filter((v) => v === k).length / c.reward.length) * 100) +
          '%',
      )
      .join(' · ');
    $('ruleInfo').innerHTML = [
      [
        'R' + rule.id + ' · ' + T`สูตรรางวัลภายใน`,
        weights,
        T`สุ่มจาก ${c.parents} กลยุทธ์แรก · ผสม ${showField('mix', c.mix)} · แก้ ${c.strength} ครั้ง`,
      ],
      [
        T`การคัดกฎเมื่อชนะ`,
        T`เก็บ ${c.keep} กฎ · เลือกพ่อแม่จาก ${c.breeders} อันดับแรก`,
        T`เริ่มใช้ในรอบ ${rule.born + 1}`,
      ],
      [
        T`การแก้สำเนาตัวเอง`,
        T`แก้ ${c.depth} ครั้ง · ผสมกฎ ${showField('splice', c.splice)}`,
        T`โอกาสแก้รายการสุ่มเอง ${percent(c.rewrite.filter((k) => k === 'rewrite').length / c.rewrite.length)} ต่อครั้ง`,
      ],
    ]
      .map(([k, v, s]) => '<div>' + k + '<strong>' + v + '</strong>' + s + '</div>')
      .join('');
    $('ruleBefore').textContent = parent ? 'R' + parent.id : T`ที่มา`;
    $('ruleAfter').textContent = 'R' + rule.id;
    $('ruleDiff').innerHTML =
      rule.changed
        .map(
          (k) =>
            '<tr><td>' +
            tr(words[k]) +
            '</td><td>' +
            showField(k, parent.code[k]) +
            '</td><td>' +
            showField(k, c[k]) +
            '</td></tr>',
        )
        .join('') ||
      '<tr><td colspan="3">' + (parent ? T`ไม่มีส่วนที่ต่างจากต้นทางหลังแก้ไข` : T`กฎตั้งต้น`) + '</td></tr>';
    $('ruleOps').textContent = [
      ...(rule.parent
        ? [
            T`R${rule.parent} สร้าง R${rule.id} โดยสุ่มแก้ ${rule.ops.length} ครั้งตามลำดับนี้ ${rule.ops.map((k) => tr(words[k])).join(' → ')}`,
          ]
        : []),
      ...(rule.donor ? [T`รับ${tr(words[rule.donor.field])}จาก R${rule.donor.id}`] : []),
      T`R${rule.id} สุ่มแก้กฎจาก ${c.rewrite.length} ช่อง ได้แก่ ${showField('rewrite', c.rewrite)} โดยช่องที่ซ้ำจะเพิ่มโอกาสถูกเลือก`,
    ].join(' · ');
  }
  function strategy(h) {
    const p = h.core.strategy;
    $('metaWinner').textContent = h.round ? T`รอบ ${h.round}` : T`เริ่มต้น`;
    $('metaPolicy').innerHTML = [
      [T`คัดพ่อแม่`, policyName(p)],
      [T`โอกาสผสม`, Math.round(p.cross * 100) + '%'],
      [T`แก้ต่อตัว`, T`${p.steps} ครั้ง`],
      [T`ตัวเลือกการกลายพันธุ์`, T`${p.edits.length} ช่อง`],
    ]
      .map(([k, v]) => '<span>' + k + '<strong>' + v + '</strong></span>')
      .join('');
    const entries = Object.entries(types)
      .map(([k, [label, color]]) => ({ label: tr(label), color, n: p.edits.filter((v) => v === k).length }))
      .filter((x) => x.n);
    $('mutationBar').innerHTML = entries
      .map((t) => '<div style="background:' + t.color + ';flex:' + t.n + '"></div>')
      .join('');
    $('mutationLabels').innerHTML = entries
      .map(
        (t) =>
          '<span><i style="background:' +
          t.color +
          '"></i>' +
          t.label +
          ' ' +
          percent(t.n / p.edits.length) +
          '</span>',
      )
      .join('');
    $('strategyRanks').innerHTML =
      h.core.board
        .map(
          ({ strategy: p, top, reward, rule }) =>
            '<tr>' +
            [
              rule ? 'R' + rule.id : '–',
              policyName(p),
              Math.round(p.cross * 100) + '%',
              p.steps,
              top.toFixed(5),
              reward.toFixed(5),
            ]
              .map((v) => '<td>' + v + '</td>')
              .join('') +
            '</tr>',
        )
        .join('') || '<tr><td colspan="6">' + T`ยังไม่ได้สร้างรุ่นลูก` + '</td></tr>';
  }
  function chart() {
    const w = Math.max(285, $('metaChart').clientWidth),
      metric = $('metaMetric').value;
    const samples = ['outer', 'core'].map((k) =>
      run.history.map((h) => {
        const b = h[k].best;
        return metric === 'accuracy'
          ? audit(b).accuracy * 100
          : metric === 'size'
            ? b.net.count
            : metric === 'cycles'
              ? b.deployment.cost.cycles
              : b.score;
      }),
    );
    const lo = Math.min(...samples.flat()),
      hi = Math.max(...samples.flat()),
      x = (i) => 58 + ((w - 74) * i) / Math.max(1, latest()),
      y = (v) => (hi === lo ? 76 : 18 + ((hi - v) * 114) / (hi - lo));
    const num = (v) =>
      metric === 'score' ? v.toFixed(4) : metric === 'accuracy' ? v.toFixed(1) + '%' : fmt(Math.round(v));
    let svg = '<svg viewBox="0 0 ' + w + ' 156" aria-label="' + T`กราฟเปรียบเทียบสองวิธี` + '">';
    for (const v of new Set([lo, (lo + hi) / 2, hi]))
      svg +=
        '<path d="M58 ' +
        y(v) +
        'H' +
        (w - 16) +
        '" stroke="#dedfec" stroke-dasharray="4 4"/><text x="49" y="' +
        (y(v) + 4) +
        '" fill="#777b99" font-size="12" text-anchor="end">' +
        num(v) +
        '</text>';
    svg += '<path d="M' + x(cursor) + ' 4V148" stroke="#9997b4" stroke-dasharray="3 4"/>';
    for (const i of [1, 0]) {
      const a = samples[i],
        color = i ? violet : orange;
      svg +=
        '<polyline points="' +
        a.map((v, j) => x(j) + ',' + y(v)).join(' ') +
        '" stroke="' +
        color +
        '" stroke-width="' +
        (i ? 3 : 2.3) +
        '" fill="none" stroke-linejoin="round" ' +
        (i ? '' : 'stroke-dasharray="6 5"') +
        '/>';
      svg +=
        '<circle cx="' +
        x(cursor) +
        '" cy="' +
        y(a[cursor]) +
        '" r="' +
        (i ? 6 : 3) +
        '" fill="' +
        color +
        '" stroke="white" stroke-width="1"/>';
    }
    $('metaChart').innerHTML = svg + '</svg>';
  }
  // The form keeps what the user typed while better models arrive.
  let packed, shown, refresh;
  function tryModel() {
    const on = isTable() || run.config.dataset === 'pen',
      language = document.documentElement.lang.slice(0, 2);
    $('tryPanel').hidden = !on;
    $('tryPrivacy').hidden = !isTable();
    if (!on) return;
    packed = App.pack(run, chosen());
    if (shown?.run === run && shown.language === language) return refresh();
    shown = { run, language };
    refresh = App.mount($('tryModel'), () => packed, App.texts(language), App.tools);
  }
  document.head.append(Object.assign(document.createElement('style'), { textContent: App.css }));
  // Apps that were trained beforehand have their own pages in the main menu.
  function readyApps() {
    const text = App.texts(document.documentElement.lang.slice(0, 2));
    for (const name of ['draw', 'penguins']) {
      const model = SilicaReady[name];
      App.mount($(name + 'App'), () => model, text, App.tools);
      $(name + 'Tested').textContent = T`ทายถูก ${model.tested[0]} จาก ${model.tested[1]} ตัวอย่างที่ไม่ได้ใช้ฝึก`;
    }
  }
  function render() {
    const h = run.history[cursor],
      b = h.core.best,
      c = run.config,
      f = h.outer.best,
      a = audit(b),
      fa = audit(f),
      busy = timer !== null,
      done = latest() === c.rounds;
    $('metaDesc').textContent =
      (isTable() ? c.table.name + ' · ' + T`ทาย ${c.table.answer}` : tr(N.datasets[c.dataset])) +
      ' · ' +
      T`ฝึก ${c.epochs} Epoch · งบพื้นที่ ${c.budget}` +
      ' · Seed ' +
      c.seed;
    $('metaRun').innerHTML =
      icon(busy ? 'stop' : 'play') +
      (busy
        ? T`หยุดชั่วคราว`
        : !done
          ? T`ทดลองต่อ`
          : latest() === 80
            ? T`ครบ 80 รอบ`
            : T`พัฒนาต่อ ${Math.min(8, 80 - latest())} รอบ`);
    $('metaRun').disabled = done && latest() === 80;
    for (const id of [
      'metaCursor',
      'metaModel',
      'metaOwn',
      'metaSetup',
      'tryApp',
      'metaLoad',
      'metaSave',
      'metaCompiler',
      'metaRtl',
    ])
      $(id).disabled = busy;
    $('metaSummary').innerHTML = [
      ['check', T`แม่นยำชุดทดสอบ`, percent(a.accuracy), a.correct + ' / ' + a.total + ' ' + unit()],
      ['dna', T`พารามิเตอร์`, b.net.count, T`ค่า`],
      ['clock', T`รอบคำนวณจำลอง`, fmt(b.deployment.cost.cycles), T`ต่อ 256 ${unit()}`],
      ['compare', T`จำนวนที่ลองต่อวิธี`, fmt(h.attempts), T`แบบรวมซ้ำ`],
    ]
      .map(
        ([symbol, label, value, note]) =>
          '<div class="stat"><div class="row">' +
          icon(symbol) +
          label +
          '</div><strong>' +
          value +
          '</strong><small>' +
          note +
          '</small></div>',
      )
      .join('');
    $('netShape').textContent = topology(b);
    diagram(b);
    tryModel();
    drawMap();
    showCore(h);
    rules(h);
    strategy(h);
    chart();
    $('metaProgress').textContent = (busy ? T`กำลังคัดเลือก` + ' ' : '') + T`${latest()}/${c.rounds} รอบ`;
    $('metaCursor').max = latest();
    $('metaCursor').value = cursor;
    $('metaPrev').disabled = busy || cursor === 0;
    $('metaNext').disabled = busy || cursor === latest();
    $('metaRound').textContent = T`รอบ ${cursor} / ${latest()}`;
    $('metaCompare').innerHTML = [
      [T`เริ่มต้น`, run.history[0].core.best],
      [T`คงที่`, h.fixed.best],
      [T`ปรับกลยุทธ์`, h.adaptive.best],
      [T`ปรับกฎชั้นนอก`, f],
      [T`ปรับแกน`, b],
    ]
      .map(
        ([label, t]) =>
          '<tr>' +
          [
            label,
            topology(t),
            t.score.toFixed(5),
            percent(audit(t).accuracy),
            t.net.count,
            fmt(t.deployment.cost.cycles),
            fmt(t.deployment.cost.energy),
          ]
            .map((v) => '<td>' + v + '</td>')
            .join('') +
          '</tr>',
      )
      .join('');
    const advantage = a.correct - fa.correct,
      diff = b.deployment.cost.cycles - f.deployment.cost.cycles;
    const right =
        advantage === 0
          ? T`เท่ากัน`
          : advantage > 0
            ? T`มากขึ้น ${advantage} ${unit()}`
            : T`น้อยลง ${-advantage} ${unit()}`,
      cost = diff === 0 ? T`เท่ากัน` : diff > 0 ? T`เพิ่มขึ้น ${fmt(diff)} รอบ` : T`ลดลง ${fmt(-diff)} รอบ`;
    $('metaConclusion').textContent = T`เมื่อเทียบกับรุ่นปรับกฎชั้นนอก รุ่นปรับแกนทำนายถูก${right} และใช้รอบจำลอง${cost}`;
    const d = b.deployment,
      g = b.g;
    $('metaISA').textContent =
      T`อัตราเรียนรู้ ${g.arch.rate} · ${g.hardware.lanes} เลน · ${g.hardware.banks} แบงก์ · พื้นที่ ${d.cost.area}/${c.budget} · ${g.compiler.length} กฎแปล` +
      ' · ' +
      d.spec.ops.map((o) => o.name).join(' / ');
    let layer = 1;
    $('metaKernels').innerHTML = d.kernels
      .map(
        (k) =>
          '<tr><td>' +
          (layer === b.net.weights.length ? T`ผลลัพธ์` : T`ซ่อน ${layer}`) +
          (k.part ? ' · ' + T`บวกสะสม` : (layer++, '')) +
          '</td><td>' +
          k.source +
          '</td><td>' +
          k.outputs +
          '</td><td>' +
          k.program.bytes.length +
          '</td></tr>',
      )
      .join('');
    $('metaVerified').textContent = T`ผลดิบจาก VM ตรงกับโครงข่าย ${a.matches}/${a.total} ${unit()}`;
  }
  function go(i) {
    if (timer === null) {
      cursor = Math.max(0, Math.min(latest(), i));
      render();
    }
  }
  function stop() {
    clearTimeout(timer);
    timer = null;
    render();
  }
  function start() {
    cursor = latest();
    // Wait after every round. A fixed interval would leave no time for taps when rounds are slow.
    timer = setTimeout(() => {
      run.step();
      cursor = latest();
      if (cursor === run.config.rounds) stop();
      else start();
    }, 150);
    render();
  }
  $('metaRun').onclick = () => {
    if (timer !== null) return stop();
    if (latest() === run.config.rounds) run.extend(Math.min(8, 80 - latest()));
    start();
  };
  $('metaMetric').onchange = chart;
  $('metaPrev').onclick = () => go(cursor - 1);
  $('metaNext').onclick = () => go(cursor + 1);
  $('metaCursor').oninput = (e) => go(+e.target.value);
  $('metaChart').onclick = (e) =>
    go(
      Math.round(
        ((e.clientX - $('metaChart').getBoundingClientRect().left - 58) / ($('metaChart').clientWidth - 74)) *
          latest(),
      ),
    );
  const field = (k) => $('metaForm').elements.namedItem(k);
  function checkOptions() {
    const own = field('dataset').value === 'table';
    $('tableFields').hidden = !own;
    $('metaStart').disabled = own && !TableImport.table();
  }
  TableImport.onchange(checkOptions);
  function fillOptions(c) {
    for (const k of Object.keys(M.defaults)) field(k).value = c[k];
    $('metaAdvanced').open = c.dataset !== 'table';
    checkOptions();
  }
  // Digit fits are about 30 times larger, so suggest fewer epochs. Tables and
  // drawn digits stop improving early.
  const presets = {
    digits: { epochs: 16 },
    pen: { epochs: 16, rounds: 8 },
    table: { epochs: 16, rounds: 8 },
  };
  const preset = (dataset) => ({ epochs: M.defaults.epochs, rounds: M.defaults.rounds, ...presets[dataset] });
  function openOptions(c) {
    TableImport.reuse(run.config.table || null);
    fillOptions({ ...c, seed: (run.config.seed + 1) >>> 0 });
    $('metaDialog').showModal();
  }
  $('metaSetup').onclick = () => openOptions(run.config);
  $('metaOwn').onclick = () => openOptions({ ...run.config, dataset: 'table', ...preset('table') });
  $('metaDefault').onclick = () => {
    const dataset = field('dataset').value;
    fillOptions({ ...M.defaults, dataset, ...preset(dataset) });
  };
  field('dataset').onchange = (e) => {
    const { epochs, rounds } = preset(e.target.value);
    field('epochs').value = epochs;
    field('rounds').value = rounds;
    $('metaAdvanced').open = e.target.value !== 'table';
    checkOptions();
  };
  // A wrong value inside the folded settings would block the form without a message.
  $('metaForm').addEventListener('invalid', () => ($('metaAdvanced').open = true), true);
  $('metaForm').onsubmit = (e) => {
    e.preventDefault();
    const opts = Object.fromEntries(new FormData(e.target));
    for (const k of Object.keys(opts)) if (k !== 'dataset') opts[k] = Number(opts[k]);
    if (opts.dataset === 'table') opts.table = TableImport.table();
    run = M.create(opts);
    point = null;
    $('metaDialog').close();
    start();
  };
  $('metaModel').onclick = () =>
    download(
      isTable() ? App.library(packed) : A.modelJS(chosen()),
      'js',
      'text/javascript',
      name() + '-predict',
    );
  $('tryApp').onclick = () => download(App.page(packed), 'html', 'text/html', name() + '-app');
  $('metaSave').onclick = () =>
    download(JSON.stringify(A.checkpoint(run, cursor), null, 2), 'json', 'application/json', name());
  $('metaCompiler').onclick = () =>
    download(CoEvolution.exportJS(chosen().deployment.spec), 'js', 'text/javascript', name() + '-compiler');
  $('metaRtl').onclick = () =>
    download(
      verilog({ g: chosen().g.hardware, program: { ops: chosen().deployment.spec.ops } }),
      'v',
      'text/plain',
      name(),
    );
  $('metaLoad').onclick = () => $('metaFile').click();
  $('metaFile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      if (f.size > 10000000) throw Error('Size');
      const restored = A.resume(JSON.parse(await f.text()));
      clearTimeout(timer);
      timer = null;
      run = restored;
      point = null;
      go(latest());
    } catch {
      alert(T`เปิดผลไม่ได้ เลือก JSON ที่บันทึกจากแท็บโครงข่าย AI เวอร์ชันนี้`);
    } finally {
      e.target.value = '';
    }
  };
  window.addEventListener('resize', () => {
    if (!$('metaLab').hidden) chart();
  });
  window.addEventListener('hashchange', () => {
    if ($('metaLab').hidden && timer !== null) stop();
    else if (!$('metaLab').hidden) chart();
  });
  run.finish();
  go(latest());
  readyApps();
  I18N.listen(render);
  I18N.listen(readyApps);
})();
