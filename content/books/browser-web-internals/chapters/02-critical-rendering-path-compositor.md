# Chương 2: Critical Rendering Path — Parsing, Style, Layout, Paint & Compositor

Khi Network Process bơm từng gói byte `text/html` vào Mojo Data Pipe của Renderer Process, mục tiêu sống còn của trình duyệt là biến dòng byte nhị phân đó thành các điểm ảnh phát sáng trên màn hình trong thời gian ngắn nhất có thể — đồng thời duy trì nhịp vẽ mượt mà ở **$60\text{ Hz}$ ($16{,}67\text{ ms}$ mỗi khung hình)** hay **$120\text{ Hz}$ ($8{,}33\text{ ms}$ mỗi khung hình)**. Toàn bộ chuỗi dây chuyền biến đổi từ HTML/CSS thành khung hình GPU này mang tên **Critical Rendering Path (CRP)**.

Hiểu sai một mắt xích nhỏ trong Critical Rendering Path là nguyên nhân hàng đầu khiến những trang web tưởng chừng đơn giản lại bị trắng màn hình nhiều giây khi mới tải, hoặc giật khung hình thảm hại khi cuộn danh sách dài. Chương này bóc tách chi tiết cả năm công đoạn trong đường ống kết xuất của Blink/WebKit/Gecko: **HTML/CSS Parsing**, **DOM + CSSOM + Style Recalculation**, **Layout (Reflow) & bẫy Layout Thrashing**, **Paint & GPU Rasterization**, và **Compositor Thread**.

---

## 2.1. Streaming HTML Parser, Speculative Preload Scanner & Cuộc chiến với `<script>`

### Lớp 1 — Bài toán & Trực giác Thực tế

Trình duyệt **không đợi** tải xong toàn bộ tệp HTML $200\text{ KB}$ mới bắt đầu xử lý. Ngay khi nhận được những byte đầu tiên qua mạng, bộ phân tích cú pháp (**HTML Parser**) bắt đầu xây dựng cây DOM theo luồng (**streaming**). Tuy nhiên, HTML cho phép JavaScript sửa đổi cấu trúc văn bản ngay lúc đang phân tích (qua `document.write()` cổ điển hoặc chèn nút trực tiếp), buộc bộ phân tích phải tuân thủ quy tắc nghiêm ngặt: **gặp thẻ `<script>` đồng bộ là phải dừng ngay tại chỗ**.

Nếu bạn đặt ba thẻ `<script src="...">` không thuộc tính trong `<head>`, đường ống dựng cây DOM phải dừng lại chờ tải mạng tuần tự hết file này đến file khác, đẩy thời điểm hiển thị nội dung đầu tiên lùi lại hàng giây. Tệ hơn nữa, nếu phía trên `<script>` lại có một thẻ `<link rel="stylesheet" href="app.css">`, trình duyệt còn buộc phải **chờ tải và dựng xong cây CSSOM mới được phép chạy `<script>`** — vì mã JS có thể gọi `getComputedStyle()` để đọc kiểu của phần tử!

### Lớp 2 — Giải phẫu Luồng Byte → Token → DOM & Preload Scanner

Theo đặc tả HTML5, **HTML Parser** chạy theo một máy trạng thái hữu hạn gồm bốn bước kế tiếp:

```text
  Luồng Byte (UTF-8) ──▶ [Decoding] ──▶ [Tokenization State Machine] ──▶ [Tree Construction] ──▶ Cây DOM
                                               │
     (Nếu Main Parser bị chặn ở <script>)      ▼
                                      [Speculative Preload Scanner]
                                      (Quét trước luồng token thô trên luồng phụ/nhìn trước
                                       để phát hiện sớm <img>, <link>, <script>, <font> và tải song song!)
```

1. **Tokenization & Tree Construction:** Bộ tách từ (*Tokenizer*) đọc từng ký tự để tạo thẻ mở (`StartTag: div`), thuộc tính (`id="app"`), văn bản (`Text`), thẻ đóng (`EndTag: div`). Bộ dựng cây (*Tree Builder*) dùng một ngăn xếp các phần tử đang mở (*Stack of Open Elements*) để gắn nút vào **DOM**. Không giống trình phân tích XML vốn ném lỗi ngay khi thiếu thẻ đóng, HTML Parser cực kỳ khoan dung (*error recovery*): nó tự động chèn thẻ đóng ẩn hoặc tái cấu trúc cây theo chuẩn WHATWG (ví dụ tự bọc `<tr>` vào `<tbody>`).
2. **Speculative Preload Scanner (Trình quét Tải trước Suy đoán):** Ra đời từ năm 2008 khi nhận ra rằng lúc HTML Parser bị đóng băng để đợi tải `vendor.js`, băng thông mạng bị bỏ phí hoàn toàn. Trình duyệt gắn thêm một bộ quét nhẹ chạy song song nhìn lướt các byte HTML phía sau điểm dừng: hễ thấy `<img src="hero.webp">`, `<link rel="stylesheet">` hay `<script defer src="app.js">`, Preload Scanner lập tức gửi yêu cầu tải qua Network Process trước mà không cần chờ Main HTML Parser đi tới dòng đó.
3. **Bốn chế độ nạp Script và Tác động Lên Đường ống:**

| Cách khai báo `<script>` | Khi nào tải mạng? | Chặn HTML Parser? | Chờ CSSOM trước khi chạy? | Thứ tự thực thi & Mốc sự kiện |
| :--- | :--- | :--- | :--- | :--- |
| `<script src="a.js">` (Mặc định) | Ngay khi gặp thẻ (hoặc Preload Scanner) | **Có — Dừng parser** cho tới khi tải & chạy xong | **Có** (chờ mọi stylesheet đứng trước) | Đúng thứ tự trong HTML; chạy **trước** `DOMContentLoaded`. |
| `<script async src="a.js">` | Song song ngay khi phát hiện | Không chặn khi tải; **chặn parser ngay lúc thực thi** khi vừa tải xong | Không nhất thiết chờ (trừ trường hợp đồng bộ sau CSS) | **Không bảo đảm thứ tự** (file nào xong trước chạy trước); có thể chạy trước hoặc sau `DOMContentLoaded`. |
| `<script defer src="a.js">` | Song song ngay khi phát hiện | **Không bao giờ chặn** HTML Parser | **Có** (chờ parser & CSSOM xong) | Giữ nguyên **đúng thứ tự xuất hiện**; chạy ngay **trước** `DOMContentLoaded`. |
| `<script type="module" src="a.mjs">` | Song song + đệ quy cây `import` | **Không chặn** (hành xử mặc định như `defer`) | **Có** | Chạy theo thứ tự đồ thị phụ thuộc; bật `async` trên `type="module"` làm nó chạy ngay khi xong toàn bộ cây `import`. |

```html
<!-- Minh họa tối ưu thứ tự gợi ý tài nguyên trong <head> năm 2026 -->
<head>
  <meta charset="utf-8">
  <!-- 1. Gợi ý kết nối sớm tới CDN ảnh/API quan trọng -->
  <link rel="preconnect" href="https://cdn.example.net" crossorigin>
  <!-- 2. CSS lõi đồng bộ (cần tối giản để giải phóng Render-Blocking) -->
  <link rel="stylesheet" href="/assets/critical.css">
  <!-- 3. Ưu tiên băng thông HTTP/2–3 cho ảnh Hero LCP ngay từ đầu -->
  <link rel="preload" as="image" href="/assets/hero.avif" fetchpriority="high">
  <!-- 4. Script ứng dụng luôn dùng defer hoặc type="module" để không khóa HTML Parser -->
  <script type="module" src="/assets/app.js"></script>
</head>
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Dù Preload Scanner rất thông minh, nó **không thể** nhìn thấy các tài nguyên được nhúng động bên trong file JavaScript (ví dụ `fetch("/api/user")` hoặc `import()` lồng sâu) hay URL ảnh nền `background-image: url(...)` nằm bên trong file CSS bên ngoài cho tới khi file CSS đó tải xong và được phân tích. Do đó, các kỹ sư hiệu năng năm 2026 tận dụng thuộc tính **`fetchpriority="high"`** cho ảnh LCP chính trên trang (thay vì dùng JS chèn ảnh) và header **`103 Early Hints`** để máy chủ đẩy gợi ý `<link rel="preload">` xuống trình duyệt ngay trong lúc backend đang còn dựng phần thân HTML SSR!

---

## 2.2. CSSOM, Style Recalculation, Layout (Reflow) & Bẫy Layout Thrashing

### Lớp 1 — Bài toán & Trực giác Thực tế

Khi có cây **DOM** (nội dung gì?) và cây **CSSOM** (trông như thế nào?), trình duyệt bước vào hai bước nặng CPU nhất trên Main Thread:
1. **Style Recalculation:** Quyết định mỗi nút DOM mang bộ giá trị CSS cụ thể nào (`color`, `font-size`, `display`, `margin-left` quy đổi mọi đơn vị `rem`, `em`, `%` thành `px` tuyệt đối).
2. **Layout (Reflow):** Chuyển các quy tắc CSS thành **tọa độ hình học thật** `(x, y, width, height)` trên trang giấy ảo có kích thước bằng cửa sổ nhìn (*viewport*).

Một ngộ nhận rất phổ biến là nghĩ rằng "sửa CSS của một thẻ nhỏ thì trình duyệt chỉ tính lại đúng thẻ đó". Thực tế không đơn giản vậy: trong mô hình hộp CSS (*CSS Box Model*), chiều rộng của thẻ cha có thể phụ thuộc vào độ dài chữ của thẻ con, vị trí của thẻ anh em phía dưới lại phụ thuộc vào chiều cao của thẻ phía trên. Thay đổi `font-size` ở gốc tài liệu có thể kích hoạt tính toán lại bố cục cho hàng nghìn nút trên toàn trang!

### Lớp 2 — Giải phẫu Style Matching, Layout Tree & Forced Synchronous Layout

#### A. Style Recalculation: Khớp Selector từ Phải sang Trái

Tại sao các kỹ sư Blink/Gecko viết bộ khớp CSS selector theo chiều **từ phải sang trái** (*right-to-left*)? Giả sử trong CSS có quy tắc `.sidebar ul li a.active`. Nếu duyệt từ trái sang phải (tìm mọi `.sidebar` rồi quét toàn bộ cây con bên dưới xem có `a.active` không), trình duyệt phải quay lui qua hàng trăm nhánh vô ích. Khi duyệt **từ phải sang trái** cho một phần tử `<a>` cụ thể vừa được tạo hoặc sửa đổi, engine kiểm tra ngay:
1. Nút hiện tại có phải thẻ `<a>` mang class `.active` không? Nếu không → **loại bỏ quy tắc ngay lập tức trong $O(1)$**!
2. Nếu khớp, mới lần ngược con trỏ `parent` lên trên kiểm tra `<li>` → `<ul>` → `.sidebar`.

Sau khi thu thập toàn bộ quy tắc khớp, engine tính độ ưu tiên (*Specificity* + `@layer` cascade) và **thừa kế** (*inheritance*) các thuộc tính như `color`, `font-family` xuống cây, tạo ra đối tượng **`ComputedStyle`** cho từng phần tử.

#### B. Từ DOM + CSSOM sang Render/Layout Tree

Cây **Layout Tree** (trước đây gọi là *Render Tree*) **không phải** bản sao 1-1 của DOM:
- Mọi thẻ không hiển thị (`<head>`, `<script>`, `<style>`, phần tử có `display: none`) bị **loại bỏ hoàn toàn** khỏi Layout Tree.
- Ngược lại, phần tử có `visibility: hidden` hoặc `opacity: 0` **vẫn nằm trong Layout Tree** vì chúng vẫn chiếm không gian hình học (*bounding box*).
- Các phần tử ảo như `::before` và `::after` không tồn tại trong DOM, nhưng lại được chèn thành nút thật trong Layout Tree; ngoài ra, đặt một nút `block` cạnh một nút `inline` khiến engine sinh thêm các **Anonymous Block Boxes** để bảo toàn quy tắc dòng chảy bố cục.

#### C. Forced Synchronous Layout & Layout Thrashing

Hãy hình dung chu trình chuẩn của một khung hình: mọi lệnh thay đổi DOM/CSS trong JS chỉ **đánh dấu cờ bẩn (*dirty bit*)** lên các nút bị ảnh hưởng trên Layout Tree, rồi chờ tới cuối khung hình mới chạy một lượt pha Layout tổng hợp.

```text
  LUỒNG CHẨN ĐOÁN: CHUẨN HÓA (1 LAYOUT) VS LAYOUT THRASHING (N LAYOUT ĐỒNG BỘ)

  [Chuẩn tối ưu - Batched Read / Write]:
    JS Read (1 lần Layout nếu sạch) ──▶ JS Write x 120 (chỉ đánh dấu dirty) ──▶ [VSync] ──▶ 1 Layout ──▶ Paint

  [Layout Thrashing - Xen kẽ Đọc-Ghi trong vòng lặp]:
    Vòng i=0: Write style.top (Dirty!) ──▶ Read offsetHeight (ÉP LAYOUT NGAY LẬP TỨC!)
    Vòng i=1: Write style.top (Dirty!) ──▶ Read offsetHeight (ÉP LAYOUT LẦN 2!)
    ...
    Vòng i=119: Write style.top (Dirty!) ──▶ Read offsetHeight (ÉP LAYOUT LẦN 120!)
    ==> Tiêu tốn ~22-30 ms trên Main Thread -> Vượt quá 16,67 ms -> RỚT KHUNG HÌNH (Jank)!
```

:::concept Danh sách Thuộc tính Ép Đồng bộ Layout (Forced Reflow Triggers)
Mỗi khi JavaScript đọc bất kỳ thuộc tính hình học hoặc vùng cuộn nào dưới đây **trong trạng thái cây Layout đang bị đánh dấu bẩn**, trình duyệt bị ép phải xả ngay hàng đợi thay đổi và chạy lại pha Style + Layout đồng bộ ngay tại dòng code đó:
- **Kích thước & Vị trí Phần tử:** `elem.offsetTop`, `elem.offsetLeft`, `elem.offsetWidth`, `elem.offsetHeight`, `elem.clientWidth`, `elem.clientHeight`, `elem.scrollWidth`, `elem.scrollHeight`, `elem.scrollTop`, `elem.getBoundingClientRect()`, `elem.getClientRects()`.
- **Văn bản & Cửa sổ:** `window.scrollX`, `window.scrollY`, `window.innerWidth`, `window.getComputedStyle(elem)` (khi hỏi thuộc tính phụ thuộc bố cục như `width`, `height`, `top`), `range.getBoundingClientRect()`.
:::

Đoạn mã dưới đây cho thấy cách sửa lỗi Layout Thrashing bằng kỹ thuật **FastDOM / Read-Write Batching** hoặc sử dụng **`transform`** để tách hoàn toàn khỏi pha Layout:

```javascript
// TỆ: Đọc và ghi xen kẽ làm Main Thread tính lại Layout N lần mỗi khung hình
function updateCardsBad(cards) {
  for (let i = 0; i < cards.length; i++) {
    const rect = cards[i].getBoundingClientRect(); // READ -> Ép Layout nếu vòng trước vừa ghi!
    cards[i].style.top = (rect.top + 4) + "px";    // WRITE -> Đánh dấu bẩn Layout Tree!
  }
}

// TỐT HƠN: Gom toàn bộ READ trước khi thực hiện WRITE (chỉ 1 lần Layout mỗi frame)
function updateCardsBatched(cards, offsets) {
  const tops = new Float64Array(cards.length);
  for (let i = 0; i < cards.length; i++) {
    tops[i] = cards[i].offsetTop; // READ tập trung -> 0 lần bẩn ở giữa
  }
  for (let i = 0; i < cards.length; i++) {
    cards[i].style.top = (tops[i] + offsets[i]) + "px"; // WRITE tập trung -> tính 1 lần cuối frame
  }
}

// TỐI ƯU NHẤT (60/120 FPS): Dùng transform trên Composite Layer -> 0 lần Layout, 0 lần Paint!
function updateCardsCompositor(cards, deltaY) {
  for (let i = 0; i < cards.length; i++) {
    cards[i].style.transform = `translate3d(0, ${deltaY[i]}px, 0)`;
  }
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Để giảm phạm vi lan truyền khi tính lại Style và Layout trên các ứng dụng SPA hàng chục nghìn nút DOM, CSS hiện đại năm 2026 cung cấp hai vũ khí cực mạnh ở tầng trình duyệt:
- **`contain: layout paint` (hoặc `contain: strict`):** Cam kết với Blink/Gecko rằng mọi thay đổi bên trong hộp con sẽ không ảnh hưởng tới kích thước hay việc vẽ bên ngoài hộp đó, cho phép engine giới hạn vùng **Relayout** ở đúng phạm vi cây con (*Layout Boundary*).
- **`content-visibility: auto` kèm `contain-intrinsic-size`:** Cho phép trình duyệt **bỏ qua hoàn toàn pha Style, Layout và Paint** đối với những khối nội dung nằm ngoài vùng nhìn (*off-screen*), giảm thời gian dựng trang ban đầu trên các trang dài tới $50\text{–}80\%$ mà không cần viết JS ảo hóa danh sách thủ công!

---

## 2.3. Paint, Display Lists, GPU Rasterization & Luồng Compositor (`16,67 ms`)

### Lớp 1 — Bài toán & Trực giác Thực tế

Biết được mỗi hộp nằm ở tọa độ nào (`Layout`) vẫn chưa đủ để tô sáng điểm ảnh trên màn hình. Trình duyệt còn phải quyết định **hộp nào đè lên hộp nào** (theo *Stacking Context* / `z-index`), vẽ viền, đổ bóng, tô màu chuyển sắc (*gradient*) và chữ viết lên từng bề mặt. Nếu mỗi lần người dùng cuộn trang hoặc di chuyển một nút thông báo, CPU lại phải vẽ lại từng pixel của toàn bộ màn hình $2560 \times 1440$ ($3{,}68$ triệu điểm ảnh $\times 4\text{ byte} \approx 14{,}7\text{ MB}$ mỗi khung!), hiệu năng sẽ sụp đổ ngay lập tức.

Giải pháp kiến trúc của mọi trình duyệt hiện đại là **chia trang web thành nhiều lớp đồ họa xếp chồng (Composited Layers)** — giống như các tờ phim trong suốt (*acetates*) đặt chồng lên nhau trong phim hoạt hình vẽ tay. Thay vì vẽ lại toàn bộ bức tranh khi một nhân vật bước đi, bạn chỉ cần dịch chuyển tọa độ của đúng tờ phim trong suốt chứa nhân vật đó trên GPU!

### Lớp 2 — Giải phẫu Đường ống Paint → Raster → Compositor Thread

Hãy bám sát hành trình từ cuối pha Layout trên **Main Thread** cho tới lúc GPU xuất khung hình ra màn hình thông qua sơ đồ sau:

```text
  MAIN THREAD (Renderer Process)
  ┌───────────────┐   ┌──────────────┐   ┌──────────────┐   ┌───────────────────┐
  │ 1. Style      │──▶│ 2. Layout    │──▶│ 3. Paint     │──▶│ 4. Layerize &     │
  │ Recalculation │   │ (Geometry)   │   │ (DisplayList)│   │    Commit Tree    │
  └───────────────┘   └──────────────┘   └──────────────┘   └─────────┬─────────┘
                                                                      │ Commit LayerTree
  ════════════════════════════════════════════════════════════════════▼══════════════
  COMPOSITOR THREAD (Độc lập với JS trên Main Thread!)
  ┌──────────────────────────────────────────────────────────────────────────────────┐
  │ • Chia mỗi Layer thành lưới GPU Tiles (ví dụ 256×256 hoặc 512×512 px)            │
  │ • Gửi Tile cần hiển thị tới GPU Process / Raster Worker để biến DisplayList -> Texture │
  │ • Mỗi xung VSync (16,67 ms @ 60Hz | 8,33 ms @ 120Hz):                            │
  │     - Tự xử lý Scroll (wheel/touch) & CSS/WAAPI transform/opacity Animations!    │
  │     - Tạo CompositorFrame (tập lệnh ghép các GPU Texture bằng ma trận 4x4)       │
  └───────────────────────────────────────┬──────────────────────────────────────────┘
                                          │ Mojo IPC (Viz FrameSink)
                                          ▼
                                 [GPU PROCESS -> MÀN HÌNH]
```

Bốn chi tiết kỹ thuật tầng thấp quyết định tốc độ khung hình nằm ở đây:

1. **Pha Paint thực chất chỉ ghi "Danh sách Lệnh Vẽ" (Display Lists):** Trong Blink/Skia hay WebRender, pha Paint trên Main Thread **không tô thẳng pixel**. Nó đi duyệt cây Layout theo đúng thứ tự vẽ CSS (*Paint Order*: nền → viền → nội dung nổi → inline → outline) và ghi lại một danh sách câu lệnh vector tuần tự (ví dụ: `DrawRect(0,0,300,60, #FFF)`, `DrawText("Hello", 12, 24)`).
2. **Tiling & GPU Rasterization:** Một trang web có thể cao $20{,}000\text{ px}$. Thay vì rasterize toàn bộ chiều cao vào một texture khổng lồ (dễ tràn VRAM), Compositor cắt mỗi Layer thành các ô lưới (**Tiles**) kích thước cỡ `256x256` hoặc `512x512` pixel. Những ô gần *viewport* được ưu tiên giao cho GPU Process rasterize (biến Display List thành Bitmap Texture trong VRAM qua **Skia Ganesh/Graphite** trên Vulkan/Metal/Direct3D), còn những ô ở xa sẽ rasterize sau hoặc bị đẩy khỏi bộ nhớ khi thiếu RAM.
3. **Ngân sách Khung hình $16{,}67\text{ ms}$ ($60\text{ Hz}$) & $8{,}33\text{ ms}$ ($120\text{ Hz}$):**
   Công thức giới hạn thời gian cho một khung hình:
   $$T_{\text{budget}} = \frac{1000\text{ ms}}{f_{\text{refresh}}}$$
   Với màn hình $60\text{ Hz}$, toàn bộ `Input + JS + Style + Layout + Paint + Commit` trên Main Thread cộng với thời gian Compositor ghép khung hình phải hoàn tất dưới **$16{,}67\text{ ms}$** (thực tế phần Main Thread chỉ có khoảng **$10\text{–}12\text{ ms}$** an toàn). Với màn hình ProMotion/LTPO **$120\text{ Hz}$** phổ biến trên smartphone và laptop năm 2026, giới hạn co lại chỉ còn **$8{,}33\text{ ms}$**! Nếu một khung hình chạy mất $24\text{ ms}$, trình duyệt bỏ lỡ $1$ nhịp VSync và khung hình đó bị lặp lại thành $33{,}33\text{ ms}$ ($30\text{ FPS}$), gây cảm giác giật khựng (*jank*).
4. **Thăng cấp Lớp Kết hợp (*Layer Promotion*) và Bẫy Nổ VRAM:**
   Các thuộc tính sau kích hoạt trình duyệt tách phần tử ra thành một **Compositor Layer** độc lập (bỏ qua Layout và Paint khi thay đổi):
   - Hoạt ảnh hoặc thay đổi trên **`transform`** (`translate3d`, `scale`, `rotate`), **`opacity`**, hoặc một số trường hợp **`filter`/`backdrop-filter`**.
   - Phần tử `<video>`, `<canvas>` WebGL/WebGPU, hoặc `<iframe>` chạy ở tiến trình khác (OOPIF).
   - Thuộc tính CSS **`will-change: transform`** hoặc **`will-change: opacity`** gợi ý trình duyệt tạo sẵn GPU Texture trước khi hoạt ảnh bắt đầu.

```css
/* CẤM LẠM DỤNG: Gắn will-change lên hàng loạt phần tử tĩnh sẽ đốt cháy VRAM GPU! */
.bad-list-item {
  will-change: transform, opacity; /* 500 card * (400*120*4 B) ~= 96 MB VRAM lãng phí! */
}

/* CHUẨN XÁC: Chỉ tách layer cho phần tử thực sự đang chuyển động hoặc khi hover/active */
.drawer-panel {
  transform: translate3d(-100%, 0, 0);
  transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
  will-change: transform;
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

:::modern2026 RenderingNG, Skia Graphite & Bẫy Layer Explosion Năm 2026 | status=evolved
Kiến trúc **RenderingNG** của Chromium (và **WebRender** viết bằng Rust trên Firefox) đã hoàn thiện mô hình kết xuất đa tầng vào năm 2026:
- **Skia Graphite (Vulkan / Metal / Dawn-WebGPU backend):** Thay thế dần Skia Ganesh cũ, tận dụng tối đa khả năng ghi song song command buffer của GPU hiện đại để tăng tốc rasterize vector/chữ/bóng đổ phức tạp.
- **CompositeAfterPaint (CAP):** Không còn đoán trước danh sách lớp cứng nhắc trước pha Paint; Blink ghi trước toàn bộ *PaintChunks* và *Property Trees* (Transform/Clip/Effect/Scroll Trees) rồi mới quyết định gom nhóm lớp (*Layer Squashing*) tối ưu nhất sau pha Paint, giảm mạnh lỗi tốn VRAM do chồng lấn `z-index` (*implicit compositing*).
- **Trade-off kinh điển cần nhớ:** Một phần tử kích thước $1000 \times 1000\text{ px}$ được thăng cấp thành GPU Layer chiếm ít nhất $1000 \times 1000 \times 4 = 4\text{ MB}$ VRAM (hoặc gấp $4\times$ trên màn hình HiDPI/Retina `devicePixelRatio = 2` thành **$16\text{ MB}$**!). Lạm dụng `will-change: transform` hay `translateZ(0)` lên hàng trăm nút DOM sẽ làm quá tải GPU Process và kích hoạt lỗi rớt texture hoặc crash tab trên thiết bị di động.
:::

Ngoài ra, hãy nhớ một cảnh báo quan trọng về **Scroll Listeners**: nếu bạn gắn `window.addEventListener("touchstart", fn)` hoặc `"wheel"` mà không khai báo **`{ passive: true }`**, Compositor Thread **không dám** tự cuộn trang ngay khi người dùng chạm màn hình mà phải chờ Main Thread chạy xong hàm lắng nghe (đề phòng hàm đó gọi `e.preventDefault()`). Bật `{ passive: true }` giải phóng hoàn toàn Compositor Thread khỏi sự trì hoãn của Main Thread!

---

## Tóm tắt Chương 2

1. **HTML Parser** chạy dạng streaming và có thể bị chặn đứng bởi `<script>` đồng bộ hoặc CSSOM; **Preload Scanner** quét trước luồng byte để nạp song song CSS/ảnh/script `defer`/`module`.
2. **Style Recalculation** khớp CSS selector từ **phải sang trái**; **Layout Tree** loại bỏ `display: none` và tính tọa độ hình học.
3. Đọc thuộc tính hình học (`offsetHeight`, `getBoundingClientRect()`) ngay sau khi sửa DOM trong vòng lặp tạo ra **Forced Synchronous Layout / Layout Thrashing**, đẩy thời gian khung hình vượt xa ngưỡng $16{,}67\text{ ms}$.
4. **Paint** ghi Display List, **Compositor Thread** chia thành GPU Tiles và ghép trực tiếp các thay đổi **`transform` / `opacity`** với độ trễ dưới mili-giây mà không đụng tới Layout hay Paint trên Main Thread.

Ở **Chương 3**, chúng ta sẽ mổ xẻ cỗ máy điều phối thời gian nằm ngay bên trong Main Thread đó cùng khả năng tách tác vụ nặng ra ngoài luồng chính: **Event Loop, Microtask Drain, Nhịp VSync (`rAF` / `scheduler.yield()`) & Web Workers**.
