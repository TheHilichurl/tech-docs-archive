# Chương 0: Cẩm nang Cú pháp Thực tế Ruby — Từ Số 0 đến Tự viết Chương trình

Ruby (3.3 / 3.4) nổi tiếng với cú pháp tự nhiên: không cần `;`, không cần hàm `main()`, và mọi giá trị đều là đối tượng. Dù bạn mới học hay chuyển từ Python, JS, Java, C#, chương này giúp bạn hiểu rõ **từng từ khóa, ký hiệu** để tự viết chương trình chạy ngay trước khi đi sâu vào Chương 1–6.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Tệp Ruby có đuôi `.rb`. Bạn không cần `import` thư viện nào để in chữ hay đọc bàn phím — hàm I/O luôn sẵn sàng.

**Lệnh chạy trên terminal:**
- Kiểm tra phiên bản: `ruby -v` (`3.3` hoặc `3.4`).
- Chạy tệp: `ruby hello.rb`.
- Thử nhanh từng dòng: gõ `irb` để mở REPL tương tác; gõ `exit` để thoát.

```ruby
# Dấu `#` mở comment một dòng: trình thông dịch bỏ qua phần chữ phía sau.

=begin
Comment nhiều dòng: `=begin` và `=end` phải đặt sát lề trái (không thụt dòng).
=end

puts "Xin chào thế giới Ruby!"     # `puts`: in chuỗi + tự xuống dòng (\n)
print "Nhập tên của bạn: "         # `print`: in KHÔNG xuống dòng để chờ nhập cùng dòng

# `gets` đọc cả phím Enter (\n); `.to_s` tránh lỗi khi EOF; `.chomp` xóa \n cuối dòng
user_name = gets.to_s.chomp
user_name = "Bạn mới" if user_name.empty?

score = 8.7654
puts "Chào #{user_name}! Điểm: #{format('%.2f', score)}" # `#{...}` nội suy biểu thức
p user_name                        # `p`: in giá trị thô kèm ngoặc kép để debug nhanh
```

**Giải nghĩa ký hiệu:**
- **`puts` vs `print` vs `p`**: `puts` xuống dòng; `print` giữ con trỏ cùng dòng (hợp lời nhắc nhập liệu); `p` gọi `.inspect` giúp soi khoảng trắng thừa, `nil` và kiểu dữ liệu.
- **`gets.chomp`**: Gõ `Minh` rồi Enter sẽ thành `"Minh\n"`. Thiếu `.chomp`, phép so sánh `user_name == "Minh"` sẽ sai. Dùng `gets.to_s.chomp` (hoặc `gets&.chomp`) để không lỗi khi đóng luồng nhập.
- **`#{...}`**: Nội suy chuỗi — chỉ hoạt động trong ngoặc kép `"..."`.

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Ruby **không có từ khóa khai báo biến** (`let`, `var`). Chỉ cần `ten_bien = gia_tri`, Ruby tự suy kiểu từ giá trị bên phải.

**Quy ước đặt tên:**
- **Biến cục bộ (`snake_case`)**: Chữ thường nối bằng `_` (`total_price`).
- **Hằng số (`UPPER_CASE`)**: Bắt đầu bằng chữ hoa (`VAT_RATE = 0.08`). Ruby chỉ cảnh báo nếu gán đè; dùng `.freeze` để khóa nội dung chuỗi/mảng.
- **Biến đối tượng (`@var`)**: Lưu trạng thái riêng của đối tượng trong `class` (Mục 6).

**Kiểu dữ liệu cốt lõi & ép kiểu:**
1. **`Integer`**: Số nguyên tùy kích thước (`42`, `1_000_000`). **Lưu ý:** `7 / 2` ra `3` (chia nguyên); muốn chia thực phải viết `7.0 / 2` hoặc `7.fdiv(2)`.
2. **`Float`**: Số thực (`3.14`).
3. **`true` / `false` & `nil`**: `nil` là giá trị rỗng (giống `null`/`None`), kiểm tra bằng `.nil?`.
4. **Quy tắc chân trị vàng**: Chỉ `false` và `nil` là sai (`falsy`). Số `0`, `""` và `[]` đều là **ĐÚNG (`truthy`)**!
5. **`String`**: Ngoặc kép `"..."` hỗ trợ `#{...}` và `\n`; ngoặc đơn `'...'` giữ nguyên ký tự thô.
6. **`Symbol` (`:ten`)**: Nhãn bất biến gọn nhẹ (`:pending`, `:admin`), ưu tiên làm khóa `Hash` và trạng thái.

Ruby có **kiểu động mạnh**: `"Tuổi: " + 20` ném `TypeError`. Phải chuyển kiểu tường minh bằng `.to_i`, `.to_f`, `.to_s`, `.to_sym` (dùng `Integer("42")` khi cần kiểm tra chuỗi số chặt chẽ).

```ruby
product_name = "Tai nghe Bluetooth"
quantity = 2                       # Integer
unit_price = 450_000               # Dấu `_` giúp dễ đọc số lớn
discount = 0.1                     # Float
is_member = true
promo_code = nil                   # Giá trị rỗng

VAT_RATE = 0.08
STORE_NAME = "TechShop VN".freeze

puts "Cửa hàng #{STORE_NAME}\nSản phẩm: #{product_name}"
puts 'Đường dẫn thô: C:\Users\Giang\notes.txt' # Ngoặc đơn không diễn giải \
puts "5 / 2 = #{5 / 2} | 5.0 / 2 = #{5.0 / 2}"

raw_qty = "3"
total_items = raw_qty.to_i + quantity
puts "Tổng số lượng: " + total_items.to_s       # Phải .to_s khi nối bằng `+`

order_status = :pending
puts "Chưa có mã (#{order_status})" if promo_code.nil?
puts "0 và chuỗi rỗng vẫn là truthy!" if 0 && ""
```

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

**Toán tử chính:**
- **Số học & gán**: `+`, `-`, `*`, `/`, `%`, `**` (lũy thừa); `+=`, `-=`, **`||=`** (gán mặc định nếu biến là `nil`/`false`). Không có `++`/`--` (dùng `i += 1`).
- **So sánh & logic**: `==`, `!=`, `<`, `>`, `<=`, `>=`, `<=>` (trả về `-1`/`0`/`1`), `&&`, `||`, `!`. Tránh `and`/`or` trong biểu thức gán vì khác độ ưu tiên.
- **Safe Navigation (`&.`)**: `user&.name` trả về `nil` nếu `user` là `nil` (không crash).
- **Khoảng (`Range`)**: `1..5` gồm `5`; `1...5` dừng ở `4`.

**Rẽ nhánh & Vòng lặp — Chọn thế nào:**
- **`if / elsif / else / end`**: Viết đúng **`elsif`** (không phải `elif`/`else if`). Dùng `unless` cho phủ định đơn, `cond ? a : b` cho biểu thức ngắn, hoặc hậu tố (`puts "OK" if ready`).
- **`case ... when ... else ... end`**: Hỗ trợ `Range` (`when 8.0..10.0`), không cần `break`, và trả về giá trị.
- **Duyệt mảng / lặp N lần (Ưu tiên)**: Dùng `.each`, `.each_with_index`, `.times`, `.upto` (tránh `for x in arr` vì rò rỉ biến `x`).
- **Lặp điều kiện**: Dùng `while`, `until`, `loop do ... break if ... end`.
- **Điều khiển lượt**: `break` thoát vòng lặp; **`next`** sang lượt kế tiếp (giống `continue`).

```ruby
score = 7.8
verified = true
nickname = nil

display_name = nickname&.strip
display_name ||= "Khách ẩn danh"
puts "Xin chào #{display_name}"

if score >= 8.5 && verified
  puts "Xuất sắc"
elsif score >= 5.0
  puts "Đạt"
else
  puts "Không đạt"
end
puts "Cần xác thực tài khoản" unless verified

rank = case score
       when 9.0..10.0 then "Hạng S"
       when 7.5...9.0 then "Hạng A"   # Không gồm 9.0
       else "Hạng B"
       end
puts "Xếp hạng: #{rank}"

3.times { |step| puts "Nhịp #{step + 1}" }

%w[Ruby Python Go].each_with_index do |lang, idx|
  next if lang == "Python"            # `next` = `continue`
  puts "##{idx + 1}: #{lang}"
end

attempt = 0
while attempt < 10
  attempt += 1
  break if attempt == 3
end
puts "Dừng ở lần thử #{attempt}"
```

---

## 4. Định nghĩa Hàm (Function/Method) & Tham số

Hàm trong Ruby gọi là **phương thức**, khai báo bằng `def ten_ham ... end`.

**Bốn quy tắc thực chiến:**
1. **Trả về ngầm định**: Biểu thức cuối cùng trong hàm tự động được trả về; dùng `return` khi cần thoát sớm.
2. **Hậu tố `?` và `!`**: `?` (`adult?`, `empty?`) trả về `true`/`false`; `!` (`sort!`, `strip!`) sửa trực tiếp dữ liệu gốc.
3. **Tham số đa dạng**: Mặc định (`rate = 0.1`), **từ khóa (`amount:, rate: 0.1`)** tránh nhầm thứ tự, `*args` gom thành `Array`, và trả về nhiều giá trị qua `[a, b]`.
4. **Block & Lambda**: Block (`{ |x| ... }` hoặc `do ... end`) truyền kèm lời gọi hàm và chạy qua `yield` (kiểm tra `block_given?`). Lambda (`->(x) { ... }`) là hàm ẩn danh lưu vào biến, nhớ biến ngoài (**closure**) và gọi bằng `.call(...)`.

```ruby
def discount_eligible?(total, is_vip = false)
  return true if is_vip            # Thoát sớm
  total >= 500_000                 # Tự động trả về giá trị dòng cuối
end

def calculate_tax(amount:, rate: 0.1)
  (amount * rate).round
end

def min_max(*nums)
  return [nil, nil] if nums.empty?
  [nums.min, nums.max]
end

def with_banner(title)
  puts "--- #{title} ---"
  yield if block_given?            # Chạy khối mã truyền kèm
  puts "--- Kết thúc ---"
end

currency = "VND"
format_money = ->(val) { "#{val} #{currency}" } # Lambda closure

puts "Giảm giá? #{discount_eligible?(350_000, true)}"
tax = calculate_tax(amount: 800_000, rate: 0.08)
puts "Thuế: #{format_money.call(tax)}"

lo, hi = min_max(14, 3, 29, 8)
puts "Min=#{lo}, Max=#{hi}"
with_banner("Kiểm tra") { puts "Đang chạy trong block!" }
```

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

- **`Array`**: Tạo `[1, 2]` hoặc `%w[ruby go]`. Đọc `arr[0]`, `arr[-1]` (cuối mảng), `arr[1..2]`. Thêm cuối `arr << 4`, xóa `delete` / `delete_at`. Biến đổi với `.select` (lọc), `.reject`, `.map`, `.find`, `.sum`, `.uniq`.
- **`Hash`**: Ưu tiên khóa `Symbol` `{ name: "An" }` (hoặc `=>` cho chuỗi `{ "Key" => 1 }`). Thêm `h[:role] = :dev`, xóa `h.delete(:age)`. Đọc an toàn bằng `h.fetch(:role, :guest)` và `h.dig(:a, :b)`.
- **`Set`**: `require "set"` (tự nạp từ 3.2+), khử trùng lặp, hỗ trợ `.add`, `.include?`, hợp `|`, giao `&`, hiệu `-`.
- **Record (`Data.define`) & Giải nén**: Giải nén mảng `host, port = ["127.0.0.1", 8080]`; dùng `Data.define(:name, :role)` (3.2+) tạo bản ghi bất biến có tên trường.
- **Chuỗi (`String`)**: `.strip`, `.split`, `.join`, `.include?`, `.start_with?` / `.end_with?`, `.sub` / `.gsub`, `.upcase` / `.downcase`, `.length` (ký tự) vs `.bytesize` (byte). Cú pháp `&:strip` viết tắt cho `{ |s| s.strip }`.

```ruby
require "set"

langs = %w[ruby python js]            # => ["ruby", "python", "js"]
langs << "go"
langs[1] = "elixir"
langs.delete("js")
puts "Cuối mảng: #{langs[-1]} | Độ dài: #{langs.size}"

prices = [100_000, 250_000, 80_000]
discounted = prices.select { |p| p >= 100_000 }.map { |p| (p * 0.9).to_i }
puts "Sau giảm 10%: #{discounted.inspect}"

server = { host: "api.local", limits: { rpm: 1200 } }
server[:env] = :production
timeout = server.fetch(:timeout, 30)   # Mặc định 30 nếu thiếu khóa
puts "Host=#{server[:host]}, timeout=#{timeout}s, RPM=#{server.dig(:limits, :rpm)}"

team_a = Set["alice", "bob", "alice"]
team_b = Set["bob", "charlie"]
puts "Chung: #{(team_a & team_b).to_a}"

Member = Data.define(:name, :role)
lead = Member.new(name: "Lan", role: :maintainer)

raw = "  lan@example.com ,  ruby ; sql ; docker  "
email, skills_str = raw.strip.split(",").map(&:strip)
skills = skills_str.split(";").map(&:strip).join(" / ")
puts "#{lead.name} (#{lead.role}) -> #{email.downcase} | #{skills.upcase}"
```

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

- **`class` & `module`**: `initialize` chạy khi gọi `.new(...)`, `@var` là biến đối tượng, `attr_reader` / `attr_accessor` tự tạo hàm đọc/ghi. `module` tạo namespace (`App::Parser`) hoặc Mixin (`include TenModule`).
- **Nạp tệp**: `require "json"` cho thư viện chuẩn/gem; `require_relative "lib/helper"` cho tệp nội bộ.
- **Xử lý lỗi (`begin ... rescue ... ensure ... end` & `raise`)**: Tương ứng `try / catch / finally` và `throw`. Bắt lớp cụ thể hoặc `rescue => e` (`StandardError`), **không** viết `rescue Exception => e` vì chặn cả `Ctrl+C`.

```ruby
require "json"

module JsonExportable
  def to_json_line
    JSON.generate(to_h)
  end
end

class Wallet
  include JsonExportable
  attr_reader :owner, :balance

  def initialize(owner, balance = 0)
    @owner = owner
    @balance = balance
  end

  def withdraw(amount)
    raise ArgumentError, "Số tiền rút phải > 0" if amount <= 0
    raise "Số dư không đủ!" if amount > @balance
    @balance -= amount
  end

  def to_h
    { owner: @owner, balance: @balance }
  end
end

wallet = Wallet.new("Hùng", 300_000)
begin
  wallet.withdraw(500_000)
rescue ArgumentError => e
  puts "Lỗi đầu vào: #{e.message}"
rescue StandardError => e
  puts "Giao dịch thất bại: #{e.message}"
ensure
  puts "Số dư hiện tại: #{wallet.to_json_line}"
end
```

### Bài tập Tổng hợp Hoàn chỉnh (`ruby expense_report.rb`)

```ruby
# Phân tích & thống kê chi tiêu từ dữ liệu thô
require "set"
VALID_CATEGORIES = Set["ăn uống", "di chuyển", "học tập", "giải trí"].freeze
Expense = Data.define(:category, :amount, :note)

def parse_expense(raw_line)
  parts = raw_line.split("|").map(&:strip)
  raise ArgumentError, "Sai định dạng (cần 3 cột)" if parts.size != 3
  category, raw_amount, note = parts
  raise ArgumentError, "Danh mục lạ: '#{category}'" unless VALID_CATEGORIES.include?(category)
  amount = Integer(raw_amount)
  raise ArgumentError, "Số tiền phải > 0" if amount <= 0
  Expense.new(category: category, amount: amount, note: note)
end

raw_records = [
  "# Dòng chú thích này sẽ bị bỏ qua",
  "ăn uống | 65000 | Cơm trưa văn phòng",
  "học tập | 320000 | Sách lập trình Ruby",
  "ăn uống | -15000 | Lỗi số âm",
  "mua sắm | 150000 | Danh mục chưa hỗ trợ",
  "di chuyển | 45000 | Xăng xe và gửi xe",
  "giải trí | 120000 | Vé xem phim"
]

totals_by_cat = Hash.new(0)
valid_items = []
raw_records.each_with_index do |line, idx|
  next if line.strip.empty? || line.start_with?("#")
  begin
    item = parse_expense(line)
    valid_items << item
    totals_by_cat[item.category] += item.amount
  rescue ArgumentError => e
    warn "[Bỏ qua dòng #{idx + 1}] #{e.message}"
  end
end

puts "\n=== BÁO CÁO CHI TIÊU (#{valid_items.size} khoản hợp lệ) ==="
totals_by_cat.sort_by { |_cat, sum| -sum }.each do |cat, sum|
  puts format("  %-12s : %10d VND", cat, sum)
end
puts "Tổng cộng      : #{format('%10d VND', totals_by_cat.values.sum)}"
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Nghĩ `0` và `""` là sai (falsy)**: Trong Ruby chỉ `false` và `nil` là sai; kiểm tra rỗng bằng `.empty?` hoặc `> 0`.
2. **Chia 2 số nguyên mất phần lẻ**: `5 / 2` ra `2` — viết `5.0 / 2` hoặc `.fdiv` để ra `2.5`.
3. **Nhầm từ khóa điều khiển**: Ruby dùng `elsif` (không phải `elif`/`else if`) và `next` (không phải `continue`).
4. **Cộng chuỗi với số bằng `+`**: `"Tổng: " + 10` gây `TypeError`; dùng `"Tổng: #{total}"`.
5. **Quên `.chomp` sau `gets`**: Dữ liệu đọc từ bàn phím luôn dính `\n`; hãy viết `gets.to_s.chomp`.
6. **Lệch `Symbol` và `String` trong `Hash`**: Với `{ name: "An" }`, khóa là `:name` — gọi `h["name"]` trả về `nil`.
:::

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Cheat Sheet Hàng ngày)

| Mục đích thực tế | Cú pháp mẫu | Giải thích ngắn gọn |
| --- | --- | --- |
| Chạy script / REPL | `ruby app.rb` / `irb` | Chạy tệp `.rb` hoặc mở shell tương tác |
| Nhập/xuất dòng lệnh | `name = gets.to_s.chomp` | Đọc bàn phím và xóa ký tự xuống dòng `\n` |
| Nội suy chuỗi | `"Tổng: #{qty * price}"` | Tính biểu thức trong ngoặc kép, tự gọi `.to_s` |
| Biến & hằng số | `age = 25` / `MAX_TRY = 3` | Biến `snake_case`; hằng số viết hoa chữ đầu |
| Chuỗi vs Symbol | `"Hà Nội"` vs `:pending` | Chuỗi cho văn bản; Symbol làm nhãn/khóa `Hash` |
| Chia thực & ép kiểu | `7.0 / 2` / `"42".to_i` | Cần 1 vế `Float` để chia lẻ; ép bằng `.to_i`, `.to_f` |
| Rẽ nhánh điều kiện | `if ... elsif ... else ... end` | Dùng `elsif`; `unless` cho phủ định đơn |
| Rẽ nhánh nhiều nhánh | `case x when 1..5 ... end` | Khớp giá trị hoặc `Range` và trả về kết quả |
| Gọi an toàn khi `nil` | `user&.name` | Trả về `nil` thay vì lỗi nếu `user` là `nil` |
| Vòng lặp chuẩn Ruby | `3.times` / `items.each do ... end` | Lặp N lần hoặc duyệt tập hợp không cần biến đếm |
| Bỏ qua / thoát vòng | `next if skip` / `break if done` | `next` = `continue`; `break` thoát vòng lặp |
| Hàm & tham số từ khóa | `def pay(amount:, fee: 0) ... end` | Tham số rõ nghĩa; dòng cuối tự động trả về |
| Lambda (Closure) | `fn = ->(x) { x * 2 }; fn.call(5)` | Hàm ẩn danh lưu vào biến, nhớ biến ngoài |
| Mảng & Hash an toàn | `arr << 4` / `h.dig(:a, :b)` | `<<` thêm cuối `Array`; `.dig` đọc lồng an toàn |
| Bắt lỗi ngoại lệ | `begin ... rescue => e ... end` | Tương đương `try/catch`; mặc định bắt `StandardError` |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
- **Chương 1 (Cú pháp Cốt lõi)**: Mô hình "mọi thứ là đối tượng", `Data.define`, **Pattern Matching** (`case ... in`), chilled strings và tham số `it` (Ruby 3.4).
- **Chương 2 (Idioms Đặc trưng)**: Giải mã `Proc`, `Eigenclass` và cách xây dựng DSL kiểu Rails/RSpec từ Block/Lambda.
- **Chương 3 (Lỗi, Module & Toolchain 2026)**: Ngoại lệ thực chiến, **Zeitwerk**, parser **Prism** và **RBS/Sorbet**.
- **Chương 4–6 (Nội tại Runtime, Đồng thời & Phản biện)**: Máy ảo YARV, trình biên dịch **YJIT**, `Thread`/`Fiber`/`Ractor`, cầu nối C/FFI và đánh đổi hiệu năng.
:::
