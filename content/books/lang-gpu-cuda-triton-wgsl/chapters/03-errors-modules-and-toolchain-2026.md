# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Trong lập trình CPU thông thường, một lỗi truy cập mảng ngoài biên hoặc chia cho không sẽ bắn ngoại lệ (exception) hoặc tín hiệu `SIGSEGV` ngay tại dòng mã gây lỗi với dấu vết ngăn xếp (stack trace) rõ ràng. Trên GPU, mô hình thực thi **bất đồng bộ hoàn toàn (asynchronous fire-and-forget)** khiến việc xử lý lỗi, gỡ lỗi (debugging) và đóng gói mã máy (binary distribution) trở thành một bài toán kỹ thuật hệ thống phức tạp. Chương này phân tích chuẩn xử lý lỗi, cơ chế module/liên kết thiết bị và hệ công cụ xây dựng, kiểm thử, phân tích hiệu năng (profiling) của CUDA, Triton và WebGPU WGSL tính đến năm 2026.

## 1. Xử lý Lỗi Bất đồng bộ & Bẫy Sticky Errors

Không một ngôn ngữ GPU thực chiến nào hỗ trợ `try / catch` hay tung ngoại lệ C++ bên trong kernel vì phần cứng SIMT không có bảng mở ngăn xếp (unwind tables) và việc xử lý ngoại lệ trên 32 luồng phân kỳ sẽ phá nát đường ống thực thi.

### 1.1. CUDA C++: Lỗi Đồng bộ, Lỗi Bất đồng bộ và Context Poisoning

Lời gọi `my_kernel<<<grid, block>>>(...)` chỉ đẩy lệnh vào hàng đợi trên Host và trả về `void` ngay lập tức. Lỗi trong CUDA chia làm hai lớp tách biệt:
- **Lỗi cấu hình khởi chạy (Launch configuration errors)**: như yêu cầu quá 1024 luồng/block hoặc vượt dung lượng Shared Memory. Lỗi này xảy ra đồng bộ và có thể bắt ngay bằng `cudaPeekAtLastError()` hoặc `cudaGetLastError()`.
- **Lỗi thực thi trên GPU (Asynchronous execution errors)**: như `cudaErrorIllegalAddress` (truy cập con trỏ sai) hoặc `cudaErrorMisalignedAddress`. Chúng chỉ được báo cáo ở một điểm đồng bộ hóa sau đó (như `cudaDeviceSynchronize()`, `cudaMemcpy()` hoặc thậm chí vài trăm lời gọi kernel về sau). Nguy hiểm hơn, phần lớn lỗi truy cập bộ nhớ trong CUDA là **sticky errors (lỗi dính)**: một khi xảy ra, toàn bộ `CUcontext` bị nhiễm độc vĩnh viễn và mọi lời gọi API CUDA kế tiếp trên tiến trình đó đều trả về cùng mã lỗi cho đến khi tiến trình khởi động lại hoặc reset thiết bị.

```cpp
// CUDA C++: Bộ macro kiểm tra lỗi chuẩn sản xuất phân tách Launch Error vs Async Error
#include <cuda_runtime.h>
#include <cstdio>
#include <cstdlib>

#define CUDA_CHECK(call)                                                       \
    do {                                                                       \
        cudaError_t err__ = (call);                                            \
        if (err__ != cudaSuccess) {                                            \
            std::fprintf(stderr, "[CUDA FATAL] %s:%d -> %s (%d): %s\n",        \
                         __FILE__, __LINE__, #call,                            \
                         static_cast<int>(err__), cudaGetErrorString(err__));  \
            std::abort();                                                      \
        }                                                                      \
    } while (0)

#ifdef DEBUG_CUDA_SYNC
  #define CUDA_CHECK_KERNEL()                                                  \
      do {                                                                     \
          CUDA_CHECK(cudaGetLastError());                                      \
          CUDA_CHECK(cudaDeviceSynchronize());                                 \
      } while (0)
#else
  // Trong production chỉ bắt launch error để không phá vỡ tính bất đồng bộ của GPU
  #define CUDA_CHECK_KERNEL() CUDA_CHECK(cudaGetLastError())
#endif

__global__ void guarded_write(float* dst, int n) {
    int idx = blockIdx.x * blockDim.x + threadIdx.x;
    // device assert chỉ nên bật khi debug; nếu fail sẽ phát trap và làm hỏng CUDA context
    assert(dst != nullptr);
    if (idx < n) dst[idx] = static_cast<float>(idx);
}
```

### 1.2. OpenAI Triton: Static Assertions & Chế độ Giả lập CPU

Triton thừa hưởng tính bất đồng bộ của CUDA/ROCm backend (lỗi bất đồng bộ trên GPU thường chỉ nổi lên khi gọi `torch.cuda.synchronize()` hoặc bật biến môi trường `CUDA_LAUNCH_BLOCKING=1`). Tuy nhiên, Triton bổ sung hai lớp phòng vệ mạnh mẽ ngay trong ngôn ngữ:
- **`tl.static_assert(cond, msg)`**: kiểm tra bất biến tại thời điểm biên dịch AST/MLIR (ví dụ bắt buộc `BLOCK_SIZE` phải là lũy thừa của 2 hoặc kiểm tra chia hết).
- **`tl.device_assert(cond, msg)`**: kiểm tra tại runtime trên GPU (kích hoạt bằng `TRITON_DEBUG=1`). Đột phá lớn nhất trong quy trình gỡ lỗi của Triton là biến môi trường **`TRITON_INTERPRET=1`**: cho phép thực thi trực tiếp toàn bộ kernel Triton trên CPU bằng NumPy mà không cần biên dịch xuống GPU, giúp kỹ sư đặt `breakpoint()` của Python `pdb`, kiểm tra từng phần tử của khối tensor và phát hiện lỗi mặt nạ (masking bug) trong vài giây.

### 1.3. WebGPU WGSL: Validation Scopes & Robust Buffer Access

WebGPU thiết kế cơ chế báo lỗi phân tầng hiện đại không làm sập tiến trình chủ (trình duyệt hoặc ứng dụng desktop):
- Mọi lời gọi tạo pipeline hoặc ghi command encoder được bọc trong **Error Scopes** (`device.pushErrorScope('validation' | 'out-of-memory' | 'internal')` và `await device.popErrorScope()`).
- Lỗi biên dịch WGSL được truy vấn cấu trúc hóa (dòng, cột, mức độ `error`/`warning`/`info`) qua `await shaderModule.getCompilationInfo()`.
- Khi GPU bị treo (TDR) hoặc driver crash, promise `device.lost` sẽ hoàn tất với lý do cụ thể (`"destroyed"` hoặc `"unknown"`) để ứng dụng tái khởi tạo thiết bị sạch sẽ. Đặc biệt, WebGPU bắt buộc cơ chế **Robustness**: mọi truy cập mảng ngoài biên trong shader tự động bị kẹp chỉ số (clamp) hoặc trả về `0` thay vì gây segfault GPU hay rò rỉ dữ liệu tiến trình khác.

```typescript
// WebGPU TypeScript Host: Bắt lỗi biên dịch WGSL và Validation Scope bất đồng bộ
async function compileComputePipelineSafe(
    device: GPUDevice,
    wgslCode: string,
    entryPoint: string
): Promise<GPUComputePipeline> {
    device.pushErrorScope('validation');
    device.pushErrorScope('internal');

    const shaderModule = device.createShaderModule({ code: wgslCode });
    const compInfo = await shaderModule.getCompilationInfo();
    for (const msg of compInfo.messages) {
        const loc = `${msg.lineNum}:${msg.linePos}`;
        if (msg.type === 'error') {
            throw new Error(`WGSL Compile Error at ${loc}: ${msg.message}`);
        }
        console.warn(`WGSL ${msg.type} at ${loc}: ${msg.message}`);
    }

    const pipeline = await device.createComputePipelineAsync({
        layout: 'auto',
        compute: { module: shaderModule, entryPoint },
    });

    const internalErr = await device.popErrorScope();
    const validationErr = await device.popErrorScope();
    if (validationErr || internalErr) {
        throw new Error(`WebGPU Pipeline Error: ${validationErr?.message ?? internalErr?.message}`);
    }
    return pipeline;
}
```

## 2. Hệ thống Module, Liên kết Thiết bị (Device Linking) & Phân phối Nhị phân

### 2.1. CUDA: Whole-Program vs Separable Compilation & Fatbin

Mặc định, `nvcc` biên dịch từng đơn vị dịch (translation unit `.cu`) theo chế độ **Whole-Program Compilation**: toàn bộ hàm `__device__` mà một kernel gọi phải nằm sẵn trong cùng tệp hoặc qua `#include` header. Đây là lý do các thư viện cốt lõi của NVIDIA (**CCCL** — gồm Thrust, CUB, libcudacxx — và **CUTLASS**) đều theo kiến trúc **header-only** để trình biên dịch inline toàn bộ, loại bỏ hoàn toàn chi phí lời gọi hàm ABI.

Khi dự án lớn cần tách hàm `__device__` ra nhiều tệp `.cu` hoặc thư viện tĩnh `.a`, kỹ sư phải bật **Separable Compilation** (`-rdc=true` / `--relocatable-device-code=true`) và dùng bộ liên kết `nvlink` ở bước cuối. Tuy nhiên, nếu không bật thêm **Device Link-Time Optimization (`-dlto`)**, việc gọi hàm xuyên đơn vị biên dịch sẽ ngăn cản tối ưu hóa thanh ghi và làm giảm 15–40% hiệu năng. Về đóng gói đa kiến trúc, tệp thực thi CUDA chứa một **Fatbin** nhúng đồng thời mã máy **SASS** cho các kiến trúc mục tiêu phổ biến (ví dụ `sm_80`, `sm_89`, `sm_90a`, `sm_100a`) cộng thêm một bản mã trung gian **PTX** (ví dụ `compute_90`) để driver tương lai tự động biên dịch JIT (PTX JIT) khi chạy trên thế hệ GPU mới hơn. Lưu ý hậu tố **`a`** (architecture-specific, như `sm_90a` của Hopper hay `sm_100a` của Blackwell) mở khóa các lệnh đặc thù như WGMMA/TMA nhưng **không** tương thích ngược hay xuôi với các thế hệ SM khác.

### 2.2. Triton: Modular Python Composition & AOT Compilation

Trong Triton, đơn vị module chính là module Python thông thường: một hàm `@triton.jit` có thể gọi bất kỳ hàm `@triton.jit` nào khác được import từ tệp Python khác, và trình biên dịch sẽ nội tuyến đệ quy ở tầng AST trước khi hạ xuống MLIR. Để tích hợp vào hệ thống suy luận C++/Rust không phụ thuộc Python runtime, Triton cung cấp công cụ **AOT Compilation (`triton.tools.compile`)** sinh ra cặp tệp `.h` / `.c` chứa mảng byte nhị phân `.cubin` và hàm C launcher gọi trực tiếp CUDA Driver API (`cuLaunchKernel`).

### 2.3. WebGPU WGSL: Từ Thiếu hụt `#include` đến Chuẩn Cộng đồng WESL

Đặc tả lõi WGSL của W3C cố ý **không** định nghĩa lệnh `#include` hay hệ thống `import` đa tệp để giữ trình biên dịch nhúng trong trình duyệt đơn giản và không dính líu đến hệ thống tệp tin/mạng. Để khắc phục khoảng trống này trong các dự án lớn (như engine đồ họa Bevy, Burn AI framework, WebLLM), hệ sinh thái đã chuẩn hóa xoay quanh **WESL (WebGPU Extended Shading Language)** và công cụ **`naga-oil`**, cung cấp cú pháp `import pkg::math::softmax;`, biên dịch có điều kiện `@if(USE_F16)` và đóng gói thành một mô-đun WGSL chuẩn hợp lệ trước khi đẩy vào `createShaderModule`.

## 3. Build, Kiểm thử & Profiling Toolchain Chuẩn 2026

Hệ sinh thái công cụ GPU năm 2026 đã thoát khỏi thời kỳ viết Makefile thủ công để bước vào kỷ nguyên tích hợp sâu với CMake hiện đại, trình phân tích phần cứng tự động và bộ kiểm lỗi bộ nhớ chuyên dụng:

```bash
# 1. CMake + NVCC: Biên dịch đa kiến trúc với LTO thiết bị và thông tin thanh ghi
nvcc -O3 -std=c++20 --use_fast_math -dlto \
  -gencode arch=compute_89,code=sm_89 \
  -gencode arch=compute_90a,code=sm_90a \
  -gencode arch=compute_90,code=compute_90 \
  --ptxas-options=-v -lineinfo \
  gemm_kernel.cu -o gemm_bench

# 2. Compute Sanitizer: Bắt lỗi out-of-bounds, shared memory race và barrier bug
compute-sanitizer --tool memcheck ./gemm_bench
compute-sanitizer --tool racecheck ./gemm_bench
compute-sanitizer --tool synccheck ./gemm_bench

# 3. Nsight Compute (ncu) & Nsight Systems (nsys): Đo Roofline, Stall Reasons & Timeline
nsys profile -t cuda,nvtx,osrt -o trace_timeline ./gemm_bench
ncu --set full --section SpeedOfLight --section MemoryWorkloadAnalysis \
    --section WarpStateStats -o kernel_report ./gemm_bench

# 4. Triton Debugging & Profiling trên CPU/GPU và kiểm thử WGSL bằng Naga/Tint CLI
TRITON_INTERPRET=1 pytest tests/test_flash_attn.py -k "test_causal_mask"
naga --validate shaders/reduce_sum.wgsl
tint --format spv shaders/reduce_sum.wgsl -o reduce_sum.spv
```

- **Chẩn đoán đúng sai (Correctness)**: Không bao giờ đoán lỗi bộ nhớ GPU bằng `printf`. Bộ công cụ **`compute-sanitizer`** của NVIDIA cung cấp 4 chế độ bắt buộc trong CI: `memcheck` (OOB/misaligned/leak), `racecheck` (data hazard trên Shared Memory khi thiếu `__syncthreads()`), `initcheck` (đọc bộ nhớ chưa khởi tạo) và `synccheck` (phát hiện warp divergence tại barrier).
- **Phân tích hiệu năng (Profiling)**: Quy trình chuẩn luôn đi theo hai bước: dùng **Nsight Systems (`nsys`)** ở mức vĩ mô để tìm khoảng trống giữa các kernel (CPU launch overhead, đồng bộ hóa không cần thiết, truyền PCIe chưa chồng lấp); sau đó dùng **Nsight Compute (`ncu`)** ở mức vi mô trên từng kernel để xem biểu đồ **Roofline** (Compute-bound vs Memory-bound), tỷ lệ trúng L1/L2 Cache, số lượng Shared Memory Bank Conflicts và phân bố **Warp Stall Reasons** (ví dụ `Stall Long Scoreboard` báo hiệu đang chờ HBM, còn `Stall Short Scoreboard` báo hiệu chờ Shared Memory hoặc thanh ghi phụ thuộc). Với Triton, **Proton** (trình profiler chính thức tích hợp trong repo Triton từ 2024–2026) đo trực tiếp thời gian từng kernel theo ngữ cảnh PyTorch/Triton và xuất báo cáo dạng Chrome Trace/Hatchet.

:::modern2026 Sự hội tụ của Toolchain GPU 2026: CUTLASS CuTe/DSL, Triton 3.x & WebGPU Native | status=evolved
Giai đoạn 2024–2026 chứng kiến ba chuyển dịch kiến trúc lớn trong chuỗi công cụ GPU:
1. **CUDA & CUTLASS 3.x/4.x (CuTe & Python DSL)**: NVIDIA thống nhất các thư viện cốt lõi vào **CCCL** (CUDA Core Compute Libraries) và giới thiệu **CuTe** (algebra về Layout và Tensor Tiling) cùng **CuTe DSL trong Python**, cho phép viết kernel cấp thấp gần sát phần cứng Hopper/Blackwell mà không cần chịu đựng hàng nghìn dòng lỗi template C++ khó đọc. Ngoài ra, **CUDA Tile** và các cải tiến của `nvcc` 12.x/13.x rút ngắn thời gian biên dịch template tới 30–50%.
2. **OpenAI Triton 3.x & Đa nền tảng**: Triton không còn gắn chặt với NVIDIA PTX mà đã trưởng thành thành trình biên dịch đa đích qua MLIR: backend **AMD ROCm (CDNA3/CDNA4 MI300X/MI350X)**, backend **Intel XPU**, và tích hợp sâu làm bộ sinh mã mặc định cho **`torch.compile` (TorchInductor)** cũng như các hệ thống suy luận LLM (vLLM, SGLang). Bên cạnh đó, **Helion** (ngôn ngữ DSL cấp cao hơn của PyTorch dịch sang Triton) bắt đầu giảm bớt gánh nặng tự viết cấu hình autotune thủ công.
3. **WebGPU & WGSL bước ra khỏi trình duyệt**: Bên cạnh việc WebGPU đã trở thành chuẩn phổ cập trên Chrome, Edge, Safari và Firefox, hai runtime C++/Rust độc lập là **Google Dawn** (dùng trình biên dịch `tint`) và **`wgpu`** (dùng `naga`) đã biến WGSL thành ngôn ngữ compute đa nền tảng (chạy native trên Windows/macOS/Linux/Android/iOS) cho các framework AI cục bộ như **llama.cpp**, **ONNX Runtime WebGPU**, **MLC-LLM** và **Burn** — đặc biệt với phần mở rộng `subgroups` và `f16` giúp thu hẹp đáng kể khoảng cách hiệu năng với Metal và Vulkan thuần túy.
:::

Sau khi nắm vững cú pháp, idioms và chuỗi công cụ vận hành, Chương 4 sẽ mổ xẻ tầng sâu nhất của chuyên đề: cách những dòng mã CUDA, Triton và WGSL thực sự biến hóa thành mã máy SASS/MLIR, cách phần cứng SIMT lập lịch 32 luồng trên SM, và toán học đằng sau hiện tượng Memory Coalescing, Bank Conflicts và Occupancy.
