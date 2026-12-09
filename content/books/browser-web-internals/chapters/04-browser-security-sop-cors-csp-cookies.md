# Chương 4: Kiến trúc Bảo mật Trình duyệt — SOP, CORS, CSP, Cookies & Isolation

Khác với ứng dụng desktop truyền thống vốn chỉ chạy mã nguồn đã được người dùng tin tưởng cài đặt trên máy, trình duyệt web cho phép bạn mở một liên kết bất kỳ từ email hay công cụ tìm kiếm và **chạy ngay mã JavaScript lạ chỉ trong vài mili-giây** — ngay bên cạnh tab đang đăng nhập tài khoản ngân hàng, Gmail hay bảng điều khiển đám mây nội bộ của công ty. Để hệ sinh thái mở đó không biến thành thảm họa mất cắp dữ liệu hàng loạt, trình duyệt thực thi một mô hình phòng thủ nhiều lớp ngay tại máy khách: **Same-Origin Policy (SOP)**, **CORS**, **Content Security Policy (CSP)**, **Trusted Types**, **Cookies bảo mật** và bộ ba **CORP / COEP / COOP**.

Đây cũng là khu vực chứa nhiều lỗ hổng cấu hình sai nghiêm trọng nhất khi đưa ứng dụng ra môi trường sản xuất: từ việc bật phản chiếu `Access-Control-Allow-Origin` bừa bãi, thiếu `Vary: Origin` gây đầu độc cache CDN, nhầm lẫn giữa **Same-Site** và **Same-Origin**, cho tới việc tin vào whitelist tên miền CSP cũ kỹ dễ dàng bị vượt qua qua JSONP. Chương này giải phẫu toàn bộ cơ chế thực thi tầng trình duyệt và các cạm bẫy bảo mật năm 2026 (đồng thời đối chiếu với quy trình kiểm thử xâm nhập tại **OWASP WSTG (`owasp-wstg`, Ch.06)**).

---

## 4.1. Same-Origin Policy (SOP) & Ranh giới Same-Origin vs Same-Site

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy đặt mình vào vị trí tác giả trình duyệt Netscape năm 1995: một người dùng đang mở tab `https://bank.example.com` (đã đăng nhập qua Cookie phiên), đồng thời bấm vào một bài viết trên `https://blog.attacker.tld`. Trang `blog.attacker.tld` hoàn toàn có thể chèn mã JavaScript chạy lệnh `fetch("https://bank.example.com/api/balance")`. Vì Cookie thuộc về `bank.example.com`, trình duyệt tự động gắn Cookie phiên của nạn nhân lên yêu cầu đó! Nếu không có rào chắn ngăn chặn, `blog.attacker.tld` sẽ đọc được toàn bộ số dư tài khoản của nạn nhân chỉ bằng một vòng lặp JS!

**Same-Origin Policy (SOP)** ra đời để giải quyết đúng bài toán đó: quy định ranh giới tin cậy cơ bản nhất của Web là **Origin**, và mặc định khóa chặt quyền *đọc* dữ liệu giữa các Origin khác nhau.

### Lớp 2 — Giải phẫu Quy tắc `(scheme, host, port)` & Bất đối xứng Read/Write/Embed

Hai URL chỉ được xem là **Same-Origin** khi trùng khớp **tuyệt đối cả ba thành phần**:

$$\text{Origin}(U) = \langle \text{scheme},\; \text{host},\; \text{port} \rangle$$

Hãy kiểm tra bảng đối chiếu chuẩn xác với Origin gốc **`https://app.example.com:443`** — nơi ngay cả các lập trình viên lâu năm cũng hay nhầm lẫn với khái niệm **Same-Site**:

| URL So sánh | Trùng `scheme`? | Trùng `host`? | Trùng `port`? | Same-Origin? | Same-Site? (Dùng cho Cookie & Fetch Metadata) |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `https://app.example.com/settings` | Có (`https`) | Có | Có (`443` ngầm định) | **Có (Same-Origin)** | **Có (Same-Site)** |
| `http://app.example.com/settings` | **Không** (`http`) | Có | **Không** (`80`) | **Cross-Origin** | **Cross-Site!** (Từ chuẩn Schemeful Same-Site, khác scheme là Cross-Site!) |
| `https://api.example.com/v1` | Có | **Không** (`api` $\neq$ `app`) | Có | **Cross-Origin** | **Có (Same-Site)** — cùng `eTLD+1` là `example.com`! |
| `https://app.example.com:8443/api` | Có | Có | **Không** (`8443` $\neq$ `443`) | **Cross-Origin** | **Có (Same-Site)** — cổng không tính vào ranh giới Site! |
| `https://alice.github.io` vs `https://bob.github.io` | Có | **Không** | Có | **Cross-Origin** | **Cross-Site!** — vì `github.io` nằm trong **Public Suffix List (PSL)** làm `eTLD`! |

> **Khái niệm `eTLD+1` và Public Suffix List (PSL):** Nếu chỉ cắt hai nhãn cuối của tên miền để làm "Site" thì `alice.github.io` và `bob.github.io` sẽ bị gom chung thành `github.io`, cho phép trang web của Alice chia sẻ Cookie sang trang của Bob! Trình duyệt tích hợp danh sách **Public Suffix List** (`co.uk`, `com.vn`, `github.io`, `netlify.app`, `herokuapp.com`) để biết chính xác ranh giới đăng ký độc lập (**Registrable Domain / `eTLD+1`**) nằm ở đâu.

Điểm gây bối rối lớn thứ hai của **SOP** là **tính bất đối xứng giữa Ghi, Nhúng và Đọc**:

1. **Cross-Origin WRITES thường ĐƯỢC PHÉP mặc định:** Một trang độc hại có thể tạo `<form action="https://bank.com/transfer" method="POST">` và gọi `form.submit()` để gửi yêu cầu chuyển tiền tới ngân hàng, hoặc mở `window.open(...)` / chuyển hướng trang. Đó là lý do SOP tự nó **không ngăn được tấn công CSRF** — phải dùng Cookie `SameSite`, Anti-CSRF Token và Fetch Metadata (`Sec-Fetch-Site`)!
2. **Cross-Origin EMBEDS thường ĐƯỢC PHÉP mặc định:** Bạn có thể nhúng `<img src="https://other.com/a.png">`, `<script src="https://cdn.com/lib.js">`, `<link rel="stylesheet">`, `<video>`, hoặc `<iframe>` từ miền khác (trừ khi máy chủ kia chặn bằng `CORP` hoặc `CSP frame-ancestors`).
3. **Cross-Origin READS bị CHẶN TUYỆT ĐỐI theo mặc định:**
   - JavaScript trên `a.com` **không thể** đọc body phản hồi của `fetch("https://b.com/data")` hay XMLHttpRequest.
   - Không thể đọc `iframe.contentWindow.document` nếu iframe khác Origin (trừ khi liên lạc một chiều không gian qua `postMessage`).
   - **Canvas Tainting:** Nếu bạn vẽ một tấm ảnh từ `other.com` (không có header CORS) lên thẻ `<canvas>`, `<canvas>` đó bị gắn cờ *tainted (nhiễm bẩn)* — trình duyệt vẫn hiển thị ảnh bình thường cho mắt người xem, nhưng sẽ **ném lỗi `SecurityError`** ngay nếu JavaScript gọi `ctx.getImageData()` hay `canvas.toDataURL()` để đọc trộm từng pixel!

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong thập kỷ qua, Web từng có hai vết nứt lịch sử trong ranh giới Origin: một là `document.domain` cho phép hai subdomain tự hạ cấp Origin về miền cha chung (`example.com`), và hai là lỗi **XS-Leaks** suy đoán độ dài phản hồi hoặc trạng thái đăng nhập thông qua thời gian tải ảnh/cache hay số lượng khung hình `window.frames.length`. Đến năm **2026**, trình duyệt mặc định vô hiệu hóa setter `document.domain` (nhờ `Origin-Agent-Cluster: ?1`), đồng thời **HTTP Cache Partitioning** phân vùng bộ đệm theo khóa kép `(Top-Level Site, Resource URL)` để trang độc hại không còn thăm dò được xem nạn nhân đã từng truy cập trang web nhạy cảm nào trước đó qua tốc độ cache hit.

---

## 4.2. Giao thức CORS: Simple Request vs Preflight `OPTIONS` & Cạm bẫy Credentials

### Lớp 1 — Bài toán & Trực giác Thực tế

SOP bảo vệ người dùng rất tốt, nhưng kiến trúc ứng dụng hiện đại tách rời Frontend (`https://app.example.com`) và Backend API (`https://api.example.com` — **Cross-Origin**!). Làm sao máy chủ `api.example.com` có thể nói với trình duyệt rằng: *"Tôi cho phép riêng mã JavaScript đến từ `https://app.example.com` được đọc phản hồi JSON của API này, nhưng vẫn cấm tất cả các trang web lạ khác"*? Đó chính là nhiệm vụ của **CORS (Cross-Origin Resource Sharing)** trong đặc tả WHATWG Fetch.

### Lớp 2 — Giải phẫu Luồng Simple Request vs Preflight `OPTIONS`

CORS phân chia mọi yêu cầu `fetch`/`XHR` chéo nguồn thành **hai đường ống hoàn toàn khác nhau**:

```text
  [A] SIMPLE REQUEST (VD: GET/POST form chuẩn, không custom header)
      Trình duyệt ──(1. Gửi thẳng GET/POST + Origin: https://app.example.com)──▶ API Server
      API Server  ──(2. Trả 200 OK + Access-Control-Allow-Origin: https://app.example.com)──▶ Trình duyệt
      ==> Nếu thiếu header ACAO khớp: Request VẪN ĐÃ CHẠY ở Server, nhưng trình duyệt vứt bỏ body & báo lỗi JS!

  [B] PREFLIGHTED REQUEST (VD: PUT/DELETE, Content-Type: application/json, hoặc Authorization / X-Token)
      Trình duyệt ──(1. OPTIONS /api/order + Origin + Access-Control-Request-Method/Headers)──▶ API Server
      API Server  ──(2. 204 No Content + ACAO + Allow-Methods + Allow-Headers + Max-Age)──────▶ Trình duyệt
      (Chỉ khi Bước 2 hợp lệ thì Bước 3 mới được phép rời khỏi máy khách!)
      Trình duyệt ──(3. Gửi POST /api/order thật kèm JSON body)──────────────────────────────▶ API Server
```

Tại sao phải tốn thêm một vòng **Preflight `OPTIONS`** cho `DELETE` hay `Content-Type: application/json`? Vì các máy chủ cũ xây dựng từ thời trước khi có CORS mặc định tin rằng trình duyệt chỉ có thể tạo ra các yêu cầu `GET` hoặc `POST` kiểu biểu mẫu (`application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain`) mà thôi! Do đó:
- Một yêu cầu chỉ được coi là **Simple Request** (bỏ qua bước `OPTIONS`) khi thỏa đồng thời cả 3 điều kiện:
  1. Phương thức nằm trong `{GET, HEAD, POST}`.
  2. Chỉ dùng các header trong danh sách an toàn (*CORS-safelisted request headers* như `Accept`, `Accept-Language`, `Content-Language`, `Content-Type`, và giá trị không vượt quá giới hạn byte nhất định).
  3. Nếu có `Content-Type`, giá trị bắt buộc phải là một trong 3 kiểu biểu mẫu cổ điển: `application/x-www-form-urlencoded`, `multipart/form-data`, hoặc `text/plain`.
- Chỉ cần bạn thêm `Content-Type: application/json` hoặc bất kỳ header tùy chỉnh nào (`Authorization`, `X-API-Key`), trình duyệt **bắt buộc phải hỏi xin phép trước bằng `OPTIONS`** để tránh gửi nhầm lệnh làm thay đổi dữ liệu lên các API không ngờ tới!

:::concept Bốn Cạm bẫy Cấu hình CORS Nguy hiểm Ngoài Thực tế
1. **Lỗi Kết hợp `Access-Control-Allow-Origin: *` với `Access-Control-Allow-Credentials: true`:**
   Đặc tả Fetch **cấm tuyệt đối** trả về dấu sao `*` khi yêu cầu có gửi kèm credentials (`fetch(url, { credentials: "include" })` mang Cookie/HTTP Auth). Trình duyệt sẽ từ chối ngay lập tức để ngăn máy chủ vô tình mở toang dữ liệu có xác thực cho toàn bộ Internet. Máy chủ bắt buộc phải đối chiếu `Origin` đến với một **whitelist cứng** rồi mới phản hồi chính xác Origin đó.
2. **Phản chiếu mù quáng `Origin` (Blind Origin Reflection):**
   Một số lập trình viên lười kiểm tra whitelist và viết `res.setHeader("Access-Control-Allow-Origin", req.headers.origin)` kèm `Allow-Credentials: true`! Hành vi này tương đương vô hiệu hóa hoàn toàn SOP trên API có xác thực — bất kỳ trang độc hại `https://evil.tld` nào cũng đọc trộm được toàn bộ API của nạn nhân! Tương tự, lỗi kiểm tra regex lỏng lẻo như `/example\.com$/` dễ dàng bị vượt qua bằng tên miền `https://attackexample.com`.
3. **Bẫy Đầu độc Cache CDN vì thiếu `Vary: Origin`:**
   Khi máy chủ trả về giá trị động cho `Access-Control-Allow-Origin` (ví dụ lúc trả `https://app.example.com`, lúc trả `https://admin.example.com`) mà **quên gửi kèm header `Vary: Origin`**, CDN hoặc Reverse Proxy ở giữa sẽ lưu bản phản hồi dành cho `app.example.com` vào cache và phát lại cho request từ `admin.example.com`, khiến trình duyệt phía client từ chối CORS lỗi khó hiểu!
4. **CORS không thể ngăn chặn nếu dùng phương thức Simple GET/POST không kiểm tra CSRF:**
   Nhớ rằng với Simple Request, trình duyệt gửi thẳng request tới backend **trước khi** kiểm tra header phản hồi `ACAO`. Vì vậy, các endpoint làm thay đổi trạng thái (state-changing) tuyệt đối không chỉ dựa vào CORS để chống tấn công, mà phải dùng `Content-Type: application/json`, token CSRF hoặc kiểm tra header `Sec-Fetch-Site`.
:::

Dưới đây là đoạn mã Node.js/Express chuẩn hóa kiểm tra CORS chặt chẽ với whitelist cố định và caching `Preflight` qua `Access-Control-Max-Age`:

```javascript
const ALLOWED_ORIGINS = new Set([
  "https://app.example.com",
  "https://staging.example.com",
]);

function strictCorsMiddleware(req, res, next) {
  const origin = req.headers.origin;
  // Luôn khai báo Vary: Origin bất kể có khớp hay không để ngăn CDN cache lẫn lộn!
  res.setHeader("Vary", "Origin");

  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-CSRF-Token");
    // Giảm số lần gửi Preflight OPTIONS dư thừa bằng cách cache 600 giây (trình duyệt giới hạn trần ~2h-24h)
    res.setHeader("Access-Control-Max-Age", "600");
  }

  if (req.method === "OPTIONS") {
    // Lưu ý: Trên thực tế một số trình duyệt giới hạn Max-Age tối đa (Chrome trần 7200s = 2 giờ, Firefox 86400s)
    return res.status(origin && ALLOWED_ORIGINS.has(origin) ? 204 : 403).end();
  }
  next();
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Mặc dù `Access-Control-Max-Age` có thể nhận giá trị lớn, Chrome/Chromium vẫn áp đặt trần **tối đa `7200` giây ($2$ giờ)** cho cache preflight để không lưu sai quyền quá lâu, và đặc biệt **khóa cache Preflight theo khóa kép `(Origin, Target URL)`** — tức là chỉ cần thay đổi query string `?page=2` sang `?page=3` là trình duyệt phải gửi lại một bản tin `OPTIONS` mới! Thiết kế API REST sạch với đường dẫn cố định và dùng **Fetch Metadata (`Sec-Fetch-Site`, `Sec-Fetch-Mode`, `Sec-Fetch-Dest`)** trên máy chủ (các header do trình duyệt tự chèn và JS bị cấm giả mạo!) giúp chặn đứng yêu cầu Cross-Site nguy hiểm ngay từ tầng edge proxy chỉ với vài dòng luật.

---

## 4.3. Content Security Policy (CSP Level 3) & Trusted Types Chống XSS

### Lớp 1 — Bài toán & Trực giác Thực tế

SOP và CORS bảo vệ trang web này khỏi trang web khác. Nhưng chuyện gì xảy ra nếu **chính trang web của bạn** mắc lỗ hổng tiêm mã JavaScript (**Cross-Site Scripting — XSS**), ví dụ vô tình render `<script>stealTokens()</script>` từ bình luận người dùng hoặc gán chuỗi độc vào `element.innerHTML`? Khi mã độc chạy bên trong chính Origin của bạn, SOP trở thành vô nghĩa — mã độc có toàn quyền gọi mọi API nội bộ với danh nghĩa người dùng!

**Content Security Policy (CSP)** là lớp phòng thủ theo chiều sâu (*Defense-in-Depth*) cuối cùng ở trình duyệt: máy chủ ra lệnh trực tiếp cho công cụ thực thi của trình duyệt chỉ được phép chạy đúng những đoạn script được ký duyệt hợp lệ và khóa chặt nơi dữ liệu được phép gửi đi.

### Lớp 2 — Giải phẫu Tiến hóa từ CSP Whitelist → Nonce + `'strict-dynamic'` + Trusted Types

Nhiều hệ thống cũ vẫn cấu hình CSP dạng danh sách trắng tên miền như `script-src 'self' https://cdn.jsdelivr.net https://www.googletagmanager.com`. Mô hình **Host-based Allowlist** này năm 2026 bị xem là **thất bại về mặt bảo mật** vì ba lý do:
1. Kẻ tấn công chỉ cần lợi dụng một điểm cuối **JSONP** hoặc tải thư viện cũ (như AngularJS 1.x có *template injection*) nằm ngay trên các CDN công cộng có trong whitelist để chạy mã tùy ý mà không vi phạm tên miền!
2. Nếu trang của bạn chứa một điểm chuyển hướng mở (*Open Redirect*) trên `'self'`, kẻ tấn công có thể mượn đường dẫn nội bộ nhảy sang script ngoài trong một số kịch bản path matching lỏng lẻo.

Để giải quyết tận gốc, chuẩn **CSP Level 3** sử dụng **Mã dùng một lần Mật mã (*Cryptographic Nonce*)** kết hợp **`'strict-dynamic'`**, và khóa chặt thêm bằng **Trusted Types**:

```http
HTTP/1.1 200 OK
Content-Security-Policy:
  default-src 'self';
  script-src 'nonce-R4nd0mB64TokenPerRequest991a' 'strict-dynamic' https: 'unsafe-inline';
  object-src 'none';
  base-uri 'none';
  frame-ancestors 'none';
  require-trusted-types-for 'script';
```

Hãy bóc tách ý nghĩa chính xác của từng chỉ thị trong header chuẩn 2026 trên:
1. **`'nonce-<random>'`:** Với **mỗi** phản hồi HTTP HTML, máy chủ sinh một chuỗi ngẫu nhiên mật mã tối thiểu $128\text{ bit}$ chưa từng lặp lại (tuyệt đối không cache chung HTML tĩnh có cùng `nonce` trên CDN!). Chỉ những thẻ `<script nonce="R4nd0mB64...">` mang đúng mã này mới được Blink/Gecko/WebKit biên dịch thực thi; mọi thẻ `<script>alert(1)</script>` hay `<img onerror="...">` do XSS tiêm vào đều bị **từ chối câm lặng tại Parser**.
2. **`'strict-dynamic'`:** Giải quyết ác mộng bảo trì khi một script hợp lệ (như Google Analytics hay module loader) tự động tạo ra thẻ `<script>` con qua `document.createElement('script')`. Khi có `'strict-dynamic'`, lòng tin được **truyền tiếp** cho các script tạo ra từ một script đã có `nonce` hợp lệ, đồng thời trình duyệt **tự động bỏ qua** các nguồn tên miền whitelist và bỏ qua `'unsafe-inline'` (từ khóa `'unsafe-inline'` và `https:` trong ví dụ trên chỉ đóng vai trò fallback cho các trình duyệt cổ đại không hỗ trợ CSP3!).
3. **`object-src 'none'` & `base-uri 'none'`:** Khóa chặt hai cánh cửa phụ kinh điển: ngăn nhúng Flash/PDF/plugin qua `<object>`/`<embed>`, và ngăn kẻ tấn công tiêm thẻ `<base href="https://evil.tld/">` để lái toàn bộ đường dẫn `<script src="/app.js">` tương đối sang máy chủ của kẻ tấn công!
4. **`frame-ancestors 'none'`:** Thay thế hoàn toàn header cũ `X-Frame-Options: DENY` để chống tấn công đánh lừa nhấp chuột (**Clickjacking**) bằng cách cấm mọi trang khác nhúng trang hiện tại vào `<iframe>`.
5. **`require-trusted-types-for 'script'` (Trusted Types):** CSP chặn được thẻ `<script>` mới, nhưng nếu mã JS hợp pháp sẵn có trên trang lại mắc lỗi **DOM XSS** (ví dụ `box.innerHTML = location.hash` hoặc `eval(userInput)`), CSP truyền thống bất lực! **Trusted Types** nâng cấp trình duyệt lên mức kiểm tra kiểu chặt: các hàm sink nguy hiểm (`innerHTML`, `outerHTML`, `document.write`, `script.src`, `eval`) sẽ **ném `TypeError` và từ chối chạy** nếu bạn truyền vào một chuỗi `string` thông thường — buộc lập trình viên phải đi qua một `TrustedTypePolicy` tập trung (đã được kiểm toán với DOMPurify) để tạo đối tượng `TrustedHTML` hoặc `TrustedScriptURL`:

```javascript
// Khi header bật `require-trusted-types-for 'script'`, dòng dưới đây sẽ BỊ CHẶN bằng TypeError!
// document.getElementById("bio").innerHTML = "<img src=x onerror=alert(1)>"; // TypeError!

// Bắt buộc tạo Policy tập trung để làm sạch HTML trước khi đưa vào sink
if (window.trustedTypes && trustedTypes.createPolicy) {
  const sanitizePolicy = trustedTypes.createPolicy("app-html-sanitizer", {
    createHTML: (dirtyInput) => {
      // Thực tế gọi DOMPurify.sanitize(dirtyInput, { RETURN_TRUSTED_TYPE: false })
      return dirtyInput.replace(/[<>]/g, (ch) => (ch === "<" ? "&lt;" : "&gt;"));
    }
  });

  const safeHtml = sanitizePolicy.createHTML(userBioString); // Trả về đối tượng TrustedHTML
  document.getElementById("bio").innerHTML = safeHtml;       // Trình duyệt CHO PHÉP chạy!
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Triển khai CSP `nonce` cho ứng dụng MPA hoặc SSR (Next.js, Remix, Go/Rust templates) khá dễ dàng, nhưng với **SPA thuần tĩnh** phục vụ file `index.html` cố định từ CDN/S3 không qua server động, bạn không thể chèn `nonce` thay đổi theo từng request nếu không có Edge Worker (Cloudflare Workers / Lambda@Edge) sửa header & HTML ngay tại biên. Giải pháp thay thế sạch cho SPA tĩnh không dùng Edge Worker là sử dụng **SHA-256 Hash (`'sha256-...'`)** cho đoạn script khởi tạo cố định kèm `'strict-dynamic'`, kết hợp bật trước chế độ **`Content-Security-Policy-Report-Only`** với endpoint `Reporting-Endpoints` để thu thập cảnh báo vi phạm trước khi chuyển sang cưỡng chế chặn thật.

---

## 4.4. Cookies Bảo mật (`HttpOnly`, `Secure`, `SameSite`, `__Host-`) & Bộ Ba `CORP/COEP/COOP`

### Lớp 1 — Bài toán & Trực giác Thực tế

Cookie là cơ chế lưu trạng thái phiên lâu đời nhất của Web, đồng thời cũng là nguồn gốc của hàng loạt lỗ hổng đánh cắp phiên qua XSS, nghe lén mạng Wi-Fi công cộng, tấn công **CSRF**, và ghi đè cookie từ tên miền phụ bị chiếm quyền (*Subdomain Takeover*). Trong khi đó, các website hiện đại cần thêm hàng rào kiểm soát cách cửa sổ pop-up (`window.open`) và tài nguyên tĩnh (`<img>`, `<script>`) tương tác giữa các tiến trình để khóa kênh kề Spectre/XS-Leaks.

### Lớp 2 — Giải phẫu Các Thuộc tính Bảo mật Cookie & Bộ Ba `CORP/COEP/COOP`

Mỗi cookie phiên đăng nhập chuẩn sản xuất năm 2026 phải mang cấu hình mẫu tối thiểu như sau:

```http
Set-Cookie: __Host-sid=9f8a7b6c5d4e; Path=/; Secure; HttpOnly; SameSite=Lax
```

Hãy phân tích tác dụng chính xác của từng cờ và bẫy tiềm ẩn:

1. **`HttpOnly`:** Khóa cookie khỏi tầm với của JavaScript (`document.cookie` không nhìn thấy cookie này). Ngay cả khi trang web chẳng may bị XSS, kẻ tấn công cũng không thể đọc thẳng token phiên để mang sang máy khác dùng.
2. **`Secure`:** Trình duyệt chỉ gửi cookie này qua kênh mã hóa **HTTPS** (ngoại lệ duy nhất cho `localhost` khi phát triển). Tuy nhiên, một chi tiết lịch sử nguy hiểm là trước đây một trang `http://` vẫn có thể *ghi đè* cookie không có tiền tố đặc biệt; do đó phải dùng tiền tố!
3. **Tiền tố Cookie (`__Host-` và `__Secure-`):**
   - `__Secure-`: Ép trình duyệt **từ chối nhận cookie** nếu thiếu cờ `Secure` hoặc không đến từ HTTPS.
   - **`__Host-` (Chuẩn vàng cho Session Cookie):** Đòi hỏi ba điều kiện khắt khe: (a) phải có `Secure`, (b) **BẮT BUỘC `Path=/`**, và (c) **TUYỆT ĐỐI KHÔNG ĐƯỢC CÓ thuộc tính `Domain`**. Nhờ cấm đặt `Domain`, cookie bị khóa chặt vào **duy nhất đúng một host** (`app.example.com`), làm vô hiệu hoàn toàn kịch bản một blog cũ bỏ hoang ở `old-blog.example.com` bị kẻ xấu chiếm quyền rồi ghi đè `Set-Cookie: sid=attacker_session; Domain=.example.com` (*Session Fixation*)!
4. **`SameSite=Strict | Lax | None`:**
   - `Strict`: Không bao giờ gửi cookie khi yêu cầu xuất phát từ một Site khác — kể cả khi người dùng bấm vào một đường link bình thường từ Google Search sang trang của bạn (người dùng sẽ thấy mình bị đăng xuất ở lần mở tab đầu tiên!).
   - `Lax` (Mặc định của mọi trình duyệt hiện đại khi không khai báo `SameSite`): Chặn gửi cookie trong các yêu cầu ngầm chéo trang (`<form method="POST">`, `<img src>`, `fetch` cross-site), nhưng **cho phép gửi cookie trong điều hướng cấp cao nhất dùng phương thức an toàn** (như bấm link `<a href>` tới trang của bạn). Lưu ý tinh tế của Chromium: các cookie *không khai báo* `SameSite` được nâng ngầm lên `Lax` nhưng có ngoại lệ `Lax+POST` kéo dài $2$ phút đầu tiên sau khi cấp cookie để không làm gãy các luồng đăng nhập SSO/OIDC dùng `form_post` cũ — **luôn ghi tường minh `SameSite=Lax` để tắt ngoại lệ `2` phút này**!
   - `None`: Cho phép gửi cookie trong mọi ngữ cảnh chéo trang (ví dụ widget nhúng trong `<iframe>` bên thứ ba), nhưng **BẮT BUỘC đi kèm cờ `Secure`** (và năm 2026 thường cần thêm **`Partitioned`** — xem Chương 6).

Bên cạnh Cookie, bộ ba header **Cross-Origin Isolation & Resource Protection** hoàn thiện hàng rào cô lập tiến trình:

| HTTP Response Header | Mục đích & Phạm vi Bảo vệ | Giá trị Chuẩn Thực tế |
| :--- | :--- | :--- |
| **`Cross-Origin-Resource-Policy` (`CORP`)** | Bảo vệ tài nguyên tĩnh (`<img>`, `<script>`, JSON) trên máy chủ của *bạn* khỏi bị trang *khác* nhúng hoặc nạp vào chung không gian địa chỉ Renderer (chống Spectre). | `same-origin` (khắt khe nhất), `same-site`, hoặc `cross-origin` (bắt buộc cho CDN công cộng phục vụ trang bật COEP). |
| **`Cross-Origin-Embedder-Policy` (`COEP`)** | Áp đặt lên trang của *bạn*: cấm trang tự ý nhúng mọi tài nguyên cross-origin trừ khi tài nguyên đó đồng ý rõ ràng qua CORS hoặc header `CORP: cross-origin`. | `require-corp` hoặc `credentialless` (tước cookie của subresource thay vì đòi hỏi header `CORP`). |
| **`Cross-Origin-Opener-Policy` (`COOP`)** | Cắt đứt tham chiếu `window.opener` và tách nhóm tiến trình duyệt (**Browsing Context Group**) khi trang của bạn mở pop-up hoặc bị trang khác mở bằng `window.open()`. | `same-origin` (tách hoàn toàn), `same-origin-allow-popups` (hữu ích cho nút đăng nhập OAuth Pop-up!). |

### Lớp 3 — Đánh giá 2026 & Trade-offs

:::modern2026 Mô hình Phòng thủ Trình duyệt Toàn diện Năm 2026 | status=valid
Kiến trúc bảo mật trình duyệt năm 2026 không còn đặt cược vào một lớp chắn đơn lẻ mà vận hành theo mô hình **tương hợp nhiều tầng**:
- **Ngăn đọc dữ liệu chéo nguồn:** Site Isolation/OOPIF + ORB (Ch.01) + SOP/CORS nghiêm ngặt với `Vary: Origin`.
- **Ngăn thực thi mã độc nội bộ:** CSP Level 3 (`'nonce-...' 'strict-dynamic'`, `object-src 'none'`, `base-uri 'none'`) + **Trusted Types** chặn DOM XSS ở cấp engine.
- **Ngăn đánh cắp/giả mạo phiên:** `__Host-` Cookie (`Secure`, `HttpOnly`, `SameSite=Lax`) + kiểm tra header `Sec-Fetch-Site` (`same-origin` / `same-site` / `cross-site`) ở phía máy chủ.
- **Đánh đổi vận hành thực tế:** Bật `COOP: same-origin` cùng `COEP: require-corp` mở khóa `SharedArrayBuffer` cho WebAssembly đa luồng (FFmpeg.wasm, SQLite OPFS, game engine), nhưng đồng thời cắt đứt giao tiếp với các cửa sổ pop-up thanh toán/OAuth khác nguồn nếu không cấu hình khéo sang `same-origin-allow-popups` hoặc chuyển luồng xác thực sang dạng redirect toàn trang.
:::

---

## Tóm tắt Chương 4

1. **Same-Origin** yêu cầu trùng khít `(scheme, host, port)`, trong khi **Same-Site** kiểm tra `(scheme, eTLD+1)` dựa trên **Public Suffix List**; SOP mặc định cho phép gửi/nhúng nhưng chặn đọc chéo nguồn.
2. **CORS** phân biệt **Simple Request** và **Preflight `OPTIONS`**; máy chủ tuyệt đối không kết hợp `*` với `Allow-Credentials: true`, không phản chiếu mù `Origin`, và luôn gửi `Vary: Origin`.
3. **CSP Level 3** dùng `'nonce-...'` + `'strict-dynamic'` thay thế domain allowlist dễ bị vượt qua, kết hợp **Trusted Types** khóa mọi DOM XSS sink ở runtime.
4. Cookie chuẩn bảo mật dùng tiền tố **`__Host-` + `Secure` + `HttpOnly` + `SameSite=Lax`**, trong khi bộ ba **`CORP`/`COEP`/`COOP`** bảo vệ ranh giới tiến trình và mở khóa `SharedArrayBuffer`.

Ở **Chương 5**, chúng ta sẽ khám phá tầng lưu trữ phía máy khách và bộ proxy mạng lập trình được bên trong trình duyệt: **IndexedDB, OPFS, Cache Storage và Vòng đời Service Worker Offline-First**.
