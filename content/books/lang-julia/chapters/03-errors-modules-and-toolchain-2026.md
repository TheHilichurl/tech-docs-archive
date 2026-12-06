# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Khi đưa một dự án tính toán khoa học hoặc dịch vụ định lượng bằng Julia vào môi trường sản xuất (production), năng lực thực thi của mã lõi mới chỉ giải quyết một nửa bài toán. Nửa còn lại nằm ở kỷ luật xử lý lỗi không làm sụp đổ hiệu năng vòng lặp nóng, kiến trúc đóng gói module tuân thủ quy tắc tầm nhìn (visibility) và world age, cùng hệ sinh thái build, quản lý phụ thuộc (`Pkg.jl`), biên dịch trước (`pkgimages`) và kiểm định tĩnh chuẩn 2026.

## 1. Xử lý Lỗi: Ngoại lệ (`try/catch`) vs Trả về Kiểu Hợp (`Union{T, Nothing}`)

Julia hỗ trợ mô hình ngoại lệ (exception handling) đầy đủ với phân cấp `Exception` (`DomainError`, `BoundsError`, `MethodError`, `ArgumentError`, `InexactError`, `TaskFailedException`, ...), các khối `try ... catch e ... else ... finally ... end` (mệnh đề `else` bổ sung từ Julia 1.8 chạy khi `try` không ném lỗi), và `rethrow()` để bảo toàn stacktrace gốc.

Tuy nhiên, dưới góc nhìn Runtime Internals, **ném và bắt ngoại lệ trong Julia cực kỳ đắt đỏ**. Khối `try` phải thiết lập ngữ cảnh `jl_enter_handler` lưu trạng thái thanh ghi (tương tự `setjmp`) và khi `throw` xảy ra, runtime phải tháo khung ngăn xếp (stack unwinding) kèm dựng `backtrace`. Vì vậy, idiom chuẩn mực của Julia phân định rạch ròi hai đường dẫn:
1. **Lỗi bất thường / vi phạm bất biến lập trình**: dùng `throw(MyError(...))` hoặc `error(...)` tại ranh giới API.
2. **Trạng thái "không tìm thấy" hoặc thất bại dự kiến trong hot path**: trả về kiểu hợp nhỏ `Union{T, Nothing}` (hoặc `Some(val)` khi `nothing` là giá trị hợp lệ). Nhờ cơ chế **Union Splitting** (chương 2), việc kiểm tra `isnothing(res)` hạ cấp xuống đúng một phép so sánh tag kiểu trong thanh ghi, không tốn bất kỳ chi phí stack unwinding nào.

```julia
# Định nghĩa ngoại lệ miền tùy chỉnh có dữ liệu cấu trúc
struct ConvergenceError <: Exception
    iters::Int
    residual::Float64
end

Base.showerror(io::IO, e::ConvergenceError) =
    print(io, "Solver failed to converge after $(e.iters) iters (residual = $(e.residual))")

# Idiom hot-path: trả về Union{Float64, Nothing} tránh overhead của try/catch
function parse_positive_float(s::AbstractString)::Union{Float64, Nothing}
    val = tryparse(Float64, s)
    (isnothing(val) || val <= 0.0) && return nothing
    return val
end

# Idiom ranh giới I/O: dùng try/catch/else/finally và bảo toàn tài nguyên
function load_config_checked(path::AbstractString)
    io = open(path, "r")
    try
        raw = read(io, String)
        val = parse_positive_float(strip(raw))
        isnothing(val) && throw(ArgumentError("Expected positive float in $path"))
        return val
    catch err
        err isa ArgumentError && rethrow()  # Giữ nguyên stacktrace gốc
        throw(ErrorException("I/O failure reading $path: $err"))
    finally
        close(io)
    end
end
```

## 2. Hệ thống Module, Không gian tên & Từ khóa `public` (Julia 1.11+)

Mỗi `module` trong Julia tạo một không gian tên toàn cục độc lập có bảng binding riêng, chứa mặc định tham chiếu tới `Base` và `Core` (trừ khi dùng `baremodule`). Khác với Python nơi mỗi tệp `.py` tự động là một module, trong Julia **cấu trúc tệp và cấu trúc module hoàn toàn tách rời**: hàm `include("subfile.jl")` đơn thuần nạp và ước lượng mã nguồn của tệp con ngay trong không gian tên của module gọi nó.

Trước Julia 1.11, hệ sinh thái tồn tại một khe hở thiết kế khó chịu: muốn đánh dấu một hàm hay kiểu là API công khai (để bảo đảm tuân thủ SemVer) mà **không muốn xả tên đó vào không gian tên người dùng** khi họ gọi `using MyPkg`, tác giả chỉ còn cách ghi chú bằng văn bản trong docstring. Bắt đầu từ **Julia 1.11**, ngôn ngữ bổ sung từ khóa `public`: các định danh đánh dấu `public` được trình biên dịch, hệ thống tài liệu, công cụ phản xạ (`Base.ispublic`) và linter công nhận là API công khai chính thức nhưng vẫn yêu cầu truy cập có tiền tố `MyPkg.symbol` khi dùng `using`.

```julia
module LinearSolvers

using LinearAlgebra: norm, dot     # Chỉ đưa đích danh ký hiệu cần thiết vào phạm vi
import Base: show                  # Dùng `import` khi cần mở rộng (extend) phương thức Base

export SolverConfig, solve         # API công khai VÀ được xuất thẳng khi `using LinearSolvers`
public precondition!, Diagnostics  # Julia 1.11+: API công khai nhưng phải gọi qua `LinearSolvers.precondition!`

struct SolverConfig
    tol::Float64
    maxiter::Int
end

struct Diagnostics
    converged::Bool
    iters::Int
end

# Mở rộng Base.show an toàn (không type piracy vì SolverConfig thuộc module này)
function show(io::IO, cfg::SolverConfig)
    print(io, "SolverConfig(tol=$(cfg.tol), maxiter=$(cfg.maxiter))")
end

include("preconditioner.jl")
include("cg_kernel.jl")

end # module
```

Lưu ý sự khác biệt then chốt giữa `using` và `import`:
- `using Foo`: mang toàn bộ ký hiệu trong `export` của `Foo` vào không gian tên hiện tại, nhưng **không cho phép mở rộng phương thức** trừ khi viết tường minh `Foo.bar(...) = ...`.
- `import Foo: bar`: cho phép định nghĩa thêm phương thức cho `bar(...) = ...` trực tiếp, tránh việc vô tình ghi đè (shadow) một hàm cùng tên từ module khác.

## 3. Quản lý Gói (`Pkg.jl`), Reproducibility & Artifact JLL

`Pkg.jl` là một trong những trình quản lý gói tiên tiến nhất trong các ngôn ngữ lập trình hiện đại, tích hợp sẵn trong bản phân phối chuẩn và quản lý môi trường hoàn toàn tách biệt (project-scoped environments) thông qua cặp tệp `Project.toml` và `Manifest.toml`.

- **`Project.toml`** khai báo định danh gói (`uuid`), danh sách phụ thuộc trực tiếp (`[deps]`), phần mở rộng tải yếu (`[weakdeps]` và `[extensions]` — Package Extensions từ Julia 1.9 giúp tránh kéo theo dependency nặng như `CUDA.jl` hay `Plots.jl` trừ khi người dùng cùng nạp cả hai), và dải tương thích phiên bản (`[compat]`).
- **`Manifest.toml`** khóa chặt toàn bộ đồ thị phụ thuộc bắc cầu đến từng mã băm cây Git (`git-tree-sha1`) và phiên bản Julia, đảm bảo tái lập môi trường bit-for-bit trên CI hay cụm HPC.
- **Hệ thống Artifacts (`Artifacts.toml`) & JLL (`*_jll.jl`)**: thay vì bắt người dùng tự biên dịch thư viện C/C++/Fortran cục bộ (cơn ác mộng `pip install` trước thời wheel), cộng đồng Julia vận hành hạ tầng `BinaryBuilder.jl` biên dịch chéo sẵn hàng nghìn thư viện native (OpenBLAS, LLVM, FFmpeg, HDF5, MPI) cho mọi kiến trúc (Linux glibc/musl, macOS Apple Silicon, Windows x86-64) và phân phối dưới dạng gói JLL tải về tự động, xác thực bằng SHA-256.

```toml
# Ví dụ Project.toml chuẩn 2026 với Package Extensions & Workspace
name = "FastNumerics"
uuid = "a1b2c3d4-e5f6-4789-abcd-0123456789ab"
authors = ["Scientific Computing Team"]
version = "0.4.0"

[deps]
LinearAlgebra = "37e2e46d-f89d-539d-b4ee-838fcccc9c8e"
PrecompileTools = "aea7be01-6a6a-4083-8856-8a6e6704d82a"

[weakdeps]
CUDA = "052768ef-5323-5732-b1bb-66c8b64840ba"

[extensions]
FastNumericsCUDAExt = "CUDA"

[compat]
julia = "1.11, 1.12"
PrecompileTools = "1.2"
CUDA = "5"

[sources]
# Julia 1.11+: khai báo nguồn cục bộ hoặc nhánh git trực tiếp trong Project.toml (workspace)
LocalSubPkg = {path = "lib/LocalSubPkg"}
```

## 4. Build, Precompilation (`pkgimages`), Kiểm thử & Toolchain Chuẩn 2026

:::modern2026 Hệ sinh thái Toolchain & Precompilation Julia 1.11–1.12 (2026) | status=evolved
So với thời kỳ Julia 1.0–1.6 vốn bị ám ảnh bởi độ trễ khởi động 30–60 giây ("Time-To-First-Plot"), toolchain Julia giai đoạn 2025–2026 đã lột xác ở bốn tầng:
1. **`juliaup`** trở thành trình cài đặt và chuyển đổi phiên bản chính thức đa nền tảng (tương tự `rustup`), hỗ trợ kênh `+lts`, `+release`, `+1.11`, `+1.12` và quản lý tự động qua tệp khóa phiên bản.
2. **Native Code Caching (`pkgimages`) + `PrecompileTools.jl`**: từ Julia 1.9+, quá trình precompile không chỉ lưu AST/IR suy diễn mà còn lưu thẳng **mã máy native (`.so`/`.dll`/`.dylib`)** xuống ổ đĩa. Kết hợp khối `@compile_workload` của `PrecompileTools.jl`, thời gian chạy lần đầu cho các thư viện vẽ đồ thị và giải phương trình giảm từ hàng chục giây xuống dưới 1–2 giây.
3. **Phân tích tĩnh & kiểm định tự động**: `JET.jl` thực hiện phân tích kiểu tĩnh toàn cục dựa chính trên bộ suy diễn trừu tượng của trình biên dịch Julia để phát hiện lỗi `MethodError`, truy cập trường không tồn tại và mất ổn định kiểu **trước khi chạy mã**; `Aqua.jl` kiểm tra tự động method ambiguity, phụ thuộc thừa và type piracy ngay trong bộ test CI; `Runic.jl` (hoặc `JuliaFormatter.jl`) chuẩn hóa định dạng mã; `Revise.jl` cho phép chỉnh sửa mã nguồn nóng (hot-reload) ngay trong phiên REPL đang chạy mà không cần khởi động lại tiến trình.
4. **Biên dịch nhị phân nhỏ gọn (`juliac` & `--trim`)**: trên dòng Julia 1.12+, trình biên dịch AOT thử nghiệm `juliac` kết hợp cờ `--trim` bắt đầu cho phép cắt tỉa runtime và mã nguồn không dùng tới để xuất tệp thực thi độc lập hoặc thư viện chia sẻ C (`.so`/`.dll`) kích thước vài MB đến vài chục MB thay vì ảnh hệ thống `PackageCompiler.jl` nặng hàng trăm MB.
:::

Dưới đây là cấu trúc một bộ kiểm định chất lượng (testing + precompilation workload + JET static check) theo chuẩn công nghiệp của dự án Julia năm 2026:

```julia
# 1. Trong src/FastNumerics.jl: kích hoạt native code caching bằng PrecompileTools
using PrecompileTools: @setup_workload, @compile_workload

@setup_workload begin
    A = [4.0 1.0; 1.0 3.0]
    b = [1.0, 2.0]
    @compile_workload begin
        # Mọi mã máy sinh ra cho tổ hợp (Matrix{Float64}, Vector{Float64})
        # được lưu thẳng vào pkgimage native trên đĩa khi cài đặt gói!
        solve(A, b)
    end
end

# 2. Trong test/runtests.jl: kết hợp Unit Test, Aqua (chất lượng gói) & JET (static analysis)
using Test, Aqua, JET, FastNumerics

@testset "FastNumerics Quality & Correctness" begin
    @testset "Package Hygiene (Aqua.jl)" begin
        Aqua.test_all(FastNumerics; ambiguities = true, piracies = true)
    end

    @testset "Type Stability & Dispatch Safety (JET.jl)" begin
        A = [4.0 1.0; 1.0 3.0]
        b = [1.0, 2.0]
        # Báo lỗi CI ngay nếu phát hiện dynamic dispatch hoặc lỗi kiểu tiềm ẩn
        JET.@test_opt target_modules=(FastNumerics,) solve(A, b)
        JET.@test_call target_modules=(FastNumerics,) solve(A, b)
    end
end
```

Với quy trình kết hợp `juliaup` + `Pkg` workspaces (Julia 1.11+) + `PrecompileTools.jl` + `Revise.jl` + `JET.jl`/`Aqua.jl`, vòng phản hồi phát triển trong Julia năm 2026 đã thu hẹp khoảng cách đáng kể với các ngôn ngữ biên dịch tĩnh truyền thống: lập trình viên có thể viết mã tương tác nhanh như môi trường REPL động, trong khi pipeline CI vẫn khóa chặt tính ổn định kiểu và sự an toàn của bảng phân phối phương thức ở mức tương đương trình kiểm tra kiểu tĩnh.
