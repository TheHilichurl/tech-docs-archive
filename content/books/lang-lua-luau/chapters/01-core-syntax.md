# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Lua 5.4 (PUC-Rio) và Luau (ngôn ngữ phái sinh từ Lua 5.1 do Roblox phát triển, nay là dự án mã nguồn mở độc lập) chia sẻ chung một lõi cú pháp tối giản, hướng nhúng (embeddable) và biên dịch thẳng sang bytecode thanh ghi. Điểm rẽ nhánh cốt lõi năm 2026 nằm ở hệ thống kiểu và mở rộng cú pháp hiện đại: Lua 5.4 giữ thiết kế thuần động (dynamically typed) với mô hình số nguyên 64-bit tích hợp và biến đóng tài nguyên `<close>`, trong khi Luau bổ sung hệ thống kiểu tĩnh dần dần (gradual typing) có suy diễn hai chiều, kiểu `vector` SIMD, kiểu `buffer` nhị phân, cùng nhiều tối ưu biên dịch trước thời điểm chạy.

## 1. Biến, Phạm vi & Thuộc tính Bất biến

Trong cả Lua 5.4 lẫn Luau, quy tắc nền tảng nhưng dễ gây sai sót nhất là **mặc định toàn cục (global-by-default)**: mọi định danh không khai báo từ khóa `local` đều được trình biên dịch biến đổi thành phép tra cứu bảng môi trường `_ENV["name"]` (Lua 5.4) hoặc bảng toàn cục sandbox (Luau). Truy cập vào một biến chưa định nghĩa không ném ngoại lệ mà trả về `nil`. Ngược lại, biến `local` được ánh xạ trực tiếp vào **thanh ghi ảo (virtual register)** trong khung lời gọi (call frame) của VM, rút ngắn chi phí truy cập từ băm chuỗi xuống chỉ số mảng cố định $O(1)$.

Lua 5.4 bổ sung cơ chế **thuộc tính biến cục bộ (variable attributes)** với hai từ khóa `<const>` (chỉ gán một lần lúc khởi tạo, trình biên dịch kiểm tra tĩnh việc tái gán) và `<close>` (tự động kích hoạt metamethod `__close` khi thoát khối lệnh, kể cả khi phát sinh lỗi). Lưu ý rằng `<const>` chỉ đóng băng **liên kết định danh (binding)** chứ không làm bất biến nội dung bảng mà nó trỏ tới; để bất biến thực sự ở tầng dữ liệu, Luau cung cấp hàm `table.freeze(t)` kiểm tra cờ `readonly` ngay tại lệnh ghi bảng trong VM.

```lua
-- Lua 5.4: biến cục bộ, hằng liên kết và tài nguyên tự đóng
local MAX_PACKET <const> = 4096
local cache = {} -- biến cục bộ nằm trên thanh ghi VM

-- Gán đa biến (multiple assignment): vế phải tính toàn bộ trước khi gán
local a, b, c = 10, 20       -- c == nil
a, b = b, a                  -- hoán đổi trực tiếp không cần biến tạm

-- Khối phạm vi tường minh do..end giới hạn vòng đời thanh ghi và upvalue
do
  local handle <close> = setmetatable({ fd = 7 }, {
    __close = function(self, err)
      -- Chạy tất định khi thoát khối do..end hoặc unwind lỗi
      self.fd = -1
    end
  })
  -- Mọi truy cập handle ở đây đều an toàn tài nguyên
end

-- Cảnh báo: thiếu `local` biến thành ghi vào bảng _ENV toàn cục
leakedGlobal = "pollutes _ENV"
```

## 2. Hệ Kiểu Nguyên thủy & Khác biệt Số học Lua 5.4 vs Luau

Lua 5.4 định nghĩa đúng **8 kiểu giá trị cốt lõi** (`type(v)`): `nil`, `boolean`, `number`, `string`, `function`, `userdata`, `thread` và `table`. Kể từ Lua 5.3/5.4, kiểu `number` có hai subtype nội tại là `integer` (mặc định số nguyên 64-bit có dấu `int64_t`) và `float` (IEEE 754 `double` 64-bit). Phép chia thực `/` luôn ép sang `float`, phép chia nguyên `//` làm tròn xuống (`floor division`), và các toán tử bitwise (`&`, `|`, `~`, `<<`, `>>`) vận hành trực tiếp trên biểu diễn 64-bit nguyên.

Luau đi theo hướng thiết kế khác để phục vụ mô phỏng 3D và tối ưu JIT/Native Codegen: toàn bộ `number` đều là IEEE 754 `double` 64-bit (như Lua 5.1/JS, biểu diễn nguyên chính xác tới $2^{53}$), thao tác bit đi qua thư viện chuẩn `bit32` (32-bit không dấu, được biên dịch thành lệnh `FASTCALL` đơn lẻ trên CPU). Bù lại, Luau đưa thêm hai kiểu giá trị bậc nhất vào lõi VM:
- `vector`: kiểu giá trị (value type, không cấp phát heap) lưu 3 thành phần `float32` (hoặc cấu hình 4 thành phần SIMD), có thể nhân/cộng/dot-product trực tiếp bằng thanh ghi SSE/NEON mà không tạo áp lực GC.
- `buffer`: mảng byte liên tục có kích thước cố định (`buffer.create`, `buffer.readu32`, `buffer.writef32`), xóa bỏ hoàn toàn rào cản xử lý giao thức nhị phân vốn tốn kém khi chỉ có `string` bất biến.

| Đặc tính hệ kiểu | Lua 5.4 (PUC-Rio) | Luau (Roblox / Standalone 2026) |
| :--- | :--- | :--- |
| Kiểu số học `number` | Hai subtype `int64` & `float64` (`math.type`) | Thuần `float64` + `bit32` intrinsics |
| Kiểu giá trị mở rộng | Chỉ 8 kiểu chuẩn (`userdata` cho C types) | Thêm `vector` (inline value) và `buffer` (raw bytes) |
| Kiểm tra kiểu tĩnh | Không có (phụ thuộc chú thích LuaLS ngoài) | Tích hợp trong compiler (`--!strict`, New Type Solver) |
| Giá trị Falsy | Duy nhất `false` và `nil` (`0`, `""` là truthy) | Duy nhất `false` và `nil` |
| So sánh khác nhau | Toán tử `~=` (không dùng `!=`) | Toán tử `~=` |

## 3. Chuỗi, Nội suy & Thao tác Nhị phân

Chuỗi (`string`) trong cả Lua 5.4 và Luau là chuỗi byte 8-bit bất biến (8-bit clean, chứa được byte `\0` tùy ý) và không gắn cứng mã hóa UTF-8 ở tầng chỉ số: toán tử `#s` trả về **độ dài theo byte**, còn thư viện `utf8` cung cấp bộ giải mã điểm mã (codepoint). Mọi chuỗi ngắn (trong Lua 5.4 mặc định $\le 40$ byte; trong Luau là toàn bộ chuỗi được intern vào bảng băm toàn cục `strt`) đều trải qua cơ chế **string interning**, giúp phép so sánh bằng `s1 == s2` quy về so sánh con trỏ $O(1)$ nhưng khiến nối chuỗi lặp `s = s .. chunk` rơi vào độ phức tạp $O(n^2)$ do cấp phát và băm lại toàn bộ chuỗi mỗi vòng lặp.

Luau nâng cấp trải nghiệm chuỗi bằng **string interpolation** dùng dấu huyền (backtick) và thư viện `buffer` cho thao tác byte tại chỗ (in-place mutation):

```luau
--!strict
-- Luau: nội suy chuỗi, thao tác buffer nhị phân và kiểu vector inline
local host: string = "10.0.4.12"
local port: number = 8443
local endpoint = `wss://{host}:{port}/stream`

-- Cấp phát buffer 16 byte trên heap, ghi/đọc trực tiếp little-endian không tạo string rác
local frame: buffer = buffer.create(16)
buffer.writeu16(frame, 0, 0xCAFE)       -- magic header
buffer.writeu32(frame, 2, 1024)         -- payload length
buffer.writef32(frame, 6, 98.5)         -- telemetry float32
local magic = buffer.readu16(frame, 0)  --> 51966

-- Vector 3D là value type 12-byte nằm thẳng trong TValue, không cấp phát GC
local pos: vector = vector.create(12.0, 4.5, -3.0)
local vel: vector = vector.create(0.5, 0.0, 1.25)
local nextPos = pos + vel * 2.0
```

## 4. Cấu trúc Dữ liệu Hợp nhất: Table & Quy ước Chỉ số 1-Based

Cả Lua 5.4 và Luau chỉ có duy nhất một cấu trúc dữ liệu hợp thành là **Table** — mảng kết hợp (associative array) lai hai phần: một mảng liên tục cho khóa nguyên dương bắt đầu từ `1` và một bảng băm cho mọi khóa còn lại (trừ `nil` và `NaN`). Bảng được dùng đồng thời làm danh sách (list), từ điển (dictionary), bản ghi (record), tập hợp (set), module và đối tượng OOP.

Cú pháp truy cập `t.field` chỉ là đường cú pháp cho `t["field"]`. Toán tử độ dài `#t` trong Lua 5.4 và Luau **không** trả về tổng số phần tử của bảng mà trả về một **biên (border)** $n$ sao cho `t[n] ~= nil` và `t[n + 1] == nil` (hoặc `0` nếu `t[1] == nil`). Nếu bảng là một **dãy liên tục (proper sequence)** không có lỗ `nil`, `#t` là duy nhất và tính bằng tìm kiếm nhị phân trên phần mảng trong $O(\log n)$; nếu bảng có lỗ `nil` (ví dụ `{10, nil, 30}`), kết quả `#t` là **bất định** tùy thuộc vào lịch sử cấp phát bộ nhớ của phần mảng/băm. Trong Luau, `table.create(n, init)` cho phép cấp phát trước mảng đủ dung lượng nhằm triệt tiêu các lần rehash trung gian.

## 5. Điều khiển Luồng, Biểu thức Điều kiện & Phạm vi `repeat..until`

Lua/Luau dùng khối từ khóa rõ ràng (`then..end`, `do..end`) thay cho dấu ngoặc nhọn. Chỉ `nil` và `false` là falsy; số `0` và chuỗi rỗng `""` đều là truthy. Điều này tạo ra bẫy kinh điển với idiom tam phân giả `cond and a or b`: nếu `a` tình cờ mang giá trị `false` hoặc `nil`, biểu thức sẽ rơi sai sang nhánh `b`. Luau giải quyết triệt để vấn đề này bằng **biểu thức `if..then..else`** thực thụ (giống Rust/OCaml) và bổ sung từ khóa `continue` cho vòng lặp (Lua 5.4 vẫn không có `continue`, buộc dùng `goto ::continue::`).

Hai chi tiết ngữ nghĩa thường bị bỏ sót bởi lập trình viên từ ngôn ngữ khác:
1. Vòng lặp số `for i = start, stop, step do` đánh giá cả ba biểu thức giới hạn **đúng một lần** trước khi vào vòng lặp, và biến điều khiển `i` là **cục bộ ẩn bên trong vòng lặp**, bao gồm cả biên trên `stop` (inclusive).
2. Vòng lặp `repeat .. until cond` có quy tắc phạm vi độc nhất: **các biến `local` khai báo bên trong thân `repeat` vẫn còn nhìn thấy được trong biểu thức `cond` sau `until`**.

```luau
--!strict
-- Luau: biểu thức if-then-else an toàn (không gãy khi nhánh true là false/nil),
-- vòng lặp generalized iteration và `continue`
type Packet = { id: number, priority: number?, dropped: boolean }

local function routePriority(pkt: Packet): number
  -- Biểu thức if trả về giá trị trực tiếp, tránh bẫy `and/or`
  local base = if pkt.priority ~= nil then pkt.priority else 0
  return if pkt.dropped then -1 else base
end

local queue: { Packet } = {
  { id = 1, priority = 5, dropped = false },
  { id = 2, priority = nil, dropped = true },
  { id = 3, priority = 2, dropped = false },
}

local activeSum = 0
for _, pkt in queue do -- Generalized iteration (Luau): không cần ipairs()
  if pkt.dropped then
    continue
  end
  activeSum += routePriority(pkt) -- Toán tử gán phức hợp (Luau)
end
```

## 6. Hàm Bậc nhất, Closure, Đa Giá trị Trả về & Generics

Hàm trong Lua/Luau là giá trị bậc nhất hỗ trợ **closure từ vựng (lexical closure)** hoàn chỉnh. Khi một hàm con tham chiếu biến `local` của hàm bao ngoài, biến đó trở thành **upvalue**: ban đầu là *open upvalue* trỏ thẳng vào slot thanh ghi trên stack; ngay khi hàm bao ngoài kết thúc, VM "đóng" (*close*) upvalue bằng cách sao chép giá trị sang một đối tượng heap nhỏ để mọi closure chia sẻ cùng biến vẫn giữ chung một vị trí bộ nhớ khả biến.

Lua hỗ trợ **đa giá trị trả về (multiple return values)** ở cấp VM mà không cần đóng gói thành tuple trên heap. Khi gọi một hàm ở vị trí cuối của danh sách biểu thức (`local x, y = f()`), mọi giá trị trả về được bung ra trực tiếp vào các thanh ghi đích; ngược lại, bao lời gọi trong cặp ngoặc đơn `(f())` ép cắt về đúng 1 giá trị. Ngoài ra, cả Lua 5.4 lẫn Luau hỗ trợ **Proper Tail Calls** dạng `return f(x)` (chú ý: `return f(x) + 1` hoặc `return (f(x))` không phải tail call): VM tái sử dụng ngay `CallInfo` hiện tại nên đệ quy đuôi chạy với không gian stack $O(1)$.

Trong Luau 2026, hàm có thể khai báo **generic types**, **type packs** (`T...` để định kiểu cho varargs `...` và đa giá trị trả về), cũng như kiểu hàm tường minh với kiểm tra `strict`:

```luau
--!strict
-- Luau: Generic function, Type Pack (A..., R...) và closure memoize chuẩn kiểu tĩnh
type Predicate<T> = (T) -> boolean

local function filter<T>(items: { T }, pred: Predicate<T>): { T }
  local out: { T } = table.create(#items)
  for _, item in items do
    if pred(item) then
      table.insert(out, item)
    end
  end
  return out
end

-- Type pack cho phép giữ nguyên chữ ký đa tham số & đa giá trị trả về
local function timedCall<A..., R...>(fn: (A...) -> R..., ...: A...): (number, R...)
  local t0 = os.clock()
  local function finish(...: R...): (number, R...)
    return os.clock() - t0, ...
  end
  return finish(fn(...))
end

local evens = filter({ 1, 2, 3, 4, 5, 6 }, function(n) return n % 2 == 0 end)
```

:::concept Giải phẫu Hệ thống Kiểu: Luau New Type Solver vs Lua 5.4 Dynamic Dispatch
Sự khác biệt sâu sắc nhất ở tầng biên dịch giữa Lua 5.4 và Luau nằm ở cách suy luận và thu hẹp kiểu trước khi phát sinh bytecode:

1. **Lua 5.4 (Purely Dynamic, One-Pass Compiler)**: Trình biên dịch Lua 5.4 không xây dựng AST hoàn chỉnh và không giữ thông tin kiểu biến. Biểu thức `a + b` luôn phát lệnh `OP_ADD` đa hình; VM phải đọc thẻ kiểu `tt_` trong `TValue` lúc chạy để phân nhánh giữa `int64 + int64`, `float64 + float64`, hoặc nhảy vào metamethod `__add`. Mọi lỗi kiểu như gọi `nil()` hoặc cộng chuỗi không hợp lệ chỉ nổ tại runtime.
2. **Luau New Type Solver (Constraint-Based Bidirectional Inference)**: Hệ thống kiểm kiểu mới của Luau (thay thế hoàn toàn bộ giải cũ và trở thành mặc định giai đoạn 2025–2026) hoạt động theo mô hình **đồ thị ràng buộc (constraint graph)** hai pha kết hợp **suy diễn hai chiều (bidirectional type inference)** và **subtyping đại số (semantic subtyping)**:
   - **Pha thu thập ràng buộc (Constraint Generation)**: Duyệt AST để gán biến kiểu chưa biết (*free types*) và sinh các ràng buộc subtyping $T_1 <: T_2$, ràng buộc lập chỉ mục bảng, và **type refinement** theo luồng điều khiển (CFG).
   - **Pha giải ràng buộc & Thu hẹp kiểu (Constraint Dispatch + Type Narrowing)**: Bộ giải xử lý các ràng buộc theo thứ tự phụ thuộc topo. Nhờ biểu diễn kiểu bằng hợp (`A | B`), giao (`A & B`) và phủ định (`~nil`, `~false`), câu lệnh `if x ~= nil then` tự động tính giao kiểu `(T | nil) & ~nil` thành `T` một cách toán học mà không cần các quy tắc đặc biệt rời rạc.
   - **Type Functions & Exact/Read-Only Tables**: New Type Solver hỗ trợ định nghĩa **User-Defined Type Functions** (viết bằng chính Luau chạy tại thời điểm kiểm kiểu để biến đổi kiểu như `keyof<T>`, `index<T, K>`, hay kết hợp bảng), đồng thời phân biệt bảng kín (sealed/exact) với bảng mở (unsealed) đang được xây dựng dần qua các phép gán trường.
   - **Tác động sang sinh mã Native Codegen**: Khi chế độ `--!native` kích hoạt cùng chú thích kiểu `number`, `vector`, `buffer`, trình biên dịch hạ tầng (Luau IR) dựa trực tiếp vào thông tin kiểu để loại bỏ kiểm tra thẻ `TValue` lặp lại, đặt giá trị vào thanh ghi phần cứng `xmm`/`v0` và biên dịch phép toán thành lệnh máy trực tiếp mà vẫn giữ nhánh bảo vệ (type guard) fallback về VM nếu mã không-strict truyền sai kiểu từ bên ngoài.
:::
