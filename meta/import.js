// The table part of the new-experiment dialog: choose or paste a table, pick the
// columns and say in plain words what is wrong with it.
const TableImport = (function () {
  'use strict';
  const D = SilicaTable;
  let source = null, // parsed text with a description of each column
    table = null, // the checked table a run can start with
    reused = null, // a table from the current run or an opened file
    change = () => {};
  const kinds = {
    number: () => T`ตัวเลข`,
    choice: (c) => T`${c.count} แบบ`,
    constant: () => T`มีค่าเดียว`,
    index: () => T`เลขลำดับหรือรหัส`,
    text: () => T`ข้อความหลากหลายเกินไป`,
    mixed: (c) => T`ตัวเลข ไม่นับค่าอย่าง ${c.bad}`,
  };
  const problems = {
    'few-classes': () => T`คอลัมน์ที่ให้ทายต้องมีคำตอบอย่างน้อย 2 แบบ`,
    'many-classes': (n) => T`คอลัมน์ที่ให้ทายมี ${n} คำตอบ รองรับ 2–10 แบบ เลือกคอลัมน์อื่นหรือจัดกลุ่มคำตอบก่อน`,
    'few-rows': (n) => T`มี ${n} แถวที่มีคำตอบ ต้องมีอย่างน้อย 30 แถว`,
    'small-class': (c, n) => T`คำตอบ “${c}” มีเพียง ${n} แถว ต้องมีอย่างน้อย 5 แถว ลองดูว่าสะกดผิดหรือไม่`,
    'no-inputs': () => T`เลือกคอลัมน์ที่ใช้ทายอย่างน้อย 1 คอลัมน์`,
    'many-inputs': (n) => T`คอลัมน์ที่เลือกใช้ ${n} ช่อง รองรับไม่เกิน ${D.maxInputs} ช่อง เลือกให้น้อยลง`,
  };
  const ticks = () => [...$('tableColumns').querySelectorAll('input')];
  function check() {
    table = null;
    const note = $('tableNote');
    note.className = '';
    $('tableChoices').hidden = !source;
    if (!source) {
      table = reused;
      note.textContent = reused ? T`ใช้ตารางเดิม ${reused.name}` : '';
      return change();
    }
    const answer = Number($('tableAnswer').value),
      used = ticks().flatMap((box, i) => (box.checked && i !== answer ? [i] : []));
    ticks().forEach((box, i) => (box.closest('label').hidden = i === answer));
    try {
      table = D.build(source.name, source, source.columns, answer, used);
      const known = source.rows.filter((row) => row[answer]).length,
        n = table.rows.length;
      note.textContent = [
        n < known ? T`สุ่มใช้ ${fmt(n)} จาก ${fmt(known)} แถว` : T`พร้อมใช้ ${fmt(n)} แถว`,
        T`คำตอบ ${table.classes.length} แบบ`,
        ...(known < source.rows.length ? [T`ข้าม ${source.rows.length - known} แถวที่ไม่มีคำตอบ`] : []),
      ].join(' · ');
    } catch (e) {
      if (!problems[e.message]) throw e;
      note.className = 'bad';
      note.textContent = problems[e.message](...e.values);
    }
    change();
  }
  // A new file or text that cannot be used must not fall back to the old table.
  function refuse(message) {
    source = reused = null;
    check();
    $('tableNote').className = 'bad';
    $('tableNote').textContent = message;
  }
  function describe() {
    ticks().forEach((box, i) => {
      const c = source.columns[i];
      box.nextSibling.nextSibling.textContent = kinds[c.kind](c);
    });
    check();
  }
  function load(name, text) {
    const { names, rows } = D.read(text);
    if (!rows.length) return refuse(problems['few-rows'](0));
    const columns = D.inspect({ names, rows }),
      few = (c) => c.count >= 2 && c.count <= 10;
    let answer = columns.findLastIndex((c) => c.kind === 'choice' && few(c));
    if (answer < 0) answer = columns.findLastIndex(few);
    if (answer < 0) answer = columns.length - 1;
    source = { name, names, rows, columns };
    $('tableAnswer').replaceChildren(...names.map((n, i) => new Option(n, i, false, i === answer)));
    let room = D.maxInputs;
    $('tableColumns').replaceChildren(
      ...columns.map((c, i) => {
        const label = document.createElement('label'),
          box = document.createElement('input'),
          kind = document.createElement('small');
        box.type = 'checkbox';
        box.disabled = !D.usable(c) && c.kind !== 'index';
        if (D.usable(c) && i !== answer) box.checked = (room -= D.width(c)) >= 0;
        label.append(box, document.createTextNode(c.name), kind);
        return label;
      }),
    );
    describe();
  }
  $('tableAnswer').onchange = check;
  $('tableColumns').onchange = check;
  $('tableText').oninput = (e) => {
    if (e.target.value.trim()) return load(T`ตารางที่วาง`, e.target.value);
    source = null;
    check();
  };
  $('tablePick').onclick = () => $('tableFile').click();
  $('tableFile').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8e6) return refuse(T`ไฟล์ใหญ่เกิน 8 MB`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    // Excel workbooks and other zip files start with PK.
    if (bytes[0] === 0x50 && bytes[1] === 0x4b)
      return refuse(T`เปิดไฟล์ Excel ตรง ๆ ไม่ได้ ให้คัดลอกตารางมาวาง หรือบันทึกเป็น CSV ก่อน`);
    const text = D.decode(bytes, document.documentElement.lang);
    // Long text makes the box slow, and the file is already loaded.
    $('tableText').value = text.length < 2e5 ? text : '';
    load(file.name, text);
  };
  $('tableSample').onclick = () => {
    $('tableText').value = SilicaSample;
    load('penguins.csv', SilicaSample);
  };
  I18N.listen(() => (source ? describe() : check()));
  return {
    table: () => table,
    reuse(t) {
      reused = t;
      check();
    },
    onchange: (f) => (change = f),
  };
})();
