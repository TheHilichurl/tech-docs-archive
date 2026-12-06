# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để hiểu vì sao một đoạn mã Mojo có bề ngoài giống Python lại có thể đạt hiệu năng ngang ngửa C++/CUDA viết tay — thậm chí vượt qua khi tự động khai thác thanh ghi vector — ta phải lần ngược từ cú pháp xuống thẳng bố cục từng byte trên bộ nhớ và chuỗi biến đổi trung gian bên trong trình biên dịch. Chương này bóc tách cách Mojo đặt dữ liệu trên Stack so với Heap, cấu trúc nội tại của `String` và `List`, quy ước gọi ABI ở cấp thanh ghi, và đường ống biên dịch đa tầng MLIR (KGEN → POP → LLVM/PTX/AMDGCN).

## 1. Stack vs Heap, Bố cục Bộ nhớ (Memory Layout) và Alignment

Trong CPython, ngay cả một số nguyên nhỏ `x = 42` cũng là một con trỏ 8 byte trỏ tới `PyLongObject` (ít nhất 28 byte trên heap gồm `ob_refcnt`, `ob_type`, `ob_size`, và mảng digit). Mojo xóa bỏ hoàn toàn khái niệm "mọi thứ đều là đối tượng có header trên heap".

Mọi `struct` trong Mojo tuân theo nguyên tắc **Zero-Overhead Value Layout**:
- Không có object header, không có bộ đếm tham chiếu (reference count), không có con trỏ bảng hàm ảo (`vptr`) ẩn.
- Các trường (fields) được sắp xếp liên tiếp theo thứ tự khai báo với quy tắc căn lề tự nhiên (natural alignment) tuân theo mô hình dữ liệu đích (DataLayout của LLVM/MLIR), tương đương `struct` trong C.
- Kích thước của `Int` là đúng 8 byte trên kiến trúc 64-bit; kích thước của `SIMD[DType.float32, 8]` là đúng 32 byte căn lề 32 byte (phù hợp trực tiếp lệnh tải vector `vmovaps` của AVX2/AVX-512).

```text
So sánh bố cục bộ nhớ: CPython Object vs Mojo Value Struct

[CPython: list[float] 3 phần tử — rải rác trên Heap, 4 lần nhảy con trỏ]
Stack: [ptr] ──> PyListObject (heap, 56B) ──> [PyObject*, PyObject*, PyObject*]
                                                  │          │          │
                                                  v          v          v
                                              PyFloat(24B) PyFloat(24B) PyFloat(24B)

[Mojo: List[Float64] 3 phần tử — contiguous value array, 1 vùng nhớ liên tiếp]
Stack (24 bytes):
+------------------+------------------+------------------+
| data: *Float64   | len: Int (8B)    | capacity: Int(8B)|
+------------------+------------------+------------------+
         │
         v
Heap (aligned 64B cache-line friendly):
+--------------+--------------+--------------+
| 1.0 (8B)     | 2.0 (8B)     | 3.0 (8B)     |
+--------------+--------------+--------------+

[Mojo: String (24 bytes trên Stack — hỗ trợ Small String Optimization / SSO)]
Chế độ Inline (len <= 23 bytes, bit cao của byte cuối = 0):
+---------------------------------------------------+------------+
| 23 bytes UTF-8 dữ liệu lưu thẳng trên Stack       | flags/len  |
+---------------------------------------------------+------------+

Chế độ Heap (len > 23 bytes, bit cao của byte cuối = 1):
+------------------+------------------+--------------------------+
| ptr: *UInt8 (8B) | len: Int (8B)    | capacity + inline_flag   |
+------------------+------------------+--------------------------+
```

Nhờ cấu trúc **Small String Optimization (SSO)** 24 byte trên stack ở Mojo 25.x, mọi chuỗi ngắn dưới hoặc bằng 23 byte (tên cột JSON, tên tensor, khóa bảng băm ngắn) không hề kích hoạt lời gọi `malloc`/`free`, giữ áp lực bộ nhớ đệm L1 ở mức tối thiểu. Với `Span[T, origin]` và `StringSlice[origin]`, bố cục chỉ gồm đúng một **fat pointer 16 byte** (`ptr: UnsafePointer[T]`, `len: Int`) truyền gọn trong 2 thanh ghi CPU (`rdi`/`rsi` trên System V x86-64 hoặc `x0`/`x1` trên ARM64).

## 2. Generics, Không có Vtable Mặc định và Quy ước ABI Thanh ghi

Một câu hỏi cốt lõi khi so sánh Mojo với Rust hoặc Go: *Trait trong Mojo có sinh ra vtable và dynamic dispatch không?*

Câu trả lời là **không mặc định**. Khi bạn viết `fn process[T: Writable](x: T)`, Mojo áp dụng **monomorphization hoàn toàn tại thời điểm biên dịch**: trình biên dịch nhân bản và chuyên biệt hóa hàm `process` cho từng kiểu cụ thể `T` được gọi. Không tồn tại vtable, không có fat pointer `(data_ptr, vtable_ptr)` như `&dyn Trait` của Rust hay `interface{}` của Go, nên trình biên dịch có thể nội tuyến (inline) xuyên ranh giới trait và thực hiện vector hóa toàn cục. (Nếu thực sự cần đa hình runtime, lập trình viên dùng `Variant[*Ts]` — tagged union kích thước tĩnh trên stack — hoặc tự xây dựng bảng con trỏ hàm tường minh).

Ở tầng ABI hàm gọi nội bộ (Mojo-to-Mojo ABI), Mojo phân tách thành hai chế độ truyền giá trị:
1. **Memory-only types (struct thường)**: Truyền theo địa chỉ (`read` → con trỏ hằng ẩn trên stack, `mut` → con trỏ khả biến, `out` → con trỏ vùng nhớ đích chưa khởi tạo do caller cấp phát để hỗ trợ Guaranteed Return Value Optimization / RVO tuyệt đối).
2. **Register-passable types (`@register_passable` / `@register_passable("trivial")`)**: Giá trị được nạp thẳng vào thanh ghi đa năng hoặc thanh ghi vector (`xmm`/`ymm`/`zmm` trên x86-64, `v0`–`v31` trên ARM64). Khi trả về `SIMD[DType.float32, 16]` trên CPU AVX-512, toàn bộ 64 byte nằm trọn trong một thanh ghi `zmm0` duy nhất, không chạm tới RAM hay stack frame.

```mojo
from sys.info import sizeof, alignof

@register_passable("trivial")
struct PackedHeader:
    var magic: UInt32      # offset 0..3
    var flags: UInt16      # offset 4..5
    var version: UInt16    # offset 6..7
    var payload_len: Int64 # offset 8..15

fn inspect_abi_layout():
    # Tất cả sizeof/alignof được giải quyết hoàn toàn tại compile-time
    alias sz = sizeof[PackedHeader]()        # 16 bytes
    alias al = alignof[PackedHeader]()       # 8 bytes
    alias vec_sz = sizeof[SIMD[DType.float32, 8]]() # 32 bytes
    print("PackedHeader:", sz, "bytes, align:", al, "| Vec8f:", vec_sz)
```

## 3. Đường ống Biên dịch MLIR: Từ Mã nguồn tới AVX-512, NEON và PTX/AMDGCN

Khác với Rust (`rustc` → HIR → MIR → LLVM IR) hay Clang (`C++` → Clang AST → LLVM IR), Mojo không hề đi qua một định dạng IR duy nhất trước LLVM. Toàn bộ trình biên dịch Mojo được xây dựng trên kiến trúc **MLIR (Multi-Level Intermediate Representation)** — dự án hạ tầng trình biên dịch thế hệ mới cũng do chính Chris Lattner đồng sáng lập.

Lý do sống còn khiến LLVM IR truyền thống thất bại trong bài toán tăng tốc AI là nó hạ bậc quá sớm xuống lệnh vô hướng/vector phẳng, đánh mất ngữ nghĩa vòng lặp đa chiều, phân khối bộ nhớ (tiling), phân cấp bộ nhớ GPU (shared memory / warp / tensor cores) và các tham số biên dịch. Mojo giải quyết bài toán này bằng một đường ống hạ bậc phân tầng (Progressive Lowering Pipeline):

```text
Mã nguồn Mojo (.mojo)
       │
       ▼ [Parser & Semantic Analysis]
   Mojo AST  ──(Parametric Evaluation / Type Checking)──►  KGEN Dialect (MLIR)
                                                            │  • Param folding, Traits
                                                            │  • ASAP Lifetime Insertion
                                                            │  • Comptime Interpreter
                                                            ▼
                                                       POP Dialect (MLIR)
                                                            │  • Hardware-agnostic SIMD
                                                            │  • Loop Tiling & Fusion
                                                            │  • Layout / Tensor ops
                                                            ▼
                      ┌─────────────────────────────────────┴──────────────────────────────────┐
                      ▼ [CPU Target Pipeline]                                                  ▼ [GPU Target Pipeline]
              LLVM Dialect (MLIR)                                                      GPU / NVVM / ROCDL Dialects
                      │  • Vectorize → AVX-512 / AVX2 / NEON                                   │  • Warp shuffle, MMA / WGMMA
                      │  • Loop unrolling & FMA fusion                                         │  • Shared memory bank opt
                      ▼                                                                        ▼
            LLVM Backend Optimizer                                                     NVPTX / AMDGPU LLVM Backend
                      │                                                                        │
          ┌───────────┴───────────┐                                                            ▼
          ▼                       ▼                                                  Cubin / PTX / HSACO Kernel
   AOT Native Binary       LLVM ORC JIT                                              (Nhúng vào binary hoặc tải động)
   (ELF / Mach-O)          (`mojo run`)
```

:::concept Vai trò của tầng KGEN và POP Dialect trong nội tại Mojo
Hai dialect MLIR độc quyền cốt lõi làm nên sức mạnh của trình biên dịch Mojo là **KGEN** (Kernel Generator) và **POP** (Portable Operations):
- **KGEN Dialect** chịu trách nhiệm cho tầng ngôn ngữ cấp cao: biểu diễn các hàm tham số hóa (`kgen.param`), gói tuple dị kiểu (`kgen.pack`), các giá trị hằng biên dịch chưa hiện thực hóa, và đặc biệt là **bộ phân tích vòng đời (Lifetime & ASAP Destruction pass)**. Trước khi rời khỏi KGEN, trình biên dịch đã chèn chính xác lệnh gọi `__del__` tại điểm sử dụng cuối cùng của mọi đối tượng sở hữu và đánh giá xong toàn bộ các nhánh `@parameter if` / `@parameter for`.
- **POP Dialect** là lớp trừu tượng phần cứng khả chuyển: biểu diễn các kiểu vô hướng (`!pop.scalar`), vector (`!pop.simd`), phép toán FMA, nạp/ghi căn lề và phép toán bit mà chưa khóa cứng vào x86 hay ARM hay GPU. Chỉ khi hạ xuống tầng thấp nhất, `POP` mới ánh xạ xuống `llvm` dialect (CPU), `nvvm` dialect (NVIDIA CUDA PTX), hoặc `rocdl` dialect (AMD ROCm GCN/CDNA). Chính thiết kế hai tầng này cho phép một hàm `SIMD` viết duy nhất một lần trong Mojo chạy được trên cả CPU Apple Silicon, Intel Xeon AVX-512 lẫn GPU NVIDIA H100/B200.
:::

## 4. Quản lý Bộ nhớ Zero-GC, Bộ cấp phát và Chiến lược Không-Rò-Rỉ

Mojo hoàn toàn **không có Garbage Collector**, không có stop-the-world pause, và không có runtime nền theo dõi đồ thị tham chiếu (ngoại trừ phần tương tác với CPython qua `PythonObject` sẽ phân tích ở Chương 5). Mọi cấp phát bộ nhớ động được thực hiện tường minh qua `UnsafePointer[T].alloc(count)` (hoặc `aligned_alloc`), vốn hạ bậc xuống bộ cấp phát hệ thống (`malloc`/`aligned_alloc`/`posix_memalign`) hoặc bộ cấp phát tùy chỉnh của MAX Runtime (arena / caching allocator cho tensor VRAM).

Quy trình giải phóng bộ nhớ diễn ra theo mô hình xác định tuyệt đối (deterministic):
1. Khi trình biên dịch chạy pha phân tích dòng dữ liệu (liveness analysis) trên KGEN IR, nó tìm ra điểm sử dụng cuối cùng trên mọi nhánh điều khiển (kể cả nhánh ném lỗi `raises`).
2. Nếu biến đã được chuyển quyền sở hữu bằng `^` (move) ở một nhánh nhưng chưa move ở nhánh khác, trình biên dịch tự động chèn cờ trạng thái cục bộ (drop flag trên stack, tương tự Rust) để chỉ gọi `__del__` đúng một lần trên nhánh chưa di chuyển.
3. Trong nội bộ các hàm tính toán lõi, nhờ `@register_passable("trivial")` và `InlineArray`, phần lớn đối tượng không bao giờ chạm tới heap.

```mojo
from memory import UnsafePointer, memset_zero

fn manual_aligned_arena(num_floats: Int) -> Float32:
    # Cấp phát 64-byte aligned (khớp kích thước cache line & thanh ghi ZMM AVX-512)
    var buf = UnsafePointer[Float32].alloc(num_floats, alignment=64)
    memset_zero(buf, num_floats)

    for i in range(num_floats):
        buf[i] = Float32(i) * 0.5

    var total: Float32 = 0.0
    for i in range(num_floats):
        total += buf[i]

    # Với UnsafePointer trần (không bọc trong Owned struct), lập trình viên chịu trách nhiệm free
    buf.free()
    return total
```

Sự kết hợp giữa **Zero-Overhead Value Layout**, **ASAP Destruction xác định**, và **MLIR Progressive Lowering** biến Mojo thành một cỗ máy dịch mã đặc biệt: cùng một mã nguồn bậc cao có thể chạy tức thì qua LLVM ORC JIT khi phát triển (`mojo run`), hoặc đóng gói thành mã máy AOT tối ưu hóa sâu đến từng lệnh vector mà không mang theo gánh nặng runtime VM.
