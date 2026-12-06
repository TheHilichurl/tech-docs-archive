# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Một trong những cú sốc lớn nhất với kỹ sư phần mềm khi bước sang thiết kế phần cứng bằng SystemVerilog là **không tồn tại khái niệm exception (`try`/`catch`), `Result<T, E>` hay panic dừng tiến trình trên mạch silicon thật**. Một mạch RTL chạy ở tần số 3 GHz không thể "ném ngoại lệ" khi gặp lỗi chia cho 0 hay địa chỉ không hợp lệ — phần cứng vẫn tiếp tục nhận xung clock tiếp theo sau mỗi 333 picosecond. Do đó, xử lý lỗi trong SystemVerilog tách làm ba tầng hoàn toàn khác nhau: **báo lỗi phần cứng trên silicon**, **khẳng định tĩnh lúc elaboration**, và **báo cáo/kiểm soát lỗi trong mô phỏng kiểm chứng**.

## 1. Xử lý Lỗi ở 3 Tầng: Silicon, Elaboration và Verification

- **Tầng 1 — Xử lý lỗi trên phần cứng thực (In-Band Hardware Fault Signaling)**: Lỗi được mô hình hóa tường minh bằng dây tín hiệu trạng thái vật lý (ví dụ cặp `bresp[1:0]` mang mã `OKAY`, `SLVERR`, `DECERR` trong AXI4, mã ECC SECDED phát hiện/sửa lỗi bit SRAM, bit `poison` gắn theo gói dữ liệu, hoặc tín hiệu ngắt `irq_err_o` kèm thanh ghi CSR lưu mã nguyên nhân). Đồng thời, **cơ chế lan truyền `X` (X-propagation)** trong mô phỏng 4 trạng thái đóng vai trò như hệ thống phát hiện lỗi chưa khởi tạo: nếu một phép toán nhận đầu vào `X`, đầu ra có thể biến thành `X` để cảnh báo — tuy nhiên câu lệnh `if (sel)` trong Verilog lại coi `sel === 1'bx` là **sai** (nhảy vào nhánh `else`), tạo ra hiện tượng **X-optimism** cực kỳ nguy hiểm mà kỹ sư phải bật cờ X-prop riêng của simulator hoặc dùng SVA `` `$isunknown(sig)` `` để chặn đứng.
- **Tầng 2 — Elaboration-Time Assertions (Compile-time Guards)**: Từ IEEE 1800-2009 trở đi, SystemVerilog cho phép đặt các lời gọi hệ thống `` `$fatal` ``, `` `$error` ``, `` `$warning` ``, `` `$info` `` trực tiếp trong khối `generate if` ở phạm vi module. Công cụ tổng hợp và mô phỏng sẽ ngắt biên dịch ngay ở pha elaboration nếu cấu hình tham số bất hợp lệ (như `DEPTH` không phải lũy thừa của 2 hoặc bề rộng bus không khớp).
- **Tầng 3 — Simulation & UVM Reporting**: Trong testbench, lớp `uvm_report_object` cung cấp các macro `` `uvm_info ``, `` `uvm_warning ``, `` `uvm_error ``, `` `uvm_fatal `` kèm mức độ chi tiết (`UVM_LOW`..`UVM_DEBUG`) và khả năng gắn *catcher* (một dạng hook chặn lỗi) để biến lỗi dự kiến trong các bài kiểm thử *negative testing* (cố tình bơm gói tin hỏng để kiểm tra mạch báo lỗi) thành trạng thái đạt mà không làm hỏng toàn bộ phiên chạy hồi quy.

```systemverilog
// Kết hợp 3 tầng bảo vệ: Elaboration Guard + SVA X-check + In-band ECC Error Output
module safe_sram_ctrl #(
  parameter int unsigned ADDR_W = 12,
  parameter int unsigned DATA_W = 32
) (
  input  logic              clk_i,
  input  logic              rst_ni,
  input  logic              req_i,
  input  logic              we_i,
  input  logic [ADDR_W-1:0] addr_i,
  input  logic [DATA_W-1:0] wdata_i,
  output logic [DATA_W-1:0] rdata_o,
  output logic              rvalid_o,
  output logic              err_unaligned_o  // In-band hardware error signaling
);
  // Tầng 2: Elaboration-time static validation
  if (DATA_W != 32 && DATA_W != 64) begin : gen_bad_width
    $fatal(1, "safe_sram_ctrl: DATA_W=%0d unsupported (expected 32 or 64)", DATA_W);
  end

  localparam int unsigned ALIGN_BITS = $clog2(DATA_W / 8);
  logic unaligned_req;
  assign unaligned_req = req_i && (|addr_i[ALIGN_BITS-1:0]);

  // Tầng 1: Báo lỗi in-band đồng bộ xung nhịp, không ghi đè bộ nhớ khi địa chỉ lệch
  always_ff @(posedge clk_i or negedge rst_ni) begin
    if (!rst_ni) begin
      rvalid_o        <= 1'b0;
      err_unaligned_o <= 1'b0;
    end else begin
      rvalid_o        <= req_i && !we_i && !unaligned_req;
      err_unaligned_o <= unaligned_req;
    end
  end

  // Tầng 3: SVA chặn X-optimism ngay biên giao tiếp khi mô phỏng/formal
  // synthesis translate_off
  assert_no_x_on_req: assert property (
    @(posedge clk_i) disable iff (!rst_ni)
      !$isunknown(req_i) && (req_i |-> !$isunknown({we_i, addr_i}))
  ) else $error("X detected on active SRAM control/address bus!");
  // synthesis translate_on
endmodule
```

## 2. Hệ thống Module, `package`, Biên dịch Đơn vị (`$unit`) và Quy tắc Visibility

Lịch sử tiền xử lý kiểu C (`\`include`, `\`define`) từng là cơn ác mộng quản lý không gian tên của Verilog: mọi macro `` `define `` đều có phạm vi toàn cục xuyên suốt toàn bộ danh sách tệp truyền vào dòng lệnh, phụ thuộc chặt vào **thứ tự liệt kê tệp (compilation order)**.

SystemVerilog chuẩn hóa kiến trúc không gian tên qua hai khái niệm:
1. **`package ... endpackage`**: Không gian tên tường minh chứa `typedef`, `parameter`/`localparam`, `function`, `task`, `class` (nhưng **không** chứa `module` hay `interface` vì đó là các thực thể phần cứng nằm ở không gian thiết kế toàn cục). Module nhập khẩu bằng `import my_pkg::*;` (wildcard — chỉ kéo vào những định danh thực sự được tham chiếu, tránh xung đột khi không dùng) hoặc `import my_pkg::alu_op_e;` (tường minh). Đặc biệt, cú pháp **package import ngay trong header cổng module** `module foo import my_pkg::*; #(parameter ...) (input my_t a);` cho phép dùng kiểu từ `package` ngay trong danh sách cổng mà không làm ô nhiễm không gian `$unit`.
2. **Đơn vị biên dịch (`$unit`) vs Thiết kế phân cấp**: Mọi khai báo nằm ngoài `package`/`module` sẽ rơi vào phạm vi ẩn `$unit` của đơn vị biên dịch đó. Khác biệt chí mạng giữa các công cụ EDA là chế độ **Single File Compilation Unit (SFCU)** (mỗi tệp `.sv` có một `$unit` riêng) so với **Multi-File Compilation Unit (MFCU)** (cả dự án chia sẻ một `$unit` chung). Quy ước vàng trong ngành: **tuyệt đối không để `typedef` hay `import` ở ngoài `package`/`module`**, và luôn khép tệp bằng `` `default_nettype wire `` sau khi dùng `` `default_nettype none `` ở đầu tệp để không làm vỡ IP bên thứ ba.

Về visibility (tính đóng gói):
- Trong `class` (verification): hỗ trợ `public` (mặc định), `local` (chỉ chính lớp đó — tương đương `private` trong C++), và `protected` (lớp đó và lớp con).
- Trong `module` (RTL): mọi tín hiệu nội bộ đều có thể bị testbench "chọc thẳng" từ ngoài thông qua **đường dẫn phân cấp (hierarchical reference)** như `tb_top.u_dut.u_core.u_alu.res_o` hoặc gắn module kiểm tra từ bên ngoài mà không sửa mã nguồn RTL bằng từ khóa **`bind`**:
  `bind safe_sram_ctrl sram_formal_checker u_chk (.clk_i, .rst_ni, .req_i, ...);`
  Cơ chế `bind` là một idiom cực kỳ độc đáo của SystemVerilog, cho phép nhóm Verification gắn các khối SVA/Monitor trực tiếp vào bên trong module RTL đã đóng băng của nhóm Design mà không chạm một byte nào vào mã nguồn RTL.

## 3. Build, Package Manager, Linter & Simulation Toolchain Chuẩn 2026

Hệ sinh thái công cụ của Verilog/SystemVerilog trong suốt hai thập kỷ bị chia cắt sâu sắc bởi độc quyền thương mại ("Big 3 EDA": **Synopsys VCS**, **Cadence Xcelium**, **Siemens Questa**) với filelist thủ công `.f` đầy rẫy cờ dòng lệnh riêng lẻ. Đến năm 2026, một làn sóng chuẩn hóa mã nguồn mở mạnh mẽ do cộng đồng RISC-V (lowRISC / OpenTitan, PULP Platform, CHIPS Alliance) dẫn dắt đã tái định hình hoàn toàn quy trình phát triển RTL hàng ngày.

:::modern2026 Bức tranh Toolchain SystemVerilog 2026: Từ Filelist Thủ công sang FuseSoC, Bender, Slang & Verilator 5+ | status=evolved
Hệ sinh thái mã nguồn mở 2026 không còn là "đồ chơi học thuật" mà đã đạt độ trưởng thành triển khai thực tế ở cấp độ silicon (như OpenTitan, CVA6, XiangShan):
- **Package & Build Orchestration**: **`FuseSoC`** (khai báo `.core` theo chuẩn CAPI2 + backend `Edalize`) và **`Bender`** (quản lý phụ thuộc Git kiểu Cargo với `Bender.yml` và `Bender.lock` do ETH Zürich/PULP phát triển) đã thay thế dần filelist `.f` thủ công, tự động xuất danh sách tệp cho cả Verilator, Vivado, Yosys lẫn VCS/Xcelium.
- **Parser, Linter & Formatter**: **`slang`** (thư viện C++ đạt độ tương thích gần như trọn vẹn chuẩn IEEE 1800-2023) đã trở thành frontend tham chiếu cho nhiều công cụ mới (Yosys `yosys-slang`, `slang-server` LSP); song hành cùng **`Verible`** (Google — formatter `verible-verilog-format`, linter `verible-verilog-lint`, LSP) và **`Verilator --lint-only`**.
- **Mô phỏng tốc độ cao & Kiểm chứng Python**: **`Verilator 5.x`** (hỗ trợ `--timing` cho `delay`/event-driven nhẹ, đa luồng `--threads`, hỗ trợ ngày càng sâu các cấu trúc UVM/class), **`cocotb 2.0`** (viết testbench bất đồng bộ bằng `async`/`await` của Python giao tiếp qua VPI/VHPI/FLI tới Verilator, Icarus hoặc bộ mô phỏng thương mại), và **`Yosys` + `SymbiYosys (sby)`** cho tổng hợp FPGA/ASIC mở và Formal Verification dựa trên SMT (Z3, Bitwuzla).
:::

```yaml
# Bender.yml — Quản lý phụ thuộc & target build chuẩn 2026 (phong cách Cargo cho RTL)
package:
  name: axi_dma_engine
  authors: ["Silicon Architecture Team"]

dependencies:
  common_cells: { git: "https://github.com/pulp-platform/common_cells.git", version: "1.34.0" }
  axi:          { git: "https://github.com/pulp-platform/axi.git", version: "0.39.2" }

export_include_dirs:
  - include

sources:
  - rtl/alu_types_pkg.sv
  - rtl/axis_if.sv
  - rtl/sync_fifo.sv
  - rtl/axi_lite_fsm.sv
  - target: test
    files:
      - tb/tb_dma_top.sv
  - target: formal
    files:
      - formal/dma_sva_bind.sv
```

```bash
# Quy trình CI/CD RTL chuẩn 2026: Format -> Lint (slang + Verilator) -> Sim (Verilator + cocotb) -> Formal (sby)
# 1. Sinh filelist thống nhất từ Bender.yml và kiểm tra cú pháp IEEE 1800-2023 bằng slang
bender script flist -t rtl > build/rtl.f
slang --lint-only --std 1800-2023 -Weverything -f build/rtl.f

# 2. Static lint sâu hơn (latch, width truncation, unused, multi-driver) & biên dịch C++ bằng Verilator 5
verilator --lint-only -Wall -Werror-WIDTH -Werror-LATCH -f build/rtl.f
verilator --cc --exe --build --timing -j 0 --threads 4 --trace-fst \
          --assert -O3 -f build/rtl.f tb/sim_main.cpp -o Vaxi_dma

# 3. Chạy Formal Verification chứng minh SVA không bao giờ bị vi phạm trong N chu kỳ
sby -f formal/axi_dma.sby
```

Sự kết hợp giữa `Bender`/`FuseSoC`, `slang`, `Verilator 5+` và `cocotb` giúp chu trình chỉnh sửa – kiểm tra tĩnh – mô phỏng RTL rút xuống còn vài giây trên máy cá nhân mà không cần chiếm dụng giấy phép máy chủ EDA đắt đỏ cho tới giai đoạn sign-off cuối cùng. Ở Chương 4, chúng ta sẽ đi sâu xuống bên dưới bề mặt cú pháp để giải phẫu hai "runtime" hoàn toàn khác biệt của SystemVerilog: **hàng đợi sự kiện phân tầng (Stratified Event Queue)** trong bộ mô phỏng và **quy trình hạ tầng (synthesis lowering)** xuống cổng vật lý LUT, Flip-Flop, BRAM, DSP trên silicon.
