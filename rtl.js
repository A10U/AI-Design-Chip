// Standalone Verilog-2001 SIMD datapath. Each input bus packs lane 0 in its low bits.
function verilog(result) {
  function expression(pattern) {
    let next = 0;
    function emit(p) {
      if (!Array.isArray(p)) return 'arg' + next++;
      if (p[0] === 'relu') return 'relu32(' + emit(p[1]) + ')';
      return '(' + emit(p[1]) + { add: ' + ', sub: ' - ', mul: ' * ' }[p[0]] + emit(p[2]) + ')';
    }
    return emit(pattern);
  }
  const width = result.g.lanes * 32;
  const lines = [
    '// Silica | generated SIMD arithmetic datapath, signed 32-bit, wrap on overflow.',
    '// No sequencer, SRAM or register file. Issue one opcode to all lanes.',
    '// Unused operands are ignored. Lane 0 occupies bits [31:0].',
    'module silica_alu (',
    '  input wire [7:0] opcode,',
    ...[0, 1, 2, 3].map((i) => '  input wire [' + (width - 1) + ':0] in' + i + ','),
    '  output wire [' + (width - 1) + ':0] out',
    ');',
    '  function signed [31:0] relu32;',
    '    input signed [31:0] value;',
    "    begin relu32 = value[31] ? 32'sd0 : value; end",
    '  endfunction',
    '  genvar lane;',
    '  generate',
    '    for (lane = 0; lane < ' + result.g.lanes + '; lane = lane + 1) begin : lanes',
    ...[0, 1, 2, 3].map((i) => '      wire signed [31:0] arg' + i + ' = in' + i + '[32*lane +: 32];'),
    '      reg signed [31:0] value;',
    '      always @* begin',
    '        case (opcode)',
    ...result.program.ops.map(
      (rule, i) => "          8'd" + i + ': value = ' + expression(rule.pat) + '; // ' + rule.name,
    ),
    "          default: value = 32'sd0;",
    '        endcase',
    '      end',
    '      assign out[32*lane +: 32] = value;',
    '    end',
    '  endgenerate',
    'endmodule',
    '',
  ];
  return lines.join('\n');
}
if (typeof module !== 'undefined') module.exports = verilog;
