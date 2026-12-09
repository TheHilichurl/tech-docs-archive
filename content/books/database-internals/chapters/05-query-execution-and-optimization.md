# Chương 5: Thực thi Truy vấn, External Sort, Join & Động cơ Vector hóa

Một khi bộ máy lưu trữ đã biết cách cất giữ trang dữ liệu trên đĩa (Chương 1), đánh chỉ mục bằng B+ Tree hoặc LSM-Tree (Chương 2–3) và giữ trang nóng trong Buffer Pool (Chương 4), câu hỏi tiếp theo là: **Hệ thống thực thi các toán tử đại số quan hệ (`FILTER`, `PROJECT`, `SORT`, `AGGREGATE`, `JOIN`) lên hàng trăm triệu bản ghi như thế nào — đặc biệt khi dữ liệu cần xử lý lớn gấp 100 lần lượng RAM cấp phát cho câu truy vấn?**

Chương này nối tiếp phần giới thiệu Cost-Based Optimizer (`Selinger` vs `Cascades` trong *SQL Chuẩn Hiện đại Chương 4*) để đi thẳng vào giải phẫu thuật toán tầng vật lý bên dưới **Execution Engine**: từ **External Merge Sort** xử lý tràn RAM, cuộc đối đầu giữa **Block Nested Loop**, **Grace Hash Join** và **Sort-Merge Join**, cho đến cuộc cách mạng kiến trúc từ **Volcano Iterator Model** cổ điển sang **Vectorized Execution (SIMD)** và **Data-Centric JIT Codegen** năm 2026.

## 1. Từ Đại số Quan hệ đến Kế hoạch Vật lý & Thuật toán External Merge Sort

### Lớp 1 — Bài toán & Trực giác thực tế

Khi bạn chạy câu lệnh `SELECT * FROM transactions ORDER BY amount DESC`, bộ nhớ làm việc riêng cấp cho truy vấn đó (`work_mem` trong PostgreSQL hoặc `sort_buffer_size` trong MySQL) thường chỉ được giới hạn vài chục megabyte (ví dụ 64 MB) để máy chủ đủ RAM phục vụ hàng trăm kết nối song song. Nhưng bảng `transactions` nặng **120 GB** — không thể nhét vừa vào 64 MB để gọi `std::sort()` hay `qsort()` trên RAM!

Mọi thuật toán sắp xếp nội bộ (Quicksort, Heapsort, Timsort) đều sụp đổ nếu dữ liệu không nằm gọn trong RAM vì việc nhảy ngẫu nhiên qua lại trên đĩa sẽ làm hệ thống chậm đi hàng triệu lần. Cơ sở dữ liệu buộc phải dùng thuật toán nhận biết phân cấp bộ nhớ đệm đĩa: **External Merge Sort (Sắp xếp Trộn Ngoài)**.

### Lớp 2 — Giải phẫu Cơ chế: $K$-Way External Merge Sort trên $B$ Trang Đệm

Giả sử tập dữ liệu đầu vào gồm $N$ trang đĩa, và bộ máy thực thi được cấp đúng $B$ khung đệm (Buffer Pages) trong RAM cho phép sắp xếp. Thuật toán **$K$-way External Merge Sort** gồm hai pha (với $K = B - 1$):

```text
Đầu vào: N = 1,000 trang trên đĩa | RAM khả dụng: B = 5 trang đệm (1 Input/Run -> K = 4-way)

PASS 0 (Tạo các đường chạy đã sắp xếp - Sorted Runs):
  Nạp từng cụm B=5 trang vào RAM -> sắp xếp trong RAM (vqsort/Quicksort) -> xả ra đĩa!
  Kết quả Pass 0: tạo thành ceil(1000 / 5) = 200 Runs, mỗi Run dài 5 trang.
  Chi phí I/O Pass 0: Đọc N trang + Ghi N trang = 2N = 2,000 page I/Os.

PASS 1 (Trộn K = B - 1 = 4 Runs một lượt):
  RAM dùng 4 trang làm đầu vào (1 trang cho mỗi Run 0..3) + 1 trang làm bộ đệm xuất!
  [Run 0 (1 pg)] \
  [Run 1 (1 pg)] --+--> [Min-Heap 4 phần tử trên RAM] --> [Output Page (1 pg)] --> Đĩa
  [Run 2 (1 pg)] --/     (Khi trang Output đầy -> xả tuần tự ra đĩa;
  [Run 3 (1 pg)] /        khi 1 Input Page cạn -> đọc trang kế tiếp của Run đó!)
  Kết quả Pass 1: từ 200 Runs (5 pg) -> gộp thành ceil(200 / 4) = 50 Runs (mỗi Run 20 pg).

PASS 2 -> PASS 3 -> PASS 4:
  50 Runs (20 pg) --(4-way)--> 13 Runs (80 pg) --(4-way)--> 4 Runs --> 1 Run (1,000 pg)!
```

Tổng số lượt duyệt (**Passes**) và tổng số trang đọc/ghi I/O cho toàn bộ thuật toán là công thức chính xác:

$$\text{Tổng số Passes} = 1 + \left\lceil \log_{B-1} \left\lceil \frac{N}{B} \right\rceil \right\rceil$$

$$\text{Tổng chi phí I/O} = 2N \times \left(1 + \left\lceil \log_{B-1} \left\lceil \frac{N}{B} \right\rceil \right\rceil\right)$$

Con số logarit cơ số $(B-1)$ này cực kỳ uy lực: nếu `work_mem` cấp cho truy vấn chỉ tăng lên **64 MB** với trang 16 KB, ta có $B = 4,096$ khung đệm! Với $N = 6,250,000$ trang (**100 GB dữ liệu**):
- Pass 0 tạo $\lceil 6,250,000 / 4096 \rceil = 1,526$ Runs.
- Chỉ cần **ĐÚNG 1 lượt Pass 1** trộn $1,526$-way (nhỏ hơn $B - 1 = 4,095$) là hợp nhất trọn vẹn 100 GB dữ liệu! Tổng chi phí I/O chỉ đúng **2 lượt ($4N$)** dù dữ liệu lớn gấp **1.560 lần RAM**!

**Mẹo tối ưu hóa "Replacement Selection" (Tạo Run dài gấp đôi $2B$):** Thay vì đợi nạp đầy $B$ trang rồi mới gọi Quicksort, ta có thể dùng hai Min-Heap trên RAM (hoặc một cây đấu loại Winner Tree) để vừa đọc dữ liệu đầu vào vừa đẩy bản ghi nhỏ nhất lớn hơn bản ghi vừa xuất ra trang Output. Nếu dữ liệu đầu vào hoàn toàn ngẫu nhiên, kỹ thuật Replacement Selection (Knuth "Snowplow") tạo ra các Sorted Run trung bình dài tới **$2B$ trang** (gấp đôi RAM khả dụng!), giúp giảm một nửa số Run ngay từ Pass 0.

Đoạn mã Python sau cài đặt đầy đủ **External $K$-Way Merge Sort** chạy với số khung đệm $B$ giới hạn và kiểm chứng chính xác số lượt trộn cũng như số lần đọc/ghi khối dữ liệu thực tế:

```python
# external_merge_sort.py — python3 external_merge_sort.py
import heapq
import math
import random


def external_kway_sort(pages: list[list[int]], B: int) -> tuple[list[list[int]], dict]:
    assert B >= 3, "Cần tối thiểu B >= 3 buffer pages (2 input + 1 output)"
    page_size = len(pages[0])
    N = len(pages)
    io_reads = 0
    io_writes = 0

    # PASS 0: Đọc từng cụm B trang -> sort trong RAM -> ghi thành các Sorted Runs
    runs: list[list[list[int]]] = []
    for i in range(0, N, B):
        chunk_pages = pages[i:i + B]
        io_reads += len(chunk_pages)
        flat = sorted(x for pg in chunk_pages for x in pg)
        # Chia lại thành các trang kích thước page_size
        run = [flat[j:j + page_size] for j in range(0, len(flat), page_size)]
        io_writes += len(run)
        runs.append(run)

    passes = 1
    k_way = B - 1

    # PASS 1..P: Trộn tối đa (B - 1) Runs mỗi nhóm bằng Min-Heap
    while len(runs) > 1:
        passes += 1
        next_runs = []
        for g in range(0, len(runs), k_way):
            group = runs[g:g + k_way]
            # Con trỏ đọc: mỗi Run nạp trước đúng 1 trang vào RAM
            buf_pages = []
            heap = []
            for r_idx, run in enumerate(group):
                io_reads += 1
                buf_pages.append((run, 0, 0))  # (run_ref, page_idx, elem_idx)
                heapq.heappush(heap, (run[0][0], r_idx))

            out_run = []
            out_buf = []  # 1 Output Buffer Page
            while heap:
                val, r_idx = heapq.heappop(heap)
                out_buf.append(val)
                if len(out_buf) == page_size:
                    out_run.append(out_buf)
                    io_writes += 1
                    out_buf = []

                run_ref, p_idx, e_idx = buf_pages[r_idx]
                e_idx += 1
                if e_idx >= len(run_ref[p_idx]):
                    p_idx += 1
                    e_idx = 0
                    if p_idx < len(run_ref):
                        io_reads += 1
                buf_pages[r_idx] = (run_ref, p_idx, e_idx)
                if p_idx < len(run_ref):
                    heapq.heappush(heap, (run_ref[p_idx][e_idx], r_idx))

            if out_buf:
                out_run.append(out_buf)
                io_writes += 1
            next_runs.append(out_run)
        runs = next_runs

    theo_passes = 1 + math.ceil(math.log(math.ceil(N / B), k_way)) if N > B else 1
    return runs[0], {
        "N_pages": N, "B_buffers": B, "passes_actual": passes,
        "passes_theory": theo_passes, "io_reads": io_reads,
        "io_writes": io_writes, "total_io": io_reads + io_writes,
        "theory_io": 2 * N * theo_passes
    }


if __name__ == "__main__":
    rng = random.Random(7)
    # 50 trang đĩa, mỗi trang 16 số nguyên, nhưng chỉ cho phép dùng B = 4 khung đệm RAM!
    disk_pages = [[rng.randint(1, 9999) for _ in range(16)] for _ in range(50)]
    sorted_pages, stats = external_kway_sort(disk_pages, B=4)
    flat_out = [x for pg in sorted_pages for x in pg]
    assert flat_out == sorted(x for pg in disk_pages for x in pg)
    print("External Sort Verified! Stats:", stats)
```

### Lớp 3 — Đánh giá 2026 & Trade-offs: Double Buffering I/O & Prefix Key Normalization

Trong các hệ thống thực tế năm 2026, chi phí CPU khi thực hiện phép so sánh chuỗi dài hoặc đa cột (`ORDER BY country, city, created_at`) bên trong Min-Heap có thể trở thành nút cổ chai lớn hơn cả SSD NVMe! Để giải quyết, các engine tối ưu (như DuckDB và PostgreSQL Sort Support) áp dụng hai kỹ thuật:
1. **Abbreviated Keys (Khóa Rút gọn 8-byte / Normalized Key Prefix):** Trước khi sắp xếp chuỗi dài, engine nén 8 byte đầu tiên của khóa (hoặc các cột đầu) thành một số nguyên `uint64_t` có thứ tự nguyên bản theo bảng byte (**Big-Endian binary representation**) để so sánh bằng đúng 1 lệnh CPU duy nhất, chỉ truy cập vào chuỗi gốc trên Heap khi 8 byte đầu trùng nhau!
2. **Asynchronous Double Buffering (Prefetching Runs):** Dành một phần khung đệm để đọc trước trang kế tiếp của các Runs nóng qua `io_uring` trong lúc CPU đang bận trộn trên Min-Heap, giấu trọn độ trễ đọc NVMe phía sau thời gian tính toán CPU.

## 2. Thuật toán Join Vật lý: Block Nested Loop, Grace Hash Join & Sort-Merge Join

### Lớp 1 — Bài toán & Trực giác thực tế

Phép nối bảng ($R \bowtie S$) là toán tử đắt đỏ nhất trong mọi truy vấn SQL. Khi bảng `orders` ($R$, 50 triệu dòng) nối với `customers` ($S$, 10 triệu dòng), ta không bao giờ ghép từng cặp $50{,}000{,}000 \times 10{,}000{,}000 = 5 \times 10^{14}$ lần kiểm tra. Thay vào đó, bộ tối ưu chọn một trong ba thuật toán nối vật lý tùy theo kích thước bảng, RAM khả dụng $B$, sự tồn tại của chỉ mục và điều kiện nối (`=` hay `<`, `>`).

### Lớp 2 — Giải phẫu Cơ chế: Chi phí I/O & Xử lý Tràn RAM của Ba Thuật toán Join

Giả sử bảng ngoài $R$ chiếm $M$ trang đĩa, bảng trong $S$ chiếm $N$ trang đĩa ($M \le N$), và bộ nhớ đệm khả dụng là $B$ trang:

#### 1. Block Nested Loop Join (BNLJ) & Index Nested Loop Join (INLJ)
- **Block Nested Loop Join:** Thay vì đọc đi đọc lại toàn bộ bảng $S$ cho *mỗi một dòng* của $R$ (tốn $|R| \times N$ lần đọc trang — thảm họa!), BNLJ nạp vào RAM một **khối lớn gồm $(B - 2)$ trang của bảng $R$** cùng lúc, rồi chỉ quét qua toàn bộ $N$ trang của bảng $S$ một lần để khớp với cả khối $(B-2)$ trang của $R$ (dùng 1 trang cho Input $S$ và 1 trang cho Output). Chi phí giảm hàng trăm lần xuống còn:

$$\text{Cost}_{\text{BNLJ}} = M + \left\lceil \frac{M}{B - 2} \right\rceil \times N$$

Nếu bảng nhỏ hơn nằm vừa trọn trong $(B-2)$ trang RAM, BNLJ đọc đúng $M + N$ trang một lượt duy nhất! Trong thực tế, BNLJ còn dựng nhanh một bảng băm cho khối $(B-2)$ trang đó (gọi là **Block Hash / In-Memory Hash Join**) nếu điều kiện là phép bằng `=`. BNLJ cực kỳ quan trọng vì nó hỗ trợ **mọi phép nối phi đẳng thức** (`<`, `BETWEEN`, `ST_Intersects` không gian) nơi Hash Join bó tay.
- **Index Nested Loop Join:** Khi bảng ngoài $R$ rất nhỏ sau lọc (ví dụ 200 dòng) và bảng trong $S$ đã có sẵn **chỉ mục B+ Tree** trên khóa nối, với mỗi dòng của $R$, chỉ cần tra cứu B+ Tree của $S$ mất $O(\log_F N) \approx 3-4$ bước là xong mà không cần đọc cả bảng $S$.

#### 2. Grace Hash Join (Khi Bảng Xây dựng Tràn khỏi RAM)
Hash Join cơ bản (In-Memory) cực nhanh $O(M + N)$: dựng bảng băm trên bảng nhỏ $R$ (*Build Phase*), rồi quét bảng lớn $S$ tra cứu (*Probe Phase*). Nhưng nếu $R$ nặng **20 GB** mà `work_mem` chỉ có **512 MB** thì sao? Giải pháp chuẩn mực là **Grace Hash Join** (chia thành hai pha trên đĩa bằng hai hàm băm độc lập $h_1, h_2$):

```text
GRACE HASH JOIN (Dữ liệu M, N > RAM B):

[PHA 1: PARTITION (Băm h1 phân hoạch cả R và S ra B-1 phân vùng đĩa)]
  Đọc tuần tự R -> băm h1(key) % (B-1) -> Ghi vào B-1 tệp đĩa: R_0, R_1, ..., R_{B-2}
  Đọc tuần tự S -> băm h1(key) % (B-1) -> Ghi vào B-1 tệp đĩa: S_0, S_1, ..., S_{B-2}
  * Tính chất bất biến: Mọi cặp (r, s) có r.key == s.key CHẮC CHẮN rơi vào CÙNG chỉ số i!

[PHA 2: BUILD & PROBE TỪNG CẶP PHÂN VÙNG (R_i, S_i)]
  Lặp i = 0 .. B-2:
    1. Nạp toàn bộ R_i vào RAM (nếu vẫn tràn do Hash Skew -> đệ quy chia nhỏ R_i, S_i bằng h1'!)
    2. Dựng In-Memory Hash Table bằng hàm băm thứ hai h2(key)
    3. Quét tuần tự từng trang S_i -> tra cứu h2(key) -> xuất cặp khớp!

Tổng chi phí I/O (khi không bị Skew):
  Đọc R, S ở Pha 1 (M + N) + Ghi phân vùng (M + N) + Đọc lại ở Pha 2 (M + N) = 3 * (M + N)
```

*(Biến thể tối ưu **Hybrid Hash Join** giữ lại luôn phân vùng `R_0` ngay trong RAM từ Pha 1 nếu còn dư bộ nhớ, tránh ghi và đọc lại phân vùng `0` xuống đĩa tạm).*

#### 3. Sort-Merge Join (SMJ)
Sắp xếp cả $R$ và $S$ theo khóa nối bằng **External Merge Sort**, sau đó mở hai con trỏ đọc song song từ đầu đến cuối để khớp nối chỉ trong **1 lượt tuyến tính $O(M + N)$**.
- **Lưu ý bẫy khóa trùng lặp (Duplicate Keys):** Nếu cả $R$ và $S$ đều có nhiều dòng cùng mang một khóa `k = 42` (quan hệ nhiều-nhiều), con trỏ trên $S$ phải nhớ vị trí bắt đầu của nhóm `k = 42` để **lùi lại (rewind)** đối với mỗi dòng `k = 42` tiếp theo bên $R$! Trong trường hợp xấu nhất khi toàn bộ bảng có đúng 1 khóa duy nhất, SMJ suy biến thành tích Đề-các $O(|R| \cdot |S|)$.
- **Khi nào Sort-Merge Join đánh bại Grace Hash Join?** (1) Khi dữ liệu đầu vào **đã được sắp xếp sẵn** (nhờ quét B+ Tree Clustered Index hoặc đã có `Sort` phía dưới); (2) khi truy vấn yêu cầu `ORDER BY` hoặc `GROUP BY` theo đúng khóa nối ở bước sau (tận dụng thứ tự đầu ra miễn phí!); và (3) khi dữ liệu bị **lệch khóa nặng (Data Skew)** khiến Grace Hash Join phải đệ quy tràn đĩa liên tục trong khi External Sort luôn cho chi phí ổn định tuyệt đối.

```text
+-----------------------+---------------------------+-------------------------------+
| Tiêu chí              | Grace Hash Join           | Sort-Merge Join               |
+-----------------------+---------------------------+-------------------------------+
| Điều kiện áp dụng     | Chỉ phép bằng (=)         | Phép bằng (=) (hoặc khoảng)   |
| Chi phí I/O tiêu chuẩn| ~3*(M + N) (hoặc ít hơn   | 2*M*log + 2*N*log + (M + N)   |
|                       | với Hybrid Hash Join)     | (chỉ M + N nếu đã sắp sẵn!)   |
| Nhạy cảm Data Skew    | RẤT CAO (1 khóa chiếm 90% | KHÔNG BỊ ẢNH HƯỞNG khi sort  |
|                       | tràn phân vùng R_i!)      | (chỉ chậm khi cả 2 bên trùng) |
| Thứ tự đầu ra         | Không có thứ tự           | ĐÃ SẮP XẾP SẴN theo khóa nối! |
+-----------------------+---------------------------+-------------------------------+
```

### Lớp 3 — Đánh giá 2026 & Trade-offs: Partitioned Radix Hash Join & SIMD Bloom Pushdown

Trong các hệ thống phân tích hiện đại trên máy chủ nhiều RAM năm 2026 (DuckDB, ClickHouse, Velox, Polars), hai tối ưu biến đổi hoàn toàn hiệu năng Join:
1. **Hash Join Pushdown với Runtime Bloom/Min-Max Filter (Dynamic Filtering):** Trong lúc chạy Pha Build bảng băm từ bảng nhỏ $R$, động cơ đồng thời dựng luôn một **Bloom Filter** (và khoảng `min/max`) siêu nhỏ nằm gọn trong L2/L3 CPU Cache, rồi **đẩy ngược xuống toán tử `Scan(S)` ở tầng dưới**! Khi quét bảng lớn $S$ (1 tỷ dòng), 90%–98% số dòng không có cơ hội khớp bị loại bỏ ngay từ lúc đọc cột trên đĩa (hoặc ngay tại Row Group Parquet) trước khi kịp đi qua đường ống Hash Join!
2. **Parallel Radix Hash Join (Partitioned cho CPU Cache):** Ngay cả khi bảng $R$ nằm vừa trọn RAM, một bảng băm khổng lồ 8 GB vẫn bị **L3/TLB Cache Miss** trên mọi lần tra cứu ngẫu nhiên. Động cơ đa nhân hiện đại dùng thuật toán **Radix Partitioning** (chia nhỏ dữ liệu theo $k$ bit băm thấp thành các phân vùng nhỏ vừa khít **L2 Cache 512 KB – 1 MB** của từng nhân CPU), giúp toàn bộ pha Build và Probe diễn ra ở tốc độ L2 Cache!

## 3. Mô hình Thực thi: Volcano Iterator vs Materialization vs Vectorized SIMD vs JIT

### Lớp 1 — Bài toán & Trực giác thực tế

Bạn đã có cây kế hoạch vật lý gồm `Scan -> Filter -> HashJoin -> Aggregate`. Câu hỏi cuối cùng quyết định tốc độ CPU của hệ quản trị cơ sở dữ liệu là: **Các toán tử trong cây này truyền dữ liệu cho nhau theo đơn vị gì và bằng cơ chế điều phối nào?** Sự khác biệt giữa việc truyền **1 dòng/lần** qua hàm ảo và truyền **1.024 giá trị cùng cột/lần** qua thanh ghi vector tạo ra khoảng cách tốc độ từ **10× đến 100×** trên cùng một CPU!

### Lớp 2 — Giải phẫu Cơ chế: Bốn Kiến trúc Thực thi Truy vấn

```text
[1] VOLCANO / PULL-BASED ITERATOR (Tuple-at-a-Time — PostgreSQL, MySQL, SQLite)
      Aggregate.Next() --gọi ảo--> Filter.Next() --gọi ảo--> Scan.Next()
      Trả về đúng 1 Tuple mỗi lượt gọi.
      - Ưu: RAM trung gian ~0 (streaming), dễ viết từng toán tử độc lập.
      - Nhược: 100 triệu dòng = 300 triệu lời gọi hàm ảo (vtable jump),
               vỡ L1i Cache, ngăn chặn SIMD & làm mù Branch Predictor!

[2] MATERIALIZATION MODEL (Operator-at-a-Time — MonetDB bản đầu)
      Mỗi toán tử chạy xong 100% toàn bộ đầu vào, ghi hết mảng kết quả xuống RAM
      rồi mới chuyển sang toán tử cha.
      - Nhược: Tràn RAM ngay lập tức nếu kết quả trung gian lớn!

[3] VECTORIZED EXECUTION (Columnar Batch Pull — DuckDB, ClickHouse, Velox, DataFusion)
      Mỗi lời gọi Next() trả về 1 DataChunk (~1024 - 2048 giá trị/cột) + SelectionVector!
      [Col A: int64[1024]] [Col B: double[1024]] [sel_vec: [0, 3, 7, ...]]
      - Toàn bộ DataChunk (~8KB-16KB/cột) NẰM GỌN TRONG L1/L2 CPU CACHE!
      - Vòng lặp xử lý đơn giản không chứa nhánh rẽ -> Auto-vectorize bằng AVX2/AVX-512!

[4] DATA-CENTRIC PUSH-BASED JIT CODEGEN (HyPer / Umbra / PostgreSQL LLVM Expr)
      Đảo ngược hướng điều khiển (Producer PUSH sang Consumer) và dùng LLVM/asm
      biên dịch toàn bộ một nhánh Pipeline (Scan -> Filter -> Project -> HashProbe)
      thành MỘT vòng lặp C/Machine-Code duy nhất giữ Tuple nằm chết trong THANH GHI CPU!
```

:::concept Tại sao Vectorized Execution (DataChunk 1024 + SelectionVector) Thắng Tuyệt đối?
Trong mô hình **Vectorized Execution** (khởi nguồn từ MonetDB/X100 – Vectorwise và hoàn thiện bởi DuckDB/Velox):
1. **Khấu hao Chi phí Điều phối $1024\times$:** Lời gọi hàm ảo `Next()` vẫn tồn tại (giữ kiến trúc mô-đun sạch sẽ và streaming RAM nhỏ), nhưng chi phí một lần gọi hàm ảo được chia đều cho **1.024–2.048 phần tử** thay vì 1 phần tử — hạ chi phí điều phối xuống dưới 0.1%!
2. **Kích thước Vector vừa khít L1/L2 Cache:** Với `VECTOR_SIZE = 1024` hoặc `2048`, một mảng `int64[2048]` chỉ chiếm **16 KB** — nằm lọt thỏm trong L1 Data Cache (32–64 KB) hoặc L2 Cache của từng nhân CPU! Mọi toán tử liên hoàn (`Filter -> Add -> Agg`) đều thao tác trực tiếp trên mảng nằm nóng trong L1 Cache mà không bao giờ tràn ra DRAM chậm chạp như Materialization.
3. **Late Materialization & `SelectionVector` (Không Sao chép Dữ liệu):** Khi toán tử `Filter (price > 500)` lọc một DataChunk 1.024 dòng và chỉ có 120 dòng thỏa mãn, engine **không sao chép 120 dòng đó sang vùng nhớ mới**! Nó chỉ ghi chỉ số `[2, 5, 19, ...]` vào một mảng nhỏ **`SelectionVector` dài 120 phần tử** và đính kèm theo DataChunk. Các toán tử phía sau chỉ lặp trên danh sách chỉ số trong `SelectionVector` và xử lý bằng vòng lặp chặt không nhánh, giúp CPU kích hoạt lệnh vector **SIMD (AVX2 / AVX-512 / ARM NEON)** tính toán đồng thời 4–16 phần tử mỗi chu kỳ xung nhịp!
:::

Đoạn mã Python (hoặc C/NumPy) sau đo lường trực tiếp sự khác biệt về chi phí điều phối (dispatch overhead) khi xử lý 2.000.000 bản ghi theo phong cách **Volcano Iterator (Tuple-at-a-time)** so với **Vectorized Batch (`DataChunk = 1024`)**:

```python
# exec_volcano_vs_vectorized.py — python3 exec_volcano_vs_vectorized.py
import time


# 1. VOLCANO ITERATOR MODEL (Pull 1 tuple / lần qua Open-Next-Close)
class VolcanoScan:
    def __init__(self, rows):
        self.rows = rows
        self.idx = 0

    def next(self):
        if self.idx >= len(self.rows):
            return None
        r = self.rows[self.idx]
        self.idx += 1
        return r


class VolcanoFilter:
    def __init__(self, child, min_val):
        self.child = child
        self.min_val = min_val

    def next(self):
        while (r := self.child.next()) is not None:
            if r[0] > self.min_val:
                return r
        return None


class VolcanoAggSum:
    def __init__(self, child):
        self.child = child

    def run(self):
        total = 0
        while (r := self.child.next()) is not None:
            total += r[1] * 2
        return total


# 2. VECTORIZED BATCH MODEL (Pull 1 DataChunk cột = 1024 giá trị / lần)
class VectorScan:
    def __init__(self, col_a, col_b, batch_size=1024):
        self.col_a = col_a
        self.col_b = col_b
        self.batch_size = batch_size
        self.pos = 0

    def next_chunk(self):
        if self.pos >= len(self.col_a):
            return None
        end = min(len(self.col_a), self.pos + self.batch_size)
        chunk = (self.col_a[self.pos:end], self.col_b[self.pos:end])
        self.pos = end
        return chunk


class VectorFilterAgg:
    def __init__(self, child, min_val):
        self.child = child
        self.min_val = min_val

    def run(self):
        total = 0
        mv = self.min_val
        while (chunk := self.child.next_chunk()) is not None:
            ca, cb = chunk
            # Mô phỏng vòng lặp chặt cấp batch (trong C/C++ biên dịch thành AVX2/AVX-512)
            sel = [i for i, v in enumerate(ca) if v > mv]
            for i in sel:
                total += cb[i] * 2
        return total


if __name__ == "__main__":
    N = 1_000_000
    rows = [(i % 100, i % 50) for i in range(N)]
    col_a = [r[0] for r in rows]
    col_b = [r[1] for r in rows]

    t0 = time.perf_counter()
    s1 = VolcanoAggSum(VolcanoFilter(VolcanoScan(rows), 40)).run()
    dt1 = (time.perf_counter() - t0) * 1000

    t1 = time.perf_counter()
    s2 = VectorFilterAgg(VectorScan(col_a, col_b, 1024), 40).run()
    dt2 = (time.perf_counter() - t1) * 1000

    assert s1 == s2
    print(f"Volcano (1 tuple/call):      {dt1:7.2f} ms (sum={s1})")
    print(f"Vectorized (1024/chunk):     {dt2:7.2f} ms (sum={s2}) -> Nhanh hơn {dt1/dt2:.1f}x ngay cả trong Python!")
```

*(Trong C/C++/Rust khi `VectorFilterAgg` biên dịch thành lệnh AVX2 hoặc trên mảng Arrow/DuckDB phẳng, chênh lệch này vọt lên **20× – 80×** nhờ xóa bỏ hoàn toàn hàm ảo, con trỏ đuổi và tận dụng làn vector SIMD!)*

### Lớp 3 — Đánh giá 2026 & Trade-offs: Vectorized vs Data-Centric JIT ("Flying Start" trong Umbra)

:::modern2026 Vectorized SIMD (DuckDB/Velox) vs Adaptive JIT ("Flying Start" — Umbra) | status=evolved
Cuộc đối đầu giữa **Vectorized Execution** và **Data-Centric JIT Codegen** đã định hình chuẩn mực mới của động cơ phân tích năm 2026:
- **Điểm yếu của JIT LLVM truyền thống:** Biên dịch toàn bộ truy vấn bằng LLVM Optimizer mất **30–150 ms** trước khi chạy dòng đầu tiên — quá chậm cho các truy vấn OLTP/Hybrid dưới 10 ms!
- **Umbra Adaptive Execution (`Flying Start`):** Khởi chạy tức thì bằng trình thông dịch Vectorized ở vài DataChunk đầu tiên, hoặc sinh thẳng mã máy x86-64/ARM64 trong **< 1 ms** qua backend biên dịch nhanh nội bộ rồi mới chuyển sang mã tối ưu sâu khi dữ liệu thực tế vượt hàng chục triệu dòng.
- **DuckDB / Velox / ClickHouse:** Giữ nguyên kiến trúc **Vectorized Pull (`DataChunk` 1024–2048 + `SelectionVector`)** với các hạt nhân tính toán viết sẵn tận dụng tập lệnh AVX2/AVX-512/NEON kết hợp **Runtime Bloom Filter Pushdown** từ Hash Join xuống tận tầng quét Parquet/Storage — đạt hiệu suất tiệm cận JIT mà hoàn toàn không tốn độ trễ biên dịch lúc chạy!
:::

Cuộc tranh luận kinh điển giữa **Vectorized Execution (DuckDB / Velox)** và **Data-Centric JIT Codegen (HyPer)** đã hội tụ vào năm 2026:
- **Điểm yếu của JIT thuần túy:** Biên dịch một câu SQL qua **LLVM** mất tới **30–150 ms** thời gian biên dịch trước khi chạy dòng dữ liệu đầu tiên! Với các truy vấn nhanh OLTP hoặc bảng vài chục nghìn dòng chạy trong 2 ms, chi phí chờ LLVM biên dịch chậm gấp 50 lần chính thời gian chạy truy vấn!
- **Giải pháp lai năm 2026 (Umbra Adaptive Execution & DuckDB):** DuckDB chọn thuần **Vectorized Execution** biên dịch sẵn các hạt nhân SIMD C++ cho từng cặp kiểu dữ liệu (0 ms compile time, cực kỳ dễ debug và kiểm soát bộ nhớ đệm). Trong khi đó, **Umbra** phát triển kỹ thuật **Flying Start**: sinh trực tiếp mã máy x86-64/ARM64 siêu nhanh bằng bộ biên dịch tùy biến (không qua LLVM tối ưu nặng) chỉ mất `< 1 ms`, hoặc bắt đầu chạy ngay bằng thông dịch Vectorized ở vài DataChunk đầu tiên rồi mới hoán đổi nóng sang mã máy JIT nếu câu truy vấn xử lý hàng trăm triệu dòng!
