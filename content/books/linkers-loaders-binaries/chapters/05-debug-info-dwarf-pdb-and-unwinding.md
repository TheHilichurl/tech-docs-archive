# Chương 5: Siêu dữ liệu Gỡ lỗi (`DWARF` / `PDB`) & Tháo dỡ Ngăn xếp (`.eh_frame` / `.pdata`)

Một chương trình biên dịch với cờ tối ưu hóa `-O2` hoặc `-O3` đã vứt bỏ tên biến, gộp nhiều câu lệnh C vào chung một thanh ghi CPU, thậm chí loại bỏ luôn thanh ghi con trỏ khung ngăn xếp (**`-fomit-frame-pointer`** — giải phóng thanh ghi `%rbp` trên x86-64 thành thanh ghi đa dụng!). Khi một sự cố xảy ra ngoài production hay một ngoại lệ C++ `throw MyError()` được ném ra từ độ sâu 12 hàm lồng nhau, trình gỡ lỗi (`gdb`/`lldb`) và bộ chạy ngôn ngữ (C++ `libstdc++` / Rust `panic=unwind`) dựa vào đâu để biết dòng mã nguồn tương ứng là dòng nào, biến cục bộ đang nằm ở thanh ghi nào, và địa chỉ trở về (*Return Address*) của 12 hàm trên ngăn xếp nằm ở offset nào?

Câu trả lời nằm ở hai họ siêu dữ liệu tuy cùng dùng chung khái niệm biểu diễn máy trạng thái nhưng mang sứ mệnh hoàn toàn tách biệt:
1. **Thông tin Gỡ lỗi (Debug Info: `DWARF` trên ELF/Mach-O, `PDB` trên Windows PE):** Tách rời khỏi luồng thực thi, có thể cắt bỏ (`strip`) trước khi phát hành và tra cứu lại qua `Build-ID` / `debuginfod` hoặc máy chủ Symbol Server.
2. **Thông tin Tháo dỡ Ngăn xếp (Unwinding Info: `.eh_frame` trên ELF/Mach-O, `.pdata`/`.xdata` trên Windows PE):** Bắt buộc phải ánh xạ vào RAM (`SHF_ALLOC` trong đoạn `PT_LOAD R--`) ngay cả trên bản phát hành `strip --strip-all`, làm xương sống cho cơ chế **Zero-Cost Exceptions** và **Stack Unwinding** không cần Frame Pointer.

---

## 1. Stripped vs Unstripped, `.gnu_debuglink` & `Build-ID` (`debuginfod`)

### Lớp 1 — Bài toán & Trực giác thực tế

Biên dịch một dự án C++ hoặc Rust quy mô lớn với cờ `-g` (nhúng đầy đủ bảng DWARF) thường tạo ra tệp thực thi lớn gấp **5 đến 20 lần** kích thước mã máy thực tế (ví dụ 8 MB mã máy nhưng cõng tới 150 MB section `.debug_*`!). Khi đóng gói ảnh Docker hay phát hành phần mềm xuống máy khách, không ai muốn vận chuyển 150 MB bảng gỡ lỗi thừa thãi đó; nhưng nếu dùng `strip --strip-all` vứt bỏ hoàn toàn bảng gỡ lỗi thì khi ứng dụng gặp sự cố `SIGSEGV` ngoài thực địa, tệp *core dump* thu được chỉ toàn địa chỉ hex vô nghĩa `0x555555558a14 in ?? ()`!

Cách giải quyết chuyên nghiệp là **tách đôi tệp nhị phân (*Split Debug Symbols*)**: giữ phần mã chạy gọn nhẹ trên máy chủ sản xuất, lưu phần bảng gỡ lỗi (`.debug` hoặc `.pdb`) ở kho lưu trữ riêng, và gắn một sợi dây định danh mật mã duy nhất nối hai tệp lại với nhau.

### Lớp 2 — Giải phẫu Cơ chế `strip`, `.gnu_debuglink` & `NT_GNU_BUILD_ID`

Hãy phân biệt ba mức độ làm gọn (*stripping*) trong chuỗi công cụ ELF:
- **`strip --strip-debug` (`-g`):** Chỉ xóa các section `.debug_*`. Giữ lại `.symtab` và `.strtab` (vẫn thấy được tên hàm khi chạy `nm` hay `gdb backtrace`, chỉ mất số dòng và biến cục bộ).
- **`strip --strip-unneeded`:** Xóa `.debug_*` và các ký hiệu nội bộ không phục vụ tái định vị (thường dùng cho module kernel `.ko` hoặc `.o`).
- **`strip --strip-all` (`-s`):** Xóa sạch `.debug_*`, `.symtab` và `.strtab`. Chỉ giữ lại `.dynsym` (cho liên kết động) và **`.eh_frame`** (nếu cần tháo dỡ ngoại lệ).

**Hai cơ chế nối kết trở lại bảng Debug tách rời:**
1. **Cách cũ — Section `.gnu_debuglink`:** Khi chạy `objcopy --only-keep-debug app app.debug` rồi `strip --strip-all app` và `objcopy --add-gnu-debuglink=app.debug app`, tệp `app` nhận thêm một section nhỏ chứa tên tệp `"app.debug"` kèm mã kiểm tra **CRC32 (4 byte)** của tệp `app.debug`. Nhược điểm: phụ thuộc vào tên tệp cố định và CRC32 có thể trùng lặp.
2. **Chuẩn hiện đại — `NT_GNU_BUILD_ID` (`.note.gnu.build-id`):** Trình liên kết (`ld`/`lld`/`mold` với cờ `--build-id=sha1` hoặc `xxhash` mặc định) tính một chuỗi băm mật mã **160-bit (20 byte SHA-1)** hoặc **128-bit (UUID)** đại diện duy nhất cho chính nội dung tệp nhị phân đó và nhúng vào một đoạn `PT_NOTE` mang cờ `SHF_ALLOC` (nên **không bao giờ bị `strip` xóa mất**, và thậm chí còn xuất hiện nguyên vẹn trong tệp *core dump*!).

```text
  Quy trình Tra cứu Tự động qua Build-ID (ví dụ Build-ID = abcd1234...ef90):
    1. GDB / LLDB mở file binary hoặc core dump -> Đọc note .note.gnu.build-id = abcd1234...ef90
    2. Tìm cục bộ tại: /usr/lib/debug/.build-id/ab/cd1234...ef90.debug
    3. Nếu không thấy trên máy -> Hỏi máy chủ HTTP debuginfod (biến DEBUGINFOD_URLS):
       GET https://<debuginfod-server>/buildid/abcd1234...ef90/debuginfo
       GET https://<debuginfod-server>/buildid/abcd1234...ef90/source/src/main.c
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Đến năm 2026, hệ sinh thái **`debuginfod`** (mạng lưới máy chủ cấp phát debuginfo và mã nguồn theo yêu cầu dựa trên `Build-ID`) đã trở thành tiêu chuẩn mặc định trên Debian, Ubuntu, Fedora, Arch Linux và các cụm máy chủ Kubernetes nội bộ. Nhà phát triển hoặc kỹ sư SRE chỉ cần cài bản nhị phân siêu nhẹ đã `strip` lên container production; khi phân tích core dump tại máy trạm phân tích, `gdb`/`lldb`/`perf` tự động tải đúng phiên bản `.debug` khớp từng bit SHA-1 mà không sợ lệch phiên bản hay nhầm bản vá!

---

## 2. Giải phẫu Định dạng `DWARF` (`.debug_info`, `.debug_abbrev`, `.debug_line`, `.debug_loc`)

### Lớp 1 — Bài toán & Trực giác thực tế

Hãy đặt mình vào vị trí tác giả thiết kế định dạng gỡ lỗi cho C/C++/Rust: làm thế nào lưu mô tả của hàng chục nghìn kiểu dữ liệu `struct` lồng nhau, hàng nghìn hàm được inline (`inlined`), ánh xạ từng byte mã máy về từng số dòng/cột nguồn, và theo dõi vị trí thay đổi liên tục của một biến cục bộ `i` lúc thì nằm trong thanh ghi `%ecx`, lúc thì chuyển sang `[%rsp + 0x18]`, lúc thì bị tối ưu thành hằng số biên dịch — mà không làm tệp nhị phân phình to quá mức?

**DWARF** (*Debugging With Attributed Record Formats*, phiên bản 4 và 5) giải quyết bài toán này bằng hai ý tưởng thiết kế nén cực kỳ thông minh: **tách Khuôn mẫu khỏi Dữ liệu (`DIE` + `Abbrev`)** và **Mã hóa bằng Máy Trạng thái Bytecode (`.debug_line`, `.debug_loc`)**.

### Lớp 2 — Kiến trúc Cây DIEs & Ba Section Xương sống của DWARF

**1. `.debug_info` & `.debug_abbrev` — Cây Thực thể Mô tả (DIE Tree):**
Cấu trúc cốt lõi của DWARF là **DIE (*Debugging Information Entry*)**. Toàn bộ chương trình là một cây các DIE: gốc là `DW_TAG_compile_unit` (mỗi tệp `.c`/`.cpp`), nhánh con là `DW_TAG_subprogram` (hàm), bên trong hàm lại có `DW_TAG_formal_parameter` (tham số), `DW_TAG_variable` (biến cục bộ), `DW_TAG_inlined_subroutine` (hàm được inline kèm tọa độ gốc nơi gọi!).

Nếu lặp đi lặp lại tên các thẻ và tên thuộc tính ở mọi biến trong `.debug_info`, dung lượng sẽ bùng nổ. DWARF tách phần định nghĩa cấu trúc sang **`.debug_abbrev`** (bảng viết tắt), mỗi khuôn mẫu mang một mã số nguyên nén kiểu **ULEB128** (*Unsigned Little-Endian Base 128* — số nhỏ hơn 128 chỉ tốn đúng 1 byte!):

```text
  .debug_abbrev (Khuôn mẫu cấu trúc - chỉ định nghĩa 1 lần):
    [Abbrev #1] DW_TAG_compile_unit (has_children=YES):
        DW_AT_name       : DW_FORM_strp        (offset 4B vào .debug_str)
        DW_AT_low_pc     : DW_FORM_addr        (địa chỉ bắt đầu 8B)
        DW_AT_stmt_list  : DW_FORM_sec_offset  (trỏ sang .debug_line)
    [Abbrev #2] DW_TAG_subprogram (has_children=YES):
        DW_AT_name       : DW_FORM_strp
        DW_AT_low_pc     : DW_FORM_addr
        DW_AT_high_pc    : DW_FORM_data4       (độ dài hàm tính bằng byte)
    [Abbrev #3] DW_TAG_variable:
        DW_AT_name       : DW_FORM_string
        DW_AT_type       : DW_FORM_ref4        (trỏ tới DIE mô tả kiểu int/struct)
        DW_AT_location   : DW_FORM_exprloc     (biểu thức vị trí DWARF, vd: DW_OP_fbreg -16)

  .debug_info (Dữ liệu nhị phân cực gọn - chỉ đóng gói giá trị theo khuôn mẫu!):
    <0> Abbrev #1: name="main.c", low_pc=0x1140, stmt_list=0x0
      <1> Abbrev #2: name="add_scaled", low_pc=0x1140, high_pc=0x18
        <2> Abbrev #3: name="res", type=<ref 0x45>, location=[DW_OP_reg5 (RDI)]
```

**2. `.debug_line` — Máy Trạng thái Bytecode Nén Dòng Lệnh:**
Thay vì lưu một bảng 24 byte `(address, file_idx, line, column, is_stmt)` cho từng lệnh máy dài 3 byte, `.debug_line` thực chất là một **chương trình bytecode nhỏ** điều khiển một Máy Trạng thái (*Line Number State Machine*) có các thanh ghi ảo `{address, file, line, column, is_stmt}`. Vì lệnh tiếp theo thường tăng `address` thêm `3..7` byte và tăng `line` thêm `+1` hoặc `+2`, một **Special Opcode chỉ dài 1 byte duy nhất** trong `.debug_line` đồng thời cộng cả hai thanh ghi `(address += delta_addr, line += delta_line)` rồi phát ra một hàng trong bảng ma trận ánh xạ! Tỷ lệ nén đạt hơn 10:1.

**3. `.debug_loc` / `.debug_loclists` (DWARF 5) — Theo dõi Biến dưới Tối ưu hóa `-O2/-O3`:**
Ở `-O0`, một biến cục bộ nằm yên tại một khe stack cố định (`DW_OP_fbreg -20`) từ đầu đến cuối hàm. Nhưng ở `-O2`, biến `sum` có thể ở thanh ghi `%eax` từ địa chỉ `0x1140..0x1152`, bị đẩy xuống stack `[%rsp+8]` từ `0x1152..0x1168` khi hàm gọi `printf`, rồi quay lại `%rbx` từ `0x1168..0x1180`. Thuộc tính `DW_AT_location` khi đó không chứa một vị trí cố định mà trỏ tới một danh sách các khoảng địa chỉ trong **`.debug_loclists`**:

```text
  [0x1140 .. 0x1152): DW_OP_reg0 (RAX)
  [0x1152 .. 0x1168): DW_OP_breg7 +8 ([RSP + 8])
  [0x1168 .. 0x1180): DW_OP_reg3 (RBX)
```

### Lớp 3 — Đánh giá 2026: Split DWARF (`.dwo` / `.dwp` — DWARF 5)

:::modern2026 Split DWARF (`-gsplit-dwarf`) Giải phóng I/O cho Linker 2026 | status=valid
Trong dự án hàng nghìn tệp `.cpp` (như trình duyệt hoặc engine game), nút cổ chai I/O lớn nhất của Linker là phải đọc, phân tích, vá tái định vị và ghi ra lại hàng gigabyte các section `.debug_*` từ từng tệp `.o`. Với chuẩn **Split DWARF (`-gsplit-dwarf` trong GCC/Clang, hỗ trợ hoàn thiện ở DWARF 5)**:
1. Trình biên dịch tách toàn bộ chi tiết nặng nề (`.debug_info.dwo`, `.debug_str_offsets.dwo`, `.debug_loclists.dwo`) ra một tệp phụ **`.dwo`** nằm cạnh `.o` mà **Linker hoàn toàn không cần đụng vào**!
2. Tệp `.o` gửi cho Linker chỉ giữ lại một bộ khung siêu nhẹ (*Skeleton DIE*) vài trăm byte.
3. Nhờ vậy, thời gian liên kết (nhất là kết hợp cùng `lld` hoặc `mold`) và mức tiêu thụ RAM của Linker giảm **60%–80%**. Sau cùng, công cụ `dwp` có thể gom hàng nghìn tệp `.dwo` thành một gói `.dwp` duy nhất phục vụ `gdb`/`lldb`.
:::

---

## 3. Tháo dỡ Ngăn xếp Không Frame Pointer: `.eh_frame` (CFI) & Zero-Cost Exceptions

### Lớp 1 — Bài toán & Trực giác thực tế

Trong mô hình ngăn xếp kinh điển bạn học ở giáo trình cơ bản (`stack-frame`), mọi hàm mở đầu bằng chuỗi *prologue* `push rbp; mov rbp, rsp` để tạo nên một danh sách liên kết các khung ngăn xếp qua thanh ghi **`%rbp` (Frame Pointer)**: muốn đi ngược lên hàm cha (*stack backtrace*), chỉ cần đọc giá trị `[%rbp]` để lấy `%rbp` cũ và `[%rbp + 8]` để lấy Return Address!

Nhưng trên kiến trúc x86-64 (và các trình biên dịch tối ưu `-O1/-O2/-O3` hiện đại), cờ **`-fomit-frame-pointer`** cho phép hàm bỏ hẳn `push rbp; mov rbp, rsp` để tận dụng `%rbp` làm thanh ghi tính toán thông thường! Vậy khi không còn chuỗi liên kết `%rbp`, làm cách nào trình gỡ lỗi (khi nhấn `bt` trong GDB) hay C++ runtime (khi chạy `throw std::runtime_error(...)` phải đi ngược ngăn xếp để gọi đúng mọi hàm hủy *destructor* RAII ở từng tầng) biết được khung ngăn xếp hiện tại cao bao nhiêu byte và các thanh ghi callee-saved (`%rbx`, `%r12`, `%r13`, Return Address) đang cất ở đâu?

Câu trả lời là **bảng CFI (*Call Frame Information*)** lưu trong section **`.eh_frame`** (và bảng tìm kiếm nhị phân **`.eh_frame_hdr`**), hoạt động dựa trên khái niệm **CFA (*Canonical Frame Address*)**.

### Lớp 2 — Giải phẫu `.eh_frame`: `CIE`, `FDE`, Máy trạng thái `DW_CFA` & `LSDA`

Section `.eh_frame` là một biến thể tối ưu của chuẩn DWARF (`.debug_frame`), nhưng khác biệt ở chỗ nó mang cờ `SHF_ALLOC` nên **luôn nằm trong bộ nhớ ảo (`PT_LOAD R--`) và tồn tại ngay cả trên nhị phân đã `strip`**! Cấu trúc `.eh_frame` gồm các cặp bản ghi:
- **`CIE` (*Common Information Entry*):** Lưu quy tắc chung cho toàn bộ một tệp hoặc ABI — chẳng hạn hệ số căn chỉnh dữ liệu/mã lệnh, chỉ số thanh ghi chứa Return Address (`RA = reg 16` tức `%rip` trên x86-64), và chuỗi lệnh khởi tạo mặc định lúc vừa bước vào hàm: *"Tại đầu mọi hàm, CFA bằng `%rsp + 8`, và Return Address nằm tại `[CFA - 8]`"*.
- **`FDE` (*Frame Description Entry*):** Mỗi hàm có một FDE trỏ về CIE cha của nó, ghi phạm vi địa chỉ của hàm (`PC Begin .. PC Range`) và chuỗi **bytecode trạng thái `DW_CFA_*`** mô tả chính xác sự thay đổi của con trỏ stack sau từng lệnh prologue!

Hãy xem một hàm ví dụ không dùng `%rbp` (`-fomit-frame-pointer`) và giải mã chính xác bảng CFI của nó:

```asm
; Hàm test_fn() biên dịch với -O2 -fomit-frame-pointer (x86-64):
0x1140:  53                    push   rbx             ; RSP giảm 8 byte!
0x1141:  48 83 ec 20           sub    rsp, 0x20       ; Cấp 32 byte cục bộ (tổng lệch 40 byte!)
0x1145:  48 89 fb              mov    rbx, rdi
...
0x1158:  e8 23 00 00 00        call   helper_may_throw ; <-- Giả sử CRASH hoặc THROW tại 0x115d!
0x115d:  48 83 c4 20           add    rsp, 0x20       ; Epilogue
0x1161:  5b                    pop    rbx
0x1162:  c3                    ret
```

```text
  Dữ liệu FDE trong .eh_frame cho test_fn (bạn có thể xem bằng `readelf --debug-dump=frames-interp`):
    Khởi đầu từ CIE @ 0x1140:  CFA = RSP + 8    | RA = [CFA - 8]
    DW_CFA_advance_loc 1 -> 0x1141:
      DW_CFA_def_cfa_offset 16  => CFA = RSP + 16  (Vì vừa push rbx!)
      DW_CFA_offset rbx, -16    => rbx cũ được lưu tại [CFA - 16]!
    DW_CFA_advance_loc 4 -> 0x1145:
      DW_CFA_def_cfa_offset 48  => CFA = RSP + 48  (8 + 8 + 32 = 48 byte!)
    ...
    DW_CFA_advance_loc 25 -> 0x115e: (Sau add rsp, 0x20)
      DW_CFA_def_cfa_offset 16  => CFA = RSP + 16
```

:::concept Cách Bộ tháo dỡ Unwinder Lội ngược Ngăn xếp Không cần `%rbp`
Giả sử chương trình đang dừng tại địa chỉ trả về `PC = 0x115d` bên trong `test_fn`, với thanh ghi `RSP = 0x7fffffffe100`. Bộ tháo dỡ (`_Unwind_RaiseException` hoặc `gdb`) làm đúng 4 bước toán học:
1. Tra cứu nhị phân trong **`.eh_frame_hdr`** (được trình liên kết sắp xếp sẵn theo PC tăng dần, độ phức tạp $O(\log N)$!) → Tìm thấy FDE phủ khoảng `[0x1140 .. 0x1163)`.
2. Thực thi giả lập các lệnh `DW_CFA_*` trong FDE từ `0x1140` dừng lại ngay trước `0x115d` → Thu được trạng thái tại `0x115d`: **`CFA = RSP + 48`**, **`RA = [CFA - 8]`**, **`RBX = [CFA - 16]`**.
3. Tính tọa độ gốc khung ngăn xếp: $\text{CFA} = \text{0x7fffffffe100} + 48 = \mathbf{0x7fffffffe130}$.
4. Khôi phục trọn vẹn ngữ cảnh hàm cha mà không hề cần `%rbp`:
   - Đọc Return Address của hàm cha tại `*(0x7fffffffe130 - 8)` = `*(0x7fffffffe128)`.
   - Khôi phục thanh ghi `%rbx` của hàm cha tại `*(0x7fffffffe130 - 16)` = `*(0x7fffffffe120)`.
   - Gán `RSP` của hàm cha = `CFA` = `0x7fffffffe130`, rồi lặp lại quy trình cho khung tiếp theo!
:::

**Cơ chế Ngoại lệ Zero-Cost của C++ & Rust (Itanium ABI + LSDA `.gcc_except_table`):**
Tại sao người ta gọi cơ chế `try { ... } catch (...)` trong C++ hiện đại (và `panic=unwind` trong Rust) là **Zero-Cost Exceptions**? Vì ở luồng chạy bình thường (không có ngoại lệ), compiler **không sinh thêm một lệnh máy kiểm tra lỗi hay đăng ký `setjmp` nào**! Tất cả tri thức về các khối `try/catch` và những biến RAII cục bộ cần gọi destructor khi tháo dỡ được gói vào section **`.gcc_except_table`** gọi là **LSDA (*Language-Specific Data Area*)**, được trỏ tới từ trường phụ bên trong FDE của `.eh_frame`.

Khi `throw` xảy ra, hàm thư viện **`_Unwind_RaiseException`** thực hiện quy trình **2 pha**:
1. **Pha 1 (Search Phase):** Lần ngược từng khung bằng `.eh_frame` (chưa thay đổi bất kỳ thanh ghi hay hủy biến nào!), gọi *Personality Routine* (`__gxx_personality_v0`) đọc LSDA của từng hàm để xem có khối `catch` nào khớp kiểu ngoại lệ không (nếu không tìm thấy ở đâu hết → gọi `std::terminate()` ngay, giữ nguyên stack để lấy core dump nguyên vẹn!).
2. **Pha 2 (Cleanup Phase):** Lần ngược lại lần thứ hai và **thực sự nhảy vào các Landing Pad** tại từng hàm dọc đường để chạy hàm hủy (`~unique_ptr()`, `~mutex_guard()`), rồi đáp xuống đúng khối `catch` khớp! (Đổi lại cho chi phí `0` ở nhánh thường là nhánh ném `throw` tốn hàng nghìn chu kỳ CPU để giải mã `.eh_frame` và LSDA!).

### Lớp 3 — Đánh giá 2026: Tranh luận Frame Pointer & Chuẩn `.sframe` Mới

:::modern2026 Trào lưu Khôi phục Frame Pointer & Chuẩn `.sframe` Tối giản 2026 | status=evolved
Việc giải mã bytecode `.eh_frame` tuy chính xác cho C++ exceptions nhưng lại **quá chậm và phức tạp để chạy an toàn bên trong không gian nhân Linux** (ví dụ khi công cụ `perf` / `eBPF` lấy mẫu stack trace hàng trăm nghìn lần mỗi giây ở các máy chủ đám mây Meta/Google). Vì vậy, giai đoạn 2023–2026 chứng kiến hai chuyển dịch lớn:
1. Nhiều bản phân phối (Fedora, Ubuntu 24.04+) chuyển cờ biên dịch mặc định toàn hệ thống sang **`-fno-omit-frame-pointer`** để `perf`/`eBPF` lấy stack trace tức thì chỉ bằng cách lần chuỗi `%rbp` (trả giá ~1%–2% hiệu năng trên x86-64 để đổi lấy khả năng quan sát hệ thống toàn diện).
2. Định dạng **`SFrame` (`.sframe` — Simple Frame Unwinding)** được hỗ trợ chính thức trong GNU Binutils (`--gsframe`), `glibc` và các bản vá nhân Linux mới: thay thế bytecode DWARF phức tạp bằng một bảng tra cứu phẳng đơn giản chỉ chứa 3 số offset cố định `(CFA_offset, FP_offset, RA_offset)` cho mỗi dải PC, giúp bộ tháo dỡ chạy ở tốc độ $O(1)$ không cần máy ảo giải mã mà vẫn giữ được lợi thế của `-fomit-frame-pointer`!
:::

---

## 4. Thế giới Windows PE: `PDB` (Program Database) & Bảng Tháo dỡ `.pdata` / `.xdata`

### Lớp 1 — Bài toán & Trực giác thực tế

Trên hệ điều hành Windows, Microsoft đi theo một triết lý rạch ròi ngay từ khi thiết kế kiến trúc Win64 (x64 & ARM64):
- **Tách tuyệt đối Dữ liệu Gỡ lỗi ra khỏi tệp PE:** Trình biên dịch và Linker (`link.exe` / `lld-link`) **không bao giờ nhét thông tin DWARF khổng lồ vào trong `.exe`/`.dll`**, mà luôn xuất ra một tệp riêng mang đuôi **`.pdb` (*Program Database*)**.
- **Đơn giản hóa Bảng Tháo dỡ trong PE (`.pdata` / `.xdata`):** Không dùng bytecode máy trạng thái phức tạp như `.eh_frame`, Windows x64 quy định chặt chẽ chuẩn quy ước gọi hàm (*Prologue/Epilogue rules*) ngay trong ABI, nhờ đó bảng tháo dỡ trong `.pdata` gọn nhẹ đến mức trình tháo dỡ *SEH (Structured Exception Handling)* của nhân Windows lẫn `RtlVirtualUnwind` tra cứu cực nhanh và ổn định.

### Lớp 2 — Giải phẫu Kết nối `RSDS` ↔ `PDB` & Cặp Bảng `.pdata` / `.xdata`

**1. Kết nối Giữa PE và Tệp `.pdb` (`DataDirectory[6]` — `IMAGE_DIRECTORY_ENTRY_DEBUG`):**
Bên trong vùng `.rdata` của tệp `.exe`/`.dll`, mục `IMAGE_DEBUG_DIRECTORY` mang kiểu `IMAGE_DEBUG_TYPE_CODEVIEW` chứa bản ghi chữ ký **`RSDS`**:

```text
  CodeView Record trong PE (.rdata):
    Signature : "RSDS" (0x53445352)
    GUID      : {3F8C2A10-9B14-4C02-A17E-5D92F104B822}  (16 byte định danh duy nhất bản build!)
    Age       : 1                                       (Bộ đếm tăng dần nếu build incremental)
    PdbFile   : "C:\build\release\engine.pdb"

  Tệp .pdb (Định dạng Container MSF — Multi-Stream File):
    Chứa hàng loạt luồng (Streams): Header chứa đúng cặp {GUID, Age} khớp 100%,
    Stream kiểu dữ liệu (TPI/IPI - kiểu struct/class), Stream ký hiệu toàn cục (DBI/GSI),
    và ánh xạ số dòng nguồn!
```

Khi trình gỡ lỗi WinDbg hoặc Visual Studio nạp `engine.dll`, nó đọc cặp `{GUID, Age}` từ bản ghi `RSDS` (không quan tâm tên tệp hay thời gian biên dịch!) rồi truy vấn máy chủ ký hiệu Microsoft (`Symbol Server`) hoặc bộ đệm cục bộ theo đường dẫn chuẩn `<pdbname>/<GUID+Age>/<pdbname>`.

**2. Tháo dỡ Ngăn xếp Windows x64 qua `.pdata` & `.xdata`:**
Mục `DataDirectory[3]` (`IMAGE_DIRECTORY_ENTRY_EXCEPTION`) trỏ thẳng tới section **`.pdata`**, một mảng sắp xếp tăng dần các cấu trúc **`RUNTIME_FUNCTION` chỉ dài đúng 12 byte**:

```c
typedef struct {
    uint32_t BeginAddress;       // RVA điểm bắt đầu hàm (4 byte)
    uint32_t EndAddress;         // RVA điểm kết thúc hàm (4 byte)
    uint32_t UnwindInfoAddress;  // RVA trỏ sang cấu trúc UNWIND_INFO trong section .xdata
} RUNTIME_FUNCTION;
```

Tại RVA `UnwindInfoAddress` bên trong section `.xdata`, cấu trúc **`UNWIND_INFO`** liệt kê: kích thước prologue (`SizeOfProlog`), thanh ghi Frame Register nếu có (ví dụ `RBP`), danh sách các cặp **`UNWIND_CODE` (mỗi cặp chỉ 2 byte!)** ghi lại chính xác từng thao tác thay đổi `RSP` trong phần prologue (như `UWOP_PUSH_NONVOL`, `UWOP_ALLOC_SMALL`, `UWOP_ALLOC_LARGE`), và tùy chọn con trỏ tới **Exception Handler** (`__C_specific_handler` cho C SEH hoặc `__CxxFrameHandler3/4` cho C++ exceptions) kèm bảng trạng thái scope. Hàm chạy bên trong `ntdll!RtlVirtualUnwind` chỉ cần tìm kiếm nhị phân RVA hiện tại trên mảng `.pdata` 12-byte (bỏ qua hoàn toàn các hàm *leaf function* không sửa RSP và không lưu thanh ghi nonvolatile — chúng thậm chí không cần có mục nào trong `.pdata` vì Return Address luôn nằm thẳng tại `[RSP]`!), rồi tua ngược các mã `UNWIND_CODE` 2-byte để khôi phục khung ngăn xếp cha trong tích tắc!

### Lớp 3 — Đánh giá 2026 & Trade-offs: `DWARF / .eh_frame` vs `PDB / .pdata`

| Tiêu chí Kỹ thuật | Linux / ELF (`DWARF` + `.eh_frame`) | Windows / PE (`PDB` + `.pdata`) |
| :--- | :--- | :--- |
| **Vị trí Thông tin Gỡ lỗi** | Mặc định nhúng trong ELF (`.debug_*`), tách riêng bằng `strip`/Split DWARF `.dwo` | Luôn tách riêng thành tệp `.pdb` ngay từ lúc Link; PE chỉ giữ bản ghi `RSDS` nhỏ gọn |
| **Định danh Khớp Phiên bản** | `NT_GNU_BUILD_ID` (SHA-1/UUID) + hệ sinh thái `debuginfod` | Cặp `{GUID, Age}` trong `RSDS` + Microsoft Symbol Server |
| **Bảng Tháo dỡ Ngăn xếp** | `.eh_frame` (CIE/FDE dùng bytecode máy trạng thái DWARF linh hoạt, hỗ trợ cả code tối ưu phức tạp) | `.pdata` (12B/hàm) + `.xdata` (`UNWIND_CODE` 2B; ép buộc hàm tuân thủ chặt quy tắc prologue Win64 ABI) |
| **Trình độ Tối ưu & Nén** | DWARF5 nén tốt; `FH4` bên Windows & `SFrame` bên Linux đang hội tụ | MSVC từ VS2019+ dùng `FH4` (*Frame Handler 4*) thu gọn metadata ngoại lệ C++ `.xdata` thêm ~60% |

---

## 5. Thực hành Soi DWARF & `.eh_frame` bằng `readelf` và `llvm-dwarfdump`

Hãy tự kiểm chứng trên Linux bằng cách biên dịch lại tệp `main.c` ở Chương 0 với hai chế độ `-g -O2 -fomit-frame-pointer` và soi trực tiếp các cấu trúc vừa học:

```bash
cc -O2 -g -fomit-frame-pointer main.c math.c -o app_dbg

# 1. Xem Build-ID duy nhất của tệp thực thi
readelf -n app_dbg | grep -A 3 "Build ID"

# 2. Giải mã các quy tắc tháo dỡ ngăn xếp .eh_frame dưới dạng bảng dễ đọc!
readelf --debug-dump=frames-interp app_dbg | head -n 45

# 3. Xem cây DIE (.debug_info) và máy trạng thái dòng lệnh (.debug_line)
readelf --debug-dump=info app_dbg | head -n 55
readelf --debug-dump=line app_dbg | head -n 40

# 4. Thực hành tách Debuginfo chuyên nghiệp theo chuẩn Split + Build-ID
objcopy --only-keep-debug app_dbg app_dbg.debug
strip --strip-all app_dbg
objcopy --add-gnu-debuglink=app_dbg.debug app_dbg
ls -lh app_dbg app_dbg.debug
```

Khi chạy lệnh `readelf --debug-dump=frames-interp app_dbg`, hãy chú ý cột `CFA`, cột `ra` (`Return Address`) và cách giá trị offset đổi từ `rsp+8` sang `rsp+16` hay `rsp+48` theo từng lệnh máy trong hàm `main` và `add_scaled`. Đây chính là bảng chỉ đường vô hình giúp hệ thống biết chính xác mọi khung ngăn xếp ngay cả khi thanh ghi `rbp` hoàn toàn biến mất!

Sang **Chương 6** — chương cuối cùng của cuốn chuyên khảo — chúng ta sẽ tổng hợp toàn bộ quy trình phân tích nhị phân thực chiến với bộ công cụ CLI hiện đại, đối chiếu bài toán đóng gói tĩnh **MUSL** vs động **glibc**, và khám phá cuộc cách mạng tốc độ của các trình liên kết thế hệ mới năm 2026: **`lld`**, **`mold`**, **`wild`** và tối ưu hậu liên kết **LLVM BOLT**.
