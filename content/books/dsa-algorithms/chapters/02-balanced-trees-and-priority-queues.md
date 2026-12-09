# Chương 2: Cây Tìm kiếm Cân bằng & Hàng đợi Ưu tiên

Một cây Tìm kiếm Nhị phân (BST — Binary Search Tree) ngây thơ sụp đổ hoàn toàn khi nhận chuỗi khóa đã sắp xếp `[10, 20, 30, 40, ...]`: cây thoái hóa thành danh sách liên kết nghiêng phải, biến mọi phép tìm kiếm, chèn, xóa từ $O(\log N)$ thành $O(N)$ và thậm chí gây tràn ngăn xếp nếu duyệt đệ quy. Để duy trì độ cao $O(\log N)$ trước mọi thứ tự đầu vào bất kỳ (kể cả đầu vào đối kháng), ta cần hai trường phái cân bằng khác nhau: **Cân bằng theo Chiều cao/Màu sắc trên con trỏ** (AVL, Red-Black, Treap) và **Cân bằng Đa nhánh theo Trang nhớ** (B+ Tree), song song với cấu trúc đặc biệt cho cực trị là **Hàng đợi Ưu tiên (Binary / $k$-ary Heap)**.

---

## 1. Cây AVL — Bất biến Cân bằng Chặt & Bốn Phép Xoay

### Lớp 1 — Bài toán & Trực giác thực tế

Nếu ta yêu cầu hai cây con trái và phải của mọi nút chỉ được phép lệch chiều cao tối đa đúng $1$ bậc, liệu chi phí sửa chữa mỗi khi chèn hoặc xóa có quá đắt đỏ không? Adelson-Velsky và Landis (1962) chứng minh câu trả lời là **không**: chỉ bằng 1 hoặc 2 phép xoay cục bộ (đổi vài con trỏ $O(1)$), ta luôn giữ chiều cao cây chặt chẽ nhất có thể, đổi lại thời gian tra cứu luôn ở mức tối thiểu tuyệt đối.

### Lớp 2 — Giải phẫu Cơ chế: Balance Factor, Chiều cao Fibonacci & LL/RR/LR/RL

Tại mọi nút $u$ trong cây AVL, ta định nghĩa **Hệ số Cân bằng (Balance Factor)**:
$$BF(u) = \text{height}(\text{left}(u)) - \text{height}(\text{right}(u)) \in \{-1, 0, +1\}$$
(với quy ước $\text{height}(\text{null}) = 0$, nút lá có $\text{height} = 1$).

- **Chứng minh Chặn trên Chiều cao $h \le 1.44 \log_2(N + 2) - 0.328$:** Gọi $N(h)$ là số nút ít nhất để dựng được một cây AVL hợp lệ chiều cao $h$. Cây tối thiểu chiều cao $h$ phải có một nhánh chiều cao $h-1$ và một nhánh chiều cao $h-2$, cộng thêm nút gốc:
  $$N(h) = 1 + N(h - 1) + N(h - 2), \quad N(1) = 1, \; N(2) = 2$$
  Đây chính là dãy Fibonacci dịch chỉ số: $N(h) = F_{h+2} - 1 \ge \frac{\varphi^{h+2}}{\sqrt{5}} - 1$ với tỷ lệ vàng $\varphi = \frac{1+\sqrt{5}}{2} \approx 1.618$. Lấy logarit cơ số $\varphi$ suy ra $h \le \log_{\varphi}(N + 1) \approx 1.4404 \log_2(N + 2)$. Với $N = 10^9$ phần tử, chiều cao cây AVL tối đa chỉ là **42 tầng**!

Khi chèn một khóa khiến $BF(z) = \pm 2$ tại nút tổ tiên mất cân bằng thấp nhất $z$, có chính xác **4 hình thái xoay** khôi phục chiều cao cây con về như cũ (nên quá trình chèn chỉ cần tối đa **1 lần xoay đơn hoặc 1 cặp xoay kép** và dừng ngay):

```text
1. CA LL (Left-Left, BF(z)=+2, BF(y)>=0) -> Xoay Phải tại z (RightRotate(z)):
       z                y
      / \              / \
     y   T4   ===>    x   z
    / \                  / \
   x   T3               T3  T4

2. CA RR (Right-Right, BF(z)=-2, BF(y)<=0) -> Xoay Trái tại z (LeftRotate(z)):
     z                    y
    / \                  / \
   T1  y      ===>      z   x
      / \              / \
     T2  x            T1  T2

3. CA LR (Left-Right, BF(z)=+2, BF(y)=-1) -> Xoay Trái tại y, rồi Xoay Phải tại z:
       z                  z                  x
      / \                / \                / \
     y   T4   ===>      x   T4   ===>      y   z
    / \                / \                / \ / \
   T1  x              y  T3              T1 T2 T3 T4
      / \            / \
     T2 T3          T1 T2

4. CA RL (Right-Left, BF(z)=-2, BF(y)=+1) -> Xoay Phải tại y, rồi Xoay Trái tại z:
     z                  z                    x
    / \                / \                  / \
   T1  y      ===>    T1  x      ===>      z   y
      / \                / \              / \ / \
     x   T4             T2  y            T1 T2 T3 T4
    / \                    / \
   T2 T3                  T3 T4
```

*Lưu ý quan trọng khi xóa nút trong AVL:* Khác với thao tác chèn chỉ xoay tối đa 1 điểm rồi dừng vì chiều cao cây con trở về $h$ cũ, khi **xóa** một nút, phép xoay khôi phục $BF$ tại $z$ có thể làm chiều cao cây con tại $z$ giảm đi $1$ (từ $h$ xuống $h-1$). Do đó, mất cân bằng có thể lan truyền ngược lên nút cha và yêu cầu tới $\Theta(\log N)$ phép xoay dọc đường đi lên gốc trong trường hợp xấu nhất.

```cpp
// Cài đặt lõi cây AVL (C++20) — Chú ý thứ tự cập nhật chiều cao sau xoay
struct AVLNode {
    int key;
    int height = 1;
    AVLNode* left = nullptr;
    AVLNode* right = nullptr;
};

int height(AVLNode* n) { return n ? n->height : 0; }
int balance_factor(AVLNode* n) { return n ? height(n->left) - height(n->right) : 0; }
void update_height(AVLNode* n) {
    n->height = 1 + (height(n->left) > height(n->right) ? height(n->left) : height(n->right));
}

AVLNode* rotate_right(AVLNode* z) {
    AVLNode* y = z->left;
    AVLNode* T3 = y->right;
    y->right = z;
    z->left = T3;
    update_height(z); // Bắt buộc cập nhật nút con z trước khi cập nhật nút cha mới y!
    update_height(y);
    return y;
}

AVLNode* rotate_left(AVLNode* z) {
    AVLNode* y = z->right;
    AVLNode* T2 = y->left;
    y->left = z;
    z->right = T2;
    update_height(z);
    update_height(y);
    return y;
}

AVLNode* rebalance(AVLNode* node) {
    update_height(node);
    int bf = balance_factor(node);
    if (bf > 1) {
        if (balance_factor(node->left) < 0) node->left = rotate_left(node->left); // LR
        return rotate_right(node); // LL hoặc phần cuối LR
    }
    if (bf < -1) {
        if (balance_factor(node->right) > 0) node->right = rotate_right(node->right); // RL
        return rotate_left(node);  // RR hoặc phần cuối RL
    }
    return node;
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

AVL đạt tốc độ tra cứu nhanh nhất trong nhóm cây BST nhị phân nhờ chiều cao tối đa $1.44 \log_2 N$ (ít tầng nhảy con trỏ hơn Red-Black ~20–28% ở trường hợp lệch). Do đó AVL được ưa chuộng ở các cấu trúc **đọc nhiều, ghi ít** (như bảng định tuyến hoặc thư viện chỉ mục trong RAM tĩnh). Ngược lại, khi tải ghi/xóa liên tục kèm khóa mutex toàn cây, nguy cơ xoay dây chuyền $O(\log N)$ lần khi xóa khiến AVL thua Red-Black Tree.

---

## 2. Cây Đỏ-Đen (Red-Black Tree) & Bất biến Độ cao Đen

### Lớp 1 — Bài toán & Trực giác thực tế

Làm thế nào giữ được cây cao tối đa $O(\log N)$ mà **cả chèn lẫn xóa đều chỉ xoay tối đa $O(1)$ lần** (cụ thể $\le 2$ phép xoay khi chèn và $\le 3$ phép xoay khi xóa), đồng thời không tốn cả một số nguyên `height` ở mỗi nút? Câu trả lời của Rudolf Bayer và Guibas–Sedgewick là **Red-Black Tree**: thay vì đo chiều cao chính xác, ta nới lỏng tỷ lệ chênh lệch nhánh dài nhất tối đa gấp đôi nhánh ngắn nhất, và chỉ dùng duy nhất **1 bit màu** (Đỏ hoặc Đen).

### Lớp 2 — Giải phẫu 5 Bất biến & Cơ chế Sửa màu/Xoay

Mọi cây Red-Black chuẩn (với mọi lá rỗng quy ước là nút giả `NIL` màu Đen) bắt buộc duy trì **5 bất biến**:
1. Mỗi nút có màu **Đỏ (RED)** hoặc **Đen (BLACK)**.
2. Nút gốc (**Root**) luôn màu **Đen**.
3. Mọi nút lá `NIL` (sentinel) đều màu **Đen**.
4. **Không có hai nút Đỏ liên tiếp (No Red-Red):** Nếu một nút màu Đỏ, cả hai con của nó bắt buộc phải là màu Đen.
5. **Bất biến Độ cao Đen (Black-Height Invariant):** Với bất kỳ nút $u$ nào, mọi đường đi đơn từ $u$ xuống một lá `NIL` hậu duệ đều đi qua **đúng cùng một số lượng nút Đen**, ký hiệu là $bh(u)$ (không tính chính $u$).

**Chứng minh Chiều cao $h \le 2 \log_2(N + 1)$:**
- Bất kỳ cây con gốc $u$ có độ cao đen $bh(u)$ đều chứa ít nhất $2^{bh(u)} - 1$ nút trong (cắt bỏ các nút Đỏ hoặc quy nạp theo độ sâu đen).
- Mặt khác, do không có hai nút Đỏ liền kề (bất biến 4), trên một đường đi dài $h$ từ gốc tới `NIL`, tối đa chỉ một nửa số nút được phép là Đỏ, suy ra ít nhất một nửa là Đen: $bh(\text{root}) \ge h / 2$.
- Kết hợp hai bất đẳng thức: $N \ge 2^{h/2} - 1 \implies h \le 2 \log_2(N + 1)$.

**Cơ chế Chèn (Insert Fixup):** Nút mới $z$ luôn được tô màu **Đỏ** (để không bao giờ phá vỡ Bất biến 5 về độ cao đen!). Nếu nút cha $p$ màu Đen thì xong ngay. Nếu cha $p$ màu Đỏ (vi phạm Red-Red với $z$), chắc chắn ông nội $g$ tồn tại và màu Đen. Lúc này ta nhìn sang **chú $u$** (anh em của $p$):
- **Trường hợp 1 — Chú $u$ màu Đỏ (Recolor O(1)):** Đẩy màu Đen từ ông $g$ xuống cho cả cha $p$ lẫn chú $u$ ($p \to \text{BLACK}, u \to \text{BLACK}, g \to \text{RED}$), không xoay gì cả! Sau đó kiểm tra tiếp từ ông $g$ ngược lên (và nếu $g$ là gốc thì tô lại $g \to \text{BLACK}$).
- **Trường hợp 2 — Chú $u$ màu Đen & hình chữ chi (Triangle: LR hoặc RL):** Xoay tại cha $p$ để duỗi thẳng thành đường thẳng (biến về Trường hợp 3).
- **Trường hợp 3 — Chú $u$ màu Đen & đường thẳng (Line: LL hoặc RR):** Xoay tại ông $g$ và tráo màu $(p \leftrightarrow g)$: $p$ mới trở thành gốc con màu Đen, $g$ thành con màu Đỏ. Do $p$ màu Đen, bất biến Red-Red được khôi phục triệt để và **vòng lặp dừng ngay** (tối đa 2 phép xoay!).

**Cơ chế Xóa (Delete Fixup — "Double Black"):** Nếu nút bị tháo rời khỏi cây là màu Đỏ, độ cao đen không đổi — xong ngay. Nếu nút bị tháo màu Đen, nhánh con thay thế $x$ gánh thêm một "nợ đen" (gọi là **Double Black**). Ta giải quyết nợ đen bằng cách mượn từ anh em $w$ của $x$ qua 4 trường hợp đối xứng: (1) $w$ Đỏ $\to$ xoay + đổi màu đưa về $w$ Đen; (2) $w$ Đen và hai con của $w$ đều Đen $\to$ rút 1 đen của $x$ và $w$ đẩy lên cha; (3) $w$ Đen, con gần Đỏ, con xa Đen $\to$ xoay tại $w$ đưa Đỏ ra xa; (4) $w$ Đen, con xa Đỏ $\to$ xoay tại cha + tô Đen con xa, chấm dứt hoàn toàn chỉ sau tối đa **3 phép xoay**!

:::concept Đối chiếu từng bước AVL vs Red-Black khi chèn chuỗi [10, 20, 30, 15, 12, 13]
Quan sát sự khác biệt bản chất giữa cân bằng chặt AVL và cân bằng độ cao đen Red-Black trên cùng một chuỗi chèn 6 khóa `[10, 20, 30, 15, 12, 13]` (bạn có thể chạy từng bước trong Interactive Lab ngay bên dưới):
- **Bước 1 (Chèn `10, 20`):** Cả hai tạo cây gốc `10` với con phải `20` (AVL: `BF(10)=-1`; RB: `10(B)->R:20(R)`).
- **Bước 2 (Chèn `30`):** Cả hai kích hoạt phép xoay đơn **RR (`LeftRotate@10`)**, đưa `20` lên làm gốc với hai con `10` và `30` (RB tô `20(B)`, `10(R)`, `30(R)`).
- **Bước 3 (Chèn `15` dưới `10->R`):** AVL giữ nguyên không xoay (`BF(20)=+1`, hợp lệ!). Red-Black gặp vi phạm Red-Red tại `10(R)->15(R)`, nhưng vì chú `30(R)` màu Đỏ nên chỉ thực hiện **Recolor** (`10->B`, `30->B`, `20->B` vì là gốc, `bh=2`), **0 phép xoay**.
- **Bước 4 (Chèn `12` dưới `15->L`):** Cả hai cùng kích hoạt **Xoay kép RL** (`RightRotate@15` rồi `LeftRotate@10`), đưa `12` lên thay `10`. Trong RB, `12` thành Đen, `10` và `15` thành Đỏ.
- **Bước 5 (Chèn `13` dưới `15->L`):** Đây là bước phân tách bản chất! Trong **AVL**, nhánh trái của `20` tăng lên chiều cao $3$ trong khi nhánh phải (`30`) chỉ cao $1 \implies BF(20)=+2$, buộc AVL thực hiện thêm **Xoay kép LR (`LeftRotate@12` + `RightRotate@20`)** đẩy `15` lên làm gốc mới (tổng **5 phép xoay**, chiều cao cuối $h=3$). Ngược lại, trong **Red-Black**, `15(R)->13(R)` có chú `10(R)` màu Đỏ nên chỉ **Recolor** (`10->B`, `15->B`, `12->R`) với **0 phép xoay** (tổng chỉ **3 phép xoay**, chiều cao $h=4$, vẫn thỏa mãn tuyệt đối $bh=2$)!
:::

### Lớp 3 — Đánh giá 2026 & Kỹ thuật Đóng gói Pointer Bit

Trong nhân Linux (`struct rb_node` dùng cho bộ lập lịch CPU EEVDF và quản lý vùng nhớ ảo VMA `maple_tree`/`rbtree`) và `std::map` C++, Red-Black Tree không lãng phí 4–8 byte cho trường `color`: vì mọi `struct rb_node` được căn chỉnh tối thiểu theo bội số 8 byte (3 bit thấp của con trỏ `parent` luôn bằng `000`), nhân Linux nhúng trực tiếp bit màu `RED=0 / BLACK=1` vào **bit 0 (`LSB`) của con trỏ `__rb_parent_color`** (`unsigned long`)! Điều này giảm kích thước mỗi nút xuống chỉ còn đúng 24 byte (`parent_color`, `left`, `right`).

---

## 3. Cây B+ Tree — Tối ưu Trang nhớ 4KB/16KB & Quét dải

*(Lưu ý: Tầng lưu trữ SQL, Slotted Page và MVCC đã được trình bày trong **SQL · Ch.04**; phần này giải phẫu toán học tính toán fanout, cấu trúc nút và thuật toán split/merge của B+ Tree dưới góc nhìn DSA).*

### Lớp 1 — Bài toán & Trực giác thực tế

AVL và Red-Black Tree tối ưu số phép so sánh trong CPU ($\log_2 N$), nhưng lại làm việc cực tệ khi mỗi nút nằm trên trang đĩa SSD (4KB–16KB) hoặc thậm chí trên RAM lớn khiến mỗi bước rẽ xuống con gây 1 DRAM cache miss. Nếu một lần đọc khối bộ nhớ kéo được cả **4,096 byte** hoặc **16,384 byte**, tại sao ta chỉ đặt đúng **1 khóa** vào đó thay vì nhồi hàng trăm khóa vào cùng một nút để giảm chiều cao cây từ 30 tầng xuống còn **3–4 tầng**?

### Lớp 2 — Giải phẫu Fanout Trang nhớ & Khác biệt với B-Tree

Trong **B-Tree** bậc $m$, cả nút trong (internal node) lẫn nút lá đều chứa payload dữ liệu (hoặc con trỏ bản ghi), làm giảm số khóa dẫn đường nhét vừa một trang. **B+ Tree** khắc phục triệt để bằng hai quy tắc:
1. **Nút trong (Internal Routing Nodes):** Chỉ lưu bộ đôi `(Khóa phân tách, Con trỏ trang con)` — hoàn toàn không chứa dữ liệu bản ghi!
2. **Nút lá (Leaf Nodes):** Lưu toàn bộ khóa và dữ liệu (hoặc `RowID`), đồng thời nối với nhau bằng **danh sách liên kết đôi (`prev_leaf <-> next_leaf`)**.

**Tính toán Fanout thực tế cho trang 4 KB và 16 KB (khóa `int64_t` = 8B, con trỏ trang = 8B):**
- Giả sử tiêu đề trang (`Header`: loại nút, số khóa đang dùng, LSN, con trỏ `next/prev`) chiếm $64$ byte.
- Với **trang 4 KB (4,096 B):** Không gian còn lại $= 4096 - 64 = 4032$ B. Mỗi cặp `(key, child_ptr)` tốn $8 + 8 = 16$ B $\implies$ hệ số nhánh tối đa $M = \lfloor 4032 / 16 \rfloor = \mathbf{252}$ nhánh mỗi nút!
  - Một cây B+ Tree 4 tầng đầy 70% ($m_{\text{eff}} \approx 176$) đã chứa $176^3 \approx \mathbf{5.45\text{ triệu}}$ khóa lá (hoặc ở tầng 4 chứa tới $176^4 \approx \mathbf{960\text{ triệu}}$ khóa!).
- Với **trang 16 KB (16,384 B — chuẩn InnoDB MySQL):** Không gian khả dụng $= 16320$ B $\implies M = \lfloor 16320 / 16 \rfloor = \mathbf{1020}$ nhánh mỗi nút! Chỉ cần **3 tầng** ($1020^3 > 1\text{ tỷ}$) là quản lý trọn vẹn bảng hàng tỷ dòng, trong khi 2 tầng trên cùng nằm gọn cố định trong bộ nhớ đệm RAM!

```text
B+ TREE NODE LAYOUT (Trang 4KB / 16KB — Cache/Page Aligned):
Nút trong (Routing): [Header 64B | ptr0 | K1 | ptr1 | K2 | ptr2 | ... | Km-1 | ptr_m-1]
                                      |           |
Nút lá (Data/RID):   [Header | prev | next | (K_a, Val_a) | (K_b, Val_b) | ...]
                                       ^----------- nối đuôi tuần tự quét RANGE O(K/B)!
```

**Thuật toán Split & Merge:**
- **Chèn gây tràn (Overflow):** Khi nút lá đạt tối đa $L$ phần tử và nhận phần tử thứ $L+1$, ta tách đôi nút thành $\lceil (L+1)/2 \rceil$ và $\lfloor (L+1)/2 \rfloor$, **sao chép (copy-up)** khóa đầu tiên của nút lá phải đẩy lên nút cha để dẫn đường. Nếu nút cha là nút trong cũng đầy $M$ nhánh, ta tách nút trong và **đẩy lên (push-up)** khóa ở chính giữa (không giữ lại ở hai nút con vì nút trong chỉ làm bảng chỉ dẫn). Nếu lan tới gốc khiến gốc tách đôi, cây tăng thêm 1 tầng ở đỉnh — bảo đảm **mọi lá luôn ở chính xác cùng một độ sâu**!
- **Xóa gây thiếu (Underflow $< \lceil M/2 \rceil$):** Ưu tiên **mượn (redistribute)** một phần tử từ nút anh em liền kề nếu anh em còn dư (cập nhật lại khóa phân tách ở cha); nếu cả hai anh em đều ở mức tối thiểu thì **gộp (merge)** hai nút lại và rút khóa phân tách ở cha xuống.

### Lớp 3 — Đánh giá 2026 & Trade-offs

Năm 2026, ngay cả cho cấu trúc hoàn toàn trong RAM (`in-memory`), B+ Tree (`absl::btree_map`, Rust `std::collections::BTreeMap` với $B=6$ chứa tối đa 11 phần tử vừa 1–2 Cache Line) đánh bại `std::map` (Red-Black Tree) gấp **2–5× về tốc độ tra cứu và duyệt tuần tự**, đồng thời tiết kiệm tới **50–70% RAM** nhờ không tốn 24 byte con trỏ trên mỗi phần tử đơn lẻ! Hạn chế duy nhất của B+ Tree trong RAM là **không giữ ổn định con trỏ/iterator** khi nút bị split/merge (nếu ứng dụng lưu con trỏ trực tiếp tới phần tử bên trong map, bắt buộc dùng Red-Black Tree hoặc cấp phát gián tiếp).

---

## 4. Cây Treap (Tree + Heap) & Phép Tách/Gộp (Split/Merge)

### Lớp 1 — Bài toán & Trực giác thực tế

Việc cài đặt đúng hoàn toàn hàm xóa (deletion) trên Red-Black Tree đòi hỏi xử lý nhiều nhánh rẽ đối xứng dễ sai sót, và Red-Black Tree cũng rất khó cắt một dải liên tiếp $[L, R]$ rồi dán vào vị trí khác. Liệu ta có thể đạt chiều cao kỳ vọng $O(\log N)$ chỉ bằng việc tung xúc xắc khi tạo nút mà **không cần ghi nhớ luật màu sắc hay xoay phức tạp** không?

### Lớp 2 — Giải phẫu Bất biến Kép & Cặp hàm `split` / `merge`

**Treap** (Seidel & Aragon, 1996) gắn cho mỗi nút $u$ một cặp `(key, priority)`:
- Thuộc tính **BST theo `key`**: mọi nút cây con trái có `key` $\le u.\text{key} \le$ mọi nút cây con phải.
- Thuộc tính **Max-Heap theo `priority`** (một số nguyên ngẫu nhiên 64-bit chọn lúc tạo nút): $u.\text{priority} \ge$ độ ưu tiên của hai con.

**Định lý Hình dạng Duy nhất (Unique Treap Theorem):** Với một tập bộ đôi `(key, priority)` phân biệt bất kỳ, chỉ tồn tại **duy nhất một cấu trúc cây Treap** bất chấp thứ tự chèn vào cây! Vì nút có `priority` lớn nhất bắt buộc phải nằm ở gốc, chia mảng còn lại thành hai nửa trái/phải và lặp lại đệ quy — cấu trúc này đẳng cấu hoàn toàn với **cây BST chèn theo thứ tự ưu tiên giảm dần (tức thứ tự ngẫu nhiên đều)**. Do đó chiều cao kỳ vọng của Treap là $O(\log N)$ với hằng số cực nhỏ!

Thay vì dùng phép xoay từng bước, các kỹ sư dùng cặp thao tác **Split & Merge** siêu gọn:
- `split(t, k)` tách cây $t$ thành hai cây $(L, R)$ trong đó $L$ chứa mọi khóa $\le k$ và $R$ chứa mọi khóa $> k$ trong $O(\log N)$ kỳ vọng.
- `merge(L, R)` (với điều kiện mọi khóa của $L \le$ mọi khóa của $R$) gộp hai cây thành một bằng cách chọn gốc có `priority` lớn hơn trong $O(\log N)$ kỳ vọng.

```cpp
// Treap Split/Merge — Toàn bộ chèn, xóa, tách dải chỉ trong ~25 dòng!
#include <cstdint>
#include <utility>

struct TreapNode {
    int key;
    uint64_t prio;
    int sz = 1;
    TreapNode *l = nullptr, *r = nullptr;
};

int get_sz(TreapNode* t) { return t ? t->sz : 0; }
void pull(TreapNode* t) { if (t) t->sz = 1 + get_sz(t->l) + get_sz(t->r); }

std::pair<TreapNode*, TreapNode*> split(TreapNode* t, int key) {
    if (!t) return {nullptr, nullptr};
    if (t->key <= key) {
        auto [rl, rr] = split(t->r, key);
        t->r = rl;
        pull(t);
        return {t, rr};
    } else {
        auto [ll, lr] = split(t->l, key);
        t->l = lr;
        pull(t);
        return {ll, t};
    }
}

TreapNode* merge(TreapNode* L, TreapNode* R) {
    if (!L || !R) return L ? L : R;
    if (L->prio > R->prio) {
        L->r = merge(L->r, R);
        pull(L);
        return L;
    } else {
        R->l = merge(L, R->l);
        pull(R);
        return R;
    }
}
```

Nếu thay phép so sánh `t->key <= key` bằng kích thước cây con trái `get_sz(t->l) + 1 <= k`, Treap biến thành **Implicit Treap (Rope / Mảng động hỗ trợ cắt dán & đảo ngược đoạn $[L, R]$ trong $O(\log N)$)** bằng kỹ thuật truyền trễ `lazy reverse`!

### Lớp 3 — Đánh giá 2026 & Trade-offs

Treap (đặc biệt là Implicit Treap và Persistent Treap không cần con trỏ `parent`) cực kỳ mạnh trong trình soạn thảo văn bản lớn (Rope), cấu trúc bất biến (Persistent Functional Trees) và bài toán thao tác đoạn mảng động. Tuy nhiên, vì dùng số ngẫu nhiên PRNG và hàm đệ quy `split`/`merge` cấp phát từng nút rời rạc, Treap không bảo đảm chặn trên *tất-định* (deterministic worst-case) cho hệ thống hard real-time như Red-Black Tree.

---

## 5. Đống Nhị phân (Binary Heap) & $k$-ary Heap Thân thiện Cache

*(Lưu ý: Tránh nhầm lẫn giữa **Binary Heap** — cấu trúc dữ liệu cây ưu tiên — với **Heap Memory** là vùng nhớ cấp phát động của tiến trình đã phân tích trong tài liệu OS).*

### Lớp 1 — Bài toán & Trực giác thực tế

Trong hàng đợi sự kiện (event loop timer), thuật toán nén Huffman, hoặc tìm đường đi ngắn nhất Dijkstra, ta không cần sắp xếp toàn bộ $N$ phần tử hay tìm khóa ở giữa — ta chỉ liên tục cần ba việc: thêm phần tử mới, nhìn phần tử nhỏ nhất (`peek`), và rút phần tử nhỏ nhất (`pop_min`). Binary Heap thực hiện việc này mà **không tốn một byte con trỏ nào** nhờ nhồi cây nhị phân hoàn chỉnh trực tiếp lên một mảng 1 chiều liên tiếp!

### Lớp 2 — Giải phẫu Mảng phẳng, Floyd's $O(N)$ Heapify & $k$-ary Heap

Với mảng `0-indexed` lưu cây nhị phân hoàn chỉnh (mọi tầng trên đầy khít, tầng đáy điền từ trái sang phải):
- **Cha của nút $i$ ($i > 0$):** $\lfloor (i - 1) / 2 \rfloor$
- **Con trái của nút $i$:** $2i + 1$
- **Con phải của nút $i$:** $2i + 2$

Bất biến của **Min-Heap**: với mọi nút $i > 0$, `heap[parent(i)] <= heap[i]`.

```text
MẢNG PHẲNG (0-indexed):  [ 5, 12, 9, 20, 15, 14, 18 ]
Chỉ số i:                  0   1  2   3   4   5   6
Cây logic tương ứng:           5 [0]
                             /       \
                         12 [1]       9 [2]
                        /    \       /    \
                    20 [3]  15 [4] 14 [5] 18 [6]
```

**Hai cơ chế cốt lõi trên mảng phẳng:**
1. **`sift_up(i)` (Chèn phần tử mới):** Đặt phần tử mới vào cuối mảng, liên tục hoán đổi với cha `(i - 1) / 2` chừng nào `heap[i] < heap[parent]` ($O(\log N)$).
2. **`sift_down(i)` (Khi `pop_min` hoặc Heapify):** Đưa phần tử cuối mảng lên lấp vào gốc `heap[0]`, giảm `size`, rồi liên tục đẩy nó xuống bằng cách đổi chỗ với *con nhỏ hơn* trong hai con `2i+1, 2i+2` ($O(\log N)$).

**Chứng minh Thuật toán Dựng Heap của Floyd chạy trong $O(N)$ (thay vì $O(N \log N)$):**
Thay vì gọi `sift_up` $N$ lần từ trên xuống (tốn $O(N \log N)$ vì nửa dưới có $N/2$ lá ở độ sâu tối đa $\log N$), Floyd chạy `sift_down(i)` từ nút nội bộ cuối cùng `i = N/2 - 1` lùi về `0`. Một nút ở độ cao $h$ tính từ lá xuống chỉ tốn tối đa $h$ bước đẩy xuống, và số lượng nút có độ cao $h$ tối đa là $\lceil N / 2^{h+1} \rceil$:
$$\text{Total Cost} \le \sum_{h=0}^{\lfloor \log_2 N \rfloor} \frac{N}{2^{h+1}} \cdot h = \frac{N}{2} \sum_{h=0}^{\infty} \frac{h}{2^h} = \frac{N}{2} \cdot 2 = N \implies \mathbf{O(N)}!$$

**Hỗ trợ `decrease-key` & Mở rộng lên $d$-ary Heap ($4$-ary / $8$-ary):**
- Muốn cập nhật giảm trọng số một đỉnh $v$ đã nằm sẵn trong Heap (cần thiết cho Dijkstra phiên bản không cho phép bản sao trong heap), ta duy trì thêm một mảng ánh xạ `pos[v]` lưu chỉ số hiện tại của đỉnh $v$ trong mảng `heap[]` (cập nhật `pos` mỗi khi hoán đổi 2 nút trong `sift_up` / `sift_down`), giúp `decrease_key(v, new_val)` chạy trong $O(\log N)$.
- **Sức mạnh của $d$-ary Heap ($d = 4$ hoặc $d = 8$):** Con của nút $i$ nằm liên tiếp từ $d \cdot i + 1$ đến $d \cdot i + d$. Với $d = 4$ (4 phần tử liền kề chỉ chiếm 16–32 byte, nằm gọn trong **cùng 1 Cache Line 64 byte**!), chiều cao cây giảm một nửa ($\log_4 N = \frac{1}{2}\log_2 N$). Đặc biệt trong `sift_up` (khi chèn hoặc `decrease-key` — vốn xảy ra nhiều hơn `pop_min` trên đồ thị dày!), cây cao chỉ bằng một nửa giúp giảm **50% số lần truy cập bộ nhớ ngẫu nhiên**!

```cpp
// Floyd Heapify O(N) & 4-ary Heap Sift-Down (tối ưu Cache Line 64B)
#include <cstddef>
#include <utility>
#include <vector>

template <typename T>
void sift_down_4ary(std::vector<T>& h, size_t i, size_t n) {
    T val = std::move(h[i]);
    while (true) {
        size_t c0 = 4 * i + 1;
        if (c0 >= n) break;
        // Quét tối đa 4 con nằm CÙNG 1 Cache Line (h[c0 .. c0+3])
        size_t best = c0;
        size_t limit = (c0 + 4 < n) ? (c0 + 4) : n;
        for (size_t c = c0 + 1; c < limit; ++c) {
            if (h[c] < h[best]) best = c;
        }
        if (!(h[best] < val)) break;
        h[i] = std::move(h[best]); // Dịch chuyển lỗ trống (hole optimization: giảm 50% phép gán!)
        i = best;
    }
    h[i] = std::move(val);
}

template <typename T>
void floyd_heapify_4ary(std::vector<T>& h) {
    if (h.size() < 2) return;
    for (size_t i = (h.size() - 2) / 4 + 1; i-- > 0;) {
        sift_down_4ary(h, i, h.size());
    }
}
```

### Lớp 3 — Đánh giá 2026: Binary / $4$-ary Heap vs Fibonacci & Pairing Heap

| Cấu trúc | `push` | `pop_min` | `decrease_key` | Hằng số Cache & Hệ số RAM | Khuyến nghị Thực tế 2026 |
| :--- | :---: | :---: | :---: | :--- | :--- |
| **Binary Heap (2-ary)** | $O(\log N)$ | $O(\log N)$ | $O(\log N)$ | Cực tốt (`0` con trỏ) | Chuẩn mặc định (`std::priority_queue`) |
| **4-ary / 8-ary Heap** | $O(\log_d N)$ | $O(d \log_d N)$ | $O(\log_d N)$ | **Tốt nhất** (4–8 con chung 1 Cache Line) | **Tốt nhất cho Dijkstra, A\*, Bộ lập lịch Timer** |
| **Pairing Heap** | $O(1)$ | $O(\log N)$ amort. | $o(\log N)$ amort. | Kém (2–3 con trỏ/nút trên Heap) | Chỉ dùng khi cần gộp hai heap (`meld`) $O(1)$ |
| **Fibonacci Heap** | $O(1)$ amort. | $O(\log N)$ amort. | $O(1)$ amort. | **Rất tệ** (4 con trỏ + bool + degree/nút) | Hầu như chỉ có ý nghĩa chứng minh tiệm cận lý thuyết |

:::modern2026 Tại sao Fibonacci Heap thua trên phần cứng năm 2026? | status=valid
Dù trên lý thuyết Fibonacci Heap hạ độ phức tạp Dijkstra từ $O((V + E)\log V)$ xuống $O(E + V\log V)$ nhờ `decrease-key` $O(1)$ khấu hao, trong thực tế một nút Fibonacci Heap tốn 40–48 byte với 4 con trỏ (`parent`, `child`, `left`, `right`) nằm rải rác trên Heap. Chỉ riêng 1–2 lần DRAM cache miss khi cắt nhánh và nối danh sách tròn ở Fibonacci Heap đã lâu hơn toàn bộ $\log_4 N \approx 10$ lần đọc mảng phẳng trên một **4-ary Heap**! Trong mọi thư viện định tuyến 2026 (như OSRM, GraphHopper, Boost, Rust `binary-heap-plus`), `4-ary` hoặc `8-ary` heap (thậm chí không cần `decrease-key`, chỉ dùng lazy deletion với bản sao) đánh bại Fibonacci Heap ở mọi kích thước đồ thị thực tế.
:::
