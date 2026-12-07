# Chương 0: Cẩm nang Cú pháp Thực tế CUDA, Triton & WGSL — Từ Số 0 đến Tự viết Chương trình

Lập trình GPU nghĩa là điều phối **hàng nghìn luồng (threads) chạy song song cùng lúc** thay vì chạy tuần tự từng bước trên CPU. Cuốn sách này bao quát ba ngôn ngữ GPU chủ lực:
- **CUDA C++**: Mở rộng C++ của NVIDIA, điều khiển trực tiếp từng luồng.
- **OpenAI Triton**: Nhúng trong Python (`@triton.jit`), xử lý theo từng **khối dữ liệu (block/tile)**.
- **WebGPU WGSL**: Ngôn ngữ shader kiểu Rust, chạy đa nền tảng trên trình duyệt, Windows, macOS và Linux.

Chương 0 tạm gác phần cứng phức tạp để giúp bạn hiểu từng từ khóa, dấu câu và chạy ngay các chương trình GPU thực tế trước khi sang Chương 1–6.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Mọi chương trình GPU gồm hai phần: **Host** (chạy trên CPU — đọc input, cấp phát bộ nhớ) và **Device** (hàm *kernel* hoặc *compute shader* chạy song song trên GPU).

### Lệnh biên dịch và chạy nhanh

```bash
# 1. CUDA C++: biên dịch bằng nvcc và chạy (Windows dùng .\hello.exe)
nvcc hello.cu -o hello && ./hello

# 2. OpenAI Triton: chạy qua Python (thêm TRITON_INTERPRET=1 để thử trên CPU)
python hello_triton.py
TRITON_INTERPRET=1 python hello_triton.py

# 3. WebGPU WGSL: kiểm tra cú pháp tĩnh bằng naga-cli (hoặc nạp vào JS/Python wgpu)
naga shader.wgsl
```

### Chương trình Hello World & Nhập/Xuất đầu tiên (CUDA C++)

Lưu đoạn mã sau thành `hello.cu` và biên dịch bằng `nvcc`:

```cuda
// Comment 1 dòng: nạp thư viện chuẩn và CUDA runtime
#include <cstdio>         // Dùng printf() trên cả CPU và GPU
#include <iostream>       // Dùng std::cin và std::cout trên CPU
#include <cuda_runtime.h>

/* Comment nhiều dòng:
   __global__ đánh dấu kernel (CPU gọi, GPU chạy), kiểu trả về luôn là void. */
__global__ void greet_from_gpu(int multiplier) {
    int tid = threadIdx.x; // Chỉ số luồng trong nhóm (0, 1, 2, 3...)
    int result = tid * multiplier;
    printf("Luong GPU #%d -> ket qua = %d\n", tid, result);
}

int main() {
    int factor = 0;
    std::cout << "Nhap he so nhan: ";
    std::cin >> factor; // Đọc input từ bàn phím trên CPU

    // <<<1, 4>>>: khởi chạy 1 nhóm gồm 4 luồng GPU chạy song song
    greet_from_gpu<<<1, 4>>>(factor);

    // Chờ GPU chạy xong và đẩy hết kết quả printf ra màn hình
    cudaDeviceSynchronize();
    return 0;
}
```

**Giải thích cho người mới:**
- **Comment**: CUDA và WGSL dùng `//` (1 dòng) và `/* ... */` (nhiều dòng). Triton dùng `#` của Python.
- **`<<<1, 4>>>`**: Cú pháp launch của riêng CUDA: `1` nhóm luồng (grid), mỗi nhóm `4` luồng (block). Dấu `;` kết thúc câu lệnh.
- **`cudaDeviceSynchronize()`**: CPU không tự chờ GPU; nếu thiếu lệnh này, `main()` thoát trước khi GPU kịp in chữ.

### Đối chiếu nhanh cấu trúc & I/O sang Triton và WGSL

| Khía cạnh | CUDA C++ | OpenAI Triton (Python) | WebGPU WGSL |
| :--- | :--- | :--- | :--- |
| **Đánh dấu hàm GPU** | `__global__ void ten_ham(...)` | `@triton.jit` trên `def ten_ham(...):` | `@compute @workgroup_size(64) fn main(...)` |
| **Lấy vị trí đang chạy** | `blockIdx.x * blockDim.x + threadIdx.x` | `pid = tl.program_id(axis=0)` | `@builtin(global_invocation_id) gid: vec3<u32>` (`gid.x`) |
| **Đọc dữ liệu đầu vào** | `std::cin` / đọc file trên CPU rồi copy sang GPU | `input()`, `torch.tensor(...)` trên Python | Host (JS/Rust/Python) nạp mảng số vào `storage` buffer |
| **In debug từ GPU** | `printf("val=%d\n", x);` | `tl.device_print("val=", x)` | **Không có `printf` trong shader**; ghi kết quả vào buffer để CPU đọc và in |

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Trên GPU có hai quy tắc vàng: (1) phân tách rõ hằng số cố định lúc biên dịch với biến thay đổi lúc chạy, và (2) ép kiểu tường minh — đặc biệt WGSL cấm cộng trộn `i32` với `f32`.

Compute shader WGSL dưới đây minh họa cách khai báo hằng, biến, kiểu nền tảng và ép kiểu:

```wgsl
const MAX_LIMIT: f32 = 100.0;    // Hằng biên dịch cố định
override SCALE_FACTOR: f32 = 1.5; // Hằng có thể đổi trước khi tạo pipeline

@group(0) @binding(0) var<storage, read> input_nums: array<i32>;
@group(0) @binding(1) var<storage, read_write> output_vals: array<f32>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx: u32 = gid.x; // let: bất biến tại runtime (không gán lại được)
    if (idx >= arrayLength(&input_nums)) { return; }

    let raw_score: i32 = input_nums[idx];
    var adjusted: f32 = f32(raw_score) * SCALE_FACTOR; // Ép kiểu i32 -> f32; var có thể sửa

    let is_over: bool = adjusted > MAX_LIMIT;
    if (is_over) { adjusted = MAX_LIMIT; }
    output_vals[idx] = adjusted;
}
```

**Đọc nhanh cú pháp WGSL:** Dấu `:` ghi kiểu sau tên biến; `let` là hằng runtime còn `var` cho phép cập nhật lại giá trị; `@group(0) @binding(0)` nối buffer với code Host; `arrayLength(&input_nums)` đọc độ dài mảng từ tham chiếu `&`.

### Bảng đối chiếu Khai báo Biến, Kiểu & Ép kiểu qua 3 ngôn ngữ

| Khái niệm | CUDA C++ | OpenAI Triton | WebGPU WGSL |
| :--- | :--- | :--- | :--- |
| **Biến có thể đổi** | `int count = 0; float rate = 1.5f;` | `count = 0` (kiểu tự suy luận) | `var count: i32 = 0; var rate: f32 = 1.5;` |
| **Bất biến lúc chạy** | `const int id = threadIdx.x;` | Mọi biến gán mới trong Python SSA | `let id: u32 = gid.x;` |
| **Hằng biên dịch** | `constexpr int BLOCK = 64;` | `BLOCK: tl.constexpr` (trong tham số) | `const BLOCK: u32 = 64u;` (hoặc `override`) |
| **Số nguyên** | `int` (`int32_t`), `unsigned int` (`uint32_t`) | `tl.int32`, `tl.int64`, `tl.uint32` | `i32` (có dấu), `u32` (không dấu, hậu tố `0u`) |
| **Số thực** | `float` (32-bit), `double` (64-bit), `__half` | `tl.float32`, `tl.float16`, `tl.bfloat16` | `f32`, `f16` (cần dòng `enable f16;` ở đầu file) |
| **Boolean & Null** | `bool ok = true;`, con trỏ rỗng `nullptr` | `True`/`False` hoặc mask tensor, `None` (host) | `bool` (`true`/`false`); **không có `null` hay `string`** |
| **Ép kiểu tường minh** | `static_cast<float>(n)` | `x.to(tl.float32)` | `f32(n)`, `i32(x)`, `u32(val)` |

> **Lưu ý về chuỗi (`string`)**: Cả ba ngôn ngữ đều không xử lý chuỗi văn bản trực tiếp trong kernel GPU (WGSL không có kiểu `string`). Xử lý văn bản luôn thực hiện trên CPU trước khi đưa mảng số lên GPU.

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

Toán tử số học (`+`, `-`, `*`, `/`, `%`), so sánh (`==`, `!=`, `<`, `<=`, `>`, `>=`) và logic (`&&`, `||`, `!`) trong CUDA và WGSL giống C/JS. Điểm quan trọng là **chọn đúng cấu trúc điều khiển**:
- **1 luồng = 1 phần tử**: Bỏ vòng lặp ngoài, tính `idx` và chặn biên `if (idx >= n) return;`.
- **Lặp theo bước cục bộ hoặc grid-stride**: Dùng `for` hoặc `while` với `break` / `continue`.
- **Rẽ nhánh đơn giản**: Ưu tiên `cond ? a : b` (CUDA), `tl.where(cond, a, b)` (Triton) hoặc `select(false_val, true_val, cond)` (WGSL).

Ví dụ CUDA C++ dưới đây gom trọn `if / else if / else`, `switch`, `for`, `while`, `break`, `continue` và toán tử 3 ngôi:

```cuda
#include <cstdio>
#include <cuda_runtime.h>

__global__ void classify_and_sum_kernel(const int* scores, int* out, int n, int mode) {
    int idx = blockIdx.x * blockDim.x + threadIdx.x;
    if (idx >= n) return; // Chặn biên: bỏ qua các luồng dư vượt ngoài độ dài n

    int s = scores[idx];
    int bonus = 0;

    // 1. Rẽ nhánh if / else if / else với toán tử logic && (VÀ), || (HOẶC)
    if (s >= 90 && mode == 1) {
        bonus = 10;
    } else if (s >= 70 || mode == 2) {
        bonus = 5;
    } else {
        bonus = 0;
    }

    // 2. Chọn theo giá trị rời rạc bằng switch / case / default
    int multiplier = 1;
    switch (mode) {
        case 1: multiplier = 2; break;
        case 2: multiplier = 3; break;
        default: multiplier = 1; break;
    }

    // 3. Vòng lặp for có continue (bỏ qua lượt) và break (thoát vòng lặp sớm)
    int acc = s + bonus;
    for (int step = 1; step <= 4; ++step) {
        if (step % 2 == 0) continue; // Bỏ qua bước chẵn (2 và 4)
        acc += step * multiplier;
        if (acc > 200) break;        // Thoát ngay nếu tổng vượt 200
    }

    // 4. Vòng lặp while giảm dần tới bội số của 5
    while (acc % 5 != 0 && acc > 0) {
        acc--;
    }

    // 5. Toán tử 3 ngôi: (điều kiện) ? giá_trị_đúng : giá_trị_sai
    out[idx] = (acc > 0) ? acc : 0;
}

int main() {
    int h_in[3] = {92, 74, 50}, h_out[3] = {0};
    int *d_in = nullptr, *d_out = nullptr;
    cudaMalloc(&d_in, 3 * sizeof(int));
    cudaMalloc(&d_out, 3 * sizeof(int));
    cudaMemcpy(d_in, h_in, 3 * sizeof(int), cudaMemcpyHostToDevice);

    classify_and_sum_kernel<<<1, 32>>>(d_in, d_out, 3, 1);
    cudaDeviceSynchronize();

    cudaMemcpy(h_out, d_out, 3 * sizeof(int), cudaMemcpyDeviceToHost);
    printf("Ket qua: %d, %d, %d\n", h_out[0], h_out[1], h_out[2]); // Kết quả: 110, 80, 55
    cudaFree(d_in);
    cudaFree(d_out);
    return 0;
}
```

### Khác biệt điều kiện & vòng lặp ở Triton và WGSL

- **OpenAI Triton**: So sánh mảng `(x > 0) & (x < 100)` tạo **mask boolean** — phải dùng `&`, `|`, `~` theo từng phần tử thay vì `and`, `or`, `not`. Dùng `tl.where(cond, a, b)` để chọn giá trị và `for i in range(0, n, BLOCK):` để lặp.
- **WebGPU WGSL**: `select(false_val, true_val, cond)` đặt **giá trị sai trước, đúng sau**; `switch` bắt buộc có `default:` và dùng `{ ... }` cho từng `case` (không tự rơi nhánh nên không cần `break;`); ngoài `for`/`while` còn có `loop { ... continuing { break if cond; } }` cho vòng lặp kiểm tra cuối.

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Trên GPU, **hàm entry-point** (nơi GPU bắt đầu chạy) tách biệt với **hàm phụ trợ** (chỉ gọi từ bên trong GPU). Trong CUDA, entry-point dùng `__global__` (luôn trả `void`), hàm phụ trợ dùng `__device__` (trả bất kỳ kiểu nào), và `__host__ __device__` chạy được cả hai phía.

Ví dụ **OpenAI Triton** dưới đây minh họa hàm GPU phụ trợ có tham số mặc định, giá trị trả về, hàm Python bọc ngoài và `lambda` tính lưới chạy:

```python
import torch
import triton
import triton.language as tl

# Hàm phụ trợ GPU: phải gắn @triton.jit mới gọi được từ bên trong kernel khác
# Hỗ trợ giá trị mặc định (alpha=0.01) và tham số hằng biên dịch (limit: tl.constexpr)
@triton.jit
def leaky_clamp(x, alpha=0.01, limit: tl.constexpr = 10.0):
    activated = tl.where(x > 0.0, x, x * alpha)
    return tl.minimum(activated, limit) # Trả về trực tiếp khối tensor kết quả

# Kernel entry-point gọi hàm phụ trợ leaky_clamp ở trên
@triton.jit
def apply_activation_kernel(x_ptr, out_ptr, n_elements, alpha, BLOCK_SIZE: tl.constexpr):
    pid = tl.program_id(axis=0)
    offsets = pid * BLOCK_SIZE + tl.arange(0, BLOCK_SIZE)
    mask = offsets < n_elements # Mặt nạ bảo vệ tránh đọc quá độ dài mảng

    vals = tl.load(x_ptr + offsets, mask=mask, other=0.0)
    res = leaky_clamp(vals, alpha=alpha, limit=6.0)
    tl.store(out_ptr + offsets, res, mask=mask)

# Hàm Python phía CPU nhận list, chạy trên GPU (hoặc CPU nếu bật TRITON_INTERPRET=1)
def run_activation(data: list[float], alpha: float = 0.1) -> list[float]:
    device = "cuda" if torch.cuda.is_available() else "cpu"
    x = torch.tensor(data, dtype=torch.float32, device=device)
    out = torch.empty_like(x)

    # Lambda đặc trưng của Triton: nhận meta dict để tính số khối cần chạy
    grid = lambda meta: (triton.cdiv(x.numel(), meta["BLOCK_SIZE"]),)
    apply_activation_kernel[grid](x, out, x.numel(), alpha, BLOCK_SIZE=64)
    return [round(v, 3) for v in out.tolist()]

print(run_activation([-5.0, 0.0, 2.5, 12.0], alpha=0.2)) # Output: [-1.0, 0.0, 2.5, 6.0]
```

**So sánh cú pháp hàm & lambda ở CUDA C++ và WebGPU WGSL:**
- **CUDA C++**: Hỗ trợ đầy đủ giá trị mặc định (`__device__ float scale(float x, float k = 2.0f)`), truyền tham chiếu (`float& out`) và **lambda chạy trên GPU** theo cú pháp C++: `auto fn = [=] __device__ (float v) { return v * 2.0f; };` (nhớ thêm cờ `--extended-lambda` khi biên dịch bằng `nvcc --extended-lambda file.cu -o file`).
- **WebGPU WGSL**: Dùng từ khóa `fn` với kiểu tham số và kiểu trả về viết rõ ràng sau dấu mũi tên `->`:
  `fn leaky_relu(x: f32, alpha: f32) -> f32 { return select(x * alpha, x, x > 0.0); }`
  Nếu muốn hàm phụ sửa trực tiếp biến của nơi gọi, bạn truyền con trỏ cục bộ: `fn add_tax(total: ptr<function, f32>, rate: f32) { *total = *total * (1.0 + rate); }` và gọi `add_tax(&my_total, 0.08);`. Lưu ý: **WGSL không hỗ trợ tham số mặc định và không có hàm ẩn danh (lambda/closure)** — mọi hàm đều phải đặt tên tường minh ở cấp module.

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

**Phía Host (CPU)** dùng `list`/`std::vector`, `dict`/`std::unordered_map`, `set`, `tuple` và xử lý chuỗi (`strip`, `split`, `join`, `find`, format) để làm sạch dữ liệu (CRUD đầy đủ). **Phía Device (GPU)** thao tác trên **mảng phẳng**, **vector đóng gói** (`float4`, `vec2<f32>`) và **`struct`**; thao tác "xóa" trên GPU thường gán cờ trạng thái (soft delete) thay vì co vùng nhớ.

### Thực hành CRUD chuỗi & cấu trúc dữ liệu trên Host đưa vào GPU (Python + PyTorch/Triton)

```python
import torch

# 1. Xử lý chuỗi đầu vào: cắt khoảng trắng (trim), tách (split), tìm kiếm (find)
raw_csv = "  sensor_a:22.5 , sensor_b:25.0 , sensor_a:23.0 , invalid_row , sensor_c:19.8  "
clean_text = raw_csv.strip()

# 2. CRUD trên Dict (Map), Set và Tuple trước khi đẩy lên GPU
latest_map: dict[str, float] = {}      # Map tên cảm biến -> giá trị đo mới nhất
seen_ids: set[str] = set()             # Set kiểm soát danh sách ID duy nhất
records: list[tuple[str, float]] = []  # List các Tuple (tên, giá trị)

for token in clean_text.split(","):
    entry = token.strip()
    if entry.find(":") == -1:          # Tìm dấu ':'; nếu không thấy thì bỏ qua dòng lỗi
        continue
    name, val_str = entry.split(":", 1)
    latest_map[name] = float(val_str)  # Create / Update giá trị mới nhất trong Dict
    seen_ids.add(name)                 # Create trong Set

latest_map["sensor_b"] = 26.5          # Update thủ công giá trị của sensor_b
latest_map.pop("sensor_c", None)       # Delete phần tử không cần thiết khỏi Dict
seen_ids.discard("sensor_c")

for key in sorted(seen_ids):
    records.append((key, latest_map[key])) # Read dữ liệu sạch thành danh sách Tuple

# 3. Đưa cột số phẳng sang Tensor (trên GPU nếu có) để tính đồng loạt °C -> °F
device = "cuda" if torch.cuda.is_available() else "cpu"
temps_c = torch.tensor([val for _, val in records], dtype=torch.float32, device=device)
temps_f = temps_c * 1.8 + 32.0

# 4. Định dạng (format) và ghép chuỗi (join) hiển thị kết quả
formatted_items = [f"{name}={t:.1f}F" for (name, _), t in zip(records, temps_f.tolist())]
print(f"Tong hop ({len(records)} cam bien): " + " | ".join(formatted_items))
```

### Cấu trúc Dữ liệu `struct`, Vector & Mảng trên GPU (WebGPU WGSL)

Khi dữ liệu đã nằm trong bộ nhớ GPU, dưới đây là cách khai báo bản ghi `struct`, vector 2 chiều `vec2<f32>`, mảng cố định `array<f32, 3>` và thao tác đọc/cập nhật/đánh dấu xóa trên `storage` buffer trong WGSL (cú pháp tương đương với `struct` và `float2`/`float4` trong CUDA C++):

```wgsl
// Bản ghi (Record / Struct) biểu diễn một mẫu dữ liệu trên GPU
struct Sample {
    pos: vec2<f32>, // Vector đóng gói 2 tọa độ (truy cập qua .x và .y)
    value: f32,
    active: u32,    // 1u = đang hoạt động, 0u = đã xóa mềm (soft delete)
};

@group(0) @binding(0) var<storage, read_write> samples: array<Sample>;

@compute @workgroup_size(64)
fn update_samples(@builtin(global_invocation_id) gid: vec3<u32>) {
    let i: u32 = gid.x;
    if (i >= arrayLength(&samples)) { return; }

    // Mảng kích thước cố định cục bộ theo từng luồng
    var weights = array<f32, 3>(0.5, 0.3, 0.2);

    // Read: đọc phần tử struct tại chỉ số i
    var item: Sample = samples[i];
    if (item.active == 0u) { return; }

    // Update: cộng vector vị trí và tính lại giá trị theo trọng số
    item.pos = item.pos + vec2<f32>(1.0, -1.0);
    item.value = item.value * (weights[0] + weights[1] + weights[2]) + 2.0;

    // Delete logic (soft delete): đánh dấu inactive nếu giá trị sau hiệu chỉnh âm
    if (item.value < 0.0) {
        item.active = 0u;
    }
    samples[i] = item; // Ghi ngược lại buffer trên GPU
}
```

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

### Tổ chức mã nguồn
- **CUDA C++**: Tách `struct` và hàm `__device__` sang file `.cuh` (`#include "utils.cuh"`), giữ `main()` trong `.cu`, dùng `namespace`.
- **OpenAI Triton**: Gom các hàm `@triton.jit` vào module riêng (ví dụ `kernels.py`) rồi import vào file launcher Python.
- **WebGPU WGSL**: WGSL thuần chưa có `#import` gốc; Host (TypeScript/Python/Rust) nối chuỗi các file `.wgsl` dùng chung trước khi tạo shader.

### Xử lý lỗi cơ bản
1. **CUDA C++**: Gọi kernel `<<<...>>>` chạy bất đồng bộ nên không trả về lỗi ngay; luôn kiểm tra `cudaError_t` ở `cudaMalloc`/`cudaMemcpy`, kèm `cudaGetLastError()` và `cudaDeviceSynchronize()`.
2. **OpenAI Triton**: Dùng `assert` kiểm tra kích thước/device của tensor trước khi gọi kernel, và bọc `try ... except RuntimeError` để bắt lỗi thiếu VRAM hoặc sai kiểu.
3. **WebGPU WGSL**: Driver tự chặn vượt biên mảng an toàn; kiểm tra lỗi biên dịch qua `getCompilationInfo()` và lỗi runtime bằng `device.pushErrorScope("validation")`.

### Bài tập tổng hợp hoàn chỉnh: Tính hóa đơn giảm giá & thuế hàng loạt trên GPU

Chương trình CUDA C++ tự chứa (43 dòng) dưới đây kết hợp `struct`, `std::vector`, `std::string`, hàm `__device__`, vòng lặp grid-stride, bắt lỗi `try/catch` + `check_cuda`, giải phóng bộ nhớ an toàn và xuất kết quả định dạng. Lưu thành `invoice_gpu.cu` và chạy với `nvcc invoice_gpu.cu -o invoice_gpu && ./invoice_gpu`:

```cuda
#include <cuda_runtime.h>
#include <iomanip>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>
inline void check_cuda(cudaError_t e) {
    if (e != cudaSuccess) throw std::runtime_error(cudaGetErrorString(e));
}
struct OrderItem { float unit_price; int qty; };
__device__ float apply_discount(float subtotal, float rate) {
    return (subtotal >= 100.0f) ? subtotal * (1.0f - rate) : subtotal;
}
__global__ void invoice_kernel(const OrderItem* items, float* totals, int n, float disc, float tax) {
    for (int i = blockIdx.x * blockDim.x + threadIdx.x; i < n; i += blockDim.x * gridDim.x) {
        float sub = items[i].unit_price * static_cast<float>(items[i].qty);
        totals[i] = apply_discount(sub, disc) * (1.0f + tax);
    }
}
int main() {
    OrderItem* d_items = nullptr; float* d_totals = nullptr;
    try {
        std::vector<std::string> names = {"Sensor", "Cable", "Adapter", "Board"};
        std::vector<OrderItem> orders = {{45.0f, 3}, {12.5f, 4}, {30.0f, 2}, {60.0f, 2}};
        if (orders.empty() || orders.size() != names.size()) throw std::invalid_argument("Du lieu khong khop");
        int n = static_cast<int>(orders.size());
        check_cuda(cudaMalloc(&d_items, n * sizeof(OrderItem)));
        check_cuda(cudaMalloc(&d_totals, n * sizeof(float)));
        check_cuda(cudaMemcpy(d_items, orders.data(), n * sizeof(OrderItem), cudaMemcpyHostToDevice));
        invoice_kernel<<<1, 64>>>(d_items, d_totals, n, 0.10f, 0.08f);
        check_cuda(cudaGetLastError());
        check_cuda(cudaDeviceSynchronize());
        std::vector<float> totals(n);
        check_cuda(cudaMemcpy(totals.data(), d_totals, n * sizeof(float), cudaMemcpyDeviceToHost));
        for (int i = 0; i < n; ++i)
            std::cout << std::fixed << std::setprecision(2) << names[i] << ": " << totals[i] << " USD\n";
    } catch (const std::exception& ex) {
        std::cerr << "Loi GPU: " << ex.what() << "\n";
        cudaFree(d_items); cudaFree(d_totals); return 1;
    }
    cudaFree(d_items); cudaFree(d_totals);
    return 0;
}
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Quên `cudaDeviceSynchronize()` sau khi gọi kernel CUDA**: Chương trình thoát luôn mà không in ra dòng `printf` nào, hoặc đọc mảng kết quả toàn số `0`. Hãy luôn đồng bộ (hoặc dùng `cudaMemcpy` vốn tự đồng bộ ngầm) trước khi đọc kết quả.
2. **Quên chặn biên `if (idx < n)` hoặc thiếu `mask` trong Triton**: Vì số luồng GPU luôn khởi chạy theo bội số kích thước block (ví dụ 64 hoặc 128), các luồng dư ở cuối sẽ đọc/ghi đè sang vùng nhớ rác và gây crash kernel.
3. **Ngược thứ tự trong `select()` của WGSL**: `select(a, b, cond)` trả về **`b` nếu `cond` đúng** và **`a` nếu `cond` sai** — hoàn toàn ngược với thứ tự `cond ? a : b` trong C/C++ hay `tl.where(cond, a, b)` trong Triton!
4. **Trộn kiểu `i32` và `f32` trong WGSL hoặc quên `tl.constexpr` trong Triton**: WGSL từ chối biểu thức `idx * 2.0` nếu `idx` là `u32` (phải viết `f32(idx) * 2.0`). Triton sẽ báo lỗi biên dịch nếu `BLOCK_SIZE` trong `tl.arange(0, BLOCK_SIZE)` không được đánh dấu `: tl.constexpr`.
5. **Dùng `and`/`or` thay vì `&`/`|` cho mask trong Triton**: Trong thân hàm `@triton.jit`, kết hợp hai điều kiện trên mảng phải dùng `(a > 0) & (b > 0)`, không dùng từ khóa `and`.
:::

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Cheat Sheet Hàng ngày)

| Mục đích thực tế | Cú pháp mẫu | Giải thích ngắn gọn |
| :--- | :--- | :--- |
| **Khai báo kernel CUDA** | `__global__ void k(float* a, int n)` | Hàm entry-point chạy trên GPU, luôn trả về `void` |
| **Khai báo kernel Triton** | `@triton.jit` trên `def k(a_ptr, n):` | Decorator biến hàm Python thành kernel chạy theo khối |
| **Khai báo shader WGSL** | `@compute @workgroup_size(64) fn main(...)` | Entry-point compute shader với nhóm 64 luồng |
| **Tính chỉ số phần tử toàn cục** | `blockIdx.x * blockDim.x + threadIdx.x` / `gid.x` | Định danh duy nhất của từng luồng (CUDA / WGSL) |
| **Tính chỉ số khối dữ liệu (Triton)** | `pid = tl.program_id(axis=0)` | Số thứ tự khối hiện tại thay cho từng luồng riêng lẻ |
| **Khởi chạy kernel từ CPU** | `k<<<blocks, threads>>>(args);` / `k[grid](args)` | Cú pháp launch của CUDA (`<<<>>>`) và Triton (`[...]`) |
| **Đợi GPU hoàn thành (CUDA)** | `cudaDeviceSynchronize();` | Chặn CPU chờ GPU xử lý xong mọi tác vụ đã gửi |
| **Hằng số thời điểm biên dịch** | `constexpr int B=64;` / `B: tl.constexpr` / `const B=64u;` | Cố định giá trị trước khi chạy (CUDA / Triton / WGSL) |
| **Kiểm tra vượt biên mảng** | `if (idx >= n) return;` / `mask = offs < n` | Bảo vệ tránh đọc/ghi lố ra ngoài độ dài mảng cấp phát |
| **Ép kiểu số tường minh** | `static_cast<float>(i)` / `.to(tl.float32)` / `f32(i)` | Chuyển đổi kiểu an toàn giữa số nguyên và số thực |
| **Chọn giá trị không rẽ nhánh** | `c ? a : b` / `tl.where(c, a, b)` / `select(b, a, c)` | Lưu ý WGSL đặt giá trị *sai* (`b`) trước giá trị *đúng* (`a`) |
| **Đọc/ghi bộ nhớ có mặt nạ (Triton)** | `tl.load(ptr + offs, mask=m, other=0.0)` | Tự điền giá trị mặc định `other` cho các ô vượt biên |
| **Biến dùng chung trong nhóm** | `__shared__ float s[64];` / `var<workgroup> s: array<f32,64>;` | Vùng nhớ nội bộ chia sẻ giữa các luồng cùng nhóm |
| **In log debug từ trong kernel** | `printf("%d\n", x);` / `tl.device_print("x=", x)` | Có trên CUDA & Triton; WGSL ghi ra buffer cho Host in |
| **Bắt lỗi thực thi CUDA** | `if (err != cudaSuccess) throw ...;` | Kiểm tra kết quả `cudaMalloc`, `cudaMemcpy` và `cudaGetLastError()` |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã viết và chạy được chương trình từ Chương 0, bạn có thể chuyển thẳng sang các chương chuyên sâu:
- **Chương 1**: Phân tầng không gian địa chỉ (`__shared__`, `uniform`, `storage`), kiểu chính xác thấp (`FP16`, `BF16`, `FP8`) và khử phân nhánh.
- **Chương 2–3**: Tensor Cores, CUDA Graphs, Triton Autotune, WGSL Subgroups, liên kết module và công cụ đo hiệu năng.
- **Chương 4–6**: Cơ chế gộp truy cập bộ nhớ, xung đột bank SRAM, đồng thời Host–Device và đánh đổi thực chiến giữa CUDA, Triton và WebGPU.
:::
