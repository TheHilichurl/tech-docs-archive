# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Các khối lượng công việc AI và tính toán khoa học hiện đại hiếm khi chạy đơn luồng hay cô lập khỏi thế giới bên ngoài: một hệ thống thực tế phải khai thác đồng thời nhiều lõi CPU, điều phối hàng chục nghìn luồng song song trên GPU, đọc/ghi trực tiếp cấu trúc dữ liệu từ thư viện C/C++ sẵn có, và tích hợp trơn tru với hệ sinh thái Python khổng lồ (PyTorch, NumPy, FastAPI). Chương này giải phẫu hai trụ cột biên giới đó của Mojo: mô hình đồng thời đa tầng (CPU Thread Pool + GPU SIMT Kernels) và cơ chế FFI song hướng (C ABI qua `external_call`/`DLHandle` và CPython qua `PythonObject`).

## 1. Đồng thời trên CPU: `parallelize`, Work-Stealing và Phân chia Công việc

Khác với Go (goroutines + M:N scheduler cho I/O mạng) hay Rust (`async/await` với `Tokio` cho tác vụ bất đồng bộ), trọng tâm đồng thời số một của Mojo là **tính toán song song dữ liệu thông lượng cao (data-parallel compute)** trên đa lõi CPU không bị trói buộc bởi GIL.

Mặc dù Mojo có hỗ trợ hạ tầng `async`/`await` (dựa trên coroutines không cấp phát stack kiểu LLVM switched-resume coroutines) để tương tác với hàng đợi thiết bị không đồng bộ (async device streams), công cụ thực chiến chủ lực trên CPU là hàm bậc cao `algorithm.parallelize`. Bên dưới bề mặt, `parallelize` điều phối các tác vụ qua **AsyncRT (Modular Asynchronous Runtime)** — một bộ lập lịch thread pool sử dụng hàng đợi đánh cắp công việc (work-stealing deque) tối ưu độ trễ thấp, ghim luồng vào nhân vật lý và tránh tranh chấp khóa toàn cục.

```mojo
from algorithm import parallelize, vectorize
from memory import UnsafePointer
from sys.info import simdwidthof

fn parallel_relu_inplace[dtype: DType](
    data: UnsafePointer[Scalar[dtype]],
    n: Int,
    num_workers: Int = 8,
):
    alias width = simdwidthof[dtype]()
    var chunk_size = (n + num_workers - 1) // num_workers

    @parameter
    fn worker(worker_id: Int):
        var start = worker_id * chunk_size
        var end = min(start + chunk_size, n)
        if start >= end:
            return
        var slice_len = end - start
        var base_ptr = data + start

        @parameter
        fn vec_relu[w: Int](offset: Int):
            var v = base_ptr.load[width=w](offset)
            var zero = SIMD[dtype, w](0)
            base_ptr.store[width=w](offset, max(v, zero))

        # Kết hợp song song đa nhân (parallelize) + song song dữ liệu (vectorize)
        vectorize[vec_relu, width](slice_len)

    parallelize[worker](num_workers)
```

Lưu ý mô hình an toàn bộ nhớ: do Mojo truyền `UnsafePointer` vào closure của `parallelize`, lập trình viên phải tự đảm bảo tính rời rạc của các khoảng chỉ số `[start, end)` giữa các worker để tránh data race (Mojo 25.x chưa có hệ thống kiểm tra `Send`/`Sync` toàn diện ở cấp độ thư viện chuẩn như Rust cho mọi con trỏ thô). Với các biến chia sẻ yêu cầu đồng bộ nguyên tử, Mojo cung cấp kiểu `os.atomic.Atomic[dtype]` (hạ bậc trực tiếp xuống lệnh nguyên tử LLVM `atomicrmw` / `cmpxchg` với ngữ nghĩa `Consistency.SEQUENTIAL`, `ACQUIRE`, `RELEASE`).

## 2. Lập trình GPU Native trực tiếp trong Mojo (`gpu` & `DeviceContext`)

Bước ngoặt lớn nhất của Mojo giai đoạn 2025–2026 là việc mở rộng biên dịch trực tiếp xuống **GPU NVIDIA (PTX/CUDA)** và **GPU AMD (AMDGCN/ROCm)** mà không cần viết một dòng CUDA C++ hay HIP nào. Toàn bộ mã host (CPU) và mã device (GPU kernel) nằm trong cùng một tệp `.mojo`, chia sẻ chung kiểu dữ liệu, tham số biên dịch và công cụ kiểm tra kiểu.

Mô hình thực thi GPU trong Mojo ánh xạ trực tiếp kiến trúc SIMT (Single Instruction, Multiple Threads):
- `gpu.id`: Cung cấp `block_idx`, `thread_idx`, `block_dim`, `grid_dim`, `lane_id`, `warp_id`.
- `gpu.sync`: Cung cấp `barrier()` (tương đương `__syncthreads()` trong CUDA) và các nguyên thủy cấp warp (`warp.shuffle_down`, `warp.sum`).
- `gpu.host.DeviceContext`: Quản lý thiết bị, hàng đợi lệnh không đồng bộ (CUDA Stream / HIP Stream), cấp phát bộ đệm VRAM (`enqueue_create_buffer`) và phóng kernel (`enqueue_function`).

```mojo
from gpu import block_idx, block_dim, thread_idx
from gpu.host import DeviceContext
from memory import UnsafePointer

fn vector_add_kernel(
    a: UnsafePointer[Float32],
    b: UnsafePointer[Float32],
    out: UnsafePointer[Float32],
    n: Int,
):
    var idx = Int(block_idx.x * block_dim.x + thread_idx.x)
    if idx < n:
        out[idx] = a[idx] + b[idx]

fn run_on_gpu() raises:
    alias N = 1_048_576
    alias BLOCK_SIZE = 256
    alias GRID_SIZE = (N + BLOCK_SIZE - 1) // BLOCK_SIZE

    with DeviceContext() as ctx:
        var dev_a = ctx.enqueue_create_buffer[DType.float32](N)
        var dev_b = ctx.enqueue_create_buffer[DType.float32](N)
        var dev_out = ctx.enqueue_create_buffer[DType.float32](N)

        # Khởi tạo dữ liệu trên host mapping rồi đẩy xuống VRAM
        with dev_a.map_to_host() as ha, dev_b.map_to_host() as hb:
            for i in range(N):
                ha[i] = Float32(i)
                hb[i] = Float32(2 * i)

        # Biên dịch trực tiếp vector_add_kernel sang PTX/HSACO và thực thi
        ctx.enqueue_function[vector_add_kernel](
            dev_a.unsafe_ptr(),
            dev_b.unsafe_ptr(),
            dev_out.unsafe_ptr(),
            N,
            grid_dim=GRID_SIZE,
            block_dim=BLOCK_SIZE,
        )
        ctx.synchronize()
```

:::concept Biên giới Host–Device không tách trình biên dịch (Single-Source MLIR Offloading)
Trong CUDA C++, trình biên dịch `nvcc` phải tách tệp `.cu` thành hai luồng biên dịch rời rạc (host compiler như `gcc`/`clang` và device compiler `cicc`/`ptxas`), dẫn đến hàng loạt hạn chế về chia sẻ template, lỗi ABI giữa host/device và không thể dùng chung mã cho cả NVIDIA lẫn AMD. Mojo loại bỏ hoàn toàn sự chia cắt này: hàm `vector_add_kernel` được truyền vào `ctx.enqueue_function[vector_add_kernel]` như một **tham số biên dịch**. Tầng MLIR tự động rẽ nhánh hàm đó sang backend `nvvm` (NVIDIA) hoặc `rocdl` (AMD) tùy thiết bị phát hiện được, cho phép viết một thuật toán FlashAttention hoặc GEMM duy nhất với `LayoutTensor` chạy xuyên nhiều hãng GPU.
:::

## 3. Giao tiếp Native C ABI: `external_call`, `DLHandle` và `@export`

Để kết nối với thư viện hệ thống POSIX, thư viện C/C++ (`.so`, `.dylib`, `.dll`) hoặc viết thư viện native xuất khẩu cho các ngôn ngữ khác gọi ngược lại, Mojo cung cấp giao diện FFI bằng không chi phí (zero-overhead C ABI) trong module `sys.ffi`:

1. **`external_call[callee, return_type](*args)`**: Gọi trực tiếp một hàm C đã liên kết sẵn (libc, libm, hoặc thư viện liên kết tĩnh/động) theo đúng quy ước gọi C ABI nền tảng. Trình biên dịch phát thẳng lệnh `call @symbol` trong LLVM IR mà không có bất kỳ lớp bọc marshalling nào.
2. **`DLHandle`**: Tải thư viện chia sẻ động lúc chạy (`dlopen`/`dlsym` trên Linux/macOS), tra cứu biểu tượng theo tên và ép kiểu sang con trỏ hàm Mojo để gọi trực tiếp.
3. **`@export(ABI="C")`**: Đánh dấu một hàm Mojo để xuất ra bảng ký hiệu (symbol table) với tên không bị name-mangling và chuẩn C ABI khi biên dịch bằng `mojo build --emit shared-lib`.

```mojo
from sys.ffi import DLHandle, c_char, c_int, external_call
from memory import UnsafePointer

# Gọi trực tiếp hàm chuẩn C (libc strlen & abs) với chi phí 0
fn call_libc_directly(msg: String) -> Int:
    var c_ptr = msg.unsafe_cstr_ptr()
    var length = external_call["strlen", Int](c_ptr)
    var abs_val = external_call["abs", c_int](c_int(-42))
    return length + Int(abs_val)

# Tải động một thư viện .so/.dylib tại runtime qua DLHandle
fn call_shared_lib(lib_path: String, x: Float64) raises -> Float64:
    var handle = DLHandle(lib_path)
    var fast_sin = handle.get_function[fn (Float64) -> Float64]("sin")
    var result = fast_sin(x)
    handle.close()
    return result

# Xuất hàm Mojo ra C ABI để C/Rust/Python ctypes có thể gọi trực tiếp
@export("mojo_dot_f32", ABI="C")
fn mojo_dot_f32(
    a: UnsafePointer[Float32],
    b: UnsafePointer[Float32],
    n: c_int,
) -> Float32:
    var acc: Float32 = 0.0
    for i in range(Int(n)):
        acc += a[i] * b[i]
    return acc
```

## 4. Tương tác Hai chiều với CPython: `PythonObject` và `PythonModuleBuilder`

Một trụ cột thương mại sống còn của Mojo là khả năng tận dụng ngay lập tức hàng trăm nghìn gói Python có sẵn mà không cần viết lại từ đầu. Thay vì tái cài đặt một trình thông dịch Python từ con số 0, Mojo nhúng trực tiếp **thư viện chia sẻ `libpython`** của môi trường hiện hành thông qua module `python`:

- **Chiều Mojo gọi Python**: `Python.import_module("numpy")` trả về một `PythonObject` — thực chất là một struct mỏng bọc con trỏ `PyObject*` cùng tự động quản lý `Py_INCREF`/`Py_DECREF` thông qua `__copyinit__` và `__del__` (ASAP destruction!). Mọi phép gọi phương thức hay truy cập thuộc tính trên `PythonObject` đều đi qua CPython C API và chịu ràng buộc bởi **CPython GIL** (trừ khi sử dụng Python 3.13+ free-threaded build).
- **Kỹ thuật Zero-Copy qua ranh giới Python–Mojo**: Nếu bạn lặp từng phần tử của `PythonObject` bằng vòng lặp Mojo, hiệu năng sẽ tụt về tốc độ CPython do mỗi bước phải gọi C API tạo/hủy `PyObject*`. Chuẩn thực chiến bắt buộc là trích xuất **con trỏ bộ nhớ thô** (như `arr.__array_interface__["data"][0]` của NumPy hoặc `tensor.data_ptr()` của PyTorch) ép sang `UnsafePointer[Float32]`, giải phóng/né GIL và chạy kernel SIMD/GPU thuần Mojo trên chính vùng nhớ đó với chi phí sao chép bằng 0.
- **Chiều Python gọi Mojo (`PythonModuleBuilder` — chuẩn 25.x)**: Thay vì phải dùng `ctypes` thủ công, Mojo 25.x hỗ trợ xây dựng trực tiếp Python extension module (`.so`) bằng `PythonModuleBuilder`, tự động sinh cầu nối `PyInit_<modname>` cho phép `import my_mojo_ext` ngay trong mã Python/PyTorch hiện có.

```mojo
from python import Python, PythonObject
from memory import UnsafePointer

fn zero_copy_numpy_scale(scale: Float32) raises:
    var np = Python.import_module("numpy")
    var arr: PythonObject = np.ones(1024, dtype=np.float32)

    # Lấy địa chỉ bộ đệm gốc từ NumPy ndarray mà không sao chép dữ liệu
    var ptr_addr = Int(arr.__array_interface__["data"][0])
    var n = Int(len(arr))
    var raw_ptr = UnsafePointer[Float32](unsafe_from_address=ptr_addr)

    # Từ điểm này trở đi là 100% mã máy native Mojo, không chạm tới CPython API
    for i in range(n):
        raw_ptr[i] *= scale

    print("NumPy[0] sau khi biến đổi zero-copy:", arr[0])
```

Như vậy, ranh giới kiến trúc thực tế của một hệ thống AI viết bằng Mojo thường theo mô hình **tách lớp rõ ràng**: Python chịu trách nhiệm tầng điều phối, nạp cấu hình, HTTP API và hệ sinh thái rộng; còn Mojo chiếm lĩnh hoàn toàn tầng lõi tính toán (custom operators, tokenization tốc độ cao, SIMD CPU pipelines, và GPU kernels đa kiến trúc) nối qua con trỏ bộ nhớ zero-copy hoặc C ABI.
