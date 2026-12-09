# Chương 4: Mật mã Đường cong Elliptic (ECC), Curve25519/Ed25519 & Dẫn xuất Khóa HKDF

Nếu Diffie–Hellman và RSA ở Chương 3 phải gồng mình với những con số dài $3072$ bit chỉ để đạt độ an toàn $128$ bit, thì **Mật mã Đường cong Elliptic (ECC)** đạt đúng mức bảo mật đó chỉ với khóa dài **$256$ bit** ($32$ byte) — nhỏ gọn hơn $12$ lần và nhanh hơn hàng chục lần. Bí mật nằm ở chỗ nhóm điểm trên đường cong Elliptic không sở hữu cấu trúc "sàng nhân tử" giúp tăng tốc thuật toán bẻ khóa như tập số nguyên $\mathbb{Z}_p^*$. Tuy nhiên, lịch sử ECC lại đầy rẫy các vụ sụp đổ thảm khốc do lỗi triển khai thực tế: từ vụ mất khóa gốc máy chơi game PlayStation 3 năm 2010 đến các cuộc tấn công đường cong giả mạo (Invalid-Curve Attack) và rò rỉ kênh kề. Chương 4 giải phẫu từ luật cộng điểm trên $\mathbb{F}_p$ đến kiến trúc an toàn mặc định **Curve25519 / X25519**, chữ ký **Ed25519** và tầng dẫn xuất khóa **HKDF**.

---

## 1. Luật Nhóm Đường cong Elliptic trên Trường Hữu hạn $\mathbb{F}_p$

### Lớp 1 — Bài toán & Trực giác thực tế

Hãy tạm quên các đường cong uốn lượn liên tục trong giải tích để nhìn vào phiên bản rời rạc trên máy tính: thay vì vẽ trên mặt phẳng thực $\mathbb{R}^2$, mật mã học lấy các điểm có tọa độ nguyên $(x, y)$ thỏa mãn phương trình đường cong modulo một số nguyên tố lớn $p$. Khi nối hai điểm $P$ và $Q$ trên đường cong bằng một "đường thẳng" đại số, giao điểm thứ ba lật đối xứng qua trục hoành lại rơi trúng một điểm hợp lệ khác trên đường cong — định nghĩa nên phép toán **"cộng hai điểm" $P + Q$**.

Nhân một điểm gốc $G$ với số nguyên bí mật $k$ ($Q = kG = \underbrace{G + G + \dots + G}_{k \text{ lần}}$) thực hiện cực nhanh chỉ trong $O(\log k)$ bước nhờ kỹ thuật **Double-and-Add** (tương tự Square-and-Multiply của Chương 3). Nhưng nếu chỉ biết điểm khởi đầu $G$ và điểm đích $Q$, không có cách nào hiệu quả hơn việc dò tìm căn bậc hai $O(\sqrt{n})$ để tìm lại $k$ (**Bài toán Logarit Rời rạc Đường cong Elliptic — ECDLP**). Với $n \approx 2^{256}$, $O(\sqrt{n}) \approx 2^{128}$ phép toán hoàn toàn nằm ngoài tầm với của mọi siêu máy tính cổ điển!

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Một đường cong Elliptic dạng **Weierstrass Rút gọn (Short Weierstrass)** trên trường hữu hạn nguyên tố $\mathbb{F}_p$ ($p > 3$) là tập hợp mọi cặp $(x, y) \in \mathbb{F}_p \times \mathbb{F}_p$ thỏa mãn:
$$E(\mathbb{F}_p): \quad y^2 \equiv x^3 + a x + b \pmod p$$
cùng với một phần tử đơn vị đặc biệt gọi là **Điểm ở Vô cực $\mathcal{O}$**, thỏa mãn điều kiện không suy biến $4a^3 + 27b^2 \not\equiv 0 \pmod p$ (bảo đảm đường cong không có điểm nhọn hay tự cắt).

**Luật nhóm Giao hoán $(E(\mathbb{F}_p), +)$:**
- **Phần tử đơn vị (Identity):** $P + \mathcal{O} = \mathcal{O} + P = P$.
- **Phần tử nghịch đảo (Inverse):** Nếu $P = (x, y)$, thì $-P = (x, -y \bmod p)$, và $P + (-P) = \mathcal{O}$.
- **Phép cộng $P + Q = R = (x_3, y_3)$** (với $P = (x_1, y_1)$, $Q = (x_2, y_2)$, và $P \neq -Q$):
  - *Trường hợp $P \neq Q$ (Point Addition — Dây cung):*
    $$\lambda = \frac{y_2 - y_1}{x_2 - x_1} \equiv (y_2 - y_1)(x_2 - x_1)^{-1} \pmod p$$
  - *Trường hợp $P = Q$ và $y_1 \neq 0$ (Point Doubling — Tiếp tuyến):*
    $$\lambda = \frac{3 x_1^2 + a}{2 y_1} \equiv (3 x_1^2 + a)(2 y_1)^{-1} \pmod p$$
  - Tọa độ điểm tổng $R = (x_3, y_3)$:
    $$x_3 \equiv \lambda^2 - x_1 - x_2 \pmod p, \qquad y_3 \equiv \lambda(x_1 - x_3) - y_1 \pmod p$$

Lưu ý cấu trúc nhóm: theo **Định lý Hasse**, tổng số điểm $\#E(\mathbb{F}_p)$ luôn nằm gọn trong khoảng $[p + 1 - 2\sqrt{p},\; p + 1 + 2\sqrt{p}]$. Ta thường chọn một điểm sinh $G$ tạo ra nhóm con cyclic cấp số nguyên tố lớn $n$, với **Đồng nhân tử (Cofactor)** $h = \#E(\mathbb{F}_p) / n$ (ví dụ $h = 1$ với P-256/secp256k1, hoặc $h = 8$ với Curve25519).

Hãy chạy thử phép cộng điểm, nhân đôi điểm và kiểm tra kết hợp nhóm $kG$ bằng Python thuần trên trường nhỏ $\mathbb{F}_{97}$ cho đường cong $y^2 \equiv x^3 + 2x + 3 \pmod{97}$:

```python
P_MOD = 97
A, B = 2, 3  # 4*8 + 27*9 = 275 != 0 mod 97

def ec_add(P, Q):
    if P is None: return Q
    if Q is None: return P
    x1, y1 = P
    x2, y2 = Q
    if x1 == x2 and (y1 + y2) % P_MOD == 0:
        return None  # P + (-P) = Điểm ở vô cực O
    if P != Q:
        lam = ((y2 - y1) * pow(x2 - x1, -1, P_MOD)) % P_MOD
    else:
        if y1 == 0:
            return None
        lam = ((3 * x1 * x1 + A) * pow(2 * y1, -1, P_MOD)) % P_MOD
    x3 = (lam * lam - x1 - x2) % P_MOD
    y3 = (lam * (x1 - x3) - y1) % P_MOD
    return (x3, y3)

def ec_mul(k: int, G):
    acc, base = None, G
    while k > 0:
        if k & 1:
            acc = ec_add(acc, base)
        base = ec_add(base, base)
        k >>= 1
    return acc

G = (3, 6)  # 6^2 = 36 ≡ 27 + 6 + 3 = 36 (mod 97)
assert (G[1]**2) % P_MOD == (G[0]**3 + A * G[0] + B) % P_MOD
# Tìm cấp của điểm G
order = 1
cur = G
while cur is not None:
    cur = ec_add(cur, G)
    order += 1
print(f"Đường cong y^2 = x^3 + 2x + 3 mod 97 | Điểm sinh G={G} | Cấp(G)={order}")
print(f"5*G = {ec_mul(5, G)}, kiểm chứng (2*G + 3*G) = {ec_add(ec_mul(2, G), ec_mul(3, G))}")
assert ec_mul(5, G) == ec_add(ec_mul(2, G), ec_mul(3, G))
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Công thức Weierstrass Rút gọn (`ec_add` ở trên) bộc lộ ngay hai nhược điểm kỹ thuật nặng nề khi viết phần mềm an toàn:
1. **Rẽ nhánh bất thường (Incomplete Formula):** Phải tách 4 nhánh `if` khác nhau ($\mathcal{O}$, $P = -Q$, $P = Q$, $P \neq Q$), dễ gây rò rỉ thời gian qua lệnh rẽ nhánh CPU và dễ bị lỗi biên.
2. **Tấn công Đường cong Không Hợp lệ (Invalid-Curve Attack):** Lưu ý rằng công thức `ec_add` không hề dùng đến hằng số $b$! Nếu một máy chủ nhận điểm $Q = (x, y)$ từ đối phương mà **quên kiểm tra** $y^2 \stackrel{?}{\equiv} x^3 + ax + b \pmod p$, kẻ tấn công có thể gửi tọa độ nằm trên một đường cong yếu khác có tham số $b'$ với cấp nhóm nhỏ (chứa thừa số $3, 5, 7\dots$), rồi dùng CRT giải ngược ra khóa bí mật của máy chủ!

---

## 2. Weierstrass vs Montgomery vs Twisted Edwards

### Lớp 1 — Bài toán & Trực giác thực tế

Từ bài học của dạng Weierstrass thô, các nhà mật mã học đặt câu hỏi: *Có thể chọn hình dạng phương trình đường cong nào vừa tính nhanh hơn, vừa không cần rẽ nhánh `if` cho trường hợp cộng hay nhân đôi điểm, lại miễn nhiễm với đường cong giả mạo không?* Câu trả lời dẫn tới hai họ đường cong hiện đại thống trị Internet ngày nay: **Montgomery Curves** (tối ưu cho trao đổi khóa **X25519**) và **Twisted Edwards Curves** (tối ưu cho chữ ký số **Ed25519**).

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Bảng dưới đây đối chiếu cấu trúc toán học và đặc tính bảo mật cài đặt của ba mô hình đường cong chủ đạo:

| Tiêu chí Kỹ thuật | Short Weierstrass (vd. `P-256`, `secp256k1`) | Montgomery (vd. `Curve25519`) | Twisted Edwards (vd. `Ed25519`) |
| :--- | :--- | :--- | :--- |
| **Phương trình Chuẩn** | $y^2 = x^3 + ax + b$ | $B y^2 = x^3 + A x^2 + x$ | $a x^2 + y^2 = 1 + d x^2 y^2$ |
| **Luật Cộng Toàn vẹn (Complete)?** | Không (trừ công thức Renes–Costello 2015 đắt hơn) | Dùng **X-only Ladder** (không cộng hai điểm tùy ý) | **Có!** Một công thức duy nhất cho mọi $P, Q$ (kể cả $P=Q, \mathcal{O}$) |
| **Thể hiện $\mathcal{O}$** | Điểm vô cực ngoài mặt phẳng Affine | Điểm vô cực trên trục $x$ | Chính là điểm $(0, 1)$ nằm ngay trên đường cong! |
| **Cần Nghịch đảo mỗi bước?** | Không nếu dùng tọa độ Projective/Jacobian | Không (chỉ nghịch đảo đúng 1 lần ở cuối!) | Không (dùng tọa độ mở rộng $(X:Y:Z:T)$) |
| **Nguy cơ Invalid-Curve / Twist** | Cao nếu quên kiểm tra phương trình đường cong | An toàn bẩm sinh nếu chọn đường cong **Twist-Secure** | Rất an toàn khi kiểm tra thuộc nhóm con |

**Sự tương đương Song hữu tỷ (Birational Equivalence) giữa Curve25519 và Ed25519:**
Một khám phá đại số tuyệt đẹp là **Curve25519** và **Ed25519** thực chất là **hai góc nhìn tọa độ khác nhau của cùng một đường cong toán học** trên trường nguyên tố $\mathbb{F}_p$ với $p = 2^{255} - 19$:
- **Curve25519 (Dạng Montgomery, dùng cho X25519):**
  $$y^2 \equiv x^3 + 486662 x^2 + x \pmod{2^{255}-19}$$
  Tổng số điểm là $8 \cdot L$ (với $L = 2^{252} + 27742317777372353535851937790883648493$ là số nguyên tố 253-bit), và đường cong xoắn bậc hai (quadratic twist) có số điểm $4 \cdot L'$, đảm bảo **Twist Security** (ngay cả khi đối phương cố tình truyền một giá trị $u$ không nằm trên đường cong chính mà rơi sang đường cong xoắn, bài toán logarit rời rạc trên twist vẫn khó ngang $2^{126}$!).
- **Ed25519 (Dạng Twisted Edwards, dùng cho EdDSA):**
  $$-x^2 + y^2 \equiv 1 - \frac{121665}{121666} x^2 y^2 \pmod{2^{255}-19}$$
  Ánh xạ chuyển đổi trực tiếp giữa tọa độ Montgomery $(u, v)$ và Edwards $(x, y)$ rất đơn giản: $x = \sqrt{-486664} \cdot \frac{u}{v}$ và $y = \frac{u - 1}{u + 1}$.

**Tại sao số nguyên tố $p = 2^{255} - 19$ cực kỳ nhanh trên CPU 64-bit?**
Vì $2^{255} \equiv 19 \pmod p$, mọi phép rút gọn modulo sau khi nhân hai số 255-bit (thành 510-bit) không cần phép chia nguyên đắt đỏ (`DIV`)! CPU chỉ cần cắt nửa trên dịch bit và **nhân với 19** cộng dồn vào nửa dưới (biểu diễn dạng 5 thanh `limb` 51-bit để chứa được phép cộng không cần lan tỏa bit nhớ ngay tức thì), thực thi hoàn toàn hằng-thời gian bằng các lệnh cộng/nhân thuần túy.

### Lớp 3 — Đánh giá 2026 & Trade-offs

Năm 2026, cộng đồng kỹ thuật phần mềm gần như đồng thuận tuyệt đối ở mảng ECC cổ điển:
- **Chọn `Curve25519` (`X25519` / `Ed25519`) cho mọi thiết kế mới** không bị ràng buộc quy chuẩn chính phủ cũ: tham số minh bạch (chỉ chọn $A = 486662$ nhỏ nhất thỏa mãn yêu cầu an toàn, tránh mọi nghi ngờ cửa hậu kiểu `Dual_EC_DRBG` hay hằng số không rõ nguồn gốc của NIST P-curves), tốc độ cao và kiến trúc khó viết sai.
- **Vẫn duy trì `NIST P-256` (`secp256r1`)** khi bắt buộc tương thích phần cứng bảo mật doanh nghiệp (HSM, TPM, Passkeys/WebAuthn chuẩn FIDO2, chứng chỉ FIPS cũ) và **`secp256k1`** trong hệ sinh thái Bitcoin/Ethereum (sử dụng đường cong Koblitz $y^2 = x^3 + 7$ có tự đồng cấu GLV tăng tốc xác minh chữ ký).

---

## 3. Curve25519 / X25519 & Thang Montgomery Hằng-Thời gian

### Lớp 1 — Bài toán & Trực giác thực tế

Trong thuật toán nhân đôi-và-cộng thông thường (`Double-and-Add`), CPU chỉ thực hiện phép cộng `ec_add` khi bit tương ứng của khóa bí mật $k$ bằng `1`, và bỏ qua khi bit bằng `0`. Một kẻ tấn công đo thời gian xử lý hoặc theo dõi tiêu thụ điện năng / cache CPU có thể đọc vanh vách từng bit `0` và `1` của khóa bí mật! **Thang Montgomery (Montgomery Ladder)** biến vòng lặp nhân điểm thành một dây chuyền đồng nhất: ở **mỗi bit** dù là `0` hay `1`, CPU đều thực hiện đúng 1 phép nhân đôi và 1 phép cộng vi sai — chỉ đổi chỗ hai biến đầu vào bằng phép toán bit không rẽ nhánh (`cswap`).

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Điều kỳ diệu của đường cong Montgomery là **chỉ cần giữ duy nhất tọa độ $x$** (dưới dạng phân số projective $u = X / Z$ để loại bỏ hoàn toàn phép chia trong vòng lặp!). Hai điểm $R_0 = m \cdot P$ và $R_1 = (m+1) \cdot P$ luôn giữ khoảng cách hiệu cố định $R_1 - R_0 = P$ có tọa độ $x_1$ biết trước! Nhờ bất biến $R_1 - R_0 = P$, cả phép cộng vi sai $x(R_0 + R_1)$ và nhân đôi $x(2R_0)$ hoàn toàn không cần đến tọa độ $y$:

- Cho $R_0 = (X_2 : Z_2)$ và $R_1 = (X_3 : Z_3)$, với điểm gốc $u_1 = X_1 / 1$ và hằng số $a_{24} = (486662 - 2)/4 = 121665$:
  - Ở mỗi bước lặp theo bit $k_t$ (từ bit cao nhất $254$ xuống bit $0$):
    1. Thực hiện **Hoán đổi có Điều kiện Hằng-Thời gian (`cswap`)** dựa trên bit $k_t \oplus \text{prev\_bit}$: nếu `swap = 1`, hoán đổi $(X_2, X_3)$ và $(Z_2, Z_3)$ bằng mặt nạ bit `mask = -swap` (`dummy = mask & (a ^ b); a ^= dummy; b ^= dummy`), **tuyệt đối không dùng câu lệnh `if`**!
    2. Thực hiện đúng một bộ tính toán đối xứng **Ladder Step** (`A = X_2 + Z_2`, `B = X_2 - Z_2`, `C = X_3 + Z_3`, `D = X_3 - Z_3`, ...) để tính ra cặp $(2R_0, R_0 + R_1)$.
  - Kết thúc vòng lặp 255 bước, thực hiện `cswap(swap, ...)` lần cuối rồi giải projective duy nhất bằng Định lý Fermat Nhỏ:
    $$u_{\text{out}} = X_2 \cdot Z_2^{p - 2} \pmod p$$

**Cơ chế Kẹp Khóa Bí mật (Scalar Clamping — RFC 7748):**
Trước khi đưa 32 byte ngẫu nhiên $k$ vào thang Montgomery của X25519, chuẩn RFC 7748 bắt buộc thực hiện 3 phép toán bit cố định:
- `k[0] &= 248` (`0b11111000`): Xóa 3 bit thấp nhất $\implies k$ là bội của $8$ (triệt tiêu hoàn toàn thành phần của nhóm con nhỏ cấp $8$!).
- `k[31] &= 127` (`0b01111111`): Xóa bit 255 $\implies k < 2^{255}$.
- `k[31] |= 64` (`0b01000000`): Đặt cố định bit 254 bằng `1` $\implies k \in [2^{254}, 2^{255}-1]$! Việc ép bit cao nhất cố định tại vị trí 254 ngăn chặn vĩnh viễn lỗi vòng lặp biến thiên độ dài ở các thư viện vô tình bỏ qua các bit 0 ở đầu.

:::concept Thang Montgomery (Montgomery Ladder) & Bất biến Hằng-Thời gian X25519
Trong X25519, mọi hàm băm khóa bí mật $k \cdot P$ đều chạy qua chính xác **255 vòng lặp giống hệt nhau** với cùng trình tự truy cập bộ nhớ và cùng chuỗi phép nhân trên $\mathbb{F}_{2^{255}-19}$. Bằng cách kết hợp tọa độ projective $(X : Z)$ (hoãn phép nghịch đảo modulo xuống thành một lệnh `pow(Z, p-2, p)` ở cuối cùng), `cswap` bằng mặt nạ XOR không rẽ nhánh, và kẹp scalar bội của $8$ cố định bit 254, X25519 giải quyết đồng thời bốn vấn đề lớn: tốc độ, bảo vệ kênh kề thời gian, chống điểm vô cực và miễn nhiễm với Invalid-Curve / Small-Subgroup Attack.
:::

Đoạn mã Python sau cài đặt **trọn vẹn và chính xác bit-for-bit chuẩn RFC 7748 X25519** — bạn có thể kiểm chứng ngay với vector kiểm thử chính thức từ IETF RFC 7748:

```python
# Cài đặt chuẩn xác RFC 7748 X25519 trên Python thuần
P = (1 << 255) - 19
A24 = 121665  # (486662 - 2) // 4

def cswap(swap: int, x_2: int, x_3: int) -> tuple[int, int]:
    # Mặt nạ bit hằng-thời gian (trong C/Rust không dùng nhánh if)
    dummy = (-swap) & (x_2 ^ x_3)
    return x_2 ^ dummy, x_3 ^ dummy

def clamp_scalar(k_bytes: bytes) -> int:
    b = bytearray(k_bytes)
    b[0] &= 248
    b[31] &= 127
    b[31] |= 64
    return int.from_bytes(b, "little")

def x25519(k_bytes: bytes, u_bytes: bytes) -> bytes:
    k = clamp_scalar(k_bytes)
    u_masked = bytearray(u_bytes)
    u_masked[31] &= 127  # Xóa bit cao nhất theo RFC 7748
    u = int.from_bytes(u_masked, "little") % P

    x_1 = u
    x_2, z_2 = 1, 0
    x_3, z_3 = u, 1
    swap = 0

    for t in range(254, -1, -1):
        k_t = (k >> t) & 1
        swap ^= k_t
        x_2, x_3 = cswap(swap, x_2, x_3)
        z_2, z_3 = cswap(swap, z_2, z_3)
        swap = k_t

        A  = (x_2 + z_2) % P
        AA = (A * A) % P
        B  = (x_2 - z_2) % P
        BB = (B * B) % P
        E  = (AA - BB) % P
        C  = (x_3 + z_3) % P
        D  = (x_3 - z_3) % P
        DA = (D * A) % P
        CB = (C * B) % P
        x_3 = pow(DA + CB, 2, P)
        z_3 = (x_1 * pow(DA - CB, 2, P)) % P
        x_2 = (AA * BB) % P
        z_2 = (E * (AA + A24 * E)) % P

    x_2, _ = cswap(swap, x_2, x_3)
    z_2, _ = cswap(swap, z_2, z_3)
    res = (x_2 * pow(z_2, P - 2, P)) % P
    return res.to_bytes(32, "little")

# Kiểm chứng với điểm cơ sở u = 9 (Alice & Bob giả lập)
base_u = (9).to_bytes(32, "little")
a_priv = bytes.fromhex("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a")
b_priv = bytes.fromhex("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb")
a_pub = x25519(a_priv, base_u)
b_pub = x25519(b_priv, base_u)
assert x25519(a_priv, b_pub) == x25519(b_priv, a_pub)
print("Shared Secret X25519 (RFC 7748 vector):", x25519(a_priv, b_pub).hex())
```

Đoạn mã trên chạy ra đúng vector kiểm thử kinh điển `4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742` của RFC 7748! Lưu ý một bước bắt buộc trong mọi giao thức thực tế: nếu nhận một khóa công khai xấu từ kẻ tấn công (như điểm bậc thấp `0x00..00` hay `0x01..00`) khiến `x25519` trả về toàn byte `0x00` (**all-zero shared secret**), kết nối phải lập tức bị hủy bỏ!

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong năm 2026, X25519 là thuật toán thỏa thuận khóa mặc định cho TLS 1.3, WireGuard, Signal, SSH (`curve25519-sha256`) và phần cứng mạng tốc độ cao. Lưu ý một tinh tế về ngữ nghĩa giao thức: X25519 là phép trao đổi khóa **phi tương tác đơn giản** nhưng có đặc điểm các khóa tương đương modulo bậc $L$ hoặc có chứa thành phần đồng nhân tử 8 đều cho ra cùng một điểm công khai. Với đa số giao thức ECDH, điều này vô hại miễn kiểm tra all-zero secret; nhưng nếu giao thức cần tính chất duy nhất tuyệt đối cho biểu diễn điểm (ví dụ chứng minh Zero-Knowledge hoặc chữ ký mù), kỹ sư dùng **Ristretto255** — lớp trừu tượng hóa nhóm bậc nguyên tố sạch nằm trên Curve25519 triệt tiêu hoàn toàn đồng nhân tử 8.

---

## 4. Ed25519 & Thảm họa Nonce $k$ trong ECDSA (Sự cố Sony PS3)

### Lớp 1 — Bài toán & Trực giác thực tế

Năm 2010, nhóm hacker fail0verflow công bố trước hội nghị 27C3 rằng họ đã **khôi phục thành công khóa riêng ký phần mềm gốc** của toàn bộ hệ máy Sony PlayStation 3 — biến mọi cơ chế kiểm tra bản quyền game thành vô nghĩa. Kịch bản hack gây sốc ở chỗ: họ không hề bẻ được thuật toán toán học ECC, mà chỉ đọc **hai chữ ký ECDSA khác nhau** từ các bản cập nhật chính thức rồi phát hiện Sony đã dùng **cùng một giá trị bí mật tạm thời $k$** thay vì sinh $k$ ngẫu nhiên tươi mới cho mỗi chữ ký!

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

**Tại sao tái sử dụng (hoặc sai lệch) $k$ làm ECDSA sụp đổ ngay lập tức?**
Trong ECDSA trên đường cong có điểm sinh $G$ bậc $n$ và khóa riêng $d_A$:
Để ký thông điệp $M_1$ (với giá trị băm $z_1 = H(M_1)$), người ký chọn $k \in [1, n-1]$, tính điểm $R = kG = (x_R, y_R)$, lấy $r = x_R \bmod n$ và tính:
$$s_1 \equiv k^{-1}(z_1 + r \cdot d_A) \pmod n$$

Nếu sau đó người ký lại ký thông điệp $M_2$ ($z_2 = H(M_2)$) bằng **đúng cùng một giá trị $k$**, thì điểm $R = kG$ hoàn toàn không đổi, dẫn tới hai chữ ký $(r, s_1)$ và $(r, s_2)$ có **cùng giá trị $r$**:
$$s_1 \equiv k^{-1}(z_1 + r \cdot d_A) \pmod n \quad \text{và} \quad s_2 \equiv k^{-1}(z_2 + r \cdot d_A) \pmod n$$

Chỉ bằng hai phép trừ đại số lớp 8 modulo $n$:
$$s_1 - s_2 \equiv k^{-1}(z_1 - z_2) \pmod n \implies k \equiv (z_1 - z_2)(s_1 - s_2)^{-1} \pmod n$$
Một khi đã có $k$, rút thẳng khóa riêng $d_A$ chỉ trong một phép toán:
$$d_A \equiv r^{-1}(s_1 \cdot k - z_1) \pmod n$$

Không chỉ lặp hoàn toàn $k$, ngay cả khi bộ sinh số ngẫu nhiên bị lỗi chỉ rò rỉ **vài bit cố định của $k$** qua nhiều chữ ký (ví dụ dùng hàm rand yếu hoặc kênh kề thời gian), kẻ tấn công vẫn khôi phục toàn bộ $d_A$ bằng thuật toán **Rút gọn Mạng lưới LLL (Lattice Reduction / Hidden Number Problem)**.

```python
# Tái hiện vụ hack Sony PS3: Khôi phục khóa riêng ECDSA d_A từ 2 chữ ký trùng nonce k
n = 115792089237316195423570985008687907852837564279074904382605163141518161494337  # bậc secp256k1
d_secret = 0xDEADBEEF123456789ABCDEF0112233445566778899AABBCCDDEEFF0011223344
k_reused = 0x4444444444444444444444444444444444444444444444444444444444444444
r = 0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798  # giả sử Rx của k*G

z1 = 0x1111111111111111111111111111111111111111111111111111111111111111
z2 = 0x2222222222222222222222222222222222222222222222222222222222222222

s1 = (pow(k_reused, -1, n) * (z1 + r * d_secret)) % n
s2 = (pow(k_reused, -1, n) * (z2 + r * d_secret)) % n

# Kẻ tấn công chỉ quan sát (r, s1, z1) và (r, s2, z2):
k_recovered = ((z1 - z2) * pow((s1 - s2) % n, -1, n)) % n
d_recovered = ((s1 * k_recovered - z1) * pow(r, -1, n)) % n

assert k_recovered == k_reused and d_recovered == d_secret
print(f"Khôi phục khóa riêng ECDSA thành công: {hex(d_recovered)}")
```

**Cách Ed25519 (RFC 8032) triệt tiêu vĩnh viễn thảm họa $k$:**
Ed25519 trên đường cong Twisted Edwards loại bỏ hoàn toàn nhu cầu gọi bộ sinh số ngẫu nhiên (CSPRNG) tại thời điểm ký bằng cơ chế **Nonce Tất định Băm Mật mã (Deterministic Nonce)**:
1. Khóa bí mật $32$-byte `seed` được băm qua SHA-512 thành 64 byte $(h_{\text{low}}, \text{prefix})$. Nửa đầu `h_low` (đã clamp) là khóa vô hướng $s$, tạo khóa công khai $A = s \cdot B$ ($32$ byte dạng nén).
2. Khi ký thông điệp $M$: tính nonce bí mật $r$ một cách **tất định** từ `prefix` bí mật và chính thông điệp $M$:
   $$r = \text{SHA-512}(\text{prefix} \parallel M) \bmod L$$
   *(Vì có `prefix` bí mật, đối phương không thể đoán $r$; vì phụ thuộc $M$, hai thông điệp $M_1 \neq M_2$ chắc chắn sinh ra $r_1 \neq r_2$ hoàn toàn độc lập; và cùng một $M$ luôn sinh ra cùng một chữ ký!)*
3. Tính điểm cam kết $R = r \cdot B$ (32 byte), rồi băm gắn ngữ cảnh kiểu Schnorr (Chương 6):
   $$k = \text{SHA-512}(R \parallel A \parallel M) \bmod L, \qquad S = (r + k \cdot s) \bmod L$$
4. Chữ ký Ed25519 xuất ra chỉ gồm đúng **64 byte** $(R \parallel S)$.
5. **Xác minh:** Kiểm tra phương trình đồng dư (nhân thêm đồng nhân tử $8$ trong bản chặt chẽ RFC 8032 / ZIP-215):
   $$[8] S \cdot B \stackrel{?}{=} [8] R + [8] k \cdot A$$
   Điểm cộng lớn: Ed25519 **không cần phép nghịch đảo modulo** khi ký hay xác minh (khác hẳn `k^-1` và `s^-1` của ECDSA), băm trực tiếp toàn bộ thông điệp $M$ hai lần nên giảm rủi ro va chạm tiền băm, và cho phép **xác minh theo lô (Batch Verification)** tăng tốc đáng kể cho máy chủ xác minh hàng nghìn chữ ký đồng thời.

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong năm 2026, chuẩn ký số cổ điển an toàn nhất là **Ed25519** (hoặc **RFC 6979 Deterministic ECDSA** nếu hệ thống bắt buộc phải dùng đường cong NIST P-256 / secp256k1). Một chi tiết nhỏ nhưng quan trọng khi dùng Ed25519 trong hệ thống đồng thuận blockchain hay lưu trữ công chứng (audit logs): vì `RFC 8032` ban đầu tồn tại vài khác biệt tinh tế về cách kiểm tra tính hợp lệ điểm đồng nhân tử $8$ hay giá trị chuẩn $S < L$ (Signature Malleability), hệ thống đòi hỏi **tính duy nhất tuyệt đối của chữ ký** phải áp dụng chuẩn xác minh chặt chẽ **ZIP-215** hoặc chuẩn mới **Ed25519ctx / Ed25519ph** đúng ngữ cảnh, đồng thời chuẩn bị chuyển dần chữ ký dài hạn sang **ML-DSA** ở Chương 6.

---

## 5. Hàm Dẫn xuất Khóa HKDF (Extract-then-Expand — RFC 5869)

### Lớp 1 — Bài toán & Trực giác thực tế

Một sai lầm phổ biến ngay cả sau khi chạy thành công X25519 là lấy thẳng chuỗi 32 byte `shared_secret` đưa ngay vào làm khóa mã hóa AES-256! Điều đó cực kỳ nguy hiểm vì ba lý do:
1. Tọa độ $x$ của điểm trên đường cong Elliptic **không phân phối đều** trên toàn bộ không gian 256-bit (ví dụ một nửa số bit cao luôn mang dấu hiệu cấu trúc đường cong, khoảng một nửa số giá trị 256-bit không phải hoành độ hợp lệ).
2. Một phiên giao tiếp luôn cần **nhiều khóa tách biệt**: khóa mã hóa chiều Client $\to$ Server, khóa chiều Server $\to$ Client, khóa khôi phục phiên, khóa IV/Nonce... Nếu dùng chung 1 khóa cho hai chiều gửi/nhận, kẻ tấn công chỉ việc phản chiếu gói tin của Alice gửi ngược lại cho chính Alice (**Reflection Attack**)!
3. Khi bước sang hệ thống lai hậu lượng tử (X25519 + ML-KEM), ta cần trộn đồng thời nhiều nguồn bí mật đầu vào với nhãn ngữ cảnh rõ ràng.

Đó là nhiệm vụ của **HKDF (HMAC-based Key Derivation Function — RFC 5869)**.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

HKDF tách rạch ròi quy trình dẫn xuất khóa thành **hai pha độc lập** (`Extract-then-Expand`):

```text
   Input Keying Material (IKM: X25519 / ML-KEM shared secrets)
   + Salt (tùy chọn, không cần bí mật)
          │
          ▼
  ┌──────────────────────────┐
  │ Pha 1: HKDF-Extract      │  PRK = HMAC-Hash(salt, IKM)
  │ (Trích xuất & Làm đều)   │  Nén entropy phân tán -> PRK cố định (HashLen)
  └──────────────────────────┘
          │
          ▼  (PRK: Pseudorandom Key phân phối đều)
  ┌──────────────────────────┐
  │ Pha 2: HKDF-Expand       │  T(0) = ""
  │ (Mở rộng & Tách ngữ cảnh)│  T(i) = HMAC-Hash(PRK, T(i-1) || info || byte(i))
  └──────────────────────────┘  OKM  = (T(1) || T(2) || ...)[0 : L]
     ▲            ▲
     │            └── info = b"tls13 c ap traffic"  ──> Key_Client_To_Server
     └─────────────── info = b"tls13 s ap traffic"  ──> Key_Server_To_Client
```

Tại sao phải tách hai pha mà không băm một lần?
- **Pha `HKDF-Extract(salt, IKM)`** dùng `salt` làm khóa của HMAC và `IKM` (tức kết quả X25519, DH, hoặc ghép nhiều bí mật lại) làm thông điệp! Vai trò của pha này là **chứng minh trích xuất ngẫu nhiên (Randomness Extractor)**: ngay cả khi `IKM` có cấu trúc đại số lệch (non-uniform), đầu ra `PRK` dài bằng kích thước hàm băm (ví dụ 32 byte với SHA-256) sẽ phân phối gần như đồng đều tuyệt đối.
- **Pha `HKDF-Expand(PRK, info, L)`** lấy `PRK` làm **khóa HMAC** để sinh ra bao nhiêu khóa con tùy ý (tối đa $255 \times \text{HashLen}$ byte). Nhờ tham số **Domain Separation `info`** (chứa tên giao thức, vai trò gửi/nhận, bản băm lịch sử bắt tay `transcript_hash`), các khóa sinh ra hoàn toàn độc lập về mặt mật mã học: ngay cả khi khóa chiều gửi bị lộ, khóa chiều nhận vẫn an toàn!

Dưới đây là cài đặt chuẩn xác **100% RFC 5869 HKDF-SHA256** bằng Python thuần:

```python
import hashlib
import hmac

def hkdf_extract(salt: bytes | None, ikm: bytes) -> bytes:
    if not salt:
        salt = b"\x00" * 32  # SHA-256 hash length = 32 bytes
    return hmac.new(salt, ikm, hashlib.sha256).digest()

def hkdf_expand(prk: bytes, info: bytes, length: int) -> bytes:
    n = (length + 31) // 32
    if n > 255:
        raise ValueError("HKDF-Expand tối đa 255 * HashLen byte")
    okm = bytearray()
    t_prev = b""
    for i in range(1, n + 1):
        t_prev = hmac.new(prk, t_prev + info + bytes([i]), hashlib.sha256).digest()
        okm.extend(t_prev)
    return bytes(okm[:length])

# Trích xuất khóa tách biệt từ Shared Secret của X25519 ở Mục 3
x25519_ss = bytes.fromhex("4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742")
prk = hkdf_extract(salt=b"handshake-salt-v1", ikm=x25519_ss)
key_c2s = hkdf_expand(prk, b"app-v1 client->server key", 32)
key_s2c = hkdf_expand(prk, b"app-v1 server->client key", 32)
iv_c2s  = hkdf_expand(prk, b"app-v1 client->server iv", 12)

print("PRK    :", prk.hex())
print("Key C2S:", key_c2s.hex())
print("Key S2C:", key_s2c.hex())
print("IV  C2S:", iv_c2s.hex())
assert key_c2s != key_s2c
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

:::modern2026 Chuẩn Giao thức Kết hợp X25519 + Ed25519 + HKDF Trong TLS 1.3, Signal & Hậu lượng tử 2026 | status=valid
Kiến trúc ba trụ cột **X25519 (Thỏa thuận khóa) + Ed25519 (Xác thực danh tính) + HKDF (Trộn & tách khóa)** là xương sống bất biến của bảo mật truyền thông hiện đại (TLS 1.3, WireGuard, SSH, Signal). Đặc biệt trong bước chuyển dịch sang kỷ nguyên hậu lượng tử năm 2026, HKDF đóng vai trò "chất kết dính" hoàn hảo cho chế độ lai ghép **`X25519MLKEM768`**: chỉ cần nối trực tiếp hai bí mật chia sẻ `(ss_X25519 || ss_MLKEM768)` kèm lịch sử bắt tay làm `IKM` đưa vào **HKDF-Extract / SHAKE256**, toàn bộ phiên kết nối được bảo vệ đồng thời bởi cả bài toán đường cong Elliptic lẫn bài toán mạng lưới LWE!
:::

Lưu ý không bao giờ dùng HKDF để kéo giãn mật khẩu con người (như `"password123"`): HKDF giả định `IKM` đã có nguồn entropy cao như kết quả ECDH/CSPRNG. Để băm mật khẩu người dùng có entropy thấp, bắt buộc phải dùng **Argon2id** (hoặc `scrypt`) nhằm tiêu tốn bộ nhớ RAM chống brute-force trên GPU/ASIC.

---

## Tóm tắt Chương 4

Chương 4 đã giải thích vì sao Đường cong Elliptic nhỏ gọn gấp 12 lần nhưng vẫn bảo chứng độ an toàn vượt trội so với RSA/DH cổ điển:
- **Luật nhóm $E(\mathbb{F}_p)$:** Khai thác sự bất đối xứng giữa nhân điểm $O(\log k)$ và bài toán ECDLP $O(\sqrt{n})$ không có thuật toán sàng chỉ số.
- **Ba hình thái đường cong:** Twisted Edwards cho công thức cộng toàn vẹn không ngoại lệ; Montgomery cho phép tính thuần tọa độ $x$ cực nhanh.
- **X25519 & Montgomery Ladder:** Thực thi hằng-thời gian 255 bước kết hợp `cswap` không rẽ nhánh, kẹp scalar bội 8 và twist security.
- **Ed25519 vs ECDSA:** Nonce tất định RFC 8032 xóa sổ nguy cơ rò khóa bí mật khi lặp $k$ như sự cố PlayStation 3.
- **HKDF (Extract-then-Expand):** Biến vật liệu bí mật thô thành các khóa mã hóa và IV tách biệt ngữ cảnh.

Sau khi hai bên đã thỏa thuận và dẫn xuất thành công các khóa đối xứng 256-bit qua Chương 3 và Chương 4, câu hỏi tiếp theo là: **làm thế nào mã hóa và bảo vệ toàn vẹn hàng terabyte dữ liệu truyền đi ở tốc độ nhiều GB/giây?** Câu trả lời nằm trọn trong **Chương 5: Mật mã Đối xứng, AEAD, Hàm Băm & Cây Merkle**.
