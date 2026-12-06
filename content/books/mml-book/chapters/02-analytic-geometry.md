# Chương 2: Hình học Giải tích — Chuẩn Vector, Tích Vô hướng, Trực giao & Phép Chiếu

Ở Chương 1, ta đã xây dựng cấu trúc đại số thuần túy của không gian vector: cộng vector, nhân vô hướng, độc lập tuyến tính, cơ sở và ánh xạ tuyến tính. Tuy nhiên, một không gian vector đơn thuần chưa hề có khái niệm về **độ dài**, **khoảng cách**, **góc** hay **tính vuông góc**! Chẳng hạn, ta không thể nói hai vector dữ liệu "gần nhau" hay "tương đồng" nếu chưa trang bị cho không gian vector một cấu trúc hình học. Chương này trình bày trọn vẹn Chương 3 của giáo trình *Mathematics for Machine Learning* (Deisenroth, Faisal, Ong), bổ sung **chuẩn** (norm) và **tích vô hướng** (inner product) để thiết lập hình học giải tích trên $\mathbb{R}^n$ — nền tảng trực tiếp của khoảng cách dữ liệu, hồi quy bình phương tối thiểu, quy trình trực giao hóa Gram–Schmidt, và các phép quay trực giao giữ nguyên hình học không gian.

---

## 2.1. Chuẩn Vector (Norms) và Hình học Quả cầu Đơn vị

Để đo "độ lớn" hay "chiều dài" của một vector, ta định nghĩa khái niệm chuẩn một cách tiên đề.

**Định nghĩa 2.1 (Chuẩn — Norm)**: Một **chuẩn** trên không gian vector thực $V$ là một hàm $\|\cdot\| : V \to \mathbb{R}$ gán cho mỗi vector $x \in V$ một số thực $\|x\|$ thỏa mãn đồng thời ba tiên đề với mọi $x, y \in V$ và mọi $\lambda \in \mathbb{R}$:

1. **Tính thuần nhất tuyệt đối (Absolute homogeneity)**:
   $$
   \|\lambda x\| = |\lambda| \, \|x\|
   $$
2. **Bất đẳng thức tam giác (Triangle inequality)**:
   $$
   \|x + y\| \le \|x\| + \|y\|
   $$
3. **Tính xác định dương (Positive definiteness)**:
   $$
   \|x\| \ge 0, \qquad \text{và} \qquad \|x\| = 0 \iff x = 0
   $$

Từ ba tiên đề này suy ra ngay $\|0\| = \|0 \cdot x\| = 0$ và tính bất đẳng thức tam giác ngược $\big|\|x\| - \|y\|\big| \le \|x - y\|$.

### Các họ Chuẩn quan trọng nhất trong Học máy

Trên không gian $\mathbb{R}^n$, họ **chuẩn $\ell_p$** (hay $L_p$ norm) với tham số $p \ge 1$ được định nghĩa là:

$$
\|x\|_p := \left( \sum_{i=1}^{n} |x_i|^p \right)^{1/p}
$$

Ba trường hợp đặc biệt xuất hiện xuyên suốt trong lý thuyết tối ưu, điều chuẩn (regularization) và học sâu:

1. **Chuẩn $L_1$ (Manhattan Norm / Taxicab Norm, $p = 1$)**:
   $$
   \|x\|_1 = \sum_{i=1}^{n} |x_i|
   $$
   Đo tổng độ dài đường đi theo các trục tọa độ (giống taxi chạy trên lưới đường phố vuông góc ở Manhattan). Trong học máy, chuẩn $L_1$ tạo ra hàm phạt **Lasso** ($\lambda \|w\|_1$) thúc đẩy tính thưa (sparsity) của trọng số.

2. **Chuẩn $L_2$ (Euclidean Norm, $p = 2$)**:
   $$
   \|x\|_2 = \sqrt{\sum_{i=1}^{n} x_i^2} = \sqrt{x^\top x}
   $$
   Đây là độ dài đường chim bay quen thuộc trong hình học Euclid. Khi không ghi rõ chỉ số dưới, ký hiệu $\|x\|$ mặc định là chuẩn Euclidean $\|x\|_2$. Trong học máy, bình phương chuẩn $L_2$ tạo ra sai số bình phương trung bình (MSE) và điều chuẩn **Ridge / Weight Decay** ($\lambda \|w\|_2^2$).

3. **Chuẩn $L_\infty$ (Max Norm / Chebyshev Norm, $p \to \infty$)**:
   $$
   \|x\|_\infty = \lim_{p \to \infty} \left(\sum_{i=1}^{n} |x_i|^p\right)^{1/p} = \max_{1 \le i \le n} |x_i|
   $$
   *Chứng minh giới hạn*: Đặt $M = \max_i |x_i|$. Nếu $M = 0$ thì hai vế đều bằng $0$. Nếu $M > 0$, ta có:
   $$
   M = (M^p)^{1/p} \le \left(\sum_{i=1}^{n} |x_i|^p\right)^{1/p} \le (n M^p)^{1/p} = n^{1/p} M
   $$
   Khi $p \to \infty$, $n^{1/p} = e^{(\ln n)/p} \to 1$. Theo nguyên lý kẹp (Squeeze Theorem), $\lim_{p \to \infty} \|x\|_p = M = \max_i |x_i|$. $\blacksquare$

   Chuẩn $L_\infty$ là công cụ chuẩn trong nghiên cứu **tấn công đối kháng (Adversarial Robustness)** (ràng buộc nhiễu pixel $\|\delta\|_\infty \le \varepsilon$ để mắt người không phát hiện được) và đo sai số tối đa khi lượng tử hóa trọng số (quantization error).

Cần lưu ý rằng với $0 < p < 1$, biểu thức $(\sum |x_i|^p)^{1/p}$ **vi phạm bất đẳng thức tam giác** nên không phải là một chuẩn (ví dụ với $p = 1/2$, $x = [1, 0]^\top, y = [0, 1]^\top$ ta có $\|x + y\|_{1/2} = 4 > 1 + 1 = \|x\|_{1/2} + \|y\|_{1/2}$). Tuy nhiên chuẩn giả "$\ell_0$" (đếm số phần tử khác $0$) vẫn thường được dùng làm khái niệm định tính về độ thưa.

**Tính tương đương của mọi chuẩn trên $\mathbb{R}^n$**: Trong mọi không gian hữu hạn chiều, các chuẩn $L_1, L_2, L_\infty$ thỏa mãn các chặn chặt sau với mọi $x \in \mathbb{R}^n$:

$$
\|x\|_\infty \le \|x\|_2 \le \|x\|_1 \le \sqrt{n}\,\|x\|_2 \le n\,\|x\|_\infty
$$

:::concept Giải nghĩa Kỹ thuật: Vì sao Hình học Quả cầu Đơn vị L1 tạo Nghiệm Thưa còn L2 tạo Nghiệm Mượt?
Xét tập hợp **quả cầu đơn vị** $B_p = \{x \in \mathbb{R}^2 : \|x\|_p \le 1\}$ của ba chuẩn trong mặt phẳng $\mathbb{R}^2$:
- Với $L_1$: $|x_1| + |x_2| \le 1$ là một **hình thoi** có 4 đỉnh nhọn nằm chính xác trên các trục tọa độ $(\pm 1, 0)$ và $(0, \pm 1)$.
- Với $L_2$: $x_1^2 + x_2^2 \le 1$ là một **hình tròn** trơn nhẵn, đẳng hướng theo mọi phương.
- Với $L_\infty$: $\max(|x_1|, |x_2|) \le 1$ là một **hình vuông** có các cạnh song song với trục tọa độ.

```text
          L1 (Hình thoi)          L2 (Hình tròn)         L_inf (Hình vuông)
                ^                        ^                        ^
                |                        |                        |
               /|\                    .-***-.                 +---+---+
              / | \                  /   |   \                |   |   |
          ---<--+-->---          ---*----+----*---        ----+---+---+----
              \ | /                  \   |   /                |   |   |
               \|/                    '-***-'                 +---+---+
                |                        |                        |
```

Trong bài toán tối ưu có điều chuẩn $\min_w \mathcal{L}(w)$ sao cho $\|w\|_p \le t$, nghiệm tối ưu nằm tại **điểm tiếp xúc đầu tiên** giữa đường đồng mức hình elip của hàm mất mát $\mathcal{L}(w)$ và biên của quả cầu chuẩn $\|w\|_p \le t$. Vì quả cầu $L_1$ có các "góc nhọn" nằm ngay trên các trục tọa độ (nơi một hoặc nhiều thành phần $w_j = 0$), đường đồng mức elip rất dễ chạm đúng vào đỉnh nhọn đó — buộc các trọng số không quan trọng triệt tiêu về **đúng bằng 0** (chọn lọc đặc trưng tự động). Ngược lại, quả cầu $L_2$ tròn đều nên điểm tiếp xúc hầu như luôn có mọi tọa độ khác $0$, chỉ làm co nhỏ đều tất cả các trọng số.
:::

---

## 2.2. Tích Vô hướng và Ma trận Đối xứng Xác định Dương (SPD)

Chuẩn cho phép đo độ dài, nhưng để định nghĩa **góc** và **tính trực giao**, ta cần một cấu trúc giàu thông tin hơn: **tích vô hướng** (inner product).

### 2.2.1. Từ Tích Chấm (Dot Product) đến Tích Vô hướng Tổng quát

Tích vô hướng quen thuộc nhất trên $\mathbb{R}^n$ là **tích chấm** (dot product / scalar product):

$$
x^\top y = \sum_{i=1}^{n} x_i y_i
$$

Tuy nhiên, trong học máy (ví dụ khoảng cách Mahalanobis, phương pháp hạt nhân kernel, hay hình học thông tin Fisher), tích chấm chuẩn không phải là tích vô hướng duy nhất. Để tổng quát hóa, ta xét ánh xạ hai ngôi $\Omega : V \times V \to \mathbb{R}$. Ánh xạ $\Omega$ được gọi là **song tuyến tính** (bilinear) nếu nó tuyến tính theo từng biến khi giữ cố định biến kia:

$$
\begin{aligned}
\Omega(\lambda x + \psi y,\, z) &= \lambda \Omega(x, z) + \psi \Omega(y, z) \\
\Omega(x,\, \lambda y + \psi z) &= \lambda \Omega(x, y) + \psi \Omega(x, z)
\end{aligned}
$$

**Định nghĩa 2.2 (Tích vô hướng — Inner Product)**: Một ánh xạ song tuyến tính $\Omega : V \times V \to \mathbb{R}$ được gọi là một **tích vô hướng** trên không gian vector thực $V$, ký hiệu $\langle x, y \rangle$, nếu thỏa mãn thêm hai tính chất:
1. **Tính đối xứng (Symmetry)**: $\langle x, y \rangle = \langle y, x \rangle$ với mọi $x, y \in V$.
2. **Tính xác định dương (Positive definiteness)**:
   $$
   \forall x \in V \setminus \{0\} : \langle x, x \rangle > 0, \qquad \text{và} \qquad \langle 0, 0 \rangle = 0
   $$

Cặp $(V, \langle \cdot, \cdot \rangle)$ được gọi là **không gian tích vô hướng** (inner product space). Khi dùng tích chấm tiêu chuẩn $\langle x, y \rangle = x^\top y$, ta gọi đó là **không gian vector Euclid** (Euclidean vector space).

**Ví dụ (Example 3.3 trong MML)**: Trên $V = \mathbb{R}^2$, định nghĩa $\langle x, y \rangle := x_1 y_1 - (x_1 y_2 + x_2 y_1) + 2 x_2 y_2$. Ta dễ thấy biểu thức này song tuyến tính và đối xứng. Hơn nữa với mọi $x \neq 0$:
$$
\langle x, x \rangle = x_1^2 - 2 x_1 x_2 + 2 x_2^2 = (x_1 - x_2)^2 + x_2^2 > 0
$$
vì hai bình phương chỉ đồng thời bằng $0$ khi $x_2 = 0$ và $x_1 = x_2 = 0$. Vậy đây là một tích vô hướng hợp lệ nhưng hoàn toàn khác tích chấm!

### 2.2.2. Ma trận Đối xứng Xác định Dương (SPD) và Định lý Biểu diễn

Xét không gian vector $n$-chiều $V$ có tích vô hướng $\langle \cdot, \cdot \rangle$ và cơ sở có thứ tự $B = (b_1, \ldots, b_n)$. Với mọi $x = \sum_{i=1}^{n} \hat{x}_i b_i$ và $y = \sum_{j=1}^{n} \hat{y}_j b_j$, nhờ tính song tuyến tính:

$$
\langle x, y \rangle = \left\langle \sum_{i=1}^{n} \hat{x}_i b_i,\; \sum_{j=1}^{n} \hat{y}_j b_j \right\rangle = \sum_{i=1}^{n} \sum_{j=1}^{n} \hat{x}_i \langle b_i, b_j \rangle \hat{y}_j = \hat{x}^\top A \hat{y}
$$

trong đó ma trận **Gram** $A \in \mathbb{R}^{n \times n}$ được xác định bởi $A_{ij} := \langle b_i, b_j \rangle$. Do tính đối xứng của tích vô hướng, $A_{ij} = A_{ji}$, tức $A$ là ma trận đối xứng. Do tính xác định dương của tích vô hướng, với mọi vector tọa độ $\hat{x} \neq 0$, ta có $\hat{x}^\top A \hat{x} = \langle x, x \rangle > 0$.

**Định nghĩa 2.3 (Ma trận Đối xứng Xác định Dương — SPD và Nửa Xác định Dương — PSD)**:
- Một ma trận đối xứng $A \in \mathbb{R}^{n \times n}$ ($A = A^\top$) được gọi là **đối xứng xác định dương** (Symmetric Positive Definite — **SPD**) nếu:
  $$
  \forall x \in \mathbb{R}^n \setminus \{0\} : \quad x^\top A x > 0
  $$
- Nếu bất đẳng thức là không nghiêm ngặt ($x^\top A x \ge 0$ với mọi $x \in \mathbb{R}^n$), ta gọi $A$ là **đối xứng nửa xác định dương** (Symmetric Positive Semidefinite — **PSD**).

**Định lý 2.4 (Tương ứng 1–1 giữa Tích vô hướng và Ma trận SPD — Theorem 3.5 trong MML)**: Trên không gian vector thực hữu hạn chiều $V$ với cơ sở có thứ tự $B$, ánh xạ $\langle \cdot, \cdot \rangle : V \times V \to \mathbb{R}$ là một tích vô hướng **khi và chỉ khi** tồn tại duy nhất một ma trận đối xứng xác định dương $A \in \mathbb{R}^{n \times n}$ sao cho:

$$
\langle x, y \rangle = \hat{x}^\top A \hat{y}
$$

**Ví dụ kiểm định SPD (Example 3.4 trong MML)**: Xét hai ma trận đối xứng:
$$
A_1 = \begin{bmatrix} 9 & 6 \\ 6 & 5 \end{bmatrix}, \qquad A_2 = \begin{bmatrix} 9 & 6 \\ 6 & 3 \end{bmatrix}
$$
- Với $A_1$: $x^\top A_1 x = 9x_1^2 + 12x_1x_2 + 5x_2^2 = (3x_1 + 2x_2)^2 + x_2^2 > 0$ với mọi $x \neq 0$. Vậy $A_1$ là **SPD**.
- Với $A_2$: $x^\top A_2 x = 9x_1^2 + 12x_1x_2 + 3x_2^2 = (3x_1 + 2x_2)^2 - x_2^2$. Chọn $x = [2, -3]^\top \neq 0$ cho $x^\top A_2 x = 0^2 - 9 = -9 < 0$. Vậy $A_2$ **không** phải SPD (nó là ma trận bất định — indefinite).

**Hai tính chất cơ bản của mọi ma trận SPD $A \in \mathbb{R}^{n \times n}$**:
1. **Hạch tầm thường và khả nghịch**: $\ker(A) = \{0\}$, vì nếu $Ax = 0$ với $x \neq 0$ thì $x^\top A x = 0$, trái với định nghĩa SPD. Do đó mọi ma trận SPD đều đầy hạng và khả nghịch!
2. **Mọi phần tử trên đường chéo chính đều dương**: $a_{ii} = e_i^\top A e_i > 0$ với mọi $i = 1, \ldots, n$.

*(Lưu ý thực tiễn trong thống kê & học máy)*: Nghịch đảo của ma trận hiệp phương sai $\Sigma^{-1}$ (ma trận độ chính xác — precision matrix) của một phân phối Gaussian không suy biến là một ma trận SPD. Tích vô hướng cảm sinh $\langle x, y \rangle_{\Sigma^{-1}} = x^\top \Sigma^{-1} y$ định nghĩa **khoảng cách Mahalanobis** $d_M(x, \mu) = \sqrt{(x - \mu)^\top \Sigma^{-1} (x - \mu)}$, tự động chuẩn hóa theo phương sai và khử tương quan giữa các đặc trưng.

---

## 2.3. Độ dài, Khoảng cách (Metric), Bất đẳng thức Cauchy–Schwarz và Góc

### 2.3.1. Chuẩn cảm sinh và Bất đẳng thức Cauchy–Schwarz

Mỗi tích vô hướng $\langle \cdot, \cdot \rangle$ tự nhiên sinh ra (induces) một chuẩn tương ứng định nghĩa **độ dài** của vector:

$$
\|x\| := \sqrt{\langle x, x \rangle}
$$

(Chú ý chiều ngược lại **không đúng**: không phải mọi chuẩn đều đến từ một tích vô hướng. Chẳng hạn chuẩn $L_1$ và $L_\infty$ không thỏa mãn đẳng thức hình bình hành $\|x+y\|^2 + \|x-y\|^2 = 2\|x\|^2 + 2\|y\|^2$, nên không tồn tại tích vô hướng nào cảm sinh ra chúng.)

Để chứng minh $\|x\| = \sqrt{\langle x, x \rangle}$ thỏa mãn bất đẳng thức tam giác và để định nghĩa góc giữa hai vector một cách hợp lệ, ta cần bất đẳng thức nổi tiếng nhất của hình học giải tích:

**Định lý 2.5 (Bất đẳng thức Cauchy–Schwarz)**: Trong mọi không gian tích vô hướng thực $(V, \langle \cdot, \cdot \rangle)$, với mọi $x, y \in V$:

$$
|\langle x, y \rangle| \le \|x\| \, \|y\|
$$

Dấu bằng xảy ra khi và chỉ khi $x$ và $y$ phụ thuộc tuyến tính (cùng phương).

**Chứng minh**: Nếu $y = 0$, cả hai vế đều bằng $0$ nên bất đẳng thức hiển nhiên đúng. Giả sử $y \neq 0$. Với mọi số thực $t \in \mathbb{R}$, do tính xác định dương của tích vô hướng:

$$
0 \le \langle x - t y,\, x - t y \rangle = \langle x, x \rangle - 2t \langle x, y \rangle + t^2 \langle y, y \rangle = \|x\|^2 - 2t \langle x, y \rangle + t^2 \|y\|^2
$$

Đây là một tam thức bậc hai theo biến $t$ với hệ số bậc hai $a = \|y\|^2 > 0$ và luôn không âm với mọi $t \in \mathbb{R}$. Do đó biệt thức thu gọn $\Delta'$ của nó phải không dương:

$$
\Delta' = \langle x, y \rangle^2 - \|x\|^2 \|y\|^2 \le 0 \quad \Longleftrightarrow \quad \langle x, y \rangle^2 \le \|x\|^2 \|y\|^2
$$

Lấy căn bậc hai hai vế cho $|\langle x, y \rangle| \le \|x\| \|y\|$. Dấu bằng xảy ra khi và chỉ khi $\Delta' = 0$, tức tồn tại $t^* = \frac{\langle x, y \rangle}{\|y\|^2}$ sao cho $\|x - t^* y\|^2 = 0 \iff x = t^* y$. $\blacksquare$

Từ Cauchy–Schwarz ta chứng minh ngay **bất đẳng thức tam giác** cho chuẩn cảm sinh:
$$
\|x + y\|^2 = \|x\|^2 + 2\langle x, y \rangle + \|y\|^2 \le \|x\|^2 + 2\|x\|\|y\| + \|y\|^2 = (\|x\| + \|y\|)^2
$$

### 2.3.2. Khoảng cách (Metric) và Góc giữa hai Vector

**Định nghĩa 2.6 (Khoảng cách và Metric)**: Trong không gian tích vô hướng $(V, \langle \cdot, \cdot \rangle)$, khoảng cách giữa $x$ và $y$ được định nghĩa là:

$$
d(x, y) := \|x - y\| = \sqrt{\langle x - y,\, x - y \rangle}
$$

Tổng quát hơn, bất kỳ hàm $d : V \times V \to \mathbb{R}$ nào thỏa mãn ba tiên đề sau đều gọi là một **metric**:
1. **Xác định dương**: $d(x, y) \ge 0$ và $d(x, y) = 0 \iff x = y$.
2. **Đối xứng**: $d(x, y) = d(y, x)$.
3. **Bất đẳng thức tam giác**: $d(x, z) \le d(x, y) + d(y, z)$.

**Định nghĩa Góc giữa hai vector**: Với hai vector khác không $x, y \in V \setminus \{0\}$, bất đẳng thức Cauchy–Schwarz đảm bảo rằng thương số $\frac{\langle x, y \rangle}{\|x\|\|y\|}$ luôn nằm trong đoạn $[-1, 1]$. Vì vậy tồn tại duy nhất một góc $\omega \in [0, \pi]$ thỏa mãn:

$$
\cos \omega = \frac{\langle x, y \rangle}{\|x\|\|y\|}
$$

Một tính chất thiết yếu của $\cos \omega$ là **tính bất biến đối với phép phóng đại dương**: với mọi $\alpha, \beta > 0$, góc giữa $\alpha x$ và $\beta y$ hoàn toàn bằng góc giữa $x$ và $y$. Khi dùng tích chấm Euclid, đại lượng $\cos \omega = \frac{x^\top y}{\|x\|_2 \|y\|_2}$ chính là **độ tương đồng cô-sin (Cosine Similarity)** trong truy xuất thông tin và biểu diễn ngữ nghĩa!

### 2.3.3. Tính Trực giao (Orthogonality)

**Định nghĩa 2.7 (Trực giao và Trực chuẩn)**:
- Hai vector $x, y \in V$ được gọi là **trực giao** (orthogonal), ký hiệu $x \perp y$, nếu $\langle x, y \rangle = 0$.
- Nếu thêm điều kiện cả hai là vector đơn vị ($\|x\| = \|y\| = 1$), ta gọi chúng là **trực chuẩn** (orthonormal).

Cần đặc biệt nhấn mạnh: **trực giao phụ thuộc vào tích vô hướng được chọn!** Xét hai vector $x = [1, 1]^\top$ và $y = [-1, 1]^\top$ trong $\mathbb{R}^2$. Với tích chấm Euclid ($A = I_2$), $x^\top y = -1 + 1 = 0$ nên $x \perp y$. Nhưng với tích vô hướng sinh bởi ma trận SPD $A = \begin{bmatrix} 2 & 0 \\ 0 & 1 \end{bmatrix}$, ta có $\langle x, y \rangle_A = x^\top A y = 2(1)(-1) + 1(1)(1) = -1 \neq 0$, nên chúng **không** trực giao đối với tích vô hướng này!

---

## 2.4. Ma trận Trực giao, Cơ sở Trực chuẩn và Bù Trực giao

### 2.4.1. Ma trận Trực giao (Orthogonal Matrix)

**Định nghĩa 2.8 (Ma trận trực giao)**: Một ma trận vuông $Q \in \mathbb{R}^{n \times n}$ được gọi là **ma trận trực giao** (orthogonal matrix) khi và chỉ khi các cột của nó lập thành một tập trực chuẩn theo tích chấm Euclid, tức:

$$
Q^\top Q = Q Q^\top = I_n \qquad \Longleftrightarrow \qquad Q^{-1} = Q^\top
$$

*(Chú ý thuật ngữ)*: Dù tên gọi là "ma trận trực giao", các cột (và các hàng) của $Q$ thực chất phải **trực chuẩn** (vuông góc đôi một và có độ dài bằng $1$). Ma trận trực giao là "báu vật" của tính toán số vì hai lý do cực lớn:
1. **Tính nghịch đảo miễn phí**: Thay vì giải hệ phương trình $O(n^3)$ để tìm $Q^{-1}$, ta chỉ cần chuyển vị $Q^\top$ trong $O(1)$ logic (hoặc $O(n^2)$ đọc bộ nhớ).
2. **Bảo toàn hình học tuyệt đối (Isometry)**: Phép biến đổi $x \mapsto Qx$ bảo toàn cả độ dài, khoảng cách lẫn góc giữa mọi vector:
   $$
   \begin{aligned}
   \|Qx\|_2^2 &= (Qx)^\top (Qx) = x^\top (Q^\top Q) x = x^\top I_n x = \|x\|_2^2 \\
   \cos \omega(Qx, Qy) &= \frac{(Qx)^\top (Qy)}{\|Qx\|_2 \|Qy\|_2} = \frac{x^\top Q^\top Q y}{\|x\|_2 \|y\|_2} = \frac{x^\top y}{\|x\|_2 \|y\|_2} = \cos \omega(x, y)
   \end{aligned}
   $$
   Nhờ bảo toàn chuẩn $L_2$, ma trận trực giao có số điều kiện (condition number) lý tưởng bằng $\kappa_2(Q) = 1$, không bao giờ khuếch đại sai số làm tròn dấu phẩy động hay gây bùng nổ/triệt tiêu gradient trong mạng nơ-ron sâu (khởi tạo trực giao — Orthogonal Initialization!).

### 2.4.2. Cơ sở Trực chuẩn (Orthonormal Basis — ONB)

**Định nghĩa 2.9 (Cơ sở trực chuẩn)**: Trong không gian tích vô hướng $n$-chiều $(V, \langle \cdot, \cdot \rangle)$, một cơ sở $(b_1, \ldots, b_n)$ được gọi là **cơ sở trực chuẩn** (ONB) nếu:

$$
\langle b_i, b_j \rangle = \delta_{ij} = \begin{cases} 1 & \text{nếu } i = j \\ 0 & \text{nếu } i \neq j \end{cases}
$$

Ưu điểm vượt trội của cơ sở trực chuẩn là tìm tọa độ của bất kỳ vector $x \in V$ nào trở nên tức thì mà **không cần giải hệ phương trình**: nếu $x = \sum_{j=1}^{n} \lambda_j b_j$, lấy tích vô hướng hai vế với $b_i$:

$$
\langle b_i, x \rangle = \sum_{j=1}^{n} \lambda_j \langle b_i, b_j \rangle = \sum_{j=1}^{n} \lambda_j \delta_{ij} = \lambda_i \implies x = \sum_{i=1}^{n} \langle b_i, x \rangle b_i
$$

Hơn nữa, bình phương độ dài của $x$ bằng tổng bình phương các tọa độ trực chuẩn (**Đẳng thức Parseval / Pythagoras tổng quát**): $\|x\|^2 = \sum_{i=1}^{n} \langle b_i, x \rangle^2$.

### 2.4.3. Bù Trực giao và Tích Vô hướng trên Không gian Hàm số

**Bù trực giao (Orthogonal Complement)**: Cho không gian con $U \subseteq V$ của không gian tích vô hướng $n$-chiều $V$. Tập hợp tất cả các vector trong $V$ vuông góc với mọi vector trong $U$ được gọi là **bù trực giao** của $U$:

$$
U^\perp := \{ v \in V \mid \forall u \in U : \langle v, u \rangle = 0 \}
$$

Ta có ba tính chất nền tảng:
1. $U^\perp$ là một không gian con của $V$ và $U \cap U^\perp = \{0\}$.
2. $\dim(U) + \dim(U^\perp) = \dim(V)$, và mọi vector $x \in V$ phân tích **duy nhất** thành tổng $x = u + u^\perp$ với $u \in U$ và $u^\perp \in U^\perp$ (ký hiệu $V = U \oplus U^\perp$).
3. Đối với ma trận $A \in \mathbb{R}^{m \times n}$ dưới tích chấm Euclid, bốn không gian con cơ bản ghép thành hai cặp bù trực giao hoàn hảo:
   $$
   \ker(A) = \text{Row}(A)^\perp \subseteq \mathbb{R}^n, \qquad \ker(A^\top) = \text{Col}(A)^\perp \subseteq \mathbb{R}^m
   $$
4. Một siêu phẳng $(n-1)$-chiều $U \subseteq \mathbb{R}^n$ có thể được mô tả gọn nhẹ bởi **duy nhất một vector pháp tuyến đơn vị** $w \in U^\perp$ ($\dim(U^\perp) = 1$) thay vì phải lưu trữ $n - 1$ vector cơ sở của $U$: $U = \{x \in \mathbb{R}^n : w^\top x = 0\}$.

**Tích vô hướng của hàm số (Inner Product of Functions — Mục 3.7 trong MML)**: Tích vô hướng không bị giới hạn ở các vector hữu hạn chiều! Với hai hàm liên tục $u, v : [a, b] \to \mathbb{R}$, phép tích phân:

$$
\langle u, v \rangle := \int_{a}^{b} u(x) v(x) \, dx
$$

thỏa mãn đầy đủ tiên đề song tuyến tính, đối xứng và xác định dương. Ví dụ (Example 3.9 trong MML): hai hàm $u(x) = \sin(x)$ và $v(x) = \cos(x)$ trực giao trên $[-\pi, \pi]$ vì $f(x) = \sin(x)\cos(x) = \frac{1}{2}\sin(2x)$ là hàm lẻ nên $\int_{-\pi}^{\pi} \sin(x)\cos(x)\,dx = 0$. Tổng quát hơn, họ $\{\frac{1}{\sqrt{2\pi}}, \frac{\cos(kx)}{\sqrt{\pi}}, \frac{\sin(kx)}{\sqrt{\pi}}\}_{k \ge 1}$ lập thành một hệ trực chuẩn trong $L^2([-\pi, \pi])$ — nền tảng toán học của **Phân tích Fourier** và xử lý tín hiệu số.

---

## 2.5. Phép Chiếu Trực giao và Quy trình Gram–Schmidt

Phép chiếu trực giao (orthogonal projection) là cơ chế hình học đằng sau hầu hết các thuật toán giảm chiều và xấp xỉ dữ liệu: hồi quy tuyến tính (Linear Regression), phân tích thành phần chính (PCA), và đồ họa máy tính 3D.

**Định nghĩa 2.10 (Phép chiếu — Projection)**: Cho không gian vector $V$ và không gian con $U \subseteq V$. Ánh xạ tuyến tính $\pi : V \to U$ được gọi là một **phép chiếu** lên $U$ nếu $\pi^2 = \pi$, tức $\pi(\pi(x)) = \pi(x)$ với mọi $x \in V$. Ở dạng ma trận, ma trận chiếu $P_\pi$ thỏa mãn tính **lũy đẳng** (idempotent):

$$
P_\pi^2 = P_\pi
$$

Một phép chiếu $\pi_U$ được gọi là **phép chiếu trực giao** (orthogonal projection) nếu vector sai số (residual) $x - \pi_U(x)$ vuông góc với toàn bộ không gian con $U$, tức $x - \pi_U(x) \in U^\perp$.

### 2.5.1. Phép Chiếu lên Không gian Con 1 Chiều (Đường thẳng)

Xét đường thẳng đi qua gốc tọa độ $U = \text{span}[b] \subseteq \mathbb{R}^n$ với vector chỉ phương $b \neq 0$, sử dụng tích chấm Euclid. Ta cần tìm hình chiếu $\pi_U(x) = \lambda b \in U$ sao cho $x - \pi_U(x) \perp b$:

1. **Tìm tọa độ $\lambda \in \mathbb{R}$**:
   $$
   \langle x - \lambda b,\, b \rangle = 0 \iff b^\top (x - \lambda b) = 0 \iff \lambda (b^\top b) = b^\top x \implies \lambda = \frac{b^\top x}{b^\top b} = \frac{b^\top x}{\|b\|_2^2}
   $$
2. **Tìm vector hình chiếu $\pi_U(x) \in \mathbb{R}^n$**:
   $$
   \pi_U(x) = \lambda b = \frac{b^\top x}{\|b\|_2^2} b = \frac{b b^\top}{\|b\|_2^2} x
   $$
3. **Ma trận chiếu $P_\pi \in \mathbb{R}^{n \times n}$**:
   $$
   P_\pi = \frac{b b^\top}{\|b\|_2^2} = \frac{b b^\top}{b^\top b}
   $$

Ta dễ dàng kiểm tra $P_\pi$ có hạng bằng $1$, đối xứng ($P_\pi^\top = P_\pi$) và lũy đẳng:
$$
P_\pi^2 = \frac{b b^\top}{b^\top b} \cdot \frac{b b^\top}{b^\top b} = \frac{b (b^\top b) b^\top}{(b^\top b)^2} = \frac{b b^\top}{b^\top b} = P_\pi
$$

### 2.5.2. Phép Chiếu lên Không gian Con Tổng quát $m$-Chiều

Xét không gian con $U \subseteq \mathbb{R}^n$ với $\dim(U) = m \ge 1$ và một cơ sở có thứ tự $(b_1, \ldots, b_m)$ của $U$. Xếp các vector cơ sở thành các cột của ma trận $B = [b_1 \mid \cdots \mid b_m] \in \mathbb{R}^{n \times m}$ (chú ý $\text{rank}(B) = m$).

Mọi vector hình chiếu $\pi_U(x) \in U$ đều viết được dưới dạng $\pi_U(x) = \sum_{i=1}^{m} \lambda_i b_i = B \lambda$ với vector tọa độ $\lambda \in \mathbb{R}^m$.

1. **Điều kiện trực giao và Phương trình Chuẩn (Normal Equations)**:
   Vector phần dư $x - \pi_U(x) = x - B\lambda$ phải trực giao với mọi vector cơ sở $b_1, \ldots, b_m$ của $U$:
   $$
   \begin{cases}
   b_1^\top (x - B\lambda) = 0 \\
   \quad \vdots \\
   b_m^\top (x - B\lambda) = 0
   \end{cases}
   \Longleftrightarrow \quad B^\top (x - B\lambda) = 0 \quad \Longleftrightarrow \quad B^\top B \lambda = B^\top x
   $$
   Phương trình $B^\top B \lambda = B^\top x$ được gọi là **phương trình chuẩn** (normal equations). Vì các cột của $B$ độc lập tuyến tính ($\ker(B) = \{0\}$), ma trận $B^\top B \in \mathbb{R}^{m \times m}$ là ma trận **SPD**: với mọi $z \neq 0$, $z^\top (B^\top B) z = \|Bz\|_2^2 > 0$. Do đó $B^\top B$ luôn khả nghịch! Giải ra tọa độ duy nhất:
   $$
   \lambda = (B^\top B)^{-1} B^\top x
   $$
   Ma trận $B^+ := (B^\top B)^{-1} B^\top \in \mathbb{R}^{m \times n}$ chính là **giả nghịch đảo trái Moore–Penrose** (left pseudoinverse) của ma trận đầy hạng cột $B$.

2. **Vector hình chiếu $\pi_U(x)$ và Ma trận chiếu $P_\pi$**:
   $$
   \pi_U(x) = B\lambda = B(B^\top B)^{-1} B^\top x, \qquad P_\pi = B(B^\top B)^{-1} B^\top \in \mathbb{R}^{n \times n}
   $$

**Chứng minh tính tối ưu khoảng cách (Best Approximation Theorem)**: Tại sao hình chiếu trực giao $\pi_U(x)$ lại là điểm trong $U$ **gần $x$ nhất** theo chuẩn Euclidean? Lấy bất kỳ vector $u \in U$. Ta tách $x - u = (x - \pi_U(x)) + (\pi_U(x) - u)$. Vì $x - \pi_U(x) \in U^\perp$ và $\pi_U(x) - u \in U$, hai thành phần này vuông góc nhau. Áp dụng định lý Pythagoras:
$$
\|x - u\|_2^2 = \|x - \pi_U(x)\|_2^2 + \|\pi_U(x) - u\|_2^2 \ge \|x - \pi_U(x)\|_2^2
$$
Dấu bằng xảy ra khi và chỉ khi $u = \pi_U(x)$. $\blacksquare$

**Trường hợp đặc biệt cực đẹp khi $(b_1, \ldots, b_m)$ là cơ sở trực chuẩn**: Khi đó $B^\top B = I_m$, nên phép nghịch đảo biến mất hoàn toàn:
$$
\lambda = B^\top x, \qquad \pi_U(x) = B B^\top x = \sum_{i=1}^{m} (b_i^\top x) b_i, \qquad P_\pi = B B^\top
$$

**Ví dụ giải tay đầy đủ (Example 3.11 trong MML)**: Chiếu vector $x = [6, 0, 0]^\top \in \mathbb{R}^3$ lên không gian con 2 chiều $U = \text{span}\{b_1, b_2\}$ với $b_1 = [1, 1, 1]^\top$ và $b_2 = [0, 1, 2]^\top$.
- Lập ma trận $B = \begin{bmatrix} 1 & 0 \\ 1 & 1 \\ 1 & 2 \end{bmatrix}$. Tính $B^\top B$ và $B^\top x$:
  $$
  B^\top B = \begin{bmatrix} 1 & 1 & 1 \\ 0 & 1 & 2 \end{bmatrix} \begin{bmatrix} 1 & 0 \\ 1 & 1 \\ 1 & 2 \end{bmatrix} = \begin{bmatrix} 3 & 3 \\ 3 & 5 \end{bmatrix}, \qquad B^\top x = \begin{bmatrix} 6 \\ 0 \end{bmatrix}
  $$
- Giải hệ $B^\top B \lambda = B^\top x$: $\det(B^\top B) = 15 - 9 = 6$, nên:
  $$
  \lambda = \frac{1}{6} \begin{bmatrix} 5 & -3 \\ -3 & 3 \end{bmatrix} \begin{bmatrix} 6 \\ 0 \end{bmatrix} = \begin{bmatrix} 5 \\ -3 \end{bmatrix}
  $$
- Suy ra hình chiếu $\pi_U(x) = B\lambda = 5 \begin{bmatrix} 1 \\ 1 \\ 1 \end{bmatrix} - 3 \begin{bmatrix} 0 \\ 1 \\ 2 \end{bmatrix} = \begin{bmatrix} 5 \\ 2 \\ -1 \end{bmatrix}$.
- Kiểm tra phần dư $e = x - \pi_U(x) = [1, -2, 1]^\top$: ta có $b_1^\top e = 1 - 2 + 1 = 0$ và $b_2^\top e = 0 - 2 + 2 = 0$, hoàn toàn trực giao với $U$! Sai số bình phương nhỏ nhất là $\|e\|_2^2 = 1 + 4 + 1 = 6$.

:::concept Giải nghĩa Kỹ thuật: Phương trình Chuẩn (Normal Equations) chính là Hồi quy Tuyến tính Bình phương Tối thiểu
Khi ta huấn luyện một mô hình hồi quy tuyến tính dự đoán vector nhãn $y \in \mathbb{R}^N$ từ ma trận đặc trưng $X \in \mathbb{R}^{N \times D}$ ($N \gg D$, tức hệ phương trình $X\theta = y$ dư ràng buộc và vô nghiệm chính xác), mục tiêu tối thiểu hóa sai số bình phương $\min_\theta \|y - X\theta\|_2^2$ về bản chất **hoàn toàn đồng nhất** với việc tìm hình chiếu trực giao của $y$ lên không gian cột $\text{Col}(X) \subseteq \mathbb{R}^N$!
- Vector dự đoán tối ưu $\hat{y} = X\hat{\theta} = \pi_{\text{Col}(X)}(y)$ chính là hình chiếu trực giao của $y$ xuống $\text{Col}(X)$.
- Vector phần dư $r = y - \hat{y}$ vuông góc với mọi cột đặc trưng của $X$: $X^\top (y - X\hat{\theta}) = 0 \iff X^\top X \hat{\theta} = X^\top y$.
- Nếu thêm "nhiễu ổn định" (jitter) $\epsilon I$ vào $X^\top X$ thành $(X^\top X + \epsilon I)^{-1} X^\top y$ để đảm bảo khả nghịch số học khi các cột của $X$ gần phụ thuộc tuyến tính, ta thu được chính xác nghiệm **Hồi quy Ridge ($L_2$ Regularization)**!
:::

### 2.5.3. Quy trình Trực giao hóa Gram–Schmidt

Vì làm việc với cơ sở trực chuẩn giúp loại bỏ phép nghịch đảo $(B^\top B)^{-1}$, ta cần một thuật toán xây dựng cơ sở trực chuẩn $(q_1, \ldots, q_n)$ từ bất kỳ cơ sở tùy ý $(b_1, \ldots, b_n)$ nào của không gian con $U$. Đó chính là **quy trình Gram–Schmidt**.

Ý tưởng cốt lõi: xây dựng lần lượt từng vector trực giao $u_k$ bằng cách lấy vector gốc $b_k$ **trừ đi hình chiếu trực giao của nó lên không gian con đã tạo bởi các vector trực giao trước đó** $U_{k-1} = \text{span}[u_1, \ldots, u_{k-1}]$:

$$
\begin{aligned}
u_1 &:= b_1 \\
u_k &:= b_k - \pi_{\text{span}[u_1, \ldots, u_{k-1}]}(b_k) = b_k - \sum_{j=1}^{k-1} \frac{\langle u_j, b_k \rangle}{\|u_j\|^2} u_j, \qquad k = 2, \ldots, n
\end{aligned}
$$

Cuối cùng chuẩn hóa độ dài từng vector về $1$:
$$
q_k := \frac{u_k}{\|u_k\|}, \qquad k = 1, \ldots, n
$$

**Chứng minh tính trực giao bằng quy nạp**: Giả sử $u_1, \ldots, u_{k-1}$ đã trực giao đôi một và khác $0$. Với mọi chỉ số $i \in \{1, \ldots, k-1\}$, lấy tích vô hướng của $u_k$ với $u_i$:
$$
\langle u_i, u_k \rangle = \langle u_i, b_k \rangle - \sum_{j=1}^{k-1} \frac{\langle u_j, b_k \rangle}{\|u_j\|^2} \langle u_i, u_j \rangle = \langle u_i, b_k \rangle - \frac{\langle u_i, b_k \rangle}{\|u_i\|^2} \|u_i\|^2 = 0
$$
Hơn nữa $u_k \neq 0$ vì nếu $u_k = 0$ thì $b_k \in \text{span}[u_1, \ldots, u_{k-1}] = \text{span}[b_1, \ldots, b_{k-1}]$, mâu thuẫn với giả thiết $(b_1, \ldots, b_n)$ độc lập tuyến tính. Bằng quy nạp, $(q_1, \ldots, q_n)$ là một cơ sở trực chuẩn của $\text{span}[b_1, \ldots, b_n]$. $\blacksquare$

Lưu ý rằng viết ở dạng ma trận, quá trình Gram–Schmidt chính là **phân rã QR**: $B = Q R$, trong đó $Q = [q_1 \mid \cdots \mid q_m]$ có các cột trực chuẩn và $R \in \mathbb{R}^{m \times m}$ là ma trận tam giác trên khả nghịch!

**Ví dụ giải tay (Example 3.12 trong MML)**: Trực giao hóa hai vector $b_1 = \begin{bmatrix} 2 \\ 0 \end{bmatrix}$ và $b_2 = \begin{bmatrix} 1 \\ 1 \end{bmatrix}$ trong $\mathbb{R}^2$:
1. $u_1 = b_1 = [2, 0]^\top \implies q_1 = \frac{u_1}{\|u_1\|_2} = [1, 0]^\top$.
2. $u_2 = b_2 - \frac{u_1^\top b_2}{\|u_1\|_2^2} u_1 = \begin{bmatrix} 1 \\ 1 \end{bmatrix} - \frac{2}{4} \begin{bmatrix} 2 \\ 0 \end{bmatrix} = \begin{bmatrix} 0 \\ 1 \end{bmatrix} \implies q_2 = [0, 1]^\top$.

:::concept Giải nghĩa Kỹ thuật: Classical vs. Modified Gram–Schmidt — Cạm bẫy Mất Trực giao trong Dấu phẩy động
Trong toán học lý tưởng (số thực chính xác tuyệt đối), công thức Gram–Schmidt cổ điển (CGS — Classical Gram–Schmidt) và Gram–Schmidt cải tiến (MGS — Modified Gram–Schmidt) hoàn toàn tương đương. Nhưng trên máy tính dùng dấu phẩy động IEEE-754 (FP32/FP64), khi các vector đầu vào $b_k$ gần song song nhau (ma trận $B$ có số điều kiện lớn), **CGS bị mất tính trực giao nghiêm trọng** do hiện tượng triệt tiêu chữ số có nghĩa (catastrophic cancellation).

Khác biệt chỉ nằm ở một thay đổi nhỏ trong vòng lặp:
- **CGS**: Tính tất cả các hệ số chiếu đối với $b_k$ gốc trước rồi trừ đồng loạt: $u_k = b_k - \sum_{j=1}^{k-1} (q_j^\top b_k) q_j$.
- **MGS**: Cập nhật liên tiếp biến tạm $v \leftarrow b_k$: với từng $j = 1, \ldots, k-1$, thực hiện tuần tự $v \leftarrow v - (q_j^\top v) q_j$.

Nhờ liên tục loại bỏ thành phần sai số làm tròn tích tụ ngay trên biến $v$ đã cập nhật, sai số mất trực giao $\|Q^\top Q - I\|_2$ của MGS giảm từ $O(\varepsilon_{\text{mach}} \kappa(B)^2)$ xuống $O(\varepsilon_{\text{mach}} \kappa(B))$. Trong các thư viện lõi như LAPACK/SciPy (`qr`), người ta thậm chí dùng **phép phản xạ Householder** hoặc **phép quay Givens** để đạt độ ổn định trực giao tới tận giới hạn máy $O(\varepsilon_{\text{mach}})$!
:::

### 2.5.4. Phép Chiếu lên Không gian Con Affine

Xét không gian con affine $L = x_0 + U$ với điểm tựa $x_0$ và không gian phương $U = \text{span}[b_1, \ldots, b_m]$. Để tìm hình chiếu trực giao $\pi_L(x) \in L$ gần $x$ nhất, ta chỉ cần dịch chuyển hệ tọa độ về gốc tại $x_0$, chiếu vector dịch $x - x_0$ xuống không gian con tuyến tính $U$, rồi tịnh tiến ngược lại thêm $x_0$:

$$
\pi_L(x) = x_0 + \pi_U(x - x_0) = x_0 + B(B^\top B)^{-1} B^\top (x - x_0)
$$

Khoảng cách từ điểm $x$ tới không gian con affine $L$ chính là $d(x, L) = \|x - \pi_L(x)\| = \|(x - x_0) - \pi_U(x - x_0)\|$. Khi $L = \{z \in \mathbb{R}^n : w^\top z + b = 0\}$ là siêu phẳng của bộ phân loại SVM, khoảng cách này rút gọn đúng về công thức nổi tiếng $d(x, L) = \frac{|w^\top x + b|}{\|w\|_2}$.

---

## 2.6. Phép Quay (Rotations) trong $\mathbb{R}^2$, $\mathbb{R}^3$ và Phép Quay Givens

### 2.6.1. Phép Quay trong $\mathbb{R}^2$

Một **phép quay** (rotation) là một tự đồng cấu tuyến tính $\Phi : \mathbb{R}^n \to \mathbb{R}^n$ bảo toàn độ dài, góc và **định hướng** (orientation) của không gian. Về mặt đại số, ma trận biểu diễn $R \in \mathbb{R}^{n \times n}$ của phép quay là một ma trận trực giao có định thức bằng $+1$ (nếu $\det(R) = -1$ thì đó là phép phản xạ — reflection, làm đảo ngược định hướng). Tập các ma trận quay tạo thành **nhóm trực giao đặc biệt** (Special Orthogonal Group):

$$
SO(n) := \{ R \in \mathbb{R}^{n \times n} \mid R^\top R = I_n,\; \det(R) = +1 \}
$$

Trong $\mathbb{R}^2$, xét phép quay ngược chiều kim đồng hồ quanh gốc tọa độ một góc $\theta \in \mathbb{R}$. Ảnh của hai vector cơ sở chính tắc là:

$$
\Phi(e_1) = \begin{bmatrix} \cos\theta \\ \sin\theta \end{bmatrix}, \qquad \Phi(e_2) = \begin{bmatrix} -\sin\theta \\ \cos\theta \end{bmatrix}
$$

Do đó ma trận quay 2D là:

$$
R(\theta) = \begin{bmatrix} \cos\theta & -\sin\theta \\ \sin\theta & \cos\theta \end{bmatrix}
$$

Kiểm chứng trực tiếp các tính chất vàng của $R(\theta)$:
1. $R(\theta)^\top R(\theta) = \begin{bmatrix} \cos^2\theta + \sin^2\theta & 0 \\ 0 & \sin^2\theta + \cos^2\theta \end{bmatrix} = I_2$, và $\det(R(\theta)) = \cos^2\theta + \sin^2\theta = +1$.
2. **Nghịch đảo là quay góc âm**: $R(\theta)^{-1} = R(\theta)^\top = R(-\theta)$.
3. **Tính cộng góc (Homomorphism của nhóm quay 2D)**:
   $$
   R(\theta_1) R(\theta_2) = \begin{bmatrix} \cos\theta_1 \cos\theta_2 - \sin\theta_1 \sin\theta_2 & -(\cos\theta_1 \sin\theta_2 + \sin\theta_1 \cos\theta_2) \\ \sin\theta_1 \cos\theta_2 + \cos\theta_1 \sin\theta_2 & \cos\theta_1 \cos\theta_2 - \sin\theta_1 \sin\theta_2 \end{bmatrix} = R(\theta_1 + \theta_2)
   $$
   Từ đây suy ra ngay $R(\theta_1)^\top R(\theta_2) = R(-\theta_1) R(\theta_2) = R(\theta_2 - \theta_1)$ — **chính là đẳng thức nền tảng tạo ra Rotary Position Embedding (RoPE) trong các mô hình LLM hiện đại!**

### 2.6.2. Phép Quay trong $\mathbb{R}^3$ và Tính Không Giao hoán

Trong $\mathbb{R}^3$, ta quay ngược chiều kim đồng hồ (nhìn từ đầu mút trục tọa độ hướng về gốc) quanh từng trục cơ sở $e_1, e_2, e_3$ bằng ba ma trận quay phẳng cơ bản:

$$
R_1(\theta) = \begin{bmatrix} 1 & 0 & 0 \\ 0 & \cos\theta & -\sin\theta \\ 0 & \sin\theta & \cos\theta \end{bmatrix}, \quad
R_2(\theta) = \begin{bmatrix} \cos\theta & 0 & \sin\theta \\ 0 & 1 & 0 \\ -\sin\theta & 0 & \cos\theta \end{bmatrix}, \quad
R_3(\theta) = \begin{bmatrix} \cos\theta & -\sin\theta & 0 \\ \sin\theta & \cos\theta & 0 \\ 0 & 0 & 1 \end{bmatrix}
$$

(Chú ý dấu của $\sin\theta$ trong $R_2(\theta)$ đảo lại so với $R_1, R_3$ để tuân theo quy tắc bàn tay phải trên mặt phẳng $(e_3, e_1)$: quay $e_3$ hướng về $e_1$.)

**Sự khác biệt căn bản giữa 2D và 3D+**: Phép quay quanh gốc trong $\mathbb{R}^2$ có **tính giao hoán** ($R(\phi) R(\theta) = R(\theta) R(\phi)$, nên $SO(2)$ là nhóm Abel). Trái lại, trong $\mathbb{R}^n$ với $n \ge 3$, các phép quay **không giao hoán**: $R_1(\frac{\pi}{2}) R_2(\frac{\pi}{2}) \neq R_2(\frac{\pi}{2}) R_1(\frac{\pi}{2})$. Bạn có thể tự kiểm nghiệm bằng cách cầm một cuốn sách: xoay $90^\circ$ quanh trục $x$ rồi $90^\circ$ quanh trục $y$ cho ra tư thế hoàn toàn khác với làm ngược lại!

### 2.6.3. Phép Quay Givens trong $\mathbb{R}^n$

Để mở rộng phép quay lên không gian $n$-chiều bất kỳ, ta cố định $n - 2$ trục tọa độ và chỉ thực hiện phép quay phẳng trong mặt phẳng 2 chiều tạo bởi cặp trục $(e_i, e_j)$ ($1 \le i < j \le n$).

**Định nghĩa 2.11 (Phép quay Givens — Givens Rotation, Definition 3.11 trong MML)**: Ma trận quay Givens $R_{ij}(\theta) \in \mathbb{R}^{n \times n}$ là ma trận đơn vị $I_n$ được thay đổi đúng $4$ phần tử tại giao điểm của hàng/cột $i$ và $j$:

$$
\begin{aligned}
r_{ii} &= \cos\theta, & r_{ij} &= -\sin\theta \\
r_{ji} &= \sin\theta, & r_{jj} &= \cos\theta
\end{aligned}
$$

Ma trận $R_{ij}(\theta)$ thuộc $SO(n)$, chỉ tác động lên hai hàng $i$ và $j$ khi nhân trái $R_{ij}(\theta) A$ với chi phí chỉ $O(n)$ phép tính. Trong đại số tuyến tính số (Numerical Linear Algebra), chuỗi các phép quay Givens được dùng để khử chọn lọc từng phần tử dưới đường chéo của ma trận về $0$ (tính phân rã QR cho ma trận thưa hoặc ma trận Hessenberg) mà vẫn giữ độ ổn định số học tuyệt đối.

---

## 2.7. Thực hành kiểm chứng bằng Python (NumPy)

Đoạn mã dưới đây minh họa trực tiếp: (1) phép chiếu trực giao lên không gian con (Example 3.11), (2) so sánh sai số trực giao giữa CGS và MGS trên ma trận điều kiện xấu, và (3) cài đặt **RoPE (Rotary Position Embedding)** bằng ma trận quay trực giao khối $2 \times 2$ và chứng minh tính bất biến vị trí tương đối $(R_m q)^\top (R_n k) = q^\top R_{n-m} k$.

```python
import numpy as np

# 1. Phép chiếu trực giao lên không gian con 2D (Example 3.11 trong MML)
B = np.array([[1.0, 0.0],
              [1.0, 1.0],
              [1.0, 2.0]])
x = np.array([6.0, 0.0, 0.0])

lam = np.linalg.solve(B.T @ B, B.T @ x)      # Giải phương trình chuẩn B^T B lambda = B^T x
proj_x = B @ lam
residual = x - proj_x
print("Tọa độ lambda:", lam)
print("Hình chiếu pi_U(x):", proj_x)
print("Kiểm tra trực giao B^T (x - pi_U(x)) ≈ 0:", B.T @ residual)

# 2. So sánh ổn định số: Classical Gram-Schmidt vs Modified Gram-Schmidt
def cgs(A):
    m, n = A.shape
    Q = np.zeros((m, n))
    for k in range(n):
        v = A[:, k].copy()
        for j in range(k):
            v -= np.dot(Q[:, j], A[:, k]) * Q[:, j]
        Q[:, k] = v / np.linalg.norm(v)
    return Q

def mgs(A):
    m, n = A.shape
    Q = np.zeros((m, n))
    for k in range(n):
        v = A[:, k].copy()
        for j in range(k):
            v -= np.dot(Q[:, j], v) * Q[:, j]  # Dùng v đã cập nhật!
        Q[:, k] = v / np.linalg.norm(v)
    return Q

# Tạo ma trận Läuchli điều kiện xấu (eps = 1e-7)
eps = 1e-7
A_ill = np.array([[1.0, 1.0, 1.0],
                  [eps, 0.0, 0.0],
                  [0.0, eps, 0.0],
                  [0.0, 0.0, eps]])
Q_cgs = cgs(A_ill)
Q_mgs = mgs(A_ill)
print(f"Sai số mất trực giao ||Q^T Q - I|| (CGS): {np.linalg.norm(Q_cgs.T @ Q_cgs - np.eye(3)):.2e}")
print(f"Sai số mất trực giao ||Q^T Q - I|| (MGS): {np.linalg.norm(Q_mgs.T @ Q_mgs - np.eye(3)):.2e}")

# 3. Cài đặt RoPE (Rotary Position Embedding) bằng ma trận quay khối 2x2 trực giao
def rope_matrix(pos, d, base=10000.0):
    """Tạo ma trận quay trực giao khối chéo R_{Theta, pos} cỡ d x d (d chẵn)."""
    assert d % 2 == 0
    R = np.zeros((d, d))
    for i in range(d // 2):
        theta_i = base ** (-2.0 * i / d)
        angle = pos * theta_i
        c, s = np.cos(angle), np.sin(angle)
        R[2*i:2*i+2, 2*i:2*i+2] = [[c, -s], [s, c]]
    return R

rng = np.random.default_rng(42)
d = 8
q = rng.standard_normal(d)
k = rng.standard_normal(d)
m, n = 15, 22  # Vị trí token m và n (vị trí tương đối n - m = 7)

R_m = rope_matrix(m, d)
R_n = rope_matrix(n, d)
R_rel = rope_matrix(n - m, d)

# Kiểm chứng tính trực giao R_m^T R_m = I và đẳng thức vị trí tương đối!
assert np.allclose(R_m.T @ R_m, np.eye(d))
dot_rotated = (R_m @ q) @ (R_n @ k)
dot_relative = q @ (R_rel @ k)
assert np.allclose(dot_rotated, dot_relative)
print(f"RoPE verified: (R_m q)^T (R_n k) = {dot_rotated:.6f} == q^T R_(n-m) k = {dot_relative:.6f}")
```

---

:::modern2026 Hình học Giải tích trong AI 2026: Cosine Similarity trong Vector DB/RAG & RoPE (Rotary Position Embedding) | status=valid
Các khái niệm cổ điển nhất của Chương 2 — chuẩn vector, tích vô hướng, góc cô-sin và phép quay trực giao — đang là "động cơ toán học" của hai trụ cột AI sản xuất lớn nhất năm 2026:

1. **Cosine Similarity & Chuẩn hóa $L_2$ trong Cơ sở dữ liệu Vector (Vector Databases) và RAG**:
   Trong các hệ thống Retrieval-Augmented Generation (RAG) sử dụng Qdrant, Milvus, pgvector hay FAISS, mỗi đoạn văn bản hoặc ảnh được mã hóa thành một vector nhúng $e \in \mathbb{R}^d$ ($d \in [768, 4096]$). Độ tương đồng ngữ nghĩa được đo bằng **Cosine Similarity** $\cos(q, k) = \frac{q^\top k}{\|q\|_2 \|k\|_2}$.
   Nếu ta chuẩn hóa trước toàn bộ vector trong chỉ mục lên **siêu cầu đơn vị** ($\hat{q} = q / \|q\|_2$, $\hat{k} = k / \|k\|_2$), thì ta thu được liên hệ đại số tuyệt đẹp giữa ba thước đo:
   $$
   \|\hat{q} - \hat{k}\|_2^2 = \|\hat{q}\|_2^2 + \|\hat{k}\|_2^2 - 2 \hat{q}^\top \hat{k} = 2\bigl(1 - \cos(q, k)\bigr)
   $$
   Nhờ đó, bài toán tìm láng giềng gần nhất theo Cosine Similarity hoặc khoảng cách Euclidean rút gọn hoàn toàn về **Maximum Inner Product Search (MIPS)** — chỉ cần tính tích chấm thuần túy $\hat{q}^\top \hat{k}$ bằng tập lệnh SIMD AVX-512 / Tensor Cores trên đồ thị HNSW!

2. **RoPE (Rotary Position Embedding) — Chính là Ma trận Quay Khối $2 \times 2$ Trực giao $R \in SO(d)$**:
   Gần như toàn bộ các kiến trúc LLM hàng đầu hiện nay (Llama 3/4, Qwen 2.5/3, DeepSeek-V3/R1, Gemma 2/3, Mistral) đều bỏ mã hóa vị trí cộng tính kiểu Transformer 2017 để chuyển sang **RoPE** (Su et al., 2021). Bản chất toán học của RoPE nằm trọn vẹn trong Mục 2.6 của chương này!
   Với một vector Query $q \in \mathbb{R}^d$ tại vị trí token $m$ và vector Key $k \in \mathbb{R}^d$ tại vị trí token $n$ ($d$ chẵn), RoPE ghép từng cặp tọa độ thành $d/2$ mặt phẳng 2D độc lập và xoay mỗi cặp $(2i, 2i+1)$ một góc $m\theta_i$ (với tần số $\theta_i = b^{-2i/d}$, thường $b = 10{,}000$ hoặc $500{,}000$ cho cửa sổ ngữ cảnh dài) bằng **ma trận quay trực giao khối chéo**:
   $$
   R_{\Theta, m}^d = \begin{bmatrix}
   R(m\theta_0) & 0 & \cdots & 0 \\
   0 & R(m\theta_1) & \cdots & 0 \\
   \vdots & \vdots & \ddots & \vdots \\
   0 & 0 & \cdots & R(m\theta_{d/2 - 1})
   \end{bmatrix} \in SO(d), \qquad R(\phi) = \begin{bmatrix} \cos\phi & -\sin\phi \\ \sin\phi & \cos\phi \end{bmatrix}
   $$
   Nhờ hai tính chất hình học của ma trận quay 2D ở Mục 2.6.1 ($R(\alpha)^\top = R(-\alpha)$ và $R(\alpha)R(\beta) = R(\alpha + \beta)$), điểm chú ý (attention score) giữa token $m$ và token $n$ tự động **chỉ phụ thuộc vào khoảng cách tương đối $n - m$**:
   $$
   \langle R_{\Theta, m}^d q,\; R_{\Theta, n}^d k \rangle = (R_{\Theta, m}^d q)^\top (R_{\Theta, n}^d k) = q^\top (R_{\Theta, m}^d)^\top R_{\Theta, n}^d k = q^\top R_{\Theta, n - m}^d k
   $$
   Hơn nữa, vì $R_{\Theta, m}^d$ là ma trận trực giao, nó **bảo toàn chính xác chuẩn $L_2$** của $q$ và $k$ ($\|R_{\Theta, m}^d q\|_2 = \|q\|_2$), tránh làm biến dạng phân bố độ lớn của vector kích hoạt khi suy luận trên chuỗi dài tới hàng trăm nghìn hoặc hàng triệu token (kết hợp cùng các kỹ thuật giãn tần số quay YaRN / NTK-aware scaling)!
:::

---

## Tóm tắt Chương 2

1. **Chuẩn Vector**: Ba chuẩn trọng tâm $L_1$, $L_2$, $L_\infty$ xác định các hình học quả cầu đơn vị khác nhau; $L_1$ thúc đẩy nghiệm thưa còn $L_2$ cảm sinh từ tích chấm Euclid.
2. **Tích Vô hướng & Ma trận SPD**: Mọi tích vô hướng trên $\mathbb{R}^n$ đều có dạng $\langle x, y \rangle = x^\top A y$ với $A$ đối xứng xác định dương ($x^\top A x > 0\; \forall x \neq 0$). Bất đẳng thức Cauchy–Schwarz $|\langle x, y \rangle| \le \|x\|\|y\|$ cho phép định nghĩa góc $\cos\omega = \frac{\langle x, y \rangle}{\|x\|\|y\|}$ và tính trực giao $\langle x, y \rangle = 0$.
3. **Trực chuẩn & Phép Chiếu**: Ma trận trực giao $Q^\top Q = I$ bảo toàn độ dài và góc. Phép chiếu trực giao xuống $U = \text{span}(B)$ giải phương trình chuẩn $B^\top B \lambda = B^\top x$, cho hình chiếu tối ưu $\pi_U(x) = B(B^\top B)^{-1} B^\top x$ (rút gọn thành $BB^\top x$ khi $B$ có các cột trực chuẩn). Quy trình **Gram–Schmidt** (ưu tiên bản Modified trên dấu phẩy động) chuyển mọi cơ sở thành cơ sở trực chuẩn.
4. **Phép Quay**: Các ma trận quay thuộc nhóm $SO(n)$ ($R^\top R = I, \det(R) = +1$). Phép quay 2D giao hoán và cộng góc $R(\alpha)^\top R(\beta) = R(\beta - \alpha)$ — nền tảng toán học trực tiếp của RoPE; phép quay 3D+ không giao hoán và tổng quát hóa lên $\mathbb{R}^n$ qua phép quay Givens $R_{ij}(\theta)$.
