# Chương 2: Kiến trúc Tập lệnh RISC-V RV64I, ABI, RVC & Chế độ Đặc quyền

Nếu Chương 1 mô tả gạch vữa vật lý (số nhị phân, mạch cộng, flip-flop), thì **Kiến trúc Tập lệnh (ISA — Instruction Set Architecture)** chính là bản hợp đồng pháp lý giữa người lập trình phần mềm và người thiết kế chip silicon. Phần mềm chỉ cần phát ra các lệnh đúng quy cách hợp đồng đó, còn phần cứng có toàn quyền thực thi bằng vi kiến trúc đường ống 5 tầng đơn giản hay bộ xử lý loạn thứ tự khổng lồ miễn giữ đúng ngữ nghĩa. Chương này mổ xẻ toàn bộ tập lệnh nền **RISC-V RV64I** — kiệt tác thiết kế tối giản hiện đại — từ 32 thanh ghi, 6 khuôn mẫu mã hóa 32-bit, quy ước gọi hàm ABI, phần mở rộng nén **RVC** cho đến ba vòng đặc quyền **`M/S/U` và thanh ghi `CSR`**, tạo bệ phóng trực tiếp sang nhân hệ điều hành **`xv6-os`**.

---

## 1. Triết lý Load/Store & Tập 32 Thanh ghi RV64I

### Lớp 1 — Bài toán & Trực giác thực tế

Khi thiết kế một tập lệnh CPU, kỹ sư đứng trước hai lựa chọn triết lý đối lập: **CISC** (như x86-64, cho phép một lệnh vừa đọc RAM vừa tính toán rồi ghi lại RAM, chiều dài lệnh thay đổi từ 1 đến 15 byte) hay **RISC Load/Store** (như RISC-V, tách rạch ròi: **chỉ có lệnh Load/Store mới được chạm vào bộ nhớ**, còn mọi phép tính số học/logic chỉ thao tác trên thanh ghi, với chiều dài lệnh cơ sở cố định đúng 4 byte). Vì sao RISC-V lại chọn từ bỏ sự "tiện lợi" gộp lệnh của CISC? Bởi vì trên thực tế, để đạt tốc độ cao ở phần cứng, ngay cả chip x86 hiện đại cũng phải tốn hàng triệu transistor ở tầng đầu chỉ để chặt các lệnh phức tạp có độ dài biến thiên thành các vi thao tác giống hệt kiểu RISC! Thiết kế Load/Store ngay từ tầng ISA giúp bộ giải mã của RISC-V nhỏ gọn hơn nhiều lần, giải phóng diện tích silicon và công suất cho bộ nhớ đệm và tính toán song song.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Tập lệnh cơ sở **RV64I** cung cấp **32 thanh ghi số nguyên đa năng (`x0`–`x31`)**, mỗi thanh ghi rộng **64 bit** (8 byte), kèm một thanh ghi **Program Counter (`pc`)** độc lập không nằm trong nhóm `x0–x31` và hoàn toàn không có thanh ghi cờ (`Flags`) như `RFLAGS` của x86-64.

Điểm thiên tài đầu tiên nằm ở **`x0` (`zero`)**: thanh ghi `x0` được nối cứng vào đất (`0`) ở cấp độ phần cứng — mọi phép đọc `x0` luôn trả về `0`, mọi phép ghi vào `x0` bị phần cứng bỏ qua êm ái. Chỉ một quyết định nhỏ này giúp RISC-V loại bỏ hàng tá lệnh riêng lẻ thừa thãi trong tập lệnh:
- Xóa một thanh ghi không cần lệnh `clr rd`, chỉ cần `add rd, x0, x0` (hoặc `addi rd, x0, 0`).
- Sao chép thanh ghi không cần lệnh `mov rd, rs`, chỉ cần `addi rd, rs, 0` (`mv rd, rs`).
- Tạo lệnh rỗng `nop` chỉ cần `addi x0, x0, 0` (`0x00000013`).
- Nhảy không điều kiện không cần lệnh `jmp` tách biệt mà dùng `jal x0, offset` (lưu địa chỉ trả về vào `x0`, tức vứt bỏ!).

Bảng dưới đây liệt kê toàn bộ **32 thanh ghi RV64I** cùng tên gọi ABI và vai trò trong quy ước gọi hàm chuẩn **LP64D**:

| Thanh ghi | Tên ABI | Vai trò Quy ước Gọi hàm | Bên Bảo toàn (*Saver*) | Ghi chú Vi kiến trúc / Nhân OS |
| :--- | :--- | :--- | :--- | :--- |
| `x0` | `zero` | Hằng số `0` cứng | Không ghi được | Loại bỏ hàng loạt lệnh chuyên biệt dư thừa |
| `x1` | `ra` | Return Address | **Caller-saved** | Đích trả về mặc định của `jal` / `jalr` (`ret` đọc `x1`) |
| `x2` | `sp` | Stack Pointer | **Callee-saved** | Luôn căn chỉnh 16 byte theo ABI chuẩn |
| `x3` | `gp` | Global Pointer | Bất biến toàn cục | Trỏ giữa vùng dữ liệu tĩnh `.sdata` (±2 KiB) |
| `x4` | `tp` | Thread Pointer | Bất biến luồng | Trong `xv6-os` dùng lưu `hartid` của lõi CPU |
| `x5–x7` | `t0–t2` | Temporaries 0–2 | **Caller-saved** | Thanh ghi nháp; `t0` thường dùng làm đích tạm cho `jalr` |
| `x8` | `s0 / fp` | Saved Reg 0 / Frame Ptr | **Callee-saved** | Có thể làm con trỏ khung ngăn xếp (`fp`) khi debug |
| `x9` | `s1` | Saved Register 1 | **Callee-saved** | Hàm con muốn dùng phải đẩy lên stack trước rồi khôi phục |
| `x10–x11` | `a0–a1` | Args 0–1 / Return Values | **Caller-saved** | Truyền 2 tham số đầu và trả về tối đa 128 bit kết quả |
| `x12–x17` | `a2–a7` | Function Args 2–7 | **Caller-saved** | Truyền tham số thứ 3..8; `a7` chứa mã syscall (`ecall`) |
| `x18–x27` | `s2–s11` | Saved Registers 2–11 | **Callee-saved** | 10 thanh ghi giữ giá trị xuyên suốt các lời gọi hàm con |
| `x28–x31` | `t3–t6` | Temporaries 3–6 | **Caller-saved** | Nhóm thanh ghi nháp bổ sung (tránh phải tràn stack) |

Ngoài tập số nguyên, nếu chip hỗ trợ phần mở rộng **F/D** (dấu phẩy động đơn/kép chuẩn có trong `RV64GC`), CPU có thêm **32 thanh ghi dấu phẩy động `f0`–`f31`** (`ft0–ft11`, `fs0–fs11`, `fa0–fa7`) rộng 64 bit hoàn toàn tách biệt với `x0–x31`.

Các nhóm lệnh cốt lõi của **RV64I** rất cô đọng:
- **Số học & Logic thanh ghi–thanh ghi (`OP`, `OP-32`):** `add`, `sub`, `sll` (dịch trái logic), `srl` (dịch phải logic), `sra` (dịch phải số học giữ dấu), `slt` / `sltu` (đặt 1 nếu nhỏ hơn), `xor`, `or`, `and`. Các biến thể hậu tố `w` (`addw`, `subw`, `sllw`) chỉ tính trên 32 bit thấp rồi **mở rộng dấu** ra đủ 64 bit cho đúng ngữ nghĩa kiểu `int` trong C.
- **Số học với Hằng số tức thời (`OP-IMM`, `OP-IMM-32`):** `addi`, `slti`, `sltiu`, `xori`, `ori`, `andi`, `slli`, `srli`, `srai` (và bản `w` 32-bit). Hằng số 12-bit có dấu trong phạm vi $[-2048, +2047]$.
- **Đọc / Ghi Bộ nhớ (`LOAD`, `STORE`):** Kiểu **Little-Endian**. Đọc có dấu mở rộng ra 64-bit (`lb` 1B, `lh` 2B, `lw` 4B, `ld` 8B), đọc không dấu chèn bit `0` (`lbu`, `lhu`, `lwu`), và ghi (`sb`, `sh`, `sw`, `sd`).
- **Rẽ nhánh & Nhảy (`BRANCH`, `JAL`, `JALR`):** So sánh trực tiếp hai thanh ghi và nhảy tương đối theo `pc`: `beq`, `bne`, `blt`, `bge`, `bltu`, `bgeu` (phạm vi nhảy $\pm 4\text{ KiB}$); nhảy không điều kiện và lưu địa chỉ kế tiếp `pc + 4` vào `rd` với `jal` ($\pm 1\text{ MiB}$) và nhảy gián tiếp qua thanh ghi `jalr rd, offset(rs1)`.

### Lớp 3 — Đánh giá 2026 & Trade-offs

Việc tách đôi 32 thanh ghi `x` và 32 thanh ghi `f` (với `x0` cứng bằng 0) tạo ra sự cân bằng cực kỳ hợp lý: 32 thanh ghi vừa đủ giữ phần lớn biến cục bộ trong Register File mà không bị phình trường địa chỉ thanh ghi quá 5 bit ($2^5 = 32$), trong khi giữ Register File nhỏ gọn giúp thời gian truy xuất ở tầng Decode/Issue nhanh và tiết kiệm điện năng hơn hẳn các kiến trúc 64 hay 128 thanh ghi kiến trúc. Một đánh đổi nhỏ là khi không có thanh ghi cờ, lệnh rẽ nhánh `beq`/`blt` gộp cả bước so sánh và tính địa chỉ đích vào một lệnh, đặt áp lực lên đường găng tầng Execute nếu muốn giải quyết nhánh sớm.

---

## 2. Giải phẫu 6 Khuôn Lệnh 32-bit (`R / I / S / B / U / J`) & Pseudo-Instructions

### Lớp 1 — Bài toán & Trực giác thực tế

Vì sao một lệnh 32-bit của RISC-V không để gọn 12 bit hằng số (Immediate) của lệnh nhảy có điều kiện `beq` hoặc 20 bit của `jal` nằm liền mạch một chỗ, mà lại xé lẻ và xáo trộn vị trí các bit như một trò xếp hình? Câu trả lời không phải do ngẫu hứng — mọi bit trong 6 khuôn lệnh đều được cố định vị trí một cách khắt khe để **rút ngắn đường găng giải mã phần cứng xuống gần bằng 0**.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Toàn bộ tập lệnh RV64I 32-bit chỉ xoay quanh **6 định dạng duy nhất**:

```text
 31       25 24   20 19   15 14   12 11        7 6        0
+-----------+-------+-------+-------+-----------+----------+
|  funct7   |  rs2  |  rs1  | funct3|    rd     |  opcode  |  R-type (ALU reg-reg)
+-----------+-------+-------+-------+-----------+----------+
|    imm[11:0]      |  rs1  | funct3|    rd     |  opcode  |  I-type (ALU imm, Load, JALR)
+-----------+-------+-------+-------+-----------+----------+
| imm[11:5] |  rs2  |  rs1  | funct3| imm[4:0]  |  opcode  |  S-type (Store: sb/sh/sw/sd)
+-----------+-------+-------+-------+-----------+----------+
|i[12|10:5] |  rs2  |  rs1  | funct3|i[4:1|11]  |  opcode  |  B-type (Branch: beq/bne/blt)
+-----------+-------+-------+-------+-----------+----------+
|            imm[31:12]             |    rd     |  opcode  |  U-type (lui, auipc)
+-----------------------------------+-----------+----------+
|  imm[20 | 10:1 | 11 | 19:12]      |    rd     |  opcode  |  J-type (jal)
+-----------------------------------+-----------+----------+
```

Hãy quan sát 4 nguyên tắc thiết kế phần cứng kiệt xuất ẩn trong sơ đồ bit trên:

1. **Cố định vị trí thanh ghi nguồn `rs1` (`[19:15]`), `rs2` (`[24:20]`) và đích `rd` (`[11:7]`):** Trên mọi khuôn lệnh có dùng thanh ghi đó, vị trí bit không bao giờ dịch chuyển. Nhờ vậy, ngay tại chu kỳ đầu tiên của tầng Decode (`ID`), **bộ đọc Register File lấy ngay địa chỉ `inst[19:15]` và `inst[24:20]` để đọc giá trị hai thanh ghi ra trước khi mạch giải mã `opcode[6:0]` kịp hiểu đó là lệnh cộng, lệnh lưu hay lệnh rẽ nhánh!** Điều này loại bỏ hoàn toàn các tầng MUX chọn trường thanh ghi nguồn khỏi đường găng tầng Decode.
2. **Bit dấu luôn nằm ở bit 31 (`inst[31]`):** Để mở rộng dấu một hằng số `imm` 12-bit hay 20-bit lên đủ 64 bit, phần cứng chỉ cần lặp lại đúng dây nối `inst[31]` vào 52 (hoặc 44) bit cao mà không cần chờ biết lệnh thuộc định dạng `I`, `S`, `B`, `U` hay `J`.
3. **Biệt danh vị trí bit cho B-type và J-type:** Định dạng `B` chỉ là biến thể dịch trái 1 bit của `S` (vì mọi lệnh trên RV64I/RVC đều căn chỉnh ít nhất 2 byte, nên bit `imm[0]` luôn bằng `0` không cần lưu!), chỉ đẩy bit `imm[11]` sang vị trí bit 7 để các bit còn lại `imm[10:5]` và `imm[4:1]` khớp hoàn toàn với đường dây của `S-type`. Tương tự, `J-type` giữ `imm[19:12]` và `imm[10:1]` ở vị trí gần giống `U-type` và `I-type` để giảm tối đa độ rộng bộ MUX hợp nhất hằng số Immediate.
4. **Cơ chế tạo hằng số 32-bit và địa chỉ 64-bit (`lui`/`auipc` + `addi`):** Vì một lệnh `I-type` chỉ chứa nổi 12 bit hằng số (`[-2048, +2047]`), để nạp một hằng số 32-bit bất kỳ (ví dụ `0x12345678`) hoặc địa chỉ toàn cục, trình biên dịch dùng cặp hai lệnh giả (*pseudo-instructions*):
   - **`li rd, imm32` (Load Immediate):** Tách thành `lui rd, upper20` (nạp 20 bit cao vào bit `[31:12]` và xóa 12 bit thấp, mở rộng dấu lên 64 bit) + `addi rd, rd, lower12`. Lưu ý bẫy tinh tế: nếu bit 11 của `lower12` bằng `1` (tức `lower12 >= 0x800`, bị hiểu thành số âm khi sign-extend trong `addi`!), trình biên dịch tự động cộng `+1` vào `upper20` để bù trừ hoàn hảo!
   - **`la rd, symbol` (Load Address — Position-Independent Code):** Thay `lui` bằng **`auipc rd, delta_hi20`** (*Add Upper Immediate to PC*: lấy `pc + (imm20 << 12)`) rồi cộng bù `addi rd, rd, delta_lo12`. Cơ chế này cho phép mã máy chạy độc lập vị trí ở bất kỳ địa chỉ ảo nào (tương tự `RIP-relative` trên x86-64).

:::concept Giải phẫu Kỹ thuật: Kiểm chứng Mã hóa Thực tế Lệnh `auipc + addi` & `beq`
Giả sử nhãn biến toàn cục `counter` nằm tại `0x00402810`, còn lệnh `auipc t0, ...` đang đứng tại `pc = 0x00400100`:
- Khoảng cách tương đối cần nhảy: $\Delta = \text{0x00402810} - \text{0x00400100} = \text{0x2710}$.
- Tách 12 bit thấp: `0x710` (`+1808`, bit 11 bằng `0` nên dương). 20 bit cao: `0x00002`.
- Lệnh 1: `auipc t0, 0x2` $\to t_0 = \text{0x400100} + \text{0x2000} = \text{0x402100}$.
- Lệnh 2: `addi t0, t0, 0x710` $\to t_0 = \text{0x402100} + \text{0x710} = \text{0x402810}$ (trúng phóc!).
Nếu địa chỉ đích là `0x00402900`, $\Delta = \text{0x2800}$, 12 bit thấp `0x800` có dấu âm `-2048` (`0xFFFFFFFFFFFFF800`), khi đó trình biên dịch nâng 20 bit cao lên `0x3`: `0x400100 + 0x3000 + (-2048) = 0x402900`!
:::

```python
# file: rv64i_pseudo_and_lui.py -> Kiểm chứng tách cặp 20-bit/12-bit có bù dấu của RISC-V
def split_hi20_lo12(target_val):
    lo12 = target_val & 0xFFF
    if lo12 >= 0x800:
        lo12 -= 0x1000  # Trở thành số âm trong [-2048, -1]
    hi20 = ((target_val - lo12) >> 12) & 0xFFFFF
    # Mô phỏng sign-extension 32-bit của lui rồi cộng addi
    hi_sext = hi20 << 12
    if hi_sext & 0x80000000:
        hi_sext -= 0x100000000
    reconstructed = hi_sext + lo12
    return hi20, lo12, reconstructed

for val in [0x12345678, 0x12345ABC, 0xDEADBEEF]:
    hi, lo, rec = split_hi20_lo12(val)
    signed_val = val - 0x100000000 if (val & 0x80000000) else val
    print(f"val=0x{val:08X} ({signed_val:11d}) -> lui 0x{hi:05X}, addi {lo:+5d} -> rec={rec} (match={rec == signed_val})")
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Thiết kế 6 khuôn mẫu lệnh của RV64I được cộng đồng kiến trúc máy tính đánh giá là sạch và nhất quán nhất trong lịch sử ISA thương mại. Điểm đánh đổi duy nhất của việc gò cứng mọi lệnh vào 32 bit là **mật độ mã nhị phân (code density)** kém hơn x86 hoặc Thumb-2 khoảng 25–30%, làm tăng áp lực lên bộ nhớ đệm lệnh `L1i`. RISC-V đã giải quyết triệt để bài toán này bằng phần mở rộng **Compressed `RVC`**.

---

## 3. Quy ước Gọi hàm (Calling Convention) & Tập lệnh Nén RVC (16-bit)

### Lớp 1 — Bài toán & Trực giác thực tế

Một hàm C gọi một hàm con khác, rồi hàm con đó lại gọi tiếp đệ quy hoặc gọi `printf`: nếu mọi hàm đều tự do ghi đè 32 thanh ghi, biến cục bộ và địa chỉ trả về `ra` của hàm cha sẽ bốc hơi tức thì. Ngược lại, nếu mỗi hàm đều lưu toàn bộ 32 thanh ghi lên bộ nhớ Stack thì hiệu năng sẽ sụp đổ. **ABI Calling Convention** chia đôi trách nhiệm bảo toàn thanh ghi giữa **Caller** (hàm gọi) và **Callee** (hàm được gọi), đồng thời định chuẩn cách dựng khung ngăn xếp (*Stack Frame*) 16-byte trên `sp`.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Trong chuẩn **LP64D** của RISC-V 64-bit:
- Thanh ghi `sp` luôn hướng về địa chỉ thấp khi cấp phát Stack Frame và **bắt buộc chia hết cho 16 byte** tại mọi điểm gọi hàm (`call` / `jal`).
- **Hàm lá (Leaf Function — không gọi hàm nào khác):** Chỉ cần dùng các thanh ghi `t0–t6` và `a0–a7` (Caller-saved) mà không phải đẩy `ra` hay `s0–s11` ra bộ nhớ RAM/Stack — thực thi siêu nhanh chỉ trong vài thanh ghi.
- **Hàm không phải lá (Non-Leaf Function):** Bắt buộc tạo Stack Frame bằng cách trừ `sp` ở *Prologue*, lưu `ra` (và các `s*` mà hàm này sẽ chạm tới), rồi khôi phục lại y nguyên và cộng trả `sp` ở *Epilogue* trước khi chạy lệnh `ret` (`jalr zero, 0(ra)`).

```riscv
# Hàm đệ quy tính giai thừa: int64_t fact(int64_t n) -> a0 = n
# Non-leaf function: bắt buộc bảo toàn ra (x1) và s0 (x8) trên khung Stack 16 byte
fact:
    addi sp, sp, -16         # Cấp phát 16 byte trên stack (căn chỉnh 16B)
    sd   ra, 8(sp)           # Lưu địa chỉ quay về của hàm cha
    sd   s0, 0(sp)           # Lưu thanh ghi callee-saved s0

    mv   s0, a0              # Giữ n trong s0 vì lời gọi đệ quy sẽ ghi đè a0
    li   t0, 1
    ble  a0, t0, .base_case  # Nếu n <= 1 nhảy sang trường hợp cơ sở

    addi a0, a0, -1          # Tham số đệ quy: a0 = n - 1
    call fact                # Gọi đệ quy: auipc+jalr ra, ghi đè ra và a0
    mul  a0, s0, a0          # a0 = n * fact(n - 1) (mở rộng M: mul)
    j    .epilogue

.base_case:
    li   a0, 1               # Trả về 1 trong a0

.epilogue:
    ld   s0, 0(sp)           # Khôi phục s0
    ld   ra, 8(sp)           # Khôi phục ra
    addi sp, sp, 16          # Giải phóng khung stack
    ret                      # Nhảy về jalr x0, 0(ra)
```

**Tập lệnh Nén 16-bit (`RVC` — Extension C):** Quan sát thực tế mã máy của hàng triệu dòng chương trình cho thấy hơn 60% số lệnh thực thi chỉ lặp đi lặp lại vài mẫu cực kỳ quen thuộc: `addi rd, rd, imm nhỏ`, `ld/sd` dựa trên `sp` hoặc 8 thanh ghi phổ biến, `mv`, `add`, `j`, `ret`, và nhánh `beqz`/`bnez`. Phần mở rộng **C** nén những lệnh này từ **32 bit xuống đúng 16 bit** (2 byte, nhận biết nhờ 2 bit cuối `[1:0] != 2'b11`, trong khi mọi lệnh 32-bit đều kết thúc bằng `2'b11`):
- Không dùng đủ 32 thanh ghi: các lệnh `c.lw`, `c.ld`, `c.sw`, `c.sd` dùng trường thanh ghi **3-bit** chỉ đánh địa chỉ cho 8 thanh ghi phổ biến nhất `x8–x15` (`s0–s1`, `a0–a5`) — đó là lý do trình biên dịch luôn ưu tiên cấp phát biến nóng vào `a0–a5` và `s0–s1`!
- Một số lệnh nén ép 2 toán hạng (`c.add rd, rs2` tương đương `add rd, rd, rs2`) hoặc gán ngầm `x2` (`sp`) làm thanh ghi nền (`c.ldsp`, `c.sdsp`, `c.addi16sp`).
- **Giải nén trong phần cứng:** Khác với chế độ Thumb cũ của ARM (phải chuyển mode bộ giải mã và sinh hai bộ lệnh song song), **mỗi lệnh RVC 16-bit ánh xạ 1–1 trực tiếp vào đúng một lệnh RV64I 32-bit**. Trong đường ống CPU, một bộ giải nén tổ hợp siêu nhỏ đặt ngay trước tầng Decode tự động bung lệnh 16-bit thành 32-bit trong chưa đầy vài cổng logic, giúp cả phần cứng lẫn phần mềm đồng thời hưởng lợi giảm **25%–30% kích thước nhị phân** và giảm mạnh tỷ lệ **L1i Cache Miss**.

```text
Mạch Giải nén RVC 16-bit -> RV64I 32-bit ngay trước tầng Decode (0 chu kỳ phạt):

   Lệnh từ L1i (16-bit: c.add s0, a0 | opcode[1:0] = 2'b10)
       15  12 11   7 6   2 1 0
      +------+------+-----+---+
      | 1001 |  s0  | a0  | 10|   (2 byte -> tiết kiệm 50% bộ nhớ lệnh!)
      +------+------+-----+---+
                 │
                 ▼  [Bộ giải nén tổ hợp RVC Decompressor]
      +---------+-----+-----+-----+----+--------+
      | 0000000 |  a0 |  s0 | 000 | s0 |0110011 |   (add s0, s0, a0 — 4 byte chuẩn!)
      +---------+-----+-----+-----+----+--------+
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Sự kết hợp `RV64I + M + A + F + D + C` tạo thành nền tảng **`RV64GC`** (với `G` = `IMAFD + Zicsr + Zifencei`), trở thành chuẩn mặc định cho toàn bộ hệ điều hành Linux, BSD, Android và **`xv6-os`**. Năm 2026, chuẩn hồ sơ **RVA23** tiếp tục bổ sung thêm nén chuỗi mã hóa mới **`Zcb`/`Zcmp`** (nén nhiều cặp `push/pop` prologue/epilogue thành một lệnh 16-bit duy nhất) để cạnh tranh trực diện mật độ mã với ARM64 trong các chip nhúng và bộ nhớ đệm hạn chế.

---

## 4. Chế độ Đặc quyền (`M / S / U`), Bẫy `ecall` & Thanh ghi `CSR` — Cầu nối trực tiếp sang `xv6-os`

### Lớp 1 — Bài toán & Trực giác thực tế

Nếu một ứng dụng người dùng bình thường có thể tự ý ghi đè thanh ghi quản lý bảng trang hay tắt ngắt đồng hồ phần cứng, bất kỳ tiến trình lỗi hoặc mã độc nào cũng có thể chiếm quyền toàn bộ máy tính. Phần cứng RISC-V thiết lập **3 vòng bảo vệ đặc quyền phần cứng** tách biệt quyền hạn giữa firmware khởi động (**Machine**), nhân hệ điều hành (**Supervisor**) và ứng dụng người dùng (**User**), giao tiếp qua một tập thanh ghi đặc biệt gọi là **CSR (Control and Status Registers)**.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Ba chế độ đặc quyền của RISC-V được phân cấp chặt chẽ theo quyền lực từ thấp lên cao:

```text
+-----------------------------------------------------------------------+
|  U-Mode (User Mode — Mức 0, quyền thấp nhất)                          |
|  - Chạy ứng dụng user-space (shell, compiler, web server).            |
|  - BỊ CẤM chạm CSR hệ thống và bảng trang; vi phạm -> sinh Trap.      |
+-----------------------------------+-----------------------------------+
                                    │  Lệnh `ecall` / Page Fault / Ngắt Timer
                                    ▼  (Nhảy vào `stvec`, lưu PC vào `sepc`)
+-----------------------------------+-----------------------------------+
|  S-Mode (Supervisor Mode — Mức 1, Nhân Hệ điều hành: xv6 / Linux)     |
|  - Quản lý bộ nhớ ảo Sv39 qua CSR `satp`, lập lịch tiến trình.        |
|  - Xử lý trap, syscall và ngắt ngoài qua bộ điều khiển PLIC.          |
|  - Trả về U-Mode bằng lệnh `sret`.                                    |
+-----------------------------------+-----------------------------------+
                                    │  Lệnh `ecall` từ S-Mode (SBI Call)
                                    ▼  (Nhảy vào `mtvec`)
+-----------------------------------+-----------------------------------+
|  M-Mode (Machine Mode — Mức 3, quyền cao nhất: Bootloader / OpenSBI)  |
|  - Toàn quyền phần cứng; khởi tạo chip lúc bật nguồn (reset vector).  |
|  - Ủy quyền bẫy và ngắt cho S-Mode qua `medeleg` và `mideleg`.        |
+-----------------------------------------------------------------------+
```

Không giống `x0–x31` dùng chung cho tính toán, hệ thống **CSR** sử dụng không gian địa chỉ 12-bit riêng (tối đa 4096 thanh ghi) truy cập thông qua các lệnh chuyên biệt trong phần mở rộng `Zicsr` (`csrr rd, csr` để đọc, `csrw csr, rs` để ghi, `csrrw` để hoán đổi nguyên tử). Dưới đây là 6 thanh ghi **Supervisor CSR** cốt lõi mà bạn sẽ gặp lại ở từng trang mã nguồn trong **`xv6-os` (`Ch.02` và `Ch.04`)**:

| CSR | Vai trò Phần cứng | Khi có Trap (`ecall` / Fault / IRQ) từ User vào Kernel (`xv6-os`) |
| :--- | :--- | :--- |
| **`sstatus`** | Thanh ghi Trạng thái Supervisor | Phần cứng tự động xóa bit `SIE` (tắt ngắt tạm thời), chép `SIE` cũ vào `SPIE`, và ghi mức đặc quyền cũ (`0` = U-mode) vào bit `SPP`. |
| **`stvec`** | Supervisor Trap Vector Base | Lưu địa chỉ hàm xử lý bẫy trong nhân (trong `xv6-os`, `stvec` trỏ tới `uservec` trong trang Trampoline để chuyển ngữ cảnh). |
| **`sepc`** | Supervisor Exception PC | Phần cứng tự động lưu địa chỉ `pc` của lệnh gây ngoại lệ (hoặc lệnh `ecall` để nhân cộng `+4` rồi mới `sret` quay lại lệnh kế tiếp!). |
| **`scause`** | Supervisor Trap Cause | Mã nguyên nhân bẫy: bit 63 = `1` nếu là Ngắt bất đồng bộ (*Interrupt*: Timer/External), bit 63 = `0` nếu là Ngoại lệ đồng bộ (*Exception*: `8` = `ecall` từ U-mode, `12/13/15` = Page Fault). |
| **`stval`** | Supervisor Trap Value | Thông tin phụ đi kèm: địa chỉ ảo bị lỗi khi xảy ra Page Fault, hoặc chính từ lệnh không hợp lệ nếu gặp Illegal Instruction. |
| **`satp`** | Supervisor Address Translation & Protection | Thanh ghi xương sống của Bộ nhớ Ảo: giữ chế độ phân trang `MODE` (`8` = `Sv39`), mã `ASID`, và **44 bit số khung trang vật lý (`PPN`) của bảng trang gốc**. |

Hãy theo dõi từng bước xảy ra trong phần cứng khi một tiến trình User chạy lệnh **`ecall`** (lời gọi hệ thống như `write()` trong C):
1. Phần cứng kiểm tra đang ở `U-mode` (`SPP` được ghi bằng `0`), lưu `pc` của lệnh `ecall` vào `sepc`, ghi mã nguyên nhân `8` (*Environment call from U-mode*) vào `scause`, tắt cờ cho phép ngắt `sstatus.SIE = 0` để tránh lồng trap mất kiểm soát, nâng mức đặc quyền nội bộ của lõi CPU lên `S-mode`, và nạp `pc <- stvec`.
2. Toàn bộ bước trên xảy ra **trong phần cứng**, không tốn một dòng mã hệ điều hành nào, và đáng chú ý là **phần cứng RISC-V KHÔNG tự động lưu `x1–x31` hay đổi con trỏ ngăn xếp `sp`**! Nhân hệ điều hành (như đoạn mã `trampoline.S` trong `xv6-os`) phải tự dùng `csrrw a0, sscratch, a0` để tráo một thanh ghi mồi sang `trapframe`, cất toàn bộ 31 thanh ghi người dùng rồi nạp bảng trang nhân vào `satp`.
3. Khi nhân phục vụ xong syscall, nhân tăng `sepc += 4` (để không gọi lại chính `ecall`), khôi phục thanh ghi người dùng và gọi lệnh **`sret`**: phần cứng lập tức phục hồi quyền đặc quyền về `sstatus.SPP`, mở lại cờ ngắt và nhảy `pc <- sepc`.

:::modern2026 Chuẩn RVA23 & Mở rộng Đặc quyền Hiện đại 2024–2026 | status=evolved
Khi RISC-V tiến từ thiết bị nhúng sang máy chủ đám mây năm 2026, tầng đặc quyền đã được bổ sung thêm ba phần mở rộng quan trọng có mặt trong cấu hình RVA23 và QEMU/Linux hiện đại:
1. **Extension `H` (Hypervisor):** Thêm trạng thái ảo hóa `HS` (Hypervisor-extended Supervisor) và `VS/VU` (Virtual Supervisor/User) hỗ trợ phân trang 2 giai đoạn (*G-stage* + *VS-stage*) để chạy KVM/hypervisor tốc độ native.
2. **Extension `Sstc`:** Cho phép S-mode trực tiếp đặt hẹn giờ qua thanh ghi `stimecmp` mà không cần gọi `ecall` nhờ M-mode/OpenSBI làm trung gian mỗi nhịp tick — đây cũng chính là nâng cấp có trong **`xv6-os` Rev 4 (2024)**.
3. **CFI Phần cứng (`Zicfilp` & `Zicfiss`) và `AIA` (Advanced Interrupt Architecture):** Thêm Shadow Stack phần cứng và Landing Pad chống tấn công ROP/JOP ngay ở tầng ISA, song hành với bộ điều khiển ngắt phân tán IMSIC/APLIC thay cho PLIC cũ trên các máy chủ đa lõi lớn.
:::

---

## Tổng kết Chương 2

Chương 2 đã hoàn thiện bức tranh hợp đồng phần mềm–phần cứng của **RISC-V RV64I**: 32 thanh ghi đều đặn với `x0` cứng bằng 0, 6 khuôn mẫu lệnh cố định vị trí `rs1`/`rs2` và bit dấu giúp mạch giải mã nhẹ tênh, quy ước ABI 16-byte stack frame, tập nén RVC 16-bit tiết kiệm 25%–30% kích thước mã và ba vòng đặc quyền `M/S/U` cùng 6 thanh ghi CSR dẫn thẳng sang cơ chế `Trap` và phân trang của nhân `xv6-os`. Nhưng câu hỏi lớn tiếp theo là: khi phần cứng đọc từng từ lệnh 32-bit ấy lên, làm thế nào CPU thực thi chúng với tốc độ tiệm cận **1 lệnh mỗi chu kỳ** thay vì đợi từng lệnh chạy từ đầu tới cuối? **Chương 3** sẽ mổ xẻ bộ xử lý đường ống 5 tầng và toàn bộ nghệ thuật giải quyết xung đột.
