# Chương 4: Giải phẫu Không gian con Hạng thấp & Hệ sinh thái Hậu-LoRA (Low-Rank Subspace Analysis & Post-LoRA Variants)

> **Tài liệu gốc:** *LoRA: Low-Rank Adaptation of Large Language Models* — **Edward Hu et al.** (Microsoft Corporation, arXiv:2106.09685v2, 2021). Chương này dịch thuật trọn vẹn và phân tích sâu **Mục 7, Mục 8** cùng các **Phụ lục kỹ thuật trọng yếu (Phụ lục B, E, F, G, H)**, sau đó mở rộng sang toàn bộ hệ sinh thái hậu-LoRA giai đoạn 2023–2026.

## 7. Hiểu Bản chất các Cập nhật Hạng thấp (Understanding the Low-Rank Updates)

Trước ưu thế thực nghiệm rõ rệt của LoRA ở Chương 3, chúng tôi muốn tiến thêm một bước để **giải thích các tính chất toán học** của ma trận thích nghi hạng thấp $\Delta W$ học được từ các tác vụ hạ nguồn. Đáng chú ý, cấu trúc hạng thấp không chỉ hạ thấp rào cản phần cứng — cho phép ta chạy song song nhiều thí nghiệm đối chứng — mà còn mang lại **khả năng diễn giải (interpretability)** tốt hơn nhiều về mối tương quan giữa trọng số cập nhật và trọng số tiền huấn luyện.

Chúng tôi tập trung phân tích trên **GPT-3 175B**, nơi LoRA đạt mức cắt giảm tham số huấn luyện lớn nhất (lên tới $10{,}000\times$) mà không làm suy giảm chất lượng tác vụ. Chuỗi thí nghiệm dưới đây nhằm giải đáp **ba câu hỏi căn bản**:

1. Với một ngân sách tham số cố định, ta nên áp dụng LoRA lên **tập con ma trận trọng số nào** trong Transformer để tối đa hóa hiệu năng hạ nguồn?
2. Liệu ma trận thích nghi "tối ưu" $\Delta W$ có **thực sự suy giảm hạng (rank-deficient)** không? Nếu có, hạng $r$ nào là hợp lý trong thực tế?
3. Mối liên hệ giữa $\Delta W$ và $W$ là gì? $\Delta W$ có tương quan mạnh với các hướng nổi trội của $W$ không, và biên độ của $\Delta W$ lớn cỡ nào so với $W$?

Câu trả lời cho câu hỏi (2) và (3) chạm thẳng vào nguyên lý nền tảng của việc thích nghi các mô hình ngôn ngữ tiền huấn luyện quy mô lớn.

---

### 7.1 Nên áp dụng LoRA cho những Ma trận Trọng số nào trong Transformer?

Giả sử ta có một ngân sách tham số huấn luyện hạn chế, ta nên đặt LoRA vào loại ma trận nào trong mô-đun Self-Attention để đạt kết quả tốt nhất? Trên GPT-3 175B (gồm 96 tầng Transformer, $d_{\text{model}} = 12{,}288$), chúng tôi cố định tổng ngân sách ở mức **18M tham số** (khoảng **35 MB** nếu lưu ở FP16). Ngân sách này tương đương với hạng $r = 8$ nếu chỉ thích nghi 1 loại ma trận, $r = 4$ nếu thích nghi 2 loại ma trận, và $r = 2$ nếu thích nghi đồng thời cả 4 loại ma trận trên toàn bộ 96 tầng. Kết quả được tổng hợp trong Bảng 5.

| Loại ma trận thích nghi | $W_q$ | $W_k$ | $W_v$ | $W_o$ | $W_q, W_k$ | $W_q, W_v$ | $W_q, W_k, W_v, W_o$ |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Hạng $r$ (với ngân sách 18M)** | 8 | 8 | 8 | 8 | 4 | 4 | 2 |
| **WikiSQL ($\pm 0.5\%$)** | 70.4 | 70.0 | 73.0 | 73.2 | 71.4 | **73.7** | **73.7** |
| **MultiNLI ($\pm 0.1\%$)** | 91.0 | 90.8 | 91.0 | 91.3 | 91.3 | 91.3 | **91.7** |

*Bảng 5: Độ chính xác thẩm định trên WikiSQL và MultiNLI khi áp dụng LoRA cho các tổ hợp ma trận Attention khác nhau trên GPT-3 175B với cùng ngân sách 18M tham số huấn luyện.*

**Nhận định cốt lõi:** Dồn toàn bộ ngân sách 18M tham số chỉ vào $\Delta W_q$ (70.4% WikiSQL) hoặc $\Delta W_k$ (70.0% WikiSQL) cho hiệu năng thấp hơn rõ rệt. Ngược lại, chia đều ngân sách đó cho cặp **$\{W_q, W_v\}$** (với $r=4$) đạt ngay **73.7%** trên WikiSQL và **91.3%** trên MultiNLI; và khi trải đều cho cả bốn ma trận **$\{W_q, W_k, W_v, W_o\}$** (chỉ với $r=2$) kết quả đạt đỉnh **73.7%** trên WikiSQL và **91.7%** trên MultiNLI. Điều này chứng tỏ ngay cả hạng $r = 2$ hoặc $r = 4$ đã nắm bắt đủ lượng thông tin cần thiết trong mỗi ma trận $\Delta W$, vì vậy **thích nghi nhiều loại ma trận trọng số với hạng nhỏ tốt hơn hẳn so với dồn hạng lớn vào một loại ma trận duy nhất**.

---

### 7.2 Hạng Tối ưu $r$ cho LoRA là Bao nhiêu?

Tiếp theo, chúng tôi khảo sát ảnh hưởng của hạng $r \in \{1, 2, 4, 8, 64\}$ lên hiệu năng mô hình cho ba cấu hình: chỉ $W_q$, cặp $\{W_q, W_v\}$, và cả bốn ma trận $\{W_q, W_k, W_v, W_o\}$ (Bảng 6).

| Tác vụ & Tập ma trận | $r = 1$ | $r = 2$ | $r = 4$ | $r = 8$ | $r = 64$ |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **WikiSQL ($\pm 0.5\%$)** — $W_q$ | 68.8 | 69.6 | **70.5** | 70.4 | 70.0 |
| **WikiSQL ($\pm 0.5\%$)** — $W_q, W_v$ | 73.4 | 73.3 | 73.7 | **73.8** | 73.5 |
| **WikiSQL ($\pm 0.5\%$)** — $W_q, W_k, W_v, W_o$ | **74.1** | 73.7 | 74.0 | 74.0 | 73.9 |
| **MultiNLI ($\pm 0.1\%$)** — $W_q$ | 90.7 | 90.9 | **91.1** | 90.7 | 90.7 |
| **MultiNLI ($\pm 0.1\%$)** — $W_q, W_v$ | 91.3 | 91.4 | 91.3 | **91.6** | 91.4 |
| **MultiNLI ($\pm 0.1\%$)** — $W_q, W_k, W_v, W_o$ | 91.2 | **91.7** | **91.7** | 91.5 | 91.4 |

*Bảng 6: Độ chính xác thẩm định trên WikiSQL và MultiNLI của GPT-3 175B theo hạng $r$. Đáng kinh ngạc, chỉ với **$r = 1$**, cấu hình $\{W_q, W_v\}$ đã đạt 73.4% / 91.3% và $\{W_q, W_k, W_v, W_o\}$ đạt tới 74.1% trên WikiSQL — trong khi tinh chỉnh riêng $W_q$ đòi hỏi hạng lớn hơn (khoảng $r=4$).*

Kết quả trong Bảng 6 cho thấy LoRA đạt hiệu năng cạnh tranh cực cao ngay ở **hạng $r$ siêu nhỏ ($r=1$ hoặc $r=2$)**, củng cố mạnh mẽ giả thuyết rằng ma trận cập nhật $\Delta W$ thực sự mang một **"hạng nội tại" rất nhỏ**.

:::note Chú thích 6 từ tác giả: Giới hạn của hạng nhỏ $r$
Chúng tôi **không** kỳ vọng một hạng $r$ nhỏ sẽ hoạt động hiệu quả cho mọi tác vụ hay mọi tập dữ liệu. Hãy xét thí nghiệm tưởng tượng sau: nếu tác vụ hạ nguồn nằm ở một **ngôn ngữ hoàn toàn khác** với ngôn ngữ được dùng để tiền huấn luyện, việc huấn luyện lại toàn bộ mô hình (tương đương LoRA với $r = d_{\text{model}}$) chắc chắn sẽ vượt trội hơn LoRA với $r$ nhỏ.
:::

#### Độ tương đồng Không gian con giữa các Hạng $r$ khác nhau (Subspace Similarity between Different $r$)

Để chứng minh trực tiếp rằng việc tăng hạng $r$ (ví dụ từ $8$ lên $64$) không mở rộng thêm không gian con có ý nghĩa, chúng tôi đo độ chồng lấn giữa các không gian con học được bởi hai mô-đun có hạng khác nhau là $A_{r=8}$ và $A_{r=64}$ (huấn luyện từ cùng một mô hình tiền huấn luyện). Thực hiện **phân rã giá trị kỳ dị (SVD)** trên $A_{r=8}$ và $A_{r=64}$, ta thu được các ma trận trực giao vector kỳ dị tương ứng $U_{A_{r=8}}$ và $U_{A_{r=64}}$ (phân tích tương tự cũng áp dụng được cho $B$ và các vector kỳ dị trái).

Câu hỏi đặt ra là: *Bao nhiêu phần của không gian con sinh bởi $i$ vector kỳ dị hàng đầu trong $U_{A_{r=8}}$ ($1 \le i \le 8$) nằm gọn trong không gian con sinh bởi $j$ vector kỳ dị hàng đầu của $U_{A_{r=64}}$ ($1 \le j \le 64$)?* Chúng tôi định lượng đại lượng này bằng **độ tương đồng không gian con chuẩn hóa dựa trên khoảng cách Grassmann (Grassmann distance)**:

$$\phi(A_{r=8}, A_{r=64}, i, j) = \frac{\left\| U_{A_{r=8}}^{i\top} U_{A_{r=64}}^{j} \right\|_F^2}{\min(i, j)} \in [0, 1] \tag{4}$$

trong đó $U_{A_{r=8}}^i$ chứa $i$ cột ứng với $i$ vector kỳ dị lớn nhất của $A_{r=8}$, và $\|\cdot\|_F$ là chuẩn Frobenius. Giá trị $\phi = 1$ biểu thị hai không gian con trùng khít hoàn toàn, còn $\phi = 0$ biểu thị hai không gian con hoàn toàn trực giao (tách biệt).

![Hình 8: Độ tương đồng không gian con giữa các vector cột của A(r=8) và A(r=64)](./figures/lora-fig-3.webp)

Quan sát biểu đồ nhiệt ở **Hình 8** (tại tầng giữa — tầng thứ 48 trong 96 tầng của GPT-3; các hình phóng to góc dưới-trái ứng với $i, j \in [1, 8]$), ta rút ra một phát hiện then chốt:

> **Các hướng ứng với vector kỳ dị hàng đầu chồng lấn rất mạnh giữa $A_{r=8}$ và $A_{r=64}$, trong khi các hướng còn lại thì không.** Cụ thể, $\Delta W_v$ (và tương tự $\Delta W_q$) của $A_{r=8}$ và $A_{r=64}$ chia sẻ một **không gian con 1 chiều với độ tương đồng chuẩn hóa $\phi > 0.5$** — đây chính là lời giải thích toán học trực quan vì sao chỉ cần **$r = 1$** đã đạt hiệu năng rất cao trên GPT-3!

Vì cả $A_{r=8}$ lẫn $A_{r=64}$ đều học từ cùng một mô hình gốc, Hình 8 chỉ ra rằng **chỉ một vài hướng kỳ dị đầu tiên mang tín hiệu thích nghi thực sự hữu ích**, còn các chiều bổ sung khi đẩy $r$ lên cao phần lớn chỉ chứa **nhiễu ngẫu nhiên tích tụ trong quá trình huấn luyện**.

#### Độ tương đồng Không gian con giữa các Hạt giống Ngẫu nhiên (Different Random Seeds)

Để kiểm chứng thêm rằng các hướng kỳ dị hàng đầu là đặc trưng nội tại của bài toán chứ không phải ngẫu nhiên khởi tạo, chúng tôi vẽ độ tương đồng không gian con giữa hai lần chạy độc lập khác hạt giống (random seeds) ở cùng hạng $r = 64$, so sánh với hai ma trận Gauss ngẫu nhiên hoàn toàn (Hình 9).

![Hình 9: Độ tương đồng không gian con chuẩn hóa qua các hạt giống khởi tạo ngẫu nhiên](./figures/lora-fig-4.webp)

Kết quả ở **Hình 9** làm rõ hai điểm quan trọng:
1. Khác với hai ma trận Gauss ngẫu nhiên (phải ngoài cùng) có độ tương đồng xấp xỉ $0$ trên toàn bản đồ, cả $\Delta W_q$ và $\Delta W_v$ giữa hai lần chạy độc lập đều hội tụ về **cùng những hướng kỳ dị chủ đạo** ở góc dưới-trái.
2. **$\Delta W_q$ có "hạng nội tại" cao hơn $\Delta W_v$:** vùng tương đồng sáng trên biểu đồ $\Delta W_q$ trải rộng qua nhiều hướng kỳ dị hơn so với $\Delta W_v$. Điều này khớp hoàn toàn với kết quả thực nghiệm trong Bảng 6 (tinh chỉnh riêng $W_q$ cần $r$ lớn hơn để đạt đỉnh so với $W_v$).

---

### 7.3 Ma trận Thích nghi $\Delta W$ Liên hệ thế nào với Trọng số Gốc $W$?

Câu hỏi sâu sắc nhất trong toàn bộ bài báo là: **$\Delta W$ có tương quan mạnh với các hướng kỳ dị lớn nhất của $W$ không, và biên độ của $\Delta W$ lớn tới mức nào so với thành phần tương ứng của $W$?**

Để trả lời, chúng tôi thực hiện phép SVD cho $\Delta W = U \Sigma V^\top$ để lấy ma trận vector kỳ dị trái $U$ và phải $V$, sau đó **chiếu trọng số tiền huấn luyện $W$ lên không gian con $r$ chiều của $\Delta W$** bằng tích $U^\top W V^\top$ (vì $U$ và $V$ trực chuẩn, chuẩn Frobenius $\|U^\top W V^\top\|_F$ bằng đúng chuẩn của phép chiếu trực giao $U U^\top W V^\top V$). Chúng tôi đối chiếu $\|U^\top W V^\top\|_F$ trong ba trường hợp: $(U, V)$ lấy từ (1) chính $\Delta W_q$, (2) top-$r$ hướng kỳ dị của $W_q$, và (3) một ma trận ngẫu nhiên (Bảng 7, đo tại tầng 48 của GPT-3 175B với $\|W_q\|_F = 61.95$).

| Hạng $r$ | Nguồn cặp $(U, V)$ | $\|U^\top W_q V^\top\|_F$ | $\|\Delta W_q\|_F$ | Hệ số khuếch đại $\frac{\|\Delta W_q\|_F}{\|U^\top W_q V^\top\|_F}$ |
| :---: | :--- | :---: | :---: | :---: |
| **$r = 4$** | **Từ $\Delta W_q$** | **0.32** | **6.91** | **$\approx 21.5\times$** |
| $r = 4$ | Từ top-$4$ của $W_q$ | 21.67 | — | — |
| $r = 4$ | Từ ma trận ngẫu nhiên | 0.02 | — | — |
| **$r = 64$** | **Từ $\Delta W_q$** | **1.90** | **3.57** | **$\approx 1.88\times$** |
| $r = 64$ | Từ top-$64$ của $W_q$ | 37.71 | — | — |
| $r = 64$ | Từ ma trận ngẫu nhiên | 0.33 | — | — |

*Bảng 7: Chuẩn Frobenius của phép chiếu $U^\top W_q V^\top$ tại tầng 48 của GPT-3 175B (biết $\|W_q\|_F = 61.95$). Tại $r = 4$, hình chiếu của $W_q$ lên không gian con $\Delta W_q$ mạnh gấp $16\times$ so với hướng ngẫu nhiên ($0.32$ vs $0.02$), nhưng lại nhỏ hơn tới $68\times$ so với top-$4$ hướng chính của $W_q$ ($0.32$ vs $21.67$), và được $\Delta W_q$ khuếch đại tới **$21.5\times$**!*

Từ Bảng 7 và **Phụ lục H.4 (Amplification Factor)**, chúng tôi rút ra ba kết luận mang tính đột phá về cơ chế học chuyển giao của LLM:

1. **$\Delta W$ có tương quan thực sự với $W$:** Ở $r=4$, $\|U^\top W_q V^\top\|_F = 0.32$, lớn hơn **$16\times$** so với khi chiếu lên một không gian con ngẫu nhiên ($0.02$). Điều đó khẳng định $\Delta W$ đang khuếch đại những đặc trưng **vốn đã tồn tại trong $W$**.
2. **$\Delta W$ KHÔNG lặp lại các hướng kỳ dị lớn nhất của $W$:** Thay vì nằm dọc theo top-$4$ hướng kỳ dị thống trị của $W_q$ (có chuẩn lên tới $21.67$), $\Delta W_q$ lại nhắm thẳng vào những hướng có biên độ rất nhỏ trong $W_q$ ($0.32$) — tức những đặc trưng **chưa được nhấn mạnh** trong quá trình tiền huấn luyện tổng quát.
3. **Hệ số khuếch đại đặc trưng khổng lồ ($\sim 21.5\times$ tại $r=4$):** Định nghĩa **hệ số khuếch đại đặc trưng (feature amplification factor)** là:

$$\text{Amplification Factor} = \frac{\|\Delta W\|_F}{\|U^\top W V^\top\|_F}$$

Với $r = 4$, hệ số này đạt tới **$6.91 / 0.32 \approx 21.5\times$**! Nói một cách trực quan: trong toàn bộ không gian đặc trưng khổng lồ $12{,}288$ chiều của trọng số tiền huấn luyện $W$, tồn tại khoảng **4 hướng đặc trưng đặc thù cho tác vụ hạ nguồn** ở mỗi tầng cần được khuếch đại lên gấp **20 lần** để đạt độ chính xác đỉnh cao — và mỗi tác vụ hạ nguồn khác nhau sẽ kích hoạt/khuếch đại một bộ hướng đặc trưng khác hẳn nhau. Ngược lại, ở $r = 64$, hệ số khuếch đại giảm xuống chỉ còn **$3.57 / 1.90 \approx 1.88\times$** ($\approx 2\times$), cho thấy phần lớn trong 64 chiều học thêm đó không thực sự được khuếch đại mạnh — thêm một bằng chứng độc lập rằng **hạng nội tại cần thiết cho thích nghi tác vụ là cực kỳ thấp**.

:::concept Giải nghĩa Kỹ thuật: Đa tạp Grassmann, Góc chính (Principal Angles) & Phép chiếu SVD
**1. Ý nghĩa hình học của độ tương đồng Grassmann $\phi(A, B, i, j)$ (Phụ lục G):**
Tập hợp tất cả các không gian con $k$-chiều nằm trong không gian $\mathbb{R}^d$ tạo thành một cấu trúc hình học trơn gọi là **Đa tạp Grassmann (Grassmann Manifold)** $\text{Gr}(k, d)$. Khi so sánh hai không gian con sinh bởi các cột trực chuẩn $U_A^i \in \mathbb{R}^{d \times i}$ và $U_B^j \in \mathbb{R}^{d \times j}$, hãy tính phân rã SVD của ma trận tích trong $U_A^{i\top} U_B^j \in \mathbb{R}^{i \times j}$. Các giá trị kỳ dị $\sigma_1, \dots, \sigma_p$ (với $p = \min(i, j)$) chính là **cosin của các góc chính (principal angles)** $\theta_1, \dots, \theta_p \in [0, \pi/2]$ giữa hai không gian con: $\sigma_k = \cos \theta_k \in [0, 1]$.

Vì chuẩn Frobenius bình phương bằng tổng bình phương các giá trị kỳ dị:

$$\left\| U_A^{i\top} U_B^j \right\|_F^2 = \sum_{k=1}^{p} \sigma_k^2 = \sum_{k=1}^{p} \cos^2 \theta_k$$

Khoảng cách chiếu chuẩn (Projection Metric — Ham & Lee, 2008) trên đa tạp Grassmann là $d(U_A^i, U_B^j) = \sqrt{p - \sum_{k=1}^p \sigma_k^2} = \sqrt{\sum_{k=1}^p \sin^2 \theta_k} \in [0, \sqrt{p}]$. Do đó, thước đo $\phi$ trong Phương trình (4) thực chất là **trung bình bình phương cosin các góc chính** (nghịch đảo chuẩn hóa của bình phương khoảng cách chiếu):

$$\phi(A, B, i, j) = \frac{1}{p}\sum_{k=1}^{p} \sigma_k^2 = 1 - \frac{d(U_A^i, U_B^j)^2}{p} \in [0, 1]$$

*(Ghi chú toán học: Trong bản PDF gốc trang 24 có một lỗi in nhỏ khi viết thành $\frac{1}{p}(1 - d^2)$; biểu thức đúng phải là $1 - \frac{d^2}{p} = \frac{p - d^2}{p}$ để đảm bảo khi $d = 0$ thì $\phi = 1$ và khi $d = \sqrt{p}$ thì $\phi = 0$.)*

**2. Vì sao $U^\top W V^\top$ đo được năng lượng của $W$ nằm trong không gian con $\Delta W$?**
Một ma trận $W \in \mathbb{R}^{d \times k}$ đóng vai trò như một toán tử tuyến tính ánh xạ từ không gian đầu vào $\mathbb{R}^k$ sang không gian đầu ra $\mathbb{R}^d$. Phép chiếu song phương trực giao của $W$ lên không gian con đầu vào $\text{span}(V)$ và không gian con đầu ra $\text{span}(U)$ là $W_{\text{proj}} = (U U^\top) W (V^\top V)$. Do $U$ và $V$ trực chuẩn (bảo toàn chuẩn Euclid), chuẩn Frobenius không đổi dưới phép nhân trực giao: $\|U U^\top W V^\top V\|_F = \|U^\top W V^\top\|_F$. Phép đo trong Bảng 7 vì vậy trả lời chính xác câu hỏi: *"Trọng số tiền huấn luyện $W_0$ ban đầu đang truyền bao nhiêu năng lượng đi qua đúng cặp không gian con vào–ra mà LoRA vừa chọn để khuếch đại?"*
:::

---

## 8. Kết luận và Hướng Nghiên cứu Tương lai (Conclusion and Future Work)

Tinh chỉnh toàn phần các mô hình ngôn ngữ khổng lồ tốn kém đến mức khó chấp nhận cả về hạ tầng phần cứng huấn luyện lẫn chi phí lưu trữ và chuyển đổi khi vận hành các thực thể độc lập cho từng tác vụ. Chúng tôi đề xuất **LoRA** — một chiến lược thích nghi hiệu quả không phát sinh bất kỳ độ trễ suy luận nào, không làm giảm độ dài chuỗi đầu vào, đồng thời duy trì chất lượng mô hình ở mức cao nhất. Quan trọng hơn cả, LoRA cho phép chuyển đổi tác vụ tức thì khi triển khai dạng dịch vụ bằng cách chia sẻ đại đa số trọng số mô hình gốc. Dù bài báo tập trung vào mô hình ngôn ngữ Transformer, các nguyên lý của LoRA áp dụng tổng quát cho mọi mạng nơ-ron có tầng tuyến tính dày đặc.

Bốn hướng nghiên cứu mở được nhóm tác giả đặt ra cho cộng đồng:
1. **Kết hợp trực giao với các phương pháp hiệu quả tham số khác** nhằm tạo ra lợi ích cộng hưởng (như thử nghiệm sơ khởi với Prefix-Embedding ở Phụ lục E).
2. **Làm sáng tỏ cơ chế bên trong của quá trình tinh chỉnh:** Các đặc trưng học được lúc tiền huấn luyện được biến đổi thế nào cho tác vụ hạ nguồn? LoRA giúp bài toán diễn giải này trở nên dễ tiếp cận hơn nhiều so với Full Fine-Tuning.
3. **Phương pháp có nguyên lý để lựa chọn ma trận trọng số và hạng $r$** thay vì dựa vào kinh nghiệm thực nghiệm (heuristic) như hiện tại *(hướng này về sau sinh ra AdaLoRA — phân bổ ngân sách hạng động theo tầm quan trọng giá trị kỳ dị)*.
4. **Suy giảm hạng của chính trọng số gốc $W$:** Hiện tượng $\Delta W$ suy giảm hạng mạnh gợi mở giả thuyết rằng bản thân ma trận $W$ tiền huấn luyện cũng có thể tồn tại cấu trúc hạng thấp ẩn sâu để khai thác nén mô hình.

---

## Phụ lục Kỹ thuật Trọng yếu (Selected Technical Appendices)

### Phụ lục B: Đo đạc Độ trễ Suy luận Thực tế của Adapter Layers

Các tầng Adapter là các mô-đun ngoại vi được chèn **nối tiếp (sequential)** vào mô hình tiền huấn luyện, trong khi LoRA hoạt động **song song (parallel)** và có thể hợp nhất đại số vào trọng số gốc. Do đó, các tầng Adapter bắt buộc phải chạy tính toán phụ trội mỗi lượt suy luận. Như Rücklé et al. (2020) từng nhận xét, độ trễ này có thể bị che lấp khi kích thước lô (batch size) hoặc độ dài chuỗi đủ lớn để bão hòa độ song song của GPU; nhưng trong **suy luận trực tuyến (online inference)** với batch size nhỏ, mức chậm đi là rất đáng kể.

Chúng tôi đo thời gian một lượt lan truyền xuôi trên GPT-2 Medium bằng GPU NVIDIA Quadro RTX 8000 (trung bình 100 lần chạy), thay đổi đồng thời batch size $\in \{1, 2, 4, 8, 16, 32\}$, độ dài chuỗi $\in \{128, 256, 512\}$ và chiều nút cổ chai $r \in \{0, 10, 100, 250\}$ cho cả $\text{Adapter}^{\text{H}}$ (hàng trên) và $\text{Adapter}^{\text{L}}$ (hàng dưới). Tỷ lệ chậm đi (%) so với mô hình không gắn adapter ($r = 0$) được biểu diễn ở Hình 10.

![Hình 10: Tỷ lệ chậm đi của độ trễ suy luận khi chèn Adapter tuần tự so với mô hình gốc](./figures/lora-fig-5.webp)

Kết quả trên **Hình 10** khẳng định: dù tăng batch size lên 16–32 và chuỗi dài 512 giúp giảm mức chậm xuống còn $2\text{–}5\%$, trong kịch bản trực tuyến batch size $= 1$ và độ dài chuỗi $= 128$, **$\text{Adapter}^{\text{H}}$ làm chậm suy luận vượt quá $30\%$** và **$\text{Adapter}^{\text{L}}$ làm chậm hơn $20\%$** ngay cả ở chiều nút cổ chai nhỏ. Trong khi đó, LoRA hợp nhất trọng số có độ chậm bằng đúng **$0.0\%$** ở mọi cấu hình.

### Phụ lục E & F: Kết hợp LoRA với Prefix-Tuning & Chế độ Ít dữ liệu (Low-Data Regime)

**1. Kết hợp LoRA + Prefix-Tuning (Phụ lục E — Bảng 15):** Nhóm tác giả thử nghiệm hai tổ hợp trên GPT-3 175B:
- **`LoRA + PE` (LoRA + PrefixEmbed):** Kết hợp LoRA với các token nhúng đặc biệt ($l_p=8, l_i=4$). Trên WikiSQL, `LoRA + PE` đạt tới **75.0%** (tại $r=8$, 37.8M tham số), **75.9%** (tại $r=32$, 151.1M) và vọt lên **76.2%** (tại $r=64$, 302.1M) — vượt rõ rệt cả LoRA đơn lẻ (74.0%) lẫn Full Fine-Tuning (73.8%), chứng minh tính trực giao giữa hai cơ chế. Trên MultiNLI, kết hợp không tăng thêm (91.4% vs 91.7%) nhiều khả năng vì LoRA đơn lẻ đã tiệm cận trần hiệu năng con người.
- **`LoRA + PL` (LoRA + PrefixLayer):** Hiệu năng lại giảm nhẹ (72.9% WikiSQL, 90.2% MNLI) dù tốn 52.8M tham số, do Prefix-Layer rất nhạy cảm với tốc độ học khiến quá trình tối ưu chung với LoRA trở nên khó khăn hơn.

**2. Hiệu quả trong Chế độ Ít dữ liệu (Phụ lục F.3 — Bảng 16):** Đánh giá trên các tập con ngẫu nhiên gồm 100, 1.000, 10.000 và 392.000 mẫu của MultiNLI-matched trên GPT-3 175B:

| Phương pháp (GPT-3 175B) | MNLI(m)-100 | MNLI(m)-1k | MNLI(m)-10k | MNLI(m)-392K (Full) |
| :--- | :---: | :---: | :---: | :---: |
| GPT-3 (Fine-Tune) | 60.2 | **85.8** | 88.9 | 89.5 |
| GPT-3 (PrefixEmbed) | 37.6 | 75.2 | 79.5 | 88.6 |
| GPT-3 (PrefixLayer) | 48.3 | 82.5 | 85.9 | 89.6 |
| **GPT-3 (LoRA)** | **63.8** | 85.6 | **89.2** | **91.7** |

*Bảng 16 (Phụ lục F.3): Trong chế độ siêu ít dữ liệu (100 mẫu), các phương pháp Prefix sụp đổ nặng (PrefixEmbed chỉ nhỉnh hơn đoán ngẫu nhiên 33.3%), trong khi LoRA vượt cả Full Fine-Tuning (+3.6%), chứng minh khả năng tổng quát hóa và chống quá khớp vượt trội.*

### Phụ lục H: Tổng quát hóa Không gian con qua Các Tầng, Hạng $r$ trên GPT-2 & Tương quan $(W_q, \Delta W_q)$

Để xác minh các phát hiện ở tầng thứ 48 (Mục 7.2 và 7.3) không phải trường hợp cá biệt, Phụ lục H.1 mở rộng phân tích độ tương đồng không gian con ra toàn bộ chiều sâu của GPT-3 175B tại **tầng 1 (đầu vào), tầng 32, tầng 64 và tầng 96 (đầu ra)**.

![Hình 11: Độ tương đồng không gian con chuẩn hóa trên các tầng khác nhau của mô hình](./figures/lora-fig-6.webp)

![Hình 12: Độ tương đồng không gian con chuẩn hóa giữa hai lần chạy độc lập ở r=64](./figures/lora-fig-7.webp)

Cả **Hình 11** (so sánh $A_{r=8}$ vs $A_{r=64}$) và **Hình 12** (so sánh hai hạt giống ngẫu nhiên độc lập ở $r=64$) đều xác nhận quy luật nhất quán từ tầng đầu đến tầng cuối: một vài hướng kỳ dị dẫn đầu luôn ổn định và chồng lấn mạnh xuyên suốt mọi tầng của mạng 96 tầng, đồng thời ở tầng cuối (Layer 96) sự tập trung vào một không gian con rất nhỏ càng thể hiện sắc nét hơn.

Tiếp đó, **Phụ lục H.3** kiểm tra trực tiếp độ tương đồng không gian con chuẩn hóa giữa ma trận trọng số tiền huấn luyện $W_q$ và ma trận cập nhật $\Delta W_q$ ở các mức $r = 4, 8, 64$ so với nền ngẫu nhiên (Hình 13).

![Hình 13: Tương quan giữa các hướng kỳ dị của W_q gốc và ma trận cập nhật Delta W_q](./figures/lora-fig-8.webp)

**Hình 13** cung cấp bằng chứng trực quan cực mạnh cho kết luận ở Mục 7.3: độ tương đồng giữa 4 hướng kỳ dị đầu tiên của $\Delta W_q$ và **top 10% hướng kỳ dị mạnh nhất của $W_q$** hầu như **không vượt quá $0.2$**. Điều này khẳng định $\Delta W$ không khuếch đại lại các hướng chính của $W$, mà khai mở các hướng đặc thù tác vụ vốn chìm sâu trong phổ kỳ dị của $W$. Khi tăng $r$ lên $64$, $\Delta W$ bắt đầu hấp thụ dần nhiều hướng vốn đã nổi bật sẵn trong $W$, làm pha loãng hệ số khuếch đại (từ $\sim 21.5\times$ xuống $\sim 2\times$).

Cuối cùng, **Phụ lục H.2 (Bảng 18)** khảo sát dải hạng $r$ rộng từ $1$ đến $1024$ trên **GPT-2 Medium** với tập E2E NLG Challenge (sau 26.000 bước huấn luyện):

| Hạng $r$ | Val Loss ($\downarrow$) | BLEU ($\uparrow$) | NIST ($\uparrow$) | METEOR ($\uparrow$) | ROUGE-L ($\uparrow$) | CIDEr ($\uparrow$) |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 1 | 1.23 | 68.72 | 8.7215 | 0.4565 | 0.7052 | 2.4329 |
| 2 | 1.21 | 69.17 | 8.7413 | 0.4590 | 0.7052 | 2.4639 |
| **4** | 1.18 | **70.38** | **8.8439** | **0.4689** | 0.7186 | **2.5349** |
| 8 | 1.17 | 69.57 | 8.7457 | 0.4636 | **0.7196** | 2.5196 |
| **16** | **1.16** | 69.61 | 8.7483 | 0.4629 | 0.7177 | 2.4985 |
| 64 | **1.16** | 69.24 | 8.7174 | 0.4651 | 0.7180 | 2.5070 |
| 256 | **1.16** | 68.92 | 8.6982 | 0.4629 | 0.7128 | 2.5012 |
| 1024 | 1.17 | 69.37 | 8.7495 | 0.4659 | 0.7149 | 2.5090 |

*Bảng 18 (Phụ lục H.2): Hiệu năng theo hạng $r$ trên GPT-2 Medium (E2E NLG). Val loss đạt tối ưu ở $r = 16$ còn BLEU/NIST/METEOR/CIDEr đạt đỉnh tại $r = 4$; tăng hạng lên 64–1024 không mang lại thêm lợi ích nào, khẳng định mô hình cỡ trung bình (355M) cũng chia sẻ hạng nội tại thích nghi tương tự mô hình khổng lồ 175B.*

---

:::modern2026 Hệ sinh thái Hậu-LoRA (2023–2026): QLoRA, DoRA, rsLoRA, LoRA+, GaLore & Phục vụ Đa Adapter (S-LoRA / Punica / vLLM) | status=valid
Nền tảng toán học $W = W_0 + \Delta W = W_0 + s \cdot B A$ và phát hiện về **sự khuếch đại hướng đặc trưng yếu trong không gian con hạng thấp** của Hu et al. (2021) vẫn hoàn toàn đứng vững vào năm 2026, đồng thời châm ngòi cho cả một hệ sinh thái kỹ thuật tối ưu hóa bộ nhớ, hội tụ và phục vụ quy mô sản xuất cực kỳ phong phú:

1. **QLoRA — Tinh chỉnh Lượng tử hóa 4-bit (Dettmers et al., NeurIPS 2023):**
   QLoRA hạ gục rào cản cuối cùng của LoRA gốc — chi phí lưu trữ bản trọng số đóng băng $W_0$ ở FP16 (vốn vẫn tốn 140 GB cho mô hình 70B) — nhờ bộ ba đổi mới kỹ thuật:
   - **Kiểu dữ liệu `NF4` (4-bit NormalFloat):** Một kiểu dữ liệu lượng tử hóa tối ưu theo lý thuyết thông tin dành riêng cho trọng số mạng nơ-ron vốn tuân theo phân phối chuẩn $\mathcal{N}(0, \sigma^2)$, đảm bảo mỗi mức lượng tử hóa (bin) chứa xác suất xuất hiện bằng nhau của các giá trị trọng số. Trong lúc tính toán (forward/backward), $W_0$ được giải nén tức thời từ `NF4` lên `BF16`, còn gradient chỉ truyền ngược vào các nhánh LoRA `BF16`.
   - **Lượng tử hóa kép (Double Quantization):** Bản thân các hằng số tỷ lệ lượng tử hóa (quantization constants, lưu FP32 theo từng khối 64 trọng số) lại tiếp tục được lượng tử hóa xuống FP8 theo khối 256, tiết kiệm thêm trung bình **0.37 bit mỗi tham số** (~3 GB trên mô hình 65B).
   - **Paged Optimizers:** Tận dụng cơ chế bộ nhớ thống nhất (NVIDIA Unified Memory) để tự động chuyển trang trạng thái optimizer giữa VRAM GPU và RAM CPU khi gặp đỉnh kích hoạt (activation spikes) trên chuỗi dài, triệt tiêu lỗi OOM. Nhờ QLoRA, việc tinh chỉnh mô hình 65B–70B trên **một GPU 48 GB duy nhất** (hoặc 8B trên GPU tiêu dùng 8–12 GB) trở thành hiện thực đại chúng.

2. **DoRA — Thích nghi Hạng thấp Phân rã Trọng số (Weight-Decomposed Low-Rank Adaptation, Liu et al., ICML 2024):**
   Phân tích so sánh giữa Full Fine-Tuning và LoRA cho thấy: Full FT có thể điều chỉnh độc lập **độ lớn (magnitude)** và **hướng (direction)** của từng vector cột trọng số, trong khi LoRA thường ràng buộc chúng thay đổi tỷ lệ thuận với nhau. DoRA phân rã tường minh trọng số thành vector độ lớn học được $m \in \mathbb{R}^{1 \times k}$ và ma trận hướng được cập nhật bằng LoRA:

   $$W' = m \frac{W_0 + B A}{\| W_0 + B A \|_c}$$

   trong đó $\|\cdot\|_c$ là chuẩn Euclid theo từng cột. DoRA thu hẹp đáng kể khoảng cách chất lượng giữa LoRA và Full FT (đặc biệt ở hạng nhỏ $r = 4, 8$), thậm chí vượt trội trên cả LLM lẫn mô hình thị giác – ngôn ngữ (VLM), trong khi **vẫn gộp hoàn toàn về một ma trận $W'$ duy nhất** (0 độ trễ suy luận).

3. **rsLoRA — Tỷ lệ hóa Ổn định Hạng (Rank-Stabilized LoRA, Kalajdzievski, 2023):**
   Trong công thức gốc $\frac{\alpha}{r} B A$, khi kỹ sư muốn nâng hạng $r$ lên lớn ($r = 64, 128, 256$) cho các tác vụ nạp tri thức phức tạp, phương sai của cập nhật và gradient bị co rút theo tỷ lệ $1/r$, khiến quá trình học bị đình trệ hoặc hiệu năng chững lại như chính Bảng 6 và Bảng 18 đã ghi nhận. rsLoRA chứng minh bằng lý thuyết ma trận ngẫu nhiên rằng hệ số tỷ lệ chuẩn xác về mặt phương sai phải là:

   $$s = \frac{\alpha}{\sqrt{r}}$$

   Nhờ đó, việc tăng hạng $r$ mang lại cải thiện chất lượng ổn định mà không làm sụp đổ gradient.

4. **LoRA+ — Tốc độ học Bất đối xứng giữa $A$ và $B$ (Hayou et al., ICML 2024):**
   Áp dụng phân tích giới hạn chiều rộng vô hạn ($\mu$P), Hayou et al. chứng minh rằng việc dùng chung một tốc độ học $\eta$ cho cả $A$ và $B$ là dưới tối ưu khi chiều $d_{\text{model}}$ lớn. Bằng cách đặt tốc độ học cho ma trận $B$ cao hơn nhiều so với $A$ ($\eta_B = \lambda \eta_A$, thường chọn $\lambda \approx 16$), **LoRA+** đẩy tốc độ hội tụ nhanh gấp **$2\times$** và cải thiện thêm $1\text{–}2\%$ độ chính xác mà không tốn thêm bất kỳ tham số hay FLOPs nào.

5. **GaLore — Chiếu Gradient Hạng thấp (Gradient Low-Rank Projection, Zhao et al., ICML 2024):**
   LoRA giới hạn bản thân ma trận cập nhật $\Delta W$ nằm trong một không gian con hạng thấp cố định, điều này đôi khi hạn chế khả năng học tri thức mới sâu rộng. **GaLore** mở ra một hướng bổ trợ cực kỳ thông minh: giữ nguyên toàn bộ tham số $W$ có thể cập nhật ở hạng đầy đủ (full-rank trajectory), nhưng định kỳ thực hiện SVD trên **ma trận gradient $G_t$** để chiếu $G_t$ xuống không gian con hạng thấp $r$, chỉ lưu trạng thái Adam ($m_t, v_t$) trong không gian nén đó rồi chiếu ngược lại khi cập nhật $W$. GaLore cắt giảm tới $65\%$ bộ nhớ trạng thái optimizer, cho phép **tiền huấn luyện (pre-training) và tinh chỉnh toàn phần Llama 7B trên một GPU tiêu dùng 24 GB**.

6. **Hệ thống Phục vụ Đa Adapter Quy mô lớn (Punica, S-LoRA & vLLM Multi-LoRA):**
   Hạn chế thực tế lớn nhất mà Hu et al. (2021) chỉ ra ở cuối Mục 4.2 — *không thể ghép chung lô (batch) nhiều yêu cầu dùng các adapter LoRA $(A_i, B_i)$ khác nhau nếu đã gộp cứng vào $W_0$* — đã được ngành kỹ thuật hệ thống giải quyết triệt để giai đoạn 2023–2026:
   - **Punica** (Chen et al., MLSys 2024) phát triển nhân CUDA chuyên dụng **SGMV (Segmented Gather Matrix-Vector Multiplication)**, tách riêng một lượt GEMM dùng chung cho trọng số nền $W_0 X$ trên toàn lô và thực thi song song các phép nhân nhỏ $\frac{\alpha_i}{r_i} B_i A_i x_i$ cho từng khách hàng với phụ phí độ trễ cực thấp.
   - **S-LoRA** (Sheng et al., MLSys 2024) nâng tầm với kiến trúc **Unified Paging** (quản lý chung bộ nhớ cho cả KV-Cache lẫn trọng số các adapter LoRA có hạng khác nhau trong cùng bể phân trang VRAM) kết hợp **Tensor Parallelism chuyên biệt cho LoRA**, cho phép một GPU duy nhất phục vụ đồng thời **hàng nghìn adapter LoRA khác nhau** chỉ với một bản trọng số nền $W_0$.
   - Đến năm 2026, khả năng **Multi-LoRA Dynamic Serving** là tính năng tiêu chuẩn tích hợp sẵn trong **vLLM**, **SGLang**, **LoRAX** và **NVIDIA TensorRT-LLM**, hiện thực hóa trọn vẹn tầm nhìn năm 2021 về một mô hình nền duy nhất phục vụ hàng nghìn tác vụ cá nhân hóa tức thời.
:::
