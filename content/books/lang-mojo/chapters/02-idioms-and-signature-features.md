# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu Chương 1 cho thấy lớp vỏ cú pháp quen thuộc của Mojo, thì Chương 2 mở ra toàn bộ những cơ chế tạo nên bản sắc độc nhất của ngôn ngữ này: mô hình struct theo giá trị không có lớp kế thừa động, hệ thống sở hữu & mượn tài nguyên (Ownership & Borrowing) lấy cảm hứng từ Rust nhưng kết hợp hủy sớm ASAP (As-Soon-As-Possible destruction), lập trình tham số hóa biên dịch gắn liền với autotuning phần cứng, và khả năng viết thẳng MLIR ngay trong mã nguồn người dùng.

## 1. Value Structs: `@value` / `@fieldwise_init` và `@register_passable`

Mojo cố ý không cung cấp hệ thống `class` hướng đối tượng với bảng hàm ảo kế thừa động mặc định như Python hay Java (mọi nhu cầu tương tác class động đều được ủy thác sang CPython interop). Đơn vị trừu tượng hóa trung tâm của Mojo là **`struct`** với bố cục bộ nhớ tĩnh hoàn toàn biết trước lúc biên dịch.

Một `struct` trong Mojo kiểm soát vòng đời đầy đủ thông qua bốn phương thức dunder nền tảng:
- `__init__(out self, ...)`: Khởi tạo tại chỗ (in-place construction) ngay tại vùng nhớ đích, tránh sao chép trung gian.
- `__copyinit__(out self, existing: Self)`: Khởi tạo sao chép sâu/nông tường minh (tương đương copy constructor của C++).
- `__moveinit__(out self, deinit existing: Self)`: Khởi tạo di chuyển quyền sở hữu (move constructor), đánh dấu đối tượng nguồn đã bị tiêu thụ.
- `__del__(deinit self)`: Hàm hủy tài nguyên được chèn tự động bởi trình biên dịch.

Để tránh viết mã lặp (boilerplate), Mojo 24.x phổ biến decorator `@value`, tự động sinh `__init__`, `__copyinit__`, và `__moveinit__`. Tuy nhiên, trong quá trình chuẩn hóa lên Mojo 25.x, Modular nhận thấy `@value` ẩn giấu chi phí sao chép ngầm (implicit copy) gây bẫy hiệu năng khi struct nắm giữ mảng lớn trên heap. Do đó, `@value` dần được thay thế bằng `@fieldwise_init` kết hợp khai báo trait tường minh (`Copyable`, `Movable`, `ImplicitlyCopyable`).

Bên cạnh đó, decorator **`@register_passable`** và **`@register_passable("trivial")`** là vũ khí tối ưu ABI đặc trưng:
- **`@register_passable("trivial")`**: Cam kết kiểu dữ liệu có thể truyền trực tiếp qua thanh ghi CPU (register-only ABI thay vì truyền qua con trỏ stack ẩn), không cần logic tùy chỉnh cho `__copyinit__`, `__moveinit__` hay `__del__` (tương đương `trivially copyable` trong C++ nhưng ép buộc cấp ABI). Các kiểu cốt lõi như `Int`, `SIMD`, `UnsafePointer` đều dùng thuộc tính này.
- **`@register_passable`**: Cho phép truyền qua thanh ghi nhưng vẫn giữ quyền định nghĩa `__copyinit__` hoặc `__del__` tùy chỉnh (ví dụ handle tài nguyên nhẹ).

```mojo
@register_passable("trivial")
struct Vec2f(Copyable, Movable, ImplicitlyCopyable):
    var x: Float32
    var y: Float32

    fn __init__(out self, x: Float32, y: Float32):
        self.x = x
        self.y = y

    fn dot(self, other: Self) -> Float32:
        return self.x * other.x + self.y * other.y

@fieldwise_init
struct OwnedBuffer(Movable):
    # Chỉ Movable, KHÔNG Copyable: ngăn cấm sao chép bộ đệm tốn kém ngoài ý muốn
    var ptr: UnsafePointer[Float32]
    var size: Int

    fn __del__(deinit self):
        if self.ptr:
            self.ptr.free()
```

## 2. Hệ thống Ownership, Borrowing và Hủy sớm ASAP

Mojo kế thừa mô hình quyền sở hữu (ownership) không dùng GC của Rust nhưng thiết kế lại quy ước truyền đối số theo hướng trực giác hơn và loại bỏ nhu cầu viết các ký hiệu mượn (`&`, `&mut`) dày đặc tại vị trí gọi hàm (call site).

Các quy ước đối số (argument conventions) cốt lõi — kèm theo sự chuyển dịch cú pháp từ Mojo 24.x sang 25.x:
- **`read` (trước 24.6 gọi là `borrowed`)**: Mặc định trong hàm `fn`. Mượn bất biến không tốn chi phí sao chép; hàm không được sửa đổi giá trị hay chiếm quyền sở hữu. Với kiểu `@register_passable("trivial")`, trình biên dịch tự tối ưu truyền qua thanh ghi (pass-by-value in registers) vì rẻ hơn truyền địa chỉ.
- **`mut` (trước 24.6 gọi là `inout`)**: Mượn khả biến độc quyền. Mọi thay đổi trên tham số phản ánh trực tiếp ra biến của bên gọi mà không cấp phát mới.
- **`var` (trước 24.6 gọi là `owned`)**: Hàm yêu cầu quyền sở hữu trọn vẹn đối số. Bên gọi có thể chuyển giao quyền sở hữu không sao chép bằng toán tử chuyển dịch **`^`** (transfer sigil, ví dụ `consume(buf^)`). Nếu không có `^`, trình biên dịch sẽ tự động tạo bản sao (nếu kiểu đó là `ImplicitlyCopyable`) hoặc báo lỗi biên dịch (nếu chỉ `Movable`).
- **`out` và `deinit`**: Dùng riêng trong hàm khởi tạo (`__init__`) để nhận vùng nhớ chưa khởi tạo, và trong hàm hủy/di chuyển (`__del__`, `__moveinit__`) để tiêu thụ hoàn toàn giá trị.

:::concept ASAP Destruction vs C++ RAII: Sự khác biệt sống còn về thời điểm hủy
Trong C++ và Rust, biến cục bộ được hủy theo thứ tự ngược lại khi thoát khỏi khối lệnh bao quanh (end-of-scope destruction). Mojo áp dụng **ASAP Destruction (As-Soon-As-Possible)**: trình biên dịch phân tích đồ thị dòng dữ liệu (liveness analysis) và chèn lệnh gọi `__del__` ngay **sau lần sử dụng cuối cùng (last use)** của biến, trước cả khi khối lệnh kết thúc.

Hệ quả kỹ thuật cực kỳ sâu sắc:
1. **Giải phóng bộ nhớ VRAM/RAM tức thì**: Trong một pipeline xử lý tensor lớn (`t1 = matmul(a, b); t2 = softmax(t1); t3 = linear(t2)`), bộ nhớ của `a`, `b` và `t1` có thể được giải phóng ngay khi không còn câu lệnh nào phía sau đọc tới chúng, cắt giảm đỉnh tiêu thụ bộ nhớ (peak memory footprint) tới 30–50% mà lập trình viên không cần chèn các khối `{ ... }` nhân tạo hay `drop(t1)` thủ công như trong Rust.
2. **Bẫy với Lock Guards và con trỏ thô**: Vì ASAP hủy ngay sau lần dùng cuối, một guard kiểu `var lock = mutex.acquire()` nếu không được tham chiếu lại về cuối hàm sẽ bị trình biên dịch hủy **ngay dòng kế tiếp**, giải phóng khóa sớm hơn dự kiến! Mojo giải quyết bằng cách yêu cầu sử dụng khối `with` (context manager) hoặc giữ tham chiếu tường minh (`_ = lock^` ở cuối phạm vi bảo vệ).
:::

```mojo
from memory import UnsafePointer

fn scale_inplace(mut data: List[Float32], read factor: Float32):
    for i in range(len(data)):
        data[i] *= factor

fn take_ownership(var buf: OwnedBuffer) -> Int:
    var n = buf.size
    # ASAP: buf không còn được dùng sau dòng này -> __del__ có thể chạy ngay tại đây
    return n

fn ownership_lifecycle():
    var buf = OwnedBuffer(UnsafePointer[Float32].alloc(1024), 1024)
    # Toán tử ^ chuyển quyền sở hữu (zero-copy move); buf trở thành uninitialized
    var count = take_ownership(buf^)
    # Dùng buf ở đây sẽ bị trình biên dịch từ chối ngay tại compile-time
    print("Consumed elements:", count)
```

Để theo dõi tính hợp lệ của tham chiếu mượn (tương đương lifetime `'a` trong Rust), Mojo 25.x giới thiệu kiểu **`Origin[mut: Bool]`** (thay thế cho `Lifetime` thời 24.x). Khi một hàm trả về `ref [a, b] T` hoặc một struct như `Pointer[T, origin]` giữ tham chiếu tới dữ liệu khác, `Origin` gắn chặt nguồn gốc vùng nhớ vào kiểu dữ liệu, cho phép bộ phân tích tuổi thọ (lifetime checker) của trình biên dịch ngăn chặn lỗi dangling pointer và alias khả biến ngay từ pha biên dịch.

## 3. Lập trình Tham số hóa Biên dịch, Traits và Autotuning

Trong các ngôn ngữ hệ thống truyền thống, meta-programming (C++ Templates, Rust Proc Macros) tách biệt hoàn toàn với ngôn ngữ chính, gây ra thông báo lỗi khó đọc hoặc chi phí biên dịch nặng nề. Mojo biến chính ngôn ngữ cốt lõi thành động cơ meta-programming thông qua **Compile-time Evaluation trên KGEN**.

Mọi hàm `fn` thuần túy (pure, không gọi syscall hay FFI runtime) đều có thể chạy trực tiếp tại thời điểm biên dịch để sinh hằng số, tính kích thước tile bộ nhớ đệm (L1/L2 cache tile size), hoặc chọn chiến lược vector hóa. Cơ chế `trait` trong Mojo hỗ trợ kiểm tra kiểu tường minh (type-checked generics giống Rust/Swift, không phải duck-typing muộn kiểu C++ template) — lỗi thiếu phương thức được phát hiện ngay tại định nghĩa hàm generic thay vì lúc khởi tạo kiểu cụ thể.

Đặc sản độc bản của Mojo trong bài toán tối ưu AI/HPC là **Autotuning tích hợp trong ngôn ngữ** (`autotune` / module `search` & `benchmark`): lập trình viên khai báo không gian cấu hình các tham số biên dịch (ví dụ kích thước tile `BM`, `BN`, `BK`, hệ số unroll), trình biên dịch tự sinh nhiều biến thể kernel, đo đạc trực tiếp trên phần cứng đích và chọn phương án nhanh nhất mà không cần viết script Python/CMake sinh mã bên ngoài như TVM hay Halide.

```mojo
from algorithm import vectorize
from sys.info import simdwidthof

fn saxpy_vectorized[dtype: DType](
    a: Scalar[dtype],
    x: UnsafePointer[Scalar[dtype]],
    y: UnsafePointer[Scalar[dtype]],
    n: Int,
):
    # Tự động truy vấn độ rộng thanh ghi SIMD tối ưu cho CPU đích (AVX-512, NEON...)
    alias simd_width = simdwidthof[dtype]()

    @parameter
    fn compute_chunk[width: Int](idx: Int):
        var vx = x.load[width=width](idx)
        var vy = y.load[width=width](idx)
        # Fused Multiply-Add (FMA) phát thẳng xuống lệnh phần cứng vfmadd213ps
        y.store[width=width](idx, vx.fma(a, vy))

    # vectorize tự động xử lý phần thân theo simd_width và phần dư (tail) theo lũy thừa 2
    vectorize[compute_chunk, simd_width](n)
```

## 4. Cửa hậu MLIR Trực tiếp: `__mlir_type`, `__mlir_op`, `__mlir_attr`

Đây là đặc tính không tồn tại ở bất kỳ ngôn ngữ phổ thông nào khác (C++, Rust, Zig đều ẩn IR phía sau compiler intrinsics đóng cứng): Mojo cho phép mã nguồn thư viện chuẩn — và cả lập trình viên hệ thống — thao tác trực tiếp với hệ sinh thái **MLIR (Multi-Level Intermediate Representation)** ngay trong mã nguồn Mojo.

Bằng ba nguyên thủy nội tại:
- **`__mlir_type`**: Nhập trực tiếp một kiểu dữ liệu từ bất kỳ MLIR dialect nào (như `!pop.scalar<f32>`, `!pop.simd<4, f32>`, `!kgen.pointer<...>` hoặc kiểu của dialect `index`, `llvm`, `nvvm`).
- **`__mlir_op`**: Phát trực tiếp một lệnh MLIR kèm danh sách thuộc tính (attributes) và kiểu kết quả.
- **`__mlir_attr`**: Khai báo thuộc tính hằng MLIR (ví dụ cờ fast-math, ngữ nghĩa so sánh, alignment).

```mojo
@register_passable("trivial")
struct RawInt32:
    var value: __mlir_type.`!pop.scalar<si32>`

    fn __init__(out self, val: __mlir_type.`!pop.scalar<si32>`):
        self.value = val

    fn __add__(self, rhs: Self) -> Self:
        # Phát trực tiếp lệnh cộng của POP dialect, không qua lớp trung gian nào
        return Self(
            __mlir_op.`pop.add`(self.value, rhs.value)
        )
```

Nhờ cơ chế này, **toàn bộ kiểu cơ sở của Mojo (`Int`, `Bool`, `SIMD`, `UnsafePointer`) đều được viết 100% bằng chính Mojo** trong thư viện chuẩn mã nguồn mở mà không cần hack vào mã nguồn C++ của trình biên dịch. Khi một kiến trúc phần cứng mới xuất hiện (ví dụ lệnh ma trận FP8 trên NVIDIA Blackwell hay NPU nội bộ có MLIR dialect riêng), kỹ sư có thể phơi bày lệnh phần cứng mới ngay ở tầng thư viện mà không phải chờ nâng cấp frontend của ngôn ngữ.
