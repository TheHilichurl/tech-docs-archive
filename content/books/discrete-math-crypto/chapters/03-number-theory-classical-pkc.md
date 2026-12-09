# Chương 3: Lý thuyết Số & Mật mã Khóa Công khai Cổ điển (Diffie–Hellman & RSA)

Trước thập niên 1970, toàn bộ lịch sử mật mã học suốt hàng nghìn năm bị trói buộc vào một nghịch lý tưởng như không thể phá vỡ: hai người muốn nói chuyện bí mật qua kênh công cộng thì trước hết phải gặp nhau ngoài đời (hoặc dùng người đưa thư tin cậy) để chia sẻ trước cùng một chìa khóa. Mọi thứ đảo lộn khi Whitfield Diffie, Martin Hellman, Ralph Merkle, Ronald Rivest, Adi Shamir và Leonard Adleman phát hiện ra cách tận dụng **sự bất đối xứng chi phí tính toán trong Lý thuyết Số**: có những phép toán trên tập số nguyên modulo thực hiện xuôi chiều mất vài micro-giây, nhưng giải ngược lại mà không có "cửa bẫy" (trapdoor) tốn nhiều tỷ năm. Chương 3 giải phẫu toàn bộ số học modulo đứng sau **Diffie–Hellman** và **RSA**, đồng thời vạch trần những lỗ hổng khiến các cài đặt ngây thơ sụp đổ ngoài thực tế.

---

## 1. Số học Modulo, Thuật toán Euclid Mở rộng & Nghịch đảo Nhân

### Lớp 1 — Bài toán & Trực giác thực tế

Số học modulo hoạt động như mặt đồng hồ 12 giờ: khi kim giờ đi quá $12$, nó quay vòng lại từ đầu ($10 + 5 \equiv 3 \pmod{12}$). Trong máy tính, vành số nguyên modulo $n$ ký hiệu là $\mathbb{Z}_n = \{0, 1, \dots, n-1\}$ biến phép cộng, trừ, nhân vô hạn thành phép toán khép kín có kích thước bit cố định.

Tuy nhiên, phép **chia** trong $\mathbb{Z}_n$ không tự động tồn tại như trên số thực $\mathbb{R}$. Muốn giải phương trình $a \cdot x \equiv 1 \pmod n$ — tức tìm **nghịch đảo nhân modulo** $a^{-1} \bmod n$ để làm khóa giải mã cho khóa mã hóa $a$ — ta không thể chia $1 / a$ ra số thập phân. Điều kiện cần và đủ để $a$ có nghịch đảo modulo $n$ là ước chung lớn nhất $\gcd(a, n) = 1$ (hai số nguyên tố cùng nhau), và công cụ tìm ra $a^{-1}$ trong nháy mắt chính là **Thuật toán Euclid Mở rộng**.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Định nghĩa đồng dư: với $n \ge 1$, ta viết $a \equiv b \pmod n$ nếu $n \mid (a - b)$ (tức $a - b$ chia hết cho $n$). Phép đồng dư tương thích hoàn toàn với phép cộng và nhân: nếu $a \equiv a' \pmod n$ và $b \equiv b' \pmod n$ thì $a + b \equiv a' + b' \pmod n$ và $a \cdot b \equiv a' \cdot b' \pmod n$. Đây là **quan hệ tương đương** (Chương 1) chia tập số nguyên $\mathbb{Z}$ thành đúng $n$ lớp đồng dư rời nhau.

**Thuật toán Euclid tìm $\gcd(a, b)$:** Dựa trên bất biến cơ bản $\gcd(a, b) = \gcd(b, a \bmod b)$ với cơ sở $\gcd(a, 0) = a$. Nhờ định lý Lamé, số bước lặp tối đa không bao giờ vượt quá $5\times$ số chữ số thập phân của số nhỏ hơn (trường hợp xấu nhất xảy ra với hai số Fibonacci liên tiếp), tức độ phức tạp $O(\log \min(a, b))$.

**Thuật toán Euclid Mở rộng & Đẳng thức Bézout:** Không chỉ dừng ở việc tìm $g = \gcd(a, b)$, thuật toán mở rộng duy trì thêm cặp hệ số $(x, y)$ tại mỗi bước sao cho luôn thỏa mãn **Đẳng thức Bézout**:
$$a \cdot x + b \cdot y = \gcd(a, b)$$

Hãy theo dõi từng bước chạy tay với cặp số từ Thí nghiệm 1 ở Chương 0: tìm nghịch đảo của $e = 17$ theo modulo $\varphi(n) = 3120$:

```text
Pha đi xuống (Chia lấy dư Euclid):
  3120 = 183 * 17 + 9     (r1 = 9)
    17 =   1 *  9 + 8     (r2 = 8)
     9 =   1 *  8 + 1     (r3 = 1)  <-- Dừng ngay khi dư 1 (hoặc 8 = 8 * 1 + 0)

Pha thế ngược (Tìm hệ số Bézout):
  1 = 9 - 1 * 8
    = 9 - 1 * (17 - 1 * 9)            =  2 * 9 - 1 * 17
    = 2 * (3120 - 183 * 17) - 1 * 17  =  2 * 3120 - 367 * 17

Kiểm chứng:
  17 * (-367) + 3120 * 2 = -6239 + 6240 = 1
  Lấy dương modulo 3120: d = (-367) mod 3120 = 3120 - 367 = 2753
```

Từ đẳng thức $a \cdot x + n \cdot y = 1$, lấy modulo $n$ hai vế làm số hạng $n \cdot y$ biến mất, cho ngay $a \cdot x \equiv 1 \pmod n$, nghĩa là $a^{-1} \equiv x \bmod n$! Tập hợp tất cả các phần tử khả nghịch trong $\mathbb{Z}_n$ tạo thành **nhóm nhân** $\mathbb{Z}_n^* = \{a \in \mathbb{Z}_n \mid \gcd(a, n) = 1\}$.

Dưới đây là cài đặt lặp chuẩn mực (không đệ quy, tránh tràn ngăn xếp với số 4096-bit) kèm hàm **Lũy thừa nhanh Bình phương và Nhân (Square-and-Multiply)**:

```python
def extended_gcd(a: int, b: int) -> tuple[int, int, int]:
    """Trả về (g, x, y) sao cho a*x + b*y = g = gcd(a, b)."""
    old_r, r = a, b
    old_s, s = 1, 0
    old_t, t = 0, 1
    while r != 0:
        q = old_r // r
        old_r, r = r, old_r - q * r
        old_s, s = s, old_s - q * s
        old_t, t = t, old_t - q * t
    return old_r, old_s, old_t

def mod_inverse(a: int, m: int) -> int:
    g, x, _ = extended_gcd(a % m, m)
    if g != 1:
        raise ValueError(f"{a} không có nghịch đảo modulo {m} vì gcd={g}")
    return x % m

def mod_pow(base: int, exp: int, mod: int) -> int:
    """Lũy thừa nhanh O(log exp) bằng Square-and-Multiply."""
    res = 1
    base %= mod
    while exp > 0:
        if exp & 1:
            res = (res * base) % mod
        base = (base * base) % mod
        exp >>= 1
    return res

d = mod_inverse(17, 3120)
assert d == 2753 and mod_pow(42, 17, 3233) == 2557 and mod_pow(2557, d, 3233) == 42
print(f"mod_inverse(17, 3120) = {d}, encrypt(42) = {mod_pow(42, 17, 3233)}")
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Lưu ý quan trọng về bảo mật hệ thống: hàm `extended_gcd` và `mod_pow` viết ngây thơ ở trên **KHÔNG hằng-thời gian (non-constant-time)**! Số vòng lặp của Euclid thay đổi theo dữ liệu đầu vào, và nhánh `if exp & 1` trong `mod_pow` thực hiện phép nhân chỉ khi bit khóa bí mật bằng $1$, làm lộ từng bit khóa qua kênh kề thời gian hoặc cache CPU (liên hệ Chương 6). Do đó trong các thư viện mật mã sản xuất năm 2026 (như BoringSSL, `bearssl`, `libsecp256k1`), phép nghịch đảo modulo trên khóa bí mật dùng thuật toán nhị phân hằng-thời gian (**Bernstein–Yang `safegcd`**) hoặc tính $a^{p-2} \bmod p$ bằng chuỗi bình phương cố định, còn `mod_pow` dùng **Montgomery Ladder** hoặc kỹ thuật cửa sổ cố định không rẽ nhánh.

---

## 2. Hàm Euler $\varphi(n)$, Định lý Fermat Nhỏ & Định lý Số dư Trung Hoa (CRT)

### Lớp 1 — Bài toán & Trực giác thực tế

Một câu đố số học cổ đại hỏi: *"Tìm một số nguyên chia 3 dư 2, chia 5 dư 3, và chia 7 dư 2"*. Đáp án nhỏ nhất là $23$. Không chỉ là trò chơi trí tuệ, cơ chế giải hệ phương trình đồng dư này — **Định lý Số dư Trung Hoa (CRT)** — giúp tách một phép tính khổng lồ modulo 2048-bit thành hai phép tính song song modulo 1024-bit nhỏ hơn nhiều, tăng tốc giải mã và ký số RSA gấp gần **4 lần** ngoài thực tế!

Để biết khi nào một lũy thừa modulo quay vòng về $1$ (giống như phép nhân lặp trên mặt đồng hồ quay lại đúng vị trí ban đầu), ta cần biết chính xác kích thước của nhóm khả nghịch $\mathbb{Z}_n^*$: đó là vai trò của **Hàm Euler $\varphi(n)$**.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

**Hàm Phi Euler $\varphi(n)$:** Đếm số lượng số nguyên trong $\{1, 2, \dots, n\}$ nguyên tố cùng nhau với $n$, tức $\varphi(n) = |\mathbb{Z}_n^*|$.
- Nếu $p$ là số nguyên tố, mọi số từ $1$ đến $p-1$ đều nguyên tố cùng nhau với $p$: $\varphi(p) = p - 1$.
- Với lũy thừa nguyên tố $p^k$, trong $p^k$ số chỉ có các bội của $p$ là chia hết cho $p$ (gồm $p^{k-1}$ số), nên:
  $$\varphi(p^k) = p^k - p^{k-1} = p^{k-1}(p - 1)$$
- Với tích hai số nguyên tố phân biệt $n = p \cdot q$ (dùng trong RSA), bằng Nguyên lý Bù trừ (trừ đi $q$ bội của $p$ và $p$ bội của $q$, cộng lại $1$ bội chung là $pq$):
  $$\varphi(pq) = pq - q - p + 1 = (p - 1)(q - 1)$$

**Định lý Fermat Nhỏ & Định lý Euler:**
- *Định lý Euler:* Nếu $\gcd(a, n) = 1$, thì:
  $$a^{\varphi(n)} \equiv 1 \pmod n$$
  *(Chứng minh cực gọn bằng nhóm học: nhân mọi phần tử $\{x_1, \dots, x_{\varphi(n)}\}$ của $\mathbb{Z}_n^*$ với $a$ chỉ làm hoán vị chính tập đó vì $a$ khả nghịch; lấy tích hai vế rồi rút gọn $\prod x_i$ cho ra $a^{\varphi(n)} \equiv 1 \pmod n$).*
- *Định lý Fermat Nhỏ (trường hợp riêng $n = p$ nguyên tố):* Với mọi $a \not\equiv 0 \pmod p$, ta có $a^{p-1} \equiv 1 \pmod p$, hay tổng quát hơn với mọi $a \in \mathbb{Z}$ thì $a^p \equiv a \pmod p$. Đặc biệt trong $\mathbb{F}_p$, nghịch đảo nhân tính trực tiếp được bằng $a^{-1} \equiv a^{p-2} \pmod p$ (chỉ dùng một chuỗi bình phương hằng-thời gian!).

**Định lý Số dư Trung Hoa (CRT — Chinese Remainder Theorem):**
Nếu $m_1, m_2, \dots, m_k$ là các số nguyên dương **nguyên tố cùng nhau đôi một** ($\gcd(m_i, m_j) = 1$ với mọi $i \neq j$), đặt $M = \prod_{i=1}^k m_i$, thì hệ phương trình:
$$x \equiv a_1 \pmod{m_1}, \quad x \equiv a_2 \pmod{m_2}, \quad \dots, \quad x \equiv a_k \pmod{m_k}$$
luôn có **một nghiệm duy nhất** modulo $M$.

Công thức dựng nghiệm trực tiếp (phương pháp Gauss): đặt $M_i = M / m_i$ và tính $y_i = M_i^{-1} \bmod m_i$ bằng Euclid mở rộng (luôn tồn tại vì $\gcd(M_i, m_i) = 1$), khi đó:
$$x \equiv \sum_{i=1}^{k} a_i \cdot M_i \cdot y_i \pmod M$$

Áp dụng cho bài toán $x \equiv 2 \pmod 3,\; x \equiv 3 \pmod 5,\; x \equiv 2 \pmod 7$:
$M = 105$, $M_1 = 35$ ($y_1 = 35^{-1} \bmod 3 = 2$), $M_2 = 21$ ($y_2 = 21^{-1} \bmod 5 = 1$), $M_3 = 15$ ($y_3 = 15^{-1} \bmod 7 = 1$).
Suy ra $x \equiv 2\cdot 35\cdot 2 + 3\cdot 21\cdot 1 + 2\cdot 15\cdot 1 = 233 \equiv 23 \pmod{105}$.

**Tăng tốc RSA-CRT & Bẫy Lỗi Phần cứng Bellcore Fault Attack:**
Khi giữ khóa bí mật RSA $(p, q, d)$, thay vì tính trực tiếp $m = c^d \bmod n$ với $n$ dài $2048$ bit và $d$ dài $2048$ bit (tốn độ phức tạp nhân $O((\log n)^3)$), hệ thống tính trước $d_p = d \bmod (p-1)$, $d_q = d \bmod (q-1)$, và $q_{\text{inv}} = q^{-1} \bmod p$ theo **Thuật toán Garner**:
1. $m_1 = c^{d_p} \bmod p$ (số 1024-bit, số mũ 1024-bit $\to$ giảm $2^3 = 8\times$ mỗi nhánh!).
2. $m_2 = c^{d_q} \bmod q$.
3. $h = q_{\text{inv}} \cdot (m_1 - m_2) \bmod p$.
4. $m = m_2 + h \cdot q$.

Hai nhánh 1024-bit chỉ tốn $2 \times \frac{1}{8} = \frac{1}{4}$ thời gian (nhanh gấp **4 lần**!). Tuy nhiên, RSA-CRT ẩn chứa một lỗ hổng vật lý chấn động được phát hiện năm 1996 (**Bellcore Attack**): nếu tia bức xạ, sụt áp hoặc lỗi bit RAM làm sai lệch chỉ một nhánh tính toán (giả sử $m_1$ đúng nhưng $m_2'$ sai), chữ ký CRT lỗi $s'$ sẽ thỏa mãn $s' \equiv m^{d} \pmod p$ nhưng $s' \not\equiv m^{d} \pmod q$. Khi đó $p$ chia hết $(s'^e - m)$ còn $q$ không chia hết, nên kẻ tấn công chỉ cần lấy $\gcd(s'^e - m, n)$ là **tìm ngay ra thừa số nguyên tố $p$** và phá tan hoàn toàn khóa RSA trong vài mili-giây!

```python
# Minh họa CRT Garner và Bellcore Fault Attack phá khóa RSA-CRT
from math import gcd

p, q = 61, 53
n = p * q  # 3233
e, d = 17, 2753
dp = d % (p - 1)       # 53
dq = d % (q - 1)       # 49
q_inv = pow(q, -1, p)  # 38

msg = 1234
# Ký đúng theo Garner CRT
s1 = pow(msg, dp, p)
s2 = pow(msg, dq, q)
h = (q_inv * (s1 - s2)) % p
sig_ok = s2 + h * q
assert pow(sig_ok, e, n) == msg

# Giả sử s2 bị lỗi bit phần cứng (thành s2_fault = s2 ^ 1)
s2_fault = s2 ^ 1
h_fault = (q_inv * (s2_fault - s1)) % p  # dùng sai lệch: tính theo (s1 - s2_fault)
h_fault = (q_inv * (s1 - s2_fault)) % p
sig_fault = s2_fault + h_fault * q

# Kẻ tấn công chỉ biết (n, e, msg, sig_fault) liền phân tích ra p!
leaked_p = gcd((pow(sig_fault, e, n) - msg) % n, n)
print(f"Bellcore Attack thu hồi thừa số p = {leaked_p} (khớp p={p} -> lộ toàn bộ khóa bí mật!)")
assert leaked_p == p
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Hai quy tắc sống còn trong năm 2026 liên quan đến CRT:
1. **Mọi triển khai RSA-CRT đều phải kiểm chứng lại kết quả trước khi trả về:** Tính thêm 1 phép lũy thừa nhỏ $s^e \bmod n \stackrel{?}{=} m$ (chi phí cực thấp vì $e = 65537$ chỉ có 17 phép nhân) hoặc dùng **Shamir's CRT trick** để bảo vệ chống Bellcore Attack và lỗi RAM ngẫu nhiên (ECC bit flip).
2. **CRT vượt khỏi RSA để vận hành Mật mã Hậu lượng tử:** Biến đổi Số học **NTT (Number Theoretic Transform)** tăng tốc nhân đa thức trong `ML-KEM` và `ML-DSA` (Chương 6) thực chất là áp dụng Định lý Số dư Trung Hoa cho vành đa thức $\mathbb{Z}_q[X]/(X^{256}+1)$ để tách thành tích các đa thức bậc nhỏ!

---

## 3. Bài toán Logarit Rời rạc (DLP) & Trao đổi Khóa Diffie–Hellman

### Lớp 1 — Bài toán & Trực giác thực tế

Hai người Alice và Bob đứng ở hai đầu một căn phòng ồn ào đầy tai nghe lén (kẻ tấn công Eve). Họ muốn thống nhất một con số bí mật chung mà không ai từng nói thầm trước đó. Cách giải quyết thiên tài của Diffie–Hellman (1976) giống như pha màu sơn: Alice và Bob công khai thống nhất một thùng sơn nền màu Vàng ($g$). Alice bí mật thêm màu Đỏ ($a$) của mình rồi gửi công khai hỗn hợp Vàng+Đỏ ($A$) cho Bob; Bob bí mật thêm màu Xanh ($b$) rồi gửi công khai Vàng+Xanh ($B$) cho Alice. Cuối cùng, Alice trộn màu Đỏ bí mật vào $B$, còn Bob trộn màu Xanh bí mật vào $A$ — cả hai cùng thu được hỗn hợp giống hệt nhau (**Vàng + Đỏ + Xanh**), trong khi Eve chỉ có $g, A, B$ không thể "tách ngược" lấy ra màu Đỏ hay Xanh!

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Trong toán học, "pha sơn" chính là phép lũy thừa modulo trên nhóm cyclic hữu hạn, còn "tách ngược màu sơn" chính là **Bài toán Logarit Rời rạc (Discrete Logarithm Problem — DLP)**:
> Cho số nguyên tố lớn $p$, phần tử sinh $g$ có cấp $q$ trong $\mathbb{Z}_p^*$, và giá trị $h \equiv g^x \pmod p$. Hãy tìm số nguyên $x$.

Tính chiều xuôi $g^x \bmod p$ chỉ mất $O(\log x)$ phép nhân nhờ Square-and-Multiply. Nhưng tính chiều ngược $x = \log_g h \pmod p$ trên nhóm $\mathbb{Z}_p^*$ có kích thước đủ lớn rất khó:
- Thuật toán tổng quát trên mọi nhóm (Baby-Step Giant-Step, Pollard's Rho) mất thời gian $O(\sqrt{q})$ phép toán nhóm.
- Trên nhóm nhân $\mathbb{Z}_p^*$, thuật toán **Sàng Trường Số (Number Field Sieve — NFS / Index Calculus)** khai thác cấu trúc phân tích thừa số nguyên tố của số nguyên để hạ độ phức tạp xuống mức **cận mũ (sub-exponential)** $L_p[1/3, c] = \exp\!\big((c + o(1))(\ln p)^{1/3}(\ln \ln p)^{2/3}\big)$. Vì sự tồn tại của NFS, nhóm nhân $\mathbb{Z}_p^*$ phải chọn $p$ dài tối thiểu **$2048\text{--}3072$ bit** mới đạt độ an toàn $112\text{--}128$ bit!

**Quy trình Diffie–Hellman (FFDHE) chuẩn trên nhóm con cấp nguyên tố:**
Luôn làm việc trên một **số nguyên tố an toàn (safe prime)** $p = 2q + 1$ (với $q$ cũng nguyên tố) và chọn $g$ sinh ra nhóm con cấp $q$ (nếu $g$ sinh toàn bộ $\mathbb{Z}_p^*$ cấp $p-1=2q$, bit chẵn/lẻ của $a$ sẽ bị lộ qua ký hiệu Legendre!).
1. Alice chọn bí mật $a \xleftarrow{\$} \{2, \dots, q-2\}$, gửi $A = g^a \bmod p$.
2. Bob chọn bí mật $b \xleftarrow{\$} \{2, \dots, q-2\}$, gửi $B = g^b \bmod p$.
3. Kiểm tra khóa nhận được: Alice bắt buộc kiểm tra $2 \le B \le p-2$ và $B^q \equiv 1 \pmod p$ (chặn tấn công nhóm con nhỏ — **Small Subgroup Confinement Attack** nhằm ép bí mật rơi vào nhóm con cấp nhỏ như $2$ hay $3$!).
4. Khóa chia sẻ chung:
   $$K = B^a \bmod p = (g^b)^a \bmod p = g^{ab} \bmod p = (g^a)^b \bmod p = A^b \bmod p$$

**Cảnh báo Bắt buộc — Diffie–Hellman thuần không có Xác thực (MITM):** Bản thân Diffie–Hellman chỉ chống nghe lén thụ động (Eve), **không chống được tấn công Xen giữa (Man-in-the-Middle)**: kẻ chủ động Mallory có thể đứng giữa thỏa thuận $K_1$ với Alice và $K_2$ với Bob rồi giải mã/mã hóa lại toàn bộ lưu lượng. Vì thế trong TLS hay SSH, khóa DH tạm thời luôn phải đi kèm chữ ký xác thực bằng chứng chỉ PKI hoặc khóa máy chủ!

### Lớp 3 — Đánh giá 2026 & Trade-offs

Năm 2015, nghiên cứu **Logjam** chứng minh rằng với thuật toán NFS, bước tiền tính toán (precomputation) tốn kém nhất chỉ phụ thuộc vào **số nguyên tố $p$ cố định**, không phụ thuộc từng phiên kết nối; do đó các dịch vụ dùng chung các hằng số DH 1024-bit tiêu chuẩn (hoặc RFC 5114 yếu) đều nằm trong tầm ngắm giải mã hàng loạt ở cấp độ quốc gia. Do chi phí truyền khóa công khai $256\text{--}384$ byte và phép tính số lớn $3072$-bit quá chậm so với đường cong Elliptic $32$-byte, **TLS 1.3** và hệ thống hiện đại năm 2026 gần như đã thay thế hoàn toàn FFDHE bằng **ECDHE (X25519)** ở Chương 4 và cơ chế lai hậu lượng tử **ML-KEM** ở Chương 6.

---

## 4. Mật mã RSA: Giải phẫu Toán học, Bẫy "Textbook RSA" & Đệm OAEP / PSS

### Lớp 1 — Bài toán & Trực giác thực tế

**RSA** là thuật toán khóa công khai nổi tiếng nhất lịch sử, có khả năng làm cả **mã hóa** lẫn **ký số** dựa trên giả định **Bài toán RSA**: tính căn bậc $e$ modulo $n = pq$ khi không biết phân tích thừa số $p, q$ là bất khả thi. Tuy nhiên, nếu một kỹ sư viết mã hóa đơn giản theo đúng công thức sách giáo khoa $c = m^e \bmod n$ ("Textbook RSA"), hệ thống sẽ bị bẻ gãy trong chưa tới một giây dù dùng khóa dài $4096$ bit! Tại sao công thức toán học tuyệt đẹp lại vỡ vụn khi thiếu lớp đệm xác suất (**Padding**)?

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

**Thiết lập khóa RSA chuẩn:**
1. Chọn ngẫu nhiên hai số nguyên tố lớn độc lập $p, q$ xấp xỉ cùng độ dài bit (ví dụ mỗi số 1024-bit hoặc 1536-bit để tạo $n = pq$ dài 2048/3072-bit; tránh chọn $p, q$ quá gần nhau kẻo bị thuật toán Fermat phân tích $\sqrt{n}$!).
2. Tính $\varphi(n) = (p - 1)(q - 1)$ (hoặc chính xác hơn là hàm Carmichael $\lambda(n) = \operatorname{lcm}(p-1, q-1)$).
3. Chọn số mũ công khai $e$ nguyên tố cùng nhau với $\varphi(n)$ — chuẩn công nghiệp cố định $e = 65537 = 2^{16} + 1$ (chỉ có 2 bit `1`, giúp hàm xác minh/mã hóa chạy chỉ với 16 phép bình phương + 1 phép nhân!).
4. Tính khóa bí mật $d = e^{-1} \bmod \lambda(n)$.
5. Mã hóa: $c = m^e \bmod n$. Giải mã: $m = c^d \bmod n$.

**Tính đúng đắn qua Định lý Euler & CRT:** Vì $e d \equiv 1 \pmod{\varphi(n)}$, tồn tại $k \in \mathbb{Z}$ sao cho $ed = 1 + k(p-1)(q-1)$.
- Nếu $p \nmid m$, theo Fermat nhỏ $m^{p-1} \equiv 1 \pmod p \implies m^{ed} \equiv m \cdot (m^{p-1})^{k(q-1)} \equiv m \pmod p$.
- Nếu $p \mid m$, thì $m \equiv 0 \pmod p \implies m^{ed} \equiv 0 \equiv m \pmod p$.
Tương tự $m^{ed} \equiv m \pmod q$. Theo **CRT** (vì $\gcd(p, q) = 1$), hai đồng dư theo $p$ và $q$ kéo theo duy nhất $m^{ed} \equiv m \pmod{pq}$ cho **mọi $m \in \mathbb{Z}_n$** (kể cả khi $\gcd(m, n) \neq 1$!).

**Bốn cái bẫy chí tử của "Textbook RSA" ($c = m^e \bmod n$):**
1. **Tất định (Deterministic):** Cùng một bản rõ $m$ luôn ra cùng bản mã $c$. Kẻ nghe lén thử mã hóa đoán `"YES"`/`"NO"` bằng khóa công khai $e$ sẽ biết ngay câu trả lời (không đạt chuẩn **IND-CPA**).
2. **Tính Đồng cấu Nhân (Multiplicative Malleability):** $(m_1^e)(m_2^e) \equiv (m_1 m_2)^e \pmod n$. Với chữ ký thô $s_1 = m_1^d$, $s_2 = m_2^d$, kẻ tấn công tự nhân $s_1 s_2 \bmod n$ để **giả mạo hợp lệ chữ ký cho $m_1 m_2$** mà không cần biết khóa bí mật $d$!
3. **Tấn công $e$ nhỏ & Thông điệp nhỏ ($m^e < n$):** Nếu dùng $e = 3$ và gửi số ngắn (ví dụ khóa AES 128-bit có giá trị $m < 2^{128}$ khi $n \approx 2^{2048}$), thì $m^3 < 2^{384} \ll n$. Phép lấy modulo $n$ **chưa hề cuộn vòng**! Kẻ tấn công chỉ việc lấy căn bậc 3 số nguyên thông thường $\sqrt[3]{c}$ trên $\mathbb{R}$ là lấy lại được $m$ tức thì. Tương tự, **Tấn công Quảng bá Håstad**: gửi cùng một thông điệp $m$ tới $3$ người dùng $n_1, n_2, n_3$ đều dùng $e=3$ cho phép dùng **CRT** ghép $c_1, c_2, c_3$ thành $m^3 \bmod (n_1 n_2 n_3)$, rồi lấy căn bậc 3 tìm ra $m$!
4. **Rò rỉ Oracle Giải đệm (Bleichenbacher PKCS#1 v1.5 Attack):** Đệm cũ `PKCS#1 v1.5` gắn hai byte cố định `0x00 || 0x02` ở đầu khối; nếu máy chủ vô tình để lộ (kể cả qua độ trễ micro-giây trong **Marvin Attack**) xem bản mã giải ra có bắt đầu bằng `0x00 0x02` hay không, kẻ tấn công chỉ cần gửi các bội $(c \cdot s^e) \bmod n$ để thu hẹp khoảng giá trị $m$ bằng tìm kiếm nhị phân và giải mã hoàn toàn thông điệp mật!

**Giải pháp Bắt buộc — Đệm Xác suất RSA-OAEP & RSA-PSS:**

```text
Giải phẫu Mạng Feistel 2 Vòng trong RSA-OAEP (Optimal Asymmetric Encryption Padding):
Đầu vào: Thông điệp M, Label L, Seed ngẫu nhiên r (độ dài k0 = hLen)
  DB = Hash(L) || 0x00...00 || 0x01 || M     (đệm dữ liệu cố định chiều dài)
  maskedDB = DB ⊕ MGF1(r, len(DB))           (lớp ngẫu nhiên hóa DB bằng seed r)
  maskedSeed = r ⊕ MGF1(maskedDB, len(r))    (ràng buộc chéo r phụ thuộc toàn bộ DB)
  EM = 0x00 || maskedSeed || maskedDB        (phải < n trước khi tính EM^e mod n)

=> Thay đổi bất kỳ 1 bit nào của bản mã đều làm đảo maskedSeed => hỏng toàn bộ maskedDB
   => kiểm tra Hash(L) và 0x01 sụp đổ ngẫu nhiên (Chống chọn bản mã IND-CCA2)!
```

:::concept Tại sao OAEP (Mã hóa) và PSS (Ký số) biến RSA thô thành Cơ chế An toàn Chứng minh được?
Cả **RSA-OAEP (RFC 8017)** lẫn **RSA-PSS** đều biến đổi đầu vào qua cấu trúc mạng Feistel + hàm mở rộng mặt nạ **MGF1** dùng **seed/salt ngẫu nhiên tươi mới** mỗi lần chạy:
- **OAEP (IND-CCA2):** Che phủ toàn bộ khối số bằng phép XOR giả ngẫu nhiên hai chiều (`maskedDB` và `maskedSeed`). Kẻ tấn công không thể nhân bản mã hay đoán cấu trúc đầu khối `0x00 0x02` như PKCS#1 v1.5.
- **PSS (EUF-CMA):** Kèm một giá trị `salt` ngẫu nhiên vào thông điệp trước khi băm và trộn qua MGF1, giúp chữ ký RSA mang tính xác suất và đạt chứng minh an toàn chặt chẽ trong mô hình Random Oracle ngay cả khi hàm băm đầu vào suy yếu phần nào.
:::

Dưới đây là đoạn mã Python minh họa hai cuộc tấn công kinh điển vào Textbook RSA (khai căn $e=3$ và CRT Håstad Broadcast) để thấy tận mắt vì sao đệm ngẫu nhiên dài toàn khối là bắt buộc:

```python
def int_cuberoot(y: int) -> int:
    lo, hi = 0, y
    while lo <= hi:
        mid = (lo + hi) // 2
        c = mid * mid * mid
        if c == y:
            return mid
        if c < y:
            lo = mid + 1
        else:
            hi = mid - 1
    return hi

# Tấn công Håstad Broadcast (e = 3, gửi cùng bí mật m tới 3 người nhận)
n1, n2, n3 = 10403, 11663, 14351  # ba tích p*q nguyên tố cùng nhau đôi một (101*103, 107*109, 113*127)
e = 3
m = 1337                          # m < min(n1,n2,n3) và m^3 > n1 nên riêng lẻ đã cuộn vòng mod n_i!
c1, c2, c3 = pow(m, e, n1), pow(m, e, n2), pow(m, e, n3)

# Kẻ nghe lén giải CRT tìm X = m^3 mod (n1*n2*n3)
M = n1 * n2 * n3
X = (
    c1 * (M // n1) * pow(M // n1, -1, n1)
    + c2 * (M // n2) * pow(M // n2, -1, n2)
    + c3 * (M // n3) * pow(M // n3, -1, n3)
) % M

recovered_m = int_cuberoot(X)
print(f"Bản mã riêng lẻ: c1={c1}, c2={c2}, c3={c3} (đã tràn modulo từng khóa)")
print(f"Sau khi ghép CRT: X={X} == m^3 -> Căn bậc 3 khôi phục m = {recovered_m}!")
assert recovered_m == m
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

:::modern2026 Thực trạng RSA & Diffie–Hellman Năm 2026: Thoái vị PKCS#1 v1.5 & FFDHE | status=evolved
So với thời kỳ đầu thống trị chứng chỉ web, mật mã khóa công khai cổ điển trên $\mathbb{Z}_n$ và $\mathbb{Z}_p^*$ đã thu hẹp vai trò mạnh mẽ vào năm 2026:
- **FFDHE bị thay thế:** Giao thức TLS 1.3 và SSH mặc định ưu tiên **ECDHE (`X25519`)** và cơ chế lai hậu lượng tử **`X25519MLKEM768`** (Chương 4 & 6) để tránh kích thước khóa 3072-bit và rủi ro tiền tính toán sàng chỉ số kiểu Logjam.
- **Loại bỏ PKCS#1 v1.5 khỏi giải mã:** Lỗ hổng **Marvin Attack** khẳng định đệm cũ PKCS#1 v1.5 cực kỳ khó viết hằng-thời gian trước kênh kề xử lý lỗi; mọi hệ thống di sản buộc phải dùng **RSA-OAEP** (mã hóa) và **RSA-PSS** (ký số) với kích thước tối thiểu $2048\text{--}3072$ bit và kiểm chứng lại chữ ký RSA-CRT chống Bellcore Fault.
:::

Bước sang năm 2026, vị thế của RSA trong kiến trúc bảo mật rất rõ ràng:
- **Không dùng cho hệ thống thiết kế mới:** Khóa RSA-2048 hay RSA-3072 cồng kềnh, sinh khóa cực chậm (tốn hàng chục mili-giây tìm số nguyên tố lớn), giải mã nặng hơn ECC hàng chục lần, và dễ dính lỗi triển khai khi đệm sai.
- **Bắt buộc nâng chuẩn nếu phải duy trì di sản PKI:** Khi phải tương tác với chứng thư hoặc phần mềm cũ dùng RSA, chỉ chấp nhận **RSA-OAEP** (với SHA-256) cho mã hóa khóa và **RSA-PSS** cho ký số. Triệt tiêu hoàn toàn giải mã **PKCS#1 v1.5** ở các máy chủ TLS/SSH vì lỗ hổng **Marvin Attack** chứng minh rằng ngay cả các thư viện cố viết hằng-thời gian cho PKCS#1 v1.5 vẫn rất khó bịt kín mọi kênh kề độ trễ xử lý lỗi!

---

## Tóm tắt Chương 3

Chương 3 đã bóc tách trọn vẹn trụ cột toán học của mật mã khóa công khai thế hệ đầu:
- **Thuật toán Euclid Mở rộng** tìm $\gcd$ và nghịch đảo nhân $a^{-1} \bmod n$ trong $O(\log n)$ thông qua đẳng thức Bézout.
- **Hàm Euler $\varphi(n)$, Định lý Fermat Nhỏ và CRT** giải thích phép hoàn nguyên $m^{ed} \equiv m \pmod n$, tăng tốc RSA-CRT 4 lần đồng thời cảnh báo bẫy Bellcore Fault Attack.
- **Diffie–Hellman** trên $\mathbb{Z}_p^*$ dựa trên bài toán DLP nhưng cần $p \ge 3072$ bit vì thuật toán sàng chỉ số NFS và bắt buộc xác thực chống MITM.
- **RSA** đòi hỏi lớp đệm xác suất **OAEP / PSS** để chống tấn công đồng cấu, $e$ nhỏ và Bleichenbacher/Marvin oracle.

Với kích thước khóa 3072 bit cồng kềnh của RSA/DH làm chậm bắt tay mạng di động và IoT, ngành mật mã học cần một cấu trúc nhóm mới có bài toán logarit rời rạc khó hơn gấp bội trên cùng độ dài bit. Đó chính là bước nhảy ngoạn mục sang **Đường cong Elliptic (ECC), Curve25519 và HKDF** ở **Chương 4**.
