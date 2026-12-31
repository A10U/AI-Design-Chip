(function () {
  'use strict';
  const M = MetaSearch,
    N = SilicaNet,
    A = MetaFiles;
  const percent = (v) => (v * 100).toFixed(1) + '%';
  const topology = (b) => [2, ...b.g.arch.widths, 1].join(' → ');
  const selection = { elite: 'เลือกตัวที่ดีที่สุด', uniform: 'สุ่มเท่ากัน', rank: 'ถ่วงตามอันดับ', tournament: 'แข่งขัน' };
  const policyName = (p) =>
    selection[p.selection] +
    (p.selection === 'tournament'
      ? ' ' + p.pressure + ' ตัว'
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
  function drawMap() {
    const b = chosen(),
      net = b.net;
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
      const score = M.execute(net, b.deployment, point.x, point.y) / net.scale;
      dot(point.x, point.y, 13, 'white', '#1a193a', 3);
      dot(point.x, point.y, 8, score >= 0 ? orange : violet, 'white', 1);
      $('metaPoint').textContent =
        'กลุ่ม ' + Number(score >= 0) + ' · P(1) ' + percent(1 / (1 + Math.exp(-score)));
    } else $('metaPoint').textContent = 'คลิกจุดเพื่อทำนาย';
  }
  map.onclick = (e) => {
    const box = map.getBoundingClientRect();
    point = {
      x: (4 * (e.clientX - box.left)) / box.width - 2,
      y: 1.8 - (3.6 * (e.clientY - box.top)) / box.height,
    };
    drawMap();
  };
  $('metaSplit').onchange = drawMap;
  function diagram(b) {
    const sizes = [2, ...b.g.arch.widths, 1],
      net = b.net;
    const at = (l, i) => [
      70 + (460 * l) / (sizes.length - 1),
      148 + (i - (sizes[l] - 1) / 2) * Math.min(76, 211 / Math.max(1, sizes[l] - 1)),
    ];
    let svg =
      '<svg viewBox="0 0 600 326" role="img" aria-label="โครงข่าย ' +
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
      const radius = n > 6 ? 9 : n > 4 ? 13 : 18;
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
        if (l === 0 || l === sizes.length - 1)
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
        (l === 0 ? 'อินพุต' : l === sizes.length - 1 ? 'ผลลัพธ์' : 'ReLU × ' + n) +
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
      ? v.map((k) => words[k]).join(' · ')
      : ['mix', 'splice'].includes(field)
        ? Math.round(100 * v) + '%'
        : v;
  function showCore(h) {
    const c = h.core.criteria,
      C = SilicaCore,
      selected = c?.trials[0].program || C.base;
    const tag = (p) => 'K' + p.id;
    $('coreWinner').textContent = 'รอบ ' + h.round + ' · ' + tag(selected);
    $('coreDetails').hidden = !c;
    $('coreNote').textContent = c
      ? 'เลือกดูสูตรที่แข่งกันในรอบนี้ · ' +
        tag(selected) +
        ' ชนะด้วยคะแนนชุด B ' +
        c.trials[0].judge.toFixed(5) +
        ' (ยิ่งต่ำยิ่งดี)'
      : 'เริ่มจากสูตร K1 และโมเดลตั้งต้น 8 แบบ';
    const tabs = $('coreTabs');
    tabs.replaceChildren();
    const options = c ? [...c.trials.map((t) => t.program), C.base] : [C.base];
    function show(i) {
      const p = options[i];
      Array.from(tabs.children).forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
      $('coreInfo').innerHTML = [
        ['เกณฑ์เลือกโมเดล · ' + tag(p), C.expression(p.quality) + ' + 0.04 × ' + C.expression(p.cost)],
        ['วิธีปรับน้ำหนักระหว่างฝึก', C.expression(p.update)],
        ['รางวัลสำหรับกฎชั้นนอก', C.expression(p.credit)],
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
        ? 'สืบจาก K' + p.parent + (p.donor ? ' และรับส่วนหนึ่งจาก K' + p.donor.id : '')
        : 'สูตรตั้งต้น';
      $('coreVerdict').textContent =
        tag(p) +
        ' ' +
        lineage +
        ' เลือก M' +
        (nominee + 1) +
        ' ด้วยคะแนนชุด A ' +
        ownScore.toFixed(6) +
        (p === C.base
          ? ''
          : nominee === c.reference
            ? ' เหมือนสูตรตั้งต้น'
            : ' ต่างจากสูตรตั้งต้นที่เลือก M' + (c.reference + 1)) +
        ' · โมเดลที่แสดงฝึกด้วย ' +
        C.expression(h.core.best.g.arch.update || 'adam');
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
        '5 อันดับแรกตามสูตร ' + tag(p) + ' · เปรียบเทียบอันดับภายในแต่ละสูตร เพราะคะแนนต่างสูตรใช้สเกลต่างกัน';
    }
    options.forEach((p, i) => {
      const b = document.createElement('button');
      b.textContent = c && i < c.trials.length ? tag(p) + (i === 0 ? ' · ชนะ' : '') : 'สูตรตั้งต้น';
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
    $('ruleWinner').textContent = winner ? 'รอบ ' + h.round + ' · R' + winner.id : 'รอบ ' + h.round;
    $('ruleDetails').hidden = !winner;
    $('ruleLine').replaceChildren();
    $('ruleInfo').replaceChildren();
    if (!winner) {
      $('ruleNote').textContent = h.round
        ? 'ทุกวิธีทดลองด้วยกลยุทธ์เดียวกันก่อน กฎทั้ง 4 จะเริ่มสร้างผลงานในรอบที่ 2'
        : 'เริ่มจากโครงข่าย 8 แบบ รอผลรุ่นลูกชุดแรกเพื่อนำไปสร้างกลยุทธ์';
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
      'เลือกกฎในสายตระกูลหลักเพื่อดูวิธีสร้างรุ่นลูก · R' +
      winner.id +
      ' ชนะรอบนี้และเก็บกฎเดิมไว้ ' +
      winner.code.keep +
      ' จาก 4 กฎ';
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
          words[k] + ' ' + Math.round((c.reward.filter((v) => v === k).length / c.reward.length) * 100) + '%',
      )
      .join(' · ');
    $('ruleInfo').innerHTML = [
      [
        'R' + rule.id + ' · สูตรรางวัลภายใน',
        weights,
        'สุ่มจาก ' + c.parents + ' กลยุทธ์แรก · ผสม ' + showField('mix', c.mix) + ' · แก้ ' + c.strength + ' ครั้ง',
      ],
      [
        'การคัดกฎเมื่อชนะ',
        'เก็บ ' + c.keep + ' กฎ · เลือกพ่อแม่จาก ' + c.breeders + ' อันดับแรก',
        'เริ่มใช้ในรอบ ' + (rule.born + 1),
      ],
      [
        'การแก้สำเนาตัวเอง',
        'แก้ ' + c.depth + ' ครั้ง · ผสมกฎ ' + showField('splice', c.splice),
        'โอกาสแก้รายการสุ่มเอง ' +
          percent(c.rewrite.filter((k) => k === 'rewrite').length / c.rewrite.length) +
          ' ต่อครั้ง',
      ],
    ]
      .map(([k, v, s]) => '<div>' + k + '<strong>' + v + '</strong>' + s + '</div>')
      .join('');
    $('ruleBefore').textContent = parent ? 'R' + parent.id : 'ที่มา';
    $('ruleAfter').textContent = 'R' + rule.id;
    $('ruleDiff').innerHTML =
      rule.changed
        .map(
          (k) =>
            '<tr><td>' +
            words[k] +
            '</td><td>' +
            showField(k, parent.code[k]) +
            '</td><td>' +
            showField(k, c[k]) +
            '</td></tr>',
        )
        .join('') ||
      '<tr><td colspan="3">' + (parent ? 'ไม่มีส่วนที่ต่างจากต้นทางหลังแก้ไข' : 'กฎตั้งต้น') + '</td></tr>';
    $('ruleOps').textContent =
      (rule.parent
        ? 'R' +
          rule.parent +
          ' สร้าง R' +
          rule.id +
          ' โดยสุ่มแก้ ' +
          rule.ops.length +
          ' ครั้งตามลำดับนี้ ' +
          rule.ops.map((k) => words[k]).join(' → ') +
          ' · '
        : '') +
      (rule.donor ? 'รับ' + words[rule.donor.field] + 'จาก R' + rule.donor.id + ' · ' : '') +
      'R' +
      rule.id +
      ' สุ่มแก้กฎจาก ' +
      c.rewrite.length +
      ' ช่อง ได้แก่ ' +
      showField('rewrite', c.rewrite) +
      ' โดยช่องที่ซ้ำจะเพิ่มโอกาสถูกเลือก';
  }
  function strategy(h) {
    const p = h.core.strategy;
    $('metaWinner').textContent = h.round ? 'รอบ ' + h.round : 'เริ่มต้น';
    $('metaPolicy').innerHTML = [
      ['คัดพ่อแม่', policyName(p)],
      ['โอกาสผสม', Math.round(p.cross * 100) + '%'],
      ['แก้ต่อตัว', p.steps + ' ครั้ง'],
      ['ตัวเลือกการกลายพันธุ์', p.edits.length + ' ช่อง'],
    ]
      .map(([k, v]) => '<span>' + k + '<strong>' + v + '</strong></span>')
      .join('');
    const entries = Object.entries(types)
      .map(([k, [label, color]]) => ({ label, color, n: p.edits.filter((v) => v === k).length }))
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
        .join('') || '<tr><td colspan="6">ยังไม่ได้สร้างรุ่นลูก</td></tr>';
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
    let svg = '<svg viewBox="0 0 ' + w + ' 156" aria-label="กราฟเปรียบเทียบสองวิธี">';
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
      N.datasets[c.dataset] + ' · ฝึก ' + c.epochs + ' Epoch · งบพื้นที่ ' + c.budget + ' · Seed ' + c.seed;
    $('metaRun').innerHTML =
      icon(busy ? 'stop' : 'play') +
      (busy
        ? 'หยุดชั่วคราว'
        : !done
          ? 'ทดลองต่อ'
          : latest() === 80
            ? 'ครบ 80 รอบ'
            : 'พัฒนาต่อ ' + Math.min(8, 80 - latest()) + ' รอบ');
    $('metaRun').disabled = done && latest() === 80;
    for (const id of [
      'metaCursor',
      'metaModel',
      'metaSetup',
      'metaLoad',
      'metaSave',
      'metaCompiler',
      'metaRtl',
    ])
      $(id).disabled = busy;
    $('metaSummary').innerHTML = [
      ['check', 'แม่นยำชุดทดสอบ', percent(a.accuracy), a.correct + ' / ' + a.total + ' จุด'],
      ['dna', 'พารามิเตอร์', b.net.count, 'ค่า'],
      ['clock', 'รอบคำนวณจำลอง', fmt(b.deployment.cost.cycles), 'ต่อ 256 จุด'],
      ['compare', 'จำนวนที่ลองต่อวิธี', fmt(h.attempts), 'แบบรวมซ้ำ'],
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
    drawMap();
    showCore(h);
    rules(h);
    strategy(h);
    chart();
    $('metaProgress').textContent = (busy ? 'กำลังคัดเลือก' : '') + ' ' + latest() + '/' + c.rounds + ' รอบ';
    $('metaCursor').max = latest();
    $('metaCursor').value = cursor;
    $('metaPrev').disabled = busy || cursor === 0;
    $('metaNext').disabled = busy || cursor === latest();
    $('metaRound').textContent = 'รอบ ' + cursor + ' / ' + latest();
    $('metaCompare').innerHTML = [
      ['เริ่มต้น', run.history[0].core.best],
      ['คงที่', h.fixed.best],
      ['ปรับกลยุทธ์', h.adaptive.best],
      ['ปรับกฎชั้นนอก', f],
      ['ปรับแกน', b],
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
    $('metaConclusion').textContent =
      'เมื่อเทียบกับรุ่นปรับกฎชั้นนอก รุ่นปรับแกนทำนายถูก' +
      (advantage === 0 ? 'เท่ากัน' : (advantage > 0 ? 'มากขึ้น ' : 'น้อยลง ') + Math.abs(advantage) + ' จุด') +
      ' และใช้รอบจำลอง' +
      (diff === 0 ? 'เท่ากัน' : (diff > 0 ? 'เพิ่มขึ้น ' : 'ลดลง ') + fmt(Math.abs(diff)) + ' รอบ');
    const d = b.deployment,
      g = b.g;
    $('metaISA').textContent =
      'อัตราเรียนรู้ ' +
      g.arch.rate +
      ' · ' +
      g.hardware.lanes +
      ' เลน · ' +
      g.hardware.banks +
      ' แบงก์ · พื้นที่ ' +
      d.cost.area +
      '/' +
      c.budget +
      ' · ' +
      g.compiler.length +
      ' กฎแปล · ' +
      d.spec.ops.map((o) => o.name).join(' / ');
    $('metaKernels').innerHTML = d.kernels
      .map(
        (k, i) =>
          '<tr><td>' +
          (i === d.kernels.length - 1 ? 'ผลลัพธ์' : 'ซ่อน ' + (i + 1)) +
          '</td><td>' +
          k.source +
          '</td><td>' +
          k.outputs +
          '</td><td>' +
          k.program.bytes.length +
          '</td></tr>',
      )
      .join('');
    $('metaVerified').textContent = 'ผลดิบจาก VM ตรงกับโครงข่าย ' + a.matches + '/' + a.total + ' จุด';
  }
  function go(i) {
    if (timer === null) {
      cursor = Math.max(0, Math.min(latest(), i));
      render();
    }
  }
  function stop() {
    clearInterval(timer);
    timer = null;
    render();
  }
  function start() {
    cursor = latest();
    timer = setInterval(() => {
      run.step();
      cursor = latest();
      if (cursor === run.config.rounds) stop();
      else render();
    }, 150);
    render();
  }
  $('metaRun').onclick = () => {
    if (timer !== null) return stop();
    if (latest() === run.config.rounds) run.extend(Math.min(8, 80 - latest()));
    start();
  };
  $('metaMode').onclick = () => (location.hash = 'network');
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
  function fillOptions(c) {
    for (const k of Object.keys(M.defaults)) $('metaForm').elements.namedItem(k).value = c[k];
  }
  $('metaSetup').onclick = () => {
    fillOptions({ ...run.config, seed: (run.config.seed + 1) >>> 0 });
    $('metaDialog').showModal();
  };
  $('metaDefault').onclick = () => fillOptions(M.defaults);
  $('metaForm').onsubmit = (e) => {
    e.preventDefault();
    const opts = Object.fromEntries(new FormData(e.target));
    for (const k of Object.keys(opts)) if (k !== 'dataset') opts[k] = Number(opts[k]);
    run = M.create(opts);
    point = null;
    $('metaDialog').close();
    start();
  };
  $('metaModel').onclick = () => download(A.modelJS(chosen()), 'js', 'text/javascript', name() + '-predict');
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
      clearInterval(timer);
      timer = null;
      run = restored;
      point = null;
      go(latest());
    } catch {
      alert('เปิดผลไม่ได้ เลือก JSON ที่บันทึกจากแท็บโครงข่าย AI เวอร์ชันนี้');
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
})();
