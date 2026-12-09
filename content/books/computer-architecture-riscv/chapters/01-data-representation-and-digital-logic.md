# Chương 1: Biểu diễn Dữ liệu, Số học Máy tính & Mạch Logic Số

Mọi hệ điều hành, trình biên dịch hay mô hình AI hàng trăm tỷ tham số cuối cùng đều quy về điện áp cao/thấp chạy trên dây đồng và transistor MOSFET bên trong đế silicon. Nếu không hiểu cách số nguyên âm được nén vào bit, vì sao số thực dấu phẩy động đánh mất độ chính xác ở biên nhỏ nhất, và tại sao một mạch cộng 64-bit phải vắt kiệt thời gian trong đúng một phần tư nano-giây của xung nhịp 4 GHz, lập trình viên hệ thống sẽ mãi coi phần cứng như một chiếc hộp đen thần kỳ. Chương này giải phẫu toàn bộ tầng đáy đó qua ba khối trụ cột: **số học số nguyên bù 2**, **chuẩn dấu phẩy động IEEE 754** và **mạch logic tổ hợp – tuần tự**.

---

## 1. Số nguyên Có dấu Bù 2 (Two's Complement) & Bẫy Tràn số (Overflow)

### Lớp 1 — Bài toán & Trực giác thực tế

Một máy tính 64-bit chỉ biết lưu trữ dãy bit `0` và `1`, hoàn toàn không có ký hiệu `-` riêng biệt trong thanh ghi. Nếu ta chọn giải pháp ngây thơ nhất là dành 1 bit cao nhất làm bit dấu (Sign-Magnitude: `0` là dương, `1` là âm), hệ thống ngay lập tức vướng hai thảm họa: tồn tại tới hai số không (`+0` và `-0`) làm rối loạn câu lệnh so sánh `if (x == 0)`, và mạch cộng phải tách rời khỏi mạch trừ khiến ALU phức tạp gấp đôi. Hệ **bù hai (Two's Complement)** giải quyết triệt để cả hai bài toán: chỉ có duy nhất một biểu diễn cho số `0`, và phép trừ $A - B$ biến thành phép cộng $A + (\sim B + 1)$ trên cùng một phần cứng duy nhất.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Với thanh ghi độ rộng $N$ bit (trên RV64I là $N = 64$, hoặc $N = 32$ cho các lệnh hậu tố `W` như `addw`), bit trọng số cao nhất $b_{N-1}$ mang trọng số âm $-2^{N-1}$, còn mọi bit còn lại mang trọng số dương bình thường:

$$V = -b_{N-1} \cdot 2^{N-1} + \sum_{i=0}^{N-2} b_i \cdot 2^i$$

Dải giá trị biểu diễn của số nguyên có dấu $N$-bit bất đối xứng: từ $-2^{N-1}$ đến $+2^{N-1} - 1$. Cụ thể trên 8-bit là $[-128, +127]$, trên 32-bit là $[-2{,}147{,}483{,}648, +2{,}147{,}483{,}647]$, và trên 64-bit là $[-2^{63}, +2^{63}-1]$.

```text
Vòng tròn số học 4-bit Bù 2 (N = 4, dải [-8 .. +7]):

           0000 (0)
      1111 (-1)   0001 (+1)
   1110 (-2)         0010 (+2)
  1101 (-3)           0011 (+3)
 1100 (-4)             0100 (+4)
  1011 (-5)           0101 (+5)
   1010 (-6)         0110 (+6)
      1001 (-7)   0111 (+7)  <-- Cộng +1 vượt ranh giới -> 1000 (-8)!
           1000 (-8)         <-- Số âm nhỏ nhất: -(-8) vẫn là -8!
```

Tính chất bất đối xứng tại `-8` (`0x80000000` ở 32-bit hoặc `0x8000000000000000` ở 64-bit) sinh ra hai cơ chế quan trọng trong tập lệnh RISC-V:

1. **Mở rộng dấu (Sign Extension) khi nạp từ RAM:** Khi một lệnh đọc 8-bit có dấu `lb rd, 0(rs1)` hoặc 32-bit `lw rd, 0(rs1)` nạp giá trị vào thanh ghi 64-bit của RV64I, phần cứng sao chép bit dấu ($b_7$ hoặc $b_{31}$) lấp đầy toàn bộ các bit cao lên tới bit 63. Chẳng hạn giá trị `-4` ở 8-bit (`0xFC`) khi nạp vào thanh ghi 64-bit qua `lb` trở thành `0xFFFFFFFFFFFFFFFC`, giữ nguyên giá trị `-4`; trong khi lệnh đọc không dấu `lbu` chèn toàn số `0` thành `0x00000000000000FC` (`+252`).
2. **Phát hiện Tràn số (Overflow) bằng phần mềm trên RISC-V:** Khác với x86-64 có thanh ghi cờ `RFLAGS` (chứa cờ `CF` và `OF` tự bật sau mỗi phép cộng), **RISC-V cố ý không có thanh ghi cờ** để loại bỏ nút thắt phụ thuộc ghi chung trong đường ống và OoO. Thay vào đó, tràn số không dấu (*unsigned wraparound*) của `add t0, a0, a1` được phát hiện chỉ bằng 1 lệnh `sltu t1, t0, a0` (nếu tổng nhỏ hơn một số hạng tức là đã quay vòng); còn tràn số có dấu (*signed overflow*) khi cộng hai số cùng dấu cho ra kết quả trái dấu được kiểm tra gọn qua lệnh `slt` hoặc phép XOR dấu.

:::concept Giải phẫu Kỹ thuật: Vì sao `-INT_MIN == INT_MIN` và bẫy Chia `INT_MIN / -1`
Với số nguyên 32-bit `int32_t`, giá trị nhỏ nhất là `INT32_MIN = -2147483648` (`0x80000000`). Áp dụng công thức bù 2 để đổi dấu `~x + 1`: đảo bit `0x80000000` cho ra `0x7FFFFFFF`, cộng thêm `1` lại quay đúng về `0x80000000`!

Hệ quả thực tế nghiêm trọng nhất xảy ra ở phép chia: kết quả toán học của $(-2^{63}) / (-1)$ là $+2^{63}$, vượt quá giá trị dương lớn nhất $+2^{63}-1$. Trên x86-64, lệnh `idiv` ném ngoại lệ `#DE` (Divide Error, làm sập chương trình bằng `SIGFPE`). Ngược lại, **RISC-V tuyệt đối không bao giờ sinh bẫy ngoại lệ khi chia cho 0 hay tràn chia**: theo chuẩn ISA RV64M, `div` cho kết quả `INT64_MIN / -1` trả về chính `INT64_MIN`, còn `x / 0` trả về toàn bit `1` (`-1` với có dấu, `UINT64_MAX` với không dấu) để giữ cho đường ống CPU sạch bóng ngoại lệ số học!
:::

```c
// file: overflow_detect.c -> Kiểm tra tràn số có dấu/không dấu kiểu RISC-V (không cần Flags)
#include <stdio.h>
#include <stdint.h>
#include <stdbool.h>

static bool uadd64_overflow(uint64_t a, uint64_t b, uint64_t *out) {
    uint64_t sum = a + b;
    *out = sum;
    return sum < a; // Tương đương lệnh RV64I: add rd, a, b; sltu flag, rd, a
}

static bool sadd64_overflow(int64_t a, int64_t b, int64_t *out) {
    uint64_t ua = (uint64_t)a, ub = (uint64_t)b;
    uint64_t usum = ua + ub; // Dùng phép cộng không dấu để tránh UB trong C!
    *out = (int64_t)usum;
    // Tràn có dấu khi a và b cùng dấu NHƯNG tổng usum khác dấu với a
    return (((~(ua ^ ub)) & (ua ^ usum)) >> 63) != 0;
}

int main(void) {
    int64_t res = 0;
    int64_t x = INT64_MAX, y = 1;
    bool ov = sadd64_overflow(x, y, &res);
    printf("INT64_MAX + 1 = %lld (0x%016llX), signed_overflow=%d\n",
           (long long)res, (unsigned long long)res, ov);
    return 0;
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong C và C++, **tràn số nguyên có dấu là Undefined Behavior (UB)** — trình biên dịch `gcc`/`clang` có quyền giả định `a + 1 > a` luôn đúng để xóa bỏ cả nhánh kiểm tra bảo mật tràn bộ đệm! Đó là lý do các codebase hệ thống hiện đại năm 2026 (như nhân Linux dùng `-fno-strict-overflow` hoặc hàm `__builtin_add_overflow`, Rust với `checked_add`/`wrapping_add` tường minh) luôn tách bạch phép cộng vòng (*wraparound*) khỏi phép cộng kiểm tra tràn. Lựa chọn bỏ thanh ghi cờ trạng thái và bỏ bẫy chia của RISC-V vẫn giữ nguyên giá trị vàng trong thiết kế CPU hiện đại vì nó triệt tiêu một điểm tranh chấp thanh ghi ẩn trên các vi kiến trúc siêu vô hướng và OoO.

---

## 2. Chuẩn Dấu phẩy động IEEE 754 (`float32` / `float64`) & FMA

### Lớp 1 — Bài toán & Trực giác thực tế

Máy tính cần biểu diễn đồng thời những con số khổng lồ cỡ khoảng cách giữa các thiên hà ($\sim 10^{26}\text{ m}$) lẫn những con số cực nhỏ cỡ bán kính hạt nhân nguyên tử ($\sim 10^{-15}\text{ m}$) chỉ trong 32 hoặc 64 bit. Nếu dùng định dạng dấu phẩy tĩnh (*Fixed-Point*), độ rộng 32 bit không thể bao phủ nổi biên độ đó. Chuẩn **IEEE 754** giải bài toán này bằng ký hiệu khoa học nhị phân $(-1)^S \times M \times 2^E$: hy sinh độ chính xác tuyệt đối ở các số rất lớn để đổi lấy khoảng biểu diễn động rộng hàng trăm bậc lũy thừa, đồng thời chuẩn hóa các giá trị đặc biệt `Inf` và `NaN` để phép tính không sập giữa chừng.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Một số thực IEEE 754 gồm 3 trường bit xếp liên tiếp từ MSB xuống LSB: **Sign ($S$)**, **Exponent ($E_{\text{raw}}$)** và **Fraction / Mantissa ($F$)**:

```text
IEEE 754 Single Precision (float32 — 32 bit, Bias = 127):
 31  30        23 22                                            0
+---+------------+-----------------------------------------------+
| S | E_raw (8b) |               Fraction F (23 bit)             |
+---+------------+-----------------------------------------------+

IEEE 754 Double Precision (float64 — 64 bit, Bias = 1023):
 63  62              52 51                                      0
+---+------------------+-----------------------------------------+
| S |   E_raw (11b)    |            Fraction F (52 bit)          |
+---+------------------+-----------------------------------------+
```

Cách giải mã giá trị thực phụ thuộc hoàn toàn vào giá trị của trường số mũ $E_{\text{raw}}$:

| Loại giá trị | Điều kiện $E_{\text{raw}}$ | Điều kiện $F$ | Công thức giá trị thực (`float32`, Bias = 127) | Ý nghĩa Thiết kế |
| :--- | :--- | :--- | :--- | :--- |
| **Zero (`+0.0` / `-0.0`)** | $0$ (`0x00`) | $0$ | $(-1)^S \times 0$ | Giữ bit dấu để phân biệt tiệm cận $1/(+0) = +\infty$ và $1/(-0) = -\infty$ |
| **Subnormal (Dưới chuẩn)** | $0$ (`0x00`) | $\ne 0$ | $(-1)^S \times (0.F)_2 \times 2^{-126}$ | Bỏ bit ẩn `1.`; lấp đầy khoảng trống sát số `0` (**Gradual Underflow**) |
| **Normalized (Chuẩn hóa)** | $1 \dots 254$ | Bất kỳ | $(-1)^S \times (1.F)_2 \times 2^{E_{\text{raw}} - 127}$ | Bit `1.` ngầm định giúp tăng độ chính xác miễn phí lên 24 bit (hoặc 53 bit) |
| **Infinity (`+Inf` / `-Inf`)** | $255$ (`0xFF`) | $0$ | $(-1)^S \cdot \infty$ | Kết quả tràn biên trên (`1e38 * 10`) hoặc phép chia `1.0 / 0.0` |
| **NaN (Not-a-Number)** | $255$ (`0xFF`) | $\ne 0$ | Không phải số (`0.0 / 0.0`, `sqrt(-1)`) | Bit `F[22]=1` là Quiet NaN (`qNaN`); `F[22]=0` là Signaling NaN (`sNaN`) |

Hãy kiểm chứng bằng tay số `-13.625` sang chuẩn `float32`:
1. Bit dấu $S = 1$ vì là số âm.
2. Đổi phần nguyên $13_{10} = 1101_2$ và phần lẻ $0.625_{10} = 0.5 + 0.125 = 0.101_2 \implies 13.625_{10} = 1101.101_2$.
3. Chuẩn hóa dấu phẩy động sao cho chỉ còn đúng một chữ số `1` bên trái dấu chấm: $1.101101_2 \times 2^3$.
4. Tính số mũ lệch Bias: $E_{\text{raw}} = 3 + 127 = 130_{10} = 10000010_2$.
5. Bỏ bit ngầm `1.`, lấy phần lẻ 23 bit: $F = 10110100000000000000000_2 = \text{0x5A0000}$.
6. Ghép 32 bit: `1 | 10000010 | 1011010...0` = `0xC15A0000` (khớp tuyệt đối với kết quả chạy Thực nghiệm 1 ở Chương 0!).

Tại sao **Bias** (`127` hoặc `1023`) lại được chọn thay vì dùng số bù 2 cho $E_{\text{raw}}$? Vì khi biểu diễn số mũ không dấu tăng dần từ `0` đến `254` (hoặc `2046`), **so sánh hai số thực dương IEEE 754 tương đương hệt như so sánh hai số nguyên không dấu 32-bit!** Đây là lý do thuật toán Radix Sort trên mảng `float` hoặc so sánh phần cứng cực nhanh.

**Sai số làm tròn và Lệnh FMA (Fused Multiply-Add):** Khi cộng hai số thực chênh lệch lớn, phần cứng phải dịch bit số định trị của số nhỏ sang phải cho đồng bộ số mũ, làm rơi mất các bit thấp. Trong mô hình mặc định **Round-to-Nearest, Ties-to-Even**, nếu phần bị cắt bỏ đúng bằng một nửa (`0.5 ULP`), phần cứng làm tròn sao cho bit cuối cùng của kết quả là số chẵn nhằm triệt tiêu thiên lệch thống kê. Đặc biệt, tập lệnh RISC-V `RV64F`/`RV64D` cung cấp lệnh chuẩn **`fmadd.d rd, rs1, rs2, rs3`** ($rs1 \times rs2 + rs3$) thực hiện phép nhân rồi cộng với độ chính xác trung gian vô hạn trước khi làm tròn **duy nhất 1 lần** ở bước cuối. So với tách thành hai lệnh `fmul` + `fadd` (làm tròn 2 lần), **FMA** vừa nhanh hơn vừa tránh hiện tượng mất chữ số có nghĩa (*catastrophic cancellation*) khi tính tích vô hướng hoặc đa thức.

:::warning Cạm bẫy Bất ngờ của Số thực: Không có Tính Kết hợp & Đọc Chậm với Subnormal
- **Không kết hợp (`(a + b) + c != a + (b + c)`):** Thử chạy `(1e16 + (-1e16)) + 1.0` cho ra `1.0`, nhưng `1e16 + ((-1e16) + 1.0)` cho ra `0.0` vì `1.0` bị nuốt mất khi cộng với `-1e16` có ULP (khoảng cách giữa hai số liên tiếp) bằng `2.0`. Vì vậy cờ biên dịch `-ffast-math` cho phép trình biên dịch tự ý hoán đổi thứ tự cộng và dùng FMA ẩn danh có thể phá vỡ tái lập kết quả số học hoặc làm gãy kiểm tra `isnan()`.
- **`NaN != NaN`:** Theo chuẩn IEEE 754, mọi phép so sánh với `NaN` (`x == x`, `x < y`, `x > y`) đều trả về `false` (chỉ có `x != x` là `true`). Trên RISC-V, lệnh `feq.d` trả về `0` nếu một toán hạng là `NaN`.
- **Phạt hiệu năng Subnormal trên phần cứng cũ:** Một số lõi phần cứng cắt giảm mạch xử lý Subnormal để tiết kiệm transistor, đẩy phép tính Subnormal vào microcode trap gây chậm hơn 10–100 lần (đặc biệt trong xử lý âm thanh DSP nếu tín hiệu tắt dần). Trên RISC-V, chuẩn `RV64FD` yêu cầu tuân thủ IEEE 754 nhưng lập trình viên hiệu năng cao đôi khi bật chế độ *Flush-to-Zero* trên bộ tăng tốc nếu được phép.
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs

Năm 2026, chuẩn **IEEE 754-2019** vẫn là thước đo nền tảng không thể thay thế trong CPU đa năng (`float32`/`float64`), nhưng áp lực suy luận và huấn luyện AI/LLM đã làm bùng nổ các định dạng rút gọn không chuẩn hoặc nửa chuẩn: **FP16** (1+5+10), **BF16** (1+8+7 — giữ nguyên 8 bit mũ của `float32` để giữ nguyên dải động mà giảm một nửa diện tích mạch nhân), và **FP8 (E4M3 / E5M2)** trên các đơn vị Tensor / NPU. Dù số bit co lại, toàn bộ cơ chế Bias, Subnormal, `Inf/NaN` và phép nhân-cộng hợp nhất FMA đều bắt nguồn trực tiếp từ cấu trúc giải phẫu của IEEE 754.

---

## 3. Mạch Logic Tổ hợp & Tuần tự: Từ MUX, CLA đến Timing Budget

### Lớp 1 — Bài toán & Trực giác thực tế

Làm thế nào một chiếc máy tính thực hiện `a + b` rồi cất kết quả vào thanh ghi mà không bị trộn lẫn giữa chu kỳ trước và chu kỳ sau? Trong điện tử số, phần cứng tách rạch ròi thành hai họ mạch khác nhau về bản chất:
- **Mạch Tổ hợp (Combinational Logic):** Đầu ra **chỉ phụ thuộc tức thời vào đầu vào hiện tại** (giống hàm thuần túy không có trạng thái trong lập trình), ví dụ bộ chọn kênh **MUX**, mạch giải mã, và bộ số học **ALU**.
- **Mạch Tuần tự (Sequential Logic):** Có **bộ nhớ trạng thái nội tại** được đồng bộ hóa theo cạnh lên xung nhịp đồng hồ (*Clock Edge*), tiêu biểu là **D-Flip-Flop (D-FF)** cấu tạo nên các thanh ghi đường ống và **Máy Trạng thái Hữu hạn (FSM)**.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

#### Bộ dồn kênh (MUX) và Bộ cộng Nhìn trước Nhớ (Carry-Lookahead Adder — CLA)

Khối trung tâm của ALU cần tính toán phép cộng 64-bit, phép trừ (đảo bit $B$ và đặt bit nhớ đầu vào $C_{\text{in}} = 1$), các phép logic `AND/OR/XOR` và dịch bit, sau đó dùng **Multiplexer (MUX)** chọn đúng đầu ra theo mã điều khiển từ bộ giải mã lệnh.

Nếu xây bộ cộng 64-bit bằng cách nối đuôi 64 bộ cộng toàn phần (*Full Adder*) theo kiểu **Ripple-Carry Adder (RCA)**, bit nhớ $C_0$ phải lạch bạch đi qua 64 tầng cổng logic mới tới được $C_{64}$. Nếu mỗi tầng cổng trễ $30\text{ ps}$, đường găng cộng 64 bit sẽ mất tới $64 \times 60\text{ ps} \approx 3.84\text{ ns}$ — đẩy tần số tối đa của CPU xuống dưới $260\text{ MHz}$!

Để phá vỡ độ trễ $O(n)$ đó, các CPU thực tế dùng **Carry-Lookahead Adder (CLA)** hoặc cây tiền tố song song (*Kogge-Stone / Brent-Kung Adder*) rút độ trễ xuống $O(\log_2 n)$ dựa trên hai tín hiệu trung gian cho mỗi vị trí bit $i$:
- **Generate ($G_i = A_i \cdot B_i$):** Vị trí $i$ *tự sinh ra* bit nhớ bất chấp đầu vào $C_i$ bằng bao nhiêu (vì $1 + 1$ luôn có nhớ).
- **Propagate ($P_i = A_i \oplus B_i$ hoặc $A_i + B_i$):** Vị trí $i$ *cho phép truyền qua* bit nhớ $C_i$ từ tầng trước lên tầng sau.

Khi đó, bit nhớ $C_{i+1} = G_i + P_i \cdot C_i$. Triển khai đệ quy ra 4 bit liên tiếp:

```text
C1 = G0 + P0·C0
C2 = G1 + P1·G0 + P1·P0·C0
C3 = G2 + P2·G1 + P2·P1·G0 + P2·P1·P0·C0
C4 = G3 + P3·G2 + P3·P2·G1 + P3·P2·P1·G0 + P3·P2·P1·P0·C0
```

Mọi bit nhớ $C_1, C_2, C_3, C_4$ đều được tính **đồng thời trong độ sâu chỉ 2 tầng cổng logic AND-OR** thay vì chờ nối tiếp 4 tầng! Với cấu trúc CLA phân cấp 4-bit lồng 16-bit và 64-bit (hoặc cây tiền tố nhị phân 6 tầng $\log_2 64 = 6$), phép cộng 64-bit hoàn tất kịp thời trong một chu kỳ xung nhịp vài GHz.

#### D-Flip-Flop, Timing Budget (`Setup` & `Hold`) và FSM

Để kết quả của mạch tổ hợp không bị trôi tuột sang tầng kế tiếp lúc điện áp còn đang nhấp nháy, hai bên mạch tổ hợp được kẹp bằng các thanh ghi cấu tạo từ **D-Flip-Flop (D-FF)**. Tại đúng khoảnh khắc cạnh lên xung nhịp (`0 -> 1`), D-FF "chụp ảnh" tín hiệu đầu vào `D` và giữ cố định ở ngõ ra `Q` suốt cả chu kỳ tiếp theo.

```text
  [D-FF Nguồn] ──(t_cq)──► [ Mạch Tổ hợp (ALU / MUX) ] ──► [D-FF Đích]
                                    (t_comb)                   ▲
                                                               │
  Xung nhịp CLK:  _____/‾‾‾‾‾\_____ ... __________/‾‾‾‾‾\______│
                       ▲                          ▲
                    t = 0                   t = T_clk
                                           |<--t_su-->|<-t_h->|
                                            (D phải ổn định quanh cạnh lên!)
```

Sự ổn định vật lý của bất kỳ con chip nào bị trói chặt bởi hai bất đẳng thức thời gian **Static Timing Analysis (STA)**:

1. **Ràng buộc Chu kỳ Tối thiểu (`Setup Time` — $t_{\text{su}}$):** Dữ liệu từ `D-FF Nguồn` mất thời gian $t_{\text{cq}}$ (*Clock-to-Q*) để thoát ra khỏi flip-flop nguồn, cộng với độ trễ lớn nhất xuyên qua mạch tổ hợp $t_{\text{comb,max}}$, và phải tới cửa `D-FF Đích` **trước cạnh lên kế tiếp ít nhất một khoảng $t_{\text{su}}$** (cộng thêm độ lệch đồng hồ $t_{\text{skew}}$ giữa hai vị trí trên chip):
   $$T_{\text{clk}} \ge t_{\text{cq}} + t_{\text{comb,max}} + t_{\text{su}} + t_{\text{skew}}$$
   Ví dụ cụ thể: nếu $t_{\text{cq}} = 25\text{ ps}$, $t_{\text{comb,max}} = 190\text{ ps}$, $t_{\text{su}} = 20\text{ ps}$, và $t_{\text{skew}} = 15\text{ ps}$, thì chu kỳ đồng hồ ngắn nhất là $T_{\text{clk}} = 250\text{ ps}$, tương ứng tần số tối đa $F_{\max} = \frac{1}{250\text{ ps}} = 4.0\text{ GHz}$. Nếu bạn nhồi thêm một tầng MUX vào đường găng khiến $t_{\text{comb,max}}$ tăng lên $240\text{ ps}$, toàn bộ CPU tụt xuống còn $3.33\text{ GHz}$! Đây chính là động lực vật lý khiến chúng ta phải cắt đôi mạch thực thi dài bằng các thanh ghi đường ống ở Chương 3.
2. **Ràng buộc Không đổi Quá sớm (`Hold Time` — $t_{\text{h}}$):** Sau cạnh lên xung nhịp, dữ liệu cũ tại cửa vào `D-FF Đích` bắt buộc phải giữ nguyên thêm một khoảng $t_{\text{h}}$ để chốt đóng kín hoàn toàn:
   $$t_{\text{cq,min}} + t_{\text{comb,min}} \ge t_{\text{h}} + t_{\text{skew}}$$
   Lỗi vi phạm *Setup Time* có thể sửa tạm bằng cách hạ xung nhịp (giảm tần số GHz cho chip chạy chậm lại), nhưng **lỗi vi phạm *Hold Time* không phụ thuộc $T_{\text{clk}}$** — một khi bị hỏng Hold trên silicon, hạ xung nhịp xuống 1 MHz chip vẫn chạy sai hoàn toàn!

Từ tổ hợp D-FF và mạch tổ hợp, phần cứng tạo ra **Máy Trạng thái Hữu hạn (FSM — Finite State Machine)** để điều phối các bộ điều khiển phức tạp như bộ điều khiển Cache Miss hay bộ dò bảng trang: trạng thái hiện tại nằm trong nhóm D-FF (`State Register`), còn mạch tổ hợp Next-State tính trạng thái kế tiếp dựa trên trạng thái cũ và tín hiệu vào (máy **Moore** cho đầu ra chỉ phụ thuộc trạng thái hiện tại — an toàn Timing hơn; máy **Mealy** cho đầu ra phản ứng nhanh theo cả đầu vào hiện tại).

```python
# file: timing_and_cla_sim.py -> Tính Timing Budget Fmax và kiểm chứng CLA 4-bit
def timing_budget(t_cq_ps=25, t_comb_ps=190, t_su_ps=20, t_skew_ps=15):
    t_clk_ps = t_cq_ps + t_comb_ps + t_su_ps + t_skew_ps
    fmax_ghz = 1000.0 / t_clk_ps
    return t_clk_ps, fmax_ghz

def cla_4bit(a, b, cin=0):
    g = [( (a >> i) & 1 ) & ( (b >> i) & 1 ) for i in range(4)]
    p = [( (a >> i) & 1 ) ^ ( (b >> i) & 1 ) for i in range(4)]
    c = [cin, 0, 0, 0, 0]
    c[1] = g[0] | (p[0] & c[0])
    c[2] = g[1] | (p[1] & g[0]) | (p[1] & p[0] & c[0])
    c[3] = g[2] | (p[2] & g[1]) | (p[2] & p[1] & g[0]) | (p[2] & p[1] & p[0] & c[0])
    c[4] = g[3] | (p[3] & g[2]) | (p[3] & p[2] & g[1]) | (p[3] & p[2] & p[1] & g[0]) \
         | (p[3] & p[2] & p[1] & p[0] & c[0])
    s = sum(((p[i] ^ c[i]) << i) for i in range(4))
    return s, c[4], g, p

t_clk, fmax = timing_budget()
s, cout, g, p = cla_4bit(0b1101, 0b0111, cin=0) # 13 + 7 = 20 -> sum=4 (0b0100), cout=1
print(f"Timing Budget: T_clk_min={t_clk} ps -> F_max={fmax:.2f} GHz")
print(f"CLA 4-bit (13 + 7): sum={s} (0b{s:04b}), cout={cout}, G={g}, P={p}")
```

:::modern2026 Thực tế 2026: Bức tường Nhiệt/Công suất, Dark Silicon & STA Đa góc | status=valid
Định luật tỷ lệ thu nhỏ điện áp của Dennard đã kết thúc từ lâu: không thể thu nhỏ transistor mãi mà giữ nguyên mật độ công suất, tạo nên kỷ nguyên **Dark Silicon** (tại một thời điểm không thể bật đồng thời mọi khối trên chip ở xung nhịp cực đại vì tản nhiệt sẽ cháy). Các công cụ Static Timing Analysis (STA) năm 2026 phải kiểm tra hàng trăm kịch bản **PVT corners** (Process – Voltage – Temperature) cộng thêm hiện tượng **aging / IR drop** ở tiến trình 3 nm – 2 nm. Thay vì cố kéo $F_{\max}$ lên 7–8 GHz bằng mạch đường găng quá ngắn (làm tăng gấp bội tiêu thụ điện năng động $P = \alpha C V^2 f$), xu hướng kiến trúc 2026 ưu tiên mở rộng song song ở mức hợp lý (nhiều đường ống hơn, vector rộng RVV 1.0, bộ tăng tốc NPU chuyên biệt) trong khi giữ xung nhịp tối ưu quanh mức 3.0–5.2 GHz.
:::

---

## Tổng kết Chương 1

Chương 1 đã dựng xong lớp móng vật lý của máy tính: **bù hai** thống nhất số học có dấu và triệt tiêu mạch trừ; **IEEE 754** dùng bias, bit ẩn và vùng Subnormal để cân bằng dải động với độ chính xác trong khi FMA chỉ làm tròn một lần; và sự phân tách giữa **mạch tổ hợp** (`MUX`, `CLA`) với **mạch tuần tự** (`D-FF`, `FSM`) bị ràng buộc bởi bất đẳng thức thời gian `Setup/Hold`. Nhờ hiểu giới hạn $T_{\text{clk}}$ của đường găng tổ hợp, bạn đã nắm trong tay chìa khóa để giải thích vì sao tập lệnh RISC-V ở **Chương 2** lại thiết kế từng bit mã máy thanh thoát đến vậy và vì sao CPU ở **Chương 3** phải cắt nhỏ quá trình thực thi thành 5 tầng đường ống.
