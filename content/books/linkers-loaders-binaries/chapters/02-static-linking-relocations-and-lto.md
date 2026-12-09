# Chương 2: Liên kết Tĩnh, Phân giải Ký hiệu, Tái định vị & LTO

Nếu trình biên dịch giống như những người thợ thủ công chế tác từng bánh răng đồng hồ riêng biệt trong các xưởng tách rời, thì **Trình liên kết tĩnh (Static Linker)** chính là người thợ lắp ráp trưởng nhận hàng chục chiếc hộp đối tượng (`.o`, `.a`), kiểm tra xem bánh răng nào khớp trục nào, đặt từng chi tiết vào bản thiết kế tổng thể của không gian địa chỉ, rồi khắc chính xác thông số kích thước và khoảng cách lên từng chi tiết trước khi đóng nắp thành tệp nhị phân hoàn chỉnh.

Hầu hết lỗi liên kết làm lập trình viên C/C++/Rust đau đầu — từ `multiple definition of '...'`, `undefined reference to '...'` dù đã truyền cờ `-l`, tới lỗi bí ẩn khi bật LTO hay thiếu khớp tên hàm C++ — đều bắt nguồn trực tiếp từ ba công đoạn nội bộ của trình liên kết tĩnh: **(1) Phân giải Ký hiệu (Symbol Resolution)**, **(2) Gộp Section & Quy hoạch Địa chỉ Ảo (Section Merging)**, và **(3) Vá Tái định vị & Nới lỏng Mã (Relocation Patching & Relaxation)**. Chương này mổ xẻ tường tận từng bánh răng của quy trình đó, cùng bước nhảy vọt hiện đại sang **ThinLTO**.

---

## 1. Phân giải Ký hiệu: Strong vs Weak, Tentative Definitions & C++ Name Mangling

### Lớp 1 — Bài toán & Trực giác thực tế

Khi liên kết 50 tệp `.o` do nhiều lập trình viên (và nhiều thư viện bên thứ ba) tạo ra, một tên biến hoặc tên hàm như `swap`, `log_hook` hay `errno` có thể xuất hiện ở hơn một tệp:
- Có khi một tệp **định nghĩa** thân hàm (`void foo() { ... }`), trong khi bốn tệp khác chỉ **tham chiếu** tới nó (`extern void foo();`).
- Có khi một thư viện cung cấp sẵn một hàm mặc định (`malloc` hoặc hàm xử lý ngắt `IRQ_Handler` trong firmware), nhưng muốn cho phép ứng dụng người dùng tự viết hàm cùng tên để thay thế êm ái mà không cần sửa mã nguồn thư viện.
- Hoặc tệ hơn, hai tệp vô tình định nghĩa hai biến toàn cục trùng tên `int state;` — liệu trình liên kết nên báo lỗi dừng lại hay âm thầm gộp hai biến vào chung một ô nhớ?

Để trả lời minh bạch tất cả tình huống này, trình liên kết phân loại mọi ký hiệu toàn cục thành ba hạng mức ưu tiên (**Strong**, **Weak**, **Common/Tentative**) và xử lý theo một bộ luật bất biến.

### Lớp 2 — Giải phẫu Quy tắc Strong/Weak, `-fno-common` & Itanium Name Mangling

Trong bảng ký hiệu `.symtab` (`Elf64_Sym`, kích thước 24 byte/mục), trường `st_info` mã hóa hai thuộc tính quan trọng: **Kiểu (`STT_FUNC`, `STT_OBJECT`, `STT_SECTION`)** và **Độ gắn kết (`STB_LOCAL`, `STB_GLOBAL`, `STB_WEAK`)**, kết hợp với chỉ số section `st_shndx` (`SHN_UNDEF = 0`, `SHN_COMMON = 0xfff2`, `SHN_ABS = 0xfff1`, hoặc chỉ số section thực):

```c
// Cấu trúc một bản ghi Ký hiệu trong ELF64 (.symtab và .dynsym)
typedef struct {
    uint32_t      st_name;   // Offset chuỗi tên trong .strtab (hoặc .dynstr)
    unsigned char st_info;   // (Bind << 4) | (Type & 0xf)
    unsigned char st_other;  // Visibility: STV_DEFAULT(0), STV_HIDDEN(2), STV_PROTECTED(3)
    uint16_t      st_shndx;  // Chỉ số section chứa symbol (hoặc SHN_UNDEF / SHN_COMMON)
    uint64_t      st_value;  // Offset trong section (với .o) hoặc Virtual Address (với ELF đích)
    uint64_t      st_size;   // Kích thước đối tượng/hàm (byte)
} Elf64_Sym;
```

Dựa vào thông tin trên, trình liên kết phân biệt:
- **Ký hiệu Mạnh (Strong Symbol):** Tất cả các hàm có thân cài đặt (`int add(int a, int b) { ... }`) và mọi biến toàn cục **đã khởi tạo tường minh** (kể cả `int x = 0;` đặt trong `.bss` kể từ khi bật `-fno-common`!).
- **Ký hiệu Yếu (Weak Symbol):** Ký hiệu gắn thuộc tính `__attribute__((weak))` trong GCC/Clang (hoặc hàm inline/template C++ phát sinh ở nhiều đơn vị biên dịch với cờ `STB_WEAK` / `COMDAT`), biểu thị bởi chữ `W` / `w` trong `nm`.
- **Định nghĩa Tạm (Tentative / `SHN_COMMON`):** Biến toàn cục khai báo ở phạm vi tệp *không có `extern`* và *không khởi tạo* (ví dụ `int buf_size;` ở đầu tệp `.c`).

**Bộ 3 Quy tắc Phân giải Xung đột của Linker:**
1. **Không cho phép nhiều Strong trùng tên:** Nếu có $\ge 2$ ký hiệu Strong cùng tên ở các `.o` khác nhau → Lỗi liên kết ngay lập tức: `multiple definition of '...'`.
2. **Strong luôn thắng Weak / Common:** Nếu có 1 Strong và 1 (hoặc nhiều) Weak/Common cùng tên → Chọn bản Strong, lẳng lặng loại bỏ các bản Weak/Common mà không báo lỗi.
3. **Nhiều Weak cùng tên:** Chọn một bản tùy ý (thường là bản gặp đầu tiên theo thứ tự dòng lệnh). Riêng với ký hiệu `SHN_COMMON` kiểu cũ, linker lấy bản có kích thước `st_size` lớn nhất!

Cơ chế `SHN_COMMON` từng là nguồn gốc của những lỗi ghi đè bộ nhớ cực kỳ quái dị trong C: nếu `file1.c` viết `int x;` (4 byte `COMMON`) còn `file2.c` viết `double x;` (8 byte `COMMON`) hoặc quên `extern`, linker cũ âm thầm gộp chung hai biến khác kiểu dữ liệu vào một vùng nhớ `8 byte` mà không một dòng cảnh báo!

```c
// Minh họa Weak Symbol Hook trong Hệ thống Nhúng / Thư viện chuẩn C
// file: logger_default.c
#include <stdio.h>
__attribute__((weak)) void platform_panic(const char *msg) {
    fprintf(stderr, "[DEFAULT PANIC] %s\n", msg);
}

// file: app_custom.c (Nếu liên kết cùng, Strong ghi đè hoàn toàn Weak ở trên)
void platform_panic(const char *msg) {
    // Tắt ngắt, ghi flash log khẩn cấp và reset mạch!
}
```

**C++ Name Mangling (Itanium C++ ABI):**
Vì Linker chỉ biết so khớp chuỗi tên ký hiệu phẳng trong `.symtab`/`.strtab` (nó không hiểu khái niệm `namespace`, `class`, nạp chồng hàm *function overloading* hay `template`), trình biên dịch C++ bắt buộc phải mã hóa kiểu tham số và không gian tên vào tên ký hiệu trước khi xuất ra tệp `.o`. Trên Linux, macOS và phần lớn hệ thống Unix, quy tắc này tuân theo **Itanium C++ ABI**:
- Mọi tên biến đổi đều mở đầu bằng tiền tố `_Z`.
- Tên lồng nhau (`namespace` / `class`) bọc trong `N ... E`, với mỗi đoạn kèm độ dài ký tự.
- Danh sách kiểu tham số đặt ngay sau tên hàm (`i` = `int`, `l` = `long`, `d` = `double`, `v` = `void`, `P` = pointer, `K` = `const`, `R` = reference).

Ví dụ:
- `int math::Vec2::dot(int, int)` → **`_ZN4math4Vec23dotEii`** (`N` + `4math` + `4Vec2` + `3dot` + `E` + `ii`).
- `void print(const char*, int)` → **`_Z5printPKci`** (`5print` + `P`(pointer) + `K`(const) + `c`(char) + `i`(int)).
- Khi muốn hàm C++ giao tiếp với mã C hoặc `dlsym("my_hook")`, lập trình viên bắt buộc bọc **`extern "C"`** để tắt Name Mangling, giữ nguyên tên gốc `my_hook` (đổi lại mất khả năng overload). Bạn có thể dịch ngược mọi tên mangle trên terminal bằng `c++filt _ZN4math4Vec23dotEii` hoặc `nm -C`.

### Lớp 3 — Đánh giá 2026 & Trade-offs

:::modern2026 Bước ngoặt `-fno-common` & C++20 Modules trong Linking | status=evolved
Từ **GCC 10** và **Clang 11** trở đi (mặc định toàn diện năm 2026), trình biên dịch C chuyển từ `-fcommon` sang **`-fno-common`**. Mọi khai báo `int x;` không có `extern` đều bị compiler đẩy thẳng vào `.bss` dưới dạng ký hiệu **Strong** ngay trong `.o`, chấm dứt vĩnh viễn kiểu lỗi gộp `COMMON` âm thầm tồn tại suốt 40 năm lịch sử C. Trong C++, cơ chế `COMDAT` (`SHF_GROUP`) cho phép các hàm `inline`, bảng ảo `vtable` và thể hiện `template` sinh trùng lặp ở hàng trăm tệp `.o` nhưng chỉ giữ lại **đúng một bản duy nhất** ở tệp thực thi cuối, giúp tránh phình mã nhưng vẫn khiến bước đọc/lọc hàng chục nghìn `COMDAT` symbol trở thành gánh nặng lớn cho linker khi biên dịch C++ quy mô lớn — động lực thúc đẩy C++20 Modules (`BMI`) và các linker song song như `lld`/`mold`.
:::

---

## 2. Cơ chế Quét Một Chiều Thư viện Tĩnh (`.a`) & Bẫy Thứ tự Liên kết

### Lớp 1 — Bài toán & Trực giác thực tế

Một tệp thư viện tĩnh như `libc.a` hoặc `libcrypto.a` chứa hàng trăm hoặc hàng nghìn hàm. Nếu chương trình của bạn chỉ gọi đúng một hàm `sqrt()`, hẳn bạn không muốn trình liên kết sao chép cả nghìn hàm khác như `printf`, `qsort` hay `malloc` vào tệp thực thi gây phình dung lượng từ 20 KB lên 5 MB.

Do đó, tệp lưu trữ tĩnh **`.a` (*Static Archive*, tạo bằng công cụ `ar`)** thực chất chỉ là một gói đóng gói thô nối hàng trăm tệp `.o` riêng lẻ (`add.o`, `sqrt.o`, `sin.o`...) kèm một bảng mục lục ở đầu kho (ký hiệu `/`, tạo bởi `ranlib` hoặc `ar rcs`) ánh xạ *tên ký hiệu → thành viên `.o` chứa nó*. Nhưng chính cách tối ưu hóa bộ nhớ của trình liên kết cổ điển khi quét kho `.a` lại đẻ ra một trong những cái bẫy kinh điển nhất lịch sử lập trình C/C++.

### Lớp 2 — Giải phẫu Thuật toán Quét Trái-sang-Phải (`U` / `D` Sets)

Trình liên kết truyền thống (`GNU ld`) duy trì ba tập hợp ký hiệu trong suốt một lượt quét các tệp đầu vào từ trái sang phải trên dòng lệnh:
- **`E`**: Tập hợp các tệp đối tượng `.o` sẽ được đưa vào tệp thực thi đầu ra.
- **`U`**: Tập hợp các ký hiệu đang **chưa được định nghĩa (*Undefined*)** cần phải đi tìm.
- **`D`**: Tập hợp các ký hiệu **đã được định nghĩa (*Defined*)** từ các tệp đã chấp nhận vào `E`.

Quy trình quét từng đối số `f` từ trái qua phải:
1. **Nếu `f` là một tệp `.o` lẻ:** Linker **luôn luôn** đưa `f` vào `E`. Các ký hiệu `f` định nghĩa được thêm vào `D` (và xóa khỏi `U` nếu đang cần); các ký hiệu mới mà `f` cần dùng (chưa có trong `D`) được thêm vào `U`.
2. **Nếu `f` là một tệp lưu trữ tĩnh `.a`:** Linker **không bao giờ** đưa cả kho `.a` vào `E`. Nó chỉ tra bảng mục lục của `.a` xem có thành viên `.o` nào định nghĩa được ít nhất một ký hiệu **đang nằm sẵn trong `U` tại đúng thời điểm đó** không! Nếu có, thành viên `.o` đó được rút ra đưa vào `E`, cập nhật lại `D` và `U` (và lặp nội bộ bên trong chính tệp `.a` đó tới khi ổn định), rồi **bỏ hẳn tệp `.a` đó lại phía sau và không bao giờ quay lại nhìn nó nữa**!

Hãy theo dõi hai lệnh dưới đây để thấy kết quả trái ngược hoàn toàn:

```bash
# Tình huống SAI: Đặt libmath.a trước main.o
cc -static libmath.a main.o -o app_fail
# Bước 1: Gặp libmath.a -> Lúc này tập U = {} (trống rỗng!) -> Không rút bất kỳ .o nào!
# Bước 2: Gặp main.o    -> Đưa vào E; thêm add_scaled vào U.
# Bước 3: Kết thúc duyệt -> Tập U vẫn còn {add_scaled} -> BÁO LỖI: undefined reference to `add_scaled'!

# Tình huống ĐÚNG: Đặt tệp .o trước, thư viện .a ở sau
cc -static main.o libmath.a -o app_ok
# Bước 1: Gặp main.o    -> U = {add_scaled}, D = {main}
# Bước 2: Gặp libmath.a -> Thấy math.o định nghĩa add_scaled trong U -> Rút math.o vào E! U = {} -> THÀNH CÔNG!
```

Vậy điều gì xảy ra nếu `libA.a` gọi một hàm trong `libB.a`, nhưng `libB.a` lại gọi ngược một hàm khác nằm trong `libA.a` (phụ thuộc vòng tròn *circular dependency*)? Dù bạn xếp `libA.a libB.a` hay `libB.a libA.a`, một lượt quét đơn đều thất bại! Giải pháp chuẩn trên GNU `ld` là bọc hai thư viện vào nhóm lặp **`-Wl,--start-group libA.a libB.a -Wl,--end-group`** (viết tắt `-( ... -)`), buộc linker duyệt vòng lặp qua nhóm đó cho tới khi không còn ký hiệu mới nào được giải quyết. (Hoặc nếu bạn cần ép nạp toàn bộ mọi `.o` trong một tệp `.a` — ví dụ thư viện chứa các plugin tự đăng ký qua `__attribute__((constructor))` — hãy dùng cờ **`-Wl,--whole-archive libplugins.a -Wl,--no-whole-archive`**).

### Lớp 3 — Đánh giá 2026 & Trade-offs

Hành vi quét một chiều trái-sang-phải của GNU `ld` vốn ra đời từ thập niên 1970–1980 để chạy vừa trong vài trăm kilobyte RAM bằng cách không giữ bảng chỉ mục của các `.a` đã đi qua. Trong kỷ nguyên 2026, các trình liên kết hiện đại như **LLVM `lld`**, **`mold`** và trình liên kết trên macOS/Windows mặc định giữ toàn bộ bảng ký hiệu các tệp `.a` trong bộ nhớ để phân giải độc lập thứ tự (trừ khi bạn ép cờ tương thích ngược). Tuy nhiên, hệ thống build đa nền tảng (CMake, Bazel, Cargo, Make) vẫn luôn xuất danh sách liên kết theo đúng thứ tự phụ thuộc topo từ cao xuống thấp để tương thích tuyệt đối với GNU `ld` trên mọi bản phân phối Linux.

---

## 3. Hợp nhất Section, Bố cục Ảo & Toán học Tái định vị (`S + A - P`)

### Lớp 1 — Bài toán & Trực giác thực tế

Khi toàn bộ các tệp `.o` cần thiết đã nằm gọn trong tập `E` và không còn ký hiệu nào bị thiếu, trình liên kết tiến hành hai bước cuối cùng để biến đống mảnh ghép rời rạc thành một tệp thực thi hợp lệ:
1. **Bước A — Gộp Section & Quy hoạch Địa chỉ Ảo:** Gom toàn bộ `.text` của mọi tệp `.o` xếp nối đuôi nhau thành một `.text` lớn duy nhất; gom toàn bộ `.rodata`, `.data`, `.bss` tương ứng; rồi gán địa chỉ ảo thực tế (hoặc offset tương đối từ `0x0` nếu bật PIE) sao cho thỏa mãn căn chỉnh trang bộ nhớ `0x1000`.
2. **Bước B — Vá Tái định vị (Relocation Patching):** Tại thời điểm hợp dịch, mỗi vị trí tham chiếu hàm hoặc biến toàn cục chỉ là các byte `00 00 00 00` đi kèm một bản ghi `Elf64_Rela`. Giờ đây, mọi section và mọi ký hiệu đều đã có địa chỉ ảo chính xác. Linker duyệt từng bản ghi `Elf64_Rela`, tính ra con số 32-bit hoặc 64-bit thật rồi ghi đè trực tiếp lên các byte chỗ trống trong vùng `.text` hoặc `.data`.

### Lớp 2 — Giải phẫu `Elf64_Rela`, Công thức Toán học & Kịch bản Số học Thực tế

Trên các kiến trúc 64-bit hiện đại (x86-64, ARM64, RISC-V), mỗi bản ghi tái định vị chuẩn kiểu **`Elf64_Rela`** chiếm đúng **24 byte** (được lưu trong `.rela.text`, `.rela.data` bên trong tệp `.o`):

```c
// Bản ghi Tái định vị có Addend tường minh (24 byte trong <elf.h>)
typedef struct {
    uint64_t r_offset;  // Offset tính từ đầu section cần vá (trong .o) hoặc VA (trong .so/PIE)
    uint64_t r_info;    // (ELF64_R_SYM(r_info) = chỉ số symbol | ELF64_R_TYPE(r_info) = kiểu vá)
    int64_t  r_addend;  // Hằng số bù có dấu A (ví dụ -4 trên x86-64 PC-relative)
} Elf64_Rela;
```

Hãy nắm thuộc lòng các ký hiệu chuẩn của tài liệu ABI khi đọc bảng công thức vá tái định vị:
- **$S$ (Symbol):** Địa chỉ ảo cuối cùng của ký hiệu mục tiêu (sau khi gộp section).
- **$A$ (Addend):** Trường `r_addend` nằm trong `Elf64_Rela` (giá trị có dấu 64-bit).
- **$P$ (Place):** Địa chỉ ảo của chính vị trí ô nhớ đang bị sửa đổi (tính bằng `output_section_vaddr + section_merge_offset + r_offset`).
- **$L$ (PLT Entry):** Địa chỉ ảo của trạm nhảy `.plt` đại diện cho ký hiệu đó (khi gọi hàm động).
- **$G$ (GOT Offset):** Độ lệch tới ô nhớ chứa con trỏ của ký hiệu bên trong bảng `.got`.
- **$\text{GOT}$:** Địa chỉ nền của bảng Global Offset Table.

:::concept Bốn Kiểu Relocation Quan trọng Nhất trên x86-64 & RISC-V
| Kiến trúc & Tên Kiểu Relocation | Công thức Toán học | Lệnh Máy Điển hình & Ý nghĩa |
| :--- | :--- | :--- |
| **`R_X86_64_PC32`** | $\text{word32} = S + A - P$ | `mov eax, [rip + disp32]` / `lea rdi, [rip + disp32]` — Tham chiếu dữ liệu hoặc biến toàn cục tương đối theo thanh ghi `RIP` (phạm vi $\pm 2\text{ GiB}$). |
| **`R_X86_64_PLT32`** | $\text{word32} = L + A - P$ (hoặc $S + A - P$ nếu nội bộ) | `call func` (`0xE8 disp32`) — Nếu `func` nằm cùng tệp thực thi, linker vá trực tiếp về hàm `S` không qua PLT! Nếu `func` ở `.so` ngoài, `L` là entry `.plt`. |
| **`R_X86_64_REX_GOTPCRELX`** | $\text{word32} = G + \text{GOT} + A - P$ (hoặc tối ưu **Relax** thành `lea`) | `mov rax, [rip + foo@GOTPCREL]` (`48 8b 05 ...`) — Nạp địa chỉ biến thông qua GOT. Nếu linker biết `foo` nằm nội bộ không bị interpose, nó sửa opcode `0x8b` thành `0x8d` (`lea`) để bỏ luôn 1 lần đọc RAM! |
| **`R_RISCV_PCREL_HI20`** + **`R_RISCV_PCREL_LO12_I`** | $\text{HI20} = \text{hi20}(S + A - P_{HI})$<br>$\text{LO12} = \text{lo12}(S + A - P_{HI})$ | Cặp lệnh `auipc a0, %pcrel_hi(sym)` + `addi a0, a0, %pcrel_lo(label)` — Lưu ý tinh tế: trường ký hiệu của `LO12` trỏ vào **nhãn của chính lệnh `auipc` ($P_{HI}$)** chứ không trỏ thẳng vào `sym`! |
:::

**Kiểm chứng Bằng Số học Hex Chính xác (Gắn liền Lab Tương tác Ch.02):**

Xét hai tệp đối tượng `main.o` và `math.o` khi hợp nhất bằng hai kịch bản:
- **Kịch bản A (Static Fixed-Base `-no-pie`, `ET_EXEC`):** Base chương trình tại `0x400000`. Sau khi gộp section và căn trang `0x1000`, `.text` bắt đầu tại `0x401000`, `.data` tại `0x403000`.
  - `main.o(.text)` (kích thước `0x40` byte) đặt từ `0x401000` → `0x40103F`.
  - `math.o(.text)` đặt liền sau tại `0x401040` → hàm `add_scaled` có địa chỉ cuối cùng **$S = \text{0x401040}$**.
  - `math.o(.data)` bắt đầu tại `0x403000` → biến `g_scale` có địa chỉ **$S_{\text{scale}} = \text{0x403000}$**.
  - Bên trong `main.o(.text)`, ở offset `r_offset = 0x0f` là phần toán hạng 4 byte của lệnh `call add_scaled` (lệnh 5 byte nằm từ `0x40100e` đến `0x401012`, lệnh kế tiếp tại `0x401013`). Bản ghi `R_X86_64_PLT32` ghi `r_addend = -4`.
  - Tính địa chỉ vá: $P = \text{0x401000} + \text{0x0f} = \mathbf{0x40100F}$.
  - Áp dụng công thức $S + A - P$:
    $$\text{Patch}_{\text{call}} = \text{0x401040} + (-4) - \text{0x40100F} = \text{0x401040} - \text{0x401013} = \mathbf{0x0000002D}$$
  - Tại offset `r_offset = 0x15` là toán hạng 4 byte của `mov edx, [rip + disp32]` (lệnh 6 byte từ `0x401013` đến `0x401018`, lệnh kế tiếp tại `0x401019`) tham chiếu `g_scale` với `R_X86_64_PC32`, `r_addend = -4`:
    $$P_{\text{data}} = \text{0x401000} + \text{0x15} = \text{0x401015}$$
    $$\text{Patch}_{\text{data}} = \text{0x403000} + (-4) - \text{0x401015} = \text{0x403000} - \text{0x401019} = \mathbf{0x00001FE7}$$
  - Kiểm tra ngược lại ở CPU lúc thực thi! Khi CPU chạy đến `0x401013` (`mov edx, [rip + 0x1fe7]`), thanh ghi `%rip` đang trỏ tới lệnh kế tiếp là `0x401019`. Địa chỉ hiệu dụng CPU đọc là `0x401019 + 0x1fe7 = 0x403000` — **khớp chính xác từng byte với `g_scale`**!

- **Kịch bản B (Bật `-fPIE`, `ET_DYN`):** Chương trình liên kết tương đối từ base `0x000000`. Giả sử `.text` đặt tại offset `0x1100` và `.data` tại `0x4000` (`main` ở `0x1100`, `add_scaled` ở `0x1140`, `g_scale` ở `0x4000`).
  - Lệnh `call add_scaled`: $P = \text{0x110F}$, $S = \text{0x1140}$, kết quả vá vẫn là $\text{0x1140} - 4 - \text{0x110F} = \mathbf{0x0000002D}$!
  - Lệnh `mov edx, [rip + disp32]` tới `g_scale`: $P = \text{0x1115}$, $S = \text{0x4000}$, kết quả vá là $\text{0x4000} - 4 - \text{0x1115} = \mathbf{0x00002EE7}$.
  - Và điểm kỳ diệu nhất: khi nhân Linux dùng ASLR nạp toàn bộ tệp PIE này lên bất kỳ địa chỉ ngẫu nhiên nào (ví dụ `0x555555554000`), khoảng cách giữa `.text` và `.data` không đổi nên **cả hai giá trị vá `0x2D` và `0x2EE7` đều đúng vĩnh viễn mà không cần sửa lại một bit nào trong `.text` lúc chạy**!

**Đoạn script Python kiểm chứng trực tiếp công thức `R_X86_64_PC32` & `R_RISCV_PCREL`:**

```python
# file: verify_reloc_math.py -> python3 verify_reloc_math.py
def patch_x86_pc32(S: int, A: int, P: int) -> int:
    val = (S + A - P) & 0xFFFFFFFF
    return val if val < 0x80000000 else val - 0x100000000

def patch_riscv_pcrel(S: int, A: int, P_hi: int):
    # Lưu ý quan trọng: vì addi (lo12) mở rộng dấu bit 11!
    # Nếu bit 11 của offset bằng 1 (lo12 âm), hi20 phải cộng bù +0x1000 (+1 vào phần cao)
    offset = S + A - P_hi
    hi20 = ((offset + 0x800) >> 12) & 0xFFFFF
    lo12 = offset & 0xFFF
    if lo12 >= 0x800:
        lo12 -= 0x1000
    reconstructed = P_hi + (hi20 << 12) + lo12
    assert reconstructed == S + A
    return hi20, lo12

print("x86 call add_scaled:", hex(patch_x86_pc32(0x401040, -4, 0x40100f)))
print("x86 mov  g_scale   :", hex(patch_x86_pc32(0x403000, -4, 0x401015)))
hi, lo = patch_riscv_pcrel(0x12810, 0, 0x10000)
print(f"RV64 hi20=0x{hi:x}, lo12={lo} (tổng ghép: 0x{0x10000 + (hi<<12) + lo:x})")
```

Hãy chú ý chi tiết tuyệt đẹp trong hàm `patch_riscv_pcrel` ở trên: vì lệnh `addi` 12-bit trên RISC-V mở rộng dấu bit thứ 11 (giá trị từ `-2048` đến `+2047`), nên nếu 12 bit thấp của khoảng cách mang giá trị $\ge \text{0x800}$ (âm), trình liên kết bắt buộc phải cộng bù `0x800` khi cắt `hi20` để phần `auipc` bù trước `+4096` rồi `addi` trừ đi phần dư âm — đây chính là quy tắc `((offset + 0x800) >> 12)` kinh điển trong các trình hợp dịch và liên kết RISC-V (`computer-architecture-riscv`, `Ch.02`).

**Linker Scripts (`ld --verbose`):**
Ai quy định `.text` nằm ở `0x401000`, `.rodata` đứng sau `.text`, hay ký hiệu `_end` và `__bss_start` tự động sinh ra dù không có trong code C? Đó là **Linker Script** (ngôn ngữ cấu hình cho Linker). Trong nhân hệ điều hành (như `xv6-os` hay Linux kernel) và firmware nhúng, kỹ sư tự viết Linker Script (`.ld`) để điều khiển từng địa chỉ Flash/SRAM:

```text
/* Trích đoạn Linker Script điển hình cho kernel/embedded */
ENTRY(_start)
SECTIONS {
    . = 0x80200000;                  /* Bộ đếm vị trí (Location Counter '.') */
    .text : ALIGN(4096) {
        *(.text.boot)                /* Đặt mã khởi động lên đầu tiên */
        *(.text .text.*)             /* Gộp mọi .text từ các tệp .o */
    }
    PROVIDE(etext = .);              /* Xuất ký hiệu etext cho mã C đọc được */
    .rodata : ALIGN(4096) { *(.rodata .rodata.*) }
    .data   : ALIGN(4096) { *(.data .data.*) }
    .bss    : ALIGN(4096) {
        __bss_start = .;
        *(.bss .bss.*) *(COMMON)
        __bss_end = .;               /* Mã boot C dùng [__bss_start .. __bss_end) để memset 0! */
    }
}
```

---

## 4. Linker Relaxation & Tối ưu hóa Toàn chương trình lúc Liên kết (LTO / ThinLTO)

### Lớp 1 — Bài toán & Trực giác thực tế

Trình biên dịch khi dịch một tệp `.c` riêng lẻ luôn phải **bi quan về khoảng cách địa chỉ**. Vì không biết hàm đích cách bao xa hay nằm ngoài thư viện `.so`, compiler thường phát ra chuỗi lệnh dài an toàn nhất:
- Trên x86-64, với cờ PIC/tối ưu tổng quát, compiler đôi khi phát lệnh `mov rax, [rip + foo@GOTPCREL]` đi vòng qua bảng GOT dù thực tế `foo` nằm ngay trong cùng chương trình.
- Trên RISC-V (`RV64`), để gọi bất kỳ hàm nào hoặc lấy địa chỉ biến toàn cục bất kỳ trong không gian 32-bit PC-relative, compiler luôn phát cặp **2 lệnh 8 byte** là `auipc + jalr` (hoặc `auipc + addi`). Nhưng sau khi Linker gộp tất cả `.o` lại, 90% lời gọi hàm cách nhau chưa tới $\pm 1\text{ MiB}$ (nhảy gọn bằng **1 lệnh `jal` 4 byte** hoặc nén RVC 2 byte!), hoặc biến toàn cục nằm trong tầm $\pm 2\text{ KiB}$ của thanh ghi con trỏ toàn cục `gp` (`x3`).
- Tương tự, compiler cũng không thể **nội tuyến (inline)** một hàm `fast_hash()` định nghĩa ở `hash.c` vào vòng lặp nóng trong `main.c` vì nó chỉ thấy mỗi tệp `.o` đơn lẻ.

### Lớp 2 — Cơ chế Linker Relaxation & Kiến trúc Full LTO vs ThinLTO

**1. Linker Relaxation (Nới lỏng & Co gọn Mã lúc Liên kết):**
- **Trên x86-64 (`R_X86_64_REX_GOTPCRELX`):** Trình biên dịch giữ nguyên kiểu relocation đặc biệt `GOTPCRELX`. Khi liên kết tệp thực thi tĩnh hoặc hàm nội bộ ẩn (`hidden`), thay vì tra bộ nhớ qua GOT (`mov rax, [rip+disp]` — opcode `0x48 0x8b 0x05`), trình liên kết **sửa thẳng mã opcode trên tệp nhị phân** thành `lea rax, [rip+disp]` (`0x48 0x8d 0x05`), loại bỏ hoàn toàn một lần truy cập RAM qua GOT! Với lời gọi gián tiếp `call *foo@GOTPCREL(%rip)` (6 byte `ff 15 ...`), linker có thể biến nó thành `67 e8 ...` hoặc `e8 ... 90` (`call rel32; nop`).
- **Trên RISC-V (`R_RISCV_RELAX`):** Đây là kiến trúc phụ thuộc nặng nhất vào Linker Relaxation. Ngay sau bản ghi `R_RISCV_CALL_PLT` (`auipc ra, hi20; jalr ra, lo12(ra)`), trình hợp dịch gắn thêm một bản ghi `R_RISCV_RELAX`. Nếu khoảng cách cuối cùng nằm trong tầm $\pm 1\text{ MiB}$, Linker **xóa hẳn lệnh `auipc` (cắt bớt 4 byte ngay giữa section `.text`!)** chỉ giữ lại một lệnh `jal` (hoặc `c.j`). Nếu biến toàn cục nằm gần thanh ghi `__global_pointer$` (`gp`), cặp `auipc + lw` bị rút gọn thành `lw a0, offset(gp)`. **Cái giá kỹ thuật rất đắt:** vì Linker cắt xén bớt byte ngay giữa section `.text`, địa chỉ của mọi lệnh đứng sau bị trượt lên trên, buộc Linker phải tính lại toàn bộ `r_offset`, địa chỉ ký hiệu, bảng `.eh_frame` và thông tin `.debug_line` qua nhiều lượt lặp!

**2. LTO (Link-Time Optimization) — Full LTO vs ThinLTO:**
Khi bật cờ `-flto`, tệp `.o` mà `clang` hoặc `gcc` sinh ra **không còn chứa mã máy thực thi ở `.text`**! Thay vào đó, nó bọc mã trung gian **LLVM Bitcode** (bên trong section `.llvmbc` của ELF) hoặc **GIMPLE IR** (GCC `.gnu.lto_*`). Chỉ tới bước gọi Linker (qua `LLVMgold` plugin hoặc tích hợp sẵn trong `lld`/`mold`), toàn bộ các mô-đun IR mới được hợp nhất để thực hiện **Inlining xuyên tệp, Dead Code Elimination toàn cục và Devirtualization** trước khi sinh mã máy cuối cùng:

```text
[Full LTO]:    a.o(IR) + b.o(IR) + c.o(IR) ──► Hợp nhất thành 1 đồ thị IR khổng lồ
                                               ──► 1 luồng tối ưu hóa (tốn RAM/CPU khủng!)
                                               ──► Chia mảnh CodeGen

[ThinLTO]:     a.o(IR + Summary) ─┐
               b.o(IR + Summary) ─┼─► Pha ThinLink (siêu nhanh): chỉ đọc bảng Summary
               c.o(IR + Summary) ─┘   nhỏ gọn để lập đồ thị gọi hàm & quyết định Import
                                      │
                       ┌──────────────┼──────────────┐
                       ▼              ▼              ▼  (Chạy SONG SONG đa nhân!)
                  [Worker 1: a.o] [Worker 2: b.o] [Worker 3: c.o]
                  Tự nhập hàm cần inline từ file bạn -> Sinh ELF .o thật
                                      │
                                      ▼
                            Linker ghép tệp cuối
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong sản xuất năm 2026 (`clang -flto=thin -fuse-ld=lld` hoặc `mold`), **ThinLTO là lựa chọn mặc định thống trị** cho mọi dự án C++ và Rust quy mô lớn (LLVM, Chromium, Firefox, nhân Linux): nó đạt ~95% mức tăng hiệu năng của Full LTO (thường nhanh hơn 5%–12% so với `-O2/-O3` không LTO nhờ khả năng inline các hàm tiện ích nhỏ xuyên tệp `.cpp`), nhưng vẫn giữ được thời gian build và lượng tiêu thụ RAM mở rộng tuyến tính trên máy đa nhân. Chỉ những nhị phân nhúng siêu nhỏ hoặc benchmark tối ưu cực hạn cuối cùng mới dùng Full LTO. Đồng thời, một hệ quả cần chú ý khi dùng `-flto`: nếu không cẩn thận đặt cờ `-ffunction-sections -fdata-sections` kết hợp `-Wl,--gc-sections` hoặc `ar` truyền thống nhận định dạng bitcode qua plugin (`llvm-ar`), công cụ `nm` hoặc `objdump` thông thường trên tệp `.o` LTO sẽ báo không thấy mã máy!

---

## 5. Tổng kết Chương 2 & Điểm Kiểm chứng Tương tác

Đến đây, bạn đã nắm trọn quy trình biến nhiều tệp `.o` độc lập thành một khối mã thống nhất:
- Cách Linker dùng bảng `.symtab` phân xử xung đột giữa **Strong**, **Weak** và **Common (`-fno-common`)**, đồng thời giải mã tên C++ bị **Itanium Name Mangling**.
- Lý do kỹ thuật khiến lệnh gọi thư viện tĩnh **`.a`** đặt sai thứ tự từ trái sang phải gây lỗi `undefined reference`, và cách phá vòng lặp bằng `--start-group ... --end-group`.
- Cách đọc công thức tái định vị **$S + A - P$** để giải thích từng byte opcode trong `objdump -dr`, sự khác biệt giữa `-no-pie` (`0x400000`) và `-fPIE` (`0x0`), cũng như cách Linker hiện đại tối ưu hóa mã ngay lúc liên kết qua **Relaxation** và **ThinLTO**.

Ở **Chương 3**, chúng ta sẽ bước ra khỏi thế giới liên kết tĩnh khép kín để đối mặt với bài toán phức tạp và thú vị bậc nhất của hệ điều hành hiện đại: **Làm sao chia sẻ một bản `libc.so.6` hay `kernel32.dll` duy nhất giữa hàng trăm tiến trình đang chạy song song ở những địa chỉ hoàn toàn khác nhau?** Đó là vương quốc của **PIC, GOT/PLT, RELRO và Windows PE IAT/EAT**.
