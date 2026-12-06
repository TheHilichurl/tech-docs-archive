# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để hiểu vì sao Julia có thể chạy ngang tốc độ C ở những đoạn mã ổn định kiểu nhưng lại sụp đổ hiệu năng hàng trăm lần khi thiếu một chú thích kiểu ở trường `struct`, kỹ sư cần nhìn xuyên qua lớp cú pháp cấp cao xuống đúng bố cục byte trong RAM, đường ống biên dịch LLVM JIT và thuật toán dọn rác của `libjulia`. Chương này giải phẫu toàn bộ hành trình từ mã nguồn Julia đến thanh ghi CPU và bộ nhớ heap trên dòng **Julia 1.11–1.12**.

## 1. Bố cục Bộ nhớ: `isbits` trên Stack, `jl_value_t*` trên Heap & Mảng `Memory{T}` (Julia 1.11+)

Julia phân chia mọi giá trị tại runtime theo một đặc tính nhị phân cốt lõi kiểm tra bằng `isbitstype(T)`:
- **Kiểu `isbits` (Immutable & không chứa tham chiếu heap)**: Mọi `primitive type` (`Int64`, `Float64`, `Bool`), mọi `struct` bất biến chỉ gồm các trường `isbits` (`ComplexF64`, `NTuple{4, Float64}`, `BoundingBox{Float64}`). Các giá trị này **không mang object header**, có kích thước cố định biết lúc biên dịch, nằm trực tiếp trên **thanh ghi CPU / ngăn xếp (stack)**, và khi đặt trong mảng `Vector{T}` sẽ được đóng gói phẳng liên tiếp (inline contiguous memory) tương hệt mảng `struct` trong C.
- **Kiểu tham chiếu / Boxed (`mutable struct`, `String`, `Array`, hoặc `struct` chứa trường trừu tượng `Any`/`Real`)**: Được cấp phát trên heap với một **tiêu đề 8 byte (`jl_taggedvalue_t`)** nằm ngay trước địa chỉ con trỏ trả về (tại offset `-8`). Tiêu đề này lưu con trỏ `jl_datatype_t*` xác định kiểu cụ thể (được căn lề 16 byte nên 4 bit thấp luôn trống) và tận dụng **2 bit thấp nhất** làm cờ đánh dấu thế hệ/trạng thái cho Garbage Collector (`gc_bits`).

Một thay đổi kiến trúc lịch sử ở **Julia 1.11** là việc viết lại toàn bộ kiểu `Array{T, N}` bằng **mã Julia thuần** trên nền kiểu nguyên thủy cấp thấp mới **`GenericMemory{kind, T, addrspace}`** (gọi tắt là `Memory{T}`), thay thế hoàn toàn cấu trúc C cũ `jl_array_t` cồng kềnh. Nhờ tách rời tầng cấp phát vùng nhớ thô (`Memory{T}`) khỏi tầng vỏ mô tả chiều và kích thước (`Array{T, N}`), Julia 1.11 giảm tải mạnh chi phí C runtime, cho phép tối ưu hóa inline phép `push!`/`resize!` và mở đường cho các bộ cấp phát tùy biến.

```text
[1] Immutable isbits struct: Vector{Point2D} (Point2D = struct { x::Float64; y::Float64 })
    Memory{Point2D} data buffer (phẳng, căn lề 16B, 0 indirection, cực thân thiện cache L1/SIMD):
    +----------+----------+----------+----------+----------+----------+
    |  p1.x    |  p1.y    |  p2.x    |  p2.y    |  p3.x    |  p3.y    |
    |  8 byte  |  8 byte  |  8 byte  |  8 byte  |  8 byte  |  8 byte  |
    +----------+----------+----------+----------+----------+----------+

[2] Boxed container: Vector{Any} hoặc struct có trường trừu tượng `x::Real`
    Memory{Any} buffer (mảng các con trỏ 8-byte trỏ rải rác lên heap):
    +----------------+----------------+----------------+
    | ptr -> Box #1  | ptr -> Box #2  | ptr -> Box #3  |
    +-------|--------+-------|--------+----------------+
            v                v
    [-8B: jl_taggedvalue_t (Float64 | gc_bits)] [0B: 8B IEEE-754 payload]

[3] Julia 1.11+ Array{T, N} (vỏ nhẹ trên MemoryRef{T}):
    Array{Float64, 2} (mutable struct trên heap hoặc stack-allocated qua escape analysis):
    +-------------------------+-------------------------+
    | ref::MemoryRef{Float64} | size::Tuple{Int, Int}   |
    |   -> ptr_offset         |   -> (nrows, ncols)     |
    |   -> mem::Memory{Float64} (length + inline data)  |
    +-------------------------+-------------------------+
```

Ngoài hai thái cực phẳng và boxed, Julia còn sở hữu tối ưu đặc thù **Inline Small Union Array**: một mảng kiểu `Vector{Union{Float64, Missing}}` (rất phổ biến trong phân tích dữ liệu) **không** bị rơi về mảng con trỏ boxed. Thay vào đó, vùng nhớ `Memory` lưu một mảng phẳng các slot 8 byte cho payload `Float64`, nối tiếp ngay phía sau bởi một **mảng tag 1-byte song song (`selector array`)** ghi nhận phần tử thứ `i` thuộc nhánh nào của `Union`. Cấu trúc này giúp tiết kiệm 50–70% RAM và loại bỏ hoàn toàn áp lực quét con trỏ cho GC.

## 2. Thứ tự Lưu trữ Theo Cột (Column-Major) & Hiệu ứng Cache CPU

Giống Fortran, MATLAB và chuẩn BLAS/LAPACK, mảng đa chiều `Array{T, N}` của Julia bố trí bộ nhớ theo **thứ tự ưu tiên cột (column-major)**: phần tử `A[i, j]` và `A[i+1, j]` nằm liền kề nhau trên cùng một cache line 64 byte (stride = 1 theo chiều thứ nhất), trong khi `A[i, j]` và `A[i, j+1]` cách nhau `nrows * sizeof(T)` byte.

Hệ quả trực tiếp lên hiệu năng phần cứng: vòng lặp duyệt ma trận trong Julia **bắt buộc phải đặt chỉ số cột (`j`) ở vòng ngoài và chỉ số hàng (`i`) ở vòng trong**. Đảo ngược thứ tự duyệt trên ma trận lớn (ví dụ $4096 \times 4096$ `Float64` = 128 MB) làm vô hiệu hóa bộ tiền nạp phần cứng (hardware prefetcher), phá vỡ tự động vector hóa SIMD và gây sụt giảm tốc độ từ **5 lần đến 15 lần** do cache miss liên tục ở L1/L2/L3.

```julia
# So sánh trực tiếp ảnh hưởng bố cục Column-Major lên L1 cache & SIMD
function sum_row_major_slow(A::Matrix{Float64})
    s = 0.0
    m, n = size(A)
    @inbounds for i in 1:m           # ❌ Bước nhảy stride = m*8 byte -> L1 cache miss liên tục
        for j in 1:n
            s += A[i, j]
        end
    end
    return s
end

function sum_col_major_fast(A::Matrix{Float64})
    s = 0.0
    m, n = size(A)
    @inbounds for j in 1:n           # ✅ Cố định cột j ở ngoài
        @simd for i in 1:m           # ✅ Truy cập liên tiếp stride = 8 byte -> AVX2/AVX-512
            s += A[i, j]
        end
    end
    return s
end
```

## 3. Đường ống Biên dịch LLVM JIT & Giải phẫu Vực thẳm Type Instability

Mỗi khi hàm `f(a, b)` được gọi lần đầu với một bộ kiểu cụ thể chưa từng xuất hiện (ví dụ `Tuple{typeof(f), Vector{Float64}, Float64}`), runtime Julia không thông dịch dòng lệnh mà kích hoạt đường ống biên dịch **Method-based JIT** gồm 5 tầng tuần tự:

1. **Parsing (`JuliaSyntax.jl`)**: Từ Julia 1.10, parser viết bằng Julia thuần (thay thế parser FemtoLisp cũ) phân tích cú pháp thành cây xanh-đỏ (GreenTree/SyntaxNode) chuẩn xác và báo lỗi vị trí sắc nét.
2. **Lowering**: Mở rộng macro, hạ cấp cú pháp vòng lặp, dot-broadcast, phạm vi biến và closure sang dạng SSA IR chưa định kiểu (`@code_lowered`).
3. **Abstract Interpretation & Type Inference (`Core.Compiler`)**: Tra cứu bảng phương thức tại `world_age` hiện tại để tìm `Method`, tạo hoặc lấy `MethodInstance` (`jl_method_instance_t`) ứng với bộ kiểu đối số, sau đó thực thi phân tích luồng dữ liệu tiến (forward lattice dataflow) để suy diễn kiểu cho từng thanh ghi SSA, thực hiện **inlining**, **constant propagation**, **Union Splitting** và **Escape Analysis** (quyết định đưa đối tượng mutable không thoát khỏi hàm về cấp phát trên stack). Kết quả quan sát được qua `@code_typed` / `@code_warntype`.
4. **LLVM Codegen (`src/codegen.cpp`)**: Hạ SSA IR đã định kiểu sang LLVM IR (`@code_llvm`), áp dụng các pass tối ưu của LLVM (GVN, LICM, Loop Vectorizer, SLP Vectorizer).
5. **Machine Code Emission & Caching**: Trình biên dịch ORC JIT của LLVM xuất mã máy native x86-64/ARM64 vào vùng nhớ thực thi, lưu địa chỉ con trỏ hàm vào `CodeInstance` thuộc bộ đệm của `MethodInstance`. Mọi lần gọi tiếp theo với cùng bộ kiểu sẽ nhảy thẳng vào mã máy native với chi phí bằng 0.

Sự khác biệt giữa mã **ổn định kiểu** và mã **mất ổn định kiểu (`Any` boxing)** hiện lên trần trụi khi soi `@code_warntype` và `@code_llvm`:

```julia
# Trường hợp mất ổn định: struct chứa trường kiểu trừu tượng `AbstractFloat`
struct UnstableScale
    factor::AbstractFloat            # ❌ Trường trừu tượng -> lưu con trỏ jl_value_t* trên heap
end

# Trường hợp ổn định: struct tham số hóa theo kiểu cụ thể T
struct StableScale{T<:AbstractFloat}
    factor::T                        # ✅ Lưu trực tiếp 8-byte IEEE-754 không boxing
end

scale_sum(s, xs::Vector{Float64}) = sum(x -> s.factor * x, xs)
```

Khi gọi `@code_llvm debuginfo=:none` trên hai biến thể `scale_sum`, mã IR sinh ra đối lập một trời một vực:

```llvm
; [A] UnstableScale — Mất ổn định kiểu: mỗi vòng lặp gọi dynamic dispatch & box heap!
; %val = call nonnull {}* @jl_apply_generic({}* @jl_mul_func, {}** %args, i32 2)
; %box = call nonnull {}* @jl_box_float64(double %x_i)
; -> Hàng chục nanosecond mỗi phần tử + tạo hàng triệu đối tượng rác cho GC!

; [B] StableScale{Float64} — Ổn định kiểu: LLVM unroll + vector hóa SIMD AVX2 (4x double)
; vector.body:
;   %wide.load = load <4 x double>, ptr %gep, align 8
;   %mul       = fmul fast <4 x double> %wide.load, %broadcast.factor
;   %acc.next  = fadd fast <4 x double> %acc, %mul
; -> < 0.3 nanosecond mỗi phần tử, 0 byte cấp phát heap -> nhanh hơn 50x–100x!
```

:::concept Cơ chế World Age (`world_counter`) & An toàn Bộ đệm Chuyên biệt hóa
Vì Julia cho phép nạp gói động và định nghĩa thêm phương thức mới (`eval`) ngay trong lúc chương trình đang chạy, làm sao mã máy đã biên dịch và inline trước đó biết khi nào bị lỗi thời? Runtime duy trì một bộ đếm đơn điệu toàn cục gọi là **World Age** (`jl_world_counter`). Mỗi khi một phương thức mới được định nghĩa, bộ đếm tăng lên 1. Mọi `CodeInstance` đã biên dịch đều mang khoảng hiệu lực `[min_world, max_world]` và đăng ký "cạnh ngược" (`backedges`) tới các phương thức mà nó phụ thuộc hoặc đã inline. Nếu một định nghĩa phương thức mới làm thay đổi kết quả dispatch của cạnh phụ thuộc đó, runtime thu hẹp `max_world` của `CodeInstance` cũ (**Method Invalidation**), buộc các lời gọi trong thế giới mới phải biên dịch lại thay vì thực thi mã inline sai lệch. Chính cơ chế này vừa bảo đảm tính đúng đắn tuyệt đối của đa phân phối động, vừa là nguồn gốc kỹ thuật của hiện tượng biên dịch lại dây chuyền khi hệ sinh thái định nghĩa quá nhiều phương thức mơ hồ.
:::

## 4. Trình Thu gom Rác (GC): Non-Compacting Generational Mark-Sweep

Khác với JVM (G1/ZGC) hay .NET sử dụng GC di chuyển/nén bộ nhớ (moving/compacting GC), runtime Julia sử dụng **Generational Mark-Sweep GC không nén (non-compacting)** viết bằng C (`src/gc.c`). Lý do thiết kế mang tính lịch sử và gắn liền với FFI: việc giữ địa chỉ đối tượng cố định (immovable) giúp tương tác con trỏ với thư viện C/Fortran trở nên đơn giản và không cần bảng chuyển hướng (forwarding pointer) phức tạp.

Kiến trúc phân tầng của Julia GC gồm:
- **Bộ cấp phát Pool (Small Objects ≤ 2032 byte)**: Các đối tượng nhỏ được cấp phát cực nhanh từ danh sách tự do (freelist) theo từng nhóm kích thước (size-class pools) thuộc trang 16 KB (`jl_gc_page_t`), mỗi luồng hệ điều hành giữ pool cục bộ (thread-local pools) để tránh tranh chấp khóa khi cấp phát.
- **Bộ cấp phát Malloc (Big Objects > 2032 byte)**: Mảng lớn (`Memory{T}`) và đối tượng lớn đi thẳng qua bộ cấp phát hệ thống và được quản lý trong danh sách liên kết riêng.
- **Hai thế hệ (Young & Old) & Write Barrier**: Quét nhanh (young collection) chỉ duyệt đối tượng mới sinh cùng danh sách nhớ (`remset`) do **write barrier (`jl_gc_wb`)** ghi lại mỗi khi một đối tượng thế hệ cũ được gán tham chiếu trỏ tới đối tượng thế hệ trẻ.
- **Đánh dấu song song & Điểm an toàn (Stop-the-World Safepoints)**: Từ Julia 1.9–1.10, giai đoạn đánh dấu (mark phase) hỗ trợ chạy song song trên nhiều luồng GC (`julia --gcthreads=N,1` kết hợp quét nền đồng thời). Tuy nhiên, để khởi động chu kỳ thu gom, **mọi luồng ứng dụng Julia đều phải dừng tại điểm an toàn (`jl_gc_safepoint`)** — chính là một phép đọc tải từ trang bộ nhớ được bảo vệ (`mprotect`) do trình biên dịch chèn vào đầu hàm và cạnh ngược vòng lặp.

Vì GC là **non-compacting**, một ứng dụng phân bổ hỗn hợp các đối tượng sống dài và sống ngắn với mật độ cao sẽ đối mặt với hiện tượng **phân mảnh trang nhớ (heap fragmentation)** và tăng chi phí quét trang. Do đó, kỹ thuật tối ưu tối thượng trong mã Julia sản xuất không phải là "tinh chỉnh tham số GC", mà là **triệt tiêu cấp phát heap trong vòng lặp nóng**: tái sử dụng bộ đệm tiền cấp phát (`mul!`, `.=`), ưu tiên `struct` `isbits` và `StaticArrays.jl`, dùng `Base.GC.@preserve` đúng chỗ, và kiểm chứng bằng `@allocated expr == 0` ngay trong bộ test tự động.
