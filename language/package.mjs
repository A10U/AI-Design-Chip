// Package a reviewed response. Keep the model's compiler text intact.
import fs from 'node:fs';
const name = process.argv[2];
if (!/^draft-\d+\.txt$/.test(name)) throw Error('Pass the reviewed draft filename');
const dir = (f) => new URL(f, import.meta.url);
const source = fs
  .readFileSync(dir(name), 'utf8')
  .replace(/^```(?:javascript|js)?\s*\n/, '')
  .replace(/\n```\s*$/, '')
  .trim();
if (/<\/script/i.test(source)) throw Error('Bad script tag');
fs.writeFileSync(
  dir('compiler.js'),
  "function createNumLang() {\n'use strict';\n" +
    source +
    "\nreturn {compile,printProgram};\n}\nif(typeof module!=='undefined')module.exports=createNumLang();\n",
);
