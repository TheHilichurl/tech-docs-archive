# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Khác với Go (goroutines đa luồng M:N), Java (virtual threads & OS threads dùng chung bộ nhớ), hay Rust (an toàn bộ nhớ đa luồng nhờ `Send`/`Sync`), JavaScript được thiết kế ngay từ gốc với **mô hình thực thi đơn luồng hướng sự kiện (Single-Threaded Event Loop)** có ngữ nghĩa **Run-to-Completion**: một hàm JavaScript một khi đã bắt đầu chạy trên call stack sẽ không bao giờ bị ngắt nửa chừng bởi luồng JS khác can thiệp vào cùng vùng nhớ đối tượng. Tuy nhiên, hệ sinh thái JS hiện đại năm 2026 không hề bị trói chặt vào một nhân CPU — nó mở rộng sang đa nhân qua **Worker Threads + SharedArrayBuffer + Atomics** và vươn ra ngoài sandbox qua **Node-API (N-API)**, **Dynamic FFI** và **WebAssembly**.

## 1. Kiến trúc Event Loop: Macrotasks, Microtasks & Starvation

Trên trình duyệt (chuẩn HTML Event Loop) lẫn máy chủ (Node.js chạy trên **libuv**, Deno trên **Tokio**, Bun trên vòng lặp sự kiện viết bằng Zig), mọi tác vụ I/O (socket, đọc tệp, DNS, timer) được đẩy xuống nhân hệ điều hành (`epoll` trên Linux, `kqueue` trên macOS, `IOCP` trên Windows) hoặc thread pool của nền tảng. Khi I/O hoàn tất, callback được đưa vào hàng đợi chờ call stack trống.

Thứ tự ưu tiên giữa các hàng đợi là nguồn gốc của hàng loạt lỗi tinh vi về độ trễ và thứ tự thực thi:

1. **Macrotask Queues (Task Queues)**: Trong libuv (Node.js), mỗi vòng lặp (tick) đi tuần tự qua các pha cố định: `timers` (`setTimeout`/`setInterval`) → `pending callbacks` (lỗi hệ thống) → `idle/prepare` → `poll` (chờ và thực thi I/O callbacks) → `check` (`setImmediate`) → `close callbacks`.
2. **Microtask Queue**: Chứa các callback của `Promise.then/catch/finally`, phần tiếp nối sau `await`, và `queueMicrotask()`. Quy tắc sắt của đặc tả ECMAScript/HTML là **hàng đợi Microtask phải được rút cạn hoàn toàn (drain to empty)** ngay sau mỗi lượt thực thi JavaScript hoặc giữa các pha, *trước khi* Event Loop được phép chuyển sang Macrotask kế tiếp hay vẽ lại khung hình (render frame).
3. **`process.nextTick` (đặc thù Node.js)**: Còn có độ ưu tiên **cao hơn cả Promise Microtask Queue**!

:::concept Bẫy Microtask Starvation (Đói I/O)
Vì hàng đợi Microtask (và đặc biệt `process.nextTick`) phải cạn sạch trước khi Event Loop quay về pha `poll`, một hàm đệ quy tự đẩy thêm microtask vô hạn (`function loop() { queueMicrotask(loop); }`) sẽ **đóng băng hoàn toàn** tiến trình: không một kết nối HTTP nào được phục vụ, không một timer nào chạy, và trên trình duyệt giao diện người dùng treo cứng hoàn toàn dù không có vòng lặp `while (true)` truyền thống. Để nhường quyền cho I/O trong các tác vụ tính toán dài, luôn phải cắt nhỏ công việc qua `setImmediate()` (Node) hoặc `scheduler.yield()` (trình duyệt hiện đại).
:::

```ts
// Chứng minh thứ tự pha thực thi & cơ chế hủy tác vụ có cấu trúc bằng AbortSignal
async function fetchWithTimeout(url: string, timeoutMs: number, parentSignal?: AbortSignal): Promise<string> {
  // AbortSignal.any (ES/Web 2024+) kết hợp tín hiệu hủy từ caller và bộ đếm thời gian cục bộ
  const signal = parentSignal
    ? AbortSignal.any([parentSignal, AbortSignal.timeout(timeoutMs)])
    : AbortSignal.timeout(timeoutMs);

  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// Thứ tự xuất ra chuẩn trong Node.js:
// 1. sync -> 2. nextTick -> 3. promise microtask -> 4. setTimeout/setImmediate (macrotask)
queueMicrotask(() => console.log("3. microtask"));
process.nextTick(() => console.log("2. nextTick"));
setImmediate(() => console.log("4. macrotask (check phase)"));
console.log("1. sync");
```

Lưu ý quan trọng về **`async`/`await`**: mỗi từ khóa `await` thực chất là điểm tạm dừng (suspension point) cắt phần còn lại của hàm thành một Microtask đăng ký trên Promise. Việc `await` một giá trị không phải Promise (`await 42`) vẫn tiêu tốn 1 lượt đẩy vào Microtask Queue. Để tránh gọi tuần tự vô ích, các yêu cầu độc lập phải chạy đồng thời bằng `Promise.all()` hoặc `Promise.allSettled()`, và khi truyền ngữ cảnh xuyên suốt các chuỗi `await` (như `requestId` hoặc OpenTelemetry trace span), Node.js/Deno/Bun cung cấp **`AsyncLocalStorage`** (gắn context vào async resource mà không cần truyền tham số qua mọi hàm).

## 2. Song song Đa nhân: `worker_threads`, Transferable & `SharedArrayBuffer` + `Atomics`

Do mỗi Worker (`Web Worker` trên trình duyệt hoặc `node:worker_threads` trên máy chủ) chạy một **V8 Isolate hoàn toàn tách biệt** với Heap riêng và Event Loop riêng, JavaScript đạt được **Shared-Nothing Parallelism** theo mặc định: không bao giờ có data race trên đối tượng JS thông thường.

Đánh đổi là chi phí truyền dữ liệu qua `postMessage()`:
- Mặc định, dữ liệu đi qua **Structured Clone Algorithm** — tuần tự hóa và sao chép toàn bộ đồ thị đối tượng từ Heap của Isolate A sang Heap của Isolate B, tốn CPU và gấp đôi RAM cho mảng lớn.
- Để đạt **Zero-Copy (chuyển quyền sở hữu)**, ta truyền các đối tượng `Transferable` (`ArrayBuffer`, `MessagePort`) trong danh sách tham số thứ hai `postMessage(buf, [buf])`: con trỏ vùng nhớ native được chuyển giao tức thì với chi phí $O(1)$, và `ArrayBuffer` bên phía người gửi bị tách rời (*detached*, `byteLength === 0`).
- Khi cần **bộ nhớ dùng chung thực sự** giữa nhiều luồng (ví dụ hàng đợi vòng lock-free, xử lý ảnh/âm thanh, hoặc tích hợp Wasm đa luồng), ta cấp phát **`SharedArrayBuffer`** kết hợp lớp **`Atomics`** (`load`, `store`, `add`, `compareExchange`, `wait`, `notify`, và `waitAsync` không chặn Main Thread). `Atomics` phát sinh các chỉ thị phần cứng nguyên tử (như `lock cmpxchg` trên x86-64 hoặc `ldaxr`/`stlxr` trên ARM64) đảm bảo thứ tự bộ nhớ **Sequential Consistency**.

```ts
// Hàng đợi tín hiệu đồng bộ giữa Main Thread và Worker bằng SharedArrayBuffer + Atomics
// (Chạy được trực tiếp trên Node.js / Deno / Bun với node:worker_threads)
import { Worker, isMainThread, workerData } from "node:worker_threads";

if (isMainThread) {
  // Cấp phát 16 byte bộ nhớ chia sẻ cho 4 số nguyên 32-bit
  const sab = new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT * 4);
  const ctrl = new Int32Array(sab);
  // ctrl[0]: trạng thái (0 = chờ, 1 = có việc, 2 = xong), ctrl[1]: input, ctrl[2]: output

  const worker = new Worker(new URL(import.meta.url), { workerData: sab });

  Atomics.store(ctrl, 1, 21);
  Atomics.store(ctrl, 0, 1);
  Atomics.notify(ctrl, 0, 1); // Đánh thức đúng 1 worker đang ngủ trên ctrl[0]

  // Trên Main Thread KHÔNG dùng Atomics.wait (sẽ chặn Event Loop), dùng Atomics.waitAsync!
  const waitResult = Atomics.waitAsync(ctrl, 0, 1);
  const status = waitResult.async ? await waitResult.value : waitResult.value;
  if (status === "ok" || status === "not-equal") {
    console.log("Kết quả từ Worker:", Atomics.load(ctrl, 2)); // 42
  }
  await worker.terminate();
} else {
  const ctrl = new Int32Array(workerData as SharedArrayBuffer);
  // Trong Worker thread được phép ngủ chặn OS futex với Atomics.wait
  Atomics.wait(ctrl, 0, 0);
  const input = Atomics.load(ctrl, 1);
  Atomics.store(ctrl, 2, input * 2);
  Atomics.store(ctrl, 0, 2);
  Atomics.notify(ctrl, 0, 1);
}
```

## 3. Giao tiếp Native (FFI): Node-API (N-API), Dynamic C ABI & WebAssembly

Khi ứng dụng chạm trần hiệu năng tính toán CPU (mã hóa, nén dữ liệu, xử lý ảnh, suy luận AI, driver phần cứng) hoặc cần gọi trực tiếp thư viện C/C++/Rust sẵn có (`.so` / `.dll` / `.dylib`), JavaScript cung cấp 3 biên giới giao tiếp với đặc trưng đánh đổi hoàn toàn khác nhau:

### 3.1. Node-API (N-API) — Chuẩn Native Addon Ổn định ABI
Trước đây, C++ Addons viết trực tiếp trên API nội bộ của V8 bị vỡ ở mọi phiên bản Node.js mới mỗi khi V8 đổi cấu trúc nội tại. **Node-API (N-API)** giải quyết triệt để vấn đề này bằng một lớp **C ABI ổn định xuyên phiên bản** (`node_api.h`), được hỗ trợ đồng thời bởi Node.js, Deno và Bun. Thực tế năm 2026, hệ sinh thái dịch chuyển mạnh từ viết tay C++ (`node-gyp`) sang viết Native Addon bằng **Rust qua `napi-rs`** (như SWC, Oxc, Rolldown, LightningCSS), sinh mã cầu nối tự động và phân phối tệp nhị phân biên dịch sẵn cho từng kiến trúc mà không bắt máy người dùng cài trình biên dịch C++.

```c
// Ví dụ lõi Node-API (C ABI): tính tổng mảng Float64Array với zero-copy buffer view
#include <node_api.h>

static napi_value SumFloat64(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value args[1];
  napi_get_cb_info(env, info, &argc, args, NULL, NULL);

  napi_typedarray_type type;
  size_t length = 0;
  void* data = NULL;
  napi_get_typedarray_info(env, args[0], &type, &length, &data, NULL, NULL);

  double acc = 0.0;
  if (type == napi_float64_array && data != NULL) {
    const double* buf = (const double*)data;
    for (size_t i = 0; i < length; i++) acc += buf[i];
  }

  napi_value out;
  napi_create_double(env, acc, &out);
  return out;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_value fn;
  napi_create_function(env, "sumFloat64", NAPI_AUTO_LENGTH, SumFloat64, NULL, &fn);
  napi_set_named_property(env, exports, "sumFloat64", fn);
  return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
```

### 3.2. Dynamic FFI Trực tiếp tới Thư viện `.so` / `.dll` / `.dylib`
Nếu không muốn biên dịch một addon trung gian mà muốn gọi thẳng hàm C từ thư viện hệ thống (`libc`, `libsqlite3`, `kernel32.dll`), các runtime hiện đại cung cấp cơ chế nạp động:
- **Deno**: `Deno.dlopen(libPath, symbols)` tích hợp sẵn (tối ưu V8 Fast API Calls cho tham số nguyên thủy).
- **Bun**: `bun:ffi` biên dịch cầu nối JIT ngay tại runtime (chi phí gọi mỗi lượt chỉ vài chục nano giây).
- **Node.js**: Chưa có FFI chuẩn trong core; thực tế dùng thư viện `koffi` (dựa trên libffi/trampoline nhẹ, hỗ trợ đầy đủ struct C và callback).

```ts
// Gọi trực tiếp thư viện C chia sẻ (.so/.dll/.dylib) với Deno.dlopen / tương đương bun:ffi
// Giả sử libfastcrc.so xuất hàm C: uint32_t crc32_ieee(const uint8_t* ptr, size_t len);
const libPath = process.platform === "win32" ? "./fastcrc.dll" : "./libfastcrc.so";

// Minh họa giao diện khai báo C ABI trên Bun (`bun:ffi` — cú pháp tương đồng Deno.dlopen)
import { dlopen, FFIType, ptr } from "bun:ffi";

const lib = dlopen(libPath, {
  crc32_ieee: {
    args: [FFIType.ptr, FFIType.u64],
    returns: FFIType.u32,
  },
});

const payload = new TextEncoder().encode("telemetry-frame-v2");
// Truyền con trỏ thẳng tới backing store của Uint8Array, không sao chép dữ liệu
const checksum: number = lib.symbols.crc32_ieee(ptr(payload), BigInt(payload.byteLength));
lib.close();
```

### 3.3. WebAssembly (Wasm) — Biên giới An toàn Đa nền tảng
Khi cần chạy mã Rust/C/C++ an toàn trong sandbox trên **cả trình duyệt lẫn server/edge** mà không phụ thuộc OS hay kiến trúc CPU, **WebAssembly** là lựa chọn ưu tiên. Bộ nhớ của module Wasm (`WebAssembly.Memory`) xuất lộ ra JavaScript như một `ArrayBuffer` (hoặc `SharedArrayBuffer`) liên tục, cho phép JS đọc/ghi trực tiếp qua `Uint8Array` / `Float32Array`. Tuy nhiên, cần lưu ý **chi phí vượt biên giới (Boundary Crossing Overhead)**: gọi một hàm Wasm hoặc FFI rất nhỏ hàng triệu lần trong vòng lặp chặt (chatty FFI) thường chậm hơn cả mã JS đã được TurboFan inline. Quy tắc vàng là **xử lý theo lô (batching)**: ghi cả khối dữ liệu vào `TypedArray` / Linear Memory rồi gọi qua biên giới native/Wasm đúng một lần để xử lý trọn lô.
