# Chương 0: Nhập môn Trực quan — Hành trình của Truy vấn trong Bộ máy Lưu trữ

Phần lớn lập trình viên tương tác với cơ sở dữ liệu qua một lớp trừu tượng rất mỏng: gửi chuỗi văn bản `INSERT INTO orders ...` hoặc `SELECT ... JOIN ...` qua kết nối TCP rồi nhận về tập dòng kết quả vài mili-giây sau đó. Ở bề mặt SQL, mọi thứ trông như phép màu tức thì — bạn yêu cầu *cái gì* (*what*), hệ quản trị tự biết *cách nào* (*how*) để lấy dữ liệu an toàn ngay cả khi có 10.000 luồng đọc/ghi đồng thời hoặc máy chủ bị rút phích cắm điện giữa chừng.

Cuốn chuyên luận này bóc tách toàn bộ lớp vỏ trừu tượng đó để đi thẳng vào **Bộ máy Lưu trữ (Storage Engine)** và **Động cơ Thực thi (Execution Engine)** — nơi từng byte bản ghi, từng trang nhớ 4 KB–16 KB, từng khóa đồng bộ nano-giây và từng lệnh `fsync()` xuống đĩa NVMe quyết định ranh giới giữa một hệ thống chạy ở độ trễ 2 ms và một hệ thống sụp đổ dưới tải thực tế.

## 1. Hành trình Đầu–Cuối: Chuyện gì xảy ra khi chạy `INSERT` và `SELECT ... JOIN`?

Hãy tưởng tượng một ứng dụng thương mại điện tử gửi nối tiếp hai câu lệnh kinh điển trên cùng một bảng `orders` (đã có chỉ mục trên `order_id` và `customer_id`):

```sql
-- Lệnh 1: Ghi mới một đơn hàng (yêu cầu bền vững ACID tuyệt đối)
BEGIN;
INSERT INTO orders (order_id, customer_id, total_cents, status)
VALUES (904812, 4201, 149000, 'PAID');
COMMIT;

-- Lệnh 2: Truy vấn nối bảng trên phạm vi dữ liệu lớn
SELECT c.tier, SUM(o.total_cents) AS gross_revenue
FROM orders AS o
INNER JOIN customers AS c ON c.customer_id = o.customer_id
WHERE o.order_id BETWEEN 900000 AND 910000
GROUP BY c.tier;
```

Bên dưới giao diện kết nối mạng (Wire Protocol), hai câu lệnh này kích hoạt hai nhánh đường ống phức tạp nhưng cực kỳ có trật tự bên trong kiến trúc DBMS:

```text
  [Client SQL: INSERT / SELECT ... JOIN]
                 |
                 v
  +---------------------------------------------------------------+
  | 1. QUERY LAYER (SQL -> Physical Execution Plan)               |
  |    Parser (AST) -> Binder (Catalog) -> Optimizer (CBO Plan)   |
  +---------------------------------------------------------------+
                 |                               |
       (Nhánh Ghi: INSERT)             (Nhánh Đọc: SELECT JOIN)
                 |                               |
                 v                               v
  +-----------------------------+   +-----------------------------+
  | 2a. CONCURRENCY & WAL       |   | 2b. EXECUTION ENGINE        |
  |  - Xin Lock logic (Row/Tx)  |   |  - Volcano Next() / SIMD    |
  |  - Ghi WAL Record + LSN     |   |    DataChunk (1024 rows)    |
  |  - Ghi bộ nhớ & fsync()     |   |  - Hash Join / Merge Join   |
  +-----------------------------+   +-----------------------------+
                 |                               |
                 +---------------+---------------+
                                 |
                                 v
  +---------------------------------------------------------------+
  | 3. STORAGE ENGINE (Hai triết lý tổ chức dữ liệu đối lập)      |
  |                                                               |
  |  [Hướng A: B+ Tree Update-in-Place]  [Hướng B: LSM-Tree]      |
  |   - Buffer Pool Manager (Frames)      - MemTable (SkipList)   |
  |   - Pin Count + X-Latch Crabbing      - Immutable MemTable    |
  |   - Slotted Page (8KB/16KB)           - Flush -> SSTable L0   |
  |   - Checkpoint & Doublewrite          - Bloom Filter + Merge  |
  +---------------------------------------------------------------+
                                 |
                                 v
  +---------------------------------------------------------------+
  | 4. DISK & OS I/O BOUNDARY (O_DIRECT / io_uring / NVMe FTL)    |
  |    Block 4KB -> NAND Flash Page -> Erase Block (Garbage Coll.)|
  +---------------------------------------------------------------+
```

Hãy theo dõi từng bước biến đổi vật lý của dữ liệu trên cả hai chặng đường này để hình thành bản đồ tư duy (Mental Model) xuyên suốt toàn cuốn sách.

### Chặng 1: Đường đi của lệnh `INSERT` và Lời hứa Không Mất Dữ liệu

Khi câu lệnh `INSERT INTO orders ...` vượt qua bộ phân tích cú pháp (**Parser**) và ánh xạ tên cột thành mã định danh nội bộ (**Binder**), **Transaction Manager** cấp cho phiên làm việc một mã giao dịch `TxnID` và ghi nhận yêu cầu vào **Concurrency Control** (theo khóa 2PL hoặc đa phiên bản MVCC). Điểm mấu chốt nằm ở chỗ **Storage Engine tuyệt đối không tìm ngay trang đĩa của bảng `orders` để ghi đè tại chỗ khi bạn bấm `COMMIT`**, vì thao tác ghi ngẫu nhiên rải rác trên đĩa vừa chậm gấp hàng chục lần vừa có nguy cơ xé nát cấu trúc cây nếu mất điện giữa chừng.

Thay vào đó, đường ghi chia thành hai nhánh theo triết lý kiến trúc của từng động cơ:

1. **Nhánh nhật ký bền vững (Write-Ahead Logging — WAL):** Trước khi bất kỳ trang dữ liệu nào bị sửa đổi bền vững xuống đĩa, hệ thống tạo một bản ghi nhật ký chứa `(LSN, TxnID, prevLSN, PageID, NewBytes)` và đẩy nối đuôi vào bộ đệm WAL. Chỉ khi bản ghi `COMMIT` đã được ép xuống vùng lưu trữ không bay hơi qua lệnh hệ thống `fsync()` (hoặc `fdatasync()` / NVMe Flush, thường gộp nhiều giao dịch trong **Group Commit** để chia sẻ chi phí quay đĩa hoặc chờ tụ điện NVMe), máy chủ mới được phép trả lời `OK` cho ứng dụng.
2. **Nhánh cấu trúc dữ liệu (B+ Tree vs. LSM-Tree):**
   - Trong hệ quản trị hướng cập nhật tại chỗ (**B+ Tree** như PostgreSQL, MySQL InnoDB, SQLite), luồng thực thi gọi **Buffer Pool Manager** xin lấy trang dữ liệu đích (`PageID`). Nếu trang chưa có trên RAM, Buffer Pool chọn một khung nhớ (**Frame**), đuổi một trang cũ theo chính sách **Clock / LRU-K**, đọc trang từ đĩa qua `O_DIRECT` (nếu bỏ qua OS Page Cache), tăng biến đếm **Pin Count** và xin **X-Latch** (khóa vật lý nano-giây) lên nút lá của B+ Tree. Sau đó bản ghi mới được chèn vào khe trống của **Slotted Page**, gắn cờ **Dirty Flag** và cập nhật `PageLSN`. Nếu trang lá đầy, thuật toán **Node Split** chia đôi trang và có thể lan ngược lên nút cha.
   - Trong hệ quản trị tối ưu ghi (**LSM-Tree** như RocksDB, Pebble, Cassandra, TiKV), hệ thống thậm chí **không đọc trang dữ liệu cũ từ đĩa lên**. Sau khi ghi tuần tự vào WAL, dữ liệu được chèn thẳng vào cấu trúc cây sắp xếp trên RAM (**MemTable** — thường là SkipList không khóa hoặc Adaptive Radix Tree). Khi MemTable chạm ngưỡng (ví dụ 64 MB), nó đóng băng thành **Immutable MemTable** và được một luồng nền xả tuần tự một mạch ra đĩa thành tệp bất biến **SSTable** ở tầng `L0`. Về sau, tiến trình **Compaction** chạy ngầm trộn các SSTable lại để loại bỏ khóa trùng và bản ghi đã xóa (**Tombstones**).

### Chặng 2: Đường đi của lệnh `SELECT ... JOIN` từ Đĩa lên Thanh ghi CPU

Khi câu lệnh `SELECT c.tier, SUM(o.total_cents) ... WHERE o.order_id BETWEEN 900000 AND 910000` đi vào **Query Optimizer**, bộ tối ưu đại số biến đổi cây logic thành kế hoạch vật lý dựa trên thống kê phân bố dữ liệu (Histogram, số lượng khóa phân biệt) và chi phí I/O ước lượng:

1. **Quét vùng chỉ mục (Access Path):** Để lọc `order_id BETWEEN 900000 AND 910000`:
   - Trên **B+ Tree**, luồng đọc đi từ Root qua ~3–4 tầng nút trong bằng **Latch Crabbing lạc quan** (hoặc **B-Link Tree** không giữ khóa cha) để chạm đúng nút lá chứa `900000`, sau đó đi thẳng ngang qua chuỗi con trỏ lá (**Doubly-Linked Sibling Pointers**) mà không phải leo lại lên gốc cây cho từng bản ghi.
   - Trên **LSM-Tree**, luồng đọc phải mở đồng thời một bộ hợp nhất (**Merging Iterator**) kết hợp MemTable hiện hành, các Immutable MemTable, mọi SSTable ở tầng `L0` (do các tệp L0 có thể chồng lấn dải khóa) và tệp liên quan ở tầng `L1..Ln`. Nếu là truy vấn điểm (`WHERE order_id = 904812`), **Bloom Filter** (hoặc **Ribbon Filter**) đặt ở đầu mỗi SSTable cho phép loại bỏ ngay ~99% tệp không chứa khóa mà không cần đọc một byte dữ liệu nào trên đĩa.
2. **Thực thi phép Nối và Gom nhóm (`JOIN` + `GROUP BY`):**
   - Nếu bảng `customers` nhỏ và vừa bộ nhớ `work_mem`, bộ thực thi dựng bảng băm trên cột `customer_id` (**Hash Join**). Nếu hai bảng đều hàng trăm triệu dòng vượt xa RAM, **Grace Hash Join** băm phân hoạch cả hai bảng thành $B-1$ phân vùng tràn xuống đĩa tạm rồi nạp từng cặp phân vùng vừa RAM để khớp nối; hoặc **External Merge Sort** sắp xếp hai luồng trên $B$ khung đệm rồi quét đối xứng bằng **Sort-Merge Join**.
   - Ở tầng vi mô CPU, động cơ cổ điển (**Volcano Iterator Model**) gọi hàm ảo `Next()` cho từng dòng một, gây nghẽn gọi hàm và trượt bộ đệm lệnh L1i; trong khi các động cơ phân tích hiện đại (**Vectorized Execution** như DuckDB, ClickHouse) truyền từng lô **DataChunk 1.024–2.048 giá trị theo cột** kết hợp bitmask lọc `SelectionVector` để chạy trọn vẹn trên thanh ghi SIMD AVX2/AVX-512, hoặc biên dịch thẳng toán tử thành mã máy gốc (**JIT Codegen** như HyPer/Umbra).

## 2. Bản đồ Kiến thức Toàn sách (`Ch.01` – `Ch.06`)

Mỗi phần trong hành trình trên tương ứng trực tiếp với một chương giải phẫu chuyên sâu trong tài liệu này. Bảng dưới đây giúp bạn định vị chính xác từng cơ chế và các mối liên kết chéo với những tài liệu nền tảng khác trong kho tri thức:

| Chương | Chủ đề Trọng tâm | Câu hỏi Cốt lõi được Giải phẫu | Tham chiếu Chéo (Tránh Trùng lặp) |
| :--- | :--- | :--- | :--- |
| **Ch.01** | Vật lý Đĩa, SSD FTL & Kiến trúc Trang | Vì sao SSD vẫn bị **Write Amplification**? Khi nào `O_DIRECT` thắng OS Page Cache? **Slotted Page** bảo vệ địa chỉ RID ra sao và chống **Torn Page** thế nào? | Tham chiếu *OSTEP Ch.07–08* cho lý thuyết ổ đĩa/journaling; *SQL Ch.04* cho `PageHeaderData`/HOT của PostgreSQL |
| **Ch.02** | Bộ máy Chỉ mục B-Tree, B+ Tree & B-Link | Tại sao B+ Tree thắng B-Tree trên đĩa? Thuật toán **Split/Merge** từng byte, **Latch Crabbing** lạc quan vs bi quan, và **B-Link Tree (Lehman–Yao)** xóa bỏ khóa cha ra sao? | Kế thừa khái niệm cây tìm kiếm cân bằng từ *DSA Ch.02*; có **Interactive Lab** kiểm chứng Split & Latch |
| **Ch.03** | LSM-Tree, SSTable, Bloom Filter & Compaction | Đường ghi **WAL → MemTable → SSTable**, cấu trúc khối SSTable, toán học **Bloom/Ribbon Filter**, đối đầu **Size-Tiered vs Leveled vs FIFO** theo **Giả thuyết RUM** và bẫy **Range Tombstones**? | Mở rộng Bloom/Ribbon Filter từ *DSA Ch.03*; có **Interactive Lab** tính bit Bloom & khuếch đại Compaction |
| **Ch.04** | Quản lý Buffer Pool & Thay thế Bộ đệm | **Frame Table**, **Page Table**, vòng đời **Pin Count / Dirty Flag**; tại sao **LRU** gãy trước **Sequential Flooding** và **Clock / LRU-K / S3-FIFO** giải quyết ra sao; điều tiết **Background Flushing**? | Liên hệ phân cấp CPU Cache & TLB từ *OSTEP* và *RISC-V Ch.04* |
| **Ch.05** | Thực thi Truy vấn & Tối ưu hóa Chi phí | Đánh đổi **External Merge Sort**, **Grace Hash Join** vs **Sort-Merge Join** khi tràn RAM; kiến trúc **Volcano Iterator** vs **Vectorized SIMD** vs **Data-Centric JIT**? | Bổ sung tầng toán tử vật lý cho CBO Selinger/Cascades trong *SQL Ch.04* |
| **Ch.06** | Đồng thời, Phục hồi ARIES & Đám mây 2026 | Phân biệt **Lock vs Latch**, **Strict 2PL** (Wait-Die/Wound-Wait/Deadlock), **OCC**, **MVCC/SSI**, phục hồi **ARIES (`Analysis → Redo → Undo` + `CLR`)** và kiến trúc **Aurora/Neon/Iceberg/io_uring**? | Tham chiếu *SQL Ch.05* cho SQL Write Skew; có **Interactive Lab** dựng lại `LSN/DPT/ATT/CLR` khi mất điện |

## 3. Năm Thí nghiệm Tự Kiểm chứng trên Terminal

Để tránh học vẹt thuật ngữ trừu tượng, hãy chạy ngay năm đoạn mã Python và SQL kiểm chứng định lượng dưới đây. Toàn bộ các con số trong các thí nghiệm này đều phản ánh công thức thật đang chạy bên trong PostgreSQL, InnoDB và RocksDB.

### Thí nghiệm 1: Tính Toán Dung lượng Slotted Page, Fillfactor & Fanout của B+ Tree

Đoạn Python sau tính chính xác số lượng bản ghi nhét vừa một **Slotted Page 8 KB / 16 KB** với hệ số chừa chỗ `fillfactor`, phần trăm không gian bị hao hụt cho Header và mảng Slot, đồng thời tính độ cao của cây **B+ Tree** khi quản lý 1 tỷ khóa (1.000.000.000 rows).

```python
# exp1_page_fanout.py — python3 exp1_page_fanout.py
import math


def analyze_slotted_page(page_bytes: int, header_bytes: int, slot_bytes: int,
                         tuple_bytes: int, fillfactor: float = 0.90):
    usable_budget = int((page_bytes - header_bytes) * fillfactor)
    # Mỗi bản ghi tốn (slot_bytes + tuple_bytes) + alignment 8B giả định đã gồm trong tuple_bytes
    max_tuples = usable_budget // (slot_bytes + tuple_bytes)
    payload_used = max_tuples * tuple_bytes
    overhead = header_bytes + max_tuples * slot_bytes
    efficiency = payload_used / page_bytes * 100.0
    print(f"Page={page_bytes}B | fillfactor={fillfactor:.0%} | header={header_bytes}B | slot={slot_bytes}B | tuple={tuple_bytes}B")
    print(f"  -> Max tuples/page = {max_tuples} | Overhead = {overhead}B | Payload Efficiency = {efficiency:.2f}%")


def analyze_bplustree_height(total_keys: int, page_bytes: int = 16384,
                             page_header: int = 64, key_bytes: int = 8,
                             ptr_bytes: int = 8, leaf_row_bytes: int = 64,
                             fill: float = 0.69):  # B+ Tree ngẫu nhiên trung bình đầy ~ln(2) = 69.3%
    internal_capacity = (page_bytes - page_header) // (key_bytes + ptr_bytes)
    effective_fanout = int(internal_capacity * fill)
    leaf_capacity = (page_bytes - page_header) // leaf_row_bytes
    effective_leaf_rows = int(leaf_capacity * fill)

    leaf_pages = math.ceil(total_keys / effective_leaf_rows)
    # Độ cao tính từ tầng nút trong ngay trên lá lên tới gốc
    internal_levels = math.ceil(math.log(leaf_pages, effective_fanout))
    total_levels = internal_levels + 1
    internal_pages_est = sum(math.ceil(leaf_pages / (effective_fanout ** l)) for l in range(1, internal_levels + 1))
    print(f"\nB+ Tree ({page_bytes//1024}KB page, fill={fill:.0%}) cho {total_keys:,} bản ghi:")
    print(f"  -> Internal max fanout={internal_capacity}, effective={effective_fanout}")
    print(f"  -> Leaf rows/page={effective_leaf_rows}, tổng số trang lá={leaf_pages:,}")
    print(f"  -> Chiều cao cây = {total_levels} tầng | Tổng trang nút trong ≈ {internal_pages_est:,} "
          f"({internal_pages_est * page_bytes / (1024**3):.2f} GiB)")


if __name__ == "__main__":
    analyze_slotted_page(page_bytes=8192, header_bytes=24, slot_bytes=4, tuple_bytes=96, fillfactor=0.85)
    analyze_slotted_page(page_bytes=16384, header_bytes=64, slot_bytes=4, tuple_bytes=96, fillfactor=1.00)
    analyze_bplustree_height(total_keys=1_000_000_000)
```

Kết quả chạy cho thấy một sự thật ấn tượng về sức mạnh nén chiều cao của B+ Tree: chỉ với trang 16 KB (InnoDB), hệ số nhánh hiệu dụng đạt ~700, nên **1 tỷ bản ghi chỉ tạo thành một cây cao đúng 4 tầng**, và toàn bộ 3 tầng nút trong phía trên chỉ chiếm khoảng vài chục MiB — nằm gọn hoàn toàn trong RAM Buffer Pool!

### Thí nghiệm 2: Mô phỏng Khuếch đại Ghi (Write Amplification) giữa B+ Tree, LSM-Tree và WiscKey

Tại sao chèn ngẫu nhiên một bản ghi 128 byte lại có thể tiêu tốn tới 16 KB – 50 KB dung lượng ghi thực xuống chip nhớ NAND? Đoạn mã Python dưới đây lượng hóa **Write Amplification Factor (WAF)** trên ba kiến trúc phổ biến.

```python
# exp2_write_amplification.py — python3 exp2_write_amplification.py
def calc_waf(logical_kv_bytes: int = 128, key_bytes: int = 16,
             page_bytes: int = 16384, ssd_gc_waf: float = 2.0,
             lsm_levels: int = 5, lsm_ratio: int = 10,
             wal_overhead: float = 1.1):
    # 1. B+ Tree Update-in-Place (chèn ngẫu nhiên 1 khóa làm bẩn cả trang 16KB + ghi WAL/Doublewrite)
    # Khi trang bẩn bị xả (với doublewrite buffer ghi 2 lần: 1 lần vào doublewrite + 1 lần vào tablespace)
    btree_wal = logical_kv_bytes * wal_overhead
    btree_doublewrite_and_page = page_bytes * 2  # giả sử trung bình 1 page bẩn chỉ gom được 1-2 lần sửa ngẫu nhiên
    btree_waf_1_update = (btree_wal + btree_doublewrite_and_page) / logical_kv_bytes * ssd_gc_waf

    # 2. LSM-Tree Leveled Compaction cổ điển (viết WAL 1 lần + flush L0 1 lần + gộp trung bình ~T/2 lần mỗi tầng)
    # Công thức ước lượng Leveled WAF: 1 (WAL) + 1 (L0) + (L - 1) * (T / 2) ~ 1 + 1 + 4 * 5 = 22x (hoặc tới T * L trong ca xấu)
    lsm_leveled_waf = (wal_overhead + 1.0 + (lsm_levels - 1) * (lsm_ratio / 2.0)) * 1.0  # ghi tuần tự giảm GC SSD gần 1.0-1.2x

    # 3. WiscKey / BlobDB (tách Key-Value: chỉ key+ptr 32B đi qua LSM Compaction; Value chỉ ghi đúng 1 lần vào vLog)
    val_bytes = logical_kv_bytes - key_bytes
    ptr_bytes = 16
    wisckey_lsm_bytes = (key_bytes + ptr_bytes) * (1.0 + (lsm_levels - 1) * (lsm_ratio / 2.0))
    wisckey_total = wal_overhead * logical_kv_bytes + val_bytes + wisckey_lsm_bytes
    wisckey_waf = wisckey_total / logical_kv_bytes

    print(f"Logical record = {logical_kv_bytes}B (Key={key_bytes}B, Val={val_bytes}B)")
    print(f"  1) B+ Tree (16KB page, worst random 1 update/flush, SSD GC={ssd_gc_waf}x): WAF ≈ {btree_waf_1_update:.1f}x")
    print(f"  2) LSM-Tree Leveled (T={lsm_ratio}, L={lsm_levels}, sequential SSD WAF~1.0x): WAF ≈ {lsm_leveled_waf:.1f}x")
    print(f"  3) WiscKey / BlobDB (KV separation, 1KB value test): WAF(128B) ≈ {wisckey_waf:.1f}x")

    # Thử lại với Value lớn 4096B (ví dụ JSON document / embedding)
    big_val = 4096
    big_logical = key_bytes + big_val
    wisckey_big = (wal_overhead * big_logical + big_val + (key_bytes + ptr_bytes) * (1.0 + (lsm_levels - 1) * (lsm_ratio / 2.0))) / big_logical
    print(f"  4) Khi Value = {big_val}B: LSM cổ điển vẫn WAF ≈ {lsm_leveled_waf:.1f}x, "
          f"nhưng WiscKey tụt xuống còn WAF ≈ {wisckey_big:.2f}x!")


if __name__ == "__main__":
    calc_waf()
```

### Thí nghiệm 3: Theo dõi Dòng thời gian `LSN`, `PageLSN` và Group Commit trong WAL

Mọi cơ chế phục hồi sau sập nguồn đều phụ thuộc vào mối quan hệ giữa `LSN` (Log Sequence Number) tăng dần đơn điệu trong tệp nhật ký WAL và `PageLSN` gắn trên từng trang RAM/đĩa. Đoạn mô phỏng dưới đây minh họa cách **Group Commit** gom nhiều giao dịch song song vào một lần `fsync()` duy nhất và cách luật WAL ngăn ghi trang bẩn trước khi nhật ký an toàn.

```python
# exp3_wal_group_commit.py — python3 exp3_wal_group_commit.py
class WALEngineSim:
    def __init__(self):
        self.next_lsn = 100
        self.flushed_lsn = 90
        self.wal_buffer = []
        self.disk_wal = []
        self.pages_ram = {10: {"pageLSN": 90, "dirty": False}}
        self.pages_disk = {10: {"pageLSN": 90}}

    def append_log(self, txn: str, op: str, page_id: int | None = None) -> int:
        lsn = self.next_lsn
        self.next_lsn += 10
        rec = {"lsn": lsn, "txn": txn, "op": op, "page_id": page_id}
        self.wal_buffer.append(rec)
        if page_id is not None:
            self.pages_ram[page_id]["pageLSN"] = lsn
            self.pages_ram[page_id]["dirty"] = True
        return lsn

    def can_flush_page(self, page_id: int) -> tuple[bool, str]:
        page_lsn = self.pages_ram[page_id]["pageLSN"]
        if page_lsn > self.flushed_lsn:
            return False, f"VI PHẠM WAL! Page {page_id} có pageLSN={page_lsn} > flushedLSN={self.flushed_lsn}"
        return True, f"Hợp lệ: pageLSN={page_lsn} <= flushedLSN={self.flushed_lsn}"

    def group_commit_fsync(self) -> int:
        if not self.wal_buffer:
            return self.flushed_lsn
        self.disk_wal.extend(self.wal_buffer)
        self.flushed_lsn = self.wal_buffer[-1]["lsn"]
        flushed_cnt = len(self.wal_buffer)
        self.wal_buffer.clear()
        print(f"[fsync()] Đẩy {flushed_cnt} WAL records xuống đĩa -> flushedLSN={self.flushed_lsn}")
        return self.flushed_lsn


if __name__ == "__main__":
    eng = WALEngineSim()
    l1 = eng.append_log("T1", "UPDATE Page 10", page_id=10)
    l2 = eng.append_log("T2", "INSERT Page 10", page_id=10)
    ok, msg = eng.can_flush_page(10)
    print(f"Thử xả Page 10 trước khi fsync WAL -> {ok}: {msg}")

    eng.append_log("T1", "COMMIT")
    eng.append_log("T2", "COMMIT")
    eng.group_commit_fsync()  # 1 lần fsync duy nhất chốt bền vững cả T1 lẫn T2!

    ok2, msg2 = eng.can_flush_page(10)
    print(f"Thử xả Page 10 sau khi fsync WAL  -> {ok2}: {msg2}")
```

### Thí nghiệm 4: Kiểm chứng Toán học Bộ lọc Bloom Filter ($m$ bits, $k$ hàm băm)

LSM-Tree phụ thuộc vào **Bloom Filter** để tránh đọc mù qua hàng loạt tệp SSTable. Khi đặt $n$ khóa vào mảng $m$ bit dùng $k$ hàm băm độc lập, xác suất dương tính giả lý thuyết là:

$$p \approx \left(1 - e^{-kn/m}\right)^k$$

Và số bit tối thiểu trên mỗi khóa để đạt tỷ lệ dương tính giả mục tiêu $\varepsilon$ là:

$$\frac{m}{n} = -\frac{\ln \varepsilon}{(\ln 2)^2} \approx 1.4427 \cdot \log_2\left(\frac{1}{\varepsilon}\right), \quad k_{\text{opt}} = \frac{m}{n} \ln 2$$

Hãy kiểm chứng công thức này bằng mô phỏng Monte Carlo trong Python:

```python
# exp4_bloom_filter.py — python3 exp4_bloom_filter.py
import hashlib
import math


def bloom_optimal_params(n: int, target_fpr: float):
    bits_per_key = -math.log(target_fpr) / (math.log(2) ** 2)
    m = int(math.ceil(n * bits_per_key))
    k = max(1, round(bits_per_key * math.log(2)))
    actual_fpr = (1 - math.exp(-k * n / m)) ** k
    return m, k, bits_per_key, actual_fpr


class SimpleBloom:
    def __init__(self, m: int, k: int):
        self.m = m
        self.k = k
        self.bits = bytearray((m + 7) // 8)

    def _hashes(self, key: bytes):
        # Kirsch-Mitzenmacher double hashing: h_i(x) = (h1 + i * h2) mod m
        digest = hashlib.blake2b(key, digest_size=16).digest()
        h1 = int.from_bytes(digest[:8], "little")
        h2 = int.from_bytes(digest[8:], "little") | 1
        for i in range(self.k):
            yield (h1 + i * h2) % self.m

    def add(self, key: bytes):
        for pos in self._hashes(key):
            self.bits[pos >> 3] |= (1 << (pos & 7))

    def might_contain(self, key: bytes) -> bool:
        return all((self.bits[pos >> 3] >> (pos & 7)) & 1 for pos in self._hashes(key))


if __name__ == "__main__":
    n = 10_000
    m, k, bpk, theo_fpr = bloom_optimal_params(n, target_fpr=0.01)
    bf = SimpleBloom(m, k)
    for i in range(n):
        bf.add(f"key:{i}".encode())

    # Kiểm tra 0% âm tính giả (False Negatives)
    fn = sum(1 for i in range(n) if not bf.might_contain(f"key:{i}".encode()))
    # Đo thực tế dương tính giả trên 50,000 khóa không tồn tại
    trials = 50_000
    fp = sum(1 for i in range(n, n + trials) if bf.might_contain(f"key:{i}".encode()))
    print(f"n={n:,}, target=1% -> m={m:,} bits ({m/8/1024:.2f} KB, {bpk:.2f} bits/key), k={k}")
    print(f"  Lý thuyết FPR = {theo_fpr:.4%} | Thực nghiệm FPR = {fp/trials:.4%} | False Negatives = {fn}")
```

### Thí nghiệm 5: Quan sát Buffer Pool Hit/Read, `O_DIRECT` và Căn chỉnh Bộ nhớ trên Hệ thống Thật

Trên môi trường PostgreSQL hoặc Linux, bạn có thể trực tiếp đo mức độ hiệu quả của Buffer Pool (tỷ lệ trang trúng trên RAM vs trang phải kéo từ đĩa) và kiểm chứng sự tồn tại của cờ `O_DIRECT` trên tệp thiết bị:

```bash
# 1. Kiểm tra thông số block vật lý & logic của ổ đĩa NVMe/SSD trên Linux
lsblk -o NAME,PHY-SEC,LOG-SEC,SCHED,ROTA,DISC-GRAN

# 2. Kiểm tra trong PostgreSQL: xem tỷ lệ Buffer Pool Hit và hành vi đọc trang
psql -d analytics -c "
  EXPLAIN (ANALYZE, BUFFERS, TIMING)
  SELECT customer_id, COUNT(*)
  FROM orders
  WHERE order_id BETWEEN 900000 AND 910000
  GROUP BY customer_id;
"
# Chú ý dòng: Buffers: shared hit=312 read=4 dirtied=0
#  - shared hit: trang tìm thấy ngay trong Shared Buffer Pool (RAM)
#  - shared read: trang phải gọi pread() xuống OS/đĩa để nạp vào Frame mới
```

## 4. Những Hiểu lầm Kinh điển và Lộ trình Đọc

Trước khi bước vào từng lớp cơ chế chi tiết từ Chương 1 đến Chương 6, người mới học kiến trúc nội tại cơ sở dữ liệu thường vướng vào ba ngộ nhận tốn kém nhất ngoài thực tế sản xuất.

:::tip Ba Ngộ nhận Tốn kém nhất của Người mới về Storage Engine
1. **Ngộ nhận 1 — "Chỉ mục (Index) là tốc độ miễn phí":** Nhiều kỹ sư gắn 8–10 chỉ mục B+ Tree lên một bảng ghi dày đặc với niềm tin truy vấn luôn nhanh hơn. Thực tế mỗi `INSERT`, `DELETE` hoặc `UPDATE` làm thay đổi cột chỉ mục buộc hệ thống cập nhật tất cả cây B+ Tree tương ứng — làm **Khuếch đại Ghi (Write Amplification)** tăng theo hệ số tuyến tính số chỉ mục, gây tranh chấp `X-Latch` ở nút lá và đẩy sạch các trang dữ liệu nóng ra khỏi **Buffer Pool** vì RAM phải gánh hàng gigabyte nút chỉ mục. Tệ hơn, nếu truy vấn lọc trúng >15–20% số dòng, **Sequential Scan** tuần tự lại nhanh hơn hẳn **Index Scan** nhảy ngẫu nhiên qua từng trang Heap.

2. **Ngộ nhận 2 — "OS Page Cache thay thế được Buffer Pool của Database":** Hệ điều hành (Linux/Windows) tự động đệm mọi tệp đọc ghi trong RAM rảnh qua OS Page Cache. Nhưng cơ sở dữ liệu không thể giao phó hoàn toàn cho OS vì ba lý do: (a) **Double Buffering** lãng phí gấp đôi RAM khi cùng một trang nằm cả trong Page Cache lẫn Buffer Pool; (b) OS có thể âm thầm xả (writeback) một trang bẩn xuống đĩa **trước khi** bản ghi WAL tương ứng được `fsync()`, phá hủy khả năng phục hồi khi mất điện; và (c) thuật toán thay thế chung của OS không hiểu cấu trúc truy vấn nên dễ bị quét toàn bảng xóa sạch trang nóng. Đó là lý do các engine lớn dùng `O_DIRECT` để tự kiểm soát toàn bộ bộ nhớ đệm.

3. **Ngộ nhận 3 — "Latch và Lock là cùng một thứ":** Dù cùng dịch sang tiếng Việt là "khóa", **Lock** là khóa **logic** mức giao dịch (`Row Lock`, `Table Lock`) giữ suốt thời gian tồn tại của transaction (hàng mili-giây tới nhiều giây) để bảo vệ tính cô lập ACID (`2PL`), chấp nhận **Deadlock** và giải quyết bằng hủy bỏ (`Rollback`) giao dịch; còn **Latch** là khóa **vật lý** mức bộ nhớ (tương đương `RWLock`/`Mutex`/`Spinlock`) bảo vệ tính toàn vẹn con trỏ bên trong một cấu trúc dữ liệu (Frame trong Buffer Pool hoặc trang B+ Tree) chỉ trong vài chục nano-giây và **tuyệt đối không được phép tạo Deadlock** (vì không có cơ chế rollback cho thao tác tách nửa trang bộ nhớ).
:::

Để khai thác tối đa cuốn sách này mà không bị choáng ngợp bởi độ sâu phần cứng và thuật toán, hãy chọn lộ trình đọc phù hợp với vai trò hiện tại của bạn:

:::note Lộ trình Đọc Theo Cấp độ & Mục tiêu Kỹ thuật
- **Nhóm 1 — Kỹ sư Backend / Full-Stack muốn làm chủ Hiệu năng DB (`Ch.00 -> Ch.01 -> Ch.02 -> Ch.04 -> Ch.06 mục 1–3`):** Bắt đầu bằng bức tranh đầu–cuối ở Chương 0, nắm rõ cách trang dữ liệu và B+ Tree vận hành cùng Buffer Pool để giải thích triệt để các chỉ số `EXPLAIN (ANALYZE, BUFFERS)`, lỗi tràn `work_mem`, xung đột khóa dòng và Write Skew.
- **Nhóm 2 — Kỹ sư Hệ thống / Xây dựng Storage Engine mới (`Đọc tuần tự Ch.00 -> Ch.06`):** Đi đầy đủ toàn bộ 7 chương kèm tự tay viết lại các thí nghiệm Python và chạy trọn bộ **3 Interactive Labs** ở Chương 2 (B+ Tree Split & Latch Crabbing), Chương 3 (LSM-Tree Bloom Filter & Compaction) và Chương 6 (ARIES Crash Recovery).
- **Nhóm 3 — Kỹ sư Dữ liệu / OLAP & Kiến trúc sư Đám mây (`Ch.00 -> Ch.01 -> Ch.03 -> Ch.05 -> Ch.06 mục 4`):** Tập trung vào vật lý `O_DIRECT` / `io_uring`, thiết kế LSM-Tree & giả thuyết RUM trong các kho KV/Time-series, động cơ thực thi Vectorized SIMD / JIT (DuckDB, ClickHouse) và kiến trúc tách rời Compute–Storage (Aurora, Neon, Apache Iceberg).
:::
