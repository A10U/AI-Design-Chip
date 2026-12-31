function createEvolvedCompiler(spec) {
  'use strict';
  const { grammar, passes, ops } = spec;
  const list = Array.isArray,
    key = JSON.stringify;
  const names = new Map(ops.map((rule, i) => [rule.name, i]));
  const primitives = ops.slice(0, 4);
  const forms = primitives
    .map((r) => ({ name: r.name, pat: r.pat, arity: r.arity, style: 'call' }))
    .concat(grammar);
  const byName = new Map(forms.map((f) => [f.name, f]));
  function match(pattern, node, args) {
    if (pattern === null) {
      args.push(node);
      return true;
    }
    return (
      list(node) && pattern[0] === node[0] && pattern.slice(1).every((p, i) => match(p, node[i + 1], args))
    );
  }
  function fill(pattern, args) {
    let n = 0;
    function visit(p) {
      return p === null ? args[n++] : [p[0], ...p.slice(1).map(visit)];
    }
    return visit(pattern);
  }
  // Find a shortest spelling with the current language productions.
  function printProgram(tree) {
    const memo = new Map();
    function print(t) {
      if (!list(t)) return t;
      if (memo.has(t)) return memo.get(t);
      let shortest;
      for (const f of forms) {
        const args = [];
        if (!match(f.pat, t, args)) continue;
        const a = args.map(print);
        const text =
          f.style === 'post'
            ? '{' + a.join(' ') + '}' + f.name
            : f.style === 'prefix'
              ? f.name + '[' + a.join(' ') + ']'
              : f.name + '(' + a.join(',') + ')';
        if (!shortest || text.length < shortest.length) shortest = text;
      }
      if (!shortest) throw Error('Unknown expression');
      memo.set(t, shortest);
      return shortest;
    }
    return print(tree);
  }
  function parse(source, inputs) {
    if (typeof source !== 'string' || source.length > 4096) throw Error('Source limit is 4096 characters');
    if (
      inputs.length > 255 ||
      new Set(inputs).size !== inputs.length ||
      inputs.some((v) => !/^[a-z][a-z0-9]*$/.test(v))
    )
      throw Error('Invalid input names');
    const tokens = source.match(/[a-z][a-z0-9]*|\S/g) || [];
    let i = 0,
      nodes = 0;
    const fail = (message) => {
      throw Error('Token ' + (i + 1) + ' · ' + message);
    };
    function expect(v) {
      if (tokens[i] !== v) fail('Expected ' + v);
      i++;
    }
    function expression(depth) {
      if (depth > 100 || ++nodes > 512) fail('Expression too large');
      let name = tokens[i++],
        style;
      const args = [];
      if (name === '{') {
        style = 'post';
        while (tokens[i] !== '}' && args.length < 8) args.push(expression(depth + 1));
        expect('}');
        name = tokens[i++];
      } else if (tokens[i] === '(' || tokens[i] === '[') {
        style = tokens[i++] === '(' ? 'call' : 'prefix';
      } else {
        if (!inputs.includes(name)) fail('Unknown input ' + (name || ''));
        return name;
      }
      const f = byName.get(name);
      if (!f || f.style !== style) fail('Unknown form ' + name);
      if (style !== 'post') {
        for (let a = 0; a < f.arity; a++) {
          if (a && style === 'call') expect(',');
          args.push(expression(depth + 1));
        }
        expect(style === 'call' ? ')' : ']');
      }
      if (args.length !== f.arity) fail('Incorrect arity');
      return fill(f.pat, args);
    }
    const root = expression(0);
    if (!list(root) || i !== tokens.length) fail('Expected one complete formula');
    return root;
  }
  function compile(source, inputs) {
    let tree = parse(source, inputs);
    const cache = new Map(),
      bytes = [];
    let share = false,
      order = 'left';
    for (const pass of passes) {
      if (pass.action === 'reuse') {
        share = true;
        continue;
      }
      if (pass.action === 'schedule') {
        order = pass.order;
        continue;
      }
      // A program is an ordered sequence of root-pattern rewrites. Matched
      // subtrees can be replaced either before or after visiting descendants.
      function walk(t) {
        if (!list(t)) return t;
        const descend = (n) => [n[0], ...n.slice(1).map(walk)];
        const cur = pass.inside ? descend(t) : t;
        let next = cur;
        const a = [];
        if (match(pass.from, cur, a)) {
          const args = pass.bind.map((j) => a[j]);
          if (pass.action === 'lower') next = [pass.to, ...args];
          else next = fill(pass.to, args);
        }
        return pass.inside ? next : descend(next);
      }
      tree = walk(tree);
    }
    let dest = inputs.length;
    function emit(t) {
      if (!list(t)) return inputs.indexOf(t);
      const id = share ? key(t) : '';
      if (share && cache.has(id)) return cache.get(id);
      const children = t.slice(1),
        schedule = children.map((_, i) => i),
        regs = [];
      if (order === 'right') schedule.reverse();
      if (order === 'heavy') schedule.sort((a, b) => key(children[b]).length - key(children[a]).length);
      for (const i of schedule) regs[i] = emit(children[i]);
      if (dest > 255 || !names.has(t[0])) throw Error('Register or opcode limit');
      const result = dest++;
      bytes.push(names.get(t[0]), result, ...regs);
      if (share) cache.set(id, result);
      return result;
    }
    emit(tree);
    return bytes;
  }
  return { spec, compile, printProgram, parse };
}
const evolvedNumLang=createEvolvedCompiler({
  "grammar": [
    {
      "name": "mar",
      "style": "post",
      "pat": [
        "relu",
        [
          "add",
          [
            "mul",
            null,
            null
          ],
          null
        ]
      ],
      "arity": 3
    },
    {
      "name": "mmaa",
      "style": "prefix",
      "pat": [
        "add",
        [
          "mul",
          null,
          null
        ],
        [
          "add",
          [
            "mul",
            null,
            null
          ],
          null
        ]
      ],
      "arity": 5
    }
  ],
  "passes": [
    {
      "action": "lower",
      "from": [
        "relu",
        [
          "add",
          [
            "mul",
            null,
            null
          ],
          null
        ]
      ],
      "bind": [
        0,
        1,
        2
      ],
      "to": "u_mar",
      "inside": false
    },
    {
      "action": "lower",
      "from": [
        "add",
        [
          "mul",
          null,
          null
        ],
        null
      ],
      "bind": [
        0,
        1,
        2
      ],
      "to": "u_ma",
      "inside": false
    },
    {
      "action": "lower",
      "from": [
        "add",
        [
          "add",
          null,
          null
        ],
        null
      ],
      "bind": [
        2,
        0,
        1
      ],
      "to": "u_aa",
      "inside": false
    },
    {
      "action": "lower",
      "from": [
        "add",
        [
          "mul",
          null,
          null
        ],
        null
      ],
      "bind": [
        0,
        1,
        2
      ],
      "to": "u_ma",
      "inside": true
    }
  ],
  "ops": [
    {
      "name": "mul",
      "pat": [
        "mul",
        null,
        null
      ],
      "kind": "base",
      "arity": 2,
      "expr": "(a × b)"
    },
    {
      "name": "add",
      "pat": [
        "add",
        null,
        null
      ],
      "kind": "base",
      "arity": 2,
      "expr": "(a + b)"
    },
    {
      "name": "sub",
      "pat": [
        "sub",
        null,
        null
      ],
      "kind": "base",
      "arity": 2,
      "expr": "(a − b)"
    },
    {
      "name": "relu",
      "pat": [
        "relu",
        null
      ],
      "kind": "base",
      "arity": 1,
      "expr": "relu(a)"
    },
    {
      "name": "u_ma",
      "pat": [
        "add",
        [
          "mul",
          null,
          null
        ],
        null
      ],
      "kind": "hardware",
      "arity": 3,
      "expr": "((a × b) + c)"
    },
    {
      "name": "u_aa",
      "pat": [
        "add",
        null,
        [
          "add",
          null,
          null
        ]
      ],
      "kind": "hardware",
      "arity": 3,
      "expr": "(a + (b + c))"
    },
    {
      "name": "u_mar",
      "pat": [
        "relu",
        [
          "add",
          [
            "mul",
            null,
            null
          ],
          null
        ]
      ],
      "kind": "hardware",
      "arity": 3,
      "expr": "relu(((a × b) + c))"
    }
  ],
  "hardware": {
    "lanes": 4,
    "banks": 8,
    "regs": 4,
    "overlap": true,
    "rules": [
      {
        "pat": [
          "add",
          [
            "mul",
            null,
            null
          ],
          null
        ],
        "hw": true
      },
      {
        "pat": [
          "add",
          null,
          [
            "add",
            null,
            null
          ]
        ],
        "hw": true
      },
      {
        "pat": [
          "relu",
          [
            "add",
            [
              "mul",
              null,
              null
            ],
            null
          ]
        ],
        "hw": true
      }
    ]
  }
});
if(typeof module!=='undefined')module.exports=evolvedNumLang;
