# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Hệ sinh thái BEAM không phải là một ngôn ngữ đơn lẻ mà là một liên minh đa ngôn ngữ cùng biên dịch xuống chung tập lệnh bytecode của máy ảo BEAM (`.beam`), chia sẻ cùng một bộ thực thi ERTS (Erlang Runtime System) và thư viện chuẩn OTP. Ba đại diện chủ lực năm 2026 gồm **Erlang/OTP 27** (nguyên thủy, cú pháp chịu ảnh hưởng Prolog), **Elixir 1.17+** (cú pháp hiện đại, hỗ trợ macro AST và hệ kiểu tập hợp tiệm tiến) và **Gleam 1.x** (hệ kiểu tĩnh Hindley-Milner nghiêm ngặt biên dịch xuống BEAM hoặc JavaScript). Hiểu cú pháp cốt lõi của cả ba đòi hỏi nhìn xuyên qua lớp vỏ bề mặt để thấy mô hình dữ liệu bất biến và đối sánh mẫu đồng nhất ở tầng máy ảo.

## 1. Biến, Bất biến và Gán đơn (Single-Assignment vs Rebinding)

Mọi cấu trúc dữ liệu trong BEAM đều **bất biến (immutable)** theo thiết kế: không có lệnh ghi đè tại chỗ lên một vùng nhớ heap đã cấp phát cho tiến trình. Tuy nhiên, ngữ nghĩa của toán tử `=` và khả năng gắn lại tên biến khác nhau rõ rệt giữa ba ngôn ngữ:

- **Erlang (Single-Assignment thuần túy):** Biến bắt buộc viết hoa chữ cái đầu (`Count`, `_Unused`). Toán tử `=` không phải phép gán mà là phép đối sánh mẫu (pattern matching). Khi `X` chưa ràng buộc, `X = 42.` gán `42` cho `X`; nếu sau đó viết `X = 43.`, runtime lập tức phát sinh ngoại lệ `{badmatch, 43}`.
- **Elixir (Rebinding + Pin Operator):** Biến viết thường theo `snake_case`. Phép `=` vẫn là pattern matching, nhưng Elixir cho phép *rebinding* — trỏ định danh biến sang một giá trị bất biến mới trong phạm vi từ vựng hiện tại (trình biên dịch tạo tên biến SSA nội bộ kiểu `x@1`, `x@2`). Khi muốn đối sánh với giá trị hiện tại của biến thay vì gán lại, ta dùng toán tử ghim `^` (pin operator): `^expected = actual`.
- **Gleam (Static Shadowing):** Khai báo biến bằng `let`, cho phép che khuất (shadowing) biến cùng tên trong cùng khối lệnh mà không làm biến cũ trở nên khả biến. Khác với Erlang/Elixir, phép `let` yêu cầu mẫu vế trái phải bao phủ toàn bộ (exhaustive) trừ khi lập trình viên chủ động viết `let assert` để chấp nhận rủi ro panic ở runtime.

```erlang
%% Erlang/OTP 27: Single-assignment, pattern matching và sigil chuỗi UTF-8 (~"...")
-module(core_syntax).
-export([parse_event/1]).

parse_event(#{type := <<"login">>, user := User, retries := N}) when N >= 0 ->
    Status = ok,
    %% Sigil ~"..." trong OTP 27 tạo UTF-8 binary trực tiếp mà không cần <<"..."/utf8>>
    Msg = ~"Authenticated",
    {Status, User, Msg};
parse_event(_) ->
    {error, invalid_payload}.
```

## 2. Quang phổ Hệ kiểu: Từ Động sang Tĩnh Hindley-Milner

Một đặc trưng độc đáo của BEAM là khả năng vận hành cùng lúc ba triết lý kiểm tra kiểu trên chung một runtime:

1. **Erlang (Kiểu động + Đặc tả tùy chọn):** Kiểm tra kiểu diễn ra tại runtime thông qua thẻ kiểu (tag bits) trong từng từ máy (machine word). Lập trình viên bổ sung `-type` và `-spec` để công cụ phân tích tĩnh như **Dialyzer** (dựa trên *success typing* — chỉ báo lỗi khi chắc chắn 100% thất bại) hoặc **eqWAlizer** (kiểm tra kiểu dần theo hướng mạnh hơn của WhatsApp) phát hiện sai lệch lúc biên dịch.
2. **Elixir 1.17+ (Gradual Set-Theoretic Type System):** Thay vì chỉ dựa vào Dialyzer, lõi trình biên dịch Elixir từ bản 1.17 đã tích hợp hệ kiểu tập hợp tiệm tiến (do Giuseppe Castagna và đội ngũ José Valim thiết kế). Mọi kiểu được biểu diễn như tập hợp toán học hỗ trợ hợp (`integer() or float()`), giao và phủ định (`not nil`). Trình biên dịch tự động suy luận kiểu của map, struct, toán tử so sánh, nhánh `case` và cảnh báo truy cập trường không tồn tại ngay lúc biên dịch mà chưa cần chú thích tường minh.
3. **Gleam 1.x (Kiểu tĩnh Hindley-Milner đầy đủ):** Mọi biểu thức được suy luận kiểu hoàn toàn lúc biên dịch, không có `null`, không có `nil`, không có ép kiểu ngầm. Kiểu dữ liệu đại số (Algebraic Data Types — `pub type`) được biên dịch trực tiếp thành Erlang tagged tuples hoặc atoms (khi biến thể không có trường), mang lại chi phí runtime bằng 0 cho các lớp trừu tượng kiểu.

```elixir
# Elixir 1.17+: Struct, rebinding, pin operator và suy luận kiểu tập hợp tại compile-time
defmodule Order do
  @enforce_keys [:id, :amount_cents]
  defstruct [:id, :amount_cents, status: :pending]

  def transition(%Order{status: expected} = order, expected, next_status)
      when next_status in [:paid, :cancelled] do
    # Rebinding tạo tham chiếu mới; bản gốc `order` vẫn bất biến
    updated = %{order | status: next_status}
    {:ok, updated}
  end

  def transition(%Order{status: actual}, expected, _next) do
    {:error, {:invalid_state, expected: expected, actual: actual}}
  end
end
```

## 3. Chuỗi, Bitstring và Bẫy Charlist

Cách biểu diễn chuỗi ký tự là điểm phân nhánh lịch sử quan trọng nhất giữa Erlang và hai ngôn ngữ đàn em:

- **Charlist vs UTF-8 Binary:** Trong Erlang cổ điển, chuỗi nằm trong dấu ngoặc kép `"hello"` thực chất là một danh sách liên kết các số nguyên Unicode code point `[104, 101, 108, 108, 111]`. Trên kiến trúc 64-bit, mỗi phần tử danh sách chiếm 2 từ máy (16 byte: 1 word giá trị + 1 word con trỏ `cdr`), nghĩa là chuỗi 1 MB dạng charlist tiêu tốn tới 16 MB RAM! Để lưu văn bản hiệu quả, chuẩn sản xuất trên BEAM bắt buộc dùng **UTF-8 Binary** (`<<"hello"/utf8>>` hoặc `~"hello"` từ OTP 27) nơi dữ liệu xếp liền kề theo từng byte.
- **Elixir và Gleam:** Cả hai đảo ngược mặc định này: dấu ngoặc kép `"hello"` luôn là UTF-8 binary liên tục trong bộ nhớ. Elixir dùng dấu nháy đơn `'hello'` (hoặc sigil `~c"hello"` khuyên dùng từ 1.15+) khi cần truyền charlist sang các hàm Erlang cũ. Gleam tách bạch hoàn toàn giữa kiểu `String` (luôn là UTF-8 hợp lệ) và `BitArray` (chuỗi bit/byte tùy ý).
- **IO Lists (`iolist`):** Vì binary bất biến nên nối chuỗi lặp lại (`a <> b <> c`) tạo nhiều bản sao trung gian tốn kém. BEAM tối ưu thao tác xuất dữ liệu bằng **iolist** — cấu trúc cây lồng nhau tùy ý của binaries và byte integers, ví dụ `["GET ", Path, " HTTP/1.1\r\n"]`. Việc ghép nối chỉ tốn `O(1)` để tạo ô cons mới; tầng C driver/socket của ERTS sẽ duyệt cây và ghi thẳng qua `writev()` (scatter-gather I/O) mà không cần ghép thành chuỗi phẳng.

## 4. Tập hợp (Collections) và Chia sẻ Cấu trúc

Hệ sinh thái BEAM cung cấp một bộ tập hợp tinh gọn, tối ưu cho bất biến thông qua chia sẻ cấu trúc (structural sharing):

| Cấu trúc | Cú pháp Erlang / Elixir / Gleam | Độ phức tạp truy cập | Đặc tính bộ nhớ & Ứng dụng |
| :--- | :--- | :--- | :--- |
| **Atom** | `ok` / `:ok` / biến thể không trường | `O(1)` so sánh | Lưu trong bảng toàn cục không bao giờ được GC (giới hạn mặc định 1.048.576 atom). |
| **Tuple** | `{ok, V}` / `{:ok, v}` / `#(a, b)` | `O(1)` đọc theo chỉ số | Mảng liên tục trên heap; cập nhật phần tử tốn `O(N)` do phải sao chép toàn bộ tuple. |
| **List** | `[H \| T]` / `[h \| t]` / `[h, ..t]` | `O(1)` đầu, `O(N)` cuối | Danh sách liên kết đơn; thêm đầu `[x \| list]` chia sẻ nguyên phần đuôi `list`. |
| **Map** | `#{k => v}` / `%{k: v}` / `dict.Dict` | `O(1)` nhỏ / `O(log32 N)` lớn | Dưới 32 khóa dùng Flatmap (2 tuple song song); từ 32 khóa tự chuyển sang HAMT 32 nhánh. |

Trong Erlang, `record` (`-record(user, {id, name})`) chỉ là cú pháp đường ở tiền xử lý biến thành tuple có phần tử đầu là tên record (`{user, 1, ~"Ana"}`), không tồn tại ở runtime. Elixir `defstruct` xây dựng trên nền Map có khóa đặc biệt `__struct__: ModuleName`, giúp kiểm tra khóa tĩnh lúc biên dịch và hỗ trợ đa hình qua Protocol.

## 5. Luồng Điều khiển, Đối sánh Mẫu và Guard

BEAM không có vòng lặp `for` hay `while` khả biến truyền thống. Mọi phép lặp đều quy về **đệ quy đuôi (tail recursion)** hoặc các hàm bậc cao (`lists:foldl/3`, `Enum.reduce/3`, `list.fold`), nơi trình biên dịch biến lời gọi cuối cùng thành lệnh nhảy (`jump`) tái sử dụng nguyên khung ngăn xếp (stack frame) với bộ nhớ `O(1)`.

Luồng điều khiển rẽ nhánh dựa trên đa mệnh đề hàm (multi-clause functions) kết hợp với **guard (`when`)**. Để đảm bảo đối sánh mẫu không gây hiệu ứng phụ (side-effect) và kết thúc trong thời gian xác định, biểu thức trong guard bị hạn chế nghiêm ngặt vào tập nhỏ các hàm nội tại (BIFs) thuần khiết như `is_integer/1`, `tuple_size/1`, `map_size/1`, `byte_size/1` và các phép toán số học/logic cơ bản. Không thể gọi hàm người dùng tự định nghĩa trong guard; lỗi runtime xảy ra bên trong guard (ví dụ chia cho 0 hoặc lấy `hd([])`) không làm crash tiến trình mà âm thầm đánh giá nhánh guard đó thành `false` để chuyển sang mệnh đề kế tiếp.

## 6. Hàm, Arity, Closure và Generics

Trong BEAM, một hàm được định danh duy nhất bởi bộ ba `Module:Function/Arity` (gọi tắt là MFA). Do đó `Enum.map/2` và `Enum.map/3` (nếu có) là hai hàm hoàn toàn tách biệt trong bảng export của module. Hàm ẩn danh (closure) bắt giữ các biến ngoài phạm vi bằng cách sao chép giá trị (hoặc con trỏ tới vùng bất biến) vào cấu trúc môi trường của fun object.

```gleam
// Gleam 1.x: Kiểu tĩnh Hindley-Milner, ADT, Generics và đối sánh mẫu vét cạn
import gleam/list

pub type Tree(a) {
  Empty
  Node(value: a, left: Tree(a), right: Tree(a))
}

pub fn fold_tree(tree: Tree(a), acc: b, f: fn(b, a) -> b) -> b {
  case tree {
    Empty -> acc
    Node(value, left, right) -> {
      let acc_left = fold_tree(left, acc, f)
      let acc_mid = f(acc_left, value)
      fold_tree(right, acc_mid, f)
    }
  }
}

pub fn sum_even_squares(nums: List(Int)) -> Int {
  nums
  |> list.filter(fn(n) { n % 2 == 0 })
  |> list.fold(0, fn(acc, n) { acc + n * n })
}
```

Trong ví dụ Gleam ở trên, kiểu tham số hóa `Tree(a)` và hàm đa hình `fold_tree` sử dụng cơ chế **type erasure** khi biên dịch xuống BEAM: mọi thông tin kiểu tĩnh `a`, `b` được kiểm chứng tuyệt đối lúc biên dịch và xóa sạch ở mã `.beam` đầu ra, nhờ vậy `Node(value, left, right)` biên dịch thẳng thành Erlang tuple `{node, Value, Left, Right}` mà không gây phình mã (monomorphization bloat) như C++ hay Rust.

:::concept Tại sao `=` là Pattern Matching và Arity `/N` là danh tính hàm?
Trên BEAM, mỗi hàm nhiều mệnh đề (`area({circle, R}) -> ...; area({rect, W, H}) -> ...`) được trình biên dịch hạ tầng biên dịch thành một **cây quyết định tối ưu (decision tree)** kiểm tra thẻ kiểu và cấu trúc dữ liệu ngay tại đầu hàm bằng các chỉ thị thanh ghi `is_tuple`, `test_arity`, `select_val`. Phép `=` thực chất là trường hợp suy biến một nhánh của đối sánh mẫu đó. Trong khi đó, việc gắn chặt `Arity` vào danh tính hàm (`foo/1` khác `foo/2`) giúp bảng nhảy export của BEAM ánh xạ trực tiếp tới đúng số lượng thanh ghi đối số (`x0..xN-1`) mà không cần xử lý truyền thiếu/thừa tham số hay cơ chế varargs động lúc chạy — một tối ưu then chốt giúp lời gọi hàm giữa các module giữ được độ trễ cực thấp và hỗ trợ thay mã nóng (hot code upgrade) an toàn theo từng chữ ký hàm.
:::
