# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Khác với C, Rust hay JVM vốn chỉ ánh xạ xuống một mô hình máy trừu tượng duy nhất (CPU + RAM), mã nguồn SystemVerilog có **hai biên dịch đích (backends) hoàn toàn dị biệt**:
1. **Simulation Runtime (trên CPU x86/ARM)**: thực thi ngữ nghĩa mô phỏng sự kiện rời rạc theo chuẩn IEEE 1800 để kiểm chứng chức năng, với biểu diễn bit 4 trạng thái, hàng đợi sự kiện phân tầng và vùng nhớ Heap có bộ thu gom rác (GC) cho đối tượng UVM.
2. **Synthesis & Physical Implementation Backend (trên Silicon FPGA/ASIC)**: hạ tầng (*lowering*) tập con RTL thành mạng lưới cổng vật lý (LUT, Flip-Flop, Carry Chain, BRAM, DSP), tối ưu diện tích/công suất và ràng buộc chặt bởi định luật vật lý truyền sóng điện từ qua **Phân tích Thời gian Tĩnh (Static Timing Analysis — STA)**.

Hiểu thấu cả hai mô hình thực thi này là ranh giới giữa người "viết code Verilog chạy qua testbench" và kỹ sư kiến trúc phần cứng tạo ra chip đạt tần số (timing closure) trên silicon.

## 1. Stratified Event Queue (IEEE 1800 §4) & Bố cục Bộ nhớ của Simulator

Vì hàng triệu cổng logic trên chip hoạt động **song song tuyệt đối** nhưng CPU chạy simulator lại thực thi tuần tự theo từng luồng, IEEE 1800 định nghĩa một **Hàng đợi Sự kiện Phân tầng (Stratified Event Queue)** chia mỗi mốc thời gian vật lý (*time slot* $t$) thành các vùng thực thi có thứ tự ưu tiên nghiêm ngặt. Nhiều vòng lặp nội tại không tăng thời gian vật lý gọi là **delta-cycles** đảm bảo mạch tổ hợp hội tụ về trạng thái ổn định trước khi chuyển sang bước thời gian kế tiếp.

```text
+=============================================================================+
|                 MỘT TIME SLOT t TRONG IEEE 1800 EVENT QUEUE                 |
+=============================================================================+
|  [1. Preponed]    : Lấy mẫu giá trị ổn định cho SVA & clocking input #1step |
|       |                                                                     |
|       v                                                                     |
|  +---> [2. Active]      : assign, always_comb, Blocking (=), đánh giá RHS   |
|  |         |              của Non-Blocking (<=), $display                   |
|  |         v                                                                |
|  |     [3. Inactive]    : Các lệnh trễ 0 thời gian (#0) — HẠN CHẾ DÙNG      |
|  |         |                                                                |
|  |         v                                                                |
|  |     [4. NBA]         : CẬP NHẬT LHS của Non-Blocking (<=) đồng loạt      |
|  |         |              (nếu kích hoạt lại mạch tổ hợp -> quay về Active) |
|  |         +-------(delta-cycle loop cho miền RTL Design)-------+           |
|  |                                                              |           |
|  |     [5. Observed]    : Đánh giá biểu thức SVA trên giá trị Preponed      |
|  |         |                                                                |
|  |         v                                                                |
|  |     [6. Reactive]    : Thực thi program block & khối testbench           |
|  |     [7. Re-Inactive] : #0 trong miền Reactive                            |
|  |     [8. Re-NBA]      : Cập nhật <= trong miền Reactive (loop về Active)  |
|  +--------------------------------------------------------------------------+
|       | (khi mọi vùng Active..Re-NBA đều rỗng)                              |
|       v                                                                     |
|  [9. Postponed]   : $strobe, $monitor, ghi sóng VCD/FSDB/FST (chỉ đọc)      |
+=============================================================================+
```

Cơ chế hàng đợi phân tầng này giải thích tại sao **race condition** phát sinh: trong cùng vùng **Active**, chuẩn IEEE 1800 cho phép bộ mô phỏng xáo trộn tùy ý thứ tự thực thi giữa các khối `always` đang sẵn sàng. Nếu hai khối `always_ff` cùng kích hoạt ở `posedge clk` mà khối A ghi `x = 1` (Blocking) và khối B đọc `y = x` (Blocking), simulator Synopsys VCS có thể chạy A trước B (`y == 1`), còn Siemens Questa chạy B trước A (`y == 0`) — cả hai đều **hợp chuẩn 100%**! Việc dùng `<=` đẩy thao tác ghi `x` sang vùng **NBA** sau khi mọi khối Active đã đọc xong giá trị cũ của `x`, khôi phục tính tất định tuyệt đối.

Ở tầng bố cục bộ nhớ (Memory Layout) trong RAM máy chủ mô phỏng:
- **Biểu diễn vector 4 trạng thái (4-state Encoding)**: Một biến `logic [31:0]` không chiếm 4 byte như `uint32_t` mà chiếm **8 byte** dưới dạng cặp thanh ghi song song `aval` (value bit) và `bval` (control/unknown bit) theo quy ước chuẩn IEEE 1800 DPI-C:
  - `(bval=0, aval=0)` $\rightarrow$ `0`
  - `(bval=0, aval=1)` $\rightarrow$ `1`
  - `(bval=1, aval=0)` $\rightarrow$ `Z` (trở kháng cao)
  - `(bval=1, aval=1)` $\rightarrow$ `X` (không xác định)
  Cặp bit `(aval, bval)` giúp simulator tính toán phép logic 4 trạng thái cho cả 32 hoặc 64 dây **song song bằng vài lệnh bitwise SIMD/ALU** (bit-parallel evaluation) thay vì duyệt từng bit. Với bus rộng hơn 64 bit (ví dụ `logic [511:0]`), simulator lưu thành mảng các chunk 32-bit hoặc 64-bit liền kề (`svLogicVecVal[16]`), căn chỉnh 8-byte để tối ưu bộ nhớ đệm L1.
- **Stack vs Heap trong Simulation**: Mọi tín hiệu RTL (`module` net/variable) và biến `static` trong `task`/`function` được cấp phát tĩnh trong **instance struct phẳng** (định vị theo cây phân cấp thiết kế lúc elaboration — không có cấp phát động lúc chạy). Ngược lại, các đối tượng `class` UVM, `string`, dynamic array và queue (`[$]`) được cấp phát trên **Heap của simulator**, quản lý bằng **Garbage Collector (GC)** hoặc đếm tham chiếu (reference counting) vì SystemVerilog không có `free()`/`delete` thủ công (chỉ gán handle bằng `null` để thả tham chiếu). Mỗi đối tượng `class` mang object header chứa con trỏ vtable cho phương thức `virtual`, metadata kiểu cho `randomize()` constraint solver, và khóa nội bộ cho đồng bộ hóa.
- **Kiến trúc Cycle-Accurate Compiled Simulation (Verilator)**: Khác với các simulator event-driven (VCS, Xcelium, Icarus) phải duy trì hàng đợi sự kiện động tốn kém, **Verilator** biên dịch toàn bộ đồ thị phụ thuộc RTL ở thời điểm build thành mã C++ tĩnh sắp xếp theo thứ tự topo (*topologically sorted C++ DAG*). Nó mặc định dùng biểu diễn **2-state thuần túy** (`uint8_t`, `uint32_t`, `uint64_t`, `VlWide<N>`) gom vào một `Vtop___024root` struct căn chỉnh cache-line, cho tốc độ mô phỏng nhanh hơn 10–100 lần nhưng đánh đổi bằng việc không mô phỏng được lan truyền `X`/`Z` chi tiết ở mức cổng.

## 2. Pipeline Tổng hợp (Synthesis Lowering): Từ RTL đến Silicon

Khi đưa cùng đoạn mã SystemVerilog vào công cụ tổng hợp (Synopsys Design Compiler, Cadence Genus, Xilinx Vivado, hay Yosys), trình biên dịch không tạo mã máy mà thực hiện **biến đổi đồ thị mạch nhiều pha (Multi-Pass Hardware Lowering)**:

```text
SystemVerilog RTL (.sv)
  |
  +--> [1. Parsing & Elaboration]
  |       - Phân giải package, ghi đè parameter, unroll generate/for loop
  |       - Sinh đồ thị AST phẳng theo từng instance (monomorphization)
  |
  +--> [2. RTL Inference & Generic Netlist (GTECH / RTLIL)]
  |       - always_ff  ---> DFF / DFFE (Flip-Flop có chân Enable & Reset)
  |       - always_comb ---> MUX tree, Adder, Comparator, Priority Encoder
  |       - Unpacked RAM ---> Nhận diện mẫu BRAM / Distributed LUTRAM
  |       - a * b + c  ---> Nhận diện mẫu MAC cho khối DSP48
  |       - FSM enum   ---> Tách máy trạng thái, tái mã hóa (One-Hot / Gray)
  |
  +--> [3. Logic Optimization & Technology Mapping]
  |       - Tối giản Boolean (ABC / Espresso), khử logic thừa (DCE)
  |       - Retiming: dịch chuyển vị trí Flip-Flop qua ranh giới cổng tổ hợp
  |         để cân bằng độ trễ giữa các tầng pipeline
  |       - Ánh xạ sang phần tử đích:
  |           * FPGA: LUT6 + FDRE + CARRY8 + RAMB36E2 + DSP48E2
  |           * ASIC: Standard Cell Library (NAND2_X1, AOI22_X2, DFFR_X1)
  |
  +--> [4. Place & Route (PnR) + Static Timing Analysis (STA)]
          - Đặt vị trí vật lý trên die silicon & đi dây kim loại (Metal 1..15)
          - Tính ký sinh RC (điện trở dây + điện dung ghép) -> ký duyệt timing
```

Một dòng cú pháp tưởng chừng vô hại trong RTL có thể thay đổi chi phí phần cứng **hàng chục lần** nếu phá vỡ mẫu suy luận (inference template) của công cụ tổng hợp. Ví dụ kinh điển nhất là **suy luận Block RAM (BRAM) và DSP**:

```systemverilog
// ĐÚNG CHUẨN TỔNG HỢP BRAM + DSP PIPELINE (đạt > 500 MHz trên FPGA UltraScale+)
module bram_mac_engine #(
  parameter int unsigned DEPTH = 1024,
  parameter int unsigned W     = 18
) (
  input  logic                  clk_i,
  input  logic                  we_i,
  input  logic [$clog2(DEPTH)-1:0] waddr_i,
  input  logic [$clog2(DEPTH)-1:0] raddr_i,
  input  logic signed [W-1:0]   wdata_i,
  input  logic signed [W-1:0]   coeff_i,
  output logic signed [47:0]    acc_o
);
  // Chỉ thị gợi ý synthesizer ánh xạ vào khối BRAM cứng (thay vì 18.432 Flip-Flop!)
  (* ram_style = "block" *)
  logic signed [W-1:0] mem [0:DEPTH-1];

  logic signed [W-1:0]   rdata_q, coeff_q;
  logic signed [2*W-1:0] prod_q;
  logic signed [47:0]    acc_q;

  // QUAN TRỌNG: KHÔNG đặt reset trên mảng `mem`!
  // BRAM vật lý không có chân reset toàn bộ ô nhớ trong 1 chu kỳ;
  // nếu viết `if (!rst_ni) mem <= '0`, tool buộc phải hạ cấp xuống 18.432 Flip-Flop!
  always_ff @(posedge clk_i) begin
    if (we_i) begin
      mem[waddr_i] <= wdata_i;
    end
    rdata_q <= mem[raddr_i];   // Đọc đồng bộ 1 chu kỳ -> khớp cổng đọc BRAM cứng
  end

  // Tầng pipeline 3 nhịp khớp chính xác thanh ghi nội bộ (A/B -> M -> P) của DSP48E2
  always_ff @(posedge clk_i) begin
    coeff_q <= coeff_i;
    prod_q  <= rdata_q * coeff_q;  // Thanh ghi M-reg bên trong DSP slice
    acc_q   <= acc_q + prod_q;     // Thanh ghi P-reg tích lũy 48-bit bên trong DSP
  end

  assign acc_o = acc_q;
endmodule
```

Hãy quan sát hai quy tắc nội tại ẩn sau 25 dòng mã trên:
- Nếu bạn thêm `if (!rst_ni) for (int i=0; i<DEPTH; i++) mem[i] <= '0;` vào mảng `mem`, bộ tổng hợp buộc phải phá vỡ suy luận BRAM vì SRAM phần cứng chỉ truy cập được 1–2 hàng mỗi chu kỳ clock, không thể xóa đồng loạt 1024 hàng trong 1 nhịp; kết quả là khối nhớ phình thành **18.432 D Flip-Flop** và hàng chục nghìn LUT nối dây!
- Nếu bạn không tách `prod_q` và `acc_q` thành hai tầng thanh ghi tuần tự, phép nhân cộng `(rdata * coeff) + acc` sẽ bỏ lỡ thanh ghi ống dẫn M-register tích hợp sẵn bên trong silicon của lát **DSP48**, làm độ trễ đường găng tăng gấp đôi và cắt giảm một nửa tần số tối đa $F_{\max}$.

## 3. Phân tích Thời gian Tĩnh (Static Timing Analysis — STA)

Sau khi mạch được ánh xạ thành Flip-Flop và cổng tổ hợp, công cụ STA không chạy mô phỏng từng tổ hợp dữ liệu mà duyệt toàn bộ đồ thị đường dẫn từ mọi Flip-Flop nguồn (Launch FF) đến mọi Flip-Flop đích (Capture FF) để kiểm tra **hai bất đẳng thức vật lý bắt buộc**:

1. **Ràng buộc Thiết lập (Setup Time Constraint — giới hạn tần số cực đại $F_{\max}$)**: Dữ liệu phát ra từ Launch FF sau sườn xung nhịp $t = 0$ phải kịp truyền qua cổng tổ hợp và dây kim loại, đến chân `D` của Capture FF sớm hơn sườn xung nhịp kế tiếp một khoảng tối thiểu $T_{\text{setup}}$:
$$T_{\text{clk}} + T_{\text{skew}} - T_{\text{uncert}} \ge T_{\text{clk-q}} + T_{\text{comb,max}} + T_{\text{setup}}$$
$$\text{Setup Slack} = (T_{\text{clk}} + T_{\text{skew}} - T_{\text{uncert}} - T_{\text{setup}}) - (T_{\text{clk-q}} + T_{\text{comb,max}}) \ge 0$$

2. **Ràng buộc Giữ ổn định (Hold Time Constraint — không phụ thuộc chu kỳ clock!)**: Dữ liệu *mới* của chu kỳ tiếp theo không được phép chạy quá nhanh qua đường tổ hợp ngắn đến mức ghi đè mất dữ liệu *cũ* tại Capture FF trước khi hết cửa sổ giữ $T_{\text{hold}}$:
$$T_{\text{clk-q,min}} + T_{\text{comb,min}} \ge T_{\text{hold}} + T_{\text{skew}} + T_{\text{uncert}}$$
$$\text{Hold Slack} = (T_{\text{clk-q,min}} + T_{\text{comb,min}}) - (T_{\text{hold}} + T_{\text{skew}} + T_{\text{uncert}}) \ge 0$$

:::concept Tại sao vi phạm Hold Slack nguy hiểm gấp bội Setup Slack?
Khi một con chip ASIC tape-out về phòng lab bị **vi phạm Setup Slack** (ví dụ đường găng chậm hơn dự kiến 50 ps), kỹ sư vẫn có thể cứu chip bằng cách **hạ tần số xung nhịp** (tăng $T_{\text{clk}}$) hoặc tăng điện áp nguồn $V_{DD}$ để transistor chuyển mạch nhanh hơn. Ngược lại, phương trình **Hold Slack hoàn toàn không chứa $T_{\text{clk}}$**! Nếu chip bị vi phạm Hold trên silicon thật, dù bạn có hạ xung nhịp xuống 1 Hz đi nữa, dữ liệu mới vẫn xuyên thủng qua thanh ghi đích ở mọi sườn xung nhịp — **con chip hoàn toàn vô dụng (dead silicon)** và buộc phải bỏ hàng triệu USD sửa mặt nạ quang khắc (metal respin).
:::

Để hướng dẫn công cụ tổng hợp và STA biết biên giới thời gian của thiết kế, kỹ sư viết tệp ràng buộc **SDC (Synopsys Design Constraints)** đi kèm RTL:

```tcl
# Ràng buộc thời gian chuẩn SDC cho khối bram_mac_engine (tần số mục tiêu 500 MHz -> T_clk = 2.0 ns)
create_clock -name sys_clk -period 2.000 [get_ports clk_i]
set_clock_uncertainty -setup 0.080 [get_clocks sys_clk]
set_clock_uncertainty -hold  0.030 [get_clocks sys_clk]

# Đường dẫn đa chu kỳ (Multi-cycle path) nếu một khối cấu hình chậm chỉ đọc sau 2 chu kỳ
set_multicycle_path -setup 2 -from [get_cells u_cfg_reg*] -to [get_cells u_mac*]
set_multicycle_path -hold  1 -from [get_cells u_cfg_reg*] -to [get_cells u_mac*]

# Cắt kiểm tra STA giữa 2 miền xung nhịp bất đồng bộ (phải đi kèm mạch CDC ở Chương 5!)
set_clock_groups -asynchronous -group [get_clocks clk_a] -group [get_clocks clk_b]
```

Toàn bộ các bất đẳng thức STA trên chỉ đúng khi Launch FF và Capture FF thuộc **cùng một miền xung nhịp đồng bộ** (hoặc các miền có tỷ số pha cố định). Ngay khi tín hiệu băng qua biên giới giữa hai nguồn xung nhịp độc lập, lý thuyết STA sụp đổ trước hiện tượng vật lý lượng tử–tương tự mang tên **siêu ổn định (Metastability)** — chủ đề trọng tâm mở đầu cho Chương 5.
