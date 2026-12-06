# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Kỹ nghệ phần mềm trong Rust xoay quanh tính tường minh của đường lỗi và độ tái lập cao của hệ công cụ. Rust loại bỏ ngoại lệ ẩn (unchecked exceptions) cùng con trỏ `null` không kiểm soát, đồng thời thống nhất quản lý gói, biên dịch, kiểm định và phân tích tĩnh quanh `cargo`.

## 1. Xử lý Lỗi Đại số: `Result`, Toán tử `?` & `panic!`

Rust phân tách hai lớp lỗi rõ ràng: **Lỗi có thể phục hồi** biểu diễn qua `Result<T, E>` (cùng `Option<T>`) và **Lỗi bất biến lập trình** kích hoạt `panic!`.

### Hạ bậc (Desugaring) của toán tử `?`
Toán tử hậu tố `?` hạ bậc trực tiếp về trait `core::ops::Try` và `FromResidual`: trên `Result<T, E1>` trong hàm trả `Result<U, E2>`, biểu thức `expr?` giải nén `Ok(v) => v` hoặc thoát sớm `Err(e) => return Err(From::from(e))`. Cơ chế này giữ luồng thoát sớm hiện diện tường minh tại từng điểm `?` và chỉ là trả giá trị `enum` qua thanh ghi/Stack (tận dụng tối ưu Niche), hoàn toàn tránh chi phí duyệt bảng `.eh_frame` của C++ exceptions trên đường lỗi nóng.

### Phân tầng Lỗi: Library vs Application
- **Tầng Thư viện**: Khai báo `enum` lỗi cấu trúc hóa cài `core::error::Error` (ổn định trong `core` từ Rust 1.81, dùng được trong `#![no_std]`). Crate `thiserror` `2.x` sinh `Display`, `source()` và `From` bằng derive macro với 0 chi phí runtime.
- **Tầng Ứng dụng**: Dùng `anyhow` hoặc `eyre` để đính kèm ngữ cảnh nghiệp vụ (`.with_context(...)`) và backtrace. Thay vì `Box<dyn Error>` rộng 16 byte, các crate này dùng con trỏ mỏng tự quản lý vtable chỉ rộng **8 byte** để tránh làm phình `Result` trên Stack.

### Chiến lược `panic!`: Unwind vs Abort
- `panic = "unwind"` (mặc định): Giải phóng ngược Stack (DWARF `.eh_frame` / Windows SEH), gọi tuần tự `Drop` và dừng riêng luồng gặp lỗi; cho phép `std::panic::catch_unwind` cô lập sự cố tại biên giới worker/FFI (nhưng không dùng thay cho xử lý lỗi nghiệp vụ).
- `panic = "abort"`: Dừng tiến trình tức thì (`ud2`/`abort()`), bỏ toàn bộ bảng unwind, giảm 10%–20% kích thước nhị phân; bắt buộc trong `#![no_std]`, Wasm và hệ thống crash-only. Nếu `Drop` tiếp tục panic trong lúc unwinding (double panic), runtime lập tức `abort`.

```rust
use core::fmt;
use std::io;

#[derive(Debug)]
pub enum StorageError {
    Io(io::Error),
    CorruptedHeader { offset: u64, expected: u32, actual: u32 },
    ChecksumMismatch { page_id: u32 },
}

impl fmt::Display for StorageError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io(e) => write!(f, "lỗi I/O tầng lưu trữ: {e}"),
            Self::CorruptedHeader { offset, expected, actual } => {
                write!(f, "header hỏng @{offset}: kỳ vọng {expected:#x}, gặp {actual:#x}")
            }
            Self::ChecksumMismatch { page_id } => write!(f, "sai checksum trang #{page_id}"),
        }
    }
}

impl core::error::Error for StorageError {
    fn source(&self) -> Option<&(dyn core::error::Error + 'static)> {
        match self { Self::Io(e) => Some(e), _ => None }
    }
}

impl From<io::Error> for StorageError {
    fn from(err: io::Error) -> Self { Self::Io(err) }
}

pub fn read_page_header(raw: &[u8], offset: u64) -> Result<u32, StorageError> {
    if raw.len() < 4 {
        return Err(io::Error::from(io::ErrorKind::UnexpectedEof).into());
    }
    let magic = u32::from_le_bytes([raw[0], raw[1], raw[2], raw[3]]);
    if magic != 0x5255_5354 {
        return Err(StorageError::CorruptedHeader { offset, expected: 0x5255_5354, actual: magic });
    }
    Ok(magic)
}
```

## 2. Hệ thống Module, Visibility & Cargo Workspaces

Đơn vị biên dịch của Rust là toàn bộ **crate** (khởi đầu từ `src/lib.rs` hoặc `src/main.rs`), không phải từng tệp nguồn rời như C/C++. Mọi module con phải gắn tường minh vào cây qua `mod name;` (ưu tiên bố cục `src/storage.rs` + `src/storage/wal.rs` thay cho `mod.rs`).

Mọi thành phần mặc định **riêng tư trong module hiện tại** (và hiển thị cho module con, giúp `#[cfg(test)] mod tests` kiểm thử hàm nội bộ). Phân cấp visibility gồm: `pub(super)` (module cha), `pub(in crate::path)` (nhánh chỉ định), `pub(crate)` (nội bộ crate), và `pub` (công khai toàn bộ đường dẫn hoặc tái xuất facade qua `pub use`).

```rust
mod engine {
    pub(crate) mod wal {
        pub struct WalEntry {
            pub(super) lsn: u64,        // Chỉ `engine` nhìn thấy `lsn`
            pub(crate) payload: Vec<u8>,
        }
        impl WalEntry {
            pub(crate) fn new(lsn: u64, payload: Vec<u8>) -> Self { Self { lsn, payload } }
        }
    }

    pub struct EngineHandle { last_lsn: u64 }
    impl EngineHandle {
        pub fn append(&mut self, data: Vec<u8>) -> u64 {
            let entry = wal::WalEntry::new(self.last_lsn + 1, data);
            self.last_lsn = entry.lsn;
            self.last_lsn
        }
    }
}

pub use engine::EngineHandle; // Facade re-export ẩn kiến trúc nội bộ
```

Với dự án lớn, **Cargo Workspace** chia mã thành nhiều crate dùng chung một `Cargo.lock` và thư mục `target/`, giúp tăng song song hóa build và ép đồ thị phụ thuộc không chu trình (DAG). Lưu ý nguyên tắc **Feature Unification**: các feature Cargo phải mang tính cộng gộp (additive) vì Cargo hợp nhất (union) mọi feature yêu cầu bởi các crate khác nhau thành một bản biên dịch duy nhất.

## 3. Build Toolchain, Lint & Kiểm định Chuẩn 2026

```toml
# Cargo.toml gốc của Workspace chuẩn Rust Edition 2024 (năm 2026)
[workspace]
resolver = "3" # Mặc định Edition 2024: giải phụ thuộc nhận thức MSRV (rust-version)
members = ["crates/core-types", "crates/storage", "crates/server"]

[workspace.package]
edition = "2024"
rust-version = "1.88"

[workspace.dependencies]
tokio = { version = "1.44", features = ["rt-multi-thread", "macros", "signal"] }
thiserror = "2.0"
serde = { version = "1.0", features = ["derive"] }

[workspace.lints.rust]
unsafe_op_in_unsafe_fn = "deny"

[workspace.lints.clippy]
all = { level = "warn", priority = -1 }
unwrap_used = "deny"
await_holding_lock = "deny"

[profile.release]
lto = "thin"       # Tối ưu liên-crate cân bằng thời gian build
codegen-units = 1  # Tối đa hóa inlining LLVM cho binary sản xuất
panic = "abort"
strip = "symbols"
```

Chuỗi công cụ tiêu chuẩn cho sản xuất năm 2026:
- **`rustup` & `rust-toolchain.toml`**: Ghim phiên bản toolchain và target biên dịch chéo (`x86_64-unknown-linux-musl`, `aarch64-apple-darwin`, `wasm32-wasip2`).
- **`clippy` & `rustfmt`**: Hơn 700 luật phân tích HIR/MIR (bắt lỗi giữ `MutexGuard` qua `.await`, clone thừa, mất dấu) cấu hình tập trung qua `[workspace.lints]`.
- **`cargo-nextest`**: Chạy mỗi unit/integration test trong một tiến trình tách biệt — nhanh gấp 2–3 lần `cargo test`, cô lập trạng thái toàn cục và hỗ trợ retry trong CI.
- **`miri` (`cargo +nightly miri test`)**: Thông dịch trực tiếp MIR để phát hiện Undefined Behavior (đọc bộ nhớ chưa khởi tạo, data race, rò rỉ bộ nhớ, vi phạm aliasing theo **Stacked Borrows** và **Tree Borrows** `-Zmiri-tree-borrows`).
- **`cargo-deny` & `cargo-audit`**: Kiểm duyệt lỗ hổng từ RustSec Advisory Database, giấy phép SPDX và trùng lặp phiên bản crate.
- **Tăng tốc vòng lặp `dev`**: Dùng linker **`lld`** (mặc định trên `x86_64-unknown-linux-gnu`), **`mold`** hoặc **`wild`**; dùng **`sccache`** chia sẻ cache biên dịch; và bật backend **`rustc_codegen_cranelift`** cho hồ sơ `dev` giúp giảm 30%–50% thời gian compile.

:::modern2026 Rust Edition 2024 & Thực tế Hệ sinh thái Toolchain 2026 | status=evolved
Phát hành cùng `rustc 1.85` (tháng 2/2025) và trở thành chuẩn mặc định năm 2026, **Rust Edition 2024** đồng bộ hóa loạt nâng cấp quan trọng trong khi vẫn giữ tương thích liên-edition hoàn toàn với các crate 2015/2018/2021:

1. **Siết chặt biên giới `unsafe`**: Khối FFI bắt buộc viết `unsafe extern "C" { ... }`; thuộc tính liên kết nguy hiểm chuyển sang `#[unsafe(no_mangle)]`, `#[unsafe(export_name = "...")]`, `#[unsafe(link_section = "...")]`; `std::env::set_var`/`remove_var` chính thức là `unsafe` (do không an toàn đa luồng trên POSIX); cảnh báo `unsafe_op_in_unsafe_fn` bật mặc định.
2. **Ngữ nghĩa vòng đời & bất đồng bộ**: Quy tắc **RPIT Lifetime Capture** bắt toàn bộ tham số trong phạm vi (đi kèm `use<...>`); thu gọn phạm vi sống giá trị tạm trong `if let` và biểu thức đuôi (tránh giữ khóa `Mutex`/`RefCell` quá hạn); ổn định **Async Closures** (`async |x| { ... }` và `AsyncFn*`); ổn định **`let` chains** (1.88); và dành sẵn từ khóa `gen`.
3. **Cargo Resolver v3 & Hạ tầng Linker**: `resolver = "3"` tự động tôn trọng `rust-version` (MSRV) khi giải đồ thị phụ thuộc. Kết hợp với `lld` làm linker mặc định trên Linux x86-64, `cargo-nextest` và `miri` Tree Borrows, quy trình build và kiểm chứng an toàn của Rust năm 2026 đã hoàn thiện vượt trội so với kỷ nguyên 2018–2021.
:::
