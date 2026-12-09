# Chương 3: Event Loop, Hàng đợi Tác vụ, Nhịp VSync & Web Workers

Ở Chương 2, chúng ta đã thấy toàn bộ công đoạn parsing, style, layout, paint và chạy mã JavaScript chia sẻ chung một **Main Thread** duy nhất bên trong Renderer Process. Điều gì bảo đảm trang web không chỉ chạy một đoạn script rồi chết đứng, mà có thể vừa phản hồi sự kiện chuột, vừa xử lý kết quả `fetch()`, vừa giữ nhịp vẽ mượt mà ở $60\text{–}120\text{ FPS}$? Câu trả lời là **Event Loop** được quy chuẩn hóa chặt chẽ trong đặc tả **WHATWG HTML**.

Tuy nhiên, phần lớn các sơ đồ phổ thông về Event Loop trên mạng thường chỉ vẽ sơ sài một vòng tròn với hai hộp "Call Stack" và "Callback Queue" — bỏ qua hai cơ chế quan trọng nhất gây ra lỗi treo giao diện ngoài thực tế: quy tắc **xả cạn tuyệt đối Microtask Queue** sau mỗi tác vụ, và cách **nhịp dựng hình VSync (`requestAnimationFrame` + Update the Rendering)** xen kẽ vào giữa các vòng lặp. Chương này giải phẫu từng bước của cỗ máy Event Loop trình duyệt, cách phá vỡ tác vụ dài bằng **`scheduler.yield()`**, và kiến trúc truyền dữ liệu đa luồng qua **Web Workers**, **Transferable** và **`SharedArrayBuffer`**.

---

## 3.1. Giải phẫu Event Loop: Macrotasks, Microtask Drain & Bẫy Starvation

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy tưởng tượng một quầy giao dịch chỉ có **một nhân viên duy nhất** (**Call Stack** trên Main Thread):
- Hàng khách hàng xếp hàng từ sáng gồm người gửi thư (`setTimeout`), người nộp hồ sơ chuột phím (`click`, `keydown`), và người nhận bưu kiện từ mạng (`fetch` response). Mỗi lượt khách là một **Macrotask (Task)**.
- Tuy nhiên, có một quy tắc nội bộ đặc biệt: ngay khi nhân viên vừa giải quyết xong một người khách, nếu có **người nhà đi kèm ghi chú nhắc việc gấp** (**Microtask** — như `Promise.then` hay `queueMicrotask`), nhân viên bắt buộc phải làm sạch hết toàn bộ danh sách việc gấp đó — kể cả các việc gấp mới phát sinh thêm ngay lúc đang làm — rồi mới được phép ngẩng mặt lên nhìn đồng hồ xem đã đến giờ sơn lại màn hình hay gọi người khách kế tiếp chưa!

Chính quy tắc "làm sạch toàn bộ hàng đợi Microtask trước khi nhường quyền" là lý do Promise chạy nhanh nhạy đến bất ngờ, nhưng cũng là nguồn cơn của căn bệnh **Microtask Starvation** làm đóng băng cả trình duyệt.

### Lớp 2 — Giải phẫu Chu trình Chính xác của WHATWG HTML Event Loop

Đặc tả WHATWG HTML mô tả một vòng lặp chuẩn xác hơn nhiều so với mô hình Node.js *libuv* thuần túy, vì trình duyệt còn gánh thêm pha đồng bộ màn hình (**Update the Rendering**):

```text
  ┌────────────────────────── VÒNG LẶP SỰ KIỆN TRÌNH DUYỆT ─────────────────────────┐
  │                                                                                 │
  │  [Bước 1] Chọn 1 Task Queue (Timer / UI Input / Network / DOM...) có Task sẵn   │
  │           rồi lấy ĐÚNG 1 Macrotask lâu nhất ra đẩy lên CALL STACK để thực thi.  │
  │                                  │                                              │
  │                                  ▼                                              │
  │  [Bước 2] Call Stack cạn -> Chạy "Perform a Microtask Checkpoint":              │
  │           ┌──▶ Lấy 1 Microtask đầu hàng đợi (Promise.then / queueMicrotask /    │
  │           │    MutationObserver) đưa lên Call Stack thực thi.                   │
  │           └─── Lặp lại CHO TỚI KHI Microtask Queue RỖNG HOÀN TOÀN!              │
  │                (Cảnh báo: Microtask mới sinh ra ở đây chạy NGAY trong lượt này!)│
  │                                  │                                              │
  │                                  ▼                                              │
  │  [Bước 3] Kiểm tra "Has a Rendering Opportunity arrived?" (Nhịp VSync ~16.67ms) │
  │           ├─ Chưa tới VSync (hoặc tab đang ẩn) -> Quay lại [Bước 1] lấy Task!   │
  │           └─ Đã tới VSync -> Chạy pha UPDATE THE RENDERING:                     │
  │                1) Bắn Resize / Scroll / MediaQuery events                       │
  │                2) Chạy tất cả requestAnimationFrame (rAF) callbacks              │
  │                   (Lưu ý: mỗi rAF callback xong cũng xả Microtask ngay!)        │
  │                3) Chạy IntersectionObserver callbacks                           │
  │                4) Style Recalc -> Layout -> Paint -> Commit cho Compositor      │
  │                                  │                                              │
  │                                  ▼                                              │
  │  [Bước 4] Nếu vẫn còn thời gian rỗi trước VSync kế -> Chạy requestIdleCallback  │
  └─────────────────────────────────────────────────────────────────────────────────┘
```

:::concept Bốn Quy tắc Vàng Chi phối Thứ tự Thực thi Trên Main Thread
1. **Nhiều Task Queues, ưu tiên linh hoạt:** Trình duyệt không chỉ có 1 hàng đợi Macrotask mà có nhiều nguồn (*Task Sources*): hàng đợi tương tác người dùng (*User Interaction*), hàng đợi bộ đếm (`setTimeout`), hàng đợi mạng (`fetch`). Trình duyệt được phép **ưu tiên lấy sự kiện click/phím trước** một bộ đếm `setTimeout` đang chờ để giữ phản hồi mượt mà!
2. **Giới hạn kẹp 4 ms của Nested `setTimeout`:** Theo chuẩn HTML, nếu một `setTimeout` tự gọi lồng nhau từ độ sâu thứ **5 trở lên**, trình duyệt bắt buộc kẹp độ trễ tối thiểu lên **`4 ms`** (ngay cả khi bạn truyền `0`) để ngăn việc đốt 100% CPU. (Trên tab nền không hoạt động, mức kẹp tăng lên tới **`1.000 ms`**!).
3. **Microtask Drain chạy sau MỌI Task (và sau MỌI callback nếu Call Stack chạm đáy 0):** Chừng nào Microtask Queue còn phần tử, trình duyệt **không bao giờ** bước sang pha Render hay nhận cú click chuột tiếp theo.
4. **Cẩn thận khi `button.click()` bằng JS vs Click thật của người dùng:** Khi người dùng thật nhấp chuột, trình duyệt kích hoạt sự kiện trong một Macrotask mới → xả sạch Microtask giữa các listener nếu có. Ngược lại, gọi `btn.click()` đồng bộ từ JS sẽ chạy các listener trên cùng một Call Stack lồng nhau → Microtask chỉ xả sau khi toàn bộ hàm gọi gốc thoát khỏi Call Stack!
:::

Hãy quan sát bẫy **Microtask Loop Starvation** so sánh với lập lịch theo nhịp **Chunked `rAF` / `scheduler.yield()`**:

```javascript
// NGUY HIỂM: Microtask Loop Starvation — Đóng băng 100% giao diện & rAF!
function runStarvationTrap(count = 0) {
  if (count >= 100000) return;
  // Tính toán nặng nhẹ rồi tự đẩy tiếp chính mình vào Microtask Queue
  heavyWorkChunk(count);
  queueMicrotask(() => runStarvationTrap(count + 1));
  // Vì Microtask Queue KHÔNG BAO GIỜ cạn trong 100.000 lần lặp,
  // trình duyệt KHÔNG BAO GIỜ chạm tới Bước 3 (Render/rAF) hay Bước 1 (Click/Timeout)!
}

// AN TOÀN: Chia nhỏ từng khối <= 8 ms và nhường quyền qua scheduler.yield() (hoặc fallback rAF/MessageChannel)
async function yieldToMain() {
  if ("scheduler" in globalThis && "yield" in scheduler) {
    return scheduler.yield();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function runChunkedSafe(totalItems) {
  let deadline = performance.now() + 8; // Giữ mỗi lát cắt dưới 8 ms
  for (let i = 0; i < totalItems; i++) {
    processItem(i);
    if (performance.now() >= deadline) {
      await yieldToMain(); // Trả Main Thread để trình duyệt xử lý click & Paint VSync!
      deadline = performance.now() + 8;
    }
  }
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Đến năm **2026**, chuẩn **Prioritized Task Scheduling API** (`scheduler.postTask()` và `scheduler.yield()`) đã thay thế dần mẹo `setTimeout(fn, 0)` kinh điển. Tại sao `scheduler.yield()` vượt trội hơn `setTimeout(fn, 0)`?
- Khi bạn dùng `await new Promise(r => setTimeout(r, 0))` để nhường luồng sau $15\text{ ms}$ làm việc, phần việc còn lại của bạn bị ném xuống **tận cuối hàng đợi Macrotask**. Nếu trang web nhúng $5$ thư viện phân tích hoặc quảng cáo bên thứ ba đang có hàng đợi sẵn, hàm của bạn có thể bị kẹt chờ $60\text{ ms}$ nữa mới được chạy tiếp!
- Ngược lại, **`await scheduler.yield()`** vừa nhường ngay cho các tác vụ cấp bách (*input người dùng*, *Render VSync*), vừa giữ phần tiếp theo của bạn ở **đầu hàng đợi ưu tiên (*continuation queue*)** để chạy lại ngay sau khi trình duyệt xử lý xong nhập liệu và khung hình.

---

## 3.2. Đồng bộ Nhịp Dựng hình: `requestAnimationFrame` vs `requestIdleCallback`

### Lớp 1 — Bài toán & Trực giác Thực tế

Trước khi có `requestAnimationFrame` (`rAF`), lập trình viên thường viết hoạt ảnh bằng `setInterval(draw, 16)`. Hệ quả là thỉnh thoảng khung hình bị giật đôi hoặc rớt nhịp: vì `setInterval` bắn theo đồng hồ phần mềm lệch pha với nhịp quét phần cứng màn hình (**VSync**), có lúc trong cùng một khoảng $16{,}67\text{ ms}$ hàm `draw` bị gọi $2$ lần (lần đầu bị ghi đè lãng phí không kịp vẽ!), rồi khoảng sau lại trắng $0$ lần!

### Lớp 2 — Giải phẫu Timing của `rAF`, `rIC` & Đường dẫn VSync

Hãy quan sát chính xác vị trí của các hàm hẹn giờ trong một chu kỳ VSync $16{,}67\text{ ms}$ ($60\text{ Hz}$):

```text
  VSync #0 (t = 0.00 ms)                                              VSync #1 (t = 16.67 ms)
  │                                                                   │
  ▼                                                                   ▼
  ├──[Task: Input]──[µTasks]──[Task: Timer]──[µTasks]──┬──[rAF]──[Style]──[Layout]──[Paint]──[rIC (idle)]──┤
                                                       ▲                                      ▲
                                            Render Opportunity                        Còn dư < ~5ms slack
                                         (Chạy NGAY TRƯỚC Style/Layout)              (Bị hoãn nếu frame bận)
```

Có **ba điểm tinh tế kỹ thuật** thường bị hiểu nhầm về `requestAnimationFrame` và `requestIdleCallback`:

1. **`requestAnimationFrame` chạy TRƯỚC Style và Layout của khung hình hiện tại:**
   Mọi thay đổi DOM/style thực hiện bên trong callback của `rAF` sẽ được gộp gọn vào đúng pha `Style -> Layout -> Paint` ngay sau đó trong cùng chu kỳ VSync. Tuy nhiên, nếu bạn cần **đọc** kích thước vừa render xong (`getBoundingClientRect`), đọc ở đầu `rAF` là đọc kết quả từ **khung hình trước** (`N-1`), còn ghi sau đó sẽ áp dụng cho **khung hình hiện tại** (`N`). Đây là mô hình chuẩn để loại bỏ Layout Thrashing.
2. **Nếu gọi `rAF` bên trong một `rAF` đang chạy:**
   Theo đặc tả, `rAF` hiện tại chỉ rút hết danh sách callback đã đăng ký **trước khi** pha Render bắt đầu. Việc gọi `requestAnimationFrame(nextTick)` bên trong `rAF` luôn xếp `nextTick` sang **khung hình kế tiếp (`VSync #1`)** chứ không bao giờ gây vòng lặp vô tận trong cùng một khung hình như `queueMicrotask`!
3. **`requestIdleCallback` (`rIC`) KHÔNG bảo đảm thời gian chạy:**
   `rIC` nhận đối số `deadline` (`deadline.timeRemaining()`) để chạy các việc không gấp (gửi log phân tích, tiền xử lý tìm kiếm cục bộ) trong phần thời gian thừa ít ỏi cuối khung hình (tối đa $50\text{ ms}$ nếu trình duyệt đang hoàn toàn rảnh không phải vẽ gì). Vì thế **tuyệt đối không** chỉnh sửa DOM gây Layout/Paint bên trong `rIC` (làm hỏng thời gian dư vừa tính!) — nếu buộc phải chỉnh sửa DOM từ dữ liệu đã tính trong `rIC`, hãy bọc bước ghi DOM vào một `requestAnimationFrame`!

```javascript
// Đo khoảng thời gian thực tế giữa các VSync & phát hiện rớt khung hình bằng rAF
let lastTs = performance.now();
function monitorVSync(ts) {
  const delta = ts - lastTs;
  lastTs = ts;
  if (delta > 20.0) { // Ngưỡng dấu hiệu rớt frame trên màn 60 Hz (> 16.67 ms + dung sai)
    console.warn(`[Jank Detected] Frame delta = ${delta.toFixed(2)} ms`);
  }
  requestAnimationFrame(monitorVSync);
}
requestAnimationFrame(monitorVSync);
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trên màn hình $120\text{ Hz}$ (như iPhone ProMotion hay màn hình gaming), `rAF` vẫn có thể tự động hạ xuống $60\text{ Hz}$ trên một số trình duyệt (Safari mặc định chạy `rAF` ở $60\text{ Hz}$ để tiết kiệm pin trừ khi người dùng tắt giới hạn, trong khi hiệu ứng CSS `transform`/`opacity` chạy ở $120\text{ Hz}$!). Hơn nữa, khi tab chạy ẩn dưới nền, trình duyệt **tạm dừng hoàn toàn `rAF`** để tiết kiệm CPU/pin, nên mọi bộ đếm logic thời gian game hay đồng bộ mạng **tuyệt đối không được đếm số lần `rAF` gọi mà phải tính theo hiệu `timestamp` (`delta = ts - lastTs`)**.

---

## 3.3. Web Workers, `Transferable` Zero-Copy & `SharedArrayBuffer` (`COOP` / `COEP`)

### Lớp 1 — Bài toán & Trực giác Thực tế

Khi ứng dụng web cần giải mã ảnh lớn, phân tích hàng chục nghìn dòng CSV, chạy tìm kiếm toàn văn, biên dịch WebAssembly nặng hoặc xử lý âm thanh thời gian thực, mọi kỹ thuật chia nhỏ tác vụ bằng `scheduler.yield()` trên Main Thread vẫn có giới hạn: bạn đang ăn bớt thời gian của chính luồng giao diện. Giải pháp triệt để là đẩy phép tính sang một **luồng hệ điều hành (OS Thread) thật sự riêng biệt** thông qua **Web Workers**.

Thế nhưng, nhiều lập trình viên dùng Web Worker lần đầu lại thấy tốc độ... **chậm hơn cả chạy trên Main Thread**! Thủ phạm thường nằm ở cách truyền dữ liệu giữa hai luồng: gửi một mảng ảnh hoặc buffer $50\text{ MB}$ bằng `worker.postMessage(bigBuffer)` mặc định kích hoạt thuật toán **Structured Clone**, buộc CPU sao chép tuần tự toàn bộ $50\text{ MB}$ trên bộ nhớ hai lần!

### Lớp 2 — Giải phẫu 3 Loại Worker & 3 Cơ chế Truyền Dữ liệu

Trình duyệt cung cấp bốn biến thể Worker chạy tách biệt khỏi Main Thread (không có biến toàn cục `window` hay quyền chạm vào DOM):

1. **Dedicated Worker (`new Worker(...)`):** Gắn 1-1 với một tab trang web. Chạy trong một luồng OS riêng bên trong cùng Renderer Process (cấp không gian V8 Isolate riêng biệt, bộ thu gom rác GC độc lập).
2. **Shared Worker (`new SharedWorker(...)`):** Chia sẻ giữa nhiều tab/iframe cùng **Origin** (ví dụ duy trì 1 kết nối WebSocket dùng chung cho 5 tab cùng mở). Lưu ý: trên Safari iOS từng có giai đoạn tạm bỏ rồi mới khôi phục hỗ trợ hạn chế, và trên Android một số trình duyệt phân mảnh quy trình làm SharedWorker ít phổ biến hơn BroadcastChannel + Web Locks API.
3. **Service Worker:** Sẽ mổ xẻ toàn bộ ở Chương 5 — đóng vai trò proxy mạng lập trình được sống độc lập ngay cả khi tab đã đóng.
4. **Worklet (`AudioWorklet`, `CSS PaintWorklet`):** Các luồng siêu nhẹ, độ trễ cực thấp chạy ngay trên luồng âm thanh thời gian thực (`128 samples` mỗi khối $\approx 2{,}9\text{ ms}$ tại $44{,}1\text{ kHz}$!) hoặc luồng kết xuất mà không bị dừng bởi GC nặng của Worker thông thường.

Hãy so sánh **ba mô hình trao đổi dữ liệu** giữa Main Thread và Worker Thread ở mức bộ nhớ:

| Cơ chế Giao tiếp | Cách Hoạt động Trong Bộ nhớ | Độ phức tạp Thời gian | Trạng thái Bên Gửi Sau Khi Gửi | Yêu cầu Bảo mật Bổ sung |
| :--- | :--- | :--- | :--- | :--- |
| **1. `Structured Clone` (Mặc định)** `worker.postMessage(obj)` | Tuần tự hóa sâu (*deep copy*) cây object/mảng sang V8 Isolate bên nhận. | **$O(N)$ theo số byte & số khóa** (rất chậm nếu object lồng sâu nhiều khóa!) | Giữ nguyên bản gốc, hai bên sửa độc lập. | Không (Hoạt động mọi nơi). |
| **2. `Transferable Objects` (Zero-Copy Move)** `worker.postMessage(buf, [buf])` | Chuyển quyền sở hữu con trỏ vùng nhớ `ArrayBuffer` (hoặc `MessagePort`, `OffscreenCanvas`, `ImageBitmap`) sang V8 Isolate đích. | **$O(1)$ (~micro-giây)** bất kể kích thước $1\text{ KB}$ hay $500\text{ MB}$! | **Neutered / Detached (`byteLength === 0`)**: bên gửi bị tước quyền truy cập ngay để bảo đảm an toàn không race condition! | Không (Hoạt động mọi nơi). |
| **3. `SharedArrayBuffer` + `Atomics`** | Ánh xạ **cùng một vùng RAM vật lý** vào cả hai V8 Isolate. Thao tác đọc/ghi đồng thời qua `Atomics.load/store/wait/notify`. | **$O(1)$ truy cập trực tiếp**, không tốn chi phí gửi tin nhắn! | Cả hai luồng cùng đọc/ghi đồng thời (bắt buộc tự đồng bộ để tránh Data Race). | **BẮT BUỘC `crossOriginIsolated === true`** (`COOP: same-origin` + `COEP: require-corp`). |

Đoạn mã dưới đây minh họa sự khác biệt giữa `Structured Clone`, `Transferable` và `SharedArrayBuffer` kèm đồng bộ `Atomics`:

```javascript
// === 1. Transferable Zero-Copy (Chuyển giao quyền sở hữu O(1)) ===
const rawPixels = new Uint8Array(16 * 1024 * 1024); // 16 MiB
console.log("Trước transfer, byteLength =", rawPixels.byteLength); // 16777216
// Truyền rawPixels.buffer vào danh sách transferList ở tham số thứ 2:
worker.postMessage({ buffer: rawPixels.buffer }, [rawPixels.buffer]);
console.log("Sau transfer, byteLength =", rawPixels.byteLength); // 0 (Đã bị detach!)

// === 2. SharedArrayBuffer + Atomics (Chỉ chạy khi window.crossOriginIsolated === true) ===
if (window.crossOriginIsolated) {
  const sab = new SharedArrayBuffer(4 * 1024); // 4 KiB chia sẻ trực tiếp giữa 2 luồng
  const int32 = new Int32Array(sab);
  worker.postMessage({ sab });

  // Trên Worker Thread (KHÔNG được gọi Atomics.wait trên Main Thread vì sẽ ném TypeError!):
  // Atomics.wait(int32, 0, 0); // Ngủ cấp OS (futex) không đốt CPU cho tới khi Main Thread gọi notify!
  // Trên Main Thread:
  Atomics.store(int32, 0, 42);
  Atomics.notify(int32, 0, 1); // Đánh thức 1 Worker đang đợi tại chỉ số 0
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

:::modern2026 OffscreenCanvas, Atomics.waitAsync & Nút thắt COOP/COEP Năm 2026 | status=evolved
Việc yêu cầu bật **`Cross-Origin-Opener-Policy: same-origin`** và **`Cross-Origin-Embedder-Policy: require-corp`** để mở khóa `SharedArrayBuffer` từng là cơn ác mộng với các trang web có nhúng quảng cáo hay nút thanh toán bên thứ ba (vì mọi tài nguyên nhúng thiếu header `CORP` sẽ bị chặn!). Đến năm **2026**, bức tranh đã thực dụng hơn nhiều:
1. **`COEP: credentialless`:** Cho phép nhúng ảnh/script từ CDN bên thứ ba không cần header `CORP`, đổi lại trình duyệt tự động **tước bỏ Cookie/Credentials** khi tải các tài nguyên đó để bảo đảm không lộ dữ liệu nhạy cảm vào chung vùng nhớ Spectre-unsafe.
2. **`OffscreenCanvas` phổ cập trên toàn bộ Chrome/Firefox/Safari:** Cho phép chuyển hẳn quyền vẽ đồ họa WebGL/WebGPU/2D Canvas sang Web Worker chạy ở tốc độ cao ngay cả khi Main Thread bận dựng React/DOM.
3. **`Atomics.waitAsync()`:** Vì Main Thread bị cấm gọi `Atomics.wait()` (nếu không sẽ khóa cứng UI), `Atomics.waitAsync()` trả về một `Promise` giải quyết ngay khi Worker gọi `Atomics.notify()`, giúp kết hợp mượt mà bộ nhớ chia sẻ Wasm/Worker với Event Loop bất đồng bộ của giao diện!
:::

---

## Tóm tắt Chương 3

1. Một chu kỳ **Event Loop** trình duyệt lấy **đúng 1 Macrotask**, **xả cạn toàn bộ Microtask Queue** (`Promise.then`, `queueMicrotask`), rồi mới kiểm tra xem nhịp **VSync (`16,67 ms` / `8,33 ms`)** đã đến để chạy `requestAnimationFrame` → `Style` → `Layout` → `Paint` hay chưa.
2. Sinh thêm microtask vô tận trong lúc xả hàng đợi dẫn đến **Microtask Starvation**, khóa chết hoàn toàn mọi tương tác chuột và kết xuất màn hình.
3. Sử dụng **`scheduler.yield()`** để cắt nhỏ tác vụ $> 50\text{ ms}$ giúp giữ vị trí ưu tiên trong hàng đợi nhưng vẫn nhường đường cho thao tác người dùng và nhịp VSync.
4. Đẩy tính toán nặng ra **Web Workers** cần tránh cái bẫy sao chép $O(N)$ của `Structured Clone` bằng cách chuyển quyền sở hữu **$O(1)$ qua `Transferable`** (`ArrayBuffer`, `OffscreenCanvas`) hoặc dùng **`SharedArrayBuffer` + `Atomics`** khi trang web đã bật Cross-Origin Isolation (`COOP` + `COEP`).

Ở **Chương 4**, chúng ta sẽ bước sang trục kiến trúc bảo mật cốt lõi của trình duyệt: **Same-Origin Policy, CORS, Content Security Policy, Trusted Types, Cookie Security Flags và Cross-Origin Isolation**.
