# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Khác với các ngôn ngữ lập trình tuần tự ánh xạ lệnh lên bộ đếm chương trình (PC) của CPU, **Verilog (IEEE 1364)** và hậu duệ hợp nhất của nó là **SystemVerilog (IEEE 1800-2023)** là ngôn ngữ mô tả phần cứng (*Hardware Description Language* — HDL) đồng thời là ngôn ngữ kiểm chứng (*Hardware Verification Language* — HVL). Trong khi các HDL giáo dục mức cổng (như Nand2Tetris HDL chỉ ghép nối từng chip `Nand`, `Not`, `And` thành netlist tĩnh) chỉ diễn tả cấu trúc dây nối, SystemVerilog mô tả cả **mạch mức truyền thanh ghi (RTL — Register-Transfer Level)** có khả năng tổng hợp ra silicon thật lẫn môi trường kiểm chứng hướng đối tượng (OOP) chạy trên bộ mô phỏng sự kiện.

Điểm chuyển dịch tư duy cốt lõi ở mức cú pháp: mọi khai báo trong phần tổng hợp được (*synthesizable RTL*) đều tương ứng trực tiếp với **dây dẫn (wire/net)**, **cổng tổ hợp (combinational gate)** hoặc **phần tử nhớ theo sườn xung nhịp (flip-flop / SRAM)**. Thời gian vật lý và tính đồng thời không phải là thư viện gắn thêm mà là thực thể bậc nhất của ngữ nghĩa ngôn ngữ.

## 1. Hệ kiểu 4 trạng thái vs 2 trạng thái & Net vs Variable

Trong Verilog cổ điển (1995/2001), người thiết kế buộc phải phân biệt hai từ khóa dễ gây nhầm lẫn là `wire` (mạng dây nối truyền tín hiệu liên tục) và `reg` (biến lưu giữ giá trị trong khối `always` — dù thực tế **không nhất thiết** tổng hợp ra thanh ghi flip-flop!). SystemVerilog giải quyết triệt để sự nhập nhằng này bằng kiểu dữ liệu thống nhất `logic`: trình biên dịch tự suy luận `logic` là dây tổ hợp hay thanh ghi dựa trên ngữ cảnh khối `always_comb` hay `always_ff`, đồng thời **cấm tuyệt đối** đa nguồn lái (*multiple drivers*) lên cùng một biến `logic` ngay ở pha biên dịch.

Ngôn ngữ chia toàn bộ kiểu giá trị làm hai họ vật lý:
- **Kiểu 4 trạng thái (4-state)**: `logic`, `reg`, `integer`, `wire`, `tri`. Mỗi bit mang một trong bốn giá trị: `0` (mức thấp), `1` (mức cao), `X` (chưa xác định / xung đột bus), và `Z` (trở kháng cao / mạch hở tri-state). Kiểu 4 trạng thái là **bắt buộc cho RTL** để bộ mô phỏng phát hiện lỗi chưa reset (lan truyền `X`) và lỗi tranh chấp bus.
- **Kiểu 2 trạng thái (2-state)**: `bit`, `byte` (8-bit có dấu), `shortint` (16-bit), `int` (32-bit), `longint` (64-bit). Mỗi bit chỉ có `0` hoặc `1`, khởi tạo mặc định là `0` thay vì `X`. Kiểu 2 trạng thái giúp tăng tốc bộ mô phỏng testbench và giao tiếp trực tiếp với C/C++ (DPI-C), nhưng **cấm dùng làm tín hiệu RTL** vì nó che giấu lỗi chưa reset bằng số `0` giả tạo.

Khi khai báo hằng số hoặc tham số tĩnh cho mạch, SystemVerilog cung cấp `parameter` (có thể ghi đè khi khởi tạo module — tương đương *const generics* ở thời điểm elaboration), `localparam` (hằng số nội bộ không thể ghi đè từ ngoài), và `const` (biến chỉ đọc trong kiểm chứng). Quy tắc số học vector cực kỳ chặt chẽ: độ rộng bit (*bit-width*) quyết định trực tiếp số lượng dây đồng vật lý, và quy tắc *context-determined* vs *self-determined* expression xác định phép cộng có bị cắt tràn bit nhớ (carry) hay không.

```systemverilog
`default_nettype none  // Cấm tự sinh wire 1-bit ngầm khi gõ sai tên tín hiệu

package alu_types_pkg;
  // Kiểu liệt kê định rõ độ rộng bit & kiểu cơ sở 4-state
  typedef enum logic [2:0] {
    OP_ADD = 3'b000,
    OP_SUB = 3'b001,
    OP_AND = 3'b010,
    OP_OR  = 3'b011,
    OP_XOR = 3'b100,
    OP_SLT = 3'b101
  } alu_op_e;

  // Packed struct: các trường xếp liền kề thành một vector phẳng duy nhất (MSB -> LSB)
  // Tổng bề rộng chính xác: 1 + 3 + 32 + 32 = 68 bit -> tổng hợp thành 1 bus 68 dây
  typedef struct packed {
    logic        valid;
    alu_op_e     op;
    logic [31:0] src_a;
    logic [31:0] src_b;
  } alu_req_t;

  // Packed union: nhiều cách nhìn bit-level trên cùng tập dây vật lý (cùng độ rộng)
  typedef union packed {
    logic [31:0] raw;
    struct packed {
      logic        sign;
      logic [7:0]  exp;
      logic [22:0] frac;
    } f32;
  } word32_u;
endpackage
```

:::concept Packed vs Unpacked: Ranh giới Vật lý của Mảng trong Silicon
Trong SystemVerilog, vị trí của cặp ngoặc vuông `[N-1:0]` so với tên biến không phải chuyện thẩm mỹ mà là chỉ thị bố cục phần cứng:
- **Packed dimension** (đặt **trước** tên biến, ví dụ `logic [3:0][7:0] word;`): toàn bộ 32 bit là một vector nguyên khối liên tục, cho phép thực hiện phép toán số học (`+`, `-`), phép dịch bit (`<<`), và gán slice tùy ý (`word[31:16]`). Công cụ tổng hợp ánh xạ trực tiếp sang bus dây song song hoặc băng thanh ghi ghép nối.
- **Unpacked dimension** (đặt **sau** tên biến, ví dụ `logic [31:0] mem [0:1023];`): mảng các phần tử độc lập đánh chỉ số theo địa chỉ. Không thể cộng trực tiếp hai mảng unpacked; công cụ tổng hợp nhận diện mẫu đọc/ghi đồng bộ trên mảng unpacked để suy luận thành **Block RAM (BRAM)** hoặc **Register File** thay vì đốt hàng chục nghìn Flip-Flop rời rạc.
:::

## 2. Vector, Slice, Indexed Part-Select và Phép ghép Bit

Khác với chuỗi ký tự trong ngôn ngữ phần mềm, đơn vị thao tác cơ bản trong RTL là **bit-vector**. SystemVerilog quy định cú pháp hằng số theo mẫu `<width>'<signed?><radix><value>`, ví dụ `16'hCAFE`, `8'sd-5` (8-bit có dấu), hoặc gán điền toàn bộ độ rộng không phụ thuộc kích thước như `'0`, `'1`, `'x`, `'z` (cực kỳ quan trọng trong RTL tham số hóa để tránh cảnh báo lệch độ rộng bit).

Các phép toán thao tác dây phần cứng đều có chi phí cổng bằng **0** khi kích thước là hằng số (chỉ là định tuyến lại dây đồng — *zero-cost wiring*):
- **Nối dây (Concatenation)**: `{a, b[3:0], 2'b01}` gom các bus rời thành một bus lớn.
- **Nhân bản (Replication)**: `{4{sign_bit}}` hoặc `{{24{imm[7]}}, imm}` dùng cho mở rộng dấu (*sign extension*).
- **Indexed Part-Select**: Trong Verilog cũ, `bus[idx+7 : idx]` bị lỗi biên dịch vì cả hai biên phải là hằng số. Cú pháp `bus[idx +: 8]` (lấy 8 bit tăng dần từ `idx`) và `bus[idx -: 8]` (lấy 8 bit giảm dần từ `idx`) cho phép tách slice động có độ rộng cố định, tổng hợp sạch thành bộ đa hợp (MUX).
- **Streaming operator**: `{<<8{data_32}}` đảo ngược thứ tự byte (endianness swap) chỉ bằng một biểu thức mà không cần vòng lặp tường minh.

Ở mảng kiểm chứng (không tổng hợp), SystemVerilog bổ sung đầy đủ collection động của ngôn ngữ cấp cao: `string` (chuỗi độ dài động), **dynamic array** (`int dyn[]`), **associative array** (`bit [63:0] sparse_mem[logic [31:0]]` — cực hữu ích để mô phỏng không gian địa chỉ 64-bit thưa mà không tốn RAM thực), và **queue** (`pkt_t tx_q[$]` với các phương thức `push_back`, `pop_front`, `find_first_index`).

## 3. Luồng Điều khiển: Không phải Rẽ nhánh CPU mà là Mạch Đa hợp (MUX)

Trong phần mềm, `if/else` và `case` tạo lệnh nhảy điều kiện. Trong khối tổ hợp RTL (`always_comb`), mỗi nhánh `if/else` tổng hợp thành chuỗi bộ đa hợp có thứ tự ưu tiên (*priority encoder / cascaded MUX*), còn `case` tổng hợp thành bộ đa hợp song song cân bằng (*parallel MUX*) giúp rút ngắn đường găng độ trễ (*critical path*).

SystemVerilog đưa vào hai từ khóa kiểm định ý định cho rẽ nhánh:
- `unique case (sel)` / `unique if`: khẳng định với cả trình mô phỏng lẫn công cụ tổng hợp rằng các điều kiện là **đôi một loại trừ** và **bao phủ đầy đủ**. Nếu lúc mô phỏng hai nhánh cùng đúng hoặc không có nhánh nào khớp, simulator lập tức báo lỗi runtime; còn synthesizer có quyền tối ưu thành mạch song song không cần logic ưu tiên.
- `priority case (sel)`: cho phép các điều kiện chồng lấn theo thứ tự từ trên xuống, nhưng bắt buộc ít nhất một nhánh phải khớp.

Các vòng lặp `for` trong `always_comb`/`always_ff` **bắt buộc có số vòng lặp tĩnh tại thời điểm tổng hợp** (static bounds) vì synthesizer sẽ **trải phẳng hoàn toàn (unroll)** vòng lặp thành phần cứng song song nhân bản. Bên ngoài khối `always`, khối `generate for` và `generate if` đóng vai trò **siêu lập trình cấu trúc (structural metaprogramming)**, cho phép sinh động mảng module con hoặc chọn kiến trúc phần cứng theo tham số.

```systemverilog
module barrel_alu_stage #(
  parameter int unsigned DATA_W = 32,
  parameter int unsigned LANES  = 4
) (
  input  logic [LANES-1:0][DATA_W-1:0] a_i,
  input  logic [LANES-1:0][DATA_W-1:0] b_i,
  input  alu_types_pkg::alu_op_e       op_i,
  input  logic [$clog2(DATA_W)-1:0]    shamt_i,
  output logic [LANES-1:0][DATA_W-1:0] res_o,
  output logic [LANES-1:0]             zero_o
);
  import alu_types_pkg::*;

  // Hàm tổ hợp thuần (automatic): không có trạng thái tĩnh chia sẻ giữa các lời gọi
  function automatic logic [DATA_W-1:0] rot_right(
    input logic [DATA_W-1:0] val,
    input logic [$clog2(DATA_W)-1:0] sh
  );
    logic [2*DATA_W-1:0] doubled;
    doubled   = {val, val};
    rot_right = doubled[sh +: DATA_W]; // Indexed part-select -> MUX phẳng
  endfunction

  // Structural metaprogramming: nhân bản LANES đơn vị xử lý song song vật lý
  for (genvar g = 0; g < LANES; g++) begin : gen_lane
    always_comb begin
      // Gán mặc định ở đầu khối: triệt tiêu hoàn toàn nguy cơ suy luận Latch
      res_o[g] = '0;

      unique case (op_i)
        OP_ADD:  res_o[g] = a_i[g] + b_i[g];
        OP_SUB:  res_o[g] = a_i[g] - b_i[g];
        OP_AND:  res_o[g] = a_i[g] & b_i[g];
        OP_OR:   res_o[g] = a_i[g] | b_i[g];
        OP_XOR:  res_o[g] = a_i[g] ^ b_i[g];
        OP_SLT:  res_o[g] = ($signed(a_i[g]) < $signed(b_i[g])) ? DATA_W'(1) : '0;
        default: res_o[g] = rot_right(a_i[g], shamt_i);
      endcase

      // Phép rút gọn NOR (unary reduction operator): 1 cổng NOR rộng DATA_W bit
      zero_o[g] = ~(|res_o[g]);
    end
  end
endmodule
```

## 4. Function, Task, Parameterized Generics và Sự tách biệt Synthesizable vs Verification

SystemVerilog phân biệt rạch ròi giữa `function` và `task`:
- **`function`**: thực thi trong **0 đơn vị thời gian mô phỏng**, không được chứa bộ điều khiển thời gian (`#delay`, `@(posedge clk)`, `wait`). Một `function automatic` thuần túy hoàn toàn tổng hợp được thành tổ hợp cổng logic (tương đương inline expansion).
- **`task`**: có thể tiêu tốn thời gian mô phỏng (chờ xung clock, lái giao thức bus nhiều chu kỳ), do đó **chỉ dùng trong kiểm chứng (testbench)**, không tổng hợp ra RTL.

Cần đặc biệt lưu ý từ khóa `automatic`: theo lịch sử từ Verilog-1995, mọi biến cục bộ trong `function`/`task` khai báo trong `module` có vòng đời **`static`** (tồn tại duy nhất một bản sao dùng chung trong bộ nhớ simulator!). Nếu hai luồng mô phỏng đồng thời gọi cùng một `task` không có `automatic`, chúng sẽ ghi đè biến cục bộ của nhau gây lỗi race bí ẩn. Chuẩn công nghiệp hiện đại quy định luôn dùng `function automatic` và `task automatic` (hoặc khai báo `module automatic`).

Về tính tổng quát hóa (generics):
1. **Ở tầng RTL**: cơ chế duy nhất là **Parameterized Modules** với cả *value parameter* (`parameter int WIDTH = 64`) và *type parameter* (`parameter type T = logic [31:0]`). Khi biên dịch, công cụ thực hiện **elaboration** (tương đương monomorphization trong Rust/C++): mỗi tổ hợp tham số tạo ra một bản thể phần cứng độc lập với diện tích silicon riêng.
2. **Ở tầng Verification (UVM)**: SystemVerilog hỗ trợ đầy đủ lớp OOP (`class`), đa hình động (`virtual function`), kế thừa đơn, interface class (giống Java `interface`), và **parameterized classes** (`class uvm_driver #(type REQ = uvm_sequence_item)`). Lưu ý rằng SystemVerilog **không có closure/lambda bậc nhất** như Rust hay Python; các callback kiểm chứng phải thực hiện qua kế thừa phương thức ảo hoặc functor class.

```systemverilog
// Parameterized RTL FIFO header + Type Parameter (monomorphized khi elaboration)
module sync_fifo #(
  parameter type         ENTRY_T = logic [31:0],
  parameter int unsigned DEPTH   = 16,
  localparam int unsigned PTR_W  = $clog2(DEPTH)
) (
  input  logic   clk_i,
  input  logic   rst_ni,      // Active-low synchronous/asynchronous reset
  input  logic   push_i,
  input  ENTRY_T wdata_i,
  output logic   full_o,
  input  logic   pop_i,
  output ENTRY_T rdata_o,
  output logic   empty_o
);
  // Kiểm tra bất biến tham số ngay pha elaboration (compile-time static assert)
  if ((DEPTH & (DEPTH - 1)) != 0 || DEPTH < 2) begin : gen_err
    $error("sync_fifo: DEPTH (%0d) must be a power of 2 >= 2", DEPTH);
  end

  ENTRY_T mem [DEPTH];                       // Unpacked array -> Distributed RAM / BRAM
  logic [PTR_W:0] wr_ptr_q, rd_ptr_q;        // Dư 1 bit MSB để phân biệt full vs empty

  assign full_o  = (wr_ptr_q[PTR_W] != rd_ptr_q[PTR_W]) &&
                   (wr_ptr_q[PTR_W-1:0] == rd_ptr_q[PTR_W-1:0]);
  assign empty_o = (wr_ptr_q == rd_ptr_q);
  assign rdata_o = mem[rd_ptr_q[PTR_W-1:0]];

  always_ff @(posedge clk_i or negedge rst_ni) begin
    if (!rst_ni) begin
      wr_ptr_q <= '0;
      rd_ptr_q <= '0;
    end else begin
      if (push_i && !full_o) begin
        mem[wr_ptr_q[PTR_W-1:0]] <= wdata_i;
        wr_ptr_q                 <= wr_ptr_q + 1'b1;
      end
      if (pop_i && !empty_o) begin
        rd_ptr_q <= rd_ptr_q + 1'b1;
      end
    end
  end
endmodule
```

Đoạn mã `sync_fifo` trên gói gọn toàn bộ tinh hoa cú pháp cốt lõi của SystemVerilog hiện đại: `parameter type` cho phép chứa bất kỳ `packed struct` giao thức nào (ví dụ `alu_req_t`), hậu tố đặt tên quy ước (`_i` input, `_o` output, `_ni` active-low input, `_q` flip-flop output, `_d` next-state combinational), kiểm tra tham số ở pha elaboration bằng `` `$error` ``, sử dụng con trỏ dư 1 bit MSB để phân biệt trạng thái đầy/rỗng mà không lãng phí ô nhớ, và tách bạch rõ ràng mạch tổ hợp (`assign`) với phần tử nhớ đồng bộ (`always_ff` dùng phép gán `<=`). Từ nền tảng cú pháp này, chương tiếp theo sẽ giải phẫu những đặc trưng làm nên bản sắc không thể thay thế của SystemVerilog trong thiết kế chip hiện đại.
