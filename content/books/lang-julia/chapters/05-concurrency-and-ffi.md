# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Tính toán khoa học và hệ thống dữ liệu hiện đại đòi hỏi khai thác đồng thời ba tầng phần cứng: hàng chục lõi CPU đa luồng, hàng nghìn lõi GPU song song hàng loạt, và kho thư viện C/Fortran tối ưu hóa suốt nhiều thập kỷ (BLAS, LAPACK, FFTW, MPI, cuBLAS). Julia giải quyết cả ba bài toán này trực tiếp ở tầng thiết kế runtime: một bộ lập lịch tác vụ M:N chia sẻ bộ nhớ (`partr`), đường ống biên dịch mã Julia thẳng xuống mã máy GPU (PTX/AMDGCN/AIR), và cơ chế gọi hàm C/Fortran không lớp vỏ trung gian (`ccall`/`@ccall`).

## 1. Mô hình Đồng thời M:N: `Task`, Bộ lập lịch `partr` & Threadpools

Đơn vị thực thi đồng thời cơ bản trong Julia là **`Task`** — một coroutine xanh (green thread / fiber) nhẹ với ngăn xếp riêng, được ánh xạ theo mô hình **M:N** lên các luồng hệ điều hành (OS threads) khởi chạy qua cờ `julia --threads=auto` (hoặc `JULIA_NUM_THREADS`).

Từ Julia 1.3 trở đi, trái tim điều phối đa luồng là bộ lập lịch đánh cắp công việc theo chiều sâu **`partr` (Parallel Runtime)** lấy cảm hứng từ Cilk và Go:
- **`Threads.@spawn expr`**: Tạo một `Task` độc lập và đẩy vào hàng đợi cục bộ của luồng hiện tại; các luồng CPU rỗi sẽ chủ động đánh cắp (work-steal) tác vụ này để cân bằng tải động ngay cả khi các hàm song song lồng nhau nhiều tầng (composable nested parallelism).
- **`Threads.@threads` (`:dynamic` vs `:static`)**: Chia vòng lặp song song thành các khối tác vụ. Mặc định `:dynamic` dùng bộ lập lịch `partr` cho phép lồng ghép an toàn với các thư viện đa luồng khác (như BLAS hoặc các hàm gọi `@spawn` bên trong), nhưng **một `Task` có thể bị di chuyển (migrate) giữa các OS thread khác nhau** sau mỗi điểm nhường quyền (yield point / I/O / cấp phát).
- **Threadpools (`:default` & `:interactive`, Julia 1.9+)**: Khởi chạy `julia -t 8,2` cấp 8 luồng cho nhóm `:default` (chạy tính toán CPU nặng) và 2 luồng cho nhóm `:interactive` (chạy REPL, HTTP server, heartbeat, telemetry) qua `Threads.@spawn :interactive ...`, ngăn chặn tình trạng tác vụ tính toán bão hòa CPU làm treo hoàn toàn các luồng phản hồi I/O.

Một sai lầm kinh điển mà kỹ sư Julia phải tránh tuyệt đối từ Julia 1.7+ là **anti-pattern dùng `Threads.threadid()` để lập chỉ mục mảng bộ đệm cục bộ**. Do cơ chế task migration của `:dynamic` scheduling, hai tác vụ đồng thời có thể tạm thời chia sẻ cùng một `threadid()` dẫn đến **data race im lặng** làm sai lệch kết quả số học! Chuẩn mực hiện đại là chia lô (chunking) rõ ràng theo tác vụ với `Threads.@spawn`, sử dụng `Channel{T}`, khóa `ReentrantLock`, hoặc trường `@atomic` (hỗ trợ đầy đủ thứ tự bộ nhớ C++11 như `:monotonic`, `:acquire_release`, `:sequentially_consistent`).

```julia
using Base.Threads: @spawn, Atomic

# Khai báo struct có trường nguyên tử (Julia 1.7+) cho đồng bộ lock-free
mutable struct WorkMetrics
    @atomic completed::Int64
    @atomic max_residual::Float64
end

# Mô hình chuẩn 2026: Chunking theo Task với @spawn (an toàn 100% trước task migration)
function parallel_dot_product(a::Vector{Float64}, b::Vector{Float64}; nchunks::Int = Threads.nthreads() * 2)
    n = length(a)
    n == length(b) || throw(DimensionMismatch("Vectors must have equal length"))
    chunk_size = cld(n, nchunks)

    tasks = map(1:chunk_size:n) do start_idx
        stop_idx = min(start_idx + chunk_size - 1, n)
        @spawn begin
            local acc = 0.0
            @inbounds @simd for i in start_idx:stop_idx
                acc += a[i] * b[i]
            end
            acc
        end
    end

    # Thu gom kết quả có định kiểu tường minh (fetch trả về kiểu của Task)
    total = 0.0
    for t in tasks
        total += fetch(t)::Float64
    end
    return total
end

# Truyền thông điệp đồng thời bằng Channel có bộ đệm & đóng an toàn
function run_pipeline(inputs::Vector{Float64})
    ch = Channel{Float64}(64)
    producer = @spawn begin
        try
            for x in inputs
                put!(ch, sqrt(abs(x)))
            end
        finally
            close(ch)
        end
    end
    acc = sum(ch)                    # Tự động tiêu thụ tới khi Channel đóng
    wait(producer)                   # Đảm bảo lan truyền ngoại lệ nếu producer lỗi
    return acc
end
```

Ngoài đa luồng chia sẻ bộ nhớ, khi mở rộng ra nhiều máy chủ cụm HPC (distributed memory), Julia cung cấp gói chuẩn `Distributed.jl` (gọi hàm từ xa `remotecall`/`@distributed` qua giao thức tuần tự hóa riêng) và `MPI.jl` giao tiếp trực tiếp với tầng C MPI độ trễ thấp (InfiniBand/RDMA).

## 2. Tính toán GPU bản địa: `CUDA.jl` & `KernelAbstractions.jl`

Một lợi thế cấu trúc ít ngôn ngữ nào sánh được của Julia là khả năng **viết GPU kernel bằng chính mã Julia thuần** mà không cần chuyển sang CUDA C++ hay HIP. Nhờ toàn bộ đường ống biên dịch Julia dừng ở tầng **LLVM IR**, hệ sinh thái `GPUCompiler.jl` tái sử dụng trực tiếp bộ suy diễn kiểu của Julia nhưng thay thế backend cuối từ x86-64/ARM64 sang **LLVM NVPTX** (NVIDIA), **AMDGPU** (ROCm), **SPIR-V** (Intel oneAPI) hoặc **Metal AIR** (Apple Silicon).

- Ở tầng cao, thao tác mảng `CuArray` (của `CUDA.jl`) tự động tận dụng **dot-broadcast fusion** để hợp nhất các biểu thức phức tạp thành một GPU kernel duy nhất và điều phối phép nhân ma trận xuống `cuBLAS`/`cuDNN`.
- Ở tầng thấp, **`KernelAbstractions.jl`** cung cấp một bộ macro thống nhất (`@kernel`, `@index`, `@synchronize`, `@localmem`) cho phép viết kernel tùy biến một lần duy nhất và chạy tối ưu trên cả CPU đa luồng, NVIDIA CUDA, AMD ROCm, Apple Metal và Intel oneAPI.

```julia
using KernelAbstractions

# Viết GPU/CPU kernel một lần bằng Julia thuần (chạy được trên CUDA, ROCm, Metal, CPU)
@kernel function axpy_kernel!(y, @Const(x), α::T) where {T}
    i = @index(Global)               # Tương đương blockIdx.x * blockDim.x + threadIdx.x
    @inbounds y[i] = muladd(α, x[i], y[i])
end

# Hàm điều phối độc lập phần cứng (backend tự suy diễn từ kiểu mảng đích y)
function portable_axpy!(y::AbstractVector{T}, x::AbstractVector{T}, α::T) where {T}
    backend = KernelAbstractions.get_backend(y)   # CUDABackend(), ROCBackend(), MetalBackend() hoặc CPU()
    kernel! = axpy_kernel!(backend, 256)          # Workgroup size = 256 threads
    kernel!(y, x, α; ndrange = length(y))
    KernelAbstractions.synchronize(backend)       # Chờ GPU hoàn tất hàng đợi lệnh
    return y
end
```

:::concept Ràng buộc biên dịch của mã chạy trên GPU (GPU Kernel Restrictions)
Mặc dù dùng chung cú pháp Julia, một hàm thực thi bên trong `@kernel` (trên GPU) bị ràng buộc khắt khe hơn mã CPU: **tuyệt đối không được cấp phát bộ nhớ động do GC quản lý** (không tạo `Vector` mới, không boxing `Any`), **không gọi dynamic dispatch (`jl_apply_generic`)**, và **không ném ngoại lệ kèm dựng chuỗi lỗi động** (vì GPU không có `libjulia` runtime hay GC). Trình biên dịch `GPUCompiler.jl` kiểm tra tĩnh toàn bộ đồ thị gọi hàm của kernel; nếu bất kỳ nhánh nào dính mất ổn định kiểu hay tham chiếu tới `libjulia`, nó sẽ từ chối biên dịch ngay lập tức với thông báo `InvalidIRError` chỉ rõ dòng vi phạm.
:::

## 3. Giao tiếp Native C & Fortran Zero-Overhead (`ccall`, `@ccall`, `@cfunction`)

Khác với Python (`ctypes`/`cffi` phải đóng gói đối tượng `PyObject*` qua cầu trung gian ở mỗi lời gọi) hay JNI của Java (yêu cầu viết tệp keo C riêng và khóa mảng qua `GetPrimitiveArrayCritical`), Julia gọi trực tiếp hàm trong thư viện chia sẻ C/Fortran (`.so`, `.dll`, `.dylib`) bằng biểu thức nội tại **`ccall`** (hoặc macro cú pháp giống C **`@ccall`** từ Julia 1.5+).

Tại tầng LLVM, một lệnh `@ccall` không sinh ra bất kỳ lớp vỏ runtime nào: trình biên dịch phát thẳng một lệnh LLVM `call` tuân theo chuẩn gọi hàm C ABI của nền tảng (`System V AMD64`, `Win64`, `AAPCS64`). Do đó, chi phí gọi một hàm C từ Julia **y hệt như gọi hàm C từ chính mã C**.

Cơ chế chuyển đổi đối số tuân theo giao thức hai bước mở rộng được:
1. **`Base.cconvert(TargetType, arg)`**: Chuyển đổi giá trị Julia sang một đối tượng trung gian giữ quyền sở hữu bộ nhớ an toàn trước GC (ví dụ chuyển `String` sang `Cstring` đã có byte null cuối, hoặc đóng gói số nguyên vào `Ref{Cint}`).
2. **`Base.unsafe_convert(TargetType, converted_arg)`**: Trích xuất con trỏ thô (`Ptr{T}`) ngay trước khi thực hiện lệnh `call`. Toàn bộ đối tượng đầu ra của `cconvert` được bộ sinh mã tự động ghim (root) trong suốt lời gọi; nhưng nếu lập trình viên tự lấy `pointer(arr)` ra ngoài `@ccall`, họ **bắt buộc phải bọc đoạn mã trong `GC.@preserve arr begin ... end`** để ngăn GC thu hồi `arr` trong lúc thư viện C đang đọc/ghi vào con trỏ thô.

```julia
using LinearAlgebra

# 1. Gọi hàm thư viện C chuẩn bằng cú pháp @ccall (zero-overhead LLVM call)
function c_clock_monotonic_ns()::Int64
    # Gọi trực tiếp hàm C getenv hoặc strlen trong libc không cần khai báo tệp header
    len = @ccall strlen("hello_julia_ffi"::Cstring)::Csize_t
    return Int64(len)
end

# 2. Gọi trực tiếp hàm Fortran BLAS (`daxpy_`) qua libblastrampoline
#    Lưu ý Fortran ABI: mọi tham số vô hướng đều truyền bằng con trỏ (Ref{T})!
function fortran_daxpy!(α::Float64, x::Vector{Float64}, y::Vector{Float64})
    n = LinearAlgebra.BLAS.BlasInt(length(x))
    inc = LinearAlgebra.BLAS.BlasInt(1)
    # libblastrampoline tự động định tuyến tới OpenBLAS / Intel MKL / Apple Accelerate
    @ccall LinearAlgebra.BLAS.libblastrampoline.daxpy_64_(
        n::Ref{LinearAlgebra.BLAS.BlasInt},
        α::Ref{Float64},
        x::Ptr{Float64},
        inc::Ref{LinearAlgebra.BLAS.BlasInt},
        y::Ptr{Float64},
        inc::Ref{LinearAlgebra.BLAS.BlasInt}
    )::Cvoid
    return y
end

# 3. Truyền ngược hàm Julia làm C callback qua @cfunction (ví dụ gọi C `qsort`)
function cmp_desc(a::Ptr{Float64}, b::Ptr{Float64})::Cint
    va, vb = unsafe_load(a), unsafe_load(b)
    return va > vb ? Cint(-1) : (va < vb ? Cint(1) : Cint(0))
end

function sort_via_c_qsort!(v::Vector{Float64})
    # @cfunction biên dịch hàm Julia thành con trỏ hàm C ABI tĩnh (Ptr{Cvoid})
    c_cmp = @cfunction(cmp_desc, Cint, (Ptr{Float64}, Ptr{Float64}))
    GC.@preserve v begin
        @ccall qsort(
            pointer(v)::Ptr{Float64},
            length(v)::Csize_t,
            sizeof(Float64)::Csize_t,
            c_cmp::Ptr{Cvoid}
        )::Cvoid
    end
    return v
end
```

Chú ý chi tiết thực chiến quan trọng về `libblastrampoline`: thay vì liên kết cứng vào một bản OpenBLAS duy nhất, Julia điều hướng mọi lời gọi BLAS/LAPACK qua một lớp nhảy trampoline siêu mỏng, cho phép người dùng nạp gói `MKL.jl` hoặc `AppleAccelerate.jl` lúc chạy để tráo toàn bộ backend đại số tuyến tính chỉ trong một dòng `using MKL` mà không cần biên dịch lại bất kỳ gói nào. Kết hợp cùng hệ thống đóng gói nhị phân `BinaryBuilder.jl` + `*_jll.jl` và công cụ sinh binding tự động từ header C (`Clang.jl`), biên giới FFI của Julia vừa đạt chi phí gọi bằng 0 vừa tránh được gánh nặng bảo trì toolchain C/C++ cục bộ.
