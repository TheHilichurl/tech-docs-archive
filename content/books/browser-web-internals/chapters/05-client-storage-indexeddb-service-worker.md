# Chương 5: Lưu trữ Phía Khách, Offline-First PWA & Vòng đời Service Worker

Một trình duyệt hiện đại không chỉ hiển thị tài liệu trực tuyến nhất thời: các ứng dụng web phức tạp năm 2026 như trình soạn thảo thiết kế đồ họa, IDE trên web, trình đọc tài liệu ngoại tuyến (**PWA**) hay cơ sở dữ liệu chạy cục bộ cần lưu trữ hàng trăm megabyte dữ liệu có cấu trúc và phục vụ giao diện tức thì ngay cả trên chuyến bay không có Internet. Để đạt được điều đó, nền tảng Web cung cấp nhiều cơ chế lưu trữ phía khách (**Client Storage**) và một tiến trình proxy lập trình được mang tên **Service Worker**.

Tuy nhiên, chọn sai API lưu trữ (lạm dụng `localStorage` cho dữ liệu lớn) hoặc viết sai vài dòng trong trình xử lý vòng đời của Service Worker (`skipWaiting()` kèm vòng lặp xóa sạch Cache Storage) có thể gây treo giao diện người dùng hoặc làm toàn bộ tab đang mở của khách hàng bị gãy hỏng hoàn toàn ngay lúc bạn vừa phát hành phiên bản mới! Chương này mổ xẻ bản chất tầng thấp của `localStorage` vs **IndexedDB** vs **OPFS**, cơ chế hạn mức của **Cache Storage**, toàn bộ máy trạng thái **Service Worker (`install -> waiting -> activate`)**, và các chiến lược bộ đệm **Offline-First**.

---

## 5.1. `localStorage` Trap vs `IndexedDB` & Origin Private File System (`OPFS`)

### Lớp 1 — Bài toán & Trực giác Thực tế

Khi cần lưu một trạng thái người dùng hoặc bộ đệm danh sách bài viết dưới máy khách, API đầu tiên hầu hết người mới nghĩ đến là `localStorage.setItem("cache", JSON.stringify(bigData))`. Về bề ngoài nó cực kỳ tiện dụng: không cần `async/await`, chỉ 1 dòng lệnh là xong. Nhưng bên dưới vẻ tiện lợi đó là **ba cái bẫy hiệu năng nghiêm trọng**:

1. **Chặn đồng bộ trên Main Thread (Synchronous Blocking I/O):** Vì đặc tả `Web Storage` (`localStorage` / `sessionStorage`) được định nghĩa là API đồng bộ từ năm 2009, ngay khoảnh khắc trang web của bạn mở lên hoặc gọi `localStorage.getItem()` lần đầu tiên, Renderer Process buộc phải đồng bộ hóa toàn bộ kho lưu trữ của Origin đó từ **Storage Process** qua Mojo IPC vào bộ nhớ (trên Chromium thậm chí phải nạp toàn bộ map `localStorage` của Origin lên RAM ngay khi khởi tạo ngữ cảnh nếu có truy cập!).
2. **Tuần tự hóa UTF-16 & Giới hạn ~5–10 MB:** Mọi khóa và giá trị trong `localStorage` bị ép thành chuỗi **UTF-16** ($2\text{ byte}$ mỗi ký tự ASCII!), tức là $5\text{ MB}$ giới hạn thực chất chỉ chứa tối đa khoảng $2{,}5\text{ triệu}$ ký tự ASCII trước khi ném ngoại lệ `QuotaExceededError`. Chưa kể chi phí `JSON.stringify` và `JSON.parse` lớn chạy hoàn toàn đồng bộ trên Main Thread, dễ dàng tạo ra Long Task trên $50\text{ ms}$!
3. **Khóa chia sẻ giữa các Tab & Cấm truy cập từ Web Worker:** Do yêu cầu đồng bộ nhất quán giữa mọi tab cùng Origin, `localStorage` không thể truy cập từ **Web Worker** hoặc **Service Worker**.

### Lớp 2 — Giải phẫu IndexedDB (B-Tree/LSM ACID Store) & OPFS

Để lưu trữ dữ liệu có cấu trúc hoặc tệp nhị phân lớn mà không làm đóng băng khung hình, nền tảng Web cung cấp hai kiến trúc bất đồng bộ phân tầng:

| Tiêu chí Kỹ thuật | `localStorage` / `sessionStorage` | `IndexedDB` | `OPFS` (*Origin Private File System*) |
| :--- | :--- | :--- | :--- |
| **Mô hình Thực thi** | **Đồng bộ (Blocking Main Thread)** | **Bất đồng bộ** (Event-driven / Transaction) | **Bất đồng bộ** trên Main Thread + **Đồng bộ cực nhanh trong Worker** (`SyncAccessHandle`) |
| **Truy cập trong Worker / SW?** | **Không** | **Có** (cả Dedicated Worker & Service Worker) | **Có** (tối ưu nhất trong Dedicated Worker) |
| **Cấu trúc Lưu trữ Tầng dưới** | Key-Value chuỗi UTF-16 (SQLite/LevelDB map) | **NoSQL Object Store + Multi-Indexes** trên **LevelDB / SQLite B-Tree** với giao dịch **ACID** | Hệ thống tệp ảo riêng tư ánh xạ trực tiếp tới file OS cục bộ |
| **Kiểu Dữ liệu Lưu trữ** | Chỉ `String` (UTF-16) | Mọi kiểu hỗ trợ **Structured Clone** (`Object`, `Array`, `Date`, `Blob`, `ArrayBuffer`, `Map`, `Set`) | Luồng byte nhị phân thô (`read`/`write` tại offset bất kỳ, `truncate`, `flush`) |
| **Hạn mức Dung lượng** | Cố định thấp (~5–10 MB mỗi Origin) | Động theo ổ đĩa trống (lên tới **10%–60% dung lượng trống**, hàng GB!) | Động cùng hạn mức chung của Origin (lên tới hàng GB!) |

#### A. Giải phẫu Cơ chế Giao dịch của IndexedDB

**IndexedDB** không phải một bảng băm đơn giản mà là một cơ sở dữ liệu nhúng có lược đồ phiên bản (*Schema Versioning*), giao dịch **ACID** (`readonly` cho phép nhiều giao dịch song song, `readwrite` khóa theo phạm vi các *Object Store* được khai báo), và **B-Tree Indexes** cho phép truy vấn phạm vi (`IDBKeyRange.bound(a, b)`) qua **Cursor** mà không phải tải toàn bộ bảng vào RAM:

```javascript
// Quy trình mở DB, nâng cấp schema & thực hiện giao dịch ACID với IndexedDB
function openDocsDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("techdocs_offline", 2);

    // Chạy duy nhất khi tạo mới hoặc tăng version (tạo ObjectStore & B-Tree Index tại đây)
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const store = event.oldVersion < 1
        ? db.createObjectStore("chapters", { keyPath: "id" })
        : req.transaction.objectStore("chapters");

      if (!store.indexNames.contains("by_book")) {
        store.createIndex("by_book", "bookId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveAndQueryChapter(db, record) {
  // 1. Giao dịch ghi readwrite: tự động commit khi Event Loop hết task dùng transaction!
  await new Promise((resolve, reject) => {
    const tx = db.transaction(["chapters"], "readwrite");
    tx.objectStore("chapters").put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  // 2. Truy vấn theo Index B-Tree (không đọc toàn bộ DB vào bộ nhớ)
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["chapters"], "readonly");
    const index = tx.objectStore("chapters").index("by_book");
    const req = index.getAll(IDBKeyRange.only(record.bookId));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
```

> **Bẫy "Transaction InactiveError" của IndexedDB:** Một giao dịch IndexedDB **tự động commit ngay tại thời điểm kết thúc lượt quay Event Loop (sau khi xả xong Microtasks)** nếu không còn yêu cầu DB mới nào đang chờ! Do đó, nếu bạn mở `tx = db.transaction(...)` rồi `await fetch(...)` ở giữa, giao dịch sẽ tự đóng lại trước khi `fetch` xong và ném lỗi `TransactionInactiveError` khi bạn cố `store.put(...)` tiếp. Luôn chuẩn bị xong dữ liệu mạng **trước** khi mở giao dịch IndexedDB!

#### B. Origin Private File System (OPFS): Khi Web cần Tốc độ Đĩa Gần Bản địa

Mặc dù IndexedDB hỗ trợ giao dịch rất tốt, mỗi lần đọc/ghi vẫn phải đi qua lớp tuần tự hóa *Structured Clone* và giao thức Mojo IPC bất đồng bộ từng bản ghi — quá chậm nếu bạn muốn chạy **SQLite biên dịch sang WebAssembly** hay chỉnh sửa tệp video/âm thanh vài trăm megabyte trực tiếp trên trình duyệt! **OPFS** giải quyết nút thắt này bằng cách cấp cho mỗi Origin một thư mục tệp riêng tư ẩn khỏi giao diện chọn file người dùng, và cho phép **Web Worker** mở khóa độc quyền tệp qua **`createSyncAccessHandle()`**:

```javascript
// Chạy bên trong Dedicated Web Worker để đạt tốc độ I/O tệp gần như C/Rust native!
async function writeBinaryChunkInWorker(bytes) {
  const root = await navigator.storage.getDirectory();
  const fileHandle = await root.getFileHandle("sqlite-wal.bin", { create: true });
  const syncHandle = await fileHandle.createSyncAccessHandle();
  try {
    const size = syncHandle.getSize();
    // Ghi đồng bộ ngay trong Worker không cần Promise overhead trên từng 4KB page!
    const written = syncHandle.write(bytes, { at: size });
    syncHandle.flush();
    return written;
  } finally {
    syncHandle.close(); // Bắt buộc đóng để giải phóng lock cho Worker khác
  }
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Đến năm **2026**, bức tranh lưu trữ phía khách phân vai rạch ròi: `localStorage` chỉ còn phù hợp cho vài trăm byte cấu hình nhẹ (như ID theme đang chọn `sepia`/`dark` để đọc nhanh trong `<script>` inline chống chớp màn hình lúc khởi động); **IndexedDB** là lựa chọn mặc định cho trạng thái ứng dụng có cấu trúc và đồng bộ ngoại tuyến; còn **OPFS** là nền móng bắt buộc cho phần mềm Web nặng (Figma, Photoshop Web, SQLite Wasm, DuckDB Wasm, ứng dụng AI cục bộ lưu trọng số mô hình).

---

## 5.2. `Cache Storage` API, Hạn mức Lưu trữ & Bẫy Phình Dung lượng Opaque Response

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong khi IndexedDB lưu trữ *dữ liệu ứng dụng* (JSON, cấu trúc bảng), một ứng dụng web ngoại tuyến (PWA) còn cần lưu giữ nguyên vẹn **bộ phản hồi HTTP (`Request` → `Response`)** — gồm cả HTML, CSS, JavaScript, ảnh WebP và header HTTP (`Content-Type`, `ETag`, `Cache-Control`). Trình duyệt không cho phép bạn tự can thiệp tùy tiện vào HTTP Disk Cache nội bộ của Network Process; thay vào đó, nó cung cấp **`Cache Storage` API (`window.caches`)** — một kho lưu trữ cặp `Request/Response` nhị phân tách biệt hoàn toàn, chia sẻ chung giữa Main Thread và Service Worker.

### Lớp 2 — Giải phẫu Quota Eviction & Bẫy ~7 MB Của Opaque Response

Toàn bộ dữ liệu của một Origin (gồm IndexedDB + OPFS + Cache Storage + Service Worker registration) dùng chung một quỹ hạn mức gọi là **Origin Quota**. Trình duyệt quản lý quỹ này bằng cơ chế tự động:

1. **Cách tính Quota & Cơ chế Dọn dẹp LRU:**
   - **Chromium (Chrome/Edge):** Áp dụng quỹ động khoảng **$60\%$ tổng dung lượng ổ đĩa khả dụng** dùng chung cho mọi Origin, và từng Origin có thể chiếm tới gần mức đó khi ổ cứng còn rộng.
   - **Firefox:** Giới hạn nhóm (*group limit* theo eTLD+1) khoảng $50\%$ dung lượng trống (tối đa $2\text{ GB}$ mặc định trong một số cấu hình, tối đa $10\text{ GiB}$ trên bản mới).
   - **Safari (WebKit):** Nổi tiếng khắt khe trước đây với mốc cố định; từ Safari 17+ đến năm 2026 sử dụng mô hình động dựa trên dung lượng trống (tối đa khoảng $60\%$ với ứng dụng PWA cài ra màn hình chính, hoặc $\sim 1\text{ GB}$ / $15\text{–}20\%$ cho tab trình duyệt thường), **kèm chính sách xóa toàn bộ dữ liệu viết bằng script sau `7 ngày` không có tương tác người dùng trực tiếp với trang** (nhằm chống lạm dụng lưu trữ theo dõi người dùng!).
   - Khi ổ đĩa thiết bị sắp đầy (*Storage Pressure*), trình duyệt chạy bộ thu hồi theo thuật toán **Least Recently Used (LRU)** theo đơn vị **cả Origin (xóa sạch toàn bộ dữ liệu của một Origin ít dùng cùng lúc — không xóa lẻ tẻ một nửa để tránh hỏng DB!)**, trừ những Origin đã được cấp quyền **`navigator.storage.persist()`**.

:::concept Bẫy "Opaque Response Padding": Vì sao 10 Tấm Ảnh Cross-Origin Lại Ngốn Tới ~70 MB Quota?
Giả sử trang của bạn gọi `fetch("https://cdn.other.com/avatar.jpg", { mode: "no-cors" })` rồi lưu vào `Cache Storage` qua `cache.put(req, res)`. Vì máy chủ ảnh không gửi header CORS, đối tượng `Response` trả về là một **Opaque Response** (`res.type === "opaque"`, `res.status === 0`, JavaScript bị cấm đọc `Content-Length` hay nội dung byte).

Nếu trình duyệt chỉ trừ đúng kích thước thật của file (ví dụ $45{,}120\text{ byte}$) khỏi `navigator.storage.estimate().usage`, mã độc chỉ cần nạp nhiều file ảnh nhỏ rồi gọi `estimate()` để đo chính xác kích thước file bí mật của trang khác — một cuộc tấn công **XS-Leak** lộ kích thước tài liệu nhạy cảm! Để bịt kín kênh rò rỉ này, các trình duyệt **độn ngẫu nhiên (*pad*) kích thước tính phí lên tới khoảng `~7 MB` cho MỖI Opaque Response** lưu trong `Cache Storage`!
- Hậu quả: Chỉ cần lưu nhầm $150$ biểu tượng nhỏ $2\text{ KB}$ từ CDN thiếu CORS ở chế độ `no-cors` vào `Cache Storage`, trình duyệt sẽ tính là bạn đã tiêu thụ **$150 \times 7\text{ MB} \approx 1{,}05\text{ GB}$**, nhanh chóng kích hoạt **`QuotaExceededError`** làm tê liệt toàn bộ ứng dụng!
- Cách phòng tránh: Luôn bật `Access-Control-Allow-Origin` trên CDN để nhận phản hồi `cors` minh bạch (`status === 200`), hoặc tuyệt đối không đưa các phản hồi `status === 0` vào `cache.put()`.
:::

```javascript
// Kiểm tra hạn mức thực tế & tránh bẫy lưu nhầm Opaque Response vào Cache Storage
async function inspectQuotaAndCacheSafely(cacheName, request, response) {
  if (navigator.storage?.estimate) {
    const { usage = 0, quota = 1 } = await navigator.storage.estimate();
    const pct = ((usage / quota) * 100).toFixed(2);
    console.log(`Storage usage: ${(usage / 1048576).toFixed(2)} MiB (${pct}%)`);
  }

  // CHẶN LƯU OPAQUE RESPONSE: Chỉ cache các phản hồi hợp lệ ok (200..299), không lưu status === 0!
  if (!response || !response.ok || response.type === "opaque") {
    return response;
  }

  const cache = await caches.open(cacheName);
  await cache.put(request, response.clone()); // Clone vì body stream chỉ đọc được 1 lần!
  return response;
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Thao tác gọi `navigator.storage.persist()` không tự động hiện hộp thoại xin phép người dùng trên Chrome: trình duyệt âm thầm chấm điểm tự động dựa trên mức độ gắn bó (*site engagement*), việc người dùng đã cài PWA hoặc đánh dấu bookmark. Trên Firefox, trình duyệt hiện thông báo hỏi thẳng người dùng. Dù ở trình duyệt nào, kiến trúc lưu trữ ngoại tuyến tốt phải luôn bọc mọi lệnh ghi vào `try / catch` bắt `QuotaExceededError` và chủ động tự dọn các phiên bản cache cũ thay vì để trình duyệt kích hoạt LRU xóa trắng cả Origin.

---

## 5.3. Vòng đời Service Worker (`install -> waiting -> activate`) & Chiến lược Cache

### Lớp 1 — Bài toán & Trực giác Thực tế

**Service Worker** là một Worker chạy theo sự kiện (*event-driven*) tách biệt khỏi các tab trang web, đóng vai trò như một **máy chủ proxy lập trình được nằm ngay bên trong trình duyệt**. Ngay khi trình duyệt gửi một yêu cầu `GET /app.js` hay điều hướng HTML trong phạm vi (*Scope*) của nó, sự kiện `fetch` trên Service Worker được đánh thức để quyết định: lấy ngay từ `Cache Storage`, đi ra mạng lấy bản mới, hay kết hợp cả hai!

Nhưng chính sức mạnh điều phối tất cả các tab đó tạo ra một bài toán đồng bộ kinh điển: **chuyện gì xảy ra khi người dùng đang mở 2 tab chạy phiên bản `v1` (`index-v1.html` tham chiếu đến `chunk-v1.js`), trong lúc bạn vừa deploy `sw.js` phiên bản `v2` lên máy chủ?** Nếu `v2` nhảy vào chiếm quyền và xóa sạch bộ đệm của `v1` ngay lập tức, hai tab đang mở sẽ sập ngay khi người dùng bấm nút chuyển trang lazy-load `chunk-v1.js`!

### Lớp 2 — Giải phẫu Máy trạng thái Service Worker & Bẫy Xóa Cache Mất An toàn

Để bảo vệ tính nhất quán cho các tab đang mở, trình duyệt vận hành vòng đời của Service Worker qua một **máy trạng thái 6 pha nghiêm ngặt**:

```text
  [sw.js v2 tải về & byte khác v1]
         │
         ▼
  (1) PARSED ──▶ (2) INSTALLING (Sự kiện `install`: precache app-shell v2 vào Cache `app-v2`)
                        │ (Thất bại nếu có file precache trả lỗi 404 -> REDUNDANT!)
                        ▼
                 (3) INSTALLED / WAITING  ◄── TẠM DỪNG TẠI ĐÂY NẾU CÒN TAB V1 ĐANG MỞ!
                        │ (Chỉ chuyển tiếp khi TẤT CẢ tab v1 đóng lại, HOẶC gọi `self.skipWaiting()`)
                        ▼
                 (4) ACTIVATING (Sự kiện `activate`: Dọn dẹp Cache cũ)
                        │   ⚠️ BẪY CHẾT NGƯỜI:
                        │   - Unsafe: `caches.keys()` xóa sạch mọi cache KHÔNG thuộc allowlist!
                        │     -> Vô tình xóa luôn cache của sub-app khác cùng Origin hoặc tab v1!
                        │   - Safe Prefix: Chỉ xóa cache khớp tiền tố `CACHE_PREFIX` nhưng != `CURRENT_CACHE`!
                        ▼
                 (5) ACTIVATED (Kiểm soát điều hướng mới; thêm `clients.claim()` để kiểm soát tab hiện tại)
                        │
                        ▼
                 (6) REDUNDANT (Khi v3 thay thế xong hoặc install thất bại)
```

Hãy đối chiếu hai kịch bản trong sự kiện `install` và `activate` mà bạn sẽ gặp thường xuyên trong thực tế:

1. **Nguy cơ Split-Brain của `skipWaiting()` mù quáng:**
   Nếu `v1` đang chạy `index-v1.html` với các file tách mảnh (*code-splitting*) như `settings-v1.js`, và bạn đặt `self.skipWaiting()` ngay trong `install` + xóa sạch cache `v1` trong `activate`, thì ngay khoảnh khắc người dùng nhấp sang mục Cài đặt trên tab cũ, `settings-v1.js` đã bị xóa khỏi cache lẫn trên CDN (sau khi deploy `v2`) — gây lỗi `ChunkLoadError` treo trắng ứng dụng!
   - *Giải pháp chuẩn:* Hoặc để `v2` nằm yên ở trạng thái **`waiting`** rồi hiển thị banner *"Đã có bản cập nhật mới — Nhấn để tải lại"* (khi người dùng bấm, trang web gửi `postMessage({ type: "SKIP_WAITING" })` tới SW đang chờ, rồi lắng nghe `controllerchange` để gọi `window.location.reload()`), **HOẶC** giữ lại các asset mang hash nội dung cũ trong một cache riêng tối thiểu một chu kỳ phiên bản.
2. **Bẫy Xóa Cache Toàn bộ (*Unsafe Delete-All*) vs Xóa Theo Tiền tố (*Prefix-Scoped Cleanup*):**
   Trên cùng một Origin (ví dụ `https://username.github.io` lưu trữ nhiều dự án con tại `/app-a/` và `/app-b/`, hoặc một ứng dụng có các cache phụ do người dùng lưu offline như `user-saved-articles`), **tất cả các ứng dụng dùng chung một kho `Cache Storage` phẳng theo Origin**! Nếu `sw.js` của `/app-a/` viết đoạn code kinh điển:
   `caches.keys().then(keys => Promise.all(keys.filter(k => k !== "app-a-v2").map(k => caches.delete(k))))`,
   nó sẽ **xóa sạch toàn bộ cache của `/app-b/` và dữ liệu người dùng lưu ngoài danh sách**! Quy tắc vàng là luôn đặt **tiền tố định danh rõ ràng** (`const CACHE_PREFIX = "app-a-";`) và chỉ xóa các khóa bắt đầu bằng `CACHE_PREFIX` mà khác phiên bản hiện hành.

Đoạn mã Service Worker chuẩn sản xuất dưới đây tích hợp đủ **Prefix-Scoped Cache Cleanup**, **Navigation Preload**, và **4 Chiến lược Offline-First** (`Cache-First`, `Network-First`, `Stale-While-Revalidate`, `Network-Only`):

```javascript
const CACHE_PREFIX = "techdocs-app-";
const CACHE_VERSION = "v2";
const STATIC_CACHE = `${CACHE_PREFIX}static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `${CACHE_PREFIX}api-${CACHE_VERSION}`;
const ACTIVE_CACHES = new Set([STATIC_CACHE, RUNTIME_CACHE]);

const PRECACHE_URLS = ["/", "/index.html", "/app.css", "/app.js", "/offline.html"];

self.addEventListener("install", (event) => {
  // Chỉ mở và lưu vào STATIC_CACHE mới (v2), KHÔNG đụng vào cache v1 đang phục vụ tab cũ!
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE_URLS))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    // 1. Bật Navigation Preload để tải HTML song song ngay lúc Worker đang khởi động (tiết kiệm 50-150 ms!)
    if (self.registration.navigationPreload) {
      await self.registration.navigationPreload.enable();
    }
    // 2. Prefix-Scoped Cache Eviction: CHỈ xóa cache mang tiền tố CACHE_PREFIX không còn dùng
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith(CACHE_PREFIX) && !ACTIVE_CACHES.has(k))
        .map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return; // Chỉ cache GET; POST/PUT đi thẳng mạng hoặc Background Sync
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Chiến lược 1: Navigation HTML -> Network-First (kèm Navigation Preload) + Fallback Offline
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const preloadResp = await event.preloadResponse;
        if (preloadResp) return preloadResp;
        return await fetch(request);
      } catch {
        return caches.match("/offline.html");
      }
    })());
    return;
  }

  // Chiến lược 2: Tài nguyên tĩnh có hash bất biến -> Cache-First (độ trễ ~1 ms)
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request).then((netResp) => {
        if (netResp.ok) {
          caches.open(STATIC_CACHE).then((c) => c.put(request, netResp.clone()));
        }
        return netResp;
      }))
    );
    return;
  }

  // Chiến lược 3: Dữ liệu API đọc thường xuyên -> Stale-While-Revalidate (trả ngay cache + cập nhật ngầm)
  if (url.pathname.startsWith("/api/feed")) {
    event.respondWith((async () => {
      const cache = await caches.open(RUNTIME_CACHE);
      const cached = await cache.match(request);
      const networkPromise = fetch(request).then((netResp) => {
        if (netResp.ok) cache.put(request, netResp.clone());
        return netResp;
      }).catch(() => null);

      // Giữ Worker sống cho tới khi cập nhật ngầm xong bằng event.waitUntil()
      event.waitUntil(networkPromise);
      return cached || (await networkPromise) || new Response("{}", { status: 503 });
    })());
  }
});
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

:::modern2026 Service Worker Cold Boot, Navigation Preload & Service Worker Static Routing API 2026 | status=evolved
Trải qua hơn một thập kỷ triển khai ngoài thực tế, cộng đồng kỹ sư hiệu năng phát hiện một nghịch lý từng gây đau đầu: trên một số trang tin tức hoặc thương mại điện tử chỉ muốn dùng Service Worker để cache offline dự phòng, **chính Service Worker lại làm chậm chỉ số TTFB và LCP**! Lý do là khi người dùng nhấp vào link lúc Service Worker đang ngủ, trình duyệt phải đánh thức tiến trình/luồng V8 mới của Worker mất **$50\text{–}150\text{ ms}$** trước khi kịp gửi yêu cầu HTML ra mạng!

Đến năm **2026**, có **hai giải pháp chuẩn** triệt tiêu hoàn toàn độ trễ này:
1. **Navigation Preload:** Bắt trình duyệt gửi ngay yêu cầu mạng tải HTML song song với lúc đánh thức Service Worker, rồi chuyển kết quả tải sẵn đó vào `event.preloadResponse`.
2. **Service Worker Static Routing API (`event.addRoutes(...)`):** Cho phép khai báo các quy tắc định tuyến tĩnh ngay trong pha `install` (ví dụ: mọi `/images/*` hoặc `request.destination === "document"` đi thẳng ra mạng hoặc thẳng vào Cache Storage mà **không cần đánh thức luồng JS của Service Worker**!), đạt tốc độ tiệm cận mạng gốc mà vẫn giữ toàn quyền kiểm soát offline cho các đường dẫn còn lại.
:::

---

## Tóm tắt Chương 5

1. **`localStorage`** chặn đồng bộ trên Main Thread, ép UTF-16 và bị kẹt ở $5\text{–}10\text{ MB}$; ứng dụng thực tế dùng **IndexedDB** cho dữ liệu có cấu trúc ACID (tránh mở transaction qua `await` mạng) và **OPFS (`SyncAccessHandle`)** trong Worker cho tốc độ I/O tệp nhị phân gần bản địa.
2. **Cache Storage** chia sẻ Origin Quota chung; tuyệt đối tránh lưu **Opaque Response (`status === 0`)** vì trình duyệt cộng độn tới **$\sim 7\text{ MB}$** mỗi phản hồi chống XS-Leak.
3. **Vòng đời Service Worker** chạy qua `install -> waiting -> activate`; gọi `skipWaiting()` mù quáng dễ gây gãy tab `v1` (*split-brain*), còn xóa cache thiếu tiền tố sẽ xóa nhầm dữ liệu của ứng dụng anh em cùng Origin.
4. Kết hợp chiến lược **Cache-First**, **Network-First**, **Stale-While-Revalidate** cùng **Navigation Preload** và **Static Routing API** mang lại trải nghiệm ngoại tuyến tức thì mà không đánh đổi độ trễ khởi động Worker.

Ở **Chương 6** — chương cuối cùng của cuốn sách — chúng ta sẽ hợp nhất toàn bộ kiến thức từ mạng, đa tiến trình, dựng hình, Event Loop, bảo mật đến lưu trữ ngoại tuyến để giải phẫu **Core Web Vitals (`LCP`, `INP`, `CLS`)** và các công nghệ **Nền tảng Web 2026** (`Speculation Rules`, `View Transitions`, `WebGPU`, `WasmGC`, `Passkeys` và `CHIPS`).
