# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Zig được thiết kế theo triết lý loại bỏ hoàn toàn luồng điều khiển ẩn (hidden control flow), cấp phát bộ nhớ ẩn (hidden memory allocations) và tiền xử lý văn bản (preprocessor). Mọi cấu trúc cú pháp cốt lõi đều ánh xạ trực tiếp sang tập lệnh máy hoặc bị rút gọn hoàn toàn ở thời điểm biên dịch (`comptime`). Chương này hệ thống hóa cú pháp nền tảng của Zig theo chuẩn 0.13–0.15 (2024–2026), đối chiếu trực tiếp những điểm đã tiến hóa so với tài liệu cũ như `learnxinyminutes`.

## 1. Khai báo Ràng buộc, Tính Bất biến & Quy tắc Sử dụng

Zig phân tách rạch ròi giữa ràng buộc bất biến (`const`) và biến khả biến (`var`). Trình biên dịch coi mọi biến cục bộ không sử dụng, mọi biến `var` không hề bị ghi đè, và mọi giá trị trả về bị bỏ quên là **lỗi biên dịch cứng (compile error)** — không chỉ là cảnh báo. Để hủy tường minh một giá trị, lập trình viên phải gán vào định danh `_`.

- `const x: i32 = 42;`: Bắt buộc ưu tiên mặc định. Nếu giá trị có thể tính tại thời điểm biên dịch, `const` cho phép trình biên dịch nhúng trực tiếp thành hằng số tức thời (immediate) hoặc lưu trong phân đoạn `.rodata`.
- `var count: usize = 0;`: Cấp phát khe nhớ khả biến trên stack (hoặc `.data`/`.bss` nếu ở cấp vùng chứa — container-level).
- `var buf: [64]u8 = undefined;`: Cố ý không khởi tạo dữ liệu; trong chế độ `Debug`, Zig điền byte độc `0xaa` vào vùng nhớ này nhằm sớm làm lộ lỗi đọc dữ liệu chưa khởi tạo.
- **Không có biến che khuất (No shadowing)**: Zig cấm khai báo một biến cục bộ trùng tên với biến ở phạm vi bao ngoài trong cùng hàm, triệt tiêu lớp lỗi đọc nhầm định danh thường gặp ở C và Rust.

## 2. Hệ Kiểu Nguyên thủy, Số nguyên Tùy biến Bit & Phép toán Tràn

Khác với hệ kiểu mơ hồ phụ thuộc nền tảng của C (`int`, `long`), Zig chuẩn hóa hoàn toàn độ rộng bit tường minh và mở rộng sang **số nguyên độ rộng bit tùy ý (arbitrary bit-width integers)** từ `i0`/`u0` cho tới `i65535`/`u65535`.

| Nhóm kiểu | Đại diện tiêu chuẩn | Ghi chú kỹ thuật & ABI |
| :--- | :--- | :--- |
| Số nguyên có/không dấu | `i8`..`i128`, `u8`..`u128`, `u1`, `u10`, `i24` | `isize`/`usize` bám kích thước con trỏ nền tảng; số nguyên lẻ bit rất hữu dụng cho `packed struct` & header mạng |
| Số nguyên C ABI | `c_char`, `c_short`, `c_int`, `c_long`, `c_ulonglong` | Dùng riêng tại biên FFI C để khớp đúng mô hình LP64/LLP64 của mục tiêu |
| Số thực IEEE 754 | `f16`, `f32`, `f64`, `f80`, `f128` | Hỗ trợ `c_longdouble` cho C ABI; không tự động ép kiểu mất độ chính xác |
| Kiểu thời điểm biên dịch | `comptime_int`, `comptime_float` | Độ chính xác vô hạn trong quá trình đánh giá `comptime`, bắt buộc ép sang kiểu cụ thể khi hạ xuống runtime |
| Kiểu đặc biệt | `bool`, `void`, `noreturn`, `anyopaque`, `type` | `void` có kích thước 0 byte; `noreturn` tương thích mọi kiểu (dùng cho `unreachable`, `return`, `break`, vòng lặp vô hạn) |

Một quyết định thiết kế mang tính bản lề của Zig là **tách biệt ngữ nghĩa tràn số ngay ở toán tử**:

- Phép toán mặc định (`+`, `-`, `*`, `<<`) coi tràn số trên cả số nguyên có dấu lẫn không dấu là hành vi bất hợp lệ (Illegal Behavior): kích hoạt panic trong `Debug`/`ReleaseSafe` và trở thành giả định tối ưu hóa trong `ReleaseFast`/`ReleaseSmall`.
- Phép toán cuộn vòng hai bù (`+%`, `-%`, `*%`, `<<%`) thực thi toán học modulo $2^N$ một cách tường minh, thích hợp cho hàm băm, mật mã và bộ đếm vòng.
- Phép toán bão hòa (`+|`, `-|`, `*|`, `<<|`) kẹp giá trị tại biên dưới/trên của kiểu, ánh xạ trực tiếp sang lệnh phần cứng (như `UQADD`/`SQADD` trên ARM64 hay `PADDUSB` trên x86 SIMD).

```zig
const std = @import("std");

pub fn parseHeaderMetrics(raw: u32, delta: u8) !struct { flags: u4, len: u12, clamped: u8 } {
    // Tách bit bằng dịch chuyển và ép kiểu cắt ngắn tường minh (@truncate)
    const flags: u4 = @truncate(raw >> 28);
    const len: u12 = @truncate((raw >> 16) & 0x0FFF);

    // Tràn số có kiểm soát với @addWithOverflow trả về tuple .{ kết_quả, bit_tràn }
    const sum_res = @addWithOverflow(delta, @as(u8, 200));
    if (sum_res[1] != 0) {
        // Bão hòa thay vì panic; toán tử +| kẹp chặt tại 255
        const saturated: u8 = delta +| 200;
        return .{ .flags = flags, .len = len, .clamped = saturated };
    }

    // Phép cuộn vòng modulo 256 tường minh bằng +%
    const wrapped: u8 = sum_res[0] +% 16;
    return .{ .flags = flags, .len = len, .clamped = wrapped };
}
```

## 3. Phân loại Con trỏ Nghiêm ngặt, Mảng, Slice & Chuỗi

Zig giải quyết trực diện sự nhập nhằng kinh niên của `T*` trong C bằng cách mã hóa **bản chất vùng nhớ được trỏ tới** ngay trong hệ kiểu. Con trỏ mặc định trong Zig **không được phép mang giá trị `null`** và **không hỗ trợ số học con trỏ** nếu đó là con trỏ đơn.

| Kiểu con trỏ / chuỗi | Ngữ nghĩa bộ nhớ | Hỗ trợ lập chỉ mục / Số học |
| :--- | :--- | :--- |
| `*T` / `*const T` | Con trỏ tới **đúng 1 phần tử** `T`, không thể `null` | Giải tham chiếu bằng `ptr.*`; cấm `ptr[i]` |
| `?*T` | Con trỏ tùy chọn (Optional pointer), có thể `null` | Tối ưu hóa không tốn tag (Null Pointer Optimization — kích thước bằng đúng `*T`) |
| `[*]T` | Con trỏ tới **nhiều phần tử** liên tiếp không rõ độ dài | Hỗ trợ `ptr[i]`, `ptr + n`, cắt lát `ptr[0..len]` |
| `[*:0]const u8` | Con trỏ nhiều phần tử kết thúc bằng giá trị canh gác (sentinel) `0` | Tương thích trực tiếp `const char*` của C |
| `*[N]T` | Con trỏ tới mảng có độ dài cố định `N` biết tại `comptime` | Tự động ép kiểu ngầm (coerce) sang `[]T` và `[*]T` |
| `[]T` / `[]const T` | **Slice (Fat Pointer)** chứa `{ ptr: [*]T, len: usize }` | Kiểm tra biên tại runtime trong `Debug`/`ReleaseSafe` |
| `[:0]const u8` | Slice kèm sentinel `0` nằm ở vị trí `slice[slice.len]` | Vừa có độ dài $O(1)$ cho Zig, vừa truyền trực tiếp `s.ptr` sang C |
| `[*c]T` | Con trỏ C (C pointer) sinh từ `@cImport` | Cho phép `null`, lập chỉ mục và giải tham chiếu; cần chuyển sớm sang kiểu Zig chuẩn |

Zig **không có kiểu `String` chuyên biệt** trong ngôn ngữ. Một chuỗi literal như `"hello"` có kiểu chính xác là `*const [5:0]u8` — con trỏ tới mảng hằng 5 byte `u8` có byte canh gác `0` ở chỉ số 5. Quy ước toàn hệ sinh thái coi chuỗi là lát cắt `[]const u8` mã hóa UTF-8 hợp lệ; phép so sánh nội dung bắt buộc gọi `std.mem.eql(u8, a, b)` thay vì `==` (vốn chỉ so sánh địa chỉ con trỏ).

## 4. Kiểu Hợp thành: Struct, Enum, Tagged Union & Bộ sưu tập

Mọi kiểu vùng chứa (`struct`, `enum`, `union`, `opaque`) trong Zig đồng thời là một **không gian tên (namespace)** có thể chứa hằng số, hàm tĩnh và phương thức gắn qua tham số đầu tiên `self: Self` hoặc `self: *Self`. Trong Zig, `Self` không phải từ khóa mà là quy ước gán `const Self = @This();`.

- **Struct thường (`struct`)**: Trình biên dịch có toàn quyền **sắp xếp lại thứ tự trường (field reordering)** để triệt tiêu khoảng đệm (padding) và tối ưu kích thước; hỗ trợ giá trị mặc định cho trường và ẩn danh qua `.{ .x = 1, .y = 2 }` (tuple khi bỏ tên trường: `.{ "zig", 14, true }`).
- **Enum (`enum(u8)`)**: Không tự động chuyển đổi sang số nguyên như C. Từ Zig 0.11 trở đi, phép đổi giữa enum và số nguyên dùng cặp hàm nội tại thống nhất `@intFromEnum(e)` và `@enumFromInt(n)` (thay thế hoàn toàn `@enumToInt` trong tài liệu cũ). Enum có thể khai báo thẻ không đầy đủ bằng `_` (non-exhaustive enum) khi ánh xạ mã lỗi phần cứng hoặc syscall OS.
- **Tagged Union (`union(enum)`)**: Kết hợp chặt chẽ thẻ phân biệt (discriminant tag) và payload dữ liệu, hỗ trợ đối khớp mẫu đầy đủ bằng `switch`. Khác với `union` trần kiểu C, truy cập nhánh không hoạt động trên Tagged Union sẽ kích hoạt panic trong chế độ an toàn.
- **Bộ sưu tập tiêu chuẩn (Standard Collections)**: Thay vì có kiểu mảng động hay bảng băm tích hợp vào cú pháp ngôn ngữ như Go/Python, Zig cung cấp `std.ArrayListUnmanaged(T)`, `std.AutoHashMapUnmanaged(K, V)`, `std.StringHashMapUnmanaged(V)`, `std.MultiArrayList(T)` (lưu trữ tự động theo bố cục Structure-of-Arrays) và `std.BoundedArray(T, N)` — tất cả đều là hàm `comptime` trả về kiểu `struct`.

```zig
const std = @import("std");

const Token = union(enum) {
    eof,
    ident: []const u8,
    integer: i64,
    op: enum(u8) { plus = '+', minus = '-', star = '*' },

    pub fn isNumeric(self: Token) bool {
        return switch (self) {
            .integer => true,
            else => false,
        };
    }
};

pub fn collectIdentifiers(
    gpa: std.mem.Allocator,
    tokens: []const Token,
) !std.ArrayListUnmanaged([]const u8) {
    // Khởi tạo zero-allocation bằng Decl Literal (.empty chuẩn Zig 0.14/0.15)
    var out: std.ArrayListUnmanaged([]const u8) = .empty;
    errdefer out.deinit(gpa);

    for (tokens) |tok| {
        switch (tok) {
            .ident => |name| try out.append(gpa, name),
            .integer => |val| if (val < 0) return error.NegativeLiteralNotAllowed,
            .op, .eof => {},
        }
    }
    return out;
}
```

## 5. Điều khiển Luồng Biểu thức, Payload Capture & Labeled Switch

Hầu hết cấu trúc điều khiển trong Zig đều là **biểu thức (expression)** có khả năng trả về giá trị và tích hợp cú pháp bắt giữ payload `|value|` (hoặc con trỏ `|*value|` để đột biến tại chỗ mà không sao chép).

- **Unwrapping Optional & Error Union**: `if (opt) |v| ... else ...`, toán tử hợp nhất `opt orelse fallback`, hoặc `while (iter.next()) |item| { ... }` lặp cho đến khi hàm trả về `null`.
- **Vòng lặp `for` đa nguồn (Multi-object `for`)**: Cho phép duyệt đồng thời nhiều slice/mảng có cùng độ dài và phạm vi chỉ số `0..` trong một vòng lặp duy nhất: `for (keys, values, 0..) |k, *v, idx| { ... }`. Cả `for` và `while` đều hỗ trợ nhánh `else` thực thi khi vòng lặp kết thúc tự nhiên mà không gặp `break`.
- **Khối gán nhãn (Labeled Blocks)**: `const res = blk: { ... break :blk val; };` thay thế hoàn hảo các hàm lambda gọi ngay (IIFE) mà không sinh chi phí gọi hàm.
- **Labeled Switch (Zig 0.14+)**: Mở rộng mạnh mẽ cho phép đặt nhãn trên `switch` và dùng `continue :label next_tag` để nhảy trực tiếp sang nhánh khác trong cùng biểu thức `switch`. Đây là cấu trúc không-phân-nhánh-thừa thay thế cho `computed goto` của GCC khi viết máy ảo bytecode hoặc bộ phân tích cú pháp.

```zig
const std = @import("std");

const Op = enum(u8) { inc, dec, mul2, halt };

pub fn evalBytecode(code: []const Op, start_val: i64) i64 {
    var acc: i64 = start_val;
    var ip: usize = 0;

    // Labeled switch (Zig 0.14+): biên dịch trực tiếp thành bảng nhảy (jump table)
    // không cần vòng lặp while bọc ngoài, tối ưu hóa dự đoán nhánh trên CPU
    return sw: switch (code[ip]) {
        .inc => {
            acc += 1;
            ip += 1;
            continue :sw code[ip];
        },
        .dec => {
            acc -= 1;
            ip += 1;
            continue :sw code[ip];
        },
        .mul2 => {
            acc *|= 2;
            ip += 1;
            continue :sw code[ip];
        },
        .halt => break :sw acc,
    };
}
```

## 6. Hàm, Thiếu vắng Closure & Generic qua `comptime`

Zig **cố ý không hỗ trợ closure bắt giữ môi trường tự động (capturing closures)** vì cơ chế này che giấu việc cấp phát vùng nhớ cho ngữ cảnh bị bắt giữ (trên stack hay heap) và làm mờ vòng đời tham chiếu. Thay vào đó, ngữ cảnh luôn được truyền tường minh qua một tham số `context` kiểu `anytype` hoặc một `struct` mang phương thức.

Hàm trong Zig luôn nhận tham số bất biến theo ngữ nghĩa bề mặt; trình biên dịch tự động chọn truyền theo giá trị (by-value) hay truyền theo tham chiếu bất biến (Parameter Reference Optimization — PRO) nhằm tối ưu hóa thanh ghi mà không đổi ngữ nghĩa. Mọi hành vi "generic" đều không dùng cú pháp `<T>` riêng biệt mà thực hiện bằng hàm nhận tham số `comptime T: type` hoặc `anytype`, nơi hệ kiểu hoạt động như một ngôn ngữ giá trị hoàn chỉnh ngay trong pha phân tích ngữ nghĩa.

:::concept Cơ chế Kiểm tra Kiểu Lười (Lazy Sema), Ép kiểu Ngang hàng & Ngữ nghĩa Vị trí Kết quả (RLS)
Bộ kiểm tra kiểu của trình biên dịch Zig (giai đoạn `Sema` vận hành trên biểu diễn trung gian `ZIR`) khác căn bản với Rust, Go hay Haskell ở ba cơ chế nền tảng:

1. **Phân tích Ngữ nghĩa Lười (Lazy Semantic Analysis)**: Zig không phân tích kiểu cho toàn bộ các hàm hay khai báo không được tham chiếu từ điểm vào (`main`, `export`, hoặc `test`). Khi một hàm generic nhận `comptime T: type` hoặc `anytype`, trình biên dịch chỉ sinh bản thể (monomorphize) và kiểm tra kiểu trên các nhánh thực sự được kích hoạt ứng với kiểu cụ thể `T`. Các nhánh bị loại bỏ bởi điều kiện `if (comptime ...)` hoặc `switch` trên hằng biên dịch không cần hợp lệ về mặt kiểu — đây là nền tảng thay thế hoàn toàn `#ifdef` của C.
2. **Quy tắc Phân giải Kiểu Ngang hàng (Peer Type Resolution — PTR)**: Khi nhiều nhánh của `if`, `switch`, hoặc phần tử của mảng trả về các kiểu khác nhau (ví dụ một nhánh trả về `u8`, nhánh kia trả về `comptime_int`, nhánh thứ ba trả về `error.Overflow`), `Sema` tính kiểu đích chung nhỏ nhất có thể tiếp nhận mọi nhánh mà **không mất thông tin** (ví dụ `error{Overflow}!u8`). Nếu không tồn tại kiểu bao hàm lossless duy nhất (chẳng hạn trộn `i32` và `u32`), trình biên dịch dừng ngay thay vì áp dụng quy tắc quảng bá số nguyên ngầm đầy bẫy của C (C usual arithmetic conversions).
3. **Ngữ nghĩa Vị trí Kết quả (Result Location Semantics — RLS)**: Kiểu đích của biểu thức lan truyền từ ngoài vào trong (top-down). Nhờ RLS, biểu thức ẩn danh như `var list: std.ArrayListUnmanaged(u32) = .empty;` hay `const p: Point = .{ .x = 1, .y = 2 };` không tạo đối tượng tạm trên stack rồi sao chép, mà được khởi tạo trực tiếp vào địa chỉ đích (`result pointer`) do bên gọi cấp phát. RLS đồng thời loại bỏ yêu cầu lặp lại tên kiểu ở vế phải và bảo đảm tính tất định về chi phí sao chép với cấu trúc dữ liệu lớn.
:::
