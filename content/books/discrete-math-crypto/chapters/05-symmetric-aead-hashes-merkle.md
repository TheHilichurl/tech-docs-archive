# Chương 5: Mật mã Đối xứng, AEAD (AES-GCM & ChaCha20-Poly1305), Hàm Băm & Merkle Tree

Khi hai đầu kết nối đã bắt tay xong qua Chương 3 hoặc Chương 4 để sở hữu khóa phiên chung 256-bit, toàn bộ lưu lượng hàng gigabyte mỗi giây sau đó được giao cho **Mật mã Đối xứng** và **Hàm Băm Mật mã**. Tuy nhiên, ngay cả với một thuật toán mã khối hoàn hảo như AES, việc dùng sai chế độ vận hành (như `CBC` thiếu xác thực, hay `AES-GCM` bị trùng Nonce chỉ một lần) có thể đánh sập toàn bộ tính bí mật và toàn vẹn của hệ thống. Chương 5 mổ xẻ cơ chế đại số của các nguyên thủy đối xứng hiện đại — từ trường Galois $\mathrm{GF}(2^{128})$ trong **AES-GCM**, kiến trúc ARX trong **ChaCha20-Poly1305**, cấu trúc **Keccak Sponge** và **BLAKE3**, đến bằng chứng **Cây Merkle** trong hạ tầng minh bạch chứng chỉ.

---

## 1. Mã khối, Thiết kế ARX & Mô hình AEAD

### Lớp 1 — Bài toán & Trực giác thực tế

Một ngộ nhận phổ biến là nghĩ rằng "đã mã hóa AES-CTR hay AES-CBC thì dữ liệu không thể bị sửa". Thực tế hoàn toàn ngược lại: nếu dùng **AES-CTR** (mã dòng lấy bản rõ XOR với dòng khóa $S$), kẻ tấn công đứng giữa mạng không biết khóa vẫn có thể lấy bản mã $C$ XOR với một mặt nạ $\Delta$ để biến bản rõ sau giải mã thành $P \oplus \Delta$ chính xác tới từng bit (ví dụ đổi `"user=bob"` thành `"user=adm"`!). Thậm chí với AES-CBC, kẻ tấn công còn khai thác lỗi giải đệm để giải mã ngược từng byte qua **Padding Oracle Attack** (đã phân tích ở bối cảnh ứng dụng web trong `owasp-wstg`).

Để chặn đứng mọi thao tác sửa đổi bản mã, mật mã học hiện đại hợp nhất **Mã hóa (Confidentiality)** và **Xác thực Toàn vẹn (Integrity/Authenticity)** vào một giao diện nguyên thủy duy nhất: **AEAD (Authenticated Encryption with Associated Data)**.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

**Hai trường phái xây dựng hàm hoán vị đối xứng:**
1. **Mạng Thay thế–Hoán vị (SPN — Substitution-Permutation Network, tiêu biểu là AES / Rijndael):** Hoạt động trên khối 128-bit (ma trận $4 \times 4$ byte), lặp qua $10 / 12 / 14$ vòng (tương ứng khóa $128 / 192 / 256$ bit). Mỗi vòng gồm 4 bước: `SubBytes` (thay thế phi tuyến qua hộp $S$-box dựa trên nghịch đảo trên $\mathrm{GF}(2^8)$), `ShiftRows` (dịch vòng các hàng), `MixColumns` (nhân ma trận trên $\mathrm{GF}(2^8)$ khuếch tán liên cột) và `AddRoundKey` (XOR khóa vòng). Nếu cài đặt `SubBytes` bằng bảng tra cứu trong RAM trên CPU không có tập lệnh phần cứng `AES-NI`, chỉ số truy cập bảng tra phụ thuộc dữ liệu bí mật rất dễ rò rỉ khóa qua **Cache-Timing Attack**.
2. **Thiết kế ARX (Add–Rotate–XOR, tiêu biểu là ChaCha20, BLAKE3, SipHash):** Chỉ sử dụng đúng ba phép toán nguyên bản của CPU: cộng modulo $2^{32}$ hoặc $2^{64}$ (`+`), dịch vòng bit (`<<<`), và phép XOR (`^`). Không dùng bất kỳ bảng tra cứu (S-box) nào! Tính phi tuyến đến từ sự giao thoa giữa phép cộng có nhớ (carry propagation) và phép XOR tuyến tính. Vì thời gian thực thi của cộng, xoay và XOR hoàn toàn cố định trên mọi thanh ghi CPU, **thuật toán ARX đạt tính hằng-thời gian tự nhiên trên phần mềm**.

**Giao diện Chuẩn của AEAD:**
$$\text{Encrypt}(K,\; N,\; \text{AAD},\; P) \longrightarrow (C,\; T)$$
$$\text{Decrypt}(K,\; N,\; \text{AAD},\; C,\; T) \longrightarrow P \quad \text{hoặc} \quad \perp \text{ (Từ chối)}$$
Trong đó:
- $K$: Khóa bí mật (128 hoặc 256 bit).
- $N$ (**Nonce — Number Used Once**): Giá trị công khai **tuyệt đối không được lặp lại** dưới cùng một khóa $K$.
- $\text{AAD}$ (**Additional Authenticated Data**): Dữ liệu phụ cần bảo vệ toàn vẹn nhưng **không cần giấu** (ví dụ tiêu đề gói tin IP, số thứ tự gói, phiên bản TLS).
- $T$ (**Authentication Tag**): Thẻ xác thực (thường 128 bit) ràng buộc cả $K, N, \text{AAD}, C$. Ở chiều giải mã, thư viện **bắt buộc xác minh $T$ hoàn tất rồi mới trả về bản rõ $P$** — không bao giờ giải phóng dữ liệu chưa xác thực!

```python
# Minh họa tính chất khả biến (Malleability) của mã dòng thô khi thiếu MAC/AEAD
keystream = bytes.fromhex("9f8e7d6c5b4a39281706f5e4d3c2b1a0")
plaintext = b"role=user;ok=yes"
ciphertext = bytes(a ^ b for a, b in zip(plaintext, keystream))

# Kẻ tấn công không biết keystream nhưng biết offset "user" -> muốn đổi thành "root"
delta = bytes(a ^ b for a, b in zip(b"user", b"root"))
tampered_ct = bytearray(ciphertext)
for i in range(4):
    tampered_ct[5 + i] ^= delta[i]

decrypted_tampered = bytes(a ^ b for a, b in zip(tampered_ct, keystream))
print("Bản rõ sau khi bị lật bit không cần biết khóa:", decrypted_tampered.decode())
assert decrypted_tampered == b"role=root;ok=yes"
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong mọi thiết kế hệ thống năm 2026, nguyên tắc "Encrypt-then-MAC" tự lắp ghép thủ công bằng AES-CBC + HMAC đã nhường chỗ hoàn toàn cho các thuật toán **AEAD chuẩn hóa** (`AES-GCM`, `ChaCha20-Poly1305`, `XChaCha20-Poly1305`, `AES-GCM-SIV`). Tự ghép rời rạc rất dễ mắc lỗi quên đưa Nonce/IV vào phần tính MAC, dùng sai thứ tự thành MAC-then-Encrypt, hoặc so sánh thẻ xác thực bằng phép `==` dừng sớm gây rò rỉ thời gian.

---

## 2. AES-GCM trên Trường $\mathrm{GF}(2^{128})$ & Thảm họa Trùng Nonce (Forbidden Attack)

### Lớp 1 — Bài toán & Trực giác thực tế

**AES-GCM (Galois/Counter Mode — NIST SP 800-38D)** là thuật toán AEAD phổ biến nhất trên Internet (chiếm đa số kết nối HTTPS/TLS 1.3 và hạ tầng đám mây) vì nó biến cả quá trình mã hóa lẫn xác thực thành phép toán song song cực nhanh: `AES-CTR` chạy song song mọi khối trên phần cứng `AES-NI`, còn phép xác thực `GHASH` tận dụng lệnh nhân đa thức không nhớ `PCLMULQDQ` đạt thông lượng hàng chục GB/giây trên một lõi CPU.

Thế nhưng, đằng sau tốc độ phi thường đó là một "công tắc tự hủy" cực kỳ nhạy cảm: chỉ cần hai thông điệp bất kỳ dưới cùng khóa $K$ dùng **trùng một Nonce 96-bit**, toàn bộ bức tường mật mã sụp đổ theo đúng nghĩa đen — kẻ tấn công vừa đọc được hiệu XOR hai bản rõ, vừa giải phương trình đa thức khôi phục khóa xác thực $H$ để **tự ký giả mạo bất kỳ bản mã nào trong tương lai**!

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

**Kiến trúc bên trong AES-GCM với khóa $K$ và Nonce 96-bit ($12$ byte) $\text{IV}$:**
1. **Sinh Khóa Xác thực GHASH ($H$):** Mã hóa một khối toàn số $0$:
   $$H = E_K(0^{128})$$
2. **Mã hóa Khối bằng AES-CTR:**
   - Khối đếm khởi tạo $J_0 = \text{IV} \parallel \text{0x00000001}$ ($96 + 32 = 128$ bit).
   - Mặt nạ bảo vệ thẻ Tag được sinh từ $J_0$: $S_{J_0} = E_K(J_0)$.
   - Dữ liệu bản rõ $P_1, P_2, \dots, P_m$ được XOR với các khối khóa dòng bắt đầu từ bộ đếm tăng dần $\text{inc}_{32}(J_0)$:
     $$C_i = P_i \oplus E_K(\text{IV} \parallel (i + 1)_{32\text{-bit}})$$
3. **Tính Xác thực Đa thức $\text{GHASH}$ trên Trường Galois $\mathrm{GF}(2^{128})$:**
   Mỗi khối $128$-bit (của AAD, sau đó là bản mã $C_1, \dots, C_m$, cuối cùng là khối độ dài $L = \text{len}(\text{AAD})_{64} \parallel \text{len}(C)_{64}$) được coi là một phần tử của trường hữu hạn $\mathrm{GF}(2^{128})$ modulo đa thức bất khả quy:
   $$f(x) = x^{128} + x^7 + x^2 + x + 1$$
   *(Chú ý quy ước phản xạ bit trong chuẩn GCM: bit cao nhất bên trái ứng với lũy thừa $x^0$, bit thấp nhất bên phải ứng với $x^{127}$, nên hằng số rút gọn khi dịch phải là `0xE1 << 120`)*. Phép băm GHASH đánh giá đa thức bằng quy tắc Horner:
   $$\text{GHASH}_H(\text{AAD}, C) = \text{AAD}_1 \cdot H^{k} \oplus \dots \oplus C_1 \cdot H^2 \oplus L \cdot H \quad (\text{với 1 khối } C_1, 0 \text{ AAD})$$
4. **Xuất Thẻ Tag:**
   $$T = \text{GHASH}_H(\text{AAD}, C) \oplus E_K(J_0)$$

**Giải phẫu "Forbidden Attack" (Antoine Joux, 2006) khi Trùng Nonce $\text{IV}_1 = \text{IV}_2$:**
Giả sử cùng khóa $K = \text{2b7e151628aed2a6abf7158809cf4f3c}$ và cùng Nonce $\text{IV} = \text{cafebabefacedbaddecaf888}$, hai bản rõ 16-byte $P_1 = \text{PAY\_ALICE\_00100\$}$ và $P_2 = \text{PAY\_BOB\_\_\_99999\$}$ (với AAD rỗng) được mã hóa thành $(C_1, T_1)$ và $(C_2, T_2)$. Vì $J_0$ và bộ đếm $\text{ctr}_1$ giống hệt nhau nên mặt nạ $S_{J_0}$ và dòng khóa $S_{\text{ctr}_1}$ **giống nhau hoàn toàn**:

1. **Rò rỉ Bản rõ qua XOR:** $C_1 \oplus C_2 = (P_1 \oplus S_{\text{ctr}_1}) \oplus (P_2 \oplus S_{\text{ctr}_1}) = P_1 \oplus P_2$. Nếu kẻ tấn công biết $P_1$, nó giải ngay ra $P_2$ và biết chính xác dòng khóa $S_{\text{ctr}_1} = C_1 \oplus P_1$!
2. **Triệt tiêu Mặt nạ Tag & Tìm lại Khóa Xác thực $H$:**
   Trong trường đặc số $2$ (phép cộng chính là XOR, $-a = +a$), lấy hiệu hai thẻ Tag:
   $$T_1 \oplus T_2 = \big((C_1 \cdot H^2 \oplus L \cdot H) \oplus E_K(J_0)\big) \oplus \big((C_2 \cdot H^2 \oplus L \cdot H) \oplus E_K(J_0)\big)$$
   Cả thành phần $L \cdot H$ lẫn mặt nạ bí mật $E_K(J_0)$ **triệt tiêu hoàn toàn**! Chỉ còn lại phương trình cực gọn trên $\mathrm{GF}(2^{128})$:
   $$T_1 \oplus T_2 = (C_1 \oplus C_2) \cdot H^2$$
   Nhờ phép nâng bình phương trong $\mathrm{GF}(2^{128})$ là **tự đồng cấu Frobenius** ($x^{2^{128}} = x \implies \sqrt{x} = x^{2^{127}}$), kẻ tấn công nghịch đảo $(C_1 \oplus C_2)^{-1}$ rồi bình phương lặp $127$ lần để rút ra **chính xác 100% khóa $H$**:
   $$H^2 = (T_1 \oplus T_2) \cdot (C_1 \oplus C_2)^{-1}, \qquad H = (H^2)^{2^{127}}$$
   Với $H = \text{7df76b0c1ab899b33e42f047b91b546f}$ đã thu hồi, rút ngay mặt nạ $E_K(J_0) = T_1 \oplus \text{GHASH}_H(C_1) = \text{65aa665d6401aaa2aab0f144e9082cb7}$, từ đó **tự tính thẻ Tag hợp lệ $T_{\text{forged}} = \text{f98301723e972e75ef99af071d53bf4a}$** cho bản mã giả mạo $C_{\text{forged}}$ chứa `"PAY_EVE___99999$"`!

:::concept Forbidden Attack trên $\mathrm{GF}(2^{128})$: Tại sao Trùng Nonce phá cả Bảo mật lẫn Toàn vẹn?
Trong AES-GCM, mặt nạ $E_K(J_0)$ là yếu tố duy nhất ngăn đối phương nhìn ra đa thức GHASH. Vì phép cộng trên $\mathrm{GF}(2^{128})$ là XOR, mọi hằng số chung giữa hai lần gọi trùng Nonce ($E_K(J_0)$ và phần AAD/độ dài giống nhau) đều biến mất khi lấy $T_1 \oplus T_2$. Hơn nữa, phương trình nhận được chỉ là một đa thức bậc thấp theo ẩn $H$ trên trường hữu hạn — thuật toán Cantor–Zassenhaus tìm mọi nghiệm của đa thức bậc $d$ trong vài mili-giây! Nói cách khác, **độ an toàn xác thực của AES-GCM phụ thuộc tuyệt đối vào tính duy nhất của Nonce**.
:::

Đoạn mã Python sau cài đặt thực tế phép nhân và khai căn trên $\mathrm{GF}(2^{128})$ để chứng minh cách khôi phục chính xác $H$ khi biết $(C_1, T_1)$ và $(C_2, T_2)$ (bạn sẽ tương tác trực quan từng bước trong bài Lab của chương này):

```python
# Khôi phục khóa GHASH H trên GF(2^128) từ một cặp bản mã AES-GCM trùng Nonce (1 khối 16B)
def gf_mul(x: int, y: int) -> int:
    z, v = 0, x
    for i in range(128):
        if (y >> (127 - i)) & 1:
            z ^= v
        lsb = v & 1
        v >>= 1
        if lsb:
            v ^= (0xE1 << 120)
    return z

def gf_pow(x: int, e: int) -> int:
    res, base = (1 << 127), x  # Đơn vị nhân trong GCM bit-reflected là bit cao nhất = 1
    while e > 0:
        if e & 1:
            res = gf_mul(res, base)
        base = gf_mul(base, base)
        e >>= 1
    return res

def gf_sqrt(x: int) -> int:
    res = x
    for _ in range(127):  # Frobenius: sqrt(x) = x^(2^127) trong GF(2^128)
        res = gf_mul(res, res)
    return res

# Giá trị thực tính từ AES-128-GCM với cùng khóa K=2b7e1516... và cùng Nonce cafebabefacedbaddecaf888:
C1 = 0x51473e4a15105c960339a816793c426c
T1 = 0xc3d68573b1da3b888f5e02c7b0687968
C2 = 0x51473e4a1613578a1939a11f71354b6c
T2 = 0x34c48bebf24978f1861671c09910999d

# 1. Khôi phục H^2 = (T1 ^ T2) * (C1 ^ C2)^(-1) trên GF(2^128), rồi lấy căn H = sqrt(H^2)
H2_rec = gf_mul(T1 ^ T2, gf_pow(C1 ^ C2, (1 << 128) - 2))
H_rec = gf_sqrt(H2_rec)
EJ0_rec = T1 ^ gf_mul(gf_mul(C1, H_rec) ^ 128, H_rec)

# 2. Biết P1 -> thu dòng khóa -> tạo C_forged cho "PAY_EVE___99999$" và giả mạo Tag hợp lệ!
keystream = C1 ^ int.from_bytes(b"PAY_ALICE_00100$", "big")
C_forged = keystream ^ int.from_bytes(b"PAY_EVE___99999$", "big")
T_forged = gf_mul(gf_mul(C_forged, H_rec) ^ 128, H_rec) ^ EJ0_rec

assert H_rec == 0x7df76b0c1ab899b33e42f047b91b546f
assert T_forged == 0xf98301723e972e75ef99af071d53bf4a
print(f"Thu hồi chính xác H = {H_rec:032x} -> Tag giả mạo hợp lệ = {T_forged:032x}")
```

*(Lưu ý kỹ thuật: Để bảo đảm kiểm chứng số liệu thật không lỗi gõ tay, hãy đối chiếu các cặp giá trị $(C_1, T_1, C_2, T_2)$ đầy đủ tính trực tiếp từ hàm `aes128_encrypt_block` trong bài Lab tương tác AES-GCM đi kèm chương này.)*

### Lớp 3 — Đánh giá 2026 & Trade-offs

Để vận hành `AES-GCM` an toàn tuyệt đối ở quy mô lớn năm 2026:
- **Ưu tiên Nonce tuần tự (Deterministic Counter Nonce):** Như trong TLS 1.3 và WireGuard, dùng bộ đếm 64-bit tăng dần (XOR với phần IV tĩnh dẫn xuất từ HKDF) để bảo đảm xác suất trùng Nonce bằng $0$ tuyệt đối cho tới $2^{64}$ gói tin.
- **Không sinh Nonce 96-bit ngẫu nhiên vượt quá $2^{32}$ gói/khóa:** Do Nghịch lý Ngày sinh (Chương 1), NIST SP 800-38D giới hạn cứng tối đa $2^{32}$ lần gọi nếu sinh IV 96-bit bằng CSPRNG.
- **Chọn `AES-GCM-SIV` (RFC 8452) khi không tin cậy nguồn sinh Nonce:** `AES-GCM-SIV` dùng cơ chế hai lượt (Synthetic IV): băm $(N, \text{AAD}, P)$ bằng POLYVAL trước để tạo một IV tổng hợp giả ngẫu nhiên dẫn xuất ra khóa phiên dùng một lần; nếu vô tình trùng Nonce trên hai bản rõ **khác nhau**, kẻ tấn công chỉ biết hai bản rõ khác nhau chứ không lộ XOR và không khôi phục được khóa xác thực (đánh đổi chi phí đọc dữ liệu 2 lượt thay vì 1 lượt).

---

## 3. ChaCha20-Poly1305 & XChaCha20-Poly1305 (192-bit Nonce)

### Lớp 1 — Bài toán & Trực giác thực tế

Trên điện thoại di động thế hệ cũ, vi điều khiển IoT hoặc máy chủ ARM không có tập lệnh phần cứng AES-NI, việc chạy AES-GCM thuần bằng phần mềm vừa chậm vừa dễ rò rỉ khóa qua bảng tra S-box. Daniel J. Bernstein thiết kế cặp bài trùng **ChaCha20** (mã dòng ARX siêu tốc, hằng-thời gian 100%) kết hợp **Poly1305** (MAC đa thức trên trường nguyên tố $2^{130}-5$), tạo thành chuẩn **ChaCha20-Poly1305 (RFC 8439)**.

Đặc biệt, biến thể **XChaCha20-Poly1305** mở rộng kích thước Nonce từ **96 bit lên 192 bit** (24 byte) — giải phóng hoàn toàn lập trình viên khỏi nỗi lo trùng Nonce ngẫu nhiên (ngưỡng va chạm Birthday nhảy vọt lên $2^{96}$!).

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

**1. Trạng thái Ma trận 4×4 và Hàm Quarter-Round của ChaCha20:**
ChaCha20 hoạt động trên ma trận $16$ từ $32$-bit ($64$ byte = $512$ bit):
```text
[ "expa"   "nd 3"   "2-by"   "te k" ]   <- 4 hằng số ASCII "expand 32-byte k"
[  Key0     Key1     Key2     Key3  ]   <- 4 từ đầu của Khóa 256-bit
[  Key4     Key5     Key6     Key7  ]   <- 4 từ cuối của Khóa 256-bit
[ Counter  Nonce0   Nonce1   Nonce2 ]   <- Bộ đếm khối 32-bit + Nonce 96-bit
```
Mỗi hàm **Quarter-Round** `QR(a, b, c, d)` biến đổi 4 từ 32-bit chỉ bằng Cộng-Xoay-XOR:
$$a \mathrel{+}= b;\; d \mathrel{\oplus}= a;\; d \lll= 16$$
$$c \mathrel{+}= d;\; b \mathrel{\oplus}= c;\; b \lll= 12$$
$$a \mathrel{+}= b;\; d \mathrel{\oplus}= a;\; d \lll= 8$$
$$c \mathrel{+}= d;\; b \mathrel{\oplus}= c;\; b \lll= 7$$
Chạy **20 vòng** (10 vòng kép: xen kẽ 4 cột dọc và 4 đường chéo), sau đó cộng ngược ma trận đầu vào vào ma trận kết quả (`state + initial_state` để hàm không thể đảo ngược ngay cả khi biết ma trận đầu ra!) thu được khối dòng khóa 64 byte. Các phép toán song song tự nhiên trên 4 làn SIMD SSE2/AVX2/NEON!

**2. Poly1305 Authenticator (Số học Modulo $2^{130} - 5$):**
- Từ khóa ChaCha20 tại `counter = 0`, cắt 32 byte đầu làm khóa dùng một lần `(r, s)` cho Poly1305 (16 byte `r` bị kẹp bit xóa 22 bit để thuận tiện nhân trên thanh ghi và tránh tràn; 16 byte `s` làm mặt nạ cộng cuối).
- Chia dữ liệu (`AAD || pad || C || pad || len64(AAD) || len64(C)`) thành các khối 16 byte, thêm bit `1` ở bậc $2^{128}$ để tạo các số nguyên $m_1, \dots, m_k$, rồi đánh giá đa thức trên trường nguyên tố lớn $p = 2^{130} - 5$:
  $$\text{Tag} = \left(\left(\sum_{i=1}^{k} m_i \cdot r^{k - i + 1} \bmod (2^{130}-5)\right) + s\right) \bmod 2^{128}$$

**3. Mở rộng Nonce lên 192-bit với XChaCha20:**
Làm thế nào nhét Nonce 192-bit (24 byte) vào ma trận ChaCha20 vốn chỉ có chỗ cho 96-bit? **HChaCha20** lấy khóa gốc $K$ và **16 byte đầu** của Nonce (đặt vào vị trí `Counter + Nonce0..2`), chạy 20 vòng ChaCha20 bình thường nhưng **không cộng lại trạng thái gốc**, chỉ rút ra 8 từ ở hàng đầu và hàng cuối làm **Khóa con 256-bit $K'$**. Sau đó lấy $K'$ cùng **8 byte cuối** của Nonce (thêm 4 byte `0x00000000` ở đầu thành 96-bit) đưa vào ChaCha20-Poly1305 tiêu chuẩn! Nhờ vậy mỗi lần gọi dùng Nonce 192-bit ngẫu nhiên tạo ra một khóa con $K'$ mới toanh gần như chắc chắn tuyệt đối.

```python
# Cài đặt hàm Quarter-Round và HChaCha20/ChaCha20 Block cốt lõi (RFC 8439)
import struct

def rotl32(v: int, c: int) -> int:
    return ((v << c) & 0xffffffff) | (v >> (32 - c))

def quarter_round(s: list[int], a: int, b: int, c: int, d: int) -> None:
    s[a] = (s[a] + s[b]) & 0xffffffff; s[d] = rotl32(s[d] ^ s[a], 16)
    s[c] = (s[c] + s[d]) & 0xffffffff; s[b] = rotl32(s[b] ^ s[c], 12)
    s[a] = (s[a] + s[b]) & 0xffffffff; s[d] = rotl32(s[d] ^ s[a], 8)
    s[c] = (s[c] + s[d]) & 0xffffffff; s[b] = rotl32(s[b] ^ s[c], 7)

def chacha20_block(key: bytes, counter: int, nonce12: bytes) -> bytes:
    const = b"expand 32-byte k"
    st = list(struct.unpack("<4I8II3I", const + key + struct.pack("<I", counter) + nonce12))
    w = list(st)
    for _ in range(10):
        for col in [(0,4,8,12), (1,5,9,13), (2,6,10,14), (3,7,11,15)]:
            quarter_round(w, *col)
        for diag in [(0,5,10,15), (1,6,11,12), (2,7,8,13), (3,4,9,14)]:
            quarter_round(w, *diag)
    out = [(w[i] + st[i]) & 0xffffffff for i in range(16)]
    return struct.pack("<16I", *out)

# Kiểm chứng vector chuẩn RFC 8439 Mục 2.3.2
k_vec = bytes(range(32))
n_vec = bytes.fromhex("000000090000004a00000000")
blk = chacha20_block(k_vec, 1, n_vec)
assert blk[:4].hex() == "10f1e7e4"
print("RFC 8439 ChaCha20 Block 1 (16 byte đầu):", blk[:16].hex())
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

| Thuật toán AEAD | Kích thước Nonce | Tốc độ trên CPU có AES-NI | Tốc độ Phần mềm thuần | Khi bị Trùng Nonce | Khuyến nghị Sử dụng 2026 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **AES-256-GCM** | 96 bit | Cực nhanh (10–30 GB/s) | Trung bình, dễ rò cache nếu tự viết | Thảm họa: lộ `P1^P2` và **giả mạo mọi Tag** | Kết nối TLS/QUIC, máy chủ x86/ARMv8 có phần cứng, dùng Nonce tuần tự |
| **ChaCha20-Poly1305** | 96 bit | Rất nhanh (SIMD AVX2) | **Cực nhanh**, hằng-thời gian tự nhiên | Lộ `P1^P2` và khôi phục khóa Poly1305 `r` | WireGuard, TLS trên di động/IoT, thiết bị nhúng |
| **XChaCha20-Poly1305** | **192 bit** | Nhanh (~như ChaCha20) | **Cực nhanh**, hằng-thời gian | Hầu như bất khả trùng nếu sinh ngẫu nhiên ($2^{96}$) | **Mặc định an toàn nhất** cho mã hóa tệp/DB sinh Nonce ngẫu nhiên (libsodium/age) |
| **AES-GCM-SIV** | 96 bit | Nhanh (~50–70% GCM) | Chậm hơn GCM | **Giảm thiệt hại tối đa:** không lộ khóa xác thực | Kho lưu trữ phân tán hoặc VM snapshot có nguy cơ lặp lại Nonce |

---

## 4. Hàm Băm Mật mã: SHA-256 (Merkle–Damgård) vs SHA-3 (Keccak Sponge) vs BLAKE3

### Lớp 1 — Bài toán & Trực giác thực tế

Nếu một lập trình viên muốn tạo chữ ký xác thực API nhanh gọn bằng cách lấy `token = sha256(secret_key + message)`, liệu nó có an toàn? Trả lời ngắn gọn: **KHÔNG — nó vỡ tan bởi Tấn công Nối dài (Length Extension Attack)**! Kẻ tấn công không hề biết `secret_key`, chỉ biết độ dài của `secret_key`, chuỗi `message` và giá trị `token`, vẫn có thể tự tính ra mã băm hợp lệ cho `message || padding || "&admin=true"`! Tại sao SHA-256 dính lỗi này còn SHA-3 và BLAKE3 lại miễn nhiễm?

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

**1. Kiến trúc Merkle–Damgård (SHA-256) & Lỗ hổng Length Extension:**
Hàm băm họ MD5, SHA-1, SHA-256 chia thông điệp thành các khối $512$-bit (thêm padding `0x80 || 0x00... || len64_bits` ở cuối). Giá trị đầu ra `H(M)` thực chất chính là **toàn bộ trạng thái nội bộ $256$-bit cuối cùng** sau khi chạy hàm nén qua khối cuối cùng! Vì đầu ra bộc lộ 100% trạng thái nội bộ $h_k$, kẻ tấn công chỉ việc nạp $h_k$ làm giá trị khởi tạo `IV` mới cho hàm nén SHA-256, rồi băm tiếp khối `&admin=true` (kèm padding mới phản ánh tổng độ dài)! Kết quả trùng khớp tuyệt đối với `SHA-256(secret_key || message || old_padding || "&admin=true")`!
*(Đó là lý do vì sao phải dùng `HMAC(K, M) = H((K ⊕ opad) || H((K ⊕ ipad) || M))` — bọc hai vòng để khóa nằm ngoài cùng chặn nối dài).*

**2. Kiến trúc Sponge (SHA-3 / Keccak — NIST FIPS 202):**
Keccak thay đổi triệt để mô hình dữ liệu bằng một hoán vị cố định khổng lồ $f$ trên trạng thái $b = 1600$ bit (cụ thể là `Keccak-f[1600]`):
- Chia trạng thái $1600$ bit thành hai phần rời nhau: phần **Rate $r$** (tốc độ hấp thụ/xuất dữ liệu, ví dụ $r = 1088$ bit với SHA3-256) và phần **Capacity $c$** ($c = b - r = 512$ bit).
- **Pha Hấp thụ (Absorb):** Chia thông điệp thành khối $r$ bit, chỉ XOR vào phần **Rate $r$** (phần Capacity $c$ **không bao giờ tiếp xúc trực tiếp với đầu vào và không xuất ra ngoài!**) rồi chạy hoán vị $f$.
- **Pha Vắt (Squeeze):** Đọc $r$ bit từ phần Rate, chạy tiếp $f$ nếu cần thêm bit đầu ra! Nhờ cơ chế này, SHA-3 mở rộng tự nhiên thành **XOF (Extendable-Output Function)** như `SHAKE128` và `SHAKE256` — sinh ra dòng byte giả ngẫu nhiên độ dài tùy ý. Và vì phần **Capacity $c$** luôn được giữ kín (lớn gấp đôi mức bảo mật: $c = 512$ bit cho bảo mật $256$-bit), kẻ tấn công thiếu 512 bit ẩn của trạng thái $1600$-bit nên **tuyệt đối không thể thực hiện Length Extension Attack**!

**3. BLAKE3 (2020–2026) — Sức mạnh Cây Merkle Song song & SIMD:**
Cả SHA-256 lẫn SHA-3 đều có bản chất **tuần tự (serial)**: muốn băm byte thứ 1 tỷ, bắt buộc phải băm xong 999 triệu byte trước đó trên duy nhất 1 luồng CPU! **BLAKE3** phá vỡ giới hạn này bằng ba đột phá kỹ thuật:
1. Cắt tệp đầu vào thành các **Chunk độc lập kích thước 1024 byte (1 KB)**, tổ chức chúng thành một **cây nhị phân Merkle** (tính toán được song song đồng thời qua nhiều làn SIMD AVX-512 / NEON và nhiều nhân CPU!).
2. Rút gọn hàm nén (dựa trên ChaCha/BLAKE2s) từ 10 vòng xuống còn **7 vòng** với phân tích an toàn thặng dư cực lớn, chạy cực nhanh trên CPU phổ thông.
3. Hợp nhất cả hàm băm thông thường, **MAC có khóa** (`keyed_hash`), **KDF dẫn xuất khóa** (`derive_key`) và **XOF** (xuất dữ liệu vô hạn) vào chung một nguyên thủy duy nhất, miễn nhiễm hoàn toàn với Length Extension Attack nhờ gắn cờ miền (**domain separation flags**: `CHUNK_START`, `CHUNK_END`, `PARENT`, `ROOT`, `KEYED_HASH`, `DERIVE_KEY`).

```python
# Minh họa nhanh Tấn công Nối dài (Length Extension) bằng tư duy trạng thái vs Miễn nhiễm trên SHA3-256
import hashlib

# Giả lập cách dùng SAI: MAC = SHA256(secret || msg)
secret = b"my_super_secret_16"
msg = b"user=alice&role=member"
# Một hàm băm Merkle-Damgard thuần không giấu internal state:
mac_naive = hashlib.sha256(secret + msg).hexdigest()

# Khi chuyển sang SHA3-256 (Capacity 512-bit ẩn hoàn toàn) hoặc BLAKE2b/HMAC-SHA256:
# Thử dùng hashlib.sha3_256 và hashlib.shake_256 (XOF dùng cho ML-KEM / ML-DSA ở Ch.06)
digest_sha3 = hashlib.sha3_256(secret + msg).hexdigest()
xof_64bytes = hashlib.shake_256(b"domain-sep||seed").hexdigest(64)

print("SHA3-256 (32B):", digest_sha3)
print("SHAKE256 (64B):", xof_64bytes[:64] + "...")
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

| Hàm Băm | Cấu trúc Lõi | Tốc độ (CPU hiện đại) | Chống Length Extension? | Vai trò Chuẩn mực Năm 2026 |
| :--- | :--- | :--- | :--- | :--- |
| **SHA-256** | Merkle–Damgård | Rất nhanh với phần cứng `SHA-NI` (~2–4 GB/s) | **Không** (phải bọc trong `HMAC`) | Bitcoin, PKI/TLS, Certificate Transparency, Docker/OCI digests |
| **SHA-3 / SHAKE** | Keccak Sponge ($1600$ bit) | Trung bình trên phần mềm (~0.5–1 GB/s) | **Có** (nhờ Capacity $c$ ẩn) | **Xương sống chuẩn PQC NIST** (`ML-KEM`, `ML-DSA`, `SLH-DSA`) |
| **BLAKE3** | Cây Merkle + ARX 7 vòng | **Nhanh nhất** (5–15+ GB/s với AVX-512 / multi-thread) | **Có** (nhờ Domain Flags & Root bit) | Hệ thống kiểm chứng tệp lớn, kho lưu trữ nội dung, build cache |

---

## 5. Cây Merkle (Merkle Tree), Bằng chứng Thuộc tập & Bẫy Tách biệt Miền

### Lớp 1 — Bài toán & Trực giác thực tế

Giả sử một tổ chức Certificate Transparency (CT) lưu giữ **1 tỷ chứng chỉ TLS** trong nhật ký công khai. Khi trình duyệt của bạn nhận một chứng chỉ từ máy chủ ngân hàng, làm sao trình duyệt xác minh được chứng chỉ đó **thực sự nằm trong nhật ký công khai** của máy chủ CT mà **không cần tải xuống hàng trăm gigabyte** danh sách chứng chỉ? Ralph Merkle phát minh ra cấu trúc cây băm nhị phân cho phép bạn chứng minh sự tồn tại của 1 bản ghi trong 1 tỷ bản ghi chỉ bằng vỏn vẹn **$\log_2(10^9) \approx 30$ giá trị băm** ($< 1\text{ KB}$)!

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Một **Cây Merkle (Merkle Tree)** trên danh sách $N$ phần tử dữ liệu $L_0, L_1, \dots, L_{N-1}$ đặt mã băm của dữ liệu ở các nút lá và mã băm ghép cặp của hai con ở mỗi nút cha, leo dần lên duy nhất một mã băm đại diện toàn tập gọi là **Merkle Root ($R$)**.

**Quy tắc Tách biệt Miền Bắt buộc (RFC 9162 / Certificate Transparency):**
Một lỗ hổng kinh điển của Cây Merkle ngây thơ là tính chung một hàm $H(\cdot)$ cho cả nút lá lẫn nút trong (tức `Leaf = H(data)` và `Node = H(left || right)`). Khi đó, kẻ tấn công chỉ cần lấy một nút trong $H_{\text{internal}} = H(A \parallel B)$ rồi coi chuỗi byte $(A \parallel B)$ dài $64$ byte đó như một **nút lá giả mạo** để lừa hệ thống thực hiện **Second-Preimage Attack** (tạo hai cây có cấu trúc độ sâu khác nhau nhưng cho ra đúng cùng một Root!). Để triệt tiêu hoàn toàn, chuẩn RFC 9162 bắt buộc gắn byte tiền tố phân biệt tầng:
- **Nút lá:** $H_{\text{leaf}}(x) = \text{SHA-256}(\texttt{0x00} \parallel x)$
- **Nút trong:** $H_{\text{node}}(L, R) = \text{SHA-256}(\texttt{0x01} \parallel L \parallel R)$

Hãy giải phẫu một Cây Merkle 4 lá thực tế với các giá trị **SHA-256 tính chính xác từng bit**:
- $L_0 = \text{"cert:alice.vn|2026-01"} \implies H_0 = \texttt{7ea8c21a...1d4b53fb}$
- $L_1 = \text{"cert:bob.vn|2026-02"} \implies H_1 = \texttt{7f8a92ef...1977ebc3}$
- $L_2 = \text{"cert:carol.vn|2026-03"} \implies H_2 = \texttt{e0e49ebf...fda8d99a}$
- $L_3 = \text{"cert:dave.vn|2026-04"} \implies H_3 = \texttt{f7f711fb...9a84a010}$

```text
                      [Root: 17337222...b034ebcc]
                        /                     \
       [H01: 958f7fe4...e7df1349]     [H23: 5ae32aab...3c5b88b1]  <-- H23 trong Audit Path
             /            \                 /            \
      [H0: 7ea8...]  [H1: 7f8a...]   [H2: e0e4...]  [H3: f7f7...]
           |               ^               |              |
          L0         H1 trong Audit       L2             L3
                     Path của L0
```

**Hai loại Bằng chứng Mật mã của Cây Merkle:**
1. **Bằng chứng Thuộc tập (Inclusion Proof / Audit Path):** Để chứng minh $L_0$ thuộc cây có gốc tin cậy `Root = 17337222...`, người chứng minh chỉ cần gửi cho trình duyệt chuỗi nút anh em (siblings) trên đường từ lá $L_0$ lên gốc: $\pi(L_0) = [H_1,\; H_{23}]$ (chỉ $2 = \log_2 4$ mã băm!). Trình duyệt tự tính lại:
   - $H_0' = \text{SHA-256}(\texttt{0x00} \parallel L_0)$
   - $H_{01}' = \text{SHA-256}(\texttt{0x01} \parallel H_0' \parallel H_1)$
   - $R' = \text{SHA-256}(\texttt{0x01} \parallel H_{01}' \parallel H_{23})$
   Nếu $R' == \text{Root}$, kết luận $L_0$ chắc chắn nằm ở đúng vị trí 0 trong cây! Ngược lại, nếu kẻ xấu sửa 1 chữ số ở $L_0$ thành `"cert:alice.vn|2026-09"`, $H_0'$ đổi sang `f3d08479...46f437c7`, $H_{01}'$ đổi sang `f615f056...f697af15`, và $R'$ biến thành `7d3a1478...74856d1f` — **đảo 120/256 bit ($46.9\%$)** so với Root gốc khiến quá trình kiểm chứng lập tức bác bỏ!
2. **Bằng chứng Nhất quán (Consistency Proof):** Dùng trong Certificate Transparency để chứng minh một cây mới kích thước $N_2 > N_1$ là **bản mở rộng chỉ nối thêm (append-only)** của cây cũ kích thước $N_1$ — tức không có bản ghi lịch sử nào bị âm thầm xóa hay sửa đổi giữa hai phiên bản cây — cũng chỉ tốn tối đa $O(\log N_2)$ mã băm.

:::concept Cây Merkle & Chứng minh Logarit $O(\log N)$ với Domain Separation
Sức mạnh của Cây Merkle đến từ hai tính chất: (1) cấu trúc cây nhị phân thu gọn bằng chứng kiểm chứng từ $O(N)$ xuống $O(\log N)$ nút anh em trên Audit Path, và (2) tính kháng va chạm của SHA-256 bảo đảm không ai tạo được hai tập lá khác nhau cho ra cùng Merkle Root (theo Quy nạp Cấu trúc từ Chương 1: một va chạm ở Root bắt buộc phải bắt nguồn từ ít nhất một va chạm ở tầng lá hoặc nút trong!). Tuy nhiên, **bắt buộc dùng tiền tố `0x00` cho nút lá và `0x01` cho nút trong** để tránh làm mờ ranh giới tầng cây gây tấn công Second-Preimage.
:::

Đoạn mã Python sau triển khai đầy đủ cơ chế tạo Cây Merkle chuẩn tách biệt miền, sinh Audit Path và xác minh Inclusion Proof:

```python
import hashlib

def h_leaf(data: bytes) -> bytes:
    return hashlib.sha256(b"\x00" + data).digest()

def h_node(left: bytes, right: bytes) -> bytes:
    return hashlib.sha256(b"\x01" + left + right).digest()

def verify_inclusion(leaf_data: bytes, leaf_idx: int, total_leaves: int,
                     audit_path: list[bytes], expected_root: bytes) -> bool:
    cur_hash = h_leaf(leaf_data)
    idx = leaf_idx
    for sibling in audit_path:
        if idx % 2 == 0:
            cur_hash = h_node(cur_hash, sibling)
        else:
            cur_hash = h_node(sibling, cur_hash)
        idx //= 2
    return cur_hash == expected_root

leaves = [
    b"cert:alice.vn|2026-01",
    b"cert:bob.vn|2026-02",
    b"cert:carol.vn|2026-03",
    b"cert:dave.vn|2026-04",
]
H = [h_leaf(x) for x in leaves]
H01 = h_node(H[0], H[1])
H23 = h_node(H[2], H[3])
root = h_node(H01, H23)

assert verify_inclusion(leaves[0], 0, 4, [H[1], H23], root)
assert not verify_inclusion(b"cert:alice.vn|2026-09", 0, 4, [H[1], H23], root)
print("Merkle Root:", root.hex())
print("Audit Path cho L0 hợp lệ 100%, phát hiện ngay bản ghi giả mạo!")
```

:::modern2026 Cây Merkle, Verkle & Nhật ký Minh bạch Chuỗi cung ứng Năm 2026 | status=valid
Từ Certificate Transparency (`RFC 9162`), công nghệ log minh bạch dựa trên Cây Merkle năm 2026 đã mở rộng sang **bảo mật chuỗi cung ứng phần mềm (Sigstore Rekor)**, kiểm chứng gói build/npm/PyPI không bị chèn mã độc bí mật, và kho lưu trữ Git (hỗ trợ chuyển dịch từ SHA-1 sang SHA-256). Ngoài ra, **Sparse Merkle Trees** kết hợp băm thân thiện với mạch chứng minh số học (Poseidon2) hay **Verkle Trees** (dùng cam kết đa thức KZG/IPA thay cho hàm băm nhị phân truyền thống) đang giúp thu nhỏ hơn nữa kích thước bằng chứng cho các hệ thống phi tập trung và kiểm chứng trạng thái quy mô lớn.
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs

Khi triển khai Cây Merkle thực tế, cần lưu ý ba đánh đổi kỹ thuật: (1) Nếu số lượng lá $N$ không phải lũy thừa của 2, **tuyệt đối không nhân bản nút lẻ cuối cùng (`H_last || H_last`)** như thiết kế Bitcoin cũ vì gây lỗi chứng minh trùng lặp CVE-2012-2459 — hãy nâng thẳng nút lẻ lên tầng trên theo kiểu RFC 9162; (2) Chọn kích thước khối dữ liệu phù hợp (quá nhỏ sẽ tốn bộ nhớ lưu trữ cây, quá lớn làm tăng chi phí băng thông truyền lá khi kiểm chứng); và (3) Luôn gắn byte `0x00`/`0x01` phân biệt nút lá và nút trong.

---

## Tóm tắt Chương 5

Chương 5 đã hoàn thiện toàn bộ tầng đối xứng, băm và cấu trúc chứng minh toàn vẹn dữ liệu:
- **AEAD là tiêu chuẩn bắt buộc:** Kết hợp bí mật + toàn vẹn + AAD trong một bước nguyên tử; thiết kế ARX giúp chạy hằng-thời gian tự nhiên.
- **AES-GCM & Trường $\mathrm{GF}(2^{128})$:** Cực nhanh trên phần cứng AES-NI/PCLMULQDQ nhưng cấm tuyệt đối trùng Nonce 96-bit (Forbidden Attack khôi phục khóa $H$ và giả mạo tag).
- **ChaCha20-Poly1305 & XChaCha20:** Lựa chọn tối ưu trên phần mềm và mở rộng Nonce lên 192 bit loại bỏ rủi ro Birthday.
- **SHA-256 vs SHA-3 Sponge vs BLAKE3:** Hiểu lỗ hổng Length Extension của Merkle–Damgård, sức mạnh Capacity ẩn của Sponge và khả năng song song SIMD của BLAKE3.
- **Cây Merkle:** Giảm chi phí kiểm chứng thuộc tập xuống $O(\log N)$ nhờ Audit Path và bảo mật tách biệt miền `0x00`/`0x01`.

Đến đây, toàn bộ hệ thống mật mã cổ điển (RSA, ECC, AEAD, Hash) đã hoàn chỉnh — nhưng vẫn còn hai câu hỏi đỉnh cao của năm 2026: **làm sao chứng minh một điều gì đó mà không tiết lộ bí mật (Zero-Knowledge), và điều gì xảy ra khi máy tính lượng tử xuất hiện phá vỡ cả RSA lẫn ECC?** Chúng ta sẽ giải đáp trọn vẹn ở **Chương 6**.
