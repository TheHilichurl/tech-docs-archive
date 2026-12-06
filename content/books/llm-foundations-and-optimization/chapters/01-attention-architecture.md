# Chương 1: Kiến trúc Transformer và Cơ chế Tự chú ý (Attention Is All You Need — Phần 1)

:::note Xuất xứ Học thuật & Đóng góp của Nhóm tác giả
**Bài báo gốc:** *Attention Is All You Need* — Ashish Vaswani\*, Noam Shazeer\*, Niki Parmar\*, Jakob Uszkoreit\*, Llion Jones\*, Aidan N. Gomez\*†, Łukasz Kaiser\*, Illia Polosukhin\*‡ (Google Brain, Google Research & University of Toronto). Công bố tại *31st Conference on Neural Information Processing Systems (NIPS 2017)*, Long Beach, CA, USA (`arXiv:1706.03762v7`).

*(\*) Đóng góp ngang nhau, thứ tự liệt kê ngẫu nhiên: Jakob đề xuất thay thế RNN bằng cơ chế tự chú ý (self-attention) và khởi xướng nỗ lực đánh giá ý tưởng này; Ashish cùng Illia thiết kế và triển khai những mô hình Transformer đầu tiên; Noam đề xuất Scaled Dot-Product Attention, Multi-Head Attention và biểu diễn vị trí không tham số; Niki thiết kế, tinh chỉnh và đánh giá vô số biến thể mô hình trong codebase gốc và `tensor2tensor`; Llion thử nghiệm các biến thể mới, phụ trách codebase khởi đầu, suy luận hiệu quả và trực quan hóa; Łukasz và Aidan thiết kế và xây dựng `tensor2tensor`, thay thế codebase ban đầu và tăng tốc vượt bậc toàn bộ tiến trình nghiên cứu.*
:::

## Tóm tắt (Abstract)

Các mô hình chuyển đổi chuỗi (sequence transduction models) giữ vị thế thống trị hiện nay đều dựa trên những mạng nơ-ron hồi quy (recurrent neural networks — RNN) hoặc mạng nơ-ron tích chập (convolutional neural networks — CNN) phức tạp, bao gồm một bộ mã hóa (encoder) và một bộ giải mã (decoder). Những mô hình đạt hiệu năng cao nhất cũng kết nối bộ mã hóa và bộ giải mã thông qua một cơ chế chú ý (attention mechanism). Chúng tôi đề xuất một kiến trúc mạng mới giản dị — **Transformer** — dựa hoàn toàn trên các cơ chế chú ý, loại bỏ triệt để cả phép hồi quy lẫn phép tích chập.

Các thực nghiệm trên hai tác vụ dịch máy cho thấy những mô hình này vượt trội về chất lượng trong khi có khả năng song song hóa cao hơn nhiều và đòi hỏi thời gian huấn luyện ít hơn đáng kể. Mô hình của chúng tôi đạt **28,4 BLEU** trên tác vụ dịch Anh–Đức của bộ chuẩn WMT 2014, vượt qua những kết quả tốt nhất hiện có — bao gồm cả các tổ hợp mô hình (ensembles) — hơn 2 điểm BLEU. Trên tác vụ dịch Anh–Pháp của WMT 2014, mô hình của chúng tôi thiết lập kỷ lục mới (state-of-the-art) cho một mô hình đơn lẻ với **41,8 BLEU** sau khi huấn luyện trong 3,5 ngày trên tám GPU, chỉ tiêu tốn một phần nhỏ chi phí huấn luyện so với các mô hình hàng đầu trong y văn. Chúng tôi cũng chứng minh Transformer tổng quát hóa rất tốt sang các tác vụ khác thông qua việc áp dụng thành công vào bài toán phân tích cú pháp thành phần tiếng Anh (English constituency parsing) trong cả hai chế độ dữ liệu huấn luyện lớn và dữ liệu hạn chế.

## 1. Giới thiệu (Introduction)

Các mạng nơ-ron hồi quy, đặc biệt là mạng bộ nhớ dài–ngắn hạn (**Long Short-Term Memory — LSTM**, Hochreiter & Schmidhuber, 1997) và mạng nơ-ron hồi quy có cổng (**Gated Recurrent Neural Networks — GRU**, Chung et al., 2014), đã khẳng định vững chắc vị thế là những phương pháp dẫn đầu trong mô hình hóa chuỗi và các bài toán chuyển đổi chuỗi như mô hình hóa ngôn ngữ (language modeling) và dịch máy (machine translation). Rất nhiều nỗ lực nghiên cứu kể từ đó đã tiếp tục đẩy xa giới hạn của các mô hình ngôn ngữ hồi quy và các kiến trúc mã hóa–giải mã (encoder–decoder).

Các mô hình hồi quy thường phân rã phép tính dọc theo các vị trí ký hiệu của chuỗi đầu vào và đầu ra. Bằng cách căn chỉnh từng vị trí tương ứng với từng bước thời gian tính toán, chúng sinh ra một chuỗi các trạng thái ẩn $h_t$ như một hàm của trạng thái ẩn trước đó $h_{t-1}$ và đầu vào tại vị trí $t$. Bản chất tuần tự cố hữu này ngăn cản việc song song hóa bên trong từng mẫu huấn luyện — một điểm nghẽn trở nên đặc biệt nghiêm trọng khi độ dài chuỗi tăng lên, bởi giới hạn bộ nhớ không cho phép gom lô (batching) nhiều mẫu cùng lúc. Các công trình gần đây đã đạt được những cải thiện đáng kể về hiệu quả tính toán thông qua các thủ thuật phân rã ma trận (factorization tricks) và tính toán có điều kiện (conditional computation), đồng thời nâng cao hiệu năng mô hình ở hướng thứ hai. Dẫu vậy, ràng buộc nền tảng về tính toán tuần tự vẫn còn nguyên vẹn.

Các cơ chế chú ý (attention mechanisms) đã trở thành một bộ phận không thể thiếu của những mô hình chuyển đổi và mô hình hóa chuỗi mạnh mẽ trên nhiều tác vụ, cho phép mô hình hóa các quan hệ phụ thuộc mà không bị chi phối bởi khoảng cách giữa chúng trong chuỗi đầu vào hay đầu ra. Tuy nhiên, ngoại trừ một vài trường hợp hiếm hoi (như Parikh et al., 2016), các cơ chế chú ý ấy hầu như luôn được sử dụng kết hợp với một mạng hồi quy.

Trong công trình này, chúng tôi đề xuất **Transformer** — một kiến trúc mô hình từ bỏ hoàn toàn phép hồi quy và thay vào đó dựa trọn vẹn vào cơ chế chú ý để thiết lập các mối phụ thuộc toàn cục giữa đầu vào và đầu ra. Transformer cho phép mức độ song song hóa cao hơn vượt bậc và có thể đạt tới kỷ lục mới về chất lượng dịch thuật chỉ sau vỏn vẹn **12 giờ huấn luyện trên tám GPU NVIDIA P100**.

## 2. Nền tảng và Công trình Liên quan (Background)

Mục tiêu cắt giảm tính toán tuần tự cũng là nền tảng của các kiến trúc **Extended Neural GPU**, **ByteNet** và **ConvS2S** — tất cả đều sử dụng mạng nơ-ron tích chập (CNN) làm khối xây dựng cơ bản, tính toán song song biểu diễn ẩn cho mọi vị trí đầu vào và đầu ra. Tuy nhiên, trong những mô hình này, số phép toán cần thiết để liên kết tín hiệu từ hai vị trí đầu vào hoặc đầu ra bất kỳ lại tăng lên theo khoảng cách giữa hai vị trí đó: tăng **tuyến tính** đối với ConvS2S và tăng **theo logarit** đối với ByteNet. Điều này khiến việc học các phụ thuộc giữa những vị trí cách xa nhau trở nên khó khăn hơn (Hochreiter et al., 2001). Trong Transformer, số phép toán liên kết hai vị trí bất kỳ được rút gọn xuống chỉ còn **một hằng số** $O(1)$ — tuy phải đánh đổi bằng việc suy giảm độ phân giải hiệu dụng (effective resolution) do phép lấy trung bình các vị trí theo trọng số chú ý, một hệ quả mà chúng tôi khắc phục bằng cơ chế **Chú ý Đa đầu (Multi-Head Attention)** trình bày ở Mục 3.2.

**Tự chú ý (Self-attention)**, đôi khi còn gọi là *chú ý nội tại (intra-attention)*, là cơ chế chú ý liên hệ các vị trí khác nhau trong cùng một chuỗi duy nhất nhằm tính toán biểu diễn cho chính chuỗi đó. Tự chú ý đã được ứng dụng thành công trên nhiều tác vụ bao gồm đọc hiểu (reading comprehension), tóm tắt trừu tượng (abstractive summarization), suy luận ngữ nghĩa (textual entailment) và học biểu diễn câu độc lập với tác vụ.

Các mạng bộ nhớ đầu–cuối (**End-to-end memory networks**, Sukhbaatar et al., 2015) dựa trên cơ chế chú ý lặp lại (recurrent attention) thay vì phép hồi quy căn chỉnh theo chuỗi, và đã chứng minh hiệu quả tốt trên các bài toán hỏi–đáp ngôn ngữ đơn giản và mô hình hóa ngôn ngữ.

Tuy nhiên, theo hiểu biết tốt nhất của chúng tôi, **Transformer là mô hình chuyển đổi chuỗi đầu tiên dựa hoàn toàn vào cơ chế tự chú ý** để tính toán biểu diễn cho cả đầu vào và đầu ra mà không sử dụng bất kỳ mạng hồi quy căn chỉnh theo chuỗi (RNN) hay phép tích chập (CNN) nào. Trong các mục tiếp theo, chúng tôi sẽ trình bày chi tiết kiến trúc Transformer, lý giải động cơ của cơ chế tự chú ý và phân tích các ưu thế của nó so với các mô hình đi trước như Neural GPU, ByteNet và ConvS2S.

## 3. Kiến trúc Mô hình (Model Architecture)

Hầu hết các mô hình chuyển đổi chuỗi nơ-ron có sức cạnh tranh cao đều tuân theo cấu trúc **mã hóa–giải mã (encoder–decoder)**. Trong cấu trúc này, bộ mã hóa ánh xạ một chuỗi biểu diễn ký hiệu đầu vào $(x_1, \dots, x_n)$ thành một chuỗi các biểu diễn liên tục $\mathbf{z} = (z_1, \dots, z_n)$. Từ $\mathbf{z}$, bộ giải mã sinh ra chuỗi ký hiệu đầu ra $(y_1, \dots, y_m)$ từng phần tử một. Tại mỗi bước, mô hình vận hành theo kiểu **tự hồi quy (auto-regressive)**: tiêu thụ các ký hiệu đã được sinh ra trước đó làm đầu vào bổ sung khi dự đoán ký hiệu tiếp theo.

Transformer kế thừa khung kiến trúc tổng thể này bằng cách xếp chồng các tầng tự chú ý và các tầng kết nối đầy đủ theo từng vị trí (point-wise, fully connected layers) cho cả bộ mã hóa và bộ giải mã, lần lượt được thể hiện ở nửa bên trái và nửa bên phải của Hình 1.

![Hình 1: Kiến trúc tổng thể mô hình Transformer (Encoder–Decoder)](./figures/attn-fig-1.webp)

### 3.1. Chồng Bộ mã hóa và Bộ giải mã (Encoder and Decoder Stacks)

**Bộ mã hóa (Encoder):** Bộ mã hóa gồm một chồng gồm $N = 6$ tầng giống hệt nhau. Mỗi tầng chứa hai tầng con (sub-layers). Tầng con thứ nhất là một cơ chế **tự chú ý đa đầu (multi-head self-attention)**, và tầng con thứ hai là một **mạng truyền thẳng kết nối đầy đủ theo từng vị trí (position-wise fully connected feed-forward network)** đơn giản. Chúng tôi đặt một kết nối thặng dư (residual connection) bao quanh mỗi tầng con, nối tiếp bởi phép chuẩn hóa tầng (layer normalization). Nghĩa là, đầu ra của mỗi tầng con có dạng:

$$\text{Output} = \text{LayerNorm}\big(x + \text{Sublayer}(x)\big)$$

trong đó $\text{Sublayer}(x)$ là hàm ánh xạ do chính tầng con đó thực thi. Để hỗ trợ các kết nối thặng dư này cộng trực tiếp được với nhau, mọi tầng con trong mô hình cũng như các tầng nhúng (embedding layers) đều xuất ra các vector có cùng chiều $d_{\text{model}} = 512$.

**Bộ giải mã (Decoder):** Bộ giải mã cũng gồm một chồng $N = 6$ tầng giống hệt nhau. Ngoài hai tầng con tương tự trong mỗi tầng mã hóa, bộ giải mã chèn thêm một **tầng con thứ ba** thực hiện chú ý đa đầu lên đầu ra của chồng bộ mã hóa (encoder–decoder cross-attention). Tương tự bộ mã hóa, chúng tôi áp dụng kết nối thặng dư bao quanh từng tầng con trong cả ba tầng con, theo sau là chuẩn hóa tầng. Chúng tôi cũng hiệu chỉnh tầng con tự chú ý trong bộ giải mã nhằm ngăn các vị trí chú ý tới những vị trí nằm sau nó trong chuỗi. Kỹ thuật **che mặt nạ (masking)** này, kết hợp với việc các vector nhúng đầu ra được dịch phải một vị trí (offset by one position), đảm bảo rằng dự đoán tại vị trí $i$ chỉ có thể phụ thuộc vào các đầu ra đã biết tại những vị trí nhỏ hơn $i$.

:::concept Giải nghĩa Kỹ thuật: Dòng Thặng dư (Residual Stream) và Post-LN vs Pre-LN
Nếu nhìn kiến trúc Transformer theo lăng kính **Dòng Thặng dư (Residual Stream — Elhage et al., 2021)**, toàn bộ chồng $N$ tầng có thể được hình dung như một "kênh truyền thông chung" (communication bus) có chiều $d_{\text{model}}$ chảy thẳng từ tầng nhúng đầu vào tới tầng dự đoán đầu ra. Mỗi tầng con Attention hay FFN thực chất chỉ **đọc** từ dòng thặng dư, thực hiện biến đổi phi tuyến trong không gian con của nó, rồi **cộng** kết quả cập nhật trở lại dòng thặng dư: $x_{l+1} = x_l + \text{Sublayer}(x_l)$.

Tuy nhiên, Transformer gốc năm 2017 đặt `LayerNorm` **bên ngoài** phép cộng thặng dư — gọi là **Post-LN**:

$$x_{l+1} = \text{LayerNorm}\big(x_l + \text{Sublayer}(x_l)\big)$$

Trong Post-LN, gradient truyền ngược qua nhánh đồng nhất (identity skip connection) bị nhân lặp đi lặp lại với ma trận Jacobian của `LayerNorm` ở từng tầng. Tại thời điểm khởi tạo ngẫu nhiên, độ lớn gradient ở các tầng gần đầu ra lớn hơn nhiều so với các tầng gần đầu vào, gây mất ổn định nếu tốc độ học (learning rate) cao ngay từ đầu — đây chính là nguyên nhân sâu xa khiến Vaswani et al. **bắt buộc phải dùng giai đoạn khởi động (warmup)** kéo dài 4.000 bước. Ngược lại, hầu hết các LLM hiện đại chuyển sang **Pre-LN**:

$$x_{l+1} = x_l + \text{Sublayer}\big(\text{LayerNorm}(x_l)\big)$$

Ở Pre-LN, nhánh thặng dư hoàn toàn "sạch" không bị chắn bởi `LayerNorm`, giữ gradient ổn định qua hàng trăm tầng và cho phép huấn luyện các mô hình sâu hàng chục tỷ tham số mà không cần tinh chỉnh warmup quá nhạy cảm (chỉ cần thêm một tầng chuẩn hóa cuối cùng ngay trước lớp chiếu đầu ra).
:::

### 3.2. Cơ chế Chú ý (Attention)

Một hàm chú ý có thể được mô tả như một phép ánh xạ từ một vector **truy vấn (query)** và một tập hợp các cặp **khóa–giá trị (key–value pairs)** sang một vector đầu ra, trong đó truy vấn, các khóa, các giá trị và đầu ra đều là các vector. Đầu ra được tính như một **tổng có trọng số của các giá trị (values)**, trong đó trọng số gán cho mỗi giá trị được xác định bởi một hàm đo độ tương thích (compatibility function) giữa truy vấn và khóa tương ứng.

![Hình 2: Cơ chế Scaled Dot-Product Attention (trái) và Multi-Head Attention (phải)](./figures/attn-fig-2.webp)

#### 3.2.1. Chú ý Tích vô hướng có Tỷ lệ (Scaled Dot-Product Attention)

Chúng tôi gọi cơ chế chú ý đặc thù của mình là **"Scaled Dot-Product Attention"** (Hình 2, bên trái). Đầu vào bao gồm các truy vấn và các khóa có số chiều $d_k$, cùng các giá trị có số chiều $d_v$. Chúng tôi tính tích vô hướng của truy vấn với tất cả các khóa, chia từng kết quả cho $\sqrt{d_k}$, rồi áp dụng hàm softmax để thu được các trọng số phân bổ lên các giá trị.

Trong thực tế, chúng tôi tính hàm chú ý đồng thời trên một tập hợp nhiều truy vấn được gom chung thành ma trận $Q$. Các khóa và giá trị cũng được gom vào các ma trận $K$ và $V$. Ma trận đầu ra được tính theo Phương trình (1):

$$\text{Attention}(Q, K, V) = \text{softmax}\left(\frac{Q K^T}{\sqrt{d_k}}\right) V \tag{1}$$

Hai hàm chú ý phổ biến nhất là **chú ý cộng (additive attention — Bahdanau et al., 2015)** và **chú ý tích vô hướng (dot-product / multiplicative attention)**. Chú ý tích vô hướng giống hệt thuật toán của chúng tôi, chỉ khác ở chỗ không có hệ số chia tỷ lệ $\frac{1}{\sqrt{d_k}}$. Chú ý cộng tính hàm tương thích bằng một mạng truyền thẳng có một tầng ẩn duy nhất. Mặc dù cả hai có độ phức tạp lý thuyết tương đương nhau, chú ý tích vô hướng **nhanh hơn nhiều và tiết kiệm bộ nhớ hơn trong thực tế**, bởi nó có thể được triển khai bằng các thư viện nhân ma trận tối ưu hóa cao (GEMM trên GPU/TPU).

Trong khi với các giá trị $d_k$ nhỏ hai cơ chế cho hiệu năng tương đương, thì khi $d_k$ lớn, chú ý cộng vượt trội hơn chú ý tích vô hướng không chia tỷ lệ (Britz et al., 2017). Chúng tôi nhận định rằng với giá trị $d_k$ lớn, các tích vô hướng tăng mạnh về độ lớn, đẩy hàm softmax rơi vào những vùng bão hòa nơi đạo hàm (gradient) cực kỳ nhỏ. Để hóa giải hiệu ứng này, chúng tôi chia tỷ lệ các tích vô hướng cho $\frac{1}{\sqrt{d_k}}$.

:::concept Giải nghĩa Kỹ thuật: Chứng minh $\text{Var}(q \cdot k) = d_k$ và Sự bão hòa Gradient của Softmax
Giả sử các thành phần của hai vector truy vấn $q = (q_1, \dots, q_{d_k})$ và khóa $k = (k_1, \dots, k_{d_k})$ là các biến ngẫu nhiên độc lập có kỳ vọng bằng $0$ và phương sai bằng $1$:

$$\mathbb{E}[q_i] = \mathbb{E}[k_i] = 0, \qquad \text{Var}(q_i) = \text{Var}(k_i) = 1 \quad \forall i \in \{1, \dots, d_k\}$$

Xét tích vô hướng $s = q \cdot k = \sum_{i=1}^{d_k} q_i k_i$. Nhờ tính độc lập giữa $q_i$ và $k_i$:

$$\mathbb{E}[s] = \sum_{i=1}^{d_k} \mathbb{E}[q_i]\,\mathbb{E}[k_i] = 0$$

$$\text{Var}(q_i k_i) = \mathbb{E}[q_i^2 k_i^2] - (\mathbb{E}[q_i k_i])^2 = \mathbb{E}[q_i^2]\,\mathbb{E}[k_i^2] - 0 = 1 \cdot 1 = 1$$

Do các số hạng $q_i k_i$ độc lập với nhau theo chỉ số $i$, phương sai của tổng bằng tổng các phương sai:

$$\text{Var}(q \cdot k) = \sum_{i=1}^{d_k} \text{Var}(q_i k_i) = d_k \implies \sigma(q \cdot k) = \sqrt{d_k}$$

**Hệ quả đối với Softmax:** Với $d_k = 64$, độ lệch chuẩn là $8$; nếu $d_k = 512$ (không chia đầu), độ lệch chuẩn lên tới $\approx 22{,}6$. Khi các phần tử đầu vào $a_j$ của hàm softmax $p_i = \frac{e^{a_i}}{\sum_j e^{a_j}}$ trải rộng với biên độ lớn như vậy, phần tử cực đại áp đảo hàm mũ khiến vector xác suất $p$ tiến sát về một vector **one-hot** ($p_{i^*} \approx 1$, các $p_j \approx 0$). Khi đó, đạo hàm riêng của softmax:

$$\frac{\partial p_i}{\partial a_j} = p_i(\delta_{ij} - p_j) \longrightarrow 0$$

khiến mạng bị **triệt tiêu đạo hàm (vanishing gradients)** ngay trong quá trình huấn luyện. Khi chia cho $\sqrt{d_k}$, ta khôi phục đúng phương sai đơn vị:

$$\text{Var}\left(\frac{q \cdot k}{\sqrt{d_k}}\right) = \frac{1}{d_k}\,\text{Var}(q \cdot k) = 1$$

Nhờ đó, bất kể chiều đầu chú ý $d_k$ bằng 64, 128 hay 256, phân phối logit trước softmax luôn giữ ở dải động lành mạnh với gradient mượt mà.
:::

#### 3.2.2. Chú ý Đa đầu (Multi-Head Attention)

Thay vì thực hiện một hàm chú ý đơn lẻ với các khóa, giá trị và truy vấn mang đầy đủ $d_{\text{model}}$ chiều, chúng tôi nhận thấy việc chiếu tuyến tính các truy vấn, khóa và giá trị $h$ lần bằng các phép chiếu tuyến tính khác nhau, có thể học được, lần lượt xuống các không gian chiều $d_k$, $d_k$ và $d_v$ mang lại hiệu quả vượt trội. Trên từng phiên bản đã chiếu của truy vấn, khóa và giá trị, chúng tôi chạy song song hàm chú ý để thu được các vector đầu ra $d_v$ chiều. Sau đó, các đầu ra này được nối ghép (concatenated) lại với nhau rồi chiếu tuyến tính thêm một lần nữa để tạo thành giá trị đầu ra cuối cùng, như minh họa ở Hình 2 (bên phải).

**Chú ý đa đầu cho phép mô hình đồng thời chú ý tới thông tin từ nhiều không gian con biểu diễn (representation subspaces) khác nhau tại các vị trí khác nhau.** Nếu chỉ dùng một đầu chú ý duy nhất, thao tác lấy trung bình trọng số sẽ làm triệt tiêu khả năng chuyên biệt hóa này.

$$\text{MultiHead}(Q, K, V) = \text{Concat}(\text{head}_1, \dots, \text{head}_h) W^O$$

$$\text{trong đó} \quad \text{head}_i = \text{Attention}\big(Q W_i^Q, K W_i^K, V W_i^V\big)$$

Các ma trận tham số phép chiếu có kích thước: $W_i^Q \in \mathbb{R}^{d_{\text{model}} \times d_k}$, $W_i^K \in \mathbb{R}^{d_{\text{model}} \times d_k}$, $W_i^V \in \mathbb{R}^{d_{\text{model}} \times d_v}$ và $W^O \in \mathbb{R}^{h d_v \times d_{\text{model}}}$.

Trong công trình này, chúng tôi sử dụng $h = 8$ tầng chú ý song song (tức 8 đầu chú ý — *heads*). Với mỗi đầu, ta chọn $d_k = d_v = d_{\text{model}} / h = 64$. Nhờ giảm số chiều của mỗi đầu theo tỷ lệ $1/h$, tổng chi phí tính toán của Multi-Head Attention xấp xỉ ngang bằng với chi phí của một cơ chế chú ý đơn đầu có kích thước đầy đủ $d_{\text{model}}$.

#### 3.2.3. Các Ứng dụng của Cơ chế Chú ý trong Transformer (Applications of Attention in our Model)

Transformer vận dụng chú ý đa đầu theo ba cách khác nhau:

- **Tầng chú ý mã hóa–giải mã (Encoder–decoder attention):** Các truy vấn $Q$ đến từ tầng giải mã trước đó, trong khi các khóa bộ nhớ $K$ và giá trị bộ nhớ $V$ đến từ đầu ra của chồng bộ mã hóa. Điều này cho phép mọi vị trí trong bộ giải mã đều có thể chú ý tới toàn bộ các vị trí trong chuỗi đầu vào — mô phỏng cơ chế chú ý mã hóa–giải mã kinh điển trong các mô hình sequence-to-sequence (như GNMT, Bahdanau Attention, ConvS2S).
- **Tầng tự chú ý trong bộ mã hóa (Encoder self-attention):** Toàn bộ khóa $K$, giá trị $V$ và truy vấn $Q$ đều xuất phát từ cùng một nguồn — chính là đầu ra của tầng liền trước trong bộ mã hóa. Mọi vị trí trong bộ mã hóa có thể chú ý hai chiều tới tất cả các vị trí ở tầng trước đó.
- **Tầng tự chú ý có mặt nạ trong bộ giải mã (Masked decoder self-attention):** Tương tự, tầng tự chú ý trong bộ giải mã cho phép mỗi vị trí trong bộ giải mã chú ý tới tất cả các vị trí cho đến và bao gồm chính vị trí đó. Chúng tôi cần ngăn chặn luồng thông tin truyền ngược từ tương lai sang trái (leftward information flow) nhằm bảo toàn tính chất tự hồi quy. Điều này được hiện thực hóa ngay bên trong Scaled Dot-Product Attention bằng cách che mặt nạ — tức gán giá trị $-\infty$ cho mọi phần tử trước hàm softmax tương ứng với các kết nối bất hợp lệ (vị trí $j > i$, xem Hình 2), vì $\exp(-\infty) = 0$ sẽ triệt tiêu tuyệt đối trọng số chú ý tới các token tương lai.

### 3.3. Mạng Truyền thẳng theo từng Vị trí (Position-wise Feed-Forward Networks)

Bên cạnh các tầng con chú ý, mỗi tầng trong cả bộ mã hóa và bộ giải mã đều chứa một mạng truyền thẳng kết nối đầy đủ (FFN), được áp dụng độc lập và đồng nhất lên từng vị trí (position-wise). Mạng này bao gồm hai phép biến đổi tuyến tính với một hàm kích hoạt ReLU kẹp ở giữa:

$$\text{FFN}(x) = \max(0, x W_1 + b_1) W_2 + b_2 \tag{2}$$

Mặc dù các phép biến đổi tuyến tính được chia sẻ giống hệt nhau trên mọi vị trí trong chuỗi, chúng sử dụng các bộ tham số khác nhau giữa các tầng. Một cách diễn giải khác hoàn toàn tương đương là xem FFN như **hai tầng tích chập một chiều có kích thước nhân (kernel size) bằng 1**. Chiều đầu vào và đầu ra của FFN là $d_{\text{model}} = 512$, còn chiều tầng ẩn bên trong mở rộng gấp bốn lần lên $d_{ff} = 2048$.

### 3.4. Tầng Nhúng và Softmax (Embeddings and Softmax)

Tương tự các mô hình chuyển đổi chuỗi khác, chúng tôi sử dụng các tầng nhúng học được (learned embeddings) để biến đổi các token đầu vào và token đầu ra thành các vector có chiều $d_{\text{model}}$. Chúng tôi cũng dùng phép biến đổi tuyến tính học được quen thuộc cùng hàm softmax để chuyển đổi đầu ra của bộ giải mã thành phân phối xác suất dự đoán token tiếp theo.

Trong mô hình của chúng tôi, chúng tôi **chia sẻ cùng một ma trận trọng số** (weight tying) giữa cả hai tầng nhúng (đầu vào, đầu ra) và phép biến đổi tuyến tính ngay trước hàm softmax, tương tự đề xuất của Press & Wolf (2016). Trong các tầng nhúng, chúng tôi nhân các trọng số đó với $\sqrt{d_{\text{model}}}$. *(Thao tác nhân hệ số $\sqrt{d_{\text{model}}}$ này đảm bảo biên độ của vector nhúng từ đủ lớn để không bị lấn át khi cộng trực tiếp với vector mã hóa vị trí vốn có biên độ nằm trong $[-1, 1]$.)*

### 3.5. Mã hóa Vị trí (Positional Encoding)

Bởi mô hình Transformer hoàn toàn không chứa phép hồi quy hay phép tích chập, nên để mô hình tận dụng được thứ tự của chuỗi, chúng ta buộc phải tiêm vào thông tin về vị trí tương đối hoặc tuyệt đối của các token trong chuỗi. Nhằm mục đích này, chúng tôi cộng thêm các vector **"mã hóa vị trí" (positional encodings)** vào các vector nhúng đầu vào ngay tại đáy của chồng bộ mã hóa và chồng bộ giải mã. Các vector mã hóa vị trí có cùng số chiều $d_{\text{model}}$ với các vector nhúng để hai vector có thể cộng trực tiếp với nhau. Có nhiều cách chọn mã hóa vị trí — cả dạng học được lẫn dạng cố định.

Trong công trình này, chúng tôi sử dụng các hàm sin và cos ở những tần số khác nhau:

$$PE_{(pos, 2i)} = \sin\left(\frac{pos}{10000^{2i / d_{\text{model}}}}\right)$$

$$PE_{(pos, 2i+1)} = \cos\left(\frac{pos}{10000^{2i / d_{\text{model}}}}\right)$$

trong đó $pos$ là chỉ số vị trí của token trong chuỗi và $i \in \{0, 1, \dots, d_{\text{model}}/2 - 1\}$ là chỉ số cặp chiều. Nói cách khác, mỗi chiều của mã hóa vị trí tương ứng với một sóng hình sin. Các bước sóng tạo thành một cấp số nhân tăng dần từ $2\pi$ đến $10000 \cdot 2\pi$. Chúng tôi lựa chọn hàm này dựa trên giả thuyết rằng nó giúp mô hình dễ dàng học cách chú ý theo **vị trí tương đối**, bởi với bất kỳ độ dịch cố định $k$ nào, $PE_{pos + k}$ đều có thể được biểu diễn như một **hàm tuyến tính** của $PE_{pos}$.

Chúng tôi cũng đã thử nghiệm thay thế bằng các vector nhúng vị trí học được (learned positional embeddings) và nhận thấy hai phiên bản cho kết quả gần như giống hệt nhau (xem Bảng 3, hàng E ở Chương 2). Chúng tôi chọn phiên bản hàm sin/cos vì nó có tiềm năng giúp mô hình **ngoại suy (extrapolate)** sang các độ dài chuỗi dài hơn những độ dài từng gặp trong quá trình huấn luyện.

:::concept Giải nghĩa Kỹ thuật: Phân tích Hình học của Sinusoidal Positional Encoding
Đặt tần số góc của cặp chiều thứ $i$ là $\omega_i = 10000^{-2i / d_{\text{model}}}$. Xét cặp tọa độ thứ $i$ tại vị trí $pos + k$. Áp dụng các đồng nhất thức lượng giác cộng góc cho $\sin$ và $\cos$:

$$\sin\big((pos + k)\omega_i\big) = \cos(k\omega_i)\sin(pos\,\omega_i) + \sin(k\omega_i)\cos(pos\,\omega_i)$$

$$\cos\big((pos + k)\omega_i\big) = -\sin(k\omega_i)\sin(pos\,\omega_i) + \cos(k\omega_i)\cos(pos\,\omega_i)$$

Viết dưới dạng ma trận khối $2 \times 2$:

$$\begin{pmatrix} PE_{(pos+k, 2i)} \\ PE_{(pos+k, 2i+1)} \end{pmatrix} = \underbrace{\begin{pmatrix} \cos(k\omega_i) & \sin(k\omega_i) \\ -\sin(k\omega_i) & \cos(k\omega_i) \end{pmatrix}}_{M_i(k)} \begin{pmatrix} PE_{(pos, 2i)} \\ PE_{(pos, 2i+1)} \end{pmatrix}$$

Đây là một **ma trận quay trực giao 2D (orthogonal rotation matrix)** chỉ phụ thuộc vào độ lệch tương đối $k$ và hoàn toàn độc lập với vị trí tuyệt đối $pos$! Ghép tất cả $d_{\text{model}}/2$ cặp chiều lại, tồn tại một ma trận quay khối đường chéo $M(k) \in \mathbb{R}^{d_{\text{model}} \times d_{\text{model}}}$ sao cho $PE_{pos+k} = M(k)\,PE_{pos}$ với mọi $pos$.

Hơn thế nữa, tích vô hướng trực tiếp giữa hai mã hóa vị trí có tính chất đối xứng và chỉ phụ thuộc vào khoảng cách $|k|$:

$$PE_{pos}^T PE_{pos+k} = \sum_{i=0}^{d_{\text{model}}/2 - 1} \cos(k\omega_i)$$

Tuy nhiên, hạn chế cố hữu của mã hóa vị trí dạng cộng ($x = E + PE$) là khi đi qua các ma trận chiếu học được $W^Q$ và $W^K$, phép nhân $(E_m + PE_m) W^Q (W^K)^T (E_n + PE_n)^T$ làm trộn lẫn số hạng chéo giữa ngữ nghĩa và vị trí tuyệt đối, đồng thời làm mờ đi cấu trúc quay trực giao thuần khiết sau nhiều tầng phi tuyến — chính hạn chế này đã thúc đẩy sự ra đời của **RoPE** trong các LLM hiện đại.
:::

## 4. Tại sao lại là Tự chú ý? (Why Self-Attention)

Trong mục này, chúng tôi so sánh nhiều khía cạnh khác nhau của tầng tự chú ý với các tầng hồi quy (RNN) và tầng tích chập (CNN) vốn thường được dùng để ánh xạ một chuỗi biểu diễn ký hiệu có độ dài biến thiên $(x_1, \dots, x_n)$ sang một chuỗi khác có cùng độ dài $(z_1, \dots, z_n)$, với $x_i, z_i \in \mathbb{R}^d$ — chẳng hạn như một tầng ẩn bên trong bộ mã hóa hoặc bộ giải mã chuyển đổi chuỗi điển hình. Để lý giải việc lựa chọn cơ chế tự chú ý, chúng tôi xem xét ba tiêu chí mong muốn cốt lõi:

1. **Tổng độ phức tạp tính toán trên mỗi tầng (Complexity per layer).**
2. **Mức độ tính toán có thể song song hóa**, được đo bằng **số phép toán tuần tự tối thiểu** bắt buộc phải thực hiện nối tiếp.
3. **Độ dài đường truyền giữa các phụ thuộc tầm xa trong mạng (Maximum path length).** Học các phụ thuộc tầm xa là một thách thức then chốt trong nhiều bài toán chuyển đổi chuỗi. Một yếu tố quyết định khả năng học các phụ thuộc đó là độ dài quãng đường mà tín hiệu lan truyền xuôi (forward) và lan truyền ngược (backward) phải đi qua trong mạng. Đường truyền giữa hai vị trí bất kỳ trong chuỗi đầu vào và đầu ra càng ngắn, mạng càng dễ học phụ thuộc tầm xa (Hochreiter et al., 2001). Vì thế, chúng tôi so sánh độ dài đường truyền tối đa giữa hai vị trí bất kỳ trên các loại tầng khác nhau.

| Loại tầng (Layer Type) | Độ phức tạp mỗi tầng (Complexity per Layer) | Phép toán tuần tự (Sequential Operations) | Độ dài đường truyền tối đa (Maximum Path Length) |
| :--- | :---: | :---: | :---: |
| **Self-Attention** | $O(n^2 \cdot d)$ | $O(1)$ | $O(1)$ |
| **Recurrent (RNN)** | $O(n \cdot d^2)$ | $O(n)$ | $O(n)$ |
| **Convolutional (CNN)** | $O(k \cdot n \cdot d^2)$ | $O(1)$ | $O(\log_k(n))$ |
| **Self-Attention (giới hạn lân cận $r$)** | $O(r \cdot n \cdot d)$ | $O(1)$ | $O(n / r)$ |

*Bảng 1: Độ dài đường truyền tối đa, độ phức tạp mỗi tầng và số phép toán tuần tự tối thiểu của các loại tầng khác nhau. $n$ là độ dài chuỗi, $d$ là số chiều biểu diễn, $k$ là kích thước nhân tích chập và $r$ là kích thước cửa sổ lân cận trong tự chú ý có giới hạn.*

Như ghi nhận trong Bảng 1, một tầng tự chú ý kết nối mọi vị trí chỉ bằng một **hằng số $O(1)$ các phép toán thực thi tuần tự**, trong khi tầng hồi quy đòi hỏi $O(n)$ phép toán tuần tự. Xét về độ phức tạp tính toán, tầng tự chú ý **nhanh hơn tầng hồi quy khi độ dài chuỗi $n$ nhỏ hơn số chiều biểu diễn $d$** ($n < d$) — điều hầu như luôn đúng đối với các câu trong bài toán dịch máy hiện đại sử dụng biểu diễn tách từ phụ như *word-piece* hay *byte-pair encoding (BPE)*. Để cải thiện hiệu năng tính toán cho các tác vụ có chuỗi rất dài, tự chú ý có thể được giới hạn chỉ xem xét một vùng lân cận kích thước $r$ xung quanh vị trí đầu ra tương ứng; đánh đổi lại, độ dài đường truyền tối đa sẽ tăng lên $O(n/r)$. Chúng tôi dự kiến sẽ tiếp tục khảo sát hướng tiếp cận này trong các nghiên cứu tương lai.

Một tầng tích chập đơn lẻ với độ rộng nhân $k < n$ không thể kết nối mọi cặp vị trí đầu vào và đầu ra. Để làm được điều đó cần xếp chồng $O(n/k)$ tầng tích chập trong trường hợp nhân liền kề (contiguous kernels), hoặc $O(\log_k(n))$ tầng trong trường hợp tích chập giãn nở (dilated convolutions — như ByteNet), khiến đường truyền dài nhất giữa hai vị trí bất kỳ tăng lên. Nhìn chung, các tầng tích chập đắt đỏ hơn các tầng hồi quy theo hệ số $k$. Dẫu vậy, **tích chập tách biệt theo chiều sâu (depthwise separable convolutions — Chollet, 2016)** cắt giảm đáng kể độ phức tạp xuống còn $O(k \cdot n \cdot d + n \cdot d^2)$. Thậm chí ngay cả khi đặt $k = n$, độ phức tạp của một tầng tích chập tách biệt cũng chỉ bằng tổ hợp của một tầng tự chú ý và một tầng truyền thẳng theo vị trí (point-wise FFN) — chính là kiến trúc mà chúng tôi sử dụng trong mô hình của mình.

Như một lợi ích cộng thêm đầy giá trị, **tự chú ý có thể tạo ra các mô hình có khả năng diễn giải cao hơn (more interpretable)**. Chúng tôi khảo sát các phân phối chú ý từ mô hình của mình và trình bày minh họa chi tiết ở phần Phụ lục (xem Chương 2). Không chỉ mỗi đầu chú ý riêng lẻ học cách thực hiện một nhiệm vụ khác nhau một cách rõ rệt, nhiều đầu còn bộc lộ hành vi gắn kết trực tiếp với cấu trúc cú pháp và ngữ nghĩa của câu.

---

:::modern2026 Kiến trúc Transformer 2017 vs Các Mô hình Ngôn ngữ Lớn (LLM) năm 2026 | status=evolved
Trải qua gần một thập kỷ kể từ bài báo kinh điển của Vaswani et al. (2017), khung xương cốt lõi *Scaled Dot-Product Self-Attention + Residual Stream + FFN* vẫn là nền móng bất biến của mọi LLM hàng đầu (GPT, Claude, Gemini, Llama, Qwen, DeepSeek). Tuy nhiên, **từng khối linh kiện cụ thể bên trong kiến trúc năm 2017 đã tiến hóa sâu sắc** vào năm 2026 để mở rộng lên hàng trăm tỷ tham số và ngữ cảnh hàng triệu token:

- **Từ Encoder–Decoder sang Decoder-only (Causal LM):** Thay vì tách riêng chồng mã hóa hai chiều và chồng giải mã chéo như bài toán dịch máy năm 2017, gần như toàn bộ LLM đa dụng năm 2026 sử dụng kiến trúc **Decoder-only** thuần túy với mặt nạ nhân quả. Kiến trúc đồng nhất này tối ưu hóa tối đa tỷ lệ tận dụng tham số, hỗ trợ học trong ngữ cảnh (in-context learning) tự nhiên và tương thích trực tiếp với suy luận tuần tự kết hợp bộ nhớ đệm KV-Cache.
- **Từ Post-LN (`LayerNorm`) sang Pre-LN với `RMSNorm`:** Mọi LLM hiện đại đặt chuẩn hóa **trước** tầng con (Pre-LN) để bảo vệ dòng gradient sạch qua hàng chục đến hơn một trăm tầng, đồng thời thay `LayerNorm` bằng **RMSNorm** (Root Mean Square Normalization — bỏ bước trừ trung bình $\mu$ và bỏ tham số bias), giảm ~15–30% chi phí băng thông bộ nhớ cho tầng chuẩn hóa mà giữ nguyên chất lượng. Nhiều mô hình lớn và đa phương thức (như Gemma-2/3, Qwen3) còn bổ sung **QK-Norm** (chuẩn hóa riêng $Q$ và $K$ trước tích vô hướng) để triệt tiêu hoàn toàn hiện tượng bùng nổ entropy chú ý (attention logit explosion) khi mở rộng quy mô.
- **Từ Sinusoidal PE sang `RoPE` (Rotary Position Embedding) và Mở rộng Ngữ cảnh (`YaRN`):** Thay vì cộng trực tiếp vector sin/cos vào embedding ở tầng đáy, **RoPE** (Su et al., 2021) quay trực tiếp các cặp chiều của vector $Q$ và $K$ bằng góc $m\theta_i$ và $n\theta_i$ ngay tại **mỗi tầng chú ý**. Nhờ đó, tích vô hướng $q_m^T k_n$ trở thành hàm chính xác của khoảng cách tương đối $m - n$ mà không pha tạp vị trí tuyệt đối vào biểu diễn nội dung. Kết hợp với các kỹ thuật điều chỉnh tần số cơ sở (như tăng base $\theta$ từ $10{,}000$ lên $500{,}000$–$10{,}000{,}000$, **NTK-aware scaling**, và **YaRN**), cửa sổ ngữ cảnh đã vươn từ vài trăm token năm 2017 lên **128K–2M+ token** năm 2026.
- **Từ ReLU FFN sang `SwiGLU`:** Tầng truyền thẳng 2 ma trận với ReLU ($\max(0, xW_1)W_2$) đã được thay thế rộng rãi bằng **SwiGLU** (Shazeer, 2020 — đồng tác giả của chính bài báo Transformer!): $\text{SwiGLU}(x) = (\text{SiLU}(x W_{\text{gate}}) \odot x W_{\text{up}}) W_{\text{down}}$, với chiều ẩn $d_{ff} \approx \frac{8}{3} d_{\text{model}}$ để giữ nguyên tổng số tham số nhưng cải thiện ổn định perplexity và tốc độ hội tụ.
- **Tiến hóa nén KV-Cache: `MHA` $\to$ `MQA` $\to$ `GQA` $\to$ `MLA`:** Trong MHA gốc (2017), mỗi đầu $Q$ sở hữu riêng một cặp đầu $K, V$, khiến dung lượng KV-Cache phình to khủng khiếp ở ngữ cảnh dài. Quá trình tối ưu băng thông bộ nhớ HBM đã trải qua các thế hệ:
  1. **MQA (Multi-Query Attention — Shazeer, 2019):** Toàn bộ các đầu $Q$ dùng chung duy nhất 1 đầu $K$ và 1 đầu $V$ (nén cực mạnh nhưng dễ giảm nhẹ chất lượng).
  2. **GQA (Grouped-Query Attention — Ainslie et al., 2023):** Chuẩn công nghiệp trong Llama-3, Qwen, Mistral — chia các đầu $Q$ thành $g$ nhóm, mỗi nhóm dùng chung một đầu $K, V$, cân bằng hoàn hảo giữa chất lượng gần bằng MHA và tốc độ gần bằng MQA.
  3. **MLA (Multi-head Latent Attention — DeepSeek-V2/V3/R1):** Đột phá năm 2024–2026 nén đồng thời $K$ và $V$ xuống một vector tiềm ẩn hạng thấp (low-rank latent vector) $c_t^{KV}$ kích thước cực nhỏ (kết hợp tách riêng một nhánh vector RoPE nhỏ — *Decoupled RoPE*). Nhờ phép hấp thụ ma trận (matrix absorption) lúc suy luận, chỉ cần lưu $c_t^{KV}$ vào bộ nhớ đệm, cắt giảm **>90% dung lượng KV-Cache** so với MHA trong khi chất lượng thậm chí còn vượt trội MHA chuẩn.
- **FlashAttention-1 / 2 / 3 (IO-Aware Exact Attention):** Về lý thuyết, ma trận chú ý $Q K^T$ tốn độ phức tạp bộ nhớ $O(N^2)$ khiến chuỗi dài hàng trăm nghìn token lập tức tràn VRAM nếu triển khai theo đúng công thức (1) nguyên bản. **FlashAttention** (Dao et al., 2022–2024) giải quyết bài toán này ở tầng phần cứng GPU mà **không hề xấp xỉ kết quả toán học**: chia $Q, K, V$ thành các khối nhỏ (tiling) nạp trực tiếp vào bộ nhớ **SRAM** siêu nhanh trên chip, dùng thuật toán **Online Softmax** (cập nhật dần giá trị cực đại cục bộ $m$ và mẫu số chuẩn hóa $\ell$) để tính tích lũy đầu ra mà không bao giờ ghi ma trận $N \times N$ khổng lồ xuống HBM. Kết quả là bộ nhớ giảm ngoạn mục từ $O(N^2)$ xuống **$O(N)$** và tốc độ tăng 2–4 lần; đến **FlashAttention-3**, kernel còn khai thác triệt để bất đồng bộ hóa phần cứng TMA/WGMMA và tính toán `FP8` trên kiến trúc GPU Hopper/Blackwell.
:::
