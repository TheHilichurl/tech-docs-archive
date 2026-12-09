# Chương 0: Cẩm nang Cú pháp Thực tế Verilog & SystemVerilog — Từ Số 0 đến Tự viết Chương trình

Nếu bạn quen viết Python, JavaScript hay C, điểm khác biệt lớn nhất khi chạm vào **Verilog** (`.v`, chuẩn IEEE 1364-2001/2005) và **SystemVerilog** (`.sv`, bản nâng cấp hiện đại chuẩn IEEE 1800-2023) là: mã bạn viết không chỉ là danh sách lệnh chạy tuần tự từ trên xuống dưới. Trong một dự án phần cứng, bạn thường viết hai phần song song: **mạch phần cứng (`module`)** mô tả các dây dẫn và cổng logic hoạt động đồng thời, và **chương trình kiểm thử (testbench)** chạy mô phỏng trên máy tính để bơm dữ liệu thử nghiệm và in kết quả ra màn hình.

Chương 0 này giúp bạn nắm chắc từng từ khóa, dấu câu và cấu trúc viết mã thực tế để đọc hiểu ngay và tự tay chạy chương trình hoàn chỉnh trên máy trước khi bước vào lý thuyết kiến trúc silicon ở các chương sau.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Mọi chương trình Verilog hay SystemVerilog đều phải nằm trong khối `module ... endmodule` (không có hàm `main()` tự do bên ngoài như C hay Rust). Để chạy thử ngay trên máy tính mà chưa cần mạch nạp FPGA, ta tạo một module testbench không có cổng dây, đặt các câu lệnh chạy thử vào khối `initial begin ... end`, và kết thúc bằng lời gọi `$finish`.

Hãy lưu đoạn mã dưới đây thành tệp `hello_io.sv`:

```systemverilog
`timescale 1ns/1ps  // Đơn vị thời gian là 1ns, độ chi tiết nhỏ nhất là 1ps

/* Comment nhiều dòng:
   Module testbench tối thiểu để chạy thử ngay với đầu vào dòng lệnh và in log */
module hello_io;
  int    user_id = 7;        // Biến số nguyên 32-bit, khởi tạo mặc định bằng 7
  string label   = "RTL";    // Biến chuỗi (tính năng của SystemVerilog)

  initial begin              // Bắt đầu chạy tuần tự một lần tại thời điểm t = 0
    // Đọc tham số truyền từ dòng lệnh khi chạy mô phỏng (ví dụ: +ID=42)
    if ($value$plusargs("ID=%d", user_id)) begin
      $display("Nhan ID tu dong lenh: %0d", user_id);
    end

    #5;  // Tạm dừng 5 đơn vị thời gian mô phỏng (5ns)

    // In ra màn hình kèm xuống dòng tự động (%0d: số gọn, %b: nhị phân, %0t: thời gian)
    $display("[%0t ns] Xin chao %s! ID=%0d (4-bit cuoi: %b)",
             $time, label, user_id, user_id[3:0]);

    $write("In khong xuong dong... ");
    $display("Hoan tat!");
    $finish;  // Bắt buộc gọi để kết thúc phiên mô phỏng
  end
endmodule
```

**Giải thích từng thành phần quan trọng cho người mới:**
- `` `timescale 1ns/1ps ``: Chỉ thị cho trình mô phỏng biết câu lệnh `#5;` nghĩa là chờ **5 nanosecond**, với độ chính xác bước nhảy tới 1 picosecond.
- `// ...` và `/* ... */`: Chú thích 1 dòng và nhiều dòng giống hệt C/Java/JS (trình biên dịch bỏ qua hoàn toàn).
- `begin ... end`: Thay thế cho cặp dấu ngoặc nhọn `{ ... }` khi gom nhóm nhiều câu lệnh! Đây là quy tắc cực kỳ dễ nhầm với người chuyển từ C/JS: trong Verilog/SystemVerilog, cặp `{ ... }` dùng để **nối các bit hoặc ghép chuỗi**, tuyệt đối không dùng để mở thân hàm hay vòng lặp.
- Dấu chấm phẩy `;`: Kết thúc mọi câu lệnh (lưu ý `module`, `endmodule`, `begin`, `end` không có dấu `;` sau chúng).
- **Xuất dữ liệu (Output)**: `$display(...)` hoạt động giống `printf` kèm tự động xuống dòng `\n`; `$write(...)` in mà không xuống dòng. Đặc tả `%0d` in số nguyên bỏ khoảng trắng thừa ở đầu (nếu viết `%d`, trình mô phỏng sẽ chêm khoảng trắng cho đủ độ rộng 10 ký tự!), `%b` in nhị phân, `%h` in hệ thập lục phân (hex), `%s` in chuỗi, và `$time` lấy mốc thời gian mô phỏng hiện tại.
- **Nhập dữ liệu (Input)**: Trong thực tế phần cứng, "I/O" của một con chip là **chân tín hiệu** khai báo ngay trong ngoặc tròn của module (`input logic btn_i, output logic led_o`). Còn khi kiểm thử trên máy tính, bạn truyền tham số dòng lệnh qua `$value$plusargs("ID=%d", user_id)` hoặc đọc tệp văn bản/dữ liệu bằng cặp lệnh `$fopen("input.txt", "r")` và `$fscanf(fd, "%d", val)` (hoặc kênh nhập chuẩn STDIN `32'h8000_0000`).

**Lệnh biên dịch và chạy trực tiếp trên terminal:**

```bash
# Cách 1: Dùng Icarus Verilog (nhẹ, cài nhanh trên Linux/macOS/Windows)
iverilog -g2012 -o hello_sim hello_io.sv
vvp hello_sim +ID=42

# Cách 2: Dùng Verilator 5+ (nhanh, chuẩn SystemVerilog IEEE 1800 rất đầy đủ)
verilator --binary --timing hello_io.sv -o hello_sim
./obj_dir/hello_sim +ID=42
```

> **Ghi chú Verilog cổ điển (`.v`)**: Nếu dùng Verilog-2001 thuần thay vì SystemVerilog, cấu trúc `module`, `initial`, `$display`, `$value$plusargs` và `$finish` hoàn toàn giống hệt — chỉ khác là Verilog-2001 chưa có kiểu `int` và `string` (ta phải dùng `integer` và vector bit cố định).

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Trong ngôn ngữ phần mềm, biến chỉ giữ giá trị số hoặc chuỗi trong RAM. Trong Verilog/SystemVerilog, mỗi biến phần cứng đại diện cho **một bó dây dẫn có số lượng bit (độ rộng) xác định** và mỗi dây có thể mang **4 trạng thái vật lý**:
- `0`: mức thấp (0V / False)
- `1`: mức cao (nguồn / True)
- `x` (hoặc `X`): chưa xác định (quên khởi tạo hoặc hai nguồn cùng đẩy trái ngược nhau)
- `z` (hoặc `Z`): trở kháng cao (thả nổi dây, chưa nối vào đâu)

### Khác biệt cốt lõi giữa SystemVerilog và Verilog-2001

- **SystemVerilog hiện đại**: Dùng duy nhất từ khóa **`logic`** cho hầu hết mọi tín hiệu phần cứng. Trình biên dịch tự hiểu khi nào nó đóng vai trò dây nối hay phần tử nhớ, và tự báo lỗi nếu có hai chỗ cùng gán giá trị vào một biến `logic`.
- **Verilog-2001 cũ**: Ép bạn phải tự chọn **`wire`** (dùng với gán liên tục `assign` hoặc nối giữa các module) hoặc **`reg`** (dùng khi gán giá trị bên trong khối `always` hoặc `initial`). Dù tên là `reg` (viết tắt của *register*), biến `reg` chỉ mang nghĩa "biến giữ được giá trị trong khối thủ tục", không hẳn sẽ biến thành thanh ghi vật lý.

### Các kiểu dữ liệu hay dùng & hằng số

- **Kiểu số bit 4 trạng thái (cho mạch thật)**: `logic` (1 bit), `logic [7:0]` (8 bit, đánh số từ bit cao 7 xuống bit thấp 0), `logic signed [7:0]` (8 bit có dấu từ -128 đến 127).
- **Kiểu 2 trạng thái (chỉ 0 và 1 — dùng cho testbench/vòng lặp)**: `bit` (1 bit), `int` (32-bit có dấu, giống C), `byte` (8-bit có dấu), `longint` (64-bit), `real` (số thực dấu phẩy động — **chỉ dùng trong mô phỏng**, không dùng cho mạch số cơ bản).
- **Chuỗi và trạng thái rỗng**: `string` là chuỗi độ dài động dùng trong testbench SystemVerilog. Ngôn ngữ mô tả mạch không có giá trị `null` cho dây điện (thay bằng `'x` hoặc `'z`); riêng tham chiếu đối tượng `class` trong testbench OOP mới dùng `null`.
- **Hằng số**: `localparam` khai báo hằng cố định nội bộ; `parameter` khai báo tham số cấu hình được từ bên ngoài khi lắp ghép module.
- **Cách viết số kèm độ rộng bit**: `<số_bit>'<hệ_cơ_số><giá_trị>`, trong đó `d` là thập phân, `b` là nhị phân, `h` là thập lục phân. Dấu gạch dưới `_` được phép chèn vào giữa các chữ số để dễ nhìn (ví dụ `16'hFF_0A`, `8'b1010_0011`). Ký hiệu `'0` và `'1` tự động điền toàn bộ độ rộng của biến đích bằng số 0 hoặc 1.

```systemverilog
module types_demo;
  // Hằng số (không thể gán đè trong lúc chạy)
  localparam int         MAX_TEMP = 100;
  localparam logic [7:0] MASK_LOW = 8'h0F;     // 8 bit: 0000_1111

  // Kiểu 4 trạng thái (mô tả tín hiệu phần cứng)
  logic               enable   = 1'b1;         // 1 bit đơn
  logic [7:0]         raw_byte = 8'd200;       // 8 bit không dấu (0..255)
  logic signed [7:0]  delta    = -8'sd15;      // 8 bit có dấu (-128..127)
  logic [15:0]        cleared  = '0;           // Tự điền 16 bit 0

  // Kiểu 2 trạng thái & số thực (dùng trong testbench kiểm thử)
  int    step    = 0;
  real   voltage = 3.3;
  string sensor  = "TMP102";

  initial begin
    int          rounded_v;
    logic [7:0]  nibble;
    logic [15:0] expanded;

    // Ép kiểu tường minh bằng dấu nháy đơn <kiểu>'(<biểu_thức>)
    rounded_v = int'(voltage);          // 3.3 -> 3
    nibble    = raw_byte & MASK_LOW;    // Chỉ giữ lại 4 bit thấp của 200 (8'hC8 -> 8'h08)
    expanded  = 16'(raw_byte);          // Mở rộng 8-bit thành 16-bit sạch cảnh báo

    $display("sensor=%s, V=%0.1f -> int=%0d, MAX=%0d", sensor, voltage, rounded_v, MAX_TEMP);
    $display("delta=%0d, nibble=8'b%b, cleared=16'h%h, expanded=%0d",
             delta, nibble, cleared, expanded);
    $finish;
  end
endmodule
```

Nếu bạn phải làm việc trên dự án Verilog-2001 thuần (`.v`), phần khai báo biến và ép kiểu trên sẽ viết như sau:

```verilog
module types_legacy;
  parameter MAX_TEMP = 100;
  wire [7:0] mask_low = 8'h0F;  // 'wire' dùng với gán liên tục ngay lúc khai báo
  reg  [7:0] raw_byte;          // 'reg' dùng để gán bên trong khối initial/always
  integer    step;              // Số nguyên có dấu 32-bit trong Verilog cũ
  real       voltage;

  initial begin
    raw_byte = 8'd200;
    voltage  = 3.3;
    step     = $rtoi(voltage);  // Verilog-2001 dùng hàm hệ thống $rtoi() thay cho int'()
    $display("step=%0d, masked=8'b%b, max=%0d", step, (raw_byte & mask_low), MAX_TEMP);
    $finish;
  end
endmodule
```

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

### Bảng toán tử thường dùng & 3 khác biệt lớn so với C/Python

1. **Số học & dịch bit**: `+`, `-`, `*`, `/`, `%`, `**` (lũy thừa), `<<` (dịch trái), `>>` (dịch phải), `<<<` / `>>>` (dịch số học giữ bit dấu).
2. **Bitwise vs Logic**:
   - `&`, `|`, `^`, `~` (AND, OR, XOR, NOT trên **từng bit** của bus dữ liệu).
   - `&&`, `||`, `!` (kiểm tra **Đúng/Sai** cho điều kiện `if`).
   - **Toán tử rút gọn (Reduction)** đặt trước một biến vector: `|bus` trả về `1` nếu có ít nhất một bit bằng 1 (kiểm tra `bus != 0` rất gọn); `&bus` kiểm tra tất cả bit đều là 1; `^bus` tính bit chẵn lẻ (*parity*) của cả bus chỉ trong 1 ký tự!
3. **So sánh 4 trạng thái**: `==` và `!=` trả về `x` (không xác định) nếu có bit `x` hoặc `z` tham gia. Trong testbench, khi muốn kiểm tra chính xác cả `x`/`z`, hãy dùng **`===`** và **`!==`**.
4. **Phép gán Blocking (`=`) vs Non-Blocking (`<=`)**:
   - **`=` (Blocking)**: Thực hiện tuần tự ngay lập tức từ trên xuống dưới (dùng trong khối tổ hợp `always_comb` và kịch bản testbench `initial`).
   - **`<=` (Non-Blocking)**: Dùng cho mạch có nhớ theo xung nhịp (`always_ff`). Tất cả vế phải trong khối được tính trước đồng thời ở sườn clock, sau đó mới cập nhật đồng loạt vào vế trái — nhờ vậy hai thanh ghi có thể hoán đổi giá trị cho nhau (`a <= b; b <= a;`) mà không bị ghi đè mất dữ liệu!

### Khi nào chọn khối điều khiển nào?

- **`always_comb`** *(Verilog cũ: `always @(*)`)*: Mạch **tổ hợp không có trí nhớ** — đầu ra thay đổi ngay khi bất kỳ đầu vào nào thay đổi (dùng cho phép cộng, bộ chọn `if/else`, `case`). Luôn gán một giá trị mặc định ở đầu khối hoặc có đủ nhánh `else` / `default` để mạch không tự sinh phần tử nhớ ngoài ý muốn (*latch*).
- **`always_ff @(posedge clk or negedge rst_n)`** *(Verilog cũ: `always @(posedge clk or negedge rst_n)`)*: Mạch **tuần tự đồng bộ xung nhịp** — chỉ cập nhật đầu ra tại sườn lên (`posedge`) của đồng hồ `clk` hoặc khi tín hiệu reset `rst_n` tụt xuống 0 (`negedge`).
- **`case (biểu_thức) ... endcase`**: Chọn nhiều nhánh rõ ràng. Khác với C/Java, mỗi nhánh trong Verilog **không cần từ khóa `break;`** để thoát — nó chỉ chạy đúng nhánh khớp rồi tự kết thúc `case`.
- **Vòng lặp**:
  - `for (int i = 0; i < N; i++)`: Dùng được trong cả phần cứng lẫn testbench. Lưu ý quan trọng: nếu đặt trong `always_comb` hoặc `always_ff`, cận `N` bắt buộc là **hằng số tĩnh** vì công cụ tạo mạch sẽ trải vòng lặp thành `N` mạch song song chạy cùng lúc.
  - `repeat (N)`, `while (điều_kiện)`, `forever`: Chủ yếu dùng trong `initial` (testbench) để lặp theo thời gian mô phỏng (ví dụ tạo xung đồng hồ vô hạn bằng `forever #5 clk = ~clk;`).
  - `break` và `continue`: Chỉ có trong SystemVerilog (không có ở Verilog-2001).

```systemverilog
`timescale 1ns/1ps

module mux_and_counter (
  input  logic       clk,       // Xung nhịp đồng hồ
  input  logic       rst_n,     // Reset tích cực mức thấp (0 = đưa bộ đếm về 0)
  input  logic [1:0] mode,      // 00: giữ, 01: tăng 1, 10: tăng 2, khác: xóa về 0
  output logic [3:0] count_o,   // Giá trị đếm 4-bit (0..15)
  output logic       parity_o   // Bit chẵn lẻ (1 nếu số lượng bit '1' là số lẻ)
);
  logic [3:0] next_count;

  // Khối tổ hợp: dùng '='
  always_comb begin
    next_count = count_o;  // Giá trị mặc định an toàn
    case (mode)
      2'b00:   next_count = count_o;
      2'b01:   next_count = count_o + 4'd1;
      2'b10:   next_count = count_o + 4'd2;
      default: next_count = 4'd0;
    endcase

    parity_o = ^count_o;   // Phép rút gọn XOR trên cả 4 bit
  end

  // Khối đồng bộ xung nhịp: luôn dùng '<='
  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n) count_o <= 4'd0;
    else        count_o <= next_count;
  end
endmodule

module tb_mux_and_counter;
  logic       clk = 0, rst_n = 0;
  logic [1:0] mode = 2'b00;
  logic [3:0] count_o;
  logic       parity_o;

  mux_and_counter dut (
    .clk(clk), .rst_n(rst_n), .mode(mode),
    .count_o(count_o), .parity_o(parity_o)
  );

  initial forever #5 clk = ~clk;  // Tạo clock chu kỳ 10ns (5ns mức 0, 5ns mức 1)

  initial begin
    #12 rst_n = 1;  // Nhả reset sau 12ns

    for (int i = 0; i < 4; i++) begin
      @(negedge clk);                  // Đổi đầu vào ở sườn xuống cho sạch
      mode = (i < 2) ? 2'b01 : 2'b10;  // Toán tử 3 ngôi: 2 bước đầu +1, sau đó +2
      @(posedge clk); #1;              // Chờ sườn lên xử lý xong rồi mới đọc kết quả
      $display("Buoc %0d: mode=%b -> count=%0d (parity=%b)",
               i, mode, count_o, parity_o);
    end
    $finish;
  end
endmodule
```

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

SystemVerilog phân chia chương trình con thành hai loại rạch ròi dựa trên việc chúng **có tiêu tốn thời gian mô phỏng hay không**:

1. **`function` (Hàm)**: Thực thi tức thì trong **0 nanosecond**. Không được phép chứa câu lệnh chờ thời gian (`#5`, `@(posedge clk)`, `wait`). Có thể trả về một giá trị qua lệnh `return` hoặc `void` (không trả về), và **dùng được cả trong mạch phần cứng lẫn testbench**.
2. **`task` (Thủ tục/Tác vụ)**: Không dùng từ khóa `return` trả kết quả trực tiếp (nhận/trả dữ liệu qua cổng `input`/`output`/`ref`), nhưng **được phép chờ thời gian mô phỏng** (`#delay`, `@(posedge clk)`). Thường dùng trong testbench để đóng gói một chuỗi thao tác giao tiếp theo từng nhịp clock (như gửi một gói tin hay đợi reset xong).

**Các quy tắc tham số thực dụng cần biết:**
- **`automatic`**: Trong Verilog cũ, biến cục bộ bên trong `function`/`task` mặc định là tĩnh (`static` — dùng chung một ô nhớ cho mọi lần gọi!). Hãy luôn viết `function automatic` / `task automatic` để mỗi lần gọi có bộ biến riêng, chạy đệ quy và gọi song song an toàn như hàm C/Python.
- **Tham số mặc định (`= giá_trị`)**: SystemVerilog cho phép gán giá trị mặc định cho tham số (ví dụ `int step = 1`).
- **Truyền tham chiếu (`ref`)**: Chỉ có trong SystemVerilog; cho phép hàm sửa trực tiếp mảng/cấu trúc lớn truyền vào mà không sao chép dữ liệu.
- **Về Lambda / Closure**: Khác với JavaScript, Python hay Rust, Verilog/SystemVerilog **không có cú pháp hàm ẩn danh (lambda/closure)** để truyền trực tiếp hàm như biến bậc nhất. Khi cần hành vi linh hoạt, người ta dùng tham số cấu hình `parameter` cho `module` hoặc kế thừa lớp `class` trong testbench.

```systemverilog
`timescale 1ns/1ps

module func_task_demo;
  logic clk = 0;
  int   total  = 10;
  int   arr[3] = '{4, 9, 2};

  always #5 clk = ~clk;

  // 1. Function: chạy trong 0ns, có tham số mặc định 'step = 1'
  function automatic int add_scaled(input int base, input int step = 1);
    return base + step * 2;
  endfunction

  // 2. Function dùng 'ref': chỉnh sửa trực tiếp các phần tử của mảng gốc
  function automatic void bump_all(ref int items[3], input int delta);
    foreach (items[i]) begin
      items[i] += delta;
    end
  endfunction

  // 3. Task: có quyền chờ xung nhịp đồng hồ (chỉ dùng trong mô phỏng/testbench)
  task automatic wait_and_log(input string msg, input int cycles = 2);
    repeat (cycles) @(posedge clk);
    $display("[%0t ns] %s (total=%0d)", $time, msg, total);
  endtask

  initial begin
    total = add_scaled(total);     // Không truyền step -> dùng mặc định 1 (10 + 2 = 12)
    total = add_scaled(total, 5);  // Truyền đủ -> 12 + 10 = 22
    bump_all(arr, 3);              // Mảng arr đổi trực tiếp thành '{7, 12, 5}

    $display("arr sau bump_all = {%0d, %0d, %0d}", arr[0], arr[1], arr[2]);
    wait_and_log("Da cho 2 nhip clock", 2);
    $finish;
  end
endmodule
```

> **Ghi chú Verilog-2001**: Verilog cũ không có `return`, không có `void`, không có `ref` và cũng không hỗ trợ giá trị mặc định. Để trả giá trị trong hàm Verilog-2001, bạn phải gán kết quả cho chính tên hàm (ví dụ `add_val = base + 1;`).

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Khi làm việc với SystemVerilog, hãy phân tách rõ: **mạch phần cứng (RTL)** chỉ dùng mảng kích thước cố định và cấu trúc đóng gói bit cố định để tổng hợp thành dây dẫn/RAM; còn **testbench kiểm thử (SystemVerilog)** có đầy đủ các kiểu dữ liệu động quen thuộc như Python hay C++:

- **Mảng cố định (Static Array / Vector)**: Dùng mọi nơi, ví dụ `logic [7:0] mem [0:15];` (16 ô nhớ 8-bit). Ghép dây dùng `{a, b}`, cắt bit dùng `bus[7:4]`, cắt bit từ vị trí biến `idx` dùng `bus[idx +: 4]` (lấy 4 bit tính từ `idx` đi lên).
- **Mảng động (`int dyn[]`)**: Cấp phát kích thước lúc chạy bằng `dyn = new[n];`, đếm phần tử bằng `dyn.size()`.
- **Queue (`int q[$]`) — tương đương `list` / `deque`**: Đẩy/lấy hai đầu siêu nhanh với `push_back()`, `push_front()`, `pop_front()`, `pop_back()`, chèn `insert(idx, val)`, xóa `delete(idx)`.
- **Associative Array (`int map[string]`) — tương đương `dict` / `HashMap`**: Tra cứu theo khóa bất kỳ (`string`, `int`, địa chỉ 64-bit...), kiểm tra khóa tồn tại bằng `map.exists(k)`, xóa bằng `map.delete(k)`. Nếu cần **Set** (tập hợp không trùng), bạn dùng chính `bit seen[int];` hoặc `bit seen[string];`.
- **Record (`typedef struct`)**: SystemVerilog không có tuple ẩn danh kiểu `(a, b)`, mà gom nhiều trường khác kiểu thành một `struct` có tên rõ ràng.
- **Chuỗi (`string`)**: Dùng `{s1, " ", s2}` để nối chuỗi (lưu ý: **không dùng `+`** để nối chuỗi!), `s.len()` lấy độ dài, `s.toupper()`/`s.tolower()`, `s.substr(i, j)` cắt từ vị trí `i` đến `j` (**tính cả hai đầu `i` và `j`**), và `$sformatf(...)` để tạo chuỗi định dạng giống `sprintf` hay f-string. Chuỗi SystemVerilog chưa tích hợp sẵn `.trim()` hay `.split()`, nên ta viết gọn bằng vòng lặp `while`/`for` như ví dụ bên dưới.

```systemverilog
module collections_strings_demo;
  typedef struct {
    string name;
    int    port;
  } endpoint_t;

  initial begin
    // Khai báo toàn bộ biến cục bộ ở đầu khối begin..end theo chuẩn IEEE 1800
    int        dyn[];
    int        q[$] = '{10, 20};
    int        first_val;
    int        scores[string];
    endpoint_t ep   = '{"uart0", 115200};
    string     raw  = "  clk,rst,data  ";
    string     trimmed, formatted;
    string     parts[$];
    int        l, r, start;

    // 1. Dynamic Array & Queue (List/Deque)
    dyn = new[2];
    dyn = '{100, 200};
    q.push_back(30);           // '{10, 20, 30}
    first_val = q.pop_front(); // Lấy 10 ra, q còn '{20, 30}
    q.delete(0);               // Xóa phần tử vị trí 0 (20), q còn '{30}

    // 2. Associative Array (Map/Dict)
    scores["An"]   = 95;
    scores["Binh"] = 88;
    if (scores.exists("An")) scores["An"] += 5;  // Cập nhật -> 100
    scores.delete("Binh");

    // 3. Xử lý chuỗi: cắt khoảng trắng (trim), tách dấu phẩy (split) & format
    l = 0;
    r = raw.len() - 1;
    start = 0;
    while (l <= r && raw.substr(l, l) == " ") l++;
    while (r >= l && raw.substr(r, r) == " ") r--;
    trimmed = (l <= r) ? raw.substr(l, r) : "";  // "clk,rst,data"

    for (int i = 0; i <= trimmed.len(); i++) begin
      if (i == trimmed.len() || trimmed.substr(i, i) == ",") begin
        parts.push_back((i > start) ? trimmed.substr(start, i - 1) : "");
        start = i + 1;
      end
    end

    formatted = $sformatf("%s @ %0d bps", ep.name.toupper(), ep.port);
    $display("dyn[0]=%0d, first_val=%0d, q.size=%0d, An=%0d",
             dyn[0], first_val, q.size(), scores["An"]);
    $display("Format: %s | Split count=%0d (%s / %s / %s)",
             formatted, parts.size(), parts[0], parts[1], parts[2]);
    $finish;
  end
endmodule
```

> **Lưu ý công cụ chạy**: Các kiểu kiểm thử nâng cao của SystemVerilog như `[$]` (queue), `[string]` (associative array) và `string` hoạt động đầy đủ trên **Verilator 5+** (`verilator --binary`) hoặc các bộ mô phỏng chuẩn IEEE 1800 (Questa, VCS, Xcelium). Trình `iverilog -g2012` gọn nhẹ chỉ hỗ trợ tốt các cấu trúc RTL cốt lõi và chưa hỗ trợ đầy đủ queue hoặc struct chứa `string`.

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

### Tổ chức mã nguồn theo chuẩn dự án

- **Tái sử dụng kiểu & hằng (`package ... endpackage`)**: Trong SystemVerilog, thay vì sao chép `typedef` hay `` `include `` khắp nơi như Verilog cũ, ta gom `typedef struct`, `typedef enum`, `localparam`, `function` dùng chung vào một `package my_pkg; ... endpackage` rồi nhập vào module bằng `import my_pkg::*;`.
- **Ghép nối nhiều module con bằng tên cổng (`.port(signal)`)**: Khi gắn một module con vào thiết kế lớn, hãy nối theo tên cổng (ví dụ `.clk(clk), .rst_n(rst_n)`) thay vì dựa vào thứ tự vị trí. Nếu hai bên trùng tên dây, SystemVerilog cho phép viết tắt siêu gọn là `.clk, .rst_n`.
- **`struct` vs `class`**: `struct` dùng để gom nhóm dữ liệu (nếu thêm từ khóa `packed` thì tổng hợp được thành dây phần cứng); `class` chỉ dùng trong testbench hướng đối tượng (khởi tạo bằng `new()`, có tính kế thừa như Java/C++).

### Xử lý lỗi cơ bản (không có `try / catch`!)

Một con chip chạy ở hàng tỷ chu kỳ mỗi giây **không thể dừng lại và "ném ngoại lệ" (`throw`/`try-catch`)**. Vì vậy, việc báo lỗi trong Verilog/SystemVerilog tách làm hai cách rất rõ ràng:
1. **Trong mạch phần cứng (RTL)**: Dùng **cờ báo lỗi đầu ra** (ví dụ `output logic err_o`) hoặc mã trạng thái để báo cho bộ điều khiển biết đầu vào bất hợp lệ (giống kiểu trả `(value, err)` trong Go).
2. **Trong testbench kiểm thử**: Dùng `assert (điều_kiện) else $error("Thông báo lỗi");` hoặc `$fatal(1, "...");` để phát hiện sai sót ngay trên màn hình mô phỏng.

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Nhầm `{ ... }` là khối lệnh**: Khối lệnh trong `if`, `for`, `always_comb`, `always_ff` phải dùng `begin ... end`. Cặp `{a, b}` luôn là phép ghép bit hoặc ghép chuỗi.
2. **Dùng nhầm `=` và `<=`, hoặc quên nhánh mặc định trong `always_comb`**: Dùng `=` trong `always_comb` và `<=` trong `always_ff`. Đầu khối `always_comb`, luôn gán sẵn giá trị mặc định cho biến đầu ra để tránh sinh ra mạch nhớ ngoài ý muốn (*latch*).
3. **Quên độ rộng bit**: Viết `logic a = 10;` chỉ tạo một sợi dây **1 bit** — số `10` (`1010`) bị cắt cụt chỉ còn bit cuối cùng là `0`! Phải khai báo rõ độ rộng như `logic [7:0] a = 8'd10;`.
4. **Nối chuỗi bằng `+`**: Trong SystemVerilog, `s1 + s2` là lỗi biên dịch; phải viết `{s1, s2}`.
5. **So sánh tín hiệu `x`/`z` bằng `==`**: Nếu biến chứa `x`, phép `a == 1'bx` không trả về `1` mà trả về `x` (được `if` coi là sai!). Khi kiểm tra giá trị `x`/`z` trong testbench, luôn dùng `===` và `!==`.
:::

### Bài tập tổng hợp hoàn chỉnh: Bộ giám sát quá nhiệt & lỗi cảm biến

Ví dụ trọn vẹn 44 dòng dưới đây kết hợp một module phần cứng thật (`temp_guard`) với testbench tự động kiểm tra: có tham số `parameter`, kiểu `struct`, `queue`, `associative array`, hàm `function`, vòng lặp `foreach`, xử lý lỗi cả ở tầng mạch (`err_o`) lẫn tầng kiểm chứng (`assert`/`$error`), và in báo cáo có định dạng:

```systemverilog
`timescale 1ns/1ps
module temp_guard #(parameter logic [15:0] LIMIT_C = 16'd80) (
  input  logic clk, rst_n, valid_i, input logic [15:0] temp_i,
  output logic alarm_o, err_o
);
  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin alarm_o <= 1'b0; err_o <= 1'b0; end
    else if (valid_i) begin
      err_o   <= (temp_i > 16'd150);                         // Lỗi cảm biến nếu > 150°C
      alarm_o <= (temp_i >= LIMIT_C) && (temp_i <= 16'd150); // Cảnh báo khi quá ngưỡng hợp lệ
    end
  end
endmodule

module tb_temp_guard;
  typedef struct { string zone; int temp_c; } sample_t;
  logic clk = 0, rst_n = 0, valid_i = 0, alarm_o, err_o;
  logic [15:0] temp_i = 16'd0;
  sample_t samples[$] = '{ '{"CPU", 52}, '{"GPU", 88}, '{"IO", 210} };
  int stats[string];

  temp_guard #(.LIMIT_C(16'd80)) dut (.clk, .rst_n, .valid_i, .temp_i, .alarm_o, .err_o);
  always #5 clk = ~clk;

  function automatic string classify(input logic al, input logic er);
    if (er) return "SENSOR_ERR";
    return al ? "OVERHEAT" : "OK";
  endfunction

  initial begin
    string st;
    #12 rst_n = 1;
    foreach (samples[i]) begin
      @(negedge clk); valid_i = 1; temp_i = 16'(samples[i].temp_c);
      @(posedge clk); #1;
      st = classify(alarm_o, err_o);
      stats[st] = stats.exists(st) ? (stats[st] + 1) : 1;
      $display("[%0t ns] %-4s | %3d C -> %s", $time, samples[i].zone, samples[i].temp_c, st);
    end
    assert (stats["OVERHEAT"] == 1 && stats["SENSOR_ERR"] == 1) else $error("Ket qua sai!");
    $display("Tong ket -> OK=%0d, OVERHEAT=%0d, ERR=%0d", stats["OK"], stats["OVERHEAT"], stats["SENSOR_ERR"]);
    $finish;
  end
endmodule
```

Khi chạy tệp trên bằng `verilator --binary --timing --assert temp_guard.sv && ./obj_dir/Vtemp_guard`, bộ mô phỏng lần lượt bơm ba mẫu đo ở ba vùng (`CPU: 52°C`, `GPU: 88°C`, `IO: 210°C`), xác nhận cờ `alarm_o` bật đúng 1 lần, cờ lỗi `err_o` bật đúng 1 lần, kiểm tra điều kiện `assert` và in bảng tổng kết sạch đẹp trước khi thoát.

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Bảng dưới đây đối chiếu nhanh cú pháp **SystemVerilog (IEEE 1800-2023)** và **Verilog-2001 (IEEE 1364)** theo 14 nhóm tác vụ cốt lõi, phân tách rõ phần tổng hợp mạch (`RTL`) và kiểm thử mô phỏng (`TB`).

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Biên dịch & mô phỏng (CLI) | `SV: verilator --binary --timing --assert top.sv && ./obj_dir/Vtop` · `Icarus: iverilog -g2012 -o sim top.sv && vvp sim` | Biên dịch thiết kế và testbench thành trình mô phỏng; `--assert` kích hoạt kiểm tra `assert` SV. |
| Chú thích & chỉ thị thời gian | `// Ghi chú 1 dòng` · `/* Nhiều dòng */` · `` `timescale 1ns/1ps `` | Dùng comment giống C; chỉ thị `` `timescale `` quy định đơn vị và độ chi tiết bước trễ `#delay`. |
| Nạp gói & tệp dùng chung (`package`) | `SV: package pkg; ... endpackage` + `import pkg::*;` · `V2001:` `` `include "defs.vh" `` | `import pkg::*;` nhập `typedef`/`localparam`/`function` sạch sẽ hơn `` `include `` chép thô văn bản. |
| Khai báo `module` & nối cổng | `module top(input logic clk, output logic y); ... endmodule` · `sub u0 (.clk, .y(w));` | Mọi mạch và testbench nằm trong `module`; nối theo tên `.port(sig)` (viết tắt `.clk` nếu trùng tên). |
| Khai báo tín hiệu RTL & biến phần mềm | `SV: logic [7:0] bus; int i = 0; string s = "hi";` · `V2001: wire [7:0] w; reg [7:0] r; integer i;` | `logic` (4 trạng thái `0,1,x,z`) thay thế hầu hết `wire`/`reg`; `int`/`string` (2 trạng thái) cho testbench. |
| Hằng số & tham số (`localparam`/`parameter`) | `localparam int W = 8;` · `module m #(parameter N = 4) (...);` | `localparam` cố định nội bộ; `parameter` ghi đè được khi lắp đặt module (`m #(.N(16)) u0`). |
| Số kèm độ rộng bit & ép kiểu | `8'd10, 8'b1010_0001, 8'hFF, '0` · `SV: int'(val), 16'(byte_v)` · `V2001: $rtoi(val)` | `<bit>'<hệ><giá_trị>`; `'0` điền toàn số `0` theo biến đích; luôn dùng `'()` để đổi độ rộng sạch cảnh báo. |
| Ghép dây, cắt bit & phép rút gọn | `bus = {hi, lo}; low = bus[3:0]; part = bus[idx +: 4];` · `any = \|bus; par = ^bus;` | `{}` chỉ dùng ghép bit/chuỗi (KHÔNG mở khối lệnh); `[i +: W]` cắt `W` bit tính từ vị trí biến `i`. |
| Nhập / Xuất mô phỏng (`I/O`) & định dạng | `$display("x=%0d h=0x%h", x, x);` · `$value$plusargs("ID=%d", id);` · `s = $sformatf("%s:%0d", k, v);` | `%0d` bỏ khoảng trắng thừa ở đầu; `$value$plusargs` đọc cờ dòng lệnh `+ID=42`; kết thúc bằng `$finish;`. |
| Chuỗi động & thao tác chuỗi (`string`, SV) | `s = {s1, "_", s2}; n = s.len(); sub = s.substr(0, 2); s.toupper()` | Không dùng `+` nối chuỗi trong SV (phải dùng `{}`); `substr(i, j)` lấy gồm cả hai đầu `i` và `j`. |
| Rẽ nhánh `if` / `else` & kiểm tra `x`/`z` | `if (en) begin ... end else begin ... end` · `if (sig === 1'bx) ...` | Gom nhiều lệnh bằng `begin ... end`; kiểm tra trạng thái `x`/`z` trong testbench phải dùng `===` / `!==`. |
| Rẽ nhánh nhiều giá trị (`case` / `casez`) | `case (sel) 2'b00: y = a; 2'b01, 2'b10: y = b; default: y = '0; endcase` | Không cần `break;`; luôn đặt `default:` để tránh sinh latch; dùng `casez` khi cần bit don't-care `?`. |
| Mạch tổ hợp & mạch đồng bộ xung nhịp (RTL) | `SV: always_comb begin y = 0; if (en) y = a; end` · `always_ff @(posedge clk) q <= d;` | Mạch tổ hợp dùng `=` kèm gán mặc định; mạch flip-flop dùng `<=` (V2001 dùng `always @(*)`). |
| Vòng lặp (`for`, `foreach`, `repeat`) | `for (int i = 0; i < 4; i++) ...` · `foreach (q[i]) ...` · `repeat (4) @(posedge clk);` | `for` trong RTL cần cận tĩnh để trải mạch; `foreach` duyệt mảng/queue; `repeat` đợi số nhịp clock. |
| Hàm (`function`) & Tác vụ (`task`) | `function automatic int f(int x = 1); return x * 2; endfunction` · `task automatic wait_clk(ref int c);` | `function` chạy `0ns` (dùng được ở RTL); `task` được chờ `#`/`@`; luôn thêm `automatic` để an toàn đệ quy. |
| Đa hình thay cho Lambda / Closure | `(Không có lambda)` · `SV: class Op; virtual function int run(int x);` · `module #(parameter OP=0)` | HDL không truyền hàm ẩn danh như biến bậc nhất; dùng `parameter`/`generate` (RTL) hoặc `class` (testbench). |
| Kiểu tự định nghĩa (`typedef struct`, `enum`, `class`) | `typedef enum logic [1:0] {IDLE, RUN} st_t;` · `typedef struct packed { logic v; logic [6:0] d; } pkt_t;` | `packed struct` tổng hợp được thành bó dây phần cứng; `class` chỉ dùng lập trình testbench OOP. |
| Mảng cố định (RTL) & Queue (Testbench) | `logic [7:0] mem [0:15];` · `SV: int dyn[] = new[2]; int q[$] = '{10, 20}; q.push_back(30);` | Mảng tĩnh ánh xạ thành dây/BRAM; `[$]` là queue co giãn hai đầu (`pop_front`, `delete`) trong testbench. |
| Từ điển (`Associative Array`) & Set (Testbench) | `SV: int map[string]; map["An"] = 95; if (map.exists("An")) map.delete("An");` | Mảng kết hợp chỉ cấp phát ô nhớ khi ghi khóa; dùng `bit seen[int];` để làm tập hợp chống trùng. |
| Báo lỗi RTL & Kiểm chứng Testbench (`assert`) | `RTL: output logic err_o` · `TB: assert (ok) else $error("Sai!");` / `$fatal(1, "Dung");` | Phần cứng không có `try/catch` nên xuất cờ lỗi `err_o`; testbench dùng `assert` tức thời hoặc SVA. |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã nắm vững cú pháp thực tế ở Chương 0, bạn đã sẵn sàng bước vào kiến thức kỹ sư phần cứng chuyên sâu ở các chương tiếp theo:
- **Chương 1 (Cú pháp Cốt lõi Cô đọng)**: đi sâu vào hệ kiểu 4-state vs 2-state, `packed` vs `unpacked` struct/union, indexed part-select `[i +: W]` và khối sinh cấu trúc `generate`.
- **Chương 2 (Cú pháp Đặc trưng & Idioms)**: làm chủ bộ ba `always_ff`/`always_comb`/`always_latch`, giao thức `interface`/`modport`, kiểm chứng hình thức SVA và kiến trúc UVM.
- **Chương 3 (Xử lý Lỗi, Module & Toolchain 2026)**: tìm hiểu mô hình báo lỗi 3 tầng trên silicon/elaboration/mô phỏng, `package`/`$unit`/`bind` và bộ công cụ mã nguồn mở chuẩn 2026 (`Bender`, `FuseSoC`, `slang`, `Verilator 5+`, `cocotb`).
- **Chương 4 (Ánh xạ Bộ nhớ & Runtime Internals)**: giải phẫu hàng đợi sự kiện phân tầng (*Stratified Event Queue*), biểu diễn `aval`/`bval`, quy trình tổng hợp xuống LUT/FF/BRAM/DSP và phân tích thời gian tĩnh (STA).
- **Chương 5 (Đồng thời & Giao tiếp Native)**: thiết kế đồng bộ hóa miền xung nhịp CDC (Async FIFO Gray code), `fork/join`, và kết nối C/C++ qua DPI-C / Verilator.
- **Chương 6 (Phản biện Kỹ thuật 2026)**: nhìn thẳng vào những cạm bẫy lịch sử của Verilog-1995, vấn đề khóa chặt hệ sinh thái EDA và các giải pháp thay thế mới như CIRCT, Chisel, Hardcaml, Veryl.
:::
