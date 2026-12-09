# Chương 0: Nhập môn Trực quan — Từ Toán Rời rạc đến Automata & Mật mã học Ứng dụng

Khi bạn gõ một địa chỉ trang web vào thanh tìm kiếm của trình duyệt, bấm nút gửi tin nhắn được mã hóa đầu-cuối hoặc tải về một bản cập nhật phần mềm mới, hàng loạt cơ chế toán học tinh vi lặng lẽ phối hợp chỉ trong vài mili-giây. Nếu bước ra khỏi bề mặt gọi thư viện có sẵn, bạn sẽ nhận ra một sự thật đầy bất ngờ: toàn bộ thế giới trình phân tích đầu vào, kiểm chứng tính toàn vẹn dữ liệu và bảo mật truyền thông hiện đại được xây dựng trên cùng một nền móng chung — **Toán học Rời rạc (Discrete Mathematics)**, **Lý thuyết Automata** và **Số học trên Tập Hữu hạn**.

Cuốn sách này không trình bày toán rời rạc theo kiểu chứng minh khô khan tách rời thực tế, cũng không liệt kê thuật toán mật mã như một công thức nấu ăn mù mờ. Chương 0 sẽ mở ra bức tranh đầu–cuối xuyên suốt 7 chương, giúp bạn nhìn thấy cách từng viên gạch toán học rời rạc khớp nối vào hệ thống thực tế, tự tay chạy 5 thí nghiệm kiểm chứng ngay trên máy cá nhân và tránh những cái bẫy phổ biến nhất mà cả lập trình viên lâu năm vẫn thường vấp phải.

---

## 1. Hành trình Đầu–Cuối: Một Yêu cầu An toàn Đi qua Những Tầng Toán học Nào?

Hãy hình dung bạn đang vận hành một dịch vụ API tiếp nhận đơn hàng và xác minh chứng thư bảo mật năm 2026. Trước khi một byte dữ liệu kinh doanh được xử lý, yêu cầu từ thiết bị người dùng phải vượt qua 5 chốt chặn nối tiếp nhau:

```text
[1. Bộ lọc Đầu vào & WAF]
    Regex / Máy trạng thái (DFA / Thompson NFA)
    Chặn chuỗi độc hại gây bùng nổ O(2^n) (ReDoS)  ──> Chương 2
           │
           ▼
[2. Xác minh Danh tính & Chuỗi Chứng chỉ]
    PKI, Chữ ký số Ed25519 / ML-DSA & Merkle Tree
    Chứng minh log chứng chỉ không bị chèn lén        ──> Chương 4, 5, 6
           │
           ▼
[3. Thỏa thuận Khóa Phiên Lai ghép]
    Số học Modulo / Đường cong Elliptic (X25519)
    + Mạng lưới Hậu lượng tử (ML-KEM-768)             ──> Chương 3, 4, 6
           │
           ▼
[4. Dẫn xuất Khóa theo Ngữ cảnh]
    HKDF (Extract-then-Expand) tách khóa gửi/nhận     ──> Chương 4
           │
           ▼
[5. Vận chuyển Bí mật & Toàn vẹn Dữ liệu]
    AEAD (AES-GCM trên GF(2^128) / ChaCha20-Poly1305)
    Bảo vệ từng gói tin với Nonce không bao giờ lặp   ──> Chương 5
```

Xuyên suốt cả 5 chốt chặn đó là lớp nền tảng chung nằm ở **Chương 1**: **Logic vị từ** giúp phát biểu chính xác định nghĩa an toàn; **Quy nạp cấu trúc** chứng minh bộ phân tích hay cây băm hoạt động đúng với mọi kích thước đầu vào; **Nguyên lý Chuồng bồ câu và Nghịch lý Ngày sinh** định ra độ dài tối thiểu của hàm băm và mã định danh; còn **Lý thuyết Đồ thị và Thứ tự Bộ phận (DAG)** mô tả cả sơ đồ chuyển trạng thái của máy hữu hạn lẫn cấu trúc liên kết của cây Merkle và lịch sử phiên bản.

---

## 2. Tại sao Thế giới Hệ thống và Bảo mật Lại Dựa vào Toán Rời rạc?

Nhiều kỹ sư xuất thân từ mảng Khoa học Dữ liệu hoặc AI quen thuộc với **Giải tích liên tục** và **Đại số tuyến tính** trên tập số thực $\mathbb{R}$ (nội dung đã được giải phẫu chi tiết trong cuốn `mml-book`). Ở thế giới số thực, một sai số làm tròn $10^{-7}$ trong dấu phẩy động IEEE 754 hầu như vô hại: điểm ảnh chỉ lệch sắc độ không đáng kể, mô hình dự đoán chỉ xê dịch xác suất đôi chút.

Trong **Automata và Mật mã học**, sai lệch **đúng 1 bit** làm thay đổi hoàn toàn bản chất bài toán:

- Nếu một ký tự trong biểu thức chính quy khiến máy trạng thái đi nhầm cung chuyển, dữ liệu độc hại lọt qua tường lửa hoặc máy chủ kẹt cứng vì quay lui hàm mũ.
- Nếu hàm giải mã $D_k(E_k(m))$ lệch 1 bit so với thông điệp $m$ ban đầu, toàn bộ văn bản mất khả năng khôi phục.
- Nếu trong chữ ký số ECDSA, hai lần ký dùng chung một số ngẫu nhiên $k$ hoặc rò rỉ chỉ vài bit đầu của $k$ qua độ trễ tính toán, kẻ tấn công giải ngược ra **toàn bộ khóa bí mật** bằng vài phép toán tuyến tính modulo.
- Ngược lại, trong hàm băm mật mã như SHA-256 hay BLAKE3, thay đổi 1 bit đầu vào phải tạo ra hiệu ứng thác đổ (**Avalanche Effect**), làm khoảng 50% số bit đầu ra đảo lộn không thể đoán trước.

Vì mọi phép biến đổi phải **chính xác tuyệt đối** và **đảo ngược được có điều kiện**, toán học đằng sau hệ thống an toàn chuyển từ không gian liên tục $\mathbb{R}$ sang **cấu trúc rời rạc hữu hạn**: vành số nguyên modulo $\mathbb{Z}_n$, trường hữu hạn $\mathbb{F}_p$ và $\mathrm{GF}(2^{128})$, nhóm điểm trên đường cong Elliptic, và máy trạng thái hữu hạn $M = (Q, \Sigma, \delta, q_0, F)$.

| Trục Toán học | Bản chất Cấu trúc | Ứng dụng Trực tiếp trong Hệ thống |
| :--- | :--- | :--- |
| **Logic & Quy nạp** | Chân trị rời rạc, suy diễn có điều kiện, chứng minh đệ quy | Kiểm chứng bất biến thuật toán, chứng minh tính đúng của cây cú pháp và giao thức |
| **Tổ hợp & Xác suất Rời rạc** | Đếm hoán vị/tổ hợp, Chuồng bồ câu, Birthday Paradox $\sqrt{2^n}$ | Định cỡ độ dài khóa, ngưỡng va chạm hàm băm (256-bit) và giới hạn đổi khóa nonce |
| **Đồ thị & Poset (DAG)** | Quan hệ thứ tự bộ phận, sơ đồ Hasse, đồ thị có hướng | Lập lịch phụ thuộc, máy trạng thái DFA/NFA, cây Merkle-DAG |
| **Ngôn ngữ Hình thức** | Văn phạm chính quy, Bổ đề Bơm, máy hữu hạn trạng thái | Trình tách từ vựng (Lexer), bộ định tuyến URL, kiểm tra đầu vào miễn nhiễm ReDoS |
| **Số học Modulo & Trường Hữu hạn** | UCLN mở rộng, định lý CRT, lũy thừa rời rạc, đa thức $\mathrm{GF}(2^m)$ | RSA, Diffie–Hellman, GHASH của AES-GCM, Poly1305, biến đổi NTT hậu lượng tử |
| **Nhóm Elliptic & Mạng Lưới (Lattice)** | Nhóm giao hoán điểm trên $\mathbb{F}_p$, bài toán vectơ ngắn LWE | Trao đổi khóa X25519, chữ ký Ed25519, chuẩn PQC NIST ML-KEM & ML-DSA |

---

## 3. Bản đồ Kiến thức Toàn sách (Knowledge Map)

Dù cuốn sách đi theo tiến trình từ nền tảng toán rời rạc lên đến giao thức bảo mật năm 2026, mỗi chương đều được thiết kế tự chứa theo cấu trúc phân tầng 3 lớp (*Bài toán & Trực giác* $\to$ *Giải phẫu cơ chế tầng thấp* $\to$ *Đánh giá 2026 & Trade-offs*) để bạn dễ dàng tra cứu:

| Chương | Chủ đề Trọng tâm | Câu hỏi Thực tế được Giải đáp | Liên kết Tài liệu Khác |
| :--- | :--- | :--- | :--- |
| **Ch.01** | Logic, Quy nạp, Tổ hợp & Đồ thị | Tại sao hàm băm chống va chạm 128-bit lại cần đầu ra dài **256 bit**? Làm sao chứng minh thuật toán đệ quy trên cây không bao giờ lặp vô tận? | Nền tảng đồ thị, cây & $O(\cdot)$ xem thêm `dsa-algorithms` |
| **Ch.02** | Ngôn ngữ Hình thức, DFA/NFA & ReDoS | Tại sao một biểu thức `(a+)+b` ngắn gọn có thể làm treo CPU 100% ở Node.js/Python nhưng chạy tức thì trên Rust `regex` và Go `regexp`? | Thiết kế Lexer/Parser chi tiết trong các ngôn ngữ lập trình |
| **Ch.03** | Số học Modulo & Mật mã Cổ điển | RSA tìm khóa bí mật $d$ như thế nào? Vì sao "Textbook RSA" $m^e \bmod n$ sập hoàn toàn ngoài thực tế nếu thiếu đệm OAEP/PSS? | — |
| **Ch.04** | Đường cong Elliptic, X25519, Ed25519 & HKDF | Tại sao khóa ECC 256-bit an toàn ngang RSA 3072-bit? Vì sao Sony PlayStation 3 từng mất khóa ký gốc vì một số $k$ lặp lại, và Ed25519 khắc phục ra sao? | — |
| **Ch.05** | Đối xứng, AEAD, Hàm Băm & Merkle Tree | Chuyện gì xảy ra trên trường $\mathrm{GF}(2^{128})$ nếu AES-GCM dùng trùng một nonce 96-bit? Tại sao `SHA-256` dễ bị nối dài thông điệp còn `SHA-3` và `BLAKE3` thì không? | So sánh tấn công web Padding Oracle & JWT ở `owasp-wstg` |
| **Ch.06** | Zero-Knowledge, Hậu lượng tử NIST & Kênh kề | Giao thức Schnorr chứng minh biết bí mật mà không tiết lộ bí mật bằng cách nào? Khi máy tính lượng tử xuất hiện, vì sao TLS 1.3 chạy lai `X25519MLKEM768`? | Tối ưu CPU, nhánh & cache ở `agner-optimizing-assembly` |

---

## 4. Năm Thí nghiệm Tự Kiểm chứng Chạy Ngay trên Máy

Không cần đợi đọc hết lý thuyết, bạn có thể mở terminal và chạy ngay 5 đoạn kiểm chứng dưới đây bằng **Python 3** (thư viện chuẩn sẵn có) và **OpenSSL** để tận mắt quan sát các hiện tượng toán học sẽ được mổ xẻ ở các chương sau.

### Thí nghiệm 1: Lũy thừa nhanh Modulo & Nghịch đảo Nhân trong RSA (Python)

Phép lũy thừa modulo $a^b \bmod n$ với số nguyên hàng nghìn bit không thể tính bằng cách tính $a^b$ trước rồi chia lấy dư (vì $a^b$ sẽ vượt xa tổng số nguyên tử trong vũ trụ). Thay vào đó, thuật toán bình phương và nhân liên tiếp (**Square-and-Multiply**) chỉ mất $O(\log b)$ bước, kết hợp với thuật toán Euclid mở rộng để tìm khóa giải mã $d = e^{-1} \bmod \varphi(n)$:

```python
# Lưu thành exp01_mod_rsa.py hoặc chạy trực tiếp bằng: python3 -
p, q = 61, 53                  # Hai số nguyên tố nhỏ minh họa (thực tế dài >= 1024 bit)
n = p * q                      # 3233
phi_n = (p - 1) * (q - 1)      # 3120
e = 17                         # Số mũ công khai nguyên tố cùng nhau với phi_n

# Python 3.8+ tích hợp sẵn nghịch đảo modulo bằng thuật toán Euclid mở rộng
d = pow(e, -1, phi_n)          # 2753 vì 17 * 2753 = 46801 = 15 * 3120 + 1

message = 42
ciphertext = pow(message, e, n)
decrypted = pow(ciphertext, d, n)

print(f"n={n}, phi(n)={phi_n}, e={e}, d={d}")
print(f"Kiểm chứng e*d mod phi(n) = {(e * d) % phi_n}")
print(f"Bản rõ={message} -> Bản mã={ciphertext} -> Giải mã={decrypted}")
assert decrypted == message
```

Khi chạy đoạn mã trên, bạn sẽ thấy $17 \times 2753 \equiv 1 \pmod{3120}$, và hàm `pow(ciphertext, d, n)` khôi phục chính xác giá trị `42`. Ở **Chương 3**, chúng ta sẽ giải phẫu thuật toán Euclid mở rộng tạo ra $2753$, định lý Euler đứng sau phép hoàn nguyên và lý do tuyệt đối không được dùng công thức thô `pow(m, e, n)` này ngoài thực tế.

### Thí nghiệm 2: Bùng nổ Quay lui ReDoS trên Động cơ Regex `re` của Python

Cú pháp Regex quen thuộc như `(a+)+b` ẩn chứa một cái bẫy hàm mũ trong các động cơ quay lui truyền thống (PCRE, Python `re`, JavaScript `RegExp`). Hãy chạy phép đo thời gian tăng gấp đôi theo mỗi ký tự `'a'` thêm vào khi cuối chuỗi là ký tự không khớp `'!'`:

```python
import re
import time

pattern = re.compile(r"^(a+)+b$")

print("Độ dài n | Thời gian chạy (ms) | Hệ số tăng")
prev_ms = None
for n in [14, 16, 18, 20, 22, 24]:
    payload = ("a" * n) + "!"
    t0 = time.perf_counter()
    matched = pattern.match(payload)
    dt_ms = (time.perf_counter() - t0) * 1000.0
    ratio = f"{dt_ms / prev_ms:.2f}x" if prev_ms and prev_ms > 0.01 else "-"
    print(f"n={n:2d}     | {dt_ms:15.3f} ms | {ratio} (match={bool(matched)})")
    prev_ms = dt_ms
```

Trên một máy tính tiêu chuẩn, bạn sẽ thấy thời gian nhảy vọt xấp xỉ $4\times$ sau mỗi lần tăng $+2$ ký tự (tức tăng $2\times$ cho mỗi ký tự đơn lẻ — đúng chuẩn $O(2^n)$!): tại $n = 24$ đã mất hàng trăm mili-giây đến hơn một giây, còn tại $n = 40$ tiến trình sẽ treo đứng nhiều ngày. Trong khi đó, bộ máy **Thompson NFA** ở **Chương 2** giải quyết cùng biểu thức và cùng đầu vào này chỉ trong chưa tới $0.05$ mili-giây với chi phí $O(n)$.

### Thí nghiệm 3: Hiệu ứng Thác đổ SHA-256 & Thảm họa Hủy khóa Mã dòng khi Trùng Nonce

Thử nghiệm sau minh họa hai tính chất đối lập nhưng đều mang tính sống còn của mật mã đối xứng ở **Chương 5**: (a) thay đổi 1 bit của thông điệp làm đảo khoảng một nửa số bit băm SHA-256; (b) tái sử dụng cùng một khóa dòng (tương đương trùng Nonce trong AES-CTR/GCM hoặc ChaCha20) làm lộ ngay phép XOR của hai bản rõ:

```python
import hashlib

# Phần A: Hiệu ứng thác đổ (Avalanche Effect) của SHA-256
m1 = b"Chuyen khoan 1000 VND cho Alice"
m2 = b"Chuyen khoan 1000 VND cho Alicd"  # Chỉ khác đúng 1 bit ở ký tự cuối ('e'=0x65 vs 'd'=0x64)
h1 = hashlib.sha256(m1).digest()
h2 = hashlib.sha256(m2).digest()
diff_bits = sum((b1 ^ b2).bit_count() for b1, b2 in zip(h1, h2))
print(f"SHA-256 h1: {h1.hex()}")
print(f"SHA-256 h2: {h2.hex()}")
print(f"Khác 1 bit đầu vào -> đổi {diff_bits}/256 bit đầu ra ({diff_bits/256:.1%})")

# Phần B: Tái sử dụng Keystream / Nonce làm mất hoàn toàn tính bí mật
keystream = hashlib.sha256(b"secret-key||reused-nonce").digest()
p1 = b"ATTACK_AT_DAWN_0123456789ABCDEF!"
p2 = b"DEFEND_WEST_GATE_FEDCBA98765432!"
c1 = bytes(a ^ b for a, b in zip(p1, keystream))
c2 = bytes(a ^ b for a, b in zip(p2, keystream))

# Kẻ tấn công chỉ cần lấy C1 XOR C2 = P1 XOR P2 (khóa biến mất hoàn toàn!)
xor_p1_p2 = bytes(a ^ b for a, b in zip(c1, c2))
assert xor_p1_p2 == bytes(a ^ b for a, b in zip(p1, p2))
print("C1 ^ C2 khớp 100% P1 ^ P2 -> Nếu biết P1, giải ngay ra P2:",
      bytes(a ^ b for a, b in zip(xor_p1_p2, p1)).decode())
```

### Thí nghiệm 4: Kiểm chứng Toán học Nonce-Reuse trên AES-GCM (Không cần Thư viện Ngoài)

Ngay cả khi sử dụng hàm băm xác thực mạnh ở tầng AEAD như **AES-GCM**, việc lặp lại cùng một Nonce không chỉ làm lộ `P1 ^ P2` như Thí nghiệm 3 mà còn phá vỡ hoàn toàn lớp bảo vệ toàn vẹn **GHASH** trên trường $\mathrm{GF}(2^{128})$. Đoạn mã Python thuần dưới đây mô phỏng phép nhân trường Galois $\mathrm{GF}(2^{128})$ và chứng minh cách hai bản mã trùng Nonce triệt tiêu hằng số mặt nạ $E_K(J_0)$, thu gọn phương trình thẻ xác thực về một đa thức đơn giản:

```python
# Phép nhân trong GF(2^128) theo chuẩn NIST SP 800-38D (đa thức R = 0xE1 << 120)
def gf128_mul(x: int, y: int) -> int:
    z = 0
    v = x
    for i in range(128):
        if (y >> (127 - i)) & 1:
            z ^= v
        lsb = v & 1
        v >>= 1
        if lsb:
            v ^= (0xE1 << 120)
    return z

# Giả sử khóa GHASH H = E_K(0^128) và mặt nạ E_K(J0) cố định khi trùng Nonce
H = 0x66e94bd4ef8a2c3b884cfa59ca342b2e
E_J0 = 0x58e2fccefa7e3061367f1d57a4e7455a
L_block = (0 << 64) | 128  # 0 bit AAD, 128 bit ciphertext

def gcm_tag_1block(c: int) -> int:
    # GHASH = ((C * H) ^ L) * H = C*H^2 ^ L*H
    g = gf128_mul(gf128_mul(c, H) ^ L_block, H)
    return g ^ E_J0

C1 = 0x0388dace60b6a392f328c2b971b2fe78
C2 = 0xdeadbeefcafebabe0123456789abcdef
T1 = gcm_tag_1block(C1)
T2 = gcm_tag_1block(C2)

# Kiểm chứng đẳng thức tấn công Forbidden Attack: T1 ^ T2 == (C1 ^ C2) * H^2
H2 = gf128_mul(H, H)
assert (T1 ^ T2) == gf128_mul(C1 ^ C2, H2)
print(f"T1 ^ T2          = {T1 ^ T2:032x}")
print(f"(C1 ^ C2) * H^2  = {gf128_mul(C1 ^ C2, H2):032x}")
print("Xác nhận: (L*H) và E_K(J0) triệt tiêu hoàn toàn! Kẻ tấn công giải căn bậc hai tìm lại được H.")
```

Đoạn mã trên chạy tức thì và khẳng định rằng chỉ cần lặp lại một cặp `(Key, Nonce)` duy nhất trên AES-GCM, toàn bộ lớp xác thực toàn vẹn cho mọi thông điệp tương lai dưới khóa đó đều sụp đổ. Bạn sẽ được thực hành trực quan cơ chế khôi phục $H$ và giả mạo thẻ tag này ngay trong bài Lab của Chương 5.

### Thí nghiệm 5: Tạo Khóa, Ký Số và Kiểm tra Hậu lượng tử bằng OpenSSL CLI

Nếu máy bạn đã cài `openssl` (tốt nhất là bản `3.2+` hoặc `3.5+` hỗ trợ sẵn PQC NIST), bạn có thể kiểm tra tức thì quy trình tạo cặp khóa Ed25519 (đại diện chuẩn cổ điển hiện đại ở Chương 4) và danh sách thuật toán Hậu lượng tử:

```bash
# 1. Tạo khóa bí mật Ed25519 (32 byte hạt giống) và trích xuất khóa công khai
openssl genpkey -algorithm Ed25519 -out ed25519_priv.pem
openssl pkey -in ed25519_priv.pem -pubout -out ed25519_pub.pem

# 2. Ký số trên thông điệp nhị phân (lưu ý Ed25519 ký trực tiếp raw message, không tiền băm rời)
printf "Release v2026.1 sha256:9f86d081" > release.txt
openssl pkeyutl -sign -inkey ed25519_priv.pem -rawin -in release.txt -out release.sig

# 3. Xác minh chữ ký thành công ("Signature Verified Successfully")
openssl pkeyutl -verify -pubin -inkey ed25519_pub.pem -rawin -in release.txt -sigfile release.sig

# 4. Kiểm tra hỗ trợ ML-KEM / ML-DSA trên OpenSSL 3.5+ (nếu có)
openssl list -kem-algorithms | grep -i ml-kem || echo "OpenSSL < 3.5: chưa tích hợp ML-KEM"
rm -f ed25519_priv.pem ed25519_pub.pem release.txt release.sig
```

---

## 5. Bốn Ngộ nhận Chết người & Lộ trình Đọc theo Cấp độ

Trước khi đi sâu vào Chương 1, hãy đóng khung hai nguyên tắc định hướng quan trọng nhất cho người mới lẫn kỹ sư lâu năm.

:::tip Bốn sai lầm kinh điển cần loại bỏ ngay từ Chương 0
1. **"Tự thiết kế thuật toán mật mã riêng để bảo mật hơn (Security through Obscurity)":** Trong mật mã học hiện đại theo nguyên lý **Kerckhoffs**, độ an toàn của một hệ thống phải nằm hoàn toàn ở sự bí mật của **khóa**, ngay cả khi đối phương biết từng dòng mã nguồn và từng phép toán của thuật toán. Thuật toán tự chế hầu như luôn sụp đổ trước các phép phân tích vi sai, tuyến tính hoặc cấu trúc đại số đơn giản.
2. **Đánh đồng Encoding, Hashing, Encryption và MAC:** Base64 hay Hex chỉ là **mã hóa biểu diễn (Encoding)** giúp truyền dữ liệu qua kênh văn bản, không hề che giấu thông tin. Hàm băm (SHA-256) là **nén một chiều không khóa** để kiểm tra lỗi ngẫu nhiên hoặc làm dấu vân tay nội dung, không chứng minh được người gửi. Mã hóa đối xứng (AES-CTR) giữ bí mật nhưng **không tự động chống sửa đổi** (kẻ xấu vẫn lật bit bản mã có chủ đích được!). Để vừa bí mật vừa toàn vẹn, bắt buộc dùng **AEAD** (hoặc Encrypt-then-MAC).
3. **Tin rằng mọi biểu thức chính quy (Regex) đều an toàn và có thể phân tích mọi thứ:** Động cơ Regex quay lui thông dụng trong Python/JS/PCRE có thể ăn cạn CPU chỉ vì một chuỗi lặp 30 ký tự (ReDoS), và về mặt lý thuyết Automata, Regex thuần túy không bao giờ phân tích được cấu trúc lồng ghép độ sâu tùy ý như JSON, XML hay HTML.
4. **Coi nhẹ độ dài Nonce và rò rỉ thời gian (Timing Side-Channel):** Dùng hàm băm tốt hay thuật toán AEAD chuẩn chưa đủ; chỉ cần dùng khóa AES-GCM với bộ sinh nonce ngẫu nhiên vượt ngưỡng va chạm Birthday hoặc viết một câu lệnh `if` so sánh chuỗi tag từng byte (`==` thay vì `hmac.compare_digest`), toàn bộ bức tường toán học sẽ bị khoét thủng.
:::

:::note Lộ trình Đọc Tối ưu theo Trình độ
- **Nếu bạn là Người mới / Sinh viên Khoa học Máy tính:** Đọc tuần tự từ **Chương 1 $\to$ Chương 2 $\to$ Chương 3 $\to$ Chương 4 $\to$ Chương 5 $\to$ Chương 6**. Nếu quên các khái niệm đồ thị cơ bản (BFS/DFS, cây khung) hoặc ký hiệu $O(n)$, hãy mở xem trước **Chương 0** của tài liệu `dsa-algorithms`. Đừng vội học thuộc các hằng số mật mã; hãy tập trung vào bài toán mà từng cấu trúc giải quyết ở **Lớp 1** mỗi mục trước khi vào giải phẫu **Lớp 2**.
- **Nếu bạn là Kỹ sư Backend / DevOps / Systems:** Có thể lướt nhanh phần quy nạp cơ bản ở đầu **Chương 1**, dừng kỹ ở **Nghịch lý Ngày sinh**, đọc sâu **Chương 2** (chống ReDoS tại API Gateway và Regex engine trong ngôn ngữ hệ thống), nhảy qua chứng minh dài ở **Chương 3** để nắm **RSA-OAEP/PSS**, tập trung toàn lực vào **Chương 4 (X25519, Ed25519, HKDF)**, **Chương 5 (AEAD, quản lý Nonce, Merkle Tree)** và **Bảng chuyển dịch Hậu lượng tử 2026 ở Chương 6**.
- **Nếu bạn là Kỹ sư Bảo mật / Security Researcher:** Đọc kỹ mọi khối **Lớp 2 (Giải phẫu tầng thấp)** và **Lớp 3 (Trade-offs 2026)**, đặc biệt là cơ chế bùng nổ ReDoS, các cuộc tấn công chọn bản mã vào Textbook RSA / PKCS#1 v1.5, khôi phục khóa `k` trong ECDSA kiểu PS3, Forbidden Attack trên `GF(2^128)` của AES-GCM, Length Extension trên Merkle–Damgård, biến đổi Fiat–Shamir và bẫy kênh kề trình biên dịch (`KyberSlash` / hằng-thời gian) ở Chương 6.
:::

Bây giờ, chúng ta hãy đặt những viên gạch đầu tiên bằng ngôn ngữ chính xác của Logic, Quy nạp, Tổ hợp và Lý thuyết Đồ thị ở **Chương 1**.
