# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Rust là ngôn ngữ lập trình hệ thống biên dịch AOT, định kiểu tĩnh mạnh và hướng biểu thức (expression-oriented), đạt kiểm soát phần cứng ngang C/C++ mà không cần Garbage Collector (GC). Khác với C++, Rust gắn trực tiếp hệ kiểu affine vào cú pháp cốt lõi: mọi biến, tham chiếu và phép truyền đều mang ngữ nghĩa sở hữu (ownership) được xác minh tĩnh trước khi sinh mã máy. Chương này tổng hợp cú pháp mật độ cao theo chuẩn **Rust Edition 2024** (`rustc 1.85+`, phổ cập năm 2026).

## 1. Biến, Bất biến & Khai báo Hằng

Mọi binding `let` đều **bất biến theo mặc định**; tính khả biến bắt buộc khai báo `let mut`. Rust hỗ trợ **shadowing** — khai báo lại cùng tên biến để chuyển đổi kiểu hoặc tính khả biến trong phạm vi mới, trong khi giá trị bị che vẫn được giải phóng đúng thứ tự `Drop` lúc thoát khối.

Phân biệt ba cơ chế hằng và biến toàn cục:
- `const`: Đánh giá lúc biên dịch (CTFE — Compile-Time Function Evaluation) và **nội tuyến** tại mọi điểm sử dụng; không có địa chỉ cố định trừ khi promotion vào `.rodata`.
- `static`: Chiếm một địa chỉ duy nhất suốt vòng đời `'static` trong `.rodata` hoặc `.data`/`.bss`. Từ Edition 2024, mọi tham chiếu trực tiếp tới `static mut` bị chặn mặc định (`static_mut_refs`) do gần như chắc chắn vi phạm aliasing; thay thế bằng `Atomic*`, `OnceLock`, `LazyLock` hoặc `SyncUnsafeCell`.
- **Interior Mutability**: Biến đổi dữ liệu sau tham chiếu chia sẻ `&T` bắt buộc đi qua kiểu nguyên thủy duy nhất `UnsafeCell<T>` (nền tảng của `Cell`, `RefCell`, `Mutex`, `AtomicU64`).

## 2. Hệ Kiểu Nguyên thủy, Hợp thành & ADT

Rust loại bỏ hoàn toàn kích thước số nguyên mơ hồ kiểu `long` của C và cấm chuyển đổi ngầm giữa các kiểu số (phải dùng `From`/`TryFrom` an toàn hoặc `as` cắt bit tường minh):

| Nhóm kiểu | Cú pháp | Đặc tính bộ nhớ & ngữ nghĩa |
| :--- | :--- | :--- |
| Số nguyên cố định | `i8..i128`, `u8..u128` | Bù hai; overflow panic ở `debug`, wrapping ở `release` (dùng `checked_*`, `wrapping_*`, `saturating_*`). |
| Số nguyên con trỏ | `isize`, `usize` | Rộng bằng con trỏ đích (4B trên 32-bit, 8B trên 64-bit); bắt buộc làm chỉ số mảng/slice. |
| Số thực IEEE 754 | `f32`, `f64` | Chỉ cài `PartialEq`/`PartialOrd` do `NaN != NaN`; dùng `total_cmp` khi sắp xếp toàn phần. |
| Ký tự & Logic | `char`, `bool` | `char` luôn rộng **4 byte** (Unicode Scalar Value, loại surrogate); `bool` rộng 1 byte (`0x00`/`0x01`). |
| Đơn vị & Never | `()`, `!` | `()` là Zero-Sized Type (0B); `!` biểu diễn nhánh không trả về (`panic!`, `loop {}`, `return`), ép sang mọi `T`. |

Ở tầng kiểu hợp thành, Rust kết hợp **Product Types** (`struct`, tuple `(T1, T2)`, mảng cố định `[T; N]`) và **Sum Types** (Tagged Union `enum` có payload riêng từng variant), tạo nên hệ Algebraic Data Types (ADT) hoàn chỉnh không cần kế thừa lớp.

```rust
use core::num::NonZeroU32;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct PacketHeader {
    version: u8,
    flags: u16,
    stream_id: NonZeroU32, // Bất biến != 0 được kiểm chứng ở tầng hệ kiểu
}

struct Milliseconds(u64); // Newtype tuple struct
struct Verified;          // Zero-Sized Type (0 byte)

enum Frame<'a> {
    Ping(u64),
    Data { header: PacketHeader, payload: &'a [u8] },
    Close { code: u16, reason: &'a str },
    Reset,
}

// Const generics: kích thước mảng là tham số kiểu tại compile-time
struct RingBuffer<T, const N: usize> {
    slots: [T; N],
    head: usize,
}
```

## 3. Chuỗi UTF-8, Slice & Bộ sưu tập Chuẩn

Hệ chuỗi phân tách rạch ròi quyền sở hữu và chuẩn mã hóa:
- `&str`: Fat pointer 16 byte `(ptr, len)` trỏ tới chuỗi byte **bắt buộc hợp lệ UTF-8**, không có byte `\0` kết thúc. Rust cấm đánh chỉ số $O(1)$ dạng `s[i]` để tránh nhầm byte offset với code point; duyệt qua `.bytes()` hoặc `.chars()`.
- `String`: Bộ đệm UTF-8 sở hữu trên Heap (24 byte trên Stack: `ptr`, `len`, `cap`), bọc quanh `Vec<u8>`.
- `Box<str>` & `Cow<'a, str>`: `Box<str>` bỏ trường `cap` (16 byte) cho chuỗi bất biến; `Cow` (Clone-on-Write) mượn `&'a str` trên đường nhanh không cấp phát và chỉ clone khi cần ghi.
- `OsStr`/`Path` xử lý chuỗi hệ điều hành (cho phép non-UTF-8 Unix / WTF-8 Windows); `CStr`/`CString` phục vụ chuỗi kết thúc `\0` của C FFI.

Với mảng và bộ sưu tập: `[T; N]` nằm trên Stack với độ dài gắn vào kiểu; slice `&[T]` là góc nhìn mượn liên tục có bounds check tại runtime. `std::collections` gồm `Vec<T>` (mảng động Heap; với ZST như `Vec<()>` không bao giờ gọi allocator), `VecDeque<T>` (hàng đợi vòng tròn $O(1)$ hai đầu), `HashMap`/`HashSet` (cài đặt bằng **SwissTable** `hashbrown` tối ưu SIMD probing, mặc định băm `SipHash 1-3` chống HashDoS), và `BTreeMap`/`BTreeSet` (B-Tree bậc $B=6$ thân thiện L1/L2 cache thay cho Red-Black Tree).

## 4. Luồng Điều khiển Hướng Biểu thức & Pattern Matching

Mọi cấu trúc `if/else`, `match`, và `loop` (qua `break value;`) đều là **biểu thức** trả giá trị. `match` bắt buộc **vét cạn (exhaustive)** bằng thuật toán usefulness checking trên toàn không gian giá trị, hỗ trợ khoảng `1000..=1015`, slice patterns `[a, mid @ .., z]`, binding `@` và `match guard`.

Để làm phẳng nhánh kiểm tra lỗi và điều kiện, Rust chuẩn hóa `let Pat = expr else { diverge };` (nhánh `else` có kiểu `!`) và **`let` chains** (ổn định trong Edition 2024 / Rust 1.88), cho phép nối nhiều mẫu `let` với điều kiện `&&` trong cùng một câu lệnh `if`/`while`.

```rust
fn dispatch_frame<'a>(frame: Frame<'a>, max_len: usize) -> Result<&'a [u8], u16> {
    match frame {
        Frame::Data {
            header: PacketHeader { version: 2, stream_id, .. },
            payload,
        } if payload.len() <= max_len => {
            let [0xDE, 0xAD, rest @ ..] = payload else {
                return Err(400);
            };
            let _ = stream_id.get();
            Ok(rest)
        }
        Frame::Data { .. } => Err(413),
        Frame::Close { code @ 1000..=1015, reason } if !reason.is_empty() => Err(code),
        Frame::Ping(_) | Frame::Reset => Ok(&[]),
        Frame::Close { code, .. } => Err(code),
    }
}

// `let` chains (Edition 2024 / Rust 1.88)
fn extract_valid_header(buf: &[u8], expected_ver: u8) -> Option<(u8, u16)> {
    if let [ver, hi, lo, ..] = buf
        && *ver == expected_ver
        && let flags = u16::from_be_bytes([*hi, *lo])
        && (flags & 0x0001) != 0
    {
        Some((*ver, flags))
    } else {
        None
    }
}
```

## 5. Hàm, Closure, Generics & Precise Capturing (Edition 2024)

Mỗi hàm `fn` có một **function item type** riêng rộng 0 byte (ZST), chỉ hạ xuống con trỏ hàm `fn(...) -> ...` (8 byte) khi cần đa hình động; truyền làm generic `F: Fn(...)` cho phép nội tuyến 0 chi phí. **Closure** hạ bậc thành struct ẩn danh chứa biến môi trường (với **disjoint field capture** chỉ khóa đúng trường được dùng) và tự cài đặt theo phân cấp: `FnOnce` (move `self`) ← `FnMut` (`&mut self`) ← `Fn` (`&self`). Từ khóa `move` ép chuyển sở hữu biến môi trường vào struct closure.

Rust kiểm tra kiểu generic ngay tại định nghĩa (**definition-site checking**) dựa trên `where` bounds trước khi Monomorphization. Ở **Edition 2024**, kiểu trả về ẩn danh RPIT (`-> impl Trait`) mặc định bắt giữ toàn bộ tham số kiểu và lifetime trong phạm vi; để kiểm soát chính xác vòng đời được giữ lại, cú pháp **Precise Capturing `use<...>`** được chuẩn hóa:

```rust
use std::collections::HashMap;

// Precise Capturing `use<T>` (Edition 2024): iterator trả về chỉ giữ `T`, không mượn `'a` của `table`
fn filter_keys<'a, T>(
    table: &'a HashMap<String, u64>,
    candidates: Vec<T>,
    threshold: u64,
) -> impl Iterator<Item = T> + use<T>
where
    T: AsRef<str> + 'static,
{
    let passed: Vec<T> = candidates
        .into_iter()
        .filter(|k| table.get(k.as_ref()).copied().unwrap_or(0) >= threshold)
        .collect();
    passed.into_iter()
}

fn apply_pipeline<F>(data: &mut [i64], mut transform: F) -> i64
where
    F: FnMut(i64) -> i64,
{
    data.iter_mut().fold(0i64, |acc, slot| {
        *slot = transform(*slot);
        acc.saturating_add(*slot)
    })
}
```

:::concept Giải phẫu Cơ chế Suy diễn Kiểu Hindley-Milner & Bộ giải Trait của `rustc`
Trình biên dịch `rustc` (`rustc_hir_typeck`) vận hành biến thể **suy diễn kiểu hai chiều Hindley-Milner** kết hợp hợp nhất ràng buộc (unification):

1. **Inference Variables hai chiều**: Khi gặp `let mut v = Vec::new();`, trình biên dịch sinh biến kiểu `Vec<?0>` và chỉ chốt `?0 = u32` khi gặp `v.push(42u32)` ở phía sau, hợp nhất ngược về vị trí khai báo.
2. **Ranh giới chữ ký hàm**: Rust cố tình không suy diễn tham số và kiểu trả về ở chữ ký `fn` mức module. Điều này giúp kiểm tra kiểu cục bộ theo từng thân hàm, ngăn lỗi lan truyền xuyên tệp và cho phép song song hóa `typeck`.
3. **Trait Solver & Coherence (Orphan Rules)**: Mọi lời gọi generic chuyển thành mệnh đề nghĩa vụ (`Vec<u32>: IntoIterator`). Quy tắc Coherence đảm bảo mỗi cặp `(Trait, Type)` có tối đa một `impl` duy nhất toàn chương trình (bảo vệ bởi Orphan Rule). Giai đoạn 2025–2026, `rustc` chuyển dần sang **next-gen trait solver** (coinductive reasoning) xử lý nhất quán GATs và chuẩn hóa kiểu liên kết đệ quy.
4. **Definition-site Checking**: Mọi ràng buộc trong thân hàm generic được chứng minh ở HIR/THIR trước pha Monomorphization trên MIR — loại bỏ hoàn toàn lớp lỗi template instantiation khó đọc kiểu C++.
:::
