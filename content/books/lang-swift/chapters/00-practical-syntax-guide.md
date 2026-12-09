# Chương 0: Cẩm nang Cú pháp Thực tế Swift 6 — Từ Số 0 đến Tự viết Chương trình

Nếu bạn mới bắt đầu học lập trình hoặc đã quen Python, JavaScript, Java, C#, C++ và muốn tự viết ngay một chương trình **Swift 6** chạy được mà chưa cần bận tâm đến bộ nhớ hay compiler, chương này dành cho bạn. Mọi ví dụ đều là mã Swift 6 hợp lệ (tương thích Swift 5.9+), giải thích rõ từng từ khóa, từng dấu câu để bạn gõ và chạy được ngay.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Khác với C hay Java đòi hỏi hàm `main()`, một tệp Swift đơn lẻ chạy thẳng từ trên xuống dưới. Trong dự án nhiều tệp (SwiftPM), điểm bắt đầu nằm ở `main.swift` hoặc `struct` gắn `@main`.

Chạy nhanh tệp `.swift` trên macOS, Linux hoặc Windows qua Terminal:

```bash
swift --version              # Kiểm tra phiên bản Swift đã cài
swift hello.swift            # Chạy trực tiếp như script
swiftc hello.swift -o hello  # Hoặc biên dịch ra tệp thực thi rồi chạy: ./hello
```

Tạo `hello.swift` với đoạn mã nhập/xuất cơ bản:

```swift
import Foundation // Nạp thư viện nền tảng (I/O, xử lý chuỗi mở rộng, ngày giờ...)

// Comment 1 dòng
/* Comment nhiều dòng /* có thể lồng nhau trong Swift! */ */
/// Comment tài liệu (hiển thị gợi ý trong IDE)

let language = "Swift 6"
print("Xin chào từ \(language)!") // Nội suy chuỗi bằng \(...)

print("Nhập tên của bạn: ", terminator: "") // Giữ con trỏ trên cùng dòng
let rawInput = readLine() ?? ""             // Đọc 1 dòng bàn phím; mặc định "" nếu nil
let userName = rawInput.isEmpty ? "Bạn mới" : rawInput

print("Chào", userName, "đến với Swift!", separator: " ")
```

- `import Foundation`: Không bắt buộc cho `print`/`readLine`, nhưng nên có để dùng các tiện ích chuỗi và hệ thống.
- `print(...)`: Tự xuống dòng cuối (`terminator: "\n"`) và ngăn cách đối số bằng dấu cách (`separator: " "`). Truyền `terminator: ""` để nhập ngay trên cùng dòng nhắc.
- `\(...)`: Cú pháp **nội suy chuỗi** — chèn trực tiếp giá trị biến/biểu thức vào chuỗi.
- `readLine()`: Đọc một dòng từ bàn phím, trả về `String?` (có thể rỗng `nil`), nên dùng `?? ""` để lấy chuỗi an toàn.

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Swift ưu tiên **`let`** (hằng số — gán một lần, không thể sửa lại) và chỉ dùng **`var`** khi cần thay đổi giá trị. Dấu hai chấm `:` đọc là *"có kiểu là"* (ví dụ `let age: Int = 25`); nếu bỏ qua, Swift tự suy luận kiểu (**type inference**) từ vế phải.

- **`Int`**: Số nguyên (`-10`, `2026`, viết `1_000_000` cho dễ đọc).
- **`Double` & `Float`**: Số thực (`Double` 64-bit là mặc định; `Float` 32-bit phải ghi rõ `: Float`).
- **`Bool`**: Chỉ nhận `true` hoặc `false` (không nhận `1`/`0`).
- **`String` & `Character`**: Chuỗi văn bản và ký tự đơn (phải ghi rõ `: Character`).
- **`Optional` (`T?`) & `nil`**: Biến `String` bình thường **không bao giờ** được phép rỗng (`nil`). Chỉ biến khai báo `String?` mới có thể chứa giá trị hoặc `nil`, buộc bạn xử lý an toàn bằng `??`, `if let` hoặc `guard let`.

```swift
let birthYear: Int = 2000       // Hằng số (let) khai báo rõ kiểu
var currentScore = 85           // Biến (var) tự suy luận kiểu Int
currentScore += 10              // Hợp lệ; nếu sửa birthYear sẽ báo lỗi biên dịch

let pi: Double = 3.14159
let taxRate: Float = 0.08
let isActive: Bool = true
let grade: Character = "A"
let greeting: String = "Xin chào"

let middleName: String? = nil               // Optional: có thể là String hoặc nil
let safeMiddle = middleName ?? "(trống)"    // Toán tử ?? trả về giá trị dự phòng nếu nil

// Swift KHÔNG tự ép kiểu giữa Int và Double
let itemCount = 3
let unitPrice = 12.5
let total = Double(itemCount) * unitPrice   // Phải đổi Int -> Double tường minh
let parsedAge = Int("24") ?? 0              // Int("24") trả về Int? vì chuỗi có thể sai
let summary = "SL: " + String(itemCount) + ", Tổng: \(total)"

print(safeMiddle, grade, greeting, isActive, taxRate, pi, currentScore, birthYear)
print("Tuổi:", parsedAge, "|", summary)
```

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

- **Toán tử**: Số học `+`, `-`, `*`, `/`, `%`, gán gộp `+=`, `-=` (Swift **không có** `++`/`--`, hãy dùng `+= 1`). So sánh `==`, `!=`, `<`, `<=`, `>`, `>=`; logic `&&`, `||`, `!`; tam nguyên `cond ? a : b`; khoảng đóng `1...5` (gồm 5) và nửa mở `1..<5` (không gồm 5).
- **`if / else if / else`**: Không cần ngoặc tròn quanh điều kiện, bắt buộc có `{ }`, điều kiện phải là `Bool`.
- **`guard ... else { return }`**: Kiểm tra điều kiện sớm đầu hàm; nếu sai/nil thì thoát ngay, nếu đúng thì biến mở hộp từ `guard let` dùng tiếp trong toàn bộ phần còn lại của hàm.
- **`switch`**: Không tự trôi xuống nhánh dưới (không cần `break`), hỗ trợ nhiều giá trị (`"VIP", "Platinum"`), khoảng giá trị, `where`, và bắt buộc đủ mọi nhánh (`default:`).

```swift
func evaluateOrder(quantity: Int?, memberTier: String) {
    guard let qty = quantity, qty > 0 else { // Thoát sớm nếu nil hoặc <= 0
        print("Lỗi: Số lượng phải lớn hơn 0.")
        return
    }
    // Từ đây `qty` có kiểu Int chuẩn

    let discountRate: Double
    if qty >= 10 {
        discountRate = 0.15
    } else if qty >= 5 {
        discountRate = 0.08
    } else {
        discountRate = 0.0
    }

    let shippingFee: Int
    switch memberTier {
    case "VIP", "Platinum":
        shippingFee = 0
    case "Gold" where qty >= 3:
        shippingFee = 0
    case "Gold", "Silver":
        shippingFee = 15_000
    default:
        shippingFee = 30_000
    }

    let badge = discountRate > 0 ? "Có giảm giá" : "Giá niêm yết"
    print("SL: \(qty) | Giảm: \(Int(discountRate * 100))% | Ship: \(shippingFee) đ | \(badge)")
}

evaluateOrder(quantity: nil, memberTier: "Gold")
evaluateOrder(quantity: 6, memberTier: "Gold")
```

**Vòng lặp:** Dùng `for-in` khi biết trước tập hợp/khoảng lặp (kèm `.enumerated()` để lấy chỉ số hoặc `stride` để nhảy bước), `while` khi kiểm tra điều kiện trước mỗi lượt, `repeat { ... } while` khi cần chạy tối thiểu 1 lần. Dùng `break` để thoát vòng lặp và `continue` để bỏ qua lượt hiện tại.

```swift
for step in 1...3 { print("Bước \(step)") }

var total = 0
for _ in 1..<5 { total += 10 } // _ bỏ qua biến đếm không dùng (chạy 4 lần)
print("Tổng:", total)

let languages = ["Swift", "Rust", "Go"]
for (index, lang) in languages.enumerated() {
    print("#\(index + 1): \(lang)")
}

for even in stride(from: 0, through: 6, by: 2) {
    if even == 2 { continue } // Bỏ qua số 2
    print("Số chẵn:", even)   // 0, 4, 6
}

var retry = 0
while retry < 3 {
    retry += 1
    if retry == 2 { print("Thành công ở lần \(retry)"); break }
}

var countdown = 1
repeat {
    print("Đếm ngược:", countdown)
    countdown -= 1
} while countdown > 0
```

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Cú pháp: `func tenHam(nhanNgoai tenTrong: Kieu = macDinh) -> KieuTraVe { ... }` (bỏ `-> ...` nếu không trả về giá trị).

- **Nhãn tham số (Argument Label)**: Tên đứng trước (`from`, `to`) dùng lúc gọi hàm để câu lệnh đọc tự nhiên; tên đứng sau (`origin`, `destination`) dùng bên trong hàm. Đặt `_` làm nhãn ngoài nếu muốn bỏ nhãn khi gọi (giống C/Python).
- **Tham số `inout`**: Mặc định tham số là hằng số; thêm `inout` và truyền `&bien` nếu muốn hàm sửa trực tiếp biến gốc.
- **Closure (hàm ẩn danh)**: Viết dạng `{ (params) -> Return in ... }`, hoặc rút gọn bằng trailing closure (đưa `{ ... }` ra ngoài ngoặc tròn) với `$0`, `$1` đại diện lần lượt từng tham số.

```swift
func calculateShipping(from origin: String, to destination: String, weightKg: Double = 1.0) -> Int {
    let baseFee = (origin == destination) ? 15_000 : 30_000
    let extraFee = Int(max(0.0, weightKg - 1.0) * 5_000)
    return baseFee + extraFee
}

let fee1 = calculateShipping(from: "Hà Nội", to: "Đà Nẵng")
let fee2 = calculateShipping(from: "TP.HCM", to: "TP.HCM", weightKg: 3.0)

func clamp(_ value: Int, min minVal: Int, max maxVal: Int) -> Int {
    if value < minVal { return minVal }
    if value > maxVal { return maxVal }
    return value
}
print("Clamp:", clamp(120, min: 0, max: 100))

// Trả về nhiều giá trị bằng Tuple có đặt tên
func minMax(scores: [Int]) -> (lowest: Int, highest: Int)? {
    guard let first = scores.first else { return nil }
    var low = first, high = first
    for s in scores {
        if s < low { low = s }
        if s > high { high = s }
    }
    return (low, high)
}

if let bounds = minMax(scores: [7, 9, 5, 10]) {
    print("Min: \(bounds.lowest), Max: \(bounds.highest)")
}

let prices = [120, 45, 300, 80]
let discounted = prices.map({ (p: Int) -> Int in return p - 10 }) // Closure đầy đủ
let topPrices = prices.filter { $0 >= 100 }.sorted { $0 > $1 }    // Trailing closure rút gọn
print("Phí:", fee1, fee2, "| Giảm:", discounted, "| Lọc:", topPrices)
```

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

- **`Array` (`[T]`)**: Danh sách có thứ tự, đánh chỉ số từ `0`. Thao tác chính: `[i]`, `.append`, `.insert(..., at:)`, `.remove(at:)`, `.count`, `.map`, `.filter`.
- **`Dictionary` (`[K: V]`)**: Cặp key–value. Tra cứu `dict[key]` trả về `V?`; dùng `dict[key, default: 0]` để cấp giá trị mặc định và gán `nil` để xóa khóa.
- **`Set<T>`**: Tập hợp không trùng lặp, tối ưu kiểm tra `.contains`, `.intersection`, `.union`.
- **`Tuple`**: Nhóm nhanh nhiều giá trị khác kiểu `(host: "api.local", code: 200)` và tách biến bằng `let (host, code, _) = ...`.
- **`String`**: Swift không cho phép `str[0]` do xử lý Unicode chuẩn xác. Hãy dùng `.count`, `.isEmpty`, `.lowercased()`, `.contains(...)`, `.split(separator:)`, `.joined(separator:)`, và kết hợp `Foundation` cho `.trimmingCharacters(in:)`, `.replacingOccurrences(of:with:)`.

```swift
import Foundation

// 1. Array CRUD
var fruits = ["Táo", "Cam"]
let first = fruits[0]
fruits[1] = "Xoài"
fruits.append("Chuối")
fruits.insert("Nho", at: 1)
let removed = fruits.remove(at: 0)
print("Array:", fruits, "| Đầu cũ:", first, "| Đã xóa:", removed)

// 2. Dictionary CRUD
var inventory: [String: Int] = ["Bút": 20, "Vở": 15]
let penCount = inventory["Bút"] ?? 0
inventory["Vở"] = 18
inventory["Thước"] = 5
inventory["Bút"] = nil // Xóa khóa "Bút"
for (item, qty) in inventory { print("Kho -> \(item): \(qty) (bút cũ: \(penCount))") }

// 3. Set & Tuple
var tags: Set<String> = ["swift", "docker", "sql"]
tags.insert("swift") // Bỏ qua vì đã tồn tại
let common = tags.intersection(["swift", "ios"])
let status = (host: "api.local", code: 200, ok: true)
let (host, code, _) = status
print("Tags chung:", common, "| Host \(host): \(code)")

// 4. Xử lý Chuỗi: trim, split, filter, join, replace
let raw = "  an@example.com , binh@example.com , sai-dinh-dang , chi@example.com  "
let emails = raw
    .trimmingCharacters(in: .whitespacesAndNewlines)
    .split(separator: ",")
    .map { $0.trimmingCharacters(in: .whitespaces) }
    .filter { $0.contains("@") }
let formatted = emails.joined(separator: " | ").replacingOccurrences(of: "example.com", with: "company.vn")
print("Email:", formatted)
```

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

- **`struct` vs `class`**: Dùng `struct` làm mặc định cho dữ liệu (tự sinh hàm khởi tạo, phương thức sửa thuộc tính phải gắn `mutating`). Chỉ dùng `class` khi nhiều nơi cần chia sẻ chung một thực thể tham chiếu hoặc cần kế thừa.
- **`enum` & Xử lý lỗi (`throws`)**: Tạo lỗi bằng `enum MyError: Error`, đánh dấu hàm có thể lỗi bằng `throws`, ném bằng `throw`, và gọi qua `do { try ... } catch { ... }` (hoặc `try?` để nhận `nil` nếu lỗi, tránh `try!` gây crash).

```swift
import Foundation

enum ValidationError: Error { case emptyInput, negativeAmount(Double) }

struct BankAccount {
    let owner: String
    var balance: Double
    mutating func deposit(_ amount: Double) throws {
        guard amount > 0 else { throw ValidationError.negativeAmount(amount) }
        balance += amount
    }
}

class AuditLogger {
    var entries: [String] = []
    func log(_ msg: String) { entries.append(msg) }
}

var account = BankAccount(owner: "Minh", balance: 100_000)
let logger = AuditLogger()
do {
    try account.deposit(50_000)
    logger.log("Nạp thành công: \(account.balance)")
    try account.deposit(-10_000)
} catch ValidationError.negativeAmount(let bad) {
    logger.log("Từ chối số âm: \(bad)")
} catch {
    logger.log("Lỗi khác: \(error)")
}

func parsePositiveInt(_ text: String) throws -> Int {
    let s = text.trimmingCharacters(in: .whitespaces)
    guard !s.isEmpty else { throw ValidationError.emptyInput }
    return Int(s) ?? 0
}
print("try?:", (try? parsePositiveInt(" 42 ")) ?? -1, "| Log:", logger.entries)
```

### Bài tập Tổng hợp Hoàn chỉnh: Trình Thống kê Chi tiêu Cá nhân

Lưu mã 44 dòng dưới đây thành `expense_report.swift` và chạy bằng `swift expense_report.swift`:

```swift
import Foundation

enum ExpenseError: Error { case invalidFormat(String), invalidAmount(String) }
struct Expense { let category, title: String; let amount: Double }

func parseExpense(from line: String) throws -> Expense {
    let parts = line.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
    guard parts.count == 3, !parts[0].isEmpty, !parts[1].isEmpty else {
        throw ExpenseError.invalidFormat(line)
    }
    guard let amount = Double(parts[2]), amount > 0 else {
        throw ExpenseError.invalidAmount(parts[2])
    }
    return Expense(category: parts[0], title: parts[1], amount: amount)
}

let rawLogs = [
    "Ăn uống, Cơm trưa, 45000", "Di chuyển, Đổ xăng, 80000",
    "Ăn uống, Cà phê, 35000", "Dữ liệu lỗi",
    "Học tập, Mua sách Swift, 220000", "Di chuyển, Gửi xe, -5000"
]
var totals: [String: Double] = [:]
var grandTotal = 0.0, validCount = 0

for (index, line) in rawLogs.enumerated() {
    do {
        let item = try parseExpense(from: line)
        totals[item.category, default: 0] += item.amount
        grandTotal += item.amount
        validCount += 1
    } catch ExpenseError.invalidFormat(let text) {
        print("[Dòng \(index + 1)] Sai định dạng: \(text)")
    } catch ExpenseError.invalidAmount(let rawVal) {
        print("[Dòng \(index + 1)] Số tiền không hợp lệ: \(rawVal)")
    } catch {
        print("[Dòng \(index + 1)] Lỗi khác: \(error)")
    }
}

print("\n=== BÁO CÁO CHI TIÊU (\(validCount) giao dịch) ===")
for category in totals.keys.sorted() {
    print("- \(category): \(Int(totals[category] ?? 0)) đ")
}
print("Tổng cộng: \(Int(grandTotal)) đ")
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Cộng trực tiếp `Int` với `Double`**: Swift cấm ép kiểu ngầm; hãy bọc bằng `Double(x)`.
2. **Lạm dụng `!` để mở `Optional`**: `x!` làm chương trình sập ngay nếu `x` là `nil`; luôn ưu tiên `??`, `if let` hoặc `guard let`.
3. **Truy cập chuỗi bằng `str[0]`**: Swift không hỗ trợ chỉ số nguyên trên `String`; dùng `.first`, `.prefix(3)` hoặc `.split(separator:)`.
4. **Quên `mutating` trong `struct`**: Phương thức sửa thuộc tính của `struct` bắt buộc khai báo `mutating func`.
5. **Viết `i++` hoặc thiếu `{ }` sau `if`**: Swift bỏ `++`/`--` (dùng `i += 1`) và luôn bắt buộc có `{ }`.
6. **Quên `import Foundation`**: `.trimmingCharacters(in:)` và `.replacingOccurrences(of:with:)` thuộc `Foundation`.
:::

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Tra nhanh cú pháp chuẩn **Swift 6** theo từng tác vụ lập trình ở cột giữa cùng quy tắc an toàn kiểu, Optional và bẫy hay gặp ở cột phải.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi tạo, chạy & biên dịch (CLI) | `swift hello.swift` · `swiftc hello.swift -o app && ./app` · `swift package init --type executable && swift run` | Chạy trực tiếp 1 tệp `.swift`, biên dịch ra nhị phân bằng `swiftc`, hoặc tạo dự án đa tệp bằng SwiftPM. |
| Chú thích mã nguồn (Comment) | `// 1 dòng` · `/* nhiều /* lồng nhau */ */` · `/// Doc comment` | Comment khối `/* ... */` trong Swift cho phép lồng nhau mà không bị lỗi đóng sớm. |
| Nhập thư viện & Điểm vào (`@main`) | `import Foundation` · `@main struct App { static func main() { } }` | Nạp thư viện (`Foundation`, `SwiftUI`...); tệp đơn chạy từ trên xuống, dự án đa tệp dùng `main.swift` hoặc `@main`. |
| Tạo biến (`let` / `var`) | `let id = 1; var score: Int = 0` | `let` tạo biến bất biến (ưu tiên mặc định); `var` cho phép gán lại; bỏ `: Kiểu` để tự suy luận kiểu. |
| Hằng số kiểu (`static let`) | `enum Config { static let maxRetry = 3; static let pi = 3.14159 }` | Swift không có từ khóa `const`; dùng `static let` trong `enum`/`struct` để lưu hằng số dùng chung. |
| Kiểu cơ bản & Ép kiểu tường minh | `let x = Double(count); let n = Int("42") ?? 0` | Swift cấm ép kiểu ngầm giữa `Int` và `Double`; chuyển chuỗi sang số trả `Int?` vì chuỗi có thể sai định dạng. |
| Kiểu `Optional` & Mở gói an toàn | `var s: String? = nil` · `let v = s ?? "N/A"` · `guard let x = s else { return }` | Chỉ biến gắn `?` mới chứa được `nil`; tránh dùng `!` gây crash, ưu tiên `??`, `if let` hoặc thoát sớm với `guard let`. |
| Xuất màn hình & Nội suy chuỗi | `print("Điểm: \(score)", terminator: "")` | Chèn biến/biểu thức vào chuỗi bằng `\(...)`; đặt `terminator: ""` để con trỏ đứng nguyên trên cùng dòng. |
| Đọc bàn phím (`stdin`) & Chuỗi | `let s = (readLine() ?? "").trimmingCharacters(in: .whitespaces)` | `readLine()` trả về `String?`; Swift không cho viết `s[0]` mà dùng `.first`, `.split(separator:)`, `.joined(separator:)`. |
| Rẽ nhánh `if / else` & Ba ngôi | `if score >= 50 { ... } else { ... }` · `let m = ok ? "A" : "B"` | Không cần ngoặc tròn quanh điều kiện nhưng bắt buộc có `{ }`; từ Swift 5.9+, `if/else` có thể gán thẳng giá trị. |
| Rẽ nhánh `switch` & Khoảng giá trị | `switch code { case 200...299: ... case 404 where debug: ... default: ... }` | Không tự trôi nhánh (không cần `break`), bắt buộc phủ đủ mọi nhánh; `1...5` gồm `5`, `0..<5` bỏ `5`. |
| Vòng lặp `for-in` & Bước nhảy | `for (i, v) in arr.enumerated() { ... }` · `for x in stride(from: 0, to: 10, by: 2) { }` | Duyệt trực tiếp phần tử, lấy chỉ số qua `.enumerated()`, hoặc dùng `_` khi không cần biến đếm. |
| Vòng lặp `while` / `repeat-while` | `while retry < 3 { retry += 1 }` · `repeat { ... } while cond` | Swift bỏ toán tử `++`/`--` (dùng `+= 1`); hỗ trợ `break` để thoát và `continue` sang lượt tiếp. |
| Định nghĩa hàm & Nhãn tham số | `func add(_ a: Int, to b: Int = 0) -> Int { a + b }` | Nhãn ngoài dùng lúc gọi (`add(1, to: 2)`), `_` ẩn nhãn; hàm 1 biểu thức bỏ `return`; thêm `inout` để sửa biến gốc. |
| Hàm ẩn danh (`Closure`) | `nums.filter { $0 > 0 }.map { x in x * 2 }` | Dùng *trailing closure* đưa `{ ... }` ra ngoài `()`; `$0`, `$1` tự động đại diện lần lượt các tham số. |
| Kiểu giá trị (`struct`) & `class` | `struct Point { var x: Int; mutating func move() { x += 1 } }` · `class Logger { }` | Ưu tiên `struct` (sao chép giá trị, sửa trường phải gắn `mutating`); dùng `class` khi cần chia sẻ tham chiếu hoặc kế thừa. |
| Giao thức (`protocol`) & `enum` | `protocol Printable { func show() }` · `enum State { case ok, fail(String) }` | `enum` gắn được dữ liệu kèm theo (*associated value*); `protocol` định nghĩa hợp đồng chung cho `struct`/`class`/`enum`. |
| Danh sách (`Array`) & Tập hợp (`Set`) | `var a = [1, 2]; a.append(3); a.remove(at: 0)` · `var s: Set<String> = ["a"]` | Cả `Array` và `Set` dùng cơ chế Copy-on-Write; khai báo bằng `let` sẽ khóa luôn việc thêm/xóa phần tử. |
| Từ điển (`Dictionary`) & `Tuple` | `var d = ["A": 1]; d["B", default: 0] += 1; d["A"] = nil` · `let t = (id: 1, ok: true)` | `d[k]` trả về `V?`; truyền `default:` để cập nhật gọn; gán `nil` để xóa khóa; `Tuple` gom nhanh nhiều giá trị. |
| Xử lý lỗi (`throws` / `do-try-catch`) | `do { let r = try run() } catch MyErr.bad { ... } catch { print(error) }` | Đánh dấu hàm bằng `throws` (hoặc `throws(MyErr)` ở Swift 6); dùng `try?` nhận `nil` khi lỗi, tránh `try!` gây crash. |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã viết thành thạo cú pháp thực hành ở Chương 0, bạn có thể chuyển sang góc nhìn kỹ sư hệ thống Swift 6 ở các chương sau:
- **Chương 1 (Core Syntax)**: Definite Initialization, lý do `String` không có `s[0]`, Copy-on-Write, `switch` dạng biểu thức và Parameter Packs.
- **Chương 2 (Idioms & Signature Features)**: Protocol-Oriented Programming (POP), `~Copyable`, `some` vs `any`, Property Wrappers và Macros.
- **Chương 3 (Errors, Modules & Toolchain 2026)**: Typed Throws (`throws(MyError)`), `Package.swift`, `swift-testing` và build đa nền tảng.
- **Chương 4–6 (Internals, Concurrency & Đánh đổi 2026)**: Stack/Heap, ARC atomic refcount, Structured Concurrency (`async`/`await`, `actor`), FFI C++/Obj-C và đánh đổi hiệu năng thực tế.
:::
