# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Đồng thời (concurrency) và khả năng giao tiếp không chi phí với hệ sinh thái C (C ABI FFI) là hai mặt trận then chốt định vị Zig trong thế giới lập trình hệ thống. Ở mảng đồng thời, Zig không áp đặt một bộ lập lịch M:N cố định vào runtime như Go mà trao toàn quyền điều phối cho tầng thư viện — và đặc biệt đang trải qua cuộc tái thiết kế lịch sử với **mô hình `std.Io` không màu hàm (colorless async I/O)**. Ở mảng FFI, Zig tiến xa hơn mọi đối thủ cùng phân khúc khi tích hợp thẳng bộ dịch header C (`@cImport` / `translate-c`) và trình biên dịch `zig cc` để hòa trộn mã Zig và mã C thành một khối nhị phân thống nhất.

## 1. Đa luồng OS, Đồng bộ Hóa Futex & Nguyên tử (`std.atomic.Value`)

Ở tầng cơ sở, `std.Thread` ánh xạ trực tiếp sang luồng nhân hệ điều hành (`pthread` / `clone` trên Linux, Win32 threads trên Windows). Khác với Rust (`Send`/`Sync` trait kiểm tra tại biên dịch), Zig **không tự động chặn data race ở hệ kiểu**; kỹ sư chủ động kiểm soát bộ nhớ chia sẻ thông qua:

- **`std.Thread.Pool` & `std.Thread.WaitGroup`**: Quản lý nhóm luồng cố định với cơ chế cướp việc/hàng đợi và rào chắn chờ hoàn tất.
- **`std.Thread.Mutex` & `std.Thread.Condition`**: Được cài đặt trực tiếp bằng cơ chế **Futex** (`FUTEX_WAIT`/`FUTEX_WAKE` trên Linux, `WaitOnAddress` trên Windows, `__ulock_wait` trên macOS), không đòi hỏi khóa hệ thống nặng nề trên đường nhanh không tranh chấp và có kích thước chỉ 4–8 byte.
- **`std.atomic.Value(T)`**: Cung cấp các thao tác nguyên tử (`load`, `store`, `fetchAdd`, `cmpxchgStrong`, `cmpxchgWeak`) với thứ tự bộ nhớ chuẩn C11/LLVM tường minh (`.monotonic`, `.acquire`, `.release`, `.acq_rel`, `.seq_cst`).

```zig
const std = @import("std");

pub const ParallelCounter = struct {
    // Khóa Futex nhẹ (không cần cấp phát heap) kết hợp bộ đếm nguyên tử lock-free
    atomic_hits: std.atomic.Value(u64) = std.atomic.Value(u64).init(0),
    mu: std.Thread.Mutex = .{},
    max_latency_ns: u64 = 0,

    pub fn recordSample(self: *ParallelCounter, latency_ns: u64) void {
        // Đường nóng hoàn toàn không khóa với thứ tự bộ nhớ .monotonic
        _ = self.atomic_hits.fetchAdd(1, .monotonic);

        // Chỉ khóa khi cần cập nhật cực đại chia sẻ
        self.mu.lock();
        defer self.mu.unlock();
        if (latency_ns > self.max_latency_ns) {
            self.max_latency_ns = latency_ns;
        }
    }
};

pub fn runWorkerPool(allocator: std.mem.Allocator, samples: []const u64) !u64 {
    var pool: std.Thread.Pool = undefined;
    try pool.init(.{ .allocator = allocator, .n_jobs = 4 });
    defer pool.deinit();

    var counter = ParallelCounter{};
    var wg: std.Thread.WaitGroup = .{};

    const chunk_size = @max(1, samples.len / 4);
    var offset: usize = 0;
    while (offset < samples.len) : (offset += chunk_size) {
        const end = @min(samples.len, offset + chunk_size);
        const slice = samples[offset..end];
        pool.spawnWg(&wg, struct {
            fn work(c: *ParallelCounter, data: []const u64) void {
                for (data) |lat| c.recordSample(lat);
            }
        }.work, .{ &counter, slice });
    }

    wg.wait();
    return counter.atomic_hits.load(.acquire);
}
```

## 2. Lịch sử `async`/`await` & Tái thiết kế I/O Không màu (`std.Io`, 2025–2026)

Để hiểu đúng hệ sinh thái Zig hiện tại, cần phân biệt rõ hai thế hệ kiến trúc bất đồng bộ của ngôn ngữ:

- **Thế hệ 1 (Zig 0.9–0.10, đã loại bỏ)**: Zig từng có hệ thống stackless coroutines với từ khóa `async`, `await`, `suspend`, `resume` và `@Frame(fn)`. Dù cho phép hàm không bị "nhuộm màu" (colorless), thiết kế này gắn chặt bộ sinh mã khung coroutine vào trình biên dịch C++ Stage 1 cũ và gây bùng nổ độ phức tạp khi kết hợp với đệ quy, con trỏ hàm và tối ưu hóa LLVM. Toàn bộ cú pháp này đã bị **gỡ bỏ hoàn toàn từ Zig 0.11 đến 0.14** khi chuyển sang trình biên dịch Stage 2. Trong giai đoạn này, sản xuất thực tế dựa vào OS threads hoặc vòng lặp sự kiện tường minh (`std.os.linux.IoUring`, `kqueue`, `IOCP`, thư viện `libxev`).
- **Thế hệ 2 (Tái thiết kế `std.Io` 2025–2026 — "Zig's New Async I/O")**: Thay vì mang phép màu compiler quay lại ngôn ngữ, đội ngũ cốt lõi Zig (Andrew Kelley) tái thiết kế bài toán bất đồng bộ dựa trên **chính nguyên lý đã làm nên thành công của `std.mem.Allocator`**: truyền tường minh một giao diện thực thi **`io: std.Io`** vào mọi hàm thực hiện I/O!

```zig
const std = @import("std");

// Minh họa mẫu thiết kế Colorless Async I/O theo mô hình std.Io (2025–2026)
// Hàm thư viện KHÔNG bị nhuộm màu "async fn" và KHÔNG biết bên dưới là
// Thread Pool, io_uring/kqueue fiber hay thực thi tuần tự đơn luồng!
pub fn fetchPairConcurrently(
    io: anytype, // Thực thể triển khai giao diện std.Io (Threaded / Evented / SingleThreaded)
    comptime fetchFn: anytype,
    url_a: []const u8,
    url_b: []const u8,
) !struct { a_bytes: usize, b_bytes: usize } {
    // io.async cho phép thực thi bất đồng bộ (hoặc chạy đồng bộ ngay nếu Io là SingleThreaded)
    var fut_a = io.async(fetchFn, .{ io, url_a });
    // errdefer đảm bảo hủy tác vụ đang bay (structured cancellation) nếu nhánh sau lỗi
    errdefer _ = fut_a.cancel(io) catch {};

    var fut_b = io.async(fetchFn, .{ io, url_b });
    errdefer _ = fut_b.cancel(io) catch {};

    const res_a = try fut_a.await(io);
    const res_b = try fut_b.await(io);
    return .{ .a_bytes = res_a, .b_bytes = res_b };
}
```

:::concept Tại sao `io: std.Io` Giải quyết "Bài toán Màu sắc Hàm" (Function Coloring) & Phân biệt `async` vs `concurrent`?
Trong Rust (`async fn` + `Future` + Tokio) hay JavaScript/Python, một hàm bất đồng bộ buộc mọi hàm gọi nó phải trở thành `async` (vấn đề *What Color Is Your Function*), chia đôi toàn bộ hệ sinh thái thư viện thành hai thế giới đồng bộ và bất đồng bộ không tương thích.

Mô hình **`std.Io`** mới của Zig giải bài toán này bằng **chính xác cùng cơ chế đảo ngược điều khiển (Inversion of Control)** như `std.mem.Allocator`:

1. **Thư viện giữ trạng thái Không màu (Colorless)**: Hàm thư viện chỉ nhận `io: std.Io` và gọi các thao tác đọc/ghi tệp, socket, timer hoặc `io.async(...)` thông qua vtable của `io`. Chính **tầng ứng dụng ở `main()`** quyết định tiêm bộ thực thi nào:
   - `std.Io.Threaded`: Sử dụng OS thread pool + blocking syscalls (đơn giản, gỡ lỗi dễ, tận dụng đa lõi).
   - `std.Io.Evented` (stackful fibers / green threads chạy trên `io_uring`, `kqueue` hoặc `IOCP`): Chuyển ngữ cảnh nhẹ ở user-space khi chạm I/O chặn để phục vụ hàng trăm nghìn kết nối đồng thời.
   - `std.Io.SingleThreaded` / Mock `Io`: Chạy hoàn toàn tuần tự, tất định cho hệ thống nhúng hoặc kiểm thử giả lập (deterministic simulation testing).
2. **Phân biệt ngữ nghĩa sống còn giữa `io.async` và `io.concurrent`**:
   - `io.async(fn, args)`: Chỉ bày tỏ rằng hai tác vụ *có thể* chạy song song để tối ưu độ trễ, nhưng chương trình **vẫn đúng đắn không deadlock** ngay cả khi bộ thực thi chạy tuần tự trên 1 luồng (ví dụ tải 2 tệp độc lập).
   - `io.concurrent(fn, args)`: Bày tỏ yêu cầu **bắt buộc phải có đồng thời thực sự** (ví dụ mô hình producer–consumer giao tiếp qua hàng đợi bị chặn lẫn nhau); nếu bộ thực thi không thể cấp thêm fiber/thread, lời gọi trả về `error.ConcurrencyUnavailable` thay vì âm thầm treo deadlock!
:::

## 3. Giao tiếp C ABI Hai chiều: `@cImport`, `extern`/`export` & Biên dịch `.so`/`.dll`

Zig không chỉ "gọi được C" như một ngôn ngữ phụ trợ mà còn **nói cùng tiếng mẹ đẻ ABI với C** mà không cần lớp vỏ bọc (wrapper glue) hay bộ sinh mã ngoại vi kiểu `bindgen`/SWIG:

1. **Chiều Zig gọi C (`@cImport` & `b.addTranslateC`)**: Trình biên dịch Zig tích hợp sẵn bộ phân tích cú pháp C của Clang (`translate-c`) có thể đọc trực tiếp tệp tiêu đề `.h`, chuyển đổi cả struct, hàm, enum lẫn phần lớn macro `#define` đơn giản thành khai báo Zig hợp kiểu. Khi muốn kiểm soát chặt hơn hoặc tránh kéo phụ thuộc Clang vào tầng cú pháp (xu hướng 0.15/2026), lập trình viên khai báo trực tiếp chữ ký `extern "c" fn ...` hoặc dùng bước build `b.addTranslateC`.
2. **Chiều C/Python/Rust gọi Zig (`export fn` & `callconv(.c)`)**: Bất kỳ hàm Zig nào gắn `export fn` cùng quy ước gọi C (`callconv(.c)` trong Zig 0.14+, trước đó là `.C`) và kiểu tương thích C ABI (`extern struct`, `c_int`, `[*]u8`) đều được xuất ký hiệu trực tiếp ra thư viện động (`.so`, `.dylib`, `.dll`) hoặc thư viện tĩnh (`.a`, `.lib`). Đáng chú ý, Zig cho phép xuất **ngay cả các cấu trúc sử dụng `comptime` bên trong** ra giao diện C ABI phẳng, biến Zig thành công cụ lý tưởng để viết lõi thư viện đa nền tảng thay thế C/C++.

```zig
const std = @import("std");

// --- CHIỀU 1: Zig gọi trực tiếp thư viện C (ví dụ SQLite3 / zlib qua @cImport) ---
const c = @cImport({
    @cDefine("_GNU_SOURCE", "1");
    @cInclude("zlib.h");
});

pub fn compressZlib(allocator: std.mem.Allocator, input: []const u8) ![]u8 {
    // Gọi trực tiếp hàm C đã dịch từ zlib.h với kiểu c_ulong chuẩn ABI
    var dest_len: c.uLongf = c.compressBound(@intCast(input.len));
    const out = try allocator.alloc(u8, @intCast(dest_len));
    errdefer allocator.free(out);

    const rc = c.compress2(
        out.ptr,
        &dest_len,
        input.ptr,
        @intCast(input.len),
        c.Z_BEST_SPEED,
    );
    if (rc != c.Z_OK) return error.ZlibCompressionFailed;

    // Thu gọn slice về kích thước nén thực tế
    return allocator.realloc(out, @intCast(dest_len));
}

// --- CHIỀU 2: Xuất hàm Zig ra thư viện chia sẻ .so / .dll cho C/Python/Go gọi ---
pub const HashResult = extern struct {
    digest: u64,
    status_code: c_int,
};

// Biên dịch thành thư viện động: zig build-lib -dynamic -O ReleaseFast libhash.zig
export fn zig_wyhash_buffer(
    data_ptr: ?[*]const u8,
    data_len: usize,
    seed: u64,
) callconv(.c) HashResult {
    const ptr = data_ptr orelse return .{ .digest = 0, .status_code = -1 };
    const slice = ptr[0..data_len];
    const h = std.hash.Wyhash.hash(seed, slice);
    return .{ .digest = h, .status_code = 0 };
}
```

## 4. Quy tắc Bắt buộc ở Biên giới FFI An toàn

Khi đi qua ranh giới ABI giữa Zig và C, có bốn quy tắc không bao giờ được bỏ qua trong mã sản xuất:
- **Triệt tiêu sớm con trỏ C (`[*c]T`)**: Ngay sau khi nhận giá trị trả về từ hàm C, lập tức ép về kiểu Zig có ngữ nghĩa rõ ràng (`?*T` nếu có thể null, `[*]const u8` rồi cắt thành `ptr[0..len]` để khôi phục kiểm tra biên).
- **Bảo toàn quyền sở hữu `Allocator`**: Không bao giờ giải phóng con trỏ do `malloc` của C cấp phát bằng `DebugAllocator`/`ArenaAllocator` của Zig và ngược lại. Nếu thư viện Zig xuất hàm trả về bộ nhớ cấp phát cho bên C, phải xuất kèm một hàm `export fn zig_free_buffer(...)` sử dụng đúng bộ cấp phát đã tạo ra nó (hoặc yêu cầu bên C cấp sẵn bộ đệm output).
- **Chặn Error Union & Panic xuyên qua biên C ABI**: Hàm `export fn` **không thể** trả về kiểu `!T` (không tồn tại trong C ABI); mọi lỗi Zig phải được `catch` và chuyển đổi thành mã lỗi nguyên (`c_int`) hoặc enum `extern`.
- **Kiểm soát Sentinel & Null-terminator**: Chuỗi Zig `[]const u8` **không nhất thiết** có byte `\0` ở cuối. Trước khi truyền sang hàm C nhận `const char*`, bắt buộc phải yêu cầu kiểu `[:0]const u8` hoặc dùng `allocator.dupeZ(u8, slice)` để gắn byte canh gác `\0` an toàn.
