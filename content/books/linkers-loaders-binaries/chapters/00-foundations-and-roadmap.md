# Chương 0: Hành trình Nhị phân End-to-End — Từ Mã nguồn C đến Tiến trình Sống

Khi bạn gõ lệnh `gcc main.c math.c -o app` rồi chạy `./app`, phần lớn lập trình viên chỉ thấy một hộp đen biến hai tệp mã nguồn văn bản thành kết quả trên màn hình. Nhưng ẩn sau chiếc hộp đen ấy là một dây chuyền cơ khí chính xác gồm ba công đoạn tách biệt hoàn toàn: **Trình biên dịch (Compiler)** chỉ nhìn thấy từng tệp `.c` riêng lẻ và nhả ra các **tệp đối tượng khả tái định vị (`.o`)** chứa đầy những khoảng trống địa chỉ tạm thời; **Trình liên kết (Linker)** ghép hàng chục tệp `.o` và thư viện lại, sắp xếp bố cục bộ nhớ ảo rồi điền con số chính xác vào từng ô nhớ đang để trống; cuối cùng, khi bạn gọi chạy `./app`, **Bộ nạp nhân hệ điều hành (`execve`)** cùng **Trình liên kết động (`ld-linux.so`)** mới đưa từng trang byte từ đĩa vào RAM, gắn địa chỉ ngẫu nhiên theo **ASLR**, khóa vùng nhạy cảm thành chỉ đọc, và nối sống các lời gọi như `printf` sang thư viện chia sẻ `libc.so.6`.

Nếu chỉ học cú pháp C/C++ hay viết ứng dụng bậc cao, bạn gần như không bao giờ chạm tới đường ranh giới này — cho đến ngày gặp lỗi `undefined reference` dù rõ ràng đã thêm thư viện `-lmath`, lỗi `DSO missing from command line`, lỗi phiên bản `GLIBC_2.38 not found` khi triển khai container, hoặc khi bước vào thế giới **dịch ngược (Reverse Engineering)** và tối ưu hiệu năng cấp hệ thống. Cuốn chuyên khảo này đóng vai trò cây cầu nối trực tiếp từ cụm tài liệu **Trình biên dịch (Compilers)** sang cụm **Kiến trúc Phần cứng (`computer-architecture-riscv`)**, **Hệ điều hành (`ostep`)** và **Dịch ngược / Bảo mật (`ctf-wiki-re-pwn`)**.

Chương 0 sẽ không ném hàng loạt bảng cấu trúc C khô khan vào bạn ngay lập tức. Thay vào đó, chúng ta sẽ đi xuyên suốt **hành trình End-to-End của hai tệp C tối giản (`main.c`, `math.c`) kết hợp với `libc.so.6`**, tự tay chạy 5 lệnh soi rọi từ bên trong tệp nhị phân, bóc trần 4 hiểu lầm kinh điển khiến người mới hay kẹt nhất, rồi mở ra bản đồ kiến thức cho 6 chương chuyên sâu phía sau.

---

## 1. Hành trình End-to-End: Hai tệp `main.c`, `math.c` và `libc.so` đi qua Compiler → Linker → Loader

Hãy xét một chương trình nhỏ gồm đúng hai đơn vị biên dịch (*Translation Unit*) viết bằng ngôn ngữ C trên kiến trúc Linux x86-64:

```c
// math.c — Đơn vị biên dịch 1: định nghĩa biến toàn cục và hàm tính toán
int g_scale = 4;

int add_scaled(int a, int b) {
    return (a + b) * g_scale;
}
```

```c
// main.c — Đơn vị biên dịch 2: gọi hàm ngoại lai add_scaled() và printf()
#include <stdio.h>

extern int g_scale;
int add_scaled(int a, int b);

int main(void) {
    int res = add_scaled(3, 7);
    printf("scale=%d res=%d\n", g_scale, res);
    return 0;
}
```

Đứng ở góc độ của trình biên dịch (`cc -O2 -c`), `main.c` và `math.c` **hoàn toàn mù thông tin về nhau**. Khi biên dịch `main.c`, trình biên dịch chỉ biết rằng có một biến `g_scale` và một hàm `add_scaled` *được hứa sẽ tồn tại ở đâu đó* nhờ từ khóa khai báo `extern` và prototype, cùng hàm `printf` khai báo trong `<stdio.h>`. Hãy quan sát sơ đồ biến hình toàn trình của hai tệp này qua 4 chặng đường:

```text
[Chặng 1: Biên dịch độc lập (Compiler + Assembler)]
  cc -O2 -c math.c -o math.o   ──►  ELF ET_REL (chưa có Segment PT_LOAD!)
                                    .text (add_scaled), .data (g_scale = 4)
                                    Reloc: R_X86_64_PC32 trỏ tới g_scale (00 00 00 00)

  cc -O2 -c main.c -o main.o   ──►  ELF ET_REL
                                    .text (main), .rodata.str1 ("scale=%d...")
                                    Symtab: U add_scaled, U g_scale, U printf
                                    Reloc: call add_scaled -> 00 00 00 00 (R_X86_64_PLT32)
                                           call printf     -> 00 00 00 00 (R_X86_64_PLT32)
                 │
                 ▼ [Chặng 2: Liên kết Tĩnh các .o (Linker: ld / lld / mold)]
  cc main.o math.o -o app      ──►  1. Symbol Resolution: ghép U add_scaled -> T math.o
                                                          giữ printf là Undefined động (.dynsym)
                                    2. Section Merging: gộp main.o(.text) + math.o(.text)
                                       căn chỉnh theo trang 4 KiB thành Segment PT_LOAD
                                    3. Relocation Patching: tính S + A - P điền thẳng
                                       độ lệch thật vào call add_scaled! Tạo trạm PLT/GOT cho printf
                                    4. Kết quả trên đĩa: ELF ET_DYN (PIE) có PT_INTERP
                 │
                 ▼ [Chặng 3: Nạp Tiến trình (Linux Kernel execve -> load_elf_binary)]
  ./app                        ──►  1. Chọn nền ASLR ngẫu nhiên (vd: 0x555555554000)
                                    2. mmap từng đoạn PT_LOAD (R--, R-X, RW-)
                                    3. Tạo Stack với argc, argv, envp và Auxiliary Vector
                                       (AT_PHDR, AT_ENTRY, AT_BASE, AT_RANDOM)
                                    4. Thấy PT_INTERP -> mmap ld-linux-x86-64.so.2 và nhảy
                                       vào _start của ld-linux TRƯỚC khi chạy main()!
                 │
                 ▼ [Chặng 4: Liên kết Động Runtime (ld-linux-x86-64.so.2)]
  _dl_start -> main()          ──►  1. Đọc DT_NEEDED ("libc.so.6") -> mmap libc.so.6
                                    2. Áp dụng reloc nội bộ & khóa vùng PT_GNU_RELRO thành R--
                                    3. Chuyển quyền tới _start -> __libc_start_main -> main()
                                    4. Khi main() gọi printf@plt lần đầu (nếu Lazy Binding):
                                       PLT -> GOT -> _dl_runtime_resolve -> vá GOT -> libc!
```

### Chặng 1: Vì sao Compiler phải để trống địa chỉ trong `.o`?

Khi chạy `gcc -O2 -c main.c -o main.o`, trình biên dịch sinh mã máy x86-64 cho hàm `main`. Tại dòng lệnh gọi `add_scaled(3, 7)`, tập lệnh x86-64 dùng mã opcode `0xE8` (*Near Relative Call*) theo sau bởi một số nguyên có dấu **32-bit** biểu thị khoảng cách từ lệnh kế tiếp đến địa chỉ đầu của `add_scaled`. Nhưng tại thời điểm biên dịch `main.c`, trình biên dịch không hề biết `math.o` sẽ đứng trước hay đứng sau `main.o`, có thêm thư viện nào chen vào giữa hai tệp không, và toàn bộ chương trình sẽ nằm ở địa chỉ ảo nào.

Do đó, trình hợp dịch (Assembler) làm hai việc cực kỳ thông minh:
1. Ghi tạm **4 byte số 0 (`e8 00 00 00 00`)** ngay tại phần toán hạng của lệnh `call` trong section `.text` của `main.o`.
2. Sinh thêm một **bản ghi tái định vị (Relocation Entry)** kiểu `Elf64_Rela` đặt trong section `.rela.text`, ghi chú rõ với Linker rằng: *"Tại byte thứ X trong `.text`, hãy tính địa chỉ của ký hiệu `add_scaled`, trừ đi địa chỉ hiện tại cộng thêm hằng số bù `-4`, rồi ghi đè kết quả 32-bit vào ô trống đó"*.

### Chặng 2: Trình Liên kết (Linker) gộp Section và Vá lỗ hổng địa chỉ

Khi bạn gọi `gcc main.o math.o -o app` (thực chất trình điều khiển `gcc` gọi `ld` hoặc `collect2` kèm các tệp khởi động `crt1.o`, `crti.o`, `crtn.o` và cờ `-lc`), Linker thực hiện quy trình hai pha:

- **Pha 1 — Phân giải Ký hiệu (Symbol Resolution) & Gộp Section (Section Merging):** Linker quét danh sách ký hiệu trong `.symtab` của từng `.o`. Nó thấy `main.o` cần (`U` — Undefined) hai ký hiệu `add_scaled` và `g_scale`, và cả hai đều được định nghĩa (`T` và `D`) bên trong `math.o`. Ký hiệu `printf` vẫn chưa thấy ở đâu trong các tệp `.o`, nhưng xuất hiện trong bảng ký hiệu động của thư viện chia sẻ `libc.so.6`, nên Linker ghi `libc.so.6` vào thẻ `DT_NEEDED` của phần `.dynamic` và đánh dấu `printf` là ký hiệu liên kết động trong `.dynsym`. Tiếp đó, Linker xếp chồng `.text` của `crt1.o`, `main.o`, `math.o` liền kề nhau để tạo thành một vùng mã thực thi thống nhất, đồng thời gom `.data` và `.bss` thành vùng dữ liệu đọc-ghi căn chỉnh theo trang bộ nhớ `0x1000` (4 KiB).
- **Pha 2 — Tái định vị (Relocation Patching):** Lúc này, vị trí tương đối của mọi hàm nội bộ đã cố định. Giả sử trong tệp đầu ra `app` (định dạng PIE base `0x0`), phần `.text` của `main` nằm ở offset `0x1140`, lệnh `call add_scaled` bắt đầu ở `0x1152` (nên 4 byte cần vá ở `P = 0x1153`, lệnh kế tiếp ở `0x1157`), còn `add_scaled` sau khi gộp nằm ngay sau ở `S = 0x1180`. Với bản ghi `R_X86_64_PLT32` có `addend A = -4`, Linker áp dụng công thức:
  $$\text{PatchValue} = S + A - P = \text{0x1180} + (-4) - \text{0x1153} = \text{0x1180} - \text{0x1157} = \text{0x00000029}$$
  Linker lập tức ghi 4 byte Little-Endian `29 00 00 00` vào vị trí `0x1153`, biến lệnh rỗng thành `e8 29 00 00 00` (`call 0x1180 <add_scaled>`). Riêng với `printf` thuộc `libc.so.6` (vị trí thực chỉ biết lúc chạy do ASLR), Linker không thể tính khoảng cách ngay lúc liên kết; thay vào đó nó vá lệnh `call printf` nhảy tới một bệ phóng trung gian nội bộ gọi là **`printf@plt`** ở vùng `.plt.sec`, rồi để trình nạp động điền địa chỉ thật vào bảng **GOT** sau.

### Chặng 3: Lời gọi `execve()` và Bàn giao Quyền cho `ld-linux.so`

Khi shell thực thi `./app` thông qua lời gọi hệ thống `execve("./app", argv, envp)`, nhân Linux không đọc bảng Section (`Shdr`) nữa mà đi thẳng vào **Program Header Table (`Phdr`)**. Nhân thấy tệp có kiểu `ET_DYN` (PIE), nên chọn một địa chỉ nền ngẫu nhiên (chẳng hạn `base = 0x555555554000`), ánh xạ từng đoạn `PT_LOAD` bằng cơ chế `mmap` với quyền chuẩn phần cứng **W^X** (mã máy chỉ đọc-thực thi `R-X`, dữ liệu chỉ đọc-ghi `RW-`, hằng số `R--`, ngăn xếp mang cờ `PT_GNU_STACK` `RW-` cấm thực thi mã).

Khi quét thấy phân đoạn `PT_INTERP` chứa đường dẫn `/lib64/ld-linux-x86-64.so.2`, nhân Linux ánh xạ luôn trình liên kết động `ld-linux` vào một dải địa chỉ ảo khác (chẳng hạn `0x7ffff7fc0000`). Thay vì trỏ thanh ghi lệnh `%rip` về điểm vào của `app`, nhân ghi sẵn thông tin về `app` vào **Auxiliary Vector** trên ngăn xếp (chứa `AT_ENTRY = 0x555555555060`, `AT_PHDR`, `AT_RANDOM` 16 byte ngẫu nhiên) rồi khởi động CPU tại điểm vào của `ld-linux`!

### Chặng 4: Liên kết Động Runtime & Giải quyết `printf`

`ld-linux` chạy hoàn toàn trong không gian người dùng (*User Space*): nó đọc bảng `.dynamic` của `app`, tìm thấy `DT_NEEDED: libc.so.6`, dò tìm tệp thư viện chuẩn theo đường dẫn hệ thống (hoặc `RUNPATH`/`LD_LIBRARY_PATH`), dùng `mmap` nạp các đoạn `PT_LOAD` của `libc.so.6`, áp dụng các tái định vị dữ liệu, rồi khóa vùng `PT_GNU_RELRO` sang chỉ đọc `PROT_READ`. Sau cùng `ld-linux` nhảy về `AT_ENTRY` (`_start` của `app`), gọi `__libc_start_main`, thực thi các hàm khởi tạo trong `.init_array`, rồi mới bước vào dòng đầu tiên của `main()`. Khi `main()` gọi `printf(...)`, tùy thuộc chế độ **Lazy Binding** hay **Full RELRO (`BIND_NOW`)**, địa chỉ thật của `printf` trong `libc.so.6` hoặc đã được điền sẵn vào bảng **GOT** ngay lúc khởi động, hoặc được hàm `_dl_runtime_resolve` tra cứu trong `.dynsym` (dùng bảng băm `DT_GNU_HASH`) ở lần gọi đầu tiên rồi lưu đệm vào GOT cho mọi lần gọi sau.

---

## 2. Bản đồ Kiến thức Toàn sách (Knowledge Map)

Toàn bộ hành trình 4 chặng ở trên được chia giải phẫu chi tiết qua **6 chương chuyên sâu (`Ch.01`–`Ch.06`)**. Bảng dưới đây là bản đồ định vị mọi mảnh ghép trong kho tri thức hệ thống:

| Chương | Nội dung Cốt lõi | Câu hỏi Kỹ thuật được Trả lời | Cầu nối tới Sách khác trong TechDocs Archive |
| :--- | :--- | :--- | :--- |
| **`Ch.01`** | **Định dạng Nhị phân: ELF64, Windows PE/COFF & Apple Mach-O** | Tại sao một tệp ELF cần cả `Shdr` lẫn `Phdr`? `.bss` chiếm 0 byte đĩa bằng cách nào? Quy đổi **RVA → File Offset** trong Windows PE ra sao? `Load Commands`, Fat Binary và chữ ký bắt buộc `LC_CODE_SIGNATURE` trên Mach-O hoạt động thế nào? | Tiếp nối biểu diễn byte/endian từ `lang-c-cpp` và `computer-architecture-riscv`; nền tảng định dạng cho `re4b` và `ctf-wiki-re-pwn` (`Ch.01`). |
| **`Ch.02`** | **Liên kết Tĩnh, Phân giải Ký hiệu, Tái định vị & LTO** | Quy tắc Strong vs Weak symbols và `-fno-common`? Vì sao đặt sai thứ tự thư viện `.a` gây lỗi `undefined reference`? Itanium C++ Name Mangling mã hóa ra sao? Toán học vá `S + A - P` (`R_X86_64_PC32`, `PLT32`, `GOTPCRELX`, RISC-V `PCREL_HI20/LO12`), Linker Relaxation và ThinLTO? | Cầu nối trực tiếp từ giai đoạn sinh mã `.o` trong cụm Trình biên dịch sang Linker; đối chiếu ABI Itanium trong `lang-c-cpp` (`Ch.04`). |
| **`Ch.03`** | **Liên kết Động, PIC, GOT/PLT, RELRO & PE IAT/EAT** | Vì sao Text Relocation phá hủy chia sẻ RAM (Copy-on-Write)? PIC dùng địa chỉ tương đối `PC` ra sao? Vết chạy `PLT -> GOT[1]/GOT[2] -> _dl_runtime_resolve`? Khác biệt giữa Partial và Full `RELRO`? Cơ chế `IAT`/`EAT`/Delay-Load của Windows PE so với ELF `GOT/PLT`? | Kết hợp với kiến thức RIP-relative ở `computer-architecture-riscv`; đối chiếu góc nhìn bảo mật (không lặp payload khai thác) với `ctf-wiki-re-pwn` (`Ch.01`, `Ch.04`). |
| **`Ch.04`** | **Bộ nạp OS (`execve` / `LdrpLoadDll`), ASLR, PIE & TLS** | Hàm nhân `load_elf_binary` dựng tiến trình và truyền `Auxiliary Vector` thế nào? Tại sao tệp `PIE` mang kiểu `ET_DYN` và chuẩn nén mới `DT_RELR` hoạt động ra sao? Cơ chế `LD_PRELOAD`, `dlopen`, 4 mô hình **TLS** (`%fs`/`tp`), và bẫy chết chóc `LdrpLoaderLock` trên Windows? | Mở rộng trực tiếp cơ chế tiến trình/VMA/`mmap` từ **`ostep` (`Ch.01`, `Ch.03`)** và bộ nhớ ảo trong `xv6-os`. |
| **`Ch.05`** | **DWARF, PDB & Tháo dỡ Ngăn xếp (`.eh_frame` / `.pdata`)** | Sự khác biệt giữa `--strip-all`, `.gnu_debuglink` và `Build-ID` (`debuginfod`)? Cách **DWARF** (`.debug_info` DIEs, `.debug_abbrev`, `.debug_line`, `.debug_loclists`) lưu thông tin gỡ lỗi? Vì sao thiếu Frame Pointer (`-fomit-frame-pointer`) mà C++/Rust vẫn unwind được nhờ **`.eh_frame` (CIE/FDE/LSDA)** hoặc **`.pdata/.xdata`**? | Giải thích hạ tầng tầng thấp cho *Zero-Cost Exceptions* trong `lang-c-cpp`, `lang-rust` và kỹ thuật dịch ngược biểu tượng trong `re4b`. |
| **`Ch.06`** | **Công cụ Thực chiến & Cảnh quan Linker/Loader 2026** | Quy trình phân tích nhị phân bài bản với `readelf`, `objdump`, `nm`, `patchelf`, `dumpbin`? Khi nào dùng `musl` tĩnh/hermetic vs `glibc` động? Kiến trúc song song lock-free của **`lld` / `mold` / `wild`**, tối ưu bố cục hậu liên kết **LLVM BOLT**, `DT_GNU_HASH` và `.sframe` năm 2026? | Đối chiếu tối ưu hóa L1i Cache/BTB trong `agner-optimizing-assembly` (`Ch.04`, `Ch.05`) và đóng gói container trong `git-linux-containers`. |

---

## 3. Tự kiểm chứng Thực hành: 5 Lệnh Giải phẫu Nhị phân Ngay trên Terminal

Đừng tin lý thuyết suông: bạn hãy tạo hai tệp `math.c` và `main.c` ở phần đầu chương trên máy Linux (hoặc WSL2 / container Ubuntu), sau đó chạy lần lượt **5 nhóm lệnh kiểm chứng** dưới đây để tận mắt thấy từng cấu trúc dữ liệu sống động bên trong `.o` và tệp thực thi.

### Thực nghiệm 1: Biên dịch tách rời và soi Header + Section của tệp `.o` (`readelf -hS`)

```bash
cc -O2 -Wall -c math.c -o math.o
cc -O2 -Wall -c main.c -o main.o
readelf -hS main.o
```

Quan sát đầu ra trọng yếu bạn sẽ thấy:
- Trong ELF Header (`-h`): `Type: REL (Relocatable file)`, `Entry point address: 0x0`, `Start of program headers: 0`, `Number of program headers: 0`. Tệp `.o` **hoàn toàn không có Program Header Table**!
- Trong Section Header (`-S`): bạn sẽ thấy `.text` (mang cờ `AX` — Alloc + Exec), `.rodata.str1.1` (cờ `AMS` — Alloc + Merge + Strings), `.rela.text` (kiểu `RELA`, liên kết sang `.symtab` và nhắm vào section `.text`), `.eh_frame` và `.symtab`.

### Thực nghiệm 2: Soi lỗ hổng 00 00 00 00 và Bản ghi Relocation (`objdump -dr`)

Cờ `-d` giải mã mã máy `.text`, còn cờ `-r` chèn trực tiếp các bản ghi tái định vị (`.rela.text`) ngay dưới dòng lệnh bị thiếu địa chỉ:

```bash
objdump -dr -M intel main.o
```

```text
0000000000000000 <main>:
   0:   48 83 ec 08             sub    rsp,0x8
   4:   be 07 00 00 00          mov    esi,0x7
   9:   bf 03 00 00 00          mov    edi,0x3
   e:   e8 00 00 00 00          call   13 <main+0x13>
                        f: R_X86_64_PLT32       add_scaled-0x4
  13:   8b 15 00 00 00 00       mov    edx,DWORD PTR [rip+0x0]  # 19 <main+0x19>
                        15: R_X86_64_PC32       g_scale-0x4
  19:   48 8d 3d 00 00 00 00    lea    rdi,[rip+0x0]            # 20 <main+0x20>
                        1c: R_X86_64_PC32       .rodata.str1.1-0x4
  20:   89 c1                   mov    ecx,eax
  22:   31 c0                   xor    eax,eax
  24:   e8 00 00 00 00          call   29 <main+0x29>
                        25: R_X86_64_PLT32       printf-0x4
```

Hãy nhìn thật kỹ 4 chỗ `00 00 00 00`: cả `add_scaled`, `g_scale`, chuỗi format trong `.rodata.str1.1` và `printf` đều đang để trống 4 byte số 0, đi kèm đúng 4 bản ghi relocation mang hằng số `addend = -0x4` ngay tại các byte offset `0xf`, `0x15`, `0x1c` và `0x25`!

### Thực nghiệm 3: So sánh Bảng Ký hiệu `.symtab` trước và sau khi Link (`nm -C`)

```bash
nm -n main.o
cc main.o math.o -o app
nm -n app | grep -E "main|add_scaled|g_scale|printf"
readelf -hS app | head -n 35
```

Trên `main.o`, `nm` in ra:
- `U add_scaled`, `U g_scale`, `U printf` (`U` = Undefined).
- `T main` (`T` = Defined trong section `.text` toàn cục).

Sau khi liên kết thành `app`, `nm` cho thấy `add_scaled` và `g_scale` đã biến thành địa chỉ thật trong `.text` (`T`) và `.data` (`D`), còn riêng `printf` vẫn mang chữ `U printf@GLIBC_2.2.5` vì nó nằm trong thư viện động `libc.so.6`. Lúc này kiểm tra `readelf -h app`, `Type` đã biến thành `DYN (Position-Independent Executable file)` và `Number of program headers` khác 0!

### Thực nghiệm 4: Kiểm tra Phụ thuộc Thư viện Động một cách An toàn (`ldd` vs `readelf -d`)

```bash
ldd ./app
# Thực hành an toàn cho tệp lạ (KHÔNG kích hoạt ld-linux thực thi tệp):
readelf -d ./app | grep NEEDED
```

Lệnh `ldd ./app` liệt kê toàn bộ cây thư viện động đã phân giải (`libc.so.6 => /lib/x86_64-linux-gnu/libc.so.6`, `linux-vdso.so.1`, `/lib64/ld-linux-x86-64.so.2`). Nhưng hãy nhớ: trên nhiều hệ thống cũ, `ldd` hoạt động bằng cách nhờ chính trình nạp động chạy thử tệp ở chế độ `LD_TRACE_LOADED_OBJECTS=1`, do đó **với nhị phân không rõ nguồn gốc, hãy luôn dùng `readelf -d` hoặc `objdump -p` thay cho `ldd`**.

### Thực nghiệm 5: Theo dõi trực tiếp Trình Liên kết Động làm việc lúc Chạy (`LD_DEBUG`)

Bạn có thể yêu cầu `ld-linux.so` in ra toàn bộ nhật ký nạp tệp và gắn kết ký hiệu theo thời gian thực thông qua biến môi trường `LD_DEBUG`:

```bash
LD_DEBUG=files,bindings ./app
```

```text
  14281: file=libc.so.6 [0];  needed by ./app [0]
  14281: file=libc.so.6 [0];  generating link map
  14281:   dynamic: 0x00007f9c4b211bc0  base: 0x00007f9c4b000000  size: 0x00215360
  ...
  14281: calling init: /lib/x86_64-linux-gnu/libc.so.6
  14281: initialize program: ./app
  14281: transferring control: ./app
  14281: binding file ./app [0] to /lib/x86_64-linux-gnu/libc.so.6 [0]: normal symbol `printf' [GLIBC_2.2.5]
```

Chỉ với một dòng `LD_DEBUG=files,bindings`, toàn bộ bức màn bí ẩn của bộ nạp hệ điều hành sụp đổ trước mắt bạn: `base: 0x7f9c4b000000` (ASLR), bước dựng `link_map`, gọi hàm khởi tạo `init`, trao quyền cho `./app`, và khoảnh khắc gắn kết ký hiệu `printf` thuộc phiên bản `GLIBC_2.2.5`!

---

## 4. Bốn Hiểu lầm Kinh điển & Lộ trình Tự học Theo Trình độ

:::tip 4 Hiểu lầm Kinh điển của Người mới về Linker & Tệp Nhị phân
1. **Đánh đồng Sections với Segments:** Nhiều tài liệu gọi lẫn lộn `.text`/`.data` với Segment. Thực tế **Section** (`.text`, `.rodata`, `.data`, `.bss`, `.symtab`) là các ngăn logic phục vụ **Linker và công cụ phân tích** thông qua `Section Header Table`; còn **Segment** (`PT_LOAD`, `PT_INTERP`, `PT_DYNAMIC`) là các khối trang nhớ có cùng quyền bảo vệ (`R--`, `R-X`, `RW-`) phục vụ **Nhân OS và Loader** thông qua `Program Header Table`. Một `Segment PT_LOAD` có thể gộp cả `.rodata` lẫn `.eh_frame`, còn phần `.bss` (`SHT_NOBITS`) không có byte nào trên đĩa nhưng vẫn nới rộng `p_memsz` của Segment dữ liệu trong RAM.
2. **Bẫy thứ tự lưu trữ Thư viện Tĩnh (`.a`):** Rất nhiều lập trình viên gõ `gcc -lmath main.o -o app` (đặt `-lmath` đứng *trước* `main.o`) rồi bối rối khi nhận lỗi `undefined reference to add_scaled`. Vì tệp `.a` (*static archive*) là một tập hợp các `.o`, linker cổ điển (`ld`) chỉ duyệt danh sách đối số **một lần duy nhất từ trái sang phải**: khi gặp `libmath.a` đầu tiên, danh sách ký hiệu đang thiếu (`Undefined set`) vẫn trống rỗng nên `ld` lướt qua toàn bộ `libmath.a` mà không rút bất kỳ `.o` nào ra! Quy tắc vàng: **luôn đặt các tệp `.o` trước, thư viện `.a` phụ thuộc ở phía sau** (`gcc main.o -lmath -o app`), hoặc dùng `--start-group ... --end-group` nếu hai thư viện `.a` phụ thuộc vòng tròn.
3. **Tin rằng `file.o` chỉ cần `chmod +x` là chạy được:** Dù `main.o` đã chứa mã máy x86-64/ARM64 hợp lệ trong `.text`, nhân Linux sẽ từ chối thực thi (`Exec format error`) vì ba lý do: (a) `e_type` là `ET_REL` và không có `Program Header Table` để `mmap`, (b) toàn bộ lời gọi hàm và biến toàn cục vẫn còn là số 0 chưa qua Relocation, và (c) tệp thiếu mã khởi động hệ thống `_start` (trích từ `crt1.o`) có nhiệm vụ chuẩn bị `argc`/`argv`, gọi `__libc_start_main` và thoát sạch bằng syscall `exit_group` sau khi `main` trả về.
4. **Nhầm lẫn giữa `.symtab` (gỡ lỗi/nội bộ) và `.dynsym` (liên kết động):** Khi chạy lệnh `strip app`, công cụ xóa bay `.symtab` và `.strtab` khiến `nm app` báo `no symbols`. Tuy nhiên `./app` vẫn chạy hoàn hảo và vẫn gọi được `printf` vì thông tin tối thiểu cho bộ nạp (`printf`, `puts`, `malloc`) nằm ở bảng `.dynsym` (kèm `.dynstr`) nằm bên trong một đoạn `PT_LOAD` chỉ đọc bắt buộc phải nạp vào RAM (`nm -D app` vẫn nhìn thấy chúng!).
:::

:::note Lộ trình Đọc Sách Theo Mục tiêu Cá nhân
Cuốn sách viết bằng tiếng Việt kỹ thuật chuẩn, giữ nguyên thuật ngữ tiếng Anh chuyên ngành chuẩn (`Symbol Resolution`, `Relocation`, `GOT/PLT`, `IAT/EAT`, `ASLR/PIE`, `DWARF`, `CFI`) và thiết kế mỗi chương theo cấu trúc **3 lớp** (*Trực giác & Bài toán thực tế → Giải phẫu Byte & Cơ chế tầng thấp → Đối chiếu Thực tế & Trade-offs 2026*). Bạn có thể chọn một trong ba lộ trình sau:

- **Lộ trình A — Lập trình viên C / C++ / Rust / Zig (Ưu tiên sửa lỗi build, tối ưu tốc độ link & đóng gói):** Đọc kỹ `Ch.00` → `Ch.02` (Static Linking, `-fno-common`, thứ tự `.a`, ThinLTO) → `Ch.03` (PIC, `RPATH`/`RUNPATH`, Symbol Versioning) → `Ch.06` (`mold`/`lld`, `musl` tĩnh vs `glibc` động).
- **Lộ trình B — Kỹ sư Hệ thống, OS & Hạ tầng Container/Cloud:** Đi tuần tự từ `Ch.00` → `Ch.01` (`ELF` & `Mach-O`) → `Ch.03` (`GOT/PLT` & `DT_GNU_HASH`) → `Ch.04` (`load_elf_binary`, `auxv`, `ASLR/PIE`, `DT_RELR`, `TLS`) → `Ch.05` (`.eh_frame` & `.sframe`) → `Ch.06` (BOLT & Hermeric builds).
- **Lộ trình C — Nghiên cứu Dịch ngược (RE) & Phân tích Mã độc / Bảo mật Nhị phân (Cầu nối sang `re4b` & `ctf-wiki-re-pwn`):** Đọc toàn bộ không bỏ chương nào (`Ch.00` → `Ch.01` nắm chắc cả ELF lẫn PE RVA & Mach-O → `Ch.02` toán học Relocation → `Ch.03` giải phẫu GOT/PLT, RELRO & PE IAT/EAT → `Ch.04` `LD_PRELOAD` & Windows Loader Lock → `Ch.05` `.eh_frame` / `.pdata` để dựng lại ranh giới hàm khi bị `strip`).
:::

---

## 5. Checklist Chuẩn bị Môi trường Tự Thực hành

Trước khi bước vào Chương 1 để giải phẫu từng byte tiêu đề của ELF64, Windows PE/COFF và Apple Mach-O, hãy kiểm tra nhanh bộ công cụ dòng lệnh trên máy của bạn:

```bash
# Kiểm tra bộ công cụ tối thiểu trên Linux / WSL2
which gcc clang ld lld readelf objdump nm strings patchelf
python3 --version   # Hữu ích để viết script tự phân tích header nhị phân
```

Nếu bạn sử dụng Windows làm môi trường phát triển chính, bạn có thể dùng **Developer Command Prompt for VS** (`dumpbin /headers /imports /exports`, `link.exe`) cho tệp PE/COFF, kết hợp **WSL2** hoặc `llvm-readelf` / `llvm-objdump` (thuộc bộ LLVM cài đa nền tảng) để soi đồng thời cả ba định dạng ELF, PE và Mach-O ngay trong một terminal duy nhất. Bây giờ, hãy mở nắp hộp đen ở cấp độ byte đầu tiên trong **Chương 1**.
