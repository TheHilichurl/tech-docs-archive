# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu Chương 1 giải quyết bài toán diễn đạt dữ liệu và phép tính trên một phần tử hay một thanh ghi, thì Chương 2 tập trung vào **bản sắc kiến trúc** của từng ngôn ngữ GPU: cách phối hợp hàng nghìn luồng để tái sử dụng dữ liệu trên SRAM, cách đánh thức các khối tính toán ma trận chuyên dụng (Tensor Cores), cách loại bỏ chi phí khởi chạy kernel từ CPU, và cách trình biên dịch tự động hóa việc tìm kiếm cấu hình thực thi tối ưu. Đây chính là ranh giới phân biệt mã GPU "chạy đúng" với mã GPU đạt 80–95% đỉnh hiệu năng phần cứng (Peak FLOPS / HBM Bandwidth).

## 1. CUDA C++: Phân cấp Chỉ số, Warp Primitives & Tensor Cores

CUDA C++ bộc lộ trực tiếp toàn bộ cấu trúc phân cấp phần cứng của GPU NVIDIA qua bốn tầng: **Thread** → **Warp (32 luồng)** → **Thread Block (CTA)** → **Thread Block Cluster (Hopper+)** → **Grid**.

### 1.1. Shared Memory Tiling & Warp-Level Reductions

Mẫu thiết kế kinh điển nhất của CUDA là đưa dữ liệu từ HBM (độ trễ ~400–600 chu kỳ) lên Shared Memory SRAM (độ trễ ~20–30 chu kỳ), đồng bộ hóa bằng `__syncthreads()`, rồi tính toán nhiều lần trước khi ghi ngược ra HBM. Tuy nhiên, ở cấp độ nội bộ 32 luồng (Warp), việc dùng Shared Memory vẫn còn dư thừa. CUDA cung cấp các **Warp-Level Primitives** (`__shfl_down_sync`, `__shfl_xor_sync`, `__ballot_sync`) cho phép các luồng trong cùng một warp trao đổi trực tiếp giá trị trong **Register File** chỉ tốn 1–2 chu kỳ xung nhịp mà không cần dùng một byte SRAM nào và không cần barrier toàn block. Lưu ý kể từ kiến trúc Volta (SM 7.0) với cơ chế **Independent Thread Scheduling**, mọi lệnh warp primitive đều bắt buộc truyền tham số `mask` (ví dụ `0xffffffff`) để xác định rõ các luồng tham gia đồng bộ.

### 1.2. Tensor Cores: Từ WMMA đến Hopper WGMMA & TMA

Trên GPU hiện đại (Ampere, Hopper, Blackwell), phần lớn công suất tính toán (ví dụ ~989 TFLOPS FP16 dense trên H100) không nằm ở các lõi CUDA (SIMT ALU) mà nằm ở **Tensor Cores** — các đơn vị nhân-cộng ma trận (MMA) chuyên biệt.
- Ở tầng dễ tiếp cận, CUDA cung cấp API `nvcuda::wmma` (Warp Matrix Multiply-Accumulate) thao tác trên các mảnh ma trận (`fragment`) phân bổ ngầm trên 32 thanh ghi của một warp.
- Ở tầng tối đa hiệu năng trên Hopper (SM 9.0) và Blackwell (SM 10.0), mô hình chuyển sang **WGMMA (Warpgroup MMA)** phối hợp đồng thời 4 warp (128 luồng) đọc trực tiếp toán hạng từ Shared Memory mà không phải nạp qua thanh ghi, kết hợp với **TMA (Tensor Memory Accelerator)** — đơn vị DMA phần cứng nạp khối tensor 2D/3D bất đồng bộ từ HBM vào Shared Memory qua lệnh `cp.async.bulk.tensor` được điều phối bởi đối tượng `cuda::barrier` (mbarrier).

```cpp
// CUDA C++: Kết hợp Warp Shuffle Reduction, WMMA Tensor Core và CUDA Graphs capture
#include <cuda_runtime.h>
#include <mma.h>
using namespace nvcuda;

// 1. Idiom Warp-level Reduction không dùng Shared Memory
__device__ __forceinline__ float warp_reduce_sum(float val) {
    constexpr unsigned FULL_MASK = 0xffffffffu;
    #pragma unroll
    for (int offset = 16; offset > 0; offset >>= 1) {
        val += __shfl_down_sync(FULL_MASK, val, offset);
    }
    return val;
}

// 2. Idiom Tensor Core WMMA 16x16x16 (FP16 input -> FP32 accumulate)
__global__ void wmma_gemm_tile_kernel(
    const half* __restrict__ A,
    const half* __restrict__ B,
    float* __restrict__ C,
    int M, int N, int K
) {
    int warpM = (blockIdx.x * blockDim.x + threadIdx.x) / 32;
    int warpN = blockIdx.y * blockDim.y + threadIdx.y;

    wmma::fragment<wmma::matrix_a, 16, 16, 16, half, wmma::row_major> a_frag;
    wmma::fragment<wmma::matrix_b, 16, 16, 16, half, wmma::col_major> b_frag;
    wmma::fragment<wmma::accumulator, 16, 16, 16, float> acc_frag;
    wmma::fill_fragment(acc_frag, 0.0f);

    for (int k = 0; k < K; k += 16) {
        int aRow = warpM * 16;
        int bCol = warpN * 16;
        if (aRow < M && bCol < N && k < K) {
            wmma::load_matrix_sync(a_frag, A + aRow * K + k, K);
            wmma::load_matrix_sync(b_frag, B + bCol * K + k, K);
            wmma::mma_sync(acc_frag, a_frag, b_frag, acc_frag);
        }
    }
    int cRow = warpM * 16, cCol = warpN * 16;
    if (cRow < M && cCol < N) {
        wmma::store_matrix_sync(C + cRow * N + cCol, acc_frag, N, wmma::mem_row_major);
    }
}

// 3. Idiom CUDA Graphs: Gộp chuỗi kernel nhỏ thành một đồ thị thực thi duy nhất
void launch_captured_graph(cudaStream_t stream, void (*step_fn)(cudaStream_t)) {
    cudaGraph_t graph;
    cudaGraphExec_t instance;

    cudaStreamBeginCapture(stream, cudaStreamCaptureModeGlobal);
    step_fn(stream); // Chuỗi hàng chục kernel nhỏ (ví dụ decode token LLM)
    cudaStreamEndCapture(stream, &graph);

    cudaGraphInstantiate(&instance, graph, nullptr, nullptr, 0);
    // Tái phát đồ thị chỉ tốn ~2-3 microsecond overhead thay vì 5-15 us mỗi kernel
    cudaGraphLaunch(instance, stream);
    cudaStreamSynchronize(stream);

    cudaGraphExecDestroy(instance);
    cudaGraphDestroy(graph);
}
```

### 1.3. CUDA Streams & CUDA Graphs

Mỗi lần CPU gọi `kernel<<<grid, block, smem, stream>>>(...)`, driver phải ghi gói lệnh vào hàng đợi đẩy (pushbuffer) qua PCIe, tiêu tốn khoảng 5–15 microsecond. Với các tác vụ suy luận LLM (decode từng token với batch nhỏ), thời gian thực thi mỗi kernel chỉ 3–8 microsecond khiến GPU bị **CPU launch-bound** (ngồi chờ lệnh từ CPU). **CUDA Graphs** giải quyết triệt để vấn đề này bằng cơ chế Stream Capture: ghi lại toàn bộ đồ thị phụ thuộc DAG của các kernel và phép copy một lần, biên dịch thành `cudaGraphExec_t`, sau đó kích hoạt toàn bộ hàng trăm kernel chỉ bằng một lần gọi `cudaGraphLaunch` duy nhất (và cập nhật tham số con trỏ động qua `cudaGraphExecKernelNodeSetParams` mà không cần dựng lại đồ thị).

## 2. OpenAI Triton: Lập trình Hướng Khối (Block/Tile SPMD) & Autotuning

Nếu CUDA yêu cầu kỹ sư quản lý thủ công ba bài toán cực khó đồng thời — (1) căn chỉnh coalescing cho từng luồng, (2) bố cục swizzling trong Shared Memory để tránh 32-bank conflict, và (3) chồng lấp đường ống nạp bộ nhớ với phép tính Tensor Core — thì **OpenAI Triton** lật ngược mô hình lập trình: **chương trình Triton không nhìn thấy từng luồng (`threadIdx`), mà chỉ nhìn thấy các Khối/Ô (Tiles/Blocks)**.

Trong Triton, mỗi thực thể chạy song song (`program_id`) tương ứng với một Thread Block (CTA) trên phần cứng. Khi lập trình viên viết `acc = tl.dot(a, b, acc)` trên hai khối `[BLOCK_M, BLOCK_K]` và `[BLOCK_K, BLOCK_N]`, trình biên dịch Triton tự động:
1. Phân bổ dữ liệu khối vào Shared Memory với mẫu **swizzling (XOR bank permutation)** để triệt tiêu xung đột bank SRAM.
2. Ánh xạ `tl.dot` thành chuỗi lệnh Tensor Core (`mma.sync` trên Ampere hoặc `wgmma.mma_async` trên Hopper).
3. Chèn **Software Pipelining** (chồng lấp vòng lặp nạp khối `k+1` bằng `cp.async`/TMA trong khi Tensor Core đang tính khối `k`) chỉ bằng một tham số cấu hình `num_stages=3` hoặc `4`.

Idiom độc bản nhất của Triton là kết hợp **L2 Cache Swizzling (Group-M ordering)** trong phép nhân ma trận GEMM với bộ **`@triton.autotune`**. Thay vì duyệt các khối đầu ra `C[m, n]` theo hàng ngang (khiến ma trận `B` bị đẩy khỏi L2 Cache liên tục), Triton nhóm `GROUP_SIZE_M` hàng lại thành một dải dọc để tối đa hóa tỉ lệ trúng L2 Cache (L2 hit rate).

```python
# OpenAI Triton: GEMM chuẩn sản xuất với Autotune, L2 Swizzling và tl.dot Tensor Core
import triton
import triton.language as tl

@triton.autotune(
    configs=[
        triton.Config({'BLOCK_M': 128, 'BLOCK_N': 256, 'BLOCK_K': 64, 'GROUP_M': 8}, num_stages=3, num_warps=8),
        triton.Config({'BLOCK_M': 128, 'BLOCK_N': 128, 'BLOCK_K': 32, 'GROUP_M': 8}, num_stages=4, num_warps=4),
        triton.Config({'BLOCK_M': 64,  'BLOCK_N': 128, 'BLOCK_K': 32, 'GROUP_M': 8}, num_stages=4, num_warps=4),
    ],
    key=['M', 'N', 'K'],
)
@triton.jit
def matmul_triton_kernel(
    a_ptr, b_ptr, c_ptr,
    M, N, K,
    stride_am, stride_ak,
    stride_bk, stride_bn,
    stride_cm, stride_cn,
    BLOCK_M: tl.constexpr, BLOCK_N: tl.constexpr, BLOCK_K: tl.constexpr,
    GROUP_M: tl.constexpr,
):
    # L2 Cache Swizzling: nhóm các block theo chiều M để tăng tái sử dụng tile B trong L2
    pid = tl.program_id(axis=0)
    num_pid_m = tl.cdiv(M, BLOCK_M)
    num_pid_n = tl.cdiv(N, BLOCK_N)
    num_pid_in_group = GROUP_M * num_pid_n
    group_id = pid // num_pid_in_group
    first_pid_m = group_id * GROUP_M
    group_size_m = min(num_pid_m - first_pid_m, GROUP_M)
    pid_m = first_pid_m + ((pid % num_pid_in_group) % group_size_m)
    pid_n = (pid % num_pid_in_group) // group_size_m

    # Khởi tạo Block Pointers hiện đại (tự động xử lý stride & bounds)
    a_block_ptr = tl.make_block_ptr(
        base=a_ptr, shape=(M, K), strides=(stride_am, stride_ak),
        offsets=(pid_m * BLOCK_M, 0), block_shape=(BLOCK_M, BLOCK_K), order=(1, 0)
    )
    b_block_ptr = tl.make_block_ptr(
        base=b_ptr, shape=(K, N), strides=(stride_bk, stride_bn),
        offsets=(0, pid_n * BLOCK_N), block_shape=(BLOCK_K, BLOCK_N), order=(1, 0)
    )

    acc = tl.zeros((BLOCK_M, BLOCK_N), dtype=tl.float32)
    for _ in range(0, tl.cdiv(K, BLOCK_K)):
        a = tl.load(a_block_ptr, boundary_check=(0, 1))
        b = tl.load(b_block_ptr, boundary_check=(0, 1))
        acc = tl.dot(a, b, acc)  # Tự động ánh xạ xuống Tensor Core MMA
        a_block_ptr = tl.advance(a_block_ptr, (0, BLOCK_K))
        b_block_ptr = tl.advance(b_block_ptr, (BLOCK_K, 0))

    c_block_ptr = tl.make_block_ptr(
        base=c_ptr, shape=(M, N), strides=(stride_cm, stride_cn),
        offsets=(pid_m * BLOCK_M, pid_n * BLOCK_N), block_shape=(BLOCK_M, BLOCK_N), order=(1, 0)
    )
    tl.store(c_block_ptr, acc.to(tl.float16), boundary_check=(0, 1))
```

:::concept So sánh Quyền kiểm soát: Thread-Centric (CUDA/WGSL) vs Tile-Centric (Triton)
Trong mô hình **Thread-Centric** (CUDA, WGSL), lập trình viên định nghĩa hành vi của một luồng đơn lẻ `t` và suy luận hành vi tập thể của khối qua chỉ số `threadIdx` cùng các rào chắn `__syncthreads()`/`workgroupBarrier()`. Ưu điểm là kiểm soát tuyệt đối từng chu kỳ lệnh và cấu trúc bất quy tắc (như duyệt cây, đồ thị thưa, hay thuật toán băm). Trong mô hình **Tile-Centric** (Triton), lập trình viên định nghĩa phép toán đại số trên các mảng khối kích thước lũy thừa của 2 (`[128, 64]`). Trình biên dịch giữ quyền phân rã các phép toán đó thành thanh ghi, Shared Memory và đồng bộ warp. Sự đánh đổi rất rõ: Triton giúp viết một kernel FlashAttention hoặc Fused LayerNorm đạt 85–95% hiệu năng CUTLASS chỉ với 1/10 số dòng mã, nhưng gần như bất lực nếu bài toán đòi hỏi cấu trúc dữ liệu không đồng nhất theo từng luồng (per-thread irregular data structures).
:::

## 3. WebGPU WGSL: Bind Groups, Uniformity Analysis & Subgroups

WebGPU WGSL được thiết kế cho môi trường sandbox đa nhà cung cấp (NVIDIA, AMD, Intel, Apple, Qualcomm). Do đó, các idioms đặc trưng của WGSL tập trung vào **tính xác định an toàn (deterministic safety)** và **tính di động qua lớp trừu tượng tài nguyên**:

1. **Mô hình Tài nguyên `@group` / `@binding`**: Khác với CUDA truyền con trỏ trực tiếp làm tham số hàm kernel, shader WGSL khai báo các khe gắn tài nguyên ở mức module. Nhóm `@group(0)` thường chứa các buffer ít thay đổi (như trọng số mô hình), còn `@group(1)` chứa dữ liệu thay đổi theo từng lượt gọi (activation/uniforms), giúp giảm chi phí tái gắn descriptor set ở tầng Vulkan/D3D12/Metal.
2. **Phân tích Tính đồng nhất Tĩnh (Static Uniformity Analysis)**: Đây là một tính năng biên dịch độc nhất của WGSL. Trong CUDA, nếu lập trình viên vô tình đặt `__syncthreads()` bên trong một nhánh `if (threadIdx.x < N)` khiến một số luồng không bao giờ đi tới barrier, GPU sẽ bị **treo cứng (deadlock)** và hệ điều hành phải reset driver (TDR timeout). Trình biên dịch WGSL (Tint/Naga) chạy bộ phân tích dòng dữ liệu tĩnh để **từ chối biên dịch** ngay lập tức bất kỳ shader nào gọi `workgroupBarrier()`, `storageBarrier()` hoặc `subgroupAdd()` trong một luồng điều khiển không đồng nhất (non-uniform control flow).
3. **Subgroup Operations (Cập nhật WebGPU 2024–2026)**: Tương đương với Warp Primitives trong CUDA và Wave Intrinsics trong HLSL, phần mở rộng `enable subgroups;` mở khóa các hàm `subgroupAdd`, `subgroupMax`, `subgroupShuffleDown` và biến dựng sẵn `@builtin(subgroup_size)` (32 trên NVIDIA/Apple, 32 hoặc 64 trên AMD, 8–32 trên Intel) — giúp tăng tốc 2–4 lần các kernel Reduction, Softmax và Quantized MatMul (Q4_K_M của LLM chạy cục bộ trên trình duyệt).

```wgsl
// WebGPU WGSL: Shared Workgroup Tiling + Subgroups Reduction + Uniformity-safe Barrier
enable subgroups;

const WG_SIZE: u32 = 256u;

@group(0) @binding(0) var<storage, read> src: array<f32>;
@group(0) @binding(1) var<storage, read_write> partial_sums: array<f32>;

// Tối đa 256 / 8 = 32 subgroups trong 1 workgroup (an toàn cả trên Intel subgroup=8)
var<workgroup> sg_scratch: array<f32, 32>;

@compute @workgroup_size(WG_SIZE, 1, 1)
fn reduce_sum(
    @builtin(global_invocation_id) gid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>,
    @builtin(workgroup_id) wgid: vec3<u32>,
    @builtin(subgroup_invocation_id) sg_lane: u32,
    @builtin(subgroup_size) sg_size: u32,
) {
    let n = arrayLength(&src);
    // Lưu ý: KHÔNG return sớm trước workgroupBarrier() để thỏa mãn Uniformity Analysis!
    let val = select(0.0, src[gid.x], gid.x < n);

    // Pha 1: Cộng dồn ngay trên thanh ghi nội bộ của từng subgroup (warp/wavefront)
    let sg_sum = subgroupAdd(val);
    let sg_id = lid.x / sg_size;

    if (sg_lane == 0u) {
        sg_scratch[sg_id] = sg_sum;
    }
    workgroupBarrier(); // Bắt buộc nằm ở luồng điều khiển đồng nhất (uniform)

    // Pha 2: Subgroup đầu tiên cộng dồn kết quả của các subgroup trong workgroup
    let num_sgs = WG_SIZE / sg_size;
    if (sg_id == 0u) {
        let partial = select(0.0, sg_scratch[sg_lane], sg_lane < num_sgs);
        let block_sum = subgroupAdd(partial);
        if (sg_lane == 0u) {
            partial_sums[wgid.x] = block_sum;
        }
    }
}
```

Nhìn xuyên suốt ba ví dụ trên, có thể thấy một nguyên lý bất biến: cú pháp đặc trưng của ngôn ngữ GPU luôn xoay quanh việc **tổ chức hợp tác đa tầng** (Warp/Subgroup → Workgroup/Block → Grid) và **nén chi phí điều phối** (CUDA Graphs, Triton Autotune/Software Pipelining, WGSL Bind Groups). Ở Chương 3, chúng ta sẽ khảo sát mặt trận vận hành thực tế: cơ chế bắt lỗi bất đồng bộ, kiến trúc module/linking và hệ sinh thái toolchain chuẩn năm 2026.
