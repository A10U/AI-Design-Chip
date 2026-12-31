function createNumLang() {
'use strict';
function printProgram(tree) {
  return typeof tree === 'string' ? tree : tree[0] + '(' + tree.slice(1).map(printProgram).join(',') + ')';
}

function compile(source, inputs, isa) {
  const tokens = source.match(/[a-z][a-z0-9]*|\S/g) || [];
  let index = 0;

  function parseExpr() {
    const name = tokens[index++];
    if (tokens[index] !== '(') {
      if (!inputs.includes(name)) throw new Error('Invalid input');
      return name;
    } else {
      index++;
      if (!['mul', 'add', 'relu', 'sub'].includes(name)) throw new Error('Invalid operation');
      const first = parseExpr();
      let second;
      if (name !== 'relu') {
        if (tokens[index++] !== ',') throw new Error('Missing comma');
        second = parseExpr();
      }
      if (tokens[index++] !== ')') throw new Error('Missing closing parenthesis');
      return name === 'relu' ? [name, first] : [name, first, second];
    }
  }

  const parsed = parseExpr();
  if (tokens[index] !== undefined) throw new Error('Leftover tokens');
  if (typeof parsed === 'string') throw new Error('Bare variable at root');

  const bytes = [];
  let next = inputs.length;

  function emit(tree) {
    if (typeof tree === 'string') {
      return inputs.indexOf(tree);
    } else {
      if (tree[0] === 'add' && Array.isArray(tree[1])) {
        if (tree[1][0] === 'mul' && isa.includes('u_ma')) tree = ['u_ma', tree[1][1], tree[1][2], tree[2]];
        else if (tree[1][0] === 'relu' && isa.includes('u_ra')) tree = ['u_ra', tree[1][1], tree[2]];
      }
      const op = tree[0], operands = tree.slice(1).map(emit), dest = next++;
      if (dest > 255) throw new Error('Too many registers');
      bytes.push(isa.indexOf(op), dest, ...operands);
      return dest;
    }
  }

  emit(parsed);
  return bytes;
}
return {compile,printProgram};
}
if(typeof module!=='undefined')module.exports=createNumLang();
