(function () {
  'use strict';
  const joint = CoEvolution;
  const validation = new WeakMap();
  function heldOut(b) {
    if (!validation.has(b)) validation.set(b, measureTransfer(experiment, b));
    return validation.get(b);
  }
  let experiment = joint.create(),
    cursor = 0,
    tick = null;
  const latest = () => experiment.history.length - 1;
  const chosen = () => experiment.history[cursor].best;
  const task = () => $('coTask').value;
  const file = () => 'Silica-' + experiment.config.goal + '-S' + experiment.config.seed + '-G' + cursor;
  const formatChange = (a, b) =>
    a === b ? 'เท่าเดิม' : (a < b ? 'ลดลง ' : 'เพิ่มขึ้น ') + Math.abs((a / b - 1) * 100).toFixed(1) + '%';
  const pct = (n, m) =>
    n === m ? 'เท่าเดิม' : (n < m ? '↓ ' : '↑ ') + Math.abs((1 - n / m) * 100).toFixed(1) + '%';
  const names = {
    baseline: 'รุ่น 0 · คำสั่งพื้นฐาน',
    originalCompiler: 'คอมไพเลอร์ NumLang เดิมบนชิปที่เลือก',
    noLanguage: 'ปิดส่วนขยายภาษา',
    noCompiler: 'ปิดกฎแปลที่ค้นพบ',
    noHardware: 'เปลี่ยนกลับไปใช้ชิปรุ่น 0',
    complete: 'ใช้งานร่วมกันทั้งสามส่วน',
  };
  const chars = (n) => String.fromCharCode(97 + n);
  function formula(p, bind) {
    let i = 0;
    function show(t) {
      if (t === null) return chars(bind ? bind[i++] : i++);
      const [a, b] = t.slice(1).map(show);
      return t[0] === 'relu'
        ? 'relu(' + a + ')'
        : '(' + a + { add: ' + ', mul: ' × ', sub: ' − ' }[t[0]] + b + ')';
    }
    return show(p);
  }
  function example(r) {
    const a = Array.from({ length: r.arity }, (_, i) => chars(i));
    return r.style === 'call'
      ? r.name + '(' + a.join(',') + ')'
      : r.style === 'post'
        ? '{' + a.join(' ') + '}' + r.name
        : r.name + '[' + a.join(' ') + ']';
  }
  function explain(p) {
    if (p.action === 'reuse') return 'ใช้ผลลัพธ์เดิมเมื่อนิพจน์ซ้ำ';
    if (p.action === 'schedule') return p.order === 'right' ? 'คำนวณฝั่งขวาก่อน' : 'คำนวณนิพจน์ที่ยาวกว่าก่อน';
    return (
      formula(p.from) +
      ' → ' +
      (p.action === 'lower' ? p.to + '(' + p.bind.map(chars).join(',') + ')' : formula(p.to, p.bind))
    );
  }
  function trend() {
    const metric = $('coMetric').value,
      values = experiment.history.map((h) => h.best.metrics[metric]);
    const low = Math.min(...values),
      high = Math.max(...values),
      w = Math.max(300, $('coGraph').clientWidth);
    const y = (v) => (high === low ? 64 : 19 + ((high - v) / (high - low)) * 84),
      x = (i) => 55 + ((w - 75) * i) / experiment.config.generations;
    const line = values.map((v, i) => [x(i), y(v)]).join(' ');
    const grid = [...new Set([high, Math.round((high + low) / 2), low])]
      .map(
        (v) =>
          '<path d="M55 ' +
          y(v) +
          'H' +
          (w - 15) +
          '" stroke="#e5e6f1" stroke-dasharray="4 4"/><text x="46" y="' +
          (y(v) + 4) +
          '" text-anchor="end" fill="#767c91" font-size="12">' +
          fmt(v) +
          '</text>',
      )
      .join('');
    const cx = x(cursor),
      cy = y(values[cursor]);
    $('coGraph').innerHTML =
      '<svg viewBox="0 0 ' +
      w +
      ' 126" aria-label="รุ่น ' +
      cursor +
      ' ค่า ' +
      fmt(values[cursor]) +
      '"><defs><linearGradient id="coShade" x2="0" y2="1"><stop stop-color="#7754ed" stop-opacity=".17"/><stop offset="1" stop-color="#7754ed" stop-opacity=".015"/></linearGradient></defs>' +
      grid +
      '<polygon fill="url(#coShade)" points="55,119 ' +
      line +
      ' ' +
      x(latest()) +
      ',119"/><polyline points="' +
      line +
      '" stroke="#7252ea" fill="none" stroke-width="2.8" stroke-linejoin="round"/><path d="M' +
      cx +
      ' 8V119" stroke="#8778dc" stroke-dasharray="4 3"/><circle cx="' +
      cx +
      '" cy="' +
      cy +
      '" r="6" stroke="white" stroke-width="2" fill="#6640e0"/><text font-size="13" font-weight="600" fill="#6241d3" x="' +
      (cx > w * 0.7 ? cx - 10 : cx + 10) +
      '" text-anchor="' +
      (cx > w * 0.7 ? 'end' : 'start') +
      '" y="' +
      (cy > 40 ? cy - 12 : cy + 20) +
      '">' +
      fmt(values[cursor]) +
      '</text></svg>';
  }
  function cards() {
    const b = chosen(),
      s = b.spec,
      item = b.workloads[task()],
      p = item.program;
    $('coSource').textContent = item.source;
    $('coLength').textContent = item.source.length + ' อักขระ';
    $('coForms').innerHTML =
      s.grammar
        .map((r) => '<div><code>' + example(r) + '</code><small>' + formula(r.pat) + '</small></div>')
        .join('') || 'ใช้ mul, add, sub และ relu';
    $('coPasses').innerHTML =
      s.passes.map((p, i) => '<div><b>' + (i + 1) + '</b><span>' + explain(p) + '</span></div>').join('') ||
      '<div>แปลตามลำดับเดิม</div>';
    $('coCount').textContent = s.passes.length + ' กฎ';
    $('coAssembly').textContent = Evo.sourceOf(p.code);
    $('coBytes').textContent = p.code.length + ' คำสั่ง · ' + p.bytes.length + ' ไบต์';
    $('coArea').textContent = b.metrics.area + ' / ' + experiment.config.budget;
    const h = b.g.hardware;
    $('coBoard').innerHTML = chipSVG(h)
      .replace(/id="(g\w+|dots|shadow)"/g, 'id="joint-$1"')
      .replace(/url\(#/g, 'url(#joint-');
    $('coSilicon').innerHTML =
      '<div>' +
      h.lanes +
      ' เลน · ' +
      h.banks +
      ' แบงก์ · ' +
      h.regs +
      ' รีจิสเตอร์ต่อเลน</div>' +
      s.ops
        .slice(4)
        .map((r) => '<code>' + r.name + ' = ' + r.expr + '</code>')
        .join('');
    $('coOverlap').textContent = h.overlap ? 'เปิดซ้อนงาน' : 'ปิดซ้อนงาน';
  }
  function render() {
    const current = experiment.history[cursor],
      b = chosen(),
      base = experiment.base,
      conf = experiment.config;
    const running = tick !== null,
      done = latest() === conf.generations;
    $('coDesc').textContent =
      '3 โจทย์ร่วมกัน  ·  ' +
      (conf.goal === 'general' ? 'เผื่องานใหม่ +12 สูตร' : goals[conf.goal]) +
      '  ·  งบพื้นที่ ' +
      conf.budget +
      '  ·  Seed ' +
      conf.seed;
    $('coRun').innerHTML =
      icon(running ? 'stop' : 'play') +
      (running
        ? 'หยุดชั่วคราว'
        : done
          ? latest() === 500
            ? 'ครบ 500 รุ่น'
            : 'พัฒนาต่อ ' + Math.min(20, 500 - latest()) + ' รุ่น'
          : 'ทดลองต่อ');
    $('coRun').disabled = done && latest() === 500;
    for (const id of ['coSave', 'coSettings', 'coLoad', 'coJS', 'coRTL', 'coEdit', 'coCursor'])
      $(id).disabled = running;
    $('coStatus').textContent =
      (running ? 'กำลังคัดเลือก' : done ? 'เสร็จแล้ว' : 'หยุดชั่วคราว') +
      ' · ' +
      latest() +
      '/' +
      conf.generations +
      ' รุ่น';
    $('coStats').innerHTML = [
      ['dna', 'แบบที่สำรวจ', null],
      ['clock', 'รอบคำนวณ', 'cycles'],
      ['energy', 'พลังงานจำลอง', 'energy'],
      ['code', 'ไบต์โค้ด (ไบต์)', 'bytes'],
    ]
      .map(([symbol, label, k]) => {
        const v = k ? b.metrics[k] : current.tried,
          init = k ? base.metrics[k] : null;
        return (
          '<div class="stat"><div class="row">' +
          icon(symbol) +
          label +
          '</div><strong>' +
          fmt(v) +
          '</strong><small class="' +
          (k && v < init ? 'good' : '') +
          '">' +
          (k ? pct(v, init) + ' จากรุ่น 0' : 'รุ่น ' + cursor) +
          '</small></div>'
        );
      })
      .join('');
    cards();
    $('coCursor').max = latest();
    $('coCursor').value = cursor;
    $('coNext').disabled = running || cursor === latest();
    $('coPrev').disabled = running || cursor === 0;
    $('coGen').textContent = 'รุ่น ' + cursor + ' / ' + latest();
    trend();
    const check = joint.audit(b, conf.seed),
      ok = check.passed === check.total && check.original === check.total;
    $('coChecks').className = 'row ' + (ok ? 'good' : 'bad');
    $('coChecks').innerHTML =
      icon(ok ? 'check' : 'close') +
      '<span>สูตรใหม่ ' +
      check.passed +
      '/' +
      check.total +
      ' · NumLang เดิม ' +
      check.original +
      '/' +
      check.total +
      '</span><small class="push">เกินงบ ' +
      current.overBudget +
      ' แบบ · คำนวณผิด ' +
      current.invalid +
      ' แบบ</small>';
    if (running) $('transferImpact').textContent = 'ตรวจเมื่อหยุดหรือจบรอบ';
    else {
      const report = heldOut(b);
      $('transferImpact').textContent =
        'ตอบถูก ' +
        fmt(report.passed) +
        '/' +
        fmt(report.checks) +
        ' กรณี · รอบรวม' +
        formatChange(report.selected.cycles, report.baseline.cycles) +
        ' · พลังงานรวม' +
        formatChange(report.selected.energy, report.baseline.energy) +
        ' เมื่อเทียบกับรุ่น 0 · เร็วขึ้น ' +
        report.faster +
        ' สูตร เท่าเดิม ' +
        report.equal +
        ' สูตร ช้าลง ' +
        report.slower +
        ' สูตร';
    }
    const rows = joint.comparisons(base, b);
    $('coCompare').innerHTML = Object.entries(rows)
      .map(
        ([k, m]) =>
          '<tr>' +
          [names[k], ...['cycles', 'energy', 'instructions', 'bytes', 'chars', 'area'].map((n) => fmt(m[n]))]
            .map((x) => '<td>' + x + '</td>')
            .join('') +
          '</tr>',
      )
      .join('');
    $('coImpact').textContent =
      'เทียบกับรุ่น 0 จำนวนรอบ' +
      formatChange(b.metrics.cycles, base.metrics.cycles) +
      ' พลังงาน' +
      formatChange(b.metrics.energy, base.metrics.energy) +
      ' และความยาวซอร์ส' +
      formatChange(b.metrics.chars, base.metrics.chars);
  }
  function stop() {
    clearInterval(tick);
    tick = null;
    render();
  }
  function start() {
    cursor = latest();
    tick = setInterval(
      () => {
        experiment.step();
        cursor = latest();
        if (cursor >= experiment.config.generations) stop();
        else render();
      },
      Math.max(38, Math.min(150, 3800 / (experiment.config.generations - latest()))),
    );
    render();
  }
  function go(n) {
    if (tick === null) {
      cursor = Math.max(0, Math.min(latest(), n));
      render();
    }
  }
  $('coRun').onclick = () => {
    if (tick !== null) return stop();
    if (latest() === experiment.config.generations) experiment.extend(Math.min(20, 500 - latest()));
    start();
  };
  $('jointMode').onclick = () => (location.hash = 'joint');
  $('coMetric').onchange = trend;
  $('coGraph').onclick = (e) =>
    go(
      Math.round(
        ((e.clientX - $('coGraph').getBoundingClientRect().left - 55) / ($('coGraph').clientWidth - 75)) *
          experiment.config.generations,
      ),
    );
  $('coPrev').onclick = () => go(cursor - 1);
  $('coNext').onclick = () => go(cursor + 1);
  $('coCursor').oninput = (e) => go(+e.target.value);
  $('coTask').innerHTML = $('example').innerHTML;
  $('coTask').onchange = cards;
  function fields(config) {
    for (const k of Object.keys(joint.defaults)) $('coForm').elements.namedItem(k).value = config[k];
  }
  $('coSettings').onclick = () => {
    fields({ ...experiment.config, seed: (experiment.config.seed + 1) >>> 0 });
    $('coOptions').showModal();
  };
  $('coDefault').onclick = () => fields(joint.defaults);
  $('coForm').onsubmit = (e) => {
    e.preventDefault();
    const opts = Object.fromEntries(new FormData(e.target));
    for (const k of Object.keys(opts)) if (k !== 'goal') opts[k] = Number(opts[k]);
    experiment = joint.create(opts);
    $('coOptions').close();
    start();
  };
  $('coSave').onclick = () =>
    download(
      JSON.stringify({ ...joint.checkpoint(experiment, cursor), transfer: heldOut(chosen()) }, null, 2),
      'json',
      'application/json',
      file(),
    );
  $('coLoad').onclick = () => $('coFile').click();
  $('coFile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      if (f.size > 5000000) throw Error('File size');
      const restored = joint.resume(JSON.parse(await f.text()));
      clearInterval(tick);
      tick = null;
      experiment = restored;
      go(latest());
    } catch {
      alert('เปิดผลไม่ได้ กรุณาใช้ไฟล์ JSON จากแท็บวิวัฒนาการร่วมเวอร์ชันนี้');
    } finally {
      e.target.value = '';
    }
  };
  $('coJS').onclick = () => download(joint.exportJS(chosen().spec), 'js', 'text/javascript', file());
  $('coRTL').onclick = () =>
    download(
      verilog({ g: chosen().g.hardware, program: chosen().workloads[task()].program }),
      'v',
      'text/plain',
      file(),
    );
  $('coEdit').onclick = () => {
    const t = Evo.tasks[task()];
    $('coFormula').textContent =
      t.formula + ' · ' + t.inputs.join(', ') + ' · ' + chosen().spec.grammar.map(example).join('  ');
    $('coDraft').value = chosen().workloads[task()].source;
    $('coTest').click();
    $('coEditor').showModal();
  };
  $('coOld').onclick = () => {
    $('coDraft').value = createNumLang().printProgram(Evo.tasks[task()].tree);
    $('coTest').click();
  };
  $('coDraft').oninput = () => ($('coResult').textContent = '');
  $('coTest').onclick = () => {
    const result = $('coResult');
    try {
      const b = chosen(),
        t = Evo.tasks[task()],
        compiler = createEvolvedCompiler(b.spec);
      const program = SilicaBridge.translate(compiler, $('coDraft').value, t.inputs, b.spec.ops);
      const a = Evo.audit({ task: task(), seed: experiment.config.seed }, { program });
      result.className = a.passed === a.total ? 'good' : 'bad';
      result.textContent =
        'ตรงกับโจทย์ ' +
        a.passed +
        '/' +
        a.total +
        ' ชุด · ' +
        program.bytes.length +
        ' ไบต์\n' +
        Evo.sourceOf(program.code) +
        '\nตัวอย่าง ' +
        JSON.stringify(a.example.input) +
        '\nผลที่ได้ ' +
        a.example.actual +
        ' · ค่าที่คาด ' +
        a.example.expected;
    } catch (err) {
      result.className = 'bad';
      result.textContent = 'แปลหรือรันไม่สำเร็จ · ' + err.message;
    }
  };
  window.addEventListener('resize', trend);
  window.addEventListener('hashchange', () => {
    if ($('jointLab').hidden && tick !== null) stop();
    else trend();
  });
  experiment.finish();
  go(latest());
})();
