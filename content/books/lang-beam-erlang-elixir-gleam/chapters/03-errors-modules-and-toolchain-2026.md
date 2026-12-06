# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Trên nền tảng BEAM, xử lý lỗi không chỉ là cú pháp bắt ngoại lệ cục bộ mà gắn chặt với kiến trúc tiến trình cô lập và hệ thống nạp mã động. Song song đó, giai đoạn 2024–2026 chứng kiến một bước nhảy vọt về chuỗi công cụ (toolchain) và phân tích tĩnh trên cả ba ngôn ngữ: Erlang/OTP 27 chuẩn hóa tài liệu và JSON trong thư viện lõi, Elixir 1.17+ đưa hệ kiểu tập hợp vào trình biên dịch mặc định, còn Gleam 1.x thiết lập tiêu chuẩn trải nghiệm lập trình viên một tệp thực thi duy nhất viết bằng Rust.

## 1. Phân tầng Lỗi: Giá trị Trả về vs Ba Lớp Ngoại lệ BEAM

Một nguyên tắc bất di bất dịch trong cộng đồng BEAM là tách bạch giữa **lỗi nghiệp vụ dự kiến (expected errors)** và **sự cố hệ thống bất thường (unexpected faults)**:

- **Lỗi dự kiến (Control Flow bằng dữ liệu):** Mọi thao tác I/O, phân tích đầu vào, hay quy tắc nghiệp vụ có thể thất bại hợp lệ đều trả về giá trị tường minh thay vì ném ngoại lệ: `{ok, Value} | {error, Reason}` (Erlang), `{:ok, value} | {:error, reason}` (Elixir), và `Ok(value) | Error(reason)` (Gleam). Các chuỗi xử lý lỗi được kết nối bằng `maybe` (`?=` trong OTP 27), `with` (Elixir) hoặc `use ... <- result.try(...)` (Gleam).
- **Ba lớp ngoại lệ của BEAM VM:** Khi một tiến trình gặp sự cố thực sự hoặc bị hủy, máy ảo phân biệt rõ ba loại tín hiệu bất thường:
  1. **`error`:** Lỗi runtime do hệ thống phát sinh (`badmatch`, `function_clause`, `badarg`, `undef`) hoặc do `erlang:error/1` / Elixir `raise`. Luôn đính kèm stacktrace.
  2. **`exit`:** Tín hiệu kết thúc tiến trình (`exit/1` nội bộ hoặc `exit/2` gửi từ tiến trình khác). Supervisor và các tiến trình liên kết (`link`/`monitor`) phản ứng trực tiếp với lớp tín hiệu này.
  3. **`throw`:** Cơ chế thoát phi cục bộ (non-local return) để nhảy ra khỏi đệ quy sâu; không đại diện cho lỗi hệ thống và không nên để lọt ra ngoài biên giới module.

```erlang
%% Erlang/OTP 27: Xử lý lỗi theo tầng với `maybe` (EEP-49) và `try..catch` phân lớp
-module(config_loader).
-moduledoc "Nap va giai ma cau hinh JSON bang module `json` tich hop trong OTP 27.".
-export([load_port/1]).

-doc "Doc tep JSON va trich xuat cong mang hop le; chan ngoai le giai ma.".
load_port(Path) ->
    maybe
        {ok, Bin} ?= file:read_file(Path),
        {ok, Map} ?= decode_safe(Bin),
        #{<<"port">> := Port} ?= Map,
        true ?= is_integer(Port) andalso Port > 0 andalso Port < 65536,
        {ok, Port}
    else
        {error, Reason} -> {error, Reason};
        _ -> {error, invalid_port_config}
    end.

decode_safe(Bin) ->
    try
        %% Module `json` chinh thuc co trong stdlib tu OTP 27, hieu nang cao
        {ok, json:decode(Bin)}
    catch
        error:{unexpected_end, _} -> {error, truncated_json};
        error:{invalid_byte, _, _} -> {error, malformed_json};
        throw:Reason -> {error, {thrown, Reason}}
    end.
```

Điểm cần lưu ý trong Elixir là sự khác biệt giữa `rescue` (chỉ bắt các ngoại lệ struct có nguồn gốc từ lớp `error`) và `catch` (bắt được cả `throw`, `exit`, và Erlang raw `error`). Trong Gleam, ngôn ngữ không cung cấp cú pháp `try/catch` ở mã người dùng thông thường: mọi lỗi đều phải mô hình hóa bằng `Result(a, e)`; chỉ khi gọi sang mã Erlang không an toàn qua FFI mới dùng thư viện bao bọc (`gleam_erlang` / `exception`) để chuyển ngoại lệ BEAM về `Result`.

## 2. Hệ thống Module, Không gian tên Phẳng và Khả năng Liên thông

Trên thực tế ở tầng BEAM VM, **không tồn tại hệ thống thư mục hay phân cấp không gian tên (namespace hierarchy)**. Mọi module khi nạp vào bảng mã của máy ảo đều chỉ là một **atom phẳng duy nhất**:

- **Erlang:** Tệp `my_worker.erl` khai báo `-module(my_worker).` biên dịch thành `my_worker.beam` với tên atom là `'my_worker'`. Xung đột tên giữa hai thư viện khác nhau phải tránh bằng quy ước đặt tiền tố thủ công (ví dụ `cowboy_req`, `hackney_pool`).
- **Elixir:** Cú pháp `defmodule MyApp.Billing.Invoice` chỉ là đường cú pháp sinh ra atom `'Elixir.MyApp.Billing.Invoice'`. Tên lồng nhau không tạo quan hệ cha–con hay phạm vi ẩn đặc biệt nào ngoài quy tắc đặt bí danh (`alias`).
- **Gleam:** Tệp nằm ở `src/my_app/billing/invoice.gleam` biên dịch thành module BEAM có tên `'my_app@billing@invoice'`. Nhờ quy ước ngăn cách `@`, Gleam loại bỏ hoàn toàn xung đột tên module trong cùng dự án mà vẫn tương thích 100% với bộ nạp mã Erlang.

Về kiểm soát truy cập (visibility), Erlang dùng `-export([fn/arity])` (và `-export_type/1`), Elixir dùng `def` vs `defp` (cùng `@doc false` cho hàm nội bộ cần gọi xuyên module), còn Gleam tiến xa hơn với **`pub opaque type`**: cho phép xuất một kiểu dữ liệu ra ngoài để dùng trong chữ ký hàm nhưng che giấu hoàn toàn các hàm khởi tạo (constructors), buộc người gọi chỉ có thể tạo hoặc biến đổi giá trị thông qua các hàm kiểm chứng bất biến (smart constructors) của module đó.

Khả năng liên thông (interoperability) giữa cả ba ngôn ngữ đạt chi phí gọi hàm bằng 0 vì cùng chung quy ước dữ liệu BEAM:

```gleam
// Gleam 1.x: Gọi trực tiếp hàm Erlang/OTP và Elixir thông qua @external + Opaque Type
pub opaque type PositiveInt {
  PositiveInt(Int)
}

pub fn from_int(n: Int) -> Result(PositiveInt, Nil) {
  case n > 0 {
    True -> Ok(PositiveInt(n))
    False -> Error(Nil)
  }
}

// Liên kết trực tiếp hàm BIF erlang:monotonic_time/1 (0 chi phí chuyển đổi)
@external(erlang, "erlang", "monotonic_time")
pub fn monotonic_time_ms(unit: TimeUnit) -> Int

pub type TimeUnit {
  Millisecond
}

// Gọi hàm từ module Elixir `Elixir.URI`
@external(erlang, "Elixir.URI", "encode_www_form")
pub fn uri_encode(input: String) -> String
```

## 3. Build Toolchain, Quản lý Gói và Đóng gói Chuẩn 2026

Cả ba ngôn ngữ chia sẻ chung kho gói **Hex.pm** (với bộ giải phụ thuộc thuật toán PubGrub/Hex solver và tệp khóa bảo đảm tái lập bản dựng), nhưng mỗi nhánh sở hữu một công cụ build chuyên biệt đạt độ chín cao vào năm 2026:

1. **Hệ sinh thái Erlang (`rebar3` + OTP 27 + ELP):**
   - `rebar3` là chuẩn tuyệt đối quản lý biên dịch, phụ thuộc Hex, bộ kiểm thử `Common Test` / `EUnit`, và đóng gói release qua `relx`.
   - **OTP 27** đánh dấu bước ngoặt lớn khi đưa tài liệu chuẩn **EEP-48** (`-moduledoc`, `-doc`) vào thẳng ngôn ngữ (cho phép `ExDoc` tạo tài liệu đồng nhất cho Erlang, Elixir và Gleam), bổ sung module `json` hiệu năng cao vào thư viện chuẩn, và cho phép truyền sigil chuỗi.
   - Ở mảng IDE và phân tích tĩnh, **ELP (Erlang Language Platform)** viết bằng Rust (do Meta/WhatsApp phát triển) kết hợp với **eqWAlizer** đã trở thành lựa chọn hàng đầu thay thế cho các language server cũ chậm chạp.
2. **Hệ sinh thái Elixir (`mix` + Gradual Type System + Releases):**
   - `mix` tích hợp toàn diện vòng đời phát triển: `mix deps.get`, `mix compile`, `mix format`, `mix test` (chạy kiểm thử song song theo tiến trình bằng `ExUnit`), và `mix release`.
   - Từ Elixir 1.17–1.18, trình biên dịch tự chạy pha kiểm tra kiểu tập hợp ngay trong `mix compile`, bắt lỗi sai kiểu map/struct, nhánh chết (unreachable clauses) và gọi hàm sai kiểu dữ liệu mà không cần bước chạy Dialyzer nặng nề kéo dài hàng phút. Kết hợp với **Credo** (static code analysis) và **Expert** (LSP thế hệ mới hợp nhất nỗ lực từ ElixirLS/Lexical/Next LS), trải nghiệm phát triển được nâng cấp toàn diện.
3. **Hệ sinh thái Gleam (`gleam` CLI đơn nhị phân):**
   - Toàn bộ trình biên dịch, trình quản lý gói Hex, formatter, trình kiểm tra kiểu, bộ chạy test (`gleeunit`) và **Language Server (`gleam lsp`)** được đóng gói trong **một tệp nhị phân Rust duy nhất**. Thời gian kiểm tra kiểu và biên dịch tăng dần thường tính bằng mili-giây, hỗ trợ song song hai đích biên dịch `target = "erlang"` và `target = "javascript"` chỉ bằng một dòng trong `gleam.toml`.

```elixir
# mix.exs chuẩn 2026: Quản lý phụ thuộc đa ngôn ngữ (Elixir + Gleam + Rust NIF) và Release
defmodule TelemetryHub.MixProject do
  use Mix.Project

  def project do
    [
      app: :telemetry_hub,
      version: "2.4.0",
      elixir: "~> 1.17",
      start_permanent: Mix.env() == :prod,
      deps: deps(),
      releases: [
        telemetry_hub: [
          include_executables_for: [:unix],
          applications: [runtime_tools: :permanent],
          steps: [:assemble, :tar]
        ]
      ]
    ]
  end

  defp deps do
    [
      {:bandit, "~> 1.6"},         # HTTP/1.1 & HTTP/2 server thuần Elixir trên ThousandIsland
      {:jason, "~> 1.4"},          # Hoặc dùng trực tiếp :json của OTP 27
      {:rustler, "~> 0.35"},       # Biên dịch NIF viết bằng Rust an toàn bộ nhớ
      {:credo, "~> 1.7", only: [:dev, :test], runtime: false}
    ]
  end
end
```

Để triển khai lên môi trường sản xuất, các đội ngũ hiện đại không bao giờ chạy `mix run` hay `rebar3 shell` trên máy chủ mà sử dụng **`mix release`** / **`rebar3 release`** / **`gleam export erlang-shipment`**. Quy trình này đóng gói toàn bộ mã `.beam` đã biên dịch, cấu hình runtime (`config/runtime.exs`) và chính bản thân **ERTS** (Erlang Runtime System) thành một gói tự chứa (self-contained) không yêu cầu cài đặt sẵn Erlang hay Elixir trên container đích (như Alpine hoặc Debian Slim).

:::modern2026 Bước nhảy vọt Hệ kiểu & Toolchain BEAM (2024–2026) | status=evolved
Ba điểm yếu lịch sử từng khiến kỹ sư e ngại hệ sinh thái BEAM — thiếu kiểm tra kiểu tĩnh nhanh, thiếu JSON/tài liệu chuẩn trong Erlang, và sự phân mảnh của công cụ phân tích — đã thay đổi căn bản vào năm 2026:
- **Elixir 1.17–1.18 Gradual Set-Theoretic Types:** Chuyển kiểm tra kiểu từ công cụ ngoài (Dialyzer vốn nổi tiếng khó đọc thông báo lỗi và chậm xây dựng PLT) vào thẳng lõi trình biên dịch Elixir, phát hiện lỗi kiểu cấu trúc theo thời gian thực.
- **Gleam 1.x Production-Ready:** Mang hệ kiểu Hindley-Milner hoàn chỉnh cùng toolchain Rust tức thì lên trực tiếp BEAM và Hex.pm, đồng thời gọi liền mạch các thư viện OTP/Elixir hiện hữu.
- **Erlang/OTP 27 Standardization:** Tích hợp `json` vào `stdlib`, chuẩn hóa `-moduledoc`/`-doc` (EEP-48), bật mặc định `maybe` (EEP-49) và tăng tốc BeamAsm JIT, tạo nền tảng thống nhất chưa từng có cho toàn bộ tam giác Erlang–Elixir–Gleam.
:::
