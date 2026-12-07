# Chương 0: Cẩm nang Cú pháp Thực tế Zig — Từ Số 0 đến Tự viết Chương trình

Nếu bạn mới học lập trình hoặc đang chuyển từ Python, JavaScript, Go, C/C++ hay Rust sang **Zig**, chương này giúp bạn hiểu **từng dòng mã, từng dấu câu dùng để làm gì** và gõ chạy ngay chương trình thực tế theo chuẩn **Zig 0.13–0.15** — trước khi đi sâu vào nội tại ở Chương 1–6.

Zig theo đuổi triết lý "không phép màu ẩn": mã nguồn viết sao chạy đúng như vậy, không ngầm sinh hàm phía sau, và mọi biến thừa hay nhánh thiếu đều bị trình biên dịch bắt ngay từ đầu.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

### Chương trình Hello World tối thiểu

Lưu đoạn mã sau thành tệp `hello.zig`:

```zig
// Tệp: hello.zig
const std = @import("std"); // Nạp thư viện chuẩn

/// Điểm khởi đầu của mọi chương trình thực thi
pub fn main() void {
    std.debug.print("Xin chao {s}! Nam {d}.\n", .{ "Zig", 2026 });
}
```

**Ý nghĩa từng thành phần:**
- `const std = @import("std");`: Nạp thư viện chuẩn vào hằng số `std`. Các lệnh bắt đầu bằng `@` là hàm nội tại của trình biên dịch; dấu `;` kết thúc câu lệnh.
- `pub fn main() void`: Khai báo hàm (`fn`) công khai (`pub`) tên `main`, không nhận tham số `()`, không trả về giá trị (`void`).
- `std.debug.print("...", .{ ... });`: In ra luồng `stderr`. `{s}` nhận chuỗi, `{d}` nhận số, `.{ "Zig", 2026 }` là tuple truyền giá trị (luôn cần `.{}` dù 0 tham số).

**Lệnh chạy & biên dịch:**
- Chạy ngay một bước: `zig run hello.zig`
- Tạo tệp thực thi: `zig build-exe hello.zig` (chạy `./hello` hoặc `hello.exe` trên Windows)
- Tự động chuẩn hóa định dạng mã: `zig fmt hello.zig`

### Quy tắc Comment (Chú thích)

- `// Chú thích 1 dòng`: Bỏ qua phần còn lại của dòng.
- `/// Doc comment`: Tài liệu gắn cho hàm/`struct` ngay bên dưới.
- `//! Top-level doc comment`: Mô tả tổng quát ở đầu tệp.

> **Lưu ý:** Zig **không có** chú thích khối `/* ... */` để tránh lỗi lồng nhau; dùng `//` đầu mỗi dòng khi cần ghi chú nhiều dòng.

### Nhập từ bàn phím (`stdin`) & Xuất chuẩn (`stdout`)

Với công cụ dòng lệnh thực sự theo chuẩn **Zig 0.15.2+**, luồng `stdout` và `stdin` nhận một mảng đệm (buffer) khai báo sẵn:

```zig
const std = @import("std");

pub fn main() !void { // '!void' nghĩa là main có thể trả về lỗi I/O
    var out_buf: [1024]u8 = undefined;
    var out_w = std.fs.File.stdout().writer(&out_buf);
    const stdout = &out_w.interface;

    var in_buf: [1024]u8 = undefined;
    var in_r = std.fs.File.stdin().reader(&in_buf);
    const stdin = &in_r.interface;

    try stdout.print("Nhap ten cua ban: ", .{});
    try stdout.flush(); // Đẩy chữ từ bộ đệm ra màn hình ngay

    if (try stdin.takeDelimiter('\n')) |raw| {
        const name = std.mem.trim(u8, raw, " \r\t");
        try stdout.print("Chao {s}!\n", .{name});
        try stdout.flush();
    }
}
```

Từ khóa `try` chuyển tiếp lỗi nếu I/O thất bại. *(Zig 0.13–0.14 dùng `std.io.getStdOut().writer()` và `getStdIn().reader().readUntilDelimiterOrEof(&buf, '\n')`; `std.debug.print` dùng chung mọi bản.)*

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

### `const`, `var`, `undefined` và quy tắc sạch biến

- **`const`**: Bất biến — chỉ gán một lần, ưu tiên dùng mặc định.
- **`var`**: Khả biến — trình biên dịch báo lỗi nếu bạn khai báo `var` nhưng không bao giờ sửa giá trị.
- **Bắt buộc sử dụng biến**: Biến hoặc giá trị trả về không dùng sẽ gây lỗi biên dịch; muốn bỏ qua tường minh hãy viết `_ = gia_tri;`.
- **`undefined`**: Cấp chỗ trống chưa khởi tạo (thường dùng cho buffer); phải ghi dữ liệu trước khi đọc.

### Các kiểu dữ liệu nền tảng & Ép kiểu tường minh

| Nhóm kiểu | Kiểu Zig | Ý nghĩa & ví dụ |
| :--- | :--- | :--- |
| Số nguyên có dấu | `i32`, `i64`, `isize` | Số âm/dương (`-10`, `42`) |
| Số nguyên không dấu | `u8`, `u32`, `usize` | Số ≥ 0; `u8` (0..255) là byte; `usize` dùng cho kích thước/chỉ số |
| Số thực | `f32`, `f64` | Số thập phân (`3.14`); ưu tiên `f64` |
| Logic & ký tự | `bool`, `u8` | `true`/`false`; Zig không có kiểu `char`, `'A'` là 1 byte `u8` |
| Chuỗi & Optional | `[]const u8`, `?T` | Chuỗi byte UTF-8 chỉ đọc; `?T` chứa giá trị `T` hoặc `null` |

Zig **không tự ép kiểu làm mất độ chính xác**. Dùng `@floatFromInt(n)`, `@intFromFloat(f)`, `@intCast(n)`, `@as(T, v)`, hoặc `std.fmt.parseInt` / `parseFloat` khi đổi từ chuỗi:

```zig
const std = @import("std");

pub fn main() !void {
    const app: []const u8 = "Kho Mini";
    var qty: i32 = 10;
    qty += 5;

    const unused: bool = false;
    _ = unused; // Hủy tường minh biến không sử dụng

    const price: f64 = 24.5;
    const grade: u8 = 'A';
    var discount: ?u8 = null; // Biến bình thường không nhận null nếu thiếu '?'
    const first_disc = discount orelse 0; // Lấy 0 nếu là null
    discount = 15;

    const total: f64 = @floatFromInt(qty) * price;
    const rounded: i64 = @intFromFloat(total);
    const parsed = try std.fmt.parseInt(i32, "42", 10);

    std.debug.print("[{s}] grade={c}, disc0={d}%, tong={d:.2} (~{d}), parsed={d}\n", .{
        app, grade, first_disc, total, rounded, parsed,
    });
    if (discount) |pct| {
        std.debug.print("Giam gia moi: {d}%\n", .{pct});
    }
}
```

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

- **Toán tử**: Số học `+`, `-`, `*`, `/`, `%` (hoặc `@rem`/`@mod` với số âm); so sánh `==`, `!=`, `<`, `<=`, `>`, `>=`. **Lưu ý:** dùng `std.mem.eql(u8, a, b)` để so sánh hai chuỗi, không dùng `==`. Logic dùng **chữ** `and`, `or` và `!` (không dùng `&&`, `||`).
- **`if / else`**: Điều kiện phải là `bool`. Hỗ trợ trả giá trị như toán tử ba ngôi: `const tag = if (x > 0) "Duong" else "Khong duong";`.
- **`switch`**: Phải phủ kín mọi trường hợp (hoặc có `else =>`), hỗ trợ dải `a...b`. Nên chọn `switch` khi rẽ nhiều nhánh trên cùng một giá trị.
- **Chọn `for` hay `while`?** Dùng `for` duyệt mảng/slice (`for (arr) |x|`), kèm chỉ số (`for (arr, 0..) |x, i|`), sửa tại chỗ (`for (&arr) |*x|`) hoặc dải số (`for (0..5) |i|`). Dùng `while` khi điều kiện động hoặc đọc iterator (`while (it.next()) |x|`), hỗ trợ `: (i += 1)`, `break`, `continue`.

```zig
const std = @import("std");

pub fn main() void {
    const age: u8 = 22;
    if (age >= 18 and !false) std.debug.print("Hop le.\n", .{});

    const score: u8 = 82;
    const status = if (score >= 50) "Dat" else "Truot";
    const rank = switch (score) {
        90...100 => "Xuat sac",
        75...89 => "Kha gioi",
        50...74 => "Trung binh",
        else => "Yeu",
    };
    std.debug.print("{s} — {s}\n", .{ status, rank });

    var prices = [_]i32{ 100, 200, 300, 400 };
    for (&prices) |*p| p.* += 10; // Cộng 10 trực tiếp vào phần tử gốc
    for (prices, 0..) |price, idx| {
        if (idx == 1) continue;
        if (price > 350) break;
        std.debug.print("  [{d}] = {d}\n", .{ idx, price });
    }

    var sum: usize = 0;
    for (0..5) |n| sum += n; // Lặp 0, 1, 2, 3, 4

    var k: i32 = 3;
    while (k > 0) : (k -= 1) std.debug.print("Dem: {d} ", .{k});
    std.debug.print("| Tong 0..4 = {d}\n", .{sum});
}
```

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hàm viết theo mẫu `fn ten(p: Kieu) KieuTraVe { ... }` với các quy tắc rõ ràng:
- **Kiểu tường minh & tham số bất biến**: Không bỏ trống kiểu; muốn sửa biến ngoài phải truyền con trỏ `*T`.
- **Thay tham số mặc định & overloading**: Zig không có hai tính năng này; hãy dùng một `struct` tùy chọn có giá trị mặc định rồi truyền `.{}` khi gọi.
- **Không có closure bắt biến ẩn**: Truyền callback bằng con trỏ hàm `*const fn (...)` kèm tham số dữ liệu tường minh, hoặc đặt hàm vào `struct` chứa trạng thái.

```zig
const std = @import("std");

fn square(x: i32) i32 {
    return x * x;
}

pub fn safeDivide(a: f64, b: f64) ?f64 {
    if (b == 0.0) return null;
    return a / b;
}

fn addBonus(target: *i32, bonus: i32) void {
    target.* += bonus; // Sửa giá trị qua con trỏ
}

const GreetOpts = struct {
    prefix: []const u8 = "Xin chao",
    punct: []const u8 = "!",
};

fn greet(name: []const u8, opts: GreetOpts) void {
    std.debug.print("{s}, {s}{s}\n", .{ opts.prefix, name, opts.punct });
}

fn applyAndPrint(items: []const i32, k: i32, op: *const fn (i32, i32) i32) void {
    for (items) |v| std.debug.print("{d} ", .{op(v, k)});
    std.debug.print("\n", .{});
}

pub fn main() void {
    var score: i32 = 80;
    addBonus(&score, 5);
    std.debug.print("6^2={d}, score={d}\n", .{ square(6), score });
    if (safeDivide(10.0, 4.0)) |q| std.debug.print("10/4={d:.2}\n", .{q});

    greet("Minh", .{});
    greet("Lan", .{ .prefix = "Chao", .punct = "." });

    const scale = struct {
        fn run(v: i32, k: i32) i32 {
            return v * k;
        }
    }.run;
    const nums = [_]i32{ 1, 2, 3 };
    applyAndPrint(&nums, 10, &scale);
}
```

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

- **Mảng `[N]T` & Slice `[]const T`**: Mảng kích thước cố định (`[_]i32{ 10, 20, 30 }`) nằm trên stack; slice (`arr[1..3]`) tham chiếu một đoạn của mảng.
- **Danh sách động (`std.ArrayListUnmanaged(T)`)**: Khởi tạo `.empty`, luôn giải phóng bằng `defer list.deinit(gpa);`, truyền `gpa` vào `append`/`orderedRemove` (từ 0.15, `std.ArrayList` dùng cùng cú pháp).
- **Map (`std.StringHashMapUnmanaged(V)`) & Set**: Dùng `put(gpa, k, v)`, `get(k)` (`?V`), `contains(k)`, `remove(k)`. Set là map với giá trị `void` (`{}`).
- **Tuple & Record**: Tuple ẩn danh `.{ @as([]const u8, "Ha Noi"), @as(f64, 21.03) }` truy cập qua `[0]`, `[1]`; dữ liệu có tên dùng `struct`.
- **Chuỗi (`[]const u8`)**: Dùng `std.mem.trim`, `splitScalar`, `join`, `indexOf`, `eql`, và `std.fmt.bufPrint` / `allocPrint`.

```zig
const std = @import("std");

const Item = struct { name: []const u8, qty: u32 };

pub fn main() !void {
    // Bộ cấp phát kiểm tra rò rỉ (0.14+; bản 0.13 dùng GeneralPurposeAllocator)
    var gpa_state = std.heap.DebugAllocator(.{}){};
    defer _ = gpa_state.deinit();
    const gpa = gpa_state.allocator();

    const fixed = [_]i32{ 10, 20, 30, 40 };
    const sub: []const i32 = fixed[1..3];

    var tasks: std.ArrayListUnmanaged([]const u8) = .empty;
    defer tasks.deinit(gpa);
    try tasks.append(gpa, "Hoc Zig");
    try tasks.append(gpa, "Viet CLI");
    tasks.items[1] = "Viet app Zig"; // Update
    _ = tasks.orderedRemove(0);      // Delete phần tử đầu

    var prices: std.StringHashMapUnmanaged(u32) = .empty;
    defer prices.deinit(gpa);
    try prices.put(gpa, "Ca phe", 35_000);
    try prices.put(gpa, "Ca phe", 40_000); // Update theo khóa
    try prices.put(gpa, "Tra", 20_000);
    _ = prices.remove("Tra");              // Delete khóa

    var tags: std.StringHashMapUnmanaged(void) = .empty; // Set
    defer tags.deinit(gpa);
    try tags.put(gpa, "cli", {});

    const coord = .{ @as([]const u8, "Ha Noi"), @as(f64, 21.03) };
    const item = Item{ .name = "Ban phim", .qty = 2 };

    const clean = std.mem.trim(u8, "  zig,rust,go  ", " ");
    var it = std.mem.splitScalar(u8, clean, ',');
    var langs: std.ArrayListUnmanaged([]const u8) = .empty;
    defer langs.deinit(gpa);
    while (it.next()) |s| try langs.append(gpa, s);

    const joined = try std.mem.join(gpa, " | ", langs.items);
    defer gpa.free(joined);
    var buf: [64]u8 = undefined;
    const msg = try std.fmt.bufPrint(&buf, "{s} x{d}", .{ item.name, item.qty });

    std.debug.print("sub={any}, task={s}, cafe={d}, cli={}, {s}/{d:.2}, '{s}', hasGo={}, '{s}'\n", .{
        sub, tasks.items[0], prices.get("Ca phe") orelse 0, tags.contains("cli"),
        coord[0], coord[1], joined, std.mem.indexOf(u8, joined, "go") != null, msg,
    });
}
```

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

### `struct`, `enum`, Module (`@import`) & Xử lý lỗi (`error`, `try`, `catch`, `defer`)

- **`struct` & `enum`**: Thay cho `class`, `struct` chứa cả dữ liệu lẫn phương thức nhận `self: Self` hoặc `self: *Self`. `enum` nhóm các hằng trạng thái cố định.
- **Module**: Mỗi tệp `.zig` là một module. Thêm `pub` trước hàm/kiểu ở `math.zig`, sau đó tệp khác gọi `const math = @import("math.zig");`.
- **Lỗi là giá trị (`!T`)**: Định nghĩa tập lỗi bằng `error{ ... }`. Dùng `try` để đẩy lỗi lên trên, `catch` để xử lý tại chỗ, và `defer` để dọn dẹp tài nguyên chắc chắn khi rời khối `{ ... }`.

```zig
const std = @import("std");

const Role = enum { admin, member };
const AuthError = error{ EmptyName, Unauthorized };

const Account = struct {
    username: []const u8,
    role: Role,
    const Self = @This();

    pub fn init(username: []const u8, role: Role) AuthError!Self {
        if (username.len == 0) return error.EmptyName;
        return .{ .username = username, .role = role };
    }

    pub fn canDelete(self: Self) AuthError!void {
        if (self.role != .admin) return error.Unauthorized;
    }
};

pub fn main() !void {
    defer std.debug.print("Ket thuc kiem tra.\n", .{});
    const guest = Account.init("", .member) catch .{ .username = "guest", .role = .member };
    const admin = try Account.init("linh", .admin);
    admin.canDelete() catch |err| {
        std.debug.print("Loi quyen: {s}\n", .{@errorName(err)});
        return err;
    };
    std.debug.print("Guest: {s} | Admin: {s}\n", .{ guest.username, admin.username });
}
```

### Bài tập Tổng hợp Hoàn chỉnh: Thống kê Nhật ký Chi tiêu

Chương trình tự chạy dưới đây (`expense_summary.zig`) tách chuỗi CSV, bỏ qua dòng lỗi bằng `catch` mà không sập ứng dụng, cộng dồn chi tiêu vào bảng băm và xuất báo cáo:

```zig
const std = @import("std");

const ParseError = error{ InvalidFormat, InvalidAmount };
const Expense = struct { category: []const u8, amount: u32 };

fn parseExpenseLine(line: []const u8) ParseError!Expense {
    var parts = std.mem.splitScalar(u8, line, ',');
    const raw_cat = std.mem.trim(u8, parts.next() orelse return error.InvalidFormat, " ");
    const raw_amt = std.mem.trim(u8, parts.next() orelse return error.InvalidFormat, " ");
    if (raw_cat.len == 0 or parts.next() != null) return error.InvalidFormat;
    const amount = std.fmt.parseInt(u32, raw_amt, 10) catch return error.InvalidAmount;
    return .{ .category = raw_cat, .amount = amount };
}

pub fn main() !void {
    var gpa_state = std.heap.DebugAllocator(.{}){};
    defer _ = gpa_state.deinit();
    const gpa = gpa_state.allocator();
    const raw_log = "An uong, 45000\nDi chuyen, 20000\nDong loi\nAn uong, 35000\nSach, -5\nSach, 120000";
    var totals: std.StringHashMapUnmanaged(u32) = .empty;
    defer totals.deinit(gpa);
    var amounts: std.ArrayListUnmanaged(u32) = .empty;
    defer amounts.deinit(gpa);
    var lines = std.mem.splitScalar(u8, raw_log, '\n');
    var skipped: usize = 0;
    while (lines.next()) |line| {
        const entry = parseExpenseLine(line) catch |err| {
            std.debug.print("[Bo qua] '{s}' ({s})\n", .{ line, @errorName(err) });
            skipped += 1;
            continue;
        };
        try amounts.append(gpa, entry.amount);
        const prev = totals.get(entry.category) orelse 0;
        try totals.put(gpa, entry.category, prev + entry.amount);
    }
    var grand_total: u64 = 0;
    for (amounts.items) |amt| grand_total += amt;
    std.debug.print("Hop le: {d} | Bo qua: {d} | Tong: {d} VND\n", .{ amounts.items.len, skipped, grand_total });
    var it = totals.iterator();
    while (it.next()) |kv| {
        std.debug.print("  - {s}: {d} VND\n", .{ kv.key_ptr.*, kv.value_ptr.* });
    }
}
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Dùng `==` so sánh chuỗi (`a == b`)**: Lỗi vì `[]const u8` là slice. **Sửa:** dùng `std.mem.eql(u8, a, b)`.
2. **Dùng `&&`, `||` hoặc `if (count)`**: Zig chỉ nhận `and`, `or` và điều kiện `bool`. **Sửa:** viết rõ `if (count > 0)`.
3. **Bỏ quên giá trị trả về hoặc biến thừa**: Hàm trả `bool` (`map.remove`) không gán cũng lỗi. **Sửa:** gán `_ = expr;` và đổi `var` thành `const` nếu không sửa.
4. **Quên `flush()` khi dùng `stdout` (0.15+)**: Chữ kẹt trong bộ đệm. **Sửa:** gọi `try stdout.flush();` sau `print`.
5. **Quên `defer deinit(gpa)`**: `DebugAllocator` báo rò rỉ bộ nhớ. **Sửa:** đặt `defer` ngay dưới dòng khởi tạo.
:::

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Cheat Sheet Hàng ngày)

| Mục đích thực tế | Cú pháp mẫu | Giải thích ngắn gọn |
| :--- | :--- | :--- |
| Chạy / biên dịch | `zig run main.zig` / `zig build-exe main.zig` | Chạy ngay hoặc tạo tệp thực thi |
| Hằng số & biến | `const x: i32 = 10;` / `var y: i32 = 0;` | `const` bất biến; `var` có thể gán lại |
| Hủy giá trị thừa | `_ = expr;` | Bỏ qua kết quả tường minh |
| In nhanh ra màn hình | `std.debug.print("x={d}, s={s}\n", .{ x, s });` | In ra `stderr` trên mọi bản Zig |
| Điều kiện trả giá trị | `const tag = if (a > b) "L" else "S";` | Thay `? :`, bắt buộc điều kiện `bool` |
| Rẽ nhánh nhiều giá trị | `switch (n) { 1...5 => "it", else => "nhieu" }` | Bắt buộc phủ kín mọi nhánh |
| Duyệt mảng kèm chỉ số | `for (arr, 0..) \|item, i\| { ... }` | Lấy phần tử và vị trí từ `0` |
| Sửa phần tử khi lặp | `for (&arr) \|*item\| { item.* += 1; }` | Sửa trực tiếp phần tử gốc |
| Vòng lặp điều kiện | `while (optFn()) \|val\| { ... }` | Lặp tới khi trả `null` |
| Mở hộp Optional | `const v = opt orelse 0;` / `if (opt) \|v\|` | Lấy mặc định hoặc giải nén an toàn |
| Ép kiểu tường minh | `@floatFromInt(n)` / `@intFromFloat(f)` | Chuyển kiểu số, không mất dữ liệu ngầm |
| So sánh hai chuỗi | `std.mem.eql(u8, s1, s2)` | So sánh từng byte của slice `[]const u8` |
| Danh sách động (0.14+) | `var a: std.ArrayListUnmanaged(i32) = .empty;` | Nhớ `defer a.deinit(gpa);` |
| Bảng băm khóa chuỗi | `var m: std.StringHashMapUnmanaged(u32) = .empty;` | `put(gpa, k, v)`, `get(k)` trả `?u32` |
| Xử lý lỗi & dọn dẹp | `const r = try fnA();` / `fnA() catch 0;` | `try` đẩy lỗi; `catch` bắt; `defer` dọn |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã nắm chắc Chương 0, bạn đã sẵn sàng đọc sâu vào bản chất hệ thống của Zig:
- **Chương 1–2**: Phép toán tràn số (`+%`, `+|`), ghép `ArenaAllocator`/`FixedBufferAllocator`, `defer`/`errdefer` và `comptime`.
- **Chương 3**: Tổ chức dự án lớn với `build.zig`, `build.zig.zon`, `zig test` và biên dịch chéo `zig cc`.
- **Chương 4–6**: Bố cục bộ nhớ slice/`packed struct`, đồng thời `std.Io`, giao tiếp C (`@cImport`) và các đánh đổi thực tế trước Zig 1.0.
:::
