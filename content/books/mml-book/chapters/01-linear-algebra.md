# Chương 1: Đại số Tuyến tính — Hệ Phương trình, Không gian Vector, Cơ sở & Ánh xạ Tuyến tính

Đại số tuyến tính (Linear Algebra) là ngôn ngữ cấu trúc của toàn bộ học máy hiện đại. Mọi tập dữ liệu bảng, ảnh số, chuỗi nhúng văn bản (token embeddings), trọng số mạng nơ-ron hay phép biến đổi đặc trưng đều được biểu diễn dưới dạng vector và ma trận. Chương này trình bày trọn vẹn nền tảng của Chương 2 trong giáo trình *Mathematics for Machine Learning* (Deisenroth, Faisal, Ong — Cambridge University Press), đi từ bài toán cụ thể nhất là giải hệ phương trình tuyến tính bằng phép khử Gauss, vươn lên cấu trúc trừu tượng của không gian vector, độc lập tuyến tính, cơ sở và hạng ma trận, để rồi hợp nhất mọi khái niệm thông qua ánh xạ tuyến tính, định lý đổi cơ sở và không gian Affine.

---

## 1.1. Hệ Phương trình Tuyến tính và Diễn giải Hình học

Nhiều bài toán trong khoa học dữ liệu và kỹ thuật có thể quy về việc tìm một tập các ẩn số $x_1, \ldots, x_n \in \mathbb{R}$ thỏa mãn đồng thời $m$ ràng buộc tuyến tính. Một **hệ phương trình tuyến tính** (system of linear equations) tổng quát có dạng:

$$
\begin{aligned}
a_{11} x_1 + a_{12} x_2 + \cdots + a_{1n} x_n &= b_1 \\
a_{21} x_1 + a_{22} x_2 + \cdots + a_{2n} x_n &= b_2 \\
&\;\;\vdots \\
a_{m1} x_1 + a_{m2} x_2 + \cdots + a_{mn} x_n &= b_m
\end{aligned}
$$

trong đó $a_{ij} \in \mathbb{R}$ là các hệ số đã biết, $b_i \in \mathbb{R}$ là các vế phải đã biết, và $x_1, \ldots, x_n \in \mathbb{R}$ là các biến cần tìm. Bộ giá trị $(x_1, \ldots, x_n)$ thỏa mãn đồng thời cả $m$ phương trình được gọi là một **nghiệm** (solution) của hệ.

Xét hai ví dụ kinh điển minh họa ba kịch bản duy nhất có thể xảy ra với tập nghiệm của một hệ phương trình tuyến tính trên trường số thực $\mathbb{R}$:

1. **Vô nghiệm (No solution)**: Xét hệ gồm ba phương trình với hai ẩn $x_1, x_2$:
   $$
   \begin{cases}
   x_1 + x_2 = 3 \\
   x_1 + 2x_2 = 5 \\
   x_1 + 3x_2 = 8
   \end{cases}
   $$
   Từ hai phương trình đầu ta thu được nghiệm duy nhất $x_1 = 1, x_2 = 2$. Tuy nhiên, thay vào phương trình thứ ba ta có $1 + 3(2) = 7 \neq 8$, dẫn tới mâu thuẫn. Do đó hệ vô nghiệm.

2. **Nghiệm duy nhất (Unique solution)**: Nếu sửa phương trình thứ ba thành $x_1 + 3x_2 = 7$, hoặc đơn giản xét hệ:
   $$
   \begin{cases}
   4x_1 + 4x_2 = 5 \\
   2x_1 - 4x_2 = 1
   \end{cases}
   $$
   Cộng hai phương trình theo vế ta được $6x_1 = 6 \Rightarrow x_1 = 1$, thay ngược lại thu được $x_2 = \frac{1}{4}$. Đây là nghiệm duy nhất.

3. **Vô số nghiệm (Infinitely many solutions)**: Xét hệ có số ẩn lớn hơn số phương trình độc lập:
   $$
   \begin{cases}
   x_1 + x_2 + x_3 = 3 \\
   x_1 - x_2 + 2x_3 = 2 \\
   2x_1 + 3x_3 = 5
   \end{cases}
   $$
   Phương trình thứ ba chính là tổng của hai phương trình đầu nên không mang thông tin ràng buộc mới. Đặt $x_3 = \lambda \in \mathbb{R}$ là tham số tự do, ta giải được $x_1 = \frac{5}{2} - \frac{3}{2}\lambda$ và $x_2 = \frac{1}{2} + \frac{1}{2}\lambda$. Tập nghiệm là một đường thẳng trong $\mathbb{R}^3$.

**Diễn giải hình học**: Mỗi phương trình tuyến tính $a_{i1}x_1 + \cdots + a_{in}x_n = b_i$ định nghĩa một **siêu phẳng** (hyperplane) trong $\mathbb{R}^n$ (là một đường thẳng trong $\mathbb{R}^2$, một mặt phẳng trong $\mathbb{R}^3$). Tập nghiệm của hệ phương trình chính là **giao điểm** của tất cả $m$ siêu phẳng đó. Ba trường hợp vô nghiệm, nghiệm duy nhất và vô số nghiệm tương ứng trực tiếp với việc các siêu phẳng song song/lệch nhau không cùng cắt tại một điểm, cắt nhau tại đúng một điểm duy nhất, hoặc giao nhau dọc theo một đường thẳng, mặt phẳng hay không gian con nhiều chiều hơn. Lưu ý rằng một hệ phương trình tuyến tính trên $\mathbb{R}$ **không bao giờ** có đúng 2 hay 3 nghiệm hữu hạn: nếu tồn tại hai nghiệm phân biệt $x^{(1)}$ và $x^{(2)}$, thì mọi tổ hợp affine $(1-t)x^{(1)} + t x^{(2)}$ với $t \in \mathbb{R}$ đều là nghiệm của hệ.

---

## 1.2. Ma trận, Phép toán Đại số và Ma trận Nghịch đảo

Để biểu diễn hệ phương trình tuyến tính một cách cô đọng và cho phép xây dựng các thuật toán tính toán tổng quát, ta nhóm các hệ số $a_{ij}$ vào một cấu trúc bảng chữ nhật gọi là **ma trận** (matrix).

**Định nghĩa 1.1 (Ma trận)**: Với $m, n \in \mathbb{N}^*$, một **ma trận thực cỡ $(m, n)$** (hay $m \times n$) là một bảng chữ nhật gồm $m$ hàng và $n$ cột các số thực $a_{ij} \in \mathbb{R}$ ($1 \le i \le m$, $1 \le j \le n$):

$$
A = \begin{bmatrix}
a_{11} & a_{12} & \cdots & a_{1n} \\
a_{21} & a_{22} & \cdots & a_{2n} \\
\vdots & \vdots & \ddots & \vdots \\
a_{m1} & a_{m2} & \cdots & a_{mn}
\end{bmatrix} \in \mathbb{R}^{m \times n}
$$

Theo quy ước chuẩn, chỉ số đầu tiên $i$ luôn chỉ **hàng** (row) và chỉ số thứ hai $j$ luôn chỉ **cột** (column). Tập hợp toàn bộ các ma trận thực cỡ $m \times n$ được ký hiệu là $\mathbb{R}^{m \times n}$. Một vector cột $x \in \mathbb{R}^n$ được đồng nhất với ma trận cỡ $n \times 1$, và vector hàng với ma trận cỡ $1 \times n$.

### 1.2.1. Phép cộng và Phép nhân Ma trận

- **Phép cộng ma trận**: Cho hai ma trận cùng kích thước $A, B \in \mathbb{R}^{m \times n}$. Tổng $C = A + B \in \mathbb{R}^{m \times n}$ được định nghĩa theo từng phần tử (element-wise):
  $$
  c_{ij} = a_{ij} + b_{ij}, \quad \forall i \in \{1,\ldots,m\},\; j \in \{1,\ldots,n\}
  $$
- **Phép nhân với vô hướng**: Với $\lambda \in \mathbb{R}$ và $A \in \mathbb{R}^{m \times n}$, ma trận $K = \lambda A$ có các phần tử $k_{ij} = \lambda a_{ij}$.
- **Phép nhân ma trận (Matrix Multiplication)**: Cho $A \in \mathbb{R}^{m \times n}$ và $B \in \mathbb{R}^{n \times k}$. Tích $C = AB \in \mathbb{R}^{m \times k}$ được định nghĩa sao cho phần tử tại hàng $i$, cột $j$ là tích vô hướng giữa hàng thứ $i$ của $A$ và cột thứ $j$ của $B$:
  $$
  c_{ij} = \sum_{l=1}^{n} a_{il} b_{lj}, \quad i = 1,\ldots,m,\; j = 1,\ldots,k
  $$

Điều kiện tiên quyết để tích $AB$ xác định là **hai chiều kề nhau phải khớp nhau**: số cột của $A$ bằng số hàng của $B$ (đều bằng $n$). Cần phân biệt rạch ròi giữa phép nhân ma trận tiêu chuẩn $AB$ với **tích Hadamard** (phép nhân từng phần tử $A \odot B$ trong lập trình NumPy/PyTorch với toán tử `*`).

Phép nhân ma trận có một góc nhìn cực kỳ hữu ích trong học máy — **góc nhìn tổ hợp tuyến tính các cột và tổng các ma trận hạng một (outer products)**:
1. Nếu viết $B = [b_1 \mid b_2 \mid \cdots \mid b_k]$ theo cột, thì cột thứ $j$ của $AB$ là $A b_j$, tức là tổ hợp tuyến tính của các cột ma trận $A$ với hệ số lấy từ cột $b_j$.
2. Nếu viết $A = [a_{:,1} \mid \cdots \mid a_{:,n}]$ theo cột và $B$ theo hàng $b_{1,:}^\top, \ldots, b_{n,:}^\top$, thì:
   $$
   AB = \sum_{l=1}^{n} a_{:,l} \, b_{l,:}
   $$
   Mỗi số hạng $a_{:,l} b_{l,:} \in \mathbb{R}^{m \times k}$ là một ma trận hạng $1$ (outer product). Biểu diễn này là chìa khóa để hiểu SVD, phân tích thành phần chính (PCA) và cập nhật trọng số trong mạng nơ-ron.

**Ma trận đơn vị (Identity Matrix)**: Trong $\mathbb{R}^{n \times n}$, ma trận đơn vị $I_n$ có các phần tử trên đường chéo chính bằng $1$ và mọi phần tử còn lại bằng $0$, tức $(I_n)_{ij} = \delta_{ij}$ (ký hiệu Kronecker delta).

**Các tính chất đại số cơ bản của phép nhân ma trận**:
- **Tính kết hợp (Associativity)**: $\forall A \in \mathbb{R}^{m \times n}, B \in \mathbb{R}^{n \times p}, C \in \mathbb{R}^{p \times q}$, ta có $(AB)C = A(BC)$. (Lưu ý: dù kết quả toán học giống nhau, chi phí tính toán FLOPs của $(AB)C$ và $A(BC)$ có thể chênh lệch hàng nghìn lần tùy theo kích thước ma trận — nguyên lý cốt lõi của thuật toán tối ưu chuỗi nhân ma trận và cơ chế Linear Attention).
- **Tính phân phối (Distributivity)**: $(A + B)C = AC + BC$ và $A(C + D) = AC + AD$.
- **Phần tử trung hòa**: $I_m A = A I_n = A$ với mọi $A \in \mathbb{R}^{m \times n}$.
- **KHÔNG có tính giao hoán (Non-commutativity)**: Nói chung $AB \neq BA$, ngay cả khi cả hai ma trận đều vuông cùng kích thước.

### 1.2.2. Ma trận Nghịch đảo và Ma trận Chuyển vị

**Định nghĩa 1.2 (Ma trận nghịch đảo — Inverse)**: Cho ma trận vuông $A \in \mathbb{R}^{n \times n}$. Nếu tồn tại ma trận $B \in \mathbb{R}^{n \times n}$ sao cho:

$$
AB = I_n = BA
$$

thì $B$ được gọi là **ma trận nghịch đảo** của $A$, ký hiệu là $A^{-1}$. Khi $A^{-1}$ tồn tại, ta gọi $A$ là ma trận **khả nghịch** (invertible, regular, hay nonsingular); ngược lại, $A$ gọi là ma trận **suy biến** (singular).

**Chứng minh tính duy nhất của ma trận nghịch đảo**: Giả sử $B$ và $C$ đều là ma trận nghịch đảo của $A$. Khi đó $BA = I_n$ và $AC = I_n$. Áp dụng tính kết hợp:

$$
B = B I_n = B(AC) = (BA)C = I_n C = C
$$

Do đó, nếu ma trận nghịch đảo tồn tại thì nó là **duy nhất**.

Với trường hợp $2 \times 2$, xét $A = \begin{bmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{bmatrix}$. Nhân trực tiếp ta kiểm chứng được:

$$
\begin{bmatrix} a_{11} & a_{12} \\ a_{21} & a_{22} \end{bmatrix}
\begin{bmatrix} a_{22} & -a_{12} \\ -a_{21} & a_{11} \end{bmatrix}
= (a_{11}a_{22} - a_{12}a_{21}) I_2
$$

Vì vậy $A$ khả nghịch khi và chỉ khi định thức $\det(A) = a_{11}a_{22} - a_{12}a_{21} \neq 0$, và khi đó:

$$
A^{-1} = \frac{1}{a_{11}a_{22} - a_{12}a_{21}} \begin{bmatrix} a_{22} & -a_{12} \\ -a_{21} & a_{11} \end{bmatrix}
$$

**Định nghĩa 1.3 (Ma trận chuyển vị và Ma trận đối xứng)**:
- Với $A \in \mathbb{R}^{m \times n}$, **ma trận chuyển vị** (transpose) $A^\top \in \mathbb{R}^{n \times m}$ được xác định bởi $(A^\top)_{ij} = a_{ji}$.
- Một ma trận vuông $A \in \mathbb{R}^{n \times n}$ được gọi là **ma trận đối xứng** (symmetric matrix) nếu $A = A^\top$.

Các đồng nhất thức cực kỳ quan trọng về nghịch đảo và chuyển vị mà ta dùng liên tục trong suy diễn giải tích ma trận:

$$
\begin{aligned}
(A^{-1})^{-1} &= A, \qquad (A^\top)^\top = A \\
(AB)^{-1} &= B^{-1} A^{-1}, \qquad (AB)^\top = B^\top A^\top \\
(A + B)^\top &= A^\top + B^\top, \qquad (A^\top)^{-1} = (A^{-1})^\top =: A^{-\top}
\end{aligned}
$$

Chú ý thứ tự bị đảo ngược trong $(AB)^{-1} = B^{-1}A^{-1}$ và $(AB)^\top = B^\top A^\top$ ("quy tắc xỏ giày — cởi giày": bước nào làm sau thì phải hoàn tác trước). Ngoài ra, tổng hai ma trận đối xứng $A + B$ luôn đối xứng, nhưng tích $AB$ của hai ma trận đối xứng nói chung **không** đối xứng trừ phi $AB = BA$, bởi $(AB)^\top = B^\top A^\top = BA$.

### 1.2.3. Biểu diễn Cô đọng Hệ Phương trình Tuyến tính

Với $A \in \mathbb{R}^{m \times n}$, $x = [x_1, \ldots, x_n]^\top \in \mathbb{R}^n$, và $b = [b_1, \ldots, b_m]^\top \in \mathbb{R}^m$, toàn bộ hệ phương trình tuyến tính ở Mục 1.1 được viết gọn dưới dạng phương trình ma trận:

$$
Ax = b
$$

hoặc tương đương dưới dạng tổ hợp tuyến tính của $n$ cột $a_{:,1}, \ldots, a_{:,n} \in \mathbb{R}^m$ của ma trận $A$:

$$
x_1 \begin{bmatrix} a_{11} \\ \vdots \\ a_{m1} \end{bmatrix} + x_2 \begin{bmatrix} a_{12} \\ \vdots \\ a_{m2} \end{bmatrix} + \cdots + x_n \begin{bmatrix} a_{1n} \\ \vdots \\ a_{mn} \end{bmatrix} = \begin{bmatrix} b_1 \\ \vdots \\ b_m \end{bmatrix}
$$

Cách viết thứ hai cho thấy một chân lý sâu sắc: **hệ $Ax = b$ có nghiệm khi và chỉ khi vector $b$ có thể biểu diễn dưới dạng tổ hợp tuyến tính của các cột ma trận $A$**.

---

## 1.3. Giải Hệ Phương trình Tuyến tính: Khử Gauss, RREF và Thủ thuật Minus-1

### 1.3.1. Nghiệm Riêng và Nghiệm Tổng quát

Xét một hệ phương trình tuyến tính không thuần nhất $Ax = b$ với $A \in \mathbb{R}^{m \times n}$. Hệ liên kết $Ax = 0$ được gọi là **hệ thuần nhất** (homogeneous system) tương ứng.

Giả sử $x_p \in \mathbb{R}^n$ là một **nghiệm riêng** (particular solution) bất kỳ thỏa mãn $A x_p = b$, và $x_h \in \mathbb{R}^n$ là một nghiệm bất kỳ của hệ thuần nhất $A x_h = 0$. Khi đó, do tính tuyến tính của phép nhân ma trận:

$$
A(x_p + x_h) = A x_p + A x_h = b + 0 = b
$$

Ngược lại, nếu $x$ là một nghiệm bất kỳ của $Ax = b$, thì hiệu $x_h := x - x_p$ thỏa mãn $A(x - x_p) = Ax - Ax_p = b - b = 0$, tức $x_h$ là một nghiệm của hệ thuần nhất. Do đó, ta thu được nguyên lý cấu trúc tổng quát của mọi hệ phương trình tuyến tính:

> **Nguyên lý Nghiệm Tổng quát**: Nếu hệ $Ax = b$ có nghiệm, tập nghiệm tổng quát có dạng
> $$
> \mathcal{S} = \{ x_p + x_h \mid A x_h = 0 \}
> $$
> Quy trình giải tổng quát luôn gồm 3 bước:
> 1. Tìm một nghiệm riêng $x_p$ của $Ax = b$.
> 2. Tìm toàn bộ tập nghiệm $x_h$ của hệ thuần nhất $Ax = 0$.
> 3. Cộng nghiệm riêng với nghiệm tổng quát thuần nhất: $x = x_p + x_h$.

### 1.3.2. Các Phép biến đổi Hàng sơ cấp và Dạng Bậc thang Rút gọn (RREF)

Để tìm $x_p$ và $x_h$ một cách hệ thống mà không làm thay đổi tập nghiệm của hệ, ta sử dụng **ma trận bổ sung** (augmented matrix) $[A \mid b] \in \mathbb{R}^{m \times (n+1)}$ và áp dụng liên tiếp ba **phép biến đổi hàng sơ cấp** (elementary row operations):

1. Hoán đổi hai hàng $R_i \leftrightarrow R_j$.
2. Nhân một hàng với một hằng số khác không: $R_i \leftarrow \lambda R_i$ ($\lambda \in \mathbb{R} \setminus \{0\}$).
3. Cộng một bội của hàng này vào hàng khác: $R_i \leftarrow R_i + \lambda R_j$ ($i \neq j$).

Vì mỗi phép biến đổi sơ cấp đều có phép biến đổi ngược tương ứng (tương đương với việc nhân trái $[A \mid b]$ với một ma trận sơ cấp khả nghịch $E \in \mathbb{R}^{m \times m}$), hệ phương trình mới $EAx = Eb$ có **chính xác cùng tập nghiệm** với hệ ban đầu $Ax = b$.

**Định nghĩa 1.4 (Dạng bậc thang hàng — Row-Echelon Form, REF)**: Một ma trận ở dạng bậc thang hàng nếu thỏa mãn đồng thời:
1. Tất cả các hàng chỉ chứa toàn số $0$ (nếu có) đều nằm ở phía dưới cùng của ma trận.
2. Xét các hàng khác $0$, phần tử khác $0$ đầu tiên tính từ trái sang phải của mỗi hàng — gọi là **phần tử trụ** (pivot hay leading coefficient) — luôn nằm nghiêm ngặt bên phải phần tử trụ của hàng ngay phía trên nó.

Các cột chứa phần tử trụ tương ứng với **biến cơ sở** (basic variables), còn các cột không chứa phần tử trụ tương ứng với **biến tự do** (free variables).

**Định nghĩa 1.5 (Dạng bậc thang rút gọn — Reduced Row-Echelon Form, RREF)**: Một ma trận ở dạng RREF nếu nó thỏa mãn cả hai điều kiện của REF cùng hai điều kiện tăng cường:
3. Mọi phần tử trụ đều bằng $1$.
4. Phần tử trụ là phần tử khác $0$ **duy nhất** trong cột chứa nó (mọi phần tử nằm phía trên và phía dưới mỗi pivot đều bằng $0$).

**Phép khử Gauss–Jordan (Gaussian / Gauss–Jordan Elimination)** là thuật toán áp dụng các phép biến đổi hàng sơ cấp để đưa ma trận bổ sung $[A \mid b]$ về dạng REF (sau đó thế ngược) hoặc trực tiếp về dạng RREF. Một định lý quan trọng của đại số tuyến tính khẳng định rằng **dạng RREF của một ma trận bất kỳ là duy nhất**, không phụ thuộc vào trình tự các phép biến đổi sơ cấp được chọn.

**Ví dụ minh họa (Example 2.7 trong MML)**: Xét ma trận đã đưa về dạng RREF:

$$
A_{\text{RREF}} = \begin{bmatrix}
\mathbf{1} & 3 & 0 & 0 & 3 \\
0 & 0 & \mathbf{1} & 0 & 9 \\
0 & 0 & 0 & \mathbf{1} & -4
\end{bmatrix}
$$

Các cột chứa pivot là cột $1, 3, 4$ (tương ứng các biến cơ sở $x_1, x_3, x_4$), còn cột $2, 5$ là các biến tự do $x_2, x_5$. Để tìm tập nghiệm của hệ thuần nhất $Ax = 0$, ta biểu diễn từng cột không chứa pivot theo các cột pivot:
- Cột $2$ bằng $3$ lần cột $1$ $\Rightarrow 3 a_1 - 1 a_2 = 0$, sinh ra nghiệm cơ sở $v_1 = [3, -1, 0, 0, 0]^\top$.
- Cột $5$ bằng $3 a_1 + 9 a_3 - 4 a_4$ $\Rightarrow 3 a_1 + 9 a_3 - 4 a_4 - 1 a_5 = 0$, sinh ra nghiệm cơ sở $v_2 = [3, 0, 9, -4, -1]^\top$.

Vậy tập nghiệm thuần nhất là:
$$
\ker(A) = \left\{ \lambda_1 \begin{bmatrix} 3 \\ -1 \\ 0 \\ 0 \\ 0 \end{bmatrix} + \lambda_2 \begin{bmatrix} 3 \\ 0 \\ 9 \\ -4 \\ -1 \end{bmatrix} \;\middle|\; \lambda_1, \lambda_2 \in \mathbb{R} \right\}
$$

### 1.3.3. Thủ thuật Minus-1 Trick và Cách tính Ma trận Nghịch đảo

**Thủ thuật Minus-1 (The Minus-1 Trick)** trong sách *Mathematics for Machine Learning* cung cấp một cơ chế cơ học, không cần giải tay hay đoán mò, để đọc trực tiếp cơ sở của không gian nghiệm thuần nhất $Ax = 0$ từ ma trận $A \in \mathbb{R}^{k \times n}$ đã ở dạng RREF (không có hàng toàn $0$).

Quy trình gồm hai bước:
1. Mở rộng ma trận $A \in \mathbb{R}^{k \times n}$ thành ma trận vuông $\tilde{A} \in \mathbb{R}^{n \times n}$ bằng cách chèn thêm $n - k$ hàng có dạng $[0, \ldots, 0, -1, 0, \ldots, 0]$ vào đúng các vị trí hàng sao cho **toàn bộ đường chéo chính của $\tilde{A}$ chỉ chứa $1$ hoặc $-1$**.
2. Toàn bộ các cột của $\tilde{A}$ chứa phần tử $-1$ trên đường chéo chính lập thành một cơ sở cho tập nghiệm thuần nhất $Ax = 0$.

Áp dụng trực tiếp lên $A_{\text{RREF}}$ ở ví dụ trên (thiếu pivot ở đường chéo tại hàng $2$ và hàng $5$), ta chèn hàng $2$ và hàng $5$ chứa $-1$:

$$
\tilde{A} = \begin{bmatrix}
\mathbf{1} & 3 & 0 & 0 & 3 \\
0 & \mathbf{-1} & 0 & 0 & 0 \\
0 & 0 & \mathbf{1} & 0 & 9 \\
0 & 0 & 0 & \mathbf{1} & -4 \\
0 & 0 & 0 & 0 & \mathbf{-1}
\end{bmatrix}
$$

Đọc ngay cột $2$ và cột $5$ của $\tilde{A}$: đó chính là $[3, -1, 0, 0, 0]^\top$ và $[3, 0, 9, -4, -1]^\top$!

**Chứng minh tính đúng đắn của Minus-1 Trick**: Với mỗi cột $j$ không có pivot (nên được chèn $-1$ tại vị trí $(j, j)$ của $\tilde{A}$), gọi $v \in \mathbb{R}^n$ là cột thứ $j$ của $\tilde{A}$. Với mỗi hàng $i$ của ma trận gốc $A$ (giả sử pivot của hàng $i$ nằm ở cột $p_i$), tích vô hướng của hàng $i$ với vector $v$ bằng:
$$
\sum_{l=1}^{n} A_{il} v_l = A_{i, p_i} v_{p_i} + A_{i, j} v_j = 1 \cdot A_{ij} + A_{ij} \cdot (-1) = 0
$$
bởi vì trong cột $j$, mọi vị trí tương ứng các biến tự do khác $j$ đều bằng $0$, còn vị trí ứng với biến cơ sở $p_i$ chính là $A_{ij}$. Do đó $Av = 0$. Hơn nữa, vì mỗi vector $v$ ứng với biến tự do $j$ có thành phần bằng $-1$ tại tọa độ $j$ và bằng $0$ tại mọi tọa độ biến tự do khác, tập $n - k$ vector cột này luôn **độc lập tuyến tính**.

**Tính ma trận nghịch đảo bằng khử Gauss–Jordan**: Để tìm $A^{-1}$ của $A \in \mathbb{R}^{n \times n}$, ta giải đồng thời $n$ hệ phương trình $AX = I_n$ bằng cách lập ma trận bổ sung $[A \mid I_n] \in \mathbb{R}^{n \times 2n}$ và đưa khối bên trái về $I_n$ thông qua các phép biến đổi hàng sơ cấp:

$$
\left[\, A \;\middle|\; I_n \,\right] \;\rightsquigarrow\; \cdots \;\rightsquigarrow\; \left[\, I_n \;\middle|\; A^{-1} \,\right]
$$

Nếu khối bên trái không thể đưa về $I_n$ (xuất hiện hàng toàn $0$), ma trận $A$ suy biến và không khả nghịch. Tuy nhiên, trong tính toán số hiện đại với ma trận lớn ($n \ge 10^3$), ta hầu như không bao giờ tính tường minh $A^{-1}$ rồi nhân $A^{-1}b$, bởi việc phân rã $LU$ (có pivoting từng phần), phân rã Cholesky (nếu $A$ đối xứng xác định dương), hay các phương pháp lặp (Conjugate Gradient, GMRES) vừa nhanh hơn vừa có độ ổn định số (numerical stability) vượt trội.

---

## 1.4. Nhóm, Không gian Vector và Không gian Con

Để mở rộng các công cụ đại số từ các bộ số $\mathbb{R}^n$ sang đa thức, ma trận, hàm số hay tensor trong học sâu, toán học trừu tượng hóa các quy tắc cộng và nhân vô hướng thành khái niệm **không gian vector** (vector space).

### 1.4.1. Nhóm (Group) và Nhóm Tuyến tính Tổng quát

**Định nghĩa 1.6 (Nhóm — Group)**: Cho một tập hợp $\mathcal{G}$ và một phép toán hai ngôi $\otimes : \mathcal{G} \times \mathcal{G} \to \mathcal{G}$. Cặp $G = (\mathcal{G}, \otimes)$ được gọi là một **nhóm** nếu thỏa mãn bốn tiên đề:
1. **Tính đóng (Closure)**: $\forall x, y \in \mathcal{G} : x \otimes y \in \mathcal{G}$.
2. **Tính kết hợp (Associativity)**: $\forall x, y, z \in \mathcal{G} : (x \otimes y) \otimes z = x \otimes (y \otimes z)$.
3. **Phần tử trung hòa (Neutral element)**: $\exists e \in \mathcal{G}$ sao cho $\forall x \in \mathcal{G} : x \otimes e = e \otimes x = x$.
4. **Phần tử nghịch đảo (Inverse element)**: $\forall x \in \mathcal{G}, \exists y \in \mathcal{G}$ sao cho $x \otimes y = y \otimes x = e$ (ký hiệu $y = x^{-1}$).

Nếu phép toán thỏa mãn thêm **tính giao hoán** ($x \otimes y = y \otimes x$), $G$ được gọi là **nhóm Abel** (Abelian group). Ví dụ: $(\mathbb{R}^n, +)$ là nhóm Abel; còn tập hợp các ma trận vuông khả nghịch $n \times n$ cùng phép nhân ma trận lập thành **nhóm tuyến tính tổng quát** (General Linear Group) $GL(n, \mathbb{R})$ — một nhóm **không Abel** khi $n \ge 2$.

### 1.4.2. Không gian Vector (Vector Space)

**Định nghĩa 1.7 (Không gian vector thực)**: Một không gian vector trên trường số thực $\mathbb{R}$ là bộ ba $V = (\mathcal{V}, +, \cdot)$ gồm tập hợp các phần tử $\mathcal{V}$ (gọi là các vector), phép cộng nội tại $+ : \mathcal{V} \times \mathcal{V} \to \mathcal{V}$, và phép nhân ngoài với vô hướng $\cdot : \mathbb{R} \times \mathcal{V} \to \mathcal{V}$ thỏa mãn:
1. $(\mathcal{V}, +)$ là một nhóm Abel (đóng, kết hợp, giao hoán, có vector không $0 \in \mathcal{V}$, và có phần tử đối $-x$ với mọi $x \in \mathcal{V}$).
2. **Tính phân phối** của phép nhân vô hướng:
   - $\forall \lambda \in \mathbb{R},\; x, y \in \mathcal{V}: \lambda \cdot (x + y) = \lambda \cdot x + \lambda \cdot y$.
   - $\forall \lambda, \psi \in \mathbb{R},\; x \in \mathcal{V}: (\lambda + \psi) \cdot x = \lambda \cdot x + \psi \cdot x$.
3. **Tính kết hợp** của phép nhân vô hướng: $\forall \lambda, \psi \in \mathbb{R},\; x \in \mathcal{V}: \lambda \cdot (\psi \cdot x) = (\lambda \psi) \cdot x$.
4. **Phần tử đơn vị vô hướng**: $\forall x \in \mathcal{V}: 1 \cdot x = x$.

Chú ý rằng trong định nghĩa tổng quát, "vector" không nhất thiết là một mảng số! Các không gian sau đây đều là không gian vector:
- $\mathbb{R}^n$ với phép cộng và nhân vô hướng từng thành phần.
- Không gian các ma trận $\mathbb{R}^{m \times n}$.
- Không gian các đa thức bậc không quá $d$, ký hiệu $\mathcal{P}_d$.
- Không gian các hàm số thực liên tục $C([a, b], \mathbb{R})$ (cơ sở của lý thuyết hạt nhân RKHS — Reproducing Kernel Hilbert Spaces — trong học máy).

### 1.4.3. Không gian Con (Vector Subspace)

**Định nghĩa 1.8 (Không gian con)**: Cho không gian vector $V = (\mathcal{V}, +, \cdot)$ và tập con $U \subseteq \mathcal{V}$ ($U \neq \emptyset$). Tập $U$ cùng với hai phép toán hạn chế từ $V$ được gọi là một **không gian con** của $V$ (ký hiệu $U \subseteq V$) nếu bản thân $U$ cũng là một không gian vector.

Để kiểm chứng một tập con $U \subseteq V$ có phải là không gian con hay không, ta không cần kiểm tra lại cả 8 tiên đề (vì các tính chất kết hợp, giao hoán, phân phối tự động kế thừa từ $V$). Ta chỉ cần kiểm tra đúng **ba điều kiện tối giản** (hoặc gộp thành hai):
1. $U \neq \emptyset$, đặc biệt **bắt buộc phải chứa vector không**: $0 \in U$.
2. **Tính đóng với phép cộng**: $\forall x, y \in U \Rightarrow x + y \in U$.
3. **Tính đóng với phép nhân vô hướng**: $\forall \lambda \in \mathbb{R}, x \in U \Rightarrow \lambda x \in U$.

(Hai điều kiện 2 và 3 có thể gộp thành một điều kiện duy nhất: $\forall x, y \in U,\; \forall \alpha, \beta \in \mathbb{R} \Rightarrow \alpha x + \beta y \in U$.)

**Ví dụ và Phản ví dụ**:
- Tập nghiệm của bất kỳ hệ phương trình thuần nhất $Ax = 0$ nào luôn là một không gian con của $\mathbb{R}^n$ (vì $A \cdot 0 = 0$ và $A(\alpha x + \beta y) = \alpha Ax + \beta Ay = 0$).
- Tập nghiệm của hệ không thuần nhất $Ax = b$ với $b \neq 0$ **không** phải là không gian con vì không chứa vector $0$.
- Trong $\mathbb{R}^2$, mọi đường thẳng đi qua gốc tọa độ là không gian con, nhưng đường thẳng $x_2 = x_1 + 1$ hoặc góc phần tư thứ nhất $\{x \in \mathbb{R}^2 : x_1 \ge 0, x_2 \ge 0\}$ (vi phạm tính đóng khi nhân với $\lambda = -1$) **không** phải là không gian con.
- Giao của hai không gian con $U_1 \cap U_2$ luôn là một không gian con, nhưng hợp $U_1 \cup U_2$ nói chung không phải là không gian con.

---

## 1.5. Độc lập Tuyến tính, Cơ sở và Hạng Ma trận

### 1.5.1. Tổ hợp Tuyến tính và Độc lập Tuyến tính

**Định nghĩa 1.9 (Tổ hợp tuyến tính — Linear Combination)**: Cho không gian vector $V$ và tập hữu hạn các vector $x_1, \ldots, x_k \in V$. Mọi vector $v \in V$ có dạng:
$$
v = \lambda_1 x_1 + \lambda_2 x_2 + \cdots + \lambda_k x_k = \sum_{i=1}^{k} \lambda_i x_i
$$
với $\lambda_1, \ldots, \lambda_k \in \mathbb{R}$ được gọi là một tổ hợp tuyến tính của $x_1, \ldots, x_k$.

**Định nghĩa 1.10 (Độc lập tuyến tính — Linear Independence)**: Tập các vector $\{x_1, \ldots, x_k\} \subseteq V$ được gọi là **độc lập tuyến tính** (linearly independent) nếu phương trình vector thuần nhất:

$$
\sum_{i=1}^{k} \lambda_i x_i = 0
$$

chỉ có duy nhất nghiệm tầm thường $\lambda_1 = \lambda_2 = \cdots = \lambda_k = 0$. Nếu tồn tại ít nhất một hệ số $\lambda_j \neq 0$ thỏa mãn phương trình trên, tập vector được gọi là **phụ thuộc tuyến tính** (linearly dependent).

Về mặt thông tin, độc lập tuyến tính nghĩa là **không có vector nào dư thừa**: không thể biểu diễn bất kỳ vector $x_j$ nào thành tổ hợp tuyến tính của các vector còn lại. Trong học máy, hiện tượng đa cộng tuyến (multicollinearity) trong hồi quy tuyến tính chính là khi các cột đặc trưng của ma trận thiết kế $X$ phụ thuộc tuyến tính (hoặc gần phụ thuộc tuyến tính), khiến ma trận $X^\top X$ suy biến hoặc có số điều kiện (condition number) cực lớn.

**Kiểm định độc lập tuyến tính bằng khử Gauss**: Cho $k$ vector $x_1, \ldots, x_k \in \mathbb{R}^m$. Xếp chúng thành các cột của ma trận $X = [x_1 \mid \cdots \mid x_k] \in \mathbb{R}^{m \times k}$ và đưa $X$ về dạng bậc thang hàng REF. Các vector này độc lập tuyến tính **khi và chỉ khi mọi cột của $X$ đều chứa phần tử trụ (pivot)**. Hệ quả tức thời: trong $\mathbb{R}^m$, bất kỳ tập nào có nhiều hơn $m$ vector ($k > m$) chắc chắn phụ thuộc tuyến tính (vì ma trận có $m$ hàng chỉ có thể có tối đa $m$ phần tử trụ).

**Mệnh đề về tổ hợp tuyến tính của các vector độc lập**: Giả sử $b_1, \ldots, b_k \in V$ độc lập tuyến tính và $x_j = \sum_{i=1}^{k} \lambda_{ij} b_i$ với $j = 1, \ldots, m$. Đặt ma trận hệ số $\Lambda = (\lambda_{ij}) \in \mathbb{R}^{k \times m}$. Khi đó $\{x_1, \ldots, x_m\}$ độc lập tuyến tính khi và chỉ khi hệ phương trình $\Lambda \psi = 0$ chỉ có nghiệm tầm thường $\psi = 0$.

*Chứng minh*: Ta xét phương trình $\sum_{j=1}^{m} \psi_j x_j = 0$. Thay biểu diễn của $x_j$ vào và đổi thứ tự lấy tổng:
$$
\sum_{j=1}^{m} \psi_j \left(\sum_{i=1}^{k} \lambda_{ij} b_i\right) = \sum_{i=1}^{k} \left(\sum_{j=1}^{m} \lambda_{ij} \psi_j\right) b_i = 0
$$
Vì $b_1, \ldots, b_k$ độc lập tuyến tính, hệ số trước mỗi $b_i$ phải đồng thời bằng $0$, tức $\sum_{j=1}^{m} \lambda_{ij} \psi_j = 0$ với mọi $i = 1, \ldots, k$, tương đương chính xác với $\Lambda \psi = 0$. $\blacksquare$

### 1.5.2. Tập Sinh, Cơ sở và Số chiều

**Định nghĩa 1.11 (Tập sinh và Bao tuyến tính — Generating Set & Span)**: Cho không gian vector $V$ và tập $\mathcal{A} = \{x_1, \ldots, x_k\} \subseteq V$. Tập hợp mọi tổ hợp tuyến tính có thể tạo ra từ $\mathcal{A}$ được gọi là **bao tuyến tính** (span) của $\mathcal{A}$:
$$
\text{span}[\mathcal{A}] := \left\{ \sum_{i=1}^{k} \lambda_i x_i \;\middle|\; \lambda_1, \ldots, \lambda_k \in \mathbb{R} \right\}
$$
Nếu $\text{span}[\mathcal{A}] = V$, ta gọi $\mathcal{A}$ là một **tập sinh** (generating set) của $V$.

**Định nghĩa 1.12 (Cơ sở — Basis)**: Tập $\mathcal{B} \subseteq V$ được gọi là một **cơ sở** (basis) của không gian vector $V$ nếu $\mathcal{B}$ đồng thời là tập sinh của $V$ và độc lập tuyến tính. Một cách tương đương hoàn toàn:
1. $\mathcal{B}$ là **tập sinh tối tiểu** (minimal generating set) của $V$ (bỏ đi bất kỳ phần tử nào thì không còn sinh ra $V$).
2. $\mathcal{B}$ là **tập độc lập tuyến tính tối đại** (maximal linearly independent set) trong $V$ (thêm bất kỳ vector nào từ $V$ vào sẽ trở thành phụ thuộc tuyến tính).
3. Mọi vector $x \in V$ đều có một **biểu diễn tổ hợp tuyến tính duy nhất** theo các vector thuộc $\mathcal{B}$.

Một không gian vector $V$ có thể có vô số cơ sở khác nhau (ví dụ trong $\mathbb{R}^2$, ngoài cơ sở chính tắc $\{e_1, e_2\}$, bất kỳ cặp hai vector không cùng phương nào đều là một cơ sở). Tuy nhiên, **Định lý Số chiều (Dimension Theorem)** đảm bảo rằng *mọi cơ sở của một không gian vector hữu hạn chiều $V$ đều có chính xác cùng một số lượng phần tử*. Số lượng bất biến này được gọi là **số chiều** (dimension) của $V$, ký hiệu là $\dim(V)$. Lưu ý rằng $\dim(V)$ không nhất thiết là số thành phần của vector: không gian con $U = \text{span}\{[1, 1, 0]^\top, [0, 1, 1]^\top\} \subseteq \mathbb{R}^3$ gồm các vector $3$ thành phần nhưng chỉ có $\dim(U) = 2$.

**Thuật toán tìm cơ sở cho $U = \text{span}[x_1, \ldots, x_m] \subseteq \mathbb{R}^n$**:
1. Xếp các vector $x_1, \ldots, x_m$ thành các cột của ma trận $A \in \mathbb{R}^{n \times m}$.
2. Đưa $A$ về dạng bậc thang hàng REF.
3. Chọn các **vector cột gốc** của $A$ nằm tại đúng các chỉ số cột có chứa phần tử trụ (pivot). Các cột gốc này tạo thành một cơ sở của $U$. (Cảnh báo kinh điển: tuyệt đối không lấy các cột của ma trận sau khi khử Gauss làm cơ sở cho không gian cột, vì phép biến đổi hàng sơ cấp làm thay đổi không gian cột, dù nó bảo toàn quan hệ phụ thuộc tuyến tính giữa các cột!)

### 1.5.3. Hạng Ma trận (Rank)

**Định nghĩa 1.13 (Hạng ma trận)**: **Hạng** (rank) của ma trận $A \in \mathbb{R}^{m \times n}$, ký hiệu là $\text{rank}(A)$ (hay $\text{rk}(A)$), là số lượng tối đa các cột độc lập tuyến tính của $A$.

Một trong những định lý đẹp nhất của đại số tuyến tính sơ cấp khẳng định rằng **số cột độc lập tuyến tính tối đa luôn bằng số hàng độc lập tuyến tính tối đa**:

$$
\text{rank}(A) = \dim(\text{Col}(A)) = \dim(\text{Row}(A)) = \text{rank}(A^\top)
$$

*Phác thảo chứng minh*: Giả sử $r = \dim(\text{Col}(A))$ và $\{c_1, \ldots, c_r\} \subseteq \mathbb{R}^m$ là một cơ sở cho không gian cột $\text{Col}(A)$. Khi đó mỗi cột $a_{:,j}$ của $A$ là một tổ hợp tuyến tính của $c_1, \ldots, c_r$, nghĩa là tồn tại ma trận $C \in \mathbb{R}^{m \times r}$ và ma trận hệ số $R \in \mathbb{R}^{r \times n}$ sao cho $A = CR$. Bây giờ nhìn biểu thức $A = CR$ theo hàng: mỗi hàng $i$ của $A$ chính là tổ hợp tuyến tính của $r$ hàng ma trận $R$ với hệ số lấy từ hàng $i$ của $C$. Suy ra không gian hàng $\text{Row}(A)$ nằm trong bao tuyến tính của $r$ hàng ma trận $R$, do đó $\dim(\text{Row}(A)) \le r = \dim(\text{Col}(A))$. Áp dụng lập luận tương tự cho $A^\top$ ta được $\dim(\text{Col}(A)) = \dim(\text{Row}(A^\top)) \le \dim(\text{Col}(A^\top)) = \dim(\text{Row}(A))$. Hai bất đẳng thức ghép lại chứng minh $\dim(\text{Col}(A)) = \dim(\text{Row}(A))$. $\blacksquare$

**Các tính chất cốt lõi của hạng ma trận**:
1. $\text{rank}(A) \le \min(m, n)$. Khi dấu bằng xảy ra ($\text{rank}(A) = \min(m, n)$), ta gọi $A$ là ma trận **đầy hạng** (full rank); ngược lại gọi là **thiếu hạng** (rank deficient).
2. Với ma trận vuông $A \in \mathbb{R}^{n \times n}$, $A$ khả nghịch khi và chỉ khi $\text{rank}(A) = n$.
3. Hệ $Ax = b$ có nghiệm khi và chỉ khi $\text{rank}(A) = \text{rank}([A \mid b])$ (Định lý Rouché–Capelli).
4. Hạng của tích bị chặn trên bởi hạng của từng thừa số: $\text{rank}(AB) \le \min(\text{rank}(A), \text{rank}(B))$, và hạng của tổng thỏa mãn bất đẳng thức cộng tính dưới: $\text{rank}(A + B) \le \text{rank}(A) + \text{rank}(B)$.
5. Mọi ma trận $A \in \mathbb{R}^{m \times n}$ có hạng $r$ đều có thể phân tích thành tích $A = U V^\top$ với $U \in \mathbb{R}^{m \times r}$ và $V \in \mathbb{R}^{n \times r}$ (phân tích hạng $r$ — nền tảng toán học trực tiếp của LoRA).

:::concept Giải nghĩa Kỹ thuật: Bốn Không gian Con Cơ bản của Ma trận m×n
Mọi ma trận $A \in \mathbb{R}^{m \times n}$ có hạng $r = \text{rank}(A)$ chia không gian nguồn $\mathbb{R}^n$ và không gian đích $\mathbb{R}^m$ thành bốn không gian con cơ bản (Four Fundamental Subspaces của Gilbert Strang):
1. **Không gian hàng** $\text{Row}(A) = \text{Im}(A^\top) \subseteq \mathbb{R}^n$, có số chiều $r$.
2. **Không gian hạch (Null Space)** $\ker(A) = \{x \in \mathbb{R}^n : Ax = 0\} \subseteq \mathbb{R}^n$, có số chiều $n - r$.
3. **Không gian cột** $\text{Col}(A) = \text{Im}(A) \subseteq \mathbb{R}^m$, có số chiều $r$.
4. **Không gian hạch trái (Left Null Space)** $\ker(A^\top) = \{y \in \mathbb{R}^m : A^\top y = 0\} \subseteq \mathbb{R}^m$, có số chiều $m - r$.

Cấu trúc này giải thích trọn vẹn bài toán hồi quy và tối ưu trong học máy: phép nhân $Ax$ xóa sổ hoàn toàn thành phần của $x$ nằm trong $\ker(A)$, và ánh xạ song ánh phần nằm trong $\text{Row}(A)$ lên $\text{Col}(A)$. Khi dữ liệu có nhiều chiều nhưng nằm trên một đa tạp tuyến tính hạng thấp ($r \ll \min(m, n)$), toàn bộ thông tin thực chất chỉ sống trong cặp không gian con $r$-chiều này.
:::

---

## 1.6. Ánh xạ Tuyến tính, Biểu diễn Ma trận và Định lý Đổi cơ sở

Nếu không gian vector là "đối tượng", thì **ánh xạ tuyến tính** (linear mapping) là "phép biến đổi bảo toàn cấu trúc" giữa các đối tượng đó.

### 1.6.1. Định nghĩa và Đẳng cấu (Isomorphism)

**Định nghĩa 1.14 (Ánh xạ tuyến tính)**: Cho hai không gian vector thực $V$ và $W$. Ánh xạ $\Phi : V \to W$ được gọi là **ánh xạ tuyến tính** (hay đồng cấu không gian vector — vector space homomorphism) nếu với mọi $x, y \in V$ và mọi $\lambda, \psi \in \mathbb{R}$:

$$
\Phi(\lambda x + \psi y) = \lambda \Phi(x) + \psi \Phi(y)
$$

Một hệ quả tức thời là mọi ánh xạ tuyến tính đều giữ cố định gốc tọa độ: $\Phi(0_V) = \Phi(0 \cdot 0_V) = 0 \cdot \Phi(0_V) = 0_W$.

Ta phân loại ánh xạ $\Phi : V \to W$ theo tính chất tập hợp:
- **Đơn ánh (Injective)**: $\Phi(x) = \Phi(y) \Rightarrow x = y$ (tương đương với $\ker(\Phi) = \{0_V\}$).
- **Toàn ánh (Surjective)**: $\forall w \in W, \exists v \in V$ sao cho $\Phi(v) = w$ (tương đương với $\text{Im}(\Phi) = W$).
- **Song ánh (Bijective)**: Vừa đơn ánh vừa toàn ánh.

Một ánh xạ tuyến tính song ánh được gọi là **đẳng cấu** (isomorphism). Khi tồn tại đẳng cấu giữa $V$ và $W$, ta viết $V \cong W$.

**Định lý 1.15 (Đẳng cấu theo Số chiều — Theorem 2.17 trong MML)**: Hai không gian vector hữu hạn chiều $V$ và $W$ đẳng cấu với nhau ($V \cong W$) **khi và chỉ khi** $\dim(V) = \dim(W)$.

Định lý này giải thích vì sao trong lập trình học máy ta có thể thoải mái duỗi phẳng (flatten) một ma trận ảnh $\mathbb{R}^{H \times W}$ thành một vector trong $\mathbb{R}^{HW}$ mà không mất bất kỳ cấu trúc không gian vector nào: hai không gian $\mathbb{R}^{m \times n}$ và $\mathbb{R}^{mn}$ đẳng cấu với nhau! Tương tự, mọi không gian vector thực $n$-chiều trừu tượng bất kỳ đều đẳng cấu với $\mathbb{R}^n$ ngay khi ta cố định một cơ sở có thứ tự.

### 1.6.2. Tọa độ và Ma trận Biểu diễn của Ánh xạ Tuyến tính

**Định nghĩa 1.16 (Vector tọa độ)**: Cho không gian vector $n$-chiều $V$ cùng một **cơ sở có thứ tự** (ordered basis) $B = (b_1, \ldots, b_n)$. Với mọi $x \in V$, tồn tại duy nhất bộ số $(\alpha_1, \ldots, \alpha_n)$ sao cho $x = \alpha_1 b_1 + \cdots + \alpha_n b_n$. Vector cột $\alpha = [\alpha_1, \ldots, \alpha_n]^\top \in \mathbb{R}^n$ được gọi là **tọa độ** (coordinates) của $x$ đối với cơ sở $B$, ký hiệu $[x]_B$.

**Định nghĩa 1.17 (Ma trận biến đổi — Transformation Matrix)**: Cho ánh xạ tuyến tính $\Phi : V \to W$, với cơ sở có thứ tự $B = (b_1, \ldots, b_n)$ của $V$ và cơ sở có thứ tự $C = (c_1, \ldots, c_m)$ của $W$. Với mỗi vector cơ sở $b_j$ ($j = 1, \ldots, n$), ảnh $\Phi(b_j) \in W$ được khai triển duy nhất theo cơ sở $C$:

$$
\Phi(b_j) = \sum_{i=1}^{m} \alpha_{ij} c_i, \quad j = 1, \ldots, n
$$

Ma trận $A_\Phi \in \mathbb{R}^{m \times n}$ có các phần tử $A_\Phi(i, j) = \alpha_{ij}$ được gọi là **ma trận biến đổi** (hay ma trận biểu diễn) của $\Phi$ đối với cặp cơ sở $(B, C)$. Cột thứ $j$ của $A_\Phi$ chính là tọa độ của $\Phi(b_j)$ trong cơ sở $C$:

$$
A_\Phi = \begin{bmatrix} [\Phi(b_1)]_C & [\Phi(b_2)]_C & \cdots & [\Phi(b_n)]_C \end{bmatrix} \in \mathbb{R}^{m \times n}
$$

Khi đó, tác động trừu tượng $y = \Phi(x)$ chuyển hóa hoàn toàn thành phép nhân ma trận cụ thể trên tọa độ:

$$
\hat{y} = A_\Phi \hat{x} \quad \Longleftrightarrow \quad [\Phi(x)]_C = A_\Phi [x]_B
$$

*Kiểm chứng*: Với $x = \sum_{j=1}^{n} \hat{x}_j b_j$, nhờ tính tuyến tính của $\Phi$:
$$
\Phi(x) = \sum_{j=1}^{n} \hat{x}_j \Phi(b_j) = \sum_{j=1}^{n} \hat{x}_j \left(\sum_{i=1}^{m} \alpha_{ij} c_i\right) = \sum_{i=1}^{m} \left(\sum_{j=1}^{n} \alpha_{ij} \hat{x}_j\right) c_i
$$
Hệ số của $c_i$ chính là phần tử thứ $i$ của vector $A_\Phi \hat{x}$. $\blacksquare$

### 1.6.3. Định lý Đổi Cơ sở (Basis Change Theorem)

Một câu hỏi trung tâm của toàn bộ đại số tuyến tính ứng dụng (dẫn trực tiếp tới chéo hóa ma trận, SVD và PCA ở các chương sau): *Cùng một ánh xạ tuyến tính $\Phi : V \to W$, nếu ta thay đổi cơ sở của $V$ từ $B$ sang $\tilde{B}$ và cơ sở của $W$ từ $C$ sang $\tilde{C}$, ma trận biểu diễn mới $\tilde{A}_\Phi$ liên hệ với ma trận cũ $A_\Phi$ như thế nào?*

**Định lý 1.18 (Đổi cơ sở — Theorem 2.20 trong MML)**: Cho ánh xạ tuyến tính $\Phi : V \to W$, các cơ sở có thứ tự $B = (b_1, \ldots, b_n)$, $\tilde{B} = (\tilde{b}_1, \ldots, \tilde{b}_n)$ của $V$ và $C = (c_1, \ldots, c_m)$, $\tilde{C} = (\tilde{c}_1, \ldots, \tilde{c}_m)$ của $W$. Gọi $A_\Phi$ là ma trận của $\Phi$ đối với $(B, C)$ và $\tilde{A}_\Phi$ (đôi khi ký hiệu gọn là $B_{\text{new}}$) là ma trận của $\Phi$ đối với $(\tilde{B}, \tilde{C})$. Khi đó:

$$
\tilde{A}_\Phi = T^{-1} A_\Phi S
$$

trong đó:
- $S \in \mathbb{R}^{n \times n}$ là ma trận chuyển cơ sở của ánh xạ đồng nhất $\text{id}_V$, biến đổi tọa độ đối với $\tilde{B}$ sang tọa độ đối với $B$, tức cột thứ $j$ của $S$ là tọa độ của $\tilde{b}_j$ trong cơ sở $B$:
  $$
  \tilde{b}_j = \sum_{i=1}^{n} s_{ij} b_i, \quad j = 1, \ldots, n
  $$
- $T \in \mathbb{R}^{m \times m}$ là ma trận chuyển cơ sở của ánh xạ đồng nhất $\text{id}_W$, biến đổi tọa độ đối với $\tilde{C}$ sang tọa độ đối với $C$, tức cột thứ $k$ của $T$ là tọa độ của $\tilde{c}_k$ trong cơ sở $C$:
  $$
  \tilde{c}_k = \sum_{l=1}^{m} t_{lk} c_l, \quad k = 1, \ldots, m
  $$

**Chứng minh đầy đủ**: Ta tính $\Phi(\tilde{b}_j)$ theo hai cách khác nhau rồi so sánh tọa độ trong cơ sở $C$.

- **Cách 1 (Đi qua $\tilde{A}_\Phi$ trước rồi đổi sang $C$)**: Theo định nghĩa của ma trận biểu diễn $\tilde{A}_\Phi = (\tilde{a}_{kj})$ đối với cặp cơ sở $(\tilde{B}, \tilde{C})$:
  $$
  \Phi(\tilde{b}_j) = \sum_{k=1}^{m} \tilde{a}_{kj} \tilde{c}_k = \sum_{k=1}^{m} \tilde{a}_{kj} \left(\sum_{l=1}^{m} t_{lk} c_l\right) = \sum_{l=1}^{m} \left(\sum_{k=1}^{m} t_{lk} \tilde{a}_{kj}\right) c_l
  $$
  Hệ số đứng trước $c_l$ chính là phần tử $(l, j)$ của ma trận tích $T \tilde{A}_\Phi$.

- **Cách 2 (Đổi $\tilde{b}_j$ sang $B$ trước rồi đi qua $A_\Phi$)**: Sử dụng $\tilde{b}_j = \sum_{i=1}^{n} s_{ij} b_i$ và tính tuyến tính của $\Phi$:
  $$
  \Phi(\tilde{b}_j) = \Phi\!\left(\sum_{i=1}^{n} s_{ij} b_i\right) = \sum_{i=1}^{n} s_{ij} \Phi(b_i) = \sum_{i=1}^{n} s_{ij} \left(\sum_{l=1}^{m} a_{li} c_l\right) = \sum_{l=1}^{m} \left(\sum_{i=1}^{n} a_{li} s_{ij}\right) c_l
  $$
  Hệ số đứng trước $c_l$ chính là phần tử $(l, j)$ của ma trận tích $A_\Phi S$.

Vì biểu diễn theo cơ sở $C = (c_1, \ldots, c_m)$ là duy nhất, mọi phần tử $(l, j)$ của hai ma trận phải bằng nhau, suy ra:

$$
T \tilde{A}_\Phi = A_\Phi S
$$

Vì $T$ chuyển đổi giữa hai cơ sở của cùng không gian $W$ nên $T$ có các cột độc lập tuyến tính, do đó khả nghịch ($T^{-1}$ tồn tại). Nhân trái hai vế với $T^{-1}$ ta thu được điều phải chứng minh:

$$
\tilde{A}_\Phi = T^{-1} A_\Phi S \qquad \blacksquare
$$

Biểu đồ giao hoán (commutative diagram) dưới đây trực quan hóa chính xác đường đi của công thức $B_{\text{new}} = T^{-1} A S$:

```text
                Φ (Ánh xạ trừu tượng)
          V  ------------------------->  W
         ^ ^                            ^ ^
     B  /   \ B~                    C  /   \ C~
       /     \                        /     \
   [x]_B <==== [x]_B~             [y]_C <==== [y]_C~
           S                              T
     |                                    ^
     |                A_Φ                 |
     +------------------------------------+
     
   Đường đi mới A~_Φ từ [x]_B~ sang [y]_C~:
   [x]_B~  --[ S ]-->  [x]_B  --[ A_Φ ]-->  [y]_C  --[ T^{-1} ]-->  [y]_C~
   =>  A~_Φ = T^{-1} A_Φ S
```

**Tương đương và Đồng dạng Ma trận**:
- Hai ma trận $A, \tilde{A} \in \mathbb{R}^{m \times n}$ được gọi là **tương đương** (equivalent) nếu tồn tại các ma trận khả nghịch $S \in \mathbb{R}^{n \times n}$ và $T \in \mathbb{R}^{m \times m}$ sao cho $\tilde{A} = T^{-1} A S$.
- Trong trường hợp đặc biệt của tự đồng cấu $\Phi : V \to V$ khi ta dùng cùng một cơ sở cho cả miền nguồn và miền đích ($B = C$ và $\tilde{B} = \tilde{C}$, suy ra $T = S$), hai ma trận vuông $A, \tilde{A} \in \mathbb{R}^{n \times n}$ được gọi là **đồng dạng** (similar) nếu tồn tại ma trận khả nghịch $S \in \mathbb{R}^{n \times n}$ sao cho:
  $$
  \tilde{A} = S^{-1} A S
  $$

:::concept Giải nghĩa Kỹ thuật: Vì sao công thức đổi cơ sở B = T⁻¹ A S là "Trái tim" của Đại số Tuyến tính?
Mọi phép phân rã ma trận nổi tiếng nhất trong học máy thực chất chỉ là những chiến lược thông minh để chọn hai cơ sở mới $\tilde{B}, \tilde{C}$ sao cho ma trận $\tilde{A} = T^{-1} A S$ trở nên **cực kỳ đơn giản** (ví dụ dạng đường chéo):
- **Chéo hóa (Eigendecomposition)**: Với $A \in \mathbb{R}^{n \times n}$, ta chọn cơ sở gồm các vector riêng $S = T = P$ để $D = P^{-1} A P$ là ma trận đường chéo. Khi đó lũy thừa $A^k = P D^k P^{-1}$ tính trong $O(n)$ phép nhân thay vì nhân ma trận $k$ lần.
- **Phân tích Giá trị Kỳ dị (SVD)**: Với ma trận chữ nhật bất kỳ $A \in \mathbb{R}^{m \times n}$, ta chọn hai cơ sở **trực chuẩn** $S = V$ ($V^{-1} = V^\top$) và $T = U$ ($U^{-1} = U^\top$) sao cho $\Sigma = U^\top A V$ là ma trận đường chéo không âm. Đây chính là trường hợp $\tilde{A} = T^{-1} A S$ mạnh nhất vì nó tồn tại cho mọi ma trận!
- **Phân tích Thành phần Chính (PCA)**: Chuyển tọa độ dữ liệu sang cơ sở trực chuẩn các vector riêng của ma trận hiệp phương sai để khử hoàn toàn tương quan chéo giữa các chiều đặc trưng.
:::

### 1.6.4. Ảnh (Image), Hạch (Kernel) và Định lý Hạng–Số chiều Hạch

**Định nghĩa 1.19 (Ảnh và Hạch)**: Cho ánh xạ tuyến tính $\Phi : V \to W$:
- **Hạch** (kernel hay null space) của $\Phi$ là tập các vector thuộc $V$ bị ánh xạ về $0_W$:
  $$
  \ker(\Phi) := \Phi^{-1}(0_W) = \{ v \in V \mid \Phi(v) = 0_W \} \subseteq V
  $$
- **Ảnh** (image hay range) của $\Phi$ là tập các giá trị đầu ra đạt được trong $W$:
  $$
  \text{Im}(\Phi) := \Phi(V) = \{ w \in W \mid \exists v \in V : \Phi(v) = w \} \subseteq W
  $$

Dễ dàng chứng minh $\ker(\Phi)$ là không gian con của $V$ và $\text{Im}(\Phi)$ là không gian con của $W$. Khi biểu diễn $\Phi$ bằng ma trận $A \in \mathbb{R}^{m \times n}$ đối với cơ sở chính tắc, $\text{Im}(\Phi)$ chính là **không gian cột** $\text{Col}(A)$ và $\ker(\Phi)$ chính là **không gian nghiệm thuần nhất** $\{x \in \mathbb{R}^n : Ax = 0\}$.

**Định lý 1.20 (Định lý Hạng–Số chiều Hạch — Rank-Nullity Theorem, Theorem 2.24 trong MML)**: Với mọi ánh xạ tuyến tính $\Phi : V \to W$ giữa các không gian vector hữu hạn chiều:

$$
\dim(\ker(\Phi)) + \dim(\text{Im}(\Phi)) = \dim(V)
$$

Đối với ma trận $A \in \mathbb{R}^{m \times n}$, định lý phát biểu gọn là:

$$
\text{nullity}(A) + \text{rank}(A) = n
$$

*Chứng minh ngắn gọn*: Giả sử $k = \dim(\ker(\Phi))$ và $(u_1, \ldots, u_k)$ là một cơ sở của $\ker(\Phi)$. Ta bổ sung thêm $r = n - k$ vector $v_1, \ldots, v_r \in V$ để thu được một cơ sở đầy đủ $(u_1, \ldots, u_k, v_1, \ldots, v_r)$ của $V$. Ta sẽ chứng minh $(\Phi(v_1), \ldots, \Phi(v_r))$ là một cơ sở của $\text{Im}(\Phi)$:
1. **Tính sinh**: Mọi $w = \Phi(x) \in \text{Im}(\Phi)$ với $x = \sum \alpha_i u_i + \sum \beta_j v_j$ đều cho $\Phi(x) = \sum \alpha_i \underbrace{\Phi(u_i)}_{0} + \sum \beta_j \Phi(v_j) = \sum \beta_j \Phi(v_j)$.
2. **Tính độc lập tuyến tính**: Nếu $\sum_{j=1}^{r} \beta_j \Phi(v_j) = 0_W$, thì $\Phi(\sum_{j=1}^{r} \beta_j v_j) = 0_W$, nghĩa là $\sum_{j=1}^{r} \beta_j v_j \in \ker(\Phi)$. Khi đó nó phải biểu diễn được theo cơ sở của $\ker(\Phi)$: $\sum_{j=1}^{r} \beta_j v_j = \sum_{i=1}^{k} \gamma_i u_i \Rightarrow \sum_{j=1}^{r} \beta_j v_j - \sum_{i=1}^{k} \gamma_i u_i = 0_V$. Vì $(u_1, \ldots, u_k, v_1, \ldots, v_r)$ độc lập tuyến tính, mọi $\beta_j = 0$.

Do đó $\dim(\text{Im}(\Phi)) = r = \dim(V) - k = \dim(V) - \dim(\ker(\Phi))$. $\blacksquare$

---

## 1.7. Không gian Affine và Ánh xạ Affine

Trong tài liệu học máy, người ta thường gọi tầng `nn.Linear` thực hiện phép tính $y = Wx + b$ là "tầng tuyến tính". Tuy nhiên, về mặt toán học chặt chẽ, khi vector độ lệch (bias) $b \neq 0$, ánh xạ $x \mapsto Wx + b$ **không phải là ánh xạ tuyến tính** vì $W \cdot 0 + b = b \neq 0$. Tên gọi chính xác của nó là **ánh xạ Affine** (affine mapping).

### 1.7.1. Không gian con Affine (Affine Subspace)

**Định nghĩa 1.21 (Không gian con Affine)**: Cho không gian vector $V$, một điểm cố định $x_0 \in V$ và một không gian con $U \subseteq V$. Tập con:

$$
L = x_0 + U := \{ x_0 + u \mid u \in U \} \subseteq V
$$

được gọi là một **không gian con affine** (affine subspace, hay đa tạp tuyến tính — linear manifold) của $V$. Trong đó:
- $x_0$ là **điểm tựa** (support point).
- $U$ là **không gian phương** (direction space).
- Số chiều của $L$ được định nghĩa bằng $\dim(L) := \dim(U)$.

Nếu $(b_1, \ldots, b_k)$ là cơ sở của $U$, mọi điểm $x \in L$ đều có **phương trình tham số** duy nhất:
$$
x = x_0 + \lambda_1 b_1 + \cdots + \lambda_k b_k, \quad \lambda_1, \ldots, \lambda_k \in \mathbb{R}
$$

Các trường hợp hình học quan trọng trong $\mathbb{R}^n$:
- Không gian con affine $0$-chiều là một **điểm**.
- Không gian con affine $1$-chiều ($y = x_0 + \lambda b_1$) là một **đường thẳng**.
- Không gian con affine $2$-chiều ($y = x_0 + \lambda_1 b_1 + \lambda_2 b_2$) là một **mặt phẳng**.
- Không gian con affine $(n-1)$-chiều là một **siêu phẳng** (hyperplane) — chính là ranh giới quyết định của Máy Vector Hỗ trợ (SVM) và Hồi quy Logistic: $\{x \in \mathbb{R}^n : w^\top x + b = 0\}$.

**Mối liên hệ với hệ phương trình tuyến tính không thuần nhất**: Tập nghiệm của hệ $Ax = b$ ($A \in \mathbb{R}^{m \times n}$) hoặc là tập rỗng, hoặc là một **không gian con affine** $L = x_p + \ker(A)$ có điểm tựa là nghiệm riêng $x_p$, không gian phương là hạch $\ker(A)$, và số chiều bằng $n - \text{rank}(A)$. Mọi không gian con affine $k$-chiều trong $\mathbb{R}^n$ đều là tập nghiệm của một hệ phương trình tuyến tính $Ax = b$ với $\text{rank}(A) = n - k$.

### 1.7.2. Ánh xạ Affine và Thủ thuật Tọa độ Đồng nhất

**Định nghĩa 1.22 (Ánh xạ Affine)**: Cho hai không gian vector $V, W$, một ánh xạ tuyến tính $\Phi : V \to W$, và một vector tịnh tiến $a \in W$. Ánh xạ:

$$
\phi : V \to W, \qquad x \mapsto a + \Phi(x)
$$

được gọi là một **ánh xạ affine** từ $V$ vào $W$. Trong tọa độ ma trận, $\phi(x) = Wx + b$.

Hợp thành của hai ánh xạ affine luôn là một ánh xạ affine: nếu $\phi_1(x) = W_1 x + b_1$ và $\phi_2(z) = W_2 z + b_2$, thì:
$$
(\phi_2 \circ \phi_1)(x) = W_2(W_1 x + b_1) + b_2 = (W_2 W_1) x + (W_2 b_1 + b_2)
$$
Đây là lý do toán học giải thích vì sao một mạng nơ-ron sâu gồm hàng chục tầng tuyến tính/affine xếp chồng mà **không có hàm kích hoạt phi tuyến** ($\text{ReLU}, \text{GELU}, \text{SiLU}$) ở giữa sẽ sụp đổ hoàn toàn về đúng một tầng affine duy nhất!

Ngoài ra, bằng cách nhúng $x \in \mathbb{R}^n$ vào **tọa độ đồng nhất** (homogeneous coordinates) $\tilde{x} = \begin{bmatrix} x \\ 1 \end{bmatrix} \in \mathbb{R}^{n+1}$, mọi ánh xạ affine đều viết gọn thành một phép nhân ma trận tuyến tính thuần túy trong không gian lớn hơn $1$ chiều:

$$
\begin{bmatrix} y \\ 1 \end{bmatrix} = \begin{bmatrix} W & b \\ 0^\top & 1 \end{bmatrix} \begin{bmatrix} x \\ 1 \end{bmatrix}
$$

Kỹ thuật này được dùng phổ biến từ đồ họa máy tính 3D đến việc gộp tham số bias vào ma trận trọng số trong hồi quy tuyến tính.

---

## 1.8. Thực hành kiểm chứng bằng Python (NumPy)

Đoạn mã Python dưới đây cài đặt trực tiếp các khái niệm trọng tâm của chương: đưa ma trận về dạng RREF, áp dụng **Minus-1 Trick** để trích xuất cơ sở của $\ker(A)$, kiểm chứng **Định lý Đổi cơ sở** $\tilde{A} = T^{-1} A S$, và mô phỏng sự tiết kiệm tham số của ma trận hạng thấp.

```python
import numpy as np

def rref(A, tol=1e-10):
    """Đưa ma trận thực A về dạng bậc thang rút gọn (RREF) kèm danh sách cột pivot."""
    M = A.astype(float).copy()
    m, n = M.shape
    pivots = []
    row = 0
    for col in range(n):
        if row >= m:
            break
        # Chọn phần tử trụ có trị tuyệt đối lớn nhất (partial pivoting) để ổn định số
        pivot_row = row + np.argmax(np.abs(M[row:, col]))
        if abs(M[pivot_row, col]) < tol:
            continue
        M[[row, pivot_row]] = M[[pivot_row, row]]
        M[row] = M[row] / M[row, col]
        for r in range(m):
            if r != row:
                M[r] -= M[r, col] * M[row]
        pivots.append(col)
        row += 1
    M[np.abs(M) < tol] = 0.0
    return M, pivots

def null_space_minus_one_trick(A):
    """Áp dụng Minus-1 Trick từ MML (Mục 2.3.3) để đọc trực tiếp cơ sở của ker(A)."""
    R, pivots = rref(A)
    n = A.shape[1]
    R_nonzero = R[:len(pivots), :]
    # Dựng ma trận vuông A_tilde cỡ n x n có 1 hoặc -1 trên đường chéo
    A_tilde = np.zeros((n, n))
    pivot_map = {col: idx for idx, col in enumerate(pivots)}
    free_cols = []
    for col in range(n):
        if col in pivot_map:
            A_tilde[col, :] = R_nonzero[pivot_map[col], :]
        else:
            A_tilde[col, col] = -1.0
            free_cols.append(col)
    # Các cột chứa -1 trên đường chéo chính là cơ sở của ker(A)
    return A_tilde[:, free_cols]

# 1. Kiểm chứng Example 2.8 trong MML
A = np.array([
    [1, 3, 0, 0,  3],
    [0, 0, 1, 0,  9],
    [0, 0, 0, 1, -4],
], dtype=float)

ker_basis = null_space_minus_one_trick(A)
print("Cơ sở của ker(A) (các cột):\n", ker_basis)
print("Kiểm tra A @ ker_basis ≈ 0:\n", A @ ker_basis)

# 2. Kiểm chứng Định lý Đổi cơ sở: A_tilde = T^{-1} A S
A_std = np.array([[2.0, 1.0],
                  [1.0, 3.0]])
S = np.array([[1.0,  1.0],
              [1.0, -1.0]])  # Cơ sở mới B_tilde trong V
T = np.array([[1.0, 0.0],
              [1.0, 1.0]])   # Cơ sở mới C_tilde trong W

A_tilde = np.linalg.inv(T) @ A_std @ S
# Lấy một vector x có tọa độ x_tilde trong B_tilde
x_tilde = np.array([3.0, -2.0])
x_std = S @ x_tilde                 # Đổi sang tọa độ chính tắc
y_std = A_std @ x_std               # Áp dụng ánh xạ trong cơ sở cũ
y_tilde_direct = np.linalg.inv(T) @ y_std
y_tilde_via_Atilde = A_tilde @ x_tilde
assert np.allclose(y_tilde_direct, y_tilde_via_Atilde)
print("Định lý đổi cơ sở khớp chính xác:", y_tilde_via_Atilde)
```

---

:::modern2026 Đại số Tuyến tính trong Kỷ nguyên LLM & GPU Tensor Cores | status=valid
Toàn bộ các định lý về hạng ma trận, phân tích hạng thấp và tính kết hợp của phép nhân ma trận trong Chương 1 không chỉ giữ nguyên giá trị mà còn trực tiếp định hình hạ tầng AI giai đoạn 2024–2026:

1. **Hạng Ma trận trong LoRA (Low-Rank Adaptation) và DoRA**: Khi tinh chỉnh (fine-tune) các mô hình ngôn ngữ lớn (LLM) hàng chục đến hàng trăm tỷ tham số, cập nhật đầy đủ ma trận trọng số $W_0 \in \mathbb{R}^{d \times k}$ tiêu tốn bộ nhớ VRAM khổng lồ cho trạng thái bộ tối ưu (AdamW cần 12–16 byte cho mỗi tham số). Dựa trên giả thuyết rằng sự thay đổi trọng số $\Delta W$ thực chất có **hạng nội tại (intrinsic rank) rất thấp**, LoRA đóng băng $W_0$ và tham số hóa bản cập nhật dưới dạng tích của hai ma trận hẹp:
   $$
   W = W_0 + \Delta W = W_0 + \frac{\alpha}{r} B A, \qquad B \in \mathbb{R}^{d \times r},\; A \in \mathbb{R}^{r \times k},\; r \ll \min(d, k)
   $$
   Theo bất đẳng thức hạng ở Mục 1.5.3, $\text{rank}(BA) \le r$. Với $d = k = 8192$ và $r = 16$, số tham số huấn luyện giảm từ $67{,}1$ triệu xuống chỉ còn $2 \times 8192 \times 16 \approx 262$ nghìn tham số (**giảm 256 lần**!). Quan trọng hơn, nhờ tính phân phối của phép nhân ma trận trong lúc suy luận (inference), ta có thể hợp nhất trực tiếp $W_{\text{merged}} = W_0 + \frac{\alpha}{r} BA$ trước khi triển khai, đạt **độ trễ phát sinh bằng 0**. Các biến thể mới hơn như **DoRA** (Weight-Decomposed Low-Rank Adaptation) hay **QLoRA** (lượng tử hóa $W_0$ xuống NF4/FP4 kết hợp adapter LoRA ở BF16) đều xây dựng trên đúng khung đại số này.

2. **Nén mô hình bằng Cấu trúc Hạng thấp và Phép nhân Ma trận Khối (Tiled GEMM) trên GPU Tensor Cores**:
   Trên các thế hệ GPU hiện đại (NVIDIA Hopper H100/H200, Blackwell B200/GB200), đơn vị tính toán chủ lực không còn thực hiện nhân vô hướng từng số một mà thực thi phép nhân–cộng ma trận khối ở cấp độ phần cứng (**Matrix Multiply-Accumulate — MMA / WGMMA**):
   $$
   D = A B + C
   $$
   trên các ô khối (tiles) nhỏ như $16 \times 8 \times 16$ hoặc $64 \times N \times 16$ với định dạng FP16, BF16, FP8 và FP4 (microscaling MXFP4 trên Blackwell). Ở góc độ toán học, phép nhân ma trận lớn $C = AB$ được phân hoạch thành các khối con $C_{IJ} = \sum_K A_{IK} B_{KJ}$ (block matrix multiplication — một hệ quả trực tiếp của tính kết hợp và phân phối) để giữ các khối dữ liệu sống lâu nhất có thể trong bộ nhớ nhanh SRAM / Shared Memory, giảm thiểu nghẽn băng thông HBM. Khái niệm "cường độ số học" (arithmetic intensity = $\frac{2MNK}{2(MN + MK + NK)}$ FLOPs/byte) quyết định liệu một tầng mạng có bị giới hạn bởi tính toán (compute-bound) hay giới hạn bởi băng thông bộ nhớ (memory-bound).
:::

---

## Tóm tắt Chương 1

1. **Hệ phương trình tuyến tính $Ax = b$**: Tập nghiệm luôn là tập rỗng, một điểm duy nhất, hoặc một không gian con affine $x_p + \ker(A)$ có số chiều $n - \text{rank}(A)$. Phép khử Gauss đưa hệ về dạng REF/RREF mà không làm thay đổi tập nghiệm; thủ thuật **Minus-1 Trick** cho phép đọc ngay cơ sở của $\ker(A)$.
2. **Không gian vector, Cơ sở & Hạng**: Một không gian con $U \subseteq V$ phải chứa $0$ và đóng với tổ hợp tuyến tính. Cơ sở là tập sinh độc lập tuyến tính; kích thước cơ sở là số chiều $\dim(V)$. Hạng ma trận thỏa mãn $\text{rank}(A) = \dim(\text{Col}(A)) = \dim(\text{Row}(A)) = \text{rank}(A^\top)$.
3. **Ánh xạ tuyến tính & Đổi cơ sở**: Khi cố định cơ sở $B$ của $V$ và $C$ của $W$, ánh xạ tuyến tính $\Phi : V \to W$ được biểu diễn duy nhất bởi ma trận $A_\Phi$. Đổi sang cơ sở mới $(\tilde{B}, \tilde{C})$ biến đổi ma trận theo công thức vàng $\tilde{A}_\Phi = T^{-1} A_\Phi S$. Định lý Hạng–Số chiều Hạch liên kết $\dim(\ker(\Phi)) + \dim(\text{Im}(\Phi)) = \dim(V)$.
4. **Không gian & Ánh xạ Affine**: $L = x_0 + U$ và $\phi(x) = Wx + b$ mở rộng đại số tuyến tính ra khỏi gốc tọa độ, mô tả chính xác các siêu phẳng phân tách và tầng kết nối đầy đủ trong mạng nơ-ron.
