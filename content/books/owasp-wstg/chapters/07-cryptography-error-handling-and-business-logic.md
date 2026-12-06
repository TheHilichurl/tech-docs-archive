# Chương 7: Mật mã Ứng dụng, Xử lý Lỗi & Kiểm thử Logic Nghiệp vụ (Business Logic)

## 7.1. Mật mã Truyền tải Hiện đại: TLS 1.3 & Bộ Mật mã An toàn (`WSTG-CRYP-01`, `03`)

Trong hệ thống phân loại của OWASP WSTG, phân nhóm **`WSTG-CRYP`** đánh giá độ vững chắc của toàn bộ chuỗi bảo vệ mật mã ở cả ba trạng thái dữ liệu: *đang truyền tải (in transit)*, *đang lưu trữ (at rest)* và *đang xử lý trong bộ nhớ ứng dụng*.

### Cuộc Cách mạng Thiết kế của TLS 1.3 (RFC 8446)

Trước khi **TLS 1.3** ra đời, một phần lớn lỗ hổng mật mã tầng truyền tải (`WSTG-CRYP-01`) bắt nguồn từ sự cồng kềnh và các tùy chọn kế thừa thiếu an toàn của SSLv3/TLS 1.0–1.2 (như trao đổi khóa RSA tĩnh không có *Perfect Forward Secrecy*, chế độ mã khối CBC dễ dính Padding Oracle như Lucky13/POODLE, hàm băm SHA-1/MD5, RC4 hay nén dữ liệu tầng TLS gây CRIME/BREACH).

**TLS 1.3 (RFC 8446)** cắt bỏ dứt khoát toàn bộ các nguyên thủy mật mã lỗi thời và chuẩn hóa kiến trúc truyền tải thành năm bất biến bảo mật:

1. **Bắt buộc Bảo mật Chuyển tiếp Hoàn hảo (*Perfect Forward Secrecy — PFS*):** Loại bỏ hoàn toàn trao đổi khóa RSA tĩnh; mọi phiên bắt tay đều sử dụng trao đổi khóa tạm thời **ECDHE** (ưu tiên đường cong **X25519**, `secp256r1` hoặc nhóm lai hậu lượng tử `X25519MLKEM768`). Ngay cả khi khóa riêng tư chứng chỉ máy chủ bị lộ trong tương lai, toàn bộ lưu lượng quá khứ đã ghi lại vẫn không thể bị giải mã.
2. **Chỉ Chấp nhận Bộ Mật mã AEAD (*Authenticated Encryption with Associated Data*):** TLS 1.3 rút gọn danh sách xuống đúng các bộ mật mã chuẩn hiện đại (`TLS_AES_256_GCM_SHA384`, `TLS_CHACHA20_POLY1305_SHA256`, `TLS_AES_128_GCM_SHA256`), loại bỏ vĩnh viễn lớp lỗi Padding Oracle ở tầng bản ghi TLS.
3. **Bắt tay 1-RTT & Mã hóa Chứng chỉ Máy chủ:** Giảm độ trễ thiết lập kết nối xuống 1 vòng khứ hồi và mã hóa cả chuỗi chứng chỉ lẫn phần mở rộng bắt tay sau thông điệp `ServerHello`.
4. **Hạ cấp Có Bảo vệ (*Downgrade Protection*):** Cố định chuỗi giá trị canh gác mật mã (*sentinel bytes*) trong trường `ServerHello.random` giúp trình khách phát hiện ngay nếu phần tử trung gian cố ép hạ cấp phiên xuống TLS 1.2 hoặc thấp hơn.
5. **Thận trọng với `0-RTT Early Data`:** Dữ liệu gửi sớm 0-RTT trong TLS 1.3 **không có thuộc tính chống phát lại (*anti-replay*)**; do đó chỉ cho phép 0-RTT trên các yêu cầu `GET` hoàn toàn lũy đẳng (*idempotent*), tuyệt đối tắt `ssl_early_data` đối với mọi endpoint thay đổi trạng thái hoặc thanh toán.

**Mẫu Cấu hình Cứng hóa TLS 1.3 / 1.2 Chuẩn Sản xuất (Nginx):**

```nginx
ssl_protocols TLSv1.3 TLSv1.2;
ssl_prefer_server_ciphers off; # Trên TLS 1.3, cho phép client chọn AES-GCM (có AES-NI) hoặc ChaCha20 (thiết bị di động)

# Chỉ giữ các bộ mật mã ECDHE + AEAD cho nhánh tương thích TLS 1.2
ssl_ciphers 'ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305';
ssl_ecdh_curve X25519:prime256v1:secp384r1;

ssl_session_tickets off; # Tránh phá vỡ Forward Secrecy khi khóa ticket không được xoay vòng thường xuyên
ssl_early_data off;      # Chặn rủi ro replay attack trên 0-RTT
add_header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload" always;
```

---

## 7.2. Mã hóa Có Xác thực (AEAD), Lưu trữ Mật khẩu & Quản lý Khóa (`WSTG-CRYP-02`, `04`)

### 1. Chống Padding Oracle bằng Authenticated Encryption (`WSTG-CRYP-02`)

**Padding Oracle** là một minh họa kinh điển cho thấy *mã hóa đảm bảo tính bí mật (Confidentiality) nhưng KHÔNG tự động đảm bảo tính toàn vẹn (Integrity)*. Khi ứng dụng sử dụng chế độ mã khối **AES-CBC** (với đệm PKCS#7) mà không kiểm chứng mã xác thực thông điệp (**MAC**) trước khi giải mã, nếu máy chủ để lộ tín hiệu phân biệt giữa *"lỗi đệm padding không hợp lệ"* và *"đệm hợp lệ nhưng dữ liệu nghiệp vụ sai"* (qua mã HTTP, nội dung lỗi hoặc thậm chí chênh lệch thời gian giải mã), kẻ quan sát có thể thay đổi từng byte trong bản mã để suy ra toàn bộ bản rõ mà không cần biết khóa bí mật.

Giải pháp kiến trúc duy nhất đạt chuẩn là **tuyệt đối không sử dụng chế độ mã hóa trần (ECB, CBC không MAC, CTR không MAC)** mà bắt buộc dùng **Mã hóa Có Xác thực AEAD**:
- **AES-256-GCM** (hiệu năng cao nhờ tập lệnh phần cứng AES-NI/CLMUL trên x86-64/ARM64) hoặc **ChaCha20-Poly1305 / XChaCha20-Poly1305** (tốc độ ổn định, kháng kênh kề bộ nhớ đệm và không gian nonce 192-bit rộng chống đụng độ ngẫu nhiên).
- **Associated Data (AAD):** Luôn ràng buộc ngữ cảnh nghiệp vụ (như `tenant_id`, `user_id`, `purpose`, `key_version`) vào trường **AAD** của AEAD để ngăn chặn việc tráo đổi bản mã hợp lệ từ bản ghi/người dùng này sang bản ghi/người dùng khác (*Ciphertext Substitution / Confused Deputy*).
- **Tính Duy nhất Tuyệt đối của Nonce:** Với AES-GCM (nonce 96-bit), **tái sử dụng cùng cặp `(Key, Nonce)` hai lần sẽ phá vỡ hoàn toàn cả tính bí mật lẫn tính xác thực**. Nếu sinh nonce ngẫu nhiên, cần xoay vòng khóa sớm (trước $2^{32}$ thông điệp) hoặc dùng **XChaCha20-Poly1305** (nonce 192-bit) / **AES-GCM-SIV** (kháng tái sử dụng nonce).

### 2. Băm Mật khẩu Chuẩn Hiện đại: Argon2id vs. bcrypt & PBKDF2 (`WSTG-CRYP-04`)

Một lỗi mật mã chí mạng trong `WSTG-CRYP-04` là lưu mật khẩu bằng các hàm băm tốc độ cao như MD5, SHA-1, SHA-256 hay SHA-512 (kể cả có salt). Trên GPU hiện đại, hàm SHA-256 có thể tính hàng chục tỷ phép băm mỗi giây, khiến mật khẩu người dùng nhanh chóng bị dò tìm nếu cơ sở dữ liệu bị rò rỉ.

Băm mật khẩu bắt buộc phải sử dụng **Hàm Dẫn xuất Khóa Chậm & Tiêu tốn Bộ nhớ (*Memory-Hard Password Hashing KDF*)** kèm **Salt ngẫu nhiên duy nhất tối thiểu 128 bit** cho từng tài khoản:

| Thuật toán | Đặc tính Chống phần cứng Chuyên dụng | Tham số Khuyến nghị (OWASP Password Storage) | Ghi chú Kiến trúc |
|---|---|---|---|
| **Argon2id** *(Khuyến nghị #1)* | Kết hợp Argon2i (chống kênh kề) và Argon2d (chống GPU/ASIC nhờ tiêu tốn RAM lớn). | Bộ nhớ tối thiểu **19 MiB** ($t=2, p=1$) hoặc **46 MiB** ($t=1, p=1$); lý tưởng **64 MiB** ($t=3, p=1$) tùy ngân sách độ trễ 150–300 ms. | Chuẩn chiến thắng cuộc thi Password Hashing Competition (RFC 9106). |
| **scrypt** | Memory-hard, kháng GPU/ASIC tốt. | $N = 2^{17}$ (128 MiB RAM), $r = 8$, $p = 1$. | Lựa chọn thay thế tốt khi hệ thống chưa hỗ trợ Argon2id. |
| **bcrypt** | CPU-hard nhưng dùng rất ít bộ nhớ (4 KB), kém kháng phần cứng hơn Argon2id. | Work factor (`cost`) tối thiểu **10–12**. | **Cạm bẫy kinh điển:** Tự động cắt cụt mật khẩu ở **72 byte** đầu tiên (dễ lỗi khi gặp mật khẩu dài hoặc chuỗi Unicode UTF-8). |
| **PBKDF2-HMAC-SHA256** | Không memory-hard (GPU tính rất nhanh). | Tối thiểu **600.000 vòng lặp** (HMAC-SHA256) hoặc **210.000 vòng lặp** (HMAC-SHA512). | Chỉ nên chọn khi ứng dụng bắt buộc tuân thủ chứng chỉ **FIPS 140-3** nơi Argon2id chưa nằm trong danh mục phê duyệt. |

### 3. Quản lý Khóa (Envelope Encryption) & So sánh Đẳng thời (*Constant-Time Comparison*)

Hai nguyên tắc triển khai mật mã ứng dụng bắt buộc kiểm chứng trong mọi cuộc rà soát mã nguồn:

1. **Mã hóa Phong bì (*Envelope Encryption*) & Tách bạch Khóa:** Tuyệt đối không lưu khóa mã hóa cứng trong mã nguồn, tệp `.env` tĩnh hay dùng chung một khóa cho cả ký HMAC và mã hóa dữ liệu. Hệ thống sử dụng **KMS/HSM** (AWS KMS, GCP Cloud KMS, HashiCorp Vault) quản lý **Khóa Bọc Khóa (*KEK — Key Encryption Key*)** không bao giờ rời khỏi phần cứng bảo mật; mỗi phân vùng dữ liệu hoặc bản ghi dùng một **Khóa Dữ liệu (*DEK*)** sinh từ CSPRNG và được lưu trữ dưới dạng đã mã hóa bởi KEK kèm số hiệu phiên bản `key_version` để hỗ trợ xoay vòng khóa không gián đoạn.
2. **So sánh Đẳng thời Chống Kênh Kề Thời gian (*Timing Side-Channel*):** Toán tử so sánh chuỗi chuẩn (`==`, `===`, `strcmp`) dừng ngay lập tức tại byte đầu tiên khác nhau. Khi so sánh chữ ký HMAC webhook, mã API key, mã đặt lại mật khẩu hay tag xác thực, sự chênh lệch vài nano/micro-giây đủ để phân biệt tiền tố khớp dài hơn. Bắt buộc sử dụng hàm so sánh toàn bộ chiều dài với thời gian bất biến (`hmac.compare_digest` trong Python, `crypto.timingSafeEqual` trong Node.js, `subtle.ConstantTimeCompare` trong Go, `MessageDigest.isEqual` trong Java).

```python
import hmac
import hashlib
import os
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

def encrypt_sensitive_record(dek: bytes, plaintext: bytes, tenant_id: str, record_id: str) -> bytes:
    """Mã hóa AEAD bằng AES-256-GCM kèm AAD ràng buộc ngữ cảnh tenant và bản ghi."""
    if len(dek) != 32:
        raise ValueError("DEK phải có độ dài chính xác 256 bit (32 byte).")
    nonce = os.urandom(12)  # CSPRNG 96-bit nonce duy nhất cho mỗi phép mã hóa
    aad = f"v1:{tenant_id}:{record_id}".encode("utf-8")
    ciphertext_and_tag = AESGCM(dek).encrypt(nonce, plaintext, aad)
    return nonce + ciphertext_and_tag

def verify_webhook_signature(secret_key: bytes, raw_body: bytes, received_hex_sig: str) -> bool:
    """Xác minh chữ ký HMAC-SHA256 theo thời gian hằng (constant-time)."""
    expected_sig = hmac.new(secret_key, raw_body, hashlib.sha256).hexdigest()
    # So sánh đẳng thời, chống tuyệt đối timing side-channel
    return hmac.compare_digest(expected_sig, received_hex_sig.strip().lower())
```

---

## 7.3. Kiến trúc Xử lý Lỗi An toàn & Chống Error Oracle (`WSTG-ERRH-01`)

**Improper Error Handling (`WSTG-ERRH-01`)** không chỉ đơn thuần là vấn đề "lộ trang báo lỗi xấu mắt". Trong kiểm thử bảo mật phòng thủ, xử lý lỗi yếu kém tạo ra ba rủi ro nghiêm trọng:

1. **Rò rỉ Kiến trúc & Bí mật qua Stack Trace / Debug Mode:** Khi ngoại lệ chưa được bắt (*unhandled exception*) trả thẳng về trình khách, phản hồi thường phơi bày đường dẫn tệp nội bộ, phiên bản framework/CSDL, cấu trúc câu truy vấn SQL, thậm chí biến môi trường hoặc chuỗi kết nối trong các chế độ gỡ lỗi (như Django `DEBUG=True`, Werkzeug debugger, GraphQL stack traces).
2. **Tạo thành Bộ Truy vấn Kênh Kề (*Error Oracle*):** Các thông báo lỗi quá chi tiết giúp kẻ quan sát thăm dò trạng thái bí mật bên trong máy chủ — chẳng hạn phân biệt *"Email không tồn tại"* vs *"Sai mật khẩu"* (Account Enumeration), *"Lỗi padding"* vs *"Lỗi giải mã"* (Padding Oracle), hoặc mã lỗi `403` vs `404` làm lộ sự tồn tại của tài nguyên riêng tư thuộc tenant khác.
3. **Thất bại Mở (*Fail-Open* — CWE-636):** Đây là dạng lỗi xử lý ngoại lệ nguy hiểm nhất. Nếu khối `try/catch` xung quanh hàm kiểm tra phân quyền, xác minh chữ ký JWT hoặc gọi dịch vụ PDP gặp lỗi kết nối mạng/timeout rồi lặng lẽ bắt ngoại lệ và **cho phép luồng tiếp tục thực thi**, toàn bộ lớp kiểm soát bảo mật bị vô hiệu hóa chỉ bằng cách gây lỗi hạ tầng. Quy tắc bất biến là **Mọi Kiểm soát Bảo mật Phải Thiết kế theo Cơ chế Thất bại Đóng (*Fail-Closed / Default-Deny*)**.

### Chuẩn hóa Phản hồi Lỗi theo RFC 9457 (*Problem Details*) & Tách bạch Nhật ký

Kiến trúc xử lý lỗi tập trung (*Global Exception Handler*) tách rạch ròi hai kênh thông tin:
- **Phản hồi cho Trình khách (External Response):** Luôn sử dụng cấu trúc thống nhất theo chuẩn **RFC 9457 (`application/problem+json`)**, chỉ cung cấp thông điệp chung chung an toàn và một mã đối chiếu ngẫu nhiên **`correlation_id` (UUIDv4)**.
- **Nhật ký Kiểm toán Nội bộ (Internal Structured Telemetry):** Ghi nhận đầy đủ mã lỗi gốc, stack trace đã lọc bỏ trường nhạy cảm (*secret redaction* cho `Authorization`, cookie, thẻ thanh toán, mật khẩu) gắn cùng `correlation_id` vào hệ thống log tập trung (SIEM/OpenTelemetry) để đội vận hành truy vết tức thì mà không để lọt một byte chi tiết kỹ thuật nào ra bên ngoài.

```json
{
  "type": "https://api.company.example/errors/internal-error",
  "title": "Không thể xử lý yêu cầu vào lúc này",
  "status": 500,
  "detail": "Vui lòng thử lại sau hoặc cung cấp mã tham chiếu cho bộ phận hỗ trợ.",
  "correlation_id": "9f3c7e2a-41b8-4c5d-9a12-7e81d3c4b210"
}
```

---

## 7.4. Kiểm thử & Phòng thủ Lỗ hổng Logic Nghiệp vụ (`WSTG-BUSL-01` .. `11`)

Khác với SQLi hay XSS vốn có chữ ký cú pháp rõ ràng để SAST/DAST/WAF nhận diện, **Lỗ hổng Logic Nghiệp vụ (*Business Logic Flaws — `WSTG-BUSL`*)** xuất phát từ sự sai lệch giữa **giả định ngầm của lập trình viên về cách người dùng sẽ hành xử** và **những bất biến toán học/trạng thái thực sự được thực thi ở phía máy chủ**. Mọi yêu cầu trong kịch bản lỗi logic nghiệp vụ đều hoàn toàn hợp lệ về mặt cú pháp HTTP và vượt qua mọi tường lửa WAF.

### 1. Điều kiện Tranh chấp (Race Conditions / TOCTOU) & Single-Packet Concurrency (`WSTG-BUSL-04`, `05`)

**TOCTOU (*Time-of-Check to Time-of-Use*)** xảy ra khi logic ứng dụng tách một thao tác tài chính hoặc giới hạn hạn mức thành ba bước rời rạc không được bảo vệ bởi tính nguyên tử giao dịch:
1. **Đọc & Kiểm tra (*Check*):** Đọc số dư hiện tại `balance = 100` (hoặc kiểm tra mã giảm giá chưa được sử dụng).
2. **Xử lý Trung gian:** Gọi API phụ hoặc tính toán trong bộ nhớ ứng dụng (mất vài mili-giây).
3. **Cập nhật (*Use*):** Ghi đè `balance = balance - 100` (hoặc đánh dấu mã giảm giá đã dùng).

Trên giao thức **HTTP/2**, kỹ thuật kiểm thử đồng thời **Single-Packet Concurrency** cho phép ghép 20–30 yêu cầu độc lập vào cùng một gói tin TCP duy nhất, loại bỏ hoàn toàn độ trễ dao động mạng (*network jitter*) và khiến toàn bộ các luồng xử lý trên máy chủ ứng dụng chạm vào bước *Check* trong cùng một cửa sổ thời gian dưới 1 mili-giây — dẫn tới chi tiêu vượt số dư, áp dụng một mã khuyến mãi nhiều lần hoặc vượt giới hạn rút tiền/chuyển khoản.

```mermaid
sequenceDiagram
    participant C as Tập Yêu cầu Đồng thời (HTTP/2 Single-Packet)
    participant W1 as App Worker 1
    participant W2 as App Worker 2
    participant DB as Cơ sở dữ liệu (Số dư ban đầu = 100)
    Note over W1,DB: MÔ HÌNH LỖI: Không khóa nguyên tử (Check-then-Act)
    C->>W1: Rút 100 (Req A)
    C->>W2: Rút 100 (Req B) — Đến cách nhau < 1ms
    W1->>DB: SELECT balance FROM wallets WHERE id=1 -> 100
    W2->>DB: SELECT balance FROM wallets WHERE id=1 -> 100
    Note over W1,W2: Cả hai Worker đều thấy số dư đủ (>= 100)!
    W1->>DB: UPDATE wallets SET balance = 0 -> Thành công
    W2->>DB: UPDATE wallets SET balance = 0 -> Thành công lần 2! (Double-Spend)
```

**Bốn Mẫu Kiến trúc Phòng thủ Chống Race Conditions & TOCTOU Chuẩn Sản xuất:**

1. **Cập nhật Điều kiện Nguyên tử (*Atomic Conditional Update*) ngay tại SQL:** Đẩy điều kiện kiểm tra thẳng vào mệnh đề `WHERE` của lệnh `UPDATE`, tận dụng cơ chế khóa hàng (*row-level lock*) nguyên tử của hệ quản trị CSDL:
   ```sql
   -- An toàn tuyệt đối trước Race Condition: kiểm tra và trừ tiền trong 1 thao tác nguyên tử duy nhất
   UPDATE wallets
   SET balance_cents = balance_cents - $1,
       updated_at = NOW()
   WHERE account_id = $2
     AND balance_cents >= $1
   RETURNING balance_cents;
   -- Nếu số dòng bị ảnh hưởng (rowCount) == 0 -> Từ chối giao dịch (Không đủ số dư)
   ```
2. **Khóa Bi quan (*Pessimistic Row Locking*) hoặc Mức Cô lập `SERIALIZABLE`:** Khi giao dịch liên quan nhiều bảng (chuyển khoản hai ví, trừ tồn kho + tạo đơn), mở giao dịch và khóa tường minh bằng `SELECT ... FOR UPDATE` (luôn khóa theo **thứ tự ID tăng dần** `ORDER BY account_id ASC` để triệt tiêu deadlock giữa hai giao dịch ngược chiều A$\rightarrow$B và B$\rightarrow$A).
3. **Ràng buộc Duy nhất ở Tầng CSDL (*Database Unique Constraints*) & Idempotency Keys (`WSTG-BUSL-05`, `10`):** Để chống dùng lại phiếu giảm giá hoặc thanh toán trùng lặp khi mạng thử lại (*retry*) hay gửi song song, bắt buộc mỗi yêu cầu thay đổi trạng thái mang theo header **`Idempotency-Key`** (UUID do client sinh). Máy chủ chèn khóa `(tenant_id, idempotency_key)` vào bảng có chỉ mục **`UNIQUE`** trong cùng giao dịch CSDL, lưu kèm hàm băm SHA-256 của tham số đầu vào và kết quả phản hồi để mọi lần gửi trùng lặp đều trả về đúng một kết quả duy nhất mà không thực thi lại nghiệp vụ.
4. **Khóa Phân tán Có Fencing Token:** Khi tài nguyên tranh chấp nằm ngoài một cơ sở dữ liệu đơn lẻ (gọi cổng thanh toán bên thứ ba), khóa phân tán (như etcd/PostgreSQL advisory lock) phải đi kèm **Fencing Token** tăng đơn điệu để hệ thống đích bác bỏ mọi thao tác đến trễ từ tiến trình đã hết hạn khóa.

### 2. Chống Vượt qua Quy trình (*Workflow Bypass* — `WSTG-BUSL-06`)

Trong các quy trình nhiều bước (*multi-step workflows* như Giỏ hàng $\rightarrow$ Tính thuế/Phí $\rightarrow$ Xác nhận Thanh toán $\rightarrow$ Xuất hàng, hay luồng KYC/Reset mật khẩu), lỗ hổng xảy ra khi ứng dụng chỉ điều hướng thứ tự bước trên giao diện frontend hoặc tin vào cờ trạng thái gửi từ phía trình khách (như `step=4&paid=true`), cho phép gọi thẳng API của bước cuối mà bỏ qua bước thanh toán hoặc bước phê duyệt.

**Kiến trúc Phòng thủ — Máy Trạng thái Hữu hạn Phía Máy chủ (*Server-Side Finite State Machine — FSM*):** Mọi thực thể nghiệp vụ (đơn hàng, phiên thanh toán, hồ sơ xét duyệt) phải lưu trạng thái hiện tại ở cơ sở dữ liệu phía máy chủ và chỉ cho phép chuyển trạng thái theo **bảng chuyển tiếp hợp lệ được định nghĩa tường minh**:

```python
# Ma trận chuyển tiếp trạng thái bất biến phía máy chủ (Server-Side FSM)
ALLOWED_TRANSITIONS: dict[str, set[str]] = {
    "DRAFT": {"PENDING_PAYMENT", "CANCELLED"},
    "PENDING_PAYMENT": {"PAID", "PAYMENT_FAILED", "CANCELLED"},
    "PAID": {"FULFILLING", "REFUNDED"},
    "FULFILLING": {"COMPLETED", "REFUNDED"},
    "COMPLETED": set(),
    "CANCELLED": set(),
    "REFUNDED": set(),
}

def transition_order_state(db, order_id: str, expected_current: str, target_state: str) -> None:
    if target_state not in ALLOWED_TRANSITIONS.get(expected_current, set()):
        raise ValueError(f"Chuyển trạng thái bất hợp lệ: {expected_current} -> {target_state}")

    # Cập nhật nguyên tử kết hợp kiểm tra trạng thái hiện tại (Optimistic/Atomic State Guard)
    updated = db.execute(
        """
        UPDATE orders
        SET status = %s, version = version + 1, updated_at = NOW()
        WHERE id = %s AND status = %s
        """,
        (target_state, order_id, expected_current),
    )
    if updated.rowcount != 1:
        raise RuntimeError("Xung đột chuyển trạng thái hoặc bước tiền điều kiện chưa hoàn tất.")
```

### 3. Phòng chống Lạm dụng Số nguyên, Làm tròn & Tồn kho (`WSTG-BUSL-01`, `10`, `11`)

Một nhóm lỗ hổng tài chính kinh điển nhưng thường xuyên tái diễn ở các hệ thống thương mại điện tử và ví điện tử (`WSTG-BUSL-01`, `10`, `11`) gồm:

- **Giá trị Âm & Biên Miền Giá trị:** Đặt số lượng sản phẩm âm (`quantity = -5`) để biến tổng tiền thành âm hoặc cộng ngược tiền vào ví; truyền mức chiết khấu vượt 100%. **Phòng thủ:** Ép buộc lược đồ miền giá trị chặt chẽ phía máy chủ (`1 <= quantity <= MAX_ORDER_QTY`), không bao giờ tin giá đơn vị (`unit_price`) hay tổng tiền (`total`) do trình khách gửi lên — luôn tra cứu bảng giá gốc phía máy chủ và tính lại toàn bộ hóa đơn từ đầu.
- **Tràn Số nguyên (*Integer Overflow / Wrap-around*) & Sai số Dấu phẩy động (*IEEE 754 Floating-Point Rounding*):** Tính tiền bằng kiểu `float`/`double` (trong đó `0.1 + 0.2 != 0.3`) hoặc chia tỷ giá/lãi suất làm tròn không nhất quán có thể tích lũy sai lệch qua hàng nghìn giao dịch vi mô. **Phòng thủ:** Lưu trữ và tính toán tiền tệ hoàn toàn bằng **số nguyên 64-bit theo đơn vị nhỏ nhất** (*minor units*, ví dụ cent hoặc đồng) kết hợp kiểu thập phân cố định (**`Decimal` / `BigDecimal`**) với quy tắc làm tròn kế toán thống nhất (`ROUND_HALF_EVEN` hoặc làm tròn theo hướng an toàn cho hệ thống), đồng thời kiểm tra ngưỡng trên để chống tràn số khi nhân `price * quantity`.
- **Từ chối Tồn kho (*Denial of Inventory* — `WSTG-BUSL-11`):** Khi hệ thống trừ kho ngay lúc khách thêm vào giỏ hàng mà không có thời hạn giữ chỗ ngắn hoặc giới hạn theo phiên/tài khoản, kẻ xấu có thể giữ toàn bộ tồn kho khiến khách hàng thật không mua được. **Phòng thủ:** Áp dụng cơ chế giữ hàng có thời hạn ngắn (*TTL reservation*), giới hạn số lượng giữ tối đa trên mỗi tài khoản/phiên, và giải phóng tồn kho tự động bằng hàng đợi hết hạn.

:::concept Giải nghĩa Kỹ thuật: Nguyên lý "Bất biến Tài chính" (Accounting Invariants) trong Kiểm thử `WSTG-BUSL`
Các hệ thống ngân hàng và sàn giao dịch có độ tin cậy cao không chỉ dựa vào kiểm tra `if/else` ở tầng ứng dụng mà thiết lập **Sổ cái Kép (*Double-Entry Ledger*)** cùng **Bất biến CSDL (`CHECK` Constraints)**:
1. Mọi cột số dư đều có ràng buộc cứng ở tầng CSDL `CHECK (balance_cents >= 0)` — ngay cả khi mã ứng dụng gặp lỗi lập trình hoặc race condition lọt qua, cơ sở dữ liệu vẫn lập tức hủy bỏ giao dịch (*rollback*) nếu bất biến bị vi phạm.
2. Mọi biến động tiền tệ đều được ghi dưới dạng bút toán bất biến (*append-only ledger entries*) với tổng nợ bằng tổng có ($\sum \text{Debit} = \sum \text{Credit}$), cho phép hệ thống đối soát tự động phát hiện bất kỳ sai lệch làm tròn hay giao dịch bất thường nào chỉ trong vài giây.
:::

---

## 7.5. Góc nhìn Hiện đại Năm 2026 về Mật mã Ứng dụng & Logic Nghiệp vụ

:::modern2026 Đánh giá năm 2026: Mật mã Hậu lượng tử Lai (ML-KEM), Argon2id Phổ cập, Single-Packet Race Testing & Idempotency Chuẩn hóa | status=evolved
Cả ba lĩnh vực mật mã, xử lý lỗi và kiểm thử logic nghiệp vụ đều vẫn là trụ cột cốt lõi không thể thay thế, đồng thời chứng kiến bốn bước chuyển quan trọng tính đến năm 2026:

1. **Triển khai Rộng rãi Mật mã Hậu lượng tử Lai (*Post-Quantum Hybrid TLS*) & Crypto-Agility:** Sau khi NIST chính thức chuẩn hóa các thuật toán kháng máy tính lượng tử **ML-KEM (FIPS 203)** và **ML-DSA (FIPS 204)**, toàn bộ các trình duyệt lớn (Chrome, Firefox, Safari) và mạng biên đám mây (Cloudflare, AWS, Google Cloud) đã kích hoạt mặc định trao đổi khóa lai **`X25519MLKEM768`** trong TLS 1.3 nhằm chặn đứng nguy cơ *"Thu thập trước, giải mã sau" (Harvest Now, Decrypt Later)*. Kiến trúc ứng dụng năm 2026 coi **Crypto-Agility** (khả năng nâng cấp thuật toán/khóa qua KMS mà không sửa mã nghiệp vụ) là yêu cầu thiết kế bắt buộc.
2. **Thư viện Mật mã "Khó Dùng Sai" (*Misuse-Resistant Cryptography*):** Xu hướng AppSec năm 2026 từ bỏ việc để lập trình viên tự lắp ráp nguyên thủy mật mã bậc thấp (như tự chọn IV, mode CBC, padding) và chuyển hẳn sang các thư viện bậc cao chống dùng sai như **Google Tink**, **libsodium** hoặc **AWS Encryption SDK** — nơi AEAD, quản lý phiên bản khóa, xoay vòng khóa và so sánh đẳng thời được tích hợp sẵn mặc định.
3. **Kiểm thử Đồng thời Single-Packet Trở thành Bài kiểm tra Tiêu chuẩn:** Việc khai thác cửa sổ tranh chấp dưới 1 ms bằng HTTP/2 multiplexing đã trở thành kỹ thuật kiểm thử chuẩn mực trong cả WSTG hiện đại lẫn quy trình kiểm định thanh toán/ví điện tử, buộc các đội kỹ thuật phải chuẩn hóa **Idempotency Keys (theo bản thảo IETF `Idempotency-Key` header)**, **Atomic SQL Constraints** và **Double-Entry Ledger** ngay từ ngày đầu xây dựng dịch vụ tài chính.
4. **Phân tích Tĩnh & Kiểm chứng Hình thức Cho Máy Trạng thái Nghiệp vụ:** Dù SAST/DAST cổ điển khó tìm lỗi logic nghiệp vụ, các công cụ kiểm thử theo thuộc tính (*Property-Based Testing*), kiểm tra mô hình máy trạng thái (*Model Checking*) và kiểm thử đồng thời có kiểm soát trong pipeline CI đang dần giúp đội ngũ kỹ sư phát hiện sớm các lỗi vi phạm bất biến trạng thái và race condition trước khi mã nguồn chạm tới Production.
:::

---

## 7.6. Danh mục Kiểm chứng Phòng thủ Chương 7

- [ ] **Bảo mật Truyền tải TLS (`WSTG-CRYP-01`, `03`):** Tắt hoàn toàn SSLv3, TLS 1.0/1.1; ưu tiên TLS 1.3 (kèm bộ mật mã AEAD + PFS cho nhánh TLS 1.2 nếu cần tương thích); bật HSTS dài hạn; vô hiệu hóa TLS `0-RTT` trên mọi điểm cuối có thể thay đổi trạng thái.
- [ ] **Mật mã Ứng dụng & Quản lý Khóa (`WSTG-CRYP-02`, `04`):** Loại bỏ hoàn toàn ECB và CBC không xác thực MAC; bắt buộc dùng AEAD (AES-256-GCM / XChaCha20-Poly1305) kèm AAD và nonce duy nhất từ CSPRNG; băm mật khẩu bằng **Argon2id** (hoặc PBKDF2 >= 600.000 vòng nếu bắt buộc FIPS); quản lý khóa qua KMS/HSM theo mô hình Envelope Encryption; dùng so sánh đẳng thời (`constant-time`) cho mọi kiểm tra bí mật/HMAC.
- [ ] **Xử lý Lỗi An toàn (`WSTG-ERRH-01`):** Tắt Debug Mode trên Production; triển khai Global Exception Handler trả phản hồi thống nhất theo chuẩn RFC 9457 kèm `correlation_id`; không tạo Error Oracle; đảm bảo 100% kiểm soát xác thực/phân quyền vận hành theo nguyên tắc **Fail-Closed** (CWE-636); lọc bỏ bí mật trước khi ghi nhật ký.
- [ ] **Phòng thủ Logic Nghiệp vụ (`WSTG-BUSL-01..11`):** Dùng cập nhật điều kiện nguyên tử hoặc khóa hàng `SELECT ... FOR UPDATE` (có thứ tự khóa nhất quán) và ràng buộc `CHECK`/`UNIQUE` tại CSDL để chống Race Conditions / TOCTOU; áp đặt `Idempotency-Key` cho mọi thao tác tài chính và tiêu dùng hạn mức; cưỡng bức quy trình nhiều bước bằng **Server-Side FSM**; tính toán tiền tệ bằng số nguyên minor-units/`Decimal`, xác thực biên miền giá trị và tra cứu giá gốc hoàn toàn ở phía máy chủ.
