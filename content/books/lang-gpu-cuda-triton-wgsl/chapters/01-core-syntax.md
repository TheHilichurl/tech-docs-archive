# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Lập trình GPU hiện đại không còn là một ngôn ngữ đơn lẻ mà là một phổ ba tầng trừu tượng cùng ánh xạ xuống phần cứng song song dữ liệu (SIMT/SIMD): **CUDA C++** kiểm soát trực tiếp từng luồng (thread-level) và thanh ghi phần cứng NVIDIA; **OpenAI Triton** nâng trừu tượng lên mức khối/ô dữ liệu (tile/block-level) nhúng trong Python; và **W3C WebGPU WGSL** cung cấp cú pháp kiểu Rust với an toàn bộ nhớ nghiêm ngặt (bounds-checked) chạy đa nền tảng trên Vulkan, Metal, Direct3D 12 và trình duyệt. Chương này cô đọng toàn bộ xương sống cú pháp của ba ngôn ngữ theo lăng kính trình biên dịch: không gian địa chỉ, hệ kiểu phần cứng, cấu trúc bộ nhớ, luồng điều khiển phi phân nhánh và cơ chế đa hình tĩnh.

## 1. Biến, Bất biến & Không gian Địa chỉ (Address Spaces)

Khác với CPU có không gian địa chỉ phẳng (flat virtual address space), cú pháp khai báo biến trong lập trình GPU bắt buộc gắn liền với **phân cấp bộ nhớ vật lý (memory hierarchy)**. Một biến cục bộ không có bộ bổ nghĩa trong CUDA được trình biên dịch `ptxas` cấp phát vào **Register File** cực nhanh; nhưng nếu tràn (spill) hoặc bị lấy địa chỉ động (`&arr[i]`), nó sẽ lặng lẽ rơi xuống **Local Memory** thực chất nằm trên DRAM/HBM chậm gấp hàng trăm lần.

- **CUDA C++**: Sử dụng bộ bổ nghĩa không gian địa chỉ (`__device__`, `__shared__`, `__constant__`, `__managed__`) và tính bất biến chuẩn C++ (`const`, `constexpr`, `__restrict__`). Từ khóa `__restrict__` trên con trỏ đầu vào cực kỳ quan trọng: nó cam kết không có hiện tượng trùng bí danh (pointer aliasing), cho phép trình biên dịch sinh lệnh đọc chỉ-đọc `LDG` đi qua đường ống Read-Only Data Cache (trước đây là Texture Cache).
- **OpenAI Triton**: Khai báo biến tuân theo cú pháp Python SSA (Static Single Assignment) sau khi đi qua bộ phân tích AST. Không có từ khóa `__shared__` tường minh vì trình biên dịch Triton tự động hạ (lower) các phép `tl.load` của khối tensor sang Shared Memory SRAM và tạo bộ đệm vòng (double/multi-buffering) theo tham số `num_stages`. Mọi hằng số biên dịch (như kích thước tile `BLOCK_M`) phải được chú thích kiểu `tl.constexpr` để trình biên dịch thực hiện gấp hằng (constant folding) và trải vòng lặp (loop unrolling) trước khi sinh MLIR.
- **WebGPU WGSL**: Áp dụng cú pháp tường minh kiểu Rust phân tách chặt `const` (hằng thời điểm biên dịch), `override` (hằng chuyên biệt hóa thời điểm tạo pipeline — specialization constant), `let` (giá trị bất biến tại runtime, tương đương thanh ghi SSA) và `var<address_space, access_mode>` cho biến khả biến. Các không gian địa chỉ hợp lệ gồm `function`, `private` (theo từng luồng), `workgroup` (SRAM dùng chung trong nhóm luồng), `uniform` (bộ nhớ hằng chỉ đọc có kích thước giới hạn) và `storage` (Global VRAM hỗ trợ `read` hoặc `read_write`).

## 2. Hệ Kiểu Vô hướng, Vector & Kiểu Chính xác Thấp (Low-Precision Types)

Băng thông bộ nhớ HBM luôn là nút thắt cổ chai lớn hơn năng lực tính toán dấu phẩy động (Arithmetic Intensity thấp). Do đó, hệ kiểu của ngôn ngữ GPU tập trung vào hai trụ cột: **kiểu chính xác thấp** (FP16, BF16, TF32, FP8, FP4) để nhân đôi/nhân bốn thông lượng Tensor Core và giảm lưu lượng HBM; cùng **kiểu vector đóng gói (packed vector types)** như `float4` (128-bit) trong CUDA hay `vec4<f32>` trong WGSL để ép trình biên dịch sinh lệnh nạp/ghi rộng `LDG.E.128` / `STG.E.128`.

| Nhóm kiểu | CUDA C++ (`cuda_fp16.h`, `cuda_fp8.h`) | OpenAI Triton (`triton.language`) | WebGPU WGSL (W3C Spec) |
| :--- | :--- | :--- | :--- |
| Số nguyên & chỉ số | `int32_t`, `uint32_t`, `int64_t`, `size_t` | `tl.int32`, `tl.uint32`, `tl.int64` | `i32`, `u32` (không có `i64` cốt lõi) |
| Dấu phẩy động chuẩn | `float` (FP32), `double` (FP64) | `tl.float32`, `tl.float64` | `f32` (không có `f64` cốt lõi) |
| Bán chính xác (16-bit) | `__half` (`half2`), `__nv_bfloat16` | `tl.float16`, `tl.bfloat16` | `f16` (cần `enable f16;`) |
| Siêu thấp (8-bit / AI) | `__nv_fp8_e4m3`, `__nv_fp8_e5m2` | `tl.float8e4nv`, `tl.float8e5` | Chưa hỗ trợ gốc (phải tự unpack `u32`) |
| Vector đóng gói | `float4`, `int4`, `__half2` | Khối tensor 1D/2D (`[BLOCK_M, BLOCK_N]`) | `vec2<T>`, `vec3<T>`, `vec4<T>`, `mat4x4<f32>` |

Đáng chú ý, WGSL loại bỏ hoàn toàn kiểu `f64` và `i64` khỏi đặc tả lõi để đảm bảo tính tương thích trên GPU di động (Apple Silicon, Mali, Adreno) và tránh gánh nặng mô phỏng phần mềm. Ngược lại, CUDA C++ cung cấp nguyên thủy đóng gói SIMD trong từng thanh ghi 32-bit như `__hadd2(__half2, __half2)` giúp thực hiện hai phép cộng FP16 trong một chu kỳ xung nhịp của ALU đơn.

```cpp
// CUDA C++: Khai báo kiểu chính xác thấp, vector hóa 128-bit và pointer restriction
#include <cuda_fp16.h>
#include <cuda_bf16.h>
#include <cuda_fp8.h>

struct alignas(16) ParticleSoA {
    float* __restrict__ pos_x;
    float* __restrict__ pos_y;
    __nv_bfloat16* __restrict__ weights;
};

__device__ __forceinline__ float4 load_vec4_ro(const float* __restrict__ ptr, int idx) {
    // Ép kiểu sang float4 (16-byte aligned) để sinh lệnh LDG.E.128 thay vì 4 lệnh LDG.E.32
    const float4* vptr = reinterpret_cast<const float4*>(ptr);
    return __ldg(vptr + idx);
}

__global__ void fused_bias_relu_fp16(
    const __half* __restrict__ x,
    const __half* __restrict__ bias,
    __half* __restrict__ out,
    int n_elements
) {
    int tid = (blockIdx.x * blockDim.x + threadIdx.x) * 2;
    if (tid + 1 < n_elements) {
        // Xử lý đóng gói 2 phần tử FP16 trên mỗi luồng (half2 SIMD)
        __half2 vx = *reinterpret_cast<const __half2*>(x + tid);
        __half2 vb = *reinterpret_cast<const __half2*>(bias + tid);
        __half2 sum = __hadd2(vx, vb);
        __half2 zero = __float2half2_rn(0.0f);
        *reinterpret_cast<__half2*>(out + tid) = __hmax2(sum, zero);
    }
}
```

## 3. Con trỏ, Slice, Tensor Descriptor & Cấu trúc Bộ nhớ

Sự khác biệt triết lý sâu sắc nhất giữa ba hệ sinh thái nằm ở cách truy cập vùng nhớ mảng và xử lý điều kiện biên (boundary checks):

1. **CUDA C++ (Raw Pointers & Manual Alignment)**: Dùng con trỏ trần kiểu C (`T*`). Lập trình viên chịu toàn bộ trách nhiệm về căn chỉnh địa chỉ (ví dụ: ép kiểu sang `float4*` khi địa chỉ không chia hết cho 16 byte sẽ gây lỗi phần cứng `cudaErrorMisalignedAddress`) và tự viết điều kiện chặn biên `if (idx < N)`. Ngoài ra, bố cục **SoA (Structure of Arrays)** luôn được ưu tiên hơn **AoS (Array of Structures)** để 32 luồng trong cùng một warp đọc các địa chỉ liên tiếp nhau (memory coalescing).
2. **OpenAI Triton (Masked Pointer Arithmetic & Block Pointers)**: Không thao tác trên một địa chỉ đơn mà trên một **tensor chứa các địa chỉ (tensor of pointers)**, ví dụ `x_ptr + offsets` trong đó `offsets = pid * BLOCK_SIZE + tl.arange(0, BLOCK_SIZE)`. Mọi phép đọc/ghi đi kèm tham số `mask` và `other` để tự động điền giá trị đệm cho các phần tử vượt biên mà không cần rẽ nhánh `if`. Từ Triton 2.1+, `tl.make_block_ptr` và các Tensor Descriptor (TMA trên Hopper/Blackwell) mô tả mảng đa chiều bằng `base`, `shape`, `strides`, `offsets`, `block_shape` và `order`, cho phép trình biên dịch kiểm soát tự động việc chặn biên bằng phần cứng.
3. **WebGPU WGSL (Runtime-Sized Arrays & Strict Layout Rules)**: Không có phép toán con trỏ (pointer arithmetic) kiểu C. Mảng trong bộ đệm `storage` được khai báo là `array<f32>` có kích thước động truy vấn qua `arrayLength(&buf)`. Mọi `struct` chia sẻ giữa Host và GPU phải tuân theo quy tắc căn chỉnh bộ nhớ nghiêm ngặt (ví dụ `vec3<f32>` có kích thước 12 byte nhưng độ căn chỉnh `align` bắt buộc là 16 byte — nguồn gốc phổ biến của lỗi lệch byte nếu phía Host dùng struct đóng gói chặt).

```python
# OpenAI Triton: Số học con trỏ dạng khối, mặt nạ biên và hằng biên dịch tl.constexpr
import triton
import triton.language as tl

@triton.jit
def fused_silu_mul_kernel(
    gate_ptr, up_ptr, out_ptr,
    stride_row,
    n_cols: tl.constexpr,
    BLOCK_SIZE: tl.constexpr,
):
    row_id = tl.program_id(axis=0)
    col_offsets = tl.arange(0, BLOCK_SIZE)
    mask = col_offsets < n_cols

    # Biến đổi thành tensor 1D các địa chỉ bộ nhớ (pointer tensor)
    row_start = row_id * stride_row
    gate_ptrs = gate_ptr + row_start + col_offsets
    up_ptrs = up_ptr + row_start + col_offsets

    # Tải dữ liệu không phân nhánh; ngoài biên tự động nhận 0.0 mà không đọc VRAM
    g = tl.load(gate_ptrs, mask=mask, other=0.0).to(tl.float32)
    u = tl.load(up_ptrs, mask=mask, other=0.0).to(tl.float32)

    # SiLU(g) * u = (g * sigmoid(g)) * u
    silu_g = g * tl.sigmoid(g)
    res = (silu_g * u).to(tl.bfloat16)

    tl.store(out_ptr + row_start + col_offsets, res, mask=mask)
```

## 4. Luồng Điều khiển, Predication & Khử Phân nhánh

Trong kiến trúc SIMT, 32 luồng của một Warp chia sẻ chung bộ nạp lệnh và bộ giải mã. Nếu một lệnh rẽ nhánh `if (cond)` có luồng đánh giá `true` và luồng đánh giá `false` trong cùng một warp, phần cứng buộc phải thực thi tuần tự cả hai nhánh bằng cách bật/tắt mặt nạ hoạt động (**Execution Mask**), gọi là **Warp Divergence**.

Do đó, cú pháp điều khiển thực chiến trên GPU ưu tiên mạnh mẽ cho **branchless predication** và **unrolling**:
- Trong CUDA, phép toán ba ngôi `cond ? a : b` thường được `ptxas` biên dịch thành lệnh chọn có điều kiện `SEL` (predicated select) không tạo bước nhảy lệnh; chỉ thị `#pragma unroll` ép trình biên dịch trải phẳng vòng lặp có biên biết trước để giữ mảng nhỏ hoàn toàn trên thanh ghi thay vì đẩy xuống Local Memory.
- Trong Triton, lệnh `if` chuẩn Python chỉ nên dùng cho điều kiện đồng nhất trên toàn chương trình (uniform condition dựa trên `tl.constexpr` hoặc `pid`). Với điều kiện theo từng phần tử trong tile, lập trình viên **bắt buộc** dùng `tl.where(cond, x, y)` vì Triton biểu diễn toàn bộ phép tính ở dạng đồ thị khối vector.
- Trong WGSL, phép chọn không phân nhánh là `select(false_val, true_val, cond)` (lưu ý thứ tự tham số ngược với toán tử ba ngôi C/C++: giá trị `false` đứng trước, giá trị `true` đứng sau). Ngoài ra WGSL hỗ trợ `switch` có kiểm tra đầy đủ `default`, nhưng cấm hoàn toàn từ khóa `goto` và cấm đệ quy để đảm bảo độ sâu ngăn xếp (call stack) có thể tính tĩnh hoàn toàn khi biên dịch sang SPIR-V/MSL/DXIL.

:::concept Tại sao GPU cấm đệ quy tự do và con trỏ hàm động trong đường nóng (Hot Path)?
Trên CPU, mỗi luồng có ngăn xếp hàng megabyte trên RAM ảo được quản lý bởi hệ điều hành. Trên GPU, hàng chục nghìn luồng hoạt động đồng thời chia sẻ một tập thanh ghi vật lý (Register File) có kích thước cố định (chỉ 256 KB trên mỗi Streaming Multiprocessor — SM). Nếu trình biên dịch không thể nội tuyến (inline) toàn bộ cây lời gọi hàm để biết chính xác số thanh ghi cực đại tại thời điểm biên dịch, nó buộc phải cấp phát khung ngăn xếp (stack frame) trong Local Memory trên HBM và lưu/khôi phục thanh ghi qua quy ước ABI gọi hàm, làm sụt giảm băng thông từ mức chục TB/s của thanh ghi xuống vài trăm GB/s và phá hủy hoàn toàn độ chiếm dụng SM (Occupancy). Vì lý do này, WGSL cấm tuyệt đối đệ quy và con trỏ hàm; Triton ép inline 100% các hàm `@triton.jit` phụ trợ; còn CUDA tuy hỗ trợ đệ quy/hàm ảo ở chuẩn cú pháp nhưng luôn yêu cầu `__device__ __forceinline__` trong mọi kernel hiệu năng cao.
:::

## 5. Hàm, Generics & Chuyên biệt hóa Thời điểm Biên dịch

Lập trình GPU hiệu năng cao phụ thuộc sống còn vào **chuyên biệt hóa tĩnh (compile-time specialization)** nhằm biến mọi tham số cấu hình (kích thước khối, kiểu dữ liệu tích lũy, chiến lược nạp bộ nhớ) thành hằng số ngay trong mã máy SASS/SPIR-V.

- **CUDA C++** kế thừa đầy đủ sức mạnh của C++20 Templates, `if constexpr` và `concepts`. Nhờ `template <typename T, int BLOCK_M, bool USE_BIAS>`, thư viện như CUTLASS và CUB sinh ra hàng trăm biến thể kernel tối ưu hóa riêng biệt không tốn một chu kỳ kiểm tra điều kiện nào lúc chạy.
- **OpenAI Triton** thực hiện chuyên biệt hóa thông qua hệ thống JIT caching theo chữ ký kiểu (type signature) và giá trị `tl.constexpr` (ví dụ `ACTIVATION: tl.constexpr`). Nhánh `if ACTIVATION == "gelu":` bị cắt tỉa hoàn toàn ở pha chuyển đổi Python AST sang Triton-IR (MLIR).
- **WebGPU WGSL** không có generics do người dùng tự định nghĩa (user-defined templates), mà chỉ hỗ trợ các kiểu tham số hóa dựng sẵn (`vec4<T>`, `array<T, N>`) và hằng số chuyên biệt hóa `override`. Trong thực tế sản xuất, các kỹ sư WGSL thường kết hợp `override` cho kích thước workgroup/hằng số toán học với tiền xử lý template (như WESL hoặc nội suy chuỗi TypeScript) khi cần đổi kiểu dữ liệu giữa `f32` và `f16`.

```wgsl
// WebGPU WGSL: Không gian địa chỉ tường minh, override constants, select() và bounds-safe array
enable f16;

override WORKGROUP_SIZE: u32 = 256u;
override LEAKY_ALPHA: f32 = 0.01;

struct Params {
    num_elements: u32,
    scale: f32,
    // Lưu ý padding ngầm nếu theo sau là vec4<f32> (align 16)
    _pad0: u32,
    _pad1: u32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> input_buf: array<f32>;
@group(0) @binding(2) var<storage, read_write> output_buf: array<f32>;

fn leaky_relu(x: f32, alpha: f32) -> f32 {
    // Lưu ý thứ tự select(false_val, true_val, condition) không gây rẽ nhánh
    return select(x * alpha, x, x > 0.0);
}

@compute @workgroup_size(WORKGROUP_SIZE, 1, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx: u32 = gid.x;
    let max_len: u32 = min(params.num_elements, arrayLength(&input_buf));
    if (idx >= max_len) {
        return;
    }

    let val: f32 = input_buf[idx] * params.scale;
    output_buf[idx] = leaky_relu(val, LEAKY_ALPHA);
}
```

Tổng kết lại, nếu cú pháp CPU tối ưu cho khả năng diễn đạt logic phức tạp và trừu tượng hóa đối tượng, thì cú pháp cốt lõi của CUDA, Triton và WGSL xoay quanh một mục tiêu duy nhất: **phơi bày cấu trúc dữ liệu phẳng, cô lập không gian địa chỉ phần cứng, triệt tiêu rẽ nhánh phân kỳ và cố định hóa mọi tham số cấu hình trước khi mã máy chạm xuống SM**. Đây là nền tảng trực tiếp để bước vào các idioms đặc trưng như Shared Memory Tiling, Warp Shuffle, Tensor Core MMA và Autotuning ở Chương 2.
