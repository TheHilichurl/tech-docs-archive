# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Mojo được thiết kế bởi Modular như một ngôn ngữ lập trình hệ thống có bề mặt cú pháp tương thích tinh thần với Python, nhưng phía sau lớp cú pháp quen thuộc đó là hệ kiểu tĩnh nghiêm ngặt, ngữ nghĩa giá trị (value semantics) không có Garbage Collector (GC) và khả năng sinh mã trực tiếp qua hạ tầng MLIR. Thay vì đánh đổi giữa tốc độ phát triển của Python và hiệu năng sát phần cứng của C++/CUDA, Mojo chia tách rành mạch hai tầng lập trình: tầng động linh hoạt (`def`) và tầng hệ thống tĩnh có kiểm soát (`fn`). Chương này giải phẫu trực diện toàn bộ cú pháp cốt lõi của Mojo thế hệ 24.x–25.x ở mật độ kỹ thuật cao, bỏ qua mọi diễn giải nhập môn thừa thãi.

## 1. Biến, Bất biến và Hằng số Biên dịch (`var`, `alias`)

Khác với Python — nơi mọi tên biến thực chất là nhãn tham chiếu trỏ tới đối tượng cấp phát trên heap — Mojo tách biệt rõ rệt giữa trạng thái runtime và giá trị compile-time. Từ Mojo 24.1 trở đi, từ khóa `let` đã bị loại bỏ hoàn toàn nhằm giảm nhiễu cú pháp và thống nhất mô hình bất biến vào tham số hàm (`read`/`borrowed`) cùng hằng số biên dịch (`alias`).

- **`var`**: Khai báo biến có lưu trữ runtime trên stack (trừ khi kiểu dữ liệu tự quản lý bộ đệm heap như `List` hoặc `String`). Trong hàm `fn`, bắt buộc phải khai báo bằng `var`; trong hàm `def`, có thể gán ngầm như Python nhưng vẫn khuyến nghị khai báo rõ kiểu để tránh rơi vào kiểu động.
- **`alias`**: Định nghĩa hằng số thời điểm biên dịch (compile-time constant) hoặc bí danh kiểu (type alias). Giá trị của `alias` được trình biên dịch đánh giá hoàn toàn trong pha tối ưu hóa tham số (parameterization phase) của KGEN/MLIR và nhúng thẳng vào mã máy (immediate operand) mà không chiếm một byte nào trên stack hay bộ nhớ tĩnh `.rodata` nếu không cần địa chỉ.

```mojo
alias SIMD_WIDTH = 8
alias FloatVec = SIMD[DType.float32, SIMD_WIDTH]
alias CACHE_LINE_BYTES: Int = 64

fn compute_scale(factor: Float32) -> FloatVec:
    var base = FloatVec(1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0)
    var scaled = base * factor
    # Alias cục bộ được gấp hằng (constant-folded) ngay khi biên dịch
    alias bias = Float32(0.5)
    return scaled + bias
```

Một điểm đặc thù quan trọng là các hằng số số học không gắn kiểu (`IntLiteral`, `FloatLiteral`, `StringLiteral`) có độ chính xác tùy ý tại thời điểm biên dịch và chỉ thực hiện ép kiểu ngầm (materialization) sang `Int`, `Float64`, hoặc `SIMD` khi được gán cho biến runtime. Nhờ đó, biểu thức `alias BIG = 1 << 100` hợp lệ hoàn toàn tại compile-time và có thể tham gia tính toán meta-programming trước khi sinh mã máy.

## 2. Hệ kiểu Tĩnh, `SIMD` gốc và Chuỗi/Slice không cấp phát thừa

Mojo không xây dựng các kiểu nguyên thủy (`Int`, `Float32`, `Bool`) bằng mã cứng bên trong trình biên dịch như C hay Rust. Toàn bộ thư viện chuẩn định nghĩa chúng bằng `struct` bao bọc trực tiếp các kiểu MLIR cấp thấp. Kiểu số nguyên mặc định `Int` có độ rộng bằng kích thước từ máy (word-sized signed integer, 64-bit trên x86-64/ARM64), tương đương `isize` trong Rust hoặc `intptr_t` trong C.

Mọi kiểu số học độ rộng cố định thực chất đều là bí danh của kiểu vector phần cứng `SIMD[dtype: DType, size: Int]` với `size = 1`:

- `Int8` là `Scalar[DType.int8]`, hay `SIMD[DType.int8, 1]`.
- `UInt64` là `SIMD[DType.uint64, 1]`.
- `Float16`, `BFloat16`, `Float32`, `Float64`, thậm chí `Float8_e4m3fn` (phục vụ suy luận LLM lượng tử hóa FP8) đều là các trường hợp đặc biệt của `SIMD` thông qua enum `DType`.

Với chuỗi và lát cắt bộ nhớ (slice), Mojo 25.x phân tách rõ ba biểu diễn nhằm loại bỏ chi phí cấp phát heap không cần thiết:

1. **`String`**: Chuỗi sở hữu bộ nhớ (owned), hỗ trợ UTF-8 và tối ưu hóa chuỗi ngắn (Small String Optimization — SSO, lưu inline tới 23 byte ngay trong 24 byte của struct mà không gọi `malloc`).
2. **`StringSlice[origin]`**: Lát cắt bất biến hoặc khả biến mượn trực tiếp từ một `String`, `StaticString` (hằng chuỗi trong `.rodata`) hoặc bộ đệm byte mà không sao chép dữ liệu, mang theo thẻ nguồn gốc `Origin` để kiểm tra vòng đời tại thời điểm biên dịch.
3. **`Span[T, origin]`**: Tương đương `std::span<T>` của C++20 hay `&[T]` của Rust, biểu diễn một vùng nhớ liên tiếp `(ptr, len)` không sở hữu bộ nhớ, cho phép cắt lát (slicing) với chi phí O(1).

```mojo
from memory import Span

fn count_ascii_prefix(text: StringSlice, limit: Int) -> Int:
    var bytes: Span[UInt8, text.origin] = text.as_bytes()
    var n = min(len(bytes), limit)
    var count: Int = 0
    for i in range(n):
        if bytes[i] < 128:
            count += 1
    return count

fn inspect_slices():
    var owned_msg = String("Mojo MLIR Engine")   # SSO inline nếu <= 23 bytes
    var static_tag: StaticString = "v25.2"       # Không cấp phát heap, trỏ .rodata
    var view = owned_msg[0:4]                    # Trả về StringSlice zero-copy
    print(view, static_tag, count_ascii_prefix(owned_msg, 10))
```

## 3. Collection Chuẩn: `List`, `Dict`, `Set`, `InlineArray` và `Tuple`

Hệ thống cấu trúc dữ liệu trong module `collections` của Mojo tuân thủ ngữ nghĩa giá trị chặt chẽ: mọi phần tử lưu trữ trong container được đặt liên tiếp theo giá trị (by-value, không bọc hộp `PyObject*`), giúp tối ưu hóa tính cục bộ bộ nhớ đệm (cache locality).

- **`List[T]`**: Mảng động liên tiếp trên heap (tương đương `std::vector<T>` hay `Vec<T>`). Phiên bản 24.x/25.x yêu cầu `T` triển khai trait `Copyable & Movable` (trước đây gom chung là `CollectionElement`).
- **`InlineArray[T, size]`**: Mảng kích thước cố định cấp phát hoàn toàn trên stack (tương đương `std::array<T, N>` hay `[T; N]` của Rust), tránh tuyệt đối cấp phát heap trong các vòng lặp nóng (hot loops) hoặc GPU kernels.
- **`Dict[K, V]`**: Bảng băm mở (open-addressing compact hash table lấy cảm hứng từ CPython 3.6+ `dict` bảo toàn thứ tự chèn), yêu cầu khóa `K` thỏa mãn `KeyElement` (`Hashable & EqualityComparable & Copyable & Movable`).
- **`Set[T]`**: Tập hợp băm xây dựng trên cùng kiến trúc bảng chỉ mục gọn nhẹ như `Dict`.
- **`Tuple[*Ts]`**: Bộ dữ liệu dị kiểu (heterogeneous tuple) có kích thước xác định tại compile-time, triển khai bằng variadic packs trong MLIR, bố trí trực tiếp trên thanh ghi hoặc stack.
- **`Optional[T]` & `Variant[*Ts]`**: Kiểu sum-type an toàn thay thế cho giá trị `None` mơ hồ của Python; `Variant` là tagged union trên stack tương đương `std::variant` của C++.

```mojo
from collections import Dict, InlineArray, List, Optional
from utils import Variant

alias ConfigValue = Variant[Int, Float64, String]

fn process_collections() raises:
    var weights = List[Float32](0.25, 0.50, 0.75)
    weights.append(1.0)

    # Mảng kích thước tĩnh trên stack, không cấp phát heap
    var lut = InlineArray[Int32, 4](10, 20, 30, 40)

    var hyperparams = Dict[String, ConfigValue]()
    hyperparams["batch_size"] = ConfigValue(32)
    hyperparams["lr"] = ConfigValue(0.001)

    var maybe_lr: Optional[ConfigValue] = hyperparams.get("lr")
    if maybe_lr:
        ref val = maybe_lr.value()
        if val.isa[Float64]():
            print("Learning rate:", val[Float64], "LUT[2]:", lut[2])
```

## 4. Luồng Điều khiển, Vòng lặp và Phân nhánh Thời điểm Biên dịch

Mojo giữ nguyên cú pháp thụt lề (indentation-based blocks) của Python với `if/elif/else`, `while`, `for ... in ...`, `break`, `continue`, cùng biểu thức điều kiện nội tuyến `a if cond else b`. Tuy nhiên, ở cấp độ compiler, Mojo tạo ra bước nhảy vọt bằng bộ chỉ thị `@parameter`:

- **`@parameter if cond:`**: Phân nhánh hoàn toàn tại compile-time (tương đương `if constexpr` trong C++17). Nhánh không được chọn thậm chí không cần hợp lệ về mặt sinh mã cho kiểu cụ thể đó (nhưng vẫn được kiểm tra cú pháp), giúp chuyên biệt hóa kernel theo `DType` hoặc kiến trúc CPU mà không tốn một lệnh rẽ nhánh (`jmp`/`br`) nào lúc chạy.
- **`@parameter for i in range(N):`**: Tự động mở vòng lặp (compile-time loop unrolling) với biến lặp `i` là hằng số compile-time, cho phép dùng `i` làm tham số kiểu hoặc chỉ số truy cập `Tuple` dị kiểu.
- **Pattern Matching**: Khác với Python 3.10+ (`match/case`), tính đến Mojo 25.x ngôn ngữ chưa hỗ trợ cú pháp `match` cấu trúc hoàn chỉnh (structural pattern matching). Việc giải gói sum-type (`Variant`, `Optional`) hiện dựa vào bộ kiểm tra kiểu `.isa[T]()` / `.unsafe_take[T]()` hoặc `if/elif` kết hợp kiểm tra bool tường minh.

:::concept Phân tách `def` và `fn`: Hai hợp đồng ngữ nghĩa trên cùng một trình biên dịch
Mặc dù cả `def` và `fn` đều được biên dịch thành cùng một biểu diễn trung gian MLIR và có thể gọi chéo lẫn nhau mà không tốn chi phí cầu nối, chúng đại diện cho hai hợp đồng an toàn khác nhau dành cho trình biên dịch:

- **`fn`** là hợp đồng hệ thống nghiêm ngặt: mọi tham số và giá trị trả về phải khai báo kiểu tường minh; biến cục bộ phải khai báo bằng `var`; tham số mặc định có quy ước `read` (mượn bất biến, không sao chép); hàm mặc định **không** được phép ném ngoại lệ trừ khi gắn hậu tố `raises`.
- **`def`** là hợp đồng tương thích Python: cho phép bỏ qua chú thích kiểu (khi đó kiểu có thể được suy diễn hoặc rơi về kiểu động), tự động mang thuộc tính `raises` ngầm, và trong các bản Mojo 24.x mặc định nhận đối số theo giá trị có thể gán lại bên trong thân hàm (tương đương bản sao cục bộ khi sửa đổi). Từ Mojo 25.x, ranh giới giữa `def` và `fn` đang được hợp nhất dần: `def` giữ tính công thái học cao cho code ứng dụng và script, trong khi `fn` vẫn là chuẩn mực bắt buộc cho thư viện chuẩn, kernel tính toán và mã đòi hỏi bảo chứng không cấp phát, không ngoại lệ.
:::

## 5. Hàm, Closure, Tham số hóa Biên dịch và Trait (Generics)

Điểm khiến Mojo tách biệt hoàn toàn với Python và tiệm cận Rust/C++ nằm ở cơ chế hàm hai danh sách tham số: ngoặc vuông `[...]` cho **tham số thời điểm biên dịch (compile-time parameters)** và ngoặc tròn `(...)` cho **đối số thời điểm chạy (runtime arguments)**.

Mọi hàm generic trong Mojo thực chất là một hàm có tham số kiểu trong ngoặc vuông, bị ràng buộc bởi các `trait` (hợp đồng hành vi tương tự `trait` của Rust hay `concept` của C++20). Quá trình chuyên biệt hóa diễn ra bằng cơ chế đơn hình hóa (monomorphization) kết hợp đánh giá hằng số trực tiếp trong tầng MLIR.

Về closure (hàm lồng nhau bắt biến môi trường), Mojo phân biệt hai loại rõ rệt:
1. **Runtime closure (`fn(...) capturing -> ...`)**: Bắt biến từ ngữ cảnh bao ngoài theo tham chiếu hoặc giá trị khi chạy.
2. **Compile-time parameter closure (`fn(...) capturing -> ...` truyền qua `[func: ...]`)**: Truyền trực tiếp hàm vào danh sách tham số `[...]` của hàm bậc cao (như `vectorize`, `parallelize`). Trình biên dịch nội tuyến hóa (inline) hoàn toàn thân closure vào vòng lặp mục tiêu, loại bỏ 100% chi phí gọi gián tiếp qua con trỏ hàm (indirect call overhead).

```mojo
trait Reducible(Copyable, Movable):
    fn zero() -> Self: ...
    fn combine(self, other: Self) -> Self: ...

fn fold_slice[
    T: Reducible,
    unroll_factor: Int = 4,
](data: Span[T]) -> T:
    var acc = T.zero()
    var n = len(data)
    var i = 0
    # Mở vòng lặp thủ công có kiểm soát kết hợp hằng số biên dịch
    while i + unroll_factor <= n:
        @parameter
        for k in range(unroll_factor):
            acc = acc.combine(data[i + k])
        i += unroll_factor
    while i < n:
        acc = acc.combine(data[i])
        i += 1
    return acc^

fn apply_transform[
    func: fn (Float32) capturing -> Float32
](mut buf: List[Float32]):
    for i in range(len(buf)):
        buf[i] = func(buf[i])

fn demo_closure():
    var gain: Float32 = 2.5
    var data = List[Float32](1.0, 2.0, 3.0)

    @parameter
    fn scale_fn(x: Float32) -> Float32:
        return x * gain + 1.0

    # scale_fn được nội tuyến tuyệt đối vào vòng lặp bên trong apply_transform
    apply_transform[scale_fn](data)
```

Nhìn tổng thể, cú pháp cốt lõi của Mojo không phải là "Python có thêm kiểu tĩnh" theo kiểu Cython hay Mypyc. Nó là một ngôn ngữ hệ thống hiện đại mang diện mạo cú pháp Python nhưng sở hữu kỷ luật kiểu tĩnh, tham số hóa compile-time hạng nhất và mô hình ngữ nghĩa giá trị làm nền móng cho mọi tối ưu hóa phần cứng ở các chương tiếp theo.
