// Complete Verilog chip around the evolved ALU: activation memory, weight and
// bias ROMs, a register file and a sequencer running the evolved programs.
// Every lane handles one input at a time and shares the same weights.
const alu = require('../rtl');
const bits = (n) => Math.max(1, Math.ceil(Math.log2(n)));
// Rename each program's values to registers. The running sum always enters and
// leaves in register 0, so a wide neuron can continue where it stopped.
function allocate(code) {
  const last = new Map();
  code.forEach((c, i) => c.args.forEach((a) => last.set(a, i)));
  const where = new Map([['b', 0]]);
  return code.map((c, i) => {
    const pick = (k) => {
      const names = [...new Set(c.args.filter((a) => a[0] === k))];
      // shortcut: one activation and one weight per instruction, add memory ports when evolution breaks this.
      if (names.length > 1) throw Error('Instruction reads two ' + k + ' values: ' + c.name);
      return names.length ? Number(names[0].slice(1)) : 0;
    };
    const x = pick('x'),
      w = pick('w');
    const args = c.args.map((a) =>
      a[0] === 'x' ? 'x' : a[0] === 'w' ? 'w' : a === 'b' ? 'b' : where.get(a),
    );
    for (const a of c.args) if (last.get(a) === i) where.delete(a);
    let dest = 0;
    if (c.dest !== 'y') {
      const used = new Set(where.values());
      while (used.has(dest)) dest++;
      where.set(c.dest, dest);
    }
    return { name: c.name, x, w, args, dest };
  });
}
function chip(model) {
  const { network: net, deployment, genome } = model,
    { lanes } = genome.hardware,
    ops = deployment.spec.ops;
  const limit = net.inputScale === 16 ? 16 : 256,
    inputBits = bits(limit + 1) + 1;
  const inputs = net.weights[0][0].w.length,
    outputs = net.weights.at(-1).length;
  // Lay out programs and memories. Scores of the last layer leave the chip and
  // are never written back.
  const rom = [],
    layers = [],
    kernels = deployment.kernels.slice();
  let base = 0;
  net.weights.forEach((layer, l) => {
    const n = layer[0].w.length,
      place = (k) => {
        const at = rom.length,
          code = allocate(k.program.code);
        code.forEach((c, i) => rom.push({ ...c, end: i === code.length - 1 }));
        return at;
      };
    const part = kernels[0].part ? kernels.shift() : null,
      tail = kernels.shift(),
      step = part ? 8 : n;
    const first = part ? place(part) : rom.length,
      final = place(tail);
    layers.push({ in: base, out: base + n, neurons: layer.length, chunks: n / step, step, first, final });
    base += n;
  });
  const depth = base,
    weights = net.weights.flat().flatMap((row) => row.w),
    biases = net.weights.flat().map((row) => row.bias);
  // The cost model moves values to memory when a design has too few registers.
  // This chip has no path for that, so it gets as many as its programs need.
  const registers = 1 + Math.max(...rom.map((c) => Math.max(c.dest, ...c.args.filter(Number.isInteger))));
  if (weights.some((w) => w < -128 || w > 127)) throw Error('Weight exceeds 8 bits');
  if (biases.some((b) => Math.abs(b) >= 2 ** 31)) throw Error('Bias exceeds 32 bits');
  const used = [...new Set(rom.map((c) => c.name))],
    code = (name) => ops.findIndex((o) => o.name === name);
  const W = {
    pc: bits(rom.length + 1),
    layer: bits(layers.length),
    addr: bits(depth),
    neuron: bits(Math.max(...layers.map((l) => l.neurons)) + 1),
    chunk: bits(Math.max(...layers.map((l) => l.chunks)) + 1),
    weight: bits(weights.length + 1),
    bias: bits(biases.length + 1),
    x: bits(Math.max(...rom.map((c) => c.x)) + 1),
    w: bits(Math.max(...rom.map((c) => c.w)) + 1),
    op: bits(used.length),
    reg: bits(registers),
    label: bits(Math.max(2, outputs)),
  };
  const lit = (width, v) => width + "'d" + v;
  // Only the operand routes that some instruction uses become wires.
  const routes = [0, 1, 2, 3].map((i) => [
    ...new Set(rom.filter((c) => i < c.args.length).map((c) => String(c.args[i]))),
  ]);
  const wire = (s) => (s === 'x' ? 'act_q' : s === 'w' ? 'weight32' : s === 'b' ? 'carry' : 'r[' + s + ']');
  const selBits = routes.map((r) => bits(Math.max(2, r.length)));
  const table = (rows) => rows.map((r) => '      ' + r).join('\n');
  const field = (name, width, get) =>
    table(rom.map((c, i) => lit(W.pc, i) + ': ' + name + ' = ' + lit(width, get(c)) + ';'));
  const decode = (name, width, get) =>
    '  reg [' +
    (width - 1) +
    ':0] ' +
    name +
    ';\n  always @* begin\n    case (pc)\n' +
    field(name, width, get) +
    '\n      default: ' +
    name +
    ' = 0;\n    endcase\n  end';
  const setup = (name, width, get) =>
    '  reg [' +
    (width - 1) +
    ':0] ' +
    name +
    ';\n  always @* begin\n    case (layer)\n' +
    table(layers.map((l, i) => lit(W.layer, i) + ': ' + name + ' = ' + lit(width, get(l)) + ';')) +
    '\n      default: ' +
    name +
    ' = 0;\n    endcase\n  end';
  const memory = (name, xs) =>
    xs.map((x, i) => '    ' + name + '[' + i + '] = ' + (x < 0 ? '-' : '') + Math.abs(x) + ';').join('\n');
  const bus = lanes * 32,
    last = layers.length - 1;
  const source = `// Silica | complete generated inference chip. ${[inputs, ...genome.arch.widths, outputs].join(' -> ')}, ${lanes} lanes.
// Load ${inputs} values per lane, pulse start, read label when done pulses.
${alu({ g: genome.hardware, program: { ops } })}
module silica_chip (
  input wire clk,
  input wire rst,
  input wire load_valid,
  input wire [${W.addr - 1}:0] load_addr,
  input wire [${lanes * inputBits - 1}:0] load_data,
  input wire start,
  output wire busy,
  output reg done,
  output wire [${lanes * W.label - 1}:0] label,
  // Raw scores, for verification.
  output reg y_valid,
  output reg [${W.label - 1}:0] y_index,
  output reg [${bus - 1}:0] y_data
);
  // Sequencer: layer > neuron > chunk of inputs > instruction.
  reg run, gap;
  reg [${W.layer - 1}:0] layer;
  reg [${W.neuron - 1}:0] neuron;
  reg [${W.chunk - 1}:0] chunk;
  reg [${W.pc - 1}:0] pc;
  reg [${W.addr - 1}:0] x_base;
  reg [${W.weight - 1}:0] w_base;
  reg [${W.bias - 1}:0] unit;
${setup('in_base', W.addr, (l) => l.in)}
${setup('out_base', W.addr, (l) => l.out % 2 ** W.addr)}
${setup('neurons', W.neuron, (l) => l.neurons)}
${setup('chunks', W.chunk, (l) => l.chunks)}
${setup('step', W.addr + 1, (l) => l.step)}
${setup('first_pc', W.pc, (l) => l.first)}
${setup('final_pc', W.pc, (l) => l.final)}
${decode('i_op', W.op, (c) => used.indexOf(c.name))}
${decode('i_x', W.x, (c) => c.x)}
${decode('i_w', W.w, (c) => c.w)}
${decode('i_dest', W.reg, (c) => c.dest)}
${decode('i_end', 1, (c) => Number(c.end))}
${routes.map((r, i) => (r.length ? decode('i_s' + i, selBits[i], (c) => (i < c.args.length ? r.indexOf(String(c.args[i])) : 0)) : '')).join('\n')}
  wire last_chunk = chunk + 1'b1 == chunks;
  wire last_neuron = neuron + 1'b1 == neurons;
  wire last_layer = layer == ${lit(W.layer, last)};
  wire active = run && !gap;

  // Execute stage registers, aligned with the one-cycle memory reads.
  reg ex, ex_final, ex_store, ex_first, ex_stop;
  reg [${W.op - 1}:0] ex_op;
  reg [${W.reg - 1}:0] ex_dest;
  reg [${W.addr - 1}:0] ex_addr;
  reg [${W.label - 1}:0] ex_index;
${routes.map((r, i) => (r.length ? `  reg [${selBits[i] - 1}:0] ex_s${i};` : '')).join('\n')}
  reg finish;
  assign busy = run || ex || y_valid || finish;
  always @(posedge clk) begin
    if (rst) begin
      run <= 0; gap <= 0; ex <= 0; finish <= 0; done <= 0; y_valid <= 0;
      layer <= 0; neuron <= 0; chunk <= 0; pc <= 0; x_base <= 0; w_base <= 0; unit <= 0;
      ex_final <= 0; ex_store <= 0; ex_first <= 0; ex_stop <= 0;
    end else begin
      if (start && !busy) begin
        run <= 1; gap <= 1;
        layer <= 0; neuron <= 0; chunk <= 0; w_base <= 0; unit <= 0;
      end else if (run && gap) begin
        // One idle cycle lets the previous layer's last result reach memory.
        gap <= 0;
        x_base <= in_base;
        pc <= chunks == 1 ? final_pc : first_pc;
      end else if (active) begin
        if (!i_end) pc <= pc + 1'b1;
        else begin
          w_base <= w_base + step;
          if (!last_chunk) begin
            chunk <= chunk + 1'b1;
            x_base <= x_base + step;
            pc <= chunk + 2'd2 == chunks ? final_pc : first_pc;
          end else begin
            chunk <= 0;
            x_base <= in_base;
            pc <= chunks == 1 ? final_pc : first_pc;
            unit <= unit + 1'b1;
            if (!last_neuron) neuron <= neuron + 1'b1;
            else begin
              neuron <= 0;
              // Rewind so that idle addresses stay inside the memories.
              if (last_layer) begin run <= 0; w_base <= 0; unit <= 0; end
              else begin layer <= layer + 1'b1; gap <= 1; pc <= ${lit(W.pc, rom.length)}; end
            end
          end
        end
      end
      ex <= active;
      ex_store <= active && i_end && last_chunk && !last_layer;
      ex_final <= active && i_end && last_chunk && last_layer;
      ex_stop <= active && i_end && last_chunk && last_layer && last_neuron;
      ex_first <= chunk == 0;
      y_valid <= ex_final;
      finish <= ex_stop;
      done <= finish;
    end
    ex_op <= i_op;
    ex_dest <= i_dest;
    ex_addr <= out_base + neuron;
    ex_index <= neuron;
${routes.map((r, i) => (r.length ? `    ex_s${i} <= i_s${i};` : '')).join('\n')}
    y_index <= ex_index;
    y_data <= result;
  end

  // Weights and biases are read once and broadcast to all lanes.
  reg signed [7:0] weights [0:${weights.length - 1}];
  reg signed [31:0] biases [0:${biases.length - 1}];
  reg signed [7:0] weight_q;
  reg signed [31:0] bias_q;
  wire signed [31:0] weight32 = weight_q;
  always @(posedge clk) if (active) begin
    weight_q <= weights[w_base + i_w];
    bias_q <= biases[unit];
  end
  initial begin
${memory('weights', weights)}
${memory('biases', biases)}
  end

  // The ALU sees only opcodes that the stored programs contain.
  reg [7:0] opcode;
  always @* begin
    case (ex_op)
${table(used.map((name, i) => lit(W.op, i) + ": opcode = 8'd" + code(name) + '; // ' + name))}
      default: opcode = 8'd${code(used[0])};
    endcase
  end
  wire [${bus - 1}:0] in0, in1, in2, in3, result;
  silica_alu alu (.opcode(opcode), .in0(in0), .in1(in1), .in2(in2), .in3(in3), .out(result));
  wire [${W.addr - 1}:0] act_read = x_base + i_x;
  genvar k;
  generate
    for (k = 0; k < ${lanes}; k = k + 1) begin : lane
      reg signed [31:0] act [0:${depth - 1}];
      reg signed [31:0] act_q;
      reg signed [31:0] r [0:${registers - 1}];
      wire signed [31:0] value = result[32*k +: 32];
      wire signed [${inputBits - 1}:0] pixel = load_data[${inputBits}*k +: ${inputBits}];
      wire signed [31:0] carry = ex_first ? bias_q : r[0];
      wire write = ex_store || (load_valid && !busy);
      wire [${W.addr - 1}:0] write_addr = ex_store ? ex_addr : load_addr;
      wire signed [31:0] pixel32 = pixel;
      wire signed [31:0] write_data = ex_store ? value : pixel32;
      always @(posedge clk) begin
        if (active) act_q <= act[act_read];
        if (write) act[write_addr] <= write_data;
        if (ex) r[ex_dest] <= value;
      end
${routes
  .map((r, i) =>
    r.length
      ? `      reg signed [31:0] a${i};
      always @* begin
        case (ex_s${i})
${r.map((s, j) => '          ' + lit(selBits[i], j) + ': a' + i + ' = ' + wire(s) + ';').join('\n')}
          default: a${i} = ${wire(r[0])};
        endcase
      end
      assign in${i}[32*k +: 32] = a${i};`
      : `      assign in${i}[32*k +: 32] = 32'd0;`,
  )
  .join('\n')}
      // Largest score wins, the first one on a tie.
      reg signed [31:0] best;
      reg [${W.label - 1}:0] choice;
      wire signed [31:0] score = y_data[32*k +: 32];
      always @(posedge clk) if (y_valid) begin
${
  outputs === 1
    ? '        choice <= !score[31];'
    : `        if (y_index == 0 || score > best) begin
          best <= score;
          choice <= y_index;
        end`
}
      end
      assign label[${W.label}*k +: ${W.label}] = choice;
    end
  endgenerate
endmodule

// Board-level top: scores stay inside, only the answer reaches the pins.
module silica_top (
  input wire clk,
  input wire rst,
  input wire load_valid,
  input wire [${W.addr - 1}:0] load_addr,
  input wire [${lanes * inputBits - 1}:0] load_data,
  input wire start,
  output wire busy,
  output wire done,
  output wire [${lanes * W.label - 1}:0] label
);
  silica_chip chip (.clk(clk), .rst(rst), .load_valid(load_valid), .load_addr(load_addr), .load_data(load_data),
    .start(start), .busy(busy), .done(done), .label(label), .y_valid(), .y_index(), .y_data());
endmodule
`;
  return {
    source,
    lanes,
    inputs,
    outputs,
    inputBits,
    labelBits: W.label,
    registers,
    instructions: rom.length,
  };
}
module.exports = { chip, allocate };
