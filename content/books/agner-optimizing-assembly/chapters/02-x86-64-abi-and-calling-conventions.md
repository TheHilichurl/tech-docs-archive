# Chương 2: Chuẩn ABI & Quy ước Gọi hàm x86-64 (Windows x64 vs System V AMD64)

Khi ghép một hàm viết bằng hợp ngữ với chương trình C/C++ (hoặc gọi ngược một hàm thư viện C như `sin`, `malloc`, `printf` từ hợp ngữ), thứ duy nhất bảo đảm hai thế giới không tự phá hủy lẫn nhau là **ABI — Application Binary Interface (Giao diện Nhị phân Ứng dụng)**. Chương này trình bày chuyên sâu toàn bộ nội dung Chương 4 và Chương 8 của Agner Fog: từ bảng đối chiếu từng thanh ghi giữa hai chuẩn ABI 64-bit thống trị thế giới (**Windows x64** và **System V AMD64**), quy tắc căn chỉnh ngăn xếp 16-byte, cách truyền `struct` và trả giá trị, đến kỹ thuật viết hàm hợp ngữ đa nền tảng bằng macro NASM/YASM, trang trí tên (name mangling), định dạng tệp đối tượng và liên kết động.

---

## 2.1. Phân tầng Lưu trữ Dữ liệu & Tổng quan Chuẩn ABI

Một chuẩn ABI quy định bốn hợp đồng bất di bất dịch ở tầng mã máy:
1. **Cách truyền tham số** (thanh ghi nào nhận tham số nào, thứ tự đẩy phần dư lên stack, cách xử lý `struct` và vector).
2. **Cách trả kết quả** (thanh ghi trả về cho số nguyên, số thực, vector và cấu trúc lớn).
3. **Phân quyền bảo toàn thanh ghi** (thanh ghi nào hàm được gọi tự do phá hủy — *volatile / caller-saved*, thanh ghi nào bắt buộc phải lưu và khôi phục nguyên trạng — *non-volatile / callee-saved*).
4. **Quy tắc ngăn xếp, ngoại lệ và biểu tượng** (căn chỉnh stack, shadow space, red zone, bảng unwind ngoại lệ, trang trí tên và định dạng tệp đối tượng).

### Tại sao Biến cục bộ trên Stack nhanh nhất?

Trước khi đi vào chi tiết quy ước gọi hàm, Agner Fog nhấn mạnh phân cấp hiệu năng của ba vùng lưu trữ dữ liệu trong C/C++ và Assembly (Chương 4.2):

- **Ngăn xếp (Stack — Biến cục bộ)**: Lựa chọn nhanh nhất vì hai lý do vi kiến trúc:
  1. *Tính cục bộ bộ nhớ đệm (Cache Locality)*: Vùng nhớ stack được cấp phát rồi thu hồi liên tục sau mỗi lần gọi hàm nên hầu như **luôn nằm nóng sẵn trong L1 Data Cache**.
  2. *Độ gọn của mã lệnh*: Biến cục bộ gần đỉnh stack thường truy cập được bằng độ lệch **8-bit có dấu (`[rsp + disp8]`)** thay vì độ lệch 32-bit, giúp thu gọn kích thước mã lệnh trong I-cache và µop cache.
- **Phân đoạn Dữ liệu (Data Segment — Biến toàn cục / `static`)**: Truy cập bằng địa chỉ tuyệt đối 32-bit ở chế độ 32-bit và **`RIP-relative` 32-bit** ở chế độ 64-bit. Phù hợp với bảng tra hằng số chỉ đọc (`.rodata`), nhưng tránh dùng cho dữ liệu có thể ghi trong môi trường đa luồng.
- **Vùng nhớ Động (Heap — `malloc` / `new`)**: Tốn chi phí cấp phát/thu hồi, dễ phân mảnh và gây cache miss — cần tuyệt đối tránh bên trong vòng lặp nóng (hot path).

---

## 2.2. Đối chiếu Toàn diện: Windows x64 ABI vs System V AMD64 ABI

Khác với thời kỳ 32-bit hỗn loạn với hàng loạt quy ước gọi hàm riêng lẻ (`__cdecl`, `__stdcall`, `__fastcall` của Microsoft/GNU vs Borland, `_pascal`, `__thiscall`), kỷ nguyên 64-bit đã quy tụ về đúng **hai chuẩn ABI chính**: **Microsoft Windows x64 ABI** và **System V AMD64 ABI** (dùng chung cho Linux, FreeBSD/OpenBSD/NetBSD và macOS Intel). Đáng tiếc là hai chuẩn này lại khác nhau sâu sắc ở hầu hết các quy tắc cốt lõi.

> **Tóm lược lịch sử Quy ước Gọi hàm 32-bit (Bảng 4.2 của Agner Fog)**:
> - **`__cdecl`** (mặc định trên Linux 32-bit và thư viện tĩnh `.lib` Windows 32-bit): Đẩy tham số từ phải sang trái (tham số 1 ở địa chỉ thấp nhất `[esp+4]`), **caller** dọn stack (`add esp, N`). Hỗ trợ hàm biến số tham số (`printf`).
> - **`__stdcall`** (mặc định cho Win32 API & DLL 32-bit): Thứ tự tham số như `__cdecl`, nhưng **callee** dọn stack bằng `ret N`.
> - **`__fastcall` (Microsoft/GNU)**: 2 tham số nguyên đầu vào `ECX`, `EDX`, phần dư giống `__stdcall` *(Borland dùng `EAX, EDX, ECX`)*.
> - **`__thiscall` (MSVC)**: Con trỏ `this` nằm trong `ECX`, phần dư giống `__stdcall`.

### Bảng Đối chiếu Từng Thanh ghi giữa Windows x64 và System V AMD64

| Thanh ghi | Windows x64 ABI | System V AMD64 ABI (Linux / BSD / macOS) | Ghi chú kỹ thuật |
| :--- | :--- | :--- | :--- |
| **`RAX`** | Volatile — **Trả về (nguyên/con trỏ)** | Volatile — **Trả về #1 (nguyên/con trỏ)** | Trong SysV, `AL` còn truyền số lượng thanh ghi XMM cho hàm variadic (`printf`) |
| **`RBX`** | **Non-volatile (Callee-saved)** | **Non-volatile (Callee-saved)** | Bắt buộc lưu/khôi phục trên cả hai hệ |
| **`RCX`** | Volatile — **Tham số nguyên #1** (hoặc `this`) | Volatile — **Tham số nguyên #4** | Win64 bỏ trống `RCX` nếu tham số #1 là `float`/`double` |
| **`RDX`** | Volatile — **Tham số nguyên #2** | Volatile — **Tham số nguyên #3** & **Trả về #2** | SysV trả về số nguyên 128-bit hoặc struct 16B qua `RDX:RAX` |
| **`RSI`** | **Non-volatile (Callee-saved)** | Volatile — **Tham số nguyên #2** | **Khác biệt bẫy chết người #1**: Win64 phải lưu `RSI`! |
| **`RDI`** | **Non-volatile (Callee-saved)** | Volatile — **Tham số nguyên #1** (hoặc `this`) | **Khác biệt bẫy chết người #2**: Win64 phải lưu `RDI`! |
| **`RBP`** | **Non-volatile (Callee-saved)** | **Non-volatile (Callee-saved)** | Frame Pointer tùy chọn; có thể dùng làm GPR nếu có bảng unwind |
| **`RSP`** | **Stack Pointer** (Callee-saved) | **Stack Pointer** (Callee-saved) | Phải chia hết cho 16 trước mọi lệnh `CALL` |
| **`R8`** | Volatile — **Tham số nguyên #3** | Volatile — **Tham số nguyên #5** | Dùng tự do trên cả hai hệ |
| **`R9`** | Volatile — **Tham số nguyên #4** | Volatile — **Tham số nguyên #6** | Dùng tự do trên cả hai hệ |
| **`R10`–`R11`** | Volatile (Scratch) | Volatile (Scratch) | Tự do sử dụng; SysV dùng `R10` làm static chain, `R11` bị `syscall` ghi đè |
| **`R12`–`R15`** | **Non-volatile (Callee-saved)** | **Non-volatile (Callee-saved)** | Bắt buộc lưu/khôi phục trên cả hai hệ |
| **`XMM0`** | Volatile — **Tham số thực #1 & Trả về thực** | Volatile — **Tham số thực #1 & Trả về thực #1** | Trả về `float`, `double`, `__m128` |
| **`XMM1`** | Volatile — **Tham số thực #2** | Volatile — **Tham số thực #2 & Trả về thực #2** | SysV trả về cặp 2 `double` trong `XMM0:XMM1` |
| **`XMM2`–`XMM3`** | Volatile — **Tham số thực #3, #4** | Volatile — **Tham số thực #3, #4** | Tự do sử dụng trên cả hai hệ |
| **`XMM4`–`XMM5`** | Volatile (Scratch) | Volatile — **Tham số thực #5, #6** | Tự do sử dụng trên cả hai hệ |
| **`XMM6`–`XMM7`** | **Non-volatile (Callee-saved — 128 bit thấp!)** | Volatile — **Tham số thực #7, #8** | **Khác biệt bẫy chết người #3**: Win64 phải lưu 128-bit `XMM6–XMM15`! |
| **`XMM8`–`XMM15`** | **Non-volatile (Callee-saved — 128 bit thấp!)** | **Volatile (Caller-saved)** | Trên SysV, **TOÀN BỘ** `XMM0–XMM15` đều là volatile! |
| **`YMM0–15` / `ZMM0–31`** | `YMM0–5`, **nửa cao `YMM6H–15H`** và **`ZMM16–31`** đều **Volatile** | **TOÀN BỘ Volatile** (`YMM0–7`/`ZMM0–7` truyền tham số) | Win64 chỉ bảo toàn 128 bit thấp của `XMM6–15`, KHÔNG bảo toàn bit 128–511! |
| **Opmask `k0–k7`** | Volatile | Volatile | Dùng tự do trong AVX-512 |
| **`ST(0)`–`ST(7)`** | Volatile (x87 cấm trong Windows x64 driver) | Volatile — `ST(0)`/`ST(1)` trả về `long double` | Phải dọn rỗng ngăn xếp x87 trước `CALL`/`RET` (trừ giá trị trả về) |

### Bảng Đối chiếu Các Quy tắc Ngăn xếp & Cơ chế Đặc thù

| Tiêu chí | Windows x64 ABI | System V AMD64 ABI |
| :--- | :--- | :--- |
| **Số tham số tối đa trong thanh ghi** | **4 tham số tổng cộng** (dùng chung khe vị trí giữa nguyên và thực) | **14 tham số** (6 nguyên + 8 thực **độc lập nhau**) |
| **Shadow Space (Home Space)** | **Bắt buộc 32 byte** ngay trên đỉnh stack trước MỌI `CALL` (kể cả hàm 0 tham số) | **Không có (0 byte)** |
| **Red Zone (vùng đỏ dưới `RSP`)** | **Không có** (ngắt/exception sẽ ghi đè ngay vùng `[RSP - N]`) | **128 byte** (`[RSP-128 .. RSP-1]`) an toàn cho **hàm lá** (user-space) |
| **Căn chỉnh Stack trước `CALL`** | **Bội số 16 byte** (`RSP % 16 == 0` trước `CALL`, `== 8` ở đầu hàm) | **Bội số 16 byte** (`RSP % 16 == 0` trước `CALL`, `== 8` ở đầu hàm) |
| **Bên dọn tham số trên Stack** | **Caller** (bao gồm cả 32-byte Shadow Space) | **Caller** |
| **Hàm thành viên C++ (`this`)** | Tham số #1 trong **`RCX`** | Tham số #1 trong **`RDI`** |
| **Chuẩn Name Mangling C++** | Microsoft Visual C++ (`?Func@@...`) | Itanium C++ ABI (`_Z...`, thêm `_` trên macOS) |

### Những chi tiết cực dễ mắc lỗi trong hai chuẩn ABI

1. **Quy tắc "Khe vị trí dùng chung" (Positional Slot Rule) trên Windows x64**:
   - Xét hàm `void foo(double a, int b, double c, int d)`:
     - Trên **Windows x64**: Tham số 1 (`double a`) vào `XMM0` (⇒ **`RCX` bị bỏ trống**); tham số 2 (`int b`) vào **`RDX`** (⇒ `XMM1` bỏ trống); tham số 3 (`double c`) vào **`XMM2`** (⇒ `R8` bỏ trống); tham số 4 (`int d`) vào **`R9`** (⇒ `XMM3` bỏ trống). Nếu là hàm variadic (`printf`), tham số dấu phẩy động còn phải được **sao chép song song** vào cả thanh ghi nguyên tương ứng (`RDX`/`R8`/`R9`)!
     - Trên **System V AMD64**: Nhóm nguyên và nhóm thực xếp hàng độc lập: `a → XMM0`, `b → RDI`, `c → XMM1`, `d → RSI`.
2. **Quyền sở hữu 32-byte Shadow Space (Home Space) trên Windows x64**:
   - Caller bắt buộc trừ `RSP` ít nhất 32 byte ngay phía trên địa chỉ trả về trước khi thực thi `CALL` — ngay cả khi hàm được gọi nhận 0 tham số!
   - Vùng 32 byte này (`[RSP+8 .. RSP+39]` tính tại dòng lệnh đầu tiên của callee, ngay sau địa chỉ trả về ở `[RSP]`) **thuộc toàn quyền sử dụng của callee**. Callee có thể dùng nó để lưu tạm 4 thanh ghi tham số (đặc biệt hữu ích cho hàm variadic hoặc bản build Debug) hoặc tận dụng luôn làm chỗ cất thanh ghi callee-saved như `XMM6` (như cách Agner Fog làm trong Ví dụ 4.1d bên dưới) mà không cần cấp thêm chỗ trên stack!
   - Tham số thứ 5 trở đi được caller đặt ngay phía trên Shadow Space: tham số #5 tại `[RSP+40]` (tính lúc vào hàm), tham số #6 tại `[RSP+48]`... mỗi tham số căn chỉnh theo 8 byte.
3. **Vùng Đỏ 128-byte (Red Zone) trên System V AMD64**:
   - Hệ điều hành Linux/macOS/BSD cam kết trình xử lý tín hiệu (signal handler) trong không gian người dùng sẽ không chạm vào vùng `[RSP-128 .. RSP-1]`. Do đó, một **hàm lá (leaf function — hàm không gọi hàm con nào khác)** có thể đọc/ghi tối đa 128 byte biến cục bộ ngay dưới `RSP` mà không tốn lệnh `sub rsp` / `add rsp`.
   - **Cảnh báo**: Ngay khi hàm có bất kỳ lệnh `CALL` hoặc `PUSH` nào, Red Zone sẽ bị đè lập tức — tuyệt đối không được dùng Red Zone trong hàm không phải hàm lá (và trong lập trình nhân hệ điều hành như Linux kernel, cờ `-mno-red-zone` luôn bật vì ngắt phần cứng sẽ ghi thẳng xuống `[RSP-...]`).
4. **Trạng thái Phần cứng Bắt buộc Bảo toàn trên cả hai ABI**:
   - **Cờ hướng `DF` (Direction Flag)** trong `RFLAGS` phải luôn bằng `0` (`CLD`) trước mọi lệnh `CALL` và `RET`. Các cờ số học (`CF, ZF, SF, OF, PF, AF`) được thay đổi tự do.
   - **Thanh ghi điều khiển làm tròn & ngoại lệ**: Bit 6–15 của thanh ghi **`MXCSR`** (chế độ làm tròn SSE và mặt nạ ngoại lệ) cùng từ điều khiển x87 (**x87 Control Word**) là non-volatile — nếu hàm thay đổi chúng thì phải lưu lại và khôi phục trước khi trả về.
   - **Chuyển trạng thái SIMD/FPU**: Phải dọn sạch `ST(0)–ST(7)` trước `CALL`/`RET`; gọi `EMMS` sau khi dùng MMX; và gọi **`VZEROUPPER`** trước khi trả về hoặc gọi hàm khác sau khi dùng `YMM`/`ZMM` để tránh phạt chuyển trạng thái AVX-SSE.
   - **Thanh ghi đoạn `FS` và `GS`**: Trỏ tới Thread Information Block / TLS, tuyệt đối không được sửa đổi.

---

## 2.3. Quy tắc Căn chỉnh Stack 16-byte, Truyền `struct` & Giá trị Trả về

### Toán học của Căn chỉnh Stack 16-byte

Cả Windows x64 và System V AMD64 đều áp đặt một bất biến nghiêm ngặt: **Ngay trước thời điểm lệnh `CALL` thực thi, giá trị thanh ghi `RSP` phải chia hết cho 16 (`RSP % 16 == 0`).**

Khi lệnh `CALL target` chạy, CPU tự động đẩy địa chỉ trả về 64-bit (**8 byte**) xuống stack (`RSP ← RSP - 8`). Hệ quả là:
- **Tại lệnh đầu tiên bên trong bất kỳ hàm nào, `RSP` luôn lệch đúng 8 byte so với bội số 16 (`RSP % 16 == 8`).**
- Do đó, trước khi hàm đó gọi tiếp một hàm con khác bằng `CALL`, tổng số byte mà hàm trừ đi khỏi `RSP` (qua các lệnh `PUSH` và `SUB RSP, imm`) **phải thỏa mãn `tổng_đã_trừ % 16 == 8`**:
  - Nếu hàm không `PUSH` thanh ghi nào (hoặc `PUSH` một số **chẵn** thanh ghi 8-byte): cần `sub rsp, 8` (Linux) hoặc `sub rsp, 40` (Windows = 32 shadow + 8 đệm căn chỉnh).
  - Nếu hàm `PUSH` một số **lẻ** thanh ghi 8-byte (ví dụ chỉ `push rbx` → trừ 8 byte, lúc này `RSP` đã chia hết cho 16!): cần `sub rsp, 0` / `16` / `32` (Windows dùng đúng `sub rsp, 32` cho shadow space, tổng `8 (ret) + 8 (push) + 32 (shadow) = 48`, chia hết cho 16!).

### Quy tắc Truyền `struct` theo Giá trị & Con trỏ Ẩn (Hidden Return Pointer)

Truyền và trả về cấu trúc (`struct`/`class`) theo giá trị là nơi hai chuẩn ABI phân nhánh rõ rệt nhất:

| Kịch bản | Windows x64 ABI | System V AMD64 ABI |
| :--- | :--- | :--- |
| **Truyền `struct` theo giá trị (Tham số)** | - Nếu kích thước đúng bằng **1, 2, 4 hoặc 8 byte** (lũy thừa của 2 ≤ 8): truyền trực tiếp trong 1 thanh ghi nguyên (`RCX/RDX/R8/R9`).<br>- **Mọi kích thước khác** (3, 5, 6, 7, 12, 16, 24... byte — kể cả `struct { double x, y; }` 16 byte!): caller tạo bản sao tạm trên stack (căn chỉnh 16 byte) và truyền **địa chỉ (con trỏ)** vào thanh ghi nguyên tương ứng! | - Nếu kích thước **≤ 16 byte** (tối đa 2 khối *eightbyte* 8-byte) và không chứa thành viên căn chỉnh lệch/C++ non-trivial: phân loại từng khối 8-byte thành lớp **`INTEGER`** (nạp vào `RDI/RSI/...`) hoặc **`SSE`** (nạp vào `XMM0/XMM1/...`). Thậm chí một `struct { int64_t a; double b; }` 16 byte sẽ truyền `a` trong `RDI` và `b` trong `XMM0`!<br>- Nếu **> 16 byte** (lớp `MEMORY`): đẩy toàn bộ bản sao lên stack. |
| **Trả về `struct` theo giá trị** | - Kích thước **1, 2, 4 hoặc 8 byte** (và POD/trivial): trả về trong `RAX`.<br>- Mọi kích thước khác hoặc C++ non-trivial: caller cấp phát bộ đệm đích và truyền **con trỏ ẩn ở vị trí tham số #1 (`RCX`)**! Mọi tham số thật bị dịch sang phải 1 bậc (`RDX, R8, R9`, stack). Hàm ghi kết quả vào bộ đệm đó và **trả lại chính con trỏ ẩn đó trong `RAX`**. *(Với hàm thành viên C++, `this` giữ nguyên ở `RCX` và con trỏ ẩn trả về nằm ở `RDX`!).* | - Kích thước **≤ 16 byte** (POD): trả về trực tiếp qua tối đa 2 thanh ghi: `RAX` + `RDX` (nếu 2 khối `INTEGER`), `XMM0` + `XMM1` (nếu 2 khối `SSE`), hoặc kết hợp `RAX` + `XMM0`.<br>- Kích thước **> 16 byte** (hoặc C++ non-trivial): caller cấp bộ đệm đích và truyền **con trỏ ẩn ở `RDI`** (dịch các tham số nguyên sang `RSI, RDX...`). Hàm ghi vào bộ đệm và trả lại đúng con trỏ đó trong `RAX`. |

### Tổng hợp Thanh ghi Trả về (Return Values)

- **Windows x64**: `RAX` (số nguyên ≤ 64-bit, con trỏ, `bool`, struct 1/2/4/8B), `XMM0` (`float`, `double`, `__m128`), `YMM0` (`__m256`), `ZMM0` (`__m512`).
- **System V AMD64**: `RAX` (nguyên ≤ 64-bit), `RDX:RAX` (`__int128` hoặc struct nguyên 9–16B), `XMM0` (`float`, `double`, `__m128`), `XMM0:XMM1` (struct 2 `double` hoặc `_Complex double`), `YMM0`/`ZMM0` (vector 256/512-bit), `ST(0)`/`ST(1)` (`long double` 80-bit và `_Complex long double`).

:::concept Tại sao Vi phạm Căn chỉnh Stack 16-byte gây #GP / SIGSEGV tức thì — và Cơ chế Bảng Unwind Ngoại lệ (.pdata/.xdata vs .eh_frame)
**1. Vi phạm căn chỉnh 16-byte: Lỗi ẩn nổ tung bên trong hàm thư viện**

Trên kiến trúc x86-64, các lệnh nạp/lưu vector SSE căn chỉnh như `MOVAPS` (Move Aligned Packed Single), `MOVAPD`, `MOVDQA` thực thi phép kiểm tra phần cứng bắt buộc: địa chỉ bộ nhớ **phải chia hết cho 16 (`addr & 0xF == 0`)**. Nếu vi phạm dù chỉ 8 byte, CPU lập tức phát sinh ngoại lệ phần cứng **General Protection Fault (`#GP`)** — hệ điều hành Linux/macOS chuyển thành tín hiệu `SIGSEGV`, còn Windows ném `STATUS_ACCESS_VIOLATION` (`0xC0000005`).

Điều đáng sợ là lỗi này thường không nổ ngay trong hàm hợp ngữ của bạn nếu hàm bạn không dùng `MOVAPS` — mà lại **nổ bên trong `printf`, `sin`, `malloc` hay bất kỳ hàm glibc/MSVC CRT nào bạn gọi tới**! Bởi vì trình biên dịch C (GCC/Clang/MSVC) hoàn toàn tin tưởng vào hợp đồng ABI rằng đầu hàm luôn có `RSP % 16 == 8`, nên chúng tự tin sinh lệnh `sub rsp, 24; movaps [rsp], xmm0` để lưu nhanh thanh ghi `XMM` ra stack. Chỉ cần caller quên căn chỉnh stack 8 byte trước `CALL`, địa chỉ `[rsp]` trong hàm thư viện sẽ chỉ chia hết cho 8 thay vì 16 và đánh sập chương trình ngay lập tức.

**2. Bảng Unwind Ngoại lệ (`.pdata`/`.xdata` vs `.eh_frame`) thay thế Frame Pointer (`RBP`)**

Ở thời 32-bit, trình gỡ lỗi và cơ chế ném ngoại lệ thường lần ngược chuỗi khung ngăn xếp (stack walk) bằng cách nhảy theo con trỏ khung `EBP` (`push ebp; mov ebp, esp`). Tuy nhiên, trên x86-64, việc giữ cố định `RBP` làm frame pointer lãng phí một trong 16 thanh ghi quý giá và tốn thêm lệnh ở mọi hàm. Thay vào đó, cả hai hệ điều hành 64-bit chuyển sang **Zero-Cost Table-Driven Unwinding (Tháo ngăn xếp dựa trên bảng tĩnh)**:

- **Windows x64 SEH (`.pdata` & `.xdata`)**: Mọi hàm không phải hàm lá (và bất kỳ hàm nào thay đổi `RSP` hoặc lưu thanh ghi non-volatile) bắt buộc phải có bản ghi trong phân đoạn `.pdata` (chứa RVA điểm bắt đầu, điểm kết thúc hàm và con trỏ tới `.xdata`). Phân đoạn `.xdata` chứa thông tin `UNWIND_INFO` mô tả chính xác từng lệnh trong prolog (`sub rsp`, `push rbx`, `movaps [rsp+16], xmm6`...). Khi một ngoại lệ C++ hoặc SEH xảy ra bên trong hàm con (như `sin` ở Ví dụ 4.1d), trình điều phối ngoại lệ của Windows đọc bảng `.pdata`/`.xdata` để tính chính xác lượng `RSP` cần cộng trả và khôi phục từng thanh ghi non-volatile mà không cần `RBP`. Trong MASM/UASM/GAS/NASM-Clang, ta tạo bảng này bằng các chỉ thị `.seh_pushreg`, `.seh_stackalloc`, `.seh_savexmm`, `.seh_endprologue`.
- **System V AMD64 DWARF CFI (`.eh_frame`)**: Linux/BSD/macOS dùng định dạng bảng nén DWARF Call Frame Information lưu trong phân đoạn `.eh_frame`, ghi nhận vị trí địa chỉ khung chuẩn (**CFA — Canonical Frame Address**) và vị trí cất giữ của từng thanh ghi callee-saved tại mỗi địa chỉ lệnh (`RIP`). Trong GAS/Clang, ta khai báo qua các chỉ thị `.cfi_startproc`, `.cfi_def_cfa_offset`, `.cfi_offset rbx, -16`, `.cfi_endproc`.

*Lưu ý quan trọng của Agner Fog*: Nếu hàm hợp ngữ của bạn gọi một hàm khác có thể ném ngoại lệ C++ (hoặc muốn trình gỡ lỗi/profiler hiển thị stack trace sạch sẽ khi dừng trong hàm hợp ngữ), việc bổ sung đầy đủ bảng unwind là bắt buộc — nếu thiếu, quá trình bắt ngoại lệ `try/catch` xuyên qua hàm hợp ngữ trên Windows x64 sẽ chấm dứt tiến trình ngay lập tức!
:::

---

## 2.4. Ví dụ Hoàn chỉnh Song song Windows x64 & Linux x64 (và Macro Đa nền tảng)

Xét hàm C++ chuẩn mực trong Ví dụ 4.1a của Agner Fog:

```cpp
// Ví dụ 4.1a: Hàm tham chiếu C++
#include <cmath>
extern "C" double sinxpnx(double x, int n) {
    return sin(x) + n * x;
}
```

### Bản cài đặt riêng cho Windows x64 (Ví dụ 4.1d) và Linux x64 (Ví dụ 4.1e)

Hãy đối chiếu sát từng dòng lệnh để thấy rõ tác động thực tế của mọi quy tắc ABI vừa phân tích:

```nasm
; === Ví dụ 4.1d: Windows x64 (NASM, -f win64) ===
extern  sin
global  sinxpnx
section .text
align   16

sinxpnx:
    ; Tham số đầu vào: x = xmm0 (slot #1), n = edx (slot #2; ecx bỏ trống!)
    ; Giá trị trả về:  xmm0
    ; Lúc vào hàm:     RSP % 16 == 8; [RSP+8..RSP+39] là 32-byte shadow space CỦA TA

    push     rbx                ; Lưu callee-saved RBX (-8 byte => RSP % 16 == 0)
    movaps   [rsp + 16], xmm6   ; Tận dụng shadow space của chính ta ([rsp+16] chia hết cho 16!) để lưu XMM6
    sub      rsp, 32            ; Cấp 32-byte shadow space cho lời gọi 'sin' (tổng trừ: 8+8+32 = 48, chia hết 16)
    mov      ebx, edx           ; Cất n vào RBX (callee-saved, an toàn qua lời gọi sin)
    movsd    xmm6, xmm0         ; Cất x vào XMM6 (callee-saved trên Win64!)
    call     sin                ; Gọi sin(xmm0) => kết quả trả về trong xmm0
    cvtsi2sd xmm1, ebx          ; Đổi n (int32) sang double trong xmm1
    mulsd    xmm1, xmm6         ; xmm1 = n * x
    addsd    xmm0, xmm1         ; xmm0 = sin(x) + n * x
    add      rsp, 32            ; Giải phóng shadow space của lời gọi sin
    movaps   xmm6, [rsp + 16]   ; Khôi phục XMM6 nguyên trạng (bắt buộc trên Win64!)
    pop      rbx                ; Khôi phục RBX
    ret                         ; Trả về kết quả trong xmm0
```

```nasm
; === Ví dụ 4.1e: Linux / BSD x64 (System V AMD64, NASM -f elf64) ===
extern  sin
global  sinxpnx:function
section .text
align   16

sinxpnx:
    ; Tham số đầu vào: x = xmm0 (float #1), n = edi (int #1 — ĐỘC LẬP với float!)
    ; Giá trị trả về:  xmm0
    ; Lúc vào hàm:     RSP % 16 == 8; KHÔNG có shadow space; KHÔNG có XMM callee-saved!

    push     rbx                ; Lưu callee-saved RBX (-8 byte => RSP % 16 == 0)
    sub      rsp, 16            ; Cấp 16 byte cục bộ (giữ RSP % 16 == 0; không thể dùng Red Zone vì có CALL!)
    movaps   [rsp], xmm0        ; Lưu x ra stack (vì mọi XMM đều volatile qua lời gọi 'sin')
    mov      ebx, edi           ; Cất n vào EBX (callee-saved)
    call     sin wrt ..plt      ; Gọi sin(xmm0) (dùng wrt ..plt nếu build shared library .so PIC)
    cvtsi2sd xmm1, ebx          ; Đổi n sang double
    mulsd    xmm1, [rsp]        ; Nhân trực tiếp với x từ stack (1 lệnh kết hợp load + mul!)
    addsd    xmm0, xmm1         ; xmm0 = sin(x) + n * x
    add      rsp, 16            ; Giải phóng biến cục bộ
    pop      rbx                ; Khôi phục RBX
    ret                         ; Trả về kết quả trong xmm0
```

> **Phân tích vi kiến trúc từ Agner Fog**: Trên Linux x64, vì toàn bộ thanh ghi `XMM` là volatile, ta buộc phải lưu `x` ra bộ nhớ stack thay vì `XMM6` như Windows (chuyển `x` sang thanh ghi nguyên callee-saved `R12` bằng `movq` cũng được nhưng tốn độ trễ chuyển miền giữa cụm số thực và cụm số nguyên). Tuy vậy, vì `[rsp]` nằm nóng trong L1 cache và lệnh `mulsd xmm1, [rsp]` gộp luôn phép nạp bộ nhớ vào phép nhân (micro-fusion), tốc độ thực tế gần như không suy giảm.

### Kỹ thuật Đa nền tảng 1: Hàm Đa điểm vào (Multiple Entry Points — Ví dụ 8.5a & 8.5b)

Trong Chương 8.3, Agner Fog chỉ ra rằng có thể biên soạn **một thân hàm duy nhất chạy trên cả Windows x64 và Linux/macOS x64** bằng quy tắc giao thoa an toàn:
- Bảo toàn mọi thanh ghi callee-saved của Windows (hoặc tránh dùng `RSI`, `RDI`, `XMM6–15`).
- Không dùng Red Zone của Linux và không dựa vào Shadow Space của caller Windows.
- Luôn cấp phát 32-byte Shadow Space khi gọi hàm con (Linux bỏ qua vùng đệm thừa này mà không hề ảnh hưởng, miễn vẫn chia hết cho 16!).
- Tạo **hai điểm vào (entry points)** để chuẩn hóa thanh ghi tham số trước khi nhập chung vào thân hàm:

```nasm
; Ví dụ 8.5b: Một mã nguồn, hai điểm vào cho Windows x64 và Unix/Linux/macOS x64
section .text
global  Unix_sinxpnx, Win_sinxpnx
extern  sin
align   16

; Điểm vào cho System V AMD64 (Linux / BSD / macOS):
Unix_sinxpnx:
    mov      edx, edi           ; Chuyển n từ EDI (SysV) sang EDX (chuẩn hóa theo Win64)
                                ; (x vốn đã nằm ở XMM0 trên cả hai ABI)

; Điểm vào cho Windows x64 (fall-through trực tiếp từ trên xuống!):
Win_sinxpnx:
    ; Từ đây trở đi: x = xmm0, n = edx trên MỌI hệ điều hành
    push     rbx                ; Lưu RBX (-8 => RSP % 16 == 0)
    sub      rsp, 48            ; 32B shadow space cho 'sin' + 16B lưu x (48 chia hết 16)
    movapd   [rsp + 32], xmm0   ; Lưu x ra stack (tránh dùng XMM6 vì SysV không bảo toàn)
    mov      ebx, edx           ; Lưu n vào RBX
    call     sin                ; xmm0 = sin(x)
    cvtsi2sd xmm1, ebx          ; double(n)
    mulsd    xmm1, [rsp + 32]   ; n * x
    addsd    xmm0, xmm1         ; sin(x) + n * x
    add      rsp, 48            ; Thu hồi stack
    pop      rbx                ; Khôi phục RBX
    ret
```

### Kỹ thuật Đa nền tảng 2: Bộ Macro NASM/YASM Biên dịch Có điều kiện (Chuẩn Thực chiến)

Để tránh phải mang theo overhead thừa (như cấp 32-byte shadow space trên Linux hay thêm lệnh `mov edx, edi` lúc chạy) đồng thời viết một tệp `.asm` duy nhất biên dịch sạch cho cả `nasm -f win64`, `nasm -f elf64` và `nasm -f macho64`, kỹ thuật phổ biến nhất trong thư viện hiệu năng cao (như FFmpeg/x264/asmlib) là dùng **macro tiền xử lý NASM/YASM** tự động nhận diện định dạng đầu ra `__OUTPUT_FORMAT__`:

```nasm
; =============================================================================
; Hàm hợp ngữ đa nền tảng bằng Macro NASM/YASM:
;   extern "C" double dot_scaled(const double* a, const double* b, size_t n, double scale);
; Biên dịch:
;   Windows x64 : nasm -f win64   dot_scaled.asm -o dot_scaled.obj
;   Linux   x64 : nasm -f elf64   dot_scaled.asm -o dot_scaled.o
;   macOS   x64 : nasm -f macho64 dot_scaled.asm -o dot_scaled.o
; =============================================================================
default rel

; --- Nhận diện nền tảng tự động qua __OUTPUT_FORMAT__ ---
%ifidn __OUTPUT_FORMAT__, win64
    %define WIN64 1
    %define SYM(name) name          ; Win64 không thêm dấu gạch dưới đầu tên
    ; Ánh xạ 4 tham số đầu tiên cho chữ ký (ptr, ptr, int, double):
    %define ARG1_PTR  rcx           ; a  (slot #1 -> RCX)
    %define ARG2_PTR  rdx           ; b  (slot #2 -> RDX)
    %define ARG3_INT  r8            ; n  (slot #3 -> R8)
    %define ARG4_FLT  xmm3          ; scale (slot #4 -> XMM3! Vì 3 slot đầu đã chiếm)
    %define SHADOW_SZ 32
%elifidn __OUTPUT_FORMAT__, macho64
    %define WIN64 0
    %define SYM(name) _ %+ name     ; macOS Mach-O bắt buộc thêm tiền tố '_'
    %define ARG1_PTR  rdi           ; a  (int #1 -> RDI)
    %define ARG2_PTR  rsi           ; b  (int #2 -> RSI)
    %define ARG3_INT  rdx           ; n  (int #3 -> RDX)
    %define ARG4_FLT  xmm0          ; scale (float #1 -> XMM0! Độc lập nhóm nguyên)
    %define SHADOW_SZ 0
%else
    ; Mặc định ELF64 (Linux / FreeBSD / OpenBSD)
    %define WIN64 0
    %define SYM(name) name
    %define ARG1_PTR  rdi
    %define ARG2_PTR  rsi
    %define ARG3_INT  rdx
    %define ARG4_FLT  xmm0
    %define SHADOW_SZ 0
%endif

; --- Macro khai báo hàm toàn cục đúng chuẩn từng định dạng ---
%macro EXPORT_FUNC 1
    %ifidn __OUTPUT_FORMAT__, elf64
        global SYM(%1):function
    %else
        global SYM(%1)
    %endif
    align 16
    SYM(%1):
%endmacro

section .text

; =============================================================================
; double dot_scaled(const double* a, const double* b, size_t n, double scale)
; Tính: scale * sum_{i=0}^{n-1} (a[i] * b[i]) bằng SSE2 (xử lý 2 double/vòng)
; Hàm lá thuần túy => KHÔNG dùng thanh ghi callee-saved nào, KHÔNG cần stack frame!
; =============================================================================
EXPORT_FUNC dot_scaled
    ; Chú ý: Chỉ sử dụng các thanh ghi volatile chung của CẢ HAI ABI:
    ;   RAX, RCX, RDX, R8, R9, R10, R11 và XMM0–XMM5!
    ; Do đó KHÔNG cần PUSH/POP hay lưu XMM6–XMM15 trên Windows x64!

    movapd  xmm4, ARG4_FLT          ; Sao chép 'scale' vào XMM4 (vì XMM0 sẽ dùng làm tổng tích lũy)
    xorpd   xmm0, xmm0              ; acc_vec = [0.0, 0.0] (thanh ghi trả về)
    test    ARG3_INT, ARG3_INT      ; Kiểm tra n == 0?
    jz      .done

    xor     eax, eax                ; i = 0 (32-bit zero-extend sạch toàn bộ RAX)
    mov     r9, ARG3_INT
    and     r9, ~1                  ; r9 = n & ~1 (số phần tử chẵn xử lý theo cặp 2 double)
    jz      .scalar_tail            ; Nếu n < 2, nhảy thẳng sang phần đuôi vô hướng

align 16
.vec_loop:
    movupd  xmm1, [ARG1_PTR + rax*8] ; Nạp 2 double: a[i], a[i+1] (unaligned load nhanh trên CPU hiện đại)
    movupd  xmm2, [ARG2_PTR + rax*8] ; Nạp 2 double: b[i], b[i+1]
    mulpd   xmm1, xmm2               ; [a[i]*b[i], a[i+1]*b[i+1]]
    addpd   xmm0, xmm1               ; Cộng dồn vào acc_vec
    add     rax, 2                   ; i += 2
    cmp     rax, r9
    jb      .vec_loop

    ; Cộng ngang (horizontal sum) 2 làn trong xmm0:
    movhlps xmm1, xmm0              ; Đưa 64 bit cao của xmm0 xuống 64 bit thấp của xmm1
    addsd   xmm0, xmm1              ; xmm0[0] = acc_vec[0] + acc_vec[1]

.scalar_tail:
    cmp     rax, ARG3_INT           ; Còn 1 phần tử lẻ cuối cùng không?
    jae     .apply_scale
    movsd   xmm1, [ARG1_PTR + rax*8]; a[n-1]
    mulsd   xmm1, [ARG2_PTR + rax*8]; a[n-1] * b[n-1]
    addsd   xmm0, xmm1              ; Cộng vào tổng

.apply_scale:
    mulsd   xmm0, xmm4              ; Nhân kết quả cuối cùng với 'scale'

.done:
    ret                             ; Kết quả double nằm sẵn trong XMM0 trên mọi ABI!
```

> **Kỹ thuật tương thích 32-bit bằng Biên dịch Có điều kiện (Chương 8.2)**: Khi cần hỗ trợ đồng thời thư viện tĩnh (`__cdecl`, tên `_sinxpnx`, thoát bằng `ret`) và thư viện động DLL (`__stdcall`, tên `_sinxpnx@12`, thoát bằng `ret 12`) trên Windows 32-bit, Agner Fog khuyên dùng chỉ thị `%ifdef STDCALL` trong NASM thay vì thủ thuật "bật địa chỉ trả về rồi đẩy lại" (`pop eax; add esp, 12; push eax`) vốn vừa chậm vừa **bị cấm hoàn toàn trên phần cứng Intel CET Shadow Stack ngày nay**.

---

## 2.5. Trang trí tên (Name Mangling), Định dạng Tệp Đối tượng & Liên kết Động

### Trang trí tên (Name Mangling): MSVC vs Itanium C++ ABI

Vì C++ cho phép **nạp chồng hàm (function overloading)**, hàm thành viên lớp, namespace và template, trình biên dịch phải mã hóa kiểu tham số, tên lớp và quy ước gọi hàm vào tên biểu tượng (symbol name) đưa cho linker. Hai chuẩn mangling chính hoàn toàn khác biệt:

| Khai báo C++ | Tên biểu tượng **MSVC (Windows)** | Tên biểu tượng **Itanium C++ ABI (GCC/Clang Linux)** | Ghi chú macOS (Mach-O) |
| :--- | :--- | :--- | :--- |
| `extern "C" double sinxpnx(double, int)` | `sinxpnx` *(Win64)* / `_sinxpnx` *(Win32)* | `sinxpnx` | `_sinxpnx` *(thêm `_`)* |
| `double sinxpnx(double, int)` | `?sinxpnx@@YANNH@Z` | `_Z7sinxpnxdi` | `__Z7sinxpnxdi` |
| `int MyList::Sum()` | `?Sum@MyList@@QEAAHXZ` *(x64)* / `?Sum@MyList@@QAEHXZ` *(x86)* | `_ZN6MyList3SumEv` | `__ZN6MyList3SumEv` |
| `void MyList::AddItem(int)` | `?AddItem@MyList@@QEAAXH@Z` *(x64)* | `_ZN6MyList7AddItemEi` | `__ZN6MyList7AddItemEi` |

**Cách xử lý chuẩn mực (Chương 4.4 & 8.1)**:
1. **Luôn ưu tiên `extern "C"`**: Tắt hoàn toàn name mangling cho giao diện giữa C++ và Assembly.
2. **Bọc `inline` wrapper cho hàm nạp chồng, toán tử và phương thức lớp**: Vì `extern "C"` không áp dụng trực tiếp được cho toán tử hay hàm nạp chồng, hãy khai báo hàm Assembly thuần bằng `extern "C"` rồi viết hàm C++ `inline` gọi thẳng sang nó — trình biên dịch sẽ thay thế tại chỗ với **0 chi phí phụ trội**:

```cpp
// Ví dụ 8.1: Bọc hàm nạp chồng & toán tử C++ gọi xuống hàm Assembly extern "C"
extern "C" double power_d(double x, double n);
extern "C" double power_i(double x, int n);

inline double power(double x, double n) { return power_d(x, n); }
inline double power(double x, int n)    { return power_i(x, n); }
```

3. **Gán nhiều nhãn public (Multiple Public Aliases — Ví dụ 8.2)**: Trong trường hợp buộc phải hỗ trợ liên kết C++ không qua header bọc, một hàm Assembly có thể khai báo đồng thời nhiều nhãn `global` ngay tại cùng một địa chỉ (nhưng **không bao giờ tự viết tay tên mangled** — hãy biên dịch một bản stub C++ bằng trình biên dịch đích rồi sao chép chính xác tên biểu tượng sinh ra).

### Định dạng Tệp Đối tượng (Object File Formats) & Công cụ `objconv`

| Hệ điều hành & Kiến trúc | Định dạng Tệp Đối tượng | Cờ đầu ra NASM | Trình hợp dịch hỗ trợ |
| :--- | :--- | :--- | :--- |
| Windows 32-bit | **COFF / PE32** (`.obj`) *(cũ: OMF)* | `-f win32` | NASM, MASM, UASM, GAS (MinGW) |
| Windows 64-bit | **COFF / PE32+** (`.obj`) | `-f win64` | NASM, MASM (`ml64`), UASM, GAS (MinGW) |
| Linux / BSD 32-bit | **ELF32** (`.o`) | `-f elf32` | NASM, GAS, UASM |
| Linux / BSD 64-bit | **ELF64** (`.o`) | `-f elf64` | NASM, GAS, UASM |
| macOS 32/64-bit (Intel) | **Mach-O 32 / 64** (`.o`) | `-f macho32` / `-f macho64` | NASM, GAS/Clang |

Từ một tệp đối tượng duy nhất của Ví dụ 8.5b (có sẵn hai nhãn `Win_sinxpnx` và `Unix_sinxpnx`), tiện ích **`objconv`** của Agner Fog có thể chuyển đổi hàng loạt sang cả ba hệ điều hành kèm đổi tên biểu tượng tự động:

```bash
# Ví dụ 8.5b: Lắp ráp một lần và chuyển đổi đa nền tảng với objconv
nasm -f win64 -o sinxpnx.obj sinxpnx.nasm
objconv -cof64 -np:Win_:   sinxpnx.obj sinxpnx_win.obj   # Bỏ tiền tố 'Win_'  -> sinxpnx (Win64 COFF)
objconv -elf64 -np:Unix_:  sinxpnx.obj sinxpnx_linux.o   # Bỏ tiền tố 'Unix_' -> sinxpnx (Linux ELF64)
objconv -mac64 -np:Unix_:_ sinxpnx.obj sinxpnx_mac.o     # Đổi 'Unix_' thành '_' -> _sinxpnx (macOS Mach-O64)
```

### Liên kết Động: `GOT` / `PLT` (ELF) đối chiếu với `IAT` / `DLLImport` (Windows PE)

Khi đóng gói mã hợp ngữ vào thư viện động (`.so` trên Linux/BSD hoặc `.dll` trên Windows), cách gọi hàm và truy cập dữ liệu bên ngoài thay đổi căn bản so với liên kết tĩnh:

- **Trên Linux/BSD ELF64 (Shared Object `.so`) — `GOT` và `PLT`**:
  - ELF mặc định hỗ trợ tính năng **Chèn đè Biểu tượng (Symbol Interposition)**: chương trình chính hoặc một thư viện nạp qua `LD_PRELOAD` có thể ghi đè bất kỳ biểu tượng có tầm nhìn `default` (public) nào trong `.so`, kể cả hàm do chính `.so` đó định nghĩa và tự gọi nội bộ!
  - Để hỗ trợ tính năng hiếm dùng nhưng đắt đỏ này, mọi truy cập biến toàn cục công khai phải đi vòng qua **Bảng Độ lệch Toàn cục (`GOT` — Global Offset Table)** (`mov rax, [rel myvar wrt ..got]`), và mọi lời gọi hàm công khai phải nhảy qua **Bảng Liên kết Thủ tục (`PLT` — Procedure Linkage Table)** (`call sin wrt ..plt`) — thực chất là một đoạn mã đệm nhảy gián tiếp qua con trỏ hàm lưu trong `.got.plt` (thực hiện liên kết trễ — lazy binding hoặc nạp sẵn với `RELRO`/`BIND_NOW`).
  - **Mẹo tối ưu**: Khi viết thư viện `.so` bằng hợp ngữ, hãy đánh dấu các hàm/biến nội bộ là **`hidden`** (`global my_helper:function hidden` trong NASM, hoặc biên dịch C/C++ với `-fvisibility=hidden`) để loại bỏ hoàn toàn bước nhảy vòng qua `PLT`/`GOT` và dùng trực tiếp lệnh gọi tương đối `call rel32`!
- **Trên Windows PE32+ (`.dll`) — `IAT` và `__declspec(dllimport)`**:
  - Windows không áp dụng symbol interposition kiểu ELF: hàm nội bộ trong DLL luôn gọi trực tiếp lẫn nhau.
  - Khi gọi hàm xuất khẩu từ một DLL khác, trình liên kết tạo ra bảng **IAT (Import Address Table)** chứa địa chỉ thực tế của hàm sau khi nạp DLL. Nếu phía C/C++ khai báo `__declspec(dllimport)` (hoặc trong Assembly gọi gián tiếp qua `call [rel __imp_sin]`), CPU chỉ tốn **1 lệnh `CALL` gián tiếp trực tiếp qua IAT**; ngược lại, nếu thiếu `dllimport`, linker phải chèn thêm một lệnh `JMP [rel __imp_sin]` trung gian (thunk), gây tốn thêm một bước nhảy không cần thiết.
- **Gọi mã Assembly từ các ngôn ngữ bậc cao khác (Chương 8.5)**: Các ngôn ngữ chạy trên máy ảo hoặc runtime quản lý như C# / .NET (`P/Invoke`), Python (`ctypes`/`cffi`), Rust (`extern "C"`), Delphi hay Java (`JNI` / `JNA` / Java Foreign Function & Memory API) nhìn chung không liên kết trực tiếp với tệp tĩnh `.obj`/`.lib`, mà yêu cầu biên dịch mã hợp ngữ thành **thư viện động `.dll` / `.so` / `.dylib`** với giao diện hàm phẳng `extern "C"`.

---

:::modern2026 Tiến hóa của ABI x86-64 năm 2026: `__vectorcall`, AVX-512/AVX10, Intel CET Shadow Stack & Windows ARM64EC | status=valid
Nền tảng cốt lõi của cả Windows x64 ABI và System V AMD64 ABI từ thời điểm Agner Fog biên soạn đến năm 2026 **vẫn hoàn toàn giữ nguyên hiệu lực** (tương thích nhị phân ngược là bất khả xâm phạm trên hệ điều hành đa dụng). Tuy nhiên, bốn phần mở rộng quan trọng sau đây là kiến thức bắt buộc đối với lập trình viên Assembly hiện đại:

1. **Quy ước `__vectorcall` trên Windows (MSVC & Clang-cl)**:
   - Windows x64 chuẩn chỉ cho phép truyền tối đa 4 thanh ghi `XMM0–XMM3` và ép mọi kiểu vector `__m128`/`__m256` phải truyền qua con trỏ! Để khắc phục nút cổ chai này cho đồ họa 3D, vật lý game và xử lý tín hiệu, Microsoft giới thiệu **`__vectorcall`**: cho phép truyền trực tiếp tối đa **6 thanh ghi vector (`XMM0–XMM5`, `YMM0–YMM5`, `ZMM0–ZMM5`)** độc lập với 4 thanh ghi nguyên (`RCX, RDX, R8, R9`), đồng thời hỗ trợ **HVA (Homogeneous Vector Aggregate)** — truyền và trả về trực tiếp một `struct` chứa tối đa 4 thanh ghi vector (như ma trận 4×4 `struct Mat4 { __m128 row[4]; }`) trong `XMM0–XMM3` mà không hề chạm vào bộ nhớ stack!
2. **Quy ước truyền `YMM` / `ZMM` cho AVX-512 và AVX10**:
   - Tập lệnh **AVX10** (thống nhất tính năng AVX-512 trên cả nhân P-core và E-core với các mức độ rộng vector 256-bit và 512-bit) kế thừa nguyên vẹn quy ước thanh ghi hiện có: trên System V AMD64, `YMM0–YMM7` / `ZMM0–ZMM7` truyền tối đa 8 tham số vector và `YMM0`/`ZMM0` trả về; trên Windows x64 mặc định, `__m256`/`__m512` truyền qua con trỏ (trừ khi dùng `__vectorcall`), và toàn bộ phần mở rộng `ZMM16–ZMM31` cùng thanh ghi mặt nạ `k0–k7` đều là **volatile** trên cả hai ABI. *(Lưu ý với Intel APX: 16 GPR mới `R16–R31` đều được chuẩn hóa là **volatile / caller-saved** trên cả System V và Windows để bảo đảm tương thích với mã cũ không biết lưu chúng).*
3. **Tương thích Intel CET (Control-flow Enforcement Technology — Shadow Stack & IBT)**:
   - Được bật mặc định trên Windows 11 (Hardware-enforced Stack Protection) và các bản phân phối Linux hiện đại (`-fcf-protection=full`), Intel CET gồm hai lớp bảo vệ phần cứng tác động trực tiếp tới mã Assembly viết tay:
     - **IBT (Indirect Branch Tracking)**: Mọi điểm vào hàm có thể bị gọi qua con trỏ hàm / `vtable` và mọi đích nhảy của bảng nhảy `switch` (`jmp rax` như Ví dụ 3.12!) **phải mở đầu bằng lệnh `ENDBR64`** (`F3 0F 1E FA` — chạy như `NOP` trên CPU cũ không có CET). Nếu nhảy gián tiếp vào địa chỉ không có `ENDBR64`, CPU lập tức ném ngoại lệ **`#CP` (Control Protection Exception)** và kết liễu tiến trình!
     - **Shadow Stack (Ngăn xếp Bóng phần cứng)**: CPU duy trì một bản sao ẩn được phần cứng bảo vệ của mọi địa chỉ trả về từ lệnh `CALL`; khi gặp `RET`, phần cứng đối chiếu địa chỉ trả về trên stack thường với Shadow Stack. Điều này **chính thức khai tử mọi thủ thuật sửa địa chỉ trả về trên stack** (như mẫu `pop eax; add esp, 12; push eax` ở Ví dụ 8.3b/8.4a, hay kỹ thuật `push target; ret` để nhảy gián tiếp) — vi phạm sẽ kích hoạt `#CP` tức thì!
4. **Windows ARM64EC (Emulation Compatible)**:
   - Trên hệ sinh thái Windows 11 on ARM (Snapdragon X Elite và các thế hệ kế tiếp năm 2026), Microsoft phát triển chuẩn ABI lai **ARM64EC** cho phép một tiến trình trộn lẫn tự do các module x64 và ARM64 gốc trong cùng một tệp thực thi/DLL. ARM64EC ánh xạ 1-1 từng thanh ghi của Windows x64 ABI lên thanh ghi ARM64 (`RCX→X0`, `RDX→X1`, `R8→X2`, `R9→X3`, `RAX→X8`, `RSP→SP`, `XMM0–15→V0–V15`...), giữ nguyên quy tắc 32-byte shadow space và dùng bảng entry/exit thunk để biên dịch chéo mượt mà khi một DLL hợp ngữ x64 cũ gọi vào thư viện hệ thống ARM64 gốc.
:::
