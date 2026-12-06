# Chương 8: Ba Mô hình Trụ cột — Giảm chiều PCA, Hỗn hợp Gaussian (EM) & Máy Vector Hỗ trợ (SVM)

Nếu bảy chương trước cung cấp bộ công cụ toán học và khung mô hình hóa tổng quát, thì **Chương 8** (tổng hợp trọn vẹn **Chương 10, 11 và 12** gốc trong *Mathematics for Machine Learning*) là nơi toàn bộ Đại số Tuyến tính, Phân tích Ma trận (Eigendecomposition/SVD), Giải tích Vector, Xác suất (Gaussian đa biến, Biến ẩn) và Tối ưu hóa Lồi (Lagrange, KKT, QP) hội tụ vào **ba mô hình trụ cột kinh điển của Học máy**:

1. **Giảm chiều dữ liệu bằng Phân tích Thành phần Chính (PCA — Principal Component Analysis):** Chứng minh sự tương đương tuyệt đối giữa hai góc nhìn — *tối đa hóa phương sai chiếu* và *tối thiểu hóa sai số tái tạo* — cùng mối liên kết mật thiết với trị riêng ma trận hiệp phương sai, SVD và bài toán siêu cao chiều ($N \ll D$).
2. **Ước lượng Mật độ bằng Mô hình Hỗn hợp Gaussian (GMM — Gaussian Mixture Models) & Thuật toán EM:** Giải quyết bài toán MLE có biến ẩn bằng cách tối ưu hóa cận dưới **ELBO (Evidence Lower Bound)** xây dựng từ **Bất đẳng thức Jensen**, đảm bảo hội tụ đơn điệu sau mọi bước lặp.
3. **Phân loại bằng Máy Vector Hỗ trợ (SVM — Support Vector Machines):** Từ lề tối đa (Hard/Soft-Margin) tới **Đối ngẫu Lagrangian QP**, **Định lý Biểu diễn (Representer Theorem)**, góc nhìn bao lồi và **Thủ thuật Hạt nhân (Kernel Trick)** trên nền **Định lý Mercer** cùng hạt nhân RBF vô hạn chiều.

Cuối chương, chúng ta đối chiếu sức sống bền bỉ của ba trụ cột này trong kiến trúc AI năm 2026: **ELBO** trong VAE và Diffusion Models, mối liên hệ sâu sắc giữa **Kernel Methods** với **Self-Attention** và **Neural Tangent Kernels (NTK)**, cùng di sản SVD/PCA trong nén không gian con hạng thấp.

---

## 8.1 Giảm chiều Dữ liệu: Phân tích Thành phần Chính (PCA)

Dữ liệu thực tế (ảnh, văn bản nhúng, biểu hiện gen) thường sống trong không gian hàng nghìn đến hàng triệu chiều $\mathbb{R}^D$, nhưng phần lớn cấu trúc mang thông tin lại tập trung gần một **không gian con (hoặc đa tạp) chiều thấp** $\mathbb{R}^M$ với $M \ll D$. Mục tiêu của **PCA (Pearson, 1901; Hotelling, 1933)** là tìm ra một không gian con tuyến tính $M$-chiều — gọi là **không gian con chính (principal subspace)** — bảo toàn tối đa thông tin của tập dữ liệu.

### 8.1.1 Thiết lập Bài toán và Biểu diễn Tọa độ

Cho tập $N$ điểm dữ liệu đã được **định tâm** (trừ đi trung bình mẫu $\mu = \frac{1}{N}\sum_{n=1}^N x_n$ sao cho $\frac{1}{N}\sum_{n=1}^N x_n = 0$): $\mathcal{X} = \{x_1, \dots, x_N\} \subset \mathbb{R}^D$. Xếp chúng thành ma trận dữ liệu $X = [x_1, \dots, x_N] \in \mathbb{R}^{D \times N}$. Ma trận hiệp phương sai thực nghiệm (Mục 5.4.2) là ma trận đối xứng nửa xác định dương:

$$S = \frac{1}{N}\sum_{n=1}^{N} x_n x_n^\top = \frac{1}{N} X X^\top \in \mathbb{R}^{D \times D}$$

Ta tìm một hệ gồm $M$ vector cơ sở trực chuẩn $B = [b_1, \dots, b_M] \in \mathbb{R}^{D \times M}$ thỏa mãn $B^\top B = I_M$ (tức $b_i^\top b_j = \delta_{ij}$). Với mỗi điểm dữ liệu $x_n \in \mathbb{R}^D$:
- **Mã nén chiều thấp (Code / Coordinates):** $z_n = B^\top x_n \in \mathbb{R}^M$.
- **Điểm tái tạo (Reconstruction / Chiếu trực giao lên $\operatorname{span}(B)$):** $\tilde{x}_n = B z_n = B B^\top x_n \in \mathbb{R}^D$.

Ta sẽ chứng minh cả hai triết lý hoàn toàn khác nhau — cực đại hóa phương sai của mã $z_n$ và cực tiểu hóa sai số tái tạo $\|x_n - \tilde{x}_n\|_2^2$ — đều dẫn tới **cùng một nghiệm trị riêng duy nhất**!

### 8.1.2 Góc nhìn 1: Tối đa hóa Phương sai Chiếu (Maximum Variance Perspective)

Ý tưởng: Không gian con giữ nhiều thông tin nhất là không gian con mà khi chiếu dữ liệu xuống đó, các điểm trải rộng tối đa (phương sai lớn nhất), tránh dồn đống lên nhau.

Xét trước trường hợp tìm trục chính đầu tiên $b_1 \in \mathbb{R}^D$ với ràng buộc chuẩn đơn vị $\|b_1\|_2^2 = b_1^\top b_1 = 1$. Tọa độ chiếu $z_{1n} = b_1^\top x_n$ có trung bình bằng $0$ (do dữ liệu đã định tâm), nên phương sai của dữ liệu chiếu dọc theo $b_1$ là:

$$V_1 = \frac{1}{N}\sum_{n=1}^{N} z_{1n}^2 = \frac{1}{N}\sum_{n=1}^{N} (b_1^\top x_n)^2 = \frac{1}{N}\sum_{n=1}^{N} b_1^\top x_n x_n^\top b_1 = b_1^\top \left(\frac{1}{N}\sum_{n=1}^{N} x_n x_n^\top\right) b_1 = b_1^\top S b_1$$

Bài toán tối ưu có ràng buộc là:

$$\max_{b_1 \in \mathbb{R}^D} b_1^\top S b_1 \qquad \text{thỏa mãn} \qquad b_1^\top b_1 = 1$$

Áp dụng phương pháp **Nhân tử Lagrange** (Chương 6):

$$\mathcal{L}(b_1, \lambda_1) = b_1^\top S b_1 + \lambda_1(1 - b_1^\top b_1)$$

Đặt gradient theo $b_1$ và $\lambda_1$ bằng $0$:

$$\frac{\partial \mathcal{L}}{\partial b_1} = 2 b_1^\top S - 2 \lambda_1 b_1^\top = 0^\top \iff S b_1 = \lambda_1 b_1, \qquad b_1^\top b_1 = 1$$

Đây chính là **phương trình trị riêng** của ma trận hiệp phương sai $S$! Nhân trái hai vế với $b_1^\top$ cho giá trị phương sai đạt được:

$$V_1 = b_1^\top S b_1 = \lambda_1 b_1^\top b_1 = \lambda_1$$

Để cực đại hóa $V_1$, $b_1$ bắt buộc phải là **vector riêng đơn vị ứng với trị riêng lớn nhất $\lambda_1$ của $S$**!

**Mở rộng quy nạp cho $M$ chiều:** Giả sử đã tìm được $m - 1$ trục chính đầu tiên $b_1, \dots, b_{m-1}$. Trục thứ $m$ tối đa hóa $b_m^\top S b_m$ dưới ràng buộc $b_m^\top b_m = 1$ và trực giao $b_m^\top b_j = 0$ ($\forall j < m$). Vì $S$ là ma trận đối xứng thực, các vector riêng của $S$ lập thành một hệ trực chuẩn đầy đủ (Định lý Phổ, Chương 3); giải hệ Lagrange khẳng định $b_m$ chính là **vector riêng ứng với trị riêng lớn thứ $m$**, $\lambda_m$. Tổng phương sai giữ lại trong không gian con $M$-chiều bằng đúng tổng $M$ trị riêng lớn nhất:

$$V_{\text{total}}^{(M)} = \operatorname{tr}(B^\top S B) = \sum_{m=1}^{M} \lambda_m$$

### 8.1.3 Góc nhìn 2: Tối thiểu hóa Sai số Tái tạo (Projection Perspective)

Ý tưởng: Không gian con tốt nhất là không gian con có khoảng cách bình phương trung bình giữa dữ liệu gốc $x_n$ và hình chiếu tái tạo $\tilde{x}_n = B z_n$ nhỏ nhất:

$$\min_{B,\; \{z_n\}} J(B, \{z_n\}) = \frac{1}{N}\sum_{n=1}^{N} \|x_n - B z_n\|_2^2 \qquad \text{thỏa mãn} \qquad B^\top B = I_M$$

**Bước 1 — Tối ưu hóa tọa độ $z_n$ với $B$ cố định:** Đạo hàm $\|x_n - B z_n\|_2^2 = x_n^\top x_n - 2 z_n^\top B^\top x_n + z_n^\top B^\top B z_n$ theo $z_n$ và dùng $B^\top B = I_M$:

$$\frac{\partial J}{\partial z_n} = 0^\top \implies -2 x_n^\top B + 2 z_n^\top I_M = 0^\top \iff z_n^* = B^\top x_n$$

Do đó hình chiếu tối ưu luôn là **phép chiếu trực giao** $\tilde{x}_n = BB^\top x_n$.

**Bước 2 — Tối ưu hóa cơ sở $B$:** Mở rộng $B = [b_1, \dots, b_M]$ bằng $D - M$ vector trực chuẩn bổ sung $B_\perp = [b_{M+1}, \dots, b_D]$ để tạo thành cơ sở trực chuẩn đầy đủ của $\mathbb{R}^D$ ($BB^\top + B_\perp B_\perp^\top = I_D$). Khi đó sai số tái tạo của mỗi điểm là phần dư nằm hoàn toàn trong phần bù trực giao $\operatorname{span}(B_\perp)$:

$$x_n - \tilde{x}_n = (I_D - BB^\top)x_n = B_\perp B_\perp^\top x_n = \sum_{j=M+1}^{D} (b_j^\top x_n) b_j$$

Nhờ tính trực chuẩn của $\{b_j\}$, áp dụng Định lý Pythagoras:

$$J(B) = \frac{1}{N}\sum_{n=1}^{N} \sum_{j=M+1}^{D} (b_j^\top x_n)^2 = \sum_{j=M+1}^{D} b_j^\top \left(\frac{1}{N}\sum_{n=1}^{N} x_n x_n^\top\right) b_j = \sum_{j=M+1}^{D} b_j^\top S b_j = \operatorname{tr}(B_\perp^\top S B_\perp)$$

Tối thiểu hóa $J(B)$ đồng nghĩa với chọn $B_\perp$ là $D - M$ vector riêng ứng với **$D - M$ trị riêng NHỎ NHẤT** của $S$ — hoàn toàn tương đương với chọn $B$ là $M$ vector riêng ứng với **$M$ trị riêng LỚN NHẤT** của $S$! Giá trị sai số tái tạo tối thiểu chính là tổng các trị riêng bị vứt bỏ:

$$J_{\min} = \sum_{j=M+1}^{D} \lambda_j = \operatorname{tr}(S) - \sum_{m=1}^{M} \lambda_m$$

Từ đó sinh ra chỉ số thực hành quan trọng nhất khi chọn chiều $M$: **Tỷ lệ Phương sai Giải thích (Explained Variance Ratio)** $\frac{\sum_{m=1}^M \lambda_m}{\sum_{d=1}^D \lambda_d}$ (thường chọn $M$ để giữ lại $95\%$ hoặc $99\%$ phương sai).

:::concept PCA qua SVD, Định lý Eckart–Young–Mirsky & Thủ thuật Gram cho Không gian Siêu cao chiều ($N \ll D$)
Trong thực hành tính toán, ta hiếm khi hình thành trực tiếp ma trận hiệp phương sai $S = \frac{1}{N}XX^\top \in \mathbb{R}^{D \times D}$ vì hai lý do: mất độ chính xác số học (bình phương số điều kiện $\kappa(S) = \kappa(X)^2$) và chi phí $O(D^3)$ bất khả thi khi $D$ lớn (ví dụ ảnh $100 \times 100$ có $D = 10.000 \implies S$ có $10^8$ phần tử!). Có hai giải pháp toán học tuyệt đẹp (*MML*, Mục 10.4 & 10.5):

1. **Tính PCA trực tiếp bằng SVD:** Phân tích giá trị kỳ dị $X = U \Sigma V^\top$ (với $U \in \mathbb{R}^{D \times D}$, $V \in \mathbb{R}^{N \times N}$ trực giao và giá trị kỳ dị $\sigma_1 \ge \sigma_2 \ge \dots \ge 0$). Khi đó:
   $$S = \frac{1}{N} X X^\top = U \left(\frac{1}{N}\Sigma\Sigma^\top\right) U^\top$$
   Do đó các cột trái $u_1, \dots, u_M$ của $U$ **chính xác là các trục chính $b_1, \dots, b_M$ của PCA**, và các trị riêng của $S$ là $\lambda_m = \frac{\sigma_m^2}{N}$! Hơn nữa, theo **Định lý Eckart–Young–Mirsky** (Chương 3), ma trận cắt cụt hạng $M$ $\tilde{X}_M = \sum_{m=1}^M \sigma_m u_m v_m^\top$ là xấp xỉ hạng $M$ tốt nhất của $X$ theo cả chuẩn Frobenius lẫn chuẩn phổ — trùng khớp tuyệt đối với nghiệm tái tạo của PCA!
2. **Thủ thuật Ma trận Gram khi $N \ll D$ (Mục 10.5):** Giả sử ta có $N = 500$ ảnh khuôn mặt độ phân giải $D = 100.000$ (*Eigenfaces*). Khi đó $\operatorname{rank}(S) \le N$, nên $S$ có ít nhất $D - N$ trị riêng bằng $0$. Nhân trái phương trình $S b_m = \frac{1}{N}XX^\top b_m = \lambda_m b_m$ với $X^\top$:
   $$\left(\frac{1}{N} X^\top X\right) (X^\top b_m) = \lambda_m (X^\top b_m) \iff \left(\frac{1}{N} X^\top X\right) c_m = \lambda_m c_m$$
   Ta chỉ cần giải bài toán trị riêng cho ma trận Gram nhỏ xíu $\frac{1}{N}X^\top X \in \mathbb{R}^{N \times N}$ ($500 \times 500$, chi phí $O(N^3)$ thay vì $O(D^3)$!), rồi nhân trái với $X$ để khôi phục ngay vector riêng $b_m = \frac{X c_m}{\|X c_m\|_2}$ của $S$! Tư duy chuyển từ tích ngoài $D \times D$ sang ma trận tích vô hướng $N \times N$ này cũng mở đường thẳng tới **Kernel PCA** và **Dual SVM**.
:::

**Góc nhìn Biến ẩn — Probabilistic PCA (PPCA, Tipping & Bishop 1999; *MML*, Mục 10.7):** Đặt mô hình sinh xác suất với biến ẩn $z \sim \mathcal{N}(0, I_M)$ và $p(x \mid z) = \mathcal{N}(Bz + \mu, \sigma^2 I_D)$. Khi đó phân phối biên là $p(x) = \mathcal{N}(\mu, BB^\top + \sigma^2 I_D)$ và hậu nghiệm $p(z \mid x)$ có dạng đóng chuẩn đa biến. Khi $\sigma^2 \to 0$, PPCA quy về đúng PCA cổ điển, nhưng giữ nguyên sức mạnh sinh dữ liệu mới, xử lý dữ liệu khuyết và tính hợp lý biên để chọn chiều $M$.

---

## 8.2 Ước lượng Mật độ: Mô hình Hỗn hợp Gaussian (GMM) và Thuật toán EM

Một phân phối Gaussian đơn lẻ $\mathcal{N}(\mu, \Sigma)$ chỉ có đúng một đỉnh (unimodal) — hoàn toàn bất lực trước dữ liệu phân cụm đa đỉnh. **Mô hình Hỗn hợp Gaussian (Gaussian Mixture Model — GMM, Chương 11 gốc *MML*)** khắc phục giới hạn này bằng cách ghép tổ hợp lồi của $K$ thành phần Gaussian khác nhau, trở thành một bộ xấp xỉ mật độ vạn năng (universal density approximator) cho mọi phân phối trơn trên $\mathbb{R}^D$.

### 8.2.1 Định nghĩa Mô hình GMM và Bế tắc của MLE Trực tiếp

Hàm mật độ của GMM với $K$ thành phần và tập tham số $\theta = \{\pi_k, \mu_k, \Sigma_k\}_{k=1}^{K}$ được định nghĩa là:

$$p(x \mid \theta) = \sum_{k=1}^{K} \pi_k\,\mathcal{N}(x \mid \mu_k, \Sigma_k)$$

trong đó các **trọng số hỗn hợp (mixture weights)** nằm trên đơn hình xác suất: $\pi_k \ge 0$ và $\sum_{k=1}^{K} \pi_k = 1$.

Dưới góc nhìn **mô hình biến ẩn (latent-variable model)**, mỗi điểm dữ liệu $x_n$ gắn với một biến ẩn rời rạc (one-hot) $z_n \in \{1, \dots, K\}$ cho biết $x_n$ được sinh ra từ cụm Gaussian nào:

$$p(z_n = k) = \pi_k, \qquad p(x_n \mid z_n = k) = \mathcal{N}(x_n \mid \mu_k, \Sigma_k)$$

Biên hóa biến ẩn $z_n$ bằng Luật Tổng cho lại đúng $p(x_n \mid \theta) = \sum_{k=1}^K p(z_n=k)p(x_n \mid z_n=k)$.

Khi có $N$ mẫu i.i.d. $\mathcal{X} = \{x_1, \dots, x_N\}$, hàm **log-likelihood** của GMM là:

$$\log p(\mathcal{X} \mid \theta) = \sum_{n=1}^{N} \log \left(\sum_{k=1}^{K} \pi_k\,\mathcal{N}(x_n \mid \mu_k, \Sigma_k)\right)$$

**Hai rào cản nghiêm trọng của bài toán MLE này:**
1. **Không có nghiệm đóng (Coupled non-convex objective):** Vì phép cộng $\sum_{k=1}^K$ nằm *bên trong* hàm $\log$, hàm $\log$ không thể đi xuyên vào bên trong hàm mũ $\exp(\cdot)$ của Gaussian để tách rời các tham số. Khi lấy đạo hàm theo $\mu_k, \Sigma_k, \pi_k$ và đặt bằng $0$, nghiệm của từng tham số lại phụ thuộc lẫn nhau theo vòng tròn khép kín.
2. **Kỳ dị mật độ (Density Singularity):** Nếu một thành phần Gaussian $k$ đặt tâm trùng khít đúng một điểm dữ liệu ($\mu_k = x_i$) và co phương sai $\Sigma_k = \sigma_k^2 I \to 0$, mật độ $\mathcal{N}(x_i \mid x_i, \sigma_k^2 I) \propto \sigma_k^{-D} \to +\infty$, đẩy toàn bộ log-likelihood ra $+\infty$! (Giải pháp thực tế: đặt tiên nghiệm Wishart/MAP hoặc cộng hằng số điều chuẩn nhỏ $\epsilon I$ vào đường chéo $\Sigma_k$.)

### 8.2.2 Trách nhiệm (Responsibilities) và Các Định lý Cập nhật GMM

Đặt đạo hàm của $\log p(\mathcal{X} \mid \theta)$ theo $\mu_k$, $\Sigma_k$ và $\pi_k$ (kèm nhân tử Lagrange cho ràng buộc $\sum_{k=1}^K \pi_k = 1$) bằng $0$, một đại lượng trung tâm tự nhiên xuất hiện ở mọi phương trình — đó chính là **trách nhiệm (responsibility)** $r_{nk}$ mà cụm thứ $k$ chịu cho điểm dữ liệu $x_n$:

$$r_{nk} := p(z_n = k \mid x_n, \theta) = \frac{\pi_k\,\mathcal{N}(x_n \mid \mu_k, \Sigma_k)}{\displaystyle\sum_{j=1}^{K} \pi_j\,\mathcal{N}(x_n \mid \mu_j, \Sigma_j)}$$

Trách nhiệm $r_{nk} \in [0, 1]$ ($\sum_{k=1}^K r_{nk} = 1$) chính là **xác suất hậu nghiệm Bayes** của biến ẩn $z_n$ — biến $r_{nk}$ thành phép phân cụm mềm (soft clustering), tổng quát hóa thuật toán $K$-means (vốn là trường hợp giới hạn phân cụm cứng $r_{nk} \in \{0, 1\}$ khi $\Sigma_k = \epsilon I$ với $\epsilon \to 0$!).

Đặt $N_k := \sum_{n=1}^{N} r_{nk}$ là **số điểm dữ liệu hiệu dụng** gán cho cụm $k$ ($\sum_{k=1}^K N_k = N$). Ba định lý cốt lõi trong Chương 11 của *MML* (Định lý 11.1, 11.2, 11.3) cho biểu thức điều kiện cần tối ưu:

$$\mu_k^{\text{new}} = \frac{1}{N_k}\sum_{n=1}^{N} r_{nk}\,x_n$$

$$\Sigma_k^{\text{new}} = \frac{1}{N_k}\sum_{n=1}^{N} r_{nk}(x_n - \mu_k^{\text{new}})(x_n - \mu_k^{\text{new}})^\top$$

$$\pi_k^{\text{new}} = \frac{N_k}{N}$$

Mỗi công thức đều mang ý nghĩa thống kê trong suốt: trung bình mới là trung bình có trọng số theo trách nhiệm $r_{nk}$, hiệp phương sai mới là hiệp phương sai có trọng số theo $r_{nk}$, và trọng số hỗn hợp mới là tỷ lệ tổng trách nhiệm cụm $k$ trên tổng cỡ mẫu $N$.

### 8.2.3 Thuật toán Expectation–Maximization (EM) và Chứng minh Hội tụ qua ELBO & Bất đẳng thức Jensen

Vì $r_{nk}$ phụ thuộc vào $(\pi, \mu, \Sigma)$ và ngược lại, ta không giải được một bước mà thực hiện **Thuật toán Kỳ vọng – Cực đại hóa (Expectation–Maximization — EM; Dempster, Laird & Rubin, 1977)** bằng cách luân phiên lặp hai pha sau khi khởi tạo $\theta^{(0)}$:

- **Bước E (Expectation step):** Giữ cố định tham số hiện tại $\theta^{(t)}$, tính các trách nhiệm hậu nghiệm $r_{nk}^{(t)} = p(z_n = k \mid x_n, \theta^{(t)})$ với mọi $n, k$.
- **Bước M (Maximization step):** Giữ cố định $r_{nk}^{(t)}$, cập nhật $\theta^{(t+1)} = \{\mu_k^{\text{new}}, \Sigma_k^{\text{new}}, \pi_k^{\text{new}}\}$ theo ba công thức Định lý 11.1–11.3.

**Tại sao thuật toán EM ĐẢM BẢO không bao giờ làm giảm log-likelihood?** Ta chứng minh tổng quát cho mọi mô hình biến ẩn $(X, Z)$ bằng **Bất đẳng thức Jensen** (Chương 6) và **Cận dưới Bằng chứng (Evidence Lower Bound — ELBO)**.

Với một phân phối bất kỳ $q(z)$ trên biến ẩn $z$ (có miền hỗ trợ chứa $p(z \mid x, \theta)$), nhân và chia trong tổng với $q(z)$ rồi áp dụng tính lõm của hàm $\log(\cdot)$ (Bất đẳng thức Jensen):

$$\log p(x \mid \theta) = \log \sum_{z} q(z)\frac{p(x, z \mid \theta)}{q(z)} \ge \sum_{z} q(z)\log\frac{p(x, z \mid \theta)}{q(z)} =: \mathcal{L}(q, \theta)$$

Chính xác hơn nữa, tính trực tiếp hiệu số giữa vế trái và vế phải bằng Luật Tích $p(x, z \mid \theta) = p(z \mid x, \theta)\,p(x \mid \theta)$ cho ta **Đẳng thức Phân rã ELBO kinh điển**:

$$\log p(x \mid \theta) = \underbrace{\mathbb{E}_{q(z)}\big[\log p(x, z \mid \theta)\big] - \mathbb{E}_{q(z)}\big[\log q(z)\big]}_{\text{ELBO } \mathcal{L}(q, \theta)} + \underbrace{\mathrm{KL}\big(q(z) \,\|\, p(z \mid x, \theta)\big)}_{\ge 0}$$

:::concept Giải phẫu Cận dưới ELBO: Cơ chế "Đẩy Cận dưới" Bảo đảm Hội tụ Đơn điệu của EM
Đẳng thức $\log p(x \mid \theta) = \mathcal{L}(q, \theta) + \mathrm{KL}\big(q(z) \,\|\, p(z \mid x, \theta)\big)$ biến EM thành thuật toán **leo tọa độ (coordinate ascent)** hai bước cực kỳ tường minh trên hàm cận dưới $\mathcal{L}(q, \theta)$:

1. **Bước E (Tối ưu hóa $\mathcal{L}(q, \theta^{(t)})$ theo phân phối $q$):** Khi giữ cố định $\theta^{(t)}$, vế trái $\log p(x \mid \theta^{(t)})$ là hằng số không đổi! Do đó cực đại hóa $\mathcal{L}(q, \theta^{(t)})$ theo $q$ hoàn toàn tương đương với cực tiểu hóa $\mathrm{KL}\big(q(z) \,\|\, p(z \mid x, \theta^{(t)})\big) \ge 0$. Cực tiểu bằng đúng $0$ đạt được khi và chỉ khi chọn:
   $$q^{(t+1)}(z) = p(z \mid x, \theta^{(t)})$$
   Tại thời điểm này, khoảng cách KL triệt tiêu và đường cong cận dưới $\theta \mapsto \mathcal{L}(q^{(t+1)}, \theta)$ **chạm tiếp tuyến chính xác** vào hàm log-likelihood thật tại $\theta^{(t)}$: $\mathcal{L}(q^{(t+1)}, \theta^{(t)}) = \log p(x \mid \theta^{(t)})$.

2. **Bước M (Tối ưu hóa $\mathcal{L}(q^{(t+1)}, \theta)$ theo tham số $\theta$):** Mở rộng ELBO:
   $$\mathcal{L}(q^{(t+1)}, \theta) = \underbrace{\mathbb{E}_{z \sim p(z \mid x, \theta^{(t)})}\big[\log p(x, z \mid \theta)\big]}_{Q(\theta \mid \theta^{(t)}) \text{ — Kỳ vọng complete-data log-likelihood}} + \underbrace{H\big(q^{(t+1)}\big)}_{\text{Entropy độc lập với } \theta}$$
   Vì $\log p(x, z \mid \theta)$ không còn tổng nằm trong $\log$ nữa, cực đại hóa $Q(\theta \mid \theta^{(t)})$ theo $\theta$ giải được **ở dạng đóng** (cho ra đúng Định lý 11.1–11.3 của GMM!). Đặt $\theta^{(t+1)} = \arg\max_\theta Q(\theta \mid \theta^{(t)})$.

3. **Chứng minh Hội tụ Đơn điệu:** Ghép cả hai bước lại:
   $$\log p(x \mid \theta^{(t+1)}) \ge \mathcal{L}(q^{(t+1)}, \theta^{(t+1)}) \ge \mathcal{L}(q^{(t+1)}, \theta^{(t)}) = \log p(x \mid \theta^{(t)})$$
   Giá trị log-likelihood **tăng đơn điệu** sau mọi vòng lặp (chỉ có thể hội tụ tới cực đại cục bộ hoặc điểm yên ngựa, nên thực hành thường chạy nhiều lần khởi tạo $K$-means++ rồi chọn kết quả log-likelihood cao nhất).

Đặc biệt: khi hậu nghiệm thật $p(z \mid x, \theta)$ **bất khả tính** (như trong mạng nơ-ron sâu với biến ẩn phi tuyến), ta giới hạn $q$ trong một họ phân phối tham số hóa dễ tính $q_\phi(z \mid x)$ và cùng tối ưu $\mathcal{L}(\phi, \theta)$ bằng SGD — đó chính là **Suy luận Biến phân (Variational Inference)** và **Variational Autoencoders (VAE)**!
:::

---

## 8.3 Phân loại: Máy Vector Hỗ trợ (SVM), Đối ngẫu QP & Thủ thuật Hạt nhân

Trong Chương 12 gốc của *MML*, bài toán phân loại nhị phân với tập huấn luyện $\{(x_1, y_1), \dots, (x_N, y_N)\}$, $x_n \in \mathbb{R}^D$, $y_n \in \{-1, +1\}$ được giải quyết bằng một tuyệt tác của Hình học và Tối ưu Lồi: **Máy Vector Hỗ trợ (Support Vector Machine — Vapnik & Cortes, 1995)**.

### 8.3.1 Hard-Margin SVM: Hình học Lề Tối đa

Xét siêu phẳng phân tách tuyến tính định nghĩa bởi vector pháp tuyến $w \in \mathbb{R}^D$ và độ lệch $b \in \mathbb{R}$:

$$f(x) = \langle w, x \rangle + b = w^\top x + b = 0$$

Hàm quyết định gán nhãn $+1$ nếu $f(x) \ge 0$ và $-1$ nếu $f(x) < 0$. Với dữ liệu tách tuyến tính được (linearly separable), có vô số siêu phẳng phân loại đúng 100% tập huấn luyện. Siêu phẳng nào tổng quát hóa tốt nhất? SVM chọn siêu phẳng có **lề (margin)** — khoảng cách hình học từ siêu phẳng tới điểm dữ liệu gần nhất — **lớn nhất có thể**!

Khoảng cách hình học có dấu từ điểm $x_n$ tới siêu phẳng $w^\top x + b = 0$ là:

$$r_n = \frac{y_n(\langle w, x_n \rangle + b)}{\|w\|_2}$$

Vì phương trình $w^\top x + b = 0$ bất biến khi nhân $(w, b)$ với bất kỳ hằng số dương $c > 0$ nào, ta khử bậc tự do tỷ lệ này bằng cách chuẩn hóa sao cho các điểm gần siêu phẳng nhất thỏa mãn $y_n(\langle w, x_n \rangle + b) = 1$ (**Định lý 12.1**, *MML*). Khi đó độ rộng lề bằng $r = \frac{1}{\|w\|_2}$ (tổng khoảng cách giữa hai biên dương $+1$ và âm $-1$ là $\frac{2}{\|w\|_2}$). Cực đại hóa $\frac{1}{\|w\|_2}$ tương đương với cực tiểu hóa $\frac{1}{2}\|w\|_2^2$, cho ta bài toán **Hard-Margin Primal SVM** (một Quy hoạch Toàn phương Lồi):

$$\min_{w \in \mathbb{R}^D,\, b \in \mathbb{R}} \frac{1}{2}\|w\|_2^2 \qquad \text{thỏa mãn} \qquad y_n(\langle w, x_n \rangle + b) \ge 1 \quad (\forall n = 1, \dots, N)$$

### 8.3.2 Soft-Margin SVM: Hai Góc nhìn — Biến Bù Hình học & Hàm Mất mát Hinge

Trong thực tế, dữ liệu hiếm khi tách tuyến tính tuyệt đối (nhiễu nhãn, ngoại lai). **Soft-Margin SVM** nới lỏng ràng buộc bằng cách đưa vào $N$ **biến bù (slack variables)** $\xi_n \ge 0$ đo mức độ vi phạm lề của từng mẫu, với tham số điều chỉnh đánh đổi $C > 0$:

$$\min_{w, b, \xi} \frac{1}{2}\|w\|_2^2 + C\sum_{n=1}^{N} \xi_n \qquad \text{thỏa mãn} \qquad y_n(\langle w, x_n \rangle + b) \ge 1 - \xi_n,\quad \xi_n \ge 0 \quad (\forall n = 1, \dots, N)$$

- $C$ rất lớn: phạt cực nặng mọi vi phạm lề (tiến về Hard-Margin, dễ overfit nhiễu).
- $C$ nhỏ: chấp nhận một số điểm nằm trong lề hoặc sai lớp để đổi lấy biên lề rộng và mượt hơn (tăng điều chuẩn).

**Góc nhìn Hàm Mất mát (Loss Function View — Mục 12.2.5):** Tại nghiệm tối ưu, để cực tiểu hóa $\sum \xi_n$ dưới ràng buộc $\xi_n \ge 0$ và $\xi_n \ge 1 - y_n f(x_n)$, bắt buộc $\xi_n = \max\big(0,\, 1 - y_n f(x_n)\big)$. Thay vào hàm mục tiêu, ta thu được bài toán **ERM không ràng buộc với Hàm Mất mát Bản lề (Hinge Loss) và điều chuẩn $L_2$**:

$$\min_{w, b} \left\{ \underbrace{\frac{1}{2}\|w\|_2^2}_{\text{Điều chuẩn } L_2} + C\sum_{n=1}^{N} \underbrace{\max\big(0,\, 1 - y_n(\langle w, x_n \rangle + b)\big)}_{\text{Hinge Loss}} \right\}$$

Hinge loss là cận trên lồi của hàm mất mát $0$-$1$ rời rạc, bằng đúng $0$ đối với mọi điểm được phân loại đúng vượt qua lề ($y_n f(x_n) \ge 1$).

### 8.3.3 Đối ngẫu Lagrangian QP, Định lý Biểu diễn và Góc nhìn Bao lồi

Áp dụng toàn bộ khung **Nhân tử Lagrange & KKT** (Chương 6) cho bài toán gốc Soft-Margin SVM với các nhân tử $\alpha_n \ge 0$ (cho ràng buộc lề) và $\gamma_n \ge 0$ (cho $\xi_n \ge 0$):

$$\mathcal{L}(w, b, \xi, \alpha, \gamma) = \frac{1}{2}\|w\|_2^2 + C\sum_{n=1}^{N}\xi_n - \sum_{n=1}^{N}\alpha_n\big(y_n(\langle w, x_n \rangle + b) - 1 + \xi_n\big) - \sum_{n=1}^{N}\gamma_n \xi_n$$

Thiết lập ba điều kiện dừng KKT theo các biến gốc $(w, b, \xi_n)$:

1. $\dfrac{\partial \mathcal{L}}{\partial w} = 0^\top \implies w^* = \displaystyle\sum_{n=1}^{N} \alpha_n y_n x_n$ (**Định lý Biểu diễn — Representer Theorem**: nghiệm $w^*$ nằm trọn trong không gian tuyến tính sinh bởi các vector huấn luyện!)
2. $\dfrac{\partial \mathcal{L}}{\partial b} = 0 \implies \displaystyle\sum_{n=1}^{N} \alpha_n y_n = 0$.
3. $\dfrac{\partial \mathcal{L}}{\partial \xi_n} = 0 \implies C - \alpha_n - \gamma_n = 0 \iff 0 \le \alpha_n \le C$ (vì $\gamma_n \ge 0$ — gọi là **ràng buộc hộp / box constraint**).

Thay ba quan hệ này trở lại vào $\mathcal{L}$, các biến $w, b, \xi, \gamma$ triệt tiêu hoàn toàn, cho ta **Bài toán Đối ngẫu Soft-Margin SVM** (một QP lồi theo đúng $N$ biến đối ngẫu $\alpha_1, \dots, \alpha_N$):

$$\max_{\alpha \in \mathbb{R}^N} \sum_{n=1}^{N}\alpha_n - \frac{1}{2}\sum_{i=1}^{N}\sum_{j=1}^{N} \alpha_i \alpha_j y_i y_j \langle x_i, x_j \rangle$$

$$\text{thỏa mãn} \qquad \sum_{n=1}^{N} \alpha_n y_n = 0, \qquad 0 \le \alpha_n \le C \quad (\forall n = 1, \dots, N)$$

**Phân tích Bù lỏng KKT & Bản chất Vector Hỗ trợ (Support Vectors):** Từ điều kiện bù lỏng $\alpha_n\big(y_n(w^\top x_n + b) - 1 + \xi_n\big) = 0$ và $(C - \alpha_n)\xi_n = 0$, mọi mẫu huấn luyện chia làm đúng ba loại:
- $\alpha_n = 0$: điểm nằm an toàn ngoài lề ($y_n f(x_n) \ge 1, \xi_n = 0$), **không tham gia vào $w^*$** (có thể xóa khỏi tập huấn luyện mà siêu phẳng không hề nhúc nhích!).
- $0 < \alpha_n < C$: $\xi_n = 0$ và $y_n(w^\top x_n + b) = 1$ — các **Vector Hỗ trợ tự do (margin support vectors)** nằm chính xác trên biên lề; chúng cho phép tính $b^* = y_n - \sum_{i \in \text{SV}} \alpha_i y_i \langle x_i, x_n \rangle$.
- $\alpha_n = C$: $\xi_n \ge 0$ và $y_n(w^\top x_n + b) \le 1$ — các điểm nằm trong vùng lề hoặc bị phân loại sai (bounded support vectors).

**Góc nhìn Hình học Bao lồi (Convex Hull View — Mục 12.3.2):** Khi dữ liệu tách tuyến tính ($C \to \infty$), bài toán đối ngẫu SVM tương đương hình học tuyệt đẹp với việc dựng **bao lồi (convex hull)** của lớp $+1$ và lớp $-1$, tìm **cặp điểm gần nhau nhất** $(c_+, c_-)$ thuộc hai bao lồi đó, rồi đặt siêu phẳng phân tách chính là **mặt trung trực** của đoạn thẳng nối $c_+$ và $c_-$! Trong trường hợp Soft-Margin ($C$ hữu hạn), ta thay bao lồi bằng **bao lồi thu nhỏ (reduced convex hull)** giới hạn trọng số tổ hợp lồi $\le C$.

### 8.3.4 Thủ thuật Hạt nhân (Kernel Trick), Định lý Mercer và Hạt nhân RBF

Sức mạnh phi tuyến chấn động của SVM đến từ một quan sát tinh tế trong bài toán đối ngẫu và hàm dự đoán cho điểm mới $x_*$:

$$f(x_*) = \langle w^*, x_* \rangle + b^* = \sum_{n \in \text{SV}} \alpha_n y_n \langle x_n, x_* \rangle + b^*$$

Cả quá trình huấn luyện lẫn pha suy luận đều **chỉ phụ thuộc vào các tích vô hướng cặp đôi $\langle x_i, x_j \rangle$**, tuyệt nhiên không bao giờ cần tọa độ riêng lẻ của $x_i$! Do đó, nếu ta ánh xạ dữ liệu sang một không gian đặc trưng phi tuyến $\mathcal{H}$ (thậm chí **vô hạn chiều**) qua ánh xạ $\phi : \mathbb{R}^D \to \mathcal{H}$ để dữ liệu trở nên tách tuyến tính được, ta chỉ cần thay mọi tích vô hướng $\langle \phi(x_i), \phi(x_j) \rangle_{\mathcal{H}}$ bằng một **hàm hạt nhân (kernel function)** $k(x_i, x_j)$ tính trực tiếp trên $\mathbb{R}^D$:

$$k(x_i, x_j) = \langle \phi(x_i), \phi(x_j) \rangle_{\mathcal{H}}$$

Đây chính là **Thủ thuật Hạt nhân (Kernel Trick)**: vận hành siêu phẳng tuyến tính trong không gian $\mathcal{H}$ vô hạn chiều mà chi phí tính toán vẫn chỉ ở chiều thấp $D$!

:::concept Định lý Mercer, Không gian RKHS & Chiều Vô hạn của Hạt nhân Gaussian (RBF)
Không phải hàm hai biến tùy ý $k(x, x')$ nào cũng tương ứng với một tích vô hướng hợp lệ $\langle \phi(x), \phi(x') \rangle_{\mathcal{H}}$. Điều kiện cần và đủ được khẳng định bởi **Định lý Mercer (1909)** (và Định lý Moore–Aronszajn về **Không gian Hilbert Tái tạo Hạt nhân — Reproducing Kernel Hilbert Space, RKHS**):

Một hàm đối xứng $k : \mathcal{X} \times \mathcal{X} \to \mathbb{R}$ là một **hạt nhân xác định dương hợp lệ (valid Mercer kernel)** khi và chỉ khi với mọi tập hữu hạn $N$ điểm $\{x_1, \dots, x_N\} \subset \mathcal{X}$, **ma trận Gram / Ma trận Hạt nhân** $K \in \mathbb{R}^{N \times N}$ với phần tử $K_{ij} = k(x_i, x_j)$ là **đối xứng nửa xác định dương** ($K \succeq 0$, tức $c^\top K c \ge 0$ với mọi $c \in \mathbb{R}^N$). Khi đó, hàm mục tiêu đối ngẫu SVM $\frac{1}{2}\alpha^\top (Y K Y) \alpha$ đảm bảo **lồi toàn cục**!

Ba họ hạt nhân kinh điển và ánh xạ $\phi(x)$ ẩn sau chúng:
1. **Hạt nhân Tuyến tính:** $k(x, x') = x^\top x'$.
2. **Hạt nhân Đa thức bậc $d$:** $k(x, x') = (x^\top x' + c)^d$ ($c \ge 0$) — tương ứng với mọi tích đơn thức đặc trưng bậc $\le d$, số chiều $\binom{D+d}{d}$ tăng theo hàm mũ nhưng tính $k(x, x')$ chỉ tốn $O(D)$!
3. **Hạt nhân Gaussian / RBF (Radial Basis Function):**
   $$k_{\text{RBF}}(x, x') = \exp\!\left(-\frac{\|x - x'\|_2^2}{2\ell^2}\right) = \exp\!\left(-\frac{\|x\|_2^2}{2\ell^2}\right)\exp\!\left(-\frac{\|x'\|_2^2}{2\ell^2}\right)\sum_{m=0}^{\infty}\frac{1}{m!}\left(\frac{x^\top x'}{\ell^2}\right)^m$$
   Khai triển chuỗi Taylor của hàm mũ cho thấy $k_{\text{RBF}}$ là tổ hợp có trọng số dương của **mọi hạt nhân đa thức từ bậc $0$ đến $\infty$** — tức nó ánh xạ ngầm dữ liệu vào một không gian Hilbert **vô hạn chiều**! Do đó, một bộ phân loại tuyến tính duy nhất trong RKHS của RBF có thể tạo ra các biên quyết định phi tuyến có hình dạng uốn lượn tùy ý trong không gian gốc $\mathbb{R}^D$, với chỉ đúng hai siêu tham số $(C, \ell)$!

*(Chi phí thực thi: Giải QP đối ngẫu tổng quát tốn $O(N^2)$ đến $O(N^3)$, hoặc dùng thuật toán **SMO — Sequential Minimal Optimization** của Platt tối ưu từng cặp $(\alpha_i, \alpha_j)$ mỗi bước. Đây là lý do SVM tỏa sáng ở cỡ dữ liệu nhỏ/vừa $N \le 10^5$, còn mạng nơ-ron sâu thống trị khi $N \ge 10^6$.)*
:::

---

## 8.4 Đối chiếu 2026: Sức sống Trường tồn của PCA/SVD, ELBO và Kernel Methods trong Kỷ nguyên Học sâu & LLM

:::modern2026 Ba Trụ cột Cổ điển trong Kiến trúc AI 2026: ELBO (VAE/Diffusion), Kernel–Attention & NTK | status=valid
Dù trên các tập dữ liệu ảnh/ngôn ngữ quy mô hàng tỷ mẫu, PCA, GMM hay SVM không còn đứng độc lập làm mô hình đầu-cuối, nhưng **bộ khung toán học** của cả ba trụ cột trong Chương 10–12 của *MML* (2020) không những còn nguyên giá trị mà còn trực tiếp tạo nên xương sống lý thuyết và kiến trúc của AI biên giới năm 2025–2026:

1. **Cận dưới ELBO (từ EM/GMM) là Trái tim của VAE & Diffusion Models:**
   Chứng minh bất đẳng thức Jensen ở Mục 8.2.3 ($\log p(x) \ge \mathbb{E}_{q(z|x)}[\log p(x, z)] - \mathbb{E}_{q(z|x)}[\log q(z|x)]$) chính xác từng ký hiệu là hàm mục tiêu huấn luyện của hai họ mô hình sinh vĩ đại nhất thập kỷ:
   - **Variational Autoencoders (VAE) & Latent Diffusion (SDXL, SD3, FLUX, Sora/Veo):** Mọi mô hình sinh ảnh/video hiện đại đều dùng một mạng VAE nén ảnh điểm ảnh xuống không gian ẩn chiều thấp bằng cách cực đại hóa ELBO:
     $$\mathcal{L}_{\text{VAE}}(\theta, \phi) = \mathbb{E}_{z \sim q_\phi(z \mid x)}[\log p_\theta(x \mid z)] - \mathrm{KL}\big(q_\phi(z \mid x) \,\|\, p(z)\big)$$
   - **Denoising Diffusion Models (DDPM):** Hàm mất mát khử nhiễu $\mathbb{E}_{t, x_0, \epsilon}\big[\|\epsilon - \epsilon_\theta(x_t, t)\|^2\big]$ được Ho et al. (2020) suy ra trực tiếp bằng cách viết **ELBO phân cấp (Variational Lower Bound)** cho chuỗi biến ẩn Markov $x_1, \dots, x_T$ rồi khai triển từng cặp phân kỳ KL giữa hai phân phối Gaussian!

2. **Mối liên hệ Sâu sắc giữa Kernel Methods (SVM) với Self-Attention & Neural Tangent Kernels (NTK):**
   - **Self-Attention là Hồi quy Hạt nhân Nadaraya–Watson (Tsai et al., 2019; Choromanski et al., 2021 — *Performer*):** Nhìn kỹ công thức cốt lõi của Transformer:
     $$\operatorname{Attention}(q_i, K, V) = \sum_{j=1}^{L} \frac{\exp(q_i^\top k_j / \sqrt{d})}{\sum_{m=1}^L \exp(q_i^\top k_m / \sqrt{d})}\,v_j = \sum_{j=1}^{L} \frac{\kappa(q_i, k_j)}{\sum_{m=1}^L \kappa(q_i, k_m)}\,v_j$$
     Hàm $\kappa(q, k) = \exp(q^\top k / \sqrt{d})$ chính là một **hạt nhân dương kiểu Mercer** (rất gần hạt nhân RBF)! Các kiến trúc **Linear Attention / Performer / Mamba-2 (State Space Duality)** năm 2024–2026 khai thác ngược lại Kernel Trick: thay vì tính ma trận Gram $L \times L$ tốn $O(L^2)$, họ phân rã tường minh $\kappa(q, k) \approx \phi(q)^\top \phi(k)$ để đổi thứ tự nhân ma trận thành $\phi(Q)(\phi(K)^\top V)$, hạ độ phức tạp từ $O(L^2 d)$ xuống tuyến tính $O(L d^2)$!
   - **Neural Tangent Kernel (NTK — Jacot et al., 2018):** Ở giới hạn chiều rộng mạng nơ-ron tiến tới vô cực, quá trình huấn luyện mạng nơ-ron sâu bằng Gradient Descent tương đương **chính xác** với hồi quy hạt nhân tuyến tính dùng **hạt nhân tiếp tuyến nơ-ron** $\Theta(x, x') = \langle \nabla_\theta f_\theta(x), \nabla_\theta f_\theta(x') \rangle$ — cầu nối lý thuyết hàng đầu giải thích hội tụ và tổng quát hóa của học sâu (kết hợp phân tích chế độ *feature learning* $\mu\text{P}$ của Yang et al., 2022–2026).

3. **Di sản PCA & SVD trong Nén LLM, LoRA và Khả năng Diễn giải Cơ học (2025–2026):**
   Định lý Eckart–Young–Mirsky (xấp xỉ hạng thấp tối ưu theo chuẩn Frobenius của PCA) là nền tảng trực tiếp của **LoRA / DoRA** (tinh chỉnh cập nhật trọng số hạng thấp $\Delta W = BA$), **Multi-Head Latent Attention (MLA)** trong DeepSeek-V2/V3 (chiếu KV-Cache xuống không gian con hạng thấp tiết kiệm $>90\%$ VRAM), nén trọng số bằng **SVD-LLM / ASVD**, và phân tích không gian biểu diễn của LLM qua **Sparse Autoencoders (SAE)** (phiên bản phi tuyến quá đầy đủ của PCA để tách các đặc trưng diễn giải được bên trong mạng nơ-ron).

**Kết luận 2026:** PCA, GMM (EM/ELBO) và SVM (Đối ngẫu QP & Kernel Trick) là ba "phòng thí nghiệm toán học" tinh khiết nhất — nắm vững chúng đồng nghĩa với việc sở hữu chìa khóa vạn năng giải mã từ VAE, Diffusion cho tới cơ chế Attention và nén hạng thấp trong các mô hình biên giới năm 2026.
:::

---

## 8.5 Tổng kết Chương 8 và Toàn bộ Cuốn sách

Trong chương cuối cùng này, ba mô hình trụ cột đã khép kín vòng tròn liên kết toàn bộ kiến thức của *Mathematics for Machine Learning*:

- **PCA (Giảm chiều):** Tối đa hóa phương sai chiếu $\max b^\top S b$ và tối thiểu hóa sai số tái tạo $\min \frac{1}{N}\sum \|x_n - BB^\top x_n\|_2^2$ đều hội tụ về đúng $M$ vector riêng ứng với $M$ trị riêng lớn nhất của ma trận hiệp phương sai $S$ (tính ổn định qua SVD và tối ưu bằng ma trận Gram $N \times N$ khi $N \ll D$).
- **GMM & Thuật toán EM (Ước lượng Mật độ):** Giải quyết bài toán MLE có biến ẩn bằng luân phiên E-step (tính hậu nghiệm trách nhiệm $r_{nk}$ làm $\mathrm{KL} = 0$) và M-step (cập nhật trung bình, hiệp phương sai và trọng số theo dạng đóng), được đảm bảo tăng đơn điệu log-likelihood nhờ tối ưu cận dưới **ELBO** xây từ **Bất đẳng thức Jensen**.
- **SVM & Kernel Trick (Phân loại):** Cực đại hóa lề hình học dẫn tới QP lồi; đối ngẫu Lagrangian & KKT sinh ra **Định lý Biểu diễn** $w^* = \sum_{n \in \text{SV}} \alpha_n y_n x_n$ (chỉ các Vector Hỗ trợ mới có $\alpha_n > 0$) và cho phép thay mọi tích vô hướng bằng **hạt nhân Mercer** $k(x_i, x_j)$ (như RBF vô hạn chiều) để phân tách phi tuyến mà không bao giờ cần tính tường minh $\phi(x)$.

Xuyên suốt tám chương từ Đại số Tuyến tính, Hình học Giải tích, Phân tích Ma trận, Giải tích Vector, Xác suất, Tối ưu hóa Liên tục tới ERM/Bayes và ba mô hình PCA–GMM–SVM, *Mathematics for Machine Learning* chứng minh một chân lý bất biến của kỷ nguyên AI năm 2026: **các kiến trúc mô hình và thư viện lập trình thay đổi mỗi quý, nhưng những nguyên lý toán học nền tảng này vẫn trường tồn và là lợi thế cạnh tranh sâu sắc nhất của người kỹ sư và nhà nghiên cứu AI.**
