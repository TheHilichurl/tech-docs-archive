# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Julia được thiết kế từ gốc cho bài toán "hai ngôn ngữ" (two-language problem): mang biểu đạt cô đọng như một ngôn ngữ động cấp cao (Python, MATLAB), nhưng có ngữ nghĩa hệ kiểu đủ chặt để trình biên dịch LLVM JIT chuyên biệt hóa mã máy ngang hàng C và Fortran. Khác với các ngôn ngữ hướng đối tượng truyền thống gắn phương thức vào lớp, toàn bộ cú pháp cốt lõi của Julia xoay quanh hai trụ cột: **mọi giá trị đều có kiểu cụ thể (concrete type)** tại runtime, và **mọi lời gọi hàm đều là đa phân phối (multiple dispatch)** trên bộ kiểu đối số. Chương này hệ thống hóa cú pháp nền tảng ở mật độ kỹ sư, tập trung vào ngữ nghĩa bộ nhớ, hệ kiểu tham số và các quy tắc suy diễn kiểu trực tiếp ảnh hưởng đến mã máy sinh ra.

## 1. Biến, Phạm vi (Scope) & Quy ước Bất biến

Trong Julia, biến chỉ là nhãn gán (binding) trỏ tới giá trị trong một khung phạm vi; bản thân biến không buộc phải khai báo kiểu tường minh ở tầng cú pháp, trừ khi đặt ràng buộc chuyển đổi kiểu `x::T = val` trong thân hàm hoặc khai báo trường `struct`. Quy ước quan trọng nhất liên quan đến hiệu năng là tính bất biến của binding toàn cục: một biến toàn cục không có từ khóa `const` có thể bị gán lại sang kiểu bất kỳ ở thời điểm khác, buộc trình biên dịch không thể giả định kiểu cố định của nó khi biên dịch hàm. Từ Julia 1.8 trở đi, có thể gán chú thích kiểu cố định cho biến toàn cục (`global_counter::Int = 0`) mà vẫn cho phép thay đổi giá trị.

Ngược lại, bên trong hàm (`function`, `let`, vòng lặp), phạm vi cục bộ (local scope) cho phép bộ phân tích luồng dữ liệu (SSA dataflow analysis) suy luận chính xác kiểu tại từng điểm chương trình. Một quy tắc đặt tên mang tính ngữ nghĩa mạnh trong cộng đồng Julia là hậu tố dấu chấm than `!` dành cho hàm sửa đổi đối số tại chỗ (mutating function), ví dụ `sort!(v)` thay đổi trực tiếp bộ đệm của `v`, còn `sort(v)` cấp phát mảng mới.

```julia
# Biến toàn cục bất biến binding (hoặc có kiểu cố định từ Julia 1.8+)
const GRAVITY::Float64 = 9.80665
const MAX_ITERS = 1_000_000
global_threshold::Float64 = 1e-6

# Hard scope vs Soft scope & khai báo kiểu cục bộ
function integrate_euler(v0::Float64, dt::Float64, steps::Int)
    v::Float64 = v0
    pos = 0.0                  # Suy diễn trực tiếp là Float64, nằm trên thanh ghi
    for k in 1:steps
        v -= GRAVITY * dt
        pos += v * dt
    end
    return (position = pos, velocity = v) # NamedTuple bất biến trên stack
end

# Toán tử số học & tràn số nguyên không kiểm tra (wrapping arithmetic)
a = Int64(10)^19               # Tràn âm (-8446744073709551616) như C/Fortran
b = widen(Int64(10))^19        # Int128 tránh tràn mà không cấp phát BigInt trên heap
q = 7 ÷ 2                      # Chia nguyên (div), cho 3; 7 / 2 luôn trả Float64 (3.5)
r = 2 // 3 + 1 // 6            # Rational{Int64} chính xác: 5//6
z = 3.0 + 4.0im                # ComplexF64 (tương đương Complex{Float64})
```

Lưu ý quyết định thiết kế có chủ đích ở tầng phần cứng: số nguyên gốc (`Int64`, `UInt64`, `Int32`) trong Julia **không tự động thăng hạng lên BigInt khi tràn** như Python. Tràn số nguyên tuân theo số học bù hai của CPU (modulo $2^N$) để mọi phép toán vòng lặp có thể hạ trực tiếp xuống một lệnh `add`/`imul` hoặc lệnh SIMD duy nhất mà không có nhánh rẽ kiểm tra tràn.

## 2. Hệ Kiểu Phân cấp, Tham số hóa & Tính Bất biến của Tham số

Hệ kiểu của Julia là hệ kiểu danh nghĩa (nominal), đơn kế thừa, tạo thành cây với gốc `Any` và đáy `Union{}` (kiểu rỗng không có giá trị nào thuộc về nó). Điểm tách biệt hoàn toàn Julia khỏi OOP cổ điển là quy tắc vàng: **chỉ kiểu trừu tượng (`abstract type`) mới có thể được kế thừa (`<:`), còn mọi kiểu cụ thể (`primitive type`, `struct`, `mutable struct`) đều là nút lá (final)**. Thiết kế này đảm bảo kích thước và bố cục bộ nhớ của một giá trị thuộc kiểu cụ thể luôn xác định tĩnh, cho phép lưu mảng `Vector{Point2D}` dưới dạng một vùng nhớ phẳng liên tiếp không cần con trỏ gián tiếp (boxing).

Mặc định, `struct` là **bất biến (immutable)**: các trường của nó không thể gán lại sau khi khởi tạo. Nhờ bất biến, trình biên dịch được tự do truyền giá trị theo thanh ghi hoặc sao chép trên stack nếu mọi trường của nó là kiểu `isbits` (không chứa con trỏ tham chiếu heap). Khi cần trạng thái thay đổi được hoặc định danh đối tượng cố định trên heap, ta dùng `mutable struct`; tuy nhiên từ Julia 1.8 có thể đánh dấu từng trường là `const` bên trong `mutable struct` để tối ưu truy cập đọc.

```julia
abstract type AbstractGeometry{T<:Real} end

# Struct bất biến, tham số hóa: layout phẳng trên stack nếu T là isbits (ví dụ Float64)
struct BoundingBox{T<:AbstractFloat} <: AbstractGeometry{T}
    xmin::T
    ymin::T
    xmax::T
    ymax::T
    # Inner constructor ép bất biến miền giá trị tại thời điểm khởi tạo
    function BoundingBox{T}(xmin::T, ymin::T, xmax::T, ymax::T) where {T<:AbstractFloat}
        xmin <= xmax && ymin <= ymax || throw(ArgumentError("Invalid box bounds"))
        return new{T}(xmin, ymin, xmax, ymax)
    end
end

# Outer constructor suy diễn tham số kiểu qua promotion
BoundingBox(x1::Real, y1::Real, x2::Real, y2::Real) =
    BoundingBox{float(promote_type(typeof(x1), typeof(y1), typeof(x2), typeof(y2)))}(
        float(x1), float(y1), float(x2), float(y2)
    )

# Kiểm chứng tính bất biến (invariance) của tham số kiểu
BoundingBox{Float64} <: AbstractGeometry{Float64}  # true
BoundingBox{Float64} <: AbstractGeometry{Real}     # false! (Invariant)
BoundingBox{Float64} <: AbstractGeometry{<:Real}   # true  (UnionAll existential)
Tuple{Int64, Float64} <: Tuple{Real, Real}         # true  (Tuple là kiểu duy nhất covariant)
```

:::concept Tại sao kiểu tham số trong Julia lại bất biến (Invariant) còn Tuple thì hiệp biến (Covariant)?
Nếu `Vector{Int64}` được coi là kiểu con của `Vector{Real}`, hàm nhận `v::Vector{Real}` có thể gọi `push!(v, 3.14)` làm phá vỡ tính toàn vẹn bộ nhớ của mảng `Int64` (vấn đề kinh điển của mảng hiệp biến trong Java). Hơn nữa, trong Julia, bố cục bộ nhớ của `Vector{Int64}` là dãy các số 64-bit liền kề không boxed, trong khi `Vector{Real}` là mảng con trỏ tới các hộp `jl_value_t*` trên heap — hai kiểu hoàn toàn khác nhau ở tầng ABI. Do đó mọi kiểu tham số đều **bất biến** (`Foo{Int} <: Foo{Real}` là `false`), buộc chữ ký hàm tổng quát phải viết `f(v::AbstractVector{<:Real})` hoặc `f(v::AbstractVector{T}) where {T<:Real}`. Ngược lại, `Tuple` luôn bất biến về dữ liệu và đại diện cho danh sách đối số khi phân phối hàm, nên `Tuple` được thiết kế **hiệp biến (covariant)** để `Tuple{Int64, Float64}` khớp mẫu với chữ ký `Tuple{Real, Real}` trong bảng phương thức (method table).
:::

## 3. Chuỗi UTF-8, Chỉ mục 1-Based & Bộ sưu tập Cốt lõi

Julia chọn quy ước **chỉ mục bắt đầu từ 1 (1-based indexing)** tương đồng với toán học, Fortran và MATLAB, đồng thời hỗ trợ mảng có chỉ mục tổng quát (`OffsetArrays.jl`) thông qua giao diện trừu tượng `eachindex(A)` và `axes(A)`. Kỹ sư viết mã tổng quát trong Julia không nên giả định chỉ mục chạy từ `1:length(A)` mà nên dùng `firstindex`, `lastindex`, hoặc `eachindex` để tương thích cả với mảng dịch chỉ mục và mảng đa chiều.

Chuỗi `String` trong Julia là dãy byte **UTF-8 bất biến** kết thúc bằng byte `0x00` ẩn (tương thích truyền thẳng sang C). Một điểm hay gây bẫy với lập trình viên từ Python: phép đánh chỉ mục `s[i]` truy cập theo **đơn vị mã byte (code unit index)** chứ không phải thứ tự ký tự Unicode, nhằm đảm bảo thao tác $O(1)$. Nếu `i` rơi vào giữa một ký tự đa byte (ví dụ `"λ"` chiếm 2 byte), `s[2]` sẽ ném `StringIndexError`. Do đó duyệt chuỗi luôn thực hiện qua vòng lặp `for c in s`, `nextind`, `prevind`, hoặc tạo lát cắt không sao chép `SubString` bằng `view`/`SubString`.

Về cấu trúc dữ liệu, `Vector{T}` (`Array{T, 1}`) và `Matrix{T}` (`Array{T, 2}`) là xương sống tính toán khoa học với thứ tự lưu trữ theo cột (column-major). Lưu ý thao tác cắt lát mặc định `A[:, j]` trong Julia **tạo bản sao mới trên heap**; muốn tham chiếu không sao chép (zero-copy slice) phải dùng `@view A[:, j]` hoặc bao khối bằng `@views`, trả về đối tượng `SubArray` gọn nhẹ trên stack.

```julia
# Chuỗi UTF-8 & lát cắt SubString không sao chép
s = "αβγ-delta"
idx = nextind(s, firstindex(s))   # Nhảy sang byte bắt đầu của 'β' (index = 3)
sub = SubString(s, idx, lastindex(s)) # Trỏ trực tiếp vào bộ đệm của s

# Collection cốt lõi: Array, Tuple, NamedTuple, Dict, Set
M = Float64[1.0 2.0 3.0; 4.0 5.0 6.0]  # Matrix 2x3 (column-major)
col_copy = M[:, 2]                     # Cấp phát Vector{Float64} mới
col_view = @view M[:, 2]               # SubArray zero-copy (trỏ thẳng vào cột 2 liên tiếp)

# Dict và cấu trúc lặp hiệu năng cao (tránh lookup lặp)
counts = Dict{Symbol, Int}()
sizehint!(counts, 1024)                # Cấp phát trước bảng băm tránh rehash
for tok in (:add, :mul, :add, :sub)
    counts[tok] = get(counts, tok, 0) + 1
end

# Array comprehension & generator không cấp phát trung gian
squares = [x^2 for x in 1:10 if isodd(x)]     # Cấp phát Vector{Int}
sum_sq  = sum(x^2 for x in 1:1_000_000)       # Generator lười biếng: 0 byte cấp phát mảng
```

## 4. Luồng Điều khiển, Biểu thức & Hàm Tham số hóa (Closures / Generics)

Trong Julia, hầu như mọi cấu trúc điều khiển (`if/elseif/else`, `begin ... end`, `let`, `try/catch`) đều là **biểu thức (expression)** trả về giá trị cuối cùng, ngoại trừ vòng lặp `for`/`while` trả về `nothing` (kiểu singleton `Nothing`). Đặc biệt, toán tử đoản mạch `cond && action()` và `cond || fallback()` được sử dụng rộng rãi làm cú pháp rẽ nhánh gọn (guard clause) tương tự Perl/Ruby, giúp giữ thân hàm phẳng.

Hàm trong Julia là công dân hạng nhất và sở hữu một đặc tính biên dịch cực kỳ quan trọng: **mỗi định nghĩa hàm thực chất tạo ra một kiểu singleton riêng biệt** (`typeof(sin)` là `typeof(sin)`, con của `Function`). Nhờ vậy, khi bạn truyền một hàm hoặc closure làm đối số cho hàm bậc cao như `map(f, arr)` hay `filter(pred, arr)`, trình biên dịch chuyên biệt hóa mã máy riêng cho từng kiểu hàm cụ thể đó và có thể **inline trực tiếp thân hàm `f` vào vòng lặp** mà hoàn toàn không tốn chi phí gọi gián tiếp qua con trỏ hàm (indirect call overhead).

```julia
# Hàm nhiều dòng, đối số mặc định, đối số từ khóa (sau dấu ;) & ràng buộc kiểu where
function solve_linear(
    A::AbstractMatrix{T},
    b::AbstractVector{T};
    tol::Float64 = 1e-9,
    maxiter::Int = 500
) where {T<:AbstractFloat}
    size(A, 1) == length(b) || throw(DimensionMismatch("Matrix/vector size mismatch"))
    x = zeros(T, size(A, 2))
    # ... vòng lặp hội tụ trả về kiểu ổn định Tuple{Vector{T}, Bool}
    return (x, true)
end

# Short-form function, cú pháp `do`-block (tương tự anonymous callback cuối cùng)
# và chú thích kiểu trả về (tự động chèn convert nếu cần)
norm_sq(x::T, y::T)::T where {T<:Real} = x*x + y*y

function with_buffer(fn::F, n::Int) where {F}
    buf = Vector{Float64}(undef, n)
    return fn(buf)
end

# Truyền tham số kiểu F thay vì fn::Function để ép compiler chuyên biệt hóa theo closure
res = with_buffer(1024) do buf
    fill!(buf, 1.0)
    sum(buf)
end
```

Chú ý tinh tế ở chữ ký `with_buffer(fn::F, n::Int) where {F}`: theo quy ước tối ưu biên dịch của Julia, đối số có chú thích trừu tượng `fn::Function` hoặc `T::Type` mặc định **không tự động chuyên biệt hóa** nếu không dùng biến kiểu `where {F}` (nhằm giảm thời gian biên dịch khi không cần thiết). Trong mã nhạy hiệu năng (hot path), viết `fn::F where {F}` ra tín hiệu rõ ràng cho trình biên dịch tạo phiên bản mã máy chuyên biệt và inline thân `do`-block.

Một bẫy kinh điển khác liên quan đến **closure capture**: nếu biến cục bộ bị closure bắt giữ và **bị gán lại giá trị** ở bất kỳ đâu trong hàm bao quanh, Julia hiện tại bọc biến đó vào một `Core.Box` trên heap để chia sẻ trạng thái giữa hàm ngoài và closure, gây mất ổn định kiểu hoặc suy giảm hiệu năng (vấn đề #15276 nổi tiếng). Cách phòng tránh chuẩn mực là bọc biến bất biến cục bộ bằng khối `let x = x ... end` trước khi tạo closure, hoặc đóng gói trạng thái vào một callable struct (functor) có trường định kiểu tường minh.
