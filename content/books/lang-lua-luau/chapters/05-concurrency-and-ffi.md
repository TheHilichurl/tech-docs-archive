# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Không giống Go, Java hay Rust cho phép nhiều luồng hệ điều hành chia sẻ trực tiếp cùng một heap quản lý bởi khóa mutex/atomic, **một máy ảo `lua_State` (và `global_State`) trong Lua 5.4 lẫn Luau là đơn luồng nghiêm ngặt (strictly single-threaded)** — không có khóa nguyên tử trên từng phép đọc/ghi bảng. Đánh đổi có chủ đích này giúp loại bỏ hoàn toàn chi phí đồng bộ hóa ở đường nóng thực thi và dẫn đến hai mô hình đồng thời đặc trưng: **Stackful Coroutines** cho lập lịch cộng tác bất đồng bộ trong một VM, và **Multi-VM Actor Isolation** (song song hóa đa lõi bằng nhiều VM cô lập hoàn toàn) ở tầng hệ thống. Về phía tương tác mã máy, Lua 5.4 nổi tiếng nhờ **C Stack API** khả chuyển, LuaJIT gây chấn động nhờ **FFI gọi thẳng C ABI**, còn Luau cân bằng hiệu năng và bảo mật sandbox bằng host bindings kết hợp `buffer` không sao chép.

## 1. Stackful Asymmetric Coroutines & Bộ lập lịch Cộng tác

Coroutine trong Lua 5.4 và Luau (kiểu `thread`, thực chất là một struct `lua_State` con chia sẻ chung `global_State` và heap với luồng chính nhưng sở hữu **call stack Lua và mảng `CallInfo` riêng**) là **stackful asymmetric coroutines**:
- **Stackful**: Khác với `async/await` stackless trong Rust/JS/Python (vốn làm nhiễm màu hàm — *function coloring* — buộc mọi hàm trung gian phải đánh dấu `async`), một coroutine Lua có thể gọi `coroutine.yield(...)` ở **bất kỳ độ sâu nào** bên trong chuỗi lời gọi hàm thông thường mà các hàm trung gian không hề hay biết.
- **Asymmetric**: Có hai phép chuyển điều khiển phân biệt rõ vai trò cha–con là `coroutine.resume(co, ...)` và `coroutine.yield(...)`. Khi coroutine chạy xong hoặc gặp lỗi, `resume` trả về `(true, kết_quả...)` hoặc `(false, lỗi)` tương tự `pcall`.

Trong Lua 5.4, hàm **`coroutine.close(co)`** là mảnh ghép quan trọng hoàn thiện mô hình tài nguyên: nếu một coroutine bị tạm dừng giữa chừng (trạng thái `suspended`) và không bao giờ được `resume` tiếp, gọi `coroutine.close(co)` sẽ chủ động unwind stack của coroutine đó và kích hoạt toàn bộ metamethod `__close` của các biến `<close>` đang mở, giải phóng socket/file descriptor tất định thay vì để rò rỉ tới khi GC dọn. Ngoài ra, cả Lua 5.4 và Luau đều hỗ trợ **yield xuyên qua ranh giới hàm C** thông qua cơ chế **continuation function (`lua_callk` / `lua_pcallk` / `lua_yieldk`)**: thay vì lưu C stack thật, hàm C đăng ký một con trỏ hàm callback tiếp nối (`lua_KFunction`) và một ngữ cảnh nguyên `lua_KContext` vào `CallInfo` để VM gọi lại khi coroutine được `resume`.

```lua
-- Lua 5.4: Bộ lập lịch cộng tác (Cooperative Event Loop) với Stackful Coroutine & <close>
local Scheduler = { tasks = {} }

function Scheduler:spawn(fn)
  local co = coroutine.create(fn)
  table.insert(self.tasks, co)
  return co
end

-- Hàm tiện ích tầng sâu vẫn có thể yield trực tiếp mà không cần từ khóa `async`
local function awaitTick(ticks)
  for _ = 1, ticks do
    coroutine.yield("WAIT_TICK")
  end
end

function Scheduler:run()
  while #self.tasks > 0 do
    local nextQueue = {}
    for i = 1, #self.tasks do
      local co = self.tasks[i]
      local ok, statusOrErr = coroutine.resume(co)
      if not ok then
        -- Lỗi phát sinh trong coroutine: giải phóng tài nguyên sạch sẽ
        coroutine.close(co)
        io.stderr:write("Task failed: ", tostring(statusOrErr), "\n")
      elseif coroutine.status(co) ~= "dead" then
        table.insert(nextQueue, co)
      end
    end
    self.tasks = nextQueue
  end
end

Scheduler:spawn(function()
  local _conn <close> = setmetatable({}, { __close = function() print("closed conn") end })
  print("step 1"); awaitTick(2); print("step 2")
end)
Scheduler:run()
```

## 2. Parallel Luau & Kiến trúc Sandboxed Multi-VM Actor Isolation

Để khai thác CPU đa lõi (8–64 lõi) mà không phá vỡ bất biến đơn luồng của `Table` và không rơi vào ác mộng khóa toàn cục kiểu GIL của Python cổ điển, Luau (đặc biệt trên Roblox Engine và các nền tảng nhúng đa thuê bao năm 2026) áp dụng kiến trúc **Share-Nothing Multi-VM Actor**:

- Mỗi **Actor** sở hữu một **Luau VM (`global_State` + heap + GC) hoàn toàn độc lập** hoặc một ranh giới đồng bộ nghiêm ngặt gắn với worker thread pool của C++ host. Không có bảng Lua khả biến nào được chia sẻ trực tiếp giữa hai Actor để triệt tiêu 100% Data Race ở tầng ngôn ngữ kịch bản.
- Một script trong Actor có thể chuyển đổi linh hoạt giữa pha thực thi song song trên worker pool (`task.desynchronize()`) và pha nối tiếp trên main thread để ghi vào cây cảnh chung (`task.synchronize()`). Trong pha *desynchronized*, mọi lời gọi API host không an toàn luồng đều bị lớp bảo vệ C++ từ chối ngay lập tức bằng runtime error.
- Để truyền dữ liệu khối lượng lớn giữa các Actor mà không phải serialize JSON hay sao chép tốn kém qua từng thông điệp (`SendMessage`), Parallel Luau cung cấp **`SharedTable`** (cấu trúc bảng nguyên tử đọc/ghi đa luồng với `SharedTable.increment`, `SharedTable.update`) và **`buffer`** bất biến chuyển quyền sở hữu.

```luau
--!strict
--!native
-- Parallel Luau: Tính toán song song trên Worker Thread Pool qua Actor + SharedTable
-- (Script nằm dưới một Actor tách biệt)
local actor = script:GetActor()
local metrics: SharedTable = SharedTableRegistry:GetSharedTable("FrameMetrics")

actor:BindToMessageParallel("SimulateChunk", function(chunkBuf: buffer, count: number)
  -- Đã tự động chạy ở pha desynchronized trên worker thread CPU song song
  local energySum = 0.0
  for i = 0, count - 1 do
    local offset = i * 12
    local vx = buffer.readf32(chunkBuf, offset)
    local vy = buffer.readf32(chunkBuf, offset + 4)
    local vz = buffer.readf32(chunkBuf, offset + 8)
    energySum += 0.5 * (vx * vx + vy * vy + vz * vz)
  end

  -- Cập nhật nguyên tử sang SharedTable mà không cần chuyển về main thread
  SharedTable.increment(metrics, "totalKineticEnergy", energySum)

  -- Chỉ đồng bộ hóa về main thread khi cần áp thay đổi lên đối tượng Engine chung
  task.synchronize()
  -- workspace.Telemetry.Value = energySum
end)
```

## 3. Giao tiếp Native C Stack API (`lua_State`) & Viết Module `.so`/`.dll`

C API của Lua 5.4 là chuẩn mực kinh điển trong thiết kế FFI nhúng: thay vì phơi bày cấu trúc nội bộ `TValue*` dễ hỏng khi GC chạy hay nâng cấp phiên bản, **mọi trao đổi dữ liệu giữa C và Lua đều đi qua một ngăn xếp ảo (Virtual Stack)** gắn với con trỏ `lua_State*`.
- **Đánh chỉ số hai chiều**: Chỉ số dương `1, 2, ...` đếm từ **đáy khung hiện tại** (tham số 1, tham số 2 của hàm C); chỉ số âm `-1, -2, ...` đếm từ **đỉnh stack** (`-1` là phần tử vừa đẩy lên gần nhất).
- **Quản lý bộ nhớ an toàn GC**: Để cấp phát một đối tượng C thuộc quyền sở hữu của Lua GC, ta dùng **`lua_newuserdatauv(L, sizeof(MyStruct), nuvalue)`** (API nâng cấp của Lua 5.4 cho phép đính kèm `nuvalue` slot giá trị Lua user-value ngay trên userdata mà không cần tạo bảng phụ), gắn một metatable định danh qua `luaL_newmetatable(L, "acme.crc32")` có chứa phương thức `__index` và hàm hủy **`__gc`**. Khi gọi từ Lua, `luaL_checkudata` xác minh tính hợp lệ của kiểu bằng so sánh con trỏ metatable.

```c
/* crc32_mod.c — Biên dịch thành .so/.dll cho Lua 5.4:
 *   gcc -O2 -shared -fPIC crc32_mod.c -o crc32_mod.so -I/usr/include/lua5.4
 */
#include <stdint.h>
#include <stddef.h>
#include "lua.h"
#include "lauxlib.h"

#define CRC_MT "acme.crc32_ctx"

typedef struct {
  uint32_t state;
  uint64_t bytes_processed;
} CrcCtx;

static uint32_t crc32_update_raw(uint32_t crc, const uint8_t *buf, size_t len) {
  crc = ~crc;
  for (size_t i = 0; i < len; i++) {
    crc ^= buf[i];
    for (int b = 0; b < 8; b++)
      crc = (crc >> 1) ^ (0xEDB88320u & (-(int32_t)(crc & 1u)));
  }
  return ~crc;
}

static int l_crc_new(lua_State *L) {
  /* Cấp phát full userdata do Lua 5.4 GC quản lý, 0 uservalue */
  CrcCtx *ctx = (CrcCtx *)lua_newuserdatauv(L, sizeof(CrcCtx), 0);
  ctx->state = 0;
  ctx->bytes_processed = 0;
  luaL_setmetatable(L, CRC_MT);
  return 1; /* Trả về 1 giá trị ở đỉnh stack */
}

static int l_crc_feed(lua_State *L) {
  CrcCtx *ctx = (CrcCtx *)luaL_checkudata(L, 1, CRC_MT);
  size_t len = 0;
  const char *data = luaL_checklstring(L, 2, &len); /* Zero-copy pointer vào TString */
  ctx->state = crc32_update_raw(ctx->state, (const uint8_t *)data, len);
  ctx->bytes_processed += len;
  lua_pushinteger(L, (lua_Integer)ctx->state);
  return 1;
}

static int l_crc_gc(lua_State *L) {
  CrcCtx *ctx = (CrcCtx *)luaL_checkudata(L, 1, CRC_MT);
  ctx->state = 0; /* Giải phóng tài nguyên hệ thống nếu có (fd/heap ngoài) */
  return 0;
}

static const luaL_Reg crc_methods[] = {
  {"feed", l_crc_feed},
  {"__gc", l_crc_gc},
  {NULL, NULL}
};

static const luaL_Reg mod_funcs[] = {
  {"new", l_crc_new},
  {NULL, NULL}
};

int luaopen_crc32_mod(lua_State *L) {
  if (luaL_newmetatable(L, CRC_MT)) {
    lua_pushvalue(L, -1);
    lua_setfield(L, -2, "__index"); /* mt.__index = mt */
    luaL_setfuncs(L, crc_methods, 0);
  }
  lua_pop(L, 1); /* Dọn metatable khỏi stack */
  luaL_newlib(L, mod_funcs);
  return 1;
}
```

:::concept Giải phẫu C Virtual Stack Frame & Ranh giới Cách ly Sandbox Multi-VM
```text
[1] Cửa sổ Virtual Stack của lua_State khi Lua gọi `ctx:feed("hello")`:
  Stack tuyệt đối của VM (mảng TValue liên tục):
  ... | caller regs | [func: l_crc_feed] | [arg1: userdata] | [arg2: "hello"] | [top]
                       ^ CallInfo->func     ^ index +1 (-2)    ^ index +2 (-1)   ^ L->top

  * Mọi chỉ số âm/dương trong C API đều dịch tương đối so với `ci->func`.
  * Trước khi gọi hàm C, Lua đảm bảo tối thiểu LUA_MINSTACK (20) slot trống;
    nếu hàm C đẩy nhiều hơn 20 giá trị, BẮT BUỘC gọi `lua_checkstack(L, n)`
    để tránh tràn bộ nhớ (buffer overflow trên mảng TValue).
  * Mọi con trỏ chuỗi từ `lua_tolstring` chỉ an toàn chừng nào giá trị còn nằm
    trên stack (được neo khỏi GC); pop sớm rồi dereference sẽ gây Use-After-Free!

[2] Cô lập Multi-VM Sandbox trong Luau / Hệ thống nhúng đa thuê bao:
  +---------------------------+          +---------------------------+
  |   Actor VM #1 (Worker A)  |          |   Actor VM #2 (Worker B)  |
  |  lua_State + global_State |          |  lua_State + global_State |
  |  Isolated Page Heap (GC)  |          |  Isolated Page Heap (GC)  |
  |  Memory Quota + CPU Hook  |          |  Memory Quota + CPU Hook  |
  +-------------+-------------+          +-------------+-------------+
                |  SharedTable (Atomics) / Immutable Buffer          |
                +-------------------+------------------+-------------+
                                    v
                  [ C++ Host Runtime & Security Gate ]
                  - Không phơi bày raw pointer / FFI tùy ý cho guest script
                  - Kiểm soát mọi I/O, thời gian CPU (interrupt handler) & RAM
```
:::

## 4. Đối chiếu FFI: LuaJIT `ffi` vs Lua 5.4 C API vs Luau Host Bindings

Khi tích hợp thư viện C/C++/Rust hiệu năng cao (`.so`/`.dll`), ba nhánh trong họ Lua đưa ra ba mô hình FFI đối lập rõ rệt về hiệu năng và mức độ an toàn:

```lua
-- LuaJIT FFI: Gọi thẳng thư viện hệ thống libc / libz không cần viết mã bọc C
local ffi = require("ffi")
ffi.cdef[[
  typedef struct { double x, y, z; } Vec3;
  double sqrt(double x);
  void *malloc(size_t size);
  void free(void *ptr);
]]

-- Cấp phát mảng 100.000 Vec3 liên tục đúng 2.4 MB (24B/struct, 0 overhead TValue/Table!)
local N = 100000
local pts = ffi.new("Vec3[?]", N)
for i = 0, N - 1 do
  pts[i].x, pts[i].y, pts[i].z = i * 0.5, 1.0, -2.0
end
-- Tracing JIT biên dịch lời gọi ffi.C.sqrt thẳng thành lệnh phần cứng `sqrtsd`!
local mag = ffi.C.sqrt(pts[10].x^2 + pts[10].y^2 + pts[10].z^2)
```

| Tiêu chí FFI | Lua 5.4 C Stack API | LuaJIT `ffi` (`ffi.cdef` / `ffi.load`) | Luau Host Bindings + `buffer` |
| :--- | :--- | :--- | :--- |
| **Chi phí gọi xuyên biên giới** | Trung bình (push/pop stack, gọi gián tiếp qua `lua_CFunction`, không inline được) | **Cực thấp (gần bằng 0)** khi nằm trong trace JIT (sinh lệnh `call` / `sqrtsd` trực tiếp) | Thấp với `FASTCALL`/Native + `buffer` (đọc/ghi byte trực tiếp không box), trung bình qua C++ trampoline |
| **Bố cục Struct C thuần** | Phải viết getter/setter C trên `userdata` | Khai báo trực tiếp struct C qua `ffi.cdef`, truy cập trường như mảng C `0-based` | Dùng `buffer` với offset tĩnh hoặc `userdata` được host đăng ký |
| **Khả chuyển (Portability)** | Tuyệt đối (ANSI C chuẩn, chạy trên mọi CPU/OS/Console) | Hạn chế (chỉ các kiến trúc có backend DynASM/JIT, gãy trên nền tảng cấm W^X) | Rất cao (C++17 chuẩn, Native Codegen hỗ trợ x86-64 & ARM64, có fallback VM) |
| **An toàn bộ nhớ & Sandbox** | **An toàn cao** nếu mã bọc C kiểm tra chuẩn (script không tự đụng raw pointer) | **Vô hiệu hóa hoàn toàn sandbox** (1 lỗi `ffi.cast` gây segfault hoặc RCE ngay lập tức) | **An toàn cấp doanh nghiệp** (guest không bao giờ thấy raw pointer; `buffer` luôn kiểm tra biên) |

Chính bảng đối chiếu này giải thích sự phân chia thị trường năm 2026: **LuaJIT FFI** vẫn là "vũ khí tối thượng" cho hệ thống tin cậy một chủ sở hữu (OpenResty/Kong proxy, công cụ khoa học, Neovim plugins gọi thư viện C), **Lua 5.4 C API** thống trị hệ thống nhúng tối giản đa nền tảng (firmware, game engine độc lập), còn **Luau** chiếm lĩnh mọi môi trường cần chạy mã người dùng không tin cậy (UGC, game server đa người chơi, plugin đám mây) với tốc độ gần native mà vẫn giữ vững bức tường sandbox.
