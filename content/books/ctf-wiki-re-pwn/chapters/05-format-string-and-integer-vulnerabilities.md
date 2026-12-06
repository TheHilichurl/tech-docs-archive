# Chương 5: Lỗ hổng Chuỗi Định dạng (Format String) & Tràn Số Nguyên trong C/C++

Trong lịch sử bảo mật bộ nhớ hệ thống trên Linux, bên cạnh lớp lỗi tràn bộ đệm ngăn xếp (Stack Buffer Overflow) kinh điển, hai lớp khiếm khuyết có nguồn gốc trực tiếp từ thiết kế ngữ nghĩa của ngôn ngữ C — **lỗ hổng chuỗi định dạng (Format String Vulnerability)** và **lỗ hổng số nguyên (Integer Vulnerability)** — đóng vai trò đặc biệt quan trọng. Điểm chung sâu xa của cả hai lớp lỗi này nằm ở **khoảng trống niềm tin giữa thời điểm biên dịch (compile time) và thời điểm thực thi (runtime)**: ở chuỗi định dạng, một ngôn ngữ nhỏ (Domain-Specific Language) được nhúng trong chuỗi văn bản lại có quyền điều khiển cách hàm biến thiên đọc và ghi trực tiếp vào không gian địa chỉ tiến trình; còn ở số nguyên, các phép toán số học hữu hạn trên thanh ghi phần cứng lại thiếu kiểm tra tràn mặc định và âm thầm chuyển đổi kiểu dữ liệu giữa có dấu và không dấu.

Chương này tổng hợp và giải phẫu chuyên sâu nền tảng kiến trúc từ hai chuyên mục `pwn/linux/user-mode/fmtstr/` và `pwn/linux/user-mode/integeroverflow/` của **CTF Wiki**, đi từ quy ước ABI của hàm biến thiên (`va_list`) trên x86/x86-64, cấu trúc bộ phân tích `vfprintf` trong `glibc`, cơ chế toán học của tràn/cắt cụt số nguyên dẫn tới cấp phát Heap thiếu dung lượng, cho đến các cơ chế phòng thủ đa tầng ở trình biên dịch, thư viện chuẩn và ngôn ngữ hệ thống hiện đại năm 2026.

---

## 5.1. Giải phẫu Họ Hàm Biến thiên (`printf`/`snprintf`) & Quy ước ABI (`va_list`)

### Bản chất của Hàm Biến thiên (Variadic Functions) trong Ngôn ngữ C

Hầu hết các chương trình C/C++ đều dựa vào họ hàm định dạng chuẩn POSIX/ISO C để xuất nhật ký, hiển thị giao diện hoặc xây dựng chuỗi bộ đệm. CTF Wiki phân loại các hàm xử lý chuỗi định dạng phổ biến thành hai nhóm chức năng:

| Hàm thư viện C | Đích xử lý / Luồng xuất | Nhận danh sách `va_list`? | Ghi chú kiến trúc quan trọng |
| :--- | :--- | :---: | :--- |
| `printf(fmt, ...)` | Luồng chuẩn `stdout` | Không (`...`) | Gọi nội bộ tới `vfprintf(stdout, fmt, ap)` |
| `fprintf(stream, fmt, ...)` | Con trỏ luồng `FILE *stream` | Không (`...`) | Có khóa luồng `_IO_flockfile` trước khi định dạng |
| `sprintf(buf, fmt, ...)` | Bộ đệm chuỗi `char *buf` | Không (`...`) | Không giới hạn độ dài — rủi ro kép (Format String + Buffer Overflow) |
| `snprintf(buf, n, fmt, ...)` | Tối đa `n` byte (gồm `'\0'`) vào `buf` | Không (`...`) | Giá trị trả về là độ dài *mong muốn*, không phải số byte đã ghi |
| `vprintf` / `vfprintf` / `vsnprintf` | Tương ứng các hàm trên | Có (`va_list`) | Thường được gọi từ các hàm wrapper ghi nhật ký tùy biến |
| `syslog(pri, fmt, ...)` | Daemon nhật ký hệ thống | Không (`...`) | Rất hay xuất hiện lỗi truyền thẳng `syslog(LOG_ERR, msg)` |
| `err` / `warn` / `setproctitle` | Luồng lỗi `stderr` / tiêu đề tiến trình | Không (`...`) | Các hàm BSD/GNU mở rộng nhận chuỗi định dạng làm tham số |

Điểm cốt lõi khiến họ hàm `printf` khác biệt hoàn toàn so với các hàm thông thường nằm ở cơ chế **tham số biến thiên (Variadic Arguments)** với dấu ba chấm (`...`). Trong mô hình biên dịch của C/C++, lời gọi hàm ở mã máy **không truyền siêu dữ liệu về số lượng hay kiểu dữ liệu của các đối số** sang phía hàm được gọi (callee). Khi mã nguồn viết `printf("Color %s, Number %d\n", "red", 42)`, trình biên dịch chỉ đơn thuần đặt chuỗi định dạng và các đối số vào đúng các thanh ghi hoặc ô ngăn xếp theo quy ước ABI, rồi thực hiện lệnh `call printf`.

Bản thân hàm `printf` hoàn toàn "mù" trước số lượng đối số mà bên gọi (caller) đã thực sự đẩy vào. Nó chỉ có duy nhất một nguồn chân lý để biết cần lấy bao nhiêu tham số và diễn giải mỗi tham số theo kiểu gì: **quét từng ký tự trong chuỗi định dạng `fmt`**. Mỗi khi gặp một đặc tả chuyển đổi (conversion specifier) bắt đầu bằng dấu `%`, bộ phân tích định dạng sẽ tự động gọi cơ chế tương đương `va_arg()` để rút đối số tiếp theo ra khỏi vùng lưu trữ tham số.

### Đối chiếu Quy ước Truyền Tham số Biến thiên: x86 32-bit vs x86-64 System V ABI

Sự khác biệt giữa kiến trúc x86 32-bit (`cdecl`) và x86-64 Linux (System V AMD64 ABI) quyết định hoàn toàn cách bộ nhớ được đọc ra khi xảy ra bất đồng bộ giữa chuỗi định dạng và danh sách đối số:

1. **Kiến trúc x86 32-bit (`cdecl`)**:
   Toàn bộ tham số được đẩy lên ngăn xếp (stack) theo thứ tự từ phải sang trái trước lệnh `CALL`. Ngay tại thời điểm vào hàm `printf`, con trỏ ngăn xếp `ESP` trỏ tới địa chỉ trả về (`ret_addr`), `[ESP + 0x04]` là con trỏ `fmt`, `[ESP + 0x08]` là đối số biến thiên thứ nhất (tương ứng chỉ số `%1$...`), `[ESP + 0x0C]` là đối số thứ hai (`%2$...`), và cứ thế tăng tuyến tính theo từng từ máy 4 byte về phía địa chỉ cao hơn trên ngăn xếp — đi thẳng qua khung ngăn xếp của hàm gọi (`main` hoặc hàm wrapper) chứa các biến cục bộ, bộ đệm mảng, và các khung ngăn xếp cha.

2. **Kiến trúc x86-64 Linux (System V AMD64 ABI)**:
   Để tối ưu hiệu năng truy cập bộ nhớ, System V AMD64 ABI truyền **6 tham số nguyên/con trỏ đầu tiên** qua thanh ghi và **8 tham số dấu phẩy động đầu tiên** qua thanh ghi SIMD trước khi tràn ra ngăn xếp:
   - `RDI`: Tham số thứ 1 — chính là con trỏ `const char *fmt` của `printf` (không tính là đối số định dạng).
   - `RSI`, `RDX`, `RCX`, `R8`, `R9`: 5 đối số biến thiên nguyên/con trỏ đầu tiên (tương ứng các vị trí `%1$`, `%2$`, `%3$`, `%4$`, `%5$` trong `printf`).
   - `XMM0` .. `XMM7`: Tối đa 8 đối số dấu phẩy động (`double`, vì `float` tự động được thăng cấp lên `double` theo quy tắc *Default Argument Promotions* trong hàm biến thiên). Thanh ghi `AL` mang số lượng thanh ghi `XMM` đang chứa đối số (từ `0` đến `8`) để prologue của hàm biến thiên quyết định có cần sao lưu vùng XMM hay không.
   - **Ngăn xếp (`[RSP + 0x08]`, `[RSP + 0x10]`, ...)**: Từ đối số biến thiên thứ 6 trở đi (tương ứng `%6$`, `%7$`, `%8$`, ... trong `printf` — lưu ý với `fprintf(fp, fmt, ...)` thì `RDI` là `fp`, `RSI` là `fmt`, nên chỉ còn 4 thanh ghi `RDX..R9` cho `%1$`..`%4$`, và ngăn xếp bắt đầu từ `%5$`).

```text
  x86 32-bit (cdecl — 100% trên Stack)            x86-64 System V ABI (Registers + Stack)
 ┌──────────────────────────────────────┐       ┌──────────────────────────────────────────┐
 │ [ESP + 0x00]  Return Address         │       │ RDI : const char *fmt  (Tham số cố định) │
 │ [ESP + 0x04]  const char *fmt        │       ├──────────────────────────────────────────┤
 │ ──────────────────────────────────── │       │ RSI : Đối số định dạng #1  (%1$)         │
 │ [ESP + 0x08]  Đối số #1  (%1$)       │       │ RDX : Đối số định dạng #2  (%2$)         │
 │ [ESP + 0x0C]  Đối số #2  (%2$)       │       │ RCX : Đối số định dạng #3  (%3$)         │
 │ [ESP + 0x10]  Đối số #3  (%3$)       │       │ R8  : Đối số định dạng #4  (%4$)         │
 │ [ESP + 0x14]  Đối số #4  (%4$)       │       │ R9  : Đối số định dạng #5  (%5$)         │
 │ ...           Khung Stack hàm Caller │       ├──────────────────────────────────────────┤
 │               (chứa chính buffer s!) │       │ [RSP + 0x00] Return Address              │
 └──────────────────────────────────────┘       │ [RSP + 0x08] Đối số #6  (%6$) trên Stack │
   Địa chỉ tăng dần ↓ (về phía đáy stack)       │ [RSP + 0x10] Đối số #7  (%7$) trên Stack │
                                                │ [RSP + 0x18] Khung Stack hàm Caller ...  │
                                                └──────────────────────────────────────────┘
```

:::concept Cấu trúc Nội tại `va_list` và Vùng Lưu Thanh ghi (Register Save Area) trên x86-64
Vì trên x86-64 các đối số biến thiên ban đầu nằm rải rác giữa thanh ghi (`RSI..R9`, `XMM0..XMM7`) và ngăn xếp, chuẩn System V AMD64 ABI không thể dùng một con trỏ `char *` đơn giản như trên x86 32-bit. Thay vào đó, ở đầu hàm `printf` (hoặc bất kỳ hàm `...` nào), trình biên dịch tự động sinh mã prologue đẩy toàn bộ 6 thanh ghi nguyên (48 byte) và (nếu `AL != 0`) 8 thanh ghi XMM (128 byte) vào một vùng nhớ cục bộ gọi là **Register Save Area** nằm ngay trên khung ngăn xếp của hàm đó, rồi khởi tạo cấu trúc `va_list` gồm 4 trường:

```c
typedef struct {
    unsigned int gp_offset;   /* Độ lệch byte hiện tại trong vùng thanh ghi nguyên (0..48) */
    unsigned int fp_offset;   /* Độ lệch byte hiện tại trong vùng thanh ghi XMM (48..176)  */
    void *overflow_arg_area;  /* Con trỏ tới các đối số tràn trên ngăn xếp của caller      */
    void *reg_save_area;      /* Địa chỉ nền của vùng Register Save Area                   */
} __va_list_tag;
```

Mỗi khi `vfprintf` yêu cầu một đối số nguyên mới: nếu `gp_offset < 48`, nó đọc 8 byte tại `(char *)reg_save_area + gp_offset` rồi cộng `gp_offset += 8`; ngay khi `gp_offset` chạm ngưỡng `48` (đã dùng hết `RDI..R9`), mọi lời gọi tiếp theo chuyển sang đọc tại `overflow_arg_area` rồi tăng `overflow_arg_area += 8` — tức là bước thẳng ra ngoài ranh giới khung ngăn xếp của `printf` để đọc ngược lên khung ngăn xếp của hàm gọi! Điều này giải thích chính xác lý do trên x86-64, 5 đặc tả `%p` đầu tiên trả về giá trị rác còn sót lại trong `RSI`, `RDX`, `RCX`, `R8`, `R9` trước khi tới các biến cục bộ trên ngăn xếp từ vị trí thứ 6 trở đi.
:::

---

## 5.2. Cơ chế Bộ Phân tích Chuỗi Định dạng (`vfprintf`) & Các Đặc tả Nguy hiểm

### Giải phẫu Cú pháp Đặc tả Chuyển đổi (Conversion Specification)

Theo chuẩn ISO C và mở rộng POSIX mà `glibc` cài đặt trong `stdio-common/vfprintf-internal.c`, mỗi chỉ thị định dạng bắt đầu bằng ký tự `%` có cấu trúc tổng quát 6 thành phần:

```text
%[parameter][flags][field width][.precision][length]type
```

Mỗi thành phần tương tác trực tiếp với trạng thái nội bộ của bộ phân tích `vfprintf`:

1. **`parameter` (`k$`) — Định vị Tham số Trực tiếp (Direct Parameter Access)**:
   Đây là phần mở rộng của chuẩn POSIX.1 (nhằm hỗ trợ bản địa hóa đa ngôn ngữ — i18n, nơi thứ tự từ ngữ thay đổi theo từng ngôn ngữ). Ví dụ `%3$p` chỉ thị cho `vfprintf` truy cập trực tiếp vào **đối số biến thiên thứ 3** (tính từ 1, không kể `fmt`) thay vì đọc tuần tự. Khi `vfprintf` gặp ký tự `$` đầu tiên trong chuỗi định dạng, nó lập tức rẽ sang nhánh xử lý hai lượt gọi là `printf_positional()`:
   - **Lượt 1 (Parsing & Type Discovery)**: Quét toàn bộ chuỗi định dạng để tìm chỉ số `k` lớn nhất, xác định kiểu dữ liệu của từng vị trí `1..max_k`, và sao chép tất cả đối số từ `va_list` vào một mảng tạm `args_value[]` trên ngăn xếp (hoặc cấp phát heap nếu số lượng vượt ngưỡng `MAX_STATIC_ARGS`).
   - **Lượt 2 (Formatting & Output)**: Thực hiện xuất dữ liệu bằng cách tra cứu ngẫu nhiên vào `args_value[k - 1]`.

2. **`flags` (`-`, `+`, `0`, `#`, khoảng trắng)**: Điều khiển căn lề, dấu và điền số `0`.
3. **`field width` (số nguyên hoặc `*`)**: Độ rộng xuất tối thiểu. Nếu giá trị thực tế ngắn hơn độ rộng yêu cầu (ví dụ `%100c`), bộ phân tích sẽ đệm thêm các ký tự khoảng trắng cho đủ số ký tự đó. Đáng chú ý, nếu dùng ký tự `*` (như `%*d`), chính độ rộng cũng được lấy thêm từ một đối số `int` trong `va_list`!
4. **`.precision` (`.số` hoặc `.*`)**: Với số nguyên là số chữ số tối thiểu; với `%s` là số ký tự tối đa được đọc từ chuỗi (ngăn đọc vượt biên nếu chuỗi thiếu `'\0'`).
5. **`length` (`hh`, `h`, `l`, `ll`, `z`, `j`)**: Xác định kích thước byte của toán hạng nguồn hoặc toán hạng đích ghi:
   - `hh`: 1 byte (`signed char` / `unsigned char`).
   - `h`: 2 byte (`short` / `unsigned short`).
   - (không có tiền tố): 4 byte (`int` / `unsigned int`).
   - `l` / `ll`: 8 byte trên LP64 (`long` / `long long`).
6. **`type` (ký tự chuyển đổi)**:

| Đặc tả | Kiểu đối số mong đợi | Hành vi truy cập bộ nhớ của `vfprintf` | Tác động an ninh khi chuỗi định dạng không đáng tin |
| :---: | :--- | :--- | :--- |
| `%d` / `%i` / `%u` / `%x` | `int` / `unsigned int` (đọc theo giá trị) | Đọc trực tiếp giá trị 32-bit tại khe tham số hiện tại | Làm lộ giá trị thanh ghi hoặc biến cục bộ trên stack (cắt 32-bit trên x64) |
| `%p` | `void *` (đọc theo giá trị) | Đọc trọn vẹn một từ máy (`sizeof(void *)`: 32-bit hoặc 64-bit) dưới dạng thập lục phân | Làm lộ toàn bộ địa chỉ 64-bit (phá vỡ tính bí mật của ASLR/PIE, Stack Canary, địa chỉ `libc`) |
| `%s` | `const char *` (**giải tham chiếu con trỏ**) | Coi giá trị tại khe tham số là một **địa chỉ ảo**, giải tham chiếu và đọc từng byte cho tới khi gặp `'\0'` | Nếu giá trị không phải địa chỉ hợp lệ → `SIGSEGV` (từ chối dịch vụ); nếu trỏ tới vùng nhớ hợp lệ → đọc tùy ý nội dung RAM (Arbitrary Memory Read) |
| `%n` | `int *` (**giải tham chiếu & GHI 4 byte**) | Không xuất ký tự nào; ghi **tổng số byte đã xuất tính từ đầu lời gọi hàm** dưới dạng `int` (4 byte) vào địa chỉ trỏ bởi đối số | Biến một hàm *hiển thị văn bản* thành nguyên thủy **ghi bộ nhớ tùy ý** (Arbitrary Memory Write) |
| `%hn` | `short *` (**GHI 2 byte**) | Ghi `done & 0xFFFF` (2 byte) vào địa chỉ đích | Thu hẹp phạm vi ghi xuống 16-bit, tránh ghi đè 2 byte kế tiếp và giảm lượng đệm cần xuất |
| `%hhn` | `signed char *` (**GHI 1 byte**) | Ghi `done & 0xFF` (1 byte) vào địa chỉ đích | Độ mịn ghi từng byte đơn lẻ; chỉ cần bộ đếm xoay vòng modulo 256 trên kiến trúc Little-Endian |

### Phân tích Nguyên nhân Gốc rễ: Ba Cấp độ Hệ quả từ `printf(user_input)`

Xét đoạn mã C mắc lỗi kinh điển trong CTF Wiki:

```c
void log_message(const char *user_input) {
    /* LỖI NGHIÊM TRỌNG: Dữ liệu đầu vào bị truyền thẳng vào vị trí chuỗi định dạng */
    printf(user_input);
}

void log_message_safe(const char *user_input) {
    /* ĐÚNG CHUẨN: Chuỗi định dạng luôn là hằng chuỗi tĩnh (string literal) */
    printf("%s", user_input);
}
```

Khi dữ liệu bên ngoài kiểm soát tham số đầu tiên `fmt`, sự mất kiểm soát của trình phân tích `vfprintf` dẫn đến 3 lớp hệ quả kỹ thuật theo mức độ nghiêm trọng tăng dần:

1. **Từ chối Dịch vụ (Denial of Service — Invalid Pointer Dereference)**:
   Khi chuỗi đầu vào chứa nhiều đặc tả `%s`, `vfprintf` lần lượt rút các giá trị nguyên nhỏ (như `0x1`, `0xc2`, `0x0`) hoặc dữ liệu nhị phân không phải địa chỉ hợp lệ từ thanh ghi/ngăn xếp và cố gắng giải tham chiếu chúng như con trỏ chuỗi. Đơn vị quản lý bộ nhớ (MMU) lập tức phát sinh lỗi trang (Page Fault) và nhân Linux gửi tín hiệu `SIGSEGV` chấm dứt tiến trình.

2. **Rò rỉ Thông tin Bộ nhớ (Information Disclosure — ASLR & Canary Bypass)**:
   Sử dụng chuỗi gồm các đặc tả `%p` hoặc định vị trực tiếp `%k$p`, hàm xuất sẽ tuần tự đọc vượt qua vùng đối số sang các biến cục bộ, con trỏ khung ngăn xếp cũ (`saved RBP`), giá trị **Stack Canary** (vốn nằm gần cuối khung ngăn xếp của hàm gọi), địa chỉ trả về trong phân đoạn `.text` (làm lộ địa chỉ nền PIE), và địa chỉ trả về trong `__libc_start_main` (làm lộ địa chỉ nền thư viện `glibc`).
   Hơn nữa, khi chính bộ đệm chứa chuỗi định dạng nằm trên ngăn xếp của hàm caller (như `char buf[128]` trong hàm `main`), các byte của chính bộ đệm đó cũng xuất hiện tại một chỉ số tham số cố định `k` trong danh sách đối số ảo của `printf`. Nếu một địa chỉ hợp lệ vô tình hoặc cố ý nằm tại khe tham số `k` (và căn chỉnh theo bội số kích thước từ máy — 4 byte trên x86 hoặc 8 byte trên x86-64), đặc tả `%k$s` sẽ giải tham chiếu địa chỉ đó và xuất nội dung bộ nhớ tại đích cho đến byte null đầu tiên. *(Lưu ý kỹ thuật trên x86-64: vì địa chỉ không gian người dùng canonical 48-bit có 2 byte cao nhất bằng `0x00`, việc đọc dữ liệu bằng các hàm chuỗi kết thúc bởi `'\0'` khiến mọi địa chỉ 64-bit chứa byte null phải đặt phía sau phần đặc tả định dạng chứ không thể đặt ở đầu chuỗi.)*

3. **Biến đổi Trạng thái Bộ nhớ qua Đặc tả `%n` (Arbitrary Write Primitive)**:
   Trong toàn bộ chuẩn ISO C, `%n` là đặc tả duy nhất thực hiện thao tác **ghi** thay vì đọc. Lý do lịch sử ra đời của `%n` là giúp lập trình viên căn chỉnh cột khi in bảng biểu phức tạp mà không cần đếm thủ công số ký tự đã in. Tuy nhiên, trong bối cảnh an ninh bộ nhớ, sự kết hợp giữa:
   - khả năng điều khiển bộ đếm ký tự `done` bằng trường độ rộng (field width như `%100c`),
   - khả năng chọn khe con trỏ tùy ý bằng `%k$`, và
   - khả năng ghi từng byte riêng lẻ bằng `%hhn` (modulo $2^8 = 256$) hoặc từng nửa từ bằng `%hn` (modulo $2^{16} = 65536$)
   đã biến `%n` thành một nguyên thủy ghi bộ nhớ cực mạnh mà không hề vi phạm kiểm tra biên của bộ đệm ngăn xếp — nghĩa là **Stack Canary hoàn toàn không phát hiện được** việc ghi đè một biến trạng thái, bảng GOT (nếu thiếu Full RELRO), hay con trỏ hàm nằm ngoài vùng mảng cục bộ.

### Bẫy Tinh vi với `snprintf`: Giá trị Trả về vs Số Byte Thực Ghi

Ngay cả khi lập trình viên đã tránh lỗi truyền `user_input` vào `fmt` và dùng `snprintf` để chống tràn bộ đệm, một sai lầm cực kỳ phổ biến trong mã nguồn thực tế (từng gây ra nhiều CVE trong các trình phân tích giao thức mạng) là nhầm lẫn ý nghĩa giá trị trả về của `snprintf`:

```c
char out[256];
size_t pos = 0;

/* MẪU MÃ LỖI TIỀM ẨN: giả định snprintf trả về số byte thực sự đã ghi */
for (size_t i = 0; i < count; i++) {
    pos += snprintf(out + pos, sizeof(out) - pos, "%s;", items[i]);
    /* Nếu đầu ra bị cắt cụt, snprintf trả về độ dài MONG MUỐN (>= sizeof(out) - pos)!
     * Khi đó pos > sizeof(out), khiến biểu thức không dấu (sizeof(out) - pos)
     * BỊ TRÀN DƯỚI (UNDERFLOW) thành số cực lớn (~2^64) ở vòng lặp kế tiếp! */
}
```

Theo chuẩn C99/C11, `snprintf(buf, size, fmt, ...)` trả về **số ký tự đáng lẽ đã được ghi nếu bộ đệm đủ lớn** (không tính `'\0'`), hoặc số âm nếu xảy ra lỗi mã hóa. Nếu kết quả lớn hơn hoặc bằng `size`, nghĩa là dữ liệu đã bị cắt cụt. Việc cộng dồn giá trị trả về này trực tiếp vào `pos` mà không kiểm tra `ret < 0 || (size_t)ret >= remaining` sẽ trực tiếp kích hoạt **tràn dưới số nguyên không dấu** (`sizeof(out) - pos` bọc vòng lên gần $2^{64}$), vô hiệu hóa hoàn toàn rào chắn độ dài của `snprintf` ở lần lặp tiếp theo! Đây là cầu nối điển hình giữa lập trình chuỗi định dạng và lỗi số nguyên.

---

## 5.3. Giải phẫu Hệ thống Số nguyên trong C/C++ & Phân loại Các Lớp Lỗ hổng

### Biểu diễn Bù Hai (Two's Complement) & Mô hình Dữ liệu LP64

Trên Linux x86-64 (chuẩn dữ liệu **LP64**: `int` 32-bit, `long` và con trỏ 64-bit), mọi số nguyên có dấu đều được biểu diễn bằng hệ **bù hai (Two's Complement)** ở tầng phần cứng. Với độ rộng $N$ bit:
- Số nguyên không dấu (`unsigned`) biểu diễn dải $[0, 2^N - 1]$.
- Số nguyên có dấu (`signed`) dùng bit có trọng số cao nhất (MSB — bit thứ $N - 1$) mang trọng số âm $-2^{N-1}$, cho dải $[-2^{N-1}, 2^{N-1} - 1]$.

Tổng hợp bảng kích thước và biên giá trị từ chuyên mục `integeroverflow` của CTF Wiki (LP64, GCC trên Linux x86-64):

| Kiểu dữ liệu C (LP64) | Độ rộng | Biên Dưới (Thập phân / Hex) | Biên Trên (Thập phân / Hex) | Ghi chú ranh giới tràn |
| :--- | :---: | :--- | :--- | :--- |
| `int8_t` / `signed char` | 1 byte | `-128` (`0x80`) | `127` (`0x7F`) | `0x7F + 1 → 0x80` (`-128`) |
| `uint8_t` / `unsigned char` | 1 byte | `0` (`0x00`) | `255` (`0xFF`) | `0xFF + 1 → 0x00` (`0`) |
| `short` (`int16_t`) | 2 byte | `-32,768` (`0x8000`) | `32,767` (`0x7FFF`) | `0x7FFF + 1 → 0x8000` (`-32768`) |
| `unsigned short` (`uint16_t`) | 2 byte | `0` (`0x0000`) | `65,535` (`0xFFFF`) | `0xFFFF + 1 → 0x0000`, `0 - 1 → 0xFFFF` |
| `int` (`int32_t`) | 4 byte | `-2,147,483,648` (`0x80000000`) | `2,147,483,647` (`0x7FFFFFFF`) | Phổ biến nhất trong lỗi kích thước/chỉ số mảng |
| `unsigned int` (`uint32_t`) | 4 byte | `0` (`0x00000000`) | `4,294,967,295` (`0xFFFFFFFF`) | Thường gặp trong header gói tin & định dạng tệp |
| `long` / `ssize_t` (`int64_t`) | 8 byte | $-2^{63}$ (`0x8000000000000000`) | $2^{63}-1$ (`0x7FFFFFFFFFFFFFFF`) | Giá trị trả về của `read()` / `write()` |
| `unsigned long` / `size_t` | 8 byte | `0` | $2^{64}-1$ (`0xFFFFFFFFFFFFFFFF`) | Kiểu tham số kích thước của `malloc()`, `memcpy()` |

### Tính "Mù Dấu" của ALU Phần cứng và Vai trò của Trình biên dịch

Một nhận thức cốt lõi mà CTF Wiki nhấn mạnh khi phân tích mã hợp ngữ là: **các lệnh cộng/trừ cơ bản (`ADD`, `SUB`) của bộ xử lý x86/x86-64 không phân biệt số có dấu hay không dấu**. Đơn vị số học logic (ALU) đơn thuần thực hiện phép cộng nhị phân modulo $2^N$ và đồng thời cập nhật hai cờ trạng thái độc lập trong thanh ghi `RFLAGS`:
- **Carry Flag (`CF`)**: Được bật (`CF = 1`) khi có nhớ/mượn vượt ra ngoài bit MSB — báo hiệu tràn trên hoặc tràn dưới theo ngữ nghĩa **không dấu** (`0xFFFF + 1 = 0x0000` bật `CF = 1`).
- **Overflow Flag (`OF`)**: Được bật (`OF = 1`) khi bit nhớ đi vào MSB khác với bit nhớ đi ra khỏi MSB — báo hiệu tràn theo ngữ nghĩa **có dấu** (`0x7FFF + 1 = 0x8000` bật `OF = 1`, trong khi `CF = 0`).

Bản thân phần cứng **không phát sinh ngoại lệ (trap)** khi `CF` hoặc `OF` được bật (trừ ngoại lệ chia cho 0 hoặc phép chia `INT_MIN / -1` gây `#DE` trên `IDIV`). Trình biên dịch là bên duy nhất diễn giải kiểu dữ liệu bằng cách phát sinh lệnh rẽ nhánh sau `CMP`: `JA`/`JB`/`JAE`/`JBE` (kiểm tra `CF` cho kiểu `unsigned`) đối lập với `JG`/`JL`/`JGE`/`JLE` (kiểm tra `SF` và `OF` cho kiểu `signed`), cũng như chọn `MOVZX` (mở rộng bằng 0) thay vì `MOVSX` (mở rộng dấu) khi nâng độ rộng toán hạng.

### Phân loại 4 Lớp Lỗ hổng Số nguyên Kinh điển

#### 1. Tràn trên & Tràn dưới Số học (Integer Overflow & Underflow)

Xảy ra khi kết quả của phép cộng, trừ hoặc nhân vượt ra ngoài khoảng biểu diễn của kiểu đích:
- **Bọc vòng không dấu (Unsigned Wrap-around)**: Được chuẩn ISO C định nghĩa chặt chẽ là phép toán đồng dư theo modulo $2^N$:
  $$(a + b) \bmod 2^N, \qquad (a - b) \bmod 2^N, \qquad (a \times b) \bmod 2^N$$
  Ví dụ với `uint32_t`: `0xFFFFFFFFU + 1U == 0U`, hoặc `0U - 1U == 0xFFFFFFFFU`.
- **Tràn số có dấu (Signed Overflow)**: Ví dụ `INT_MAX + 1` lật dấu thành `INT_MIN` (`-2147483648`), hoặc `INT_MIN - 1` lật thành `INT_MAX` (`2147483647`), hoặc phép lấy trị tuyệt đối `abs(INT_MIN)` vẫn trả về số âm vì $+2^{31}$ không nằm trong miền `int32_t`! Nghiêm trọng hơn, trong C/C++, tràn số nguyên có dấu là **Undefined Behavior (UB)** — ta sẽ giải phẫu hệ quả biên dịch cực kỳ nguy hiểm của nó trong hộp khái niệm bên dưới.

#### 2. Chuyển đổi Có dấu ↔ Không dấu (Signedness Bugs & Usual Arithmetic Conversions)

Đây là lớp lỗi "kiểm tra một phía" (Single-Sided Bounds Check) kinh điển được CTF Wiki minh họa trực tiếp:

```c
void read_packet(void) {
    int len;            /* Biến có dấu 32-bit: chấp nhận cả giá trị âm! */
    char buf[64];

    if (scanf("%d", &len) != 1) return;

    /* LỖI: Chỉ kiểm tra chặn trên (len < 64), quên kiểm tra len < 0! */
    if (len < (int)sizeof(buf)) {
        /* Tham số thứ 3 của read() có kiểu size_t (unsigned 64-bit).
         * Nếu len == -1 (0xFFFFFFFF), trình biên dịch sinh lệnh MOVSXD (sign-extend)
         * biến nó thành 0xFFFFFFFFFFFFFFFF (18 exabyte) trước khi truyền vào RDX! */
        ssize_t n = read(0, buf, len);
        (void)n;
    }
}
```

Một cạm bẫy tinh vi tương tự xuất phát từ quy tắc **Chuyển đổi Số học Thông thường (Usual Arithmetic Conversions)** và **Thăng cấp Số nguyên (Integer Promotion)** trong chuẩn C:
- Khi so sánh `int a = -1` với `size_t b = 10` trong biểu thức `if (a < b)`, `int` sẽ bị ép ngầm sang `size_t` (không dấu) trước khi so sánh. Kết quả là `(size_t)-1` (`0xFFFFFFFFFFFFFFFF`) lớn hơn `10`, nên điều kiện `(-1 < 10U)` đánh giá thành **SAI (false)**!
- Với kiểu nhỏ hơn `int` (như `uint16_t` hoặc `uint8_t`), mọi phép toán số học đều tự động thăng cấp lên `int` có dấu trước khi tính toán. Phép nhân hai giá trị `uint16_t` bằng `65535 * 65535` thực chất chạy dưới kiểu `int` 32-bit có dấu và lập tức rơi vào Signed Overflow UB thay vì bọc vòng không dấu như lập trình viên lầm tưởng.

#### 3. Cắt cụt Độ rộng (Integer Width Truncation)

Xảy ra khi một giá trị từ kiểu rộng hơn (ví dụ `size_t` 64-bit hoặc `uint32_t` 32-bit) bị gán hoặc truyền làm tham số cho kiểu hẹp hơn (`uint32_t`, `uint16_t`, hoặc `int`). Phần cứng đơn giản giữ lại các bit thấp và loại bỏ hoàn toàn các bit cao:

```c
/* Minh họa nguyên lý cắt cụt từ CTF Wiki */
void process_record(uint32_t n) {
    /* Nếu n == 0, nhánh xác thực bị đánh lừa */
    if (n == 0) { /* trạng thái bất thường */ }
}

void entry(uint64_t raw_size) {
    /* Kiểm tra trên giá trị 64-bit: raw_size = 0x100000000ULL != 0 nên vượt qua kiểm tra */
    if (raw_size == 0) return;
    /* Truyền vào tham số 32-bit: bị cắt cụt xuống 4 byte thấp -> 0x00000000 */
    process_record((uint32_t)raw_size);
}
```

Trên thực tế, lỗi cắt cụt cực kỳ nguy hiểm trong các bộ phân tích định dạng tệp (ELF, PNG, PDF, giao thức mạng) khi bước kiểm tra độ dài dùng `size_t` 64-bit nhưng trường lưu kích thước trong cấu trúc siêu dữ liệu lại là `uint16_t` hoặc `uint32_t`.

#### 4. Chuỗi Nhân quả: Tràn Số nguyên → Cấp phát Heap Thiếu Dung lượng (Heap Under-Allocation)

Trong kỹ thuật an ninh hệ thống, bản thân một phép tràn số nguyên hiếm khi trực tiếp chiếm quyền điều khiển; sức tàn phá thực sự của nó nằm ở việc **biến một lệnh kiểm tra kích thước hợp lệ thành lỗi tràn bộ đệm Heap (Heap Buffer Overflow)**. Xét hai mẫu kinh điển:

- **Mẫu A — Phép cộng thêm phần tiêu đề hoặc byte null (`malloc(len + header_size)`)**:
  ```c
  uint32_t data_len = read_u32_from_network();
  uint32_t total = data_len + 0x10;        /* Nếu data_len == 0xFFFFFFF0 -> total == 0x00! */
  char *buf = malloc(total);               /* malloc(0) vẫn thành công, trả về chunk 32 byte! */
  if (buf) {
      read_exact(fd, buf, data_len);       /* Ghi vượt hàng gigabyte vào vùng Heap kế cận! */
  }
  ```
  Như giải phẫu `malloc(0)` trong `glibc` (`ptmalloc2`) cho thấy ở Chương 6, lời gọi `malloc(0)` **không trả về `NULL`** mà trả về một con trỏ hợp lệ tới một chunk kích thước tối thiểu (`MINSIZE = 32` byte trên 64-bit). Do đó lệnh kiểm tra `if (buf == NULL)` hoàn toàn không chặn được sự cố.

- **Mẫu B — Phép nhân kích thước mảng (`malloc(count * sizeof(Item))`)**:
  Giả sử `sizeof(Item) == 64` và `count` là `uint32_t` (hoặc `size_t`). Nếu `count = 0x04000001` (với phép nhân 32-bit), tích `count * 64` bằng `0x100000040`, khi bọc vòng 32-bit chỉ còn `0x40` (64 byte — đúng 1 phần tử), nhưng vòng lặp khởi tạo phía sau vẫn chạy `count` lần (hơn 67 triệu phần tử), ghi đè toàn bộ các siêu dữ liệu chunk và đối tượng ứng dụng trên Heap.

:::concept Hành vi Không xác định (Signed Overflow UB) & Nghịch lý Tối ưu hóa Trình biên dịch
Một trong những sai lầm tai hại nhất của lập trình viên C/C++ khi tự viết mã kiểm tra tràn số nguyên có dấu là dùng phép kiểm tra "hậu kiểm" (post-check):

```c
/* MÃ KIỂM TRA VÔ HIỆU DƯỚI -O2 / -O3! */
int safe_add_broken(int a, int b) {
    if (a > 0 && b > 0 && (a + b) < 0) {
        return -1; /* Lập trình viên kỳ vọng nhánh này sẽ bắt lỗi tràn dương */
    }
    return a + b;
}
```

Theo chuẩn ISO C11 (§6.5/5) và C++20, **tràn số nguyên có dấu là Hành vi Không xác định (Undefined Behavior — UB)**. Trình biên dịch hiện đại (GCC/Clang ở `-O2`) được phép suy luận toán học dựa trên tiên đề: *"Trong mọi chương trình hợp lệ, tràn số có dấu không bao giờ xảy ra"*. Do đó, khi `a > 0` và `b > 0`, trình tối ưu hóa (Scalar Evolution / VRP — Value Range Propagation) chứng minh rằng `(a + b)` **bắt buộc phải lớn hơn 0**, suy ra điều kiện `(a + b) < 0` luôn luôn sai (`false`), và **xóa sổ hoàn toàn khối `if` phòng vệ đó khỏi mã máy đầu ra**!

Để kiểm tra tràn số nguyên có dấu một cách đúng đắn trong C chuẩn (khi không dùng intrinsic), phép kiểm tra phải là **tiền kiểm không bao giờ tự gây tràn**:
```c
if (b > 0 && a > INT_MAX - b) { /* Tràn trên */ }
if (b < 0 && a < INT_MIN - b) { /* Tràn dưới */ }
```
Hoặc tốt hơn hết, sử dụng trực tiếp các hàm số học có kiểm tra của chuẩn C23 (`<stdckdint.h>`) hoặc compiler intrinsics (`__builtin_add_overflow`) — nơi trình biên dịch phát sinh thẳng một cặp lệnh phần cứng `ADD` + `JO` (nhảy nếu cờ `OF = 1`), vừa an toàn tuyệt đối vừa có chi phí chỉ bằng 1 chu kỳ CPU.
:::

---

## 5.4. Phòng thủ Đa tầng: Trình biên dịch, Thư viện Chuẩn (`_FORTIFY_SOURCE=3`) & Kiểm chứng

Xử lý triệt để lỗ hổng chuỗi định dạng và tràn số nguyên đòi hỏi chiến lược phòng thủ chiều sâu trải rộng từ quy ước mã nguồn, cảnh báo tĩnh, gia cố runtime trong `glibc`, đến thiết kế trình cấp phát và sanitizer.

### 1. Chốt chặn Chuỗi Định dạng ở Tầng Trình biên dịch và `glibc`

- **Cờ cảnh báo bắt buộc của GCC/Clang**:
  - `-Wformat=2` (tương đương `-Wformat -Wformat-nonliteral -Wformat-security -Wformat-y2k`): Cảnh báo mọi lời gọi hàm định dạng mà chuỗi `fmt` không phải hằng chuỗi tĩnh tại thời điểm biên dịch, hoặc số lượng/kiểu đối số không khớp đặc tả.
  - `-Werror=format-security`: Biến cảnh báo chuỗi định dạng không an toàn thành **lỗi biên dịch cứng**, ngăn mã lỗi lọt vào bản dựng phát hành.
  - Gắn thuộc tính `__attribute__((format(printf, fmt_idx, arg_idx)))` cho mọi hàm ghi log biến thiên tự định nghĩa để trình biên dịch mở rộng phạm vi kiểm tra sang các wrapper tùy biến.

- **Cơ chế Gia cố `_FORTIFY_SOURCE=2` và `_FORTIFY_SOURCE=3` trong `glibc`**:
  Khi biên dịch với tối ưu hóa `-O1`/`-O2` kèm `-D_FORTIFY_SOURCE=2` (hoặc `=3` từ GCC 12 / Clang 15 / glibc 2.34 trở lên), các lời gọi `printf`, `fprintf`, `sprintf`, `snprintf` được thay thế trong tệp tiêu đề `<bits/stdio2.h>` bằng các phiên bản gia cố như `__printf_chk(flag, fmt, ...)` và `__snprintf_chk(s, maxlen, flag, slen, fmt, ...)`.
  Bên trong `vfprintf-internal.c`, khi tham số `flag > 0` (`PRINTF_FORTIFY`), `glibc` áp đặt **hai rào chắn bảo mật cực kỳ hiệu quả**:
  1. **Cấm sử dụng đặc tả `%n` từ vùng nhớ có quyền ghi (Writable Memory)**: Ngay khi bộ phân tích gặp `%n`, `%hn`, hoặc `%hhn`, nó kiểm tra cờ `_IO_FLAGS2_FORTIFY` và xác minh xem chuỗi định dạng `fmt` có nằm trong phân đoạn chỉ đọc (`read-only`, tức `.rodata`) hay không (thông qua hàm nội bộ `_readonly_area(format)` quét ánh xạ `/proc/self/maps` khi cần). Nếu chuỗi định dạng nằm trên Stack, Heap, hoặc `.data`/`.bss` (tức có khả năng bị dữ liệu người dùng ghi vào), `glibc` lập tức gọi `__libc_fatal("*** %n in writable segment detected ***")` và hủy tiến trình bằng `SIGABRT`.
  2. **Kiểm tra tính liên tục của tham số vị trí (`%k$`)**: Trong nhánh `printf_positional`, khi bật `PRINTF_FORTIFY`, nếu chuỗi định dạng nhảy cóc tham số (ví dụ chỉ dùng `%7$p` mà không có `%1$`..`%6$`), `glibc` từ chối xử lý và chấm dứt thực thi. Điều này vô hiệu hóa kỹ thuật định vị tham số trực tiếp rời rạc.
  3. **Nâng cấp của `_FORTIFY_SOURCE=3`**: Trong khi mức `2` chỉ dựa vào `__builtin_object_size()` (chỉ xác định được kích thước mảng tĩnh biết tại compile-time), mức `3` sử dụng `__builtin_dynamic_object_size()` (BDOS) — cho phép trình biên dịch truyền **biểu thức kích thước động** (ví dụ biến `n` vừa truyền vào `malloc(n)`) sang `__snprintf_chk` và `__memcpy_chk`, giúp phát hiện tràn bộ đệm động ngay tại thời điểm chạy với chi phí hiệu năng dưới 1%.

### 2. Phòng chống Lỗi Số nguyên: Số học Có kiểm tra & Sanitizers

1. **Chuẩn C23 `<stdckdint.h>` và Compiler Builtins**:
   Chuẩn ISO C23 chính thức hóa bộ ba macro an toàn `ckd_add(&res, a, b)`, `ckd_sub(&res, a, b)`, và `ckd_mul(&res, a, b)` trả về `true` nếu kết quả thực toán học không biểu diễn trọn vẹn được trong kiểu của `res` (xử lý đồng nhất cả có dấu, không dấu lẫn hỗn hợp kiểu!). Trên các hệ thống C11/C17, GCC và Clang cung cấp tương đương trực tiếp `__builtin_add_overflow`, `__builtin_sub_overflow`, `__builtin_mul_overflow`.

   ```c
   #include <stdckdint.h> /* Hoặc dùng __builtin_mul_overflow trên C11/C17 */
   #include <stdlib.h>

   void *alloc_safe_array(size_t count, size_t elem_size) {
       size_t total;
       if (ckd_mul(&total, count, elem_size)) {
           return NULL; /* Phát hiện tràn nhân bằng cờ phần cứng OF/CF */
       }
       return malloc(total);
   }
   ```

2. **Thay thế API Cấp phát Dễ tổn thương**:
   - Dùng `calloc(count, elem_size)` thay cho `malloc(count * elem_size)`: `glibc` thực hiện kiểm tra tràn nhân nội bộ (tối ưu bằng phép kiểm tra nhanh `((count | elem_size) >= HALF_INTERNAL_SIZE_T)` trước khi chia kiểm chứng) và trả về `NULL` kèm `errno = ENOMEM` nếu tràn.
   - Dùng `reallocarray(ptr, nmemb, size)` (từ glibc 2.26 / OpenBSD) thay cho `realloc(ptr, nmemb * size)`.

3. **Phát hiện Runtime bằng Sanitizer và Cờ Kiểm soát Tràn**:
   - `-fsanitize=undefined` (UBSan) kết hợp `-fsanitize=unsigned-integer-overflow` (trên Clang) và `-fsanitize-trap=undefined` (chế độ nhẹ không cần runtime lớn, phát sinh lệnh bẫy `ud2` ngay khi tràn — đủ nhanh để bật trong bản dựng sản xuất của nhân Linux và Android!).
   - `-Wconversion -Wsign-conversion -Wsign-compare`: Phát hiện sớm mọi phép ép kiểu thu hẹp độ rộng hoặc chuyển đổi dấu ngầm định trong quá trình biên dịch.
   - Lưu ý không lạm dụng `-fwrapv` như giải pháp bảo mật duy nhất: `-fwrapv` chỉ ép số nguyên có dấu bọc vòng định nghĩa rõ (loại bỏ UB để trình biên dịch không xóa phép hậu kiểm), nhưng bản thân phép bọc vòng số học vẫn có thể dẫn đến cấp phát thiếu dung lượng nếu thiếu kiểm tra biên chặt chẽ.

:::modern2026 Chuỗi Định dạng & Số học An toàn trong Hệ sinh thái 2026 | status=evolved
So với thời kỳ các bài viết nền tảng của CTF Wiki (GCC 5.4 / glibc 2.23–2.27), bức tranh phòng thủ trước lỗ hổng chuỗi định dạng và tràn số nguyên năm 2026 đã chuyển dịch căn bản từ *"phát hiện bằng kỷ luật lập trình viên"* sang *"loại bỏ bằng hệ thống kiểu tại thời điểm biên dịch và gia cố mặc định của hệ điều hành"*:

1. **Xóa sổ Format String bằng Định dạng An toàn Kiểu ở Compile-Time**:
   - Trong **C++20/23**, `std::format` và `std::print` (`<print>`) sử dụng `consteval` để phân tích chuỗi định dạng ngay tại thời điểm biên dịch, hoàn toàn loại bỏ đặc tả `%n` và yêu cầu chuỗi định dạng động phải đi qua `std::vformat` một cách tường minh.
   - Trong **Rust**, macro `println!`/`format!` mở rộng cú pháp tại compile-time thành các lời gọi kiểu hóa tĩnh; chuỗi định dạng bắt buộc là string literal, khiến lớp lỗ hổng Format String bất khả thi về mặt cú pháp.
   - Với mã C kế thừa, hầu hết các bản phân phối Linux chủ lực năm 2026 (Ubuntu, Fedora, Debian, RHEL) đã kích hoạt mặc định `-D_FORTIFY_SOURCE=3` và `-Werror=format-security` cho toàn bộ gói phần mềm hệ thống.

2. **Chuẩn hóa Kiểm tra Tràn Số nguyên trong Sản xuất**:
   - **C23 `<stdckdint.h>`** được hỗ trợ rộng rãi trên GCC 14+ và Clang 18+, biến số học có kiểm tra trở thành tiêu chuẩn di động thay vì mở rộng riêng lẻ.
   - **Rust** bật kiểm tra tràn (panic on overflow) mặc định trong cấu hình debug và cung cấp bộ phương thức tường minh `.checked_add()`, `.saturating_sub()`, `.overflowing_mul()` khiến lập trình viên buộc phải chọn ngữ nghĩa tràn thay vì mặc nhiên bỏ qua.
   - **Nhân Linux 6.x** và **Android** đã triển khai rộng rãi trình kiểm tra tràn số học nhẹ (`CONFIG_UBSAN_SIGNED_WRAP` kết hợp thuộc tính `__counted_by` của GCC 15 / Clang 18 để gắn trường độ dài động trực tiếp với mảng linh hoạt trong struct), giúp chặn đứng chuỗi nhân quả từ Integer Overflow → Heap Under-allocation ngay trước khi lệnh ghi vượt biên kịp xảy ra.
:::
