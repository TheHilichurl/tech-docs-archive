# Chương 6: Core Web Vitals (`LCP` · `INP` · `CLS`), WebGPU, WasmGC & Nền tảng Web 2026

Sau năm chương giải phẫu trình duyệt từ lớp tiến trình nhân hệ điều hành, Critical Rendering Path, Event Loop, hàng rào bảo mật đến bộ đệm ngoại tuyến, câu hỏi quan trọng nhất đối với một kỹ sư sản xuất là: **làm thế nào để đo lường khách quan chất lượng trải nghiệm của người dùng thật (*Real User Monitoring — RUM*) và tận dụng các API thế hệ mới năm 2026 để biến ứng dụng web đạt tốc độ gần bản địa?**

Chương cuối này hợp nhất toàn bộ kiến thức nền tảng trước đó vào ba trục lớn định hình kiến trúc Web hiện đại:
1. Giải phẫu toán học và cơ chế trình duyệt đứng sau bộ ba **Core Web Vitals (`LCP`, `INP`, `CLS`)** — đặc biệt là bước chuyển lịch sử khi **`INP`** thay thế **`FID`** để đo toàn bộ chuỗi tương tác cho tới khi điểm ảnh mới thực sự sơn xong lên màn hình.
2. Cách xóa bỏ độ trễ điều hướng bằng **Speculation Rules API (`prerender`)** và **View Transitions API** cho cả SPA lẫn MPA.
3. Toàn cảnh năng lực phần cứng và danh tính năm 2026: **WebGPU**, **WebAssembly GC (WasmGC)**, **Passkeys / WebAuthn**, và thực tế mới nhất về **Third-Party Cookies, Privacy Sandbox & CHIPS (`Partitioned`)**.

---

## 6.1. Giải phẫu Core Web Vitals: `LCP`, `INP` (Thay thế `FID`) & `CLS`

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong nhiều năm, các công cụ đo tốc độ trang web cũ thường chỉ báo cáo những cột mốc kỹ thuật rời rạc như `DOMContentLoaded` hay `window.onload`. Những con số này thường đánh lừa kỹ sư: một trang SPA tải xong tệp HTML rỗng `1 KB` chỉ mất $80\text{ ms}$ (`DOMContentLoaded`), nhưng người dùng phải nhìn chằm chằm vào vòng xoay loading thêm $3{,}2\text{ giây}$ mới thấy ảnh sản phẩm chính, bấm nút "Mua ngay" thì giao diện đơ cứng mất $420\text{ ms}$, và ngay lúc ngón tay chuẩn bị chạm nút thì một khung quảng cáo vừa tải xong đẩy toàn bộ nút nhảy tụt xuống $150\text{ px}$ khiến người dùng bấm nhầm!

Bộ ba **Core Web Vitals** của Google & W3C Web Performance Working Group chuẩn hóa chính xác ba cảm nhận cốt lõi của con người khi dùng Web: **Tải nhanh (`LCP`)**, **Phản hồi tức thì (`INP`)**, và **Ổn định thị giác (`CLS`)**.

### Lớp 2 — Giải phẫu Số liệu, Công thức & Cơ chế Engine Của Từng Chỉ số

```text
  MỐC NGƯỠNG CORE WEB VITALS CHUẨN P75 (Tốt / Cần cải thiện / Kém):
  ├── LCP (Tốc độ Hiển thị Nội dung Chính) :  <= 2.5 s   |  2.5 s - 4.0 s  |  > 4.0 s
  ├── INP (Độ trễ Phản hồi Tương tác Toàn phiên): <= 200 ms |  200 ms - 500 ms |  > 500 ms
  └── CLS (Độ Dịch chuyển Bố cục Bất ngờ)  :  <= 0.10  |  0.10 - 0.25   |  > 0.25
```

#### A. `LCP` (Largest Contentful Paint) — Chia Tách 4 Phân đoạn Thời gian

**LCP** ghi nhận thời điểm phần tử hình ảnh (`<img>`, `<svg>` có ảnh, `<video>` poster, nền `url(...)`) hoặc khối văn bản lớn nhất nằm trong *viewport* hoàn tất pha **Paint** lần cuối trước khi người dùng tương tác lần đầu. Để tối ưu có phương pháp, kỹ sư không nhìn một con số tổng mà tách LCP thành đúng **4 pha kế tiếp**:

$$\text{LCP} = \underbrace{\text{TTFB}}_{\text{Mạng/Server}} + \underbrace{\text{Resource Load Delay}}_{\text{Chờ Preload Scanner}} + \underbrace{\text{Resource Load Duration}}_{\text{Tải byte ảnh LCP}} + \underbrace{\text{Element Render Delay}}_{\text{Chờ CSS/JS/Paint}}$$

- **Bẫy chết người hay gặp nhất:** Ảnh LCP được chèn động bởi JavaScript phía khách (hoặc ẩn sau `opacity: 0` chờ React hydrate xong!), làm **Resource Load Delay** và **Element Render Delay** đội lên $1{,}5\text{–}2{,}5\text{ giây}$ dù CDN tải tấm ảnh chỉ mất $90\text{ ms}$! Giải pháp: render thẻ `<img>` trực tiếp từ HTML server với **`fetchpriority="high"`**, tuyệt đối **không** đặt `loading="lazy"` lên ảnh hero LCP.

#### B. `INP` (Interaction to Next Paint) — Tại Sao Thay Thế `FID`?

Trước năm 2024, chỉ số cũ **FID (First Input Delay)** chỉ đo khoảng thời gian Main Thread bị kẹt *trước khi* trình duyệt bắt đầu chạy event handler của **duy nhất tương tác đầu tiên**, bỏ qua hoàn toàn việc hàm xử lý JS của bạn mất $400\text{ ms}$ để cập nhật React state và tốn thêm $120\text{ ms}$ để tính Layout/Paint!

**INP** (chính thức trở thành Core Web Vital từ tháng 3/2024 và giữ vai trò chuẩn mực năm 2026) đo **toàn bộ độ trễ từ lúc ngón tay chạm màn hình/nhấp chuột cho tới khung hình VSync kế tiếp thực sự vẽ ra thay đổi trên màn hình**, lấy phân vị tệ nhất (khoảng p98) xuyên suốt toàn bộ phiên truy cập trang:

```text
  [Người dùng Click / Tap / Keypress]
       │
       ├── 1. Input Delay: Thời gian Main Thread còn bận chạy Long Task khác trước khi gọi listener
       │
       ├── 2. Processing Duration: Thời gian chạy Event Callbacks (click/pointerup/keydown + JS state)
       │
       └── 3. Presentation Delay: Thời gian Style -> Layout -> Paint -> Commit -> Swap Frame ra màn hình!
       │
  [Khung hình Tiếp theo Hiển thị (Next Paint)]  ==>  INP = (1) + (2) + (3)
```

Nhìn vào sơ đồ 3 phần này, mối liên hệ mật thiết với **Chương 2** và **Chương 3** hiện ra rõ ràng:
- Phần (1) **Input Delay** lớn → do các tác vụ JS dài $> 50\text{ ms}$ (*Long Tasks*) chiếm giữ Call Stack hoặc Microtask Queue chưa xả xong. Khắc phục bằng **`scheduler.yield()`** hoặc chuyển tính toán sang **Web Worker**.
- Phần (2) **Processing Duration** lớn → tối ưu thuật toán cập nhật trạng thái UI hoặc tách bước nặng (gửi telemetry, phân tích dữ liệu) ra sau khi khung hình sơn xong.
- Phần (3) **Presentation Delay** lớn → do Layout Thrashing (Ch.02) hoặc kích thước DOM quá khổng lồ ($> 1{,}500\text{–}3{,}000$ nút không dùng `content-visibility: auto`).

#### C. `CLS` (Cumulative Layout Shift) — Công thức `Impact Fraction × Distance Fraction`

**CLS** đo lường sự dịch chuyển *bất ngờ* của các phần tử vốn đã xuất hiện ổn định (không tính dịch chuyển trong vòng $500\text{ ms}$ ngay sau khi người dùng chủ động click/nhấn phím). Trình duyệt nhóm các lần dịch chuyển xảy ra gần nhau vào từng **Session Window** (tối đa $5\text{ giây}$, ngắt nếu khoảng trống giữa 2 lần nhảy $> 1\text{ giây}$), và lấy giá trị lớn nhất trong toàn phiên. Mỗi khung hình có dịch chuyển được chấm điểm bằng:

$$\text{Layout Shift Score} = \text{Impact Fraction} \times \text{Distance Fraction}$$

- **Ví dụ tính toán thực tế trên viewport di động $360 \times 800\text{ px}$:**
  Giả sử một đoạn văn bản chiếm nửa màn hình ($360 \times 400\text{ px}$) đột ngột bị một banner quảng cáo $160\text{ px}$ vừa tải chậm chèn lên phía trên, đẩy đoạn văn bản tụt xuống $160\text{ px}$:
  - Diện tích hợp (*union*) của vị trí cũ ($y: 0..400$) và vị trí mới ($y: 160..560$) chiếm $560\text{ px}$ chiều cao trên $800\text{ px}$ $\Rightarrow \text{Impact Fraction} = \frac{560}{800} = 0{,}70$.
  - Khoảng cách dịch chuyển lớn nhất theo chiều dọc/ngang là $160\text{ px}$ trên chiều cao $800\text{ px}$ $\Rightarrow \text{Distance Fraction} = \frac{160}{800} = 0{,}20$.
  - $\Rightarrow \text{Layout Shift Score} = 0{,}70 \times 0{,}20 = \mathbf{0{,}14}$ (chỉ **một lần nhảy** đã vượt ngưỡng chuẩn $0{,}10$!).

:::concept Đo lường Real-User Core Web Vitals & Long Animation Frames (`LoAF`) Bằng `PerformanceObserver`
Thay vì chỉ chạy Lighthouse một lần trên máy dev cấu hình cao, kỹ sư sản xuất thu thập số liệu trực tiếp từ trình duyệt người dùng thật qua **`PerformanceObserver`** — kết hợp với **Long Animation Frames API (`long-animation-frame`)** (chuẩn hiện đại thay thế `longtask` cũ vì `LoAF` chỉ rõ cả nguyên nhân lẫn kịch bản gây tắc Presentation Delay!):
:::

```javascript
// Thu thập LCP, INP (Event Timing) và LoAF trực tiếp trong trình duyệt (2026 RUM Pattern)
// 1. Theo dõi Largest Contentful Paint
new PerformanceObserver((list) => {
  const entries = list.getEntries();
  const lastLcp = entries[entries.length - 1];
  console.log("[LCP]", {
    ms: lastLcp.startTime.toFixed(1),
    element: lastLcp.element?.tagName,
    url: lastLcp.url || "text-block"
  });
}).observe({ type: "largest-contentful-paint", buffered: true });

// 2. Theo dõi Interaction to Next Paint (INP) & tách 3 pha Delay
new PerformanceObserver((list) => {
  for (const entry of list.getEntries()) {
    if (!entry.interactionId) continue; // Chỉ tính tương tác hợp lệ có interactionId
    const inputDelay = entry.processingStart - entry.startTime;
    const processing = entry.processingEnd - entry.processingStart;
    const presentationDelay = (entry.startTime + entry.duration) - entry.processingEnd;
    if (entry.duration > 100) {
      console.warn("[Slow Interaction / INP Candidate]", {
        name: entry.name,
        totalMs: entry.duration.toFixed(1),
        inputDelay: inputDelay.toFixed(1),
        processing: processing.toFixed(1),
        presentationDelay: presentationDelay.toFixed(1),
      });
    }
  }
}).observe({ type: "event", durationThreshold: 40, buffered: true });

// 3. Long Animation Frames (LoAF): Bắt chính xác script nào làm trễ khung hình > 50 ms
if (PerformanceObserver.supportedEntryTypes.includes("long-animation-frame")) {
  new PerformanceObserver((list) => {
    for (const loaf of list.getEntries()) {
      console.log("[LoAF > 50ms]", {
        duration: loaf.duration.toFixed(1),
        blockingDuration: loaf.blockingDuration.toFixed(1),
        scripts: loaf.scripts.slice(0, 3).map((s) => s.sourceURL || s.invoker),
      });
    }
  }).observe({ type: "long-animation-frame", buffered: true });
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Phòng chống CLS triệt để rất đơn giản về mặt nguyên tắc nhưng đòi hỏi kỷ luật hệ thống: luôn khai báo `width` + `height` (hoặc CSS `aspect-ratio`) cho mọi `<img>`, `<video>`, slot quảng cáo; dùng `font-display: optional` hoặc tinh chỉnh metric fallback (`size-adjust`) để không nhảy chữ khi webfont tải xong; và **tuyệt đối không** dùng animation trên `top`/`margin`/`height` — chỉ dùng `transform` trên Compositor (Ch.02).

---

## 6.2. Speculation Rules (`prerender`) & View Transitions API: Xóa Nhòa MPA vs SPA

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong nhiều năm, một lý do lớn khiến các đội kỹ thuật chuyển sang xây dựng Single-Page Application (SPA) cồng kềnh là vì điều hướng Multi-Page Application (MPA) truyền thống mỗi lần bấm link lại phải trắng màn hình chờ mạng tải HTML mới về dựng lại từ đầu, đồng thời mất đi hiệu ứng chuyển trang mượt mà. Đến năm 2026, nền tảng Web cung cấp bộ đôi **Speculation Rules API** và **View Transitions API** cho phép kiến trúc MPA truyền thống đạt được tốc độ chuyển trang **gần bằng $0\text{ ms}$** kèm hoạt ảnh mượt mà mà không cần gánh hàng trăm KB JavaScript định tuyến ở client!

### Lớp 2 — Giải phẫu Speculation Rules (`prerender`) & View Transitions

#### A. Speculation Rules API (`prefetch` vs `prerender`)

Thay thế cho thẻ `<link rel="prerender">` lỗi thời vốn nhiều nhược điểm, **Speculation Rules** dùng khối `<script type="speculationrules">` khai báo quy tắc JSON minh bạch cho trình duyệt biết liên kết nào đáng được chuẩn bị trước:
- **`prefetch`:** Chỉ tải trước tệp HTML của trang đích vào bộ đệm mạng/bộ nhớ (không chạy JS hay dựng DOM).
- **`prerender`:** Trình duyệt âm thầm mở một **Renderer Process ẩn (*background prerendered page*)**, tải trước HTML + tài nguyên phụ, dựng DOM/CSSOM, chạy JS khởi tạo và **sơn sẵn khung hình đầu tiên trong bộ nhớ**! Ngay khoảnh khắc người dùng nhấp chuột vào liên kết, trình duyệt chỉ việc tráo đổi khung hình đã dựng sẵn đó ra mặt trước — đưa **LCP thực tế tiệm cận $0\text{–}50\text{ ms}$**!

```html
<!-- Khai báo Speculation Rules động: chỉ prerender khi người dùng di chuột (hover > 200ms) hoặc nhấn xuống -->
<script type="speculationrules">
{
  "prerender": [
    {
      "where": {
        "and": [
          { "href_matches": "/docs/*" },
          { "not": { "href_matches": "/logout" } },
          { "not": { "selector_matches": ".no-prerender" } }
        ]
      },
      "eagerness": "moderate"
    }
  ],
  "prefetch": [
    {
      "where": { "href_matches": "/articles/*" },
      "eagerness": "conservative"
    }
  ]
}
</script>
```

**Bốn mức `eagerness` và Ràng buộc An toàn Bắt buộc:**
- `immediate` / `eager`: Chạy ngay lập tức (dễ lãng phí băng thông & CPU nếu trang có 50 đường link!).
- **`moderate` (Khuyến nghị thực tế):** Chỉ kích hoạt `prerender` khi người dùng rê chuột giữ trên link khoảng $200\text{ ms}$ (tỉ lệ bấm thật rất cao!).
- `conservative`: Chỉ kích hoạt ngay khoảnh khắc `pointerdown`/`mousedown` (khi ngón tay vừa chạm xuống trước khi nhấc lên `click` — thường kịp lấy trước $80\text{–}150\text{ ms}$ miễn phí!).
- **Phía Server & JS trang đích phải tôn trọng trạng thái Prerender:** Yêu cầu prerender gửi kèm HTTP header **`Sec-Purpose: prefetch;prerender`** (server tuyệt đối không được tính lượt xem quảng cáo hay ghi thay đổi giỏ hàng lúc này!). Bên trong JS của trang đích, kiểm tra `document.prerendering`: nếu là `true`, hoãn các tác vụ ghi nhận analytics cho tới khi sự kiện **`prerenderingchange`** nổ ra lúc người dùng thực sự chuyển sang trang:

```javascript
function trackPageViewAfterActivation() {
  if (document.prerendering) {
    document.addEventListener("prerenderingchange", () => sendAnalytics("page_view"), { once: true });
  } else {
    sendAnalytics("page_view");
  }
}
```

#### B. View Transitions API (SPA & Cross-Document MPA)

Với **View Transitions API**, khi chuyển từ trạng thái DOM cũ (hoặc tài liệu MPA cũ) sang trạng thái mới, trình duyệt tự động:
1. Chụp ảnh chụp màn hình (*GPU raster snapshot*) của các phần tử mang `view-transition-name` ở trạng thái cũ (`::view-transition-old(card)`).
2. Cập nhật DOM mới (hoặc nạp xong HTML trang mới nếu bật `@view-transition { navigation: auto; }` trên cùng Origin!).
3. Tạo lớp phủ đồ họa ở tầng trên cùng và dùng **Compositor Thread** thực hiện hiệu ứng biến hình (vị trí, kích thước, độ mờ) mượt mà giữa bản cũ và bản mới (`::view-transition-new(card)`) mà **không gây Layout Thrashing**!

```css
/* Bật Cross-Document View Transition giữa các trang MPA cùng Origin trong 3 dòng CSS! */
@view-transition {
  navigation: auto;
}
.hero-cover {
  view-transition-name: active-book-cover;
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Chromium giới hạn số lượng trang `prerender` đồng thời (tối đa $10$ trang cho danh sách tĩnh hoặc $2$ trang với rule động `eager`/`moderate` theo cơ chế FIFO) và tự hủy prerender nếu máy đang bật chế độ tiết kiệm pin/dữ liệu. Hơn nữa, Firefox và Safari áp dụng Speculation Rules thận trọng hơn Chromium (Safari hiện hỗ trợ dần `prefetch` và chuẩn hóa View Transitions), nên ứng dụng vẫn phải bảo đảm kiến trúc progressive enhancement sạch sẽ khi trình duyệt chưa kích hoạt prerender.

---

## 6.3. WebGPU, WebAssembly GC (WasmGC) & Danh tính / Quyền riêng tư 2026

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong suốt một thập kỷ, Web bị đóng khung trong hai giới hạn: đồ họa 3D/tính toán song song bị bó buộc trong **WebGL** (vốn thiết kế xoay quanh máy trạng thái toàn cục cũ kỹ của OpenGL ES, không hỗ trợ Compute Shaders chuẩn và tốn kém chi phí validate driver trên một luồng đơn), còn **WebAssembly** dù chạy nhanh mã C/C++/Rust nhưng lại buộc các ngôn ngữ có bộ thu gom rác như Kotlin, Dart, Java hay OCaml phải đóng gói cả một bộ GC thứ hai nặng hàng megabyte vào file `.wasm` và tự quản lý con trỏ chống rò rỉ vòng tham chiếu với JS!

Đồng thời, ở tầng định danh và quyền riêng tư, mật khẩu truyền thống liên tục thất bại trước tấn công phishing, còn hệ sinh thái quảng cáo/nhúng bên thứ ba phải đối mặt với sự sụp đổ của mô hình cookie theo dõi liên trang không kiểm soát.

### Lớp 2 — Giải phẫu Ba Trụ cột Công nghệ Nền tảng Web 2026

#### 1. WebGPU: Khai thác Trực tiếp Kiến trúc GPU Hiện đại (Vulkan · Metal · Direct3D 12)

Khác với WebGL dựa trên OpenGL trạng thái toàn cục dễ nghẽn CPU, **WebGPU** phơi bày mô hình lập trình hiện đại tương thích trực tiếp với Vulkan, Apple Metal và Direct3D 12 (chi tiết lập trình shader **WGSL** được đào sâu riêng tại **GPU Computing: CUDA, Triton & WGSL (`lang-gpu-cuda-triton-wgsl`)**):
- **Tách pha Biên dịch Pipeline & Ghi Lệnh (*Render/Compute Pipeline* & *CommandEncoder*):** Toàn bộ kiểm tra trạng thái hợp lệ và biên dịch shader WGSL diễn ra một lần khi khởi tạo `GPURenderPipeline` hoặc `GPUComputePipeline`. Vòng lặp khung hình chỉ cần ghi lệnh vào `GPUCommandEncoder` siêu nhẹ rồi gửi qua `device.queue.submit()` — giảm đáng kể CPU overhead khi vẽ hàng chục nghìn vật thể.
- **Compute Shaders Trên Trình Duyệt:** Lần đầu tiên nền tảng Web chuẩn hóa khả năng chạy tính toán song song tổng quát (*GPGPU*) với bộ nhớ dùng chung *workgroup shared memory* ngay trong trình duyệt — mở đường cho việc chạy suy luận LLM cục bộ (WebLLM, Transformers.js v3+ WebGPU backend), giải mã video AI và mô phỏng vật lý thời gian thực không cần cài đặt phần mềm!

#### 2. WebAssembly GC (WasmGC) & Component Model

Bên cạnh **Linear Memory** truyền thống (đã giải phẫu sâu tại **WebAssembly (`lang-wasm`, Ch.04)**), **WasmGC** bổ sung các kiểu dữ liệu `struct` và `array` cấp thấp được quản lý trực tiếp bởi **chính bộ thu gom rác gốc của trình duyệt** (V8 Oilpan/Orinoco, SpiderMonkey GC, JSC GC)! Nhờ đó:
- Các ứng dụng Kotlin/Wasm, Dart/Flutter Web, OCaml hay Java biên dịch sang Wasm không còn phải nhúng thêm runtime GC thừa, thu nhỏ kích thước tải xuống từ nhiều megabyte xuống còn vài trăm KB và **triệt tiêu rò rỉ bộ nhớ vòng tham chiếu** khi giữ tham chiếu chéo giữa đối tượng Wasm với cây DOM trình duyệt.

#### 3. Passkeys / WebAuthn (FIDO2): Xác thực Bất đối xứng Gắn Chặt Origin

Khác với mật khẩu hay mã OTP 6 số (vốn người dùng dễ bị lừa nhập vào trang giả mạo `bank-login-verify.tld`), **Passkeys** dựa trên chuẩn **WebAuthn / FIDO2** (xem thêm góc nhìn xác thực tổng quan tại **OWASP WSTG (`owasp-wstg`)**):
- Khi đăng ký (`navigator.credentials.create()`), thiết bị tạo một cặp khóa bất đối xứng (ECDSA P-256 hoặc Ed25519): **Private Key** nằm chết trong phần tử bảo mật phần cứng (*TPM / Secure Enclave*) hoặc đồng bộ hóa đầu-cuối qua iCloud Keychain / Google Password Manager; **Public Key** gửi về server.
- Khi đăng nhập (`navigator.credentials.get()`), chính **Trình duyệt & OS** đọc Origin hiện tại của tab (ví dụ `https://bank.com`) đưa vào cấu trúc `clientDataJSON` và kiểm tra **`rpId` (Relying Party ID)** trước khi ký thử thách mật mã. Vì trình duyệt **tuyệt đối không chịu ký** nếu Origin trong thanh địa chỉ là `https://bank-fake.com`, tấn công Phishing trang giả mạo trở nên bất khả thi về mặt mật mã!

#### 4. Thực tế Third-Party Cookies, Privacy Sandbox & CHIPS (`Partitioned`) Năm 2026

Giai đoạn 2020–2025 chứng kiến nhiều biến động lớn quanh kế hoạch xóa bỏ cookie bên thứ ba (*Third-Party Cookies*) trên Chrome. Đến thực tế năm **2026**, bức tranh toàn ngành đã định hình rõ ràng ở trạng thái cân bằng thực dụng hơn:
- **Safari (ITP)** và **Firefox (Total Cookie Protection / dFPI)** mặc định chặn hoặc **phân vùng hoàn toàn** cookie và lưu trữ của bên thứ ba theo trang web cấp cao nhất (*Top-Level Site*).
- **Google Chrome** sau nhiều lần điều chỉnh lộ trình Privacy Sandbox đã chuyển hướng khỏi việc ép tắt đơn phương 100% third-party cookies sang **trao quyền kiểm soát trực tiếp cho người dùng trong cài đặt trình duyệt**, đồng thời đẩy mạnh cơ chế phân vùng bắt buộc và giảm thiểu theo dõi chéo trang:
  1. **CHIPS (*Cookies Having Independent Partitioned State*):** Thêm thuộc tính **`Partitioned`** vào header `Set-Cookie`. Thay vì chia sẻ chung một hũ cookie toàn cục mỗi khi bạn nhúng widget chat hỗ trợ `support-chat.tld` trên cả `shop-a.com` lẫn `shop-b.com`, trình duyệt khóa cookie theo cặp kép **`(Top-Level Site, Cookie Origin)`**! Điều này giúp widget nhúng giữ được trạng thái đăng nhập hợp pháp trên `shop-a.com` mà hoàn toàn không thể theo dõi người dùng khi họ chuyển sang `shop-b.com`.
  2. **Storage Access API (`document.requestStorageAccess()`):** Cơ chế chuẩn hóa để một `<iframe>` nhúng bên thứ ba (như nút nhúng đăng nhập hoặc thanh toán) xin phép người dùng và trình duyệt cấp quyền truy cập tạm thời vào cookie unpartitioned của chính nó một cách minh bạch.
  3. **Bounce Tracking Mitigations & State Partitioning:** Toàn bộ `IndexedDB`, `localStorage`, `Cache Storage`, `BroadcastChannel` và cả `HTTP Cache` bên trong iframe bên thứ ba đều đã bị **Storage Partitioning** chia tách theo Top-Level Site trên cả Chrome, Firefox và Safari!

```http
HTTP/1.1 200 OK
Set-Cookie: __Host-widget_session=abc123xyz; Path=/; Secure; HttpOnly; SameSite=None; Partitioned
```

:::modern2026 Bức tranh Tổng hợp Nền tảng Web 2026 | status=evolved
Nhìn lại toàn bộ tiến hóa từ mô hình web đầu thế kỷ 21 đến năm **2026**, ba xu hướng kiến trúc mang tính quyết định đã ổn định và trở thành tiêu chuẩn mặc định cho mọi kỹ sư:
1. **Hiệu năng được đo bằng Cảm nhận Thực & Dự đoán Thông minh:** **INP** ($\le 200\text{ ms}$) và **LoAF** buộc mọi ứng dụng kiểm soát chặt chẽ Main Thread bằng `scheduler.yield()`, Compositor-only animations và **Speculation Rules `prerender`** + **View Transitions** để MPA đạt độ mượt không thua kém SPA.
2. **Phần cứng Gần Bản địa trong Hộp cát Chặt chẽ:** **WebGPU** (hỗ trợ rộng rãi trên Desktop, Android và chuẩn hóa tiếp trên iOS/Safari 26+), **WasmGC** và **OPFS** biến trình duyệt thành nền tảng chạy cả ứng dụng sáng tạo đồ họa lẫn suy luận AI cục bộ mà không phá vỡ rào chắn **Site Isolation + OS Sandbox**.
3. **Quyền riêng tư Mặc định theo Phân vùng (*Partitioned by Default*):** Mọi trạng thái phía khách (`Cookies` với **CHIPS `Partitioned`**, `IndexedDB`, `Cache Storage`, `HTTP Cache`) được cách ly theo Top-Level Site, và xác thực **Passkeys/WebAuthn** thay thế dần mật khẩu truyền thống dễ bị phishing.
:::

---

## Tóm tắt Chương 6 & Tổng kết Toàn Sách

1. **Core Web Vitals** đo chính xác trải nghiệm thực tế: **LCP** ($\le 2{,}5\text{ s}$) qua 4 pha từ TTFB đến Render Delay; **INP** ($\le 200\text{ ms}$) thay thế FID bằng cách cộng trọn **Input Delay + Processing + Presentation Delay**; **CLS** ($\le 0{,}10$) tính theo $\text{Impact Fraction} \times \text{Distance Fraction}$.
2. **Speculation Rules (`prerender`)** kết hợp **View Transitions API** mang lại trải nghiệm chuyển trang tức thì cho kiến trúc đa trang (MPA) mà vẫn phải xử lý đúng header `Sec-Purpose` và `document.prerendering`.
3. **WebGPU** và **WasmGC** khai mở sức mạnh tính toán song song GPU và các ngôn ngữ GC trên nền tảng web an toàn; **Passkeys (WebAuthn)** gắn khóa bất đối xứng vào Origin chống phishing; còn **CHIPS (`Partitioned`)** và **Storage Partitioning** định hình chuẩn quyền riêng tư thực tế năm 2026.

Khi nhìn lại toàn bộ hành trình từ **Chương 0** đến **Chương 6**, bạn đã nắm trong tay một bản đồ mạch lạc nối liền mọi lớp của trình duyệt hiện đại: từ tiến trình OS bị khóa bởi `seccomp-bpf`/`AppContainer` và **Site Isolation** (`Ch.01`), đi qua đường ống dựng hình **DOM/CSSOM/Layout/Compositor** (`Ch.02`), bộ máy **Event Loop / `rAF` / Web Workers** (`Ch.03`), lớp giáp bảo mật **SOP/CORS/CSP3/Trusted Types/Cookies** (`Ch.04`), hạ tầng lưu trữ **IndexedDB/OPFS/Service Worker** (`Ch.05`), cho tới các chỉ số đo lường và chuẩn Web năm **2026** (`Ch.06`).
