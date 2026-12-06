# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Sức mạnh — đồng thời là nguyên nhân của hầu hết các sai lầm nghiêm trọng nhất trong thiết kế vi mạch — của Verilog và SystemVerilog nằm ở một tập nhỏ các cấu trúc ngôn ngữ đặc thù không tồn tại trong ngôn ngữ lập trình phần mềm: bộ ba khối thủ tục tường minh (`always_ff`, `always_comb`, `always_latch`), phép gán khóa (`=`) đối lập phép gán không khóa (`<=`), giao diện đóng gói có định hướng (`interface`/`modport`), và hệ sinh thái kiểm chứng tích hợp ngay trong cùng một ngôn ngữ (**SystemVerilog Assertions — SVA** và **Constrained-Random Verification / UVM**).

## 1. Bộ ba `always_ff` / `always_comb` / `always_latch` & Chiến trường `=` vs `<=`

Trong Verilog-1995/2001, mọi loại mạch đều dùng chung một từ khóa `always @(...)`. Nếu người viết quên một tín hiệu trong danh sách nhạy cảm (*sensitivity list*) như `always @(a or b)` khi thân khối có đọc `c`, trình mô phỏng sẽ **không kích hoạt lại khối** khi `c` đổi, nhưng công cụ tổng hợp (synthesizer) lại **phớt lờ danh sách nhạy cảm** và tạo ra cổng thật nối với `c` — dẫn đến thảm họa **simulation-synthesis mismatch** (mô phỏng qua 100%, chip đúc ra chết cứng).

SystemVerilog (IEEE 1800) thay thế `always` bằng ba khối mang ngữ nghĩa ý định phần cứng bắt buộc, được cả linter, simulator và synthesizer kiểm chứng:
1. **`always_comb`**: Tự động suy luận danh sách nhạy cảm bao gồm cả tín hiệu bên trong các `function` được gọi, tự thực thi một lần ở thời điểm $t = 0$ để đồng bộ trạng thái khởi tạo, **cấm đa nguồn lái**, và **phát cảnh báo/lỗi ngay lập tức nếu tồn tại đường dẫn không gán giá trị** (tránh sinh Latch ngoài ý muốn). Quy tắc vàng: chỉ dùng phép gán **Blocking (`=`)**.
2. **`always_ff @(posedge clk or negedge rst_n)`**: Khẳng định khối chỉ chứa phần tử nhớ kích hoạt theo sườn xung nhịp (D Flip-Flop). Công cụ kiểm tra chặt rằng không có biến nào bị đọc trước khi cập nhật theo kiểu tổ hợp sai lệch, và xác minh mẫu reset. Quy tắc vàng: chỉ dùng phép gán **Non-Blocking (`<=`)**.
3. **`always_latch`**: Chỉ dùng khi kỹ sư thực sự chủ đích thiết kế chốt mức (level-sensitive latch — ví dụ trong mạch clock gating ICG hoặc tối ưu mật độ cực đoan của CPU tùy biến).

Tại sao **`=` (Blocking)** và **`<=` (Non-Blocking)** lại mang tính sống còn? Hãy xét một thanh ghi dịch (shift register) 2 tầng `q1 -> q2` chạy cùng xung `clk`:
- Nếu dùng `=` (Blocking): `q1 = d; q2 = q1;` trong cùng một `always_ff` sẽ cập nhật `q1` ngay lập tức ở vùng Active, rồi `q2` đọc ngay giá trị mới của `q1` — mạch tổng hợp sụp đổ từ 2 tầng flip-flop thành **1 tầng duy nhất** (hai FF nối song song cùng nhận `d`). Tệ hơn nữa, nếu hai khối `always_ff` tách biệt cùng chạy ở `posedge clk` và dùng `=`, thứ tự thực thi giữa hai khối là **bất định (non-deterministic)** theo chuẩn IEEE 1800 — tạo ra điều kiện đua (*race condition*) chỉ tái hiện khi đổi simulator!
- Khi dùng `<=` (Non-Blocking): ở vùng Active của sườn `posedge clk`, simulator chỉ **định giá toàn bộ vế phải (RHS)** của mọi câu lệnh `<=` trên toàn chip bằng giá trị cũ trước sườn xung nhịp, rồi xếp lịch ghi vào vế trái (LHS) ở vùng **NBA (Non-Blocking Assignment)** muộn hơn trong cùng delta-cycle. Nhờ đó, `q2 <= q1` luôn nhận giá trị `q1` của chu kỳ trước, bất kể thứ tự khai báo khối hay thứ tự dòng lệnh giữa các module.

```systemverilog
// Idiom chuẩn 2-always FSM (Moore/Mealy sạch): tách rạch ròi state register và next-state logic
module axi_lite_fsm (
  input  logic clk_i,
  input  logic rst_ni,
  input  logic awvalid_i,
  input  logic wvalid_i,
  input  logic bready_i,
  output logic awready_o,
  output logic wready_o,
  output logic bvalid_o,
  output logic wr_en_o
);
  typedef enum logic [1:0] {
    ST_IDLE = 2'b00,
    ST_WAIT_W = 2'b01,
    ST_RESP = 2'b10
  } state_e;

  state_e state_q, state_d;

  // Khối 1: Thanh ghi trạng thái tuần tự — CHỈ dùng Non-Blocking (<=)
  always_ff @(posedge clk_i or negedge rst_ni) begin
    if (!rst_ni) begin
      state_q <= ST_IDLE;
    end else begin
      state_q <= state_d;
    end
  end

  // Khối 2: Logic chuyển trạng thái & đầu ra tổ hợp — CHỈ dùng Blocking (=)
  always_comb begin
    // Gán mặc định toàn bộ đầu ra trước khi rẽ nhánh -> zero latch guarantee
    state_d   = state_q;
    awready_o = 1'b0;
    wready_o  = 1'b0;
    bvalid_o  = 1'b0;
    wr_en_o   = 1'b0;

    unique case (state_q)
      ST_IDLE: begin
        awready_o = 1'b1;
        if (awvalid_i && wvalid_i) begin
          wready_o = 1'b1;
          wr_en_o  = 1'b1;
          state_d  = ST_RESP;
        end else if (awvalid_i) begin
          state_d  = ST_WAIT_W;
        end
      end

      ST_WAIT_W: begin
        wready_o = 1'b1;
        if (wvalid_i) begin
          wr_en_o = 1'b1;
          state_d = ST_RESP;
        end
      end

      ST_RESP: begin
        bvalid_o = 1'b1;
        if (bready_i) begin
          state_d = ST_IDLE;
        end
      end

      default: state_d = ST_IDLE; // Phục hồi an toàn nếu rơi vào trạng thái 2'b11 / X
    endcase
  end
endmodule
```

## 2. `interface`, `modport` và Đóng gói Giao thức Bus

Trong thiết kế SoC thực tế, một giao thức như AXI4 đầy đủ có trên 50 tín hiệu chia thành 5 kênh (`AW`, `W`, `B`, `AR`, `R`). Nếu kết nối theo kiểu Verilog cũ bằng danh sách cổng rời rạc xuyên qua 6 tầng phân cấp module, chỉ một thay đổi độ rộng `ID_WIDTH` sẽ kéo theo việc sửa hàng trăm dòng nối dây thủ công dễ nhầm chiều `input`/`output`.

SystemVerilog đưa ra **`interface`** — một thực thể bậc nhất đóng gói toàn bộ bó dây tín hiệu, tham số cấu hình, hàm tiện ích, và thậm chí cả **assertions kiểm tra giao thức (SVA)** đi kèm ngay trên dây bus. Cơ chế **`modport`** định nghĩa các "góc nhìn hướng tín hiệu" khác nhau (ví dụ `manager`, `subordinate`, `monitor`) trên cùng một `interface`, giúp compiler bắt lỗi nối nhầm hai đầu `output` đâm vào nhau ngay tại pha elaboration. Trong kiểm chứng, `interface` còn chứa `clocking block` để khai báo skew mẫu tín hiệu (`input #1step; output #1ns;`), loại bỏ hoàn toàn race condition giữa testbench và DUT (*Design Under Test*).

```systemverilog
interface axis_if #(
  parameter int unsigned DATA_W = 64,
  parameter int unsigned USER_W = 4
) (
  input logic aclk,
  input logic aresetn
);
  logic                tvalid;
  logic                tready;
  logic [DATA_W-1:0]   tdata;
  logic [DATA_W/8-1:0] tkeep;
  logic                tlast;
  logic [USER_W-1:0]   tuser;

  // Hướng tín hiệu cho phía phát (Source / Manager)
  modport src (
    input  aclk, aresetn, tready,
    output tvalid, tdata, tkeep, tlast, tuser
  );

  // Hướng tín hiệu cho phía nhận (Sink / Subordinate)
  modport snk (
    input  aclk, aresetn, tvalid, tdata, tkeep, tlast, tuser,
    output tready
  );

  // Hướng chỉ đọc cho trình theo dõi (Monitor) & Formal Checker
  modport mon (
    input  aclk, aresetn, tvalid, tready, tdata, tkeep, tlast, tuser
  );

  // Clocking block dành riêng cho testbench (synthesis tự động bỏ qua)
  // synthesis translate_off
  clocking cb @(posedge aclk);
    default input #1step output #1ns;
    input  tvalid, tready, tdata, tkeep, tlast, tuser;
  endclocking

  // SVA gắn trực tiếp trên interface: MỌI kết nối AXI-Stream đều tự được kiểm chứng!
  // Quy tắc AXI-Stream: một khi tvalid=1 mà tready=0, tvalid và payload KHÔNG ĐƯỢC đổi
  property p_valid_stable_until_ready;
    @(posedge aclk) disable iff (!aresetn)
      (tvalid && !tready) |=> (tvalid && $stable(tdata) && $stable(tlast));
  endproperty

  assert_valid_stable: assert property (p_valid_stable_until_ready)
    else $error("[AXIS] Protocol violation: payload/tvalid changed while stalled!");
  // synthesis translate_on
endinterface
```

:::concept Ngữ nghĩa Thời gian của SystemVerilog Assertions (SVA)
SVA là một ngôn ngữ logic thời gian tuyến tính (Linear Temporal Logic — LTL) tích hợp thẳng vào SystemVerilog, thực thi được trên cả **mô phỏng động** lẫn **chứng minh hình thức (Formal Verification)** như JasperGold, VC Formal hay SymbiYosys:
- **Toán tử kéo theo chồng lấn (`|->`)**: Nếu tiền đề (*antecedent*) đúng ở chu kỳ $t$, hậu đề (*consequent*) bắt buộc đúng ngay tại **cùng chu kỳ $t$**.
- **Toán tử kéo theo trễ 1 chu kỳ (`|=>`)**: Nếu tiền đề đúng ở chu kỳ $t$, hậu đề bắt buộc đúng ở chu kỳ $t+1$ (tương đương `|-> ##1`).
- **Hàm lấy mẫu quá khứ**: `` `$rose(sig)` `` (sườn lên `0->1`), `` `$fell(sig)` `` (sườn xuống `1->0`), `` `$stable(sig)` `` (giá trị bằng chu kỳ trước), `` `$past(expr, N)` `` (giá trị cách đây $N$ chu kỳ). Toàn bộ SVA đồng thời lấy mẫu ở vùng **Preponed** (giá trị ổn định ngay trước sườn xung nhịp) và đánh giá ở vùng **Observed** để miễn nhiễm với race condition của khối RTL.
:::

## 3. UVM, Constrained-Random Verification & Functional Coverage

Trong công nghiệp bán dẫn, chi phí và nhân lực **kiểm chứng (Verification)** thường chiếm 60–70% tổng ngân sách tape-out một con chip ASIC. Viết test định hướng (*directed test*) bằng tay không thể bao phủ không gian trạng thái $2^{1000}$ của một bộ xử lý out-of-order hay bộ điều khiển PCIe. Đó là lý do IEEE 1800 hợp nhất HVL trực tiếp vào ngôn ngữ qua ba trụ cột:

1. **Constrained-Random Stimulus**: Từ khóa `rand` (ngẫu nhiên có lặp) và `randc` (ngẫu nhiên hoán vị không lặp cho đến khi hết vòng) kết hợp với khối `constraint` khai báo các bất đẳng thức đại số. Khi gọi `.randomize()`, **bộ giải ràng buộc (SMT/BDD Constraint Solver)** tích hợp sẵn trong runtime simulator sẽ sinh tổ hợp gói tin hợp lệ phân bố đều qua các góc biên hiểm hóc (*corner cases*).
2. **Functional Coverage (`covergroup` / `coverpoint` / `cross`)**: Không giống *line/branch coverage* của phần mềm, phần cứng đòi hỏi **tích Descartes giữa các kịch bản** — ví dụ: "đã từng xảy ra đồng thời tình huống FIFO đầy + nhận lệnh burst dài nhất + có backpressure trên kênh ghi + ngắt ngoại vi rơi đúng chu kỳ cuối chưa?".
3. **UVM (Universal Verification Methodology — IEEE 1800.2)**: Kiến trúc thư viện hướng đối tượng chuẩn hóa cho SystemVerilog gồm `uvm_sequence_item`, `uvm_sequencer`, `uvm_driver`, `uvm_monitor`, `uvm_scoreboard` và `uvm_config_db` (một dạng Dependency Injection phân cấp theo đường dẫn chuỗi).

```systemverilog
// Khung giao dịch Constrained-Random & Functional Coverage (Verification Layer)
class dma_txn;
  rand logic [31:0] base_addr;
  rand logic [11:0] burst_len;   // Số beat (1..256)
  rand bit          is_write;
  rand int unsigned stall_cycles;

  // Ràng buộc cứng (Hard constraints) — giải bằng SMT/BDD solver lúc runtime
  constraint c_aligned_4k {
    base_addr[2:0] == 3'b000;                          // Căn chỉnh 8-byte
    burst_len inside {[1:256]};
    // Không vượt ranh giới trang 4KB (quy định bắt buộc của AXI4)
    ((base_addr & 32'h0FFF) + (burst_len * 8)) <= 4096;
  }

  // Phân bố trọng số (Distribution) đẩy mạnh vào các giá trị biên
  constraint c_stall_dist {
    stall_cycles dist { 0 := 50, [1:4] := 35, [5:16] := 15 };
  }

  // Soft constraint: có thể bị ghi đè khi gọi txn.randomize() with { ... }
  constraint c_default_dir {
    soft is_write == 1'b1;
  }

  // Functional Coverage: đo mật độ khám phá không gian góc biên
  covergroup cg_dma;
    cp_dir: coverpoint is_write;
    cp_len: coverpoint burst_len {
      bins single   = {1};
      bins short_b  = {[2:15]};
      bins mid_b    = {[16:128]};
      bins max_b    = {256};
    }
    cp_boundary: coverpoint ((base_addr & 32'h0FFF) + (burst_len * 8) == 4096) {
      bins hit_4k_edge = {1'b1};
    }
    // Tích chéo bắt buộc: phải kiểm chứng đủ mọi kích thước burst cho cả Đọc & Ghi
    cx_dir_len: cross cp_dir, cp_len;
  endgroup

  function new();
    cg_dma = new();
  endfunction

  function void post_randomize();
    cg_dma.sample();
  endfunction
endclass
```

Sự tồn tại song song của hai "thế giới" trong cùng một ngôn ngữ — tập con RTL tổng hợp cực kỳ khắc khe bên cạnh tập con OOP/SMT/SVA kiểm chứng đồ sộ — tạo nên vị thế độc tôn của SystemVerilog trong ngành thiết kế chip, đồng thời gieo mầm cho độ phức tạp khổng lồ của trình biên dịch và hệ sinh thái công cụ mà chúng ta sẽ phân tích ở Chương 3.
