# Chương 6: Bảo mật Phía Trình duyệt: XSS, DOM, CSP, CORS & Same-Origin Policy

## 6.1. Giải phẫu Kiến trúc Trình duyệt & Same-Origin Policy (SOP)

Trình duyệt web hiện đại không đơn thuần là một công cụ hiển thị tài liệu HTML; về mặt kiến trúc hệ thống, nó là một **hệ điều hành phân tán thu nhỏ** thực thi đồng thời mã nguồn không tin cậy đến từ hàng chục nguồn gốc khác nhau trong cùng một thời điểm. Đường ranh giới an toàn căn bản nhất giúp tài khoản ngân hàng mở ở thẻ thứ nhất không bị đoạn mã JavaScript chạy ở thẻ thứ hai đọc trộm chính là **Chính sách Cùng Nguồn gốc (*Same-Origin Policy — SOP*)**.

### Định nghĩa Hình thức về *Origin* và Sự Phân biệt Sống còn với *Site*

Trong đặc tả WHATWG HTML & URL Standard, hai tài nguyên được coi là **cùng nguồn gốc (*Same-Origin*)** khi và chỉ khi khớp tuyệt đối cả **ba thành phần (*tuple*)**:

$$\text{Origin} = (\text{Scheme},\ \text{Host},\ \text{Port})$$

Ví dụ so với nguồn gốc chuẩn `https://app.example.com:443`:
- `https://app.example.com/dashboard` $\rightarrow$ **Same-Origin** (cùng giao thức `https`, cùng host, cùng cổng mặc định `443`).
- `http://app.example.com/` $\rightarrow$ **Cross-Origin** (khác giao thức `http` vs `https`).
- `https://api.example.com/` $\rightarrow$ **Cross-Origin** (khác tên miền phụ), nhưng lại là **Same-Site**!
- `https://app.example.com:8443/` $\rightarrow$ **Cross-Origin** (khác cổng).

Một nhầm lẫn kiến trúc cực kỳ phổ biến giữa các lập trình viên web là đồng nhất khái niệm **Origin** với **Site**. Trong mô hình bảo mật trình duyệt hiện đại (**Schemeful Same-Site**), **Site** được định nghĩa là `(Scheme, eTLD+1)` — tức là giao thức cộng với tên miền đăng ký cấp cao nhất có hiệu lực (ví dụ `https://example.com` bao gồm cả `app.example.com` và `legacy.example.com`). Các cơ chế trình duyệt dùng hai ranh giới này cho các mục đích khác nhau:
- **DOM, `localStorage`, `IndexedDB`, đọc phản hồi `fetch()`/XHR** được cô lập ở ranh giới chặt **Same-Origin**.
- **Cookie (`SameSite`), điều hướng top-level và phạm vi chia sẻ cookie khi đặt `Domain`** lại vận hành theo ranh giới rộng hơn là **Same-Site**. Đó là lý do ở Chương 1 và Chương 3 chúng ta bắt buộc phải khóa cookie phiên bằng tiền tố `__Host-` (host-only) để thu hẹp ranh giới bảo mật của cookie về đúng cấp độ Origin.

```mermaid
flowchart TB
    subgraph Browser["Mô hình Cách ly Trình duyệt Hiện đại (Site Isolation)"]
        direction LR
        P1["Tiến trình Render A\nOrigin: https://app.example.com\n(DOM · Storage · JS Heap)"]
        P2["Tiến trình Render B\nOrigin: https://untrusted.test\n(DOM · Storage · JS Heap)"]
    end
    P2 -->|"1. Gửi yêu cầu cross-origin (img/form/fetch)"| Net["Tầng Mạng & Kiểm soát Biên"]
    Net -->|"2. Đọc phản hồi bị SOP CHẶN mặc định"| P1
    Net -.->|"Chỉ mở có kiểm soát khi đạt:\n• CORS Allowlist hợp lệ\n• postMessage xác minh Origin\n• COOP/COEP Cross-Origin Isolation"| P2
```

Điểm cốt lõi của SOP: trình duyệt **cho phép ghi/nhúng một số yêu cầu chéo nguồn gốc có giới hạn** (như nạp ảnh, biểu mẫu HTML cổ điển) nhưng **cấm tuyệt đối mã nguồn của Origin B đọc nội dung DOM hoặc đọc nội dung phản hồi HTTP của Origin A**, trừ khi Origin A chủ động nới lỏng bằng chính sách tường minh (như CORS).

---

## 6.2. Giải phẫu XSS: Reflected, Stored, DOM-Based & Mutation XSS (`WSTG-INJT-01/02`, `WSTG-CLNT-01`)

**Cross-Site Scripting (XSS)** xảy ra khi ứng dụng cho phép dữ liệu không tin cậy xâm nhập vào cây DOM hoặc ngữ cảnh thực thi của một Origin tin cậy, khiến trình duyệt diễn giải dữ liệu đó thành mã kịch bản thực thi dưới đầy đủ đặc quyền của Origin nạn nhân — làm vô hiệu hóa hoàn toàn rào cản SOP đối với Origin đó.

### Bốn Phân lớp XSS theo Kiến trúc Luồng Dữ liệu

| Phân lớp XSS | Mã WSTG | Đường đi Luồng Dữ liệu (*Source $\rightarrow$ Sink*) | Đặc điểm Kiểm định Phòng thủ |
|---|---|---|---|
| **Reflected XSS** | `WSTG-INJT-01` | Dữ liệu trong yêu cầu HTTP (query, path, header) được máy chủ đưa thẳng vào phản hồi HTML mà không mã hóa đúng ngữ cảnh (*context-aware output encoding*). | Cần kiểm tra mọi ngữ cảnh đầu ra: thân thẻ HTML, thuộc tính HTML (có/không dấu nháy), khối `<script>`, thuộc tính URL (`href`/`src`) và CSS. |
| **Stored (Persistent) XSS** | `WSTG-INJT-02` | Dữ liệu người dùng được lưu vào CSDL/bộ nhớ đệm rồi hiển thị lại cho các người dùng khác (thường nguy hiểm nhất ở trang quản trị viên, nhật ký audit, hệ thống ticket). | Quy tắc vàng: **không làm sạch làm biến dạng dữ liệu gốc lúc lưu**, mà kết hợp kiểm định lược đồ lúc nhập và **mã hóa đúng ngữ cảnh lúc kết xuất**. |
| **DOM-Based XSS** | `WSTG-CLNT-01` | Dữ liệu đi từ nguồn phía trình duyệt (*DOM Sources*: `location.hash`, `location.search`, `document.referrer`, `window.name`, `postMessage`) chảy thẳng vào các điểm thực thi nguy hiểm (*DOM Sinks*: `innerHTML`, `outerHTML`, `document.write`, `eval`, `location.href`) mà hoàn toàn không qua máy chủ. | WAF phía máy chủ hoàn toàn "mù" với phần `#fragment` sau dấu `#`. Phải kết hợp phân tích tĩnh luồng dữ liệu JS/TypeScript và cưỡng bức **Trusted Types API**. |
| **Mutation XSS (mXSS)** | `WSTG-CLNT-01` / `03` | Dữ liệu HTML đi qua bộ lọc/làm sạch (*sanitizer*) trông có vẻ vô hại, nhưng khi trình duyệt phân tích lại chuỗi HTML đó để gắn vào cây DOM (đặc biệt tại ranh giới chuyển ngữ cảnh giữa **HTML** và **Foreign Content** như `<svg>`/`<math>`), trình duyệt tự động biến đổi cấu trúc thẻ (*DOM mutation/re-serialization*) tạo ra nút thực thi kịch bản mới. | Xảy ra khi bộ làm sạch dựa trên biểu thức chính quy hoặc phân tích cú pháp lệch với thuật toán chuẩn **HTML5 Tree Construction** của trình duyệt. Bắt buộc dùng bộ làm sạch cập nhật liên tục như **DOMPurify** (hoặc **Sanitizer API** bản địa) và tuyệt đối không xử lý lại chuỗi HTML sau khi đã sanitize. |

### Phòng thủ Đầu ra Theo Ngữ cảnh & Kiến trúc Trusted Types API

Hầu hết các framework frontend hiện đại (React, Vue, Angular, Svelte) mặc định thực hiện **mã hóa tự động theo ngữ cảnh** khi kết xuất biến vào giao diện (tương đương gán `element.textContent` thay vì `innerHTML`). Lỗ hổng XSS trong SPA hiện đại gần như chỉ còn xuất hiện ở **ba cửa thoát hiểm (*escape hatches*)**:
1. Sử dụng các API kết xuất HTML thô (`dangerouslySetInnerHTML`, `v-html`, `[innerHTML]`, `bypassSecurityTrustHtml`).
2. Gán trực tiếp chuỗi URL chưa kiểm tra giao thức vào `href`, `src`, `action` hoặc `window.location` (rủi ro lược đồ `javascript:` hoặc `data:`). Giải pháp phòng thủ bắt buộc là phân tích bằng `new URL(input, window.location.origin)` và chỉ cho phép danh sách giao thức `['https:', 'http:']`.
3. Nối chuỗi JSON máy chủ trực tiếp vào thẻ `<script>` nhúng trong trang SSR mà không thoát ký tự `<` thành `\u003c` (hoặc tốt hơn: đặt dữ liệu JSON thuần vào thẻ `<script type="application/json" id="app-state">` rồi đọc bằng `JSON.parse(el.textContent)`).

**Cưỡng bức An toàn DOM Sinks ở Cấp Trình duyệt bằng Trusted Types API:**

Thay vì trông chờ lập trình viên không bao giờ gọi `innerHTML`, chuẩn W3C **Trusted Types** khóa cứng toàn bộ các DOM Sinks nguy hiểm (khoảng hơn 60 API như `innerHTML`, `document.write`, `script.src`, `eval`) ở tầng engine trình duyệt. Khi header CSP bật `require-trusted-types-for 'script'`, mọi phép gán chuỗi `string` thông thường vào các sink này sẽ lập tức bị trình duyệt ném lỗi `TypeError` và chặn thực thi; trình duyệt chỉ chấp nhận đối tượng đặc biệt (`TrustedHTML`, `TrustedScript`, `TrustedScriptURL`) được tạo ra từ một **Policy tập trung đã được đội ngũ AppSec kiểm duyệt**.

```typescript
// Chính sách Trusted Types tập trung: chỉ cho phép HTML đi qua DOMPurify đã cấu hình chặt
import DOMPurify from "dompurify";

export const safeHtmlPolicy = window.trustedTypes
  ? window.trustedTypes.createPolicy("app-safe-html", {
      createHTML: (untrustedInput: string): string => {
        // Yêu cầu DOMPurify trả về chuỗi đã làm sạch theo chuẩn cây HTML5 nghiêm ngặt
        return DOMPurify.sanitize(untrustedInput, {
          ALLOWED_TAGS: ["b", "i", "em", "strong", "p", "ul", "li", "a", "code"],
          ALLOWED_ATTR: ["href", "rel", "target"],
          ALLOW_DATA_ATTR: false,
          RETURN_TRUSTED_TYPE: false,
        });
      },
    })
  : { createHTML: (input: string) => DOMPurify.sanitize(input) };

// Cách sử dụng an toàn được trình duyệt chấp nhận dưới chính sách Trusted Types:
export function renderRichComment(container: HTMLElement, rawHtml: string): void {
  // Nếu mã ở nơi khác gán container.innerHTML = rawHtml trực tiếp, trình duyệt sẽ CHẶN ngay!
  container.innerHTML = safeHtmlPolicy.createHTML(rawHtml) as unknown as string;
}
```

---

## 6.3. Content Security Policy (CSP Level 3): `strict-dynamic` & Kiến trúc Nonce

**Content Security Policy (CSP)** là lớp phòng thủ chiều sâu mạnh nhất ở phía trình duyệt giúp vô hiệu hóa tác động của XSS ngay cả khi ứng dụng vô tình tồn tại một lỗ hổng chèn mã ở đâu đó. Tuy nhiên, phần lớn chính sách CSP triển khai theo kiểu cũ (*CSP Level 1/2 Allowlist-Based*) — liệt kê hàng chục tên miền như `script-src 'self' https://cdn.jsdelivr.net https://*.googleapis.com` — đã được chứng minh trong nhiều nghiên cứu bảo mật là **dễ bị vô hiệu hóa hoàn toàn** do các tên miền CDN công cộng thường chứa các phiên bản thư viện cũ, endpoint JSONP hoặc gadget AngularJS có thể bị lạm dụng để chạy kịch bản trong phạm vi tin cậy.

### Bước nhảy Kiến trúc của CSP Level 3 (*Strict CSP*)

**Strict CSP (CSP Level 3)** loại bỏ hoàn toàn mô hình danh sách cho phép theo tên miền (*host allowlist*) và chuyển sang mô hình **chứng thực mật mã theo từng phản hồi** kết hợp cơ chế ủy quyền tin cậy chuyển tiếp:

1. **Cryptographic Nonce (`'nonce-<random>'`):** Với **mỗi một phản hồi HTTP**, máy chủ sinh một giá trị ngẫu nhiên tối thiểu **128 bit** từ CSPRNG (mã hóa Base64), nhúng vào cả header `Content-Security-Policy` lẫn thuộc tính `nonce="..."` của đúng các thẻ `<script>` hợp lệ. **Bất biến bắt buộc:** tuyệt đối không bao giờ tái sử dụng nonce giữa các yêu cầu và không lưu trữ trang chứa nonce vào bộ nhớ đệm công khai (CDN).
2. **`'strict-dynamic'`:** Khi chỉ thị này hiện diện cùng `'nonce-...'` (hoặc hàm băm `'sha256-...'`), trình duyệt **bỏ qua mọi danh sách tên miền** (bảo vệ trước rủi ro CDN/JSONP) nhưng cho phép một script đã mang nonce hợp lệ được quyền tải động thêm các module/script con thông qua DOM (`document.createElement('script')`). Điều này giải quyết triệt để bài toán tích hợp widget/SPA phức tạp mà không phải mở toang `unsafe-inline`.
3. **Khóa Chặt Các Chỉ thị Bổ trợ Chống Vượt rào:**
   - `object-src 'none'`: Cấm hoàn toàn plugin cũ (`<object>`, `<embed>`) có thể thực thi mã ngoài luồng JS.
   - `base-uri 'none'` (hoặc `'self'`): Ngăn chặn việc chèn thẻ `<base href="...">` nhằm đánh tráo đường dẫn tương đối của các script mang nonce hợp lệ.
   - `frame-ancestors 'none'`: Chặn toàn bộ hành vi nhúng khung (Clickjacking).
   - `require-trusted-types-for 'script'`: Bắt buộc sử dụng Trusted Types chống DOM XSS.

```http
Content-Security-Policy:
  default-src 'self';
  script-src 'nonce-8fK2xPq9Lm4vR7tW1nZ5yA==' 'strict-dynamic' https: 'unsafe-inline';
  object-src 'none';
  base-uri 'none';
  frame-ancestors 'none';
  form-action 'self';
  require-trusted-types-for 'script';
  trusted-types app-safe-html dompurify;
  upgrade-insecure-requests;
  report-to csp-endpoint
```

:::concept Giải nghĩa Kỹ thuật: Tại sao Strict CSP Vẫn Ghi Kèm `https: 'unsafe-inline'` ở Đuôi `script-src`?
Đó là cơ chế **tương thích ngược có kiểm soát (*graceful fallback*)** được định nghĩa trong đặc tả CSP Level 3:
- Trên **mọi trình duyệt hiện đại hỗ trợ CSP3**, sự hiện diện của `'nonce-...'` tự động **vô hiệu hóa hoàn toàn `'unsafe-inline'`**, và sự hiện diện của `'strict-dynamic'` tự động **vô hiệu hóa hoàn toàn `https:`** cùng mọi allowlist tên miền. Trình duyệt chỉ thực thi duy nhất các script có chữ ký nonce hợp lệ.
- Khi triển khai lần đầu vào hệ thống đang vận hành, đội ngũ AppSec luôn bắt đầu bằng header **`Content-Security-Policy-Report-Only`** kết hợp trường `Reporting-Endpoints` (`report-to`) để thu thập báo cáo vi phạm thực tế trên Production trước khi chuyển sang chế độ cưỡng bức (*enforcing*).
:::

---

## 6.4. CORS Preflight, Sai lệch Cấu hình & Kiến trúc Bảo vệ (`WSTG-CLNT-07`)

**Cross-Origin Resource Sharing (CORS)** là cơ chế tiêu chuẩn cho phép máy chủ của Origin A tuyên bố rõ ràng với trình duyệt rằng Origin B được phép đọc phản hồi HTTP từ Origin A. Cần nhớ một chân lý quan trọng: **CORS là cơ chế nới lỏng SOP một cách có kiểm soát, KHÔNG phải là cơ chế bảo vệ thay thế cho xác thực hay phòng chống CSRF**.

### Giải phẫu Luồng Yêu cầu Đơn giản vs. Preflight (`OPTIONS`)

- **Simple Requests:** Các yêu cầu dùng phương thức `GET`, `HEAD`, `POST` kèm nhóm tiêu đề cơ bản và `Content-Type` thuộc `text/plain`, `application/x-www-form-urlencoded` hoặc `multipart/form-data` sẽ được trình duyệt gửi thẳng tới máy chủ (kèm header `Origin`); trình duyệt chỉ kiểm tra header phản hồi `Access-Control-Allow-Origin` để quyết định có giao dữ liệu phản hồi cho JavaScript đọc hay không.
- **Preflighted Requests:** Mọi yêu cầu chứa `Content-Type: application/json`, tiêu đề tùy chỉnh (`Authorization`, `X-API-Key`) hoặc phương thức `PUT`/`DELETE`/`PATCH` sẽ buộc trình duyệt gửi trước một yêu cầu thăm dò **`OPTIONS`** chứa `Origin`, `Access-Control-Request-Method` và `Access-Control-Request-Headers`. Máy chủ phải xác nhận cho phép thì trình duyệt mới gửi yêu cầu thực tế.

### Bốn Lỗi Cấu hình CORS Nghiêm trọng Nhất Theo `WSTG-CLNT-07`

| Sai lệch Cấu hình CORS | Bản chất Lỗ hổng Kiến trúc | Biện pháp Khắc phục Bắt buộc |
|---|---|---|
| **Phản chiếu Trực tiếp Header `Origin` + `Credentials: true`** | Máy chủ sao chép nguyên giá trị `Origin` do trình khách gửi lên vào `Access-Control-Allow-Origin` đồng thời bật `Access-Control-Allow-Credentials: true`. Mọi trang web bất kỳ trên Internet đều có thể đọc dữ liệu nhạy cảm dưới phiên đăng nhập của nạn nhân. | Tuyệt đối không phản chiếu `Origin` tùy ý; chỉ so khớp tuyệt đối với một tập hợp **danh sách cho phép tĩnh (*exact-match allowlist*)**. |
| **Tin cậy `Origin: null`** | Trình duyệt tự động gán `Origin: null` cho các `<iframe>` có thuộc tính `sandbox`, tài liệu chuyển hướng chéo nguồn gốc hoặc tệp cục bộ. Cho phép `Access-Control-Allow-Origin: null` kèm credentials mở cửa cho mọi iframe sandbox đọc dữ liệu có xác thực. | Luôn từ chối `Origin: null` đối với mọi API có xác thực hoặc chứa dữ liệu riêng tư. |
| **Biểu thức Chính quy Khớp Tên miền Lỏng lẻo** | Các regex thiếu neo đầu/cuối hoặc quên thoát dấu chấm (như `example.com$` khớp với `evil-example.com`, hay `^https://example\.com` khớp với `https://example.com.attacker.test`). | Không dùng regex tự viết để kiểm tra Origin; phân tích qua bộ chuẩn `URL` và đối chiếu trực tiếp trong `Set<string>` các Origin đầy đủ (`scheme://host[:port]`). |
| **Tin cậy Toàn bộ Tên miền phụ (`*.example.com`) hoặc Giao thức `http://`** | Chỉ cần một tên miền phụ cũ tồn tại XSS hoặc bị Subdomain Takeover (`WSTG-CONF-08`), hay bị chặn sửa trên đường truyền `http://`, toàn bộ dữ liệu API chính sẽ bị phơi bày. | Chỉ cấp quyền cho đúng từng tên miền phụ thực sự cần thiết qua giao thức `https://`, đồng thời trả kèm header **`Vary: Origin`** để ngăn CDN lưu đệm nhầm phản hồi CORS giữa các nguồn gốc khác nhau. |

**Mẫu Middleware CORS An toàn Chuẩn Sản xuất (TypeScript / Node.js):**

```typescript
import type { Request, Response, NextFunction } from "express";

// Danh sách nguồn gốc tin cậy cố định, so khớp tuyệt đối cả scheme, host và port
const ALLOWED_ORIGINS = new Set<string>([
  "https://app.company.example",
  "https://admin.company.example",
]);

export function strictCorsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;

  // Luôn gắn Vary: Origin để đảm bảo CDN/Proxy tách biệt bộ nhớ đệm theo từng Origin
  res.setHeader("Vary", "Origin");

  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-CSRF-Token");
    res.setHeader("Access-Control-Max-Age", "600");
  }

  if (req.method === "OPTIONS") {
    // Từ chối yêu cầu preflight từ nguồn gốc không thuộc danh sách cho phép
    if (!origin || !ALLOWED_ORIGINS.has(origin)) {
      res.status(403).end();
      return;
    }
    res.status(204).end();
    return;
  }

  next();
}
```

---

## 6.5. Clickjacking, WebSockets, `postMessage` & Cô lập Chéo Nguồn gốc (`WSTG-CLNT-08..16`)

### 1. Chống Clickjacking Hiện đại (`WSTG-CLNT-08`)

**Clickjacking (UI Redressing)** nhúng trang đích vào một `<iframe>` trong suốt đặt chồng lên giao diện đánh lừa người dùng nhấn vào các nút hành động nhạy cảm (phê duyệt giao dịch, cấp quyền OAuth, tắt 2FA). Tiêu đề cũ `X-Frame-Options` (`DENY`, `SAMEORIGIN`) thiếu khả năng chỉ định danh sách nhiều tên miền hợp lệ và xử lý không đồng nhất trong trường hợp khung lồng nhiều tầng. Chuẩn phòng thủ hiện hành là sử dụng chỉ thị CSP **`frame-ancestors`**:
- `Content-Security-Policy: frame-ancestors 'none';` — Chặn nhúng hoàn toàn trên mọi trang (khuyến nghị mặc định cho trang đăng nhập, thanh toán, quản trị, màn hình chấp thuận OAuth).
- `Content-Security-Policy: frame-ancestors 'self' https://partner.example;` — Chỉ cho phép đúng các nguồn gốc trong chuỗi khung cha được phép nhúng; trình duyệt xác minh **toàn bộ chuỗi tổ tiên** (*ancestor chain*), không chỉ khung cha gần nhất.

### 2. Bảo mật Kênh WebSockets (`WSTG-CLNT-09`)

Một đặc tính giao thức rất dễ bị bỏ sót: **trình duyệt KHÔNG áp dụng kiểm tra CORS cho bước bắt tay nâng cấp WebSocket (`Upgrade: websocket`)**, nhưng lại **tự động đính kèm cookie phiên** của miền đích vào gói tin bắt tay `GET` đó. Nếu máy chủ WebSocket chỉ xác thực bằng cookie mà không kiểm tra header `Origin`, bất kỳ trang web bên ngoài nào cũng có thể thiết lập kết nối WebSocket hai chiều nhân danh người dùng — gọi là **Cross-Site WebSocket Hijacking (CSWSH)**.

Kiến trúc phòng thủ WebSocket bắt buộc áp dụng đồng thời bốn biện pháp:
1. Chỉ sử dụng kết nối mã hóa **`wss://`** (TLS 1.3), tuyệt đối không dùng `ws://`.
2. **Xác minh nghiêm ngặt header `Origin`** ngay tại tầng nâng cấp bắt tay HTTP theo đúng danh sách cho phép tĩnh (tương tự CORS allowlist).
3. Kết hợp xác thực bằng **mã thông báo chống CSRF dùng một lần (*one-time handshake ticket*)** hoặc **Bearer Token** truyền trong thông điệp xác thực đầu tiên thay vì phụ thuộc đơn thuần vào cookie tự động.
4. Áp dụng kiểm soát phân quyền (BOLA/BFLA), kiểm định lược đồ JSON và giới hạn tần suất (*rate limiting*) cho **từng khung thông điệp (*per-message*)** bên trong kênh WebSocket — không chỉ ở lúc mở kết nối.

### 3. Giao tiếp Liên Cửa sổ An toàn với `window.postMessage` (`WSTG-CLNT-10`)

API `postMessage` cho phép các cửa sổ, thẻ trình duyệt hoặc `<iframe>` khác nguồn gốc trao đổi thông điệp có cấu trúc. Hai lỗ hổng kinh điển của `postMessage` phát sinh từ việc **thiếu xác minh nguồn gốc ở bên nhận** (gây DOM XSS hoặc thay đổi trạng thái trái phép) và **đặt ký tự đại diện `targetOrigin = "*"` ở bên gửi** (làm rò rỉ token hoặc dữ liệu nhạy cảm cho cửa sổ lạ).

```typescript
const TRUSTED_WIDGET_ORIGIN = "https://checkout-widget.company.example";

// 1. Bên GỬI: Luôn chỉ định chính xác targetOrigin, tuyệt đối tránh "*" với dữ liệu nhạy cảm
function sendPaymentIntent(iframeWindow: Window, orderId: string, amountCents: number): void {
  iframeWindow.postMessage(
    { type: "INIT_CHECKOUT", orderId, amountCents },
    TRUSTED_WIDGET_ORIGIN
  );
}

// 2. Bên NHẬN: So khớp tuyệt đối event.origin, xác nhận nguồn và kiểm định cấu trúc dữ liệu
window.addEventListener("message", (event: MessageEvent) => {
  // Kiểm tra chính xác tuyệt đối (KHÔNG dùng startsWith/includes/indexOf)
  if (event.origin !== TRUSTED_WIDGET_ORIGIN) {
    return;
  }

  const data = event.data;
  if (
    typeof data !== "object" ||
    data === null ||
    data.type !== "CHECKOUT_COMPLETE" ||
    typeof data.receiptId !== "string"
  ) {
    return;
  }

  // Luôn kết xuất bằng textContent (an toàn DOM), không gán innerHTML
  const statusEl = document.getElementById("checkout-status");
  if (statusEl) {
    statusEl.textContent = `Đã xác nhận giao dịch: ${data.receiptId}`;
  }
});
```

### 4. Phòng chống XS-Leaks với Fetch Metadata & Cross-Origin Isolation (`COOP`/`COEP`/`CORP` — `WSTG-CLNT-16`)

**Cross-Site Leaks (XS-Leaks)** là nhóm kỹ thuật kênh kề phía trình duyệt suy luận trạng thái bí mật của người dùng tại Origin A (như đã đăng nhập chưa, có kết quả tìm kiếm hay không) thông qua các tín hiệu gián tiếp như thời gian phản hồi, số lượng khung con (`window.length`), sự kiện lỗi mạng hoặc bộ nhớ đệm trình duyệt.

Để phòng thủ toàn diện ở tầng trình duyệt hiện đại, kiến trúc sư AppSec triển khai bộ ba cơ chế cách ly chéo nguồn gốc và kiểm soát siêu dữ liệu yêu cầu:

| Tiêu đề Bảo mật | Giá trị Chuẩn Phòng thủ | Tác dụng Kiến trúc Trong Trình duyệt |
|---|---|---|
| **COOP** (*Cross-Origin-Opener-Policy*) | `same-origin` | Tách cửa sổ hiện tại vào một **Browsing Context Group** độc lập, cắt đứt hoàn toàn tham chiếu `window.opener` giữa các nguồn gốc khác nhau (chặn Reverse Tabnabbing & XS-Leaks qua thuộc tính cửa sổ). |
| **COEP** (*Cross-Origin-Embedder-Policy*) | `require-corp` hoặc `credentialless` | Yêu cầu mọi tài nguyên phụ được nhúng phải chủ động đồng ý qua CORP hoặc CORS; kết hợp với `COOP: same-origin` để kích hoạt **Cross-Origin Isolation** (cách ly tiến trình phần cứng chống kênh kề bộ nhớ như Spectre và mở khóa `SharedArrayBuffer` an toàn). |
| **CORP** (*Cross-Origin-Resource-Policy*) | `same-origin` hoặc `same-site` | Bảo vệ các tài nguyên nhạy cảm (ảnh riêng tư, tệp JSON, PDF) không bị bất kỳ trang web ngoài nào nhúng qua `<img>`/`<script>` ngay cả khi không dùng `fetch()`. |
| **Fetch Metadata** (`Sec-Fetch-Site`, `Sec-Fetch-Mode`, `Sec-Fetch-Dest`) | Kiểm tra phía máy chủ (chặn yêu cầu `Sec-Fetch-Site: cross-site` trên endpoint nhạy cảm) | Trình duyệt tự động gắn các tiêu đề cấm giả mạo (`Sec-*`), giúp máy chủ xây dựng **Resource Isolation Policy** chỉ với vài dòng middleware để chặn triệt để cả CSRF lẫn phần lớn kỹ thuật XS-Leaks. |

---

## 6.6. Góc nhìn Hiện đại Năm 2026 về Bảo mật Trình duyệt & Hệ sinh thái Web

:::modern2026 Đánh giá năm 2026: Strict CSP3, Trusted Types Phổ cập, Sanitizer API Bản địa & Tự động Cô lập Trình duyệt | status=evolved
So với giai đoạn WSTG v4.2 khi các cuộc kiểm thử phía trình duyệt chủ yếu tập trung vào việc vá từng lỗ hổng Reflected/Stored XSS thủ công, kiến trúc bảo mật trình duyệt năm 2026 đã chuyển dịch sâu sang **phòng thủ cấu trúc ở tầng Engine trình duyệt (*Browser-Enforced Structural Defenses*)**:

1. **Strict CSP3 + Trusted Types Trở thành Tiêu chuẩn Mặc định cho Ứng dụng Lớn:** Sự hội tụ hỗ trợ đầy đủ **Trusted Types API** trên các nhân trình duyệt lớn cùng bộ công cụ tự động kiểm định ở thời điểm build (như `tsec` cho TypeScript và ESLint security sinks) giúp các ứng dụng SPA quy mô hàng triệu dòng mã gần như loại bỏ triệt để toàn bộ lớp lỗi DOM XSS từ gốc.
2. **HTML Sanitizer API Bản địa (`Element.setHTML()`):** Thay vì phụ thuộc hoàn toàn vào thư viện JavaScript bên ngoài dễ bị lệch pha với bộ phân tích HTML5 của trình duyệt (gây Mutation XSS), chuẩn **HTML Sanitizer API** tích hợp trực tiếp vào trình duyệt đảm bảo quá trình làm sạch chạy chung một cây phân tích cú pháp với engine kết xuất DOM, đóng lại khe hở mXSS truyền thống.
3. **Cách ly Tiến trình Mặc định & Fetch Metadata Thay đổi Cục diện XS-Leaks/CSRF:** Việc mọi trình duyệt hiện đại mặc định bật **Site Isolation**, **Cookie Partitioning (CHIPS)**, xóa bỏ cookie bên thứ ba mặc định và gửi đầy đủ tiêu đề **Fetch Metadata (`Sec-Fetch-*`)** đã làm thu hẹp đáng kể bề mặt tấn công theo dõi và rò rỉ chéo nguồn gốc. Tuy nhiên, các bề mặt mới như **DOM Clobbering (`WSTG-CLNT-15`)**, **Client-Side Path Traversal (`WSTG-CLNT-17`)** và **Service Workers (`WSTG-CLNT-18`)** lại nổi lên đòi hỏi các bài kiểm thử chuyên sâu hơn trong WSTG hiện đại.
4. **Cơ chế Bảo vệ Chuỗi cung ứng Script phía Trình duyệt:** Trước làn sóng tấn công chuỗi cung ứng vào script bên thứ ba (Magecart/e-skimming), các ứng dụng tài chính và thương mại điện tử (theo chuẩn PCI DSS v4.0 mục 6.4.3 & 11.6.1) bắt buộc kết hợp **Strict CSP + Subresource Integrity (SRI) + giám sát toàn vẹn DOM/Script theo thời gian thực**.
:::

---

## 6.7. Danh mục Kiểm chứng Phòng thủ Chương 6

- [ ] **Chống XSS & Mutation XSS (`WSTG-INJT-01/02`, `WSTG-CLNT-01`):** Sử dụng tự động mã hóa theo ngữ cảnh của framework; cấm các escape hatch HTML thô nếu chưa đi qua DOMPurify (hoặc Sanitizer API); kiểm định danh sách cho phép giao thức URL (`https:`/`http:`) trước khi gán `href`/`location`; triển khai **Trusted Types** (`require-trusted-types-for 'script'`) để khóa cứng toàn bộ DOM Sinks nguy hiểm.
- [ ] **Chính sách CSP Level 3 Nghiêm ngặt:** Triển khai Strict CSP dùng cryptographic nonce ngẫu nhiên 128-bit cho từng phản hồi + `'strict-dynamic'`, kết hợp `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'` và theo dõi báo cáo vi phạm qua `Reporting-Endpoints`.
- [ ] **Cấu hình CORS Chính xác (`WSTG-CLNT-07`):** Chỉ sử dụng danh sách cho phép khớp tuyệt đối (`exact-match allowlist`), cấm phản chiếu `Origin` tùy ý khi bật `Access-Control-Allow-Credentials: true`, từ chối `Origin: null`, không dùng regex lỏng lẻo, luôn đính kèm `Vary: Origin`.
- [ ] **Bảo vệ Clickjacking, WebSockets & `postMessage` (`WSTG-CLNT-08..10`):** Khóa nhúng khung bằng CSP `frame-ancestors`; chỉ dùng `wss://`, xác minh `Origin` và dùng ticket/token xác thực cho WebSocket handshake kèm phân quyền từng thông điệp; luôn đặt `targetOrigin` tường minh khi gọi `postMessage` và so khớp tuyệt đối `event.origin` bên nhận.
- [ ] **Chống XS-Leaks & Cross-Origin Isolation (`WSTG-CLNT-16`):** Triển khai `COOP: same-origin`, `CORP: same-origin`/`same-site` (và `COEP` cho trang yêu cầu cách ly mạnh); triển khai bộ lọc **Fetch Metadata (`Sec-Fetch-Site`)** phía máy chủ nhằm cô lập tài nguyên nhạy cảm khỏi yêu cầu chéo site.
