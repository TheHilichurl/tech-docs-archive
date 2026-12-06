# Chương 1: Tensor, Cơ chế Tự động Vi phân (Autograd) & Mô hình Tuyến tính

Mọi hệ thống học sâu hiện đại đều đặt nền móng trên ba trụ cột: cấu trúc **Tensor** ánh xạ trực tiếp xuống bộ nhớ song song, động cơ **tự động vi phân (Autograd)** thực thi quy tắc dây chuyền chính xác, và lớp **mô hình tuyến tính** cho hồi quy lẫn phân loại. Chương này mổ xẻ cả cơ sở toán học tối ưu lẫn cơ chế nội tại của PyTorch/CUDA.

---

## 1. Bố cục Bộ nhớ Tensor: Storage, Stride, Contiguous và Broadcasting

Dù tensor bậc $d$ có hình dạng $(N_0, \dots, N_{d-1})$, bộ nhớ vật lý (CPU RAM, GPU HBM) luôn là mảng byte tuyến tính 1D. PyTorch tách `torch.Tensor` (`c10::TensorImpl` trong C++) thành hai lớp độc lập:

1. **Vùng lưu trữ (`UntypedStorage`):** Mảng byte liên tục duy nhất trên một thiết bị (`cpu`, `cuda:0`). Nhiều tensor có thể cùng trỏ về một `UntypedStorage`.
2. **Siêu dữ liệu (View Header):** Lưu `sizes`, `strides`, `storage_offset` ($o_0$), `dtype` và `device`.

### 1.1. Ánh xạ Stride, Contiguous và Hiệu năng Phần cứng

Với kích thước $(N_0, \dots, N_{d-1})$, bước nhảy $(s_0, \dots, s_{d-1})$ và độ lệch khởi điểm $o_0$, vị trí tuyến tính của phần tử $T[i_0, \dots, i_{d-1}]$ được tính theo biểu thức affine:

$$\text{offset}(i_0, \dots, i_{d-1}) = o_0 + \sum_{k=0}^{d-1} i_k s_k$$

Theo chuẩn **row-major (C-contiguous)**, tensor là **liên tục (contiguous)** khi chiều trong cùng có bước nhảy bằng $1$ và mỗi chiều ngoài có bước nhảy bằng tích kích thước các chiều bên trong:

$$s_{d-1} = 1, \qquad s_k = \prod_{j=k+1}^{d-1} N_j \quad \forall k \in \{0, \dots, d-2\}$$

Nhờ tách siêu dữ liệu khỏi bộ nhớ, các thao tác `view`, `transpose`, `permute`, `slice`, `narrow`, `squeeze`, `unsqueeze` và `expand` đều là **zero-copy view**: chúng không cấp phát VRAM mà chỉ tạo header `TensorImpl` mới. Khi chuyển vị ma trận $3 \times 4$ có `stride=(4, 1)`, `x.t()` chỉ đổi thành `shape=(4, 3)` và `stride=(1, 4)` với `is_contiguous() == False`. Gọi `x.t().view(-1)` sẽ phát sinh `RuntimeError` vì không tồn tại bộ stride đơn lẻ mô tả phép trải phẳng lát cắt gián đoạn; ta cần gọi `.contiguous()` (sao chép sắp xếp lại byte) hoặc `.reshape()` (trả về view nếu được, tự copy nếu bắt buộc).

Trên GPU, tính `contiguous` chi phối trực tiếp **memory coalescing**: khi 32 luồng trong một warp đọc 32 phần tử liên tiếp có `stride = 1`, bộ điều khiển bộ nhớ gộp thành một giao dịch cache line 128 byte duy nhất. Ngược lại, đọc dọc theo chiều có stride lớn gây phân mảnh truy cập, làm sụt băng thông hiệu dụng nghiêm trọng.

### 1.2. Broadcasting không Cấp phát Bộ nhớ

**Broadcasting** cho phép thực hiện phép toán từng phần tử giữa hai tensor khác hình dạng bằng quy tắc căn lề từ phải sang trái: hai chiều tương thích nếu bằng nhau hoặc một chiều bằng $1$ (chiều thiếu bên trái được ngầm điền $1$). Ở tầng hệ thống, `expand()` và broadcasting không nhân bản dữ liệu như `repeat()`, mà gán **`stride = 0`** cho chiều mở rộng. Mọi chỉ số $i_k$ dọc chiều đó đều ánh xạ về cùng một địa chỉ vật lý, tốn **0 byte** bộ nhớ phụ.

:::concept Giải nghĩa Kỹ thuật: Zero-Copy View, Stride = 0 và Bẫy In-Place
Xét `a = torch.randn(4, 1)` (16 byte `float32`, `stride=(1, 1)`):
- `b = a.expand(4, 1024)` tạo view có `stride=(1, 0)` và `b.data_ptr() == a.data_ptr()`, cấp phát thêm **0 byte**.
- `c = a.repeat(1, 1024)` cấp phát hẳn vùng nhớ mới $16\,\text{KB}$ với `stride=(1024, 1)`.

Nếu thực hiện ghi tại chỗ `b += 1.0`, PyTorch chặn ngay bằng `RuntimeError` vì nhiều phần tử logic trỏ về cùng một ô nhớ vật lý (gây race condition khi ghi song song). Kể cả với view hợp lệ không trùng địa chỉ như `y = x[:, ::2]`, phép `y.mul_(2)` vẫn sửa trực tiếp dữ liệu gốc của `x` và làm tăng `version_counter`, có thể làm hỏng pha truyền ngược của Autograd.
:::

```python
import torch

# 1. Storage, stride và zero-copy transpose
x = torch.arange(12, dtype=torch.float32).reshape(3, 4)
x_t = x.t()
assert x.data_ptr() == x_t.data_ptr() and not x_t.is_contiguous()
print(f"x stride={x.stride()}, x_t stride={x_t.stride()}")

# 2. expand (stride=0) vs repeat (copy thật)
col = torch.randn(4, 1)
exp_view = col.expand(4, 1024)
rep_copy = col.repeat(1, 1024)
print(f"expand stride={exp_view.stride()}, shared={exp_view.data_ptr() == col.data_ptr()}")
print(f"repeat stride={rep_copy.stride()}, shared={rep_copy.data_ptr() == col.data_ptr()}")

# 3. Cửa sổ trượt 1D zero-copy bằng as_strided
sig = torch.arange(6, dtype=torch.float32)
windows = sig.as_strided(size=(4, 3), stride=(1, 1))  # shape (4, 3), không copy
```

---

## 2. Đồ thị Tính toán Động & Tự động Vi phân Ngược (Reverse-Mode Autograd)

Để tối thiểu hóa hàm mất mát vô hướng $\mathcal{L}(\boldsymbol{\theta})$ với $\boldsymbol{\theta} \in \mathbb{R}^P$ ($P \sim 10^7\text{--}10^{11}$), vi phân ký hiệu gặp *bùng nổ biểu thức* trước vòng lặp/phân nhánh, còn sai phân hữu hạn vừa chịu sai số chặt cụt–làm tròn vừa đòi hỏi $O(P)$ lượt chạy xuôi. **Tự động vi phân (AD)** phân rã chương trình thành các phép toán sơ cấp đã biết đạo hàm cục bộ chính xác đến độ chính xác máy rồi ghép bằng quy tắc dây chuyền.

### 2.1. Forward-Mode (JVP) vs Reverse-Mode (VJP)

Xét hàm hợp $f: \mathbb{R}^n \to \mathbb{R}^m$ gồm $L$ bước $\mathbf{z}^{(k)} = g_k(\mathbf{z}^{(k-1)})$, với Jacobian toàn cục $\mathbf{J}_f = \mathbf{J}_L \mathbf{J}_{L-1} \cdots \mathbf{J}_1 \in \mathbb{R}^{m \times n}$:

- **Forward-Mode AD (JVP):** Nhân từ phải sang trái với vector tiếp tuyến $\mathbf{v} \in \mathbb{R}^n$: $\mathbf{J}_f \mathbf{v} = \mathbf{J}_L(\cdots(\mathbf{J}_1 \mathbf{v}))$. Mỗi lượt xuôi cho **1 cột** của $\mathbf{J}_f$, cần $n$ lượt để thu đủ Jacobian — chỉ lợi khi $n \ll m$.
- **Reverse-Mode AD (VJP):** Nhân từ trái sang phải với vector đồng tiếp tuyến (cotangent) $\mathbf{u}^\top \in \mathbb{R}^{1 \times m}$:

$$\mathbf{u}^\top \mathbf{J}_f = \big(((\mathbf{u}^\top \mathbf{J}_L)\mathbf{J}_{L-1})\cdots\big)\mathbf{J}_1$$

Mỗi lượt ngược cho **1 hàng** của $\mathbf{J}_f$. Vì hàm mất mát học sâu có $m = 1$ và $n = P \gg 1$, đặt $u = 1$ cho phép thu trọn vẹn $\nabla_{\boldsymbol{\theta}} \mathcal{L} \in \mathbb{R}^P$ chỉ sau **1 lượt xuôi + 1 lượt ngược** với tổng chi phí xấp xỉ $2\text{--}3\times$ lượt xuôi (định lý Baur–Strassen).

### 2.2. Đồ thị Define-by-Run và Quản lý Trạng thái Autograd

PyTorch áp dụng mô hình **Define-by-Run**: đồ thị không chu trình có hướng (DAG) được dựng động ngay khi chạy mã Python, hỗ trợ trọn vẹn luồng điều khiển động (`if`, `while`, đệ quy). Mỗi nút trung gian lưu `grad_fn` (hàm VJP ở tầng C++ như `MmBackward0`, `AddBackward0`) và con trỏ `next_functions` về nút cha. Các tensor tham số khởi tạo trực tiếp với `requires_grad=True` là **tensor lá** (`is_leaf=True`, `grad_fn=None`), gắn với nút `AccumulateGrad` để **cộng dồn** đạo hàm vào `.grad`. Khi cần cắt một tensor khỏi đồ thị (không truyền gradient ngược qua nó), ta gọi `.detach()`.

:::concept Giải nghĩa Kỹ thuật: Vector-Jacobian Product (VJP) và Nút thắt Bộ nhớ Activation
Với tầng tuyến tính $\mathbf{Y} = \mathbf{X}\mathbf{W}^\top$ ($\mathbf{X} \in \mathbb{R}^{B \times d_{\text{in}}}$, $\mathbf{W} \in \mathbb{R}^{d_{\text{out}} \times d_{\text{in}}}$), nhận cotangent $\bar{\mathbf{Y}} = \frac{\partial \mathcal{L}}{\partial \mathbf{Y}}$ từ trên xuống, hàm VJP của `MmBackward0` không dựng Jacobian 4D mà tính trực tiếp hai phép GEMM:

$$\bar{\mathbf{X}} = \bar{\mathbf{Y}} \mathbf{W}, \qquad \bar{\mathbf{W}} = \bar{\mathbf{Y}}^\top \mathbf{X}$$

Để tính $\bar{\mathbf{W}}$ ở pha ngược, Autograd **bắt buộc lưu giữ kích hoạt đầu vào $\mathbf{X}$** từ pha xuôi trong `saved_tensors`. Đây là nguyên nhân chính khiến VRAM huấn luyện bị thống trị bởi *activation memory* tăng tuyến tính theo chiều sâu $L$, kích thước lô $B$ và độ dài chuỗi $S$:
- Ở pha suy luận, luôn bọc bằng `torch.inference_mode()` (nhanh hơn `torch.no_grad()` vì tắt luôn cả `version_counter` và theo dõi view) để loại bỏ hoàn toàn `saved_tensors`.
- Khi thiếu VRAM lúc huấn luyện, **Activation Checkpointing** (`torch.utils.checkpoint`) chủ động bỏ `saved_tensors` trung gian và tính lại cục bộ ở pha ngược, đánh đổi ~33% FLOPs để hạ bộ nhớ từ $O(L)$ xuống $O(\sqrt{L})$.
:::

Ta có thể triển khai nút Autograd tùy biến bằng `torch.autograd.Function` và kiểm chứng độ chính xác VJP bằng sai phân hữu hạn `gradcheck`:

```python
import torch
from torch.autograd import Function, gradcheck

class CustomSiLU(Function):
    @staticmethod
    def forward(ctx, x: torch.Tensor) -> torch.Tensor:
        sig = torch.sigmoid(x)
        ctx.save_for_backward(x, sig)  # Chỉ giữ tensor cần cho VJP
        return x * sig

    @staticmethod
    def backward(ctx, grad_output: torch.Tensor) -> torch.Tensor:
        x, sig = ctx.saved_tensors
        local_grad = sig * (1.0 + x * (1.0 - sig))
        return grad_output * local_grad

x_test = torch.randn(4, 8, dtype=torch.float64, requires_grad=True)
assert gradcheck(CustomSiLU.apply, (x_test,), eps=1e-6, atol=1e-4)
```

---

## 3. Hồi quy Tuyến tính: Diễn giải Xác suất và Mini-Batch SGD

Cho tập dữ liệu $\mathcal{D} = \{(\mathbf{x}^{(i)}, y^{(i)})\}_{i=1}^n$ gom thành ma trận $\mathbf{X} \in \mathbb{R}^{n \times d}$ và nhãn $\mathbf{y} \in \mathbb{R}^n$. Mô hình hồi quy tuyến tính dự đoán $\hat{\mathbf{y}} = \mathbf{X}\mathbf{w} + b\mathbf{1}_n$ bằng cách tối thiểu hóa mất mát bình phương trung bình (MSE):

$$\mathcal{L}(\mathbf{w}, b) = \frac{1}{2n} \|\mathbf{X}\mathbf{w} + b\mathbf{1}_n - \mathbf{y}\|_2^2$$

### 3.1. Liên hệ với Ước lượng Hợp lý Cực đại (MLE)

Giả sử nhãn thực chịu nhiễu cộng Gauss độc lập $y^{(i)} = \mathbf{w}^\top \mathbf{x}^{(i)} + b + \epsilon^{(i)}$ với $\epsilon^{(i)} \sim \mathcal{N}(0, \sigma^2)$. Đối số âm log-hợp lý (NLL) của toàn tập dữ liệu có dạng:

$$-\log P(\mathbf{y} \mid \mathbf{X}; \mathbf{w}, b) = \frac{n}{2}\log(2\pi\sigma^2) + \frac{1}{2\sigma^2} \sum_{i=1}^n \left(\mathbf{w}^\top \mathbf{x}^{(i)} + b - y^{(i)}\right)^2$$

Do $\sigma^2 > 0$ cố định, **MLE dưới nhiễu Gauss tương đương chính xác với tối thiểu hóa MSE** (tương tự, nhiễu Laplace dẫn tới mất mát $L_1$ kháng ngoại lai).

### 3.2. Nghiệm Đóng vs Mini-Batch SGD

Hấp thụ bias vào $\mathbf{w}$ và đặt $\nabla_{\mathbf{w}}\mathcal{L} = \mathbf{0}$ cho ta **Phương trình Chuẩn**:

$$\mathbf{w}^* = (\mathbf{X}^\top \mathbf{X})^{-1}\mathbf{X}^\top \mathbf{y}$$

Tuy nhiên, nghiệm đóng không khả thi trong học sâu vì: (1) tốn $O(nd^2 + d^3)$ phép tính và $O(d^2)$ bộ nhớ; (2) số điều kiện $\kappa(\mathbf{X}^\top\mathbf{X}) = [\kappa(\mathbf{X})]^2$ khuếch đại sai số làm tròn khi đặc trưng đa cộng tuyến; và (3) không tồn tại nghiệm giải tích cho mạng phi tuyến không lồi.

**Mini-Batch SGD** giải quyết bằng cách cập nhật tham số theo gradient trung bình trên một lô ngẫu nhiên $\mathcal{B}_t$ kích thước $B$:

$$\boldsymbol{\theta}_{t+1} \leftarrow \boldsymbol{\theta}_t - \frac{\eta}{B} \sum_{i \in \mathcal{B}_t} \nabla_{\boldsymbol{\theta}} \ell(\mathbf{x}^{(i)}, y^{(i)}; \boldsymbol{\theta}_t)$$

Kích thước lô $B$ cân bằng hai lợi ích: gom $B$ mẫu thành nhân ma trận–ma trận (`GEMM`) giúp bão hòa Tensor Core GPU (đẩy cường độ số học lên vùng *compute-bound*), đồng thời giữ phương sai nhiễu gradient tỷ lệ với $1/B$ giúp thoát điểm yên ngựa và cải thiện tổng quát hóa.

---

## 4. Phân loại Đa lớp: Softmax, Cross-Entropy và Ổn định Số học

Với bài toán phân loại $q$ lớp, nhãn thực được biểu diễn dạng one-hot $\mathbf{y} \in \{0, 1\}^q$ (PyTorch lưu gọn bằng chỉ số `int64` $y^* \in \{0, \dots, q-1\}$). Tầng tuyến tính tính vector điểm thô **logits** $\mathbf{o} = \mathbf{W}^\top \mathbf{x} + \mathbf{b} \in \mathbb{R}^q$, sau đó ánh xạ **Softmax** chuyển logits thành phân phối xác suất hợp lệ:

$$\hat{y}_j = \text{softmax}(\mathbf{o})_j = \frac{\exp(o_j)}{\sum_{k=1}^q \exp(o_k)}$$

### 4.1. Cross-Entropy, Phân kỳ KL và Đạo hàm theo Logits

Áp dụng MLE cho phân phối đa thức $P(\mathbf{y} \mid \mathbf{x}) = \prod_{j=1}^q \hat{y}_j^{y_j}$ cho ra hàm mất mát **Cross-Entropy**:

$$\ell(\mathbf{y}, \hat{\mathbf{y}}) = -\sum_{j=1}^q y_j \log \hat{y}_j = \log\left(\sum_{k=1}^q \exp(o_k)\right) - o_{y^*}$$

Theo Lý thuyết Thông tin, Cross-Entropy phân rã thành $H(P, Q) = H(P) + D_{\mathrm{KL}}(P \| Q)$. Vì entropy dữ liệu $H(P)$ cố định, tối thiểu hóa Cross-Entropy tương đương tối thiểu hóa **Phân kỳ KL** giữa phân phối thực $P$ và phân phối dự đoán $Q$. Đạo hàm trực tiếp theo logits rút gọn cực đẹp:

$$\frac{\partial \ell(\mathbf{y}, \mathbf{o})}{\partial o_j} = \frac{\exp(o_j)}{\sum_{k=1}^q \exp(o_k)} - y_j = \hat{y}_j - y_j$$

Gradient $\nabla_{\mathbf{o}}\ell = \hat{\mathbf{y}} - \mathbf{y}$ luôn bị chặn trong $[-1, 1]$, tỷ lệ trực tiếp với sai lệch xác suất.

### 4.2. Sự cố Tràn số học và Thủ thuật Log-Sum-Exp (LSE Trick)

Tính riêng `softmax` rồi lấy `log` là nguồn gây `NaN` kinh điển do giới hạn động học của chuẩn dấu phẩy động IEEE 754:

| Định dạng | Giá trị hữu hạn cực đại | Ngưỡng tràn $\exp(x) \to \infty$ | Ngưỡng tràn dưới $\exp(x) \to 0$ |
| :--- | :---: | :---: | :---: |
| `float16` | $65{,}504$ | $x > 11{,}09$ | $x < -16{,}64$ |
| `bfloat16` | $\approx 3{,}39 \times 10^{38}$ | $x > 88{,}72$ | $x < -91{,}49$ |
| `float32` | $\approx 3{,}40 \times 10^{38}$ | $x > 88{,}72$ | $x < -103{,}97$ |

Trên `float16`, chỉ cần $o_{\max} = 12$ là $\exp(o_{\max})$ tràn thành `inf` dẫn tới $\text{inf}/\text{inf} = \text{NaN}$; ngược lại nếu $o_{y^*}$ rất nhỏ, xác suất tràn dưới về $0$ làm $-\log(0) = +\infty$.

Khai thác tính bất biến tịnh tiến $\text{softmax}(\mathbf{o} - m\mathbf{1}) = \text{softmax}(\mathbf{o})$, đặt $m = \max_k o_k$ và gộp trực tiếp phép lấy logarit ta được **thủ thuật Log-Sum-Exp (LSE Trick)**:

$$\log \hat{y}_j = (o_j - m) - \log \sum_{k=1}^q \exp(o_k - m)$$

Mọi số mũ $o_k - m \le 0$ nên $\exp(o_k - m) \in [0, 1]$ (**triệt tiêu hoàn toàn tràn trên**), đồng thời luôn tồn tại $k^*$ mà $\exp(o_{k^*} - m) = 1$, ép tổng nằm trong $[1, q]$ (**triệt tiêu hoàn toàn $\log(0)$ và $0/0$**).

```python
import torch
import torch.nn as nn
import torch.nn.functional as F

def naive_ce(logits: torch.Tensor, targets: torch.Tensor) -> torch.Tensor:
    probs = torch.exp(logits) / torch.exp(logits).sum(dim=-1, keepdim=True)
    return -torch.log(probs[torch.arange(logits.size(0)), targets]).mean()

def stable_lse_ce(logits: torch.Tensor, targets: torch.Tensor) -> torch.Tensor:
    z = logits.float()  # Tích lũy ở FP32 khi đầu vào là FP16/BF16
    m = z.max(dim=-1, keepdim=True).values
    lse = m.squeeze(-1) + torch.log(torch.exp(z - m).sum(dim=-1))
    return (lse - z[torch.arange(z.size(0), device=z.device), targets]).mean()

logits_fp16 = torch.tensor([[12.5, 2.0, -5.0], [-20.0, -25.0, -18.0]], dtype=torch.float16)
targets = torch.tensor([0, 2], dtype=torch.long)
print("Naive FP16:", naive_ce(logits_fp16, targets).item())            # nan
print("Stable LSE:", stable_lse_ce(logits_fp16, targets).item())       # ~0.1270
print("F.cross_entropy:", F.cross_entropy(logits_fp16.float(), targets).item())

# Vòng lặp huấn luyện chuẩn: forward trả về raw logits, KHÔNG gắn nn.Softmax
model = nn.Linear(784, 10)
opt = torch.optim.SGD(model.parameters(), lr=0.1)

def train_step(x_b: torch.Tensor, y_b: torch.Tensor) -> float:
    opt.zero_grad(set_to_none=True)          # Giải phóng grad thay vì memset(0)
    loss = F.cross_entropy(model(x_b), y_b)  # Kernel hợp nhất Log-Sum-Exp + NLL
    loss.backward()
    opt.step()
    return loss.item()
```

---

:::modern2026 PyTorch 2.x, torch.compile, Fused Cross-Entropy và Autograd năm 2026 | status=evolved
Biểu diễn Tensor theo Stride, Reverse-Mode Autograd và Log-Sum-Exp vẫn là nền móng bất biến vào năm 2026, nhưng tầng thực thi bên dưới đã tiến hóa mạnh mẽ để loại bỏ nút thắt băng thông bộ nhớ:

- **Biên dịch tự động với `torch.compile` (TorchDynamo + AOTAutograd + TorchInductor):** Ở chế độ eager, chuỗi `max`, `sub`, `exp`, `sum`, `log` phát sinh nhiều CUDA kernel đọc–ghi lặp đi lặp lại xuống HBM. `torch.compile` chặn bytecode Python bằng **TorchDynamo**, trích xuất trước cả đồ thị xuôi–ngược bằng **AOTAutograd**, rồi hạ xuống **Triton kernel hợp nhất** qua **TorchInductor**, giữ toàn bộ trung gian trong thanh ghi/SRAM và tăng tốc 1,5–3 lần.
- **Biến đổi hàm thuần túy (`torch.func`):** PyTorch tích hợp sẵn `vmap`, `grad`, `jacrev`, `jacfwd` (tương đồng JAX), cho phép tính gradient theo từng mẫu riêng lẻ (per-sample gradients) và tích Hessian–Vector (HVP) không cần vòng lặp Python.
- **Fused / Chunked Linear Cross-Entropy cho LLM từ vựng lớn:** Với từ vựng $V \ge 128\text{K}\text{--}256\text{K}$ ở LLM năm 2026 (Llama-3, Qwen, Gemma), vật chất hóa ma trận logits $(B \cdot S) \times V$ ở `float32` cho 32K token tiêu tốn **16–32 GB VRAM** chỉ riêng một tensor. Các kernel như **Liger-Kernel** và **Cut Cross-Entropy** hợp nhất trực tiếp tầng `lm_head` với **Online Log-Sum-Exp** theo từng khối ngay trong SRAM, cắt giảm 80–95% đỉnh VRAM mà kết quả hoàn toàn chính xác.
- **Huấn luyện `BF16` / `FP8` gốc phần cứng:** Trên GPU Hopper/Blackwell, việc duy trì bộ tích lũy `FP32` trong LSE Cross-Entropy và quản lý hệ số tỷ lệ động (dynamic scaling) trở thành kỹ năng tiêu chuẩn bắt buộc.
:::
