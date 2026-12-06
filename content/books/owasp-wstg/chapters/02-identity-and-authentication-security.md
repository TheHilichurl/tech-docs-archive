# Chương 2: Kiểm thử Định danh, Xác thực, OAuth2/OIDC & Passkeys (IDNT & ATHN)

## 2.1. Kiến trúc Quản lý Định danh và Vòng đời Tài khoản (`WSTG-IDNT-01` .. `05`)

Nếu kiểm thử bề mặt và cấu hình (`INFO` & `CONF`) nhằm khóa chặt lớp vỏ hạ tầng, thì **Quản lý Định danh (`WSTG-IDNT`)** và **Xác thực (`WSTG-ATHN`)** chịu trách nhiệm bảo vệ câu hỏi căn bản nhất của mọi hệ thống phần mềm: *"Thực thể đang gửi yêu cầu thực sự là ai, và danh tính đó được khởi tạo, duy trì và thu hồi theo vòng đời nào?"*

Trong hệ thống phân loại của OWASP WSTG, quản lý định danh bao phủ toàn bộ vòng đời của một tài khoản qua 5 miền kiểm thử:

| Mã WSTG | Tên Miền Kiểm thử | Trọng tâm Kiểm định Phòng thủ |
|---|---|---|
| `WSTG-IDNT-01` | Định nghĩa Vai trò (*Role Definitions*) | Xác minh ma trận vai trò (*RBAC Matrix*) có phân tách rõ ràng giữa đặc quyền quản trị hệ thống, vận hành nghiệp vụ và người dùng cuối; không tồn tại vai trò mặc định quá rộng hoặc tài khoản dịch vụ dùng chung. |
| `WSTG-IDNT-02` | Quy trình Đăng ký Người dùng (*User Registration*) | Kiểm tra cơ chế chống tạo tài khoản hàng loạt, chống tiêm trường đặc quyền (*mass assignment* như tự gửi `role: "admin"`), xác minh tính duy nhất của định danh và chuẩn hóa đầu vào. |
| `WSTG-IDNT-03` | Quy trình Cấp phát & Thu hồi Tài khoản (*Account Provisioning*) | Kiểm định luồng cấp phát nội bộ/B2B (SCIM, mời qua email, duyệt quản trị), đảm bảo tài khoản bị vô hiệu hóa (*deprovisioned*) lập tức bị thu hồi mọi phiên hoạt động, refresh token và khóa API. |
| `WSTG-IDNT-04` | Chống Liệt kê Tài khoản & Định danh Dễ đoán (*Account Enumeration*) | Đảm bảo không thể dò tìm danh sách email/tên đăng nhập tồn tại thông qua nội dung lỗi, mã HTTP, chuyển hướng, hoặc chênh lệch thời gian phản hồi (*timing side-channel*). |
| `WSTG-IDNT-05` | Xác minh Địa chỉ Email (*Email Address Verification*) | Kiểm chứng quyền sở hữu hộp thư trước khi kích hoạt tài khoản, thay đổi email chính hoặc liên kết định danh bên thứ ba; chống chiếm đoạt trước tài khoản (*Pre-Account Takeover*). |

### Chống Liệt kê Tài khoản (*Account Enumeration*) và Kênh Kề Thời gian (`WSTG-IDNT-04`)

Liệt kê tài khoản xảy ra khi hệ thống phát sinh bất kỳ tín hiệu quan sát được (*observable oracle*) nào khác biệt giữa trường hợp **định danh tồn tại** và **định danh không tồn tại**. Theo WSTG-IDNT-04, nguồn rò rỉ không chỉ nằm ở trang đăng nhập mà trải rộng trên ít nhất 5 bề mặt:

1. **Thông điệp phản hồi và Mã trạng thái HTTP:** Trả về *"Mật khẩu không đúng"* cho tài khoản tồn tại nhưng trả về *"Tài khoản không tồn tại"* cho định danh sai; hoặc trả về HTTP `403` vs `404` khi truy cập đường dẫn cá nhân (`/users/<username>`).
2. **Tham số URL chuyển hướng và Tiêu đề trang:** Chuyển hướng sang `/login?err=invalid_pass` thay vì `/login?err=unknown_user`.
3. **Kênh Kề Thời gian (*Timing Side-Channel*):** Ngay cả khi thông điệp lỗi hoàn toàn giống nhau (*"Thông tin đăng nhập không hợp lệ"*), nếu backend viết logic: *tìm người dùng trong DB $\rightarrow$ nếu không thấy thì trả lỗi ngay (5 ms); nếu thấy thì mới chạy hàm băm Argon2id tốn 250 ms rồi trả lỗi*, sự chênh lệch thời gian phản hồi $\Delta t \approx 245\text{ ms}$ đủ để một bộ kiểm định thống kê phân biệt chính xác 100% tài khoản hợp lệ.
4. **Quy trình Quên mật khẩu và Đăng ký mới:** Trả lời *"Email này đã được đăng ký"* ở biểu mẫu đăng ký hoặc *"Không tìm thấy email trong hệ thống"* ở biểu mẫu đặt lại mật khẩu.
5. **Xung đột Chuẩn hóa Unicode (*Unicode Normalization & Homoglyph Collisions*):** Nếu ứng dụng lưu tên người dùng hoặc email mà không áp dụng chuẩn hóa nhất quán (**NFC/NFKC** và **case-folding** theo quy tắc Unicode), hai chuỗi khác nhau ở tầng byte (ví dụ chữ `ı` không chấm trong tiếng Thổ Nhĩ Kỳ hay các ký tự Latin/Cyrillic tương đồng hình thể) có thể vượt qua kiểm tra trùng lặp khi đăng ký nhưng sau đó lại chuẩn hóa thành cùng một định danh ở tầng cơ sở dữ liệu (với collation không phân biệt hoa/thường hoặc không phân biệt dấu), gây mạo danh hoặc gửi liên kết đặt lại mật khẩu nhầm đích.

**Kiến trúc Phòng thủ Chống Liệt kê Đẳng thời (*Constant-Time Anti-Enumeration*):**

```python
import secrets
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

ph = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=4)
# Tạo sẵn một chuỗi băm giả hợp lệ khi khởi động ứng dụng để cân bằng chi phí CPU/RAM
DUMMY_HASH = ph.hash("dummy-constant-time-sentinel-" + secrets.token_hex(16))

def authenticate_user(db, identifier: str, password: str) -> dict | None:
    normalized_id = identifier.strip().lower()
    user = db.find_user_by_identifier(normalized_id)

    # Luôn thực thi bước kiểm chứng Argon2id bất kể tài khoản có tồn tại hay không
    target_hash = user.password_hash if user is not None else DUMMY_HASH
    password_valid = False
    try:
        password_valid = ph.verify(target_hash, password)
    except VerifyMismatchError:
        password_valid = False

    if user is None or not password_valid or not user.is_active:
        return None  # Luôn trả về cùng một thông điệp lỗi chung và mã HTTP 401

    if ph.check_needs_rehash(user.password_hash):
        db.update_password_hash(user.id, ph.hash(password))
    return user
```

Với luồng đăng ký và khôi phục mật khẩu, chuẩn thiết kế phòng thủ là **luôn trả về cùng một thông điệp trung tính**: *"Nếu địa chỉ email hợp lệ và đáp ứng điều kiện, hướng dẫn tiếp theo đã được gửi tới hộp thư của bạn."* Đồng thời, việc gửi email nên đẩy vào hàng đợi bất đồng bộ (*async job queue*) để độ trễ kết nối SMTP không tạo thành kênh kề thời gian trên phản hồi HTTP.

---

## 2.2. Lưu trữ Mật khẩu Kháng GPU & Chính sách Xác thực Hiện đại (`WSTG-ATHN-01` .. `06`)

Trong thực tế, rò rỉ cơ sở dữ liệu (do lỗi cấu hình sao lưu, SQLi hoặc lộ bản chụp snapshot) là kịch bản rủi ro phải luôn được giả định trước theo nguyên tắc *Assume Breach*. Do đó, lớp bảo vệ cuối cùng cho thông tin đăng nhập của người dùng nằm ở **thuật toán dẫn xuất khóa mật khẩu (*Password Hashing / Key Derivation Function — KDF*)**.

### Vì sao các Hàm băm Nhanh (MD5, SHA-256) và KDF Chỉ Tốn CPU Không Còn Đủ An toàn?

Các hàm băm mật mã đa dụng như `SHA-256` hay `SHA-512` (kể cả khi thêm *salt*) được thiết kế để đạt **thông lượng cực nhanh trên phần cứng song song**. Một cụm GPU thương mại hiện đại hoặc mạch ASIC chuyên dụng có thể tính hàng chục tỷ phép băm SHA-256 mỗi giây. Ngay cả **PBKDF2-HMAC-SHA256** — vốn chỉ tiêu tốn chu kỳ tính toán CPU (không tốn bộ nhớ) — cũng có thể bị tăng tốc mạnh trên GPU và FPGA vì mỗi lõi tính toán chỉ cần vài trăm byte thanh ghi.

Để chống bẻ khóa ngoại tuyến (*offline cracking*) bằng GPU/ASIC, thuật toán băm mật khẩu hiện đại bắt buộc phải sở hữu tính chất **Kháng Bộ nhớ (*Memory-Hardness*)**: ép buộc mỗi lần thử mật khẩu phải phân bổ và truy cập ngẫu nhiên một khối bộ nhớ RAM lớn (hàng chục đến hàng trăm MiB). Vì băng thông và dung lượng bộ nhớ trên mỗi nhân GPU cực kỳ đắt đỏ và hạn chế, chi phí tấn công song song tăng vọt theo cấp số nhân.

### So sánh Kiến trúc `Argon2id`, `scrypt` và `bcrypt`

| Thuộc tính Kỹ thuật | **Argon2id** (RFC 9106 — Khuyến nghị số 1) | **scrypt** (RFC 7914) | **bcrypt** |
|---|---|---|---|
| **Cơ chế kháng phần cứng** | Lai ghép **Argon2i** (truy cập bộ nhớ độc lập dữ liệu — chống *side-channel* cache-timing) + **Argon2d** (truy cập phụ thuộc dữ liệu — chống GPU/ASIC tối đa). | Kháng bộ nhớ (*Memory-Hard*) qua bảng tra cứu ROMix lớn. | Chỉ tốn bộ nhớ rất nhỏ (~4 KiB cho S-box Blowfish); kháng GPU trung bình nhưng yếu hơn trước FPGA. |
| **Tham số điều chỉnh** | Bộ nhớ $m$ (KiB), số vòng lặp $t$ (*time cost*), độ song song $p$ (*lanes*). | Hệ số chi phí $N = 2^k$, kích thước khối $r$, song song $p$; RAM yêu cầu $\approx 128 \cdot r \cdot N$ byte. | Hệ số công việc (*work factor*) $c$, số vòng $= 2^c$. |
| **Giới hạn độ dài mật khẩu** | Không giới hạn thực tế (lên tới $2^{32}-1$ byte). | Không giới hạn thực tế. | **Cắt cụt âm thầm tại 72 byte** (rủi ro nghiêm trọng nếu người dùng dùng cụm mật khẩu dài hoặc Unicode đa byte). |
| **Cấu hình tối thiểu OWASP / 2026** | $m = 19\text{ MiB}, t = 2, p = 1$ (hoặc tốt hơn: $m = 46\text{ MiB}, t = 1, p = 1$ / $m = 64\text{ MiB}, t = 3, p = 1$ tùy năng lực máy chủ). | $N = 2^{17}, r = 8, p = 1$ (~128 MiB RAM) hoặc $N = 2^{15}, r = 8, p = 1$ (~32 MiB RAM). | $c \ge 12$ (chỉ duy trì cho hệ thống kế thừa; kết hợp tiền băm cẩn thận tránh lỗi null-byte nếu cần vượt 72 byte). |

:::concept Giải nghĩa Kỹ thuật: Salt, Pepper và Công thức Chi phí Bộ nhớ của Argon2id
Để đạt độ an toàn tối đa cho kho mật khẩu lưu trữ, cần phân biệt rạch ròi ba lớp bảo vệ độc lập:
1. **Salt (Muối mật mã):** Một chuỗi ngẫu nhiên $\ge 128\text{ bit}$ (16 byte) sinh từ CSPRNG **duy nhất cho từng người dùng và từng lần đổi mật khẩu**, lưu công khai cùng chuỗi băm (theo chuẩn định dạng PHC: `$argon2id$v=19$m=65536,t=3,p=1$<salt>$<hash>`). Mục đích của *salt* là triệt tiêu hoàn toàn bảng tra cứu tính sẵn (*Rainbow Tables*) và ngăn kẻ tấn công phát hiện hai người dùng dùng chung một mật khẩu.
2. **Pepper (Hạt tiêu bí mật):** Một khóa bí mật cấp hệ thống lưu trữ **tách biệt hoàn toàn khỏi cơ sở dữ liệu** (trong HSM hoặc dịch vụ KMS như AWS KMS / HashiCorp Vault). Cách triển khai chuẩn là thực hiện `HMAC-SHA256(pepper, password)` trước khi đưa vào `Argon2id` (hoặc mã hóa phong bì — *AEAD envelope encryption* — lên chuỗi băm Argon2id đầu ra bằng khóa KMS có hỗ trợ xoay vòng khóa theo `key_version`). Nhờ *pepper*, ngay cả khi bản sao lưu SQL bị đánh cắp, kẻ tấn công không thể thực hiện thử mật khẩu ngoại tuyến nếu không chiếm được HSM/KMS.
3. **Cân chỉnh Tham số $(m, t, p)$ theo Ngân sách Độ trễ:** Trên hạ tầng sản xuất, thông số Argon2id cần được hiệu chuẩn sao cho thời gian tính toán mỗi lượt xác thực nằm trong khoảng $150\text{ ms} \le T_{\text{hash}} \le 500\text{ ms}$ và tổng bộ nhớ tiêu thụ đồng thời $M_{\text{total}} = C_{\max} \times m$ (với $C_{\max}$ là giới hạn số luồng băm đồng thời trong *worker pool* tách biệt) không gây cạn kiệt RAM (*Out-Of-Memory DoS*) khi hệ thống hứng chịu đột biến yêu cầu đăng nhập.
:::

### Chính sách Mật khẩu Hiện đại theo NIST SP 800-63B-4

Chuẩn **NIST SP 800-63B-4** và **OWASP Authentication Cheat Sheet** đã bác bỏ hoàn toàn các quy tắc mật khẩu cũ kỹ vốn gây phản tác dụng (ép ký tự đặc biệt phức tạp và ép đổi mật khẩu định kỳ 90 ngày — khiến người dùng đặt các mẫu dễ đoán như `Summer2026!`):
- **Ưu tiên độ dài thay vì quy tắc thành phần cứng nhắc:** Yêu cầu tối thiểu 8 ký tự (khuyến nghị $\ge 12$–15 ký tự cho tài khoản chỉ dùng mật khẩu), cho phép độ dài tối đa ít nhất **64 ký tự**, hỗ trợ đầy đủ ký tự khoảng trắng và ký tự Unicode (cho phép sử dụng cụm mật khẩu *passphrase* và trình quản lý mật khẩu).
- **Đối chiếu Danh sách Mật khẩu Đã Rò rỉ (*Breached Password Screening*):** Kiểm tra tự động mật khẩu lúc đăng ký và đổi mật khẩu với cơ sở dữ liệu mật khẩu lộ lọt (thông qua mô hình *k-Anonymity* như API HIBP chỉ gửi 5 ký tự đầu của băm SHA-1 hoặc đối chiếu danh sách cục bộ trên máy chủ) để chặn ngay các mật khẩu từng xuất hiện trong các vụ lộ dữ liệu trước đó.
- **Không bắt buộc đổi mật khẩu định kỳ** trừ khi có bằng chứng bị xâm phạm hoặc rò rỉ.
- **Không chặn dán (*paste*)** trên ô nhập mật khẩu để hỗ trợ trình quản lý mật khẩu.

---

## 2.3. Chống Brute-Force, Credential Stuffing & Bảo mật Kênh Khôi phục (`WSTG-ATHN-02`, `07`, `08`, `09`)

### Kiến trúc Chống Brute-Force và Credential Stuffing (`WSTG-ATHN-02`)

Các cuộc tấn công tự động vào cổng đăng nhập tồn tại dưới hai hình thái chính mà cơ chế khóa tài khoản cổ điển thường xử lý sai:
- **Password Brute-Force (1 tài khoản $\times$ $N$ mật khẩu):** Dễ bị ngăn chặn bằng giới hạn số lần sai trên tài khoản, nhưng nếu khóa cứng tài khoản sau 5 lần sai (*hard lockout*), kẻ tấn công sẽ lợi dụng chính cơ chế này để thực hiện **tấn công Từ chối Dịch vụ tài khoản (*Account Lockout DoS*)** hàng loạt người dùng hợp lệ.
- **Password Spraying & Credential Stuffing ($M$ tài khoản $\times$ 1–3 mật khẩu lộ lọt từ dải IP botnet phân tán):** Mỗi tài khoản chỉ bị thử 1–2 lần nên **vượt qua hoàn toàn bộ đếm khóa tài khoản truyền thống**; đồng thời mỗi địa chỉ IP chỉ gửi vài yêu cầu nên cũng lọt qua giới hạn đơn thuần theo IP.

**Chiến lược Phòng thủ Đa tầng (Adaptive Rate Limiting):**
1. **Giới hạn Tốc độ Kép (*Multi-Dimensional Token Bucket / Sliding Window*):** Áp dụng đồng thời các ngưỡng riêng biệt theo:
   - Cặp `(IP/Subnet, Account)` — chặn brute-force trực tiếp mà không khóa người dùng hợp lệ đăng nhập từ thiết bị/IP quen thuộc của họ.
   - Tài khoản `Account` — tăng độ trễ lũy tiến (*exponential backoff*) hoặc kích hoạt thử thách bổ sung (CAPTCHA/WebAuthn/Email OTP) thay vì khóa chết hoàn toàn.
   - Thực thể mạng `(IP / ASN / TLS JA4 Fingerprint)` — phát hiện hành vi *password spraying* gửi thất bại sang hàng chục tài khoản khác nhau từ cùng một nhóm nguồn hoặc cùng dấu vân tay TLS/HTTP2.
2. **Bảo vệ Kênh Phụ (*Alternative Channels* — `WSTG-ATHN-09`):** Một lỗ hổng rất phổ biến khi kiểm thử WSTG là trang web chính đã có rate-limiting và MFA chặt chẽ, nhưng API dành cho ứng dụng di động (`/api/v1/mobile/login`), điểm cuối GraphQL (cho phép gộp hàng trăm mutation đăng nhập trong một yêu cầu HTTP — *GraphQL Batching*), hoặc cổng SSO kế thừa lại thiếu hoàn toàn bộ đếm giới hạn tốc độ. Nguyên tắc bắt buộc là **mọi kênh xác thực phải đi qua cùng một Dịch vụ Xác thực Trung tâm (*Centralized Identity Service*) dùng chung bộ đếm thất bại**.

### Bảo mật Quy trình Đặt lại và Thay đổi Mật khẩu (`WSTG-ATHN-07`, `08`)

Quy trình khôi phục mật khẩu thường là mắt xích yếu nhất làm sụp đổ toàn bộ kiến trúc xác thực mạnh. Theo `WSTG-ATHN-07` và `WSTG-ATHN-08`:
- **Loại bỏ Câu hỏi Bảo mật (*Security Questions*):** Các câu hỏi như *"Tên thú cưng đầu tiên?"* hay *"Trường tiểu học?"* có entropy cực thấp và dễ dàng tra cứu từ mạng xã hội (OSINT).
- **Thiết kế Token Khôi phục Mật khẩu An toàn:**
  - Sinh bằng bộ sinh số ngẫu nhiên mật mã an toàn (**CSPRNG**) với entropy tối thiểu $128\text{ bit}$ (khuyến nghị $256\text{ bit}$, tức 32 byte).
  - **Chỉ lưu hàm băm (`SHA-256`) của token trong cơ sở dữ liệu**, tuyệt đối không lưu bản rõ (nếu DB bị rò rỉ dạng chỉ đọc, kẻ tấn công không thể sử dụng các reset token đang còn hiệu lực).
  - Thời hạn sống cực ngắn ($10\text{–}15\text{ phút}$), **dùng một lần duy nhất (*single-use*)**, bị hủy ngay sau khi sử dụng hoặc khi có yêu cầu đặt lại mới hơn.
  - Ràng buộc với định danh người dùng cụ thể và **chống rò rỉ qua `Referer` Header**: đặt `Referrer-Policy: no-referrer` trên trang đặt lại mật khẩu, không nhúng tài nguyên bên thứ ba trên trang này, và ngay lập tức chuyển token từ URL sang phiên POST tạm rồi xóa khỏi lịch sử trình duyệt nếu cần.
- **Chống Tiêm nhiễm `Host` Header trong Email Khôi phục (*Password Reset Poisoning*):** Tuyệt đối không lấy giá trị `Host` hoặc `X-Forwarded-Host` từ yêu cầu HTTP đầu vào để ghép thành đường dẫn khôi phục trong email (`https://{req.headers['host']}/reset?token=...`). Tên miền gốc phải được lấy từ **biến cấu hình tĩnh tin cậy (`APP_CANONICAL_ORIGIN`)** phía máy chủ.
- **Hủy Phiên Toàn cục Sau Đổi Mật khẩu:** Ngay khi mật khẩu được thay đổi hoặc đặt lại thành công, hệ thống phải thu hồi toàn bộ phiên đăng nhập và refresh token hiện hữu trên mọi thiết bị khác, yêu cầu mật khẩu cũ (trong luồng tự đổi mật khẩu), và gửi thông báo cảnh báo tức thì qua kênh độc lập.

---

## 2.4. Phân tích Sai lầm Kiến trúc trong OAuth 2.0 & OpenID Connect (`WSTG-ATHZ-05`, `WSTG-ATHN-13`)

**OAuth 2.0 (RFC 6749)** là khung ủy quyền phân quyền (*delegated authorization*), còn **OpenID Connect (OIDC)** là lớp định danh (*identity layer*) xây dựng trực tiếp lên trên OAuth 2.0 để cho phép ứng dụng (*Relying Party — RP*) xác thực người dùng thông qua Nhà cung cấp Danh tính (*OpenID Provider — OP*). Chuẩn **RFC 9700 (OAuth 2.0 Security Best Current Practice)** và dự thảo **OAuth 2.1** đã tổng kết hàng thập kỷ bài học lỗ hổng thực tế để tái định hình kiến trúc an toàn cho hai giao thức này.

### Luồng Chuẩn An toàn: Authorization Code + PKCE + OIDC

```mermaid
sequenceDiagram
    participant UA as Trình duyệt (User-Agent)
    participant RP as Ứng dụng Client / RP
    participant OP as Authorization Server / OP

    Note over RP: 1. Sinh ngẫu nhiên CSPRNG:<br/>code_verifier, state, nonce<br/>code_challenge = BASE64URL(SHA256(code_verifier))<br/>Gắn chặt với phiên/cookie __Host- của UA
    RP->>UA: 302 Redirect tới /authorize<br/>(response_type=code, redirect_uri, state, nonce,<br/>code_challenge, code_challenge_method=S256)
    UA->>OP: Người dùng xác thực & cấp quyền tại OP
    OP->>UA: 302 Redirect tới redirect_uri chính xác<br/>(?code=AUTH_CODE&state=STATE&iss=OP_ISSUER)
    UA->>RP: Gửi callback kèm cookie phiên gốc
    Note over RP: 2. Xác minh:<br/>- Khớp state với phiên UA gốc<br/>- Khớp iss với OP đã khởi tạo (RFC 9207)
    RP->>OP: Back-channel POST /token<br/>(code, code_verifier, redirect_uri, client_auth)
    Note over OP: 3. Xác minh:<br/>- SHA256(code_verifier) == code_challenge<br/>- code dùng 1 lần, khớp redirect_uri & client_id
    OP-->>RP: Trả về access_token + id_token (JWT ký bởi OP)
    Note over RP: 4. Xác minh ID Token:<br/>- Chữ ký JWKS (allowlist alg)<br/>- iss, aud, exp, nonce, acr/auth_time<br/>- Định danh nội bộ theo cặp (iss, sub)
    RP->>UA: Tạo phiên nội bộ mới (Session Regeneration)
```

### Bảy Sai lầm Kiến trúc Phổ biến Nhất trong OAuth 2.0 / OIDC

#### 1. Sử dụng Luồng Lỗi thời (*Implicit Flow* và *ROPC*)
Theo RFC 9700 và OAuth 2.1, cả **Implicit Flow (`response_type=token`)** lẫn **Resource Owner Password Credentials (`grant_type=password`)** đều bị **khai tử hoàn toàn**:
- *Implicit Flow* trả trực tiếp `access_token` ngay trong phần fragment URL trình duyệt (`#access_token=...`), khiến token dễ rò rỉ qua lịch sử trình duyệt, tiện ích mở rộng, lỗi chuyển hướng mở và không có cơ chế kiểm chứng đầu nhận.
- *ROPC* ép người dùng nhập mật khẩu OP trực tiếp vào ứng dụng bên thứ ba, phá vỡ nguyên lý tách bạch bí mật, không tương thích với MFA/Passkeys và mở rộng bề mặt đánh cắp mật khẩu.
- **Giải pháp bắt buộc:** Sử dụng **Authorization Code Flow kết hợp PKCE** cho **mọi loại client** — cả Public Client (SPA, Mobile App) lẫn Confidential Client (Web Backend).

#### 2. Thiếu PKCE hoặc Dùng `code_challenge_method=plain`
**PKCE (RFC 7636)** ràng buộc chặt chẽ mã ủy quyền (`code`) với đúng thực thể client đã khởi tạo yêu cầu thông qua cam kết mật mã một chiều:

$$\text{code\_challenge} = \text{BASE64URL}\!\left(\text{SHA256}(\text{code\_verifier})\right)$$

Trong đó `code_verifier` là chuỗi ngẫu nhiên dài 43–128 ký tự có entropy tối thiểu $256\text{ bit}$. Ngay cả khi kẻ tấn công chặn được `authorization_code` trên kênh trình duyệt hoặc tiêm một `code` đánh cắp vào phiên của nạn nhân (*Authorization Code Injection*), yêu cầu đổi token tại `/token` vẫn thất bại vì thiếu `code_verifier` gốc. Lưu ý: **Authorization Server phải bắt buộc từ chối `plain` và chỉ chấp nhận `S256`**, đồng thời không cho phép bỏ qua bước kiểm tra PKCE nếu yêu cầu ban đầu không gửi `code_challenge`.

#### 3. Kiểm định `redirect_uri` Lỏng lẻo
Một trong những nguyên nhân gây chiếm đoạt tài khoản OAuth phổ biến nhất là Authorization Server kiểm tra `redirect_uri` bằng đối sánh tiền tố (*prefix match*), hậu tố (*suffix match* như `*.example.com`), hoặc biểu thức chính quy thiếu neo đầu/cuối. Chỉ cần tồn tại một điểm chuyển hướng mở (*Open Redirect*) trên cùng tên miền hoặc một tên miền phụ bị chiếm đoạt, `authorization_code` sẽ bị chuyển hướng ra máy chủ bên ngoài.
- **Quy tắc bất di bất dịch (RFC 9700 Mục 2.1):** Authorization Server phải thực hiện **so sánh chuỗi chính xác từng ký tự (*exact string matching*)** đối với danh sách `redirect_uri` đã đăng ký trước (ngoại trừ cổng động trên địa chỉ loopback `127.0.0.1` / `[::1]` cho ứng dụng desktop native theo RFC 8252). Tuyệt đối cấm ký tự đại diện (*wildcards*) trong `redirect_uri`.

#### 4. Thiếu Ràng buộc `state` và `nonce` với Trình duyệt Khởi tạo (*Login CSRF & Confused-Deputy Linking*)
Như WSTG-ATHN-13 chỉ ra, một sai lầm tinh vi là RP chỉ kiểm tra `state` tồn tại trong cơ sở dữ liệu toàn cục mà **không ràng buộc `state` (cùng `nonce` và `code_verifier`) vào chính phiên trình duyệt (`__Host-` HttpOnly cookie) đã bắt đầu giao dịch**. Hệ quả là kẻ tấn công có thể tự tạo một callback URL chứa `code` và `state` hợp lệ của chính tài khoản kẻ tấn công, rồi gửi liên kết đó cho nạn nhân. Khi nạn nhân nhấp vào:
- Trong luồng **Đăng nhập (*Login CSRF*)**: nạn nhân bị đăng nhập âm thầm vào tài khoản của kẻ tấn công.
- Trong luồng **Liên kết tài khoản (*Account Linking*)**: danh tính mạng xã hội của kẻ tấn công bị gắn thẳng vào tài khoản nội bộ đang đăng nhập của nạn nhân, dẫn đến chiếm đoạt toàn quyền tài khoản nạn nhân.
- **Phòng thủ:** Giá trị `state` và hàm băm của `nonce` phải được lưu trong phiên trình duyệt được bảo vệ bởi cookie `__Host-` + `HttpOnly` + `Secure` + `SameSite=Lax`, được xác minh khớp chính xác ở callback và hủy ngay sau một lần sử dụng.

#### 5. Bỏ qua Kiểm định Đầy đủ ID Token và Khớp `sub` với UserInfo (`WSTG-ATHN-13`)
Relying Party tuyệt đối không được tin tưởng một chuỗi ID Token chỉ vì nó nhận về từ phản hồi HTTP, mà phải xác minh trọn vẹn ma trận kiểm định theo OIDC Core 1.0:

| Trường / Kiểm chứng | Điều kiện Bắt buộc Phải Xác minh tại RP | Hậu quả Nếu Bỏ qua |
|---|---|---|
| Chữ ký & `alg` | Xác minh bằng khóa công khai từ `jwks_uri` tin cậy; chỉ chấp nhận thuật toán bất đối xứng đã ghim (`RS256`, `ES256`, `EdDSA`). | Giả mạo danh tính bất kỳ người dùng nào. |
| `iss` (Issuer) | Khớp chuỗi chính xác tuyệt đối với định danh OP đã cấu hình (không khác dấu `/` cuối hay hoa/thường). | Tấn công giả mạo OP hoặc trộn lẫn OP (*Mix-up*). |
| `aud` & `azp` | `aud` phải chứa đúng `client_id` của RP; nếu `aud` là mảng đa giá trị, `azp` (*Authorized Party*) phải bằng đúng `client_id`. | Tấn công tái sử dụng token phát hành cho ứng dụng khác (*Cross-App Token Substitution*). |
| `exp` | Thời điểm hiện tại phải nhỏ hơn `exp` (cho phép sai lệch đồng hồ tối đa 30–60 giây). | Tái sử dụng token đã hết hạn. |
| `nonce` | Phải khớp tuyệt đối với `nonce` gắn vào phiên trình duyệt đã khởi tạo yêu cầu đăng nhập. | Tấn công phát lại ID Token (*Replay Attack*). |
| `acr`, `amr`, `auth_time` | Khi RP yêu cầu xác thực tăng cường (`acr_values`) hoặc đăng nhập gần đây (`max_age`), phải kiểm tra `acr`/`amr` đạt chuẩn và `now - auth_time <= max_age`. | Vượt qua yêu cầu MFA hoặc bước xác thực lại khi giao dịch nhạy cảm. |
| Khớp `sub` ở UserInfo | Nếu RP gọi thêm `/userinfo`, phải xác nhận `userinfo.sub == id_token.sub`. | Hoán đổi dữ liệu hồ sơ người dùng. |

#### 6. Dùng Email Làm Khóa Chính Tài khoản Thay vì Cặp `(iss, sub)`
Trong OIDC Core, trường `email` chỉ là thuộc tính liên lạc có thể thay đổi, tái cấp phát hoặc chưa được xác minh — **tuyệt đối không phải khóa chính bất biến**. Sai lầm tự động hợp nhất tài khoản chỉ dựa trên `email` gây ra hai lỗ hổng nghiêm trọng:
- **Unverified Email Takeover:** Nếu OP cho phép đăng ký email chưa xác minh (`email_verified: false` hoặc thiếu trường này) mà RP vẫn tự động hợp nhất vào tài khoản có sẵn cùng email, kẻ tấn công chiếm đoạt tài khoản mà không cần sở hữu hộp thư.
- **Pre-Account Takeover & Cross-OP Collision:** Hai OP khác nhau có thể cùng phát hành một địa chỉ email; hoặc kẻ tấn công đăng ký trước tài khoản bằng email của nạn nhân trước khi nạn nhân dùng nút *"Sign in with Google/Microsoft"*.
- **Kiến trúc đúng:** Khóa định danh liên kết phải là cặp bất biến **`(iss, sub)`**. Chỉ cho phép liên kết vào một tài khoản nội bộ hiện hữu khi (a) `email_verified === true` từ OP tin cậy, VÀ (b) người dùng đã xác thực vào tài khoản nội bộ gốc và xác nhận tường minh thao tác liên kết.

#### 7. Tấn công Trộn lẫn Nhà cung cấp (*OAuth Mix-Up Attack* — RFC 9207)
Khi một RP hỗ trợ đăng nhập bằng nhiều OP khác nhau (hoặc hỗ trợ đăng ký động), nếu một OP độc hại hoặc bị xâm phạm đánh lừa RP chuyển hướng callback mang `code` của OP tốt sang phiên đang chờ của OP xấu, RP có thể gửi nhầm `code` của OP tốt tới `token_endpoint` của OP xấu.
- **Khắc phục theo RFC 9207:** RP sử dụng **một `redirect_uri` riêng biệt cho từng OP** (ví dụ `/oauth/callback/google`, `/oauth/callback/okta`) VÀ xác minh tham số `iss` trả về trong phản hồi ủy quyền khớp chính xác với OP đã lưu trong phiên khởi tạo.

---

## 2.5. WebAuthn / FIDO2 Passkeys — Kiến trúc Xác thực Chống Phishing (`WSTG-ATHN-12`)

Mật khẩu kết hợp OTP (SMS hoặc TOTP 6 chữ số) vẫn dễ dàng bị vượt qua bởi kỹ thuật **Reverse-Proxy Phishing (Adversary-in-the-Middle — AitM)**: trang giả mạo chuyển tiếp trực tiếp mật khẩu và mã OTP thời gian thực tới máy chủ thật để chiếm đoạt cookie phiên. **WebAuthn (W3C Level 3)** và **FIDO2 Passkeys** giải quyết tận gốc bài toán này bằng **mật mã khóa công khai ràng buộc chặt vào nguồn gốc tên miền (*Origin-Bound Public-Key Cryptography*)**.

### Cơ chế Mật mã Ràng buộc Tên miền của WebAuthn

Trong WebAuthn, khóa bí mật (*private key*) được tạo ngay trong bộ xác thực (*authenticator* — có thể là khóa cứng FIDO2, bộ xử lý bảo mật TPM/Secure Enclave trên thiết bị, hoặc kho khóa Passkey đồng bộ mã hóa đầu-cuối) và **không bao giờ rời khỏi bộ xác thực hay gửi qua mạng**.

1. **Nghi thức Đăng ký (*Registration Ceremony* — `navigator.credentials.create()`):**
   - Máy chủ (*Relying Party — RP*) gửi một chuỗi `challenge` ngẫu nhiên tối thiểu $128\text{ bit}$, `rp.id` (tên miền ứng dụng, ví dụ `app.example.com`) và `user.id` (một định danh nhị phân mờ *opaque byte handle*, tuyệt đối không chứa email hay dữ liệu cá nhân PII).
   - Trình duyệt xác nhận nguồn gốc trang đang mở (*Origin*, ví dụ `https://app.example.com`) hợp lệ với `rp.id`, tạo cấu trúc `clientDataJSON` chứa `{ type: "webauthn.create", challenge, origin }` rồi chuyển `SHA256(clientDataJSON)` xuống authenticator.
   - Authenticator sinh cặp khóa bất đối xứng mới (thường là `ES256` / P-256 hoặc `EdDSA` / Ed25519), gắn chặt với `rpIdHash = SHA256(rp.id)`, rồi trả về `attestationObject` chứa khóa công khai và `credentialId`. Máy chủ xác minh đầy đủ rồi lưu `(credentialId, publicKey, userHandle, signCount, backupFlags)`.

2. **Nghi thức Xác thực (*Authentication Ceremony* — `navigator.credentials.get()`):**
   - Máy chủ gửi `challenge` mới cho mỗi phiên đăng nhập.
   - Trình duyệt tạo `clientDataJSON` với `origin` **do chính trình duyệt xác nhận từ thanh địa chỉ thật** — trang phishing `https://app-example.evil` không thể giả mạo `origin` là `https://app.example.com`.
   - Authenticator kiểm tra xem mình có sở hữu khóa cho `rp.id` đó không; nếu có và người dùng hoàn tất xác minh sinh trắc học/PIN (*User Verification*), authenticator tính chữ ký số trên cặp nối:

$$\sigma = \text{Sign}_{sk}\!\Big(\,\text{authenticatorData} \;\|\; \text{SHA256}(\text{clientDataJSON})\,\Big)$$

   - Do đó, ngay cả khi người dùng bị lừa truy cập trang proxy giả mạo, trình duyệt sẽ đưa `origin = "https://app-example.evil"` vào `clientDataJSON` và `rpIdHash` sai lệch — chữ ký tạo ra (nếu có) sẽ bị máy chủ thật từ chối ngay lập tức.

### Ma trận Kiểm thử Phòng thủ WebAuthn tại Relying Party (`WSTG-ATHN-12`)

Bản thân mật mã học của WebAuthn rất vững chắc; do đó, như WSTG-ATHN-12 chỉ rõ, **mọi lỗ hổng WebAuthn thực tế đều nằm ở sai sót xác minh tại máy chủ RP và ở các luồng phụ trợ xung quanh Passkeys**:

| Hạng mục Kiểm thử | Lỗ hổng Triển khai Thường gặp | Yêu cầu Xác minh Bắt buộc phía RP |
|---|---|---|
| **Xử lý `challenge`** | Sinh `challenge` ở client, tái sử dụng nhiều lần, không có thời hạn hết hiệu lực hoặc không ràng buộc với phiên khởi tạo. | Sinh `challenge` từ CSPRNG ($\ge 16\text{ byte}$) ở server, ràng buộc vào phiên hiện tại, đặt TTL ngắn (2–5 phút) và **xóa ngay sau lần sử dụng đầu tiên** (dù thành công hay thất bại). |
| **Xác minh `origin`, `type` và `rpIdHash`** | Chỉ xác minh chữ ký mật mã mà quên so sánh `clientDataJSON.origin`, `clientDataJSON.type` (`webauthn.create` vs `webauthn.get`) và 32 byte đầu `rpIdHash` của `authenticatorData`. | Kiểm tra chính xác tuyệt đối `type`, `origin` khớp danh sách nguồn gốc cho phép, và `rpIdHash == SHA256(expected_rpId)` trong **cả hai nghi thức** đăng ký lẫn đăng nhập. |
| **Cờ `UP`, `UV`, `BE`, `BS` trong `authenticatorData`** | Cấu hình `userVerification: "preferred"` hoặc `"required"` lúc gửi challenge nhưng phía server quên kiểm tra bit `UV` (*User Verified*) trong `authenticatorData.flags`. | Kiểm tra bắt buộc bit `UP` (*User Present*, bit 0) luôn bằng 1; đối với thao tác đăng nhập không mật khẩu (*passwordless*) hoặc giao dịch tài chính, bắt buộc kiểm tra bit `UV` (bit 2) bằng 1. Theo dõi cặp cờ `BE` (*Backup Eligibility*, bit 3) và `BS` (*Backup State*, bit 4) nếu chính sách doanh nghiệp phân biệt khóa cứng gắn thiết bị (*device-bound*) với Passkey đồng bộ đám mây (*synced*). |
| **Bộ đếm Chữ ký (`signCount`)** | Hoặc bỏ qua hoàn toàn `signCount`, hoặc từ chối cứng mọi Passkey đồng bộ có `signCount == 0`. | Nếu cả giá trị lưu trữ và giá trị mới đều bằng `0` (hành vi hợp lệ chuẩn của Passkey đồng bộ): cho phép bình thường. Nếu một trong hai khác `0` và `reported_count <= stored_count`: ghi nhận đây là **tín hiệu nghi vấn nhân bản khóa** (*cloning signal* — lưu ý có thể do race condition hoặc lỗi phần cứng), thực hiện ghi log cảnh báo và kích hoạt xác minh bổ sung thay vì chỉ im lặng bỏ qua. |
| **Khớp `credentialId` & `userHandle`** | Trong đăng nhập tự động điền (*Conditional Mediation / Discoverable Credentials* với `allowCredentials` rỗng), máy chủ chỉ tin vào `userHandle` mà không đối chiếu `credentialId` có thực sự thuộc tài khoản đó hay không. | Tra cứu bản ghi credential trực tiếp bằng `credentialId`, sau đó đối chiếu chéo `credential.user_id == assertion.userHandle`; cấm tuyệt đối đăng ký trùng một `credentialId` cho hai tài khoản khác nhau (kiểm tra phía server, không dựa vào `excludeCredentials` phía client). |
| **Cross-Origin Iframes & Related Origins** | Chấp nhận `clientDataJSON.crossOrigin == true` một cách không chủ đích, hoặc khai báo tệp `https://<rp-id>/.well-known/webauthn` (Related Origin Requests) chứa tên miền không thuộc quyền kiểm soát tuyệt đối của tổ chức. | Từ chối mặc định mọi yêu cầu có `crossOrigin: true` trừ khi kiến trúc nhúng được phê duyệt tường minh; kiểm soát chặt danh sách trong `/.well-known/webauthn` và header `Permissions-Policy: publickey-credentials-get=(self)`. |
| **Attestation & AAGUID** | Lọc model khóa bảo mật doanh nghiệp bằng AAGUID trong khi để `attestation: "none"` (khiến AAGUID không được ký chứng thực và dễ bị sửa đổi). | Nếu chính sách bắt buộc dùng phần cứng đạt chuẩn (ví dụ YubiKey FIPS cho tài khoản quản trị), phải yêu cầu `attestation: "direct"` hoặc `"enterprise"` và xác minh chuỗi chứng chỉ đối chiếu với **FIDO Metadata Service (MDS)**. |
| **Tương đương Bảo mật ở Kênh Dự phòng (*Fallback & Recovery Parity*)** | Cho phép tài khoản đã bật Passkey vẫn đăng nhập hạ cấp dễ dàng bằng mật khẩu yếu hoặc khôi phục tài khoản chỉ qua một liên kết email không có kiểm chứng bổ sung. | Một Passkey chỉ mạnh bằng **lối vào yếu nhất còn mở** trên cùng tài khoản. Phải cho phép vô hiệu hóa đăng nhập bằng mật khẩu/SMS sau khi kích hoạt Passkey; yêu cầu xác thực gần đây (*re-authentication*) khi thêm/xóa Passkey; gửi cảnh báo tức thì; và giới hạn quyền (như tạm khóa rút tiền/thay đổi bảo mật trong 24–48 giờ) nếu tài khoản vừa khôi phục qua kênh yếu hơn. |

:::concept Giải nghĩa Kỹ thuật: Vì sao `allowCredentials` Có thể Gây Lộ Tài khoản trong WebAuthn?
Trong luồng đăng nhập truyền thống (nhập email trước $\rightarrow$ nhấn Tiếp tục $\rightarrow$ trình duyệt bật hộp thoại Passkey), máy chủ thường trả về danh sách `allowCredentials` chứa các `credentialId` của người dùng đó. Nếu máy chủ trả về mảng `allowCredentials` có phần tử cho tài khoản tồn tại nhưng trả về mảng rỗng (hoặc lỗi) cho tài khoản không tồn tại, kẻ tấn công có thể lập tức thực hiện **Account Enumeration** để biết tài khoản nào tồn tại và tài khoản nào đã bật Passkey.
**Giải pháp kiến trúc:**
1. Ưu tiên mô hình **Discoverable Credentials (Resident Keys)** với **Conditional UI (`mediation: "conditional"`)**: trình duyệt tự gợi ý Passkey đã lưu ngay khi người dùng nhấp vào ô tên đăng nhập mà không cần gửi yêu cầu tra cứu tài khoản lên máy chủ trước.
2. Nếu bắt buộc dùng luồng hai bước (*identifier-first*), với tài khoản không tồn tại hoặc chưa có Passkey, máy chủ nên sinh một `credentialId` giả mang tính tất định theo HMAC bí mật (`HMAC(server_key, normalized_email)`) hoặc giữ luồng giao diện giống hệt nhau để triệt tiêu tín hiệu liệt kê.
:::

---

## 2.6. Góc nhìn Hiện đại Năm 2026 về Định danh và Xác thực

:::modern2026 Đánh giá năm 2026: Passkeys Phổ cập, OAuth 2.1, DPoP & Shared Signals (CAEP/RISC) | status=evolved
Hệ sinh thái định danh và xác thực đã bước qua điểm ngoặt quan trọng trong giai đoạn 2025–2026, biến nhiều thực hành trước đây vốn là "nâng cao" thành chuẩn mực phòng thủ tối thiểu:

1. **Passkeys & Phishing-Resistant MFA trở thành mặc định:** Dưới tác động của khung chuẩn NIST SP 800-63B-4 (AAL2/AAL3 yêu cầu xác thực kháng phishing) và sự hỗ trợ đồng nhất của **WebAuthn Level 3** (bao gồm **Synced Passkeys**, **Cross-Device Authentication qua giao thức CTAP2 Hybrid/QR+BLE**, **Related Origin Requests** và chuẩn xuất/nhập Passkey an toàn **FIDO Credential Exchange Protocol — CXP**), các tổ chức tài chính, SaaS B2B và hệ thống quản trị nội bộ đang loại bỏ dần SMS OTP và mật khẩu thuần khỏi đường dẫn đăng nhập mặc định.
2. **OAuth 2.1 và Sender-Constrained Tokens (DPoP — RFC 9449 / mTLS — RFC 8705):** Chuẩn **OAuth 2.1** hợp nhất RFC 9700 đã chính thức loại bỏ Implicit và ROPC, đồng thời bắt buộc PKCE cho mọi luồng Authorization Code. Đặc biệt, để chống đánh cắp *bearer token* trên thiết bị đầu cuối hoặc qua XSS, kiến trúc 2026 kết hợp **DPoP (Demonstrating Proof-of-Possession)** — gắn chặt `access_token` và `refresh_token` với một cặp khóa bất đối xứng không thể xuất khỏi trình duyệt (IndexedDB `CryptoKey` đặt `extractable: false`), khiến token bị đánh cắp trở nên vô giá trị trên máy của kẻ tấn công.
3. **BFF Pattern (Backend-for-Frontend) cho SPA:** Thay vì lưu OAuth Access Token/Refresh Token trong `localStorage` hay bộ nhớ JavaScript của ứng dụng SPA, chuẩn mực IETF *OAuth 2.0 for Browser-Based Applications* ưu tiên mô hình **BFF**: máy chủ biên tin cậy giữ toàn bộ bí mật OAuth/OIDC và thực hiện trao đổi token ở *back-channel*, chỉ giao tiếp với trình duyệt thông qua cookie phiên `__Host-` `HttpOnly; Secure; SameSite=Lax`.
4. **Phản ứng Liên tục qua Shared Signals Framework (SSF / CAEP / RISC):** Thay vì chờ token hết hạn mới phát hiện xâm phạm, các nhà cung cấp danh tính (Okta, Entra ID, Google Workspace) và ứng dụng doanh nghiệp áp dụng giao thức **OpenID Shared Signals / CAEP** (*Continuous Access Evaluation Protocol*) để phát sự kiện thu hồi phiên tức thì theo thời gian thực ngay khi phát hiện thay đổi rủi ro thiết bị, thay đổi mật khẩu hoặc vô hiệu hóa nhân sự.
:::

---

## 2.7. Danh mục Kiểm chứng Phòng thủ Chương 2

- [ ] **Chống liệt kê tài khoản đẳng thời (`WSTG-IDNT-04`):** Đăng nhập, đăng ký, khôi phục mật khẩu và tra cứu Passkey trả về thông điệp, mã HTTP và thời gian phản hồi đồng nhất; áp dụng chuẩn hóa Unicode nhất quán (NFC/NFKC + case-folding).
- [ ] **Lưu trữ mật khẩu kháng GPU (`WSTG-ATHN`):** Dùng `Argon2id` với salt CSPRNG $\ge 128\text{ bit}$ cho mỗi người dùng, cân chỉnh $(m, t, p)$ hợp lý, bảo vệ bổ sung bằng pepper trong KMS/HSM; sàng lọc mật khẩu rò rỉ theo chuẩn NIST SP 800-63B-4.
- [ ] **Chống tự động hóa & bảo vệ kênh phụ (`WSTG-ATHN-02`, `08`, `09`):** Rate limiting đa chiều áp dụng đồng nhất trên Web, Mobile API và GraphQL; token đặt lại mật khẩu CSPRNG $\ge 128\text{ bit}$, băm trước khi lưu DB, sống ngắn, dùng 1 lần, không lấy `Host` từ header yêu cầu; hủy toàn bộ phiên sau đổi mật khẩu.
- [ ] **An toàn OAuth 2.0 & OIDC (`WSTG-ATHZ-05`, `WSTG-ATHN-13`):** Loại bỏ Implicit/ROPC; bắt buộc PKCE `S256`; so khớp `redirect_uri` chính xác từng ký tự; ràng buộc `state`/`nonce` vào phiên trình duyệt gốc; xác minh đầy đủ `iss`, `aud`, `azp`, `exp`, `nonce`, `acr`/`auth_time`; định danh tài khoản theo `(iss, sub)` và không tự hợp nhất email chưa xác minh; áp dụng phòng thủ mix-up RFC 9207.
- [ ] **An toàn WebAuthn / Passkeys (`WSTG-ATHN-12`):** Xác minh đầy đủ `challenge` một lần, `origin`, `type`, `rpIdHash`, cờ `UP`/`UV`, khớp chéo `credentialId`–`userHandle`, xử lý đúng `signCount`, kiểm soát `/.well-known/webauthn`, và đảm bảo kênh fallback/recovery không làm suy yếu mức bảo mật của Passkey.
