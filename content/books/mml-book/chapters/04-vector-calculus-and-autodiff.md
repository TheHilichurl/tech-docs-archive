# Chương 4: Giải tích Vector, Ma trận Jacobian/Hessian & Lan truyền Ngược (Automatic Differentiation)

Ba chương đầu tiên đã xây dựng không gian biểu diễn dữ liệu và các phép phân rã cấu trúc của đại số tuyến tính. Nhưng làm thế nào để một mô hình học máy thực sự **học** được từ dữ liệu? Hầu hết các bài toán học máy đều quy về tối ưu hóa một hàm mục tiêu $\mathcal{L}(\theta)$ phụ thuộc vào hàng triệu đến hàng trăm tỷ tham số $\theta \in \mathbb{R}^N$. Để biết nên dịch chuyển $\theta$ theo hướng nào giúp giảm sai số nhanh nhất, ta cần công cụ đo lường tốc độ thay đổi trong không gian nhiều chiều: **Giải tích Vector** (Vector Calculus). Chương này trình bày trọn vẹn Chương 5 của giáo trình *Mathematics for Machine Learning* (Deisenroth, Faisal, Ong): đi từ đạo hàm riêng, vector gradient và quy tắc dây chuyền đa biến, sang ma trận **Jacobian**, đạo hàm ma trận theo quy ước **Numerator vs. Denominator Layout**, ma trận **Hessian** cùng khai triển **Taylor bậc 2**, và khép lại bằng giải phẫu toán học của **Reverse-Mode Automatic Differentiation (Backpropagation)** trên đồ thị tính toán.

---

## 4.1. Đạo hàm Riêng, Gradient và Quy tắc Dây chuyền Đa biến

### 4.1.1. Từ Đạo hàm Một biến đến Đạo hàm Riêng và Gradient

Với hàm một biến $f : \mathbb{R} \to \mathbb{R}$, đạo hàm tại $x$ được định nghĩa qua giới hạn của thương sai phân (difference quotient):

$$
\frac{df}{dx}(x) = f'(x) := \lim_{h \to 0} \frac{f(x + h) - f(x)}{h}
$$

Khi mở rộng lên hàm nhiều biến giá trị vô hướng $f : \mathbb{R}^n \to \mathbb{R}$, ta có thể thay đổi riêng từng tọa độ $x_i$ trong khi giữ cố định toàn bộ $n - 1$ tọa độ còn lại.

**Định nghĩa 4.1 (Đạo hàm riêng và Gradient — Definition 5.5 trong MML)**: Cho hàm $f : \mathbb{R}^n \to \mathbb{R}$ với đầu vào $x = [x_1, \ldots, x_n]^\top \in \mathbb{R}^n$. **Đạo hàm riêng** (partial derivative) của $f$ theo biến $x_i$ được định nghĩa là:

$$
\frac{\partial f(x)}{\partial x_i} := \lim_{h \to 0} \frac{f(x_1, \ldots, x_i + h, \ldots, x_n) - f(x_1, \ldots, x_i, \ldots, x_n)}{h} = \lim_{h \to 0} \frac{f(x + h e_i) - f(x)}{h}
$$

trong đó $e_i$ là vector cơ sở chính tắc thứ $i$ của $\mathbb{R}^n$. Tập hợp toàn bộ $n$ đạo hàm riêng bậc nhất tạo thành **gradient** của $f$ theo $x$. Trong giáo trình *Mathematics for Machine Learning* (theo **Numerator Layout**), gradient của hàm vô hướng $f : \mathbb{R}^n \to \mathbb{R}$ được xếp thành **vector hàng** cỡ $1 \times n$:

$$
\frac{df}{dx} = \nabla_x f(x) := \begin{bmatrix} \dfrac{\partial f(x)}{\partial x_1} & \dfrac{\partial f(x)}{\partial x_2} & \cdots & \dfrac{\partial f(x)}{\partial x_n} \end{bmatrix} \in \mathbb{R}^{1 \times n}
$$

*(Lưu ý ký hiệu cực kỳ quan trọng)*: Trong phần lớn tài liệu tối ưu hóa và thư viện học sâu (như PyTorch), gradient $\nabla f(x)$ lại được viết dưới dạng **vector cột** $n \times 1$ (Denominator Layout) để cùng kích thước với $x$ khi viết bước cập nhật $x \leftarrow x - \eta \nabla f(x)$. Ta sẽ phân tích triệt để hai quy ước này ở Mục 4.3 để bạn không bao giờ bị nhầm lẫn dấu chuyển vị.

**Ý nghĩa hình học — Vì sao Gradient chỉ hướng tăng nhanh nhất?**:
Xét đạo hàm theo hướng (directional derivative) của $f$ dọc theo một vector đơn vị $u \in \mathbb{R}^n$ ($\|u\|_2 = 1$):

$$
D_u f(x) := \lim_{h \to 0} \frac{f(x + h u) - f(x)}{h} = \frac{df}{dx} u = \langle g, u \rangle
$$

trong đó $g = \left(\frac{df}{dx}\right)^\top \in \mathbb{R}^n$ là vector cột gradient. Áp dụng **Bất đẳng thức Cauchy–Schwarz** (Chương 2):

$$
-\|g\|_2 \le \langle g, u \rangle \le \|g\|_2
$$

- Dấu bằng bên phải (tốc độ tăng lớn nhất $+ \|g\|_2$) đạt được khi $u = +\frac{g}{\|g\|_2}$ (cùng hướng với gradient).
- Dấu bằng bên trái (tốc độ giảm nhanh nhất $- \|g\|_2$) đạt được khi $u = -\frac{g}{\|g\|_2}$ (**ngược hướng gradient** — nền tảng của thuật toán Gradient Descent!).
- Hơn nữa, nếu $u$ nằm tiếp tuyến với đường đồng mức $f(x) = c$, ta có $D_u f(x) = \langle g, u \rangle = 0$, chứng tỏ **gradient luôn vuông góc với các mặt đồng mức của hàm số**.

### 4.1.2. Các Quy tắc Cơ bản và Quy tắc Dây chuyền Đa biến

Với các hàm $f, g : \mathbb{R}^n \to \mathbb{R}$ khả vi:
- **Quy tắc tổng**: $\frac{\partial}{\partial x}(f(x) + g(x)) = \frac{\partial f}{\partial x} + \frac{\partial g}{\partial x}$.
- **Quy tắc tích**: $\frac{\partial}{\partial x}(f(x) g(x)) = \frac{\partial f}{\partial x} g(x) + f(x) \frac{\partial g}{\partial x}$.
- **Quy tắc dây chuyền đa biến (Multivariate Chain Rule)**: Giả sử $f(x_1, \ldots, x_n)$ phụ thuộc vào biến $t \in \mathbb{R}$ thông qua $x_1(t), \ldots, x_n(t)$. Khi đó đạo hàm toàn phần của $f$ theo $t$ là tổng đóng góp qua **mọi nhánh đường đi** từ $t$ đến $f$:
  $$
  \frac{df}{dt} = \sum_{i=1}^{n} \frac{\partial f}{\partial x_i} \frac{\partial x_i}{\partial t} = \begin{bmatrix} \dfrac{\partial f}{\partial x_1} & \cdots & \dfrac{\partial f}{\partial x_n} \end{bmatrix} \begin{bmatrix} \dfrac{\partial x_1}{\partial t} \\ \vdots \\ \dfrac{\partial x_n}{\partial t} \end{bmatrix} = \frac{\partial f}{\partial x} \frac{\partial x}{\partial t}
  $$
  Tổng quát hơn, nếu $x$ là hàm của vector $t = [t_1, \ldots, t_k]^\top \in \mathbb{R}^k$, quy tắc dây chuyền vẫn giữ nguyên dạng tích ma trận gọn gàng: $\frac{df}{dt} = \frac{\partial f}{\partial x} \frac{\partial x}{\partial t} \in \mathbb{R}^{1 \times k}$, trong đó $\frac{\partial x}{\partial t} \in \mathbb{R}^{n \times k}$ chính là ma trận Jacobian mà ta khảo sát ngay dưới đây.

---

## 4.2. Ma trận Jacobian ($J_f$) và Đạo hàm Hàm Giá trị Vector

Xét một hàm giá trị vector (vector-valued function) $f : \mathbb{R}^n \to \mathbb{R}^m$ ánh xạ $x \in \mathbb{R}^n$ sang $f(x) = [f_1(x), f_2(x), \ldots, f_m(x)]^\top \in \mathbb{R}^m$.

**Định nghĩa 4.2 (Ma trận Jacobian — Definition 5.6 trong MML)**: Tập hợp toàn bộ các đạo hàm riêng bậc nhất của $f : \mathbb{R}^n \to \mathbb{R}^m$ được tổ chức thành **ma trận Jacobian** $J_f(x) \in \mathbb{R}^{m \times n}$:

$$
J_f(x) = \frac{df(x)}{dx} := \begin{bmatrix}
\dfrac{\partial f_1(x)}{\partial x_1} & \dfrac{\partial f_1(x)}{\partial x_2} & \cdots & \dfrac{\partial f_1(x)}{\partial x_n} \\[10pt]
\dfrac{\partial f_2(x)}{\partial x_1} & \dfrac{\partial f_2(x)}{\partial x_2} & \cdots & \dfrac{\partial f_2(x)}{\partial x_n} \\[6pt]
\vdots & \vdots & \ddots & \vdots \\[6pt]
\dfrac{\partial f_m(x)}{\partial x_1} & \dfrac{\partial f_m(x)}{\partial x_2} & \cdots & \dfrac{\partial f_m(x)}{\partial x_n}
\end{bmatrix} \in \mathbb{R}^{m \times n}, \qquad (J_f)_{ij} = \frac{\partial f_i}{\partial x_j}
$$

Nhìn theo cấu trúc hàng và cột:
- Hàng thứ $i$ của $J_f$ chính là vector hàng gradient $\nabla_x f_i(x)$ của thành phần đầu ra thứ $i$.
- Cột thứ $j$ của $J_f$ là vector cột đạo hàm riêng $\frac{\partial f(x)}{\partial x_j} \in \mathbb{R}^m$ biểu diễn sự thay đổi của toàn bộ vector đầu ra khi ta dịch nhẹ thành phần đầu vào $x_j$.
- Đặc biệt khi $m = 1$, $J_f$ suy biến đúng về vector hàng cỡ $1 \times n$.

**Quy tắc Dây chuyền Tổng quát dưới dạng Tích Jacobian**: Cho hai ánh xạ khả vi $f : \mathbb{R}^n \to \mathbb{R}^k$ và $g : \mathbb{R}^k \to \mathbb{R}^m$, xét hàm hợp $h = g \circ f : \mathbb{R}^n \to \mathbb{R}^m$ ($h(x) = g(f(x))$). Khi đó ma trận Jacobian của hàm hợp chính là **tích hai ma trận Jacobian**:

$$
J_h(x) = J_g\bigl(f(x)\bigr) \cdot J_f(x), \qquad \underbrace{J_h}_{m \times n} = \underbrace{J_g}_{m \times k} \underbrace{J_f}_{k \times n}
$$

Kiểm tra phần tử $(i, j)$: $(J_h)_{ij} = \frac{\partial h_i}{\partial x_j} = \sum_{l=1}^{k} \frac{\partial g_i}{\partial y_l} \frac{\partial f_l}{\partial x_j} = \sum_{l=1}^{k} (J_g)_{il} (J_f)_{lj}$. Chính xác là định nghĩa phép nhân ma trận! Điểm tuyệt diệu của Numerator Layout nằm ở đây: **thứ tự viết quy tắc dây chuyền ma trận $J_g \cdot J_f$ khớp hoàn toàn với thứ tự viết hàm hợp $g \circ f$**, không bị đảo ngược chuyển vị!

**Ý nghĩa hình học của Ma trận Jacobian và Định thức $|\det(J_f)|$**:
Trong lân cận nhỏ quanh điểm $x_0$, $f(x_0 + \delta) \approx f(x_0) + J_f(x_0) \delta$. Như vậy ma trận Jacobian $J_f(x_0)$ là **ánh xạ tuyến tính địa phương tốt nhất** xấp xỉ ánh xạ phi tuyến $f$ tại $x_0$. Khi $m = n$, tương tự Chương 3, trị tuyệt đối của định thức Jacobian $|\det(J_f(x_0))|$ đo **tỷ lệ co giãn thể tích vi phân cục bộ** xung quanh $x_0$: một phần tử thể tích nhỏ $dx$ bị biến đổi thành phần tử thể tích $dy = |\det(J_f(x_0))| \, dx$. Đây là công thức đổi biến tích phân bội và mật độ xác suất:

$$
p_Y(y) = p_X\bigl(f^{-1}(y)\bigr) \left|\det J_{f^{-1}}(y)\right| = \frac{p_X(x)}{\left|\det J_f(x)\right|}
$$

**Ví dụ giải tay đầy đủ (Example 5.11 trong MML — Gradient của Hàm Mất mát Bình phương Tối thiểu)**:
Xét mô hình hồi quy tuyến tính với tập dữ liệu $(x_1, y_1), \ldots, (x_N, y_N)$, ma trận đặc trưng $\Phi \in \mathbb{R}^{N \times D}$, vector nhãn $y \in \mathbb{R}^N$, và vector tham số $\theta \in \mathbb{R}^D$. Hàm mất mát là:

$$
L(\theta) = \|y - \Phi\theta\|_2^2 = \|e(\theta)\|_2^2
$$

Ta tách thành hai bước hàm hợp: $e(\theta) := y - \Phi\theta \in \mathbb{R}^N$ và $L(e) := \|e\|_2^2 = e^\top e \in \mathbb{R}$. Áp dụng quy tắc dây chuyền theo Numerator Layout:
1. $\frac{\partial L}{\partial e} = \frac{\partial (e^\top e)}{\partial e} = 2 e^\top \in \mathbb{R}^{1 \times N}$.
2. $\frac{\partial e}{\partial \theta} = \frac{\partial (y - \Phi\theta)}{\partial \theta} = -\Phi \in \mathbb{R}^{N \times D}$.
3. Nhân hai Jacobian lại với nhau (khớp hoàn toàn chiều $(1 \times N) \cdot (N \times D) = 1 \times D$):
   $$
   \frac{dL}{d\theta} = \frac{\partial L}{\partial e} \frac{\partial e}{\partial \theta} = -2 e^\top \Phi = -2(y - \Phi\theta)^\top \Phi \in \mathbb{R}^{1 \times D}
   $$
Đặt $\frac{dL}{d\theta} = 0^\top \iff \Phi^\top (y - \Phi\theta) = 0 \iff \Phi^\top \Phi \theta = \Phi^\top y$ — ta thu lại chính xác **phương trình chuẩn** đã chứng minh bằng hình học trực giao ở Chương 2!

---

## 4.3. Đạo hàm đối với Ma trận và Quy ước Layout Tử số vs. Mẫu số

Trong học sâu, tham số không chỉ là vector mà là các **ma trận trọng số** $W \in \mathbb{R}^{m \times n}$ hay tensor nhiều chiều.

### 4.3.1. Đạo hàm của Ma trận theo Vector và Ma trận theo Ma trận

Xét ma trận $A \in \mathbb{R}^{m \times n}$ là hàm của vector $x \in \mathbb{R}^p$ (hoặc ma trận $B \in \mathbb{R}^{p \times q}$). Theo Mục 5.4 của MML:
- Đạo hàm $\frac{\partial A}{\partial x}$ là một **tensor bậc 3** cỡ $m \times n \times p$ có phần tử $\left(\frac{\partial A}{\partial x}\right)_{ijk} = \frac{\partial A_{ij}}{\partial x_k}$.
- Đạo hàm $\frac{\partial A}{\partial B}$ là một **tensor bậc 4** cỡ $m \times n \times p \times q$ có phần tử $\left(\frac{\partial A}{\partial B}\right)_{ijkl} = \frac{\partial A_{ij}}{\partial B_{kl}}$.

Ta luôn có hai cách hoàn toàn tương đương để tính đạo hàm tensor này (Hình 5.7 trong MML):
1. **Tính từng lát cắt đạo hàm riêng**: Tính từng ma trận $\frac{\partial A}{\partial x_k} \in \mathbb{R}^{m \times n}$ rồi xếp chồng theo chiều thứ 3 (hoặc tính từng thành phần chỉ số $i, j, k, l$).
2. **Duỗi phẳng (Vectorization / Flattening)**: Lợi dụng đẳng cấu không gian vector $\mathbb{R}^{m \times n} \cong \mathbb{R}^{mn}$ (Định lý 1.15), duỗi $A \mapsto \tilde{a} \in \mathbb{R}^{mn}$ và $B \mapsto \tilde{b} \in \mathbb{R}^{pq}$, tính Jacobian ma trận tiêu chuẩn $\frac{\partial \tilde{a}}{\partial \tilde{b}} \in \mathbb{R}^{mn \times pq}$, rồi định dạng lại (reshape) về tensor $m \times n \times p \times q$.

**Ví dụ (Example 5.12 trong MML)**: Cho $f = A x$ với $A \in \mathbb{R}^{m \times n}$ và $x \in \mathbb{R}^n$. Tìm tensor $\frac{\partial f}{\partial A} \in \mathbb{R}^{m \times (m \times n)}$.
Viết theo tọa độ: $f_i = \sum_{l=1}^{n} A_{il} x_l$. Lấy đạo hàm riêng theo phần tử $A_{pq}$:
$$
\frac{\partial f_i}{\partial A_{pq}} = \begin{cases} x_q & \text{nếu } i = p \\ 0 & \text{nếu } i \neq p \end{cases} = \delta_{ip} x_q
$$
Biểu diễn này cực kỳ thưa (hầu hết các lát cắt bằng $0$!), vì vậy trong thực tế lập trình lan truyền ngược, ta **không bao giờ** dựng toàn bộ tensor Jacobian bậc 3 hoặc bậc 4 này trong bộ nhớ, mà nhân thẳng với vector độ nhạy ngược (VJP) như sẽ thấy ở Mục 4.5!

:::concept Giải nghĩa Kỹ thuật: Cuộc chiến Numerator Layout vs. Denominator Layout và Cách Không Bao giờ Sai Kích thước
Một nguồn gây nhầm lẫn kinh điển nhất khi đọc sách Toán học Máy (như MML) song song với bài báo Deep Learning và code PyTorch là **hai quy ước bố cục đạo hàm**:
- **Numerator Layout (Quy ước Tử số / Jacobian Layout — dùng trong MML)**: Kích thước của $\frac{\partial y}{\partial x}$ lấy **chiều tử số ($y$) làm hàng, chiều mẫu số ($x$) làm cột**.
- **Denominator Layout (Quy ước Mẫu số / Gradient Layout — dùng trong PyTorch, tối ưu hóa, Matrix Cookbook)**: Là chuyển vị của Numerator Layout — lấy **chiều mẫu số ($x$) làm hàng, chiều tử số ($y$) làm cột**.

| Biểu thức đạo hàm | Numerator Layout (MML) | Denominator Layout (PyTorch / Tối ưu) |
| :--- | :--- | :--- |
| Vô hướng theo vector: $\frac{\partial f}{\partial x}$ ($f \in \mathbb{R}, x \in \mathbb{R}^n$) | Vector hàng $1 \times n$ | Vector cột $n \times 1$ (cùng shape với $x$!) |
| Vector theo vector: $\frac{\partial f}{\partial x}$ ($f \in \mathbb{R}^m, x \in \mathbb{R}^n$) | Ma trận $m \times n$ ($J_f$) | Ma trận $n \times m$ ($J_f^\top$) |
| Vô hướng theo ma trận: $\frac{\partial f}{\partial W}$ ($f \in \mathbb{R}, W \in \mathbb{R}^{m \times n}$) | Ma trận $n \times m$ | Ma trận $m \times n$ (**cùng shape với $W$!**) |
| $\frac{\partial (a^\top x)}{\partial x}$ | $a^\top \in \mathbb{R}^{1 \times n}$ | $a \in \mathbb{R}^n$ |
| $\frac{\partial (Ax)}{\partial x}$ ($A \in \mathbb{R}^{m \times n}$) | $A \in \mathbb{R}^{m \times n}$ | $A^\top \in \mathbb{R}^{n \times m}$ |
| $\frac{\partial (x^\top A x)}{\partial x}$ | $x^\top (A + A^\top) \in \mathbb{R}^{1 \times n}$ | $(A + A^\top) x \in \mathbb{R}^n$ |
| Quy tắc dây chuyền $h(x) = g(f(x))$ | $J_h = J_g J_f$ (xuôi thứ tự) | $\nabla_x h = (\nabla_x f)(\nabla_f g)$ (đảo thứ tự) |

**Mẹo vàng không bao giờ sai dấu chuyển vị**: Với mọi đạo hàm vô hướng $\mathcal{L} \in \mathbb{R}$ theo ma trận $W \in \mathbb{R}^{m \times n}$ trong học máy, hãy dùng **phương pháp vi phân bậc nhất kết hợp Vết (Differential + Trace Method)**! Ta tính vi phân toàn phần $d\mathcal{L}$ và biến đổi bằng tính hoán vị vòng của $\text{tr}$ về dạng chuẩn tắc:
$$
d\mathcal{L} = \text{tr}\bigl( G^\top \, dW \bigr) \quad \Longrightarrow \quad \nabla_W \mathcal{L} = G \in \mathbb{R}^{m \times n} \quad (\text{cùng kích thước với } W!)
$$
Phương pháp này hoàn toàn tự nhiên, không cần nhớ công thức thuộc lòng và luôn trả về đúng ma trận gradient cùng kích thước với $W$!
:::

### 4.3.2. Các Đồng nhất thức Đạo hàm Ma trận Thiết yếu (Mục 5.5 MML)

Sử dụng kỹ thuật vi phân $d\mathcal{L} = \text{tr}(G^\top dW)$ (ở đây ta viết gradient $\nabla_W \mathcal{L}$ cùng kích thước với $W$ để thuận tiện ứng dụng học máy, đồng thời ghi chú rõ tương đương chuyển vị nếu dùng Numerator Layout):

1. **Đạo hàm hàm tuyến tính & dạng toàn phương**:
   - $\nabla_x (a^\top x) = a$; $\quad \nabla_x (x^\top A x) = (A + A^\top) x$ (rút gọn thành $2Ax$ nếu $A$ đối xứng).
   - $\nabla_W (a^\top W b) = a b^\top$ (vì $d(a^\top W b) = a^\top (dW) b = \text{tr}(b a^\top dW) = \text{tr}((a b^\top)^\top dW)$).
2. **Đạo hàm hàm Vết (Trace)**:
   - $\nabla_A \text{tr}(A B) = B^\top$ (vì $d\,\text{tr}(AB) = \text{tr}(B \, dA) = \text{tr}((B^\top)^\top dA)$).
   - $\nabla_A \text{tr}(A^\top B) = B$.
   - $\nabla_A \text{tr}(A^\top B A) = (B + B^\top) A$.
3. **Đạo hàm của Ma trận Nghịch đảo ($A^{-1}$)**:
   Từ $A A^{-1} = I$, lấy vi phân hai vế (quy tắc tích): $(dA) A^{-1} + A \, d(A^{-1}) = 0$. Nhân trái với $A^{-1}$ cho đồng nhất thức cực kỳ quan trọng:
   $$
   d(A^{-1}) = - A^{-1} (dA) A^{-1} \qquad \Longrightarrow \qquad \frac{\partial A^{-1}}{\partial t} = - A^{-1} \frac{\partial A}{\partial t} A^{-1}
   $$
4. **Đạo hàm của $\log \det(A)$ (Công thức Jacobi — nền tảng MLE của Gaussian đa biến & Gaussian Processes)**:
   Theo công thức Jacobi cho vi phân định thức, với ma trận khả nghịch $A$ (và $\det(A) > 0$):
   $$
   d(\det A) = \det(A) \, \text{tr}(A^{-1} \, dA) \implies d(\log \det A) = \frac{d(\det A)}{\det A} = \text{tr}(A^{-1} \, dA) = \text{tr}\bigl((A^{-\top})^\top dA\bigr)
   $$
   Do đó:
   $$
   \nabla_A \log \det(A) = A^{-\top} = (A^{-1})^\top
   $$
   (Nếu $A$ đối xứng SPD, chẳng hạn ma trận hiệp phương sai $\Sigma$, ta có ngay $\nabla_\Sigma \log \det(\Sigma) = \Sigma^{-1}$!)

---

## 4.4. Ma trận Hessian ($H_f$), Tuyến tính hóa & Khai triển Taylor Bậc 2

### 4.4.1. Đạo hàm Bậc hai và Ma trận Hessian

Đạo hàm bậc nhất (Gradient/Jacobian) chỉ mô tả **độ dốc** cục bộ của hàm số. Để hiểu **độ cong** (curvature) của bề mặt hàm mất mát — liệu một điểm dừng là đáy thung lũng (cực tiểu), đỉnh núi (cực đại) hay đèo yên ngựa (saddle point) — ta cần đạo hàm bậc hai.

**Định nghĩa 4.3 (Ma trận Hessian — Mục 5.7 trong MML)**: Cho hàm giá trị vô hướng hai lần khả vi $f : \mathbb{R}^n \to \mathbb{R}$. Tập hợp tất cả $n^2$ đạo hàm riêng bậc hai tạo thành **ma trận Hessian** $H_f(x) = \nabla_x^2 f(x) \in \mathbb{R}^{n \times n}$:

$$
H_f(x) := \begin{bmatrix}
\dfrac{\partial^2 f}{\partial x_1^2} & \dfrac{\partial^2 f}{\partial x_1 \partial x_2} & \cdots & \dfrac{\partial^2 f}{\partial x_1 \partial x_n} \\[10pt]
\dfrac{\partial^2 f}{\partial x_2 \partial x_1} & \dfrac{\partial^2 f}{\partial x_2^2} & \cdots & \dfrac{\partial^2 f}{\partial x_2 \partial x_n} \\[6pt]
\vdots & \vdots & \ddots & \vdots \\[6pt]
\dfrac{\partial^2 f}{\partial x_n \partial x_1} & \dfrac{\partial^2 f}{\partial x_n \partial x_2} & \cdots & \dfrac{\partial^2 f}{\partial x_n^2}
\end{bmatrix} \in \mathbb{R}^{n \times n}, \qquad (H_f)_{ij} = \frac{\partial^2 f}{\partial x_i \partial x_j}
$$

**Định lý Schwarz (Tính đối xứng của Hessian)**: Nếu mọi đạo hàm riêng bậc hai của $f$ đều liên tục tại $x$ (tức $f \in C^2$), thì thứ tự lấy đạo hàm giao hoán: $\frac{\partial^2 f}{\partial x_i \partial x_j} = \frac{\partial^2 f}{\partial x_j \partial x_i}$. Do đó **ma trận Hessian $H_f(x)$ luôn là một ma trận thực đối xứng** ($H_f = H_f^\top$). Nhờ **Định lý Phổ** (Chương 3), toàn bộ trị riêng của $H_f(x)$ đều là số thực và các vector riêng lập thành một cơ sở trực chuẩn xác định các **phương cong chính** (principal directions of curvature) của bề mặt $f$!

### 4.4.2. Tuyến tính hóa và Khai triển Taylor Đa biến Bậc 2

Cho hàm khả vi trơn $f : \mathbb{R}^D \to \mathbb{R}$, xét dịch chuyển $\delta := x - x_0 \in \mathbb{R}^D$ quanh điểm $x_0$. **Chuỗi Taylor đa biến** (Definition 5.7 trong MML) khai triển $f(x)$ dưới dạng tổng các hạng tử đa thức theo tensor tích ngoài $\delta^{\otimes k}$:

$$
f(x_0 + \delta) = \sum_{k=0}^{\infty} \frac{1}{k!} D_x^k f(x_0) \cdot \delta^{\otimes k}
$$

Cắt chuỗi ở bậc $1$ và bậc $2$ (với quy ước gradient cột $g = \nabla f(x_0) \in \mathbb{R}^D$ và Hessian $H = H_f(x_0) \in \mathbb{R}^{D \times D}$), ta thu được hai công thức xấp xỉ sống còn của tối ưu hóa:

1. **Tuyến tính hóa bậc 1 (First-order Linearization — Tiếp diện)**:
   $$
   T_1(x_0 + \delta) = f(x_0) + \nabla f(x_0)^\top \delta
   $$
2. **Xấp xỉ bậc 2 (Second-order Taylor Expansion — Mặt Paraboloid tiếp xúc)**:
   $$
   T_2(x_0 + \delta) = f(x_0) + \nabla f(x_0)^\top \delta + \frac{1}{2} \delta^\top H_f(x_0) \delta
   $$

**Ví dụ giải tay (Example 5.15 trong MML)**: Khai triển Taylor hàm $f(x, y) = x^2 + 2xy + y^3$ quanh điểm $x_0 = [1, 2]^\top$.
- Giá trị hàm: $f(1, 2) = 1 + 4 + 8 = 13$.
- Gradient bậc nhất: $\nabla f(x, y) = \begin{bmatrix} 2x + 2y \\ 2x + 3y^2 \end{bmatrix} \implies \nabla f(1, 2) = \begin{bmatrix} 6 \\ 14 \end{bmatrix}$.
- Ma trận Hessian bậc hai: $H_f(x, y) = \begin{bmatrix} 2 & 2 \\ 2 & 6y \end{bmatrix} \implies H_f(1, 2) = \begin{bmatrix} 2 & 2 \\ 2 & 12 \end{bmatrix}$.
- Đạo hàm bậc ba duy nhất khác $0$ là $\frac{\partial^3 f}{\partial y^3} = 6$.
Đặt $\delta = [\delta_x, \delta_y]^\top = [x - 1, y - 2]^\top$, khai triển Taylor bậc 2 là:
$$
T_2(x, y) = 13 + 6\delta_x + 14\delta_y + \frac{1}{2} \begin{bmatrix} \delta_x & \delta_y \end{bmatrix} \begin{bmatrix} 2 & 2 \\ 2 & 12 \end{bmatrix} \begin{bmatrix} \delta_x \\ \delta_y \end{bmatrix} = 13 + 6\delta_x + 14\delta_y + \delta_x^2 + 2\delta_x\delta_y + 6\delta_y^2
$$
(Cộng thêm số hạng bậc 3 là $\frac{6}{3!} \delta_y^3 = \delta_y^3$ ta thu lại chính xác tuyệt đối $f(x, y)$ vì $f$ là đa thức bậc 3!)

**Ứng dụng trực tiếp vào Phương pháp Newton**: Giả sử $H_f(x_0)$ là ma trận SPD. Để tìm bước dịch $\delta^*$ tối thiểu hóa xấp xỉ bậc hai $T_2(x_0 + \delta)$, ta lấy đạo hàm theo $\delta$ và cho bằng $0$:
$$
\nabla_\delta T_2(x_0 + \delta) = \nabla f(x_0) + H_f(x_0) \delta = 0 \implies \delta^* = - H_f(x_0)^{-1} \nabla f(x_0)
$$
Đây chính là **bước nhảy Newton** (Newton's step) với tốc độ hội tụ bậc hai (quadratic convergence) quanh cực tiểu — mạnh hơn rất nhiều so với Gradient Descent bậc nhất, nhưng đòi hỏi lưu và giải hệ kích thước $N \times N$ với ma trận Hessian!

:::concept Giải nghĩa Kỹ thuật: Điểm Yên ngựa (Saddle Points) trong Không gian Triệu Chiều và Vai trò của Ma trận Hessian
Tại một điểm dừng (critical point) $x^*$ thỏa mãn $\nabla f(x^*) = 0$, khai triển Taylor bậc 2 rút gọn thành $f(x^* + \delta) - f(x^*) \approx \frac{1}{2} \delta^\top H_f(x^*) \delta$. Nhờ phân rã phổ $H_f(x^*) = Q \Lambda Q^\top$:
- **Mọi $\lambda_i > 0$ ($H_f$ là SPD)**: Hàm cong lên theo mọi hướng $\implies x^*$ là **cực tiểu địa phương nghiêm ngặt**.
- **Mọi $\lambda_i < 0$ ($H_f$ âm xác định)**: Hàm cong xuống theo mọi hướng $\implies x^*$ là **cực đại địa phương nghiêm ngặt**.
- **Vừa có $\lambda_i > 0$ vừa có $\lambda_j < 0$ ($H_f$ bất định)**: Hàm cong lên theo một số trục và cong xuống theo các trục khác $\implies x^*$ là **điểm yên ngựa (saddle point)**.

Một phát hiện toán học làm thay đổi cách nhìn về Deep Learning (Dauphin et al., 2014): nếu dấu của $N$ trị riêng Hessian phân bố ngẫu nhiên độc lập tại một điểm dừng, xác suất để **tất cả $N$ trị riêng cùng dương** (tạo ra một cực tiểu địa phương xấu) chỉ là $2^{-N}$ — tiệm cận **bằng 0** khi $N = 10^9$! Do đó, chướng ngại chính khiến quá trình huấn luyện mạng sâu bị chậm lại **không phải là cực tiểu địa phương**, mà là các **vùng bằng phẳng quanh điểm yên ngựa** nơi gradient rất nhỏ và nhiều trị riêng Hessian gần $0$. Nhiễu ngẫu nhiên của SGD và quán tính (Momentum / Adam) giúp quỹ đạo tối ưu dễ dàng trượt khỏi phương cong âm ($\lambda_j < 0$) của điểm yên ngựa!
:::

---

## 4.5. Giải phẫu Toán học: Lan truyền Ngược (Backpropagation) & Vi phân Tự động (Automatic Differentiation)

### 4.5.1. Ba Phương pháp Tính Đạo hàm trên Máy tính

Khi lập trình huấn luyện một mạng nơ-ron sâu, ta có thể nghĩ đến ba cách tính đạo hàm, nhưng chỉ **một** cách khả thi ở quy mô lớn:

1. **Vi phân số (Numerical Differentiation — Sai phân hữu hạn)**: Xấp xỉ $\frac{\partial f}{\partial x_i} \approx \frac{f(x + h e_i) - f(x - h e_i)}{2h}$. Phương pháp này chịu đồng thời sai số cắt cụt ($O(h^2)$) và sai số triệt tiêu dấu phẩy động khi $h$ quá nhỏ, đồng thời đòi hỏi **$2N$ lần chạy hàm** để tính đủ $N$ đạo hàm riêng — hoàn toàn bất khả thi khi $N = 10^9$! Nó chỉ được dùng để kiểm thử đơn vị (*gradient checking*) trên mô hình đồ chơi nhỏ.
2. **Vi phân ký hiệu (Symbolic Differentiation — SymPy/Mathematica)**: Biến đổi công thức đại số thành biểu thức đóng. Khi áp dụng quy tắc tích và dây chuyền lặp lại qua hàng chục tầng mạng, biểu thức đạo hàm bị **bùng nổ độ dài theo hàm mũ** (*expression swell*), lặp đi lặp lại vô số phép tính con giống hệt nhau.
3. **Vi phân Tự động (Automatic Differentiation — AD)**: Không xấp xỉ số, không bung công thức ký hiệu! AD phân rã chương trình máy tính thành một **đồ thị có hướng không chu trình (DAG — Computation Graph)** gồm các phép toán sơ cấp ($+, \times, \exp, \sin, \text{matmul}, \text{ReLU}, \ldots$) đã biết công thức đạo hàm cục bộ chính xác, rồi áp dụng **quy tắc dây chuyền số học** ngay trên các giá trị trung gian đã lưu. AD đạt **độ chính xác tuyệt đối tới giới hạn máy (machine precision)** và loại bỏ hoàn toàn phép tính trùng lặp!

### 4.5.2. Đồ thị Tính toán và Ví dụ Giải phẫu (Example 5.14 trong MML)

Xét hàm phức hợp sau (Example 5.14 trong MML):

$$
f(x) = \sqrt{x^2 + \exp(x^2)} + \cos\bigl(x^2 + \exp(x^2)\bigr)
$$

Ta phân rã $f(x)$ thành chuỗi các biến trung gian (intermediate variables) $a, b, c, d, e, f$ tạo thành một đồ thị tính toán DAG:

$$
\begin{aligned}
a &= x^2, & b &= \exp(a), & c &= a + b \\
d &= \sqrt{c}, & e &= \cos(c), & f &= d + e
\end{aligned}
$$

```text
                       +---> [ exp(.) ] ---> b ---+
                       |                          v
  x ---> [ (.)^2 ] ---> a ---------------------> [ + ] ---> c ---+---> [ sqrt(.) ] ---> d ---+
                                                                 |                           v
                                                                 +---> [ cos(.)  ] ---> e -> [ + ] ---> f
```

**Bước 1 — Lan truyền xuôi (Forward Pass)**: Đánh giá lần lượt từ trái sang phải và lưu lại giá trị $a, b, c, d, e, f$, đồng thời biết sẵn các đạo hàm cục bộ dọc từng cung đồ thị:

$$
\frac{\partial a}{\partial x} = 2x, \quad \frac{\partial b}{\partial a} = e^a, \quad \frac{\partial c}{\partial a} = \frac{\partial c}{\partial b} = 1, \quad \frac{\partial d}{\partial c} = \frac{1}{2\sqrt{c}}, \quad \frac{\partial e}{\partial c} = -\sin(c), \quad \frac{\partial f}{\partial d} = \frac{\partial f}{\partial e} = 1
$$

**Bước 2 — Lan truyền ngược (Reverse Pass — Backpropagation)**: Định nghĩa **biến liên hợp** (adjoint / sensitivity) của mỗi nút trung gian $u$ là $\bar{u} := \frac{\partial f}{\partial u}$. Ta khởi tạo $\bar{f} = \frac{\partial f}{\partial f} = 1$, rồi đi ngược thứ tự tô-pô từ đầu ra $f$ về đầu vào $x$. Theo quy tắc dây chuyền đa biến, tại **mọi nút phân nhánh** (như nút $c$ đi tới cả $d$ và $e$, hay nút $a$ đi tới cả $b$ và $c$), ta **cộng tổng tất cả các luồng gradient quay về từ các nút con**:

$$
\begin{aligned}
\bar{d} &= \bar{f} \cdot \frac{\partial f}{\partial d} = 1 \cdot 1 = 1 \\
\bar{e} &= \bar{f} \cdot \frac{\partial f}{\partial e} = 1 \cdot 1 = 1 \\
\bar{c} &= \bar{d} \cdot \frac{\partial d}{\partial c} + \bar{e} \cdot \frac{\partial e}{\partial c} = \frac{1}{2\sqrt{c}} - \sin(c) \\
\bar{b} &= \bar{c} \cdot \frac{\partial c}{\partial b} = \bar{c} \\
\bar{a} &= \bar{b} \cdot \frac{\partial b}{\partial a} + \bar{c} \cdot \frac{\partial c}{\partial a} = \bar{c} \cdot e^a + \bar{c} = \bar{c}(1 + e^a) \\
\bar{x} &= \bar{a} \cdot \frac{\partial a}{\partial x} = 2x \, \bar{a}
\end{aligned}
$$

Tổng quát cho mọi đồ thị tính toán DAG với các nút theo thứ tự tô-pô $x_1, \ldots, x_T$ (với $x_T = f$), công thức nền tảng của **Reverse-Mode AD** là:

$$
\bar{x}_i = \frac{\partial f}{\partial x_i} = \sum_{j \in \text{Ch}(x_i)} \bar{x}_j \, \frac{\partial x_j}{\partial x_i}
$$

trong đó $\text{Ch}(x_i)$ là tập các nút con sử dụng trực tiếp $x_i$ làm đầu vào.

### 4.5.3. So sánh Chi phí: Forward-Mode AD (JVP) vs. Reverse-Mode AD (VJP)

Xét một hàm hợp gồm $L$ tầng biến đổi $y = f_L(f_{L-1}(\cdots f_1(x)\cdots))$ với đầu vào $x \in \mathbb{R}^n$ và đầu ra $y \in \mathbb{R}^m$. Theo quy tắc dây chuyền ma trận, Jacobian toàn phần là một chuỗi tích ma trận:

$$
J = J_L \cdot J_{L-1} \cdots J_2 \cdot J_1 \in \mathbb{R}^{m \times n}
$$

Nhờ **tính kết hợp của phép nhân ma trận** (Chương 1), ta có hai cách ngoặc đơn cực trị để đánh giá chuỗi tích này — tương ứng chính xác với hai chế độ AD:

1. **Forward-Mode AD (Chế độ Xuôi — Ngoặc từ phải sang trái)**:
   Chọn một **vector hướng tiếp tuyến** (tangent vector) $\dot{x} \in \mathbb{R}^n$ và lan truyền **Jacobian–Vector Product (JVP)** cùng chiều dữ liệu xuôi:
   $$
   \dot{y} = J_L \Bigl( J_{L-1} \cdots \bigl( J_2 (J_1 \dot{x}) \bigr) \cdots \Bigr) = J \dot{x} \in \mathbb{R}^m
   $$
   Mỗi lượt chạy tính được **đúng 1 cột** của ma trận $J$ (khi chọn $\dot{x} = e_j$).
   - **Chi phí tính toàn bộ $J$**: Cần **$n$ lượt chạy xuôi** $\implies O(n) \times \text{cost}(f)$.
   - **Chi phí bộ nhớ**: Cực thấp $O(1)$ theo chiều sâu (không cần lưu các activation trung gian cũ!).

2. **Reverse-Mode AD / Backpropagation (Chế độ Ngược — Ngoặc từ trái sang phải)**:
   Chọn một **vector hướng đối tiếp tuyến** (cotangent vector) $\bar{y}^\top \in \mathbb{R}^{1 \times m}$ và lan truyền **Vector–Jacobian Product (VJP)** ngược chiều dữ liệu:
   $$
   \bar{x}^\top = \Bigl( \cdots \bigl( (\bar{y}^\top J_L) J_{L-1} \bigr) \cdots J_2 \Bigr) J_1 = \bar{y}^\top J \in \mathbb{R}^{1 \times n}
   $$
   Mỗi lượt chạy tính được **đúng 1 hàng** của ma trận $J$ (khi chọn $\bar{y} = e_i$).
   - **Chi phí tính toàn bộ $J$**: Cần **$m$ lượt chạy ngược** $\implies O(m) \times \text{cost}(f)$.
   - **Chi phí bộ nhớ**: Phải lưu toàn bộ các biến trung gian (activations) của lượt xuôi trong bộ nhớ để đánh giá $J_l$ ở lượt ngược $\implies O(L)$ bộ nhớ!

:::concept Giải nghĩa Kỹ thuật: Forward-Mode (JVP / Số Đối ngẫu) vs. Reverse-Mode (VJP / Backprop) — Vì sao m = 1 << n quyết định tất cả?
Trong học sâu hiện đại, hàm mất mát là một ánh xạ từ không gian tham số khổng lồ xuống **đúng một số vô hướng**:
$$
\mathcal{L} : \mathbb{R}^N \to \mathbb{R}, \qquad N \in [10^7, 10^{12}], \quad m = 1
$$
- Nếu dùng **Forward-Mode AD**: Để tính đủ gradient $\nabla_\theta \mathcal{L}$ (1 hàng, $N$ cột), ta phải thực hiện **$N = 10^{11}$ lượt lan truyền xuôi** — cần hàng trăm năm trên siêu máy tính chỉ cho **một** bước cập nhật trọng số!
- Nếu dùng **Reverse-Mode AD (Backpropagation)**: Vì $m = 1$, ta đặt $\bar{y} = 1$ và chỉ cần **1 lượt xuôi + 1 lượt ngược** duy nhất! Theo **Định lý Baur–Strassen (1983)**, tổng số phép toán số học để tính đồng thời hàm $f$ và toàn bộ $N$ đạo hàm riêng trong Reverse-Mode không bao giờ vượt quá một hằng số nhỏ ($\le 5\times$, thực tế trong Deep Learning khoảng $2\text{--}3\times$) chi phí đánh giá $f$!

Ngược lại, khi $n \ll m$ (ví dụ tính đạo hàm của quỹ đạo mô phỏng vật lý 1 triệu chiều theo $3$ tham số ban đầu, hoặc tính **Jacobian–Vector Product** trong bài toán tính **Hessian–Vector Product** $Hv = \nabla (\nabla f(x)^\top v)$ bằng kết hợp Forward-over-Reverse), **Forward-Mode AD** lại áp đảo hoàn toàn vì không tốn bộ nhớ lưu tape và có thể cài đặt cực gọn bằng **Số Đối ngẫu (Dual Numbers)** $x + \dot{x}\varepsilon$ với quy ước đại số $\varepsilon^2 = 0$:
$$
f(x + \dot{x}\varepsilon) = f(x) + f'(x)\dot{x}\,\varepsilon
$$
:::

### 4.5.4. Giải phẫu VJP của một Tầng Mạng Nơ-ron (Affine + Kích hoạt)

Xét tầng $l$ trong mạng nơ-ron: $z = W x + b$ ($W \in \mathbb{R}^{d_{\text{out}} \times d_{\text{in}}}$, $x \in \mathbb{R}^{d_{\text{in}}}$, $b \in \mathbb{R}^{d_{\text{out}}}$) và $a = \sigma(z)$ (hàm kích hoạt theo từng phần tử như ReLU/GELU). Giả sử từ các tầng sau ta đã nhận được gradient ngược $\bar{a} = \nabla_a \mathcal{L} \in \mathbb{R}^{d_{\text{out}}}$ (quy ước Denominator / PyTorch để khớp shape). Ta cần ba VJP cục bộ mà **không bao giờ dựng tensor Jacobian bậc 3**:

1. **Qua hàm kích hoạt**: $\delta := \nabla_z \mathcal{L} = \bar{a} \odot \sigma'(z) \in \mathbb{R}^{d_{\text{out}}}$ (nhân từng phần tử Hadamard).
2. **VJP theo trọng số $W$ và bias $b$**: Dùng thủ thuật vi phân + vết ($dz = (dW) x + W(dx) + db$):
   $$
   d\mathcal{L} = \delta^\top dz = \delta^\top (dW) x + \delta^\top W dx + \delta^\top db = \text{tr}\bigl((x \delta^\top) dW\bigr) + (W^\top \delta)^\top dx + \delta^\top db
   $$
   Đọc trực tiếp ngay ba công thức cốt lõi của toàn bộ thuật toán Backpropagation:
   $$
   \nabla_W \mathcal{L} = \delta x^\top \in \mathbb{R}^{d_{\text{out}} \times d_{\text{in}}}, \qquad \nabla_b \mathcal{L} = \delta \in \mathbb{R}^{d_{\text{out}}}, \qquad \nabla_x \mathcal{L} = W^\top \delta \in \mathbb{R}^{d_{\text{in}}}
   $$
Hãy chú ý vẻ đẹp của công thức đầu tiên $\nabla_W \mathcal{L} = \delta x^\top$: **để tính gradient của trọng số $W$, ta bắt buộc phải giữ lại vector kích hoạt đầu vào $x$ từ lượt lan truyền xuôi!** Chính yêu cầu tưởng chừng nhỏ bé này là nguồn gốc của toàn bộ bài toán quản lý VRAM và kỹ thuật Activation Checkpointing ở kỷ nguyên LLM!

---

## 4.6. Thực hành kiểm chứng bằng Python: Tự viết Micro-Autograd (Reverse-Mode) & Dual Numbers (Forward-Mode)

Đoạn mã thuần Python/NumPy dưới đây xây dựng đồng thời một **động cơ Reverse-Mode AD hoàn chỉnh** (chạy trực tiếp đồ thị tính toán của Example 5.14 trong MML), một lớp **Dual Number cho Forward-Mode AD**, và đối chiếu cả hai với **sai phân trung tâm** để chứng minh độ chính xác tới 15 chữ số thập phân!

```python
import math
import numpy as np

# ==============================================================================
# 1. REVERSE-MODE AD (Backpropagation trên Computation Graph — giống micrograd)
# ==============================================================================
class Value:
    def __init__(self, data, parents=()):
        self.data = float(data)
        self.grad = 0.0
        self._backward = lambda: None
        self._parents = set(parents)

    def __add__(self, other):
        other = other if isinstance(other, Value) else Value(other)
        out = Value(self.data + other.data, (self, other))
        def _backward():
            self.grad += 1.0 * out.grad
            other.grad += 1.0 * out.grad
        out._backward = _backward
        return out

    def __mul__(self, other):
        other = other if isinstance(other, Value) else Value(other)
        out = Value(self.data * other.data, (self, other))
        def _backward():
            self.grad += other.data * out.grad
            other.grad += self.data * out.grad
        out._backward = _backward
        return out

    def exp(self):
        e = math.exp(self.data)
        out = Value(e, (self,))
        def _backward():
            self.grad += e * out.grad
        out._backward = _backward
        return out

    def sqrt(self):
        s = math.sqrt(self.data)
        out = Value(s, (self,))
        def _backward():
            self.grad += (0.5 / s) * out.grad
        out._backward = _backward
        return out

    def cos(self):
        out = Value(math.cos(self.data), (self,))
        def _backward():
            self.grad += (-math.sin(self.data)) * out.grad
        out._backward = _backward
        return out

    def backward(self):
        # Sắp xếp tô-pô đồ thị tính toán (DAG)
        topo, visited = [], set()
        def dfs(v):
            if v not in visited:
                visited.add(v)
                for p in v._parents:
                    dfs(p)
                topo.append(v)
        dfs(self)
        self.grad = 1.0  # Khởi tạo adjoint df/df = 1
        for node in reversed(topo):
            node._backward()

# ==============================================================================
# 2. FORWARD-MODE AD bằng Số Đối ngẫu (Dual Numbers: val + eps * der, eps^2 = 0)
# ==============================================================================
class Dual:
    def __init__(self, val, der=0.0):
        self.val = float(val)
        self.der = float(der)

    def __add__(self, o):
        return Dual(self.val + o.val, self.der + o.der)

    def __mul__(self, o):
        return Dual(self.val * o.val, self.val * o.der + self.der * o.val)

    def exp(self):
        e = math.exp(self.val)
        return Dual(e, e * self.der)

    def sqrt(self):
        s = math.sqrt(self.val)
        return Dual(s, self.der / (2.0 * s))

    def cos(self):
        return Dual(math.cos(self.val), -math.sin(self.val) * self.der)

def mml_example_5_14(x):
    """f(x) = sqrt(x^2 + exp(x^2)) + cos(x^2 + exp(x^2)) (Example 5.14 MML)."""
    a = x * x
    b = a.exp()
    c = a + b
    d = c.sqrt()
    e = c.cos()
    return d + e

x0 = 1.3

# Chạy Reverse-mode AD
x_rev = Value(x0)
f_rev = mml_example_5_14(x_rev)
f_rev.backward()

# Chạy Forward-mode AD (đặt tangent dx/dx = 1.0)
f_fwd = mml_example_5_14(Dual(x0, 1.0))

# Kiểm tra bằng sai phân trung tâm O(h^2)
f_raw = lambda t: math.sqrt(t*t + math.exp(t*t)) + math.cos(t*t + math.exp(t*t))
h = 1e-6
grad_num = (f_raw(x0 + h) - f_raw(x0 - h)) / (2.0 * h)

print(f"Giá trị f({x0})           = {f_rev.data:.12f}")
print(f"Reverse-mode AD df/dx     = {x_rev.grad:.12f}")
print(f"Forward-mode AD (Dual)    = {f_fwd.der:.12f}")
print(f"Central Finite Diff (h=1e-6) = {grad_num:.12f}")
assert abs(x_rev.grad - f_fwd.der) < 1e-14
assert abs(x_rev.grad - grad_num) < 1e-8
```

---

:::modern2026 Tiến hóa của Automatic Differentiation năm 2026: Compiler-Level Autodiff (JAX, PyTorch 2 AOTAutograd / torch.compile) & Activation Checkpointing | status=evolved
Nền tảng toán học của Reverse-Mode AD (quy tắc dây chuyền VJP trên đồ thị tính toán) vẫn hoàn toàn bất biến, nhưng **cách hệ thống phần mềm thực thi AD năm 2026 đã tiến hóa hoàn toàn** so với mô hình "đồ thị động từng toán tử" (eager tape-based autograd) thời sách MML xuất bản năm 2020:

1. **Compiler-Level Autodiff trong JAX (`jax.grad`, `jax.vjp`, `jax.jvp`, XLA)**:
   Thay vì ghi lại lịch sử từng phép toán ở runtime bằng Python, **JAX** xem phép lấy đạo hàm là một **biến đổi hàm thuần bậc cao** trên biểu diễn trung gian tĩnh **Jaxpr**. Trình biên dịch **XLA (Accelerated Linear Algebra)** nhìn thấy trọn vẹn cả đồ thị xuôi và đồ thị ngược trước khi chạy, từ đó hợp nhất hàng chục phép toán từng phần tử (ví dụ RMSNorm + SwiGLU + Residual) thành một GPU kernel duy nhất để tránh ghi/đọc bộ nhớ HBM trung gian. Hơn nữa, JAX cho phép lồng ghép tự do `jvp` và `vjp` (Forward-over-Reverse AD) để tính chính xác **tích Hessian–Vector (HVP)** $H_f(x) v = \nabla(\nabla f(x)^\top v)$ chỉ với chi phí $O(1)$ lần truyền — không bao giờ cần lưu ma trận Hessian $N \times N$!

2. **PyTorch 2 (`torch.compile`, TorchDynamo, AOTAutograd & TorchInductor)**:
   PyTorch 2 đã giải quyết bài toán cố hữu "Python linh hoạt nhưng eager mode quá chậm" bằng ngăn xếp biên dịch 3 tầng:
   - **TorchDynamo** chặn bytecode Python ở runtime để trích xuất đồ thị tính toán sạch (FX Graph) mà không đòi hỏi người dùng viết lại code.
   - **AOTAutograd (Ahead-of-Time Autograd)** sinh trước toàn bộ đồ thị ngược (*joint forward-backward graph*) ngay tại thời điểm biên dịch, sau đó chạy thuật toán **Min-Cut Partitioner** (cắt cực tiểu trên đồ thị DAG) để tự động tối ưu phân chia: những tensor trung gian nào tốn nhiều FLOPs (như matmul) sẽ được giữ lại, còn những phép toán rẻ nhưng tốn VRAM (như kích hoạt, broadcast, ép kiểu) sẽ tự động bị đẩy sang tính lại ở lượt ngược!
   - **TorchInductor** biên dịch cả đồ thị xuôi và ngược đó thành mã GPU **OpenAI Triton** tối ưu cấp thanh ghi và SRAM.

3. **Activation Checkpointing (Đánh đổi FLOPs lấy VRAM) và FlashAttention**:
   Như đã chỉ ra ở Mục 4.5.4, điểm yếu chí mạng của Reverse-Mode AD là bộ nhớ lưu activation tăng tuyến tính $O(L \cdot B \cdot S \cdot d)$ theo số tầng $L$, kích thước lô $B$ và độ dài ngữ cảnh $S$. Để huấn luyện các mô hình LLM hàng trăm tỷ tham số với cửa sổ ngữ cảnh 128K+ token trên GPU có VRAM hữu hạn (H100 80GB / B200 192GB):
   - **Activation Checkpointing (Gradient Checkpointing)** chỉ lưu trữ trạng thái đầu vào ở các nút mốc (chẳng hạn đầu mỗi Transformer block, hay cách quãng $\sqrt{L}$ tầng) và **xóa bỏ** toàn bộ activation bên trong khối trong pha xuôi. Khi lượt ngược quay lại khối đó, hệ thống chạy lại nhanh một lượt xuôi cục bộ để tái tạo activation cần thiết cho VJP — giảm bộ nhớ từ $O(L)$ xuống $O(\sqrt{L})$ với cái giá chỉ thêm khoảng **33% tổng thời gian tính toán** (1 lượt forward phụ trên tổng $1\text{ forward} + 2\text{ backward}$).
   - Kỹ thuật **Selective Activation Checkpointing** (Megatron-Core, FSDP2) và **FlashAttention-2/3** đưa ý tưởng này lên đỉnh cao: trong FlashAttention, ma trận trọng số chú ý $S \times S$ **không bao giờ được lưu ra HBM** trong pha xuôi; thay vào đó, pha ngược đọc lại hai thống kê chuẩn hóa nhỏ gọn $(m, \ell)$ và tái tính toán ngay khối Attention trên SRAM cực nhanh của GPU — chuyển bài toán từ tắc nghẽn bộ nhớ $O(S^2)$ xuống $O(S)$ đồng thời chạy **nhanh hơn** bản lưu đầy đủ!
:::

---

## Tóm tắt Chương 4

1. **Gradient & Ma trận Jacobian**: Gradient $\nabla_x f$ chỉ phương tăng nhanh nhất của hàm vô hướng $f : \mathbb{R}^n \to \mathbb{R}$ và vuông góc với mặt đồng mức. Ma trận Jacobian $J_f \in \mathbb{R}^{m \times n}$ ($(J_f)_{ij} = \partial f_i / \partial x_j$ theo Numerator Layout) là xấp xỉ tuyến tính địa phương tốt nhất của $f : \mathbb{R}^n \to \mathbb{R}^m$, biến quy tắc dây chuyền hàm hợp thành phép nhân ma trận $J_{g \circ f} = J_g \cdot J_f$.
2. **Đạo hàm Ma trận & Layout**: Cần nhất quán giữa Numerator Layout (MML) và Denominator Layout (PyTorch/tối ưu hóa). Phương pháp vi phân kết hợp Vết $d\mathcal{L} = \text{tr}(G^\top dW) \implies \nabla_W \mathcal{L} = G$ giúp suy diễn chính xác $\nabla_A \log\det(A) = A^{-\top}$, $d(A^{-1}) = -A^{-1}(dA)A^{-1}$, và các công thức VJP tầng mạng nơ-ron.
3. **Ma trận Hessian & Khai triển Taylor Bậc 2**: Ma trận Hessian đối xứng $H_f(x) = \nabla_x^2 f(x)$ mã hóa độ cong địa phương trong khai triển Taylor bậc hai $f(x_0 + \delta) \approx f(x_0) + \nabla f(x_0)^\top \delta + \frac{1}{2} \delta^\top H_f(x_0) \delta$, là cơ sở của phương pháp Newton và phân tích điểm yên ngựa trong học sâu.
4. **Automatic Differentiation (Forward vs. Reverse)**: AD tính đạo hàm chính xác tới giới hạn máy trên đồ thị tính toán DAG. Forward-mode (JVP) tốn $O(n)$ lượt và $O(1)$ bộ nhớ; Reverse-mode (VJP / Backpropagation) tốn $O(m)$ lượt và $O(L)$ bộ nhớ — cực kỳ tối ưu cho học sâu ($m = 1 \ll n$) và ngày nay được tự động tối ưu bộ nhớ/FLOPs ở cấp trình biên dịch bởi JAX/XLA, PyTorch `AOTAutograd`/`torch.compile` và Activation Checkpointing.
