// Cycle-accurate testbench for a chip translated by Yosys CXXRTL.
// stdin: int32 inputs, INPUTS per sample. stdout: int32 records per sample,
// label then OUTPUTS raw scores. stderr: samples, load cycles, run cycles.
#include "model.cc"
#include <cstdint>
#include <cstdio>
#include <vector>
int main() {
  cxxrtl_design::p_silica__chip top;
  const auto tick = [&] {
    top.p_clk.set<bool>(false);
    top.step();
    top.p_clk.set<bool>(true);
    top.step();
  };
  std::vector<int32_t> data;
  for (int32_t v; fread(&v, 4, 1, stdin) == 1;) data.push_back(v);
  const size_t samples = data.size() / INPUTS;
  if (samples == 0 || samples % LANES) return fprintf(stderr, "sample count must fill the lanes\n"), 1;
  top.p_rst.set<bool>(true);
  tick();
  top.p_rst.set<bool>(false);
  long load = 0, run = 0;
  for (size_t from = 0; from < samples; from += LANES) {
    top.p_load__valid.set<bool>(true);
    for (int i = 0; i < INPUTS; i++, load++) {
      top.p_load__addr.set<uint32_t>(i);
      for (auto &word : top.p_load__data.data) word = 0;
      for (int k = 0; k < LANES; k++) {
        const uint64_t v = uint64_t(data[(from + k) * INPUTS + i] & ((1 << INPUT_BITS) - 1));
        const int at = k * INPUT_BITS;
        const uint64_t placed = v << (at % 32);
        top.p_load__data.data[at / 32] |= uint32_t(placed);
        if (placed >> 32) top.p_load__data.data[at / 32 + 1] |= uint32_t(placed >> 32);
      }
      tick();
    }
    top.p_load__valid.set<bool>(false);
    top.p_start.set<bool>(true);
    tick();
    run++;
    top.p_start.set<bool>(false);
    int32_t out[LANES][OUTPUTS + 1] = {};
    int scores = 0;
    for (long guard = 0; !top.p_done.get<bool>(); guard++, run++) {
      if (guard > 10000000) return fprintf(stderr, "chip never finished\n"), 1;
      tick();
      if (top.p_y__valid.get<bool>()) {
        scores++;
        for (int k = 0; k < LANES; k++)
          out[k][1 + top.p_y__index.get<uint32_t>()] = int32_t(top.p_y__data.curr.data[k]);
      }
    }
    if (scores != OUTPUTS) return fprintf(stderr, "expected %d scores, got %d\n", OUTPUTS, scores), 1;
    // The label is wired from registers; the low clock phase settles it.
    top.p_clk.set<bool>(false);
    top.step();
    for (int k = 0; k < LANES; k++) {
      const int at = k * LABEL_BITS;
      out[k][0] = (top.p_label.data[at / 32] >> (at % 32)) & ((1 << LABEL_BITS) - 1);
      fwrite(out[k], 4, OUTPUTS + 1, stdout);
    }
  }
  fprintf(stderr, "%zu %ld %ld\n", samples, load, run);
}
