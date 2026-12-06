# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Nếu quản lý bộ nhớ cô lập là nền móng phần cứng, thì **Mô hình Tác nhân (Actor Model)** kết hợp với **bộ lập lịch chiếm quyền theo bộ đếm giảm dần (Preemptive Reduction-Counting Scheduler)** là động cơ vận hành toàn bộ hệ sinh thái BEAM. Tuy nhiên, vì BEAM ưu tiên cô lập lỗi và tính thời gian thực mềm hơn là tốc độ tính toán CPU thuần túy, việc nắm vững ranh giới giao tiếp mã bản địa (**Ports**, **NIFs**, **Rustler** và **Dirty Schedulers**) là kỹ năng bắt buộc với mọi kỹ sư hệ thống BEAM ở quy mô sản xuất.

## 1. Bộ lập lịch M:N Chiếm quyền theo 4.000 Reductions

Mỗi khi khởi chạy, ERTS tự động tạo ra đúng **1 luồng lập lịch hệ điều hành (OS Scheduler Thread) cho mỗi lõi CPU logic** (ví dụ máy chủ 16 lõi có 16 scheduler bình thường). Mỗi scheduler sở hữu một **hàng đợi chạy (run queue)** riêng và hỗ trợ cơ chế cân bằng tải đánh cắp công việc (work stealing) khi một lõi rảnh rỗi.

Khác với `async/await` trong Rust/JS hay goroutine trước Go 1.14 (vốn mang tính hợp tác — cooperative scheduling, dễ bị một vòng lặp CPU dài làm đói các tác vụ khác), bộ lập lịch BEAM mang tính **chiếm quyền tuyệt đối (preemptive)**:

- Mỗi khi một tiến trình BEAM được đưa vào lõi CPU thực thi, nó được cấp phát một ngân sách cố định bằng **4.000 reductions** (1 reduction xấp xỉ 1 lời gọi hàm hoặc 1 thao tác BIF cơ bản; các hàm nặng như `lists:sort/1` hay khớp regex tiêu tốn nhiều reduction tương ứng với độ dài dữ liệu).
- Bộ đếm giảm dần sau mỗi lời gọi hàm hoặc bước nhảy đệ quy đuôi. Ngay khi ngân sách chạm `0` (hoặc tiến trình chờ tin nhắn ở `receive` / chờ I/O), máy ảo **cưỡng chế tạm dừng tiến trình**, đẩy nó xuống cuối hàng đợi chạy và chuyển ngữ cảnh sang tiến trình tiếp theo trong khoảng ~100–200 nano-giây.
- Kết quả thực tế: ngay cả khi 10 tiến trình đang chạy đệ quy tính toán nặng bão hòa CPU, hàng chục nghìn tiến trình phục vụ HTTP/WebSocket khác trên cùng máy chủ vẫn nhận được lát cắt CPU đều đặn mà không bị treo độ trễ đuôi.

## 2. Actor Model, Hộp thư Chọn lọc và Cây Giám sát OTP

Mọi tiến trình trên BEAM giao tiếp duy nhất qua **truyền tin bất đồng bộ (asynchronous message passing)** tới định danh `PID` (`pid ! msg` trong Erlang, `send(pid, msg)` trong Elixir, `process.send(subject, msg)` có kiểm tra kiểu tĩnh trong Gleam). Cơ chế nhận tin `receive` cho phép **đối sánh chọn lọc (selective receive)**: nếu tin nhắn đầu hộp thư không khớp mẫu, nó được giữ lại trong hàng đợi để xử lý sau. Để tránh việc lời gọi đồng bộ kiểu `GenServer.call` phải quét toàn bộ hộp thư `O(N)` khi có hàng chục nghìn tin nhắn tồn đọng, trình biên dịch BEAM áp dụng tối ưu **`recv_mark` / `recv_set`**: khi tạo tham chiếu duy nhất `make_ref()` ngay trước lúc gửi yêu cầu, máy ảo đánh dấu vị trí cuối hộp thư tại thời điểm gửi và chỉ quét phần tin nhắn đến *sau* mốc đó.

Trên nền nguyên thủy `spawn` / `link` / `monitor`, thư viện chuẩn **OTP** xây dựng hai trụ cột công nghiệp: **GenServer** (tiến trình quản lý trạng thái chuẩn hóa) và **Supervisor Tree** (cây giám sát tự phục hồi):

```elixir
# Elixir/OTP: GenServer quản lý phiên làm việc + Supervisor với chiến lược :one_for_one
defmodule RateLimiter.Bucket do
  use GenServer

  # --- Client API ---
  def start_link(opts) do
    name = Keyword.fetch!(opts, :name)
    GenServer.start_link(__MODULE__, opts, name: name)
  end

  def allow?(server), do: GenServer.call(server, :allow)

  # --- Server Callbacks ---
  @impl true
  def init(opts) do
    capacity = Keyword.get(opts, :capacity, 100)
    refill_ms = Keyword.get(opts, :refill_ms, 1_000)
    :timer.send_interval(refill_ms, :refill)
    {:ok, %{tokens: capacity, capacity: capacity}}
  end

  @impl true
  def handle_call(:allow, _from, %{tokens: t} = state) when t > 0 do
    {:reply, :ok, %{state | tokens: t - 1}}
  end

  def handle_call(:allow, _from, state) do
    {:reply, {:error, :rate_limited}, state}
  end

  @impl true
  def handle_info(:refill, %{capacity: cap} = state) do
    {:noreply, %{state | tokens: cap}}
  end
end

defmodule RateLimiter.Supervisor do
  use Supervisor

  def start_link(init_arg), do: Supervisor.start_link(__MODULE__, init_arg, name: __MODULE__)

  @impl true
  def init(_init_arg) do
    children = [
      {RateLimiter.Bucket, name: :api_bucket, capacity: 500, refill_ms: 1_000},
      {RateLimiter.Bucket, name: :auth_bucket, capacity: 20, refill_ms: 1_000}
    ]
    # Nếu một worker sụp đổ quá 3 lần trong 5 giây, Supervisor tự hủy để báo tầng trên
    Supervisor.init(children, strategy: :one_for_one, max_restarts: 3, max_seconds: 5)
  end
end
```

Ba chiến lược khởi động lại cốt lõi của Supervisor — `:one_for_one` (chỉ khởi động lại tiến trình hỏng), `:one_for_all` (khởi động lại toàn bộ anh em khi chúng phụ thuộc lẫn nhau) và `:rest_for_one` (khởi động lại tiến trình hỏng cùng các tiến trình khởi tạo sau nó) — biến khả năng chịu lỗi từ các khối `try/catch` rời rạc thành một cấu trúc cây kiến trúc kiểm chứng được.

## 3. Thay mã Nóng (Hot Code Upgrades) trên BEAM đang Chạy

BEAM được thiết kế từ thập niên 1980 cho tổng đài viễn thông Ericsson AXD301 (đạt độ khả dụng thực tế 99,9999999%) với khả năng nâng cấp phần mềm mà không ngắt kết nối cuộc gọi đang diễn ra. Cơ chế cốt lõi nằm ở **bảng mã hai phiên bản (dual-version code server)**: tại mọi thời điểm, máy ảo có thể giữ song song tối đa hai phiên bản của cùng một module là **`current` (hiện hành)** và **`old` (cũ)**.

- Mọi **lời gọi cục bộ** (không kèm tên module, ví dụ `loop(State)`) tiếp tục chạy trên phiên bản mã hiện tại của tiến trình đó.
- Mọi **lời gọi đầy đủ có định danh module** (`?MODULE:loop(State)`) luôn tra cứu bảng export toàn cục và tự động nhảy sang phiên bản **`current` mới nhất**.
- Khi nâng cấp phiên bản đang chạy cho một `gen_server`, trình điều khiển release (`release_handler`) lần lượt gọi `sys:suspend/1` (tạm dừng xử lý tin nhắn mới), nạp module `.beam` mới, kích hoạt callback `code_change/3` để chuyển đổi cấu trúc dữ liệu trạng thái từ schema cũ sang schema mới, và gọi `sys:resume/1` để tiếp tục phục vụ mà không mất một gói tin hay kết nối TCP nào:

```erlang
%% Erlang/OTP: Nâng cấp nóng cấu trúc trạng thái từ v1 (3-tuple) sang v2 (map)
-module(session_worker).
-behaviour(gen_server).
-vsn("2.0.0").
-export([init/1, handle_call/3, handle_cast/2, code_change/3]).

init(UserId) ->
    {ok, #{user_id => UserId, hits => 0, tier => standard}}.

handle_call(stats, _From, State) -> {reply, State, State}.
handle_cast(hit, #{hits := H} = State) -> {noreply, State#{hits => H + 1}}.

%% Được OTP gọi tự động khi nâng cấp nóng từ phiên bản "1.0.0" lên "2.0.0"
code_change("1.0.0", {state_v1, UserId, Hits}, _Extra) ->
    NewState = #{user_id => UserId, hits => Hits, tier => standard},
    {ok, NewState};
%% Hỗ trợ hạ cấp nóng (downgrade) khi rollback release
code_change({down, "1.0.0"}, #{user_id := UserId, hits := Hits}, _Extra) ->
    {ok, {state_v1, UserId, Hits}}.
```

Lưu ý giới hạn vật lý của bảng mã hai phiên bản: nếu bạn nạp phiên bản thứ ba trong khi vẫn còn tiến trình đang chạy kẹt ở phiên bản `old` đầu tiên, ERTS bắt buộc phải **hủy (purge/kill)** mọi tiến trình đang giữ con trỏ lệnh ở phiên bản `old` đó trước khi đẩy `current` xuống làm `old` mới.

## 4. Biên giới Giao tiếp Native (FFI): Ports vs Rustler NIFs & Dirty Schedulers

Khi cần tích hợp thư viện C/C++/Rust hoặc thực thi các tác vụ tính toán nặng (mã hóa tùy chỉnh, xử lý ảnh, nén Zstd, phân tích HTML tốc độ cao), hệ sinh thái BEAM cung cấp hai cơ chế chính với sự đánh đổi hoàn toàn đối nghịch giữa **độ an toàn cô lập** và **độ trễ gọi hàm**:

1. **Ports (Cô lập Tiến trình Hệ điều hành):** BEAM khởi chạy chương trình native như một **tiến trình OS tách biệt** (qua `open_port({spawn_executable, ...})`) và giao tiếp qua `stdin`/`stdout` đóng khung độ dài (`{packet, 4}`). Nếu mã C bị lỗi `SIGSEGV`, rò rỉ bộ nhớ hay treo vô hạn, **chỉ tiến trình Port đó sụp đổ**; tiến trình BEAM chủ nhận tín hiệu thoát `{Port, {exit_status, Code}}` và Supervisor lập tức khởi động lại Port sạch. Nhược điểm là tốn chi phí tuần tự hóa dữ liệu và chuyển ngữ cảnh IPC của hệ điều hành.
2. **NIFs (Native Implemented Functions) & Rustler:** Biên dịch mã C hoặc Rust thành thư viện động (`.so` / `.dll` / `.dylib`) và nạp thẳng vào **cùng không gian địa chỉ bộ nhớ** với tiến trình BEAM qua C ABI `erl_nif.h`. Lời gọi hàm diễn ra với độ trễ hàng chục nano-giây và đọc trực tiếp mảng byte của BEAM binary mà không cần sao chép (`enif_inspect_binary`). Tuy nhiên, NIF tiềm ẩn hai mối nguy chí mạng:
   - **Nguy cơ sập toàn bộ VM:** Một lỗi dereference con trỏ null hoặc tràn bộ đệm trong C NIF sẽ làm sập toàn bộ BEAM VM (kéo theo hàng triệu tiến trình đang chạy). Đây là lý do **Rustler** (viết NIF bằng Rust an toàn bộ nhớ, tự động chặn panic Rust trước khi vượt qua ranh giới C FFI để chuyển thành Erlang exception) đã trở thành chuẩn công nghiệp 2026 thay thế hầu hết C NIF thủ công.
   - **Nguy cơ làm nghẽn bộ lập lịch 4.000 reductions:** Mã native không bị BEAM đếm reduction. Nếu một NIF chạy lâu hơn **~1 mili-giây** trên scheduler bình thường, nó làm đóng băng hoàn toàn lõi CPU đó và phá vỡ cơ chế phân chia công bằng của BEAM.
3. **Dirty Schedulers:** Giải pháp chuẩn của ERTS là cung cấp thêm hai nhóm luồng riêng biệt: **Dirty CPU Schedulers** (mặc định bằng số lõi CPU) và **Dirty I/O Schedulers** (mặc định 10 luồng). Bằng cách gắn cờ `ERL_NIF_DIRTY_JOB_CPU_BOUND` (hoặc `schedule = "DirtyCpu"` trong Rustler), hàm NIF nặng được đẩy sang luồng Dirty chạy song song với các scheduler bình thường mà không làm giảm tính phản hồi thời gian thực của toàn hệ thống.

```rust
// Rustler NIF (src/lib.rs): Tính băm/xử lý CPU nặng an toàn trên Dirty CPU Scheduler
use rustler::{Binary, Env, Error, NewBinary};

// Chạy trên Dirty CPU Scheduler để không chặn vòng lặp 4000 reductions của BEAM
#[rustler::nif(schedule = "DirtyCpu")]
fn xor_transform<'a>(env: Env<'a>, input: Binary<'a>, key: u8) -> Result<Binary<'a>, Error> {
    let mut output = NewBinary::new(env, input.len());
    let dst = output.as_mut_slice();
    for (i, byte) in input.as_slice().iter().enumerate() {
        dst[i] = byte ^ key;
    }
    Ok(output.into())
}

rustler::init!("Elixir.CryptoBridge");
```

Phía Elixir chỉ cần khai báo stub `use Rustler, otp_app: :my_app, crate: :crypto_bridge` cùng hàm `def xor_transform(_bin, _key), do: :erlang.nif_error(:nif_not_loaded)`. Khi gọi `CryptoBridge.xor_transform(payload, 0x5A)`, BEAM truyền trực tiếp con trỏ bộ đệm `payload` sang Rust, đẩy sang Dirty CPU Scheduler và trả về kết quả `Binary` được cấp phát đúng chuẩn quản lý bộ nhớ của ERTS.

:::concept Ma trận Quyết định Biên giới FFI: Port vs Normal NIF vs Dirty Rustler NIF
- **Dùng Port (hoặc C-Node phân tán):** Khi gọi thư viện C/C++ phức tạp không thể kiểm soát độ an toàn bộ nhớ (ví dụ `ffmpeg`, `ImageMagick`, trình biên dịch ngoài), thời gian chạy dài và độ trễ IPC vài chục micro-giây có thể chấp nhận được. Lỗi crash được khoanh vùng tuyệt đối ở cấp tiến trình OS.
- **Dùng Normal NIF (Rustler):** Chỉ dành cho hàm siêu nhanh kết thúc chắc chắn dưới **1 ms** (ví dụ parse chuỗi nhỏ, tính toán cấu trúc dữ liệu nhẹ), cần độ trễ nano-giây và tần suất gọi cực lớn.
- **Dùng Dirty Scheduler NIF (Rustler `DirtyCpu` / `DirtyIo`):** Chuẩn vàng 2026 cho xử lý nặng bằng Rust (nén dữ liệu, phân tích HTML/XML dung lượng lớn, mật mã học, tiền xử lý tensor) cần truy cập trực tiếp bộ đệm binary mà không làm sụp đổ máy ảo hay cản trở bộ lập lịch chiếm quyền của BEAM.
:::
