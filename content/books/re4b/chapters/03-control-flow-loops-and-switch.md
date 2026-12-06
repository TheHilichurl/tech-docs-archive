# Chương 3: Luồng Điều khiển, Vòng lặp, Phép chia Hằng số & Bảng nhảy Switch

Mã nguồn C/C++ giàu cấu trúc với `if/else`, toán tử ba ngôi `?:`, `for`, `while`, `do-while`, `switch/case` — nhưng bộ xử lý trung tâm (CPU) hoàn toàn **không có khái niệm nào về những cấu trúc bậc cao đó**. Ở tầng mã máy, toàn bộ luồng logic chương trình đều bị phẳng hóa (*flattened*) thành ba viên gạch cơ bản: **cập nhật cờ điều kiện**, **nhảy có điều kiện/vô điều kiện**, và **chọn giá trị có điều kiện không rẽ nhánh**. Đáng chú ý hơn nữa, khi bật tối ưu hóa `-O2`/`-O3`, trình biên dịch còn biến đổi mạnh tay vòng lặp, nén bảng nhảy `switch` thành mảng byte và thay toàn bộ phép chia hằng số bằng những hằng số kỳ lạ gọi là **số ma thuật (*magic numbers*)**.

Chương này giải phẫu cặn kẽ từng cấu trúc điều khiển và phép tối ưu số học cốt lõi trong Phần I của *Reverse Engineering for Beginners*, giúp bạn đọc thấu cả mã gỡ lỗi lẫn mã tối ưu hung hãn trên x86-64, ARM/ARM64 và MIPS.

---

## 3.1. Giải phẫu `if/else`, Thanh ghi Cờ & Phân biệt Kiểu Có dấu / Không dấu

### Cơ chế So sánh và Đảo ngược Điều kiện

Trên x86/x86-64 và ARM/ARM64, câu lệnh rẽ nhánh `if` gồm hai bước tách biệt: (1) một lệnh tính toán cập nhật **thanh ghi cờ trạng thái** (`EFLAGS`/`RFLAGS` trên x86-64; `CPSR`/`NZCV` trên ARM/ARM64), và (2) một lệnh nhảy kiểm tra tổ hợp cờ đó:
- **`CMP a, b`**: Thực hiện phép trừ $a - b$, cập nhật các cờ `ZF` (Zero), `SF`/`N` (Sign/Negative), `CF`/`C` (Carry), `OF`/`V` (Overflow), rồi **vứt bỏ kết quả trừ** (không sửa `a` hay `b`).
- **`TEST a, b`**: Thực hiện phép `a & b` theo bit, cập nhật `ZF` và `SF`, rồi vứt bỏ kết quả. Thành ngữ `test eax, eax; jz .L_zero` là cách ngắn nhất (2 byte) để kiểm tra `eax == 0` hoặc `eax == NULL`, còn `test eax, eax; js .L_neg` kiểm tra `eax < 0` (bit dấu bằng 1).
- Trên **MIPS**, CPU **không có thanh ghi cờ**: lệnh nhảy so sánh trực tiếp hai thanh ghi (`BEQ`, `BNE`) hoặc dùng lệnh thiết lập giá trị so sánh **`SLT`** (*Set on Less Than*, có dấu) / **`SLTU`** (*Unsigned*) ghi `0` hoặc `1` vào một thanh ghi tạm rồi mới nhảy bằng `BEQZ`/`BNEZ`.

Một thói quen quan trọng khi đọc `if/else`: **điều kiện của lệnh nhảy trong hợp ngữ thường ĐẢO NGƯỢC so với mã nguồn C!** Hãy xét ví dụ:

```c
void f_signed(int a, int b)
{
    if (a > b)  printf("a > b\n");
    if (a == b) printf("a == b\n");
    if (a < b)  printf("a < b\n");
}
```

Khi biên dịch sang x86-64, khối mã cho `if (a > b)` phải chạy ngay phía dưới nếu điều kiện đúng, còn nếu sai thì nhảy *vượt qua* nó:

```nasm
; if (a > b) printf("a > b\n");
    cmp     edi, esi        ; Tính (a - b) để dựng cờ
    jle     .L_skip_gt      ; Nếu a <= b (NGƯỢC của a > b!) thì nhảy bỏ qua khối printf
    ; ... gọi puts("a > b") ...
.L_skip_gt:

; if (a == b) printf("a == b\n");
    cmp     edi, esi
    jne     .L_skip_eq      ; Nếu a != b thì bỏ qua
    ; ... gọi puts("a == b") ...
.L_skip_eq:

; if (a < b) printf("a < b\n");
    cmp     edi, esi
    jge     .L_skip_lt      ; Nếu a >= b thì bỏ qua
    ; ... gọi puts("a < b") ...
.L_skip_lt:
```

### Vũ khí tối thượng suy luận kiểu dữ liệu: Bảng Nhảy Có dấu vs Không dấu

Như đã nhấn mạnh ở Chương 1, thanh ghi CPU không hề có kiểu dữ liệu. Vậy làm thế nào người dịch ngược (và decompiler) biết được biến `a` và `b` trong hàm trên là **`int` (có dấu)** hay **`unsigned int` (không dấu)**? **Câu trả lời nằm hoàn toàn ở hậu tố của lệnh nhảy có điều kiện!**

| Quan hệ toán học | x86 / x86-64 (Có dấu — Signed) | x86 / x86-64 (Không dấu — Unsigned) | ARM / ARM64 (Có dấu) | ARM / ARM64 (Không dấu) | MIPS |
| :--- | :--- | :--- | :--- | :--- | :--- |
| $a = b$ | `JE` / `JZ` (`ZF=1`) | `JE` / `JZ` (`ZF=1`) | `BEQ` (`B.EQ`) | `BEQ` (`B.EQ`) | `BEQ` |
| $a \neq b$ | `JNE` / `JNZ` (`ZF=0`) | `JNE` / `JNZ` (`ZF=0`) | `BNE` (`B.NE`) | `BNE` (`B.NE`) | `BNE` |
| $a > b$ | **`JG`** (*Greater*: `ZF=0 & SF=OF`) | **`JA`** (*Above*: `CF=0 & ZF=0`) | **`BGT`** (`B.GT`) | **`BHI`** (`B.HI`) | `SLT` + `BNEZ` |
| $a \ge b$ | **`JGE`** (*Greater/Equal*: `SF=OF`) | **`JAE`** / `JNB` (*Above/Equal*: `CF=0`) | **`BGE`** (`B.GE`) | **`BHS`** / `BCS` (`B.HS`) | `SLT` + `BEQZ` |
| $a < b$ | **`JL`** (*Less*: `SF!=OF`) | **`JB`** / `JC` (*Below*: `CF=1`) | **`BLT`** (`B.LT`) | **`BLO`** / `BCC` (`B.LO`) | `SLT` / `SLTU` |
| $a \le b$ | **`JLE`** (*Less/Equal*: `ZF=1 \| SF!=OF`) | **`JBE`** (*Below/Equal*: `CF=1 \| ZF=1`) | **`BLE`** (`B.LE`) | **`BLS`** (`B.LS`) | `SLT` / `SLTU` |

**Quy tắc ghi nhớ sắc nét**:
- Trên x86/x86-64: **G / L** (*Greater / Less*) = **Signed** (`int`, `long`); **A / B** (*Above / Below*) = **Unsigned** (`unsigned int`, `size_t`, con trỏ).
- Trên ARM/ARM64: **GT / GE / LT / LE** = **Signed**; **HI / HS (CS) / LO (CC) / LS** (*Higher / Same / Lower*) = **Unsigned**.
- Bất cứ khi nào bạn thấy `JAE`/`JB` hoặc `B.HI`/`B.LO`, bạn khẳng định ngay 100% biến đang so sánh mang kiểu **không dấu** (hoặc đang dùng mẹo kiểm tra khoảng không dấu mà ta sẽ phân tích ở Mục 3.4!).

---

## 3.2. Toán tử Ba ngôi (`?:`), `min`/`max` & Lập trình Không Rẽ nhánh (`CMOV` / `CSEL`)

### Tại sao trình biên dịch `-O2`/`-O3` triệt tiêu lệnh nhảy?

Trên CPU đường ống sâu (*deeply pipelined, out-of-order*) hiện đại, một lệnh nhảy có điều kiện (`Jcc`) mà **bộ dự đoán nhánh (branch predictor)** đoán sai sẽ buộc toàn bộ đường ống 15–20 tầng phải xả bỏ và nạp lại lệnh — gây hình phạt **15 đến 20 chu kỳ xung nhịp** cho mỗi lần đoán sai! Đối với những biểu thức nhỏ có hai nhánh đơn giản nhưng khó đoán trước (như chọn `min(a, b)`, `max(a, b)`, `abs(x)`, hay toán tử ba ngôi `?:`), giải pháp nhanh vượt trội là **tính toán hoặc nạp sẵn cả hai vế rồi chọn kết quả mà KHÔNG nhảy** (*branchless execution*).

### So sánh `min`/`max` và Toán tử Ba ngôi trên x86-64, ARM32 và ARM64

Xét hai ví dụ chuẩn mực trong RE4B:

```c
// Ví dụ A: Toán tử ba ngôi
const char *f(int a)
{
    return a == 10 ? "it is ten" : "it is not ten";
}

// Ví dụ B: Hàm min / max 64-bit có dấu
int64_t my_max(int64_t a, int64_t b) { return (a > b) ? a : b; }
int64_t my_min(int64_t a, int64_t b) { return (a < b) ? a : b; }
```

**1. x86-64 (MSVC / GCC / Clang `-O2`/`-O3`) — Lệnh `CMOVcc` (*Conditional Move*):**

```nasm
; Ví dụ A: f(int a) — MSVC x64 /Ox (KHÔNG hề có lệnh nhảy!)
f PROC
    cmp     ecx, 10                 ; So sánh a với 10
    lea     rdx, [rip + str_ten]    ; Chuẩn bị con trỏ "it is ten"
    lea     rax, [rip + str_not_ten]; Mặc định trả về "it is not ten"
    cmove   rax, rdx                ; Nếu bằng (ZF=1) thì ghi đè RAX = RDX!
    ret
f ENDP

; Ví dụ B: my_max & my_min — GCC x64 -O3 (System V: a=RDI, b=RSI)
my_max:
    cmp     rdi, rsi
    mov     rax, rsi                ; Giả sử b lớn hơn
    cmovge  rax, rdi                ; Nếu a >= b (có dấu) thì chọn a!
    ret

my_min:
    cmp     rdi, rsi
    mov     rax, rsi
    cmovle  rax, rdi                ; Nếu a <= b (có dấu) thì chọn a!
    ret
```

*Lưu ý dịch ngược quan trọng*: GCC/Clang thông minh đến mức ngay cả khi bạn viết bằng `if (a == 10) return "it is ten"; else return "it is not ten";`, nó vẫn tự động chuyển hóa (if-conversion) thành cùng một chuỗi `CMOVcc` không rẽ nhánh — nên ở mã tối ưu, **không thể phân biệt mã gốc viết `?:` hay `if/else`**!

**2. ARM32 (ARM mode) — Thực thi có điều kiện (*Predication*):**

Kiến trúc ARM 32-bit cổ điển có 4 bit điều kiện nhúng vào hầu hết mọi lệnh — nên trình biên dịch tạo ra mã cực kỳ cô đọng:

```asm
; Ví dụ A: f(int a) — Keil ARM mode -O3
f:
    CMP     R0, #10
    ADREQ   R0, aItIsTen        ; Chỉ chạy nếu Equal (ZF=1)
    ADRNE   R0, aItIsNotTen     ; Chỉ chạy nếu Not Equal (ZF=0)
    BX      LR                  ; Không có bất kỳ lệnh nhảy Bcc nào!

; Ví dụ B: my_max(int a, int b) — Keil ARM mode -O3
my_max:
    CMP     R0, R1
    MOVLT   R0, R1              ; Nếu R0 < R1 thì gán R0 = R1; ngược lại giữ nguyên R0
    BX      LR
```

**3. ARM64 (AArch64) — Bộ lệnh Chọn có điều kiện `CSEL` / `CSNEG` / `CSINC`:**

Khi thiết kế ARM64, ARM đã bỏ predication toàn tập lệnh để đơn giản hóa bộ giải mã Out-of-Order và thay bằng nhóm lệnh 3 toán hạng cực mạnh **`CSEL`** (*Conditional Select*): `CSEL Xd, Xn, Xm, cond` có nghĩa là `Xd = cond ? Xn : Xm`!

```asm
; Ví dụ B: my_max & my_min — GCC/Clang ARM64 -O3 (a=X0, b=X1)
my_max:
    cmp     x0, x1
    csel    x0, x0, x1, ge      ; X0 = (X0 >= X1) ? X0 : X1 — chỉ 1 lệnh duy nhất!
    ret

my_min:
    cmp     x0, x1
    csel    x0, x0, x1, le      ; X0 = (X0 <= X1) ? X0 : X1
    ret
```

Và hãy ngắm vẻ đẹp của hàm trị tuyệt đối `int my_abs(int x)` không rẽ nhánh trên hai kiến trúc:

```nasm
; x86-64 (Mẹo bù 2 kinh điển không dùng cả CMOV!):
; Nếu x >= 0 => EDX = 0x00000000 => (x ^ 0) - 0 = x
; Nếu x < 0  => EDX = 0xFFFFFFFF (-1) => (x ^ -1) - (-1) = (~x) + 1 = -x!
my_abs_x64:
    mov     eax, edi
    cdq                         ; Mở rộng dấu EAX sang EDX (0 hoặc -1)
    xor     eax, edx            ; Đảo tất cả bit nếu âm
    sub     eax, edx            ; Cộng 1 nếu âm (trừ -1 == cộng 1)
    ret
```

```asm
; ARM64 (Dùng lệnh CNEG = Conditional Negate):
my_abs_arm64:
    cmp     w0, #0
    cneg    w0, w0, lt          ; Nếu W0 < 0 thì W0 = -W0, ngược lại giữ nguyên W0!
    ret
```

Bất cứ khi nào bạn thấy chuỗi 3 lệnh **`CDQ` (hoặc `SAR reg, 31`) $\rightarrow$ `XOR` $\rightarrow$ `SUB`** trong mã máy x86/x86-64, đó chính là công thức **`abs(x)` không rẽ nhánh** nổi tiếng của *Hacker's Delight*!

---

## 3.3. Vòng lặp `for`, `while`, `do-while` & Biến đổi Đảo ngược Vòng lặp (*Loop Inversion*)

### Cấu trúc Ngây thơ (`-O0`) vs Tối ưu hóa Kiểm tra Cuối vòng lặp (`-O2`/`-O3`)

Hãy xét một vòng lặp `for` kinh điển nhận cận dưới `a` và cận trên `b`:

```c
void print_range(int a, int b)
{
    for (int i = a; i < b; i++) {
        printf("%d\n", i);
    }
}
```

Khi **không tối ưu (`-O0`)**, trình biên dịch dịch đúng cấu trúc kiểm tra ở đầu:

```nasm
; Hình thái -O0 (tốn 2 lệnh nhảy ở MỖI vòng lặp: jge để thoát + jmp quay về đầu!)
    mov     [rbp-4], edi        ; i = a
.L_cond:
    mov     eax, [rbp-4]
    cmp     eax, [rbp-8]        ; i < b ?
    jge     .L_exit             ; Nhảy 1: thoát nếu i >= b
    ; ... thân vòng lặp printf("%d\n", i) ...
    add     dword ptr [rbp-4], 1
    jmp     .L_cond             ; Nhảy 2: nhảy vô điều kiện quay về đầu!
.L_exit:
```

Tại sao cấu trúc `-O0` lại kém hiệu quả? Vì **mỗi lần lặp CPU phải thực thi tới 2 lệnh nhảy** (`jge` ở đầu và `jmp` ở cuối), gây tốn băng thông tầng Fetch và làm khó bộ phân tích tối ưu vòng lặp.

Do đó, ở chế độ **`-O2`/`-O3`**, mọi trình biên dịch hiện đại (GCC, Clang, MSVC) đều áp dụng kỹ thuật **Đảo ngược Vòng lặp (*Loop Inversion*)**: đặt **một kiểm tra phòng vệ duy nhất ở trước khi vào vòng**, và đẩy kiểm tra điều kiện lặp xuống **cuối thân vòng lặp** — biến `for`/`while` thành cấu trúc `if (...) { do { ... } while (...); }`!

```nasm
; === GCC x86-64 (-O2/-O3) — Đảo ngược vòng lặp (Loop Inversion) ===
print_range:
    cmp     edi, esi            ; [Kiểm tra 1 — Guard check] Nếu a >= b ngay từ đầu...
    jge     .L_done             ; ...thoát luôn mà KHÔNG cần push/sub rsp! (Shrink-wrapping!)
    push    rbp
    push    rbx
    mov     ebp, esi            ; ebp = b (callee-saved, không bị printf phá hỏng)
    mov     ebx, edi            ; ebx = i = a
    sub     rsp, 8
.L_loop:                        ; <--- Chỉ còn DUY NHẤT 1 lệnh nhảy ngược ở đáy vòng!
    mov     edx, ebx
    xor     eax, eax
    lea     rsi, [rip + .LC0]   ; "%d\n"
    mov     edi, 1
    add     ebx, 1              ; i++ (có thể đẩy lên trước call nhờ lưu edx rồi!)
    call    __printf_chk
    cmp     ebp, ebx            ; [Kiểm tra 2 — Bottom test] Đã chạm b chưa?
    jne     .L_loop             ; Nếu i != b thì lặp tiếp!
    add     rsp, 8
    pop     rbx
    pop     rbp
.L_done:
    ret
```

Ba kỹ thuật tối ưu hội tụ trong đoạn disassembly 18 dòng tuyệt đẹp trên:
1. **Loop Inversion (2 kiểm tra)**: Một nhánh `jge .L_done` bên ngoài và một nhánh `jne .L_loop` ở đáy vòng. Khi bạn bấm `F5` trong Hex-Rays hay Ghidra, trình dịch ngược thường hiển thị đúng cấu trúc máy `if (a < b) { do { ... } while (i != b); }`. Là người dịch ngược tinh tường, bạn phải nhận ra ngay đó là mẫu vòng `for (int i = a; i < b; i++)` gốc đã bị *loop inversion*!
2. **Shrink-Wrapping (Bọc co prologue)**: Chú ý rằng `push rbp; push rbx; sub rsp, 8` được đẩy xuống **sau** lệnh kiểm tra `cmp edi, esi; jge .L_done`! Nếu `a >= b`, hàm thoát tức thì mà không hề tốn một lệnh truy cập ngăn xếp nào.
3. **Đổi điều kiện `i < b` thành `i != b`**: Vì kiểm tra phòng vệ đã đảm bảo `a < b` trước khi bước vào vòng lặp, và mỗi vòng `i` tăng đúng 1 đơn vị, điều kiện dừng `i < b` trở nên tương đương hoàn toàn với `i != b` (`jne`).

### Hai mẫu tối ưu vòng lặp kinh điển khác: Đếm ngược về 0 & Con trỏ bước nhảy

- **Đếm ngược về 0 (*Loop Reversal*)**: Nếu thân vòng không phụ thuộc chiều tăng của chỉ số `i` (như `memset` hay tính tổng mảng), trình biên dịch thích biến `for (i = 0; i < n; i++)` thành `cnt = n; do { ... } while (--cnt != 0);` $\Rightarrow$ hợp ngữ rút gọn còn đúng **`sub rcx, 1; jnz .L_loop`** (x86-64) hoặc **`subs x1, x1, #1; b.ne .L_loop`** (ARM64) — loại bỏ hẳn lệnh `CMP` vì bản thân `SUB`/`SUBS` đã cập nhật cờ `ZF`!
- **Biến cảm ứng thành Con trỏ (*Induction Variable Strength Reduction*)**: Thay vì tính `arr[i]` bằng `[rdi + rax*4]` và tăng `i` ở mỗi vòng lặp, trình biên dịch tính trước con trỏ kết thúc `end = arr + n*4`, rồi lặp với `add rdi, 4; cmp rdi, rdx; jne .L_loop` — biến chỉ số nguyên thành bước nhảy con trỏ thuần túy.

---

## 3.4. Ba Chiến lược Biên dịch `switch/case` & Giải phẫu Bảng nhảy (*Jump Table*)

Câu lệnh `switch(x)` trong C tưởng chừng đơn giản, nhưng trình biên dịch không bao giờ dùng một khuôn mẫu duy nhất cho nó. Dựa vào **số lượng nhánh `case`** và **mật độ phân bố giá trị** (dày đặc hay thưa thớt), MSVC, GCC và Clang tự động lựa chọn một trong **ba chiến lược** (thậm chí kết hợp lai nhiều chiến lược trong cùng một `switch` lớn!):

### Chiến lược 1: Chuỗi `if-else` tuyến tính (*Linear Compare Chain*)

Khi `switch` chỉ có ít nhánh (thường $\le 4$ nhánh) hoặc chỉ có vài giá trị rải rác, tạo bảng nhảy trong bộ nhớ sẽ chậm hơn so với vài lệnh so sánh trực tiếp:

```nasm
; switch (a) { case 0: ...; case 1: ...; case 2: ...; default: ...; }
    test    eax, eax        ; a == 0 ? (tối ưu từ cmp eax, 0)
    jz      .L_case_0
    sub     eax, 1          ; Mẹo MSVC: trừ dần thay vì cmp từng giá trị!
    jz      .L_case_1       ; => a == 1
    sub     eax, 1
    jz      .L_case_2       ; => a == 2
    jmp     .L_default
```

*Chú ý dấu vân tay kinh điển của MSVC*: Thay vì viết `cmp eax, 0; je ...; cmp eax, 1; je ...; cmp eax, 2; je ...`, MSVC rất hay **giảm dần thanh ghi `eax`** bằng chuỗi `sub eax, delta; jz label` (hoặc `dec eax; jz label`)! Khi dịch ngược dạng chuỗi trừ liên tiếp này, bạn phải **cộng dồn tất cả các bước trừ (`delta`)** từ đầu hàm xuống để khôi phục giá trị `case` thật! (Ví dụ: `sub eax, 1; jz case_1; sub eax, 4; jz case_5; sub eax, 10; jz case_15`).

### Chiến lược 2: Cây Tìm kiếm Nhị phân (*Binary Search Tree* — $O(\log N)$)

Giả sử một hàm xử lý thông điệp Windows `WndProc` có 20 nhánh `case` nhưng giá trị thưa thớt trải dài từ `0x0001` (`WM_CREATE`) tới `0x0111` (`WM_COMMAND`), `0x0201` (`WM_LBUTTONDOWN`), `0x0312` (`WM_HOTKEY`). Nếu tạo một bảng nhảy trực tiếp dài `0x312` phần tử sẽ lãng phí hàng kilobyte RAM cho các ô rỗng! Thay vào đó, trình biên dịch sắp xếp các giá trị `case` rồi sinh ra một **cây tìm kiếm nhị phân** chia đôi liên tiếp tại phần tử trung vị:

```nasm
; Ví dụ Binary Search Switch trên 7 giá trị thưa: {2, 10, 50, 100, 300, 800, 2000}
    cmp     edi, 100        ; So sánh với nút gốc (trung vị = 100)
    je      .L_case_100
    jg      .L_right_half   ; Nếu > 100 => tìm trong {300, 800, 2000}
    ; Nhánh trái {2, 10, 50}:
    cmp     edi, 10
    je      .L_case_10
    jg      .L_check_50
    cmp     edi, 2
    je      .L_case_2
    jmp     .L_default
    ; ...
```

Nhìn vào đồ thị luồng điều khiển (CFG) trong IDA/Ghidra, một `switch` dạng Binary Search có hình dáng **cây nhị phân cân bằng tỏa xuống cực kỳ đẹp mắt** — nhận ra ngay không nhầm lẫn với chuỗi `if-else` viết tay!

### Chiến lược 3: Bảng nhảy (*Jump Table* / *Branch Table* — $O(1)$)

Khi số nhánh `case` đủ nhiều (thường $\ge 5$) và mật độ đủ dày (ví dụ `case 0..4` hoặc `case 1..22`), trình biên dịch dựng một mảng địa chỉ đích trong `.rodata` (hoặc `.text`) để nhảy thẳng trong **đúng $O(1)$ thao tác** bất kể có 5 hay 500 nhánh!

#### Biến thể 3A — Bảng nhảy trực tiếp trên x86 & Bảng tương đối PIC trên x86-64

```nasm
; === MSVC x86 (switch (a) với case 0..4) ===
    cmp     ecx, 4                      ; Kiểm tra không dấu: a > 4 (hoặc a < 0!) ?
    ja      SHORT $LN1@f                ; JA (Above - không dấu!) => nhảy tới default!
    jmp     DWORD PTR $LN11@f[ecx*4]    ; Đọc con trỏ 4 byte tại [$LN11@f + a*4] và nhảy!

$LN11@f:                                ; Jump Table (mỗi phần tử 4 byte, căn chỉnh 4/16 byte)
    DD      $LN6@f                      ; case 0
    DD      $LN5@f                      ; case 1
    DD      $LN4@f                      ; case 2
    DD      $LN3@f                      ; case 3
    DD      $LN2@f                      ; case 4
```

Trên **x86-64 bật PIE/ASLR** (Linux/macOS/Windows x64), lưu con trỏ tuyệt đối 64-bit trong bảng nhảy vừa tốn gấp đôi bộ nhớ (8 byte/phần tử) vừa bắt OS Loader phải vá relocation lúc khởi động. Vì vậy GCC/Clang/MSVC hiện đại lưu **độ lệch tương đối 32-bit có dấu (`int32_t`) tính từ địa chỉ đầu bảng nhảy**:

```nasm
; === GCC/Clang x86-64 (-O2 -fPIE) — Relative 32-bit Jump Table ===
    sub     edi, 10                     ; Dịch gốc về 0 nếu case nhỏ nhất là 10!
    cmp     edi, 7                      ; Kiểm tra (a - 10) <= 7 (tức 10 <= a <= 17)
    ja      .L_default                  ; Ngoài khoảng => default
    lea     rdx, [rip + .L_jtable]      ; Địa chỉ nền bảng nhảy (PIC)
    movsxd  rax, dword ptr [rdx + rdi*4]; Đọc độ lệch 32-bit có dấu, mở rộng lên 64-bit
    add     rax, rdx                    ; Đích thật = địa chỉ nền + độ lệch tương đối
    jmp     rax                         ; Nhảy gián tiếp tới đúng nhánh case!
```

#### Biến thể 3B — Bảng 2 tầng (*Index Table 8-bit + Jump Table*) của MSVC

Khi nhiều `case` trỏ chung một khối mã (ví dụ `case 1: case 2: case 7: case 10:` cùng làm một việc, và có khoảng trống giữa 10 và 21), lưu con trỏ 4/8 byte cho cả 22 mục sẽ lãng phí. MSVC giải bài toán cực khéo bằng **hai bảng**:
1. **Bảng chỉ số 1-byte (`$LN10@f`, `DB`)**: Ánh xạ giá trị `a - 1` (từ 0..21) thành mã khối ngắn gọn `0, 1, 2, 3` hoặc `4` (`default`) — chỉ tốn **22 byte**!
2. **Bảng con trỏ khối (`$LN11@f`, `DD`/`DQ`)**: Chỉ chứa đúng **5 con trỏ** tương ứng 4 khối case + 1 khối default!

```nasm
; MSVC x86: Hai bước tra bảng lồng nhau
    dec     eax                             ; Không có case 0 => dịch về gốc 1
    cmp     eax, 21                         ; Tối đa case 22 (22 - 1 = 21)
    ja      SHORT $LN1@f                    ; default
    movzx   eax, BYTE PTR $LN10@f[eax]      ; Tầng 1: Tra bảng byte => ra số khối (0..4)
    jmp     DWORD PTR $LN11@f[eax*4]        ; Tầng 2: Tra bảng con trỏ khối và nhảy!
```

#### Biến thể 3C — Tuyệt kỹ Bảng nhảy trên ARM32 (`ADDCC PC`) và ARM64 (Bảng độ lệch 1-byte)

Trên **ARM32 (ARM mode)**, vì mọi lệnh dài cố định 4 byte và `PC` luôn đi trước lệnh hiện tại đúng **8 byte (2 lệnh)** do đường ống 3 tầng truyền thống, trình biên dịch Keil không cần cả mảng con trỏ trong `.rodata` mà **cộng thẳng `R0 * 4` vào thanh ghi `PC`** để nhảy rơi vào một dãy các lệnh `B label`:

```asm
; Keil ARM mode -O3 (case 0..4)
    CMP     R0, #5                  ; So sánh không dấu R0 < 5 ?
    ADDCC   PC, PC, R0, LSL #2      ; Nếu R0 < 5 (Carry Clear): PC = (addr + 8) + R0 * 4!
    B       default_case            ; Thực thi nếu R0 >= 5 (nằm tại addr + 4)
    B       case_0                  ; Nằm tại addr + 8  (R0 = 0)
    B       case_1                  ; Nằm tại addr + 12 (R0 = 1)
    B       case_2                  ; Nằm tại addr + 16 (R0 = 2)
    B       case_3                  ; Nằm tại addr + 20 (R0 = 3)
    B       case_4                  ; Nằm tại addr + 24 (R0 = 4)
```

*(Trong chế độ **Thumb-2**, ARMv7 bổ sung hai lệnh bảng nhảy chuyên dụng cực gọn là **`TBB [PC, Rn]`** — Table Branch Byte — và **`TBH [PC, Rn, LSL #1]`** — Table Branch Halfword, đọc độ lệch 8/16-bit nhân đôi rồi cộng vào `PC`, hoặc trên Thumb cũ gọi hàm trợ giúp `__ARM_common_switch8_thumb` dùng `LR` làm con trỏ tới bảng đặt ngay sau lệnh `BL`!).*

Còn trên **ARM64**, `PC` không ghi trực tiếp được, nên GCC/Clang tận dụng việc mọi lệnh ARM64 đều chia hết cho 4 để nén bảng độ lệch thành **mảng byte có dấu (`int8_t`)** khi các nhánh nằm gần nhau (với độ lệch $\times 4$ phủ được $\pm 512$ byte mã máy!):

```asm
; GCC ARM64 -O3: Bảng độ lệch 1-byte nhân 4!
    sub     w0, w0, #1
    cmp     w0, #21
    b.hi    .L_default
    adrp    x1, .L_byte_table
    add     x1, x1, :lo12:.L_byte_table
    ldrsb   w1, [x1, x0, uxtw]      ; Đọc 1 byte có dấu (-128..+127) từ bảng!
    adr     x2, .L_base_label
    add     x1, x2, x1, sxtb #2     ; Nhân 4 (dịch trái 2 bit) rồi cộng vào nhãn nền
    br      x1                      ; Branch Register: nhảy tới địa chỉ đích!
```

### Nhận diện `fall-through` (Thiếu `break;`)

Trong mã nguồn C, nếu lập trình viên cố ý (hoặc vô tình!) quên `break;` cuối `case 1:`, luồng thực thi sẽ rơi thẳng xuống `case 2:`. Ở tầng hợp ngữ, dấu hiệu cực kỳ trực quan: các nhánh `case` bình thường đều kết thúc bằng lệnh **`JMP .L_switch_end`** (hoặc `RET` nếu có `return`), còn nhánh `fall-through` **không hề có lệnh `JMP` ở cuối** mà chảy thẳng xuống địa chỉ nhãn của `case` kế tiếp!

---

:::concept Giải nghĩa Kỹ thuật: Mẹo Kiểm tra Khoảng bằng 1 Lệnh So sánh Không dấu (`SUB + CMP + JA`)
Hãy quan sát kỹ hai dòng lệnh xuất hiện dày đặc trong hầu hết mọi bảng nhảy `switch` lẫn các hàm kiểm tra ký tự (như `isdigit(c)` kiểm tra `'0' <= c && c <= '9'`):

```nasm
; Mã nguồn C: if (x >= 10 && x <= 17) goto in_range;
    sub     eax, 10         ; Biến đổi t = (unsigned)(x - 10)
    cmp     eax, 7          ; 7 = (17 - 10)
    jbe     in_range        ; Nhảy nếu t <= 7 (KHÔNG DẤU!)
```

Tại sao chỉ cần **1 phép so sánh** thay vì 2 phép (`x >= 10` VÀ `x <= 17`)? Bí mật nằm ở **phép bọc số học bù 2 không dấu (*unsigned wrap-around*)**:
- Nếu $10 \le x \le 17$: hiệu $t = x - 10$ nằm gọn trong $[0, 7] \Rightarrow$ điều kiện không dấu $t \le 7$ là **ĐÚNG**.
- Nếu $x > 17$: hiệu $t = x - 10 \ge 8 \Rightarrow$ $t \le 7$ là **SAI**.
- **Điều kỳ diệu khi $x < 10$ (kể cả số âm như $x = -5$ hay $x = 9$)**: Trong số học không dấu 32-bit, $9 - 10 = -1$ mang mẫu bit `0xFFFFFFFF` $= 4\,294\,967\,295 \gg 7$! Mọi giá trị nhỏ hơn cận dưới $10$ đều bị "bắn vòng" lên dải số khổng lồ gần $2^{32}$, nên **tự động bị phép so sánh không dấu `CMP + JBE/JA` loại bỏ luôn cùng lúc với các giá trị vượt cận trên!**

*Quy tắc giải mã ngược tức thì*: Hễ thấy mẫu **`LEA/SUB reg, -A` (hoặc `SUB reg, A`) $\rightarrow$ `CMP reg, B` $\rightarrow$ `JBE` / `JA`**, hãy dịch ngược ngay lập tức thành khoảng kín:
$$A \le x \le A + B$$
Ví dụ: `sub al, 0x30; cmp al, 9; jbe .L_is_digit` chính là **`'0' <= c && c <= '9'`** (`0x30` là mã ASCII của `'0'`, `0x30 + 9 = 0x39` là `'9'`); còn `add eax, -0x41; cmp eax, 25; jbe .L_is_upper` chính là **`'A' <= c && c <= 'Z'`**!
:::

---

## 3.5. Phép chia & Modulo Hằng số: Giải mã "Số Ma thuật" (*Magic Numbers*)

Trong toàn bộ tập lệnh số nguyên của CPU, **phép chia (`DIV`/`IDIV` trên x86, `SDIV`/`UDIV` trên ARM64)** là lệnh chậm chạp nhất — tiêu tốn từ 15 đến hơn 60 chu kỳ xung nhịp (thậm chí trên một số vi điều khiển ARM cũ còn không có mạch chia phần cứng!). Vì thế, bất cứ khi nào số chia $d$ là một **hằng số biết trước lúc biên dịch** (như `x / 2`, `x / 9`, `x / 10`, `x % 60`), trình biên dịch ở `-O2`/`-O3` đều áp dụng phép **giảm bậc sức mạnh (*Strength Reduction*)**: loại bỏ hoàn toàn lệnh chia và thay bằng **dịch bit** hoặc **nhân với nghịch đảo hằng số (*Magic Number*)**.

### 3.5.1. Chia cho Lũy thừa của 2 ($2^n$): Tại sao Số có dấu cần Bù Thiên vị (*Bias Correction*)?

Với **số nguyên không dấu (`unsigned`)**, chia cho $2^n$ đơn giản là một lệnh **dịch phải logic (`SHR`)**: `x / 8` $\equiv$ `shr eax, 3`. (Còn `x % 8` đơn giản là phép mặt nạ bit **`and eax, 7`**!).

Nhưng với **số nguyên có dấu (`signed int`)**, dùng lệnh **dịch phải số học (`SAR` — giữ nguyên bit dấu)** trực tiếp sẽ cho **KẾT QUẢ SAI với số âm lẻ!** Hãy kiểm chứng theo chuẩn làm tròn về 0 (*truncation toward zero*) của C/C++:
- $-5 / 2 = -2.5 \rightarrow$ phải ra **`-2`**. Nhưng biểu diễn bù 2 của `-5` (8-bit) là `11111011b`; khi `SAR` sang phải 1 bit ra `11111101b` = **`-3`** (làm tròn xuống $-\infty$, lệch đi 1 đơn vị!).
- $-1 / 2 = -0.5 \rightarrow$ phải ra **`0`**. Nhưng `-1` là `11111111b`; `SAR 1` vẫn ra `11111111b` = **`-1`**!

**Giải pháp toán học của trình biên dịch**: Trước khi thực hiện `SAR reg, n` để chia có dấu cho $2^n$, nếu số bị chia $x < 0$, ta phải **cộng thêm lượng thiên vị *(bias)* bằng $2^n - 1$** (còn nếu $x \ge 0$ thì cộng `0`). Thử lại: với $x = -5$ và $d = 2$ ($2^1 - 1 = 1$), $(-5 + 1) \gg 1 = -4 \gg 1 = -2$ — chính xác tuyệt đối!

Hãy xem ba biến thể hợp ngữ kinh điển mà GCC và MSVC phát ra cho `x / 2` và `x / 4` (kiểu `int` có dấu):

```nasm
; === 1. GCC x86-64 (-O2): signed x / 2 ===
    mov     eax, edi
    shr     eax, 31         ; Cô lập bit dấu: 1 nếu x < 0, 0 nếu x >= 0
    add     eax, edi        ; x + (x < 0 ? 1 : 0)
    sar     eax, 1          ; Dịch phải số học 1 bit => chính xác x / 2!
    ret

; === 2. MSVC x86/x64: signed x / 2 (dùng CDQ) ===
    mov     eax, ecx
    cdq                     ; EDX = 0xFFFFFFFF (-1) nếu x < 0; ngược lại 0
    sub     eax, edx        ; x - (-1) == x + 1 nếu âm; x - 0 nếu dương!
    sar     eax, 1
    ret

; === 3. MSVC x86/x64: signed x / 4 (bù 2^2 - 1 = 3) ===
    mov     eax, ecx
    cdq                     ; EDX = -1 nếu âm, 0 nếu dương
    and     edx, 3          ; EDX = 3 nếu âm, 0 nếu dương!
    add     eax, edx        ; x + (x < 0 ? 3 : 0)
    sar     eax, 2
    ret

; === 4. GCC x86-64 (-O2): signed x / 4 (dùng CMOVNS không rẽ nhánh) ===
    lea     eax, [rdi+3]    ; Tính trước x + 3
    test    edi, edi
    cmovns  eax, edi        ; Nếu không âm (Sign Flag = 0), lấy lại x nguyên bản
    sar     eax, 2
    ret
```

*Dấu hiệu vàng cho người dịch ngược*: Hễ thấy mẫu **`CDQ; AND EDX, (2^n - 1); ADD EAX, EDX; SAR EAX, n`** (hoặc chuỗi `SHR 31; ADD; SAR 1` / `LEA [r+3]; TEST; CMOVNS; SAR 2`), đó là bằng chứng 100% mã gốc đang thực hiện phép **chia có dấu `x / 2^n`** — đôi khi các bản decompiler cũ (như Hex-Rays đời trước) dịch nhầm ra công thức kỳ quái `((signed int)v14 - HIDWORD(v14)) >> 1`, bạn có thể đọc thẳng nó là `v14 / 2`!

### 3.5.2. Chia cho Hằng số Bất kỳ (9, 10, 3, 100...) bằng Nhân Nghịch đảo (*Magic Numbers*)

Nếu số chia không phải lũy thừa của 2 (ví dụ `int f(int a) { return a / 9; }`), làm sao tránh lệnh `IDIV`?

Ý tưởng toán học cực kỳ thanh lịch: thay phép chia $\frac{x}{d}$ bằng phép nhân với một phân số có mẫu số là lũy thừa của 2 ($2^{32+s}$ cho 32-bit, hoặc $2^{64+s}$ cho 64-bit):

$$\frac{x}{d} = x \cdot \frac{1}{d} \approx x \cdot \frac{M}{2^{32+s}} = \frac{(x \cdot M) \gg 32}{2^s}$$

Điểm khiến người mới dịch ngược "đứng hình" nhất là **phép chia cho $2^{32}$ bị ẩn hoàn toàn**! Trên x86, lệnh nhân mở rộng 1 toán hạng `IMUL ecx` (hoặc `MUL ecx`) nhân `EAX` với `ECX` và ghi tích 64-bit vào cặp thanh ghi **`EDX:EAX`**:
- 32 bit thấp nằm trong `EAX` bị **vứt bỏ hoàn toàn**.
- 32 bit cao nằm trong **`EDX`** chính là giá trị của $\lfloor (x \cdot M) / 2^{32} \rfloor$!

Hãy giải phẫu hai ví dụ thực tế từ RE4B:

**Ví dụ 1: `int div9(int a) { return a / 9; }` (MSVC `/Ox` & GCC `-O2`)**

```nasm
div9:
    mov     ecx, edi
    mov     eax, 0x38E38E39     ; Magic Number M = 954,437,177
    imul    ecx                 ; Tích có dấu 64-bit EDX:EAX = a * 954,437,177
                                ; => EDX chính là (a * M) / 2^32 (phép chia 2^32 ẩn!)
    sar     edx, 1              ; Dịch phải thêm s = 1 bit => tổng chia 2^(32+1) = 2^33
    mov     eax, edx            ; Chuẩn bị hiệu chỉnh dấu cho số âm:
    shr     eax, 31             ; EAX = 1 nếu thương âm (bit dấu của EDX là 1), 0 nếu dương
    add     eax, edx            ; Cộng thêm 1 nếu âm để làm tròn về 0!
    ret
```

Kiểm tra ngược bằng toán học:

$$d = \frac{2^{32 + s}}{M} = \frac{2^{33}}{954\,437\,177} = \frac{8\,589\,934\,592}{954\,437\,177} = 8.9999999968\ldots \approx 9$$

**Ví dụ 2: `int div10(int a) { return a / 10; }` (GCC `-O2`)**

```nasm
div10:
    mov     eax, edi
    mov     edx, 0x66666667     ; Magic Number M = 1,717,986,919
    sar     edi, 31             ; Cô lập dấu gốc của a: -1 (0xFFFFFFFF) nếu âm, 0 nếu dương
    imul    edx                 ; EDX = (a * 1,717,986,919) >> 32
    sar     edx, 2              ; Dịch phải thêm s = 2 bit => tổng chia 2^(32+2) = 2^34
    sub     edx, edi            ; Trừ (-1) == cộng 1 nếu âm!
    mov     eax, edx
    ret
```

Kiểm tra ngược:

$$d = \frac{2^{32 + 2}}{1\,717\,986\,919} = \frac{17\,179\,869\,184}{1\,717\,986\,919} = 9.9999999988\ldots \approx 10$$

**Ví dụ 3: Phép lấy dư `int mod10(int a) { return a % 10; }` trên x86-64 và ARM64**

Để tính `a % 10`, trình biên dịch **không gọi `IDIV`**, mà áp dụng đẳng thức $a \bmod d = a - (a / d) \cdot d$:

```nasm
; GCC x86-64 (-O2): int mod10(int a) { return a % 10; }
mod10:
    movsxd  rax, edi            ; Mở rộng dấu a lên 64-bit để nhân 2 toán hạng không cần EDX:EAX!
    imul    rax, rax, 0x66666667; RAX = a * 1,717,986,919
    sar     rax, 34             ; Dịch phải thẳng 32 + 2 = 34 bit!
    mov     edx, edi
    sar     edx, 31
    sub     eax, edx            ; EAX = q = a / 10 (đã hiệu chỉnh dấu)
    lea     edx, [rax + rax*4]  ; Mẹo nhân 5 bằng 1 lệnh LEA: edx = q * 5
    add     edx, edx            ; edx = q * 10
    mov     eax, edi
    sub     eax, edx            ; EAX = a - (q * 10) = a % 10!
    ret
```

```asm
; GCC/Clang ARM64 (-O2): uint32_t udiv10(uint32_t x) { return x / 10; }
udiv10:
    mov     w1, #0xCCCD         ; Nạp hằng số ma thuật 32-bit M = 0xCCCCCCCD = 3,435,973,837
    movk    w1, #0xCCCC, lsl #16
    umull   x0, w0, w1          ; Nhân không dấu 32x32 -> 64-bit vào X0!
    lsr     x0, x0, #35         ; Chia cho 2^35 => 2^35 / 3,435,973,837 = 10.00000000...
    ret
```

*(Với số nguyên 64-bit, ARM64 dùng cặp lệnh **`SMULH`** — Signed Multiply High — hoặc **`UMULH`** — Unsigned Multiply High — lấy trực tiếp 64 bit cao của tích 128-bit mà không cần hai thanh ghi như x86!).*

---

:::concept Giải nghĩa Kỹ thuật: Công thức 5 Giây Giải mã mọi "Số Ma thuật" (Magic Numbers)
Mỗi khi mở disassembly gặp một lệnh nhân với hằng số hex trông rất "đều đặn kỳ lạ" (như `0x55555556`, `0x66666667`, `0x38E38E39`, `0xCCCCCCCD`, `0x51EB851F`, `0x10624DD3`), đừng hoảng hốt tưởng đó là thuật toán băm hay mật mã học — **hãy lập tức kiểm tra xem nó có phải là phép chia hằng số không** theo 3 bước sau:

1. **Bước 1 — Xác định Magic Number $M$ và độ dịch tổng $K$**:
   - Nếu nhân 32-bit bằng `IMUL r32`/`MUL r32` rồi lấy nửa cao `EDX` và dịch phải thêm $s$ bit (`SAR/SHR edx, s`), tổng số bit dịch là **$K = 32 + s$** (nếu không có lệnh dịch thêm sau `IMUL` thì $s = 0 \Rightarrow K = 32$).
   - Nếu nhân 64-bit (hoặc mở rộng 32 lên 64 trên x86-64 / `UMULL` trên ARM64) rồi dịch phải `SAR/LSR reg, K`, dùng trực tiếp $K$.
   - *Lưu ý trường hợp cộng bổ sung (`ADD EDX, original_x` trước khi dịch phải)*: Đây là dạng *Add-and-Shift* của Henry Warren (*Hacker's Delight* Chương 10) khi $M$ vượt quá $2^{31}-1$ (số có dấu) hoặc $2^{32}-1$ (số không dấu) — giá trị hiệu dụng thực sự là $M_{\text{eff}} = M + 2^{32}$ (hoặc $M$ mang dấu âm được cộng lại $2^{32}$)!
2. **Bước 2 — Tính thương $d \approx 2^K / M$**:
   - Bấm máy tính (hoặc nhẩm nhanh): kết quả sẽ cực kỳ sát một số nguyên đẹp (sai số cỡ $10^{-9}$) — đó chính là **số chia hằng số $d$** trong mã nguồn C!
3. **Bước 3 — Bảng tra nhanh 10 Magic Numbers phổ biến nhất thực chiến (32-bit)**:

| Hằng số Hex ($M$) | Kiểu | Dịch thêm ($s$) | Tổng $2^K$ | Phép toán gốc |
| :--- | :--- | :---: | :---: | :--- |
| `0x55555556` | Signed (`int`) | `0` | $2^{32}$ | **`x / 3`** |
| `0xAAAAAAAB` | Unsigned (`uint`) | `1` | $2^{33}$ | **`x / 3`** |
| `0x66666667` | Signed (`int`) | `1` | $2^{33}$ | **`x / 5`** |
| `0x66666667` | Signed (`int`) | `2` | $2^{34}$ | **`x / 10`** |
| `0xCCCCCCCD` | Unsigned (`uint`) | `2` / `3` | $2^{34}$ / $2^{35}$ | **`x / 5`** / **`x / 10`** |
| `0x92492493` *(+add)* | Signed (`int`) | `2` | $2^{34}$ | **`x / 7`** |
| `0x38E38E39` | Signed (`int`) | `1` | $2^{33}$ | **`x / 9`** |
| `0x51EB851F` | Signed (`int`) | `5` | $2^{37}$ | **`x / 100`** |
| `0x10624DD3` | Signed (`int`) | `6` | $2^{38}$ | **`x / 1000`** |
| `0x88888889` *(+add)* | Signed (`int`) | `5` | $2^{37}$ | **`x / 60`** *(giây $\rightarrow$ phút!)* |

Nếu sau khi tính được thương $q = x / d$, bạn thấy ngay tiếp theo là cụm **`IMUL`/`LEA` nhân $q$ với chính số $d$ đó rồi lấy $x - q \cdot d$**, bạn khẳng định ngay 100% mã nguồn là phép lấy dư **`x % d`**!
:::

---

:::modern2026 Luồng Điều khiển, Bảng nhảy & Chia Hằng số năm 2026: Nguyên lý Bất biến, Lớp Giáp Chống Khai thác Mới | status=valid
Mọi nguyên lý trong Chương 3 — từ phân biệt nhảy có dấu/không dấu, `CMOV`/`CSEL` không rẽ nhánh, đảo ngược vòng lặp (*loop inversion*), ba chiến lược `switch/case`, cho tới thuật toán nhân nghịch đảo *Magic Numbers* (Granlund–Montgomery 1994 & *Hacker's Delight*) — đều **còn nguyên giá trị cốt lõi 100% trong năm 2026** trên GCC 14/15, Clang/LLVM 19/20 và MSVC 2022+.

Bốn diễn biến quan trọng từ thực tế biên dịch năm 2026 mà người dịch ngược cần bổ sung vào khung nhận diện:

1. **Tác động của lỗ hổng Spectre v2 & Bảo vệ Nhảy Gián tiếp (`CET` / `BTI`) lên Bảng nhảy `switch`**:
   - Nhảy gián tiếp `jmp rax` trong Jump Table từng là đích tấn công trực tiếp của khai thác kênh kề **Spectre v2** (và kỹ thuật JOP — *Jump-Oriented Programming*).
   - Vì vậy, trong nhân hệ điều hành và nhị phân biên dịch với cờ bảo mật hiện đại (`-mindirect-branch=thunk` / `-fcf-protection=full` / `-mbranch-protection=standard`), bạn sẽ thấy: (a) mỗi nhánh `case` đích của bảng nhảy bắt đầu bằng lệnh đánh dấu **`ENDBR64`** (x86-64 Intel CET) hoặc **`BTI j`** (ARM64 Branch Target Identification); (b) lệnh `jmp rax` đôi khi bị thay bằng lời gọi tới **Retpoline** (`jmp __x86_indirect_thunk_rax`) hoặc trình biên dịch chủ động hạ ngưỡng để ưu tiên **Binary Search Tree** nhiều hơn nhằm tránh hẳn nhảy gián tiếp khi mật độ không quá lớn.
2. **Tự động hóa giải mã Magic Numbers & Switch trong Decompiler 2026**:
   - Ghidra 11+, IDA Pro 9 (Hex-Rays) và Binary Ninja hiện đã xử lý hầu hết phép chia hằng số chuẩn và bảng nhảy tương đối PIC khá tốt. Tuy nhiên, khi gặp phép chia **64-bit kết hợp dịch bit đa bước**, phép **kiểm tra chia hết nhanh** *(exact divisibility check* dạng `x * 0xAAAAAAAB <= 0x55555555` để kiểm tra `x % 3 == 0` mà không cần tính thương!), hay bảng nhảy 1-byte nén trên ARM64, bộ dịch ngược vẫn thường trả về biểu thức dịch bit rối rắm — hiểu công thức $2^K / M$ giúp bạn đọc xuyên qua ngay lập tức.
3. **So sánh Điều kiện Chuỗi (`CCMP`) mở rộng từ ARM64 sang x86-64 (Intel APX)**:
   - Trên ARM64, biểu thức ghép nhiều điều kiện `if (a > 0 && b < 10)` thường được biên dịch không rẽ nhánh thành cặp **`CMP W0, #0` $\rightarrow$ `CCMP W1, #10, #4, GT` $\rightarrow$ `B.GE else_block`** (chỉ tốn 1 lệnh nhảy duy nhất!). Xu hướng này nay còn được Intel đưa sang x86-64 thông qua phần mở rộng **APX (`CCMP`/`CTEST`)**, làm mật độ các mẫu so sánh chuỗi ngày càng tăng trong nhị phân mới.
4. **Vector hóa vòng lặp (`Auto-Vectorization`)**:
   - Khi biên dịch vòng lặp số học với `-O3` trên GCC/Clang hiện đại, trình biên dịch thường tự tách vòng lặp thành 2–3 đoạn: vòng chính xử lý 4/8/16 phần tử song song bằng lệnh **SIMD (AVX2 / NEON)**, kèm theo một **vòng đuôi vô hướng (*scalar epilogue loop*)** xử lý vài phần tử lẻ còn sót lại. Nhờ nắm vững mẫu *loop inversion*, bạn dễ dàng nhận ra cả cụm mã dài 100 dòng thực chất chỉ là một vòng `for` 3 dòng đơn giản đã được trải vòng (*unroll*) và vector hóa!
:::

---

## Tổng kết Chương 3

Chương 3 đã trang bị bộ công cụ đọc hiểu toàn diện cho mọi cấu trúc điều khiển và tối ưu số học của trình biên dịch:
- **Kiểu dữ liệu ẩn sau lệnh nhảy**: `JG/JL` (`B.GT/B.LT`) khẳng định kiểu **có dấu**; `JA/JB` (`B.HI/B.LO`) khẳng định kiểu **không dấu**; và mẹo `SUB A; CMP B; JBE/JA` nén cả hai đầu kiểm tra khoảng $A \le x \le A+B$ vào một lệnh nhảy duy nhất.
- **Mã không rẽ nhánh**: `CMOVcc` (x86-64), `MOVcc`/`ADRcc` (ARM32), `CSEL`/`CNEG` (ARM64) và bộ ba `CDQ; XOR; SUB` (`abs`) loại bỏ hình phạt đoán sai nhánh.
- **Vòng lặp tối ưu**: *Loop Inversion* chuyển `for`/`while` thành `if (...) { do { ... } while (...); }` để chỉ còn 1 lệnh nhảy ngược ở đáy vòng.
- **Ba chiến lược `switch/case`**: Chuỗi `if-else` (kèm chuỗi `SUB` trừ dần của MSVC), cây tìm kiếm nhị phân $O(\log N)$, và **Jump Table $O(1)$** (bảng tương đối 32-bit PIC, bảng 2 tầng 8-bit của MSVC, `ADDCC PC` của ARM32, bảng byte nhân 4 của ARM64).
- **Chia hằng số không dùng `IDIV`**: Chia có dấu cho $2^n$ luôn kèm bù thiên vị $2^n - 1$; chia hằng số bất kỳ nhân với *Magic Number* $M$ và vứt nửa thấp 32/64-bit, dễ dàng giải mã ngược bằng công thức $d \approx 2^K / M$.

Ở **Chương 4**, ta sẽ khép lại nền tảng Phần I bằng việc mổ xẻ toàn bộ cấu trúc dữ liệu trong bộ nhớ: **Chuỗi C/UTF-16/UTF-8, `strlen` & `REPNE SCASB`, Mảng 1D/2D/3D (Row-Major), Căn chỉnh & Đệm `struct`, `union`, Thao tác Bit (`UBFX`/`BFI`), và Biến Toàn cục vs Cục bộ vs `static`**.
