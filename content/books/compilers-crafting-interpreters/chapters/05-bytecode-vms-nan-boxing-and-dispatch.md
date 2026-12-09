# Chương 5: Thiết kế Máy ảo Bytecode (`Stack` vs `Register`), NaN-Boxing, Dispatch & Inline Caching

Không phải ngôn ngữ nào cũng biên dịch thẳng ra mã máy x86-64 hay ARM64 trước khi chạy. Phần lớn các ngôn ngữ năng động và đa nền tảng trên thế giới — từ Python, JavaScript, Lua, WebAssembly cho đến JVM và Erlang BEAM — đều đi qua một lớp trung gian cực kỳ hiệu quả: **Máy ảo Bytecode (Bytecode Virtual Machine)**. Tại sao một trình thông dịch bytecode thiết kế khéo léo lại nhanh hơn trình thông dịch cây AST từ **10 đến 50 lần**, và những bí mật phần cứng nào nằm đằng sau **NaN-Boxing**, **Computed Goto / `musttail`** hay **Inline Caching**? Chương 5 sẽ giải phẫu trọn vẹn thiết kế của một Bytecode VM hiệu năng cao.

---

## 1. Máy ảo Ngăn xếp (Stack VM) vs Máy ảo Thanh ghi (Register VM)

### Lớp 1 — Bài toán & Trực giác Thực tế

Khi bắt tay vào thiết kế tập lệnh (Instruction Set Architecture — ISA) cho máy ảo của riêng mình, quyết định kiến trúc đầu tiên và quan trọng nhất là: **các lệnh bytecode truyền dữ liệu cho nhau bằng cách nào?** Có hai trường phái đối lập thống trị suốt 40 năm qua:
- **Stack-Based VM (JVM, CPython, WebAssembly, Crafting Interpreters `clox`):** Không có khái niệm thanh ghi ở tập lệnh; mọi toán hạng được đẩy lên một **Ngăn xếp Toán hạng (Operand Stack)** và lệnh `ADD` ngầm hiểu là *"rút 2 phần tử trên đỉnh stack, cộng lại, đẩy kết quả về đỉnh stack"*.
- **Register-Based VM (Lua 5.0+, LuaJIT, Luau, Android Dalvik/ART):** Lệnh bytecode chỉ định tường minh vị trí khe nguồn và khe đích nằm trong mảng khung kích hoạt hiện tại (những ô nhớ cục bộ được gọi là "thanh ghi ảo" `R0, R1, ... R255`), ví dụ `ADD R2, R0, R1`.

*(Lưu ý thuật ngữ quan trọng: "Thanh ghi" trong Register VM KHÔNG PHẢI thanh ghi phần cứng `rax/rdi` của CPU, mà là các chỉ số offset tính từ con trỏ đáy khung `frame->regs[i]` trên vùng nhớ Stack của máy ảo!)*

### Lớp 2 — Giải phẫu Cơ chế: Mật độ Bytecode vs Số lượt Dispatch & Lưu lượng Stack

Hãy biên dịch cùng một đoạn vòng lặp tính tổng `sum = 0; for (i = 1; i <= n; i++) sum += i;` sang cả hai kiến trúc (giả sử khe cục bộ `0 = sum`, `1 = i`, `2 = n`, hằng `K0 = 1`) để đếm chính xác số byte mã lệnh và số vòng lặp điều phối thực tế trong thân vòng lặp:

```text
  [A] Stack VM Bytecode (CPython / clox style — lệnh 1–3 bytes):
  Thân vòng lặp (giả sử lặp 1.000.000 lần):
    00: LOAD_LOCAL   0      ; 2 bytes — đẩy `sum` lên đỉnh stack
    02: LOAD_LOCAL   1      ; 2 bytes — đẩy `i` lên đỉnh stack
    04: ADD                 ; 1 byte  — pop 2, cộng, push kết quả
    05: STORE_LOCAL  0      ; 2 bytes — pop đỉnh lưu lại vào `sum`
    07: LOAD_LOCAL   1      ; 2 bytes — đẩy `i`
    09: LOAD_CONST   K0     ; 2 bytes — đẩy hằng `1`
    11: ADD                 ; 1 byte  — pop 2, cộng, push
    12: STORE_LOCAL  1      ; 2 bytes — pop lưu lại vào `i`
    14: LOAD_LOCAL   1      ; 2 bytes — đẩy `i`
    16: LOAD_LOCAL   2      ; 2 bytes — đẩy `n`
    18: CMP_LE_JMP   -18    ; 3 bytes — pop 2, so sánh, nhảy về 00 nếu đúng
  => Thân vòng lặp: 19 bytes | 11 lệnh dispatch/vòng | 18 lần đọc-ghi mảng Stack/vòng!

  [B] Register VM Bytecode (Lua 5.4 / Luau style — lệnh cố định 32-bit ABC):
    |  OpCode (7-8 bit)  |  A (8 bit: dst)  |  B (8-9 bit: src1)  |  C (8-9 bit: src2)  |
  Thân vòng lặp (cùng logic với R0=sum, R1=i, R2=n, K0=1):
    00: ADD    R0, R0, R1   ; 4 bytes — sum = sum + i
    04: ADDK   R1, R1, K0   ; 4 bytes — i = i + 1 (toán hạng hằng K0)
    08: LE     R1, R2       ; 4 bytes — nếu (R1 <= R2) thì nhảy (hoặc FORLOOP gộp 1 lệnh!)
    12: JMP    -16          ; 4 bytes — quay về 00
  => Thân vòng lặp: 16 bytes | 4 lệnh dispatch/vòng (giảm 63%!) | ~9 lần đọc-ghi khung/vòng!
```

So sánh định lượng rõ ràng hai trường phái qua nghiên cứu kinh điển của Davis et al. (2005) và kiến trúc Lua 5.0 / Dalvik:

| Trục Đánh đổi | Stack-Based VM | Register-Based VM |
| :--- | :--- | :--- |
| **Kích thước mỗi lệnh (Code Size)** | Rất nhỏ gọn (1–3 byte/lệnh) -> truyền qua mạng tốt (lý do **WebAssembly** & **JVM** chọn Stack VM!). | Lớn hơn ~20–30% trên chương trình tổng quát vì phải mã hóa 3 chỉ số `A, B, C` thành từ 32-bit. |
| **Số lượt Dispatch mỗi biểu thức** | Rất cao (tốn thêm các lệnh `LOAD`/`STORE`/`DUP`/`SWAP` để xoay toán hạng trên đỉnh stack). | **Ít hơn 30%–47%** số lệnh thực thi động! Đây là nhân tố thắng lợi lớn nhất cho tốc độ thông dịch. |
| **Độ phức tạp Trình biên dịch** | Cực kỳ đơn giản: duyệt cây AST theo Post-order là sinh thẳng ra mã Stack trong 1 lượt không cần cấp phát thanh ghi! | Phức tạp hơn: Frontend phải cấp phát thanh ghi ảo cho biểu thức tạm (`R_tmp`) và giải phóng tái sử dụng khe. |
| **Lấy lệnh & Giải mã (Fetch/Decode)** | Phải đọc biến độ dài (`1` rồi nhảy `2` hoặc `3` byte) -> tốn nhiều phép dịch bit hoặc kiểm tra độ dài. | Cố định 32-bit (như ARM/RISC-V!): giải mã `op = ins & 0xFF`, `A = (ins >> 8) & 0xFF` song song tức thì bằng bitwise! |

### Lớp 3 — Đánh giá 2026 & Trade-offs

Nếu mục tiêu hàng đầu là **kích thước tệp nhị phân truyền qua mạng và trình biên dịch đơn giản** (như WebAssembly chạy trên trình duyệt hay bytecode thực thi nhanh kèm JIT compiler đứng sau), **Stack VM** vẫn rất hợp lý vì khi JIT biên dịch Stack bytecode thành SSA IR, mọi phép `push`/`pop` đỉnh stack đều tự động biến mất! Ngược lại, nếu runtime của bạn dành phần lớn thời gian chạy ở **chế độ Thông dịch (Interpreter)** hoặc trên thiết bị nhúng/game (như Lua, Luau của Roblox, hay Dalvik cũ), **Register VM** là lựa chọn vượt trội rõ rệt.

---

## 2. Biểu diễn Giá trị Động: Pointer Tagging vs NaN-Boxing

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong ngôn ngữ kiểu động (Python, JavaScript, Lua, Ruby), một biến cục bộ `x` hoặc khe thanh ghi `R0` có thể chứa lúc thì số nguyên `42`, lúc thì số thực `3.14159`, lúc thì `true`, lúc thì con trỏ tới một chuỗi hay bảng băm dài 1 KB. Nếu dùng cách ngây thơ nhất trong C là một `struct TaggedValue` gồm thẻ kiểu + vùng giá trị `union`:
```c
typedef struct { ValueType type; union { double num; Obj *ptr; } as; } TaggedValue; // 16 bytes!
```
Bạn lập tức bị **phình gấp đôi bộ nhớ (16 bytes thay vì 8 bytes)** cho mọi phần tử trong mảng và ngăn xếp VM, làm giảm một nửa sức chứa của CPU Cache L1/L2 và vượt quá kích thước truyền qua 1 thanh ghi 64-bit (`rax`) theo chuẩn C ABI! Làm sao nhét **tất cả các kiểu động** (kể cả số thực `double` 64-bit!) vào **ĐÚNG 8 BYTES (64-bit)** duy nhất?

### Lớp 2 — Giải phẫu Cơ chế: Pointer Tagging (Smi) vs IEEE 754 NaN-Boxing

Có hai kỹ thuật nén giá trị động vừa khít **64 bit** đang vận hành trên hầu hết mọi ngôn ngữ thế giới:

#### Kỹ thuật A — Pointer Tagging / Smi (V8, OCaml, Ruby CRuby, Erlang BEAM)
Lợi dụng thực tế mọi đối tượng Heap được cấp phát căn chỉnh theo bội số của **8 byte** (hoặc 4 byte): **3 bit thấp nhất (`bits 2..0`) của mọi con trỏ hợp lệ luôn bằng `000`!** Vì vậy ta dùng bit thấp nhất làm cờ phân biệt:
- **Bit `0 == 0` (Small Integer — Smi):** Chứa số nguyên nhỏ trực tiếp bằng cách dịch trái 1 bit (`val << 1`, như OCaml 63-bit integer hoặc V8 31-bit Smi). Cộng hai Smi `a + b` chỉ là `(a + b)` trực tiếp không cần bỏ thẻ nếu cùng dịch trái 1 bit!
- **Bit `0 == 1` (Heap Pointer):** Đánh dấu đây là con trỏ trỏ tới Heap Object (bao gồm cả số thực `double` bị *Boxed* trên Heap nếu không có thẻ riêng!). Khi giải tham chiếu, chỉ cần trừ 1 hoặc che mask `ptr & ~0x7ULL`.

#### Kỹ thuật B — IEEE 754 NaN-Boxing (LuaJIT, SpiderMonkey, JavaScriptCore, `clox`)
Nhược điểm lớn của Pointer Tagging là số thực `double` (vốn cần trọn vẹn 64 bit) phải bị **Box lên Heap** (`HeapNumber`) — cực kỳ chậm trong tính toán khoa học/game 3D! **NaN-Boxing** giải quyết phép nghịch lý *"nhét 64-bit double + con trỏ + tag vào đúng 64 bit"* bằng cách khai thác lỗ hổng của chuẩn số thực dấu phẩy động IEEE 754:

```text
  Chuẩn IEEE 754 Double-Precision (64-bit):
  [63] Sign (1b) | [62..52] Exponent (11b) | [51] Quiet bit | [50..0] Mantissa Payload (51 bits!)

  Quy tắc IEEE 754:
  - Khi tất cả 11 bit Exponent đều là 1 (0x7FF) VÀ Mantissa != 0 => Giá trị là NaN (Not-a-Number).
  - Phần cứng CPU chỉ phát sinh ĐÚNG 1 mẫu bit NaN chuẩn tắc (Canonical Quiet NaN):
      0x7FF8_0000_0000_0000  (Sign=0, Exp=0x7FF, Quiet=1, Payload=0)
  - Nghĩa là TOÀN BỘ ~2^51 tổ hợp bit có Prefix 0x7FFC... / 0xFFFC... KHÔNG BAO GIỜ là số thực hợp lệ!
```

Lợi dụng khoảng không gian 50-bit payload bỏ trống này, cộng với thực tế phần cứng 64-bit phổ biến chỉ dùng **48 bit thấp (`0x0000_FFFF_FFFF_FFFF`)** cho địa chỉ ảo không gian người dùng (bits `48..63` phải bằng `0` trên User Space x86-64/ARM64):

```c
#include <stdint.h>
#include <string.h>

typedef uint64_t Value;

#define QNAN      ((uint64_t)0x7ffc000000000000ULL) // Bit 62..50 = 1 (Quiet NaN + Intel Indefinite sentinel)
#define SIGN_BIT  ((uint64_t)0x8000000000000000ULL) // Bit 63 = 1 đánh dấu Heap Object Pointer
#define TAG_NIL   1ULL  // QNAN | 1
#define TAG_FALSE 2ULL  // QNAN | 2
#define TAG_TRUE  3ULL  // QNAN | 3

static inline int is_number(Value v) { return (v & QNAN) != QNAN; }
static inline int is_obj(Value v)    { return (v & (QNAN | SIGN_BIT)) == (QNAN | SIGN_BIT); }

static inline Value num_to_val(double d) {
    Value v;
    memcpy(&v, &d, sizeof(d)); // An toàn Strict Aliasing (trình biên dịch tối ưu thành 0 lệnh!)
    return v;
}
static inline double val_to_num(Value v) {
    double d;
    memcpy(&d, &v, sizeof(d));
    return d;
}
static inline Value obj_to_val(void *ptr) {
    return (Value)(SIGN_BIT | QNAN | (uint64_t)(uintptr_t)ptr);
}
static inline void *val_to_obj(Value v) {
    return (void *)(uintptr_t)(v & ~(SIGN_BIT | QNAN)); // Giữ lại đúng 48 bit địa chỉ!
}
```

:::modern2026 Cạm bẫy Năm 2026 của NaN-Boxing trước LA57 (5-Level Paging) & ARM64 TBI | status=evolved
Một sai lầm chết người khi mang mã NaN-boxing thập niên 2010 lên hạ tầng máy chủ và di động năm 2026:
1. **x86-64 LA57 (5-Level Paging):** Khi nhân Linux bật phân trang 5 cấp để hỗ trợ không gian địa chỉ rộng hơn, địa chỉ ảo user-space mở rộng từ **48 bit lên 57 bit**! Nếu ứng dụng nhận một con trỏ nằm trên bit 48..56, câu lệnh `v & 0x0000FFFFFFFFFFFF` sẽ **cắt đứt các bit địa chỉ cao và gây lỗi Segfault ngẫu nhiên**! (Hoặc trong JIT/Heap cần dùng `mmap` với hint dưới `47-bit` hoặc chuyển sang **Pointer Compression 32-bit** như V8/LuaJIT64).
2. **ARM64 Top-Byte Ignore (TBI) & HWASAN/MTE:** Trên ARM64 Android/Apple Silicon/Linux mới, 8 bit cao nhất (`bits 56..63`) thường được phần cứng dùng để gắn **Memory Tag (MTE)** bảo mật chống Use-After-Free! Đóng gói NaN-boxing đè lên bits `50..63` trực tiếp xung đột với MTE nếu không dịch chuyển con trỏ (`ptr >> 3` nhờ căn chỉnh 8-byte để nới trần tới 51 bit!).
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs

- Chọn **NaN-Boxing** nếu ngôn ngữ coi số thực `double` là kiểu số mặc định (LuaJIT, JS SpiderMonkey, `clox`) và bạn kiểm soát được vùng địa chỉ Heap nằm dưới 47–48 bit (ví dụ tự cấp phát Heap Arena riêng bằng `mmap`).
- Chọn **Pointer Tagging + V8 Pointer Compression (32-bit offset cộng với Base 4GB Cage)** nếu bạn muốn hỗ trợ số nguyên 63-bit/31-bit siêu nhanh, tương thích hoàn hảo với MTE/LA57 và tiết kiệm tới 40–50% RAM cho các mảng đối tượng lớn trên máy chủ 64-bit!

---

## 3. Vòng lặp Điều phối (Dispatch Loops): `switch` vs Computed Goto vs `musttail`

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong một máy ảo Bytecode thông dịch, vòng lặp đọc từng opcode và nhảy tới đoạn mã xử lý tương ứng (**Dispatch Loop**) là điểm nóng số một tiêu tốn từ **30% đến 70%** tổng thời gian CPU! Bạn viết một vòng lặp C chuẩn mực nhất quả đất:

```c
for (;;) {
    uint8_t op = *ip++;
    switch (op) {
        case OP_ADD:  /* ... */ break;
        case OP_LOAD: /* ... */ break;
        case OP_JLT:  /* ... */ break;
    }
}
```

Nghe tưởng như vô hại, nhưng khi đo bằng `perf stat` trên CPU thật, vòng lặp `switch` này lại chậm hơn **Direct Threaded Code** từ **1,5 đến 2,5 lần** dù thực hiện cùng một số lượng phép cộng! Tại sao lại có chênh lệch lớn đến vậy?

### Lớp 2 — Giải phẫu Cơ chế: Thảm họa BTB Branch Misprediction & Ba Kiến trúc Dispatch

Để hiểu nguyên nhân, hãy nhìn xuống bộ dự đoán nhánh phần cứng của CPU: **Branch Target Buffer (BTB)** *(xem chi tiết vi kiến trúc BTB trong chuyên luận `agner-optimizing-assembly`)*.

1. **Cách `switch` sụp đổ trong BTB:** Trình biên dịch C biên dịch toàn bộ khối `switch` thành **ĐÚNG MỘT lệnh nhảy gián tiếp `jmp [rax*8 + jump_table]` duy nhất** nằm ở đầu vòng `for (;;)`, và mọi nhánh `case` đều nhảy quay lại đúng điểm đó! Kết quả là **tất cả 100 opcode** dùng chung **một ô lịch sử dự đoán duy nhất trong BTB**! Nếu chuỗi lệnh bytecode là `LOAD -> ADD -> JLT -> LOAD -> ADD -> JLT`, bộ dự đoán nhánh thấy lịch sử tại `jmp` vừa nhảy tới `ADD` nên đoán tiếp tục nhảy tới `ADD` — và **trượt sai 60%–85% số lần**, mỗi lần trượt lãng phí **15–20 chu kỳ Pipeline Flush**!
2. **Direct Threaded Code / Computed Goto (Phần mở rộng GCC/Clang `&&label`):**
   ```c
   static const void *dispatch_table[] = { &&L_LOAD, &&L_ADD, &&L_JLT, &&L_HALT };
   #define DISPATCH() goto *dispatch_table[*ip++]

   DISPATCH();
   L_LOAD:
       regs[A] = locals[B];
       DISPATCH(); // Lệnh jmp gián tiếp RIÊNG BIỆT cho OP_LOAD!
   L_ADD:
       regs[A] = regs[B] + regs[C];
       DISPATCH(); // Lệnh jmp gián tiếp RIÊNG BIỆT cho OP_ADD!
   ```
   Bây giờ `L_LOAD` có lệnh nhảy riêng ở địa chỉ máy `0x401120`, `L_ADD` có lệnh nhảy riêng ở `0x401180`. BTB ghi nhớ riêng biệt: *"sau `0x401120` (LOAD) thường tới `L_ADD`, sau `0x401180` (ADD) thường tới `L_JLT`"*! Tỷ lệ đoán trúng nhảy vọt lên **85–95%** trên các đoạn mã thẳng lặp lại!
3. **Bẫy của Computed Goto & Giải pháp Năm 2026: Tail-Call Dispatch (`[[clang::musttail]]`):**
   Computed Goto đặt toàn bộ 100–200 handler opcode vào bên trong **MỘT hàm C khổng lồ duy nhất** (`vm_exec()`, dài 5.000 dòng). Điều đó tạo thảm họa mới cho bộ cấp phát thanh ghi của GCC/Clang: một vài opcode lạnh hiếm dùng (như xử lý ngoại lệ hay gọi FFI) cần rất nhiều thanh ghi, ép trình biên dịch **spill các thanh ghi nóng (`ip`, `sp`, `regs`) ra Stack ngay ở đầu/cuối hàm**, hủy hoại hiệu năng toàn bộ vòng lặp!

   Kỹ thuật đột phá của giai đoạn 2021–2026 (ứng dụng thành công trên **Protobuf**, **WebAssembly**, và **CPython 3.13/3.14 Tail-Call Interpreter**) là **Tail-Call Dispatch**: tách **MỖI opcode thành một hàm C riêng biệt nhỏ gọn** có cùng chữ ký thanh ghi, rồi ép trình biên dịch chuyển lời gọi cuối thành lệnh `jmp` trực tiếp (Zero-Stack Frame!) qua thuộc tính `[[clang::musttail]]`:

```c
// Tail-Call Interpreter (C23 / Clang 19+ [[clang::musttail]])
// Các tham số (ip, regs, stack, table) nằm CỐ ĐỊNH trong thanh ghi ABI (rdi, rsi, rdx, rcx)!
typedef Value (*OpHandler)(const uint8_t *ip, Value *regs, const OpHandler *table);

#define NEXT() [[clang::musttail]] return table[*ip](ip + 1, regs, table)

Value op_load(const uint8_t *ip, Value *regs, const OpHandler *table) {
    uint8_t dst = ip[0], src = ip[1];
    regs[dst] = regs[src];
    ip += 2;
    NEXT(); // Biên dịch thành: jmp [rcx + rax*8] — KHÔNG đẩy stack frame!
}

Value op_add(const uint8_t *ip, Value *regs, const OpHandler *table) {
    regs[ip[0]] = regs[ip[1]] + regs[ip[2]];
    ip += 3;
    NEXT(); // Có lệnh jmp gián tiếp riêng cho BTB, LẠI KHÔNG làm spill thanh ghi chéo nhau!
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Kiến trúc **Tail-Call Interpreter (`musttail`)** đang dần thay thế Computed Goto truyền thống trên các VM viết bằng C/C++ hiện đại hỗ trợ Clang/GCC mới (CPython 3.14 ghi nhận tăng tốc ~9–15% chỉ bằng chuyển sang tail-call dispatch mà không đụng tới JIT!). Tuy nhiên, `[[clang::musttail]]` chưa được MSVC Windows hỗ trợ đồng nhất ở mọi phiên bản (hoặc đôi khi cần biên dịch bằng Clang-cl), nên các dự án đa nền tảng thường duy trì cả nhánh **Tail-Call** cho Clang/GCC lẫn fallback **Computed Goto** / **`switch` chuẩn ANSI C**.

---

## 4. Inline Caching (IC) & Object Shapes (Hidden Classes)

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong Python hay JavaScript, mọi đối tượng về bản chất giống một bảng từ điển động (Hash Map): bất cứ lúc nào mã nguồn cũng có thể gán thêm `user.age = 25;`. Nếu mỗi lần đọc `point.x` bên trong một vòng lặp chạy 10 triệu lần, VM lại phải băm chuỗi `"x"`, dò bảng băm của đối tượng `point` (tốn 50–100 nano-giây và hàng tá Cache Miss), tốc độ sẽ chậm hơn C hàng trăm lần! Nhưng trên thực tế, 99% đối tượng tạo từ cùng một hàm khởi tạo (`new Point(x, y)`) đều có **cùng hệt các trường theo đúng một thứ tự**. Làm sao biến thao tác tra bảng băm `point.x` thành **1 phép cộng offset bộ nhớ `*(ptr + 8)`** mà vẫn giữ nguyên tính động hoàn toàn?

### Lớp 2 — Giải phẫu Cơ chế: Object Shapes (Hidden Classes) & Monomorphic -> PIC -> Megamorphic

Giải pháp kinh điển xuất phát từ VM ngôn ngữ Self (1989) và trở thành trái tim của V8, SpiderMonkey, JavaScriptCore, LuaJIT và Ruby YJIT là sự kết hợp giữa **Object Shapes (Hidden Classes / Maps)** và **Inline Caching (IC)**:

1. **Tách Cấu trúc ra khỏi Giá trị (`Shape` + `Slots`):**
   Thay vì mỗi đối tượng `Point` lưu một bảng băm riêng chứa tên `"x"`, `"y"`, toàn bộ các đối tượng chia sẻ một **Cây Chuyển tiếp Shape (Shape Transition Tree)** dùng chung:
   - Ban đầu `p = {}` trỏ vào `Shape#0 (empty)`.
   - Khi chạy `p.x = 10`, runtime đi theo cạnh chuyển tiếp `Shape#0 --"x"--> Shape#1 { "x": offset 0 }` và lưu `10` vào `p->slots[0]`.
   - Khi chạy `p.y = 20`, runtime đi theo cạnh `Shape#1 --"y"--> Shape#2 { "x": offset 0, "y": offset 1 }` và lưu `20` vào `p->slots[1]`.
   - Mọi đối tượng `Point` khác khởi tạo cùng trình tự sẽ trỏ về **CÙNG MỘT CON TRỎ `Shape#2`**!

2. **Ba Trạng thái của Bộ đệm Nội tuyến (Inline Cache — IC):**
   Tại chính vị trí lệnh bytecode `GET_PROP R_dst, R_obj, "x"`, VM gắn kèm một ô nhớ đệm nhỏ (`IC_Slot`) ghi nhớ kết quả lần tra trước:

```text
  [1. Uninitialized] ──(gặp Shape#2)──> [2. MONOMORPHIC IC]
                                         Cache: { shape: Shape#2, offset: 0 }
                                         Fast-path: if (obj->shape == cache.shape) return obj->slots[0];
                                                    (Đúng 2 lệnh CMP + LOAD! ~1-2 ns!)
                                                |
                                    (gặp thêm Shape#5 { y, x } ở cùng vị trí code!)
                                                v
                                       [3. POLYMORPHIC IC (PIC) — 2..4 cặp]
                                         Cache: [ (Shape#2 -> off 0), (Shape#5 -> off 1) ]
                                         Fast-path: quét tuyến tính tối đa 4 cặp shape!
                                                |
                                    (vượt quá 4 shapes khác nhau ở cùng 1 điểm gọi!)
                                                v
                                       [4. MEGAMORPHIC IC]
                                         Thoái hóa về Global Megamorphic Stub Hash Cache
                                         hoặc tra bảng băm Shape trực tiếp (~15-30 ns).
```

:::concept Giải phẫu Bộ đôi Shape Transition Tree & Inline Cache (IC)
Điểm then chốt biến ngôn ngữ động thành nhanh như struct C tĩnh nằm ở sự bất biến của **Shape (Hidden Class)**:
- **Shape là cấu trúc dùng chung bất biến (Shared Immutable Descriptor):** Mọi đối tượng tạo cùng thứ tự gán thuộc tính trỏ về cùng một `Shape*` — bản thân `Point` trên Heap chỉ lưu `[Shape*, slot0, slot1, ...]` hoàn toàn không chứa tên trường!
- **IC dùng địa chỉ con trỏ `Shape*` làm khóa kiểm tra $O(1)$:** Chỉ cần một lệnh so sánh con trỏ (`cmp [rdi], expected_shape_ptr`) là biết chắc chắn 100% trường `.x` nằm ở `offset 0` và `.y` nằm ở `offset 1`! Không băm chuỗi, không tìm kiếm từ điển!
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong các ứng dụng thực tế (kể cả JavaScript/TypeScript hay Python hiện đại với PEP 659 *Specializing Adaptive Interpreter*), giữ cho các vị trí đọc thuộc tính nóng ở trạng thái **Monomorphic** (tối đa **Polymorphic** 2–4 shapes) là bí quyết tối thượng để VM và JIT tạo ra mã máy nhanh gần bằng C++. Ngược lại, một hàm tiện ích nhận 10 kiểu đối tượng có cấu trúc JSON khác nhau sẽ đẩy ô IC sang trạng thái **Megamorphic**, không chỉ làm chậm bước tra cứu ở Bytecode VM mà còn chặn đứng khả năng nội tuyến suy đoán ở tầng JIT (Chương 6). Vì thế các engine năm 2026 luôn khởi tạo đầy đủ thuộc tính của đối tượng theo đúng thứ tự cố định trong constructor để không làm rẽ nhánh Shape Transition Tree.
