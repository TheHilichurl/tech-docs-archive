# Chương 4: Phụ lục Đa Kiến trúc (CISC vs RISC) và 30 Năm Tiến hóa Phòng thủ Ngăn xếp (1996 → 2026)

> **Phạm vi nội dung chương:** Tóm lược và phân tích kiến trúc hai phần phụ lục gốc của *Phrack 49, Article 14* — **Appendix A** (đối chiếu cơ chế gọi hệ thống & bố cục thanh ghi giữa Intel i386/Linux và SPARC/Solaris/SunOS) cùng **Appendix B** (thiết kế bộ kiểm thử tràn bộ đệm đa kiến trúc có tham số căn chỉnh `alignment`) — sau đó trình bày một chuyên luận hệ thống về **30 năm cuộc chạy đua vũ trang giữa khai thác và phòng thủ bộ nhớ (1996 → 2026)**: từ StackGuard, NX/DEP, ASLR/PIE, RELRO, đến ROP, CFI, **Intel CET** và **ARM64 PAC/BTI/MTE**.

---

## Phụ lục A & B (Nguyên tác): Đối chiếu Kiến trúc CISC (i386) và RISC (SPARC)

Trong hai phụ lục cuối bài báo, Aleph One cho thấy lỗ hổng tràn bộ đệm ngăn xếp **không phải là đặc sản riêng của Intel x86** mà là hệ quả trực tiếp của mô hình ngăn xếp chia sẻ chung dữ liệu với địa chỉ điều khiển trên cả máy tính **CISC** lẫn **RISC** (như máy chủ SPARC chạy Solaris/SunOS cực phổ biến trong thập niên 1990).

### Khác biệt Kiến trúc Cốt lõi ảnh hưởng đến Bố cục Ngăn xếp và Lời gọi Hệ thống

| Đặc tính kiến trúc | Intel i386 / Linux (CISC) | SPARC / Solaris & SunOS (RISC) |
| :--- | :--- | :--- |
| **Độ dài chỉ thị máy** | Biến thiên (1 đến 15 byte); lệnh `NOP` dài **1 byte** (`0x90`). | Cố định **4 byte** (32-bit); mọi lệnh phải căn chỉnh chia hết cho 4 byte; `NOP` dài **4 byte** (ví dụ `or %l6, 0x16e, %l6` hoặc lệnh vô hại không chứa byte `0x00`, vì `nop` chuẩn của SPARC là `0x01000000` chứa tới 3 byte `0x00`!). |
| **Thứ tự Byte (Endianness)** | **Little-Endian** (byte thấp ở địa chỉ thấp). | **Big-Endian** (byte cao ở địa chỉ thấp). |
| **Cơ chế lưu địa chỉ trả về** | Lệnh `CALL` đẩy trực tiếp `RET` lên bộ nhớ Stack. | Dùng **Register Windows** (cửa sổ thanh ghi `%i0–%i7`, `%l0–%l7`, `%o0–%o7`); địa chỉ trả về ban đầu nằm trong thanh ghi `%i7`/`%o7`, chỉ tràn ra bộ nhớ Stack khi cửa sổ thanh ghi đầy (*register window spill*). |
| **Lời gọi Hệ thống (Syscall)** | Ngắt mềm `int $0x80` (`EAX=0x0b` cho `execve`, `EAX=1` cho `exit`). | Lệnh bẫy phần mềm `ta 8` trên Solaris (`%g1=0x3b` cho `execve`) hoặc `ta 0` trên SunOS (được tính động bằng `mov -1, %l5; ta %l5 + 1` nhằm tránh byte `0x00` trong mã lệnh). |
| **Tạo hằng chuỗi không dùng `JMP/CALL`** | Cần `JMP`/`CALL`/`POP` do thiếu đọc `EIP` và bộ thanh ghi ít. | Dùng cặp lệnh `sethi` + `or` nạp trực tiếp các byte ASCII của chuỗi `"/bin/sh"` vào thanh ghi `%l6`, `%l7` rồi lưu xuống ngăn xếp bằng `std` (*store double-word*). |
| **Yêu cầu Căn chỉnh (`alignment`)** | Linh hoạt theo từng byte (dù căn chỉnh 4-byte giúp tăng tốc). | **Bắt buộc tuyệt đối 4-byte** (`NOP_SIZE = 4`); nếu nhảy lệch dù chỉ 1 byte, CPU lập tức phát sinh ngoại lệ phần cứng `SIGBUS` (Bus Error). |

:::concept Tại sao `NOP` chuẩn trên SPARC không dùng được trong chuỗi C và ý nghĩa của tham số `align`?
Trong Phụ lục B (tệp `shellcode.h` và `eggshell.c`), Aleph One đưa thêm cờ dòng lệnh `-a <alignment>` cùng hằng số `NOP_SIZE = 4` cho SPARC. Lý do kỹ thuật rất thú vị:
1. Lệnh `NOP` chính thức của SPARC (`sethi 0, %g0`) có mã máy `0x01000000` — chứa tới **ba byte `0x00`** nên sẽ bị `strcpy()` cắt đứt ngay lập tức! Vì thế trên SPARC, người ta chọn một lệnh 4-byte vô hại (không chứa byte `0x00`) đóng vai trò "pseudo-NOP".
2. Do mọi chỉ thị SPARC phải nằm tại địa chỉ chia hết cho 4, nếu độ dài tiền tố của chuỗi đầu vào không phải bội số của 4, ta phải dịch vòng các byte của từ 4-byte theo tham số `align` (`(n + align) % NOP_SIZE`) để địa chỉ trả về và vùng lệnh rơi đúng vào ranh giới từ 32-bit trong bộ nhớ.
:::

---

## 30 Năm Tiến hóa Phòng thủ & Khai thác Bộ nhớ: 1996 → 2026

Bài báo *Smashing The Stack For Fun And Profit* (tháng 11/1996) không chỉ đặt nền móng cho ngành nghiên cứu lỗ hổng nhị phân (binary security), mà còn trở thành **chất xúc tác trực tiếp** buộc cả ngành công nghiệp trình biên dịch, hệ điều hành và thiết kế vi xử lý (Intel, AMD, ARM) phải tái thiết kế toàn bộ mô hình bảo vệ luồng điều khiển suốt 30 năm tiếp theo.

### Sơ đồ Chuỗi Phòng thủ Chiều sâu (Defense-in-Depth) của Tệp Nhị phân Hiện đại (2026)

```text
  [1] Biên dịch (Compiler)     ──▶ Stack Canary (-fstack-protector-strong), _FORTIFY_SOURCE=3, SafeStack
  [2] Liên kết (Linker / ELF)  ──▶ PIE (-fPIE -pie), Full RELRO (-Wl,-z,relro,-z,now), GNU_STACK (RW-)
  [3] Hệ điều hành (OS Kernel) ──▶ NX/DEP (W^X), High-Entropy ASLR, W^X JIT enforcement
  [4] Phần cứng CPU (2020–26)  ──▶ Intel CET (Shadow Stack SHSTK + IBT), ARM64 PAC + BTI + MTE
```

### Phân tích 7 Lớp Phòng thủ Cốt lõi (1996 → 2026)

#### 1. Stack Canaries (StackGuard / ProPolice / MSVC `/GS`)
- **Cơ chế:** Được Crispin Cowan đề xuất năm 1998 ngay để đáp trả bài báo của Aleph One và tích hợp mặc định trong GCC (`-fstack-protector-strong`) cũng như MSVC (`/GS`). Trình biên dịch chèn một giá trị ngẫu nhiên 64-bit (**Canary / Security Cookie**) lấy từ vùng Thread-Local Storage (`fs:0x28` trên Linux x86-64, `__security_cookie` trên Windows) nằm **giữa các biến cục bộ và `Saved RBP`/`RET`**. Ngay trước khi lệnh `RET` chạy, hàm đối chiếu lại giá trị Canary; nếu khác biệt, tiến trình lập tức gọi `__stack_chk_fail()` và dừng hẳn.
- **Chi tiết thiết kế tinh tế:** Byte thấp nhất của Canary trên Linux luôn cố tình là **`0x00`** (Terminator Canary) để vừa ngăn các hàm chuỗi C như `strcpy()` ghi đè vượt qua mà không làm hỏng byte 0, vừa chặn các lỗi đọc chuỗi không giới hạn làm rò rỉ giá trị Canary ra ngoài!

#### 2. Non-Executable Memory (`NX` / `XD` / `DEP` / `W^X`)
- **Cơ chế:** Đánh dấu bit `NX` (No-Execute) trong bảng trang của phần cứng MMU cho mọi vùng dữ liệu (Stack, Heap, `.data`, `.bss`).
- **Hệ quả lịch sử:** Chấm dứt hoàn toàn kỷ nguyên tiêm mã trực tiếp lên Stack như trong Chương 2–3 của Aleph One. Tuy nhiên, nó mở ra thế hệ tấn công **tái sử dụng mã (Code-Reuse Attacks)**: đầu tiên là **Return-to-libc (`ret2libc`)** (trỏ `RET` sang sẵn hàm `system()` trong thư viện `libc`), và sau đó là **ROP (Return-Oriented Programming)** (Hovav Shacham, 2007) — xâu chuỗi hàng chục đoạn mã hợp lệ siêu ngắn kết thúc bằng lệnh `RET` (gọi là *gadgets*) có sẵn trong phân đoạn `.text` để tạo ra một máy Turing hoàn chỉnh mà không cần ghi một byte mã máy mới nào!

#### 3. ASLR (Address Space Layout Randomization) & PIE (Position-Independent Executable)
- **Cơ chế:** Mỗi lần chạy tiến trình, hạt nhân Linux/Windows/macOS xáo trộn vị trí cơ sở của Stack, Heap, thư viện chia sẻ (`libc`, `ntdll`) và chính phân đoạn mã của tệp thực thi (khi biên dịch với `-fPIE -pie`).
- **Hệ quả:** Làm vô hiệu mọi địa chỉ cố định cho cả shellcode lẫn các gadget ROP. Để vượt qua ASLR + PIE, kẻ tấn công bắt buộc phải có thêm một lỗ hổng **Information Leak** (ví dụ lỗ hổng chuỗi định dạng hoặc đọc ngoài biên) để tính địa chỉ cơ sở trong chính phiên chạy đó.

#### 4. RELRO (Relocation Read-Only — Partial vs Full)
- **Cơ chế:** Trên Linux ELF, bảng **GOT (Global Offset Table)** lưu địa chỉ thực tế của các hàm thư viện động. Trước đây, nếu bị ghi tùy ý (arbitrary write), kẻ tấn công có thể ghi đè một mục trong GOT để chuyển hướng hàm như `printf` hoặc `free`. Với **Full RELRO** (`-Wl,-z,relro,-z,now`), trình nạp động (`ld.so`) phân giải toàn bộ ký hiệu ngay lúc khởi động rồi khóa toàn bộ trang nhớ GOT sang chế độ **chỉ đọc (`R--`)** trước khi hàm `main()` chạy.

#### 5. Control-Flow Integrity Phần mềm (`LLVM CFI`, Windows `CFG` / `XFG`)
- **Cơ chế:** Xác thực mọi lời gọi hàm gián tiếp (`call rax` qua con trỏ hàm hoặc bảng hàm ảo C++ `vtable`) xem địa chỉ đích có thuộc tập hợp các hàm hợp lệ đúng chữ ký kiểu (type signature) hay không.
  - **Windows CFG (Control Flow Guard)** kiểm tra bitmap các điểm vào hợp lệ; **XFG (eXtended Flow Guard)** bổ sung kiểm tra mã băm 55-bit của chữ ký hàm nằm ngay trước điểm vào hàm đích.

#### 6. Intel CET (Control-flow Enforcement Technology — `SHSTK` & `IBT`)
- **Bước ngoặt phần cứng (Intel Tiger Lake / Sapphire Rapids+ & AMD Zen 3+):** Giải quyết triệt để gốc rễ bài toán *Smashing the Stack* lẫn **ROP/JOP** ngay trong silicon CPU:
  - **Hardware Shadow Stack (`SHSTK`):** CPU duy trì một ngăn xếp song song thứ hai (**Shadow Stack**) được bảo vệ bằng quyền trang nhớ phần cứng đặc biệt (mọi lệnh ghi dữ liệu thông thường như `MOV` hay `strcpy` vào vùng này đều bị CPU chặn ngay). Mỗi lệnh `CALL` đẩy địa chỉ trả về vào *cả hai* ngăn xếp; mỗi lệnh `RET` đối chiếu địa chỉ trên Stack thường với Shadow Stack — nếu lệch nhau dù chỉ 1 bit, CPU lập tức ném ngoại lệ **`#CP` (Control Protection Exception)**! Điều này **khóa chặt cả lỗi ghi đè `RET` kiểu 1996 lẫn toàn bộ kỹ thuật ROP**.
  - **Indirect Branch Tracking (`IBT`):** Mọi đích nhảy gián tiếp (`CALL reg` / `JMP reg`) bắt buộc phải bắt đầu bằng lệnh đánh dấu **`ENDBR64`** (hoặc `ENDBR32`), chặn đứng các tấn công **JOP/COP** nhảy vào giữa một lệnh hợp lệ.

#### 7. ARM64 PAC (Pointer Authentication), BTI & MTE (Memory Tagging Extension)
- **ARM64 PAC (`PACIASP` / `AUTIASP`):** Thay vì cần vùng nhớ Shadow Stack riêng, CPU ARMv8.3+ (Apple Silicon M1–M4, iPhone A12+, máy chủ ARM64 hiện đại) tận dụng các bit cao chưa dùng trong con trỏ 64-bit để lưu một **mã xác thực mật mã (PAC — Pointer Authentication Code)** tính bằng thuật toán QARMA/SHA-3 từ giá trị con trỏ + khóa bí mật phần cứng + ngữ cảnh (`SP`). Trước khi hàm `RET`, lệnh `AUTIASP` xác thực chữ ký; nếu con trỏ trả về bị tràn bộ đệm sửa đổi, chữ ký sai và CPU vô hiệu hóa con trỏ ngay lập tức.
- **ARM64 BTI (Branch Target Identification):** Tương đương `IBT` của Intel CET, yêu cầu đích nhảy gián tiếp có chỉ thị `BTI`.
- **ARM64 MTE (Memory Tagging Extension — ARMv8.5+):** Gắn thẻ 4-bit phần cứng lên cả con trỏ lẫn từng khối bộ nhớ 16 byte (đã triển khai rộng rãi trên Android Pixel 8/9+ và nhân Linux), giúp phát hiện phần cứng tức thì cả lỗi tràn bộ đệm không gian (*spatial*) lẫn lỗi *Use-After-Free* theo thời gian (*temporal*).

:::modern2026 Tổng kết 30 năm (1996 → 2026): Di sản bất hủ của Phrack #49 | status=valid
Dù mọi đoạn mã khai thác cụ thể trong *Phrack #49* đều đã bị 7 lớp phòng thủ phần mềm và phần cứng trên triệt tiêu trong môi trường sản xuất năm 2026, giá trị cốt lõi của bài báo Aleph One vẫn **còn nguyên giá trị học thuật tuyệt đối**:
- Nó là tài liệu trực quan và ngắn gọn nhất từng được viết để giải thích **mối liên hệ vật lý giữa mã nguồn C bậc cao, quy ước khung ngăn xếp và hành vi CPU**.
- Mọi cơ chế bảo mật phần cứng tiên tiến nhất năm 2026 (`Intel CET Shadow Stack`, `ARM64 PAC`, `MTE`, `Rust borrow checker`) đều sinh ra để giải quyết chính kiến trúc ngăn xếp Von Neumann trộn lẫn dữ liệu và con trỏ điều khiển mà Aleph One đã phơi bày cách đây 30 năm.
:::
