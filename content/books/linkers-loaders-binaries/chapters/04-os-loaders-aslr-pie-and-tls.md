# Chương 4: Bộ nạp Hệ điều hành (`execve` / Windows Loader), ASLR, PIE & TLS

Mọi quy tắc liên kết tĩnh hay liên kết động ở các chương trước mới chỉ tạo ra một **tệp dữ liệu tĩnh nằm im trên đĩa cứng**. Để tệp nhị phân đó cất bước chạy thành một tiến trình sống trong bộ nhớ ảo, hệ điều hành phải thực hiện một vở kịch dàn dựng cực kỳ tinh vi thông qua lời gọi hệ thống **`execve()`** trên Linux (hoặc cặp `NtCreateUserProcess` + `ntdll!LdrInitializeThunk` trên Windows). Nếu ví Linker là kiến trúc sư thiết kế bản vẽ ngôi nhà, thì **OS Loader (Bộ nạp Hệ điều hành)** chính là đội thi công đọc bản vẽ `Program Header`, chọn khu đất ngẫu nhiên giữa thành phố bộ nhớ ảo (`ASLR`), dựng các bức tường bảo vệ phần cứng (`W^X` / NX), cấp phát kho chứa riêng cho từng luồng làm việc (`TLS`), rồi mới bật công tắc điện trao quyền cho mã ứng dụng chạy.

Chương này đi sâu vào bên trong nhân Linux (`fs/binfmt_elf.c` → `load_elf_binary`), cấu trúc **Auxiliary Vector**, cơ chế ngẫu nhiên hóa **PIE + ASLR** (cùng chuẩn nén `DT_RELR` mới), kỹ thuật chèn hàm **`LD_PRELOAD`** và **`dlopen`**, nội tại 4 mô hình **Thread-Local Storage (TLS)**, và cơ chế nạp DLL cùng cái bẫy khét tiếng **Loader Lock** của Windows `ntdll`.

---

## 1. Giải phẫu `execve()` & Hàm Nhân `load_elf_binary` trên Linux

### Lớp 1 — Bài toán & Trực giác thực tế

Trong sách giáo trình hệ điều hành (`ostep`, `Ch.01` và `Ch.03`), ta đã biết tiến trình mới được tạo bằng cặp `fork()` + `execve()`, trong đó `execve(pathname, argv, envp)` xóa sạch không gian địa chỉ cũ của tiến trình hiện tại và thay thế bằng một chương trình mới hoàn toàn. Nhưng cụ thể bên trong hạt nhân Linux, hàm `load_elf_binary()` thực hiện những bước nào trong vài chục micro-giây trước khi tiến trình quay về User Space?

Nhiều người mới lầm tưởng rằng: *"Nhân đọc cả tệp thực thi vào RAM, rồi nhân tự động nạp luôn `libc.so.6` và nhảy thẳng vào hàm `main()`"*. **Cả ba ý trong câu đó đều sai!**
1. Nhân Linux **không copy toàn bộ tệp vào RAM ngay**; nó chỉ tạo các cấu trúc ánh xạ bộ nhớ ảo (*Virtual Memory Areas — VMA*) qua cơ chế `mmap` (Demand Paging: trang nào chạm tới mới đọc từ đĩa vào RAM).
2. Nhân Linux **không bao giờ tự đọc `DT_NEEDED` hay nạp `libc.so.6`**! Nếu tệp có liên kết động, nhân chỉ nạp duy nhất trình thông dịch động (thường là `/lib64/ld-linux-x86-64.so.2`) dựa vào thẻ `PT_INTERP` rồi đẩy phần việc nạp `libc` về cho không gian người dùng!
3. Nhân Linux **không nhảy vào `main()`, thậm chí với chương trình động còn không nhảy vào `_start` của chương trình** — điểm nhảy đầu tiên từ Kernel Space trở ra User Space là địa chỉ `e_entry` của **`ld-linux.so`**!

### Lớp 2 — Quy trình 6 Bước của `load_elf_binary` & Cấu trúc Auxiliary Vector (`auxv`)

Khi `execve("./app", argv, envp)` kích hoạt `fs/binfmt_elf.c`, nhân Linux thực hiện tuần tự 6 công đoạn chuẩn xác sau:

```text
  [Kernel Space: load_elf_binary()]
    1. Đọc 128 byte đầu tệp -> Khớp magic "\x7fELF" -> Đọc toàn bộ Elf64_Phdr.
    2. Tìm PT_INTERP (nếu có): mở tệp "/lib64/ld-linux-x86-64.so.2", kiểm tra tính hợp lệ.
    3. Tìm PT_GNU_STACK: Kiểm tra bit PF_X -> thiết lập READ_IMPLIES_EXEC hay khóa Stack NX (RW-).
    4. flush_old_exec(): Hủy toàn bộ vùng nhớ VMA cũ của tiến trình trước; giữ lại bảng File Descriptor.
    5. Ánh xạ từng PT_LOAD của chương trình qua elf_map() (mmap gắn inode + trang 0x00 cho .bss):
       - Nếu e_type == ET_EXEC: nạp đúng địa chỉ cố định p_vaddr (thường 0x400000).
       - Nếu e_type == ET_DYN (PIE): sinh load_bias = arch_mmap_rnd() (vd: 0x555555554000)
         rồi mmap mọi đoạn PT_LOAD tại (load_bias + p_vaddr)!
    6. Nếu có PT_INTERP -> load_elf_interp() mmap ld-linux.so tại vùng khác (vd: 0x7ffff7fc0000).
    7. create_elf_tables(): Cấp phát Stack (RW- nhờ NX), đẩy argc, argv[], envp[], và
       Auxiliary Vector (AT_PHDR, AT_ENTRY, AT_BASE, AT_RANDOM...) lên đỉnh Stack!
    8. start_thread(regs, elf_entry, stack_top):
       - Nếu tĩnh hoàn toàn: elf_entry = app.e_entry
       - Nếu có PT_INTERP:  elf_entry = ld_linux.load_bias + ld_linux.e_entry
       ──► Trả về User Space, CPU bắt đầu chạy ở điểm vào của ld-linux.so!
```

**Chính sách Bảo vệ `W^X` (*Write XOR Execute*) & `PT_GNU_STACK`:**
Một nguyên tắc vàng của bộ nạp hiện đại là **không bao giờ để bất kỳ trang bộ nhớ nào vừa có quyền Ghi (`W`) vừa có quyền Thực thi (`X`) cùng lúc**. Khi nhân duyệt bảng Program Header:
- Segment chứa `.text`/`.plt` chỉ nhận `PROT_READ | PROT_EXEC` (`R-X`).
- Segment chứa `.data`/`.bss`/`.got` chỉ nhận `PROT_READ | PROT_WRITE` (`RW-`).
- Vùng **Stack** mặc định có quyền **`RW-`** (bật cờ phần cứng **NX / XD bit** trong Page Table Entry) nhờ vào sự hiện diện của đoạn `PT_GNU_STACK` chỉ mang cờ `PF_R | PF_W`. Chỉ trong trường hợp cực hiếm (như mã Fortran/C dùng *nested function trampoline* trên stack mà không gắn ghi chú `.note.GNU-stack`), trình liên kết mới đánh dấu `PF_X` lên `PT_GNU_STACK` khiến nhân Linux buộc phải cấp quyền `RWX` cho stack!

**Auxiliary Vector (`auxv`) — Bưu kiện Thông tin Kernel gửi cho `ld-linux.so`:**
Làm sao `ld-linux.so` vừa tỉnh dậy ở `0x7ffff7fc0000` lại biết được tệp thực thi `./app` đã được nhân ánh xạ ở `0x555555554000` hay điểm vào `_start` của nó nằm ở đâu, mà không cần mở lại tệp `./app` trên đĩa? Nhân Linux đã đặt sẵn một mảng cấu trúc `Elf64_auxv_t { uint64_t a_type; uint64_t a_val; }` ngay bên dưới `envp` trên ngăn xếp ban đầu!

```text
  Bố cục Đỉnh Ngăn xếp (User Stack) ngay khi CPU vừa vào User Space:
  Địa chỉ thấp (RSP trỏ tại đây)
    [RSP + 0x00] argc         (ví dụ: 2)
    [RSP + 0x08] argv[0]      ──► "./app"
    [RSP + 0x10] argv[1]      ──► "--verbose"
    [RSP + 0x18] NULL         (kết thúc argv)
    [RSP + 0x20] envp[0..k]   ──► "PATH=/usr/bin", "LD_DEBUG=...", ...
    [RSP + ...]  NULL         (kết thúc envp)
    [RSP + ...]  Auxiliary Vector (cặp 16 byte: a_type, a_val):
                 ├─ AT_PHDR   (3):  Địa chỉ Program Header của app trong RAM (load_bias + e_phoff)
                 ├─ AT_PHNUM  (5):  Số lượng Phdr của app
                 ├─ AT_PAGESZ (6):  4096 (0x1000)
                 ├─ AT_BASE   (7):  Địa chỉ nền nơi nhân đã nạp ld-linux.so (0x7ffff7fc0000)
                 ├─ AT_ENTRY  (9):  Địa chỉ điểm vào _start của app (load_bias + app.e_entry)
                 ├─ AT_SECURE (23): 1 nếu chạy SUID/SGID hoặc có Linux Capabilities (cấm LD_PRELOAD!)
                 ├─ AT_RANDOM (25): Con trỏ tới 16 byte ngẫu nhiên sinh bởi kernel RNG (dùng cho Stack Canary!)
                 ├─ AT_EXECFN (31): Con trỏ tới chuỗi đường dẫn gốc của tệp thực thi
                 └─ AT_NULL   (0):  Kết thúc mảng auxv
  Địa chỉ cao (đáy Stack)
```

Bạn có thể tự quan sát trực tiếp toàn bộ gói `auxv` này cho bất kỳ lệnh Linux nào chỉ bằng biến môi trường **`LD_SHOW_AUXV=1 /bin/true`**!

### Lớp 3 — Đánh giá 2026 & Trade-offs

Cơ chế đẩy công việc liên kết động ra `PT_INTERP` trong không gian người dùng là một quyết định kiến trúc xuất sắc tồn tại hơn 30 năm qua: giữ cho nhân Linux gọn nhẹ và an toàn (lỗi phân tích bảng `.dynsym` hay biểu thức phiên bản không gây kernel panic), đồng thời cho phép nâng cấp `ld-linux.so` hay thay bằng `musl` / trình nạp tùy chỉnh (`patchelf --set-interpreter`) mà không cần chạm một dòng mã nhân OS. Ở chiều ngược lại, nhân Linux từ các bản 6.x trở lại đây đã siết chặt tối đa quyền `PT_GNU_STACK` (khuyến cáo cảnh báo hoặc từ chối stack thực thi ở cấp cấu hình hệ thống) và bổ sung `AT_MINSIGSTKSZ` để ứng dụng xử lý tín hiệu *signal stack* an toàn trên các CPU có thanh ghi vector rộng (AVX-512 / AMX / RVV).

---

## 2. `PIE`, Entropy `ASLR` & Chuẩn Nén Tái định vị `DT_RELR`

### Lớp 1 — Bài toán & Trực giác thực tế

Ở các hệ điều hành trước năm 2015, dù thư viện `.so`, Heap và Stack đã được ngẫu nhiên hóa vị trí bằng **ASLR** (*Address Space Layout Randomization*), riêng bản thân **đoạn mã `.text` của tệp thực thi chính** vẫn đứng yên bất động ở một địa chỉ cố định (ví dụ `0x400000` trên Linux x86-64 `ET_EXEC` hoặc `0x140000000` trên Windows). Nếu kẻ tấn công biết chắc 100% vị trí mọi hàm và gadget trong tệp thực thi chính, tính năng ASLR chỉ còn tác dụng một nửa!

Để ngẫu nhiên hóa **cả tệp thực thi chính**, trình biên dịch phải biên dịch chương trình dưới dạng **PIE (*Position-Independent Executable*, cờ `-fPIE -pie`)**.

### Lớp 2 — Giải phẫu `ET_DYN` PIE, Số học `load_bias` & Nén `DT_RELR`

Hãy đối chiếu hai tệp thực thi sinh ra từ cùng một mã nguồn C khi tắt và bật PIE:

```text
  [1] Non-PIE (-no-pie): e_type = ET_EXEC
      ELF Header:   e_entry = 0x401060
      PT_LOAD[0]:   p_vaddr = 0x400000  (R--), p_offset = 0x0
      PT_LOAD[1]:   p_vaddr = 0x401000  (R-X), p_offset = 0x1000
      Hành vi Kernel: mmap chính xác tại 0x400000 (KHÔNG dịch chuyển ASLR cho .text!)

  [2] PIE (-fPIE -pie): e_type = ET_DYN  (Giống hệt định dạng .so nhưng có PT_INTERP!)
      ELF Header:   e_entry = 0x1060    (Là offset từ gốc 0x0!)
      PT_LOAD[0]:   p_vaddr = 0x0000    (R--), p_offset = 0x0
      PT_LOAD[1]:   p_vaddr = 0x1000    (R-X), p_offset = 0x1000
      PT_LOAD[2]:   p_vaddr = 0x2000    (R--), p_offset = 0x2000 (.rodata)
      PT_LOAD[3]:   p_vaddr = 0x3DF0    (RW-), p_offset = 0x2DF0 (.dynamic, .got, .data, .bss)
      Hành vi Kernel:
        - Sinh ngẫu nhiên load_bias (ví dụ 0x555555554000; x86-64 có 28-bit entropy mmap!).
        - Ánh xạ PT_LOAD[0] tại: 0x555555554000 + 0x0000 = 0x555555554000
        - Ánh xạ PT_LOAD[1] tại: 0x555555554000 + 0x1000 = 0x555555555000
        - Ánh xạ PT_LOAD[3]: vì p_offset = 0x2DF0 và p_vaddr = 0x3DF0 (cùng đuôi DF0!),
          trang mmap bắt đầu tại: 0x555555554000 + 0x3000 = 0x555555557000
          (và dữ liệu .dynamic/.got nằm tại 0x555555557DF0!).
        - Ghi vào auxv: AT_ENTRY = 0x555555554000 + 0x1060 = 0x555555555060.
```

Lưu ý chi tiết tinh tế ở `PT_LOAD[3]` trong ví dụ trên! Tại sao `p_offset = 0x2DF0` trong khi `p_vaddr = 0x3DF0`? Hãy kiểm tra điều kiện bất biến trang ở Chương 1:
$$0\text{x}2\text{DF}0 \equiv 0\text{x}3\text{DF}0 \pmod{0\text{x}1000}$$
Cả hai đều có 3 chữ số hex cuối là `DF0`! Khi ánh xạ vào RAM tại trang `0x555555557000` (ứng với offset trang tệp `0x2000`), phân đoạn dữ liệu thực sự bắt đầu ở byte thứ `0xDF0` của trang đó (`0x555555557DF0`), giữ nguyên liên tục trong tệp đĩa mà vẫn đảm bảo `mmap` zero-copy không sai một byte!

:::concept Bài toán Đắt đỏ của PIE: `R_X86_64_RELATIVE` & Cuộc cách mạng `DT_RELR`
Khi bật PIE (`ET_DYN`), mã máy `.text` dùng RIP-relative nên không cần sửa khi dịch chuyển `load_bias`. Tuy nhiên, **mọi con trỏ địa chỉ tuyệt đối lưu trong vùng dữ liệu tĩnh** — chẳng hạn mảng chuỗi `const char *names[] = {"alpha", "beta"};`, bảng hàm ảo **`vtable` của C++**, danh sách hàm trong `.init_array`, và bảng nhảy trong `.got` — đều buộc phải cộng thêm `load_bias` lúc khởi động!
- **Cách cũ (`.rela.dyn`):** Mỗi con trỏ 8 byte cần chỉnh sửa đòi hỏi **một bản ghi `Elf64_Rela` tốn tới 24 byte** (`r_offset`, `r_info = R_X86_64_RELATIVE`, `r_addend`). Trong các nhị phân C++ khổng lồ như Chromium, Firefox hay thư viện ML PyTorch chứa hàng triệu con trỏ `vtable`, chỉ riêng bảng `.rela.dyn` chiếm tới **30–50 MB** dung lượng đĩa và RAM, khiến thời gian khởi động chậm đi rõ rệt!
- **Chuẩn hiện đại `DT_RELR` (Relative Relocation Packing, bật bằng `-Wl,-z,pack-relative-relocs`):** Quan sát thấy các con trỏ dữ liệu thường nằm san sát nhau theo cụm bội số 8 byte, chuẩn `DT_RELR` bỏ hoàn toàn `r_info` và lưu `r_addend` ngay bên trong chính ô nhớ 8 byte đó trên đĩa, rồi dùng một **mảng bitmap 64-bit** trong đó mỗi từ 64-bit đại diện cho tới **63 ô nhớ liên tiếp**! Một bit `1` thay thế gọn gàng cho cả bản ghi 24 byte, giúp **cắt giảm 90%–95% dung lượng bảng tái định vị tương đối** mà vẫn chạy tương thích trên `glibc 2.36+`, `musl 1.2.4+`, Android Bionic và `lld`/`mold`!
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs

Năm 2026, `-fPIE -pie` là cấu hình **mặc định tuyệt đối** trên toàn bộ hệ sinh thái GCC/Clang của Linux, Windows (`/DYNAMICBASE` + `/HIGHENTROPYVA` cho ASLR 64-bit trên PE), và macOS (`MH_PIE`). Đánh đổi hiệu năng của PIE trên kiến trúc 64-bit hiện đại gần như bằng 0 (nhờ chế độ địa chỉ `RIP-relative` trên x86-64 và `AUIPC`/`ADRP` trên RISC-V/ARM64 — trái ngược hoàn toàn với kiến trúc x86 32-bit cổ xưa vốn thiếu đánh địa chỉ tương đối PC nên từng mất tới 5%–10% hiệu năng khi bật PIC/PIE!). Tệp thực thi không PIE (`ET_EXEC`) ngày nay chỉ còn xuất hiện ở nhân hệ điều hành (nơi dùng KASLR riêng), bootloader hoặc một số hệ thống nhúng không có MMU.

---

## 3. `LD_PRELOAD` Interposition & Nạp Thư viện Động Runtime (`dlopen` / `dlsym`)

### Lớp 1 — Bài toán & Trực giác thực tế

Bạn muốn thay thế hàm `malloc()` mặc định của `glibc` bằng bộ cấp phát hiệu năng cao như **`jemalloc`** hoặc **`mimalloc`**, hoặc muốn ghi nhật ký mọi cuộc gọi `connect()`/`open()` của một chương trình nhị phân đóng mà **không cần biên dịch lại** chương trình đó. Trên Windows, bạn cần viết hệ thống plugin cho phép ứng dụng nạp mở rộng `.dll` chỉ khi người dùng nhấn nút kích hoạt tính năng. Cả hai nhu cầu thực tế đó dẫn tới hai cơ chế quyền lực của Dynamic Linker: **`LD_PRELOAD`** (can thiệp lúc khởi chạy) và **`dlopen` / `dlsym`** (nạp động theo yêu cầu).

### Lớp 2 — Giải phẫu Thứ tự Tìm kiếm theo Chiều rộng (BFS) & `RTLD_NEXT`

**1. Cơ chế `LD_PRELOAD` (Symbol Interposition):**
Khi `ld-linux.so` xây dựng danh sách tìm kiếm ký hiệu toàn cục (*Global Symbol Lookup Scope*), nó duyệt danh sách thư viện theo thứ tự **tìm kiếm theo chiều rộng (BFS)**:
$$\text{Executable} \;\longrightarrow\; \mathbf{LD\_PRELOAD} \;\longrightarrow\; \text{DT\_NEEDED}[0] \;\longrightarrow\; \text{DT\_NEEDED}[1] \;\longrightarrow\; \dots \;\longrightarrow\; \text{libc.so.6}$$
Thư viện nào định nghĩa ký hiệu đó **đầu tiên** sẽ thắng! Vì `LD_PRELOAD` chèn ngay trước toàn bộ các `DT_NEEDED` (trong đó có `libc.so.6`), mọi lời gọi `malloc` hoặc `open` từ ứng dụng đều bị bẻ hướng vào hàm `malloc` nằm trong thư viện `LD_PRELOAD` của bạn! Để hàm bọc (*wrapper*) của bạn sau khi ghi log vẫn gọi được hàm `malloc` gốc của `libc`, bạn dùng macro **`RTLD_NEXT`** báo cho `dlsym` tìm kiếm định nghĩa tiếp theo sau thư viện hiện tại:

```c
// file: trace_malloc.c -> cc -shared -fPIC trace_malloc.c -o libtrace.so -ldl
// Chạy thử: LD_PRELOAD=./libtrace.so /bin/ls
#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdio.h>
#include <stddef.h>

static void *(*real_malloc)(size_t) = NULL;

void *malloc(size_t size) {
    if (!real_malloc) {
        // Lưu ý: Không gọi printf trong lần init nếu printf cũng gọi malloc (tránh đệ quy vô tận!)
        real_malloc = (void *(*)(size_t))dlsym(RTLD_NEXT, "malloc");
    }
    void *ptr = real_malloc(size);
    // Dùng write(2, ...) thay vì fprintf để tránh đệ quy vào malloc bên trong stdio!
    return ptr;
}
```

**Hai ngoại lệ không thể bị `LD_PRELOAD` chặn:**
1. **Tiến trình nâng đặc quyền (`AT_SECURE = 1`):** Với tệp thực thi có bit `SUID`/`SGID` hoặc Linux File Capabilities, `ld-linux.so` **tự động phớt lờ hoàn toàn** `LD_PRELOAD`, `LD_LIBRARY_PATH` và `LD_DEBUG` để ngăn leo thang đặc quyền (ngoại trừ đường dẫn chuẩn không có dấu `/` thuộc thư mục tin cậy trong `/etc/ld.so.cache`).
2. **Ký hiệu biên dịch với `-Bsymbolic` hoặc `STV_PROTECTED` / `STV_HIDDEN`:** Nếu tác giả thư viện `.so` gắn cờ `__attribute__((visibility("hidden")))` hoặc `-Wl,-Bsymbolic`, các lời gọi nội bộ bên trong chính `.so` đó được vá trực tiếp qua PC-relative mà không qua bảng GOT toàn cục nên không bị `LD_PRELOAD` đánh chặn.

**2. Giao diện Nạp Động Runtime (`dlopen` / `dlsym` / `dlclose`):**
- `void *h = dlopen("./plugin.so", RTLD_NOW | RTLD_LOCAL);`: Nạp thêm một tệp `.so` mới vào không gian địa chỉ tại thời điểm chạy, phân giải phụ thuộc `DT_NEEDED` của nó, chạy các hàm `__attribute__((constructor))` trong `.init_array`, và trả về một tay cầm (thực chất là con trỏ `struct link_map *`).
- Tham số **`RTLD_LAZY` vs `RTLD_NOW`**: Quyết định trì hoãn PLT hay ép giải quyết toàn bộ ký hiệu ngay khi `dlopen` (an toàn hơn vì lỗi thiếu ký hiệu được báo ngay qua `dlerror()` thay vì làm sập chương trình sau đó 1 giờ!).
- Tham số **`RTLD_LOCAL` vs `RTLD_GLOBAL`**: `RTLD_LOCAL` (mặc định) giấu kín các ký hiệu của plugin để không làm ô nhiễm không gian tên chung cho các lần `dlopen` sau; `RTLD_GLOBAL` mở công khai chúng.

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong thực tế năm 2026, các nhà phát triển thường gặp hai bẫy lớn với `dlopen`: **(1) Lỗi khi kết hợp với `-static` trên `glibc`:** nếu liên kết tĩnh `glibc` truyền thống, `dlopen` và các API mạng DNS/NSS (`getaddrinfo`, `getpwnam`) vẫn cố nạp động `libnss_*.so` lúc chạy, dễ gây crash do xung đột hai bản sao `libc` (khắc phục bằng `musl` tĩnh hoặc `-static-pie` không plugin); **(2) Rò rỉ không gian TLS tĩnh (`static TLS`) và không thể `dlclose` thực sự:** nếu một plugin `.so` chứa biến `__thread` dùng mô hình *Initial Exec*, hoặc chứa đối tượng C++ có hàm hủy toàn cục (`__cxa_thread_atexit`), `dlclose()` chỉ giảm bộ đếm tham chiếu chứ không giải phóng hẳn trang nhớ ra khỏi tiến trình.

---

## 4. Lưu trữ Cục bộ Luồng (`TLS` — Thread-Local Storage) & 4 Mô hình Truy cập

### Lớp 1 — Bài toán & Trực giác thực tế

Một biến toàn cục bình thường (như `int g_scale;`) đặt trong `.data` hoặc `.bss`: mọi luồng (*Thread*) trong cùng một tiến trình dùng chung một không gian địa chỉ nên tất cả cùng đọc/ghi lên **đúng một ô nhớ vật lý duy nhất**, dẫn tới xung đột dữ liệu (*Data Race*). Nhưng trong lập trình hệ thống, ta cực kỳ hay cần những biến có tính chất **"toàn cục trong tầm nhìn, nhưng riêng tư theo từng luồng"** — ví dụ kinh điển nhất chính là biến **`errno`** trong ngôn ngữ C, bộ đệm *arena/tcache* riêng từng luồng của `jemalloc`/`ptmalloc2`, hoặc biến `thread_local` trong C++ / `#[thread_local]` trong Rust! Nếu hai luồng cùng gọi hai syscall lỗi khác nhau cùng lúc, `errno` của luồng A tuyệt đối không được phép bị luồng B ghi đè!

### Lớp 2 — Giải phẫu `PT_TLS`, Thanh ghi Phần cứng (`%fs` / `tp`) & 4 Mô hình TLS

Để giải bài toán này, định dạng ELF tạo một khuôn mẫu đặc biệt là phân đoạn **`PT_TLS`**, gom hai section:
- **`.tdata`**: Giá trị khởi tạo ban đầu cho các biến TLS đã gán giá trị (ví dụ `__thread int tid = -1;`).
- **`.tbss`**: Vùng biến TLS chưa khởi tạo hoặc bằng `0` (ví dụ `__thread char err_buf[256];`) — tương tự `.bss`, chiếm 0 byte đĩa!

Mỗi khi hệ điều hành tạo ra một luồng mới (`pthread_create` / `clone`), bộ nạp `ld-linux` cấp phát riêng cho luồng đó một **Khối TLS Động (Static TLS Block)** nối liền với **TCB (*Thread Control Block*)**, sao chép dữ liệu mẫu từ `.tdata` vào và điền `0` cho phần `.tbss`, rồi nạp địa chỉ gốc của TCB vào một **thanh ghi phần cứng riêng cho từng luồng**:
- **x86-64 Linux:** Thanh ghi đoạn **`%fs`** (cấu hình qua syscall `arch_prctl(ARCH_SET_FS, tcb_addr)` hoặc lệnh `wrfsbase`; lưu ý Windows x64 dùng **`%gs`** trỏ tới `TEB`). Theo quy ước *Variant II* trên x86-64, các biến TLS của chương trình chính nằm ở **offset âm** ngay trước `%fs:0` (ví dụ `%fs:-4`), còn tại `%fs:0x28` chứa giá trị **Stack Canary**!
- **ARM64 (AArch64):** Thanh ghi hệ thống **`tpidr_el0`**.
- **RISC-V (RV64):** Thanh ghi con trỏ luồng **`tp` (`x4`)** theo *Variant I* (nằm ở offset dương phía sau TCB).

```text
  Bố cục TLS trong Bộ nhớ Ảo (x86-64 Variant II):
  Địa chỉ thấp                                                    Địa chỉ cao
  ┌─────────────────────────┬─────────────────────────┬───────────────────────┐
  │ .tdata & .tbss của App  │ TCB (pthread_t struct)  │  (Vùng Stack Canary   │
  │  [errno @ %fs:-8]       │ ◄── %fs:0 trỏ vào đây!  │   nằm tại %fs:0x28)   │
  └─────────────────────────┴─────────────────────────┴───────────────────────┘
       ▲
       │ Truy cập trong 1 lệnh duy nhất (Local Exec):
       │ mov eax, DWORD PTR fs:-8
```

Tùy thuộc vào việc biến TLS nằm trong **tệp thực thi chính** hay nằm trong **thư viện chia sẻ `.so`** (có thể được nạp trễ qua `dlopen`!), trình biên dịch và trình liên kết phải chọn một trong **4 Mô hình Truy cập TLS (*TLS Access Models*)** từ nhanh nhất đến linh hoạt nhất:

| Mô hình TLS | Phạm vi Áp dụng | Chuỗi Lệnh x86-64 Minh họa | Tốc độ & Đánh đổi |
| :--- | :--- | :--- | :--- |
| **1. Local Exec (LE)** | Biến định nghĩa & dùng ngay trong tệp thực thi chính (không phải `.so`). | `mov eax, DWORD PTR fs:[x@TPOFF]` | **Nhanh nhất (1 lệnh máy!)** vì offset âm từ `%fs:0` cố định lúc link tệp thực thi. |
| **2. Initial Exec (IE)** | Biến thuộc thư viện `.so` nạp ngay lúc khởi động (`DT_NEEDED`). | `mov rax, QWORD PTR fs:0`<br>`add rax, [x@GOTTPOFF(%rip)]`<br>`mov eax, [rax]` | **Rất nhanh (không gọi hàm!)** — tra 1 ô GOT chứa `TPOFF` được `ld-linux` tính sẵn lúc khởi chạy; **không dùng được cho `dlopen` trễ**. |
| **3. Local Dynamic (LD)** | Nhiều biến TLS `static` trong cùng một `.so` (hỗ trợ `dlopen`). | Gọi `__tls_get_addr(&module_id, 0)` 1 lần lấy nền module, rồi cộng offset từng biến. | Gọi hàm chậm hơn LE/IE một chút, nhưng gộp chung được nhiều biến trong một module. |
| **4. General Dynamic (GD)** | Mặc định an toàn nhất cho `-fPIC` trong `.so` (truy cập xuyên module, hỗ trợ `dlopen`). | Gọi **`__tls_get_addr(&tls_index{mod_id, off})`** | **Chậm nhất** nếu không tối ưu (phải tra mảng **DTV — *Dynamic Thread Vector***, thậm chí cấp phát lười khối TLS cho `.so` mới `dlopen`!). |

Và điều tuyệt vời là **Linker TLS Relaxation**: khi bạn biên dịch mã với mô hình tổng quát `General Dynamic` (`-fPIC`) nhưng sau đó lại liên kết trực tiếp mã đó vào tệp thực thi chính (không phải `.so`), Linker tự động biến đổi chuỗi lệnh gọi hàm `__tls_get_addr` rườm rà thành lệnh **`Local Exec` 1 dòng duy nhất (`mov eax, %fs:-4`)**!

### Lớp 3 — Đánh giá 2026 & Trade-offs

:::modern2026 Chuẩn Tăng tốc `TLSDESC` (TLS Descriptors) Thay thế `__tls_get_addr` | status=evolved
Điểm nghẽn kinh điển của mô hình *General Dynamic* trong `.so` là mọi hàm đụng tới biến `thread_local` đều phải gọi qua PLT tới `__tls_get_addr` — phá hủy bộ thanh ghi tạm (*caller-saved registers*) ngay cả khi biến đó nằm sẵn trong khối Static TLS! Năm 2026, chuẩn **`TLSDESC` (`-mtls-dialect=gnu2` trên GCC/Clang x86-64, và mặc định sẵn trên ARM64)** đã giải quyết hoàn toàn bài toán này: thay vì gọi `__tls_get_addr`, mỗi biến dùng một cặp cặp con trỏ 16 byte trong GOT là `{entry_func, arg}`. Nếu `.so` nằm trong vùng TLS tĩnh lúc nạp, `entry_func` chỉ là một hàm assembly **3–4 lệnh không đụng bất kỳ thanh ghi caller-saved nào** trả thẳng offset về `RAX`; chỉ khi nào thực sự bị `dlopen` cấp phát động trên DTV, `entry_func` mới rẽ sang nhánh cấp phát chậm! Ngoài ra, trên Linux với `glibc 2.34+` trở lên, biến `rseq` (*Restartable Sequences*) cũng được đăng ký ngay cạnh TCB để các bộ cấp phát như `tcmalloc` truy cập CPU ID hiện tại với độ trễ gần như bằng 0.
:::

---

## 5. Bộ nạp Windows (`ntdll!LdrpLoadDll`), ASLR Rebase & Bẫy `Loader Lock`

### Lớp 1 — Bài toán & Trực giác thực tế

Trên Windows, cơ chế khởi động tiến trình chia hai nhịp: hạt nhân `ntoskrnl.exe` tạo đối tượng tiến trình, ánh xạ tệp `.exe` và **`ntdll.dll`**, rồi khởi tạo luồng đầu tiên nhảy vào hàm **`ntdll!LdrInitializeThunk`**. Từ đây trở đi, chính `ntdll.dll` (chạy ở Ring 3 User Mode) đóng vai trò tương đương `ld-linux.so` — thực hiện nạp mọi DLL phụ thuộc qua hàm nội bộ **`LdrpLoadDll`**, cập nhật danh sách module đã nạp bên trong cấu trúc **PEB (*Process Environment Block*)**, thực hiện **Base Relocation** nếu ASLR đẩy DLL ra khỏi `ImageBase` mong muốn, vá bảng **IAT**, và gọi hàm khởi tạo `DllMain(..., DLL_PROCESS_ATTACH, ...)`.

### Lớp 2 — Giải phẫu `.reloc` ASLR Rebase & Lỗi Deadlock `LdrpLoaderLock`

**1. Cơ chế Tái định vị Khi Đụng độ Địa chỉ (`.reloc` / `DataDirectory[5]`):**
Khác với mã `-fPIC` của ELF dùng `RIP-relative` triệt để trong `.text`, phần lớn mã PE Windows (đặc biệt các hàm hoặc biến dùng địa chỉ 64-bit tuyệt đối, hoặc PE 32-bit x86 cổ điển) vẫn có thể chứa địa chỉ tuyệt đối gắn cứng theo `ImageBase` mặc định của DLL (ví dụ `0x180000000`). Nếu ASLR nạp DLL đó tại `Base_mới = 0x7FFA_2000_0000` khác với `ImageBase = 0x180000000`, `ntdll` tính độ lệch:
$$\Delta = \text{Base}_{\text{mới}} - \text{ImageBase}$$
rồi duyệt bảng **`IMAGE_BASE_RELOCATION`** (lưu trong section `.reloc`, nén theo từng trang `4 KiB` với cặp `{PageRVA, BlockSize}` và danh sách các mục 16-bit `{4-bit Type | 12-bit Offset}` — kiểu `IMAGE_REL_BASED_DIR64 = 10` trên x64!) để cộng thêm $\Delta$ vào từng ô nhớ chỉ định. (Và đây chính là lý do bản vá trang ASLR trong Windows trên cùng trang `.text` có thể kích hoạt Copy-on-Write nếu DLL không tuân thủ tuyệt đối RIP-relative!).

**2. Ba danh sách liên kết đôi trong PEB & Bẫy Deadlock `LdrpLoaderLock`:**
Khi `LdrpLoadDll` nạp một DLL mới, nó cập nhật ba danh sách liên kết đôi trong `PEB->Ldr` (`InLoadOrderModuleList`, `InMemoryOrderModuleList`, `InInitializationOrderModuleList`), mỗi nút là một cấu trúc `LDR_DATA_TABLE_ENTRY` chứa `DllBase`, `EntryPoint`, `FullDllName`.

Để tránh hai luồng cùng gọi `LoadLibrary("plugin.dll")` cùng lúc làm hỏng cấu trúc cây module trong PEB hoặc chạy `DllMain` hai lần, `ntdll.dll` nắm giữ một khóa đồng bộ toàn tiến trình gọi là **`LdrpLoaderLock`** trong suốt thời gian xử lý `LdrpLoadDll` và **trong khi đang thực thi hàm `DllMain` của DLL mới nạp**!

```text
  Luồng 1 (Nắm giữ LdrpLoaderLock)          Luồng 2 (Worker Thread vừa được tạo)
  ──────────────────────────────────        ────────────────────────────────────
  LoadLibrary("my_plugin.dll")
    ├─ Acquire(LdrpLoaderLock)  [OK]
    ├─ Map file & Snap IAT
    └─ Gọi DllMain(DLL_PROCESS_ATTACH):
         ├─ CreateThread(worker_fn) ──►     Chạy worker_fn():
         └─ WaitForSingleObject(worker)       └─ Gọi hàm từ DLL khác / GetModuleHandle
              │ (CHỜ Luồng 2 xong!)             └─ Đòi Acquire(LdrpLoaderLock)!
              ▼                                    │ (CHỜ Luồng 1 nhả Lock!)
         [DEADLOCK VĨNH VIỄN!] ◄───────────────────┘
```

Cái bẫy **Loader Lock** này là nguyên nhân hàng đầu gây treo cứng (*hang*) ứng dụng Windows khi lập trình viên thiếu kinh nghiệm viết các thao tác phức tạp bên trong `DllMain`: gọi `LoadLibrary`, tạo luồng và chờ luồng đó hoàn tất (`WaitForSingleObject`), gọi GDI/User32 hoặc dùng C++ `std::thread` / `std::mutex` phức tạp từ thư viện bên ngoài đều có thể trực tiếp hoặc gián tiếp chạm vào `LdrpLoaderLock` và tự khóa chết chính mình!

### Lớp 3 — Đánh giá 2026 & Trade-offs

Tới Windows 11 năm 2026, Microsoft áp dụng cơ chế **KnownDLLs**, kiểm tra tính toàn vẹn **Code Integrity / HVCI**, và tính năng **Parallel DLL Loading** (`LdrpWorkQueue` nạp song song nhiều DLL con trong cây phụ thuộc trên đa luồng) để tăng tốc khởi động tiến trình. Tuy vậy, bất biến của `LdrpLoaderLock` khi chạy `DllMain` vẫn giữ nguyên tuyệt đối: nguyên tắc thiết kế DLL chuẩn 2026 là giữ `DllMain` cực kỳ tối giản (chỉ gắn cờ hoặc khởi tạo cấu trúc nội bộ thuần túy) và đẩy mọi khởi tạo nặng sang một hàm `InitPlugin()` tường minh sau khi `LoadLibrary` đã trả về.

---

## 6. Kiểm chứng Thực tế trên Máy: `auxv`, Bản đồ Bộ nhớ `maps` & TLS Offset

Hãy tự quan sát toàn bộ quá trình nạp tiến trình Linux ngay trên terminal chỉ với hai lệnh sau:

```bash
# 1. Xem toàn bộ Auxiliary Vector mà Kernel vừa đẩy lên Stack cho tiến trình
LD_SHOW_AUXV=1 /bin/true

# 2. Xem bản đồ không gian địa chỉ ảo thực tế (VMA) sau khi ASLR + PT_LOAD + ld-linux hoàn tất!
cat /proc/self/maps
```

Trong kết quả `/proc/self/maps` của chính lệnh `cat`, bạn sẽ thấy rõ từng mảng ký tự quyền (`r--p`, `r-xp`, `rw-p`) tương ứng 1–1 với 4 phân đoạn `PT_LOAD` của `cat`, dải địa chỉ ASLR `0x55...` hoặc `0x56...` cho tệp `ET_DYN` PIE, dải `0x7f...` cho `libc.so.6` và `ld-linux-x86-64.so.2`, vùng `[stack]` mang quyền **`rw-p`** (tuyệt đối không có chữ `x` nhờ `PT_GNU_STACK`), cùng hai vùng đặc biệt do nhân trực tiếp chèn vào mỗi tiến trình là **`[vvar]`** và **`[vdso]`** (Virtual Dynamic Shared Object — thư viện ảo do nhân đặt trong bộ nhớ người dùng để `gettimeofday`/`clock_gettime` chạy không cần chuyển ngữ cảnh syscall!).

Sang **Chương 5**, chúng ta sẽ khám phá phần siêu dữ liệu ít được nhìn thấy nhưng lại quyết định khả năng gỡ lỗi, tạo stack trace khi sập hệ thống và cơ chế ném ngoại lệ không chi phí của C++/Rust: **DWARF, Windows PDB và bảng tháo dỡ ngăn xếp `.eh_frame` / `.pdata`**.
