# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Ba thành phần quyết định khả năng vận hành dự án thực tế ở quy mô sản xuất là cơ chế báo lỗi, cấu trúc phân rã module và hệ thống xây dựng (build & dependency toolchain). Zig giải quyết cả ba bài toán này mà không mượn ngoại lệ dựa trên stack unwinding của C++, không dùng tệp cấu hình ngoại lai kiểu CMake/Make, và đóng gói sẵn một chuỗi công cụ biên dịch chéo kín (hermetic cross-compilation) ngay trong tệp thực thi duy nhất `zig`.

## 1. Error Sets, Error Union (`!T`) & Error Return Traces

Zig loại bỏ hoàn toàn cơ chế ném ngoại lệ (exceptions) kèm chi phí bảng giải cuộn DWARF `.eh_frame` hay `libunwind`. Thay vào đó, lỗi là một giá trị hạng nhất cực nhẹ được nhúng trực tiếp vào kiểu trả về thông qua **Error Union (`E!T`)**.

- **Error Set (Tập hợp Lỗi)**: Là một kiểu liệt kê đặc biệt, ví dụ `const NetError = error{ ConnectionRefused, Timeout, BrokenPipe };`. Hai tập lỗi có thể hợp nhất tại thời điểm biên dịch bằng toán tử `||`: `const AppError = NetError || std.mem.Allocator.Error;`.
- **Inferred Error Set (`!T`)**: Khi chữ ký hàm viết `fn loadConfig() !Config`, trình biên dịch tự động suy diễn tập hợp lỗi chính xác nhất chứa mọi giá trị lỗi có thể phát sinh trong thân hàm. Tập con tự động ép kiểu ngầm (coerce) sang tập cha hoặc sang tập toàn cục `anyerror`.
- **Chi phí Biểu diễn & Lan truyền**: Toàn bộ các mã lỗi trong một đơn vị biên dịch được gom vào một bảng định danh toàn cục duy nhất (mặc định lưu bằng số nguyên không dấu 16-bit `u16`, giá trị `0` đại diện cho trạng thái không lỗi). Lệnh `try expr` chỉ là cú pháp rút gọn tương đương `expr catch |err| return err` — hoàn toàn không có bất kỳ luồng nhảy ẩn nào.
- **Error Return Traces**: Trong các chế độ `Debug` và `ReleaseSafe`, khi một lỗi đi qua chuỗi `try` và `return err`, trình biên dịch tự động ghi lại địa chỉ câu lệnh trả về vào một **vùng đệm vòng nhỏ cấp phát trên stack** (Error Return Trace). Nhờ vậy, khi lỗi nổi lên tới `main()`, Zig in ra chính xác chuỗi đường dẫn lan truyền lỗi mà không cần giải cuộn stack nặng nề và vẫn giữ chi phí bằng 0 trên đường thành công (happy path).

```zig
const std = @import("std");

pub const ParseError = error{
    UnexpectedEof,
    InvalidChecksum,
    FrameTooLarge,
};

pub const Frame = struct {
    kind: u8,
    payload: []const u8,
};

pub fn decodeFrame(raw: []const u8) ParseError!Frame {
    if (raw.len < 4) return error.UnexpectedEof;
    const declared_len = std.mem.readInt(u16, raw[1..3], .big);
    if (declared_len > 1024) return error.FrameTooLarge;
    if (raw.len < 4 + declared_len) return error.UnexpectedEof;

    const payload = raw[3 .. 3 + declared_len];
    const expected_crc = raw[3 + declared_len];
    var actual_crc: u8 = 0;
    for (payload) |b| actual_crc ^= b;
    if (actual_crc != expected_crc) return error.InvalidChecksum;

    return .{ .kind = raw[0], .payload = payload };
}

pub fn decodeWithFallback(raw: []const u8) !Frame {
    // Bắt lỗi cục bộ, xử lý từng biến thể bắt buộc đầy đủ bằng switch
    return decodeFrame(raw) catch |err| switch (err) {
        error.InvalidChecksum => return .{ .kind = 0, .payload = &.{} },
        error.UnexpectedEof, error.FrameTooLarge => return err,
    };
}
```

## 2. Hệ thống Module, Không gian tên File-as-Struct & Visibility

Trong Zig, **mỗi tệp nguồn `.zig` ngầm định chính là một `struct` cấp cao nhất (top-level struct)**. Thậm chí một tệp có thể khai báo trực tiếp các trường dữ liệu ở đầu tệp để biến chính tệp đó thành một kiểu dữ liệu có thể khởi tạo (ví dụ `std.Build` hay `std.fs.File`).

Quy tắc phạm vi và nhập module cực kỳ tối giản:
- **Kiểm soát khả kiến (Visibility)**: Mọi khai báo (`const`, `var`, `fn`) mặc định là **riêng tư trong tệp hiện tại** (file-private). Chỉ duy nhất từ khóa `pub` mới cho phép các tệp khác truy cập qua `@import`. Zig không có `protected`, `friend` hay `pub(crate)`; ranh giới gói được kiểm soát ở tầng đồ thị module trong `build.zig`.
- **`@import("...")` có bộ nhớ đệm**: Lệnh `@import` trả về kiểu `struct` đại diện cho tệp hoặc tên module logic đã đăng ký. Nhiều lời gọi `@import` tới cùng tệp luôn trả về cùng một không gian tên duy nhất và cho phép phụ thuộc vòng (circular imports) ở mức khai báo vì pha phân tích `Sema` vận hành lười.
- **Tách biệt Đường dẫn Tệp vs Tên Module**: Một tệp không được phép `@import("../ngoai_module/foo.zig")` vượt ra ngoài thư mục gốc của module chứa nó. Mọi phụ thuộc liên gói (kể cả trong monorepo hay workspace) bắt buộc phải khai báo tường minh trong `build.zig` qua `b.createModule` và `root_mod.addImport("ten_mod", dep_mod)`.

## 3. Hệ thống Build `build.zig`, Quản lý Gói `build.zig.zon` & Công cụ Chuẩn 2026

Thay vì ép lập trình viên học một ngôn ngữ kịch bản yếu kém như Make, CMake hay YAML, Zig sử dụng chính ngôn ngữ Zig làm ngôn ngữ mô tả build trong tệp **`build.zig`**. Quy trình biên dịch được biểu diễn thành một **đồ thị không chu trình có hướng (DAG)** gồm các bước (`std.Build.Step`): biên dịch module, chạy trình sinh mã, biên dịch thư viện C bằng `zig cc`, kiểm thử đơn vị và đóng gói sản phẩm.

Bắt đầu từ Zig 0.12 và hoàn thiện rõ nét trong **Zig 0.14–0.15 (2025–2026)**, hệ sinh thái chuẩn hóa tệp kê khai gói **`build.zig.zon`** (Zig Object Notation — cú pháp struct literal thuần túy, không thực thi mã):

- **Nhận diện Gói an toàn bằng `.fingerprint` (Zig 0.14+)**: Mỗi gói có một mã 64-bit kết hợp định danh gói và dấu vân tay chống đụng độ tên khi hợp nhất phụ thuộc bắc cầu.
- **Định địa chỉ theo nội dung (Content-Addressed Hashing)**: Mỗi phụ thuộc từ xa được ghim bằng URL kèm mã băm đa định dạng `.hash` (tự động nạp và lưu bằng `zig fetch --save <url>`), bảo đảm tính tái lập tuyệt đối mà không cần một kho lưu trữ tập trung bắt buộc.
- **Bộ công cụ tích hợp "All-in-One"**:
  - `zig fmt`: Định dạng AST chuẩn duy nhất không cấu hình (tương tự `gofmt`), loại bỏ tranh cãi phong cách mã.
  - `zig test` & OOM Fault Injection: Hỗ trợ khối `test "tên"` ngay cạnh mã nguồn; `std.testing.allocator` tự động báo lỗi nếu test rò rỉ dù chỉ 1 byte; `std.testing.checkAllAllocationFailures` tự động chạy lặp hàm kiểm thử và bơm lỗi `OutOfMemory` tại từng điểm cấp phát thứ $1, 2, \dots, k$ để xác minh không có rò rỉ tài nguyên trên bất kỳ đường `errdefer` nào.
  - **Built-in Fuzz Testing (`std.testing.fuzz`, Zig 0.14+)**: Chạy mờ dựa trên độ phủ mã (coverage-guided fuzzing) trực tiếp bằng `zig build test --fuzz` mà không cần cài AFL++ hay libFuzzer ngoài.

```zig
// build.zig.zon — Định dạng chuẩn Zig 0.14 / 0.15 (2026)
.{
    .name = .kv_engine,
    .version = "0.4.2",
    .fingerprint = 0x8f3a1c2d4e5b6a79,
    .minimum_zig_version = "0.14.0",
    .dependencies = .{
        .libxev = .{
            .url = "https://github.com/mitchellh/libxev/archive/refs/heads/main.tar.gz",
            .hash = "1220a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e",
        },
    },
    .paths = .{
        "build.zig",
        "build.zig.zon",
        "src",
    },
}
```

```zig
// build.zig — Đồ thị Build DAG chuẩn Zig 0.14+ (b.createModule & root_module)
const std = @import("std");

pub fn build(b: *std.Build) void {
    const target = b.standardTargetOptions(.{});
    const optimize = b.standardOptimizeOption(.{});

    // Khai báo module lõi dùng chung cho cả thư viện, nhị phân và bộ kiểm thử
    const core_mod = b.createModule(.{
        .root_source_file = b.path("src/root.zig"),
        .target = target,
        .optimize = optimize,
    });

    // Nạp phụ thuộc đã ghim từ build.zig.zon
    if (b.lazyDependency("libxev", .{ .target = target, .optimize = optimize })) |xev_dep| {
        core_mod.addImport("xev", xev_dep.module("xev"));
    }

    const exe = b.addExecutable(.{
        .name = "kv-server",
        .root_module = b.createModule(.{
            .root_source_file = b.path("src/main.zig"),
            .target = target,
            .optimize = optimize,
            .imports = &.{.{ .name = "kv_core", .module = core_mod }},
        }),
    });
    // Có thể biên dịch chéo kèm mã C cục bộ bằng zig cc tích hợp sẵn
    exe.addCSourceFile(.{ .file = b.path("csrc/crc_hw.c"), .flags = &.{"-O3", "-std=c11"} });
    exe.linkLibC();
    b.installArtifact(exe);

    // Bước kiểm thử đơn vị và fuzzing tích hợp
    const unit_tests = b.addTest(.{ .root_module = core_mod });
    const run_tests = b.addRunArtifact(unit_tests);
    b.step("test", "Chay kiem thu don vi va phat hien ro ri bo nho").dependOn(&run_tests.step);
}
```

## 4. `zig cc` và Biên dịch Chéo Kín (Hermetic Cross-Compilation)

Một trong những di sản kỹ thuật giá trị nhất của chuỗi công cụ Zig — thậm chí được các dự án viết bằng C, Go (`CGO_ENABLED=1 CC="zig cc"`) và Rust (`cargo-zigbuild`) sử dụng rộng rãi — là khả năng **biên dịch chéo kín không cần Docker hay sysroot ngoài**.

Bằng một lệnh duy nhất `zig build -Dtarget=aarch64-linux-musl -Doptimize=ReleaseSafe` hoặc `zig build -Dtarget=x86_64-linux-gnu.2.28`, Zig tự động:
1. Giải nén các tệp tiêu đề chuẩn (headers) và bộ khởi động (CRT) đã nén gọn sẵn trong bản phân phối Zig cho **musl**, **glibc** (cho phép ghim chính xác phiên bản ký hiệu tối thiểu như `glibc 2.28` nhờ cơ chế *symbol versioning stub* tự sinh thư viện động giả lập để liên kết!), **mingw-w64** và **WASI**.
2. Biên dịch các tệp `.c`/`.cpp` bằng frontend Clang nhúng sẵn trong `zig cc`, đồng thời áp dụng bộ nhớ đệm nội dung mức tệp (`.zig-cache`) và mặc định bật **UBSan nhẹ** trong chế độ Debug cho mã C.
3. Liên kết tệp thực thi hoàn chỉnh cho Linux ELF, macOS Mach-O, Windows PE/COFF hoặc WebAssembly ngay từ bất kỳ hệ điều hành chủ nào (Windows, Linux hay macOS).

:::modern2026 Chuẩn hóa Toolchain, `build.zig.zon`, API Module & Lộ trình Dịch chuyển `@cImport` (2024–2026) | status=evolved
So với tài liệu tham chiếu cũ giai đoạn Zig 0.10–0.12 (như `learnxinyminutes` vẫn dùng `ArrayList.initAllocated`, `@enumToInt`, `std.heap.arena_allocator` viết thường và `b.addExecutable` nhận thẳng `root_source_file`), chuỗi công cụ Zig giai đoạn **0.13 → 0.14 → 0.15 (2025–2026)** đã trải qua các bước nâng cấp mang tính cấu trúc:

1. **Hợp nhất `root_module` trong `build.zig` (Zig 0.14+)**: Các hàm `addExecutable`, `addTest`, `addLibrary` chuyển sang nhận một đối tượng `root_module: *std.Build.Module` thống nhất thay vì truyền rời rạc `root_source_file`/`target`/`optimize`, đồng thời cho phép đồ thị hóa rạch ròi mọi quan hệ import giữa các module.
2. **Bảo mật Phụ thuộc & Fuzzing Bản địa**: `build.zig.zon` bổ sung trường `.fingerprint` chống chiếm đoạt không gian tên và `.name` kiểu enum literal (`.pkg_name`); `std.testing.fuzz` tích hợp thẳng máy chủ fuzzing đo độ phủ vào `zig build test --fuzz`.
3. **Nâng cấp Bộ nhớ đệm & Bộ liên kết Tăng dần (`-fincremental`)**: Thay vì phải gọi lại toàn bộ LLVM cho mỗi thay đổi nhỏ một dòng, Zig 0.15 bật mặc định backend x86-64 tự chủ (self-hosted) cho chế độ `Debug` trên Linux/macOS kèm bộ liên kết tăng dần nội tại, rút thời gian biên dịch lại từ nhiều giây xuống mức vài chục mili-giây.
4. **Dịch chuyển `@cImport` sang Bước Build (`addTranslateC`)**: Nhằm tách rời hoàn toàn Clang khỏi frontend cốt lõi của trình biên dịch Zig, lộ trình 2025–2026 khuyến nghị dịch header C thông qua bước tường minh `b.addTranslateC(...)` trong `build.zig` thay vì nhúng `@cImport` tùy tiện rải rác trong tệp `.zig`.
:::
