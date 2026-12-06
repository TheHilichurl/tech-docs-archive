# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Khi một câu lệnh SQL khai báo rời khỏi ứng dụng để bước vào DBMS, nó không được "thông dịch từng dòng" như các ngôn ngữ kịch bản. Thay vào đó, câu truy vấn đi qua một dây chuyền biên dịch đại số (Query Compiler Pipeline) hạ bậc ý định tập hợp thành đồ thị các toán tử vật lý, làm việc trực tiếp trên các trang bộ nhớ cố định (Buffer Pool), chỉ mục cây trên đĩa hoặc các thanh ghi vector SIMD của CPU.

## 1. Cost-Based Query Optimizer (Selinger vs. Cascades) & Ước lượng Lực lượng

Hành trình biên dịch một câu lệnh SQL gồm bốn pha cốt lõi: **Parser** (sinh cây phân tích cú pháp thô `ParseTree`), **Analyzer/Binder** (đối chiếu System Catalog như `pg_class`/`pg_attribute` để kiểm kiểu và gắn OID), **Rewriter** (khai triển View, inline hàm SQL và CTE không vật chất hóa), và trái tim của hệ thống — **Cost-Based Query Optimizer (CBO)**.

Hai kiến trúc bộ tối ưu thống trị toàn bộ ngành cơ sở dữ liệu hiện đại:
- **Kiến trúc System R / Selinger (Bottom-Up Dynamic Programming)**: Điển hình là **PostgreSQL** và IBM Db2. Bộ lập kế hoạch bắt đầu bằng việc tìm đường quét tốt nhất cho từng bảng đơn lẻ (`Seq Scan`, `Index Scan`, `Index-Only Scan`, `Bitmap Heap Scan`), sau đó dùng quy hoạch động ghép dần các tập con bảng có kích thước $2, 3, \dots, k$ trong không gian tìm kiếm cây nối (left-deep và bushy trees) cho tới khi bao phủ toàn bộ truy vấn (hoặc chuyển sang thuật toán di truyền GEQO khi số bảng vượt ngưỡng `geqo_threshold`, mặc định 12 bảng).
- **Kiến trúc Volcano / Cascades (Top-Down Memoization)**: Được sử dụng bởi **Microsoft SQL Server, CockroachDB, DuckDB, Apache Calcite và Orca**. Cascades tổ chức các biểu thức tương đương thành cấu trúc bảng ghi nhớ (`Memo`) gồm các nhóm (Groups) và áp dụng song song hai tập luật: *Transformation Rules* (biến đổi logic như giao hoán phép nối, đẩy lọc `WHERE` xuống dưới `JOIN`) và *Implementation Rules* (ánh xạ sang toán tử vật lý như `HashJoin` hay `MergeJoin`), kết hợp cắt tỉa nhánh cận (Branch-and-Bound pruning) theo chi phí thực tế.

Mọi quyết định của CBO phụ thuộc sống còn vào **Cardinality Estimation** (ước lượng số hàng đầu ra của mỗi toán tử). Engine thu thập thống kê mẫu định kỳ (`ANALYZE`) gồm danh sách giá trị phổ biến nhất (**MCV** — Most Common Values), biểu đồ tần suất đều sâu (**Equi-Depth Histogram**), số giá trị phân biệt (`n_distinct`), và hệ số tương quan vật lý giữa thứ tự khóa với vị trí trang trên đĩa (`correlation`). Khi có nhiều vị từ trên cùng bảng, optimizer mặc định giả định các cột độc lập thống kê ($P(A \land B) = P(A) \cdot P(B)$), dễ dẫn tới ước lượng sai lệch hàng nghìn lần nếu hai cột thực chất phụ thuộc nhau (ví dụ `city` và `postal_code`). Để khắc phục, SQL hiện đại hỗ trợ **Extended Multivariate Statistics** (`CREATE STATISTICS`).

Từ ước lượng lực lượng và cấu trúc chỉ mục, optimizer hạ bậc phép `JOIN` xuống ba thuật toán vật lý nền tảng:
1. **Nested Loop Join**: Duyệt từng hàng ở bảng ngoài (outer), tìm hàng khớp ở bảng trong (inner). Nếu bảng trong có chỉ mục B+Tree, chi phí là $O(N \cdot \log_B M)$; cực nhanh khi outer chỉ có vài chục hàng và hỗ trợ mọi điều kiện nối (kể cả bất đẳng thức `<`, `&&`).
2. **Hash Join**: Dựng bảng băm trong vùng nhớ `work_mem` từ bảng nhỏ hơn (pha *Build*), sau đó quét tuần tự bảng lớn hơn để tra cứu (pha *Probe*) trong thời gian tuyến tính $O(N + M)$. Nếu bảng băm vượt `work_mem`, engine tự động chuyển sang **Grace Hash Join**: băm phân hoạch dữ liệu thành nhiều lô (batches) tràn ra đĩa tạm rồi xử lý từng lô. Chỉ áp dụng cho phép nối đẳng thức (`=`).
3. **Merge Join**: Đọc đồng thời hai luồng đã sắp xếp (từ quét chỉ mục B+Tree hoặc toán tử `Sort`) bằng hai con trỏ tiến tuyến tính $O(N + M)$, không cần giữ toàn bộ bảng trong RAM, rất hiệu quả trên dữ liệu khổng lồ đã có thứ tự sẵn.

## 2. Mô hình Thực thi: Volcano Iterator, LLVM JIT & Vectorized SIMD

Sau khi có kế hoạch vật lý, tầng Executor thực thi cây toán tử theo một trong hai kiến trúc đối lập về hiệu suất bộ nhớ đệm CPU:

- **Volcano / Pull-based Iterator Model (Tuple-at-a-time)**: Kiến trúc kinh điển của PostgreSQL và MySQL. Mỗi nút trong cây kế hoạch triển khai giao diện `Open() / Next() / Close()`. Khi nút gốc gọi `Next()`, lời gọi hàm đệ quy lan xuống tận nút lá, kéo lên đúng *một tuple* tại một thời điểm. Ưu điểm là tiêu thụ bộ nhớ cực thấp (streaming pipeline), nhưng nhược điểm chí mạng trên CPU hiện đại là chi phí gọi hàm ảo (virtual dispatch overhead) lặp lại hàng trăm triệu lần, làm vỡ bộ đệm lệnh (L1 Instruction Cache) và ngăn chặn tối ưu hóa đường ống CPU. Để giảm gánh nặng này, PostgreSQL tích hợp **LLVM JIT Compilation** (`jit = on`): biên dịch biểu thức `WHERE`/`SELECT` và mã giải nén tuple (`tuple deforming`) thành mã máy native x86-64/ARM64 tại thời điểm chạy cho các truy vấn nặng.
- **Vectorized Execution Engine (Column-at-a-time SIMD)**: Kiến trúc của **DuckDB, ClickHouse, Velox và DataFusion**. Thay vì kéo từng hàng một, mỗi lời gọi `Next()` truyền qua đường ống một **DataChunk** gồm 1.024–2.048 giá trị liên tiếp của từng cột (kèm vector bitmask chọn lọc `SelectionVector`). Toàn bộ lô dữ liệu này nằm gọn trong **L1/L2 CPU Cache**, giúp vòng lặp tính toán bên trong không chứa nhánh rẽ và tự động hóa thành các lệnh **SIMD (AVX2 / AVX-512 / NEON)** xử lý 4–16 phần tử trên mỗi chu kỳ xung nhịp, tăng tốc độ truy vấn phân tích gấp 10–100 lần so với mô hình Volcano.

## 3. Bố cục Trang Bộ nhớ, Alignment & Ba Kiến trúc Lưu trữ (B+Tree vs. LSM vs. Columnar)

Cấu trúc lưu trữ quyết định trực tiếp chi phí I/O ngẫu nhiên, khuếch đại ghi (Write Amplification) và dung lượng bộ nhớ. Trong các RDBMS hướng hàng như PostgreSQL, bảng được lưu thành mảng các **Slotted Page** kích thước cố định **8 KB** (16 KB ở MySQL InnoDB):

```text
+-----------------------------------------------------------------------+
|  PostgreSQL 8KB Slotted Page Layout (Heap / Row-Oriented Storage)     |
+-----------------------------------------------------------------------+
| PageHeaderData (24 bytes): LSN (8B) | Checksum | pd_lower | pd_upper  |
+-----------------------------------------------------------------------+
| ItemIdData[0] (4B) | ItemIdData[1] (4B) | ... -> (tăng xuống dưới)    |
+-----------------------------------------------------------------------+
|                       FREE SPACE (Không gian trống)                   |
+-----------------------------------------------------------------------+
|      (tăng ngược lên trên) <- ... | Tuple #1 (Header + Aligned Cols)  |
+-----------------------------------------------------------------------+
| Tuple #0: [HeapTupleHeaderData 23B: t_xmin|t_xmax|t_cid|t_ctid|mask]  |
|           [Null Bitmap] [Padding -> 8B boundary] [Col0][Col1][Col2]   |
+-----------------------------------------------------------------------+

So sánh đường đi Đọc/Ghi của 3 kiến trúc Storage Engine:
  [1] Heap + B+Tree (PostgreSQL):
      Index Leaf (Key -> CTID: Page#, Slot#) ---> Random Read Heap Page
      Update tạo bản sao tuple mới; tối ưu HOT nếu không đổi cột index & cùng page.

  [2] LSM-Tree (RocksDB / CockroachDB / TiKV):
      Write -> WAL (Sequential) + MemTable (RAM SkipList)
               --flush--> L0 SSTable --compaction--> L1 -> L2 (Sorted + BloomFilter)

  [3] Columnar (Parquet / DuckDB):
      Row Group (100K rows) -> [Col A: RLE/Dict] [Col B: BitPack] [ZoneMap Min/Max]
      Chỉ đọc đúng cột nằm trong SELECT/WHERE -> loại bỏ hoàn toàn I/O cột thừa.
```

:::concept Bố cục Tuple Alignment, TOAST & Cơ chế Heap-Only Tuples (HOT)
Trên kiến trúc 64-bit, PostgreSQL căn chỉnh (align) từng cột dữ liệu trong bộ nhớ vật lý theo ranh giới kích thước kiểu (`BIGINT`/`TIMESTAMPTZ` cần bội số 8 byte, `INTEGER` cần bội số 4 byte, `SMALLINT` cần 2 byte) để CPU đọc trực tiếp bằng con trỏ C mà không gặp lỗi unaligned access. Nếu khai báo xen kẽ `BOOLEAN`, `BIGINT`, `SMALLINT`, `TIMESTAMPTZ`, bộ đệm padding bị lãng phí có thể chiếm tới 25–35% dung lượng bảng! Với các trường dài vượt quá 2 KB (như `TEXT`, `JSONB`), hệ thống tự động kích hoạt **TOAST** (The Oversized-Attribute Storage Technique): nén bằng **LZ4/pglz** hoặc cắt khúc đưa sang bảng phụ riêng biệt để giữ trang chính gọn gàng. Đặc biệt, khi cập nhật một hàng mà không thay đổi bất kỳ cột nào được đánh chỉ mục và trang hiện tại còn chỗ trống (nhờ cấu hình `fillfactor < 100`), PostgreSQL dùng tối ưu **HOT (Heap-Only Tuples)**: nối chuỗi con trỏ `t_ctid` ngay trong trang đó mà không phải sửa bất kỳ trang chỉ mục B+Tree nào.
:::

Trái ngược với mô hình **Heap + B+Tree** (cập nhật tại chỗ trên trang đĩa, tối ưu đọc điểm $O(\log_B N)$ và quét dải nhưng chịu khuếch đại ghi ngẫu nhiên — hay mô hình **Clustered Index** của InnoDB lưu luôn toàn bộ hàng ở lá cây B+Tree khóa chính khiến chỉ mục phụ phải tra cứu hai lần qua khóa chính), các hệ quản trị ghi cường độ cực cao dùng **LSM-Tree (Log-Structured Merge-Tree)**: chuyển mọi thao tác ghi ngẫu nhiên thành ghi nối tiếp tuần tự vào WAL và `MemTable` trên RAM, sau đó xả xuống đĩa thành các tệp bất biến `SSTable` phân tầng có **Bloom Filter** hỗ trợ lọc âm tính nhanh. Nhược điểm của LSM-Tree là khuếch đại đọc (phải kiểm tra nhiều tầng L0–Ln nếu không có trong Bloom Filter) và đột biến độ trễ đuôi (tail latency spikes) khi tiến trình **Compaction** nền tranh chấp băng thông SSD.

Với phân tích dữ liệu (OLAP), lưu trữ **Columnar (Parquet / DuckDB)** gom các giá trị cùng cột vào một khối liên tục. Nhờ độ đồng nhất cao, dữ liệu được nén bằng Dictionary Encoding, Run-Length Encoding (RLE) và Delta/Bit-Packing với tỷ lệ nén gấp 5–15 lần, đồng thời sử dụng **Zone Maps** (lưu giá trị `min`/`max` của mỗi khối 122.880 hàng) để bỏ qua hoàn toàn các khối đĩa không thỏa mãn vị từ `WHERE`.

```sql
-- Tối ưu "Column Tetris": sắp xếp cột giảm dần theo độ căn chỉnh (8B -> 4B -> 2B -> 1B -> varlena)
-- Giảm kích thước mỗi hàng từ ~64B xuống ~40B trên bảng hàng tỷ bản ghi
CREATE TABLE telemetry_compact (
    recorded_at   TIMESTAMPTZ NOT NULL, -- 8B alignment (offset 0)
    device_id     BIGINT      NOT NULL, -- 8B alignment (offset 8)
    metric_val    DOUBLE PRECISION,     -- 8B alignment (offset 16)
    region_code   INTEGER     NOT NULL, -- 4B alignment (offset 24)
    status_code   SMALLINT    NOT NULL, -- 2B alignment (offset 28)
    is_anomaly    BOOLEAN     NOT NULL, -- 1B alignment (offset 30)
    is_verified   BOOLEAN     NOT NULL, -- 1B alignment (offset 31)
    payload_note  TEXT                  -- varlena ở cuối để không phá căn chỉnh cột cố định
) WITH (fillfactor = 85);               -- Chừa 15% trang trống cho HOT updates

-- Thống kê đa biến giúp CBO không nhân nhầm xác suất giữa hai cột phụ thuộc
CREATE STATISTICS stx_orders_city_zip (dependencies, ndistinct, mcv)
    ON city, postal_code FROM customer_orders;
ANALYZE customer_orders;
```

Công cụ chẩn đoán tối thượng để quan sát trực tiếp hành vi của Optimizer và Buffer Pool là `EXPLAIN (ANALYZE, BUFFERS, VERBOSE)`:

```sql
-- Phân tích kế hoạch thực thi thực tế kèm số lượng trang Buffer Pool trúng/trượt
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
SELECT o.customer_id, SUM(o.total_amount)
FROM customer_orders AS o
INNER JOIN vip_accounts AS v ON v.customer_id = o.customer_id
WHERE o.city = 'Hanoi' AND o.postal_code = '100000'
GROUP BY o.customer_id;

/* Đầu ra mẫu cần giải phẫu:
 HashAggregate  (actual time=12.41..12.89 rows=412 loops=1)
   Buffers: shared hit=1840 read=12
   -> Hash Join  (actual time=3.10..11.02 rows=8920 loops=1)
        Hash Cond: (o.customer_id = v.customer_id)
        -> Index Scan using idx_orders_city_zip on customer_orders o
             (cost=0.43..842.10 rows=9100 ...) (actual rows=8920 loops=1)
             Index Cond: ((city = 'Hanoi') AND (postal_code = '100000'))
        -> Hash  (Buckets: 4096  Batches: 1  Memory Usage: 164kB)
             -> Seq Scan on vip_accounts v (actual rows=1500 loops=1)
*/
```

Khi đọc đầu ra trên, ba chỉ số vàng kỹ sư hệ thống phải kiểm tra ngay lập tức là: (1) chênh lệch giữa `rows` ước lượng và `actual rows` (phát hiện lỗi Cardinality), (2) `Batches: 1` trong toán tử `Hash` (nếu `Batches > 1` nghĩa là bảng băm đã tràn `work_mem` ra đĩa tạm), và (3) tỷ lệ `shared hit` so với `shared read` để đánh giá hiệu quả vùng đệm RAM.
