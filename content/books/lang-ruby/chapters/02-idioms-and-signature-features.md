# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu cú pháp cơ bản của Ruby gây ấn tượng bằng độ mạch lạc, thì bản sắc thực sự làm nên sức ảnh hưởng của ngôn ngữ suốt ba thập kỷ — từ Ruby on Rails, RSpec đến Chef và Homebrew — nằm ở bốn trụ cột thiết kế liên kết chặt chẽ: **Object Model nhất quán với Eigenclass**, **hệ sinh thái Blocks/Procs/Lambdas**, **Metaprogramming tạo DSL ở thời điểm chạy**, và cơ chế mở rộng có kiểm soát thông qua **Refinements**.

---

## 1. Object Model Toàn diện: Class, Module, Eigenclass & Method Lookup Chain

Trong CRuby, mọi đối tượng thông thường chỉ lưu trữ hai thứ cốt lõi: **con trỏ lớp (`klass`)** và **các biến thực thể (`@ivars`)**. Phương thức *không* nằm trên đối tượng mà nằm trong bảng phương thức (method table) của `Class` hoặc `Module`. Bản thân một `Class` cũng là một đối tượng — cụ thể là thực thể của lớp `Class` (`String.class == Class`, `Class.class == Class`). Chuỗi kế thừa chuẩn của hệ thống lớp khép kín ở gốc `BasicObject`:

`Class < Module < Object < BasicObject` (với `BasicObject.superclass == nil`).

Tuy nhiên, mô hình này đặt ra câu hỏi: nếu phương thức chỉ nằm trong lớp, làm sao Ruby cho phép định nghĩa **singleton method** riêng cho *một đối tượng duy nhất* (ví dụ `def user.admin?; true; end`), hay định nghĩa **class method** (`def User.find(id)`)? Câu trả lời là **Eigenclass** (còn gọi là **Singleton Class** hoặc metaclass).

Khi bạn mở `class << obj` hoặc định nghĩa `def obj.foo`, CRuby khởi tạo lười (lazy allocation) một lớp ẩn danh gắn chen vào giữa đối tượng `obj` và lớp thực của nó: con trỏ `klass` của `obj` giờ trỏ sang `#<Class:#<...>>`, còn `super` của eigenclass đó trỏ tới lớp gốc của `obj`. Đặc biệt, **class method thực chất chỉ là singleton method nằm trên eigenclass của đối tượng Class** — nghĩa là Ruby hoàn toàn không có khái niệm "static method" tách biệt như Java hay C++. Thậm chí các eigenclass của lớp còn kế thừa lẫn nhau song song với chuỗi kế thừa của lớp gốc (`Child.singleton_class.superclass == Parent.singleton_class`), giải thích vì sao lớp con kế thừa được class method của lớp cha.

Khi gửi một thông điệp `obj.foo`, CRuby duyệt **Method Lookup Chain** (có thể kiểm tra qua `Class#ancestors` và `obj.singleton_class.ancestors`) theo đúng quy tắc "đi sang phải một bước tới `klass`, rồi đi thẳng lên theo chuỗi `super`":

1. Eigenclass của `obj` (cùng các module đã `extend` vào `obj` — vì `obj.extend(M)` bản chất là `obj.singleton_class.include(M)`).
2. Các module được **`prepend`** vào lớp của `obj` (theo thứ tự đảo ngược của lời gọi `prepend`, chèn *trước* chính lớp đó). Nhờ đứng trước lớp, phương thức trong module `prepend` chặn được lời gọi trước và gọi `super` để chuyển tiếp vào cài đặt gốc — thay thế hoàn toàn kỹ thuật `alias_method_chain` cũ kỹ.
3. Chính lớp của `obj`.
4. Các module được **`include`** vào lớp của `obj` (đứng *sau* lớp, trước `superclass`, bọc trong một `T_ICLASS` proxy trỏ tới bảng phương thức của module).
5. Lặp lại chuỗi tương tự lên `superclass` → `Object` → `Kernel` (module được `include` vào `Object`) → `BasicObject`.
6. Nếu không tìm thấy ở đâu cả, CRuby khởi động lại toàn bộ chuỗi tìm kiếm từ đầu cho phương thức **`method_missing`**.

```ruby
# frozen_string_literal: true

module TimingWrapper
  def execute(sql)
    t0 = Process.clock_gettime(Process::CLOCK_MONOTONIC)
    super # Chuyển tiếp xuống BaseAdapter#execute nhờ cơ chế prepend
  ensure
    ms = ((Process.clock_gettime(Process::CLOCK_MONOTONIC) - t0) * 1000).round(2)
    puts "[TimingWrapper] #{sql} (#{ms}ms)"
  end
end

module LoggingMixin
  def log_tag = "sql-adapter"
end

class BaseAdapter
  prepend TimingWrapper   # Đứng TRƯỚC BaseAdapter trong ancestors
  include LoggingMixin    # Đứng SAU BaseAdapter trong ancestors

  def execute(sql) = "RESULT(#{log_tag}): #{sql}"
end

adapter = BaseAdapter.new
# Định nghĩa singleton method -> khởi tạo eigenclass riêng cho thực thể `adapter`
def adapter.readonly? = true

p BaseAdapter.ancestors
# => [TimingWrapper, BaseAdapter, LoggingMixin, Object, Kernel, BasicObject]
p adapter.singleton_class.superclass == BaseAdapter # => true
puts adapter.execute("SELECT 1")
```

---

## 2. Blocks, `Proc`, `Lambda` & Giao thức `Symbol#to_proc`

Khác với nhiều ngôn ngữ coi hàm ẩn danh là một đối tượng closure duy nhất, Ruby phân tách ba thực thể có ngữ nghĩa và chi phí runtime rất khác nhau: **Block**, **Proc**, và **Lambda**.

**Block** (`{ |x| ... }` hoặc `do |x| ... end`) *không phải* đối tượng mà là một cấu trúc cú pháp gắn kèm lời gọi phương thức (mỗi lời gọi chỉ có tối đa một block ẩn danh). Lưu ý về độ ưu tiên: dấu ngoặc nhọn `{ ... }` bám chặt vào đối số gần nhất hơn `do ... end`, nên `puts items.map { it * 2 }` gọi `map` với block, còn `puts items.map do |x| x * 2 end` lại gắn block vào `puts`!

Khi một phương thức nhận block mà **không** dùng tham số `&block`, thay vào đó gọi trực tiếp bằng từ khóa `yield`, CRuby truyền con trỏ trực tiếp tới cấu trúc block trên khung stack hiện tại (block handler / ISeq pointer) mà **không cấp phát đối tượng `Proc` trên heap**. Ngược lại, ngay khi bạn viết `def wrap(&blk)`, CRuby buộc phải vật chất hóa (materialize) block đó thành một đối tượng `Proc` trên heap để có thể lưu trữ, truyền đi hoặc gọi bằng `blk.call`. (Ở Ruby 3.1+, nếu chỉ chuyển tiếp `def wrap(&) = inner(&)`, trình biên dịch có thể tránh cấp phát `Proc` không cần thiết.)

:::concept Eigenclass, Method Lookup Chain & Vì sao `yield` Không Cấp phát Heap
Hai cơ chế tạo nên hiệu năng và độ linh hoạt của Ruby đều dựa trên **khởi tạo lười (lazy materialization)**. Một đối tượng thông thường không hề tốn ô nhớ cho eigenclass cho tới khi có singleton method hoặc `extend` tác động vào nó. Tương tự, các vòng lặp idiomatic như `array.each { |x| sum += x }` trông giống truyền callback nhưng ở tầng YARV bytecode chỉ ghi một con trỏ `iseq` + con trỏ khung `EP` (Environment Pointer) lên stack của lời gọi `each`. Nhờ đó `yield` tránh được áp lực lên Garbage Collector — điều lý giải vì sao viết `yield` trong vòng lặp nóng luôn nhanh hơn đáng kể so với `&block` kèm `block.call`.
:::

Giữa **`Proc`** (`Proc.new { ... }` / `proc { ... }`) và **`Lambda`** (`lambda { ... }` / stabby lambda `->(x) { ... }`), dù cả hai đều là thực thể của lớp `Proc` (`-> {}.class == Proc`, phân biệt bằng `p.lambda?`), có **hai khác biệt ngữ nghĩa chí mạng**:

1. **Kiểm tra số lượng đối số (Arity)**: `Lambda` hành xử nghiêm ngặt như một phương thức thực thụ — truyền thiếu hoặc thừa đối số lập tức ném `ArgumentError`. `Proc` hành xử lỏng lẻo như block — thiếu thì điền `nil`, thừa thì bỏ qua, và tự động giải nén (destructure) nếu nhận đúng một mảng duy nhất.
2. **Ngữ nghĩa của `return` (Non-local Return)**: Lệnh `return` bên trong `lambda` chỉ thoát khỏi chính lambda đó và trả giá trị cho nơi gọi `.call`. Ngược lại, `return` bên trong một `Proc` (hoặc block) thực hiện **non-local return** — thoát thẳng khỏi *phương thức bao ngoài* nơi `Proc` được định nghĩa từ vựng! Nếu phương thức bao ngoài đó đã kết thúc từ trước (ví dụ bạn trả `Proc` ra ngoài rồi mới `.call`), Ruby sẽ ném `LocalJumpError: unexpected return`.

Ngoài ra, toán tử `&` đứng trước một đối tượng ở vị trí đối số (như `names.map(&:upcase)`) tự động kích hoạt `Symbol#to_proc`, trả về một `Proc` tương đương `{ |obj, *args| obj.public_send(:upcase, *args) }`. Tương tự, đối tượng `Method` (`obj.method(:transform)`) và `Proc` còn hỗ trợ ghép hàm (`f >> g`, `f << g`) và currying (`fn.curry`).

```ruby
# frozen_string_literal: true

def test_return_semantics
  lmb = ->(x) { return x * 2 }   # Lambda: return cục bộ
  prc = proc  { |x| return x * 3 } # Proc: non-local return thoát khỏi test_return_semantics!

  a = lmb.call(10)               # => 20, hàm tiếp tục chạy
  b = prc.call(10)               # Thoát ngay tại đây và trả về 30!
  a + b                          # Không bao giờ chạy tới dòng này
end

test_return_semantics # => 30

# So sánh arity: lambda chặt chẽ, proc tự động destructure & bỏ thừa
strict = ->(a, b) { [a, b] }
loose  = proc { |a, b| [a, b] }
p loose.call([1, 2, 3])          # => [1, 2]
# strict.call(1)                 # => ArgumentError (wrong number of arguments)

# Ghép hàm (function composition) & currying thuần Ruby
normalize = ->(s) { s.strip.downcase }
tokenize  = ->(s) { s.split(/\s+/) }
pipeline  = normalize >> tokenize
p pipeline.call("  Ruby 3.4 YJIT  ") # => ["ruby", "3.4", "yjit"]
```

---

## 3. Metaprogramming & Kiến trúc DSL: `define_method`, `method_missing` & Clean Room

Khả năng mở lớp ở thời điểm chạy kết hợp với `instance_exec` và `define_method` biến Ruby thành môi trường hàng đầu để thiết kế **Internal DSL** (như routes trong Rails, Rakefile, Gemfile hay RSpec). Ba kỹ thuật nền tảng tạo nên bộ công cụ metaprogramming an toàn:

1. **Tạo phương thức động bằng `define_method`**: Khác với `def` tạo phạm vi từ vựng mới (scope gate — cắt đứt biến cục bộ bên ngoài), `define_method(:name) { |arg| ... }` là một lời gọi phương thức nhận block, nên nó **đóng gói (close over)** được các biến cục bộ ở phạm vi định nghĩa (Flat Scope). So với `method_missing`, phương thức sinh bằng `define_method` xuất hiện trực tiếp trong bảng phương thức của lớp, hưởng lợi đầy đủ từ Inline Cache và biên dịch YJIT.
2. **Mẫu Clean Room với `BasicObject` & `instance_exec`**: Khi xây dựng DSL, kế thừa từ `BasicObject` loại bỏ hàng trăm phương thức mặc định của `Object`/`Kernel` (như `format`, `select`, `test`, `display`) để tránh xung đột tên với từ khóa của DSL. Dùng `instance_exec(*args, &block)` đổi `self` tạm thời sang đối tượng builder trong khi vẫn giữ được lexical scope bên ngoài block.
3. **`method_missing` có kỷ luật**: Chỉ nên dùng khi tập tên phương thức không thể liệt kê hữu hạn trước (ví dụ dynamic proxy RPC hoặc query builder tùy ý). Quy tắc vàng bắt buộc: **bất cứ khi nào ghi đè `method_missing`, PHẢI đồng thời ghi đè `respond_to_missing?(name, include_private = false)`** và gọi `super` cho các trường hợp không khớp. Nếu thiếu `respond_to_missing?`, các lời gọi `obj.respond_to?(:foo)` và `obj.method(:foo)` sẽ trả kết quả sai lệch; nếu quên `super`, lỗi chính tả sẽ biến thành vòng lặp vô hạn hoặc nuốt lỗi `NoMethodError`.

Hệ thống hook vòng đời (`included`, `prepended`, `extended`, `inherited`, `method_added`) cho phép thư viện tự động đăng ký metadata hoặc tạo phương thức lớp ngay khi người dùng `include` một module hoặc kế thừa một lớp nền (đây là cơ chế đứng sau `ActiveSupport::Concern`).

```ruby
# frozen_string_literal: true

# Clean Room DSL kế thừa BasicObject để tránh xung đột phương thức của Kernel/Object
class RouteDSL < BasicObject
  def initialize
    @routes = []
  end

  # Tạo động các động từ HTTP bằng define_method thay vì lặp mã hoặc method_missing
  %i[get post put delete].each do |verb|
    define_method(verb) do |path, to:|
      @routes << { verb: verb.upcase, path:, handler: to }
    end
  end

  def namespace(prefix, &block)
    nested = RouteDSL.new
    nested.instance_exec(&block)
    nested.__routes__.each do |r|
      @routes << r.merge(path: "#{prefix}#{r[:path]}")
    end
  end

  def __routes__ = @routes.freeze
end

class ProxyClient
  PREFIX = "rpc_"

  def initialize(transport) = @transport = transport

  def method_missing(name, *args, **kwargs, &block)
    if name.start_with?(PREFIX)
      @transport.call(name.to_s.delete_prefix(PREFIX), args, kwargs, &block)
    else
      super # Bắt buộc gọi super để ném NoMethodError chuẩn
    end
  end

  def respond_to_missing?(name, include_private = false)
    name.start_with?(PREFIX) || super
  end
end

dsl = RouteDSL.new
dsl.instance_exec do
  namespace("/v1") do
    get "/users", to: "UsersController#index"
    post "/orders", to: "OrdersController#create"
  end
end
p dsl.__routes__
```

---

## 4. Open Classes, Monkey-Patching & Lexical Scoped `Refinements`

Mọi lớp trong Ruby đều "mở" (open): bất kỳ tệp nào cũng có thể viết `class Integer; def seconds; self; end; end` để gắn thêm phương thức vào kiểu lõi toàn cục. Tuy tiện lợi cho việc đọc mã (`5.minutes.ago`), monkey-patching toàn cục mang lại hai hệ quả nghiêm trọng ở quy mô lớn: (1) xung đột tên âm thầm giữa hai gem cùng vá một phương thức lõi, và (2) làm mất hiệu lực các tối ưu hóa nội bộ của CRuby — đặc biệt khi ghi đè toán tử cơ bản trên `Integer`, `String`, `Array`, `Hash`, VM buộc phải vô hiệu hóa cờ **BOP (Basic Operation Redefinition)**, đẩy đường nhanh số học về đường gọi phương thức đầy đủ và hủy mã biên dịch YJIT phụ thuộc vào giả định đó.

Để cân bằng giữa sức mạnh mở rộng và tính cô lập, Ruby cung cấp **Refinements** (`refine` + `using`). Một refinement chỉ có hiệu lực trong **phạm vi từ vựng (lexical scope)** tính từ dòng `using MyRefinement` cho tới hết tệp, lớp hoặc module hiện tại — hoàn toàn vô hình đối với mọi thư viện bên ngoài và cả các phương thức định nghĩa ở tệp khác dù được gọi từ cùng luồng thực thi. Từ Ruby 3.1/3.2, `Refinement#import_methods` cho phép tái sử dụng phương thức từ module thông thường vào khối `refine`, khắc phục phần lớn hạn chế về tái sử dụng mã trước đây.

```ruby
# frozen_string_literal: true

module SafeJsonString
  refine String do
    def blank?
      empty? || match?(/\A[[:space:]]*\z/)
    end
  end
end

class PayloadValidator
  using SafeJsonString # Chỉ có hiệu lực từ vựng bên trong PayloadValidator

  def valid_field?(str)
    !str.blank?
  end
end

validator = PayloadValidator.new
p validator.valid_field?("   ") # => false
# "   ".blank? ở ngoài lớp này sẽ ném NoMethodError — hoàn toàn không làm bẩn String toàn cục!
```

Bằng cách phân biệt rõ khi nào nên dùng `prepend`, khi nào dùng `define_method` thay cho `method_missing`, và khi nào cô lập mở rộng bằng `Refinements`, kỹ sư Ruby khai thác trọn vẹn sức biểu đạt của ngôn ngữ mà vẫn giữ được tính dự đoán cho cả con người lẫn trình biên dịch JIT.
