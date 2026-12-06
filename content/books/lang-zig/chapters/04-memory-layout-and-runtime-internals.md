# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Zig không sở hữu máy ảo (VM), không có trình thu gom rác (Tracing GC), không có bộ đếm tham chiếu tự động (ARC), và cũng không cài đặt bộ kiểm tra mượn (Borrow Checker) như Rust. Mọi cấu trúc ngôn ngữ trong Zig đều được **biên dịch trước (AOT)** trực tiếp xuống mã máy gốc với mô hình quản lý bộ nhớ **thủ công có kỷ luật (disciplined manual memory management)** và gần như **không tồn tại tầng runtime ẩn** (ngoài hàm khởi động `_start` tối thiểu gọi `main` và thiết lập TLS). Chương này giải phẫu chính xác cách từng kiểu dữ liệu và lời gọi cú pháp của Zig ánh xạ xuống byte bộ nhớ, thanh ghi CPU, ABI và đường ống biên dịch Stage 2.

## 1. Bố cục Stack vs Heap & Cơ chế Truyền Tham số

Mọi biến cục bộ (`const`/`var`) trong Zig đều mặc định nằm trên **ngăn xếp (stack)** hoặc được tối ưu hóa trực tiếp vào **thanh ghi CPU**; không có khái niệm "escape analysis đẩy ngầm lên heap" như Go hay boxing ẩn như Java/C#. Một vùng nhớ chỉ được cấp phát trên **heap** khi mã nguồn gọi tường minh phương thức trên một thực thể `Allocator` (`alloc`, `create`, `realloc`, `dupe`).

Hai cơ chế biên dịch quan trọng ảnh hưởng trực tiếp tới bố cục stack:
- **Result Location Semantics (RLS)**: Khi khởi tạo một struct lớn (ví dụ 4 KiB) hoặc trả về một struct từ hàm, địa chỉ ô nhớ đích (result pointer) được truyền ngầm vào biểu thức khởi tạo để ghi thẳng dữ liệu vào khung stack của bên gọi, loại bỏ `memcpy` trung gian tương tự Guaranteed Copy Elision (NRVO) nhưng áp dụng đồng nhất ở mức ngôn ngữ.
- **Parameter Reference Optimization (PRO)**: Vì mọi tham số hàm trong Zig đều bất biến ở tầng cú pháp, trình biên dịch tự do quyết định truyền kiểu lớn qua thanh ghi hay truyền ngầm con trỏ bất biến `*const T` tùy theo quy ước gọi (calling convention) của kiến trúc đích. Tuy nhiên, PRO từng gây ra lỗi alias tinh vi nếu bên gọi truyền đồng thời một tham số theo giá trị và một con trỏ khả biến `*T` trỏ tới cùng đối tượng — Zig 0.13–0.15 tiếp tục tinh chỉnh phân tích alias để thu hẹp tối đa các trường hợp góc này.

## 2. Giải phẫu Byte Layout: Struct Thường vs `extern` vs `packed`, Slice, Optional & Error Union

Cách Zig sắp xếp các trường trong bộ nhớ phụ thuộc tuyệt đối vào từ khóa bổ nghĩa của cấu trúc:

1. **Struct mặc định (`struct`)**: **Không đảm bảo thứ tự trường**. Trình biên dịch tự động sắp xếp lại các trường theo thứ tự giảm dần của căn chỉnh (alignment) để giảm tối đa khoảng đệm (padding). Ví dụ `struct { a: u8, b: u64, c: u8 }` trong C chiếm 24 byte (do 7 + 7 byte đệm), nhưng trong Zig thường được gom lại thành `[b: 8B][a: 1B][c: 1B][pad: 6B]` = **16 byte**.
2. **Struct ABI C (`extern struct`)**: Giữ nguyên chính xác thứ tự khai báo trường và quy tắc chèn padding theo đặc tả ABI nền tảng (System V AMD64, AAPCS64, Windows x64), bắt buộc phải dùng khi trao đổi dữ liệu qua FFI hoặc ánh xạ header tệp/mạng cố định theo byte.
3. **Struct nén bit (`packed struct(BackingInt)`)**: Không có bất kỳ bit đệm nào. Toàn bộ struct được biểu diễn như một số nguyên không dấu kích thước bằng tổng số bit các trường (có thể là `u12`, `u24`, `u40`...). Các trường được xếp liên tiếp từ **bit có trọng số thấp nhất (LSB)** trên mọi kiến trúc, giúp việc `@bitCast` sang số nguyên hoàn toàn độc lập với thứ tự byte (endianness) của trường bit. Con trỏ tới một trường nằm lệch biên byte mang kiểu đặc biệt chứa cả độ lệch bit và kích thước vật chủ: `*align(1:bit_offset:host_size) T`.
4. **Slice (`[]T`), Optional (`?T`) & Error Union (`E!T`)**:
   - **Slice `[]T`**: Là một **con trỏ béo (fat pointer)** gồm đúng 2 từ máy trên kiến trúc 64-bit (16 byte): `ptr: [*]T` (8 byte) + `len: usize` (8 byte).
   - **Optional `?*T`**: Áp dụng tối ưu hóa con trỏ rỗng (Null Pointer Optimization — NPO): địa chỉ `0x0` biểu diễn `null`, kích thước chỉ đúng **8 byte** (bằng `*T`), trừ khi con trỏ có gắn bổ nghĩa `allowzero` (`?*allowzero T`), khi đó cần thêm 1 byte cờ nâng tổng kích thước (sau padding) lên 16 byte. Với kiểu nguyên thủy như `?u32`, bố cục gồm `{ payload: u32, is_null: bool }` + padding = 8 byte.
   - **Error Union `E!T`**: Là struct gồm thẻ lỗi `u16` (0 = thành công, $\ge 1$ = mã lỗi toàn cục) và payload `T`. Riêng `E!void` tối ưu hóa chỉ tốn đúng **2 byte** (`u16`).

```zig
const std = @import("std");

const ZigAutoStruct = struct { a: u8, b: u64, c: u8 };
const CAbiStruct = extern struct { a: u8, b: u64, c: u8 };
const PacketFlags = packed struct(u16) {
    version: u3,
    ihl: u4,
    dscp: u6,
    ecn: u2,
    reserved: u1,
};

pub fn inspectLayouts() void {
    // @sizeOf, @alignOf, @offsetOf và @bitOffsetOf đều đánh giá tại comptime
    std.debug.print("ZigAutoStruct: size={d}, align={d}\n", .{ @sizeOf(ZigAutoStruct), @alignOf(ZigAutoStruct) }); // 16, 8
    std.debug.print("CAbiStruct:    size={d}, align={d}\n", .{ @sizeOf(CAbiStruct), @alignOf(CAbiStruct) });       // 24, 8
    std.debug.print("PacketFlags:   size={d}, bitSize={d}\n", .{ @sizeOf(PacketFlags), @bitSizeOf(PacketFlags) }); // 2, 16
    std.debug.print("Slice []u8:    size={d}\n", .{@sizeOf([]u8)});                                                // 16
    std.debug.print("?*u32 vs ?u32: {d} vs {d}\n", .{ @sizeOf(?*u32), @sizeOf(?u32) });                            // 8 vs 8
    std.debug.print("Allocator:     size={d}\n", .{@sizeOf(std.mem.Allocator)});                                   // 16
}
```

## 3. Nội tại VTable của `std.mem.Allocator` & Giao diện Xâm lấn (`@fieldParentPtr`)

Để hiểu rõ chi phí runtime của đa hình động trong Zig, hãy giải phẫu trực tiếp `std.mem.Allocator` (chuẩn Zig 0.14–0.15). Một đối tượng `Allocator` có kích thước đúng **16 byte** (2 con trỏ trên 64-bit) — là một cặp `{ ptr: *anyopaque, vtable: *const VTable }` đi kèm bảng 4 hàm ảo tĩnh:

- `alloc(ctx, len, alignment, ret_addr) ?[*]u8`: Cấp phát khối nhớ mới theo `std.mem.Alignment` (từ Zig 0.14 là một enum biểu diễn $\log_2(\text{align})$ gọn chỉ 1 byte).
- `resize(ctx, memory, alignment, new_len, ret_addr) bool`: Thử thay đổi kích thước **tại chỗ (in-place)** mà không di chuyển địa chỉ.
- `remap(ctx, memory, alignment, new_len, ret_addr) ?[*]u8` **(mới từ Zig 0.14)**: Cho phép bộ cấp phát mở rộng **hoặc di dời không cần sao chép** (ví dụ tận dụng syscall `mremap` của nhân Linux trên các vùng nhớ lớn) trong một bước duy nhất trước khi buộc bên gọi phải fallback sang `alloc` + `memcpy` + `free`.
- `free(ctx, memory, alignment, ret_addr) void`: Giải phóng vùng nhớ (nhận đầy đủ kích thước và căn chỉnh ban đầu để bộ cấp phát kiểu slab/arena không bắt buộc phải lưu header metadata trước mỗi allocation như `malloc` của C!).

```zig
const std = @import("std");

// Minh họa cài đặt Allocator tùy biến (CountingAllocator) bọc quanh VTable chuẩn 0.14+
pub const CountingAllocator = struct {
    child: std.mem.Allocator,
    bytes_allocated: usize = 0,
    alloc_calls: usize = 0,

    pub fn allocator(self: *CountingAllocator) std.mem.Allocator {
        return .{
            .ptr = self,
            .vtable = &.{
                .alloc = allocImpl,
                .resize = resizeImpl,
                .remap = remapImpl,
                .free = freeImpl,
            },
        };
    }

    fn allocImpl(ctx: *anyopaque, len: usize, alignment: std.mem.Alignment, ret_addr: usize) ?[*]u8 {
        const self: *CountingAllocator = @ptrCast(@alignCast(ctx));
        const res = self.child.rawAlloc(len, alignment, ret_addr) orelse return null;
        self.bytes_allocated += len;
        self.alloc_calls += 1;
        return res;
    }

    fn resizeImpl(ctx: *anyopaque, mem: []u8, alignment: std.mem.Alignment, new_len: usize, ret_addr: usize) bool {
        const self: *CountingAllocator = @ptrCast(@alignCast(ctx));
        return self.child.rawResize(mem, alignment, new_len, ret_addr);
    }

    fn remapImpl(ctx: *anyopaque, mem: []u8, alignment: std.mem.Alignment, new_len: usize, ret_addr: usize) ?[*]u8 {
        const self: *CountingAllocator = @ptrCast(@alignCast(ctx));
        return self.child.rawRemap(mem, alignment, new_len, ret_addr);
    }

    fn freeImpl(ctx: *anyopaque, mem: []u8, alignment: std.mem.Alignment, ret_addr: usize) void {
        const self: *CountingAllocator = @ptrCast(@alignCast(ctx));
        self.child.rawFree(mem, alignment, ret_addr);
    }
};
```

:::concept Sơ đồ Byte Layout trên Kiến trúc 64-bit & Đường ống Biên dịch Zig Stage 2 (AOT)
Dưới đây là ánh xạ chính xác từng byte của các cấu trúc nền tảng trong Zig trên mục tiêu 64-bit little-endian (System V AMD64 / ARM64) và toàn bộ chuỗi biến đổi từ mã nguồn đến mã máy gốc của trình biên dịch Stage 2 tự chủ:

```text
[1] Bố cục Byte: Struct Thường vs extern struct vs packed struct(u16)
---------------------------------------------------------------------------
extern struct { a: u8, b: u64, c: u8 }  -->  24 bytes (bắt buộc đúng ABI C)
Offset:  0    1..7       8..15          16   17..23
       +----+----------+--------------+----+----------+
       | a  | pad (7B) |   b (u64)    | c  | pad (7B) |
       +----+----------+--------------+----+----------+

struct { a: u8, b: u64, c: u8 }         -->  16 bytes (Zig tự sắp xếp lại)
Offset:  0..7           8    9    10..15
       +--------------+----+----+----------+
       |   b (u64)    | a  | c  | pad (6B) |
       +--------------+----+----+----------+

packed struct(u16) { ver: u3, ihl: u4, dscp: u6, ecn: u2, res: u1 } --> 2 bytes
Bit:    15   14..13   12..7     6..3    2..0   (LSB = bit 0, 0 bit đệm)
       +---+--------+--------+-------+-------+
       |res|  ecn   |  dscp  |  ihl  |  ver  |
       +---+--------+--------+-------+-------+

[2] Con trỏ Béo (Fat Pointers): Slice []T & std.mem.Allocator (16 bytes)
---------------------------------------------------------------------------
Slice []u8 (16B):                  std.mem.Allocator (16B):
+----------------+--------------+  +----------------+---------------------+
| ptr: [*]u8 (8B)| len: usize   |  | ptr: *anyopaque| vtable: *const VT   |
+----------------+--------------+  +----------------+---------------------+
       |                                  |                    |
       v                                  v                    v
  [ b0 | b1 | ... | b_{len-1} ]     [State của GPA/       [.rodata static]
  (kiểm tra idx < len ở Debug)       Arena/FBA trên stack]  +- alloc
                                                            +- resize
                                                            +- remap (0.14+)
                                                            +- free

[3] Đường ống Biên dịch AOT Stage 2 (Data-Oriented Architecture)
---------------------------------------------------------------------------
.zig Source
   |  (Tokenizer + Parser)
   v
AST (SoA - std.zig.Ast: mảng song song tags/tokens/nodes, tối ưu L1 cache)
   |  (AstGen: không cần kiểm tra kiểu, chạy song song theo từng tệp)
   v
ZIR (Zig IR - untyped, được lưu cache theo tệp, giữ ngữ nghĩa biểu thức)
   |  (Sema + Comptime Interpreter: phân tích lười từng hàm/kiểu, InternPool)
   v
AIR (Analyzed IR - typed hoàn toàn, mỗi hàm độc lập, sẵn sàng tối ưu)
   |  (Liveness Analysis -> Codegen Dispatch)
   +---> [ReleaseFast/Safe/Small]: LLVM IR ---> LLVM Optimizer ---> Machine Code
   +---> [Debug x86_64 0.15+ / Wasm / C]: Self-Hosted Backend ---> Incremental Linker
```

Kiến trúc dữ liệu hướng bộ nhớ đệm (Data-Oriented Design) là bí mật đằng sau tốc độ phân tích của trình biên dịch Zig Stage 2: thay vì cấp phát hàng triệu nút cây AST bằng con trỏ rải rác trên heap như Clang hay rustc, Zig lưu trữ AST, ZIR và bảng `InternPool` dưới dạng các mảng phẳng chỉ mục 32-bit (Structure-of-Arrays). Điều này giúp giảm mạnh áp lực bộ nhớ (thường thấp hơn 3–5 lần so với bản Stage 1 viết bằng C++ trước đây) và mở đường cho liên kết tăng dần tại chỗ (in-place binary patching) khi sửa từng hàm riêng lẻ.
:::

## 4. Bốn Chế độ Tối ưu hóa & Cái giá của Rào chắn An toàn (Safety Checks)

Zig tách rạch ròi khái niệm "an toàn tại thời điểm chạy" với "tối ưu hóa tốc độ" thông qua bốn chế độ biên dịch:

| Chế độ Build | Kiểm tra An toàn Runtime | Tối ưu hóa Mã máy | Kịch bản Ứng dụng |
| :--- | :--- | :--- | :--- |
| `Debug` | **Bật toàn bộ** (tràn số, vượt biên slice, tag union, null `.?`, căn chỉnh con trỏ, Error Return Trace) | Tắt (nhanh biên dịch; backend x86-64 tự chủ mặc định từ 0.15) | Phát triển hàng ngày, gỡ lỗi, `zig test` |
| `ReleaseSafe` | **Bật toàn bộ** (biến UB thành trap/panic tất định) | Bật tối ưu hóa mạnh (tương đương `-O2`/`-O3` có giữ kiểm tra biên) | Dịch vụ mạng tiếp nhận đầu vào không tin cậy, phần mềm trọng yếu bảo mật |
| `ReleaseFast` | **Tắt toàn bộ** (mọi nhánh `unreachable` và kiểm tra biên trở thành giả định UB cho LLVM tối ưu) | Tối đa tốc độ (LLVM `-O3`) | Nhân xử lý đồ họa, game loop, HPC, thuật toán đã chứng minh/fuzz kỹ |
| `ReleaseSmall` | **Tắt toàn bộ** | Tối ưu hóa kích thước nhị phân (`-Os`/`-Oz`, bỏ bảng gỡ lỗi) | Vi điều khiển Flash hạn hẹp, WebAssembly (`.wasm`), bootloader |

Ngoài ra, lập trình viên có thể bật/tắt cục bộ rào chắn an toàn ngay trong một khối mã hẹp bằng `@setRuntimeSafety(true/false)` — ví dụ tắt kiểm tra biên riêng bên trong một vòng lặp xử lý ảnh nóng của bản build `ReleaseSafe` sau khi đã kiểm tra điều kiện biên một lần duy nhất ở đầu vòng lặp.
