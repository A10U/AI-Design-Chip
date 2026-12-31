// Silica | generated SIMD arithmetic datapath, signed 32-bit, wrap on overflow.
// No sequencer, SRAM or register file. Issue one opcode to all lanes.
// Unused operands are ignored. Lane 0 occupies bits [31:0].
module silica_alu (
  input wire [7:0] opcode,
  input wire [127:0] in0,
  input wire [127:0] in1,
  input wire [127:0] in2,
  input wire [127:0] in3,
  output wire [127:0] out
);
  function signed [31:0] relu32;
    input signed [31:0] value;
    begin relu32 = value[31] ? 32'sd0 : value; end
  endfunction
  genvar lane;
  generate
    for (lane = 0; lane < 4; lane = lane + 1) begin : lanes
      wire signed [31:0] arg0 = in0[32*lane +: 32];
      wire signed [31:0] arg1 = in1[32*lane +: 32];
      wire signed [31:0] arg2 = in2[32*lane +: 32];
      wire signed [31:0] arg3 = in3[32*lane +: 32];
      reg signed [31:0] value;
      always @* begin
        case (opcode)
          8'd0: value = (arg0 * arg1); // mul
          8'd1: value = (arg0 + arg1); // add
          8'd2: value = (arg0 - arg1); // sub
          8'd3: value = relu32(arg0); // relu
          8'd4: value = ((arg0 * arg1) + arg2); // u_ma
          8'd5: value = (arg0 + (arg1 + arg2)); // u_aa
          8'd6: value = relu32(((arg0 * arg1) + arg2)); // u_mar
          default: value = 32'sd0;
        endcase
      end
      assign out[32*lane +: 32] = value;
    end
  endgenerate
endmodule
