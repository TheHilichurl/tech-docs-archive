# Chương 6: Disjoint Set Union, Giải thuật Chuỗi & Kỹ nghệ Giải thuật Năm 2026

Chương cuối kết nối hai nhóm công cụ xử lý cấu trúc rời rạc cực mạnh — **Disjoint Set Union (DSU)** với độ phức tạp gần như hằng số $O(\alpha(N))$ và họ giải thuật **Chuỗi (KMP, Z-Algorithm, Trie, Aho-Corasick, Suffix Array + Kasai / SA-IS)** — rồi đặt toàn bộ nền tảng cấu trúc dữ liệu lên bàn cân **Kỹ nghệ Giải thuật năm 2026**: sắp xếp vector hóa không nhánh (`vqsort` / `ips4o` / `driftsort`), tối ưu dòng Cache và cuộc đối đầu giữa **Learned Indexes** và **B+ Tree**.

---

## 1. Disjoint Set Union (DSU) — Nén Đường đi, Gộp Kích thước & $O(\alpha(N))$

### Lớp 1 — Bài toán & Trực giác thực tế

Trong thuật toán cây khung nhỏ nhất Kruskal, kiểm tra tính liên thông động khi thêm cạnh vào mạng, hoặc nhóm các thực thể tương đương trong phân tích trình biên dịch (Union-Find type inference), ta liên tục cần hai thao tác: `find(x)` (trả về đại diện của tập chứa `x`) và `unite(u, v)` (gộp hai tập chứa `u` và `v`). Một mảng màu ngây thơ khiến `unite` mất $O(N)$ phải tô lại cả tập; còn nối cây không cân bằng khiến `find` kéo dài thành chuỗi $O(N)$. Chỉ với một mảng số nguyên duy nhất, **DSU** đạt thời gian gần như hằng số tuyệt đối!

### Lớp 2 — Giải phẫu Mảng Gộp `parent[]`, Path Compression, Union by Size & Rollback DSU

Ta dùng đúng **1 mảng `parent[0..N-1]`** (khởi tạo toàn bộ bằng `-1`):
- Nếu `parent[i] < 0`: `i` là **Gốc (Root)** của tập hợp, và **`-parent[i]` chính là kích thước (số phần tử) của tập đó**! (Tiết kiệm trọn 1 mảng `size[]`, tăng gấp đôi mật độ Cache L1!).
- Nếu `parent[i] >= 0`: `parent[i]` là chỉ số nút cha trực tiếp của `i`.

Hai phép tối ưu kết hợp:
1. **Path Compression (Nén Đường đi trong `find`):** Khi đi từ `x` lên gốc `r`, bẻ toàn bộ các nút dọc đường đi trỏ thẳng trực tiếp vào gốc `r` (nên dùng bản lặp `while` hoặc nén nửa đường **Path Halving** `p[x] = p[p[x]]` để vừa tránh đệ quy vừa ít ghi bộ nhớ hơn trong thực tế!).
2. **Union by Size / Rank:** Luôn gắn gốc của cây **nhỏ hơn** làm con của gốc cây **lớn hơn**. Nhờ quy tắc này, mỗi khi một phần tử có cây chứa nó tăng độ sâu thêm $1$, kích thước tập chứa nó tối thiểu **tăng gấp đôi**, suy ra chiều cao cây khi chỉ dùng Union by Size đã bị chặn chặt bởi $\lfloor \log_2 N \rfloor$.

**Tại sao kết hợp cả hai đạt $O(\alpha(N))$ (Hàm Ackermann Nghịch đảo)?**
Nếu chỉ dùng một trong hai tối ưu, độ phức tạp là $\Theta(\log N)$ (khi chỉ dùng Union by Size) hoặc $\Theta(\log N)$ khấu hao (khi chỉ dùng Path Compression). Nhưng khi kết hợp **cả hai**, phép chứng minh hàm thế năng phân tầng của Robert Tarjan (1975) và Seidel–Sharir chỉ ra chi phí khấu hao mỗi thao tác chỉ là **$O(\alpha(N)) \le O(\log^* N)$**:
- Hàm Ackermann $A(m, n)$ tăng khủng khiếp hơn cả tháp lũy thừa: $A(4, 2) = 2^{2^{2^{65536}}} - 3 \gg 10^{80}$ (số nguyên tử trong toàn vũ trụ quan sát được!).
- Vì thế hàm nghịch đảo $\alpha(N) = \min\{k : A(k, k) \ge N\}$ thỏa mãn **$\alpha(N) \le 4$ với mọi kích thước đầu vào $N$ có thể lưu trong bộ nhớ máy tính thực tế!**

:::concept Trực giác Phân tầng Tarjan: Tại sao Path Compression + Union by Size hạ độ sâu xuống gần Hằng số?
Hãy chia hạng `rank` của các nút trong rừng DSU thành các **khối bậc tăng cực nhanh** theo hàm $\log^* N$ (lặp logarit): Khối 0 chứa $[0, 1]$, Khối 1 chứa $[2, 2^2]$, Khối 2 chứa $[5, 2^4=16]$, Khối 3 chứa $[17, 2^{16}=65536]$, Khối 4 chứa $[65537, 2^{65536}]$.
- Khi gọi `find(x)` đi qua một chuỗi các nút cha, **nếu nút $u$ và cha $p[u]$ nằm trong CÙNG MỘT KHỐI**, mỗi bước nén đường đi gán $u$ sang ông nội có hạng lớn hơn hẳn, đẩy hạng của cha mới tăng nhanh tới mức $u$ **chỉ có thể nhảy tối đa bằng kích thước khối đó trước khi cha của nó vọt sang khối tiếp theo**!
- Số lượng khối trên toàn bộ phạm vi từ $1$ đến $N = 10^{80}$ chỉ là **5 khối** (độ sâu khối còn giảm tiếp khi gộp thành $\alpha(N) \le 4$ ở phân tích mịn hơn)! Nói cách khác, chi phí để mỗi nút bị kéo lên gốc chia cho toàn bộ lịch sử chạy tiệm cận một hằng số nhỏ dưới 5 phép trỏ bộ nhớ!
:::

**Mở rộng quan trọng — Rollback DSU (DSU Quay lui cho Offline Dynamic Connectivity):**
Nếu bài toán yêu cầu *vừa thêm cạnh vừa xóa cạnh* theo khung thời gian (giải bằng Segment Tree trên trục thời gian các truy vấn), bạn **KHÔNG ĐƯỢC dùng Path Compression** (vì bẻ hàng loạt con trỏ làm mất dấu lịch sử khó hoàn tác!). Thay vào đó, chỉ giữ **Union by Size** (chiều cao tối đa $O(\log N)$ vẫn rất nhanh!) và lưu lại cặp `(child, old_parent_val)` vừa sửa vào một `rollback_stack` để khôi phục về mốc thời gian trước đó chỉ trong $O(1)$ mỗi lần hoàn tác!

```cpp
// DSU hợp nhất 1 mảng âm (Path Halving + Union by Size) & Rollback DSU
#include <cstdint>
#include <utility>
#include <vector>

struct FastDSU {
    std::vector<int32_t> p; // p[r] < 0 => r là gốc, kích thước = -p[r]
    explicit FastDSU(int n) : p(n, -1) {}

    // Path Halving (lặp, zero-recursion, thân thiện Cache hơn Full Path Compression!)
    int find(int x) {
        while (p[x] >= 0) {
            if (p[p[x]] >= 0) p[x] = p[p[x]]; // Nhảy cóc lên ông nội ngay tại chỗ
            x = p[x];
        }
        return x;
    }

    bool unite(int a, int b) {
        a = find(a);
        b = find(b);
        if (a == b) return false;
        if (p[a] > p[b]) std::swap(a, b); // Chú ý số âm: p[a] > p[b] nghĩa là |a| < |b|!
        p[a] += p[b];
        p[b] = a;
        return true;
    }

    int size(int x) { return -p[find(x)]; }
};

struct RollbackDSU {
    std::vector<int32_t> p;
    std::vector<std::pair<int32_t, int32_t>> history; // (node_b, old_p_b)
    int components;

    explicit RollbackDSU(int n) : p(n, -1), components(n) {}

    int find(int x) const { // KHÔNG nén đường đi để bảo toàn lịch sử cây!
        while (p[x] >= 0) x = p[x];
        return x;
    }

    int snapshot() const { return static_cast<int>(history.size()); }

    bool unite(int a, int b) {
        a = find(a); b = find(b);
        if (a == b) return false;
        if (p[a] > p[b]) std::swap(a, b);
        history.push_back({b, p[b]});
        p[a] += p[b];
        p[b] = a;
        --components;
        return true;
    }

    void rollback(int snap) {
        while (static_cast<int>(history.size()) > snap) {
            auto [b, old_pb] = history.back();
            history.pop_back();
            int a = p[b];
            p[a] -= old_pb; // Trừ lại kích thước (chú ý old_pb âm nên trừ là cộng dương lại)
            p[b] = old_pb;
            ++components;
        }
    }
};
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong thực tế năm 2026, **Path Halving** (bản lặp hai dòng trong `FastDSU::find`) thường chạy nhanh hơn Path Compression đệ quy hai lượt vì vừa tránh chi phí stack frame, vừa giảm số lần ghi bẩn (dirty write) vào Cache Line khi cây đã phẳng. Ngoài ra, kỹ thuật **DSU Lock-Free** (dùng `std::atomic` CAS trên mảng `parent[]` song song cho các lõi GPU/đa luồng trong bài toán thành phần liên thông đồ thị tỷ cạnh) đã trở thành chuẩn mực trong thư viện xử lý đồ thị lớn (như Ligra / GBBS).

---

## 2. Khớp Chuỗi Tuyến tính: KMP (`pi[]`), Z-Algorithm, Trie & Aho-Corasick

### Lớp 1 — Bài toán & Trực giác thực tế

Tìm một mẫu dài $M$ trong văn bản dài $N$ (hoặc dò đồng thời $10{,}000$ chữ ký mã độc trong gói tin mạng 100 Gbps!) bằng hai vòng lặp lồng nhau mất $O(NM)$ — quá chậm trước đầu vào lặp như `aaaa...ab`. Bí quyết để đạt $O(N + M)$ tuyệt đối là **không bao giờ lùi con trỏ trên luồng văn bản đến** (`streaming single-pass`): khi một ký tự không khớp, toàn bộ phần tiền tố vừa khớp trước đó đã cho ta biết chính xác *nhảy lùi về trạng thái nào trong mẫu để tiếp tục ngay*.

### Lớp 2 — Giải phẫu Hàm Tiền tố KMP, Z-Box & Liên kết Thất bại Aho-Corasick

#### 1. Thuật toán Knuth–Morris–Pratt (KMP) & Hàm Tiền tố $\pi[i]$
Định nghĩa **Biên (Border)** của chuỗi $S$ là một tiền tố thực sự đồng thời cũng là hậu tố của $S$. Mảng $\pi[i]$ lưu **độ dài biên dài nhất** của đoạn tiền tố `P[0..i]`:
$$\pi[i] = \max\{k \in [0, i] : P[0..k-1] == P[i-k+1..i]\}$$
- **Tính $\pi[i]$ trong $O(M)$:** Ở bước `i`, đặt `j = pi[i - 1]`. Nếu `P[i] != P[j]`, ta nhảy lùi `j = pi[j - 1]` cho đến khi khớp hoặc `j == 0`. Tại sao vòng lặp `while` này không mất $O(M^2)$? Bởi mỗi bước `i` biến `j` tăng tối đa $1$, còn mỗi lần chạy thân `while` biến `j` giảm đi ít nhất $1$ (và `j >= 0`), suy ra tổng số bước lùi trong toàn bộ thuật toán bị chặn chặt bởi $M$ (**Phân tích Khấu hao**!).
- **Khớp trên văn bản $T$ (hoặc tính trên chuỗi ghép `P + "#" + T`):** Khi khớp được độ dài `j` và ký tự tiếp theo `T[i]` trượt (`T[i] != P[j]`), ta chỉ cần gán `j = pi[j - 1]` mà **không bao giờ giảm `i`**.

#### 2. Z-Algorithm (Mảng $Z[i]$ & Cửa sổ Z-box $[l, r]$)
Mảng `z[i]` ($i \ge 1$) lưu độ dài **Tiền tố Chung Dài nhất (LCP)** giữa toàn bộ chuỗi `S` và hậu tố bắt đầu từ vị trí `i`: `LCP(S[0..], S[i..])`.
- Duy trì đoạn `[l, r]` là đoạn khớp tiền tố có biên phải `r` xa nhất đã tìm thấy (`S[l..r] == S[0..r-l]`).
- Khi xét vị trí `i <= r`: do đoạn `[l, r]` giống hệt đoạn `[0, r-l]`, ta **tái sử dụng ngay `z[i - l]`** làm cận khởi đầu (`z[i] = min(r - i + 1, z[i - l])`) rồi mới mở rộng thủ công nếu chạm tới biên `r + 1`! Mỗi lần mở rộng thành công lại đẩy `r` tiến lên $\ge 1$, bảo đảm tổng thời gian chỉ là **$O(N)$**!

#### 3. Trie & Máy Trạng thái Aho-Corasick (Khớp Đa mẫu $O(N + \sum |P_k| + \text{matches})$)
Khi cần quét đồng thời tập $K$ từ khóa $\{P_1, \dots, P_K\}$ trên một văn bản $T$:
- Xếp toàn bộ $K$ mẫu vào một **cây tiền tố Trie**. Mỗi nút $u$ đại diện cho một tiền tố $S_u$.
- Với mỗi nút $u$, ta tính **Liên kết Thất bại (Failure Link `fail[u]`)**: trỏ tới nút $v$ trong Trie đại diện cho **hậu tố thực sự dài nhất của $S_u$ cũng tồn tại trong Trie** (hoàn toàn tương đương $\pi[]$ của KMP tổng quát hóa lên cây!).
- **Tính `fail[]` và `go[u][c]` (Otomat DFA) theo thứ tự BFS từ gốc:**
  - Các con trực tiếp ở độ sâu 1 có `fail = 0` (gốc).
  - Nếu ở nút `u` có cạnh ký tự `c` tới `v`: đặt `fail[v] = go[fail[u]][c]`.
  - Nếu nút `u` *không* có cạnh `c`: nối tắt chuyển tiếp `go[u][c] = go[fail[u]][c]`! Nhờ phép nối tắt DFA này, khi quét văn bản $T$, mỗi ký tự đầu vào `T[i]` chỉ tốn **đúng 1 phép tra bảng `state = go[state][T[i]]` ($O(1)$ worst-case không một vòng `while` lùi nào!)**.
- Để thu thập mọi từ khóa kết thúc tại $S_u$ (kể cả từ khóa ngắn hơn nằm lồng làm hậu tố của $S_u$ như `"he"` nằm trong `"she"`), ta duy trì thêm con trỏ tắt **Output/Dictionary Link `exit[u]`** nhảy thẳng qua chuỗi `fail` tới nút kết thúc mẫu gần nhất, tránh duyệt qua các nút `fail` rỗng không mang mẫu nào!

```text
AHO-CORASICK TRIE + FAILURE LINKS CHO TẬP MẪU {"he", "she", "hers", "his"}:
       (0: root)
       /   |   \
      h    s    ...
     /     |
   (1:h)  (3:s) --fail--> (0)
   /   \     \
  e     i     h
 /       \     \
(2:he)* (4:hi) (5:sh) --fail--> (1:h)!
  |       |       \
  r       s        e
  |       |         \
(6:her) (7:his)*   (8:she)* --fail--> (2:he)*   (output link trỏ thẳng mẫu lồng "he"!)
  |
  s
  |
(9:hers)*
```

```cpp
// KMP Prefix Function + Aho-Corasick DFA (26 chữ thường) gọn sạch cho Streaming Scanner
#include <array>
#include <queue>
#include <string>
#include <vector>

std::vector<int> kmp_prefix(const std::string& s) {
    int n = static_cast<int>(s.size());
    std::vector<int> pi(n, 0);
    for (int i = 1; i < n; ++i) {
        int j = pi[i - 1];
        while (j > 0 && s[i] != s[j]) j = pi[j - 1];
        if (s[i] == s[j]) ++j;
        pi[i] = j;
    }
    return pi;
}

struct AhoCorasick {
    struct Node {
        std::array<int, 26> next{};
        int fail = 0;
        int exit_link = 0; // Nút tổ tiên gần nhất trên chuỗi fail có kết thúc mẫu
        int pattern_id = -1;
        Node() { next.fill(-1); }
    };
    std::vector<Node> tr{1};

    void add_pattern(const std::string& p, int id) {
        int u = 0;
        for (char ch : p) {
            int c = ch - 'a';
            if (tr[u].next[c] == -1) {
                tr[u].next[c] = static_cast<int>(tr.size());
                tr.emplace_back();
            }
            u = tr[u].next[c];
        }
        tr[u].pattern_id = id;
    }

    void build() {
        std::queue<int> q;
        for (int c = 0; c < 26; ++c) {
            if (tr[0].next[c] != -1) q.push(tr[0].next[c]);
            else tr[0].next[c] = 0;
        }
        while (!q.empty()) {
            int u = q.front(); q.pop();
            int f = tr[u].fail;
            tr[u].exit_link = (tr[f].pattern_id != -1) ? f : tr[f].exit_link;
            for (int c = 0; c < 26; ++c) {
                int v = tr[u].next[c];
                if (v != -1) {
                    tr[v].fail = tr[f].next[c];
                    q.push(v);
                } else {
                    tr[u].next[c] = tr[f].next[c]; // Biến thành DFA hoàn chỉnh: O(1)/char!
                }
            }
        }
    }
};
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Aho-Corasick là trái tim của các hệ thống phát hiện xâm nhập mạng **Suricata / Snort**, bộ lọc DLP, công cụ tìm kiếm đa mẫu **`ripgrep` (Teddy SIMD prefilter + Aho-Corasick)** và tokenizer tốc độ cao năm 2026. Tuy nhiên, chú ý nhược điểm bộ nhớ của mảng chuyển tiếp DFA `next[256]`: với bảng chữ cái đầy đủ 256 byte, mỗi nút tốn $256 \times 4 = 1024$ byte (1 KB!), rất dễ tràn L1/L2 Cache khi có 100,000 trạng thái! Trong thực tế 2026, kỹ sư dùng **Compressed / Double-Array Trie** hoặc **Teddy SIMD** lọc nhanh 8–16 byte đầu tiên của ứng viên trước khi đi vào DFA đầy đủ.

---

## 3. Mảng Hậu tố (Suffix Array), LCP Kasai & Thuật toán Tuyến tính SA-IS

### Lớp 1 — Bài toán & Trực giác thực tế

Khi cần lập chỉ mục toàn văn (full-text search) một bộ mã nguồn hoặc hệ gen dài 100 triệu ký tự để trả lời câu hỏi *"Chuỗi con bất kỳ dài $M$ xuất hiện ở đâu và bao nhiêu lần?"* trong $O(M \log N)$ mà không biết trước từ khóa tìm kiếm, cây **Suffix Tree** kinh điển tốn tới 20–40 bytes mỗi ký tự (~3–4 GB RAM cho 100 MB text!). **Suffix Array (Manber & Myers, 1990)** nén toàn bộ thông tin đó xuống còn **1 mảng số nguyên duy nhất `SA[0..N-1]`** (chỉ 4 byte/ký tự!).

### Lớp 2 — Giải phẫu Prefix Doubling $O(N \log N)$, Kasai LCP $O(N)$ & SA-IS $O(N)$

Cho chuỗi $S$ độ dài $N$ (thêm ký tự lính canh nhỏ nhất `'\0'` ở cuối):

1. **Xây dựng Suffix Array bằng Prefix Doubling + Counting/Radix Sort ($O(N \log N)$):**
   Ở bước $k$ ($len = 2^k$), ta sắp xếp toàn bộ $N$ hậu tố dựa trên cặp khóa `(rank[i], rank[(i + len) % N])` — tức hai nửa dài $2^{k-1}$ đã biết hạng ở bước trước! Nhờ dùng Radix Sort 2 lượt trên mảng đếm `cnt[]`, mỗi tầng nhân đôi chỉ tốn $O(N)$ thời gian, tổng cộng $\lceil \log_2 N \rceil$ tầng $\implies \mathbf{O(N \log N)}$.

2. **Tính Mảng LCP bằng Thuật toán Kasai trong $O(N)$:**
   Mảng `lcp[i] = LCP(S[SA[i]..], S[SA[i-1]..])` lưu độ dài tiền tố chung dài nhất giữa hai hậu tố đứng kề nhau trong thứ tự từ điển `SA`. Thay vì so sánh lại từ đầu ($O(N^2)$), Kasai (2001) tận dụng tính chất cực đẹp theo **thứ tự vị trí gốc $i = 0, 1, \dots, N-1$** (dùng mảng nghịch đảo `rk[SA[idx]] = idx`):
   - Nếu hậu tố bắt đầu tại $i$ khớp được $h$ ký tự với hậu tố đứng ngay trước nó trong `SA`, thì khi cắt bỏ 1 ký tự đầu (sang hậu tố bắt đầu tại $i + 1$), hậu tố trước đó (bỏ 1 ký tự đầu) vẫn đứng trước hậu tố $i + 1$ trong `SA` và chắc chắn khớp ít nhất **$h - 1$** ký tự!
   - Do đó biến $h$ giảm tối đa $1$ mỗi bước vòng lặp và không vượt quá $N \implies$ Tổng số lần tăng $h$ tối đa $2N \implies \mathbf{O(N)}$ tuyệt đối!

```text
VÍ DỤ SUFFIX ARRAY & KASAI LCP CHO S = "banana$" (N = 7):
idx | SA[idx] | lcp[idx] | Hậu tố S[SA[idx]..]
----+---------+----------+---------------------
 0  |    6    |    0     | $
 1  |    5    |    0     | a$
 2  |    3    |    1     | ana$       ("a" chung với "a$")
 3  |    1    |    3     | anana$     ("ana" chung với "ana$")
 4  |    0    |    0     | banana$
 5  |    4    |    0     | na$
 6  |    2    |    2     | nana$      ("na" chung với "na$")

Số lượng chuỗi con phân biệt trong "banana" (không tính '$') = N*(N-1)/2 - sum(lcp)
                                                               = 6*7/2 - (1 + 3 + 2) = 21 - 6 = 15!
```

3. **Ý tưởng Cốt lõi của Thuật toán Tuyến tính SA-IS ($O(N)$):**
   Thuật toán **SA-IS (Suffix Array Induced Sorting — Nong, Zhang & Chan, 2009)** loại bỏ hoàn toàn nhân tố $\log N$:
   - Phân loại từng hậu tố từ phải sang trái thành **S-type** (nhỏ hơn hậu tố kế tiếp $i+1$) hoặc **L-type** (lớn hơn hậu tố $i+1$).
   - Đánh dấu các vị trí **LMS (Leftmost S-type)**: vị trí $i$ là S-type mà $i-1$ là L-type. Số lượng LMS luôn $\le N/2$.
   - Sắp xếp chỉ các xâu con LMS (đệ quy trên bài toán kích thước $\le N/2$), sau đó dùng kỹ thuật **Induced Sorting** (quét 2 lượt trái$\to$phải cho L-type và phải$\to$trái cho S-type vào các bucket chữ cái) để suy ra vị trí chính xác của toàn bộ $N$ hậu tố: $T(N) = T(N/2) + O(N) = \mathbf{O(N)}$!

```cpp
// Xây dựng Suffix Array O(N log N) + Kasai LCP O(N) gọn sạch
#include <algorithm>
#include <numeric>
#include <string>
#include <vector>

struct SuffixArray {
    std::vector<int> sa, rk, lcp;

    explicit SuffixArray(std::string s) {
        s.push_back('\0'); // Sentinel nhỏ hơn mọi byte dữ liệu dương
        int n = static_cast<int>(s.size());
        sa.resize(n); rk.resize(n);
        std::vector<int> cnt(std::max(256, n), 0), tmp_sa(n), tmp_rk(n);

        for (int i = 0; i < n; ++i) ++cnt[static_cast<unsigned char>(s[i])];
        for (int i = 1; i < 256; ++i) cnt[i] += cnt[i - 1];
        for (int i = 0; i < n; ++i) sa[--cnt[static_cast<unsigned char>(s[i])]] = i;
        rk[sa[0]] = 0;
        int classes = 1;
        for (int i = 1; i < n; ++i) {
            if (s[sa[i]] != s[sa[i - 1]]) ++classes;
            rk[sa[i]] = classes - 1;
        }

        for (int h = 0; (1 << h) < n; ++h) {
            int len = 1 << h;
            for (int i = 0; i < n; ++i) {
                tmp_sa[i] = sa[i] - len;
                if (tmp_sa[i] < 0) tmp_sa[i] += n;
            }
            std::fill(cnt.begin(), cnt.begin() + classes, 0);
            for (int i = 0; i < n; ++i) ++cnt[rk[tmp_sa[i]]];
            for (int i = 1; i < classes; ++i) cnt[i] += cnt[i - 1];
            for (int i = n - 1; i >= 0; --i) sa[--cnt[rk[tmp_sa[i]]]] = tmp_sa[i];

            tmp_rk[sa[0]] = 0;
            classes = 1;
            for (int i = 1; i < n; ++i) {
                std::pair<int, int> cur = {rk[sa[i]], rk[(sa[i] + len) % n]};
                std::pair<int, int> prev = {rk[sa[i - 1]], rk[(sa[i - 1] + len) % n]};
                if (cur != prev) ++classes;
                tmp_rk[sa[i]] = classes - 1;
            }
            rk.swap(tmp_rk);
            if (classes == n) break; // Dừng sớm ngay khi mọi hậu tố đã phân biệt!
        }

        // Thuật toán Kasai tính LCP trong O(N)
        lcp.assign(n, 0);
        int k = 0;
        for (int i = 0; i < n - 1; ++i) {
            int pi = rk[i];
            if (pi == 0) { k = 0; continue; }
            int j = sa[pi - 1];
            while (i + k < n && j + k < n && s[i + k] == s[j + k]) ++k;
            lcp[pi] = k;
            if (k > 0) --k;
        }
    }
};
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

SA-IS (thư viện `libdivsufsort` / `libsais`) là xương sống của công cụ tìm kiếm mã nguồn (như Zoekt), bộ nén khối Burrows-Wheeler (`bzip2`, BWT) và **FM-Index** (kết hợp Suffix Array với Wavelet Tree nén chỉ tốn ~0.3–0.5 byte/ký tự cho hệ gen người 3 tỷ cặp base trong sinh tin học!).

---

## 4. Kỹ nghệ Giải thuật Năm 2026: SIMD Sorting (`vqsort`/`ips4o`) & Learned Indexes vs B+ Tree

### Lớp 1 — Bài toán & Trực giác thực tế

Quay lại câu hỏi đầu chương: giữa một thuật toán tối ưu toán học từ thập niên 1970 và phần cứng máy tính năm 2026 (L1d 32–64KB, dòng Cache 64B, thanh ghi AVX-512 / SVE2, và nhánh rẽ tốn 15–20 chu kỳ), hai mặt trận lớn nhất đang định hình lại chuẩn thư viện hệ thống năm 2026 là **Sắp xếp Vector hóa Không nhánh** và **Learned Indexes đối đầu B+ Tree**.

### Lớp 2 — Giải phẫu Sắp xếp Vector hóa (`vqsort` / `ips4o` / `driftsort`) & Learned Indexes

#### 1. Tại sao `std::sort` (Introsort) cổ điển chạm trần & Cuộc cách mạng SIMD Sorting
`std::sort` trong các thư viện C++ truyền thống dùng **Introsort** (Quicksort + Heapsort + Insertion Sort), thực hiện hàng triệu câu lệnh so sánh rẽ nhánh `if (a[i] < pivot)`. Trên dữ liệu ngẫu nhiên, **một nửa các nhánh rẽ đó đoán sai (50% branch misprediction)**, làm CPU liên tục xả đường ống 16–20 tầng!

Các thuật toán sắp xếp hiện đại năm 2026 khắc phục triệt để qua ba tầng:
- **Vectorized Partitioning & Sorting Networks (`Google Highway vqsort`):**
  1. Chọn pivot bằng lấy mẫu vector hóa, nạp cả thanh ghi 256/512-bit (`8` hoặc `16` số 32/64-bit cùng lúc).
  2. Dùng lệnh so sánh vector tạo bitmask (`_mm512_cmp_epi64_mask`) và lệnh nén thanh ghi (**`VPCOMPRESSQ` / `VCOMPRESSPS`** trên AVX-512 hoặc bảng tra `VPSHUFB` trên AVX2/NEON) để đẩy toàn bộ phần tử $< \text{pivot}$ sang trái và $\ge \text{pivot}$ sang phải **hoàn toàn không một nhánh rẽ (`0` branch misprediction!)**.
  3. Khi mảng con thu nhỏ xuống $\le 128$–$256$ phần tử (vừa khít thanh ghi vector), `vqsort` dùng **Bitonic / Odd-Even Sorting Network** gồm chuỗi lệnh `VPMIN` / `VPMAX` cố định để sắp xếp trọn mảng con ngay trong thanh ghi mà không ghi trung gian ra RAM! Kết quả: **`vqsort` nhanh hơn `std::sort` từ 5× đến 12×** trên dữ liệu số nguyên/float!
- **`ips4o` (In-place Parallel Super Scalar Samplesort):** Thay vì 1 pivot (chia 2 nhánh dễ gây rẽ nhánh), `ips4o` xây dựng cây quyết định cân bằng hoàn chỉnh cho $2^k - 1$ pivot (ví dụ 255 pivot) bằng phép toán **không nhánh** duyệt cây `idx = 2*idx + (x >= splitter[idx])` để phân phối phần tử vào 256 bucket vừa bộ đệm L1, mở rộng mượt mà cả đơn luồng lẫn đa luồng.
- **`driftsort` & `glidesort` (Chuẩn `slice::sort` mới của Rust từ 1.81+):** Nhận diện thông minh các đoạn đã sắp sẵn (natural runs giống Timsort), kết hợp phân hoạch không nhánh cho khóa nguyên thủy và giảm mạnh số lần gọi hàm so sánh (tốt cho chuỗi/struct phức tạp).

#### 2. Learned Indexes (RMI / PGM-Index) đối đầu B+ Tree
Năm 2018, Kraska et al. đặt một câu hỏi táo bạo: *"Một B+ Tree tìm khóa trong mảng đã sắp xếp thực chất chỉ là một mô hình ánh xạ khóa $x \mapsto \text{vị trí mảng } \text{pos}(x) \in [0, N)$ — tức xấp xỉ hàm phân phối tích lũy **CDF (Cumulative Distribution Function)** của dữ liệu!"*

Thay vì lưu hàng trăm nghìn nút nội bộ chứa con trỏ gây Cache Miss, **Learned Index** (như **RMI — Recursive Model Index** hay **PGM-Index — Piecewise Geometric Model**) xấp xỉ hàm CDF bằng một chuỗi các mô hình tuyến tính cực nhẹ (`pos ≈ slope * key + intercept`), bảo đảm sai số tối đa $\pm \varepsilon$ (ví dụ $\varepsilon = 32$ phần tử vừa khít 2–4 Cache Line!). Sau khi tính nhanh tọa độ dự đoán bằng đúng **1 phép nhân + 1 phép cộng**, CPU chỉ cần tìm kiếm cục bộ (exponential/binary search) trong phạm vi hẹp $[\hat{p} - \varepsilon, \hat{p} + \varepsilon]$!

```text
B+ TREE TRA CỨU (N = 10^8 khóa):
  Root (1 Cache Miss) -> Node Tầng 1 (1 Miss) -> Node Tầng 2 (1 Miss) -> Lá (Binary Search)
  Chi phí bộ nhớ phụ cho nút dẫn đường: ~5–15% dung lượng dữ liệu gốc.

LEARNED INDEX (PGM-Index, sai số biên epsilon = 32):
  1. Dự đoán tầng 1..2 (toán học tuyến tính, nằm gọn trong thanh ghi / L1):  pos_hat = a*x + b
  2. Tìm kiếm cục bộ trong [pos_hat - 32 .. pos_hat + 32]:  1 lần đọc Cache Line duy nhất!
  Chi phí bộ nhớ phụ cho mô hình: Thường NHỎ HƠN 10–100× so với B+ Tree trên dữ liệu tĩnh!
```

### Lớp 3 — Đánh giá 2026 & Bảng Chọn Giải pháp Hệ thống

:::modern2026 Learned Indexes vs B+ Tree & Ma trận Kỹ nghệ 2026 | status=evolved
Sau nhiều năm thử nghiệm thực tế từ 2018 đến 2026 (ALEX, LIPP, PGM-Index so với B+ Tree và ART):
- **Khi nào Learned Indexes thắng áp đảo:** Trên dữ liệu **tĩnh, chỉ-đọc hoặc ghi nối đuôi theo lô (OLAP, SSTable bất biến, time-series phân tích)** có khóa số học 64-bit, PGM-Index nhỏ hơn B+ Tree hàng chục lần (thường đặt trọn mô hình chỉ vài chục KB trong L1/L2 Cache) và nhanh hơn 1.5–3× ở tra cứu điểm.
- **Khi nào B+ Tree / ART vẫn thống trị tuyệt đối năm 2026:** Trên tải **OLTP ghi/xóa ngẫu nhiên đồng thời cao**, dữ liệu chuỗi độ dài biến thiên (khó ánh xạ thành hàm số trơn liên tục), hoặc cần kiểm soát giao dịch đồng thời chặt (latch crabbing, MVCC, page-level WAL). Việc chèn phần tử vào giữa các đoạn thẳng của Learned Index động (ALEX/LIPP) đòi hỏi cấp phát lại vùng trống (gapped array) hoặc tái huấn luyện cục bộ khiến **độ trễ đuôi (p99)** thất thường hơn hẳn B+ Tree truyền thống!

**Checklist Kỹ nghệ Giải thuật Tổng kết Toàn sách:**
1. **Dữ liệu nhỏ ($N \le 32$–$64$):** Mảng phẳng liên tiếp quét tuyến tính / chèn trực tiếp thắng mọi cây cân bằng và bảng băm.
2. **Tìm kiếm / Thứ tự trên RAM lớn:** Ưu tiên `B+ Tree` (`btree_map`) hoặc `Eytzinger` / `PGM-Index` (nếu tĩnh); chỉ dùng `Red-Black Tree` khi bắt buộc ổn định con trỏ (như trong nhân OS).
3. **Bảng Băm:** Dùng `SwissTable` (`flat_hash_map`, `hashbrown`) với `rapidhash` cho dữ liệu nội bộ và `SipHash`/seeded hash cho dữ liệu ngoài.
4. **Hàng đợi ưu tiên & Đồ thị:** Luôn đóng gói đồ thị tĩnh bằng **CSR**; ghép `4-ary Heap` cho Dijkstra/A\*; chọn **Dinic `ptr[]`** cho luồng mạng và **Path-Halving DSU** cho liên thông động.
5. **Chuỗi & Sắp xếp:** Chọn **Aho-Corasick** hoặc **Teddy SIMD** cho quét đa mẫu, **SA-IS + Kasai LCP** cho lập chỉ mục toàn văn, và thư viện không nhánh **`vqsort` / `driftsort`** cho sắp xếp tốc độ tối đa.
:::

```cpp
// Tổng kết thực hành: Bảng quyết định chi phí bộ nhớ & thông lượng trên phần cứng 2026
// (Dùng alignas(64) tránh False Sharing khi gom thống kê song song đa luồng)
#include <cstdint>

struct alignas(64) ThreadBucketStats {
    uint64_t items_processed = 0;
    uint64_t cache_friendly_hits = 0;
    uint64_t pad[6]{}; // Đủ trọn 64 bytes -> 2 luồng tuyệt đối không đụng cùng 1 Cache Line!
};
static_assert(sizeof(ThreadBucketStats) == 64, "Must occupy exactly 1 cache line");
```
