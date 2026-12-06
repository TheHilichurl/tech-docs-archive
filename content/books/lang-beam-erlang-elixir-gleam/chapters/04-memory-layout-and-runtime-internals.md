# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để hiểu vì sao một nút máy chủ chạy BEAM có thể duy trì đồng thời 2 triệu kết nối WebSocket với độ trễ p99 ổn định ở mức mili-giây mà không bao giờ gặp hiện tượng "đóng băng toàn hệ thống" (stop-the-world GC pause), ta phải bóc tách cách mã nguồn Erlang, Elixir và Gleam được hạ tầng hóa xuống cấu trúc từ máy (tagged word), bố cục bộ nhớ cô lập theo tiến trình và trình biên dịch JIT **BeamAsm**.

## 1. Đường ống Biên dịch và Máy ảo Thanh ghi BeamAsm JIT

Khác với JVM hay CPython vốn là máy ảo ngăn xếp (stack-based VM), **BEAM** (Bogdan's/Björn's Erlang Abstract Machine) là một **máy ảo hướng thanh ghi (register-based VM)**. Kiến trúc này cung cấp tới 1.024 thanh ghi tạm/đối số `x(0)..x(1023)` dùng cho truyền tham số hàm và tính toán tức thời, cùng các khe ngăn xếp cục bộ `y(0)..y(N)` để lưu biến sống qua các lời gọi hàm.

Toàn bộ ba ngôn ngữ đều hội tụ về cùng một đường ống biên dịch hạ tầng trước khi chạm phần cứng:

```text
[Erlang .erl]  [Elixir .ex]  [Gleam .gleam]
      │              │              │
      ▼              ▼              ▼
  Abstract /     Macro Expand   HM Typecheck
  Parse Tree     & Elixir AST   & Erasure
      └──────────────┴──────────────┘
                     ▼
              Core Erlang (Functional IR)
                     ▼
          BEAM SSA (beam_ssa_type / bsm / opt)
                     ▼
           .beam Bytecode (Register Ops)
                     ▼
    BeamAsm JIT (AsmJit -> x86_64 / ARM64 Native Code lúc load module)
```

Từ Erlang/OTP 24 đến **OTP 27**, trình thông dịch bytecode vòng lặp `switch` truyền thống đã được thay thế mặc định trên x86_64 và ARM64 bằng **BeamAsm JIT** (xây dựng trên thư viện `AsmJit`). Điểm độc đáo của BeamAsm so với V8 (TurboFan) hay HotSpot C2 là **chiến lược biên dịch từng lệnh 1-1 lúc nạp module (load-time template JIT)** kết hợp thông tin suy luận kiểu tĩnh sinh ra từ pha `beam_ssa_type` của trình biên dịch. Khi nhận thấy một phép cộng chắc chắn nhận hai số nguyên nhỏ (small integers), trình biên dịch gắn cờ chỉ thị để BeamAsm phát sinh mã máy bỏ qua bước kiểm tra thẻ kiểu thừa thãi, nhưng tuyệt đối không thực hiện tối ưu phỏng đoán (speculative optimization) hay giải tối ưu (deoptimization) lúc chạy. Nhờ vậy, BeamAsm vừa tăng tốc thực thi trung bình 30%–130% so với trình thông dịch cũ, vừa giữ độ trễ khởi động tức thì và hành vi thời gian thực hoàn toàn dự đoán được.

## 2. Biểu diễn Dữ liệu Tầng Bit: Tagged Word (`Eterm`) và Alignment

Trên kiến trúc 64-bit, mọi giá trị trong BEAM đều là một từ máy 64-bit gọi là **`Eterm`**. Vì mọi đối tượng cấp phát trên heap đều được căn chỉnh biên độ 8-byte (8-byte alignment), 3 bit thấp nhất của mọi con trỏ hợp lệ luôn bằng `000`. ERTS tận dụng chính những bit thấp này làm **thẻ kiểu nội tuyến (primary & secondary tags)** để phân biệt giá trị trực tiếp (immediate) và con trỏ hộp (boxed pointer):

```text
64-bit Eterm Layout (LSB bên phải):
┌──────────────────────────────────────────────────────────┬────┐
│  Payload / Pointer Address (62 bits)                     │Tag │
└──────────────────────────────────────────────────────────┴────┘
  Tag = 00 : Header word (trên heap) hoặc Continuation Pointer (CP trên stack)
  Tag = 01 : List Pointer (trỏ thẳng tới cặp 2 word [Head | Tail], không có header!)
  Tag = 10 : Boxed Pointer (trỏ tới Header word: Tuple, Map, Float, BigInt, Binary, Fun)
  Tag = 11 : Immediate (không cấp phát heap!)
             ├─ ...0011 : Local PID
             ├─ ...0111 : Local Port
             ├─ ...1011 : Atom (chỉ số 32-bit vào bảng Atom toàn cục), Nil `[]`
             └─ ...1111 : Small Integer (60-bit có dấu: từ -2^59 đến 2^59 - 1)
```

Cách thiết kế này giải thích nhiều đặc tính hiệu năng cốt lõi của ngôn ngữ:

- **Số nguyên nhỏ, Atom và PID có chi phí heap bằng 0:** Chúng nằm gọn trong một thanh ghi CPU 64-bit. Phép so sánh hai Atom (`status == :ok`) thực chất là một lệnh `CMP` so sánh hai số nguyên 64-bit trong đúng 1 chu kỳ đồng hồ, bất kể tên atom dài bao nhiêu ký tự.
- **Ô danh sách `cons` không có header:** Con trỏ danh sách mang thẻ `01` trỏ trực tiếp tới 2 từ máy liền kề (`[Head, Tail]` = 16 byte trên 64-bit), tiết kiệm 33% bộ nhớ so với việc phải thêm 1 header word cho mỗi nút danh sách.
- **Tuple vs Map trên Heap:** Một Tuple `{a, b, c}` lưu liên tiếp `[Header(arity=3), a, b, c]` (32 byte), đọc phần tử thứ `i` bằng một phép cộng offset `O(1)`. Với **Map**, nếu số khóa nhỏ hơn hoặc bằng 32 (**Flatmap**), BEAM lưu hai tuple song song (một tuple khóa đã sắp xếp và một tuple giá trị) để tối ưu cache locality; khi vượt ngưỡng 32 khóa, Map tự động chuyển sang cấu trúc cây **HAMT** (Hash Array Mapped Trie) phân nhánh 32 chiều với chia sẻ cấu trúc bất biến.

## 3. Bố cục Bộ nhớ Tiến trình Cô lập và Bộ thu gom Rác Không Dừng Toàn cục

Điểm kiến trúc tạo nên khác biệt sinh tử giữa BEAM và JVM/Go/.NET nằm ở **đơn vị cô lập bộ nhớ**. Mỗi tiến trình BEAM (Actor) không dùng chung heap với bất kỳ tiến trình nào khác mà sở hữu một vùng nhớ riêng cực nhẹ, khởi điểm chỉ khoảng **~2.5 KB** (gồm khối điều khiển tiến trình PCB khoảng 300–400 byte + vùng heap/stack khởi tạo mặc định 233 từ máy ≈ 1.864 byte trên 64-bit + hộp thư mailbox):

```text
  Bộ nhớ Riêng của 1 Tiến trình BEAM (~2.5 KB ban đầu)
┌───────────────────────────────────────────────────────────┐
│  PCB (Process Control Block): PID, trạng thái, reductions │
├───────────────────────────────────────────────────────────┤
│  Heap (Young Generation) ──► tăng dần xuống dưới          │
│    [Tuple] [Cons] [Flatmap] [ProcBin -> Off-heap Refc]    │
│    ...                                                    │
│                       (Vùng trống)                        │
│    ...                                                    │
│  Stack (Frames y(0..N), CP) ◄── tăng dần lên trên         │
├───────────────────────────────────────────────────────────┤
│  Old Heap (sinh ra sau Minor GC nếu dữ liệu sống sót)     │
├───────────────────────────────────────────────────────────┤
│  Mailbox (Hàng đợi tin nhắn ngoài heap hoặc trên heap)    │
└───────────────────────────────────────────────────────────┘
```

Bố cục **Heap và Stack mọc ngược chiều về phía nhau trong cùng một khối cấp phát liên tục** mang lại hai lợi ích cực lớn:

1. **Cấp phát bộ nhớ `O(1)` bằng phép cộng con trỏ (bump-pointer allocation):** Tạo một đối tượng mới chỉ cần kiểm tra `htop + size <= stop` rồi dịch con trỏ `htop`, nhanh tương đương cấp phát trên stack của C và không cần khóa mutex vì không có tiến trình nào khác chạm vào vùng nhớ này.
2. **Per-Process Generational Copying GC (Thuật toán Cheney):** Khi `htop` chạm `stop`, chỉ duy nhất tiến trình đó tự thu gom rác trên heap của riêng mình trong vài micro-giây bằng cách sao chép dữ liệu sống sang một vùng bán không gian mới (semi-space) rồi giải phóng toàn bộ vùng cũ. Các dữ liệu sống sót qua một lần minor GC được thăng hạng sang **Old Heap** (chỉ quét lại khi đầy hoặc đạt ngưỡng `fullsweep_after`, mặc định 65.535 lần minor GC). Các tiến trình anh em khác trên cùng scheduler hay các core khác vẫn tiếp tục chạy bình thường — **loại bỏ hoàn toàn Global Stop-The-World (STW) GC pause**.

Tuyệt vời hơn nữa, với các tiến trình vòng đời ngắn (chẳng hạn tiến trình xử lý một HTTP request hoặc một tác vụ nền), nếu tiến trình kết thúc trước khi đầy vùng nhớ khởi tạo, toàn bộ khối heap + stack của nó được trả về cho bộ cấp phát ERTS trong **O(1)** mà **không cần chạy GC dù chỉ một lần**.

## 4. Nhị phân Ngoài Heap (Refc Binaries), Sub-Binary và Cạm bẫy Rò rỉ Bộ nhớ

Cơ chế cô lập heap buộc mọi tin nhắn gửi giữa hai tiến trình phải được **sao chép sâu (deep copy)** từ heap người gửi sang heap người nhận. Để tránh thảm họa hiệu năng khi truyền các tệp nhị phân lớn (payload HTTP, khung video, gói JSON nhiều MB), ERTS chia nhị phân thành hai loại theo ngưỡng **64 byte**:

- **Heap Binary (≤ 64 byte):** Lưu trực tiếp trên heap riêng của tiến trình và được sao chép bình thường khi gửi tin nhắn.
- **Refc Binary (> 64 byte):** Lưu trong một vùng nhớ dùng chung ngoài heap (global binary heap) có bộ đếm tham chiếu nguyên tử (`refcount`). Trên heap riêng của từng tiến trình chỉ lưu một con trỏ mỏng khoảng 48 byte gọi là **`ProcBin`** trỏ tới vùng Refc Binary đó. Khi gửi một chuỗi nhị phân 50 MB qua 1.000 tiến trình, ERTS chỉ sao chép 48 byte `ProcBin` và tăng `refcount` lên 1 — **zero-copy hoàn toàn**.
- **Sub-Binary:** Khi khớp mẫu `<<Header:16/binary, Rest/binary>> = BigBin`, cả `Header` lẫn `Rest` không sao chép byte nào mà tạo ra một **Sub-Binary** (trỏ tới offset + độ dài bên trong `BigBin` gốc).

```elixir
# Bẫy rò rỉ Refc Binary trong thực tế và cách khắc phục triệt để
defmodule LogExtractor do
  # NGUY HIỂM: `req_id` là một Sub-Binary dài 16 byte nhưng vẫn giữ tham chiếu
  # tới toàn bộ `raw_body` (ví dụ 20 MB) trên off-heap Refc Binary!
  def extract_leaky(raw_body) when byte_size(raw_body) > 1024 do
    <<"id=", req_id::binary-size(16), _rest::binary>> = raw_body
    req_id
  end

  # AN TOÀN: `:binary.copy/1` tách 16 byte ra thành một Heap Binary độc lập,
  # cho phép giải phóng ngay lập tức 20 MB Refc Binary gốc!
  def extract_safe(raw_body) when byte_size(raw_body) > 1024 do
    <<"id=", req_id::binary-size(16), _rest::binary>> = raw_body
    :binary.copy(req_id)
  end
end
```

Chính sự kết hợp giữa Sub-Binary và Per-Process GC tạo nên **vực thẳm bộ nhớ Refc Binary (Refc Binary Memory-Leak Cliff)** khét tiếng: một tiến trình sống lâu (như GenServer lưu cache) chỉ giữ lại vài trăm `req_id` (tốn vài KB trên heap riêng), nên heap riêng của nó hầu như không tăng và **không bao giờ kích hoạt major GC** để giải phóng các `ProcBin` đã chết hoặc tách tham chiếu, khiến hàng gigabyte Refc Binary bị ghim vĩnh viễn ngoài heap cho tới khi hệ điều hành kích hoạt OOM Killer.

## 5. Bảng Dùng chung ETS (Erlang Term Storage)

Khi cần chia sẻ dữ liệu khả biến dung lượng lớn giữa hàng chục nghìn tiến trình mà không muốn đẩy qua cổ chai của một GenServer đơn lẻ, ERTS cung cấp **ETS** — bộ lưu trữ khóa–giá trị trong bộ nhớ viết bằng C nằm hoàn toàn **ngoài heap tiến trình và ngoài tầm quét của GC**.

Một bảng ETS hỗ trợ các cấu trúc `set` (hash table `O(1)`), `ordered_set` (cây AVL cân bằng `O(log N)` hỗ trợ duyệt dải khóa), `bag` và `duplicate_bag`. Khi một tiến trình đọc hoặc ghi vào ETS, ERTS sao chép dữ liệu giữa heap tiến trình và bộ nhớ ETS (trừ Refc Binary > 64 byte vẫn chỉ tăng `refcount`). Với các tùy chọn `{read_concurrency, true}`, `{write_concurrency, true}` và `{decentralized_counters, true}` (tối ưu trong OTP 23–27), ETS cho phép hàng chục lõi CPU đọc/ghi song song với độ tranh chấp khóa cực thấp, trở thành nền tảng cho bộ đệm cache, bảng định tuyến và hệ thống đếm giới hạn tốc độ (rate limiter) tốc độ triệu thao tác mỗi giây trên BEAM.

```erlang
%% Kiểm tra trực tiếp dung lượng heap, số lần GC và bảng Refc Binary của tiến trình hiện tại
inspect_memory() ->
    Pid = self(),
    Info = erlang:process_info(Pid, [
        memory,
        heap_size,
        stack_size,
        reductions,
        garbage_collection,
        binary
    ]),
    %% Tạo bảng ETS tối ưu ghi đồng thời đa lõi (OTP 27)
    Tab = ets:new(metrics_cache, [
        set, public,
        {read_concurrency, true},
        {write_concurrency, auto},
        {decentralized_counters, true}
    ]),
    ets:insert(Tab, {<<"active_conns">>, 1024}),
    {Info, ets:info(Tab, memory)}.
```

:::concept Tại sao BeamAsm không dùng Speculative JIT và Per-Process GC diệt tận gốc STW Pause?
Trong các máy ảo như JVM hay V8, toàn bộ các luồng chia sẻ chung một vùng heap khổng lồ (hàng chục GB), khiến bộ thu gom rác bắt buộc phải đồng bộ hóa toàn cục (safepoints / read-write barriers phức tạp) và chịu nguy cơ giật độ trễ đuôi (tail-latency spikes). BEAM đánh đổi một phần hiệu năng tính toán đơn luồng bằng cách **chẻ nhỏ heap thành hàng trăm nghìn ốc đảo ~2.5 KB độc lập**: mỗi lần GC chỉ quét vài kilobyte trong bộ nhớ đệm L1/L2 của đúng một lõi CPU, biến độ trễ GC thành hằng số vi mô bất kể tổng RAM của máy chủ là 1 GB hay 256 GB. Tương tự, **BeamAsm JIT** lựa chọn biên dịch xác định 1-1 ngay khi nạp module thay vì thu thập hồ sơ chạy rồi giải tối ưu bất ngờ (deopt), bảo toàn trọn vẹn đặc tính **soft real-time** của hệ thống viễn thông.
:::
