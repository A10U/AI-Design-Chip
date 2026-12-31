// Every Thai string in the page or in a T`...` template needs all translations.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { words, normalize } = require('./i18n');
const thai = /[\u0e00-\u0e7f]/;
const keys = new Set();
const html = fs
  .readFileSync('index.html', 'utf8')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/&nbsp;/g, '\u00a0');
for (const [, text] of html.matchAll(/>([^<]+)</g)) if (thai.test(text)) keys.add(normalize(text));
for (const [, text] of html.matchAll(/(?:aria-label|title|placeholder)="([^"]*)"/g))
  if (thai.test(text)) keys.add(text);
for (const file of [
  'app.js',
  'chip.js',
  'engine.js',
  'lab.js',
  'bridge.js',
  'evolution/panel.js',
  'meta/panel.js',
  'meta/network.js',
  'meta/app.js',
  'meta/import.js',
]) {
  let code = fs.readFileSync(file, 'utf8');
  // Templates can nest braces and calls, so walk them instead of using a regex.
  for (let at; (at = code.search(/\bT`/)) >= 0;) {
    let i = at + 2,
      key = '',
      slot = 0;
    while (code[i] !== '`') {
      if (code.startsWith('${', i)) {
        let depth = 1;
        for (i += 2; depth; i++) depth += code[i] === '{' ? 1 : code[i] === '}' ? -1 : 0;
        key += '{' + slot++ + '}';
      } else key += code[i++];
    }
    keys.add(key);
    code = code.slice(0, at) + code.slice(i + 1);
  }
  // Remaining Thai literals are labels passed to tr().
  for (const [, text] of code.matchAll(/'([^'\n]*)'/g)) if (thai.test(text)) keys.add(text);
}
if (process.argv[2] === 'list') console.log([...keys].join('\n'));
else {
  const slots = (s) => (s.match(/\{\d\}/g) || []).sort().join();
  const missing = [...keys].filter((k) => !words[k]),
    unused = Object.keys(words).filter((k) => !keys.has(k));
  assert.deepEqual({ missing, unused }, { missing: [], unused: [] });
  for (const [k, list] of Object.entries(words)) {
    assert.equal(list.length, 4, k);
    for (const text of list) {
      assert.ok(text.trim() && !thai.test(text), k + ' -> ' + text);
      assert.equal(slots(text), slots(k), k + ' -> ' + text);
    }
  }
  console.log('PASS ·', keys.size, 'interface strings in 5 languages');
}
