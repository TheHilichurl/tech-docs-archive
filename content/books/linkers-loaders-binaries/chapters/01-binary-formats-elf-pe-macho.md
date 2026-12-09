# Chương 1: Giải phẫu Định dạng Nhị phân — ELF64, Windows PE/COFF & Apple Mach-O

Một tệp thực thi không phải là một mảng byte mã máy đổ liên tiếp từ đầu đến cuối. Bên trong một tệp nhị phân thực thụ chứa đồng thời mã máy thực thi, hằng số chuỗi chỉ đọc, biến toàn cục đã khởi tạo, mô tả kích thước vùng nhớ toàn bằng `0` không tốn dung lượng đĩa, danh sách thư viện cần nạp động, bảng ký hiệu cho trình gỡ lỗi, thông tin tháo dỡ ngăn xếp khi ném ngoại lệ và chữ ký mật mã xác thực tính toàn vẹn. Nhiệm vụ của **định dạng nhị phân (Binary Format)** là đóng gói toàn bộ thông tin đa dạng ấy vào một cấu trúc dữ liệu chuẩn hóa sao cho cả trình liên kết, bộ nạp của nhân hệ điều hành lẫn các công cụ dịch ngược đều tìm thấy đúng thứ mình cần trong vài micro-giây.

Chương này giải phẫu ba định dạng nhị phân thống trị điện toán hiện đại: **ELF64** (*Executable and Linkable Format* trên Linux, BSD, Android, nhúng RISC-V/ARM), **PE/COFF** (*Portable Executable* trên Windows x64/ARM64), và **Mach-O** (*Mach Object* trên macOS và iOS). Với mỗi định dạng, chúng ta lần lượt đi qua ba lớp: **bài toán kiến trúc thực tế**, **giải phẫu chính xác từng trường cấu trúc và phép tính offset**, và **thực tế vận hành năm 2026**.

---

## 1. ELF64: Thiết kế Hai Góc nhìn của Thế giới Unix/Linux

### Lớp 1 — Bài toán & Trực giác thực tế

Tại sao một tệp thực thi trên Linux lại cần tới **hai bảng mục lục song song** để mô tả cùng một đống byte mã máy và dữ liệu bên trong? Hãy đặt mình vào vị trí của hai người tiêu dùng hoàn toàn trái ngược nhau:
- **Người tiêu dùng thứ nhất là Linker (`ld`/`lld`/`mold`) và Debugger (`gdb`/Ghidra):** Họ cần phân loại chi tiết theo *vai trò lập trình*: đây là hàm biên dịch (`.text`), đây là bảng hằng số chuỗi (`.rodata`), đây là danh sách hàm khởi tạo trước `main` (`.init_array`), đây là bảng ký hiệu (`.symtab`), còn kia là thông tin gỡ lỗi DWARF (`.debug_info`). Linker cần biết từng mảnh nhỏ này để ghép nối hoặc tối ưu hóa.
- **Người tiêu dùng thứ hai là Nhân Hệ điều hành (`execve` → `load_elf_binary`):** Nhân OS **không quan tâm** chuỗi hằng số nằm ở `.rodata` hay `.rodata.str1.1`, càng không bận tâm tới `.debug_info`. Khi nạp chương trình vào RAM, phần cứng MMU quản lý quyền truy cập theo **trang bộ nhớ 4 KiB (`R`, `W`, `X`)**. Nhân chỉ cần biết đúng 3–4 khối lớn (gọi là **Segments**): khối nào chỉ đọc để ánh xạ làm `R--`, khối nào chứa mã máy để ánh xạ làm `R-X`, và khối nào chứa biến khả biến để ánh xạ làm `RW-`.

```text
                Tệp ELF64 trên Đĩa (Cấu trúc Vật lý Duy nhất)
 ┌─────────────────────────────────────────────────────────────────────────┐
 │ Elf64_Ehdr (64 byte @ 0x00)                                             │
 ├─────────────────────────────────────────────────────────────────────────┤
 │ Program Header Table (e_phoff, thường @ 0x40, e_phnum * 56B)            │
 ├──────────────────────────┬──────────────────────────────────────────────┤
 │ Góc nhìn Thực thi        │ Góc nhìn Liên kết (Sections)                 │
 │ (Execution View)         │ (Linking View)                               │
 │                          │                                              │
 │ Segment 0: PT_LOAD (R--) │ .interp, .note.gnu.build-id, .gnu.hash,      │
 │                          │ .dynsym, .dynstr, .rela.dyn, .rela.plt       │
 │ Segment 1: PT_LOAD (R-X) │ .init, .plt, .plt.sec, .text, .fini          │
 │ Segment 2: PT_LOAD (R--) │ .rodata, .eh_frame_hdr, .eh_frame            │
 │ Segment 3: PT_LOAD (RW-) │ .init_array, .fini_array, .dynamic, .got,    │
 │   (gồm PT_GNU_RELRO ở đầu│ .got.plt, .data, [.bss chiếm 0 byte đĩa!]   │
 │    & .bss mở rộng p_memsz│                                              │
 ├──────────────────────────┴──────────────────────────────────────────────┤
 │ .symtab, .strtab, .shstrtab, .debug_* (Không nằm trong PT_LOAD nào!)    │
 ├─────────────────────────────────────────────────────────────────────────┤
 │ Section Header Table (e_shoff @ cuối tệp, e_shnum * 64B)                │
 └─────────────────────────────────────────────────────────────────────────┘
```

Một tệp đối tượng khả tái định vị (`.o`, `ET_REL`) **chỉ có Section Header Table (`SHT`)** và không có `PHT` vì nó chưa được chạy. Ngược lại, một tệp thực thi (`ET_EXEC` hoặc `ET_DYN`) có thể dùng `strip` xóa sạch thông tin section (hoặc cố tình làm hỏng `e_shoff = 0`, `e_shnum = 0`) mà nhân Linux vẫn chạy phà phà vì bộ nạp chỉ đọc `Program Header Table (`PHT`)`.

### Lớp 2 — Giải phẫu Cấu trúc `Elf64_Ehdr`, `Elf64_Phdr` & `Elf64_Shdr`

Mọi tệp ELF64 chuẩn (little-endian x86-64/ARM64/RISC-V) mở đầu tại offset `0x00` bằng tiêu đề **`Elf64_Ehdr` dài đúng 64 byte**:

```c
// Trích lược cấu trúc chuẩn từ <elf.h> (64 byte cố định trên ELF64)
typedef struct {
    unsigned char e_ident[16];  // [0..3]="\x7fELF", [4]=EI_CLASS(2=64b), [5]=EI_DATA(1=LSB), [6]=1
    uint16_t      e_type;       // 1=ET_REL (.o), 2=ET_EXEC (Static/No-PIE), 3=ET_DYN (PIE hoặc .so)
    uint16_t      e_machine;    // 62=EM_X86_64, 183=EM_AARCH64, 243=EM_RISCV
    uint32_t      e_version;    // 1=EV_CURRENT
    uint64_t      e_entry;      // Địa chỉ ảo điểm vào _start (hoặc offset tương đối với PIE)
    uint64_t      e_phoff;      // File offset tới Program Header Table (thường 0x40 = 64)
    uint64_t      e_shoff;      // File offset tới Section Header Table (0 nếu thiếu/stripped)
    uint32_t      e_flags;      // Cờ đặc thù kiến trúc (vd: RISC-V RVC / ABI float flags)
    uint16_t      e_ehsize;     // 64 byte
    uint16_t      e_phentsize;  // 56 byte (sizeof(Elf64_Phdr))
    uint16_t      e_phnum;      // Số lượng Program Headers
    uint16_t      e_shentsize;  // 64 byte (sizeof(Elf64_Shdr))
    uint16_t      e_shnum;      // Số lượng Section Headers
    uint16_t      e_shstrndx;   // Chỉ số section .shstrtab chứa chuỗi tên các section
} Elf64_Ehdr;
```

Sau `e_phoff` là mảng `e_phnum` phần tử **`Elf64_Phdr` (mỗi phần tử 56 byte)** quyết định cách nhân hệ điều hành ánh xạ bộ nhớ ảo:

```c
typedef struct {
    uint32_t p_type;    // PT_LOAD(1), PT_DYNAMIC(2), PT_INTERP(3), PT_NOTE(4), PT_PHDR(6),
                        // PT_TLS(7), PT_GNU_EH_FRAME(0x6474e550), PT_GNU_STACK(0x6474e551),
                        // PT_GNU_RELRO(0x6474e552)
    uint32_t p_flags;   // PF_X(1), PF_W(2), PF_R(4)
    uint64_t p_offset;  // Offset bắt đầu trong tệp đĩa
    uint64_t p_vaddr;   // Địa chỉ ảo mục tiêu (hoặc offset từ base nếu ET_DYN)
    uint64_t p_paddr;   // Địa chỉ vật lý (dùng cho bootloader/firmware nhúng)
    uint64_t p_filesz;  // Kích thước dữ liệu thực có trên đĩa
    uint64_t p_memsz;   // Kích thước chiếm dụng trong không gian địa chỉ ảo
    uint64_t p_align;   // Ràng buộc căn chỉnh (thường 0x1000 = 4096 hoặc 0x200000)
} Elf64_Phdr;
```

:::concept Bất biến Đồng dư Trang & Cơ chế SHT_NOBITS của .bss
Để nhân Linux ánh xạ một trang dữ liệu từ tệp đĩa thẳng vào trang RAM vật lý bằng cơ chế *Zero-Copy Demand Paging* (`mmap` gắn với Page Cache), phần dư khi chia cho kích thước trang phần cứng (4 KiB = `0x1000`) của offset tệp và địa chỉ ảo **bắt buộc phải bằng nhau**:
$$p\_offset \equiv p\_vaddr \pmod{0x1000}$$
Ví dụ, nếu một đoạn mã bắt đầu tại `p_offset = 0x1000` thì `p_vaddr` phải kết thúc bằng `...000` (như `0x1000` hoặc `0x401000`). Trong trường hợp Linker gộp nhiều section sao cho `p_offset = 0x2e00` thì `p_vaddr` bắt buộc kết thúc bằng `...e00` để khi nhân làm tròn xuống bội số `0x1000`, cùng một trang tệp ánh xạ khớp khít vào cùng một trang RAM.

Đồng thời, hãy để ý bất đẳng thức $p\_memsz \ge p\_filesz$ ở đoạn `PT_LOAD` có quyền `PF_R | PF_W`. Nếu chương trình khai báo `static uint8_t big_buf[16 * 1024 * 1024];` (một mảng toàn cục 16 MiB chưa khởi tạo), Linker đặt nó vào section `.bss` mang cờ kiểu `SHT_NOBITS` trong `Elf64_Shdr`. Nhờ `SHT_NOBITS`, section này chiếm **0 byte trên đĩa** (`p_filesz` không tăng thêm 16 MiB!), nhưng Linker cộng thêm `0x1000000` vào trường `p_memsz` của Segment `RW-`. Lúc nạp, nhân Linux ánh xạ phần có trên đĩa (`.data`) trước, rồi nối tiếp bằng các trang bộ nhớ ẩn danh chứa toàn byte `0x00` (*zero-filled anonymous pages*) cho phần chênh lệch $p\_memsz - p\_filesz$.
:::

Ở góc nhìn liên kết, mỗi phần tử **`Elf64_Shdr` (64 byte)** mô tả chi tiết từng section (`sh_name` trỏ vào chuỗi trong `.shstrtab`, `sh_type` như `SHT_PROGBITS`/`SHT_NOBITS`/`SHT_SYMTAB`/`SHT_DYNSYM`/`SHT_RELA`, `sh_flags` gồm `SHF_ALLOC`/`SHF_WRITE`/`SHF_EXECINSTR`, `sh_addr`, `sh_offset`, `sh_size`, `sh_link`, `sh_entsize`). Đặc biệt, hai bảng ký hiệu phục vụ hai giai đoạn khác nhau:
- **`.symtab` + `.strtab`**: Bảng ký hiệu đầy đủ (`Elf64_Sym`, 24 byte/mục) gồm cả tên hàm `static`, biến cục bộ toàn cục và ký hiệu nội bộ, chỉ gắn `SHF_ALLOC = 0` nên **không bao giờ được nạp vào RAM** lúc chạy và có thể xóa sạch bằng `strip --strip-all`.
- **`.dynsym` + `.dynstr`**: Tập con thiết yếu chứa các ký hiệu nhập/xuất phục vụ liên kết động (`printf`, `malloc`...), mang cờ `SHF_ALLOC`, bắt buộc nằm gọn trong Segment `PT_LOAD (R--)` để `ld-linux.so` tra cứu tại runtime.

Bảng tóm tắt các section ELF64 quan trọng và phân loại lưu trữ:

| Section | Kiểu `sh_type` | Cờ `sh_flags` | Nạp RAM? | Vai trò Chính |
| :--- | :--- | :--- | :--- | :--- |
| `.text` | `PROGBITS` | `AX` (`R-X`) | Có | Mã máy thực thi của hàm |
| `.rodata` | `PROGBITS` | `A` (`R--`) | Có | Chuỗi hằng, bảng nhảy `switch`, hằng `const` |
| `.data` | `PROGBITS` | `WA` (`RW-`) | Có | Biến toàn cục/tĩnh đã khởi tạo khác `0` |
| `.bss` | **`NOBITS`** | `WA` (`RW-`) | Có (ảo) | Biến toàn cục chưa khởi tạo / khởi tạo `0` (**0B đĩa**) |
| `.symtab` | `SYMTAB` | *(rỗng)* | Không | Toàn bộ ký hiệu dùng lúc link & debug (bị `strip` xóa) |
| `.dynsym` | `DYNSYM` | `A` (`R--`) | Có | Ký hiệu động dùng bởi `ld-linux.so` (không thể `strip`) |

### Lớp 3 — Đánh giá 2026 & Trade-offs

:::modern2026 Phân mảnh Segment ELF Hiện đại (`separate-code`) & Bảo mật | status=valid
Từ Binutils 2.31+ đến các bản phân phối Linux năm 2026, cờ mặc định `-z separate-code` (bật sẵn trong `ld`, `lld` và `mold`) tách tệp ELF thành **4 đoạn `PT_LOAD` riêng biệt** (`R--` cho headers/dynamic → `R-X` riêng cho `.text`/`.plt` → `R--` riêng cho `.rodata`/`.eh_frame` → `RW-` cho `.got`/`.data`/`.bss`) thay vì gộp chung hai đoạn `R-X` và `RW-` như trước đây. Cách tách 4 đoạn này tuy tốn thêm tối đa vài trang đệm căn chỉnh `4 KiB` trên đĩa nhưng loại bỏ hoàn toàn các byte dữ liệu không phải mã lệnh (như hằng số chuỗi hay tiêu đề ELF) ra khỏi các trang mang quyền thực thi `X`, giúp chặn đứng nguy cơ lộ địa chỉ và giảm số gadget thực thi ngẫu nhiên trên trang `R-X`. Ngoài ra, công cụ giải phẫu nhị phân năm 2026 luôn ưu tiên trích xuất siêu dữ liệu động từ `PT_DYNAMIC` thay vì tin tưởng bảng `SHT` vốn có thể bị làm giả hoặc xóa bỏ.
:::

---

## 2. Windows PE/COFF: Địa chỉ RVA, Căn chỉnh Kép & DataDirectory

### Lớp 1 — Bài toán & Trực giác thực tế

Khác với ELF dùng chung một khuôn `Elf64_Ehdr` gọn nhẹ, định dạng **PE (*Portable Executable*)** của Windows mang trên mình di sản tương thích từ thời MS-DOS và chuẩn **COFF (*Common Object File Format*)** dùng cho tệp `.obj`. Một tệp `.exe` hoặc `.dll` luôn bắt đầu bằng một chương trình DOS thu nhỏ ở đầu tệp chỉ để in dòng chữ *"This program cannot be run in DOS mode"* nếu ai đó chạy nhầm trên hệ điều hành 16-bit cổ, trước khi trỏ xuống phần đầu PE thực thụ nằm sâu hơn bên trong.

Điểm khác biệt tư duy lớn nhất khi chuyển từ ELF sang PE là **khái niệm RVA (*Relative Virtual Address*)** và **hai mức căn chỉnh kích thước tách biệt**:
- Trên đĩa, để tiết kiệm dung lượng lưu trữ khi đóng gói nhiều DLL nhỏ, dữ liệu các section chỉ cần căn chỉnh theo bội số kích thước sector đĩa gọi là **`FileAlignment` (mặc định `0x200` = 512 byte)**.
- Nhưng khi nạp vào RAM, phần cứng x86-64/ARM64 quản lý phân quyền theo **trang bộ nhớ `0x1000` (4 KiB)**, nên khoảng cách giữa các section trong bộ nhớ ảo phải căn chỉnh theo **`SectionAlignment` (mặc định `0x1000`)**.

Hệ quả tất yếu: **vị trí một hàm trên đĩa và vị trí của nó trong bộ nhớ ảo KHÔNG dịch chuyển song song bằng một hằng số duy nhất!** Mọi kỹ sư dịch ngược Windows phải thành thạo phép quy đổi từ `VA` → `RVA` → `File Offset`.

### Lớp 2 — Giải phẫu Chuỗi Header PE32+ (64-bit) & Công thức Quy đổi RVA

Sơ đồ bố cục chuẩn của một tệp PE32+ (Windows 64-bit):

```text
Offset 0x00  ┌────────────────────────────────────────────────────────────┐
             │ IMAGE_DOS_HEADER (64 byte): e_magic = "MZ" (0x5A4D)        │
             │   ... e_lfanew @ offset 0x3C -> trỏ tới PE Signature       │
             ├────────────────────────────────────────────────────────────┤
             │ MS-DOS Stub (chương trình 16-bit + Rich Header của MSVC)   │
@ e_lfanew   ├────────────────────────────────────────────────────────────┤
             │ PE Signature: "PE\0\0" (4 byte = 0x00004550)               │
             ├────────────────────────────────────────────────────────────┤
             │ IMAGE_FILE_HEADER (COFF Header, 20 byte):                  │
             │   Machine (0x8664=x64, 0xAA64=ARM64), NumberOfSections,    │
             │   SizeOfOptionalHeader (0xF0=240B), Characteristics        │
             ├────────────────────────────────────────────────────────────┤
             │ IMAGE_OPTIONAL_HEADER64 (240 byte, KHÔNG hề tùy chọn!):    │
             │   Magic (0x020B=PE32+), AddressOfEntryPoint (RVA),         │
             │   ImageBase (vd: 0x140000000), SectionAlignment (0x1000),  │
             │   FileAlignment (0x200), SizeOfImage, DllCharacteristics   │
             │   DataDirectory[16] -> Export[0], Import[1], Resource[2],  │
             │                        Exception[3], Reloc[5], Debug[6]... │
             ├────────────────────────────────────────────────────────────┤
             │ Bảng Section Headers: N * IMAGE_SECTION_HEADER (40B/mục)   │
             │   Name, VirtualSize, VirtualAddress (RVA),                 │
             │   SizeOfRawData, PointerToRawData (FileOffset), Chars      │
             ├────────────────────────────────────────────────────────────┤
@ PointerTo  │ Dữ liệu Section .text (căn chỉnh 0x200 trên đĩa)           │
  RawData    │ Dữ liệu Section .rdata (.idata, .edata, DebugDir...)       │
             │ Dữ liệu Section .data, .pdata, .reloc                      │
             └────────────────────────────────────────────────────────────┘
```

Mỗi **`IMAGE_SECTION_HEADER` dài đúng 40 byte** chứa bốn con số định vị sống còn:
- `VirtualAddress`: **RVA** bắt đầu của section khi nạp vào RAM (luôn là bội số của `SectionAlignment = 0x1000`).
- `VirtualSize`: Kích thước thật của section trong bộ nhớ ảo (trước khi đệm trang).
- `PointerToRawData`: **File Offset** bắt đầu của section trên đĩa (luôn là bội số của `FileAlignment = 0x200`).
- `SizeOfRawData`: Kích thước đã đệm tròn theo `0x200` trên đĩa. Nếu `VirtualSize > SizeOfRawData` (hoặc `SizeOfRawData == 0`), phần đuôi chênh lệch cũng được Windows Loader điền số `0` trong RAM tương tự `.bss` của ELF!

**Phép toán Quy đổi `VA ↔ RVA ↔ File Offset`:**

$$\text{RVA} = \text{VA} - \text{ImageBase}$$
$$\text{FileOffset} = \text{PointerToRawData} + (\text{RVA} - \text{VirtualAddress})$$

Hãy kiểm chứng bằng một bài toán số thực tế. Giả sử một tệp `app.exe` 64-bit có `ImageBase = 0x140000000` (hoặc sau ASLR nạp ở `0x7FF6A1000000`) và bảng Section Header có hai dòng sau:

| Tên Section | `VirtualAddress` (RVA) | `VirtualSize` | `PointerToRawData` | `SizeOfRawData` |
| :--- | :--- | :--- | :--- | :--- |
| `.text` | `0x00001000` | `0x00002480` | `0x00000400` | `0x00002600` |
| `.rdata` | `0x00004000` | `0x00000B20` | `0x00002A00` | `0x00000C00` |

**Câu hỏi:** Biết biến chuỗi hằng nằm ở địa chỉ ảo `VA = 0x140004310` (hoặc `AddressOfEntryPoint` RVA là `0x12A0`). Hãy tìm vị trí byte chính xác của chúng trong tệp trên đĩa!
1. Với chuỗi tại `VA = 0x140004310`:
   - Tính $\text{RVA} = \text{0x140004310} - \text{0x140000000} = \text{0x4310}$.
   - Kiểm tra phạm vi các section: `.text` phủ từ `0x1000` đến `0x1000 + 0x2480 = 0x3480` (không chứa `0x4310`). `.rdata` phủ từ `0x4000` đến `0x4000 + 0xB20 = 0x4B20` (chứa `0x4310`!).
   - Tính độ lệch bên trong `.rdata`: $\text{RVA} - \text{VirtualAddress} = \text{0x4310} - \text{0x4000} = \text{0x310}$.
   - Cộng vào offset đĩa của `.rdata`: $\text{FileOffset} = \text{0x2A00} + \text{0x310} = \mathbf{0x2D10}$.
2. Với điểm vào `RVA = 0x12A0` (nằm trong `.text` `[0x1000 .. 0x3480)`):
   - $\text{FileOffset} = \text{0x0400} + (\text{0x12A0} - \text{0x1000}) = \mathbf{0x06A0}$.

Bên cạnh bảng section, phần cuối của `IMAGE_OPTIONAL_HEADER64` là mảng **`DataDirectory[16]`** gồm các cặp `{VirtualAddress (RVA), Size}`. Đây là "bảng mục lục chức năng" giúp Windows Loader nhảy thẳng tới Export Table (`[0]`), Import Table (`[1]`), Exception Table `.pdata` (`[3]`), Security Certificate (`[4]` — chú ý riêng mục này dùng **File Offset** thay vì RVA vì chứng chỉ Authenticode không cần nạp vào RAM!), Base Relocation Table `.reloc` (`[5]`), Debug Directory (`[6]`) và TLS Table (`[9]`).

### Lớp 3 — Đánh giá 2026 & Trade-offs

So với thiết kế hai tầng gọn sạch của ELF, PE/COFF mang nhiều dấu tích lịch sử hơn: tên gọi `OptionalHeader` thực chất là *bắt buộc* cho tệp thực thi (chỉ vắng mặt ở tệp `.obj` COFF); các trường kích thước RVA dùng số nguyên 32-bit giới hạn kích thước một module PE đơn lẻ tối đa `2 GiB` (`4 GiB` image size), dù địa chỉ nạp `ImageBase` đã là 64-bit (`0x140000000`). Tuy vậy, điểm cực kỳ tinh tế của PE là **mọi bảng điều phối cốt lõi đều dùng RVA thay vì địa chỉ tuyệt đối**, giúp nhân Windows di dời một DLL khi va chạm địa chỉ nhanh hơn nhiều. Tới năm 2026, chuẩn PE32+ vẫn duy trì tương thích ngược tuyệt đối trên Windows 11 x64 và **Windows on ARM (`ARM64EC`)** — nơi trường `Machine` phân biệt mã x64 giả lập với mã ARM64 gốc qua bảng CHPE (*Compiled Hybrid Portable Executable*) ngay trong `LoadConfigDirectory`.

---

## 3. Apple Mach-O: Load Commands, Fat Binary & Bắt buộc Ký số

### Lớp 1 — Bài toán & Trực giác thực tế

Khi thiết kế hệ điều hành NeXTSTEP (tiền thân của macOS/iOS), các kỹ sư đặt ra mục tiêu: định dạng nhị phân phải dễ mở rộng mà không phá vỡ cấu trúc bảng cố định, và đặc biệt phải hỗ trợ **đóng gói đa kiến trúc (Universal / Fat Binary)** — một tệp ứng dụng duy nhất có thể chạy bản gốc trên PowerPC lẫn x86, sau này là x86-64 lẫn **Apple Silicon ARM64**. Định dạng **Mach-O** giải quyết bài toán này bằng một cơ chế khác hẳn ELF và PE: bỏ khái niệm Header trỏ tới hai bảng tách rời ở cuối tệp, thay bằng một chuỗi liên tiếp các **`Load Commands`** tự mô tả độ dài nằm ngay dưới tiêu đề chính.

### Lớp 2 — Giải phẫu `mach_header_64`, `LC_SEGMENT_64` & Fat Header

Một lát cắt (*slice*) Mach-O 64-bit đơn lẻ bắt đầu bằng **`mach_header_64` (32 byte)**:

```c
// Cấu trúc chuẩn macOS <mach-o/loader.h>
struct mach_header_64 {
    uint32_t magic;       // 0xFEEDFACF (MH_MAGIC_64 little-endian)
    int32_t  cputype;     // 0x01000007 (CPU_TYPE_X86_64) hoặc 0x0100000C (CPU_TYPE_ARM64)
    int32_t  cpusubtype;  // 0x03 (x86_64 all) hoặc 0x02 (arm64e có PAC)
    uint32_t filetype;    // MH_OBJECT(1), MH_EXECUTE(2), MH_DYLIB(6), MH_DYLINKER(7)
    uint32_t ncmds;       // Số lượng Load Commands kế tiếp
    uint32_t sizeofcmds;  // Tổng kích thước (byte) của toàn bộ vùng Load Commands
    uint32_t flags;       // MH_DYLDLINK(0x4), MH_TWOLEVEL(0x80), MH_PIE(0x200000)
    uint32_t reserved;    // Đệm căn chỉnh 8 byte (chỉ có ở bản 64-bit)
};
```

Ngay sau byte thứ 32 là `ncmds` cấu trúc **`load_command`** nối đuôi nhau không khe hở. Mọi `load_command` đều khởi đầu bằng cặp `{uint32_t cmd; uint32_t cmdsize;}` cho phép trình phân tích và nhân XNU nhảy cóc qua lệnh chưa hiểu một cách an toàn. Các Load Command xương sống gồm:
- **`LC_SEGMENT_64`** (khác ELF: mỗi `LC_SEGMENT_64` như `__PAGEZERO`, `__TEXT`, `__DATA_CONST`, `__DATA`, `__LINKEDIT` lại **lồng trực tiếp mảng các `section_64` con bên trong chính nó**!):
  - `__PAGEZERO`: Vùng bảo vệ `4 GiB` đầu tiên (`[0x0 .. 0x100000000)`) có quyền `---` (*initprot = 0, maxprot = 0*), kích thước tệp `filesize = 0`, khiến mọi lỗi giải tham chiếu con trỏ `NULL` hoặc tràn số nguyên 32-bit bị phần cứng bẫy ngay lập tức.
  - `__TEXT`: Quyền `R-X`, chứa header Mach-O ở đầu, mã máy `__text`, chuỗi hằng `__cstring` và stub gọi động `__stubs`.
  - `__DATA_CONST`: Quyền `RW-` lúc khởi động rồi khóa sang `R--` sau khi `dyld` vá con trỏ (tương đương `PT_GNU_RELRO` của ELF).
  - `__DATA`: Quyền `RW-`, chứa biến khởi tạo `__data` và biến chưa khởi tạo `__bss` (nơi `filesize < vmsize`).
  - `__LINKEDIT`: Quyền `R--`, chứa bảng ký hiệu, chuỗi tên, bảng chained fixups và **chữ ký số** để trình nạp `dyld` và nhân XNU đọc.
- **`LC_LOAD_DYLIB` / `LC_LOAD_DYLINKER`**: Chỉ định đường dẫn thư viện động (như `/usr/lib/libSystem.B.dylib`) và trình liên kết động `/usr/lib/dyld`.
- **`LC_MAIN`**: Ghi offset `entryoff` tính từ đầu phân đoạn `__TEXT` tới hàm `main()` (từ macOS 10.8 thay thế cho `LC_UNIXTHREAD` nạp thanh ghi thô).
- **`LC_DYLD_CHAINED_FIXUPS` & `LC_DYLD_EXPORTS_TRIE`**: Thay thế bảng tái định vị rời rạc kiểu cũ bằng danh sách liên kết con trỏ xâu chuỗi ngay trong vùng dữ liệu `__DATA` và cây tiền tố exports nén.
- **`LC_CODE_SIGNATURE`**: Trỏ tới vùng dữ liệu `SuperBlob` ở cuối `__LINKEDIT` chứa danh sách giá trị băm SHA-256 cho **từng trang bộ nhớ 4 KiB** (`CodeDirectory`) và chữ ký mật mã CMS.

**Cơ chế Fat / Universal Binary (`0xCAFEBABE`):**
Khi gõ `file /usr/bin/python3` trên macOS, bạn thường thấy nó chứa đồng thời hai bản nhị phân: `x86_64` và `arm64e`. Tệp đó mở đầu bằng **`fat_header` (Big-Endian!)** với magic `0xCAFEBABE` (`nfat_arch = 2`), theo sau là mảng `fat_arch` cho biết mỗi kiến trúc nằm tại `offset` nào (căn chỉnh trang `16 KiB` trên Apple Silicon!). Nhân XNU chỉ cần đọc 1 trang đầu, xác định đúng lát cắt trùng với CPU hiện tại, rồi xử lý phần slice Mach-O tại offset đó như một tệp bình thường.

```text
Universal (Fat) Binary trên macOS:
┌────────────────────────────────────────────────────────────────┐
│ fat_header: magic = 0xCAFEBABE (Big-Endian), nfat_arch = 2     │
│ fat_arch[0]: CPU_TYPE_X86_64  | offset=0x4000   | size=0x18000 │
│ fat_arch[1]: CPU_TYPE_ARM64   | offset=0x1C000  | size=0x1A000 │
├────────────────────────────────────────────────────────────────┤
│ [Padding tới 0x4000]                                           │
├────────────────────────────────────────────────────────────────┤
│ Slice 0 @ 0x4000: mach_header_64 (0xFEEDFACF, X86_64) + ...    │
├────────────────────────────────────────────────────────────────┤
│ Slice 1 @ 0x1C000: mach_header_64 (0xFEEDFACF, ARM64) + ...    │
│   ... kết thúc bằng LC_CODE_SIGNATURE (SHA-256 từng trang 4KB) │
└────────────────────────────────────────────────────────────────┘
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trên hệ sinh thái Apple năm 2026 (`macOS Sequoia/Tahoe` và `iOS`), **`LC_CODE_SIGNATURE` không còn là tùy chọn bổ sung** mà là điều kiện tiên quyết cấp hạt nhân để thực thi bất kỳ trang mã nào trên chip Apple Silicon (`arm64`/`arm64e`). Mỗi khi hệ điều hành phân trang (*page-in*) một trang `4 KiB` của đoạn `__TEXT` vào RAM, nhân XNU tự động đối chiếu hàm băm SHA-256 của trang đó với bảng `CodeDirectory` trong `LC_CODE_SIGNATURE`; bất kỳ trang nào bị sửa đổi dù chỉ 1 bit sẽ kích hoạt **SIGKILL (`CS_KILL`)** ngay lập tức trước khi CPU thực thi lệnh đầu tiên. Ngay cả trình liên kết cục bộ khi bạn biên dịch thử trên máy Mac cũng tự động gắn một chữ ký *ad-hoc* (`codesign -s -`). Ngoài ra, việc chuyển sang **`LC_DYLD_CHAINED_FIXUPS`** giúp `dyld` nạp ứng dụng lớn (như trình duyệt hoặc IDE) nhanh hơn đáng kể nhờ thu gọn kích thước bảng fixup trong `__LINKEDIT` và tích hợp sẵn thông tin xác thực con trỏ **PAC (*Pointer Authentication Codes*)** của kiến trúc `arm64e`.

---

## 4. Ma trận Đối chiếu Ba Định dạng Nhị phân (ELF64 vs PE32+ vs Mach-O)

Bảng tổng hợp dưới đây giúp bạn chuyển đổi tư duy tức thì khi làm việc đa nền tảng:

| Khía cạnh Kiến trúc | Linux / Unix **ELF64** | Windows **PE32+ (COFF)** | macOS / iOS **Mach-O 64** |
| :--- | :--- | :--- | :--- |
| **Magic Bytes đầu tệp** | `7F 45 4C 46` (`\x7fELF`) | `4D 5A` (`MZ`) → `e_lfanew` → `50 45 00 00` (`PE\0\0`) | `CF FA ED FE` (`0xFEEDFACF` LE) hoặc Fat `CA FE BA BE` |
| **Định danh Tệp thực thi vs Thư viện** | `e_type`: `ET_EXEC` (2), `ET_DYN` (3 cho cả `.so` và PIE!) | `Characteristics`: cờ `IMAGE_FILE_DLL` (`0x2000`) | `filetype`: `MH_EXECUTE` (2), `MH_DYLIB` (6) |
| **Cấu trúc Định vị Bộ nhớ** | Hai bảng song song: `Phdr` (Execution) & `Shdr` (Linking) | Một bảng `IMAGE_SECTION_HEADER` + `DataDirectory[16]` | Chuỗi `Load Commands` (`LC_SEGMENT_64` chứa sẵn `section_64`) |
| **Đơn vị Địa chỉ Nội bộ** | Virtual Address (hoặc offset từ `0x0` với PIE) | **RVA** (lệch từ `ImageBase`) ↔ `File Offset` | Virtual Address (`vmaddr` từ `0x100000000` + `ASLR slide`) |
| **Vùng `.bss` Tiết kiệm Đĩa** | Section `SHT_NOBITS`; `p_memsz > p_filesz` | `VirtualSize > SizeOfRawData` | Section `S_ZEROFILL` trong `__DATA`; `vmsize > filesize` |
| **Trình Liên kết Động** | `PT_INTERP` (`/lib64/ld-linux-x86-64.so.2`) | `ntdll.dll` (`LdrpLoadDll` trong nhân người dùng) | `LC_LOAD_DYLINKER` (`/usr/lib/dyld`, dùng `dyld_shared_cache`) |
| **Khóa Chỉ đọc Sau Nạp** | `PT_GNU_RELRO` (`.got`, `.init_array`, `.dynamic`) | Bảo vệ `.rdata` + `CFG`/`VirtualProtect` | `LC_SEGMENT_64` `__DATA_CONST` chuyển sang `R--` |
| **Ký số Bắt buộc Lúc Nạp** | Tùy chọn (IMA/fs-verity trong môi trường đặc thù) | Authenticode (`DataDirectory[4]`), bắt buộc cho Driver/HVCI | **Bắt buộc trên Apple Silicon** (`LC_CODE_SIGNATURE` mỗi trang) |

---

## 5. Thực hành Tự Viết Parser Tối giản Đọc `Elf64_Ehdr` & `Elf64_Phdr`

Để biến kiến thức byte layout thành kỹ năng phản xạ tự nhiên, hãy viết một script Python 3 ngắn gọn (chỉ dùng thư viện chuẩn `struct`) để tự phân tích tệp `/bin/ls` hoặc `./app` mà không cần gọi `readelf`:

```python
# file: parse_elf_min.py -> python3 parse_elf_min.py /bin/ls
import struct, sys

PT_NAMES = {
    1: "PT_LOAD", 2: "PT_DYNAMIC", 3: "PT_INTERP", 4: "PT_NOTE",
    6: "PT_PHDR", 7: "PT_TLS", 0x6474e550: "PT_GNU_EH_FRAME",
    0x6474e551: "PT_GNU_STACK", 0x6474e552: "PT_GNU_RELRO"
}

with open(sys.argv[1], "rb") as f:
    data = f.read()

# Giải mã 64 byte Elf64_Ehdr (< = Little-Endian)
magic, e_class, e_data = struct.unpack_from("<4sBB", data, 0)
assert magic == b"\x7fELF" and e_class == 2, "Không phải tệp ELF64!"

e_type, e_machine, e_ver, e_entry, e_phoff, e_shoff, e_flags, \
    e_ehsize, e_phentsize, e_phnum, e_shentsize, e_shnum, e_shstrndx = \
    struct.unpack_from("<HHIQQQIHHHHHH", data, 16)

print(f"e_type={e_type} (2=EXEC,3=DYN) | e_entry=0x{e_entry:x} | phoff=0x{e_phoff:x} ({e_phnum} segs)")

for i in range(e_phnum):
    off = e_phoff + i * e_phentsize
    p_type, p_flags, p_offset, p_vaddr, p_paddr, p_filesz, p_memsz, p_align = \
        struct.unpack_from("<IIQQQQQQ", data, off)
    perms = ("R" if p_flags & 4 else "-") + ("W" if p_flags & 2 else "-") + ("X" if p_flags & 1 else "-")
    name = PT_NAMES.get(p_type, f"0x{p_type:x}")
    mod_ok = (p_align == 0) or ((p_offset % p_align) == (p_vaddr % p_align))
    print(f"  [{i:2d}] {name:16s} {perms} off=0x{p_offset:06x} va=0x{p_vaddr:08x} "
          f"fsz=0x{p_filesz:06x} msz=0x{p_memsz:06x} align=0x{p_align:x} mod_ok={mod_ok}")
```

Khi chạy đoạn mã trên với bất kỳ tệp thực thi Linux 64-bit nào, bạn sẽ tận mắt chứng kiến điều kiện `mod_ok=True` đúng cho 100% các phân đoạn `PT_LOAD`, thấy rõ đoạn `RW-` có `msz > fsz` chính là nơi chứa `.bss`, và đoạn `PT_GNU_STACK` mang quyền `RW-` (chứng tỏ **NX/DEP** đang được bật!). Sang **Chương 2**, chúng ta sẽ chuyển từ giải phẫu tĩnh cấu trúc tệp sang theo dõi công việc thực thụ của **Static Linker**: gộp hàng chục tệp `.o`, giải quyết xung đột ký hiệu, và thực hiện từng phép toán vá tái định vị.
