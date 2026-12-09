# Chương 0: Nhập môn Trực quan — Từ Toán học Big-O đến Thực tại Phần cứng

Hầu hết kỹ sư phần mềm đều bắt đầu hành trình học Cấu trúc Dữ liệu và Giải thuật (DSA) bằng một niềm tin quen thuộc: một thuật toán chạy trong thời gian $O(N)$ luôn nhanh hơn $O(N \log N)$, tìm kiếm nhị phân $O(\log N)$ luôn thắng quét tuần tự $O(N)$, và chèn đầu danh sách liên kết $O(1)$ luôn tối ưu hơn dịch chuyển mảng $O(N)$. Niềm tin đó đúng trên mặt giấy toán học — nơi mọi phép đọc ô nhớ đều giả định tốn đúng một đơn vị thời gian bằng nhau — nhưng lại thường xuyên sụp đổ khi chạy trên phần cứng CPU thật.

Trong hệ thống máy tính hiện đại, một phép đọc trúng L1 Data Cache mất khoảng **1 nanosecond (3–4 chu kỳ xung nhịp)**, trong khi một lần trượt toàn bộ tầng đệm phải xuống đọc DRAM chính tiêu tốn **70–100+ nanoseconds (200–300 chu kỳ)**. Khoảng cách tốc độ giữa "nằm kế nhau trong bộ nhớ đệm" và "nhảy con trỏ ngẫu nhiên qua RAM" lên tới **100 lần**. Chính vì vậy, cuốn sách này kết hợp chặt chẽ hai nửa thường bị tách rời: **Toán học Thiết kế Giải thuật** (độ phức tạp tiệm cận, chứng minh đúng đắn, bất biến cấu trúc) và **Kỹ nghệ Phần cứng — Algorithm Engineering** (tính cục bộ bộ nhớ đệm CPU Cache, dự đoán rẽ nhánh Branch Prediction, lệnh vector SIMD).

## 1. Hành trình Đầu–Cuối: Một Truy vấn Dữ liệu Đi qua Hai Thế giới Ra sao?

Hãy hình dung bạn đang xây dựng một công cụ tra cứu định tuyến hoặc bảng tra phiên người dùng chứa $N = 10{,}000{,}000$ bản ghi. Khi một yêu cầu tìm kiếm khóa $k$ bay vào hàm `lookup(k)`, hai thế giới diễn ra đồng thời:

1. **Thế giới Toán học (Số phép toán logic):** Một cấu trúc không có trật tự phải quét $O(N)$ phần tử; cây tìm kiếm nhị phân cân bằng đi qua $O(\log_2 N) \approx 24$ bước so sánh; còn bảng băm chạm đích trong $O(1)$ kỳ vọng. Nếu chọn sai tầng độ phức tạp tiệm cận (ví dụ thuật toán đồ thị $O(V^2)$ thay vì $O((V + E)\log V)$ khi $V = 200{,}000$), không một mẹo tối ưu phần cứng nào cứu nổi: chương trình sẽ mất hàng giờ thay vì vài mili-giây.
2. **Thế giới Phần cứng (Hành trình qua Bus Bộ nhớ & Pipeline):** Ngay cả khi cả hai giải thuật cùng mang nhãn $O(N)$ hay $O(\log N)$, CPU không đọc từng byte riêng lẻ từ RAM. Bộ điều khiển bộ nhớ luôn nạp từng khối liên tiếp **64 byte** gọi là một **Dòng Cache (Cache Line)**. Nếu bạn duyệt một mảng liên tiếp `int a[N]`, một lần đọc `a[0]` kéo sẵn cả `a[1]` đến `a[15]` vào L1 Cache, và **Hardware Prefetcher** nhận ra bước nhảy đều đặn để nạp trước các dòng kế tiếp trước khi CPU kịp hỏi tới. Ngược lại, nếu bạn duyệt `LinkedList` có đúng $N$ nút phân bổ rải rác trên Heap, mỗi con trỏ `node->next` là một lần nhảy mù vào địa chỉ mới (pointer chasing): CPU không thể đoán trước nút tiếp theo nằm ở đâu, buộc phải dừng đường ống thực thi (stall) chờ DRAM trả lời từng nút một!

Bên cạnh **Cache Locality**, yếu tố phần cứng thứ hai âm thầm bẻ gãy các công thức Big-O ngây thơ là **Bộ dự đoán Rẽ nhánh (Branch Predictor)**. CPU hiện đại thực thi song song trên đường ống sâu 14–20 tầng; khi gặp câu lệnh `if (x < pivot)`, CPU đoán trước nhánh đúng hay sai để tiếp tục nạp lệnh. Nếu mảng chưa sắp xếp và điều kiện đúng/sai thay đổi ngẫu nhiên 50/50, bộ dự đoán trượt liên tục và phải xả bỏ toàn bộ lệnh đang dở dang (phạt ~15–20 chu kỳ mỗi lần đoán sai). Đôi khi chỉ cần thay một điều kiện nhánh khó đoán bằng phép toán không nhánh (branchless) hoặc sắp xếp dữ liệu theo lô (batching) có thể tăng tốc hàm $O(N)$ lên **3–5 lần** mà độ phức tạp tiệm cận vẫn giữ nguyên là $O(N)$.

```text
MÔ HÌNH SÁCH GIÁO KHOA (RAM Model)          THỰC TẠI PHẦN CỨNG NĂM 2026 (CPU + DRAM)
==================================          ==========================================
  CPU  <-- 1 cycle -->  Mọi ô RAM[i]          CPU Core (Pipeline 6–8 wide + Branch Pred.)
                                                 |  ~1 ns (3–4 cycles)
                                              [L1d Cache: 32–64 KB, 64B/line]
                                                 |  ~3–5 ns (10–15 cycles)
                                              [L2 Cache: 1–2 MB/core]
                                                 |  ~12–18 ns (35–50 cycles)
                                              [L3 Cache: 16–128 MB shared]
                                                 |  ~70–100+ ns (200–300+ cycles)
                                              [Main DRAM + TLB Page Walk]
```

> **Nguyên tắc vàng của Kỹ nghệ Giải thuật:** Toán học tiệm cận ($O(\cdot)$) quyết định khả năng mở rộng khi $N \to \infty$ (chọn đúng *lớp thuật toán*); kiến trúc bộ nhớ và đường ống CPU quyết định hệ số hằng số $c$ trong $c \cdot f(N)$ — nơi thường tạo ra chênh lệch **5× đến 50×** ở kích thước dữ liệu thực tế ngoài production.

## 2. Bản đồ Kiến thức Toàn sách (`Ch.01` – `Ch.06`)

Toàn bộ cuốn chuyên luận được tổ chức thành một lộ trình liên hoàn từ nền móng phân tích chi phí đến các cấu trúc và giải thuật sản xuất năm 2026:

| Chương | Chủ đề Cốt lõi | Câu hỏi Trung tâm được Giải đáp | Liên kết Hệ thống & Sách khác |
| :--- | :--- | :--- | :--- |
| **Ch.01** | Độ phức tạp, Khấu hao & Bố cục Cache | Tại sao `push_back` tốn $O(1)$ khấu hao? Vì sao **SoA** và **Cache-Oblivious** thắng **AoS** và con trỏ rời? | Đối chiếu phần cứng L1/L2/L3 trong *Agner Assembly Ch.05* |
| **Ch.02** | Cây Cân bằng & Hàng đợi Ưu tiên | Khi nào dùng **AVL** vs **Red-Black** vs **B+ Tree** vs **Treap**? Vì sao `4-ary Heap` nhanh hơn `Binary Heap`? | Khớp trang 4KB/16KB với B+ Tree trong *SQL Ch.04* |
| **Ch.03** | Bảng Băm Hiện đại & Bộ lọc Xác suất | **Robin Hood Hashing** giảm phương sai PSL thế nào? **SwissTable** dùng SIMD quét 16 byte `H2` ra sao? | Lõi của `std::unordered_map`, Rust `hashbrown`, Go `SwissMap` |
| **Ch.04** | Quy hoạch Động & Chứng minh Tham lam | Làm sao nhìn ra **DAG** của bài toán DP, nén **Bitmask**, dựng **Li Chao Tree** và chứng minh Tham lam? | Join Ordering trong SQL Planner, Register Allocation |
| **Ch.05** | Giải thuật Đồ thị & Luồng Cực đại | Nén đồ thị bằng **CSR**, khi nào **A*** thắng **Dijkstra**, **Tarjan SCC** và **Dinic Blocking Flow**? | Định tuyến bản đồ, phân tích tĩnh phụ thuộc, mạng dòng chảy |
| **Ch.06** | DSU, Chuỗi & Kỹ nghệ Giải thuật 2026 | Tại sao **DSU** đạt $O(\alpha(N))$? **KMP/Aho-Corasick/Suffix Array**, sắp xếp SIMD `vqsort` và **Learned Indexes**? | Bộ lọc gói tin IDS, tìm kiếm mã nguồn, C++/Rust STL 2026 |

## 3. Bốn Thí nghiệm Tự Kiểm chứng trên Terminal

Đừng tin vào lý thuyết suông — hãy tự biên dịch và chạy 4 đoạn kiểm chứng ngắn dưới đây bằng C/C++ và Python để tự mắt đo sự khác biệt giữa độ phức tạp trên giấy và hành vi trên CPU thật của chính máy bạn.

### Thí nghiệm 1: `O(N)` Liên tiếp (Contiguous Array) vs `O(N)` Nhảy con trỏ (Linked List)

Cả hai vòng lặp dưới đây đều có độ phức tạp chính xác là $\Theta(N)$ với cùng số phép cộng $N$ lần, nhưng mảng liên tiếp tận dụng trọn vẹn dòng Cache 64B và Hardware Prefetcher, còn danh sách liên kết bị xáo trộn vị trí gây ra gần như một DRAM cache miss trên mỗi nút.

```c
// bench_locality.c — Biên dịch: gcc -O3 -std=c17 bench_locality.c -o bench_locality
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <time.h>

typedef struct Node {
    int64_t val;
    struct Node* next;
} Node;

static double now_sec(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec + ts.tv_nsec * 1e-9;
}

int main(void) {
    const size_t N = 4000000;
    int64_t* arr = malloc(N * sizeof(int64_t));
    Node* pool = malloc(N * sizeof(Node));
    size_t* perm = malloc(N * sizeof(size_t));

    for (size_t i = 0; i < N; ++i) {
        arr[i] = (int64_t)i;
        pool[i].val = (int64_t)i;
        perm[i] = i;
    }
    // Fisher-Yates shuffle để mô phỏng cấp phát rải rác trên Heap theo thời gian
    srand(42);
    for (size_t i = N - 1; i > 0; --i) {
        size_t j = (size_t)rand() % (i + 1);
        size_t tmp = perm[i]; perm[i] = perm[j]; perm[j] = tmp;
    }
    for (size_t i = 0; i < N - 1; ++i) {
        pool[perm[i]].next = &pool[perm[i + 1]];
    }
    pool[perm[N - 1]].next = NULL;

    double t0 = now_sec();
    volatile int64_t sum1 = 0;
    for (size_t i = 0; i < N; ++i) sum1 += arr[i];
    double t_arr = now_sec() - t0;

    double t1 = now_sec();
    volatile int64_t sum2 = 0;
    for (Node* p = &pool[perm[0]]; p != NULL; p = p->next) sum2 += p->val;
    double t_list = now_sec() - t1;

    printf("Array O(N) sum=%lld: %.4f ms\n", (long long)sum1, t_arr * 1e3);
    printf("List  O(N) sum=%lld: %.4f ms (cham hon %.1fx)\n",
           (long long)sum2, t_list * 1e3, t_list / t_arr);

    free(arr); free(pool); free(perm);
    return 0;
}
```

Trên máy x86-64/ARM64 hiện đại, bạn sẽ thấy danh sách liên kết chậm hơn mảng liên tiếp từ **15 lần đến hơn 50 lần** dù cùng là $O(N)$ và cùng đọc đúng 4 triệu số nguyên 64-bit!

### Thí nghiệm 2: Tác động của Branch Misprediction trên Vòng lặp $O(N)$

Đoạn mã C++ này đếm số phần tử nhỏ hơn 128 trên cùng một mảng dữ liệu: lượt 1 chạy trên mảng ngẫu nhiên (nhánh `if` đoán sai ~50%), lượt 2 chạy trên mảng đã sắp xếp (nhánh `if` đoán trúng 99.9%) và lượt 3 dùng biểu thức không nhánh (branchless) trên mảng ngẫu nhiên.

```cpp
// bench_branch.cpp — g++ -O3 -std=c++20 bench_branch.cpp -o bench_branch
#include <algorithm>
#include <chrono>
#include <cstdint>
#include <iostream>
#include <random>
#include <vector>

int main() {
    const size_t N = 20000000;
    std::vector<uint8_t> data(N);
    std::mt19937 rng(123);
    for (size_t i = 0; i < N; ++i) data[i] = static_cast<uint8_t>(rng() & 0xFF);

    auto measure = [&](auto fn) {
        auto s = std::chrono::steady_clock::now();
        volatile uint64_t r = fn();
        auto e = std::chrono::steady_clock::now();
        double ms = std::chrono::duration<double, std::milli>(e - s).count();
        return std::pair<uint64_t, double>{r, ms};
    };

    auto [c1, ms1] = measure([&]() {
        uint64_t sum = 0;
        for (uint8_t x : data) if (x < 128) sum += x;
        return sum;
    });

    auto [c2, ms2] = measure([&]() {
        uint64_t sum = 0;
        // Chú ý dùng phép toán bit/toán học tránh nhánh điều khiển nhảy
        for (uint8_t x : data) sum += (x < 128) ? x : 0;
        return sum;
    });

    std::sort(data.begin(), data.end());
    auto [c3, ms3] = measure([&]() {
        uint64_t sum = 0;
        for (uint8_t x : data) if (x < 128) sum += x;
        return sum;
    });

    std::cout << "Unsorted branch:     " << ms1 << " ms (sum=" << c1 << ")\n";
    std::cout << "Unsorted branchless: " << ms2 << " ms (sum=" << c2 << ")\n";
    std::cout << "Sorted branch:       " << ms3 << " ms (sum=" << c3 << ")\n";
    return 0;
}
```

### Thí nghiệm 3: Đo Khấu hao (Amortized Growth) của Mảng Động (`std::vector` / Python `list`)

Đoạn Python nhỏ sau theo dõi chi phí thực tế khi `append` $N$ phần tử vào mảng động: hầu hết các bước chỉ mất $O(1)$ đơn vị, nhưng đúng tại các mốc kích thước là lũy thừa (hoặc hệ số $\sim 1.125\times$ trong CPython `list`), hệ thống phải cấp phát vùng mới và sao chép toàn bộ mảng cũ. Tổng số phép sao chép cộng dồn vẫn tuyến tính $\le c \cdot N$.

```python
# check_amortized.py — python3 check_amortized.py
import sys

def trace_python_list_growth(n: int = 200):
    arr = []
    prev_bytes = sys.getsizeof(arr)
    reallocs = []
    for i in range(n):
        arr.append(i)
        cur_bytes = sys.getsizeof(arr)
        if cur_bytes != prev_bytes:
            cap_est = (cur_bytes - 56) // 8  # x86-64 CPython 64-bit pointer slots
            reallocs.append((i + 1, prev_bytes, cur_bytes, cap_est))
            prev_bytes = cur_bytes
    print(f"Total elements={n}, realloc count={len(reallocs)}")
    for count, old_b, new_b, cap in reallocs[:10]:
        print(f"  at len={count:3d}: {old_b:4d}B -> {new_b:4d}B (~{cap} slots)")

if __name__ == "__main__":
    trace_python_list_growth(256)
```

### Thí nghiệm 4: Kiểm chứng Tỷ lệ Thuật toán trên Python (`O(N^2)` vs `O(N log N)`)

Khi $N$ tăng gấp 10 lần, sự khác biệt giữa bậc tiệm cận nhanh chóng áp đảo mọi hằng số tối ưu:

```python
# check_scaling.py — python3 check_scaling.py
import time, random

def two_sum_quadratic(nums, target):
    n = len(nums)
    for i in range(n):
        for j in range(i + 1, n):
            if nums[i] + nums[j] == target:
                return (i, j)
    return None

def two_sum_hash(nums, target):
    seen = {}
    for i, x in enumerate(nums):
        need = target - x
        if need in seen:
            return (seen[need], i)
        seen[x] = i
    return None

for n in (1000, 5000, 10000):
    data = [random.randint(1, 10**9) for _ in range(n)]
    t0 = time.perf_counter(); two_sum_quadratic(data, -1); dt2 = (time.perf_counter() - t0) * 1000
    t1 = time.perf_counter(); two_sum_hash(data, -1); dt1 = (time.perf_counter() - t1) * 1000
    print(f"N={n:5d} | O(N^2): {dt2:8.2f} ms | O(N) Hash: {dt1:6.3f} ms")
```

:::tip Những cái bẫy kinh điển của người mới về Big-O
1. **Đánh đồng $O(1)$ là "miễn phí":** Một phép đọc từ RAM chính hoặc gọi hàm băm mật mã `SipHash` đều là $O(1)$, nhưng có thể đắt gấp **50–100 lần** một phép cộng số nguyên trên thanh ghi. Hằng số ẩn trong ký hiệu $O(\cdot)$ cực kỳ quan trọng ở quy mô thực tế.
2. **Hiểu nhầm chi phí Khấu hao (Amortized) thành Ngẫu nhiên (Average-case):** Khi nói `vector::push_back` mất $O(1)$ amortized nghĩa là **trong mọi kịch bản xấu nhất**, tổng thời gian của $N$ lần `push_back` luôn bị chặn bởi $c \cdot N$. Ngược lại, Quicksort ngẫu nhiên hay Hash Table tiêu chuẩn là $O(1)$ / $O(N \log N)$ *kỳ vọng* (tùy thuộc tính ngẫu nhiên hoặc hàm băm không bị đối thủ tấn công HashDoS).
3. **Tin rằng Linked List nhanh hơn Array khi chèn/xóa giữa:** Thao tác nối con trỏ chỉ mất $O(1)$ *sau khi bạn đã có con trỏ tới nút đó*. Nếu phải duyệt $O(N)$ qua các nút rời rạc để tìm vị trí, con trỏ đuổi (pointer chasing) khiến `LinkedList` thua thảm hại trước một mảng liên tiếp dịch vùng nhớ bằng `memmove` (vốn chạy ở tốc độ băng thông SIMD hàng chục GB/s).
4. **Dùng thuật toán tiệm cận nhỏ nhưng hệ số khổng lồ:** Fibonacci Heap có `decrease-key` $O(1)$ khấu hao trên giấy, nhưng cấu trúc 4 con trỏ mỗi nút gây cache miss nặng đến mức trên đồ thị thực tế thậm chí hàng triệu đỉnh, **Binary Heap** hoặc **4-ary Heap** trên mảng phẳng luôn đánh bại Fibonacci Heap trong Dijkstra!
:::

## 4. Lộ trình Đọc Sách theo Cấp độ & Mục tiêu

:::note Lộ trình học tập gợi ý theo nền tảng xuất phát
- **Lộ trình A — Lập trình viên Ứng dụng / Phỏng vấn Hệ thống (từ Python/JS/Java):** Đọc trọn **Ch.00**, tập trung **Ch.01** (phần phân tích Big-O, khấu hao cơ bản và bẫy Cache), **Ch.02** (AVL/Red-Black/Binary Heap), **Ch.03** (Hash Table & Bloom Filter), **Ch.04** (DP DAG, Bitmask, Knapsack, Tham lam) và **Ch.05** (BFS/DFS, Dijkstra, Tarjan). Ở mỗi chương, nắm vững *Lớp 1* và *Lớp 2* qua code Python/C++ trước khi đào sâu chi tiết SIMD.
- **Lộ trình B — Kỹ sư Hệ thống / Compiler / Database (từ C/C++/Rust):** Đọc kỹ toàn bộ **Lớp 2** và **Lớp 3** ở tất cả 6 chương: bố cục AoS/SoA và Cache-Oblivious (**Ch.01**), tính toán fanout B+ Tree 4KB/16KB và 4-ary Heap (**Ch.02**), giải phẫu Robin Hood PSL và SIMD SwissTable 16-byte group (**Ch.03**), Li Chao Tree (**Ch.04**), đồ thị mảng nén CSR + Dinic `ptr[]` (**Ch.05**), DSU $O(\alpha(N))$ + SA-IS + sắp xếp vector hóa `vqsort` + Learned Indexes (**Ch.06**).
- **Gợi ý thực hành:** Mỗi cấu trúc dữ liệu cốt lõi ở Chương 2, 3, 5 đều có kèm **Interactive Lab** mô phỏng từng bước với số liệu thật. Hãy mở Lab ngay sau khi đọc phần *Lớp 2* để quan sát sự dịch chuyển con trỏ, màu nút, control byte hoặc cạnh thặng dư trước khi tự cài đặt lại bằng tay.
:::

## 5. Mô hình Kiểm chứng Đúng đắn: Bất biến (Invariants) & Chứng minh

Ngoài tốc độ, một giải thuật tốt trước hết phải **đúng trên mọi đầu vào biên** (mảng rỗng, đồ thị có chu trình âm, hai khóa trùng nhau, tràn số nguyên $32$-bit). Trong các chương tiếp theo, mỗi giải thuật đều đi kèm một khái niệm công cụ gọi là **Bất biến (Invariant)**:

- **Bất biến Vòng lặp (Loop Invariant):** Điều kiện luôn đúng trước khi vào vòng lặp, được duy trì qua từng bước lặp, và khi vòng lặp kết thúc sẽ suy ra trực tiếp kết quả đúng của bài toán (ví dụ trong Binary Search: nếu phần tử đích tồn tại, nó luôn nằm trong đoạn đóng `[lo, hi]`).
- **Bất biến Cấu trúc Dữ liệu (Data Structure Invariant):** Ràng buộc hình học hoặc đại số mà mọi phép chèn/xóa phải khôi phục trước khi trả quyền điều khiển (ví dụ bất biến Độ cao Đen của Red-Black Tree ở Chương 2, hay điều kiện heap `parent <= child`).

Chuẩn bị tinh thần cho **Chương 1**: chúng ta sẽ lượng hóa chính xác ký hiệu tiệm cận ($\Theta, O, \Omega$), chứng minh chi phí $O(1)$ khấu hao bằng ba công cụ kinh điển, và đo đạc cách sắp xếp byte trong RAM biến một thuật toán chậm chạp thành cỗ máy cày dữ liệu tốc độ tối đa.
