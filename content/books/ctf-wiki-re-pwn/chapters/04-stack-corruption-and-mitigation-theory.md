# Chương 4: Giải phẫu Lỗ hổng Ngăn xếp, Tái sử dụng Mã (ROP/SROP) & Hệ Phòng thủ Phần cứng

Trong lịch sử hơn ba thập kỷ của ngành bảo mật hệ thống, ngăn xếp lời gọi hàm (**Call Stack**) là mặt trận học thuật quan trọng bậc nhất minh họa cho cuộc chạy đua không ngừng giữa **mô hình an toàn bộ nhớ của ngôn ngữ lập trình hệ thống**, **lý thuyết tái sử dụng mã (Code-Reuse Theory)** và **kiến trúc phòng thủ nhiều tầng từ trình biên dịch đến phần cứng CPU**. Nguyên nhân gốc rễ không nằm ở một lỗi lập trình đơn lẻ mà bắt nguồn từ quyết định kiến trúc kinh điển của máy tính Von Neumann và ngôn ngữ C: **đặt chung dữ liệu do người dùng cung cấp (biến cục bộ, bộ đệm mảng) với siêu dữ liệu điều khiển luồng chương trình (con trỏ khung ngăn xếp và địa chỉ trả về) trên cùng một không gian tuyến tính có quyền ghi**.

Chương này trình bày hoàn toàn theo góc độ nghiên cứu học thuật và kiến trúc hệ thống, tổng hợp nền tảng lý thuyết từ chuyên mục `stackoverflow/` và `mitigation/` của *CTF Wiki* cùng các công trình khoa học nền tảng (Shacham 2007, Bosman & Bos 2014, Abadi et al. 2005). Ta sẽ lần lượt giải phẫu mô hình ngăn xếp System V AMD64 ABI, bản chất lý thuyết của các mô hình tái sử dụng mã (Stack Pivot, Return-to-libc, ROP, `ret2csu`, `ret2dlresolve`, SROP), và đối chiếu toàn diện với hệ thống phòng thủ hiện đại từ Stack Canary, NX, ASLR/PIE, Full RELRO cho đến CFI, Intel CET và ARM64 PAC.

---

## 4.1. Mô hình Bộ nhớ Ngăn xếp x86-64 & Nguyên nhân Gốc rễ Lỗ hổng Không gian

### 4.1.1. Bố cục Khung Ngăn xếp (Stack Frame) theo System V AMD64 ABI

Trên kiến trúc x86-64 (Linux, BSD, macOS), ngăn xếp là một cấu trúc dữ liệu LIFO tăng trưởng **từ địa chỉ cao xuống địa chỉ thấp** thông qua hai thanh ghi định vị chính là con trỏ đỉnh ngăn xếp **`RSP`** và con trỏ khung cơ sở **`RBP`** (tùy chọn khi tắt `-fomit-frame-pointer`).

Khác biệt nền tảng giữa x86-32 và System V AMD64 ABI trên x86-64 thể hiện ở bốn quy tắc phần cứng — trình biên dịch bắt buộc:
1. **Truyền tham số qua thanh ghi**: 6 tham số số nguyên/con trỏ đầu tiên được truyền lần lượt qua `RDI`, `RSI`, `RDX`, `RCX`, `R8`, `R9` (và 8 tham số dấu phẩy động/vector qua `XMM0–XMM7`). Chỉ từ tham số thứ 7 trở đi mới được đặt trên ngăn xếp theo thứ tự từ phải sang trái.
2. **Phân chia trách nhiệm bảo toàn thanh ghi**:
   - *Caller-saved (tạm thời)*: `RAX`, `RCX`, `RDX`, `RSI`, `RDI`, `R8–R11` (hàm được gọi có quyền thay đổi tự do).
   - *Callee-saved (bền vững)*: `RBX`, `RBP`, `R12–R15` (hàm được gọi phải lưu lên ngăn xếp ở prologue và khôi phục ở epilogue nếu sử dụng).
3. **Bất biến căn chỉnh 16 byte**: Ngay trước khi thực thi lệnh `call`, thanh ghi `RSP` phải chia hết cho 16 ($\text{RSP} \equiv 0 \pmod{16}$). Khi lệnh `call` đẩy địa chỉ trả về 8 byte lên ngăn xếp, tại lệnh đầu tiên của hàm con ta có $\text{RSP} \equiv 8 \pmod{16}$, và sau `push rbp` (8 byte), `RSP` lại chia hết cho 16. Quy tắc này là yêu cầu phần cứng nghiêm ngặt của các lệnh SIMD căn chỉnh như `movaps` (nếu sai lệch căn chỉnh sẽ lập tức gây ngoại lệ `#GP` / `SIGSEGV`).
4. **Vùng Đỏ (Red Zone — 128 byte dưới `RSP`)**: Trong chế độ người dùng (user-space) System V AMD64 ABI, các hàm lá (leaf functions — không gọi hàm con khác) được phép sử dụng trực tiếp 128 byte ở địa chỉ thấp hơn `RSP` (`[rsp - 128, rsp)`) mà không cần giảm `RSP`, bởi nhân hệ điều hành đảm bảo bộ xử lý tín hiệu sẽ bỏ qua vùng 128 byte này trước khi ghi khung tín hiệu. (Trong mã nhân Linux, Red Zone bị tắt bằng `-mno-red-zone` vì ngắt phần cứng x86-64 ghi trực tiếp lên đỉnh ngăn xếp hiện tại.)

Sơ đồ bố cục một khung ngăn xếp chuẩn x86-64 khi bật Stack Canary:

```text
Địa chỉ CAO (Khung của hàm gọi — Caller Frame)
  ┌──────────────────────────────────────────────────────────┐
  │ Tham số thứ 7, 8, ... (nếu có)                           │
  ├──────────────────────────────────────────────────────────┤
  │ Saved RIP (Địa chỉ trả về — 8 byte do lệnh `call` đẩy)   │  <── RBP + 0x08
  ├──────────────────────────────────────────────────────────┤
  │ Saved RBP (Con trỏ khung của hàm gọi — 8 byte)           │  <── RBP (Khung hiện tại)
  ├──────────────────────────────────────────────────────────┤
  │ Stack Canary (Giá trị canh gác 8 byte từ fs:0x28)        │  <── RBP - 0x08
  ├──────────────────────────────────────────────────────────┤
  │ Thanh ghi callee-saved (RBX, R12..R15 nếu dùng)          │
  ├──────────────────────────────────────────────────────────┤
  │ Biến cục bộ & Bộ đệm mảng (vd: char buf[64])             │  <── Ghi dữ liệu tăng lên CAO!
  │   (Hướng ghi mảng/chuỗi: từ ĐỊA CHỈ THẤP ───► ĐỊA CHỈ CAO)│
  └──────────────────────────────────────────────────────────┘  <── RSP (Đỉnh ngăn xếp)
Địa chỉ THẤP
```

### 4.1.2. Bản chất Hình thức của Lỗi Tràn Bộ đệm Ngăn xếp (Spatial Memory Safety Violation)

Trong lý thuyết ngôn ngữ lập trình, lỗi tràn bộ đệm ngăn xếp thuộc lớp vi phạm **An toàn Bộ nhớ Không gian (*Spatial Memory Safety*)**: một thao tác ghi qua con trỏ vượt ra ngoài ranh giới cấp phát $[b_{\text{base}}, b_{\text{base}} + L)$ của đối tượng bộ đệm cục bộ.

Điều tạo nên nghịch lý kiến trúc chết người là sự **ngược chiều giữa hướng tăng ngăn xếp và hướng ghi mảng**:
- Ngăn xếp phát triển xuống dưới (địa chỉ thấp hơn), đặt `Saved RIP` và `Saved RBP` ở phía **địa chỉ cao**.
- Mọi thao tác sao chép bộ nhớ trong C (`strcpy`, `gets`, `sprintf`, `memcpy`/`read` với tham số độ dài thiếu kiểm soát hoặc lỗi tràn số nguyên tính kích thước) lại ghi tuần tự theo chỉ số tăng dần từ **địa chỉ thấp lên địa chỉ cao**.

Do đó, bất kỳ phép ghi vượt quá giới hạn bộ đệm `buf[L]` nào cũng tất yếu tiến thẳng về phía `Stack Canary`, `Saved RBP` và `Saved RIP`. Khi hàm thực thi đoạn **epilogue** chuẩn:

```nasm
leave          ; Tương đương chính xác hai lệnh: mov rsp, rbp ; pop rbp
ret            ; Tương đương chính xác: pop rip (đọc 8 byte tại [rsp], tăng rsp thêm 8, nhảy tới địa chỉ đó)
```

CPU hoàn toàn không có khái niệm phân biệt liệu giá trị 8 byte nằm trên ngăn xếp kia có thực sự do lệnh `call` hợp lệ trước đó đẩy vào hay đã bị ghi đè bởi dữ liệu người dùng. Sự đánh đồng giữa *dữ liệu ứng dụng* và *siêu dữ liệu luồng điều khiển* trên cùng một miền nhớ khả ghi chính là nguyên nhân gốc rễ duy nhất sinh ra toàn bộ họ lỗ hổng sai lệch luồng điều khiển (Control-Flow Hijacking) trên ngăn xếp.

---

## 4.2. Lý thuyết Chuyển dịch sang Tái sử dụng Mã (Code-Reuse Paradigms)

Trong kỷ nguyên đầu của hệ điều hành (thập niên 1990), các trang ngăn xếp mặc định mang quyền `RWX`, cho phép mã dữ liệu ghi vào bộ đệm có thể được CPU thực thi trực tiếp (*Code Injection*). Khi cơ chế phần cứng **NX / DEP ($W \oplus X$)** ra đời (nghiêm cấm bất kỳ trang bộ nhớ nào vừa có quyền Ghi vừa có quyền Thực thi), mô hình tiêm mã mới bị triệt tiêu ở tầng MMU.

Nghiên cứu học thuật về bảo mật hệ thống lúc này chỉ ra một chân lý sâu sắc: **ngay cả khi không thể tiêm thêm bất kỳ byte mã máy mới nào vào bộ nhớ, luồng điều khiển vẫn có thể thực hiện tính toán tùy ý chỉ bằng cách sắp xếp lại thứ tự thực thi của các đoạn mã hợp lệ vốn đã tồn tại sẵn trong không gian địa chỉ tiến trình**. Đó là nền tảng của mô hình **Tái sử dụng Mã (Code-Reuse)**.

### 4.2.1. Return-to-libc & Cơ chế Chuyển trục Ngăn xếp (Stack Pivot)

1. **Return-to-libc (`ret2libc`)**:
   Là hình thái sơ khai nhất của tái sử dụng mã (được Solar Designer mô tả từ năm 1997). Thay vì chuyển luồng thực thi về vùng dữ liệu không thực thi được, luồng điều khiển khi gặp lệnh `ret` sẽ chuyển hướng thẳng tới điểm vào của một hàm hợp lệ sẵn có trong thư viện chia sẻ `libc.so.6` đã ánh xạ ở vùng `R-X`. Trên x86-32, đối số của hàm được đọc trực tiếp từ ngăn xếp; còn trên x86-64, vì đối số nằm trong thanh ghi (`RDI`, `RSI`, `RDX`), việc điều phối tham số đòi hỏi các chuỗi lệnh ngắn chuyển dữ liệu từ ngăn xếp sang thanh ghi — mở đường trực tiếp cho ROP.
2. **Bản chất Lý thuyết của Stack Pivot (Chuyển trục Ngăn xếp)**:
   Trong nhiều lỗi tràn kích thước rất nhỏ (ví dụ lỗi *off-by-one* chỉ ghi lệch 1 byte thấp của `Saved RBP`, hoặc khung bộ đệm chỉ đủ ghi đè đúng `Saved RBP` và `Saved RIP`), không gian còn lại trên ngăn xếp thật quá hẹp để lưu trữ cấu trúc khung điều khiển. Cơ chế **Stack Pivot** khai thác tính chất đối xứng của chuỗi lệnh epilogue **`leave; ret`** xuất hiện ở cuối hầu hết mọi hàm không tối ưu bỏ frame pointer:
   - Giả sử ở hàm con thứ nhất, `Saved RBP` bị thay bằng địa chỉ $A_{\text{new}}$ (một vùng nhớ dữ liệu khác đã biết trong `.bss` hoặc Heap) và `Saved RIP` trỏ tới một lệnh `leave; ret` thứ hai.
   - Cuối hàm thứ nhất chạy `leave` (`mov rsp, rbp; pop rbp` $\rightarrow$ nạp `RBP = A_new`) rồi `ret` (nhảy vào `leave; ret` thứ hai).
   - Ở nhịp `leave` thứ hai: lệnh `mov rsp, rbp` **dịch chuyển toàn bộ con trỏ đỉnh ngăn xếp `RSP` sang vùng nhớ $A_{\text{new}}$**, rồi `pop rbp` và `ret` bắt đầu đọc địa chỉ điều khiển tiếp theo trực tiếp từ vùng nhớ mới đó.
   - Về mặt kiến trúc, Stack Pivot chứng minh rằng **bất kỳ vùng dữ liệu khả ghi nào trong tiến trình cũng có thể trở thành một ngăn xếp thực thi ảo** nếu chỉ cần thao túng được thanh ghi `RBP`/`RSP` tại một điểm hội tụ epilogue.

### 4.2.2. Return-Oriented Programming (ROP) & Tính Đầy đủ Turing của Gadgets

Năm 2007, Hovav Shacham (UC San Diego) công bố công trình kinh điển *"The Geometry of Innocent Flesh on the Bone: Return-into-libc without Function Calls (on the x86)"* (ACM CCS 2007), chính thức khai sinh khái niệm **Return-Oriented Programming (ROP)** và chứng minh một định lý mang tính bước ngoặt về an toàn hệ thống.

Trong mô hình ROP, đơn vị tính toán cơ bản là một **Gadget** — một chuỗi ngắn gồm vài lệnh máy hợp lệ kết thúc bằng một chỉ thị chuyển điều khiển gián tiếp dựa trên ngăn xếp (kinh điển nhất là `ret`, mã máy `0xC3` trên x86/x86-64). Khi ánh xạ giữa máy trừu tượng thông thường và máy trừu tượng ROP, ta thấy sự tương ứng hoàn hảo:

| Thành phần Máy Tính Chuẩn | Thành phần Tương ứng trong Máy Trừu tượng ROP |
| :--- | :--- |
| Bộ nhớ lệnh (`.text`) | Dữ liệu địa chỉ chuỗi gadgets đặt trên ngăn xếp |
| Con trỏ lệnh (`RIP`) | Con trỏ ngăn xếp (**`RSP`**) tiến từng 8 byte sau mỗi `ret` |
| Một lệnh máy đơn lẻ | Một **Gadget** (vd: `pop rdi; ret`, `add rax, rbx; ret`) |
| Nhảy vô điều kiện (`jmp`) | Thay đổi `RSP` (Stack Pivot: `mov rsp, ...; ret` / `leave; ret`) |
| Nạp hằng số (`mov reg, imm`) | `pop reg; ret` (đọc hằng số ngay ô kế tiếp trên ngăn xếp) |
| Truy cập bộ nhớ (Load/Store) | `mov rax, [rdi]; ret` và `mov [rdi], rax; ret` |

:::concept Giải nghĩa Kỹ thuật: Vì sao Tập lệnh Độ dài Biến thiên (x86-64) sản sinh Dày đặc Gadgets "Vô ý" và Đạt tính Đầy đủ Turing?
Điểm đột phá trong chứng minh của Shacham không nằm ở các hàm gốc của lập trình viên, mà ở **đặc tính giải mã lệch pha (Unintended Instruction Sequences)** của kiến trúc CISC độ dài biến thiên như x86/x86-64:
- Trên x86-64, lệnh không bắt buộc căn chỉnh theo ranh giới 4 byte (khác với RISC cổ điển như ARM/MIPS). Bất kỳ byte `0xC3` (`ret`) nào nằm ngẫu nhiên bên trong **toán hạng hằng số hoặc độ lệch địa chỉ** của một lệnh hợp lệ khác đều trở thành điểm kết thúc của một gadget mới nếu CPU nhảy lệch vào vài byte ngay trước byte `0xC3` đó!
- Một ví dụ kinh điển ngay trong *CTF Wiki* ở phần cuối `__libc_csu_init`: chuỗi lệnh gốc của trình biên dịch là `41 5C (pop r12)`, `41 5D (pop r13)`, `41 5E (pop r14)`, `41 5F (pop r15)`, `C3 (ret)`. Chỉ vì tiền tố mở rộng thanh ghi REX.B là byte `0x41`, khi dịch điểm bắt đầu lệch sang phải đúng **1 byte** (bỏ qua `0x41`), chính các byte `5C`, `5D`, `5E`, `5F` lập tức giải mã thành các lệnh hoàn toàn khác: **`5C` = `pop rsp`**, **`5D` = `pop rbp`**, **`5E` = `pop rsi`**, và **`5F` = `pop rdi`**!
- Shacham chứng minh rằng chỉ cần một thư viện chuẩn cỡ `libc` (vài trăm KiB mã máy), tập các gadget tự nhiên và vô ý tồn tại sẵn luôn đủ để xây dựng đầy đủ các phép toán: nạp/lưu bộ nhớ, số học & logic (`add`, `sub`, `xor`), nhảy có điều kiện (thao tác có điều kiện lên `RSP`) và lời gọi hệ thống — tức là đạt **tính đầy đủ Turing (Turing-complete)** mà không cần tiêm một byte mã nào mới.
:::

### 4.2.3. Giải phẫu Lý thuyết Ba Mô hình Tái sử dụng Mã Nâng cao trong *CTF Wiki*

Bên cạnh ROP cơ bản, *CTF Wiki* hệ thống hóa ba cơ chế học thuật nổi bật thể hiện cách siêu dữ liệu của trình biên dịch, trình liên kết động và nhân hệ điều hành từng tạo ra những "máy trạng thái phụ" ngoài ý muốn:

#### 1. `ret2csu` — Di sản Kiến trúc của Hàm Khởi tạo CRT `__libc_csu_init`
Trước phiên bản `glibc 2.34` (phát hành tháng 8/2021), mọi tệp thực thi ELF liên kết động bằng GCC trên x86-64 đều tự động gắn hàm **`__libc_csu_init`** từ tệp đối tượng `elf-init.o` nhằm duyệt qua mảng con trỏ khởi tạo `.init_array` trước khi vào `main()`. Cấu trúc hợp ngữ cố định của hàm này vô tình chứa một cặp khối lệnh đối xứng cực kỳ đặc biệt:

```nasm
; Khối gọi gián tiếp (Dispatcher block trong __libc_csu_init cũ):
loc_call:
    mov    rdx, r15            ; Hoặc r13 tùy phiên bản GCC — nạp đối số 3 (RDX)
    mov    rsi, r14            ; Nạp đối số 2 (RSI)
    mov    edi, r13d           ; Nạp 32-bit thấp đối số 1 (RDI — tự động xóa 0 phần 32-bit cao!)
    call   qword ptr [r12 + rbx*8] ; Gọi gián tiếp qua bảng con trỏ hàm
    add    rbx, 1
    cmp    rbx, rbp            ; Nếu rbx + 1 == rbp thì thoát vòng lặp rơi xuống khối pop bên dưới!
    jnz    short loc_call

; Khối epilogue (Register-loading block):
loc_pop:
    add    rsp, 8
    pop    rbx
    pop    rbp
    pop    r12
    pop    r13
    pop    r14
    pop    r15
    ret
```

Về mặt học thuật, `__libc_csu_init` trở thành "gadget vạn năng" (universal gadget) suốt hơn một thập kỷ bởi nó tồn tại đồng nhất trong hầu hết mọi nhị phân nhỏ (ngay cả khi chương trình không hề có lệnh `pop rdx; ret` nào), cho phép nạp đồng thời 3 thanh ghi đối số đầu tiên của System V AMD64 ABI (`EDI`, `RSI`, `RDX`) và thực hiện lời gọi gián tiếp thông qua con trỏ hàm hợp lệ (như một mục trong bảng GOT). Ràng buộc kiến trúc đáng chú ý duy nhất là lệnh `mov edi, r13d` chỉ nạp được 32 bit thấp của `RDI` (xóa 32 bit cao về 0), giới hạn tham số thứ nhất ở các địa chỉ nằm trong miền 4 GiB đầu tiên hoặc hằng số 32-bit.

#### 2. `ret2dlresolve` — Lỗ hổng Thiết kế của Liên kết Lười (Partial RELRO)
Như đã giải phẫu chi tiết ở Chương 1, khi một tệp ELF biên dịch dưới chế độ **No RELRO** hoặc **Partial RELRO**, trình liên kết động `ld-linux` duy trì cơ chế Lazy Binding thông qua `_dl_runtime_resolve(link_map, reloc_arg)` và hàm lõi `_dl_fixup()`.

Nguyên nhân gốc rễ lý thuyết của mô hình **`ret2dlresolve`** nằm ở **giả định tin cậy ngầm định (implicit trust assumption)** của `_dl_fixup()` đối với tham số `reloc_arg` và các bảng siêu dữ liệu:
- Hàm `_dl_fixup()` **không kiểm tra ranh giới trên (bounds check)** của `reloc_arg` so với kích thước thực của bảng `.rela.plt` (`DT_PLTRELSZ`), và cũng không kiểm tra xem chỉ số ký hiệu `ELF64_R_SYM(r_info)` có nằm trong giới hạn bảng `.dynsym` hợp lệ hay không.
- Nếu miền dữ liệu `.bss` có thể ghi được và luồng điều khiển chuyển vào `PLT[0]` với một giá trị `reloc_arg` lớn vượt ra ngoài ranh giới `.rela.plt` tới vùng nhớ kiểm soát được trong `.bss`, chuỗi phép cộng con trỏ trong `_dl_fixup()` sẽ vô tình đọc nhầm các cấu trúc giả lập `Elf64_Rela` (với `r_type == R_X86_64_JUMP_SLOT = 7`), `Elf64_Sym` và chuỗi tên ký hiệu trong `.bss`, rồi yêu cầu chính trình liên kết động `ld-linux` tự tra tìm địa chỉ bất kỳ hàm nào có trong `libc.so.6` mà **không cần bất kỳ bước rò rỉ địa chỉ `libc` (ASLR leak) nào trước đó**.
- Điểm cản trở kỹ thuật đặc thù trên x86-64 (được *CTF Wiki* phân tích sâu) là kiểm tra phiên bản ký hiệu `DT_VERSYM` (`vernum[sym_idx]` dễ truy cập vùng nhớ chưa ánh xạ gây `SIGSEGV` khi chỉ số `sym_idx` quá lớn) và nhu cầu không gian ngăn xếp rất lớn của `_dl_runtime_resolve_xsavec` (~`0x380`+ byte). Ở góc độ phòng thủ, chính lỗ hổng thiết kế này là động lực trực tiếp thúc đẩy ngành Linux chuyển sang **Full RELRO (`-z relro -z now`)** mặc định: khi tắt Lazy Binding, `GOT[1]` và `GOT[2]` không được điền và toàn bộ bề mặt `_dl_runtime_resolve` biến mất vĩnh viễn.

#### 3. Sigreturn-Oriented Programming (SROP) — Khung Trạng thái `ucontext_t` Không Trạng thái trên Ngăn xếp
Tại hội nghị IEEE Symposium on Security & Privacy (Oakland 2014), Erik Bosman và Herbert Bos (Vrije Universiteit Amsterdam) công bố bài báo đoạt giải *Best Student Paper*: **"Framing Signals — A Return to Portable Shellcode"**, giới thiệu **SROP**.

Bản chất học thuật của SROP bắt nguồn trực tiếp từ thiết kế **chuyển giao tín hiệu POSIX (Unix Signal Delivery)** trong nhân Linux:

```text
  [Tiến trình đang chạy ở Ring 3]
        │  Nhân gửi tín hiệu (vd: SIGINT, SIGALRM)
        ▼
  [Nhân Linux (Ring 0): setup_rt_frame()]
   1. Tạm dừng tiến trình
   2. Đẩy toàn bộ ngữ cảnh CPU (mọi thanh ghi RAX..R15, RIP, RSP, EFLAGS, CS/GS/FS, FP/SSE)
      thành cấu trúc `struct ucontext` (Signal Frame ~248 byte trên x86-64) LÊN NGĂN XẾP NGƯỜI DÙNG!
   3. Đặt địa chỉ trả về của Signal Handler trỏ tới trampoline gọi `rt_sigreturn` (syscall #15 trên x86-64)
        │
        ▼
  [Signal Handler chạy ở Ring 3] ──► kết thúc bằng `ret`
        │
        ▼
  [Lời gọi hệ thống sys_rt_sigreturn (syscall #15 trên x86-64 / #119 trên x86-32)]
   Nhân đọc ngược cấu trúc `ucontext` / `sigcontext` TỪ NGĂN XẾP NGƯỜI DÙNG (Ring 3)
   và nạp đồng loạt TOÀN BỘ giá trị thanh ghi CPU (kể cả RIP và RSP) từ khung đó!
```

Hai đặc tính kiến trúc của cơ chế tín hiệu Unix truyền thống tạo ra lỗ hổng nguyên lý cho SROP:
1. **Signal Frame nằm trong không gian địa chỉ khả ghi của tiến trình người dùng (User-Space Stack)** thay vì được nhân giữ bí mật trong vùng nhớ Ring 0.
2. **Nhân hệ điều hành xử lý `rt_sigreturn` hoàn toàn không trạng thái (*stateless / kernel-agnostic*)**: nhân không lưu danh sách hay mã xác thực mật mã (MAC) để đối chiếu xem liệu trước đó nhân có thực sự từng gửi một tín hiệu nào cho tiến trình và tạo ra đúng khung `ucontext_t` đó hay không.

Hệ quả lý thuyết cực kỳ mạnh mẽ: chỉ cần khả năng kiểm soát nội dung ngăn xếp và kích hoạt lời gọi hệ thống **`rt_sigreturn`** (số hiệu `15` trên x86-64, hoặc `119` trên x86-32), toàn bộ **20+ thanh ghi phần cứng CPU** (`RDI`, `RSI`, `RDX`, `RAX`, `RCX`, `R8–R15`, `RSP`, `RIP`, `EFLAGS`, `CS=0x33`) có thể được thiết lập đồng loạt trong đúng **một lời gọi duy nhất** mà gần như không phụ thuộc vào mật độ gadget của tệp nhị phân. Đặc biệt, nếu kết hợp một đoạn `syscall; ret` với việc điều chỉnh `RSP` trỏ sang khung `ucontext_t` kế tiếp, các khung tín hiệu có thể xâu chuỗi liên tiếp tạo thành một máy tính hướng tín hiệu hoàn chỉnh (từng là lý do Bosman & Bos nhấn mạnh rủi ro của các địa chỉ cố định như `[vsyscall]` trên nhân Linux cũ trước 3.3, dẫn đến việc loại bỏ hoặc chuyển `[vsyscall]` sang chế độ *emulate-only* / *none*).

---

## 4.3. Hệ thống Phòng thủ Đa tầng: Từ Phần mềm Trình biên dịch đến Phần cứng CPU

Để chống lại toàn bộ phổ lỗ hổng ngăn xếp và tái sử dụng mã đã phân tích ở trên, kiến trúc bảo mật hiện đại không dựa vào một bức tường đơn lẻ mà xây dựng chiến lược **Phòng thủ Theo Chiều sâu (Defense-in-Depth)** kết hợp bốn tầng: trình biên dịch, trình liên kết/nạp, nhân hệ điều hành và phần cứng bộ xử lý.

### 4.3.1. Stack Canary (Stack Smashing Protector — SSP / Windows `/GS`)

Được trình biên dịch chèn tự động qua cờ `-fstack-protector-strong` (mặc định trên hầu hết distro Linux) hoặc `-fstack-protector-all`, **Stack Canary** đặt một giá trị bí mật ngẫu nhiên 64-bit giữa vùng biến cục bộ và cặp `(Saved RBP, Saved RIP)`.

- **Khởi tạo mật mã**: Trong hàm `security_init()` của `ld-linux`/`libc`, 8 byte entropy lấy từ **`AT_RANDOM`** do nhân cung cấp được xử lý qua `_dl_setup_stack_chk_guard()` — cố tình đặt **byte thấp nhất bằng `0x00`** (null terminator) để ngăn các hàm đọc/in chuỗi kết thúc bằng null vô tình làm lộ giá trị Canary. Giá trị gốc được lưu trong khối quản lý luồng TLS `tcbhead_t.stack_guard` tại địa chỉ `fs:0x28` (x86-64) hoặc `gs:0x14` (x86-32).
- **Cơ chế chèn và kiểm chứng**:
  ```nasm
  ; Prologue (đầu hàm):
  mov    rax, qword ptr fs:[0x28]
  mov    qword ptr [rbp - 0x8], rax
  ; ... Thân hàm ...
  ; Epilogue (ngay trước leave; ret):
  mov    rax, qword ptr [rbp - 0x8]
  sub    rax, qword ptr fs:[0x28]      ; Hoặc xor rax, qword ptr fs:[0x28]
  je     .ok_return
  call   __stack_chk_fail@plt          ; Dừng ngay tiến trình bằng SIGABRT!
  ```
- **Giới hạn lý thuyết của Stack Canary** (được tổng kết trong `mitigation/canary.md` của *CTF Wiki*):
  1. **Chỉ phát hiện ghi đè tuần tự (sequential overwrite)**: Không ngăn được lỗi ghi tùy ý có chỉ số (arbitrary index write `arr[idx] = val`) nhảy cóc thẳng qua ô Canary để sửa trực tiếp `Saved RIP`, cũng không bảo vệ con trỏ hàm nằm trong chính cấu trúc biến cục bộ ở phía thấp hơn Canary.
  2. **Rò rỉ thông tin (Information Disclosure)**: Nếu tồn tại lỗ hổng đọc ngoài biên hoặc lỗi chuỗi định dạng (*format string*) làm lộ giá trị Canary đang nằm trên ngăn xếp, tuyến phòng thủ Canary mất tác dụng cho phiên chạy đó.
  3. **Bất biến Canary qua `fork()`**: Vì lời gọi hệ thống `fork()` nhân bản nguyên trạng không gian bộ nhớ tiến trình cha sang tiến trình con, các mô hình máy chủ đa tiến trình dùng `fork()` giữ nguyên cùng một giá trị Canary cho mọi worker, làm giảm độ an toàn trước kịch bản dò từng byte nếu không dùng `execve()` hay cơ chế tái ngẫu nhiên hóa.
  4. **Ghi đè bản sao gốc trong TLS**: Ở các luồng con (`pthread`), vùng TLS `tcbhead_t` đôi khi nằm ở ngay vùng địa chỉ cao hơn ngăn xếp của chính luồng đó; một lỗi tràn cực lớn (hàng KiB) nếu không chạm trang bảo vệ (*guard page*) về lý thuyết có thể ghi đè đồng thời cả bản sao trên ngăn xếp lẫn bản gốc tại `fs:0x28`.

### 4.3.2. NX / DEP ($W \oplus X$), ASLR / PIE & Full RELRO

1. **NX (*No-eXecute*) / DEP (*Data Execution Prevention*)**:
   Dựa trên bit số 63 (**XD / NX bit**) trong mục bảng trang (Page Table Entry — PTE) của phần cứng MMU x86-64 (và các bit `UXN`/`PXN` trên ARM64). Mọi trang dữ liệu (`[stack]`, `[heap]`, `.data`, `.bss`) đều được đặt bit NX = 1, buộc thực thi chính sách **$W \oplus X$ (Write XOR Execute)**: một trang bộ nhớ không bao giờ đồng thời có quyền ghi và quyền thực thi. Bất kỳ nỗ lực nạp lệnh từ trang có NX = 1 nào đều kích hoạt lỗi trang phần cứng `#PF` và nhân gửi ngay `SIGSEGV`.
2. **ASLR (*Address Space Layout Randomization*) & PIE (*Position-Independent Executable*)**:
   ASLR (cấu hình qua `/proc/sys/kernel/randomize_va_space`: `0` = tắt, `1` = ngẫu nhiên hóa stack/mmap/vdso/PIE, `2` = thêm ngẫu nhiên hóa `[heap]`) khiến địa chỉ nền của từng phân vùng thay đổi mỗi lần `execve()`. Trên Linux x86-64 mặc định, entropy của `mmap`/`libc` và `PIE` thường đạt **28 bit** (có thể nâng lên tới 32 bit qua `vm.mmap_rnd_bits`, và lên đến 40+ bit với phân trang 5 mức LA57), còn ngăn xếp đạt ~30 bit.
   *Điều kiện bắt buộc*: ASLR chỉ phát huy trọn vẹn tác dụng khi tệp thực thi được biên dịch kèm **`-fPIE -pie`** (nếu không có PIE, phân đoạn `.text` và `.got` vẫn đứng cố định tại `0x400000`, để lại nguồn gadget cố định không cần rò rỉ địa chỉ). Tuy nhiên, ASLR bản chất là **phòng thủ xác suất dựa trên bí mật địa chỉ**: chỉ một lỗ hổng rò rỉ con trỏ đơn lẻ (Information Leak) là đủ để tính ra địa chỉ nền thực tế bằng hiệu số cố định bên trong cùng một module.
3. **Full RELRO (`-z relro -z now`)**:
   Như đã phân tích ở Chương 1, triệt tiêu hoàn toàn bề mặt tấn công ghi đè `.dynamic`, `.init_array`, `.fini_array`, `.got` và `.got.plt`, đồng thời loại bỏ cơ chế Lazy Binding (`_dl_runtime_resolve`) giúp vô hiệu hóa triệt để `ret2dlresolve` và kịch bản chiếm đoạt `__stack_chk_fail@got`.

### 4.3.3. Tính Toàn vẹn Luồng Điều khiển (Control-Flow Integrity — CFI)

Để khắc phục hạn chế cố hữu của ASLR (dễ sụp đổ trước một lỗi rò rỉ bộ nhớ) và NX (bất lực trước tái sử dụng mã ROP/JOP/COP), Martín Abadi và cộng sự (ACM CCS 2005) đề xuất khung lý thuyết **Control-Flow Integrity (CFI)**: trước khi thực thi bất kỳ nhánh chuyển điều khiển gián tiếp nào, hệ thống phải kiểm chứng rằng địa chỉ đích thực tế nằm trong **tập đích hợp lệ đã được tính toán trước từ Đồ thị Luồng Điều khiển (CFG) của chương trình gốc**.

CFI được phân tách chặt chẽ thành hai nửa đối xứng theo bản chất nhánh nhảy:

- **CFI Cạnh Xuôi (*Forward-Edge CFI*)**: Bảo vệ các lệnh **`call reg/mem`** (gọi qua con trỏ hàm C hoặc gọi phương thức ảo C++ `vtable`) và **`jmp reg/mem`** (bảng nhảy `switch`).
  - *Triển khai phần mềm hiện đại*: **Clang CFI (`-fsanitize=cfi`)** và **Linux Kernel KCFI** kiểm tra kiểu chữ ký hàm chính xác (*Fine-Grained Type-Based CFI* — mã băm kiểu đặt ngay trước điểm vào hàm đích) trước khi gọi gián tiếp; trên Windows là **Control Flow Guard (CFG)** (kiểm tra địa chỉ đích có thuộc bitmap các điểm vào hàm hợp lệ hay không) và bản nâng cấp chi tiết hơn **eXtended Flow Guard (XFG)** (đối chiếu thêm mã băm 55-bit của chữ ký hàm).
- **CFI Cạnh Ngược (*Backward-Edge CFI*)**: Bảo vệ lệnh **`ret`**. Điểm khó lý thuyết của Backward-Edge CFI là một hàm tiện ích (như `memcpy` hoặc `printf`) có thể được gọi từ hàng trăm vị trí khác nhau trong chương trình — nếu chỉ kiểm tra đích trả về thuộc tập *tất cả các điểm gọi có thể có* (Coarse-Grained), kẻ tấn công vẫn có thể nhảy sang một điểm gọi hợp lệ khác gây sai lệch ngữ cảnh. Do đó, giải pháp tối ưu duy nhất cho Backward-Edge CFI là **Ngăn xếp Bóng (Shadow Stack)** bảo toàn chính xác thứ tự LIFO của từng lệnh `call`/`ret` — dẫn thẳng tới thế hệ phần cứng bảo mật CPU hiện đại.

### 4.3.4. Phòng thủ Phần cứng Thế hệ Mới: Intel CET & ARM64 PAC/BTI

Các cơ chế kiểm tra CFI thuần phần mềm thường gánh chi phí hiệu năng từ 5–20% và bản thân vùng nhớ Shadow Stack phần mềm vẫn có rủi ro bị lộ địa chỉ. Để giải quyết triệt để ở mức silicon, cả hai kiến trúc bộ xử lý thống trị thế giới (x86-64 và ARM64) đều đã tích hợp cơ chế bảo vệ luồng điều khiển trực tiếp vào phần cứng CPU:

#### 1. Intel CET (*Control-Flow Enforcement Technology* — hỗ trợ từ Intel Tiger Lake / AMD Zen 3 trở lên)
Intel CET tích hợp song song hai mô-đun phần cứng tách biệt bảo vệ cả hai cạnh của đồ thị CFG:

```text
  Ngăn xếp Dữ liệu Thường (RW-)               Ngăn xếp Bóng Phần cứng — Shadow Stack (SHSTK)
  (Ứng dụng đọc/ghi tự do)                    (Trang đặc biệt: cấm ghi bằng mọi lệnh MOV thường!)
  ┌──────────────────────────┐                ┌──────────────────────────┐
  │ Saved RIP (CÓ THỂ bị tràn│                │ Saved RIP (Bản sao bất   │  <── SSP (Shadow Stack Pointer)
  │  ghi đè nếu có lỗ hổng)  │                │  biến do phần cứng ghi!) │      (Chỉ CPU được sửa qua CALL/RET)
  └─────────────┬────────────┘                └─────────────┬────────────┘
                │                                           │
                └──────────────► Lệnh `RET` ◄───────────────┘
                                     │
                         So sánh phần cứng 64-bit:
                         [RSP] == [SSP] ?
                          ├── BẰNG NHAU ──► Tiếp tục thực thi bình thường
                          └── KHÁC NHAU ──► Kích hoạt ngay ngoại lệ phần cứng #CP (Control Protection -> SIGSEGV)!
```

- **`SHSTK` (Hardware Shadow Stack — Bảo vệ Cạnh Ngược)**:
  CPU duy trì một con trỏ ngăn xếp bóng riêng (**`SSP`**) trỏ tới vùng trang bộ nhớ được đánh dấu thuộc tính đặc biệt trong bảng trang (Read-Only đối với lệnh ghi thường `mov`/`stos`, chỉ cho phép các lệnh đặc thù như `call`, `ret`, `wrss` ghi vào). Khi chạy `call`, phần cứng **đồng thời** đẩy địa chỉ trả về lên cả ngăn xếp thường (`RSP`) lẫn ngăn xếp bóng (`SSP`). Khi chạy `ret`, phần cứng lấy cả hai giá trị và **so sánh trực tiếp trong silicon**: nếu phát hiện bất kỳ sai lệch nào (dù chỉ 1 bit do tràn bộ đệm hay Stack Pivot đánh tráo địa chỉ trả về), CPU lập tức phát ngoại lệ phần cứng **`#CP` (Control Protection Exception)** mà không bao giờ nhảy tới địa chỉ bị giả mạo! Cơ chế này **chấm dứt hoàn toàn ROP cổ điển và SROP giả mạo địa chỉ trả về** (vì nhân Linux cũng đồng bộ hóa khung Shadow Stack trong `rt_sigreturn` thông qua *Shadow Stack Restore Token*).
- **`IBT` (Indirect Branch Tracking — Bảo vệ Cạnh Xuôi)**:
  CPU bổ sung một máy trạng thái phần cứng theo dõi các lệnh nhảy/gọi gián tiếp (`call rax`, `jmp [rax]`). Sau bất kỳ lệnh nhảy gián tiếp nào, CPU chuyển sang trạng thái `WAIT_FOR_ENDBRANCH`: lệnh đầu tiên tại địa chỉ đích **bắt buộc phải là lệnh đánh dấu hợp lệ `endbr64`** (opcode `F3 0F 1E FA`, vốn là `nop` trên CPU cũ để tương thích ngược). Nếu nhảy vào giữa một hàm hoặc vào một gadget lệch pha (unintended gadget) không bắt đầu bằng `endbr64`, CPU lập tức bắn ngoại lệ **`#CP`**! Điều này loại bỏ tới >98% lượng gadget JOP/COP trong mọi tệp nhị phân.

#### 2. ARM64 PAC (*Pointer Authentication Code*) & BTI (*Branch Target Identification*)
Kiến trúc **ARMv8.3-A / ARMv9** (ứng dụng đại trà trên Apple Silicon M-series/A-series, máy chủ AWS Graviton, Qualcomm Snapdragon và nhân Linux/Android ARM64) tiếp cận bài toán bảo toàn con trỏ theo hướng **mật mã hóa trực tiếp trên thanh ghi 64-bit**:

- **Cơ chế PAC (`PACIASP` / `AUTIASP`)**: Vì địa chỉ ảo 64-bit thực tế chỉ sử dụng 48 bit (hoặc 39–52 bit), các bit cao dư thừa (từ bit 48 đến bit 63, trừ byte TBI) được phần cứng tận dụng để nhúng một **mã xác thực mật mã ngắn (PAC — dài từ 7 đến 24 bit)** tính bằng thuật toán mã khối nhẹ **QARMA** (hoặc QARMA3) dựa trên ba đầu vào: (1) giá trị con trỏ gốc, (2) khóa bí mật 128-bit lưu trong thanh ghi đặc quyền Ring 1/EL1 (tiến trình người dùng không bao giờ đọc được), và (3) một **ngữ cảnh đa dạng hóa (*modifier / salt*)** — đối với địa chỉ trả về `LR` (`X30`), ngữ cảnh chính là giá trị con trỏ ngăn xếp **`SP`** hiện tại!
  ```nasm
  ; Prologue hàm ARM64 bật -mbranch-protection=standard:
  bti    c              ; Đánh dấu điểm vào hợp lệ cho lời gọi gián tiếp (BTI)
  paciasp               ; Ký mật mã thanh ghi địa chỉ trả về X30 (LR) bằng khóa APIA + ngữ cảnh SP!
  stp    x29, x30, [sp, #-16]!
  ; ... Thân hàm ...
  ldp    x29, x30, [sp], #16
  autiasp               ; Xác thực mã PAC trong X30 bằng khóa APIA + SP hiện tại!
                        ; Nếu X30 bị ghi đè trên ngăn xếp -> phần cứng làm HỎNG bit cao (poisoning)
                        ; hoặc bắn lỗi ngay lập tức (FPAC trên ARMv8.6+) khi thực thi `ret`!
  ret
  ```
- **Chống cả Tấn công Chuyển ghép Con trỏ (*Pointer Substitution*)**: Nhờ đưa `SP` vào làm *modifier*, một con trỏ trả về đã ký ở khung ngăn xếp này sẽ không thể tái sử dụng hợp lệ ở một khung ngăn xếp khác có giá trị `SP` khác — mang lại mức độ bảo vệ tương đương Shadow Stack mà **không cần tốn thêm trang bộ nhớ phụ nào**.
- **ARM64 BTI (*Branch Target Identification*, ARMv8.5-A)**: Tương đương trực tiếp với Intel CET IBT, yêu cầu mọi đích của lệnh `blr` (gọi gián tiếp) phải bắt đầu bằng `bti c`, và đích của `br` (nhảy gián tiếp) phải bắt đầu bằng `bti j` hoặc `bti jc`.

---

### Bảng Đối chiếu Toàn diện Các Mô hình Tấn công Ngăn xếp vs Hệ Phòng thủ Hiện đại

| Cơ chế / Mô hình Lý thuyết | Điều kiện Tiền đề Gốc | Bị Chặn hoặc Vô hiệu hóa bởi |
| :--- | :--- | :--- |
| **Tiêm mã Ngăn xếp (Code Injection)** | Ngăn xếp mang quyền `RWX` | **NX / DEP ($W \oplus X$)** chặn 100% ở tầng MMU |
| **Ghi đè Địa chỉ Trả về Trực tiếp** | Tràn bộ đệm tuần tự tới `Saved RIP` | **Stack Canary** (chặn tràn tuần tự), **Intel CET SHSTK**, **ARM64 PAC** |
| **Return-to-libc / ROP Cổ điển** | Biết địa chỉ thư viện + sửa được `Saved RIP` | **ASLR + PIE** (ẩn địa chỉ), **Intel CET SHSTK** & **ARM64 PAC** (chặn 100% sửa `ret`) |
| **JOP / COP (Nhảy/Gọi Gián tiếp)** | Kiểm soát con trỏ hàm / `vtable` + gadget | **Fine-Grained CFI (Clang CFI/XFG)**, **Intel CET IBT (`endbr64`)**, **ARM64 BTI** |
| **`ret2csu`** | Tệp nhị phân chứa `__libc_csu_init` | **glibc 2.34+** (loại bỏ hoàn toàn hàm này khỏi CRT), **ASLR/PIE**, **CET SHSTK/IBT** |
| **`ret2dlresolve`** | No RELRO hoặc Partial RELRO (Lazy Binding) | **Full RELRO (`-z relro -z now`)** vô hiệu hóa 100% |
| **SROP (`rt_sigreturn`)** | Kiểm soát `RSP`/`RAX=15` + địa chỉ `syscall` | **ASLR/PIE**, **Shadow Stack Token check (Linux CET)**, **seccomp** lọc syscall |

:::concept Giải nghĩa Kỹ thuật: Sự Bất đối xứng giữa Bảo vệ Tĩnh/Xác suất và Bảo vệ Tính Toàn vẹn Phần cứng
Một bài học hệ thống sâu sắc rút ra từ bảng đối chiếu trên là ranh giới giữa hai thế hệ phòng thủ:
- **Thế hệ 1 (Phòng thủ Xác suất & Cấm Thực thi Dữ liệu — NX, ASLR, Stack Canary)**: Không ngăn được việc dữ liệu bị ghi đè hay các đoạn mã hợp lệ bị tái sử dụng; chúng dựa vào việc *giữ bí mật* (bí mật địa chỉ ASLR, bí mật 64-bit Canary). Vì thế, chỉ cần tồn tại thêm một lỗi **rò rỉ bộ nhớ (Information Leak)**, lớp phòng thủ xác suất có thể bị vô hiệu hóa theo chuỗi nhiều bước.
- **Thế hệ 2 (Phòng thủ Tính Toàn vẹn Cấu trúc & Phần cứng — Full RELRO, CFI, Intel CET SHSTK/IBT, ARM64 PAC/BTI)**: Chuyển bài toán từ *"giấu bí mật"* sang *"cưỡng chế bất biến kiến trúc trong silicon"*. Ngay cả khi biết trước 100% bản đồ địa chỉ bộ nhớ (không có ASLR) và có lỗi tràn ngăn xếp, phần cứng Shadow Stack vẫn phát hiện ngay sự sai lệch giữa `[RSP]` và `[SSP]` khi thực thi `ret`, còn `IBT`/`BTI` từ chối mọi lệnh nhảy vào giữa hàm. Đó là lý do cuộc nghiên cứu bảo mật hiện đại đã dịch chuyển trọng tâm sang **tấn công hướng dữ liệu (Data-Only Attacks)** không làm sai lệch luồng điều khiển và các ngôn ngữ an toàn bộ nhớ (Memory-Safe Languages như Rust).
:::

---

:::modern2026 Đánh giá năm 2026: Tác động của `glibc 2.34+` Loại bỏ `__libc_csu_init`, Full RELRO Mặc định & Intel CET / ARM64 PAC | status=obsolete
Phần lớn các kỹ thuật khai thác ngăn xếp kinh điển được mô tả trong *CTF Wiki* giai đoạn 2014–2020 (đặc biệt là **`ret2csu`**, **`ret2dlresolve`**, **ROP thuần túy trên ngăn xếp không bảo vệ** và **tấn công ghi đè GOT của `__stack_chk_fail`**) đã trở nên **lỗi thời (`obsolete`) trên các hệ thống Linux và ARM64 tiêu chuẩn năm 2026** do bốn thay đổi kiến trúc mang tính triệt để:

1. **`glibc 2.34+` (từ Ubuntu 22.04/24.04/26.04, Debian 12+, Fedora 35+) Xóa sổ hoàn toàn `__libc_csu_init`**:
   Kể từ `glibc 2.34`, logic duyệt mảng khởi tạo `.init_array` được chuyển hẳn vào bên trong `libc.so.6` (`__libc_start_main` tự đọc `PT_DYNAMIC`), loại bỏ vĩnh viễn cặp hàm `__libc_csu_init` và `__libc_csu_fini` khỏi mọi tệp thực thi mới biên dịch. Kỹ thuật **`ret2csu`** vì thế **không còn tồn tại bề mặt mã máy** trên mọi bản phân phối Linux hiện đại.
2. **Full RELRO (`-z relro -z now`) + PIE + `-fstack-protector-strong` + `_FORTIFY_SOURCE=3` là Mặc định Hệ thống**:
   Mọi gói phần mềm sản xuất trên distro Linux 2026 đều khóa cứng bảng `.got`/`.got.plt` ở quyền `R--` ngay lúc khởi động và dùng `_FORTIFY_SOURCE=3` (kiểm tra động kích thước bộ đệm ngay tại thời điểm chạy bằng `__builtin_dynamic_object_size` cho các hàm `memcpy`/`strcpy`/`snprintf`). Hệ quả là **`ret2dlresolve`** và mọi kịch bản ghi đè GOT (kể cả `__stack_chk_fail@got`) đều bị vô hiệu hóa hoàn toàn.
3. **Phổ cập Phần cứng Intel CET (`SHSTK` + `IBT`) và ARM64 `PAC`/`BTI` trên Nhân Linux 6.6+ & Windows 11**:
   Nhân Linux từ bản 6.6 trở đi đã hỗ trợ chính thức **User-Space Shadow Stack (`CONFIG_X86_USER_SHADOW_STACK`)** và `glibc 2.39+` tự động kích hoạt Shadow Stack cho tiến trình thông qua `arch_prctl(ARCH_SHSTK_ENABLE)` khi tệp ELF có nhãn `GNU_PROPERTY_X86_FEATURE_1_SHSTK` (sinh tự động bằng `-fcf-protection=full`, bật mặc định trên Ubuntu/Fedora/RHEL). Kết hợp cùng **ARM64 PAC/BTI** (bật mặc định trên iOS, macOS Apple Silicon, Android flagship và máy chủ ARM64 với `-mbranch-protection=standard`), các mô hình ROP cạnh ngược cổ điển và SROP trên ngăn xếp đều bị phần cứng chặn đứng ngay tại chỉ thị `ret` hoặc `rt_sigreturn`.
4. **Hàm ý Nghiên cứu Học thuật năm 2026**:
   Nghiên cứu sâu về ROP, `ret2csu`, `ret2dlresolve` và SROP ngày nay không nhằm tái hiện trên các hệ thống đã gia cố, mà mang ba giá trị học thuật bất biến: (1) hiểu nguyên nhân gốc rễ để kiểm toán thiết bị nhúng/IoT kế thừa (nơi phần cứng cũ thiếu CET/PAC và firmware vẫn chạy thư viện cũ), (2) nhận thức đúng giới hạn của từng lớp phòng thủ khi thiết kế kiến trúc hệ thống an toàn, và (3) làm nền tảng chuyển tiếp sang nghiên cứu các mối đe dọa thế hệ mới như **Memory Corruption không sai lệch luồng điều khiển (Data-Only Attacks)**, **an toàn trình cấp phát Heap (`ptmalloc2`/`tcache`)** và **di cư sang ngôn ngữ an toàn bộ nhớ (Rust/CHERI hardware capabilities)**.
:::

---

## 4.4. Tổng kết Chương 4

Bốn chương đầu tiên của bộ chuyên khảo đã thiết lập một trục kiến thức liên thông từ thấp lên cao của Khoa học Bảo mật Nhị phân:
- **Chương 1** giải phẫu cấu trúc tĩnh và động của tệp nhị phân **ELF64 / PE32+**, trình liên kết động `ld-linux` và không gian địa chỉ ảo tiến trình.
- **Chương 2** trang bị phương pháp luận **dịch ngược tĩnh/động**, nhận diện mật mã, giải gói `OEP`/`IAT`, khử làm rối OLLVM/MBA/VM và phân tích cơ chế chống gỡ lỗi.
- **Chương 3** nâng tầm phân tích lên tự động hóa bằng **thực thi tượng trưng (`angr`)**, **bộ giải SMT (`Z3`)**, **mô phỏng đa kiến trúc (`Unicorn`/`Qiling`)** và **can thiệp động (`Frida`/`Pin`/`DynamoRIO`)**.
- **Chương 4** hoàn thiện bức tranh lý thuyết về **ngăn xếp lời gọi hàm x86-64**, nguyên nhân gốc rễ của vi phạm an toàn bộ nhớ không gian, bản chất lý thuyết của các mô hình tái sử dụng mã (**ROP, `ret2csu`, `ret2dlresolve`, SROP**) và giải thích trọn vẹn kiến trúc của hệ thống phòng thủ phần mềm — phần cứng năm 2026 (**Canary, NX, ASLR/PIE, Full RELRO, CFI, Intel CET và ARM64 PAC/BTI**).
