# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Bản sắc của Zig không nằm ở số lượng từ khóa phong phú hay các tầng trừu tượng hóa hướng đối tượng, mà ở bốn trụ cột thiết kế tối giản có khả năng tổ hợp mạnh mẽ: **mô hình `Allocator` tường minh**, **cặp dọn dẹp theo phạm vi `defer`/`errdefer`**, **siêu lập trình kiểu mức ngôn ngữ bằng `comptime`**, và **giao diện vịt (duck-typed interfaces) kết hợp kiểm soát bố cục bit chính xác qua `packed`/`extern struct`**.

## 1. Mô hình `Allocator` Tường minh & Các Chiến lược Cấp phát

Khác với C (gắn chặt vào `malloc`/`free` toàn cục), C++ (`new`/`delete`) hay Rust (mặc định dùng `GlobalAlloc` cho `Vec`/`Box`), **thư viện chuẩn của Zig không bao giờ gọi cấp phát bộ nhớ ngầm**. Bất kỳ hàm hay cấu trúc dữ liệu nào cần bộ nhớ động đều phải nhận tường minh một thực thể `std.mem.Allocator` qua tham số. Thiết kế này biến việc cấp phát bộ nhớ thành một phần của hợp đồng API: chỉ cần nhìn chữ ký hàm, kỹ sư lập tức biết hàm đó có khả năng cấp phát (và có thể thất bại vì `error.OutOfMemory`) hay chạy hoàn toàn trên stack.

Trong thực chiến Zig 0.13–0.15 (2026), bốn bộ cấp phát lõi thường xuyên được ghép tầng (allocator composition) với nhau:

1. **`DebugAllocator` (tên cũ `GeneralPurposeAllocator` trước 0.14)**: Bộ cấp phát dựa trên bucket và trang nhớ, tích hợp sẵn bộ phát hiện rò rỉ bộ nhớ (memory leak), cảnh báo double-free và use-after-free kèm dấu vết ngăn xếp (stack trace). Chỉ dùng cho môi trường `Debug`, `ReleaseSafe` và kiểm thử đơn vị (`std.testing.allocator`).
2. **`ArenaAllocator`**: Bọc lấy một bộ cấp phát nền (child allocator) để cấp phát nối tiếp cực nhanh kiểu con trỏ đẩy (bump allocation), bỏ qua mọi lời gọi `free` lẻ tẻ, và giải phóng toàn bộ vùng nhớ chỉ bằng một thao tác `arena.deinit()` hoặc `arena.reset(.retain_capacity)`. Lý tưởng cho vòng đời một HTTP request, một frame game hoặc một pha biên dịch.
3. **`FixedBufferAllocator`**: Hoạt động thuần túy trên một mảng byte cố định `[]u8` do người gọi cung cấp (trên stack hoặc bộ nhớ tĩnh `.bss`), **0 syscall**, tuyệt đối tất định về độ trễ — cực kỳ phù hợp cho hệ thống nhúng, kernel hoặc đường nóng thời gian thực.
4. **`smp_allocator` (Zig 0.14+) & `c_allocator`**: Dùng cho bản build `ReleaseFast` đa luồng hiệu năng cao thay thế hoàn toàn `DebugAllocator`.

```zig
const std = @import("std");

pub fn handleHttpRequest(
    backing_gpa: std.mem.Allocator,
    raw_headers: []const u8,
) !usize {
    // 1. Vùng đệm nhanh 4 KiB trên stack: xử lý 95% request nhỏ với 0 syscall
    var stack_buf: [4096]u8 = undefined;
    var fba = std.heap.FixedBufferAllocator.init(&stack_buf);

    // 2. Ghép tầng StackFallbackAllocator: tự động tràn sang backing_gpa nếu vượt 4 KiB
    var fallback = std.heap.StackFallbackAllocator(4096){
        .buffer = stack_buf,
        .fallback_allocator = backing_gpa,
        .fixed_buffer_allocator = fba,
    };

    // 3. Bọc ArenaAllocator ở tầng ngoài: mọi cấp phát con đều được thu hồi đồng loạt
    var arena = std.heap.ArenaAllocator.init(fallback.get());
    defer arena.deinit();
    const req_alloc = arena.allocator();

    var lines: std.ArrayListUnmanaged([]const u8) = .empty;
    var it = std.mem.splitScalar(u8, raw_headers, '\n');
    while (it.next()) |line| {
        if (line.len == 0) continue;
        // Sao chép chuẩn hóa chữ thường vào arena; không cần free từng chuỗi
        const lowered = try std.ascii.allocLowerString(req_alloc, line);
        try lines.append(req_alloc, lowered);
    }
    return lines.items.len;
}
```

## 2. Dọn dẹp Tất định bằng `defer` và `errdefer`

Zig loại bỏ hoàn toàn destructor/RAII kiểu C++ và `Drop` trait kiểu Rust để tránh việc sinh mã ẩn tại mỗi dấu ngoặc nhọn đóng `}`. Để đảm bảo không rò rỉ tài nguyên trên mọi nhánh thoát (kể cả khi gặp lỗi giữa chừng), Zig cung cấp hai từ khóa cấp phát-và-giải-phóng kề nhau:

- **`defer`**: Đăng ký câu lệnh hoặc khối mã sẽ thực thi khi **rời khỏi phạm vi từ vựng hiện tại** (lexical scope — không phải phạm vi hàm như trong Go!), theo thứ tự **LIFO (vào sau ra trước)**.
- **`errdefer`**: Chỉ thực thi nếu phạm vi thoát ra bằng một **giá trị lỗi** (qua `return error.X` hoặc `try`). Đặc biệt, `errdefer |err|` cho phép bắt giữ mã lỗi đang trả về để ghi log hoặc hiệu chỉnh trạng thái phục hồi.

Sức mạnh đặc biệt của `errdefer` nằm ở **mẫu hàm khởi tạo đa bước (multi-stage transactional `init`)**: khi xây dựng một đối tượng cần 3 tài nguyên liên tiếp (bộ đệm A, tệp B, bảng băm C), nếu bước 3 thất bại, các khối `errdefer` của bước 2 và bước 1 tự động chạy ngược lại theo đúng thứ tự LIFO để trả hệ thống về trạng thái sạch. Ngược lại, nếu cả 3 bước thành công, quyền sở hữu tài nguyên được chuyển giao cho người gọi mà không một `errdefer` nào bị kích hoạt.

```zig
const std = @import("std");

pub const CacheEngine = struct {
    allocator: std.mem.Allocator,
    primary_buf: []u8,
    index_map: std.StringHashMapUnmanaged(u32),
    wal_file: std.fs.File,

    pub fn init(allocator: std.mem.Allocator, wal_path: []const u8, cap: usize) !CacheEngine {
        const primary = try allocator.alloc(u8, cap);
        // Chỉ giải phóng nếu các bước khởi tạo phía sau thất bại
        errdefer allocator.free(primary);

        var index_map: std.StringHashMapUnmanaged(u32) = .empty;
        errdefer index_map.deinit(allocator);
        try index_map.ensureTotalCapacity(allocator, 128);

        const wal_file = try std.fs.cwd().createFile(wal_path, .{ .read = true, .truncate = false });
        errdefer |err| {
            std.log.err("Khoi tao WAL that bai voi ma loi: {s}", .{@errorName(err)});
            wal_file.close();
        }

        // Giả lập kiểm tra tính hợp lệ header trên đĩa
        const stat = try wal_file.stat();
        if (stat.size > 1024 * 1024 * 64) return error.WalTooLarge;

        return .{
            .allocator = allocator,
            .primary_buf = primary,
            .index_map = index_map,
            .wal_file = wal_file,
        };
    }

    pub fn deinit(self: *CacheEngine) void {
        self.wal_file.close();
        self.index_map.deinit(self.allocator);
        self.allocator.free(self.primary_buf);
    }
};
```

## 3. Siêu lập trình `comptime`: Kiểu là Giá trị Hạng nhất & Reification

Zig không có ngôn ngữ macro riêng (như `macro_rules!`/proc-macro của Rust hay `#define` của C) và cũng không có cú pháp generic riêng biệt. Toàn bộ siêu lập trình được thống nhất vào một khái niệm duy nhất: **thực thi chính mã Zig tại thời điểm biên dịch thông qua `comptime`**.

Ba năng lực tạo nên chiều sâu vượt trội của `comptime`:
1. **Kiểu (`type`) là giá trị hạng nhất tại `comptime`**: Một hàm bình thường có thể nhận `comptime T: type`, kiểm tra cấu trúc nội tại của `T` bằng `@typeInfo(T)`, rồi trả về một kiểu `struct` hoặc `union` mới toanh.
2. **Phản xạ tĩnh & Tái hiện kiểu (Static Reflection & Type Reification via `@Type`)**: Kết hợp `@typeInfo` (đọc metadata AST/kiểu thành một `std.builtin.Type` tagged union) và `@Type` (dựng ngược `std.builtin.Type` thành một kiểu thực thụ) cho phép sinh tự động cấu trúc SoA (Structure-of-Arrays), bộ tuần tự hóa JSON/Protobuf không chi phí, hay bảng băm tối ưu mà không cần công cụ sinh mã ngoài (code generator).
3. **Vòng lặp `inline for` & `inline while`**: Trải phẳng vòng lặp tại thời điểm biên dịch trên các mảng hằng, tuple hoặc danh sách trường của `struct` (`@typeInfo(T).@"struct".fields`). Mỗi vòng lặp có thể mang một kiểu dữ liệu hoàn toàn khác nhau — điều bất khả thi với vòng lặp runtime thông thường.

## 4. Giao diện Vịt (`anytype`), Không cần Cú pháp Generic & Bố cục `packed`/`extern`

Thay vì ép buộc hệ thống trait/interface nặng nề cho đa hình tĩnh, Zig dùng tham số `anytype` kết hợp kiểm tra cấu trúc tĩnh (`@hasDecl`, `@hasField`, `@compileError`) để tạo **giao diện vịt tại thời điểm biên dịch (compile-time duck typing)**. Khi cần đa hình động (runtime polymorphism) mà vẫn tránh cấp phát heap cho đối tượng bọc kiểu `Box<dyn Trait>`, cộng đồng Zig sử dụng hai idiom chuẩn:

- **Vtable Fat Pointer (kiểu `std.mem.Allocator`)**: Một struct nhỏ gồm `ptr: *anyopaque` và `vtable: *const VTable` chứa các con trỏ hàm.
- **Intrusive Interface bằng `@fieldParentPtr` (chuẩn `std.Io.Reader`/`Writer` trong Zig 0.15+)**: Nhúng trực tiếp một trường `interface: Interface` bên trong struct triển khai, rồi từ con trỏ `*Interface` trong hàm vtable dùng `@fieldParentPtr("interface", base_ptr)` tính ngược lại con trỏ tới struct cha với chi phí đúng **một phép trừ hằng số (0 byte thêm cho con trỏ ngữ cảnh)**.

Song song với đa hình, Zig cung cấp quyền kiểm soát bố cục bộ nhớ xuống từng bit qua `packed struct` (đảm bảo không chèn padding, liên kết chặt với một kiểu số nguyên nền `BackingInt` và cho phép `@bitCast` tức thời sang số nguyên) và `extern struct` (tuân thủ nghiêm ngặt thứ tự trường và căn chỉnh ABI của C).

```zig
const std = @import("std");

// 1. packed struct: Ánh xạ chính xác 16-bit thanh ghi điều khiển phần cứng (0 padding)
pub const StatusReg = packed struct(u16) {
    enabled: bool,
    mode: enum(u3) { idle = 0, rx = 1, tx = 2, dma = 3 },
    irq_mask: u4,
    fifo_level: u8,
};

// 2. Comptime Type Reification + Duck-typed serialization không dùng macro
pub fn serializeFields(comptime T: type, value: T, writer: anytype) !void {
    const info = @typeInfo(T);
    // Kiểm tra hợp đồng vịt (duck-typing contract) sớm để báo lỗi biên dịch rõ ràng
    if (!@hasDecl(@TypeOf(writer), "print")) {
        @compileError("writer phai cung cap phuong thuc print(fmt, args)");
    }

    switch (info) {
        .@"struct" => |s| {
            inline for (s.fields) |f| {
                const field_val = @field(value, f.name);
                try writer.print("{s}={any};", .{ f.name, field_val });
            }
        },
        else => @compileError("serializeFields chi ho tro struct, nhan duoc: " ++ @typeName(T)),
    }
}

// 3. Sinh kiểu mới tự động tại comptime: tạo bảng tra cứu độ dài cố định đã tính sẵn
pub fn makeCrcTable(comptime poly: u32) [256]u32 {
    @setEvalBranchQuota(10_000);
    var table: [256]u32 = undefined;
    for (0..256) |i| {
        var crc: u32 = @intCast(i);
        for (0..8) |_| {
            crc = if ((crc & 1) != 0) (crc >> 1) ^ poly else (crc >> 1);
        }
        table[i] = crc;
    }
    return table;
}

pub const CRC32_IEEE = makeCrcTable(0xEDB88320); // Nhúng thẳng vào .rodata, 0 ms lúc chạy
```

:::concept Cơ chế Hoạt động của Bộ Thông dịch `comptime` & Memoization Kiểu trong Trình biên dịch Zig
Khác với cơ chế mở rộng chuỗi token của C preprocessor hay mở rộng cây cú pháp (AST macro) của Rust, `comptime` trong Zig được thực thi trực tiếp bởi một **bộ thông dịch trừu tượng gắn chặt vào pha phân tích ngữ nghĩa (`Sema`)** vận hành trên biểu diễn `ZIR`:

- **Ngăn chặn Vòng lặp Vô hạn bằng Hạn mức Nhánh (`EvalBranchQuota`)**: Vì `comptime` là Turing-complete, trình biên dịch gán mỗi phép đánh giá biên dịch một hạn mức mặc định (1.000 nhánh nhảy ngược). Khi thuật toán khởi tạo bảng tra cứu lớn vượt ngưỡng (như `makeCrcTable` ở trên), lập trình viên phải nâng hạn mức tường minh bằng `@setEvalBranchQuota(N)`, giúp phát hiện sớm đệ quy biên dịch vô hạn mà không treo trình biên dịch.
- **Chuẩn hóa & Ghi nhớ Kiểu (Type Interning & Memoization)**: Mọi kiểu sinh ra từ lời gọi hàm `comptime` như `List(u8)` hay `AutoHashMap(u32, []const u8)` được băm theo cặp `(định_danh_hàm, danh_sách_giá_trị_tham_số_comptime)` trong bảng `InternPool` toàn cục của trình biên dịch. Hai lời gọi `List(u8)` ở hai tệp khác nhau trỏ tới **cùng một định danh kiểu duy nhất**, đảm bảo tương thích kiểu tuyệt đối mà không cần tên định danh nhân tạo.
- **Chi phí Tích hợp vs Phân tách Kiểm tra**: Do `anytype` không đòi hỏi ràng buộc interface tường minh (không có khái niệm `trait bound` hay `concept` ở chữ ký hàm), bộ phân tích `Sema` không thể xác minh thân hàm generic một lần duy nhất trước khi gọi. Bù lại, tác giả thư viện thường dùng các khối bảo vệ `comptime { if (!@hasDecl(...)) @compileError(...); }` ngay đầu hàm để biến lỗi nội bộ khó đọc thành thông điệp chẩn đoán chính xác tại điểm gọi.
:::
