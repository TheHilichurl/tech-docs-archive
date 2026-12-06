# Chương 5: Mạng Hồi quy (RNN), GRU/LSTM & Mô hình hóa Chuỗi

Chương này tổng hợp chuyên sâu Chương 9 (*Recurrent Neural Networks*) và Chương 10 (*Modern Recurrent Neural Networks*) của *Dive into Deep Learning*. Khác với MLP hay CNN xử lý dữ liệu có kích thước cố định, ngôn ngữ, âm thanh và tín hiệu thời gian đòi hỏi kiến trúc xử lý **chuỗi có độ dài biến thiên** cùng phụ thuộc dài hạn. Ta sẽ đi từ mô hình tự hồi quy, thước đo **Perplexity**, giải phẫu **BPTT & Gradient Clipping**, thiết kế cổng **GRU/LSTM** tối ưu trên GPU, **Encoder–Decoder Seq2Seq + Beam Search**, đến sự hồi sinh của **State Space Models (Mamba/SSM)** năm 2026.

---

## 5.1. Mô hình Tự hồi quy, Vanilla RNN & Perplexity

Theo quy tắc dây chuyền xác suất, phân phối đồng thời của chuỗi token $x_1, \dots, x_T \in \mathcal{V}$ phân rã thành:

$$P(x_1, \dots, x_T) = \prod_{t=1}^{T} P(x_t \mid x_{t-1}, \dots, x_1)$$

Thay vì cắt cụt lịch sử theo giả định Markov bậc $\tau$ (dễ mất ngữ cảnh xa và bùng nổ bảng đếm $|\mathcal{V}|^\tau$), **mô hình tự hồi quy trạng thái ẩn** nén toàn bộ quá khứ vào vector $\mathbf{h}_{t-1} \in \mathbb{R}^h$ kích thước cố định. Mạng **Elman RNN** chia sẻ bộ trọng số $(\mathbf{W}_{xh}, \mathbf{W}_{hh}, \mathbf{W}_{hq})$ qua mọi bước $t$ nên số tham số độc lập với $T$:

$$\mathbf{H}_t = \tanh\!\left(\mathbf{X}_t \mathbf{W}_{xh} + \mathbf{H}_{t-1} \mathbf{W}_{hh} + \mathbf{b}_h\right), \qquad \mathbf{O}_t = \mathbf{H}_t \mathbf{W}_{hq} + \mathbf{b}_q$$

Chất lượng mô hình ngôn ngữ được đo bằng **Độ bối rối (Perplexity — PPL)** — lũy thừa cơ số $e$ của entropy chéo trung bình trên mỗi token:

$$\text{PPL} = \exp\!\left(-\frac{1}{T}\sum_{t=1}^{T} \log P(x_t \mid x_{<t})\right)$$

Trực giác: PPL là **số lựa chọn hiệu dụng trung bình** tại mỗi bước sinh token ($\text{PPL}=1$ khi dự đoán đúng tuyệt đối; $\text{PPL}=|\mathcal{V}|$ khi đoán ngẫu nhiên đều). Lưu ý kỹ thuật quan trọng khi so sánh các mô hình khác nhau: vì PPL phụ thuộc trực tiếp vào cách chia từ (*tokenization* — ký tự, từ hay BPE subword), ta chỉ được so sánh PPL giữa các mô hình dùng **cùng bộ từ điển**, hoặc quy đổi về thước đo độc lập tokenizer là **Bits-per-Byte (BPB)**: $\text{BPB} = \frac{\text{NLL}_{\text{total}}}{N_{\text{bytes}} \ln 2}$.

### Chia phân đoạn Chuỗi (Partitioning) & Chia sẻ Trọng số (Weight Tying)

Khi chuẩn bị mini-batch văn bản cho RNN (D2L mục 9.3), có hai chiến lược cắt chuỗi độ dài $T$ thành các đoạn con độ dài $\tau$:
- **Lấy mẫu Ngẫu nhiên (Random Sampling)**: Mỗi mini-batch độc lập hoàn toàn với mini-batch kế tiếp; ta khởi tạo lại trạng thái ẩn $\mathbf{H}_0 = \mathbf{0}$ ở đầu mỗi vòng lặp.
- **Phân đoạn Tuần tự (Sequential Partitioning)**: Các đoạn con liên tiếp ở hai mini-batch kề nhau nối tiếp trực tiếp trên văn bản gốc. Ta **truyền tiếp giá trị $\mathbf{H}_\tau$** sang mini-batch sau nhưng gọi `detach()` để ngắt đồ thị autograd, giúp mô hình giữ được ngữ cảnh dài hơn cửa sổ $\tau$.

Ngoài ra, trong các mô hình ngôn ngữ có từ điển lớn ($|\mathcal{V}| = 32\text{K} - 128\text{K}$), ma trận chiếu đầu ra $\mathbf{W}_{hq} \in \mathbb{R}^{h \times |\mathcal{V}|}$ chiếm tỷ trọng tham số rất lớn. Kỹ thuật **Weight Tying** (Press & Wolf, 2017) buộc $\mathbf{W}_{hq} = \mathbf{E}^\top$ (dùng chung ma trận Embedding đầu vào), vừa cắt giảm mạnh VRAM vừa đóng vai trò điều chuẩn ngữ nghĩa hiệu quả.

---

## 5.2. Lan truyền Ngược theo Thời gian (BPTT) & Cắt giảm Gradient

Duỗi đồ thị RNN qua $T$ bước tạo thành mạng truyền thẳng sâu $T$ tầng chia sẻ trọng số $\mathbf{w}_h$. Áp dụng quy tắc dây chuyền cho $L = \frac{1}{T}\sum_{t=1}^T l(y_t, o_t)$ cho ta đạo hàm **Backpropagation Through Time (BPTT)**:

$$\frac{\partial L}{\partial \mathbf{w}_h} = \frac{1}{T}\sum_{t=1}^{T} \frac{\partial l(y_t, o_t)}{\partial o_t}\frac{\partial g}{\partial h_t}\sum_{k=1}^{t}\left(\prod_{j=k+1}^{t}\frac{\partial h_j}{\partial h_{j-1}}\right)\frac{\partial h_k}{\partial \mathbf{w}_h}$$

Nguồn gốc bất ổn nằm ở tích chuỗi Jacobian $\mathbf{J}_{t,k} = \prod_{j=k+1}^{t} \operatorname{diag}(1 - \tanh^2(\mathbf{z}_j)) \mathbf{W}_{hh}^\top$. Gọi $\gamma$ là bán kính phổ trung bình của ma trận Jacobian từng bước, thì $\|\mathbf{J}_{t,k}\| \propto \gamma^{t-k}$:

- **$\gamma < 1$ (Gradient Tiêu biến)**: Tín hiệu lỗi từ bước $t$ tắt dần theo hàm mũ trước khi về tới bước $k$ xa xôi; RNN mất khả năng học phụ thuộc dài hạn.
- **$\gamma > 1$ (Gradient Bùng nổ)**: Chuẩn đạo hàm tăng vọt khiến bước cập nhật làm phân kỳ tham số hoặc tràn `NaN`.

Trong thực chiến, ta kết hợp **Truncated BPTT** (ngắt đồ thị autograd giữa các đoạn dài $\tau$ bằng `h.detach()` để giới hạn bộ nhớ $O(\tau h)$) và **Global L2 Gradient Clipping** chiếu vector gradient gộp $\mathbf{g}$ vào hình cầu bán kính $\theta$:

$$\mathbf{g} \leftarrow \min\!\left(1, \frac{\theta}{\|\mathbf{g}\|_2}\right)\mathbf{g}$$

:::concept Tại sao Gradient Clipping trị được Bùng nổ Gradient nhưng bất lực trước Tiêu biến Gradient?
Global Norm Clipping chỉ nhân toàn bộ vector $\mathbf{g}$ với một hằng số vô hướng $c = \theta / \|\mathbf{g}\|_2 \in (0, 1]$, giữ nguyên hướng giảm và chặn các bước nhảy phá vỡ hội tụ do vách đá dốc đứng.

Ngược lại, **tiêu biến gradient** là vấn đề **tỷ số tín hiệu trên nhiễu giữa các mốc thời gian**: trong tổng $\sum_{k=1}^t \mathbf{J}_{t,k} \frac{\partial \mathbf{h}_k}{\partial \mathbf{w}_h}$, đóng góp ngắn hạn ($t-k$ nhỏ) có biên độ $O(1)$ còn đóng góp dài hạn ($t-k$ lớn) chỉ cỡ $O(10^{-12})$. Phóng đại vô hướng toàn vector $\mathbf{g}$ giữ nguyên tỷ số chênh lệch $10^{12}:1$. Để chữa tiêu biến gradient, ta phải đổi kiến trúc đồ thị nhằm tạo đường truyền cộng tuyến tính có Jacobian xấp xỉ $\mathbf{I}$ — đó là nền tảng của GRU và LSTM.
:::

---

## 5.3. Kiến trúc Cổng GRU & LSTM — Tối ưu Fused GEMM trên GPU

Các mạng hồi quy có cổng (*gated RNNs*) dùng các cổng khả vi $\sigma(\cdot) \in (0, 1)$ để kiểm soát dòng thông tin qua thời gian.

### Gated Recurrent Unit (GRU)

GRU dùng **Reset Gate $\mathbf{R}_t$** (quên quá khứ không liên quan) và **Update Gate $\mathbf{Z}_t$** (nội suy trạng thái cũ và ứng viên mới):

$$\begin{aligned}
\mathbf{R}_t &= \sigma(\mathbf{X}_t \mathbf{W}_{xr} + \mathbf{H}_{t-1} \mathbf{W}_{hr} + \mathbf{b}_r), \qquad
\mathbf{Z}_t = \sigma(\mathbf{X}_t \mathbf{W}_{xz} + \mathbf{H}_{t-1} \mathbf{W}_{hz} + \mathbf{b}_z) \\
\tilde{\mathbf{H}}_t &= \tanh(\mathbf{X}_t \mathbf{W}_{xh} + (\mathbf{R}_t \odot \mathbf{H}_{t-1})\mathbf{W}_{hh} + \mathbf{b}_h), \qquad
\mathbf{H}_t = \mathbf{Z}_t \odot \mathbf{H}_{t-1} + (1 - \mathbf{Z}_t)\odot \tilde{\mathbf{H}}_t
\end{aligned}$$

Khi $\mathbf{Z}_t \to \mathbf{1}$, $\frac{\partial \mathbf{H}_t}{\partial \mathbf{H}_{t-1}} \approx \operatorname{diag}(\mathbf{Z}_t) \approx \mathbf{I}$, tạo đường cao tốc truyền gradient xuyên qua hàng trăm bước.

### Long Short-Term Memory (LSTM)

LSTM tách **Ô nhớ dài hạn $\mathbf{C}_t$** khỏi **Trạng thái ẩn $\mathbf{H}_t$** bằng ba cổng **Input ($\mathbf{I}_t$)**, **Forget ($\mathbf{F}_t$)** và **Output ($\mathbf{O}_t$)**:

$$\begin{aligned}
\mathbf{I}_t, \mathbf{F}_t, \mathbf{O}_t &= \sigma(\mathbf{X}_t \mathbf{W}_{x\cdot} + \mathbf{H}_{t-1} \mathbf{W}_{h\cdot} + \mathbf{b}_{\cdot}), \qquad
\tilde{\mathbf{C}}_t = \tanh(\mathbf{X}_t \mathbf{W}_{xc} + \mathbf{H}_{t-1} \mathbf{W}_{hc} + \mathbf{b}_c) \\
\mathbf{C}_t &= \mathbf{F}_t \odot \mathbf{C}_{t-1} + \mathbf{I}_t \odot \tilde{\mathbf{C}}_t, \qquad
\mathbf{H}_t = \mathbf{O}_t \odot \tanh(\mathbf{C}_t)
\end{aligned}$$

Đạo hàm trực tiếp $\frac{\partial \mathbf{C}_t}{\partial \mathbf{C}_{t-1}} = \operatorname{diag}(\mathbf{F}_t)$ không đi qua $\mathbf{W}_{hh}$ hay $\tanh'$. Khởi tạo bias cổng quên $\mathbf{b}_f = +1.0$ mở sẵn đường truyền gradient ngay từ đầu.

So sánh chi phí tham số và bộ nhớ trạng thái giữa ba họ tế bào hồi quy với chiều đầu vào $d$ và chiều ẩn $h$:
- **Vanilla RNN**: $h(d + h) + h$ tham số; lưu $1$ vector trạng thái $\mathbf{H}_t$.
- **GRU**: $3h(d + h) + 3h$ tham số (gộp $3$ cổng); lưu $1$ vector trạng thái $\mathbf{H}_t$ — tiết kiệm ~25% tham số và FLOPs so với LSTM.
- **LSTM**: $4h(d + h) + 4h$ tham số (gộp $4$ cổng); lưu $2$ vector trạng thái $(\mathbf{H}_t, \mathbf{C}_t)$ — tách bạch bộ nhớ nội bộ khỏi đầu ra nên thường trội hơn nhẹ trên các bài toán đếm và lưu trữ cấu trúc lồng nhau dài.

Trên GPU, thay vì chạy 8 phép GEMM rời rạc (nghẽn băng thông và kernel launch overhead), ta luôn **gộp 4 cổng thành 2 phép nhân ma trận lớn** $\mathbf{W}_{ih} \in \mathbb{R}^{4h\times d}$ và $\mathbf{W}_{hh} \in \mathbb{R}^{4h\times h}$:

```python
import torch
import torch.nn as nn


class FusedLSTMCell(nn.Module):
    """LSTMCell tối ưu GPU: gộp 4 cổng vào 2 GEMM lớn & khởi tạo b_f = +1."""
    def __init__(self, input_dim: int, hidden_dim: int):
        super().__init__()
        self.hidden_dim = hidden_dim
        self.w_ih = nn.Linear(input_dim, 4 * hidden_dim, bias=True)
        self.w_hh = nn.Linear(hidden_dim, 4 * hidden_dim, bias=False)
        nn.init.orthogonal_(self.w_hh.weight)
        nn.init.zeros_(self.w_ih.bias)
        with torch.no_grad():
            self.w_ih.bias[hidden_dim : 2 * hidden_dim].fill_(1.0)  # Forget bias = +1

    def forward(self, x_t: torch.Tensor, state: tuple[torch.Tensor, torch.Tensor]):
        h_prev, c_prev = state
        i_g, f_g, c_g, o_g = (self.w_ih(x_t) + self.w_hh(h_prev)).chunk(4, dim=-1)
        c_t = torch.sigmoid(f_g) * c_prev + torch.sigmoid(i_g) * torch.tanh(c_g)
        h_t = torch.sigmoid(o_g) * torch.tanh(c_t)
        return h_t, c_t


def tbptt_step(model, optimizer, x_chunk, y_chunk, state, max_norm: float = 1.0):
    """Một bước Truncated BPTT với detach trạng thái và Global Gradient Clipping."""
    state = tuple(s.detach() for s in state)
    optimizer.zero_grad(set_to_none=True)
    logits, next_state = model(x_chunk, state)
    loss = nn.functional.cross_entropy(logits.reshape(-1, logits.size(-1)), y_chunk.reshape(-1))
    loss.backward()
    grad_norm = nn.utils.clip_grad_norm_(model.parameters(), max_norm=max_norm)
    optimizer.step()
    return loss.item(), grad_norm.item(), next_state
```

Ngoài ra, **Deep RNN** xếp chồng nhiều tầng hồi quy theo chiều sâu (nên dùng kết nối phần dư khi $L \ge 3$), còn **Bidirectional RNN (Bi-RNN)** nối ghép trạng thái chiều xuôi $\overrightarrow{\mathbf{H}}_t$ và chiều ngược $\overleftarrow{\mathbf{H}}_t$ — rất mạnh cho mã hóa nguồn và gán nhãn chuỗi nhưng **cấm dùng cho sinh tự hồi quy nhân quả** vì gây rò rỉ tương lai.

---

## 5.4. Encoder–Decoder Seq2Seq & Giải mã Beam Search

Kiến trúc **Seq2Seq** xử lý ánh xạ chuỗi nguồn $(x_1, \dots, x_T)$ sang chuỗi đích $(y_1, \dots, y_{T'})$ có độ dài khác nhau: **Encoder** nén toàn bộ câu nguồn vào vector ngữ cảnh $\mathbf{c} = \mathbf{h}_T$, còn **Decoder** khởi tạo từ $\mathbf{c}$ để ước lượng $\prod_{t'=1}^{T'} P(y_{t'} \mid y_{<t'}, \mathbf{c})$.

Khi huấn luyện, Decoder dùng **Teacher Forcing** (nạp nhãn thật $y_{t'-1}$ thay vì dự đoán của chính nó — tránh sai số dây chuyền nhưng phát sinh **Exposure Bias** lúc suy luận; có thể giảm nhẹ bằng **Scheduled Sampling** giảm dần xác suất nạp nhãn thật theo epoch) cùng **Masked Cross-Entropy** bỏ qua vị trí `<pad>`. Để định lượng chất lượng bản dịch tự động, D2L sử dụng thước đo **BLEU (Bilingual Evaluation Understudy)** kết hợp độ chính xác $n$-gram ($n=1\dots 4$) và hệ số phạt câu quá ngắn (*brevity penalty*):

$$\text{BLEU} = \exp\!\left(\min\!\left(0, 1 - \frac{\text{len}_{\text{label}}}{\text{len}_{\text{pred}}}\right)\right)\prod_{n=1}^{k} p_n^{1/2^n}$$

Lúc suy luận, **Greedy Search** ($O(T'|\mathcal{V}|)$) dễ rơi cực trị cục bộ còn tìm kiếm vét cạn ($O(|\mathcal{V}|^{T'})$) bất khả thi; **Beam Search** ($O(kT'|\mathcal{V}|)$) giữ lại top-$k$ giả thuyết tốt nhất và áp dụng **chuẩn hóa độ dài (Length Penalty)** ($\alpha \approx 0.75$) chống thiên vị câu ngắn:

$$\text{Score}(y_{1:L}) = \frac{1}{L^\alpha} \sum_{t'=1}^{L} \log P(y_{t'} \mid y_{<t'}, \mathbf{c})$$

```python
import torch
import torch.nn.functional as F


@torch.no_grad()
def beam_search(step_fn, init_state, bos_id: int, eos_id: int, k: int = 4, max_len: int = 64, alpha: float = 0.75, device="cuda"):
    beams = [(0.0, [bos_id], init_state, False)]
    done = []
    for _ in range(max_len):
        cands = []
        for score, seq, st, finished in beams:
            if finished:
                done.append((score, seq))
                continue
            tok = torch.tensor([[seq[-1]]], dtype=torch.long, device=device)
            logits, next_st = step_fn(tok, st)
            top_lp, top_id = torch.topk(F.log_softmax(logits[0, -1], dim=-1), k)
            for lp, tid in zip(top_lp.tolist(), top_id.tolist()):
                cands.append((score + lp, seq + [tid], next_st, tid == eos_id))
        if not cands:
            break
        cands.sort(key=lambda x: x[0], reverse=True)
        beams = cands[:k]
        if all(b[3] for b in beams):
            done.extend((b[0], b[1]) for b in beams)
            break
    pool = done or [(b[0], b[1]) for b in beams]
    return max(pool, key=lambda x: x[0] / (max(len(x[1]) - 1, 1) ** alpha))
```

:::concept Nút thắt Cổ chai Ngữ cảnh (Information Bottleneck) trong Seq2Seq Thuần
Ép toàn bộ ngữ nghĩa của câu dài 10 từ lẫn đoạn văn 500 từ đi qua **một vector cố định $\mathbf{c} \in \mathbb{R}^h$** tạo nút thắt lý thuyết thông tin khiến BLEU sụp đổ khi $T > 35$, đồng thời kéo dài đường truyền gradient từ $y_1$ về $x_1$ xuyên suốt toàn bộ Encoder. Để tháo gỡ, Decoder cần truy vấn động toàn bộ chuỗi trạng thái Encoder $(\mathbf{h}_1, \dots, \mathbf{h}_T)$ — khởi nguồn của **Bahdanau Attention** ở Chương 6.
:::

---

## 5.5. So sánh RNN Cổ điển với State Space Models (Mamba / SSM)

Điểm yếu chí tử của GRU/LSTM so với Transformer là **vòng lặp phi tuyến tuần tự theo $T$** không tận dụng được Tensor Cores lúc huấn luyện. **State Space Models (SSM)** giải quyết bằng hệ phương trình vi phân **tuyến tính** trên trạng thái $h(t) \in \mathbb{R}^N$: $h'(t) = \mathbf{A}h(t) + \mathbf{B}x(t)$, $y(t) = \mathbf{C}h(t)$. Sau khi rời rạc hóa ZOH theo bước $\Delta$:

$$\bar{\mathbf{A}} = \exp(\Delta \mathbf{A}), \quad \bar{\mathbf{B}} = (\Delta \mathbf{A})^{-1}(\exp(\Delta \mathbf{A}) - \mathbf{I})\Delta \mathbf{B}, \quad h_t = \bar{\mathbf{A}}h_{t-1} + \bar{\mathbf{B}}x_t, \quad y_t = \mathbf{C}h_t$$

Nhờ tính tuyến tính theo $h_{t-1}$, **Selective SSM (Mamba)** cho phép $\Delta_t, \mathbf{B}_t, \mathbf{C}_t$ phụ thuộc đầu vào $x_t$ (tổng quát hóa toán học trực tiếp của cổng quên/cập nhật trong LSTM/GRU: $\Delta_t$ lớn xóa quá khứ, $\Delta_t$ nhỏ giữ nguyên trạng thái) nhưng vẫn **huấn luyện song song $O(T)$** bằng Parallel Associative Scan (Mamba-1) hoặc phép nhân ma trận khối SSD (Mamba-2) trong SRAM GPU, trong khi **suy luận tốn bộ nhớ hằng số $O(N)$ không cần KV Cache**! Cụ thể, với hai bước liên tiếp $(a_1, b_1)$ và $(a_2, b_2)$, phép hợp hồi quy affine $(a_2, b_2) \bullet (a_1, b_1) = (a_2 a_1, a_2 b_1 + b_2)$ có tính **kết hợp (associative)**, cho phép cây nhị phân Blelloch Scan tính đồng thời toàn bộ $h_1, \dots, h_T$ chỉ trong $\lceil \log_2 T \rceil$ bước song song trên GPU. Ở Mamba-2, khi rút gọn $\bar{\mathbf{A}}_t = a_t \mathbf{I}$ thành hệ số suy giảm vô hướng theo từng đầu (*multi-head scalar decay*), toàn bộ chuỗi dài $T$ được cắt thành các khối $Q$ bước: tính toán nội khối là phép nhân ma trận tam giác dưới kích thước $Q \times Q$, còn truyền trạng thái giữa các khối chỉ cần một lượt scan cực ngắn độ dài $T/Q$ — đạt hiệu suất Tensor Core ngang ngửa FlashAttention!

| Tiêu chí | Vanilla RNN | GRU / LSTM | Transformer (Full Attn) | Mamba / Mamba-2 (SSD) |
| :--- | :--- | :--- | :--- | :--- |
| **Huấn luyện** | $O(T d^2)$, tuần tự | $O(T d^2)$, tuần tự | $O(T^2 d + T d^2)$, song song | $O(T d N)$, song song (Chunk GEMM) |
| **Bộ nhớ suy luận/token** | $O(d)$ hằng số | $O(d)$ hằng số | $O(T d_{kv})$ (KV Cache) | $O(d N)$ hằng số |
| **Truy hồi chính xác** | Rất kém | Kém–Trung bình | Xuất sắc ($O(1)$ trực tiếp) | Khá (giới hạn bởi kích thước $N$) |
| **Ngữ cảnh tự nhiên** | $< 50$ | $100 - 1.000$ | Giới hạn bởi VRAM KV | $100\text{K} - 1\text{M}+$ token tuyến tính |

:::modern2026 Từ LSTM/GRU đến Mamba-2 (SSD), xLSTM, RWKV-7 & Kiến trúc Lai năm 2026 | status=evolved
Trái với dự đoán năm 2023 rằng mô hình hồi quy sẽ biến mất hoàn toàn, giai đoạn 2024–2026 chứng kiến sự trỗi dậy mạnh mẽ của mô hình chuỗi tuyến tính tối ưu cho Tensor Cores:

1. **Mamba-2 & Structured State Space Duality (SSD)**: Thiết lập đối ngẫu đại số giữa SSM và Linear Attention cấu trúc bán khả tách, chuyển phần lớn tính toán từ Parallel Scan sang **nhân ma trận theo khối (`bmm`) trên Tensor Cores** — nhanh gấp 2–8 lần Mamba-1 và mở rộng trạng thái $N$ lên 64–256.
2. **xLSTM, RWKV-7 & Gated DeltaNet**: Mở rộng ô nhớ vector thành **ô nhớ ma trận $\mathbf{C}_t \in \mathbb{R}^{d\times d}$** kết hợp quy tắc cập nhật Delta Rule giúp ghi đè cặp khóa–giá trị hiệu quả hơn hẳn trạng thái vector cổ điển.
3. **Kiến trúc Lai (Hybrid SSM–Attention)**: Thực nghiệm trên Jamba, Nemotron-H, Zamba2 và Qwen3-Hybrid chứng minh SSM thuần vẫn yếu hơn Attention trong sao chép chính xác (*in-context recall*). Chuẩn thực chiến 2026 là xen kẽ tỷ lệ **3:1 đến 7:1 giữa tầng Mamba/Linear-Attention và tầng Full Softmax Attention** — giảm 70–85% KV Cache, tăng tốc ngữ cảnh dài 3–5$\times$ mà không suy giảm năng lực suy luận.
:::

---

## 5.6. Tổng kết Chương 5

- **BPTT** giải thích rõ gốc rễ tiêu biến/bùng nổ gradient qua lũy thừa Jacobian; **Gradient Clipping** chặn bùng nổ, còn **cơ chế cổng cộng tính GRU/LSTM** chống tiêu biến.
- **Seq2Seq + Beam Search** đặt nền móng cho ánh xạ chuỗi-sang-chuỗi trước khi nhường chỗ cho cơ chế Attention.
- **Mamba-2 (SSD) và Kiến trúc Lai** hồi sinh tư duy trạng thái ẩn với hiệu năng Tensor Core và bộ nhớ tuyến tính cho ngữ cảnh triệu token năm 2026.
