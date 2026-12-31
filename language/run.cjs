const fs = require('node:fs');
const E = require('../engine');
const compiler = require('./compiler');
const { translate } = require('../bridge');
const [file, values, mode = 'chip', out] = process.argv.slice(2);
if (!file || !values || !['base', 'chip'].includes(mode)) {
  console.error('Usage: node language/run.cjs program.num \'{"x":3,"w":4,"b":-2}\' [chip|base] [output.bin]');
  process.exit(1);
}
try {
  const input = JSON.parse(values);
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw Error('Expected a JSON input object');
  const inputs = Object.keys(input);
  if (
    inputs.length === 0 ||
    inputs.length > 255 ||
    inputs.some(
      (name) =>
        !/^[a-z][a-z0-9]*$/.test(name) || !Number.isSafeInteger(input[name]) || Math.abs(input[name]) > 8,
    )
  )
    throw Error('Expected named integer inputs in [-8,8]');
  const ops = E.experiment().finish().best.program.ops;
  const program = translate(
    compiler,
    fs.readFileSync(file, 'utf8'),
    inputs,
    mode === 'chip' ? ops : ops.slice(0, 4),
  );
  const result = E.execute({ inputs }, program, input);
  if (out) fs.writeFileSync(out, Buffer.from(program.bytes), { flag: 'wx' });
  console.log(
    JSON.stringify({ inputs, isa: program.ops.map((o) => o.name), bytes: program.bytes, result }, null, 2),
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
