# Chương 5: Xác suất, Định lý Bayes, Phân phối Chuẩn Đa biến & Họ Hàm mũ

Xác suất là ngôn ngữ toán học dùng để định lượng và lập luận một cách nhất quán trước sự bất định (uncertainty). Trong Học máy (Machine Learning), sự bất định không phải là một khiếm khuyết tạm thời mà là bản chất cố hữu của mọi bài toán thực tế: dữ liệu quan sát luôn chịu nhiễu đo lường, mẫu huấn luyện chỉ là một tập con hữu hạn của thế giới thực, và ngay cả kiến trúc mô hình ta chọn cũng chỉ là một giả thuyết xấp xỉ quy luật sinh dữ liệu. Nếu Đại số Tuyến tính và Giải tích Vector (Các Chương 1–4) cung cấp hình học cho dữ liệu và tốc độ biến thiên cho hàm mục tiêu, thì Lý thuyết Xác suất (Chương 6 gốc trong *Mathematics for Machine Learning* của Deisenroth, Faisal và Ong) cung cấp khung suy luận để biến dữ liệu hữu hạn thành dự đoán có kiểm soát sai số.

Chương này xây dựng trọn vẹn hệ thống xác suất phục vụ trực tiếp cho Học máy: từ cấu trúc tiên đề của không gian xác suất, hai quy tắc nền tảng (Luật Tổng và Luật Tích) dẫn tới **Định lý Bayes**, các thống kê tóm tắt và tính độc lập có điều kiện, giải phẫu trọn vẹn **Phân phối Chuẩn Đa biến (Multivariate Gaussian)** với các công thức biên hóa và điều kiện hóa dạng đóng, cơ chế **Phân phối Liên hợp (Conjugacy)**, **Định lý Phân tích Fisher–Neyman** về thống kê đủ, **Họ Hàm mũ (Exponential Family)**, cho tới **Định lý Đổi biến (Change of Variables)** với định thức Jacobian. Cuối cùng, chúng ta sẽ đối chiếu toàn bộ nền tảng này với kỷ nguyên mô hình sinh năm 2026: **Normalizing Flows**, **Diffusion Models** và **Flow Matching**.

---

## 5.1 Xây dựng Không gian Xác suất và Biến Ngẫu nhiên

### 5.1.1 Hai trường phái triết học: Tần suất luận và Bayes luận

Trong thống kê và học máy tồn tại hai cách diễn giải bổ trợ nhau về ý nghĩa của con số xác suất $P(A) \in [0, 1]$:

1. **Diễn giải Tần suất luận (Frequentist interpretation):** Xác suất của một biến cố là giới hạn của tần suất tương đối khi lặp lại phép thử độc lập vô hạn lần dưới cùng điều kiện. Chẳng hạn, xác suất tung đồng xu ra mặt ngửa bằng $0.5$ có nghĩa là tỷ lệ mặt ngửa hội tụ về $0.5$ khi số lần tung $N \to \infty$. Cách nhìn này gặp khó khăn khi gán xác suất cho những sự kiện chỉ xảy ra một lần duy nhất (ví dụ: xác suất ngày mai trời mưa hoặc xác suất một tham số mô hình $\theta$ nằm trong khoảng $[a, b]$).
2. **Diễn giải Bayes luận (Bayesian interpretation):** Xác suất định lượng *mức độ tin cậy hợp lý (degree of belief)* của một tác nhân suy luận dựa trên toàn bộ thông tin hiện có. Trong góc nhìn này, xác suất là sự tổng quát hóa của logic Boolean (đúng/sai rời rạc $\{0, 1\}$ sang phổ liên tục $[0, 1]$). Điều tối quan trọng với Học máy là theo trường phái Bayes, ta hoàn toàn có thể đặt phân phối xác suất lên chính các **tham số chưa biết của mô hình** hoặc thậm chí lên **tập các mô hình cạnh tranh nhau**.

Dù theo trường phái nào, cả hai đều tuân thủ nghiêm ngặt cùng một hệ tiên đề toán học do Andrey Kolmogorov đặt nền móng năm 1933.

### 5.1.2 Bộ ba Không gian Xác suất $(\Omega, \mathcal{A}, P)$ và Biến Ngẫu nhiên

Một **không gian xác suất (probability space)** được định nghĩa chính xác là một bộ ba $(\Omega, \mathcal{A}, P)$ gồm:

- **Không gian mẫu (Sample space) $\Omega$:** Tập hợp tất cả các kết cục sơ cấp (outcomes) có thể xảy ra của một thí nghiệm ngẫu nhiên. Ví dụ, tung hai đồng xu liên tiếp có $\Omega = \{\text{HH}, \text{HT}, \text{TH}, \text{TT}\}$.
- **Không gian biến cố (Event space / $\sigma$-algebra) $\mathcal{A}$:** Một họ các tập con của $\Omega$ chứa $\Omega$, đóng dưới phép lấy phần bù ($A \in \mathcal{A} \Rightarrow \Omega \setminus A \in \mathcal{A}$) và đóng dưới phép hợp đếm được ($\bigcup_{i=1}^{\infty} A_i \in \mathcal{A}$). Mỗi phần tử $A \in \mathcal{A}$ được gọi là một **biến cố (event)**. Khi $\Omega$ hữu hạn, $\mathcal{A}$ thường là tập lũy thừa $2^{\Omega}$; khi $\Omega = \mathbb{R}^D$, $\mathcal{A}$ thường là đại số Borel $\mathcal{B}(\mathbb{R}^D)$.
- **Độ đo xác suất (Probability measure) $P : \mathcal{A} \to [0, 1]$:** Hàm gán cho mỗi biến cố $A \in \mathcal{A}$ một số thực thỏa mãn ba tiên đề Kolmogorov:
  1. Không âm: $P(A) \ge 0$ với mọi $A \in \mathcal{A}$.
  2. Chuẩn hóa: $P(\Omega) = 1$ (và suy ra $P(\emptyset) = 0$).
  3. Cộng tính đếm được: Với mọi dãy biến cố đôi một rời nhau $A_1, A_2, \dots \in \mathcal{A}$ ($A_i \cap A_j = \emptyset$ với $i \neq j$), ta có:

$$P\left(\bigcup_{i=1}^{\infty} A_i\right) = \sum_{i=1}^{\infty} P(A_i)$$

Trong thực tế, thao tác trực tiếp trên các kết cục trừu tượng $\omega \in \Omega$ rất bất tiện. Vì vậy ta định nghĩa một **biến ngẫu nhiên (random variable)** $X$ là một ánh xạ đo được (measurable function) từ không gian mẫu $\Omega$ sang một **không gian đích (target space)** $\mathcal{T}$ (thường là $\mathbb{R}$ hoặc $\mathbb{R}^D$):

$$X : \Omega \to \mathcal{T}$$

Chú ý tinh tế về khái niệm: Biến ngẫu nhiên $X$ *không phải* là một biến đại số thay đổi ngẫu nhiên, mà là một **hàm tất định** biến đổi các kết cục trong $\Omega$ thành con số hoặc vector. Xác suất để $X$ nhận giá trị rơi vào tập con $S \subseteq \mathcal{T}$ được cảm sinh trực tiếp từ độ đo gốc $P$ thông qua tạo ảnh $X^{-1}(S) = \{\omega \in \Omega : X(\omega) \in S\}$:

$$P_X(S) = P(X \in S) = P\big(\{\omega \in \Omega : X(\omega) \in S\}\big) = P\big(X^{-1}(S)\big)$$

Trong Học máy, ta thường làm việc trực tiếp trên không gian đích $\mathcal{T}$ (như không gian đặc trưng $\mathbb{R}^D$) và ẩn đi không gian mẫu gốc $\Omega$. Theo quy ước ký hiệu nhất quán của sách *MML*: chữ hoa $X, Y$ chỉ biến ngẫu nhiên, chữ thường $x, y$ chỉ giá trị cụ thể (trạng thái — state) mà biến nhận được, và $p(x)$ viết gọn cho phân phối (PMF hoặc PDF) của $X$ tại $x$.

---

## 5.2 Xác suất Rời rạc và Xác suất Liên tục

### 5.2.1 Phân phối Rời rạc (PMF) và Phân phối Đồng thời

Khi không gian đích $\mathcal{T}$ là hữu hạn hoặc đếm được, $X$ là **biến ngẫu nhiên rời rạc (discrete random variable)**. Phân phối của $X$ được mô tả hoàn toàn bởi **hàm khối xác suất (Probability Mass Function — PMF)** $P(X = x)$ thỏa mãn $P(X = x) \in [0, 1]$ và $\sum_{x \in \mathcal{T}} P(X = x) = 1$.

Với hai biến ngẫu nhiên rời rạc $X$ (nhận giá trị $x_i$, $i=1,\dots,M$) và $Y$ (nhận giá trị $y_j$, $j=1,\dots,K$), **xác suất đồng thời (joint probability)** $p(x_i, y_j) = P(X = x_i, Y = y_j)$ có thể được tổ chức thành một bảng hai chiều kích thước $M \times K$. Tổng theo hàng cho ra **xác suất biên (marginal probability)** $p(x_i) = \sum_{j=1}^{K} p(x_i, y_j)$, và tổng theo cột cho ra $p(y_j) = \sum_{i=1}^{M} p(x_i, y_j)$. **Xác suất có điều kiện (conditional probability)** của $Y = y_j$ khi đã biết $X = x_i$ (với $p(x_i) > 0$) được định nghĩa là:

$$p(y_j \mid x_i) = \frac{p(x_i, y_j)}{p(x_i)}$$

### 5.2.2 Phân phối Liên tục (PDF & CDF) và Nghịch lý Điểm Đơn

Khi $\mathcal{T} = \mathbb{R}^D$, ta làm việc với **biến ngẫu nhiên liên tục (continuous random variable)**. Một hàm $f : \mathbb{R}^D \to \mathbb{R}$ được gọi là **hàm mật độ xác suất (Probability Density Function — PDF)** nếu thỏa mãn hai điều kiện:

1. Không âm tại mọi điểm: $f(x) \ge 0$ với mọi $x \in \mathbb{R}^D$.
2. Tích phân trên toàn miền bằng $1$: $\int_{\mathbb{R}^D} f(x)\,dx = 1$.

Khi đó, xác suất để biến ngẫu nhiên liên tục $X$ rơi vào một miền đo được $A \subseteq \mathbb{R}^D$ (ví dụ khoảng $[a, b] \subset \mathbb{R}$) là tích phân của hàm mật độ trên miền đó:

$$P(a \le X \le b) = \int_{a}^{b} f(x)\,dx$$

**Hàm phân phối tích lũy (Cumulative Distribution Function — CDF)** của vector ngẫu nhiên $X = [X_1, \dots, X_D]^\top$ được định nghĩa là:

$$F_X(x_1, \dots, x_D) = P(X_1 \le x_1, \dots, X_D \le x_D) = \int_{-\infty}^{x_1} \cdots \int_{-\infty}^{x_D} f(t_1, \dots, t_D)\,dt_D \cdots dt_1$$

Với trường hợp một chiều và hàm mật độ liên tục, theo Định lý Cơ bản của Giải tích, $f(x) = \frac{d}{dx} F_X(x)$.

Một khác biệt cốt lõi giữa biến rời rạc và biến liên tục thường gây nhầm lẫn trong Học máy:

| Đặc tính | Biến rời rạc (PMF) | Biến liên tục (PDF) |
| :--- | :--- | :--- |
| Giá trị tại một điểm $x$ | $P(X = x)$ là xác suất thực sự | $f(x)$ là **mật độ**, không phải xác suất |
| Miền giá trị của hàm | $0 \le P(X = x) \le 1$ | $f(x) \ge 0$, hoàn toàn có thể **lớn hơn $1$** |
| Xác suất tại đúng một điểm | Có thể dương ($P(X=x) > 0$) | Luôn bằng $0$: $P(X=x) = \int_x^x f(t)\,dt = 0$ |
| Điều kiện chuẩn hóa | $\sum_{x} P(X = x) = 1$ | $\int_{\mathbb{R}^D} f(x)\,dx = 1$ |

Ví dụ kinh điển: Phân phối đều trên đoạn $[0, 0.2]$ có mật độ $f(x) = 5 > 1$ với mọi $x \in [0, 0.2]$ nhưng tích phân $\int_0^{0.2} 5\,dx = 1$ vẫn bảo toàn tuyệt đối. Hệ quả trực tiếp trong Học máy là khi tính **log-likelihood** của mô hình liên tục (như hồi quy tuyến tính hay Normalizing Flows), giá trị $\log p(x)$ có thể dương tùy ý khi phương sai tiến về $0$ — nguyên nhân gây ra hiện tượng **kỳ dị mật độ (density singularity)** trong Gaussian Mixture Models mà ta sẽ phân tích ở Chương 8.

---

## 5.3 Luật Tổng, Luật Tích và Định lý Bayes

Toàn bộ suy luận xác suất — dù trong mô hình đồ thị phức tạp đến đâu — đều chỉ dựa vào đúng hai quy tắc cơ bản. Với mọi cặp biến ngẫu nhiên $(X, Y)$ (có thể là vector nhiều chiều):

### 5.3.1 Luật Tổng (Sum Rule / Biên hóa — Marginalization)

Để thu được phân phối biên $p(x)$ từ phân phối đồng thời $p(x, y)$, ta cộng (hoặc tích phân) loại bỏ toàn bộ các trạng thái có thể có của biến $Y$:

$$p(x) = \begin{cases} \displaystyle\sum_{y \in \mathcal{Y}} p(x, y) & \text{nếu } Y \text{ rời rạc} \\[10pt] \displaystyle\int_{\mathcal{Y}} p(x, y)\,dy & \text{nếu } Y \text{ liên tục} \end{cases}$$

### 5.3.2 Luật Tích (Product Rule)

Phân phối đồng thời luôn có thể phân rã thành tích của phân phối có điều kiện và phân phối biên theo hai cách đối xứng:

$$p(x, y) = p(y \mid x)\,p(x) = p(x \mid y)\,p(y)$$

Áp dụng quy nạp Luật Tích cho chuỗi $T$ biến ngẫu nhiên $x_1, \dots, x_T$ cho ta **Quy tắc Dây chuyền Xác suất (Chain Rule of Probability)**:

$$p(x_1, x_2, \dots, x_T) = p(x_1)\prod_{t=2}^{T} p(x_t \mid x_1, \dots, x_{t-1})$$

Đây chính là nền tảng toán học của mọi mô hình ngôn ngữ tự hồi quy (Autoregressive LLMs) như GPT, Claude hay Gemini.

### 5.3.3 Định lý Bayes (Bayes' Theorem)

Bằng cách cho hai vế của Luật Tích bằng nhau ($p(x \mid y)p(y) = p(y \mid x)p(x)$) và giả sử $p(y) > 0$, ta thu được **Định lý Bayes**:

$$p(x \mid y) = \frac{p(y \mid x)\,p(x)}{p(y)} = \frac{p(y \mid x)\,p(x)}{\displaystyle\int p(y \mid x')\,p(x')\,dx'}$$

Trong Học máy xác suất, nếu $x$ là biến ẩn hoặc vector tham số mô hình chưa quan sát được (thường ký hiệu là $\theta$ hoặc $z$) và $y$ là dữ liệu quan sát được (thường ký hiệu là $\mathcal{D}$), bốn thành phần của Định lý Bayes mang ý nghĩa vật lý và thống kê rành mạch:

1. **Tiên nghiệm (Prior) $p(x)$:** Tri thức hoặc giả định ban đầu về biến ẩn $x$ *trước khi* quan sát bất kỳ dữ liệu nào. Tiên nghiệm mã hóa các ràng buộc quy nạp (inductive bias), chẳng hạn tham số nên có độ lớn nhỏ hay trơn.
2. **Hợp lý (Likelihood) $p(y \mid x)$:** Mô hình sinh thuận (forward generative model), mô tả mức độ phù hợp của dữ liệu quan sát $y$ với một giá trị tham số $x$ cụ thể. Lưu ý cực kỳ quan trọng: *khi cố định dữ liệu $y$ và xem $p(y \mid x)$ như một hàm của $x$, hàm hợp lý KHÔNG phải là một phân phối xác suất theo $x$* (tích phân $\int p(y \mid x)\,dx$ nói chung không bằng $1$).
3. **Hậu nghiệm (Posterior) $p(x \mid y)$:** Phân phối xác suất được cập nhật về biến ẩn $x$ *sau khi* đã quan sát dữ liệu $y$. Đây là mục tiêu tối thượng của suy luận Bayes vì nó giữ lại trọn vẹn cả giá trị ước lượng lẫn độ bất định.
4. **Bằng chứng / Hợp lý Biên (Evidence / Marginal Likelihood) $p(y)$:** Tích phân theo Luật Tổng và Luật Tích:
   $$p(y) = \mathbb{E}_{x \sim p(x)}[p(y \mid x)] = \int p(y \mid x)\,p(x)\,dx$$
   Về mặt hình thức, $p(y)$ là hằng số chuẩn hóa (độc lập với $x$) đảm bảo $\int p(x \mid y)\,dx = 1$. Nhưng về mặt chọn mô hình (Chương 7), $p(y)$ đóng vai trò thước đo trung tâm định lượng nguyên lý Dao cạo Occam (Bayesian Occam's Razor). Do việc tính tích phân nhiều chiều $\int p(y \mid x)p(x)\,dx$ thường không có nghiệm giải tích (intractable), phần lớn nghiên cứu suy luận hiện đại (MCMC, Variational Inference, Laplace Approximation) xoay quanh bài toán xấp xỉ $p(y)$ và $p(x \mid y)$.

Định lý Bayes do đó được mệnh danh là công cụ **đảo ngược quan hệ nhân quả (inverting the generative process)**: từ mô hình thuận $x \to y$ (nguyên nhân $\to$ hệ quả), ta suy ngược lại $y \to x$ (từ dữ liệu quan sát suy ra nguyên nhân/tham số ẩn).

---

## 5.4 Thống kê Tóm tắt, Hiệp phương sai và Tính Độc lập

### 5.4.1 Kỳ vọng, Trung bình, Phương sai và Hiệp phương sai

Thay vì thao tác với toàn bộ hàm mật độ, ta thường tóm tắt đặc trưng hình học của phân phối thông qua các mô-men (moments).

**Kỳ vọng (Expected Value):** Với hàm $g : \mathbb{R}^D \to \mathbb{R}$ và biến ngẫu nhiên $X$, kỳ vọng của $g(X)$ được định nghĩa là:

$$\mathbb{E}_X[g(x)] = \begin{cases} \displaystyle\int_{\mathbb{R}^D} g(x)\,p(x)\,dx & \text{nếu } X \text{ liên tục} \\[10pt] \displaystyle\sum_{x \in \mathcal{X}} g(x)\,p(x) & \text{nếu } X \text{ rời rạc} \end{cases}$$

Kỳ vọng là một **toán tử tuyến tính (linear operator)**: với mọi hằng số $a, b \in \mathbb{R}$ và hai hàm $g, h$:

$$\mathbb{E}[a g(x) + b h(x)] = a\,\mathbb{E}[g(x)] + b\,\mathbb{E}[h(x)]$$

Khi $g(x) = x$, ta thu được **vector trung bình (mean vector)** $\mu = \mathbb{E}_X[x] = [\mathbb{E}[x_1], \dots, \mathbb{E}[x_D]]^\top \in \mathbb{R}^D$. Ngoài trung bình, hai đại lượng định tâm khác là **trung vị (median)** — giá trị chia đôi diện tích mật độ (vững trước ngoại lai — outliers) — và **yếu vị (mode)** — cực đại toàn cục $\arg\max_x p(x)$ (tương ứng với ước lượng MAP).

**Hiệp phương sai (Covariance) và Ma trận Hiệp phương sai:** Cho hai vector ngẫu nhiên $X \in \mathbb{R}^D$ và $Y \in \mathbb{R}^E$. Hiệp phương sai giữa chúng là một ma trận kích thước $D \times E$:

$$\text{Cov}[x, y] = \mathbb{E}\big[(x - \mathbb{E}[x])(y - \mathbb{E}[y])^\top\big] = \mathbb{E}[xy^\top] - \mathbb{E}[x]\mathbb{E}[y]^\top$$

Chú ý tính đối xứng chuyển vị: $\text{Cov}[x, y] = \text{Cov}[y, x]^\top$. Khi $Y = X$, ta thu được **ma trận hiệp phương sai (covariance matrix / variance)** của $X$:

$$\mathbb{V}_X[x] = \text{Cov}[x, x] = \mathbb{E}\big[(x - \mu)(x - \mu)^\top\big] = \begin{bmatrix} \mathbb{V}[x_1] & \text{Cov}[x_1, x_2] & \cdots & \text{Cov}[x_1, x_D] \\ \text{Cov}[x_2, x_1] & \mathbb{V}[x_2] & \cdots & \text{Cov}[x_2, x_D] \\ \vdots & \vdots & \ddots & \vdots \\ \text{Cov}[x_D, x_1] & \text{Cov}[x_D, x_2] & \cdots & \mathbb{V}[x_D] \end{bmatrix}$$

Ma trận hiệp phương sai $\Sigma = \mathbb{V}[x] \in \mathbb{R}^{D \times D}$ luôn là ma trận **đối xứng và nửa xác định dương (symmetric positive semidefinite)**, bởi với mọi vector $v \in \mathbb{R}^D$:

$$v^\top \Sigma v = v^\top \mathbb{E}\big[(x - \mu)(x - \mu)^\top\big] v = \mathbb{E}\big[(v^\top(x - \mu))^2\big] = \mathbb{V}[v^\top x] \ge 0$$

**Hệ số Tương quan Pearson (Correlation):** Chuẩn hóa hiệp phương sai bằng độ lệch chuẩn $\sigma_x = \sqrt{\mathbb{V}[x]}$, $\sigma_y = \sqrt{\mathbb{V}[y]}$ cho đại lượng bất biến theo tỷ lệ đo lường $\text{corr}[x, y] \in [-1, 1]$:

$$\text{corr}[x, y] = \frac{\text{Cov}[x, y]}{\sqrt{\mathbb{V}[x]\mathbb{V}[y]}}$$

### 5.4.2 Thống kê Thực nghiệm và Ba Cách Biểu diễn Phương sai

Khi chỉ có tập dữ liệu mẫu gồm $N$ quan sát độc lập cùng phân phối (i.i.d.) $\{x_1, \dots, x_N\} \subset \mathbb{R}^D$, ta ước lượng trung bình và hiệp phương sai bằng **thống kê thực nghiệm (empirical statistics)**:

$$\bar{x} = \frac{1}{N}\sum_{n=1}^{N} x_n, \qquad \Sigma_{\text{emp}} = \frac{1}{N}\sum_{n=1}^{N} (x_n - \bar{x})(x_n - \bar{x})^\top$$

Lưu ý tinh tế về **độ chệch (bias)**: Ước lượng hợp lý cực đại $\Sigma_{\text{emp}}$ chia cho $N$ bị chệch xuống dưới bởi $\mathbb{E}[\Sigma_{\text{emp}}] = \frac{N-1}{N}\Sigma$, vì ta đã dùng chính mẫu để ước lượng $\bar{x}$ (mất $1$ bậc tự do). Để có ước lượng không chệch (unbiased sample covariance), ta áp dụng **hiệu chỉnh Bessel** chia cho $N - 1$: $S = \frac{1}{N-1}\sum_{n=1}^N (x_n - \bar{x})(x_n - \bar{x})^\top$.

Một kết quả rất đáng nhớ trong *MML* (Mục 6.4.3) là **ba biểu thức tương đương của phương sai** cho biến một chiều $X$:

1. *Định nghĩa kỳ vọng độ lệch bình phương:* $\mathbb{V}[x] = \mathbb{E}[(x - \mu)^2]$.
2. *Hiệu của mô-men bậc hai và bình phương mô-men bậc nhất:* $\mathbb{V}[x] = \mathbb{E}[x^2] - (\mathbb{E}[x])^2$. (Dù gọn về đại số, công thức này dễ bị **triệt tiêu thảm khốc — catastrophic cancellation** trong số học dấu phẩy động IEEE 754 khi $\mathbb{E}[x^2]$ rất lớn và gần bằng $(\mathbb{E}[x])^2$; thuật toán Welford được dùng trong thực tế để tính trực tuyến ổn định số học).
3. *Khoảng cách bình phương trung bình giữa mọi cặp mẫu độc lập:* Nếu $X$ và $Y$ độc lập và cùng phân phối với $p(x)$, thì:
   $$\mathbb{V}[x] = \frac{1}{2}\mathbb{E}_{X, Y}\big[(x - y)^2\big]$$
   Biểu thức thứ ba mở đường cho các ước lượng phương sai theo cặp và các hạt nhân (kernels) khoảng cách trong học máy phi tham số.

### 5.4.3 Biến đổi Affine, Tính Độc lập và Độc lập Có điều kiện

Cho vector ngẫu nhiên $X \in \mathbb{R}^D$ với trung bình $\mu$ và hiệp phương sai $\Sigma$, ma trận $A \in \mathbb{R}^{K \times D}$ và vector dịch chuyển $b \in \mathbb{R}^K$. Xét biến đổi affine $Y = AX + b$. Nhờ tính tuyến tính của kỳ vọng, ta có hai công thức vàng dùng xuyên suốt từ PCA tới Kalman Filter:

$$\mathbb{E}[AX + b] = A\mathbb{E}[X] + b = A\mu + b$$

$$\mathbb{V}[AX + b] = \mathbb{E}\big[(AX - A\mu)(AX - A\mu)^\top\big] = A\mathbb{E}\big[(X - \mu)(X - \mu)^\top\big]A^\top = A\Sigma A^\top$$

Với hai biến ngẫu nhiên bất kỳ $X, Y$:

$$\mathbb{E}[X + Y] = \mathbb{E}[X] + \mathbb{E}[Y], \qquad \mathbb{V}[X + Y] = \mathbb{V}[X] + \mathbb{V}[Y] + \text{Cov}[X, Y] + \text{Cov}[Y, X]$$

**Độc lập Thống kê (Statistical Independence):** Hai biến ngẫu nhiên $X, Y$ là độc lập ($X \perp\!\!\!\perp Y$) khi và chỉ khi phân phối đồng thời tách thành tích các phân phối biên:

$$p(x, y) = p(x)\,p(y) \iff p(y \mid x) = p(y) \text{ và } p(x \mid y) = p(x)$$

Nếu $X \perp\!\!\!\perp Y$ thì chắc chắn $\text{Cov}[X, Y] = 0$ và $\mathbb{V}[X + Y] = \mathbb{V}[X] + \mathbb{V}[Y]$. Tuy nhiên **chiều ngược lại KHÔNG đúng**: hiệp phương sai bằng $0$ chỉ đo lường sự vắng mặt của tương quan *tuyến tính*. Ví dụ kinh điển trong *MML*: cho $X \sim \mathcal{N}(0, 1)$ và $Y = X^2$; ta có $\text{Cov}[X, Y] = \mathbb{E}[X^3] - \mathbb{E}[X]\mathbb{E}[X^2] = 0 - 0 = 0$, nhưng $Y$ phụ thuộc tất định tuyệt đối vào $X$! Ngoại lệ quan trọng duy nhất là khi $(X, Y)$ tuân theo phân phối **chuẩn đồng thời (jointly Gaussian)**, lúc đó $\text{Cov}[X, Y] = 0 \iff X \perp\!\!\!\perp Y$.

**Độc lập Có điều kiện (Conditional Independence):** $X$ và $Y$ độc lập có điều kiện khi biết $Z$ (ký hiệu $X \perp\!\!\!\perp Y \mid Z$) khi và chỉ khi:

$$p(x, y \mid z) = p(x \mid z)\,p(y \mid z) \quad \forall z \text{ với } p(z) > 0$$

Tương đương, $p(x \mid y, z) = p(x \mid z)$: một khi đã biết $Z$, việc biết thêm $Y$ không cung cấp bất kỳ thông tin mới nào về $X$. Khái niệm này là xương sống của toàn bộ Mô hình Đồ thị Có hướng (Bayesian Networks), chuỗi Markov và giả định i.i.d. có điều kiện trong suy luận Bayes ($y_1, \dots, y_N$ độc lập có điều kiện khi biết tham số $\theta$).

### 5.4.4 Tích vô hướng Biến Ngẫu nhiên và Hình học Thông tin

Trong không gian các biến ngẫu nhiên có trung bình $0$ và phương sai hữu hạn, phép toán $\langle X, Y \rangle = \text{Cov}[X, Y]$ thỏa mãn mọi tiên đề của một tích vô hướng (Chương 2): đối xứng, song tuyến tính và xác định dương ($\langle X, X \rangle = \mathbb{V}[X] \ge 0$). Chuẩn cảm sinh chính là độ lệch chuẩn $\|X\| = \sqrt{\mathbb{V}[X]}$, và cosin góc giữa hai biến ngẫu nhiên chính là hệ số tương quan Pearson:

$$\cos \theta = \frac{\langle X, Y \rangle}{\|X\|\|Y\|} = \frac{\text{Cov}[X, Y]}{\sqrt{\mathbb{V}[X]\mathbb{V}[Y]}} = \text{corr}[X, Y]$$

Do đó, hai biến ngẫu nhiên không tương quan đồng nghĩa với hai vector **trực giao** trong không gian Hilbert $L^2$. Tuy nhiên, sách *MML* cũng nhấn mạnh một cảnh báo sâu sắc: để đo "khoảng cách" giữa hai **phân phối xác suất** $p$ và $q$ (vốn nằm trên một đa tạp thống kê — *statistical manifold* — chịu ràng buộc $p(x) \ge 0$ và $\int p(x)\,dx = 1$), khoảng cách Euclid không phù hợp. Thay vào đó, **Hình học Thông tin (Information Geometry)** sử dụng **phân kỳ Kullback–Leibler (KL Divergence)**:

$$\mathrm{KL}(p \,\|\, q) = \int p(x)\log\frac{p(x)}{q(x)}\,dx = \mathbb{E}_{x \sim p}\left[\log\frac{p(x)}{q(x)}\right] \ge 0$$

KL divergence không đối xứng ($\mathrm{KL}(p\|q) \neq \mathrm{KL}(q\|p)$) nhưng đạt giá trị $0$ khi và chỉ khi $p = q$ hầu khắp nơi, và đóng vai trò hàm mất mát nền tảng trong Cross-Entropy, Variational Inference (ELBO) và Natural Gradient Descent.

---

## 5.5 Phân phối Chuẩn Đa biến (Multivariate Gaussian Distribution)

Phân phối Chuẩn (Gaussian / Normal) là phân phối quan trọng bậc nhất trong toàn bộ Học máy và Thống kê. Sức mạnh của nó đến từ ba trụ cột: (i) **Định lý Giới hạn Trung tâm (Central Limit Theorem)** đảm bảo tổng của nhiều biến ngẫu nhiên độc lập có xu hướng hội tụ về Gaussian; (ii) **Entropy cực đại (Maximum Entropy)** — trong mọi phân phối trên $\mathbb{R}^D$ có cùng trung bình $\mu$ và ma trận hiệp phương sai $\Sigma$, phân phối Gaussian đạt entropy lớn nhất (áp đặt ít giả định ẩn nhất); và (iii) **Tính đóng giải tích tuyệt vời** dưới mọi phép toán biên hóa, điều kiện hóa, nhân mật độ và biến đổi tuyến tính.

### 5.5.1 Hàm Mật độ Chuẩn Đa biến

Một vector ngẫu nhiên $x \in \mathbb{R}^D$ tuân theo **phân phối chuẩn đa biến** $\mathcal{N}(x \mid \mu, \Sigma)$ với vector trung bình $\mu \in \mathbb{R}^D$ và ma trận hiệp phương sai đối xứng xác định dương $\Sigma \in \mathbb{R}^{D \times D}$ ($\Sigma \succ 0$) có hàm mật độ xác suất:

$$p(x \mid \mu, \Sigma) = (2\pi)^{-D/2} |\Sigma|^{-1/2} \exp\left(-\frac{1}{2}(x - \mu)^\top \Sigma^{-1}(x - \mu)\right)$$

Trong đó:
- Đại lượng $\Delta(x, \mu) = \sqrt{(x - \mu)^\top \Sigma^{-1}(x - \mu)}$ là **khoảng cách Mahalanobis** từ $x$ đến tâm $\mu$. Các đường đồng mức (iso-density contours) nơi mật độ bằng hằng số là các **siêu elip (hyper-ellipsoids)** có các trục chính hướng theo các vector riêng $u_i$ của $\Sigma$ và độ dài bán trục tỷ lệ với $\sqrt{\lambda_i}$ (căn bậc hai trị riêng tương ứng).
- Ma trận nghịch đảo $\Lambda = \Sigma^{-1}$ được gọi là **ma trận độ chính xác (precision matrix)**.
- Khi $\mu = 0$ và $\Sigma = I_D$, ta có **phân phối chuẩn tắc đa biến (standard normal distribution)** $\mathcal{N}(0, I_D)$.

### 5.5.2 Công thức Biên hóa và Điều kiện hóa Chính xác

Xét vector ngẫu nhiên phân hoạch thành hai khối $x = \begin{bmatrix} x_a \\ x_b \end{bmatrix} \in \mathbb{R}^{D_a + D_b}$ tuân theo phân phối chuẩn đồng thời:

$$p(x_a, x_b) = \mathcal{N}\!\left(\begin{bmatrix} x_a \\ x_b \end{bmatrix} \;\middle|\; \begin{bmatrix} \mu_a \\ \mu_b \end{bmatrix},\; \begin{bmatrix} \Sigma_{aa} & \Sigma_{ab} \\ \Sigma_{ba} & \Sigma_{bb} \end{bmatrix}\right)$$

với $\Sigma_{ba} = \Sigma_{ab}^\top$, $\Sigma_{aa} \in \mathbb{R}^{D_a \times D_a}$ và $\Sigma_{bb} \in \mathbb{R}^{D_b \times D_b}$ xác định dương.

**1. Phân phối Biên (Marginal Distribution):** Mọi phân phối biên của một phân phối chuẩn đa biến đều là phân phối chuẩn, thu được đơn giản bằng cách *cắt đúng khối tương ứng* của vector trung bình và ma trận hiệp phương sai:

$$p(x_a) = \int p(x_a, x_b)\,dx_b = \mathcal{N}(x_a \mid \mu_a, \Sigma_{aa})$$

$$p(x_b) = \int p(x_a, x_b)\,dx_a = \mathcal{N}(x_b \mid \mu_b, \Sigma_{bb})$$

**2. Phân phối Có điều kiện (Conditional Distribution):** Khi quan sát được giá trị cụ thể của khối $x_b$, phân phối có điều kiện $p(x_a \mid x_b)$ cũng là một phân phối chuẩn chính xác:

$$p(x_a \mid x_b) = \mathcal{N}(x_a \mid \mu_{a|b},\, \Sigma_{a|b})$$

trong đó trung bình và hiệp phương sai có điều kiện được cho bởi:

$$\mu_{a|b} = \mu_a + \Sigma_{ab}\Sigma_{bb}^{-1}(x_b - \mu_b)$$

$$\Sigma_{a|b} = \Sigma_{aa} - \Sigma_{ab}\Sigma_{bb}^{-1}\Sigma_{ba}$$

Hãy chú ý hai đặc tính hình học và thống kê cực kỳ quan trọng của cặp công thức này:
- Trung bình có điều kiện $\mu_{a|b}$ là một **hàm tuyến tính của phần dư quan sát** $(x_b - \mu_b)$, với ma trận khuếch đại $K = \Sigma_{ab}\Sigma_{bb}^{-1}$ (chính là **Kalman Gain** trong bộ lọc Kalman và là toán tử hồi quy trong Gaussian Processes!).
- Hiệp phương sai có điều kiện $\Sigma_{a|b}$ **hoàn toàn độc lập với giá trị cụ thể của $x_b$**, và luôn nhỏ hơn hoặc bằng hiệp phương sai biên $\Sigma_{aa}$ theo thứ tự Loewner ($\Sigma_{aa} - \Sigma_{a|b} = \Sigma_{ab}\Sigma_{bb}^{-1}\Sigma_{ba} \succeq 0$). Nói cách khác, việc quan sát thêm thông tin $x_b$ *luôn làm giảm (hoặc giữ nguyên) độ bất định* về $x_a$.

:::concept Giải phẫu Công thức Điều kiện hóa Gaussian qua Phần bù Schur & Ma trận Độ chính xác
Làm thế nào để chứng minh gọn gàng hai công thức $\mu_{a|b}$ và $\Sigma_{a|b}$ mà không cần tính tích phân phức tạp? Chìa khóa nằm ở **khai triển khối phần bù Schur (Schur Complement)** và kỹ thuật **hoàn chỉnh bình phương (completing the square)** trên dạng toàn phương bậc hai trong số mũ.

Xét ma trận độ chính xác phân khối $\Lambda = \Sigma^{-1} = \begin{bmatrix} \Lambda_{aa} & \Lambda_{ab} \\ \Lambda_{ba} & \Lambda_{bb} \end{bmatrix}$. Theo công thức nghịch đảo ma trận phân khối:

$$\Lambda_{aa} = \big(\Sigma_{aa} - \Sigma_{ab}\Sigma_{bb}^{-1}\Sigma_{ba}\big)^{-1} = \Sigma_{a|b}^{-1}, \qquad \Lambda_{ab} = -\Lambda_{aa}\Sigma_{ab}\Sigma_{bb}^{-1}$$

Đặt $\Delta_a = x_a - \mu_a$ và $\Delta_b = x_b - \mu_b$. Khi cố định $x_b$, phần số mũ của $p(x_a \mid x_b) \propto p(x_a, x_b)$ chỉ giữ lại các hạng tử phụ thuộc vào $x_a$:

$$-\frac{1}{2}\big(\Delta_a^\top \Lambda_{aa}\Delta_a + 2\Delta_a^\top \Lambda_{ab}\Delta_b + \text{const}(x_b)\big)$$

Hoàn chỉnh bình phương theo $\Delta_a$, biểu thức bậc hai theo $x_a$ phải có dạng $-\frac{1}{2}(x_a - \mu_{a|b})^\top \Sigma_{a|b}^{-1}(x_a - \mu_{a|b})$. So sánh hệ số bậc hai và bậc nhất theo $x_a$ ngay lập tức cho:
1. Ma trận độ chính xác có điều kiện: $\Sigma_{a|b}^{-1} = \Lambda_{aa} \implies \Sigma_{a|b} = \Lambda_{aa}^{-1} = \Sigma_{aa} - \Sigma_{ab}\Sigma_{bb}^{-1}\Sigma_{ba}$ (đây chính là **phần bù Schur** của khối $\Sigma_{bb}$ trong $\Sigma$).
2. Trung bình có điều kiện: $\Sigma_{a|b}^{-1}(\mu_{a|b} - \mu_a) = -\Lambda_{ab}(x_b - \mu_b) \implies \mu_{a|b} = \mu_a - \Lambda_{aa}^{-1}\Lambda_{ab}(x_b - \mu_b) = \mu_a + \Sigma_{ab}\Sigma_{bb}^{-1}(x_b - \mu_b)$.

Quan sát song đối (duality) thú vị giữa hai biểu diễn:
- **Biên hóa** cực kỳ đơn giản trong biểu diễn **Hiệp phương sai $\Sigma$** (chỉ việc xóa hàng và cột của biến cần biên hóa), nhưng phải lấy phần bù Schur nếu biểu diễn bằng độ chính xác $\Lambda$.
- **Điều kiện hóa** ngược lại cực kỳ đơn giản trong biểu diễn **Độ chính xác $\Lambda$** (chỉ việc cắt khối $\Lambda_{aa}$), nhưng phải lấy phần bù Schur nếu biểu diễn bằng hiệp phương sai $\Sigma$. Đặc biệt, $\Lambda_{ij} = 0 \iff X_i \perp\!\!\!\perp X_j \mid X_{\setminus \{i,j\}}$ (nền tảng của Gaussian Graphical Models / Markov Random Fields).
:::

### 5.5.3 Tích hai Mật độ Gaussian, Tổng, Biến đổi Tuyến tính và Hỗn hợp Gaussian

**1. Tích của hai hàm mật độ Gaussian:** Khi áp dụng Định lý Bayes với tiên nghiệm Gaussian và hợp lý Gaussian (như trong Hồi quy Tuyến tính Bayes ở Chương 7), ta cần nhân hai hàm mật độ Gaussian trên cùng biến $x$:

$$\mathcal{N}(x \mid a, A)\,\mathcal{N}(x \mid b, B) = c\,\mathcal{N}(x \mid c_\mu, C)$$

Kết quả là một hàm mật độ Gaussian mới (nhân với hằng số chuẩn hóa $c$), trong đó **ma trận độ chính xác cộng dồn trực tiếp** và trung bình mới là trung bình có trọng số theo độ chính xác:

$$C = (A^{-1} + B^{-1})^{-1}, \qquad c_\mu = C(A^{-1}a + B^{-1}b)$$

và hệ số tỷ lệ chuẩn hóa chính là một hàm mật độ Gaussian theo hiệu trung bình:

$$c = \mathcal{N}(a \mid b, A + B) = (2\pi)^{-D/2}|A + B|^{-1/2}\exp\!\left(-\frac{1}{2}(a - b)^\top(A + B)^{-1}(a - b)\right)$$

Chú ý: Tích hai mật độ Gaussian tỷ lệ với một mật độ Gaussian nhưng *bản thân nó không có tích phân bằng $1$* cho tới khi chia cho $c$. Hằng số $c$ này lại chính là **Marginal Likelihood** xuất hiện trong suy luận Bayes!

**2. Tổng và Biến đổi Tuyến tính / Affine:**
- Nếu $X \sim \mathcal{N}(\mu_x, \Sigma_x)$ và $Y \sim \mathcal{N}(\mu_y, \Sigma_y)$ độc lập, thì tổ hợp tuyến tính $aX + bY$ tuân theo:
  $$aX + bY \sim \mathcal{N}(a\mu_x + b\mu_y,\, a^2\Sigma_x + b^2\Sigma_y)$$
- Nếu $X \sim \mathcal{N}(\mu, \Sigma)$, thì với mọi ma trận $A \in \mathbb{R}^{M \times D}$ và vector $b \in \mathbb{R}^M$, biến đổi affine $Y = AX + b$ vẫn là Gaussian:
  $$Y \sim \mathcal{N}(A\mu + b,\, A\Sigma A^\top)$$
- Ngược lại, nếu $y \in \mathbb{R}^M$ có phân phối $p(y) = \mathcal{N}(y \mid Ax, \Sigma)$ với ma trận $A \in \mathbb{R}^{M \times N}$ hạng cột đầy đủ ($M \ge N$), ta sử dụng giả nghịch đảo trái $A^+ = (A^\top A)^{-1}A^\top$ để thu được phân phối tương ứng của $x$:
  $$p(x) = \mathcal{N}\!\left(x \;\middle|\; (A^\top A)^{-1}A^\top y,\; (A^\top A)^{-1}A^\top \Sigma A (A^\top A)^{-1}\right)$$

**3. Hỗn hợp Gaussian và Luật Tổng Phương sai (Law of Total Variance):** Khác với tổng hai biến ngẫu nhiên, **hỗn hợp hai mật độ Gaussian** $p(x) = \alpha\,\mathcal{N}(x \mid \mu_1, \sigma_1^2) + (1 - \alpha)\,\mathcal{N}(x \mid \mu_2, \sigma_2^2)$ (với $\alpha \in [0, 1]$) nói chung **không còn là phân phối Gaussian** (có thể đa đỉnh — multimodal). Theo Định lý 6.12 trong *MML*, trung bình và phương sai của hỗn hợp này vẫn tính được ở dạng đóng:

$$\mathbb{E}[x] = \alpha\mu_1 + (1 - \alpha)\mu_2$$

$$\mathbb{V}[x] = \underbrace{\big[\alpha\sigma_1^2 + (1 - \alpha)\sigma_2^2\big]}_{\text{Kỳ vọng phương sai nội cụm}} + \underbrace{\big[\alpha\mu_1^2 + (1 - \alpha)\mu_2^2 - (\alpha\mu_1 + (1 - \alpha)\mu_2)^2\big]}_{\text{Phương sai của trung bình có điều kiện}}$$

Đây là một trường hợp đặc biệt trực quan của **Luật Tổng Phương sai (Law of Total Variance)**:

$$\mathbb{V}_X[x] = \mathbb{E}_Y\big[\mathbb{V}_X[x \mid y]\big] + \mathbb{V}_Y\big[\mathbb{E}_X[x \mid y]\big]$$

### 5.5.4 Lấy mẫu từ Phân phối Chuẩn Đa biến (Cholesky & Reparameterization Trick)

Để sinh mẫu $y \sim \mathcal{N}(\mu, \Sigma)$ trên máy tính, ta thực hiện ba bước:
1. Sinh các số giả ngẫu nhiên đều $u_1, u_2 \sim \mathcal{U}[0, 1]$.
2. Biến đổi sang chuẩn tắc một chiều độc lập bằng **phép biến đổi Box–Müller** ($z_1 = \sqrt{-2\ln u_1}\cos(2\pi u_2)$, $z_2 = \sqrt{-2\ln u_1}\sin(2\pi u_2)$) và ghép thành vector $z \sim \mathcal{N}(0, I_D)$.
3. Vì $\Sigma \succ 0$, áp dụng **phân tích Cholesky** (Chương 3) để tìm ma trận tam giác dưới $L$ sao cho $LL^\top = \Sigma$, sau đó tính:

$$y = \mu + Lz \implies \mathbb{E}[y] = \mu,\quad \mathbb{V}[y] = L I_D L^\top = LL^\top = \Sigma$$

Kỹ thuật tách nguồn ngẫu nhiên $z \sim \mathcal{N}(0, I_D)$ ra khỏi các tham số tất định $(\mu, L)$ này chính là **Thủ thuật Tái tham số hóa (Reparameterization Trick)** nổi tiếng trong Variational Autoencoders (Kingma & Welling, 2014), cho phép lan truyền ngược gradient $\nabla_{\mu, L} y$ xuyên qua nút lấy mẫu ngẫu nhiên!

---

## 5.6 Phân phối Liên hợp (Conjugacy), Thống kê Đủ và Họ Hàm mũ

Trong học máy xác suất, khi chọn mô hình phân phối cho dữ liệu và tham số, ta mong muốn ba tính chất vàng (*MML*, Mục 6.6):
1. **Tính đóng dưới Định lý Bayes:** Hậu nghiệm có cùng họ phân phối với tiên nghiệm để việc cập nhật trực tuyến (online updating) diễn ra giải tích.
2. **Nén dữ liệu kích thước cố định:** Khi số mẫu $N$ tăng lên hàng triệu, số lượng tham số cần lưu để đặc trưng cho phân phối không tăng theo $N$.
3. **Tối ưu hóa thuận lợi:** Hàm log-likelihood lõm theo tham số tự nhiên, đảm bảo cực đại toàn cục.

Ba yêu cầu này dẫn thẳng tới ba khái niệm liên kết chặt chẽ: **Phân phối Liên hợp**, **Thống kê Đủ** và **Họ Hàm mũ**.

### 5.6.1 Phân phối Liên hợp (Conjugate Priors)

**Định nghĩa:** Một tiên nghiệm $p(\theta)$ được gọi là **liên hợp (conjugate)** đối với hàm hợp lý $p(x \mid \theta)$ nếu hậu nghiệm $p(\theta \mid x) \propto p(x \mid \theta)\,p(\theta)$ thuộc về **cùng một họ phân phối** với tiên nghiệm $p(\theta)$.

#### Cặp liên hợp 1: Beta–Binomial (và Beta–Bernoulli)

Xét bài toán ước lượng xác suất tung đồng xu ra mặt ngửa $\mu \in [0, 1]$. Nếu quan sát $m$ lần ngửa trong $N$ lần tung độc lập, hàm hợp lý tuân theo **phân phối Nhị thức (Binomial)**:

$$p(m \mid N, \mu) = \binom{N}{m} \mu^m (1 - \mu)^{N - m}$$

Đặt tiên nghiệm lên $\mu$ là **phân phối Beta** với hai siêu tham số dương $\alpha, \beta > 0$:

$$p(\mu \mid \alpha, \beta) = \text{Beta}(\mu \mid \alpha, \beta) = \frac{\Gamma(\alpha + \beta)}{\Gamma(\alpha)\Gamma(\beta)} \mu^{\alpha - 1}(1 - \mu)^{\beta - 1}, \qquad \mathbb{E}[\mu] = \frac{\alpha}{\alpha + \beta}$$

trong đó hàm Gamma thỏa mãn $\Gamma(t) = \int_0^\infty u^{t-1}e^{-u}\,du$ và $\Gamma(n) = (n-1)!$ với $n \in \mathbb{N}^*$. Áp dụng Định lý Bayes:

$$p(\mu \mid m, N, \alpha, \beta) \propto p(m \mid N, \mu)\,p(\mu \mid \alpha, \beta) \propto \mu^m(1-\mu)^{N-m} \cdot \mu^{\alpha-1}(1-\mu)^{\beta-1} = \mu^{(\alpha + m) - 1}(1 - \mu)^{(\beta + N - m) - 1}$$

Bằng nhận dạng nhân tử chuẩn hóa, ta thu được ngay hậu nghiệm dạng đóng chính xác:

$$p(\mu \mid m, N, \alpha, \beta) = \text{Beta}\big(\mu \mid \alpha + m,\, \beta + N - m\big)$$

Ý nghĩa trực quan vô cùng trong sáng: hai siêu tham số tiên nghiệm $(\alpha, \beta)$ đóng vai trò như **số đếm giả (pseudo-counts)** của các quan sát ngửa/sấp trước khi làm thí nghiệm. Sau khi thấy $m$ mặt ngửa và $N - m$ mặt sấp, ta chỉ cần **cộng trực tiếp** số đếm vào tham số tiên nghiệm! Kỳ vọng hậu nghiệm là trung bình có trọng số giữa kỳ vọng tiên nghiệm và tần suất thực nghiệm:

$$\mathbb{E}[\mu \mid m, N] = \frac{\alpha + m}{\alpha + \beta + N} = \frac{\alpha + \beta}{\alpha + \beta + N}\left(\frac{\alpha}{\alpha + \beta}\right) + \frac{N}{\alpha + \beta + N}\left(\frac{m}{N}\right)$$

Khi $N \to \infty$, ảnh hưởng của tiên nghiệm biến mất và ước lượng Bayes hội tụ về ước lượng hợp lý cực đại $m/N$.

#### Cặp liên hợp 2: Dirichlet–Categorical (và Dirichlet–Multinomial)

Tổng quát hóa từ biến nhị phân sang biến phân loại $K$ lớp ($x \in \{1, \dots, K\}$) với vector xác suất $\pi = [\pi_1, \dots, \pi_K]^\top$ nằm trên đơn hình xác suất $\Delta^{K-1} = \{\pi \in \mathbb{R}^K : \pi_k \ge 0, \sum_{k=1}^K \pi_k = 1\}$. Hàm hợp lý của $N$ quan sát độc lập có số đếm từng lớp $c = [c_1, \dots, c_K]^\top$ ($\sum_k c_k = N$) là:

$$p(x_1, \dots, x_N \mid \pi) = \prod_{k=1}^{K} \pi_k^{c_k}$$

Tiên nghiệm liên hợp cho $\pi$ là **phân phối Dirichlet** $\text{Dir}(\pi \mid \alpha)$ với vector tham số tập trung $\alpha = [\alpha_1, \dots, \alpha_K]^\top \succ 0$:

$$p(\pi \mid \alpha) = \frac{\Gamma\!\left(\sum_{k=1}^K \alpha_k\right)}{\prod_{k=1}^K \Gamma(\alpha_k)} \prod_{k=1}^{K} \pi_k^{\alpha_k - 1}$$

Nhân hợp lý với tiên nghiệm cho hậu nghiệm đóng hoàn hảo:

$$p(\pi \mid c, \alpha) = \text{Dir}\big(\pi \mid \alpha_1 + c_1, \dots, \alpha_K + c_K\big), \qquad \mathbb{E}[\pi_k \mid c, \alpha] = \frac{\alpha_k + c_k}{\sum_{j=1}^K (\alpha_j + c_j)}$$

Kỳ vọng hậu nghiệm này khi chọn $\alpha_k = 1$ cho mọi $k$ chính là kỹ thuật **Làm mượt Laplace (Laplace / Add-one Smoothing)** kinh điển trong phân loại Naive Bayes và mô hình ngôn ngữ $n$-gram.

| Hàm hợp lý (Likelihood) | Tham số cần suy luận | Tiên nghiệm liên hợp (Prior) | Cập nhật Hậu nghiệm |
| :--- | :--- | :--- | :--- |
| Bernoulli / Binomial | Xác suất thành công $\mu$ | $\text{Beta}(\alpha, \beta)$ | $\text{Beta}(\alpha + m, \beta + N - m)$ |
| Categorical / Multinomial | Vector xác suất $\pi \in \Delta^{K-1}$ | $\text{Dirichlet}(\alpha_1, \dots, \alpha_K)$ | $\text{Dirichlet}(\alpha_1 + c_1, \dots, \alpha_K + c_K)$ |
| Gaussian (đã biết $\Sigma$) | Trung bình $\mu \in \mathbb{R}^D$ | $\mathcal{N}(\mu_0, \Sigma_0)$ | $\mathcal{N}(\mu_N, \Sigma_N)$ (cộng độ chính xác) |
| Gaussian (đã biết $\mu$) | Độ chính xác $\Lambda = \Sigma^{-1}$ | Wishart $\mathcal{W}(\nu_0, W_0)$ | Wishart $\mathcal{W}(\nu_0 + N, W_N)$ |
| Poisson | Tốc độ sự kiện $\lambda > 0$ | $\text{Gamma}(\alpha, \beta)$ | $\text{Gamma}(\alpha + \sum x_n, \beta + N)$ |

### 5.6.2 Thống kê Đủ và Định lý Phân tích Fisher–Neyman

Một **thống kê (statistic)** là bất kỳ hàm tất định nào $\phi(x)$ của mẫu dữ liệu $x$. Ta nói $\phi(x)$ là **thống kê đủ (sufficient statistic)** cho tham số $\theta$ nếu phân phối của dữ liệu $x$ khi đã biết $\phi(x)$ không còn phụ thuộc vào $\theta$ nữa — tức $\phi(x)$ đã nén *100% thông tin* mà dữ liệu mang về $\theta$.

**Định lý 6.14 (Định lý Phân tích Fisher–Neyman):** Cho $X$ có hàm mật độ (hoặc khối) $p(x \mid \theta)$. Thống kê $\phi(x)$ là đủ cho $\theta$ khi và chỉ khi tồn tại hai hàm không âm $h(x)$ (không phụ thuộc vào $\theta$) và $g_\theta(\phi(x))$ (chỉ phụ thuộc vào $x$ thông qua $\phi(x)$) sao cho:

$$p(x \mid \theta) = h(x)\,g_\theta\big(\phi(x)\big)$$

Ví dụ: Với $N$ mẫu Gaussian i.i.d. $x_1, \dots, x_N \sim \mathcal{N}(\mu, \sigma^2)$, ta không cần giữ cả $N$ điểm dữ liệu để ước lượng $(\mu, \sigma^2)$; chỉ cần hai con số duy nhất là $\sum_{n=1}^N x_n$ và $\sum_{n=1}^N x_n^2$ là đủ hoàn toàn. Tuy nhiên, không phải mọi phân phối đều có thống kê đủ hữu hạn chiều (ví dụ phân phối Cauchy cần giữ toàn bộ tập mẫu). Lớp phân phối duy nhất (dưới điều kiện miền hỗ trợ không phụ thuộc $\theta$, theo Định lý Pitman–Koopman–Darmois) có thống kê đủ với số chiều cố định bất kể cỡ mẫu $N$ lớn đến đâu chính là **Họ Hàm mũ**.

### 5.6.3 Họ Hàm mũ (Exponential Family)

Một họ phân phối xác suất được gọi là **Họ Hàm mũ** nếu hàm mật độ (hoặc khối) của nó có thể viết dưới dạng chuẩn tắc (canonical form):

$$p(x \mid \theta) = h(x)\exp\Big(\langle\theta, \phi(x)\rangle - A(\theta)\Big)$$

trong đó:
- $\theta \in \mathbb{R}^K$ là vector **tham số tự nhiên (natural / canonical parameters)**;
- $\phi(x) \in \mathbb{R}^K$ là vector **thống kê đủ (sufficient statistics)**;
- $h(x) \ge 0$ là **độ đo cơ sở (base measure)**;
- $A(\theta)$ là **hàm phân hoạch log (log-partition function / cumulant generating function)** đóng vai trò chuẩn hóa sao cho $\int p(x \mid \theta)\,dx = 1$:

$$A(\theta) = \log \int h(x)\exp\big(\langle\theta, \phi(x)\rangle\big)\,dx$$

Hầu hết các phân phối kinh điển trong Học máy đều là trường hợp đặc biệt của Họ Hàm mũ:

**Ví dụ 1 — Phân phối Bernoulli:** $p(x \mid \mu) = \mu^x(1 - \mu)^{1 - x}$ với $x \in \{0, 1\}$ được viết lại:

$$p(x \mid \mu) = \exp\!\left(x\log\frac{\mu}{1 - \mu} + \log(1 - \mu)\right)$$

Đối chiếu với dạng chuẩn tắc:
- $h(x) = 1$, $\phi(x) = x$;
- Tham số tự nhiên (log-odds / logit): $\theta = \log\frac{\mu}{1 - \mu} \iff \mu = \sigma(\theta) = \frac{1}{1 + e^{-\theta}}$ (hàm **Sigmoid** xuất hiện hoàn toàn tự nhiên từ Họ Hàm mũ!);
- Hàm phân hoạch log: $A(\theta) = -\log(1 - \mu) = \log(1 + e^\theta)$ (hàm **Softplus**).

**Ví dụ 2 — Phân phối Chuẩn một chiều $\mathcal{N}(\mu, \sigma^2)$:**

$$p(x \mid \mu, \sigma^2) = \frac{1}{\sqrt{2\pi}}\exp\!\left(\frac{\mu}{\sigma^2}x - \frac{1}{2\sigma^2}x^2 - \frac{\mu^2}{2\sigma^2} - \log\sigma\right)$$

Đối chiếu:
- $h(x) = (2\pi)^{-1/2}$;
- Thống kê đủ: $\phi(x) = \begin{bmatrix} x \\ x^2 \end{bmatrix}$;
- Tham số tự nhiên: $\theta = \begin{bmatrix} \theta_1 \\ \theta_2 \end{bmatrix} = \begin{bmatrix} \mu/\sigma^2 \\ -1/(2\sigma^2) \end{bmatrix}$ (với $\theta_2 < 0$);
- Hàm phân hoạch log: $A(\theta) = -\frac{\theta_1^2}{4\theta_2} - \frac{1}{2}\log(-2\theta_2)$.

:::concept Sức mạnh của Hàm Phân hoạch Log $A(\theta)$: Đạo hàm sinh Mô-men, Tính Lồi và Tiên nghiệm Liên hợp Tự động
Hàm $A(\theta)$ trong Họ Hàm mũ chứa đựng ba tính chất kỳ diệu biến suy luận thống kê thành giải tích thuần túy:

1. **Đạo hàm sinh các mô-men (Cumulants):** Lấy gradient bậc nhất và bậc hai (Hessian) của $A(\theta)$ theo tham số tự nhiên $\theta$ (với điều kiện hoán đổi được đạo hàm và tích phân):
   $$\nabla_\theta A(\theta) = \frac{\int \phi(x) h(x) e^{\langle\theta, \phi(x)\rangle}\,dx}{\int h(x) e^{\langle\theta, \phi(x)\rangle}\,dx} = \mathbb{E}_{x \sim p(x \mid \theta)}[\phi(x)]$$
   $$\nabla_\theta^2 A(\theta) = \mathbb{E}\big[\phi(x)\phi(x)^\top\big] - \mathbb{E}[\phi(x)]\mathbb{E}[\phi(x)]^\top = \text{Cov}_{x \sim p(x \mid \theta)}[\phi(x)] \succeq 0$$
2. **Tính lồi toàn cục cho MLE:** Vì $\nabla_\theta^2 A(\theta) = \text{Cov}[\phi(x)]$ luôn nửa xác định dương, $A(\theta)$ luôn là một **hàm lồi** theo $\theta$. Suy ra log-likelihood của $N$ mẫu i.i.d., $\ell(\theta) = \sum_{n=1}^N \log h(x_n) + \left\langle\theta, \sum_{n=1}^N \phi(x_n)\right\rangle - N A(\theta)$, luôn là một **hàm lõm** theo $\theta$! Tại điểm cực đại $\nabla_\theta \ell(\theta_{\text{MLE}}) = 0$, ta thu được nguyên lý **khớp mô-men (moment matching)**:
   $$\mathbb{E}_{x \sim p(x \mid \theta_{\text{MLE}})}[\phi(x)] = \frac{1}{N}\sum_{n=1}^{N} \phi(x_n)$$
   Ước lượng hợp lý cực đại của mọi phân phối trong Họ Hàm mũ chính là chọn tham số sao cho kỳ vọng lý thuyết của thống kê đủ bằng đúng trung bình thực nghiệm trên dữ liệu!
3. **Sinh tự động Tiên nghiệm Liên hợp:** Mọi thành viên Họ Hàm mũ đều có một tiên nghiệm liên hợp chuẩn tắc dạng:
   $$p(\theta \mid \gamma_1, \gamma_2) = h_c(\theta)\exp\Big(\langle\gamma_1, \theta\rangle - \gamma_2 A(\theta) - A_c(\gamma_1, \gamma_2)\Big)$$
   Sau khi quan sát $N$ mẫu, hậu nghiệm đơn giản cập nhật siêu tham số thành $\gamma_1' = \gamma_1 + \sum_{n=1}^N \phi(x_n)$ và $\gamma_2' = \gamma_2 + N$. Áp dụng chính công thức tổng quát này cho Bernoulli sẽ sinh ra chính xác phân phối **Beta** (Ví dụ 6.15 trong *MML*)!
:::

---

## 5.7 Phép Đổi biến của Biến Ngẫu nhiên và Định thức Jacobian

Trong nhiều bài toán học máy hiện đại, ta không thể mô tả phân phối dữ liệu phức tạp (như phân phối ảnh tự nhiên hay âm thanh) bằng một công thức có tên sẵn. Thay vào đó, ta bắt đầu từ một biến ngẫu nhiên gốc đơn giản $X \sim p_X(x)$ (ví dụ chuẩn tắc $\mathcal{N}(0, I_D)$) và áp dụng một ánh xạ khả nghịch $Y = f(X)$. Câu hỏi cốt lõi là: **Hàm mật độ $p_Y(y)$ của biến sau biến đổi bằng bao nhiêu?**

### 5.7.1 Kỹ thuật Hàm Phân phối (CDF) và Biến đổi Tích phân Xác suất

Với biến liên tục một chiều $X$ có mật độ $f_X(x)$ và ánh xạ đơn điệu tăng khả vi $U : \mathbb{R} \to \mathbb{R}$, đặt $Y = U(X)$. Ta tìm mật độ $f_Y(y)$ bằng hai bước qua hàm phân phối tích lũy CDF:

1. Tính CDF của $Y$:
   $$F_Y(y) = P(Y \le y) = P\big(U(X) \le y\big) = P\big(X \le U^{-1}(y)\big) = F_X\big(U^{-1}(y)\big)$$
2. Lấy đạo hàm hai vế theo $y$ bằng quy tắc dây chuyền (Chain Rule):
   $$f_Y(y) = \frac{d}{dy} F_Y(y) = f_X\big(U^{-1}(y)\big)\cdot\frac{d}{dy}U^{-1}(y)$$

Nếu $U$ đơn điệu *giảm*, dấu bất đẳng thức đảo chiều ($P(U(X) \le y) = 1 - F_X(U^{-1}(y))$) làm xuất hiện dấu trừ triệt tiêu dấu âm của đạo hàm nghịch đảo. Gộp cả hai trường hợp bằng trị tuyệt đối:

$$f_Y(y) = f_X\big(U^{-1}(y)\big)\left|\frac{d}{dy} U^{-1}(y)\right|$$

Một hệ quả tuyệt đẹp của kỹ thuật CDF là **Định lý 6.15 (Probability Integral Transform):** Nếu $X$ là biến liên tục có CDF liên tục và tăng ngặt $F_X$, thì biến ngẫu nhiên $Y = F_X(X)$ luôn tuân theo **phân phối đều $\mathcal{U}[0, 1]$**. Ngược lại, nếu $U \sim \mathcal{U}[0, 1]$ thì $X = F_X^{-1}(U)$ tuân theo đúng phân phối gốc $F_X$. Đây là thuật toán **Inverse Transform Sampling** cho phép sinh mẫu từ bất kỳ phân phối 1D nào chỉ từ bộ sinh số đều $[0, 1]$.

### 5.7.2 Định lý Đổi biến Đa biến và Định thức Jacobian

Trong không gian nhiều chiều $\mathbb{R}^D$, độ dài vi phân $|dx/dy|$ được tổng quát hóa thành **tỷ số thể tích vi phân cục bộ**, được đo chính xác bởi trị tuyệt đối của **định thức ma trận Jacobian** (Chương 4).

**Định lý 6.16 (Đổi biến Đa biến — Change of Variables):** Cho $X$ là vector ngẫu nhiên liên tục trên $\mathbb{R}^D$ với hàm mật độ $p_X(x)$, và $f : \mathbb{R}^D \to \mathbb{R}^D$ là một **vi đồng phôi (diffeomorphism)** — tức ánh xạ song ánh, khả vi liên tục cùng với ánh xạ ngược $f^{-1}$ cũng khả vi liên tục. Đặt $Y = f(X)$. Khi đó hàm mật độ xác suất của $Y$ tại $y \in \mathbb{R}^D$ được cho bởi:

$$p_Y(y) = p_X\big(f^{-1}(y)\big) \left|\det \frac{\partial f^{-1}(y)}{\partial y}\right|$$

Nhờ định lý hàm ngược $\frac{\partial f^{-1}(y)}{\partial y} = \left(\frac{\partial f(x)}{\partial x}\right)^{-1}$ tại $x = f^{-1}(y)$ và tính chất $\det(J^{-1}) = (\det J)^{-1}$, ta cũng viết dưới dạng log-mật độ cực kỳ tiện dụng cho học sâu:

$$\log p_Y(y) = \log p_X(x) - \log\left|\det \frac{\partial f(x)}{\partial x}\right|, \qquad x = f^{-1}(y)$$

**Ví dụ minh họa (Ví dụ 6.17 trong *MML*):** Cho $X \sim \mathcal{N}(0, I_D)$ và xét phép biến đổi tuyến tính khả nghịch $Y = AX$ với $A \in \mathbb{R}^{D \times D}$ khả nghịch. Ta có $f^{-1}(y) = A^{-1}y$, nên ma trận Jacobian là $\frac{\partial f^{-1}(y)}{\partial y} = A^{-1}$ và $\left|\det(A^{-1})\right| = |\det A|^{-1}$. Áp dụng Định lý 6.16:

$$p_Y(y) = (2\pi)^{-D/2} \exp\!\left(-\frac{1}{2}(A^{-1}y)^\top (A^{-1}y)\right) |\det A|^{-1} = (2\pi)^{-D/2} |\det(AA^\top)|^{-1/2} \exp\!\left(-\frac{1}{2}y^\top (AA^\top)^{-1}y\right)$$

Kết quả khớp tuyệt đối với mật độ $\mathcal{N}(0, AA^\top)$ mà ta đã suy ra ở Mục 5.5.3!

:::concept Ý nghĩa Hình học của Định thức Jacobian trong Bảo toàn Khối lượng Xác suất
Tại sao công thức đổi biến không đơn giản là $p_Y(y) = p_X(f^{-1}(y))$ mà bắt buộc phải nhân thêm $\left|\det \frac{\partial f^{-1}(y)}{\partial y}\right|$?

Bởi vì **xác suất (khối lượng) phải được bảo toàn**, chứ không phải **mật độ**! Xét một hình hộp vi phân cực nhỏ thể tích $dx$ xung quanh điểm $x$ trong không gian gốc. Tổng khối lượng xác suất chứa bên trong hộp là $p_X(x)\,dx$. Qua ánh xạ phi tuyến khả vi $y = f(x)$, hình hộp $dx$ bị kéo giãn, nén và xoay thành một hình hộp xiên vi phân xung quanh $y = f(x)$ với thể tích mới $dy = \left|\det J_f(x)\right|\,dx$, trong đó $J_f(x) = \frac{\partial f(x)}{\partial x}$ là xấp xỉ tuyến tính tốt nhất của $f$ tại $x$.

Để tổng xác suất không đổi ($p_Y(y)\,dy = p_X(x)\,dx$), nếu phép biến đổi $f$ **phóng đại thể tích cục bộ** lên $k$ lần ($|\det J_f(x)| = k > 1$), mật độ xác suất $p_Y(y)$ bắt buộc phải **loãng đi $k$ lần** ($p_Y(y) = p_X(x)/k$). Ngược lại, nếu $f$ **nén không gian** lại ($|\det J_f(x)| < 1$), mật độ $p_Y(y)$ phải **tăng vọt lên**. Hệ quả trực tiếp cho thiết kế mạng nơ-ron sinh (Normalizing Flows): vì tính định thức ma trận $D \times D$ tổng quát tốn $O(D^3)$ — bất khả thi với ảnh độ phân giải cao ($D \sim 10^5$) — các nhà nghiên cứu thiết kế các tầng biến đổi có Jacobian dạng **tam giác** (RealNVP, Glow, MAF), nơi định thức rút gọn chỉ còn tích các phần tử trên đường chéo với chi phí $O(D)$!
:::

---

## 5.8 Đối chiếu 2026: Từ Gaussian Đa biến & Định thức Jacobian tới Normalizing Flows, Diffusion Models và Flow Matching

:::modern2026 Xác suất Đa biến trong Kỷ nguyên Mô hình Sinh 2026: Normalizing Flows, Diffusion & Flow Matching | status=valid
Mọi công thức cốt lõi trong Chương 6 của *Mathematics for Machine Learning* (2020) — đặc biệt là **biên hóa/điều kiện hóa Gaussian đa biến**, **hợp lý biên**, và **Định lý Đổi biến với định thức Jacobian** — không hề cũ đi mà trái lại đang trực tiếp vận hành toàn bộ thế hệ mô hình sinh ảnh, video và phân tử tiên phong năm 2025–2026:

1. **Normalizing Flows (Từ RealNVP đến TarFlow 2025–2026):** Normalizing Flows ghép chuỗi $K$ ánh xạ khả nghịch $z_K = f_K \circ \cdots \circ f_1(z_0)$ với $z_0 \sim \mathcal{N}(0, I)$ và tối đa hóa trực tiếp log-likelihood chính xác theo Định lý 6.16:
   $$\log p(x) = \log p_0(z_0) - \sum_{k=1}^{K} \log\left|\det \frac{\partial f_k(z_{k-1})}{\partial z_{k-1}}\right|$$
   Sau vài năm bị Diffusion lấn át, đến năm 2025–2026 các kiến trúc **Transformer Autoregressive Flows (TarFlow)** đã đưa Normalizing Flows trở lại cạnh tranh sòng phẳng trên chuẩn ImageNet nhờ tận dụng cấu trúc tam giác tự nhiên của mặt nạ nhân quả (causal attention mask) để tính $\log|\det J|$ chỉ trong một lượt song song.

2. **Denoising Diffusion Probabilistic Models (DDPM) & Score-Based Generative Modeling:** Cốt lõi toán học của Diffusion Models hoàn toàn là chuỗi các công thức **Gaussian đa biến** của Mục 5.5:
   - Quá trình thuận thêm nhiễu Gaussian Markov có dạng biên đóng trực tiếp nhờ tính chất tổng hai Gaussian độc lập:
     $$q(x_t \mid x_0) = \mathcal{N}\!\left(x_t \;\middle|\; \sqrt{\bar{\alpha}_t}\,x_0,\; (1 - \bar{\alpha}_t)I\right) \iff x_t = \sqrt{\bar{\alpha}_t}\,x_0 + \sqrt{1 - \bar{\alpha}_t}\,\epsilon,\quad \epsilon \sim \mathcal{N}(0, I)$$
   - Quá trình ngược giải tích $q(x_{t-1} \mid x_t, x_0)$ được rút ra trực tiếp bằng Định lý Bayes và công thức nhân hai mật độ Gaussian ở Mục 5.5.3!
   - Dưới góc nhìn Phương trình Vi phân Ngẫu nhiên (SDE), mạng nơ-ron học ước lượng **hàm điểm số (score function)** $s_\theta(x_t, t) \approx \nabla_{x_t} \log p_t(x_t)$ (chính là gradient theo dữ liệu của log-mật độ, loại bỏ hoàn toàn hằng số chuẩn hóa $Z$ bất khả tính của mô hình năng lượng!).

3. **Flow Matching & Rectified Flow (Chuẩn công nghiệp 2024–2026):** Các mô hình sinh ảnh/video hàng đầu hiện nay (như Stable Diffusion 3, FLUX, HunyuanVideo, Wan2.1, lớp mô hình Veo/Sora) đã chuyển mạnh sang **Conditional Flow Matching / Rectified Flow** (Lipman et al., 2023; Liu et al., 2023). Thay vì học từng bước khử nhiễu cong phức tạp của SDE, Flow Matching định nghĩa đường nội suy tuyến tính giữa nhiễu chuẩn $x_0 \sim \mathcal{N}(0, I)$ và dữ liệu thật $x_1 \sim p_{\text{data}}$:
   $$x_t = (1 - t)x_0 + t x_1, \qquad t \in [0, 1]$$
   và huấn luyện mạng vận tốc $v_\theta(x_t, t)$ khớp trường vector vận tốc đích $u_t = x_1 - x_0$ bằng hồi quy bình phương cực tiểu $\mathbb{E}_{t, x_0, x_1}\big[\|v_\theta(x_t, t) - (x_1 - x_0)\|^2\big]$. Sự thay đổi log-mật độ dọc theo quỹ đạo ODE $\frac{dx_t}{dt} = v_\theta(x_t, t)$ chính là phiên bản liên tục của Định lý Đổi biến Jacobian (**Phương trình Liên tục / Instantaneous Change of Variables**):
   $$\frac{\partial \log p_t(x_t)}{\partial t} = -\operatorname{tr}\!\left(\frac{\partial v_\theta(x_t, t)}{\partial x_t}\right)$$
   Nhờ quỹ đạo thẳng hơn nhiều so với DDPM cổ điển, Flow Matching giảm số bước giải ODE khi suy luận từ $1.000$ bước xuống chỉ còn $4$–$28$ bước (và xuống $1$–$4$ bước khi kết hợp Consistency / Rectified Distillation).

**Kết luận 2026:** Toàn bộ bộ công cụ của Chương 5 — Định lý Bayes, phân phối chuẩn đa biến, Họ Hàm mũ và định thức Jacobian — vẫn giữ nguyên 100% tính hợp lệ toán học và là ngôn ngữ bắt buộc để hiểu và phát triển mọi mô hình AI tạo sinh hiện đại.
:::

---

## 5.9 Tổng kết Chương 5

Trong chương này, chúng ta đã hoàn thiện nền tảng xác suất cho Học máy từ tiên đề Kolmogorov tới các công cụ suy luận thực chiến:

- **Hai quy tắc tạo nên toàn bộ lý thuyết:** Luật Tổng (biên hóa) $p(x) = \int p(x, y)\,dy$ và Luật Tích $p(x, y) = p(y \mid x)p(x)$ dẫn trực tiếp tới **Định lý Bayes** $p(x \mid y) = \frac{p(y \mid x)p(x)}{p(y)}$ — cơ chế cập nhật niềm tin nhất quán từ tiên nghiệm sang hậu nghiệm.
- **Phân phối Chuẩn Đa biến $\mathcal{N}(\mu, \Sigma)$:** Đóng dưới phép biên hóa (cắt khối hiệp phương sai), điều kiện hóa (phần bù Schur $\Sigma_{a|b} = \Sigma_{aa} - \Sigma_{ab}\Sigma_{bb}^{-1}\Sigma_{ba}$ và Kalman gain $\Sigma_{ab}\Sigma_{bb}^{-1}$), phép nhân mật độ (cộng ma trận độ chính xác) và biến đổi affine ($Ax+b \sim \mathcal{N}(A\mu+b, A\Sigma A^\top)$).
- **Phân phối Liên hợp & Họ Hàm mũ:** Liên hợp Beta–Binomial và Dirichlet–Categorical cho phép cập nhật hậu nghiệm bằng phép cộng số đếm đơn giản; Họ Hàm mũ $h(x)\exp(\langle\theta, \phi(x)\rangle - A(\theta))$ đảm bảo thống kê đủ hữu hạn chiều, log-likelihood lõm và tiên nghiệm liên hợp giải tích.
- **Đổi biến Đa biến:** Biến đổi mật độ qua ánh xạ vi đồng phôi $Y = f(X)$ bắt buộc phải nhân với định thức Jacobian $\left|\det \frac{\partial f^{-1}(y)}{\partial y}\right|$ để bảo toàn khối lượng xác suất — trực tiếp mở đường cho Normalizing Flows, Diffusion Models và Flow Matching năm 2026.

Ở **Chương 6**, chúng ta sẽ chuyển từ ngôn ngữ mô tả bất định sang động cơ tìm kiếm tham số tối ưu: **Tối ưu hóa Liên tục** với Gradient Descent, Momentum, SGD, Nhân tử Lagrange, Đối ngẫu KKT và Tối ưu Lồi.
