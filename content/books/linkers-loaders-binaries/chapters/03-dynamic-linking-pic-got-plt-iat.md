# Chương 3: Liên kết Động, PIC, GOT/PLT, RELRO & Bảng Nhập/Xuất PE (IAT/EAT)

Nếu mọi chương trình trên máy tính đều liên kết tĩnh (*Static Linking*), chỉ cần 100 tiến trình Linux cùng chạy (từ `bash`, `sshd`, `nginx` tới `python3`), mỗi tiến trình lại ôm riêng một bản sao thư viện chuẩn `libc` và `libssl` trong RAM, hệ thống sẽ lãng phí hàng trăm megabyte bộ nhớ vật lý chỉ để chứa những trang mã giống hệt nhau — và mỗi khi có bản vá bảo mật khẩn cấp cho OpenSSL, quản trị viên phải biên dịch lại toàn bộ ứng dụng trên máy chủ. **Liên kết động (Dynamic Linking)** ra đời để giải quyết triệt để bài toán đó: giữ mã thư viện chia sẻ (`.so` trên Linux, `.dll` trên Windows, `.dylib` trên macOS) tách rời trên đĩa, chỉ ánh xạ **một bản sao trang vật lý duy nhất** vào RAM rồi chia sẻ qua bảng trang cho hàng trăm tiến trình cùng dùng chung.

Nhưng chia sẻ chung một bản mã máy không đơn giản như phép nối dây thông thường. Tiến trình A có thể nạp `libcrypto.so` vào địa chỉ ảo `0x7f1000000000`, còn Tiến trình B (vì đã dùng mất vùng địa chỉ đó hoặc vì ASLR) lại nạp chính thư viện đó vào `0x7f8400000000`. Làm thế nào cùng một chuỗi byte mã máy trong `.text` của `libcrypto.so` lại chạy chính xác ở hai địa chỉ hoàn toàn khác nhau mà **không được phép sửa đổi bất kỳ byte nào bên trong trang `.text`**? Câu trả lời là nghệ thuật tách rời dữ liệu khỏi mã lệnh mang tên **PIC, GOT, PLT** (và mô hình tương ứng **IAT / EAT** trên Windows PE).

---

## 1. Tại sao Địa chỉ Cố định & Text Relocation Thất bại? Vai trò của PIC

### Lớp 1 — Bài toán & Trực giác thực tế

Hãy thử tưởng tượng hai giải pháp ngây thơ khi thiết kế thư viện chia sẻ:
1. **Giải pháp 1 — Cấp phát địa chỉ cố định toàn hệ thống:** Quy định trước rằng `libc.so` luôn nạp ở `0x70000000`, `libm.so` luôn ở `0x71000000`. Cách này sụp đổ ngay lập tức khi hệ sinh thái có hàng chục nghìn thư viện: sớm muộn hai thư viện bên thứ ba sẽ đăng ký đè lên cùng một dải địa chỉ, và hơn thế nữa nó giết chết hoàn toàn cơ chế bảo mật **ASLR**!
2. **Giải pháp 2 — Load-time Relocation (Text Relocation):** Cho phép nạp `.so` ở bất kỳ địa chỉ nào, lúc nạp thì bộ nạp hệ điều hành trực tiếp sửa các địa chỉ tuyệt đối bên trong vùng mã `.text` của `.so` theo đúng nền mới. Giải pháp này dẫn tới **thảm họa Copy-on-Write (COW)**: ngay khoảnh khắc trình nạp ghi đè 4 byte vào trang mã `.text` của `libc.so` cho Tiến trình A, nhân OS buộc phải đánh dấu trang đó là *bẩn (dirty)*, sao chép ra một bản trang RAM vật lý riêng chỉ thuộc về Tiến trình A (đồng thời buộc vùng mã phải mở quyền ghi `W` — phá vỡ bất biến bảo mật `W^X`)! Thế là mục tiêu chia sẻ RAM của thư viện động bị phá sản hoàn toàn.

### Lớp 2 — Giải phẫu PIC (Position-Independent Code) & Bất biến Độ lệch Trang

Cơ chế **Mã Độc lập Vị trí (`-fPIC`)** khai thác một tính chất hình học đơn giản nhưng cực kỳ mạnh mẽ của kiến trúc ELF/Mach-O: **dù cả thư viện `.so` bị hệ điều hành đẩy tới bất kỳ địa chỉ nền `load_bias` nào trong RAM, khoảng cách tương đối giữa phân đoạn mã `.text` (`R-X`) và phân đoạn dữ liệu `.got` (`RW-`) của chính thư viện đó luôn là một hằng số cố định được khóa chết từ lúc liên kết!**

```text
  Tiến trình A (libc @ 0x7f10_0000_0000)         Tiến trình B (libc @ 0x7f84_0000_0000)
 ┌──────────────────────────────────────┐       ┌──────────────────────────────────────┐
 │ .text (R-X): dùng chung CÙNG 1 trang │◄─────►│ .text (R-X): dùng chung CÙNG 1 trang │
 │   0x...01120: mov rax, [rip + 0x2ed9]│  RAM  │   0x...01120: mov rax, [rip + 0x2ed9]│
 │   (Khoảng cách Δ = 0x2EE0 BẤT BIẾN!) │ Vật lý│   (Khoảng cách Δ = 0x2EE0 BẤT BIẾN!) │
 └──────────────────┬───────────────────┘       └──────────────────┬───────────────────┘
                    │ + 0x2EE0                                     │ + 0x2EE0
                    ▼                                              ▼
 ┌──────────────────────────────────────┐       ┌──────────────────────────────────────┐
 │ .got (RW-): Trang RIÊNG của Process A│       │ .got (RW-): Trang RIÊNG của Process B│
 │   Slot 0x...04000 = 0x7f10_0000_5100 │       │   Slot 0x...04000 = 0x7f84_0000_5100 │
 └──────────────────────────────────────┘       └──────────────────────────────────────┘
```

Nhờ bất biến khoảng cách $\Delta$ này:
- Mọi lệnh nhảy nội bộ hay đọc hằng số `.rodata` bên trong thư viện chỉ cần dùng địa chỉ tương đối theo bộ đếm lệnh (**`RIP-relative`** trên x86-64, **`auipc`** trên RISC-V, **`adrp`** trên ARM64). Trang `.text` hoàn toàn sạch sẽ (`0` bản ghi sửa mã), giữ nguyên quyền **`R-X`**, chia sẻ 100% giữa mọi tiến trình.
- Mọi địa chỉ tuyệt đối cần biến đổi theo từng tiến trình (con trỏ tới biến toàn cục ngoại lai hoặc hàm thư viện khác) được đẩy toàn bộ ra một bảng bảng dữ liệu riêng tư có quyền ghi là **`.got` (Global Offset Table)**. Mỗi tiến trình chỉ tốn vài trang RAM riêng cho phần `.got` và `.data` của riêng mình mà vẫn dùng chung hàng megabyte `.text`!

Nếu trong một chương trình hay thư viện không biên dịch với `-fPIC` (chẳng hạn mã assembly viết tay chứa địa chỉ tuyệt đối trong `.text`), Linker sẽ ghi thẻ **`DT_TEXTREL`** trong `.dynamic` (và cờ cảnh báo `--warn-shared-textrel`) — điều bị cấm tuyệt đối trên Android, SELinux và các hệ thống bảo mật chuẩn 2026.

---

## 2. Cơ chế GOT & PLT: Truy cập Biến vs Gọi Hàm Ngoại lai & Lazy Binding

### Lớp 1 — Bài toán & Trực giác thực tế

Một tệp nhị phân thực thi có thể gọi tới hàng nghìn hàm từ các thư viện động khác nhau (`libc`, `libpthread`, `libstdc++`, `libssl`...), nhưng trong một phiên chạy ngắn (ví dụ chạy `ls` hoặc một kịch bản CLI), chương trình thực tế chỉ chạm tới khoảng 5%–10% số hàm đó. Nếu trình nạp động (`ld-linux.so`) phải duyệt chuỗi tên, băm tìm từng hàm trong hàng chục thư viện trước khi chạy dòng đầu tiên của `main()`, thời gian khởi động ứng dụng sẽ chậm đi đáng kể.

Để khắc phục, ELF thiết kế mô hình **Trì hoãn Gắn kết (*Lazy Binding*, cờ `RTLD_LAZY`)** dựa trên cặp cấu trúc phối hợp nhịp nhàng: **GOT (`.got` / `.got.plt`)** đóng vai trò *danh bạ lưu kết quả*, còn **PLT (`.plt` / `.plt.sec` — *Procedure Linkage Table*)** đóng vai trò *bệ phóng chuyển hướng*.

### Lớp 2 — Giải phẫu Luồng Chạy `PLT → GOT → _dl_runtime_resolve`

Trước hết, cần phân biệt rạch ròi hai bảng dữ liệu trong một ELF hiện đại:
1. **`.got`** (bảng cho **biến toàn cục** & địa chỉ hàm lấy con trỏ): Được điền xong ngay lúc khởi động bởi các bản ghi `R_X86_64_GLOB_DAT` (trong `.rela.dyn`). Khi mã cần đọc biến toàn cục `errno` hay `stdout` từ `libc`, CPU thực hiện truy cập gián tiếp 1 bước:
   ```asm
   mov rax, QWORD PTR [rip + offset_to_GOT_slot]  ; Đọc địa chỉ của biến từ GOT
   mov eax, DWORD PTR [rax]                       ; Đọc giá trị thực của biến
   ```
2. **`.got.plt` + `.plt`** (bảng riêng cho **lời gọi hàm ngoại lai**, gắn với các bản ghi `R_X86_64_JUMP_SLOT` trong `.rela.plt`): Ba ô đầu tiên của `.got.plt` mang ý nghĩa hệ thống đặc biệt được `ld-linux.so` điền sẵn ngay lúc nạp tiến trình:
   - **`GOT[0]`**: Địa chỉ của bảng `_DYNAMIC` (`.dynamic`).
   - **`GOT[1]`**: Con trỏ tới cấu trúc **`struct link_map *`** của tệp ELF hiện tại (đại diện cho định danh thư viện/chương trình trong danh sách liên kết của trình nạp động).
   - **`GOT[2]`**: Địa chỉ hàm **`_dl_runtime_resolve`** (trên x86-64 hiện đại là `_dl_runtime_resolve_xsavec`) nằm bên trong `ld-linux-x86-64.so.2`.
   - **`GOT[3], GOT[4], ...`**: Mỗi ô tương ứng với một hàm ngoại lai (ví dụ `GOT[3]` ứng với `printf`, `GOT[4]` ứng với `puts`).

Hãy theo dõi từng chỉ thị hợp ngữ xảy ra khi chương trình gọi `call printf@plt` (**Lần gọi 1** vs **Lần gọi 2**):

```text
  [Mã trong main()]           [.plt (R-X)]                       [.got.plt (RW-)]
  call printf@plt  ──►  PLT[1] (printf@plt @ 0x401040):
                          [A] jmp QWORD PTR [GOT[3]] ──────────► GOT[3] (@ 0x404018)
                                 (Lần 1 chứa sẵn 0x401046!)          │
                          [B] push 0x0  (reloc_index = 0)  ◄─────────┘
                          [C] jmp  PLT[0] (0x401020)
                                 │
                                 ▼
                        PLT[0] (@ 0x401020):
                          push QWORD PTR [GOT[1]]   (đẩy struct link_map*)
                          jmp  QWORD PTR [GOT[2]] ─────────────► _dl_runtime_resolve()
                                                                   │ (Tìm printf trong libc.so)
                                                                   │ (Ghi ĐÈ địa chỉ thật 0x7fff...
                                                                   │  vào chính ô GOT[3]!)
                                                                   ▼
                                                                 Nhảy vào printf() thật!
---------------------------------------------------------------------------------------------
  [LẦN GỌI THỨ 2 TRỞ ĐI]:
  call printf@plt  ──►  PLT[1]:
                          [A] jmp QWORD PTR [GOT[3]] ──────────► GOT[3] đã giữ 0x7fff...!
                                                                   │
                                                                   ▼
                                                       Nhảy THẲNG vào printf() (1 bước duy nhất!)
```

Bí mật nằm ở giá trị khởi tạo ban đầu của `GOT[3]`: trước khi chạy lần đầu, Linker không điền `0` vào `GOT[3]` mà điền chính **địa chỉ của lệnh thứ hai ngay bên trong `PLT[1]` (`0x401046`)** (chú ý phải cộng thêm `load_bias` nếu tệp là PIE!). Do đó:
- **Ở Lần gọi 1:** Lệnh `jmp *GOT[3]` nhảy vòng ngay xuống dòng tiếp theo `push 0x0` (đẩy chỉ số mục thứ 0 trong bảng `.rela.plt`), rồi nhảy tới trạm chung `PLT[0]`. `PLT[0]` đẩy tiếp `GOT[1]` (`link_map*`) làm tham số thứ hai lên ngăn xếp rồi nhảy vào `GOT[2]` (`_dl_runtime_resolve`). Hàm phân giải động của `ld-linux` kiểm tra `link_map` và `reloc_index`, băm tìm chuỗi `"printf"` trong `.dynsym` của `libc.so.6`, **ghi đè địa chỉ thật của `printf` vào ô `GOT[3]`**, rồi nhảy thẳng tới thực thi `printf`.
- **Ở Lần gọi 2 trở đi:** Lệnh `jmp *GOT[3]` không quay lại `push 0` nữa mà nhảy thẳng một mạch vào `printf` trong `libc.so.6` chỉ tốn duy nhất 1 lệnh nhảy gián tiếp không qua PLT[0]!

:::concept Bảng Tái định vị Liên kết Động: `.rela.dyn` vs `.rela.plt`
Khi soi tệp nhị phân bằng `readelf -r app`, bạn sẽ thấy hai bảng tái định vị động tách biệt:
1. **`.rela.dyn`** (trỏ bởi thẻ `DT_RELA` / `DT_RELR`): Chứa `R_X86_64_RELATIVE` (vá con trỏ nội bộ khi PIE dịch chuyển nền ASLR), `R_X86_64_GLOB_DAT` (vá ô `.got` cho biến toàn cục/con trỏ hàm), và `R_X86_64_COPY` (sao chép giá trị khởi tạo của biến toàn cục trong `.so` vào `.bss` của tệp thực thi không-PIC). Toàn bộ `.rela.dyn` **luôn được xử lý xong trước khi vào `main()`**.
2. **`.rela.plt`** (trỏ bởi thẻ `DT_JMPREL`): Chứa các mục `R_X86_64_JUMP_SLOT` trỏ thẳng tới từng ô trong `.got.plt`. Bảng này có thể trì hoãn xử lý theo nhu cầu (Lazy Binding) hoặc giải quyết toàn bộ ngay lúc khởi động nếu bật `BIND_NOW`.
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs: `.plt.sec` (Intel CET / ARM BTI) & Lazy Binding đang rút lui

Trên các CPU hỗ trợ bảo mật phần cứng thế hệ mới năm 2026 (**Intel CET *Indirect Branch Tracking — IBT*** và **ARM64 *Branch Target Identification — BTI***), mọi lệnh nhảy gián tiếp (`jmp *reg` hoặc `jmp *GOT[3]`) bắt buộc phải đáp xuống một chỉ thị đánh dấu đích hợp lệ là `endbr64` (x86-64) hoặc `bti c` (ARM64), nếu không CPU sẽ kích hoạt ngoại lệ phần cứng dừng tiến trình ngay. Vì kích thước mỗi mục `.plt` 16 byte cổ điển không đủ chỗ đặt vừa `endbr64` + `jmp` + `push` + `jmp`, toolchain hiện đại (`ld`/`lld`/`mold`) chia PLT làm hai bảng:
- **`.plt.sec`**: Chỉ chứa `endbr64; jmp *GOT[3]` — gọn 16 byte, làm đích nhảy đầu tiên cho các lời gọi hàm.
- **`.plt`**: Chỉ còn giữ phần đuôi `endbr64; push reloc_idx; jmp PLT[0]` cho trường hợp chưa phân giải!
Ngoài ra, phần lớn các hệ thống bảo mật nghiêm ngặt và bản dựng distro Linux mới năm 2026 đều vô hiệu hóa Lazy Binding mặc định để chuyển sang **Full RELRO**, đặt sự an toàn của bảng GOT lên trên vài micro-giây khởi động.

---

## 3. Bảo vệ Bộ nhớ Khởi động: `RELRO` (Partial vs Full `BIND_NOW`)

### Lớp 1 — Bài toán & Trực giác thực tế

Hãy quan sát quyền truy cập trang bộ nhớ của phân đoạn dữ liệu `PT_LOAD (RW-)` trong Chương 1. Vì `.got.plt` phải cho phép `_dl_runtime_resolve` ghi đè địa chỉ hàm mới vào bất cứ thời điểm nào trong suốt vòng đời tiến trình (khi một hàm ngoại lai mới được gọi lần đầu ở phút thứ 30 của máy chủ!), nhân hệ điều hành bắt buộc phải giữ quyền **`RW-`** (*Read-Write*) cho các trang nhớ chứa `.got.plt`.

Điều này tạo ra một nghịch lý kiến trúc cực kỳ nguy hiểm: một bảng chứa hàng loạt **con trỏ hàm hệ thống nhạy cảm** (như `printf`, `free`, `system`, `exit`) lại nằm hoàn toàn ở vùng nhớ **có quyền ghi** suốt từ lúc khởi động đến lúc tắt chương trình! Nếu tồn tại một lỗ hổng ghi tùy ý (*Arbitrary Write* — bạn có thể xem chi tiết cách khai thác và phòng thủ trong `ctf-wiki-re-pwn`, `Ch.01` và `Ch.04`), một ghi đè 8 byte lên bảng con trỏ này sẽ làm đổi hướng luồng điều khiển ngay ở lời gọi hàm thư viện tiếp theo. Bên cạnh đó, các bảng con trỏ hàm chạy trước và sau `main` (`.init_array`, `.fini_array`) cũng đối mặt nguy cơ tương tự nếu nằm cùng trang ghi được với `.data`.

### Lớp 2 — Giải phẫu `PT_GNU_RELRO` & Cơ chế `mprotect(PROT_READ)`

Để đóng kín lỗ hổng kiến trúc này, trình liên kết bổ sung thêm một đoạn siêu dữ liệu đặc biệt là **`PT_GNU_RELRO`** (*Relocation Read-Only*) và sắp xếp lại thứ tự các section bên trong vùng `RW-` sao cho toàn bộ siêu dữ liệu nhạy cảm được đẩy dồn lên **đầu phân đoạn `RW-`**, căn chỉnh kết thúc tròn trang `0x1000` (4 KiB):

```text
  Bố cục Segment PT_LOAD (RW-) lúc vừa mmap() xong:
 ┌─────────────────────────────────────────────────────────────────────────┐
 │ Vùng được PT_GNU_RELRO bao phủ (Khởi đầu RW- để ld-linux điền địa chỉ): │
 │   1. .init_array / .fini_array  (Con trỏ hàm khởi tạo & dọn dẹp)        │
 │   2. .dynamic                   (Bảng mô tả liên kết động)              │
 │   3. .got                       (Ô biến toàn cục & GLOB_DAT)            │
 │   4. [.got.plt] <--- CHỈ nằm trong RELRO nếu bật FULL RELRO (BIND_NOW)! │
 │ ═══ Ranh giới trang 4 KiB (0x...000) ═══> ld-linux gọi mprotect(R--)!   │
 ├─────────────────────────────────────────────────────────────────────────┤
 │ Vùng ngoài PT_GNU_RELRO (Vẫn giữ RW- suốt vòng đời tiến trình):        │
 │   - [.got.plt]  <--- Nếu chỉ dùng PARTIAL RELRO (để Lazy Binding ghi)   │
 │   - .data       (Biến toàn cục khởi tạo của chương trình)               │
 │   - .bss        (Biến toàn cục chưa khởi tạo)                           │
 └─────────────────────────────────────────────────────────────────────────┘
```

Có đúng **3 cấu hình RELRO** khi biên dịch và liên kết:

| Chế độ RELRO | Cờ Biên dịch / Linker | Dấu hiệu nhận biết (`readelf`) | Hành vi của `ld-linux.so` trước `main()` |
| :--- | :--- | :--- | :--- |
| **No RELRO** | `-Wl,-z,norelro` | Không có `PT_GNU_RELRO` | Toàn bộ `.init_array`, `.dynamic`, `.got`, `.got.plt` đều `RW-` vĩnh viễn. |
| **Partial RELRO** | `-Wl,-z,relro` (mặc định cũ) | Có `PT_GNU_RELRO`, **không có** `DF_BIND_NOW` | Khóa `.init_array`, `.dynamic`, `.got` sang `R--`; riêng **`.got.plt` vẫn nằm ngoài ranh giới** để Lazy Binding ghi đè khi chạy. |
| **Full RELRO** | **`-Wl,-z,relro,-z,now`** | Có `PT_GNU_RELRO` **VÀ** cờ `BIND_NOW` (`DT_FLAGS` / `DT_FLAGS_1`) | Ép giải quyết 100% các mục `R_X86_64_JUMP_SLOT` ngay khi nạp tiến trình, sau đó gọi `mprotect(..., PROT_READ)` **khóa chết cả `.got.plt` thành `R--`** trước khi nhảy vào `_start`/`main`! |

### Lớp 3 — Đánh giá 2026 & Trade-offs

Full RELRO đi kèm chi phí gì mà không được bật ngay từ thập niên 1990? Có đúng hai đánh đổi: **(1) Thời gian khởi động (*Startup Latency*)**: nếu một ứng dụng đồ sộ (như trình duyệt hoặc công cụ GUI dùng hàng chục thư viện C++ với 15.000 hàm ngoại lai) bật `BIND_NOW`, `ld-linux.so` phải tra cứu và vá toàn bộ 15.000 hàm trước khi cửa sổ đầu tiên hiện ra; **(2) Chặn mất kỹ thuật sửa đổi GOT lúc chạy** (một số công cụ instrumentation cũ dựa trên vá GOT lúc runtime sẽ gặp `SIGSEGV` vì trang đã khóa `PROT_READ`). Tuy nhiên, nhờ thuật toán băm siêu tốc **`DT_GNU_HASH`** và năng lực CPU hiện đại năm 2026, chi phí giải quyết vài nghìn ký hiệu lúc khởi động chỉ còn tính bằng phần nhỏ của mili-giây; vì vậy hầu hết các bản phân phối Linux lớn (Ubuntu, Debian, Fedora, Arch, Alpine) đều mặc định bật Full RELRO (`-z relro -z now`) cho toàn bộ các gói phần mềm hệ thống.

---

## 4. Thế giới Windows PE: `IAT`, `EAT` & Nạp Trễ `Delay-Load` Đối chiếu `GOT/PLT`

### Lớp 1 — Bài toán & Trực giác thực tế

Trên Windows, tệp thực thi `.exe` hoặc `.dll` cũng cần gọi hàm từ `kernel32.dll`, `user32.dll`, `ntdll.dll`. Thay vì dùng `GOT/PLT` và Lazy Binding làm mặc định như ELF, định dạng PE chọn một con đường khác biệt rất trực quan: **trước hết phân giải toàn bộ địa chỉ hàm nhập ngay lúc nạp tiến trình và ghi thẳng vào một mảng con trỏ gọi là `IAT` (*Import Address Table*)**. Ngoài ra, để tối ưu tốc độ nạp mà vẫn giữ kiểu thiết kế này, Windows cung cấp hai cơ chế bổ sung là **Bound Imports** và **Delay-Load DLLs**.

### Lớp 2 — Giải phẫu `IAT` (`ILT` / `Hint-Name` / `Ordinal`) & `EAT`

**1. Cơ chế Nhập Hàm — Import Directory & IAT:**
Mục `DataDirectory[1]` (`IMAGE_DIRECTORY_ENTRY_IMPORT`) trỏ tới một mảng các cấu trúc **`IMAGE_IMPORT_DESCRIPTOR`** (mỗi phần tử 20 byte đại diện cho **một DLL** cần nhập, kết thúc bằng một cấu trúc toàn `0`):

```c
typedef struct {
    uint32_t OriginalFirstThunk; // RVA tới ILT (Import Lookup Table) - giữ nguyên chỉ đọc
    uint32_t TimeDateStamp;      // 0 (chưa bound), hoặc timestamp của DLL (nếu Bound Import)
    uint32_t ForwarderChain;     // Chỉ số forwarder
    uint32_t Name;               // RVA tới chuỗi tên DLL (ví dụ "KERNEL32.dll")
    uint32_t FirstThunk;         // RVA tới IAT (Import Address Table) - bị Loader ghi đè!
} IMAGE_IMPORT_DESCRIPTOR;
```

Hãy quan sát cách hai mảng song song **`ILT`** (`OriginalFirstThunk`) và **`IAT`** (`FirstThunk`) phối hợp trên đĩa và trong RAM:

```text
  TRÊN ĐĨA (Trước khi nạp):
    ILT[0] ──► RVA tới IMAGE_IMPORT_BY_NAME { Hint: 0x02A4, Name: "CreateFileW" }
    IAT[0] ──► (Ban đầu y hệt ILT[0]!)

  TRONG RAM (Sau khi ntdll!LdrpSnapThunk xử lý xong):
    ILT[0] ──► Vẫn chỉ tới { Hint: 0x02A4, Name: "CreateFileW" } (làm bản dự phòng!)
    IAT[0] ──► Đã bị GHI ĐÈ thành địa chỉ VA thật trong kernel32.dll (vd: 0x7FFA12043810)!

  Mã máy trong .text gọi hàm ngoại lai trên Windows x64:
    call QWORD PTR [rip + offset_to_IAT_0]   ; FF 15 ... (Gọi GIÁN TIẾP 1 bước qua IAT, KHÔNG qua PLT!)
```

- Mỗi mục trong `ILT`/`IAT` dài 8 byte (trên PE32+): nếu bit cao nhất (bit 63 = `IMAGE_ORDINAL_FLAG64`) bằng **`1`**, 16 bit thấp chính là số thứ tự **Ordinal** của hàm (không cần chuỗi tên); nếu bit 63 bằng **`0`**, giá trị đó là RVA trỏ tới cấu trúc **`IMAGE_IMPORT_BY_NAME`** chứa trường **`Hint`** (16-bit phỏng đoán vị trí trong bảng tên của DLL để tăng tốc tìm kiếm nhị phân!) theo sau bởi tên hàm kết thúc bằng `\0`.
- Trên x86-64, lời gọi `CreateFileW(...)` được MSVC/Clang biên dịch trực tiếp thành `call QWORD PTR [rip + disp32]` trỏ thẳng vào ô `IAT[0]` (không qua bệ phóng kiểu PLT như ELF!). Trong trường hợp mã nguồn quên gắn `__declspec(dllimport)`, trình biên dịch chỉ sinh lệnh `call rel32` tới một cầu nối 1 dòng là `jmp QWORD PTR [IAT[0]]` (gọi là *import thunk*).
- Đặc biệt, Windows mặc định đặt phần đầu hoặc toàn bộ `.idata`/IAT vào vùng trang **`.rdata`** có quyền **`R--`** sau khi `ntdll` hoàn tất việc nạp và vá IAT (`LdrpSnapIAT` gọi `VirtualProtect` tạm thời sang `RW-`, vá xong trả về `R--`), đạt mức bảo vệ tương đương Full RELRO của ELF!

**2. Cơ chế Xuất Hàm — Export Address Table (`EAT`):**
Một DLL xuất hàm ra ngoài thông qua `DataDirectory[0]` (`IMAGE_EXPORT_DIRECTORY`). Để hỗ trợ tra cứu theo cả **Tên** lẫn **Ordinal** với độ phức tạp $O(\log N)$, EAT dùng **ba mảng RVA liên kết chặt chẽ**:
1. **`AddressOfFunctions[NumberOfFunctions]`**: Mảng RVA trỏ tới thân các hàm xuất (hoặc chuỗi chuyển tiếp *Forwarder String*).
2. **`AddressOfNames[NumberOfNames]`**: Mảng RVA trỏ tới chuỗi tên hàm đã **sắp xếp tăng dần theo thứ tự từ điển** để Loader dùng tìm kiếm nhị phân (*Binary Search*).
3. **`AddressOfNameOrdinals[NumberOfNames]`**: Mảng số nguyên 16-bit ánh xạ vị trí từ bảng Tên sang chỉ số trong bảng Hàm!

```text
Tìm "HeapAlloc" trong kernel32.dll (EAT 3 mảng):
  [1] Binary Search trong AddressOfNames -> tìm thấy "HeapAlloc" tại chỉ số i = 42
  [2] Đọc ord_idx = AddressOfNameOrdinals[42] -> ví dụ ord_idx = 310
  [3] Đọc target_RVA = AddressOfFunctions[310]
  [4] KIỂM TRA CHUYỂN TIẾP (Export Forwarding):
      Nếu target_RVA nằm BÊN TRONG phạm vi [ExportDir.VA .. ExportDir.VA + ExportDir.Size),
      đó KHÔNG phải mã máy mà là chuỗi ASCII "NTDLL.RtlAllocateHeap"!
      Windows Loader tự động nạp ntdll.dll và phân giải tiếp chuỗi đó!
```

**3. Delay-Load DLLs (`/DELAYLOAD:foo.dll`):**
Khi ứng dụng Windows muốn trì hoãn nạp một DLL nặng (như `winhttp.dll` hoặc `dbghelp.dll`) cho đến lúc thực sự dùng, Linker tách mục nhập đó ra khỏi `DataDirectory[1]` đưa sang **`DataDirectory[13]` (`Delay Import Descriptor`)** và đặt bảng con trỏ của nó trong vùng `.data` ghi được. Ban đầu mỗi ô trỏ vào một hàm stub nhỏ; lần đầu gọi tới, stub gọi **`__delayLoadHelper2()`** để nạp động DLL bằng `LoadLibraryEx`, gọi `GetProcAddress`, ghi đè địa chỉ thật vào ô bảng Delay-IAT rồi nhảy vào hàm — mô phỏng chính xác cơ chế Lazy Binding + PLT/GOT của thế giới Unix!

### Lớp 3 — Đánh giá 2026 & Trade-offs: ELF `GOT/PLT` vs PE `IAT/EAT`

| Tiêu chí Đối chiếu | ELF (`GOT/PLT`) | Windows PE (`IAT/EAT`) |
| :--- | :--- | :--- |
| **Cách tìm ký hiệu giữa các thư viện** | **Flat Global Namespace** (1 không gian tên chung; dễ xung đột tên, hỗ trợ `LD_PRELOAD` interposition tự nhiên) | **Two-Level Namespace** (Mỗi hàm gắn chặt tên DLL cụ thể `"KERNEL32.dll!CreateFileW"` trong `IMAGE_IMPORT_DESCRIPTOR`) |
| **Chiến lược mặc định lúc nạp** | Truyền thống: Lazy Binding (`RTLD_LAZY`); 2026: Full RELRO (`BIND_NOW`) | **Eager Binding** mặc định (trừ khi dùng tường minh `/DELAYLOAD`) |
| **Trạm trung gian gọi hàm** | Nhảy qua `.plt.sec` → `.got.plt` (trừ cờ `-fno-plt` sinh `call *foo@GOTPCREL(%rip)`) | Gọi thẳng `call [IAT_slot]` nếu có `__declspec(dllimport)` (giống `-fno-plt`) |
| **Tốc độ tra cứu** | `DT_GNU_HASH` (Bloom filter + chuỗi băm $O(1)$) | Binary Search trên bảng tên đã sắp xếp + `Hint` ($O(1)$ nếu khớp Hint, $O(\log N)$ nếu lệch) |

---

## 5. Symbol Versioning, `RPATH`/`RUNPATH` & Thuật toán Băm `DT_GNU_HASH`

### Lớp 1 — Bài toán & Trực giác thực tế

Hai vấn đề sống còn khi vận hành phần mềm liên kết động ngoài thực tế:
1. **Cách tìm file `.so` nằm ở đâu trên đĩa?** Bạn biên dịch ứng dụng phụ thuộc `libfoo.so` nằm trong thư mục `./libs` cạnh tệp thực thi, nhưng khi chạy `./app`, `ld-linux.so` báo `error while loading shared libraries: libfoo.so: cannot open shared object file` vì mặc định bộ nạp không tự tìm trong thư mục hiện tại!
2. **Làm sao phân biệt hai phiên bản không tương thích của cùng một hàm** (ví dụ `stat()` hoặc `pthread_cond_wait()`) bên trong cùng một tệp `libc.so.6` mà không làm sập các phần mềm biên dịch từ 10 năm trước, đồng thời tra cứu hàng chục nghìn ký hiệu C++ trong `.dynsym` với tốc độ tức thì?

### Lớp 2 — Cơ chế Tìm Đường dẫn (`RPATH` vs `RUNPATH`), `Symbol Versioning` & `DT_GNU_HASH`

**1. Thứ tự Ưu tiên Tìm Thư viện Động của `ld-linux.so`:**
Khi gặp thẻ `DT_NEEDED` chứa tên không có dấu `/` (ví dụ `libfoo.so`), trình liên kết động duyệt theo đúng thứ tự sau (trừ khi chương trình bật cờ `AT_SECURE` SUID):
1. **`DT_RPATH`** (nếu tệp thực thi **không có** `DT_RUNPATH`): Đã bị đánh dấu lỗi thời (*deprecated*) vì nó ghi đè lên cả `LD_LIBRARY_PATH`, khiến người dùng không thể tự trỏ sang bản thư viện vá lỗi khi kiểm thử.
2. Biến môi trường **`LD_LIBRARY_PATH`** (danh sách thư mục ngăn cách bởi `:`).
3. **`DT_RUNPATH`** (chuẩn hiện đại, bật bởi linker mới hoặc `-Wl,--enable-new-dtags`): Đứng *sau* `LD_LIBRARY_PATH` và chỉ áp dụng cho chính nhị phân khai báo nó (không lan truyền sang các `.so` con!). Kết hợp biến đặc biệt **`$ORIGIN`** (`-Wl,-rpath,'$ORIGIN/lib'`) giúp ứng dụng tự định vị thư mục chứa tệp nhị phân của chính nó một cách di động.
4. Tệp đệm hệ thống **`/etc/ld.so.cache`** (tạo bởi `ldconfig`).
5. Thư mục chuẩn `/lib`, `/usr/lib` (hoặc `/lib64`, `/usr/lib64`).

**2. Symbol Versioning (`.gnu.version`, `.gnu.version_d`, `.gnu.version_r`):**
Thay vì ép tên hàm `memcpy` luôn chỉ có một thân hàm duy nhất, `glibc` sử dụng Symbol Versioning thông qua Version Script: cùng một tên `memcpy` có thể có phiên bản `memcpy@GLIBC_2.2.5` (hành vi cũ cho phép chồng lấn vùng nhớ) và `memcpy@@GLIBC_2.14` (hai dấu `@` biểu thị phiên bản mặc định cho bản biên dịch mới). Khi ứng dụng của bạn liên kết trên Ubuntu 24.04 (`glibc 2.39`), tệp nhị phân ghi vào section `.gnu.version_r` yêu cầu cụ thể `GLIBC_2.34` hoặc `GLIBC_2.38` nếu dùng một API mới. Điều này giải thích tại sao ứng dụng biên dịch trên distro mới không thể chạy trên distro cũ hơn (*forward incompatibility*), dù cả hai đều dùng cùng tệp tên `libc.so.6`!

**3. Tăng tốc Tra cứu Ký hiệu với `DT_GNU_HASH` & Bloom Filter:**
Trong định dạng ELF cổ điển (`DT_HASH`), bảng băm tra cứu `.dynsym` là danh sách móc nối chuẩn, buộc `ld-linux.so` phải duyệt qua từng chuỗi ký hiệu (đặc biệt các tên C++ dài hàng trăm ký tự) qua nhiều thư viện `.so` trước khi kết luận "không có ở đây". Chuẩn **`DT_GNU_HASH`** giải quyết triệt để nút cổ chai này bằng hai đòn kỹ thuật:
- **Sắp xếp lại `.dynsym`:** Đưa toàn bộ ký hiệu `Undefined` lên đầu bảng (không cần băm) và gom các ký hiệu cùng bucket lại liền kề nhau trong bộ nhớ để tận dụng Cache CPU.
- **2-Hash Bloom Filter 64-bit:** Trước khi chạm vào bất kỳ chuỗi tên hay bucket nào của thư viện `.so`, `ld-linux` tính giá trị băm 32-bit `h1` của tên ký hiệu và `h2 = h1 >> shift2`, kiểm tra xem **cả 2 bit tương ứng** trong từ lọc Bloom có bằng `1` không. Nếu bất kỳ bit nào bằng `0`, trình nạp **kết luận chắc chắn 100% ký hiệu KHÔNG tồn tại trong thư viện này chỉ sau 2 phép dịch bit trên thanh ghi**, nhảy sang thư viện kế tiếp mà **không hề đọc một byte chuỗi nào**!

### Lớp 3 — Đánh giá 2026 & Trade-offs

:::modern2026 Chuẩn `RUNPATH`, `-fno-plt` & Tối ưu Liên kết Động 2026 | status=evolved
Trong thực hành xây dựng phần mềm phân phối đa Linux năm 2026:
- **Ưu tiên `DT_RUNPATH` + `$ORIGIN`:** Các trình quản lý gói như Python wheels (`auditwheel`), AppImage và toolchain Rust/CMake dùng `patchelf --set-rpath '$ORIGIN/../lib'` gắn `DT_RUNPATH` chuẩn xác, đồng thời tránh tuyệt đối `DT_RPATH` để giữ quyền kiểm soát `LD_LIBRARY_PATH` cho môi trường test.
- **Tối ưu `-fno-plt` trong biên dịch hiệu năng cao:** Khi biên dịch với `-fno-plt` (GCC/Clang), trình biên dịch không sinh trạm trung gian `.plt` mà phát trực tiếp lệnh `call QWORD PTR [printf@GOTPCREL(%rip)]` (tương tự `call [IAT]` của PE). Khi kết hợp với Full RELRO (`-z now`), cách này loại bỏ hoàn toàn bước nhảy thừa qua PLT (tiết kiệm 1 chỉ thị nhảy và giảm áp lực cho Bộ đệm Đích Nhánh BTB của CPU) và giúp cấu trúc mã máy gọn hơn đáng kể.
:::

---

## 6. Thực hành Tự Soi Vết GOT/PLT & Kiểm tra RELRO

Bạn có thể kiểm chứng ngay toàn bộ kiến thức Chương 3 bằng ba lệnh đơn giản sau trên Linux:

```bash
# 1. Tạo bản Partial RELRO (Lazy Binding) vs Full RELRO (BIND_NOW)
cc -O2 main.c math.c -Wl,-z,relro -Wl,-z,lazy -o app_lazy
cc -O2 main.c math.c -Wl,-z,relro,-z,now -o app_full_relro

# 2. So sánh bảng .rela.plt, thẻ BIND_NOW và ranh giới PT_GNU_RELRO
readelf -l -d -r app_lazy | grep -E "RELRO|BIND_NOW|JUMP_SLOT|GLOB_DAT"
readelf -l -d -r app_full_relro | grep -E "RELRO|BIND_NOW|JUMP_SLOT|GLOB_DAT"

# 3. Soi mã máy .plt.sec / .plt và địa chỉ ô .got.plt
objdump -d -j .plt.sec -j .plt -M intel app_lazy
# Quan sát ngay: với app_lazy, LD_DEBUG=bindings in Binding tại thời điểm hàm được gọi;
# còn với app_full_relro, toàn bộ hàm được bind TRƯỚC khi vào main()!
LD_DEBUG=bindings ./app_full_relro
```

Đến đây, bức tranh liên kết tĩnh và liên kết động trên đĩa đã hoàn chỉnh. Nhưng khoảnh khắc quyết định đưa tệp nhị phân vô tri trên ổ cứng biến thành một tiến trình sống động trong RAM lại nằm trong tay **Bộ nạp Hệ điều hành (`execve` / `load_elf_binary` và `ntdll!LdrpLoadDll`)** — trọng tâm của **Chương 4**.
