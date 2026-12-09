# Chương 0: Hành trình Đầu–Cuối Khi Nhập URL & Bản đồ Kiến trúc Trình duyệt

Trong con mắt của phần lớn lập trình viên ứng dụng web, trình duyệt là một "môi trường chạy HTML/CSS/JavaScript" có sẵn như phép màu: bạn viết vài thẻ giao diện, gọi `fetch("/api/profile")`, đính kèm vài hiệu ứng CSS và giao diện xuất hiện trước mắt người dùng. Thế nhưng ngay khi ứng dụng lớn dần lên, hàng loạt hiện tượng khó lý giải bắt đầu xuất hiện: hoạt ảnh bị giật khựng dù CPU chỉ chạy 25%, một thẻ `<iframe>` nhúng từ bên thứ ba bỗng không đọc được `SharedArrayBuffer`, phiên bản JavaScript mới đã deploy lên server nhưng trình duyệt của người dùng vẫn giữ mãi bản cũ vì Service Worker, hoặc một yêu cầu API hợp lệ bị từ chối ngay tại máy khách trước khi kịp gửi tới backend.

Ở cấp độ kỹ sư hệ thống, trình duyệt web năm 2026 không phải là một chương trình đọc văn bản đơn giản. Nó là một **hệ điều hành thu nhỏ chạy trên nhiều tiến trình**, gánh cùng lúc bốn vai trò xung đột gay gắt: (1) một **máy khách mạng tốc độ cao** giao tiếp qua DNS/TLS 1.3/HTTP/2–3; (2) một **hộp cát bảo mật khắc nghiệt** sẵn sàng thực thi mã JavaScript không đáng tin cậy từ hàng triệu trang web lạ mà không để lộ dữ liệu tab bên cạnh; (3) một **công cụ dựng hình đồ họa thời gian thực** phải tính toán xong bố cục và đổ điểm ảnh trong ngân sách $16{,}67\text{ ms}$ (ở $60\text{ Hz}$) hoặc $8{,}33\text{ ms}$ (ở $120\text{ Hz}$); và (4) một **nền tảng lưu trữ ngoại tuyến** có khả năng phục vụ ứng dụng ngay cả khi mất mạng.

Toàn bộ bảy chương của cuốn sách này bóc tách trình duyệt hiện đại — chủ yếu đối chiếu trên kiến trúc **Chromium (Blink + V8 + Skia)**, **Firefox (Gecko + SpiderMonkey + WebRender)** và **Safari (WebKit + JavaScriptCore)** — thành từng lớp cơ học minh bạch, từ tiến trình nhân hệ điều hành cho tới từng chu kỳ VSync và chính sách bảo mật 2026.

---

## 1. Hành trình Đầu–Cuối: Chuyện gì Xảy ra khi Bạn Gõ URL và Nhấn Enter?

Hãy theo dấu chính xác từng mili-giây kể từ lúc bạn gõ `https://app.example.com/dashboard` vào thanh địa chỉ (*Omnibox* / *Address Bar*) và nhấn phím `Enter`. Toàn bộ hành trình này đi xuyên qua bốn ranh giới tiến trình và tám tầng xử lý nối tiếp nhau:

```text
  [1] BROWSER PROCESS (Tiến trình Điều phối Đặc quyền — Không chạy JS trang web)
    │  • UI Thread nhận sự kiện phím Enter, phân tích URL vs tìm kiếm
    │  • Kiểm tra HSTS Preload List (nâng cấp http -> https trước khi chạm mạng)
    │  • Phát tín hiệu NavigationStart -> giao việc tải cho Network Process qua Mojo IPC
    ▼
  [2] SERVICE WORKER & NETWORK PROCESS (Đường dẫn Mạng & Bộ đệm Cục bộ)
    │  • Kiểm tra xem Origin https://app.example.com có Service Worker đang active không:
    │      ├─ Có -> Khởi động Worker Thread (nếu ngủ), bắn sự kiện `fetch`
    │      │        (hoặc chạy song song Navigation Preload nếu đã bật)
    │      └─ Không / Fallback -> Phân giải DNS + Bắt tay TLS 1.3 + HTTP/2 hoặc HTTP/3 (QUIC)
    │  • Network Process nhận header `200 OK` (`Content-Type: text/html`, `CSP`, `Set-Cookie`, `COOP/COEP`)
    │  • Áp dụng CORB/ORB & kiểm tra Site Isolation -> Browser Process chọn/tạo Renderer Process
    ▼
  [3] NAVIGATION COMMIT -> RENDERER PROCESS (Hộp cát Blink/V8/WebKit — bị khóa syscall OS)
    │  • Browser Process gửi luồng byte HTML (Mojo Data Pipe) sang Renderer Process
    │  • HTML Parser (Tokenizer -> Tree Construction) dựng dần cây DOM theo luồng stream
    │  • Speculative Preload Scanner nhìn trước dòng byte để tải sớm CSS, ảnh LCP, font, JS
    │  • Gặp `<link rel="stylesheet">` -> CSS Parser dựng CSSOM (Render-Blocking & Script-Blocking!)
    │  • Gặp `<script>` đồng bộ -> Dừng parser, đợi CSSOM, biên dịch/chạy JS trên Main Thread (V8)
    ▼
  [4] CRITICAL RENDERING PATH -> COMPOSITOR -> MÀN HÌNH (VSync 60 Hz = 16,67 ms / 120 Hz = 8,33 ms)
       • Style Recalculation: Khớp selector phải-sang-trái (DOM + CSSOM) -> Computed Styles
       • Layout (Reflow): Tính tọa độ (x, y, width, height) trên Layout Tree
       • Paint & Rasterization: Ghi Display List -> chia GPU Tiles -> Rasterize qua GPU Process
       • Compositor Thread: Ghép lớp `transform`/`opacity` độc lập với Main Thread -> Swap Buffer
       • Event Loop: Xử lý Macrotasks (`click`, `fetch`), xả cạn Microtasks (`Promise`), chạy `rAF` trước Paint
```

Từ bức tranh tổng thể này, hãy khắc ghi **năm nguyên lý kiến trúc cốt lõi** mà mọi kỹ sư web cần dùng làm la bàn khi gỡ lỗi:

1. **Nguyên lý Phân tách Quyền hạn theo Tiến trình (Process-Level Privilege Separation):**
   Thanh địa chỉ, tệp cookie trên đĩa, bộ đệm mật khẩu và socket mạng thật **không bao giờ** nằm trong tiến trình chạy mã JavaScript của trang web. Ngay cả khi một lỗ hổng *Zero-Day* trong bộ giải mã ảnh hay trình biên dịch JIT V8 cho phép kẻ tấn công chiếm quyền thực thi mã máy bên trong **Renderer Process**, lớp hộp cát hệ điều hành (`seccomp-bpf` trên Linux, `AppContainer` trên Windows, `Seatbelt` trên macOS) vẫn tước sạch quyền mở tệp hay mở socket trực tiếp của tiến trình đó.
2. **Nguyên lý Độc lập Luồng Dựng hình và Luồng Kết hợp (Main Thread vs Compositor Thread):**
   Xây dựng cây DOM, tính toán CSS, giải quyết bố cục (*Layout*) và chạy JavaScript chia sẻ chung một **Main Thread** duy nhất trong Renderer Process. Nếu một đoạn mã JS chạy mất $80\text{ ms}$, Main Thread hoàn toàn mù điếc trước cú nhấp chuột mới. Tuy nhiên, **Compositor Thread** nằm tách biệt: nó có thể cuộn trang và chạy hoạt ảnh `transform`/`opacity` mượt mà ở $60\text{–}120\text{ FPS}$ ngay cả khi Main Thread đang bận, miễn là hoạt ảnh không làm thay đổi hình học (*Layout*) hay điểm ảnh (*Paint*).
3. **Nguyên lý Đánh đổi Đọc–Ghi trong Đường ống Dựng hình (Batching vs Forced Reflow):**
   Trình duyệt luôn cố gắng trì hoãn việc tính toán lại kích thước và vị trí phần tử cho tới ngay trước bước vẽ khung hình tiếp theo. Mọi thao tác đọc thuộc tính hình học như `offsetHeight` hay `getBoundingClientRect()` sau khi bạn vừa thay đổi DOM hoặc CSS sẽ ép trình duyệt phá bỏ cơ chế gom nhóm, bắt Main Thread tính toán đồng bộ ngay lập tức — biến $O(N)$ thao tác thành độ phức tạp bình phương $O(N^2)$ giết chết tốc độ khung hình.
4. **Nguyên lý Ranh giới Nguồn Gốc và Thực thi Bảo mật tại Máy khách (Origin Boundary & Client Enforcement):**
   Mọi chính sách bảo mật web — từ **Same-Origin Policy (SOP)**, **CORS**, **Content Security Policy (CSP)** cho đến **Service Worker Scope** và hạn mức **IndexedDB/Cache Storage** — đều xoay quanh khái niệm **Origin** `(scheme, host, port)` hoặc **Site** `(scheme, eTLD+1)`. Trình duyệt không ngăn trang web gửi yêu cầu sang máy chủ khác; thứ nó khóa chặt là quyền *đọc kết quả trả về* và quyền *chia sẻ không gian bộ nhớ*.
5. **Nguyên lý Lưu trữ Ngoại tuyến Dạng Bất đồng bộ (Asynchronous Local-First Substrate):**
   Các cơ chế lưu trữ cũ như `localStorage` hoặc `document.cookie` gắn chặt với I/O đồng bộ trên luồng chính hoặc đính kèm lên mọi gói tin HTTP. Để xây dựng ứng dụng web mượt mà và chạy được khi mất kết nối, nền tảng hiện đại phân tách rõ: **IndexedDB** và **OPFS** (*Origin Private File System*) cho dữ liệu có cấu trúc/tệp nhị phân lớn, **Cache Storage API** cho cặp `Request`/`Response` HTTP, và **Service Worker** làm lớp điều phối mạng lập trình được nằm giữa tab và đường truyền.

> **Cầu nối với các tài liệu nền tảng:** Cuốn sách này giả định bạn đã quen với vòng đời DNS, bắt tay TLS 1.3 và khung HTTP/2–HTTP/3 ở mức gói tin (xem **Mạng Máy tính, Giao thức Lõi & Lập trình Socket**, `computer-networking`, Ch.00–Ch.04), kiến thức về CDN/Reverse Proxy (xem **Hạ tầng Internet, Reverse Proxy & Nhân Mạng Linux**, `internet-infra-linux-networking`, Ch.00–Ch.02), và cú pháp JavaScript/Promise (xem **JavaScript & TypeScript Hiện đại**, `lang-js-ts`, Ch.00 & Ch.05). Ở đây chúng ta không lặp lại định dạng từng bit của gói tin TCP hay chi tiết bộ thu gom rác V8, mà tập trung mổ xẻ **cách trình duyệt gắn kết toàn bộ hệ thống đó thành một cỗ máy thực thi và hiển thị web hoàn chỉnh**.

---

## 2. Bản đồ Kiến trúc & Lộ trình 6 Chương Chuyên sâu (`Ch.01` → `Ch.06`)

Mỗi chương tiếp theo trong sách tuân thủ cấu trúc 3 tầng (*Bài toán & Trực giác → Giải phẫu Cơ chế Tầng thấp → Đánh giá 2026 & Trade-offs*) để nối liền từ tiến trình hệ điều hành đến hiệu năng sản xuất:

| Chương | Miền Kỹ thuật Trọng tâm | Câu hỏi Kiến trúc được Giải phẫu | Kỹ năng Thực chiến & Gỡ lỗi Đạt được |
| :--- | :--- | :--- | :--- |
| **Ch.01** | **Kiến trúc Đa tiến trình, OS Sandbox & Site Isolation** | Vì sao trình duyệt đơn tiến trình sụp đổ? Browser, Network, GPU và Renderer giao tiếp qua Mojo IPC ra sao? `seccomp-bpf`, Windows AppContainer và Seatbelt khóa Renderer như thế nào? Vì sao lỗ hổng **Spectre** buộc phải tách **OOPIF** & bật **ORB/CORB**? | Đọc cây tiến trình trình duyệt (`Shift+Esc`), tính chi phí RAM của Site Isolation, triển khai header `Origin-Agent-Cluster` và nhận diện đúng biên bảo mật tiến trình. |
| **Ch.02** | **Critical Rendering Path: Parsing, Style, Layout, Paint & Compositor** | Bộ phân tích HTML stream và Speculative Preload Scanner phối hợp ra sao? Tại sao CSSOM vừa chặn hiển thị vừa chặn thực thi `<script>`? Selector khớp từ phải sang trái tốn chi phí gì? Vì sao đọc `offsetHeight` trong vòng lặp gây Layout Thrashing và vì sao `transform`/`opacity` nhảy thẳng sang Compositor? | Đọc biểu đồ Flamechart trong DevTools Performance, phát hiện Forced Synchronous Layout, tách pha Read/Write, tối ưu lớp GPU và kiểm soát ngân sách $16{,}67\text{ ms}$ / $8{,}33\text{ ms}$. |
| **Ch.03** | **Event Loop, Hàng đợi Tác vụ, Nhịp VSync & Web Workers** | `setTimeout(fn, 0)` có thực sự chạy ngay không? Vì sao Event Loop xả cạn toàn bộ **Microtask Queue** trước khi sơn lại màn hình và dẫn đến bẫy **Microtask Starvation**? `requestAnimationFrame` đứng ở đâu so với VSync? `Structured Clone` vs `Transferable` vs `SharedArrayBuffer` (`COOP`/`COEP`) khác nhau ở mức cấp phát bộ nhớ nào? | Dự đoán chính xác thứ tự log giữa Macrotask/Microtask/`rAF`, dùng `scheduler.yield()` phá vỡ Long Task trên $50\text{ ms}$, chuyển mảng lớn $0$-copy sang Web Worker. |
| **Ch.04** | **Kiến trúc Bảo mật Trình duyệt (`SOP`, `CORS`, `CSP`, `Cookies`)** | Sự khác biệt sống còn giữa **Same-Origin** và **Same-Site** là gì? Tại sao SOP cho phép *gửi* và *nhúng* chéo nguồn nhưng chặn *đọc*? Khi nào CORS kích hoạt **Preflight `OPTIONS`** và vì sao `Allow-Origin: *` không đi kèm được `Allow-Credentials: true`? Vì sao **CSP3 `nonce` + `'strict-dynamic'` + Trusted Types** thay thế whitelist tên miền cũ? | Cấu hình chuẩn xác CORS không dính lỗi CDN Cache Poisoning (`Vary: Origin`), khóa Cookie bằng `__Host-` + `SameSite` + `HttpOnly`, triển khai CSP3 + Trusted Types chống DOM XSS. |
| **Ch.05** | **Lưu trữ Phía Khách, Offline-First PWA & Service Worker** | Tại sao `localStorage` khóa luồng chính còn **IndexedDB** và **OPFS** mở khóa hiệu năng cao? Bẫy phình dung lượng $7\text{ MB}$ của Opaque Response trong **Cache Storage** là gì? Vòng đời `install -> waiting -> activate` hoạt động ra sao và gọi `skipWaiting()` + xóa sạch cache gây vỡ tab cũ như thế nào? | Thiết kế chiến lược `Stale-While-Revalidate` / `Network-First` an toàn, triển khai xóa cache theo tiền tố có kiểm soát, dùng Navigation Preload triệt tiêu độ trễ khởi động Worker. |
| **Ch.06** | **Core Web Vitals (`LCP`, `INP`, `CLS`), WebGPU, WasmGC & Nền tảng 2026** | Công thức đo thực tế của **LCP**, **INP** (gồm Input Delay + Processing + Presentation Delay thay thế FID) và **CLS** (`impact * distance`) hoạt động thế nào? **Speculation Rules (`prerender`)** & **View Transitions** biến MPA mượt như SPA ra sao? Thực tế **WebGPU**, **WasmGC**, **Passkeys** và **CHIPS/Third-Party Cookies** năm 2026 thay đổi gì? | Thu thập số liệu RUM bằng `PerformanceObserver` và `LoAF`, tối ưu trực tiếp LCP/INP/CLS, triển khai Speculation Rules an toàn với `Sec-Purpose` và chuyển đổi cookie sang `Partitioned` (CHIPS). |

---

## 3. Bốn Thí nghiệm Thực chứng Ngay trên Trình duyệt & DevTools

Thay vì học thuộc lòng các khái niệm trừu tượng, hãy mở **Chrome / Edge / Firefox DevTools (`F12` → Console hoặc Performance)** hoặc lưu bốn đoạn mã HTML/JS tự chạy dưới đây thành tệp `.html` cục bộ (hoặc chạy trên một máy chủ tĩnh nhỏ như `python -m http.server 8080`) để tự mắt quan sát hành vi thật của Engine trình duyệt.

### Thí nghiệm 1: Kiểm chứng Thứ tự Xả Microtask vs `setTimeout` vs `requestAnimationFrame`

Đoạn mã sau thử nghiệm cuộc đua giữa tác vụ đồng bộ, hai lớp `Promise.then` lồng nhau, một `queueMicrotask` sinh thêm trong lúc xả hàng đợi, một `setTimeout(..., 0)` và `requestAnimationFrame`. Dán trực tiếp vào tab **Console** của DevTools (hoặc bọc trong `<script>`):

```javascript
// Dán vào DevTools Console để quan sát chính xác thứ tự Event Loop
console.log("1. [Sync] Bắt đầu Macrotask hiện tại");

setTimeout(() => {
  console.log("6. [Macrotask] setTimeout(0) chạy ở lượt Task sau (hoặc sau rAF tùy nhịp VSync)");
}, 0);

requestAnimationFrame((ts) => {
  console.log(`5. [Render Phase] requestAnimationFrame chạy ngay trước Style/Layout/Paint @ ${ts.toFixed(2)}ms`);
});

Promise.resolve().then(() => {
  console.log("3. [Microtask 1] Promise.then đầu tiên");
  queueMicrotask(() => {
    console.log("4. [Microtask 2 - Nested] Sinh ra TRONG lúc xả hàng đợi -> vẫn chạy trước rAF & setTimeout!");
  });
});

console.log("2. [Sync] Kết thúc Call Stack đồng bộ -> Bắt đầu xả cạn Microtask Queue");
```

**Kết quả chuẩn xác trên mọi trình duyệt tuân thủ WHATWG HTML:**
Chuỗi `1 -> 2 -> 3 -> 4` **luôn luôn** xuất hiện theo đúng thứ tự này trước khi trình duyệt kịp chuyển sang `requestAnimationFrame` (`5`) hay `setTimeout` (`6`), bất kể `queueMicrotask` thứ hai được đăng ký muộn hơn. Lưu ý thú vị: vị trí giữa `5` (`rAF`) và `6` (`setTimeout(0)`) không cố định tuyệt đối mà phụ thuộc vào việc bộ đếm thời gian `0 ms` có kịp đáo hạn trước chu kỳ VSync kế tiếp hay không — trên trình duyệt đang rảnh rỗi, `setTimeout(0)` thường chạy ngay trước `rAF` hoặc ngay sau `rAF` nếu VSync vừa điểm. Đây chính là minh chứng sống động cho thấy `setTimeout(..., 0)` và `rAF` thuộc hai cơ chế điều phối hoàn toàn khác nhau.

### Thí nghiệm 2: Đo Thiệt hại Thực tế của Forced Synchronous Layout (Layout Thrashing)

Đoạn mã dưới đây tạo $300$ phần tử `<div>` trong trang và đo trực tiếp thời gian thực thi của hai chiến lược cập nhật chiều rộng: (A) xen kẽ ghi `style.width` và đọc `offsetHeight` ngay trong cùng vòng lặp (ép trình duyệt chạy Layout đồng bộ $300$ lần!), so với (B) gom toàn bộ bước đọc trước khi ghi (chỉ chạy Layout đúng $1$ lần khi đến pha kết xuất):

```html
<!DOCTYPE html>
<html lang="vi">
<body>
  <div id="stage"></div>
  <script>
    const stage = document.getElementById("stage");
    const items = [];
    for (let i = 0; i < 300; i++) {
      const d = document.createElement("div");
      d.textContent = "Box " + i;
      d.style.cssText = "height:20px;margin:2px;background:#ddd;width:100px;";
      stage.appendChild(d);
      items.push(d);
    }

    // (A) Layout Thrashing: Đọc-Ghi xen kẽ ép Forced Synchronous Layout 300 lần
    const t0 = performance.now();
    for (let i = 0; i < items.length; i++) {
      const h = items[i].offsetHeight;          // READ -> ép trình duyệt tính Layout ngay!
      items[i].style.width = (100 + (h % 50) + (i % 40)) + "px"; // WRITE -> làm bẩn Layout Tree
    }
    const thrashMs = performance.now() - t0;

    // (B) Batched Read -> Write: Đọc toàn bộ một lần, rồi mới ghi toàn bộ
    const t1 = performance.now();
    const heights = items.map((el) => el.offsetHeight); // 1 lần Layout sạch
    for (let i = 0; i < items.length; i++) {
      items[i].style.width = (120 + (heights[i] % 50) + (i % 40)) + "px"; // Gom bẩn cho cuối frame
    }
    const batchMs = performance.now() - t1;

    console.log({ thrashMs: thrashMs.toFixed(3), batchMs: batchMs.toFixed(3) });
  </script>
</body>
</html>
```

Nếu ghi lại bằng bảng **Performance** của DevTools, ở đoạn **(A)** bạn sẽ thấy hàng trăm khối màu tím nhỏ mang nhãn **Layout (Forced reflow is a likely performance bottleneck)** nối đuôi nhau ăn lẹm vào ngân sách $16{,}67\text{ ms}$, trong khi đoạn **(B)** chỉ tiêu tốn khoảng $0{,}2\text{–}0{,}5\text{ ms}$ trên cùng một số lượng phần tử DOM!

### Thí nghiệm 3: Soi CORS Simple Request vs Preflight `OPTIONS`

Mở tab **Network** của DevTools trên bất kỳ trang HTTPS nào (hoặc chạy thử với hai cổng khác nhau cục bộ, chẳng hạn trang đang mở ở `http://localhost:8080` gọi sang `http://localhost:9000` — khác cổng nghĩa là **Cross-Origin**!). Trước tiên, kiểm tra từ terminal bằng `curl` xem máy chủ phản hồi header CORS ra sao, sau đó chạy hai lệnh `fetch` từ trình duyệt:

```bash
# Kiểm tra từ terminal phản hồi Preflight OPTIONS của một API công khai (hoặc server test cục bộ)
curl -i -X OPTIONS https://httpbin.org/anything \
  -H "Origin: https://example.com" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: Content-Type, X-Trace-Id"
```

```javascript
// Chạy trong DevTools Console (trên một Origin khác httpbin.org, ví dụ https://example.com):
// Yêu cầu 1: Simple Request (GET không kèm custom header) -> KHÔNG gửi OPTIONS, chỉ thấy 1 dòng GET
fetch("https://httpbin.org/get").then((r) => console.log("Simple status:", r.status));

// Yêu cầu 2: Có header tùy chỉnh X-Trace-Id -> Trình duyệt BẮT BUỘC gửi Preflight OPTIONS trước!
fetch("https://httpbin.org/post", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Trace-Id": "req-9912"
  },
  body: JSON.stringify({ hello: "world" })
}).then((r) => console.log("Preflighted status:", r.status));
```

Quan sát trong tab **Network** (nhớ chọn bộ lọc `Fetch/XHR`): Yêu cầu thứ hai sinh ra **hai gói tin HTTP liên tiếp** — bản tin `OPTIONS` hỏi ý kiến máy chủ (`Access-Control-Request-Headers: content-type,x-trace-id`) trước, và chỉ khi máy chủ trả `200`/`204` kèm `Access-Control-Allow-Headers` hợp lệ thì yêu cầu `POST` thật mới được phép rời khỏi trình duyệt.

### Thí nghiệm 4: Quan sát Vòng đời Service Worker, Cache Storage & Hiệu năng Navigation

Kiểm tra nhanh trên bất kỳ ứng dụng web có PWA nào (chẳng hạn mở chính trang tài liệu hoặc ứng dụng có đăng ký `sw.js`) qua đoạn mã chẩn đoán trong **DevTools Console**:

```javascript
// Kiểm tra trạng thái Service Worker, Cache Storage và chi phí Worker Boot của lần điều hướng hiện tại
(async () => {
  const regs = await navigator.serviceWorker.getRegistrations();
  console.table(regs.map((r) => ({
    scope: r.scope,
    active: r.active?.state || "none",
    waiting: r.waiting?.state || "none",
    installing: r.installing?.state || "none",
  })));

  const cacheNames = await caches.keys();
  for (const name of cacheNames) {
    const cache = await caches.open(name);
    const keys = await cache.keys();
    console.log(`Cache [${name}]: ${keys.length} entries`, keys.slice(0, 5).map((req) => req.url));
  }

  const nav = performance.getEntriesByType("navigation")[0];
  console.log("Navigation Timing (ms):", {
    workerStart: nav.workerStart.toFixed(2),
    fetchStart: nav.fetchStart.toFixed(2),
    swStartupOverhead: (nav.fetchStart - nav.workerStart).toFixed(2),
    ttfb: (nav.responseStart - nav.requestStart).toFixed(2),
    domInteractive: nav.domInteractive.toFixed(2),
  });
})();
```

Chú ý con số `nav.fetchStart - nav.workerStart`: nếu Service Worker đang ở trạng thái ngủ (*terminated*) khi người dùng mở trang, trình duyệt phải tốn khoảng $30\text{–}120\text{ ms}$ để khởi động lại luồng Worker V8 trước khi hàm lắng nghe `fetch` kịp chạy — chính là lý do **Navigation Preload** ra đời ở Chương 5!

---

## 4. Năm Ngộ nhận Phổ biến Khi Tiếp cận Kiến trúc Trình duyệt

:::tip 5 Ngộ nhận Kinh điển Cần Gỡ bỏ Ngay từ Ngày Đầu
1. **"Gọi `setTimeout(fn, 0)` nghĩa là chạy ngay lập tức sau 0 mili-giây."**
   *Sự thật:* `setTimeout(fn, 0)` chỉ xếp hàm vào **Macrotask Queue** sau khi đạt độ trễ tối thiểu. Nếu Call Stack vẫn bận, Microtask Queue vẫn còn `Promise.then` đang xả, hoặc bộ đếm đã lồng sâu quá $5$ cấp (*nested timer clamping* theo chuẩn WHATWG HTML), trình duyệt ép độ trễ tối thiểu lên **`4 ms`** (thậm chí bị kẹp xuống $1{,}000\text{ ms}$ khi tab chạy nền!).
2. **"Dùng `transform` và `opacity` chỉ là mẹo CSS cho đẹp chứ hiệu năng giống hệt `top`/`left`/`margin`."**
   *Sự thật:* Thay đổi `top`, `left` hay `width` làm bẩn cây **Layout**, ép tính lại tọa độ toàn bộ cây con và phải chạy lại pha **Paint** rồi tải lại bitmap (*texture*) lên GPU. Ngược lại, `transform` và `opacity` (trên phần tử đã có *Composite Layer*) bỏ qua hoàn toàn pha Layout và Paint trên Main Thread, chỉ cập nhật ma trận biến đổi trực tiếp trên **Compositor Thread** với chi phí tính bằng phần nhỏ của mili-giây.
3. **"`Same-Site` và `Same-Origin` là hai tên gọi của cùng một quy tắc bảo mật."**
   *Sự thật:* `https://app.example.com:443` và `https://api.example.com:443` là **Same-Site** (cùng scheme `https` và cùng tên miền đăng ký `eTLD+1` là `example.com`), nhưng lại là **Cross-Origin** (khác `host`)! Do đó Cookie đặt `SameSite=Lax` vẫn có thể đi kèm giữa hai tên miền phụ này, trong khi lời gọi `fetch` giữa chúng vẫn bị **Same-Origin Policy (SOP)** chặn đọc nếu thiếu header CORS. Tương tự, `http://example.com` và `https://example.com` khác `scheme` nên **vừa Cross-Origin vừa Cross-Site**!
4. **"`DOMContentLoaded` nghĩa là người dùng đã nhìn thấy nội dung trang web hoàn chỉnh."**
   *Sự thật:* `DOMContentLoaded` chỉ báo hiệu HTML Parser đã đi tới thẻ `</html>` và chạy xong các script `defer`. Thời điểm đó hình ảnh lớn nhất trong khung nhìn (**LCP**), phông chữ tùy biến hay dữ liệu từ `fetch` bất đồng bộ có thể chưa hề tải xong hoặc chưa qua pha **Paint/Composite**.
5. **"`localStorage` rất nhanh vì nằm sẵn trong ổ cứng máy người dùng."**
   *Sự thật:* `localStorage` bị trói bởi đặc tả **đồng bộ hoàn toàn (synchronous)** và yêu cầu khóa chia sẻ giữa mọi tab cùng Origin. Trình duyệt phải đọc/giải tuần tự hóa dữ liệu hoặc giữ khóa truy cập ngay trên **Main Thread** đang chạy JS và dựng hình; lưu vài megabyte JSON trong `localStorage` có thể làm khựng khung hình hàng chục mili-giây mỗi lần mở tab, trong khi **IndexedDB** và **OPFS** chạy hoàn toàn bất đồng bộ bên ngoài luồng dựng hình.
:::

---

## 5. Định hướng Lộ trình Đọc Theo Mục tiêu Nghề nghiệp

:::note Gợi ý Lộ trình Học Tập Theo Vai trò & Nền tảng
- **Lộ trình 1 — Kỹ sư Frontend / Full-Stack Tối ưu Hiệu năng (Ưu tiên Trải nghiệm Người dùng):**
  Đọc tuần tự **`Ch.00` → `Ch.02` → `Ch.03` → `Ch.05` → `Ch.06`**, đặc biệt thực hành kỹ ba **Interactive Labs** ở `Ch.02` (Layout Thrashing vs Compositor $16{,}67\text{ ms}$), `Ch.03` (Event Loop & Microtask Starvation) và `Ch.05` (Service Worker Lifecycle & Cache Safety). Sau đó quay lại `Ch.01` và `Ch.04` để nắm vững rào chắn bảo mật khi tích hợp iframe, CDN và API.
- **Lộ trình 2 — Kỹ sư Bảo mật Web / Kiến trúc Xác thực (Security & Auth Architect):**
  Đi thẳng từ **`Ch.00` → `Ch.01` → `Ch.04` → `Ch.05` (phần Scope/Quota/Opaque) → `Ch.06` (Passkeys, Privacy Sandbox & CHIPS)**. Tập trung nắm ranh giới Site Isolation / OOPIF / ORB chống Spectre ở `Ch.01` trước khi đi sâu ma trận tấn công–phòng thủ SOP, CORS, CSP3 + Trusted Types, `__Host-` Cookies và `COOP/COEP` ở `Ch.04`.
- **Lộ trình 3 — Kỹ sư Hệ thống / Hạ tầng Web & Runtime (Systems & Platform Track):**
  Đọc toàn vẹn **`Ch.00` → `Ch.01` → `Ch.02` → `Ch.03` → `Ch.04` → `Ch.05` → `Ch.06`**, tập trung vào giao tiếp Mojo IPC, hộp cát nhân OS (`seccomp-bpf`/`AppContainer`), kiến trúc GPU Tiling, truyền bộ nhớ Zero-Copy `Transferable`/`SharedArrayBuffer`, OPFS `SyncAccessHandle` và đường ống đồ họa/tính toán thế hệ mới WebGPU + WasmGC.
:::

Hãy bước vào **Chương 1** để mổ xẻ nền móng vật lý đầu tiên của trình duyệt: **làm thế nào một tiến trình chạy JavaScript lạ từ Internet bị giam lỏng trong hộp cát hệ điều hành và tách ly bộ nhớ chống lại cả lỗi suy đoán CPU như Spectre**.
