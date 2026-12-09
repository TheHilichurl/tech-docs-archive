# Chương 0: Cẩm nang Cú pháp Thực tế Mojo — Từ Số 0 đến Tự viết Chương trình

Mojo (thế hệ 24.x–25.x) kết hợp cú pháp gọn gàng gần giống Python với tốc độ biên dịch ra mã máy tương đương C++ hay Rust. Chương 0 giúp cả người mới hoàn toàn lẫn lập trình viên chuyển từ ngôn ngữ khác hiểu rõ **từng từ khóa, dấu câu dùng để làm gì** và tự gõ chạy được chương trình thực tế trước khi khám phá nội tại trình biên dịch ở Chương 1–6.

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Mọi tệp Mojo có đuôi `.mojo` (ví dụ `hello.mojo`). Khi chạy, hệ thống tìm hàm tên `main` để thực thi từ trên xuống dưới. Thay vì ngoặc nhọn `{ ... }` như C++/Java/JS, Mojo dùng **thụt lề 4 dấu cách** để gom khối lệnh.

Mở Terminal tại thư mục chứa tệp để chạy trực tiếp hoặc biên dịch thành tệp thực thi:

```bash
# Chạy ngay lập tức (nhanh gọn khi học và thử nghiệm)
mojo run hello.mojo

# Dùng pixi nếu dự án cài Mojo trong môi trường Pixi (chuẩn 2026)
pixi run mojo run hello.mojo

# Biên dịch thành chương trình độc lập rồi chạy
mojo build hello.mojo -o hello
./hello
```

Chương trình tối thiểu có ghi chú (`#`), chuỗi mô tả nhiều dòng (`"""..."""`), nhập từ bàn phím (`input`) và xuất kết quả (`print`):

```mojo
# Comment 1 dòng: máy bỏ qua, chỉ dùng để giải thích cho người đọc
"""
Chuỗi 3 dấu ngoặc kép dùng làm tài liệu mô tả nhiều dòng (docstring).
Mojo không có cú pháp comment /* ... */.
"""

fn main() raises:
    # input() in câu nhắc rồi chờ người dùng nhập 1 dòng và nhấn Enter
    var name = input("Nhập tên của bạn: ")
    var birth_text = input("Nhập năm sinh (vd: 2000): ")

    # .strip() xóa khoảng trắng 2 đầu; Int(...) đổi chuỗi thành số nguyên
    var clean_name = String(name.strip())
    var birth_year = Int(birth_text.strip())
    var age = 2026 - birth_year

    # print() in nhiều mục cách nhau bằng dấu cách và tự xuống dòng
    print("Xin chào,", clean_name, "| Năm 2026 bạn khoảng", age, "tuổi.")
    print("Định dạng gọn: {} ({} tuổi)".format(clean_name, age))
```

Giải thích nhanh từng ký hiệu:
- **`fn main() raises:`**: `fn` mở đầu hàm; `main` là điểm vào bắt buộc; `()` chứa tham số (đang trống); `raises` báo hàm này có thể gặp lỗi khi chạy (ví dụ `input()` gặp EOF hoặc `Int("abc")` không phải số); `:` mở thân hàm thụt lề bên dưới.
- **`var`**: Tạo biến lưu dữ liệu trong khi chạy.
- **`print(...)`**: In giá trị ra màn hình; hỗ trợ `sep="-"` để đổi dấu ngăn cách và `end=""` để giữ con trỏ trên cùng dòng.

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Mojo chỉ dùng hai từ khóa khai báo dữ liệu chính:
- **`var` (Biến đổi được)**: Bắt buộc trong `fn`. Có thể để Mojo tự đoán kiểu (`var qty = 3`) hoặc ghi rõ kiểu sau dấu `:` (`var qty: Int = 3`).
- **`alias` (Hằng số cố định)**: Dùng cho giá trị không đổi suốt chương trình (`alias VAT = 0.1`). Lưu ý: từ Mojo 24.1, **từ khóa `let` đã bị xóa hoàn toàn**, nên chỉ dùng `var` hoặc `alias`.

Các kiểu nền tảng thường dùng nhất:
- **`Int`**: Số nguyên âm/dương/0 (còn có `Int32`, `UInt8` khi cần cỡ cố định).
- **`Float64` / `Float32`**: Số thập phân (`3.14`, `-0.5`); mặc định ưu tiên `Float64`.
- **`Bool`**: Chỉ nhận `True` hoặc `False` (viết hoa chữ cái đầu).
- **`String`**: Chuỗi ký tự UTF-8 (`"Xin chào Mojo"`).
- **`Optional[T]` & `None`**: Gói giá trị "có thể có hoặc rỗng" an toàn thay cho `null`. Kiểm tra bằng `if opt:` hoặc lấy kèm giá trị dự phòng qua `.or_else(...)`.

Khi tính toán khác kiểu hoặc đọc số từ chuỗi, cần ép kiểu tường minh:

```mojo
from collections import Optional

alias APP_NAME = "MojoShop"
alias VAT_RATE: Float64 = 0.1

fn main() raises:
    var quantity = 3                     # Tự suy luận Int
    var unit_price: Float64 = 45000.0    # Khai báo rõ Float64
    var is_vip: Bool = True              # Chỉ nhận True hoặc False
    var customer: String = "Minh"

    quantity = 4                         # Biến var gán lại được

    # Optional[String]: an toàn khi chưa có mã giảm giá (None)
    var coupon: Optional[String] = None
    var applied_code = coupon.or_else("KHONG_CO")

    # Chuyển kiểu tường minh
    var bonus = Int("5000")              # Chuỗi -> Int (hoặc dùng atol)
    var discount_rate = atof("0.05")     # Chuỗi -> Float64
    var subtotal = Float64(quantity) * unit_price
    var total_vnd = Int(subtotal * (1.0 + VAT_RATE - discount_rate)) - bonus

    if coupon:
        print("Đang áp dụng:", coupon.value())
    else:
        print("Mã giảm giá:", applied_code)

    print(APP_NAME, "| Khách:", customer, "| VIP:", is_vip)
    print("Thanh toán (làm tròn nguyên):", total_vnd, "VND")
```

Lưu ý: `Int(3.9)` cắt phần thập phân thành `3` (không làm tròn lên `4`), còn `Int("abc")` hay `atof("xyz")` sẽ phát sinh lỗi khi chạy.

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

- **Số học**: `+`, `-`, `*`, `/` (chia ra số thực, `7 / 2` -> `3.5`), `//` (chia lấy nguyên, `7 // 2` -> `3`), `%` (chia dư), `**` (lũy thừa). Gán gộp: `+=`, `-=`, `*=`.
- **So sánh & Logic**: `==`, `!=`, `<`, `<=`, `>`, `>=` trả về `Bool`. Toán tử logic viết bằng chữ tiếng Anh thường: **`and`, `or`, `not`** (KHÔNG dùng `&&`, `||`, `!`).
- **Rẽ nhánh (`if / elif / else`)**: Chạy nhánh đầu tiên thỏa điều kiện; hoặc viết 1 dòng `a if cond else b`. Mojo 25.x **chưa có `switch` hay `match/case`**, nên mọi rẽ nhiều nhánh đều dùng chuỗi `if / elif / else`.
- **Chọn `for` hay `while`?**
  - Dùng **`for`** khi biết trước số lần (`for i in range(1, 6):`) hoặc duyệt tập hợp (`for x in list:`).
  - Dùng **`while`** khi lặp tới khi thỏa điều kiện dừng mà chưa biết trước số vòng.
  - Dùng `break` để thoát vòng lặp ngay lập tức và `continue` để nhảy sang vòng kế tiếp.

```mojo
from collections import List

fn main():
    var score: Float64 = 7.5
    var attendance: Int = 85

    if score >= 8.0 and attendance >= 80:
        print("Xếp loại: Giỏi")
    elif score >= 6.5 and not (attendance < 75):
        print("Xếp loại: Khá")
    else:
        print("Xếp loại: Cần cố gắng")

    var status = "Đạt" if score >= 5.0 else "Học lại"
    print("Trạng thái:", status)

    # for với range(): cộng các số lẻ từ 1 đến 9
    var odd_sum: Int = 0
    for n in range(1, 10):
        if n % 2 == 0:
            continue
        odd_sum += n
    print("Tổng số lẻ 1..9:", odd_sum)

    # for duyệt trực tiếp List
    var subjects = List[String]("Toán", "Lý", "Hóa")
    for sub in subjects:
        print("Môn:", sub)

    # while kèm điều kiện dừng bằng break
    var attempt: Int = 0
    while True:
        attempt += 1
        if attempt == 3:
            print("Đạt ngưỡng", attempt, "lần -> Dừng.")
            break
```

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Mojo tách hai từ khóa khai báo hàm:
- **`fn` (Chuẩn hằng ngày)**: Bắt buộc ghi rõ kiểu tham số và kiểu trả về `-> Kiểu`. Không tự cho phép lỗi trừ khi ghi `raises`, giúp bắt lỗi sai kiểu ngay khi biên dịch.
- **`def` (Linh hoạt kiểu Python)**: Cho phép bỏ qua kiểu tham số và ngầm mang `raises`. Nếu gọi hàm `def` từ trong `fn`, hàm `fn` đó cần gắn `raises` hoặc bọc `try / except`.

Quy tắc tham số cần nhớ:
1. **Giá trị mặc định**: Ghi cuối danh sách, ví dụ `discount: Float64 = 0.0`.
2. **Chỉ đọc (`read`) hay Sửa biến gốc (`mut`)**: Mặc định tham số trong `fn` chỉ đọc được (`read`). Thêm **`mut`** trước tên tham số nếu muốn hàm sửa trực tiếp biến gốc của bên gọi (không cần gõ `&` lúc gọi).
3. **Hàm lồng nhau (Closure) thay cho `lambda`**: Mojo chưa dùng `lambda` một dòng như Python; bạn viết hàm con `fn` đặt tên rõ ràng ngay bên trong hàm cha. Để truyền hàm con đó làm đối số cho hàm khác, đặt `@parameter` trên hàm con và khai báo `[op: fn (Int) capturing -> Int]` ở hàm nhận.

```mojo
from collections import List

fn calc_total(price: Int, qty: Int, discount: Float64 = 0.0) -> Int:
    var gross = Float64(price * qty)
    return Int(gross * (1.0 - discount))

# mut cho phép sửa trực tiếp danh sách points bên ngoài
fn add_bonus(mut scores: List[Int], bonus: Int):
    for i in range(len(scores)):
        scores[i] += bonus

fn apply_all[op: fn (Int) capturing -> Int](mut nums: List[Int]):
    for i in range(len(nums)):
        nums[i] = op(nums[i])

def quick_banner(title):
    print("---", title, "---")

fn main() raises:
    print("Giá gốc:", calc_total(50000, 3))
    print("Giảm 20%:", calc_total(50000, 3, 0.2))

    var points = List[Int](6, 7, 8)
    add_bonus(points, 2)
    print("Sau cộng 2:", points[0], points[1], points[2])

    var multiplier: Int = 10

    @parameter
    fn scale_up(x: Int) -> Int:
        return x * multiplier

    apply_all[scale_up](points)
    print("Sau nhân 10:", points[0], points[1], points[2])
    quick_banner("Xong phần hàm")
```

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Thư viện `collections` cung cấp bốn cấu trúc dùng thường xuyên nhất:
- **`List[T]`**: Danh sách động cùng một kiểu. Khởi tạo `List[String]("A", "B")` (hoặc `var a: List[String] = ["A", "B"]`). Hỗ trợ `.append(x)`, đọc/sửa `a[i]`, xóa cuối `.pop()`, đếm `len(a)`.
- **`Dict[K, V]`**: Bảng khóa–giá trị. Ghi `d[k] = v`, đọc an toàn bằng `d.get(k)` (trả về `Optional[V]`) kèm `.or_else(0)`, kiểm tra `k in d`, xóa `d.pop(k, 0)`, duyệt `for entry in d.items():` với `entry.key` và `entry.value`.
- **`Set[T]`**: Tập hợp không trùng. Thêm `.add(x)`, kiểm tra `x in s`, xóa `.discard(x)` (không lỗi nếu thiếu) hoặc `.remove(x)`.
- **`Tuple[T1, T2, ...]`**: Bộ cố định nhiều kiểu; giải nén nhanh bằng `var a, b, c = tup`.
- **Xử lý `String`**: `.strip()` (xóa khoảng trắng 2 đầu), `.split(",")` (tách chuỗi thành các đoạn; bọc `String(part.strip())` để thành `String`), `sep.join(list)` (nối danh sách), `.find("từ")` (vị trí hoặc `-1`), `"từ" in s`, `.replace(cũ, mới)`, `"{} - {}".format(a, b)`.

```mojo
from collections import Dict, List, Set

fn main():
    # List: Thêm, đọc, sửa, xóa
    var tasks = List[String]("Đọc bài", "Cài Pixi")
    tasks.append("Viết code")
    tasks[1] = "Cài Mojo"
    var finished = tasks.pop()
    print("Lấy ra:", finished, "| Còn lại:", len(tasks))

    # Dict: Tra cứu an toàn bằng Optional
    var menu = Dict[String, Int]()
    menu["Cà phê"] = 30000
    menu["Trà đào"] = 40000
    print("Giá Trà đào:", menu.get("Trà đào").or_else(0), "| Có Phở?", "Phở" in menu)
    for item in menu.items():
        print("  *", item.key, "->", item.value, "VND")

    # Set & Tuple
    var tags = Set[String]()
    tags.add("ai")
    tags.add("mojo")
    tags.add("ai")
    print("Tag duy nhất:", len(tags), "| Có 'mojo'?", "mojo" in tags)

    var order: Tuple[String, Int, Float64] = ("Bàn phím", 2, 0.85)
    var prod_name, qty, weight = order
    print("Đơn:", prod_name, "| SL:", qty, "| Nặng:", weight, "kg")

    # Chuỗi: strip, split, join, find, replace, format
    var raw = String("  cam , xoài , ổi  ")
    var cleaned = List[String]()
    for p in raw.strip().split(","):
        cleaned.append(String(p.strip()))

    var updated = String(" | ").join(cleaned).replace("ổi", "bưởi")
    print("Chuỗi sạch:", updated)
    print("Vị trí 'xoài':", updated.find("xoài"), "| Chứa 'cam'?", "cam" in updated)
    print("Tóm tắt: {} ({} mục)".format(updated, len(cleaned)))
```

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

- **`struct`**: Thay cho `class` của Python/Java, Mojo dùng `struct` gọn nhẹ. Gắn `@fieldwise_init` để tự tạo hàm khởi tạo theo các trường `var`, thêm `(Copyable, Movable)` nếu muốn đưa vào `List`/`Dict`, và viết phương thức nhận `self` bên trong.
- **`module` & `import`**: Mỗi tệp `.mojo` là một module. Nếu tách `Wallet` vào `wallet_lib.mojo`, ở `main.mojo` chỉ cần viết `from wallet_lib import Wallet, withdraw`. Thư mục chứa `__init__.mojo` tạo thành một package.
- **Xử lý lỗi (`raises` & `try / except`)**: Hàm có thể thất bại gắn `raises` và ném `raise Error("Mô tả")`. Bên gọi bọc bằng `try: ... except err: ...` để xử lý êm đẹp không văng chương trình.

```mojo
@fieldwise_init
struct Wallet(Copyable, Movable):
    var owner: String
    var balance: Int

    fn summary(self) -> String:
        return "{}: {} VND".format(self.owner, self.balance)

fn withdraw(mut w: Wallet, amount: Int) raises:
    if amount <= 0 or amount > w.balance:
        raise Error("Số tiền rút không hợp lệ hoặc vượt số dư")
    w.balance -= amount

fn main():
    var my_wallet = Wallet("Hải", 500000)
    try:
        withdraw(my_wallet, 150000)
        print("Rút thành công ->", my_wallet.summary())
        withdraw(my_wallet, 900000)
    except err:
        print("Giao dịch bị chặn:", err)
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Quên `var` trong hàm `fn`**: Trong `fn` bắt buộc viết `var x = 10` (không viết `x = 10` như Python).
2. **Dùng từ khóa `let` từ bài viết cũ**: `let` đã bị bỏ từ Mojo 24.1 — hãy đổi sang `var` hoặc `alias`.
3. **Dùng `&&`, `||`, `!`**: Hãy đổi sang `and`, `or`, `not`.
4. **Gọi `input()`, `Int("...")` hoặc hàm `def` trong `fn` mà thiếu xử lý lỗi**: Cần gắn `raises` cho hàm `fn` đó hoặc bọc trong `try / except`.
5. **Gán `var b = a` với `List`/`Dict`**: Để tránh sao chép ngầm tốn kém, `List` và `Dict` yêu cầu gọi rõ `var b = a.copy()` nếu muốn giữ cả hai bản.
6. **Tìm `match/case` hoặc `lambda`**: Mojo 25.x chưa hỗ trợ; dùng `if / elif / else` và hàm con `fn`.
:::

### Bài tập tổng hợp hoàn chỉnh: Phân tích & Tổng kết Chi tiêu

Chương trình tự chạy hoàn chỉnh dưới đây ghép nối `struct`, tách xử lý chuỗi, `List`, `Dict`, `Set`, vòng lặp, hàm `raises` và `try / except` để lọc bỏ dòng dữ liệu lỗi và in báo cáo chi tiêu:

```mojo
from collections import Dict, List, Set

@fieldwise_init
struct Expense(Copyable, Movable):
    var category: String
    var amount: Int

fn parse_expense(raw_line: String) raises -> Expense:
    var parts = raw_line.split(",")
    if len(parts) != 2:
        raise Error("Sai định dạng dấu phẩy")
    var category = String(parts[0].strip())
    var amount_text = String(parts[1].strip())
    if len(category) == 0:
        raise Error("Tên hạng mục bị trống")
    var amount = Int(amount_text)
    if amount <= 0:
        raise Error("Số tiền phải lớn hơn 0")
    return Expense(category, amount)

fn main():
    var logs = List[String](
        "Ăn uống, 45000", "Đi lại, 25000", "Ăn uống, 60000",
        "Mua sắm, abc", "Cafe, -5000", "Học tập, 120000",
    )
    var totals = Dict[String, Int]()
    var unique_cats = Set[String]()
    var grand_total: Int = 0
    var error_count: Int = 0
    for line in logs:
        try:
            var exp = parse_expense(line)
            totals[exp.category] = totals.get(exp.category).or_else(0) + exp.amount
            unique_cats.add(exp.category)
            grand_total += exp.amount
        except err:
            print("[Bỏ qua dòng lỗi]", line, "->", err)
            error_count += 1
    print("\n=== BÁO CÁO CHI TIÊU ===")
    for entry in totals.items():
        print("- {}: {} VND".format(entry.key, entry.value))
    print("Danh mục hợp lệ:", len(unique_cats), "| Tổng chi:", grand_total, "VND | Lỗi:", error_count)
```

Khi chạy `mojo run expense_report.mojo`, hai dòng sai (`"Mua sắm, abc"` và `"Cafe, -5000"`) bị `parse_expense` ném lỗi và được `except` ghi nhận bỏ qua an toàn; các dòng hợp lệ cộng dồn chính xác (`Ăn uống` đạt `105000 VND`, `3` danh mục hợp lệ, tổng `250000 VND`).

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Bảng dưới đây tổng hợp các mẫu cú pháp Mojo (thế hệ 24.x–25.x) kèm giải nghĩa ngắn để bạn tra cứu và viết mã ngay.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi chạy, biên dịch & Pixi (`CLI`) | `mojo run app.mojo` / `mojo build app.mojo -o app` / `pixi run mojo run app.mojo` | Chạy trực tiếp, biên dịch ra tệp thực thi hoặc chạy trong môi trường dự án Pixi |
| Điểm vào chương trình (`main`) | `fn main():` / `fn main() raises:` | Hàm khởi chạy bắt buộc; thêm `raises` nếu bên trong gọi hàm có thể phát sinh lỗi |
| Chú thích mã nguồn (*Comment*) | `# Ghi chú 1 dòng` / `"""Mô tả nhiều dòng"""` | Trình biên dịch bỏ qua `#`; docstring `"""..."""` mô tả hàm/tệp (Mojo không có `/* ... */`) |
| Nhập mô-đun & thư viện | `from collections import List, Dict, Optional` / `from my_lib import Wallet` | Nạp cấu trúc từ thư viện chuẩn hoặc từ tệp `.mojo` / thư mục gói có `__init__.mojo` |
| Tạo biến (`var`) | `var x = 10` / `var rate: Float64 = 0.5` | Bắt buộc dùng `var` trong `fn` (từ khóa `let` đã bị xóa từ Mojo 24.1); hỗ trợ suy luận kiểu |
| Khai báo hằng số (`alias`) | `alias MAX = 100` / `alias VAT: Float64 = 0.1` | Cố định giá trị tại thời điểm biên dịch, không thể gán lại lúc chạy |
| Kiểu cơ bản & `Optional[T]` | `Int`, `Float64`, `Bool` (`True`/`False`), `String`, `Optional[Int] = None` | Dùng `.or_else(0)` lấy giá trị dự phòng an toàn từ `Optional` thay cho `null` |
| Ép kiểu dữ liệu tường minh | `Int("42")` / `atof("3.5")` / `Float64(x)` / `String(x)` | Chuyển tường minh giữa chuỗi, số nguyên và số thực (`Int(3.9)` cắt phần lẻ thành `3`) |
| Nhập / Xuất chuẩn & định dạng (`I/O`) | `var s = input("Nhập: ")` / `print("{}: {}".format(a, b))` | `input()` đọc 1 dòng chuỗi (cần `raises`); `print` tự xuống dòng và hỗ trợ `.format()` |
| Xử lý chuỗi (`String`) | `s.strip()` / `s.split(",")` / `",".join(xs)` / `s.replace(a, b)` | Làm sạch khoảng trắng, tách đoạn (bọc `String(p.strip())`), ghép và tìm/thay thế chuỗi |
| Rẽ nhánh điều kiện (`if / elif`) | `if a > 0 and not b: ... elif c: ... else:` / `a if cond else b` | Toán tử logic viết chữ thường `and`, `or`, `not`; Mojo 25.x chưa có `switch` hay `match/case` |
| Vòng lặp (`for` & `while`) | `for i in range(1, 6): ...` / `for x in items: ...` / `while cond: ...` | Hỗ trợ `break` và `continue`; thụt lề 4 dấu cách để phân định thân vòng lặp |
| Định nghĩa hàm (`fn` & `def`) | `fn f(x: Int, mut a: List[Int], k: Int = 1) raises -> Int:` / `def g(x):` | `fn` kiểm kiểu chặt; `mut` sửa trực tiếp biến bên gọi; `def` linh hoạt kiểu Python và ngầm `raises` |
| Hàm con bao đóng (thay `lambda`) | `@parameter fn scale(x: Int) -> Int: return x * k` | Mojo chưa dùng `lambda` 1 dòng; định nghĩa hàm con `fn` lồng bên trong và gắn `@parameter` để truyền vào hàm khác |
| Kiểu tự định nghĩa (`struct`) | `@fieldwise_init struct User(Copyable, Movable): var name: String` | Tạo kiểu bản ghi gọn nhẹ; `@fieldwise_init` tự sinh constructor, `self` cho phương thức |
| Danh sách động (`List[T]`) | `var xs = List[Int](1, 2); xs.append(3); xs[0]; var b = xs.copy()` | Mảng co giãn cùng kiểu (chỉ mục từ `0`); bắt buộc gọi `.copy()` nếu muốn nhân bản thay vì di chuyển |
| Từ điển (`Dict[K, V]`) | `var d = Dict[String, Int](); d["k"] = 1; d.get("k").or_else(0)` | Bảng khóa–giá trị; `d.get(k)` trả về `Optional[V]` giúp đọc an toàn không lo thiếu khóa |
| Tập hợp (`Set`) & Bộ (`Tuple`) | `var st = Set[String](); st.add("ai")` / `var t: Tuple[Int, String] = (1, "A")` | `Set` loại bỏ trùng lặp (`x in st`); `Tuple` gói nhiều kiểu và giải nén qua `var a, b = t` |
| Xử lý lỗi (`raises` & `try/except`) | `raise Error("Sai dữ liệu")` / `try: ... except err: ...` | Hàm có khả năng lỗi phải khai báo `raises`; bên gọi xử lý bằng `try / except` để tránh văng chương trình |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã nắm vững cú pháp thực hành ở Chương 0, các chương tiếp theo đi sâu vào sức mạnh kỹ thuật của Mojo:
- **Chương 1 (Cú pháp Cốt lõi Cô đọng)**: Kiểu vector phần cứng `SIMD`, lát cắt chuỗi không sao chép (`StringSlice`, `Span`), ranh giới `def`/`fn` và lập trình tham số hóa `@parameter`.
- **Chương 2 (Cú pháp Đặc trưng & Idioms Độc bản)**: Cơ chế sở hữu/mượn bộ nhớ (`read`, `mut`, `var`, chuyển quyền `^`), hủy sớm ASAP không dùng GC và `autotuning`.
- **Chương 3 (Xử lý Lỗi, Module & Build Toolchain 2026)**: Đóng gói `.mojopkg`, kiểm thử `mojo test`, định dạng `mojo format` và quản lý dự án với `pixi`.
- **Chương 4–6 (Nội tại Runtime, Đồng thời CPU/GPU, FFI & Phản biện)**: Đường ống hạ bậc xuống CPU/GPU, lập trình song song, giao tiếp Python/C zero-copy và đánh đổi khi ứng dụng Mojo năm 2026.
:::
