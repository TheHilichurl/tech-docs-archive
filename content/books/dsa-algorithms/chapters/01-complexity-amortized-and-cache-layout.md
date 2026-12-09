# Chương 1: Độ phức tạp, Phân tích Khấu hao & Bố cục Dữ liệu Thân thiện Cache

Để thiết kế cấu trúc dữ liệu đạt tốc độ cao trên phần cứng thật, ta cần hai bộ công cụ bổ trợ cho nhau: bộ thước đo **Toán học Chi phí Chuỗi Thao tác** (độ phức tạp tiệm cận & phân tích khấu hao) và bộ nguyên tắc **Tổ chức Byte trong Phân cấp Bộ nhớ** (AoS/SoA, Cache-Aware vs Cache-Oblivious, Small Buffer Optimization và Hardware Prefetcher).

---

## 1. Ký hiệu Tiệm cận & Phân tích Thuật toán Đệ quy

### Lớp 1 — Bài toán & Trực giác thực tế

Khi so sánh hai giải thuật giải cùng một bài toán trên kích thước đầu vào $N$, ta không thể dựa vào thời gian chạy tuyệt đối trên một máy tính đơn lẻ vì tốc độ CPU, phiên bản trình biên dịch và tải nền đều thay đổi. Ta cần một ngôn ngữ bất biến với tốc độ xung nhịp để trả lời câu hỏi: *khi dữ liệu tăng gấp 100 lần, thời gian chạy và bộ nhớ tăng gấp bao nhiêu lần?*

### Lớp 2 — Định nghĩa Chính xác ($\Theta, O, \Omega$) & Định lý Thợ (Master Theorem)

Cho hai hàm không âm $f(N)$ và $g(N)$:

- **$O(g(N))$ (Cận trên tiệm cận):** $f(N) = O(g(N))$ nếu tồn tại hằng số $c > 0$ và ngưỡng $N_0$ sao cho $0 \le f(N) \le c \cdot g(N)$ với mọi $N \ge N_0$.
- **$\Omega(g(N))$ (Cận dưới tiệm cận):** $f(N) = \Omega(g(N))$ nếu $f(N) \ge c \cdot g(N)$ với mọi $N \ge N_0$.
- **$\Theta(g(N))$ (Cận chặt tiệm cận):** Vừa thuộc $O(g(N))$ vừa thuộc $\Omega(g(N))$.

Với các giải thuật Chia để Trị có công thức truy hồi $T(N) = a \cdot T(N / b) + f(N)$ (với $a \ge 1, b > 1$), **Định lý Thợ (Master Theorem)** so sánh chi phí tại lá cây đệ quy $N^{\log_b a}$ với chi phí gộp ở gốc $f(N)$:

| Trường hợp | Điều kiện So sánh $f(N)$ và $N^{\log_b a}$ | Độ phức tạp $T(N)$ | Ví dụ Kinh điển |
| :--- | :--- | :--- | :--- |
| **Ca 1 (Lá áp đảo)** | $f(N) = O(N^{\log_b a - \epsilon})$ với $\epsilon > 0$ | $\Theta(N^{\log_b a})$ | Nhân ma trận Strassen ($a=7, b=2 \Rightarrow \Theta(N^{2.807})$) |
| **Ca 2 (Cân bằng các tầng)** | $f(N) = \Theta(N^{\log_b a} \log^k N)$ với $k \ge 0$ | $\Theta(N^{\log_b a} \log^{k+1} N)$ | Merge Sort ($a=2, b=2, f(N)=N \Rightarrow \Theta(N \log N)$) |
| **Ca 3 (Gốc áp đảo)** | $f(N) = \Omega(N^{\log_b a + \epsilon})$ và $a f(N/b) \le c f(N)$ | $\Theta(f(N))$ | Tìm kiếm nhị phân mở rộng có quét $O(N)$ ở gốc |

Khi bài toán chia thành các nhánh có kích thước không đều (ví dụ $T(N) = T(N/3) + T(2N/3) + N$), ta sử dụng tổng quát hóa mạnh hơn là **Phương pháp Akra–Bazzi** hoặc dựng cây đệ quy để tìm chiều sâu ngắn nhất/dài nhất của nhánh.

```python
# Minh họa phân tích truy hồi không đều bằng cây đệ quy:
# T(n) = T(n/3) + T(2n/3) + n
# Tổng chi phí mỗi tầng đầy đủ là n * (1/3 + 2/3)^k = n.
# Nhánh ngắn nhất chạm lá ở độ sâu log_3(n); nhánh dài nhất ở log_{3/2}(n).
# Do đó: Omega(n log n) <= T(n) <= O(n log n)  =>  T(n) = Theta(n log n)!
```

### Lớp 3 — Đánh giá 2026 & Bẫy Tiệm cận

Năm 2026, kỹ sư thường mắc hai sai lầm khi đọc độ phức tạp: bỏ qua kích thước khóa/từ máy $w$ (ví dụ so sánh hai chuỗi độ dài $L$ trong cây BST tốn $O(L \log N)$ chứ không phải $O(\log N)$) và nhầm lẫn giữa $O(\log N)$ số phép toán với **I/O complexity** $O(\log_B N)$ theo số lần truyền khối bộ nhớ.

---

## 2. Phân tích Khấu hao (Amortized Analysis)

### Lớp 1 — Bài toán & Trực giác thực tế

Một mảng động (`std::vector` trong C++, `Vec` trong Rust, `list` trong Python) nhân đôi sức chứa mỗi khi đầy: đa số các lần `push_back` chỉ ghi 1 phần tử ($O(1)$), nhưng thi thoảng tại các vị trí $1, 2, 4, 8, \dots, 2^k$ nó phải cấp phát vùng mới và sao chép toàn bộ $2^k$ phần tử cũ ($O(N)$). Nếu chỉ đánh giá trường hợp xấu nhất cho *một* thao tác đơn lẻ, ta sẽ kết luận sai rằng $N$ lần chèn tốn $O(N^2)$! Phân tích khấu hao chứng minh rằng tổng chi phí trên **mọi chuỗi $N$ thao tác bất kỳ** luôn bị chặn chặt bởi $O(N)$, tức trung bình bảo đảm mỗi lần chèn chỉ tốn $O(1)$.

### Lớp 2 — Ba Phương pháp Chứng minh (Aggregate, Accounting & Potential)

Xét bài toán **Dynamic Array** tăng gấp đôi dung lượng (từ $C$ lên $2C$) khi $size = C$, và **Binary Counter** $k$-bit tăng lên 1 sau mỗi lần gọi `increment()`.

#### 1. Phương pháp Cộng gộp (Aggregate Method)
Tính tổng chi phí thực tế $\sum_{i=1}^{N} c_i$ cho chuỗi $N$ thao tác rồi chia cho $N$:
- Với mảng động chèn $N$ phần tử từ rỗng ($C_0 = 1$): mỗi lần chèn tốn $1$ cho việc ghi phần tử mới, cộng với chi phí sao chép tại các mốc $2^0, 2^1, \dots, 2^{\lfloor \log_2(N-1) \rfloor}$:
$$\sum_{i=1}^{N} c_i \le N + \sum_{j=0}^{\lfloor \log_2 N \rfloor} 2^j < N + 2N = 3N \implies \hat{c}_i = \frac{3N}{N} = 3 = O(1)$$

#### 2. Phương pháp Kế toán (Accounting / Banker's Method)
Gán một mức "phí thu" (amortized cost) $\hat{c}_i$ cho mỗi thao tác. Phần dư $(\hat{c}_i - c_i)$ được nạp làm **tín dụng (credit)** gắn trực tiếp vào từng phần tử trong cấu trúc dữ liệu, với điều kiện bắt buộc: **tổng tín dụng không bao giờ âm** ($\sum \hat{c}_i \ge \sum c_i$).
- Với mảng động: mỗi lần `push_back` ta thu **3 đồng**: 1 đồng trả ngay cho việc ghi phần tử mới; **2 đồng** bỏ vào tài khoản tiết kiệm của phần tử mới (1 đồng cho bản thân nó và 1 đồng trả hộ cho 1 phần tử ở nửa mảng cũ trước đó chưa có tiền). Khi mảng đạt kích thước $2^k$ và cần mở rộng lên $2^{k+1}$, chính xác $2^{k-1}$ phần tử mới được thêm ở nửa sau đã mang theo $2 \times 2^{k-1} = 2^k$ đồng — vừa khít để trả chi phí sao chép toàn bộ $2^k$ phần tử!

#### 3. Phương pháp Thế năng (Potential Method — Tổng quát nhất)
Định nghĩa một hàm thế năng $\Phi(D_i) \ge 0$ đo mức độ "lộn xộn" hoặc "tích lũy nợ" của toàn cấu trúc dữ liệu ở trạng thái $D_i$ (với $\Phi(D_0) = 0$). Chi phí khấu hao của bước thứ $i$ là:
$$\hat{c}_i = c_i + \Phi(D_i) - \Phi(D_{i-1})$$
Vì $\sum_{i=1}^N \hat{c}_i = \sum_{i=1}^N c_i + \Phi(D_N) - \Phi(D_0) \ge \sum_{i=1}^N c_i$ (chuỗi rút gọn telescoping), bất kỳ hàm $\Phi$ hợp lệ nào chặn được $\hat{c}_i$ đều là chứng minh kín kẽ.

- **Ví dụ trên Dynamic Array (cả `push` lẫn `pop` co mảng):** Nếu ta tăng gấp đôi khi đầy ($n = C$) và thu nhỏ một nửa khi đầy dưới $1/4$ ($n = C/4$, giữ hệ số lấp đầy luôn $\ge 1/4$ để tránh dao động *thrashing* tại ranh giới $C/2$), ta đặt:
$$\Phi(D) = \begin{cases} 2n - C & \text{khi } n \ge C/2 \\ C/2 - n & \text{khi } n < C/2 \end{cases}$$
Kiểm tra: Ngay trước khi mở rộng ($n = C$), $\Phi = 2C - C = C$. Sau khi cấp phát mảng mới $C' = 2C$ và chèn thành $n' = C + 1$, thế năng rơi về $\Phi' = 2(C+1) - 2C = 2$. Chi phí thực $c = C + 1$, vậy $\hat{c} = (C + 1) + (2 - C) = 3 = O(1)$! Tương tự khi co mảng tại $n = C/4$, $\Phi = C/2 - C/4 = C/4$ đủ trả trọn vẹn chi phí sao chép $C/4$ phần tử về mảng mới $C' = C/2$ (nơi $\Phi' = 0$).

- **Ứng dụng trên Splay Tree (Splaying) & Union-Find:** Trong cây Splay Tree (Sleator & Tarjan), dù không lưu bất kỳ thông tin chiều cao hay màu sắc nào, ta đặt thế năng $\Phi(T) = \sum_{x \in T} \lfloor \log_2 \text{size}(x) \rfloor$. Nhờ bổ đề Access Lemma, phép xoay Zig-Zig và Zig-Zag đưa một nút ở độ sâu $d$ lên gốc làm giảm thế năng của các nút lệch cân bằng vừa đủ để chi phí khấu hao mỗi lần tìm/chèn/xóa là $O(\log N)$ trên mọi chuỗi truy vấn. Tương tự, phương pháp hàm thế năng bậc thang của Tarjan chứng minh Union-Find đạt $O(\alpha(N))$ ở Chương 6.

```cpp
// Mô phỏng hàm thế năng Dynamic Array (push + shrink ở ngưỡng 1/4)
#include <cassert>
#include <cstdint>
#include <iostream>

struct TrackedArray {
    int64_t size = 0;
    int64_t cap = 1;
    int64_t total_actual_cost = 0;

    int64_t potential() const {
        return (size >= cap / 2) ? (2 * size - cap) : (cap / 2 - size);
    }

    int64_t push_back() {
        int64_t phi_before = potential();
        int64_t actual = 1;
        if (size == cap) {
            actual += size; // Sao chép toàn bộ size phần tử sang vùng nhớ mới
            cap *= 2;
        }
        size += 1;
        total_actual_cost += actual;
        int64_t amortized = actual + (potential() - phi_before);
        assert(amortized <= 3); // Luôn bị chặn chặt <= 3!
        return amortized;
    }

    int64_t pop_back() {
        assert(size > 0);
        int64_t phi_before = potential();
        int64_t actual = 1;
        size -= 1;
        if (cap > 1 && size <= cap / 4) {
            actual += size; // Co mảng một nửa chỉ khi dưới 25% -> chống thrashing
            cap /= 2;
        }
        total_actual_cost += actual;
        int64_t amortized = actual + (potential() - phi_before);
        assert(amortized <= 2);
        return amortized;
    }
};
```

:::concept Bẫy "Co mảng tại 50%" (Capacity Thrashing)
Nếu một mảng động thu nhỏ dung lượng một nửa ngay khi `size < cap / 2`, một chuỗi thao tác xen kẽ `push, pop, push, pop...` ngay tại ranh giới $N = 2^k$ sẽ ép hệ thống cấp phát và sao chép toàn bộ $2^k$ phần tử ở **mỗi bước lẻ**, biến chi phí khấu hao từ $O(1)$ sụp xuống $\Theta(N)$! Đó là lý do các thư viện chuẩn không tự động co mảng khi `pop_back` (yêu cầu gọi tường minh `shrink_to_fit()` trong C++/Rust), hoặc nếu tự co (như một số bảng băm động) luôn phải đặt ngưỡng co $\le 25\%$ dung lượng.
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong hệ thống độ trễ thấp thời gian thực (real-time trading, game frame 16.6ms, audio DSP), chi phí $O(1)$ **khấu hao** vẫn có thể gây khựng đuôi (tail latency spike — p99.9) tại đúng khoảnh khắc mảng $10^7$ phần tử nhân đôi hoặc bảng băm thực hiện rehash toàn bộ. Do đó trong sản xuất năm 2026, kỹ sư dùng **Incremental Resizing** (chia nhỏ việc copy từng phần sang các lệnh chèn tiếp theo như Redis Dict hoặc chunked array / Segmented Vector như `std::deque` hoặc `colony`) để biến $O(1)$ khấu hao thành $O(1)$ **worst-case thực sự**.

---

## 3. Bố cục Dữ liệu Thân thiện Bộ nhớ đệm: AoS vs SoA & SBO

*(Lưu ý: Kiến thức nền phần cứng về dòng Cache 64 byte, ánh xạ Set-Associative, 4K Aliasing và giao thức đồng bộ MESIF/MOESI đã được giải phẫu chi tiết trong **Agner Assembly · Ch.05**; phần này tập trung trực tiếp vào thiết kế cấu trúc dữ liệu ở tầng ứng dụng).*

### Lớp 1 — Bài toán & Trực giác thực tế

Hãy tưởng tượng một engine vật lý hoặc dịch vụ tài chính lưu 1 triệu hạt (`Particle`) với các trường `(x, y, z, vx, vy, vz, mass, id, tag_string)` — tổng cộng 64 byte mỗi hạt. Trong vòng lặp tích phân tọa độ `x += vx * dt`, bạn chỉ thực sự cần hai số thực `x` và `vx` (8 hoặc 16 byte), nhưng nếu gom mọi trường vào chung một struct (**AoS — Array of Structures**), mỗi lần nạp một dòng Cache 64 byte từ RAM bạn chỉ dùng đúng 8 byte hữu ích và vứt bỏ 56 byte rác (`mass`, `id`, `tag`...)!

### Lớp 2 — Giải phẫu Bố cục Byte: AoS, SoA, AoSoA & Small Buffer Optimization

```text
1. AoS (Array of Structures) — 64B mỗi struct, chỉ dùng 16B trong vòng lặp vị trí:
[x0,y0,z0,vx0,vy0,vz0,m0,id0] [x1,y1,z1,vx1,vy1,vz1,m1,id1] ... -> Lãng phí 75% băng thông Cache!

2. SoA (Structure of Arrays) — Mỗi trường nằm trên một mảng liên tục riêng:
x[] : [x0, x1, x2, x3, ..., x15]   <-- 1 dòng Cache 64B chứa trọn 16 float liên tiếp!
vx[]: [vx0,vx1,vx2,vx3,...,vx15]   <-- Sẵn sàng nạp thẳng 1 lệnh AVX2/AVX-512 SIMD!

3. SBO / SSO (Small Buffer Optimization — 24 byte std::string / llvm::SmallVector):
+-----------------------+-----------------------+-----------------------+
| Mode Heap:  char* ptr | size_t len            | size_t cap (MSB=1)    |
+-----------------------+-----------------------+-----------------------+
| Mode Inline: char buf[23] inline trực tiếp trên Stack! | len<<1 (LSB=0) |
+-----------------------------------------------------------------------+
```

Phân tích lợi ích định lượng của từng kỹ thuật:

1. **AoS vs SoA vs AoSoA (Array of Structures of Arrays):**
   - **AoS** tốt khi bạn truy cập ngẫu nhiên *hầu hết mọi trường* của đúng 1 phần tử `particles[idx]` tại một thời điểm (vì cả bản ghi nằm gọn trong 1–2 Cache Line).
   - **SoA** vượt trội gấp **4–8×** khi xử lý hàng loạt (batch processing / ECS — Entity Component System) trên một tập con nhỏ thuộc tính, vì: (a) tăng mật độ dữ liệu hữu ích trong L1/L2 lên 100%, (b) cho phép nạp vector SIMD liên tiếp (`vmovups`) không cần lệnh gather đắt đỏ, và (c) Hardware Prefetcher chỉ cần theo dõi đúng 2–3 luồng địa chỉ tuyến tính.
   - **AoSoA** (gom từng khối 8 hoặc 16 phần tử dạng SoA rồi xếp các khối nối tiếp nhau, ví dụ `struct Block8 { float x[8], y[8], vx[8], vy[8]; }`) cân bằng hoàn hảo: giữ tính cục bộ khi tra một phần tử vừa giữ tính song song SIMD trong mỗi khối 8–16 làn.

2. **Small Buffer Optimization (SBO):** Trong nhiều hệ thống, 80–90% chuỗi văn bản hoặc vector cục bộ có độ dài rất ngắn ($\le 15$–$23$ ký tự hoặc $\le 4$–$8$ phần tử). Cấp phát một đối tượng nhỏ trên Heap tốn chi phí khóa allocator (`malloc`), tối thiểu 16–32 byte metadata của trình cấp phát, và tệ nhất là **1 lần Cache Miss** khi lần theo con trỏ tới vùng nhớ Heap xa lạ. Bằng cách tận dụng chính 24 byte vốn dành cho bộ ba `(ptr, size, capacity)` để nhúng trực tiếp mảng tĩnh khi kích thước nhỏ (như `std::string` SSO, `llvm::SmallVector<T, N>`, `rust::smallvec`), dữ liệu nhỏ nằm ngay trên Stack hoặc liền kề trong struct mẹ.

```cpp
// Minh họa SBO tối giản (Inline 4 phần tử uint32_t trong 24 byte, zero-heap-alloc)
#include <cstdint>
#include <cstring>
#include <cstdlib>

struct SmallVec4 {
    uint32_t size = 0;
    uint32_t cap = 4;
    union {
        uint32_t inline_buf[4]; // 16 bytes nằm tại chỗ khi cap == 4
        uint32_t* heap_ptr;     // 8 bytes con trỏ khi phải tràn lên Heap
    };

    SmallVec4() : size(0), cap(4) {}
    ~SmallVec4() { if (cap > 4) std::free(heap_ptr); }

    uint32_t* data() { return (cap == 4) ? inline_buf : heap_ptr; }

    void push_back(uint32_t v) {
        if (size == cap) {
            uint32_t new_cap = cap * 2;
            uint32_t* np = static_cast<uint32_t*>(std::malloc(new_cap * sizeof(uint32_t)));
            std::memcpy(np, data(), size * sizeof(uint32_t));
            if (cap > 4) std::free(heap_ptr);
            heap_ptr = np;
            cap = new_cap;
        }
        data()[size++] = v;
    }
};
```

### Lớp 3 — Đánh giá 2026 & Bẫy SBO

Cẩn trọng khi đưa `SmallVector` lớn vào cấu trúc chứa hàng triệu phần tử: nếu bạn dùng `SmallVector<uint64_t, 16>` (tốn 136 bytes mỗi phần tử) trong một `std::vector` mà thực tế chỉ chứa 1–2 phần tử, kích thước bản ghi phình to làm giảm số bản ghi vừa L1/L2 Cache, và khi mảng ngoài dịch chuyển hoặc copy sẽ phải copy cả phần đệm trống! Ngoài ra SBO phá vỡ tính ổn định con trỏ khi di chuyển (`move`): chuyển vị trí một `SmallVector` đang ở chế độ inline bắt buộc phải copy toàn bộ mảng nhỏ $O(N_{\text{inline}})$ thay vì hoán đổi con trỏ $O(1)$.

---

## 4. Mô hình Bộ nhớ Ngoài: Cache-Aware vs Cache-Oblivious & Hardware Prefetcher

### Lớp 1 — Bài toán & Trực giác thực tế

Một cấu trúc dữ liệu thường phải đi qua không chỉ 1 mà tới **4–5 tầng bộ nhớ** cùng lúc: thanh ghi CPU, L1d (32–64KB, line 64B), L2 (1MB), L3 (32MB), DRAM (trang 4KB/2MB) và ổ SSD NVMe (page 4KB–16KB). Nếu bạn viết cây B-Tree tinh chỉnh cứng kích thước nút $B = 4096$ byte cho SSD (gọi là **Cache-Aware**), nút đó vừa vặn đĩa nhưng lại quá lớn so với dòng Cache 64 byte của L1d! Liệu có cách bố trí cây tìm kiếm hoặc nhân ma trận sao cho **một bố cục duy nhất đạt tối ưu I/O đồng thời trên TẤT CẢ các tầng $B, M$ mà không cần biết giá trị của $B$ hay $M$?** Câu trả lời của Frigo, Leiserson, Prokop & Ramachandran (1999) là **Giải thuật Cache-Oblivious**.

### Lớp 2 — Giải phẫu Mô hình I/O $(M, B)$ & Bố cục van Emde Boas / Eytzinger

Trong mô hình Bộ nhớ Ngoài (**External Memory / I/O Model**), bộ nhớ nhanh có dung lượng $M$ được chia thành các khối kích thước $B$. Mỗi lần CPU cần một byte chưa có trong $M$, phần cứng truyền cả khối $B$ byte vào (tốn 1 I/O). Dưới giả định **Tall Cache** ($M = \Omega(B^2)$):
- Quét tuần tự mảng $N$ phần tử tốn $\text{scan}(N) = \Theta(N / B)$ I/O.
- Tìm kiếm cây nhị phân chuẩn bố trí ngẫu nhiên trên Heap tốn $\Theta(\log_2 N)$ I/O (vì mỗi nút cách xa nhau nằm ở một khối $B$ khác nhau!).
- Cây tìm kiếm phân nhánh $B$ (**B-Tree** — Cache-Aware) giảm xuống $\Theta(\log_B N)$ I/O.

Làm thế nào **Cache-Oblivious** cũng đạt đúng $\Theta(\log_B N)$ I/O mà không hề biết $B$ là 64 byte hay 4096 byte?

1. **Bố cục van Emde Boas (vEB Tree Layout) cho Cây Tìm kiếm Tĩnh:**
   Chia cây nhị phân đầy đủ chiều cao $h$ tại độ cao giữa $\lfloor h/2 \rfloor$ thành một **cây con đỉnh** (top subtree) kích thước $\approx \sqrt{N}$ và $\approx \sqrt{N}$ **cây con đáy** (bottom subtrees) mỗi cây kích thước $\approx \sqrt{N}$. Tiếp tục phân chia đệ quy tương tự cho từng cây con rồi trải phẳng vào một mảng liên tiếp: toàn bộ cây con đỉnh đặt trước, theo sau là từng cây con đáy liên tiếp nhau!
   - *Phép màu toán học:* Ở bất kỳ kích thước khối $B$ nào của phần cứng (dù $B=64$ bytes hay $B=4096$ bytes), khi quá trình đệ quy thu nhỏ cây con xuống tới kích thước $\le B$, toàn bộ cây con chiều cao $\Theta(\log B)$ đó **nằm gọn liên tiếp trong 1–2 khối kích thước $B$**. Đường đi từ gốc xuống lá dài $\log_2 N$ sẽ cắt qua $\frac{\log_2 N}{\frac{1}{2}\log_2 B} = 2 \log_B N$ cây con kích thước $\le B$, suy ra tổng số khối I/O nạp vào chỉ là **$O(\log_B N)$** — tối ưu tuyệt đối trên mọi tầng L1, L2, L3, TLB và SSD cùng một lúc!

2. **Bố cục Eytzinger (BFS Heap Order) & Hardware Prefetcher cho Binary Search:**
   Tìm kiếm nhị phân chuẩn trên mảng đã sắp xếp (`std::lower_bound`) truy cập chỉ số `mid = N/2`, rồi `N/4` hoặc `3N/4`... các phần tử nằm cách nhau hàng megabyte, gây **TLB miss** và **L2/L3 cache miss** ở những bước đầu tiên! Khi chuyển mảng đã sắp xếp sang bố cục **Eytzinger** (đánh số BFS gốc tại chỉ số `1`, con trái `2*k`, con phải `2*k + 1` — giống hệt Binary Heap), các tầng trên cùng (từ 1 đến 63 phần tử đầu) nằm **liền kề trong vài dòng Cache đầu tiên**, hầu như luôn nóng trong L1d! Kết hợp kỹ thuật không nhánh (branchless conditional move) và `__builtin_prefetch(&eytzinger[k * 16])` nạp trước 4 tầng con cháu tiếp theo, Eytzinger Binary Search trên mảng lớn đạt tốc độ nhanh hơn `std::lower_bound` từ **2× đến 4×**.

```text
MẢNG SẮP XẾP CHUẨN (Sorted Array):  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]
  -> Bước 1 đọc [7]=8, bước 2 đọc [3]=4 hoặc [11]=12 (nhảy xa khi N=10^7 -> Cache Miss!)

BỐ CỤC EYTZINGER (1-indexed BFS):   [_, 8, 4, 12, 2, 6, 10, 14, 1, 3, 5, 7, 9, 11, 13, 15]
  -> Tầng 0..3 (7 nút đầu) nằm gọn trong CÙNG 1 Cache Line 64 byte (16 phần tử 4B)!
  -> Khi duyệt nút k, con cháu ở độ sâu +4 nằm liên tiếp tại 16*k .. 16*k+15 -> Prefetch 1 phát!

BỐ CỤC VAN EMDE BOAS (vEB tĩnh cho N=15, h=4 -> cắt đôi tại h=2):
  Top subtree (gốc 8, con 4, 12):      [8, 4, 12]
  Bottom 1..4 (mỗi cụm 3 nút liên tiếp): [2, 1, 3] [6, 5, 7] [10, 9, 11] [14, 13, 15]
  -> Mảng phẳng: [8, 4, 12, 2, 1, 3, 6, 5, 7, 10, 9, 11, 14, 13, 15]
```

Dưới đây là cài đặt hoàn chỉnh của Eytzinger Binary Search không nhánh bằng C++20:

```cpp
// eytzinger_search.cpp — g++ -O3 -std=c++20 eytzinger_search.cpp -o eytzinger
#include <algorithm>
#include <cstdint>
#include <iostream>
#include <vector>

// Chuyển mảng sorted (0-indexed) sang Eytzinger (1-indexed) bằng duyệt In-Order
void build_eytzinger(const std::vector<int>& sorted, std::vector<int>& eyt,
                     size_t k, size_t& src_idx) {
    if (k < eyt.size()) {
        build_eytzinger(sorted, eyt, 2 * k, src_idx);
        eyt[k] = sorted[src_idx++];
        build_eytzinger(sorted, eyt, 2 * k + 1, src_idx);
    }
}

// Trả về vị trí phần tử >= x (tương đương lower_bound) hoàn toàn KHÔNG NHÁNH RẼ!
int eytzinger_lower_bound(const std::vector<int>& eyt, int x) {
    size_t k = 1;
    const size_t n = eyt.size();
    while (k < n) {
        // Nạp trước dòng cache chứa cả cụm con cháu 4 tầng tiếp theo (16*k)
        __builtin_prefetch(&eyt[0] + k * 16);
        // Biến điều kiện thành 0 hoặc 1 (trình biên dịch sinh SETG/CMOV không rẽ nhánh)
        k = 2 * k + (eyt[k] < x);
    }
    // Kỹ thuật bit loại bỏ toàn bộ các lần rẽ phải cuối cùng (trailing 1s -> bit trick)
    // Đưa k về lại nút tổ tiên chứa phần tử >= x đầu tiên
    k >>= __builtin_ffsll(~k);
    return (k == 0) ? -1 : eyt[k];
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong thực tế kỹ nghệ thuật toán năm 2026:
- **Cache-Oblivious** (như vEB layout hay Z-order / Morton curve cho ma trận 2D) cực mạnh với dữ liệu tĩnh hoặc chỉ-đọc lớn hơn RAM/L3 (như đồ họa, bản đồ địa lý, chỉ mục đọc nhiều). Tuy nhiên với cấu trúc biến động (chèn/xóa liên tục), việc giữ bố cục vEB tĩnh tốn chi phí tái cân bằng phức tạp (packed memory array); do đó **Cache-Aware B+ Tree** (căn đúng kích thước nút theo tham số thực nghiệm như 256B–4KB) vẫn là lựa chọn thực dụng số 1 cho cơ sở dữ liệu và map có thứ tự trên RAM.
- **Hardware Prefetcher** trên CPU Intel/AMD/Apple Silicon rất giỏi nhận diện các chuỗi địa chỉ cộng/trừ một hằng số cố định (*stride prefetcher*), nhưng hoàn toàn bất lực với con trỏ lồng nhau hoặc vượt qua ranh giới trang bộ nhớ ảo 4KB (*page boundary*). Chính vì vậy, ở các chương sau chúng ta sẽ ưu tiên tuyệt đối **mảng phẳng chỉ số nguyên (index-based flat arrays)** thay cho con trỏ rời rạc.

:::modern2026 Phân tích Độ phức tạp Thực chiến năm 2026 | status=evolved
Giáo trình cổ điển đánh giá mọi thuật toán qua một trục duy nhất (số phép so sánh/gán trên mô hình RAM $O(1)$). Thực tế sản xuất 2026 đánh giá đồng thời trên **ba trục**:
1. **Work ($W$):** Tổng độ phức tạp thuật toán chuẩn ($O(N \log N)$, $O(\alpha(N))$...).
2. **Memory / I/O Transfers ($Q$):** Số dòng Cache 64B và số TLB pages chạm tới ($O(N/B)$, $O(\log_B N)$), ưu tiên truy cập tuần tự hoặc mảng phẳng (Eytzinger, CSR, SwissTable).
3. **Predictability & Vectorizability:** Tỷ lệ đoán sai nhánh (branch misprediction) và khả năng chạy đồng thời trên các làn SIMD (AVX2 / AVX-512 / NEON / SVE2).
:::
