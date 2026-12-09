# Chương 1: Logic, Quy nạp, Tổ hợp & Nền tảng Lý thuyết Đồ thị

Mỗi chứng minh tính an toàn của một giao thức mật mã, mỗi bộ tối ưu hóa truy vấn và mỗi máy trạng thái kiểm tra đầu vào đều bắt đầu bằng việc phát biểu chính xác các khẳng định rời rạc và chứng minh chúng đúng với **mọi đầu vào có thể** chứ không chỉ vài ca kiểm thử rời rạc. Chương 1 trang bị bốn công cụ xương sống lấy từ khóa MIT 6.042J: **Logic hình thức** để tránh sai sót điều kiện biên, **Quy nạp Toán học & Quy nạp Cấu trúc** để suy luận trên dữ liệu đệ quy, **Nguyên lý Chuồng bồ câu & Nghịch lý Ngày sinh** để định cỡ tham số mật mã, và **Quan hệ Thứ tự / Đồ thị** để mô hình hóa luồng phụ thuộc và máy trạng thái.

---

## 1. Logic Mệnh đề, Logic Vị từ & Lập luận Hình thức

### Lớp 1 — Bài toán & Trực giác thực tế

Khi thiết kế một hệ thống xác thực hay quy tắc tường lửa, ngôn ngữ tự nhiên rất dễ gây nhập nhằng. Xét phát biểu tưởng như hiển nhiên: *"Nếu chữ ký hợp lệ thì người dùng được đăng nhập"*. Trong logic kỹ thuật, chúng ta cần biết chính xác điều gì xảy ra nếu chữ ký **không hợp lệ**, hay làm thế nào phủ định đúng câu *"Mọi gói tin đều có thẻ xác thực hợp lệ hoặc đến từ mạng nội bộ tin cậy"* mà không làm hổng quyền truy cập.

Một **mệnh đề (proposition)** là câu khẳng định có giá trị chân trị duy nhất Đúng (`True` / `1`) hoặc Sai (`False` / `0`). Khi ghép các mệnh đề qua phép toán logic ($\neg, \land, \lor, \rightarrow, \leftrightarrow$), phép kéo theo $P \rightarrow Q$ chỉ sai duy nhất khi $P$ đúng mà $Q$ sai. Nhầm lẫn kinh điển nhất của người mới là đồng nhất mệnh đề đảo $Q \rightarrow P$ với mệnh đề gốc $P \rightarrow Q$, trong khi biểu thức thực sự tương đương logic với $P \rightarrow Q$ phải là **phản đảo (contrapositive)** $\neg Q \rightarrow \neg P$.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Trong mật mã học và kiểm chứng phần mềm, một bài toán an toàn hiếm khi chỉ nói về một giá trị cố định; nó phát biểu trên **Logic Vị từ (Predicate Logic)** với hai lượng từ: lượng từ phổ dụng $\forall$ (*với mọi*) và lượng từ tồn tại $\exists$ (*tồn tại ít nhất một*). Ví dụ, định nghĩa tính **Kháng va chạm (Collision Resistance)** của hàm băm $H$ không nói rằng *"không tồn tại hai tệp khác nhau cùng mã băm"* (vì điều đó bất khả thi về mặt tổ hợp!), mà phát biểu: *"Với mọi thuật toán $\mathcal{A}$ chạy trong thời gian đa thức, xác suất $\mathcal{A}$ tìm được $x \neq y$ sao cho $H(x) = H(y)$ là không đáng kể"*.

Các luật tương đương logic cốt lõi giúp biến đổi điều kiện kiểm tra mã nguồn và quy tắc suy diễn không sai sót:

| Luật Logic | Biểu thức Mệnh đề / Vị từ | Tương đương Chuẩn tắc | Ứng dụng Kỹ thuật |
| :--- | :--- | :--- | :--- |
| **Luật De Morgan (Mệnh đề)** | $\neg(P \land Q)$ | $(\neg P) \lor (\neg Q)$ | Rút gọn điều kiện `if (!(is_admin && has_mfa))` |
| **Luật De Morgan (Lượng từ)** | $\neg(\forall x,\, P(x))$ | $\exists x,\, \neg P(x)$ | Tìm 1 phản ví dụ (counterexample) bác bỏ bất biến |
| **Chuyển Kéo theo** | $P \rightarrow Q$ | $(\neg P) \lor Q$ | Chuyển ràng buộc thành dạng hội chuẩn CNF cho bộ giải SAT |
| **Phản đảo (Contrapositive)** | $P \rightarrow Q$ | $\neg Q \rightarrow \neg P$ | Chứng minh gián tiếp: nếu đầu ra khác nhau thì đầu vào khác nhau |
| **Hoán đổi Lượng từ** | $\forall x\,\exists y,\, P(x, y)$ | $\neq \exists y\,\forall x,\, P(x, y)$ | Phân biệt "mỗi khóa có 1 nonce" vs "1 nonce cho mọi khóa"! |

Hãy chú ý hàng cuối cùng trong bảng trên: $\forall x\,\exists y$ hoàn toàn khác $\exists y\,\forall x$. Trong mật mã học, viết nhầm *"với mọi khóa công khai tồn tại một thuật toán phá giải"* thành *"tồn tại một khóa bí mật dùng chung cho mọi người dùng"* là lỗi thiết kế nghiêm trọng.

Bên dưới mọi công cụ kiểm chứng tự động (như trình kiểm tra kiểu, trình giải ràng buộc SMT Z3 hoặc công cụ kiểm tra chính sách IAM) là bài toán **SAT (Boolean Satisfiability)**: chuyển toàn bộ hệ điều kiện logic về **Dạng Hội Chuẩn (CNF — Conjunctive Normal Form)** gồm phép AND của nhiều mệnh đề OR, rồi tìm phép gán biến thỏa mãn toàn bộ mệnh đề bằng thuật toán **CDCL (Conflict-Driven Clause Learning)**.

```python
# Kiểm chứng bảng chân trị và sự bất giao hoán của lượng từ trên tập hữu hạn
domain = [0, 1, 2, 3]

# P(x, y): y = (x + 1) mod 4
def pred(x: int, y: int) -> bool:
    return y == (x + 1) % 4

# "Với mọi x, tồn tại y sao cho P(x, y)" -> ĐÚNG
forall_exists = all(any(pred(x, y) for y in domain) for x in domain)

# "Tồn tại y dùng chung cho mọi x sao cho P(x, y)" -> SAI
exists_forall = any(all(pred(x, y) for x in domain) for y in domain)

print(f"∀x ∃y P(x,y) = {forall_exists}")  # True
print(f"∃y ∀x P(x,y) = {exists_forall}")  # False
```

:::concept Dạng Hội Chuẩn (CNF) & Bộ giải SAT/SMT trong Kiểm chứng Hệ thống
Mọi công thức logic mệnh đề đều biến đổi được thành CNF (tích của các tổng, ví dụ $(A \lor \neg B) \land (B \lor C)$) thông qua khử $\rightarrow$, đẩy $\neg$ vào trong theo De Morgan và áp dụng biến Tseitin để tránh bùng nổ kích thước công thức theo hàm mũ. Dù SAT là bài toán NP-đầy đủ đầu tiên được chứng minh (Định lý Cook–Levin), các bộ giải CDCL và SMT (như Z3, cvc5) xử lý trơn tru bài toán hàng triệu mệnh đề bằng cách học mệnh đề xung đột và quay lui không tuần tự (non-chronological backjumping).
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong kỹ thuật phần mềm và bảo mật năm 2026, Logic Vị từ và bộ giải SMT không còn chỉ nằm trong sách giáo khoa toán rời rạc. AWS dùng hệ thống suy luận tự động dựa trên SMT để xác minh chính sách truy cập (IAM Access Analyzer) và chứng minh tính đúng của tầng mã hóa TLS (`s2n-tls`); Rust và eBPF dùng các biến thể suy luận bất biến để bảo đảm an toàn bộ nhớ. Tuy vậy, cần ghi nhớ đánh đổi cốt lõi: khi bài toán chạm vào số học phi tuyến trên các số nguyên 256-bit (như phương trình đường cong Elliptic hoặc nhân hai số nguyên tố lớn), bài toán vượt qua giới hạn giải hiệu quả của SAT/SMT thông thường — đó chính là rào chắn toán học bảo vệ tính khó cho mật mã khóa công khai.

---

## 2. Quy nạp Toán học, Quy nạp Cấu trúc & Bất biến Máy Trạng thái

### Lớp 1 — Bài toán & Trực giác thực tế

Làm sao bạn chắc chắn một hàm đệ quy duyệt cây Merkle có chiều cao $h$ bất kỳ luôn tính đúng gốc băm, hoặc một vòng lặp trao đổi trạng thái trong giao thức không bao giờ đi vào trạng thái nguy hiểm dù chạy qua hàng tỷ bước? Kiểm thử đơn vị (unit test) chỉ chứng minh được cho vài chục trường hợp hữu hạn. **Quy nạp (Induction)** là cơ chế toán học cho phép chứng minh một khẳng định $P(n)$ đúng cho **vô hạn trường hợp** bằng hai bước hữu hạn: kiểm tra điểm xuất phát và chứng minh bước chuyển tiếp.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Có ba biến thể quy nạp thường dùng trong khoa học máy tính:

1. **Quy nạp thông thường (Weak Induction):** Chứng minh $P(n_0)$ đúng (Base Case), và giả sử $P(k)$ đúng để chứng minh $P(k+1)$ đúng (Inductive Step).
2. **Quy nạp mạnh (Strong Induction):** Ở bước quy nạp, được phép giả sử **toàn bộ** $P(n_0), P(n_0+1), \dots, P(k)$ đều đúng để suy ra $P(k+1)$. Dạng này cực mạnh khi chứng minh **Định lý Cơ bản của Số học** (mọi số nguyên $n \ge 2$ đều phân tích được thành tích các số nguyên tố) hoặc bài toán chia đôi kích thước $k+1 \to \lfloor (k+1)/2 \rfloor$.
3. **Quy nạp Cấu trúc (Structural Induction):** Định nghĩa một tập cấu trúc đệ quy $S$ (cây nhị phân, biểu thức chính quy, công thức logic), chứng minh mệnh đề đúng với mọi phần tử nguyên tử (Base elements) và chứng minh phép toán tổ hợp bảo toàn tính chất đó.

Hãy xem một chứng minh bất biến (Invariant Proof) cho máy trạng thái — khái niệm nền tảng của MIT 6.042J dùng chung cho cả Automata (Chương 2) và giao thức mật mã (Chương 6). Giả sử một máy trạng thái có tập trạng thái $Q$, trạng thái khởi đầu $q_0$ và quan hệ chuyển $\delta \subseteq Q \times Q$. Tính chất $\mathcal{I}(q)$ là một **Bất biến được bảo toàn (Preserved Invariant)** nếu:
- $\mathcal{I}(q_0)$ đúng ở trạng thái khởi đầu.
- Với mọi bước chuyển hợp lệ $q \to q'$, nếu $\mathcal{I}(q)$ đúng thì $\mathcal{I}(q')$ cũng đúng.

Theo quy nạp theo số bước thực thi $t \ge 0$, mọi trạng thái có thể đạt tới đều thỏa mãn $\mathcal{I}(q)$. Dưới đây là minh họa bằng Python kiểm chứng quy nạp cấu trúc tính chất tổng nút trong cây nhị phân đầy đủ (cơ sở của Merkle Tree) và bất biến trên trò chơi trạng thái modulo:

```python
from dataclasses import dataclass
from typing import Union

@dataclass(frozen=True)
class Leaf:
    tag: bytes

@dataclass(frozen=True)
class Internal:
    left: "MerkleNode"
    right: "MerkleNode"

MerkleNode = Union[Leaf, Internal]

def count_leaves(node: MerkleNode) -> int:
    if isinstance(node, Leaf):
        return 1
    return count_leaves(node.left) + count_leaves(node.right)

def count_internals(node: MerkleNode) -> int:
    if isinstance(node, Leaf):
        return 0
    return 1 + count_internals(node.left) + count_internals(node.right)

# Định lý bằng Quy nạp Cấu trúc: với mọi cây nhị phân đầy đủ T, leaves(T) = internals(T) + 1
# Cơ sở (Leaf): leaves = 1, internals = 0 => 1 = 0 + 1 (Đúng)
# Bước quy nạp (Internal(L, R)):
#   leaves(T) = leaves(L) + leaves(R) = (int(L)+1) + (int(R)+1) = (1 + int(L) + int(R)) + 1 = int(T) + 1
sample_tree = Internal(
    Internal(Leaf(b"L0"), Leaf(b"L1")),
    Internal(Leaf(b"L2"), Internal(Leaf(b"L3"), Leaf(b"L4")))
)
assert count_leaves(sample_tree) == count_internals(sample_tree) + 1
print(f"Lá = {count_leaves(sample_tree)}, Nút trong = {count_internals(sample_tree)} (khớp bất biến L = I + 1)")
```

Một góc nhìn tương đương cực kỳ hữu ích của Quy nạp là **Nguyên lý Sắp thứ tự Tốt (Well-Ordering Principle — WOP)**: mọi tập con khác rỗng các số tự nhiên $\mathbb{N}$ đều có phần tử nhỏ nhất. WOP là vũ khí tối thượng để chứng minh **tính dừng (Termination)** của thuật toán như thuật toán Euclid tìm ước chung lớn nhất ở Chương 3: vì giá trị số dư $r_k \in \mathbb{N}$ giảm nghiêm ngặt $r_0 > r_1 > r_2 > \dots \ge 0$, tập hợp các số dư không thể giảm vô tận mà buộc phải dừng ở một số tự nhiên nhỏ nhất (chính là $0$).

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong phát triển công cụ mật mã và trình biên dịch hiện đại (như chứng minh chính thức HACL* / EverCrypt trong Firefox/NSS, hay ngôn ngữ chứng minh Lean 4 và Verus cho Rust năm 2026), quy nạp cấu trúc và bất biến trạng thái là phương pháp tiêu chuẩn để loại bỏ lỗi tràn chỉ số, treo vòng lặp và lỗi logic giao thức. Trade-off lớn nhất nằm ở chi phí kỹ thuật: viết bất biến vòng lặp và bổ đề phụ trợ bằng tay cho các trình chứng minh định lý (theorem prover) thường tốn gấp $3\text{--}10\times$ dòng lệnh so với mã sản xuất, nên các đội ngũ thường chỉ áp dụng chứng minh quy nạp hình thức cho nhân mật mã cốt lõi (Cryptographic Primitives) và máy trạng thái bắt tay giao thức.

---

## 3. Nguyên lý Chuồng bồ câu, Tổ hợp & Nghịch lý Ngày sinh ($\sqrt{2^n}$)

### Lớp 1 — Bài toán & Trực giác thực tế

Hai câu hỏi hóc búa xuất hiện ngay lập tức khi kỹ sư thiết kế hệ thống lưu trữ hay mật mã:
1. Tại sao một thuật toán nén không mất dữ liệu (như `gzip`, `zstd`) **không bao giờ** có thể nén ngắn mọi tệp tin có thể?
2. Nếu một hàm băm tạo ra chuỗi nhị phân dài $n = 64$ bit (có tới $2^{64} \approx 1.84 \times 10^{19}$ giá trị khác nhau!), cần bao nhiêu thông điệp ngẫu nhiên để xác suất hai thông điệp vô tình trùng nhau vượt quá 50%? Trực giác thông thường đoán là $2^{63}$, nhưng con số thực tế nhỏ đến giật mình: chỉ khoảng **$5.1 \times 10^9$** (chưa đầy 5 tỷ!), tức gần căn bậc hai $2^{32}$!

Đó chính là sức mạnh của **Nguyên lý Chuồng bồ câu (Pigeonhole Principle)** và **Nghịch lý Ngày sinh (Birthday Paradox)**.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

**Nguyên lý Chuồng bồ câu:** Nếu đặt $m$ chú chim vào $k$ chuồng với $m > k$, tồn tại ít nhất một chuồng chứa tối thiểu $\lceil m / k \rceil \ge 2$ chú chim. Hệ quả tức thì:
- **Không tồn tại hàm nén toàn vẹn cho mọi đầu vào:** Số lượng chuỗi bit có độ dài tối đa $L-1$ là $\sum_{i=0}^{L-1} 2^i = 2^L - 1$, luôn nhỏ hơn số chuỗi độ dài đúng $L$ là $2^L$. Vì thế, mọi thuật toán nén giảm kích thước ít nhất một tệp buộc phải làm phình to (hoặc giữ nguyên) một tệp khác.
- **Mọi hàm băm mật mã đều có vô hạn va chạm:** Ánh xạ $H: \{0,1\}^* \to \{0,1\}^n$ có miền xác định vô hạn nhưng miền giá trị chỉ có $2^n$ phần tử, nên chắc chắn tồn tại cặp $x \neq y$ sao cho $H(x) = H(y)$. Mục tiêu của hàm băm mật mã không phải *không có va chạm*, mà là *không ai tính nổi va chạm trong thời gian thực tế*.

Từ Nguyên lý Chuồng bồ câu (biên chắc chắn $100\%$ sau $N + 1$ mẫu), ta chuyển sang câu hỏi xác suất: cần bao nhiêu mẫu $k$ trong tập $N = 2^n$ khả năng để xác suất xuất hiện va chạm đầu tiên vượt ngưỡng $p$?

Lấy xác suất $k$ mẫu đôi một phân biệt:
$$P(\text{không va chạm}) = \prod_{i=0}^{k-1} \left(1 - \frac{i}{N}\right)$$

Sử dụng bất đẳng thức $1 - x \le e^{-x}$ (xấp xỉ rất sát khi $x \ll 1$):
$$P(\text{không va chạm}) \approx \exp\!\left(-\sum_{i=0}^{k-1} \frac{i}{N}\right) = \exp\!\left(-\frac{k(k-1)}{2N}\right)$$

Suy ra xác suất có ít nhất một va chạm là:
$$P(\text{va chạm}) \approx 1 - \exp\!\left(-\frac{k(k-1)}{2N}\right)$$

Đặt $P(\text{va chạm}) = 0.5$ và giải cho $k$:
$$\frac{k^2}{2N} \approx \ln(2) \implies k \approx \sqrt{2 \ln(2) \cdot N} \approx 1.1774 \sqrt{N} = 1.1774 \cdot 2^{n/2}$$

Tại sao ngưỡng này lại giảm từ $N$ xuống $\sqrt{N}$? Vì với $k$ phần tử, số lượng **cặp** có thể ghép đôi nhau là tổ hợp $\binom{k}{2} = \frac{k(k-1)}{2}$, tăng theo hàm bậc hai $O(k^2)$! Bảng sau cho thấy sự khác biệt sống còn giữa ba chỉ số an toàn của một hàm băm $n$-bit:

| Độ dài đầu ra $n$ | Chống Tiền ảnh (Preimage) | Chống Va chạm (Birthday $\approx 2^{n/2}$) | Thực trạng & Quyết định Kiến trúc 2026 |
| :--- | :--- | :--- | :--- |
| **64 bit** (xxHash64, FNV) | $2^{64}$ phép thử | **$2^{32} \approx 4.29 \times 10^9$** | Tuyệt đối không dùng cho bảo mật; chỉ dùng cho bảng băm nội bộ / checksum |
| **96 bit** (AES-GCM Nonce) | — | **$2^{48}$** (50%), **$2^{32}$** (rủi ro $2^{-33}$) | **Giới hạn cứng NIST:** Tối đa $2^{32}$ lần gọi nếu sinh Nonce ngẫu nhiên! |
| **128 bit** (MD5, UUIDv4) | $2^{128}$ | **$2^{64}$** (lý thuyết; MD5 gãy ở $\sim 2^{18}$) | Quá yếu trước tấn công va chạm song song hiện đại (MD5 gãy từ 2004) |
| **160 bit** (SHA-1) | $2^{160}$ | **$2^{80}$** (SHAttered gãy ở $\sim 2^{63.1}$) | Đã bị phá vỡ thực tế năm 2017; bị loại khỏi TLS & Git đang bỏ dần |
| **192 bit** (XChaCha20 Nonce) | — | **$2^{96}$** | Sinh Nonce ngẫu nhiên thuần túy thoải mái không bao giờ lo trùng |
| **256 bit** (SHA-256, BLAKE3) | $2^{256}$ | **$2^{128}$** | **Chuẩn vàng 2026** cho độ an toàn chống va chạm mức 128-bit |

Hãy kiểm chứng công thức Birthday Bound bằng Python cho cả trường hợp cổ điển 365 ngày lẫn trường hợp Nonce 32-bit/64-bit/96-bit:

```python
import math

def birthday_prob(k: int, space_bits: int | None = None, N: int | None = None) -> float:
    if N is None:
        N = 1 << space_bits
    # Dùng log-xấp xỉ an toàn cho N khổng lồ (tránh tràn số thực)
    exponent = -(k * (k - 1)) / (2.0 * N)
    return 1.0 - math.exp(exponent)

def samples_for_prob(p: float, space_bits: int) -> float:
    # k ≈ sqrt(-2 * N * ln(1 - p))
    return math.sqrt(-2.0 * (2.0 ** space_bits) * math.log(1.0 - p))

print(f"23 người, 365 ngày -> P(trùng) = {birthday_prob(23, N=365):.4%}")
print(f"50 người, 365 ngày -> P(trùng) = {birthday_prob(50, N=365):.4%}")
print(f"64-bit hash: 50% va chạm tại k = {samples_for_prob(0.5, 64):,.0f} (~2^32)")
print(f"96-bit GCM nonce ngẫu nhiên: 2^32 gói -> P(trùng) = {birthday_prob(1 << 32, 96):.2e}")
print(f"96-bit GCM nonce ngẫu nhiên: 2^40 gói -> P(trùng) = {birthday_prob(1 << 40, 96):.2e}")
```

Ngoài Nghịch lý Ngày sinh, công cụ tổ hợp **Nguyên lý Bù trừ (Inclusion–Exclusion)** tính lực lượng hợp của nhiều tập hợp:
$$|A \cup B \cup C| = |A| + |B| + |C| - |A \cap B| - |A \cap C| - |B \cap C| + |A \cap B \cap C|$$
và **Đếm hai cách (Double Counting)** là nền tảng để tính số phần tử khả nghịch trong vành modulo (hàm Euler $\varphi(n)$ ở Chương 3) và đánh giá không gian tìm kiếm vét cạn.

### Lớp 3 — Đánh giá 2026 & Trade-offs

Sai lầm phổ biến nhất ngoài production năm 2026 liên quan đến Nghịch lý Ngày sinh là dùng **UUIDv4 (122 bit ngẫu nhiên)** làm khóa chính toàn cục mà vẫn bình yên, nhưng lại dùng **AES-GCM 96-bit nonce ngẫu nhiên** cho hàng tỷ thông điệp dưới một khóa API duy nhất mà không xoay vòng khóa (key rotation). Khi thiết kế hệ thống lưu trữ hay giao thức truyền tải, ranh giới đánh đổi rất rõ ràng: **bất cứ trường định danh nào không được cấp phát tuần tự mà chọn ngẫu nhiên và yêu cầu tính duy nhất tuyệt đối đều phải dài gấp đôi mức bảo mật mong muốn** (tối thiểu 192–256 bit cho bảo mật 96–128 bit).

---

## 4. Quan hệ, Thứ tự Bộ phận (DAG/Hasse) & Nền tảng Lý thuyết Đồ thị

*(Ghi chú phạm vi: Các thuật toán duyệt đồ thị BFS/DFS, tìm đường đi ngắn nhất Dijkstra/Bellman-Ford và cây khung đã được trình bày chi tiết trong `dsa-algorithms`. Phần này tập trung vào giải phẫu cấu trúc đại số của Quan hệ, Poset/Hasse và các bất biến Lý thuyết Đồ thị nền tảng cho Automata và Mật mã học.)*

### Lớp 1 — Bài toán & Trực giác thực tế

Trong một đồ thị phụ thuộc gói phần mềm (`pkgA` cần `pkgB`, `pkgB` cần `pkgC`) hoặc lịch sử commit Git, quan hệ *"phải hoàn thành trước"* không sắp xếp mọi cặp đối tượng trên một đường thẳng duy nhất như số tự nhiên ($3 < 5$). Hai gói độc lập có thể cài theo thứ tự nào cũng được, miễn không tạo thành vòng lặp phụ thuộc (`A` cần `B` và `B` cần `A`). Cấu trúc mô tả quan hệ thứ tự linh hoạt như vậy gọi là **Tập Sắp thứ tự Bộ phận (Partial Order / Poset)**, hay biểu diễn trực quan bằng **Đồ thị Có hướng Không Chu trình (DAG)** và **Sơ đồ Hasse**.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Cho quan hệ hai ngôi $R \subseteq A \times A$. Bốn tính chất cơ bản phân chia quan hệ thành hai họ quan trọng bậc nhất trong khoa học máy tính:

1. **Quan hệ Tương đương (Equivalence Relation):** Thỏa mãn **Phản xạ** ($aRa$), **Đối xứng** ($aRb \implies bRa$) và **Bắc cầu** ($aRb \land bRc \implies aRc$). Mọi quan hệ tương đương phân hoạch tập $A$ thành các **lớp tương đương rời nhau**. Ví dụ kinh điển nhất ở Chương 3 là quan hệ đồng dư modulo $n$: $a \equiv b \pmod n$.
2. **Quan hệ Thứ tự Bộ phận (Partial Order $\preceq$):** Thỏa mãn **Phản xạ** ($a \preceq a$), **Phản đối xứng** ($a \preceq b \land b \preceq a \implies a = b$) và **Bắc cầu** ($a \preceq b \land b \preceq c \implies a \preceq c$). Nếu mọi cặp phần tử đều so sánh được với nhau, ta có **Thứ tự Toàn phần (Total Order)**.

**Sơ đồ Hasse & DAG:** Nếu vẽ quan hệ thứ tự bộ phận dưới dạng đồ thị có hướng, nó chắc chắn là một **DAG** (vì nếu có chu trình $a \preceq b \preceq \dots \preceq a$, theo tính bắc cầu và phản đối xứng mọi đỉnh trên chu trình phải bằng nhau). Sơ đồ Hasse tối giản DAG bằng cách: (a) bỏ các khuyên tự trỏ $a \preceq a$, (b) bỏ mọi cạnh suy ra được qua bắc cầu (nếu $a \prec b$ và $b \prec c$ thì bỏ cạnh $a \to c$), và (c) đặt phần tử lớn hơn ở phía trên để ngầm hiểu chiều mũi tên từ dưới lên.

```text
Ví dụ Poset ước số của 12 theo quan hệ chia hết (a | b):
Sơ đồ Hasse (đã lược khuyên và cạnh bắc cầu 1->4, 1->6, 1->12, 2->12, 3->12):

         [12]
        /    \
      [4]    [6]
       |    /   \
      [2]--'    [3]
        \      /
          [1]

Mọi thứ tự tô-pô hợp lệ (Topological Sort) đều là một mở rộng tuyến tính của Poset:
Ví dụ: 1 -> 2 -> 3 -> 4 -> 6 -> 12  HOẶC  1 -> 3 -> 2 -> 6 -> 4 -> 12
```

Chuyển sang **Lý thuyết Đồ thị tổng quát** $G = (V, E)$, năm kết quả cấu trúc kinh điển thường xuyên xuất hiện trong phân tích máy trạng thái, mạng và thiết kế mật mã:

- **Bổ đề Bắt tay (Handshaking Lemma):** Trong mọi đồ thị vô hướng, tổng bậc các đỉnh bằng đúng hai lần số cạnh: $\sum_{v \in V} \deg(v) = 2|E|$. Hệ quả trực tiếp: số đỉnh có bậc lẻ luôn là một **số chẵn** (nếu không, tổng bậc không thể chẵn).
- **Đường đi Euler (Eulerian Trail) vs Chu trình Hamilton (Hamiltonian Cycle):**
  - *Euler (đi qua mọi **cạnh** đúng 1 lần):* Tồn tại điều kiện cần và đủ kiểm tra được trong thời gian tuyến tính $O(|V| + |E|)$ — đồ thị liên thông có đúng $0$ đỉnh bậc lẻ (chu trình Euler) hoặc $2$ đỉnh bậc lẻ (đường đi Euler).
  - *Hamilton (đi qua mọi **đỉnh** đúng 1 lần):* Là bài toán **NP-đầy đủ**! Không có điều kiện bậc đỉnh đơn giản nào phân loại nhanh được. Sự đối lập giữa Euler (dễ $P$) và Hamilton (khó $NP$) là bài học kinh điển về ranh giới độ phức tạp thuật toán.
- **Đồ thị Hai phía (Bipartite Graph) & Ghép cặp (Matching):** Một đồ thị chia được tập đỉnh thành $L \cup R$ sao cho mọi cạnh chỉ nối giữa $L$ và $R$ **khi và chỉ khi** đồ thị không chứa chu trình độ dài lẻ. Theo **Định lý Hôn nhân Hall (Hall's Marriage Theorem)**, tồn tại phép ghép cặp phủ toàn bộ $L$ khi và chỉ khi với mọi tập con $S \subseteq L$, tập hàng xóm $|N(S)| \ge |S|$.
- **Đồ thị Phẳng (Planar Graph) & Tô màu (Coloring):** Với đồ thị phẳng liên thông không cạnh cắt chéo, **Công thức Euler** khẳng định:
  $$V - E + F = 2$$
  Từ đây suy ra mọi đồ thị phẳng đơn ($V \ge 3$) có tối đa $E \le 3V - 6$ cạnh, buộc phải có ít nhất một đỉnh bậc $\le 5$ — từ đó chứng minh nhanh bằng quy nạp mọi đồ thị phẳng tô được tối đa 5 màu (và Định lý 4 màu chứng minh bằng máy tính với 1,936 cấu hình khả rút gọn). Trong trình biên dịch, tô màu đồ thị xung đột (Register Allocation) ánh xạ các biến sống đồng thời vào số thanh ghi CPU hữu hạn!

```python
# Kiểm tra đồ thị hai phía (2-coloring) và tính số cạnh/miền cho đồ thị phẳng
from collections import deque

def is_bipartite(adj: dict[int, list[int]]) -> tuple[bool, dict[int, int]]:
    color: dict[int, int] = {}
    for start in adj:
        if start in color:
            continue
        color[start] = 0
        q = deque([start])
        while q:
            u = q.popleft()
            for v in adj[u]:
                if v not in color:
                    color[v] = 1 - color[u]
                    q.append(v)
                elif color[v] == color[u]:
                    return False, color  # Phát hiện chu trình lẻ!
    return True, color

# K_4 (đồ thị đầy đủ 4 đỉnh) là đồ thị phẳng: V=4, E=6 => F = 2 - V + E = 4 mặt (tính cả mặt ngoài)
k4 = {0: [1, 2, 3], 1: [0, 2, 3], 2: [0, 1, 3], 3: [0, 1, 2]}
bip, _ = is_bipartite(k4)
V, E = len(k4), sum(len(nbs) for nbs in k4.values()) // 2
F = 2 - V + E
print(f"K4: Bipartite={bip} (có tam giác 0-1-2), V={V}, E={E}, F={F}, E <= 3V-6: {E <= 3*V - 6}")
```

:::modern2026 Toán Rời rạc & Đồ thị trong Kỷ nguyên 2026: Merkle-DAG, SAT & Bất biến Bảo mật | status=valid
Các khái niệm từ MIT 6.042J vẫn nguyên vẹn giá trị nền tảng năm 2026 nhưng quy mô ứng dụng đã thay đổi: thứ tự bộ phận DAG không chỉ dùng cho `Makefile` mà vận hành chuỗi khối hướng DAG, hệ thống lưu trữ bất biến (Git, IPFS, OCI artifacts) và đồ thị tính toán trình biên dịch; bài toán tô màu đồ thị điều phối cấp phát thanh ghi trong LLVM/Cranelift; và nghịch lý ngày sinh trực tiếp định ra chính sách tự động xoay khóa (key rotation) trong tiêu chuẩn TLS 1.3 và WireGuard.
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs

Khi áp dụng mô hình đồ thị vào phân tích phụ thuộc hay máy trạng thái mật mã, bẫy lớn nhất là quên điều kiện tiên quyết: giả định đồ thị không có chu trình khi đầu vào chưa qua kiểm chứng DAG (dẫn đến đệ quy vô tận hoặc deadlock), hoặc lầm tưởng mật độ cạnh thưa là bảo đảm đồ thị phẳng. Với hệ thống phụ thuộc thực tế (như gói phần mềm hay kiểm tra `prerequisites` trong kho tài liệu), luôn chạy kiểm tra chu trình bằng thuật toán tô-pô Kahn hoặc 3-color DFS ($O(V + E)$) trước khi thực thi quy nạp.

---

## Tóm tắt Chương 1

Chương 1 đã dựng lên bộ từ điển và tư duy chứng minh cho toàn bộ phần còn lại của cuốn sách:
- **Logic & Lượng từ:** Phản đảo $\neg Q \rightarrow \neg P$, luật De Morgan và sự khác biệt tuyệt đối khi đảo thứ tự $\forall \exists$ giúp phát biểu chuẩn xác các định nghĩa an toàn.
- **Quy nạp & Bất biến:** Quy nạp cấu trúc bảo chứng tính đúng trên cây và biểu thức đệ quy; bất biến trạng thái là cầu nối trực tiếp sang Automata (Chương 2) và bằng chứng giao thức (Chương 6).
- **Birthday Bound ($\sqrt{2^n}$):** Quy luật tổ hợp cặp $\binom{k}{2}$ ép mọi đầu ra hàm băm chống va chạm phải dài tối thiểu $256$ bit để đạt bảo mật $128$ bit, và giới hạn chặt số lần sử dụng Nonce ngẫu nhiên $96$-bit.
- **Thứ tự Bộ phận & Đồ thị:** DAG/Poset mô hình hóa quan hệ thứ tự phụ thuộc, còn các bất biến đồ thị mở đường cho sơ đồ chuyển trạng thái ở Chương 2.

Ở **Chương 2**, chúng ta sẽ đưa khái niệm đồ thị có hướng và quy nạp cấu trúc vào thế giới **Ngôn ngữ Hình thức và Máy Hữu hạn Trạng thái (Automata)** — giải mã từ bảng phân cấp Chomsky đến nguyên nhân sâu xa làm treo API vì lỗ hổng **ReDoS**.
