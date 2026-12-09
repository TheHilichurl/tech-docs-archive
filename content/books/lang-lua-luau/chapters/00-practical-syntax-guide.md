# Chương 0: Cẩm nang Cú pháp Thực tế Lua 5.4 & Luau — Từ Số 0 đến Tự viết Chương trình

Lua 5.4 là ngôn ngữ kịch bản gọn nhẹ, phổ biến trong phát triển game, Neovim và máy chủ web (OpenResty). **Luau** là nhánh phát triển hiện đại từ Lua do Roblox tạo ra và mở mã nguồn: giữ nguyên lõi cú pháp của Lua nhưng thêm kiểm tra kiểu tĩnh tùy chọn (`--!strict`) cùng nội suy chuỗi tiện dụng. Nắm vững khoảng 20 từ khóa trong chương này, bạn có thể viết ngay chương trình thực tế chạy trên cả **Lua 5.4** lẫn **Luau**.

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Một tệp Lua hay Luau **không cần hàm `main()`**, không cần `class` và **không bắt buộc dấu chấm phẩy `;`** cuối dòng — mã chạy thẳng từ trên xuống dưới.

Cách chạy tệp trên máy:
- **Lua 5.4**: lưu `hello.lua` rồi chạy `lua hello.lua` (hoặc `lua5.4 hello.lua`).
- **Luau / Lune**: lưu `hello.luau` rồi chạy `luau hello.luau` hoặc `lune run hello.luau`.

```lua
-- Comment 1 dòng: trình chạy bỏ qua mọi chữ sau dấu --
--[[
  Comment nhiều dòng: dùng để giải thích dài
  hoặc tạm tắt nhanh một khối mã.
]]

-- print() in giá trị ra màn hình và tự xuống dòng
print("Xin chào Lua 5.4 & Luau!")

-- io.write() và io.read() dùng để in không xuống dòng và đọc bàn phím (Lua 5.4)
io.write("Nhập tên của bạn: ")
local name = io.read() or "Bạn mới" -- `or` đặt giá trị dự phòng nếu rỗng

-- Dấu .. dùng để nối chuỗi; string.format() chèn biến theo mẫu (%s = chuỗi)
print("Chào " .. name .. ", chúc bạn học tốt!")
print(string.format("Hồ sơ sẵn sàng cho: %s", name))
```

Giải thích nhanh từng ký hiệu:
- `--` là comment 1 dòng; `--[[ ... ]]` là comment nhiều dòng.
- `print(...)` nhận nhiều đối số cách nhau bởi dấu phẩy.
- `io.write` / `io.read()` thuộc thư viện chuẩn **Lua 5.4**. Với **Luau** độc lập, thư viện `io` được tắt để bảo đảm an toàn sandbox: bạn dùng `print()` để xuất kết quả, hoặc dùng `stdio.prompt()` từ `@lune/stdio` nếu chạy qua Lune.
- `..` là toán tử nối chuỗi (không dùng `+` như Python hay JavaScript).

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Quy tắc quan trọng nhất: **luôn viết `local` trước tên biến**. Nếu thiếu `local`, biến trở thành toàn cục và dễ vô tình ghi đè dữ liệu ở nơi khác.

Về hằng số: **Lua 5.4** hỗ trợ thuộc tính `<const>` (`local PI <const> = 3.14`) để cấm gán lại; **Luau** không có `<const>` nên quy ước đặt tên in hoa như `local MAX_RETRY = 3`.

Bốn kiểu dữ liệu cơ bản dùng hằng ngày:
- `nil`: trống, chưa có giá trị (như `null` / `None`).
- `boolean`: `true` hoặc `false`.
- `number`: dùng chung cho số nguyên và số thực (`10`, `-4.5`). Phép `/` chia thường; phép `//` chia lấy phần nguyên.
- `string`: đặt trong `"..."`, `'...'`, hoặc `[[ ... ]]` cho chuỗi nhiều dòng.

```lua
-- Chạy trên Lua 5.4 (bỏ <const> nếu chạy bằng Luau)
local MAX_LIVES <const> = 3
local playerName = "Lan"
local score = 1250
local isReady = true
local currentGuild = nil

-- Gán nhiều biến cùng lúc và hoán đổi giá trị không cần biến tạm
local x, y = 10, 20
x, y = y, x -- Lúc này x = 20, y = 10

-- type() kiểm tra kiểu; tonumber()/tostring() ép kiểu an toàn
print(type(score), type(playerName), type(currentGuild)) --> number string nil
local parsed = tonumber("42")      --> 42
local badNumber = tonumber("abc")  --> nil (không làm sập chương trình)
print("Điểm: " .. tostring(parsed), badNumber)
```

Trong **Luau**, bạn có thể thêm `--!strict` ở dòng đầu tệp để kiểm tra kiểu trước khi chạy và dùng dấu huyền (backtick) để nội suy biến thẳng vào chuỗi:

```luau
--!strict
-- Chạy bằng: luau typed_vars.luau hoặc lune run typed_vars.luau
local MAX_RETRY = 3
local userName: string = "Minh"
local level: number = 15
local isVip: boolean = false
local nickname: string? = nil -- Dấu ? nghĩa là nhận string hoặc nil

local displayName = nickname or "Khách"
print(`{userName} ({displayName}) - Cấp {level}, VIP: {isVip}`)

local goldReward: number = 100_000 -- Luau hỗ trợ dấu _ phân tách số lớn
print(`Thử tối đa: {MAX_RETRY}, thưởng: {goldReward}`)
```

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

Ba điểm người mới từ Python, C hoặc JavaScript rất dễ nhầm:
1. **So sánh khác nhau viết là `~=`**, không dùng `!=`.
2. **Toán tử logic là chữ**: `and`, `or`, `not` (không dùng `&&`, `||`, `!`).
3. **Chỉ `false` và `nil` là sai (falsy)**. Số `0` và chuỗi rỗng `""` đều là đúng (`true`) trong `if`!

Lua/Luau không có `switch`/`match`; nhiều nhánh viết bằng `if ... elseif ... else ... end` (`elseif` viết liền). Chọn vòng lặp theo tình huống:
- `for i = đầu, cuối, bước do`: lặp theo số đếm (**bao gồm cả `cuối`**).
- `for i, v in ipairs(list) do` / `pairs(map)` (Lua 5.4) hoặc `for k, v in tbl do` (Luau): duyệt bảng.
- `while điều_kiện do`: kiểm tra trước khi vào lặp.
- `repeat ... until điều_kiện`: chạy ít nhất 1 lần rồi dừng khi điều kiện sau `until` thành `true`.

```lua
-- Chạy được trên cả Lua 5.4 và Luau
local hp = 0
if hp then
  print("Cảnh báo: số 0 vẫn là truthy! Hãy viết rõ: hp > 0")
end

local role = "editor"
if role == "admin" then
  print("Quản trị viên")
elseif role == "editor" or role == "reviewer" then
  print("Biên tập viên")
elseif role ~= "guest" then
  print("Thành viên")
else
  print("Khách")
end

for i = 1, 5 do
  if i ~= 3 then -- Lua 5.4 không có `continue` (Luau có `continue`)
    print("Bước:", i)
  end
end

for countdown = 3, 1, -1 do print("Đếm ngược:", countdown) end

local retries = 0
while retries < 5 do
  retries = retries + 1 -- Luau có thể viết gọn `retries += 1`
  if retries == 2 then break end
end

local attempts = 0
repeat
  attempts = attempts + 1
until attempts >= 2
print("Số lượt chạy:", retries, attempts)
```

Lưu ý cho **Luau**: hỗ trợ biểu thức điều kiện một dòng (`local tag = if hp > 0 then "Sống" else "Hết"`), gán gọn (`+=`, `-=`, `..=`), và từ khóa `continue`.

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hàm khai báo bằng `local function tenHam(thamSo) ... end`. Điểm mạnh đặc biệt là hàm có thể **trả về nhiều giá trị cùng lúc** qua `return a, b` mà không cần gói vào mảng phụ.

Với tham số mặc định, gán dự phòng bên trong hàm bằng `if param == nil then param = macDinh end` (an toàn hơn `or` khi giá trị hợp lệ có thể là `false`). Hàm cũng là giá trị bậc nhất: có thể truyền hàm ẩn danh vào `table.sort` hoặc tạo closure nhớ biến cục bộ bên ngoài.

```lua
-- Chạy được trên cả Lua 5.4 và Luau
local function calcStats(numbers, precision)
  if precision == nil then precision = 2 end
  local sum = 0
  for _, v in ipairs(numbers) do sum = sum + v end
  local avg = (#numbers > 0) and (sum / #numbers) or 0
  local factor = 10 ^ precision -- Lũy thừa 10 mũ precision
  return sum, math.floor(avg * factor + 0.5) / factor
end

local total, average = calcStats({ 7.5, 8.2, 9.1 })
print(string.format("Tổng: %.2f | TB: %.2f", total, average))

local scores = { 45, 92, 68, 84 }
table.sort(scores, function(a, b) return a > b end)
print("Điểm cao nhất:", scores[1])

local function createCounter(startAt)
  local count = startAt or 0
  return function()
    count = count + 1
    return count
  end
end

local nextId = createCounter(100)
print("ID:", nextId(), nextId()) --> 101  102
```

Trong **Luau** (`--!strict`), thêm chú thích kiểu ngay tại chữ ký hàm: `local function add(a: number, b: number): number return a + b end`.

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Lua và Luau dùng chung một cấu trúc duy nhất là **Table (`{ }`)** cho cả danh sách, từ điển lẫn tập hợp:
1. **Danh sách (List)**: `{ "A", "B", "C" }`. **Chỉ số luôn bắt đầu từ `1`**, lấy độ dài bằng `#list`, thêm cuối bằng `table.insert(list, x)` và xóa vị trí `i` bằng `table.remove(list, i)`.
2. **Từ điển (Map / Record)**: `{ host = "localhost", port = 8080 }`. Truy cập `cfg.host` hoặc `cfg["host"]`; gán `cfg.port = nil` để **xóa khóa**.
3. **Tập hợp (Set)**: `{ lua = true, luau = true }`, kiểm tra nhanh bằng `if allowed[ext] then`.

Với **chuỗi**: `#s` đếm số byte (dùng `utf8.len(s)` để đếm ký tự tiếng Việt có dấu). Thường dùng `string.upper`, `string.lower`, `string.find(s, "từ", 1, true)` (`true` để tìm văn bản thuần), `string.gsub` để thay thế, và `table.concat(list, ", ")` để ghép chuỗi hiệu quả. **Luau** có sẵn `string.split(s, ",")`, còn **Lua 5.4** tách bằng `gmatch`.

```lua
-- Chạy được trên cả Lua 5.4 và Luau
-- Danh sách 1-based (CRUD)
local tasks = { "Thiết kế", "Viết mã" }
table.insert(tasks, "Kiểm thử")
table.insert(tasks, 2, "Phân tích")
tasks[1] = "Lập kế hoạch"
table.remove(tasks, 3)
for i, task in ipairs(tasks) do print(string.format("%d. %s", i, task)) end

-- Từ điển (Map) & Tập hợp (Set)
local user = { name = "Hòa", role = "dev", active = true }
user.team = "Core"
user.active = nil -- Xóa khóa `active`
for k, v in pairs(user) do print("Map:", k, "=", v) end

local allowedExt = { lua = true, luau = true }
if allowedExt["luau"] then print("Đuôi tệp hợp lệ") end

-- Chuỗi: xóa khoảng trắng 2 đầu (trim), tách chuỗi (split), ghép và tìm/thay thế
local rawCsv = "  táo , cam , xoài  "
local cleaned = rawCsv:match("^%s*(.-)%s*$")
local fruits = {}
for item in cleaned:gmatch("[^,]+") do
  table.insert(fruits, (item:match("^%s*(.-)%s*$")))
end
print("Ghép:", table.concat(fruits, " | "))
print("Vị trí cam:", string.find(cleaned, "cam", 1, true))
print("Thay thế:", string.gsub(cleaned, "xoài", "ổi"))
```

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

Để tách mã thành nhiều tệp (module), tạo bảng `local M = {}`, gắn các hàm công khai vào `M`, giữ hàm nội bộ bằng `local`, và kết thúc bằng `return M`. Tệp chính nạp lại bằng `require("math_helper")` (Lua 5.4) hoặc `require("./math_helper")` (Luau).

```lua
-- Tệp `math_helper.lua` (hoặc `math_helper.luau`)
local M = {}
local function isPositive(n) return type(n) == "number" and n > 0 end

function M.discountPrice(price, percent)
  if not isPositive(price) then return nil, "Giá phải là số dương" end
  local rate = math.max(0, math.min(100, percent or 0))
  return price * (1 - rate / 100), nil
end

return M
```

Lua và Luau **không có `try / catch`**. Lỗi thông thường được trả về qua cặp `ketQua, thongBaoLoi` (hoặc `nil, err`); còn khi cần chạy an toàn đoạn mã có thể phát sinh lỗi (`error`), bọc bằng `pcall(ham, ...)` để nhận về `ok, ketQuaHoacLoi`.

Chương trình 44 dòng sau tổng hợp đủ biến, bảng, vòng lặp, hàm, tách chuỗi, xử lý lỗi `nil, err` + `pcall` và in báo cáo doanh thu:

```lua
-- Chạy trên cả Lua 5.4 và Luau: Phân tích & Thống kê Đơn hàng
local rawLines = {
  "  ORD-01, Sách Lua, 2, 150000 ",
  "ORD-02, Bàn phím, 1, 850000",
  "ORD-03, Lỗi giá, abc, 10000",
  "ORD-04, Sách Lua, 1, 150000",
}

local function parseOrder(line)
  local cols = {}
  for part in line:gmatch("[^,]+") do
    table.insert(cols, (part:match("^%s*(.-)%s*$")))
  end
  if #cols ~= 4 then return nil, "Sai số cột" end
  local qty, price = tonumber(cols[3]), tonumber(cols[4])
  if not qty or not price or qty <= 0 or price < 0 then
    return nil, "Số lượng hoặc đơn giá không hợp lệ"
  end
  return { id = cols[1], item = cols[2], total = qty * price }, nil
end

local function buildReport(lines)
  local total, byItem, errors = 0, {}, {}
  for idx, line in ipairs(lines) do
    local order, err = parseOrder(line)
    if order then
      total = total + order.total
      byItem[order.item] = (byItem[order.item] or 0) + order.total
    else
      table.insert(errors, string.format("Dòng %d: %s", idx, err))
    end
  end
  return total, byItem, errors
end

local ok, total, byItem, errors = pcall(buildReport, rawLines)
if not ok then
  print("Lỗi hệ thống:", total)
else
  print("=== BÁO CÁO DOANH THU ===")
  for item, sub in pairs(byItem) do print(string.format("- %-12s: %.0f VND", item, sub)) end
  print(string.format("Tổng: %.0f VND | Lỗi bỏ qua: %d", total, #errors))
  for _, msg in ipairs(errors) do print("  ! " .. msg) end
end
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Quên `local` khi khai báo biến/hàm**: gây rò rỉ biến toàn cục. Khắc phục: luôn gõ `local` trừ khi gắn vào bảng module `M`.
2. **Đánh số mảng từ `0`**: `arr[0]` không được `#arr` và `ipairs` đếm tới. Khắc phục: luôn bắt đầu chỉ số từ `1`.
3. **Dùng `!=`, `&&`, `||` hoặc `else if` rời**: sai cú pháp. Khắc phục: dùng `~=`, `and` / `or` / `not`, và `elseif`.
4. **Nghĩ `0` hay `""` là sai**: cả hai đều là truthy. Khắc phục: kiểm tra tường minh `x > 0` hoặc `s ~= ""`.
5. **Xóa phần tử danh sách bằng `arr[i] = nil`**: tạo lỗ hổng khiến `#arr` sai lệch. Khắc phục: dùng `table.remove(arr, i)` cho danh sách, chỉ gán `nil` khi xóa khóa từ điển.
:::

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Tra cứu nhanh cú pháp **Lua 5.4** và **Luau** đặt song song — luôn nhớ từ khóa `local`, chỉ số mảng bắt đầu từ `1` và chỉ có `false` cùng `nil` là sai.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi tạo dự án & gói (`CLI`) | `Lua: luarocks install luasocket` / `Luau: pesde init && pesde add ...` | Lua chuẩn dùng LuaRocks quản lý module; hệ sinh thái Luau hiện đại dùng `pesde` |
| Chạy tệp & phân tích tĩnh (`CLI`) | `Lua: lua app.lua` / `Luau: lune run app.luau` / `luau-analyze app.luau` | Chạy trực tiếp script `.lua`/`.luau`; đặt `--!strict` đầu file Luau để kiểm tra kiểu |
| Chú thích mã nguồn (`Comment`) | `-- 1 dòng` / `--[[ Nhiều dòng ]]` | Cú pháp giống nhau ở cả Lua 5.4 và Luau; `--!strict` là chỉ thị bật type checker Luau |
| Nhập mô-đun (`require`) | `Lua: local m = require("mod")` / `Luau: local m = require("./mod")` | Tệp module kết thúc bằng `return M`; Luau hỗ trợ `require` đường dẫn tương đối `./` |
| Tạo biến & chú thích kiểu | `Lua: local x = 10` / `Luau: local x: number = 10` | Luôn viết `local` để tránh rò rỉ biến toàn cục; Luau thêm chú thích kiểu sau dấu `:` |
| Khai báo hằng số | `Lua: local MAX <const> = 3` / `Luau: local MAX = 3` | `<const>` khóa biến ở Lua 5.4; Luau chưa có `<const>` nên quy ước đặt tên `UPPER_CASE` |
| Kiểu cơ bản & giá trị rỗng | `nil`, `boolean`, `number`, `string` / `Luau: type ID = string \| number` | Chỉ `false` và `nil` là sai (`falsy`); số `0` và chuỗi `""` đều là **đúng** (`truthy`) |
| Ép kiểu & toán tử khác | `tonumber("42")`, `tostring(n)`, `7 // 2`, `a ~= b` | `tonumber()` trả `nil` nếu chuỗi bẩn; khác là `~=`, logic dùng `and` / `or` / `not` |
| Xuất dữ liệu & định dạng chuỗi | `Lua: print("Hi " .. s); string.format("%.2f", v)` / ``Luau: print(`Hi {s}`)`` | Nối chuỗi bằng `..` (không dùng `+`); Luau hỗ trợ nội suy chuỗi trực tiếp trong backtick |
| Đọc nhập liệu bàn phím (`I/O`) | `Lua: local s = io.read() or ""` / `Lune: stdio.prompt("text", "Tên: ")` | Thư viện `io` có sẵn trên Lua 5.4; Luau sandbox tắt `io`, cần `@lune/stdio` khi chạy với Lune |
| Rẽ nhánh điều kiện (`if`/`elseif`) | `if ok then ... elseif x > 0 then ... else ... end` / `Luau: if ok then a else b` | `elseif` viết liền thành một từ; biểu thức điều kiện an toàn trên Luau là `if ... then ... else` |
| Rẽ nhánh nhiều nhánh | `if c == "a" then ... elseif c == "b" then ... end` / `handlers[c]()` | Cả Lua và Luau không có `switch`; có thể dùng chuỗi `elseif` hoặc bảng tra cứu hàm |
| Vòng lặp số & duyệt bảng | `for i = 1, 10, 1 do ... end` / `Lua: ipairs(a)` / `Luau: for k, v in t do` | Vòng `for` số chạy gồm cả biên cuối `10`; Luau duyệt bảng trực tiếp không cần `ipairs`/`pairs` |
| Vòng lặp có điều kiện (`while`) | `while ok do ... break end` / `repeat ... until done` | `repeat...until` chạy ít nhất 1 lần; chỉ **Luau** có `continue` (Lua 5.4 không có sẵn) |
| Định nghĩa hàm & đa giá trị | `Lua: local function f(x) return x, x*2 end` / `Luau: local function f(x: number): (number, number)` | Trả nhiều giá trị ngăn cách bằng `,` và hứng bằng `local a, b = f(5)` |
| Hàm ẩn danh (`Lambda` / `Closure`) | `table.sort(arr, function(a, b) return a > b end)` | Hàm là giá trị hạng nhất, tự động đóng gói các biến cục bộ bên ngoài thành closure |
| Kiểu tự định nghĩa (`Table`/`type`) | `Lua: setmetatable({}, MT)` / `Luau: type User = { id: number, name: string }` | Mô phỏng OOP/struct bằng `table` + `metatable`; Luau thêm `type` kiểm tra cấu trúc tĩnh |
| Danh sách động (`List` 1-based) | `local a = {"x", "y"}; table.insert(a, "z"); table.remove(a, 1)` | Phần tử đầu ở vị trí **`1`** (`a[1]`, độ dài `#a`); xóa phần tử dùng `table.remove` thay `nil` |
| Từ điển (`Map`) & nối chuỗi | `local m = { a = 1 }; m.a = nil; table.concat(arr, ",")` | Gán `nil` để xóa khóa khỏi Map; dùng `table.concat` khi ghép nhiều chuỗi thay vì lặp `..` |
| Xử lý lỗi (`pcall` / `xpcall`) | `local ok, res = pcall(fn, arg)` / `if not ok then return nil, "Lỗi" end` | Không có `try/catch`; `pcall` chặn lỗi sập chương trình, `xpcall` gắn thêm hàm lấy stack trace |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã nắm chắc Chương 0, bạn sẽ dễ dàng theo dõi các chương chuyên sâu tiếp theo:
- **Chương 1–2**: Phân biệt sâu hệ kiểu động Lua 5.4 và Luau New Type Solver, thuộc tính `<close>`, kiểu `vector`/`buffer` và kỹ thuật `Metatable` cho OOP.
- **Chương 3**: Xử lý lỗi chuẩn dự án (`xpcall`, `Result`), `require-by-string` và hệ công cụ 2026 (`Lux`, `Pesde`, `Lune`, `StyLua`, `Selene`).
- **Chương 4–6**: Hiểu kiến trúc máy ảo, bộ nhớ, Coroutines/Actors, giao tiếp C/FFI và các đánh đổi kỹ thuật thực tế.
:::
