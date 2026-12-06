# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu Chương 1 cho thấy lớp vỏ cú pháp tối giản của Lua 5.4 và Luau, thì bản sắc kiến trúc thực sự của dòng ngôn ngữ này nằm ở triết lý **"cơ chế thay vì chính sách" (mechanisms instead of policies)**. Lua cố tình không xây sẵn từ khóa `class`, `interface`, `try/catch` hay `readonly` trong ngữ pháp, mà trao đúng một tập nhỏ các nguyên thủy cực mạnh — **Metatable**, **Môi trường từ vựng `_ENV`**, **Biến đóng `<close>`** và **Bảng yếu (Weak Tables)** — để lập trình viên tự lắp ráp mô hình hướng đối tượng, proxy, sandbox hoặc DSL chỉ bằng vài chục dòng mã. Luau kế thừa triết lý đó nhưng khóa chặt một số mặt quá động để đạt hiệu năng JIT/Native và độ an toàn sandbox cao hơn.

## 1. Metatables & Metamethods: Giao thức Mở rộng Ngữ nghĩa

Mỗi bảng (`table`) và mỗi `full userdata` trong Lua/Luau có thể gắn một bảng phụ gọi là **metatable** (các kiểu nguyên thủy như `string`, `number` dùng chung một metatable toàn cục theo kiểu; riêng `string` mặc định gắn `__index = string` nên cho phép gọi `("abc"):upper()`). Khi VM thực hiện một phép toán không có nghĩa mặc định — như cộng hai bảng, tra cứu khóa vắng mặt, gọi bảng như hàm, hay thu dọn bộ nhớ — nó kiểm tra các trường sự kiện (**metamethods**) trong metatable.

Các metamethod cốt lõi tạo nên kiến trúc mở rộng của Lua 5.4 & Luau bao gồm:
- **Ủy thác truy cập (`__index`, `__newindex`)**: Chỉ kích hoạt khi khóa **không tồn tại** (giá trị là `nil`) trong bảng gốc! Nếu muốn chặn *mọi* thao tác đọc/ghi (ví dụ làm proxy theo dõi thay đổi trạng thái hoặc bảng chỉ-đọc trong Lua 5.4), idiom chuẩn là dùng một **bảng vỏ rỗng (empty proxy table)** và cất dữ liệu thật trong một bảng ẩn qua upvalue hoặc khóa riêng.
- **Nạp chồng toán tử (`__add`, `__sub`, `__mul`, `__div`, `__idiv`, `__eq`, `__lt`, `__le`, `__concat`, `__len`, `__call`, `__tostring`)**: Lưu ý quy tắc nghiêm ngặt của `__eq` trong Lua 5.4/Luau: hai bảng chỉ gọi `__eq` khi cả hai cùng kiểu (và trong Lua 5.1/Luau cũ là cùng hàm `__eq`); nếu một vế là `nil`, kết quả luôn `false` mà không bao giờ gọi `__eq`.
- **Vòng đời & Tài nguyên (`__gc`, `__close`, `__mode`)**: Lua 5.4 hỗ trợ finalizer `__gc` khi GC thu hồi đối tượng và `__close` cho biến `<close>` đóng tất định. **Điểm khác biệt sống còn**: Luau cố tình **vô hiệu hóa `__gc` trên bảng Lua người dùng** (chỉ cho phép destructor C++ trên `userdata` phía host) nhằm loại bỏ lỗi hồi sinh đối tượng (object resurrection) và ngăn script sandbox trì hoãn chu kỳ GC hoặc làm rò rỉ tham chiếu.
- **Khóa bảo vệ (`__metatable`) & Duyệt tùy biến (`__iter`)**: Gán `__metatable = "locked"` khiến `getmetatable(t)` trả về chuỗi `"locked"` thay vì bảng thật, đồng thời làm `setmetatable(t, ...)` ném lỗi — đây là bức tường cách ly bắt buộc trong sandbox. Luau bổ sung metamethod `__iter` cho phép bất kỳ đối tượng nào tự định nghĩa hành vi duyệt trực tiếp trong vòng lặp `for k, v in obj do`.

```lua
-- Lua 5.4: Proxy bất biến có kiểm soát truy cập + toán tử đại số + đóng gói __metatable
local function makeReadOnly(backing)
  local proxy = {}
  local mt = {
    __index = backing,
    __newindex = function(_, key, value)
      error(string.format("attempt to mutate read-only key '%s' = %s", tostring(key), tostring(value)), 2)
    end,
    __len = function()
      return #backing
    end,
    __pairs = function()
      return next, backing, nil
    end,
    -- Khóa metatable: mã bên ngoài không thể đọc hay ghi đè metatable này
    __metatable = "ReadOnlyProxy",
  }
  return setmetatable(proxy, mt)
end

local cfg = makeReadOnly({ host = "db.internal", pool = 32 })
assert(cfg.host == "db.internal")
assert(getmetatable(cfg) == "ReadOnlyProxy")
-- cfg.pool = 64  --> runtime error ở caller level 2
```

## 2. OOP Dựa trên Prototype, Đường Cú pháp `:` & Tối ưu Luau

Do không có khái niệm lớp dựng sẵn, idiom OOP kinh điển nhất trong Lua/Luau là **prototype delegation**: một bảng lớp `Class` vừa đóng vai trò chứa phương thức, vừa làm metatable (hoặc gắn `Class.__index = Class`) cho mọi thể hiện (instance).

Đường cú pháp dấu hai chấm (`:`) giải quyết việc truyền tham số ẩn `self`:
- Khai báo `function Vec2:scale(k)` tương đương tuyệt đối với `function Vec2.scale(self, k)`.
- Lời gọi `v:scale(2)` tương đương với `v.scale(v, 2)`, **ngoại trừ** biểu thức `v` chỉ được đánh giá đúng một lần (tránh tác dụng phụ khi viết `getVec():scale(2)`). Trong bytecode VM, điều này dịch thành lệnh chuyên dụng `OP_SELF` (Lua 5.4) hoặc `LOP_NAMECALL` (Luau) gom hai thao tác: sao chép `v` vào thanh ghi tham số đầu tiên và tra cứu khóa chuỗi hằng `"scale"` với bộ đệm nội tuyến (inline cache).

```luau
--!strict
-- Luau: Prototype OOP chuẩn kiểu tĩnh kết hợp `typeof(setmetatable(...))` và `__iter`
local RingBuffer = {}
RingBuffer.__index = RingBuffer

type RingBufferData<T> = {
  _buf: { T },
  _cap: number,
  _head: number,
  _size: number,
}

export type RingBuffer<T> = typeof(setmetatable({} :: RingBufferData<T>, RingBuffer))

function RingBuffer.new<T>(capacity: number): RingBuffer<T>
  local self: RingBufferData<T> = {
    _buf = table.create(capacity),
    _cap = capacity,
    _head = 1,
    _size = 0,
  }
  return setmetatable(self, RingBuffer)
end

function RingBuffer.push<T>(self: RingBuffer<T>, item: T): ()
  local idx = ((self._head + self._size - 1) % self._cap) + 1
  self._buf[idx] = item
  if self._size < self._cap then
    self._size += 1
  else
    self._head = (self._head % self._cap) + 1
  end
end

-- Metamethod __iter độc bản của Luau: hỗ trợ `for idx, val in rb do`
function RingBuffer.__iter<T>(self: RingBuffer<T>)
  local i = 0
  return function(): (number?, T?)
    if i >= self._size then
      return nil, nil
    end
    local pos = ((self._head + i - 1) % self._cap) + 1
    i += 1
    return i, self._buf[pos]
  end
end

local rb = RingBuffer.new(3) :: RingBuffer<string>
rb:push("alpha"); rb:push("beta"); rb:push("gamma"); rb:push("delta")
for order, token in rb do
  print(order, token) -- 1 beta, 2 gamma, 3 delta
end
```

:::concept Giải phẫu Đường Tra cứu `t[k]`, Cờ `Table.flags` & Fast-Path của VM
Nhiều kỹ sư e ngại rằng gắn metatable sẽ làm chậm mọi truy cập thuộc tính. Thực tế ở tầng C runtime của Lua 5.4 và Luau, cơ chế phân giải được thiết kế quanh hai tối ưu quyết định:

1. **Đường tra cứu `GETTABLE` / `GETFIELD` (`luaV_finishget`)**:
   - **Bước 1 (Fast-path nội tuyến trong vòng lặp VM)**: Nếu `t` là `Table` và khóa `k` tồn tại trong phần mảng hoặc phần băm (giá trị khác `nil`), VM trả kết quả **ngay lập tức** mà không hề chạm tới con trỏ `t->metatable`. Do đó, trường dữ liệu riêng trên thể hiện (`self._size`, `self._head`) có chi phí đọc bằng $0$ overhead metatable.
   - **Bước 2 (Negative Cache qua `Table.flags` / `tmcache`)**: Khi khóa không tồn tại trong `t`, VM đọc con trỏ `mt = t->metatable`. Thay vì băm chuỗi `"__index"` trong bảng `mt` mỗi lần tra cứu, cả Lua 5.4 và Luau duy trì một bitmask 1-byte (`lu_byte flags` trong Lua 5.4; `uint8_t tmcache` trong Luau) ngay trong header của `Table`. Nếu bit ứng với `TM_INDEX` đang bật (nghĩa là metatable này *chắc chắn không có* khóa `"__index"`), VM trả về `nil` ngay sau một lệnh kiểm tra bit (`mt->flags & (1u << TM_INDEX)`). Chỉ khi ghi vào bảng metatable (`settable`), bitmask này mới bị xóa về 0 để tính lại lười (lazy invalidation).
   - **Bước 3 (Vòng lặp ủy thác không đệ quy)**: Nếu `__index` trỏ tới một `Table` (mẫu `Class.__index = Class`), VM dùng một vòng lặp `for (loop = 0; loop < MAXTAGLOOP; loop++)` tại chỗ (giới hạn `MAXTAGLOOP = 2000` ở Lua 5.4, `100` ở Luau để chặn vòng lặp vô hạn `A -> B -> A`), tránh hoàn toàn chi phí đẩy stack frame. Ngược lại, nếu `__index` là một **hàm (closure)**, VM buộc phải dựng call frame, đẩy tham số `(t, k)` và thoát khỏi fast-path — chậm hơn từ 5× đến 15× so với bảng `__index` thuần túy và chặn luôn inline caching của Luau.

2. **Tối ưu `LOP_NAMECALL` & Inline Cache của Luau**:
   Trong Luau, lời gọi `rb:push("alpha")` biên dịch thành lệnh `NAMECALL` kết hợp một từ phụ (aux word) lưu **slot index dự đoán** trong bảng hash của `rb->metatable->__index`. Nếu hình dạng bảng metatable không đổi, lệnh `NAMECALL` nhảy thẳng tới slot hash đó trong $O(1)$ chỉ bằng 1 phép so sánh con trỏ chuỗi (pointer equality trên interned string) mà không cần tính lại hàm băm hay duyệt chuỗi va chạm.
:::

## 3. Biến Đóng `<close>` (Lua 5.4) & Bảng Yếu (Weak Tables)

Trước Lua 5.4, quản lý tài nguyên (đóng socket, mở khóa mutex, đóng file) bắt buộc phải bọc mã bằng `pcall` thủ công vì `__gc` chạy bất định theo lịch GC. Lua 5.4 giải quyết triệt để bằng thuộc tính `<close>` (to-be-closed variables) mô phỏng RAII kiểu C++/Rust ngay trong ngôn ngữ kịch bản:
- Khi khai báo `local guard <close> = expr`, VM xác minh ngay lúc khởi tạo rằng `expr` (nếu khác `nil` và `false`) có metamethod `__close`.
- Khi luồng thực thi rời khỏi khối từ vựng — do hết khối, gặp `return`, `break`, `goto`, ném `error()`, hoặc coroutine bị đóng bằng `coroutine.close(co)` — VM gọi ngược thứ tự LIFO các `__close(obj, errObj)` cho mọi biến `<close>` đang hoạt động trong khung đó.

Song song đó, **Weak Tables** (`__mode = "k"`, `"v"`, hoặc `"kv"`) cho phép xây dựng bộ đệm (memoization cache) hoặc bảng ánh xạ metadata ngoại lai (weak-key map gắn dữ liệu vào đối tượng mà không sửa cấu trúc đối tượng) tự động giải phóng mục khi không còn tham chiếu mạnh bên ngoài. Lưu ý trong Lua 5.4 có xử lý đặc biệt **ephemeron tables** (`__mode = "k"`): ngay cả khi giá trị tham chiếu ngược lại khóa, nếu không có tham chiếu ngoài nào trỏ vào khóa, cặp khóa-giá trị vẫn được thu hồi chính xác (tránh rò rỉ bộ nhớ kinh điển của bảng yếu ngây thơ).

```lua
-- Lua 5.4: Kết hợp <close> (RAII tất định) + Ephemeron Weak Table (cache tự dọn)
local metadataCache = setmetatable({}, { __mode = "k" }) -- Ephemeron table

local function withScopedLock(mutex, workFn)
  mutex:acquire()
  -- Tạo guard đóng tất định theo thứ tự LIFO kể cả khi workFn() ném lỗi
  local _guard <close> = setmetatable({}, {
    __close = function(_, err)
      mutex:release()
      if err ~= nil then
        -- Có thể ghi log ngữ cảnh lỗi trước khi lỗi tiếp tục lan truyền
      end
    end
  })
  return workFn()
end
```

## 4. Môi trường Từ vựng `_ENV`, Sandboxing & Luau SafeEnv

Một trong những thiết kế thanh lịch nhất của Lua 5.2–5.4 là thay cơ chế thay đổi môi trường động trên hàm (`setfenv`/`getfenv` của Lua 5.1) bằng biến cục bộ ẩn `_ENV`. Mọi tệp kịch bản (chunk) khi biên dịch đều được bọc ngầm trong một hàm vô danh nhận `_ENV` làm upvalue đầu tiên: `function(_ENV, ...) <chunk> end`. Mọi biến toàn cục `print(x)` thực chất là đường cú pháp của `_ENV.print(_ENV.x)`. Chỉ cần khai báo `local _ENV = sandboxEnv` trong một khối lệnh, hoặc truyền tham số thứ 4 `env` vào `load(src, name, "t", sandboxEnv)`, toàn bộ mã bên trong lập tức bị cô lập vào không gian tên mới mà không làm ô nhiễm `_G`.

Tuy nhiên, trên góc độ tối ưu hóa trình biên dịch, sự tồn tại của `setfenv`/`getfenv` (Luau kế thừa từ Lua 5.1 vì tương thích ngược hệ sinh thái Roblox) lại là "kẻ thù số một" của tối ưu hóa hằng số toàn cục: nếu một hàm có thể bị ai đó gọi `setfenv` từ bên ngoài để tráo đổi `math.sin` thành hàm khác, trình biên dịch không thể thay `math.sin(x)` bằng lệnh `FASTCALL` hay hằng nhập `GETIMPORT`! Vì vậy, Luau thiết kế cơ chế **SafeEnv (`safeenv` flag trên `lua_State`)**:
- Mặc định mỗi luồng Luau khởi động ở trạng thái `safeenv = true` và các thư viện chuẩn (`math`, `string`, `table`, `bit32`, `buffer`, `vector`) bị **đóng băng (`table.freeze`)** lúc tạo VM.
- Trình biên dịch Luau phát lệnh `GETIMPORT` tải sẵn giá trị của `math.abs` ngay lúc load chunk và hạ thấp lời gọi thành `FASTCALL` nội tuyến trực tiếp vào CPU.
- Ngay khi script gọi `setfenv`/`getfenv` hoặc gắn metatable lên bảng môi trường, VM lập tức hạ cờ `safeenv = false` (deoptimization hook), ép mọi `FASTCALL` quay về đường gọi Lua thông thường để đảm bảo đúng ngữ nghĩa. Vì lý do này, quy tắc vàng của kỹ thuật Luau hiện đại năm 2026 là **tuyệt đối không dùng `getfenv`/`setfenv`** mà dùng cơ chế cô lập VM đa luồng (Actor/sandboxed `lua_State`) và truyền phụ thuộc tường minh.

```luau
--!strict
-- Luau: Biến kiểu readonly với table.freeze & Type Refinement tự động
type Config = {
  maxRetries: number,
  timeoutMs: number,
  endpoint: string,
}

local DEFAULT_CONFIG: Config = table.freeze({
  maxRetries = 3,
  timeoutMs = 1500,
  endpoint = "https://api.service.local",
})

-- Idiom chuẩn Luau 2026: thu hẹp kiểu union bằng typeof() và kiểm tra nil
type Payload = string | buffer | { [string]: any }

local function payloadByteSize(data: Payload): number
  if typeof(data) == "string" then
    return #data            -- Bộ giải kiểu thu hẹp data -> string
  elseif typeof(data) == "buffer" then
    return buffer.len(data) -- Bộ giải kiểu thu hẹp data -> buffer
  else
    local count = 0
    for _ in data do        -- Bộ giải kiểu thu hẹp data -> { [string]: any }
      count += 1
    end
    return count
  end
end
```

Tóm lại, phong cách viết mã chuẩn mực trong Lua 5.4 và Luau xoay quanh bốn kỷ luật: (1) mọi thứ là `local`, chỉ lộ API qua bảng trả về; (2) ưu tiên bảng `__index` phẳng thay vì hàm `__index` trong đường nóng; (3) dùng `<close>` (Lua 5.4) hoặc `table.freeze` + `typeof` refinement (Luau) để khóa chặt bất biến; và (4) tránh xa `setfenv`/`getfenv` hay các chuỗi metatable sâu nhiều tầng để không phá vỡ đường nhanh của VM.
