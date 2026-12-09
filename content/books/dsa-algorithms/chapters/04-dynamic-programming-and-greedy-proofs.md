# Chương 4: Quy hoạch Động & Kỹ thuật Chứng minh Tham lam

Mọi kỹ sư giải thuật đều từng đối mặt với hai câu hỏi đối lập khi đứng trước một bài toán tối ưu hóa tổ hợp: *"Khi nào có thể tự tin chọn bước đi tốt nhất trước mắt (Tham lam) mà không sợ rơi vào bẫy tối ưu cục bộ?"* và *"Khi Tham lam thất bại, làm sao phân rã bài toán lớn thành mạng lưới các bài toán con (Quy hoạch Động) mà không làm bùng nổ bộ nhớ hay thời gian chạy?"* Chương này cung cấp khung tư duy đồ thị **DAG** cho Quy hoạch Động cùng các kỹ thuật nén trạng thái, tối ưu không gian, cây đường thẳng **Li Chao**, và bộ công cụ **Exchange Argument** chứng minh tính đúng đắn tuyệt đối của Tham lam.

---

## 1. Cấu trúc con Tối ưu, DAG Topo & Hai Chiến lược Triển khai DP

### Lớp 1 — Bài toán & Trực giác thực tế

Sự khác biệt cốt lõi giữa **Chia để Trị (Divide & Conquer)** như Merge Sort và **Quy hoạch Động (Dynamic Programming — DP)** nằm ở chỗ: Merge Sort tách mảng thành hai nửa hoàn toàn *độc lập* không giao nhau, còn DP giải các bài toán có **Bài toán con Chồng lấn (Overlapping Subproblems)** — tức nhiều nhánh cùng hỏi đi hỏi lại cùng một trạng thái con. Thay vì tính lại trạng thái đó hàng triệu lần theo cây đệ quy mũ $O(2^N)$, ta lưu kết quả lại mỗi trạng thái đúng một lần để hạ độ phức tạp xuống đa thức.

### Lớp 2 — Giải phẫu Đồ thị Phụ thuộc DAG & Điều kiện Bắt buộc

Bất kỳ bài toán Quy hoạch Động hợp lệ nào cũng có thể biểu diễn chính xác thành một **Đồ thị Có hướng Không Chu trình (DAG — Directed Acyclic Graph)** các trạng thái:
- **Đỉnh $s$:** Một trạng thái con (ví dụ $(i, w)$ là giá trị tốt nhất dùng $i$ món đồ đầu với sức chứa $w$).
- **Cạnh có hướng $u \to v$:** Trạng thái $v$ phụ thuộc trực tiếp vào giá trị của trạng thái $u$ trong công thức truy hồi.
- **Điều kiện Sống còn (Tính không chu trình — Acyclicity):** Đồ thị phụ thuộc **BẮT BUỘC phải là DAG**! Nếu $u$ phụ thuộc $v$ và $v$ lại phụ thuộc $u$ (tồn tại chu trình), công thức truy hồi vô nghĩa (cần chuyển sang hệ phương trình hoặc đồ thị Dijkstra/Bellman-Ford nếu là bài toán đường đi ngắn nhất!).
- **Cấu trúc con Tối ưu (Optimal Substructure):** Lời giải tối ưu cho đỉnh $v$ phải dựng được từ lời giải tối ưu của các đỉnh tiền nhiệm $u$ trên DAG (chỉ cần biết giá trị tối ưu tại $u$, không cần biết $u$ đã đi bằng con đường cụ thể nào — tính chất **Markov** của trạng thái).

```text
MỌI BÀI TOÁN QUY HOẠCH ĐỘNG LÀ TÌM ĐƯỜNG ĐI TỐI ƯU TRÊN DAG:
   [dp[0]] -----> [dp[1]] -----> [dp[2]] -----> ... -----> [dp[N]]
      \              ^              ^                         ^
       \_____________|______________/_________________________|

Hai cách duyệt cùng một DAG:
1. Top-Down (Memoization DFS):  Bắt đầu từ đích dp[N], đệ quy gọi tiền nhiệm và cache kết quả.
   + Ưu điểm: Chỉ chạm đúng các trạng thái thực sự đi tới được; dễ viết khi thứ tự Topo ẩn.
   - Nhược điểm: Tốn stack đệ quy + chi phí gọi hàm + truy cập bảng nhớ ngẫu nhiên.
2. Bottom-Up (Tabulation):      Sắp xếp Topo trạng thái và dùng vòng lặp for tính từ gốc lên đích.
   + Ưu điểm: Zero recursion overhead, thân thiện CPU Cache, dễ nén mảng lăn 1D!
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Năm 2026, cách nhìn DP qua lăng kính DAG xuất hiện trực tiếp trong trình tối ưu truy vấn SQL (`Dynamic Programming Join Ordering` trên DAG tập con các bảng để chọn cây join tối ưu trong PostgreSQL/DuckDB) và bài toán phân đoạn chuỗi/beam search trong bộ giải mã. Khi viết DP trong mã sản xuất, luôn ưu tiên **Bottom-Up** khi không gian trạng thái đặc (dense) để tận dụng vector hóa SIMD và nén bộ nhớ, và chỉ dùng **Top-Down Memoization** khi đồ thị trạng thái cực kỳ thưa (sparse) hoặc điều kiện chuyển trạng thái phức tạp.

---

## 2. Knapsack, LIS $O(N \log N)$, Bitmask DP & Nén Bộ nhớ 1D

### Lớp 1 — Bài toán & Trực giác thực tế

Trong ba bài toán kinh điển của DP — **Cái túi (Knapsack)**, **Dãy con Tăng dài nhất (LIS)** và **Hành trình qua Tập đỉnh (Bitmask TSP)** — việc chọn sai thứ tự vòng lặp hoặc bỏ qua quy hoạch trạng thái phụ dẫn tới sai hoàn toàn kết quả hoặc nổ bộ nhớ $O(NW)$ thành hàng gigabyte RAM.

### Lớp 2 — Giải phẫu Thứ tự Vòng lặp 1D, Patience Sorting & Phép Toán Bit

#### 1. Tối ưu Không gian Rolling 1D Array: 0/1 Knapsack vs Unbounded Knapsack
Xét $N$ món đồ có trọng lượng $w_i$ và giá trị $v_i$, sức chứa tối đa $W$. Công thức 2D gốc cho 0/1 Knapsack là:
$$\text{dp}[i][c] = \max(\text{dp}[i-1][c], \; \text{dp}[i-1][c - w_i] + v_i)$$
Notice rằng hàng $i$ chỉ phụ thuộc hàng $i-1$ tại cột $c$ và cột nhỏ hơn $c - w_i$. Nếu nén xuống **đúng 1 mảng `dp[0..W]`**:
- **0/1 Knapsack (mỗi món chọn tối đa 1 lần):** Ta phải duyệt `c` **TỪ PHẢI SANG TRÁI** (`for c = W down to w_i`). Tại sao? Vì khi cập nhật `dp[c]`, ô `dp[c - w_i]` ở bên trái *vẫn còn giữ giá trị của tầng $i-1$* (chưa bị ghi đè ở vòng lặp hiện tại), bảo đảm món đồ $i$ không bị cộng lặp lại hai lần!
- **Unbounded Knapsack (mỗi món chọn vô hạn lần):** Ta duyệt `c` **TỪ TRÁI SANG PHẢI** (`for c = w_i up to W`). Lúc này ô `dp[c - w_i]` đã được cập nhật ở tầng $i$ hiện tại, tự nhiên cho phép chọn tiếp món $i$ nhiều lần liên tiếp!

#### 2. LIS (Longest Increasing Subsequence) trong $O(N \log N)$
Cách DP ngây thơ $dp[i] = 1 + \max_{j < i, a_j < a_i} dp[j]$ tốn $O(N^2)$. Quan sát ngược lại theo giá trị chiều dài (kỹ thuật **Patience Sorting**): gọi `tails[len]` là **giá trị phần tử kết thúc nhỏ nhất có thể** của một dãy con tăng độ dài `len + 1` đã gặp tính đến hiện tại.
- **Tính chất đơn điệu bất biến:** `tails` luôn là một mảng **tăng chặt** (nếu dãy dài $k+1$ kết thúc bằng $x$, bỏ phần tử cuối đi ta có dãy dài $k$ kết thúc nhỏ hơn $x$, suy ra `tails[k-1] < x <= tails[k]`).
- Khi gặp phần tử mới $x$: tìm vị trí đầu tiên `it = lower_bound(tails, x)` (hoặc `upper_bound` cho dãy không giảm). Nếu `it == tails.end()`, nối $x$ vào cuối (tăng LIS lên 1); ngược lại ghi đè `*it = x` để "hạ thấp ngưỡng kết thúc" giúp các phần tử sau dễ nối dài hơn. Độ phức tạp rơi từ $O(N^2)$ xuống **$O(N \log N)$** và bộ nhớ $O(N)$!

#### 3. Bitmask DP & Duyệt Tập con $O(3^N)$
Khi $N \le 20$–$22$ và trạng thái cần nhớ *tập hợp nào đã thăm* (ví dụ bài toán Người du lịch TSP `dp[mask][u]` hoặc gán việc), ta mã hóa một tập con $S \subseteq \{0, \dots, N-1\}$ thành một số nguyên 32-bit `mask`:
- Kiểm tra phần tử $j \in S$: `(mask >> j) & 1`
- Thêm phần tử $j$ vào $S$: `mask | (1 << j)`
- Xóa phần tử $j$ khỏi $S$: `mask & ~(1 << j)`
- **Thủ thuật duyệt MỌI tập con thực sự `sub` của `mask`:**
  `for (int sub = mask; sub > 0; sub = (sub - 1) & mask)`
  Tổng số lần lặp trên tất cả $2^N$ giá trị `mask` không phải $O(4^N)$ mà chính xác là $\sum_{k=0}^{N} \binom{N}{k} 2^k = (1 + 2)^N = \mathbf{O(3^N)}$ theo nhị thức Newton!

```cpp
// Ba kỹ thuật cốt lõi trong một tệp mẫu: Rolling 0/1 Knapsack, LIS O(N log N) & Held-Karp TSP Bitmask
#include <algorithm>
#include <cstdint>
#include <limits>
#include <vector>

// 1. 0/1 Knapsack nén 1D (duyệt ngược c từ W xuống w[i]) -> O(NW) time, O(W) space
int64_t knapsack_01(int W, const std::vector<int>& w, const std::vector<int64_t>& v) {
    std::vector<int64_t> dp(W + 1, 0);
    for (size_t i = 0; i < w.size(); ++i) {
        for (int c = W; c >= w[i]; --c) {
            dp[c] = std::max(dp[c], dp[c - w[i]] + v[i]);
        }
    }
    return dp[W];
}

// 2. LIS chặt trong O(N log N) qua mảng tails[]
size_t lis_nlogn(const std::vector<int>& a) {
    std::vector<int> tails;
    tails.reserve(a.size());
    for (int x : a) {
        auto it = std::lower_bound(tails.begin(), tails.end(), x);
        if (it == tails.end()) tails.push_back(x);
        else *it = x;
    }
    return tails.size();
}

// 3. Bitmask DP (Held-Karp TSP từ đỉnh 0) -> O(N^2 * 2^N)
int64_t tsp_bitmask(const std::vector<std::vector<int64_t>>& dist) {
    int n = static_cast<int>(dist.size());
    const int64_t INF = std::numeric_limits<int64_t>::max() / 4;
    std::vector<std::vector<int64_t>> dp(1 << n, std::vector<int64_t>(n, INF));
    dp[1][0] = 0; // Chỉ mới thăm đỉnh 0 (mask = 0b0001)
    for (int mask = 1; mask < (1 << n); ++mask) {
        for (int u = 0; u < n; ++u) {
            if (!(mask & (1 << u)) || dp[mask][u] >= INF) continue;
            int unvisited = ((1 << n) - 1) ^ mask;
            // Duyệt nhanh chỉ các bit 1 trong unvisited bằng ctz + clear lowest set bit!
            while (unvisited) {
                int v = __builtin_ctz(unvisited);
                int nxt = mask | (1 << v);
                dp[nxt][v] = std::min(dp[nxt][v], dp[mask][u] + dist[u][v]);
                unvisited &= unvisited - 1;
            }
        }
    }
    int64_t ans = INF;
    int full = (1 << n) - 1;
    for (int u = 1; u < n; ++u) ans = std::min(ans, dp[full][u] + dist[u][0]);
    return ans;
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Với các bài toán Subset Sum hoặc Knapsack có trọng số lớn $W \le 10^7$ mà kết quả chỉ cần boolean (`đạt được / không đạt`), kỹ thuật dùng `std::bitset<W>` (tức nén 64 trạng thái vào 1 thanh ghi `uint64_t` và chuyển trạng thái bằng dịch bit `bs |= (bs << w_i)`) đạt tốc độ thực tế $O(NW / 64)$ — hay thậm chí **$O(NW / 512)$** khi trình biên dịch tự động vector hóa phép OR bit trên AVX-512! Đây là minh họa kinh điển cho sức mạnh kết hợp Bitmask DP và SWAR/SIMD.

---

## 3. Tối ưu hóa DP Bậc cao: Chia để Trị DP & Li Chao Tree (Convex Hull Trick)

### Lớp 1 — Bài toán & Trực giác thực tế

Rất nhiều công thức quy hoạch động phân hoạch hoặc tuyến tính có dạng:
- Phân chia $N$ phần tử thành $K$ nhóm liên tiếp: $\text{dp}[k][i] = \min_{j < i} (\text{dp}[k-1][j] + \text{cost}(j+1, i))$ — tốn $O(K N^2)$.
- Hoặc chọn điểm chuyển tối ưu tuyến tính: $\text{dp}[i] = \min_{j < i} (m_j \cdot x_i + b_j)$ — tốn $O(N^2)$.

Khi $N = 100{,}000$, $O(N^2)$ cần $10^{10}$ phép toán (~10–30 giây), quá chậm! Hai kỹ thuật hình học và tính đơn điệu dưới đây hạ thẳng độ phức tạp xuống **$O(K N \log N)$** hoặc **$O(N \log C)$**.

### Lớp 2 — Giải phẫu Chia để Trị DP & Cây Li Chao (Li Chao Segment Tree)

#### 1. Divide & Conquer DP Optimization (Tính đơn điệu điểm tách `opt`)
Nếu hàm chi phí $\text{cost}(a, b)$ thỏa mãn **Bất đẳng thức Tứ giác (Quadrangle Inequality)**: với mọi $a \le b \le c \le d$,
$$\text{cost}(a, c) + \text{cost}(b, d) \le \text{cost}(a, d) + \text{cost}(b, c)$$
thì điểm tách tối ưu $\text{opt}(k, i)$ (chỉ số $j$ nhỏ nhất tối ưu hóa $\text{dp}[k][i]$) là **hàm đơn điệu không giảm** theo $i$: $\text{opt}(k, i) \le \text{opt}(k, i+1)$!
- **Thuật toán:** Viết hàm `compute(L, R, optL, optR)` tính hàng $k$ bằng cách đặt $mid = \lfloor (L+R)/2 \rfloor$, vét cạn $j \in [\text{optL}, \min(mid-1, \text{optR})]$ để tìm $opt = \text{opt}(k, mid)$, rồi gọi đệ quy hai nửa `compute(L, mid-1, optL, opt)` và `compute(mid+1, R, opt, optR)`.
- Vì ở mỗi trong $\log_2 N$ tầng đệ quy chia đôi khoảng $[L, R]$, tổng độ dài các khoảng tìm kiếm $[\text{optL}, \text{optR}]$ chỉ cộng lại thành $O(N)$, chi phí tính cả tầng $k$ giảm từ $O(N^2)$ xuống **$O(N \log N)$**!

```cpp
// Divide & Conquer DP Optimization: O(K * N * log N) cho bài toán phân hoạch K nhóm
#include <algorithm>
#include <cstdint>
#include <limits>
#include <vector>

template <typename CostFn>
void solve_dc_layer(int L, int R, int optL, int optR,
                    const std::vector<int64_t>& prev_dp,
                    std::vector<int64_t>& cur_dp,
                    CostFn cost) {
    if (L > R) return;
    int mid = L + (R - L) / 2;
    int64_t best_val = std::numeric_limits<int64_t>::max() / 4;
    int best_j = optL;
    int upper = std::min(mid - 1, optR);
    for (int j = optL; j <= upper; ++j) {
        int64_t cand = prev_dp[j] + cost(j + 1, mid);
        if (cand < best_val) {
            best_val = cand;
            best_j = j;
        }
    }
    cur_dp[mid] = best_val;
    solve_dc_layer(L, mid - 1, optL, best_j, prev_dp, cur_dp, cost);
    solve_dc_layer(mid + 1, R, best_j, optR, prev_dp, cur_dp, cost);
}
```

#### 2. Convex Hull Trick & Li Chao Tree (Cây Đường thẳng Không cần Đơn điệu)
Xét bài toán duy trì một tập các đường thẳng $L_j(x) = m_j \cdot x + b_j$ và liên tục:
1. Thêm đường thẳng mới $L(x) = m \cdot x + b$.
2. Truy vấn $\min_{j} L_j(x_q)$ tại tọa độ $x_q$ bất kỳ.

Nếu $m_j$ và $x_q$ đều đơn điệu, ta dùng `std::deque` duy trì bao lồi dưới trong $O(N)$ (CHT kinh điển). Nhưng nếu $m_j$ hoặc $x_q$ **tới theo thứ tự hoàn toàn lộn xộn**, **Li Chao Tree** giải quyết đẹp đẽ chỉ trong ~30 dòng mã!

**Nguyên lý bất biến của Li Chao Tree:** Mỗi nút trên cây phân đoạn quản lý một miền nguyên $[l, r]$ và chỉ lưu **đúng 1 đường thẳng `best` đang có giá trị nhỏ nhất tại điểm giữa `mid = (l + r) / 2`**.
- Khi chèn đường thẳng mới `nw` vào nút quản lý $[l, r]$ (hiện đang giữ `cur`):
  1. Nếu `nw(mid) < cur(mid)` $\implies$ `swap(nw, cur)` (đảm bảo `cur` mới luôn là kẻ thắng tại `mid`!).
  2. Vì hai đường thẳng chỉ cắt nhau tại tối đa 1 điểm, kẻ thua tại `mid` (tức `nw` sau bước swap) **chỉ có thể thắng `cur` ở TỐI ĐA MỘT trong hai nửa** $[l, mid]$ hoặc $[mid+1, r]$!
  3. Kiểm tra giao cắt bằng cách so sánh tại đầu mút trái `nw(l) < cur(l)`: nếu đúng $\implies$ `nw` cắt qua phía bên trái, đẩy `nw` xuống con trái `[l, mid]`; ngược lại kiểm tra `nw(r) < cur(r)`: nếu đúng $\implies$ đẩy `nw` xuống con phải `[mid+1, r]`. Nếu không, `nw` thua hoàn toàn trên toàn đoạn $[l, r]$ và bị loại bỏ ngay!
- **Truy vấn `query(x)`:** Đi từ gốc xuống lá chứa $x$, lấy $\min$ giá trị tại $x$ của đường thẳng giữ ở mọi nút dọc đường đi $\implies$ **$O(\log C)$** với $C$ là độ rộng miền tọa độ (hoặc dùng mảng động/tọa độ nén cho $C \le 10^9$).

:::concept Li Chao Tree — Tại sao chỉ cần xét 1 nửa khi hai đường thẳng cắt nhau?
Giả sử trên đoạn $[l, r]$ có điểm giữa $mid$, đường thẳng `cur` cho giá trị nhỏ hơn đường `nw` tại $mid$ (`cur(mid) <= nw(mid)`). Vì hai đường thẳng bậc nhất $y = m x + b$ phân biệt giao nhau tại nhiều nhất **1 điểm duy nhất** trên toàn trục số thực:
- Nếu giao điểm nằm ở nửa trái $[l, mid)$, thì tại $l$ ta có `nw(l) < cur(l)` và trên toàn nửa phải $[mid, r]$ `cur` chắc chắn nằm dưới `nw` hoàn toàn.
- Nếu giao điểm nằm ở nửa phải $(mid, r]$, thì tại $r$ ta có `nw(r) < cur(r)` và toàn bộ nửa trái $[l, mid]$ thuộc về `cur`.
Nhờ bất biến hình học tuyệt đẹp này, hàm `add_line` chỉ đi xuống tối đa **1 nhánh** (chiều sâu $O(\log C)$), không bao giờ rẽ hai nhánh như cây phân đoạn thông thường!
:::

```cpp
// Li Chao Tree cho bài toán min(m*x + b) trên miền tọa độ [-1e9, 1e9] (Dynamic Sparse Nodes)
#include <algorithm>
#include <cstdint>
#include <limits>
#include <memory>

struct Line {
    int64_t m = 0;
    int64_t b = std::numeric_limits<int64_t>::max() / 4;
    int64_t eval(int64_t x) const { return m * x + b; }
};

struct LiChaoNode {
    Line best;
    std::unique_ptr<LiChaoNode> left, right;
};

void add_line(std::unique_ptr<LiChaoNode>& node, int64_t l, int64_t r, Line nw) {
    if (!node) {
        node = std::make_unique<LiChaoNode>();
        node->best = nw;
        return;
    }
    int64_t mid = l + (r - l) / 2;
    bool left_win = nw.eval(l) < node->best.eval(l);
    bool mid_win  = nw.eval(mid) < node->best.eval(mid);
    if (mid_win) std::swap(node->best, nw); // Đảm bảo node->best luôn thắng tại mid
    if (l == r) return;
    if (left_win != mid_win) {
        // Hai đường đã đổi chỗ thắng-thua giữa l và mid => giao điểm nằm trong [l, mid]
        add_line(node->left, l, mid, nw);
    } else if (nw.eval(r) < node->best.eval(r)) {
        add_line(node->right, mid + 1, r, nw);
    }
}

int64_t query_line(const LiChaoNode* node, int64_t l, int64_t r, int64_t x) {
    if (!node) return std::numeric_limits<int64_t>::max() / 4;
    int64_t res = node->best.eval(x);
    if (l == r) return res;
    int64_t mid = l + (r - l) / 2;
    if (x <= mid) return std::min(res, query_line(node->left.get(), l, mid, x));
    return std::min(res, query_line(node->right.get(), mid + 1, r, x));
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

So với cấu trúc bao lồi động dùng `std::set` lưu tập các đoạn (`LineContainer` ~60 dòng phức tạp với iterator cẩn thận tránh undefined behavior), **Li Chao Tree** (đặc biệt bản dùng mảng phẳng cho tọa độ nén $N$ phần tử — chỉ tốn $4N \times 16$ byte!) hoàn toàn không có nhánh xử lý biên xóa đoạn phức tạp, thân thiện Cache và dễ mở rộng thành **Persistent Li Chao Tree** hoặc ghép vào Heavy-Light Decomposition trên cây.

---

## 4. Kỹ thuật Chứng minh Tham lam: Exchange Argument & Bẫy Tham lam

### Lớp 1 — Bài toán & Trực giác thực tế

Thuật toán tham lam (Greedy) luôn hấp dẫn vì chạy cực nhanh ($O(N \log N)$ hoặc $O(N)$) và code cực ngắn. Nhưng sự nguy hiểm của Tham lam nằm ở chỗ: **một quy tắc tham lam sai vẫn chạy đúng trên 90% test ví dụ nhỏ rồi bất ngờ sai ở trường hợp tinh vi!** Ví dụ với bài toán Lập lịch Khoảng (chọn nhiều cuộc họp không chồng lấn nhất):
- *Chọn cuộc họp bắt đầu sớm nhất?* $\implies$ Sai nếu cuộc họp đầu tiên kéo dài cả ngày `[0, 100]` chặn hết `[1, 2], [2, 3], [3, 4]`.
- *Chọn cuộc họp ngắn nhất?* $\implies$ Sai nếu cuộc họp ngắn `[4, 6]` nằm vắt ngang hai cuộc họp `[1, 5]` và `[5, 9]`.
- *Chọn cuộc họp kết thúc sớm nhất (Earliest Finish Time)?* $\implies$ **ĐÚNG TUYỆT ĐỐI!** Làm thế nào chứng minh chắc chắn $100\%$?

### Lớp 2 — Giải phẫu Chứng minh Exchange Argument & Greedy Stays Ahead

Hai khung chứng minh chuẩn mực trong CLRS và Jeff Erickson (*Algorithms*):

#### Khung 1: Exchange Argument (Lập luận Hoán đổi)
Giả sử bài toán có một lời giải tối ưu $\text{OPT}$ khác với lời giải tham lam $G$. Ta chứng minh bằng quy nạp rằng ta có thể **biến đổi từng bước $\text{OPT}$ thành $G$ bằng các phép hoán đổi cục bộ mà không bao giờ làm xấu giá trị mục tiêu** — suy ra $G$ cũng phải tối ưu ngang $\text{OPT}$!

- **Ví dụ 1 — Lập lịch Tối thiểu Tổng Thời gian Hoàn thành Có Trọng số ($\min \sum w_i C_i$):**
  Có $N$ công việc chạy tuần tự trên 1 CPU, công việc $i$ mất thời gian $t_i > 0$ và trọng số phạt $w_i > 0$. Hỏi thứ tự nào tối thiểu hóa $\sum_{i=1}^N w_i C_i$ (với $C_i$ là thời điểm xong việc $i$)?
  - *Quy tắc tham lam (Smith's Rule):* Sắp xếp giảm dần theo tỷ số $w_i / t_i$ (tức $w_1/t_1 \ge w_2/t_2 \ge \dots$).
  - *Chứng minh Exchange Argument:* Nếu một lịch tối ưu $\text{OPT}$ chưa sắp theo quy tắc trên, chắc chắn tồn tại một **cặp liền kề bị nghịch thế** $(a, b)$ đứng ngay cạnh nhau ($a$ đứng trước $b$) sao cho $w_a / t_a < w_b / t_b \iff w_a t_b < w_b t_a$.
    Đổi chỗ chỉ hai công việc $a$ và $b$ cho nhau. Thời điểm hoàn thành $C_k$ của mọi công việc đứng trước $a$ và đứng sau $b$ **giữ nguyên 100%**! Độ thay đổi tổng chi phí chỉ nằm ở đúng hai công việc $a, b$ (giả sử cặp bắt đầu ở thời điểm $T$):
    $$\Delta \text{Cost} = \text{Cost}_{\text{mới}} - \text{Cost}_{\text{cũ}} = \big(w_b(T + t_b) + w_a(T + t_b + t_a)\big) - \big(w_a(T + t_a) + w_b(T + t_a + t_b)\big) = w_a t_b - w_b t_a < 0!$$
    Chi phí **giảm chặt** sau khi hoán đổi! Điều này mâu thuẫn với giả thiết $\text{OPT}$ là tối ưu (hoặc khi $w_a t_b = w_b t_a$ thì không xấu đi). Lặp lại tối đa $\binom{N}{2}$ lần hoán đổi cặp liền kề, mọi $\text{OPT}$ đều biến thành thứ tự tham lam $G$ $\implies G$ tối ưu tuyệt đối!

#### Khung 2: Greedy Stays Ahead (Tham lam Luôn Dẫn trước)
Thích hợp cho bài toán chọn tập con tối đa không xung đột như **Interval Scheduling (Chọn lịch kết thúc sớm nhất)**:
- Gọi các đoạn được Tham lam chọn (sắp theo thời điểm kết thúc $f$) là $g_1, g_2, \dots, g_k$ và một lời giải tối ưu bất kỳ là $o_1, o_2, \dots, o_m$ (cũng sắp theo thời gian).
- Chứng minh quy nạp theo $r$: $f(g_r) \le f(o_r)$ với mọi $r \le k$ (*tới bước thứ $r$, Tham lam luôn kết thúc sớm hơn hoặc bằng tối ưu!*). Với $r = 1$, đúng vì $g_1$ có $f$ nhỏ nhất toàn tập. Giả sử $f(g_{r-1}) \le f(o_{r-1}) \le s(o_r)$ (thời điểm bắt đầu của $o_r$), suy ra $o_r$ cũng là một ứng viên hợp lệ khi Tham lam đi tìm $g_r$; do Tham lam chọn kết thúc sớm nhất nên $f(g_r) \le f(o_r)$!
- Nếu $m > k$, $f(g_k) \le f(o_k) \le s(o_{k+1})$ suy ra $o_{k+1}$ vẫn hoàn toàn xếp được sau $g_k$, mâu thuẫn với việc Tham lam đã dừng ở $k$! Do đó $k = m$.

#### Khi nào Tham lam Thất bại? (Ví dụ 0/1 Knapsack vs Fractional Knapsack)
Nếu đồ vật có thể **cắt nhỏ (Fractional Knapsack)**, Exchange Argument theo tỷ số $v_i / w_i$ đúng hoàn toàn (vì bạn luôn thay thế 1 kg món tệ hơn bằng 1 kg món có $v/w$ cao hơn). Nhưng trong **0/1 Knapsack** (chỉ được lấy nguyên món), hoán đổi một phần bị cấm: giả sử túi $W=50$, có 3 món `(w=10, v=60, v/w=6)`, `(w=20, v=100, v/w=5)`, `(w=30, v=120, v/w=4)`. Tham lam lấy món 1+2 được tổng $160$ và dư $20$ kg bỏ phí, trong khi tối ưu lấy món 2+3 được **$220$**! Bất biến không giữ được khi tồn tại khe hở dung lượng rời rạc $\implies$ Bắt buộc dùng Quy hoạch Động!

```python
# Kiểm chứng đối chiếu: Tham lam đúng (Earliest Finish Time) vs Tham lam sai (0/1 Knapsack)
def greedy_interval_scheduling(intervals):
    # Sắp xếp tăng dần theo thời điểm kết thúc f
    chosen = []
    last_end = -10**18
    for s, f in sorted(intervals, key=lambda x: x[1]):
        if s >= last_end:
            chosen.append((s, f))
            last_end = f
    return chosen

def greedy_vs_dp_knapsack():
    items = [(10, 60), (20, 100), (30, 120)]  # (weight, value)
    W = 50
    # Tham lam theo tỷ lệ value/weight: chọn (10,60) + (20,100) = 160
    rem, g_val = W, 0
    for w, v in sorted(items, key=lambda it: it[1] / it[0], reverse=True):
        if w <= rem:
            rem -= w; g_val += v
    # DP 0/1 chuẩn: chọn (20,100) + (30,120) = 220
    dp = [0] * (W + 1)
    for w, v in items:
        for c in range(W, w - 1, -1):
            dp[c] = max(dp[c], dp[c - w] + v)
    return g_val, dp[W]  # (160, 220)
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong thiết kế hệ thống năm 2026 (bộ lập lịch tác vụ Go/Kubernetes, lập lịch gói tin QoS, thuật toán nén Huffman/ANS trong Zstandard), bài kiểm tra bắt buộc trước khi đưa một heuristic tham lam vào lõi là: **hoặc viết được chứng minh Exchange Argument / Matroid ngắn gọn, hoặc đối chiếu với mô hình DP chuẩn trên tập test ngẫu nhiên đối kháng (stress testing)** để biết rõ liệu nó là tham lam đúng tuyệt đối hay chỉ là thuật toán xấp xỉ.

:::modern2026 DP & Tham lam trong Biên dịch, Cơ sở dữ liệu & Hệ thống 2026 | status=valid
Các kỹ thuật DP và Tham lam cổ điển đang chạy ngầm ở hầu hết công cụ phần mềm 2026:
- **SQL Query Optimizer (PostgreSQL / DuckDB):** Dùng **Bitmask DP (`DPccp`)** trên các tập con bảng kích thước nhỏ đến trung bình ($N \le 20$) để tìm cây kết nối (Join Tree) có chi phí I/O thấp nhất.
- **Trình biên dịch LLVM / Cranelift:** Dùng **Quy hoạch Động trên cây biểu thức** để chọn lệnh máy (Instruction Selection) và **Tham lam tô màu đồ thị / Linear Scan** để phân bổ thanh ghi (Register Allocation).
- **Kỹ thuật DP trên bit/SIMD:** Sử dụng `bitset` và vector hóa làn 256/512-bit để tăng tốc DP căn chỉnh chuỗi sinh học (Smith-Waterman) và nén dữ liệu lên hàng tỷ phép cập nhật trạng thái mỗi giây.
:::
