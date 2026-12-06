# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu chỉ nhìn lướt cú pháp vòng lặp và mảng, Julia dễ bị nhầm là một biến thể chạy nhanh của Python hay MATLAB. Nhưng bản sắc thực sự tạo nên sức mạnh kết hợp giữa tính tổng quát (composability) và tốc độ ngang C lại nằm ở bốn cơ chế cốt lõi được dệt chặt vào chính ngữ nghĩa trình biên dịch: **Đa phân phối (Multiple Dispatch)** trên toàn bộ bộ kiểu đối số, **Hợp nhất vòng lặp Broadcast bằng dấu chấm (Dot-Broadcast Fusion)**, **Macro hợp vệ sinh kiểu Lisp (Homoiconic Hygienic Macros)**, và **Lập trình phân tầng (`@generated`) kết hợp cơ chế chẩn đoán biên dịch trực tiếp (`@code_warntype`, `@code_llvm`)**. Chương này giải phẫu cách từng cơ chế vận hành từ tầng cú pháp xuống tầng IR.

## 1. Đa phân phối (Multiple Dispatch) & Tính Tổ hợp Hệ sinh thái

Trong các ngôn ngữ hướng đối tượng đơn phân phối (single dispatch) như C++, Java hay Python, lời gọi `a.op(b)` chỉ chọn triển khai dựa trên kiểu runtime của đối số đầu tiên (`this`/`self`). Khi cần xử lý tương tác đối xứng giữa hai kiểu toán học khác nhau (như nhân ma trận thưa với ma trận đường chéo, hay cộng số thực với số đối ngẫu đạo hàm tự động `Dual`), lập trình viên phải xoay xở bằng mẫu thiết kế Visitor cồng kềnh hoặc phương thức dự phòng `__radd__`.

Julia đảo ngược hoàn toàn kiến trúc đó: **hàm là tập hợp các phương thức (methods)** được lập chỉ mục trong bảng phương thức theo toàn bộ bộ kiểu đối số `Tuple{T1, T2, ...}`. Tại điểm gọi `f(x, y)`, trình biên dịch chọn phương thức **cụ thể nhất (most specific)** khớp với cặp kiểu `(typeof(x), typeof(y))`. Hơn nữa, Julia hỗ trợ **phân phối chéo (diagonal dispatch)** như `f(x::T, y::T) where {T}` chỉ khớp khi hai đối số có cùng một kiểu cụ thể, và cơ chế **promotion system** chuẩn hóa cách ép kiểu tự động giữa các kiểu số hỗn hợp.

```julia
# Minh họa sức mạnh Multiple Dispatch: Số đối ngẫu (Dual Number) cho Forward-Mode AutoDiff
struct Dual{T<:Real} <: Real
    val::T    # Giá trị hàm f(x)
    der::T    # Đạo hàm f'(x)
end

# Quy tắc đại số & quy tắc dây chuyền được định nghĩa qua Multiple Dispatch
Base.:+(a::Dual, b::Dual) = Dual(a.val + b.val, a.der + b.der)
Base.:*(a::Dual, b::Dual) = Dual(a.val * b.val, a.val * b.der + a.der * b.val)
Base.sin(a::Dual)         = Dual(sin(a.val), cos(a.val) * a.der)

# Tích hợp liền mạch với hệ thống promotion của Base: kết hợp Dual với Float64/Int bất kỳ
Base.promote_rule(::Type{Dual{T}}, ::Type{S}) where {T<:Real, S<:Real} =
    Dual{promote_type(T, S)}
Base.convert(::Type{Dual{T}}, x::Real) where {T<:Real} = Dual(T(x), zero(T))
Base.convert(::Type{Dual{T}}, x::Dual) where {T<:Real} = Dual(T(x.val), T(x.der))

# Hàm khoa học viết hoàn toàn tổng quát, KHÔNG HỀ biết tới sự tồn tại của Dual
function newton_step(f, x)
    d = f(Dual(x, one(x)))          # Tính đồng thời f(x) và f'(x) trong 1 lần chạy!
    return x - d.val / d.der
end

# Gọi thực tế: LLVM JIT chuyên biệt hóa hàm với Dual{Float64} hoàn toàn trên thanh ghi!
poly(x) = x * x * x - 2.0 * x - 5.0
x1 = newton_step(poly, 2.0)         # => 2.1 (0 byte cấp phát heap)
```

Cơ chế này lý giải hiện tượng **"unreasonable effectiveness of multiple dispatch"** trong hệ sinh thái Julia: một gói giải phương trình vi phân (`DifferentialEquations.jl`) viết bằng toán tử tổng quát có thể nhận trực tiếp mảng chứa `Dual` (tính đạo hàm nhạy), `Measurement` (lan truyền sai số vật lý), `StaticArrays` (mảng kích thước cố định), hoặc `CuArray` (chạy trên GPU) mà các tác giả gói không cần viết bất kỳ mã tích hợp chéo nào với nhau.

Tuy nhiên, đa phân phối cũng kéo theo hai khái niệm kỹ thuật quan trọng:
1. **Method Ambiguity**: Khi hai phương thức `f(::Int, ::Real)` và `f(::Real, ::Int)` cùng tồn tại mà thiếu `f(::Int, ::Int)`, lời gọi `f(1, 2)` sẽ ném `MethodError` báo mơ hồ phân phối.
2. **Type Piracy**: Thói quen xấu khi gói C định nghĩa lại phương thức `f(::A, ::B)` trong khi cả hàm `f` lẫn các kiểu `A`, `B` đều không thuộc quyền sở hữu của gói C. Type piracy có thể làm âm thầm hỏng hành vi của các gói độc lập khác và gây ra làn sóng vô hiệu hóa mã đã biên dịch (method invalidation).

## 2. Hợp nhất Vòng lặp Broadcast (`.+`, `@.`) — Không Cấp phát Trung gian

Trong NumPy hoặc MATLAB, biểu thức vector hóa `y = sin(x) + 2 * cos(x) - x^2` cấp phát ít nhất 4–5 mảng tạm trên heap, liên tục đọc/ghi qua băng thông bộ nhớ RAM (memory-bandwidth bound). Trong Julia, cú pháp dấu chấm (dot syntax) không phải là toán tử nạp chồng riêng lẻ cho từng cặp hàm, mà là **cú pháp ngôn ngữ hạng nhất được hạ cấp (lowering) tại tầng parser** thành cây biểu thức lười biếng `Base.Broadcast.broadcasted`.

Khi gặp biểu thức có nhiều phép chấm lồng nhau như `out .= sin.(x) .+ 2.0 .* cos.(x) .- x .^ 2`, trình biên dịch Julia tự động **hợp nhất (fuse)** toàn bộ các phép toán thành **một vòng lặp duy nhất** đọc mỗi phần tử `x[i]` đúng một lần vào thanh ghi CPU, thực thi chuỗi phép tính và ghi thẳng kết quả vào `out[i]` với **0 byte cấp phát mảng tạm**. Macro `@.` tự động gắn dấu chấm lên mọi lời gọi hàm và toán tử trong biểu thức để tránh rối mắt.

```julia
# Cấp phát 0 byte trong hot loop nhờ dot-broadcast fusion + ghi tại chỗ (.=)
function update_field!(out::Vector{Float64}, x::Vector{Float64}, α::Float64)
    @. out = sin(x) + α * cos(x) - 0.5 * x^2
    return out
end

# Biểu thức trên được parser hạ cấp tương đương thành:
# Base.materialize!(
#     out,
#     Base.broadcasted(-,
#         Base.broadcasted(+,
#             Base.broadcasted(sin, x),
#             Base.broadcasted(*, α, Base.broadcasted(cos, x))
#         ),
#         Base.broadcasted(*, 0.5, Base.broadcasted(^, x, 2))
#     )
# )

# Tùy biến BroadcastStyle cho kiểu dữ liệu người dùng & hàm tự định nghĩa
sigmoid(z::T) where {T<:AbstractFloat} = inv(one(T) + exp(-z))

# Hàm người dùng tự viết CŨNG tự động hợp nhất vòng lặp với phép chấm!
function fused_layer!(y::Vector{Float64}, x::Vector{Float64}, b::Float64)
    y .= sigmoid.(2.0 .* x .+ b) # Một vòng lặp SIMD duy nhất, tự inline `sigmoid`
end
```

Điểm vượt trội so với C++ Expression Templates (như Eigen/Blaze) là tính tổng quát không cần mã khung: **bất kỳ hàm người dùng nào** (`sigmoid.`) hay kiểu mảng tùy chỉnh nào (`CuArray` trên GPU) đều tự động tham gia vào cây `Broadcasted` thông qua giao diện `Broadcast.BroadcastStyle`. Khi chạy trên GPU với `CUDA.jl`, toàn bộ biểu thức `@. out = sin(x) + α * cos(x)` được biên dịch thành **một GPU kernel duy nhất**, loại bỏ hoàn toàn chi phí khởi chạy nhiều kernel (kernel launch overhead) và truyền trung gian qua VRAM.

## 3. Tính Đồng hình (Homoiconicity) & Macro Hợp vệ sinh (Hygienic Macros)

Chịu ảnh hưởng trực tiếp từ Lisp/Scheme, mã nguồn Julia tự nó là một cấu trúc dữ liệu hạng nhất trong ngôn ngữ thông qua các kiểu `Symbol` và `Expr`. Khối `:(a + 2 * b)` tạo ra đối tượng `Expr(:call, :+, :a, Expr(:call, :*, 2, :b))` mà chương trình có thể duyệt, biến đổi và tổng hợp thành mã mới trước khi trình biên dịch bước vào giai đoạn suy diễn kiểu.

Macro trong Julia (`macro name(...) ... end`, gọi bằng `@name`) nhận vào các nút AST thô chưa được ước lượng và trả về AST mới. Mặc định, macro trong Julia **hợp vệ sinh (hygienic)**: mọi biến cục bộ tạo bên trong thân macro đều được tự động đổi tên bằng cơ chế tương đương `gensym` để không va chạm với biến cùng tên ở ngữ cảnh gọi, và mọi tham chiếu hàm toàn cục đều được phân giải trong module định nghĩa macro chứ không phải module gọi macro. Khi tác giả macro cố ý muốn truy cập biến của người gọi (hoặc đánh giá biểu thức đối số trong phạm vi người gọi), họ phải bọc biểu thức đó trong `esc(...)`.

```julia
# Macro hợp vệ sinh đo thời gian & số lần cấp phát, kết hợp kiểm tra biến người gọi
macro bench_once(label, expr)
    quote
        local t0 = time_ns()
        local alloc0 = Base.gc_bytes()
        local val = $(esc(expr))           # Đánh giá expr trong phạm vi người gọi
        local elapsed_us = (time_ns() - t0) / 1_000.0
        local bytes = Base.gc_bytes() - alloc0
        println($(esc(label)), ": ", round(elapsed_us; digits=2), " µs | ", bytes, " B")
        val
    end
end

# Staged programming: @generated function sinh AST chuyên biệt dựa trên KIỂU đối số
# Ví dụ: triển khai phép nhân chấm unroll tĩnh cho NTuple{N, T} bất kỳ
@generated function dot_unrolled(a::NTuple{N, T}, b::NTuple{N, T}) where {N, T}
    N == 0 && return :(zero($T))
    terms = [:(a[$i] * b[$i]) for i in 1:N]
    return Expr(:call, :+, terms...)       # Sinh ra: a[1]*b[1] + a[2]*b[2] + ...
end

# Kiểm tra mã AST sau khi mở rộng macro:
# @macroexpand @bench_once "dot" dot_unrolled((1.0, 2.0, 3.0), (4.0, 5.0, 6.0))
```

Cần phân biệt rạch ròi ranh giới giữa `macro` và `@generated function`:
- **`macro`** chạy ngay sau bước parse, **chỉ thấy cú pháp (AST)**, hoàn toàn không biết kiểu của biến `x`.
- **`@generated function`** chạy sau bước suy diễn kiểu của lời gọi, **nhận vào các đối tượng `Type`** (ví dụ `a` bên trong thân generator có giá trị là `NTuple{3, Float64}` chứ không phải dữ liệu runtime), và phải trả về một biểu thức thuần khiết (pure) không có hiệu ứng phụ lên trạng thái toàn cục để bảo đảm an toàn world-age và precompilation.

:::concept Tại sao hệ sinh thái Julia chuộng Macro cho DSL và tối ưu hóa cấp thấp?
Nhờ macro hoạt động trực tiếp trên AST đầy đủ ngữ pháp trước khi hạ cấp xuống LLVM, nhiều tính năng vốn phải khắc cứng vào trình biên dịch ở các ngôn ngữ khác lại trở thành thư viện thuần Julia. Ví dụ: `@inbounds` tắt kiểm tra biên mảng, `@simd` gắn metadata `llvm.loop.vectorize` cho LLVM, `@fastmath` bật cờ IEEE-754 nới lỏng (`fast` flags trong LLVM IR), `JuMP.jl` biến biểu thức toán học tự nhiên thành bài toán quy hoạch tuyến tính/lồi, còn `LoopVectorization.jl` (`@turbo`) viết lại hoàn toàn cấu trúc vòng lặp lồng nhau thành SIMD AVX-512 ngay trên AST. Tất cả giữ chi phí runtime bằng 0 vì toàn bộ công việc chuyển đổi hoàn tất ở thời điểm biên dịch.
:::

## 4. Chẩn đoán Chuyên biệt hóa & Bẫy Mất ổn định Kiểu (Type Instability)

Viết mã Julia hiệu năng cao dựa trên một kỷ luật duy nhất gọi là **tính ổn định kiểu (type stability)**: kiểu trả về của hàm (và kiểu của mọi biến trong vòng lặp nóng) phải có thể suy diễn hoàn toàn từ **kiểu** của đối số đầu vào, chứ không phụ thuộc vào **giá trị** runtime của đối số. Nếu một biến trong thân hàm bị suy diễn thành `Any` hoặc một `Union` quá lớn, LLVM không thể chọn lệnh CPU cụ thể, buộc phải cấp phát hộp (boxing) trên heap và gọi bộ phân phối động `jl_apply_generic` ở mỗi bước lặp — gây ra "vực thẳm hiệu năng" chậm gấp 50–100 lần.

Julia cung cấp bộ macro phản xạ trình biên dịch (introspection macros) ngay trong REPL để soi từng tầng hạ cấp: `@code_lowered` (AST hạ cấp), `@code_typed` / `@code_warntype` (SSA IR kèm chú thích màu đỏ/vàng cho kiểu mất ổn định), `@code_llvm` (LLVM IR), và `@code_native` (hợp ngữ x86-64/ARM64).

```julia
# ❌ Mất ổn định kiểu: giá trị âm trả về Int (0), giá trị dương trả về Float64
function bad_relu(x::Float64)
    return x > 0 ? x : 0           # Kiểu trả về: Union{Float64, Int64}!
end

# ❌ Mất ổn định nghiêm trọng: tích lũy bắt đầu từ Int (0), cộng dồn Float64
function bad_sum(xs::Vector{Float64})
    acc = 0                        # acc đổi kiểu từ Int64 -> Float64 trong vòng lặp
    for x in xs
        acc += x
    end
    return acc
end

# ✅ Ổn định kiểu tuyệt đối: dùng zero(eltype(xs)) hoặc zero(x)
function good_sum(xs::AbstractVector{T}) where {T}
    acc = zero(T)                  # acc luôn mang đúng kiểu T cố định
    @inbounds @simd for i in eachindex(xs)
        acc += xs[i]
    end
    return acc
end

# Soi trực tiếp trong REPL (không cần công cụ ngoài):
# @code_warntype bad_sum([1.0, 2.0])   # Cảnh báo vàng/đỏ Union{Float64, Int64}
# @code_warntype good_sum([1.0, 2.0])  # Toàn bộ biến màu xanh (Float64)
# @code_llvm debuginfo=:none good_sum([1.0, 2.0]) # Sinh lệnh vector fadd <4 x double>
```

Lưu ý một cơ chế tối ưu tinh vi của trình biên dịch Julia hiện đại gọi là **Union Splitting**: nếu một biến chỉ dao động trong một tập hợp `Union` nhỏ (mặc định tối đa `MAX_UNION_SPLITTING = 4` kiểu cụ thể, ví dụ `Union{Float64, Nothing}` hoặc `Union{Float64, Missing}`), trình biên dịch **không box lên heap** mà tự sinh nhánh kiểm tra tag kiểu nội tuyến cực nhanh. Nhờ Union Splitting, hàm tìm kiếm `findfirst` trả về `Union{Int, Nothing}` hay cột dữ liệu `Vector{Union{Float64, Missing}}` trong `DataFrames.jl` vẫn đạt hiệu năng tiệm cận C. Tuy nhiên, nếu vượt ngưỡng hợp kiểu hoặc trượt về `Any`, cơ chế này bị vô hiệu hóa và chương trình rơi thẳng xuống đường chậm động.
