# Chương 3: Kiến trúc Tính toán Học sâu, Custom Layers & Thực thi trên GPU

Xây dựng một mô hình học sâu ở quy mô sản xuất đòi hỏi nhiều hơn việc ghép vài hàm toán học: kỹ sư hệ thống phải làm chủ vòng đời quản lý tham số trong `nn.Module`, tuần tự hóa trọng số an toàn tuyệt đối, và đặc biệt là hiểu rõ kiến trúc phần cứng GPU CUDA — từ phân cấp bộ nhớ cho đến lập lịch bất đồng bộ trên CUDA Stream. Chương này giải phẫu toàn bộ lớp kỹ thuật đó trong PyTorch.

---

## 1. Giải phẫu `nn.Module`, Quản lý Tham số/Buffer và Deferred Initialization

Mọi tầng mạng trong PyTorch kế thừa `nn.Module`, quản lý cây kiến trúc thông qua ba từ điển có thứ tự (`OrderedDict`) trong `__setattr__`:

1. **`_parameters` (`nn.Parameter`):** Tensor có `requires_grad=True` mặc định, được trả về bởi `parameters()` để bộ tối ưu cập nhật. Nếu gán `torch.Tensor` thường làm thuộc tính (không bọc `nn.Parameter`), nó sẽ **không** vào `parameters()` và **không** tự chuyển sang GPU khi gọi `model.to("cuda")`.
2. **`_buffers` (`register_buffer`):** Tensor trạng thái **không học bằng gradient** (`running_mean`/`running_var` của `BatchNorm`, mặt nạ nhân quả, bảng `cos`/`sin` của RoPE). Buffer tự di chuyển theo `model.to(device, dtype)` và được lưu trong `state_dict()` nếu `persistent=True` (đặt `persistent=False` cho hằng số tái tạo nhanh để giảm dung lượng checkpoint).
3. **`_modules` (`nn.Module` con):** Hỗ trợ duyệt đệ quy khi gọi `.train()`, `.eval()`, `.to()`, `.apply()` hoặc gắn hook. Luôn dùng `nn.ModuleList`/`nn.ModuleDict` thay cho `list`/`dict` thuần để không bỏ sót tham số con.

### 1.1. Tầng Tùy chỉnh (Custom Layers) và Chia sẻ Tham số (Tied Parameters)

Khi xây dựng tầng tùy chỉnh (như một tầng chuẩn hóa mới hay lớp chiếu có ràng buộc hình học), ta chỉ cần định nghĩa `__init__` (đăng ký `nn.Parameter` và `register_buffer`) và `forward()`. Nhờ cơ chế truyền tham chiếu đối tượng Python, việc **chia sẻ trọng số (weight tying)** — ví dụ dùng chung ma trận giữa tầng nhúng đầu vào và tầng chiếu từ vựng `lm_head` trong Transformer — chỉ đơn giản là gán cùng một thực thể `nn.Parameter` (hoặc `nn.Module`) vào hai vị trí. Trong pha ngược, Autograd tự động **cộng dồn** gradient từ cả hai nhánh vào đúng một vùng nhớ `.grad` duy nhất.

### 1.2. Khởi tạo Trì hoãn (Deferred / Lazy Initialization)

Trong các mạng sâu nhiều nhánh (CNN, ResNet, MLP phức tạp), việc tính thủ công kích thước đầu vào $d_{\text{in}}$ cho từng tầng rất dễ gây lỗi khi thay đổi độ phân giải ảnh hay số kênh. PyTorch giải quyết bằng **khởi tạo trì hoãn** (`nn.LazyLinear`, `nn.LazyConv2d`, `nn.modules.lazy.LazyModuleMixin`): tại thời điểm `__init__`, trọng số chỉ là đối tượng giữ chỗ `nn.UninitializedParameter` chưa cấp phát bộ nhớ; ngay ở lần gọi `forward()` đầu tiên (*dummy forward pass*), một `forward_pre_hook` tự động suy diễn $d_{\text{in}}$ từ `input.shape`, cấp phát tensor thật, khởi tạo trọng số và gỡ hook khỏi mô hình.

:::concept Giải nghĩa Kỹ thuật: Vòng đời `LazyModule` và Khởi tạo Không tốn RAM trên Thiết bị `meta`
Dù `nn.LazyLinear` tiện lợi khi tạo mẫu nhanh, kỹ sư hệ thống phải chú ý hai ràng buộc thực thi:
1. **Không được khởi tạo Optimizer trước lượt forward giả:** Trước khi đi qua dữ liệu mẫu đầu tiên, `UninitializedParameter` chưa có hình dạng và địa chỉ bộ nhớ; truyền `model.parameters()` vào `AdamW` lúc này sẽ ném lỗi hoặc bỏ sót trạng thái mô-men.
2. **Mở rộng lên mô hình hàng chục tỷ tham số với `meta` device:** Ở quy mô LLM (ví dụ 70B tham số $\approx 140\,\text{GB}$ ở `BF16`), việc gọi `nn.Linear(8192, 28672)` thông thường sẽ khởi tạo ngẫu nhiên hàng tỷ số thực trên CPU RAM mất nhiều phút — và tràn OOM trước khi kịp nạp checkpoint! Giải pháp chuẩn trong PyTorch 2.x là khởi tạo kiến trúc trong ngữ cảnh `with torch.device("meta"):`: mọi tensor chỉ chứa siêu dữ liệu (`shape`, `stride`, `dtype`) mà **tốn 0 byte RAM/VRAM**, sau đó dùng `to_empty(device="cuda")` hoặc nạp trực tiếp trọng số từ đĩa vào từng shard GPU.
:::

Đoạn mã dưới đây minh họa cách viết Custom Layer có chuẩn hóa tham số, đăng ký `persistent=False` buffer, chia sẻ trọng số và kiểm soát khởi tạo `LazyLinear`:

```python
import torch
import torch.nn as nn

class CenteredScaledLinear(nn.Module):
    """Tầng tuyến tính tùy chỉnh có trừ trung bình đầu vào và buffer cố định."""
    def __init__(self, in_features: int, out_features: int):
        super().__init__()
        self.weight = nn.Parameter(torch.empty(out_features, in_features))
        self.bias = nn.Parameter(torch.zeros(out_features))
        # Buffer không lưu vào checkpoint (tái tạo tức thì) nhưng tự theo .to(device)
        self.register_buffer("scale", torch.tensor(in_features ** -0.5), persistent=False)
        nn.init.kaiming_uniform_(self.weight, a=5 ** 0.5)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        x_centered = x - x.mean(dim=-1, keepdim=True)
        return (x_centered @ self.weight.t()) * self.scale + self.bias

# Minh họa Deferred Initialization và Weight Tying
shared = nn.LazyLinear(64)
net = nn.Sequential(CenteredScaledLinear(32, 64), nn.GELU(), shared, nn.GELU(), shared)
_ = net(torch.randn(8, 32))  # Dummy forward để vật chất hóa LazyLinear trước khi tạo Optimizer
assert net[2].weight is net[4].weight  # Chia sẻ cùng đối tượng Parameter
```

---

## 2. Tuần tự hóa Mô hình An toàn: Từ Rủi ro `pickle` đến `safetensors`

Lưu trữ và phân phối trọng số mô hình (checkpointing) tưởng chừng là thao tác I/O tầm thường nhưng lại ẩn chứa một lỗ hổng bảo mật cấp độ nghiêm trọng nhất trong hệ sinh thái Python/PyTorch.

### 2.1. Lỗ hổng Thực thi Mã Tùy ý (RCE) của `pickle`

Mặc định, `torch.save` dựa trên giao thức **`pickle`** — thực chất là một **máy ảo ngăn xếp** có lệnh `REDUCE` cho phép gọi bất kỳ hàm Python nào khi giải tuần tự. Nếu kẻ tấn công chèn `__reduce__` vào tệp `.pt`/`.bin`, chỉ cần gọi `torch.load("untrusted.pt")` là mã độc lập tức thực thi với toàn quyền tiến trình. Vì thế, không bao giờ lưu cả đối tượng mô hình (`torch.save(model, ...)`), luôn chỉ lưu `state_dict()`, và khi buộc phải đọc tệp `.pt` cũ luôn truyền `torch.load(path, map_location="cpu", weights_only=True)` (mặc định từ PyTorch 2.6).

### 2.2. Chuẩn `safetensors`: An toàn Tuyệt đối và Zero-Copy `mmap`

**`safetensors`** (viết bằng Rust) thay thế hoàn toàn `pickle` với cấu trúc nhị phân 3 phần: (1) **8 byte `uint64`** lưu độ dài $N$ của header; (2) **$N$ byte JSON UTF-8** ánh xạ tên tensor sang `dtype`, `shape` và khoảng lệch `[begin, end)` (kiểm tra cấm chồng chéo/vượt biên); và (3) **mảng byte thô liền kề**. Thiết kế này mang lại ba lợi thế quyết định:
- **Miễn nhiễm RCE 100%:** Chỉ phân tích JSON thuần túy, không thực thi mã.
- **Zero-Copy `mmap` và lazy slicing:** Hệ điều hành ánh xạ tệp NVMe trực tiếp vào không gian địa chỉ ảo, cho phép đọc từng lát cắt tensor cho Tensor Parallelism mà không nạp cả checkpoint hàng trăm GB vào CPU RAM.
- **Tốc độ nạp nhanh gấp 2–10 lần `pickle`**, có thể tải thẳng vào GPU đích (`device="cuda:0"`).

```python
import torch
import torch.nn as nn
from safetensors.torch import save_file, load_file, safe_open

model = nn.Sequential(nn.Linear(512, 2048), nn.GELU(), nn.Linear(2048, 512))

# 1. Lưu an toàn bằng safetensors (lưu ý: nếu có weight tying phải clone hoặc dùng save_model)
save_file(model.state_dict(), "weights.safetensors")

# 2. Nạp toàn bộ trực tiếp lên thiết bị đích
target_dev = "cuda:0" if torch.cuda.is_available() else "cpu"
state = load_file("weights.safetensors", device=target_dev)
model.to(target_dev).load_state_dict(state)

# 3. Đọc từng lát cắt tensor bằng zero-copy mmap mà không nạp cả tệp vào RAM
with safe_open("weights.safetensors", framework="pt", device="cpu") as f:
    print("Keys:", f.keys())
    first_row = f.get_slice("0.weight")[:4, :8]  # Chỉ kéo đúng lát cắt cần thiết
```

---

## 3. Phân cấp Bộ nhớ GPU CUDA và Mô hình Roofline

Để viết mã PyTorch đạt hiệu suất sát giới hạn phần cứng, ta không thể coi GPU như một chiếc CPU nhiều nhân hơn. CPU tối ưu cho **độ trễ thấp (low latency)** của từng luồng đơn lẻ (bộ đệm cache lớn, nhánh dự đoán phức tạp), trong khi GPU NVIDIA CUDA tối ưu cho **thông lượng cực đại (high throughput)** bằng hàng trăm **Streaming Multiprocessors (SM)** chạy song song hàng chục nghìn luồng nhẹ theo mô hình **SIMT (Single Instruction, Multiple Threads)** nhóm thành từng **warp 32 luồng**.

### 3.1. Phân cấp Bộ nhớ trên GPU Hiện đại (Ví dụ: NVIDIA H100 SXM)

Tốc độ và dung lượng chênh lệch tới hàng bậc độ lớn giữa các tầng bộ nhớ trên chip và ngoài chip:

| Tầng bộ nhớ | Vị trí vật lý | Dung lượng điển hình (H100) | Băng thông ước tính | Độ trễ truy cập |
| :--- | :--- | :---: | :---: | :---: |
| **Registers (Thanh ghi)** | Riêng từng luồng trong SM | $256\,\text{KB} / \text{SM}$ | $> 100\,\text{TB/s}$ | ~1 chu kỳ |
| **Shared Memory / L1 (SRAM)** | Dùng chung trong Thread Block trên SM | Lên tới $228\,\text{KB} / \text{SM}$ | ~33 TB/s | ~20–30 chu kỳ |
| **L2 Cache** | Dùng chung toàn bộ các SM | $50\,\text{MB}$ | ~12 TB/s | ~200 chu kỳ |
| **HBM3 (Global Memory / VRAM)** | Ngoài khuôn tính toán (Off-chip) | $80\,\text{GB}$ | $3{,}35\,\text{TB/s}$ | ~400–600 chu kỳ |

### 3.2. Mô hình Roofline: Cường độ Số học và Nút thắt Băng thông

Một CUDA kernel có đạt hiệu năng đỉnh hay không phụ thuộc vào **Cường độ Số học (Arithmetic Intensity — $I$)**, đo bằng số phép tính dấu phẩy động thực hiện trên mỗi byte dữ liệu phải đọc/ghi qua HBM:

$$I = \frac{\text{FLOPs}}{\text{Bytes}_{\text{HBM}}} \quad (\text{FLOPs/Byte})$$

Hiệu năng đạt được $P$ (FLOP/s) bị chặn bởi đường bao **Roofline**:

$$P \le \min\big(P_{\text{peak}},\; I \times B_{\text{HBM}}\big)$$

Điểm gãy khúc (**ridge point**) là $I^* = \frac{P_{\text{peak}}}{B_{\text{HBM}}}$. Trên GPU NVIDIA H100 SXM với năng lực Tensor Core `BF16` $P_{\text{peak}} \approx 989\,\text{TFLOP/s}$ và băng thông $B_{\text{HBM}} \approx 3{,}35\,\text{TB/s}$, điểm gãy lên tới:

$$I^* = \frac{989 \times 10^{12}}{3{,}35 \times 10^{12}} \approx 295\,\text{FLOPs/Byte}$$

- **Vùng nghẽn băng thông (*memory-bound*, $I < I^*$):** Các phép toán từng phần tử (`ReLU`, `GELU`, cộng tensor, `LayerNorm`, `Dropout`, hay bước giải mã tự hồi quy với `batch_size = 1`) chỉ có $I \approx 0{,}5\text{--}2\,\text{FLOPs/Byte}$. Trong trường hợp này, hơn 99% thời gian các nhân Tensor Core phải **ngồi chờ dữ liệu từ HBM**!
- **Vùng nghẽn tính toán (*compute-bound*, $I \ge I^*$):** Phép nhân ma trận lớn (`GEMM` với $\mathbf{A} \in \mathbb{R}^{M \times K}, \mathbf{B} \in \mathbb{R}^{K \times N}$ ở `BF16`, 2 byte/phần tử) tốn $2MNK$ FLOPs và đọc/ghi $2(MK + KN + MN)$ byte, nên khi $M = N = K = 4096$ ta đạt $I \approx \frac{4096}{3} \approx 1365 \gg 295$, bão hòa hoàn toàn Tensor Core.

Đây chính là động lực vật lý của kỹ thuật **Kernel Fusion** (hợp nhất toán tử) và **Tiling** (chia khối trong SRAM): đọc dữ liệu từ HBM đúng **một lần** vào SRAM/Registers, thực hiện toàn bộ chuỗi phép toán (`Linear` + `Bias` + `GELU` hoặc `Online Softmax` trong FlashAttention), rồi mới ghi kết quả cuối xuống HBM.

---

## 4. Truyền Dữ liệu Bất đồng bộ, Pinned Memory và Đồng bộ CUDA Stream

Một điểm nghẽn kinh điển khác xảy ra ở cầu nối **PCIe** giữa CPU (Host) và GPU (Device): băng thông PCIe Gen4 x16 chỉ đạt ~32 GB/s (Gen5 x16 ~64 GB/s) — chậm hơn HBM của GPU tới 50–100 lần! Nếu GPU phải dừng lại chờ CPU đọc lô dữ liệu kế tiếp và chép qua PCIe, mức sử dụng GPU (SM Utilization) sẽ rớt xuống dưới 30%.

### 4.1. Pinned Memory (Bộ nhớ Ghim) và `non_blocking=True`

Bộ nhớ RAM cấp phát mặc định trên CPU là **bộ nhớ phân trang (pageable memory)**: hệ điều hành có quyền hoán đổi (swap) trang nhớ sang ổ cứng hoặc di dời địa chỉ vật lý bất kỳ lúc nào. Do bộ điều khiển **DMA (Direct Memory Access)** của GPU cần địa chỉ vật lý cố định, khi chép tensor từ pageable RAM sang GPU, driver CUDA buộc phải: (1) cấp phát vùng đệm trung gian ghim cố định (pinned staging buffer), (2) dùng CPU copy dữ liệu sang vùng đệm đó, rồi (3) mới cho DMA chuyển sang VRAM — đồng thời chặn luồng CPU.

Khi cấu hình `DataLoader(..., pin_memory=True)` (tương đương `cudaHostAlloc`), tensor trên CPU nằm trong **page-locked (pinned) memory**, cho phép bộ điều khiển DMA của GPU kéo trực tiếp dữ liệu qua PCIe với băng thông gấp ~2 lần và **hoàn toàn song song với CPU**. Kết hợp cùng `tensor.to("cuda", non_blocking=True)`, lệnh chép Host-to-Device (H2D) trả quyền điều khiển ngay lập tức về CPU để CPU chuẩn bị lô tiếp theo hoặc đẩy kernel tính toán vào hàng đợi.

### 4.2. Thực thi Bất đồng bộ, CUDA Stream và Bẫy Đo Hiệu năng

Mọi lời gọi phép toán PyTorch trên GPU đều mang bản chất **bất đồng bộ (asynchronous)**: CPU không thực thi phép nhân ma trận mà chỉ đẩy một gói lệnh khởi chạy kernel (*kernel launch*) vào hàng đợi FIFO gọi là **CUDA Stream** (mặc định là `default stream`), rồi lập tức chạy tiếp dòng mã Python kế tiếp trước khi GPU kịp hoàn thành.

:::concept Giải nghĩa Kỹ thuật: CUDA Stream, Chồng lấp Tính toán–Truyền tải và Rủi ro `record_stream()`
Mọi tác vụ đẩy vào **cùng một CUDA Stream** được đảm bảo thực thi **tuần tự** đúng thứ tự đẩy vào. Ngược lại, các tác vụ đẩy vào **hai CUDA Stream khác nhau** (ví dụ `compute_stream` chạy `forward`/`backward` của lô $t$, còn `transfer_stream` chạy DMA chép H2D của lô $t+1$) có thể thực thi **song song đồng thời** trên các bộ máy độc lập của GPU (Copy Engine chạy song song với Compute Engine).

Tuy nhiên, lập trình đa stream trên PyTorch có hai cạm bẫy chí mạng:
1. **Đo thời gian sai lệch bằng `time.perf_counter()`:** Nếu không gọi `torch.cuda.synchronize()` trước khi bấm giờ bắt đầu và kết thúc, ta chỉ đang đo **độ trễ đẩy lệnh từ Python sang driver CUDA** (~micro giây) chứ không đo thời gian thực thi thật của GPU! Cách chuẩn nhất là dùng `torch.cuda.Event(enable_timing=True)` đo trực tiếp dấu thời gian phần cứng ngay trên stream.
2. **Tranh chấp tái sử dụng bộ nhớ (Caching Allocator Race Condition):** Bộ cấp phát bộ nhớ đệm (Caching Allocator) của PyTorch thu hồi vùng nhớ của một tensor ngay khi bộ đếm tham chiếu Python về 0 *theo tiến độ của stream tạo ra nó*. Nếu tensor `x` được cấp phát trên `transfer_stream` rồi truyền sang `compute_stream` tính toán và biến Python `x` bị xóa sớm, allocator có thể cấp lại đúng địa chỉ VRAM đó cho lô $t+2$ trên `transfer_stream` **trong khi `compute_stream` vẫn đang đọc `x`**! Bắt buộc gọi `x.record_stream(compute_stream)` để báo cho allocator không được tái sử dụng vùng nhớ cho tới khi `compute_stream` xử lý xong.
:::

Đoạn mã dưới đây trình diễn kỹ thuật **Prefetcher đa CUDA Stream** giúp chồng lấp hoàn toàn truyền tải H2D với tính toán GPU, đồng thời đo thời gian chính xác bằng `CUDA Event`:

```python
import torch

class CUDAPrefetcher:
    """Chồng lấp DMA Host-to-Device trên stream riêng với tính toán trên default stream."""
    def __init__(self, loader, device: torch.device):
        self.loader = iter(loader)
        self.device = device
        self.stream = torch.cuda.Stream(device=device)
        self.next_batch = None
        self._preload()

    def _preload(self):
        try:
            x, y = next(self.loader)
        except StopIteration:
            self.next_batch = None
            return
        with torch.cuda.stream(self.stream):
            # Yêu cầu DataLoader đã bật pin_memory=True để H2D chạy DMA không chặn
            self.next_batch = (
                x.to(self.device, non_blocking=True),
                y.to(self.device, non_blocking=True),
            )

    def next(self):
        # Đợi stream truyền tải hoàn tất lô kế tiếp trước khi default stream đọc
        cur_stream = torch.cuda.current_stream(self.device)
        cur_stream.wait_stream(self.stream)
        batch = self.next_batch
        if batch is not None:
            # Báo Caching Allocator giữ bộ nhớ an toàn cho tới khi cur_stream dùng xong
            for t in batch:
                t.record_stream(cur_stream)
            self._preload()
        return batch

def benchmark_cuda_op(fn, *args, warmup: int = 10, iters: int = 50) -> float:
    """Đo độ trễ trung bình (ms) chính xác bằng phần cứng CUDA Event."""
    for _ in range(warmup):
        fn(*args)
    start = torch.cuda.Event(enable_timing=True)
    end = torch.cuda.Event(enable_timing=True)
    start.record()
    for _ in range(iters):
        fn(*args)
    end.record()
    torch.cuda.synchronize()  # Đồng bộ một lần duy nhất sau vòng lặp đo
    return start.elapsed_time(end) / iters
```

---

:::modern2026 CUDA Graphs, Triton, TMA và Kiến trúc Hệ thống GPU năm 2026 | status=evolved
Các quy luật vật lý về phân cấp bộ nhớ (Registers $\to$ SRAM $\to$ L2 $\to$ HBM), mô hình Roofline và truyền dữ liệu bất đồng bộ qua CUDA Stream vẫn chi phối tuyệt đối mọi hệ thống huấn luyện/suy luận năm 2026, đồng thời xuất hiện loạt đột phá giúp áp sát giới hạn phần cứng hơn nữa:

- **CUDA Graphs (`torch.cuda.CUDAGraph` / `torch.compile(mode="reduce-overhead")`):** Với GPU cực nhanh như H100/B200, chi phí CPU đẩy từng lệnh kernel lẻ (~5–15 $\mu$s/kernel) thường vượt cả thời gian GPU thực thi kernel nhỏ (gây hiện tượng *CPU launch-bound*). **CUDA Graphs** ghi lại toàn bộ DAG gồm hàng trăm kernel thành một đồ thị tĩnh trên GPU rồi phát lại bằng duy nhất **1 lệnh khởi chạy CPU**, loại bỏ hoàn toàn độ trễ Python/driver trong vòng giải mã LLM và suy luận thời gian thực.
- **Lập trình Kernel bằng OpenAI Triton thay vì CUDA C++ thuần:** Thay vì tự quản lý từng luồng, xung đột bank Shared Memory hay đồng bộ `__syncthreads()`, **Triton** cho phép kỹ sư viết kernel ở cấp độ **khối (block/tile)** bằng Python và tự động sinh mã PTX tối ưu memory coalescing và SRAM tiling — trở thành ngôn ngữ nền tảng cho FlashAttention, Liger-Kernel và backend `TorchInductor`.
- **Phần cứng Bất đồng bộ Thế hệ mới (Hopper TMA & Blackwell NVLink/FP4):** Kiến trúc NVIDIA Hopper/Blackwell trang bị bộ máy **TMA (Tensor Memory Accelerator)** chuyển trực tiếp khối tensor đa chiều từ HBM vào Shared Memory mà không cần luồng CUDA tính địa chỉ, kết hợp với **FP8/FP4 Tensor Core** và **NVLink Switch** băng thông 1,8 TB/s/GPU cho phép chồng lấp hoàn toàn truyền thông All-Gather / Reduce-Scatter (FSDP2, Tensor/Expert Parallelism) với tính toán GEMM trên hàng nghìn GPU.
- **Chuẩn phân phối trọng số:** `safetensors` cùng cơ chế nạp phân mảnh song song (sharded safetensors + `meta` device + `torch.distributed.checkpoint` DCP bất đồng bộ) đã thay thế gần như triệt để định dạng `.pt`/`.bin` dựa trên `pickle` trên toàn bộ hệ sinh thái mã nguồn mở và doanh nghiệp.
:::
