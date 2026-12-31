// Validate the new compiler's output at the boundary with the original Silica VM.
// No parsing, instruction selection or byte generation occurs here.
(function (root) {
  'use strict';
  const T = typeof I18N === 'undefined' ? (s, ...v) => String.raw({ raw: s }, ...v) : I18N.T;
  function decode(bytes, inputs, ops) {
    if (
      !Array.isArray(bytes) ||
      !bytes.length ||
      bytes.length > 1536 ||
      !bytes.every((x) => Number.isInteger(x) && x >= 0 && x < 256)
    )
      throw Error('Invalid machine bytes');
    const names = [...inputs],
      code = [],
      trace = [];
    for (let pc = 0; pc < bytes.length;) {
      const start = pc,
        rule = ops[bytes[pc++]],
        dest = bytes[pc++];
      if (!rule || dest !== names.length || pc + rule.arity > bytes.length)
        throw Error('Invalid instruction at byte ' + start);
      const args = bytes.slice(pc, pc + rule.arity);
      if (args.some((n) => n >= dest)) throw Error('Read before write at byte ' + start);
      pc += rule.arity;
      const name = pc === bytes.length ? 'y' : 'r' + code.length;
      code.push({ dest: name, name: rule.name, args: args.map((n) => names[n]) });
      trace.push({
        offset: start,
        dest,
        op: rule.name,
        args,
        hex: bytes
          .slice(start, pc)
          .map((n) => n.toString(16).padStart(2, '0'))
          .join(' '),
      });
      names.push(name);
    }
    return { bytes, ops, code, trace };
  }
  function translate(compiler, source, inputs, ops) {
    if (typeof source !== 'string' || source.length > 4096) throw Error(T`โปรแกรมต้องยาวไม่เกิน 4,096 ตัวอักษร`);
    const bytes = compiler.compile(
      source,
      [...inputs],
      ops.map((o) => o.name),
    );
    return decode(bytes, inputs, ops);
  }
  const api = { decode, translate };
  if (typeof module !== 'undefined') module.exports = api;
  else root.SilicaBridge = api;
})(globalThis);
