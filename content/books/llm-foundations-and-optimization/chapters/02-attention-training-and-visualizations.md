# Chương 2: Huấn luyện, Thực nghiệm và Trực quan hóa Transformer (Attention Is All You Need — Phần 2)

Chương này tiếp tục dịch và giải phẫu trọn vẹn nửa sau của bài báo *Attention Is All You Need* (Vaswani et al., 2017): từ quy trình huấn luyện trên cụm 8 GPU P100, lịch trình điều chỉnh tốc độ học đặc trưng, các kỹ thuật điều chuẩn, toàn bộ hệ thống bảng thực nghiệm dịch máy — khảo sát loại bỏ (ablation study) — phân tích cú pháp, cho tới phần Phụ lục trực quan hóa cách các đầu tự chú ý âm thầm hình thành cấu trúc ngôn ngữ học.

## 5. Huấn luyện (Training)

Mục này trình bày chế độ huấn luyện chi tiết cho các mô hình Transformer của chúng tôi.

### 5.1. Dữ liệu Huấn luyện và Gom lô (Training Data and Batching)

Chúng tôi huấn luyện mô hình trên bộ dữ liệu chuẩn **WMT 2014 Anh–Đức (English–German)** gồm khoảng **4,5 triệu cặp câu**. Các câu được mã hóa bằng kỹ thuật **Byte-Pair Encoding (BPE)** (Sennrich et al., 2015), tạo thành một bộ từ vựng dùng chung giữa ngôn ngữ nguồn và đích có kích thước khoảng **37.000 token**.

Đối với cặp **Anh–Pháp (English–French)**, chúng tôi sử dụng bộ dữ liệu **WMT 2014 Anh–Pháp** lớn hơn đáng kể gồm **36 triệu câu**, và tách token theo bộ từ vựng **word-piece gồm 32.000 đơn vị** (Wu et al., 2016).

Các cặp câu được gom lô (batched) theo độ dài chuỗi xấp xỉ nhau nhằm tối thiểu hóa lượng đệm (`<pad>`) dư thừa. Mỗi lô huấn luyện (training batch) chứa một tập hợp các cặp câu có tổng cộng xấp xỉ **25.000 token nguồn** và **25.000 token đích**.

### 5.2. Phần cứng và Lịch trình Huấn luyện (Hardware and Schedule)

Chúng tôi huấn luyện toàn bộ các mô hình trên **một máy chủ duy nhất trang bị 8 GPU NVIDIA P100**.

- Với các **mô hình cơ bản (base models)** sử dụng bộ siêu tham số mô tả xuyên suốt bài báo ($N = 6$, $d_{\text{model}} = 512$, $d_{ff} = 2048$, $h = 8$), mỗi bước huấn luyện mất khoảng **0,4 giây**. Chúng tôi huấn luyện mô hình cơ bản trong tổng cộng **100.000 bước**, tương đương vỏn vẹn **12 giờ**.
- Với các **mô hình lớn (big models)** (cấu hình ở dòng cuối Bảng 3: $N = 6$, $d_{\text{model}} = 1024$, $d_{ff} = 4096$, $h = 16$), thời gian mỗi bước là **1,0 giây**. Các mô hình lớn được huấn luyện trong **300.000 bước**, tương đương **3,5 ngày**.

### 5.3. Bộ tối ưu hóa (Optimizer)

Chúng tôi sử dụng bộ tối ưu hóa **Adam** (Kingma & Ba, 2015) với các siêu tham số $\beta_1 = 0{,}9$, $\beta_2 = 0{,}98$ và $\epsilon = 10^{-9}$. Chúng tôi biến thiên tốc độ học (learning rate) xuyên suốt quá trình huấn luyện theo công thức Phương trình (3):

$$\text{lrate} = d_{\text{model}}^{-0.5} \cdot \min\left(\text{step\_num}^{-0.5},\ \text{step\_num} \cdot \text{warmup\_steps}^{-1.5}\right) \tag{3}$$

Lịch trình này (về sau được cộng đồng gọi là **Noam Learning Rate Schedule**) tương ứng với việc **tăng tuyến tính** tốc độ học trong suốt `warmup_steps` bước đầu tiên, và sau đó **giảm dần tỷ lệ nghịch với căn bậc hai** của chỉ số bước huấn luyện. Chúng tôi sử dụng $\text{warmup\_steps} = 4000$. *(Với mô hình cơ bản $d_{\text{model}} = 512$, tốc độ học đạt đỉnh tại bước 4.000 ở mức $\text{lrate}_{\max} = 512^{-0.5} \cdot 4000^{-0.5} \approx 6{,}99 \times 10^{-4}$ rồi suy giảm mượt theo $1/\sqrt{t}$.)*

### 5.4. Điều chuẩn (Regularization)

Chúng tôi áp dụng các kỹ thuật điều chuẩn trong quá trình huấn luyện *(bản gốc viết "ba loại điều chuẩn" — thực tế triển khai hai nhóm chính dưới đây cùng dropout trên trọng số chú ý khi tinh chỉnh các tác vụ như phân tích cú pháp)*:

- **Dropout trên nhánh Thặng dư (Residual Dropout):** Chúng tôi áp dụng dropout (Srivastava et al., 2014) lên **đầu ra của mỗi tầng con**, ngay trước khi nó được cộng vào đầu vào tầng con đó và đi qua chuẩn hóa tầng (`LayerNorm`). Ngoài ra, chúng tôi cũng áp dụng dropout lên **tổng của các vector nhúng và mã hóa vị trí** ở cả chồng bộ mã hóa lẫn chồng bộ giải mã. Với mô hình cơ bản, tỷ lệ dropout là $P_{\text{drop}} = 0{,}1$.
- **Làm mịn Nhãn (Label Smoothing):** Trong quá trình huấn luyện, chúng tôi áp dụng kỹ thuật làm mịn nhãn với tham số $\epsilon_{ls} = 0{,}1$ (Szegedy et al., 2015). Kỹ thuật này **làm xấu đi chỉ số perplexity**, bởi mô hình học cách trở nên "ít chắc chắn hơn", nhưng lại **cải thiện đáng kể độ chính xác và điểm BLEU**.

:::concept Giải nghĩa Kỹ thuật: Label Smoothing — Chống Tự tin Thái quá và Nghịch lý Perplexity vs BLEU
Trong huấn luyện phân loại tiêu chuẩn bằng Cross-Entropy với nhãn cứng (*one-hot target*) $q(k) = \delta_{k, y}$ (bằng $1$ tại token đúng $y$ và $0$ tại mọi token còn lại trong từ điển kích thước $V$), hàm mất mát yêu cầu $p_\theta(y \mid x) \to 1$, kéo theo chênh lệch logit $z_y - z_{k \neq y} \to +\infty$. Hệ quả là mô hình trở nên **tự tin thái quá (overconfident)**, trọng số phình to dễ quá khớp, và phân phối xác suất đầu ra quá nhọn khiến thuật toán tìm kiếm chùm (**Beam Search**) mất khả năng cân nhắc các phương án dịch thay thế hợp lý.

**Label Smoothing** thay phân phối mục tiêu one-hot bằng phân phối pha trộn giữa nhãn thật và phân phối đều trên toàn bộ từ vựng $V$:

$$q'(k) = (1 - \epsilon_{ls})\,\delta_{k, y} + \frac{\epsilon_{ls}}{V}$$

Với $\epsilon_{ls} = 0{,}1$, thay vì ép xác suất của token đúng tiến tới $1{,}0$, mô hình chỉ cần đạt mục tiêu $0{,}9$ và phân bổ $0{,}1$ xác suất còn lại đều cho các token khác. Điều này giữ hiệu logit $z_y - z_{k \neq y}$ bị chặn trên một cách tự nhiên ở khoảng $\ln\left(\frac{(1-\epsilon_{ls})(V-1)}{\epsilon_{ls}}\right)$ thay vì phân kỳ ra vô cực.

**Tại sao Perplexity xấu đi nhưng BLEU lại tăng?** Perplexity trên tập kiểm thử được tính dựa trên xác suất đúng $p_\theta(y \mid x)$ bằng nhãn cứng: $\text{PPL} = \exp\left(-\frac{1}{N}\sum \ln p_\theta(y_t \mid x)\right)$. Khi mô hình chủ động "chừa lại" $10\%$ khối lượng xác suất thay vì đặt $99{,}9\%$ vào một từ duy nhất, $-\ln p_\theta(y_t)$ tăng lên nên **PPL tăng** (như Bảng 3 hàng D xác nhận: bỏ $\epsilon_{ls}$ từ $0{,}1$ xuống $0{,}0$ giúp PPL giảm từ $4{,}92$ xuống $4{,}67$, nhưng BLEU lại tụt từ $25{,}8$ xuống $25{,}3$!). Bù lại, không gian biểu diễn các lớp được cụm chặt chẽ và hiệu chuẩn (well-calibrated) hơn hẳn, giúp Beam Search chọn được câu dịch tổng thể trôi chảy và chuẩn xác hơn.
:::

## 6. Kết quả Thực nghiệm (Results)

### 6.1. Dịch máy (Machine Translation)

Trên tác vụ dịch **WMT 2014 Anh–Đức**, mô hình Transformer lớn (**Transformer (big)** trong Bảng 2) vượt qua mọi mô hình tốt nhất từng được công bố trước đó — kể cả các hệ thống tổ hợp nhiều mô hình (ensembles) — với cách biệt **hơn 2,0 điểm BLEU**, thiết lập kỷ lục mới **28,4 BLEU**. Cấu hình chi tiết của mô hình này nằm ở dòng cuối Bảng 3. Quá trình huấn luyện chỉ kéo dài **3,5 ngày trên 8 GPU P100**. Thậm chí ngay cả **mô hình cơ bản (base model)** của chúng tôi (27,3 BLEU) cũng vượt qua toàn bộ các mô hình đơn lẻ và tổ hợp mô hình từng công bố trước đó, trong khi chỉ tiêu tốn một phần nhỏ chi phí huấn luyện so với bất kỳ đối thủ cạnh tranh nào.

Trên tác vụ dịch **WMT 2014 Anh–Pháp**, mô hình lớn của chúng tôi vượt qua toàn bộ các mô hình đơn lẻ trước đó với chi phí huấn luyện **chưa bằng 1/4** so với mô hình SOTA tiền nhiệm. Đối với cấu hình **Transformer (big)** huấn luyện trên cặp Anh–Pháp, chúng tôi dùng tỷ lệ dropout $P_{\text{drop}} = 0{,}1$ thay vì $0{,}3$ *(lưu ý học thuật: trong văn bản Mục 6.1 của bản in gốc tác giả ghi con số ban đầu là 41,0 BLEU, còn trong Tóm tắt và Bảng 2 của bản cập nhật `arXiv v7` điểm số cuối cùng đạt **41,8 BLEU** sau khi tối ưu siêu tham số)* .

Đối với các mô hình cơ bản, chúng tôi thu được mô hình đánh giá cuối cùng bằng cách **lấy trung bình trọng số của 5 điểm kiểm tra (checkpoints) cuối cùng**, vốn được lưu cách nhau mỗi 10 phút. Đối với các mô hình lớn, chúng tôi lấy trung bình **20 checkpoints cuối cùng**. Trong pha suy luận, chúng tôi sử dụng **tìm kiếm chùm (beam search)** với kích thước chùm (beam size) bằng **4** và hệ số phạt độ dài (length penalty) $\alpha = 0{,}6$ (Wu et al., 2016). Các siêu tham số này được lựa chọn qua thực nghiệm trên tập phát triển (development set). Chúng tôi đặt độ dài đầu ra tối đa khi suy luận bằng *độ dài đầu vào + 50*, nhưng cho phép dừng sớm ngay khi có thể.

Bảng 2 tổng hợp toàn bộ kết quả và đối chiếu chất lượng dịch cùng chi phí huấn luyện của Transformer với các kiến trúc mô hình khác trong y văn. Chúng tôi ước tính tổng số phép toán dấu phẩy động (FLOPs) dùng để huấn luyện mỗi mô hình bằng cách nhân thời gian huấn luyện, số lượng GPU sử dụng và ước lượng năng lực tính toán dấu phẩy động độ chính xác đơn duy trì thực tế (sustained single-precision TFLOPS) của từng loại GPU: cụ thể là **2,8 TFLOPS** cho K80, **3,7 TFLOPS** cho K40, **6,0 TFLOPS** cho M40 và **9,5 TFLOPS** cho P100.

| Mô hình (Model) | BLEU (EN–DE) | BLEU (EN–FR) | Chi phí huấn luyện FLOPs (EN–DE) | Chi phí huấn luyện FLOPs (EN–FR) |
| :--- | :---: | :---: | :---: | :---: |
| ByteNet [18] | 23,75 | — | — | — |
| Deep-Att + PosUnk [39] | — | 39,2 | — | $1{,}0 \cdot 10^{20}$ |
| GNMT + RL [38] | 24,6 | 39,92 | $2{,}3 \cdot 10^{19}$ | $1{,}4 \cdot 10^{20}$ |
| ConvS2S [9] | 25,16 | 40,46 | $9{,}6 \cdot 10^{18}$ | $1{,}5 \cdot 10^{20}$ |
| MoE [32] | 26,03 | 40,56 | $2{,}0 \cdot 10^{19}$ | $1{,}2 \cdot 10^{20}$ |
| Deep-Att + PosUnk Ensemble [39] | — | 40,4 | — | $8{,}0 \cdot 10^{20}$ |
| GNMT + RL Ensemble [38] | 26,30 | 41,16 | $1{,}8 \cdot 10^{20}$ | $1{,}1 \cdot 10^{21}$ |
| ConvS2S Ensemble [9] | 26,36 | 41,29 | $7{,}7 \cdot 10^{19}$ | $1{,}2 \cdot 10^{21}$ |
| **Transformer (base model)** | **27,3** | **38,1** | **$3{,}3 \cdot 10^{18}$** | — |
| **Transformer (big)** | **28,4** | **41,8** | **$2{,}3 \cdot 10^{19}$** | — |

*Bảng 2: Transformer đạt điểm BLEU vượt trội so với mọi mô hình dẫn đầu trước đó trên bộ kiểm thử `newstest2014` (Anh–Đức và Anh–Pháp) với chi phí huấn luyện chỉ bằng một phần nhỏ.*

:::concept Giải nghĩa Kỹ thuật: Nguyên lý Hoạt động của KV-Cache trong Giải mã Tự hồi quy
Trong pha huấn luyện (Training), toàn bộ chuỗi đích $(y_1, \dots, y_m)$ đã có sẵn nên Transformer tính song song tất cả các vị trí trong một lượt truyền xuôi duy nhất nhờ mặt nạ nhân quả. Ngược lại, trong pha **giải mã tự hồi quy (Autoregressive Decoding)**, mô hình phải sinh lần lượt từng token $y_1, y_2, \dots, y_t$.

Nếu triển khai ngây thơ, tại bước $t$ ta phải chạy lại toàn bộ chuỗi $(y_1, \dots, y_t)$ qua mạng, khiến tổng chi phí sinh một chuỗi dài $N$ bùng nổ lên $O(N^3 \cdot d)$! Tuy nhiên, nhờ mặt nạ nhân quả trong Decoder Self-Attention, biểu diễn ẩn của các token trước đó $1, \dots, t-1$ **không bao giờ thay đổi** khi token mới $y_t$ xuất hiện. Do đó, tại bước $t$, ta chỉ cần tính truy vấn mới $q_t$, khóa mới $k_t$ và giá trị mới $v_t$ cho duy nhất token vừa sinh ra, sau đó **nối ghép (append)** $k_t, v_t$ vào bộ đệm lưu trữ các khóa và giá trị cũ:

$$K_{1:t} = \text{Concat}(K_{1:t-1}, k_t), \qquad V_{1:t} = \text{Concat}(V_{1:t-1}, v_t)$$

$$\text{Attention}_t = \text{softmax}\left(\frac{q_t K_{1:t}^T}{\sqrt{d_k}}\right) V_{1:t}$$

Cơ chế **KV-Cache** này phân tách suy luận Transformer thành hai pha có đặc tính phần cứng đối lập nhau hoàn toàn:
1. **Pha Tiền nạp (Prefill):** Xử lý song song toàn bộ prompt đầu vào cùng lúc — mang bản chất **Compute-bound** (nghẽn ở tốc độ nhân ma trận Tensor Core).
2. **Pha Giải mã (Decode):** Sinh từng token một bằng phép nhân vector–ma trận ($q_t K_{1:t}^T$) và phải đọc lại toàn bộ trọng số mô hình cộng với toàn bộ KV-Cache từ VRAM ở mỗi bước — mang bản chất **Memory-bandwidth-bound** (nghẽn ở băng thông bộ nhớ HBM).

Với một mô hình có $L$ tầng, $n_{kv}$ đầu khóa–giá trị mỗi tầng, chiều đầu $d_k$, độ dài ngữ cảnh $S$ và kích thước mỗi tham số $b$ byte (ví dụ $b = 2$ cho `BF16`), dung lượng KV-Cache cho **một yêu cầu duy nhất** (batch size = 1) là:

$$\text{KV-Cache Bytes} = 2 \times L \times n_{kv} \times d_k \times S \times b$$

Đây chính là lý do sống còn khiến các kiến trúc hiện đại phải phát minh ra **GQA**, **MLA**, **PagedAttention** và **lượng tử hóa KV-Cache** để mở rộng số người dùng đồng thời và chiều dài ngữ cảnh.
:::

### 6.2. Khảo sát Biến thể Mô hình (Model Variations / Ablation Study)

Để đánh giá tầm quan trọng của từng thành phần kiến trúc trong Transformer, chúng tôi biến đổi mô hình cơ bản (base model) theo nhiều hướng khác nhau và đo lường sự thay đổi hiệu năng trên tập phát triển dịch Anh–Đức (`newstest2013`). Trong loạt thí nghiệm này, chúng tôi áp dụng tìm kiếm chùm như mô tả ở mục trước nhưng **không lấy trung bình checkpoint**. Kết quả được tổng hợp đầy đủ trong Bảng 3.

| Biến thể | $N$ | $d_{\text{model}}$ | $d_{ff}$ | $h$ | $d_k$ | $d_v$ | $P_{\text{drop}}$ | $\epsilon_{ls}$ | Bước huấn luyện | PPL (dev) | BLEU (dev) | Tham số ($\times 10^6$) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **base** | 6 | 512 | 2048 | 8 | 64 | 64 | 0,1 | 0,1 | 100K | 4,92 | 25,8 | 65 |
| **(A)** | | | | 1 | 512 | 512 | | | | 5,29 | 24,9 | |
| **(A)** | | | | 4 | 128 | 128 | | | | 5,00 | 25,5 | |
| **(A)** | | | | 16 | 32 | 32 | | | | 4,91 | 25,8 | |
| **(A)** | | | | 32 | 16 | 16 | | | | 5,01 | 25,4 | |
| **(B)** | | | | | 16 | | | | | 5,16 | 25,1 | 58 |
| **(B)** | | | | | 32 | | | | | 5,01 | 25,4 | 60 |
| **(C)** | 2 | | | | | | | | | 6,11 | 23,7 | 36 |
| **(C)** | 4 | | | | | | | | | 5,19 | 25,3 | 50 |
| **(C)** | 8 | | | | | | | | | 4,88 | 25,5 | 80 |
| **(C)** | | 256 | | | 32 | 32 | | | | 5,75 | 24,5 | 28 |
| **(C)** | | 1024 | | | 128 | 128 | | | | 4,66 | 26,0 | 168 |
| **(C)** | | | 1024 | | | | | | | 5,12 | 25,4 | 53 |
| **(C)** | | | 4096 | | | | | | | 4,75 | 26,2 | 90 |
| **(D)** | | | | | | | 0,0 | | | 5,77 | 24,6 | |
| **(D)** | | | | | | | 0,2 | | | 4,95 | 25,5 | |
| **(D)** | | | | | | | | 0,0 | | 4,67 | 25,3 | |
| **(D)** | | | | | | | | 0,2 | | 5,47 | 25,7 | |
| **(E)** | *Nhúng vị trí học được* | — | — | — | — | — | — | — | — | 4,92 | 25,7 | 65 |
| **big** | 6 | 1024 | 4096 | 16 | 64 | 64 | 0,3 | 0,1 | 300K | **4,33** | **26,4** | 213 |

*Bảng 3: Các biến thể của kiến trúc Transformer trên tập phát triển Anh–Đức `newstest2013`. Các ô bỏ trống mang giá trị giống hệt mô hình `base`. Ở biến thể (E), mã hóa vị trí hình sin/cos được thay bằng vector nhúng vị trí học được với toàn bộ siêu tham số giữ nguyên như `base`. Các giá trị perplexity là per-wordpiece theo bộ tách BPE và không nên so sánh trực tiếp với perplexity tính theo từ nguyên vẹn.*

Các phát hiện chính rút ra từ Bảng 3:

- **Nhóm (A) — Số đầu chú ý $h$ (giữ nguyên tổng chi phí tính toán):** Khi thay đổi số lượng đầu chú ý $h$ cùng kích thước khóa/giá trị $d_k, d_v$ sao cho $h \cdot d_k = d_{\text{model}}$ không đổi, chú ý đơn đầu ($h = 1$) kém hơn tới **0,9 BLEU** so với cấu hình tối ưu ($h = 8$ hoặc $h = 16$). Tuy nhiên, khi chia thành quá nhiều đầu ($h = 32$, mỗi đầu chỉ còn 16 chiều), chất lượng lại suy giảm trở lại.
- **Nhóm (B) — Kích thước khóa chú ý $d_k$:** Việc thu nhỏ kích thước khóa $d_k$ (xuống 32 hoặc 16) làm giảm chất lượng mô hình. Điều này gợi ý rằng bài toán xác định độ tương thích giữa truy vấn và khóa không hề tầm thường và một hàm tương thích phức tạp hơn tích vô hướng thuần túy có thể mang lại lợi ích.
- **Nhóm (C) và (D) — Kích thước mô hình và Điều chuẩn:** Đúng như kỳ vọng, các mô hình lớn hơn (tăng $N$, $d_{\text{model}}$, đặc biệt tăng chiều ẩn $d_{ff}$ lên 4096 đạt 26,2 BLEU) đều cho kết quả tốt hơn rõ rệt. Bên cạnh đó, dropout tỏ ra cực kỳ hữu ích trong việc chống quá khớp (tắt dropout $P_{\text{drop}} = 0{,}0$ khiến BLEU sụt mạnh từ 25,8 xuống 24,6 và PPL nhảy lên 5,77). Nhóm (D) cũng khẳng định hiệu ứng của Label Smoothing: $\epsilon_{ls} = 0{,}0$ đạt PPL thấp hơn (4,67) nhưng BLEU kém hơn (25,3) so với $\epsilon_{ls} = 0{,}1$ (PPL 4,92, BLEU 25,8).
- **Nhóm (E) — Mã hóa vị trí học được vs Hàm sin/cos:** Thay thế mã hóa vị trí hình sin bằng nhúng vị trí học được cho kết quả gần như tương đương hoàn toàn (PPL cùng là 4,92; BLEU 25,7 vs 25,8).

### 6.3. Phân tích Cú pháp Thành phần Tiếng Anh (English Constituency Parsing)

Để kiểm chứng xem Transformer có khả năng tổng quát hóa sang các tác vụ ngoài dịch máy hay không, chúng tôi tiến hành thực nghiệm trên bài toán **phân tích cú pháp thành phần tiếng Anh (English constituency parsing)**. Bài toán này đặt ra những thách thức đặc thù: đầu ra phải tuân thủ các ràng buộc cấu trúc cây cực kỳ nghiêm ngặt và có độ dài lớn hơn đáng kể so với câu đầu vào. Hơn nữa, các mô hình sequence-to-sequence dựa trên RNN trước đó đã không thể đạt hiệu năng dẫn đầu trong chế độ dữ liệu nhỏ (Vinyals et al., 2015).

Chúng tôi huấn luyện một mô hình **Transformer 4 tầng** với $d_{\text{model}} = 1024$ trên phần Wall Street Journal (WSJ) thuộc kho ngữ liệu **Penn Treebank** (khoảng **40.000 câu huấn luyện**). Chúng tôi cũng huấn luyện mô hình trong chế độ **bán giám sát (semi-supervised)** bằng cách bổ sung các kho ngữ liệu có độ tin cậy cao và BerkeleyParser với tổng cộng xấp xỉ **17 triệu câu**. Bộ từ vựng gồm **16.000 token** cho chế độ chỉ dùng WSJ và **32.000 token** cho chế độ bán giám sát.

Chúng tôi chỉ thực hiện một số ít thử nghiệm trên tập phát triển (Section 22) để chọn tỷ lệ dropout (cả attention dropout lẫn residual dropout), tốc độ học và kích thước chùm; mọi siêu tham số khác được giữ nguyên từ mô hình dịch Anh–Đức cơ bản. Khi suy luận, chúng tôi nâng độ dài đầu ra tối đa lên *độ dài đầu vào + 300*, dùng kích thước chùm **21** và hệ số phạt độ dài $\alpha = 0{,}3$ cho cả hai chế độ WSJ thuần và bán giám sát.

| Bộ phân tích cú pháp (Parser) | Chế độ Huấn luyện (Training) | WSJ 23 F1 |
| :--- | :--- | :---: |
| Vinyals & Kaiser et al. (2014) [37] | Chỉ WSJ, phân biệt (discriminative) | 88,3 |
| Petrov et al. (2006) — BerkeleyParser [29] | Chỉ WSJ, phân biệt | 90,4 |
| Zhu et al. (2013) [40] | Chỉ WSJ, phân biệt | 90,4 |
| Dyer et al. (2016) — RNNG [8] | Chỉ WSJ, phân biệt | 91,7 |
| **Transformer (4 tầng)** | **Chỉ WSJ, phân biệt** | **91,3** |
| Zhu et al. (2013) [40] | Bán giám sát (semi-supervised) | 91,3 |
| Huang & Harper (2009) [14] | Bán giám sát | 91,3 |
| McClosky et al. (2006) [26] | Bán giám sát | 92,1 |
| Vinyals & Kaiser et al. (2014) [37] | Bán giám sát | 92,1 |
| **Transformer (4 tầng)** | **Bán giám sát** | **92,7** |
| Luong et al. (2015) [23] | Đa tác vụ (multi-task) | 93,0 |
| Dyer et al. (2016) — RNNG [8] | Sinh (generative) | 93,3 |

*Bảng 4: Transformer tổng quát hóa xuất sắc sang bài toán phân tích cú pháp thành phần tiếng Anh (đánh giá chỉ số F1 trên Section 23 của WSJ).*

Kết quả trong Bảng 4 cho thấy dù hầu như không tinh chỉnh chuyên biệt cho tác vụ, mô hình của chúng tôi vẫn đạt hiệu năng đáng kinh ngạc — vượt qua tất cả các mô hình từng công bố trước đó ngoại trừ mạng văn phạm nơ-ron hồi quy **Recurrent Neural Network Grammar (RNNG)** của Dyer et al. (2016). Trái ngược hoàn toàn với các mô hình seq2seq dựa trên RNN (chỉ đạt 88,3 F1), Transformer **vượt qua cả BerkeleyParser (91,3 vs 90,4 F1) ngay cả khi chỉ được huấn luyện trên tập WSJ nhỏ bé gồm 40.000 câu**.

## 7. Kết luận (Conclusion)

Trong công trình này, chúng tôi đã giới thiệu **Transformer** — mô hình chuyển đổi chuỗi đầu tiên dựa hoàn toàn vào cơ chế chú ý, thay thế hoàn toàn các tầng hồi quy vốn phổ biến nhất trong kiến trúc mã hóa–giải mã bằng cơ chế tự chú ý đa đầu (multi-headed self-attention).

Trên các tác vụ dịch máy, Transformer có thể được huấn luyện nhanh hơn đáng kể so với những kiến trúc dựa trên tầng hồi quy hay tầng tích chập. Trên cả hai bộ chuẩn WMT 2014 Anh–Đức và WMT 2014 Anh–Pháp, chúng tôi thiết lập kỷ lục SOTA mới; riêng trên tác vụ Anh–Đức, mô hình đơn tốt nhất của chúng tôi thậm chí đánh bại mọi hệ thống tổ hợp mô hình từng được công bố trước đó.

Chúng tôi vô cùng hào hứng trước tương lai của các mô hình dựa trên chú ý và dự định mở rộng ứng dụng chúng sang nhiều bài toán khác. Chúng tôi đặt mục tiêu mở rộng Transformer sang các bài toán liên quan đến các phương thức đầu vào và đầu ra ngoài văn bản — như **hình ảnh, âm thanh và video** — đồng thời nghiên cứu các cơ chế chú ý cục bộ, có giới hạn (local, restricted attention) để xử lý hiệu quả những đầu vào và đầu ra kích thước lớn. **Làm cho quá trình sinh chuỗi ít tuần tự hơn (making generation less sequential)** cũng là một mục tiêu nghiên cứu trọng tâm khác của chúng tôi. Mã nguồn dùng để huấn luyện và đánh giá mô hình được công bố công khai tại `https://github.com/tensorflow/tensor2tensor`.

*(Lời cảm ơn: Nhóm tác giả bày tỏ sự tri ân tới Nal Kalchbrenner và Stephan Gouws vì những nhận xét, hiệu đính và nguồn cảm hứng sâu sắc.)*

## Phụ lục: Trực quan hóa Cơ chế Chú ý (Attention Visualizations)

Để chứng minh khả năng diễn giải nội tại của cơ chế tự chú ý đa đầu, nhóm tác giả trực quan hóa trọng số chú ý tại **tầng thứ 5 trên 6 của bộ mã hóa** (encoder self-attention) trên các câu tiếng Anh thực tế. Mỗi màu sắc đại diện cho một đầu chú ý (head) khác nhau; độ đậm nhạt của đường nối biểu thị độ lớn trọng số chú ý sau softmax.

### Phụ thuộc tầm xa (Long-Distance Dependencies)

Câu ví dụ: *"It is in this spirit that a majority of American governments have passed new laws since 2009 **making** the registration or voting process **more difficult**."*

![Hình 3: Đầu chú ý theo dõi phụ thuộc tầm xa trong tầng 5 của bộ mã hóa](./figures/attn-fig-3.webp)

Như Hình 3 cho thấy, khi chỉ hiển thị các kết nối chú ý xuất phát từ động từ **`making`**, hàng loạt đầu chú ý khác nhau ở tầng 5 đều đồng loạt hướng thẳng tới các token ở rất xa phía sau là **`more`**, **`difficult`** (và dấu chấm cuối câu) — hoàn thiện chính xác cụm vị ngữ gián đoạn **`making ... more difficult`** bất chấp có tới 5 từ chen giữa (*the registration or voting process*). Điều này chứng tỏ đường truyền độ dài $O(1)$ giúp Transformer bắt trọn các quan hệ cú pháp tầm xa mà không bị suy hao tín hiệu.

### Phân giải Đồng tham chiếu (Anaphora Resolution)

Câu ví dụ: *"The **Law** will never be perfect, but **its** **application** should be just - this is what we are missing, in my opinion."*

![Hình 4: Hai đầu chú ý chuyên biệt hóa cho phân giải đồng tham chiếu (Anaphora Resolution)](./figures/attn-fig-4.webp)

Hình 4 khảo sát hai đầu chú ý (head 5 và head 6) cũng ở tầng 5/6 của bộ mã hóa. Phần trên trình bày toàn bộ bản đồ chú ý của head 5; phần dưới cô lập riêng các liên kết chú ý từ đại từ sở hữu **`its`** trên head 5 và head 6. Trọng số chú ý cực kỳ sắc nét (sharp): **`its`** chiếu gần như toàn bộ khối lượng chú ý ngược về đúng danh từ tiền ngữ **`Law`** và danh từ sở hữu đi kèm **`application`** — tự động giải quyết bài toán phân giải đồng tham chiếu mà không cần bất kỳ nhãn ngữ pháp nào trong dữ liệu huấn luyện.

### Học Cấu trúc Cú pháp Câu (Sentence Structure)

![Hình 5: Các đầu chú ý tự học cấu trúc cú pháp câu](./figures/attn-fig-5.webp)

Hình 5 so sánh hành vi của hai đầu chú ý khác nhau thuộc tầng 5/6 trên cùng một câu. Có thể thấy rõ hai đầu này đã tự tổ chức phân công lao động hoàn toàn tách biệt: mỗi đầu theo dõi các mối quan hệ cấu trúc và ranh giới mệnh đề khác nhau của câu (chẳng hạn liên kết chủ ngữ–động từ hoặc cấu trúc cụm danh từ–mệnh đề phụ), khẳng định trực tiếp giả thuyết của Mục 3.2.2 rằng Multi-Head Attention cho phép mô hình đồng thời khai thác nhiều không gian con cú pháp và ngữ nghĩa riêng biệt.

---

:::modern2026 Tiến hóa Hệ sinh thái Huấn luyện và Suy luận Transformer năm 2026 | status=evolved
Từ cụm **8 GPU NVIDIA P100** huấn luyện mô hình 213 triệu tham số trong 3,5 ngày năm 2017 ($2{,}3 \times 10^{19}$ FLOPs), ngành huấn luyện và triển khai LLM năm 2026 đã tăng quy mô lên hơn **6 bậc độ lớn** ($10^{25}$–$10^{26}$ FLOPs trên hàng chục nghìn GPU H100/B200) với những biến đổi mang tính cách mạng:

- **Định luật Mở rộng Chinchilla (Chinchilla Scaling Laws) và Kỷ nguyên Over-training:** Nghiên cứu *Chinchilla* (Hoffmann et al., 2022) chứng minh rằng để tối ưu ngân sách tính toán huấn luyện (compute-optimal), số lượng token dữ liệu $D$ và số tham số mô hình $N$ phải tăng tỷ lệ thuận với nhau theo quy tắc xấp xỉ $D \approx 20N$ (ví dụ 1,4 nghìn tỷ token cho mô hình 70B). Đến giai đoạn 2024–2026, thực tế thương mại thúc đẩy xu hướng **Inference-Optimal Over-training**: chấp nhận huấn luyện các mô hình nhỏ gọn (7B–32B) trên **15 đến 36 nghìn tỷ token** (như Llama-3, Qwen-2.5/3, Gemma-3) — vượt xa tỷ lệ Chinchilla tới 50–100 lần — để đổi lấy một mô hình nhỏ nhưng cực kỳ thông minh, giảm mạnh chi phí suy luận phục vụ hàng trăm triệu người dùng.
- **Từ `Adam` + Noam Schedule sang `AdamW` + Lịch `Cosine` / `WSD`:** Bộ tối ưu hóa tiêu chuẩn năm 2026 là **`AdamW`** (tách biệt trọng số suy giảm — *decoupled weight decay* — khỏi cập nhật mô-men bậc 1/2 của Adam, với $\beta_1 = 0{,}9, \beta_2 = 0{,}95$). Lịch trình Noam ($1/\sqrt{t}$) vốn hội tụ chậm ở cuối chu kỳ đã được thay thế bằng **Cosine Annealing** và đặc biệt là lịch **WSD (Warmup – Stable – Decay)** (được dùng rộng rãi trong MiniCPM, DeepSeek-V3): giữ tốc độ học phẳng trong suốt pha huấn luyện chính rồi mới hạ dốc nhanh ở pha cuối cùng với dữ liệu chất lượng siêu cao, cho phép mở rộng huấn luyện liên tục (continual pre-training) bất cứ lúc nào mà không phải dự đoán trước tổng số bước.
- **Huấn luyện Độ chính xác Hỗn hợp `BF16` và `FP8` trên H100 / B200:** Thay vì `FP32` thuần như trên P100 năm 2017, toàn bộ quy trình tiền huấn luyện hiện đại chạy ở độ chính xác **`BF16`** (có cùng số bit mũ 8-bit như FP32 nên miễn nhiễm với lỗi tràn số của FP16) và tiến lên **`FP8` (E4M3 / E5M2)** trên nhân Tensor Core thế hệ Hopper (H100/H200) và Blackwell (B200). Đột phá lượng tử hóa theo khối tinh vi (fine-grained tile/block-wise FP8 scaling như trong DeepSeek-V3) giúp nhân đôi thông lượng FLOPs và giảm gần một nửa dung lượng bộ nhớ kích hoạt mà hầu như không tổn hao độ chính xác hội tụ.
- **Lượng tử hóa KV-Cache và Giải mã Suy đoán (Speculative Decoding):** Hai nút thắt lớn nhất của suy luận tự hồi quy đều đã có lời giải đột phá vào năm 2026, trực tiếp hiện thực hóa tầm nhìn *"making generation less sequential"* trong Mục 7 của Vaswani et al. (2017):
  1. **Quản lý & Nén KV-Cache:** Động cơ suy luận hiện đại (`vLLM`, `SGLang`, `TensorRT-LLM`) dùng **PagedAttention** để xóa sổ phân mảnh VRAM, kết hợp **lượng tử hóa KV-Cache xuống `FP8` hoặc `INT4`** (cắt 2–4× dung lượng nhớ và băng thông đọc mỗi bước decode).
  2. **Giải mã Suy đoán (Speculative Decoding & Multi-Token Prediction):** Sử dụng một mô hình nháp siêu nhẹ (draft model) hoặc các đầu dự đoán đa token nhẹ tích hợp sẵn (như **Medusa**, **EAGLE-2/3**, **DeepSeek MTP**) để đề xuất trước $\gamma$ token tương lai, sau đó mô hình mục tiêu lớn chỉ cần chạy **một lượt kiểm chứng song song duy nhất** kết hợp lấy mẫu bác bỏ (rejection sampling). Cơ chế này tăng tốc độ sinh văn bản lên **2–4 lần** trong khi **đảm bảo toán học phân phối xác suất đầu ra khớp 100% với mô hình gốc**!
:::
