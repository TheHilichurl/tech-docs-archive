# Chương 6: Cơ chế Chú ý (Attention), Transformer & Vision Transformer (ViT)

Chương này tổng hợp và nâng cấp toàn bộ Chương 11 (*Attention Mechanisms and Transformers*) của *Dive into Deep Learning* lên chuẩn hệ thống LLM/VLM năm 2026. Nếu mạng hồi quy (Chương 5) bị khóa bởi tính tuần tự theo thời gian và nút thắt cổ chai ngữ cảnh, thì **Attention** và **Transformer** kết nối trực tiếp mọi cặp token với độ dài đường đi tối đa $O(1)$ thông qua các phép nhân ma trận song song hóa hoàn toàn trên Tensor Cores.

Ta sẽ giải phẫu khung **Query–Key–Value**, đối chiếu **Bahdanau vs Scaled Dot-Product Attention**, tiến hóa nén KV Cache (**MHA → MQA → GQA → MLA**), mã hóa vị trí (**Sinusoidal PE → RoPE**), vi kiến trúc **Pre-RMSNorm vs Post-Norm & SwiGLU**, và **Vision Transformer (ViT)**.

---

## 6.1. Khung QKV: Bahdanau vs. Scaled Dot-Product Attention

Dưới góc nhìn hồi quy Nadaraya–Watson, cho truy vấn $\mathbf{q} \in \mathbb{R}^{d_q}$ và $m$ cặp khóa–giá trị $\{(\mathbf{k}_i, \mathbf{v}_i)\}$, tầng Attention tính trung bình có trọng số softmax của các giá trị dựa trên hàm chấm điểm tương đồng $a(\mathbf{q}, \mathbf{k}_i)$:

$$\operatorname{Attention}(\mathbf{q}, \mathbf{K}, \mathbf{V}) = \sum_{i=1}^{m} \operatorname{softmax}_i\!\left(a(\mathbf{q}, \mathbf{k}_i)\right) \mathbf{v}_i$$

- **Bahdanau (Additive) Attention** (2015) dùng MLP 1 tầng ẩn $a(\mathbf{q}, \mathbf{k}) = \mathbf{w}_v^\top \tanh(\mathbf{W}_q \mathbf{q} + \mathbf{W}_k \mathbf{k})$. Nó tháo gỡ nút thắt cổ chai Seq2Seq và hỗ trợ $d_q \ne d_k$, nhưng phép cộng quảng bá tạo tensor 4 chiều $(B, T_q, T_k, h)$ cực tốn băng thông HBM.
- **Scaled Dot-Product Attention** (Vaswani et al., 2017) đưa toàn bộ phép tính cho ma trận $\mathbf{Q} \in \mathbb{R}^{n\times d}, \mathbf{K} \in \mathbb{R}^{m\times d}, \mathbf{V} \in \mathbb{R}^{m\times d_v}$ về **2 phép GEMM lớn** kèm mặt nạ $\mathbf{M}$ ($-\infty$ tại `<pad>` hoặc vị trí tương lai $j > i$ trong Causal Attention):

$$\operatorname{Attention}(\mathbf{Q}, \mathbf{K}, \mathbf{V}) = \operatorname{softmax}\!\left(\frac{\mathbf{Q}\mathbf{K}^\top}{\sqrt{d}} + \mathbf{M}\right)\mathbf{V}$$

### Đối chiếu Độ phức tạp: CNN vs. RNN vs. Self-Attention

D2L (mục 11.6) tổng kết ba tiêu chí thiết kế cốt lõi quyết định khả năng mở rộng của kiến trúc xử lý chuỗi độ dài $n$ với chiều biểu diễn $d$ và kích thước bộ lọc tích chập $k$:

| Kiến trúc Tầng | Độ phức tạp Tính toán | Số Thao tác Tuần tự | Đường đi Tối đa giữa 2 Vị trí |
| :--- | :--- | :--- | :--- |
| **Convolutional (CNN 1D)** | $O(k \cdot n \cdot d^2)$ | $O(1)$ | $O(n / k)$ (hoặc $O(\log_k n)$ với dilated conv) |
| **Recurrent (RNN / LSTM)** | $O(n \cdot d^2)$ | $O(n)$ | $O(n)$ |
| **Self-Attention** | $O(n^2 \cdot d)$ | $O(1)$ | $O(1)$ |

Self-Attention đánh đổi chi phí bậc hai $O(n^2 d)$ lấy hai lợi thế tuyệt đối: **song song hóa $O(1)$** toàn bộ chuỗi trên GPU và **độ dài đường truyền tín hiệu $O(1)$** giữa hai token xa nhất — xóa sổ hoàn toàn hiện tượng suy hao phụ thuộc tầm xa do quãng đường truyền qua nhiều tầng.

:::concept Tại sao phải chia cho $\sqrt{d}$ trong Scaled Dot-Product Attention?
Nếu các phần tử của $\mathbf{q}, \mathbf{k} \in \mathbb{R}^d$ độc lập với kỳ vọng $0$ và phương sai $1$, thì tích vô hướng $z = \mathbf{q}^\top \mathbf{k}$ có $\mathbb{E}[z] = 0$ nhưng $\operatorname{Var}(z) = d$. Khi $d = 128$ hoặc $512$, biên độ logit lớn đẩy $\operatorname{softmax}$ vào **vùng bão hòa cứng** (một phần tử $\approx 1$, phần còn lại $\approx 0$), khiến đạo hàm $\frac{\partial p_i}{\partial z_j} = p_i(\delta_{ij} - p_j) \to 0$ làm **tiêu biến gradient ngay tại tầng Attention**. Chia cho $\sqrt{d}$ đưa phương sai logit về đúng $1$ bất kể chiều ẩn $d$, duy trì gradient ổn định.
:::

---

## 6.2. Multi-Head Attention & Nén KV Cache: MQA, GQA, MLA

**Multi-Head Attention (MHA)** chiếu $\mathbf{Q}, \mathbf{K}, \mathbf{V}$ sang $H$ không gian con chiều $d_h = d_{\text{model}} / H$ để mỗi đầu học đồng thời một kiểu quan hệ cú pháp hoặc ngữ nghĩa riêng:

$$\operatorname{MHA}(\mathbf{Q}, \mathbf{K}, \mathbf{V}) = \operatorname{Concat}(\mathbf{h}_1, \dots, \mathbf{h}_H)\mathbf{W}_O, \qquad \mathbf{h}_i = \operatorname{Attention}(\mathbf{Q}\mathbf{W}_i^Q, \mathbf{K}\mathbf{W}_i^K, \mathbf{V}\mathbf{W}_i^V)$$

Trong pha suy luận tự hồi quy (*decoding*), hệ thống lưu toàn bộ khóa/giá trị quá khứ vào **KV Cache** có dung lượng $\text{Mem}_{\text{KV}} = 2 L B T H d_h \cdot \text{bytes}$. Với mô hình 70B ($L=80, H=64, d_h=128$) ở ngữ cảnh $128\text{K}$ kiểu `BF16`, chỉ riêng KV Cache cho 1 yêu cầu đã chiếm **~335 GB VRAM**, biến pha sinh token thành bài toán nghẽn băng thông HBM tuyệt đối. Các kiến trúc nén KV Cache ra đời để phá vỡ giới hạn này:

1. **Multi-Query Attention (MQA)**: Giữ $H$ đầu Query nhưng mọi đầu dùng chung đúng **$1$ đầu Key/Value** ($H_{kv}=1$). Giảm KV Cache $H\times$, đổi lại chất lượng và độ ổn định giảm nhẹ.
2. **Grouped-Query Attention (GQA)**: Chia $H$ đầu Query thành $G = H_{kv}$ nhóm (ví dụ $H=64, G=8$), mỗi nhóm dùng chung 1 cặp KV. Cắt giảm KV Cache $8\times$ mà giữ chất lượng gần tương đương MHA — chuẩn phổ biến của Llama 3, Qwen 2.5/3 và Gemma 2/3.
3. **Multi-Head Latent Attention (MLA — DeepSeek-V2/V3/R1)**: Chiếu vector ẩn $\mathbf{h}_t$ xuống **một vector tiềm ẩn chung cực nhỏ** $\mathbf{c}_t^{KV} = \mathbf{W}^{DKV}\mathbf{h}_t \in \mathbb{R}^{d_c}$ ($d_c \ll H d_h$) kèm một thành phần nhỏ $\mathbf{k}_t^R$ mang RoPE tách rời. Lúc suy luận chỉ cần lưu $\mathbf{c}_t^{KV}$ trong KV Cache và **hấp thụ đại số (matrix absorption)** ma trận chiếu ngược $\mathbf{W}^{UK}$ trực tiếp vào $\mathbf{W}^Q$ (tức tính $(\mathbf{h}_t \mathbf{W}^{UQ} {\mathbf{W}^{UK}}^\top) {\mathbf{c}_j^{KV}}^\top$ thay vì bung $\mathbf{K}$ ra đầy đủ). MLA nén KV Cache tới 80–93% (nhỏ hơn cả GQA) nhưng đạt độ chính xác vượt MHA.

### Tại sao Prefill là Compute-Bound còn Decode là Memory-Bandwidth-Bound?

Xét một phép nhân ma trận chiếu tuyến tính $\mathbf{X}\mathbf{W}$ với $\mathbf{W} \in \mathbb{R}^{d\times d}$ ở kiểu `BF16` (2 byte/số):
- **Pha Prefill** (xử lý song song $B \cdot T_{\text{prompt}}$ token đầu vào, ví dụ $4096$ token): Số FLOPs là $2(BT)d^2$, còn lượng đọc trọng số từ HBM chỉ là $2d^2$ byte → cường độ số học đạt $\text{AI} \approx BT \gg \text{AI}^*_{\text{GPU}}$, tận dụng tối đa Tensor Cores.
- **Pha Decode** (sinh từng token một, $T=1$, batch nhỏ $B$): Với mỗi token sinh ra, GPU vẫn phải đọc toàn bộ ma trận trọng số $\mathbf{W}$ và toàn bộ **KV Cache** tích lũy từ HBM chỉ để tính với $B$ vector! Cường độ số học rơi xuống $\text{AI} \approx B$ (với $B=1$ là phép nhân ma trận–vector GEMV có $\text{AI} \approx 1$), khiến 99% sức mạnh Tensor Cores bỏ không chờ HBM. Chính vì vậy, nén KV Cache bằng **GQA/MLA** và tăng kích thước batch hiệu dụng bằng **Continuous Batching** mang lại mức tăng tốc suy luận trực tiếp gấp nhiều lần.

---

## 6.3. Mã hóa Vị trí: Sinusoidal PE vs. RoPE

Self-Attention thuần là **bất biến hoán vị** nên bắt buộc cần mã hóa thứ tự token.

- **Sinusoidal PE (Transformer 2017 / D2L)**: Cộng hằng số $p_{i,2j} = \sin(i / 10000^{2j/d})$, $p_{i,2j+1} = \cos(i / 10000^{2j/d})$ trực tiếp vào embedding đầu vào. Tuy nhiên thông tin khoảng cách bị nhiễu sau các phép chiếu tuyến tính và ngoại suy độ dài kém.
- **Rotary Position Embedding (RoPE — Su et al., 2021)**: Quay trực tiếp từng cặp chiều $(2j, 2j+1)$ của $\mathbf{q}_m$ và $\mathbf{k}_n$ theo góc $m\theta_j, n\theta_j$ ($\theta_j = \text{base}^{-2j/d_h}$). Nhờ tính trực giao của ma trận quay $\mathbf{R}_{\Theta, m}$:

$$\left(\mathbf{R}_{\Theta, m}\mathbf{q}_m\right)^\top \left(\mathbf{R}_{\Theta, n}\mathbf{k}_n\right) = \mathbf{q}_m^\top \mathbf{R}_{\Theta, n - m}\mathbf{k}_n$$

Tích vô hướng chỉ phụ thuộc duy nhất vào **khoảng cách tương đối $(m - n)$**. Bằng cách tăng cơ số $\text{base}$ (ABF / NTK-aware Scaling) hoặc nội suy theo băng tần **YaRN**, RoPE ngoại suy mượt mà từ ngữ cảnh 8K lên **128K–1M token**.

---

## 6.4. Kiến trúc Transformer: Pre-Norm vs. Post-Norm, RMSNorm & SwiGLU

- **Post-Norm (2017)**: $\mathbf{y} = \operatorname{LN}(\mathbf{x} + \operatorname{Sublayer}(\mathbf{x}))$. Đặt chuẩn hóa trực tiếp trên đường chính làm phình phương sai gradient ở tầng cuối khi mạng sâu, dễ phân kỳ nếu thiếu Warmup cẩn thận.
- **Pre-Norm (Chuẩn Hiện đại)**: $\mathbf{y} = \mathbf{x} + \operatorname{Sublayer}(\operatorname{Norm}(\mathbf{x}))$. Bảo toàn **luồng phần dư đồng nhất tinh khiết** $\mathbf{x}_L = \mathbf{x}_0 + \sum_{l=1}^L \operatorname{Sublayer}_l(\operatorname{Norm}(\mathbf{x}_{l-1}))$ cho gradient truyền thẳng qua hàng trăm tầng.

Hai chuẩn hóa vi kiến trúc đi kèm là **RMSNorm** (bỏ phép trừ trung bình của LayerNorm, giảm 1 lượt reduction GPU, tăng tốc 15–30%) và **SwiGLU FFN** $\operatorname{SwiGLU}(\mathbf{x}) = (\operatorname{SiLU}(\mathbf{x}\mathbf{W}_g) \odot \mathbf{x}\mathbf{W}_u)\mathbf{W}_d$ với $d_{ff} \approx \frac{8}{3}d_{\text{model}}$.

### Phân biệt Self-Attention, Causal Masking & Cross-Attention trong Encoder–Decoder

Trong Transformer Encoder–Decoder đầy đủ (như dịch máy T5 hay nhận dạng giọng nói Whisper), mỗi tầng Decoder thực hiện **ba tầng con** thay vì hai:
1. **Masked (Causal) Self-Attention**: $\mathbf{Q}, \mathbf{K}, \mathbf{V}$ đều chiếu từ chuỗi đích $\mathbf{Y}$ kèm mặt nạ tam giác trên $-\infty$ để token $t'$ không nhìn thấy $y_{>t'}$.
2. **Encoder–Decoder Cross-Attention**: $\mathbf{Q}$ chiếu từ trạng thái hiện tại của Decoder, trong khi $\mathbf{K}, \mathbf{V}$ chiếu từ đầu ra cuối cùng của Encoder $\mathbf{H}_{\text{enc}}$. Vì $\mathbf{H}_{\text{enc}}$ bất biến trong suốt quá trình giải mã, các cặp $(\mathbf{K}_{\text{cross}}, \mathbf{V}_{\text{cross}})$ chỉ cần tính **đúng một lần** rồi lưu bộ đệm dùng lại cho mọi bước $t'$.
3. **Positionwise FFN (SwiGLU)**: Áp dụng phi tuyến độc lập cho từng vị trí token.

Từ hai khối cơ bản này, hệ sinh thái chia thành ba phân họ: **Encoder-Only** (BERT/ModernBERT — biểu diễn hai chiều tối ưu cho tìm kiếm và phân loại), **Encoder–Decoder** (T5/Whisper — tối ưu cho dịch thuật/ASR có điều kiện nguồn rõ ràng), và **Decoder-Only** (GPT/Llama/DeepSeek/Qwen — thống nhất mọi tác vụ bằng dự đoán token kế tiếp, tối ưu tối đa cho Prefix Caching và Scaling Laws).

### Hiện thực PyTorch Thực chiến: Khối Decoder Hiện đại (Pre-RMSNorm + RoPE + GQA + SwiGLU)

```python
import torch
import torch.nn as nn
import torch.nn.functional as F


class RMSNorm(nn.Module):
    def __init__(self, dim: int, eps: float = 1e-6):
        super().__init__()
        self.eps, self.weight = eps, nn.Parameter(torch.ones(dim))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        xf = x.float()
        return (xf * torch.rsqrt(xf.pow(2).mean(-1, keepdim=True) + self.eps)).type_as(x) * self.weight


def apply_rope(x: torch.Tensor, cos: torch.Tensor, sin: torch.Tensor) -> torch.Tensor:
    # x: [B, H, T, D]; cos/sin: [T, D//2]
    c = cos[: x.size(2)][None, None, :, :]
    s = sin[: x.size(2)][None, None, :, :]
    x0, x1 = x[..., 0::2], x[..., 1::2]
    return torch.stack((x0 * c - x1 * s, x0 * s + x1 * c), dim=-1).flatten(-2)


class GQAAttention(nn.Module):
    """Grouped-Query Attention với RoPE & PyTorch SDPA (FlashAttention)."""
    def __init__(self, dim: int, n_heads: int, n_kv_heads: int):
        super().__init__()
        self.n_heads, self.n_kv_heads = n_heads, n_kv_heads
        self.head_dim = dim // n_heads
        self.q_proj = nn.Linear(dim, n_heads * self.head_dim, bias=False)
        self.k_proj = nn.Linear(dim, n_kv_heads * self.head_dim, bias=False)
        self.v_proj = nn.Linear(dim, n_kv_heads * self.head_dim, bias=False)
        self.o_proj = nn.Linear(dim, dim, bias=False)

    def forward(self, x: torch.Tensor, cos: torch.Tensor, sin: torch.Tensor) -> torch.Tensor:
        B, T, C = x.shape
        q = apply_rope(self.q_proj(x).view(B, T, self.n_heads, self.head_dim).transpose(1, 2), cos, sin)
        k = apply_rope(self.k_proj(x).view(B, T, self.n_kv_heads, self.head_dim).transpose(1, 2), cos, sin)
        v = self.v_proj(x).view(B, T, self.n_kv_heads, self.head_dim).transpose(1, 2)
        out = F.scaled_dot_product_attention(q, k, v, is_causal=True, enable_gqa=(self.n_kv_heads != self.n_heads))
        return self.o_proj(out.transpose(1, 2).contiguous().view(B, T, C))


class ModernTransformerBlock(nn.Module):
    def __init__(self, dim: int, n_heads: int, n_kv_heads: int, ffn_dim: int):
        super().__init__()
        self.n1, self.n2 = RMSNorm(dim), RMSNorm(dim)
        self.attn = GQAAttention(dim, n_heads, n_kv_heads)
        self.wg = nn.Linear(dim, ffn_dim, bias=False)
        self.wu = nn.Linear(dim, ffn_dim, bias=False)
        self.wd = nn.Linear(ffn_dim, dim, bias=False)

    def forward(self, x: torch.Tensor, cos: torch.Tensor, sin: torch.Tensor) -> torch.Tensor:
        x = x + self.attn(self.n1(x), cos, sin)
        h = self.n2(x)
        return x + self.wd(F.silu(self.wg(h)) * self.wu(h))
```

---

## 6.5. Vision Transformer (ViT): Khi Ảnh Trở thành Chuỗi Patch

**Vision Transformer (ViT)** (Dosovitskiy et al., 2020) cắt ảnh $\mathbf{X} \in \mathbb{R}^{C\times H\times W}$ thành $N = HW / P^2$ ô vuông không chồng lấn kích thước $P\times P$, chiếu tuyến tính sang chiều $D$ bằng đúng **1 tầng `Conv2d(kernel_size=P, stride=P)`**, ghép thêm token `[CLS]` và mã hóa vị trí $\mathbf{E}_{\text{pos}}$ rồi đưa thẳng vào Transformer Encoder chuẩn:

$$\mathbf{Z}_0 = [\mathbf{x}_{\text{cls}};\; \mathbf{x}_p^1\mathbf{E}; \dots; \mathbf{x}_p^N\mathbf{E}] + \mathbf{E}_{\text{pos}}$$

```python
class ViTPatchEmbedding(nn.Module):
    def __init__(self, img_size: int = 224, patch: int = 16, chans: int = 3, dim: int = 768):
        super().__init__()
        self.proj = nn.Conv2d(chans, dim, kernel_size=patch, stride=patch)
        self.cls_token = nn.Parameter(torch.zeros(1, 1, dim))
        self.pos_embed = nn.Parameter(torch.randn(1, 1 + (img_size // patch) ** 2, dim) * 0.02)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        tokens = self.proj(x).flatten(2).transpose(1, 2)  # [B, N, D]
        return torch.cat((self.cls_token.expand(x.size(0), -1, -1), tokens), dim=1) + self.pos_embed
```

Một chi tiết thực chiến quan trọng khi tinh chỉnh (*fine-tune*) ViT cổ điển trên ảnh độ phân giải cao hơn lúc tiền huấn luyện (ví dụ từ $224\times 224$ lên $384\times 384$): số lượng patch $N$ tăng từ $14^2 = 196$ lên $24^2 = 576$, làm lệch kích thước $\mathbf{E}_{\text{pos}}$. Kỹ thuật tiêu chuẩn là tách riêng `[CLS]`, biến đổi phần lưới patch của $\mathbf{E}_{\text{pos}}$ về tensor 2D $(1, D, 14, 14)$ rồi thực hiện **nội suy song lập phương (`F.interpolate(..., mode="bicubic")`)** sang $(24, 24)$ trước khi trải phẳng lại. Đồng thời, huấn luyện ViT ổn định luôn kết hợp **AdamW**, tăng cường dữ liệu mạnh (**RandAugment, Mixup, CutMix**) và **Stochastic Depth (`DropPath`)** tắt ngẫu nhiên các nhánh phần dư theo chiều sâu.

:::concept Thiên kiến Quy nạp (Inductive Bias) vs. Quy mô Dữ liệu: CNN vs. ViT
**CNN** mã hóa cứng hai thiên kiến quy nạp — tính cục bộ (*locality*) và tính bất biến tịnh tiến (*translation equivariance*). Khi dữ liệu nhỏ/vừa (như ImageNet-1K huấn luyện từ đầu), thiên kiến này đóng vai trò bộ điều chuẩn rất mạnh giúp ResNet thắng ViT thuần.

Ngược lại, **ViT** gần như không có thiên kiến không gian 2D ngoài phép cắt patch: ngay ở Tầng 1, mọi cặp patch ở hai đầu bức ảnh đã tương tác toàn cục với nhau. Khi mở rộng lên hàng trăm triệu đến hàng tỷ mẫu ảnh–văn bản (CLIP, SigLIP), sự linh hoạt không bị bó buộc giúp ViT vượt xa CNN và hợp nhất tự nhiên thị giác với ngôn ngữ vào cùng một mô hình đa phương thức thống nhất.
:::

:::modern2026 Transformer & ViT năm 2026: MLA, QK-Norm, Sparse MoE & NaViT Độ phân giải Bản địa | status=evolved
Khung QKV của D2L (2023) vẫn là lõi trung tâm của AI năm 2026, nhưng mọi khối xây dựng đã tiến hóa vượt bậc:

1. **MLA, Native Sparse Attention (NSA) & QK-Norm**: Bên cạnh GQA, **Multi-Head Latent Attention (MLA)** cắt giảm KV Cache xuống dưới 10% so với MHA; chuẩn hóa **QK-Norm** (áp `RMSNorm` lên $\mathbf{Q}, \mathbf{K}$ trước tích vô hướng) triệt tiêu gai bùng nổ logit attention; các mô hình ngữ cảnh triệu token kết hợp **NSA** hoặc xen kẽ tầng Sliding-Window với Global Attention.
2. **Sparse Mixture-of-Experts (MoE) thay FFN dày đặc**: Thay vì kích hoạt 100% ma trận FFN cho mỗi token, các mô hình tiên phong (DeepSeek-V3/R1, Qwen3-MoE, Llama 4) dùng hàng chục–hàng trăm chuyên gia hạt mịn cộng chuyên gia dùng chung và cân bằng tải không hàm phạt phụ, chỉ kích hoạt ~5–15% tham số mỗi token để tách rời dung lượng tri thức khỏi chi phí FLOPs suy luận.
3. **NaViT / 2D-RoPE & M-RoPE**: Bỏ hoàn toàn giới hạn cắt vuông $224\times 224$ của ViT 2020. Bộ mã hóa thị giác 2026 (SigLIP 2, Qwen-VL) dùng **2D-RoPE / M-RoPE** và đóng gói chuỗi để đọc trực tiếp ảnh/video ở **độ phân giải và tỷ lệ khung hình gốc bất kỳ**, tối quan trọng cho OCR tài liệu kỹ thuật và hiểu giao diện GUI.
:::

---

## 6.6. Tổng kết Chương 6

- **Scaled Dot-Product Attention** chuyển truy xuất ngữ cảnh thành phép GEMM tối ưu Tensor Cores; chia $\sqrt{d}$ chống bão hòa softmax.
- **GQA/MLA** giải quyết nút thắt băng thông KV Cache, còn **RoPE** mã hóa khoảng cách tương đối tự nhiên cho ngữ cảnh siêu dài.
- **Pre-RMSNorm + QK-Norm + SwiGLU/MoE** cùng **NaViT (2D-RoPE)** định hình kiến trúc chuẩn của mọi mô hình nền tảng đa phương thức năm 2026.
