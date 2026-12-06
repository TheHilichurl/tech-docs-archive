# Chương 2: Mạng Perceptron Đa tầng (MLP), Khởi tạo Trọng số & Điều chuẩn

Mô hình tuyến tính chỉ biểu diễn được các ánh xạ đơn điệu theo từng đặc trưng, hoàn toàn bất lực trước những ranh giới quyết định phi tuyến như bài toán XOR hay nhận dạng thị giác. **Mạng Perceptron Đa tầng (Multilayer Perceptron — MLP)** khắc phục giới hạn này bằng cách xếp chồng các biến đổi affine xen kẽ với hàm kích hoạt phi tuyến. Tuy nhiên, chiều sâu cũng mở ra hai thách thức sống còn: bất ổn số học trong lan truyền xuôi–ngược và nguy cơ quá khớp (overfitting) khi số tham số vượt xa số mẫu huấn luyện.

---

## 1. Kiến trúc MLP và Tiến hóa của Hàm Kích hoạt

Xét một MLP một tầng ẩn với đầu vào $\mathbf{X} \in \mathbb{R}^{n \times d}$, trọng số $\mathbf{W}^{(1)} \in \mathbb{R}^{d \times h}$, $\mathbf{W}^{(2)} \in \mathbb{R}^{h \times q}$ và hàm kích hoạt từng phần tử $\phi(\cdot)$:

$$\mathbf{H} = \phi\big(\mathbf{X}\mathbf{W}^{(1)} + \mathbf{b}^{(1)}\big), \qquad \mathbf{O} = \mathbf{H}\mathbf{W}^{(2)} + \mathbf{b}^{(2)}$$

Nếu loại bỏ $\phi(\cdot)$, phép hợp hai tầng tuyến tính lập tức suy biến thành một tầng tuyến tính duy nhất $\mathbf{X}(\mathbf{W}^{(1)}\mathbf{W}^{(2)}) + (\mathbf{b}^{(1)}\mathbf{W}^{(2)} + \mathbf{b}^{(2)})$. Theo **Định lý Xấp xỉ Toàn năng (Universal Approximation Theorem)**, chỉ cần một tầng ẩn đủ rộng với hàm kích hoạt phi tuyến không phải đa thức, MLP có thể xấp xỉ bất kỳ hàm liên tục nào trên miền compact với độ chính xác tùy ý. Trong thực tế, việc tăng **chiều sâu** (học biểu diễn phân cấp) tiết kiệm số lượng tham số theo cấp số mũ so với việc chỉ mở rộng bề ngang một tầng duy nhất.

### 1.1. Từ Sigmoid/Tanh sang ReLU, GELU, SiLU và SwiGLU

Các hàm kích hoạt bão hòa cổ điển như $\sigma(x) = \frac{1}{1 + e^{-x}}$ (đạo hàm cực đại chỉ $0{,}25$ tại $x=0$, tiến về $0$ khi $|x|$ lớn) và $\tanh(x)$ khiến gradient suy giảm theo cấp số nhân khi đi qua nhiều tầng. Sự chuyển dịch sang họ hàm không bão hòa ở miền dương và hàm có cổng (gated activations) là bước ngoặt của học sâu hiện đại:

| Hàm kích hoạt | Biểu thức toán học | Đặc tính đạo hàm & Hành vi tối ưu |
| :--- | :--- | :--- |
| **ReLU** | $\max(0, x)$ | Đạo hàm bằng $1$ trên $(0, \infty)$, triệt tiêu bão hòa dương; nguy cơ *dying ReLU* khi $x < 0$ vĩnh viễn. |
| **GELU** | $x \cdot \Phi(x) \approx 0{,}5x\big(1 + \tanh(\sqrt{2/\pi}(x + 0{,}044715x^3))\big)$ | Cân trọng số đầu vào theo xác suất chuẩn $\Phi(x) = P(Z \le x)$; trơn khắp nơi, không đơn điệu nhẹ quanh $x \in (-1, 0)$, chuẩn của BERT/GPT-2/ViT. |
| **SiLU (Swish)** | $x \cdot \sigma(x) = \frac{x}{1 + e^{-x}}$ | Khả vi vô hạn ($C^\infty$), tự cổng hóa mượt mà; đạo hàm $\sigma(x)(1 + x(1 - \sigma(x)))$ tránh chết nơ-ron. |
| **SwiGLU** | $\big(\text{SiLU}(\mathbf{x}\mathbf{W}_{\text{gate}}) \odot (\mathbf{x}\mathbf{W}_{\text{up}})\big)\mathbf{W}_{\text{down}}$ | Tương tác song tuyến tính (bilinear gating) giữa hai nhánh chiếu song song; vượt trội nhất trong LLM (Llama, Qwen, PaLM, DeepSeek). |

Trong tầng FFN cổ điển có chiều ẩn $d_{\text{ff}} = 4d$, ta cần $2 \cdot d \cdot 4d = 8d^2$ tham số (2 ma trận). Vì **SwiGLU** dùng 3 ma trận ($\mathbf{W}_{\text{gate}}, \mathbf{W}_{\text{up}}, \mathbf{W}_{\text{down}}$), để bảo toàn cùng tổng số tham số và FLOPs, các kiến trúc hiện đại đặt $d_{\text{ff}} = \frac{2}{3} \cdot 4d = \frac{8}{3}d$ (làm tròn lên bội số của 64 hoặc 256 để tối ưu phân khối Tensor Core trên GPU).

```python
import torch
import torch.nn as nn
import torch.nn.functional as F

class SwiGLUFFN(nn.Module):
    """Tầng FFN chuẩn hiện đại dùng SwiGLU (không bias, căn chỉnh bội số 256)."""
    def __init__(self, d_model: int, multiple_of: int = 256):
        super().__init__()
        hidden = int(8 * d_model / 3)
        hidden = multiple_of * ((hidden + multiple_of - 1) // multiple_of)
        # Gộp W_gate và W_up thành một GEMM duy nhất để tăng arithmetic intensity
        self.w_gate_up = nn.Linear(d_model, 2 * hidden, bias=False)
        self.w_down = nn.Linear(hidden, d_model, bias=False)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        gate, up = self.w_gate_up(x).chunk(2, dim=-1)
        return self.w_down(F.silu(gate) * up)
```

---

## 2. Ổn định Số học & Lý thuyết Khởi tạo Trọng số (Xavier & Kaiming)

Xét mạng sâu $L$ tầng $\mathbf{h}^{(l)} = f_l(\mathbf{h}^{(l-1)}; \mathbf{W}^{(l)})$ với đầu ra $\mathbf{o} = \mathbf{h}^{(L)}$. Theo quy tắc dây chuyền, gradient đối với trọng số tầng $l$ là tích của $L - l$ ma trận Jacobian cục bộ:

$$\frac{\partial \mathbf{o}}{\partial \mathbf{W}^{(l)}} = \underbrace{\frac{\partial \mathbf{h}^{(L)}}{\partial \mathbf{h}^{(L-1)}}}_{\mathbf{M}^{(L)}} \cdots \underbrace{\frac{\partial \mathbf{h}^{(l+1)}}{\partial \mathbf{h}^{(l)}}}_{\mathbf{M}^{(l+1)}} \frac{\partial \mathbf{h}^{(l)}}{\partial \mathbf{W}^{(l)}}$$

Nếu giá trị kỳ dị đặc trưng (singular value) trung bình của mỗi ma trận $\mathbf{M}^{(k)}$ là $\lambda$:
- Khi $\lambda < 1$: tích $\lambda^{L-l}$ tắt dần theo cấp số nhân — hiện tượng **tiêu biến gradient (vanishing gradients)** khiến các tầng đầu gần như đóng băng.
- Khi $\lambda > 1$: tích $\lambda^{L-l}$ tăng vọt thành `inf`/`NaN` — hiện tượng **bùng nổ gradient (exploding gradients)** phá hủy bước cập nhật tối ưu.

Ngoài ra, nếu khởi tạo mọi trọng số cùng một hằng số (ví dụ bằng $0$), mọi nơ-ron trong cùng tầng ẩn sẽ nhận cùng đầu vào, xuất cùng kích hoạt và nhận cùng gradient qua mọi bước lặp — hiện tượng **đối xứng hoàn toàn (symmetry)** khiến một tầng $h$ nơ-ron suy biến tương đương đúng $1$ nơ-ron duy nhất. Do đó, khởi tạo ngẫu nhiên phải thỏa mãn đồng thời hai yêu cầu: **phá vỡ đối xứng** và **bảo toàn phương sai** của cả tín hiệu lan truyền xuôi lẫn gradient lan truyền ngược.

:::concept Giải nghĩa Kỹ thuật: Suy dẫn Phương sai của Xavier (Glorot) và Kaiming (He) Initialization
Xét một tầng tuyến tính không bias $o_i = \sum_{j=1}^{n_{\text{in}}} w_{ij} x_j$ với giả thiết các trọng số $w_{ij}$ và đầu vào $x_j$ độc lập nhau, có kỳ vọng $\mathbb{E}[w_{ij}] = \mathbb{E}[x_j] = 0$, phương sai lần lượt là $\sigma_w^2$ và $\sigma_x^2$. Khi đó:

$$\mathbb{E}[o_i] = 0, \qquad \text{Var}(o_i) = \sum_{j=1}^{n_{\text{in}}} \text{Var}(w_{ij} x_j) = \sum_{j=1}^{n_{\text{in}}} \mathbb{E}[w_{ij}^2]\mathbb{E}[x_j^2] = n_{\text{in}} \sigma_w^2 \sigma_x^2$$

1. **Chế độ tuyến tính / Tanh (Xavier / Glorot, 2010):** Quanh $0$, $\tanh(o) \approx o$ nên để bảo toàn phương sai pha xuôi ($\text{Var}(o_i) = \text{Var}(x_j)$) cần $n_{\text{in}}\sigma_w^2 = 1$. Phân tích đối xứng ở pha ngược cho điều kiện $n_{\text{out}}\sigma_w^2 = 1$. Dung hòa hai điều kiện thu được **Khởi tạo Xavier**:

$$\text{Var}(w_{ij}) = \frac{2}{n_{\text{in}} + n_{\text{out}}}, \qquad w_{ij} \sim \mathcal{U}\!\left(-\sqrt{\frac{6}{n_{\text{in}} + n_{\text{out}}}},\; \sqrt{\frac{6}{n_{\text{in}} + n_{\text{out}}}}\right)$$

2. **Chế độ ReLU (Kaiming / He, 2015):** Khi $x_j = \text{ReLU}(z_j)$ với $z_j$ có phân phối đối xứng quanh $0$, một nửa miền bị cắt về $0$ nên $\mathbb{E}[x_j^2] = \frac{1}{2}\text{Var}(z_j)$ (lưu ý $\mathbb{E}[x_j] \neq 0$, ta tính trực tiếp mô-men bậc hai $\mathbb{E}[x_j^2]$). Thay vào công thức phương sai pha xuôi:

$$\text{Var}(o_i) = n_{\text{in}} \sigma_w^2 \mathbb{E}[x_j^2] = \frac{1}{2} n_{\text{in}} \sigma_w^2 \text{Var}(z_j)$$

Để phương sai không suy giảm đi một nửa sau mỗi tầng (sẽ giảm $2^{-L}$ sau $L$ tầng!), ta bắt buộc nhân đôi phương sai trọng số:

$$\text{Var}(w_{ij}) = \frac{2}{n_{\text{in}}} \quad (\text{fan\_in}) \qquad \text{hoặc} \qquad \text{Var}(w_{ij}) = \frac{2}{n_{\text{out}}} \quad (\text{fan\_out})$$

Tổng quát cho LeakyReLU hệ số góc âm $\alpha$, mẫu số trở thành $(1 + \alpha^2)$ nên $\text{Var}(w_{ij}) = \frac{2}{(1 + \alpha^2)n_{\text{in}}}$.
:::

Đoạn mã dưới đây kiểm chứng thực nghiệm sự khác biệt giữa khởi tạo sai chuẩn và Kaiming trên MLP sâu 30 tầng dùng ReLU:

```python
import torch
import torch.nn as nn

def probe_deep_mlp(init_mode: str, depth: int = 30, width: int = 512):
    layers = [nn.Linear(width, width, bias=False) for _ in range(depth)]
    for layer in layers:
        if init_mode == "bad_small":
            nn.init.normal_(layer.weight, mean=0.0, std=0.01)
        elif init_mode == "xavier":
            nn.init.xavier_normal_(layer.weight)
        elif init_mode == "kaiming":
            nn.init.kaiming_normal_(layer.weight, nonlinearity="relu")

    x = torch.randn(64, width, requires_grad=True)
    h = x
    for layer in layers:
        h = torch.relu(layer(h))
    h.pow(2).mean().backward()
    print(f"{init_mode:10s} | final act std={h.std().item():.3e} | input grad std={x.grad.std().item():.3e}")

for mode in ("bad_small", "xavier", "kaiming"):
    probe_deep_mlp(mode)
# bad_small  -> act std ~ 0 (underflow hoàn toàn về 0)
# xavier     -> act std suy giảm theo (1/sqrt(2))^30 ~ 3e-5
# kaiming    -> act std ổn định O(1), gradient lan truyền thông suốt!
```

---

## 3. Điều chuẩn Trọng số: $L_2$ Regularization vs Decoupled Weight Decay

Khi mô hình có dung lượng lớn hơn nhiều so với lượng mẫu huấn luyện, tối ưu hóa trên tập huấn luyện dễ bám sát nhiễu ngẫu nhiên (overfitting). Một cách kiểm soát độ phức tạp hàm là giới hạn chuẩn Euclid của vector trọng số bằng **điều chuẩn $L_2$ (Ridge / Tikhonov Regularization)**, cộng trực tiếp số hạng phạt vào hàm mất mát:

$$\mathcal{L}_{\text{reg}}(\mathbf{w}, b) = \mathcal{L}(\mathbf{w}, b) + \frac{\lambda}{2}\|\mathbf{w}\|_2^2$$

Lưu ý ta **không phạt hệ số chệch $b$** (và trong mạng hiện đại không phạt tham số scale/shift $\boldsymbol{\gamma}, \boldsymbol{\beta}$ của các tầng chuẩn hóa hay bảng embedding nhất định), vì $b$ chỉ dịch chuyển siêu phẳng mà không làm tăng độ dốc hay độ phức tạp hàm.

Với thuật toán **SGD thuần túy**, quy tắc cập nhật khi thêm phạt $L_2$ là:

$$\mathbf{w}_{t+1} = \mathbf{w}_t - \eta \big(\nabla_{\mathbf{w}}\mathcal{L}(\mathbf{w}_t) + \lambda \mathbf{w}_t\big) = (1 - \eta\lambda)\mathbf{w}_t - \eta \nabla_{\mathbf{w}}\mathcal{L}(\mathbf{w}_t)$$

Ta thấy trọng số bị co ngắn theo tỷ lệ $(1 - \eta\lambda)$ ở mỗi bước — do đó thuật ngữ **Weight Decay** ra đời. Tuy nhiên, đẳng thức giữa phạt $L_2$ và Weight Decay **chỉ đúng với SGD chuẩn** và **hoàn toàn sụp đổ trên các bộ tối ưu thích ứng như Adam**!

:::concept Giải nghĩa Kỹ thuật: Tại sao $L_2$ Regularization không tương đương Weight Decay trong Adam (và Sự ra đời của AdamW)
Trong **Adam**, gradient tại bước $t$ là $\mathbf{g}_t = \nabla_{\mathbf{w}}\mathcal{L}(\mathbf{w}_t)$ được chuẩn hóa bởi căn bậc hai của mô-men bậc hai chạy $\hat{\mathbf{v}}_t$:

- **Nếu dùng phạt $L_2$ cộng vào loss (Adam + $L_2$):** Số hạng $\lambda \mathbf{w}_t$ bị trộn lẫn vào $\tilde{\mathbf{g}}_t = \mathbf{g}_t + \lambda \mathbf{w}_t$, từ đó đi vào cả trung bình trượt $\hat{\mathbf{m}}_t$ lẫn **mẫu số chuẩn hóa $\sqrt{\hat{\mathbf{v}}_t}$**:

$$\mathbf{w}_{t+1} = \mathbf{w}_t - \eta \frac{\hat{\mathbf{m}}_t(\mathbf{g} + \lambda \mathbf{w})}{\sqrt{\hat{\mathbf{v}}_t(\mathbf{g} + \lambda \mathbf{w})} + \epsilon}$$

Hệ quả tai hại là những trọng số có biên độ gradient lớn (mẫu số $\sqrt{\hat{\mathbf{v}}_t}$ lớn) lại chịu lực co trọng số yếu hơn hẳn các trọng số có gradient nhỏ, đồng thời siêu tham số $\lambda$ bị dính chặt vào tốc độ học $\eta$ và lịch trình thích ứng.

- **Decoupled Weight Decay (AdamW — Loshchilov & Hutter, 2019):** Tách hoàn toàn bước suy giảm trọng số ra khỏi bước ước lượng mô-men Adam:

$$\mathbf{w}_{t+1} = (1 - \eta \lambda)\mathbf{w}_t - \eta \frac{\hat{\mathbf{m}}_t(\mathbf{g})}{\sqrt{\hat{\mathbf{v}}_t(\mathbf{g})} + \epsilon}$$

Mọi trọng số giờ đây suy giảm đồng đều theo tỷ lệ cố định $\eta\lambda$ bất kể lịch sử độ lớn gradient, giúp tách rời không gian tinh chỉnh giữa $\eta$ và $\lambda$, cải thiện rõ rệt khả năng tổng quát hóa trên cả CNN lẫn Transformer.
:::

Trong thực chiến PyTorch, ta luôn phân nhóm tham số tường minh để chỉ áp dụng weight decay cho ma trận trọng số 2D+ (tránh làm hỏng `bias` và `LayerNorm`/`RMSNorm` 1D):

```python
import torch
import torch.nn as nn

def build_adamw(model: nn.Module, lr: float = 3e-4, weight_decay: float = 0.01) -> torch.optim.AdamW:
    decay_params, no_decay_params = [], []
    for name, param in model.named_parameters():
        if not param.requires_grad:
            continue
        # Không áp dụng weight decay cho tensor 1D (bias, LayerNorm/RMSNorm scale)
        if param.ndim < 2 or name.endswith(".bias"):
            no_decay_params.append(param)
        else:
            decay_params.append(param)

    param_groups = [
        {"params": decay_params, "weight_decay": weight_decay},
        {"params": no_decay_params, "weight_decay": 0.0},
    ]
    # fused=True hợp nhất toàn bộ bước cập nhật AdamW vào một CUDA kernel duy nhất
    use_fused = torch.cuda.is_available()
    return torch.optim.AdamW(param_groups, lr=lr, betas=(0.9, 0.95), fused=use_fused)
```

---

## 4. Dropout và Nguyên lý Tổng quát hóa trong Học sâu

### 4.1. Inverted Dropout và Diễn giải Tổ hợp Mô hình Ẩn

Một nguồn gây quá khớp phổ biến ở MLP là hiện tượng **đồng thích nghi (co-adaptation)**: các nơ-ron phụ thuộc quá chặt vào tổ hợp tín hiệu đặc thù của một vài nơ-ron khác trên tập huấn luyện và sụp đổ khi gặp dữ liệu mới. **Dropout** (Srivastava et al., 2014) tiêm nhiễu nhân có kỳ vọng không đổi vào từng tầng ẩn bằng cách tắt ngẫu nhiên mỗi đơn vị kích hoạt với xác suất $p \in [0, 1)$ độc lập trên từng bước lặp.

Để kỳ vọng của kích hoạt không bị thay đổi giữa pha huấn luyện và pha suy luận (tránh phải nhân hệ số $(1 - p)$ lúc suy luận), mọi framework hiện đại cài đặt **Inverted Dropout**:

$$h'_i = \begin{cases} 0 & \text{với xác suất } p \\ \dfrac{h_i}{1 - p} & \text{với xác suất } 1 - p \end{cases} \implies \mathbb{E}[h'_i] = p \cdot 0 + (1 - p)\frac{h_i}{1 - p} = h_i$$

Ở pha suy luận (`model.eval()`), Dropout biến thành phép đồng nhất $h'_i = h_i$, xấp xỉ trung bình hình học của một **tổ hợp hàm mũ gồm $2^H$ mạng con chia sẻ trọng số** (với $H$ là tổng số đơn vị ẩn). Do sự khác biệt hành vi này, việc quên gọi `model.eval()` trước khi đánh giá hoặc suy luận là lỗi nghiêm trọng gây ra kết quả không xác định và tụt độ chính xác đột ngột.

```python
import torch

def inverted_dropout(x: torch.Tensor, p: float, training: bool = True) -> torch.Tensor:
    if not training or p == 0.0:
        return x
    if p == 1.0:
        return torch.zeros_like(x)
    # Sinh mặt nạ Bernoulli hiệu quả trên cùng device/dtype của x
    keep_prob = 1.0 - p
    mask = (torch.rand_like(x) < keep_prob).to(x.dtype)
    return (mask * x) / keep_prob
```

### 4.2. Tổng quát hóa: Từ Đánh đổi Bias–Variance đến Double Descent

Theo lý thuyết học thống kê cổ điển, khi tăng độ phức tạp mô hình (số tham số $P$ so với số mẫu $n$), lỗi huấn luyện giảm đơn điệu trong khi lỗi tổng quát hóa tạo thành đường cong **chữ U**: vùng *underfitting* (bias cao, phương sai thấp) ở bên trái và vùng *overfitting* (bias thấp, phương sai cao) ở bên phải. Đánh giá năng lực tổng quát hóa đòi hỏi phân chia nghiêm ngặt tập huấn luyện, tập kiểm định (validation — để chọn siêu tham số, thực hiện $K$-fold cross-validation khi dữ liệu ít) và tập kiểm thử (test — tuyệt đối không rò rỉ trong quá trình phát triển).

Tuy nhiên, các mạng nơ-ron sâu hiện đại thường vận hành trong **chế độ siêu tham số hóa (overparameterized regime)** với $P \gg n$, nơi chúng có thể khớp 100% kể cả nhãn ngẫu nhiên (Zhang et al., 2017) nhưng vẫn tổng quát hóa xuất sắc trên dữ liệu thực! Hiện tượng này được giải thích bởi hai cơ chế then chốt:

1. **Đường cong Giảm kép (Double Descent — Belkin et al., 2019):** Khi $P$ tiến tới ngưỡng nội suy ($P \approx n$, lỗi huấn luyện vừa chạm $0$), lỗi kiểm thử thực sự vọt đỉnh đúng như lý thuyết cổ điển vì mô hình phải bẻ cong siêu bề mặt cực gắt để ép khớp đúng $n$ điểm dữ liệu. Nhưng khi tiếp tục đẩy $P \gg n$, không gian nghiệm nội suy mở rộng mạnh, và bộ tối ưu SGD/AdamW có **thiên kiến quy nạp ngầm (implicit bias)** tự động chọn ra nghiệm trơn có chuẩn tối thiểu và biên rộng — khiến lỗi kiểm thử tiếp tục **giảm sâu hơn nữa** vượt cả điểm tối ưu cổ điển.
2. **Sự sụp đổ của lỗi tổng quát hóa muộn (Grokking):** Trên các tác vụ có cấu trúc toán học/thuật toán, khi huấn luyện kéo dài kết hợp với `AdamW` weight decay, mô hình có thể đạt 100% độ chính xác huấn luyện từ rất sớm (học thuộc lòng) trong khi độ chính xác kiểm thử ở mức ngẫu nhiên, rồi đột ngột nhảy vọt lên ~100% sau hàng chục nghìn bước khi weight decay dần loại bỏ mạch học thuộc cồng kềnh để giữ lại mạch tổng quát gọn nhẹ hơn.

---

:::modern2026 MLP, Khởi tạo μP, Điều chuẩn và Quy luật Mở rộng năm 2026 | status=evolved
Các nguyên lý nền tảng về phi tuyến tính, bảo toàn phương sai tín hiệu và kiểm soát phức tạp vẫn giữ nguyên giá trị cốt lõi, song thực hành kỹ thuật năm 2026 đã chuyển dịch rõ rệt so với giai đoạn D2L cổ điển:

- **Từ Kaiming độc lập sang Tham số hóa Cập nhật Cực đại ($\mu$P — Maximal Update Parametrization):** Khởi tạo Xavier/Kaiming chỉ đảm bảo ổn định tại bước $t = 0$, nhưng khi mở rộng chiều rộng mạng từ $d = 512$ lên $d = 8192$, tốc độ học tối ưu lại dịch chuyển khiến việc dò siêu tham số trên mô hình trăm tỷ tham số bất khả thi. **$\mu$P** (Yang et al., 2022) đồng bộ quy luật tỷ lệ theo chiều rộng cho cả phương sai khởi tạo lẫn tốc độ học theo từng tầng, cho phép tinh chỉnh siêu tham số trên mô hình proxy vài chục triệu tham số rồi **chuyển giao trực tiếp (zero-shot hyperparameter transfer)** sang mô hình khổng lồ. Kết hợp tỷ lệ hóa nhánh thặng dư $\frac{1}{\sqrt{2L}}$ ở tầng chiếu đầu ra, mạng sâu hàng trăm tầng hội tụ cực kỳ ổn định.
- **Sự thoái trào của Dropout trong tiền huấn luyện LLM:** Trong tiền huấn luyện (pretraining) hiện đại trên hàng nghìn tỷ token (thường chỉ đi qua dữ liệu 1–2 epoch, hiếm khi lặp mẫu), **Dropout hầu như được đặt bằng `0.0`** vì nhiễu nhân làm giảm hiệu quả học trên mỗi FLOP mà không còn cần chống học thuộc. Trọng tâm điều chuẩn chuyển sang **AdamW Weight Decay** (thường $\lambda = 0{,}1$), **Gradient Clipping** (cắt chuẩn toàn cục $\|\mathbf{g}\|_2 \le 1{,}0$), **Z-Loss** (ổn định logits đầu ra) và tăng cường dữ liệu (Mixup, CutMix, RandAugment, Stochastic Depth / DropPath trong thị giác máy tính).
- **Trỗi dậy của bộ tối ưu thế hệ mới (Muon, SOAP) bên cạnh AdamW:** Trong khi `AdamW` vẫn là tiêu chuẩn phổ quát nhất, các nghiên cứu 2025–2026 chứng minh rằng cập nhật trực giao hóa ma trận trọng số 2D bằng phép lặp Newton–Schulz (như **Muon** — MomentUm Orthogonalized by Newton-Schulz) mang lại tốc độ hội tụ vượt trội cho các tầng tuyến tính/MLP và Transformer, mở ra hướng điều chuẩn hình học trực tiếp trên phổ giá trị kỳ dị của ma trận trọng số.
:::
