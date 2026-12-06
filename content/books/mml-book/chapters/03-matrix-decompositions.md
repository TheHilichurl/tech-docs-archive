# Chương 3: Phân rã Ma trận — Định thức, Trị riêng, Cholesky & Phân tích Giá trị Kỳ dị (SVD)

Trong hai chương trước, ta đã xem ma trận như công cụ biểu diễn hệ phương trình tuyến tính, ánh xạ tuyến tính và các phép biến đổi hình học như chiếu và quay. Nhưng một ma trận kích thước $10{,}000 \times 10{,}000$ chứa $10^8$ con số tự thân rất khó hiểu và tốn kém để tính toán trực tiếp. **Phân rã ma trận** (Matrix Decompositions) giải quyết bài toán này tương tự như cách phân tích một số tự nhiên thành thừa số nguyên tố ($21 = 3 \times 7$): ta tách một ma trận phức tạp thành tích của các ma trận có cấu trúc cực kỳ đơn giản (tam giác, đường chéo, trực giao) để bóc trần cấu trúc nội tại của phép biến đổi. Chương này trình bày đầy đủ Chương 4 trong *Mathematics for Machine Learning* (Deisenroth, Faisal, Ong): từ **định thức**, **vết**, **trị riêng–vector riêng**, **Định lý Phổ**, **phân rã Cholesky**, **chéo hóa ma trận**, cho đến "vương miện" của đại số tuyến tính ứng dụng — **Phân tích Giá trị Kỳ dị (SVD)**, **Định lý Eckart–Young** và **giả nghịch đảo Moore–Penrose**.

---

## 3.1. Định thức ($\det$) và Vết ($\text{tr}$) của Ma trận

### 3.1.1. Định thức và Ý nghĩa Hình học về Thể tích

**Định thức** (determinant) là một hàm chỉ xác định cho **ma trận vuông** $A \in \mathbb{R}^{n \times n}$, ánh xạ $A$ vào một số thực $\det(A) \in \mathbb{R}$ (đôi khi ký hiệu $|A|$).

- Với $n = 1$: $\det([a_{11}]) = a_{11}$.
- Với $n = 2$: $\det\begin{bmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{bmatrix} = a_{11} a_{22} - a_{12} a_{21}$.
- Với $n = 3$ (quy tắc Sarrus):
  $$
  \det\begin{bmatrix} a_{11} & a_{12} & a_{13} \\ a_{21} & a_{22} & a_{23} \\ a_{31} & a_{32} & a_{33} \end{bmatrix}
  = a_{11}a_{22}a_{33} + a_{12}a_{23}a_{31} + a_{13}a_{21}a_{32} - a_{13}a_{22}a_{31} - a_{12}a_{21}a_{33} - a_{11}a_{23}a_{32}
  $$

**Định lý 3.1 (Khai triển Laplace — Theorem 4.2 trong MML)**: Với mọi ma trận vuông $A \in \mathbb{R}^{n \times n}$, gọi $A_{i,j} \in \mathbb{R}^{(n-1) \times (n-1)}$ là ma trận con thu được khi xóa đi hàng $i$ và cột $j$ của $A$. Khi đó với bất kỳ chỉ số hàng $j$ (hoặc cột $j$) nào cố định:

$$
\begin{aligned}
\det(A) &= \sum_{k=1}^{n} (-1)^{k+j} a_{jk} \det(A_{j,k}) \qquad (\text{khai triển theo hàng } j) \\
\det(A) &= \sum_{k=1}^{n} (-1)^{k+j} a_{kj} \det(A_{k,j}) \qquad (\text{khai triển theo cột } j)
\end{aligned}
$$

*(Cảnh báo độ phức tạp)*: Khai triển Laplace có độ phức tạp đệ quy $O(n!)$, chỉ dùng cho lý thuyết hoặc $n \le 4$. Trên thực tế, để tính $\det(A)$ cho ma trận lớn, máy tính dùng phân rã $LU$ (hoặc Cholesky) trong $O(n^3)$ rồi nhân các phần tử đường chéo chính.

**Diễn giải hình học của Định thức**: Xét hình lập phương đơn vị trong $\mathbb{R}^n$ được sinh bởi các vector cơ sở chính tắc $e_1, \ldots, e_n$ (có thể tích bằng $1$). Dưới phép biến đổi tuyến tính $x \mapsto Ax$, hình lập phương đơn vị biến thành một **khối hộp song song** (parallelepiped) có các cạnh là các cột $a_{:,1}, \ldots, a_{:,n}$ của $A$. Khi đó:
- $|\det(A)|$ chính là **thể tích** (diện tích trong 2D) của khối hộp song song đó — tức hệ số phóng đại thể tích của phép biến đổi $A$!
- Dấu của $\det(A)$ cho biết **định hướng không gian** (orientation): $\det(A) > 0$ nghĩa là bảo toàn định hướng (như phép quay), $\det(A) < 0$ nghĩa là đảo ngược định hướng (như phép phản xạ qua gương), và $\det(A) = 0$ nghĩa là phép biến đổi đã ép dẹt không gian xuống một không gian con có số chiều thấp hơn (thể tích bằng $0$, không thể khôi phục ngược lại!).

**Định lý 3.2 (Tiêu chuẩn Khả nghịch và Tính chất Định thức)**: Cho $A, B \in \mathbb{R}^{n \times n}$ và $\lambda \in \mathbb{R}$:
1. $A$ khả nghịch $\iff \det(A) \neq 0 \iff \text{rank}(A) = n$.
2. **Tính nhân tính**: $\det(AB) = \det(A)\det(B)$. Hệ quả: $\det(A^{-1}) = \frac{1}{\det(A)}$.
3. **Bất biến chuyển vị**: $\det(A^\top) = \det(A)$.
4. **Tính thuần nhất bậc $n$**: $\det(\lambda A) = \lambda^n \det(A)$ (chú ý lũy thừa $n$, không phải $\lambda \det(A)$!).
5. **Ma trận tam giác**: Nếu $T$ là ma trận tam giác trên hoặc tam giác dưới, $\det(T) = \prod_{i=1}^{n} t_{ii}$.
6. **Phép biến đổi hàng sơ cấp**: Cộng bội của một hàng vào hàng khác **không đổi** định thức; nhân một hàng với $\lambda$ làm định thức nhân $\lambda$; hoán đổi hai hàng làm định thức **đổi dấu**.

*(Liên hệ xác suất)*: Trong các mô hình **Normalizing Flows** (mô hình sinh dựa trên biến đổi biến), công thức đổi biến mật độ xác suất $p_Y(y) = p_X(f^{-1}(y)) \left|\det J_{f^{-1}}(y)\right|$ sử dụng chính giá trị tuyệt đối của định thức ma trận Jacobian để hiệu chỉnh sự co giãn thể tích không gian!

### 3.1.2. Vết (Trace) của Ma trận

**Định nghĩa 3.3 (Vết — Trace)**: **Vết** của ma trận vuông $A \in \mathbb{R}^{n \times n}$ là tổng các phần tử trên đường chéo chính của nó:

$$
\text{tr}(A) := \sum_{i=1}^{n} a_{ii}
$$

Dù định nghĩa trông hết sức giản dị, vết sở hữu một bộ tính chất đại số cực kỳ sắc bén trong giải tích ma trận và học máy:
1. **Tính tuyến tính**: $\text{tr}(A + B) = \text{tr}(A) + \text{tr}(B)$ và $\text{tr}(\lambda A) = \lambda \text{tr}(A)$.
2. **Tính bất biến chuyển vị**: $\text{tr}(A^\top) = \text{tr}(A)$.
3. **Tính bất biến hoán vị vòng (Cyclic Invariance)**: Với mọi $A \in \mathbb{R}^{m \times n}$ và $B \in \mathbb{R}^{n \times m}$:
   $$
   \text{tr}(AB) = \sum_{i=1}^{m} (AB)_{ii} = \sum_{i=1}^{m} \sum_{j=1}^{n} a_{ij} b_{ji} = \sum_{j=1}^{n} \sum_{i=1}^{m} b_{ji} a_{ij} = \sum_{j=1}^{n} (BA)_{jj} = \text{tr}(BA)
   $$
   Mở rộng cho tích ba ma trận: $\text{tr}(ABC) = \text{tr}(BCA) = \text{tr}(CAB)$ (chỉ được hoán vị **vòng**, KHÔNG được tráo hai ma trận tùy ý thành $\text{tr}(ACB)$!).
4. **Bất biến dưới phép đổi cơ sở đồng dạng**: Với mọi ma trận khả nghịch $S \in \mathbb{R}^{n \times n}$:
   $$
   \text{tr}(S^{-1} A S) = \text{tr}(A S S^{-1}) = \text{tr}(A)
   $$
   Tương tự, định thức cũng bất biến dưới phép đồng dạng: $\det(S^{-1} A S) = \det(S^{-1})\det(A)\det(S) = \det(A)$. Điều này chứng tỏ cả $\text{tr}$ và $\det$ đều là **bất biến nội tại của ánh xạ tuyến tính $\Phi$**, không phụ thuộc vào hệ cơ sở tọa độ!
5. **Thủ thuật vết (Trace Trick) cho dạng toàn phương và chuẩn Frobenius**: Vì $x^\top A x$ là số vô hướng $1 \times 1$, ta luôn có $x^\top A x = \text{tr}(x^\top A x) = \text{tr}(A x x^\top)$. Tương tự, bình phương **chuẩn Frobenius** của bất kỳ ma trận $A \in \mathbb{R}^{m \times n}$ nào là:
   $$
   \|A\|_F^2 := \sum_{i=1}^{m} \sum_{j=1}^{n} a_{ij}^2 = \text{tr}(A^\top A) = \text{tr}(A A^\top)
   $$

---

## 3.2. Trị riêng, Vector riêng và Định lý Phổ (Spectral Theorem)

### 3.2.1. Định nghĩa, Đa thức Đặc trưng và Bội số

Khi ma trận vuông $A \in \mathbb{R}^{n \times n}$ tác động lên một vector $x$, nói chung nó vừa làm thay đổi hướng vừa làm thay đổi độ dài của $x$. Tuy nhiên, luôn tồn tại những phương "đặc biệt" mà phép biến đổi $A$ **chỉ co giãn (hoặc đảo chiều) vector mà không hề xoay hướng của nó**.

**Định nghĩa 3.4 (Trị riêng và Vector riêng)**: Cho ma trận vuông $A \in \mathbb{R}^{n \times n}$. Một vô hướng $\lambda \in \mathbb{R}$ (tổng quát hơn $\lambda \in \mathbb{C}$) được gọi là một **trị riêng** (eigenvalue) của $A$, và một **vector khác không** $x \in \mathbb{R}^n \setminus \{0\}$ được gọi là **vector riêng** (eigenvector) tương ứng với $\lambda$, nếu thỏa mãn phương trình trị riêng:

$$
Ax = \lambda x
$$

Lưu ý rằng nếu $x$ là một vector riêng ứng với $\lambda$, thì mọi bội khác không $cx$ ($c \neq 0$) cũng là vector riêng ứng với cùng trị riêng $\lambda$ (nên các thư viện số thường chuẩn hóa vector riêng về độ dài đơn vị $\|x\|_2 = 1$).

Viết lại phương trình dưới dạng thuần nhất $(A - \lambda I_n) x = 0$. Vì ta yêu cầu nghiệm khác tầm thường $x \neq 0$, ma trận $A - \lambda I_n$ bắt buộc phải suy biến, tức:

$$
p_A(\lambda) := \det(A - \lambda I_n) = 0
$$

Hàm $p_A(\lambda)$ là một đa thức bậc $n$ theo $\lambda$, gọi là **đa thức đặc trưng** (characteristic polynomial) của $A$. **Định lý 3.5**: $\lambda$ là trị riêng của $A$ khi và chỉ khi $\lambda$ là nghiệm của đa thức đặc trưng $p_A(\lambda) = 0$.

- **Không gian riêng (Eigenspace)** ứng với trị riêng $\lambda_i$ là không gian con $E_{\lambda_i} := \ker(A - \lambda_i I_n) \subseteq \mathbb{R}^n$.
- **Bội đại số (Algebraic multiplicity)** $a(\lambda_i)$ là số bội của nghiệm $\lambda_i$ trong đa thức $p_A(\lambda)$.
- **Bội hình học (Geometric multiplicity)** $g(\lambda_i) := \dim(E_{\lambda_i}) = \dim(\ker(A - \lambda_i I_n))$ là số lượng tối đa các vector riêng độc lập tuyến tính ứng với $\lambda_i$.
- Luôn có bất đẳng thức cơ bản: $1 \le g(\lambda_i) \le a(\lambda_i)$. Nếu tồn tại trị riêng có $g(\lambda_i) < a(\lambda_i)$ (thiếu hụt vector riêng độc lập tuyến tính so với bội đại số), ma trận $A$ được gọi là **ma trận khiếm khuyết** (defective matrix). Ví dụ kinh điển: ma trận trượt (shear) $A = \begin{bmatrix} 1 & 1 \\ 0 & 1 \end{bmatrix}$ có duy nhất trị riêng $\lambda = 1$ với $a(1) = 2$, nhưng $\ker(A - I_2) = \text{span}\{[1, 0]^\top\}$ chỉ có $g(1) = 1 < 2$.

**Định lý 3.6 (Độc lập tuyến tính của các Vector riêng — Theorem 4.12 trong MML)**: Nếu $\lambda_1, \ldots, \lambda_k$ là $k$ trị riêng **đôi một phân biệt** của $A \in \mathbb{R}^{n \times n}$, thì các vector riêng tương ứng $x_1, \ldots, x_k$ luôn **độc lập tuyến tính**.

**Chứng minh bằng quy nạp**: Với $k = 1$, $x_1 \neq 0$ hiển nhiên độc lập tuyến tính. Giả sử mệnh đề đúng với $k - 1$ vector riêng. Xét phương trình phụ thuộc tuyến tính cho $k$ vector:
$$
\sum_{i=1}^{k} c_i x_i = 0 \qquad (1)
$$
Nhân trái $(1)$ với $A$ và dùng $Ax_i = \lambda_i x_i$:
$$
\sum_{i=1}^{k} c_i \lambda_i x_i = 0 \qquad (2)
$$
Lấy $(2)$ trừ đi $\lambda_k$ nhân $(1)$ để triệt tiêu số hạng thứ $k$:
$$
\sum_{i=1}^{k-1} c_i (\lambda_i - \lambda_k) x_i = 0
$$
Theo giả thiết quy nạp, $x_1, \ldots, x_{k-1}$ độc lập tuyến tính nên $c_i(\lambda_i - \lambda_k) = 0$ với mọi $i = 1, \ldots, k-1$. Vì các trị riêng phân biệt ($\lambda_i \neq \lambda_k$), suy ra $c_1 = \cdots = c_{k-1} = 0$. Thay ngược lại $(1)$ cho $c_k x_k = 0 \Rightarrow c_k = 0$ (vì $x_k \neq 0$). Vậy $x_1, \ldots, x_k$ độc lập tuyến tính. $\blacksquare$

### 3.2.2. Định lý Phổ (Spectral Theorem) cho Ma trận Đối xứng

Ma trận đối xứng ($A = A^\top$) là loại ma trận phổ biến bậc nhất trong học máy: ma trận hiệp phương sai $\Sigma$, ma trận Gram $X^\top X$, ma trận Kernel $K$, ma trận Hessian $H_f$, ma trận Laplacian đồ thị đều đối xứng! Lý do chúng đặc biệt "ngoan hiền" nằm ở **Định lý Phổ**:

**Định lý 3.7 (Định lý Phổ — Spectral Theorem, Theorem 4.15 trong MML)**: Nếu $A \in \mathbb{R}^{n \times n}$ là ma trận **thực đối xứng** ($A = A^\top$), khi đó:
1. Mọi trị riêng $\lambda_1, \ldots, \lambda_n$ của $A$ đều là **số thực** ($\lambda_i \in \mathbb{R}$).
2. Các vector riêng ứng với hai trị riêng phân biệt luôn **trực giao** với nhau.
3. Tồn tại một **cơ sở trực chuẩn** $(q_1, \ldots, q_n)$ của $\mathbb{R}^n$ gồm toàn các vector riêng của $A$. Nói cách khác, $A$ luôn chéo hóa trực giao được:
   $$
   A = Q \Lambda Q^\top = \sum_{i=1}^{n} \lambda_i q_i q_i^\top
   $$
   trong đó $Q = [q_1 \mid \cdots \mid q_n] \in \mathbb{R}^{n \times n}$ là ma trận trực giao ($Q^\top Q = I_n$) và $\Lambda = \text{diag}(\lambda_1, \ldots, \lambda_n)$.

**Chứng minh Phần (1) và Phần (2)**:
- *Chứng minh $\lambda \in \mathbb{R}$*: Giả sử $Ax = \lambda x$ với $\lambda \in \mathbb{C}$ và $x \in \mathbb{C}^n \setminus \{0\}$. Lấy liên hợp chuyển vị (ký hiệu $x^H = \bar{x}^\top$) nhân hai vế: $x^H A x = \lambda x^H x = \lambda \|x\|_2^2$. Lấy liên hợp chuyển vị toàn bộ đẳng thức, do $A$ thực và đối xứng ($A^H = A^\top = A$), ta có:
  $$
  (x^H A x)^H = x^H A^H x = x^H A x \implies \bar{\lambda} \|x\|_2^2 = \lambda \|x\|_2^2
  $$
  Vì $\|x\|_2^2 > 0$, suy ra $\bar{\lambda} = \lambda$, tức $\lambda \in \mathbb{R}$.
- *Chứng minh tính trực giao*: Giả sử $A x_1 = \lambda_1 x_1$ và $A x_2 = \lambda_2 x_2$ với $\lambda_1 \neq \lambda_2$. Ta tính $x_1^\top A x_2$ theo hai cách:
  $$
  \lambda_2 (x_1^\top x_2) = x_1^\top (A x_2) = (A^\top x_1)^\top x_2 = (A x_1)^\top x_2 = \lambda_1 (x_1^\top x_2)
  $$
  Suy ra $(\lambda_1 - \lambda_2)(x_1^\top x_2) = 0$. Vì $\lambda_1 \neq \lambda_2$, bắt buộc $x_1^\top x_2 = 0$, tức $x_1 \perp x_2$. $\blacksquare$

### 3.2.3. Liên hệ Trị riêng với Định thức, Vết, Ma trận SPD và PageRank

**Định lý 3.8 (Theorem 4.16 & 4.17 trong MML)**: Với mọi ma trận vuông $A \in \mathbb{R}^{n \times n}$ có các trị riêng $\lambda_1, \ldots, \lambda_n \in \mathbb{C}$ (tính cả bội đại số):

$$
\det(A) = \prod_{i=1}^{n} \lambda_i, \qquad \text{tr}(A) = \sum_{i=1}^{n} \lambda_i
$$

*Chứng minh nhanh*: Vì $\lambda_1, \ldots, \lambda_n$ là toàn bộ nghiệm của đa thức đặc trưng $p_A(\lambda) = \det(A - \lambda I_n)$, ta phân tích được $p_A(\lambda) = \prod_{i=1}^{n} (\lambda_i - \lambda)$. Thay $\lambda = 0$ cho ngay $\det(A) = p_A(0) = \prod_{i=1}^{n} \lambda_i$. So sánh hệ số đứng trước $(-\lambda)^{n-1}$ ở cả hai vế thu được $\sum_{i=1}^{n} a_{ii} = \sum_{i=1}^{n} \lambda_i$, tức $\text{tr}(A) = \sum_{i=1}^{n} \lambda_i$. $\blacksquare$

**Tiêu chuẩn Trị riêng cho Ma trận SPD/PSD**: Với ma trận thực đối xứng $A = Q \Lambda Q^\top$, đặt $y = Q^\top x$ (song ánh trên $\mathbb{R}^n \setminus \{0\}$). Khi đó:
$$
x^\top A x = x^\top Q \Lambda Q^\top x = y^\top \Lambda y = \sum_{i=1}^{n} \lambda_i y_i^2
$$
Suy ra tức thời:
- $A$ là **SPD** ($x^\top A x > 0\;\forall x \neq 0$) $\iff$ **mọi trị riêng của $A$ đều dương thực sự** ($\lambda_i > 0\;\forall i$).
- $A$ là **PSD** ($x^\top A x \ge 0\;\forall x$) $\iff$ **mọi trị riêng của $A$ đều không âm** ($\lambda_i \ge 0\;\forall i$).

Hơn nữa, với bất kỳ ma trận chữ nhật $A \in \mathbb{R}^{m \times n}$ nào, ma trận $S = A^\top A \in \mathbb{R}^{n \times n}$ luôn **đối xứng PSD** (vì $x^\top A^\top A x = \|Ax\|_2^2 \ge 0$), và trở thành **SPD** khi và chỉ khi $\text{rank}(A) = n$.

**Ứng dụng kinh điển — Thuật toán Google PageRank (Example 4.9 trong MML)**: Mô hình hóa toàn bộ mạng Internet thành đồ thị có hướng với ma trận xác suất chuyển trang $A$ (ma trận ngẫu nhiên cột). Phân phối dừng (stationary distribution) $x^*$ biểu thị tầm quan trọng của mỗi trang web thỏa mãn $A x^* = 1 \cdot x^*$, tức $x^*$ chính là **vector riêng ứng với trị riêng lớn nhất $\lambda_1 = 1$** của $A$, và có thể tìm nhanh trên đồ thị hàng tỷ đỉnh bằng **phương pháp lặp lũy thừa** (Power Iteration): $x^{(t+1)} = A x^{(t)} / \|A x^{(t)}\|$.

---

## 3.3. Phân rã Cholesky ($A = L L^\top$)

Với số thực dương $a > 0$, phép lấy căn bậc hai $\sqrt{a}$ phân tách $a = \sqrt{a} \cdot \sqrt{a}$. Đối với **ma trận đối xứng xác định dương (SPD)** — khái niệm mở rộng của "số thực dương" sang thế giới ma trận — **phân rã Cholesky** đóng vai trò chính xác như phép khai căn bậc hai ma trận!

**Định lý 3.9 (Phân rã Cholesky — Theorem 4.18 trong MML)**: Mọi ma trận đối xứng xác định dương (SPD) $A \in \mathbb{R}^{n \times n}$ đều có thể phân rã **duy nhất** dưới dạng:

$$
A = L L^\top
$$

trong đó $L \in \mathbb{R}^{n \times n}$ là một **ma trận tam giác dưới** (lower-triangular matrix) có **tất cả các phần tử trên đường chéo chính đều dương thực sự** ($l_{ii} > 0\;\forall i = 1, \ldots, n$). Ma trận $L$ gọi là **nhân tử Cholesky** (Cholesky factor) của $A$.

### Thuật toán Cholesky tường minh

So sánh từng phần tử của $A = L L^\top$, ta có $a_{ij} = \sum_{k=1}^{\min(i, j)} l_{ik} l_{jk}$. Xét theo từng cột $j = 1, \ldots, n$:
1. Phần tử đường chéo ($i = j$):
   $$
   a_{jj} = \sum_{k=1}^{j-1} l_{jk}^2 + l_{jj}^2 \implies l_{jj} = \sqrt{a_{jj} - \sum_{k=1}^{j-1} l_{jk}^2}
   $$
2. Các phần tử nằm dưới đường chéo ($i = j + 1, \ldots, n$):
   $$
   a_{ij} = \sum_{k=1}^{j-1} l_{ik} l_{jk} + l_{ij} l_{jj} \implies l_{ij} = \frac{1}{l_{jj}} \left( a_{ij} - \sum_{k=1}^{j-1} l_{ik} l_{jk} \right)
   $$

Biểu thức dưới dấu căn $a_{jj} - \sum_{k=1}^{j-1} l_{jk}^2$ được bảo đảm luôn **dương thực sự** nhờ tính SPD của $A$ (và ngược lại, nếu thuật toán gặp số $\le 0$ dưới dấu căn thì đó chính là cách kiểm định nhanh nhất trên máy tính để kết luận $A$ **không** phải SPD!).

**Ví dụ giải tay $3 \times 3$ (Example 4.10 trong MML)**: Cho ma trận SPD:
$$
A = \begin{bmatrix} 4 & 12 & -16 \\ 12 & 37 & -43 \\ -16 & -43 & 98 \end{bmatrix}
$$
- **Cột 1**: $l_{11} = \sqrt{4} = 2$; $l_{21} = \frac{12}{2} = 6$; $l_{31} = \frac{-16}{2} = -8$.
- **Cột 2**: $l_{22} = \sqrt{37 - 6^2} = \sqrt{1} = 1$; $l_{32} = \frac{-43 - (-8)(6)}{1} = 5$.
- **Cột 3**: $l_{33} = \sqrt{98 - (-8)^2 - 5^2} = \sqrt{98 - 64 - 25} = \sqrt{9} = 3$.

Thu được nhân tử Cholesky duy nhất:
$$
L = \begin{bmatrix} 2 & 0 & 0 \\ 6 & 1 & 0 \\ -8 & 5 & 3 \end{bmatrix}, \qquad L L^\top = A
$$

Chi phí tính toán của Cholesky chỉ là $\approx \frac{1}{3} n^3$ FLOPs — **nhanh gấp đôi phân rã LU** ($\frac{2}{3} n^3$), tốn một nửa bộ nhớ, và cực kỳ ổn định số mà không cần pivoting!

:::concept Giải nghĩa Kỹ thuật: Phân rã Cholesky và Thủ thuật Tái tham số hóa trong Mô hình Sinh (VAE & Diffusion)
Phân rã Cholesky $A = LL^\top$ là "công cụ không thể thiếu" ở ba bài toán nền tảng của học máy xác suất:
1. **Lấy mẫu từ phân phối Gaussian đa biến $\mathcal{N}(\mu, \Sigma)$**: Máy tính dễ dàng sinh vector nhiễu chuẩn tắc $\varepsilon \sim \mathcal{N}(0, I_n)$ (từng chiều độc lập). Nếu phân rã ma trận hiệp phương sai SPD $\Sigma = L L^\top$ và đặt $x = \mu + L \varepsilon$, thì:
   $$
   \mathbb{E}[x] = \mu + L \mathbb{E}[\varepsilon] = \mu, \qquad \text{Cov}(x) = L \, \text{Cov}(\varepsilon) \, L^\top = L I_n L^\top = \Sigma
   $$
   Đây chính là **Reparameterization Trick** cho phép lan truyền ngược gradient xuyên qua phép lấy mẫu ngẫu nhiên trong Variational Autoencoders (VAE) và các mô hình Diffusion!
2. **Tính $\log \det(\Sigma)$ ổn định số trong Gaussian Processes (GP)**: Khi $n = 5000$, $\det(\Sigma)$ rất dễ tràn số (overflow/underflow). Nhờ $\Sigma = L L^\top$ và $\det(L) = \prod l_{ii}$:
   $$
   \log \det(\Sigma) = \log\bigl(\det(L)^2\bigr) = 2 \sum_{i=1}^{n} \log l_{ii}
   $$
3. **Giải hệ SPD $Ax = b$ không cần tính $A^{-1}$**: Thay vì tìm $A^{-1}$, giải hệ tam giác dưới $Ly = b$ (thế xuôi $O(n^2)$) rồi giải hệ tam giác trên $L^\top x = y$ (thế ngược $O(n^2)$).
:::

---

## 3.4. Chéo hóa Ma trận (Eigendecomposition & Diagonalization)

Một ma trận đường chéo $D = \text{diag}(d_1, \ldots, d_n)$ là ma trận dễ thao tác nhất: tích lũy thừa $D^k = \text{diag}(d_1^k, \ldots, d_n^k)$, định thức $\det(D) = \prod d_i$, nghịch đảo $D^{-1} = \text{diag}(d_1^{-1}, \ldots, d_n^{-1})$.

**Định nghĩa 3.10 (Ma trận chéo hóa được)**: Một ma trận vuông $A \in \mathbb{R}^{n \times n}$ được gọi là **chéo hóa được** (diagonalizable) nếu nó đồng dạng với một ma trận đường chéo $D$, tức tồn tại ma trận khả nghịch $P \in \mathbb{R}^{n \times n}$ sao cho:

$$
D = P^{-1} A P \qquad \Longleftrightarrow \qquad A = P D P^{-1}
$$

**Định lý 3.11 (Phân rã Trị riêng — Eigendecomposition, Theorem 4.20 trong MML)**: Ma trận vuông $A \in \mathbb{R}^{n \times n}$ chéo hóa được thành $A = P D P^{-1}$ **khi và chỉ khi** $A$ sở hữu $n$ vector riêng độc lập tuyến tính $p_1, \ldots, p_n$ (tức $A$ không khiếm khuyết). Khi đó, các cột của $P = [p_1 \mid \cdots \mid p_n]$ chính là các vector riêng đó, và các phần tử đường chéo của $D = \text{diag}(\lambda_1, \ldots, \lambda_n)$ là các trị riêng tương ứng!

*Chứng minh nhanh*: $A P = P D \iff [A p_1 \mid \cdots \mid A p_n] = [\lambda_1 p_1 \mid \cdots \mid \lambda_n p_n] \iff A p_i = \lambda_i p_i$ với mọi $i = 1, \ldots, n$. Ma trận $P$ khả nghịch khi và chỉ khi $n$ cột $p_1, \ldots, p_n$ độc lập tuyến tính. $\blacksquare$

Theo Định lý Phổ (Mục 3.2.2), **mọi ma trận thực đối xứng $S \in \mathbb{R}^{n \times n}$ đều luôn chéo hóa trực giao được** ($S = Q D Q^\top$). Tuy nhiên, với ma trận tổng quát, EVD có ba giới hạn lớn:
1. Chỉ áp dụng cho **ma trận vuông** $n \times n$ (trong khi ma trận dữ liệu $X \in \mathbb{R}^{N \times D}$ hay trọng số $W \in \mathbb{R}^{d_{\text{out}} \times d_{\text{in}}}$ hầu như luôn hình chữ nhật!).
2. Ngay cả ma trận vuông cũng có thể **không chéo hóa được** (ma trận khiếm khuyết, chỉ đưa được về dạng chuẩn Jordan).
3. Ma trận cột vector riêng $P$ nói chung **không trực giao** ($P^{-1} \neq P^\top$), và trị riêng có thể là số phức.

Để vượt qua đồng thời cả ba giới hạn này, ta cần một phép phân rã tồn tại cho **mọi ma trận thực $m \times n$ bất kỳ** với cả hai ma trận chuyển cơ sở đều **trực giao**: đó chính là **SVD**.

---

## 3.5. Phân tích Giá trị Kỳ dị (Singular Value Decomposition — SVD)

### 3.5.1. Định lý SVD và Diễn giải Hình học

**Định lý 3.12 (Định lý SVD — Theorem 4.22 trong MML)**: Cho bất kỳ ma trận thực hình chữ nhật nào $A \in \mathbb{R}^{m \times n}$ có hạng $r = \text{rank}(A) \le \min(m, n)$. Luôn tồn tại phân rã:

$$
A = U \Sigma V^\top
$$

trong đó:
- $U = [u_1 \mid \cdots \mid u_m] \in \mathbb{R}^{m \times m}$ là **ma trận trực giao** ($U^\top U = U U^\top = I_m$). Các cột $u_i$ gọi là các **vector kỳ dị trái** (left-singular vectors).
- $V = [v_1 \mid \cdots \mid v_n] \in \mathbb{R}^{n \times n}$ là **ma trận trực giao** ($V^\top V = V V^\top = I_n$). Các cột $v_j$ gọi là các **vector kỳ dị phải** (right-singular vectors).
- $\Sigma \in \mathbb{R}^{m \times n}$ là ma trận "đường chéo chữ nhật" có đúng $r$ phần tử dương trên đường chéo chính sắp theo thứ tự không tăng — gọi là các **giá trị kỳ dị** (singular values) — và tất cả các phần tử khác bằng $0$:
  $$
  \sigma_1 \ge \sigma_2 \ge \cdots \ge \sigma_r > 0, \qquad \Sigma_{ii} = \sigma_i \;(i \le r), \qquad \Sigma_{ij} = 0 \;(\text{còn lại})
  $$

Các giá trị kỳ dị $\sigma_1, \ldots, \sigma_r$ được xác định **duy nhất** bởi $A$. Viết dưới dạng **SVD rút gọn (Compact / Economy SVD)** bằng cách bỏ các hàng/cột ứng với giá trị kỳ dị $0$:

$$
A = U_r \Sigma_r V_r^\top = \sum_{i=1}^{r} \sigma_i u_i v_i^\top
$$

trong đó $U_r \in \mathbb{R}^{m \times r}$, $\Sigma_r = \text{diag}(\sigma_1, \ldots, \sigma_r) \in \mathbb{R}^{r \times r}$, và $V_r \in \mathbb{R}^{n \times r}$.

**Phương trình SVD cơ bản**: Nhân phải $A = U \Sigma V^\top$ với $V$ (và dùng $V^\top V = I_n$) cho $A V = U \Sigma$, tức:
$$
A v_i = \sigma_i u_i \quad (i = 1, \ldots, r), \qquad A v_i = 0 \quad (i = r+1, \ldots, n)
$$
Tương tự, $A^\top u_i = \sigma_i v_i$ ($i \le r$) và $A^\top u_i = 0$ ($i > r$).

**Liên hệ tuyệt đẹp với Bốn Không gian Con Cơ bản (Chương 1)**: SVD đồng thời cung cấp **cơ sở trực chuẩn** cho cả bốn không gian con cơ bản của $A$:
- $\{v_1, \ldots, v_r\}$ là cơ sở trực chuẩn của không gian hàng $\text{Row}(A)$.
- $\{v_{r+1}, \ldots, v_n\}$ là cơ sở trực chuẩn của không gian hạch $\ker(A)$.
- $\{u_1, \ldots, u_r\}$ là cơ sở trực chuẩn của không gian cột $\text{Col}(A)$.
- $\{u_{r+1}, \ldots, u_m\}$ là cơ sở trực chuẩn của không gian hạch trái $\ker(A^\top)$.

### 3.5.2. Chứng minh Kiến tạo (Constructive Proof) của SVD

Tại sao SVD **luôn tồn tại** với mọi ma trận $A \in \mathbb{R}^{m \times n}$? Chứng minh sau đây từ Mục 4.5.2 của MML không chỉ chứng minh sự tồn tại mà còn chỉ ra chính xác cách tính SVD thông qua Định lý Phổ!

**Bước 1 — Dựng $V$ và $\Sigma$ từ $A^\top A$**:
Xét ma trận $S := A^\top A \in \mathbb{R}^{n \times n}$. Ta đã biết $S$ là ma trận **thực đối xứng nửa xác định dương** (PSD). Theo Định lý Phổ (Định lý 3.7), tồn tại ma trận trực giao $V = [v_1 \mid \cdots \mid v_n] \in \mathbb{R}^{n \times n}$ và các trị riêng thực không âm sắp giảm dần $\lambda_1 \ge \cdots \ge \lambda_r > \lambda_{r+1} = \cdots = \lambda_n = 0$ (với $r = \text{rank}(A^\top A) = \text{rank}(A)$) sao cho:

$$
A^\top A = V \Lambda V^\top, \qquad A^\top A v_i = \lambda_i v_i
$$

Định nghĩa các giá trị kỳ dị $\sigma_i := \sqrt{\lambda_i} > 0$ cho $i = 1, \ldots, r$. Chú ý rằng $\|A v_i\|_2^2 = v_i^\top A^\top A v_i = \lambda_i v_i^\top v_i = \lambda_i = \sigma_i^2$, nên $\|A v_i\|_2 = \sigma_i$ (và $A v_i = 0$ với $i > r$).

**Bước 2 — Dựng các vector kỳ dị trái $u_1, \ldots, u_r$ và chứng minh chúng trực chuẩn**:
Với mỗi $i = 1, \ldots, r$, đặt:
$$
u_i := \frac{1}{\sigma_i} A v_i \in \mathbb{R}^m
$$
Ta kiểm chứng tính trực chuẩn của $\{u_1, \ldots, u_r\}$: với mọi $1 \le i, j \le r$:
$$
u_i^\top u_j = \frac{1}{\sigma_i \sigma_j} (A v_i)^\top (A v_j) = \frac{1}{\sigma_i \sigma_j} v_i^\top (A^\top A v_j) = \frac{\lambda_j}{\sigma_i \sigma_j} (v_i^\top v_j) = \frac{\sigma_j^2}{\sigma_i \sigma_j} \delta_{ij} = \delta_{ij}
$$
Vậy $(u_1, \ldots, u_r)$ là một hệ trực chuẩn gồm $r$ vector trong $\mathbb{R}^m$! (Chú ý thêm rằng $A A^\top u_i = \frac{1}{\sigma_i} A (A^\top A v_i) = \frac{\sigma_i^2}{\sigma_i} A v_i = \sigma_i^2 u_i$, nên $u_i$ cũng chính là vector riêng của $A A^\top$ ứng với trị riêng $\sigma_i^2$.)

**Bước 3 — Mở rộng thành $U \in \mathbb{R}^{m \times m}$ và kiểm chứng $A = U \Sigma V^\top$**:
Nếu $r < m$, áp dụng quy trình Gram–Schmidt mở rộng hệ trực chuẩn $(u_1, \ldots, u_r)$ bằng thêm $m - r$ vector trực chuẩn $u_{r+1}, \ldots, u_m$ (chính là cơ sở trực chuẩn của $\ker(A^\top)$) để thu được ma trận trực giao $U = [u_1 \mid \cdots \mid u_m] \in \mathbb{R}^{m \times m}$.

Cuối cùng, kiểm tra $U^\top A V$: với mọi $1 \le i \le m$ và $1 \le j \le n$, phần tử $(i, j)$ của $U^\top A V$ là $u_i^\top A v_j$.
- Nếu $j > r$: $A v_j = 0 \implies u_i^\top A v_j = 0$.
- Nếu $j \le r$: $A v_j = \sigma_j u_j \implies u_i^\top A v_j = \sigma_j (u_i^\top u_j) = \sigma_j \delta_{ij}$.

Điều này chứng tỏ chính xác $U^\top A V = \Sigma$. Nhân trái với $U$ và nhân phải với $V^\top$ thu được $A = U \Sigma V^\top$. $\blacksquare$

*(Chú ý thực hành tính toán)*: Không nên tự lập $A^\top A$ rồi chéo hóa khi cài đặt SVD thực tế, vì việc bình phương $A$ làm **bình phương số điều kiện** ($\kappa(A^\top A) = \kappa(A)^2$), gây mất một nửa số chữ số chính xác! Các thư viện LAPACK (`gesdd` / `gesvd`) tính SVD trực tiếp trên $A$ thông qua song đường chéo hóa Householder (bidiagonalization) kết hợp thuật toán QR/Divide-and-Conquer.

:::concept Giải nghĩa Kỹ thuật: Vì sao SVD biến Hình cầu Đơn vị thành Siêu Elipxoit — và Khác biệt Sống còn với EVD
Xét tác động của $A = U \Sigma V^\top$ lên bất kỳ vector $x \in \mathbb{R}^n$ nào nằm trên siêu cầu đơn vị ($\|x\|_2 = 1$):
1. **Bước 1 ($z = V^\top x$)**: Vì $V^\top$ trực giao, phép biến đổi này chỉ xoay hệ trục tọa độ từ cơ sở chính tắc sang cơ sở các vector kỳ dị phải $\{v_1, \ldots, v_n\}$ — hình cầu đơn vị giữ nguyên hình cầu đơn vị.
2. **Bước 2 ($w = \Sigma z$)**: Kéo giãn (hoặc nén) từng trục tọa độ $i$ theo hệ số không âm $\sigma_i$ (và nhúng/cắt sang không gian $\mathbb{R}^m$). Hình cầu đơn vị biến thành một **siêu elipxoit** căn chỉnh dọc theo các trục tọa độ.
3. **Bước 3 ($y = U w$)**: Phép quay trực giao $U$ xoay siêu elipxoit đó đến đúng định hướng cuối cùng trong $\mathbb{R}^m$, với các **bán trục chính** hướng theo $u_1, \ldots, u_r$ và có độ dài chính xác bằng $\sigma_1, \ldots, \sigma_r$!

```text
  Hình cầu đơn vị (R^n)       [ V^T: Quay ]       [ Sigma: Co giãn ]       [ U: Quay trong R^m ]
        .--.                       .--.                 .------.                  .-'-.
       /    \       =====>        /    \     =====>    (  s1,s2 )     =====>    /  u1  \
       \    /                     \    /                '------'                \ u2   /
        '--'                       '--'                                          '-._.-'
```

**Bảng đối chiếu EVD ($A = P D P^{-1}$) vs. SVD ($A = U \Sigma V^\top$)**:

| Tiêu chí | Phân rã Trị riêng (EVD) | Phân tích Giá trị Kỳ dị (SVD) |
| :--- | :--- | :--- |
| Kích thước ma trận | Chỉ ma trận vuông $n \times n$ | **Mọi ma trận chữ nhật $m \times n$** |
| Điều kiện tồn tại | Không phải lúc nào cũng tồn tại (lỗi với ma trận khiếm khuyết) | **Luôn tồn tại cho mọi ma trận thực/phức** |
| Tính trực giao cơ sở | $P$ nói chung không trực giao (trừ ma trận chuẩn tắc/đối xứng) | Cả $U$ và $V$ **luôn trực giao** ($U^{-1}=U^\top, V^{-1}=V^\top$) |
| Giá trị đường chéo | Trị riêng $\lambda_i$ có thể âm hoặc phức | Giá trị kỳ dị $\sigma_i$ **luôn thực không âm** |
| Đổi cơ sở $\tilde{A}=T^{-1}AS$ | Cùng một cơ sở miền nguồn và đích ($T = S = P$) | Hai cơ sở trực chuẩn độc lập ($S = V$, $T = U$) |
:::

---

## 3.6. Xấp xỉ Hạng thấp Tối ưu (Định lý Eckart–Young) và Giả Nghịch đảo Moore–Penrose

### 3.6.1. Chuẩn Ma trận (Spectral Norm & Frobenius Norm)

Để đo sai số $\|A - B\|$ giữa ma trận gốc $A$ và ma trận xấp xỉ $B$, ta dùng hai chuẩn ma trận bất biến trực giao quan trọng nhất:

1. **Chuẩn Phổ (Spectral Norm / Operator 2-Norm — Definition 4.23 trong MML)**:
   $$
   \|A\|_2 := \max_{x \in \mathbb{R}^n \setminus \{0\}} \frac{\|Ax\|_2}{\|x\|_2} = \max_{\|x\|_2 = 1} \|Ax\|_2
   $$
   **Định lý 3.13 (Theorem 4.24 trong MML)**: Chuẩn phổ của $A$ bằng chính **giá trị kỳ dị lớn nhất** $\sigma_1$: $\|A\|_2 = \sigma_1$.

   *Chứng minh*: Với $A = U \Sigma V^\top$ và mọi $x$ có $\|x\|_2 = 1$, đặt $z = V^\top x$. Vì $V^\top$ và $U$ bảo toàn chuẩn $L_2$, ta có $\|z\|_2 = \|x\|_2 = 1$ và:
   $$
   \|Ax\|_2^2 = \|U \Sigma V^\top x\|_2^2 = \|\Sigma z\|_2^2 = \sum_{i=1}^{r} \sigma_i^2 z_i^2 \le \sigma_1^2 \sum_{i=1}^{r} z_i^2 \le \sigma_1^2 \|z\|_2^2 = \sigma_1^2
   $$
   Do đó $\|Ax\|_2 \le \sigma_1$. Dấu bằng đạt được ngay tại $x = v_1$ (vì $\|A v_1\|_2 = \|\sigma_1 u_1\|_2 = \sigma_1$). Suy ra $\|A\|_2 = \sigma_1$. $\blacksquare$

2. **Chuẩn Frobenius**:
   $$
   \|A\|_F := \sqrt{\sum_{i=1}^{m} \sum_{j=1}^{n} a_{ij}^2} = \sqrt{\text{tr}(A^\top A)} = \sqrt{\text{tr}(V \Sigma^\top \Sigma V^\top)} = \sqrt{\sum_{i=1}^{r} \sigma_i^2}
   $$

### 3.6.2. Định lý Eckart–Young–Mirsky (Xấp xỉ Hạng $k$ Tối ưu)

Giả sử $A = \sum_{i=1}^{r} \sigma_i u_i v_i^\top$ có hạng $r$. Nếu ta chỉ giữ lại $k$ thành phần kỳ dị lớn nhất ($k < r$), ta thu được **xấp xỉ SVD cắt cụt hạng $k$** (truncated SVD):

$$
\hat{A}_k := \sum_{i=1}^{k} \sigma_i u_i v_i^\top = U_k \Sigma_k V_k^\top
$$

Lưu ý số tham số cần lưu giảm mạnh từ $mn$ xuống chỉ còn $k(m + n + 1)$ (chẳng hạn trong ví dụ ảnh Stonehenge $1432 \times 1910$ của MML Mục 4.6, xấp xỉ hạng $5$ chỉ tốn $0{,}6\%$ dung lượng gốc nhưng đã tái tạo rõ ràng cấu trúc hình ảnh!). Câu hỏi đặt ra: liệu có tồn tại ma trận hạng $\le k$ nào khác $B$ xấp xỉ $A$ tốt hơn $\hat{A}_k$ không? Câu trả lời là **KHÔNG**!

**Định lý 3.14 (Định lý Eckart–Young–Mirsky — Theorem 4.25 trong MML)**: Cho ma trận $A \in \mathbb{R}^{m \times n}$ có hạng $r$ và SVD $A = \sum_{i=1}^{r} \sigma_i u_i v_i^\top$. Với mọi số nguyên $1 \le k < r$, xấp xỉ hạng $k$ tối ưu $\hat{A}_k = \sum_{i=1}^{k} \sigma_i u_i v_i^\top$ thỏa mãn đồng thời với **mọi ma trận $B \in \mathbb{R}^{m \times n}$ có $\text{rank}(B) \le k$**:

$$
\begin{aligned}
\|A - \hat{A}_k\|_2 &= \sigma_{k+1} \le \|A - B\|_2 \\
\|A - \hat{A}_k\|_F &= \sqrt{\sum_{i=k+1}^{r} \sigma_i^2} \le \|A - B\|_F
\end{aligned}
$$

**Chứng minh chặt chẽ cho Chuẩn Phổ (Spectral Norm)**:
Trước hết, hiệu $A - \hat{A}_k = \sum_{i=k+1}^{r} \sigma_i u_i v_i^\top$ có giá trị kỳ dị lớn nhất là $\sigma_{k+1}$, nên theo Định lý 3.13, $\|A - \hat{A}_k\|_2 = \sigma_{k+1}$.

Bây giờ lấy một ma trận $B \in \mathbb{R}^{m \times n}$ bất kỳ có $\text{rank}(B) \le k$. Theo Định lý Hạng–Số chiều Hạch (Chương 1):
$$
\dim(\ker(B)) = n - \text{rank}(B) \ge n - k
$$
Xét không gian con $(k+1)$-chiều sinh bởi $k + 1$ vector kỳ dị phải đầu tiên: $W := \text{span}\{v_1, \ldots, v_{k+1}\} \subseteq \mathbb{R}^n$.
Vì tổng số chiều của hai không gian con thỏa mãn:
$$
\dim(\ker(B)) + \dim(W) \ge (n - k) + (k + 1) = n + 1 > n = \dim(\mathbb{R}^n)
$$
nên giao $\ker(B) \cap W$ **bắt buộc phải chứa ít nhất một vector đơn vị khác không** $x \in \ker(B) \cap W$ với $\|x\|_2 = 1$!

Vì $x \in \ker(B)$, ta có $Bx = 0$. Vì $x \in W = \text{span}\{v_1, \ldots, v_{k+1}\}$, ta viết được $x = \sum_{i=1}^{k+1} c_i v_i$ với $\sum_{i=1}^{k+1} c_i^2 = \|x\|_2^2 = 1$. Khi đó:
$$
\|A - B\|_2^2 \ge \|(A - B)x\|_2^2 = \|Ax\|_2^2 = \left\| \sum_{i=1}^{k+1} c_i \sigma_i u_i \right\|_2^2 = \sum_{i=1}^{k+1} c_i^2 \sigma_i^2 \ge \sigma_{k+1}^2 \sum_{i=1}^{k+1} c_i^2 = \sigma_{k+1}^2
$$
Lấy căn bậc hai hai vế ta thu được $\|A - B\|_2 \ge \sigma_{k+1} = \|A - \hat{A}_k\|_2$. $\blacksquare$

*(Ghi chú mở rộng)*: Kết quả tương tự cho chuẩn Frobenius cũng đúng (chứng minh qua bất đẳng thức trị kỳ dị Weyl / Mirsky hoặc sử dụng bất đẳng thức $\sigma_{i+j-1}(A) \le \sigma_i(B) + \sigma_j(A - B)$ với $i = k+1$ suy ra $\sigma_{k+j}(A) \le \sigma_j(A - B)$, rồi bình phương cộng tổng theo $j = 1, \ldots, r-k$!).

### 3.6.3. Giả Nghịch đảo Moore–Penrose ($A^+$)

Khi $A \in \mathbb{R}^{m \times n}$ là ma trận chữ nhật hoặc vuông suy biến, nghịch đảo thông thường $A^{-1}$ không tồn tại. SVD cung cấp ngay công cụ tổng quát hóa hoàn hảo nhất — **giả nghịch đảo Moore–Penrose** (Moore–Penrose Pseudoinverse):

**Định nghĩa 3.15 (Giả nghịch đảo Moore–Penrose)**: Với $A = U \Sigma V^\top \in \mathbb{R}^{m \times n}$ có hạng $r$, giả nghịch đảo Moore–Penrose $A^+ \in \mathbb{R}^{n \times m}$ được định nghĩa là:

$$
A^+ := V \Sigma^+ U^\top = \sum_{i=1}^{r} \frac{1}{\sigma_i} v_i u_i^\top
$$

trong đó $\Sigma^+ \in \mathbb{R}^{n \times m}$ thu được từ $\Sigma$ bằng cách lấy **nghịch đảo các giá trị kỳ dị khác không** ($\sigma_i \mapsto 1/\sigma_i$ với $i \le r$), giữ nguyên các số $0$, rồi chuyển vị kích thước thành $n \times m$.

Ma trận $A^+$ là ma trận **duy nhất** thỏa mãn đồng thời bốn điều kiện Penrose:
1. $A A^+ A = A$
2. $A^+ A A^+ = A^+$
3. $(A A^+)^\top = A A^+$ (tức $A A^+ = U_r U_r^\top$ chính là ma trận chiếu trực giao lên $\text{Col}(A)$!)
4. $(A^+ A)^\top = A^+ A$ (tức $A^+ A = V_r V_r^\top$ chính là ma trận chiếu trực giao lên $\text{Row}(A)$!)

**Ý nghĩa tối ưu tuyệt đối của $x^* = A^+ b$**: Với **mọi** hệ phương trình tuyến tính $Ax = b$ (dù dư phương trình vô nghiệm, hay thiếu phương trình có vô số nghiệm, hay thiếu hạng):
1. $x^* = A^+ b$ luôn tối thiểu hóa sai số bình phương $\|Ax - b\|_2^2$.
2. Trong số tất cả các vector cùng tối thiểu hóa $\|Ax - b\|_2^2$, $x^* = A^+ b$ là vector duy nhất có **chuẩn Euclidean $\|x\|_2$ nhỏ nhất** (tương ứng nghiệm có biên độ trọng số nhỏ nhất — cầu nối trực tiếp tới hiện tượng *implicit bias* của Gradient Descent trong học sâu quá tham số hóa!).
3. Các trường hợp đặc biệt khớp hoàn toàn với Chương 1 & 2: nếu $A$ vuông khả nghịch thì $A^+ = A^{-1}$; nếu $A$ đầy hạng cột ($r = n$) thì $A^+ = (A^\top A)^{-1} A^\top$; nếu $A$ đầy hạng hàng ($r = m$) thì $A^+ = A^\top (A A^\top)^{-1}$.

:::concept Giải nghĩa Kỹ thuật: Phả hệ Ma trận (Matrix Phylogeny) — Khi nào dùng Cholesky, EVD hay SVD?
Mục 4.7 trong *Mathematics for Machine Learning* tổng kết một "cây phả hệ ma trận" giúp kỹ sư học máy chọn đúng phép phân rã ngay khi nhìn thấy cấu trúc ma trận:

```text
  Mọi ma trận chữ nhật A (m x n)  ───────────────────────────►  SVD (A = U Σ V^T) [Luôn tồn tại]
        │
        ▼ (m = n)
  Ma trận vuông A (n x n)
        ├── Không khiếm khuyết (n vector riêng độc lập) ────►  EVD (A = P D P^{-1})
        ├── Đối xứng (A = A^T) ─────────────────────────────►  Định lý Phổ (A = Q Λ Q^T)
        │        └── Xác định dương SPD (λ_i > 0) ──────────►  Cholesky (A = L L^T) [Nhanh nhất!]
        └── Trực giao (A^T A = I) ──────────────────────────►  Nghịch đảo miễn phí (A^{-1} = A^T)
```

Quy tắc thực chiến: nếu ma trận là SPD (hiệp phương sai, hệ phương trình chuẩn đã điều chuẩn Ridge $X^\top X + \lambda I$, ma trận kernel GP) hãy **luôn ưu tiên Cholesky** vì tốc độ và độ ổn định; nếu cần phân tích không gian con chính của ma trận đối xứng (PCA, Spectral Clustering) dùng **Symmetric EVD (`eigh`)**; nếu ma trận chữ nhật, thiếu hạng hoặc cần xấp xỉ hạng thấp tối ưu / giả nghịch đảo số ổn định thì **SVD** là lựa chọn chuẩn mực không thể thay thế.
:::

---

## 3.7. Thực hành kiểm chứng bằng Python (NumPy)

Đoạn mã dưới đây kiểm chứng toàn bộ các kết quả lý thuyết chính của Chương 3: phân rã Cholesky và lấy mẫu Gaussian đa biến, đối chiếu SVD với EVD của $A^\top A$, kiểm định Định lý Eckart–Young trên cả chuẩn Spectral lẫn Frobenius, và giải hệ thiếu hạng bằng giả nghịch đảo Moore–Penrose.

```python
import numpy as np

# 1. Phân rã Cholesky (Example 4.10 trong MML) và lấy mẫu Gaussian đa biến
A_spd = np.array([[ 4.0,  12.0, -16.0],
                  [12.0,  37.0, -43.0],
                  [-16.0, -43.0,  98.0]])
L = np.linalg.cholesky(A_spd)
print("Nhân tử Cholesky L:\n", L)
assert np.allclose(L @ L.T, A_spd)

# Tính log-det ổn định qua Cholesky và kiểm chứng
logdet_chol = 2.0 * np.sum(np.log(np.diag(L)))
sign, logdet_np = np.linalg.slogdet(A_spd)
assert np.allclose(logdet_chol, logdet_np)
print(f"log det(A) qua Cholesky = {logdet_chol:.6f}")

# Lấy mẫu 50,000 điểm từ N(0, A_spd) bằng x = L @ eps
rng = np.random.default_rng(0)
samples = (L @ rng.standard_normal((3, 50_000))).T
print("Hiệp phương sai thực nghiệm (gần A_spd):\n", np.round(np.cov(samples, rowvar=False), 1))

# 2. SVD & Kiểm chứng Định lý Eckart-Young (Spectral & Frobenius)
A = rng.standard_normal((12, 8))
U, s, Vt = np.linalg.svd(A, full_matrices=False)

k = 3
A_k = (U[:, :k] * s[:k]) @ Vt[:k, :]

err_spectral = np.linalg.norm(A - A_k, ord=2)
err_fro = np.linalg.norm(A - A_k, ord='fro')
assert np.allclose(err_spectral, s[k])                  # ||A - A_k||_2 == sigma_{k+1}
assert np.allclose(err_fro, np.sqrt(np.sum(s[k:]**2)))  # ||A - A_k||_F == sqrt(sum_{i>k} sigma_i^2)
print(f"Eckart-Young k={k}: ||A - A_k||_2 = {err_spectral:.6f} (== sigma_4 = {s[k]:.6f})")
print(f"Eckart-Young k={k}: ||A - A_k||_F = {err_fro:.6f}")

# 3. Giả nghịch đảo Moore-Penrose A+ qua SVD cho hệ thiếu hạng, vô số nghiệm
A_def = np.array([[1.0, 2.0, 3.0],
                  [2.0, 4.0, 6.0]])  # rank = 1 < 2
b = np.array([6.0, 12.0])
U_d, s_d, Vt_d = np.linalg.svd(A_def, full_matrices=False)
tol = 1e-12
s_inv = np.where(s_d > tol, 1.0 / s_d, 0.0)
A_pinv = (Vt_d.T * s_inv) @ U_d.T
x_min_norm = A_pinv @ b
assert np.allclose(A_def @ x_min_norm, b)
print("Nghiệm chuẩn L2 nhỏ nhất x* = A+ b:", x_min_norm, "| ||x*||_2 =", np.linalg.norm(x_min_norm))
```

---

:::modern2026 SVD trong Kiến trúc LLM 2026: Multi-head Latent Attention (MLA), Lượng tử hóa Trọng số & Phân tích Không gian Con LoRA | status=valid
Phân tích Giá trị Kỳ dị (SVD) và Định lý Eckart–Young không chỉ còn là công cụ giảm chiều dữ liệu bảng mà đã trở thành **kiến trúc lõi cấp phần cứng** cho các mô hình nền tảng quy mô trăm tỷ tham số năm 2024–2026:

1. **Multi-head Latent Attention (MLA) trong DeepSeek-V2 / V3 / R1**:
   Nút cổ chai lớn nhất khi suy luận LLM ngữ cảnh dài (128K+ token) là dung lượng **KV-Cache** phải lưu vector Key và Value của mọi đầu chú ý ($n_h \times d_h$) cho từng token. MLA giải quyết triệt để bài toán này bằng **nén phối chiếu hạng thấp lấy cảm hứng trực tiếp từ SVD**: thay vì lưu riêng $K_t$ và $V_t$, mô hình nén trạng thái ẩn $h_t$ xuống một vector tiềm ẩn duy nhất chiều rất nhỏ $c_t^{KV} = W^{DKV} h_t \in \mathbb{R}^{d_c}$ ($d_c \ll n_h d_h$, chỉ cần lưu $c_t^{KV}$ vào KV-Cache — giảm hơn **93%** bộ nhớ VRAM!). Khi tính Attention, Key và Value được tái tạo bởi $k_t^C = W^{UK} c_t^{KV}$ và $v_t^C = W^{UV} c_t^{KV}$. Tuyệt diệu hơn nữa, nhờ tính kết hợp ma trận (Chương 1), trong pha suy luận ta **hấp thụ** ma trận $W^{UK}$ vào ma trận Query ($q_t^\top W^{UK} c_j^{KV} = ((W^{UK})^\top q_t)^\top c_j^{KV}$), nên không cần giải nén lại $K$ ở bộ nhớ chính!

2. **Lượng tử hóa Trọng số LLM kết hợp Phân rã Hạng thấp (SVDQuant / ASVD)**:
   Khi nén trọng số LLM từ FP16 xuống **4-bit (INT4 / NVFP4)** để chạy trên GPU tiêu dùng hoặc tăng tốc suy luận, các "giá trị ngoại lai" (activation/weight outliers) có biên độ lớn gấp chục lần phần còn lại phá hỏng khoảng lượng tử hóa. Các thuật toán tiên tiến như **SVDQuant** (ICLR 2025) dùng chính **SVD cắt cụt hạng $r$** (Định lý Eckart–Young) để hấp thụ toàn bộ phần năng lượng ngoại lai vào một nhánh hạng thấp chính xác cao $L_1 L_2 \approx \text{SVD}_r(W_{\text{outliers}})$ chạy ở FP16/BF16, để lại phần dư $R = W - L_1 L_2$ cực kỳ phẳng mịn (chuẩn $L_\infty$ nhỏ!) có thể lượng tử hóa xuống **4-bit** mà chất lượng sinh văn bản/ảnh gần như tương đương hoàn toàn bản 16-bit.

3. **Phân tích Không gian Con LoRA (PiSSA & SVD-Initialized Adapters)**:
   Thay vì khởi tạo ma trận adapter LoRA ($B = 0, A \sim \mathcal{N}(0, \sigma^2)$) khiến quá trình tinh chỉnh ban đầu phải mất nhiều bước dò hướng trong không gian con ngẫu nhiên, phương pháp **PiSSA (Principal Singular Values and Singular Vectors Adaptation)** phân rã ma trận trọng số tiền huấn luyện $W_0 = U \Sigma V^\top$, tách $r$ thành phần kỳ dị **lớn nhất** $W_{\text{pri}} = U_{:,:r} \Sigma_{:r,:r} V_{:,:r}^\top$ làm nhánh huấn luyện LoRA ($B = U_{:,:r} \Sigma_{:r,:r}^{1/2}$, $A = \Sigma_{:r,:r}^{1/2} V_{:,:r}^\top$) và đóng băng phần dư $W_{\text{res}} = W_0 - W_{\text{pri}}$. Nhờ tối ưu trực tiếp trên không gian con mang nhiều năng lượng nhất theo Định lý Eckart–Young, mô hình hội tụ nhanh hơn và đạt độ chính xác cao hơn rõ rệt trên các tác vụ suy luận toán học và lập trình.
:::

---

## Tóm tắt Chương 3

1. **Định thức & Vết**: $|\det(A)|$ đo hệ số phóng đại thể tích; $A$ khả nghịch $\iff \det(A) \neq 0$. Vết thỏa mãn tính hoán vị vòng $\text{tr}(AB) = \text{tr}(BA)$, bất biến đồng dạng, và biểu diễn chuẩn Frobenius $\|A\|_F^2 = \text{tr}(A^\top A)$. Đồng nhất thức nối với trị riêng: $\det(A) = \prod \lambda_i$ và $\text{tr}(A) = \sum \lambda_i$.
2. **Trị riêng, Vector riêng & Định lý Phổ**: $Ax = \lambda x$ tìm các phương bất biến của phép biến đổi. Với ma trận thực đối xứng ($A = A^\top$), Định lý Phổ bảo đảm mọi trị riêng đều thực và tồn tại cơ sở trực chuẩn các vector riêng: $A = Q \Lambda Q^\top$. Ma trận đối xứng là SPD khi và chỉ khi mọi $\lambda_i > 0$.
3. **Cholesky & Chéo hóa**: Ma trận SPD phân rã duy nhất thành $A = L L^\top$ trong $\frac{1}{3}n^3$ FLOPs — tối ưu cho lấy mẫu Gaussian, tính $\log\det$, và giải hệ SPD. Ma trận vuông không khiếm khuyết chéo hóa được thành $A = P D P^{-1}$.
4. **SVD, Eckart–Young & Moore–Penrose**: Mọi ma trận $A \in \mathbb{R}^{m \times n}$ đều có phân rã $A = U \Sigma V^\top$. Theo **Định lý Eckart–Young**, cắt cụt SVD hạng $k$ ($\hat{A}_k = \sum_{i=1}^k \sigma_i u_i v_i^\top$) là xấp xỉ hạng $\le k$ tối ưu toàn cục theo cả chuẩn Spectral ($\sigma_{k+1}$) và chuẩn Frobenius ($\sqrt{\sum_{i>k}\sigma_i^2}$). Giả nghịch đảo Moore–Penrose $A^+ = V \Sigma^+ U^\top$ cho nghiệm bình phương tối thiểu có chuẩn $L_2$ nhỏ nhất cho mọi hệ $Ax = b$.
