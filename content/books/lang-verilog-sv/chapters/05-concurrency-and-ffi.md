# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Tính đồng thời trong SystemVerilog mang hai tầng bản chất tách biệt hoàn toàn:
1. **Đồng thời Không gian ở tầng RTL (True Spatial Concurrency)**: Mỗi khối `always_ff`, `always_comb`, câu lệnh `assign` và mỗi module con là một mảnh mạch vật lý tồn tại song song liên tục trong không gian silicon. Không có lịch trình chia sẻ CPU (time-slicing), không có mutex hay khóa phần mềm; thách thức đồng thời lớn nhất ở đây là **vượt biên giới miền xung nhịp (Clock Domain Crossing — CDC)** nơi tín hiệu có thể rơi vào trạng thái siêu ổn định (*metastability*).
2. **Đồng thời Hợp tác ở tầng Kiểm chứng (Verification Coroutines)**: Các luồng mô phỏng `fork ... join` chạy đồng thời trên hàng đợi sự kiện IEEE 1800, giao tiếp qua `mailbox`, `semaphore`, `event` để kích thích song song nhiều giao diện bus cùng lúc.
3. **Biên giới Giao tiếp Native (DPI-C & Verilator C++ Co-Simulation)**: Cầu nối hiệu năng cao giữa thế giới mô phỏng phần cứng SystemVerilog và các mô hình tham chiếu vàng (*golden reference model*), trình điều khiển phần mềm hoặc thư viện C/C++/Rust biên dịch thành `.so`/`.dll`.

## 1. Đồng thời Phần cứng & Bài toán Clock Domain Crossing (CDC)

Trong một SoC hiện đại, các phân hệ chạy ở những tần số độc lập và lệch pha bất định: lõi CPU ở 2,4 GHz, giao diện PCIe ở 500 MHz, bộ điều khiển DRAM ở 1,6 GHz, còn ngoại vi UART ở 50 MHz. Khi một tín hiệu xuất phát từ `clk_src` đi thẳng vào chân `D` của Flip-Flop thuộc miền `clk_dst`, sườn lên của `clk_dst` chắc chắn sẽ có lúc rơi đúng vào cửa sổ cấm $(T_{\text{setup}} + T_{\text{hold}})$ quanh thời điểm tín hiệu đang chuyển mức.

Khi đó, cổng chốt bên trong Flip-Flop đích bị kẹt ở vùng điện áp lửng giữa `0` và `1` — trạng thái **siêu ổn định (Metastability)** giống như viên bi cân bằng trên đỉnh đồi. Điện áp ngõ ra sẽ dao động vô định trước khi đổ ngẫu nhiên về `0` hoặc `1` sau một khoảng trễ không xác định, làm các nhánh logic phía sau đọc ra hai giá trị trái ngược nhau và phá sập toàn bộ máy trạng thái. Thời gian trung bình giữa hai lần hỏng hóc (*Mean Time Between Failures* — MTBF) tuân theo hàm mũ:

$$\text{MTBF} = \frac{e^{t_{\text{res}} / \tau}}{T_w \cdot f_{\text{clk}} \cdot f_{\text{data}}}$$

Trong đó $\tau$ là hằng số thời gian phục hồi của mạch Flip-Flop (phụ thuộc tiến trình công nghệ, vài chục picosecond), $T_w$ là cửa sổ nhạy cảm, còn $t_{\text{res}}$ là khoảng thời gian lắng (*resolution time*) ta dành cho Flip-Flop tự ổn định. Vì không thể loại bỏ hoàn toàn metastability về mặt vật lý, kỹ thuật **2-FF Synchronizer** tăng $t_{\text{res}}$ thêm trọn vẹn 1 chu kỳ `clk_dst` (đưa MTBF từ vài giây lên hàng triệu năm!) bằng cách mắc nối tiếp 2–3 Flip-Flop đặt sát nhau (thuộc tính `ASYNC_REG = "TRUE"` để tool Place & Route không chèn dây dài giữa hai FF).

Tuy nhiên, **2-FF Synchronizer chỉ dùng được cho tín hiệu đơn bit!** Nếu bạn đặt 2-FF độc lập cho từng bit của một bộ đếm nhị phân 4-bit chuyển từ `4'b0111` (7) sang `4'b1000` (8), do sai lệch độ trễ dây dẫn và thời điểm lấy mẫu, miền đích có thể bắt trúng bất kỳ giá trị rác nào trong 16 tổ hợp (ví dụ `4'b1111` = 15 hoặc `4'b0000` = 0) — gọi là **lỗi mất đồng bộ đa bit (multi-bit reconvergence skew)**.

Giải pháp kinh điển chuẩn công nghiệp để truyền luồng dữ liệu đa bit qua hai miền xung nhịp bất đồng bộ là **Asynchronous FIFO sử dụng con trỏ mã Gray (Gray-Coded Async FIFO)**:
- Mã Gray bảo đảm khi con trỏ tăng thêm 1, **chỉ có duy nhất 1 bit thay đổi** tại mọi thời điểm: $G(n) = n \oplus (n \gg 1)$.
- Do chỉ 1 bit thay đổi mỗi bước, nếu bộ đồng bộ 2-FF lấy mẫu trúng thời điểm chuyển trạng thái, giá trị ổn định thu được ở miền đích chỉ có thể là **giá trị cũ hoặc giá trị mới kế tiếp** — tuyệt đối không sinh ra giá trị rác trung gian!
- Tải trọng dữ liệu (`wdata`) nằm yên trong mảng SRAM hai cổng (*Dual-Port RAM*) đã ổn định trước khi con trỏ Gray cập nhật tới miền đọc, nên dữ liệu đa bit không bao giờ bị đồng bộ hóa trực tiếp.

```systemverilog
// Asynchronous CDC FIFO chuẩn công nghiệp: Gray-code pointer + 2-FF Synchronizer
module async_cdc_fifo #(
  parameter int unsigned DATA_W = 32,
  parameter int unsigned ADDR_W = 4   // Depth = 2^ADDR_W = 16
) (
  // Miền xung nhịp Ghi (Write Clock Domain)
  input  logic              wclk_i,
  input  logic              wrst_ni,
  input  logic              winc_i,
  input  logic [DATA_W-1:0] wdata_i,
  output logic              wfull_o,
  // Miền xung nhịp Đọc (Read Clock Domain)
  input  logic              rclk_i,
  input  logic              rrst_ni,
  input  logic              rinc_i,
  output logic [DATA_W-1:0] rdata_o,
  output logic              rempty_o
);
  localparam int unsigned DEPTH = 1 << ADDR_W;

  logic [DATA_W-1:0] mem [0:DEPTH-1];
  logic [ADDR_W:0]   wbin_q, wbin_next, wgray_q, wgray_next;
  logic [ADDR_W:0]   rbin_q, rbin_next, rgray_q, rgray_next;

  // Thuộc tính ASYNC_REG báo cho công cụ PnR đặt 2 FF đồng bộ sát nhau trên cùng slice
  (* ASYNC_REG = "TRUE" *) logic [ADDR_W:0] rq1_wgray, rq2_wgray;
  (* ASYNC_REG = "TRUE" *) logic [ADDR_W:0] wq1_rgray, wq2_rgray;

  // --- MIỀN GHI (wclk_i) ---
  assign wbin_next  = wbin_q + {{ADDR_W{1'b0}}, (winc_i && !wfull_o)};
  assign wgray_next = (wbin_next >> 1) ^ wbin_next;  // Chuyển nhị phân -> Mã Gray

  // Điều kiện FULL theo mã Gray (Cummings 2002): 2 bit MSB đảo ngược, các bit còn lại bằng nhau
  logic wfull_next;
  assign wfull_next = (wgray_next == {~wq2_rgray[ADDR_W:ADDR_W-1], wq2_rgray[ADDR_W-2:0]});

  always_ff @(posedge wclk_i or negedge wrst_ni) begin
    if (!wrst_ni) begin
      wbin_q    <= '0;
      wgray_q   <= '0;
      wfull_o   <= 1'b0;
      wq1_rgray <= '0;
      wq2_rgray <= '0;
    end else begin
      wbin_q    <= wbin_next;
      wgray_q   <= wgray_next;
      wfull_o   <= wfull_next;
      // Đồng bộ con trỏ đọc (Gray) từ miền rclk sang miền wclk qua 2 tầng FF
      wq1_rgray <= rgray_q;
      wq2_rgray <= wq1_rgray;
      if (winc_i && !wfull_o) begin
        mem[wbin_q[ADDR_W-1:0]] <= wdata_i;
      end
    end
  end

  // --- MIỀN ĐỌC (rclk_i) ---
  assign rbin_next  = rbin_q + {{ADDR_W{1'b0}}, (rinc_i && !rempty_o)};
  assign rgray_next = (rbin_next >> 1) ^ rbin_next;
  assign rdata_o    = mem[rbin_q[ADDR_W-1:0]];

  logic rempty_next;
  assign rempty_next = (rgray_next == rq2_wgray);

  always_ff @(posedge rclk_i or negedge rrst_ni) begin
    if (!rrst_ni) begin
      rbin_q    <= '0;
      rgray_q   <= '0;
      rempty_o  <= 1'b1;
      rq1_wgray <= '0;
      rq2_wgray <= '0;
    end else begin
      rbin_q    <= rbin_next;
      rgray_q   <= rgray_next;
      rempty_o  <= rempty_next;
      // Đồng bộ con trỏ ghi (Gray) từ miền wclk sang miền rclk qua 2 tầng FF
      rq1_wgray <= wgray_q;
      rq2_wgray <= rq1_wgray;
    end
  end
endmodule
```

:::concept Quy tắc Vàng Kiểm chứng CDC: Không bao giờ đồng bộ trực tiếp mạch tổ hợp
Trước khi đưa tín hiệu băng qua miền xung nhịp sang bộ đồng bộ 2-FF, tín hiệu phía nguồn **bắt buộc phải xuất trực tiếp từ đầu ra thanh ghi (`always_ff`)**, không được đi qua bất kỳ cổng logic tổ hợp nào (`&`, `|`, `^`, MUX). Mạch tổ hợp có thể phát sinh xung nhiễu ngắn (**combinational glitch**) do các đường vào đến lệch nhau vài chục picosecond; ở miền đồng bộ glitch sẽ biến mất trước sườn clock, nhưng ở miền bất đồng bộ, Flip-Flop đích có thể bắt trúng đúng đỉnh glitch đó và hiểu nhầm thành một sự kiện hợp lệ!
:::

## 2. Đồng thời Tầng Kiểm chứng: `fork/join`, `mailbox` và `semaphore`

Ở miền kiểm chứng (testbench/UVM), SystemVerilog cung cấp mô hình luồng nhẹ hợp tác (*cooperative coroutines*) chạy trên sự kiện mô phỏng:
- **`fork ... join`**: Chờ **tất cả** tiến trình con hoàn thành (tương đương `Promise.all` / `std::scoped_thread`).
- **`fork ... join_any`**: Tiếp tục ngay khi **một tiến trình con bất kỳ** hoàn thành — thường kết hợp với `disable fork` để cài đặt timeout cho giao thức bus (chú ý phải bọc thêm một tầng `fork ... join` bên ngoài để `disable fork` không vô tình giết nhầm tiến trình anh em không liên quan!).
- **`fork ... join_none`**: Sinh tiến trình nền bất đồng bộ (background monitor/driver) và trả điều khiển ngay lập tức.

Các nguyên thủy đồng bộ hóa tích hợp sẵn gồm **`mailbox #(T)`** (hàng đợi FIFO có giới hạn kích thước, hỗ trợ `put`/`get` chặn và `try_put`/`try_get` không chặn — tương đương Go channel), **`semaphore`** (khóa đếm cấp phát quyền truy cập bus dùng chung qua `get(n)`/`put(n)`), và **`event`** (kích hoạt bằng `->ev`, chờ bằng `@ev` hoặc `wait(ev.triggered)` để tránh race condition khi sự kiện phát sinh trong cùng delta-cycle).

```systemverilog
// Pattern timeout an toàn với guard-fork + mailbox giữa Generator và Driver
task automatic run_bus_with_timeout(
  mailbox #(logic [31:0]) tx_mbx,
  input int unsigned      timeout_ns,
  output bit              timed_out
);
  timed_out = 1'b0;
  // Lớp fork...join bọc ngoài cô lập phạm vi của `disable fork`
  fork : iso_scope
    begin
      fork
        begin : worker_thread
          logic [31:0] word;
          tx_mbx.get(word);            // Chờ chặn tới khi có gói tin trong mailbox
          drive_axi_write(word);       // Tiêu tốn nhiều chu kỳ clock
        end
        begin : watchdog_thread
          #(timeout_ns * 1ns);
          timed_out = 1'b1;
        end
      join_any
      disable fork;                    // Chỉ hủy tiến trình còn lại bên trong iso_scope
    end
  join
endtask
```

## 3. Giao tiếp Native FFI: DPI-C (`svdpi.h`) & Verilator C++ Co-Simulation

Trước SystemVerilog, việc gọi mã C từ Verilog phải đi qua giao diện **PLI/VPI (Verilog Procedural Interface)** cực kỳ rườm rà: mọi lần đọc giá trị thanh ghi phải tra bảng băm theo tên chuỗi phân cấp và cấp phát struct `s_vpi_value`, gây chi phí hàng nghìn chu kỳ CPU cho mỗi lời gọi.

SystemVerilog giải quyết triệt để nút thắt này bằng **DPI-C (Direct Programming Interface — IEEE 1800 §35)**. DPI-C biên dịch trực tiếp lời gọi từ SystemVerilog sang hàm C theo chuẩn **C ABI** của hệ điều hành (`.so` trên Linux, `.dll` trên Windows) mà không cần lớp bọc đăng ký động:
- **`import "DPI-C" pure function`**: Hàm C thuần túy không phụ thuộc trạng thái toàn cục và không gọi ngược về simulator, cho phép trình biên dịch simulator tự do tối ưu hóa hoặc gom gọi.
- **`import "DPI-C" context function/task`**: Hàm C được phép gọi ngược sang hàm SystemVerilog đã **`export "DPI-C"`** (thậm chí một `task` tiêu tốn thời gian clock!).
- **Quy ước ABI dữ liệu (`svdpi.h`)**: Các kiểu 2 trạng thái vô hướng (`byte`, `int`, `longint`, `real`, `chandle`) ánh xạ 1-1 sang `int8_t`, `int32_t`, `int64_t`, `double`, `void*`. Các vector 2 trạng thái (`bit [N-1:0]`) truyền bằng con trỏ `const svBitVecVal*` (mảng `uint32_t`), còn vector 4 trạng thái (`logic [N-1:0]`) truyền bằng `const svLogicVecVal*` chứa đúng cặp trường `uint32_t aval; uint32_t bval;` như đã giải phẫu ở Chương 4.

```systemverilog
// Phía SystemVerilog: Import mô hình tham chiếu vàng AES/CRC từ thư viện C (.so/.dll)
package dpi_ref_pkg;
  // Hàm C thuần: không truy cập context simulator -> overhead gọi tương đương 1 lệnh CALL x86
  import "DPI-C" pure function int unsigned c_crc32_step(
    input int unsigned crc_in,
    input bit [63:0]   data_word,
    input byte unsigned valid_bytes
  );

  // Truyền vector 4-state để mô hình C kiểm tra cả bit X/Z
  import "DPI-C" function void c_check_4state_bus(
    input logic [127:0] bus_val,
    output bit          has_unknown
  );
endpackage
```

```cpp
// Phía C++ (dpi_model.cpp) — biên dịch thành libdpi_model.so hoặc link tĩnh vào Verilator
#include <cstdint>
#include "svdpi.h"

extern "C" {

// Ánh xạ 1-1 C ABI: int unsigned -> uint32_t, bit [63:0] -> const svBitVecVal*
uint32_t c_crc32_step(uint32_t crc_in, const svBitVecVal* data_word, uint8_t valid_bytes) {
    uint64_t word = static_cast<uint64_t>(data_word[0]) |
                    (static_cast<uint64_t>(data_word[1]) << 32);
    uint32_t crc = crc_in;
    for (uint8_t i = 0; i < valid_bytes && i < 8; ++i) {
        crc ^= static_cast<uint8_t>((word >> (i * 8)) & 0xFFu);
        for (int b = 0; b < 8; ++b) {
            crc = (crc & 1u) ? ((crc >> 1) ^ 0xEDB88320u) : (crc >> 1);
        }
    }
    return crc;
}

// Giải mã cấu trúc 4-state svLogicVecVal: bval != 0 nghĩa là tồn tại bit X hoặc Z
void c_check_4state_bus(const svLogicVecVal* bus_val, svBit* has_unknown) {
    uint32_t any_xz = 0;
    for (int chunk = 0; chunk < 4; ++chunk) {  // 128 bit = 4 x 32-bit chunks
        any_xz |= bus_val[chunk].bval;
    }
    *has_unknown = (any_xz != 0u) ? 1 : 0;
}

} // extern "C"
```

```cpp
// Phía Verilator C++ Co-Simulation Harness (sim_main.cpp) — chạy RTL ở tốc độ hàng trăm kHz
#include <memory>
#include "verilated.h"
#include "verilated_fst_c.h"
#include "Vasync_cdc_fifo.h"

int main(int argc, char** argv) {
    auto ctx   = std::make_unique<VerilatedContext>();
    ctx->commandArgs(argc, argv);
    ctx->traceEverOn(true);

    auto dut   = std::make_unique<Vasync_cdc_fifo>(ctx.get());
    auto trace = std::make_unique<VerilatedFstC>();
    dut->trace(trace.get(), 99);
    trace->open("waves/cdc_fifo.fst");

    dut->wrst_ni = 0; dut->rrst_ni = 0;
    dut->wclk_i  = 0; dut->rclk_i  = 0;

    // Mô phỏng hai miền xung nhịp tỷ số không nguyên (wclk: chu kỳ 10, rclk: chu kỳ 14)
    for (uint64_t t = 0; t < 2000; ++t) {
        ctx->time(t);
        if (t == 40) { dut->wrst_ni = 1; dut->rrst_ni = 1; }
        if (t % 5 == 0)  dut->wclk_i = !dut->wclk_i;
        if (t % 7 == 0)  dut->rclk_i = !dut->rclk_i;

        // Lái kích thích ở sườn xuống wclk để đảm bảo setup sạch trước sườn lên
        if (t >= 50 && (t % 10 == 5) && !dut->wfull_o) {
            dut->winc_i  = 1;
            dut->wdata_i = static_cast<uint32_t>(t);
        } else if (t % 10 == 5) {
            dut->winc_i  = 0;
        }
        dut->rinc_i = (!dut->rempty_o);

        dut->eval();              // Đánh giá toàn bộ đồ thị mạch C++ đã sắp xếp topo
        trace->dump(t);
    }

    trace->close();
    dut->final();
    return 0;
}
```

Cặp bài trùng **DPI-C + Verilator C++** cho phép nhóm kiến trúc phần cứng nhúng trực tiếp trình giả lập ISA (như Spike RISC-V ISS hoặc mô hình tham chiếu PyTorch/C++ cho bộ tăng tốc AI) vào trong vòng lặp kiểm chứng RTL ở tốc độ hàng trăm nghìn chu kỳ mỗi giây mà không chịu thuế chuyển ngữ cảnh IPC. Tuy nhiên, bên dưới vị thế thống trị ngành bán dẫn suốt 40 năm ấy là một khối nợ kiến trúc và chi phí hệ sinh thái khổng lồ — chúng ta sẽ mổ xẻ không khoan nhượng trong Chương 6.
