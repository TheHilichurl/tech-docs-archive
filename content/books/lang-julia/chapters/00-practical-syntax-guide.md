# Chương 0: Cẩm nang Cú pháp Thực tế Julia — Từ Số 0 đến Tự viết Chương trình

Julia thường được giới thiệu bằng những khái niệm chuyên sâu như biên dịch JIT hay đa phân phối (Multiple Dispatch), khiến người mới dễ cảm thấy choáng ngợp trước khi kịp viết dòng mã đầu tiên. Thực tế, ở góc độ sử dụng hàng ngày, cú pháp của Julia rất gọn gàng, gần gũi với toán học và dễ đọc tương tự Python hoặc MATLAB. Chương 0 này được thiết kế để bạn — dù chưa từng viết mã hay đã quen ngôn ngữ khác — hiểu rõ từng ký hiệu làm gì và tự tin viết được chương trình hoàn chỉnh trước khi bước vào các cơ chế nội tại ở Chương 1–6.

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Khác với C, Java hay Rust, một chương trình Julia tối thiểu **không cần hàm `main()`** hay khai báo lớp bao quanh. Bạn chỉ cần tạo một tệp có đuôi `.jl` (ví dụ `hello.jl`), viết các lệnh từ trên xuống dưới và chạy trực tiếp.

Để kiểm tra môi trường và chạy chương trình từ cửa sổ dòng lệnh (Terminal / PowerShell):

```bash
julia --version        # Kiểm tra phiên bản Julia (ví dụ: julia version 1.11.x hoặc 1.12.x)
julia hello.jl         # Thực thi trực tiếp tệp kịch bản hello.jl
julia                  # Mở môi trường tương tác REPL (gõ lệnh và thấy kết quả ngay, thoát bằng Ctrl+D)
```

Dưới đây là một chương trình đầu tiên hoàn chỉnh minh họa comment, đọc dữ liệu từ bàn phím và in kết quả có định dạng:

```julia
# Dấu '#' dùng cho ghi chú (comment) một dòng; Julia bỏ qua phần sau dấu '#'

#=
  Cặp '#=' và '=#' dùng cho ghi chú nhiều dòng.
  Rất tiện khi bạn muốn giải thích dài hoặc tạm vô hiệu hóa một đoạn mã.
=#

# using Printf nạp thư viện chuẩn để dùng macro @printf (có sẵn, không cần cài thêm)
using Printf

# print() in chuỗi ra màn hình nhưng KHÔNG xuống dòng ở cuối
print("Nhập tên của bạn: ")

# readline() đọc một dòng từ bàn phím; strip() cắt khoảng trắng và ký tự xuống dòng thừa
user_name = strip(readline())

# println() in chuỗi ra màn hình và tự động xuống dòng
# Cú pháp "$bien" bên trong dấu ngoặc kép sẽ chèn giá trị của biến vào chuỗi
println("Xin chào $user_name! Chào mừng đến với Julia.")

# @printf cho phép định dạng số thập phân (%f), số nguyên (%d), chuỗi (%s) giống ngôn ngữ C
score = 9.456
@printf("Người dùng: %s | Năm: %d | Điểm làm tròn: %.2f\n", user_name, 2026, score)
```

Giải thích từng ký hiệu và lệnh quan trọng:
- `#` và `#= ... =#`: Mọi nội dung nằm trong comment chỉ để người đọc hiểu, không ảnh hưởng tới lúc chạy.
- `using Printf`: Tương tự `import` ở Python, giúp sử dụng công cụ định dạng `@printf` từ thư viện chuẩn của Julia. Những lệnh bắt đầu bằng `@` (như `@printf`) là **macro** — bạn chỉ cần hiểu đơn giản đây là lệnh viết tắt mạnh mẽ được Julia cung cấp sẵn.
- `print(...)` vs `println(...)`: `println` ("print line") tự thêm xuống dòng sau khi in; `print` giữ con trỏ nằm nguyên trên dòng hiện tại nên rất hợp khi hiện lời nhắc nhập liệu.
- `readline()` và `strip(...)`: `readline()` dừng chương trình để chờ bạn gõ phím và nhấn Enter. Hàm `strip(...)` bọc bên ngoài giúp loại bỏ dấu cách thừa ở hai đầu.
- Nội suy chuỗi (`"$user_name"`): Khi đặt dấu đô la `$` trước tên biến bên trong cặp nháy kép `"..."`, Julia tự động chuyển giá trị biến thành chữ và ghép vào câu. Nếu muốn tính toán một biểu thức ngay trong chuỗi, hãy bọc biểu thức trong ngoặc tròn: `"Tổng là $(2 + 3)"`.

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Trong Julia, bạn tạo biến bằng phép gán `=` mà **không cần từ khóa khai báo** (`let`, `var`, `int`) ở phía trước. Julia tự nhận biết kiểu dữ liệu dựa trên giá trị bạn gán. Nếu muốn khai báo hằng số ở cấp độ tệp (ngoài các hàm), hãy thêm từ khóa `const`.

```julia
# 1. Khai báo biến và hằng số
const APP_NAME = "TechCalculator"   # Hằng số toàn cục (quy ước viết HOA toàn bộ)
const TAX_RATE = 0.1                # Hằng số không nên bị gán lại giá trị khác kiểu

user_age = 24                       # Số nguyên (Int64 trên máy 64-bit)
population = 1_000_000              # Có thể dùng dấu '_' để dễ đọc các số lớn
pi_approx = 3.14159                 # Số thực dấu phẩy động 64-bit (Float64)
small_float = 3.14f0                # Hậu tố 'f0' tạo số thực 32-bit (Float32)

# 2. Kiểu logic (Boolean), ký tự đơn (Char) và chuỗi (String)
is_active = true                    # Giá trị logic: true hoặc false (viết thường toàn bộ)
grade = 'A'                         # Nháy đơn '...' CHỈ dùng cho 1 ký tự duy nhất (Char)
greeting = "Xin chào Julia"         # Nháy kép "..." dùng cho chuỗi văn bản (String)
multi_line = """
Dòng thứ nhất
Dòng thứ hai
"""                                 # Ba dấu nháy kép giữ nguyên xuống dòng cho văn bản dài

# 3. Giá trị rỗng (nothing) — tương đương None (Python) hoặc null (JS/Java)
discount_code = nothing
println("Có mã giảm giá không? ", !isnothing(discount_code))  # false

# 4. Kiểm tra kiểu và ép kiểu tường minh
println("Kiểu của user_age: ", typeof(user_age))   # Int64
println("Kiểu của grade: ", typeof(grade))         # Char

raw_num = "42"
parsed_int = parse(Int, raw_num)                   # Chuyển chuỗi "42" -> số nguyên 42
safe_int = tryparse(Int, "abc")                    # Trả về nothing thay vì báo lỗi nếu chuỗi sai
rounded = round(Int, 3.7)                          # Làm tròn thành số nguyên: 4
text_num = string(parsed_int)                      # Chuyển số 42 -> chuỗi "42"
float_val = Float64(parsed_int)                    # Chuyển Int -> Float64: 42.0
```

Những quy tắc cần nhớ ngay ở phần này:
- **Nháy đơn `'A'` khác nháy kép `"A"`**: Đây là điểm rất hay làm người mới từ Python hoặc JavaScript bị lỗi cú pháp. `'A'` là một ký tự (`Char`), còn `"A"` là một chuỗi (`String`). Viết `'hello'` trong Julia sẽ báo lỗi ngay lập tức.
- **Ép kiểu số thực sang số nguyên**: Đừng viết `Int(3.7)` vì Julia chỉ cho phép `Int(3.0)` (khi phần thập phân bằng 0) và sẽ báo lỗi `InexactError` nếu có phần dư. Để chuyển từ số thực sang số nguyên, hãy chọn rõ ý định của bạn: `round(Int, 3.7)` (làm tròn gần nhất = 4), `floor(Int, 3.7)` (làm tròn xuống = 3) hoặc `ceil(Int, 3.2)` (làm tròn lên = 4).
- **Kiểm tra dữ liệu rỗng**: Dùng `isnothing(x)` hoặc `x === nothing` để kiểm tra biến có đang rỗng hay không. Ngoài `nothing` (không có giá trị), Julia còn có `missing` chuyên dùng cho ô dữ liệu bị thiếu trong bảng thống kê.

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

Các toán tử trong Julia bám sát ký hiệu toán học chuẩn mực. Tuy nhiên, có ba điểm khác biệt lớn so với Python/C/JavaScript mà bạn cần để ý: **nối chuỗi dùng `*`**, **lũy thừa dùng `^`**, và **phép chia `/` luôn cho kết quả số thực**.

```julia
# --- Toán tử số học & chuỗi ---
a, b = 7, 2
println("Chia thực: ", a / b)           # 3.5 (luôn trả về Float64)
println("Chia lấy nguyên: ", div(a, b)) # 3 (hoặc viết a ÷ b)
println("Chia lấy dư: ", a % b)         # 1
println("Lũy thừa: ", 2 ^ 10)           # 1024 (lưu ý: dùng ^, KHÔNG dùng **)
println("Nối chuỗi: ", "Xin " * "chào") # "Xin chào" (dùng *, KHÔNG dùng +)
println("Lặp chuỗi: ", "Ha" ^ 3)        # "HaHaHa"

# So sánh liên tiếp kiểu toán học & logic đoản mạch
x = 15
in_range = 10 <= x <= 20                # true (viết gọn không cần '10 <= x && x <= 20')
is_valid = in_range && (x % 5 == 0)     # && là VÀ (AND), || là HOẶC (OR), ! là PHỦ ĐỊNH (NOT)

# --- Rẽ nhánh điều kiện ---
# Julia không có từ khóa switch/match dựng sẵn; dùng if / elseif / else / end
score = 7.8
if score >= 8.5
    println("Xếp loại: Giỏi")
elseif score >= 6.5                     # Lưu ý: 'elseif' viết liền một từ
    println("Xếp loại: Khá")
elseif score >= 5.0
    println("Xếp loại: Trung bình")
else
    println("Xếp loại: Cần cố gắng")
end

# Toán tử 3 ngôi (Ternary): BẮT BUỘC có dấu cách quanh '?' và ':'
status = score >= 5.0 ? "Đạt" : "Không đạt"

# --- Vòng lặp for, while, break, continue ---
# Dãy số 1:5 bao gồm CẢ số 1 và số 5! (1:2:9 nghĩa là từ 1 đến 9, bước nhảy 2)
for i in 1:5
    i == 3 && continue                  # Bỏ qua lần lặp khi i == 3
    print(i, " ")                       # In ra: 1 2 4 5
end
println()

# Vòng lặp while dùng khi chưa biết trước số lần lặp (đặt trong hàm để tránh lỗi phạm vi biến)
function countdown(attempts::Int)
    while attempts > 0
        println("Còn $attempts lượt thử...")
        attempts -= 1
        if attempts == 1
            println("Dừng sớm bằng break!")
            break                       # Thoát khỏi vòng lặp ngay lập tức
        end
    end
end
countdown(3)
```

**Khi nào chọn cấu trúc nào?**
- Chọn **`if / elseif / else / end`** khi có nhiều nhánh điều kiện (khối `if` cũng trả về giá trị, ví dụ `label = if x > 0; "Dương"; else; "Âm hoặc 0"; end`).
- Chọn **toán tử 3 ngôi `điều_kiện ? A : B`** cho biểu thức gán ngắn gọn trên một dòng.
- Chọn **`for`** khi bạn biết trước tập giá trị cần duyệt (như `1:10` hay danh sách tên). Lưu ý quan trọng: trong Julia, dãy `1:5` lấy **cả đầu lẫn cuối** `[1, 2, 3, 4, 5]`, khác với `range(1, 5)` ở Python vốn dừng ở `4`.
- Chọn **`while`** khi vòng lặp phụ thuộc vào điều kiện biến đổi linh hoạt bên trong (như đọc dữ liệu cho tới khi gặp dòng kết thúc).
- Ngoài ra, Julia có cú pháp **dấu chấm (`.`)** để áp dụng phép toán lên từng phần tử của mảng mà không cần viết vòng lặp, ví dụ `[1, 2, 3] .* 10` cho kết quả `[10, 20, 30]`.

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hầu hết code Julia tốt đều nằm bên trong hàm. Hàm giúp tách nhỏ bài toán, tái sử dụng và giúp Julia chạy nhanh hơn rất nhiều so với code viết trôi nổi ngoài tệp. Mọi khối hàm chuẩn đều bắt đầu bằng `function` và kết thúc bằng `end` (không dùng ngoặc nhọn `{}` hay thụt lề bắt buộc như Python, dù thụt lề 4 dấu cách là quy ước đẹp nên giữ).

```julia
# 1. Hàm đầy đủ: tham số bắt buộc, tham số mặc định và tham số từ khóa (sau dấu ';')
function calculate_bill(
    price::Float64,
    quantity::Int = 1;                  # Tham số mặc định theo vị trí (trước dấu ';')
    discount::Float64 = 0.0,            # Tham số từ khóa (sau dấu ';'), gọi bằng tên
    tax::Float64 = 0.1
)
    subtotal = price * quantity * (1.0 - discount)
    total = subtotal * (1.0 + tax)
    return round(total; digits = 2)     # return trả về giá trị và thoát hàm
end

println("Hóa đơn 1: ", calculate_bill(100.0))                        # 110.0
println("Hóa đơn 2: ", calculate_bill(100.0, 2; discount = 0.2))     # 176.0

# 2. Hàm ngắn một dòng (Inline function) — rất phổ biến cho công thức toán
square(x) = x^2                         # Không cần ép kiểu, nhận mọi loại số
println("Bình phương của 5: ", square(5))

# 3. Trả về nhiều giá trị cùng lúc bằng Tuple
function min_and_max(nums)
    return (minimum(nums), maximum(nums))
end
lo, hi = min_and_max([12, 4, 29, 7])    # Giải nén (unpack) thành 2 biến lo=4, hi=29

# 4. Hàm ẩn danh (Lambda) với '->' và khối 'do ... end'
numbers = [1, -2, 3, -4, 5]
positives = filter(n -> n > 0, numbers)        # Giữ lại số dương: [1, 3, 5]
doubled = map(n -> n * 2, positives)           # Nhân đôi từng phần tử: [2, 6, 10]

# Cú pháp do-block thay cho hàm ẩn danh nhiều dòng ở đối số đầu tiên
squares_even = map(numbers) do n
    val = abs(n)
    return val^2
end

# 5. Quy ước dấu '!' và Multiple Dispatch cơ bản
items = [3, 1, 2]
sorted_copy = sort(items)               # Không có '!': tạo bản sao mới, items giữ nguyên [3, 1, 2]
sort!(items)                            # Có '!': sửa TRỰC TIẾP trên items thành [1, 2, 3]

# Cùng tên hàm describe() nhưng xử lý khác nhau tùy kiểu dữ liệu đầu vào
describe(v::Int) = "Số nguyên: $v"
describe(v::String) = "Chuỗi gồm $(length(v)) ký tự"
println(describe(10), " | ", describe("Julia"))
```

Điểm cần nắm vững về hàm trong Julia:
- **Dấu chấm phẩy `;` trong danh sách tham số**: Tham số đứng trước `;` truyền theo thứ tự; tham số đứng sau `;` (như `discount`, `tax`) là **tham số từ khóa (keyword arguments)** — người gọi bắt buộc truyền kèm tên (`discount = 0.2`) để mã rõ nghĩa và tránh nhầm thứ tự.
- **Không bắt buộc `return` ở dòng cuối**: Trong Julia, biểu thức cuối cùng trong hàm tự động là kết quả trả về; tuy vậy, viết rõ `return` giúp người mới đọc dễ theo dõi hơn và bắt buộc dùng khi muốn thoát hàm sớm.
- **Hậu tố `!` (bang)**: Bất kỳ hàm nào có dấu `!` ở cuối tên (như `push!`, `sort!`, `delete!`) đều là lời nhắc trực quan rằng hàm đó **sửa đổi trực tiếp dữ liệu gốc** truyền vào.
- **Dấu chấm gọi hàm trên mảng**: Bạn có thể biến bất kỳ hàm một biến nào thành hàm chạy trên cả mảng bằng dấu `.`, ví dụ `square.([2, 3, 4])` trả về `[4, 9, 16]`.

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Nếu bạn chuyển từ Python, C, Java hay JavaScript sang Julia, điều quan trọng nhất cần ghi nhớ ngay từ đầu là: **mọi chỉ mục mảng trong Julia bắt đầu từ `1`**, không phải `0`. Phần tử đầu tiên là `arr[1]`, và phần tử cuối cùng có từ khóa tiện lợi là `arr[end]`.

```julia
# 1. Vector (Mảng 1 chiều) — thêm, đọc, sửa, xóa (CRUD)
fruits = ["Táo", "Cam", "Xoài"]         # Vector{String}
empty_nums = Int[]                      # Khai báo mảng rỗng có kiểu phần tử là Int
println("Đầu: $(fruits[1]), Cuối: $(fruits[end])")  # Táo, Xoài

push!(fruits, "Ổi")                     # Thêm vào cuối mảng
insert!(fruits, 2, "Chuối")             # Chèn "Chuối" vào vị trí số 2
fruits[1] = "Lê"                        # Cập nhật phần tử đầu tiên
removed = pop!(fruits)                  # Lấy và xóa phần tử cuối ("Ổi")
deleteat!(fruits, 2)                    # Xóa phần tử tại vị trí số 2
println("Có Cam không? ", "Cam" in fruits)

# 2. Matrix (Mảng 2 chiều / Ma trận) — dùng dấu cách tách cột, dấu ';' tách hàng
grid = [1 2 3; 4 5 6]                   # Ma trận 2 hàng x 3 cột
println("Hàng 2, Cột 3: ", grid[2, 3])  # 6

# 3. Tuple & NamedTuple (Cấu trúc gói dữ liệu bất biến — không sửa được sau khi tạo)
point = (10, 20)                        # Truy cập: point[1] == 10
user = (name = "Lan", role = "Admin")   # NamedTuple truy cập bằng tên: user.name

# 4. Dict (Từ điển / Map lưu cặp Khóa => Giá trị)
prices = Dict("Cà phê" => 35, "Trà đào" => 45)
prices["Sinh tố"] = 50                  # Thêm mới hoặc ghi đè khóa "Sinh tố"
println("Giá trà: ", get(prices, "Trà đào", 0))      # 45 (trả về 0 nếu không tìm thấy khóa)
println("Giá bánh: ", get(prices, "Bánh mì", 0))     # 0 (an toàn, không gây KeyError)
delete!(prices, "Cà phê")               # Xóa khóa "Cà phê"

for (item, price) in prices
    println(" - $item: $(price)k")
end

# 5. Set (Tập hợp không chứa phần tử trùng lặp)
tags = Set(["julia", "code", "julia"])  # Chỉ còn 2 phần tử: "julia", "code"
push!(tags, "data")
println("Giao 2 tập hợp: ", intersect(tags, Set(["julia", "ai"])))  # Set(["julia"])

# 6. Xử lý chuỗi (String) thông dụng
raw_csv = "  An, Binh , Chi  "
parts = strip.(split(raw_csv, ","))     # Tách bằng ',' rồi cắt khoảng trắng từng phần tử
joined = join(parts, " | ")             # Nối mảng thành chuỗi: "An | Binh | Chi"
replaced = replace(joined, "Binh" => "Bình")
has_an = occursin("An", replaced)       # Kiểm tra chuỗi con có tồn tại không: true
println("$replaced (chứa 'An': $has_an)")
```

Lưu ý nhỏ khi làm việc với chuỗi tiếng Việt có dấu: hàm `length(s)` trả về **số ký tự** thực tế (ví dụ `length("Việt")` là `4`), nhưng chỉ số truy cập `s[i]` lại tính theo vị trí **byte UTF-8**. Vì ký tự có dấu tiếng Việt chiếm từ 2 đến 3 byte, đừng cắt chuỗi tiếng Việt bằng `s[1:3]` mà hãy dùng `first(s, 3)`, `last(s, 3)`, `split(...)` hoặc duyệt từng ký tự bằng `for ch in s`.

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

Khi chương trình lớn dần, bạn nên gom các dữ liệu liên quan thành `struct` (bản ghi dữ liệu), tách hàm ra tệp riêng hoặc gói trong `module`, và bọc các thao tác dễ phát sinh sự cố (như đọc tệp, ép kiểu dữ liệu người dùng) vào khối `try ... catch ... end`.

- **`struct` vs `mutable struct`**: Mặc định trong Julia, `struct` là **bất biến** (tạo ra rồi thì không gán lại từng trường được). Điều này giúp tránh lỗi vô tình thay đổi dữ liệu và chạy cực nhanh. Chỉ khi thực sự cần cập nhật từng trường tại chỗ, bạn mới thêm từ khóa `mutable struct`.
- **`module`, `include` và `using`**: Dùng `include("ten_tep.jl")` để nhúng mã từ một tệp khác. Dùng `module TenModule ... export ten_ham ... end` để đóng gói thư viện, và gọi `using .TenModule` (có dấu chấm `.` phía trước khi nạp module viết ngay trong dự án hiện tại) để sử dụng các hàm đã `export`.
- **Xử lý lỗi bằng `try / catch / finally`**: Nếu một dòng lệnh trong `try` ném ngoại lệ (như `parse(Int, "abc")`), chương trình nhảy xuống nhánh `catch err` để xử lý êm đẹp thay vì sập ngay lập tức. Khối `finally` (tùy chọn) luôn chạy dù có lỗi hay không (thích hợp để đóng tệp hoặc giải phóng tài nguyên).

```julia
# Tổ chức module và kiểu dữ liệu có thể cập nhật trường (mutable struct)
module WalletUtils
    export Wallet, deposit!
    mutable struct Wallet
        owner::String
        balance::Float64
    end
    function deposit!(w::Wallet, amount::Float64)
        amount > 0 || throw(ArgumentError("Số tiền nạp phải > 0"))
        w.balance += amount
    end
end

using .WalletUtils          # Dấu '.' nạp module định nghĩa ngay trong cùng tệp
w = Wallet("Minh", 100.0)
deposit!(w, 50.0)
println("Số dư của $(w.owner): $(w.balance)")   # 150.0
```

Dưới đây là một chương trình mini hoàn chỉnh (42 dòng) kết hợp đầy đủ biến, `struct`, hàm, vòng lặp, `Vector`, `Dict`, xử lý chuỗi, bắt lỗi `try/catch` và xuất báo cáo định dạng — giải quyết bài toán **phân tích và tổng hợp đơn hàng từ dữ liệu thô có lẫn dòng lỗi**:

```julia
struct Order
    id::String
    category::String
    amount::Float64
end

function parse_order(line::AbstractString)::Order
    parts = strip.(split(line, ","))
    length(parts) == 3 || throw(ArgumentError("Sai số cột: '$line'"))
    amount = parse(Float64, parts[3])
    amount > 0 || throw(ArgumentError("Số tiền phải > 0: $amount"))
    return Order(String(parts[1]), String(parts[2]), amount)
end

function summarize_orders(raw_lines::Vector{String})
    valid_orders = Order[]
    revenue_by_cat = Dict{String, Float64}()

    for (idx, line) in enumerate(raw_lines)
        try
            order = parse_order(line)
            push!(valid_orders, order)
            revenue_by_cat[order.category] = get(revenue_by_cat, order.category, 0.0) + order.amount
        catch err
            println("[Cảnh báo dòng $idx] Bỏ qua: ", sprint(showerror, err))
        end
    end

    total = sum(o -> o.amount, valid_orders; init = 0.0)
    high_count = count(o -> o.amount >= 200.0, valid_orders)
    println("\n=== BÁO CÁO ĐƠN HÀNG ($(length(valid_orders)) đơn hợp lệ) ===")
    for (cat, rev) in sort(collect(revenue_by_cat); by = last, rev = true)
        println(" - $cat: $(round(rev; digits = 2)) nghìn VND")
    end
    println("Tổng doanh thu: $(round(total; digits = 2)) nghìn VND (Đơn >= 200k: $high_count)")
end

sample_data = [
    "ORD01, Sách, 150.5", "ORD02, Thiết bị, 420.0",
    "ORD03, Sách, -50.0", "ORD04, Thiếu cột", "ORD05, Thiết bị, 180.25"
]
summarize_orders(sample_data)
```

Lưu đoạn mã trên thành `orders.jl` và chạy `julia orders.jl`: bạn sẽ thấy chương trình cảnh báo gọn gàng ở dòng 3 (số âm) và dòng 4 (thiếu cột) mà không bị dừng đột ngột, sau đó in ra bảng tổng kết doanh thu chính xác cho 3 đơn hợp lệ.

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Nhầm chỉ mục bắt đầu từ `0`**: Gọi `arr[0]` sẽ gây lỗi `BoundsError`. Luôn nhớ Julia đếm từ `1` (`arr[1]` là phần tử đầu, `arr[end]` là phần tử cuối).
2. **Dùng `+` để nối chuỗi hoặc `**` để lũy thừa**: Trong Julia, `"a" + "b"` và `2**3` đều báo lỗi `MethodError` / cú pháp. Hãy dùng `"a" * "b"` (hoặc nội suy `"$a$b"`) và `2^3`.
3. **Dùng nháy đơn `'...'` cho chuỗi**: Cặp nháy đơn chỉ dành cho đúng 1 ký tự (`'A'`). Chuỗi văn bản bắt buộc dùng nháy kép `"abc"`.
4. **Lỗi `UndefVarError` khi dùng biến ngoài hàm bên trong vòng `for` của tệp `.jl`**: Nếu viết `s = 0` ở đầu tệp rồi viết `for i in 1:5; s += i; end` ở bên ngoài hàm, Julia sẽ báo `s` chưa được định nghĩa trong vòng lặp. Cách khắc phục sạch nhất: **luôn đặt logic tính toán vào trong `function ... end`**, hoặc dùng hàm có sẵn như `sum(1:5)`.
5. **Cắt chuỗi tiếng Việt bằng chỉ số byte `s[1:3]`**: Ký tự UTF-8 có dấu chiếm nhiều byte nên dễ gây `StringIndexError`. Hãy dùng `first(s, 3)`, `split`, hoặc lặp trực tiếp `for ch in s`.
6. **Bất ngờ vì lần chạy đầu tiên hơi khựng**: Lần đầu chạy một hàm mới hoặc nạp gói lớn, Julia tốn khoảng 1–2 giây để biên dịch mã đó sang mã máy (hiện tượng TTFX); từ lần gọi thứ hai trong cùng phiên REPL, mã chạy với tốc độ gốc cực nhanh.
:::

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Bảng dưới đây tổng hợp các mẫu cú pháp Julia cốt lõi kèm giải nghĩa ngắn để bạn tra cứu tức thì khi viết mã hàng ngày.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi chạy, REPL & quản lý gói (`CLI`) | `julia app.jl` / `julia` / `julia -e 'using Pkg; Pkg.add("JSON3")'` | Thực thi script `.jl`, mở REPL tương tác hoặc cài gói qua `Pkg` tích hợp |
| Chú thích mã nguồn (*Comment*) | `# Ghi chú 1 dòng` / `#= Ghi chú nhiều dòng =#` | Phần chú thích được trình biên dịch bỏ qua hoàn toàn |
| Nhập thư viện, tệp & mô-đun | `using Printf` / `include("lib.jl")` / `module M; export f; end` | Nạp gói chuẩn/ngoài, nhúng mã tệp khác hoặc đóng gói không gian tên (`using .M` với module nội bộ) |
| Tạo biến & chú thích kiểu | `x = 10` / `name::String = "An"` | Gán trực tiếp không cần `var`/`let`; hỗ trợ gán chú thích kiểu `::T` bên trong hàm |
| Khai báo hằng số | `const TAX_RATE = 0.1` | Khai báo hằng ở phạm vi toàn cục/module (cố định kiểu để JIT sinh mã máy tối ưu) |
| Kiểu cơ bản & giá trị rỗng | `42` (`Int64`), `3.14` (`Float64`), `3.14f0` (`Float32`), `'A'` (`Char`), `"abc"`, `nothing` | Nháy đơn `'A'` chỉ cho 1 ký tự; chuỗi dùng `"..."`; kiểm tra rỗng bằng `isnothing(x)` |
| Ép kiểu & chuyển đổi tường minh | `parse(Int, "42")` / `round(Int, 3.7)` / `Float64(x)` / `string(x)` | Đọc số từ chuỗi (`tryparse` để trả `nothing` nếu sai); dùng `round`/`floor`/`ceil` cho số thực |
| Nhập / Xuất & nội suy chuỗi (`I/O`) | `s = strip(readline())` / `println("Tổng: $(a + b)")` / `@printf("%.2f\n", x)` | Đọc 1 dòng từ bàn phím; nội suy biến/biểu thức bằng `$` hoặc định dạng kiểu C với `@printf` |
| Xử lý chuỗi phổ biến | `"A" * "B"` / `strip.(split(s, ","))` / `join(v, "-")` / `first(s, 3)` | Nối chuỗi dùng `*` (không dùng `+`); cắt chuỗi tiếng Việt UTF-8 bằng `first`/`split`, tránh `s[1:3]` |
| Rẽ nhánh điều kiện & 3 ngôi | `if c1 ... elseif c2 ... else ... end` / `ok ? "Đạt" : "Trượt"` | `elseif` viết liền và đóng khối bằng `end`; toán tử 3 ngôi bắt buộc có dấu cách quanh `?` và `:` |
| Vòng lặp & phát tán dấu chấm | `for i in 1:5 ... end` / `while c ... end` / `[1, 2, 3] .* 10` | Dãy `1:5` lấy cả 1 và 5 (`break`/`continue`); dấu chấm `.` áp dụng phép toán lên cả mảng |
| Định nghĩa hàm & quy ước `!` | `function f(x::Int, k=1; tax=0.1) ... end` / `sq(x) = x^2` | Tham số từ khóa đặt sau `;`; biểu thức cuối tự trả về; hậu tố `!` báo hàm sửa trực tiếp đối số |
| Hàm ẩn danh (`Lambda` & `do`) | `map(x -> x * 2, arr)` / `map(arr) do x; ...; end` | Viết lambda ngắn với `->`; dùng khối `do ... end` khi hàm truyền vào dài nhiều dòng |
| Đa phân phối (`Multiple Dispatch`) | `show_v(x::Int) = "Số: $x"; show_v(x::String) = "Chữ: $x"` | Cùng tên hàm nhưng Julia tự chọn phương thức khớp với kiểu đối số lúc chạy |
| Kiểu tự định nghĩa (`struct`) | `struct User; name::String; end` / `mutable struct W; bal::Float64; end` | `struct` mặc định bất biến và tối ưu; thêm `mutable` nếu cần sửa giá trị các trường |
| Mảng (`Vector` & `Matrix`) | `v = ["A", "B"]; push!(v, "C"); v[1]; v[end]` / `[1 2; 3 4]` | Chỉ mục luôn đếm từ `1` (không phải `0`); `Int[]` tạo mảng rỗng định kiểu; `v[end]` là phần tử cuối |
| Từ điển (`Dict`) | `d = Dict("a" => 1); d["b"] = 2; get(d, "c", 0); delete!(d, "a")` | Lưu cặp khóa–giá trị; dùng `get(d, k, mac_dinh)` đọc an toàn không gây `KeyError` |
| Tập hợp (`Set`) & Bộ (`NamedTuple`) | `Set([1, 2, 1])` / `u = (name = "An", role = "Dev"); u.name` | `Set` loại trùng và hỗ trợ `intersect`; `NamedTuple` bất biến đọc trường gọn qua dấu `.` |
| Xử lý ngoại lệ (`try / catch`) | `try ... catch err ... finally ... end` / `x > 0 \|\| throw(ArgumentError("Sai"))` | Bắt lỗi lúc chạy bằng `try/catch`, dọn tài nguyên trong `finally` và ném lỗi qua `throw(...)` |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã đọc hiểu và tự gõ chạy được toàn bộ ví dụ ở Chương 0, bạn đã có đủ vốn cú pháp để bước vào phần chuyên sâu kỹ thuật của cuốn sách:
- **Chương 1 (Cú pháp Cốt lõi)**: Đi sâu vào quy tắc phạm vi biến, phân cấp kiểu (`abstract type`, `struct` tham số hóa `{T}`) và cách số nguyên tràn ở tầng phần cứng.
- **Chương 2 (Idioms Độc bản)**: Khám phá ba "vũ khí" làm nên tên tuổi của Julia: Đa phân phối (Multiple Dispatch), hợp nhất vòng lặp dấu chấm (Dot-Broadcast Fusion) và Macro hợp vệ sinh kiểu Lisp.
- **Chương 3 (Lỗi, Module & Toolchain 2026)**: Quản lý môi trường chuyên nghiệp với `juliaup`, `Pkg`, tối ưu thời gian nạp bằng `PrecompileTools`, kiểm tĩnh bằng `JET.jl` và xử lý lỗi hiệu năng cao.
- **Chương 4 (Ánh xạ Bộ nhớ & Runtime)**: Giải phẫu cách dữ liệu nằm trên Stack/Heap, bố cục mảng theo cột (`column-major`), bộ biên dịch LLVM JIT và cách né "vực thẳm" hiệu năng Type Instability.
- **Chương 5 (Đồng thời & FFI)**: Lập trình đa luồng (`Threads.@spawn`), chạy nhân tính toán trên GPU và gọi thẳng thư viện C/Fortran không tốn chi phí qua `@ccall`.
- **Chương 6 (Phản biện & Đánh đổi 2026)**: Đánh giá thẳng thắn nhược điểm của Julia (TTFX, tạm dừng GC, biên dịch binary gọn nhẹ với `juliac --trim`) để quyết định khi nào nên — và không nên — dùng Julia trong thực tế.
:::
