# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Ruby (phiên bản 3.3 và 3.4) là một ngôn ngữ hướng đối tượng thuần túy (pure object-oriented), kiểu động mạnh (strongly, dynamically typed) và ưu tiên tính biểu đạt ở tầng biểu thức (expression-oriented). Khác với Python hay JavaScript — nơi tồn tại ranh giới giữa kiểu nguyên thủy (primitive) và đối tượng hộp (boxed object), hoặc giữa câu lệnh (statement) và biểu thức (expression) — Ruby đẩy toàn bộ cú pháp về một mô hình thống nhất: **mọi giá trị đều là đối tượng, mọi phép toán đều là lời gửi thông điệp (message send), và hầu hết cấu trúc điều khiển đều trả về giá trị**.

---

## 1. Mô hình Đối tượng Thuần túy, Biến, Hằng số & Bất biến

Trong Ruby, số nguyên, giá trị luận lý, `nil`, lớp, và thậm chí chính phương thức đều là đối tượng có lớp thực thụ (`3.class #=> Integer`, `nil.class #=> NilClass`, `true.class #=> TrueClass`, `"a".method(:upcase).class #=> Method`). Các toán tử như `+`, `*`, `[]`, `==`, `<=>` không phải từ khóa đặc biệt mà là cú pháp đường hóa (syntactic sugar) cho lời gọi phương thức: `1 + 3` tương đương tuyệt đối với `1.+(3)` (dù CRuby VM có tối ưu hóa đường nhanh cho phép toán số học chừng nào các lớp lõi chưa bị ghi đè).

Quy tắc chân trị (truthiness) của Ruby cực kỳ chặt chẽ và khác biệt với C, Python hay JavaScript: **chỉ duy nhất `false` và `nil` mang giá trị sai (falsy)**. Mọi giá trị khác — bao gồm số `0`, chuỗi rỗng `""`, mảng rỗng `[]`, và hash rỗng `{}` — đều mang giá trị đúng (truthy).

Ruby phân biệt tầm vực (scope) của định danh trực tiếp bằng ký tự đầu (sigil) thay vì từ khóa khai báo như `let`/`var`:

- **Biến cục bộ (`snake_case`)**: Tồn tại trong phạm vi từ vựng của phương thức, block, thân lớp hoặc module; được cấp phát trên khung thực thi (environment/stack frame) của YARV.
- **Biến thực thể (`@var`)**: Gắn với đối tượng `self` hiện tại. Đọc một biến thực thể chưa gán không ném lỗi mà trả về `nil` (gây cảnh báo khi bật `-w`).
- **Biến lớp (`@@var`)**: Chia sẻ xuyên suốt **toàn bộ cây kế thừa** giữa lớp cha và mọi lớp con. Đây là nguồn lỗi phổ biến; trong mã nguồn sản xuất, kỹ sư Ruby luôn thay bằng **class instance variable** (`@var` khai báo ở mức thân lớp).
- **Biến toàn cục (`` `$var` ``)**: Có hiệu lực toàn tiến trình (ví dụ `` `$LOAD_PATH` ``, `` `$stdout` ``, `` `$!` `` chứa ngoại lệ hiện tại). Một số biến đặc biệt như `` `$~` `` (MatchData của biểu thức chính quy) hay `` `$!` `` thực chất là **fiber-local** chứ không phải process-global.
- **Hằng số (`UPPER_CASE` hoặc `PascalCase`)**: Mọi định danh bắt đầu bằng chữ hoa đều là hằng số — bao gồm cả tên `Class` và `Module`. Lưu ý quan trọng: Ruby **không** cấm gán lại hằng số (chỉ phát cảnh báo `already initialized constant`) và cũng **không** tự động đóng băng đối tượng mà hằng số tham chiếu tới.

Để đạt tính bất biến thực sự (immutability), Ruby cung cấp ba cơ chế trọng tâm ở bản 3.3/3.4:
1. **`# frozen_string_literal: true`**: Magic comment ở đầu tệp biến mọi chuỗi literal trong tệp thành đối tượng bất biến dùng chung (deduplicated), loại bỏ hàng triệu cấp phát dư thừa trên vòng lặp nóng. Từ Ruby 3.4, khi không khai báo comment này, chuỗi literal mặc định trở thành **chilled strings** — hành xử như mutable để giữ tương thích ngược nhưng phát cảnh báo deprecation khi bị sửa đổi trực tiếp (`<<`, `gsub!`), mở đường cho việc đóng băng mặc định ở Ruby 4.0.
2. **`Object#freeze`**: Gắn cờ `FL_FREEZE` vào header của đối tượng (shallow freeze); mọi thao tác đột biến sau đó ném `FrozenError`.
3. **`Data.define`** (ra mắt từ 3.2, hoàn thiện ở 3.3/3.4): Định nghĩa lớp đối tượng giá trị bất biến (immutable value object) gọn nhẹ, hỗ trợ cả tham số vị trí lẫn từ khóa, sinh sẵn `==`, `eql?`, `hash`, `with` (copy-on-update) và pattern matching `deconstruct`/`deconstruct_keys`, khắc phục hoàn toàn sự lỏng lẻo có thể đột biến của `Struct`.

```ruby
# frozen_string_literal: true

# Data.define tạo value object bất biến, hỗ trợ copy-with và pattern matching
Endpoint = Data.define(:host, :port, :tls) do
  def uri
    scheme = tls ? "https" : "http"
    "#{scheme}://#{host}:#{port}"
  end
end

primary = Endpoint.new(host: "api.internal", port: 443, tls: true)
staging = primary.with(host: "staging.internal") # Tạo bản sao bất biến mới

# Chuỗi literal đã bị đóng băng nhờ magic comment; dùng dấu `+` đơn ngôi để tạo bản mutable
buffer = +"GET /health HTTP/1.1\r\n"
buffer << "Host: #{staging.host}\r\n\r\n"

# Truthiness nghiêm ngặt: 0 và "" đều là truthy
[nil, false, 0, "", []].map { |v| !!v }
# => [false, false, true, true, true]

# Hằng số cần freeze tường minh nếu chứa cấu trúc có thể đột biến
DEFAULT_HEADERS = { "Accept" => "application/json" }.freeze
```

---

## 2. Hệ kiểu Động Mạnh, Chuỗi, Encoding & Collection Cốt lõi

Ruby là ngôn ngữ **kiểu động mạnh (strongly typed)**: runtime không bao giờ âm thầm ép kiểu qua lại giữa số và chuỗi. Phép toán `"count: " + 3` ném `TypeError: no implicit conversion of Integer into String` thay vì nối chuỗi như JavaScript. Ngôn ngữ tách bạch rạch ròi hai giao thức chuyển đổi kiểu:

- **Chuyển đổi tường minh (`to_s`, `to_i`, `to_f`, `to_a`, `to_h`, `to_sym`)**: Mọi đối tượng có thể cài đặt để biểu diễn dạng tương đương (ví dụ `3.to_s #=> "3"`, `"42abc".to_i #=> 42`). Nội suy chuỗi `"#{expr}"` luôn gọi `expr.to_s`.
- **Chuyển đổi ngầm định (`to_str`, `to_int`, `to_ary`, `to_hash`, `to_proc`, `to_io`)**: Chỉ các đối tượng thực sự *đóng vai trò* (act like) kiểu đích mới cài đặt. Các phương thức C lõi của CRuby (như `String#+`, `File.open`, `Array#[]`) chỉ kiểm tra giao thức ngầm định để bảo toàn an toàn kiểu vịt (duck typing).

:::concept Pure Message Passing & Giao thức Ép kiểu Ngầm (`to_str`/`to_int`) vs Tường minh (`to_s`/`to_i`)
Thay vì dựa vào kế thừa lớp (nominal subtyping như `is_a?(String)`), Ruby xây dựng đa hình xoay quanh tập thông điệp đối tượng phản hồi. Tuy nhiên, nếu mọi phương thức đều gọi `to_s`, lỗi truyền nhầm kiểu (ví dụ truyền `nil` vào hàm nối chuỗi) sẽ bị che giấu thành `""`. Giao thức hai tầng giải quyết triệt để vấn đề này: đối tượng như `Pathname` hay một lớp `SafeBuffer` tùy chỉnh có thể cài `to_str` để tương thích liền mạch với `String#+` mà không cần kế thừa `String`, trong khi `Integer` hay `NilClass` cố ý **không** định nghĩa `to_str` để đảm bảo fail-fast bằng `TypeError`.
:::

Ở tầng dữ liệu chuỗi, `String` trong Ruby gắn liền với đối tượng `Encoding` (mặc định `UTF-8`, hoặc `ASCII-8BIT` cho dữ liệu nhị phân thô). Chỉ số `str[i]` và `str.length` hoạt động theo **ký tự (codepoint)** chứ không phải byte — muốn truy cập theo byte phải dùng `bytesize`, `getbyte`, `byteslice`. Một chuỗi UTF-8 có thể chia sẻ bộ đệm byte Copy-on-Write (CoW) khi cắt lát (slice) hoặc `dup`.

`Symbol` (`:pending`, `:"http-2"`) là định danh bất biến đã được intern hóa (so sánh `==` ở độ phức tạp $O(1)$ bằng so sánh con trỏ/ID trực tiếp). Từ Ruby 2.2 trở đi, CRuby phân biệt **immortal symbols** (literal trong mã nguồn, tên phương thức) và **mortal/dynamic symbols** (tạo ra từ `"input".to_sym`), cho phép Garbage Collector thu hồi dynamic symbol để triệt tiêu lỗ hổng DoS tràn bộ nhớ bảng symbol từng tồn tại ở Ruby 2.1 trở về trước.

Bộ ba cấu trúc tập hợp cốt lõi của Ruby:
- **`Array`**: Mảng động dị kiểu (heterogeneous), hỗ trợ chỉ số âm (`arr[-1]`), cắt lát bằng `[start, length]` hoặc `[range]`, và các phép toán tập hợp (`&`, `|`, `-`).
- **`Hash`**: Bảng băm **bảo toàn thứ tự chèn** (insertion-ordered), hỗ trợ cú pháp rút gọn giá trị từ khóa `{ host:, port: }` (từ Ruby 3.1), truy cập an toàn `fetch(:key) { default }` (tránh nhầm lẫn giữa khóa không tồn tại và giá trị `nil`), và `dig(:a, 0, :b)` để duyệt lồng nhau không phát sinh `NoMethodError`.
- **`Range` & `Enumerator::Lazy`**: `Range` hỗ trợ khoảng đóng (`1..5`), mở cuối (`1...5`), không cận trên (`1..`), không cận dưới (`..10`). Toàn bộ bộ sưu tập đều trộn `Enumerable`, cung cấp chuỗi biến đổi hàm (`map`, `filter_map`, `flat_map`, `each_with_object`, `tally`, `group_by`). Khi xử lý luồng lớn hoặc vô hạn, gọi `.lazy` chuyển pipeline sang đánh giá lười (lazy evaluation) theo từng phần tử, tránh cấp phát mảng trung gian.

```ruby
# frozen_string_literal: true

class ByteView
  def initialize(raw) = @raw = raw.b.freeze # .b ép sang ASCII-8BIT (binary)
  def to_str = @raw                         # Giao thức ép kiểu ngầm (String-like)
end

payload = "HDR:" + ByteView.new("\x01\x02\x03")
payload.encoding # => #<Encoding:ASCII-8BIT>
payload.bytesize # => 7

# Hash shorthand, dig an toàn, và Enumerator::Lazy trên Range vô hạn
host = "db-01.prod"
port = 5432
config = { host:, port:, pool: { max: 32, timeout: 5 } }
max_conn = config.dig(:pool, :max) || 10

# Xử lý luồng vô hạn không cấp phát mảng trung gian
first_five_squares = (1..)
  .lazy
  .select { it.odd? }          # Ruby 3.4: tham số block ẩn danh `it`
  .map { it * it }
  .take(5)
  .force                       # => [1, 9, 25, 49, 81]
```

---

## 3. Luồng Điều khiển, Biểu thức & Pattern Matching (Ruby 3.0–3.4)

Trong Ruby, mọi cấu trúc điều khiển (`if`/`unless`, `case`, `begin ... rescue ... end`) đều là biểu thức trả về giá trị của nhánh cuối cùng được thực thi. Thậm chí khai báo `def foo; ...; end` cũng là một biểu thức trả về `Symbol` `:foo`, cho phép viết các modifier thanh lịch như `private def helper(x) = x + 1`.

Một bẫy thứ tự ưu tiên (precedence) kinh điển cần nắm vững: cặp toán tử `&&` / `||` có độ ưu tiên cao hơn phép gán `=`, còn cặp `and` / `or` có độ ưu tiên **thấp hơn `=`**. Do đó, `x = a || b` gán `a` hoặc `b` cho `x`, trong khi `x = a or b` được phân tích cú pháp thành `(x = a) or b` — chỉ nên dùng `and`/`or` cho rẽ nhánh điều khiển (`render_ok and return`), tuyệt đối không dùng trong biểu thức gán giá trị luận lý.

Từ Ruby 3.0 đến 3.4, **Structural Pattern Matching** (`case ... in`, phép gán phải `expr => pattern`, và toán tử kiểm tra `expr in pattern`) đã trưởng thành thành tính năng hạng nhất, tách biệt hoàn toàn với `case ... when` (vốn dựa trên toán tử `===`). Pattern matching hỗ trợ:
- **Array pattern & Find pattern**: `[first, *middle, last]` hoặc `[*pre, { type: :error, code: }, *post]` để trích xuất cấu trúc lồng nhau.
- **Hash pattern**: `{ status: 200..299, body: { user:, **rest } }` tự động ánh xạ khóa symbol sang biến cục bộ cùng tên.
- **Pin operator (`^var`)**: So khớp với *giá trị hiện có* của biến thay vì gán đè (rebinding).
- **Guard clauses**: Kết hợp `if` / `unless` phía sau pattern.
- **Tích hợp tùy chỉnh**: Bất kỳ lớp nào cài `deconstruct` (trả về mảng) và `deconstruct_keys(keys)` (trả về hash) đều tham gia pattern matching; `Data.define` và `Struct` tự động cung cấp sẵn cả hai.

```ruby
# frozen_string_literal: true

Event = Data.define(:kind, :payload, :meta)

def route_event(event, expected_tenant:)
  case event
  # Hash/Object pattern + pin operator (^expected_tenant) + guard clause
  in Event(kind: :order_paid, payload: { amount:, currency: "USD" | "EUR" => cur }, meta: { tenant: ^expected_tenant }) if amount > 0
    [:process_payment, amount, cur]

  # Find pattern tìm mục đầu tiên thỏa mãn trong mảng log bất kỳ độ dài
  in Event(kind: :batch, payload: [*, { level: :fatal, msg: String => reason }, *])
    [:halt_pipeline, reason]

  # Rightward assignment + destructuring nhanh với `=>` (ném NoMatchingPatternError nếu lệch)
  in Event(kind: :ping, meta:)
    meta => { latency_ms: Integer => ms }
    [:pong, ms]

  else
    [:ignored, event.kind]
  end
end
```

---

## 4. Phương thức, Chữ ký Tham số, Endless Methods & Tham số Block `it`

Hệ thống chữ ký phương thức của Ruby cực kỳ biểu cảm nhưng chặt chẽ từ Ruby 3.0 nhờ việc **tách biệt hoàn toàn tham số vị trí (positional arguments) khỏi tham số từ khóa (keyword arguments)**. Truyền một `Hash` làm đối số vị trí cuối cùng sẽ không còn tự động tách thành keyword arguments nữa; người gọi phải dùng toán tử double-splat `**hash` tường minh. Điều này loại bỏ hàng loạt lỗi nhập nhằng khi truyền hash động qua nhiều lớp wrapper.

Thứ tự chuẩn của một chữ ký đầy đủ gồm: bắt buộc → tùy chọn (`opt = default`) → splat (`*args`) → hậu bắt buộc → từ khóa bắt buộc (`key:`) → từ khóa tùy chọn (`opt_key: val`) → double-splat (`**kwargs`) → chặn từ khóa (`**nil`) → tham số block (`&block`). Để chuyển tiếp nguyên vẹn mọi đối số trong các phương thức ủy quyền (delegation), Ruby 3.0–3.2 cung cấp cú pháp anonymous forwarding `...`, cũng như chuyển tiếp lẻ `*`, `**`, `&` mà không cần đặt tên biến trung gian.

Ruby cũng chuẩn hóa hai cải tiến cú pháp hiện đại giúp mã nguồn súc tích hơn rõ rệt:
- **Endless method definitions**: `def square(x) = x * x` dùng cho hàm biểu thức đơn (lưu ý: không thể kết hợp với mệnh đề `rescue` hậu tố nếu không bọc ngoặc).
- **Tham số block đánh số `_1`, `_2` và tham số ẩn danh `it` (Ruby 3.4)**: Thay vì phải đặt tên `items.select { |item| item.active? }`, Ruby 3.4 giới thiệu `it` — tương đương `_1` nhưng đọc tự nhiên như ngôn ngữ thông thường (`items.select { it.active? }`). Nếu trong scope đã tồn tại biến cục bộ hoặc phương thức tên `it`, định danh cũ được ưu tiên để không phá vỡ tương thích ngược; không được trộn `it` và `_1` trong cùng một block.

```ruby
# frozen_string_literal: true

class TelemetryClient
  # Endless method cho getter/tính toán đơn giản
  def initialize(endpoint:, timeout: 5) = (@endpoint = endpoint; @timeout = timeout)

  # Tách bạch positional vs keyword; **nil cấm hoàn toàn mọi keyword thừa
  def emit_raw(metric, value, **nil) = [metric.to_sym, value.to_f]

  # Forwarding trọn gói (...) bảo toàn cả positional, keyword lẫn block
  def instrument(label, ...)
    started = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    yield_or_call(...)
  ensure
    elapsed = Process.clock_gettime(Process::CLOCK_MONOTONIC) - started
    warn "#{label}: #{(elapsed * 1000).round(2)}ms"
  end

  private

  def yield_or_call(*, **, &)
    # Chuyển tiếp chọn lọc không cần đặt tên biến tạm
    perform_request(*, **, &)
  end

  def perform_request(path, headers: {}, &block)
    response = { path:, headers:, status: 200 }
    block ? block.call(response) : response
  end
end

# Tham số block `it` (Ruby 3.4) giúp pipeline gọn và rõ nghĩa
metrics = [{ name: "cpu", val: 0.82 }, { name: "mem", val: 0.45 }]
hot_metrics = metrics.select { it[:val] > 0.7 }.map { it[:name] } # => ["cpu"]
```

Toàn bộ những cấu trúc cốt lõi trên — từ đối tượng thuần túy, chuỗi đóng băng, pattern matching cho đến chữ ký forwarding sạch sẽ — đặt nền móng trực tiếp cho sức mạnh đặc trưng nhất của Ruby ở chương tiếp theo: **Eigenclass, Blocks/Procs/Lambdas và kiến trúc Metaprogramming DSL**.
