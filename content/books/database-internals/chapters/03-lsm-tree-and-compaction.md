# Chương 3: Cây LSM-Tree, SSTable, Bloom Filter & Chiến lược Compaction

Nếu B+ Tree tối ưu hóa bằng cách sửa đổi **tại chỗ (Update-in-Place)** trên các trang 4–16 KB cố định, thì nửa còn lại của thế giới cơ sở dữ liệu hiện đại — từ RocksDB, LevelDB, Pebble, Cassandra, ScyllaDB, TiKV tới tầng lưu trữ của CockroachDB — lại chọn một triết lý hoàn toàn trái ngược: **không bao giờ sửa đè dữ liệu cũ trên đĩa**. Mọi lệnh thêm, sửa hay thậm chí xóa đều biến thành một thao tác **ghi nối đuôi tuần tự (Append-Only)** thuần túy.

Chương này giải phẫu kiến trúc **LSM-Tree (Log-Structured Merge-Tree)** từ động lực vật lý băng thông I/O, từng thành phần bên trong đường ghi (`WAL -> MemTable -> Immutable MemTable -> SSTable`), cấu trúc nhị phân của một tệp SSTable kèm **Bloom/Ribbon Filter**, bài toán **Compaction** với **Giả thuyết RUM (Read–Update–Memory)** và những cái bẫy hiệu năng tinh vi của **Tombstones**.

## 1. Động lực của LSM-Tree & Đường ghi Tuần tự (WAL → MemTable → SSTable)

### Lớp 1 — Bài toán & Trực giác thực tế

Hãy tưởng tượng hệ thống giám sát hạ tầng (Telemetry / Time-series) hoặc nhật ký thanh toán phải tiếp nhận **500.000 lệnh ghi mỗi giây** trên tập khóa phân bố ngẫu nhiên lớn hơn nhiều so với RAM. Nếu dùng B+ Tree truyền thống, mỗi khóa mới rơi vào một trang lá khác nhau không nằm sẵn trong Buffer Pool: cơ sở dữ liệu phải thực hiện **Read-Modify-Write** (đọc trang 16 KB từ đĩa -> sửa 100 byte -> ghi trả trang 16 KB + Doublewrite). Toàn bộ băng thông IOPS của ổ NVMe bị bóp nghẹt bởi hàng trăm nghìn lượt nhảy ngẫu nhiên qua lại trên toàn bộ đĩa, làm độ trễ sụp đổ hoàn toàn.

**LSM-Tree** (O'Neil et al., 1996) đảo ngược phương trình đó bằng một quy tắc đơn giản: **chỉ chấp nhận ghi tuần tự ở đường nóng (Write Path), và dồn việc sắp xếp hợp nhất về sau ở luồng nền (Background Compaction)**. Khi bạn cập nhật khóa `user:42 = 900`, LSM-Tree không thèm đi tìm bản cũ `user:42 = 500` nằm ở đâu trên đĩa. Nó chỉ ghi nối đuôi giá trị mới vào bộ nhớ và nhật ký, tin rằng hệ thống đọc sẽ luôn ưu tiên bản ghi mới nhất và quá trình dọn dẹp chạy ngầm sau đó sẽ tự loại bỏ bản ghi cũ.

### Lớp 2 — Giải phẫu Cơ chế: WAL, MemTable (SkipList / ART) & Cấu trúc Nhị phân SSTable

Đường đi của một thao tác `Put(key, value)` hoặc `Delete(key)` trong một động cơ LSM-Tree chuẩn (như RocksDB hoặc Pebble) gồm 4 bước liên hoàn:

```text
  Put(K, V) / Delete(K)
         |
         +---> [1] Append-only WAL (Sequential Disk Write + optional fsync)
         |
         +---> [2] MemTable (In-RAM Sorted Structure: Lock-free SkipList / ART)
                    |  (Khi đạt ngưỡng, ví dụ 64 MB)
                    v
               [3] Immutable MemTable (Read-only, chờ xả nền)
                    |  (Background Flush Thread - ghi tuần tự một mạch!)
                    v
         ===============================================================
         DISK TIERS (Các tệp SSTable bất biến - Sorted String Tables)
         ---------------------------------------------------------------
         Level 0 (L0): [SST_01: a..z] [SST_02: c..x] [SST_03: b..m]  <-- Dải khóa CHỒNG LẤN!
                             |  (Compaction: k-way Merge Sort)
                             v
         Level 1 (L1): [SST_10: a..f] [SST_11: g..p] [SST_12: q..z]  <-- KHÔNG chồng lấn!
                             |  (Dung lượng gấp T=10 lần L1)
                             v
         Level 2 (L2): [SST_20: a..c] [SST_21: d..f] ... [SST_29]    <-- KHÔNG chồng lấn!
```

1. **Write-Ahead Log (WAL):** Ngay lập tức ghi nối đuôi cặp `(SeqNum, OpType, Key, Value)` vào tệp log tuần tự trên đĩa. Nhờ đây nếu máy chủ sập nguồn trước khi MemTable kịp xả xuống đĩa, toàn bộ MemTable sẽ được dựng lại chính xác 100% từ WAL.
2. **MemTable (SkipList hoặc ART):** Trên RAM, các bản ghi được chèn vào một cấu trúc giữ thứ tự khóa — truyền thống nhất là **SkipList** (danh sách liên kết nhiều tầng ngẫu nhiên cho phép chèn **Lock-Free** chỉ bằng phép nguyên tử CAS mà không cần tái cân bằng xoay cây như Red-Black Tree!). Ở các cấu hình tối ưu đọc đơn luồng/prefix, RocksDB còn hỗ trợ `VectorMemTable` hoặc **Adaptive Radix Tree (ART)**. Mỗi bản ghi đều gắn thêm một số thứ tự tăng đơn điệu toàn cục **`SequenceNumber`** để phân biệt phiên bản mới nhất khi cùng một khóa xuất hiện ở nhiều tầng.
3. **Immutable MemTable & Flush:** Ngay khi MemTable đạt giới hạn bộ nhớ (thường 64 MB – 256 MB), động cơ đóng băng nó thành **Immutable MemTable** và mở ngay một MemTable trống mới để không chặn luồng ghi ứng dụng. Một luồng nền sau đó duyệt qua Immutable MemTable (vốn đã được sắp xếp sẵn!) và xả toàn bộ nội dung thành một tệp nhị phân bất biến **SSTable (Sorted String Table)** ở tầng **Level 0 (`L0`)**.
4. **Giải phẫu bên trong một tệp SSTable:** Một tệp SSTable không phải là một mảng thô khổng lồ phải nạp hết vào RAM; nó được chia làm 4 vùng rõ rệt để tối ưu việc đọc đúng 1 khối 4 KB từ đĩa:

```text
+------------------------------------------------------------------------+
|                         CẤU TRÚC TỆP SSTABLE                           |
+------------------------------------------------------------------------+
| [Data Block 0 (4KB-64KB)] : KV đã sắp xếp + Prefix Compression (LZ4)   |
| [Data Block 1 (4KB-64KB)] : KV đã sắp xếp + Restart Points (16 keys)   |
| ...                                                                    |
| [Data Block M]                                                         |
+------------------------------------------------------------------------+
| [Filter Block]            : Bloom Filter hoặc Ribbon Filter            |
|                             (Kiểm tra O(1) khóa có thể nằm trong tệp)  |
+------------------------------------------------------------------------+
| [Index Block]             : [(SeparatorKey_i, BlockHandle(offset, sz))]|
|                             (Tìm nhị phân xác định đúng Data Block i)  |
+------------------------------------------------------------------------+
| [Metaindex & Properties]  : Thống kê số khóa, số tombstone, nén, seqno |
+------------------------------------------------------------------------+
| [Footer (Cố định 48–64B)] : Con trỏ tới Metaindex + Index + Magic Num  |
+------------------------------------------------------------------------+
```

Khi đọc một khóa `K` từ một SSTable trên đĩa: động cơ đọc **Footer** (48 byte cuối tệp) để biết vị trí **Filter Block** và **Index Block** (thường được giữ sẵn trong **Block Cache** trên RAM); kiểm tra **Filter Block** trước — nếu báo "Không có", loại bỏ ngay tệp đó với **0 lần đọc Data Block**; nếu báo "Có thể có", tìm nhị phân trong **Index Block** để xác định chính xác một `BlockHandle(offset, size)` duy nhất rồi đọc đúng 1 Data Block từ đĩa và tìm kiếm bên trong nhờ các Restart Points.

### Lớp 3 — Đánh giá 2026 & Trade-offs: Vì sao Đường Đọc của LSM-Tree Vẫn Cần Cảnh giác?

Dù đường ghi tuần tự của LSM-Tree đạt tốc độ kinh ngạc, nó chuyển gánh nặng sang đường đọc (**Read Path**):
- Vì các tệp SSTable ở **Level 0 (`L0`)** được xả trực tiếp từ từng Immutable MemTable theo thời gian thực, dải khóa của các tệp `L0` **chồng lấn lên nhau** (`SST_01` có `[a..z]`, `SST_02` cũng có `[b..y]`). Khi tra cứu một khóa `K` chưa tìm thấy trong MemTable, bộ đọc bắt buộc phải kiểm tra **TẤT CẢ các tệp ở `L0`** (từ mới nhất đến cũ nhất) rồi mới kiểm tra tối đa **1 tệp ở mỗi tầng `L1, L2, ..., Ln`** (nơi dải khóa không còn chồng lấn).
- Nếu Compaction không theo kịp tốc độ ghi và số tệp `L0` phình lên hàng chục tệp, độ trễ đọc điểm tăng vọt và động cơ buộc phải kích hoạt **Write Stall** (cố tình làm chậm hoặc chặn luồng ghi ứng dụng lại) để bảo vệ hệ thống khỏi sụp đổ đường đọc!

## 2. Bộ lọc Xác suất: Từ Bloom Filter đến Ribbon Filter & Block Cache

### Lớp 1 — Bài toán & Trực giác thực tế

Nếu một cơ sở dữ liệu LSM-Tree chứa 5 tầng (`L0..L4`) với tổng cộng 8 tệp ở `L0` và 4 tầng dưới, một truy vấn `SELECT * FROM users WHERE id = 'khong_ton_tai'` mà không có bộ lọc thì sẽ phải nhảy xuống Index Block + Data Block của **12 tệp SSTable khác nhau** chỉ để kết luận khóa không tồn tại — tốn tới 12 lần I/O NVMe cho một cú trượt! **Bloom Filter** giải quyết triệt để nút cổ chai này bằng cách chỉ tốn ~10 bit trên mỗi khóa trong RAM để loại bỏ tức thì 99% các SSTable không liên quan.

### Lớp 2 — Giải phẫu Cơ chế: Kirsch–Mitzenmacher Bloom Filter & Ribbon Filter

:::concept Toán học Bloom Filter & Tiến hóa sang Ribbon Filter trong RocksDB
Một **Standard Bloom Filter** dùng mảng $m$ bit khởi tạo bằng `0` và $k$ hàm băm độc lập $h_1(x), \dots, h_k(x) \in [0, m)$. Trong thực tế triển khai hiệu năng cao, các engine không chạy $k$ hàm băm băm mật mã đắt đỏ mà dùng kỹ thuật **Double Hashing (Kirsch & Mitzenmacher)**: chỉ băm đúng một lần ra 64-bit hoặc 128-bit (`xxHash64` / `MurmurHash3`), tách thành hai nửa $(h_1, h_2)$ rồi sinh toàn bộ $k$ vị trí bằng:

$$g_i(x) = \left(h_1(x) + i \cdot h_2(x)\right) \bmod m, \quad i = 0, 1, \dots, k-1$$

Với $n$ khóa và tỷ lệ dương tính giả mong muốn $\varepsilon = 0.01$ ($1\%$), chi phí bộ nhớ tối ưu là:
- Số bit trên mỗi khóa: $b = m/n \approx 1.44 \log_2(1/0.01) \approx 9.58 \text{ bits/key}$ (thường làm tròn thành **10 bits/key**, cho $\varepsilon \approx 0.82\%$).
- Số lần thăm dò: $k = \text{round}(10 \cdot \ln 2) = 7$ bit.
- Đặc biệt để tránh 7 lần nhảy Cache Line ngẫu nhiên (7 DRAM misses) khi tra cứu một khóa, RocksDB dùng **Cache-Local / Blocked Bloom Filter**: ép cả $k$ vị trí bit của một khóa rơi vào **cùng một CPU Cache Line 64 byte (512 bit)** duy nhất! Chi phí tra cứu hạ từ 7 lần chạm RAM xuống còn đúng **1 Cache Line duy nhất** (đánh đổi tăng nhẹ tỷ lệ dương tính giả khoảng 0.2%).

**Bước tiến sang Ribbon Filter (2021–2026):** Do SSTable là tệp bất biến (không bao giờ chèn thêm khóa sau khi ghi xong!), ta không cần khả năng thêm động của Bloom Filter. **Ribbon Filter** (Rapid Incremental Boolean Banding ON-the-fly, mặc định trong RocksDB cho tầng đáy) mã hóa dấu vân tay khóa thành một hệ phương trình tuyến tính trên trường $\mathbb{F}_2$ dạng ma trận dải hẹp (*ribbon width* $w = 64$ hoặc $128$ bit) giải bằng phép khử Gauss siêu tốc. Kết quả giữ nguyên $\varepsilon = 1\%$ nhưng chỉ tốn **~7.0–7.3 bits/key** (tiết kiệm **27%–30% RAM** quý giá trên các máy chủ chứa hàng chục terabyte SSTable!).
:::

Đoạn mã Python sau minh họa cách dựng một **SSTable Mini-Engine** đầy đủ kiểm chứng quá trình băm **Kirsch–Mitzenmacher**, ghi Filter Block + Index Block + Data Block và đo chính xác số lần đọc đĩa tiết kiệm được khi tra cứu các khóa tồn tại lẫn không tồn tại:

```python
# lsm_sstable_bloom_sim.py — python3 lsm_sstable_bloom_sim.py
import hashlib
import math


class DoubleHashBloom:
    def __init__(self, keys: list[bytes], bits_per_key: int = 10):
        self.n = max(1, len(keys))
        self.m = self.n * bits_per_key
        self.k = max(1, round(bits_per_key * math.log(2)))
        self.bitset = bytearray((self.m + 7) // 8)
        for key in keys:
            for pos in self._positions(key):
                self.bitset[pos >> 3] |= (1 << (pos & 7))

    def _positions(self, key: bytes) -> list[int]:
        h = hashlib.blake2b(key, digest_size=16).digest()
        h1 = int.from_bytes(h[:8], "little")
        h2 = int.from_bytes(h[8:], "little") | 1
        return [(h1 + i * h2) % self.m for i in range(self.k)]

    def may_contain(self, key: bytes) -> tuple[bool, list[int]]:
        positions = self._positions(key)
        hit = all((self.bitset[p >> 3] >> (p & 7)) & 1 for p in positions)
        return hit, positions


class MiniSSTable:
    def __init__(self, name: str, sorted_kv: list[tuple[str, str]], block_size: int = 4):
        self.name = name
        self.data_blocks: list[list[tuple[str, str]]] = []
        self.index_block: list[tuple[str, int]] = []  # (first_key_of_block, block_idx)
        for i in range(0, len(sorted_kv), block_size):
            blk = sorted_kv[i:i + block_size]
            self.index_block.append((blk[0][0], len(self.data_blocks)))
            self.data_blocks.append(blk)
        self.bloom = DoubleHashBloom([k.encode() for k, _ in sorted_kv], bits_per_key=10)

    def lookup(self, key: str) -> tuple[str | None, dict]:
        hit, positions = self.bloom.may_contain(key.encode())
        if not hit:
            return None, {"bloom": "MISS", "disk_block_reads": 0, "positions": positions}
        # Tìm kiếm nhị phân trong Index Block để xác định đúng 1 Data Block
        lo, hi, target_blk = 0, len(self.index_block) - 1, -1
        while lo <= hi:
            mid = (lo + hi) // 2
            if self.index_block[mid][0] <= key:
                target_blk = self.index_block[mid][1]
                lo = mid + 1
            else:
                hi = mid - 1
        if target_blk < 0:
            return None, {"bloom": "FALSE_POSITIVE(before_min)", "disk_block_reads": 0, "positions": positions}
        for k, v in self.data_blocks[target_blk]:
            if k == key:
                return v, {"bloom": "HIT", "disk_block_reads": 1, "block_idx": target_blk}
        return None, {"bloom": "FALSE_POSITIVE", "disk_block_reads": 1, "block_idx": target_blk}


if __name__ == "__main__":
    kv = [(f"k:{i:04d}", f"val_{i}") for i in range(0, 400, 2)]  # chỉ chứa các số chẵn k:0000, k:0002...
    sst = MiniSSTable("L2_0042.sst", kv, block_size=8)
    print("Tìm khóa có thật k:0148 ->", sst.lookup("k:0148"))
    misses = [sst.lookup(f"k:{i:04d}")[1]["disk_block_reads"] for i in range(1, 400, 2)]
    print(f"Tìm 200 khóa KHÔNG tồn tại (lẻ): tổng Data Block phải đọc = {sum(misses)}/200 "
          f"(tiết kiệm {100 - sum(misses)/200*100:.1f}% I/O đĩa!)")
```

### Lớp 3 — Đánh giá 2026 & Trade-offs: Vì sao không gắn Bloom Filter lên tầng `Lmax` cuối cùng (hoặc ngược lại)?

Một chi tiết tinh chỉnh sản xuất cực kỳ quan trọng trong RocksDB (`optimize_filters_for_hits`): nếu dữ liệu tải thực tế hầu hết tra cứu các khóa **có tồn tại** (ví dụ tỷ lệ hit > 90%), tầng cuối cùng `Lmax` chứa 90% tổng dung lượng dữ liệu toàn DB! Giữ Bloom Filter cho tầng đáy có thể ngốn tới 90% tổng RAM dành cho bộ lọc chỉ để... xác nhận 90% là "có thể có mặt" rồi cuối cùng vẫn phải đọc Data Block từ đĩa! Trong trường hợp đó, tắt Bloom Filter ở tầng đáy (nhưng luôn bật ở `L0..L(max-1)`!) tiết kiệm tới 90% RAM bộ lọc mà chỉ tăng nhẹ chi phí cho các truy vấn hụt (miss). Ngược lại, nếu workload hay tra cứu khóa không tồn tại (như bộ lọc chống gian lận, check ID mới), giữ **Ribbon Filter** trên toàn bộ mọi tầng bao gồm cả tầng đáy là bắt buộc.

## 3. Chiến lược Compaction & Giả thuyết RUM (`Size-Tiered` vs `Leveled` vs `FIFO`)

### Lớp 1 — Bài toán & Trực giác thực tế

Nếu ta cứ xả mãi các SSTable mới xuống đĩa mà không bao giờ gộp chúng lại, hai thảm họa sẽ xảy ra: (1) một khóa bị sửa 100 lần sẽ chiếm 100 bản sao chết rải rác khắp các tệp (lãng phí dung lượng đĩa khủng khiếp); và (2) tốc độ đọc suy giảm dần vì phải lục tìm qua hàng nghìn tệp. Tiến trình nền giải quyết vấn đề này là **Compaction** — chạy thuật toán **$k$-way Merge Sort** lấy một tập SSTable làm đầu vào, trộn chúng theo thứ tự khóa, chỉ giữ lại bản ghi có `SequenceNumber` mới nhất (và vứt bỏ cặp khóa + Tombstone cũ khi đủ điều kiện), rồi ghi ra các SSTable mới sạch sẽ.

Nhưng câu hỏi quyết định toàn bộ hiệu năng của một LSM-Tree là: **Khi nào nên gộp, và gộp những tệp nào?** Mỗi chiến lược gộp lại đánh đổi ba đại lượng xung khắc nhau không thể tối ưu đồng thời.

### Lớp 2 — Giải phẫu Cơ chế: Giả thuyết RUM & Ba Chiến lược Compaction

:::concept Giả thuyết RUM (Read – Update – Memory Conjecture)
Năm 2016, nhóm nghiên cứu tại Harvard DASlab (Athanassoulis et al.) phát biểu **Giả thuyết RUM**: mọi cấu trúc dữ liệu đều bị ràng buộc bởi một tam giác đánh đổi gồm ba hệ số khuếch đại:
1. **Read Amplification (RA):** Số byte / số I/O đĩa phải đọc để trả lời một truy vấn logic (hoặc số lượng tầng/tệp phải kiểm tra).
2. **Write / Update Amplification (WA):** Tỷ lệ tổng số byte ghi xuống bộ lưu trữ vật lý chia cho tổng số byte ứng dụng gửi ghi vào logic.
3. **Space / Memory Amplification (SA):** Tỷ lệ tổng dung lượng đĩa (hoặc RAM) bị chiếm giữ thực tế chia cho dung lượng dữ liệu logic sạch (không trùng lặp, không rác).

**Định luật RUM:** Bạn có thể tối ưu tối đa **2 trong 3 trục** (`RA`, `WA`, `SA`), nhưng việc hạ thấp 2 trục đó tất yếu sẽ đẩy trục thứ 3 tăng vọt!
:::

Trên nền tảng Giả thuyết RUM, ba chiến lược Compaction chủ đạo giải quyết ba góc khác nhau của tam giác đánh đổi:

```text
[1] SIZE-TIERED COMPACTION (STCS - Cassandra, RocksDB Universal)
    Nguyên lý: Gom T tệp CÙNG KÍCH THƯỚC (ví dụ 4 tệp 64MB) -> gộp thành 1 tệp 256MB.
    L0: [64][64][64][64] --merge--> L1: [256] [256] [256] [256] --merge--> L2: [1GB]
    + WA CỰC THẤP (~4–10x): Mỗi bản ghi chỉ bị chép lại 1 lần mỗi khi nhảy cấp kích thước.
    - SA CỰC CAO (2.0x+): Trong lúc gộp tầng đáy 500GB, PHẢI giữ song song cả bản cũ 500GB
      lẫn bản mới 500GB trên đĩa => bắt buộc chừa trống 50% SSD!
    - RA CAO: Trong cùng một tầng vẫn có T tệp chồng lấn dải khóa nhau!

[2] LEVELED COMPACTION (LCS - RocksDB/LevelDB/Pebble mặc định)
    Nguyên lý: Mỗi tầng L_i có trần dung lượng gấp T lần L_{i-1} (thường T = 10), chia thành
               các SSTable kích thước cố định (64MB) có dải khóa HOÀN TOÀN KHÔNG CHỒNG LẤN.
    L1 (10MB):  [a..f] [g..p] [q..z]
    L2 (100MB): [a..b][c..d][e..f] [g..j] ...  (Khi L1 vượt 10MB, chọn 1 tệp [g..p] + các tệp
                                                 L2 giao với [g..p] -> merge viết lại xuống L2!)
    + SA CỰC THẤP (~1.11x): 90% dữ liệu nằm ở tầng đáy Lmax, chỉ có ~10% dữ liệu trùng nằm ở các
      tầng trên; không gian trống tạm trong lúc gộp chỉ tốn kích thước vài tệp 64MB!
    + RA THẤP: Tối đa 1 tệp/tầng (từ L1 trở đi), Bloom Filter dễ dàng loại trừ.
    - WA CAO NHẤT (~15–30x): Một tệp 64MB ở L_i giao với ~10 tệp ở L_{i+1}, mỗi lần đẩy xuống
      phải đọc & viết lại tới 11 tệp (hệ số T lần)!

[3] FIFO COMPACTION (RocksDB Time-Series / Cache TTL)
    Nguyên lý: KHÔNG BAO GIỜ merge dữ liệu! Đưa mọi tệp vào hàng đợi, khi tổng dung lượng vượt
               ngưỡng trần -> xóa thẳng tay các tệp SSTable cũ nhất!
    + WA TIỆM CẬN 1.0x (nhanh tuyệt đối cho ghi).
    - Chỉ dùng khi dữ liệu có thời hạn sống (TTL) và chấp nhận mất dữ liệu cũ hơn T giờ.
```

Đoạn mã Python sau tính chính xác hệ số khuếch đại (**WA, SA, RA**) cho cùng một lượng dữ liệu đầu vào `100 GB` giữa **Leveled Compaction** và **Size-Tiered Compaction** (với fanout $T=10$ và $T=4$):

```python
# compaction_rum_calc.py — python3 compaction_rum_calc.py
import math


def simulate_rum(logical_data_gb: float = 100.0, memtable_gb: float = 0.064, ratio_t: int = 10):
    levels = math.ceil(math.log(logical_data_gb / memtable_gb, ratio_t))
    # 1. Leveled Compaction (LCS)
    # Tỷ lệ không gian bị chiếm bởi các tầng trên so với tầng đáy: sum(1/T^i) ~ 1 / (T - 1)
    leveled_sa = 1.0 + 1.0 / (ratio_t - 1)
    # Write Amp lý thuyết: WAL (1) + Flush L0 (1) + gộp xuống từng tầng (mỗi tầng chạm ~T tệp tầng dưới)
    leveled_wa = 1.0 + 1.0 + levels * ratio_t * 0.65  # ~0.65 factor thực tế khi phân phối đều (thường 15-25x)
    leveled_ra_worst = 4 + levels  # giả sử L0 có 4 tệp chồng lấn + 1 tệp mỗi tầng L1..Ln

    # 2. Size-Tiered Compaction (STCS, thường dùng T=4)
    st_t = 4
    st_levels = math.ceil(math.log(logical_data_gb / memtable_gb, st_t))
    st_wa = 1.0 + 1.0 + st_levels * 1.0  # mỗi tệp chỉ bị đọc/viết 1 lần để lên tier mới
    st_sa_worst = 2.0 + 0.35  # cần 2x dung lượng lúc gộp tầng lớn nhất + trùng lặp giữa các tier
    st_ra_worst = st_t * st_levels  # mỗi tier có tối đa st_t run chồng lấn nhau

    print(f"Dữ liệu logic = {logical_data_gb} GB | MemTable = {memtable_gb*1024:.0f} MB:")
    print(f"  [Leveled T={ratio_t}, {levels} tầng] -> WA ≈ {leveled_wa:.1f}x | SA ≈ {leveled_sa:.2f}x | Worst-case SST checks (no Bloom) = {leveled_ra_worst}")
    print(f"  [Size-Tiered T={st_t}, {st_levels} tầng] -> WA ≈ {st_wa:.1f}x | SA(peak) ≈ {st_sa_worst:.2f}x | Worst-case SST checks (no Bloom) = {st_ra_worst}")


if __name__ == "__main__":
    simulate_rum()
```

### Lớp 3 — Đánh giá 2026 & Trade-offs: Hybrid Tiered+Leveled & Rate Limiting

Trong thực tế năm 2026, ranh giới giữa Size-Tiered và Leveled đã được pha trộn khéo léo: các engine hiện đại (như CockroachDB **Pebble** và **RocksDB Universal/FIFO+Leveled**) thường dùng chính sách lai — cho phép các tầng trên gần `L0` gộp theo kiểu **Tiered** để hấp thụ các đợt ghi dồn dập mà không chặn luồng ghi, trong khi các tầng dưới lớn hơn dùng **Leveled** để giữ `Space Amplification ~1.1x`. Quan trọng không kém, mọi triển khai production đều phải cấu hình **Compaction Rate Limiter** (giới hạn băng thông ghi nền của Compaction ở mức 30%–50% băng thông SSD) để không xảy ra hiện tượng Compaction chiếm hết hàng đợi NVMe làm độ trễ truy vấn đọc của người dùng vọt từ 1 ms lên 200 ms.

## 4. Cạm bẫy Tombstones, Range Tombstones & Kỹ thuật Tách Key-Value

### Lớp 1 — Bài toán & Trực giác thực tế

Một câu chuyện kinh hoàng có thật thường xuyên xảy ra trên hệ thống dùng LSM-Tree (Cassandra, RocksDB): một đội ngũ kỹ sư dùng bảng như một hàng đợi tác vụ — chèn 10 triệu bản ghi, xử lý xong rồi chạy lệnh `DELETE` xóa sạch 9.999.000 bản ghi đầu tiên. Sau khi xóa xong, chỉ còn đúng 1.000 bản ghi sống, nhưng khi ứng dụng chạy truy vấn `SELECT * FROM queue LIMIT 10`, câu lệnh **treo hàng chục giây** và gây tràn Timeout toàn hệ thống!

Nguyên nhân là vì **lệnh `DELETE` trong LSM-Tree không hề xóa bất kỳ dữ liệu nào ngay lập tức — nó thực chất lại là một lệnh GHI thêm một bản ghi đặc biệt gọi là Tombstone (Bia mộ)**!

### Lớp 2 — Giải phẫu Cơ chế: Point Tombstone Tsunami & Range Tombstone

Khi ứng dụng gọi `Delete("k:00001")`, LSM-Tree ghi một **Point Tombstone** `("k:00001", TOMBSTONE, seq=500)` vào MemTable, rồi xả xuống `L0` hoặc `L1`. Bản ghi thật `("k:00001", payload, seq=120)` vẫn nằm nguyên ở tầng đáy `L4`! Một Point Tombstone chỉ được phép vứt bỏ vĩnh viễn khi Compaction đẩy nó chạm tới tận tầng sâu nhất có thể chứa dữ liệu cũ của khóa đó (**Bottommost Level** — vì nếu vứt Tombstone ở tầng `L2` trong khi bản ghi cũ vẫn nằm ở `L4`, dữ liệu đã xóa sẽ đột nhiên "đội mồ sống dậy" từ `L4`!).

Khi có 9.999.000 Point Tombstones nằm ở `L0`/`L1` trong khi bản ghi sống đầu tiên nằm ở `k:9999000`:
- Một **truy vấn điểm** (`Get("k:00001")`) không bị chậm lắm vì nó gặp Tombstone ngay ở `L1` là dừng.
- Nhưng một **truy vấn quét dải** (`SeekToFirst()` + `Next()` tìm 10 khóa sống đầu tiên) biến thành thảm họa (**Tombstone Tsunami**): Bộ lặp hợp nhất (`MergingIterator`) phải đọc và giải mã lần lượt cả **9.999.000 bia mộ** từ `k:0000001` đến `k:9999000` chỉ để bỏ qua chúng trước khi chạm được vào khóa sống đầu tiên!

Để triệt tiêu thảm họa này, RocksDB và Pebble hỗ trợ **Range Tombstone (`DeleteRange(start_key, end_key)`)**: thay vì ghi 10 triệu bản ghi xóa lẻ tẻ, hệ thống chỉ ghi **1 bản ghi bia mộ khoảng duy nhất** `[k:0000000, k:9999000)` vào một khối riêng (**Range Deletion Block**) trong SSTable. Khi `MergingIterator` quét qua dải này, nó đọc ranh giới của Range Tombstone và **nhảy vọt một phát (Seek)** qua toàn bộ 9.999.000 khóa bị che khuất chỉ trong 1 bước! Tuy nhiên, nếu dữ liệu bị xóa lắt nhắt bằng Point Delete thay vì `DeleteRange`, kỹ thuật phòng thủ duy nhất trong các engine năm 2026 là theo dõi **tỷ lệ Tombstone trong từng SSTable** để tự động kích hoạt **Tombstone-Triggered Compaction** đẩy nhanh các tệp nhiều rác xuống tầng đáy.

### Lớp 3 — Đánh giá 2026 & Trade-offs: WiscKey / RocksDB BlobDB & Object-Store LSM

:::modern2026 Tiến hóa LSM-Tree 2026: Ribbon Filter, BlobDB (WiscKey) & SlateDB trên S3 | status=evolved
Kiến trúc LSM-Tree năm 2026 giải quyết triệt để hai điểm yếu kinh điển về bộ nhớ bộ lọc và khuếch đại ghi giá trị lớn:
1. **Ribbon Filter thay thế Bloom Filter ở tầng đáy:** Giúp giữ nguyên tỷ lệ dương tính giả 1% trong khi tiết kiệm ~27%–30% RAM trên các nút lưu trữ dung lượng hàng chục terabyte.
2. **Key-Value Separation (WiscKey / RocksDB BlobDB):** Khi Value vượt quá ngưỡng (ví dụ 512–1024 byte — phổ biến với JSON, tài liệu và Vector Embeddings), Value được ghi nối đuôi một lần duy nhất vào tệp **vLog / Blob File**, còn cây LSM **chỉ lưu `(Key, ValuePointer(BlobFileID, Offset, Length))`**. Nhờ kích thước mục trong LSM thu nhỏ chỉ còn ~24–40 byte, cây LSM nhỏ hơn 10×–50× và Compaction không bao giờ chép lại Value lớn — hạ WAF xuống gần mức tối thiểu lý thuyết!
3. **Object-Store Native LSM (SlateDB):** Tận dụng tính bất biến của tệp SSTable để xả thẳng lên S3 Object Storage (chịu lỗi đa vùng khả dụng với độ bền 11 số 9), kết hợp NVMe SSD cục bộ làm lớp đệm đọc nóng.
:::

Điểm yếu lớn thứ hai của LSM-Tree truyền thống là khi kích thước **Value** lớn (ví dụ 1 KB – 16 KB, phổ biến ở kho lưu JSON, ảnh đại diện nhỏ, hoặc Vector Embeddings 1536 chiều). Vì Key và Value nằm chung bên trong SSTable, mỗi lần Compaction ở mức Leveled với WAF = 20× buộc SSD phải đọc và ghi lại cả phần Value 4 KB khổng lồ suốt 20 lần — cực kỳ lãng phí băng thông SSD và CPU nén/giải nén!

Kiến trúc đột phá **WiscKey** (Lu et al., FAST '16, được thương mại hóa rộng rãi thành **RocksDB BlobDB** và **BadgerDB**) giải quyết triệt để vấn đề này bằng **Key-Value Separation**:
1. Khi Value nhỏ hơn ngưỡng (ví dụ `< 1 KB`), lưu trực tiếp trong SSTable bình thường để bảo toàn tốc độ quét dải.
2. Khi Value lớn hơn ngưỡng, Value được ghi nối đuôi một lần duy nhất vào một tệp riêng gọi là **vLog / Blob File**, còn bên trong LSM-Tree SSTable **chỉ lưu `(Key, ValuePointer(BlobFileID, Offset, Length))`**.
3. Nhờ kích thước mỗi mục trong LSM-Tree thu nhỏ chỉ còn ~24–40 byte, toàn bộ cây LSM-Tree thu gọn nhỏ hơn **10×–50×** — thường nằm gọn luôn trong RAM, đồng thời chi phí Compaction chỉ phải sắp xếp lại các khóa nhỏ mà **không bao giờ chạm vào các Value lớn trong Blob File** (chỉ định kỳ chạy Blob GC rất nhẹ khi tỷ lệ rác vượt ngưỡng)! Đổi lại, một lượt quét dải trả về cả Value lớn sẽ tốn thêm một lần đọc ngẫu nhiên vào Blob File — hoàn toàn xứng đáng trên SSD NVMe với độ song song I/O cao hoặc `io_uring`.
