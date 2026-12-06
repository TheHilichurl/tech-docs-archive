# Chương 1: Kiến trúc Tệp Nhị phân ELF/PE, Liên kết Động & Quy trình Nạp Tiến trình

Mọi nghiên cứu nghiêm túc về bảo mật nhị phân, dịch ngược phần mềm (Reverse Engineering) và phân tích nguyên nhân gốc rễ của lỗ hổng bộ nhớ đều phải bắt đầu từ tầng nền tảng nhất: **cách một chương trình thực thi được tổ chức trên đĩa, cách trình liên kết động kết nối nó với các thư viện hệ thống, và cách nhân hệ điều hành ánh xạ nó thành một tiến trình sống trong không gian địa chỉ ảo**. Nếu không nắm chắc cấu trúc tiêu đề tệp nhị phân, bảng ký hiệu động, cơ chế định vị lại địa chỉ (relocation) và chu trình khởi tạo tiến trình, người phân tích sẽ chỉ nhìn thấy những chuỗi mã máy rời rạc mà không hiểu vì sao một lời gọi hàm đi vòng qua hai bảng tra cứu, vì sao một phân đoạn bộ nhớ bị khóa chỉ đọc sau khi nạp, hay vì sao một sai lệch vài byte trong cấu trúc siêu dữ liệu lại có thể làm thay đổi hoàn toàn luồng điều khiển.

Chương này tổng hợp và mở rộng có hệ thống nền tảng kiến trúc tệp nhị phân từ bộ tài liệu học thuật *CTF Wiki*, đối chiếu trực tiếp giữa định dạng **Linux ELF64** (*Executable and Linkable Format*) và **Windows PE/PE32+** (*Portable Executable*), đi sâu vào giải phẫu trình liên kết động `ld-linux`, quy trình nạp `execve()`, bố cục bộ nhớ ảo tiến trình, và các cơ chế gia cố mặc định của hệ sinh thái hệ điều hành hiện đại năm 2026.

---

## 1.1. Hai Góc nhìn của Tệp Nhị phân & Chuỗi Biên dịch — Liên kết — Nạp

Khi mã nguồn C/C++ đi qua chuỗi công cụ biên dịch (GCC hoặc Clang/LLVM), nó trải qua bốn giai đoạn biến đổi liên tiếp:

1. **Tiền xử lý (Preprocessing)**: Mở rộng macro `#define`, nhúng tiêu đề `#include` và biên dịch có điều kiện, sinh ra tệp `.i`.
2. **Biên dịch (Compilation)**: Phân tích cú pháp, tối ưu hóa trên biểu diễn trung gian (GIMPLE/RTL hoặc LLVM IR) và phát sinh mã hợp ngữ mục tiêu `.s`.
3. **Hợp dịch (Assembly)**: Chuyển mã hợp ngữ thành tệp đối tượng khả tái định vị (Relocatable Object File `.o` trên Linux hoặc `.obj` trên Windows). Tại thời điểm này, các địa chỉ hàm ngoại lai như `printf` hay `read` vẫn chưa được xác định mà chỉ được đánh dấu bằng các bản ghi tái định vị (relocation entries).
4. **Liên kết (Linking)**: Trình liên kết (`ld`, `lld`, hoặc `link.exe`) hợp nhất nhiều tệp `.o` cùng thư viện tĩnh (`.a`/`.lib`) hoặc tham chiếu tới thư viện chia sẻ (`.so`/`.dll`) để sinh tệp thực thi hoàn chỉnh.

Trong **liên kết tĩnh (Static Linking)**, toàn bộ mã máy của các hàm thư viện cần dùng được sao chép thẳng vào tệp thực thi. Cách này giúp chương trình tự chủ hoàn toàn nhưng gây lãng phí dung lượng đĩa, lãng phí RAM vật lý (vì nhiều tiến trình không thể chia sẻ chung trang mã của `libc`) và khiến việc vá lỗ hổng bảo mật trong thư viện trở nên khó khăn do phải biên dịch lại toàn bộ ứng dụng. Ngược lại, **liên kết động (Dynamic Linking)** trì hoãn việc gắn kết địa chỉ thực của hàm thư viện cho đến thời điểm nạp tiến trình (load-time) hoặc lần gọi đầu tiên (run-time), cho phép nhân hệ điều hành chia sẻ một bản sao duy nhất của phân đoạn mã thư viện giữa hàng trăm tiến trình thông qua cơ chế ánh xạ trang bộ nhớ ảo.

Điểm thiên tài trong thiết kế của định dạng ELF là nó phục vụ đồng thời hai đối tượng hoàn toàn khác nhau — **trình liên kết/công cụ dịch ngược** và **nhân hệ điều hành/trình nạp** — bằng hai bảng mô tả song song ngay bên trong cùng một tệp nhị phân:

```text
           Góc nhìn Liên kết (Linking View)            Góc nhìn Thực thi (Execution View)
           (Dùng bởi ld, objdump, IDA, Ghidra)         (Dùng bởi Linux Kernel & ld-linux)
          ┌───────────────────────────────────┐       ┌───────────────────────────────────┐
          │         ELF64 Header (Ehdr)       │       │         ELF64 Header (Ehdr)       │
          ├───────────────────────────────────┤       ├───────────────────────────────────┤
          │   Program Header Table (tùy chọn) │       │     Program Header Table (Phdr)   │
          ├───────────────────────────────────┤       ├───────────────────────────────────┤
          │   .interp, .note, .gnu.hash, ...  │  ───► │  Segment 0: PT_LOAD (R--)         │
          │   .dynsym, .dynstr, .rela.plt     │       │    (ELF headers + metadata động)  │
          ├───────────────────────────────────┤       ├───────────────────────────────────┤
          │   .init, .plt, .plt.sec, .text    │  ───► │  Segment 1: PT_LOAD (R-X)         │
          │   .fini                           │       │    (Mã máy thực thi, cấm ghi)     │
          ├───────────────────────────────────┤       ├───────────────────────────────────┤
          │   .rodata, .eh_frame              │  ───► │  Segment 2: PT_LOAD (R--)         │
          ├───────────────────────────────────┤       ├───────────────────────────────────┤
          │   .init_array, .fini_array,       │  ───► │  Segment 3: PT_LOAD (RW-)         │
          │   .dynamic, .got, .got.plt,       │       │    (Trong đó phần đầu được đánh   │
          │   .data, .bss                     │       │     dấu PT_GNU_RELRO -> khóa R--) │
          ├───────────────────────────────────┤       └───────────────────────────────────┘
          │     Section Header Table (Shdr)   │  (Không bắt buộc phải nạp vào RAM lúc chạy!)
          └───────────────────────────────────┘
```

Một hệ quả quan trọng trong nghiên cứu dịch ngược là **Section Header Table (`Shdr`) không cần thiết để nhân Linux thực thi một tệp ELF**. Các tệp nhị phân bị làm gọn (stripped) hoặc đóng gói (packed) hoàn toàn có thể xóa sạch `Shdr` mà hệ điều hành vẫn chạy bình thường miễn là `Program Header Table` (`Phdr`) và phân đoạn `PT_DYNAMIC` còn nguyên vẹn. Do đó, công cụ phân tích chuyên sâu phải biết cách tái dựng thông tin liên kết động từ `PT_DYNAMIC` thay vì chỉ dựa vào tên các section.

---

## 1.2. Giải phẫu Cấu trúc ELF64 (Executable and Linkable Format)

### 1.2.1. Tiêu đề Chính `Elf64_Ehdr`

Mọi tệp ELF64 bắt đầu tại offset `0x00` bằng cấu trúc `Elf64_Ehdr` có kích thước cố định **64 byte** (so với 52 byte ở ELF32), định nghĩa trong `<elf.h>`:

```c
typedef struct {
    unsigned char e_ident[16];  // Magic "\x7fELF", Class (1=32b, 2=64b), Endian, Version, OSABI
    uint16_t      e_type;       // ET_REL(1), ET_EXEC(2), ET_DYN(3: PIE hoặc .so), ET_CORE(4)
    uint16_t      e_machine;    // EM_386(3), EM_X86_64(62), EM_AARCH64(183), EM_RISCV(243)
    uint32_t      e_version;    // EV_CURRENT (1)
    uint64_t      e_entry;      // Địa chỉ ảo (hoặc offset tương đối với PIE) của điểm vào _start
    uint64_t      e_phoff;      // File offset tới Program Header Table (thường là 0x40)
    uint64_t      e_shoff;      // File offset tới Section Header Table (nằm cuối tệp)
    uint32_t      e_flags;      // Cờ đặc thù kiến trúc CPU
    uint16_t      e_ehsize;     // Kích thước Elf64_Ehdr (64 byte)
    uint16_t      e_phentsize;  // Kích thước mỗi Elf64_Phdr (56 byte)
    uint16_t      e_phnum;      // Số lượng mục trong Program Header Table
    uint16_t      e_shentsize;  // Kích thước mỗi Elf64_Shdr (64 byte)
    uint16_t      e_shnum;      // Số lượng mục trong Section Header Table
    uint16_t      e_shstrndx;   // Chỉ số của section .shstrtab chứa chuỗi tên các section
} Elf64_Ehdr;
```

Một chi tiết thường gây nhầm lẫn cho người mới nghiên cứu là trường **`e_type`**: tệp thực thi biên dịch không PIE mang giá trị `ET_EXEC` (địa chỉ nạp cố định, ví dụ `0x400000` trên x86-64), trong khi **tệp thực thi có bật PIE (*Position-Independent Executable*) lại mang `e_type = ET_DYN` giống hệt một thư viện chia sẻ `.so`**. Để phân biệt một tệp `ET_DYN` là chương trình thực thi PIE hay thư viện chia sẻ thuần túy, trình phân tích kiểm tra sự hiện diện của phân đoạn `PT_INTERP` và cờ `DF_1_PIE` bên trong thẻ `DT_FLAGS_1` của bảng `.dynamic`.

### 1.2.2. Bảng Tiêu đề Chương trình `Elf64_Phdr` (Segments)

Nhân Linux đọc mảng `e_phnum` phần tử `Elf64_Phdr` (mỗi phần tử 56 byte) để quyết định vùng byte nào trên đĩa được ánh xạ vào bộ nhớ ảo bằng cơ chế tương tự `mmap()`:

```c
typedef struct {
    uint32_t p_type;    // Loại segment: PT_LOAD, PT_DYNAMIC, PT_INTERP, PT_GNU_RELRO, PT_GNU_STACK...
    uint32_t p_flags;   // Quyền trang MMU: PF_X(1), PF_W(2), PF_R(4)
    uint64_t p_offset;  // Vị trí byte bắt đầu trên đĩa
    uint64_t p_vaddr;   // Địa chỉ ảo dự kiến trong bộ nhớ tiến trình
    uint64_t p_paddr;   // Địa chỉ vật lý (không dùng trong user-space Linux)
    uint64_t p_filesz;  // Số byte chiếm dụng trên tệp đĩa
    uint64_t p_memsz;   // Số byte chiếm dụng trong không gian địa chỉ ảo
    uint64_t p_align;   // Ràng buộc căn chỉnh (thường 0x1000 = 4096 byte)
} Elf64_Phdr;
```

Các ràng buộc toán học và ngữ nghĩa cốt lõi của `Elf64_Phdr`:

- **Bất biến đồng dư căn chỉnh trang**: Để phần cứng MMU ánh xạ trực tiếp trang tệp vào trang RAM (zero-copy demand paging), mọi phân đoạn `PT_LOAD` phải thỏa mãn:
  $$p\_offset \equiv p\_vaddr \pmod{p\_align}$$
  Điều này giải thích tại sao các địa chỉ ảo của phân đoạn mã và dữ liệu thường chênh nhau bội số của `0x1000` (4 KiB) hoặc `0x200000` (2 MiB trên các trình liên kết cũ).
- **Cơ chế sinh vùng `.bss` mà không tốn dung lượng đĩa**: Với phân đoạn dữ liệu đọc-ghi (`PT_LOAD` có `PF_R | PF_W`), ta luôn gặp $p\_memsz \ge p\_filesz$. Phần chênh lệch $\Delta = p\_memsz - p\_filesz$ ở cuối phân đoạn không tồn tại trong tệp nhị phân trên đĩa; nhân Linux sẽ tự động khởi tạo toàn bộ $\Delta$ byte này bằng `0x00` trong bộ nhớ ảo (đó chính là phân đoạn `.bss` chứa biến toàn cục và biến `static` chưa khởi tạo).
- **Các phân đoạn siêu dữ liệu đặc biệt**:
  - `PT_INTERP`: Chứa chuỗi đường dẫn trình liên kết động, ví dụ `/lib64/ld-linux-x86-64.so.2`.
  - `PT_DYNAMIC`: Trỏ thẳng tới mảng các cấu trúc `Elf64_Dyn` (trùng với section `.dynamic`).
  - `PT_GNU_STACK`: Không ánh xạ mã mà chỉ dùng trường `p_flags` để ra lệnh cho nhân cấp quyền ngăn xếp là `RW-` (bật **NX / DEP**) hay `RWX` (ngăn xếp thực thi được).
  - `PT_GNU_RELRO`: Chỉ định khoảng địa chỉ ảo `[p_vaddr, p_vaddr + p_memsz)` sẽ được `ld-linux` gọi `mprotect(..., PROT_READ)` để **chuyển sang chỉ đọc sau khi hoàn tất tái định vị khởi động**.

### 1.2.3. Bảng Tiêu đề Phân đoạn `Elf64_Shdr` & Bộ Tứ Bảng Liên kết Động

Mỗi mục `Elf64_Shdr` (64 byte) mô tả một section logic như `.text`, `.rodata`, `.data`, `.bss`, `.init_array`, `.fini_array`. Đối với cơ chế liên kết động — trọng tâm trong cả nghiên cứu dịch ngược lẫn phân tích lỗ hổng trình nạp — bốn cấu trúc dữ liệu sau liên kết chặt chẽ với nhau thành một đồ thị tra cứu khép kín:

1. **Bảng Động `.dynamic` (`Elf64_Dyn`, 16 byte/mục)**:
   ```c
   typedef struct {
       int64_t d_tag;      // Mã thẻ xác định ý nghĩa bản ghi (DT_NEEDED, DT_STRTAB, DT_SYMTAB, DT_JMPREL...)
       union {
           uint64_t d_val; // Giá trị nguyên (kích thước bảng, cờ trạng thái...)
           uint64_t d_ptr; // Địa chỉ ảo trỏ tới bảng tương ứng
       } d_un;
   } Elf64_Dyn;
   ```
   Các thẻ (`d_tag`) trọng yếu mà `ld-linux` đọc khi nạp gồm:
   - `DT_NEEDED` (`1`): Offset trong `.dynstr` chỉ tên thư viện phụ thuộc (ví dụ `libc.so.6`).
   - `DT_PLTGOT` (`3`): Địa chỉ nền của bảng `.got.plt` (hoặc `.got`).
   - `DT_STRTAB` (`5`) & `DT_STRSZ` (`10`): Địa chỉ và kích thước bảng chuỗi ký hiệu động `.dynstr`.
   - `DT_SYMTAB` (`6`) & `DT_SYMENT` (`11`): Địa chỉ bảng ký hiệu động `.dynsym` và kích thước mỗi mục (24 byte).
   - `DT_RELA` (`7`): Địa chỉ bảng tái định vị biến/con trỏ dữ liệu `.rela.dyn`.
   - `DT_JMPREL` (`23`), `DT_PLTRELSZ` (`2`), `DT_PLTREL` (`20`): Địa chỉ, tổng kích thước và kiểu định dạng (`DT_RELA` trên x86-64, `DT_REL` trên x86-32) của bảng tái định vị hàm `.rela.plt`.
   - `DT_VERSYM` (`0x6ffffff0`): Bảng chỉ số phiên bản ký hiệu `.gnu.version` (mỗi ký hiệu có 1 giá trị `uint16_t` gắn với phiên bản như `GLIBC_2.2.5`).
   - `DT_BIND_NOW` (`24`) và `DT_FLAGS_1` (`DF_1_NOW`): Ép trình liên kết động phân giải toàn bộ ký hiệu ngay khi khởi động, vô hiệu hóa Lazy Binding.

2. **Bảng Ký hiệu Động `.dynsym` (`Elf64_Sym`, 24 byte/mục)**:
   Khác với `.symtab` (chỉ phục vụ gỡ lỗi và bị xóa hoàn toàn bởi lệnh `strip`), `.dynsym` là bắt buộc phải tồn tại trong RAM vì chứa các hàm nhập (imported) và hàm xuất (exported) của tiến trình:
   ```c
   typedef struct {
       uint32_t st_name;   // Offset tính từ đầu .dynstr trỏ tới chuỗi ASCII tên ký hiệu (vd: "puts")
       uint8_t  st_info;   // 4 bit cao = Binding (STB_GLOBAL=1, STB_WEAK=2), 4 bit thấp = Type (STT_FUNC=2)
       uint8_t  st_other;  // Phạm vi hiển thị (STV_DEFAULT=0, STV_HIDDEN=2)
       uint16_t st_shndx;  // Chỉ số section định nghĩa (SHN_UNDEF=0 đối với hàm ngoại lai cần phân giải)
       uint64_t st_value;  // Địa chỉ ký hiệu (0 nếu chưa định nghĩa trong tệp hiện tại)
       uint64_t st_size;   // Kích thước đối tượng (byte)
   } Elf64_Sym;
   ```

3. **Bảng Chuỗi Động `.dynstr`**: Mảng byte liên tiếp chứa các chuỗi kết thúc bằng `\x00` (bắt đầu bằng byte `\x00` ở offset 0). Để lấy tên ký hiệu thứ $i$, trình nạp tính địa chỉ $\text{DT\_STRTAB} + \text{dynsym}[i].\text{st\_name}$.

4. **Bảng Tái định vị Hàm `.rela.plt` (`Elf64_Rela`, 24 byte/mục)**:
   Trên x86-64, mọi bản ghi tái định vị đều có trường `r_addend` tường minh (định dạng `RELA`), khác với x86-32 dùng định dạng `REL` 8 byte không có `r_addend`:
   ```c
   typedef struct {
       uint64_t r_offset;  // Địa chỉ ảo ô nhớ trong .got.plt cần ghi địa chỉ hàm thật sau khi phân giải
       uint64_t r_info;    // 32 bit cao = chỉ số ký hiệu trong .dynsym (ELF64_R_SYM)
                           // 32 bit thấp = loại tái định vị (ELF64_R_TYPE)
       int64_t  r_addend;  // Hằng số cộng thêm khi tính địa chỉ đích (thường = 0 với JUMP_SLOT)
   } Elf64_Rela;
   ```
   Các macro chuẩn giải mã `r_info` trên ELF64:
   $$\text{ELF64\_R\_SYM}(i) = i \gg 32, \qquad \text{ELF64\_R\_TYPE}(i) = i \ \& \ \text{0xFFFFFFFF}$$
   Các mã `r_type` phổ biến nhất trên x86-64 gồm: `R_X86_64_GLOB_DAT` (`6`, cập nhật địa chỉ biến toàn cục/con trỏ hàm trong `.got`), `R_X86_64_JUMP_SLOT` (`7`, cập nhật mục hàm trong `.got.plt`), `R_X86_64_RELATIVE` (`8`, cộng địa chỉ nền `base + r_addend` cho tệp PIE/thư viện chia sẻ mà không cần tra tên ký hiệu), và `R_X86_64_IRELATIVE` (`37`, gọi hàm chọn phiên bản CPU như AVX2/SSE4.2 của `memcpy`/`strlen` thông qua cơ chế GNU IFUNC).

---

## 1.3. Cơ chế PIC/PIE, Lazy Binding & Giải phẫu `_dl_runtime_resolve`

### 1.3.1. Mã Độc lập Vị trí (PIC/PIE) & Sự Khác biệt Kiến trúc x86-32 vs x86-64

Để một thư viện chia sẻ `.so` hoặc tệp thực thi PIE có thể được nạp tại bất kỳ địa chỉ ngẫu nhiên nào do ASLR chỉ định mà **không cần sửa đổi các trang mã `.text`** (nhằm duy trì nguyên tắc chia sẻ trang RAM vật lý và quyền `R-X` bất biến), trình biên dịch sinh ra **Position-Independent Code (PIC)**.

Trên kiến trúc **x86-32** cổ điển, CPU không hỗ trợ chế độ định địa chỉ tương đối theo thanh ghi đếm chương trình `EIP`. Vì vậy, GCC phải chèn một hàm trợ giúp nhỏ `__x86.get_pc_thunk.bx` (`mov ebx, [esp]; ret`) để đo địa chỉ hiện tại của chính nó rồi cộng khoảng cách cố định từ lệnh đó đến bảng `_GLOBAL_OFFSET_TABLE_` (lưu trong thanh ghi `EBX`). Cách này vừa làm mất một thanh ghi đa dụng vốn đã ít ỏi trên x86-32, vừa tăng chi phí mỗi lời gọi hàm.

Kiến trúc **x86-64** khắc phục triệt để nhược điểm này bằng chế độ định địa chỉ **`RIP-relative` (`[rip + disp32]`)**. Vì khoảng cách giữa phân đoạn mã `.text` và phân đoạn dữ liệu `.got` / `.got.plt` là hằng số cố định tại thời điểm liên kết (do toàn bộ module được ánh xạ nguyên khối với cùng độ dời ngẫu nhiên), mọi truy cập tới biến toàn cục hoặc bảng địa chỉ đều chỉ tốn đúng một lệnh duy nhất không cần thanh ghi nền, ví dụ `jmp qword ptr [rip + 0x2fe2]`.

### 1.3.2. Chu trình Hai Nhịp của Lazy Binding (`.plt` $\leftrightarrow$ `.got.plt`)

Một chương trình thực tế có thể nhập hàng trăm hàm từ `libc`, `libpthread`, `libssl`... nhưng trong một lần chạy cụ thể lại chỉ gọi khoảng 15–20% số hàm đó. Để tối ưu thời gian khởi động, trình liên kết ELF truyền thống mặc định áp dụng chiến lược **Lazy Binding (Liên kết Lười)**: chỉ phân giải địa chỉ thực của hàm `foo()` vào đúng thời điểm `foo()` được gọi lần đầu tiên.

Cơ chế này dựa trên sự phối hợp giữa hai bảng: **`.plt`** (*Procedure Linkage Table*, nằm trong vùng mã chỉ đọc `R-X`) và **`.got.plt`** (*Global Offset Table for PLT*, nằm trong vùng dữ liệu đọc-ghi `RW-` khi dùng Partial RELRO). Ba mục đầu tiên của `.got.plt` mang ý nghĩa đặc biệt do `ld-linux` điền sẵn trước khi bàn giao điều khiển cho `_start`:

| Chỉ số `.got.plt` | Tên quy ước | Nội dung lưu trữ tại thời điểm chạy |
| :--- | :--- | :--- |
| `GOT[0]` (`+0x00`) | `_DYNAMIC` | Địa chỉ ảo của phân đoạn `.dynamic` của module hiện tại |
| `GOT[1]` (`+0x08`) | `link_map` | Con trỏ tới `struct link_map` mô tả module hiện tại trong trình nạp |
| `GOT[2]` (`+0x10`) | `_dl_runtime_resolve` | Địa chỉ hàm giải quyết ký hiệu động trong `ld-linux-x86-64.so.2` |
| `GOT[3+n]` | `func_n@got.plt` | Ban đầu trỏ ngược về lệnh thứ 2 của `func_n@plt`; sau lần gọi đầu sẽ chứa địa chỉ thật trong thư viện `.so` |

Giả sử hàm `main()` gọi `write@plt`. Luồng thực thi ở **lần gọi thứ nhất** và **lần gọi thứ hai trở đi** diễn ra như sau:

```nasm
; --- PLT[0]: Stub dùng chung gọi trình liên kết động ---
0x401020 <.plt>:
    push   qword ptr [rip + GOT[1]]      ; Đẩy con trỏ struct link_map* lên stack
    jmp    qword ptr [rip + GOT[2]]      ; Nhảy vào _dl_runtime_resolve_xsavec()
    nop    dword ptr [rax + 0x0]

; --- PLT[n]: Stub riêng cho hàm write (giả sử chỉ số reloc_index = 2) ---
0x401050 <write@plt>:
    jmp    qword ptr [rip + write@got.plt] ; [1] Nhảy gián tiếp qua GOT[3+2]
0x401056 <write@plt+6>:                    ; <--- Giá trị khởi tạo ban đầu của write@got.plt!
    push   0x2                             ; [2] Đẩy chỉ số reloc_index trong .rela.plt
    jmp    0x401020 <.plt>                 ; [3] Nhảy về PLT[0]
```

Hãy theo dõi từng nhịp thực thi:

1. **Lần gọi đầu tiên (Chưa phân giải)**:
   - CPU chạy `call write@plt`, nhảy tới `0x401050`.
   - Lệnh `jmp [write@got.plt]` đọc giá trị khởi tạo trong `write@got.plt`, vốn trỏ ngay vào lệnh kế tiếp `0x401056` (`write@plt+6`).
   - Lệnh `push 0x2` đẩy chỉ số `reloc_index = 2` lên ngăn xếp, rồi `jmp .plt` chuyển tới `PLT[0]`.
   - `PLT[0]` đẩy tiếp con trỏ `link_map` (lấy từ `GOT[1]`) lên ngăn xếp và nhảy vào `_dl_runtime_resolve` (lấy từ `GOT[2]`).
   - `_dl_runtime_resolve` gọi `_dl_fixup(link_map, reloc_index)`, tra ra địa chỉ thực của `write` trong `libc.so.6`, **ghi đè địa chỉ thực đó vào ô `write@got.plt`**, khôi phục nguyên vẹn toàn bộ thanh ghi đối số (`RDI`, `RSI`, `RDX`, `RCX`, `R8`, `R9`, `XMM0–XMM7`), dọn 2 tham số vừa đẩy trên stack, rồi nhảy thẳng vào `write()`.
2. **Từ lần gọi thứ hai trở đi (Đã phân giải)**:
   - CPU chạy `call write@plt` $\rightarrow$ `jmp [write@got.plt]`.
   - Ô `write@got.plt` lúc này đã chứa địa chỉ thực của `write()` trong `libc.so.6`, nên CPU nhảy trực tiếp tới hàm đích chỉ với đúng **một lệnh nhảy gián tiếp**, hoàn toàn bỏ qua `PLT[0]` và `_dl_runtime_resolve`.

:::concept Giải nghĩa Kỹ thuật: Vì sao x86-64 đẩy `reloc_index` trong khi x86-32 đẩy `reloc_offset`?
Một điểm tinh tế được phân tích kỹ trong *CTF Wiki* khi giải phẫu `ret2dlresolve` giữa 32-bit và 64-bit nằm ở tham số thứ hai truyền vào `_dl_runtime_resolve`:
- Trên **ELF32 (x86-32)**, bảng tái định vị `.rel.plt` gồm các bản ghi `Elf32_Rel` kích thước 8 byte. Lệnh `push` trong `func@plt+6` đẩy **độ lệch theo byte (`reloc_offset`)** (ví dụ `0x00`, `0x08`, `0x10`, `0x18`, `0x20`). Do đó trong `_dl_fixup`, địa chỉ bản ghi tái định vị là $\text{JMPREL} + \text{reloc\_offset}$.
- Trên **ELF64 (x86-64)**, bảng tái định vị `.rela.plt` gồm các bản ghi `Elf64_Rela` kích thước **24 byte (`0x18`)**. Lệnh `push` trong `func@plt+6` đẩy **chỉ số thứ tự (`reloc_index`)** ($0, 1, 2, \dots$). Khi vào `_dl_fixup`, trình nạp phải nhân chỉ số này với kích thước một bản ghi 24 byte:
  $$\text{reloc\_addr} = \text{DT\_JMPREL} + \text{reloc\_index} \times 24$$
  Trong mã máy `ld-linux` x86-64, phép nhân với 24 được tối ưu hóa bằng hai lệnh `lea rdx, [rsi + rsi*2]; lea r8, [rax + rdx*8]` — một dấu hiệu nhận diện kinh điển khi gỡ lỗi trình liên kết động trong GDB.
:::

### 1.3.3. Giải phẫu Nội bộ `_dl_runtime_resolve` và `_dl_fixup()`

Một câu hỏi kiến trúc quan trọng: làm thế nào `_dl_runtime_resolve` có thể chạy một hàm C phức tạp (`_dl_fixup`) ở giữa lời gọi hàm của người dùng mà **không làm hỏng bất kỳ thanh ghi tham số nào** (kể cả các thanh ghi SIMD rộng 128/256/512-bit như `XMM`, `YMM`, `ZMM` theo quy ước gọi System V AMD64 ABI)?

Trên x86-64 hiện đại, `ld-linux` chọn phiên bản tối ưu nhất theo tập lệnh CPU lúc khởi động (`_dl_runtime_resolve_fxsave`, `_dl_runtime_resolve_xsave`, hoặc `_dl_runtime_resolve_xsavec`). Như đoạn mã giải ngược `ld-2.27.so` ghi nhận trong *CTF Wiki*, hàm wrapper hợp ngữ thực hiện chính xác quy trình bảo toàn trạng thái:

```nasm
_dl_runtime_resolve_xsavec:
    push   rbx
    mov    rbx, rsp                         ; Lưu con trỏ stack gốc trước khi căn chỉnh
    and    rsp, 0xffffffffffffffc0          ; Căn chỉnh RSP theo bội số 64 byte (bắt buộc cho XSAVE/AVX-512)
    sub    rsp, qword ptr [rip + _dl_x86_cpu_features_xsave_state_size] ; Cấp khung lớn (~0x380 byte)
    mov    [rsp + 0x00], rax                ; Lưu số lượng tham số vector (AL cho hàm variadic)
    mov    [rsp + 0x08], rcx
    mov    [rsp + 0x10], rdx
    mov    [rsp + 0x18], rsi
    mov    [rsp + 0x20], rdi
    mov    [rsp + 0x28], r8
    mov    [rsp + 0x30], r9
    ; ... Xóa header vùng XSAVE và gọi lệnh phần cứng xsavec lưu toàn bộ YMM/ZMM ...
    xsavec [rsp + 0x40]
    mov    rsi, [rbx + 0x10]                ; Tham số 2 cho _dl_fixup: reloc_index
    mov    rdi, [rbx + 0x08]                ; Tham số 1 cho _dl_fixup: struct link_map *l
    call   _dl_fixup                        ; Trả về địa chỉ hàm thực trong RAX
    mov    r11, rax                         ; Lưu tạm địa chỉ đích vào R11 (caller-saved)
    xrstor [rsp + 0x40]                     ; Khôi phục toàn bộ thanh ghi SIMD
    ; ... Khôi phục r9, r8, rdi, rsi, rdx, rcx, rax ...
    mov    rsp, rbx                         ; Khôi phục RSP gốc
    pop    rbx
    add    rsp, 0x10                        ; Dọn 2 qword (link_map và reloc_index) do PLT đẩy lên
    jmp    r11                              ; Nhảy trực tiếp vào hàm thư viện đã phân giải!
```

*Lưu ý sâu sắc về kích thước khung ngăn xếp*: Vì `_dl_runtime_resolve_xsavec` căn chỉnh `RSP` theo 64 byte và trừ đi khoảng `0x380` đến hơn `0x900` byte (tùy CPU có hỗ trợ AVX-512 hay không), nếu không gian ngăn xếp còn lại quá hẹp hoặc bị đặt quá sát phân đoạn dữ liệu liền trước như `.dynamic`, lệnh lưu ngữ cảnh sẽ ghi đè dữ liệu quan trọng hoặc gây lỗi truy cập trang (`SIGSEGV`). Đây chính là nguyên nhân kỹ thuật mà *CTF Wiki* chỉ ra khi khảo sát tương tác giữa di chuyển ngăn xếp (stack pivot) và trình liên kết động trên x86-64.

Bên trong hàm C `_dl_fixup(struct link_map *l, ElfW(Word) reloc_arg)` thuộc `glibc/elf/dl-runtime.c`, chuỗi suy dẫn địa chỉ diễn ra qua 5 bước toán học tường minh:

```c
// Tóm lược logic lõi từ glibc/elf/dl-runtime.c (_dl_fixup)
DL_FIXUP_VALUE_TYPE _dl_fixup(struct link_map *l, ElfW(Word) reloc_arg) {
    // Bước 1: Đọc con trỏ bảng ký hiệu .dynsym và bảng chuỗi .dynstr từ l->l_info[]
    const ElfW(Sym) *const symtab = (const void *) D_PTR(l, l_info[DT_SYMTAB]);
    const char *strtab = (const void *) D_PTR(l, l_info[DT_STRTAB]);

    // Bước 2: Định vị bản ghi Elf64_Rela trong .rela.plt theo reloc_arg
    const PLTREL *const reloc = (const void *) (D_PTR(l, l_info[DT_JMPREL]) + reloc_offset);
    const ElfW(Sym) *sym = &symtab[ELFW(R_SYM)(reloc->r_info)];
    void *const rel_addr = (void *)(l->l_addr + reloc->r_offset);

    // Bước 3: Kiểm tra ràng buộc toàn vẹn — bắt buộc phải là loại JUMP_SLOT (= 7 trên x86-64)
    assert(ELFW(R_TYPE)(reloc->r_info) == ELF_MACHINE_JMP_SLOT);

    // Bước 4: Nếu st_other & 0x3 == 0 (ký hiệu cần tra cứu toàn cục), kiểm tra DT_VERSYM
    //         rồi gọi _dl_lookup_symbol_x(strtab + sym->st_name, l, &sym, l->l_scope, version, ...)
    if (__builtin_expect(ELFW(ST_VISIBILITY)(sym->st_other), 0) == 0) {
        const struct r_found_version *version = NULL;
        if (l->l_info[VERSYMIDX(DT_VERSYM)] != NULL) {
            const ElfW(Half) *vernum = (const void *) D_PTR(l, l_info[VERSYMIDX(DT_VERSYM)]);
            ElfW(Half) ndx = vernum[ELFW(R_SYM)(reloc->r_info)] & 0x7fff;
            version = &l->l_versions[ndx];
            if (version->hash == 0) version = NULL;
        }
        result = _dl_lookup_symbol_x(strtab + sym->st_name, l, &sym, l->l_scope,
                                     version, ELF_RTYPE_CLASS_PLT, flags, NULL);
        value = DL_FIXUP_MAKE_VALUE(result, SYMBOL_ADDRESS(result, sym, false));
    } else {
        // Ký hiệu đã xác định nội bộ: chỉ cộng l->l_addr + sym->st_value
        value = DL_FIXUP_MAKE_VALUE(l, SYMBOL_ADDRESS(l, sym, true));
    }

    // Bước 5: Ghi kết quả địa chỉ hàm thật vào ô .got.plt (rel_addr) và trả về
    return elf_machine_fixup_plt(l, result, refsym, sym, reloc, rel_addr, value);
}
```

### 1.3.4. Cấu trúc `struct link_map` và Cơ chế Chèn Ký hiệu `LD_PRELOAD`

Mỗi đối tượng ELF được nạp vào tiến trình (tệp thực thi chính, `vdso`, `libc.so.6`, `ld-linux.so`, và các thư viện chia sẻ khác) đều được quản lý bởi một nút **`struct link_map`** kết nối với nhau thành danh sách liên kết kép thông qua cặp con trỏ `l_next` và `l_prev` (xuất phát từ cấu trúc toàn cục `_r_debug.r_map` mà trình gỡ lỗi GDB dùng để liệt kê danh sách thư viện chia sẻ):

- **`l_addr`**: Độ dời tải (load bias) — bằng `0` đối với tệp `ET_EXEC` cố định, và bằng địa chỉ nền ASLR đối với tệp `ET_DYN` (PIE hoặc `.so`). Mọi địa chỉ tương đối đều cộng với `l_addr`.
- **`l_name`**: Đường dẫn tệp đối tượng chia sẻ (chuỗi rỗng `""` cho tệp thực thi chính).
- **`l_ld`**: Con trỏ trỏ tới bảng `.dynamic` của đối tượng.
- **`l_info[]`**: Mảng con trỏ được lập chỉ mục theo giá trị `d_tag` (ví dụ `l_info[DT_STRTAB]` ở offset `0x68`, `l_info[DT_SYMTAB]` ở offset `0x70`, `l_info[DT_JMPREL]` ở offset `0xf8` trên `glibc` x86-64). Khi `ld-linux` phân tích `.dynamic` lúc khởi động, nó điền địa chỉ từng mục `Elf64_Dyn` vào `l_info[]` để truy xuất $O(1)$ về sau.

Thứ tự duyệt danh sách phạm vi tìm kiếm ký hiệu (`l_scope`) tuân theo nguyên tắc **first-match wins (tìm thấy đầu tiên thắng cuộc)**: tệp thực thi chính $\rightarrow$ các thư viện trong **`LD_PRELOAD`** $\rightarrow$ các thư viện trong `DT_NEEDED` theo thứ tự tìm kiếm chiều rộng (BFS). Chính cơ chế này tạo nên kỹ thuật **Symbol Interposition** bằng biến môi trường `LD_PRELOAD`:

- Trong nghiên cứu dịch ngược động (như ví dụ *HITB Bin 100* trong *CTF Wiki*), nhà phân tích biên dịch một thư viện chia sẻ nhỏ định nghĩa lại `sleep()` và `time()` rồi chạy `LD_PRELOAD=./time.so ./target`. Khi tiến trình phân giải `sleep`, `_dl_lookup_symbol_x` gặp biểu tượng `sleep` trong `time.so` trước `libc.so.6`, giúp bỏ qua độ trễ thời gian hoặc vô hiệu hóa kiểm tra `ptrace` mà không cần sửa tệp nhị phân gốc.
- **Giới hạn bảo mật bắt buộc**: Vì `LD_PRELOAD` có thể thay đổi hoàn toàn hành vi thư viện chuẩn, trình nạp `ld-linux` kiểm tra cờ **`AT_SECURE`** (do nhân Linux bật lên khi tệp có bit `SUID`/`SGID` khiến `ruid != euid` hoặc có Linux Capabilities đặc biệt). Khi `AT_SECURE != 0`, `ld-linux` sẽ **bỏ qua toàn bộ `LD_PRELOAD` (trừ thư viện trong đường dẫn tin cậy đã đánh dấu SUID), `LD_LIBRARY_PATH` và `LD_AUDIT`** để ngăn chặn leo thang đặc quyền cục bộ.

---

## 1.4. Đối chiếu Kiến trúc Windows PE / PE32+ (`IAT`, `EAT` & `Delay-Load`)

Mặc dù giải quyết cùng một bài toán kỹ thuật là đóng gói mã máy và liên kết thư viện chia sẻ, định dạng **PE/PE32+** trên Windows đi theo một triết lý thiết kế khác biệt căn bản so với ELF64. Nắm vững sự đối xứng và khác biệt giữa hai định dạng là yêu cầu bắt buộc với chuyên gia phân tích đa nền tảng.

### 1.4.1. Cấu trúc Phân tầng và Toán học Chuyển đổi `VA` $\leftrightarrow$ `RVA` $\leftrightarrow$ `FileOffset`

Một tệp PE32+ (64-bit) trên đĩa gồm 5 tầng nối tiếp:
1. **`IMAGE_DOS_HEADER`** (64 byte): Khởi đầu bằng `e_magic = 0x5A4D` (`"MZ"`). Trường quan trọng nhất là **`e_lfanew`** tại offset `0x3C`, lưu file offset trỏ thẳng tới tiêu đề NT thực sự.
2. **DOS Stub & Rich Header**: Đoạn mã 16-bit lịch sử kèm khối siêu dữ liệu Rich Header (mã hóa XOR) ghi vết phiên bản công cụ biên dịch MSVC.
3. **`IMAGE_NT_HEADERS64`**: Gồm `Signature = 0x00004550` (`"PE\0\0"`), `IMAGE_FILE_HEADER` (20 byte: kiến trúc `Machine`, số section `NumberOfSections`, dấu thời gian `TimeDateStamp`), và `IMAGE_OPTIONAL_HEADER64` (240 byte: `Magic = 0x020B`, điểm vào `AddressOfEntryPoint`, địa chỉ nền ưu tiên `ImageBase`, hai giá trị căn chỉnh `SectionAlignment` / `FileAlignment`, cờ bảo mật `DllCharacteristics`, và mảng **`DataDirectory[16]`**).
4. **`IMAGE_SECTION_HEADER[]`**: Mảng các mục 40 byte mô tả từng phân đoạn (`.text`, `.rdata`, `.data`, `.pdata`, `.rsrc`, `.reloc`), với quyền truy cập `Characteristics` và cả kích thước đĩa lẫn kích thước bộ nhớ ảo.
5. **Dữ liệu thô các phân đoạn**: Căn chỉnh trên đĩa theo `FileAlignment` (thường `0x200` = 512 byte), nhưng khi nạp vào RAM được trải rộng theo `SectionAlignment` (thường `0x1000` = 4096 byte).

Vì PE dùng **RVA (*Relative Virtual Address*)** thay cho địa chỉ tuyệt đối trong các bảng nội bộ, việc chuyển đổi giữa địa chỉ ảo thực tế (`VA`), `RVA` và vị trí byte trên tệp (`FileOffset`) tuân theo hai công thức bất biến:

$$\text{VA} = \text{ImageBase} + \text{RVA}$$

$$\text{FileOffset} = \text{PointerToRawData} + (\text{RVA} - \text{VirtualAddress})$$

với điều kiện tìm được phân đoạn thỏa mãn $\text{VirtualAddress} \le \text{RVA} < \text{VirtualAddress} + \max(\text{VirtualSize}, \text{SizeOfRawData})$.

### 1.4.2. Cơ chế Liên kết Động PE: `INT` $\leftrightarrow$ `IAT` và Bảng Xuất `EAT`

Khác với ELF (tìm ký hiệu trong một không gian tên phẳng toàn cục trên tất cả các `.so`), Windows PE sử dụng mô hình **liên kết theo cặp `(Tên DLL, Tên hàm hoặc Ordinal)`** lưu tại `DataDirectory[1]` (*Import Directory*):

```text
IMAGE_IMPORT_DESCRIPTOR (một bản ghi cho mỗi DLL, vd: KERNEL32.dll)
 ├── Name                ──► "KERNEL32.dll"
 ├── OriginalFirstThunk  ──► INT (Import Name Table — giữ nguyên tên/ordinal làm bản đối chiếu)
 │     ├── [0] ──► { Hint: 0x01A2, Name: "CreateFileW" }
 │     ├── [1] ──► { Hint: 0x02F4, Name: "ReadFile" }
 │     └── [2] ──► 0x0000000000000000 (kết thúc)
 └── FirstThunk          ──► IAT (Import Address Table — bị Windows Loader ghi đè VA thật lúc nạp!)
       ├── [0] ──► 0x00007FF8A4123450 (KERNEL32!CreateFileW)
       ├── [1] ──► 0x00007FF8A4128910 (KERNEL32!ReadFile)
       └── [2] ──► 0x0000000000000000
```

- **Trạng thái Eager Binding mặc định của Windows**: Khi Windows Loader (`ntdll!LdrpSnapModule`) nạp tệp PE, nó duyệt toàn bộ mảng `IMAGE_IMPORT_DESCRIPTOR`, nạp tất cả DLL phụ thuộc và **phân giải ngay lập tức** địa chỉ thực tế của từng hàm để ghi vào `IAT`, sau đó chuyển trang bộ nhớ chứa `IAT` (thường đặt trong phân đoạn `.rdata`) sang quyền **chỉ đọc (`PAGE_READONLY`)**. Điều này mang lại hiệu ứng bảo mật tương đương Full RELRO trên Linux!
- **Import by Ordinal**: Nếu bit cao nhất (bit 63 trên PE32+ hoặc bit 31 trên PE32) của `IMAGE_THUNK_DATA` bằng `1`, 16 bit thấp biểu diễn trực tiếp số thứ tự **Ordinal**, bỏ qua bước tra cứu tên chuỗi.
- **Bảng Xuất `EAT` (`IMAGE_EXPORT_DIRECTORY`, `DataDirectory[0]`)**: Mỗi DLL xuất hàm qua ba mảng song song:
  1. `AddressOfNames[NumberOfNames]`: Danh sách RVA tên hàm đã **sắp xếp tăng dần theo thứ tự từ điển**, cho phép `GetProcAddress` tìm kiếm nhị phân với độ phức tạp $O(\log N)$.
  2. `AddressOfNameOrdinals[NumberOfNames]`: Ánh xạ chỉ số tìm thấy $i$ sang chỉ số hàm $k = \text{AddressOfNameOrdinals}[i]$.
  3. `AddressOfFunctions[NumberOfFunctions]`: Chứa RVA thực của hàm tại vị trí $k$. Đặc biệt, nếu RVA thu được nằm lọt trong phạm vi `[ExportDir.VirtualAddress, ExportDir.VirtualAddress + ExportDir.Size)`, đó là một **Forwarded Export** (chuỗi dạng `"NTDLL.RtlAllocateHeap"`) chỉ thị cho loader chuyển tiếp truy vấn sang DLL khác.

### 1.4.3. Delay-Load Imports — "Lazy Binding" trên Windows

Để có được khả năng nạp trễ tương tự cơ chế Lazy Binding của ELF, trình liên kết MSVC cung cấp tính năng **Delay-Load DLL (`/DELAYLOAD:foo.dll`)**, lưu siêu dữ liệu tại `DataDirectory[13]` (`IMAGE_DIRECTORY_ENTRY_DELAY_IMPORT`) dưới dạng mảng cấu trúc `ImgDelayDescr`:

```text
  call [__imp_MySlowApi]   (nằm trong Delay-Load IAT, ban đầu trỏ về stub __imp_load_MySlowApi)
        │
        ▼ (Lần gọi thứ nhất)
  __imp_load_MySlowApi:
    lea  rax, [rip + __imp_MySlowApi]
    jmp  __tailMerge_foo_dll
        │
        ▼
  __tailMerge_foo_dll:
    (Lưu thanh ghi đối số RCX, RDX, R8, R9, XMM0–XMM3)
    call __delayLoadHelper2(&__DELAY_IMPORT_DESCRIPTOR_foo_dll, &__imp_MySlowApi)
         ├── Gọi LoadLibraryEx("foo.dll") nếu chưa nạp
         ├── Gọi GetProcAddress(hMod, "MySlowApi")
         └── Ghi đè địa chỉ thực vào Delay-Load IAT (__imp_MySlowApi)
    (Khôi phục thanh ghi đối số)
    jmp  rax    ──► Thực thi foo.dll!MySlowApi
```

Điểm khác biệt quan trọng là cơ chế Delay-Load trên Windows được **nhúng trực tiếp vào mã người dùng (thông qua thư viện `delayimp.lib`)** chứ không do nhân hay `ntdll` ép buộc, đồng thời vì Delay-Load IAT phải có quyền ghi để tự cập nhật lúc chạy, Microsoft đã bổ sung tùy chọn bảo mật **`/DEPENDENTLOADFLAG`** và cơ chế **Protected Delay-Load (`IMAGE_GUARD_PROTECT_DELAYLOAD_IAT`)** kết hợp cùng Control Flow Guard (CFG) để khóa trang Delay-Load IAT bằng `VirtualProtect` ngoại trừ khoảnh khắc cập nhật bên trong helper.

### 1.4.4. Bảng Đối chiếu Hệ thống ELF64 vs Windows PE32+

| Tiêu chí Kiến trúc | Linux ELF64 | Windows PE32+ |
| :--- | :--- | :--- |
| **Chữ ký nhận dạng** | `\x7fELF` tại offset `0x00` | `"MZ"` tại `0x00` + `"PE\0\0"` tại `e_lfanew` |
| **Phân tách nạp vs phân tích** | Hai bảng độc lập: `Phdr` (Segments) và `Shdr` (Sections) | Một bảng `IMAGE_SECTION_HEADER` phục vụ cả đĩa và RAM |
| **Không gian tên ký hiệu** | Phẳng toàn cục (Flat namespace), hỗ trợ `LD_PRELOAD` interposition | Phân cấp hai tầng: `(DLL Name, Function Name/Ordinal)` |
| **Bảng gọi hàm ngoại lai** | `.plt` / `.plt.sec` $\rightarrow$ `.got.plt` (hoặc `.got` với `-fno-plt`) | `IAT` (gọi gián tiếp `call [rip + __imp_func]`) |
| **Chiến lược liên kết mặc định** | Lịch sử: Lazy Binding; Linux 2026: **Eager (`-z now` + Full RELRO)** | **Eager Binding** mặc định (`IAT` khóa chỉ đọc trong `.rdata`) |
| **Liên kết trễ (On-demand)** | Lazy Binding qua `_dl_runtime_resolve` | Tùy chọn `/DELAYLOAD` qua `__delayLoadHelper2` |
| **Định vị lại nền (ASLR)** | PIC (`RIP-relative`) + `.rela.dyn` (`R_X86_64_RELATIVE`) | Bảng `.reloc` (`IMAGE_REL_BASED_DIR64`) fixup khi đổi `ImageBase` |
| **Hàm chạy trước `main()`** | `.preinit_array`, `.init`, `.init_array` | `TLS Callbacks` (`DataDirectory[9]`), `DllMain`, CRT initializers |
| **Bảo vệ bảng địa chỉ động** | `PT_GNU_RELRO` (Partial / Full RELRO) | `IAT` đặt trong `.rdata` (`PAGE_READONLY`) + Guard CFG/XFG |
| **Lưu trữ riêng luồng (TLS)** | Thanh ghi phân đoạn `FS` (`fs:0x28` chứa Stack Canary) | Thanh ghi phân đoạn `GS` (`gs:0x30` = TEB, `gs:0x60` = PEB) |

---

## 1.5. Quy trình Nạp Tiến trình Linux (`execve` $\rightarrow$ `ld-linux` $\rightarrow$ `main`)

Khi một shell thực thi lệnh `./program arg1`, không phải `main()` là hàm đầu tiên được chạy. Hàng nghìn chỉ thị của nhân và trình liên kết động phải hoàn tất trước khi dòng lệnh C đầu tiên của lập trình viên nhận quyền điều khiển:

### Giai đoạn 1: Trong Nhân Linux (`sys_execve` $\rightarrow$ `load_elf_binary`)

1. Nhân đọc 128 byte đầu tệp để nhận diện định dạng qua danh sách `formats` và gọi trình xử lý **`load_elf_binary()`** trong `fs/binfmt_elf.c`.
2. Nhân giải phóng không gian địa chỉ cũ của tiến trình gọi, kiểm tra `PT_GNU_STACK` để thiết lập cờ quyền ngăn xếp (`READ_IMPLIES_EXEC` tắt mặc định trên hệ thống NX), và thiết lập nền ngẫu nhiên **ASLR** (`arch_mmap_rnd()`, `randomize_stack_top()`).
3. Nhân duyệt các phân đoạn `PT_LOAD` của tệp thực thi và gọi `elf_map()` ánh xạ chúng vào bộ nhớ ảo tiến trình (áp dụng `load_bias` ngẫu nhiên nếu là tệp PIE `ET_DYN`).
4. Nếu có phân đoạn `PT_INTERP`, nhân mở tệp trình liên kết động (`/lib64/ld-linux-x86-64.so.2`), ánh xạ các `PT_LOAD` của chính `ld-linux` vào vùng `mmap`, rồi **đặt điểm khởi chạy ban đầu `RIP` vào `_start` của `ld-linux`** (thay vì `e_entry` của tệp thực thi!).
5. Nhân dựng **khung ngăn xếp khởi tạo (Initial Process Stack)** ở đỉnh bộ nhớ người dùng, chứa lần lượt: `argc`, mảng con trỏ `argv[]`, mảng con trỏ `envp[]`, và mảng các cặp khóa-giá trị **Auxiliary Vector (`Elf64_auxv_t`)**:

```text
Địa chỉ cao (đỉnh Stack)
  ┌──────────────────────────────────────────────────────┐
  │ Chuỗi ASCII thực của argv[], envp[], tên tệp thực thi │
  │ 16 byte ngẫu nhiên thuần (do nhân sinh cho AT_RANDOM) │
  ├──────────────────────────────────────────────────────┤
  │ Auxiliary Vector (auxv[]): kết thúc bằng AT_NULL (0)  │
  │   { AT_SYSINFO_EHDR, địa chỉ vDSO }                  │
  │   { AT_PHDR,   địa chỉ Program Header của binary }   │
  │   { AT_PHNUM,  số lượng Phdr }                       │
  │   { AT_BASE,   địa chỉ nền của ld-linux.so }         │
  │   { AT_ENTRY,  e_entry (_start) của binary chính! }  │
  │   { AT_RANDOM, con trỏ tới 16 byte ngẫu nhiên trên } │
  │   { AT_SECURE, 1 nếu SUID/Capabilities, ngược lại 0 }│
  ├──────────────────────────────────────────────────────┤
  │ NULL (kết thúc envp)                                 │
  │ envp[0], envp[1], ..., envp[m-1]                     │
  ├──────────────────────────────────────────────────────┤
  │ NULL (kết thúc argv)                                 │
  │ argv[0], argv[1], ..., argv[argc-1]                  │
  ├──────────────────────────────────────────────────────┤
  │ argc                                      <── RSP    │
  └──────────────────────────────────────────────────────┘
Địa chỉ thấp
```

:::concept Giải nghĩa Kỹ thuật: Vai trò của `Auxiliary Vector (auxv)` đối với Bảo mật Hiện đại
`Auxiliary Vector` là kênh truyền dữ liệu tin cậy một chiều từ nhân Linux sang trình liên kết động `ld-linux` và thư viện `libc` ngay tại thời điểm khởi sinh tiến trình, không thể bị thay đổi bởi biến môi trường thông thường:
- **`AT_RANDOM`**: Cung cấp 16 byte entropy mật mã sinh trực tiếp từ bộ sinh số ngẫu nhiên của nhân (`get_random_bytes`). Ngay trong giai đoạn khởi tạo `security_init()`, `ld-linux` trích xuất 8 byte đầu (với byte thấp nhất ép về `0x00` để chặn rò rỉ qua hàm chuỗi kết thúc bằng null) để tạo **Stack Canary** đặt tại `fs:0x28`, và dùng 8 byte còn lại làm khóa **Pointer Guard (`PTR_MANGLE`)** đặt tại `fs:0x30` để mã hóa các con trỏ hàm nội bộ (như `atexit` handlers hay `jmp_buf`).
- **`AT_SYSINFO_EHDR`**: Cung cấp địa chỉ ánh xạ của **[vDSO]**, giúp `libc` thực hiện các lời gọi tần suất cao như `clock_gettime()` và `gettimeofday()` ngay trong user-space mà không tốn chi phí chuyển ngữ cảnh vào nhân.
- **`AT_SECURE`**: Công tắc nguyên tử quyết định trình liên kết động có kích hoạt chế độ an toàn (`__libc_enable_secure`) để phớt lờ `LD_PRELOAD` và `LD_LIBRARY_PATH` hay không.
:::

### Giai đoạn 2: Trình Liên kết Động `ld-linux` và Khởi tạo CRT

1. Nhân chuyển từ Ring 0 sang Ring 3 tại `_start` của `ld-linux`. Hàm `_dl_start()` tự tái định vị chính bản thân `ld-linux` (bootstrap relocation), sau đó đọc `AT_PHDR` và `AT_ENTRY` từ `auxv` để tìm bảng `.dynamic` của tệp thực thi chính.
2. `ld-linux` đệ quy tải mọi thư viện trong `DT_NEEDED` (và `LD_PRELOAD`), xây dựng danh sách `struct link_map`, thực hiện toàn bộ tái định vị `DT_RELA` (`.rela.dyn`), và nếu có cờ `DF_1_NOW` / `DT_BIND_NOW` (Full RELRO) thì phân giải luôn toàn bộ `.rela.plt`.
3. `ld-linux` áp dụng `mprotect(..., PROT_READ)` lên vùng `PT_GNU_RELRO` của từng module, thiết lập vùng TLS (`arch_prctl(ARCH_SET_FS, ...)` để trỏ thanh ghi `FS` vào khối `tcbhead_t`), chạy các hàm khởi tạo `.init_array` của các thư viện phụ thuộc, rồi nhảy tới địa chỉ **`AT_ENTRY` (`_start` của chương trình chính)**.
4. Đoạn mã khởi động `_start` (liên kết từ `crt1.o`) không nhận trực tiếp `main`, mà chuẩn bị các tham số (địa chỉ `main`, `argc`, `argv`, và trên glibc cũ là con trỏ `__libc_csu_init` / `__libc_csu_fini`) rồi gọi **`__libc_start_main()`** trong `libc.so.6`.
5. `__libc_start_main()` thiết lập bộ xử lý dọn dẹp `atexit`, thực thi tuần tự mọi con trỏ hàm trong `.init_array` của chương trình chính (ví dụ constructor C++ toàn cục hoặc hàm đánh dấu `__attribute__((constructor))`), cuối cùng mới gọi **`main(argc, argv, envp)`**. Khi `main()` trả về, quyền điều khiển quay lại `__libc_start_main()` để gọi `exit()`, chạy `.fini_array` và kết thúc tiến trình qua `exit_group`.

---

## 1.6. Bố cục Không gian Bộ nhớ Ảo Tiến trình x86-64

Trên kiến trúc x86-64 sử dụng phân trang 4 mức (4-level paging, 48-bit địa chỉ ảo), không gian địa chỉ 64-bit được chia thành hai nửa hợp lệ (*canonical addresses*) ngăn cách bởi một khoảng trống không hợp lệ ở giữa (non-canonical hole):

```text
0xFFFFFFFFFFFFFFFF ┌────────────────────────────────────────────────────────┐
                   │   Không gian Nhân Linux (Kernel Space, Ring 0)         │
                   │   (Direct map RAM, vmalloc, Kernel .text, modules...)  │
0xFFFF800000000000 ├────────────────────────────────────────────────────────┤
                   │   [Non-canonical Address Hole — truy cập gây #GP]      │
0x00007FFFFFFFFFFF ├────────────────────────────────────────────────────────┤
                   │ [vsyscall] (0xffffffffff600000, kế thừa, chỉ đọc/x-only)│
                   │ [vdso] (r-xp) & [vvar] (r--p) — ánh xạ bởi nhân        │
                   ├────────────────────────────────────────────────────────┤
                   │ [stack] (rw-p)                                         │
                   │     ↓ Tăng từ địa chỉ CAO xuống địa chỉ THẤP           │
                   │     ... (khoảng trống ASLR ngẫu nhiên) ...             │
                   ├────────────────────────────────────────────────────────┤
                   │ Vùng ánh xạ động (mmap region, tăng xuống dưới):       │
                   │   - ld-linux-x86-64.so.2 (r--, r-x, r--, rw-)          │
                   │   - libc.so.6 và các thư viện .so khác                 │
                   │   - Khối malloc lớn (>= 128 KiB), thread stacks, TLS   │
                   ├────────────────────────────────────────────────────────┤
                   │     ... (khoảng trống không ánh xạ) ...                │
                   │     ↑ Tăng từ địa chỉ THẤP lên địa chỉ CAO             │
                   │ [heap] (rw-p, quản lý qua brk()/sbrk() & ptmalloc2)    │
                   ├────────────────────────────────────────────────────────┤
                   │ Tệp thực thi ELF (tại 0x400000 nếu No-PIE, hoặc        │
                   │ 0x555555554000+rand nếu PIE):                          │
                   │   - Segment RW- (.got.plt, .data, .bss)                │
                   │   - Segment R-- RELRO (.init_array, .dynamic, .got)    │
                   │   - Segment R-- (.rodata, .eh_frame)                   │
                   │   - Segment R-X (.init, .plt, .plt.sec, .text, .fini)  │
                   │   - Segment R-- (ELF Header, Phdr, .dynsym, .dynstr)   │
0x0000000000000000 └────────────────────────────────────────────────────────┘
  (Trang 0x0000..0xFFFF luôn cấm truy cập — vm.mmap_min_addr — chặn null-deref)
```

*(Lưu ý: Trên các CPU x86-64 hỗ trợ phân trang 5 mức LA57 / Intel 5-level paging, không gian người dùng mở rộng lên 57 bit tới `0x00FFFFFFFFFFFFFF`, mở rộng biên độ entropy cho ASLR thêm đáng kể.)*

### Ba Cấp độ Bảo vệ RELRO (Relocation Read-Only)

Hiểu cấu trúc `.dynamic` và `.got.plt` cho phép ta giải thích chính xác bản chất ba cấp độ phòng thủ **RELRO** do trình liên kết GNU `ld` và `lld` triển khai:

1. **No RELRO (`-z norelro`)**: Không tồn tại phân đoạn `PT_GNU_RELRO`. Toàn bộ `.init_array`, `.fini_array`, `.dynamic`, `.got` và `.got.plt` đều nằm trong phân đoạn `RW-`. Bất kỳ lỗi ghi bộ nhớ tùy ý (arbitrary write) nào cũng có thể sửa trực tiếp bảng `.dynamic` (thay đổi con trỏ `DT_STRTAB`), ghi đè con trỏ hàm dọn dẹp `.fini_array`, hoặc chiếm đoạt mục `.got.plt`.
2. **Partial RELRO (`-z relro -z lazy`)**: Trình liên kết sắp xếp lại bố cục sao cho các bảng siêu dữ liệu nội bộ (`.init_array`, `.fini_array`, `.dynamic`, `.got`) nằm trước `.got.plt` và bao phủ chúng bằng phân đoạn `PT_GNU_RELRO`. Sau khi khởi động, `ld-linux` khóa vùng này thành chỉ đọc (`R--`), vô hiệu hóa việc sửa `.dynamic` hay `.fini_array`. Tuy nhiên, vì vẫn giữ **Lazy Binding**, bảng **`.got.plt` bắt buộc phải giữ quyền ghi `RW-`** để `_dl_fixup()` cập nhật địa chỉ hàm về sau — để lại bề mặt rủi ro cho kỹ thuật ghi đè GOT và `ret2dlresolve`.
3. **Full RELRO (`-z relro -z now`)**: Bật đồng thời `PT_GNU_RELRO` và cờ `DT_BIND_NOW` / `DF_1_NOW`. Trình liên kết động phân giải **100% ký hiệu hàm ngoại lai ngay tại thời điểm khởi tạo**, sau đó mở rộng phạm vi `PT_GNU_RELRO` trùm kín cả `.got` lẫn `.got.plt` (thậm chí trình biên dịch kết hợp `-fno-plt` để gọi thẳng qua `.got` mà không cần stub `.plt`!). Khi `main()` bắt đầu chạy, toàn bộ bảng địa chỉ hàm đều đã bị khóa cứng `R--` ở cấp phần cứng MMU; mọi nỗ lực ghi vào GOT đều lập tức kích hoạt ngoại lệ phần cứng `SIGSEGV`.

:::modern2026 Đánh giá năm 2026: Full RELRO, `-z now` Mặc định, Tách 4 Phân đoạn `PT_LOAD` & `.plt.sec` | status=evolved
So với giai đoạn 2015–2020 được mô tả trong nhiều bài viết kinh điển của *CTF Wiki* (nơi Partial RELRO và mô hình 2 phân đoạn `PT_LOAD` vẫn rất phổ biến), bức tranh kiến trúc tệp nhị phân Linux năm 2026 đã tiến hóa mạnh mẽ theo hướng **khóa chặt toàn bộ bề mặt liên kết động ngay từ mặc định biên dịch**:

1. **Full RELRO (`-Wl,-z,relro,-z,now`) & PIE mặc định trên toàn bộ distro chính thống**: Ubuntu (24.04/26.04), Debian, Fedora, RHEL và Arch Linux đều cấu hình trình biên dịch mặc định bật `-fPIE -pie` cùng `-z relro -z now` cho hầu hết mọi gói phần mềm hệ thống và dịch vụ mạng. Hệ quả trực tiếp là `GOT[1]` (`link_map`) và `GOT[2]` (`_dl_runtime_resolve`) thường **không còn được điền giá trị** (bằng `0`) khi không có lazy binding, triệt tiêu hoàn toàn bề mặt của các kỹ thuật thao túng GOT sau khởi động và `ret2dlresolve` kiểu truyền thống.
2. **Mô hình 4 phân đoạn `PT_LOAD` (`--rosegment`, chuẩn binutils 2.31+ & LLD)**: Thay vì gộp ELF Header, `.rodata` và `.text` vào chung một phân đoạn `R-X` như trước đây (vô tình biến dữ liệu bảng ký hiệu thành vùng có quyền thực thi, làm giàu nguồn gadget cho ROP), trình liên kết hiện đại tách riêng rẽ: `PT_LOAD[0]` (`R--`, headers & bảng động), `PT_LOAD[1]` (`R-X`, chỉ chứa mã máy thực thi thuần túy), `PT_LOAD[2]` (`R--`, `.rodata` & bảng unwind), và `PT_LOAD[3]` (`RW-`, dữ liệu ghi với phần đầu được `PT_GNU_RELRO` khóa chỉ đọc).
3. **Tối ưu `-fno-plt` và Bảng `.plt.sec` tương thích Intel CET (IBT)**: Khi biên dịch với `-fcf-protection=full` (bật mặc định trên các bản phân phối x86-64 hiện đại), trình liên kết tạo thêm phân đoạn **`.plt.sec`** nơi mỗi stub hàm mở đầu bằng lệnh **`endbr64`** (`F3 0F 1E FA`) để thỏa mãn kiểm tra nhánh gián tiếp phần cứng (Indirect Branch Tracking). Đồng thời, cờ `-fno-plt` cho phép trình biên dịch thay `call func@plt` bằng `call qword ptr [rip + func@GOTPCREL]`, vừa giảm một bước nhảy gián tiếp vừa loại bỏ hoàn toàn stub lazy binding.
4. **Hợp nhất cơ chế bảo vệ đa nền tảng**: Trên Windows 11/Server 2025–2026 và macOS/iOS (Mach-O Chained Fixups), xu hướng cũng đồng quy tuyệt đối: đóng băng bảng địa chỉ nhập (Protected IAT / `__DATA_CONST`), xác thực con trỏ bằng phần cứng (ARM64 PAC, Intel CET), và chuyển siêu dữ liệu tái định vị sang định dạng gọn nhẹ, kiểm tra nghiêm ngặt ngay trong trình nạp.
:::

---

## 1.7. Tổng kết Chương 1

Tệp nhị phân không phải là một khối mã máy tĩnh mà là một hệ thống siêu dữ liệu chặt chẽ kết nối trình biên dịch, nhân hệ điều hành và trình liên kết động. Khi phân tích bất kỳ mục tiêu ELF64 hay PE32+ nào, nhà nghiên cứu luôn cần bắt đầu bằng năm câu hỏi chuẩn mực:
1. Tệp thuộc kiến trúc và kiểu gì (`ET_EXEC` hay `ET_DYN`/PIE; PE32 hay PE32+)?
2. Phân bổ quyền trang `R`/`W`/`X` giữa các phân đoạn `PT_LOAD` / `IMAGE_SECTION_HEADER` có tuân thủ nghiêm ngặt `W^X` không?
3. Trạng thái bảo vệ bảng địa chỉ liên kết động đang ở mức nào (No/Partial/Full RELRO; có `-fno-plt` hay `PT_GNU_RELRO` không; trên Windows có Dynamic Base, High-Entropy VA, CFG và Protected Delay-Load không)?
4. Có hàm khởi tạo ẩn nào chạy trước `main()` trong `.init_array` hoặc `TLS Callbacks` không?
5. Toàn bộ danh sách thư viện phụ thuộc (`DT_NEEDED` / Import Directory) và cơ chế phân giải ký hiệu có nhất quán với hành vi quan sát được trong bộ nhớ ảo tiến trình không?

Nắm vững những nền tảng cấu trúc này sẽ mở đường trực tiếp cho Chương 2: kỹ thuật dịch ngược tĩnh và động, nhận diện thuật toán mật mã, giải mã tệp đóng gói (unpacking), phá rối luồng điều khiển (deobfuscation) và phân tích các cơ chế chống gỡ lỗi trên cả Linux lẫn Windows.
