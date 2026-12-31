(function () {
  'use strict';
  const language = createNumLang();
  const sourceJS =
    createNumLang.toString() + "\nif(typeof module!=='undefined')module.exports=createNumLang();\n";
  $('compilerText').textContent = sourceJS;
  $('exportCompiler').onclick = () => download(sourceJS, 'js', 'text/javascript', 'NumLang');
  const task = () => Evo.tasks[$('example').value];
  const inputs = () => Array.from($('inputsGrid').querySelectorAll('input'));
  $('example').innerHTML = Object.entries(Evo.tasks)
    .map(([k, t]) => '<option value="' + k + '">' + t.title + '</option>')
    .join('');
  let lastProgram;
  function clear(state, message) {
    $('runState').className = state;
    $('runState').textContent = message;
    $('traceBody').replaceChildren();
    $('comparison').textContent = '';
    $('exportBytes').disabled = true;
    lastProgram = null;
  }
  function execute() {
    clear('', '');
    const t = task(),
      source = $('numSource').value;
    const base = selected().program.ops.slice(0, 4);
    const ops = $('target').value === 'base' ? base : selected().program.ops;
    $('targetDesc').textContent =
      ($('target').value === 'base' ? T`ชุดพื้นฐาน` : current().title + ' · ' + T`รุ่น ${index}`) +
      ' · ' +
      ops.map((r) => r.name).join(' / ');
    try {
      const row = Object.fromEntries(
        inputs().map((el) => {
          if (!el.checkValidity()) throw Error(T`ใส่จำนวนเต็มตั้งแต่ −8 ถึง 8 ให้ครบทุกช่อง`);
          return [el.name, el.valueAsNumber];
        }),
      );
      const p = SilicaBridge.translate(language, source, t.inputs, ops);
      const original = SilicaBridge.translate(language, source, t.inputs, base);
      const audit = Evo.audit({ ...sim.config, task: $('example').value }, { program: p });
      const value = Evo.execute(t, p, row),
        expected = t.ref(row);
      const passed = audit.passed === audit.total;
      for (const [key, label] of [
        [value, T`ผลลัพธ์`],
        [expected, T`สูตรต้นแบบ`],
        [p.bytes.length, T`ไบต์`],
        [p.code.length, T`คำสั่ง`],
      ]) {
        const span = document.createElement('span'),
          small = document.createElement('small'),
          strong = document.createElement('strong');
        small.textContent = label;
        strong.textContent = key;
        span.append(small, strong);
        $('runState').append(span);
      }
      let end = 0;
      for (const step of p.trace) {
        end += 2 + step.args.length;
        const partial = Evo.execute(t, { bytes: p.bytes.slice(0, end), ops }, row);
        const tr = document.createElement('tr');
        if (step.op.startsWith('u_')) tr.className = 'fusion';
        for (const v of [
          'R' + step.dest,
          step.op + ' ' + step.args.map((a) => 'R' + a).join(' '),
          step.hex,
          partial,
        ]) {
          const cell = document.createElement('td');
          cell.textContent = v;
          tr.append(cell);
        }
        $('traceBody').append(tr);
      }
      $('comparison').className = passed ? 'good' : 'bad';
      $('comparison').textContent =
        T`ตรงกับโจทย์ ${audit.passed}/${audit.total} ชุด` +
        ' · ' +
        T`คำสั่งพื้นฐาน ${original.code.length} → เป้าหมาย ${p.code.length} คำสั่ง`;
      if (!passed) $('comparison').textContent += ' · ' + T`แปลผ่าน แต่สูตรให้ผลต่างจากโจทย์`;
      lastProgram = p;
      $('exportBytes').disabled = false;
    } catch (e) {
      clear('bad', T`แปลหรือรันไม่สำเร็จ` + ' · ' + e.message);
    }
  }
  function loadTask() {
    const t = task();
    $('problem').textContent = t.formula;
    $('inputsGrid').replaceChildren();
    for (const [i, name] of t.inputs.entries()) {
      const el = document.createElement('input'),
        label = document.createElement('label');
      Object.assign(el, {
        type: 'number',
        min: '-8',
        max: '8',
        step: '1',
        name,
        required: true,
        value: [3, 2, -1, 4, 2, 1, -2, 2, 3, 1, 2][i % 11],
      });
      el.oninput = execute;
      label.append(name + ' · R' + i, el);
      $('inputsGrid').append(label);
    }
    $('restoreNum').click();
  }
  $('example').onchange = loadTask;
  $('target').onchange = execute;
  $('newInputs').onclick = () => {
    inputs().forEach((el) => (el.value = Math.floor(Math.random() * 17) - 8));
    execute();
  };
  $('compileProgram').onclick = execute;
  // Insert whitespace for the editor only. Assert that the tokens are unchanged.
  function readable(tree, indent = '') {
    const flat = language.printProgram(tree);
    if (flat.length <= 24) return flat.replaceAll(',', ', ');
    const [op, ...args] = tree;
    const prefix = op + '(';
    const parts = args.map((a) => readable(a, indent + '  '));
    const pretty = prefix + parts.join(',\n' + indent + '  ') + ')';
    return pretty.replace(/\s/g, '') === flat ? pretty : flat;
  }
  $('restoreNum').onclick = () => {
    $('numSource').value = readable(task().tree);
    execute();
  };
  $('numSource').oninput = () => clear('', T`โค้ดเปลี่ยนแล้ว กดแปลและรันเพื่อดูผล`);
  $('numSource').onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      execute();
    }
  };
  $('exportBytes').onclick = () => {
    if (lastProgram)
      download(
        new Uint8Array(lastProgram.bytes),
        'bin',
        'application/octet-stream',
        'NumLang-' + $('example').value + '-' + $('target').value,
      );
  };
  // Every page of the main menu: its address, its tab and its content.
  const pages = {
    network: ['metaMode', 'metaLab'],
    joint: ['jointMode', 'jointLab'],
    language: ['langMode', 'compilerLab'],
    chip: ['chipMode', 'chipLab'],
    draw: ['drawMode', 'drawLab'],
    penguins: ['penguinsMode', 'penguinsLab'],
  };
  function display() {
    const name = location.hash.slice(1),
      open = Object.hasOwn(pages, name) ? name : 'network';
    for (const [page, [tab, content]] of Object.entries(pages)) {
      $(tab).classList.toggle('active', page === open);
      $(content).hidden = page !== open;
    }
    $('metaSave').hidden = $('metaLoad').hidden = open !== 'network';
    $('coSave').hidden = $('coLoad').hidden = open !== 'joint';
    $('save').hidden = $('help').hidden = open !== 'chip';
    if (open === 'chip') graph();
    else {
      if (timer !== null) pause();
      if (open === 'language') execute();
    }
  }
  for (const [page, [tab]] of Object.entries(pages)) $(tab).onclick = () => (location.hash = page);
  $('inspectChip').onclick = $('chipMode').onclick;
  window.addEventListener('hashchange', display);
  loadTask();
  display();
  I18N.listen(execute);
})();
