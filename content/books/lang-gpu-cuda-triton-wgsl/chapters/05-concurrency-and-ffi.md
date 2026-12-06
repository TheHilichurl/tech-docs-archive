# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Đồng thời trên GPU không chỉ là việc chạy song song hàng chục nghìn luồng trong một kernel; đó là một hệ sinh thái đồng bộ hóa ba tầng chồng chéo: **(1) Đồng bộ bộ nhớ lỏng lẻo giữa các luồng và SM trên chip**, **(2) Đồng thời bất đồng bộ giữa tính toán GPU và đường truyền DMA Host–Device (PCIe/NVLink)**, và **(3) Giao tiếp FFI không sao chép (Zero-Copy Interop)** giữa mã GPU với các hệ sinh thái Host như Python, C++, Rust và WebAssembly. Chương này giải phẫu trực tiếp các nguyên thủy đồng thời và ranh giới FFI thực chiến.

## 1. Mô hình Bộ nhớ Lỏng lẻo, Scopes & Atomic Đồng bộ Đa tầng

Khác với kiến trúc x86-64 (TSO — Total Store Order) có hệ thống duy trì tính nhất quán bộ đệm (MESI cache coherence) tự động giữa mọi lõi CPU, GPU áp dụng **Mô hình Bộ nhớ Lỏng lẻo (Weak/Relaxed Memory Model)** để không phải trả chi phí băng thông cho giao thức dò tìm cache giữa hơn 130 SM. Cụ thể, mỗi SM có L1 Data Cache riêng **không tự động đồng bộ** với L1 Cache của SM khác; điểm hội tụ nhất quán (Point of Coherence) cho toàn GPU nằm ở **L2 Cache**.

Do đó, nếu SM 0 ghi một biến cờ `flag = 1` vào Global Memory còn SM 1 đọc `flag` trong vòng lặp, SM 1 có thể đọc mãi giá trị cũ trong L1 Cache của nó — hoặc thấy `flag == 1` trước khi thấy dữ liệu `payload` được ghi trước đó do sự sắp xếp lại lệnh (memory reordering). Để kiểm soát chính xác phạm vi nhìn thấy dữ liệu mà không làm rỗng toàn bộ cache một cách lãng phí, CUDA C++ chuẩn hiện đại (`libcudacxx`, thư viện chuẩn C++ trên GPU) cung cấp **`cuda::atomic<T, Scope>`** với các cấp độ phạm vi (**Memory Scopes**) tương ứng trực tiếp với phần cứng:

- **`cuda::thread_scope_block`**: Chỉ đảm bảo tính nhất quán trong nội bộ một Thread Block (tương đương `__threadfence_block()`), biên dịch xuống lệnh nội bộ SM cực nhanh.
- **`cuda::thread_scope_device`**: Bắt buộc xả/vô hiệu hóa qua L2 Cache để mọi SM trên cùng một GPU nhìn thấy (tương đương `__threadfence()`), dùng cho các thuật toán **Decoupled Look-Back Prefix Scan** hay **Split-K GEMM Reduction**.
- **`cuda::thread_scope_system`**: Mở rộng tính nhất quán qua cầu nối PCIe / NVLink-C2C (ví dụ trên Grace Hopper GH200 / Grace Blackwell GB200) tới cả CPU và các GPU ngang hàng (tương đương `__threadfence_system()`).

Trong **OpenAI Triton**, lập trình viên sử dụng nhóm lệnh `tl.atomic_add`, `tl.atomic_cas`, `tl.atomic_max` với tham số `sem="relaxed" | "acquire" | "release" | "acq_rel"` và `scope="cta" | "gpu" | "sys"` — ánh xạ trực tiếp sang các chỉ thị PTX `atom.global.gpu.release` mà không cần viết inline assembly. Trong **WebGPU WGSL**, mọi biến nguyên tử phải bọc trong kiểu `atomic<u32>` hoặc `atomic<i32>` (không có `atomic<f32>` hay `atomic<u64>` trong chuẩn lõi; muốn cộng nguyên tử số thực `f32` phải tự viết vòng lặp `atomicCompareExchangeWeak` trên `bitcast<u32>`), đồng thời chỉ hỗ trợ ngữ nghĩa `relaxed` kết hợp `workgroupBarrier()` / `storageBarrier()`.

```cpp
// CUDA C++20 (libcudacxx): Producer-Consumer bất đồng bộ dùng cuda::atomic với Device Scope
// và Copy-Compute Overlap đa luồng trên Host bằng Pinned Memory + CUDA Streams
#include <cuda/atomic>
#include <cuda_runtime.h>

// 1. Đồng bộ xuyên SM (Inter-Block Producer-Consumer) với Acquire-Release ở mức Device Scope
__global__ void split_k_reduce_producer_consumer(
    float* __restrict__ partial_buf,
    float* __restrict__ final_out,
    cuda::atomic<int, cuda::thread_scope_device>* __restrict__ ready_flags,
    int num_blocks,
    int n_cols
) {
    int bid = blockIdx.x;
    int tid = threadIdx.x;

    // Mỗi block tính phần cục bộ rồi ghi ra partial_buf
    if (tid < n_cols) {
        partial_buf[bid * n_cols + tid] = static_cast<float>(bid + 1) * 0.5f;
    }
    __syncthreads();

    // Chỉ luồng 0 phát tín hiệu release: mọi phép ghi vào partial_buf trước đó
    // chắc chắn đã hiển thị tại L2 Cache cho toàn GPU trước khi ready_flags[bid] == 1
    if (tid == 0) {
        ready_flags[bid].store(1, cuda::memory_order_release);
    }

    // Block cuối cùng (Consumer) chờ các block khác rồi cộng dồn
    if (bid == num_blocks - 1 && tid < n_cols) {
        float acc = 0.0f;
        for (int b = 0; b < num_blocks; ++b) {
            if (tid == 0) {
                while (ready_flags[b].load(cuda::memory_order_acquire) == 0) {
                    // Tránh đốt năng lượng vòng lặp trên SM bằng lệnh nanosleep (SM 7.0+)
                    __nanosleep(64);
                }
            }
            __syncthreads();
            acc += partial_buf[b * n_cols + tid];
        }
        final_out[tid] = acc;
    }
}

// 2. Chồng lấp H2D -> Compute -> D2H bằng Pinned Host Memory và 3 CUDA Streams
void run_pipelined_streams(const float* src_pinned, float* dst_pinned,
                           float* d_in, float* d_out, size_t total_elems, int num_chunks) {
    constexpr int N_STREAMS = 3;
    cudaStream_t streams[N_STREAMS];
    for (int i = 0; i < N_STREAMS; ++i) cudaStreamCreateWithFlags(&streams[i], cudaStreamNonBlocking);

    size_t chunk_elems = total_elems / num_chunks;
    size_t chunk_bytes = chunk_elems * sizeof(float);

    for (int c = 0; c < num_chunks; ++c) {
        cudaStream_t s = streams[c % N_STREAMS];
        size_t off = c * chunk_elems;
        // BẮT BUỘC: src_pinned và dst_pinned phải cấp phát qua cudaMallocHost()
        // Nếu dùng malloc() phân trang, cudaMemcpyAsync sẽ thoái hóa thành ĐỒNG BỘ!
        cudaMemcpyAsync(d_in + off, src_pinned + off, chunk_bytes, cudaMemcpyHostToDevice, s);
        // Khởi chạy kernel xử lý chunk c song song với DMA của chunk c+1 và c-1
        // compute_chunk_kernel<<<(chunk_elems + 255) / 256, 256, 0, s>>>(d_in + off, d_out + off, chunk_elems);
        cudaMemcpyAsync(dst_pinned + off, d_out + off, chunk_bytes, cudaMemcpyDeviceToHost, s);
    }

    for (int i = 0; i < N_STREAMS; ++i) {
        cudaStreamSynchronize(streams[i]);
        cudaStreamDestroy(streams[i]);
    }
}
```

## 2. Chồng lấp Host–Device: Pinned Memory, PCIe vs NVLink & GPUDirect

Một trong những nút thắt chí mạng nhất của lập trình GPU nằm ở ranh giới kết nối vật lý:
- **Băng thông HBM3e nội bộ GPU (H200/B200)**: đạt **4.8 – 8.0 TB/s**.
- **Băng thông NVLink 4/5 (GPU ↔ GPU hoặc Grace CPU ↔ GPU)**: đạt **900 – 1.800 GB/s** tổng hai chiều, hỗ trợ truy cập P2P trực tiếp và các phép toán tập thể **NCCL** (`AllReduce`, `AllGather`, `ReduceScatter`) bỏ qua hoàn toàn CPU thông qua **GPUDirect P2P / RDMA**.
- **Băng thông PCIe Gen5 x16 (CPU RAM ↔ GPU VRAM)**: chỉ đạt tối đa **~64 GB/s** mỗi chiều — **chậm hơn HBM nội bộ tới 75–125 lần**.

Khi CPU gọi `cudaMemcpyAsync` từ vùng nhớ `malloc()` thông thường (**Pageable Memory**), động cơ DMA của GPU không thể đọc trực tiếp vì hệ điều hành có thể hoán đổi (swap) trang nhớ vật lý đó ra đĩa bất cứ lúc nào. Driver CUDA buộc phải khóa luồng CPU, sao chép dữ liệu sang một vùng đệm tạm cố định (staging pinned buffer) rồi mới đẩy qua PCIe — làm vô hiệu hóa hoàn toàn tính bất đồng bộ của Stream! Chỉ khi cấp phát bằng **`cudaMallocHost`** (hoặc `cudaHostRegister` khóa trang vật lý), DMA engine của GPU mới chạy song song thực sự với các SM (Copy-Compute Overlap), giấu toàn bộ thời gian truyền PCIe đằng sau thời gian tính toán của các chunk liền kề.

:::concept Cạm bẫy Unified Memory (`cudaMallocManaged`) trên hệ thống PCIe rời
Unified Memory tạo ảo giác tuyệt đẹp về một không gian con trỏ duy nhất giữa CPU và GPU. Tuy nhiên, trên máy chủ x86 nối GPU qua PCIe, cơ chế này vận hành bằng **GPU Page Faulting**: mỗi lần một warp chạm vào trang 4 KB/64 KB chưa có trên VRAM, SM bị đình trệ, phát ngắt trang qua PCIe tới driver nhân Linux để di chuyển trang nhớ từ RAM sang VRAM. Nếu hai bên CPU và GPU truy cập đan xen cùng một trang nhớ, hiện tượng **Page Thrashing** xảy ra khiến băng thông rơi xuống dưới 1 GB/s. Để dùng Unified Memory hiệu quả trong sản xuất, kỹ sư bắt buộc gọi `cudaMemPrefetchAsync` trước khi khởi chạy kernel và gợi ý `cudaMemAdvise` (`cudaMemAdviseSetReadMostly`), hoặc chỉ khai thác hết sức mạnh của nó trên kiến trúc bộ nhớ kết hợp đồng nhất (coherent interconnect) như Apple Silicon Unified Memory và NVIDIA Grace Hopper (NVLink-C2C 900 GB/s).
:::

## 3. Giao tiếp Biên giới Native (FFI) & Trao đổi Tensor Zero-Copy

Trong hệ thống thực tế, mã GPU hiếm khi đứng một mình: nhân CUDA phải nhúng vào Python/PyTorch hoặc Rust; nhân Triton phải giao tiếp không sao chép với C++/CUDA; còn nhân WGSL phải trao đổi dữ liệu với JavaScript/TypeScript hoặc ứng dụng native C++/Rust.

### 3.1. C ABI & CUDA Driver API (`libcuda.so` / `nvcuda.dll`) từ Rust/C

Khác với CUDA Runtime API (`libcudart.so`, cần `nvcc` sinh mã stub cho cú pháp `<<< >>>`), **CUDA Driver API** (`libcuda.so` trên Linux, `nvcuda.dll` trên Windows) là một giao diện **C ABI thuần túy** đi kèm sẵn trong driver đồ họa. Nhờ vậy, bất kỳ ngôn ngữ hệ thống nào hỗ trợ C FFI (Rust qua `cudarc`, Go, Zig, C) đều có thể tải động mô-đun `.ptx` hoặc `.cubin` (kể cả tệp `.cubin` do Triton AOT biên dịch ra) và khởi chạy kernel mà không cần liên kết tĩnh với `nvcc`.

```rust
// Rust FFI: Giao tiếp trực tiếp C ABI với CUDA Driver API (libcuda.so / nvcuda.dll)
// Nạp động PTX/CUBIN và truyền tham số con trỏ VRAM không qua bất kỳ lớp bọc C++ nào
use std::ffi::{c_void, CString};

#[repr(C)]
struct CUmod_st { _unused: [u8; 0] }
#[repr(C)]
struct CUfunc_st { _unused: [u8; 0] }
type CUmodule = *mut CUmod_st;
type CUfunction = *mut CUfunc_st;
type CUdeviceptr = u64;
type CUresult = i32;

#[link(name = "cuda")]
extern "C" {
    fn cuModuleLoadData(module: *mut CUmodule, image: *const c_void) -> CUresult;
    fn cuModuleGetFunction(hfunc: *mut CUfunction, hmod: CUmodule, name: *const i8) -> CUresult;
    fn cuLaunchKernel(
        f: CUfunction,
        grid_x: u32, grid_y: u32, grid_z: u32,
        block_x: u32, block_y: u32, block_z: u32,
        shared_mem_bytes: u32,
        hstream: *mut c_void,
        kernel_params: *mut *mut c_void,
        extra: *mut *mut c_void,
    ) -> CUresult;
}

/// Khởi chạy kernel CUDA/Triton AOT từ mã Rust bằng C ABI thuần túy
pub unsafe fn launch_saxpy_ffi(
    ptx_nul_terminated: &[u8],
    mut d_x: CUdeviceptr,
    mut d_y: CUdeviceptr,
    mut alpha: f32,
    mut n: i32,
    stream: *mut c_void,
) -> Result<(), CUresult> {
    let mut module: CUmodule = std::ptr::null_mut();
    let res = cuModuleLoadData(&mut module, ptx_nul_terminated.as_ptr() as *const c_void);
    if res != 0 { return Err(res); }

    let sym = CString::new("saxpy_kernel").unwrap();
    let mut func: CUfunction = std::ptr::null_mut();
    let res = cuModuleGetFunction(&mut func, module, sym.as_ptr());
    if res != 0 { return Err(res); }

    // Mảng con trỏ tới từng tham số theo đúng thứ tự ABI của kernel
    let mut params: [*mut c_void; 4] = [
        (&mut d_x as *mut CUdeviceptr).cast(),
        (&mut d_y as *mut CUdeviceptr).cast(),
        (&mut alpha as *mut f32).cast(),
        (&mut n as *mut i32).cast(),
    ];

    let block_x = 256u32;
    let grid_x = ((n as u32) + block_x - 1) / block_x;
    let launch_res = cuLaunchKernel(
        func, grid_x, 1, 1, block_x, 1, 1, 0, stream, params.as_mut_ptr(), std::ptr::null_mut()
    );
    if launch_res == 0 { Ok(()) } else { Err(launch_res) }
}
```

### 3.2. Chuẩn DLPack & Biên giới PyTorch ↔ CUDA ↔ Triton Zero-Copy

Trong hệ sinh thái AI Python, chuẩn FFI quan trọng nhất trên GPU không phải là `ctypes`, mà là **DLPack (`DLManagedTensor`)** — một `struct` C ABI gọn nhẹ mô tả con trỏ dữ liệu GPU (`void* data`), định danh thiết bị (`DLDevice`: CUDA/ROCm/Metal/Vulkan), `shape`, `strides`, `dtype` và hàm hủy `deleter`. Nhờ DLPack (và `__cuda_array_interface__`), một tensor cấp phát bởi PyTorch trên VRAM có thể được truyền trực tiếp sang kernel OpenAI Triton, CuPy, JAX hoặc thư viện CUDA C++ tùy chỉnh mà **tốn 0 byte sao chép và 0 lần đồng bộ CPU–GPU**, đồng thời dùng chung chính `cudaStream_t` hiện hành (`torch.cuda.current_stream().cuda_stream`) để bảo toàn thứ tự thực thi trên cùng hàng đợi GPU.

### 3.3. Biên giới WebGPU ↔ Host (Async Staging Readback)

Trái ngược với mô hình chia sẻ con trỏ VRAM trực tiếp của CUDA/DLPack, kiến trúc bảo mật đa tiến trình (Multi-Process Sandbox) của trình duyệt cấm tuyệt đối mã JavaScript hay WebAssembly cầm con trỏ trực tiếp tới VRAM. Để đọc kết quả từ `GPUBuffer` (`STORAGE | COPY_SRC`) về CPU, ứng dụng bắt buộc tạo một **Staging Buffer** (`MAP_READ | COPY_DST`), ghi lệnh `encoder.copyBufferToBuffer(...)`, nộp lên `device.queue.submit(...)`, rồi chờ bất đồng bộ `await stagingBuf.mapAsync(GPUMapMode.READ)` để nhận `ArrayBuffer` (và gọi `stagingBuf.unmap()` ngay khi xong).

```typescript
// WebGPU Host Interop: Quy trình Readback bất đồng bộ chuẩn qua Staging Buffer (Zero-Crash Sandbox)
async function readbackGpuFloat32(
    device: GPUDevice,
    storageResultBuf: GPUBuffer,
    byteLength: number
): Promise<Float32Array> {
    const stagingBuf = device.createBuffer({
        size: byteLength,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });

    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(storageResultBuf, 0, stagingBuf, 0, byteLength);
    device.queue.submit([encoder.finish()]);

    // Không block main thread của trình duyệt; đồng bộ khi hàng đợi GPU hoàn tất
    await stagingBuf.mapAsync(GPUMapMode.READ);
    const mappedRange = stagingBuf.getMappedRange();
    // Phải sao chép dữ liệu ra Float32Array sở hữu riêng trước khi unmap() giải phóng quyền truy cập
    const output = new Float32Array(mappedRange.slice(0));
    stagingBuf.unmap();
    stagingBuf.destroy();
    return output;
}
```

Như vậy, mô hình đồng thời và FFI trên GPU là bài toán điều phối tinh vi giữa các vùng bộ nhớ không đồng nhất và chi phí chuyển tiếp xuyên bus vật lý. Ở chương cuối cùng — Chương 6 — chúng ta sẽ lật ngược mọi góc nhìn bằng một cuộc **phản biện kỹ thuật lạnh lùng**: truy nguyên nhân sâu xa ở tầng kiến trúc, trình biên dịch và runtime cho từng điểm yếu, bẫy thiết kế, ngưỡng gãy hiệu năng và đánh đổi chiến lược của CUDA, Triton và WebGPU WGSL trong bối cảnh năm 2026.
