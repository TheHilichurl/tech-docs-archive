# Chương 7: Từ Dữ liệu tới Mô hình — MLE, MAP, Đánh đổi Bias-Variance & Hồi quy Tuyến tính Bayes

Sau sáu chương xây dựng toàn bộ hạ tầng toán học (Đại số Tuyến tính, Hình học Giải tích, Phân tích Ma trận, Giải tích Vector, Xác suất và Tối ưu hóa Liên tục), chúng ta bước vào **Phần 2: Các Bài toán Học máy Trung tâm** — nơi toán học thuần túy gặp gỡ dữ liệu thực tế. Chương này tổng hợp trọn vẹn **Chương 8 (*When Models Meet Data*)** và **Chương 9 (*Linear Regression*)** trong *Mathematics for Machine Learning* của Deisenroth, Faisal và Ong.

Câu hỏi xuyên suốt của toàn bộ ngành Học máy không phải là *"Làm thế nào để mô hình khớp tuyệt đối với tập huấn luyện?"* (điều luôn đạt được bằng bảng tra cứu — memorization), mà là: **"Làm thế nào để một mô hình học từ dữ liệu hữu hạn có thể tổng quát hóa (generalize) chính xác trên dữ liệu chưa từng thấy?"** Để trả lời bài toán đó ở chiều sâu toán học đầy đủ, chúng ta sẽ đi qua bốn nấc thang tư duy ngày càng hoàn chỉnh:
1. **Tối thiểu hóa Rủi ro Thực nghiệm (ERM)**, **Kiểm chứng Chéo (Cross-Validation)** và **Phân rã Đánh đổi Bias–Variance**.
2. **Ước lượng Hợp lý Cực đại (MLE)** với công thức nghiệm đóng $\theta_{\text{MLE}} = (X^\top X)^{-1}X^\top y$ và diễn giải hình học là phép **chiếu trực giao**.
3. **Ước lượng Hậu nghiệm Cực đại (MAP)** cùng mối tương đương xác suất chính xác với chuẩn hóa **Ridge ($L_2$)** và **Lasso ($L_1$)**.
4. **Hồi quy Tuyến tính Bayes Toàn phần (Bayesian Linear Regression)** — vượt khỏi ước lượng điểm để duy trì phân phối hậu nghiệm đầy đủ, dự đoán kèm dải bất định phương sai và chọn mô hình tự động bằng **Hợp lý Biên (Marginal Likelihood / Dao cạo Occam Bayes)**.

Cuối chương, chúng ta đối chiếu đường cong Bias–Variance cổ điển với hai hiện tượng làm chấn động lý thuyết học sâu giai đoạn 2020–2026: **Double Descent (Giảm kép)** và **Grokking** trong các mạng nơ-ron quá tham số hóa.

---

## 7.1 Tối thiểu hóa Rủi ro Thực nghiệm (ERM), Cross-Validation và Đánh đổi Bias–Variance

### 7.1.1 Ba Trụ cột: Dữ liệu, Mô hình và Học tập

Trong khung tư duy thống nhất của *MML* (Chương 8), mọi bài toán Học máy có giám sát đều được xây dựng từ ba thành phần:

1. **Dữ liệu (Data):** Một tập hữu hạn $N$ cặp quan sát $\mathcal{D} = \{(x_1, y_1), \dots, (x_N, y_N)\}$ rút độc lập cùng phân phối (i.i.d.) từ một phân phối sinh dữ liệu chưa biết $p(x, y)$, trong đó đầu vào $x_n \in \mathbb{R}^D$ là vector đặc trưng và đích $y_n \in \mathbb{R}$ (bài toán hồi quy) hoặc $y_n \in \{1, \dots, K\}$ (bài toán phân loại).
2. **Mô hình (Model):** Có thể nhìn theo hai lăng kính tương bổ:
   - *Góc nhìn hàm số (Functional view):* Một lớp giả thuyết $\mathcal{F} = \{f_\theta : \mathbb{R}^D \to \mathbb{R} \mid \theta \in \Theta\}$ ánh xạ đầu vào sang dự đoán.
   - *Góc nhìn xác suất (Probabilistic view):* Một họ phân phối có điều kiện $p(y \mid x, \theta)$ (mô hình phân biệt — discriminative) hoặc đồng thời $p(x, y \mid \theta)$ (mô hình sinh — generative).
3. **Học tập (Learning):** Quá trình tối ưu hóa (Chương 6) tìm ra tham số $\theta^*$ — hoặc suy luận ra phân phối hậu nghiệm $p(\theta \mid \mathcal{D})$ — sao cho mô hình dự đoán tốt nhất trên các mẫu mới rút từ $p(x, y)$.

### 7.1.2 Rủi ro Kỳ vọng vs. Rủi ro Thực nghiệm (ERM)

Giả sử ta đo sai số giữa nhãn thật $y$ và dự đoán $f(x)$ bằng một **hàm mất mát (loss function)** không âm $\ell(y, f(x))$ (ví dụ bình phương sai số $\ell(y, \hat{y}) = (y - \hat{y})^2$). Mục tiêu lý tưởng của Học máy là cực tiểu hóa **Rủi ro Kỳ vọng / Rủi ro Thật (Expected / True Risk)** trên toàn bộ phân phối sinh dữ liệu $p(x, y)$:

$$R_{\text{true}}(f) = \mathbb{E}_{(x, y) \sim p(x, y)}\big[\ell\big(y, f(x)\big)\big] = \iint \ell\big(y, f(x)\big)\,p(x, y)\,dx\,dy$$

Trở ngại cốt tử là ta **không bao giờ biết** phân phối thật $p(x, y)$, mà chỉ có $N$ mẫu hữu hạn $\mathcal{D}$. Nguyên lý **Tối thiểu hóa Rủi ro Thực nghiệm (Empirical Risk Minimization — ERM)** thay thế tích phân kỳ vọng bằng trung bình mẫu trên tập huấn luyện:

$$R_{\text{emp}}(f, \mathcal{D}) = \frac{1}{N}\sum_{n=1}^{N} \ell\big(y_n, f(x_n)\big)$$

Theo Luật Số lớn, với một hàm $f$ *cố định*, $R_{\text{emp}}(f, \mathcal{D}) \to R_{\text{true}}(f)$ khi $N \to \infty$. Tuy nhiên, khi ta chọn $f^*$ từ một lớp giả thuyết $\mathcal{F}$ quá giàu sức biểu diễn (ví dụ đa thức bậc $M \approx N$), $f^*$ sẽ **khớp quá mức (overfit)** vào nhiễu ngẫu nhiên của riêng tập $\mathcal{D}$: $R_{\text{emp}}(f^*, \mathcal{D}) \approx 0$ nhưng $R_{\text{true}}(f^*)$ lại tăng vọt! Để ngăn chặn hiện tượng này, **ERM có Điều chuẩn (Regularized ERM / Structural Risk Minimization)** cộng thêm một số hạng phạt độ phức tạp $\Omega(\theta) \ge 0$:

$$\theta^* = \arg\min_{\theta \in \Theta} \left\{ \frac{1}{N}\sum_{n=1}^{N} \ell\big(y_n, f_\theta(x_n)\big) + \lambda\,\Omega(\theta) \right\}$$

trong đó siêu tham số $\lambda \ge 0$ cân bằng giữa độ khớp dữ liệu và độ đơn giản của mô hình.

### 7.1.3 Kiểm chứng Chéo (Cross-Validation) và Kiểm chứng Chéo Lồng nhau (Nested CV)

Vì rủi ro thực nghiệm trên tập huấn luyện là một ước lượng lạc quan có độ chệch mạnh cho rủi ro thật, ta đánh giá năng lực tổng quát hóa bằng **Kiểm chứng Chéo $K$-nếp ($K$-fold Cross-Validation)**:
- Chia tập dữ liệu $\mathcal{D}$ thành $K$ phần không giao nhau có kích thước xấp xỉ nhau $\mathcal{D}_1, \dots, \mathcal{D}_K$.
- Với mỗi lượt $k = 1, \dots, K$, huấn luyện mô hình $f^{(-k)}$ trên $K - 1$ phần còn lại $\mathcal{D} \setminus \mathcal{D}_k$ và đo mất mát trên phần kiểm định giữ lại $\mathcal{D}_k$:

$$R_{\text{CV}}^{(K)} = \frac{1}{K}\sum_{k=1}^{K} \left(\frac{1}{|\mathcal{D}_k|} \sum_{(x, y) \in \mathcal{D}_k} \ell\big(y, f^{(-k)}(x)\big)\right)$$

Trường hợp đặc biệt $K = N$ gọi là **Leave-One-Out Cross-Validation (LOOCV)** — gần như không chệch nhưng có phương sai ước lượng cao và chi phí huấn luyện $N$ lần.

**Cảnh báo quan trọng (*MML*, Mục 8.6.1 — Nested Cross-Validation):** Nếu bạn dùng cùng một vòng $K$-fold CV vừa để *chọn siêu tham số tốt nhất* (như bậc đa thức $M$ hay $\lambda$) vừa để *báo cáo sai số tổng quát hóa cuối cùng*, con số báo cáo sẽ bị **rò rỉ thông tin (validation leakage)** và lạc quan giả tạo! Quy trình chuẩn khoa học là **Kiểm chứng Chéo Lồng nhau (Nested CV)**:
- **Vòng trong (Inner loop):** Dùng để tinh chỉnh siêu tham số và chọn mô hình thắng cuộc trên tập con huấn luyện–kiểm định.
- **Vòng ngoài (Outer loop):** Giữ một tập kiểm tra độc lập hoàn toàn cho từng nếp ngoài để ước lượng không chệch hiệu năng tổng quát hóa của *toàn bộ quy trình chọn mô hình*.

### 7.1.4 Phân rã Chính xác Đánh đổi Bias–Variance

Giả sử dữ liệu sinh ra bởi hàm thật $f(x)$ cộng nhiễu độc lập có trung bình $0$ và phương sai $\sigma^2$: $y = f(x) + \epsilon$, với $\mathbb{E}[\epsilon] = 0$, $\mathbb{V}[\epsilon] = \sigma^2$. Gọi $\hat{f}_{\mathcal{D}}(x)$ là mô hình học được từ một tập huấn luyện ngẫu nhiên $\mathcal{D}$ cỡ $N$, và $\bar{f}(x) = \mathbb{E}_{\mathcal{D}}[\hat{f}_{\mathcal{D}}(x)]$ là dự đoán trung bình lấy kỳ vọng trên mọi tập huấn luyện khả dĩ cỡ $N$.

Xét sai số bình phương kỳ vọng tại một điểm kiểm tra mới $x$:

$$\mathbb{E}_{\mathcal{D}, \epsilon}\Big[\big(y - \hat{f}_{\mathcal{D}}(x)\big)^2\Big] = \mathbb{E}_{\mathcal{D}, \epsilon}\Big[\big(f(x) + \epsilon - \bar{f}(x) + \bar{f}(x) - \hat{f}_{\mathcal{D}}(x)\big)^2\Big]$$

Khai triển bình phương và sử dụng hai tính chất: (i) $\epsilon$ độc lập với $\mathcal{D}$ và $\mathbb{E}[\epsilon] = 0$, (ii) $\mathbb{E}_{\mathcal{D}}[\bar{f}(x) - \hat{f}_{\mathcal{D}}(x)] = 0$, mọi số hạng tích chéo đều triệt tiêu chính xác, để lại **Định lý Phân rã Bias–Variance**:

$$\mathbb{E}_{\mathcal{D}, \epsilon}\Big[\big(y - \hat{f}_{\mathcal{D}}(x)\big)^2\Big] = \underbrace{\big(f(x) - \bar{f}(x)\big)^2}_{\text{Bias}^2 \text{ (Độ chệch bình phương)}} + \underbrace{\mathbb{E}_{\mathcal{D}}\Big[\big(\hat{f}_{\mathcal{D}}(x) - \bar{f}(x)\big)^2\Big]}_{\text{Variance} \text{ (Phương sai mô hình)}} + \underbrace{\sigma^2}_{\text{Nhiễu bất khả giảm}}$$

- **$\text{Bias}^2$ (Độ chệch):** Sai số hệ thống do lớp giả thuyết quá đơn giản (ví dụ dùng đường thẳng khớp dữ liệu hình sin — *underfitting*).
- **$\text{Variance}$ (Phương sai):** Độ nhạy của mô hình khi thay đổi tập huấn luyện $\mathcal{D}$; mô hình quá phức tạp dao động dữ dội theo từng mẫu nhiễu (*overfitting*).
- **$\sigma^2$ (Irreducible Error):** Cận dưới Bayes tuyệt đối do nhiễu nội tại trong quá trình đo lường/sinh dữ liệu — không mô hình nào vượt qua được.

Trong chế độ học máy cổ điển (số tham số $P < N$), tăng độ phức tạp mô hình làm $\text{Bias}^2$ giảm đơn điệu trong khi $\text{Variance}$ tăng mạnh, tạo ra **đường cong sai số kiểm tra hình chữ U (U-shaped test error curve)** với "điểm ngọt" nằm chính giữa.

---

## 7.2 Ước lượng Hợp lý Cực đại (MLE) trong Hồi quy Tuyến tính

### 7.2.1 Mô hình Xác suất Hồi quy Tuyến tính và Hàm Hợp lý

Bây giờ ta chuyển sang góc nhìn xác suất (Chương 9 gốc *MML*). Xét bài toán hồi quy với tập huấn luyện $\mathcal{X} = \{x_1, \dots, x_N\}$ ($x_n \in \mathbb{R}^D$) và mục tiêu $\mathcal{Y} = \{y_1, \dots, y_N\}$ ($y_n \in \mathbb{R}$). Mô hình hồi quy tuyến tính giả định đầu ra chịu nhiễu Gaussian cộng tính với phương sai $\sigma^2$ cố định:

$$y_n = x_n^\top \theta + \epsilon_n, \qquad \epsilon_n \sim \mathcal{N}(0, \sigma^2) \iff p(y_n \mid x_n, \theta) = \mathcal{N}(y_n \mid x_n^\top \theta,\, \sigma^2)$$

Tổng quát hơn rất nhiều, ta có thể ánh xạ đầu vào qua một **hàm đặc trưng phi tuyến (feature map)** $\phi : \mathbb{R}^D \to \mathbb{R}^K$, ví dụ cơ sở đa thức bậc $K-1$ $\phi(x) = [1, x, x^2, \dots, x^{K-1}]^\top$ hoặc hàm cơ sở xuyên tâm (RBF):

$$p(y_n \mid x_n, \theta) = \mathcal{N}\big(y_n \mid \phi^\top(x_n)\theta,\, \sigma^2\big)$$

Điều kỳ diệu cần nhấn mạnh: **Hồi quy "tuyến tính" nghĩa là tuyến tính theo tham số $\theta$**, *không* nhất thiết tuyến tính theo đầu vào $x$! Nhờ vậy ta khớp được các đường cong phi tuyến cực kỳ linh hoạt trong khi bài toán tối ưu theo $\theta$ vẫn giữ trọn nghiệm giải tích dạng đóng.

Xếp các vector đầu vào thành **ma trận thiết kế (design / feature matrix)** $\Phi \in \mathbb{R}^{N \times K}$ (với hàng thứ $n$ là $\phi^\top(x_n)$; trong trường hợp đặc trưng đồng nhất $\phi(x) = x$, ký hiệu là $X \in \mathbb{R}^{N \times D}$) và ghép các mục tiêu thành vector $y = [y_1, \dots, y_N]^\top \in \mathbb{R}^N$. Với giả định các quan sát độc lập có điều kiện khi biết $\theta$, hàm hợp lý (likelihood) tách thành tích:

$$p(\mathcal{Y} \mid \mathcal{X}, \theta) = \prod_{n=1}^{N} p(y_n \mid x_n, \theta) = \prod_{n=1}^{N} \frac{1}{\sqrt{2\pi\sigma^2}}\exp\!\left(-\frac{(y_n - \phi^\top(x_n)\theta)^2}{2\sigma^2}\right)$$

### 7.2.2 Suy dẫn Chính xác Nghiệm Đóng $\theta_{\text{MLE}}$ và Phương sai Nhiễu $\sigma_{\text{MLE}}^2$

**Nguyên lý Ước lượng Hợp lý Cực đại (Maximum Likelihood Estimation — MLE)** tìm tham số $\theta_{\text{MLE}}$ cực đại hóa xác suất quan sát được dữ liệu huấn luyện. Vì $\log$ là hàm tăng ngặt, cực đại hóa $p(\mathcal{Y} \mid \mathcal{X}, \theta)$ hoàn toàn tương đương với cực tiểu hóa **Âm Log-Hợp lý (Negative Log-Likelihood — NLL)**:

$$\mathcal{L}(\theta) = -\log p(\mathcal{Y} \mid \mathcal{X}, \theta) = \frac{N}{2}\log(2\pi\sigma^2) + \frac{1}{2\sigma^2}\sum_{n=1}^{N}\big(y_n - \phi^\top(x_n)\theta\big)^2$$

Viết dưới dạng vector–ma trận gọn gàng:

$$\mathcal{L}(\theta) = \frac{1}{2\sigma^2}(y - \Phi\theta)^\top(y - \Phi\theta) + \text{const} = \frac{1}{2\sigma^2}\|y - \Phi\theta\|_2^2 + \text{const}$$

Đây là mối liên kết kinh điển giữa Xác suất và Tối ưu hóa: **Cực đại hóa hợp lý dưới giả định nhiễu Gaussian tương đương tuyệt đối với Tối thiểu hóa Tổng Bình phương Sai số (Ordinary Least Squares — OLS)!**

Tính gradient của $\mathcal{L}(\theta)$ theo $\theta$ (quy tắc giải tích ma trận Chương 4) và đặt bằng $0$:

$$\frac{\partial \mathcal{L}(\theta)}{\partial \theta} = \frac{1}{\sigma^2}\big(\theta^\top \Phi^\top \Phi - y^\top \Phi\big) = 0^\top \iff \Phi^\top \Phi\,\theta = \Phi^\top y$$

Hệ phương trình tuyến tính này gọi là **Phương trình Chuẩn (Normal Equations)**. Khi $\Phi$ có hạng cột đầy đủ ($\operatorname{rank}(\Phi) = K$, tức $\Phi^\top\Phi$ đối xứng xác định dương và khả nghịch), ta thu được nghiệm duy nhất dạng đóng:

$$\theta_{\text{MLE}} = (\Phi^\top \Phi)^{-1} \Phi^\top y$$

(Trong trường hợp hồi quy tuyến tính thuần $y = X\theta + \epsilon$, công thức là $\theta_{\text{MLE}} = (X^\top X)^{-1} X^\top y$.) Hơn nữa, ma trận Hessian $\nabla_\theta^2 \mathcal{L}(\theta) = \frac{1}{\sigma^2}\Phi^\top\Phi \succ 0$ xác nhận đây là **cực tiểu toàn cục duy nhất**.

Nếu phương sai nhiễu $\sigma^2$ cũng chưa biết, lấy đạo hàm $\mathcal{L}(\theta, \sigma^2)$ theo $\sigma^2$ và đặt bằng $0$:

$$\frac{\partial \mathcal{L}}{\partial \sigma^2} = \frac{N}{2\sigma^2} - \frac{1}{2\sigma^4}\|y - \Phi\theta_{\text{MLE}}\|_2^2 = 0 \implies \sigma_{\text{MLE}}^2 = \frac{1}{N}\sum_{n=1}^{N}\big(y_n - \phi^\top(x_n)\theta_{\text{MLE}}\big)^2$$

Chú ý rằng $\theta_{\text{MLE}}$ hoàn toàn không phụ thuộc vào $\sigma^2$, và $\sigma_{\text{MLE}}^2$ chính là phương sai thực nghiệm của các phần dư hồi quy (với độ chệch nhỏ $(N-K)/N$ tương tự hiệu chỉnh Bessel ở Chương 5).

### 7.2.3 Diễn giải Hình học: MLE là Phép Chiếu Trực giao

Mục 9.4 của *MML* trình bày một góc nhìn Đại số Tuyến tính tuyệt đẹp cho $\theta_{\text{MLE}}$. Vector dự đoán của mô hình trên $N$ điểm huấn luyện là:

$$\hat{y} = \Phi\theta_{\text{MLE}} = \Phi(\Phi^\top \Phi)^{-1}\Phi^\top y = P_{\operatorname{col}(\Phi)}\,y$$

Nhớ lại Chương 2 (Hình học Giải tích): ma trận $P = \Phi(\Phi^\top \Phi)^{-1}\Phi^\top \in \mathbb{R}^{N \times N}$ là ma trận **chiếu trực giao (orthogonal projection matrix)** ($P^2 = P$, $P^\top = P$) lên không gian con $K$-chiều $\operatorname{col}(\Phi) \subseteq \mathbb{R}^N$ sinh bởi $K$ cột của ma trận đặc trưng $\Phi$! Vector phần dư $r = y - \hat{y} = (I - P)y$ vuông góc hoàn toàn với mọi cột của $\Phi$: $\Phi^\top(y - \Phi\theta_{\text{MLE}}) = 0$. Nói cách khác, hồi quy MLE đơn giản tìm **điểm gần $y$ nhất theo khoảng cách Euclid** nằm bên trong không gian con các hàm đặc trưng $\operatorname{col}(\Phi)$.

:::concept Sụp đổ Đa cộng tuyến của $(X^\top X)^{-1}$ & Tại sao Không nên Tính Nghịch đảo Trực tiếp
Dù công thức $\theta_{\text{MLE}} = (\Phi^\top \Phi)^{-1}\Phi^\top y$ cực kỳ đẹp trên giấy, hai vấn đề nghiêm trọng xảy ra trong thực chiến:
1. **Thiếu hạng / Đa cộng tuyến (Multicollinearity) và $K > N$:** Nếu hai đặc trưng tương quan tuyến tính hoặc số đặc trưng $K$ vượt quá số mẫu $N$ (rất phổ biến với đa thức bậc cao hoặc dữ liệu gen/ảnh), ma trận $\Phi^\top\Phi \in \mathbb{R}^{K \times K}$ bị **suy biến (singular, $\det = 0$)** và không tồn tại nghịch đảo! Khi đó cần dùng **giả nghịch đảo Moore–Penrose** $\Phi^+ = V\Sigma^+ U^\top$ (từ SVD, Chương 3), cho ra nghiệm có chuẩn $\|\theta\|_2$ nhỏ nhất.
2. **Bình phương số điều kiện:** Ngay cả khi $\Phi^\top\Phi$ khả nghịch, số điều kiện của nó là $\kappa(\Phi^\top\Phi) = \kappa(\Phi)^2$ — phóng đại gấp bình phương sai số làm tròn dấu phẩy động! Vì vậy các thư viện khoa học (`numpy.linalg.lstsq`, `scipy`, LAPACK) **không bao giờ** tính $(\Phi^\top\Phi)^{-1}$, mà giải trực tiếp $\Phi\theta \approx y$ bằng **Phân tích QR** hoặc **SVD**.
3. **Bùng nổ trọng số khi Overfitting (Ví dụ 9.5 trong *MML*):** Khi tăng bậc đa thức $K$ gần bằng $N$, đường cong MLE luồn lách đi qua chính xác mọi điểm nhiễu bằng cách đẩy các hệ số $\theta_k$ lên giá trị khổng lồ trái dấu nhau (hàng nghìn đến hàng triệu) để triệt tiêu nhau tại các điểm huấn luyện nhưng nổ tung giữa các điểm. Đây là động lực trực tiếp dẫn tới ước lượng **MAP**.
:::

---

## 7.3 Ước lượng Hậu nghiệm Cực đại (MAP) và Bản chất Xác suất của Chuẩn hóa

### 7.3.1 Công thức Tổng quát của MAP

Để chế ngự sự bùng nổ trọng số của MLE, **Ước lượng Hậu nghiệm Cực đại (Maximum A Posteriori — MAP)** đặt một **phân phối tiên nghiệm (prior)** $p(\theta)$ lên vector tham số $\theta$ nhằm mã hóa niềm tin ban đầu rằng các trọng số nên nhỏ và gọn gàng. Thay vì chỉ tối đa hóa hợp lý $p(\mathcal{Y} \mid \mathcal{X}, \theta)$, MAP tìm điểm cực đại (mode) của phân phối hậu nghiệm $p(\theta \mid \mathcal{X}, \mathcal{Y})$ theo Định lý Bayes:

$$\theta_{\text{MAP}} = \arg\max_{\theta} p(\theta \mid \mathcal{X}, \mathcal{Y}) = \arg\max_{\theta} \frac{p(\mathcal{Y} \mid \mathcal{X}, \theta)\,p(\theta)}{p(\mathcal{Y} \mid \mathcal{X})}$$

Vì mẫu số $p(\mathcal{Y} \mid \mathcal{X})$ không phụ thuộc vào $\theta$, lấy âm log hai vế biến bài toán thành cực tiểu hóa tổng của **âm log-hợp lý** và **âm log-tiên nghiệm**:

$$\theta_{\text{MAP}} = \arg\min_{\theta} \Big\{ -\log p(\mathcal{Y} \mid \mathcal{X}, \theta) - \log p(\theta) \Big\}$$

### 7.3.2 Tiên nghiệm Gaussian $\iff$ Chuẩn hóa Ridge ($L_2$)

Đặt tiên nghiệm chuẩn đẳng hướng trung bình $0$ lên $\theta$: $p(\theta) = \mathcal{N}(\theta \mid 0, b^2 I_K)$. Khi đó:

$$-\log p(\theta) = \frac{1}{2b^2}\|\theta\|_2^2 + \text{const}$$

Cộng với âm log-hợp lý Gaussian $\frac{1}{2\sigma^2}\|y - \Phi\theta\|_2^2$ và nhân cả hai vế với $2\sigma^2 > 0$, hàm mục tiêu MAP trở thành:

$$\theta_{\text{MAP}} = \arg\min_{\theta \in \mathbb{R}^K} \left\{ \|y - \Phi\theta\|_2^2 + \frac{\sigma^2}{b^2}\|\theta\|_2^2 \right\}$$

Đây chính xác tuyệt đối là bài toán **Hồi quy Ridge (Tikhonov Regularization / $L_2$ Regularization)** với hệ số điều chuẩn $\lambda = \frac{\sigma^2}{b^2}$! Tỷ số $\lambda = \sigma^2 / b^2$ mang ý nghĩa vật lý sắc nét:
- Khi nhiễu dữ liệu $\sigma^2$ lớn hoặc niềm tin tiên nghiệm rất chặt ($b^2$ nhỏ), $\lambda$ lớn $\implies$ mô hình co mạnh trọng số về $0$, giảm phương sai.
- Khi dữ liệu sạch ($\sigma^2 \to 0$) hoặc tiên nghiệm phẳng ($b^2 \to \infty$), $\lambda \to 0$ $\implies$ MAP hội tụ về đúng MLE.

Đặt gradient bằng $0$ cho nghiệm đóng cực kỳ vững vàng về mặt số học:

$$\theta_{\text{MAP}} = \left(\Phi^\top \Phi + \frac{\sigma^2}{b^2} I_K\right)^{-1} \Phi^\top y = (\Phi^\top \Phi + \lambda I_K)^{-1} \Phi^\top y$$

Lợi ích kép của ma trận cộng $\lambda I_K$ ($\lambda > 0$): mọi trị riêng của $\Phi^\top\Phi$ đều được dịch tăng thêm $+\lambda$, đảm bảo ma trận $(\Phi^\top\Phi + \lambda I_K)$ **LUÔN xác định dương và khả nghịch** ngay cả khi $K \gg N$ hoặc dữ liệu bị đa cộng tuyến hoàn toàn!

### 7.3.3 Tiên nghiệm Laplace $\iff$ Chuẩn hóa Lasso ($L_1$) và Tính Thưa

Điều gì xảy ra nếu ta thay tiên nghiệm Gaussian bằng **phân phối Laplace** (mũ hai phía — double exponential) có đỉnh nhọn sắc tại $0$ và đuôi dày hơn Gaussian?

$$p(\theta) = \prod_{k=1}^{K} \frac{1}{2b}\exp\!\left(-\frac{|\theta_k|}{b}\right) = \frac{1}{(2b)^K}\exp\!\left(-\frac{\|\theta\|_1}{b}\right)$$

Lấy âm log-tiên nghiệm cho $-\log p(\theta) = \frac{1}{b}\|\theta\|_1 + \text{const}$, biến bài toán MAP thành **Hồi quy Lasso (Tibshirani, 1996)** với $\lambda = \frac{2\sigma^2}{b}$:

$$\theta_{\text{Lasso}} = \arg\min_{\theta \in \mathbb{R}^K} \left\{ \|y - \Phi\theta\|_2^2 + \lambda \|\theta\|_1 \right\}$$

**So sánh sâu giữa Ridge ($L_2$) và Lasso ($L_1$):**

| Tiêu chí | Ridge ($L_2$: $\lambda\|\theta\|_2^2$) | Lasso ($L_1$: $\lambda\|\theta\|_1$) |
| :--- | :--- | :--- |
| Tiên nghiệm Bayes tương đương | Gaussian $\mathcal{N}(0, b^2 I)$ | Laplace $\text{Laplace}(0, b)$ |
| Hình dạng miền ràng buộc $\|\theta\|_p \le t$ | Hình cầu trơn ($L_2$-ball) | Hình bát diện / kim cương có góc nhọn trên trục tọa độ |
| Nghiệm dạng đóng | Có: $(\Phi^\top\Phi + \lambda I)^{-1}\Phi^\top y$ | Không (bất khả vi tại $\theta_k = 0$; giải bằng Coordinate Descent / ISTA) |
| Tính thưa (Sparsity) | Co trọng số nhỏ dần nhưng **hiếm khi bằng đúng $0$** | Đẩy nhiều trọng số về **chính xác $0$** (tự động chọn lọc đặc trưng) |
| Hành vi với đặc trưng tương quan | Chia đều trọng số giữa các đặc trưng tương quan | Thường chọn một đặc trưng và loại các đặc trưng còn lại |

Về mặt hình học tối ưu có ràng buộc (Chương 6), các đường đồng mức elip của hàm mất mát $\|y - \Phi\theta\|_2^2$ khi mở rộng dần sẽ chạm vào miền ràng buộc $\|\theta\|_1 \le t$ với xác suất áp đảo tại đúng các **đỉnh nhọn nằm trên các trục tọa độ** (nơi một hoặc nhiều tọa độ $\theta_k = 0$), sinh ra lời giải thưa tự nhiên.

---

## 7.4 Hồi quy Tuyến tính Bayes Toàn phần (Bayesian Linear Regression)

Cả MLE lẫn MAP đều chỉ là **ước lượng điểm (point estimates)**: chúng nén toàn bộ tri thức thu được từ dữ liệu vào *một vector duy nhất* $\theta^*$ và vứt bỏ hoàn toàn thông tin về việc ta **tự tin đến mức nào** vào ước lượng đó. Hệ quả là tại những vùng đầu vào $x_*$ nằm rất xa tập huấn luyện (ngoại suy — extrapolation), mô hình MLE/MAP vẫn đưa ra dự đoán với độ chắc chắn giả tạo như nhau!

**Hồi quy Tuyến tính Bayes (Mục 9.3, *MML*)** đẩy triết lý Bayes tới tận cùng: ta *không bao giờ chốt một điểm $\theta^*$ duy nhất*, mà tính **toàn bộ phân phối hậu nghiệm $p(\theta \mid \mathcal{X}, \mathcal{Y})$** rồi **lấy tích phân trung bình trên mọi tham số khả dĩ** khi dự đoán.

### 7.4.1 Thiết lập Mô hình và Dự đoán Tiên nghiệm

Xét mô hình liên hợp Gaussian–Gaussian (Phương trình 9.35 trong *MML*):

$$\text{Tiên nghiệm:} \quad p(\theta) = \mathcal{N}(\theta \mid m_0, S_0)$$

$$\text{Hợp lý:} \quad p(y \mid x, \theta) = \mathcal{N}\big(y \mid \phi^\top(x)\theta,\, \sigma^2\big) \implies p(y \mid \mathcal{X}, \theta) = \mathcal{N}(y \mid \Phi\theta,\, \sigma^2 I_N)$$

Trước khi nhìn thấy bất kỳ dữ liệu huấn luyện nào, **phân phối dự đoán tiên nghiệm (prior predictive distribution)** tại điểm $x_*$ thu được bằng cách biên hóa (tích phân) loại bỏ $\theta$:

$$p(y_* \mid x_*) = \int p(y_* \mid x_*, \theta)\,p(\theta)\,d\theta = \mathcal{N}\big(y_* \;\big|\; \phi^\top(x_*) m_0,\; \phi^\top(x_*) S_0 \phi(x_*) + \sigma^2\big)$$

Chú ý nguồn gốc phương sai dự đoán: vì $y_* = \phi^\top(x_*)\theta + \epsilon$ với $\theta \sim \mathcal{N}(m_0, S_0)$ độc lập với $\epsilon \sim \mathcal{N}(0, \sigma^2)$, quy tắc biến đổi affine Gaussian (Chương 5) lập tức cho $\mathbb{V}[y_*] = \phi^\top(x_*) S_0 \phi(x_*) + \sigma^2$.

### 7.4.2 Định lý 9.1: Phân phối Hậu nghiệm của Tham số $p(\theta \mid \mathcal{X}, \mathcal{Y})$

Áp dụng Định lý Bayes:

$$p(\theta \mid \mathcal{X}, \mathcal{Y}) = \frac{p(\mathcal{Y} \mid \mathcal{X}, \theta)\,p(\theta)}{p(\mathcal{Y} \mid \mathcal{X})}$$

Lấy log tử số và chỉ giữ các số hạng phụ thuộc vào $\theta$:

$$\log p(\theta \mid \mathcal{X}, \mathcal{Y}) = -\frac{1}{2}\Big[\sigma^{-2}(y - \Phi\theta)^\top(y - \Phi\theta) + (\theta - m_0)^\top S_0^{-1}(\theta - m_0)\Big] + \text{const}$$

Khai triển và gom nhóm theo bậc hai và bậc nhất của $\theta$:

$$\log p(\theta \mid \mathcal{X}, \mathcal{Y}) = -\frac{1}{2}\Big[\theta^\top\big(S_0^{-1} + \sigma^{-2}\Phi^\top\Phi\big)\theta - 2\big(S_0^{-1}m_0 + \sigma^{-2}\Phi^\top y\big)^\top \theta\Big] + \text{const}$$

So sánh trực tiếp với dạng chuẩn $-\frac{1}{2}(\theta - m_N)^\top S_N^{-1}(\theta - m_N) = -\frac{1}{2}[\theta^\top S_N^{-1}\theta - 2 m_N^\top S_N^{-1}\theta] + \text{const}$ bằng kỹ thuật **hoàn chỉnh bình phương (completing the squares)**, ta chứng minh được **Định lý 9.1 (*MML*)**:

$$p(\theta \mid \mathcal{X}, \mathcal{Y}) = \mathcal{N}(\theta \mid m_N, S_N)$$

với ma trận hiệp phương sai hậu nghiệm $S_N$ và vector trung bình hậu nghiệm $m_N$ có dạng đóng chính xác:

$$S_N = \left(S_0^{-1} + \sigma^{-2}\Phi^\top \Phi\right)^{-1}$$

$$m_N = S_N\left(S_0^{-1} m_0 + \sigma^{-2}\Phi^\top y\right)$$

Hãy chiêm ngưỡng cấu trúc đối xứng tuyệt đẹp của hai phương trình này:
1. **Độ chính xác cộng dồn tuyến tính:** $S_N^{-1} = S_0^{-1} + \sigma^{-2}\Phi^\top\Phi$. Mỗi điểm dữ liệu mới $\phi(x_n)$ cộng thêm một ma trận hạng 1 dương $\sigma^{-2}\phi(x_n)\phi^\top(x_n)$ vào ma trận độ chính xác, làm hiệp phương sai hậu nghiệm $S_N$ **thu hẹp liên tục** theo dữ liệu (nên có thể **cập nhật tuần tự / online learning** mà không cần lưu dữ liệu cũ!).
2. **Trung bình hậu nghiệm là tổ hợp lồi có trọng số theo độ chính xác:** Khi $m_0 = 0$ và $S_0 = b^2 I$, $m_N = (\Phi^\top\Phi + \frac{\sigma^2}{b^2}I)^{-1}\Phi^\top y = \theta_{\text{MAP}}$ — vì phân phối Gaussian đối xứng, **trung bình hậu nghiệm trùng khớp chính xác với ước lượng MAP**!
3. Khi $N \to \infty$, hạng tử dữ liệu $\sigma^{-2}\Phi^\top\Phi$ áp đảo $S_0^{-1}$, nên $m_N \to \theta_{\text{MLE}}$ và $S_N \to 0$.

### 7.4.3 Phân phối Dự đoán Hậu nghiệm (Posterior Predictive Distribution)

Để dự đoán đầu ra $y_*$ tại một đầu vào mới $x_*$, ta lấy tích phân trung bình theo *toàn bộ* phân phối hậu nghiệm $p(\theta \mid \mathcal{X}, \mathcal{Y}) = \mathcal{N}(m_N, S_N)$:

$$p(y_* \mid \mathcal{X}, \mathcal{Y}, x_*) = \int p(y_* \mid x_*, \theta)\,p(\theta \mid \mathcal{X}, \mathcal{Y})\,d\theta = \int \mathcal{N}\big(y_* \mid \phi^\top(x_*)\theta,\, \sigma^2\big)\,\mathcal{N}(\theta \mid m_N, S_N)\,d\theta$$

Áp dụng tính chất biến đổi tuyến tính của Gaussian (Chương 5), tích phân này có nghiệm đóng chính xác:

$$p(y_* \mid \mathcal{X}, \mathcal{Y}, x_*) = \mathcal{N}\Big(y_* \;\Big|\; \phi^\top(x_*) m_N,\;\; \phi^\top(x_*) S_N \phi(x_*) + \sigma^2\Big)$$

:::concept Hai Loại Bất định trong Phương sai Dự đoán Bayes: Epistemic vs. Aleatoric
Nhìn kỹ công thức phương sai dự đoán hậu nghiệm tại điểm kiểm tra $x_*$:

$$\mathbb{V}[y_* \mid \mathcal{X}, \mathcal{Y}, x_*] = \underbrace{\phi^\top(x_*) S_N \phi(x_*)}_{\text{Bất định Nhận thức (Epistemic)}} + \underbrace{\sigma^2}_{\text{Bất định Ngẫu nhiên (Aleatoric)}}$$

Sự tách bạch này là một trong những món quà quý giá nhất của Suy luận Bayes cho kỹ thuật AI an toàn (xe tự hành, chẩn đoán y tế, khám phá vật liệu):
1. **Bất định Nhận thức (Epistemic / Model Uncertainty) $\phi^\top(x_*) S_N \phi(x_*)$:** Phản ánh sự thiếu hiểu biết về tham số $\theta$ do dữ liệu huấn luyện hữu hạn. Ở những vùng dày đặc dữ liệu huấn luyện, $\phi(x_*)$ nằm theo các hướng có độ chính xác $\Phi^\top\Phi$ lớn nên $S_N$ rất nhỏ $\implies$ dải tin cậy bó hẹp sát đường trung bình. Ngược lại, khi $x_*$ nằm ở vùng **ngoại suy ngoài phân phối (Out-of-Distribution — OOD)** nơi chưa từng có dữ liệu, $\phi^\top(x_*) S_N \phi(x_*)$ **phình rộng ra**, cảnh báo tường minh rằng *"Mô hình không biết chắc chắn ở vùng này!"* Đặc biệt, bất định nhận thức **giảm dần về $0$** khi ta thu thập thêm dữ liệu ở vùng đó (nền tảng của **Active Learning** và **Bayesian Optimization**!).
2. **Bất định Ngẫu nhiên (Aleatoric / Data Uncertainty) $\sigma^2$:** Nhiễu đo lường nội tại của tự nhiên — *không bao giờ giảm* dù có thu thập vô hạn dữ liệu huấn luyện.

Không một mô hình ước lượng điểm thuần túy nào (OLS/Ridge/Lasso) có thể tự động sinh ra thành phần bất định nhận thức $\phi^\top(x_*) S_N \phi(x_*)$ phụ thuộc vị trí đầu vào $x_*$ như vậy!
:::

---

## 7.5 Mô hình Đồ thị Có hướng và Chọn Mô hình bằng Hợp lý Biên (Occam's Razor)

### 7.5.1 Mô hình Đồ thị Có hướng (Bayesian Networks) và Tính $d$-Separation

Trong Mục 8.5 của *MML*, phân phối đồng thời của nhiều biến ngẫu nhiên $(x_1, \dots, x_K)$ được trực quan hóa bằng một **Đồ thị Không chu trình Có hướng (Directed Acyclic Graph — DAG)**, nơi mỗi nút là một biến ngẫu nhiên và mỗi cạnh hướng biểu diễn phụ thuộc có điều kiện trực tiếp. Phân phối đồng thời phân rã gọn gàng theo tập nút cha $\operatorname{Pa}(x_k)$:

$$p(x_1, \dots, x_K) = \prod_{k=1}^{K} p\big(x_k \mid \operatorname{Pa}(x_k)\big)$$

Mọi quan hệ độc lập có điều kiện trong đồ thị đều được quyết định hoàn toàn bằng quy tắc **$d$-separation** dựa trên ba cấu trúc bộ ba cơ bản giữa $A, B, C$:
1. **Chuỗi (Chain) $A \to C \to B$:** $A$ và $B$ phụ thuộc, nhưng trở nên độc lập có điều kiện khi biết $C$ ($A \perp\!\!\!\perp B \mid C$ — $C$ *chặn* đường đi).
2. **Nhánh rẽ (Fork / Common Cause) $A \leftarrow C \to B$:** $A$ và $B$ phụ thuộc qua nguyên nhân chung $C$, nhưng độc lập có điều kiện khi biết $C$ ($A \perp\!\!\!\perp B \mid C$).
3. **Điểm hội tụ (Collider / Common Effect) $A \to C \leftarrow B$:** Hành vi **ngược hoàn toàn**! Khi *chưa* quan sát $C$ (hoặc con cháu của $C$), $A$ và $B$ độc lập biên ($A \perp\!\!\!\perp B$). Nhưng ngay khi quan sát $C$, đường đi được *mở thông* và $A, B$ trở nên phụ thuộc có điều kiện (**hiệu ứng Explaining Away**: nếu thấy bãi cỏ ướt $C$, việc biết trời không mưa $A$ lập tức đẩy xác suất vòi tưới hoạt động $B$ lên gần $1$!).

### 7.5.2 Chọn Mô hình Bayes: Hợp lý Biên (Marginal Likelihood) và Thừa số Bayes

Quay lại bài toán chọn mô hình (Model Selection — ví dụ chọn bậc đa thức $M \in \{1, 2, \dots, 10\}$ hay chọn siêu tham số $b^2, \sigma^2$). Cross-Validation đòi hỏi phải cắt bớt dữ liệu huấn luyện để làm tập kiểm định và tốn nhiều vòng huấn luyện lại. Suy luận Bayes cung cấp một cơ chế tự nhiên hơn nhiều: đánh giá trực tiếp xác suất của dữ liệu quan sát dưới giả thuyết mô hình $\mathcal{M}_k$ thông qua **Hợp lý Biên / Bằng chứng (Marginal Likelihood / Model Evidence)**:

$$p(\mathcal{D} \mid \mathcal{M}_k) = \int p(\mathcal{D} \mid \theta, \mathcal{M}_k)\,p(\theta \mid \mathcal{M}_k)\,d\theta$$

Xác suất hậu nghiệm của từng mô hình thỏa mãn $p(\mathcal{M}_k \mid \mathcal{D}) \propto p(\mathcal{D} \mid \mathcal{M}_k)\,p(\mathcal{M}_k)$. Để so sánh hai mô hình cạnh tranh $\mathcal{M}_1$ và $\mathcal{M}_2$ (với tiên nghiệm mô hình bằng nhau), ta tính **Thừa số Bayes (Bayes Factor)**:

$$\text{BF}_{12} = \frac{p(\mathcal{D} \mid \mathcal{M}_1)}{p(\mathcal{D} \mid \mathcal{M}_2)}$$

**Nghiệm đóng cho Hồi quy Tuyến tính Bayes (*MML*, Mục 9.3.5):** Với mô hình $y = \Phi\theta + \epsilon$, $\theta \sim \mathcal{N}(m_0, S_0)$ và $\epsilon \sim \mathcal{N}(0, \sigma^2 I_N)$, ta có ngay phân phối biên của vector mục tiêu $y$ (vì $y$ là tổ hợp tuyến tính của hai Gaussian độc lập $\theta$ và $\epsilon$):

$$p(y \mid \mathcal{X}) = \int \mathcal{N}(y \mid \Phi\theta, \sigma^2 I_N)\,\mathcal{N}(\theta \mid m_0, S_0)\,d\theta = \mathcal{N}\big(y \;\big|\; \Phi m_0,\; \Phi S_0 \Phi^\top + \sigma^2 I_N\big)$$

Đặt $C = \Phi S_0 \Phi^\top + \sigma^2 I_N$. Lấy log-hợp lý biên (log-evidence):

$$\log p(y \mid \mathcal{X}) = -\frac{N}{2}\log(2\pi) - \underbrace{\frac{1}{2}(y - \Phi m_0)^\top C^{-1}(y - \Phi m_0)}_{\text{Sai số khớp dữ liệu (Data Fit)}} - \underbrace{\frac{1}{2}\log|C|}_{\text{Phạt Độ phức tạp (Complexity Penalty)}}$$

:::concept Dao cạo Occam Bayes (Bayesian Occam's Razor): Tại sao Marginal Likelihood Tự chống Overfitting?
Một câu hỏi tuyệt hay: tại sao tối đa hóa **hợp lý cực đại** $\max_\theta p(\mathcal{D} \mid \theta, \mathcal{M}_k)$ luôn thiên vị mô hình càng phức tạp càng tốt (dẫn đến overfitting), trong khi tối đa hóa **hợp lý biên** $p(\mathcal{D} \mid \mathcal{M}_k) = \int p(\mathcal{D} \mid \theta, \mathcal{M}_k)p(\theta \mid \mathcal{M}_k)\,d\theta$ lại **tự động trừng phạt các mô hình quá phức tạp** mà không cần bất kỳ tập kiểm định (validation set) nào?

Bí mật nằm ở định luật bảo toàn tổng xác suất $\int p(\mathcal{D} \mid \mathcal{M}_k)\,d\mathcal{D} = 1$ trên không gian mọi tập dữ liệu khả dĩ $\mathcal{D}$:
- Một mô hình **quá đơn giản** ($\mathcal{M}_1$, bậc 1) chỉ sinh ra được một tập hẹp các tập dữ liệu gần thẳng; nếu dữ liệu thật cong, $p(\mathcal{D} \mid \mathcal{M}_1)$ cực kỳ thấp.
- Một mô hình **quá phức tạp** ($\mathcal{M}_3$, bậc 9) có thể khớp được *rất nhiều* loại tập dữ liệu khác nhau (từ đường thẳng đến mọi đường ngoằn ngoèo), nên khối lượng xác suất tổng bằng $1$ của nó bị **trải loãng cực mỏng** trên toàn bộ không gian dữ liệu! Hậu quả là trên một tập dữ liệu cụ thể $\mathcal{D}$, dù tồn tại một tham số $\theta_{\text{MLE}}$ rất nhỏ khớp hoàn hảo, thể tích vùng tham số tốt quanh $\theta_{\text{MLE}}$ quá bé so với thể tích không gian tiên nghiệm — làm hạng tử $-\frac{1}{2}\log|C|$ (chính là log thể tích các tập dữ liệu có thể sinh ra) kéo tụt $p(\mathcal{D} \mid \mathcal{M}_3)$ xuống thấp!
- Một mô hình **vừa vặn** ($\mathcal{M}_2$, bậc 3) đủ linh hoạt để khớp tốt dữ liệu thật nhưng không lãng phí khối lượng xác suất vào các đường cong vô lý $\implies$ đạt **đỉnh Marginal Likelihood** cao nhất!

Nguyên lý tối ưu siêu tham số (như $\sigma^2, b^2$ hoặc siêu tham số kernel trong Gaussian Processes) bằng cách cực đại hóa $\log p(y \mid \mathcal{X})$ được gọi là **Empirical Bayes** hay **Type-II Maximum Likelihood**.
:::

---

## 7.6 Đối chiếu 2026: Hiện tượng Double Descent, Grokking & Học sâu Quá tham số hóa

:::modern2026 Từ Đường cong Bias–Variance Cổ điển tới Double Descent & Grokking (2020 → 2026) | status=evolved
Phân rã Bias–Variance (Mục 7.1.4) và cảnh báo chống overfitting của *MML* (2020) hoàn toàn chính xác trong **chế độ cổ điển thiếu tham số hóa ($P < N$)**. Tuy nhiên, thực nghiệm và lý thuyết học sâu giai đoạn 2019–2026 trên các mạng nơ-ron sâu và LLM có hàng tỷ tham số ($P \gg N$) đã mở rộng bức tranh tổng quát hóa theo những hướng hoàn toàn bất ngờ:

1. **Hiện tượng Giảm kép (Double Descent — Belkin et al., 2019; Nakkiran et al., 2020):**
   Khi tăng dần số lượng tham số $P$ (hoặc chiều rộng mạng) vượt qua ngưỡng $N$:
   - Trong vùng cổ điển $P < N$, sai số kiểm tra đi theo đúng đường cong chữ U (giảm rồi tăng).
   - Ngay tại **ngưỡng nội suy (interpolation threshold)** $P \approx N$ — nơi mô hình vừa đủ sức đạt $0\%$ sai số huấn luyện — sai số kiểm tra **vọt lên đỉnh cực đại (chế độ quá khớp tồi tệ nhất)** vì ma trận $\Phi^\top\Phi$ (hoặc Jacobian đặc trưng) có trị riêng nhỏ nhất tiến sát $0$ ($\kappa \to \infty$), đẩy chuẩn trọng số $\|\theta\|_2$ bùng nổ!
   - Nhưng điều kỳ diệu xảy ra ở **chế độ hiện đại quá tham số hóa ($P \gg N$)**: tiếp tục tăng $P$ làm sai số kiểm tra **giảm lần thứ hai** xuống mức thậm chí còn thấp hơn cả đáy chữ U cổ điển! Giải thích toán học (Bartlett et al. 2020 — *Benign Overfitting*; Hastie et al. 2022): trong không gian siêu nhiều chiều có vô số nghiệm nội suy $\Phi\theta = y$, thuật toán Gradient Descent (khởi tạo nhỏ) mang **điều chuẩn ẩn (implicit bias)** tự động chọn ra **nghiệm có chuẩn $L_2$ cực tiểu (minimum-norm interpolator)** — nghiệm mượt nhất có thể trong không gian hàm, giúp hấp thụ nhiễu vào các chiều yếu mà không phá hủy thành phần tín hiệu chính!

2. **Hiện tượng Grokking — Tổng quát hóa Trễ (Power et al., 2022; Liu et al., 2023–2025):**
   Trên các tác vụ thuật toán và suy luận cấu trúc (số học modulo, đại số nhóm, đồ thị suy luận), khi huấn luyện Transformer bằng AdamW có **weight decay**, mô hình ban đầu học thuộc lòng 100% tập huấn luyện trong vài trăm bước trong khi độ chính xác kiểm tra vẫn dậm chân tại mức đoán mò ($0$–$5\%$). Nhưng nếu tiếp tục huấn luyện lâu hơn gấp $10$–$100\times$ (dù training loss đã gần bằng $0$), độ chính xác kiểm tra bất ngờ **nhảy vọt từ $0\%$ lên $100\%$**! Phân tích cơ học (Mechanistic Interpretability, Nanda et al., 2023–2025) chứng minh: ban đầu mạng xây mạch "ghi nhớ" phức tạp có chuẩn trọng số lớn; theo thời gian, hạng tử điều chuẩn $L_2$ (weight decay — chính là tiên nghiệm Gaussian của MAP ở Mục 7.3!) chậm rãi ép mạng chuyển pha sang một **mạch thuật toán tổng quát gọn nhẹ hơn** (ví dụ biến đổi Fourier rời rạc trong không gian nhúng) có chuẩn trọng số thấp hơn hẳn — một minh chứng sống động cho nguyên lý Dao cạo Occam ngay trong mạng nơ-ron sâu!

3. **Suy luận Bayes và Định lượng Bất định Năm 2026:**
   Vì tính hậu nghiệm chính xác $p(\theta \mid \mathcal{D})$ bất khả thi cho mạng nơ-ron trăm triệu/tỷ tham số, hệ sinh thái 2025–2026 áp dụng hai nhánh kế thừa trực tiếp từ Chương 7:
   - **Xấp xỉ Bayes thực dụng trên không gian con:** **Laplace Approximation** (xấp xỉ hậu nghiệm bằng Gaussian quanh điểm MAP dùng ma trận Hessian/GGN tại các tầng cuối hoặc ngay trên không gian hạng thấp **Bayesian LoRA**), **Deep Ensembles** và **SWAG**.
   - **Dự đoán Bảo giác (Conformal Prediction):** Một khung phi tham số cực kỳ phổ biến năm 2024–2026 bổ trợ cho Bayes, cung cấp tập dự đoán có **bảo đảm phủ xác suất hữu hạn mẫu** $P(y_* \in \mathcal{C}(x_*)) \ge 1 - \alpha$ mà không cần giả định phân phối Gaussian.

**Kết luận 2026:** Đánh đổi Bias–Variance cổ điển không sai, nhưng chỉ là nửa đầu của đường cong tổng quát hóa; ở quy mô quá tham số hóa của học sâu hiện đại, điều chuẩn ẩn của bộ tối ưu hóa (Minimum-Norm Interpolation, Weight Decay dẫn tới Grokking) và các kỹ thuật lượng hóa bất định mới đang định hình lại toàn bộ lý thuyết tổng quát hóa.
:::

---

## 7.7 Tổng kết Chương 7

Trong chương này, chúng ta đã đi xuyên suốt con đường từ dữ liệu thô tới mô hình dự đoán có căn cứ xác suất chặt chẽ:

- **ERM, Cross-Validation & Bias–Variance:** Giảm thiểu rủi ro thực nghiệm đơn thuần dễ dẫn tới overfitting; phân rã $\text{MSE} = \text{Bias}^2 + \text{Var} + \sigma^2$ định lượng sự đánh đổi giữa độ phức tạp và tính ổn định, trong khi **Nested CV** đảm bảo đánh giá tổng quát hóa không rò rỉ dữ liệu.
- **MLE & Hình học Chiếu Trực giao:** Dưới nhiễu Gaussian, MLE quy về bình phương tối thiểu với nghiệm $\theta_{\text{MLE}} = (\Phi^\top\Phi)^{-1}\Phi^\top y$, chính là tọa độ phép chiếu trực giao của $y$ lên không gian cột $\operatorname{col}(\Phi)$.
- **MAP $\iff$ Điều chuẩn:** Tiên nghiệm Gaussian sinh ra **Ridge ($L_2$)** $\theta_{\text{MAP}} = (\Phi^\top\Phi + \lambda I)^{-1}\Phi^\top y$ giúp ổn định hóa ma trận suy biến; tiên nghiệm Laplace sinh ra **Lasso ($L_1$)** tạo lời giải thưa chọn lọc đặc trưng.
- **Hồi quy Tuyến tính Bayes & Hợp lý Biên:** Hậu nghiệm Gaussian $\mathcal{N}(m_N, S_N)$ dẫn tới phân phối dự đoán hậu nghiệm $\mathcal{N}(\phi^\top(x_*)m_N,\, \phi^\top(x_*)S_N\phi(x_*) + \sigma^2)$ tách bạch bất định nhận thức (epistemic) và nhiễu ngẫu nhiên (aleatoric), đồng thời **Marginal Likelihood** tự động thực thi Dao cạo Occam Bayes trong chọn mô hình.
- **Cập nhật 2026:** Đường cong chữ U cổ điển mở rộng sang **Double Descent** và **Grokking** trong mạng quá tham số hóa.

Ở **Chương 8 — chương cuối cùng của sách**, chúng ta sẽ vận dụng toàn bộ kho vũ khí toán học từ Chương 1 đến Chương 7 để giải phẫu **Ba Mô hình Trụ cột kinh điển của Học máy**: Giảm chiều **PCA**, Ước lượng Mật độ **GMM (thuật toán EM & ELBO)** và Phân loại **SVM (Đối ngẫu QP & Kernel Trick)**.
