# Chương 0: Hành trình Toàn trình của một Câu lệnh C — Từ Bit Vật lý đến Nhân Hệ điều hành

Khi viết một dòng mã C tưởng chừng vô hại như `a[i] = b + c;`, phần lớn lập trình viên chỉ nhìn thấy ba biến số nguyên được cộng lại rồi gán vào một phần tử mảng. Nhưng ngay bên dưới lớp cú pháp gọn gàng đó là cả một dây chuyền kỹ thuật khổng lồ chạy trong vài nanô-giây: trình biên dịch hạ câu lệnh thành chuỗi chỉ thị nhị phân 32-bit cố định của kiến trúc **RISC-V RV64I**, bộ xử lý kéo các từ máy ấy qua đường ống **5 tầng (`IF → ID → EX → MEM → WB`)** trong khi vẫn tránh xung đột dữ liệu giữa các lệnh kề nhau, địa chỉ ảo của mảng `a[i]` được dịch tức thời qua bộ đệm **TLB** sang địa chỉ vật lý, và bộ nhớ đệm **L1/L2/L3 Cache** giữ nguyên cả khối **64 byte** thay vì một số nguyên đơn lẻ trong khi giao thức **MESI** âm thầm phối hợp với các lõi CPU còn lại để bảo đảm không lõi nào đọc phải dữ liệu cũ.

Chương nhập môn này không vội ném hàng trăm công thức mạch logic hay hàng chục tên thanh ghi vào bạn. Thay vào đó, chúng ta sẽ đi xuyên suốt một hành trình **End-to-End** hoàn chỉnh cho đúng một câu lệnh `a[i] = b + c;`, tự tay chạy 4 đoạn mã kiểm chứng bằng C và Python để "nhìn tận mắt" từng bit dữ liệu dưới đáy phần cứng, làm rõ những hiểu lầm phổ biến nhất của người mới, rồi vẽ ra bản đồ tri thức dẫn từ Chương 1 đến Chương 6 và bắc cầu thẳng sang nhân hệ điều hành **MIT xv6-os**.

---

## 1. Hành trình End-to-End của câu lệnh `a[i] = b + c;`

Hãy tưởng tượng một hàm C đơn giản xử lý mảng số nguyên 64-bit (`int64_t`) chạy trên bộ xử lý RISC-V 64-bit (`RV64GC`):

```c
#include <stdint.h>

void add_store(int64_t *a, int64_t i, int64_t b, int64_t c) {
    a[i] = b + c;
}
```

Giả sử tại thời điểm hàm `add_store` được gọi: con trỏ nền `a` mang địa chỉ ảo `0x00000000_00401000` nằm trong thanh ghi `a0` (`x10`), chỉ số `i = 3` nằm trong `a1` (`x11`), `b = 15` nằm trong `a2` (`x12`), và `c = -4` nằm trong `a3` (`x13`). Chỉ một phép gán `a[3] = 15 + (-4)` sẽ kích hoạt lần lượt **6 tầng cơ chế phần cứng** dưới đây.

```text
Mã C:       a[i] = b + c;   (a = 0x401000, i = 3, b = 15, c = -4)
               │
               ▼ [Tầng 1: Biểu diễn Dữ liệu & ALU — Ch.01]
               │  15  = 0x000000000000000F
               │  -4  = 0xFFFFFFFFFFFFFFFC (Bù 2: đảo bit + 1)
               │  Cộng nhị phân 64-bit qua Carry-Lookahead Adder -> 11 (0x0B)
               ▼
Mã máy:     [1] add  t0, a2, a3      (0x00d602b3) -> t0 = 11
RV64I       [2] slli t1, a1, 3       (0x00359313) -> t1 = 3 << 3 = 24 byte
(Ch.02)     [3] add  t1, a0, t1      (0x00650333) -> t1 = 0x401000 + 24 = 0x401018
            [4] sd   t0, 0(t1)       (0x00533023) -> ghi 8 byte t0 vào [0x401018]
               │
               ▼ [Tầng 2: Đường ống 5 Tầng & Forwarding — Ch.03]
               │  IF -> ID -> EX -> MEM -> WB
               │  Lệnh [1] tính t0 xong tại cuối EX; lệnh [4] nhận ngay
               │  hoặc lệnh [3] lấy t1 từ [2] qua đường Forwarding EX/MEM -> EX!
               ▼
Dịch địa chỉ:[Tầng 3: MMU & Hardware TLB (Sv39) — Ch.05]
               │  Địa chỉ ảo VA = 0x00000000_00401018
               │  VPN = 0x000000401 | Offset trang 4 KiB = 0x018
               │  TLB Hit -> Khung trang vật lý PPN = 0x080200 -> PA = 0x80200018
               ▼
Bộ nhớ đệm:  [Tầng 4: Cache L1D 64B Line & Cắt bit — Ch.04]
               │  PA = 0x80200018 -> Offset = 0x18 (byte 24..31 trong Line 64B)
               │  Index chọn Set | Tag kiểm tra khớp khối [0x80200000..0x8020003F]
               ▼
Đa lõi:      [Tầng 5: Giao thức Nhất quán MESI — Ch.05]
               │  Lõi 0 phát BusRdX (Read-For-Ownership) nếu line đang Shared/Invalid
               │  Các lõi khác chuyển bản sao sang Invalid -> Lõi 0 giữ Modified
               ▼
Lưu trữ:     Dữ liệu 0x0B nằm trong L1D Cache (Write-Back), chỉ ghi xuống DRAM
             khi dòng Cache bị đẩy ra (Eviction) hoặc có lõi khác yêu cầu đọc.
```

Hãy quan sát thật kỹ từng mắt xích trong sơ đồ trên:

1. **Từ dòng điện và bit bù 2 đến phép cộng không cần mạch trừ (`Ch.01`):** Số âm `-4` không được lưu bằng một dấu trừ tách rời. Phần cứng dùng hệ **bù hai (Two's Complement)** trên 64 bit: `-4` là `0xFFFFFFFFFFFFFFFC`. Nhờ vậy, bộ số học **ALU** dùng đúng một mạch cộng **Carry-Lookahead Adder (CLA)** để cộng `0x000000000000000F + 0xFFFFFFFFFFFFFFFC`, sinh bit nhớ tràn ra ngoài phạm vi 64 bit bị bỏ đi và để lại đúng `0x000000000000000B` (`11`). Tín hiệu điện trong ALU phải hoàn tất lan truyền qua hàng chục cổng logic trước **Setup Time** của cạnh lên xung nhịp kế tiếp.
2. **Hợp ngữ tinh giản RV64I (`Ch.02`):** Trình biên dịch `gcc` hoặc `clang` không phát ra một lệnh duy nhất kiểu "lấy địa chỉ `a + i*8` rồi cộng `b + c` rồi ghi thẳng ra RAM" như lối thiết kế CISC. Theo triết lý **Load-Store** của RISC-V, phép nhân chỉ số mảng `i * sizeof(int64_t)` trở thành phép dịch trái `slli t1, a1, 3` (`3 * 8 = 24`), phép cộng địa chỉ là `add t1, a0, t1`, và phép ghi xuống bộ nhớ bắt buộc đi qua lệnh `sd t0, 0(t1)` (*Store Doubleword*). Mọi lệnh trên đều có chiều dài **đúng 32 bit** (4 byte) tuân theo khuôn mẫu bit cực kỳ đều đặn giúp mạch giải mã phần cứng gọn nhẹ hơn hẳn x86-64.
3. **Đường ống 5 tầng và đường nối tắt Forwarding (`Ch.03`):** Trong chuỗi 4 lệnh trên, lệnh `[3]` `add t1, a0, t1` cần giá trị `t1` mà lệnh `[2]` `slli t1, a1, 3` vừa tính. Nếu CPU đợi lệnh `[2]` đi hết tầng `MEM` và ghi vào tập thanh ghi ở tầng `WB` rồi lệnh `[3]` mới đọc ra ở tầng `ID`, đường ống sẽ bị tắc 2 chu kỳ. Thay vào đó, mạch **Forwarding (Bypassing)** kéo dây nối trực tiếp từ thanh ghi đệm `EX/MEM` ở đầu ra ALU quay ngược về cổng vào ALU của lệnh `[3]`, giúp chuỗi 4 lệnh trôi liên tục không mất bất kỳ chu kỳ chờ nào. Ngược lại, nếu trước đó có một lệnh đọc từ RAM `ld a2, 0(s0)` ngay sát lệnh `add t0, a2, a3`, dữ liệu từ L1 Cache chỉ có vào cuối tầng `MEM`, buộc phần cứng chèn 1 chu kỳ bong bóng **Load-Use Stall**.
4. **Dịch địa chỉ ảo qua TLB phần cứng (`Ch.05`):** Địa chỉ `0x401018` mà lệnh `sd` tính ra là **địa chỉ ảo (Virtual Address)** riêng của tiến trình, không phải vị trí thật trên thanh RAM DDR5. Khối **MMU** tách 12 bit thấp (`0x018`) làm độ lệch trong trang 4 KiB và tra phần số trang ảo **VPN** (`0x401`) trong bộ đệm **TLB**. Nếu trúng (TLB Hit), quá trình dịch sang địa chỉ vật lý `0x80200018` chỉ tốn 0–1 chu kỳ song song với bước tra cứu L1 Cache; nếu trượt (TLB Miss), bộ dò bảng trang phần cứng (**Hardware PTW**) phải tự động đọc lần lượt 3 cấp bảng trang **Sv39** trong RAM do thanh ghi đặc quyền `satp` trỏ tới — cơ chế cốt lõi mà nhân hệ điều hành `xv6-os` trực tiếp cấu hình.
5. **Từ một biến 8 byte tới khối Cache Line 64 byte (`Ch.04`):** Bộ nhớ đệm **L1 Data Cache** không bao giờ lấy về đúng 8 byte tại `0x80200018`. Nó lấy toàn bộ dải 64 byte liên tiếp `[0x80200000 .. 0x8020003F]` (tương ứng 8 phần tử `a[0]..a[7]`). Địa chỉ vật lý được cắt làm ba lát bit: 6 bit thấp (`Byte Offset`) chọn đúng 8 byte của `a[3]`, nhóm bit giữa (`Set Index`) chọn ngăn tập hợp, và các bit cao (`Tag`) xác nhận đúng vùng RAM đang nằm trong ngăn đó. Nhờ kỹ thuật **VIPT (Virtually Indexed, Physically Tagged)**, L1 Cache tra được tập hợp ngay từ bit của địa chỉ ảo trước cả khi TLB trả về địa chỉ vật lý đầy đủ.
6. **Bắt tay đa lõi MESI và rào chắn bộ nhớ (`Ch.05` & `Ch.06`):** Nếu Lõi 1 tình cờ cũng đang đọc mảng `a` (chẳng hạn đọc `a[4]` nằm cùng dòng 64 byte từ `0x80200000` đến `0x8020003F`), Lõi 0 muốn ghi vào `a[3]` bắt buộc phải phát tín hiệu `BusRdX` trên mạng liên kết nội bộ để vô hiệu hóa bản sao của Lõi 1 (`Shared -> Invalid`) trước khi tự chuyển trạng thái dòng Cache của mình sang `Modified`. Nếu Lõi 1 lại liên tục ghi vào `a[4]` trong khi Lõi 0 ghi vào `a[3]`, hai biến hoàn toàn khác nhau trong code C vẫn gây ra **False Sharing**, làm dòng Cache bị giật qua lại giữa hai lõi với tốc độ sụp giảm hàng chục lần.

---

## 2. Bản đồ Kiến thức Toàn sách (Knowledge Map)

Cuốn sách này được thiết kế thành **6 chương chuyên sâu (`Ch.01`–`Ch.06`)** đi từ mạch số và dữ liệu nhị phân dưới đáy lên tập lệnh RISC-V, rồi leo qua từng tầng vi kiến trúc CPU hiện đại. Mỗi phần trong hành trình `a[i] = b + c` ở trên tương ứng trực tiếp với một chương trong bản đồ dưới đây:

| Chương | Chủ đề Trụ cột | Câu hỏi Trọng tâm được Giải đáp | Cầu nối Sách khác trong Kho |
| :--- | :--- | :--- | :--- |
| **`Ch.01`** | **Biểu diễn Dữ liệu, Số học & Logic Số** | Vì sao `0.1 + 0.2 != 0.3` theo IEEE 754? Số bù 2 tràn như thế nào? Tại sao mạch cộng Carry-Lookahead và ngân sách `Setup/Hold Time` giới hạn xung nhịp GHz? | Tiền đề từ `lang-c-cpp` (`Ch.00` bitwise, kiểu số nguyên); nền tảng mạch đồng bộ cho `lang-verilog-sv` |
| **`Ch.02`** | **Tập lệnh RISC-V RV64I, ABI & Đặc quyền** | 32 thanh ghi RV64I và 6 khuôn lệnh 32-bit được sắp xếp bit ra sao để phần cứng giải mã siêu nhanh? Lệnh nén `RVC` 16-bit hoạt động thế nào? Chế độ `M/S/U` và `CSR` vận hành bẫy phần cứng ra sao? | Bàn đạp trực tiếp sang **`xv6-os` (`Ch.02`, `Ch.04`)** về chế độ đặc quyền, `ecall`, `satp`, `stvec` |
| **`Ch.03`** | **Đường ống 5 Tầng, Hazards & Branch Prediction** | Đường ống `IF-ID-EX-MEM-WB` nâng thông lượng ra sao? Đường nối tắt Forwarding triệt tiêu xung đột dữ liệu thế nào và vì sao Load-Use vẫn kẹt 1 nhịp? Bộ dự đoán nhánh BHT/BTB/GShare/TAGE và Spectre hoạt động ra sao? | Tham chiếu khái niệm dự đoán rẽ nhánh sang `agner-optimizing-assembly` (`Ch.04` x86-64) |
| **`Ch.04`** | **Phân cấp Bộ nhớ & Vi kiến trúc Cache** | Cách cắt bit `Tag \| Index \| Offset` cho một cấu hình Cache bất kỳ? Vì sao Direct-Mapped bị xung đột thrashing, Set-Associative giải quyết thế nào? Phân biệt 3C Misses, LRU/PLRU, Write-Back và điều kiện 4 KiB của VIPT? | Bổ trợ trực tiếp cho `agner-optimizing-assembly` (`Ch.05` Data Alignment & Cache) |
| **`Ch.05`** | **Đa lõi MESI, Nhất quán Bộ nhớ & TLB Phần cứng** | Máy trạng thái `M/E/S/I` chuyển đổi trên bus ra sao? Vì sao hai thread ghi vào hai biến kề nhau lại chậm 10x (False Sharing)? Khác biệt TSO vs RVWMO (`fence`) và cơ chế TLB/ASID/Sv39 PTW? | Bắt cặp chặt với **`xv6-os` (`Ch.03` Sv39 Page Table & `Ch.06` Spinlocks/RVWMO)** và `ostep` |
| **`Ch.06`** | **OoO Overview, Mở rộng RVV 1.0 & Hệ sinh thái 2026** | Tomasulo & Reorder Buffer (ROB) biến đổi mã tuần tự thành thực thi song song ra sao? Vector bất biến độ dài `RVV 1.0` vượt trội SIMD cố định ở điểm nào? Chiplet UCIe & silicon RISC-V năm 2026? | Đối chiếu SIMD x86-64 trong `agner-optimizing-assembly` (`Ch.06`) và GPU SIMT trong `lang-gpu-cuda-triton-wgsl` |

---

## 3. Tự kiểm chứng Thực hành: 4 Công cụ Khám phá Bit, Lệnh & Cache

Kiến trúc máy tính sẽ trở nên trừu tượng nếu chỉ đọc định nghĩa trên giấy. Hãy lưu và chạy thử **4 đoạn mã tự kiểm chứng dưới đây** ngay trên máy của bạn bằng `gcc`/`g++` và `python3` (không cần phần cứng RISC-V thật cũng chạy được ngay phần lớn logic giải phẫu bit và thực nghiệm bộ nhớ đệm).

### Thực nghiệm 1: Giải phẫu từng bit chuẩn IEEE 754 `float32` (`sign | exponent | mantissa`)

Đoạn chương trình C23/C17 nhỏ này ép kiểu vùng nhớ của một số thực 32-bit sang `uint32_t` bằng `memcpy` (an toàn tuyệt đối theo chuẩn Strict Aliasing) để bóc trần 1 bit dấu, 8 bit mũ lệch bias 127 và 23 bit phần định trị:

```c
// file: ieee754_unpack.c -> gcc -O2 -Wall ieee754_unpack.c -o ieee754_unpack && ./ieee754_unpack
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <math.h>

static void inspect_f32(float x) {
    uint32_t bits = 0;
    memcpy(&bits, &x, sizeof(bits));
    uint32_t sign = (bits >> 31) & 1U;
    uint32_t exp  = (bits >> 23) & 0xFFU;
    uint32_t frac = bits & 0x7FFFFFU;

    const char *kind = "Normal";
    int unbiased = (int)exp - 127;
    if (exp == 0 && frac == 0) { kind = "Zero"; unbiased = 0; }
    else if (exp == 0)         { kind = "Subnormal"; unbiased = -126; }
    else if (exp == 0xFF && frac == 0) { kind = "Infinity"; }
    else if (exp == 0xFF)      { kind = "NaN"; }

    printf("val=%12g | hex=0x%08X | S=%u | E=%3u (2^%+4d) | F=0x%06X | %s\n",
           x, bits, sign, exp, unbiased, frac, kind);
}

int main(void) {
    inspect_f32(0.1f);
    inspect_f32(0.2f);
    inspect_f32(0.1f + 0.2f);
    inspect_f32(0.3f);
    inspect_f32(-13.625f);
    inspect_f32(1.0e-40f);
    inspect_f32(0.0f / 0.0f);
    return 0;
}
```

Khi chạy chương trình, bạn sẽ thấy ngay bằng chứng không thể chối cãi: `0.1f` (`0x3DCCCCCD`) cộng với `0.2f` (`0x3E4CCCCD`) cho ra `0x3E99999A`, tình cờ trùng đúng `0.3f` ở độ chính xác 32-bit nhưng sai lệch ở phần đuôi `double` 64-bit (`0.1 + 0.2 = 0.30000000000000004`). Đồng thời `1.0e-40f` có trường `E = 0` và `F = 0x0116C2` — rơi vào vùng **Subnormal** để tránh tụt thẳng xuống số 0.

### Thực nghiệm 2: Bộ giải mã Từng bit Mã máy RV64I (`R / I / S / B`) bằng Python

Không cần trình mô phỏng nặng nề, một script Python 35 dòng đủ sức bóc tách các trường bit `opcode`, `rd`, `rs1`, `rs2`, `funct3`, `funct7` và tái ghép các bit hằng số `imm` bị đảo trật tự của lệnh RISC-V 32-bit:

```python
# file: rv64i_decode.py -> python3 rv64i_decode.py
def sext(val, bits):
    sign = 1 << (bits - 1)
    return (val ^ sign) - sign

def decode_rv64i(word):
    op = word & 0x7F
    rd = (word >> 7) & 0x1F
    f3 = (word >> 12) & 0x7
    rs1 = (word >> 15) & 0x1F
    rs2 = (word >> 20) & 0x1F
    f7 = (word >> 25) & 0x7F

    if op == 0x33:    # R-type: add / sub / sll / xor ...
        return f"R-type op=0x{op:02x} rd=x{rd} rs1=x{rs1} rs2=x{rs2} f3={f3} f7=0x{f7:02x}"
    elif op in (0x03, 0x13, 0x67):  # I-type: ld / addi / jalr
        imm = sext(word >> 20, 12)
        return f"I-type op=0x{op:02x} rd=x{rd} rs1=x{rs1} f3={f3} imm={imm}"
    elif op == 0x23:  # S-type: sd / sw / sb
        imm_raw = ((word >> 25) << 5) | ((word >> 7) & 0x1F)
        imm = sext(imm_raw, 12)
        return f"S-type op=0x{op:02x} rs1=x{rs1} rs2=x{rs2} f3={f3} imm={imm}"
    elif op == 0x63:  # B-type: beq / bne / blt
        imm_raw = (((word >> 31) & 1) << 12) | (((word >> 7) & 1) << 11) \
                | (((word >> 25) & 0x3F) << 5) | (((word >> 8) & 0xF) << 1)
        imm = sext(imm_raw, 13)
        return f"B-type op=0x{op:02x} rs1=x{rs1} rs2=x{rs2} f3={f3} offset={imm:+d}"
    return f"Other  op=0x{op:02x}"

samples = [
    ("add a0, a1, a2", 0x00C58533),
    ("ld  a0, 16(a1)", 0x0105B503),
    ("sd  a0, 24(a1)", 0x00A5BC23),
    ("beq a0, a1, +12", 0x00B50663),
]
for asm, enc in samples:
    print(f"{asm:18s} -> 0x{enc:08X} -> {decode_rv64i(enc)}")
```

Chú ý điểm tinh tế trong kết quả giải mã: dù thuộc 4 định dạng khác nhau (`R`, `I`, `S`, `B`), thanh ghi nguồn thứ nhất `rs1` (`x11` hoặc `x10`) luôn cố định ở bit `[19:15]`, và thanh ghi nguồn thứ hai `rs2` luôn nằm ở bit `[24:20]`. Chương 2 sẽ giải thích vì sao quyết định thiết kế này giúp mạch đọc Register File không bao giờ phải chờ bộ giải mã Opcode xong xuôi.

### Thực nghiệm 3: Biên dịch chéo sang Hợp ngữ RISC-V thật (Cross-Compiler + QEMU)

Nếu bạn đang dùng Linux (hoặc WSL2 trên Windows), chỉ cần hai gói công cụ chuẩn là có thể biên dịch mã C ở Mục 1 xuống mã máy RISC-V 64-bit thực thụ và soi từng byte lệnh bằng `objdump`:

```bash
# Cài toolchain biên dịch chéo RV64GC & trình giả lập QEMU (Ubuntu/Debian/WSL2)
sudo apt update && sudo apt install -y gcc-riscv64-linux-gnu qemu-user binutils-riscv64-linux-gnu

# Biên dịch file C ở Mục 1 thành object file RV64GC có bật tối ưu -O2
riscv64-linux-gnu-gcc -O2 -march=rv64gc -mabi=lp64d -c add_store.c -o add_store.o

# Giải mã ngược (disassemble) xem mã máy hex + lệnh RV64I / RVC
riscv64-linux-gnu-objdump -d -M no-aliases add_store.o
```

Thêm cờ `-M no-aliases` sẽ ép `objdump` hiển thị tên lệnh gốc thay vì các lệnh giả (*pseudo-instructions*) như `mv` hay `ret` (chẳng hạn `ret` thực chất là `jalr zero, 0(ra)`).

### Thực nghiệm 4: Bộ cắt bit Cache & Thử nghiệm False Sharing đa luồng

Đoạn Python cắt bit địa chỉ vật lý dưới đây giúp bạn kiểm chứng ngay cách phần cứng chia một địa chỉ 32-bit thành ba trường `Tag | Set Index | Byte Offset` cho cấu hình L1 Cache 32 KiB, 8-way, line 64B (rồi sau đó đo trực tiếp sụp đổ hiệu năng của **False Sharing** khi hai luồng ghi vào hai biến nằm sát nhau):

```python
# file: cache_slice.py -> python3 cache_slice.py
import math

def slice_address(addr, cache_kb=32, ways=8, line_bytes=64):
    total_bytes = cache_kb * 1024
    num_sets = total_bytes // (ways * line_bytes)
    offset_bits = int(math.log2(line_bytes))
    index_bits = int(math.log2(num_sets))
    offset = addr & ((1 << offset_bits) - 1)
    index = (addr >> offset_bits) & ((1 << index_bits) - 1)
    tag = addr >> (offset_bits + index_bits)
    return tag, index, offset, index_bits, offset_bits

for addr in [0x80200018, 0x8020003C, 0x80200040, 0x80201018]:
    tag, idx, off, ib, ob = slice_address(addr)
    print(f"PA=0x{addr:08X} -> Tag=0x{tag:05X} | SetIndex={idx:2d} ({ib}b) | Offset={off:2d} ({ob}b)")
```

Kết hợp cùng một bài test C11 nhỏ sử dụng `pthread` (hoặc `std::thread` trong C++11+) ghi 200 triệu lần vào hai biến `volatile uint64_t` đặt liền kề (`offset +0` và `+8`, chung một Cache Line 64 byte) so với đặt cách nhau `alignas(64)` (hai Cache Line riêng biệt), bạn sẽ tận mắt đo được tốc độ chênh nhau từ 5 đến 15 lần dù tổng số phép tính số học y hệt nhau. Chúng ta sẽ mổ xẻ cơ chế `BusRdX` đằng sau hiện tượng này ở Chương 5.

---

## 4. Những Hiểu lầm Kinh điển của Người mới & Lộ trình Đọc

:::tip Gỡ bỏ 4 hiểu lầm phổ biến nhất về Kiến trúc CPU & Bộ nhớ
1. **"CPU 5.0 GHz luôn nhanh hơn CPU 3.5 GHz":** Xung nhịp (Clock Frequency) chỉ đo số nhịp đập mỗi giây, không đo lượng công việc hoàn thành mỗi nhịp (**IPC** — Instructions Per Cycle). Theo phương trình kinh điển $\text{Time} = \text{IC} \times \text{CPI} \times T_{\text{clk}}$, một vi kiến trúc đường ống sâu hơn nhưng rẽ nhánh đoán sai liên tục hoặc trượt Cache nhiều có thể tốn $\text{CPI} = 3.0$, chậm hơn hẳn một lõi thiết kế thông minh đạt $\text{CPI} = 0.7$ ở xung nhịp thấp hơn.
2. **"L1 Cache chỉ nạp đúng biến `int` 4 byte mà chương trình yêu cầu":** Sai hoàn toàn. Đơn vị truyền tải nhỏ nhất giữa RAM và Cache là cả một **Cache Line 64 byte** liên tiếp. Do đó, duyệt mảng tuần tự (`a[0], a[1], ...`) tận dụng trọn vẹn 15 số `int` kế tiếp đã có sẵn trong dòng Cache vừa nạp (Spatial Locality), còn nhảy cóc qua con trỏ danh sách liên kết (`linked list`) phung phí 56/64 byte băng thông mỗi lần trượt Cache.
3. **"Lệnh máy thực thi tuần tự từng dòng đúng như mã C":** Với CPU In-Order 5 tầng đơn giản, các lệnh gối đầu nhau qua 5 công đoạn; còn trên CPU hiện đại dùng thuật toán Tomasulo/ROB (Out-of-Order), phần cứng sẵn sàng giải mã và thực thi trước các lệnh phía sau nằm độc lập trong khi một lệnh đọc RAM phía trước đang bị treo chờ Cache Miss, miễn là kết quả cuối cùng được cam kết (Commit) đúng thứ tự.
4. **"Đoạn code chạy đúng trên x86-64 chắc chắn an toàn trên RISC-V đa lõi":** Máy tính x86-64 dùng mô hình bộ nhớ chặt **TSO**, âm thầm bảo vệ nhiều lỗi thiếu đồng bộ của người viết khóa không tường minh. Trái lại, RISC-V dùng mô hình bộ nhớ yếu **RVWMO**: hai thao tác đọc/ghi độc lập có thể bị phần cứng đảo thứ tự quan sát trên lõi khác nếu bạn quên lệnh `fence` hoặc cờ `Acquire`/`Release`.
:::

:::note Lộ trình Đọc theo Trình độ & Cầu nối Trực tiếp sang `xv6-os`
- **Bạn mới học Hệ thống (đã biết C cơ bản trong `lang-c-cpp` Ch.00):** Đọc tuần tự từ **Chương 1 → Chương 2 → Chương 3 → Chương 4 → Chương 5 → Chương 6**. Sau Chương 3, 4 và 5, nhớ mở ngay 3 **Interactive Labs** tương tác để tự bấm từng chu kỳ đường ống, tự cắt bit địa chỉ Cache và quan sát dòng Cache MESI đổi màu khi hai lõi giành quyền ghi.
- **Bạn muốn tiến thẳng sang lập trình Hệ điều hành (`xv6-os`):** Tập trung đặc biệt vào **Chương 2** (32 thanh ghi ABI RV64I, chế độ đặc quyền `M/S/U`, lệnh `ecall`/`sret` và các thanh ghi `CSR` như `stvec`, `sepc`, `scause`, `satp`), phần **Hardware TLB & Sv39 Page Table Walker** ở **Chương 5**, và mô hình bộ nhớ yếu **RVWMO / `fence`** ở **Chương 5**. Khi nắm vững ba mảnh ghép này, toàn bộ Chương 2, 3, 4 và 6 của cuốn **`xv6-os`** (tổ chức nhân, phân trang Sv39, bẫy Trap/Trampoline và Spinlock bằng `amoswap`) sẽ khớp vào nhau tự nhiên như các bánh răng đồng hồ.
- **Bạn đã có nền tảng C/C++ muốn tối ưu hiệu năng sâu hơn trên x86-64:** Sau khi hoàn thành **Chương 3, 4, 5, 6** của cuốn sách này để nắm vững nguyên lý gốc về Pipeline, Cache VIPT, MESI và OoO Tomasulo, hãy đọc tiếp cuốn **`agner-optimizing-assembly`** (`Ch.04`–`Ch.06`) để đào sâu đặc thù vi kiến trúc x86-64 (Micro-op Cache, 4K Aliasing, AVX2/AVX-512 và đếm PMC).
:::

---

## Tổng kết Chương 0

Một câu lệnh C bình thường luôn là giao ước gián tiếp giữa lập trình viên và bốn lớp phần cứng: **số học nhị phân (`Ch.01`)**, **tập lệnh & đặc quyền (`Ch.02`)**, **đường ống thực thi (`Ch.03`)**, và **hệ thống phân cấp bộ nhớ — đa lõi — dịch địa chỉ ảo (`Ch.04`–`Ch.05`)**, trước khi mở rộng sang **thực thi loạn thứ tự và tăng tốc vector/AI (`Ch.06`)**. Bước sang **Chương 1**, chúng ta bắt đầu từ tầng nền móng vật lý thấp nhất: làm thế nào các bit `0` và `1` biểu diễn chính xác số nguyên âm, số thực dấu phẩy động IEEE 754, và chuyển hóa thành các cổng logic, bộ cộng siêu tốc Carry-Lookahead cùng thanh ghi đồng bộ theo nhịp đồng hồ.
