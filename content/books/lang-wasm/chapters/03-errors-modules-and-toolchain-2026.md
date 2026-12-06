# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Trong kỷ nguyên WebAssembly 1.0, xử lý lỗi gần như chỉ xoay quanh khái niệm "sập ngay lập tức" (trap), còn mô hình module thì thô sơ đến mức hai module biên dịch từ Rust và Python không thể trao đổi trực tiếp một chuỗi UTF-8 hay một danh sách bản ghi mà không phải viết tay hàng trăm dòng keo dính (glue code) thao tác con trỏ thô. Đến năm 2026, bức tranh này đã thay đổi tận gốc nhờ ba trụ cột: **Exception Handling chuẩn mới (`try_table` + `exnref`)**, **WASI 0.2 (Preview 2) & Component Model với ngôn ngữ giao diện WIT**, và hệ công cụ Bytecode Alliance lấy `wasm-tools` làm trung tâm.

## 1. Phân tầng Xử lý Lỗi: Trap, Exception Handling (`try_table`) và WIT `result`

Hệ sinh thái WebAssembly 2026 phân tách rạch ròi ba cơ chế xử lý lỗi ứng với ba cấp độ trừu tượng khác nhau, tuyệt đối không đánh đồng chúng:

1. **Trap (Lỗi bất khả kháng trong Sandbox):** Xảy ra khi thực thi chỉ thị `unreachable`, chia số nguyên cho `0`, tràn ép kiểu `i32.trunc_f64_s`, truy cập ngoài biên Linear Memory hoặc sai chữ ký `call_indirect`. Trap **không thể bị bắt bên trong chính mô-đun Wasm** — nó hủy bỏ toàn bộ call stack Wasm hiện tại và đẩy quyền kiểm soát (dưới dạng `WebAssembly.RuntimeError` trong JS hoặc `wasmtime::Trap` trong Rust) ra ngoài cho Host xử lý. Điều này giữ nguyên tính toàn vẹn bất biến của sandbox: một lỗi truy cập bộ nhớ không thể bị "nuốt" để tiếp tục chạy trong trạng thái hỏng.
2. **Zero-Cost Exception Handling (`tag`, `try_table`, `throw`, `throw_ref`):** Được hoàn thiện lại theo thiết kế bảng xử lý hiện đại (thay thế cú pháp `try`/`catch` cũ vốn có vấn đề tương thích khi biến đổi luồng điều khiển và khó tối ưu hóa trong V8/Cranelift). Với `try_table`, chỉ thị định nghĩa bảng ánh xạ từ `tag` (nhãn ngoại lệ mang chữ ký kiểu) tới các nhãn `block` đích. Trên đường chạy không có ngoại lệ (happy path), chi phí gần như bằng 0 (zero-cost table-driven unwinding); khi `throw $tag` xảy ra, runtime cuộn ngăn xếp tới đúng `block` đã đăng ký kèm dữ liệu lỗi (hoặc kèm `exnref` qua `catch_ref` để có thể ném lại bằng `throw_ref`). Cơ chế này đặc biệt quan trọng để biên dịch C++ exceptions, Rust `panic=unwind`, và ngoại lệ Java/Kotlin trên WasmGC.
3. **Lỗi Nghiệp vụ tường minh qua biên giới Component (`result<T, E>` trong WIT):** Ngoại lệ Wasm (`tag`) là chi tiết nội bộ trong Core Module và không được vượt qua biên giới Component Model đa ngôn ngữ. Mọi lỗi giao tiếp giữa Component và Host (hoặc giữa hai Component viết bằng ngôn ngữ khác nhau) phải biểu diễn tường minh bằng kiểu đại số `result<ok-type, err-type>` trong WIT.

```wat
;; Minh họa Exception Handling hiện đại (Wasm 3.0) bằng tag & try_table
(module
  ;; Khai báo nhãn ngoại lệ mang theo 1 mã lỗi i32
  (tag $parse_err (param i32))

  (func $parse_positive (param $v i32) (result i32)
    (if (i32.le_s (local.get $v) (i32.const 0))
      (then
        ;; Ném ngoại lệ $parse_err với mã lỗi 400
        (throw $parse_err (i32.const 400))
      )
    )
    (local.get $v)
  )

  ;; Bắt ngoại lệ bằng try_table (không tốn chi phí trên happy path)
  (func $safe_parse (export "safe_parse") (param $v i32) (result i32)
    (block $on_err (result i32)
      ;; Nếu $parse_err bị ném trong thân try_table, nhảy tới cuối $on_err
      ;; với payload i32 nằm sẵn trên đỉnh ngăn xếp
      (try_table (result i32) (catch $parse_err $on_err)
        (call $parse_positive (local.get $v))
      )
      ;; Nếu không lỗi, trả kết quả trực tiếp ra khỏi hàm
      (return)
    )
    ;; Nhánh phục hồi lỗi: chuyển mã lỗi 400 thành giá trị âm -400
    (i32.sub (i32.const 0))
  )
)
```

## 2. Từ Core Module tới Hệ thống Module Component Model & WIT

Ở tầng lõi (Core Wasm), hệ thống module hoạt động theo cơ chế **liên kết động lúc khởi tạo (instantiation-time linking)**: một module liệt kê cặp `(import "module_name" "field_name" ...)` và xuất `(export "name" ...)`. Mọi thứ không được `export` đều hoàn toàn ẩn (private encapsulation mặc định). Tuy nhiên, Core Module không thể export một kiểu dữ liệu mức cao như `record`, `variant`, hay `list<string>` mà chỉ xoay quanh số nguyên, số thực, bảng, hàm và Linear Memory.

**Component Model** cùng ngôn ngữ định nghĩa giao diện **WIT (Wasm Interface Types)** và chuẩn hệ thống **WASI 0.2 (Preview 2)** đã biến WebAssembly thành một hệ thống module đa ngôn ngữ theo kiến trúc **Shared-Nothing Linking**:

- Mỗi Component đóng gói một hoặc nhiều Core Module cùng Linear Memory riêng biệt — hai Component không bao giờ chia sẻ chung địa chỉ bộ nhớ trần, ngăn chặn tuyệt đối lỗi hỏng bộ nhớ lan truyền chéo (memory corruption propagation).
- Giao diện được khai báo tường minh trong tệp `.wit` với các đơn vị `package` (có namespace + SemVer như `acme:crypto@1.2.0`), `interface` (tập hợp hàm, kiểu `record`, `variant`, `enum`, `flags`, `option`, `result`, và tay cầm tài nguyên `resource`), và `world` (hợp đồng hoàn chỉnh mô tả những gì một Component `import` từ môi trường và `export` ra ngoài).
- Liên kết tĩnh nhiều Component thành một tệp `.wasm` duy nhất được thực hiện bằng **WAC (WebAssembly Composition)** mà không cần trình biên dịch nguồn phải hỗ trợ nhau.

```wit
// File: wit/image-pipeline.wit
// Hợp đồng giao diện chuẩn WASI 0.2 / Component Model (WIT)
package acme:vision@1.0.0;

interface types {
    record dimensions {
        width: u32,
        height: u32,
    }

    variant filter-error {
        invalid-header(string),
        dimensions-too-large(dimensions),
        unsupported-format(u16),
    }

    /// Resource đóng gói trạng thái nội bộ (handle-based, không lộ con trỏ raw)
    resource image-buffer {
        constructor(dims: dimensions, pixels: list<u8>);
        get-dims: func() -> dimensions;
        apply-grayscale: func() -> result<_, filter-error>;
        into-bytes: func() -> list<u8>;
    }
}

world processor {
    // Nhập chuẩn đồng hồ và I/O từ WASI 0.2 (Preview 2)
    import wasi:clocks/monotonic-clock@0.2.3;
    import wasi:logging/logging@0.1.0-draft;

    // Xuất giao diện xử lý ảnh cho Host hoặc Component khác gọi
    export types;
    export process-png: func(raw: list<u8>) -> result<list<u8>, types.filter-error>;
}
```

## 3. Hệ Công cụ Build, Tối ưu, Liên kết & Kiểm thử Chuẩn 2026

Hệ công cụ WebAssembly trước kia phân mảnh giữa `wabt` (viết bằng C++ cho WAT cũ), `emscripten` (chủ yếu đóng gói C/C++ cho trình duyệt) và `wasm-bindgen` (chỉ phục vụ Rust ↔ JS). Năm 2026, chuẩn công nghiệp hợp nhất xoay quanh bộ công cụ Rust tốc độ cao của **Bytecode Alliance** kết hợp với trình tối ưu hóa hậu kỳ **Binaryen (`wasm-opt`)**:

| Công cụ 2026 | Vai trò cốt lõi trong quy trình Build & Vận hành |
| :--- | :--- |
| **`wasm-tools`** | Bộ dao đa năng chính thức: `parse` (WAT→Wasm), `print` (Wasm→WAT), `validate --features all`, `component new/wit`, `strip`, `dump` nhị phân. Thay thế hoàn toàn `wabt` cho mọi đề xuất Wasm 2.0/3.0 và Component Model. |
| **`wasm-opt` (Binaryen)** | Trình tối ưu hóa IR bậc thấp chuyên biệt cho Wasm (`-O3`, `-Oz`, `--enable-simd`, `--enable-gc`, `--enable-tail-call`, `--converge`). Cắt giảm 15%–40% kích thước tệp và tối ưu stack spilling mà LLVM backend bỏ sót. |
| **`wit-bindgen` & `jco`** | `wit-bindgen` sinh binding đa ngôn ngữ (Rust, C, Go, C#, MoonBit) từ tệp `.wit`; `jco` (JavaScript Component Tools) chuyển dịch Component thành ES Module chạy trực tiếp trên trình duyệt và Node.js/Deno/Bun. |
| **`wac` & `wkg`** | `wac` ghép nối (compose) nhiều Component đa ngôn ngữ (ví dụ: parser viết bằng Rust + logic nghiệp vụ bằng TinyGo/Python) thành 1 Component duy nhất; `wkg` quản lý gói WIT/Component qua **OCI Registry** chuẩn Docker/GHCR. |
| **`wasmtime`** | Runtime tham chiếu chuẩn production (dùng Cranelift JIT & Winch baseline compiler), hỗ trợ WASI 0.2/0.3, `wast` spec test runner và profiler tích hợp. |

```bash
# Quy trình build, tối ưu, ghép nối và kiểm thử chuẩn WebAssembly 2026

# 1. Biên dịch crate Rust sang target WASI 0.2 (Preview 2 Component trực tiếp)
rustup target add wasm32-wasip2
cargo build --target wasm32-wasip2 --release

# 2. Kiểm tra hợp lệ toàn bộ feature hiện đại và soi giao diện WIT đã nhúng
wasm-tools validate --features all target/wasm32-wasip2/release/vision_svc.wasm
wasm-tools component wit target/wasm32-wasip2/release/vision_svc.wasm

# 3. Chạy hậu tối ưu hóa kích thước & hiệu năng trên core module (hoặc qua wasm-opt)
wasm-opt -Oz --enable-bulk-memory --enable-simd --enable-nontrapping-float-to-int \
  core_kernel.wasm -o core_kernel.opt.wasm

# 4. Ghép nối tĩnh hai Component khác ngôn ngữ (Rust + TinyGo) bằng WAC
wac plug target/wasm32-wasip2/release/vision_svc.wasm \
  --plug ./go_codec/codec.wasm \
  -o dist/pipeline_composed.wasm

# 5. Chạy thực thi trong sandbox Wasmtime với quyền tối thiểu (Capability-Based Security)
# Chỉ cấp quyền đọc thư mục ./input, chặn hoàn toàn mạng và biến môi trường
wasmtime run --dir=./input::/data:ro --W gc=y --W tail-call=y \
  dist/pipeline_composed.wasm

# 6. Chạy bộ kiểm thử đặc tả .wast (spec assertions: assert_return, assert_trap)
wasmtime wast --wasm all-proposals tests/fsm_spec.wast

# 7. Chuyển dịch Component sang ES Module chạy trên Browser/Node.js bằng jco
npx @bytecodealliance/jco transpile dist/pipeline_composed.wasm -o web-dist/
```

:::modern2026 Từ `wasm32-wasi` & `wabt` sang `wasm32-wasip2`, Component Model & OCI Distribution | status=evolved
So với giai đoạn 2019–2023 (khi `wasm-as`/`wat2wasm` của `wabt` và target `wasm32-wasi` Preview 1 chỉ cung cấp các lời gọi POSIX tối thiểu như `fd_write`), hệ sinh thái 2026 đã chính thức chuyển trục sang **WASI 0.2 (`wasm32-wasip2`)** và **Component Model**. Thay vì biên dịch lại thư viện C/Rust cho từng hệ điều hành hay viết glue code JS thủ công, các nhóm kỹ thuật đóng gói Component kèm hợp đồng WIT, phân phối qua kho lưu trữ OCI (`wkg`), và ghép nối đa ngôn ngữ ở bước build bằng `wac` — trong khi vẫn chuẩn bị lộ trình chuyển tiếp mượt mà sang bất đồng bộ nguyên bản (native async streams/futures) của WASI 0.3.
:::
