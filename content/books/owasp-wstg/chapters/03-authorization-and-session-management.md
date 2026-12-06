# Chương 3: Kiểm thử Phân quyền (IDOR/BOLA), Quản lý Phiên, JWT & CSRF (ATHZ & SESS)

## 3.1. Kiến trúc Kiểm soát Truy cập & Kiểm thử Phân quyền (`WSTG-ATHZ-01` .. `04`)

Nếu xác thực (*Authentication*) trả lời câu hỏi *"Bạn là ai?"*, thì phân quyền (*Authorization*) trả lời câu hỏi quyết định hơn nhiều: *"Với danh tính hiện tại, bạn có được phép thực hiện hành động $A$ trên đối tượng tài nguyên $O$ trong ngữ cảnh $C$ hay không?"* Trong thực tiễn AppSec, **Broken Access Control** liên tục giữ vị trí số 1 trong OWASP Top 10 bởi lẽ các công cụ quét tự động (SAST/DAST) gần như không thể tự suy diễn chính sách nghiệp vụ phức tạp của từng ứng dụng.

Phân nhóm `WSTG-ATHZ` hệ thống hóa công tác kiểm thử phân quyền thành bốn nhóm rủi ro kiến trúc trọng yếu (ngoài `WSTG-ATHZ-05` về OAuth đã phân tích ở Chương 2):

| Mã WSTG | Tên Hạng mục Kiểm thử | Bản chất Lỗ hổng Kiến trúc |
|---|---|---|
| `WSTG-ATHZ-01` | Duyệt Thư mục & Bao hàm Tệp (*Directory Traversal / Path Traversal*) | Thiếu chuẩn hóa đường dẫn và thiếu cô lập ranh giới thư mục gốc, cho phép đầu vào người dùng trỏ ra ngoài không gian tệp được cấp phép. |
| `WSTG-ATHZ-02` | Vượt qua Lược đồ Phân quyền (*Bypassing Authorization Schema*) | Các điểm cuối nhạy cảm, hàm quản trị hoặc bước trung gian trong quy trình nhiều bước (*multi-step workflow*) thiếu bộ lọc kiểm tra quyền nhất quán (**BFLA** — *Broken Function Level Authorization*). |
| `WSTG-ATHZ-03` | Leo thang Đặc quyền (*Privilege Escalation*) | Người dùng có vai trò thấp thực hiện được thao tác của vai trò cao hơn (leo thang dọc — *Vertical*), hoặc thao tác lên dữ liệu của người dùng/tổ chức cùng cấp khác (leo thang ngang — *Horizontal*). |
| `WSTG-ATHZ-04` | Tham chiếu Đối tượng Trực tiếp Không An toàn (**IDOR / BOLA**) | Ứng dụng sử dụng trực tiếp định danh đối tượng do client truyền vào (như `invoice_id`, `account_id`, `file_uuid`) để truy vấn dữ liệu mà không xác minh mối quan hệ sở hữu (*object-level ownership*). |

### 1. Giải phẫu BOLA/IDOR và Leo thang Đặc quyền Dọc (BFLA)

Trong hệ thống phân loại hiện đại kết nối giữa OWASP WSTG và OWASP API Security Top 10, lỗ hổng kiểm soát truy cập được tách rạch ròi theo hai trục trực giao:

- **BOLA (*Broken Object Level Authorization* — hay IDOR, `WSTG-ATHZ-04`):** Kiểm tra quyền ở cấp độ **từng bản ghi dữ liệu**. Ví dụ, hai người dùng Alice và Bob đều có cùng vai trò `customer` và đều có quyền gọi điểm cuối `GET /api/v2/invoices/{invoice_id}`. Lỗ hổng xảy ra khi backend chỉ kiểm tra *"người dùng đã đăng nhập và có vai trò `customer`"* nhưng lại bỏ quên bước kiểm tra *"hóa đơn `{invoice_id}` có thực sự thuộc quyền sở hữu của `current_user.id` (hoặc `current_user.tenant_id`) hay không"*.
  - **Cảnh báo về ngộ nhận UUID:** Việc thay đổi khóa chính tăng dần (`1001`, `1002`) sang `UUIDv4` ngẫu nhiên 122 bit **chỉ tăng độ khó đoán định danh chứ hoàn toàn KHÔNG khắc phục được BOLA/IDOR**. UUID vẫn có thể rò rỉ qua URL chia sẻ, nhật ký truy cập, phản hồi API danh sách liên quan, hoặc header `Referer`. Lớp kiểm soát bắt buộc duy nhất là **xác minh quyền sở hữu phía máy chủ trên mọi truy vấn đọc/ghi/xóa**.
- **BFLA (*Broken Function Level Authorization* — `WSTG-ATHZ-02`, `03`):** Kiểm tra quyền ở cấp độ **chức năng / hành động**. Lỗ hổng thường phát sinh khi:
  - Giao diện frontend ẩn nút quản trị, nhưng API backend tương ứng (`POST /api/v2/admin/export-users`) chỉ kiểm tra *đã đăng nhập* mà thiếu middleware kiểm tra vai trò `admin`.
  - Lệch pha kiểm soát theo phương thức HTTP: đường dẫn `/api/v2/users/{id}` kiểm tra chặt với `DELETE` nhưng lại bỏ sót kiểm tra trên `PATCH` hoặc `PUT`.
  - Bỏ qua bước kiểm tra trong quy trình nhiều bước (*Forced Browsing*): bước 1 kiểm tra quyền và bước 2 thực thi hành động, nhưng bước 2 không tái kiểm tra quyền sở hữu/vai trò.

### Kiến trúc Thực thi Phân quyền Tập trung (PEP / PDP & Row-Level Security)

Để loại bỏ tình trạng lập trình viên "quên" viết câu lệnh `if (resource.ownerId !== user.id)` rải rác ở hàng trăm controller, kiến trúc phòng thủ chuẩn áp dụng đồng thời ba tầng bảo vệ:

```mermaid
flowchart TB
    Req["Yêu cầu HTTP đã Xác thực\n(Subject: user_id, tenant_id, roles)"] --> PEP["Tầng 1: Policy Enforcement Point (PEP)\nMiddleware / API Gateway — Default-Deny"]
    PEP --> PDP["Tầng 2: Policy Decision Point (PDP)\nRBAC · ABAC · ReBAC Engine\n(OPA / Zanzibar / Centralized Guard)"]
    PDP -->|"Deny"| E403["403 Forbidden\n(Ghi Audit Log)"]
    PDP -->|"Allow Function"| Repo["Tầng 3: Data Access Layer\nTenant/Owner-Scoped Query + DB RLS"]
    Repo --> DB[("Cơ sở dữ liệu\nRow-Level Security Policy")]
```

1. **Từ chối Mặc định (*Default-Deny*) tại Policy Enforcement Point (PEP):** Mọi tuyến đường (*route*) mới tạo ra mặc định bị chặn truy cập trừ khi lập trình viên khai báo tường minh chính sách quyền bắt buộc (*declarative authorization annotation*). Kiểm thử tự động trong CI xác nhận không có endpoint nào bị "trần" (*unannotated*).
2. **Mô hình Phân quyền Hiện đại (RBAC + ABAC + ReBAC):**
   - **RBAC** (*Role-Based Access Control*) kiểm soát tốt theo nhóm vai trò tĩnh (`admin`, `editor`, `viewer`).
   - **ABAC** (*Attribute-Based Access Control*) đánh giá thuộc tính động của chủ thể, đối tượng và môi trường (ví dụ: chỉ cho phép duyệt giao dịch khi `user.department == doc.department && request.mfa_verified == true`).
   - **ReBAC** (*Relationship-Based Access Control*, theo mô hình Google Zanzibar / OpenFGA / SpiceDB) biểu diễn quyền dưới dạng đồ thị quan hệ (`user:alice -> editor -> folder:Q4 -> parent -> doc:99`), giải quyết triệt để bài toán phân quyền đa tầng trên hệ thống SaaS đa khách hàng (*multi-tenant*).
3. **Cô lập Cấp Dữ liệu bằng Truy vấn Ràng buộc Chủ sở hữu & PostgreSQL Row-Level Security (RLS):**
   Thay vì nạp đối tượng rồi mới kiểm tra sau (dễ sót ở các nhánh lỗi hoặc câu truy vấn tổng hợp), ràng buộc quyền sở hữu trực tiếp vào vị từ truy vấn và lớp cơ sở dữ liệu:

```sql
-- Tầng phòng thủ chiều sâu tại PostgreSQL: Row-Level Security (RLS)
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_and_owner_isolation ON invoices
    USING (
        tenant_id = current_setting('app.current_tenant_id', true)::uuid
        AND (
            owner_id = current_setting('app.current_user_id', true)::uuid
            OR current_setting('app.current_role', true) = 'tenant_billing_admin'
        )
    );
```

### 2. Kiến trúc Phòng chống Path Traversal (`WSTG-ATHZ-01`)

Lỗ hổng **Path Traversal** xảy ra khi đầu vào không tin cậy được nối trực tiếp vào đường dẫn hệ thống tệp, cho phép vượt ra khỏi thư mục lưu trữ chỉ định. Việc chỉ dùng bộ lọc chuỗi kiểu `replace("../", "")` là **hoàn toàn thất bại** vì dễ bị vượt qua bằng chuỗi lồng nhau, mã hóa phần trăm nhiều lớp (*double URL encoding*), dấu phân cách chéo ngược trên Windows (`\`), ký tự null-byte trong hệ thống cũ hoặc liên kết tượng trưng (*symlinks*).

**Hai tầng khắc phục triệt để:**
1. **Ánh xạ Tham chiếu Gián tiếp (*Indirect Reference Map* — Ưu tiên hàng đầu):** Không bao giờ nhận tên tệp hay đường dẫn từ người dùng để truy xuất hệ thống tệp. Gán mỗi tệp một mã định danh mờ (UUID) lưu trong bảng `attachments(id, owner_id, storage_key, mime_type)`; máy chủ kiểm tra quyền sở hữu trong DB rồi đọc tệp từ `storage_key` nội bộ (hoặc Object Storage riêng tư).
2. **Chuẩn hóa Đường dẫn Tuyệt đối & So sánh Biên Thư mục (*Canonicalization + Containment Check*):** Khi bắt buộc phải làm việc với hệ thống tệp cục bộ, luôn giải phân giải đường dẫn thực tế (*canonical real path* — tự động giải quyết mọi phân đoạn `.`, `..` và symlink) rồi kiểm tra tính bao hàm bằng API đường dẫn có nhận thức dấu phân cách thư mục (tránh lỗi tiền tố chuỗi như `/srv/uploads_secret` vẫn bắt đầu bằng `/srv/uploads`):

```python
from pathlib import Path

BASE_UPLOAD_DIR = Path("/srv/app/uploads").resolve(strict=True)

def resolve_safe_file(untrusted_filename: str) -> Path:
    # Chỉ chấp nhận tên tệp thuần, loại bỏ mọi thành phần thư mục ngay từ đầu
    if Path(untrusted_filename).name != untrusted_filename:
        raise ValueError("Tên tệp không được chứa thành phần đường dẫn")

    candidate = (BASE_UPLOAD_DIR / untrusted_filename).resolve()

    # is_relative_to() kiểm tra ranh giới thư mục chính xác (khắc phục bẫy prefix string)
    if not candidate.is_relative_to(BASE_UPLOAD_DIR):
        raise PermissionError("Đường dẫn vượt ra ngoài thư mục cho phép")
    if candidate == BASE_UPLOAD_DIR or not candidate.is_file():
        raise FileNotFoundError("Tệp không hợp lệ")
    return candidate
```

---

## 3.2. Kiến trúc Quản lý Phiên và Bảo mật Cookie (`WSTG-SESS-01` .. `04`, `06` .. `09`, `11`)

Vì HTTP là giao thức phi trạng thái (*stateless*), **Cơ chế Quản lý Phiên (*Session Management*)** đóng vai trò cầu nối duy trì danh tính đã xác thực xuyên suốt chuỗi yêu cầu liên tiếp. Ngay cả một hệ thống xác thực bằng Passkeys tối tân cũng trở nên vô nghĩa nếu mã định danh phiên (*Session ID*) có thể bị dự đoán, cố định, đánh cắp hoặc không được hủy đúng cách.

### Các Yêu cầu Bắt buộc cho Vòng đời Phiên An toàn

| Giai đoạn / Hạng mục WSTG | Sai lầm Kiến trúc Phổ biến | Tiêu chuẩn Thiết kế Phòng thủ |
|---|---|---|
| **Sinh Session ID (`WSTG-SESS-01`)** | Dùng giá trị tăng dần, timestamp, hàm băm của username, hoặc `Math.random()` không an toàn mật mã. | Sinh bằng CSPRNG với entropy tối thiểu **$128\text{ bit}$** (khuyến nghị $256\text{ bit}$). Giá trị Session ID phải hoàn toàn **mờ (*opaque*)**, không chứa dữ liệu người dùng hay vai trò bên trong. |
| **Chống Cố định Phiên (`WSTG-SESS-03` — Session Fixation)** | Giữ nguyên cùng một `session_id` từ trước khi đăng nhập sang sau khi đăng nhập thành công, hoặc chấp nhận `session_id` truyền qua tham số URL (`?JSESSIONID=...`). | **Tái sinh bắt buộc (*Session ID Regeneration*)** ngay khi có bất kỳ thay đổi mức đặc quyền nào (đăng nhập, xác thực MFA, chuyển vai trò quản trị) đồng thời hủy ngay phiên cũ trên máy chủ. Tuyệt đối chỉ nhận Session ID qua Cookie/Header, cấm truyền qua URL (`WSTG-SESS-04`). |
| **Chống Nhiễu loạn Phiên (`WSTG-SESS-08` — Session Puzzling)** | Lưu chung biến phiên (như `session["user_id"]`) giữa các luồng chưa hoàn tất xác thực (đặt lại mật khẩu, đang chờ bước MFA thứ 2) và phiên đã xác thực đầy đủ. | Phân tách rạch ròi không gian trạng thái: lưu cờ xác nhận rõ ràng (`auth_state = "MFA_PENDING"` vs `"AUTHENTICATED"`), hoặc dùng đối tượng phiên tách biệt cho từng giai đoạn tiền xác thực. |
| **Thời hạn Phiên (`WSTG-SESS-07` — Session Timeout)** | Phiên sống vô hạn hoặc chỉ kiểm tra hết hạn ở thuộc tính `Expires` phía trình duyệt mà không kiểm tra thời gian hết hạn tại máy chủ. | Áp dụng đồng thời hai mốc thời gian thực thi phía **server**: **Idle Timeout** (thời gian nhàn rỗi, ví dụ 15–30 phút cho ứng dụng nhạy cảm) và **Absolute Timeout** (thời hạn tối đa bất kể có hoạt động hay không, ví dụ 8–24 giờ). |
| **Đăng xuất & Phiên Đồng thời (`WSTG-SESS-06`, `11`)** | Nút Đăng xuất chỉ xóa cookie ở trình duyệt mà không xóa bản ghi phiên trong Redis/DB; người dùng không thể xem hoặc thu hồi các thiết bị đang đăng nhập khác. | Endpoint đăng xuất phải là yêu cầu thay đổi trạng thái có chống CSRF (`POST`), xóa tức thì bản ghi phiên phía server, đặt cookie hết hạn và gửi header `Clear-Site-Data: "cookies", "storage"`. Cung cấp bảng quản lý phiên hoạt động (*Active Sessions*) cho phép thu hồi từ xa. |

### Giải phẫu Toàn diện Thuộc tính và Tiền tố Cookie (`WSTG-SESS-02`)

Cookie vẫn là phương tiện lưu trữ phiên an toàn nhất trên trình duyệt web khi và chỉ khi được cấu hình đúng toàn bộ thuộc tính bảo vệ và tiền tố chuẩn RFC 6265bis:

```http
Set-Cookie: __Host-sid=<256bit_opaque_token>; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=28800
```

1. **`Secure`:** Chỉ gửi cookie qua kết nối được mã hóa TLS (`HTTPS`), ngăn rò rỉ bản rõ trên mạng không tin cậy.
2. **`HttpOnly`:** Chặn tuyệt đối quyền truy cập từ mã JavaScript (`document.cookie`), giảm thiểu mạnh hậu quả đánh cắp phiên khi phát sinh lỗ hổng XSS (lưu ý: `HttpOnly` không chặn hoàn toàn tác động của XSS vì mã độc vẫn có thể gọi API thay mặt người dùng trong cùng nguồn gốc, nhưng ngăn kẻ tấn công trích xuất token mang đi dùng vĩnh viễn từ xa).
3. **`Domain` (Bỏ trống — *Host-Only Cookie*):** Nếu **không** đặt thuộc tính `Domain`, trình duyệt chỉ gửi cookie cho đúng hostname đã phát hành (ví dụ `app.example.com`) mà **không** gửi sang các tên miền phụ anh em (`blog.example.com`, `legacy.example.com`). Ngược lại, đặt `Domain=example.com` sẽ làm rò rỉ phiên tới mọi tên miền phụ, khuếch đại nghiêm trọng rủi ro nếu có một tên miền phụ bị XSS hoặc Subdomain Takeover.
4. **`Path`:** Chỉ quyết định phạm vi gửi yêu cầu, **KHÔNG phải cơ chế cách ly bảo mật** theo cảnh báo tường minh của RFC 6265 Mục 4.1.2.4 (hai đường dẫn khác nhau trên cùng một *Origin* vẫn chia sẻ cùng không gian DOM nếu một trang nhúng trang kia vào `<iframe>`). Các ứng dụng cần cách ly phiên bắt buộc phải chạy trên các *hostname* riêng biệt.
5. **Tiền tố `__Host-` và `__Secure-` (Cookie Prefixes):**
   - Tiền tố **`__Host-`** là chuẩn vàng phòng chống **Cookie Tossing** (kẻ tấn công kiểm soát một tên miền phụ hoặc kênh HTTP không mã hóa rồi gieo cookie trùng tên ghi đè cookie phiên của ứng dụng chính). Trình duyệt sẽ **từ chối lưu** bất kỳ cookie nào mang tên bắt đầu bằng `__Host-` trừ khi nó thỏa mãn đồng thời cả 3 điều kiện cứng: (a) phải có `Secure` và được gửi qua HTTPS, (b) phải có `Path=/`, và (c) **tuyệt đối không có thuộc tính `Domain`** (ép buộc *host-only*).
   - Tiền tố **`__Secure-`** chỉ yêu cầu `Secure` qua HTTPS (dùng khi bắt buộc phải chia sẻ cookie với tên miền phụ có chủ đích).
6. **`SameSite` (`Strict` / `Lax` / `None`) và `Partitioned` (CHIPS):**
   - `SameSite=Strict`: Không gửi cookie trên mọi yêu cầu liên trang (*cross-site*), kể cả khi người dùng nhấp liên kết điều hướng cấp cao nhất từ email hoặc trang ngoài (phù hợp cho cổng quản trị/ngân hàng lõi hoặc cookie thứ cấp cho thao tác nhạy cảm).
   - `SameSite=Lax`: Chặn gửi cookie trên mọi yêu cầu tài nguyên phụ liên trang (`<img>`, `<iframe>`, `fetch`, `XHR`) và trên mọi yêu cầu điều hướng `POST` liên trang; chỉ cho phép gửi trên điều hướng cấp cao nhất dùng phương thức an toàn (`GET`).
   - **Cạm bẫy "2 phút Lax+POST" của trình duyệt Chromium:** Khi máy chủ **bỏ quên không khai báo thuộc tính `SameSite`**, trình duyệt họ Chromium tự áp dụng chế độ `Lax` mặc định nhưng có ngoại lệ *Lax+POST*: vẫn cho phép gửi cookie trên biểu mẫu `POST` liên trang trong **2 phút đầu tiên** sau khi cookie được thiết lập! Trong khi đó Firefox và Safari thậm chí không áp dụng mặc định `SameSite=Lax`. Vì vậy, kiểm thử viên WSTG luôn phải kiểm tra trực tiếp header `Set-Cookie` để chắc chắn `SameSite=Lax` hoặc `Strict` được khai báo tường minh.
   - `SameSite=None; Secure; Partitioned`: Dành cho ứng dụng hợp lệ cần nhúng trong `<iframe>` của bên thứ ba (như widget thanh toán/chat). Thuộc tính `Partitioned` (cơ chế **CHIPS** — *Cookies Having Independent Partitioned State*) tách ngăn lưu trữ cookie riêng cho từng *top-level site* nhúng nó, ngăn chặn theo dõi chéo trang và cô lập trạng thái phiên giữa các trang nhúng khác nhau.

:::concept Giải nghĩa Kỹ thuật: Phân biệt Sống còn giữa "Origin" và "Site" trong Mô hình Bảo mật Trình duyệt
Một nguồn gốc nhầm lẫn kiến trúc cực kỳ phổ biến khi thiết kế `SameSite` Cookie và phòng thủ CSRF là đánh đồng **Origin (Nguồn gốc)** với **Site (Trang miền)**:
- **Origin (RFC 6454)** được định nghĩa bởi bộ ba `(Scheme, Host đầy đủ, Port)`. Do đó, `https://app.example.com` và `https://blog.example.com` là **hai Origin hoàn toàn khác nhau** (*Cross-Origin*), tuân theo cách ly bởi *Same-Origin Policy (SOP)*.
- **Site (Schemeful Site)** được định nghĩa bởi bộ đôi `(Scheme, eTLD+1 / Registrable Domain)`. Do đó, `https://app.example.com` và `https://blog.example.com` lại thuộc **CÙNG MỘT SITE (*Same-Site*)**!

**Hệ quả phòng thủ:** Cơ chế `SameSite=Strict` hay `SameSite=Lax` so sánh theo **Site**, KHÔNG so sánh theo Origin. Nếu một tên miền phụ cũ (`legacy.example.com`) bị lỗ hổng XSS hoặc Subdomain Takeover, trình duyệt vẫn coi mọi yêu cầu từ `legacy.example.com` gửi tới `app.example.com` là **Same-Site** và **đính kèm đầy đủ cả cookie `SameSite=Strict`**. Chính vì thế, `SameSite` là lớp phòng thủ chiều sâu quan trọng, nhưng **không thể thay thế hoàn toàn** cơ chế kiểm soát CSRF phía ứng dụng (như Synchronizer Token hoặc kiểm tra `Origin` chính xác) trong các tổ chức vận hành nhiều tên miền phụ.
:::

---

## 3.3. Giải phẫu Toàn diện JSON Web Tokens — JWT (`WSTG-SESS-10`)

**JSON Web Token (JWT — RFC 7519)** thường được triển khai dưới dạng **JWS (JSON Web Signature — RFC 7515)** gồm ba phần mã hóa Base64URL ngăn cách bởi dấu chấm:

$$\text{JWS} = \text{Base64URL}(\text{Header}) \;\|\; \texttt{.} \;\|\; \text{Base64URL}(\text{Payload}) \;\|\; \texttt{.} \;\|\; \text{Base64URL}(\text{Signature})$$

Điều đầu tiên cần khẳng định về mặt kiến trúc: **JWS chỉ cung cấp tính Toàn vẹn (*Integrity*) và Xác thực Nguồn gốc (*Authenticity*), hoàn toàn KHÔNG cung cấp tính Bí mật (*Confidentiality*)**. Bất kỳ ai nắm giữ chuỗi JWS đều có thể giải mã ngay lập tức phần Header và Payload. Tuyệt đối không đưa mật khẩu, chuỗi băm mật khẩu, dữ liệu cá nhân nhạy cảm (PII) hay khóa bí mật nội bộ vào Payload của JWS — nếu bắt buộc phải che giấu nội dung phía client, hãy sử dụng **JWE (JSON Web Encryption — RFC 7516)** hoặc chuyển sang mô hình **Opaque Reference Token**.

### Sáu Nhóm Lỗ hổng Kiến trúc JWT Kinh điển và Cách Loại trừ

#### 1. Lỗi Không Xác minh Chữ ký (`decode()` thay vì `verify()`)
Nguyên nhân đơn giản nhưng gây hậu quả thảm khốc nhất là lập trình viên vô tình gọi hàm chỉ giải mã chuỗi Base64 (như `jwt.decode(token)` trong Node.js `jsonwebtoken` hay `jwt.decode(token, options={"verify_signature": False})` trong PyJWT) thay vì hàm xác minh chữ ký mật mã (`jwt.verify()`). Mọi sửa đổi lên Payload (như đổi `role: "user"` thành `role: "admin"`) đều được chấp nhận nguyên vẹn.

#### 2. Lỗ hổng Thuật toán Rỗng (`alg: "none"`)
Chuẩn RFC 7519 từng định nghĩa thuật toán `"none"` dành cho các *Unsecured JWT* đã được bảo vệ bởi kênh truyền khác. Nếu thư viện hoặc mã nguồn ứng dụng tin vào trường `alg` nằm trong Header chưa được xác minh của JWT đầu vào mà không truyền một **danh sách thuật toán cho phép tĩnh (*hardcoded algorithm allowlist*)**, một token mang `{"alg": "none"}` với phần chữ ký để trống có thể vượt qua bước xác minh.

#### 3. Tấn công Nhầm lẫn Thuật toán & Khóa (*Algorithm Confusion*: `RS256` $\rightarrow$ `HS256`)
Đây là sai lầm thiết kế kinh điển của các hàm xác minh có chữ ký kiểu `verify(token, key)` nhận chung một tham số `key` cho cả thuật toán đối xứng lẫn bất đối xứng:
- Bình thường, máy chủ dùng khóa riêng tư RSA để ký bằng **`RS256`**, và dùng **khóa công khai RSA** (thường công bố rộng rãi tại `/.well-known/jwks.json`) để xác minh.
- Nếu hàm xác minh tự đọc trường `alg` trong header của token nhận được mà không ép buộc thuật toán mong đợi, một token giả mạo khai báo `"alg": "HS256"` (HMAC đối xứng) sẽ khiến máy chủ lấy chính **chuỗi byte của khóa công khai RSA** làm khóa bí mật HMAC để kiểm chứng chữ ký! Vì khóa công khai RSA ai cũng đọc được, kẻ tấn công có thể tự ký hợp lệ bất kỳ payload nào.

**Khắc phục kiến trúc:**
- Luôn ghim cứng thuật toán cho phép ở phía máy chủ xác minh (ví dụ `algorithms=["EdDSA"]` hoặc `algorithms=["RS256", "PS256", "ES256"]`), tuyệt đối **không bao giờ** suy diễn thuật toán từ header của token đầu vào.
- Phân tách rõ kiểu dữ liệu khóa mật mã (đối tượng `RSAPublicKey`/`Ed25519PublicKey` riêng biệt với chuỗi `bytes` khóa HMAC) và ưu tiên sử dụng các thuật toán chữ ký bất đối xứng hiện đại như **`EdDSA` (Ed25519)**, **`ES256` (ECDSA P-256)** hoặc **`PS256` (RSA-PSS)** thay vì `HS256` chia sẻ bí mật trên nhiều microservice.

#### 4. Lạm dụng Header Tham chiếu Khóa Không Tin cậy (`jwk`, `jku`, `x5u`, `kid`)
Đặc tả JWS định nghĩa các trường header tùy chọn giúp định vị khóa xác minh, nhưng chúng trở thành lỗ hổng nghiêm trọng nếu máy chủ tin tưởng mù quáng trước khi xác minh chữ ký:
- **`jwk` (Embedded Public Key):** Nhúng trực tiếp khóa công khai tự tạo vào header JWT. Máy chủ xác minh tuyệt đối phải **từ chối hoàn toàn** khóa nhúng từ `jwk` header.
- **`jku` / `x5u` (External Key URL):** Trỏ tới URL ngoài để máy chủ tự tải bộ khóa công khai về — vừa cho phép giả mạo chữ ký, vừa mở ra lỗ hổng **SSRF**! Máy chủ chỉ được phép lấy bộ khóa từ **một URL `jwks_uri` cấu hình tĩnh tin cậy duy nhất** (có caching và giới hạn timeout).
- **`kid` (Key ID):** Nếu backend dùng trực tiếp chuỗi `kid` từ header JWT để nối vào đường dẫn tệp đọc khóa (gây Path Traversal) hoặc nối vào câu lệnh SQL tra cứu bảng khóa (gây SQL Injection), toàn bộ cơ chế xác minh sẽ bị phá vỡ. Giá trị `kid` bắt buộc phải được đối chiếu qua bảng băm/từ điển ánh xạ tĩnh (*in-memory allowlist map*) hoặc truy vấn tham số hóa với kiểm định định dạng chặt (`^[A-Za-z0-9_-]{1,64}$`).

#### 5. Bỏ sót Xác minh Claims Bắt buộc và Khóa `HS256` Yếu
Khi dùng `HS256` trong giao tiếp nội bộ, khóa bí mật phải có entropy tối thiểu **256 bit** (32 byte ngẫu nhiên từ CSPRNG) — tuyệt đối không dùng mật khẩu văn bản hay chuỗi cấu hình ngắn dễ bị bẻ khóa ngoại tuyến bằng từ điển. Đồng thời, mã xác minh phải bắt buộc kiểm chứng trọn bộ claims theo RFC 8725 (JWT Best Current Practices): `exp`, `nbf`, `iss`, `aud`, `sub`, và trường header `typ` (ví dụ `at+jwt` theo RFC 9068 cho Access Token để ngăn dùng nhầm ID Token thay Access Token — *Cross-JWT Confusion*).

```python
import jwt  # PyJWT >= 2.8

def verify_access_token(raw_token: str, jwks_client, expected_iss: str, expected_aud: str) -> dict:
    # 1. Kiểm tra header typ rõ ràng trước khi tải khóa (RFC 9068)
    unverified_header = jwt.get_unverified_header(raw_token)
    if unverified_header.get("typ") != "at+jwt":
        raise ValueError("Loại token không hợp lệ (yêu cầu at+jwt)")

    # 2. Lấy khóa công khai TỪ NGUỒN JWKS CẤU HÌNH TĨNH (từ chối jwk/jku/x5u nhúng)
    signing_key = jwks_client.get_signing_key_from_jwt(raw_token)

    # 3. Ghim cứng danh sách thuật toán bất đối xứng + bắt buộc toàn bộ claims cốt lõi
    claims = jwt.decode(
        raw_token,
        signing_key.key,
        algorithms=["EdDSA", "ES256", "PS256"],
        issuer=expected_iss,
        audience=expected_aud,
        leeway=30,
        options={
            "require": ["exp", "iat", "sub", "iss", "aud", "jti"],
            "verify_signature": True,
            "verify_exp": True,
            "verify_nbf": True,
            "verify_iss": True,
            "verify_aud": True,
        },
    )
    return claims
```

#### 6. Giải bài toán Thu hồi Token (*JWT Revocation*)
Điểm yếu kiến trúc cố hữu của JWT phi trạng thái (*stateless JWT*) là một khi đã phát hành, token vẫn còn hiệu lực cho đến khi chạm mốc `exp` — ngay cả khi người dùng đã bấm Đăng xuất, đổi mật khẩu, hoặc bị quản trị viên khóa tài khoản! Để giải quyết bài toán này trong hệ thống sản xuất, áp dụng kiến trúc chuẩn **Split-Token & Bounded Denylist**:
1. **Access Token sống cực ngắn ($5\text{–}15\text{ phút}$):** Giới hạn tối đa cửa sổ rủi ro ngay cả khi bị đánh cắp.
2. **Refresh Token lưu trạng thái phía server + Xoay vòng (*Refresh Token Rotation*) + Phát hiện Tái sử dụng (*Reuse Detection*):** Mỗi lần làm mới Access Token, Refresh Token cũ bị hủy và thay bằng một Refresh Token mới thuộc cùng *token family*. Nếu Refresh Token cũ từng dùng lại xuất hiện lần nữa (dấu hiệu bị đánh cắp), máy chủ lập tức thu hồi **toàn bộ gia đình phiên** đó và yêu cầu đăng nhập lại.
3. **Danh sách Thu hồi Giới hạn theo `jti` hoặc Mốc Thời gian (`tokens_valid_after`):** Khi người dùng đăng xuất hoặc bị khóa tài khoản, lưu cặp `(jti, TTL = exp - now)` vào Redis phân tán, hoặc cập nhật dấu thời gian `user.tokens_valid_after = now` (mọi JWT có `iat < user.tokens_valid_after` lập tức bị từ chối). Vì Access Token chỉ sống vài phút, kích thước tập denylist trong Redis luôn cực nhỏ và tự động hết hạn (*self-pruning*).

---

## 3.4. Phòng chống Cross-Site Request Forgery — CSRF (`WSTG-SESS-05`)

**CSRF** xảy ra do cơ chế **Quyền hạn Ngầm định (*Ambient Authority*)** của trình duyệt web: bất cứ khi nào trình duyệt gửi một yêu cầu HTTP đến một tên miền (kể cả khi yêu cầu đó được kích hoạt từ một trang web bên thứ ba qua thẻ `<form>`, `<img>`, liên kết điều hướng hay script), trình duyệt sẽ **tự động đính kèm** toàn bộ cookie phiên hoặc thông tin HTTP Basic/NTLM Authentication hợp lệ của tên miền đích đó.

Điều kiện cần để CSRF xảy ra là: (1) ứng dụng dựa hoàn toàn vào thông tin xác thực mà trình duyệt tự động gửi kèm (Cookie, HTTP Auth, mTLS client cert), (2) ứng dụng cho phép thao tác thay đổi trạng thái mà không đòi hỏi bằng chứng bí mật hoặc ngữ cảnh nguồn gốc mà trang bên thứ ba không thể giả mạo, và (3) các tham số của yêu cầu có thể dự đoán được. Lưu ý rằng các API chỉ chấp nhận token trong header tùy chỉnh `Authorization: Bearer <token>` (không đọc từ cookie) vốn không chịu cơ chế gửi tự động của trình duyệt nên miễn nhiễm CSRF theo bản chất — **với điều kiện** backend không hỗ trợ rơi ngược (*fallback*) sang đọc cookie nếu thiếu header `Authorization`!

### Kiến trúc Phòng thủ CSRF Đa tầng Hiện đại

Thay vì phụ thuộc vào một lớp bảo vệ đơn lẻ, chuẩn OWASP CSRF Prevention và WSTG-SESS-05 khuyến nghị kết hợp các cơ chế bổ trợ lẫn nhau theo kiến trúc ứng dụng:

| Lớp Phòng thủ | Cơ chế Hoạt động | Ưu điểm & Giới hạn Cần Lưu ý |
|---|---|---|
| **1. Fetch Metadata (`Sec-Fetch-Site`, `Sec-Fetch-Mode`, `Sec-Fetch-Dest`)** | Bộ header chuẩn W3C do chính trình duyệt gắn tự động (*forbidden header names* — JavaScript phía trang web không thể sửa đổi hay giả mạo). Máy chủ áp dụng chính sách *Resource Isolation Policy*: chặn mọi yêu cầu thay đổi trạng thái (và mọi yêu cầu API nhạy cảm) nếu `Sec-Fetch-Site` là `cross-site`. | Phi trạng thái (*stateless*), cực kỳ nhẹ, triển khai đồng bộ ngay ở middleware/API Gateway cho mọi endpoint; hỗ trợ toàn diện trên Chrome, Firefox, Edge, Safari hiện đại. Cần kết hợp kiểm tra header `Origin` làm lớp dự phòng nếu có trình duyệt cũ không gửi `Sec-Fetch-Site`. |
| **2. Synchronizer Token Pattern** | Máy chủ sinh một token ngẫu nhiên mật mã ($\ge 128\text{ bit}$) gắn với phiên người dùng phía server, nhúng vào form HTML hoặc cấp cho SPA qua endpoint cùng nguồn gốc để gửi kèm trong header tùy chỉnh (`X-CSRF-Token`) hoặc trường ẩn form; máy chủ đối chiếu bằng hàm so sánh hằng thời gian (*constant-time comparison*). | Tiêu chuẩn vàng cho ứng dụng web truyền thống (Server-Side Rendered) có lưu trạng thái phiên; bảo vệ được ngay cả giữa các *Origin* khác nhau trong cùng một *Site*. Tuyệt đối không đặt CSRF token trên URL query string (tránh rò rỉ qua `Referer` và log). |
| **3. Signed Double Submit Cookie** | Khi kiến trúc phi trạng thái không muốn lưu CSRF token phía server: máy chủ đặt một cookie `__Host-csrf` chứa giá trị đã ký mật mã bằng khóa bí mật máy chủ gắn với danh tính phiên (`HMAC(secret, session_id || nonce)`), đồng thời client đọc (hoặc nhận từ phản hồi khởi tạo) và gửi lại giá trị đó trong header `X-CSRF-Token`. | Khắc phục hoàn toàn điểm yếu của *Naive Double Submit Cookie* (vốn dễ bị vượt qua nếu kẻ tấn công kiểm soát một tên miền phụ và gieo cặp cookie/tham số tùy ý qua Cookie Tossing). |
| **4. `SameSite=Lax` / `Strict` + Phương thức HTTP An toàn** | Khai báo tường minh `SameSite=Lax` (hoặc `Strict`) trên cookie phiên; đảm bảo nghiêm ngặt mọi hành động thay đổi trạng thái chỉ chấp nhận `POST`/`PUT`/`PATCH`/`DELETE` (tuyệt đối không dùng `GET` để đổi mật khẩu, xóa bản ghi hay chuyển tiền); yêu cầu `Content-Type: application/json` cho các API nội bộ để ép trình duyệt kích hoạt kiểm tra CORS Preflight (`OPTIONS`). | Ngăn chặn phần lớn tấn công từ trang ngoài, nhưng như đã phân tích ở mục 3.2, `SameSite` **không bảo vệ** trước yêu cầu xuất phát từ một tên miền phụ bị thỏa hiệp thuộc cùng *Site*. |

### Mẫu Middleware Phòng thủ Fetch Metadata + `Origin` Verification

```python
from urllib.parse import urlparse

TRUSTED_ORIGINS = {"https://app.example.com"}
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}

def enforce_fetch_metadata_and_origin(request) -> bool:
    """Chính sách cô lập tài nguyên kết hợp Fetch Metadata (W3C) và Origin Header."""
    sec_fetch_site = request.headers.get("Sec-Fetch-Site")
    sec_fetch_mode = request.headers.get("Sec-Fetch-Mode")
    sec_fetch_dest = request.headers.get("Sec-Fetch-Dest")

    if sec_fetch_site:
        # 1. Luôn cho phép yêu cầu cùng nguồn gốc hoặc người dùng tự gõ URL/bookmark
        if sec_fetch_site in ("same-origin", "none"):
            return True

        # 2. Chỉ cho phép điều hướng cấp cao nhất bằng phương thức an toàn (tránh chặn link từ ngoài)
        if (
            request.method in SAFE_METHODS
            and sec_fetch_mode == "navigate"
            and sec_fetch_dest not in ("object", "embed")
        ):
            return True

        # 3. Từ chối mọi yêu cầu cross-site (và same-site từ subdomain khác nếu không được cấp phép)
        return False

    # Lớp dự phòng cho client không gửi Sec-Fetch-Site trên yêu cầu thay đổi trạng thái
    if request.method not in SAFE_METHODS:
        origin = request.headers.get("Origin")
        if origin:
            return origin in TRUSTED_ORIGINS
        referer = request.headers.get("Referer")
        if referer:
            parsed = urlparse(referer)
            return f"{parsed.scheme}://{parsed.netloc}" in TRUSTED_ORIGINS
        return False  # Default-deny nếu thiếu hoàn toàn ngữ cảnh nguồn gốc

    return True
```

:::concept Giải nghĩa Kỹ thuật: Vì sao Kiểm tra `Content-Type: application/json` kết hợp CORS Chặt chẽ Hỗ trợ Chống CSRF?
Theo đặc tả **Fetch Standard**, một yêu cầu trình duyệt liên nguồn gốc chỉ được gửi đi trực tiếp (gọi là *Simple Request*, không cần hỏi trước) khi phương thức thuộc `{GET, HEAD, POST}` và `Content-Type` thuộc đúng ba giá trị biểu mẫu HTML cổ điển: `application/x-www-form-urlencoded`, `multipart/form-data`, hoặc `text/plain`. Ngay khi ứng dụng API **từ chối nghiêm ngặt** mọi yêu cầu có `Content-Type` không phải `application/json` (hoặc đòi hỏi một header tùy chỉnh như `X-Requested-With` / `X-CSRF-Token`), trình duyệt bắt buộc phải gửi trước một yêu cầu thăm dò **CORS Preflight (`OPTIONS`)** không kèm cookie. Nếu máy chủ không trả về chính sách CORS cho phép nguồn gốc đó (tức tuyệt đối không cấu hình bừa bãi `Access-Control-Allow-Origin: <reflected>` kèm `Access-Control-Allow-Credentials: true`), trình duyệt sẽ chặn ngay yêu cầu thật. Tuy nhiên, kỹ thuật này chỉ có hiệu lực khi backend **thực sự kiểm tra header `Content-Type`** chứ không máy móc parse JSON từ `text/plain`!
:::

---

## 3.5. Đánh giá Năm 2026 về Phân quyền, Quản lý Phiên và Token

:::modern2026 Đánh giá năm 2026: ReBAC (Zanzibar), Fetch Metadata Phổ cập, DBSC & Kỷ nguyên BFF cho Token | status=valid
Toàn bộ nguyên lý cốt lõi của `WSTG-ATHZ` và `WSTG-SESS` — từ kiểm soát truy cập cấp đối tượng (BOLA), cookie `__Host-`, xác minh chặt chữ ký JWT cho đến chống CSRF đa tầng — **vẫn hoàn toàn đúng và giữ vai trò trụ cột trong năm 2026**, đồng thời được gia cường bởi bốn bước tiến kiến trúc rõ rệt:

1. **Tách rời Chính sách Phân quyền bằng ReBAC & Policy Engines:** Các ứng dụng SaaS đa khách hàng quy mô lớn ngày càng rời bỏ mã kiểm tra quyền phân tán trong ORM để chuyển sang công cụ chuyên dụng như **OpenFGA / SpiceDB (Zanzibar ReBAC)** và **OPA/Cedar (ABAC)**, kết hợp với **PostgreSQL Row-Level Security (RLS)** làm lưới an toàn bắt buộc ở tầng dữ liệu chống BOLA/IDOR ngay cả khi mã tầng ứng dụng mắc lỗi.
2. **Fetch Metadata (`Sec-Fetch-Site`) trở thành chuẩn phòng thủ CSRF cốt lõi:** Với độ phủ trình duyệt gần như tuyệt đối trong năm 2026, các framework hiện đại (như Go `net/http.CrossOriginProtection`, Django, Rails, Spring Security) đã tích hợp sẵn lớp lọc `Sec-Fetch-Site` + `Origin` ngay trong lõi framework, đơn giản hóa mạnh mẽ phòng thủ CSRF mà vẫn duy trì tính tương thích đa tầng với Synchronizer Token.
3. **DBSC (Device Bound Session Credentials) chống Đánh cắp Cookie Phiên:** Nhằm đối phó với mã độc đánh cắp thông tin (*Infostealers*) trích xuất thẳng cookie phiên từ ổ đĩa trình duyệt — một kịch bản vượt qua cả Passkeys sau khi đăng nhập — chuẩn **W3C Device Bound Session Credentials (DBSC)** gắn chặt phiên làm việc của trình duyệt với một khóa phần cứng TPM/Secure Enclave trên thiết bị, buộc cookie phiên sống cực ngắn phải liên tục được làm mới thông qua chứng minh sở hữu khóa thiết bị.
4. **Ranh giới rõ ràng giữa Cookie Phiên và JWT:** Cộng đồng AppSec năm 2026 thống nhất rộng rãi quy tắc kiến trúc: **không dùng JWT lưu trong `localStorage` để làm phiên đăng nhập trình duyệt**; hãy dùng cookie `__Host-` `HttpOnly; Secure; SameSite=Lax` (với mô hình BFF cho SPA) ở ranh giới trình duyệt, và dành JWT (`EdDSA`/`ES256`, sống ngắn, kèm `typ: at+jwt` hoặc DPoP) cho truyền tải tuyên bố (*claims*) giữa API Gateway và hệ sinh thái Microservices nội bộ.
:::

---

## 3.6. Danh mục Kiểm chứng Phòng thủ Chương 3

- [ ] **Chống BOLA/IDOR & BFLA (`WSTG-ATHZ-02`, `03`, `04`):** Mọi endpoint áp dụng *Default-Deny*; mọi truy vấn đọc/ghi/xóa ràng buộc tường minh `tenant_id` và `owner_id` (ưu tiên bổ sung DB RLS); kiểm tra quyền nhất quán trên mọi phương thức HTTP (`GET`/`POST`/`PUT`/`PATCH`/`DELETE`) và mọi bước của quy trình nhiều bước.
- [ ] **Chống Path Traversal (`WSTG-ATHZ-01`):** Ưu tiên tham chiếu tệp gián tiếp bằng UUID trong cơ sở dữ liệu; khi truy cập tệp cục bộ, chuẩn hóa đường dẫn tuyệt đối (`resolve()`) và xác minh quan hệ bao hàm thư mục gốc bằng API nhận thức dấu phân cách.
- [ ] **Quản lý Phiên & Cookie An toàn (`WSTG-SESS-01..04`, `06..09`, `11`):** Session ID mờ $\ge 128\text{ bit}$ CSPRNG; tái sinh Session ID sau đăng nhập/nâng quyền; thực thi Idle Timeout & Absolute Timeout phía server; hủy phiên phía server khi đăng xuất kèm `Clear-Site-Data`; cookie dùng tiền tố `__Host-`, `Secure`, `HttpOnly`, `SameSite=Lax/Strict` tường minh.
- [ ] **An toàn JWT (`WSTG-SESS-10`):** Luôn gọi `verify()` với danh sách thuật toán bất đối xứng ghim cứng (`EdDSA`/`ES256`/`PS256`), loại trừ `alg: none` và `RS256 -> HS256`; từ chối `jwk`/`jku`/`x5u` nhúng; kiểm tra đầy đủ `iss`, `aud`, `exp`, `nbf`, `sub`, `typ`; Access Token sống ngắn kèm Refresh Token Rotation & cơ chế thu hồi `jti`.
- [ ] **Chống CSRF Đa tầng (`WSTG-SESS-05`):** Không thay đổi trạng thái bằng `GET`; triển khai chính sách `Sec-Fetch-Site` + `Origin`, kết hợp Synchronizer Token hoặc Signed Double Submit Cookie và kiểm tra nghiêm ngặt `Content-Type: application/json` kèm cấu hình CORS chặt chẽ.
