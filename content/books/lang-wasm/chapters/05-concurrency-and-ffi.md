# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Khác với Go (có goroutine và scheduler tích hợp) hay Rust (tận dụng trực tiếp OS thread cùng mô hình sở hữu tĩnh), WebAssembly bản thân nó là một lõi tính toán thuần túy **không sở hữu luồng hệ điều hành, không có lệnh gọi hệ thống (syscall) và không có con trỏ trực tiếp tới DOM hay tài nguyên máy chủ**. Mọi năng lực đồng thời và giao tiếp với thế giới bên ngoài (Native FFI, hệ điều hành, trình duyệt) đều được kiến tạo thông qua sự cộng tác chặt chẽ giữa các nguyên thủy nguyên tử (atomics), cơ chế tạm dừng ngăn xếp (stack switching / JSPI), và giao thức **Canonical ABI** của Component Model.

## 1. Đồng thời Bộ nhớ Chia sẻ: Shared Linear Memory & Atomics

Đề xuất **WebAssembly Threads** (chuẩn hóa rộng rãi trên mọi trình duyệt và runtime máy chủ) bổ sung thuộc tính `shared` vào khai báo bộ nhớ: `(memory 1 64 shared)` (bắt buộc phải khai báo kích thước tối đa để runtime đặt trước khung địa chỉ cố định cho mọi luồng, tránh việc `memory.grow` làm dời địa chỉ nền đang được luồng khác truy cập).

Trên vùng nhớ chia sẻ này (ánh xạ sang `SharedArrayBuffer` trên trình duyệt cùng các Web Workers, hoặc sang các OS thread thực thụ trên Wasmtime qua `wasi-threads`), WebAssembly cung cấp đầy đủ tập chỉ thị nguyên tử theo mô hình nhất quán tuần tự (**Sequentially Consistent — SeqCst**):
- **Atomic Read-Modify-Write (RMW):** `i32.atomic.rmw.add`, `sub`, `and`, `or`, `xor`, `xchg`, và lệnh khóa lạc quan cốt lõi `i32.atomic.rmw.cmpxchg` (Compare-And-Swap, CAS) cho cả 32-bit và 64-bit.
- **Futex-style Blocking (`wait` & `notify`):** `memory.atomic.wait32` (kiểm tra giá trị tại địa chỉ nếu bằng giá trị kỳ vọng thì ngủ thụ động không đốt CPU cho tới khi hết timeout hoặc được đánh thức) và `memory.atomic.notify` (đánh thức tối đa $N$ luồng đang chờ trên cùng địa chỉ).

```wat
;; Hiện thực Mutex (khóa loại trừ tương hỗ) chuẩn futex bằng WebAssembly Atomics
;; 0 = unlocked, 1 = locked (không có luồng chờ), 2 = locked (có luồng đang ngủ chờ)
(module
  ;; Bắt buộc khai báo max pages (16 pages = 1 MiB) cho shared memory
  (memory $shm (export "memory") 1 16 shared)

  (func $mutex_lock (export "mutex_lock") (param $lock_addr i32)
    (local $state i32)
    ;; Fast path: thử đổi nguyên tử 0 -> 1 bằng CAS
    (local.set $state
      (i32.atomic.rmw.cmpxchg (local.get $lock_addr) (i32.const 0) (i32.const 1)))
    (if (i32.eqz (local.get $state))
      (then (return)) ;; Khóa thành công ngay lập tức, 0 syscall
    )

    ;; Slow path: tranh chấp khóa, chuyển trạng thái sang 2 và ngủ qua memory.atomic.wait32
    (loop $retry
      (if (i32.or
            (i32.eq (local.get $state) (i32.const 2))
            (i32.ne
              (i32.atomic.rmw.cmpxchg (local.get $lock_addr) (i32.const 1) (i32.const 2))
              (i32.const 0)))
        (then
          ;; Ngủ cho tới khi giá trị tại $lock_addr khác 2 (timeout = -1 là vô hạn)
          (drop (memory.atomic.wait32 (local.get $lock_addr) (i32.const 2) (i64.const -1)))
        )
      )
      ;; Thức dậy: thử giành lại khóa và đặt thẳng thành 2 (vì có thể còn luồng khác chờ)
      (local.set $state
        (i32.atomic.rmw.cmpxchg (local.get $lock_addr) (i32.const 0) (i32.const 2)))
      (br_if $retry (i32.ne (local.get $state) (i32.const 0)))
    )
  )

  (func $mutex_unlock (export "mutex_unlock") (param $lock_addr i32)
    ;; Giảm nguyên tử từ 1 -> 0 hoặc 2 -> 1; nếu trước đó != 1 nghĩa là có luồng đang ngủ
    (if (i32.ne
          (i32.atomic.rmw.sub (local.get $lock_addr) (i32.const 1))
          (i32.const 1))
      (then
        (i32.atomic.store (local.get $lock_addr) (i32.const 0))
        ;; Đánh thức đúng 1 luồng đang chờ trên địa chỉ khóa
        (drop (memory.atomic.notify (local.get $lock_addr) (i32.const 1)))
      )
    )
  )
)
```

Lưu ý kiến trúc quan trọng: trên trình duyệt web, `memory.atomic.wait32` bị **cấm tuyệt đối trên Main UI Thread** (sẽ trap ngay lập tức để tránh treo giao diện trình duyệt), đồng thời để bật `SharedArrayBuffer`, máy chủ web bắt buộc phải trả về cặp HTTP header bảo mật cách ly nguồn chéo **COOP/COEP** (`Cross-Origin-Opener-Policy: same-origin` và `Cross-Origin-Embedder-Policy: require-corp`) nhằm chống tấn công kênh kề Spectre.

## 2. Bất đồng bộ Không Khóa Luồng: JSPI, WASI 0.2 Pollables & WASI 0.3 Async

Phần lớn khối lượng công việc thực tế của WebAssembly (máy chủ HTTP edge, gọi cơ sở dữ liệu, fetch API trình duyệt) mang bản chất **I/O-bound** chứ không cần chia sẻ bộ nhớ đa luồng. Ba cơ chế bất đồng bộ kế tiếp nhau định hình bức tranh năm 2026:

- **JSPI (JavaScript Promise Integration):** Cho phép một hàm C/Rust đồng bộ biên dịch sang Wasm gọi một hàm JS bất đồng bộ trả về `Promise` (như `fetch()` hoặc `IndexedDB`). Khi hàm import trả về `Promise`, runtime trình duyệt (V8/SpiderMonkey) tự động **tạm dừng (suspend)** ngăn xếp riêng của Wasm và trả lại luồng cho Event Loop; khi `Promise` hoàn tất, ngăn xếp Wasm được phục hồi (resume) nguyên vẹn. JSPI xóa sổ hoàn toàn nhu cầu dùng kỹ thuật viết lại bytecode **Asyncify** của Binaryen (vốn làm phình tệp `.wasm` lên 1.5x–2x và giảm mạnh tốc độ thực thi).
- **WASI 0.2 (`wasi:io/poll`):** Hoạt động theo mô hình reactor tương tự `epoll`/`kqueue`. Các thao tác mạng hoặc timer trả về tay cầm `pollable`; mã khách gọi `poll(list<borrow<pollable>>)` để chờ tổ hợp sự kiện sẵn sàng mà không chặn OS thread của host (runtime tự ánh xạ `poll` sang Tokio/async-std của host).
- **WASI 0.3 & Core Stack Switching:** Đưa kiểu nguyên bản `future<T>` và `stream<T>` trực tiếp vào Component Model cùng các chỉ thị chuyển đổi ngăn xếp lõi (`cont.new`, `suspend`, `resume`), cho phép hàng nghìn tác vụ I/O chạy đồng thời trên cùng một Component với chi phí gần bằng 0.

## 3. Biên giới Host & Component Model Canonical ABI

WebAssembly không có con trỏ trực tiếp tới DOM, không có địa chỉ hàm hệ điều hành (`libc`/`syscall`), và hai Component biên dịch từ các ngôn ngữ khác nhau không bao giờ chạm tay vào Linear Memory của nhau. Mọi tương tác vượt qua ranh giới sandbox đều phải tuân theo một hợp đồng biên dịch hóa dữ liệu chuẩn gọi là **Canonical ABI**.

Quá trình truyền dữ liệu qua biên giới diễn ra qua hai pha đối xứng:
- **Lowering (Hạ thấp):** Chuyển đổi kiểu bậc cao của ngôn ngữ nguồn (ví dụ `String` hoặc `Vec<Record>` trong Rust/JS) sang biểu diễn phẳng gồm các giá trị lõi `i32`/`i64`/`f32`/`f64` và các byte nằm trong Linear Memory đích. Nếu dữ liệu có kích thước động (như `string` hay `list<u8>`), Host (hoặc bộ chuyển đổi Component) bắt buộc phải gọi trước hàm **`cabi_realloc(old_ptr, old_size, align, new_size)`** do Guest xuất ra để xin cấp phát bộ nhớ ngay bên trong Linear Memory của Guest, sau đó sao chép byte UTF-8 vào đó rồi mới truyền cặp `(ptr, len)` vào hàm đích.
- **Lifting (Nâng lên):** Đọc các giá trị lõi và lát cắt byte từ Linear Memory của phía gọi, xác thực tính hợp lệ (ví dụ: kiểm tra chuỗi UTF-8 hợp lệ, kiểm tra thẻ phân biệt của `variant`/`enum` nằm trong biên, không bao giờ tin tưởng dữ liệu thô từ guest), và tái tạo thành giá trị có kiểu an toàn ở phía nhận.
- **Post-Return (`cabi_post_<func>`):** Khi một Guest trả về chuỗi hoặc danh sách cho Host, vùng nhớ đó nằm trên Heap của Guest. Sau khi Host đã sao chép xong kết quả ra ngoài, Host lập tức gọi hàm dọn dẹp `cabi_post_<func>` để Guest gọi `free()` giải phóng buffer tạm mà không gây rò rỉ bộ nhớ.

## 4. Giao tiếp Native FFI: Nhúng Wasm vào Host Rust (`wasmtime`) & C ABI

Ở chiều ngược lại — khi dùng WebAssembly làm cơ chế plugin an toàn bên trong ứng dụng Native (cơ sở dữ liệu, proxy Envoy, game engine, CLI) — ứng dụng Host đóng vai trò người cấp quyền (capability provider) thông qua API nhúng chuẩn như `wasmtime` (Rust) hoặc `wasmtime.h` (C ABI tương thích với C/C++/Go/Python).

```rust
// Ví dụ Host Native (Rust + Wasmtime 2026) nhúng một WASI 0.2 Component,
// tiêm hàm native có kiểm soát quyền và đo chi phí qua biên giới Canonical ABI.
use wasmtime::component::{Component, Linker, ResourceTable};
use wasmtime::{Config, Engine, Store};
use wasmtime_wasi::{WasiCtx, WasiCtxBuilder, WasiView};

// Sinh trait và struct Rust an toàn kiểu từ tệp WIT ở bước biên dịch
wasmtime::component::bindgen!({
    path: "wit/image-pipeline.wit",
    world: "processor",
    async: true, // Tích hợp trực tiếp với Tokio async runtime trên Host
});

struct HostState {
    wasi: WasiCtx,
    table: ResourceTable,
    audit_bytes_processed: usize,
}

impl WasiView for HostState {
    fn ctx(&mut self) -> &mut WasiCtx { &mut self.wasi }
    fn table(&mut self) -> &mut ResourceTable { &mut self.table }
}

// Hiện thực interface host mà Component được phép import (Capability-Based FFI)
impl wasi::logging::logging::Host for HostState {
    async fn log(
        &mut self,
        _level: wasi::logging::logging::Level,
        context: String,
        message: String,
    ) {
        // Dữ liệu String đã được Canonical ABI sao chép & xác thực UTF-8 từ Linear Memory Guest
        self.audit_bytes_processed += message.len();
        eprintln!("[WASM-PLUGIN][{context}] {message}");
    }
}

pub async fn run_sandboxed_plugin(wasm_bytes: &[u8], png_input: Vec<u8>) -> anyhow::Result<Vec<u8>> {
    let mut config = Config::new();
    config.async_support(true)
          .wasm_component_model(true)
          .epoch_interruption(true); // Chống vòng lặp vô hạn bằng Epoch

    let engine = Engine::new(&config)?;
    let component = Component::new(&engine, wasm_bytes)?;

    let mut linker = Linker::<HostState>::new(&engine);
    wasmtime_wasi::add_to_linker_async(&mut linker)?;
    wasi::logging::logging::add_to_linker(&mut linker, |state| state)?;

    // Khởi tạo Store cô lập: không cấp quyền filesystem hay network ngoài logging
    let state = HostState {
        wasi: WasiCtxBuilder::new().build(),
        table: ResourceTable::new(),
        audit_bytes_processed: 0,
    };
    let mut store = Store::new(&engine, state);
    store.set_epoch_deadline(5); // Hủy thực thi nếu quá 5 tick epoch

    let bindings = Processor::instantiate_async(&mut store, &component, &linker).await?;

    // Lời gọi băng qua biên giới Host -> Guest:
    // Wasmtime tự động gọi cabi_realloc của Guest, chép png_input vào Linear Memory,
    // thực thi, sao chép kết quả ra Vec<u8> của Host và gọi cabi_post_process_png!
    match bindings.call_process_png(&mut store, &png_input).await? {
        Ok(output_png) => Ok(output_png),
        Err(filter_err) => anyhow::bail!("Plugin trả về lỗi nghiệp vụ: {filter_err:?}"),
    }
}
```

Với các hệ thống viết bằng C/C++ cần nhúng Wasm hoặc giao tiếp với thư viện `.so`/`.dll` qua C ABI chuẩn, `wasmtime.h` cung cấp bộ hàm đối xứng không lệ thuộc runtime Rust:

```c
// Nhúng và gọi hàm Wasm Core qua C ABI (libwasmtime.so / wasmtime.dll)
#include <stdio.h>
#include <wasmtime.h>

// Hàm C native được phơi bày vào sandbox Wasm như một Host Import
static wasm_trap_t* native_audit_cb(
    void *env, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs,
    wasmtime_val_t *results, size_t nresults
) {
    // Lấy quyền truy cập tạm thời vào Linear Memory của Guest để đọc slice byte
    wasmtime_extern_t mem_ext;
    if (wasmtime_caller_export_get(caller, "memory", 6, &mem_ext)
        && mem_ext.kind == WASMTIME_EXTERN_MEMORY) {
        wasmtime_context_t *ctx = wasmtime_caller_context(caller);
        uint8_t *base = wasmtime_memory_data(ctx, &mem_ext.of.memory);
        size_t size   = wasmtime_memory_data_size(ctx, &mem_ext.of.memory);

        uint32_t ptr = (uint32_t)args[0].of.i32;
        uint32_t len = (uint32_t)args[1].of.i32;
        // Bắt buộc kiểm tra biên trước khi đọc từ bộ nhớ của Guest không đáng tin!
        if ((uint64_t)ptr + (uint64_t)len <= size) {
            printf("[C-HOST] Guest payload (%u bytes): %.*s\n", len, (int)len, base + ptr);
        }
    }
    return NULL; // Không trap
}
```

Đoạn mã C trên phơi bày trực diện bản chất của FFI WebAssembly: phía Host sở hữu quyền tối thượng nhìn xuyên vào Linear Memory của Guest qua con trỏ `base` và `size` (và luôn phải tự kiểm tra tràn số học `(uint64_t)ptr + len <= size`), trong khi phía Guest bị mù hoàn toàn trước địa chỉ bộ nhớ thực của Host và chỉ có thể tương tác thông qua các hàm import hoặc tay cầm `resource` mờ đục đã được cấp phép rõ ràng.

:::concept Thuế Biên giới (Boundary Marshaling Tax) & Nguyên tắc Thiết kế "Chatty vs Chunky"
Mỗi lần dữ liệu phức hợp (chuỗi, mảng, struct lồng nhau) đi qua biên giới Host ↔ Wasm (hoặc Component A ↔ Component B), hệ thống phải trả ba loại chi phí: chuyển ngữ cảnh gọi (`VMContext` trampoline), cấp phát bộ nhớ đích (`cabi_realloc` + `post-return`), và **sao chép bộ nhớ toàn phần + xác thực/chuyển mã** (đặc biệt đắt đỏ trên trình duyệt khi phải chuyển đổi UTF-16 của chuỗi V8 JavaScript sang UTF-8 trên Linear Memory Wasm). Do đó, thiết kế FFI Wasm tối ưu luôn tuân theo nguyên tắc **Chunky Interface**: gom dữ liệu thành lô (batch) hoặc thao tác qua tay cầm `resource` bên trong Guest thay vì gọi chéo biên giới hàng trăm nghìn lần mỗi giây cho từng thuộc tính DOM nhỏ lẻ.
:::
