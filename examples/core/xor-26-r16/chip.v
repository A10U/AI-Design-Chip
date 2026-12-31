// Silica | complete generated inference chip. 2 -> 8 -> 1, 2 lanes.
// Load 2 values per lane, pulse start, read label when done pulses.
// Silica | generated SIMD arithmetic datapath, signed 32-bit, wrap on overflow.
// No sequencer, SRAM or register file. Issue one opcode to all lanes.
// Unused operands are ignored. Lane 0 occupies bits [31:0].
module silica_alu (
  input wire [7:0] opcode,
  input wire [63:0] in0,
  input wire [63:0] in1,
  input wire [63:0] in2,
  input wire [63:0] in3,
  output wire [63:0] out
);
  function signed [31:0] relu32;
    input signed [31:0] value;
    begin relu32 = value[31] ? 32'sd0 : value; end
  endfunction
  genvar lane;
  generate
    for (lane = 0; lane < 2; lane = lane + 1) begin : lanes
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
          8'd4: value = relu32(((arg0 * arg1) + arg2)); // u_mar
          8'd5: value = ((arg0 * arg1) + arg2); // u_ma
          default: value = 32'sd0;
        endcase
      end
      assign out[32*lane +: 32] = value;
    end
  endgenerate
endmodule

module silica_chip (
  input wire clk,
  input wire rst,
  input wire load_valid,
  input wire [3:0] load_addr,
  input wire [19:0] load_data,
  input wire start,
  output wire busy,
  output reg done,
  output wire [1:0] label,
  // Raw scores, for verification.
  output reg y_valid,
  output reg [0:0] y_index,
  output reg [63:0] y_data
);
  // Sequencer: layer > neuron > chunk of inputs > instruction.
  reg run, gap;
  reg [0:0] layer;
  reg [3:0] neuron;
  reg [0:0] chunk;
  reg [3:0] pc;
  reg [3:0] x_base;
  reg [4:0] w_base;
  reg [3:0] unit;
  reg [3:0] in_base;
  always @* begin
    case (layer)
      1'd0: in_base = 4'd0;
      1'd1: in_base = 4'd2;
      default: in_base = 0;
    endcase
  end
  reg [3:0] out_base;
  always @* begin
    case (layer)
      1'd0: out_base = 4'd2;
      1'd1: out_base = 4'd10;
      default: out_base = 0;
    endcase
  end
  reg [3:0] neurons;
  always @* begin
    case (layer)
      1'd0: neurons = 4'd8;
      1'd1: neurons = 4'd1;
      default: neurons = 0;
    endcase
  end
  reg [0:0] chunks;
  always @* begin
    case (layer)
      1'd0: chunks = 1'd1;
      1'd1: chunks = 1'd1;
      default: chunks = 0;
    endcase
  end
  reg [4:0] step;
  always @* begin
    case (layer)
      1'd0: step = 5'd2;
      1'd1: step = 5'd8;
      default: step = 0;
    endcase
  end
  reg [3:0] first_pc;
  always @* begin
    case (layer)
      1'd0: first_pc = 4'd0;
      1'd1: first_pc = 4'd2;
      default: first_pc = 0;
    endcase
  end
  reg [3:0] final_pc;
  always @* begin
    case (layer)
      1'd0: final_pc = 4'd0;
      1'd1: final_pc = 4'd2;
      default: final_pc = 0;
    endcase
  end
  reg [0:0] i_op;
  always @* begin
    case (pc)
      4'd0: i_op = 1'd0;
      4'd1: i_op = 1'd1;
      4'd2: i_op = 1'd0;
      4'd3: i_op = 1'd0;
      4'd4: i_op = 1'd0;
      4'd5: i_op = 1'd0;
      4'd6: i_op = 1'd0;
      4'd7: i_op = 1'd0;
      4'd8: i_op = 1'd0;
      4'd9: i_op = 1'd0;
      default: i_op = 0;
    endcase
  end
  reg [2:0] i_x;
  always @* begin
    case (pc)
      4'd0: i_x = 3'd0;
      4'd1: i_x = 3'd1;
      4'd2: i_x = 3'd0;
      4'd3: i_x = 3'd1;
      4'd4: i_x = 3'd2;
      4'd5: i_x = 3'd3;
      4'd6: i_x = 3'd4;
      4'd7: i_x = 3'd5;
      4'd8: i_x = 3'd6;
      4'd9: i_x = 3'd7;
      default: i_x = 0;
    endcase
  end
  reg [2:0] i_w;
  always @* begin
    case (pc)
      4'd0: i_w = 3'd0;
      4'd1: i_w = 3'd1;
      4'd2: i_w = 3'd0;
      4'd3: i_w = 3'd1;
      4'd4: i_w = 3'd2;
      4'd5: i_w = 3'd3;
      4'd6: i_w = 3'd4;
      4'd7: i_w = 3'd5;
      4'd8: i_w = 3'd6;
      4'd9: i_w = 3'd7;
      default: i_w = 0;
    endcase
  end
  reg [0:0] i_dest;
  always @* begin
    case (pc)
      4'd0: i_dest = 1'd0;
      4'd1: i_dest = 1'd0;
      4'd2: i_dest = 1'd0;
      4'd3: i_dest = 1'd0;
      4'd4: i_dest = 1'd0;
      4'd5: i_dest = 1'd0;
      4'd6: i_dest = 1'd0;
      4'd7: i_dest = 1'd0;
      4'd8: i_dest = 1'd0;
      4'd9: i_dest = 1'd0;
      default: i_dest = 0;
    endcase
  end
  reg [0:0] i_end;
  always @* begin
    case (pc)
      4'd0: i_end = 1'd0;
      4'd1: i_end = 1'd1;
      4'd2: i_end = 1'd0;
      4'd3: i_end = 1'd0;
      4'd4: i_end = 1'd0;
      4'd5: i_end = 1'd0;
      4'd6: i_end = 1'd0;
      4'd7: i_end = 1'd0;
      4'd8: i_end = 1'd0;
      4'd9: i_end = 1'd1;
      default: i_end = 0;
    endcase
  end
  reg [0:0] i_s0;
  always @* begin
    case (pc)
      4'd0: i_s0 = 1'd0;
      4'd1: i_s0 = 1'd0;
      4'd2: i_s0 = 1'd0;
      4'd3: i_s0 = 1'd0;
      4'd4: i_s0 = 1'd0;
      4'd5: i_s0 = 1'd0;
      4'd6: i_s0 = 1'd0;
      4'd7: i_s0 = 1'd0;
      4'd8: i_s0 = 1'd0;
      4'd9: i_s0 = 1'd0;
      default: i_s0 = 0;
    endcase
  end
  reg [0:0] i_s1;
  always @* begin
    case (pc)
      4'd0: i_s1 = 1'd0;
      4'd1: i_s1 = 1'd0;
      4'd2: i_s1 = 1'd0;
      4'd3: i_s1 = 1'd0;
      4'd4: i_s1 = 1'd0;
      4'd5: i_s1 = 1'd0;
      4'd6: i_s1 = 1'd0;
      4'd7: i_s1 = 1'd0;
      4'd8: i_s1 = 1'd0;
      4'd9: i_s1 = 1'd0;
      default: i_s1 = 0;
    endcase
  end
  reg [0:0] i_s2;
  always @* begin
    case (pc)
      4'd0: i_s2 = 1'd0;
      4'd1: i_s2 = 1'd1;
      4'd2: i_s2 = 1'd0;
      4'd3: i_s2 = 1'd1;
      4'd4: i_s2 = 1'd1;
      4'd5: i_s2 = 1'd1;
      4'd6: i_s2 = 1'd1;
      4'd7: i_s2 = 1'd1;
      4'd8: i_s2 = 1'd1;
      4'd9: i_s2 = 1'd1;
      default: i_s2 = 0;
    endcase
  end

  wire last_chunk = chunk + 1'b1 == chunks;
  wire last_neuron = neuron + 1'b1 == neurons;
  wire last_layer = layer == 1'd1;
  wire active = run && !gap;

  // Execute stage registers, aligned with the one-cycle memory reads.
  reg ex, ex_final, ex_store, ex_first, ex_stop;
  reg [0:0] ex_op;
  reg [0:0] ex_dest;
  reg [3:0] ex_addr;
  reg [0:0] ex_index;
  reg [0:0] ex_s0;
  reg [0:0] ex_s1;
  reg [0:0] ex_s2;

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
              else begin layer <= layer + 1'b1; gap <= 1; pc <= 4'd10; end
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
    ex_s0 <= i_s0;
    ex_s1 <= i_s1;
    ex_s2 <= i_s2;

    y_index <= ex_index;
    y_data <= result;
  end

  // Weights and biases are read once and broadcast to all lanes.
  reg signed [7:0] weights [0:23];
  reg signed [31:0] biases [0:8];
  reg signed [7:0] weight_q;
  reg signed [31:0] bias_q;
  wire signed [31:0] weight32 = weight_q;
  always @(posedge clk) if (active) begin
    weight_q <= weights[w_base + i_w];
    bias_q <= biases[unit];
  end
  initial begin
    weights[0] = -64;
    weights[1] = -43;
    weights[2] = -55;
    weights[3] = 36;
    weights[4] = -34;
    weights[5] = 46;
    weights[6] = 44;
    weights[7] = -63;
    weights[8] = 13;
    weights[9] = 39;
    weights[10] = 36;
    weights[11] = 61;
    weights[12] = -55;
    weights[13] = 37;
    weights[14] = -64;
    weights[15] = -40;
    weights[16] = -45;
    weights[17] = 50;
    weights[18] = 40;
    weights[19] = 63;
    weights[20] = -34;
    weights[21] = -50;
    weights[22] = 39;
    weights[23] = -27;
    biases[0] = -1229;
    biases[1] = 61;
    biases[2] = -8192;
    biases[3] = -676;
    biases[4] = -8192;
    biases[5] = -860;
    biases[6] = -492;
    biases[7] = 246;
    biases[8] = -53084;
  end

  // The ALU sees only opcodes that the stored programs contain.
  reg [7:0] opcode;
  always @* begin
    case (ex_op)
      1'd0: opcode = 8'd5; // u_ma
      1'd1: opcode = 8'd4; // u_mar
      default: opcode = 8'd5;
    endcase
  end
  wire [63:0] in0, in1, in2, in3, result;
  silica_alu alu (.opcode(opcode), .in0(in0), .in1(in1), .in2(in2), .in3(in3), .out(result));
  wire [3:0] act_read = x_base + i_x;
  genvar k;
  generate
    for (k = 0; k < 2; k = k + 1) begin : lane
      reg signed [31:0] act [0:9];
      reg signed [31:0] act_q;
      reg signed [31:0] r [0:0];
      wire signed [31:0] value = result[32*k +: 32];
      wire signed [9:0] pixel = load_data[10*k +: 10];
      wire signed [31:0] carry = ex_first ? bias_q : r[0];
      wire write = ex_store || (load_valid && !busy);
      wire [3:0] write_addr = ex_store ? ex_addr : load_addr;
      wire signed [31:0] pixel32 = pixel;
      wire signed [31:0] write_data = ex_store ? value : pixel32;
      always @(posedge clk) begin
        if (active) act_q <= act[act_read];
        if (write) act[write_addr] <= write_data;
        if (ex) r[ex_dest] <= value;
      end
      reg signed [31:0] a0;
      always @* begin
        case (ex_s0)
          1'd0: a0 = act_q;
          default: a0 = act_q;
        endcase
      end
      assign in0[32*k +: 32] = a0;
      reg signed [31:0] a1;
      always @* begin
        case (ex_s1)
          1'd0: a1 = weight32;
          default: a1 = weight32;
        endcase
      end
      assign in1[32*k +: 32] = a1;
      reg signed [31:0] a2;
      always @* begin
        case (ex_s2)
          1'd0: a2 = carry;
          1'd1: a2 = r[0];
          default: a2 = carry;
        endcase
      end
      assign in2[32*k +: 32] = a2;
      assign in3[32*k +: 32] = 32'd0;
      // Largest score wins, the first one on a tie.
      reg signed [31:0] best;
      reg [0:0] choice;
      wire signed [31:0] score = y_data[32*k +: 32];
      always @(posedge clk) if (y_valid) begin
        choice <= !score[31];
      end
      assign label[1*k +: 1] = choice;
    end
  endgenerate
endmodule

// Board-level top: scores stay inside, only the answer reaches the pins.
module silica_top (
  input wire clk,
  input wire rst,
  input wire load_valid,
  input wire [3:0] load_addr,
  input wire [19:0] load_data,
  input wire start,
  output wire busy,
  output wire done,
  output wire [1:0] label
);
  silica_chip chip (.clk(clk), .rst(rst), .load_valid(load_valid), .load_addr(load_addr), .load_data(load_data),
    .start(start), .busy(busy), .done(done), .label(label), .y_valid(), .y_index(), .y_data());
endmodule
