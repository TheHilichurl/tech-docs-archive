# Chương 5: Giải thuật Đồ thị — Đường đi Ngắn nhất, Tarjan SCC & Dinic Max-Flow

Đồ thị mô hình hóa mọi mạng lưới phụ thuộc trong khoa học máy tính: từ mạng đường giao thông hàng chục triệu ngã tư, đồ thị gọi hàm và phụ thuộc gói phần mềm đến mạng luồng định tuyến băng thông. Trên lý thuyết sách giáo khoa, các thuật toán **Dijkstra, A\*, Bellman-Ford, Tarjan SCC và Dinic Max-Flow** đã đạt độ hoàn thiện toán học; nhưng trong kỹ nghệ phần mềm thực chiến, hiệu năng chênh lệch gấp nhiều lần lại bắt nguồn ngay từ cách đóng gói mảng **CSR (Compressed Sparse Row)** thay cho danh sách con trỏ rời rạc.

---

## 1. Biểu diễn Đồ thị trong Bộ nhớ: CSR (Forward Star) vs Adjacency List

### Lớp 1 — Bài toán & Trực giác thực tế

Khi biểu diễn một đồ thị thưa có $V = 1{,}000{,}000$ đỉnh và $E = 5{,}000{,}000$ cạnh bằng `std::vector<std::vector<Edge>> adj(V)`, bạn vừa thực hiện **1 triệu lần cấp phát Heap riêng lẻ**! Mỗi `vector<Edge>` con nằm ở một địa chỉ Heap ngẫu nhiên, tốn 24 byte header riêng cho mỗi đỉnh (24 MB chỉ cho vỏ bọc rỗng) và khi duyệt `for (auto& e : adj[u])`, mỗi lần nhảy sang một đỉnh `u` mới CPU lại phải chịu 1 lần DRAM cache miss để đọc danh sách kề của `u`.

### Lớp 2 — Giải phẫu Mảng Phẳng CSR (Compressed Sparse Row)

**CSR (còn gọi là Forward Star)** nén toàn bộ đồ thị vào đúng **2 (hoặc 3 nếu có trọng số) mảng liên tiếp duy nhất**:
- `offsets[0 .. V]` (kích thước $V + 1$): Toàn bộ các cạnh đi ra từ đỉnh $u$ nằm liền kề nhau từ chỉ số **`offsets[u]`** đến **`offsets[u + 1] - 1`**!
- `edges[0 .. E - 1]`: Danh sách đỉnh đích $v$ được nối đuôi phẳng lì.
- `weights[0 .. E - 1]` (tùy chọn): Trọng số cạnh tương ứng nằm song song (bố cục SoA!).

```text
ĐỒ THỊ VÍ DỤ (V=4, E=5):  0->1 (w=3), 0->2 (w=7), 1->2 (w=2), 2->3 (w=5), 3->0 (w=1)

1. Adjacency List (std::vector<vector>):
   adj[0] -> Heap ptr A -> [(1,3), (2,7)]
   adj[1] -> Heap ptr B -> [(2,2)]            <-- 4 khối Heap rời rạc, 4 lần malloc!
   adj[2] -> Heap ptr C -> [(3,5)]
   adj[3] -> Heap ptr D -> [(0,1)]

2. CSR (Compressed Sparse Row — CHỈ 2–3 MẢNG LIÊN TIẾP, 0 POINTER CHASING):
   offsets[]: [ 0,  2,  3,  4,  5 ]   (bậc ra của đỉnh u = offsets[u+1] - offsets[u])
   edges[]:   [ 1,  2,  2,  3,  0 ]   (cạnh của đỉnh 0 là index 0..1; đỉnh 1 là 2..2)
   weights[]: [ 3,  7,  2,  5,  1 ]   (căn thẳng hàng theo chỉ số cạnh!)
```

**Cách dựng CSR trong $O(V + E)$ bằng hai lượt đếm (Counting Sort):**
1. Lượt 1: Đếm bậc ra `deg[u]` của từng đỉnh $u$, rồi tính tổng tiền tố (prefix sum) để ra `offsets[u + 1] = offsets[u] + deg[u]`.
2. Lượt 2: Dùng mảng con trỏ tạm `cursor = offsets` (trừ phần tử cuối) rồi lặp qua từng cạnh `(u, v, w)` đặt vào `edges[cursor[u]++] = v`.

```cpp
// Xây dựng đồ thị CSR tĩnh cực gọn trong C++20 -> Thân thiện tuyệt đối với L1/L2 Cache
#include <cstdint>
#include <vector>

struct CSRGraph {
    int V;
    std::vector<uint32_t> offsets; // Kích thước V + 1
    std::vector<int32_t>  edges;   // Kích thước E
    std::vector<int64_t>  weights; // Kích thước E

    CSRGraph(int n, const std::vector<std::tuple<int32_t, int32_t, int64_t>>& edge_list)
        : V(n), offsets(n + 1, 0), edges(edge_list.size()), weights(edge_list.size()) {
        for (const auto& [u, v, w] : edge_list) {
            offsets[u + 1]++;
        }
        for (int i = 0; i < n; ++i) {
            offsets[i + 1] += offsets[i];
        }
        std::vector<uint32_t> cur = offsets;
        for (const auto& [u, v, w] : edge_list) {
            uint32_t pos = cur[u]++;
            edges[pos] = v;
            weights[pos] = w;
        }
    }
};
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trên đồ thị tĩnh có hàng triệu cạnh (bản đồ định tuyến, đồ thị tri thức, PageRank, huấn luyện GNN), **CSR nhanh hơn danh sách kề `vector<vector>` từ 2.5× đến 6×** và giảm tới 40–60% mức tiêu thụ RAM. Nhược điểm duy nhất của CSR là **không hỗ trợ chèn thêm cạnh động trong $O(1)$**: nếu đồ thị biến động liên tục (như đồ thị thặng dư thay đổi ít hoặc thêm cạnh theo luồng), ta dùng **Forward Star bằng mảng phẳng `head[]` / `next[]`** (cấp phát sẵn mảng `edges[2*M]`) hoặc **Dynamic CSR / Packed Memory Array** để vừa giữ bộ nhớ phẳng vừa thêm cạnh trong $O(1)$.

---

## 2. Phân loại Cạnh BFS/DFS & Đường đi Ngắn nhất: Dijkstra vs A\* vs Bellman-Ford

### Lớp 1 — Bài toán & Trực giác thực tế

Tìm đường đi ngắn nhất thay đổi bản chất hoàn toàn dựa vào hai tính chất của trọng số cạnh:
- **Không trọng số ($w = 1$):** **BFS** mở rộng theo từng vòng đồng tâm khoảng cách tốn $O(V + E)$.
- **Trọng số không âm ($w \ge 0$):** **Dijkstra** và **A\*** mở rộng theo đường đi ngắn nhất từng bước — nhưng chỉ cần xuất hiện **một cạnh trọng số âm duy nhất**, bất biến tham lam của Dijkstra sụp đổ!
- **Có trọng số âm (cần phát hiện chu trình âm):** **Bellman-Ford** (hoặc SPFA) chấp nhận nới lỏng toàn bộ cạnh lặp lại để hội tụ hoặc phát hiện chu trình âm giảm vô hạn.

### Lớp 2 — Giải phẫu Phân loại Cạnh DFS, Dijkstra/A\* & Bellman-Ford

#### 1. Phân loại 4 Loại Cạnh khi Duyệt DFS Đồ thị Có hướng
Đặt hai dấu thời gian `tin[u]` (lúc mới bước vào $u$, tô màu `GRAY` — đang nằm trên stack đệ quy) và `tout[u]` (lúc thoát khỏi $u$, tô màu `BLACK` — đã xong hoàn toàn). Khi từ $u$ xét cạnh $(u \to v)$:
- **Tree Edge:** $v$ chưa thăm (`WHITE`) $\implies$ cạnh thuộc cây DFS.
- **Back Edge:** $v$ đang là `GRAY` (tức $v$ là tổ tiên đang nằm trên ngăn xếp của $u$) $\implies$ **Chứng minh tồn tại Chu trình Có hướng!** (Nếu không có Back Edge nào, đồ thị là DAG và thứ tự ngược của `tout` chính là **Thứ tự Topo** hợp lệ!).
- **Forward Edge:** $v$ là `BLACK` và `tin[u] < tin[v]` ($v$ là hậu duệ đã xong).
- **Cross Edge:** $v$ là `BLACK` và `tin[v] < tin[u]` ($v$ thuộc nhánh anh em khác đã xong hoàn toàn; *lưu ý đồ thị vô hướng chỉ có Tree Edge và Back Edge, không bao giờ có Forward/Cross Edge!*).

#### 2. Giải thuật Dijkstra & Lý do Trọng số Âm Phá vỡ Bất biến
Dijkstra duy trì bất biến: **Tại thời điểm lấy đỉnh $u$ có `dist[u]` nhỏ nhất ra khỏi Min-Heap, `dist[u]` đã là khoảng cách ngắn nhất cuối cùng $d^*(S, u)$** (không còn đường nào đi vòng qua các đỉnh chưa chốt mà ngắn hơn được nữa).
- *Tại sao cần $w \ge 0$?* Mọi đường đi thay thế đi tới $u$ qua một đỉnh chưa chốt $x$ ở trong Heap đều có `dist[x] >= dist[u]`. Vì mọi cạnh tiếp theo từ $x \to \dots \to u$ đều có trọng số $\ge 0$, tổng chiều dài đường vòng không thể nhỏ hơn `dist[x] >= dist[u]`!
- *Ví dụ phản chứng khi có cạnh âm:* Giả sử từ $S$: $S \to A$ (trọng số $2$), $S \to B$ (trọng số $5$), và $B \to A$ (trọng số $\mathbf{-4}$). Bước 1, Dijkstra thấy `dist[A] = 2 < dist[B] = 5` nên chốt vĩnh viễn $A = 2$! Nhưng bước 2 đi qua $B$ có đường $S \to B \to A = 5 + (-4) = 1 < 2$! Nếu dùng bản chuẩn (mỗi đỉnh chỉ pop đúng 1 lần), Dijkstra trả về kết quả **SAI ($2$ thay vì $1$)**; còn nếu bỏ cờ `visited` cho phép đẩy lại vào Heap thì có thể rơi vào **thời gian lũy thừa $O(2^V)$** trên đồ thị bậc thang âm!
- **Cài đặt chuẩn hiệu năng 2026 (Lazy Deletion vs Radix Heap):** Thay vì `decrease-key` phức tạp trên Heap, trong C++/Rust thực tế ta dùng **Lazy Deletion**: mỗi khi `dist[v]` giảm thì đẩy cặp mới `(dist[v], v)` vào 4-ary Min-Heap, và khi `pop` ra một cặp `(d, u)`, nếu `d > dist[u]` (bản sao lỗi thời) thì bỏ qua ngay! Với trọng số nguyên nhỏ hoặc phân bố hẹp, **Dial's Bucket Queue** hoặc **Radix Heap** (dựa trên vị trí bit cao nhất khác nhau $\text{MSB}(d \oplus d_{\min})$) hạ thời gian xuống $O(E + V \log C)$ nhanh hơn Binary Heap.

#### 3. Tìm kiếm Dẫn hướng A\* — Điều kiện Admissible vs Consistent
Để tìm đường ngắn nhất từ $S$ tới một đích duy nhất $T$ mà không lan tỏa tròn vô ích sang hướng ngược lại, **A\*** ưu tiên đỉnh theo hàm đánh giá:
$$f(u) = g(u) + h(u)$$
trong đó $g(u)$ là khoảng cách thực tế ngắn nhất đã biết từ $S \to u$, và $h(u)$ là ước lượng khoảng cách còn lại từ $u \to T$ (như khoảng cách Euclid hoặc Manhattan trên lưới).
- **Tính Chấp nhận được (Admissible):** $h(u) \le d^*(u, T)$ với mọi $u$ (không bao giờ ước lượng quá mức thực tế) và $h(T) = 0$. Bảo đảm ngay khi lấy $T$ ra khỏi hàng đợi ưu tiên, đường đi tìm được là **ngắn nhất tuyệt đối**!
- **Tính Nhất quán / Đơn điệu (Consistent):** $h(u) \le w(u, v) + h(v)$ với mọi cạnh $(u, v)$ (bất đẳng thức tam giác). Đây là điều kiện mạnh hơn Admissible! Khi $h$ thỏa mãn Consistent, đặt trọng số biến đổi $w'(u, v) = w(u, v) + h(v) - h(u) \ge 0$: toàn bộ cạnh đều không âm! A\* trở nên **đẳng cấu toán học 100% với thuật toán Dijkstra** chạy trên đồ thị trọng số $w'$, bảo đảm mỗi đỉnh **chỉ cần chốt và mở rộng tối đa ĐÚNG 1 LẦN** (nếu $h$ chỉ Admissible mà *không* Consistent, A\* vẫn đúng nhưng có thể phải mở lại một đỉnh tới $O(2^V)$ lần!).

#### 4. Bellman-Ford & SPFA (Phát hiện Chu trình Âm)
Bellman-Ford lặp $V - 1$ lượt, mỗi lượt thử nới lỏng (relax) toàn bộ $E$ cạnh ($O(VE)$). Bởi mọi đường đi đơn dài nhất không quá $V - 1$ cạnh, sau $V - 1$ lượt mọi khoảng cách ngắn nhất (nếu không có chu trình âm) đều đã hội tụ.
- **Phát hiện & Truy vết Chu trình Âm ở lượt thứ $V$:** Nếu ở lượt thứ $V$, một cạnh $(u, v)$ vẫn làm giảm `dist[v] > dist[u] + w`: chắc chắn có một chu trình âm dẫn tới $v$. Muốn in chính xác chu trình âm đó, ta lùi theo mảng `parent[]` **đúng $V$ bước** từ $v$ (bắt buộc đẩy con trỏ vào bên trong vòng chu trình, tránh trường hợp $v$ chỉ là đỉnh đuôi nằm *sau* chu trình!), rồi đi ngược lại cho đến khi gặp lại chính đỉnh đó!
- **SPFA (Shortest Path Faster Algorithm):** Chỉ đưa vào hàng đợi các đỉnh vừa được cải thiện `dist[u]` thay vì quét cả $E$ cạnh mỗi lượt. Trung bình rất nhanh trên đồ thị ngẫu nhiên, nhưng trên đồ thị lưới hoặc đồ thị có chủ đích (worst-case), SPFA vẫn suy biến về $\Theta(VE)$ — nên trong hệ thống production chịu đầu vào đối kháng, không bao giờ thay thế Dijkstra bằng SPFA trên đồ thị không âm!

```cpp
// Dijkstra (Lazy Deletion trên CSR) & Bellman-Ford Truy vết Chu trình Âm
#include <cstdint>
#include <limits>
#include <queue>
#include <vector>

constexpr int64_t INF = std::numeric_limits<int64_t>::max() / 4;

// Dijkstra O((V + E) log V) dùng mảng phẳng CSR (trọng số >= 0)
std::vector<int64_t> dijkstra_csr(const CSRGraph& g, int src) {
    std::vector<int64_t> dist(g.V, INF);
    using P = std::pair<int64_t, int32_t>;
    std::priority_queue<P, std::vector<P>, std::greater<P>> pq;
    dist[src] = 0;
    pq.push({0, src});

    while (!pq.empty()) {
        auto [d, u] = pq.top();
        pq.pop();
        if (d > dist[u]) continue; // Lazy deletion: bỏ qua bản sao cũ
        for (uint32_t ei = g.offsets[u]; ei < g.offsets[u + 1]; ++ei) {
            int32_t v = g.edges[ei];
            int64_t nd = d + g.weights[ei];
            if (nd < dist[v]) {
                dist[v] = nd;
                pq.push({nd, v});
            }
        }
    }
    return dist;
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong hệ thống bản đồ định tuyến quy mô lục địa năm 2026 (như OSRM, Valhalla, Google Maps), Dijkstra thuần và A\* cơ bản ($50\text{ triệu}$ đỉnh $\to$ vài giây mỗi truy vấn) không đủ nhanh cho SLA $< 10\text{ ms}$. Thực tế công nghiệp kết hợp **Bidirectional A\*** (tìm đồng thời từ $S$ và $T$ với điều kiện dừng cẩn thận $f_F + f_R \ge \mu$), **ALT (A\*, Landmarks, Triangle Inequality)** hoặc tiền xử lý **Contraction Hierarchies (CH)** tạo cạnh tắt theo thứ tự đỉnh, rút thời gian truy vấn từ giây xuống dưới **0.3 mili-giây**!

---

## 3. Thành phần Liên thông Mạnh Tarjan (`disc/low`), Cầu & Khớp

### Lớp 1 — Bài toán & Trực giác thực tế

Trong đồ thị phụ thuộc gói (package dependencies), mạch số hoặc giải 2-SAT, một nhóm đỉnh $C$ tạo thành **Thành phần Liên thông Mạnh (SCC — Strongly Connected Component)** nếu mọi cặp $u, v \in C$ đều có đường đi tới nhau. Nếu ta thu gọn mỗi SCC thành một siêu-đỉnh, mọi đồ thị có hướng bất kỳ lập tức biến thành một **DAG cô đặc (Condensation DAG)**! Trong khi Kosaraju phải duyệt DFS **2 lượt** (cộng dựng đồ thị đảo ngược), thuật toán **Tarjan (1972)** tìm trọn vẹn toàn bộ các SCC chỉ trong **đúng 1 lượt DFS duy nhất $O(V + E)$**.

### Lớp 2 — Giải phẫu Bộ đôi `disc[]` / `low[]` & Phân biệt SCC vs Cầu/Khớp

Tarjan duy trì bộ đếm thời gian `timer`, mảng `disc[u]` (thời điểm thăm $u$), mảng `low[u]` (giá trị `disc` nhỏ nhất mà cây con DFS gốc $u$ có thể nhảy ngược lên được), và một **ngăn xếp `st` + cờ `in_stack[u]`** chứa các đỉnh thuộc các SCC chưa hoàn tất.

**Quy tắc cập nhật `low[u]` cốt lõi cho Tarjan SCC (Đồ thị Có hướng):**
1. Khi mới vào $u$: `disc[u] = low[u] = ++timer; st.push(u); in_stack[u] = true;`
2. Xét từng cạnh $(u \to v)$:
   - Nếu $v$ chưa thăm: gọi `dfs(v)`, sau đó `low[u] = min(low[u], low[v])`.
   - Nếu $v$ đã thăm **VÀ `in_stack[v] == true`** (chú ý cực kỳ quan trọng: *CHỈ cập nhật nếu $v$ đang nằm trên Stack! Nếu $v$ thuộc SCC đã cắt ra trước đó — Cross Edge — tuyệt đối bỏ qua!*):
     `low[u] = min(low[u], disc[v])`.
3. Sau khi duyệt hết mọi cạnh ra của $u$: nếu **`low[u] == disc[u]`**, nghĩa là toàn bộ cây con dưới $u$ (còn trên stack) không có cách nào thoát lên trên $u$ $\implies$ $u$ chính là **Gốc (Root)** của một SCC! Rút liên tiếp các đỉnh từ đỉnh stack `st` ra (và đánh dấu `in_stack = false`) cho tới khi gặp lại $u$: đó là một SCC hoàn chỉnh! (Ngoài ra, thứ tự các SCC được rút ra chính xác là **Thứ tự Topo Đảo ngược** của DAG cô đặc!).

**Điểm bẫy kinh điển — Phân biệt với Cầu (Bridge) & Khớp (Articulation Point) trên Đồ thị Vô hướng:**
Trên đồ thị vô hướng, cạnh $(u, v)$ là **Cầu (Bridge)** nếu xóa nó làm tăng số thành phần liên thông $\iff$ không có cạnh nào từ cây con $v$ vòng qua $(u, v)$ để chạm lên $u$ hoặc tổ tiên của $u$, tức **`low[v] > disc[u]`** (chú ý dấu `>` chặt!). Còn đỉnh $u$ là **Khớp (Articulation Point)** nếu:
- Hoặc $u$ là gốc cây DFS và có $\ge 2$ con trực tiếp trên cây DFS;
- Hoặc $u$ không phải gốc và có ít nhất 1 con $v$ sao cho **`low[v] >= disc[u]`** (dấu `>=`!).

*Lưu ý toán học tinh tế:* Khi tìm Cầu và Khớp, tại sao ta bắt buộc viết `low[u] = min(low[u], disc[v])` ở Back Edge chứ KHÔNG được viết `low[u] = min(low[u], low[v])`? Bởi trên đồ thị vô hướng, nếu $u$ nối bằng Back Edge tới $v$ (tổ tiên) và $v$ bị buộc phải là **Khớp** để bảo vệ nhánh khác, việc truyền `low[v]` xuống `low[u]` sẽ làm `low[u] < disc[v]` — khiến đỉnh con của $v$ tưởng nhầm mình vượt qua được $v$ lên phía trên và bỏ sót Khớp $v$!

```cpp
// Tarjan SCC một lượt DFS O(V + E) — Kết quả tự động theo thứ tự Topo ngược
#include <algorithm>
#include <stack>
#include <vector>

struct TarjanSCC {
    int n, timer = 0, scc_cnt = 0;
    std::vector<int> disc, low, comp;
    std::vector<bool> in_stack;
    std::stack<int> st;

    TarjanSCC(int V, const CSRGraph& g)
        : n(V), disc(V, -1), low(V, 0), comp(V, -1), in_stack(V, false) {
        for (int i = 0; i < n; ++i) {
            if (disc[i] == -1) dfs(i, g);
        }
    }

    void dfs(int u, const CSRGraph& g) {
        disc[u] = low[u] = ++timer;
        st.push(u);
        in_stack[u] = true;

        for (uint32_t ei = g.offsets[u]; ei < g.offsets[u + 1]; ++ei) {
            int v = g.edges[ei];
            if (disc[v] == -1) {
                dfs(v, g);
                low[u] = std::min(low[u], low[v]);
            } else if (in_stack[v]) {
                low[u] = std::min(low[u], disc[v]); // Không dùng low[v] cho Back Edge!
            }
        }

        if (low[u] == disc[u]) {
            while (true) {
                int x = st.top(); st.pop();
                in_stack[x] = false;
                comp[x] = scc_cnt;
                if (x == u) break;
            }
            ++scc_cnt;
        }
    }
};
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Tarjan SCC chạy trong đúng 1 lượt DFS nhưng với đồ thị khổng lồ (hàng triệu đỉnh sâu theo dây chuyền), đệ quy sâu có thể gây tràn Stack (Stack Overflow) của OS. Trong mã hệ thống năm 2026 (như trình giải 2-SAT hoặc phân tích tĩnh phụ thuộc Rust/LLVM), Tarjan luôn được viết lại bằng **Iterative Stack** (mô phỏng ngăn xếp gọi hàm trên Heap) để an toàn tuyệt đối ở mọi độ sâu $V$.

---

## 4. Luồng Cực đại (Max-Flow) & Thuật toán Dinic (Level Graph + Blocking Flow)

### Lớp 1 — Bài toán & Trực giác thực tế

Cho một mạng ống dẫn có hướng từ nguồn $S$ tới đích $T$, mỗi cạnh $(u \to v)$ có sức chứa tối đa $c(u, v)$. Ta muốn bơm lượng dòng chảy lớn nhất có thể từ $S$ tới $T$ (**Max-Flow**). Nếu ta tham lam bơm dọc theo một đường đi tốt ở bước 1 rồi làm tắc một cạnh dùng chung cho hai đường tối ưu khác thì sao? Ford-Fulkerson giải quyết vấn đề "hối hận" này bằng **Cạnh Ngược Thặng dư (Residual Reverse Edge)**: mỗi khi đẩy $f$ đơn vị dòng chảy theo $u \to v$, ta giảm sức chứa xuôi đi $f$ và **cộng thêm $f$ vào cạnh ngược $v \to u$** — cho phép các bước sau đẩy lùi dòng chảy cũ để nắn lại luồng toàn cục!

### Lớp 2 — Giải phẫu Level Graph BFS, Blocking Flow DFS & Mảng `ptr[]`

Edmonds-Karp (dùng BFS tìm đường tăng luồng ngắn nhất từng đường một) mất $O(V E^2)$ vì phải chạy lại BFS trên toàn bộ đồ thị cho *từng* đường đi đơn lẻ. **Thuật toán Dinic (Yefim Dinitz, 1970)** tăng tốc vượt bậc bằng cách chia thành các pha (phases):

1. **Bước 1 — Dựng Đồ thị Tầng (Level Graph) bằng BFS:**
   Từ $S$, chạy BFS chỉ đi qua các cạnh có sức chứa thặng dư `cap > 0` để gán khoảng cách tầng `level[v]`. Mọi cạnh được phép đi trong pha DFS tiếp theo chỉ là các cạnh tiến đúng 1 tầng (`level[v] == level[u] + 1`). Nếu `level[T] == -1`, thuật toán dừng và trả về Max-Flow! (Các đỉnh còn chạm được từ $S$ trong BFS cuối chính là một phía của **Lát cắt Cực tiểu — Min-Cut** theo Định lý Max-Flow Min-Cut!).
2. **Bước 2 — Bơm Luồng Chặn (Blocking Flow) bằng nhiều lần DFS + Tối ưu Con trỏ Hiện hành (`ptr[]`):**
   Trong cùng một đồ thị tầng, ta dùng DFS liên tiếp để bơm dòng chảy cho tới khi *không còn đường nào từ $S \to T$ trên tầng hiện tại nữa* (gọi là **Blocking Flow**). Bí quyết cốt lõi giúp Dinic nhanh hơn hẳn nằm ở mảng **`ptr[u]` (Current-Arc Optimization)**:
   - Khi đang duyệt cạnh thứ `ptr[u]` của đỉnh $u$ mà nhánh đi qua cạnh đó **trả về 0** (tức cạnh đã bão hòa `cap == 0`, hoặc toàn bộ cây con sau cạnh đó là ngõ cụt không tới được $T$ trong đồ thị tầng này), ta **tăng vĩnh viễn `ptr[u]++`**!
   - Nhờ `ptr[u]`, không một cạnh vô ích nào bị kiểm tra lại lần thứ hai trong cùng 1 pha! Mỗi lần bước vào `dfs` có một cạnh bị bão hòa (hoặc bị loại bỏ bởi `ptr++`), bảo đảm tổng chi phí một pha DFS Blocking Flow bị chặn chặt bởi $O(VE)$.

**Chứng minh Độ phức tạp Dinic:**
- Vì sau mỗi pha Blocking Flow, mọi đường đi ngắn nhất từ $S$ tới $T$ trong đồ thị tầng đều bị chặn ít nhất 1 cạnh (và chỉ các cạnh ngược từ tầng cao về tầng thấp hơn mới được tạo ra), khoảng cách `level[T]` **tăng nghiêm ngặt tối thiểu $1$** sau mỗi pha!
- Suy ra có tối đa **$V - 1$ pha** $\implies$ Độ phức tạp tổng quát **$O(V^2 E)$**.
- **Trường hợp Đặc biệt Mạng Đơn vị & Ghép cặp Hai phía (Bipartite Matching):** Khi mọi cạnh đều có sức chứa bằng `1` (hoặc mạng đơn vị có mỗi đỉnh bậc vào hoặc bậc ra bằng 1), mỗi pha chỉ cần tối đa $\sqrt{V}$ bước để loại bỏ toàn bộ đường ngắn hơn $\sqrt{V}$, và sau $\sqrt{V}$ pha lượng luồng còn lại cũng không vượt quá $V / \sqrt{V} = \sqrt{V}$! Tổng thời gian rơi xuống cực đẹp: **$\mathbf{O(E\sqrt{V})}$** (tương đương Hopcroft-Karp cho đồ thị hai phía!).

:::concept Giải phẫu Đồ thị Tầng & Cạnh Ngược Dinic trên Mạng 6 Đỉnh (S, A, B, C, D, T)
Xét mạng 6 đỉnh có các cạnh `(S->A: 10), (S->B: 10), (A->C: 6), (A->D: 4), (B->D: 8), (C->T: 9), (D->C: 3), (D->T: 8)` (mô phỏng đầy đủ trong Interactive Lab Chương 5):
- **Pha 1 (BFS dựng Level Graph):** `level = [S:0, A:1, B:1, C:2, D:2, T:3]`. Chú ý cạnh `D->C` không nằm trong Level Graph pha 1 vì `level[D]=2 == level[C]=2`! Trong **một lần DFS Blocking Flow**, Dinic tìm liền 3 đường:
  1. `S -> A -> C -> T` đẩy **+6** (bão hòa `A->C`; `ptr[A]` trượt bỏ `A->C`).
  2. `S -> A -> D -> T` đẩy **+4** (bão hòa `A->D` và `S->A`; tạo cạnh ngược thặng dư `D->A` sức chứa 4!).
  3. `S -> B -> D -> T` đẩy **+4** (bão hòa `D->T` ở `4+4=8`). Tổng luồng sau Pha 1 nhảy thẳng từ **0 lên 14** (Edmonds-Karp phải mất tới 3 lần BFS riêng rẽ!).
- **Pha 2 (BFS lại trên đồ thị thặng dư):** Vì `D->T` đã bão hòa và `S->A` đã bão hòa, BFS mới mở đường vòng qua `D->C`: `level = [S:0, B:1, D:2, C:3, A:3 (qua cạnh ngược D->A!), T:4]`. DFS tìm đường `S -> B -> D -> C -> T` đẩy thêm **+3** (bão hòa `D->C` và `C->T` ở `6+3=9`), đạt **Max-Flow = 17**!
- **Pha 3 (Kiểm chứng Min-Cut):** BFS không chạm được tới `T` (`level[T] = -1`). Tập đỉnh thăm được từ `S` là `{S, B, D, A}` (A chạm qua cạnh ngược `D->A`), phía kia là `{C, T}`. Tổng sức chứa cắt ngang từ `{S, B, D, A}` sang `{C, T}` là `cap(A->C) + cap(D->C) + cap(D->T) = 6 + 3 + 8 = 17`, khớp tuyệt đối với Max-Flow!
:::

```cpp
// Dinic Max-Flow hoàn chỉnh với Level Graph BFS + Current-Arc ptr[]
#include <algorithm>
#include <cstdint>
#include <limits>
#include <queue>
#include <vector>

struct FlowEdge {
    int to, rev;
    int64_t cap;
};

class Dinic {
    int n;
    std::vector<std::vector<FlowEdge>> adj;
    std::vector<int> level, ptr;

    bool bfs(int s, int t) {
        std::fill(level.begin(), level.end(), -1);
        level[s] = 0;
        std::queue<int> q;
        q.push(s);
        while (!q.empty()) {
            int u = q.front(); q.pop();
            for (const auto& e : adj[u]) {
                if (e.cap > 0 && level[e.to] == -1) {
                    level[e.to] = level[u] + 1;
                    q.push(e.to);
                }
            }
        }
        return level[t] != -1;
    }

    int64_t dfs(int u, int t, int64_t pushed) {
        if (pushed == 0 || u == t) return pushed;
        for (int& cid = ptr[u]; cid < static_cast<int>(adj[u].size()); ++cid) {
            auto& e = adj[u][cid];
            if (level[e.to] != level[u] + 1 || e.cap == 0) continue;
            int64_t tr = dfs(e.to, t, std::min(pushed, e.cap));
            if (tr > 0) {
                e.cap -= tr;
                adj[e.to][e.rev].cap += tr;
                return tr;
            }
        }
        return 0;
    }

public:
    explicit Dinic(int nodes) : n(nodes), adj(nodes), level(nodes), ptr(nodes) {}

    void add_edge(int u, int v, int64_t cap) {
        adj[u].push_back({v, static_cast<int>(adj[v].size()), cap});
        adj[v].push_back({u, static_cast<int>(adj[u].size()) - 1, 0});
    }

    int64_t max_flow(int s, int t) {
        int64_t flow = 0;
        const int64_t INF = std::numeric_limits<int64_t>::max() / 4;
        while (bfs(s, t)) {
            std::fill(ptr.begin(), ptr.end(), 0);
            while (int64_t pushed = dfs(s, t, INF)) {
                flow += pushed;
            }
        }
        return flow;
    }
};
```

### Lớp 3 — Đánh giá 2026 & Bước tiến Lý thuyết gần Tuyến tính

Năm 2022–2024 đánh dấu bước ngoặt lý thuyết lịch sử khi Chen, Kyng, Liu, Peng, Gutenberg & Sachdeva công bố giải thuật **Maximum Flow & Min-Cost Flow trong thời gian gần tuyến tính $O(E^{1+o(1)})$** bằng kỹ thuật điểm trong kết hợp cây cấu trúc dữ liệu động. Tuy nhiên trong thực chiến kỹ nghệ năm 2026, **Dinic** (kết hợp **Scaling theo từng bit cao của dung lượng** cho mạng có trọng số rất lớn, hoặc **Push-Relabel Highest-Label với Gap Heuristic** cho đồ thị dày) vẫn thắng tuyệt đối về tốc độ thực tế nhờ hằng số ẩn nhỏ và mã cài đặt gọn nhẹ không phụ thuộc vào hằng số mũ lớn.

:::modern2026 Đồ thị Năm 2026: CSR, Contraction Hierarchies & Dinic/Push-Relabel | status=valid
Dù lý thuyết tiệm cận chứng minh được ngưỡng gần tuyến tính $O(E^{1+o(1)})$ cho Max-Flow, kỹ sư công nghiệp năm 2026 vẫn thắng ở **bố cục dữ liệu CSR** (biến mảng kề thành 2 mảng tĩnh liên tiếp), **4-ary Heap Lazy Dijkstra** cho đường đi ngắn nhất, **Iterative Tarjan SCC** cho đồ thị phụ thuộc, và **Dinic với `ptr[]`** (hoặc Push-Relabel) cho bài toán luồng mạng và ghép cặp.
:::
