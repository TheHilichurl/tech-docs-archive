# Chương 1: Nguyên lý Dịch ngược, Hàm Thuần & So sánh Đa Kiến trúc (x86-64 · ARM64 · MIPS)

Dịch ngược mã nhị phân (*Reverse Engineering*) không phải là công việc "đọc thuộc lòng" hàng trăm lệnh hợp ngữ một cách máy móc, mà là nghệ thuật **nhận diện mẫu sinh mã của trình biên dịch** (*compiler code patterns*). Mọi chương trình viết bằng C hay C++ — dù phức tạp đến đâu — khi đi qua bộ dịch của MSVC, GCC hay Clang đều được hạ bậc thành những tổ hợp hữu hạn, lặp đi lặp lại của lệnh CPU. Hiểu cách cùng một đoạn mã C đơn giản nhất (một hàm rỗng, một hàm trả về hằng số, hay lời gọi `printf("hello, world\n")`) biến hình ra sao trên **x86**, **x86-64**, **ARM / Thumb-2 / ARM64** và **MIPS** chính là nền tảng quyết định tốc độ đọc hiểu mọi tệp thực thi về sau.

Chương này tổng hợp, đối chiếu và mở rộng toàn bộ các mẫu nền tảng mở đầu Phần I (*Code Patterns*) trong bộ tài liệu nguồn mở *Reverse Engineering for Beginners* của Dennis Yurichev, đồng thời trang bị bản đồ tư duy đa kiến trúc cho người phân tích mã máy hiện đại.

---

## 1.1. Bản chất của CPU, Mã máy, Trình biên dịch & Triết lý CISC vs RISC

### Chuỗi biến đổi từ ngôn ngữ bậc cao xuống mã nhị phân

Con người và vi xử lý tư duy ở hai tầng trừu tượng đối lập nhau. Con người dễ dàng thiết kế thuật toán bằng cấu trúc dữ liệu, vòng lặp và hàm trong C/C++; còn vi xử lý (CPU) chỉ hiểu chuỗi byte gọi là **mã máy (machine code)**, biểu diễn các thao tác nguyên thủy: di chuyển dữ liệu giữa thanh ghi và RAM, cộng trừ nhân chia, dịch bit và rẽ nhánh.

```
Mã nguồn C/C++ (.c, .cpp)
      │  [1. Tiền xử lý & Phân tích cú pháp — Frontend]
      ▼
Biểu diễn trung gian (IR: GIMPLE/RTL ở GCC, LLVM IR ở Clang, HIR/LIR ở MSVC)
      │  [2. Tối ưu hóa độc lập & phụ thuộc kiến trúc — Middle-end / Optimizer]
      ▼
Hợp ngữ đặc thù ISA (.s / .asm) ──► Trình hợp dịch (Assembler) ──► Tệp đối tượng (.obj / .o)
      │  [3. Liên kết biểu tượng & thư viện — Linker]
      ▼
Tệp thực thi nhị phân (PE .exe/.dll · ELF · Mach-O)
```

Trong quá trình dịch ngược, ta đi ngược mũi tên trên: dùng **trình tháo gỡ mã (disassembler)** như IDA Pro, Ghidra, Binary Ninja hoặc `objdump` để chuyển mã máy về **hợp ngữ (assembly)**, sau đó tái dựng lại ý đồ thuật toán C/C++ ban đầu.

Bốn khái niệm cốt lõi cần nắm chắc trước khi đọc dòng hợp ngữ đầu tiên:

1. **Tập lệnh kiến trúc (ISA — Instruction Set Architecture)**: Bản "hợp đồng" giữa phần mềm và phần cứng, định nghĩa tập thanh ghi, định dạng mã hóa lệnh, mô hình bộ nhớ và quy tắc xử lý ngoại lệ. x86, ARM32, Thumb-2, ARM64 (AArch64) và MIPS là các ISA khác nhau.
2. **Thanh ghi đa dụng (GPR — General Purpose Register)**: Hãy hình dung thanh ghi như những **biến tạm không có kiểu dữ liệu (untyped)** nằm ngay trong lõi CPU với tốc độ truy cập tính bằng 1 chu kỳ xung nhịp. Kiến trúc x86 32-bit chỉ có khoảng 8 GPR (`EAX`..`EDI`), x86-64 nâng lên 16 (`RAX`..`R15`), ARM32 có 16 (`R0`..`R15`), còn ARM64 (`X0`..`X30`) và MIPS (`$0`..`$31`) cung cấp tới 31–32 GPR. Vì thanh ghi không mang thông tin kiểu (`int`, `float*`, `char*`), cùng một thanh ghi `EAX` hay `X0` ở lệnh này có thể chứa số nguyên có dấu, nhưng hai lệnh sau đã chứa địa chỉ chuỗi ký tự.
3. **Cú pháp Intel vs Cú pháp AT&T**: Trên nền x86/x86-64 tồn tại hai cách viết hợp ngữ phổ biến:
   - **Cú pháp Intel** (MSVC, IDA Pro, NASM, `gcc -S -masm=intel`): dạng `<lệnh> <đích>, <nguồn>` — tương tự phép gán `dst = src` (hoặc thứ tự tham số `memcpy(dst, src, n)` trong C). Ví dụ: `mov eax, 123` hay `mov dword ptr [ebp-4], eax`.
   - **Cú pháp AT&T** (mặc định của GNU `as`, `gcc -S`, `objdump` trên Linux/UNIX): đảo ngược thành `<lệnh> <nguồn>, <đích>` — hãy hình dung dấu mũi tên `src -> dst`. Mọi thanh ghi mang tiền tố `%` (`%eax`), hằng số mang tiền tố `$` (`$123`), địa chỉ bộ nhớ dùng ngoặc tròn `(%esp)` thay vì ngoặc vuông `[esp]`, và tên lệnh gắn hậu tố kích thước toán hạng: `b` (byte — 8-bit), `w` (word — 16-bit), `l` (long — 32-bit), `q` (quad — 64-bit). Ví dụ: `movl $123, %eax`.
4. **Bản dựng Gỡ lỗi (`-O0` / `/Od`) vs Bản dựng Tối ưu (`-O2`, `-O3` / `/O2`, `/Ox`)**: Khi tắt tối ưu hóa, trình biên dịch sinh mã trung thành gần như từng dòng với mã nguồn C (dài dòng, nhiều biến tạm đổ ra stack, giữ nguyên khung hàm), cực tốt để học các mẫu cơ bản. Ngược lại, phần mềm thương mại phát hành thực tế hầu như luôn biên dịch với `-O2`/`-O3` hoặc `/O2` — lúc đó trình biên dịch sẽ xóa bỏ khung ngăn xếp thừa, đổi lệnh nhân/chia thành dịch bit, nội tuyến hóa (inline) hàm nhỏ, sắp xếp lại khối cơ bản và dùng các mẹo mã máy tinh vi để tiết kiệm từng byte và chu kỳ CPU.

### Đối chiếu Triết lý Kiến trúc: x86/x86-64, Ba thế hệ ARM và MIPS

Một sự khác biệt sâu sắc ảnh hưởng trực tiếp tới hình thái mã máy mà người dịch ngược quan sát thấy nằm ở **độ dài lệnh** và **mô hình truy cập bộ nhớ**:

- **x86 và x86-64 (CISC — Complex Instruction Set Computer)**: Độ dài lệnh **biến thiên từ 1 đến 15 byte**. Nhờ không bị bó hẹp trong 4 byte cố định, một lệnh x86 có thể nhúng thẳng hằng số 32-bit (thậm chí 64-bit với `MOVABS`), trực tiếp đọc-sửa-ghi ô nhớ trong cùng một lệnh (như `add dword [rbp-4], 1`), và có các lệnh chuyên dụng thao tác ngăn xếp (`PUSH`, `POP`, `CALL`, `RET`, `LEAVE`). Vì tính tương thích ngược kéo dài từ CPU 16-bit 8086 (1978), phần mở rộng 64-bit (x86-64) giữ nguyên hầu hết cấu trúc mã hóa cũ và chỉ bổ sung tiền tố `REX` cùng 8 thanh ghi `R8`–`R15`.
- **Hệ sinh thái ARM (Ba ISA riêng biệt)**:
  1. **ARM mode (A32 — 32-bit cổ điển)**: Mọi lệnh có độ dài **cố định 4 byte (32 bit)**, căn chỉnh địa chỉ chia hết cho 4. Lợi thế là bộ giải mã đơn giản và tính địa chỉ lệnh kế tiếp cực dễ, nhưng mật độ mã (code density) kém — chiếm nhiều bộ nhớ flash/ROM trên thiết bị nhúng.
  2. **Thumb (T16) & Thumb-2 (T32)**: Để tiết kiệm dung lượng bộ nhớ cho điện thoại di động và vi điều khiển, ARM thiết kế chế độ **Thumb** với lệnh ngắn cố định **2 byte (16 bit)**, cho phép mã ARM và Thumb cùng tồn tại trong một tệp thực thi (chuyển chế độ thông qua bit thấp nhất của địa chỉ đích trong lệnh `BX`/`BLX`). Đến thời ARMv7, **Thumb-2** ra đời: không phải là "trộn lẫn ARM và Thumb", mà là bản mở rộng bổ sung các lệnh 32-bit mã hóa bằng tiền tố `0xE8`–`0xFF` ngay bên trong tập lệnh Thumb 16-bit, đạt mật độ mã gần bằng Thumb mà vẫn đủ mạnh ngang ARM mode. Phần lớn ứng dụng iOS 32-bit (Xcode mặc định) và firmware Cortex-M đều biên dịch ở Thumb-2.
  3. **ARM64 (AArch64 / ARMv8-A trở lên)**: Một kiến trúc 64-bit thiết kế mới hoàn toàn sạch sẽ: **xóa bỏ hẳn chế độ Thumb/Thumb-2**, quay về độ dài lệnh **cố định 4 byte**, nhân đôi số thanh ghi đa dụng lên **31 thanh ghi 64-bit (`X0`–`X30`)** kèm nửa thấp 32-bit (`W0`–`W30`), loại bỏ khả năng ghi trực tiếp vào `PC` như một thanh ghi thông thường, và chuẩn hóa lệnh `RET`.
- **MIPS (RISC kinh điển — 32-bit / 64-bit)**: Độ dài lệnh cố định **4 byte**, kiến trúc **Load/Store thuần túy** (chỉ `LW`/`SW` chạm vào RAM, mọi phép toán chỉ thực hiện trên thanh ghi), sở hữu 32 thanh ghi (ký hiệu theo số `$0`..`$31` hoặc theo vai trò `$zero`, `$v0`, `$a0`, `$t0`, `$s0`, `$gp`, `$sp`, `$fp`, `$ra`). Đặc sản khó quên nhất của MIPS khi dịch ngược là thanh ghi hằng số 0 (`$0`/`$zero`), con trỏ toàn cục (`$gp`) và **khe trễ rẽ nhánh (branch delay slot)**.

---

## 1.2. Mẫu số 1: Hàm Rỗng (`Empty Function`) & Mở đầu/Kết thúc Hàm

Hàm đơn giản nhất có thể viết bằng C là một hàm không làm gì cả:

```c
void f()
{
    return;
}
```

Đừng vội xem nhẹ mẫu này: phân tích nó trên 4 kiến trúc ngay lập tức bộc lộ **cách mỗi CPU lưu địa chỉ trả về (return address)** và **cơ chế thoát khỏi một hàm lá (leaf function)**.

### So sánh mã tối ưu trên x86/x86-64, ARM, ARM64 và MIPS

**1. x86 và x86-64 (GCC / MSVC / Clang có tối ưu hóa):**

```nasm
f:
    ret
```

Chỉ đúng **1 byte mã máy (`0xC3`)**. Trên x86, lệnh `CALL` trước đó đã tự động đẩy địa chỉ lệnh kế tiếp (return address) lên đỉnh ngăn xếp (`ESP`/`RSP`). Do đó `RET` chỉ cần lấy 4 byte (32-bit) hoặc 8 byte (64-bit) trên đỉnh ngăn xếp nạp vào `EIP`/`RIP` để quay về hàm gọi (*caller*).

**2. ARM32 (Keil / GCC `-O3`, ARM mode):**

```asm
f:
    BX      LR          ; Nhảy về địa chỉ trong Link Register (R14)
```

Khác hẳn x86, kiến trúc RISC như ARM **không đẩy địa chỉ trả về lên ngăn xếp khi gọi hàm**. Thay vào đó, lệnh gọi hàm `BL` (*Branch with Link*) lưu địa chỉ trả về vào thanh ghi chuyên dụng **`LR` (Link Register — `R14`)**. Vì `f()` là một **hàm lá** (không gọi bất kỳ hàm con nào khác nên không lo bị ghi đè `LR`), nó không cần đụng vào ngăn xếp mà chỉ cần thực thi `BX LR` (*Branch and Exchange*) để nhảy về địa chỉ trong `LR` (đồng thời chuyển đúng chế độ ARM/Thumb dựa vào bit 0 của `LR`).

**3. ARM64 / AArch64 (GCC / Clang `-O3`):**

```asm
f:
    RET                 ; Tương đương nhảy tới X30 (LR), kèm bit gợi ý Return
```

Trong ARM64, thanh ghi liên kết là **`X30` (`LR`)**. Lệnh `RET` (mặc định dùng `X30` nếu không chỉ rõ thanh ghi) thực hiện chức năng tương tự `BX LR` nhưng có thêm **bit gợi ý phần cứng (return hint)** báo cho bộ dự đoán ngăn xếp trả về (*Return Address Stack — RAS*) của CPU biết đây là lệnh thoát hàm chứ không phải cú nhảy gián tiếp thông thường, giúp tối ưu hóa dự đoán nhánh.

**4. MIPS (GCC `-O3`):**

Khi xuất hợp ngữ từ GCC, thanh ghi thường được đánh số (`$0`..`$31`), còn IDA Pro hiển thị bằng tên gợi nhớ (*pseudo name* như `$ra`, `$v0`, `$a0`). Theo quy ước trình bày nhất quán của Dennis Yurichev, lệnh và tên thanh ghi MIPS có thể viết hoa để đồng bộ với x86/ARM, nhưng trong thực tế `objdump`/GCC viết thường:

```asm
; Đầu ra hợp ngữ GCC (đánh số thanh ghi)
f:
    j       $31         ; Nhảy về địa chỉ lưu trong $31 ($ra)
    nop                 ; Lệnh nằm trong Branch Delay Slot

; Hiển thị trong IDA Pro (dùng tên gợi nhớ)
f:
    jr      $ra         ; Jump Register $ra
    nop
```

Thanh ghi `$31` (tên gợi nhớ `$ra` — *Return Address*) đóng vai trò hệt như `LR` trên ARM. Lệnh `JR $ra` (một số trình hợp dịch viết tắt `J $31`) nhảy về hàm gọi. Còn lệnh `NOP` đứng **sau** `JR $ra` không hề vô nghĩa — nó chiếm chỗ trong **Branch Delay Slot**, một đặc trưng đường ống của MIPS sẽ được giải phẫu kỹ ở Mục 1.5.

### Hàm rỗng khi tắt tối ưu hóa (`-O0`) & Cấu trúc Prologue / Epilogue

Nếu biên dịch chính hàm rỗng trên bằng GCC x86-64 ở chế độ không tối ưu (`gcc -O0 -S`), mã máy phình to ra bất ngờ:

```nasm
f:
    push    rbp             ; [Prologue] Lưu Frame Pointer của hàm gọi lên stack
    mov     rbp, rsp        ; [Prologue] Thiết lập Frame Pointer mới cho hàm hiện tại
    nop                     ; Lệnh đệm do trình biên dịch sinh ra để đặt breakpoint gỡ lỗi
    pop     rbp             ; [Epilogue] Khôi phục Frame Pointer cũ
    ret                     ; Trả quyền điều khiển về hàm gọi
```

Đoạn đầu và đoạn cuối này chính là **Function Prologue** (khúc dạo đầu) và **Function Epilogue** (khúc kết thúc). Trên x86 32-bit tổng quát cho một hàm có biến cục bộ kích thước `X` byte, khuôn mẫu kinh điển mà mọi disassembler dùng để dò ranh giới hàm (function delimitation) là:

```nasm
; === Function Prologue (x86 32-bit) ===
push    ebp                 ; Cất giữ EBP cũ của hàm gọi
mov     ebp, esp            ; Neo EBP cố định tại đỉnh khung stack mới
sub     esp, X              ; Cấp phát X byte trên stack cho biến cục bộ

; ... Thân hàm truy cập tham số qua [ebp+8], [ebp+12] và biến cục bộ qua [ebp-4], [ebp-8] ...

; === Function Epilogue (x86 32-bit) ===
mov     esp, ebp            ; Giải phóng toàn bộ biến cục bộ (có thể gộp 2 lệnh đầu thành LEAVE)
pop     ebp                 ; Khôi phục EBP cũ
ret                         ; Trở về hàm gọi
```

Tại sao phải tốn công sao chép `ESP` vào `EBP`? Vì trong suốt quá trình chạy thân hàm, `ESP` liên tục dịch chuyển mỗi khi có lệnh `PUSH`, `POP` hay chuẩn bị tham số gọi hàm con. Giữ một **con trỏ khung cố định (`EBP`/`RBP` hoặc `X29` trên ARM64)** giúp trình biên dịch và trình gỡ lỗi định vị mọi biến cục bộ cũng như tham số bằng độ lệch hằng số bất biến, đồng thời tạo ra chuỗi liên kết *frame pointer chain* để truy vết ngăn xếp (*stack unwinding / backtrace*). Tuy nhiên, trong mã tối ưu `-O2`/`-O3` (cờ `-fomit-frame-pointer`), trình biên dịch thường bỏ luôn `EBP`/`RBP` để giải phóng thêm 1 thanh ghi quý giá và đánh địa chỉ trực tiếp theo `ESP`/`RSP`. Ngoài ra, Prologue và Epilogue lặp đi lặp lại còn là gánh nặng hiệu năng đáng kể trong các hàm đệ quy sâu (ta sẽ bàn về tối ưu *tail-call* ở Chương 2).

### Hàm rỗng trong phần mềm thực tế (`nullsub_XX`)

Trong thế giới thực, người dịch ngược gặp hàm rỗng **rất thường xuyên** — IDA Pro tự động đặt tên chúng là `nullsub_1`, `nullsub_2`, ... Hai nguồn gốc phổ biến nhất là:

1. **Hàm ghi log gỡ lỗi bị tước thân khi biên dịch Release**:

```c
void dbg_print(const char *fmt, ...)
{
#ifdef _DEBUG
    // Mở file log, gọi vprintf()...
#endif
}
```

Khi biên dịch bản phát hành (không định nghĩa `_DEBUG`), thân hàm trở nên trống rỗng. Nếu hàm này nằm ở một đơn vị biên dịch (`.c`/`.obj`) khác hoặc chưa bị inline/LTO loại bỏ, các điểm gọi `call dbg_print` vẫn còn nguyên trong nhị phân nhưng trỏ tới một hàm `nullsub` chỉ có đúng lệnh `ret`.

2. **Khóa tính năng ở bản dùng thử (Demo / Trial Build)**:

```c
void save_file()
{
#ifndef DEMO
    // Mã nguồn lưu tệp thực sự
#endif
}
```

Nhiều nhà phát triển biên dịch riêng bản Demo bằng cờ tiền xử lý `#ifndef DEMO`. Dù kẻ bẻ khóa có chỉnh sửa giao diện để bật sáng nút *File -> Save*, lời gọi bên dưới vẫn chỉ dẫn tới một `nullsub` rỗng không hề chứa logic lưu tệp — không thể "crack" chỉ bằng cách lật cờ giao diện!

---

## 1.3. Mẫu số 2: Hàm Trả về Hằng số & Kỹ thuật Nạp Hằng số lớn trên RISC

Nâng độ phức tạp lên một nấc: hàm trả về một hằng số nguyên 32-bit:

```c
int f()
{
    return 123;
}
```

### So sánh mã tối ưu trên 4 kiến trúc

| Kiến trúc | Mã hợp ngữ tối ưu (`-O3` / `/O2`) | Thanh ghi trả về | Ghi chú kỹ thuật |
| :--- | :--- | :--- | :--- |
| **x86 / x86-64** | `mov eax, 123`<br>`ret` | `EAX` (32-bit) / `RAX` (64-bit) | Kiểu `int` vẫn là 32-bit trên cả x86-64 (LP64/LLP64), nên ghi `EAX` (tự động xóa 32 bit cao của `RAX` về 0). |
| **ARM32 (ARM)** | `MOV R0, #123`<br>`BX LR` | `R0` | Lệnh 32-bit chứa hằng số nhỏ 8-bit xoay chẵn (*modified immediate*). |
| **ARM64** | `MOV W0, #123`<br>`RET` | `W0` (32-bit) / `X0` (64-bit) | Ghi vào `W0` (nửa thấp của `X0`) cũng tự động xóa 32 bit cao về 0, giống hệt `EAX` trên x86-64. |
| **MIPS** | `JR $ra`<br>`LI $v0, 123` | `$2` (`$v0`) | `LI` (*Load Immediate*) là giả lệnh (thực chất là `ADDIU $v0, $zero, 123`), nằm **sau** `JR $ra` do *branch delay slot*! |

> **Cảnh báo thuật ngữ**: Tên lệnh `MOV` trên x86 và ARM thực ra gây hiểu lầm về mặt ngữ nghĩa — dữ liệu **không bị di chuyển** (xóa khỏi nguồn), mà được **sao chép** (*copy*) từ nguồn sang đích. Các kiến trúc khác như MIPS dùng tên chính xác hơn như `LI` (*Load Immediate*), `LW` (*Load Word*), `SW` (*Store Word*).

Trong thực tế, các hàm chỉ trả về `0` (*false* / thành công trong mã thoát UNIX) hoặc `1` (*true* / lỗi) xuất hiện dày đặc — điển hình là hai tiện ích nhỏ nhất hệ thống UNIX: `/bin/true` và `/bin/false`, hoặc các phương thức getter/cờ kiểm tra bản quyền `is_registered()`.

### Bài toán hóc búa của RISC: Nạp hằng số 32-bit và 64-bit vào thanh ghi

Trên x86/x86-64, vì lệnh có độ dài biến thiên, nạp hằng số `0x12345678` chỉ cần một lệnh duy nhất `mov eax, 0x12345678` (5 byte: 1 byte opcode `B8` + 4 byte hằng số), thậm chí hằng số 64-bit cũng chỉ cần `movabs rax, 0x12345678ABCDEF01` (10 byte).

Nhưng trên **ARM32, ARM64 và MIPS**, mỗi lệnh bị đóng khung cứng trong **đúng 4 byte (32 bit)**. Bản thân mã thao tác (opcode) và chỉ số thanh ghi đích đã chiếm mất một phần trong 32 bit đó — **về mặt toán học, không thể nhét trọn một hằng số 32-bit (chưa nói tới 64-bit) vào bên trong một lệnh 32-bit duy nhất!** Trình biên dịch RISC giải quyết bài toán này bằng ba chiến lược mà người dịch ngược phải nhận ra ngay lập tức:

**Chiến lược A — Bể hằng số nội bộ (*Literal Pool*, phổ biến trên ARM32 cũ & Thumb):**

```c
unsigned int f() { return 0x12345678; }
```

```asm
; GCC -O3 (ARMv5/ARMv6 — dùng Literal Pool)
f:
    ldr     r0, .L2         ; Đọc 4 byte tại địa chỉ [PC + offset] vào R0
    bx      lr
.L2:
    .word   0x12345678      ; Hằng số 32-bit nhúng ngay cạnh mã lệnh trong phân đoạn .text!
```

*Dấu hiệu dịch ngược*: Đừng hốt hoảng khi thấy dữ liệu `.word` nằm xen kẽ ngay giữa các hàm trong phân đoạn `.text` của nhị phân ARM32! Đó chính là *literal pool* được đặt trong tầm với `PC ± 4095` byte của lệnh `LDR`.

**Chiến lược B — Ghép mảnh hằng số theo từng nửa 16-bit (`MOVW`/`MOVT` trên ARMv7, `MOV`/`MOVK` trên ARM64, `LUI`/`ORI` trên MIPS):**

```asm
; ARMv7-A (-march=armv7-a): Tránh hoàn toàn truy cập bộ nhớ!
f:
    movw    r0, #0x5678         ; Nạp 16 bit thấp, đồng thời xóa 16 bit cao về 0
    movt    r0, #0x1234         ; Ghi 16 bit cao, giữ nguyên 16 bit thấp
    bx      lr
```

```asm
; ARM64 (uint64_t f() { return 0x12345678ABCDEF01ULL; })
f:
    mov     x0, #0xef01             ; Nạp bit 0..15 (xóa bit 16..63 về 0) — thực chất là MOVZ
    movk    x0, #0xabcd, lsl #16    ; MOVK = Move Keep: chèn bit 16..31, giữ nguyên phần còn lại
    movk    x0, #0x5678, lsl #32    ; Chèn bit 32..47
    movk    x0, #0x1234, lsl #48    ; Chèn bit 48..63
    ret
```

```asm
; MIPS (nạp 0x12345678 vào $v0)
f:
    lui     $v0, 0x1234         ; Load Upper Immediate: nạp 0x1234 vào 16 bit cao, 16 bit thấp = 0
    jr      $ra
    ori     $v0, $v0, 0x5678    ; (Delay slot) OR 16 bit thấp => $v0 = 0x12345678
```

*(Ghi chú cho người dịch ngược: Các disassembler hiện đại như IDA Pro và Ghidra thường tự động gộp cặp `MOVW`/`MOVT` trên ARMv7 thành một dòng giả lệnh `MOV R0, #0x12345678` hoặc gộp `LUI`+`ADDIU` trên MIPS thành `LA` để dễ đọc; nhưng khi gặp chuỗi 4 lệnh `MOV`/`MOVK` trên ARM64, bạn cần ghép ngược từ bit 48 xuống bit 0 để đọc ra hằng số 64-bit gốc).*

**Chiến lược C — Mã hóa số thực thu gọn (*Minifloat*) trong lệnh `FMOV` của ARM64:**

Một điều thú vị mà Dennis Yurichev chỉ ra trên ARM64: lệnh `fmov d0, #1.5` có thể nạp thẳng hằng số dấu phẩy động 64-bit IEEE 754 chỉ bằng **1 lệnh 32-bit duy nhất** nhờ dành 8 bit trong opcode biểu diễn một *minifloat* (1 bit dấu, 3 bit mũ, 4 bit phần định trị qua thuật toán `VFPExpandImm()`). Nhờ đó `1.5`, `30.0`, `31.0` đều nạp trực tiếp bằng `FMOV`, nhưng chỉ cần tăng lên `32.0` (vượt ngưỡng biểu diễn 8-bit minifloat), GCC lập tức phải quay lại dùng Literal Pool `ldr d0, .LC0` đọc 8 byte từ bộ nhớ!

---

## 1.4. Giải phẫu Đa Trình biên dịch & Đa Kiến trúc: `printf("hello, world\n")`

Đây là bài kiểm tra kinh điển của Kernighan & Ritchie, và là phòng thí nghiệm hoàn hảo để quan sát đồng thời 5 yếu tố: **(1) lưu trữ chuỗi hằng**, **(2) tạo con trỏ tới chuỗi**, **(3) truyền tham số theo ABI**, **(4) gọi hàm thư viện ngoài**, và **(5) tối ưu hóa đặc thù của trình biên dịch**.

```c
#include <stdio.h>

int main()
{
    printf("hello, world\n");
    return 0;
}
```

Trong C/C++, hằng chuỗi `"hello, world\n"` có kiểu `const char[]` nhưng vô danh, kết thúc bằng byte không (`0x00`, hay ký tự `NUL`). Trình biên dịch buộc phải đặt nó vào vùng dữ liệu chỉ đọc (`.rodata` hoặc `CONST`) và tự sinh một nhãn nội bộ (như `$SG3830` ở MSVC hay `.LC0` ở GCC). Về bản chất, đoạn mã trên tương đương với:

```c
const char $SG3830[] = "hello, world\n";
int main() { printf($SG3830); return 0; }
```

### 1.4.1. x86 32-bit: MSVC vs GCC (Intel & AT&T)

#### MSVC x86 (`/Odtp` — không tối ưu hóa)

```nasm
CONST   SEGMENT
$SG3830 DB  'hello, world', 0AH, 00H    ; 0AH = '\n', 00H = null terminator
CONST   ENDS

PUBLIC  _main
EXTRN   _printf:PROC

_TEXT   SEGMENT
_main   PROC
    push    ebp                         ; Prologue
    mov     ebp, esp
    push    OFFSET $SG3830              ; Đẩy địa chỉ 32-bit của chuỗi lên stack
    call    _printf                     ; Gọi printf (theo quy ước cdecl)
    add     esp, 4                      ; Caller dọn 4 byte tham số khỏi stack
    xor     eax, eax                    ; return 0 (mã lệnh ngắn hơn MOV EAX, 0)
    pop     ebp                         ; Epilogue
    ret     0
_main   ENDP
_TEXT   ENDS
```

Bốn chi tiết dịch ngược đắt giá trong đoạn mã MSVC trên:

1. **Dấu gạch dưới `_` trước tên hàm (`_main`, `_printf`)**: Đây là quy ước trang trí tên (*name decoration*) của ABI Windows 32-bit `cdecl`.
2. **Dọn ngăn xếp `ADD ESP, 4` vs `POP ECX`**: Theo quy ước `cdecl` (chi tiết ở Chương 2), hàm gọi (`main`) chịu trách nhiệm thu hồi 4 byte tham số đã đẩy lên ngăn xếp sau khi `_printf` kết thúc. Lệnh `add esp, 4` tăng con trỏ ngăn xếp mà không chạm thanh ghi đa dụng nào (dù có thay đổi cờ `EFLAGS`). Tuy nhiên, nhiều trình biên dịch tối ưu kích thước như **Intel C++ Compiler (ICC)** (rất hay gặp khi dịch ngược Oracle Database) hoặc thậm chí MSVC ở bản tối ưu (như trong *Minesweeper* của Windows 7 32-bit) thường phát ra **`pop ecx`** thay cho `add esp, 4`! Lý do: `pop ecx` chỉ tốn **1 byte opcode** thay vì 3 byte của `add esp, 4`, và `ECX` là thanh ghi *caller-saved* nên ghi đè giá trị rác vào nó hoàn toàn vô hại.
3. **Xóa thanh ghi bằng `XOR EAX, EAX`**: Để thực thi `return 0`, MSVC dùng `xor eax, eax` (2 byte mã máy: `33 C0`) thay vì `mov eax, 0` (5 byte: `B8 00 00 00 00`). Một số trình biên dịch còn dùng `sub eax, eax`. Hơn thế nữa, trên CPU x86 hiện đại, `xor eax, eax` được nhận diện đặc biệt ở tầng đổi tên thanh ghi (*zero-idiom*), thực thi trong 0 chu kỳ ALU và phá vỡ mọi phụ thuộc dữ liệu cũ vào `EAX`.
4. **Hằng số `0Ah, 00h`**: Ký tự `\n` được biên dịch thành byte đơn `0x0A` (Line Feed).

#### GCC x86 32-bit (Linux — Intel syntax trong IDA & AT&T syntax)

Khi biên dịch bằng GCC Linux (`gcc -O0 1.c -o 1`), kết quả tháo gỡ trong IDA Pro lộ ra những khác biệt đặc trưng của hệ sinh thái GCC/Linux:

```nasm
; Hiển thị trong IDA Pro (Intel syntax)
main proc near
var_10 = dword ptr -10h

    push    ebp
    mov     ebp, esp
    and     esp, 0FFFFFFF0h         ; Căn chỉnh ESP về bội số của 16 byte!
    sub     esp, 10h                ; Cấp phát 16 byte dù chỉ cần 4 byte
    mov     eax, offset aHelloWorld ; "hello, world\n"
    mov     [esp+10h+var_10], eax   ; Lưu con trỏ chuỗi tại [esp+0] thay vì PUSH
    call    _printf
    mov     eax, 0                  ; GCC -O0 dùng MOV EAX, 0 thay vì XOR
    leave                           ; Tương đương MOV ESP, EBP; POP EBP
    retn
main endp
```

Và cùng đoạn mã đó ở **cú pháp AT&T** (`gcc -S -fno-asynchronous-unwind-tables 1.c`):

```asm
.LC0:
    .string "hello, world\n"
main:
    pushl   %ebp
    movl    %esp, %ebp
    andl    $-16, %esp              # -16 (32-bit) == 0xFFFFFFF0
    subl    $16, %esp
    movl    $.LC0, (%esp)
    call    printf
    movl    $0, %eax
    leave
    ret
```

Ba điểm khác biệt cần ghi nhớ khi phân tích nhị phân GCC x86:
- **Căn chỉnh ngăn xếp 16-byte (`AND ESP, 0xFFFFFFF0` hay `andl $-16, %esp`)**: Xóa 4 bit thấp nhất của `ESP` để đảm bảo địa chỉ ngăn xếp luôn chia hết cho 16, tối ưu tốc độ truy cập bộ nhớ đệm và đáp ứng yêu cầu căn chỉnh của các lệnh vector SSE bên trong thư viện chuẩn. Tương tự, `SUB ESP, 16` duy trì bội số 16 dù chỉ truyền 1 con trỏ 4 byte.
- **Lưu tham số bằng `MOV [esp], ...` thay vì `PUSH`**: GCC cấp phát trước khung ngăn xếp ở prologue rồi ghi thẳng tham số vào `[esp]`, `[esp+4]`, `[esp+8]` — tránh phải liên tục cộng trừ `ESP` sau mỗi lời gọi hàm.
- **Lệnh `LEAVE`**: Một lệnh 1-byte (`0xC9`) gộp trọn cặp `mov esp, ebp; pop ebp`. Điều này đặc biệt cần thiết ở đây vì lệnh `and esp, 0xFFFFFFF0` đã làm thay đổi `ESP` một lượng không xác định lúc biên dịch, nên chỉ có khôi phục `ESP` từ `EBP` mới trả ngăn xếp về đúng vị trí cũ.

---

### 1.4.2. x86-64: Windows (MSVC) vs Linux (GCC/Clang)

Bước sang kỷ nguyên 64-bit, kích thước mọi con trỏ tăng từ 4 byte lên **8 byte**, và cả hai hệ điều hành đều từ bỏ việc đẩy tham số đầu tiên lên ngăn xếp để chuyển sang **truyền tham số qua thanh ghi** nhằm giảm truy cập RAM/cache.

#### MSVC x86-64 (Windows x64 ABI)

```nasm
$SG2989 DB  'hello, world', 0AH, 00H

main    PROC
    sub     rsp, 40                     ; 32 byte Shadow Space + 8 byte căn chỉnh 16-byte!
    lea     rcx, OFFSET FLAT:$SG2989    ; Tham số 1 truyền trong RCX (thực chất là RIP-relative)
    call    printf
    xor     eax, eax                    ; int là 32-bit => chỉ cần xóa EAX (tự xóa 32 bit cao)
    add     rsp, 40
    ret     0
main    ENDP
```

Quan sát cực kỳ tinh tế trên Windows x64:
- **Bốn thanh ghi tham số đầu**: `RCX`, `RDX`, `R8`, `R9`. Con trỏ chuỗi 64-bit được nạp vào `RCX` bằng lệnh **`LEA`** (trong tệp PE thực tế mã hóa dưới dạng `[RIP + disp32]`).
- **Tại sao là `SUB RSP, 40` chứ không phải `32`?** ABI Windows x64 quy định hai luật thép: (a) Trước mọi lệnh `CALL`, caller phải dành sẵn **32 byte Shadow Space** (home space) cho callee lưu 4 thanh ghi tham số; (b) `RSP` phải chia hết cho 16 ngay trước lệnh `CALL`. Khi vừa bước vào `main`, lệnh `CALL` từ CRT đã đẩy địa chỉ trả về 8 byte lên stack khiến `RSP % 16 == 8`. Vì thế, hàm cần trừ đi `32 + 8 = 40` byte (`0x28`) để vừa đủ Shadow Space vừa đưa `RSP` trở về bội số của 16!

#### GCC / Clang x86-64 (System V AMD64 ABI — Linux / macOS / BSD)

```nasm
.LC0:
    .string "hello, world\n"

main:
    sub     rsp, 8                  ; Căn chỉnh RSP về bội số 16 (System V không có Shadow Space)
    mov     edi, OFFSET FLAT:.LC0   ; Tham số 1 truyền trong RDI (dùng EDI 32-bit!)
    xor     eax, eax                ; BẮT BUỘC: báo cho hàm variadic biết có 0 thanh ghi XMM!
    call    printf
    xor     eax, eax                ; return 0
    add     rsp, 8
    ret
```

Đoạn mã 8 dòng này chứa tới **ba "chữ ký" nhận diện kinh điển** của System V AMD64 ABI:

1. **Sáu thanh ghi tham số đầu**: `RDI`, `RSI`, `RDX`, `RCX`, `R8`, `R9` (khác hoàn toàn Windows!).
2. **Tại sao truyền con trỏ 64-bit lại viết `MOV EDI, OFFSET FLAT:.LC0` thay vì `MOV RDI, ...`?** Trong mã không bật PIE (*non-PIE*, mô hình mã nhỏ *small code model*), trình biên dịch biết chắc toàn bộ phân đoạn mã và dữ liệu nằm dưới ngưỡng $4\text{ GiB}$ (`0x00000000FFFFFFFF`). Trên x86-64, mọi lệnh ghi vào thanh ghi 32-bit (`EDI`) **tự động xóa trắng 32 bit cao của `RDI` về 0**! Lệnh `mov edi, imm32` chỉ tốn **5 byte** opcode (`BF xx xx xx xx`), tiết kiệm 2–5 byte so với `mov rdi, ...`. *(Lưu ý: trên Linux hiện đại bật PIE mặc định, GCC/Clang sinh `lea rdi, [rip + .LC0]` dài 7 byte để đảm bảo chạy được ở bất kỳ địa chỉ tải ngẫu nhiên ASLR nào).*
3. **Bí ẩn lệnh `XOR EAX, EAX` ngay trước `CALL printf`**: Tại sao lại xóa `EAX` trước khi gọi hàm? Theo chuẩn **System V AMD64 ABI**, khi gọi một **hàm có số lượng tham số khả biến (variadic function)** như `printf`, `sprintf`, `scanf`, thanh ghi **`AL` (8 bit thấp của `EAX`) phải chứa số lượng thanh ghi vector `XMM` đang được dùng để truyền tham số dấu phẩy động** (từ 0 đến 8). Bên trong `printf`, mã khởi tạo `va_list` sẽ kiểm tra `AL` để tránh lưu thừa 8 thanh ghi `XMM0`–`XMM7` ra ngăn xếp nếu không có `double`/`float` nào được truyền! Do đó, bất cứ khi nào thấy `xor eax, eax` đứng ngay sát `call some_func` trong nhị phân Linux x64, người dịch ngược có thể khẳng định gần như chắc chắn `some_func` là một hàm **variadic**.
4. **Tối ưu hóa ngầm `printf("hello, world\n")` $\rightarrow$ `puts("hello, world")`**: Khi bật tối ưu `-O2`/`-O3` (hoặc trên GCC/Clang hiện đại ở cả `-O1`), trình biên dịch nhận thấy chuỗi định dạng của `printf` không chứa bất kỳ dấu `%` nào và kết thúc bằng `\n`. Nó liền thay thế `printf` bằng **`puts`** (đồng thời cắt bỏ ký tự `\n` cuối chuỗi vì `puts` tự in xuống dòng). Vì `puts` không phải hàm variadic, lệnh `xor eax, eax` trước `call puts` cũng biến mất luôn — vừa nhanh hơn nhiều lần, vừa rút gọn kích thước mã!

---

### 1.4.3. ARM32: ARM mode vs Thumb vs Thumb-2 & Cơ chế Thunk

#### Keil ARM mode (`armcc --arm -O0`, tháo gỡ bằng IDA Pro)

```asm
.text:00000000              main
.text:00000000 10 40 2D E9      STMFD   SP!, {R4, LR}       ; Lưu R4 và LR lên stack (giảm SP 8 byte)
.text:00000004 1E 0E 8F E2      ADR     R0, aHelloWorld     ; Tính địa chỉ chuỗi tương đối theo PC (PIC)
.text:00000008 15 19 00 EB      BL      __2printf           ; Lưu PC+4 (0x0C) vào LR rồi nhảy tới printf
.text:0000000C 00 00 A0 E3      MOV     R0, #0              ; return 0
.text:00000010 10 80 BD E8      LDMFD   SP!, {R4, PC}       ; Bật R4 và nạp trực tiếp LR cũ vào PC!

.text:000001EC                  aHelloWorld DCB "hello, world", 0
```

Nhìn vào cột byte mã máy bên trái, mỗi lệnh đúng **4 byte** (hiển thị theo thứ tự little-endian: byte 4-3-2-1). Năm cơ chế cốt lõi của ARM32 hiện lên sắc nét:
- **`STMFD SP!, {R4, LR}`** (*Store Multiple Full Descending* — trong mã nguồn assembler thường viết bằng bí danh `PUSH {R4, LR}` dù `PUSH` chỉ tồn tại thực sự ở Thumb): Lưu đồng thời nhiều thanh ghi chỉ trong **một lệnh duy nhất** (điều x86 cổ điển không làm được cho tới khi có Intel APX `PUSH2`). Dấu `!` biểu thị cập nhật lại `SP` sau khi giảm. Tại sao lưu cả `R4` dù thân hàm không đụng vào `R4`? Để giữ **`SP` căn chỉnh 8-byte** theo chuẩn AAPCS32!
- **`ADR R0, aHelloWorld`**: Tính địa chỉ chuỗi bằng phép cộng/trừ một độ lệch vào **`PC` (`R15`)** — đây là **mã độc lập vị trí (PIC — Position-Independent Code)** chạy đúng ở bất kỳ địa chỉ tải nào trong RAM.
- **`BL __2printf`**: Chỉ có 24 bit cho độ lệch nhảy. Vì mọi lệnh ARM mode dài 4 byte (2 bit thấp địa chỉ luôn bằng `00`), CPU ngầm dịch trái 2 bit thành độ lệch có dấu 26 bit $\Rightarrow$ tầm nhảy tối đa là $\text{PC} \pm 32\text{ MiB}$.
- **Tuyệt chiêu epilogue `LDMFD SP!, {R4, PC}`**: Lúc đầu hàm ta cất `LR` lên stack; lúc cuối hàm ta nạp thẳng giá trị đó vào **`PC`** (Program Counter)! Trên ARM32, `PC` là thanh ghi `R15` cho phép ghi trực tiếp — nên một lệnh `LDMFD` vừa khôi phục thanh ghi, vừa dọn stack, vừa quay về hàm gọi mà không cần thêm `BX LR`.

#### Keil Thumb mode (`armcc --thumb -O0`)

```asm
.text:00000000              main
.text:00000000 10 B5            PUSH    {R4, LR}            ; Chỉ 2 byte!
.text:00000002 C0 A0            ADR     R0, aHelloWorld     ; 2 byte
.text:00000004 06 F0 2E F9      BL      __2printf           ; 4 byte (ghép từ 2 lệnh 16-bit)
.text:00000008 00 20            MOVS    R0, #0              ; 2 byte
.text:0000000A 10 BD            POP     {R4, PC}            ; 2 byte
```

Tổng kích thước toàn bộ hàm `main` giảm từ **20 byte** (ARM mode) xuống chỉ còn **12 byte** (tiết kiệm 40% bộ nhớ!). Riêng lệnh `BL` phải ghép từ hai nửa 16-bit (`06 F0` và `2E F9`) để đủ bit mã hóa độ lệch nhảy (bỏ qua bit thấp nhất vì địa chỉ Thumb luôn chẵn $\Rightarrow$ tầm nhảy $\pm 2\text{ MiB}$ đến $\pm 4\text{ MiB}$ tùy phiên bản Thumb/Thumb-2).

#### Xcode / Clang Thumb-2 (ARMv7 iOS) & Thunk Function

```asm
__text:00002B6C                 _hello_world
__text:00002B6C 80 B5           PUSH    {R7, LR}            ; 16-bit (R7 là Frame Pointer trên iOS)
__text:00002B6E 41 F2 D8 30     MOVW    R0, #0x13D8         ; 32-bit Thumb-2 (bắt đầu bằng 0xFx)
__text:00002B72 6F 46           MOV     R7, SP              ; 16-bit
__text:00002B74 C0 F2 00 00     MOVT.W  R0, #0              ; 32-bit Thumb-2
__text:00002B78 78 44           ADD     R0, PC              ; Cộng PC hiện tại để ra địa chỉ chuỗi PIC
__text:00002B7A 01 F0 38 EA     BLX     _puts               ; Gọi _puts VÀ chuyển chế độ sang ARM!
__text:00002B7E 00 20           MOVS    R0, #0              ; 16-bit
__text:00002B80 80 BD           POP     {R7, PC}            ; 16-bit

; Đích của BLX _puts là một Thunk Function viết ở chế độ ARM 32-bit:
__symbolstub1:00003FEC _puts
__symbolstub1:00003FEC 44 F0 9F E5  LDR PC, =__imp__puts    ; Đọc địa chỉ thật từ bảng import vào PC
```

*Lưu ý quan trọng về thứ tự byte trong IDA cho Thumb-2*: Các lệnh 32-bit của Thumb-2 được lưu dưới dạng **hai nửa 16-bit** nối tiếp, mỗi nửa là little-endian — do đó thứ tự byte hiển thị trong dump là `2-1-4-3` (khác với ARM/ARM64 là `4-3-2-1` và Thumb 16-bit là `2-1`). Ngoài ra, chữ `X` trong **`BLX _puts`** báo hiệu chuyển chế độ CPU từ Thumb-2 sang ARM vì stub liên kết động `__symbolstub1:_puts` được mã hóa bằng ARM mode.

---

### 1.4.4. ARM64 / AArch64 (`X0–X30`, `W0–W30`, `ADRP`/`ADD`, `STP`/`LDP`)

Biên dịch cùng ví dụ trên bằng GCC/Clang cho ARM64 (Linux AArch64 hoặc macOS Apple Silicon):

```asm
0000000000400590 <main>:
  400590:   a9bf7bfd    stp     x29, x30, [sp, #-16]!   ; Pre-index: SP -= 16; lưu FP (X29) & LR (X30)
  400594:   910003fd    mov     x29, sp                 ; Thiết lập Frame Pointer X29 = SP
  400598:   90000000    adrp    x0, 400000 <_init-0x3e8>; Nạp địa chỉ trang 4KiB chứa chuỗi vào X0
  40059c:   91192000    add     x0, x0, #0x648          ; Cộng phần dư 12-bit => X0 = 0x400648 ("hello, world")
  4005a0:   97ffffa0    bl      400420 <puts@plt>       ; Gọi puts qua PLT stub (lưu 0x4005a4 vào X30)
  4005a4:   52800000    mov     w0, #0x0                ; return 0 (dùng W0 32-bit cho kiểu int)
  4005a8:   a8c17bfd    ldp     x29, x30, [sp], #16     ; Post-index: khôi phục X29 & X30; rồi SP += 16
  4005ac:   d65f03c0    ret                             ; Trả về theo địa chỉ trong X30 (LR)
```

Cấu trúc thanh ghi ARM64 cực kỳ mạch lạc:
- **31 thanh ghi đa dụng 64-bit (`X0`–`X30`)** với nửa thấp 32-bit tương ứng là **`W0`–`W30`**:

```
 63                               32 31                               0
+-----------------------------------+-----------------------------------+
|         32 bit cao (xóa về 0      |            W0 (32-bit)            |
|        mỗi khi ghi vào W0)        |                                   |
+-----------------------------------+-----------------------------------+
|<============================ X0 (64-bit) ============================>|
```

- **Thanh ghi thứ 31 mang ngữ cảnh kép**: Trong hầu hết lệnh số học/logic, mã thanh ghi `31` là **thanh ghi hằng 0 (`XZR` / `WZR`)** (học hỏi trực tiếp từ `$zero` của MIPS); còn trong lệnh địa chỉ bộ nhớ (`LDR`/`STR`/`STP`/`LDP`) và cộng trừ căn chỉnh, nó là **con trỏ ngăn xếp `SP`** (bắt buộc luôn căn chỉnh 16-byte khi giải tham chiếu bộ nhớ!).
- **`X29` là Frame Pointer (`FP`)**, **`X30` là Link Register (`LR`)**. Khác với ARM32, **`PC` không còn là thanh ghi đa dụng** (không thể viết `MOV PC, ...` hay `POP {..., PC}`).
- **Pre-index vs Post-index trong `STP`/`LDP`**:
  - `stp x29, x30, [sp, #-16]!` (**pre-index**, có dấu `!`): **Trừ `SP` đi 16 trước**, rồi mới ghi 16 byte cặp `(X29, X30)` vào `[SP]` và `[SP+8]`. Tương đương `push rbp; push lr` trên x86.
  - `ldp x29, x30, [sp], #16` (**post-index**, độ lệch `#16` nằm **ngoài** ngoặc vuông): **Đọc `X29` và `X30` tại `[SP]` trước**, sau đó mới cộng `SP` thêm 16. Tương đương `pop lr; pop rbp`.
- **Kiểu trả về `int` vs `uint64_t`**: Nếu ta đổi chữ ký hàm thành `uint64_t main()`, lệnh tại `0x4005a4` lập tức đổi từ `mov w0, #0x0` (mã `52800000`) thành `mov x0, #0x0` (mã `d2800000`). Quan sát xem trình biên dịch ghi vào `W0` hay `X0` là cách nhanh nhất để suy ra độ rộng kiểu dữ liệu trả về khi dịch ngược ARM64!

---

### 1.4.5. MIPS (`$gp`, `$a0–$a3`, `$zero`, và Branch Delay Slot)

Biên dịch cùng ví dụ `hello, world` bằng GCC tối ưu `-O3` cho MIPS (32-bit O32 ABI):

```asm
$LC0:
    .ascii  "Hello, world!\012\000"

main:
    ; === Prologue: thiết lập Global Pointer ($gp = $28) và khung stack 32 byte ===
    lui     $28, %hi(__gnu_local_gp)    ; Nạp 16 bit cao của địa chỉ Global Pointer
    addiu   $sp, $sp, -32               ; Cấp phát 32 byte trên stack
    addiu   $28, $28, %lo(__gnu_local_gp); Cộng 16 bit thấp hoàn thiện $gp
    sw      $31, 28($sp)                ; Lưu địa chỉ trả về $ra ($31) lên stack (vì main gọi puts)

    ; === Nạp địa chỉ hàm puts() qua cửa sổ $gp và địa chỉ chuỗi vào $a0 ($4) ===
    lw      $25, %call16(puts)($28)     ; $t9 ($25) = địa chỉ hàm puts từ bảng GOT/GP (chỉ 1 lệnh!)
    lui     $4, %hi($LC0)               ; Nạp 16 bit cao địa chỉ chuỗi vào $a0 ($4)
    jalr    $25                         ; Gọi puts(), lưu (PC + 8) vào $ra ($31)
    addiu   $4, $4, %lo($LC0)           ; [BRANCH DELAY SLOT] Thực thi TRƯỚC khi nhảy vào puts()!

    ; === Epilogue ===
    lw      $31, 28($sp)                ; Khôi phục $ra từ stack
    move    $2, $0                      ; $v0 ($2) = 0 (giả lệnh của: addu $2, $0, $0)
    j       $31                         ; Trở về hàm gọi theo $ra
    addiu   $sp, $sp, 32                ; [BRANCH DELAY SLOT] Giải phóng stack TRƯỚC khi nhảy về!
```

Nếu biên dịch bằng GCC `-O0` (tắt tối ưu hóa) và mở trong IDA Pro, bạn sẽ thấy thêm ba đặc điểm thú vị khác:
1. IDA gộp cặp `LUI` + `ADDIU` thành một giả lệnh **`LA $a0, aHelloWorld`** hiển thị kích thước 8 byte.
2. Trình biên dịch không dám nhét lệnh hữu ích vào sau lệnh nhảy nên chèn các lệnh **`NOP`** — thực chất trên MIPS không có opcode riêng cho `NOP`, nên nó được mã hóa bằng `SLL $zero, $zero, 0` (`0x00000000`) hoặc đôi khi `OR $at, $zero`!
3. Vì `main` gọi `puts`, nó **không còn là hàm lá** nên bắt buộc phải lập khung ngăn xếp 32 byte để bảo toàn `$ra` (`$31`) và `$gp` (`$28`).

---

:::concept Giải nghĩa Kỹ thuật: Cơ chế Branch Delay Slot & Global Pointer (GP) trên MIPS
Hai đặc điểm khiến người mới dịch ngược firmware router/IoT nền MIPS hay "đọc lộn trình tự" nhất là **Branch Delay Slot** và **Global Pointer**.

**1. Branch Delay Slot — Tại sao lệnh nằm SAU lệnh nhảy lại chạy TRƯỚC?**

Trong đường ống (pipeline) 5 tầng kinh điển của MIPS R2000/R3000 (Fetch $\rightarrow$ Decode $\rightarrow$ Execute $\rightarrow$ Memory $\rightarrow$ Writeback), khi lệnh nhảy (`J`, `JR`, `JALR`, `BEQ`, `BNE`) đang ở tầng Decode để tính địa chỉ đích, tầng Fetch **đã kịp nạp sẵn lệnh nằm ngay kế tiếp (`PC + 4`) vào đường ống rồi**. Thay vì thiết kế mạch phần cứng phức tạp để xả bỏ lệnh đó (gây lãng phí 1 chu kỳ *bubble*), các kiến trúc sư MIPS quyết định phơi bày thẳng đặc tính đường ống này ra thành luật của ISA: **CPU luôn thực thi xong lệnh ngay sau lệnh nhảy (ở vị trí `PC + 4`) trước khi chuyển luồng sang đích nhảy!**

Hệ quả trực tiếp khi dịch ngược MIPS:
- Lệnh `JALR $25` ở trên lưu **`PC + 8`** (chứ không phải `PC + 4`) vào `$ra`, vì lệnh ở `PC + 4` (`addiu $4, $4, %lo($LC0)`) đã được chạy trong delay slot trước khi vào `puts()`.
- Trình biên dịch tối ưu hóa luôn tìm cách **kéo 1 lệnh độc lập đứng trước lệnh nhảy xuống nhét vào delay slot** để đỡ phải chèn `NOP` vô ích. Đó là lý do ở dòng cuối của `main`, lệnh thu hồi ngăn xếp `addiu $sp, $sp, 32` lại nằm **bên dưới** lệnh trả về `j $31`! Nếu đọc MIPS theo tư duy x86, bạn sẽ tưởng `addiu` là "mã chết không bao giờ chạy tới" (*unreachable code*) — một sai lầm cực kỳ nghiêm trọng khi phân tích hợp ngữ MIPS.

**2. Global Pointer (`$gp` / `$28`) — Bí mật của cửa sổ 64 KiB**

Vì mọi lệnh MIPS rộng cố định 32 bit, mỗi lệnh đọc/ghi bộ nhớ (`LW`/`SW`) chỉ có 16 bit độ lệch có dấu — tức chỉ truy cập trực tiếp được phạm vi `[-32768 .. +32767]` tính từ một thanh ghi nền. Nếu không có mẹo gì, muốn đọc một biến toàn cục hay địa chỉ hàm thư viện ở vị trí bất kỳ trong không gian 32-bit, CPU luôn mất **2 lệnh** (`LUI` + `LW`).

Để cắt giảm xuống còn **1 lệnh duy nhất**, MIPS (và PowerPC) dành riêng thanh ghi `$gp` (`$28`) trỏ vào **chính giữa một vùng dữ liệu nóng rộng đúng 64 KiB** (gồm các phân đoạn `.sdata` — *small data*, `.sbss` — *small BSS* và bảng GOT chứa địa chỉ hàm import như `puts`). Nhờ thế, chỉ cần một lệnh `lw $t9, %call16(puts)($gp)` là lấy ngay được địa chỉ hàm — giống như vùng nhớ phân đoạn 64 KiB thuở sơ khai, nhưng phục vụ trực tiếp cho tốc độ giải mã PIC trên RISC.
:::

---

:::concept Giải nghĩa Kỹ thuật: Nạp Địa chỉ PIC & Thunk Functions (RIP-Relative · ADRP+ADD · PLT/IAT)
Phần mềm hiện đại bắt buộc phải hỗ trợ **ASLR** (Address Space Layout Randomization) và **thư viện liên kết động** (`.dll`, `.so`, `.dylib`). Nghĩa là lúc biên dịch, trình biên dịch **không biết trước** địa chỉ tuyệt đối của chuỗi hằng `"hello, world"` hay địa chỉ thật của `printf`/`puts` trong bộ nhớ khi chạy! Ba kiến trúc lớn giải quyết bài toán tạo con trỏ độc lập vị trí (*Position-Independent Code*) theo ba cách đặc trưng:

1. **x86-64 — Đánh địa chỉ tương đối theo `RIP` (`[RIP + disp32]`)**:
   - Lệnh `lea rdi, [rip + 0x200a14]` cộng độ lệch có dấu 32-bit vào địa chỉ lệnh kế tiếp, vươn tới bất kỳ chuỗi/biến toàn cục nào trong phạm vi $\pm 2\text{ GiB}$ chỉ trong **1 lệnh 7 byte duy nhất**, không tốn thanh ghi nền riêng.
2. **ARM64 — Bộ đôi phân trang `ADRP` + `ADD`**:
   - Với lệnh 32-bit cố định, ARM64 chỉ có thể mã hóa một độ lệch trang 21-bit (nhân với kích thước trang $4\text{ KiB} = 2^{12}$).
   - Lệnh thứ nhất **`ADRP X0, #page`** xóa 12 bit thấp của `PC` về 0 rồi cộng `imm21 << 12`, tìm ra **địa chỉ đầu trang 4 KiB** chứa dữ liệu trong phạm vi khổng lồ $\pm 4\text{ GiB}$.
   - Lệnh thứ hai **`ADD X0, X0, #offset12`** cộng phần dư 12-bit (`0x000`..`0xFFF`) bên trong trang đó. Ghép lại: $\text{Addr} = (\text{PC} \mathbin{\&} \sim\text{0xFFF}) + (\text{imm21} \ll 12) + \text{imm12}$.
   - *Mẹo dịch ngược*: Khi thấy cặp `ADRP Xn, ...` theo sau bởi `ADD Xn, Xn, #...` (hoặc `LDR Xm, [Xn, #...]`), đó là dấu hiệu chắc chắn 100% chương trình đang nạp địa chỉ chuỗi, biến toàn cục hoặc bảng nhảy!
3. **Thunk Functions (PLT trên ELF / `__symbolstub` trên Mach-O / IAT Jump Thunk trên PE)**:
   - Tại sao mã nguồn không gọi trực tiếp vào địa chỉ của `puts` bên trong `libc.so` hay `ucrtbase.dll`? Bởi nếu chương trình gọi `puts` ở 500 chỗ khác nhau mà ghi cứng địa chỉ vào 500 lệnh `CALL`/`BL`, bộ nạp hệ điều hành (OS Loader) sẽ phải sửa 500 vị trí trong phân đoạn mã (vừa chậm khởi động, vừa phá vỡ cơ chế chia sẻ trang mã chỉ đọc giữa nhiều tiến trình, lại bất khả thi trên ARM/MIPS vì khoảng cách tới thư viện vượt quá tầm nhảy $\pm 32\text{ MiB}$).
   - Giải pháp là đặt **một biến con trỏ duy nhất** cho mỗi hàm import trong bảng dữ liệu ghi được (IAT trên Windows, GOT trên Linux/macOS) để OS Loader điền đúng 1 lần, kèm theo một **hàm chuyển tiếp cực ngắn (Thunk / PLT Stub)** — ví dụ `LDR PC, =__imp__puts` trên ARM hay `jmp qword ptr [rip + puts@got]` trên x86-64. Mọi lời gọi trong chương trình đều nhảy gần tới Thunk này! (Hơn nữa, trên ARM32, Thunk còn kiêm luôn vai trò "ổ cắm chuyển đổi" chế độ từ Thumb-2 sang ARM thông qua `BLX`).
:::

---

## 1.5. Bảng Đối chiếu Nhanh Đa Kiến trúc cho Người Dịch ngược

Khi mở một tệp nhị phân lạ trong disassembler, bảng tham chiếu dưới đây giúp bạn lập tức định vị thanh ghi chức năng và cấu trúc hàm cốt lõi mà không bị nhầm lẫn giữa các ISA:

| Đặc tính kiến trúc | x86 (32-bit) | x86-64 (Win64 / SysV) | ARM32 / Thumb-2 | ARM64 (AArch64) | MIPS (O32 32-bit) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Độ dài lệnh** | Biến thiên (1–15 byte) | Biến thiên (1–15 byte) | 4B (ARM) / 2–4B (Thumb-2) | Cố định **4 byte** | Cố định **4 byte** |
| **Số lượng GPR** | 8 (`EAX`..`EDI`) | 16 (`RAX`..`R15`) | 16 (`R0`..`R15`) | 31 (`X0`..`X30`) + `XZR`/`SP` | 32 (`$0`..`$31`) |
| **Thanh ghi hằng 0** | Không (`XOR EAX, EAX`) | Không (`XOR EAX, EAX`) | Không (`MOV R0, #0`) | **`XZR` / `WZR`** | **`$0` (`$zero`)** |
| **Con trỏ ngăn xếp** | `ESP` | `RSP` | `SP` (`R13`) | `SP` (căn chỉnh 16B) | `$sp` (`$29`) |
| **Con trỏ khung (FP)** | `EBP` | `RBP` | `R11` (ARM) / `R7` (Thumb) | `X29` (`FP`) | `$fp` (`$30`) |
| **Lưu địa chỉ trả về** | Trên ngăn xếp (`CALL`) | Trên ngăn xếp (`CALL`) | Thanh ghi **`LR` (`R14`)** | Thanh ghi **`X30` (`LR`)** | Thanh ghi **`$ra` (`$31`)** |
| **Thanh ghi trả về** | `EAX` (`EDX:EAX` 64b) | `RAX` (`RDX:RAX` 128b) | `R0` (`R0:R1` 64b) | `X0` / `W0` (`X0:X1` 128b) | `$v0` (`$2`), `$v1` (`$3`) |
| **Tham số nguyên đầu** | Trên ngăn xếp (`cdecl`) | Win: `RCX,RDX,R8,R9`<br>SysV: `RDI,RSI,RDX,RCX,R8,R9` | `R0, R1, R2, R3` | `X0`..`X7` (8 thanh ghi!) | `$a0`..`$a3` (`$4`..`$7`) |
| **Lệnh gọi & trả về** | `CALL` / `RET` | `CALL` / `RET` | `BL`,`BLX` / `BX LR`,`POP {PC}` | `BL`,`BLR` / `RET` | `JAL`,`JALR` / `JR $ra` |
| **Địa chỉ PIC chuỗi** | `CALL $+5; POP reg` | `LEA reg, [RIP+disp32]` | `ADR` / `MOVW`+`MOVT`+`ADD PC` | **`ADRP` + `ADD`** | `LUI`+`ADDIU` / qua `$gp` |
| **Đặc sản cần cảnh giác** | `ADD ESP, n` vs `POP ECX`; `LEAVE` | Zero-ext 32-bit; Shadow Space (Win); `XOR EAX, EAX` variadic (SysV) | Literal pool trong `.text`; đổi mode `BLX`; byte `2-1-4-3` | Pre/Post-index `STP`/`LDP`; `MOV`/`MOVK`; `W0` vs `X0` | **Branch Delay Slot** (`PC+8`); `$gp` 64KiB; giả lệnh `MOVE`/`LA`/`NOP` |

---

:::modern2026 Dịch ngược Đa Kiến trúc năm 2026: Kỷ nguyên ARM64, RISC-V & Trình dịch ngược Thế hệ mới | status=evolved
Khi Dennis Yurichev viết những chương đầu của *Reverse Engineering for Beginners* khoảng giai đoạn 2013–2016, x86 32-bit vẫn chiếm tỷ trọng lớn trong phần mềm Windows, ARM32/Thumb-2 thống trị thiết bị di động, ARM64 mới chập chững ra mắt trên iPhone 5s, và MIPS là vị vua của router gia đình. Bước sang năm 2026, bối cảnh kiến trúc và công cụ dịch ngược đã chuyển dịch sâu sắc:

1. **ARM64 (AArch64) trở thành kiến trúc chủ lực ngang hàng x86-64**:
   - Không còn giới hạn ở điện thoại Android/iOS, ARM64 nay chạy toàn bộ hệ sinh thái **Apple Silicon (M1–M4+)** trên macOS, máy chủ đám mây hiệu năng cao (**AWS Graviton4**, **Ampere**, **Google Axion**, **NVIDIA Grace**), và thế hệ laptop **Windows-on-ARM (Snapdragon X)**. Khác với ARM32 hay gặp mã hóa rắc rối giữa ARM/Thumb-2, gần như 100% nhị phân người dùng hiện đại trên ARM đều là AArch64 thuần túy (kèm phần mở rộng bảo mật phần cứng như **PAC — Pointer Authentication** với `PACIASP`/`AUTIASP` và **BTI — Branch Target Identification** ngay tại prologue/epilogue hàm mà người dịch ngược sẽ thấy dày đặc trên iOS/macOS và Linux ARM64 mới!).
2. **RISC-V thay thế dần MIPS trong thế giới nhúng & IoT — và loại bỏ Branch Delay Slot**:
   - MIPS phần lớn đã bước vào giai đoạn bảo trì di sản (legacy router/firmware), trong khi **RISC-V (RV32I / RV64GC)** bùng nổ mạnh mẽ trong vi điều khiển (ESP32-C/P), bộ điều khiển SSD, SoC AI và chip bảo mật.
   - Tin vui cho người học RE4B: nắm vững MIPS và ARM64 giúp bạn đọc hợp ngữ RISC-V gần như tức thì! RISC-V kế thừa thanh ghi hằng 0 (`x0`/`zero`), kiến trúc Load/Store 32 thanh ghi (`a0–a7`, `ra`, `sp`, `gp`), cặp nạp địa chỉ PC-relative (`AUIPC` + `ADDI`, tương đương `ADRP` + `ADD` của ARM64), nhưng **xóa bỏ hoàn toàn Branch Delay Slot** khét tiếng của MIPS để phù hợp với vi kiến trúc siêu vô hướng hiện đại.
3. **Cách mạng Trình dịch ngược (Decompiler) & Phân tích bằng Ngôn ngữ Trung gian (IL)**:
   - Thời RE4B ra đời, đọc hợp ngữ thủ công trong OllyDbg (32-bit, nay đã lỗi thời — thay bằng **x64dbg**) hoặc mua Hex-Rays đắt đỏ là lựa chọn chính. Năm 2026, ba trụ cột **IDA Pro 9** (mở rộng hỗ trợ đa kiến trúc, hợp nhất IDA Home/Teams), **Ghidra 11+** (mã nguồn mở từ NSA với bộ dịch ngược P-Code miễn phí cho cả x64, ARM64, MIPS, RISC-V) và **Binary Ninja** (kiến trúc IL đa tầng LLIL $\rightarrow$ MLIL $\rightarrow$ HLIL sắc nét) cho phép tái dựng mã giả C rất nhanh, hỗ trợ thêm các plugin AI/LLM gợi ý đặt tên biến và tóm tắt hàm.
   - Tuy vậy, **đọc hiểu hợp ngữ gốc vẫn không bao giờ lỗi thời**: các bộ dịch ngược tự động vẫn thường xuyên hiểu sai khi gặp tối ưu hóa hung hãn (`-O3`/LTO), mã làm rối (*obfuscation*), hàm có quy ước gọi tùy chỉnh, thanh ghi cờ ẩn, mã SIMD/PAC hay lỗi tràn số tinh vi. Chính khả năng đối chiếu trực tiếp giữa mã giả C và từng lệnh `ADRP`/`STP`/`XOR`/`JALR` mới tách biệt chuyên gia dịch ngược thực thụ khỏi người chỉ biết bấm phím `F5`.
:::

---

## Tổng kết Chương 1

Qua ba mẫu kinh điển — **hàm rỗng**, **hàm trả về hằng số** và **`printf("hello, world\n")`** — ta đã giải mã trọn vẹn bộ khung vận hành của bốn họ kiến trúc lớn:
- **x86 / x86-64** dựa vào ngăn xếp cho địa chỉ trả về (`CALL`/`RET`), độ dài lệnh linh hoạt, nổi bật với lệnh xóa `XOR EAX, EAX`, `LEAVE`, căn chỉnh stack 16-byte, Shadow Space 32 byte (Win64) và quy ước `AL` đếm thanh ghi XMM cho hàm variadic (SysV).
- **ARM32 / Thumb-2** tối ưu mật độ mã với lệnh 16/32-bit, dùng `LR` lưu địa chỉ trả về, nạp hằng số qua Literal Pool hoặc `MOVW`/`MOVT`, và thoát hàm gọn gàng bằng `POP {..., PC}`.
- **ARM64** chuẩn hóa 31 thanh ghi 64-bit (`X0`–`X30`), dùng cặp `STP`/`LDP` pre/post-index cho prologue/epilogue, cặp `ADRP`+`ADD` cho địa chỉ PIC 4 KiB và lệnh `RET` chuyên dụng.
- **MIPS** thể hiện rõ triết lý RISC sơ khai với thanh ghi `$zero`, cửa sổ 64 KiB qua `$gp`, và **Branch Delay Slot** buộc người đọc luôn kiểm tra lệnh đứng ngay sau mọi câu lệnh rẽ nhánh.

Ở **Chương 2**, ta sẽ bước sâu vào trung tâm của mọi cuộc gọi hàm: **cấu trúc bộ nhớ Ngăn xếp (Stack), toàn bộ hệ thống Quy ước Gọi hàm (Calling Conventions), Con trỏ, Tham chiếu, `alloca()`, trả về `struct` lớn và tối ưu Tail-Call**.
