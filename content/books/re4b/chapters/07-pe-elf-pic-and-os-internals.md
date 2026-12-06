# Chương 7: Cấu trúc Tệp Nhị phân PE/ELF, Liên kết Động (IAT/GOT/PLT) & TLS

Một tệp thực thi không chỉ là dãy byte mã máy nằm trơ trọi trong phân đoạn `.text`. Trước khi CPU thực thi lệnh đầu tiên của hàm `main()`, bộ nạp của hệ điều hành (OS Loader) phải đọc hàng loạt cấu trúc tiêu đề, ánh xạ các phân vùng vào không gian địa chỉ ảo với quyền truy cập `R`/`W`/`X` riêng biệt, định vị lại địa chỉ (relocation) nếu bật **ASLR**, nạp các thư viện chia sẻ (`.dll` / `.so`), phân giải hàng trăm ký hiệu hàm nhập qua **IAT** hoặc **GOT/PLT**, khởi tạo vùng lưu trữ riêng từng luồng (**TLS**), và thậm chí chạy trước cả các hàm callback bí ẩn trước điểm vào chính. Nắm vững giải phẫu tệp **Windows PE/PE32+** và **Linux ELF64** — nội dung cốt lõi của Phần III (*OS-specific*) trong *Reverse Engineering for Beginners (RE4B)* — là kỹ năng phân biệt giữa người chỉ biết đọc vài dòng disassembly với một kỹ sư phân tích nhị phân thực thụ.

---

## 7.1. Giải phẫu Định dạng Windows PE / PE32+ (Portable Executable)

Mọi tệp `.exe`, `.dll`, `.sys` (driver), `.ocx` và cả tệp `.efi` (UEFI) trên hệ sinh thái Windows đều tuân theo định dạng **PE** (32-bit, *PE32*) hoặc **PE32+** (64-bit, kế thừa từ chuẩn COFF của Unix).

### Chuỗi Tiêu đề Từ DOS Stub đến `IMAGE_OPTIONAL_HEADER64`

Cấu trúc phân tầng của một tệp PE trên đĩa bắt đầu từ byte `0x00`:

```text
Offset 0x0000  ┌──────────────────────────────────────────────────────┐
               │ IMAGE_DOS_HEADER (64 byte)                           │
               │   +0x00: e_magic = 0x5A4D ("MZ" — Mark Zbikowski)    │
               │   +0x3C: e_lfanew -> File offset tới PE Signature!   │
               ├──────────────────────────────────────────────────────┤
               │ DOS Stub ("This program cannot be run in DOS mode.") │
               │ + Rich Header (siêu dữ liệu toolchain MSVC ẩn!)      │
               ├──────────────────────────────────────────────────────┤
e_lfanew       │ IMAGE_NT_HEADERS64:                                  │
               │   +0x00: Signature = 0x00004550 ("PE\0\0")           │
               │   +0x04: IMAGE_FILE_HEADER (20 byte):                │
               │          Machine (0x014C=x86, 0x8664=x64, 0xAA64=ARM64)
               │          NumberOfSections, TimeDateStamp, Characteristics
               │   +0x18: IMAGE_OPTIONAL_HEADER64 (240 byte):         │
               │          Magic (0x010B=PE32, 0x020B=PE32+)           │
               │          AddressOfEntryPoint (RVA của OEP)           │
               │          ImageBase (0x400000 x86 / 0x140000000 x64)  │
               │          SectionAlignment (0x1000) / FileAlignment (0x200)
               │          Subsystem (1=Native, 2=GUI, 3=Console)      │
               │          DllCharacteristics (ASLR, DEP/NX, CFG...)   │
               │          DataDirectory[16] (Export, Import, Rsrc,    │
               │            Exception/.pdata, Security, BaseReloc,    │
               │            Debug, TLS, LoadConfig, IAT, DelayImport...)
               ├──────────────────────────────────────────────────────┤
               │ IMAGE_SECTION_HEADER[NumberOfSections] (40 byte/mục) │
               │   .text | .rdata | .data | .pdata | .rsrc | .reloc   │
               ├──────────────────────────────────────────────────────┤
               │ Nội dung thô các phân đoạn (căn chỉnh FileAlignment) │
               └──────────────────────────────────────────────────────┘
```

*(Chi tiết thú vị cho phân tích nguồn gốc nhị phân: ngay giữa DOS Stub và `PE\0\0` trong các tệp biên dịch bằng MSVC luôn tồn tại **Rich Header** — một khối XOR mã hóa bằng khóa checksum đứng ngay sau chữ ký `"Rich"`, ghi lại chính xác phiên bản trình biên dịch, trình liên kết và số lượng tệp `.obj` C/C++/MASM đã dựng nên tệp PE đó!)*

### Khái niệm `VA`, `RVA`, `File Offset` và Bảng Phân đoạn (Section Table)

Trong PE, hầu hết địa chỉ bên trong các bảng tiêu đề không dùng địa chỉ tuyệt đối mà dùng **RVA (Relative Virtual Address)** — khoảng cách tính từ **`ImageBase`** (địa chỉ nền nơi module được ánh xạ vào RAM):

$$\text{VA} = \text{ImageBase} + \text{RVA}$$

Tuy nhiên, vì căn chỉnh trên đĩa (`FileAlignment`, thường là `0x200` = 512 byte) nhỏ hơn căn chỉnh trong bộ nhớ ảo (`SectionAlignment`, thường là `0x1000` = 4096 byte — 1 trang RAM), nên một `RVA` **không bằng** vị trí byte trên đĩa (`File Offset`). Để chuyển đổi từ một `RVA` sang `File Offset` (khi bạn muốn vá byte trực tiếp bằng hex editor như Hiew hoặc viết script phân tích bằng `pefile`), ta tìm `IMAGE_SECTION_HEADER` thỏa mãn $\text{VirtualAddress} \le \text{RVA} < \text{VirtualAddress} + \text{VirtualSize}$ rồi áp dụng công thức:

$$\text{FileOffset} = \text{PointerToRawData} + (\text{RVA} - \text{VirtualAddress})$$

Các phân đoạn chuẩn của PE và ý nghĩa phân tích:
- **`.text`** (`IMAGE_SCN_CNT_CODE | MEM_EXECUTE | MEM_READ`): Chứa mã máy thực thi.
- **`.rdata`** (`CNT_INITIALIZED_DATA | MEM_READ`): Dữ liệu chỉ đọc — chuỗi hằng, bảng `vftable`, `RTTI`, bảng Import/Export, cấu trúc `LoadConfig`, `.xdata`.
- **`.data`** (`CNT_INITIALIZED_DATA | MEM_READ | MEM_WRITE`): Biến toàn cục và biến `static` có khởi tạo. Lưu ý điểm RE4B nhấn mạnh: nếu **`VirtualSize > SizeOfRawData`**, phần chênh lệch ở cuối phân đoạn không hề tồn tại trên đĩa (để giảm kích thước tệp) và sẽ được Windows Loader tự động điền toàn số `0` trong RAM — đó chính là vùng dữ liệu chưa khởi tạo (tương đương `.bss`), hiển thị bằng dấu `db ?` trong IDA Pro!
- **`.pdata`**: Chứa mảng `RUNTIME_FUNCTION` mô tả ranh giới mọi hàm không lá và thông tin unwind ngoại lệ x64/ARM64.
- **`.reloc`**: Bảng định vị lại địa chỉ nền (Base Relocations).
- **`.rsrc`**: Tài nguyên giao diện (biểu tượng, phiên bản, manifest XML, chuỗi đa ngôn ngữ) tổ chức theo cây 3 tầng `{Type, Name/ID, Language}`.
- **`.tls`**: Dữ liệu mẫu khởi tạo cho biến Thread Local Storage.

### Bảng Nhập (Import Table: `INT` vs `IAT`) và Bảng Xuất (Export Table)

Để một tệp `.exe` gọi được `CreateFileW` trong `KERNEL32.dll`, trình liên kết xây dựng cấu trúc `DataDirectory[1]` (*Import Directory*) gồm một mảng các bản ghi **`IMAGE_IMPORT_DESCRIPTOR`** kết thúc bằng một bản ghi toàn số 0 (mỗi bản ghi ứng với 1 DLL cần nạp):

```c
typedef struct _IMAGE_IMPORT_DESCRIPTOR {
    uint32_t OriginalFirstThunk; // RVA -> Import Name Table (INT): mảng tên/ordinal (không bị loader sửa)
    uint32_t TimeDateStamp;      // 0 (hoặc timestamp nếu dùng Bound Import)
    uint32_t ForwarderChain;
    uint32_t Name;               // RVA -> chuỗi ASCII tên DLL, ví dụ "KERNEL32.dll"
    uint32_t FirstThunk;         // RVA -> Import Address Table (IAT): trên đĩa giống hệt INT,
                                 //        nhưng khi nạp vào RAM sẽ bị Windows Loader GHI ĐÈ thành địa chỉ VA thật!
} IMAGE_IMPORT_DESCRIPTOR;
```

Cơ chế **hai bảng song song (`INT` và `IAT`)** cực kỳ thông minh: trên đĩa, cả `OriginalFirstThunk` (INT) lẫn `FirstThunk` (IAT) đều là mảng các mục `IMAGE_THUNK_DATA64` (8 byte trên PE32+) trỏ tới cấu trúc `{ uint16_t Hint; char Name[]; }` (hoặc nếu bit cao nhất `bit 63` bằng `1`, 16 bit thấp chính là số **Ordinal** của hàm — phổ biến ở các thư viện MFC hoặc `ws2_32.dll` để bỏ qua bước so sánh chuỗi). Khi Windows Loader ánh xạ tệp PE vào RAM, nó duyệt từng DLL trong bảng Import, nạp DLL đó vào bộ nhớ, tra tìm địa chỉ thực tế của từng hàm trong bảng Export của DLL, rồi **ghi đè địa chỉ thực 64-bit vào bảng `IAT` (`FirstThunk`)** — trong khi vẫn giữ nguyên bản gốc `INT` (`OriginalFirstThunk`) để tham chiếu hoặc kiểm tra.

Trong mã máy, có hai kiểu gọi hàm nhập (như RE4B đã phân tích):
1. **Gọi gián tiếp trực tiếp vào IAT** (mặc định với `/O2` và `__declspec(dllimport)`):
   ```nasm
   call    qword ptr [rip + __imp_CreateFileW]   ; Opcode FF 15 disp32 — nhanh, gọn, 0 relocation trên x64!
   ```
2. **Gọi qua hàm cầu nối Import Thunk** (khi thiếu `dllimport` hoặc biên dịch Debug):
   ```nasm
   call    CreateFileW_thunk
   ...
   CreateFileW_thunk:
       jmp qword ptr [rip + __imp_CreateFileW]   ; Opcode FF 25 disp32
   ```

Ở phía ngược lại, mỗi DLL cung cấp **`IMAGE_EXPORT_DIRECTORY`** (`DataDirectory[0]`) gồm **ba mảng song song** mà kỹ sư viết trình phân tích PE hoặc parser thủ công hay nhầm lẫn:
- `AddressOfFunctions[NumberOfFunctions]`: Mảng RVA của toàn bộ hàm xuất, đánh chỉ số theo `Ordinal - Base`.
- `AddressOfNames[NumberOfNames]`: Mảng RVA trỏ tới chuỗi tên hàm đã **sắp xếp theo thứ tự bảng chữ cái** (để `GetProcAddress` tìm kiếm nhị phân $O(\log n)$!).
- `AddressOfNameOrdinals[NumberOfNames]`: Mảng `uint16_t` ánh xạ chỉ số $i$ từ `AddressOfNames[i]` sang chỉ số thực $k = \text{AddressOfNameOrdinals}[i]$ để tra `AddressOfFunctions[k]`!
- **Forwarded Export (Xuất chuyển tiếp)**: Nếu RVA đọc từ `AddressOfFunctions[k]` lại **nằm lọt vào bên trong chính vùng địa chỉ của Export Directory**, đó không phải mã máy mà là một chuỗi chuyển tiếp dạng `"NTDLL.RtlAllocateHeap"` — báo cho loader tiếp tục tra cứu hàm đó bên trong DLL khác!

### Định vị lại Địa chỉ (Base Relocations — `.reloc`) & Bẫy ASLR

Vì Windows không sử dụng mô hình PIC hoàn toàn cho DLL như Linux, mọi địa chỉ tuyệt đối 32-bit/64-bit nhúng trong mã (ví dụ địa chỉ trong bảng hàm ảo `vftable`, con trỏ biến toàn cục khởi tạo sẵn, bảng nhảy `switch` tuyệt đối) đều giả định module được nạp tại `ImageBase` ưu tiên. Khi **ASLR (`IMAGE_DLLCHARACTERISTICS_DYNAMIC_BASE`)** nạp module tại một địa chỉ nền ngẫu nhiên khác `NewBase`, trình nạp tính hiệu số $\Delta = \text{NewBase} - \text{PreferredBase}$ và duyệt toàn bộ các khối **`IMAGE_BASE_RELOCATION`** trong `.reloc`. Mỗi khối đại diện cho một trang 4KB (`PageRVA`), theo sau là danh sách các mục 16-bit gồm 4 bit loại (`Type`: `3` = `IMAGE_REL_BASED_HIGHLOW` cho x86 32-bit, `10` = `IMAGE_REL_BASED_DIR64` cho x64 64-bit, `0` = padding) và 12 bit độ lệch trong trang (`Offset`). Loader cộng $\Delta$ trực tiếp vào từng ô nhớ tại `NewBase + PageRVA + Offset`. Như RE4B chỉ ra, hệ quả kiến trúc là mỗi khi một DLL bị relocate sang địa chỉ khác ở hai tiến trình khác nhau, các trang bộ nhớ chứa điểm fixup bị kích hoạt Copy-on-Write nên không thể chia sẻ trang RAM vật lý giữa các tiến trình nữa.

### TLS (Thread Local Storage) & `TLS Callbacks` trên Windows

Khi lập trình viên khai báo `__declspec(thread) int rand_state = 1234;` hoặc `thread_local int x;`, trình biên dịch gom các biến này vào phân đoạn `.tls` và tạo cấu trúc **`IMAGE_TLS_DIRECTORY64`** (`DataDirectory[9]`):

```c
typedef struct _IMAGE_TLS_DIRECTORY64 {
    uint64_t StartAddressOfRawData; // Địa chỉ đầu khuôn mẫu khởi tạo trong .tls
    uint64_t EndAddressOfRawData;   // Địa chỉ cuối khuôn mẫu khởi tạo
    uint64_t AddressOfIndex;        // Con trỏ tới biến _tls_index (DWORD do OS gán lúc nạp)
    uint64_t AddressOfCallBacks;    // Con trỏ tới MẢNG con trỏ hàm PIMAGE_TLS_CALLBACK kết thúc bằng NULL!
    uint32_t SizeOfZeroFill;        // Số byte thêm vào cuối cần điền 0
    uint32_t Characteristics;
} IMAGE_TLS_DIRECTORY64;
```

Ở thời gian chạy, mỗi luồng Windows sở hữu một khối **TEB (Thread Environment Block)** trỏ bởi thanh ghi phân đoạn **`FS`** (x86 32-bit) hoặc **`GS`** (x64 64-bit). Mã máy truy cập biến TLS trong ví dụ PRNG đa luồng của RE4B diễn ra theo đúng 3 bước:

```nasm
; --- MSVC x64: Đọc biến thread_local `rand_state` (tại offset 0x04 trong khối TLS) ---
    mov     ecx, dword ptr [rip + _tls_index]   ; Nạp chỉ số module TLS
    mov     rax, qword ptr gs:[58h]             ; Đọc TEB->ThreadLocalStoragePointer (Win32 là fs:[2Ch]!)
    mov     rdx, qword ptr [rax + rcx*8]        ; Lấy địa chỉ mảng dữ liệu TLS riêng của luồng hiện tại
    mov     eax, dword ptr [rdx + 4]            ; Truy cập `rand_state` của riêng luồng này!
```

Đặc biệt chú ý trường **`AddressOfCallBacks`**: mỗi hàm trong mảng này có chữ ký `void NTAPI TlsCallback(PVOID DllHandle, DWORD Reason, PVOID Reserved)` và được **`ntdll!LdrpCallTlsInitializers` gọi thực thi TRƯỚC CẢ `AddressOfEntryPoint` (OEP)**! Trong phát triển phần mềm hợp lệ, TLS Callback dùng để khởi tạo động các biến `thread_local` phức tạp hoặc thiết lập ngữ cảnh cho từng luồng mới sinh ra; tuy nhiên trong lĩnh vực bảo vệ bản quyền và phân tích mã độc, TLS Callback là vị trí ưa thích để đặt mã kiểm tra gỡ lỗi (anti-debug) hoặc giải nén giai đoạn đầu vì nhiều người phân tích đặt breakpoint ở OEP (`main` / `WinMain`) mà quên kiểm tra danh sách TLS Callbacks trong `DataDirectory[9]` (trên x64dbg cần bật tùy chọn *Break on TLS Callbacks*).

---

## 7.2. Giải phẫu Định dạng Linux ELF64 (Executable and Linkable Format)

Trên Linux, FreeBSD, Android và hầu hết hệ thống nhúng Unix hiện đại, định dạng chuẩn là **ELF (Executable and Linkable Format)**. Khác biệt triết lý sâu sắc nhất giữa ELF và PE là ELF tách bạch dứt khoát hai cấu trúc mô tả song song trong cùng một tệp:

```text
               ┌──────────────────────────────────────────────────┐
               │ ELF64 Header (Ehdr, 64 byte tại offset 0x00)     │
               │   e_ident: 7F 'E' 'L' 'F', Class=2 (64-bit), LE  │
               │   e_type:  ET_EXEC (2) hoặc ET_DYN (3 - PIE/.so) │
               │   e_entry: Địa chỉ ảo điểm vào (_start)          │
               │   e_phoff: Offset tới Program Header Table       │
               │   e_shoff: Offset tới Section Header Table       │
               └──────────────┬────────────────────┬──────────────┘
                              │                    │
       GÓC NHÌN THỰC THI (Execution View)    GÓC NHÌN LIÊN KẾT (Linking View)
       [Bắt buộc cho Kernel & ld.so]         [Tùy chọn lúc chạy — có thể strip!]
       ┌──────────────────────────┐          ┌──────────────────────────┐
       │ Program Headers (Phdr)   │          │ Section Headers (Shdr)   │
       │  PT_PHDR                 │          │  .interp, .dynsym, .dynstr│
       │  PT_INTERP (/lib64/ld..) │          │  .rela.dyn, .rela.plt    │
       │  PT_LOAD (R)   [Headers] │  ánh xạ  │  .init, .plt, .text      │
       │  PT_LOAD (R+X) [Code]    │ ◄──────► │  .rodata, .eh_frame      │
       │  PT_LOAD (R+W) [Data]    │          │  .init_array, .dynamic   │
       │  PT_DYNAMIC              │          │  .got, .got.plt, .data   │
       │  PT_GNU_EH_FRAME         │          │  .bss, .symtab, .strtab  │
       │  PT_GNU_STACK (RW, no X) │          └──────────────────────────┘
       │  PT_GNU_RELRO            │
       │  PT_TLS                  │
       └──────────────────────────┘
```

Một hiểu biết sống còn khi phân tích ELF bị làm rối/nén (như malware Linux hoặc binary CTF): **Nhân Linux (`fs/binfmt_elf.c`) và bộ nạp động `ld-linux.so` KHÔNG BAO GIỜ ĐỌC Section Header Table (`e_shoff`) khi chạy chương trình!** Toàn bộ quá trình ánh xạ bộ nhớ chỉ dựa vào **`PT_LOAD`** trong Program Header Table, và toàn bộ quá trình liên kết động chỉ dựa vào phân đoạn **`PT_DYNAMIC`** (chứa các thẻ `DT_NEEDED`, `DT_STRTAB`, `DT_SYMTAB`, `DT_PLTGOT`, `DT_JMPREL`, `DT_INIT_ARRAY`). Nếu một tệp ELF bị ghi đè `e_shoff = 0` và `e_shnum = 0` (sectionless ELF), nó vẫn chạy hoàn toàn bình thường dù các công cụ đơn giản báo lỗi — lúc đó kỹ sư dịch ngược phải dùng `readelf -l` và `readelf -d` để phân tích theo Program Headers và bảng `DYNAMIC`!

### Liên kết Động & Cơ chế Ràng buộc Lười (Lazy Binding) qua `.plt` và `.got.plt`

Khi một chương trình Linux gọi hàm từ thư viện chia sẻ (như `printf` trong `libc.so.6`), vì vị trí thực tế của `libc.so.6` chỉ được biết khi `ld-linux.so` nạp nó vào không gian địa chỉ ảo (với ASLR), trình liên kết dùng cặp đôi **`.plt` (Procedure Linkage Table — nằm trong vùng mã chỉ đọc thực thi `R+X`)** và **`.got.plt` (Global Offset Table for PLT — nằm trong vùng dữ liệu `R+W`)** để thực hiện **Ràng buộc Lười (Lazy Binding)**: chỉ phân giải địa chỉ một hàm đúng vào **lần đầu tiên** hàm đó thực sự được gọi, thay vì lãng phí thời gian khởi động phân giải hàng nghìn hàm có thể không bao giờ dùng tới!

Hãy truy vết chính xác từng lệnh CPU của lần gọi `call printf@PLT` đầu tiên và lần gọi thứ hai trên x86-64:

```nasm
; === Trong .text ===
    call    printf@PLT                  ; Nhảy vào stub của printf trong .plt

; === Trong .plt (R+X) ===
PLT[0]:                                 ; Stub giải quyết dùng chung cho toàn binary
    push    qword ptr [rip + _GLOBAL_OFFSET_TABLE_ + 8]   ; Đẩy link_map* (GOT[1]) lên stack
    jmp     qword ptr [rip + _GLOBAL_OFFSET_TABLE_ + 16]  ; Nhảy vào _dl_runtime_resolve (GOT[2])!

printf@PLT:                             ; Stub riêng cho hàm printf (16 byte)
    endbr64                             ; (Trên hệ thống bật Intel CET)
    jmp     qword ptr [rip + printf@got.plt]  ; [BƯỚC 1] Đọc địa chỉ từ .got.plt và nhảy tới đó!
.L_resolve_printf:
    push    0                           ; [BƯỚC 2 - Chỉ chạy ở lần gọi 1!] Đẩy chỉ số reloc của printf
    jmp     PLT[0]                      ; [BƯỚC 3] Nhảy lên PLT[0] -> gọi _dl_runtime_resolve!
```

:::concept Chu trình 2 Nhịp của Lazy Binding (`.plt` $\leftrightarrow$ `.got.plt`) & So sánh với Windows IAT
Hãy theo dõi trạng thái của ô nhớ `printf@got.plt` trước và sau lần gọi đầu tiên:
- **Lần gọi thứ nhất (Chưa phân giải)**: Lúc chương trình mới khởi chạy, `printf@got.plt` được khởi tạo sẵn trỏ về **chính địa chỉ `.L_resolve_printf`** (dòng lệnh `push 0` nằm ngay bên dưới lệnh `jmp` trong `printf@PLT`!). Do đó:
  1. `jmp [printf@got.plt]` thực ra chỉ rớt xuống ngay dòng kế tiếp (`push 0; jmp PLT[0]`).
  2. `PLT[0]` đẩy tiếp con trỏ `link_map*` (từ `GOT[1]`) và nhảy vào hàm **`_dl_runtime_resolve_xsavec`** của `ld-linux.so` (tại `GOT[2]`).
  3. `_dl_runtime_resolve` dùng chỉ số `0` tra cứu bản ghi `R_X86_64_JUMP_SLOT` thứ 0 trong `.rela.plt`, lấy tên `"printf"` từ `.dynsym`/`.dynstr`, tìm địa chỉ thực của `printf` trong `libc.so.6`, **G HI ĐÈ địa chỉ thực đó vào `printf@got.plt`**, khôi phục các thanh ghi tham số (`RDI..R9`, `XMM0..7`) và nhảy thẳng vào `printf`!
- **Từ lần gọi thứ hai trở đi (Đã phân giải)**: Lệnh `jmp qword ptr [rip + printf@got.plt]` đọc ngay địa chỉ thực của `printf` trong `libc.so.6` và nhảy thẳng vào đó — không bao giờ quay lại `PLT[0]` nữa!
- **Khác biệt cốt lõi với Windows IAT**: Windows mặc định thực hiện **Eager Binding** (phân giải toàn bộ IAT ngay lúc nạp tiến trình, trừ khi lập trình viên chủ động cấu hình Delay-Load DLL); ngược lại ELF truyền thống dùng Lazy Binding nhưng đánh đổi bằng việc phải giữ `.got.plt` ở quyền **ghi được (`R+W`)** trong suốt thời gian chạy — tạo ra bề mặt tấn công kinh điển mang tên *GOT Overwrite*. Để bịt lỗ hổng này, hầu hết bản phân phối Linux hiện đại biên dịch với **Full RELRO (`-Wl,-z,relro,-z,now`)**: đặt cờ `DF_BIND_NOW`, buộc `ld.so` phân giải toàn bộ `.got` và `.got.plt` ngay lúc khởi động (giống Windows IAT) rồi dùng `mprotect` khóa cứng vùng `PT_GNU_RELRO` thành **chỉ đọc (`R--`)**!
:::

### PIC / PIE, `LD_PRELOAD`, Symbol Versioning & ELF TLS

1. **Từ PIC x86 32-bit đến RIP-Relative x86-64 và ARM64 `ADRP`**:
   - Như RE4B minh họa khi dịch ngược `libc-2.17.so` trên **x86 32-bit**, vì tập lệnh x86 cũ không thể đọc trực tiếp `EIP`, trình biên dịch GCC (`-fPIC`) buộc phải chèn hàm phụ **`__x86_get_pc_thunk_bx`** (`mov ebx, [esp]; ret`) ở đầu mọi hàm để lấy `EIP` vào `EBX`, sau đó `add ebx, offset_to_got` rồi truy cập mọi biến toàn cục và chuỗi hằng tương đối theo `EBX` (chiếm mất 1 trong 7 thanh ghi đa dụng quý giá!).
   - Trên **x86-64**, phần cứng bổ sung chế độ đánh địa chỉ **RIP-relative (`[rip + disp32]`)**, giúp mã PIC/PIE truy cập trực tiếp bảng `.got` và chuỗi `.rodata` trong 1 lệnh duy nhất mà không tốn thanh ghi nền. Tệp thực thi PIE (*Position-Independent Executable*, mặc định trên Ubuntu/Debian/Fedora/Android hiện đại) thực chất có trường `e_type == ET_DYN` giống hệt thư viện `.so` để nhân Linux có thể nạp toàn bộ tệp chính ở địa chỉ ngẫu nhiên ASLR!
   - Trên **ARM64**, mã PIC sử dụng cặp lệnh **`ADRP X0, page_of_sym`** (tính địa chỉ đầu trang 4KB tương đối theo `PC`) nối tiếp **`ADD X0, X0, #:lo12:sym`** hoặc **`LDR X0, [X0, #:got_lo12:sym]`**.

2. **`LD_PRELOAD` & Quy tắc Chen ngang Ký hiệu (Symbol Interposition)**:
   - Một tính năng cực mạnh của trình liên kết động ELF (được RE4B dành riêng một mục) là biến môi trường **`LD_PRELOAD=/path/to/hook.so`**. Khi nạp tiến trình (không phải SUID), `ld.so` chèn thư viện trong `LD_PRELOAD` lên đầu danh sách tìm kiếm ký hiệu toàn cục. Do đó, mọi lời gọi `malloc`, `strcmp`, `time` hay `SSL_write` đi qua PLT sẽ tự động định tuyến vào phiên bản thay thế của bạn, và bên trong đó bạn có thể gọi hàm gốc bằng `dlsym(RTLD_NEXT, "time")`. Đây là công cụ móc nối (hooking) và theo vết hộp đen nhanh gọn bậc nhất trên Linux khi phân tích động.

3. **Symbol Versioning (Đánh phiên bản Ký hiệu)**:
   - Khi chạy `objdump -T` hoặc xem Imports của tệp ELF trong IDA, bạn thường thấy ký hiệu dạng `memcpy@GLIBC_2.14` hay `__libc_start_main@GLIBC_2.34`. Ba phân đoạn `.gnu.version` (`SHT_GNU_versym`), `.gnu.version_r` (phiên bản yêu cầu) và `.gnu.version_d` (phiên bản định nghĩa trong `.so`) cho phép `libc.so.6` cung cấp đồng thời nhiều bản cài đặt khác nhau của cùng một tên hàm (ký hiệu có hai dấu `@@` là phiên bản mặc định cho bản biên dịch mới, một dấu `@` giữ lại cho các tệp nhị phân cũ từ thập niên 2000).

4. **4 Mô hình Truy cập TLS trên ELF64**:
   - Trên Linux x86-64, thanh ghi phân đoạn **`FS`** (khởi tạo qua syscall `arch_prctl(ARCH_SET_FS, ...)`) trỏ tới **TCB (Thread Control Block)**; biến `thread_local` của tệp thực thi chính nằm ở **offset âm** trước `FS:0` (bố cục *Variant II*).
   - Tùy vào việc biến nằm trong tệp thực thi chính hay thư viện `.so` nạp động qua `dlopen`, trình biên dịch chọn 1 trong 4 mô hình từ nhanh nhất đến tổng quát nhất:
     - **Local Exec (LE)** (trong binary chính): `mov eax, dword ptr fs:[-4]` — chỉ 1 lệnh duy nhất!
     - **Initial Exec (IE)** (thư viện nạp lúc khởi động): đọc offset từ GOT (`mov rax, [rip + var@gottpoff]`), rồi `mov eax, fs:[rax]`.
     - **Local Dynamic (LD)** & **General Dynamic (GD)** (thư viện `.so` nạp bằng `dlopen`): truyền địa chỉ `tls_index` trong GOT vào **`__tls_get_addr`** (hoặc cơ chế tối ưu hiện đại **TLSDESC** gọi trực tiếp hàm giải mã qua bảng GOT).

---

## 7.3. Bảng Đối chiếu Nhanh PE32+ (Windows x64) vs ELF64 (Linux x64)

| Khía cạnh Kỹ thuật | Windows PE32+ (x86-64) | Linux ELF64 (x86-64) |
| :--- | :--- | :--- |
| **Chữ ký đầu tệp (Magic)** | `4D 5A` (`MZ`) $\rightarrow$ `e_lfanew` $\rightarrow$ `50 45 00 00` (`PE\0\0`) | `7F 45 4C 46` (`\x7fELF`) |
| **Cấu trúc OS Loader đọc** | `IMAGE_NT_HEADERS` + `IMAGE_SECTION_HEADER` | Chỉ `Program Headers` (`PT_LOAD`, `PT_DYNAMIC`) |
| **Liên kết Động (Imports)** | `IMAGE_IMPORT_DESCRIPTOR` (`INT` + `IAT`); mặc định Eager Binding | `.dynamic` + `.dynsym` + `.plt`/`.got.plt`; Lazy Binding hoặc Full RELRO (`BIND_NOW`) |
| **Mã độc lập vị trí** | RIP-relative + **Base Relocations (`.reloc`)** sửa điểm fixup khi ASLR | **PIC/PIE** (`ET_DYN`), RIP-relative + `.rela.dyn` (`R_X86_64_RELATIVE`) |
| **Khởi tạo trước `main()`** | Mảng con trỏ trong `.CRT$XCA`..`.CRT$XCZ` + **TLS Callbacks** | Mảng con trỏ trong `.init_array` (cũ: `.ctors`) và `.preinit_array` |
| **Bảng Unwind / Ngoại lệ** | `.pdata` (`RUNTIME_FUNCTION`) + `.xdata` (`UNWIND_INFO`) | `.eh_frame` (DWARF CFI) + `.gcc_except_table` (LSDA) |
| **Thanh ghi TLS / TEB** | **`GS`** (`gs:[0x58]` = TLS Array, `gs:[0x60]` = PEB, `gs:[0x30]` = TEB) | **`FS`** (`fs:[0x0]` = TCB self-ptr, `fs:[0x28]` = Stack Canary!) |
| **Ký hiệu gỡ lỗi tách rời** | Tệp **PDB** riêng (liên kết qua GUID/Age trong `IMAGE_DEBUG_DIRECTORY`) | **DWARF** (`.debug_*` nhúng sẵn hoặc tách qua `.gnu_debuglink` / Build-ID) |

:::concept Ghi nhớ Bộ Offset Vàng của `FS` (Linux x64) và `GS` (Windows x64) Khi Dịch ngược
Khi đọc disassembly 64-bit, chỉ cần nhìn thấy tiền tố phân đoạn `fs:` hay `gs:` kèm một vài offset kinh điển là bạn định danh được ngay lập tức ngữ cảnh hệ điều hành và cơ chế bảo mật đang vận hành:
- **Linux x86-64 (`fs:`)**:
  - `mov rax, qword ptr fs:[28h]` ở đầu hàm và `xor rax, qword ptr fs:[28h]; jne __stack_chk_fail` ở cuối hàm $\rightarrow$ **Stack Canary** (bảo vệ chống tràn bộ đệm ngăn xếp, không phải biến người dùng!).
  - `mov eax, dword ptr fs:[-offset]` $\rightarrow$ Truy cập biến **`thread_local`** (hoặc `errno` tại một offset âm cố định trong mô hình Initial Exec).
- **Windows x86-64 (`gs:`)**:
  - `gs:[0x30]`: Con trỏ tới chính **TEB** (*Thread Environment Block*).
  - `gs:[0x40]` / `gs:[0x48]`: Process ID (`PID`) và Thread ID (`TID`) hiện tại (nhiều chương trình đọc thẳng `gs:[0x48]` thay vì gọi `GetCurrentThreadId()`).
  - `gs:[0x58]`: Con trỏ tới mảng **TLS** (`ThreadLocalStoragePointer`).
  - `gs:[0x60]`: Con trỏ tới **PEB** (*Process Environment Block*) — chứa `BeingDebugged` (`PEB+0x02`), `Ldr` (`PEB+0x18` — danh sách mọi DLL đã nạp trong tiến trình), `ProcessParameters` (`PEB+0x20`), và `NtGlobalFlag` (`PEB+0xBC`).
:::

---

## 7.4. Cơ chế System Call (Lời gọi Hệ thống): Linux vs Windows

Để cô lập tiến trình ứng dụng (**User Space — Ring 3**) khỏi nhân hệ điều hành và phần cứng (**Kernel Space — Ring 0**), mọi tác vụ nhạy cảm như mở tệp, cấp phát trang bộ nhớ ảo (`mmap`/`VirtualAlloc`), tạo tiến trình, hay giao tiếp mạng đều phải đi qua một cánh cổng phần cứng duy nhất: **Lời gọi hệ thống (System Call)**.

### Tiến hóa Lệnh Chuyển Chế độ Ring 3 $\rightarrow$ Ring 0

- **Thế hệ x86 32-bit cổ điển**: Dùng ngắt phần mềm **`INT 0x80`** (Linux) và **`INT 0x2E`** (Windows NT) tra bảng mô tả ngắt IDT — tương đối chậm vì tốn nhiều chu kỳ kiểm tra đặc quyền và chuyển đổi ngăn xếp. Sau đó Intel/AMD bổ sung cặp lệnh nhanh **`SYSENTER`/`SYSEXIT`** (đọc thẳng địa chỉ điểm vào nhân từ các thanh ghi đặc biệt MSR — Model Specific Registers).
- **Thế hệ x86-64 hiện đại**: Cả Linux và Windows đều chuẩn hóa trên lệnh **`SYSCALL`** (vào nhân, lưu `RIP` vào `RCX` và `RFLAGS` vào `R11`, nhảy vào địa chỉ trong `IA32_LSTAR` MSR) và **`SYSRET`** (quay về User Space).
- **Kiến trúc ARM64 (AArch64)**: Dùng lệnh **`SVC #0`** (*Supervisor Call*) chuyển từ mức đặc quyền `EL0` sang `EL1`.

### Linux x86-64 & ARM64 Syscall ABI + Cơ chế vDSO

Trên Linux, giao diện số hiệu lời gọi hệ thống là một **hợp đồng ABI bất biến** do nhân Linux cam kết không bao giờ phá vỡ tương thích ngược (ví dụ trên x86-64: `0 = sys_read`, `1 = sys_write`, `2 = sys_open`, `9 = sys_mmap`, `59 = sys_execve`, `60 = sys_exit`, `257 = sys_openat`).

```nasm
; --- Linux x86-64 Syscall ABI: write(1, msg, 13) ---
; Quy ước thanh ghi: RAX = số syscall
; Tham số 1..6: RDI, RSI, RDX, R10 (KHÔNG PHẢI RCX!), R8, R9
; Kết quả: RAX (nếu nằm trong [-4095 .. -1] thì là mã lỗi -errno!)
    mov     eax, 1                  ; SYS_write = 1
    mov     edi, 1                  ; fd = 1 (stdout)
    lea     rsi, [rip + msg]        ; buf = &msg
    mov     edx, 13                 ; count = 13
    syscall                         ; CPU tự lưu RIP -> RCX, RFLAGS -> R11 rồi nhảy vào entry_SYSCALL_64!
```

*(Trên **Linux ARM64**, số hiệu syscall đặt trong **`X8`**, 6 tham số đặt trong **`X0..X5`**, gọi **`SVC #0`**, kết quả trả về trong **`X0`** — lưu ý bộ số hiệu syscall của ARM64 dùng bảng `asm-generic` hoàn toàn khác x86-64, ví dụ `write` là `64` và `exit` là `93`!)*

Một tối ưu kiến trúc rất hay gặp khi phân tích Linux là **vDSO (Virtual Dynamic Shared Object)**: nhân Linux tự động ánh xạ một thư viện chia sẻ ảo tí hon (`linux-vdso.so.1`) vào bộ nhớ của mọi tiến trình. Các lời gọi tần suất cực cao như `clock_gettime()`, `gettimeofday()`, `getcpu()` đọc trực tiếp bộ đếm thời gian chia sẻ do kernel cập nhật ngay tại Ring 3 mà **không cần thực thi lệnh `SYSCALL`**, loại bỏ hoàn toàn chi phí chuyển ngữ cảnh (và chi phí vá KPTI/Meltdown).

### Windows x86-64 Syscall ABI: Vai trò Bắt buộc của `ntdll.dll` & SSDT

Khác hoàn toàn với Linux, Microsoft **không cam kết ổn định số hiệu syscall (SSN — System Service Number)** giữa các phiên bản hay thậm chí giữa các bản cập nhật lớn của Windows 10 và Windows 11! Số hiệu của `NtAllocateVirtualMemory`, `NtProtectVirtualMemory` hay `NtCreateThreadEx` thay đổi tùy từng build của `ntoskrnl.exe` (chỉ số tra vào bảng **SSDT — System Service Descriptor Table** trong nhân). Vì vậy, mọi chương trình Windows hợp lệ đều gọi Win32 API (`kernel32.dll` / `kernelbase.dll`), lớp này chuyển tiếp xuống các hàm `Nt*`/`Zw*` trong **`ntdll.dll`** — tệp DLL hệ thống luôn khớp chính xác tuyệt đối với phiên bản nhân đang chạy.

Một stub hàm chuẩn trong `ntdll.dll` (Windows 10/11 x64) có cấu trúc đồng nhất chỉ dài 24 byte:

```nasm
; --- ntdll.dll (Windows 11 x64): NtAllocateVirtualMemory ---
; Chuyển tham số 1 từ RCX sang R10 vì lệnh SYSCALL sẽ ghi đè RCX!
NtAllocateVirtualMemory proc near
    mov     r10, rcx                            ; Bảo toàn tham số 1 trước khi SYSCALL ghi đè RCX
    mov     eax, 18h                            ; SSN của NtAllocateVirtualMemory (có thể đổi theo build!)
    test    byte ptr [7FFE0308h], 1             ; Kiểm tra cờ SystemCall trong KUSER_SHARED_DATA
    jnz     short .use_int2e                    ; Dự phòng nếu hệ thống yêu cầu INT 0x2E
    syscall                                     ; Chuyển sang Ring 0 (nt!KiSystemCall64)
    ret                                         ; Trả về NTSTATUS trong EAX (0 = STATUS_SUCCESS)
.use_int2e:
    int     2Eh
    ret
NtAllocateVirtualMemory endp
```

*Góc nhìn phân tích và phòng thủ*: Địa chỉ cố định **`0x7FFE0000`** trong đoạn mã trên là vùng nhớ chỉ đọc **`KUSER_SHARED_DATA`** được nhân Windows ánh xạ vào mọi tiến trình (chứa thời gian hệ thống, phiên bản OS, cờ tính năng phần cứng — tương tự triết lý vDSO của Linux). Về mặt giám sát an ninh hệ thống, vì mọi lời gọi hợp lệ đều đi qua stub của `ntdll.dll`, khi một công cụ phân tích tĩnh hoặc nền tảng giám sát (EDR / ETW-Ti) phát hiện mã máy ở bên ngoài `ntdll.dll` chứa trực tiếp lệnh `syscall` (kỹ thuật *direct syscall*) hoặc nhảy thẳng vào chỉ thị `syscall` bên trong `ntdll` với ngăn xếp gọi bất thường (*indirect syscall* để né hook ở user-mode), đó là tín hiệu bất thường quan trọng cần kiểm tra sâu thông qua stack unwinding từ nhân (Kernel Call Stack Telemetry).

---

:::modern2026 Siêu dữ liệu Bảo mật Nhị phân 2026: CFG/XFG, Intel CET/ARM64 PAC, Full RELRO & Mach-O Chained Fixups | status=evolved
So với cấu trúc PE/ELF kinh điển trong RE4B, các tệp nhị phân sản xuất năm **2026** mang theo cả một tầng **siêu dữ liệu bảo mật phần cứng–trình biên dịch** mới ngay trong phần tiêu đề và các phân đoạn phụ — nắm rõ chúng giúp kỹ sư dịch ngược đọc hiểu nhanh các đoạn kiểm tra "lạ" xuất hiện khắp nơi trong disassembly:

1. **Windows CFG (Control Flow Guard) & XFG (Extended Flow Guard)**:
   - Trong `IMAGE_LOAD_CONFIG_DIRECTORY64` (`DataDirectory[10]`), tệp PE hiện đại chứa bảng **`GuardCFFunctionTable`** (danh sách RVA mọi hàm hợp lệ được phép gọi gián tiếp) và con trỏ **`__guard_dispatch_icall_fptr`**. Thay vì thấy `call rax` trực tiếp, bạn sẽ liên tục gặp `call qword ptr [rip + __guard_dispatch_icall_fptr]` — một hàm kiểm tra bit bản đồ địa chỉ mục tiêu trước khi nhảy. Với **XFG**, ngay phía trước điểm đầu mỗi hàm còn xuất hiện một mã băm 64-bit mô tả chữ ký kiểu hàm (Type-based Hash) được kiểm tra trước lời gọi gián tiếp!

2. **Siêu dữ liệu Bảo mật Phần cứng: Intel CET (`.note.gnu.property` / `ENDBR64`) & ARM64 PAC/BTI**:
   - Trên Linux ELF64 năm 2026, gần như mọi hàm đều mở đầu bằng lệnh 4 byte **`ENDBR64`** (`F3 0F 1E FA`) và tệp ELF gắn cờ **`GNU_PROPERTY_X86_FEATURE_1_IBT | SHSTK`** trong phân đoạn `.note.gnu.property`, đồng thời có phân đoạn **`.plt.sec`** tách riêng các nhánh nhảy gián tiếp cho Intel CET Shadow Stack & Indirect Branch Tracking.
   - Trên ARM64 (Apple Silicon, Android hiện đại, Windows ARM64), bạn sẽ gặp dày đặc cặp lệnh xác thực con trỏ **PAC (Pointer Authentication Codes)**: **`PACIASP`** ở đầu hàm (ký mật mã vào địa chỉ trả về `LR` bằng `SP` làm salt) và **`AUTIASP`** / **`RETAA`** ở cuối hàm, cùng chỉ thị đánh dấu đích nhảy **`BTI c`/`BTI j`** (Branch Target Identification). Khi dịch ngược hoặc giả lập (emulate), nhớ bóc phần chữ ký PAC nằm ở các bit cao của con trỏ 64-bit!

3. **Full RELRO Mặc định & `DT_RELR` (Relative Relocation Packing)**:
   - Hầu hết bản phân phối Linux và Android NDK 2026 bật mặc định **PIE + Full RELRO (`-z relro -z now`)** kết hợp nén bảng relocation tương đối **`DT_RELR`** (giảm 90–95% dung lượng bảng `.rela.dyn` cho nhị phân C++ nhiều vtable bằng cách mã hóa bitmap chạy liên tiếp).

4. **Hệ sinh thái Apple Mach-O 2026: Universal Binaries & Chained Fixups**:
   - Trên macOS/iOS (Apple Silicon `arm64` / `arm64e`), tệp nhị phân **Mach-O** (thường đóng gói dạng *Fat / Universal Binary* với magic `0xCAFEBABE`) đã thay thế hoàn toàn cơ chế bảng rebase/bind bytecode cũ bằng **`LC_DYLD_CHAINED_FIXUPS`** (`__LINKEDIT`): siêu dữ liệu rebase và bind (bao gồm cả thông tin ký con trỏ `arm64e` PAC) được **xâu chuỗi trực tiếp ngay bên trong các ô con trỏ dữ liệu** trong phân đoạn `__DATA` / `__DATA_CONST`! Nhờ hiểu cấu trúc *Chained Fixups*, bạn sẽ không còn ngạc nhiên khi thấy các giá trị con trỏ 64-bit trên đĩa của tệp Mach-O trông như những con số bit-packed kỳ lạ trước khi `dyld` giải mã và nạp vào RAM.
:::
