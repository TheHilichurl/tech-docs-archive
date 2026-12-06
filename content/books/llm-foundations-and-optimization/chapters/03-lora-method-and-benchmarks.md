# Chương 3: Tinh chỉnh Hạng thấp LoRA — Phương pháp & Thực nghiệm Đánh giá (LoRA: Low-Rank Adaptation — Method & Benchmarks)

> **Tài liệu gốc:** *LoRA: Low-Rank Adaptation of Large Language Models* — **Edward Hu\*, Yelong Shen\*, Phillip Wallis, Zeyuan Allen-Zhu, Yuanzhi Li, Shean Wang, Lu Wang, Weizhu Chen** (Microsoft Corporation, arXiv:2106.09685v2, tháng 10/2021). Chương này dịch thuật trọn vẹn và giải phẫu kỹ thuật **Tóm tắt** cùng **Mục 1 đến Mục 6** của bài báo.

## Tóm tắt (Abstract)

Một mô thức (paradigm) quan trọng của xử lý ngôn ngữ tự nhiên (NLP) bao gồm **tiền huấn luyện quy mô lớn (large-scale pre-training)** trên dữ liệu miền tổng quát và **thích nghi (adaptation)** sang các tác vụ hoặc miền ứng dụng cụ thể. Khi chúng ta tiền huấn luyện những mô hình ngày càng lớn hơn, **tinh chỉnh toàn phần (full fine-tuning)** — vốn huấn luyện lại toàn bộ tham số của mô hình — trở nên kém khả thi hơn. Lấy GPT-3 175B làm ví dụ: việc triển khai các thực thể độc lập của những mô hình đã tinh chỉnh, mỗi bản sao mang 175 tỷ tham số, tốn kém đến mức không thể chấp nhận được.

Chúng tôi đề xuất **Thích nghi Hạng thấp (Low-Rank Adaptation — LoRA)**, phương pháp **đóng băng (freeze)** toàn bộ trọng số của mô hình tiền huấn luyện và chèn các **ma trận phân rã hạng có thể huấn luyện (trainable rank decomposition matrices)** vào từng tầng của kiến trúc Transformer, qua đó cắt giảm mạnh mẽ số lượng tham số cần huấn luyện cho các tác vụ hạ nguồn (downstream tasks). So với GPT-3 175B tinh chỉnh toàn phần bằng bộ tối ưu hóa Adam, LoRA có thể giảm số lượng tham số huấn luyện tới **$10{,}000\times$** và giảm yêu cầu bộ nhớ GPU đi **$3\times$**.

LoRA đạt chất lượng mô hình tương đương hoặc vượt trội hơn tinh chỉnh toàn phần trên **RoBERTa**, **DeBERTa**, **GPT-2** và **GPT-3**, bất chấp việc sở hữu ít tham số huấn luyện hơn rất nhiều, đạt thông lượng huấn luyện (training throughput) cao hơn, và — khác biệt căn bản với các tầng Adapter — **không làm tăng bất kỳ độ trễ suy luận (inference latency) nào**. Chúng tôi đồng thời thực hiện một cuộc điều tra thực nghiệm sâu về hiện tượng **suy giảm hạng (rank-deficiency)** trong quá trình thích nghi mô hình ngôn ngữ, làm sáng tỏ nguyên nhân cốt lõi đằng sau hiệu quả của LoRA. Mã nguồn tích hợp PyTorch cùng các điểm kiểm tra (checkpoints) cho RoBERTa, DeBERTa và GPT-2 được công bố tại `https://github.com/microsoft/LoRA`.

---

## 1. Giới thiệu (Introduction)

Rất nhiều ứng dụng trong xử lý ngôn ngữ tự nhiên dựa trên việc thích nghi một mô hình ngôn ngữ tiền huấn luyện quy mô lớn duy nhất sang hàng loạt ứng dụng hạ nguồn khác nhau. Quá trình thích nghi này theo truyền thống được thực hiện bằng **tinh chỉnh toàn phần (fine-tuning)**, tức cập nhật toàn bộ các tham số của mô hình tiền huấn luyện. Nhược điểm lớn nhất của tinh chỉnh toàn phần là mô hình mới tạo ra chứa đúng bằng số lượng tham số của mô hình gốc. Khi những mô hình lớn hơn liên tục được huấn luyện cứ sau vài tháng, vấn đề này nhanh chóng leo thang từ một "sự bất tiện nhỏ" đối với GPT-2 hay RoBERTa-large (Liu et al., 2019) thành một **thách thức triển khai sống còn** đối với GPT-3 (Brown et al., 2020) với 175 tỷ tham số huấn luyện.

:::note Lưu ý từ tác giả (Chú thích 1 — Few-Shot vs Fine-Tuning)
Dù GPT-3 175B đạt được hiệu năng đáng kể với học ít mẫu (few-shot learning / prompt engineering), việc tinh chỉnh tham số (fine-tuning) vẫn nâng cao hiệu năng mô hình một cách vượt bậc khi ta có sẵn vài nghìn mẫu dữ liệu huấn luyện trở lên. Như trình bày trong **Phụ lục A** (Bảng 8 của bài báo gốc): trên MNLI-matched, GPT-3 Few-Shot (6 ví dụ trong ngữ cảnh) chỉ đạt **40.6%** độ chính xác thẩm định so với **89.5%** của GPT-3 Fine-Tuned; trên tập RTE, Few-Shot đạt **69.0%** so với **85.4%** của Fine-Tuned. Do đó, cập nhật tham số vẫn là nhu cầu bắt buộc cho các hệ thống sản xuất nhạy cảm về độ chính xác.
:::

Nhiều nghiên cứu đã tìm cách giảm nhẹ gánh nặng này bằng việc chỉ thích nghi một phần tham số hoặc học các mô-đun bên ngoài cho tác vụ mới. Theo hướng đó, khi triển khai ta chỉ cần lưu trữ và nạp một lượng nhỏ tham số đặc thù theo tác vụ song hành với mô hình tiền huấn luyện dùng chung, giúp tăng mạnh hiệu quả vận hành. Tuy nhiên, các kỹ thuật hiện hành lại thường xuyên **làm phát sinh độ trễ suy luận** (Houlsby et al., 2019; Rebuffi et al., 2017) do kéo dài chiều sâu của mạng, hoặc **làm suy giảm độ dài chuỗi đầu vào khả dụng** của mô hình (Li & Liang, 2021; Lester et al., 2021; Hambardzumyan et al., 2020; Liu et al., 2021) — chi tiết sẽ được phân tích ở Mục 3. Quan trọng hơn cả, những phương pháp đó thường không theo kịp chất lượng của đường cơ sở tinh chỉnh toàn phần, buộc kỹ sư phải đánh đổi giữa hiệu suất tài nguyên và chất lượng mô hình.

Chúng tôi lấy cảm hứng từ các công trình của Li et al. (2018a) và Aghajanyan et al. (2020), vốn chứng minh rằng các mô hình quá tham số hóa (over-parametrized models) sau khi học thực chất nằm trên một **chiều nội tại thấp (low intrinsic dimension)**. Từ đó, chúng tôi đặt giả thuyết rằng **phần thay đổi của trọng số trong quá trình thích nghi mô hình cũng sở hữu một "hạng nội tại" thấp (low intrinsic rank)**, dẫn đến đề xuất phương pháp **Low-Rank Adaptation (LoRA)**.

LoRA cho phép chúng ta huấn luyện gián tiếp một số tầng kết nối dày đặc (dense layers) trong mạng nơ-ron bằng cách tối ưu hóa các **ma trận phân rã hạng** biểu diễn sự biến thiên trọng số của các tầng đó trong quá trình thích nghi, trong khi giữ nguyên toàn bộ trọng số tiền huấn luyện ở trạng thái đóng băng, như minh họa ở Hình 6. Lấy GPT-3 175B làm ví dụ, chúng tôi chứng minh rằng một hạng cực nhỏ (tức $r$ trong Hình 6 chỉ cần bằng $1$ hoặc $2$) đã là đủ ngay cả khi hạng đầy đủ (tức chiều $d$) lên tới $12{,}288$, giúp LoRA đạt hiệu quả vượt trội cả về lưu trữ lẫn tính toán.

![Hình 6: Cơ chế tái tham số hóa hạng thấp LoRA — chỉ huấn luyện ma trận A và B](./figures/lora-fig-1.webp)

LoRA sở hữu bốn ưu điểm cốt lõi:

1. **Chia sẻ mô hình nền và chuyển đổi tác vụ siêu nhẹ:** Một mô hình tiền huấn luyện duy nhất có thể được dùng chung để xây dựng rất nhiều mô-đun LoRA nhỏ cho các tác vụ khác nhau. Ta đóng băng mô hình dùng chung và chuyển đổi tác vụ hiệu quả chỉ bằng cách thay thế cặp ma trận $A$ và $B$ trong Hình 6, giảm đáng kể chi phí lưu trữ và phụ phí chuyển tác vụ (task-switching overhead).
2. **Giảm tới $3\times$ rào cản phần cứng khi huấn luyện:** LoRA giúp quá trình huấn luyện hiệu quả hơn và hạ thấp yêu cầu phần cứng tới 3 lần khi dùng các bộ tối ưu hóa thích nghi (như Adam/AdamW), vì ta không cần tính gradient hay duy trì trạng thái bộ tối ưu hóa (optimizer states) cho đại đa số tham số. Thay vào đó, ta chỉ tối ưu hóa các ma trận hạng thấp rất nhỏ được chèn vào.
3. **Triệt tiêu hoàn toàn độ trễ suy luận theo cấu trúc (by construction):** Thiết kế tuyến tính đơn giản cho phép **gộp trực tiếp** các ma trận huấn luyện được vào trọng số đóng băng khi triển khai thực tế ($W = W_0 + \Delta W$), không phát sinh bất kỳ độ trễ suy luận nào so với một mô hình tinh chỉnh toàn phần.
4. **Tính trực giao và khả năng kết hợp:** LoRA trực giao với nhiều phương pháp tiền nhiệm và có thể kết hợp tự nhiên với chúng, chẳng hạn như Prefix-Tuning (kết quả thực nghiệm được trình bày ở Phụ lục E trong Chương 4).

### Thuật ngữ và Quy ước (Terminologies and Conventions)

Xuyên suốt tài liệu, chúng tôi sử dụng các quy ước tiêu chuẩn của kiến trúc Transformer (Vaswani et al., 2017; Brown et al., 2020):

- $d_{\text{model}}$: kích thước chiều đầu vào và đầu ra của một tầng Transformer.
- $W_q, W_k, W_v, W_o$: bốn ma trận chiếu truy vấn (query), khóa (key), giá trị (value) và đầu ra (output) bên trong mô-đun Self-Attention.
- $W$ hoặc $W_0$: ma trận trọng số tiền huấn luyện ban đầu; $\Delta W$: tổng cập nhật gradient tích lũy của ma trận đó trong quá trình thích nghi.
- $r$: hạng (rank) của một mô-đun LoRA.
- Bộ tối ưu hóa mặc định là **Adam / AdamW** (Kingma & Ba, 2017; Loshchilov & Hutter, 2019), và chiều ẩn của khối mạng truyền thẳng (MLP feedforward) trong Transformer là $d_{\text{ffn}} = 4 \times d_{\text{model}}$.

---

## 2. Phát biểu Bài toán (Problem Statement)

Dù đề xuất của chúng tôi độc lập với hàm mục tiêu huấn luyện (agnostic to training objective), chúng tôi tập trung vào bài toán **mô hình hóa ngôn ngữ (language modeling)** — cụ thể là tối đa hóa xác suất có điều kiện khi cho trước một câu lệnh đặc thù theo tác vụ (task-specific prompt).

Giả sử ta có một mô hình ngôn ngữ tự hồi quy (autoregressive language model) tiền huấn luyện $P_\Phi(y|x)$ được tham số hóa bởi tập trọng số $\Phi$ — ví dụ một mô hình đa nhiệm họ GPT (Radford et al.; Brown et al., 2020) dựa trên kiến trúc Transformer (Vaswani et al., 2017). Xét bài toán thích nghi mô hình này sang các tác vụ sinh văn bản có điều kiện hạ nguồn, chẳng hạn tóm tắt văn bản (summarization), đọc hiểu máy (MRC — Machine Reading Comprehension) và chuyển ngôn ngữ tự nhiên sang truy vấn SQL (NL2SQL).

Mỗi tác vụ hạ nguồn được biểu diễn bởi một tập dữ liệu huấn luyện gồm các cặp ngữ cảnh – đích:

$$\mathcal{Z} = \{(x_i, y_i)\}_{i=1,\dots,N}$$

trong đó cả $x_i$ và $y_i$ đều là các chuỗi token. Chẳng hạn, trong NL2SQL, $x_i$ là câu hỏi ngôn ngữ tự nhiên kèm lược đồ bảng còn $y_i$ là câu lệnh SQL tương ứng; trong tóm tắt, $x_i$ là nội dung bài viết hoặc hội thoại còn $y_i$ là bản tóm tắt.

Trong **tinh chỉnh toàn phần (full fine-tuning)**, mô hình được khởi tạo từ trọng số tiền huấn luyện $\Phi_0$ và được cập nhật thành $\Phi_0 + \Delta\Phi$ bằng cách liên tục đi theo hướng gradient nhằm tối đa hóa mục tiêu mô hình hóa ngôn ngữ có điều kiện:

$$\max_{\Phi} \sum_{(x, y) \in \mathcal{Z}} \sum_{t=1}^{|y|} \log P_{\Phi}(y_t \mid x, y_{<t}) \tag{1}$$

Nhược điểm cốt tử của tinh chỉnh toàn phần là với mỗi tác vụ hạ nguồn, ta học ra một tập tham số cập nhật $\Delta\Phi$ riêng biệt có kích thước $|\Delta\Phi| = |\Phi_0|$. Do đó, khi mô hình nền khổng lồ như GPT-3 với $|\Phi_0| \approx 175\text{ tỷ}$ tham số, việc lưu trữ và triển khai hàng loạt bản sao tinh chỉnh độc lập trở nên vô cùng tốn kém, nếu không muốn nói là bất khả thi.

Trong bài báo này, chúng tôi áp dụng hướng tiếp cận hiệu quả tham số (parameter-efficient), trong đó phần gia tăng tham số đặc thù theo tác vụ $\Delta\Phi = \Delta\Phi(\Theta)$ được mã hóa gọn bởi một tập tham số $\Theta$ nhỏ hơn rất nhiều, thỏa mãn $|\Theta| \ll |\Phi_0|$. Bài toán tìm $\Delta\Phi$ khi đó quy về tối ưu hóa trên $\Theta$:

$$\max_{\Theta} \sum_{(x, y) \in \mathcal{Z}} \sum_{t=1}^{|y|} \log P_{\Phi_0 + \Delta\Phi(\Theta)}(y_t \mid x, y_{<t}) \tag{2}$$

Bằng cách sử dụng biểu diễn hạng thấp để mã hóa $\Delta\Phi$, phương pháp của chúng tôi đạt hiệu quả đồng thời về tính toán lẫn bộ nhớ. Trên GPT-3 175B, số tham số cần huấn luyện $|\Theta|$ có thể nhỏ tới **$0.01\%$** của $|\Phi_0|$.

---

## 3. Các Giải pháp Hiện có chưa Đủ Tốt sao? (Aren't Existing Solutions Good Enough?)

Bài toán mà chúng tôi giải quyết không hề mới. Kể từ khi học chuyển giao (transfer learning) ra đời, hàng chục công trình đã tìm cách tinh chỉnh mô hình tiết kiệm tham số và tính toán hơn (xem Mục 6). Trong mô hình hóa ngôn ngữ, nổi bật hai chiến lược chính: **chèn thêm các tầng Adapter** (Houlsby et al., 2019; Rebuffi et al., 2017; Pfeiffer et al., 2021; Rücklé et al., 2020) và **tối ưu hóa trực tiếp một dạng kích hoạt ở tầng đầu vào** như Prefix-Tuning / Prompt-Tuning (Li & Liang, 2021; Lester et al., 2021; Hambardzumyan et al., 2020; Liu et al., 2021). Thế nhưng cả hai chiến lược này đều bộc lộ những giới hạn chí mạng trong kịch bản sản xuất quy mô lớn và nhạy cảm về độ trễ.

### Các tầng Adapter làm Phát sinh Độ trễ Suy luận (Adapter Layers Introduce Inference Latency)

Có nhiều biến thể của Adapter. Chúng tôi tập trung vào thiết kế nguyên bản của Houlsby et al. (2019) với **hai tầng adapter trong mỗi khối Transformer** ($\text{Adapter}^{\text{H}}$) và thiết kế tinh gọn hơn của Lin et al. (2020) chỉ dùng **một tầng adapter mỗi khối** kèm thêm một tầng LayerNorm ($\text{Adapter}^{\text{L}}$). Dù có thể giảm độ trễ tổng thể bằng cách cắt tỉa bớt tầng (AdapterDrop) hoặc khai thác đa nhiệm, về nguyên lý **không có cách trực tiếp nào để bỏ qua (bypass) phần tính toán phụ trội** của các tầng adapter do chúng chứa hàm phi tuyến ở giữa.

Thoạt nhìn đây có vẻ không phải vấn đề lớn vì adapter được thiết kế nút cổ chai (bottleneck) rất nhỏ, thường chỉ chiếm $< 1\%$ tham số mô hình gốc và cộng thêm lượng FLOPs không đáng kể. Tuy nhiên, các mạng nơ-ron lớn phụ thuộc chặt chẽ vào **tính song song phần cứng (hardware parallelism)** trên GPU để giữ độ trễ thấp, trong khi các tầng adapter **bắt buộc phải được xử lý tuần tự (sequentially)** dọc theo chiều sâu mạng. Sự khác biệt này bộc lộ rõ rệt trong kịch bản **suy luận trực tuyến (online inference)**, nơi kích thước lô (batch size) thường nhỏ tới mức bằng $1$ và độ dài chuỗi ngắn. Ngay cả trong kịch bản đơn giản không chia tách mô hình — chạy suy luận GPT-2 Medium trên một GPU NVIDIA Quadro RTX 8000 duy nhất — Adapter vẫn làm tăng độ trễ rõ rệt (Bảng 1).

| Batch Size | Độ dài chuỗi (Seq Len) | $|\Theta|$ (Adapter) | Fine-Tune / LoRA (ms) | $\text{Adapter}^{\text{L}}$ (ms) | $\text{Adapter}^{\text{H}}$ (ms) |
| :---: | :---: | :---: | :---: | :---: | :---: |
| 32 | 512 | 0.5M | $1449.4 \pm 0.8$ | $1482.0 \pm 1.0$ **(+2.2%)** | $1492.2 \pm 1.0$ **(+3.0%)** |
| 16 | 256 | 11M | $338.0 \pm 0.6$ | $354.8 \pm 0.5$ **(+5.0%)** | $366.3 \pm 0.5$ **(+8.4%)** |
| 1 | 128 | 11M | $19.8 \pm 2.7$ | $23.9 \pm 2.1$ **(+20.7%)** | $25.8 \pm 2.2$ **(+30.3%)** |

*Bảng 1: Độ trễ suy luận (tính bằng mili-giây, trung bình qua 100 lượt chạy trên NVIDIA Quadro RTX 8000) của một lượt lan truyền xuôi trên GPT-2 Medium. Ở chế độ suy luận trực tuyến với batch size nhỏ và chuỗi ngắn ($B=1, L=128$), Adapter làm chậm mô hình tới **20.7% – 30.3%**. Khảo sát đầy đủ xem Phụ lục B ở Chương 4.*

Vấn đề còn trở nên **nghiêm trọng gấp bội** khi mô hình khổng lồ buộc phải phân mảnh song song trên nhiều GPU (model parallelism / tensor sharding như Megatron-LM của Shoeybi et al., 2020 hay GShard của Lepikhin et al., 2020): mỗi tầng chiều sâu tăng thêm đòi hỏi thêm các phép đồng bộ hóa GPU tốn kém như `AllReduce` và `Broadcast`, trừ khi ta chấp nhận lưu trữ dư thừa toàn bộ tham số adapter trên mọi GPU.

### Tối ưu hóa Trực tiếp Prompt rất Khó (Directly Optimizing the Prompt is Hard)

Hướng tiếp cận thứ hai — tiêu biểu là **Prefix-Tuning** (Li & Liang, 2021) — đối mặt với một bài toán hoàn toàn khác. Qua thực nghiệm, chúng tôi nhận thấy Prefix-Tuning **rất khó tối ưu hóa** và hiệu năng của nó **biến thiên không đơn điệu (non-monotonically)** theo số lượng tham số huấn luyện — trùng khớp với quan sát của chính nhóm tác giả gốc.

Sâu xa hơn về mặt kiến trúc, việc dành riêng một phần chuỗi đầu vào cho các token tiền tố/trung tố ảo bắt buộc **cắt xén độ dài chuỗi khả dụng (usable sequence length)** còn lại để xử lý dữ liệu của tác vụ hạ nguồn. Chúng tôi cho rằng chính sự cạnh tranh dung lượng ngữ cảnh này là một nguyên nhân làm suy giảm chất lượng của nhóm phương pháp tinh chỉnh prompt so với các phương pháp cập nhật trọng số (kiểm chứng chi tiết ở Mục 5).

---

## 4. Phương pháp của Chúng tôi (Our Method)

Thiết kế của LoRA cực kỳ tinh giản nhưng mang lại lợi ích thực tiễn to lớn. Dù các nguyên lý dưới đây có thể áp dụng cho **bất kỳ tầng tuyến tính dày đặc (dense layer)** nào trong mạng học sâu, trong các thí nghiệm của bài báo chúng tôi tập trung vào một tập hợp trọng số chọn lọc của mô hình ngôn ngữ Transformer.

### 4.1 Ma trận Cập nhật Tham số hóa Hạng thấp (Low-Rank-Parametrized Update Matrices)

Một mạng nơ-ron chứa nhiều tầng dày đặc thực hiện phép nhân ma trận, và các ma trận trọng số tiền huấn luyện thường có **hạng đầy đủ (full-rank)**. Khi thích nghi sang một tác vụ cụ thể, Aghajanyan et al. (2020) chỉ ra rằng các mô hình ngôn ngữ tiền huấn luyện có "chiều nội tại" thấp và vẫn học hiệu quả ngay cả khi bị chiếu ngẫu nhiên vào một không gian con nhỏ hơn nhiều.

Lấy cảm hứng từ kết quả đó, chúng tôi giả thuyết rằng **phần cập nhật trọng số $\Delta W$ trong quá trình thích nghi cũng có một "hạng nội tại" thấp**. Với một ma trận trọng số tiền huấn luyện $W_0 \in \mathbb{R}^{d \times k}$, chúng tôi ràng buộc phần cập nhật của nó bằng một phép **phân rã hạng thấp (low-rank decomposition)**:

$$W_0 + \Delta W = W_0 + B A$$

trong đó $B \in \mathbb{R}^{d \times r}$, $A \in \mathbb{R}^{r \times k}$, và hạng $r \ll \min(d, k)$.

Trong suốt quá trình huấn luyện, $W_0$ bị **đóng băng** và không nhận bất kỳ cập nhật gradient nào, trong khi $A$ và $B$ chứa các tham số được huấn luyện. Cả $W_0$ lẫn $\Delta W = B A$ đều nhân với cùng một vector đầu vào $x$, và hai vector đầu ra tương ứng được cộng theo từng tọa độ. Với phép chiếu gốc $h = W_0 x$, lượt lan truyền xuôi (forward pass) đã sửa đổi trở thành:

$$h = W_0 x + \Delta W x = W_0 x + \frac{\alpha}{r} B A x \tag{3}$$

**Chiến lược khởi tạo và hệ số tỷ lệ $\frac{\alpha}{r}$:**

- **Khởi tạo bất đối xứng:** Ma trận $A$ được khởi tạo ngẫu nhiên theo phân phối chuẩn Gauss $A \sim \mathcal{N}(0, \sigma^2)$, còn ma trận $B$ được khởi tạo bằng **không hoàn toàn** ($B = 0$). Nhờ vậy, tại thời điểm bắt đầu huấn luyện, $\Delta W = B A = 0$ — đảm bảo hàm ánh xạ của mô hình ban đầu **giống hệt 100%** mô hình tiền huấn luyện $W_0$, không làm nhiễu phân phối kích hoạt ở bước đầu tiên, trong khi gradient truyền ngược về $B$ lập tức khác $0$ nhờ $A \neq 0$ (nếu khởi tạo cả $A=0$ và $B=0$ thì gradient của cả hai sẽ triệt tiêu mãi mãi — điểm yên ngựa đối xứng!).
- **Tỷ lệ hóa theo $\frac{\alpha}{r}$:** Đầu ra của nhánh hạng thấp $\Delta W x = B A x$ được nhân với hằng số $\frac{\alpha}{r}$, trong đó $\alpha$ là một hằng số cố định độc lập với $r$. Khi tối ưu hóa bằng Adam, việc tinh chỉnh $\alpha$ về cơ bản tương đương với tinh chỉnh tốc độ học (learning rate) nếu khởi tạo được tỷ lệ hóa phù hợp. Do đó, trong thực hành nhóm tác giả đơn giản đặt $\alpha$ bằng giá trị $r$ đầu tiên thử nghiệm và không cần tinh chỉnh lại. Cơ chế chia cho $r$ này giúp **giảm đáng kể nhu cầu tinh chỉnh lại siêu tham số (hyperparameters)** mỗi khi thay đổi hạng $r$ (theo lý thuyết $\mu$P của Yang & Hu, 2021).

**Sự tổng quát hóa của Tinh chỉnh Toàn phần (A Generalization of Full Fine-Tuning):** Một dạng tổng quát hơn của tinh chỉnh cho phép chỉ huấn luyện một tập con tham số. LoRA tiến xa hơn khi không đòi hỏi cập nhật gradient tích lũy $\Delta W$ phải có hạng đầy đủ. Điều này hàm ý rằng: nếu ta áp dụng LoRA cho **mọi** ma trận trọng số và huấn luyện toàn bộ các vector bias (vốn chiếm số lượng tham số không đáng kể), thì khi tăng hạng $r$ tiến tới hạng của ma trận trọng số gốc, LoRA **khôi phục xấp xỉ hoàn toàn sức biểu diễn của Full Fine-Tuning**. Nói cách khác, khi tăng ngân sách tham số huấn luyện cho các tác vụ khó, LoRA hội tụ dần về huấn luyện chính mô hình gốc — trong khi các phương pháp Adapter hội tụ về một mạng MLP sâu hơn, còn các phương pháp Prefix hội tụ về một mô hình không còn tiếp nhận được chuỗi đầu vào dài.

**Không phát sinh Độ trễ Suy luận (No Additional Inference Latency):** Khi triển khai trên hệ thống sản xuất (production), ta có thể tính tường minh và lưu trực tiếp ma trận đã hợp nhất:

$$W = W_0 + \frac{\alpha}{r} B A \in \mathbb{R}^{d \times k}$$

và thực thi suy luận bình thường như mô hình gốc. Khi cần chuyển sang phục vụ một tác vụ hạ nguồn khác, ta khôi phục chính xác $W_0$ chỉ bằng phép trừ $\frac{\alpha}{r} B A$ rồi cộng cặp ma trận mới $\frac{\alpha'}{r'} B' A'$ — một thao tác đại số cực nhanh với phụ phí bộ nhớ rất nhỏ. Thiết kế tuyến tính này **đảm bảo tuyệt đối không thêm bất kỳ độ trễ suy luận nào** so với một mô hình tinh chỉnh toàn phần.

### 4.2 Áp dụng LoRA vào Transformer (Applying LoRA to Transformer)

Về nguyên tắc, LoRA có thể áp dụng cho bất kỳ tập con ma trận trọng số nào trong mạng nơ-ron. Trong mỗi khối kiến trúc Transformer chuẩn có bốn ma trận trọng số thuộc mô-đun Self-Attention ($W_q, W_k, W_v, W_o$) và hai ma trận trọng số thuộc mô-đun MLP. Chúng tôi xem $W_q$ (cũng như $W_k, W_v$) là một ma trận đơn nhất kích thước $d_{\text{model}} \times d_{\text{model}}$, dù chiều đầu ra về sau được chia nhỏ thành các đầu chú ý (attention heads).

Trong phạm vi nghiên cứu của bài báo gốc (2021), chúng tôi giới hạn phạm vi chỉ thích nghi các **trọng số Attention** cho tác vụ hạ nguồn và giữ **đóng băng các khối MLP, LayerNorm và bias** nhằm tối ưu tính đơn giản và hiệu quả tham số (khảo sát chi tiết xem nên chọn tổ hợp nào trong $\{W_q, W_k, W_v, W_o\}$ được trình bày ở Mục 7.1, Chương 4).

**Lợi ích Thực tiễn và Giới hạn (Practical Benefits and Limitations):**

- **Tiết kiệm $3\times$ VRAM huấn luyện:** Đối với một Transformer lớn huấn luyện bằng Adam, LoRA cắt giảm tới **$2/3$ mức tiêu thụ VRAM** khi $r \ll d_{\text{model}}$ vì không phải lưu trạng thái bộ tối ưu hóa cho các tham số đóng băng. Cụ thể trên **GPT-3 175B**, VRAM huấn luyện giảm mạnh từ **1.2 TB xuống còn 350 GB**.
- **Thu nhỏ Checkpoint tới $10{,}000\times$:** Với $r=4$ chỉ áp dụng cho $W_q$ và $W_v$, kích thước tệp checkpoint giảm khoảng $10{,}000$ lần — từ **350 GB xuống chỉ còn 35 MB**. Dù khi triển khai vẫn cần giữ bản gốc 350 GB trên bộ nhớ, nhưng để lưu trữ **100 mô hình tinh chỉnh** cho 100 khách hàng/tác vụ khác nhau, ta chỉ tốn $350\text{ GB} + 100 \times 35\text{ MB} \approx 354\text{ GB}$, thay vì $100 \times 350\text{ GB} \approx 35\text{ TB}$! Điều này giúp huấn luyện trên ít GPU hơn nhiều và loại bỏ hoàn toàn nút cổ chai I/O đĩa khi lưu checkpoint.
- **Tăng tốc $25\%$ thông lượng huấn luyện:** Trên GPT-3 175B với cùng cấu hình phân mảnh song song mô hình (model parallelism), tốc độ tinh chỉnh toàn phần đạt **32.5 tokens/s** mỗi GPU V100, còn LoRA đạt **43.1 tokens/s** mỗi GPU V100 — nhanh hơn khoảng $25\%$ vì không cần tính gradient đối với đại đa số trọng số (vẫn cần truyền gradient qua $W_0$ về các tầng dưới để tính gradient cho các nhánh LoRA ở tầng trước, nên tốc độ không tăng $100\times$ mà tăng ở bước tính gradient trọng số và bước cập nhật optimizer).
- **Giới hạn đã nhận diện:** Khi ta chọn gộp cứng $A$ và $B$ vào $W$ để triệt tiêu độ trễ suy luận, việc **ghép chung lô (batching)** các yêu cầu thuộc nhiều tác vụ khác nhau (sử dụng các cặp $A, B$ khác nhau) trong cùng một lượt lan truyền xuôi không còn đơn giản nữa. Tuy nhiên, trong kịch bản ít khắt khe về độ trễ, ta vẫn có thể giữ tách rời $A, B$ và chọn động mô-đun LoRA tương ứng cho từng mẫu trong lô (hạn chế này sau đó đã được giải quyết ngoạn mục bởi Punica và S-LoRA năm 2023–2024, xem Chương 4).

:::concept Giải nghĩa Kỹ thuật: Chiều Nội tại (Intrinsic Rank) & Phép đếm VRAM thực tế với AdamW
**1. Vì sao phân rã hạng thấp $B A$ nén được tham số mà không làm mất năng lực biểu diễn?**
Một ma trận trọng số vuông $W_0 \in \mathbb{R}^{d \times d}$ (ví dụ $d = 12{,}288$ ở GPT-3 175B) chứa $d^2 \approx 151\text{ triệu}$ tham số tự do. Nếu ta biểu diễn phần cập nhật $\Delta W$ bằng tích hai ma trận gầy $B \in \mathbb{R}^{d \times r}$ và $A \in \mathbb{R}^{r \times d}$, số tham số cần học giảm xuống còn $2 d r$. Với $r = 4$ và $d = 12{,}288$, tỷ lệ nén tham số trên mỗi ma trận là:

$$\frac{2 d r}{d^2} = \frac{2r}{d} = \frac{8}{12{,}288} \approx 0.065\% \quad (\text{giảm } 1{,}536\times)$$

Về mặt đại số tuyến tính, theo định lý phân rã giá trị kỳ dị (SVD), bất kỳ ma trận $\Delta W$ nào có hạng không quá $r$ đều có thể viết thành tổng của $r$ ma trận hạng 1: $\Delta W = \sum_{i=1}^{r} \sigma_i u_i v_i^\top$. Công trình của Aghajanyan et al. (2020) chứng minh rằng mô hình tiền huấn luyện càng lớn thì **chiều nội tại (intrinsic dimension)** $d_{90}$ cần thiết để đạt 90% hiệu năng Full Fine-Tuning lại **càng nhỏ đi** (ví dụ RoBERTa-large chỉ cần vài trăm chiều ngẫu nhiên trên tổng số 355 triệu tham số). Nói cách khác, quá trình tiền huấn luyện đã kiến tạo sẵn một không gian biểu diễn cực giàu; tác vụ hạ nguồn chỉ cần xoay hoặc khuếch đại một vài trục tọa độ đặc trưng thay vì học lại toàn bộ $d^2$ bậc tự do.

**2. Phép đếm VRAM thực tế khi huấn luyện bằng AdamW (Mixed Precision FP16/BF16):**
Với một mô hình có $\Psi$ tham số, hãy đếm chính xác từng byte VRAM khi huấn luyện chuẩn Mixed Precision (tương tự Megatron-LM / DeepSpeed trên GPT-3 175B, $\Psi = 175 \times 10^9$):

| Thành phần bộ nhớ (mỗi tham số huấn luyện) | Full Fine-Tuning (AdamW) | LoRA ($r \ll d$, $|\Theta| \approx 0.01\%\text{–}0.1\% \Psi$) |
| :--- | :---: | :---: |
| **Trọng số mô hình suy luận (FP16/BF16)** | $2\Psi$ (~350 GB) | $2\Psi$ (~350 GB — đóng băng) |
| **Gradient (FP16/BF16 hoặc FP32)** | $2\Psi \text{–} 4\Psi$ (~350–700 GB) | $2|\Theta|$ (không đáng kể, vài chục MB) |
| **Master Weights bản sao FP32 (AdamW)** | $4\Psi$ (~700 GB) | $4|\Theta|$ (không đáng kể) |
| **Momentum bậc 1 $m_t$ (FP32)** | $4\Psi$ (~700 GB) | $4|\Theta|$ (không đáng kể) |
| **Momentum bậc 2 / Variance $v_t$ (FP32)** | $4\Psi$ (~700 GB) | $4|\Theta|$ (không đáng kể) |
| **Tổng bộ nhớ tĩnh (chưa tính Activation)** | **$16\Psi \text{–} 18\Psi$ (~1.2–3.15 TB\*)** | **$\approx 2\Psi$ (~350 GB)** |

*\*Lưu ý kỹ thuật:* Trong cài đặt FP16 thuần hoặc tối ưu hóa lưu trạng thái optimizer gọn của nhóm GPT-3 (dùng tổng cộng ~7 byte/tham số khi chia sẻ buffer hoặc không giữ riêng gradient FP32: $2\text{B weight} + 2\text{B grad} + 3\text{–}4\text{B states}$ hoặc ZeRO/mixed-precision FP16 states), mức tiêu thụ thực đo của Full Fine-Tuning là **1.2 TB**, còn nếu dùng chuẩn AdamW FP32 master weights phổ biến trong PyTorch/DeepSpeed hiện nay ($16\Psi$ bytes), con số thậm chí lên tới **2.8 TB**! Với **LoRA**, vì $99.9\%$ trọng số bị đóng băng, ta **không cần** Master Weights FP32, **không cần** Gradient tensor, và **không cần** lưu $m_t, v_t$ cho $W_0$. Toàn bộ 14–16 byte/tham số của trạng thái huấn luyện biến mất, chỉ còn lại $2\text{ byte/tham số}$ để giữ $W_0$ ở FP16/BF16 (~350 GB cho GPT-3 175B, hoặc chỉ ~16 GB cho mô hình 8B — vừa khít một GPU đơn 24 GB!).
:::

---

## 5. Thí nghiệm Thực nghiệm (Empirical Experiments)

Chúng tôi đánh giá hiệu năng tác vụ hạ nguồn của LoRA trên một dải rộng các mô hình từ trung bình đến cực lớn: **RoBERTa** (Liu et al., 2019), **DeBERTa** (He et al., 2021), **GPT-2** (Radford et al.), trước khi mở rộng quy mô lên **GPT-3 175B** (Brown et al., 2020). Các thí nghiệm bao phủ cả **hiểu ngôn ngữ tự nhiên (NLU)** trên chuẩn đánh giá GLUE (Wang et al., 2019) lẫn **sinh ngôn ngữ tự nhiên (NLG)** trên E2E NLG Challenge, DART, WebNLG, WikiSQL (NL2SQL) và SAMSum (tóm tắt hội thoại). Toàn bộ thí nghiệm được tiến hành trên GPU **NVIDIA Tesla V100**.

### 5.1 Các Đường cơ sở So sánh (Baselines)

Để so sánh công bằng và toàn diện, chúng tôi tái lập thiết lập của các công trình đi trước và dẫn lại số liệu đã công bố (đánh dấu `*`) bất cứ khi nào có thể:

- **Fine-Tuning (FT):** Khởi tạo từ mô hình tiền huấn luyện và cập nhật gradient cho toàn bộ trọng số và bias. Một biến thể đơn giản trên GPT-2 là chỉ tinh chỉnh 2 tầng cuối cùng ($\text{FT}^{\text{Top2}}$).
- **Bias-only / BitFit** (Zaken et al., 2021): Chỉ huấn luyện các vector độ lệch (bias) và đóng băng toàn bộ ma trận trọng số.
- **Prefix-Embedding Tuning (`PreEmbed`):** Chèn các token đặc biệt có vector nhúng (embedding) huấn luyện được vào trước câu lệnh ($l_p$ token tiền tố — prefixing) và sau câu lệnh ($l_i$ token trung tố — infixing). Tổng số tham số huấn luyện là $|\Theta| = d_{\text{model}} \times (l_p + l_i)$.
- **Prefix-Layer Tuning (`PreLayer`):** Mở rộng từ `PreEmbed`, thay vì chỉ học embedding ở tầng đầu vào, ta học trực tiếp các vector kích hoạt cho các token đặc biệt đó sau **mọi tầng Transformer**. Tổng số tham số huấn luyện là $|\Theta| = L \times d_{\text{model}} \times (l_p + l_i)$ với $L$ là số tầng Transformer.
- **Adapter Tuning:** Bao gồm bốn biến thể:
  - $\text{Adapter}^{\text{H}}$ (Houlsby et al., 2019): chèn 2 tầng adapter mỗi khối (sau Self-Attention và sau MLP, trước kết nối phần dư), mỗi adapter gồm 2 tầng tuyến tính có bias và 1 hàm phi tuyến ở giữa.
  - $\text{Adapter}^{\text{L}}$ (Lin et al., 2020): thiết kế gọn hơn, chỉ đặt 1 tầng adapter sau khối MLP và sau LayerNorm.
  - $\text{Adapter}^{\text{P}}$ (Pfeiffer et al., 2021): thiết kế gần tương đồng với $\text{Adapter}^{\text{L}}$.
  - $\text{Adapter}^{\text{D}}$ (AdapterDrop — Rücklé et al., 2020): loại bỏ bớt một số tầng adapter ở các tầng thấp để tăng tốc.
  - Tổng tham số: $|\Theta| = \hat{L}_{\text{Adpt}} \times (2 d_{\text{model}} r + r + d_{\text{model}}) + 2 \hat{L}_{\text{LN}} d_{\text{model}}$, với $\hat{L}_{\text{Adpt}}$ là số tầng adapter và $\hat{L}_{\text{LN}}$ là số tầng LayerNorm được huấn luyện.
- **LoRA:** Chèn song song cặp ma trận phân rã hạng vào các ma trận trọng số hiện có. Trong đa số thí nghiệm chính, ta chỉ áp dụng LoRA cho $W_q$ và $W_v$. Số tham số huấn luyện là:

$$|\Theta| = 2 \times \hat{L}_{\text{LoRA}} \times d_{\text{model}} \times r$$

trong đó $\hat{L}_{\text{LoRA}}$ là tổng số ma trận trọng số được gắn LoRA trên toàn mạng.

### 5.2 RoBERTa Base / Large và 5.3 DeBERTa XXL trên GLUE

Chúng tôi sử dụng mô hình tiền huấn luyện **RoBERTa-base (125M)**, **RoBERTa-large (355M)** từ HuggingFace Transformers và **DeBERTa XXL (1.5B)** — một biến thể BERT quy mô lớn đạt thành tích hàng đầu trên GLUE và SuperGLUE. Để so sánh công bằng với các thiết lập Adapter của Houlsby et al. (2019) và Pfeiffer et al. (2021), chúng tôi bổ sung cấu hình hạn chế ký hiệu bằng dấu `†`: cố định độ dài chuỗi bằng $128$, dùng chung batch size cho mọi tác vụ, và khởi tạo các tác vụ nhỏ (MRPC, RTE, STS-B) trực tiếp từ mô hình tiền huấn luyện gốc thay vì khởi tạo từ checkpoint đã tinh chỉnh trên MNLI như chuẩn của RoBERTa/DeBERTa. Tất cả kết quả LoRA báo cáo trung vị qua 5 hạt giống ngẫu nhiên (với $r_q = r_v = 8$, $\alpha = 8$ cho RoBERTa-base & DeBERTa XXL, $\alpha = 16$ cho RoBERTa-large).

| Mô hình & Phương pháp | Tham số huấn luyện | MNLI | SST-2 | MRPC | CoLA | QNLI | QQP | RTE | STS-B | Trung bình (Avg.) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| $\text{RoB}_{\text{base}}$ (FT)\* | 125.0M | 87.6 | 94.8 | 90.2 | 63.6 | 92.8 | 91.9 | 78.7 | 91.2 | 86.4 |
| $\text{RoB}_{\text{base}}$ (BitFit)\* | 0.1M | 84.7 | 93.7 | 92.7 | 62.0 | 91.8 | 84.0 | 81.5 | 90.8 | 85.2 |
| $\text{RoB}_{\text{base}}$ ($\text{Adpt}^{\text{D}}$)\* | 0.3M | $87.1_{\pm.0}$ | $94.2_{\pm.1}$ | $88.5_{\pm1.1}$ | $60.8_{\pm.4}$ | $93.1_{\pm.1}$ | $90.2_{\pm.0}$ | $71.5_{\pm2.7}$ | $89.7_{\pm.3}$ | 84.4 |
| $\text{RoB}_{\text{base}}$ ($\text{Adpt}^{\text{D}}$)\* | 0.9M | $87.3_{\pm.1}$ | $94.7_{\pm.3}$ | $88.4_{\pm.1}$ | $62.6_{\pm.9}$ | $93.0_{\pm.2}$ | $90.6_{\pm.0}$ | $75.9_{\pm2.2}$ | $90.3_{\pm.1}$ | 85.4 |
| **$\text{RoB}_{\text{base}}$ (LoRA)** | **0.3M** | **$87.5_{\pm.3}$** | **$95.1_{\pm.2}$** | **$89.7_{\pm.7}$** | **$63.4_{\pm1.2}$** | **$93.3_{\pm.3}$** | **$90.8_{\pm.1}$** | **$86.6_{\pm.7}$** | **$91.5_{\pm.2}$** | **87.2** |
| $\text{RoB}_{\text{large}}$ (FT)\* | 355.0M | 90.2 | 96.4 | 90.9 | 68.0 | 94.7 | 92.2 | 86.6 | 92.4 | 88.9 |
| **$\text{RoB}_{\text{large}}$ (LoRA)** | **0.8M** | **$90.6_{\pm.2}$** | **$96.2_{\pm.5}$** | **$90.9_{\pm1.2}$** | **$68.2_{\pm1.9}$** | **$94.9_{\pm.3}$** | **$91.6_{\pm.1}$** | **$87.4_{\pm2.5}$** | **$92.6_{\pm.2}$** | **89.0** |
| $\text{RoB}_{\text{large}}$ ($\text{Adpt}^{\text{P}}$)† | 3.0M | $90.2_{\pm.3}$ | $96.1_{\pm.3}$ | $90.2_{\pm.7}$ | $68.3_{\pm1.0}$ | $94.8_{\pm.2}$ | $91.9_{\pm.1}$ | $83.8_{\pm2.9}$ | $92.1_{\pm.7}$ | 88.4 |
| $\text{RoB}_{\text{large}}$ ($\text{Adpt}^{\text{P}}$)† | 0.8M | $90.5_{\pm.3}$ | $96.6_{\pm.2}$ | $89.7_{\pm1.2}$ | $67.8_{\pm2.5}$ | $94.8_{\pm.3}$ | $91.7_{\pm.2}$ | $80.1_{\pm2.9}$ | $91.9_{\pm.4}$ | 87.9 |
| $\text{RoB}_{\text{large}}$ ($\text{Adpt}^{\text{H}}$)† | 6.0M | $89.9_{\pm.5}$ | $96.2_{\pm.3}$ | $88.7_{\pm2.9}$ | $66.5_{\pm4.4}$ | $94.7_{\pm.2}$ | $92.1_{\pm.1}$ | $83.4_{\pm1.1}$ | $91.0_{\pm1.7}$ | 87.8 |
| $\text{RoB}_{\text{large}}$ ($\text{Adpt}^{\text{H}}$)† | 0.8M | $90.3_{\pm.3}$ | $96.3_{\pm.5}$ | $87.7_{\pm1.7}$ | $66.3_{\pm2.0}$ | $94.7_{\pm.2}$ | $91.5_{\pm.1}$ | $72.9_{\pm2.9}$ | $91.5_{\pm.5}$ | 86.4 |
| **$\text{RoB}_{\text{large}}$ (LoRA)†** | **0.8M** | **$90.6_{\pm.2}$** | **$96.2_{\pm.5}$** | **$90.2_{\pm1.0}$** | **$68.2_{\pm1.9}$** | **$94.8_{\pm.3}$** | **$91.6_{\pm.2}$** | **$85.2_{\pm1.1}$** | **$92.3_{\pm.5}$** | **88.6** |
| $\text{DeB}_{\text{XXL}}$ (FT)\* | 1500.0M | 91.8 | 97.2 | 92.0 | 72.0 | 96.0 | 92.7 | 93.9 | 92.9 | 91.1 |
| **$\text{DeB}_{\text{XXL}}$ (LoRA)** | **4.7M** | **$91.9_{\pm.2}$** | **$96.9_{\pm.2}$** | **$92.6_{\pm.6}$** | **$72.4_{\pm1.1}$** | **$96.0_{\pm.1}$** | **$92.9_{\pm.1}$** | **$94.9_{\pm.4}$** | **$93.0_{\pm.2}$** | **91.3** |

*Bảng 2: Hiệu năng của $\text{RoBERTa}_{\text{base}}$, $\text{RoBERTa}_{\text{large}}$ và $\text{DeBERTa}_{\text{XXL}}$ trên chuẩn GLUE. Chỉ số đo: độ chính xác tổng hợp (matched & mismatched) cho MNLI, tương quan Matthews cho CoLA, tương quan Pearson cho STS-B, và độ chính xác cho các tác vụ còn lại (cao hơn là tốt hơn). Chỉ với 0.3M–4.7M tham số huấn luyện ($\sim 0.2\text{–}0.3\%$), LoRA vượt Full Fine-Tuning về điểm trung bình trên cả ba mô hình và vượt xa Adapter ở cùng ngân sách tham số.*

### 5.4 GPT-2 Medium / Large trên Tác vụ Sinh Ngôn ngữ (NLG)

Sau khi chứng minh LoRA là giải pháp thay thế đầy cạnh tranh cho tinh chỉnh toàn phần trong các tác vụ NLU, chúng tôi kiểm chứng liệu LoRA có tiếp tục vượt trội trên các mô hình sinh văn bản tự hồi quy như **GPT-2 Medium (355M)** và **GPT-2 Large (774M)** hay không. Chúng tôi giữ nguyên thiết lập của Li & Liang (2021) (AdamW 5 epochs, $r_q = r_v = 4$, $\alpha = 32$, beam size $= 10$) để so sánh trực tiếp trên **E2E NLG Challenge** (Bảng 3), đồng thời mở rộng đánh giá sang hai tập sinh văn bản từ dữ liệu có cấu trúc khó hơn là **DART** (82K bộ ba thực thể – quan hệ) và **WebNLG** (22K mẫu gồm cả danh mục đã thấy S và chưa thấy U trong Phụ lục F.1).

| Mô hình & Phương pháp | Tham số huấn luyện | BLEU | NIST | MET | ROUGE-L | CIDEr |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| GPT-2 M (FT)\* | 354.92M | 68.2 | 8.62 | 46.2 | 71.0 | 2.47 |
| GPT-2 M ($\text{Adapter}^{\text{L}}$)\* | 0.37M | 66.3 | 8.41 | 45.0 | 69.8 | 2.40 |
| GPT-2 M ($\text{Adapter}^{\text{L}}$)\* | 11.09M | 68.9 | 8.71 | 46.1 | 71.3 | 2.47 |
| GPT-2 M ($\text{Adapter}^{\text{H}}$) | 11.09M | $67.3_{\pm.6}$ | $8.50_{\pm.07}$ | $46.0_{\pm.2}$ | $70.7_{\pm.2}$ | $2.44_{\pm.01}$ |
| GPT-2 M ($\text{FT}^{\text{Top2}}$)\* | 25.19M | 68.1 | 8.59 | 46.0 | 70.8 | 2.41 |
| GPT-2 M (PreLayer)\* | 0.35M | 69.7 | 8.81 | 46.1 | 71.4 | 2.49 |
| **GPT-2 M (LoRA)** | **0.35M** | **$70.4_{\pm.1}$** | **$8.85_{\pm.02}$** | **$46.8_{\pm.2}$** | **$71.8_{\pm.1}$** | **$2.53_{\pm.02}$** |
| GPT-2 L (FT)\* | 774.03M | 68.5 | 8.78 | 46.0 | 69.9 | 2.45 |
| GPT-2 L ($\text{Adapter}^{\text{L}}$) | 0.88M | $69.1_{\pm.1}$ | $8.68_{\pm.03}$ | $46.3_{\pm.0}$ | $71.4_{\pm.2}$ | $2.49_{\pm.0}$ |
| GPT-2 L ($\text{Adapter}^{\text{L}}$) | 23.00M | $68.9_{\pm.3}$ | $8.70_{\pm.04}$ | $46.1_{\pm.1}$ | $71.3_{\pm.2}$ | $2.45_{\pm.02}$ |
| GPT-2 L (PreLayer)\* | 0.77M | 70.3 | 8.85 | 46.2 | 71.7 | 2.47 |
| **GPT-2 L (LoRA)** | **0.77M** | **$70.4_{\pm.1}$** | **$8.89_{\pm.02}$** | **$46.8_{\pm.2}$** | **$72.0_{\pm.2}$** | **$2.47_{\pm.02}$** |

*Bảng 3: Kết quả của GPT-2 Medium (M) và Large (L) trên E2E NLG Challenge (cao hơn là tốt hơn). Chỉ với 0.35M–0.77M tham số (~0.1% mô hình gốc), LoRA vượt qua toàn bộ các đường cơ sở — kể cả Full Fine-Tuning và Prefix-Layer Tuning — trên hầu hết mọi thước đo.*

Trên hai tập mở rộng (Phụ lục F.1), xu hướng này hoàn toàn nhất quán:
- **DART:** LoRA đạt BLEU **$47.1 \pm 0.2$** trên GPT-2 Medium (0.35M tham số) và **$47.5 \pm 0.1$** trên GPT-2 Large (0.77M), vượt Full Fine-Tuning ($46.2$ và $47.0$) lẫn Prefix-Layer ($46.4$ và $46.7$).
- **WebNLG (tổng hợp A):** LoRA đạt BLEU **$55.3 \pm 0.2$** trên GPT-2 Medium (vượt trội hẳn ở các danh mục chưa từng thấy U: $46.7$ so với chỉ $27.7$ của Full Fine-Tuning — minh chứng khả năng chống quên thảm khốc và tổng quát hóa cực tốt!) và **$57.0 \pm 0.1$** trên GPT-2 Large (vượt Full FT $55.5$ và Prefix $56.3$).

### 5.5 Mở rộng Quy mô lên GPT-3 175B (Scaling Up to GPT-3 175B)

Như bài kiểm tra áp lực cuối cùng cho LoRA, chúng tôi triển khai trên **GPT-3 175 tỷ tham số** (AdamW 2 epochs, batch size 128, độ dài chuỗi 384 cho WikiSQL, 768 cho MNLI và 2048 cho SAMSum). Do chi phí huấn luyện khổng lồ, chúng tôi báo cáo độ lệch chuẩn đặc trưng theo từng tập dữ liệu qua các hạt giống ngẫu nhiên ($\pm 0.5\%$ cho WikiSQL, $\pm 0.1\%$ cho MNLI-m, và $\pm 0.2 / \pm 0.2 / \pm 0.1$ cho R1/R2/RL của SAMSum).

| Mô hình & Phương pháp | Tham số huấn luyện | WikiSQL Acc. (%) | MNLI-m Acc. (%) | SAMSum (R1 / R2 / RL) |
| :--- | :---: | :---: | :---: | :---: |
| GPT-3 (FT) | 175,255.8M | 73.8 | 89.5 | 52.0 / 28.0 / 44.5 |
| GPT-3 (BitFit) | 14.2M | 71.3 | 91.0 | 51.3 / 27.4 / 43.5 |
| GPT-3 (PreEmbed) | 3.2M | 63.1 | 88.6 | 48.3 / 24.2 / 40.5 |
| GPT-3 (PreLayer) | 20.2M | 70.1 | 89.5 | 50.8 / 27.3 / 43.5 |
| GPT-3 ($\text{Adapter}^{\text{H}}$) | 7.1M | 71.9 | 89.8 | 53.0 / 28.9 / 44.8 |
| GPT-3 ($\text{Adapter}^{\text{H}}$) | 40.1M | 73.2 | 91.5 | 53.2 / 29.0 / 45.1 |
| **GPT-3 (LoRA — $r_q=r_v=1$ hoặc $r_v=2$)** | **4.7M** | **73.4** | **91.7** | **53.8 / 29.8 / 45.9** |
| **GPT-3 (LoRA — $r_q=r_v=8$ hoặc $r_{q,k,v,o}=2$)** | **37.7M** | **74.0** | **91.6** | **53.4 / 29.2 / 45.1** |

*Bảng 4: Hiệu năng các phương pháp thích nghi trên GPT-3 175B. Báo cáo độ chính xác dạng logic (logical form) trên tập thẩm định WikiSQL, độ chính xác trên MultiNLI-matched, và ROUGE-1/2/L trên SAMSum. Chỉ với **4.7M tham số** (giảm $\sim 37{,}000\times$ so với 175B!), LoRA vượt Full Fine-Tuning tới $+2.2\%$ trên MNLI-m và $+1.8$ ROUGE-1 trên SAMSum; ở mức 37.7M tham số, LoRA vượt Full FT trên cả ba chuẩn đánh giá.*

Một phát hiện đặc biệt quan trọng nằm ở khả năng mở rộng theo số lượng tham số huấn luyện, minh họa trong Hình 7. **Không phải mọi phương pháp đều cải thiện đơn điệu khi được cấp thêm tham số huấn luyện.** Cụ thể, chúng tôi quan sát thấy một cú **sụt giảm hiệu năng nghiêm trọng** khi dùng hơn **256 token đặc biệt** cho `PrefixEmbed` (WikiSQL tụt từ 63.1% ở $l_p=256$ xuống 55.9% ở $l_p=512$) hoặc hơn **32 token đặc biệt** cho `PrefixLayer` (WikiSQL tụt từ 70.1% xuống 64.9% ở $l_p=64$). Chúng tôi suy đoán việc chèn quá nhiều token ảo làm **dịch chuyển phân phối đầu vào (input distribution shift)** đi quá xa so với phân phối dữ liệu tiền huấn luyện. Trái lại, đường cong của **LoRA ổn định vượt trội** trên dải rộng hàng trăm lần số tham số (từ $4.7\text{M}$ đến $603.8\text{M}$).

![Hình 7: Độ chính xác tập thẩm định của GPT-3 175B theo số tham số huấn luyện giữa các phương pháp](./figures/lora-fig-2.webp)

Ngoài ra, trong **chế độ ít dữ liệu (Low-Data Regime — Phụ lục F.3)** trên các tập con 100, 1.000 và 10.000 mẫu của MNLI-m, LoRA tiếp tục thể hiện hiệu quả mẫu (sample-efficiency) ấn tượng: chỉ với **100 mẫu huấn luyện**, LoRA đạt **63.8%**, vượt cả Full Fine-Tuning (**60.2%**) và bỏ xa PrefixLayer (**48.3%**) lẫn PrefixEmbed (**37.6%** — chỉ nhỉnh hơn đoán ngẫu nhiên 33.3%).

---

## 6. Các Công trình Liên quan (Related Works)

### Mô hình Ngôn ngữ Transformer (Transformer Language Models)

Transformer (Vaswani et al., 2017) là kiến trúc chuỗi-sang-chuỗi dựa nặng vào cơ chế tự chú ý (Self-Attention). Radford et al. áp dụng kiến trúc này cho mô hình hóa ngôn ngữ tự hồi quy bằng một chồng các khối Decoder Transformer. Kể từ đó, các mô hình ngôn ngữ dựa trên Transformer thống trị tuyệt đối lĩnh vực NLP. Một mô thức mới nổi lên cùng BERT (Devlin et al., 2019) và GPT-2 — tiền huấn luyện trên kho văn bản khổng lồ rồi tinh chỉnh trên tác vụ đích đem lại bước nhảy vọt hiệu năng so với huấn luyện trực tiếp từ đầu. Việc mở rộng kích thước Transformer nhìn chung luôn cải thiện chất lượng, với cột mốc GPT-3 (Brown et al., 2020) đạt 175 tỷ tham số tại thời điểm công bố.

### Kỹ thuật Prompt và Tinh chỉnh (Prompt Engineering and Fine-Tuning)

Dù GPT-3 175B có thể thích nghi hành vi chỉ bằng vài ví dụ trong ngữ cảnh (few-shot), kết quả phụ thuộc cực kỳ nhạy cảm vào cách viết câu lệnh đầu vào, dẫn tới nghệ thuật thực nghiệm mang tên *prompt engineering* hay *prompt hacking*. Trong khi đó, tinh chỉnh (fine-tuning) huấn luyện lại một phần hoặc toàn bộ tham số mô hình tiền huấn luyện (Collobert & Weston, 2008; Devlin et al., 2019). Dù các kỹ sư thường ưa thích tinh chỉnh toàn bộ để đạt độ chính xác cực đại, kích thước khổng lồ của GPT-3 175B biến quy trình này thành bài toán cực đắt đỏ vì tốn bộ nhớ ngang bằng giai đoạn tiền huấn luyện và sinh ra checkpoint hàng trăm gigabyte.

### Thích nghi Hiệu quả Tham số (Parameter-Efficient Adaptation)

Nhiều công trình đề xuất chèn các tầng Adapter vào giữa các tầng có sẵn của mạng nơ-ron (Houlsby et al., 2019; Rebuffi et al., 2017; Lin et al., 2020). LoRA sử dụng cấu trúc nút cổ chai tương tự để áp đặt ràng buộc hạng thấp lên cập nhật trọng số, nhưng **khác biệt chức năng cốt lõi** là trọng số LoRA có thể **hợp nhất hoàn toàn** vào ma trận chính khi suy luận nên không tạo ra độ trễ. Một nhánh mở rộng đương thời của Adapter là **COMPACTER** (Mahabadi et al., 2021) tham số hóa tầng adapter bằng tích Kronecker kèm cơ chế chia sẻ trọng số — việc kết hợp LoRA với các phương pháp tích tensor tương tự là hướng mở tiềm năng.

Một nhánh khác tối ưu hóa trực tiếp vector nhúng đầu vào như dạng tổng quát hóa liên tục và khả vi của kỹ thuật prompt (Li & Liang, 2021; Lester et al., 2021; Hambardzumyan et al., 2020; Liu et al., 2021). Tuy nhiên, nhánh này chỉ có thể mở rộng dung lượng bằng cách chèn thêm token đặc biệt vào prompt, dẫn đến chiếm dụng độ dài chuỗi khả dụng khi sử dụng nhúng vị trí học được (learned positional embeddings).

### Cấu trúc Hạng thấp trong Học sâu (Low-Rank Structures in Deep Learning)

Cấu trúc hạng thấp xuất hiện phổ biến trong học máy: nhiều bài toán hoàn thiện ma trận và cảm biến ma trận (matrix completion / matrix sensing) vốn mang cấu trúc hạng thấp nội tại (Cai et al., 2010; Grasedyck et al., 2013; Li et al., 2016, 2018b). Trong học sâu, các mạng nơ-ron quá tham số hóa sau khi huấn luyện thường tự bộc lộ tính chất hạng thấp (Oymak et al., 2019). Một số công trình trước đó từng áp đặt trực tiếp ràng buộc hạng thấp ngay trong lúc huấn luyện mô hình gốc từ đầu (Sainath et al., 2013; Jaderberg et al., 2014; Zhang et al., 2014; Zhao et al., 2016; Povey et al., 2018; Khodak et al., 2021), nhưng **chưa có công trình nào trước LoRA xét đến việc học cập nhật hạng thấp trên một mô hình tiền huấn luyện đóng băng** cho tác vụ hạ nguồn. Về mặt lý thuyết, các công trình của Allen-Zhu & Li (2019, 2020a, 2020b) và Ghorbani et al. (2020) chứng minh rằng mạng nơ-ron vượt trội hơn các phương pháp hạt nhân tuyến tính (như NTK hữu hạn) chính khi lớp khái niệm nền có cấu trúc hạng thấp, đồng thời gợi ý cập nhật hạng thấp hữu ích cho huấn luyện đối kháng (adversarial training).

---

:::modern2026 Thực tế Áp dụng LoRA năm 2026: Toàn bộ Tầng Tuyến tính, Giới hạn Học Tri thức & Post-Training Alignment | status=evolved
Năm năm sau khi công bố (2021 → 2026), LoRA đã trở thành tiêu chuẩn công nghiệp mặc định cho tinh chỉnh mô hình ngôn ngữ lớn và mô hình sinh đa phương thức (kể cả Diffusion/DiT cho ảnh & video). Tuy nhiên, thực hành kỹ thuật năm 2026 đã tiến hóa rõ rệt so với thiết lập gốc trong bài báo:

1. **Áp dụng cho MỌI tầng tuyến tính (`all-linear`), bao gồm cả khối FFN/MLP:**
   Bài báo gốc năm 2021 chỉ gắn LoRA lên $W_q$ và $W_v$ (đóng băng hoàn toàn MLP). Kể từ nghiên cứu thực nghiệm của Dettmers et al. (2023 — QLoRA) và hàng loạt đối chứng trên Llama 3/4, Qwen 2.5/3, Mistral, Gemma 2/3, giới kỹ thuật đã xác lập một quy tắc vàng mới: **áp dụng LoRA cho toàn bộ các phép chiếu tuyến tính** — gồm cả 4 ma trận Attention (`q_proj`, `k_proj`, `v_proj`, `o_proj`) lẫn 3 ma trận SwiGLU FFN (`gate_proj`, `up_proj`, `down_proj`, nơi chứa phần lớn năng lực lưu trữ tri thức và biến đổi đặc trưng của Transformer). Trên các mô hình GQA (Grouped-Query Attention) hiện đại nơi $W_k, W_v$ rất nhỏ, việc gắn LoRA vào khối FFN mang lại bước nhảy chất lượng quyết định giúp LoRA bắt kịp Full Fine-Tuning trên các tác vụ khó như lập trình và toán học.

2. **Giới hạn căn bản của LoRA — "Học ít hơn nhưng cũng Quên ít hơn" (*LoRA Learns Less and Forgets Less*):**
   Nghiên cứu bước ngoặt của Biderman et al. (2024) và các bài kiểm chứng quy mô lớn năm 2025–2026 đã phân định rõ ranh giới năng lực giữa LoRA và Full Fine-Tuning:
   - **Thế mạnh tuyệt đối của LoRA:** Học **phong cách (style)**, **định dạng có cấu trúc (JSON/Schema/Tool-calling)**, **tuân thủ chỉ dẫn (Instruction Following)**, **điều chỉnh giọng điệu/an toàn**, và thích nghi miền hẹp với dữ liệu nhỏ đến trung bình — đồng thời đóng vai trò như một **bộ điều chuẩn (regularizer)** tự nhiên giúp chống *quên thảm khốc (catastrophic forgetting)* năng lực tổng quát của mô hình gốc.
   - **Điểm yếu của LoRA:** Khi cần **nạp lượng lớn tri thức sự kiện hoàn toàn mới (new factual knowledge)**, học một **ngôn ngữ mới ít xuất hiện trong tiền huấn luyện**, hoặc chạy **tiếp tục tiền huấn luyện (Continued Pre-Training)** trên hàng chục tỷ token, ràng buộc hạng thấp tạo ra nút cổ chai dung lượng rõ rệt so với Full Fine-Tuning (hoặc phải nâng hạng $r$ lên $64\text{–}256$ kèm rsLoRA/DoRA, hoặc kết hợp huấn luyện thêm tầng Embedding và LM Head).

3. **Tích hợp sâu với Chuỗi Căn chỉnh Hậu huấn luyện (RLHF / DPO / GRPO):**
   Năm 2026, LoRA không chỉ dùng cho Tinh chỉnh Giám sát (SFT) mà còn là xương sống cho toàn bộ chuỗi **Post-Training Alignment**:
   - **DPO / SimPO / ORPO + LoRA:** Cho phép căn chỉnh ưu tiên người dùng mà không cần nạp thêm bản sao thứ hai của **mô hình tham chiếu (Reference Model $\pi_{\text{ref}}$)** vào VRAM! Khi tính tỷ số log-xác suất $\log \frac{\pi_\theta(y|x)}{\pi_{\text{ref}}(y|x)}$, hệ thống chỉ việc **tắt tạm thời nhánh LoRA** (`disable_adapter()`) trên cùng một bản trọng số $W_0$ duy nhất để suy luận $\pi_{\text{ref}}$, cắt giảm thêm 50% VRAM so với DPO toàn phần.
   - **RLVR / GRPO + LoRA cho Mô hình Suy luận (Reasoning LLMs):** Trong huấn luyện tăng cường dựa trên phần thưởng kiểm chứng được (như toán học, sinh mã nguồn theo mô thức DeepSeek-R1), LoRA cho phép cập nhật chính sách nhanh (fast policy rollout + weight sync sang động cơ suy luận vLLM/SGLang) chỉ bằng cách đồng bộ vài chục megabyte trọng số adapter qua mạng thay vì hàng trăm gigabyte trọng số đầy đủ.
:::
