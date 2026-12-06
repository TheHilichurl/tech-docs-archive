# Chương 7: Thuật toán Tối ưu hóa Học sâu & Lịch trình Tốc độ học

Chương này tổng hợp và cập nhật toàn bộ Chương 12 (*Optimization Algorithms*) của *Dive into Deep Learning* theo thực tiễn huấn luyện mạng sâu và LLM năm 2026. Mục tiêu tối thượng của học máy là giảm **rủi ro kỳ vọng** trên dữ liệu chưa thấy, nhưng bộ tối ưu chỉ có thể tối thiểu hóa **rủi ro thực nghiệm** phi lồi trong không gian hàng tỷ chiều.

Ta sẽ giải phẫu hình học bề mặt mất mát (điểm yên ngựa, số điều kiện Hessian), đi qua **Minibatch SGD**, **Momentum / Nesterov**, **AdaGrad**, **RMSProp**, phân tích toán học **Adam vs. AdamW (Decoupled Weight Decay)**, khám phá thế hệ bộ tối ưu đột phá **Lion, Muon và Shampoo/SOAP**, rồi kết thúc bằng **Warmup, Cosine Annealing và lịch trình WSD**.

---

## 7.1. Tính Lồi, Hình học Phi lồi, Minibatch SGD & Momentum / Nesterov

D2L đặt nền móng phân tích hội tụ từ **hàm lồi (convex functions)** — nơi bất đẳng thức Jensen $f(\lambda \mathbf{x} + (1-\lambda)\mathbf{y}) \le \lambda f(\mathbf{x}) + (1-\lambda)f(\mathbf{y})$ bảo đảm mọi cực tiểu cục bộ đều là cực tiểu toàn cục và khai triển Taylor bậc hai cho ta điều kiện tối ưu hóa $L$-trơn ($\nabla^2 f(\mathbf{w}) \preceq L\mathbf{I}$):

$$f(\mathbf{w} - \eta \nabla f(\mathbf{w})) \le f(\mathbf{w}) - \eta\!\left(1 - \frac{\eta L}{2}\right)\|\nabla f(\mathbf{w})\|_2^2$$

Từ bất đẳng thức này, tốc độ học tối ưu cục bộ là $\eta = 1/L$ và bước nhảy sẽ phân kỳ nếu $\eta > 2/L$. Tuy nhiên, mạng nơ-ron sâu là hàm **phi lồi cực độ** trong không gian hàng tỷ chiều, nơi hai rào cản lớn nhất của Gradient Descent là:
1. **Điểm yên ngựa (Saddle Points)**: Tại $\nabla f(\mathbf{w}) = \mathbf{0}$, xác suất mọi trị riêng Hessian $\mathbf{H} = \nabla^2 f(\mathbf{w})$ đều dương giảm theo $2^{-d}$; phần lớn điểm dừng là điểm yên ngựa làm chậm thuật toán bậc nhất nếu thiếu nhiễu ngẫu nhiên hoặc quán tính.
2. **Độ điều kiện xấu (Ill-Conditioning)**: Với số điều kiện $\kappa = \lambda_{\max}(\mathbf{H}) / \lambda_{\min}(\mathbf{H}) \gg 1$, tốc độ học bị khóa bởi $\eta < 2/\lambda_{\max}$ để không phân kỳ theo phương dốc, khiến tiến độ dọc đáy thung lũng chỉ đạt $O(1/\kappa)$ và dao động zig-zag triền miên.

**Minibatch SGD** ước lượng gradient trên lô $\mathcal{B}_t$ kích thước $B$: $\mathbf{g}_t = \frac{1}{B}\sum_{i\in \mathcal{B}_t} \nabla f_i(\mathbf{w}_{t-1})$, cân bằng song song GPU với phương sai nhiễu $O(1/B)$ (tận dụng hiệu quả nhất khi $B$ dưới ngưỡng **Critical Batch Size**; khi mở rộng $B$ lên $k\times$, quy tắc thực nghiệm tăng $\eta \propto k$ cho SGD hoặc $\eta \propto \sqrt{k}$ cho AdamW). Trong huấn luyện phân tán khi GPU thiếu VRAM cho batch lớn, **Gradient Accumulation** cộng dồn gradient qua $K$ micro-batch trước khi gọi `optimizer.step()`, cho kết quả toán học tương đương tuyệt đối với batch lớn $K \cdot B_{\text{micro}}$ (ngoại trừ các tầng phụ thuộc thống kê lô như BatchNorm).

Để triệt tiêu zig-zag và tích lũy vận tốc dọc đáy thung lũng, **Polyak Momentum** duy trì trung bình trượt hàm mũ $\mathbf{v}_t$ ($\beta \in [0.9, 0.99]$), hạ độ phức tạp hội tụ trên hàm lồi mạnh từ $O(\kappa \log(1/\epsilon))$ xuống $O(\sqrt{\kappa}\log(1/\epsilon))$. **Nesterov Accelerated Gradient (NAG)** cải tiến bằng bước "nhìn trước" tính đạo hàm tại vị trí dự phóng $\mathbf{w}_{t-1} - \eta\beta\mathbf{v}_{t-1}$ giúp tự hãm phanh chống vọt lố:

$$\mathbf{v}_t = \beta \mathbf{v}_{t-1} + \nabla f(\mathbf{w}_{t-1} - \eta \beta \mathbf{v}_{t-1}), \qquad \mathbf{w}_t = \mathbf{w}_{t-1} - \eta \mathbf{v}_t$$

---

## 7.2. Bộ tối ưu Thích nghi: AdaGrad, RMSProp, Adam & AdamW

Khi biên độ gradient giữa các tầng (Embedding, Attention, FFN) chênh lệch nhiều bậc độ lớn, các thuật toán thích nghi xây dựng **bộ tiền điều kiện đường chéo** tự co giãn bước nhảy theo từng tọa độ:

- **AdaGrad**: Tích lũy bình phương gradient $\mathbf{s}_t = \mathbf{s}_{t-1} + \mathbf{g}_t^2$ và cập nhật $\mathbf{w}_t = \mathbf{w}_{t-1} - \frac{\eta}{\sqrt{\mathbf{s}_t + \epsilon}} \odot \mathbf{g}_t$. Rất tốt cho đặc trưng thưa, nhưng $\mathbf{s}_t$ tăng đơn điệu vô hạn làm tốc độ học tắt sớm trong mạng sâu.
- **RMSProp & Adadelta**: Thay tổng tích lũy bằng trung bình trượt hàm mũ $\mathbf{s}_t = \gamma \mathbf{s}_{t-1} + (1-\gamma)\mathbf{g}_t^2$, tách rời thang đo thích nghi khỏi tổng số bước huấn luyện (biến thể **Adadelta** trong D2L loại bỏ cả tham số $\eta$ bằng cách duy trì thêm trung bình trượt của bình phương bước cập nhật $\Delta \mathbf{w}_t^2$ để khớp thứ nguyên vật lý, nhưng ít phổ biến hơn RMSProp/Adam trong LLM).
- **Adam & Yogi**: Kết hợp quán tính bậc nhất $\mathbf{m}_t$ và phương sai bậc hai $\mathbf{v}_t$ kèm hiệu chỉnh độ lệch khởi tạo:

$$\begin{aligned}
\mathbf{m}_t &= \beta_1 \mathbf{m}_{t-1} + (1 - \beta_1)\mathbf{g}_t, \qquad \hat{\mathbf{m}}_t = \frac{\mathbf{m}_t}{1 - \beta_1^t} \\
\mathbf{v}_t &= \beta_2 \mathbf{v}_{t-1} + (1 - \beta_2)\mathbf{g}_t^2, \qquad \hat{\mathbf{v}}_t = \frac{\mathbf{v}_t}{1 - \beta_2^t}
\end{aligned}$$

(Biến thể **Yogi** trong D2L thay cập nhật $\mathbf{v}_t$ bằng dấu $\operatorname{sign}(\mathbf{g}_t^2 - \mathbf{v}_{t-1})$ để chống gai phương sai.) Một kinh nghiệm thực chiến tối quan trọng khi huấn luyện LLM bằng **AdamW** là chỉnh lại cặp siêu tham số mặc định của PyTorch: thay $\beta_2 = 0.999$ xuống **$\beta_2 = 0.95$** (để bộ ước lượng phương sai phản ứng nhanh hơn trước các gai gradient trên văn bản nhiễu) và giữ $\epsilon = 10^{-8}$ (hoặc $10^{-15}$ khi dùng `adam-atan2` chống suy giảm độ lớn). Đồng thời, **AdamW** thay phạt L2 cổ điển bằng **Decoupled Weight Decay**:

$$\mathbf{w}_t = (1 - \eta \lambda)\mathbf{w}_{t-1} - \eta \frac{\hat{\mathbf{m}}_t}{\sqrt{\hat{\mathbf{v}}_t} + \epsilon}$$

:::concept Tại sao L2 Regularization trong Adam KHÔNG tương đương với AdamW?
Với SGD thuần, thêm $\frac{\lambda}{2}\|\mathbf{w}\|_2^2$ vào hàm mất mát cho $\mathbf{w}_t = \mathbf{w}_{t-1} - \eta(\mathbf{g}_t + \lambda\mathbf{w}_{t-1}) = (1-\eta\lambda)\mathbf{w}_{t-1} - \eta\mathbf{g}_t$ — hai dạng trùng khít nhau.

Nhưng trong **Adam**, số hạng $\lambda\mathbf{w}_{t-1}$ bị nuốt vào mẫu số thích nghi $\sqrt{\hat{\mathbf{v}}_t}$, sinh ra lực suy giảm $\Delta \mathbf{w}_{\text{L2}} \approx -\eta \frac{\lambda\mathbf{w}_{t-1}}{\sqrt{\hat{\mathbf{v}}_t}+\epsilon}$. Các trọng số có gradient lịch sử lớn bị phạt yếu hơn hẳn các trọng số có gradient nhỏ, phá hỏng tác dụng điều chuẩn đồng đều! **AdamW** tách hẳn $-\eta\lambda\mathbf{w}_{t-1}$ ra khỏi phép chia $\sqrt{\hat{\mathbf{v}}_t}$ (và luôn miễn weight decay cho vector bias cùng tham số scale của LayerNorm/RMSNorm).
:::

---

## 7.3. Thế hệ Bộ tối ưu Mới: Lion, Muon & Shampoo / SOAP

AdamW tiêu tốn tới **$8$ byte trạng thái `FP32` cho mỗi tham số** ($\mathbf{m}_t, \mathbf{v}_t$) và bỏ qua tương quan ngoài đường chéo giữa hàng và cột của ma trận trọng số. Ba đại diện tiêu biểu 2023–2026 đang định nghĩa lại biên giới tối ưu hóa:

1. **Lion (EvoLved Sign Momentum)**: Bỏ hoàn toàn bộ đệm phương sai $\mathbf{v}_t$ (giảm 50% VRAM optimizer) và cập nhật theo dấu nội suy quán tính $\mathbf{u}_t = \operatorname{sign}(\beta_1\mathbf{m}_{t-1} + (1-\beta_1)\mathbf{g}_t)$, $\mathbf{m}_t = \beta_2\mathbf{m}_{t-1} + (1-\beta_2)\mathbf{g}_t$. Bước cập nhật có chuẩn $L_\infty$ đồng đều đóng vai trò điều chuẩn tốt (nhưng cần $\eta$ nhỏ hơn $3\times$–$10\times$ so với AdamW).
2. **Muon (MomentUm Orthogonalized by Newton–Schulz)**: Đột phá tối ưu hóa lớn nhất 2025–2026 cho ma trận trọng số ẩn 2D $\mathbf{W} \in \mathbb{R}^{m\times n}$. Thay vì giảm dốc từng phần tử, Muon tối ưu theo **chuẩn phổ (spectral norm)** bằng cách **trực giao hóa ma trận quán tính $\mathbf{M}_t = \mathbf{U}\mathbf{\Sigma}\mathbf{V}^\top$** về thừa số cực $\mathbf{U}\mathbf{V}^\top$ thông qua đúng **5 vòng lặp đa thức bậc năm Newton–Schulz ở `BF16`**:

$$\mathbf{M}_t = \mu\mathbf{M}_{t-1} + \mathbf{G}_t, \qquad \mathbf{O}_t = \operatorname{NS}_5(\mathbf{M}_t) \approx \mathbf{U}\mathbf{V}^\top, \qquad \mathbf{W}_t = (1 - \eta\lambda)\mathbf{W}_{t-1} - \eta\sqrt{\max(1, m/n)}\,\mathbf{O}_t$$

Nhờ chỉ dùng phép `matmul` trên Tensor Cores (chi phí phụ $<2\%$ FLOPs) và chuẩn hóa mọi giá trị kỳ dị về $\approx 1$, Muon khuếch đại công bằng các phương yếu trong ma trận trọng số và hội tụ nhanh hơn AdamW **$1.3\times$–$2\times$** theo FLOPs (dùng kèm AdamW cho Embedding/Norm/LM-Head).
3. **Shampoo & SOAP**: Shampoo tiền điều kiện bậc hai dạng Kronecker bằng hai ma trận cỡ nhỏ $\mathbf{L}_t = \sum \mathbf{G}_\tau\mathbf{G}_\tau^\top$ và $\mathbf{R}_t = \sum \mathbf{G}_\tau^\top\mathbf{G}_\tau$. **SOAP** chứng minh Shampoo tương đương chạy AdaGrad trong cơ sở riêng của $(\mathbf{L}_t, \mathbf{R}_t)$, nên định kỳ cập nhật ma trận trực giao riêng $(\mathbf{Q}_L, \mathbf{Q}_R)$, xoay gradient vào không gian khử tương quan $\tilde{\mathbf{G}}_t = \mathbf{Q}_L^\top \mathbf{G}_t \mathbf{Q}_R$, chạy thẳng **AdamW** trong đó rồi xoay ngược về — vượt trội AdamW ~35–40% hiệu suất mẫu.

### Bảng Đối chiếu Thực chiến các Bộ tối ưu hóa (2026)

| Bộ tối ưu | Bộ nhớ Trạng thái / Tham số (`FP32`) | Hình học Tiền điều kiện | Tốc độ học ($\eta$) tương đối | Kịch bản Áp dụng Tối ưu |
| :--- | :--- | :--- | :--- | :--- |
| **SGD + Momentum** | 4 byte ($\mathbf{v}_t$) | Đẳng hướng ($L_2$) | Cao ($10^{-2} - 10^{-1}$) | CNN thị giác kinh điển, tổng quát hóa ảnh nhỏ |
| **AdamW** | 8 byte ($\mathbf{m}_t, \mathbf{v}_t$) | Đường chéo từng tọa độ | Trung bình ($10^{-4} - 10^{-3}$) | Chuẩn mặc định đa dụng cho mọi Transformer/ViT |
| **Lion** | 4 byte ($\mathbf{m}_t$) | Dấu từng tọa độ ($L_\infty$) | Rất thấp ($\eta_{\text{AdamW}} / 5$) | ViT, Diffusion, bài toán thiếu VRAM trạng thái |
| **Muon (2D)** | 4 byte ($\mathbf{M}_t$) | Trực giao phổ ($\mathbf{U}\mathbf{V}^\top$) | Cao ($10^{-2}$ cho khối 2D) | Tiền huấn luyện LLM quy mô lớn (ghép AdamW cho 1D) |
| **SOAP** | 8 byte + $\mathbf{Q}_L, \mathbf{Q}_R$ | Kronecker bậc hai + AdamW | Tương đương AdamW | Huấn luyện giới hạn ngân sách token / mẫu dữ liệu |

---

## 7.4. Lịch trình Tốc độ học: Warmup, Cosine Annealing & WSD

- **Linear Warmup**: Tăng tuyến tính $\eta_t = \eta_{\max} \cdot t / T_w$ trong 1–5% bước đầu để ổn định ước lượng phương sai $\hat{\mathbf{v}}_t$ và tránh gai mất mát tại vùng khởi tạo độ cong cao.
- **Cosine Annealing**: Hạ trơn theo nửa chu kỳ cosin $\eta_t = \eta_{\min} + \frac{1}{2}(\eta_{\max}-\eta_{\min})(1 + \cos(\pi\frac{t-T_w}{T_{\text{total}}-T_w}))$. Nhược điểm lớn: **phải chốt cứng tổng số bước $T_{\text{total}}$ ngay từ đầu**, gây khó khăn nếu muốn tiếp tục tiền huấn luyện thêm dữ liệu mới.
- **WSD (Warmup–Stable–Decay — Chuẩn Vàng 2024–2026)**: Chia thành 3 pha: **Warmup** ($0 \to \eta_{\max}$), **Stable** (giữ hằng số $\eta_{\max}$ bao lâu tùy ý để mở rộng huấn luyện liên tục), và **Decay / Cooldown** (hạ nhanh theo tuyến tính hoặc $1 - \sqrt{t}$ trong 10–20% bước cuối kết hợp trộn dữ liệu toán/mã nguồn siêu sạch). Một nhánh Stable duy nhất có thể rẽ ra nhiều mô hình Cooldown khác nhau mà đạt loss ngang hoặc tốt hơn Cosine tối ưu. Kết hợp thêm **Trung bình Trọng số (EMA / SWA / Model Soups)** dọc theo pha Cooldown giúp làm mượt quỹ đạo cuối cùng và nhích thêm 0.5–1.5 điểm benchmark miễn phí mà không tốn thêm FLOPs suy luận.

### Hiện thực PyTorch Thực chiến: Tách nhóm Weight Decay (AdamW), Muon 2D & WSD

Một kỹ thuật bắt buộc trong mọi mã nguồn huấn luyện Transformer chuẩn mực là tách danh sách tham số: **chỉ áp weight decay lên các tensor từ 2 chiều trở lên** (ma trận Linear/Conv), tuyệt đối đặt `weight_decay=0.0` cho bias và trọng số 1D của `RMSNorm`/`LayerNorm`, đồng thời dùng `fused=True` trên CUDA để gộp toàn bộ vòng cập nhật vào một kernel duy nhất:

```python
import math
import torch
from torch.optim import Optimizer


def configure_adamw_groups(model: torch.nn.Module, lr: float = 3e-4, wd: float = 0.1):
    """Tách tham số >=2D (áp weight decay) khỏi bias/Norm 1D (weight_decay=0)."""
    decay = [p for p in model.parameters() if p.requires_grad and p.ndim >= 2]
    no_decay = [p for p in model.parameters() if p.requires_grad and p.ndim < 2]
    return torch.optim.AdamW(
        [{"params": decay, "weight_decay": wd}, {"params": no_decay, "weight_decay": 0.0}],
        lr=lr, betas=(0.9, 0.95), eps=1e-8, fused=torch.cuda.is_available(),
    )


@torch.no_grad()
def newton_schulz_5(G: torch.Tensor, eps: float = 1e-7) -> torch.Tensor:
    """Trực giao hóa ma trận 2D về thừa số cực UV^T bằng 5 bước Newton-Schulz BF16."""
    a, b, c = 3.4445, -4.7750, 2.0315
    X = G.bfloat16()
    transposed = X.size(0) > X.size(1)
    if transposed:
        X = X.T
    X = X / (X.norm() + eps)
    for _ in range(5):
        A = X @ X.T
        X = a * X + (b * A + c * (A @ A)) @ X
    return X.T if transposed else X


class Muon2D(Optimizer):
    def __init__(self, params, lr: float = 0.02, momentum: float = 0.95, wd: float = 0.01):
        super().__init__(params, dict(lr=lr, momentum=momentum, wd=wd))

    @torch.no_grad()
    def step(self):
        for g in self.param_groups:
            lr, beta, wd = g["lr"], g["momentum"], g["wd"]
            for p in g["params"]:
                if p.grad is None:
                    continue
                st = self.state[p]
                buf = st.setdefault("buf", torch.zeros_like(p.grad))
                buf.mul_(beta).add_(p.grad)
                upd = newton_schulz_5(p.grad + beta * buf).to(p.dtype)  # Nesterov look-ahead
                scale = math.sqrt(max(1.0, p.size(0) / p.size(1)))
                if wd > 0:
                    p.mul_(1.0 - lr * wd)
                p.add_(upd, alpha=-lr * scale)


def wsd_schedule(step: int, warmup: int, stable: int, decay: int, min_ratio: float = 0.0) -> float:
    if step < warmup:
        return (step + 1) / max(1, warmup)
    if step < warmup + stable:
        return 1.0
    prog = min(1.0, (step - warmup - stable) / max(1, decay))
    return min_ratio + (1.0 - min_ratio) * (1.0 - math.sqrt(prog))
```

:::concept Cực tiểu Phẳng (Flat Minima) & Chuyển giao Siêu tham số Zero-Shot với $\mu$P
Hai nghiệm cùng đạt loss huấn luyện thấp có thể tổng quát hóa rất khác nhau: **cực tiểu sắc nhọn** (trị riêng Hessian lớn) nhảy vọt loss trước độ lệch phân phối nhỏ, trong khi **cực tiểu phẳng** (được thúc đẩy bởi nhiễu minibatch, pha Stable cao của WSD và Weight Averaging) bền vững hơn hẳn.

Khi huấn luyện mô hình 100B+ tham số với chi phí lên tới hàng triệu đô-la (ví dụ \$2M+ mỗi lần chạy), dò thử tốc độ học trực tiếp là bất khả thi. **Maximal Update Parametrization ($\mu$P)** thiết lập quy luật co giãn toán học chính xác cho khởi tạo và $\eta$ theo chiều rộng mạng, cho phép tìm $\eta^*$ trên mô hình nháp 40M tham số rồi **chuyển thẳng không cần chỉnh** sang mô hình trăm tỷ tham số!
:::

:::modern2026 Tối ưu hóa Học sâu năm 2026: Muon, SOAP, $\mu$P, WSD & Nén Trạng thái Optimizer | status=evolved
So với danh mục thuật toán của D2L (2023), kỹ nghệ tối ưu hóa năm 2026 đã bước sang chương mới với bốn trụ cột:

1. **Muon + AdamW & SOAP phá vỡ thế độc tôn AdamW**: Kết hợp Muon (kèm kỹ thuật chặn logit *QK-Clip*) cho lớp ẩn 2D và AdamW cho Embedding/Norm/Head — hoặc bộ tiền điều kiện Kronecker SOAP — cắt giảm 25–45% ngân sách FLOPs cần thiết để đạt cùng Perplexity ở quy mô hàng trăm tỷ tham số.
2. **WSD thay thế Cosine Annealing**: Mọi quy trình tiền huấn luyện hiện đại dùng lịch trình Warmup–Stable–Decay để rẽ nhánh linh hoạt sang các pha mid-training (mở rộng ngữ cảnh 1M token, tăng tỷ trọng toán/code) mà không bị khóa mốc token cố định.
3. **$\mu$P & CompleteP**: Kết hợp co giãn theo cả chiều rộng lẫn chiều sâu giúp dự báo chính xác Scaling Laws trước khi triển khai trên cụm hàng chục nghìn GPU.
4. **Optimizer 8-bit & Stochastic Rounding**: Lượng tử hóa trạng thái optimizer xuống 8-bit/4-bit theo khối (`bitsandbytes`, `torchao`) hoặc bỏ bản sao master weights `FP32` nhờ **làm tròn ngẫu nhiên (Stochastic Rounding)** trên `BF16`, cắt gần một nửa VRAM bộ tối ưu mà không mất độ chính xác hội tụ.
:::

---

## 7.5. Tổng kết Chương 7

- **Momentum/Nesterov** tăng tốc qua thung lũng điều kiện xấu; **AdamW** sửa lỗi toán học của phạt L2 trong Adam bằng Decoupled Weight Decay.
- **Lion, Muon (Newton–Schulz 2D) và SOAP** mở ra kỷ nguyên tối ưu hóa nhận thức hình học ma trận vượt trội AdamW.
- **Warmup + WSD** cùng **$\mu$P** là bộ công cụ chuẩn mực để huấn luyện mở rộng ổn định trong năm 2026.
