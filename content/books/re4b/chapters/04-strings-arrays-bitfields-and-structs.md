# Chương 4: Chuỗi, Mảng Đa chiều, Bitfields, Struct & Union trong Mã máy

Trong ba chương đầu, ta đã nắm vững hàm, ngăn xếp, quy ước gọi hàm và các cấu trúc điều khiển luồng. Nhưng phần mềm thực tế xử lý dữ liệu phức tạp hơn nhiều so với những biến `int` rời rạc: văn bản đa ngôn ngữ, ma trận ảnh đa chiều, cấu trúc gói tin mạng đóng gói từng bit, các bản ghi cấu trúc lồng nhau và trạng thái tĩnh kéo dài xuyên suốt phiên chạy. Khi hạ xuống tầng mã máy, **mọi cấu trúc dữ liệu trừu tượng đó đều tan biến thành những dải byte liên tục trong RAM** — chỉ còn lại công thức tính địa chỉ, độ lệch hằng số (*offset*), kích thước bước nhảy (*stride*) và phép mặt nạ bit.

Chương này tổng hợp và mở rộng toàn bộ các mẫu cấu trúc dữ liệu cốt lõi của Phần I *Reverse Engineering for Beginners*, giúp bạn tái dựng chuẩn xác định nghĩa **chuỗi, mảng 1D/2D/3D, `struct`, `union`, bitfields và phạm vi biến** trực tiếp từ disassembly x86-64, ARM/ARM64 và MIPS.

---

## 4.1. Biểu diễn Chuỗi Ký tự trong Nhị phân: ASCIIZ · UTF-8 · UTF-16LE · Pascal

Tìm kiếm và phân tích chuỗi ký tự (*strings*) luôn là bước trinh sát đầu tiên khi dịch ngược bất kỳ tệp thực thi nào. Tuy nhiên, không phải mọi chuỗi đều có cùng định dạng byte trong bộ nhớ:

### 1. Chuỗi C cổ điển (ASCIIZ — Null-Terminated String)

Kế thừa từ máy PDP-7 thập niên 1970 (như Dennis Ritchie từng lý giải: byte `0x00` vốn dùng để đệm chẵn từ nhớ nên bị bỏ qua khi đọc luồng ký tự), chuỗi C chỉ là một dãy byte ASCII liên tiếp kết thúc bằng một byte không **`0x00`** (`'\0'`).
- **Ưu điểm**: Không giới hạn độ dài tối đa, không tốn header lưu độ dài.
- **Nhược điểm chí mạng**: Không thể chứa byte `0x00` bên trong; tính độ dài (`strlen`) tốn $O(n)$ phải duyệt từng byte; và quên byte kết thúc `0x00` là nguyên nhân kinh điển gây đọc tràn bộ nhớ (*out-of-bounds read*).

### 2. UTF-8 (Chuẩn Internet, Linux, macOS, Android & Ngôn ngữ Hiện đại)

Cần phân biệt rạch ròi: **Unicode** là bảng mã gán số thứ tự (*code point*) cho mọi ký tự nhân loại, còn **UTF-8** và **UTF-16LE** là **phương thức mã hóa** các số đó thành byte.
- **UTF-8** mã hóa mọi ký tự ASCII (`0x00`–`0x7F`) thành **đúng 1 byte giống hệt ASCII**, còn ký tự ngoài ASCII (như tiếng Việt có dấu, ký hiệu Euro `€`, tiếng Nga, Hán tự, Emoji) được mã hóa thành **2 đến 4 byte** mà mọi byte thành phần đều có bit cao nhất bằng `1` (`>= 0x80`).
- Vì byte `0x00` **không bao giờ xuất hiện** giữa chuỗi UTF-8, toàn bộ các hàm chuẩn C (`strlen`, `strcpy`, `strcmp`) vẫn làm việc trơn tru với chuỗi UTF-8! (Một số tệp văn bản có thể mở đầu bằng 3 byte **BOM — Byte Order Mark**: `EF BB BF`).

### 3. UTF-16LE ("Wide String" — Chuẩn Win32 `-W` & Nhân Windows NT)

Trên hệ điều hành Windows, gần như toàn bộ API hệ thống có hai phiên bản: hậu tố **`-A`** (*ANSI* 1 byte) và hậu tố **`-W`** (*Wide* — **UTF-16LE**, kiểu `wchar_t` rộng 2 byte). Bản thân nhân Windows (`ntoskrnl.exe`) và các hàm `-A` nội bộ đều chuyển đổi sang **UTF-16LE** trước khi xử lý.

Trong trình xem hex (hoặc cửa sổ Strings của IDA/Ghidra), chuỗi UTF-16LE chứa ký tự Latinh mang **dấu ấn thị giác không thể nhầm lẫn**: mỗi ký tự ASCII nằm xen kẽ với một byte `0x00` và kết thúc bằng **2 byte không `00 00`**:

```
Chuỗi C (ASCII/UTF-8):  48 65 6C 6C 6F 00                ("Hello\0")
Chuỗi UTF-16LE (L"..."): 48 00 65 00 6C 00 6C 00 6F 00 00 00
                         H  .  e  .  l  .  l  .  o  .  \0
```

*Ghi chú thú vị từ RE4B*: Với các ngôn ngữ thuộc bảng mã khác (như tiếng Nga/Cyrillic nằm ở vùng `U+0400..U+04FF`), các ký tự UTF-16LE sẽ xen kẽ với byte **`0x04`** thay vì `0x00`! Còn trong IDA Pro, chuỗi UTF-16LE được hiển thị dưới chỉ thị `unicode 0, <Hello, world!>`.

### 4. Chuỗi Có Độ dài Đi trước (*Length-Prefixed* — Pascal / Delphi / `UNICODE_STRING`)

Khác với C, **Pascal / Borland Delphi** đặt độ dài chuỗi (1 byte hoặc 4 byte) nằm **ngay phía trước** nội dung chuỗi:

```nasm
; Dấu vân tay nhị phân Borland Delphi: 4 byte độ dài đứng ngay trước ký tự đầu tiên
00518AC8  dd 19h                                ; Độ dài = 25 (0x19) ký tự
00518ACC  db 'Loading... , please wait.', 0     ; Con trỏ chuỗi trỏ vào 00518ACC!
```

Tương tự, nhân Windows dùng cấu trúc **`UNICODE_STRING`** (`uint16_t Length; uint16_t MaximumLength; wchar_t *Buffer;`) để vừa biết ngay độ dài trong $O(1)$, vừa tránh thảm họa quên ký tự `0x00` trong chế độ nhân!

---

## 4.2. Giải phẫu `strlen()` trong Mã máy: `MOVSX`/`MOVZX`, `NOT+ADD`, `REPNE SCASB` & ARM64

Hàm tính độ dài chuỗi `my_strlen` tuy chỉ dài 4 dòng C nhưng lại là bài học vàng về tối ưu vòng lặp con trỏ và các lệnh chuỗi phần cứng:

```c
size_t my_strlen(const char *str)
{
    const char *eos = str;
    while (*eos++) ;
    return (eos - str - 1);
}
```

### 1. Khi tắt tối ưu hóa (`-O0`): `MOVSX` (MSVC) vs `MOVZX` (GCC)

Ở chế độ không tối ưu, khi đọc 1 byte từ `[eax]` lên thanh ghi 32-bit để kiểm tra bằng 0:
- **MSVC** dùng **`MOVSX edx, byte ptr [eax]`** (*Move with Sign-Extend*) — mở rộng bit dấu từ bit 7 lên các bit 8..31 (ví dụ byte `0xFE` = `-2` thành `0xFFFFFFFE`), vì kiểu `char` mặc định trên x86 là **có dấu (*signed*)**.
- **GCC** thường dùng **`MOVZX eax, byte ptr [eax]`** (*Move with Zero-Extend*) — xóa sạch 24 bit cao về 0 (`0x000000FE`), tránh rác ở nửa trên thanh ghi và tránh hiện tượng *partial register stall*.

### 2. Mã tối ưu trên x86/x86-64: MSVC `/Ox` vs Mẹo `NOT + ADD` của GCC `-O3`

```nasm
; === MSVC (/Ox) — Siêu gọn 10 lệnh ===
_my_strlen PROC
    mov     edx, DWORD PTR [esp+4]      ; edx = str (lưu con trỏ gốc)
    mov     eax, edx                    ; eax = eos (con trỏ chạy)
$LL2@strlen:
    mov     cl, BYTE PTR [eax]          ; Đọc 1 byte *eos
    inc     eax                         ; eos++
    test    cl, cl                      ; Kiểm tra byte == 0 ?
    jne     SHORT $LL2@strlen           ; Nếu khác 0 thì lặp tiếp
    sub     eax, edx                    ; eax = eos - str
    dec     eax                         ; eax = eos - str - 1 (trừ byte '\0' đã bước qua)
    ret     0
_my_strlen ENDP
```

```nasm
; === GCC (-O3) — Tuyệt chiêu bù 2: NOT + ADD thay cho SUB + DEC! ===
my_strlen:
    mov     ecx, [esp+4]                ; ecx = str
    mov     eax, ecx                    ; eax = eos
.L_loop:
    movzx   edx, BYTE PTR [eax]         ; Đọc byte mở rộng 0 (tránh partial reg)
    add     eax, 1                      ; eos++
    test    dl, dl
    jnz     .L_loop
    not     ecx                         ; ~str == (-str) - 1 trong số học bù 2!
    add     eax, ecx                    ; eax = eos + (-str - 1) = eos - str - 1!
    ret
```

### 3. Thành ngữ `strlen` nội tuyến kinh điển của x86: `REPNE SCASB`

Khi bạn gọi hàm chuẩn `strlen(s)` trong MSVC (bật `/Oi` — *enable intrinsic functions*) hoặc GCC với cờ tối ưu kích thước `-Os`, trình biên dịch thường **nội tuyến hóa (inline)** toàn bộ lời gọi hàm thành chuỗi **6 lệnh không cần cả nhãn vòng lặp** bằng lệnh chuỗi phần cứng **`REPNE SCASB`** (*Repeat While Not Equal — Scan String Byte*):

```nasm
; === Thành ngữ strlen nội tuyến bằng REPNE SCASB (x86-64 Intel syntax) ===
; Giả sử RDI đang trỏ tới đầu chuỗi str (và cờ hướng DF = 0 theo ABI)
    xor     eax, eax            ; AL = 0x00 (byte đích cần tìm là ký tự kết thúc '\0')
    or      rcx, -1             ; RCX = 0xFFFFFFFFFFFFFFFF (-1, bộ đếm tối đa)
    repne   scasb               ; Quét [RDI] so với AL, tự tăng RDI và giảm RCX tới khi gặp '\0'!
    not     rcx                 ; Đảo bit RCX (xem giải thích toán học bên dưới!)
    dec     rcx                 ; RCX = độ dài chính xác của chuỗi (strlen)!
```

*(Đôi khi trình biên dịch thay 2 dòng cuối bằng `lea rax, [rcx+2]; neg rax` — vẫn ra đúng kết quả toán học tương đương!)*

### 4. `strlen` trên ARM64 (`LDRB` Post-Index + `CBNZ`)

```asm
; === GCC/Clang ARM64 (-O3): size_t my_strlen(const char *str) ===
; X0 = str
my_strlen:
    mov     x1, x0              ; X1 = eos = str
.L_loop:
    ldrb    w2, [x1], #1        ; Post-index: đọc 1 byte tại [X1] vào W2, RỒI tăng X1 += 1!
    cbnz    w2, .L_loop         ; Compare and Branch on Non-Zero: nếu W2 != 0 thì lặp (không cần CMP!)
    sub     x0, x1, x0          ; X0 = eos - str (64-bit)
    sub     x0, x0, #1          ; X0 = eos - str - 1
    ret
```

Nhìn cặp lệnh **`ldrb w2, [x1], #1` + `cbnz w2, .L_loop`** của ARM64: chỉ đúng **2 lệnh** cho toàn bộ thân vòng lặp — vừa đọc bộ nhớ, vừa tăng con trỏ, vừa kiểm tra bằng 0 và rẽ nhánh mà thậm chí **không chạm vào thanh ghi cờ `NZCV`**! *(Lưu ý kinh nghiệm thực chiến từ Dennis Yurichev: nếu thấy lệnh trừ cuối dùng `sub w0, w0, #1` 32-bit thay vì `x0`, đó là dấu hiệu lập trình viên viết nhầm kiểu trả về `int` thay vì `size_t` trên hệ thống 64-bit).*

---

:::concept Giải nghĩa Kỹ thuật: Chứng minh Toán học 2 Dòng của `REPNE SCASB` và `NOT + ADD`
Hai thành ngữ cực kỳ phổ biến trong nhị phân x86/x86-64 này đều dựa trên **cùng một đẳng thức bù 2 cơ bản**: với mọi số nguyên $x$, phép đảo toàn bộ bit (`NOT x` = $\sim x$) thỏa mãn:
$$\sim x = -x - 1$$

**1. Trong `strlen` của GCC (`not rcx; add rax, rcx`)**:
Sau vòng lặp, `rax` trỏ tới byte đứng **ngay sau** `'\0'` (tức `rax = str + L + 1`), còn `rcx = str`. Thực hiện `not rcx` cho ra `-str - 1`. Cộng vào `rax`:
$$\text{rax} + (\sim\text{rcx}) = (\text{str} + L + 1) + (-\text{str} - 1) = L$$
Vừa tính hiệu con trỏ, vừa trừ 1 chỉ bằng đúng 2 lệnh 1 chu kỳ!

**2. Trong `REPNE SCASB` (`mov rcx, -1; repne scasb; not rcx; dec rcx`)**:
Giả sử chuỗi có độ dài $L$ byte (ví dụ `"Hi\0"` có $L = 2$). Ban đầu `RCX = -1` (`0xFFFFFFFFFFFFFFFF`) và `AL = 0`.
- Lệnh `REPNE SCASB` so sánh `BYTE PTR [RDI]` với `AL`, tăng `RDI` thêm 1 và giảm `RCX` đi 1 **kể cả ở bước cuối cùng khi nó khớp byte `'\0'`**!
- Do đó vòng lặp chạy đúng **$L + 1$ lần** (`'H'`, `'i'`, và `'\0'`).
- Sau khi dừng, giá trị mới của thanh ghi là: $\text{RCX}' = -1 - (L + 1) = -(L + 2)$.
- Chạy `NOT RCX`: $\sim\text{RCX}' = -(-(L + 2)) - 1 = L + 1$.
- Chạy `DEC RCX`: $(L + 1) - 1 = L$ — **chính xác độ dài chuỗi!**

*(Mẹo dịch ngược tức thì: Bất cứ khi nào gặp cụm `xor eax, eax; or rcx, -1; repne scasb; not rcx; dec rcx`, hãy đọc thẳng nó là `len = strlen(rdi)` mà không cần tính lại nữa! Nếu là `repne scasw` với `xor eax, eax`, đó chính là `wcslen(rdi)` cho chuỗi UTF-16LE trên Windows!)*
:::

---

## 4.3. Mảng 1D, 2D, 3D: Tính Địa chỉ Hàng-Trước (*Row-Major*) & Tối ưu Bước nhảy

Ở tầng RAM vật lý, **bộ nhớ máy tính chỉ là một mảng 1 chiều phẳng khổng lồ các byte** — hoàn toàn không có khái niệm "bảng 2 chiều" hay "khối lập phương 3 chiều". Mảng đa chiều hoàn toàn là phép ánh xạ tuyến tính do trình biên dịch tính toán.

### 1. Mảng 1 chiều (1D) & Phát hiện Tràn Bộ đệm (*Stack Canary*)

Với mảng `int a[20];` đặt trên ngăn xếp, phần tử `a[i]` nằm tại địa chỉ $\text{Base} + i \times 4$. Trên x86-64, chế độ địa chỉ `SIB` tính gọn trong 1 lệnh: `mov eax, [rbp + rcx*4 - 0x50]`. Trên ARM64, lệnh nạp hỗ trợ dịch trái trực tiếp: `ldr w0, [x0, x1, lsl #2]`.

**Dấu vết bảo vệ Tràn bộ đệm (*Buffer Overflow Protection — Stack Canary*)**: Hễ một hàm khai báo mảng cục bộ trên ngăn xếp (đặc biệt mảng `char buf[N]`), trình biên dịch hiện đại mặc định chèn một giá trị bí mật ngẫu nhiên (*Stack Canary / Security Cookie*) kẹp ngay giữa mảng cục bộ và địa chỉ trả về:
- **Linux x86-64 (GCC/Clang `-fstack-protector`)**: Đầu hàm nạp `mov rax, qword ptr fs:[0x28]; mov [rbp-8], rax`; cuối hàm kiểm tra `mov rax, [rbp-8]; sub rax, qword ptr fs:[0x28]; jnz __stack_chk_fail`.
- **Windows x64 (MSVC `/GS`)**: Đầu hàm nạp `mov rax, qword ptr [__security_cookie]; xor rax, rsp; mov [rsp+...], rax`; cuối hàm XOR ngược lại rồi gọi `__security_check_cookie`.
- **ARM64 (Linux/Android)**: Đọc `__stack_chk_guard` qua `ADRP`/`LDR` (hoặc thanh ghi hệ thống `TPIDR_EL0`), so sánh trước `RET` và gọi `__stack_chk_fail`.

### 2. Mảng 2D và 3D: Công thức Hàng-Trước (*Row-Major Order*)

C và C++ lưu mảng đa chiều theo quy ước **Row-Major (hàng trước)**: các phần tử liên tiếp theo **chỉ số cuối cùng** nằm kề nhau liên tục trong bộ nhớ. Ví dụ mảng `char m[3][4]` gồm 3 hàng $\times$ 4 cột được trải phẳng thành 12 byte:

```
Offset:  0    1    2    3  |  4    5    6    7  |  8    9   10   11
Phần tử: [0][0][0][1][0][2][0][3] | [1][0][1][1][1][2][1][3] | [2][0][2][1][2][2][2][3]
         \_____ Hàng 0 ____/   \_____ Hàng 1 ____/   \_____ Hàng 2 ____/
```

Tổng quát cho mảng 3 chiều `T a[D1][D2][D3]`, địa chỉ phần tử `a[x][y][z]` là:

$$\text{Addr}(x, y, z) = \text{Base} + \text{sizeof}(T) \cdot \big((x \cdot D_2 + y) \cdot D_3 + z\big)$$

Hãy giải phẫu ví dụ kinh điển trong RE4B với mảng 3 chiều `int a[10][20][30];` (`sizeof(int) = 4`, $D_2 = 20$, $D_3 = 30$):

```c
int a[10][20][30];

void insert(int x, int y, int z, int value)
{
    a[x][y][z] = value;
}
```

Thay số vào công thức: $\text{Offset} = 4 \cdot (600x + 30y + z) = 2400x + 120y + 4z$. Hãy so sánh cách **MSVC x86**, **GCC x86-64** và **Clang ARM/Thumb-2** tính biểu thức này:

```nasm
; === 1. MSVC x86: Tính trực tiếp bằng IMUL ===
_insert PROC
    mov     eax, DWORD PTR [esp+8]      ; y
    imul    eax, 120                    ; 30 * 4 = 120 (bước nhảy 1 hàng!)
    mov     ecx, DWORD PTR [esp+4]      ; x
    imul    ecx, 2400                   ; 20 * 30 * 4 = 2400 (bước nhảy 1 mặt phẳng!)
    add     ecx, eax                    ; 2400*x + 120*y
    mov     eax, DWORD PTR [esp+12]     ; z
    mov     edx, DWORD PTR [esp+16]     ; value
    mov     DWORD PTR _a[ecx + eax*4], edx  ; a[x][y][z] = value
    ret
_insert ENDP
```

```nasm
; === 2. GCC x86-64 (-O2): Triệt tiêu IMUL cho 30*y bằng dịch bit + trừ! ===
; Ý tưởng: 30*y = (2*y) << 4 - (2*y) = 32*y - 2*y (hoặc 15*y = 16*y - y)
; Tham số: x=EDI, y=ESI, z=EDX, value=ECX
insert:
    movsxd  rdi, edi
    movsxd  rsi, esi
    movsxd  rdx, edx
    imul    rax, rdi, 600               ; 600 * x
    mov     r8, rsi
    sal     r8, 4                       ; 16 * y
    sub     r8, rsi                     ; 15 * y = 16*y - y
    lea     rsi, [rax + r8*2]           ; 600*x + 30*y (nhân đôi 15*y bằng scale *2 trong LEA!)
    add     rsi, rdx                    ; 600*x + 30*y + z
    lea     rax, [rip + a]
    mov     DWORD PTR [rax + rsi*4], ecx; Nhân 4 cuối cùng qua SIB scale *4!
    ret
```

```asm
; === 3. Clang/Xcode ARMv7 Thumb-2 (-O3): Xuất hiện lệnh RSB (Reverse Subtract)! ===
; Tính 15*y = (y << 4) - y:
; Trên ARM, toán hạng dịch (LSL #4) CHỈ gắn được vào toán hạng thứ 2!
; SUB R1, R1, R1, LSL #4 sẽ tính R1 - 16*R1 = -15*R1 (SAI dấu!)
; Do đó ARM có lệnh RSB (Reverse Subtract: op2 - op1):
    RSB     R1, R1, R1, LSL #4          ; R1 = (R1 << 4) - R1 = 16*y - y = 15*y!
```

### Quy tắc Tái dựng Kích thước Chiều Mảng từ Disassembly

Khi dịch ngược một mảng toàn cục hay mảng cấp phát trên heap mà không có mã nguồn, công thức tính chỉ số ở trên chính là "tờ khai kích thước" hoàn hảo:
- Thấy `[base + idx*4]` $\Rightarrow$ phần tử rộng **4 byte** (`int`/`float`).
- Thấy `offset = 2400*x + 120*y + 4*z` $\Rightarrow$ chia tất cả hệ số cho kích thước phần tử (`4`) được `600*x + 30*y + z`:
  - Chiều cuối $D_3 = \mathbf{30}$.
  - Chiều kế cuối $D_2 = 600 / 30 = \mathbf{20}$.
  - Chiều đầu $D_1$: xác định từ tổng kích thước vùng nhớ của mảng (`sizeof(a) / 2400`) hoặc cận kiểm tra trong vòng lặp (`cmp x, 10`)!
- *Cạm bẫy cần nhớ*: Trong mã máy, truy cập `a[x][y]` của mảng 2D `char a[3][4]` **hoàn toàn đồng nhất** với truy cập `a_flat[x*4 + y]` của mảng 1D `char a_flat[12]`!

---

## 4.4. Cấu trúc `struct`: Căn chỉnh (*Alignment*), Đệm (*Padding*) & `#pragma pack`

Trong mã nguồn C, `struct` gom nhiều trường khác kiểu lại với nhau. Nhưng khi đặt vào RAM, trình biên dịch **không xếp chúng sát rạt nhau một cách máy móc**, mà tuân theo **Luật Căn chỉnh Tự nhiên (*Natural Alignment*)** để CPU truy xuất dữ liệu hiệu quả nhất qua bus bộ nhớ và đường cache (*cache line*).

### Hai Luật Thép của Bố cục `struct` (x86-64, ARM64, MIPS)

1. **Căn chỉnh từng trường**: Một trường kiểu cơ bản có kích thước $k$ byte (`char`=1, `short`=2, `int`/`float`=4, `long long`/`double`/con trỏ 64-bit=8) phải bắt đầu tại một **độ lệch (offset) chia hết cho $k$**. Nếu vị trí hiện tại chưa chia hết cho $k$, trình biên dịch tự động chèn các **byte đệm vô nghĩa (*padding bytes*)** vào giữa.
2. **Căn chỉnh đuôi (*Tail Padding*)**: Tổng `sizeof(struct)` bắt buộc phải **chia hết cho giá trị căn chỉnh lớn nhất** của tất cả các trường bên trong (để khi tạo một **mảng các `struct`**, mọi phần tử kế tiếp vẫn giữ nguyên căn chỉnh hợp lệ!).

### Giải phẫu Ví dụ `struct s` từ RE4B: 16 byte vs 12 byte vs 10 byte

```c
// Khai báo gốc trong RE4B: thứ tự xen kẽ char / int
struct s {
    char a;     // 1 byte
    int  b;     // 4 byte
    char c;     // 1 byte
    int  d;     // 4 byte
};
```

Dù tổng dữ liệu thực chỉ là $1 + 4 + 1 + 4 = 10$ byte, kích thước thực tế **`sizeof(struct s)` là 16 byte** (lãng phí tới 6 byte đệm — tức 37.5% bộ nhớ!):

```
Bố cục mặc định (align = 4, sizeof = 16 byte):
Offset:  0    1   2   3    4   5   6   7    8    9  10  11   12  13  14  15
       +----+---+---+---+----+---+---+---+----+---+---+---+----+---+---+---+
       | a  |  padding  |       b        | c  |  padding  |       d        |
       +----+---+---+---+----+---+---+---+----+---+---+---+----+---+---+---+
       ^0               ^4               ^8               ^12

Nếu lập trình viên sắp xếp trường từ LỚN xuống NHỎ (int b, d; char a, c;):
Offset:  0   1   2   3    4   5   6   7    8    9   10  11
       +----+---+---+---+----+---+---+---+----+----+---+---+
       |       b        |       d        | a  | c  |  pad  |  ==> sizeof = 12 byte!
       +----+---+---+---+----+---+---+---+----+----+---+---+

Nếu ép đóng gói 1-byte bằng #pragma pack(1) / /Zp1 / __attribute__((packed)):
Offset:  0    1   2   3   4    5    6   7   8   9
       +----+----+---+---+---+----+----+---+---+---+
       | a  |       b        | c  |       d        |          ==> sizeof = 10 byte!
       +----+----+---+---+---+----+----+---+---+---+
```

**Dấu ấn dịch ngược của `#pragma pack(1)`**:
- Bình thường khi mở disassembly bạn thấy các truy cập `mov eax, [rcx+4]` (offset chẵn chia hết cho 4) hay `mov rax, [rcx+8]` (chia hết cho 8).
- Nếu bạn đột nhiên thấy lệnh đọc 32-bit tại một **độ lệch lẻ** như **`mov eax, [rcx+1]`** và **`mov edx, [rcx+6]`** (như trong ví dụ biên dịch với `/Zp1` của RE4B), đó là dấu hiệu chắc chắn 100% cấu trúc đó được khai báo **`#pragma pack(1)`** (rất phổ biến ở tiêu đề định dạng tệp PE/ELF/ZIP, gói tin mạng TCP/IP, hay cấu trúc phần cứng như `SYSTEMTIME` của Windows thông qua `pshpack1.h`)!
- Ngoài ra, khi truyền `struct s` đóng gói 10 byte theo giá trị, MSVC sao chép nó bằng đúng **3 cặp lệnh `MOV`** (4 byte + 4 byte + 2 byte) thay vì gọi `memcpy` — một dấu hiệu điển hình của **truyền/sao chép struct ngắn nội tuyến** (*inline struct copy*).

### Cách phân biệt `struct` với Mảng 1D trong Disassembly

| Đặc điểm quan sát trong Disassembly | Khả năng cao là **Mảng (`T arr[N]`)** | Khả năng cao là **Cấu trúc (`struct S`)** |
| :--- | :--- | :--- |
| **Cách đánh địa chỉ** | Biến thiên theo chỉ số vòng lặp: `[rbx + rcx*4]` | Độ lệch hằng số cố định: `[rbx]`, `[rbx+4]`, `[rbx+8]`, `[rbx+0x10]` |
| **Kích thước toán hạng** | Đồng nhất 1 kích thước tại mọi truy cập (toàn `DWORD` hoặc toàn `QWORD`) | **Hỗn hợp nhiều kích thước**: `BYTE` ở `+0`, `DWORD` ở `+4`, `QWORD` (con trỏ) ở `+8`, `XMM` (double) ở `+16` |
| **Khoảng trống bị bỏ qua** | Không có khoảng trống vô cớ giữa các chỉ số liên tiếp | Thường thấy "lỗ hổng" 1–7 byte không bao giờ bị đọc/ghi (chính là **padding bytes**!) |

---

## 4.5. `union` & Nghệ thuật Ép kiểu Cấp Bit (*Type Punning*)

Nếu `struct` đặt các trường **nối tiếp nhau** ở các offset tăng dần, thì **`union`** đặt tất cả các trường **chồng khít lên nhau tại cùng một địa chỉ `offset = 0`**! Kích thước của `union` bằng kích thước trường lớn nhất (làm tròn theo căn chỉnh).

### Bản chất `union` ở tầng mã máy: Không có dấu vết phần cứng!

Ở tầng mã máy, không hề có cờ phân biệt trường nào đang "hoạt động" trong một `union` thuần túy của C — trình biên dịch chỉ đơn giản **nạp hoặc ghi cùng một ô nhớ (hoặc thanh ghi) bằng các lệnh thuộc hai kiểu dữ liệu khác nhau** (số nguyên vs dấu phẩy động, hay 1 `uint64_t` vs 2 `uint32_t` như `LARGE_INTEGER` của Windows).

Hãy xem ví dụ tính **Machine Epsilon** ($2^{-52} \approx 2.22 \times 10^{-16}$ cho `double`) trong RE4B:

```c
#include <stdint.h>

double calc_machine_epsilon(double start)
{
    union {
        double   d;
        uint64_t u;
    } v;
    v.d = start;
    v.u++;              // Cộng 1 vào phần định trị (LSB của biểu diễn IEEE 754)!
    return v.d - start; // Hiệu giữa số thực kế tiếp và số ban đầu = machine epsilon!
}
```

Khi biên dịch bằng GCC/Clang tối ưu `-O3` trên **x86-64** và **ARM64**, `union` thậm chí **không tốn một byte ngăn xếp nào** — toàn bộ phép ép kiểu cấp bit diễn ra thẳng giữa tập thanh ghi số thực và tập thanh ghi số nguyên:

```nasm
; === GCC/Clang x86-64 (-O3): Type punning thuần trên thanh ghi! ===
; Tham số start trong XMM0
calc_machine_epsilon:
    movq    rax, xmm0           ; Chép nguyên 64 bit thô từ XMM0 sang GPR RAX (không chuyển đổi!)
    add     rax, 1              ; Cộng nguyên 1 vào mẫu bit IEEE 754
    movq    xmm1, rax           ; Chép ngược 64 bit thô sang XMM1
    subsd   xmm1, xmm0          ; Phép trừ dấu phẩy động 64-bit: v.d - start
    movapd  xmm0, xmm1
    ret
```

```asm
; === GCC/Clang ARM64 (-O3): Dùng FMOV chuyển bit thô giữa D-reg và X-reg ===
; Tham số start trong D0
calc_machine_epsilon:
    fmov    x0, d0              ; Chép nguyên 64 bit thô từ D0 sang X0 (KHÔNG phải FCVT!)
    add     x0, x0, #1          ; Cộng 1 như số nguyên 64-bit
    fmov    d1, x0              ; Chép ngược mẫu bit về D1
    fsub    d0, d1, d0          ; Trừ số thực double: D1 - D0
    ret
```

*Chữ ký nhận diện Type Punning (và các thuật toán kiểu Quake III Fast Inverse Square Root `0x5F3759DF`)*:
- Trên x86-64: thấy **`MOVD`** (32-bit) hoặc **`MOVQ`** (64-bit) di chuyển dữ liệu giữa `XMM` và `EAX`/`RAX` rồi thực hiện phép cộng/trừ/dịch bit nguyên (phân biệt rõ với `CVTSD2SI` / `CVTSI2SD` là ép kiểu toán học chuyển đổi giá trị!).
- Trên ARM64: thấy **`FMOV Xn, Dn`** / **`FMOV Wn, Sn`** (chép bit thô — phân biệt rõ với `FCVTZS`/`SCVTF` là chuyển đổi giá trị số học!).
- Trên MIPS: thấy **`MFC1`** (*Move From Coprocessor 1*) và **`MTC1`** (*Move To Coprocessor 1*).

---

## 4.6. Thao tác Bit & Bitfields (`AND`/`OR`/`BIC`/`UBFX`/`BFI`)

Các hệ thống nhúng, trình điều khiển phần cứng, giao thức mạng và định dạng tệp thường đóng gói hàng chục cờ trạng thái hoặc trường số nhỏ (1 bit, 3 bit, 8 bit, 23 bit) vào trong một thanh ghi 32/64-bit duy nhất để tiết kiệm bộ nhớ.

### 1. Bộ bốn thao tác Bit cơ bản trên x86-64 vs ARM/ARM64

| Thao tác C | x86 / x86-64 | ARM32 / ARM64 | Ghi chú dịch ngược |
| :--- | :--- | :--- | :--- |
| **Kiểm tra bit**: `(x & MASK) != 0` | `TEST eax, MASK` + `JNZ` | `TST w0, #MASK` + `B.NE` | ARM64 còn có **`TBNZ`/`TBZ`** (*Test Bit and Branch*) kiểm tra 1 bit cụ thể mà không cần `TST`! |
| **Bật bit**: `x \|= MASK` | `OR eax, MASK` | `ORR w0, w0, #MASK` | Đặt các bit trong `MASK` lên 1 |
| **Tắt bit**: `x &= ~MASK` | `AND eax, ~MASK` | **`BIC w0, w0, #MASK`** | `BIC` = *Bit Clear* ($a \mathbin{\&} \sim b$) — nếu hằng số `~MASK` không vừa 1 lệnh ARM32, trình biên dịch tách làm 2 lệnh `BIC` liên tiếp (như `BIC #0x1000; BIC #0x234` cho `0x1234`)! |
| **Đảo bit**: `x ^= MASK` | `XOR eax, MASK` | `EOR w0, w0, #MASK` | Lật `0 <-> 1` các bit trong `MASK` |

### 2. Giải phẫu Bitfields trong `struct`: x86-64 (`SHR`/`AND`/`OR`) vs ARM64 (`UBFX`/`BFI`)

Xét cấu trúc bóc tách số thực IEEE 754 32-bit bằng **bitfield** trong RE4B:

```c
struct float_as_struct {
    unsigned int fraction : 23; // Bit 0..22  (23 bit phần định trị)
    unsigned int exponent : 8;  // Bit 23..30 (8 bit số mũ)
    unsigned int sign     : 1;  // Bit 31     (1 bit dấu)
};

// Đặt bit dấu = 1 (số âm) và tăng số mũ thêm 2 (tức nhân số thực với 2^2 = 4!)
float modify_float(float in)
{
    struct float_as_struct t;
    memcpy(&t, &in, sizeof(float));
    t.sign = 1;
    t.exponent = t.exponent + 2;
    memcpy(&in, &t, sizeof(float));
    return in;
}
```

Hãy đối chiếu hai phong cách sinh mã cực kỳ thú vị giữa **x86-64** và **ARM64** cho chính hàm này ở `-O2`:

```nasm
; === GCC/Clang x86-64 (-O2): Dịch bit + Mặt nạ cổ điển ===
modify_float:
    movd    eax, xmm0               ; Nạp 32 bit thô của float vào EAX
    mov     edx, eax
    shr     edx, 23                 ; Dịch phải 23 bit đưa trường 'exponent' (bit 23..30) về bit 0
    add     edx, 2                  ; exponent += 2
    and     edx, 0xFF               ; Cắt gọn trong đúng 8 bit (tránh tràn sang bit sign!)
    shl     edx, 23                 ; Đưa exponent mới trở lại vị trí bit 23..30
    and     eax, 0x007FFFFF         ; Xóa sạch bit 23..31 cũ, chỉ giữ nguyên 23 bit 'fraction'
    or      eax, edx                ; Lắp trường 'exponent' mới vào
    or      eax, 0x80000000         ; Đặt bit 31 ('sign' = 1)
    movd    xmm0, eax               ; Trả lại thanh ghi XMM0
    ret
```

```asm
; === GCC/Clang ARM64 (-O2): Bộ đôi siêu lệnh UBFX & BFI! ===
modify_float:
    fmov    w0, s0                  ; Nạp 32 bit thô của float vào W0
    ubfx    w1, w0, #23, #8         ; [1 lệnh!] Trích 8 bit từ vị trí 23 của W0 vào W1 (không dấu)
    add     w1, w1, #2              ; exponent += 2
    bfi     w0, w1, #23, #8         ; [1 lệnh!] Chèn 8 bit thấp của W1 vào bit 23..30 của W0!
    orr     w0, w0, #0x80000000     ; Đặt bit 31 ('sign' = 1)
    fmov    s0, w0                  ; Trả về S0
    ret
```

Sự chênh lệch quá rõ ràng: thao tác trích-sửa-chèn một trường bit 8-bit tốn tới **6 lệnh dịch/mặt nạ** trên x86-64, nhưng trên ARM64 (và ARMv7) thu gọn chỉ còn **đúng 2 lệnh `UBFX` + `BFI`**!

---

:::concept Giải nghĩa Kỹ thuật: Cách Đọc Nhanh Cấu trúc Bitfield từ `UBFX`/`BFI` và Mặt nạ Hex
Khi dịch ngược trình điều khiển thiết bị, bộ giải mã codec hay nhân hệ điều hành mà không có header C, bạn có thể tái dựng chính xác đến từng bit khai báo `struct` bitfield gốc bằng quy tắc đọc mặt nạ sau:

1. **Trên ARM64 / ARMv7 (`UBFX` / `SBFX` / `BFI`)**:
   - `UBFX Wd, Wn, #lsb, #width` $\Rightarrow$ trường **không dấu (`unsigned`)** bắt đầu ở bit `lsb` và rộng `width` bit (chiếm dải `[lsb .. lsb + width - 1]`).
   - `SBFX Wd, Wn, #lsb, #width` $\Rightarrow$ trường **có dấu (`signed`)** rộng `width` bit (tự động mở rộng bit dấu!).
   - `BFI Wd, Wn, #lsb, #width` $\Rightarrow$ ghi đè trường rộng `width` bit tại vị trí `lsb` (giữ nguyên toàn bộ các bit khác của `Wd`).
   - Ví dụ thấy `ubfx w1, w0, #12, #4` và `sbfx w2, w0, #16, #16` $\Rightarrow$ mã gốc chắc chắn có trường bit `unsigned fieldA : 4;` (ở bit 12..15) và `int fieldB : 16;` (ở bit 16..31)!

2. **Trên x86-64 (`SHR` + `AND` / `AND` + `SHL` + `OR`)**:
   - Đọc mẫu **`shr reg, L; and reg, M`** (với $M = 2^W - 1$, ví dụ `0x7` = 3 bit, `0x1F` = 5 bit, `0xFF` = 8 bit): trích trường không dấu ở bit `L`, độ rộng `W` bit!
   - Đọc mẫu **`shl reg, (32 - L - W); sar reg, (32 - W)`**: đây là kỹ thuật chuẩn để trích trường bit **có dấu** (đẩy bit dấu của trường bit lên tận bit 31 rồi dịch phải số học `SAR` để nhân bản bit dấu xuống!).
   - Đọc mẫu ghi **`and reg, ~(((1<<W)-1) << L)`**: chuyển mặt nạ hex sang nhị phân, dãy bit `0` liên tiếp nằm ở đâu thì đó chính là tọa độ `[L .. L+W-1]` của trường bit đang được cập nhật!
:::

---

## 4.7. Phạm vi & Thời gian sống Biến trong Mã máy: Toàn cục vs Cục bộ vs `static`

Ở tầng hợp ngữ, vị trí vật lý của một biến trong bản đồ bộ nhớ tiến trình tiết lộ ngay lập tức **phạm vi (scope)**, **thời gian sống (lifetime)** và **trạng thái khởi tạo mặc định** của nó trong mã nguồn C/C++:

| Loại biến trong C/C++ | Phân đoạn bộ nhớ | Khởi tạo mặc định | Dấu hiệu nhận diện trong Disassembly (x86-64 / ARM64) |
| :--- | :--- | :--- | :--- |
| **Biến cục bộ (`auto`)** | **Ngăn xếp (Stack)** hoặc **Thanh ghi** | **KHÔNG** (chứa *stack noise*!) | `[rbp - offset]`, `[rsp + offset]`, `[sp, #offset]`, hoặc sống hoàn toàn trong thanh ghi |
| **Biến toàn cục đã khởi tạo $\neq 0$** | **`.data`** (Đọc/Ghi — lưu thẳng trong tệp thực thi) | Giá trị hằng trong tệp | Địa chỉ cố định trong `.data`: `[rip + g_var]` / `ADRP+ADD` hoặc qua `$gp` trên MIPS |
| **Biến toàn cục chưa khởi tạo (hoặc `= 0`)** | **`.bss`** (Đọc/Ghi — **không chiếm dung lượng đĩa!**) | **BẮT BUỘC `= 0`** do OS xóa lúc nạp | Địa chỉ cố định trong `.bss` (IDA hiển thị dấu `?` vì không có dữ liệu cứng trên tệp) |
| **Hằng số & Chuỗi (`const`)** | **`.rodata`** / `CONST` (Chỉ đọc — ghi vào gây crash!) | Giá trị hằng bất biến | `[rip + .LC0]` / `ADRP+ADD` trỏ vào phân đoạn có quyền `R--` (Read-only) |
| **Cấp phát động (`malloc`/`new`)** | **Heap** | `malloc`: rác; `calloc`: `0` | Con trỏ trả về từ `call malloc` / `operator new` lưu vào thanh ghi/struct rồi dùng `[rax+offset]` |
| **Biến `static` toàn cục (tầm tệp)** | `.data` hoặc `.bss` | Như biến toàn cục | Mã máy **giống hệt biến toàn cục**, chỉ không xuất ra bảng ký hiệu toàn cục (symbol kiểu `LOCAL` trong ELF) |
| **Biến `static` cục bộ trong hàm** | `.data` hoặc `.bss` | Như biến toàn cục | **Điểm cực kỳ quan trọng**: tồn tại vĩnh viễn qua mọi lần gọi hàm! Địa chỉ nằm ở `.bss`/`.data`, KHÔNG nằm trên stack! |

### Hai chi tiết "ăn điểm" khi dịch ngược Biến `static` & Biến Toàn cục

1. **Bẫy chuyển biến Toàn cục thành Biến Cục bộ (từ RE4B)**: Do chuẩn C quy định mọi biến trong `.bss` được hệ điều hành điền `0` lúc khởi động, nhiều đoạn mã vô tình dựa vào trạng thái bằng `0` đó mà quên viết `= 0`. Nếu sau này tác giả di chuyển biến đó vào trong thân hàm làm biến cục bộ, nó mất quyền được điền `0` và đọc phải *stack noise* — gây ra lỗi khó lường (*Heisenbug*).
2. **Dấu vân tay của Biến `static` cục bộ khởi tạo động trong C++11+ (*Thread-Safe Magic Statics*)**:
   Trong C++11 trở đi, nếu một hàm có biến `static MyObj obj = create_obj();`, chuẩn ngôn ngữ **bắt buộc quá trình khởi tạo lần đầu phải an toàn đa luồng**! Khi dịch ngược, bạn sẽ thấy ngay một cụm khóa đặc trưng xoay quanh một biến cờ ẩn trong `.bss`:
   - **GCC / Clang (Itanium C++ ABI)**: Kiểm tra byte đầu của biến bảo vệ `guard_variable` (`test al, 1; jne .L_already_init`), nếu chưa khởi tạo thì gọi **`__cxa_guard_acquire`**, chạy hàm tạo `MyObj()`, rồi gọi **`__cxa_guard_release`** (và đăng ký destructor bằng `__cxa_atexit`)!
   - **MSVC**: Gọi cặp **`_Init_thread_header`** và **`_Init_thread_footer`** kiểm tra biến nguyên tử `_Init_thread_epoch`.
   Gặp hai cặp hàm này trong disassembly, bạn biết ngay 100% đó là **một đối tượng `static` cục bộ (thường là mẫu thiết kế Singleton!)** bên trong hàm!

---

:::concept Giải nghĩa Kỹ thuật: Vì sao Phân đoạn `.bss` Tiết kiệm Hàng chục Megabyte Dung lượng Tệp Thực thi?
Hãy tưởng tượng bạn khai báo một mảng toàn cục khổng lồ ở đầu chương trình C:
```c
char huge_buffer[100 * 1024 * 1024]; // 100 MiB chưa khởi tạo!
```
Khi biên dịch xong, tệp thực thi `.exe` hay ELF sinh ra chỉ nặng vỏn vẹn **~16 KiB** chứ không hề phình lên 100 MiB! Lý do là `huge_buffer` được đặt vào phân đoạn **`.bss`** (*Block Started by Symbol*). Trong tiêu đề tệp PE/ELF, `.bss` có `SizeOfRawData = 0` (không lưu một byte nào trên ổ đĩa) nhưng có `VirtualSize = 100 MiB`. Khi hệ điều hành nạp chương trình vào RAM, nó ánh xạ vùng địa chỉ ảo đó tới các **trang không dùng chung theo cơ chế Copy-on-Write (*zero-fill-on-demand*)** — vừa khởi tạo toàn bộ 100 MiB về `0` đúng chuẩn C, vừa không tốn RAM vật lý cho tới khi chương trình thực sự ghi vào từng trang!

Ngược lại, chỉ cần bạn sửa thành `char huge_buffer[100 * 1024 * 1024] = { 1 };` (dù chỉ khởi tạo đúng 1 byte khác 0!), toàn bộ mảng 100 MiB bị đẩy sang phân đoạn **`.data`** và tệp nhị phân trên đĩa lập tức phình to thành **100 MiB**!
:::

---

:::modern2026 Chuỗi, Struct, Type Punning & Bitfields năm 2026: Từ `REPNE SCASB` đến SIMD, UTF-8 Everywhere & Rust Layout | status=evolved
So với thời điểm Dennis Yurichev viết các ví dụ Phần I, thế giới cấu trúc dữ liệu trong mã máy năm 2026 đã tiến hóa vượt bậc ở **năm phương diện trọng yếu** mà mọi kỹ sư dịch ngược cần nắm chắc:

1. **Sự tuyệt chủng của `REPNE SCASB` — Kỷ nguyên `strlen`/`memcpy` Vector hóa bằng SIMD**:
   - Trên CPU hiện đại, lệnh `REPNE SCASB` quét từng 1 byte/chu kỳ là quá chậm (dù `REP MOVSB` — ERMS/FSRM — vẫn được phần cứng tối ưu cho `memcpy`). Mọi thư viện chuẩn năm 2026 (`glibc`, `musl`, Apple `libsystem`, Windows `ucrtbase`) đều cài đặt `strlen` và `memchr` bằng **SIMD** xử lý **16, 32 hoặc 64 byte mỗi chu kỳ**: nạp 32 byte bằng `VMOVDQU YMM`, so sánh song song với vector toàn `0` bằng **`VPCMPEQB`**, trích mặt nạ bit bằng **`VPMOVMSKB`**, và tìm vị trí byte `0x00` đầu tiên bằng **`TZCNT`/`BSF`** (hoặc `CMEQ` + `UMAXV`/`SHRN` trên ARM64 NEON, hay SVE/AVX-512 mask registers `k0–k7`). Khi phân tích nhị phân hiện đại, nhận diện vòng lặp `VPCMPEQB + VPMOVMSKB + TZCNT` quan trọng không kém gì `REPNE SCASB` trước kia!
2. **"UTF-8 Everywhere" & Chuỗi `(ptr, len)` thay thế Chuỗi Null-Terminated**:
   - Không chỉ Linux/macOS/Web, ngay cả Windows 10/11 hiện đại cũng hỗ trợ manifest `activeCodePage=UTF-8` cho các API `-A`. Quan trọng hơn, hệ sinh thái phần mềm mới viết bằng **Rust (`&str` / `String`)**, **Go (`string`)**, **Zig (`[]const u8`)** và **C++20 (`std::string_view`)** đều dùng mô hình **fat pointer / slice gồm 2 thanh ghi `(con_trỏ, độ_dài)`** mã hóa UTF-8 và **KHÔNG kết thúc bằng byte `0x00`**!
   - *Hệ quả cực lớn khi dịch ngược năm 2026*: Trong nhị phân Go và Rust, toàn bộ chuỗi hằng trong `.rodata` thường bị **ghép dính liền sát vào nhau thành một khối khổng lồ không có byte `0x00` ngăn cách**! Công cụ `strings` truyền thống hay cửa sổ Strings mặc định của disassembler cũ sẽ hiển thị ra một chuỗi dài hàng nghìn ký tự dính chùm — người dịch ngược phải dựa vào tham số độ dài `(ptr, len)` truyền vào hàm (hoặc script phân tích Go/Rust của Ghidra 11 / IDA 9) để tách ranh giới chuỗi chính xác!
3. **`std::bit_cast` (C++20) & Sự chuẩn hóa Type Punning an toàn**:
   - Dùng `union` để *type punning* (như ví dụ `float`/`uint32_t` ở Mục 4.5) hợp lệ trong C99 nhưng thực ra thuộc vùng **hành vi không xác định (UB)** theo chuẩn C++ nghiêm ngặt (*strict aliasing*). Từ C++20 trở đi (phổ cập rộng rãi năm 2026), lập trình viên dùng **`std::bit_cast<uint32_t>(f)`** — và ở tầng mã máy, nó biên dịch xuống đúng **1 lệnh `MOVD`/`MOVQ`/`FMOV` giống hệt `union`/`memcpy`** nhưng hoàn toàn không dính bẫy tối ưu hóa của trình biên dịch!
4. **Sắp xếp lại Trường Struct tự động của Rust (`#[repr(Rust)]`)**:
   - Trong C/C++, trình biên dịch **bắt buộc giữ nguyên thứ tự các trường** trong `struct` đúng như mã nguồn khai báo (nên `char a; int b; char c; int d;` luôn tốn 16 byte).
   - Ngược lại, **Rust mặc định (`#[repr(Rust)]`) cho phép trình biên dịch tự do đảo thứ tự các trường** từ lớn xuống nhỏ để triệt tiêu padding (tự động nén 16 byte xuống 12 byte!) và thậm chí **tối ưu hóa *niche* (khe giá trị trống)** cho `Option<&T>` hay `Option<bool>` (dùng giá trị `0` làm `None` nên `sizeof(Option<&T>) == 8` byte thay vì 16 byte!). Do đó, khi dịch ngược mã Rust, layout trên binary có thể khác thứ tự khai báo trong tài liệu trừ khi struct gắn `#[repr(C)]`.
5. **Tập lệnh Thao tác Bit Chuyên dụng mở rộng (`BMI1`/`BMI2` trên x86-64)**:
   - Bên cạnh `UBFX`/`BFI` của ARM64, hầu hết CPU x86-64 thương mại (chuẩn `x86-64-v3`, Haswell / Zen trở lên) năm 2026 đều có sẵn tập lệnh **BMI1/BMI2**: **`BEXTR`** (trích trường bit tương tự `UBFX`), **`ANDN`** (tương tự `BIC` của ARM!), **`PEXT`/`PDEP`** (trích/rải bit theo mặt nạ song song), và **`TZCNT`/`LZCNT`/`POPCNT`** — khiến mã thao tác bit hiện đại trên x86-64 ngắn gọn hơn đáng kể so với thế hệ x86 cổ điển.
:::

---

## Tổng kết Chương 4

Chương 4 đã hoàn tất bức tranh toàn cảnh về dữ liệu trong bộ nhớ cho Phần I *Code Patterns*:
- **Chuỗi ký tự**: Phân biệt tức thì ASCIIZ/UTF-8 (1 byte kết thúc `0x00`), UTF-16LE (2 byte xen kẽ `0x00` trên Windows `-W`), chuỗi có độ dài đứng trước (Delphi, `UNICODE_STRING`, Rust/Go slice); đọc thấu `strlen` từ vòng lặp `MOVSX`/`MOVZX`, mẹo bù 2 `NOT + ADD`, thành ngữ `REPNE SCASB` cho tới `LDRB` post-index + `CBNZ` trên ARM64.
- **Mảng đa chiều**: Toàn bộ mảng 2D/3D đều phẳng hóa theo **Row-Major**, cho phép khôi phục chính xác các chiều $(D_2, D_3)$ từ hệ số nhân bước nhảy và tối ưu dịch/trừ (`RSB` trên ARM, `SHL`/`SUB`/`LEA` trên x86-64).
- **`struct`, `union` & Bitfields**: Nhận diện quy luật căn chỉnh tự nhiên (*alignment/padding*) và dấu hiệu `#pragma pack(1)` (độ lệch lẻ); nhận ra *type punning* qua `MOVD`/`MOVQ`/`FMOV`; giải mã trường bit bằng cặp **`UBFX`/`BFI`** trên ARM64 hay chuỗi `SHR`/`AND`/`SHL`/`OR` trên x86-64.
- **Phạm vi biến**: Định vị rành mạch `.data`, `.bss` (xóa 0 không tốn dung lượng tệp), `.rodata`, Stack, Heap và chữ ký khởi tạo đa luồng `__cxa_guard_acquire` / `_Init_thread_header` của biến `static` cục bộ trong C++.

Với nền tảng trọn vẹn của bốn chương đầu (từ nguyên lý đa kiến trúc, ngăn xếp & ABI, luồng điều khiển & số ma thuật, đến toàn bộ cấu trúc dữ liệu trong RAM), bạn đã sẵn sàng đọc hiểu phần lớn mã máy ứng dụng biên dịch từ C/C++ trên cả x86-64, ARM64 lẫn MIPS!
