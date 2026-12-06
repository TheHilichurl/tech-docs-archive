# Chương 2: Ngăn xếp, Quy ước Gọi hàm, Con trỏ & Tham chiếu

Nếu Chương 1 giúp bạn đọc được từng hàm cô lập, thì Chương 2 mở khóa **giao thức kết nối giữa mọi hàm trong chương trình**: cách CPU tổ chức **ngăn xếp (stack)**, cách hàm gọi (*caller*) và hàm được gọi (*callee*) thương lượng vị trí truyền tham số và trả kết quả thông qua **quy ước gọi hàm (calling conventions)**, bản chất thực sự của **con trỏ và tham chiếu C++** ở tầng mã máy, cùng ba mẫu biên dịch cực kỳ phổ biến trong thực chiến dịch ngược: cấp phát động trên ngăn xếp bằng **`alloca()`**, trả về **`struct` lớn qua con trỏ ẩn**, và **tối ưu hóa gọi đuôi (*tail-call optimization*)**.

---

## 2.1. Giải phẫu Ngăn xếp (Stack) & Bố cục Khung hàm

### Bản chất vật lý của Ngăn xếp trong bộ nhớ

Ngăn xếp là một vùng RAM liên tục hoạt động theo nguyên tắc **LIFO (*Last-In, First-Out*)** — vào sau ra trước. Trên gần như mọi kiến trúc hiện đại (x86, x86-64, ARM, ARM64, MIPS, RISC-V), ngăn xếp **tăng trưởng ngược từ địa chỉ bộ nhớ cao xuống địa chỉ bộ nhớ thấp**. Điều này tạo ra một nghịch lý trực quan mà người mới dịch ngược rất hay nhầm lẫn:
- **"Đẩy lên đỉnh ngăn xếp" (`PUSH`)** thực chất làm **giảm** giá trị thanh ghi con trỏ ngăn xếp (`ESP`/`RSP`/`SP`): trên x86-64, `push rax` tương đương `sub rsp, 8; mov [rsp], rax`.
- **"Lấy khỏi đỉnh ngăn xếp" (`POP`)** thực chất làm **tăng** con trỏ ngăn xếp: `pop rax` tương đương `mov rax, [rsp]; add rsp, 8`.
- **Cấp phát biến cục bộ** làm **giảm** `SP` (`sub rsp, 0x40`), còn **giải phóng biến cục bộ** làm **tăng** `SP` (`add rsp, 0x40`).

Trong suốt vòng đời một lời gọi hàm, ngăn xếp đảm nhận bốn nhiệm vụ sống còn:
1. Lưu **địa chỉ trả về (Return Address)** — tự động qua lệnh `CALL` trên x86/x86-64, hoặc thủ công qua `STP`/`STMFD`/`SW` lưu `LR`/`$ra` trên ARM/ARM64/MIPS đối với hàm không phải hàm lá.
2. Lưu **tham số truyền vào** (tất cả tham số trên x86 `cdecl`/`stdcall`, hoặc các tham số vượt quá số lượng thanh ghi trên x86-64, ARM64 và MIPS).
3. Cấp phát không gian cho **biến cục bộ (local variables)** và mảng cố định trên khung hàm.
4. Bảo toàn giá trị cũ của **con trỏ khung (`EBP`/`RBP`/`X29`)** cùng các thanh ghi **callee-saved** mà hàm này sẽ ghi đè.

### Bố cục Khung Ngăn xếp (Stack Frame Layout) chuẩn trên x86 32-bit

Ngay sau khi hàm hoàn tất khúc dạo đầu (`push ebp; mov ebp, esp; sub esp, X`), bố cục khung ngăn xếp 32-bit có cấu trúc đối xứng tuyệt đẹp xoay quanh mỏ neo `EBP`:

```
Địa chỉ CAO (đáy ngăn xếp — khung của hàm gọi Caller)
+---------------------------------------------------+
|  Tham số thứ 3 (arg3)                             |  [EBP + 16]  (+0x10)
|  Tham số thứ 2 (arg2)                             |  [EBP + 12]  (+0x0C)
|  Tham số thứ 1 (arg1)                             |  [EBP + 8]   (+0x08)
+---------------------------------------------------+
|  Địa chỉ trả về (Return Address do CALL đẩy vào)  |  [EBP + 4]   (+0x04)
+---------------------------------------------------+
|  Giá trị EBP cũ (Saved EBP do PUSH EBP đẩy vào)   |  [EBP + 0]   <── EBP trỏ ở đây
+---------------------------------------------------+
|  Biến cục bộ 1 (local_var_1)                      |  [EBP - 4]   (-0x04)
|  Biến cục bộ 2 (local_var_2)                      |  [EBP - 8]   (-0x08)
|  Mảng cục bộ / Thanh ghi callee-saved (EBX,ESI..)|  ...
+---------------------------------------------------+  <── ESP trỏ ở đây (đỉnh hiện tại)
Địa chỉ THẤP (hướng ngăn xếp tiếp tục mở rộng xuống)
```

> **Quy tắc vàng đọc nhanh dấu cộng/trừ trên x86/x86-64**: Khi một hàm có thiết lập Frame Pointer (`EBP`/`RBP`), mọi truy cập mang **độ lệch dương** (`[ebp+8]`, `[ebp+12]`, `[rbp+16]`) đều là **tham số đầu vào** do hàm gọi truyền xuống; mọi truy cập mang **độ lệch âm** (`[ebp-4]`, `[ebp-8]`, `[rbp-0x20]`) đều là **biến cục bộ** thuộc hàm hiện tại! (Riêng các trình tháo gỡ như IDA Pro khi hàm bỏ `EBP` sẽ hiển thị dạng `[esp+20h+var_10]` hoặc `[esp+20h+arg_0]` để triệt tiêu độ dịch `ESP` giúp người đọc nhìn thẳng ra tên biến).

### Hiện tượng "Rác" và "Bóng ma" trên Ngăn xếp (*Stack Noise*)

Trong mã C, biến cục bộ chưa khởi tạo được sách giáo khoa gọi là chứa "giá trị ngẫu nhiên". Dưới lăng kính dịch ngược, Dennis Yurichev nhắc ta một sự thật sắc bén hơn: **chúng không hề ngẫu nhiên — chúng là tàn dư ("bóng ma") mà các lời gọi hàm trước đó để lại nguyên vẹn trên vùng RAM ngăn xếp!**

Hãy xét đoạn mã C sau:

```c
#include <stdio.h>

void f1()
{
    int a = 1, b = 2, c = 3;
}

void f2()
{
    int a, b, c;            // Cố tình KHÔNG khởi tạo!
    printf("%d, %d, %d\n", a, b, c);
}

int main()
{
    f1();
    f2();
    return 0;
}
```

Khi biên dịch bằng MSVC không tối ưu hóa và chạy thử, kết quả in ra màn hình lại chính xác là:
- `1, 2, 3` (trên MSVC 2010), hoặc
- `3, 2, 1` (trên MSVC 2013)!

Lý do nằm ở cơ chế giải phóng ngăn xếp: lệnh epilogue `add esp, 12` (hay `mov esp, ebp`) **chỉ tăng thanh ghi con trỏ `ESP` lên**, tuyệt đối **không xóa trắng (zero-fill)** các ô nhớ cũ vì làm vậy sẽ tốn hiệu năng khổng lồ cho mọi lời gọi hàm. Khi `main()` gọi `f1()` xong rồi gọi ngay `f2()` tại cùng mức `ESP`, khung ngăn xếp của `f2()` phủ khít lên đúng tọa độ địa chỉ vật lý mà `f1()` vừa dùng — nên `a, b, c` của `f2()` đọc thẳng lại ba số `1, 2, 3`! Còn lý do MSVC 2013 in ngược thành `3, 2, 1` là vì chuẩn C/C++ không quy định thứ tự bố trí biến cục bộ trong khung ngăn xếp: trình biên dịch có toàn quyền đặt `a` ở `-4` hay `-12` tùy thuật toán cấp phát nội bộ.

> **Hệ quả bảo mật & dịch ngược**: Hiện tượng *stack noise* là nguồn gốc trực tiếp của các lỗ hổng **rò rỉ thông tin từ bộ nhớ chưa khởi tạo (*Uninitialized Stack Variable Information Disclosure*)** — chẳng hạn một hàm mã hóa để lại khóa bí mật trên stack, rồi một hàm xử lý mạng ngay sau đó gửi gói tin từ struct cục bộ chưa `memset(0)`! Đó cũng là lý do các thư viện mật mã học phải dùng hàm xóa không bị tối ưu hóa (`explicit_bzero`, `SecureZeroMemory`) trước khi thoát hàm.

### Tác dụng phụ khi quên giá trị trả về (`void main()`)

Tương tự *stack noise*, thanh ghi trả về `EAX`/`RAX` cũng giữ nguyên giá trị từ lời gọi hàm cuối cùng nếu hàm hiện tại không chủ động ghi đè lên nó. Hãy xem điều gì xảy ra nếu lập trình viên viết `void main() { printf("Hello, world!\n"); }` trên Linux:

```nasm
main:
    push    ebp
    mov     ebp, esp
    and     esp, -16
    sub     esp, 16
    mov     DWORD PTR [esp], OFFSET FLAT:.LC0   ; "Hello, world!"
    call    puts                                ; puts() trả về 14 (số ký tự in ra) vào EAX!
    leave                                       ; Không hề có lệnh xor eax, eax!
    ret
```

Mã khởi động CRT (`_start`) gọi `exit(main(argc, argv, envp))` bằng cách đẩy thẳng thanh ghi `EAX` sau `call main` vào `exit()`. Kết quả là chương trình thoát với mã lỗi (`echo $?`) bằng **`14`** — số ký tự mà `puts` vừa in ra bị "trượt" qua `EAX` thành exit code! Khi dịch ngược bằng Hex-Rays / Ghidra, bạn cũng sẽ rất hay gặp hiện tượng giả tương tự ở cuối các hàm C++ kết thúc bằng lời gọi destructor: vì decompiler đoán nhầm kiểu trả về là `int`, nó có thể hiển thị dòng mã giả kỳ quặc `return CString::~CString(&Str);` — đừng bị đánh lừa, đó chỉ là giá trị `EAX` còn sót lại sau lời gọi destructor mà thôi.

---

## 2.2. Hệ thống Quy ước Gọi hàm trên x86 32-bit (`cdecl`, `stdcall`, `fastcall`, `thiscall`)

Trong thế giới x86 32-bit, thanh ghi rất khan hiếm (chỉ có 8 GPR), nên lịch sử phần mềm đã sản sinh ra nhiều quy ước gọi hàm (*calling conventions*) khác nhau về hai câu hỏi cốt lõi: **(1) Tham số đi qua đâu và theo thứ tự nào?** và **(2) Ai là người dọn dẹp ngăn xếp sau khi hàm kết thúc — Caller hay Callee?**

Hãy xét cùng một hàm chuẩn $f(a, b, c) = a \cdot b + c$ để thấy rõ dấu vân tay của từng quy ước trong disassembly.

### 1. `cdecl` (C Declaration — Mặc định của C/C++ trên x86)

- **Truyền tham số**: Đẩy toàn bộ lên ngăn xếp theo thứ tự **từ phải sang trái** (`arg3`, rồi `arg2`, rồi `arg1`), sao cho `arg1` nằm gần đỉnh stack nhất tại `[ebp+8]`.
- **Dọn ngăn xếp**: **Hàm gọi (`caller`) chịu trách nhiệm dọn** bằng lệnh `add esp, 4*N` ngay sau `call`.
- **Tên trang trí**: Gắn tiền tố `_` trên Windows (`_f`).

```nasm
; === Phía Caller (cdecl) ===
push    3                   ; arg3 (c)
push    2                   ; arg2 (b)
push    1                   ; arg1 (a)
call    _f
add     esp, 12             ; Caller thu hồi 3 * 4 = 12 byte!

; === Phía Callee ===
_f:
    mov     eax, [esp+4]    ; a (không cần lập khung EBP khi tối ưu)
    imul    eax, [esp+8]    ; a * b
    add     eax, [esp+12]   ; a * b + c
    ret                     ; RET thuần túy (0xC3), không có toán hạng!
```

**Tại sao `printf` BẮT BUỘC phải dùng `cdecl` chứ không thể dùng `stdcall`?**
Với hàm có số lượng tham số khả biến (*variadic function*) như `printf(fmt, ...)`, mã máy của `printf` nằm cố định trong `msvcrt.dll` hay `libc.so` và **không hề biết tại thời điểm biên dịch** sẽ có bao nhiêu tham số được đẩy vào mỗi lần gọi. Nếu `printf` cố tự dọn stack dựa vào việc đếm số ký tự `%` trong chuỗi định dạng, chỉ cần một lỗi chính tả của lập trình viên truyền thiếu/thừa tham số sẽ làm lệch `ESP` và khiến chương trình sập ngay lập tức. Ngược lại, **caller** tại điểm gọi luôn biết chính xác mình vừa `push` bao nhiêu byte — nên chỉ `caller` mới dọn stack an toàn được!

### 2. `stdcall` (Standard Call — Chuẩn Win32 API)

- **Truyền tham số**: Giống hệt `cdecl` — đẩy lên stack từ phải sang trái.
- **Dọn ngăn xếp**: **Hàm được gọi (`callee`) tự dọn** bằng lệnh **`RET N`** (mã máy `0xC2 imm16`), trong đó $N = \text{số tham số} \times 4$. Lệnh `RET 12` thực hiện đồng thời hai việc: bật địa chỉ trả về 4 byte vào `EIP`, rồi cộng thêm `12` vào `ESP`!
- **Ưu điểm & Dấu ấn dịch ngược**: Giảm kích thước tệp thực thi vì không phải lặp lại `add esp, N` ở hàng trăm chỗ gọi hàm (rất quan trọng với DLL hệ thống Win32 như `kernel32.dll`, `user32.dll`). Trong bản export có trang trí tên (MSVC), hàm mang dạng `_f2@12` — con số sau `@` là tổng số byte tham số.
- **Mẹo vàng khi dịch ngược Win32**: Nhìn thẳng vào lệnh cuối cùng `retn 0Ch` (`ret 12`) của một hàm lạ, lấy `12 / 4 = 3` — bạn biết ngay lập tức hàm đó nhận đúng **3 tham số 32-bit** (hoặc 1 tham số 64-bit + 1 tham số 32-bit) mà chưa cần đọc một dòng nào trong thân hàm!

```nasm
; === Phía Caller (stdcall) ===
push    3
push    2
push    1
call    _f2@12
; KHÔNG có add esp, 12 ở đây!

; === Phía Callee ===
_f2@12:
    mov     eax, [esp+4]
    imul    eax, [esp+8]
    add     eax, [esp+12]
    ret     12              ; Callee tự dọn 12 byte tham số!
```

### 3. `fastcall`, GCC `regparm` & OpenWatcom

Để giảm truy cập ngăn xếp, các trình biên dịch 32-bit nghĩ ra cách truyền vài tham số đầu qua thanh ghi. Tuy nhiên, **`fastcall` không có chuẩn công nghiệp thống nhất** (gọi chéo DLL giữa các trình biên dịch khác nhau rất dễ vỡ):
- **MSVC & GCC `__fastcall`**: Tham số 1 $\rightarrow$ `ECX`, tham số 2 $\rightarrow$ `EDX`, từ tham số 3 trở đi đẩy lên ngăn xếp từ phải sang trái; **callee dọn** các tham số trên stack bằng `RET N` (tên trang trí MSVC: `@f3@12`).
- **GCC `-mregparm=3`** (rất phổ biến trong nhân Linux 32-bit): Truyền tối đa 3 tham số qua **`EAX`, `EDX`, `ECX`**, phần dư qua stack; **caller dọn** ngăn xếp.
- **Borland Delphi / C++Builder (`register`)**: Dùng `EAX`, `EDX`, `ECX` nhưng đẩy tham số dư từ **trái sang phải** và **callee dọn**.
- **OpenWatcom**: Truyền tới 4 tham số qua `EAX`, `EDX`, `EBX`, `ECX` và gắn dấu `_` ở **cuối** tên hàm.

```nasm
; int __fastcall f3(int a, int b, int c) { return a*b+c; } — MSVC tối ưu
; a trong ECX, b trong EDX, c tại [esp+4]
@f3@12:
    imul    ecx, edx        ; a * b
    mov     eax, [esp+4]    ; c
    add     eax, ecx        ; a * b + c
    ret     4               ; Chỉ dọn 4 byte của tham số thứ 3 trên stack!
```

### 4. `thiscall` (Phương thức Lớp trong C++ 32-bit)

Mọi phương thức thành viên không tĩnh (*non-static member function*) trong C++ thực chất là một hàm C thông thường được trình biên dịch ngầm chèn thêm con trỏ đối tượng **`this`** làm tham số ẩn:
- **MSVC x86 (`__thiscall`)**: Truyền con trỏ `this` qua thanh ghi **`ECX`**, các tham số tường minh đẩy lên stack từ phải sang trái, và **callee dọn** stack bằng `RET N` (trừ khi phương thức có `...` variadic thì tự hạ xuống `cdecl` và `this` bị đẩy lên stack). Khi dịch ngược phần mềm C++ Windows 32-bit, hễ thấy `lea ecx, [ebp-0x18]; call sub_401200`, bạn biết ngay `sub_401200` là một phương thức C++ và `[ebp-0x18]` là một đối tượng cục bộ!
- **GCC x86 (Itanium C++ ABI)**: Không dùng thanh ghi riêng; `this` đơn giản được đẩy lên ngăn xếp như **tham số đầu tiên** theo chuẩn `cdecl` (nên trong disassembly, mọi phương thức C++ luôn có vẻ nhiều hơn mã nguồn 1 tham số).

---

## 2.3. Quy ước Gọi hàm 64-bit Hiện đại: Win64 · System V AMD64 · AAPCS64

Khi ngành công nghiệp chuyển lên 64-bit, các hãng thiết kế ABI đã chớp thời cơ để **dẹp bỏ mớ hỗn độn** `cdecl`/`stdcall`/`fastcall`/`thiscall`: mỗi hệ điều hành trên một kiến trúc 64-bit giờ chỉ dùng **một quy ước gọi hàm chuẩn duy nhất**!

### 2.3.1. Windows x64 ABI (MSVC, MinGW-w64, Clang-cl)

- **Tham số nguyên & con trỏ (4 tham số đầu)**: `RCX`, `RDX`, `R8`, `R9` (trong C++, con trỏ `this` luôn chiếm `RCX`, tham số 1 lùi sang `RDX`).
- **Tham số dấu phẩy động (4 tham số đầu)**: `XMM0`, `XMM1`, `XMM2`, `XMM3`. **Quy tắc ghép khe (Slot Matching)**: Nếu hàm là `void f(int a, double b, int c, double d)`, thì `a` vào `RCX` (slot 1), `b` vào `XMM1` (slot 2 — bỏ trống `RDX` và `XMM0`!), `c` vào `R8` (slot 3), `d` vào `XMM3` (slot 4). Riêng hàm variadic còn phải sao chép giá trị `XMM` sang thanh ghi nguyên tương ứng!
- **Tham số thứ 5 trở đi**: Đẩy lên ngăn xếp tại `[RSP+0x20]`, `[RSP+0x28]`, `[RSP+0x30]`...
- **Shadow Space (Home Space / Scratch Space) 32 byte**: Trước **mọi** lời gọi hàm (dù hàm nhận 0 tham số!), caller phải chừa sẵn 32 byte trống tại `[RSP+0x00 .. RSP+0x1F]` để callee tùy ý cất giữ 4 thanh ghi `RCX, RDX, R8, R9` xuống đó (rất hữu ích khi gỡ lỗi hoặc khi gọi hàm variadic cần đổ toàn bộ tham số thành mảng liên tục trên stack!).
- **Dọn stack**: Luôn là **caller** (nhờ đó giữ khung stack cố định suốt thân hàm).
- **Trả kết quả**: `RAX` (nguyên/con trỏ) hoặc `XMM0` (float/double — bỏ hẳn ngăn xếp x87 `ST(0)`!).
- **Thanh ghi Callee-saved (Non-volatile)**: `RBX, RBP, RDI, RSI, RSP, R12–R15` và **`XMM6–XMM15`** (lưu ý quan trọng: `RDI` và `RSI` phải được bảo toàn trên Windows x64!).

Hãy xem ví dụ 7 tham số trong RE4B (`int64_t f1(a, b, c, d, e, f, g)`) biên dịch bằng MSVC x64:

```c
long long f1(long long a, long long b, long long c, long long d,
             long long e, long long f, long long g)
{
    return a*b + c*d + e*f + g;
}
```

```nasm
; === MSVC x64 không tối ưu (/Od) — Sử dụng trọn vẹn 32 byte Shadow Space ===
; Ngay khi vào hàm: [rsp+0] là Return Address, [rsp+8..+32] là Shadow Space!
f1 PROC
    mov     [rsp+32], r9        ; Cất d vào Shadow Space slot 4
    mov     [rsp+24], r8        ; Cất c vào Shadow Space slot 3
    mov     [rsp+16], rdx       ; Cất b vào Shadow Space slot 2
    mov     [rsp+8],  rcx       ; Cất a vào Shadow Space slot 1
    ; Tham số e, f, g nằm liền kề ngay sau Shadow Space ở [rsp+40], [rsp+48], [rsp+56]!
    mov     rax, [rsp+8]
    imul    rax, [rsp+16]
    ; ... cộng tiếp c*d + e*f + g ...
    ret     0
f1 ENDP

; === MSVC x64 tối ưu (/Ox) — Bỏ qua Shadow Space trong f1, nhưng Caller VẪN cấp phát ===
main PROC
    sub     rsp, 72             ; 32B Shadow Space + 24B cho arg5..7 + 8B căn chỉnh + 8B dư
    mov     qword ptr [rsp+48], 7   ; g (arg7)
    mov     qword ptr [rsp+40], 6   ; f (arg6)
    mov     qword ptr [rsp+32], 5   ; e (arg5)
    mov     r9d, 4                  ; d (arg4)
    lea     r8d, [r9-1]             ; Mẹo MSVC: dùng LEA thay MOV r8d, 3 (4B vs 5B!)
    lea     edx, [r9-2]             ; edx = 2
    lea     ecx, [r9-3]             ; ecx = 1
    call    f1
    ; ...
    add     rsp, 72
    ret     0
main ENDP
```

*Dấu ấn MSVC cực hay trong đoạn mã trên*: Để nạp các hằng số nhỏ liên tiếp `4, 3, 2, 1`, MSVC chỉ nạp `mov r9d, 4` rồi dùng chuỗi **`lea r8d, [r9-1]`**, **`lea edx, [r9-2]`**, **`lea ecx, [r9-3]`** — bởi mỗi lệnh `LEA` với độ lệch 8-bit ngắn hơn lệnh `MOV imm32` từ 1 đến 2 byte!

### 2.3.2. System V AMD64 ABI (Linux, macOS, FreeBSD)

- **Tham số nguyên & con trỏ (6 tham số đầu)**: `RDI`, `RSI`, `RDX`, `RCX`, `R8`, `R9`.
- **Tham số dấu phẩy động (8 tham số đầu)**: `XMM0`..`XMM7` — **độc lập hoàn toàn** với 6 thanh ghi nguyên (nên `f(int a, double b, int c)` truyền `a` vào `EDI`, `b` vào `XMM0`, `c` vào `ESI`, không bỏ trống khe nào!).
- **Không có Shadow Space**: Tham số nguyên thứ 7 nằm ngay tại `[RSP+8]` (sau địa chỉ trả về).
- **Red Zone 128 byte**: Một đặc sản độc quyền của System V AMD64 — vùng nhớ `[RSP-128 .. RSP-1]` ngay bên dưới đỉnh ngăn xếp được hệ điều hành cam kết **không bị trình xử lý tín hiệu (signal handler) ghi đè**, giúp các **hàm lá** dùng tối đa 128 byte biến cục bộ mà không cần trừ/cộng `RSP` ở prologue/epilogue!
- **Trả kết quả**: `RAX` (hoặc cặp `RAX:RDX` cho kiểu 128-bit / struct $\le 16$ byte), `XMM0` (hoặc `XMM0:XMM1`).
- **Thanh ghi Callee-saved**: Chỉ có `RBX, RBP, RSP, R12–R15` (**toàn bộ `XMM0–XMM15` và `RDI, RSI` đều là caller-saved**).

### 2.3.3. AAPCS64 (ARM64 / AArch64 trên Linux, Android, macOS, Windows-on-ARM)

- **Tham số nguyên & con trỏ (8 tham số đầu)**: **`X0`–`X7`** (`W0`–`W7` cho kiểu 32-bit). Quá 8 tham số mới tràn ra ngăn xếp!
- **Tham số dấu phẩy động / SIMD (8 tham số đầu)**: **`V0`–`V7`** (`S0`–`S7` cho `float`, `D0`–`D7` cho `double`, độc lập với `X0`–`X7`).
- **Thanh ghi trả về cấu trúc lớn chuyên dụng (`X8`)**: Khác với x86-64 phải lấy mất thanh ghi tham số đầu tiên (`RCX`/`RDI`), ARM64 dành riêng **`X8`** (*Indirect Result Location Register*) để truyền địa chỉ vùng nhớ chứa `struct` lớn trả về.
- **Trả kết quả**: `X0` (hoặc `X0:X1` cho kiểu 128-bit / struct $\le 16$ byte); `V0`..`V3` cho tập hợp số thực đồng nhất (*HFA — Homogeneous Floating-point Aggregate*, ví dụ struct chứa 4 `float` như vector RGBA/Quaternion trả gọn trong `S0–S3`!).
- **Callee-saved**: `X19`–`X28`, `X29` (`FP`), `X30` (`LR`), và 64 bit thấp (`D8`–`D15`) của thanh ghi `V8`–`V15`.
- **Ví dụ `f(a, b, c) = a*b + c` trên ARM64 (`-O3` vs `-O0`)**:

```asm
; === ARM64 GCC -O3: Chỉ 2 lệnh nhờ Fused Multiply-Add (MADD)! ===
f:
    madd    w0, w0, w1, w2      ; W0 = (W0 * W1) + W2 — một lệnh duy nhất!
    ret

; === ARM64 GCC -O0: Lưu tham số ra Register Save Area trên stack ===
f_O0:
    sub     sp, sp, #16         ; Cấp phát 16 byte (luôn bội số 16 trên ARM64)
    str     w0, [sp, #12]       ; Lưu a
    str     w1, [sp, #8]        ; Lưu b
    str     w2, [sp, #4]        ; Lưu c
    ldr     w1, [sp, #12]
    ldr     w0, [sp, #8]
    mul     w1, w1, w0
    ldr     w0, [sp, #4]
    add     w0, w1, w0
    add     sp, sp, #16
    ret
```

### Bảng Tổng hợp So sánh các Quy ước Gọi hàm Phổ biến

| Quy ước / ABI | Tham số Nguyên đầu | Tham số Float đầu | Ai dọn Stack | Shadow / Red Zone | Callee-saved chính |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **x86 `cdecl`** | Stack (phải $\rightarrow$ trái) | Stack | **Caller** (`add esp`) | Không | `EBX, ESI, EDI, EBP` |
| **x86 `stdcall`** | Stack (phải $\rightarrow$ trái) | Stack | **Callee** (`ret N`) | Không | `EBX, ESI, EDI, EBP` |
| **x86 `fastcall`** | `ECX, EDX`, rồi Stack | Stack | **Callee** (`ret N`) | Không | `EBX, ESI, EDI, EBP` |
| **x86 `thiscall` (MSVC)** | `ECX` (`this`), rồi Stack | Stack | **Callee** (`ret N`) | Không | `EBX, ESI, EDI, EBP` |
| **Windows x64** | `RCX, RDX, R8, R9` | `XMM0–XMM3` (theo slot) | **Caller** | **Shadow 32B** (không Red Zone) | `RBX, RBP, RDI, RSI, R12–15, XMM6–15` |
| **System V AMD64** | `RDI, RSI, RDX, RCX, R8, R9` | `XMM0–XMM7` (độc lập) | **Caller** | **Red Zone 128B** (không Shadow) | `RBX, RBP, R12–R15` (không XMM) |
| **ARM64 (AAPCS64)** | `X0`–`X7` | `V0`–`V7` (độc lập) | **Caller** | Không (trừ macOS có 128B Red Zone) | `X19–X28, X29, X30, D8–D15` |
| **MIPS O32** | `$a0`–`$a3` (`$4`–`$7`) | `$f12, $f14` | **Caller** | Home space 16B (bắt buộc) | `$s0`–`$s7`, `$fp`, `$gp`, `$ra` |

---

:::concept Giải nghĩa Kỹ thuật: Đối chiếu Shadow Space (Windows x64) vs Red Zone (System V AMD64)
Hai lựa chọn thiết kế tưởng chừng trái ngược nhau này tạo ra dấu ấn cực kỳ rõ ràng giúp bạn phân biệt ngay một tệp nhị phân x86-64 biên dịch cho Windows hay cho Linux/macOS chỉ sau 3 giây nhìn vào prologue:

1. **Tại sao Windows x64 bắt Caller cấp phát 32 byte Shadow Space?**
   - Trong môi trường gỡ lỗi hoặc với hàm variadic (`printf(fmt, ...)`), callee cần xả 4 thanh ghi tham số đầu (`RCX, RDX, R8, R9`) thành một mảng liên tiếp trên ngăn xếp ngay trước các tham số thứ 5, 6, 7...
   - Vì caller đã dành sẵn đúng 32 byte liền kề bên dưới tham số thứ 5 (`[RSP+0x28]` tại lúc vào callee), callee chỉ việc chạy 4 lệnh `mov [rsp+8], rcx; mov [rsp+16], rdx; mov [rsp+24], r8; mov [rsp+32], r9` là toàn bộ tham số 1..N lập tức xếp thẳng hàng thành một mảng phẳng duy nhất trong bộ nhớ — cực kỳ đơn giản hóa thiết kế `va_list` (chỉ là một con trỏ `char*` thuần túy, khác hẳn cấu trúc `va_list` phức tạp 24 byte của System V!).
   - Cái giá phải trả: mọi hàm không phải hàm lá đều có lệnh `sub rsp, 28h` (40 byte) trở lên dù không có biến cục bộ nào.

2. **Tại sao System V AMD64 có Red Zone 128 byte nhưng Windows x64 tuyệt đối CẤM?**
   - Trên Linux/macOS/BSD, khi có tín hiệu POSIX (signal) gửi tới luồng đang chạy ở user-space, nhân hệ điều hành sẽ dịch chuyển con trỏ ngăn xếp xuống thêm **128 byte** trước khi đẩy ngữ cảnh tín hiệu (*signal frame*) lên stack. Nhờ "vùng đệm an toàn" này, các hàm lá trên System V có thể viết thẳng `mov [rsp-4], edi` mà không hề cần `sub rsp, ...` hay `add rsp, ...` — tiết kiệm 2 lệnh và 8 byte mã máy cho hàng nghìn hàm tiện ích nhỏ.
   - Ngược lại, trên Windows (và trong **nhân Linux — Linux Kernel** biên dịch với `-mno-red-zone`!), ngắt phần cứng hoặc cơ chế ngoại lệ/APC có thể chen ngang và đẩy dữ liệu trực tiếp xuống ngay địa chỉ `[RSP-8]`. Nếu mã Windows dám ghi biến vào dưới `RSP`, một ngắt bất kỳ xảy ra đúng khoảnh khắc đó sẽ lập tức phá nát dữ liệu của bạn!
:::

---

## 2.4. Con trỏ, Tham chiếu C++ & Truyền Tham số Đầu ra trong Mã máy

Trong C, mỗi hàm chỉ có một thanh ghi trả về chính (`EAX`/`RAX`/`X0`), nên muốn trả về nhiều kết quả (như cả tổng lẫn tích, hoặc như `scanf()`), lập trình viên truyền **địa chỉ bộ nhớ (con trỏ)** của biến đích vào hàm.

### Truyền con trỏ tới biến cục bộ vs biến toàn cục

Xét hai phiên bản kinh điển từ RE4B:

```c
void f1(int x, int y, int *sum, int *product)
{
    *sum = x + y;
    *product = x * y;
}

// Trường hợp 1: Dùng biến cục bộ trên ngăn xếp
int main()
{
    int sum, product;
    f1(123, 456, &sum, &product);
    printf("sum=%d, product=%d\n", sum, product);
    return 0;
}
```

Mã máy MSVC tối ưu (x86 32-bit) minh họa rõ sự khác biệt giữa **giá trị** và **địa chỉ**:

```nasm
; === Thân hàm f1 (không quan tâm con trỏ trỏ vào Stack, Heap hay .BSS!) ===
_f1 PROC
    mov     ecx, DWORD PTR [esp+8]      ; ecx = y
    mov     eax, DWORD PTR [esp+4]      ; eax = x
    lea     edx, DWORD PTR [eax+ecx]    ; Mẹo kinh điển: dùng LEA để tính x + y!
    imul    eax, ecx                    ; eax = x * y
    mov     ecx, DWORD PTR [esp+16]     ; ecx = con trỏ product
    push    esi                         ; (Lưu ý: sau PUSH, mọi offset theo ESP tăng thêm 4!)
    mov     esi, DWORD PTR [esp+16]     ; esi = con trỏ sum (12 + 4 = 16)
    mov     DWORD PTR [esi], edx        ; *sum = x + y
    mov     DWORD PTR [ecx], eax        ; *product = x * y
    pop     esi
    ret     0
_f1 ENDP

; === Phía main() khi sum, product là biến cục bộ trên stack ===
_main PROC
    sub     esp, 8                      ; Cấp phát 8 byte cho sum ([esp+4]) & product ([esp+0])
    lea     eax, DWORD PTR [esp+0]      ; Lấy ĐỊA CHỈ của product (&product)
    push    eax                         ; Tham số 4: &product
    lea     ecx, DWORD PTR [esp+8]      ; Lấy ĐỊA CHỈ của sum (&sum, đã bù +4 do PUSH vừa rồi)
    push    ecx                         ; Tham số 3: &sum
    push    456                         ; Tham số 2: y
    push    123                         ; Tham số 1: x
    call    _f1
    ; ... nạp giá trị [esp+...] in bằng printf ...
    add     esp, 24
    ret
_main ENDP
```

Nếu chuyển `sum` và `product` thành **biến toàn cục** (nằm trong phân đoạn `.bss`, được hệ điều hành tự xóa về `0` trước khi chạy `main`), thân hàm `_f1` **không thay đổi một byte nào**, còn trong `_main` hai lệnh `lea` lấy địa chỉ stack được thay bằng `push OFFSET _product` và `push OFFSET _sum` (hằng địa chỉ tĩnh trong vùng dữ liệu).

*Mẹo nhận diện Con trỏ (Pointer) khi đọc Assembly*:
- Bất cứ khi nào bạn thấy lệnh **`LEA reg, [rbp-0x10]`** (x86-64) hoặc **`ADD X2, SP, #0x10`** (ARM64) ngay trước một lời gọi hàm, chương trình đang truyền **địa chỉ của một biến cục bộ** (con trỏ `out-parameter`, mảng, hoặc con trỏ `this` của một đối tượng cục bộ) vào hàm con!
- Trong thân hàm được gọi, một thanh ghi tham số bị **giải tham chiếu hai lần** hoặc nằm trong cặp ngoặc vuông để ghi dữ liệu (`mov [rdx], eax` hay `str w0, [x2]`) chắc chắn là một con trỏ (hoặc tham chiếu C++).

### Tham chiếu C++ (`int &`) dưới kính hiển vi mã máy

Lập trình viên C++ thường nghe rằng *tham chiếu (reference)* là khái niệm trừu tượng khác với con trỏ: nó an toàn hơn, bắt buộc khởi tạo ngay, không thể mang giá trị `NULL` (trong mã hợp lệ), và không thể đổi sang trỏ đối tượng khác (*reseat*).

Nhưng khi biên dịch hàm sau bằng C++:

```cpp
void f2(int x, int y, int &sum, int &product)
{
    sum = x + y;
    product = x * y;
}
```

Kết quả disassembly từ MSVC cho thấy **mã máy giống hệt 100% từng byte một so với hàm `f1` dùng con trỏ C `int *` ở trên!**

```nasm
; Tên đã mã hóa (Name Mangling): ?f2@@YAXHHAAH0@Z
;   YAX = __cdecl trả về void
;   HH  = (int, int)
;   AAH = int& (tham chiếu thứ nhất)
;   0   = lặp lại kiểu trước đó (int& thứ hai)
?f2@@YAXHHAAH0@Z PROC
    mov     ecx, DWORD PTR [esp+8]      ; y
    mov     eax, DWORD PTR [esp+4]      ; x
    lea     edx, DWORD PTR [eax+ecx]    ; x + y
    imul    eax, ecx                    ; x * y
    mov     ecx, DWORD PTR [esp+16]     ; &product (tham chiếu thực chất là con trỏ 4/8 byte!)
    push    esi
    mov     esi, DWORD PTR [esp+16]     ; &sum
    mov     DWORD PTR [esi], edx        ; *sum = x + y
    mov     DWORD PTR [ecx], eax        ; *product = x * y
    pop     esi
    ret     0
?f2@@YAXHHAAH0@Z ENDP
```

**Kết luận bất biến cho người dịch ngược**: Ở tầng phần cứng CPU, **không tồn tại khái niệm "tham chiếu"** — tham chiếu C++ chỉ là một lớp vỏ cú pháp kiểm tra tại thời điểm biên dịch bọc ngoài **con trỏ hằng (`T * const`)**. Nếu nhị phân bị tước sạch ký hiệu (stripped binary, mất luôn *mangled name* `AAH`), không ai có thể phân biệt được mã nguồn gốc viết `int *sum` hay `int &sum` chỉ từ mã máy! (Ngược lại, khi nhị phân còn giữ symbol C++, giải mã mangled name bằng `c++filt` hoặc `undname` lập tức phân biệt rành mạch `P` = pointer với `A` = reference ở MSVC, hay `P` với `R` ở Itanium/GCC ABI).

### Thay đổi trực tiếp tham số truyền theo giá trị

Một câu hỏi thường gặp: nếu trong C bạn gán đè lên tham số truyền theo giá trị (`void f(int a, int b) { a = a + 10; ... }`), dữ liệu nào bị sửa? Bản chất là **ô nhớ bản sao của `a` trên ngăn xếp** (hoặc thanh ghi giữ bản sao `a`) bị ghi đè — vì hàm gọi không bao giờ đọc lại giá trị tham số sau khi `call` trở về, sự thay đổi này hoàn toàn cô lập trong phạm vi hàm con, trừ phi tham số đó là con trỏ/tham chiếu và ta ghi xuyên qua địa chỉ nó trỏ tới.

---

## 2.5. Cấp phát động trên Ngăn xếp: `alloca()` & Biến mảng độ dài động (VLA)

Hàm `alloca(size_t n)` (và mảng VLA trong C99 kiểu `char buf[n];`) hoạt động giống `malloc(n)` ở chỗ cấp phát vùng nhớ có kích thước xác định lúc chạy, nhưng khác ở hai điểm cực kỳ quan trọng:
1. Vùng nhớ nằm **ngay trên ngăn xếp (stack)** thay vì Heap $\Rightarrow$ tốc độ cấp phát gần như tức thời (chỉ tốn vài lệnh trừ `SP`!).
2. **Không bao giờ được gọi `free()`**: ngay khi hàm thoát, epilogue (`mov esp, ebp; pop ebp` hoặc `mov sp, x29`) tự động kéo con trỏ ngăn xếp về vị trí cũ, xóa sổ toàn bộ khối nhớ đã cấp phát trong đúng 1 chu kỳ xung nhịp.

Xét ví dụ từ RE4B:

```c
#include <stdio.h>
#include <malloc.h> // hoặc <alloca.h> trên Linux

void f()
{
    char *buf = (char *)alloca(600);
    _snprintf(buf, 600, "hi! %d, %d, %d\n", 1, 2, 3);
    puts(buf);
}
```

### Sự khác biệt kinh ngạc giữa GCC và MSVC khi dịch `alloca()`

**1. Trên GCC (Linux x86 `-O3`)**: Với kích thước hằng số biết trước (600 byte), GCC thậm chí **không gọi hàm ngoài nào** mà cấp phát thẳng bằng `sub esp`, đồng thời căn chỉnh địa chỉ đệm về bội số 16 byte:

```nasm
f:
    push    ebp
    mov     ebp, esp
    push    ebx
    sub     esp, 660                ; Cấp phát trực tiếp ngay trong khung stack
    lea     ebx, [esp+39]
    and     ebx, -16                ; Căn chỉnh con trỏ buf (EBX) chia hết cho 16 byte!
    mov     DWORD PTR [esp], ebx    ; Tham số 1: buf
    mov     DWORD PTR [esp+4], 600  ; Tham số 2: maxlen
    mov     DWORD PTR [esp+8], OFFSET FLAT:.LC0
    mov     DWORD PTR [esp+12], 1
    mov     DWORD PTR [esp+16], 2
    mov     DWORD PTR [esp+20], 3
    call    _snprintf
    mov     DWORD PTR [esp], ebx
    call    puts
    mov     ebx, DWORD PTR [ebp-4]
    leave                           ; Khôi phục ESP = EBP => tự giải phóng 660 byte!
    ret
```

Nếu kích thước `n` chỉ biết lúc chạy (`alloca(n)`), GCC x86-64 sẽ làm tròn `n` lên bội số 16 (`add rax, 15; and rax, -16`), rồi thực thi **`sub rsp, rax`** và lấy `mov rbx, rsp` làm con trỏ vùng đệm. Lưu ý: mọi hàm có `alloca()` động hoặc VLA **bắt buộc phải duy trì Frame Pointer (`EBP`/`RBP`/`X29`)** — vì `ESP`/`RSP` bị dịch một lượng không biết trước lúc biên dịch, nên chỉ còn `RBP` mới đủ khả năng định vị biến cục bộ và khôi phục stack lúc thoát hàm!

**2. Trên MSVC (Windows x86 & x64)**: MSVC coi `alloca()` là một **compiler intrinsic** và phát ra lời gọi tới hàm trợ giúp đặc biệt **`__alloca_probe_16`** (trên x86) hoặc **`__chkstk`** (trên x64) với quy ước gọi nội bộ dị biệt — kích thước `n` được truyền qua thanh ghi **`EAX`/`RAX`** thay vì đẩy lên stack!

```nasm
; MSVC x86
mov     eax, 600                    ; Kích thước truyền qua EAX (quy ước nội bộ!)
call    __alloca_probe_16           ; Dịch ESP xuống VÀ chạm qua từng trang Guard Page!
mov     esi, esp                    ; ESI trỏ tới vùng đệm 600 byte mới cấp phát

; MSVC x64 (khi hàm có biến cục bộ > 4096 byte hoặc gọi alloca)
mov     eax, 8192                   ; 2 trang bộ nhớ (8 KiB)
call    __chkstk                    ; Dò từng trang 4 KiB
sub     rsp, rax                    ; Chính thức hạ RSP xuống sau khi đã probe an toàn
```

---

:::concept Giải nghĩa Kỹ thuật: Tại sao Windows cần `__chkstk` / `__alloca_probe` & Lỗ hổng Stack Clash?
Tại sao MSVC không đơn giản viết một lệnh `sub rsp, 65536` như ta tưởng, mà lại phải gọi hàm `__chkstk` có vòng lặp chạm từng bước 4096 byte?

**Cơ chế Mở rộng Ngăn xếp theo Nhu cầu bằng Guard Page trên Windows**:
Khi một luồng (thread) Windows khởi tạo với giới hạn stack dự phòng (*reserved*) là 1 MiB, hệ điều hành **không cấp phát ngay 1 MiB RAM vật lý** — nó chỉ cam kết (*commit*) vài trang đầu (4 KiB mỗi trang) và đặt một trang đặc biệt gọi là **Guard Page (`PAGE_GUARD`)** ngay bên dưới trang đang dùng cuối cùng.
- Khi chương trình truy cập vào Guard Page, CPU bắn ra ngoại lệ mềm `STATUS_GUARD_PAGE_VIOLATION` $\rightarrow$ nhân Windows tóm lấy, tự động cấp thêm RAM thật cho trang đó, và **dời Guard Page xuống sâu thêm 4 KiB nữa** một cách trong suốt.
- **Điều gì xảy ra nếu hàm nhảy cóc qua Guard Page?** Giả sử bạn làm thẳng `sub rsp, 16384` (nhảy qua 4 trang) rồi ghi vào `[rsp]`! Bạn đã **nhảy vọt qua mặt Guard Page** và đâm thẳng vào vùng bộ nhớ chưa cam kết (*uncommitted*) bên dưới $\rightarrow$ nhân Windows không thấy Guard Page nào bị chạm nên lập tức bắn lỗi chết cứng **`STATUS_ACCESS_VIOLATION` (crash tức thì)** dù stack vẫn còn dư hàng trăm KiB!

Do đó, bất cứ khi nào tổng biến cục bộ một hàm Windows vượt quá **1 trang (4 KiB)** hoặc hàm dùng `alloca()`, MSVC luôn chèn lời gọi **`__chkstk`**. Hàm này chạy một vòng lặp cực ngắn, giảm con trỏ từng bước `0x1000` (4096 byte) và thực hiện một lệnh đọc/ghi giả `test [rcx], rcx` hoặc `or dword ptr [rcx], 0` để **đánh thức từng Guard Page tuần tự từ trên xuống dưới**.

**Mở rộng sang Linux — Lỗ hổng Stack Clash (CVE-2017-1000364)**:
Trên Linux trước năm 2017, GCC không chạm từng trang khi `sub rsp, N` lớn — tin tặc có thể lợi dụng một lời gọi `alloca(N)` hay mảng cục bộ khổng lồ nhảy vọt qua Guard Page của Linux để **đâm thẳng khung ngăn xếp chồng lấn vào vùng Heap hoặc thư viện dùng chung nằm ngay bên dưới**, dẫn tới leo thang đặc quyền! Để chặn đứng lỗ hổng này, GCC 8+ và Clang bổ sung cờ **`-fstack-clash-protection`** (nay bật mặc định trên hầu hết bản phân phối Linux hiện đại), tự động sinh vòng lặp chạm từng trang 4 KiB tương tự `__chkstk` của Windows. Khi dịch ngược nhị phân Linux mới, thấy vòng lặp `sub rsp, 4096; or qword ptr [rsp+4088], 0` chính là dấu vết của cơ chế bảo vệ này!
:::

---

## 2.6. Trả về `struct` Lớn qua Con trỏ Ẩn (*Hidden Pointer / `sret`*)

Điều gì xảy ra khi một hàm C/C++ trả về theo giá trị cả một cấu trúc (`struct`) không thể nhét vừa thanh ghi trả về `EAX`/`RAX`?

```c
struct s {
    int a;
    int b;
    int c;          // Tổng kích thước: 12 byte (hoặc mở rộng 32 byte cho x64)
};

struct s get_some_values(int a)
{
    struct s rt;
    rt.a = a + 1;
    rt.b = a + 2;
    rt.c = a + 3;
    return rt;
}
```

### Quy tắc phân loại theo kích thước trên từng ABI

Không phải mọi `struct` đều dùng con trỏ ẩn! Các ABI hiện đại phân loại rành mạch theo kích thước:

1. **x86 32-bit (MSVC / GCC)**:
   - `sizeof(struct)` bằng 1, 2, 4 byte $\rightarrow$ trả trong `EAX`; bằng 8 byte $\rightarrow$ trả trong cặp `EDX:EAX` (MSVC).
   - Mọi `struct` khác (như 12 byte ở ví dụ trên) $\rightarrow$ **dùng con trỏ ẩn (*hidden pointer*)** do caller cấp phát sẵn trên stack của mình và truyền ngầm làm **tham số đầu tiên**!
2. **Windows x64 ABI**:
   - Chỉ các `struct` có kích thước **đúng bằng lũy thừa của 2 từ 1 đến 8 byte** (1, 2, 4 hoặc 8 byte) mới được trả trong `RAX`.
   - Mọi `struct` có kích thước lẻ (3, 5, 6, 7 byte) hoặc **> 8 byte** (kể cả 12 hay 16 byte!) đều **bắt buộc trả qua con trỏ ẩn truyền trong `RCX`** (đẩy tham số tường minh 1 sang `RDX`, tham số 2 sang `R8`, ...). Đặc biệt, hàm **cũng phải sao chép lại chính con trỏ ẩn đó vào `RAX`** trước khi `RET`!
3. **System V AMD64 ABI (Linux / macOS)**:
   - Tinh vi hơn nhiều: `struct` kích thước **$\le 16$ byte** được phân loại theo từng khối 8-byte (*eightbyte*) và trả trực tiếp qua cặp thanh ghi **`RAX:RDX`** (hoặc `XMM0:XMM1` nếu là số thực, hoặc hỗn hợp `RAX` + `XMM0`) — hoàn toàn không đụng bộ nhớ!
   - Chỉ khi **`sizeof(struct) > 16` byte** (hoặc chứa kiểu không tầm thường trong C++), caller mới cấp phát vùng nhận trên stack và truyền địa chỉ ẩn qua **`RDI`** (làm tham số tường minh 1 lùi sang `RSI`), đồng thời callee trả lại chính địa chỉ đó trong `RAX`.
4. **ARM64 (AAPCS64)**:
   - `struct` $\le 16$ byte $\rightarrow$ trả trực tiếp trong cặp **`X0:X1`** (hoặc tới 4 thanh ghi `V0`–`V3` nếu là HFA chứa toàn `float`/`double`).
   - `struct` $> 16$ byte $\rightarrow$ caller truyền địa chỉ vùng nhận trong thanh ghi chuyên biệt **`X8`**! Điểm ưu việt tuyệt đối của ARM64 là **`X0`–`X7` hoàn toàn không bị dịch chuyển vị trí tham số**.

### Giải phẫu mã máy thực tế của `get_some_values`

Dưới đây là mã máy MSVC x86 (`/Ox`) cho ví dụ `struct s` 12 byte trong RE4B:

```nasm
; Trình biên dịch ngầm biến chữ ký:
;   struct s get_some_values(int a)
; thành:
;   struct s* get_some_values(struct s* $T3853, int a)

$T3853 = 8                              ; Tham số ẩn đầu tiên: con trỏ struct do caller cấp phát!
_a$    = 12                             ; Tham số tường minh 'a' bị đẩy lùi xuống vị trí thứ 2!

get_some_values PROC
    mov     ecx, DWORD PTR _a$[esp-4]       ; ecx = a
    mov     eax, DWORD PTR $T3853[esp-4]    ; eax = con trỏ ẩn tới vùng nhớ struct của caller
    lea     edx, DWORD PTR [ecx+1]          ; edx = a + 1
    mov     DWORD PTR [eax], edx            ; rt->a = a + 1
    lea     edx, DWORD PTR [ecx+2]          ; edx = a + 2
    add     ecx, 3                          ; ecx = a + 3
    mov     DWORD PTR [eax+4], edx          ; rt->b = a + 2
    mov     DWORD PTR [eax+8], ecx          ; rt->c = a + 3
    ret     0                               ; Chú ý: EAX vẫn giữ nguyên địa chỉ con trỏ ẩn!
get_some_values ENDP
```

Và nếu ta biên dịch cùng một struct 24 byte (`struct Big { long a, b, c; };`) trên **ARM64 (`clang -O2`)**:

```asm
; struct Big get_big(long a) — tham số 'a' vẫn ở X0, con trỏ ẩn nằm ở X8!
get_big:
    add     x9, x0, #1          ; a + 1
    add     x10, x0, #2         ; a + 2
    add     x11, x0, #3         ; a + 3
    stp     x9, x10, [x8]       ; Ghi đồng thời ret->a và ret->b vào [X8] và [X8+8]!
    str     x11, [x8, #16]      ; Ghi ret->c vào [X8+16]
    ret
```

*Nhận xét thực chiến*: Nhờ kỹ thuật truyền con trỏ ẩn kết hợp tối ưu **NRVO (*Named Return Value Optimization*)**, hàm `get_some_values` ghi trực tiếp vào vùng nhớ của caller mà **không tốn một thao tác sao chép thừa nào**! Khi dịch ngược, bất cứ khi nào bạn thấy một hàm nhận thêm một con trỏ không rõ nguồn gốc ở `RCX`/`RDI`/`X8`, chỉ ghi vào các offset `+0, +4, +8...` rồi trả lại nguyên con trỏ đó trong `RAX` — 99% đó là hàm trả về một `struct` hoặc đối tượng C++ theo giá trị!

---

## 2.7. Tối ưu hóa Gọi Đuôi (*Tail-Call Optimization — TCO*) & Cạm bẫy Dịch ngược

Một trong những phép tối ưu hóa của trình biên dịch `-O2`/`-O3` dễ gây hoang mang nhất cho người đọc hợp ngữ là **Tối ưu hóa Gọi Đuôi (*Tail-Call Optimization* hay *Sibling Call Optimization*)**.

### Nguyên lý hoạt động: Biến `CALL` + `RET` thành `JMP`

Xét hai hàm đơn giản sau:

```c
int helper(int x, int y);

int wrapper(int a, int b)
{
    return helper(a + 1, b * 2);    // Lời gọi hàm là thao tác CUỐI CÙNG!
}
```

Khi tắt tối ưu (`-O0`), `wrapper` phải thiết lập khung ngăn xếp, gọi `CALL helper`, nhận kết quả trong `EAX`, dọn khung ngăn xếp rồi `RET` — tốn 2 lần thao tác khung và 2 lần nhảy qua lại.

Nhưng trình biên dịch tối ưu nhận ra rằng: sau khi `helper` chạy xong, `wrapper` **không làm thêm bất cứ việc gì nữa** ngoài việc trả nguyên kết quả `EAX` về cho người gọi `wrapper`. Vậy tại sao phải đẩy thêm một địa chỉ trả về mới lên stack chỉ để quay lại `wrapper` rồi lập tức `RET` tiếp? Thay vào đó, trình biên dịch dọn sạch khung ngăn xếp của `wrapper` trước, rồi thực hiện một lệnh **nhảy không điều kiện (`JMP` trên x86-64 / `B` trên ARM64)** thẳng vào đầu hàm `helper`!

```nasm
; === GCC/Clang x86-64 (-O2) — Tail-Call Optimization ===
wrapper:
    add     edi, 1              ; a + 1 (chuẩn bị tham số 1 cho helper)
    add     esi, esi            ; b * 2 (chuẩn bị tham số 2 cho helper)
    jmp     helper              ; KHÔNG dùng CALL! Khi helper thực thi RET, nó nhảy thẳng về caller của wrapper!
```

```asm
; === ARM64 (-O2) — Tail-Call Optimization ===
wrapper:
    add     w0, w0, #1
    lsl     w1, w1, #1
    b       helper              ; Dùng B (Branch) thay vì BL (Branch with Link) — giữ nguyên X30 (LR)!
```

Cơ chế kỳ diệu đằng sau lệnh `JMP helper` (hay `B helper`):
- Trên x86-64, đỉnh ngăn xếp `[RSP]` vẫn còn nguyên **địa chỉ trả về của hàm đã gọi `wrapper`**. Khi `helper` thực thi xong lệnh `RET` của riêng nó, nó sẽ quay thẳng về người gọi `wrapper` mà bỏ qua `wrapper` hoàn toàn!
- Trên ARM64, vì `B` không ghi đè `X30` (`LR`), thanh ghi `X30` vẫn giữ địa chỉ trở về người gọi `wrapper`, nên `wrapper` trở thành một **hàm lá đúng nghĩa** (không cần `STP`/`LDP` lưu `X29, X30`!).

### Chuyển Đệ quy Đuôi thành Vòng lặp $O(1)$ Stack

Với đệ quy đuôi (*tail recursion* — ví dụ tính giai thừa có biến tích lũy hoặc tìm kiếm trên cây nhị phân), TCO còn tiến xa hơn một bước: thay vì nhảy sang hàm khác, nó **biến lời gọi đệ quy thành cú nhảy ngược về đầu chính hàm đó**, biến đệ quy thành một **vòng lặp thuần túy** tiêu tốn bộ nhớ ngăn xếp $O(1)$ thay vì $O(n)$ (triệt tiêu hoàn toàn nguy cơ tràn ngăn xếp *Stack Overflow*!).

```c
// Đệ quy đuôi tính giai thừa
unsigned long fact_tail(unsigned long n, unsigned long acc)
{
    if (n <= 1) return acc;
    return fact_tail(n - 1, n * acc);
}
```

```nasm
; === GCC x86-64 (-O2): Đệ quy hoàn toàn biến mất thành vòng lặp! ===
fact_tail:
    mov     rax, rsi            ; rax = acc
    cmp     rdi, 1              ; if (n <= 1)
    jbe     .L_done             ;   return acc
.L_loop:
    imul    rax, rdi            ; acc *= n
    sub     rdi, 1              ; n -= 1
    cmp     rdi, 1
    jne     .L_loop             ; Lặp lại mà KHÔNG HỀ có lệnh CALL nào!
.L_done:
    ret
```

---

:::concept Giải nghĩa Kỹ thuật: 3 Bẫy Dịch ngược do Tail-Call Optimization gây ra
Khi phân tích nhị phân biên dịch `-O2`/`-O3`, Tail-Call Optimization thường tạo ra ba ảo giác nguy hiểm:

1. **Lệnh `JMP` thoát hàm bị nhầm thành rẽ nhánh nội bộ**: Trong đồ thị luồng điều khiển (CFG) của một hàm, bạn đột nhiên thấy khối cơ bản kết thúc bằng `pop rbx; pop rbp; jmp sub_4051A0` mà không hề có lệnh `RET`. Đừng nhầm `sub_4051A0` là một nhánh `goto` trong cùng hàm — hãy để ý chuỗi `pop` khôi phục thanh ghi callee-saved (epilogue) ngay trước `jmp`: đó là dấu hiệu nhận diện **tail-call** chính xác 100%!
2. **Hàm trung gian "biến mất" khỏi Call Stack khi gỡ lỗi động**: Khi gắn debugger (x64dbg, GDB, WinDbg) và đặt breakpoint bên trong `helper()`, cửa sổ *Call Stack (Backtrace)* sẽ hiển thị `main() -> helper()`, hoàn toàn **không có bóng dáng `wrapper()`** vì khung stack của `wrapper()` đã bị thu hồi trước lệnh `jmp`. Điều này khiến người mới phân tích động tưởng nhầm `main()` gọi thẳng `helper()`.
3. **Điều kiện chặn TCO**: Trình biên dịch **không thể** áp dụng TCO nếu: (a) hàm gọi vẫn cần chạy destructor C++ của biến cục bộ sau lời gọi (RAII phá vỡ tail position!); (b) hàm truyền **địa chỉ một biến cục bộ trên stack của mình** vào hàm con (vì khung stack sắp bị hủy trước khi `jmp`!); (c) trên x86 `cdecl`, hàm đích nhận nhiều tham số hơn khung hiện tại hoặc sai quy ước dọn stack. Biết điều kiện chặn này giúp bạn hiểu tại sao một số nhánh trong cùng một hàm dùng `JMP` (tail-call) còn nhánh khác lại dùng `CALL` + `RET`.
:::

---

:::modern2026 Hiệu lực của Stack & Calling Conventions năm 2026: Bất biến về ABI, Chặt chẽ hơn về Bảo mật Phần cứng | status=valid
Toàn bộ kiến thức về bố cục ngăn xếp, `cdecl`/`stdcall`/`fastcall`/`thiscall` (trên phần mềm di sản 32-bit), **Windows x64 ABI**, **System V AMD64 ABI**, **AAPCS64**, con trỏ/tham chiếu, `alloca()`, con trỏ ẩn `sret` và tối ưu Tail-Call trình bày trong chương này **vẫn giữ nguyên giá trị nền tảng 100% trong năm 2026**. Quy ước gọi hàm ở tầng hệ điều hành (OS ABI) là giao ước bất biến để mọi tệp thực thi cũ và mới liên kết mượt mà với `kernel32.dll`, `libc.so` hay `libSystem.dylib`.

Tuy nhiên, người dịch ngược năm 2026 cần cập nhật thêm **bốn lớp mở rộng thực tế** xoay quanh nền tảng bất biến này:

1. **Các ABI chuyên biệt & ngôn ngữ hiện đại (Rust / Swift / `vectorcall`)**:
   - Trên Windows x64, các ứng dụng game/đồ họa hiệu năng cao sử dụng thêm **`__vectorcall`** (MSVC) cho phép truyền tới **6 thanh ghi `XMM`/`YMM`** và trả về tập hợp vector đồng nhất (HVA) tương tự ARM64.
   - **Rust (`extern "Rust"`)** cố tình **không ổn định hóa ABI nội bộ** giữa các phiên bản `rustc` — trình biên dịch có thể tự do sắp xếp lại trường struct, đổi thứ tự tham số hoặc dùng thanh ghi linh hoạt cho hàm nội bộ; chỉ các hàm đánh dấu `extern "C"` mới tuân thủ chặt Win64/SysV/AAPCS64. Tương tự, **Swift** dùng thanh ghi chuyên biệt cho con trỏ `self` (`X20` trên ARM64, `R13` trên x86-64) và thanh ghi lỗi `swifterror` (`X21` / `R12`).
2. **Bảo vệ Ngăn xếp bằng Phần cứng — Intel/AMD CET Shadow Stack & ARM64 PAC**:
   - Cuộc chiến chống lỗ hổng tràn bộ đệm ghi đè địa chỉ trả về (ROP) nay đã đi thẳng vào silicon: **Intel CET / AMD Shadow Stack** duy trì một ngăn xếp song song chỉ-phần-cứng-được-ghi lưu bản sao địa chỉ trả về; khi `RET` bật địa chỉ không khớp với Shadow Stack, CPU lập tức bắn ngoại lệ `#CP`.
   - Trên **ARM64 (Apple Silicon, Snapdragon X, Linux ARMv8.3+)**, ngay dòng đầu và cuối các hàm không phải hàm lá, bạn sẽ thấy cặp lệnh **`PACIASP`** (ký mật mã địa chỉ `LR` bằng con trỏ `SP` làm salt) và **`AUTIASP`** / **`RETAA`** (xác thực chữ ký trước khi trả về). Đừng bối rối khi thấy chúng trong Ghidra/IDA — chúng chỉ là lớp giáp bọc quanh cặp `STP`/`LDP` kinh điển!
3. **Khởi tạo tự động biến cục bộ chống Stack Noise (`-ftrivial-auto-var-init=zero`)**:
   - Nhằm triệt tiêu hoàn toàn lớp lỗ hổng đọc biến cục bộ chưa khởi tạo (*stack noise* ở Mục 2.1), từ 2023–2026 các nhân hệ điều hành lớn (Windows Kernel, Android/Linux Kernel, iOS/macOS XNU) và nhiều dự án C/C++ trọng yếu đã bật cờ tự động xóa trắng biến ngăn xếp lúc vào hàm. Trong disassembly hiện đại, bạn sẽ thấy thêm các khối `xorps xmm0, xmm0; movaps [rsp+...], xmm0` ngay sau prologue dù mã nguồn C không viết `memset`.
4. **Hàm nội bộ bị biến đổi bởi LTO / IPO (*Interprocedural Optimization*)**:
   - Với biên dịch toàn chương trình (*LTO — Link-Time Optimization*), trình biên dịch có quyền **phá bỏ hoàn toàn ABI chuẩn đối với các hàm `static` / nội bộ** không export ra ngoài — truyền tham số bằng bất kỳ thanh ghi rảnh nào (`R10`, `R11`, `X9`...), cắt bỏ tham số thừa hoặc gộp khung hàm. Vì vậy, hãy áp dụng quy tắc ABI chuẩn tuyệt đối cho ranh giới API/thư viện động, và luôn giữ đầu óc linh hoạt khi phân tích hàm nội bộ tối ưu `-O3 -flto`!
:::

---

## Tổng kết Chương 2

Chương 2 đã hoàn thiện bức tranh về cơ chế trao đổi dữ liệu giữa các hàm trong mã máy:
- **Ngăn xếp** mọc từ địa chỉ cao xuống thấp; `[EBP+offset]` là tham số, `[EBP-offset]` là biến cục bộ; các ô nhớ cũ không tự xóa nên sinh ra hiện tượng **stack noise**.
- **x86 32-bit** phân hóa theo `cdecl` (caller dọn — bắt buộc cho variadic), `stdcall` (`RET N` — đọc thẳng số tham số), `fastcall` (`ECX/EDX`) và `thiscall` (`ECX` giữ `this`).
- **64-bit** quy về ba chuẩn trụ cột: **Windows x64** (`RCX, RDX, R8, R9` + 32B Shadow Space), **System V AMD64** (`RDI, RSI, RDX, RCX, R8, R9` + 128B Red Zone + `AL` variadic), và **AAPCS64** (`X0–X7`, `X8` cho struct lớn, `V0–V7`).
- **Tham chiếu C++** ở tầng mã máy **đồng nhất 100% với con trỏ**; **`alloca()`** dời `SP` động và đòi hỏi dò trang bảo vệ (`__chkstk` / `-fstack-clash-protection`); **trả về `struct` lớn** hoạt động qua **con trỏ ẩn (`sret`)**; và **Tail-Call Optimization** biến `CALL+RET` thành **`JMP`/`B`** tái sử dụng khung ngăn xếp.

Ở **Chương 3**, ta sẽ giải mã toàn bộ cấu trúc điều hướng luồng thực thi: **`if/else`, toán tử ba ngôi không rẽ nhánh (`CMOV`/`CSEL`), vòng lặp `for/while/do-while`, cấu trúc `switch/case` (chuỗi `if-else` vs tìm kiếm nhị phân vs bảng nhảy Jump Table) và thuật toán phép chia hằng số bằng "số ma thuật" (*magic numbers*)**.
