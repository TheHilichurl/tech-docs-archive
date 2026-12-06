# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu chương đầu mô tả nền móng bất biến chung của BEAM, thì bản sắc thực sự của Erlang, Elixir và Gleam nằm ở các cấu trúc cú pháp đặc trưng được thiết kế để giải quyết ba bài toán kinh điển của hệ thống phân tán và viễn thông: phân tách giao thức nhị phân ở tốc độ dây (wire speed), biến đổi dữ liệu tuyến tính dễ đọc và trừu tượng hóa mẫu thiết kế đồng thời mà không đánh mất tính tường minh.

## 1. Toán tử Pipe (`|>`) và Luồng Biến đổi Dữ liệu

Do dữ liệu trên BEAM bất biến, mã nguồn thực tế thường là chuỗi các hàm thuần khiết nhận trạng thái cũ và trả về trạng thái mới. Erlang không có toán tử pipe tích hợp, dẫn đến thói quen đánh số biến (`State1 = f(State0), State2 = g(State1)`). Elixir và Gleam khắc phục sự rườm rà này bằng toán tử **pipe (`|>`)**:

- **Elixir:** `a |> f(b, c)` được mở rộng lúc biên dịch (thực chất là một macro trong `Kernel`) thành `f(a, b, c)` — luôn chèn vế trái vào **đối số đầu tiên**. Quy ước toàn hệ sinh thái Elixir vì thế đặt cấu trúc dữ liệu chính (subject) ở vị trí tham số đầu tiên (`Enum.map(list, fn)`, `Map.put(map, k, v)`).
- **Gleam:** Hỗ trợ cơ chế tương tự nhưng thông minh hơn về mặt vị trí: nếu hàm đích có nhiều đối số, `|>` mặc định truyền vào vị trí đầu tiên, nhưng cho phép dùng ký tự gạch dưới `_` để chỉ định vị trí chèn bất kỳ (`payload |> dict.insert(cache, key, _)`), giúp kết nối trơn tru với các thư viện Erlang vốn thường đặt đối số dữ liệu ở vị trí cuối cùng.

Ở phía Erlang, OTP 25 giới thiệu và **OTP 27 bật mặc định** biểu thức `maybe ... else ... end` (EEP-49) với toán tử đối sánh có điều kiện `?=`. Đây là câu trả lời chính thức của Erlang cho bài toán "cầu thang `case` lồng nhau" (nested case pyramid) khi xâu chuỗi các thao tác có thể thất bại, tương đương với `with` trong Elixir.

## 2. Đối sánh Mẫu Nhị phân (Bitstring Pattern Matching)

Đây là một trong những tính năng mạnh nhất của toàn bộ hệ sinh thái BEAM, vượt trội so với phần lớn ngôn ngữ ứng dụng hiện đại trong việc viết trình phân tích gói tin mạng (TCP/IP, TLS, DNS, WebSocket, MQTT) hoặc định dạng tệp nhị phân. Thay vì thao tác dịch bit (`>>`, `&`, `|`) thủ công dễ sai lệch endianness và biên độ byte, lập trình viên khai báo trực tiếp bố cục bit bằng cú pháp `<<...>>`:

```elixir
# Elixir: Giải mã tiêu đề gói tin IPv4 (RFC 791) trực tiếp ở tầng bit, zero-copy payload
defmodule IPv4Parser do
  def parse(<<
        4::size(4),                 # Version bắt buộc bằng 4 (4 bit)
        ihl::unsigned-size(4),      # Internet Header Length (số từ 32-bit)
        _dscp::size(6),
        _ecn::size(2),
        total_length::big-unsigned-integer-size(16),
        identification::big-size(16),
        flags::bitstring-size(3),
        frag_offset::big-size(13),
        ttl::size(8),
        protocol::size(8),
        checksum::big-size(16),
        src_ip::binary-size(4),
        dst_ip::binary-size(4),
        rest::binary
      >>)
      when ihl >= 5 and total_length >= ihl * 4 do
    options_bytes = (ihl - 5) * 4
    payload_bytes = total_length - ihl * 4

    case rest do
      <<options::binary-size(options_bytes),
        payload::binary-size(payload_bytes),
        _trailing::binary>> ->
        {:ok,
         %{
           id: identification,
           flags: flags,
           frag_offset: frag_offset,
           ttl: ttl,
           protocol: protocol,
           checksum: checksum,
           src: src_ip,
           dst: dst_ip,
           options: options,
           payload: payload
         }}

      _ ->
        {:error, :truncated_packet}
    end
  end

  def parse(_), do: {:error, :invalid_ipv4_header}
end
```

Điểm đáng kinh ngạc nằm ở tầng compiler BEAM (`beam_ssa_bsm`): toàn bộ khối khớp bit trên được biên dịch thành máy trạng thái đọc bit liên tiếp trên cùng một ngữ cảnh khớp (`bs_start_match3`), kiểm tra biên độ một lần duy nhất. Các phân đoạn như `src_ip`, `options` và `payload` không sao chép mảng byte mà tạo ra các **Sub-Binary** (con trỏ mỏng trỏ tới offset bên trong bộ đệm binary gốc), đạt hiệu năng phân tích giao thức cực cao mà vẫn an toàn bộ nhớ tuyệt đối. Gleam thừa hưởng trọn vẹn cú pháp `<<...>>` này với kiểm tra kiểu tĩnh ở compile-time cho từng đoạn `int`, `float`, `utf8`, `bytes`, `bits`.

## 3. Macro AST Thời điểm Biên dịch trong Elixir

Khác với macro thay thế chuỗi văn bản của C (`#define`), Elixir mang tính **đồng hình (homoiconic)** tương tự Lisp: mọi biểu thức Elixir đều có biểu diễn Cây Cú pháp Trừu tượng (AST) nội bộ dạng bộ ba `{function_or_atom, metadata_keyword_list, arguments_list}`. Ví dụ `1 + 2` có AST là `{:+, [context: Elixir], [1, 2]}`.

Cơ chế `quote` (biến mã thành dữ liệu AST) và `unquote` (chèn giá trị động vào bên trong AST đang dựng) cho phép lập trình viên mở rộng bản thân ngôn ngữ ngay lúc biên dịch thông qua `defmacro`. Bản thân các từ khóa `if`, `unless`, `defmodule`, `|>` hay `ExUnit` trong Elixir đều được cài đặt bằng macro chứ không phải cú pháp cứng trong parser. Để tránh lỗi vô tình ghi đè biến cục bộ của người gọi, macro Elixir mặc định áp dụng **hygiene (tính vệ sinh biến)**: biến khai báo bên trong `quote` chỉ tồn tại trong phạm vi của macro trừ khi cố ý thoát vệ sinh bằng `var!/1`.

```elixir
# Elixir: Compile-time AST Macro sinh hàm định tuyến tốc độ O(1) theo pattern matching
defmodule MiniRouter do
  defmacro __using__(_opts) do
    quote do
      import MiniRouter, only: [route: 3]
      Module.register_attribute(__MODULE__, :routes, accumulate: true)
      @before_compile MiniRouter
    end
  end

  defmacro route(method, path_segments, do: block) do
    quote do
      @routes {unquote(method), unquote(path_segments), unquote(Macro.escape(block))}
    end
  end

  defmacro __before_compile__(env) do
    routes = Module.get_attribute(env.module, :routes) |> Enum.reverse()

    clauses =
      for {method, segments, body} <- routes do
        quote do
          def dispatch(unquote(method), unquote(segments), var!(conn)) do
            unquote(body)
          end
        end
      end

    quote do
      unquote_splicing(clauses)
      def dispatch(_method, _path, _conn), do: {:error, :not_found}
    end
  end
end
```

Kỹ thuật này là xương sống của **Phoenix Framework** và **Ecto**: thay vì duyệt danh sách biểu thức chính quy ở runtime để tìm tuyến đường HTTP, Phoenix dùng macro biên dịch toàn bộ bảng định tuyến thành các mệnh đề hàm `match/3` sử dụng cây quyết định BEAM ngay lúc biên dịch.

## 4. Protocols và Behaviours: Hai Trục Đa hình trên BEAM

Hệ sinh thái BEAM phân tách rạch ròi hai loại đa hình mà các ngôn ngữ hướng đối tượng thường gộp chung vào `interface`:

- **Behaviours (`-callback` trong Erlang / `@callback` trong Elixir):** Đa hình **theo module**. Một module khai báo tuân thủ contract (`-behaviour(gen_server)` hoặc `@behaviour GenServer`) và cài đặt các hàm callback cố định (`init/1`, `handle_call/3`, `handle_cast/2`). Caller phải biết tên module cài đặt và gọi tường minh `Mod:handle_call(...)`.
- **Protocols (`defprotocol` / `defimpl` trong Elixir):** Đa hình **theo kiểu dữ liệu mở (open data-driven dispatch)** tương tự Haskell Typeclasses hoặc Rust Traits. Ta có thể định nghĩa `defprotocol Serializable` và sau đó viết `defimpl Serializable, for: MyStruct` ở bất kỳ thư viện nào mà không cần sửa mã nguồn gốc của kiểu dữ liệu. Để tránh chi phí tra cứu động ở runtime, bước `mix compile` mặc định thực hiện **Protocol Consolidation**: gom toàn bộ các bản cài đặt đã biết thành một bảng nhảy pattern-matching tĩnh duy nhất với độ trễ chỉ vài nano-giây.

## 5. Biểu thức `use` của Gleam: Sức mạnh Continuation không cần Macro

Gleam cố tình **loại bỏ hoàn toàn macro** nhằm giữ thời gian biên dịch cực nhanh, thông báo lỗi rõ ràng và mã nguồn dễ đọc ở quy mô nhóm lớn. Tuy nhiên, nếu thiếu macro, mã xử lý luồng lỗi lồng nhau (`result.try`) hoặc quản lý tài nguyên (callback pyramid) sẽ trở nên rườm rà. Giải pháp đột phá của Gleam là cú pháp **`use`** — một lớp đường cú pháp cực nhỏ biến phần còn lại của khối lệnh thành hàm ẩn danh truyền vào đối số cuối cùng của hàm gọi:

```gleam
// Gleam 1.x: Biểu thức `use` làm phẳng hoàn toàn chuỗi Result và quản lý tài nguyên
import gleam/result

pub type AuthError {
  MissingHeader
  InvalidToken
  UserNotFound
}

pub fn authenticate(
  headers: List(#(String, String)),
  fetch_user: fn(String) -> Result(String, AuthError),
) -> Result(String, AuthError) {
  use raw_token <- result.try(extract_bearer(headers))
  use user_id <- result.try(verify_signature(raw_token))
  use user <- result.try(fetch_user(user_id))
  Ok("welcome:" <> user)
}

fn extract_bearer(headers: List(#(String, String))) -> Result(String, AuthError) {
  case headers {
    [#("authorization", token), ..] -> Ok(token)
    [_, ..rest] -> extract_bearer(rest)
    [] -> Error(MissingHeader)
  }
}

fn verify_signature(token: String) -> Result(String, AuthError) {
  case token {
    "Bearer valid_" <> id -> Ok(id)
    _ -> Error(InvalidToken)
  }
}
```

Cơ chế `use` không gắn cứng với `Result` hay bất kỳ monad nào trong compiler: bất kỳ hàm bậc cao nào nhận callback ở tham số cuối (`result.try`, `bool.guard`, `option.then`, hay mở/đóng file an toàn) đều dùng được với `use`. Đây là sự cân bằng tinh tế giữa độ gọn của `do`-notation (Haskell) / `?` (Rust) và tính tối giản của cú pháp.

## 6. Comprehensions Đa tầng và OTP "Let-It-Crash" Idiom

Cả Erlang và Elixir đều trang bị **comprehensions** cực mạnh, hỗ trợ không chỉ list generator mà cả **binary generator** và **map generator** (mở rộng mạnh trong Erlang/OTP 26–27). Ví dụ trong Elixir, `for <<r::8, g::8, b::8 <- pixels>>, into: <<>>, do: <<b, g, r>>` đảo kênh màu RGB sang BGR trực tiếp giữa hai buffer nhị phân.

Sau cùng, idiom bao trùm toàn bộ hệ sinh thái là triết lý **Let-It-Crash** (Để nó sụp đổ) kết hợp với **Tagged Tuples**: thay vì viết hàng chục tầng kiểm tra phòng thủ cho các trường hợp bất khả kháng (mất kết nối socket đột ngột, lỗi nhất quán trạng thái nội bộ), tiến trình BEAM chỉ khớp mẫu đường đi hợp lệ (`{:ok, sock} = :gen_tcp.connect(...)`) và để tiến trình tự hủy ngay lập tức nếu bất biến bị phá vỡ. Một tiến trình giám sát (**Supervisor**) tách biệt hoàn toàn về bộ nhớ sẽ bắt tín hiệu `EXIT`, khởi động lại worker về trạng thái sạch ban đầu trong vài micro-giây mà không làm ảnh hưởng các tiến trình anh em khác.

:::concept So sánh ba triết lý mở rộng ngôn ngữ trên BEAM
Cùng chạy trên BEAM nhưng ba ngôn ngữ đại diện cho ba thái cực kỹ thuật về khả năng mở rộng cú pháp:
1. **Erlang Parse Transforms:** Cho phép can thiệp trực tiếp vào danh sách Erlang Abstract Format sau pha parse, nhưng API thô, thiếu hygiene và khó gỡ lỗi nên bị hạn chế tối đa trong các dự án hiện đại.
2. **Elixir Compile-Time AST Macros (`defmacro`):** Mạnh mẽ, có hygiene và hỗ trợ biên dịch DSL nội tuyến (như Phoenix Router, Ecto Query, LiveView HEEx) thành bytecode BEAM tối ưu tốc độ gốc, đổi lại làm tăng độ phức tạp khi truy vết luồng thực thi và kéo dài thời gian biên dịch khi phụ thuộc compile-time chồng chéo.
3. **Gleam `use` Continuation Sugar:** Từ chối hoàn toàn metaprogramming để đổi lấy tính minh bạch tuyệt đối (what you see is what runs), đồng thời giải quyết 90% nhu cầu kiểm soát luồng bất đồng bộ/lỗi bằng một quy tắc desugaring duy nhất ở parser.
:::
