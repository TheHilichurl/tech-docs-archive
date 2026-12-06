# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Xây dựng hệ thống Ruby chịu tải cao ở quy mô doanh nghiệp đòi hỏi nhiều hơn cú pháp đẹp: kỹ sư phải kiểm soát chặt ranh giới lan truyền ngoại lệ, tránh bẫy tra cứu hằng số trong không gian tên (namespace), đồng thời vận dụng đúng bộ công cụ chuẩn năm 2026 — nơi **Prism** đã trở thành bộ phân tích cú pháp mặc định, **Zeitwerk** thống trị cơ chế nạp mã, và hệ sinh thái **gradual typing** (RBS/Steep và Sorbet) cùng **Ruby LSP** đã chín muồi.

---

## 1. Hệ thống Ngoại lệ, `rescue`/`ensure`/`retry` & `throw`/`catch`

Mọi ngoại lệ trong Ruby kế thừa từ lớp gốc `Exception`, nhưng cây phân cấp tách đôi rõ rệt thành **lỗi hệ thống/vòng đời tiến trình** và **lỗi ứng dụng có thể phục hồi (`StandardError`)**:

- Nhánh **KHÔNG thuộc `StandardError`**: `NoMemoryError`, `ScriptError` (`LoadError`, `SyntaxError`, `NotImplementedError`), `SecurityError`, `SignalException` (`Interrupt` khi nhấn Ctrl+C), `SystemExit` (`exit`), `SystemStackError`.
- Nhánh **`StandardError`**: `RuntimeError` (mặc định của `raise "msg"`), `ArgumentError`, `TypeError`, `NameError` (`NoMethodError`), `IOError` (`EOFError`), `ZeroDivisionError`, `FrozenError`, và mọi ngoại lệ nghiệp vụ tùy biến.

Một mệnh đề `rescue => e` không ghi rõ lớp sẽ **mặc định chỉ bắt `StandardError`** và các lớp con của nó. Viết `rescue Exception => e` là anti-pattern nghiêm trọng vì nó nuốt cả `Interrupt` (khiến tiến trình không dừng được bằng `SIGTERM`/`SIGINT`), `SystemExit` và `NoMemoryError`.

Ruby hỗ trợ đầy đủ **exception cause chaining**: nếu một ngoại lệ mới được `raise` bên trong khối `rescue`, CRuby tự động gán ngoại lệ cũ (đang giữ trong biến fiber-local `` `$!` ``) vào thuộc tính `e.cause`, giữ trọn vẹn chuỗi nguyên nhân gốc khi bọc lỗi tầng hạ tầng thành lỗi miền nghiệp vụ. Khối `begin ... rescue ... else ... ensure ... end` còn có hai mệnh đề ít được tận dụng nhưng rất sắc bén:
- **`else`**: Chỉ chạy khi thân `begin` hoàn tất *không có ngoại lệ nào* — giúp tách mã xử lý thành công ra khỏi phạm vi bị `rescue` bắt nhầm.
- **`retry`**: Quay lại đầu khối `begin` để thử lại (luôn phải kèm bộ đếm giới hạn để tránh vòng lặp vô hạn).
- **`error_highlight` & `Exception#detailed_message`** (chuẩn từ Ruby 3.1/3.2+): Tự động gạch chân chính xác biểu thức con gây `NoMethodError` hay `NameError` ngay trên thông điệp lỗi.

Đặc biệt, Ruby tách bạch **xử lý lỗi (`raise`/`rescue`)** khỏi **luồng nhảy phi cục bộ có cấu trúc (`throw`/`catch`)**. Khi `raise` được gọi, CRuby phải thu thập và cấp phát mảng chuỗi `backtrace` (rất tốn kém ở vòng lặp sâu). Ngược lại, `catch(:abort) { ... throw(:abort, result) }` không thu thập backtrace và không tạo đối tượng `Exception`, nên phù hợp và nhanh hơn hàng bậc độ lớn khi cần thoát sớm khỏi nhiều tầng vòng lặp hoặc thuật toán đệ quy sâu.

```ruby
# frozen_string_literal: true

module Billing
  class Error < StandardError; end
  class TransientGatewayError < Error; end
  class ChargeFailedError < Error; end

  def self.charge_with_retry(gateway, payload, max_attempts: 3)
    attempts = 0
    begin
      attempts += 1
      receipt = gateway.post("/charges", payload)
    rescue TransientGatewayError => e
      retry if attempts < max_attempts
      # Tự động gắn `e` vào `ChargeFailedError#cause`
      raise ChargeFailedError, "Gateway exhausted after #{attempts} attempts"
    else
      # Chỉ chạy khi gateway.post thành công; lỗi ở đây không bị rescue phía trên bắt nhầm
      receipt.fetch(:transaction_id)
    ensure
      gateway.release_connection
    end
  end

  # Dùng catch/throw cho thoát sớm đa tầng mà không tốn chi phí dựng backtrace
  def self.find_first_anomaly(matrix)
    catch(:found) do
      matrix.each_with_index do |row, r|
        row.each_with_index do |val, c|
          throw(:found, [r, c, val]) if val.nan? || val.infinite?
        end
      end
      nil
    end
  end
end
```

---

## 2. Hệ thống Module, Visibility, Constant Lookup & Zeitwerk Autoloading

Module trong Ruby đảm nhiệm hai vai trò tách biệt: **Mixin** (tái sử dụng hành vi qua `include`/`prepend`/`extend`) và **Namespace** (cô lập tên lớp/hằng số).

Ba mức hiển thị (visibility) phương thức của Ruby có ngữ nghĩa cần phân biệt chính xác so với Java/C++:
- **`public`**: Mọi đối tượng đều gọi được.
- **`private`**: Chỉ gọi được với receiver ngầm định (`foo`) hoặc receiver tường minh là `self` (`self.foo` — được nới lỏng từ Ruby 2.7), *không* gọi được trên đối tượng khác kể cả cùng lớp (`other.foo` ném `NoMethodError`).
- **`protected`**: Cho phép gọi trên bất kỳ đối tượng nào cùng lớp hoặc lớp con (`self.secret == other.secret`), cực kỳ hữu ích cho các phép so sánh `==` và `<=>` mà không làm lộ trạng thái nội bộ ra ngoài.
- **`private_constant :INTERNAL_MAP`**: Ẩn hằng số khỏi truy cập ngoài namespace; **`module_function`** biến phương thức thành bản sao ở cả dạng singleton method trên module (gọi `Math.sqrt`) lẫn `private` instance method khi `include`.

Một trong những nguồn lỗi tinh vi nhất của Ruby nằm ở **quy tắc tra cứu hằng số (Constant Lookup)**. CRuby tìm hằng số theo thứ tự nghiêm ngặt:
1. **`Module.nesting`** (phạm vi lồng ghép *từ vựng* tại nơi viết mã, từ trong ra ngoài).
2. Chuỗi kế thừa **`ancestors`** của lớp/module hiện tại (trừ `Object`).
3. Tầng gốc **`Object`** (nếu phạm vi hiện tại là `Module` thuần hoặc lớp gốc).

Hệ quả trực tiếp: viết lồng tường minh `module App; module Auth; ...; end; end` tạo ra `Module.nesting == [App::Auth, App]`, cho phép tham chiếu ngắn gọn `Config` thay vì `App::Config`. Trái lại, viết rút gọn `module App::Auth; ...; end` chỉ tạo `Module.nesting == [App::Auth]` — hoàn toàn **bỏ qua `App`**, khiến tham chiếu `Config` vô tình nhảy thẳng lên hằng số toàn cục `::Config` (hoặc ném `NameError`)!

Về cơ chế nạp tệp, Ruby có `require` (tìm theo `` `$LOAD_PATH` ``, chuẩn hóa đường dẫn tuyệt đối và chỉ nạp một lần vào `` `$LOADED_FEATURES` ``), `require_relative` (nhanh hơn vì không quét `` `$LOAD_PATH` ``), và `Kernel#autoload(:Const, "path")` (nạp lười thread-safe ở tầng C khi hằng số lần đầu được chạm tới). Trong các dự án vừa và lớn ngày nay, **Zeitwerk** (bộ loader mặc định của Rails từ 6.0 trở đi và được nhiều gem độc lập áp dụng) sử dụng chính `Module#autoload` theo ánh xạ 1-1 giữa đường dẫn tệp và tên hằng số (`app/services/payment_client.rb` ↔ `PaymentClient`), loại bỏ hoàn toàn cơ chế `const_missing` thiếu an toàn đa luồng của kỷ nguyên cổ điển.

```ruby
# frozen_string_literal: true

module App
  TIMEOUT = 30

  module Services
    # Module.nesting == [App::Services, App] -> tìm thấy App::TIMEOUT == 30
    def self.default_timeout = TIMEOUT
  end
end

# CẢNH BÁO: Cú pháp rút gọn không đưa `App` vào Module.nesting!
module App::Workers
  # Module.nesting == [App::Workers] -> KHÔNG thấy App::TIMEOUT nếu không viết tường minh
  def self.safe_timeout = App::TIMEOUT
end

class AccountBalance
  def initialize(cents) = @cents = cents

  def <=>(other)
    return nil unless other.is_a?(AccountBalance)
    cents <=> other.cents # Hợp lệ vì `cents` là protected, không phải private
  end

  protected

  attr_reader :cents
end
```

---

## 3. Build, Package, Gradual Typing & Toolchain Chuẩn 2026

Hệ sinh thái công cụ Ruby năm 2026 đã thoát khỏi sự phân mảnh kéo dài suốt thập kỷ trước và hội tụ quanh các tiêu chuẩn tốc độ cao viết bằng C/Rust hoặc tích hợp trực tiếp vào CRuby:

- **Quản lý phiên bản & Môi trường**: **`mise`** (viết bằng Rust, tương thích `.ruby-version` và `.tool-versions`, hỗ trợ precompiled Ruby binaries và `ruby-build`) đang nhanh chóng thay thế `rbenv`, `rvm` và `chruby` nhờ tốc độ kích hoạt tức thì và quản lý đồng thời nhiều runtime.
- **Dependency & Packaging (`Bundler` + `RubyGems`)**: Mọi dự án chuẩn hóa qua `Gemfile` và `Gemfile.lock`. Ở môi trường CI/CD lai (phát triển trên macOS Apple Silicon `arm64-darwin`, triển khai trên container Linux `x86_64-linux` / `aarch64-linux`), lệnh `bundle lock --add-platform x86_64-linux` là bắt buộc để Bundler tải đúng **precompiled native gems** (như `nokogiri`, `prism`, `pg`, `grpc`) thay vì biên dịch C cục bộ tốn hàng phút trong Docker build.
- **Prism Parser (Mặc định từ Ruby 3.4)**: Được nhóm Shopify phát triển bằng C không phụ thuộc ngoài, **Prism** thay thế bộ parser Bison `parse.y` 30 năm tuổi làm bộ phân tích mặc định của Ruby 3.4. Prism phân tích nhanh, tiêu thụ ít bộ nhớ, chịu lỗi cú pháp (error-tolerant — vẫn sinh AST hữu ích khi mã đang gõ dở), và trở thành nền tảng duy nhất dùng chung giữa CRuby, JRuby, TruffleRuby, RuboCop, Ruby LSP và Sorbet.
- **Gradual Static Typing (Hai nhánh song hành)**:
  1. **RBS + Steep**: Chuẩn chính thức của Ruby core — tách chữ ký kiểu ra tệp `.rbs` (giống `.d.ts` của TypeScript) và kiểm tra tĩnh bằng **Steep** hoặc tự động quản lý chữ ký gem qua `rbs collection`. Điểm mạnh: không sửa cú pháp tệp `.rb` gốc, không thêm overhead lúc chạy.
  2. **Sorbet + Tapioca**: Hệ thống của Stripe — dùng bình luận `# typed: strict` và chữ ký nội tuyến `sig { params(...).returns(...) }` (hoặc cú pháp RBS inline comments đang được hội tụ trong năm 2025–2026). Điểm mạnh: kiểm tra tĩnh cực nhanh (viết bằng C++, xử lý hàng triệu dòng trong vài giây) kết hợp kiểm tra kiểu ở runtime cho những đường gọi động.
- **IDE, Linting & Testing**: **Ruby LSP** (Shopify) là Language Server tiêu chuẩn (vượt trội Solargraph về độ ổn định, tích hợp sẵn add-ons cho Rails, RSpec, RuboCop và Prism). **RuboCop** (chuyển sang backend Prism) và **StandardRB** đảm nhiệm lint/format; về kiểm thử, **Minitest** (tích hợp sẵn, ít phép màu metaprogramming, khởi động tức thì) và **RSpec** (DSL diễn đạt hành vi mạnh mẽ) tiếp tục là hai lựa chọn trụ cột.

```ruby
# frozen_string_literal: true

# Ví dụ dùng Prism (tích hợp sẵn trong Ruby 3.4 stdlib) để phân tích tĩnh AST
require "prism"

source = <<~RUBY
  def compute(x, y = 1) = x + y
RUBY

result = Prism.parse(source)
if result.success?
  def_node = result.value.statements.body.first
  puts "Method: #{def_node.name}, params: #{def_node.parameters.requireds.map(&:name)}"
end

# Tệp chữ ký RBS tương ứng (sig/calculator.rbs) cho kiểm tra tĩnh bằng Steep:
# class Calculator
#   def compute: (Integer x, ?Integer y) -> Integer
# end
```

:::modern2026 Chuẩn Toolchain Ruby 2026: Prism Default Parser, Ruby LSP, Bundler Multi-Platform & Gradual Typing | status=evolved
So với giai đoạn Ruby 2.x (nơi `parse.y` gắn chặt vào CRuby khiến công cụ phân tích tĩnh phân mảnh giữa Ripper, `parser` gem và Tree-sitter, còn IDE hầu như không có type-aware refactoring), bộ công cụ Ruby năm 2026 đã chuyển sang kiến trúc thống nhất: **Prism** làm xương sống parser mặc định trên toàn bộ VM lẫn linter/LSP; **Ruby LSP** chuẩn hóa trải nghiệm IDE; **Bundler multi-platform precompiled gems** giảm mạnh thời gian dựng image container; và **RBS/Steep** cùng **Sorbet** (với xu hướng hội tụ comment kiểu RBS nội tuyến `#: (Integer) -> String`) mang lại an toàn kiểu tăng dần mà không phá vỡ bản chất động của Ruby.
:::

Sau khi đã nắm chắc cú pháp, idioms đặc trưng và quy trình công cụ hiện đại, Phần 2 sẽ mổ xẻ tầng sâu nhất của CRuby: cách từng đối tượng được bố trí thành các ô nhớ 40-byte và biến chiều rộng trên Heap, cơ chế Object Shapes, trình biên dịch YJIT viết bằng Rust, cũng như ranh giới thực sự giữa GVL, Fiber và Ractor.
