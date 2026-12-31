'use strict';
const $ = (id) => document.getElementById(id);
const paths = {
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4.6 2.55Q12 12.5 12 14m0 3h.01',
  sliders: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  play: 'M6 4 20 12 6 20Z',
  stop: 'M7 5v14M17 5v14',
  chip: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M2 9h3m-3 6h3M9 19v3m6-3v3m4-13h3m-3 6h3',
  code: 'm7 6-6 6 6 6M17 6l6 6-6 6M14 3l-4 18',
  edit: 'M4 16 16 4l4 4L8 20l-5 1zM14 6l4 4',
  chart: 'M3 3v18h18M6 15l5-6 4 3 6-7',
  compare: 'M5 3h4v18H5zM15 9h4v12h-4z',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M7 12l3 3 7-7',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
  energy: 'm14 2-11 12h8l-1 8 11-12h-8z',
  area: 'M4 9V4h5M15 4h5v5M4 15v5h5m6 0h5v-5M8 8h8v8H8Z',
  dna: 'M5 2c0 10 14 10 14 20M19 2c0 10-14 10-14 20M6 5h12M9 9h6M9 15h6M6 19h12',
};
const icon = (id) =>
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="' +
  (id === 'play' ? 'currentColor' : 'none') +
  '" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
  paths[id] +
  '"/></svg>';
document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
const fmt = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const lines = (b) => b.source.split('\n').length;
const goals = { balanced: 'สมดุล', speed: 'ความเร็ว', energy: 'ประหยัดพลังงาน' };
let sim,
  control,
  matched,
  index = 0,
  timer = null,
  tab = 'source',
  drawing = '',
  audit;
const selected = () => sim.history[index].best;
const current = () => Evo.tasks[sim.config.task];
const last = () => sim.history.length - 1;
function renderCode() {
  const b = selected(),
    p = b.program;
  for (const btn of $('tabs').children) {
    btn.classList.toggle('active', btn.dataset.tab === tab);
    btn.setAttribute('aria-pressed', btn.dataset.tab === tab);
  }
  let code = tab === 'source' ? b.source : Evo.sourceOf(p.code);
  if (tab === 'bytes') {
    let j = 0;
    code = p.code
      .map((c) => {
        const k = j;
        j += 2 + c.args.length;
        return (
          p.bytes
            .slice(k, j)
            .map((x) => x.toString(16).padStart(2, '0'))
            .join(' ') +
          '   · ' +
          c.name
        );
      })
      .join('\n');
  }
  $('codebox').innerHTML = code
    .split('\n')
    .map(
      (s, i) =>
        '<div><i>' +
        (i + 1) +
        '</i>' +
        s.replace(/([a-z_]\w*)(?=\()/g, '<b>$1</b>').replace(/^([yr]\d*) /, '<em>$1</em> ') +
        '</div>',
    )
    .join('');
  $('rules').innerHTML =
    b.rules
      .slice(4)
      .map(
        (r) =>
          '<div class="rule"><code>' +
          r.name +
          '</code><code>' +
          r.expr +
          '</code>' +
          (r.kind === 'hardware'
            ? '<small class="hw">' + T`วงจร` + '</small>'
            : '<small>' + T`แมโคร` + '</small>') +
          '</div>',
      )
      .join('') || '<p class="subtitle">' + T`ยังใช้เฉพาะ mul, add, sub และ relu` + '</p>';
}
function graph() {
  const metric = $('metric').value;
  const data = sim.history.map((h) => (metric === 'size' ? lines(h.best) : h.best.cost[metric]));
  const max = Math.max(...data),
    w = Math.max(235, $('graph').clientWidth),
    x = (i) => 52 + ((w - 65) * i) / sim.config.generations;
  const y = (v) => 122 - (v / max) * 110;
  const pts = data.map((v, i) => [x(i), y(v)]).join(' ');
  const grid = [max, Math.round(max / 2), 0]
    .map(
      (v) =>
        '<path d="M52 ' +
        y(v) +
        'H' +
        (w - 12) +
        '" stroke="#e5e6f1" stroke-dasharray="4 4"/><text x="44" y="' +
        (y(v) + 4) +
        '" text-anchor="end" fill="#727995" font-size="12">' +
        fmt(v) +
        '</text>',
    )
    .join('');
  const cx = x(index),
    cy = y(data[index]);
  $('graph').innerHTML =
    '<svg role="img" aria-label="' +
    T`ค่าที่รุ่น ${index} เท่ากับ ${fmt(data[index])}` +
    '" viewBox="0 0 ' +
    w +
    ' 142"><defs><linearGradient id="wash" x2="0" y2="1"><stop stop-color="#8963ff" stop-opacity=".23"/><stop offset="1" stop-color="#8863ff" stop-opacity=".025"/></linearGradient></defs>' +
    grid +
    '<polygon points="52,122 ' +
    pts +
    ' ' +
    x(last()) +
    ',122" fill="url(#wash)"/><polyline points="' +
    pts +
    '" stroke="#7651e7" stroke-linejoin="round" stroke-width="2.8" fill="none"/><path d="M' +
    cx +
    ' 8V124" stroke="#9a8bda" stroke-dasharray="4 4"/><circle cx="' +
    cx +
    '" cy="' +
    cy +
    '" r="5.5" fill="#6942df" stroke="white" stroke-width="2"/>' +
    '<text x="' +
    (cx + (cx > w * 0.7 ? -10 : 10)) +
    '" y="' +
    (cy > 40 ? cy - 10 : cy + 20) +
    '" fill="#6646d6" font-size="13" font-weight="600" text-anchor="' +
    (cx > w * 0.7 ? 'end' : 'start') +
    '">' +
    fmt(data[index]) +
    '</text></svg>';
}
function render() {
  const h = sim.history[index],
    b = h.best,
    { cost: c, g } = b,
    base = sim.history[0].best,
    config = sim.config;
  const running = timer !== null,
    done = last() === config.generations;
  $('run').title = T`เมื่อจบรอบแล้ว รอบใหม่จะเพิ่ม Seed ทีละ 1`;
  $('run').innerHTML =
    icon(running ? 'stop' : 'play') + (running ? T`หยุดชั่วคราว` : done ? T`เริ่มรอบใหม่` : T`ทดลองต่อ`);
  $('settings').disabled = $('edit').disabled = $('save').disabled = $('rtl').disabled = running;
  $('subtitle').innerHTML =
    '<b>' +
    current().title +
    '</b><span>·</span>' +
    T`เป้าหมาย ${tr(goals[config.goal])}` +
    '<span>·</span>' +
    T`งบ ${config.budget} หน่วย` +
    '<span>·</span>Seed ' +
    config.seed;
  $('summary').innerHTML = [
    ['dna', T`แบบที่สำรวจ`, fmt(h.tried), T`แบบ`, false],
    ['clock', T`รอบคำนวณ`, fmt(c.cycles), T`จาก ${fmt(base.cost.cycles)}`, false],
    [
      'energy',
      T`พลังงานจำลอง`,
      fmt(c.energy),
      (c.energy <= base.cost.energy ? '↓ ' : '↑ ') +
        Math.abs(100 * (1 - c.energy / base.cost.energy)).toFixed(1) +
        '%',
      c.energy <= base.cost.energy,
    ],
    ['area', T`พื้นที่ชิป`, fmt(c.area), T`/ ${config.budget} หน่วย`, false],
  ]
    .map(
      ([id, label, value, note, good]) =>
        '<div class="stat"><div class="row">' +
        icon(id) +
        label +
        '</div><strong>' +
        value +
        '</strong><small class="' +
        (good ? 'good' : '') +
        '">' +
        note +
        '</small></div>',
    )
    .join('');
  $('generation').textContent = 'GEN ' + String(index).padStart(3, '0');
  const drawKey = [g.lanes, g.banks, g.rules.filter((x) => x.hw).length].join('/');
  if (drawKey !== drawing) {
    $('board').innerHTML = chipSVG(g);
    drawing = drawKey;
  }
  $('facts').innerHTML = [
    [g.lanes, T`เลนคำนวณ`],
    [g.banks, T`แบงก์ SRAM`],
    [g.regs, T`รีจิสเตอร์/เลน`],
    [g.overlap ? T`เปิด` : T`ปิด`, T`ซ้อนงาน`],
  ]
    .map(([v, n]) => '<div class="fact"><b>' + v + '</b><span>' + n + '</span></div>')
    .join('');
  renderCode();
  audit = Evo.audit(config, b);
  const pass = audit.passed === audit.total;
  $('verified').classList.toggle('bad', !pass);
  $('verified').innerHTML =
    icon(pass ? 'check' : 'close') +
    T`ผ่านการทดสอบ ${audit.passed}/${audit.total} ชุด` +
    '<span>' +
    T`${lines(b)} บรรทัด → ${b.program.code.length} คำสั่ง` +
    '</span>';
  $('progress').textContent =
    (running ? T`กำลังคัดเลือก` : done ? T`เสร็จแล้ว` : T`พักอยู่`) + ' · ' + T`${last()}/${config.generations} รุ่น`;
  $('cursor').max = config.generations;
  $('cursor').value = index;
  $('cursor').disabled = running;
  $('prev').disabled = running || !index;
  $('next').disabled = running || index === last();
  $('genlabel').textContent = T`รุ่น ${index} / ${config.generations}`;
  graph();
  $('compare').innerHTML = [
    [T`ชิปตั้งต้น`, base],
    [T`ชิปคำสั่งพื้นฐานที่เร็วที่สุด`, control],
    [T`ชิปคำสั่งพื้นฐานตามเป้าหมายเดียวกัน`, matched],
    [T`ชิปที่เลือก · รุ่น ${index}`, b],
  ]
    .map(
      ([name, t]) =>
        '<tr>' +
        [name, fmt(t.cost.area), fmt(t.cost.cycles), fmt(t.cost.energy), lines(t), t.program.code.length]
          .map((v) => '<td>' + v + '</td>')
          .join('') +
        '</tr>',
    )
    .join('');
  const diff = (a, d) => {
    const p = Math.abs((1 - a / d) * 100).toFixed(1);
    return a === d ? T`เท่ากัน` : a < d ? T`น้อยลง ${p}%` : T`มากขึ้น ${p}%`;
  };
  $('verdict').textContent =
    T`เทียบกับชิปคำสั่งพื้นฐานที่ใช้เป้าหมายเดียวกันจากการจัดทรัพยากร 250 แบบ ชิปที่เลือกใช้รอบคำนวณ${diff(c.cycles, matched.cost.cycles)} และใช้พลังงานจำลอง${diff(c.energy, matched.cost.energy)}`;
}
function pause() {
  clearInterval(timer);
  timer = null;
  render();
}
function start() {
  index = last();
  timer = setInterval(
    () => {
      sim.step();
      index = last();
      if (index === sim.config.generations) pause();
      else render();
    },
    Math.max(40, Math.min(180, 4000 / sim.config.generations)),
  );
  render();
}
function init(opts, animate) {
  sim = Evo.experiment(opts);
  control = Evo.fixedControl(sim.config);
  matched = Evo.fixedControl(sim.config, true);
  if (animate) start();
  else {
    sim.finish();
    index = last();
    render();
  }
}
$('run').onclick = () => {
  if (timer !== null) return pause();
  if (last() < sim.config.generations) return start();
  init({ ...sim.config, seed: (sim.config.seed + 1) >>> 0 }, true);
};
$('metric').onchange = graph;
function go(i) {
  if (timer === null) {
    index = Math.max(0, Math.min(last(), i));
    render();
  }
}
$('prev').onclick = () => go(index - 1);
$('next').onclick = () => go(index + 1);
$('cursor').oninput = (e) => go(+e.target.value);
$('graph').onclick = (e) =>
  go(
    Math.round(
      ((e.clientX - $('graph').getBoundingClientRect().left - 52) / ($('graph').clientWidth - 65)) *
        sim.config.generations,
    ),
  );
window.addEventListener('resize', graph);
$('tabs').onclick = (e) => {
  if (e.target.dataset.tab) {
    tab = e.target.dataset.tab;
    renderCode();
  }
};
$('task').innerHTML = Object.entries(Evo.tasks)
  .map(([key, t]) => '<option value="' + key + '">' + t.title + '</option>')
  .join('');
$('task').onchange = () => ($('formula').textContent = Evo.tasks[$('task').value].formula);
function fill(values) {
  for (const [k, v] of Object.entries(values)) $('form').elements.namedItem(k).value = v;
  $('task').onchange();
}
$('settings').onclick = () => {
  fill(sim.config);
  $('config').showModal();
};
$('reset').onclick = () => fill(Evo.defaults);
$('form').onsubmit = (e) => {
  e.preventDefault();
  const values = Object.fromEntries(new FormData($('form')));
  for (const k of ['budget', 'seed', 'generations', 'population']) values[k] = Number(values[k]);
  $('config').close();
  init(values, true);
};
$('help').onclick = () => {
  if (timer !== null) pause();
  $('manual').showModal();
};
document.querySelectorAll('[data-close]').forEach((el) => (el.onclick = () => el.closest('dialog').close()));
$('restore').onclick = () => {
  $('draft').value = selected().source;
  $('feedback').textContent = '';
};
$('edit').onclick = () => {
  $('editinfo').textContent =
    current().formula +
    ' · ' +
    T`ตัวแปร ${current().inputs.join(', ')} · คำสั่ง ${selected()
      .rules.map((r) => r.name + '/' + r.arity)
      .join(', ')} (ชื่อ/จำนวนค่า)`;
  $('restore').click();
  $('editor').showModal();
};
$('draft').oninput = () => ($('feedback').textContent = '');
$('check').onclick = () => {
  const el = $('feedback');
  try {
    const b = Evo.build(current(), selected().g, $('draft').value),
      t = Evo.audit(sim.config, b);
    const { input, actual, expected } = t.example;
    el.className = t.passed === t.total ? 'good' : 'bad';
    el.textContent =
      T`ผ่าน ${t.passed}/${t.total} ชุด · ${b.program.code.length} คำสั่ง · ${fmt(b.cost.cycles)} รอบจำลอง` +
      '\n' +
      (actual === expected ? T`ตัวอย่าง` : T`ตัวอย่างที่ผิด`) +
      '  ' +
      Object.entries(input)
        .map(([k, v]) => k + '=' + v)
        .join(' ') +
      '\n' +
      T`ผลที่ได้ ${actual} · คำตอบอ้างอิง ${expected}`;
  } catch (e) {
    el.className = 'bad';
    el.textContent = e.message;
  }
};
$('save').onclick = () => {
  const payload = {
    version: 1,
    model: 'abstract units, not physical hardware',
    batch: Evo.batch,
    config: sim.config,
    formula: current().formula,
    inputs: current().inputs,
    selected: sim.history[index],
    audit,
    control,
    matched,
    history: sim.history.map((h) => ({
      gen: h.gen,
      tried: h.tried,
      rejected: h.rejected,
      score: h.best.score,
      design: h.best.g,
      cost: h.best.cost,
      source: h.best.source,
    })),
  };
  download(JSON.stringify(payload, null, 2), 'json', 'application/json');
};
function download(content, ext, type, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download =
    (filename || 'silica-' + sim.config.task + '-' + sim.config.seed + '-gen' + index) + '.' + ext;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 3000);
}
$('rtl').onclick = () => download(verilog(selected()), 'v', 'text/plain');
init(Evo.defaults, false);
I18N.listen(() => {
  $('board').innerHTML = chipSVG(selected().g);
  render();
});
