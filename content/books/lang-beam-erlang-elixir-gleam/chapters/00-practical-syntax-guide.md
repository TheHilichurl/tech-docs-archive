# Chương 0: Cẩm nang Cú pháp Thực tế Erlang, Elixir & Gleam — Từ Số 0 đến Tự viết Chương trình

Hệ sinh thái **BEAM** nổi tiếng nhờ vận hành hàng triệu kết nối song song bền bỉ (như WhatsApp, Discord). Trên cùng nền tảng này, năm 2026 có ba ngôn ngữ chính:

- **Elixir (1.17+):** Cú pháp hiện đại, thân thiện nhất với người mới và lập trình viên chuyển từ Python/JS/Ruby; là ngôn ngữ chính xuyên suốt ví dụ trong chương này.
- **Erlang (OTP 27):** Ngôn ngữ gốc có cú pháp gọn theo phong cách logic, cực kỳ ổn định trong hạ tầng viễn thông.
- **Gleam (1.x):** Ngôn ngữ kiểu tĩnh chặt chẽ kiểu Rust/Elm trên BEAM, bắt lỗi sai kiểu ngay lúc biên dịch.

Bạn không cần biết trước kiến thức về máy ảo hay bộ nhớ. Hãy đọc lần lượt, gõ lại và chạy thử từng đoạn mã dưới đây để tự viết được chương trình thực tế ngay.

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Với Elixir, bạn lưu mã vào tệp `.exs` (script) và chạy thẳng mà không cần bước biên dịch thủ công (tệp `.ex` dùng cho dự án lớn).

```elixir
# Tệp: hello.exs — Chạy bằng lệnh: elixir hello.exs
defmodule Greeter do
  @moduledoc """
  Module chào hỏi người dùng (chú thích tài liệu nhiều dòng).
  """

  @doc "Đọc tên từ bàn phím và in lời chào."
  def run do
    # IO.gets/1 in câu nhắc và chờ người dùng nhập rồi bấm Enter
    raw_name = IO.gets("Nhập tên của bạn: ")
    # String.trim/1 cắt ký tự xuống dòng (\n) thừa ở cuối chuỗi
    name = String.trim(raw_name)

    # #{...} chèn giá trị biến trực tiếp vào chuỗi (interpolation)
    IO.puts("Xin chào, #{name}! Chào mừng đến với BEAM.")
    # IO.inspect/2 in mọi cấu trúc dữ liệu kèm nhãn để debug nhanh
    IO.inspect({:length, String.length(name)}, label: "Thông tin")
  end
end

# Gọi hàm run/0 trong module Greeter để bắt đầu chạy
Greeter.run()
```

**Ý nghĩa từng thành phần:**
- **Comment:** Elixir dùng `#` (1 dòng) và `@moduledoc """..."""` / `@doc """..."""` (tài liệu nhiều dòng). Cả ba ngôn ngữ BEAM đều **không có** cặp `/* ... */`.
- **`defmodule ... do ... end`:** Định nghĩa module (tên luôn viết hoa `PascalCase`). Khối lệnh Elixir mở bằng `do` và đóng bằng `end`.
- **`IO.gets/1`, `IO.puts/1`, `IO.inspect/2`:** Đọc một dòng từ bàn phím, in chuỗi ra màn hình, và in dữ liệu thô để kiểm tra lỗi.

**Cách chạy thử trên cả 3 ngôn ngữ:**
- **Elixir:** Chạy file bằng `elixir hello.exs`, hoặc gõ `iex` để mở cửa sổ tương tác thử từng dòng lệnh.
- **Erlang (OTP 27):** Dùng `%` cho comment, dấu chấm `.` kết thúc câu lệnh, đọc/ghi qua `io:get_line/1` và `io:format/2`. Biên dịch & chạy: `erlc hello.erl` rồi `erl -noshell -s hello run -s init stop`.
- **Gleam (1.x):** Dùng `//` cho comment và ngoặc nhọn `{ ... }`. Tạo dự án mẫu bằng `gleam new hello`, in chữ qua `io.println("Chào!")` (sau khi `import gleam/io`) rồi chạy `gleam run`.

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Nguyên tắc cốt lõi trên BEAM là **dữ liệu bất biến (immutable)**: bạn không sửa trực tiếp vùng giá trị cũ mà luôn tạo giá trị mới. Tuy nhiên, cách đặt lại tên biến khác nhau giữa 3 ngôn ngữ:

- **Elixir (Rebinding):** Biến viết thường `snake_case` (`total_price`). Được phép gán lại tên biến sang giá trị mới (`x = x + 1`). Khi muốn so sánh với giá trị cũ thay vì gán mới, đặt dấu mũ `^` phía trước (`^x`). Hằng số module khai báo bằng `@ten_hang gia_tri`.
- **Erlang (Single-Assignment):** Biến **bắt buộc viết hoa chữ cái đầu** (`Count`, `Name`); từ viết thường như `ok` là **atom**, không phải biến! Mỗi biến trong hàm chỉ được gán **đúng 1 lần** (muốn tính tiếp phải đặt tên mới `Count1 = Count + 1`). Hằng số macro dùng `-define(VAT, 0.1).` và gọi qua `?VAT`.
- **Gleam (Static Shadowing):** Khai báo biến bằng `let` (`let count = 1`), cho phép viết `let count = count + 1` để che biến cũ. Hằng số dùng `const vat = 0.1`.

```elixir
# Tệp: types_demo.exs — Chạy: elixir types_demo.exs
defmodule TypesDemo do
  @vat_rate 0.1 # Hằng số gắn tại lúc biên dịch

  def demo do
    quantity = 3               # Integer: số nguyên, hỗ trợ gạch dưới 120_000 cho dễ đọc
    unit_price = 120_000
    discount = 0.15            # Float: bắt buộc có số ở hai bên dấu chấm (0.15, không viết .15)
    is_vip = true              # Boolean: true hoặc false
    status = :confirmed        # Atom: hằng số đại diện cho chính tên gọi, làm nhãn trạng thái
    customer = "Minh Anh"      # String: chuỗi UTF-8 luôn nằm trong ngoặc kép "..."
    note = nil                 # Giá trị rỗng (tương đương null/None)

    # Ép kiểu tường minh (Elixir không tự cộng chuỗi "2" với số 3)
    extra = String.to_integer("2")
    raw_total = (quantity + extra) * unit_price * (1.0 - discount + @vat_rate)

    IO.puts("Khách: #{customer} | Trạng thái: #{status} | VIP: #{is_vip}")
    IO.puts("Ghi chú: #{inspect(note)} | Tổng: " <> Integer.to_string(round(raw_total)) <> " VND")
  end
end

TypesDemo.demo()
```

### Đối chiếu nhanh Erlang/OTP 27 và Gleam

Trong Erlang cổ điển, `"hello"` là danh sách mã ký tự; từ **OTP 27**, hãy dùng `~"hello"` để tạo chuỗi UTF-8 gọn nhẹ:

```erlang
%% Tệp: basics.erl | Biên dịch: erlc basics.erl | Chạy: erl -noshell -s basics run -s init stop
-module(basics).
-export([run/0]).
-define(VAT_RATE, 0.1).

run() ->
    Status = confirmed,          % Atom viết thường; biến bắt buộc viết hoa
    Price = 100000,
    Total = round(Price * (1 + ?VAT_RATE)),
    Label = ~"Thành tiền",       % Chuỗi UTF-8 sigil chuẩn OTP 27
    io:format("~ts: ~p VND (~p)~n", [Label, Total, Status]).
```

Riêng **Gleam 1.x** **không có `nil`/`null`**: khi dữ liệu có thể vắng mặt, Gleam dùng `Option(a)` (`Some(val)` hoặc `None`), và các hàm chuyển kiểu như `int.parse("42")` trả về `Ok(42)` hoặc `Error(Nil)` để ép lập trình viên xử lý lỗi ngay.

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

**Các toán tử cần lưu ý:**
- **Phép chia `/`:** Trong Elixir và Erlang, `/` **luôn trả về float** (`6 / 2 == 3.0`). Chia lấy nguyên và phần dư dùng `div(7, 2)` và `rem(7, 2)` (Erlang viết `7 div 2`, `7 rem 2`). Ngược lại, Gleam dùng `/` cho chia nguyên trên `Int` (`7 / 2 == 3`) và `/.` cho `Float` (`7.0 /. 2.0`).
- **So sánh:** Elixir có `==` (giá trị, `5 == 5.0` là `true`) và `===` (chặt cả kiểu, `5 === 5.0` là `false`). Erlang dùng `=:=` để so sánh chặt và `/=` cho khác. Gleam chỉ cho so sánh cùng kiểu bằng `==` / `!=`.
- **Logic & Chuỗi:** `and`/`or`/`not` (nghiêm ngặt boolean) vs `&&`/`||`/`!` (hỗ trợ truthy/falsy: chỉ `false` và `nil` là sai; Erlang dùng `andalso`/`orelse`). Ghép chuỗi dùng `<>`.

**Tại sao BEAM không có `for (i = 0; ...)` hay `while`, và cách chọn vòng lặp đúng:**
Vì dữ liệu bất biến không thể tăng biến đếm `i++` tại chỗ, mọi vòng lặp trên BEAM quy về 3 mẫu:
1. **Duyệt tập hợp có sẵn (~90% trường hợp):** Dùng `Enum.each`, `Enum.map`, `Enum.filter`, `Enum.reduce`. Muốn thoát sớm kiểu `break`, dùng `Enum.reduce_while/3` trả về `{:cont, acc}` hoặc `{:halt, acc}`.
2. **Tạo danh sách mới ngắn gọn theo điều kiện lọc:** Dùng `for` comprehension (Elixir) hoặc `[X * 2 || X <- List]` (Erlang).
3. **Số bước lặp chưa biết trước (thay thế `while`):** Dùng hàm đệ quy tự gọi lại tới khi gặp nhánh dừng.

```elixir
# Tệp: control_flow.exs — Chạy: elixir control_flow.exs
defmodule ControlFlow do
  def check_score(score) do
    # if/else cho 2 nhánh; cond thay cho chuỗi else-if dài
    status = if score >= 50, do: "Đạt", else: "Chưa đạt"
    grade =
      cond do
        score >= 85 -> "Xuất sắc"
        score >= 70 -> "Khá"
        score >= 50 -> "Trung bình"
        true -> "Cần ôn lại" # Nhánh mặc định
      end

    # case so khớp mẫu cấu trúc dữ liệu + điều kiện phụ `when`
    reward =
      case {status, score} do
        {"Đạt", s} when s >= 90 -> "Học bổng"
        {"Đạt", _} -> "Chứng chỉ"
        {"Chưa đạt", _} -> "Thi lại"
      end
    IO.puts("Điểm #{score}: #{status} | #{grade} | #{reward}")
  end

  def loops_demo do
    # 1. `for` comprehension: lọc số chẵn và bình phương
    evens = for n <- 1..6, rem(n, 2) == 0, do: n * n
    IO.inspect(evens, label: "Số chẵn bình phương")

    # 2. `Enum.reduce_while`: cộng dồn và dừng sớm (thay `break`) khi vượt 10
    sum =
      Enum.reduce_while([3, 4, 5, 6], 0, fn x, acc ->
        if acc + x > 10, do: {:halt, acc}, else: {:cont, acc + x}
      end)
    IO.puts("Tổng dừng sớm: #{sum}")

    # 3. Đệ quy thay cho `while`
    countdown(3)
  end

  def countdown(0), do: IO.puts("Xuất phát!")
  def countdown(n) when n > 0 do
    IO.puts("Đếm ngược: #{n}")
    countdown(n - 1)
  end
end

ControlFlow.check_score(92)
ControlFlow.loops_demo()
```

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hàm trên BEAM **không dùng từ khóa `return`** — biểu thức cuối cùng trong hàm tự động là giá trị trả về. Ngoài ra, hàm được phân biệt theo tên **kèm số lượng tham số (arity)**, ví dụ `greet/1` và `greet/2` là hai hàm khác nhau.

```elixir
# Tệp: functions_demo.exs — Chạy: elixir functions_demo.exs
defmodule Pricing do
  # def: công khai | defp: nội bộ chỉ dùng trong module này
  defp round_vnd(amount), do: round(amount)

  # Tham số mặc định dùng dấu \\
  def greet(name, prefix \\ "Bạn"), do: "Xin chào #{prefix} #{name}!"

  # Đa mệnh đề hàm + guard `when`: thay thế if/else lồng nhau
  def shipping(kg, :express) when kg > 0, do: round_vnd(30_000 + kg * 8_000)
  def shipping(kg, :standard) when kg > 0, do: round_vnd(15_000 + kg * 4_000)
  def shipping(_kg, _method), do: 0
end

IO.puts(Pricing.greet("Lan"))
IO.puts(Pricing.greet("Hùng", "Anh"))

# Closure (hàm ẩn danh bắt biến bên ngoài): gọi qua biến bắt buộc dùng dấu chấm `.(`
tax = 0.08
apply_tax = fn price -> round(price * (1 + tax)) end
IO.puts("Phí ship sau thuế: #{apply_tax.(Pricing.shipping(2.5, :express))} VND")

# Toán tử đường ống |> đẩy kết quả bước trước vào tham số ĐẦU TIÊN của bước sau
"  10000, 25000, 40000  "
|> String.trim()
|> String.split(",")
|> Enum.map(&String.trim/1)
|> Enum.map(&String.to_integer/1)
|> Enum.map(&(&1 + 1_000)) # Dạng rút gọn &(&1 ...): &1 là tham số thứ 1
|> Enum.sum()
|> then(&IO.puts("Tổng đơn: #{&1} VND"))
```

**Khác biệt nhanh ở Erlang & Gleam:**
- **Erlang:** Hàm mặc định là private; muốn gọi từ ngoài phải liệt kê trong `-export([greet/1, greet/2]).`. Không có tham số mặc định `\\` (tự viết `greet(Name) -> greet(Name, ~"Bạn").`). Hàm ẩn danh viết `F = fun(X) -> X * 2 end` và gọi `F(5)` (không cần dấu chấm).
- **Gleam:** Hàm công khai thêm `pub` và **ghi rõ kiểu**: `pub fn add(a: Int, b: Int) -> Int { a + b }`. Hỗ trợ `|>`, lambda viết là `fn(x) { x * 2 }` và gọi `double(5)`.

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Bốn cấu trúc dữ liệu nền tảng + `Struct` đáp ứng hầu hết tác vụ hàng ngày:
- **List (`[1, 2, 3]`):** Danh sách linh hoạt; thêm đầu siêu nhanh bằng `[moi | cu]`. Không viết `list[0]`, hãy dùng `List.first(list)` hoặc `Enum.at(list, 0)`.
- **Tuple (`{:ok, "xong"}`):** Nhóm cố định 2–4 giá trị (đọc qua `elem(t, 0)`). Gleam viết tuple là `#("ok", 200)`.
- **Map (`%{name: "An"}` / `%{"a" => 1}`):** Từ điển khóa–giá trị. Đọc khóa atom bằng `user.name`, đọc khóa bất kỳ bằng `Map.get(m, key, default)`.
- **MapSet (`MapSet.new([...])`):** Tập hợp không trùng lặp, kiểm tra tồn tại nhanh qua `MapSet.member?/2`.
- **Struct (`defstruct`):** Khuôn mẫu Map có trường cố định, báo lỗi nếu viết sai tên trường.

```elixir
# Tệp: collections_strings.exs — Chạy: elixir collections_strings.exs
defmodule DataTools do
  defstruct [:name, role: :member]

  def run do
    # 1. LIST: thêm đầu, nối đuôi, đếm độ dài
    tasks = ["Viết code", "Chạy test"]
    tasks = ["Họp sáng" | tasks] ++ ["Báo cáo"]
    IO.puts("Đầu tiên: #{List.first(tasks)} | Tổng: #{length(tasks)}")

    # 2. TUPLE: nhóm cố định và phá cấu trúc
    {x, y} = {10, 25}
    IO.puts("Tọa độ: x=#{x}, y=#{y}")

    # 3. MAP CRUD: Create -> Read -> Update -> Delete
    scores = %{an: 85, binh: 90}
    an_score = Map.get(scores, :an, 0)         # Read an toàn
    scores = Map.put(scores, :chi, 88)         # Create khóa mới
    scores = %{scores | an: 95}                # Update khóa ĐÃ có
    scores = Map.delete(scores, :binh)         # Delete khóa
    IO.inspect(scores, label: "Điểm sau CRUD (An=#{an_score})")

    # 4. MAPSET: loại trùng & giao hai tập hợp
    a = MapSet.new(["beam", "elixir", "otp"])
    b = MapSet.new(["elixir", "gleam"])
    IO.inspect(MapSet.to_list(MapSet.intersection(a, b)), label: "Ngôn ngữ chung")

    # 5. STRUCT & CHUỖI: trim, split, replace, contains?, join
    user = %DataTools{name: "  nguyễn văn an  "}
    clean = user.name |> String.trim() |> String.split(" ") |> Enum.map(&String.capitalize/1) |> Enum.join(" ")
    slug = clean |> String.downcase() |> String.replace(" ", "-")
    IO.puts("Tên: #{clean} | Có 'Nguyễn': #{String.contains?(clean, "Nguyễn")} | Slug: #{slug}")
  end
end

DataTools.run()
```

### Tương đương chuẩn kiểu tĩnh trên Gleam 1.x

```gleam
// Tệp trong dự án Gleam: src/demo_collections.gleam — Chạy: gleam run
import gleam/dict
import gleam/int
import gleam/io
import gleam/list
import gleam/string

pub type Member {
  Member(name: String, points: Int)
}

pub fn main() {
  let clean_tags =
    "  beam, elixir , gleam  "
    |> string.split(",")
    |> list.map(string.trim)
    |> string.join(" | ")
  io.println("Tags: " <> clean_tags)

  let scores = dict.from_list([#("An", 80), #("Bình", 95)])
  let updated = dict.insert(scores, "Chi", 88)
  let member = Member(name: "An", points: 100)

  case dict.get(updated, member.name) {
    Ok(val) -> io.println(member.name <> ": " <> int.to_string(val))
    Error(Nil) -> io.println("Không tìm thấy")
  }
}
```

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

### Tổ chức module & xử lý lỗi phong cách BEAM

- **Tổ chức mã:** Trong dự án Elixir (`mix new my_app`), mã đặt ở `lib/` với đuôi `.ex`; dùng `alias MyApp.Billing` để gọi gọn `Billing.pay(...)` hoặc `import Enum, only: [map: 2]`. Ở Erlang, 1 file `.erl` = 1 module và luôn gọi `module:ham(...)`. Ở Gleam, đường dẫn tệp ánh xạ thẳng sang `import folder/file`.
- **Xử lý lỗi:** Với lỗi dự kiến (dữ liệu nhập sai, không thấy khóa), hàm BEAM trả về `{:ok, gia_tri}` hoặc `{:error, ly_do}` (Gleam dùng `Ok`/`Error`), sau đó nối nhiều bước an toàn bằng khối `with` (Elixir), `maybe` (`?=`, Erlang OTP 27) hoặc `use ... <- result.try(...)` (Gleam). Với ngoại lệ bất ngờ từ thư viện ngoài, Elixir dùng `try ... rescue ... after`.

### Chương trình tổng hợp: Bộ phân tích & thống kê chi tiêu

Đoạn mã 44 dòng dưới đây tự chạy hoàn chỉnh (`elixir expense_tracker.exs`), kết hợp `defstruct`, hàm phân tích chuỗi, `with` bắt lỗi, vòng lặp `Enum.reduce`, `Map.update` và định dạng báo cáo:

```elixir
# Tệp: expense_tracker.exs — Chạy ngay: elixir expense_tracker.exs
defmodule ExpenseTracker do
  defstruct [:title, :category, :amount]

  def parse_line(line) do
    with [title, cat, raw_amt] <- line |> String.trim() |> String.split("|"),
         {amount, ""} when amount > 0 <- Integer.parse(String.trim(raw_amt)) do
      {:ok, %ExpenseTracker{title: String.trim(title), category: String.trim(cat), amount: amount}}
    else
      _ -> {:error, "Dòng sai định dạng: #{inspect(line)}"}
    end
  end

  def summarize(raw_lines) do
    {valid, errors} =
      Enum.reduce(raw_lines, {[], []}, fn line, {ok_acc, err_acc} ->
        case parse_line(line) do
          {:ok, item} -> {[item | ok_acc], err_acc}
          {:error, msg} -> {ok_acc, [msg | err_acc]}
        end
      end)

    by_cat =
      Enum.reduce(valid, %{}, fn item, acc ->
        Map.update(acc, item.category, item.amount, &(&1 + item.amount))
      end)

    total = valid |> Enum.map(&(&1.amount)) |> Enum.sum()
    {Enum.reverse(valid), Enum.reverse(errors), by_cat, total}
  end
end

lines = [
  "Cà phê sáng | Ăn uống | 35000",
  "Sách Elixir | Học tập | 250000",
  "Lỗi | X | abc",
  "Bún chả | Ăn uống | 55000"
]
{items, errors, by_cat, total} = ExpenseTracker.summarize(lines)

IO.puts("=== BÁO CÁO CHI TIÊU (#{length(items)} giao dịch hợp lệ) ===")
Enum.each(by_cat, fn {cat, sum} -> IO.puts(" - #{cat}: #{sum} VND") end)
IO.puts("Tổng cộng: #{total} VND")
if errors != [], do: IO.puts("Cảnh báo (#{length(errors)}): #{Enum.join(errors, "; ")}")
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Quên gán lại kết quả khi sửa List/Map:** Viết `Map.put(user, :age, 20)` mà không hứng lại kết quả khiến `user` giữ nguyên giá trị cũ. Luôn viết `user = Map.put(user, :age, 20)`.
2. **Thiếu dấu chấm khi gọi hàm ẩn danh Elixir:** Phải viết `my_fn.(5)` thay vì `my_fn(5)`.
3. **Nhầm phép chia `/` và `list[0]`:** Trong Elixir/Erlang, `5 / 2` ra `2.5`; chia nguyên phải dùng `div(5, 2)`. Lấy phần tử List dùng `Enum.at(list, 0)`, không dùng `list[0]`.
4. **Gán lại biến viết hoa trong Erlang:** Viết `X = 1, X = 2.` sẽ crash với lỗi `badmatch`. Hãy đặt tên mới `X1 = X + 1.`.
5. **Gọi hàm tự viết trong `when`:** Guard `when` chỉ chấp nhận hàm chuẩn an toàn (`is_integer/1`, `length/1`, `rem/2`...), không gọi được hàm bất kỳ do bạn tự định nghĩa.
:::

## 7. Bảng Tra cứu Nhanh Cú pháp (Cheat Sheet Hàng ngày)

| Mục đích thực tế | Cú pháp mẫu | Giải thích ngắn gọn |
| :--- | :--- | :--- |
| Chạy script & REPL | `elixir app.exs` / `iex` | Chạy file Elixir ngay hoặc mở shell thử lệnh |
| Comment 1 dòng | `# Elixir` / `% Erlang` / `// Gleam` | Chú thích cho người đọc (không có `/* */`) |
| In & đọc bàn phím | `IO.puts("Hi #{x}")` / `IO.gets("> ")` | Xuất chuỗi nội suy; đọc 1 dòng từ terminal |
| Hằng số module | `@rate 0.1` / `-define(R, 0.1).` / `const r = 0.1` | Giá trị cố định gắn lúc biên dịch |
| Chuỗi UTF-8 chuẩn | `"abc"` (Elixir/Gleam), `~"abc"` (OTP 27) | Chuỗi hiện đại, tránh dùng nháy đơn `'abc'` |
| Chia lấy nguyên & dư | `div(7, 2)` và `rem(7, 2)` | `/` trên Elixir/Erlang luôn ra float (`3.5`) |
| Rẽ nhánh nhiều điều kiện | `cond do a -> 1; true -> 2 end` | Thay thế chuỗi `if / else if`; `true` là mặc định |
| Khớp mẫu giá trị | `case res do {:ok, v} -> v; _ -> 0 end` | Kiểm tra cấu trúc và tách luôn giá trị `v` |
| Lặp biến đổi & lọc | `Enum.map(xs, &(&1 * 2))` / `Enum.filter/2` | Duyệt danh sách bất biến thay cho `for` |
| Lặp có dừng sớm | `Enum.reduce_while(xs, 0, fn x, a -> ... end)` | Trả `{:cont, a}` để tiếp tục, `{:halt, a}` để dừng |
| Hàm & tham số mặc định | `def f(x, y \\ 1), do: x + y` | Tự trả biểu thức cuối, không dùng `return` |
| Gọi hàm ẩn danh | `f = fn x -> x + 1 end; f.(5)` | Bắt buộc có dấu chấm `.` trước ngoặc trong Elixir |
| Đường ống dữ liệu | `s \|> String.trim() \|> String.upcase()` | Đẩy kết quả bước trước làm đối số đầu bước sau |
| Cập nhật Map & xử lý lỗi | `%{u \| age: 26}` / `with {:ok, v} <- f() do` | Cập nhật khóa đã có; nối chuỗi tác vụ có thể lỗi |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
- **Chương 1–2:** Đi sâu bản chất `=` (Pattern Matching), tách gói tin nhị phân (`<<h::8, body::binary>>`), hệ kiểu tập hợp Elixir 1.17+, Macro AST và `use` trong Gleam.
- **Chương 3:** Thành thạo `mix`, `rebar3`, `gleam` CLI và chiến lược xử lý 3 lớp ngoại lệ BEAM.
- **Chương 4–6:** Khám phá nội tại máy ảo BEAM — tiến trình nhẹ ~2.5 KB, bộ lập lịch, kiến trúc Supervisor Tree và đánh đổi hiệu năng thực tế.
:::
