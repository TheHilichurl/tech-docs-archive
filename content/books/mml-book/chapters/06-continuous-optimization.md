# Chương 6: Tối ưu hóa Liên tục — Gradient Descent, Tối ưu Lồi, Nhân tử Lagrange & KKT

Mọi thuật toán Học máy khi triển khai trên máy tính đều quy về một bài toán **tối ưu hóa số (numerical optimization)**. Sau khi đã biểu diễn dữ liệu thành vector (Chương 1–2), chọn mô hình xác suất hoặc hàm dự đoán (Chương 5 & 7) và đo lường độ lệch bằng một hàm mục tiêu $f(\theta)$, công việc "huấn luyện" (training) thực chất là tìm bộ tham số $\theta^* \in \mathbb{R}^D$ cực tiểu hóa hàm mục tiêu đó. Vì không gian tham số là liên tục $\mathbb{R}^D$ (thay vì rời rạc như tối ưu tổ hợp), nhánh toán học cốt lõi chi phối toàn bộ lĩnh vực này là **Tối ưu hóa Liên tục (Continuous Optimization)** — nội dung Chương 7 gốc trong *Mathematics for Machine Learning*.

Chương này phân tích trọn vẹn hai trụ cột lớn của tối ưu hóa liên tục: (1) **Tối ưu không ràng buộc** bằng các phương pháp bậc nhất (**Gradient Descent**, phân tích số điều kiện Hessian, **Momentum** và **Stochastic Gradient Descent**), và (2) **Tối ưu có ràng buộc & Tối ưu Lồi** thông qua **Nhân tử Lagrange**, **Tính đối ngẫu Lagrangian (yếu và mạnh)**, hệ điều kiện **KKT (Karush–Kuhn–Tucker)**, **Quy hoạch Tuyến tính (LP)**, **Quy hoạch Toàn phương (QP)** và **Biến đổi Legendre–Fenchel (Liên hợp Lồi)**. Cuối chương là bức tranh tiến hóa mạnh mẽ của các bộ tối ưu hóa cho mạng nơ-ron sâu và LLM giai đoạn 2020–2026: từ **AdamW** tới thế hệ tiền điều kiện hóa ma trận và trực giao hóa gradient mới nhất (**Shampoo**, **SOAP** và **Muon**).

---

## 6.1 Bài toán Tối ưu Không ràng buộc và Gradient Descent

### 6.1.1 Điểm Dừng, Cực tiểu Cục bộ và Cực tiểu Toàn cục

Xét bài toán tối ưu hóa không ràng buộc trên một hàm mục tiêu khả vi $f : \mathbb{R}^D \to \mathbb{R}$:

$$\min_{x \in \mathbb{R}^D} f(x)$$

(Theo quy ước của Học máy, mọi bài toán tối ưu đều viết dưới dạng cực tiểu hóa; nếu cần cực đại hóa $g(x)$, ta đơn giản cực tiểu hóa $-g(x)$.)

Trong trường hợp một chiều, xét hàm đa thức bậc bốn từ *MML* (Phương trình 7.1):

$$\ell(x) = x^4 + 7x^3 + 5x^2 - 17x + 3$$

Các **điểm dừng (stationary points)** là nghiệm thực của phương trình đạo hàm bậc nhất bằng $0$:

$$\frac{d\ell(x)}{dx} = 4x^3 + 21x^2 + 10x - 17 = 0$$

Phương trình bậc ba này có ba nghiệm thực xấp xỉ $x_1 \approx -4.5$, $x_2 \approx -1.4$ và $x_3 \approx 0.7$. Để phân loại từng điểm dừng, ta xét **kiểm định đạo hàm bậc hai**:

$$\frac{d^2\ell(x)}{dx^2} = 12x^2 + 42x + 10$$

- Tại $x_1 \approx -4.5$: $\ell''(x_1) > 0$ và $\ell(x_1) \approx -47$ — đây là **cực tiểu toàn cục (global minimum)**.
- Tại $x_2 \approx -1.4$: $\ell''(x_2) < 0$ — đây là **cực đại cục bộ (local maximum)**.
- Tại $x_3 \approx 0.7$: $\ell''(x_3) > 0$ nhưng $\ell(x_3) > \ell(x_1)$ — đây chỉ là **cực tiểu cục bộ (local minimum)**.

Trong không gian nhiều chiều $\mathbb{R}^D$, điều kiện cần bậc nhất tại điểm cực tiểu $x^*$ là $\nabla f(x^*) = 0^\top$, và điều kiện đủ bậc hai là ma trận **Hessian** $H(x^*) = \nabla^2 f(x^*)$ **xác định dương** ($H(x^*) \succ 0$). Nếu $H(x^*)$ có cả trị riêng dương và trị riêng âm, $x^*$ là **điểm yên ngựa (saddle point)** — một hiện tượng cực kỳ phổ biến trong mạng nơ-ron sâu hàng tỷ tham số, nơi xác suất để mọi trị riêng cùng dấu gần như bằng $0$.

Hơn nữa, theo **Định lý Abel–Ruffini (1826)**, ngay cả với đa thức một biến bậc $5$ trở lên cũng không tồn tại công thức nghiệm đại số tổng quát. Do đó, trong hầu hết bài toán Học máy, ta không thể giải trực tiếp $\nabla f(x) = 0$ bằng đại số mà phải dùng thuật toán lặp số học, khởi đầu từ điểm $x_0$ và di chuyển dần xuống đáy thung lũng.

### 6.1.2 Thuật toán Gradient Descent

Theo quy ước vector hàng của *MML* (Chương 4), gradient $(\nabla f)(x) \in \mathbb{R}^{1 \times D}$ luôn **vuông góc với đường đồng mức (contour line)** $f(x) = c$ và chỉ theo **hướng tăng dốc nhất (steepest ascent)**. Do đó, hướng giảm nhanh nhất cục bộ chính là hướng ngược gradient $-(\nabla f(x))^\top \in \mathbb{R}^D$.

Thuật toán **Hạ Gradient (Gradient Descent)** cập nhật lặp theo quy tắc:

$$x_{i+1} = x_i - \gamma_i \big((\nabla f)(x_i)\big)^\top$$

trong đó $\gamma_i > 0$ là **kích thước bước (step-size)** hay **tốc độ học (learning rate)**. Khai triển Taylor bậc nhất quanh $x_i$ cho thấy vì sao bước đi này đảm bảo giảm hàm mục tiêu khi $\gamma_i$ đủ nhỏ:

$$f(x_{i+1}) = f\big(x_i - \gamma_i \nabla f(x_i)^\top\big) \approx f(x_i) - \gamma_i \|\nabla f(x_i)\|_2^2 \le f(x_i)$$

**Ví dụ 7.1 (*MML*):** Xét hàm toàn phương hai chiều:

$$f(x) = \frac{1}{2} x^\top \begin{bmatrix} 2 & 1 \\ 1 & 20 \end{bmatrix} x - \begin{bmatrix} 5 \\ 3 \end{bmatrix}^\top x, \qquad \nabla f(x) = x^\top \begin{bmatrix} 2 & 1 \\ 1 & 20 \end{bmatrix} - \begin{bmatrix} 5 & 3 \end{bmatrix}$$

Khởi tạo $x_0 = [-3, -1]^\top$ với bước $\gamma = 0.085$, ta thu được $x_1 = [-1.98, 1.21]^\top$, $x_2 = [-1.32, -0.42]^\top, \dots$ Quan sát quỹ đạo cho thấy điểm $x_i$ **dao động zíc-zắc (zigzagging)** mạnh qua lại giữa hai thành dốc đứng theo trục $x_2$ (hệ số độ cong $20$) trong khi tiến cực kỳ chậm chạp dọc theo trục thung lũng $x_1$ (hệ số độ cong $2$). Đây không phải lỗi của tốc độ học mà là bản chất hình học của **bài toán điều kiện xấu (ill-conditioned problem)**.

### 6.1.3 Kích thước Bước, Số Điều kiện của Hessian và Tiền điều kiện hóa

Lựa chọn $\gamma_i$ luôn nằm trên ranh giới mong manh:
- Nếu $\gamma_i$ quá nhỏ, thuật toán hội tụ cực chậm.
- Nếu $\gamma_i$ quá lớn, bước nhảy vượt quá đáy thung lũng sang thành đối diện cao hơn, gây dao động hoặc phân kỳ ra vô cực.

Một chiến lược thích nghi kinh điển (Backtracking / Adaptive step-size heuristic, Toussaint 2012) đảm bảo hội tụ đơn điệu: nếu $f(x_{i+1}) > f(x_i)$, hủy bước nhảy và giảm $\gamma_i$ (ví dụ nhân $0.5$); nếu $f(x_{i+1}) \le f(x_i)$, chấp nhận bước và thử tăng nhẹ $\gamma_i$ (ví dụ nhân $1.1$). Trong tối ưu học thuật, điều kiện **Armijo–Wolfe** (tìm kiếm đường — line search) chuẩn hóa cơ chế này.

Xét **Ví dụ 7.2 (*MML*)** — giải hệ phương trình tuyến tính $Ax = b$ bằng cực tiểu hóa sai số bình phương:

$$f(x) = \|Ax - b\|_2^2 = (Ax - b)^\top(Ax - b), \qquad \nabla f(x) = 2(Ax - b)^\top A, \qquad \nabla^2 f(x) = 2A^\top A$$

Tốc độ hội tụ của Gradient Descent hoàn toàn bị khống chế bởi **số điều kiện (condition number)** của ma trận $A$ (hay ma trận Hessian $H = \nabla^2 f(x)$):

$$\kappa(A) = \frac{\sigma_{\max}(A)}{\sigma_{\min}(A)}, \qquad \kappa(H) = \frac{\lambda_{\max}(H)}{\lambda_{\min}(H)} = \kappa(A)^2$$

trong đó $\sigma_{\max}, \sigma_{\min}$ là các giá trị kỳ dị lớn nhất và nhỏ nhất của $A$, còn $\lambda_{\max}, \lambda_{\min}$ là trị riêng lớn nhất và nhỏ nhất của Hessian $H \succ 0$.

:::concept Phân tích Trị riêng về Hiệu ứng Zíc-zắc & Số Điều kiện Hessian $\kappa$
Để thấy chính xác vì sao $\kappa(H)$ quyết định số phận của Gradient Descent, xét hàm toàn phương lồi chặt tổng quát $f(x) = \frac{1}{2}(x - x^*)^\top H (x - x^*)$ với ma trận Hessian đối xứng xác định dương $H = U\Lambda U^\top$ có các trị riêng $0 < \lambda_{\min} = \lambda_1 \le \dots \le \lambda_D = \lambda_{\max}$.

Đổi sang hệ tọa độ các trục chính $z_k = U^\top(x_k - x^*)$, cập nhật Gradient Descent với bước cố định $\gamma$ tách rời hoàn toàn thành $D$ phương trình độc lập theo từng chiều riêng:

$$z_{k+1}^{(j)} = (1 - \gamma\lambda_j)\,z_k^{(j)} = (1 - \gamma\lambda_j)^{k+1} z_0^{(j)}, \qquad j = 1, \dots, D$$

Để hội tụ theo mọi chiều, ta bắt buộc $|1 - \gamma\lambda_j| < 1$ với mọi $j$, dẫn tới chặn trên tuyệt đối cho bước học:

$$0 < \gamma < \frac{2}{\lambda_{\max}}$$

Giá trị $\gamma$ tối ưu hóa hệ số co lớn nhất $\rho(\gamma) = \max_j |1 - \gamma\lambda_j|$ đạt được khi $|1 - \gamma\lambda_{\min}| = |1 - \gamma\lambda_{\max}|$, tức $\gamma^* = \frac{2}{\lambda_{\min} + \lambda_{\max}}$. Khi thay $\gamma^*$ vào, tốc độ co sai số sau $k$ bước là:

$$\|x_k - x^*\|_2 \le \left(\frac{\lambda_{\max} - \lambda_{\min}}{\lambda_{\max} + \lambda_{\min}}\right)^k \|x_0 - x^*\|_2 = \left(\frac{\kappa - 1}{\kappa + 1}\right)^k \|x_0 - x^*\|_2$$

Hãy thử con số thực tế: nếu $\kappa = 10^4$ (rất bình thường trong hồi quy đa thức hoặc mạng nơ-ron không chuẩn hóa dữ liệu), thì $\frac{\kappa - 1}{\kappa + 1} = 0.9998$, cần tới $\approx 46.000$ bước chỉ để giảm sai số đi $10^4$ lần!

**Giải pháp — Tiền điều kiện hóa (Preconditioning):** Thay vì giải $Ax = b$ (hoặc đi theo $-\nabla f$), ta nhân trước với một ma trận **tiền điều kiện (preconditioner)** khả nghịch $P^{-1}$ sao cho $P^{-1}H$ có số điều kiện gần bằng $1$ nhất có thể nhưng $P^{-1}$ dễ tính:
- Nếu $P = H$ (phương pháp **Newton**): $\kappa(H^{-1}H) = \kappa(I) = 1$, hội tụ tới nghiệm chính xác của hàm toàn phương chỉ trong **đúng 1 bước**, nhưng lưu trữ $H \in \mathbb{R}^{D \times D}$ tốn $O(D^2)$ và nghịch đảo tốn $O(D^3)$.
- Các bộ tối ưu thực tế chọn $P$ ở giữa: đường chéo (AdaGrad, RMSProp, Adam), xấp xỉ hạng thấp (L-BFGS), hoặc phân rã Kronecker (K-FAC, Shampoo, SOAP).
:::

---

## 6.2 Momentum và Stochastic Gradient Descent (SGD)

### 6.2.1 Hạ Gradient có Động lượng (Momentum / Heavy Ball)

Để khắc phục hiện tượng bật nảy qua lại giữa hai thành thung lũng hẹp mà không phải trả giá $O(D^3)$ của ma trận Hessian, Rumelhart et al. (1986) và Polyak (1964) đề xuất cấp cho thuật toán một "bộ nhớ quán tính" mô phỏng chuyển động của một **quả cầu nặng (heavy ball)** lăn xuống dốc. Tại mỗi bước $i$, thuật toán ghi nhớ độ dời trước đó $\Delta x_i = x_i - x_{i-1}$ và kết hợp tuyến tính với gradient hiện tại:

$$\Delta x_{i+1} = \alpha\,\Delta x_i - \gamma_i \big((\nabla f)(x_i)\big)^\top$$

$$x_{i+1} = x_i + \Delta x_{i+1} = x_i - \gamma_i \big((\nabla f)(x_i)\big)^\top + \alpha\,\Delta x_i$$

trong đó hệ số động lượng $\alpha \in [0, 1)$ (thường chọn $\alpha = 0.9$ hoặc $0.99$). Khai triển truy hồi cho thấy $\Delta x_{i+1}$ chính là **trung bình động lũy thừa (exponentially weighted moving average)** của mọi gradient quá khứ:

$$\Delta x_{i+1} = -\sum_{k=0}^{i} \alpha^{i-k}\,\gamma_k \big((\nabla f)(x_k)\big)^\top$$

Tác dụng kép cực kỳ đẹp mắt về mặt vật lý:
1. **Theo chiều độ cong lớn (vuông góc thung lũng):** Gradient đổi dấu liên tục giữa hai thành dốc $(+, -, +, -)$, nên khi lấy trung bình lũy thừa chúng **tự triệt tiêu nhau**, dập tắt hoàn toàn dao động zíc-zắc.
2. **Theo chiều độ cong nhỏ (dọc đáy thung lũng):** Gradient luôn cùng dấu, nên động lượng tích lũy giúp khuếch đại tốc độ tiến lên tới hệ số $\frac{1}{1 - \alpha}$ (với $\alpha = 0.9$, tốc độ tăng gấp $10\times$!).

Về mặt lý thuyết, trên hàm toàn phương lồi chặt với số điều kiện $\kappa$, Polyak Heavy Ball và biến thể **Nesterov Accelerated Gradient (NAG)** — đánh giá gradient tại vị trí "nhìn trước" $\tilde{x}_i = x_i + \alpha\Delta x_i$ — cải thiện hệ số co từ $\frac{\kappa - 1}{\kappa + 1}$ xuống thành:

$$\rho_{\text{Momentum}} = \frac{\sqrt{\kappa} - 1}{\sqrt{\kappa} + 1}$$

Độ phức tạp số bước giảm mạnh từ $O(\kappa \log(1/\epsilon))$ xuống $O(\sqrt{\kappa}\log(1/\epsilon))$ (từ $\kappa = 10^4$ xuống tương đương $\sqrt{\kappa} = 100$, nhanh hơn $100\times$!), đạt cận dưới thông tin lý thuyết cho mọi thuật toán bậc nhất trên lớp hàm lồi trơn.

### 6.2.2 Hạ Gradient Ngẫu nhiên (Stochastic Gradient Descent — SGD)

Trong Học máy quy mô lớn, hàm mất mát có dạng tổng (hoặc trung bình) trên $N$ mẫu huấn luyện độc lập:

$$L(\theta) = \frac{1}{N}\sum_{n=1}^{N} L_n(\theta)$$

Ví dụ trong hồi quy hay phân loại xác suất, $L(\theta) = -\sum_{n=1}^{N} \log p(y_n \mid x_n, \theta)$ là tổng negative log-likelihood. Khi $N$ lên tới hàng triệu ảnh hay hàng nghìn tỷ token văn bản, **Batch Gradient Descent** (tính trọn vẹn $\sum_{n=1}^N \nabla L_n(\theta_i)$ chỉ để thực hiện một bước cập nhật duy nhất) vừa bất khả thi về thời gian, vừa vượt quá dung lượng VRAM của GPU.

**Stochastic Gradient Descent (SGD)** giải quyết nút cổ chai này bằng cách lấy mẫu ngẫu nhiên một **lô nhỏ (mini-batch)** $\mathcal{B}_i \subset \{1, \dots, N\}$ kích thước $B = |\mathcal{B}_i| \ll N$ (trường hợp cực đoan $B = 1$ gọi là online SGD) và cập nhật theo ước lượng gradient:

$$\theta_{i+1} = \theta_i - \gamma_i \left(\frac{1}{B}\sum_{n \in \mathcal{B}_i} \nabla L_n(\theta_i)\right)^\top = \theta_i - \gamma_i \hat{g}_i$$

Tại sao bước đi "nhiễu" $\hat{g}_i$ vẫn hội tụ về cực tiểu của hàm gốc $L(\theta)$? Chìa khóa toán học nằm ở tính **không chệch (unbiasedness)**: nếu chọn đều ngẫu nhiên $\mathcal{B}_i$, kỳ vọng của gradient mini-batch bằng chính xác gradient thật:

$$\mathbb{E}_{\mathcal{B}_i}[\hat{g}_i] = \nabla L(\theta_i)^\top$$

Theo **Định lý Robbins–Monro (1951)** (và Bottou, 1998), với các giả định trơn nhẹ, SGD hội tụ hầu chắc chắn (almost surely) tới điểm dừng nếu lịch trình tốc độ học $\gamma_i > 0$ thỏa mãn hai điều kiện:

$$\sum_{i=1}^{\infty} \gamma_i = \infty \qquad \text{và} \qquad \sum_{i=1}^{\infty} \gamma_i^2 < \infty$$

(ví dụ $\gamma_i = c/i$ hoặc $c/\sqrt{i}$). Điều kiện thứ nhất đảm bảo thuật toán có đủ "quãng đường" để đi từ bất kỳ điểm khởi đầu nào tới đích; điều kiện thứ hai đảm bảo phương sai nhiễu bước nhảy $\gamma_i^2 \mathbb{V}[\hat{g}_i]$ dần tắt về $0$ để quỹ đạo không dao động mãi quanh cực tiểu.

**Đánh đổi kích thước mini-batch $B$ trong thực chiến:**
- **Mini-batch lớn:** Giảm phương sai ước lượng gradient theo tỷ lệ $1/B$, tận dụng tối đa khả năng nhân ma trận song song (Tensor Cores) trên GPU, hội tụ mượt hơn; nhưng mỗi bước đắt hơn và dễ rơi vào các **cực tiểu sắc nhọn (sharp minima)** có khả năng tổng quát hóa kém hơn.
- **Mini-batch nhỏ:** Chi phí mỗi bước cực rẻ, đồng thời chính nhiễu ngẫu nhiên đóng vai trò **điều chuẩn ẩn (implicit regularization)** giúp tham số thoát khỏi các điểm yên ngựa và cực tiểu cục bộ hẹp để tìm về các **thung lũng phẳng (flat minima)** tổng quát hóa tốt hơn trên tập kiểm tra.

---

## 6.3 Tối ưu hóa có Ràng buộc, Nhân tử Lagrange và Điều kiện KKT

Rất nhiều bài toán Học máy cốt lõi — như tìm siêu phẳng lề tối đa trong SVM (Chương 8), cực đại hóa phương sai dưới ràng buộc chuẩn đơn vị trong PCA (Chương 8), hay tìm phân phối xác suất nằm trên đơn hình $\sum_k \pi_k = 1, \pi_k \ge 0$ trong GMM — đều là **bài toán tối ưu có ràng buộc (constrained optimization)**.

### 6.3.1 Từ Hàm Chỉ thị Vô hạn tới Hàm Lagrange $\mathcal{L}(x, \lambda, \nu)$

Xét bài toán tối ưu có ràng buộc tổng quát (gọi là **bài toán gốc — primal problem**) với $m$ ràng buộc bất đẳng thức và $n$ ràng buộc đẳng thức:

$$\min_{x \in \mathbb{R}^D} f(x)$$

$$\text{thỏa mãn} \qquad g_i(x) \le 0 \quad (i = 1, \dots, m), \qquad h_j(x) = 0 \quad (j = 1, \dots, n)$$

Tập hợp các điểm thỏa mãn mọi ràng buộc gọi là **miền khả thi (feasible set)** $\mathcal{F} = \{x \in \mathbb{R}^D : g_i(x) \le 0,\; h_j(x) = 0\}$.

Ta có thể biến đổi bài toán có ràng buộc thành bài toán không ràng buộc tương đương một cách hình thức bằng cách cộng thêm **hàm phạt bậc thang vô hạn (infinite step indicator)**:

$$J(x) = f(x) + \sum_{i=1}^{m} \mathbf{1}_{\le 0}\big(g_i(x)\big) + \sum_{j=1}^{n} \mathbf{1}_{=0}\big(h_j(x)\big)$$

trong đó $\mathbf{1}_{\le 0}(z) = 0$ nếu $z \le 0$ và $= +\infty$ nếu $z > 0$ (tương tự $\mathbf{1}_{=0}(z) = 0$ khi $z=0$ và $= +\infty$ nếu $z \neq 0$). Hàm $J(x)$ bất khả vi và không thể tối ưu trực tiếp. Ý tưởng thiên tài của Joseph-Louis Lagrange là **nới lỏng (relax)** hàm phạt vô hạn thành một **hàm tuyến tính có trọng số** bằng cách đưa vào các **nhân tử Lagrange (Lagrange multipliers / biến đối ngẫu)** $\lambda \in \mathbb{R}^m$ (với $\lambda \ge 0$) và $\nu \in \mathbb{R}^n$ (không bị ràng buộc dấu):

$$\mathcal{L}(x, \lambda, \nu) = f(x) + \sum_{i=1}^{m} \lambda_i g_i(x) + \sum_{j=1}^{n} \nu_j h_j(x) = f(x) + \lambda^\top g(x) + \nu^\top h(x)$$

Tại sao $\lambda_i \ge 0$ trong khi $\nu_j \in \mathbb{R}$ lại tự do? Bởi mỗi ràng buộc đẳng thức $h_j(x) = 0$ tương đương với hai ràng buộc bất đẳng thức $h_j(x) \le 0$ (nhân tử $\alpha_j \ge 0$) và $-h_j(x) \le 0$ (nhân tử $\beta_j \ge 0$); hiệu $\nu_j = \alpha_j - \beta_j$ có thể nhận bất kỳ giá trị thực dương hay âm nào!

Hãy kiểm tra giá trị cực đại của $\mathcal{L}(x, \lambda, \nu)$ theo các biến đối ngẫu $(\lambda, \nu)$ khi cố định $x$:

$$\sup_{\lambda \ge 0,\, \nu \in \mathbb{R}^n} \mathcal{L}(x, \lambda, \nu) = \begin{cases} f(x) & \text{nếu } g_i(x) \le 0 \text{ và } h_j(x) = 0 \text{ (tức } x \in \mathcal{F}\text{)} \\ +\infty & \text{nếu vi phạm bất kỳ ràng buộc nào} \end{cases}$$

Thật vậy: nếu tồn tại $g_i(x) > 0$, ta chỉ việc cho $\lambda_i \to +\infty$ làm $\mathcal{L} \to +\infty$; nếu $h_j(x) \neq 0$, ta cho $\nu_j \to \operatorname{sign}(h_j(x))\cdot\infty$ làm $\mathcal{L} \to +\infty$; còn nếu $x \in \mathcal{F}$ thì $\lambda_i g_i(x) \le 0$ và $\nu_j h_j(x) = 0$, nên cực đại đạt được bằng đúng $f(x)$ (tại $\lambda_i g_i(x) = 0$). Do đó, bài toán gốc hoàn toàn tương đương với bài toán minimax:

$$p^* = \min_{x \in \mathbb{R}^D} \max_{\lambda \ge 0,\, \nu} \mathcal{L}(x, \lambda, \nu)$$

### 6.3.2 Tính Đối ngẫu Lagrangian: Đối ngẫu Yếu và Đối ngẫu Mạnh

Thay vì lấy $\min_x$ bên ngoài rồi $\max_{\lambda, \nu}$ bên trong, ta **đổi thứ tự** hai toán tử để định nghĩa **hàm đối ngẫu Lagrange (Lagrange dual function)**:

$$D(\lambda, \nu) = \inf_{x \in \mathbb{R}^D} \mathcal{L}(x, \lambda, \nu)$$

và **bài toán đối ngẫu Lagrange (Lagrangian dual problem)**:

$$d^* = \max_{\lambda \ge 0,\, \nu} D(\lambda, \nu) = \max_{\lambda \ge 0,\, \nu} \min_{x \in \mathbb{R}^D} \mathcal{L}(x, \lambda, \nu)$$

Một tính chất kỳ diệu bất chấp bản chất của bài toán gốc: **Hàm đối ngẫu $D(\lambda, \nu)$ LUÔN LÀ HÀM LÕM (concave)** theo $(\lambda, \nu)$ (do đó bài toán đối ngẫu luôn là bài toán tối ưu lồi!), **ngay cả khi $f(x), g_i(x), h_j(x)$ ban đầu hoàn toàn không lồi!** Lý do cực kỳ gọn: với mỗi $x$ cố định, $\mathcal{L}(x, \lambda, \nu) = f(x) + \lambda^\top g(x) + \nu^\top h(x)$ là một hàm affine (tuyến tính) theo $(\lambda, \nu)$, và cận dưới theo từng điểm (pointwise infimum) của một họ hàm affine luôn là hàm lõm.

**Bất đẳng thức Minimax & Đối ngẫu Yếu (Weak Duality):** Với mọi hàm hai biến $\phi(x, y)$ bất kỳ, ta luôn có $\min_x \phi(x, y) \le \phi(x, y) \le \max_y \phi(x, y)$, suy ra:

$$d^* = \max_{\lambda \ge 0,\, \nu} \min_{x} \mathcal{L}(x, \lambda, \nu) \le \min_{x} \max_{\lambda \ge 0,\, \nu} \mathcal{L}(x, \lambda, \nu) = p^*$$

Hiệu không âm $p^* - d^* \ge 0$ được gọi là **khoảng cách đối ngẫu (duality gap)**. Tính đối ngẫu yếu luôn đúng cho *mọi* bài toán tối ưu (lồi hay không lồi), cung cấp cận dưới tin cậy cho giá trị tối ưu $p^*$.

**Đối ngẫu Mạnh (Strong Duality) và Điều kiện Slater:** Ta nói bài toán thỏa mãn **đối ngẫu mạnh** nếu khoảng cách đối ngẫu triệt tiêu hoàn toàn:

$$d^* = p^*$$

Đối với **bài toán tối ưu lồi** ($f, g_i$ lồi, $h_j$ affine), đối ngẫu mạnh thường xuyên đạt được — cụ thể được đảm bảo bởi **Điều kiện Slater (Slater's Condition)**: tồn tại ít nhất một điểm **khả thi chặt (strictly feasible point)** $\tilde{x}$ trong miền tương đối trong (relative interior) của tập xác định sao cho $g_i(\tilde{x}) < 0$ với mọi ràng buộc bất đẳng thức phi tuyến và $h_j(\tilde{x}) = 0$ với mọi ràng buộc affine (nếu mọi ràng buộc đều affine như LP/QP, chỉ cần miền khả thi khác rỗng là đủ!).

### 6.3.3 Hệ Điều kiện Tối ưu Karush–Kuhn–Tucker (KKT)

Giả sử $f, g_i, h_j$ khả vi và đối ngẫu mạnh thỏa mãn ($p^* = d^*$). Khi đó, cặp nghiệm tối ưu $(x^*, \lambda^*, \nu^*)$ của bài toán gốc và bài toán đối ngẫu tạo thành một **điểm yên ngựa** của $\mathcal{L}$ và bắt buộc thỏa mãn bốn nhóm **điều kiện KKT (Karush–Kuhn–Tucker)**:

1. **Tính khả thi gốc (Primal feasibility):**
   $$g_i(x^*) \le 0 \quad (\forall i = 1, \dots, m), \qquad h_j(x^*) = 0 \quad (\forall j = 1, \dots, n)$$
2. **Tính khả thi đối ngẫu (Dual feasibility):**
   $$\lambda_i^* \ge 0 \quad (\forall i = 1, \dots, m)$$
3. **Tính bù lỏng (Complementary slackness):**
   $$\lambda_i^* g_i(x^*) = 0 \quad (\forall i = 1, \dots, m)$$
4. **Tính dừng (Stationarity):**
   $$\nabla_x \mathcal{L}(x^*, \lambda^*, \nu^*) = \nabla f(x^*) + \sum_{i=1}^{m} \lambda_i^* \nabla g_i(x^*) + \sum_{j=1}^{n} \nu_j^* \nabla h_j(x^*) = 0^\top$$

**Tầm quan trọng kép của KKT:**
- Với bài toán tổng quát (kể cả không lồi), dưới điều kiện chính quy ràng buộc (Constraint Qualification), KKT là **điều kiện cần** cho cực tiểu cục bộ.
- Với **bài toán tối ưu lồi**, KKT là **điều kiện CẦN VÀ ĐỦ** để $(x^*, \lambda^*, \nu^*)$ là **nghiệm tối ưu toàn cục** của cả bài toán gốc lẫn bài toán đối ngẫu!

:::concept Ý nghĩa Hình học của Điều kiện KKT và Tính Bù lỏng trong Học máy
Hãy nhìn bốn phương trình KKT qua lăng kính hình học trực quan tại điểm tối ưu $x^*$:

- **Tính bù lỏng $\lambda_i^* g_i(x^*) = 0$** tách toàn bộ $m$ ràng buộc bất đẳng thức thành đúng hai loại:
  1. *Ràng buộc không hoạt động (inactive):* $g_i(x^*) < 0$ (điểm $x^*$ nằm sâu bên trong biên ràng buộc thứ $i$). Khi đó bắt buộc $\lambda_i^* = 0$ — ràng buộc thứ $i$ hoàn toàn "vô hình" và không tác động lực nào lên nghiệm tối ưu.
  2. *Ràng buộc hoạt động (active):* $g_i(x^*) = 0$ (điểm $x^*$ bị ép sát vào đúng mặt biên ràng buộc thứ $i$). Khi đó $\lambda_i^* \ge 0$ có thể dương, đóng vai trò **phản lực pháp tuyến** giữ $x^*$ không vượt ra ngoài miền khả thi.
- **Tính dừng $-\nabla f(x^*) = \sum_{i \in \mathcal{A}(x^*)} \lambda_i^* \nabla g_i(x^*) + \sum_j \nu_j^* \nabla h_j(x^*)$:** Hướng giảm dốc nhất $-\nabla f(x^*)$ (lực kéo vật xuống đáy thung lũng) phải nằm trọn trong **nón pháp tuyến (normal cone)** sinh bởi gradient các ràng buộc đang hoạt động $\nabla g_i(x^*)$ (với trọng số không âm $\lambda_i^* \ge 0$). Nếu $-\nabla f(x^*)$ có bất kỳ thành phần nào hướng vào bên trong miền khả thi, vật vẫn có thể lăn tiếp để giảm $f(x)$ và $x^*$ chưa thể là điểm tối ưu!

**Ứng dụng chấn động ở Chương 8 (SVM):** Chính điều kiện bù lỏng $\alpha_n^*\big(y_n(w^\top x_n + b) - 1\big) = 0$ chứng minh rằng hầu hết dữ liệu nằm xa biên quyết định đều có $\alpha_n^* = 0$ và bị loại bỏ hoàn toàn khỏi công thức phân loại $w^* = \sum_n \alpha_n^* y_n x_n$; chỉ những điểm nằm đúng trên lề (ràng buộc hoạt động) mới có $\alpha_n^* > 0$ — chúng chính là các **Vector Hỗ trợ (Support Vectors)**!
:::

---

## 6.4 Tối ưu Lồi: Tập Lồi, Hàm Lồi, LP, QP và Biến đổi Legendre–Fenchel

Trong thế giới tối ưu, ranh giới thực sự giữa "dễ" và "khó" không phải giữa tuyến tính và phi tuyến, mà là giữa **lồi (convex)** và **không lồi (non-convex)** (Rockafellar, 1993). Mọi bài toán tối ưu lồi sở hữu một siêu năng lực: **mọi cực tiểu cục bộ đều là cực tiểu toàn cục**.

### 6.4.1 Tập Lồi, Hàm Lồi và Tiêu chuẩn Kiểm định

**Định nghĩa 7.2 (Tập Lồi — Convex Set):** Tập $\mathcal{C} \subseteq \mathbb{R}^D$ là tập lồi nếu đoạn thẳng nối hai điểm bất kỳ $x, y \in \mathcal{C}$ đều nằm trọn trong $\mathcal{C}$:

$$\theta x + (1 - \theta) y \in \mathcal{C} \qquad \forall x, y \in \mathcal{C},\;\; \forall \theta \in [0, 1]$$

**Định nghĩa 7.3 (Hàm Lồi — Convex Function):** Hàm $f : \mathcal{C} \to \mathbb{R}$ xác định trên tập lồi $\mathcal{C}$ là hàm lồi nếu với mọi $x, y \in \mathcal{C}$ và mọi $\theta \in [0, 1]$:

$$f\big(\theta x + (1 - \theta) y\big) \le \theta f(x) + (1 - \theta) f(y)$$

Hàm $g$ gọi là **hàm lõm (concave)** nếu $-g$ là hàm lồi. Về mặt hình học, dây cung nối $(x, f(x))$ và $(y, f(y))$ luôn nằm phía trên đồ thị hàm số; tương đương, **trên-đồ thị (epigraph)** $\operatorname{epi}(f) = \{(x, t) \in \mathcal{C} \times \mathbb{R} : t \ge f(x)\}$ là một **tập lồi**. Tổng quát hóa định nghĩa này cho tổ hợp lồi của nhiều điểm hoặc biến ngẫu nhiên cho ta **Bất đẳng thức Jensen (Jensen's Inequality)**:

$$f\big(\mathbb{E}[X]\big) \le \mathbb{E}\big[f(X)\big] \quad (\text{với } f \text{ lồi}), \qquad g\big(\mathbb{E}[X]\big) \ge \mathbb{E}\big[g(X)\big] \quad (\text{với } g \text{ lõm})$$

(Chú ý: $\log(\cdot)$ là hàm lõm, nên $\log \mathbb{E}[X] \ge \mathbb{E}[\log X]$ — chính là chìa khóa chứng minh cận dưới ELBO cho thuật toán EM và VAE ở Chương 8!)

**Hai tiêu chuẩn khả vi cho tính lồi:**
1. **Điều kiện bậc nhất ($f \in C^1$):** $f$ lồi khi và chỉ khi mọi tiếp tuyến (siêu phẳng tiếp xúc) đều là **cận dưới toàn cục** của $f$:
   $$f(y) \ge f(x) + \nabla f(x)(y - x) \qquad \forall x, y \in \mathcal{C}$$
   (Từ đây suy ra ngay: nếu $\nabla f(x^*) = 0^\top$ thì $f(y) \ge f(x^*)$ với mọi $y$ — mọi điểm dừng lập tức là cực tiểu toàn cục!)
2. **Điều kiện bậc hai ($f \in C^2$):** $f$ lồi khi và chỉ khi ma trận Hessian $\nabla^2 f(x)$ **nửa xác định dương** ($\nabla^2 f(x) \succeq 0$) tại mọi điểm $x \in \mathcal{C}$. Ví dụ (Ví dụ 7.3 trong *MML*): hàm âm-entropy $f(x) = x\log_2 x$ trên $x > 0$ có $f'(x) = \log_2 x + \frac{1}{\ln 2}$ và $f''(x) = \frac{1}{x\ln 2} > 0$, nên lồi chặt trên $(0, \infty)$.

**Các phép toán bảo toàn tính lồi (Tính đóng):**
- Giao của bất kỳ họ tập lồi nào là tập lồi (nhưng hợp của hai tập lồi nói chung *không* lồi).
- Tổ hợp tuyến tính có trọng số không âm $\sum_k \alpha_k f_k(x)$ ($\alpha_k \ge 0$) của các hàm lồi là hàm lồi (Ví dụ 7.4).
- Cực đại theo từng điểm $\max_k f_k(x)$ của các hàm lồi là hàm lồi (ví dụ hàm mất mát Hinge $\max(0, 1 - y_n f(x_n))$ trong SVM và hàm ReLU $\max(0, z)$).
- Hợp với ánh xạ affine $g(x) = f(Ax + b)$ của hàm lồi $f$ là hàm lồi.

Một **bài toán tối ưu lồi chuẩn** có dạng $\min_x f(x)$ thỏa mãn $g_i(x) \le 0$ ($f, g_i$ là các hàm lồi) và $h_j(x) = a_j^\top x - b_j = 0$ (các ràng buộc đẳng thức bắt buộc phải là **hàm affine**, vì tập mức của một hàm phi tuyến bằng $0$ nói chung không phải tập lồi).

### 6.4.2 Quy hoạch Tuyến tính (Linear Programming — LP)

**Quy hoạch Tuyến tính** là trường hợp đặc biệt khi cả hàm mục tiêu lẫn mọi ràng buộc đều là hàm tuyến tính:

$$\min_{x \in \mathbb{R}^D} c^\top x \qquad \text{thỏa mãn} \qquad Ax \le b$$

với $c \in \mathbb{R}^D$, $A \in \mathbb{R}^{m \times D}$ và $b \in \mathbb{R}^m$. Miền khả thi là một **đa diện lồi (convex polytope)** và nghiệm tối ưu (nếu tồn tại hữu hạn) luôn đạt được tại ít nhất một **đỉnh (vertex)** của đa diện.

Thiết lập hàm Lagrange với $\lambda \in \mathbb{R}^m$, $\lambda \ge 0$:

$$\mathcal{L}(x, \lambda) = c^\top x + \lambda^\top(Ax - b) = (c + A^\top\lambda)^\top x - \lambda^\top b$$

Tìm cận dưới $\inf_{x \in \mathbb{R}^D} \mathcal{L}(x, \lambda)$: vì biểu thức tuyến tính theo $x$, cận dưới sẽ rơi xuống $-\infty$ trừ phi hệ số của $x$ bằng đúng $0$, tức $c + A^\top\lambda = 0$. Khi đó $D(\lambda) = -b^\top\lambda$, cho ta **bài toán LP đối ngẫu**:

$$\max_{\lambda \in \mathbb{R}^m} -b^\top\lambda \qquad \text{thỏa mãn} \qquad c + A^\top\lambda = 0,\quad \lambda \ge 0$$

Bài toán gốc có $D$ biến và $m$ ràng buộc; bài toán đối ngẫu có $m$ biến và $D$ ràng buộc đẳng thức. Tùy thuộc $m$ hay $D$ nhỏ hơn, kỹ sư chọn giải bài toán gốc hay đối ngẫu bằng thuật toán **Simplex** hoặc **Điểm trong (Interior-Point Methods)**.

### 6.4.3 Quy hoạch Toàn phương (Quadratic Programming — QP)

**Quy hoạch Toàn phương Lồi** tối ưu một hàm bậc hai với ma trận đối xứng xác định dương $Q \in \mathbb{R}^{D \times D}$ ($Q \succ 0$) trên miền đa diện tuyến tính:

$$\min_{x \in \mathbb{R}^D} \frac{1}{2} x^\top Q x + c^\top x \qquad \text{thỏa mãn} \qquad Ax \le b$$

Hàm Lagrange là:

$$\mathcal{L}(x, \lambda) = \frac{1}{2}x^\top Q x + (c + A^\top\lambda)^\top x - \lambda^\top b, \qquad \lambda \ge 0$$

Lấy gradient theo $x$ và đặt bằng $0$:

$$\nabla_x \mathcal{L}(x, \lambda) = 0^\top \iff Qx + c + A^\top\lambda = 0 \implies x^*(\lambda) = -Q^{-1}(c + A^\top\lambda)$$

Thay ngược $x^*(\lambda)$ vào $\mathcal{L}(x, \lambda)$ cho ta hàm đối ngẫu $D(\lambda)$ và **bài toán QP đối ngẫu** (Phương trình 7.52 trong *MML*):

$$\max_{\lambda \in \mathbb{R}^m} -\frac{1}{2}(c + A^\top\lambda)^\top Q^{-1}(c + A^\top\lambda) - \lambda^\top b \qquad \text{thỏa mãn} \qquad \lambda \ge 0$$

Hãy ghi nhớ công thức này: ở Chương 8, toàn bộ bài toán huấn luyện **Support Vector Machines (SVM)** sẽ biến đổi chính xác thành một bài toán QP đối ngẫu dạng này, nơi ma trận $Q$ biến thành **ma trận Gram / Kernel** $K_{ij} = k(x_i, x_j)$!

### 6.4.4 Biến đổi Legendre–Fenchel và Hàm Liên hợp Lồi (Convex Conjugate)

Ngoài đối ngẫu Lagrange, Mục 7.3.3 của *MML* giới thiệu một dạng đối ngẫu sâu sắc thứ hai không cần ràng buộc tường minh: **Biến đổi Legendre–Fenchel**. Ý tưởng hình học cực kỳ tao nhã: vì một tập lồi được đặc trưng hoàn toàn bởi họ các **siêu phẳng tựa (supporting hyperplanes)** tiếp xúc với nó, nên một hàm lồi $f(x)$ (thông qua trên-đồ thị của nó) có thể được mô tả tương đương không phải bằng cặp tọa độ $(x, f(x))$, mà bằng **độ dốc (gradient) $s$ và tung độ gốc âm $-c$** của mọi tiếp tuyến tựa vào đồ thị!

**Định nghĩa 7.4 (Hàm Liên hợp Lồi — Convex Conjugate):** Hàm liên hợp lồi $f^* : \mathbb{R}^D \to \mathbb{R} \cup \{+\infty\}$ của một hàm bất kỳ $f : \mathbb{R}^D \to \mathbb{R}$ được định nghĩa là:

$$f^*(s) = \sup_{x \in \mathbb{R}^D} \big(\langle s, x \rangle - f(x)\big)$$

Một số tính chất và ví dụ trụ cột từ *MML*:
- **Luôn lồi:** Dù $f$ không lồi hay không khả vi, $f^*(s)$ là cận trên của họ các hàm affine theo $s$ nên **luôn là hàm lồi**. Nếu $f$ lồi và đóng (nửa liên tục dưới), phép lấy liên hợp hai lần quay về đúng hàm gốc (**Định lý Fenchel–Moreau**): $f^{**} = f$.
- **Bất đẳng thức Fenchel–Young:** Trực tiếp từ định nghĩa $\sup$, ta có $f(x) + f^*(s) \ge \langle s, x \rangle$ với mọi $x, s$, dấu bằng xảy ra khi và chỉ khi $s \in \partial f(x)$.
- **Ví dụ 7.7 (*MML*) — Liên hợp của dạng toàn phương:** Với $f(y) = \frac{\lambda}{2} y^\top K^{-1} y$ ($K \succ 0, \lambda > 0$), giải $\nabla_y (\alpha^\top y - \frac{\lambda}{2}y^\top K^{-1} y) = 0$ cho $y = \frac{1}{\lambda}K\alpha$, thay vào thu được:
  $$f^*(\alpha) = \frac{1}{2\lambda}\alpha^\top K \alpha$$
- **Ví dụ 7.8 (*MML*) — Liên hợp của tổng hàm tách biến:** Nếu $L(t) = \sum_{i=1}^n \ell_i(t_i)$ thì $L^*(z) = \sum_{i=1}^n \ell_i^*(z_i)$.
- **Ví dụ 7.9 (*MML*) — Đối ngẫu Fenchel–Rockafellar cho bài toán Tối ưu Rủi ro có Điều chuẩn:** Với $f, g$ lồi và ma trận $A$, đặt biến phụ $Ax = y$ kèm nhân tử Lagrange $u$ rồi hoán đổi $\min/\max$ (nhờ đối ngẫu mạnh):

$$\min_{x} \big\{ f(Ax) + g(x) \big\} = \max_{u} \big\{ -f^*(u) - g^*(-A^\top u) \big\}$$

:::concept Liên hợp Lồi trong Học máy Hiện đại: Từ SVM Đối ngẫu tới Mirror Descent và Bregman Divergence
Tại sao sách *MML* lại dành hẳn Mục 7.3.3 cho Biến đổi Legendre–Fenchel trong khi nhiều giáo trình nhập môn bỏ qua? Bởi công thức $\min_x f(Ax) + g(x) = \max_u -f^*(u) - g^*(-A^\top u)$ là "máy phát đối ngẫu" vạn năng cho toàn bộ Học máy có điều chuẩn:
1. **Hồi quy Ridge, Lasso & SVM:** Đặt $A = X$ (ma trận thiết kế), $f(Xw)$ là tổng hàm mất mát (bình phương, Hinge, Logistic) và $g(w)$ là hàm phạt điều chuẩn ($\frac{\lambda}{2}\|w\|_2^2$ hoặc $\lambda\|w\|_1$). Chỉ cần tra bảng liên hợp $f^*$ và $g^*$ là thu ngay bài toán đối ngẫu (như SDCA — Stochastic Dual Coordinate Ascent)!
2. **Họ Hàm mũ & Mirror Descent:** Hàm phân hoạch log $A(\theta)$ của Họ Hàm mũ (Chương 5) có liên hợp lồi $A^*(\mu)$ chính là **hàm âm-entropy** (tạo ra phân kỳ Bregman trùng khớp với phân kỳ KL!). Thuật toán **Mirror Descent** dùng chính ánh xạ liên hợp $\nabla A$ và $\nabla A^*$ để thực hiện bước hạ gradient trong không gian đối ngẫu rồi ánh xạ ngược về không gian gốc (ví dụ cập nhật trọng số theo hàm mũ — Exponentiated Gradient — trên đơn hình xác suất).
3. **Huấn luyện GAN & Optimal Transport (Wasserstein-1 / Kantorovich–Rubinstein):** Biểu diễn đối ngẫu của phân kỳ $f$-divergence ($f$-GAN) và khoảng cách Wasserstein đều được xây dựng trực tiếp từ Biến đổi Legendre–Fenchel!
:::

---

## 6.5 Đối chiếu 2026: Tiến hóa từ SGD & Momentum tới AdamW, Shampoo, SOAP và Muon

:::modern2026 Bộ Tối ưu hóa Cho Học sâu & LLM (2020 → 2026): Từ AdamW đến Shampoo, SOAP và Muon | status=evolved
Chương 7 của *MML* (2020) đặt nền móng xuất sắc bằng **SGD + Momentum**, **số điều kiện Hessian**, **tiền điều kiện hóa (Preconditioning)** và **Tối ưu lồi**. Tuy nhiên, trên địa hình mất mát **phi lồi siêu cao chiều** của các mô hình ngôn ngữ lớn (LLM hàng trăm tỷ tham số) năm 2025–2026, tầng thuật toán tối ưu thực chiến đã trải qua hai làn sóng tiến hóa lớn:

1. **Chuẩn mực Thập kỷ 2018–2025 — AdamW (Decoupled Weight Decay):** Thay vì dùng chung một tốc độ học cho mọi tham số như SGD, Adam duy trì ước lượng tiền điều kiện hóa *đường chéo* dựa trên mô-men bậc nhất $m_t$ (động lượng) và mô-men bậc hai $v_t$ (phương sai gradient chưa định tâm):
   $$m_t = \beta_1 m_{t-1} + (1 - \beta_1) g_t, \qquad v_t = \beta_2 v_{t-1} + (1 - \beta_2) g_t^{\odot 2}$$
   $$\hat{m}_t = \frac{m_t}{1 - \beta_1^t}, \qquad \hat{v}_t = \frac{v_t}{1 - \beta_2^t}, \qquad \theta_t = (1 - \gamma_t \lambda)\theta_{t-1} - \gamma_t \frac{\hat{m}_t}{\sqrt{\hat{v}_t} + \epsilon}$$
   Bước ngoặt của **AdamW** (Loshchilov & Hutter, 2019) so với Adam gốc là **tách rời suy giảm trọng số (decoupled weight decay)** $(1 - \gamma_t\lambda)\theta_{t-1}$ khỏi bước chia cho $\sqrt{\hat{v}_t}$, tránh làm méo cơ chế điều chuẩn $L_2$ trên các tham số có gradient lớn. Tuy nhiên, AdamW chỉ là tiền điều kiện hóa **đường chéo** (bỏ qua hoàn toàn tương quan chéo giữa các hàng và cột của ma trận trọng số $W \in \mathbb{R}^{m \times n}$) và tốn tới **8 byte/tham số** ở FP32 cho hai trạng thái $(m_t, v_t)$.

2. **Làn sóng Tiền điều kiện hóa Ma trận Bậc hai 2024–2026 — Shampoo & SOAP:**
   - **Shampoo** (Gupta et al., 2018; thắng cuộc thi tốc độ huấn luyện *AlgoPerf* năm 2024) khai thác cấu trúc 2D của ma trận trọng số $W \in \mathbb{R}^{m \times n}$ bằng hai ma trận tiền điều kiện trái và phải:
     $$L_t = L_{t-1} + G_t G_t^\top \in \mathbb{R}^{m \times m}, \qquad R_t = R_{t-1} + G_t^\top G_t \in \mathbb{R}^{n \times n}, \qquad W_{t+1} = W_t - \gamma L_t^{-1/4} G_t R_t^{-1/4}$$
     Tích Kronecker $L_t^{1/4} \otimes R_t^{1/4}$ xấp xỉ ma trận Hessian khối kích thước $mn \times mn$ với chi phí bộ nhớ chỉ $O(m^2 + n^2)$ thay vì $O(m^2 n^2)$!
   - **SOAP (Shampoo + Adam in the Eigenbasis, Vyas et al., 2024–2025):** Chứng minh rằng Shampoo lý tưởng tương đương với việc chạy AdaGrad trong hệ cơ sở riêng (eigenbasis) của $L_t$ và $R_t$. Bằng cách chiếu gradient vào không gian riêng của $(L_t, R_t)$ rồi chạy **AdamW** ngay trong hệ cơ sở đó (chỉ cập nhật phân tích riêng định kỳ mỗi $f$ bước), SOAP giảm $35$–$40\%$ số bước lặp và tiết kiệm $>20\%$ tổng FLOPs tiền huấn luyện LLM so với AdamW tinh chỉnh tối ưu.

3. **Đột phá Trực giao hóa Gradient 2025–2026 — Muon (MomentUm Orthogonalized by Newton–Schulz):**
   Được đề xuất bởi Keller Jordan và cộng sự (cuối 2024) rồi được mở rộng ở quy mô hàng trăm tỷ tham số năm 2025–2026 (nổi bật trong hệ sinh thái huấn luyện Kimi K2 / Moonlight của Moonshot AI), **Muon** tấn công trực tiếp vào số điều kiện $\kappa$ của ma trận cập nhật động lượng $M_t \in \mathbb{R}^{m \times n}$ cho mọi tầng ẩn 2D! Thay vì dùng $M_t$ trực tiếp (vốn có phổ giá trị kỳ dị lệch mạnh, vài hướng thống trị toàn bộ bước cập nhật), Muon thay $M_t$ bằng **phân tích cực trực giao (polar factor)** $O_t = U_t V_t^\top$ (trong đó $M_t = U_t \Sigma_t V_t^\top$ là SVD) — tức ép **mọi giá trị kỳ dị khác $0$ về cùng bằng $1$**, đưa số điều kiện cập nhật về $\kappa = 1$!
   Điểm thiên tài kỹ thuật là Muon **không tính SVD** (quá đắt trên GPU) mà xấp xỉ $U_t V_t^\top$ cực nhanh bằng chỉ $5$ bước lặp đa thức **Newton–Schulz** viết hoàn toàn bằng phép nhân ma trận `BF16` trên Tensor Cores:
   $$X_{k+1} = a X_k + b (X_k X_k^\top) X_k + c (X_k X_k^\top)^2 X_k, \qquad X_0 = \frac{M_t}{\|M_t\|_F}$$
   Với $(a, b, c) \approx (3.4445, -4.7750, 2.0315)$, Muon tiêu tốn **nửa bộ nhớ optimizer state** so với AdamW (chỉ lưu 1 momentum $M_t$, không cần $v_t$), phụ phí tính toán $< 1\%$ ở quy mô lớn, và tăng hiệu suất tính toán (compute efficiency) gần $2\times$ so với AdamW trên nhiều bài toán tiền huấn luyện LLM! (Các tham số 1D như embedding, LayerNorm/RMSNorm và head đầu ra vẫn giữ AdamW.)

**Kết luận 2026:** Toàn bộ lý thuyết số điều kiện Hessian, tiền điều kiện hóa, đối ngẫu và KKT trong Chương 6 vẫn là nền tảng bất biến, nhưng các thuật toán cài đặt thực chiến cho AI quy mô lớn đã tiến hóa vượt bậc từ SGD/Adam đường chéo sang tiền điều kiện hóa cấu trúc ma trận và trực giao hóa phổ (SOAP, Muon).
:::

---

## 6.6 Tổng kết Chương 6

Trong chương này, chúng ta đã nắm trọn khung toán học của Tối ưu hóa Liên tục:

- **Hạ Gradient (Gradient Descent) & Số Điều kiện $\kappa$:** Quỹ đạo $x_{i+1} = x_i - \gamma_i \nabla f(x_i)^\top$ hội tụ theo tỷ lệ $\left(\frac{\kappa - 1}{\kappa + 1}\right)^k$ phụ thuộc trực tiếp vào tỷ số trị riêng cực đại/cực tiểu của Hessian; **Momentum** giảm độ phức tạp xuống $O(\sqrt{\kappa})$ nhờ triệt tiêu dao động vuông góc thung lũng, còn **SGD** biến tối ưu trên hàng triệu mẫu thành khả thi thông qua ước lượng gradient không chệch trên mini-batch.
- **Nhân tử Lagrange, Đối ngẫu & KKT:** Hàm Lagrange $\mathcal{L}(x, \lambda, \nu) = f(x) + \lambda^\top g(x) + \nu^\top h(x)$ biến bài toán có ràng buộc thành bài toán đối ngẫu lõm $D(\lambda, \nu) = \inf_x \mathcal{L}(x, \lambda, \nu)$. Đối ngẫu yếu ($d^* \le p^*$) luôn đúng; đối ngẫu mạnh ($d^* = p^*$) đạt được trong bài toán lồi thỏa điều kiện Slater, khi đó bốn điều kiện **KKT** (khả thi gốc, khả thi đối ngẫu, bù lỏng $\lambda_i^* g_i(x^*) = 0$ và tính dừng $\nabla_x \mathcal{L} = 0$) vừa cần vừa đủ cho tối ưu toàn cục.
- **Tối ưu Lồi & Liên hợp Lồi:** Mọi cực tiểu cục bộ của hàm lồi đều là toàn cục. Quy hoạch Tuyến tính (LP), Quy hoạch Toàn phương (QP) và Biến đổi Legendre–Fenchel $f^*(s) = \sup_x (\langle s, x\rangle - f(x))$ cung cấp cầu nối đại số trực tiếp sang các mô hình học máy cổ điển và hiện đại.
- **Góc nhìn 2026:** Tư duy tiền điều kiện hóa số điều kiện $\kappa$ từ Chương 6 đã kết tinh thành AdamW và thế hệ bộ tối ưu ma trận 2025–2026 (**Shampoo, SOAP, Muon**).

Với nền tảng Xác suất (Chương 5) và Tối ưu hóa (Chương 6) đã trọn vẹn, chúng ta chính thức bước sang **Phần 2: Các Bài toán Học máy Trung tâm**, mở đầu bằng **Chương 7: Từ Dữ liệu tới Mô hình — MLE, MAP, Đánh đổi Bias–Variance và Hồi quy Tuyến tính Bayes**.
