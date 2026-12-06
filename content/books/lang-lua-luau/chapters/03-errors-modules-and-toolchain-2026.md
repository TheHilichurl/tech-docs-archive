# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Thiết kế tối giản của Lua khiến cách xử lý lỗi, tổ chức module và hệ công cụ xây dựng (build toolchain) khác biệt rõ rệt so với các ngôn ngữ pin-kèm-sẵn như Rust hay Go. Không có cú pháp `try/catch/finally`, không có hệ thống gói tập trung duy nhất do nhóm tác giả ngôn ngữ vận hành, và có sự phân nhánh rõ rệt giữa hệ sinh thái **PUC-Rio Lua 5.4 / LuaJIT** (nhúng C/C++, Neovim, OpenResty, game engine độc lập) với hệ sinh thái **Luau** (Roblox, Lune, runtime nhúng hiện đại). Chương này giải phẫu cả hai nhánh ở trạng thái chuẩn hóa năm 2026.

## 1. Mô hình Xử lý Lỗi: `nil, err` Tuple vs Protected Calls (`pcall`/`xpcall`)

Lua 5.4 và Luau phân biệt rạch ròi hai tầng lỗi ở cấp idiom, tương đồng về triết lý với cặp `Result` và `panic` của Rust:

1. **Lỗi kỳ vọng (Expected / Recoverable Errors)** — trả về đa giá trị **`nil, errMsg, errCode`** (hoặc đối tượng kết quả `Result<T, E>` kiểu tĩnh trong Luau). Vì đa giá trị trả về nằm trực tiếp trên thanh ghi VM không cấp phát heap, đây là đường nhanh (zero-overhead) cho I/O, phân tích cú pháp, hay kiểm tra đầu vào. Hàm chuẩn `assert(v, msg)` được thiết kế khớp đúng mẫu này: nếu `v` là truthy, nó trả nguyên toàn bộ đối số; nếu `v` là `nil`/`false`, nó ném lỗi bằng `msg`.
2. **Lỗi ngoại lệ / Bất biến gãy (Unrecoverable / Exceptional Errors)** — ném bằng `error(obj, level)` và bắt lại qua **`pcall(fn, ...)`** hoặc **`xpcall(fn, errHandler, ...)`**. Tham số `level` trong `error(msg, 2)` báo cho VM gắn số dòng của **người gọi (caller)** thay vì hàm nội bộ. Đáng chú ý, đối tượng lỗi `obj` không bắt buộc là chuỗi — có thể là một **bảng lỗi có cấu trúc** (`{ code = "E_TIMEOUT", retryable = true }`) để tránh phải parse chuỗi lỗi bằng regex.

Ở tầng thực thi C/C++, `pcall` hoạt động dựa trên **`setjmp`/`longjmp`** (khi biên dịch Lua 5.4 bằng C thuần) hoặc **`try/catch` C++ exceptions** (khi biên dịch Lua dưới dạng C++ hoặc trong Luau — nơi C++ exceptions bắt buộc để chạy destructor của các đối tượng C++ trên call stack host khi unwind). Sự khác biệt đáng giá giữa Lua 5.4 và Lua 5.1 gốc là **yieldable `pcall`** (hỗ trợ cả trong Lua 5.4 và Luau): coroutine có thể gọi `coroutine.yield()` từ bên trong hàm đang được bọc bởi `pcall`, nhờ trạng thái `CallInfo` lưu khung khôi phục lỗi mà không phụ thuộc khung C stack bị phá hủy.

Trong Lua 5.4, biến `<close>` đóng vai trò thay thế hoàn hảo cho `finally`: khi `error()` kích hoạt unwind, VM đi ngược từng khung `CallInfo` và kích hoạt lần lượt `__close(var, errObj)` trước khi nhảy về điểm `pcall`. Trong Luau, do không có `<close>`, các lỗi tài nguyên cần được đóng qua hàm bao bậc cao (*scoped callback*) bọc `pcall` hoặc `xpcall`.

```luau
--!strict
-- Luau 2026: Kết hợp Result<T, E> kiểu tĩnh (zero-throw) và xpcall bắt lỗi bất ngờ
export type Result<T, E> =
  | { ok: true, value: T }
  | { ok: false, err: E }

type ParseError = { code: "EOF" | "BAD_MAGIC", offset: number }

local function parseHeader(buf: buffer): Result<number, ParseError>
  if buffer.len(buf) < 6 then
    return { ok = false, err = { code = "EOF", offset = 0 } }
  end
  local magic = buffer.readu16(buf, 0)
  if magic ~= 0xCAFE then
    return { ok = false, err = { code = "BAD_MAGIC", offset = 0 } }
  end
  return { ok = true, value = buffer.readu32(buf, 2) }
end

-- Bọc ranh giới plugin bằng xpcall để thu thập traceback đầy đủ trước khi unwind
local function safeInvoke<T>(fn: () -> T): Result<T, string>
  local ok, res = xpcall(fn, function(err: any)
    return debug.traceback(tostring(err), 2)
  end)
  if ok then
    return { ok = true, value = res :: T }
  end
  return { ok = false, err = res :: string }
end
```

## 2. Hệ thống Module: `require`, `package.searchers` & Chuẩn `require-by-string` (Luau)

Trong Lua 5.4, hệ thống module không phải là tính năng cú pháp mà là hàm thư viện chuẩn `require(modname)`. Luồng phân giải `require("net.http")` diễn ra tuần tự theo 4 bước tất định:
1. **Kiểm tra cache**: Tra bảng `package.loaded["net.http"]`. Nếu giá trị khác `nil` và `false`, trả ngay về bản cached (đảm bảo mỗi module thực thi đúng một lần — singleton semantics).
2. **Duyệt chuỗi tìm kiếm `package.searchers`**: Mặc định gồm 4 searcher theo thứ tự ưu tiên:
   - `package.preload[modname]` (module nhúng sẵn từ C hoặc bundler).
   - Tìm tệp `.lua` qua mẫu đường dẫn `package.path` (thay `.` bằng `/` hoặc `\`).
   - Tìm thư viện động C `.so`/`.dll` qua `package.cpath` và gọi điểm vào `luaopen_net_http`.
   - *All-in-one C loader*: tìm thư viện gốc `net.so` và gọi `luaopen_net_http`.
3. **Thực thi loader**: Gọi hàm loader trả về cùng đối số `(modname, loaderData)`. Nếu module không trả về giá trị (hoặc trả về `nil`), `require` lưu `true` vào `package.loaded[modname]`.
4. **Đóng gói hiển thị (Visibility)**: Mọi biến `local` và `local function` trong tệp module là **private tuyệt đối** vì toàn bộ tệp được biên dịch thành một chunk function duy nhất; chỉ các trường gắn vào bảng `M` trả về ở dòng cuối `return M` mới công khai ra ngoài.

```lua
-- Lua 5.4: Tùy biến package.searchers để nạp module từ gói nén/VFS trong bộ nhớ
local vfs = {
  ["core.mathx"] = "local M = {}; function M.clamp(x, lo, hi) return math.max(lo, math.min(hi, x)) end; return M",
}

table.insert(package.searchers, 2, function(modname)
  local src = vfs[modname]
  if not src then
    return "\n\tno VFS entry '" .. modname .. "'"
  end
  local chunk, err = load(src, "@" .. modname .. ".lua", "t")
  if not chunk then
    error("VFS compile error: " .. tostring(err), 0)
  end
  return chunk, "vfs://" .. modname
end)

local mathx = require("core.mathx")
assert(mathx.clamp(150, 0, 100) == 100)
```

Trong khi đó, Luau lịch sử gắn với `require(Instance)` đặc thù của Roblox, gây đứt gãy hoàn toàn khi chạy Luau độc lập ngoài Roblox. Kể từ cuối 2024 và ổn định rộng rãi năm 2026, **Luau `require-by-string` RFC** đã thống nhất cơ chế nạp module trên cả Roblox Studio lẫn standalone Luau/Lune: hỗ trợ đường dẫn tương đối tường minh (`./utils`, `../shared/types`) và định danh bí danh (aliases) cấu hình trong tệp **`.luaurc`** (`@pkg/promise`, `@self/internal`), kết hợp kiểm tra kiểu tĩnh xuyên module mà không cần dựa vào biến môi trường `LUA_PATH` mong manh.

```json
{
  "languageMode": "strict",
  "lint": { "*": true, "LocalUnused": true },
  "lintErrors": true,
  "aliases": {
    "std": "./packages/std/src",
    "pkg": "./lune_packages"
  }
}
```

## 3. Hệ sinh thái Build, Package Manager, Linter & Test (Chuẩn 2026)

Do cả Lua 5.4 và Luau đều giữ lõi siêu nhỏ không kèm package manager chính thức, cộng đồng đã chuẩn hóa hai bộ công cụ song song có độ chín rất cao vào năm 2026 (phần lớn viết bằng **Rust** để đạt tốc độ tức thì):

| Hạng mục | Nhánh Lua 5.4 / LuaJIT (PUC-Rio · Neovim · OpenResty) | Nhánh Luau (Roblox · Lune · Embedded Luau) |
| :--- | :--- | :--- |
| **Quản lý gói & Build** | **LuaRocks 3.x** (truyền thống, biên dịch C rockspec) & **Lux (`lx`)** (viết bằng Rust, lockfile & cách ly môi trường kiểu Cargo/uv) | **Pesde** (đa mục tiêu: Luau/Lune/Roblox, thay thế dần **Wally** vốn chỉ phục vụ Roblox) & **Rokit** (quản lý toolchain version) |
| **Standalone Runtime** | `lua` 5.4, `luajit` 2.1, `openresty` | **Lune** (runtime Luau độc lập xây bằng Rust/Tokio có `fs`, `net`, `process`, `serde`, `task`) |
| **Language Server / Type Check** | **LuaLS** (`lua-language-server` dùng chú thích `---@param`, `---@class`) | **`luau-lsp`** & CLI `luau-analyze` (chạy trực tiếp New Type Solver từ mã nguồn C++ Luau) |
| **Formatter** | **StyLua** (Rust, hỗ trợ Lua 5.1–5.4, LuaJIT & Luau) | **StyLua** (`stylua.toml` chuẩn hóa toàn ngành) |
| **Linter** | **Selene** (Rust) & **Luacheck** (phát hiện global leak, biến thừa) | **Selene** (`std = "luau"` / `"roblox"`) + bộ lint tích hợp của `luau-analyze` |
| **Unit Testing** | **Busted**, `luaunit`, `mini.test` (Neovim) | **Jest-Lua** (`@jsdotlua/jest`) & `frktest` / `lune run tests` |

```toml
# pesde.toml — Định nghĩa workspace & phụ thuộc chuẩn Luau 2026
name = "acme/net_codec"
version = "0.4.0"
license = "MIT"

[target]
environment = "luau"
lib = "src/init.luau"

[indices]
default = "https://github.com/pesde-pkg/index"

[dev_dependencies]
jest = { name = "jsdotlua/jest", version = "^3.10.0" }
```

:::modern2026 Toàn cảnh Chuẩn hóa Toolchain Lua 5.4 & Luau Năm 2026 | status=evolved
So với giai đoạn trước 2022 (nơi lập trình viên Lua phải tự cấu hình `LUA_PATH` thủ công, dùng `luarocks` thiếu lockfile chuẩn, và thiếu kiểm kiểu tĩnh đáng tin cậy), hệ sinh thái năm 2026 đã dịch chuyển mạnh mẽ theo hướng **Rust-powered developer experience**:

1. **Lux (`lx`) cho Lua & Pesde + Rokit cho Luau**: Lux giải quyết nỗi đau kinh niên của LuaRocks (cài đặt toàn cục gây xung đột phiên bản Lua 5.1/5.3/5.4, thiếu lockfile tái lập và tích hợp kém với Neovim/CI) bằng mô hình manifest `lux.toml` + lockfile tương tự Cargo. Ở phía Luau, **Pesde** vượt qua giới hạn chỉ-Roblox của Wally để hỗ trợ cả gói thuần Luau, Lune runtime và Roblox, đi kèm **Rokit** (kế nhiệm Aftman/Foreman) quản lý nhất quán phiên bản `stylua`, `selene`, `rojo`, `lune`, `luau-lsp` cho cả nhóm kỹ sư.
2. **Hội tụ phân tích tĩnh (`luau-analyze` vs LuaLS)**: Với Luau, `luau-analyze --flag:LuauSolverV2=true` tích hợp thẳng New Type Solver vào đường ống CI để chặn lỗi kiểu trước khi deploy mà không cần bước transpile như TypeScript. Với Lua 5.4, **LuaLS** kết hợp bộ quy tắc `LuaCATS` đã trở thành chuẩn ngầm để kiểm tra kiểu annotation, tạo tài liệu và cảnh báo rò rỉ biến toàn cục ngay trong editor.
3. **Lune & `require-by-string` mở khóa Luau ngoài Roblox**: Trước 2024, viết công cụ CLI, test runner hay build script cho dự án Luau buộc phải dùng Node.js/Python/Rust. Đến năm 2026, nhờ **Lune** (nhúng Luau VM trên nền Tokio async runtime) cùng chuẩn `require-by-string` + `.luaurc`, các đội ngũ có thể viết script tự động hóa, test tích hợp và thậm chí dịch vụ nhẹ hoàn toàn bằng Luau thuần túy mà không phụ thuộc môi trường đồ họa Roblox Studio.
:::

Bức tranh thực tế năm 2026 cho thấy một quy tắc tổ chức dự án hiệu quả: dù chọn Lua 5.4 hay Luau, bước đầu tiên không phải là viết logic nghiệp vụ mà là **khóa chặt hàng rào phân tích tĩnh** (`stylua` + `selene`/`luau-analyze` + kiểm soát cảnh báo global-by-default trong CI). Chỉ khi kỷ luật toolchain được thiết lập ngay từ commit đầu tiên, tính tối giản của Lua mới trở thành lợi thế tốc độ phát triển thay vì nguồn gốc của các lỗi runtime ẩn.
