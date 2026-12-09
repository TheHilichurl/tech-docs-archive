# Chương 0: Cẩm nang Cú pháp Thực tế Rust — Từ Số 0 đến Tự viết Chương trình

Rust (**Edition 2024**, `rustc 1.85+`) cho hiệu năng ngang C/C++ đồng thời chặn lỗi bộ nhớ ngay lúc biên dịch. Nếu mới học hoặc chuyển từ Python, JavaScript, Java hay Go sang, bạn không cần đọc ngay chi tiết nội bộ trình biên dịch ở Chương 1–6.

Chương 0 này giúp bạn nắm **từng từ khóa, từng dấu câu làm gì** qua các ví dụ chạy được ngay để tự viết chương trình hoàn chỉnh.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Bạn có 2 cách chạy code Rust:

- **Chạy nhanh 1 tệp (`rustc`)**: Lưu code vào `main.rs` rồi chạy lệnh:

```bash
rustc main.rs
./main        # Linux/macOS (Windows dùng .\main.exe)
```

- **Chuẩn dự án (`cargo`)**: `cargo` quản lý biên dịch và thư viện cho mọi dự án thực tế:

```bash
cargo new hello_rust
cd hello_rust
cargo run
```

`cargo new` tạo `Cargo.toml` (cấu hình tên gói, `edition = "2024"`, thư viện) và `src/main.rs` (điểm chạy chính). Lệnh `cargo run` tự biên dịch và thực thi chương trình.

### Giải mã từng dòng trong chương trình đầu tiên

```rust
// Comment 1 dòng: trình biên dịch bỏ qua phần sau dấu `//`

/*
 * Comment nhiều dòng:
 * dùng cho ghi chú dài hoặc tạm khóa nhiều lệnh.
 */

use std::io::{self, Write}; // Nạp thư viện nhập/xuất chuẩn và trait `Write` cho `.flush()`

/// Comment tài liệu (`///`): mô tả hàm hoặc kiểu dữ liệu.
fn main() {
    println!("Xin chào! Chào mừng bạn đến với Rust.");

    // `print!` in chữ nhưng không tự xuống dòng
    print!("Nhập tên của bạn: ");
    io::stdout().flush().expect("Không thể đẩy chữ ra màn hình");

    // `mut` cho phép ghi dữ liệu vào biến `name`
    let mut name = String::new();
    io::stdin()
        .read_line(&mut name) // Mượn biến `name` để ghi dòng người dùng gõ
        .expect("Đọc dữ liệu từ bàn phím thất bại");

    // `.trim()` xóa ký tự xuống dòng `\n` hoặc `\r\n` ở cuối chuỗi
    let name = name.trim();
    let year = 2026;

    // Chèn trực tiếp tên biến cục bộ vào trong `{...}`
    println!("Rất vui được gặp {name}! Chúc bạn học tốt Rust năm {year}.");
}
```

Ý nghĩa các ký hiệu cốt lõi:

- `fn main() { ... }`: `fn` khai báo hàm; `main` là điểm bắt đầu chương trình. `()` chứa tham số, `{}` bọc thân hàm.
- `;`: Kết thúc câu lệnh (bắt buộc giữa các lệnh).
- `!` trong `println!`: Đánh dấu **macro** (cho phép nhận số lượng tham số linh hoạt).
- **In dữ liệu**: `println!` (in + xuống dòng), `print!` (không xuống dòng, cần `flush()` nếu in lời nhắc nhập), `eprintln!` (in ra luồng lỗi `stderr`).
- **Định dạng `{...}`**: `{name}` chèn biến cục bộ, `{:?}` in gỡ lỗi (*Debug*), `{:.2}` làm tròn 2 chữ số lẻ.
- `.expect("...")`: `read_line` trả về kết quả có thể lỗi; Rust ép xử lý tường minh thay vì bỏ qua âm thầm.

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Khác với Python/JS/C, **biến Rust mặc định bất biến (chỉ đọc)**:

- `let x = 10;`: Không gán lại giá trị mới được.
- `let mut x = 10;`: Thêm `mut` (*mutable*) để sửa giá trị (giữ nguyên kiểu).
- **Shadowing**: Khai báo lại cùng tên (`let x = x + 1;` hoặc đổi sang kiểu khác `let age: u8 = age.parse()...;`) giúp che biến cũ mà không cần nghĩ nhiều tên tạm.
- `const MAX: i32 = 100;`: Hằng số cố định lúc biên dịch, **bắt buộc** ghi rõ kiểu và đặt tên `UPPER_SNAKE_CASE`.

### Các kiểu dữ liệu thường dùng

- **Số nguyên**: Có dấu `i8..i128` (mặc định `i32`), không dấu `u8..u128`, chỉ số/kích thước `usize`. Viết `1_000_000` cho dễ đọc.
- **Số thực**: `f64` (mặc định) và `f32`.
- **Logic & Ký tự**: `bool` (`true`/`false`); `char` đặt trong **nháy đơn** (`'A'`, `'🦀'`, đúng 1 ký tự Unicode).
- **Chuỗi**: `&str` (chuỗi chữ cố định trong `"..."`, chỉ đọc) và `String` (chuỗi sở hữu, thêm/sửa được: `String::from("...")` hoặc `"abc".to_string()`).
- **Không có `null`**: Thay bằng `Option<T>` với 2 trạng thái `Some(gia_tri)` hoặc `None`, loại bỏ hoàn toàn lỗi null bất ngờ.
- **Ép kiểu tường minh**: Rust cấm tự trộn `i32` với `f64`/`i64`. Dùng `as` (`count as f64`) để đổi kiểu số, và `.parse()` để chuyển chuỗi sang số.

```rust
const MAX_SCORE: i32 = 100; // Hằng số bắt buộc ghi rõ kiểu

fn main() {
    let user_name = "Minh"; // Kiểu &str
    let mut attempts = 1;   // Khả biến nhờ `mut`
    attempts += 1;

    // Shadowing: biến đổi từ chuỗi sang số nguyên u8
    let age = "24";
    let age: u8 = age.parse().expect("Tuổi phải là số 0..255");

    let balance: i64 = 1_500_000;
    let discount_rate: f64 = 0.15;
    let is_member: bool = true;
    let grade: char = 'A';

    let mut note = String::from("Khách hàng: ");
    note.push_str(user_name);

    // Ép kiểu số tường minh bằng `as`
    let discount = balance as f64 * discount_rate;

    // `Option<T>` thay thế `null`
    let coupon: Option<&str> = Some("RUST2026");
    let bonus: Option<i32> = None;

    println!("{note} | Tuổi: {age} | Hạng: {grade} | Thành viên: {is_member}");
    println!("Điểm tối đa: {} | Số lần thử: {attempts}", MAX_SCORE);
    println!("Tiền giảm: {discount:.0} đồng");
    println!("Mã giảm giá: {:?}, Thưởng thêm: {:?}", coupon, bonus);
}
```

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

- **Toán tử**: `+`, `-`, `*`, `/`, `%`. Chú ý: chia hai số nguyên luôn lấy phần nguyên (`7 / 2 == 3`). Rust không có `++`/`--`, hãy viết `x += 1;`. So sánh gồm `==`, `!=`, `<`, `<=`, `>`, `>=`; logic gồm `&&`, `||`, `!`.
- **`if / else if / else`**: Không cần ngoặc `(...)` quanh điều kiện, điều kiện bắt buộc là `bool`. Đặc biệt, `if` là **biểu thức**, có thể gán thẳng kết quả vào biến.
- **`match`**: Mạnh hơn `switch`: bắt buộc phủ **vét cạn** mọi giá trị, không cần `break`, hỗ trợ gộp (`301 | 302`), dải (`400..=499`) và nhánh mặc định `_`.
- **`if let`**: Mở nhanh một nhánh cần quan tâm của `Option` hoặc `Result`.
- **Chọn vòng lặp**:
  - `for x in ...`: Dùng cho **90% trường hợp** (duyệt danh sách hoặc dải `1..5` / `1..=5`), không sợ sai chỉ số.
  - `while cond`: Lặp khi chưa biết trước số lần và còn phụ thuộc điều kiện.
  - `loop`: Lặp vô tận chủ đích, thoát bằng `break` (hoặc `break gia_tri;` để trả kết quả), bỏ lượt bằng `continue`.

```rust
fn main() {
    let total_tasks = 7;
    let workers = 2;
    println!("Chia nguyên: {}", total_tasks / workers);
    println!("Chia thực: {:.1}", total_tasks as f64 / workers as f64);

    // `if / else` trả về giá trị gán thẳng cho `rank`
    let score = 82;
    let rank = if score >= 85 {
        "Xuất sắc"
    } else if score >= 65 {
        "Đạt"
    } else {
        "Cần cố gắng"
    };
    println!("Điểm {score} -> Xếp loại: {rank}");

    // `match` vét cạn
    let status_code = 404;
    let message = match status_code {
        200 => "Thành công",
        301 | 302 => "Chuyển hướng",
        400..=499 => "Lỗi phía người dùng",
        _ => "Lỗi hệ thống khác",
    };
    println!("HTTP {status_code}: {message}");

    let maybe_port: Option<u16> = Some(8080);
    if let Some(port) = maybe_port {
        println!("Đang mở cổng {port}");
    }

    print!("Đếm bằng for: ");
    for i in 1..=5 {
        if i == 3 {
            continue;
        }
        print!("{i} ");
    }
    println!();

    let mut countdown = 3;
    while countdown > 0 {
        println!("Đếm ngược while: {countdown}");
        countdown -= 1;
    }

    let mut attempt = 0;
    let found = loop {
        attempt += 1;
        if attempt == 2 {
            break attempt * 10; // Thoát `loop` và trả về 20
        }
    };
    println!("Kết quả từ loop: {found}");
}
```

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hàm dùng `fn` và đặt tên `snake_case`. Mọi tham số và kiểu trả về đều phải ghi rõ kiểu (`fn ten(a: i32) -> i32`); nếu không trả gì thì bỏ phần `-> ...`.

1. **Giá trị trả về**: Biểu thức cuối khối **không có dấu `;`** chính là giá trị trả về. Dùng `return` khi cần thoát sớm giữa hàm.
2. **Mượn vs Chuyển quyền**:
   - Chỉ đọc dữ liệu: nhận `&str` hoặc `&[T]` để bên ngoài vẫn dùng tiếp biến gốc.
   - Cần sửa dữ liệu gốc: nhận `&mut Vec<T>` (truyền `&mut bien`).
   - Nhận thẳng `s: String` (không `&`) sẽ lấy mất quyền sở hữu biến đó.
3. **Không có tham số mặc định**: Giả lập bằng `Option<T>` kết hợp `.unwrap_or(...)`, hoặc tách tên hàm riêng.
4. **Closure (Lambda)**: Cú pháp `|x| bieu_thuc`, đọc được biến xung quanh, hay dùng với `.filter()` và `.map()`.

```rust
fn calc_total(price: f64, qty: u32, discount_pct: Option<f64>) -> f64 {
    let pct = discount_pct.unwrap_or(0.0); // Giả lập tham số mặc định = 0.0
    let subtotal = price * qty as f64;
    subtotal * (1.0 - pct / 100.0) // Không có `;` -> tự trả về
}

fn add_bonus(scores: &mut Vec<i32>, bonus: i32) {
    for score in scores.iter_mut() {
        *score += bonus; // `*score` cập nhật giá trị tại ô nhớ đang mượn
    }
}

fn min_max(nums: &[i32]) -> Option<(i32, i32)> {
    if nums.is_empty() {
        return None;
    }
    let (mut low, mut high) = (nums[0], nums[0]);
    for &n in nums {
        if n < low { low = n; }
        if n > high { high = n; }
    }
    Some((low, high))
}

fn main() {
    let normal = calc_total(50_000.0, 3, None);
    let discounted = calc_total(50_000.0, 3, Some(10.0));
    println!("Giá thường: {normal:.0} | Giá giảm 10%: {discounted:.0}");

    let mut scores = vec![70, 85, 90];
    add_bonus(&mut scores, 5);
    println!("Điểm sau cộng: {:?}", scores);

    if let Some((min_v, max_v)) = min_max(&scores) {
        println!("Thấp nhất: {min_v}, Cao nhất: {max_v}");
    }

    let factor = 2;
    let doubled: Vec<i32> = scores
        .iter()
        .copied()
        .filter(|s| *s >= 80)
        .map(|s| s * factor)
        .collect();
    println!("Điểm >= 80 sau nhân đôi: {:?}", doubled);
}
```

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

- **Tuple `(a, b, c)`**: Gom nhanh nhiều kiểu khác nhau; truy cập bằng `t.0`, `t.1` hoặc giải nén `let (x, y, z) = t;`.
- **Array `[T; N]` vs Vector `Vec<T>`**: Mảng cố định ít dùng hơn `Vec<T>` (danh sách co giãn, tạo bằng `vec![...]`). Đọc an toàn bằng `.get(i)` (trả `Option`) thay vì `v[i]` để tránh panic khi vượt chỉ số.
- **`HashMap<K, V>`**: Bảng key-value trong `std::collections::HashMap`. Mẫu `.entry(k).or_insert(0)` rất tiện để đếm hoặc cộng dồn.
- **`HashSet<T>`**: Tập giá trị duy nhất, kiểm tra nhanh bằng `.contains(...)`.
- **Xử lý chuỗi (`String` & `&str`)**: `format!(...)`, `.trim()`, `.split(',')`, `.join(" | ")`, `.contains(...)`, `.replace(a, b)`, `.to_lowercase()`, `.to_uppercase()`. Lưu ý không viết `s[0]` trên chuỗi UTF-8; dùng `s.chars().nth(0)` hoặc `for ch in s.chars()`.

```rust
use std::collections::{HashMap, HashSet};

fn main() {
    let point: (i32, i32, &str) = (10, 25, "Kho A");
    let (x, y, label) = point;
    println!("Tọa độ {label}: ({x}, {y})");

    // `Vec<T>`: Tạo, Đọc, Cập nhật, Xóa
    let mut tasks = vec!["Thiết kế", "Viết code"];
    tasks.push("Kiểm thử");
    tasks[1] = "Lập trình";
    if let Some(second) = tasks.get(1) {
        println!("Việc thứ 2: {second}");
    }
    tasks.remove(0);
    println!("Việc còn lại: {:?}", tasks);

    // `HashMap<K, V>`: CRUD & cộng dồn với `.entry()`
    let mut stock: HashMap<&str, i32> = HashMap::new();
    stock.insert("Bàn phím", 12);
    stock.insert("Chuột", 20);
    *stock.entry("Bàn phím").or_insert(0) += 3;
    *stock.entry("Màn hình").or_insert(0) += 5;
    println!("Số lượng Bàn phím: {:?}", stock.get("Bàn phím"));
    stock.remove("Chuột");

    // `HashSet<T>`: bỏ trùng tự động
    let mut tags = HashSet::new();
    tags.insert("rust");
    tags.insert("cli");
    tags.insert("rust");
    println!("Có 'rust'? {} | Tổng tag: {}", tags.contains("rust"), tags.len());

    // Chuỗi: cắt trắng, tách, nối, thay thế & đổi hoa
    let raw = "  táo, cam, chanh , táo  ";
    let items: Vec<&str> = raw.trim().split(',').map(|s| s.trim()).collect();
    let updated = items.join(" | ").replace("chanh", "bưởi").to_uppercase();
    println!("Chuỗi sau xử lý: {updated} | Chứa BƯỞI: {}", updated.contains("BƯỞI"));
}
```

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

### Tổ chức mã với `struct`, `enum`, `impl`, `mod`

Rust không có `class`, thay vào đó tách rõ dữ liệu và hành vi:

- **`struct`** chứa trường dữ liệu; **`enum`** liệt kê trạng thái rời rạc (có thể đính kèm dữ liệu riêng).
- **`impl Ten { ... }`** gắn hàm tạo `new(...)` và phương thức (`&self` / `&mut self`).
- **`#[derive(Debug, Clone)]`** tự sinh in `{:?}` và `.clone()`.
- **`mod` / `use` / `pub`**: Nhóm mã theo module (trong tệp hoặc tách `src/ten_mod.rs`). Mặc định mọi mục đều riêng tư; cần gắn `pub` để xuất ra ngoài. Cài crate ngoài bằng `cargo add ten_crate`.

### Xử lý lỗi bằng `Result<T, E>` & toán tử `?`

Thay cho `try/catch`, hàm có thể lỗi trả về `Result<T, E>` (`Ok(v)` hoặc `Err(e)`):

- Toán tử `?`: Nếu `Ok(v)` thì lấy `v` chạy tiếp; nếu `Err(e)` thì trả ngay `Err(e)` ra khỏi hàm hiện tại.
- Dùng `match`, `if let` hoặc `.unwrap_or(mac_dinh)` để xử lý an toàn; tránh lạm dụng `.unwrap()` vì sẽ làm crash chương trình khi gặp lỗi.

```rust
mod billing {
    #[derive(Debug, Clone)]
    pub enum Status {
        Paid,
        Pending(u32), // Kèm số ngày hạn thanh toán
    }

    #[derive(Debug)]
    pub struct Invoice {
        pub id: String,
        amount: f64, // Riêng tư trong module `billing`
        pub status: Status,
    }

    impl Invoice {
        pub fn new(id: &str, amount: f64) -> Result<Self, String> {
            if amount <= 0.0 {
                return Err(format!("Số tiền hóa đơn '{id}' phải > 0"));
            }
            Ok(Self { id: id.to_string(), amount, status: Status::Pending(7) })
        }

        pub fn total_with_vat(&self, vat_rate: f64) -> f64 {
            self.amount * (1.0 + vat_rate)
        }
    }
}

use billing::{Invoice, Status};

fn create_summary(id: &str, raw_amount: &str) -> Result<String, String> {
    let amount: f64 = raw_amount
        .trim()
        .parse()
        .map_err(|_| format!("'{raw_amount}' không phải số hợp lệ"))?;

    let mut inv = Invoice::new(id, amount)?;
    if amount >= 100_000.0 {
        inv.status = Status::Paid;
    }

    Ok(format!("Hóa đơn {} ({:?}): {:.0}đ", inv.id, inv.status, inv.total_with_vat(0.1)))
}

fn main() {
    for (id, amt) in [("HD01", "200000"), ("HD02", "50000"), ("HD03", "-50"), ("HD04", "abc")] {
        match create_summary(id, amt) {
            Ok(msg) => println!("[OK] {msg}"),
            Err(err) => eprintln!("[LỖI] {err}"),
        }
    }
}
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Thêm nhầm `;` ở dòng cuối hàm trả giá trị**: Làm hàm trả về `()` thay vì kết quả. **Sửa**: Bỏ `;` ở biểu thức cuối của hàm hoặc `if/else`.
2. **Dùng lại `String`/`Vec` sau khi truyền thẳng vào hàm**: Quyền sở hữu đã chuyển vào hàm (*move*). **Sửa**: Đổi tham số thành mượn đọc `&str` / `&[T]`.
3. **Quên `mut` khi sửa biến hoặc `.push()`/`:insert()`**: **Sửa**: Khai báo `let mut` và truyền `&mut`.
4. **Nhầm `'abc'` với `"abc"`**: Nháy đơn chỉ dành cho 1 `char`; chuỗi luôn dùng nháy kép.
5. **Chia 2 số nguyên (`5 / 2 == 2`) hoặc cộng `i32 + f64`**: **Sửa**: Ép tường minh bằng `as f64`.
6. **Lạm dụng `.unwrap()` trên input người dùng**: **Sửa**: Dùng `match`, `if let`, `.unwrap_or(...)` hoặc `?`.
:::

### Bài tập tổng hợp hoàn chỉnh: Bộ phân tích nhật ký chi tiêu

Chương trình tự chạy hoàn chỉnh (39 dòng) kết hợp hằng số, `struct`, hàm kiểm lỗi `Result` + `?`, vòng lặp, `HashMap` `.entry()`, xử lý dòng hỏng và xuất báo cáo căn lề:

```rust
use std::collections::HashMap;
const CURRENCY: &str = "VND";

struct Expense {
    category: String,
    amount: f64,
}

fn parse_expense(line: &str) -> Result<Expense, String> {
    let (cat, raw_amt) = line.split_once(':')
        .ok_or_else(|| format!("Thiếu dấu ':' ở '{line}'"))?;
    let category = cat.trim();
    if category.is_empty() { return Err("Danh mục trống".to_string()); }
    let amount: f64 = raw_amt.trim().parse()
        .map_err(|_| format!("Số tiền sai: '{raw_amt}'"))?;
    if amount <= 0.0 { return Err(format!("Số tiền phải > 0: {amount}")); }
    Ok(Expense { category: category.to_string(), amount })
}

fn main() {
    let logs = ["Ăn uống: 45000", "Di chuyển: 25000", "Ăn uống: 30000", "Lỗi", "Cà phê: abc"];
    let mut totals: HashMap<String, f64> = HashMap::new();
    let (mut count, mut grand_total) = (0usize, 0.0);
    for line in logs {
        match parse_expense(line) {
            Ok(exp) => {
                *totals.entry(exp.category).or_insert(0.0) += exp.amount;
                count += 1;
                grand_total += exp.amount;
            }
            Err(err) => eprintln!("[BỎ QUA] {err}"),
        }
    }
    println!("\n=== BÁO CÁO CHI TIÊU ({count} giao dịch) ===");
    for (cat, sum) in &totals {
        println!("- {cat:<12}: {sum:>10.0} {}", CURRENCY);
    }
    println!("Tổng cộng    : {grand_total:>10.0} {}", CURRENCY);
}
```

Chép đoạn mã trên vào `src/main.rs` của một dự án Cargo và chạy `cargo run` để xem kết quả ngay.

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Bảng dưới đây tổng hợp nhanh cú pháp chuẩn **Rust Edition 2024** theo 14 nhóm tác vụ cốt lõi để bạn tra cứu tức thì khi viết mã.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi tạo & chạy / biên dịch (CLI) | `cargo new app && cd app && cargo run` · `rustc main.rs && ./main` | `cargo` tạo dự án chuẩn và tự biên dịch/chạy; `rustc` dịch nhanh một tệp đơn lẻ. |
| Chú thích mã nguồn (Comment) | `// Ghi chú 1 dòng` · `/* Nhiều dòng */` · `/// Doc comment` | `///` sinh tài liệu cho hàm/`struct` ngay bên dưới; `//!` mô tả toàn bộ tệp hoặc mô-đun. |
| Nhập thư viện & khai báo Mô-đun | `mod auth;` · `use std::collections::{HashMap, HashSet};` · `cargo add serde` | `mod` nạp tệp/khối con; `use` mở phạm vi tên; `cargo add` thêm crate ngoài vào `Cargo.toml`. |
| Tạo biến bất biến, khả biến & Shadowing | `let x = 10; let mut y = 20; let x = x.to_string();` | Mặc định bất biến (`let`); thêm `mut` để sửa; shadowing cho phép đặt lại tên và đổi kiểu. |
| Khai báo hằng số & biến tĩnh | `const MAX_CONN: usize = 64;` · `static APP: &str = "TechDocs";` | Bắt buộc ghi rõ kiểu; `const` được nội tuyến lúc biên dịch, viết tên theo chuẩn `UPPER_SNAKE_CASE`. |
| Kiểu cơ bản & ép kiểu tường minh | `let a: i64 = 1_000; let ok: bool = true;` · `let r = a as f64 / b as f64;` · `let n: i32 = s.trim().parse()?;` | Rust không tự ép kiểu khác loại; dùng `as` giữa các kiểu số và `.parse()` khi đổi từ chuỗi. |
| Chuỗi (`&str` vs `String`) & `Option` | `let s: &str = "hi"; let mut buf = String::from("Rust");` · `let opt: Option<i32> = Some(5);` | `&str` là lát cắt chỉ đọc; `String` sở hữu trên Heap; `Option<T>` (`Some`/`None`) thay thế `null`. |
| Nhập / Xuất (`I/O`) & định dạng | `println!("{x:.2} - {:?}", list);` · `io::stdin().read_line(&mut line)?;` | `println!` tự xuống dòng (`{:?}` in Debug); `print!` cần `.flush()` khi in lời nhắc nhập liệu. |
| Rẽ nhánh `if` / `else` (biểu thức) | `let tag = if ok { "OK" } else { "NO" };` · `if let Some(v) = opt { ... }` | Không dùng ngoặc `()` quanh điều kiện (`bool`); bỏ `;` ở biểu thức cuối để trả giá trị. |
| Khớp mẫu vét cạn (`match`) | `match code { 200 => "OK", 301 \| 302 => "Redir", 400..=499 => "Client", _ => "Err" }` | Phải phủ kín mọi trường hợp (dùng `_` cho phần còn lại); hỗ trợ gộp `\|` và dải `..=`. |
| Vòng lặp `for` theo dải & bộ sưu tập | `for i in 0..10 { ... }` · `for x in &items { ... }` · `for x in &mut items { *x += 1; }` | `0..10` chạy `0..9`, `0..=10` gồm cả `10`; `&items` mượn đọc mà không lấy mất quyền sở hữu. |
| Vòng lặp `while` & `loop` | `while cond { ... }` · `let res = loop { if done { break 42; } };` | `loop` lặp vô tận và có thể trả về giá trị bằng `break val;`; `continue` nhảy sang lượt kế. |
| Định nghĩa hàm & mượn tham số | `fn sum(nums: &[i32]) -> i32 { nums.iter().sum() }` · `fn bump(v: &mut Vec<i32>)` | Biểu thức cuối thiếu `;` là giá trị trả về; dùng `&[T]`/`&str` để đọc, `&mut` để sửa biến gốc. |
| Hàm ẩn danh (Closure) & Iterator | `let mul = \|x: i32\| x * k;` · `v.iter().copied().filter(\|x\| *x > 0).collect::<Vec<_>>()` | Closure viết trong `\|...\|` tự bắt biến xung quanh và xử lý chuỗi bước gọn trên Iterator. |
| Kiểu tự định nghĩa (`struct` & `enum`) | `#[derive(Debug)] struct User { name: String }` · `enum Status { Paid, Due(u32) }` | `struct` gom trường dữ liệu; `enum` biểu diễn nhiều biến thể có thể đính kèm dữ liệu riêng. |
| Phương thức (`impl`) & Giao diện (`trait`) | `impl User { fn new(n: &str) -> Self { Self { name: n.into() } } }` · `trait Draw { fn draw(&self); }` | `impl` gắn hàm tạo và phương thức (`&self`/`&mut self`); `trait` định nghĩa hành vi dùng chung. |
| Mảng cố định & Danh sách động (`Vec`) | `let arr = [1, 2, 3];` · `let mut v = vec![1, 2]; v.push(3); v.get(1)` | `v.get(i)` trả về `Option<&T>` an toàn hơn `v[i]` để tránh panic khi truy cập vượt chỉ số. |
| Từ điển (`HashMap`) & Tập hợp (`HashSet`) | `let mut m = HashMap::new(); *m.entry(k).or_insert(0) += 1;` · `let mut st = HashSet::new();` | `.entry(k).or_insert(0)` rất tiện để khởi tạo mặc định và đếm/cộng dồn giá trị theo khóa. |
| Xử lý lỗi `Result<T, E>` & toán tử `?` | `fn read_num(s: &str) -> Result<i32, ParseIntError> { Ok(s.trim().parse()?) }` | `?` lấy giá trị `Ok` hoặc trả ngay `Err` ra hàm gọi; dùng `match`/`unwrap_or` thay `.unwrap()`. |
| Dọn tài nguyên tự động (`Drop` / RAII) | `{ let f = File::open("a.txt")?; } // tự đóng khi rời khối` | Rust tự thu hồi bộ nhớ, tệp, khóa ngay khi biến hết phạm vi mà không cần Garbage Collector. |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Sau khi thành thạo Chương 0, các chương tiếp theo mở rộng chiều sâu kỹ thuật:
- **Chương 1**: Bảng kiểu đầy đủ (`NonZero`, `Cow`), pattern matching nâng cao (`@`, `let` chains Edition 2024), generics và suy diễn kiểu.
- **Chương 2**: Idioms Ownership/Borrowing, Typestate, Iterator không cấp phát và Trait Objects vs Monomorphization.
- **Chương 3**: Thiết kế hệ thống lỗi chuẩn, tổ chức Cargo Workspace nhiều gói và toolchain 2026.
- **Chương 4 & 5**: Bố cục bộ nhớ Stack/Heap, `async`/`Pin`/Tokio đa luồng và giao tiếp C ABI (FFI).
- **Chương 6**: Phản biện kỹ thuật về điểm yếu, thời gian biên dịch và bài toán đánh đổi năm 2026.
:::
