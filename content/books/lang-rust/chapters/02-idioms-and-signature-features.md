# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Bản sắc cốt lõi của Rust nằm ở việc mã hóa các quy tắc quản lý tài nguyên và đồng bộ hóa thành các định lý kiểm chứng tại thời điểm biên dịch. Chương này giải phẫu bốn trụ cột kiến trúc tạo nên phong cách lập trình Rust chuẩn mực: hệ kiểu affine (Ownership & Drop Check), Borrow Checker (NLL/Polonius), hệ Trait (Monomorphization vs `dyn Trait`, GATs, Typestate), và trừu tượng hóa chi phí bằng không (Iterators & Macros).

## 1. Hệ Kiểu Affine: Ownership, Move Semantics & Drop Check

Rust dùng **Affine Type System** (mỗi giá trị được dùng tối đa một lần):
- **Move mặc định**: Gán `let b = a;` với kiểu không cài `Copy` chỉ thực hiện sao chép từng byte nông (bitwise shallow copy — thường bị tối ưu hóa thành 0 lệnh máy bởi NRVO/LLVM) và vô hiệu hóa tĩnh biến `a` trên đồ thị luồng điều khiển (CFG). Không có move constructor tùy biến như C++.
- **`Copy` vs `Clone`**: `Copy` là marker trait loại trừ lẫn nhau với `Drop`, chỉ áp dụng cho kiểu thuần sao chép bit (`i32`, `&T`, `[u8; 16]`). `Clone` luôn gọi tường minh để làm rõ chi phí cấp phát Heap (`String`/`Vec`) hoặc tăng bộ đếm nguyên tử (`Arc`).
- **RAII xác định & Drop Check (`dropck`)**: Giá trị bị hủy theo thứ tự LIFO chính xác qua `Drop::drop(&mut self)`. Khi một kiểu generic `Wrapper<'a, T>` cài `Drop`, trình biên dịch áp quy tắc **Drop Check**: mọi tham chiếu bên trong `T` phải *sống lâu hơn tuyệt đối* (`strictly outlive`) chính `Wrapper` nhằm ngăn hàm `drop` giải tham chiếu vùng nhớ đã hủy. Cấu trúc tầng thấp như `Vec<T>` hay `Box<T>` dùng `PhantomData<T>` để khai báo quyền sở hữu logic và phương sai (**variance**: covariant cho `&'a T` và `Box<T>`, invariant cho `&'a mut T` và `UnsafeCell<T>`, contravariant cho tham số `fn(T)`).

## 2. Borrowing, Lifetimes & Lộ trình NLL → Polonius

Rust triệt tiêu Data Race và Iterator Invalidation bằng bất biến **Aliasing XOR Mutability**: tại cùng một điểm thực thi, một vùng nhớ chỉ có thể có nhiều tham chiếu chỉ đọc `&T` **hoặc** duy nhất một tham chiếu khả biến `&mut T`.

Mọi tham chiếu mang tham số vòng đời `'a`. **Lifetime Elision Rules** tự suy diễn cho chữ ký phổ biến, còn quan hệ phức tạp hoặc Higher-Rank Trait Bounds (`for<'a> Fn(&'a str) -> &'a str`) yêu cầu chú thích tường minh. Từ Rust 2018, vòng đời mượn không còn khớp cứng khối `{}` mà theo **NLL (Non-Lexical Lifetimes)** — chấm dứt ngay tại điểm sử dụng cuối cùng (last use) trên CFG. Tuy nhiên, NLL vẫn thất bại khi trả về tham chiếu khả biến có điều kiện (Problem Case #3) — giới hạn đang được tháo gỡ bởi bộ kiểm tra thế hệ mới **Polonius**.

```rust
use std::collections::HashMap;
use std::marker::PhantomData;

// Typestate Pattern: mã hóa máy trạng thái tại compile-time bằng ZST (0 byte)
struct Unauthenticated;
struct Authenticated;

struct Session<State> {
    socket_fd: i32,
    user_id: Option<u64>,
    _state: PhantomData<State>,
}

impl Session<Unauthenticated> {
    fn connect(fd: i32) -> Self {
        Self { socket_fd: fd, user_id: None, _state: PhantomData }
    }

    // Consume `self` -> không thể tái sử dụng trạng thái chưa xác thực
    fn authenticate(self, uid: u64) -> Session<Authenticated> {
        Session { socket_fd: self.socket_fd, user_id: Some(uid), _state: PhantomData }
    }
}

impl Session<Authenticated> {
    fn execute_query(&self, sql: &str) -> usize {
        let _ = (self.socket_fd, self.user_id);
        sql.len()
    }
}

// Entry API giải quyết gọn NLL Problem Case #3 trong một lần mượn duy nhất
fn get_or_insert_default<'a>(map: &'a mut HashMap<String, Vec<u8>>, key: String) -> &'a mut Vec<u8> {
    map.entry(key).or_insert_with(Vec::new)
}
```

## 3. Hệ Trait: Đa hình Tĩnh, Đa hình Động, GATs & Trait Upcasting

Hệ Trait thống nhất đa hình tĩnh và đa hình động trong cùng một cơ chế:
1. **Static Dispatch (Monomorphization)**: Dùng `T: Handler` hoặc `impl Handler`. Trình biên dịch sinh mã chuyên biệt cho từng kiểu cụ thể, cho phép LLVM nội tuyến hoàn toàn nhưng đánh đổi bằng thời gian build và phình kích thước nhị phân (code bloat).
2. **Dynamic Dispatch (Trait Objects)**: Dùng `&dyn Handler` hoặc `Box<dyn Handler>`, chỉ giữ một bản sao mã hàm và điều phối qua fat pointer `(data_ptr, vtable_ptr)`. Trait phải thỏa điều kiện **dyn-compatibility** (không có phương thức generic trả về `Self`, không đòi `Self: Sized` trên phương thức động). Từ Rust 1.86 (2025), **Trait Upcasting** (`&dyn SubTrait` → `&dyn SuperTrait`) ổn định hoàn toàn nhờ con trỏ super-vtable.

Ba công cụ thiết kế API thư viện không cấp phát thừa:
- **Associated Types vs Generic Parameters**: Dùng `type Item;` khi mỗi kiểu chỉ có một ánh xạ hợp lý (`Iterator::Item`); dùng `trait From<T>` khi cần đa cài đặt.
- **GATs (Generic Associated Types)**: Cho phép kiểu liên kết mang tham số lifetime (`type Item<'a> where Self: 'a;`), nền tảng cho **Lending Iterators** mượn trực tiếp bộ đệm tái sử dụng nội bộ mà không sao chép.
- **RPITIT (`impl Trait` trong Trait)**: Cho phép phương thức trait trả kiểu ẩn danh (hạ bậc thành GAT ẩn danh), kết hợp với Precise Capturing `use<...>` của Edition 2024.

```rust
trait LendingIterator {
    type Item<'a> where Self: 'a;
    fn next<'a>(&'a mut self) -> Option<Self::Item<'a>>;
}

struct WindowReader<'buf> {
    data: &'buf [u8],
    window: usize,
    pos: usize,
}

impl<'buf> LendingIterator for WindowReader<'buf> {
    type Item<'a> = &'a [u8] where Self: 'a;

    fn next<'a>(&'a mut self) -> Option<Self::Item<'a>> {
        if self.pos + self.window > self.data.len() {
            return None;
        }
        let slice = &self.data[self.pos..self.pos + self.window];
        self.pos += 1;
        Some(slice)
    }
}

// Trait Upcasting (ổn định từ Rust 1.86)
trait Auditable { fn audit_id(&self) -> u64; }
trait Transactional: Auditable { fn commit(&mut self) -> bool; }

fn log_any(item: &dyn Auditable) -> u64 { item.audit_id() }

fn process_tx(tx: &mut dyn Transactional) -> u64 {
    let _ = tx.commit();
    log_any(tx) // Upcast trực tiếp `&mut dyn Transactional` -> `&dyn Auditable`
}
```

## 4. Zero-Cost Iterators, Newtype & Hệ thống Macro

**Chuỗi Iterator lười** (`.iter().filter(...).map(...).zip(...).fold(...)`) không cấp phát mảng trung gian mà xếp chồng struct nhỏ trên Stack, được LLVM hợp nhất thành một vòng lặp duy nhất. Vì `slice::Iter` duyệt bằng cặp con trỏ đã xác minh biên một lần, iterator thường **nhanh hơn vòng lặp chỉ số `for i in 0..len`** nhờ loại bỏ bounds check lặp lại và kích hoạt SIMD auto-vectorization. Edition 2024 cũng dành sẵn từ khóa **`gen`** chuẩn bị cho cú pháp generator `gen { yield x; }`.

Về thiết kế kiểu và sinh mã:
- **Newtype Pattern** (`struct UserId(u64);`) kết hợp `#[repr(transparent)]`, `AsRef<T>`, `Borrow<T>` (cho phép `HashMap<String, V>::get("key")` tra cứu bằng `&str` không cấp phát) và `Deref` (chỉ dành cho smart pointer, tránh giả lập kế thừa OOP).
- **Macro Khai báo (`macro_rules!`)**: Khớp cây TokenTree có tính **vệ sinh (hygienic)** cho biến cục bộ.
- **Procedural Macros** (`derive`, attribute, function-like): Mã Rust biên dịch thành thư viện động chạy trong `rustc`, biến đổi `TokenStream` trước pha typecheck (nền tảng của `serde`, `thiserror`, `tokio::main`).

```rust
macro_rules! define_typed_id {
    ($vis:vis struct $name:ident($inner:ty);) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
        #[repr(transparent)]
        $vis struct $name($inner);

        impl $name {
            #[inline] $vis const fn new(raw: $inner) -> Self { Self(raw) }
            #[inline] $vis const fn get(self) -> $inner { self.0 }
        }
    };
}

define_typed_id!(pub struct AccountId(u64););

// Iterator fusion: LLVM tối ưu thành 1 vòng lặp SIMD không bounds-check từng phần tử
fn weighted_dot_product(lhs: &[f64], rhs: &[f64], scale: f64) -> f64 {
    lhs.iter().zip(rhs.iter()).map(|(&a, &b)| (a * b) * scale).sum()
}
```

:::concept Giải phẫu Borrow Checker trên MIR: Lexical Lifetimes → NLL → Polonius
Borrow Checking vận hành trên **MIR (Mid-level IR)** dạng đồ thị luồng điều khiển (CFG) gồm các Basic Blocks thay vì AST. Ba thế hệ tiến hóa nhằm giảm từ chối sai (false positives) mà vẫn giữ chặt chứng minh an toàn bộ nhớ:

1. **Lexical Lifetimes (Rust 2015)**: Mỗi lifetime `'a` gắn cứng với phạm vi ngoặc nhọn `{ ... }`. Tham chiếu tạo ở đầu khối khóa biến gốc tới tận cuối khối dù không còn được đọc.
2. **Non-Lexical Lifetimes / NLL (Rust 2018+)**: Định nghĩa lifetime là **tập các điểm CFG** nơi tham chiếu còn sống (liveness analysis), kết hợp **Two-Phase Borrows** cho phép `vec.push(vec.len())` bằng cách tách giai đoạn đặt chỗ (`reservation`, vẫn đọc được) khỏi kích hoạt (`activation`, khóa độc quyền lúc gọi `push`).
   *Điểm mù của NLL*: NLL giải hệ ràng buộc `'a: 'b` **không nhạy vị trí (location-insensitive)** — nếu `'a` phải sống tới `return` ở nhánh `if`, NLL ép `'a` sống trên cả nhánh `else` không trả về tham chiếu đó (NLL Problem Case #3).
3. **Polonius (tích hợp dần vào `rustc` 2025–2026)**: Thay lifetime bằng **Origin** (tập các khoản vay — loans — mà tham chiếu có thể trỏ tới tại *từng điểm cụ thể* trên CFG). Nhờ lan truyền quan hệ bao hàm nhạy vị trí (location-sensitive) theo từng cạnh CFG, Polonius chứng minh được nhánh `else` không dẫn khoản vay ra `return`, giải phóng ngay mượn cũ để cho phép mượn khả biến mới mà vẫn đảm bảo 100% không có aliasing UB.
:::
