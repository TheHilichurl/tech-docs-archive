# Chương 6: Số thực Dấu phẩy động IEEE-754 (x87/SSE) & Nhận diện Mẫu SIMD

Trong thực tế dịch ngược các trò chơi điện tử, phần mềm đồ họa, thư viện xử lý tín hiệu số (DSP), thuật toán vật lý, hệ thống điều khiển công nghiệp và mô hình học máy, mã xử lý số thực dấu phẩy động (floating-point) và mã vector **SIMD (Single Instruction, Multiple Data)** chiếm tỷ trọng ngày càng áp đảo. Như Dennis Yurichev đã minh họa xuyên suốt Phần I và Phần II của *Reverse Engineering for Beginners (RE4B)*, người mới dịch ngược thường vấp phải hai cú sốc lớn ở mảng này: thứ nhất là khi gặp một chuỗi hằng số thập lục phân kỳ quặc như `0x3F800000`, `0x80000000` hay `0x40490FDB` kết hợp với các lệnh logic bit `XORPS`/`ANDPS` vốn tưởng chỉ dành cho số nguyên; thứ hai là khi một vòng lặp `for` đơn giản dài đúng 3 dòng C đột ngột phình to thành hơn 100 dòng lệnh `VFMADD213PS`, `VPADDD`, `VEXTRACTF128` do trình biên dịch **tự động vector hóa (auto-vectorization)**. Chương này giải phẫu toàn diện từ từng bit của chuẩn **IEEE-754**, quá trình chuyển dịch từ ngăn xếp **x87 FPU** sang thanh ghi **SSE2/AVX**, thủ thuật thao tác bit dấu trên đa kiến trúc, cho tới phương pháp giải mã nhanh các vòng lặp SIMD của GCC, Clang và MSVC trên cả x86-64 lẫn ARM64 NEON.

---

## 6.1. Biểu diễn Số thực Dấu phẩy động IEEE-754 trong Bộ nhớ

Khác với số nguyên bù hai (two's complement) mà mỗi bit có trọng số cố định $2^k$, chuẩn **IEEE 754-2008 / 2019** biểu diễn số thực theo ký pháp khoa học nhị phân gồm ba trường tách biệt: **bit dấu** ($S$ — *Sign*), **phần mũ có độ lệch** ($E$ — *Biased Exponent*), và **phần định trị / phần lẻ** ($M$ — *Significand / Fraction / Mantissa*).

### Bố cục bit của `float` (32-bit), `double` (64-bit) và `long double` (80-bit x87)

| Kiểu C/C++ | Chuẩn IEEE-754 | Tổng bit | Bit dấu ($S$) | Phần mũ ($E$) & Bias | Phần định trị ($M$) | Giá trị chuẩn hóa ($0 < E < E_{\max}$) |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **`float`** | Binary32 (Single) | 32 bit | Bit 31 (1 bit) | Bit 30..23 (8 bit, $\text{Bias} = 127$) | Bit 22..0 (23 bit + 1 bit ẩn) | $(-1)^S \times (1 + M \cdot 2^{-23}) \times 2^{E - 127}$ |
| **`double`** | Binary64 (Double) | 64 bit | Bit 63 (1 bit) | Bit 62..52 (11 bit, $\text{Bias} = 1023$) | Bit 51..0 (52 bit + 1 bit ẩn) | $(-1)^S \times (1 + M \cdot 2^{-52}) \times 2^{E - 1023}$ |
| **`long double`** (x87 Linux) | Extended 80-bit | 80 bit (đệm 96/128 bit) | Bit 79 (1 bit) | Bit 78..64 (15 bit, $\text{Bias} = 16383$) | Bit 63 tường minh + Bit 62..0 (64 bit) | $(-1)^S \times (\text{bit}_{63}.M) \times 2^{E - 16383}$ |

*(Lưu ý ABI quan trọng: trên MSVC x86/x64 và Windows ARM64, `long double` đồng nhất với `double` 64-bit; trên Linux x86-64 GCC/Clang, `long double` là 80-bit x87 lưu trong 16 byte có căn chỉnh; còn trên Linux ARM64, `long double` là chuẩn IEEE-754 Binary128 — quad precision 128-bit!)*

```text
Bố cục Binary32 (float):
 31 | 30        23 | 22                               0
+---+--------------+------------------------------------+
| S |   E (8 bit)  |             M (23 bit)             |
+---+--------------+------------------------------------+
  │        │                         └─ Phần lẻ sau dấu phẩy (có bit 1 ẩn: 1.M)
  │        └─ Phần mũ thực = E - 127 (với 1 <= E <= 254)
  └─ 0 = dương (+), 1 = âm (-)

Ví dụ giải mã tay: 0xC1480000 (Little-Endian trong RAM: 00 00 48 C1)
  Nhị phân: 1 | 10000010 | 10010000000000000000000
  S = 1 (số âm)
  E = 0b10000010 = 130  =>  mũ thực = 130 - 127 = 3
  1.M = 1.1001_2 = 1 + 1/2 + 1/16 = 1.5625
  Giá trị = -1.5625 * 2^3 = -12.5f
```

### Các Trạng thái Đặc biệt của IEEE-754 và Hệ quả Dịch ngược

Khi đọc một trường số thực trong bộ nhớ hoặc thanh ghi, luôn kiểm tra bốn giá trị biên đặc biệt sau:

1. **Số Không có dấu (`+0.0` và `-0.0`)**: Khi $E = 0$ và $M = 0$. Điểm tuyệt vời mà RE4B nhấn mạnh là `+0.0` có toàn bộ 32 bit (hoặc 64 bit) đều bằng `0`! Vì thế trình biên dịch luôn khởi tạo biến số thực bằng lệnh `XORPS xmm0, xmm0` / `VXORPD xmm0, xmm0, xmm0` hoặc `memset(struct_ptr, 0, size)` để đồng thời đặt số nguyên về `0`, con trỏ về `NULL` và `float`/`double` về `+0.0`. Tuy nhiên, `-0.0` (`0x80000000` / `0x8000000000000000`) khác bit với `+0.0` nhưng **so sánh bằng nhau** (`+0.0 == -0.0` trả về `true`!).
2. **Số Phi chuẩn (Subnormal / Denormal)**: Khi $E = 0$ và $M \neq 0$, bit ẩn đổi từ `1` sang `0`, giá trị là $(-1)^S \times (0.M) \times 2^{1 - \text{Bias}}$. Số phi chuẩn giúp làm mượt hiện tượng tràn dưới (gradual underflow) nhưng xử lý rất chậm trên phần cứng nếu không bật chế độ `FTZ/DAZ` (*Flush-To-Zero / Denormals-Are-Zero*) trong thanh ghi điều khiển `MXCSR`.
3. **Vô cực (`+Inf` và `-Inf`)**: Khi toàn bộ bit phần mũ bằng 1 ($E = \text{0xFF}$ với `float`, $E = \text{0x7FF}$ với `double`) và $M = 0$. Ví dụ `+Inf` của `float` là `0x7F800000`, `-Inf` là `0xFF800000`.
4. **Không phải Số (`qNaN` và `sNaN`)**: Khi toàn bộ bit phần mũ bằng 1 và $M \neq 0$. `NaN` mang đặc tính toán học kỳ dị: **`NaN != NaN`** (mọi phép so sánh `<`, `<=`, `>`, `>=`, `==` dính `NaN` đều trả về `false`!). Đây là nguồn gốc của hàng loạt nhánh kiểm tra cờ Parity `JP`/`JNP` kỳ lạ trong mã hợp ngữ mà ta sẽ phân tích ở mục 6.2.

### Bảng Hằng số IEEE-754 Kinh điển Cần Nhớ Khi Dịch ngược

Khi nhìn thấy một lệnh `movss xmm0, dword ptr [rip + .LC0]` hoặc `mov eax, 3F800000h`, kỹ sư dịch ngược giàu kinh nghiệm có thể đọc ngay giá trị thập phân mà không cần mở máy tính:

| Giá trị thập phân | `float` (32-bit Hex) | `double` (64-bit Hex) | Ngữ cảnh thường gặp trong nhị phân |
| :---: | :--- | :--- | :--- |
| **`0.0`** | `0x00000000` | `0x0000000000000000` | Thường dùng `XORPS`/`PXOR` thay vì nạp từ bộ nhớ |
| **`0.5`** | `0x3F000000` | `0x3FE0000000000000` | Phép chia cho 2 (`x * 0.5`), tính trung bình, làm tròn |
| **`1.0`** | `0x3F800000` | `0x3FF0000000000000` | Tỷ lệ gốc, xác suất, ma trận đơn vị, bước tăng |
| **`-1.0`** | `0xBF800000` | `0xBFF0000000000000` | Đổi chiều tọa độ, giá trị lỗi trả về |
| **`2.0`** | `0x40000000` | `0x4000000000000000` | Nhân đôi, chuẩn hóa góc/tọa độ |
| **`10.0`** | `0x41200000` | `0x4024000000000000` | Quy đổi cơ số 10, tính phần trăm |
| **`100.0`** | `0x42C80000` | `0x4059000000000000` | Phần trăm (%), thanh máu/năng lượng trong game |
| **`3.14159265...` ($\pi$)** | `0x40490FDB` | `0x400921FB54442D18` | Lượng giác, hình học, FFT, quy đổi độ $\leftrightarrow$ radian |
| **`180.0`** | `0x43340000` | `0x4066800000000000` | Đổi góc độ/radian ($\pi / 180 \approx \text{0x3C8EFA35}$) |
| **`0x5F3759DF`** | *Hằng số ma thuật* | `0x5FE6EB50C7B537A9` | Thuật toán Fast Inverse Square Root (`1/sqrt(x)`) kinh điển của Quake III! |

Ngoài ra, như ví dụ **tính Machine Epsilon bằng `union`** trong RE4B, vì `float` và `double` có cấu trúc sắp xếp đơn điệu theo thứ tự từ điển đối với các số dương (tăng biểu diễn bit nguyên lên $+1$ tương ứng với bước nhảy nhỏ nhất có thể tới số thực biểu diễn được kế tiếp — tức $1\text{ ULP}$), nên ta thường thấy mã máy sao chép trực tiếp thanh ghi `XMM` sang thanh ghi đa dụng `RAX`/`EAX` bằng `MOVD`/`MOVQ`, thực hiện `ADD RAX, 1`, rồi đẩy ngược về `XMM` và trừ giá trị gốc để đo sai số làm tròn máy!

---

## 6.2. Từ Ngăn xếp x87 FPU (x86 Cổ điển) sang Thanh ghi SSE2/AVX

### Kiến trúc Ngăn xếp x87 FPU — Di sản Trong Nhị phân 32-bit

Trước thế hệ Intel 80486DX (1989), bộ xử lý số thực là con chip đồng xử lý riêng biệt (Intel 8087 / 80287 / 80387) gắn ngoài bo mạch chủ. Dấu tích lịch sử đó vẫn hằn sâu trong mã máy x86 32-bit đến tận ngày nay:
- Toàn bộ lệnh x87 bắt đầu bằng byte mã thoát (*escape opcode*) trong dải `0xD8`..`0xDF`.
- Thay vì thanh ghi truy cập tự do, x87 tổ chức **8 thanh ghi 80-bit `ST(0)`..`ST(7)` dưới dạng một ngăn xếp xoay vòng (circular register stack)**. Đỉnh ngăn xếp luôn là `ST(0)` (IDA Pro và x64dbg thường hiển thị gọn là `st`).
- Mọi biểu thức số học x87 vận hành theo **Ký pháp Ba Lan Ngược (RPN — Reverse Polish Notation)**: lệnh `FLD` (*Floating-point Load*) đẩy một giá trị lên đỉnh `ST(0)` (đẩy các phần tử cũ xuống `ST(1)`, `ST(2)`...); các lệnh có hậu tố `P` như `FADDP`, `FMULP`, `FSTP` vừa tính toán/lưu kết quả vừa rút (*pop*) đỉnh ngăn xếp.

Hãy xem hàm ví dụ trong RE4B: `double f(double a, double b) { return a / 3.14 + b * 4.1; }` khi biên dịch bằng **GCC x86 cổ điển dùng x87** đối chiếu với **MSVC/GCC x86-64 dùng SSE2**:

```nasm
; --- GCC x86 (x87 FPU Stack): double f(double a, double b) ---
; [esp+4] = a (8 byte), [esp+12] = b (8 byte)
f_x87:
    fld     qword ptr [esp+4]       ; Đẩy `a` lên ST(0)          | Stack: [a]
    fdiv    qword ptr [ds:const_314]; ST(0) = a / 3.14           | Stack: [a/3.14]
    fld     qword ptr [esp+12]      ; Đẩy `b` lên ST(0)          | Stack: [b, a/3.14]
    fmul    qword ptr [ds:const_41] ; ST(0) = b * 4.1            | Stack: [b*4.1, a/3.14]
    faddp   st(1), st(0)            ; ST(1) += ST(0), rồi pop    | Stack: [a/3.14 + b*4.1]
    ret                             ; Quy ước x86 cdecl/stdcall: trả kết quả float/double trong ST(0)!
```

```nasm
; --- MSVC / GCC x86-64 (SSE2): double f(double a, double b) ---
; XMM0 = a, XMM1 = b (trên cả Windows x64 lẫn System V AMD64!)
f_sse2:
    divsd   xmm0, qword ptr [rip + const_314]  ; XMM0 = a / 3.14 (chỉ 64-bit thấp)
    mulsd   xmm1, qword ptr [rip + const_41]   ; XMM1 = b * 4.1
    addsd   xmm0, xmm1                         ; XMM0 = XMM0 + XMM1
    ret                                        ; Kết quả double trả về ngay trong XMM0!
```

Sự tương phản thật rõ rệt: mã SSE2 không còn phải theo dõi độ sâu ngăn xếp xoay vòng `ST(0)..ST(7)` dễ gây lỗi tràn stack x87 (x87 stack overflow tạo ra `NaN`), không gặp sai lệch độ chính xác bất ngờ do làm tròn trung gian ở 80-bit (*excess precision bug* kinh điển của x87 trên GCC 32-bit), và dễ dàng tận dụng kỹ thuật đổi tên thanh ghi Out-of-Order của CPU hiện đại.

### Giải mã Hệ thống Tên Lệnh SSE2 / AVX (Hậu tố `SS` / `SD` / `PS` / `PD`)

Để đọc trôi chảy mọi lệnh số thực SSE2 và AVX trên x86-64, chỉ cần nhớ quy tắc hậu tố 2 chữ cái cực kỳ nhất quán:

- **`SS` (Scalar Single)**: Thao tác trên **1 số `float` 32-bit** nằm ở 32 bit thấp nhất của thanh ghi `XMM` (giữ nguyên 96 bit cao với lệnh SSE, hoặc chép từ toán hạng nguồn 1 với lệnh AVX 3 toán hạng). Ví dụ: `MOVSS`, `ADDSS`, `SUBSS`, `MULSS`, `DIVSS`, `SQRTSS`, `UCOMISS`.
- **`SD` (Scalar Double)**: Thao tác trên **1 số `double` 64-bit** nằm ở 64 bit thấp nhất của thanh ghi `XMM`. Ví dụ: `MOVSD`, `ADDSD`, `SUBSD`, `MULSD`, `DIVSD`, `SQRTSD`, `UCOMISD`. *(Mẹo dịch ngược từ RE4B: trình biên dịch MSVC trong tệp `.asm` xuất ra đôi khi ghi là `MOVSDX` thay vì `MOVSD` để phân biệt với lệnh chuỗi x86 `REP MOVSD` — cả hai hoàn toàn là một lệnh SSE2 `F2 0F 10`/`F2 0F 11`!)*
- **`PS` (Packed Single)**: Thao tác **song song** trên **4 số `float`** trong `XMM` (128-bit), **8 số `float`** trong `YMM` (256-bit), hoặc **16 số `float`** trong `ZMM` (512-bit).
- **`PD` (Packed Double)**: Thao tác **song song** trên **2 số `double`** trong `XMM`, **4 số `double`** trong `YMM`, hoặc **8 số `double`** trong `ZMM`.
- **Tiền tố `V` (AVX/AVX2/AVX-512)**: Biến lệnh 2 toán hạng phá hủy nguồn (`addsd xmm0, xmm1`) thành lệnh 3 toán hạng không phá hủy nguồn (`vaddsd xmm2, xmm0, xmm1`) và mở rộng độ rộng thanh ghi lên `YMM`/`ZMM`.

### Quy ước Truyền Tham số Số thực & Ngoại lệ Hàm Variadic (`printf`)

Một chi tiết dịch ngược quan trọng được Dennis Yurichev nhấn mạnh trong bài `pow()` gọi `printf("%f\n", res)`:
- **Windows x64 ABI**: 4 tham số đầu dùng chung 4 khe `RCX/XMM0`, `RDX/XMM1`, `R8/XMM2`, `R9/XMM3` (ví dụ tham số 1 là `const char*` ở `RCX`, tham số 2 là `double` ở `XMM1`). **Đặc biệt khi gọi hàm variadic như `printf`**, callee không biết kiểu tham số ở khe nào, nên MSVC bắt buộc caller **sao chép giá trị số thực vào CẢ thanh ghi `XMM` LẪN thanh ghi đa dụng tương ứng** (`movq rdx, xmm1` song song với `XMM1`)! Nếu bạn thấy `movsd xmm1, ...` kèm ngay sau đó là `movq rdx, xmm1` trước lệnh `call`, đó chính là dấu hiệu gọi hàm variadic có tham số số thực trên Windows x64.
- **System V AMD64 ABI (Linux/macOS)**: Tách riêng hai nhóm thanh ghi tham số: tối đa 6 số nguyên trong `RDI, RSI, RDX, RCX, R8, R9` và tối đa 8 số thực trong `XMM0..XMM7`. Khi gọi hàm variadic, caller **bắt buộc ghi số lượng thanh ghi `XMM` đã dùng vào thanh ghi `AL`** (ví dụ `mov eax, 1` trước `call printf` khi in 1 số `double`, và `xor eax, eax` khi in chuỗi/số nguyên thuần túy).
- **Cẩn thận với kiểu `float` trong `printf`**: Theo chuẩn ngôn ngữ C (*default argument promotions*), mọi giá trị `float` truyền vào dấu `...` của hàm variadic đều tự động thăng hạng thành `double` thông qua lệnh **`CVTSS2SD`** trước khi gọi hàm!

### So sánh Số thực (`FCOM` / `FUCOMI` vs `UCOMISD` / `COMISD`) & Xử lý `NaN`

So sánh hai số thực phức tạp hơn số nguyên rất nhiều vì có tới **4 kết quả có thể xảy ra** thay vì 3: nhỏ hơn (`<`), bằng (`==`), lớn hơn (`>`), và **không sắp thứ tự được (unordered)** khi ít nhất một trong hai toán hạng là `NaN`.

Trên x87 cổ điển (trước Pentium Pro), lệnh `FCOM`/`FCOMP` ghi kết quả vào thanh ghi trạng thái FPU (các bit `C3`, `C2`, `C0`) mà CPU chính không nhảy trực tiếp được; mã máy buộc phải chép thanh ghi trạng thái FPU vào `AX` bằng `FNSTSW AX`, sau đó `SAHF` (nạp `AH` vào thanh ghi cờ `EFLAGS`) hoặc `TEST AH, 41h` rồi mới nhảy! Từ Pentium Pro trở đi (và toàn bộ SSE2/AVX), lệnh **`UCOMISS`/`UCOMISD`** (Unordered Compare — không sinh ngoại lệ với `qNaN`, khác `COMISD` sinh ngoại lệ với cả `qNaN` nếu bật mask) ghi thẳng kết quả vào bộ ba cờ **`ZF`, `PF`, `CF`** của thanh ghi `EFLAGS`:

| Kết quả so sánh `UCOMISD a, b` | `ZF` (Zero) | `PF` (Parity) | `CF` (Carry) | Nhánh tương ứng (chú ý: dùng nhánh **không dấu**!) |
| :--- | :---: | :---: | :---: | :--- |
| **`a > b`** | `0` | `0` | `0` | `JA` (*Jump if Above*: `CF=0 && ZF=0`) |
| **`a < b`** | `0` | `0` | `1` | `JB` (*Jump if Below*: `CF=1`) — cẩn thận `NaN` cũng có `CF=1`! |
| **`a == b`** | `1` | `0` | `0` | `JE` kết hợp `JNP` (`ZF=1 && PF=0`) |
| **Unordered (có `NaN`)** | `1` | **`1`** | `1` | **`JP`** (*Jump if Parity*: `PF=1`) |

:::concept Tại sao `UCOMISD` Dùng Nhánh Không dấu (`JA`/`JB`) và Cặp Cờ `JP`/`JNP`?
Một lỗi nhận diện cực kỳ phổ biến của người mới dịch ngược là thấy `ucomisd xmm0, xmm1; ja .label` rồi nhầm tưởng đó là so sánh số nguyên không dấu! Thực chất, thiết kế phần cứng Intel cố tình ánh xạ kết quả so sánh số thực IEEE-754 vào **cờ Carry (`CF`) và cờ Zero (`ZF`)** — thay vì cờ Sign (`SF`) và Overflow (`OF`) — để dành riêng cờ Parity (`PF`) báo hiệu trạng thái **`NaN` (Unordered)**:
- Để kiểm tra chính xác `if (a == b)` trong C (phải trả về `false` nếu có `NaN`), trình biên dịch **không thể** chỉ dùng `je` (vì khi có `NaN`, `ZF` cũng bằng `1`!). Nó bắt buộc sinh cặp lệnh:
  ```nasm
  ucomisd xmm0, xmm1
  jp      .not_equal    ; Nếu PF == 1 (dính NaN) -> nhảy thẳng tới nhánh SAI!
  jne     .not_equal    ; Nếu ZF == 0 (a != b)   -> nhảy tới nhánh SAI!
  ```
- Tương tự, để tránh nhánh phụ khi kiểm tra `if (a > b)` (chỉ đúng khi `CF=0 && ZF=0`, mà `NaN` đặt cả `CF=1, ZF=1`), lệnh **`JA`** kiểm tra chính xác điều kiện `a > b` chỉ trong **1 lệnh duy nhất** mà tự động loại trừ cả `NaN`! Đây là lý do trình biên dịch thường đảo thứ tự toán hạng `ucomisd b, a; ja ...` để dịch `a < b` thành duy nhất 1 lệnh nhảy thay vì phải kiểm tra thêm `jp`.
- Hơn nữa, trong ví dụ `d_max(double a, double b)` của RE4B, khi biên dịch với `-O3` (hoặc `-ffast-math`), GCC/Clang thậm chí xóa luôn cả lệnh so sánh và nhảy, thay bằng duy nhất lệnh **`maxsd xmm0, xmm1`** (hoặc `vminsd`/`vmaxsd` trên AVX)! Lưu ý: `maxsd dst, src` trả về `src` nếu một trong hai là `NaN`, nên trình biên dịch chỉ dùng nó khi thứ tự toán hạng bảo toàn chính xác ngữ nghĩa toán tử ba ngôi `(a > b) ? a : b`.
:::

---

## 6.3. Thao tác Bit trên Số thực: Đảo dấu (`XORPS`) & Trị tuyệt đối (`ANDPS`)

Vì bit dấu của IEEE-754 nằm cô lập hoàn toàn ở bit cao nhất (**MSB** — bit 31 với `float`, bit 63 với `double`) và không dùng biểu diễn bù hai, các phép toán đơn ngôi như **đảo dấu (`-x`)**, **lấy trị tuyệt đối (`fabs(x)`)** và **sao chép dấu (`copysign(x, y)`)** không hề cần đụng đến đơn vị tính toán số thực đắt đỏ (FPU multiplier/adder). Trình biên dịch hiện đại hầu như luôn hạ tầng chúng thành các lệnh logic bit SIMD chạy trong đúng 1 chu kỳ xung nhịp!

### Nhận diện Bộ Mặt nạ Bit Kinh điển trong `.rdata` / `.rodata`

Khi đọc mã hợp ngữ x86-64 của bất kỳ chương trình nào biên dịch bằng GCC, Clang hoặc MSVC, bạn sẽ liên tục bắt gặp các hằng số 128-bit căn chỉnh 16 byte trong `.rdata`/`.rodata` dùng với `XORPS`, `XORPD`, `ANDPS`, `ANDPD`:

```nasm
; --- Phân đoạn .rodata (căn chỉnh 16 byte) ---
.align 16
.LC_SIGN_MASK_F32:   ; Mặt nạ đảo dấu float (-x): bit 31 = 1
    dd 0x80000000, 0x00000000, 0x00000000, 0x00000000  ; (hoặc lặp 4 lần cho vector PS)

.LC_ABS_MASK_F32:    ; Mặt nạ trị tuyệt đối fabsf(x): xóa bit 31
    dd 0x7FFFFFFF, 0x7FFFFFFF, 0x7FFFFFFF, 0x7FFFFFFF

.LC_SIGN_MASK_F64:   ; Mặt nạ đảo dấu double (-x): bit 63 = 1
    dq 0x8000000000000000, 0x0000000000000000

.LC_ABS_MASK_F64:    ; Mặt nạ trị tuyệt đối fabs(x): xóa bit 63
    dq 0x7FFFFFFFFFFFFFFF, 0x7FFFFFFFFFFFFFFF

; --- Phân đoạn .text (GCC / Clang / MSVC x64) ---
; float negate_f(float x) { return -x; }
negate_f:
    xorps   xmm0, xmmword ptr [rip + .LC_SIGN_MASK_F32] ; Lật bit 31 (0 -> 1, 1 -> 0)
    ret

; double abs_d(double x) { return fabs(x); }
abs_d:
    andpd   xmm0, xmmword ptr [rip + .LC_ABS_MASK_F64]  ; Xóa bit 63 về 0
    ret
```

Một câu hỏi thú vị: **Tại sao trình biên dịch không dùng `subss xmm1, xmm0` (tính `0.0f - x`) để đảo dấu `-x`?**
Câu trả lời nằm ở hai chi tiết tinh tế của chuẩn IEEE-754:
1. Nếu `x = +0.0f`, thì `0.0f - (+0.0f)` cho kết quả `+0.0f`, trong khi phép đảo dấu chuẩn `- (+0.0f)` bắt buộc phải ra **`-0.0f`**! Chỉ `XORPS` với `0x80000000` mới bảo toàn chính xác dấu của số `0.0` và `NaN` mà không gây ngoại lệ phần cứng.
2. Về vi kiến trúc, `XORPS` có độ trễ chỉ **1 chu kỳ** và thực thi được trên nhiều cổng ALU vector, trong khi `SUBSS`/`MULSS` tốn **3–4 chu kỳ** và tranh chấp cổng FMA/FP Adder.

### Đối chiếu Thủ thuật Đảo dấu / Xóa dấu Đa kiến trúc trong RE4B

Trong chương về thao tác bit trên số thực của RE4B, Dennis Yurichev biên dịch cùng 3 hàm `my_abs()`, `set_sign()`, `negate()` trên 4 kiến trúc khác nhau và phơi bày những mẫu hợp ngữ cực kỳ thú vị mà kỹ sư dịch ngược đa nền tảng chắc chắn sẽ gặp:

- **MSVC x64 (khi ép kiểu qua `uint32_t` trên stack)**: Dùng bộ ba lệnh thao tác bit trực tiếp trên bộ nhớ **`BTR`** (*Bit Test and Reset*, bit 31), **`BTS`** (*Bit Test and Set*, bit 31) và **`BTC`** (*Bit Test and Complement*, bit 31):
  ```nasm
  movss   dword ptr [rsp+8], xmm0
  btc     dword ptr [rsp+8], 1Fh      ; 0x1F = 31 -> lật bit dấu ngay trên stack!
  movss   xmm0, dword ptr [rsp+8]
  ret
  ```
- **ARM32 (Keil / GCC)**: Dùng lệnh **`BIC r0, r0, #0x80000000`** (*Bit Clear* — tương đương `AND ~mask`) cho `abs`, **`ORR r0, r0, #0x80000000`** cho `set_sign`, và **`EOR r0, r0, #0x80000000`** (*Exclusive OR*) cho `negate`.
- **ARM Thumb-1 (16-bit hẹp)**: Vì lệnh Thumb 16-bit không mã hóa được hằng số `0x80000000` trực tiếp, trình biên dịch sinh ra mẫu dịch bit cực lạ cho `my_abs()`:
  ```gas
  lsls    r0, r0, #1      @ Đẩy bit dấu (bit 31) ra ngoài -> mất hoàn toàn!
  lsrs    r0, r0, #1      @ Dịch phải logic 1 bit -> chèn bit 0 vào vị trí bit 31!
  ```
  Khi nhìn thấy cặp `LSLS reg, reg, #1` nối tiếp `LSRS reg, reg, #1` trên ARM Thumb (hoặc `SHL` + `SHR` 1 bit trên bất kỳ kiến trúc nào), hãy nghĩ ngay tới phép **xóa bit MSB (`x & 0x7FFFFFFF`)** để lấy trị tuyệt đối `fabsf`!
- **Mẹo `ADD r0, r0, #0x80000000` của GCC trên Raspberry Pi (ARM)**: RE4B chỉ ra một kỳ quan trình biên dịch — GCC đôi khi dùng lệnh cộng **`ADD r0, r0, #0x80000000`** thay cho `EOR` để đảo dấu! Về toán học modulo $2^{32}$, cộng $2^{31}$ (`0x80000000`) **không bao giờ ảnh hưởng tới 31 bit thấp** (vì 31 bit thấp của `0x80000000` đều là 0), còn tại bit 31 thì $0 + 1 = 1$ và $1 + 1 = 0$ (bit nhớ ở vị trí 32 bị cắt bỏ) — hoàn toàn tương đương phép `XOR` với `0x80000000`!
- **ARM64 (AArch64)**: Có sẵn lệnh phần cứng dấu phẩy động 1 chu kỳ là **`FABS s0, s0`**, **`FABS d0, d0`** và **`FNEG s0, s0`**, **`FNEG d0, d0`** — gọn gàng và tự tường minh hơn hẳn việc phải tải mặt nạ từ bộ nhớ như x86-64.

---

## 6.4. Nhận diện Vòng lặp Tự động Vector hóa (Auto-Vectorization) `SSE` / `AVX2` / `NEON`

Trong các tệp nhị phân hiện đại biên dịch ở mức tối ưu `-O2`/`-O3` (GCC 12+, Clang 15+, MSVC `/O2`), **tự động vector hóa (auto-vectorization)** được bật mặc định. Điều này tạo ra một trong những hiện tượng dễ gây hoang mang nhất khi mở IDA Pro hay Ghidra: một vòng lặp `for` tính toán đơn giản dài 3 dòng C bỗng biến thành một đồ thị luồng điều khiển (CFG) chằng chịt với **4 đến 6 khối cơ bản (basic blocks) rẽ nhánh liên hoàn** trước và sau vòng lặp!

Hãy xét hai hàm C kinh điển đại diện cho hai nhóm vòng lặp vector hóa phổ biến nhất: **(1) Cộng mảng song song** (Map/Elementwise) và **(2) Tính tổng tích lũy** (Reduction).

```c
// Mẫu A: Phép toán từng phần tử (Elementwise / Map)
void add_arrays(int *a, int *b, int *c, size_t n) {
    for (size_t i = 0; i < n; i++) {
        c[i] = a[i] + b[i];
    }
}

// Mẫu B: Tính tổng tích lũy số thực (Horizontal Reduction)
float sum_floats(const float *arr, size_t n) {
    float acc = 0.0f;
    for (size_t i = 0; i < n; i++) {
        acc += arr[i];
    }
    return acc;
}
```

### Giải phẫu 5 Khối Cấu trúc của Một Vòng lặp Tự động Vector hóa

Khi biên dịch `add_arrays` bằng GCC/Clang với `-O3 -mavx2`, trình biên dịch **không biết trước** tại thời điểm biên dịch xem `n` có đủ lớn không, hay con trỏ `c` có chồng lấn vùng nhớ với `a` hoặc `b` không (vì thiếu từ khóa `restrict`!). Do đó, trình biên dịch bắt buộc dựng khung bảo vệ gồm 5 giai đoạn tuần tự:

```nasm
; === GCC/Clang x86-64 (-O3 -mavx2): add_arrays(RDI=a, RSI=b, RDX=c, RCX=n) ===

; --- GIAI ĐOẠN 1: Kiểm tra ngưỡng số vòng lặp (Trip-Count Check) ---
add_arrays:
    test    rcx, rcx
    je      .L_done                 ; n == 0 -> thoát ngay
    cmp     rcx, 8                  ; AVX2 xử lý 8 int (32 byte) / bước
    jb      .L_scalar_loop          ; Nếu n < 8 -> chạy vòng lặp vô hướng thường

; --- GIAI ĐOẠN 2: Kiểm tra Chồng lấn Bộ nhớ (Runtime Pointer Aliasing Check) ---
; Kiểm tra xem [c .. c + 4*n) có giao với [a .. a + 4*n) hoặc [b .. b + 4*n) không!
    lea     rax, [rdi + 32]         ; a + 8 phần tử (khoảng cách chồng lấn vector)
    cmp     rdx, rax
    jb      .L_check_overlap_a
.L_check_b:
    lea     rax, [rsi + 32]
    cmp     rdx, rax
    jb      .L_check_overlap_b
    jmp     .L_vector_prep

.L_check_overlap_a:
    lea     rax, [rdx + 32]
    cmp     rdi, rax
    jb      .L_scalar_loop          ; PHÁT HIỆN CHỒNG LẤN (a & c)! Phải rơi về scalar để đúng thứ tự!
    jmp     .L_check_b
.L_check_overlap_b:
    lea     rax, [rdx + 32]
    cmp     rsi, rax
    jb      .L_scalar_loop          ; PHÁT HIỆN CHỒNG LẤN (b & c)!

; --- GIAI ĐOẠN 3: Chuẩn bị & Thân vòng lặp Vector Chính (AVX2 Unrolled 2x = 16 int / vòng) ---
.L_vector_prep:
    mov     r8, rcx
    and     r8, -8                  ; r8 = n & ~7 (số phần tử chẵn bội 8)
    xor     eax, eax                ; i = 0
.L_avx2_loop:
    vmovdqu ymm0, ymmword ptr [rdi + rax*4]  ; Nạp 8 int từ a[i..i+7]
    vpaddd  ymm0, ymm0, ymmword ptr [rsi + rax*4] ; Cộng song song 8 cặp int với b[i..i+7]!
    vmovdqu ymmword ptr [rdx + rax*4], ymm0  ; Ghi 8 int kết quả vào c[i..i+7]
    add     rax, 8                           ; Bước nhảy chỉ số += 8 (32 byte)
    cmp     rax, r8
    jne     .L_avx2_loop

    vzeroupper                      ; DẤU HIỆU CHẮC CHẮN CỦA AVX/AVX2: xóa nửa cao YMM tránh phạt SSE!

; --- GIAI ĐOẠN 4: Vòng lặp Vĩ thanh Xử lý Phần dư (Epilogue / Scalar Tail) ---
    cmp     r8, rcx
    je      .L_done                 ; Nếu n chia hết cho 8 -> xong!
.L_scalar_tail:
    mov     r9d, dword ptr [rdi + rax*4]
    add     r9d, dword ptr [rsi + rax*4]
    mov     dword ptr [rdx + rax*4], r9d
    inc     rax
    cmp     rax, rcx
    jne     .L_scalar_tail
.L_done:
    ret
```

:::concept Giải phẫu Nhanh 5 Dấu hiệu Nhận diện Vòng lặp Auto-Vectorization
Khi đọc mã máy tối ưu trong IDA Pro hoặc Ghidra, đừng cố dịch từng dòng của 100 dòng lệnh đó! Hãy nhận diện 5 mẫu cấu trúc sau để gộp toàn bộ cụm khối cơ bản đó thành đúng 1 vòng `for` trong đầu chỉ trong 10 giây:
1. **Nhánh kiểm tra `and reg, -4` / `-8` / `-16` / `-32`**: Mặt nạ bit âm (`0xFFFFFFFC`, `0xFFFFFFF8`, `0xFFFFFFF0`) dùng để cắt phần chia hết cho kích thước vector (4 `int`/`float` cho SSE, 8 cho AVX2, 16 `byte` cho SSE, 32 `byte` cho AVX2).
2. **Cụm so sánh địa chỉ chéo giữa các tham số con trỏ** (`lea rax, [rdi+32]; cmp rdx, rax...`): Đó là **Runtime Aliasing Check** tự sinh bởi compiler (sẽ biến mất nếu tác giả gốc viết `__restrict` hoặc `std::valarray`). Bạn có thể bỏ qua hoàn toàn khối này khi tái dựng logic nghiệp vụ!
3. **Thân vòng lặp nóng có lệnh Packed SIMD + bước nhảy lớn**: Tìm khối cơ bản có cạnh quay ngược (*back-edge*) chứa các lệnh `PADDD`/`ADDPS`/`VPADDD`/`VFMADD213PS` (x86) hoặc `ADD v0.4s, v0.4s, v1.4s` (ARM64) và chỉ số tăng theo bội số `+16`, `+32`, `+64` byte. **Đây chính là phép toán thực sự của vòng lặp.**
4. **Vòng lặp vô hướng giống hệt nằm ngay trước (Peel/Prologue) hoặc ngay sau (Tail/Epilogue)**: Thường có y hệt phép toán (`add`, `imul`, `addss`) nhưng xử lý từng phần tử một (`inc rax` / `add rax, 4`) để căn chỉnh địa chỉ 16-byte hoặc dọn nốt $n \bmod K$ phần tử dư.
5. **Lệnh `VZEROUPPER`** nằm ngay sau vòng lặp AVX2: Dấu mốc kết thúc vùng mã 256-bit để tránh hình phạt chuyển trạng thái AVX $\rightarrow$ SSE khi gọi các hàm thư viện bên ngoài.
:::

### Nhận diện Mẫu Thu gọn Ngang (Horizontal Reduction) và Phép Cộng Tích lũy

Với **Mẫu B (`sum_floats`)**, cần lưu ý một chi tiết thú vị về chuẩn IEEE-754: vì phép cộng số thực **không có tính kết hợp** ($(a + b) + c \neq a + (b + c)$ do làm tròn), trình biên dịch **sẽ không tự động vector hóa `sum_floats`** ở `-O3` thông thường trừ khi bật cờ `-ffast-math` (GCC/Clang) hoặc `/fp:fast` (MSVC)! Ngược lại, với tổng số nguyên (`sum_ints`) có tính kết hợp tuyệt đối modulo $2^{32}$, trình biên dịch luôn tự động vector hóa.

Khi một vòng lặp tích lũy (reduction) được vector hóa bằng AVX2 (8 làn `float` trong `YMM0`), sau khi vòng lặp chính kết thúc, ta có 8 tổng cục bộ nằm trong 8 làn của `YMM0`: $[s_0, s_1, s_2, s_3, s_4, s_5, s_6, s_7]$. Trình biên dịch bắt buộc phải sinh ra một **chuỗi thu gọn ngang (Horizontal Reduction Epilogue)** cực kỳ đặc trưng để cộng 8 làn đó thành 1 số duy nhất trong `XMM0[0]`:

```nasm
; --- Chuỗi Thu gọn Ngang (Horizontal Reduction) 8 float trong YMM0 -> 1 float trong XMM0 ---
    vextractf128 xmm1, ymm0, 1      ; Tách 128-bit cao [s4, s5, s6, s7] sang XMM1
    vaddps       xmm0, xmm0, xmm1   ; XMM0 = [s0+s4, s1+s5, s2+s6, s3+s7]  (còn 4 làn)
    vmovhlps     xmm1, xmm1, xmm0   ; (hoặc vshufps / vpermilpd) đẩy 2 làn cao xuống 2 làn thấp
    vaddps       xmm0, xmm0, xmm1   ; XMM0 = [s0+s4+s2+s6, s1+s5+s3+s7, ...] (còn 2 làn)
    vmovshdup    xmm1, xmm0         ; Nhân bản làn [1] xuống làn [0]
    vaddss       xmm0, xmm0, xmm1   ; XMM0[0] = tổng tất cả 8 làn!
    vzeroupper
```

Mỗi khi thấy một chuỗi 4–6 lệnh không vòng lặp dạng **`VEXTRACTF128`/`VEXTRACTI128` $\rightarrow$ `VADDPS`/`VPADDD` $\rightarrow$ `VPSRLDQ`/`VMOVHLPS`/`VSHUFPS` $\rightarrow$ `VADDSS`/`MOVD`**, bạn biết chắc 100% đó là phép **thu gọn ngang (sum / min / max / dot product)** ở cuối một vòng lặp vector!

### Đối chiếu Mẫu Auto-Vectorization trên ARM64 NEON (ASIMD)

Trên các nhị phân di động (Android/iOS), Apple Silicon và máy chủ ARM64 (AWS Graviton), tập lệnh **NEON (Advanced SIMD)** luôn mặc định hiện diện (không cần kiểm tra CPUID như AVX2). Bảng đọc nhanh ký hiệu thanh ghi ARM64 NEON:
- Thanh ghi 128-bit `V0..V31` (hoặc `Q0..Q31` khi load/store nguyên khối 16 byte).
- Hậu tố chia làn (arrangement specifier): `.16B` (16 byte), `.8H` (8 × 16-bit), `.4S` (4 × 32-bit `int`/`float`), `.2D` (2 × 64-bit `int64`/`double`).

```gas
// ARM64 NEON (Clang/GCC -O3): Vòng lặp nhân-cộng hợp nhất (FMA) cho dot product
// X0 = mảng a, X1 = mảng b, X2 = số phần tử chẵn bội 8 (unroll 2x)
.L_neon_loop:
    ldp     q2, q3, [x0], #32         // Nạp 8 float (32 byte) từ a, tự động tăng X0 += 32!
    ldp     q4, q5, [x1], #32         // Nạp 8 float (32 byte) từ b, tự động tăng X1 += 32!
    fmla    v0.4s, v2.4s, v4.4s       // v0 += v2 * v4 (4 phép FMA song song)
    fmla    v1.4s, v3.4s, v5.4s       // v1 += v3 * v5 (phá chuỗi phụ thuộc bằng 2 accumulator!)
    subs    x2, x2, #8
    b.ne    .L_neon_loop

    // Thu gọn ngang cực gọn nhờ lệnh phần cứng FADDP của ARM64:
    fadd    v0.4s, v0.4s, v1.4s       // Gộp 2 thanh ghi accumulator -> 4 làn
    faddp   v0.4s, v0.4s, v0.4s       // Pairwise add: [a+b, c+d, a+b, c+d]
    faddp   s0, v0.2s                 // Cộng nốt cặp cuối -> kết quả vô hướng trong S0!
```

So với x86-64, mã NEON thường sạch và dễ đọc hơn nhờ chế độ đánh địa chỉ **post-index (`[x0], #32`)** kết hợp cặp **`LDP`/`STP`**, và đặc biệt có các lệnh thu gọn ngang tích hợp sẵn như **`ADDV`** (*Add across Vector* cho số nguyên) và **`FADDP`** (*Floating-point Add Pairwise*).

### Nhận diện Mẫu SIMD Trong Các Hàm Chuỗi & Bộ nhớ (`strlen`, `memchr`, `memcpy`)

Một bài học kinh điển khác trong RE4B là nhận diện các hàm thư viện chuẩn (`glibc`, `musl`, `ucrtbase`) đã được viết tay bằng SIMD. Ví dụ, thay vì đọc từng byte kiểm tra `== 0`, hàm **`strlen()`** tối ưu SSE2/AVX2 kiểm tra **16 hoặc 32 byte cùng một lúc**:

```nasm
; Dấu vân tay kinh điển của strlen() / memchr() tối ưu SSE2 (16 byte/bước)
    pxor    xmm0, xmm0                  ; XMM0 = 16 byte toàn 0x00 (byte NUL cần tìm)
.L_scan_16:
    movdqa  xmm1, xmmword ptr [rax]     ; Đọc 16 byte đã căn chỉnh từ chuỗi
    pcmpeqb xmm1, xmm0                  ; So sánh từng byte với 0x00 -> 0xFF nếu khớp, 0x00 nếu khác
    pmovmskb edx, xmm1                  ; Nén 16 bit dấu (MSB của 16 byte) thành mặt nạ 16-bit trong EDX!
    test    edx, edx                    ; Có byte nào bằng 0x00 không?
    jnz     .L_found_nul                ; Nếu EDX != 0 -> đã chạm ký tự kết thúc chuỗi!
    add     rax, 16
    jmp     .L_scan_16
.L_found_nul:
    bsf     edx, edx                    ; (hoặc TZCNT) Đếm số bit 0 từ phải sang -> vị trí byte NUL đầu tiên!
    add     rax, rdx                    ; Địa chỉ chính xác của byte '\0'
```

:::concept Mẫu Bộ ba `PCMPEQB + PMOVMSKB + BSF/TZCNT` — Nhận diện Ngay Các Hàm Quét Byte SIMD
Mỗi khi thấy bộ ba lệnh **`PCMPEQB`** (hoặc `VPCMPEQB` trên AVX2 với 32 byte) $\rightarrow$ **`PMOVMSKB`** (`VPMOVMSKB`) $\rightarrow$ **`BSF`/`TZCNT`** (hoặc `BSR`/`LZCNT` khi tìm từ cuối lên như `strrchr`), bạn đang đối diện với một thuật toán quét chuỗi/bộ nhớ tốc độ cao:
- Nếu thanh ghi so sánh được xóa về 0 bằng `PXOR`/`VPXOR`: đó là **`strlen`** hoặc vòng quét tìm byte NUL kết thúc.
- Nếu thanh ghi so sánh được phát tán (broadcast) một ký tự `c` ra cả 16/32 byte bằng `PUNPCKLBW` + `PSHUFD` hoặc **`VPBROADCASTB`**: đó là **`strchr`** / **`memchr`**.
- Nếu so sánh hai khối nhớ với nhau (`VPCMPEQB ymm0, ymm1, [rsi]` $\rightarrow$ `VPMOVMSKB eax, ymm0` $\rightarrow$ `CMP eax, -1` / `NOT eax`): đó là **`memcmp`** hoặc **`strcmp`**!
- Trên các CPU có SSE4.2, có thể gặp thêm các lệnh quét chuỗi phần cứng chuyên dụng **`PCMPISTRI`** / **`PCMPISTRM`** (với byte hằng số điều khiển *imm8* — ví dụ `0x08` cho `strlen`, `0x18` cho `strcmp`).
:::

Tương tự, với **`memcpy()`** và **`memset()`**, trình biên dịch GCC/Clang hiện đại thường nội tuyến hóa các phép sao chép kích thước nhỏ/cố định (ví dụ sao chép một cấu trúc 64 byte) thành chuỗi lệnh **`MOVUPS`/`VMOVDQU`** nối tiếp không vòng lặp, hoặc với kích thước lớn dùng vòng lặp `VMOVDQU` kèm kỹ thuật **tải/ghi chồng lấn ở hai đầu (overlapping head/tail copy)** — sao chép 16/32 byte đầu tiên và 16/32 byte cuối cùng thay vì viết vòng lặp đuôi vô hướng — giúp loại bỏ hoàn toàn các nhánh rẽ dự đoán sai.

---

:::modern2026 Hệ sinh thái Vector 2026: AVX-512 Masking, Intel AVX10, ARM64 SVE2/SME & Kiểu Số thực AI (`BF16`/`FP16`/`FP8`) | status=evolved
Từ năm 2020 đến **2026**, bức tranh mã máy số thực và SIMD mà kỹ sư dịch ngược phải đọc đã trải qua ba bước chuyển mình lớn vượt xa tập lệnh SSE2/AVX2 thời kỳ RE4B:

1. **AVX-512 Predicated Masking & Chuẩn hợp nhất Intel AVX10**:
   - Trong mã biên dịch cho máy chủ hiện đại (AMD Zen 4/Zen 5 chạy 512-bit nguyên khối và hệ sinh thái **Intel AVX10.1 / AVX10.2** hợp nhất tập lệnh vector giữa P-core và E-core), vòng lặp vĩ thanh (scalar tail) dài lê thê đang dần biến mất! Thay vào đó, trình biên dịch dùng **8 thanh ghi mặt nạ vị từ `k0–k7`** (`vmovdqu32 zmm0{k1}{z}, [rdi]`, `vaddps zmm0{k1}, zmm1, zmm2`) để chỉ xử lý đúng $n \bmod 16$ làn còn lại ngay trên thân vòng lặp chính mà **không cần rẽ nhánh hay nhảy ra vòng lặp đuôi**. Khi thấy hậu tố `{k1}` hoặc `{k1}{z}` (zero-masking) cùng thanh ghi `ZMM0–ZMM31` (tiền tố mã hóa EVEX 4 byte), hãy đọc mặt nạ bit trong `k1` (thường tạo từ `bzhi` hoặc `kmovw`) để biết số làn đang hoạt động.

2. **ARM64 SVE2 (Scalable Vector Extension 2) & SME (Scalable Matrix Extension)**:
   - Khác với NEON cố định 128-bit, **SVE/SVE2** (trên ARMv9 — chip di động flagship 2024–2026 và máy chủ Neoverse V2/V3) sử dụng mô hình **VLA (Vector-Length Agnostic)**: thanh ghi `Z0–Z31` có độ rộng phần cứng linh hoạt từ 128 đến 2048 bit mà cùng một tệp nhị phân chạy được trên mọi độ rộng! Trong disassembly, dấu hiệu nhận diện SVE2 là lệnh **`WHILELT p0.s, x8, x2`** (tạo thanh ghi mặt nạ vị từ `P0–P15` cho các phần tử còn lại của vòng lặp), lệnh tăng chỉ số **`INCW x8`** (tự tăng theo độ dài vector thực tế của phần cứng lúc chạy!), và các lệnh có hậu tố `/m` (merging) hoặc `/z` (zeroing) đi kèm `p0`. Còn trong các thư viện AI trên Apple M4+ / ARMv9.2+, bạn sẽ gặp thêm **SME/SME2** với thanh ghi ma trận 2 chiều `ZA` (`FMOPA`).

3. **Các Kiểu Số thực Mật độ Cao cho AI (`FP16`, `BF16`, `FP8`) & Lệnh Tích vô hướng Chuyên dụng**:
   - Bên cạnh `float` (FP32) và `double` (FP64), các tệp nhị phân chứa kernel suy luận AI cục bộ (ONNX Runtime, llama.cpp/GGML, PyTorch) năm 2026 sử dụng dày đặc **`FP16`** (1-5-10 bit), **`BF16`** (Brain Float 16: 1-8-7 bit — cùng dải mũ với FP32 nên chuyển đổi từ FP32 sang BF16 chỉ đơn giản là cắt 16 bit thấp hoặc dùng **`VCVTNEPS2BF16`**!), và **`FP8`** (`E4M3` / `E5M2`). Khi dịch ngược mã hiệu năng cao, các cụm lệnh **`VDPBF16PS`** / **`VPDPBUSD`** (AVX-VNNI / AVX-512 VNNI), **`BFMMLA`** / **`SDOT`** / **`UDOT`** (ARM64), hay lệnh ma trận **`TDPBF16PS`** (Intel AMX) chính là dấu vân tay trực diện của phép nhân ma trận (GEMM) hoặc tích chập (Convolution) trong mạng nơ-ron.
:::
