# Chương 4: Quản lý Buffer Pool, Chính sách Thay thế & Đồng bộ Đĩa

Dù dữ liệu bền vững nằm trên ổ NVMe ở dạng Slotted Page (Chương 1) hay các nút cây B+ Tree (Chương 2), **mọi thao tác đọc và ghi của hệ quản trị cơ sở dữ liệu đều KHÔNG bao giờ diễn ra trực tiếp trên đĩa**. Toàn bộ bộ máy thực thi chỉ làm việc với các bản sao trang nhớ nằm trong một vùng RAM khổng lồ được DBMS tự cấp phát và kiểm soát toàn quyền: **Buffer Pool**.

Chất lượng của **Buffer Pool Manager (BPM)** quyết định trực tiếp tỷ lệ **Buffer Hit Ratio** (99% vs 85% có thể khiến tốc độ truy vấn chênh nhau 50 lần!), khả năng chống chọi với các câu lệnh quét bảng lớn bất ngờ và sự ổn định của độ trễ đuôi khi hệ thống xả trang bẩn xuống đĩa. Chương này giải phẫu cấu trúc dữ liệu nội bộ của BPM, cuộc tiến hóa từ **LRU** sang **Clock**, **`LRU-K` (`LRU-2`)**, **`2Q`** và **`S3-FIFO`**, chiến lược xả nền **Background Flushing / Checkpoint Pacing**, và kỹ thuật **Pointer Swizzling** năm 2026.

## 1. Giải phẫu Buffer Pool Manager: Frame Table, Page Table & Pin Count

### Lớp 1 — Bài toán & Trực giác thực tế

Giả sử cơ sở dữ liệu của bạn lưu 500 GB dữ liệu (tương đương 32.000.000 trang kích thước 16 KB), nhưng máy chủ chỉ có 64 GB RAM dành cho **Buffer Pool** (tương đương đúng 4.194.304 khe chứa trang cố định). Khi hàng trăm luồng truy vấn đồng thời gửi yêu cầu *"Cho tôi trang số #1,842,019"* và *"Cho tôi trang số #912"*, BPM phải giải quyết cùng lúc bốn bài toán:
1. Làm sao biết trong tích tắc trang `#1,842,019` đang nằm sẵn ở khe RAM nào (Hit) hay vẫn đang nằm ngoài đĩa (Miss)?
2. Nếu trang chưa có trong RAM mà cả 4 triệu khe đều đã kín, làm sao chọn được một khe nạn nhân để đuổi đi mà **không vô tình giật trang khỏi tay một luồng khác đang đọc dở**?
3. Nếu trang nạn nhân đã bị sửa đổi trong RAM mà chưa kịp ghi xuống đĩa, phải xử lý trình tự ghi ra sao để không vi phạm bất biến WAL?
4. Làm sao cho hàng trăm nhân CPU tra cứu Buffer Pool song song mà không biến bảng ánh xạ thành nút cổ chai khóa mutex?

### Lớp 2 — Giải phẫu Cơ chế: Phân tách Ba Cấu trúc Dữ liệu Cốt lõi

Bên trong mỗi Storage Engine truyền thống (PostgreSQL `shared_buffers`, MySQL InnoDB `innodb_buffer_pool`, SQLite `pcache`, CMU BusTub), Buffer Pool được tổ chức từ ba thành phần tách biệt:

```text
+-------------------------------------------------------------------------+
|                    BUFFER POOL MANAGER (RAM User Space)                 |
+-------------------------------------------------------------------------+
| [1] Page Table (Concurrent Hash Map / Striped Locks)                    |
|     Ánh xạ: PageID (tệp + số trang đĩa)  --->  FrameID (chỉ số 0..N-1)  |
|       Page(tbl=1, pg=42)   ---> Frame #3                                |
|       Page(tbl=1, pg=9001) ---> Frame #0                                |
|       (Chú ý: KHÔNG nhầm với Page Directory ở đĩa!)                     |
+-------------------------------------------------------------------------+
| [2] Frame Metadata Table (Mảng cấu trúc metadata kích thước N)          |
|   Frame #0: page_id=(1,9001) | pin_count=2 | is_dirty=1 | frame_latch   |
|   Frame #1: page_id=INVALID  | pin_count=0 | is_dirty=0 | (Free List)   |
|   Frame #2: page_id=(1,15)   | pin_count=0 | is_dirty=0 | (Evictable!)  |
|   Frame #3: page_id=(1,42)   | pin_count=1 | is_dirty=0 | frame_latch   |
+-------------------------------------------------------------------------+
| [3] Buffer Frames Pool (Vùng nhớ liên tục N x PageSize, căn chỉnh 4KB)  |
|   [Frame #0: 16KB][Frame #1: 16KB][Frame #2: 16KB][Frame #3: 16KB]...    |
+-------------------------------------------------------------------------+
```

Ba bất biến sống còn chi phối vòng đời mỗi trang trong Buffer Pool:

:::concept Vòng đời Trang trong Buffer Pool: Pin Count, Dirty Flag & Luật WAL
1. **`Page Directory` vs `Page Table`:** Đừng bao giờ nhầm lẫn hai khái niệm này! **Page Directory** là cấu trúc **bền vững trên đĩa** ánh xạ `PageID -> FileOffset` (ví dụ trong tệp Heap để biết trang nằm ở byte nào); trong khi **Page Table** là bảng băm **tạm thời trong RAM** chỉ dùng để biết `PageID` hiện có đang nằm tại `FrameID` nào trong Buffer Pool hay không.
2. **`Pin Count` (Tham chiếu Ghim trang):** Mỗi khi một luồng gọi `FetchPage(page_id)` (hoặc `PinPage`), BPM tăng `frame.pin_count += 1` (phép nguyên tử hoặc dưới latch). Trong suốt thời gian luồng đó đọc hoặc sửa trang (và giữ `S-Latch`/`X-Latch` trên nội dung trang), `pin_count >= 1`. **Quy tắc thép:** Bộ thay thế (**Replacer**) **TUYỆT ĐỐI KHÔNG BAO GIỜ được phép đuổi (evict) bất kỳ Frame nào có `pin_count > 0`**. Chỉ khi luồng dùng xong gọi `UnpinPage(page_id, is_dirty)`, `pin_count` giảm về `0` thì Frame đó mới trở thành ứng viên có thể bị thay thế (lưu ý: `pin_count == 0` **không có nghĩa là trang bị xóa ngay lập tức**, nó vẫn nằm nguyên ở đó để các truy vấn sau hưởng Hit cho tới khi bị đuổi thật!). Nếu tất cả các Frame đều có `pin_count > 0` (ví dụ một truy vấn tệ giữ quá nhiều trang cùng lúc), BPM không tìm được nạn nhân và buộc phải báo lỗi hết bộ nhớ đệm.
3. **`Dirty Flag` & Ràng buộc Xả đĩa:** Khi bất kỳ luồng nào sửa nội dung một trang trong RAM, lúc gọi `UnpinPage` nó phải truyền cờ `is_dirty = true`. Khi BPM buộc phải đuổi một Frame sạch (`is_dirty == false`), nó chỉ việc xóa mục cũ khỏi Page Table và nạp đè trang mới vào Frame đó (tốn **0 lần ghi đĩa**). Nhưng nếu Frame nạn nhân bị bẩn (`is_dirty == true`), BPM bắt buộc phải kiểm tra `frame.pageLSN <= flushed_wal_lsn` (ép xả WAL nếu cần theo luật WAL), ghi trang bẩn đó xuống đĩa (Flush), rồi mới được nạp trang mới vào. Đây là lý do một lệnh `SELECT` đọc dữ liệu mới lại có thể chạy chậm bất thường nếu nó phải chờ đuổi và xả một trang bẩn ra đĩa!
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs: Partitioned Buffer Pool & Cache Line Alignment

Trên máy chủ 64–128 nhân CPU năm 2026, nếu toàn bộ Buffer Pool dùng chung một **Hash Table Latch** và một **Replacer Mutex** duy nhất, các nhân CPU sẽ đốt 70% thời gian chờ khóa lẫn nhau ngay cả khi tỷ lệ Hit đạt 99.9%. Để xóa bỏ tranh chấp khóa toàn cục:
- **MySQL InnoDB** chia Buffer Pool thành nhiều **Buffer Pool Instances** độc lập (ví dụ 8–64 instances, mỗi instance có Page Table hash và danh sách LRU/Mutex riêng, định tuyến bằng `hash(PageID) % num_instances`).
- **PostgreSQL** tách bảng băm `SharedBufLookup` thành **128 phân vùng khóa riêng biệt (`NUM_BUFFER_PARTITIONS`)** để 128 luồng tra cứu các trang khác nhau không bao giờ đụng khóa hash map; đồng thời dùng `pg_atomic_uint32` cho `state` (gộp `pin_count`, `usage_count`, `flags` vào đúng một từ 32-bit để cập nhật lock-free bằng vòng lặp `CAS`).

## 2. Chính sách Thay thế Bộ đệm: Từ Bẫy LRU đến Clock, `LRU-K`, `2Q` & `S3-FIFO`

### Lớp 1 — Bài toán & Trực giác thực tế: Thảm họa Sequential Flooding

Thuật toán **LRU (Least Recently Used)** là lựa chọn trực giác đầu tiên của mọi sinh viên khi làm Buffer Pool: cứ theo dõi thời điểm chạm gần nhất, khi thiếu chỗ thì đuổi trang "lâu không có ai đụng tới nhất". Thực tế, LRU thuần túy mang hai khuyết tật chí mạng trong cơ sở dữ liệu:

1. **Sequential Flooding (Ngập lụt Tuần tự / Scan Pollution):** Giả sử Buffer Pool đang giữ 100.000 trang nóng của bảng `users` và nút gốc cây B+ Tree có tần suất truy cập hàng chục nghìn lần/giây. Đột nhiên có một báo cáo chạy `SELECT COUNT(*) FROM huge_logs` quét tuần tự qua 500.000 trang log lịch sử — mỗi trang chỉ được đọc **đúng 1 lần duy nhất** rồi không bao giờ dùng lại nữa! Trong LRU thuần túy, mỗi trang `huge_logs` mới vào lại được gắn nhãn *"Vừa mới dùng xong (MRU)"*, đẩy lùi toàn bộ 100.000 trang nóng thực sự xuống đáy danh sách rồi **tống cổ sạch khỏi RAM**! Ngay khi câu lệnh báo cáo kết thúc, toàn bộ hệ thống OLTP sụp đổ với tỷ lệ Cache Hit tụt về gần 0%!
2. **Tranh chấp Khóa trên Mỗi lần Hit (Lock Contention):** Để duy trì thứ tự LRU chính xác bằng danh sách liên kết đôi, ngay cả khi trang đã nằm sẵn trong RAM (Buffer Hit), luồng đọc vẫn phải **xin khóa độc quyền (Mutex)** để ngắt nút đó khỏi giữa danh sách và nối lên đầu danh sách — biến thao tác đọc song song thành tuần tự hóa trên một Mutex!

### Lớp 2 — Giải phẫu Cơ chế: Clock, `LRU-K` (`LRU-2`), `2Q` và `S3-FIFO`

Để khắc phục đồng thời cả hai nhược điểm trên, ngành cơ sở dữ liệu phát triển bốn thuật toán thay thế kinh điển và hiện đại:

```text
[1] CLOCK / SECOND-CHANCE (PostgreSQL Clock-Sweep dùng usage_count 0..5)
      Frame 0 [ref=1] -> Frame 1 [ref=0] -> Frame 2 [ref=1] -> ... (vòng tròn)
                         ^ Kim đồng hồ quét:
                           - Nếu ref > 0: giảm ref (hoặc về 0), tiến kim sang ô kế.
                           - Nếu ref == 0 (và pin_count == 0): ĐUỔI Ô NÀY!
      => Chỉ cập nhật 1 bit/counter nguyên tử khi Hit, KHÔNG CẦN khóa danh sách!

[2] LRU-K (LRU-2 — O'Neil et al., chuẩn CMU 15-445 / Tương đương InnoDB Midpoint)
      Theo dõi K dấu thời gian truy cập gần nhất của mỗi Frame (K=2).
      Khoảng cách ngược K (Backward K-distance) = now - timestamp_của_lần_chạm_thứ_K_trước.
      - Nếu trang mới chạm đúng 1 lần -> K-distance = +INFINITY!
      => Khi cần đuổi: ưu tiên đuổi các trang có K-distance = +INFINITY (chỉ mới đọc 1 lần),
         nhờ đó trang quét tuần tự bị đuổi ngay lập tức mà KHÔNG động chạm tới trang nóng!

[3] 2Q (Two-Queue — Johnson & Shasha) & MySQL InnoDB Young/Old Sublist
      Chia đệm thành 2 vùng: Vùng A1in (FIFO cho trang mới đọc lần đầu, ~25-37% pool)
      và Vùng Am (LRU cho trang nóng). Trang mới vào A1in; chỉ khi được truy cập LẠI
      lần thứ 2 (hoặc sau 1 khoảng thời gian old_blocks_time như InnoDB) mới được thăng hạng sang Am!

[4] S3-FIFO (Yang et al., SOSP 2023 / 2025-2026) — 3 Hàng đợi FIFO Tĩnh + Ghost Queue
      - Small FIFO (10%): Nhận mọi trang mới. Khi đầy: nếu freq > 0 -> thăng hạng lên Main;
        nếu freq == 0 -> Đuổi & đẩy ID vào Ghost!
      - Main FIFO (90%): Giữ trang nóng. Khi đầy: nếu freq > 0 -> giảm freq, đẩy lại cuối Main;
        nếu freq == 0 -> Đuổi!
      - Ghost FIFO (lưu metadata ID, 0 byte data): Nếu trang vừa bị đuổi từ Small mà bị truy cập
        lại nhanh chóng (Ghost Hit) -> nạp thẳng vào Main FIFO!
```

Đoạn mã Python dưới đây cài đặt và chạy thực nghiệm so sánh trực tiếp tỷ lệ **Buffer Hit Rate** giữa **LRU**, **Clock**, **LRU-2** và **S3-FIFO** trên một kịch bản thực tế hỗn hợp: 80% truy vấn OLTP theo phân phối nóng Zipfian xen kẽ một đợt **Sequential Scan Flooding** (quét qua toàn bộ bảng lớn 1 lần):

```python
# buffer_replacer_bench.py — python3 buffer_replacer_bench.py
from collections import OrderedDict, deque
import random


class LRUReplacer:
    def __init__(self, cap: int):
        self.cap = cap
        self.cache = OrderedDict()

    def access(self, page: int) -> bool:
        if page in self.cache:
            self.cache.move_to_end(page)
            return True
        if len(self.cache) >= self.cap:
            self.cache.popitem(last=False)
        self.cache[page] = True
        return False


class ClockReplacer:
    def __init__(self, cap: int, max_ref: int = 3):
        self.cap = cap
        self.max_ref = max_ref
        self.slots = [-1] * cap
        self.refs = [0] * cap
        self.pos = {}
        self.hand = 0

    def access(self, page: int) -> bool:
        if page in self.pos:
            idx = self.pos[page]
            self.refs[idx] = min(self.max_ref, self.refs[idx] + 1)
            return True
        while True:
            cur = self.slots[self.hand]
            if cur == -1:
                idx = self.hand
                self.hand = (self.hand + 1) % self.cap
                break
            if self.refs[self.hand] == 0:
                del self.pos[cur]
                idx = self.hand
                self.hand = (self.hand + 1) % self.cap
                break
            self.refs[self.hand] -= 1
            self.hand = (self.hand + 1) % self.cap
        self.slots[idx] = page
        self.refs[idx] = 1
        self.pos[page] = idx
        return False


class LRU2Replacer:
    def __init__(self, cap: int):
        self.cap = cap
        self.frames = set()
        self.history: dict[int, deque[int]] = {}
        self.tick = 0

    def access(self, page: int) -> bool:
        self.tick += 1
        hist = self.history.setdefault(page, deque(maxlen=2))
        hist.append(self.tick)
        if page in self.frames:
            return True
        if len(self.frames) >= self.cap:
            # Chọn trang có Backward 2-distance lớn nhất (chỉ có 1 lần chạm -> ưu tiên đuổi trước!)
            victim = max(
                self.frames,
                key=lambda p: (1 if len(self.history[p]) < 2 else 0, -self.history[p][0]),
            )
            self.frames.remove(victim)
        self.frames.add(page)
        return False


class S3FIFOReplacer:
    def __init__(self, cap: int):
        self.cap = cap
        self.small_cap = max(1, cap // 10)
        self.main_cap = cap - self.small_cap
        self.small, self.main, self.ghost = deque(), deque(), deque()
        self.in_small, self.in_main, self.in_ghost = set(), set(), set()
        self.freq: dict[int, int] = {}

    def _evict_main(self):
        while self.main:
            p = self.main.popleft()
            if self.freq[p] > 0:
                self.freq[p] -= 1
                self.main.append(p)
            else:
                self.in_main.remove(p)
                del self.freq[p]
                return

    def _evict_small(self):
        while self.small:
            p = self.small.popleft()
            if self.freq[p] > 0:
                self.in_small.remove(p)
                if len(self.main) >= self.main_cap:
                    self._evict_main()
                self.main.append(p)
                self.in_main.add(p)
                self.freq[p] = 0
            else:
                self.in_small.remove(p)
                del self.freq[p]
                if len(self.ghost) >= self.main_cap:
                    old = self.ghost.popleft()
                    self.in_ghost.discard(old)
                self.ghost.append(p)
                self.in_ghost.add(p)
                return

    def access(self, page: int) -> bool:
        if page in self.in_small or page in self.in_main:
            self.freq[page] = min(3, self.freq[page] + 1)
            return True
        if page in self.in_ghost:
            self.in_ghost.remove(page)
            self.ghost.remove(page)
            if len(self.main) >= self.main_cap:
                self._evict_main()
            self.main.append(page)
            self.in_main.add(page)
            self.freq[page] = 0
            return False
        while len(self.in_small) + len(self.in_main) >= self.cap:
            if len(self.small) >= self.small_cap or not self.main:
                self._evict_small()
            else:
                self._evict_main()
        self.small.append(page)
        self.in_small.add(page)
        self.freq[page] = 0
        return False


def run_workload(pool_pages: int = 128):
    rng = random.Random(42)
    hot_pages = list(range(1, 101))  # 100 trang nóng vừa khít RAM
    trace = []
    # 5,000 truy vấn OLTP nóng + 2 đợt quét tuần tự 400 trang lạnh ở giữa
    for step in range(5000):
        if step in (1500, 3200):
            trace.extend(range(10_000, 10_400))  # Sequential Flooding!
        # 85% chạm vào 100 trang nóng, 15% chạm 300 trang ấm (101..400)
        trace.append(rng.choice(hot_pages) if rng.random() < 0.85 else rng.randint(101, 400))

    for name, cls in [("LRU", LRUReplacer), ("Clock", ClockReplacer),
                      ("LRU-2", LRU2Replacer), ("S3-FIFO", S3FIFOReplacer)]:
        r = cls(pool_pages)
        hits = sum(1 for p in trace if r.access(p))
        print(f"  {name:8s}: Hits = {hits:4d}/{len(trace)} ({hits/len(trace):.2%})")


if __name__ == "__main__":
    print("Buffer Pool = 128 pages | Hot set = 100 pages + 2 Sequential Floods (400 cold pages each):")
    run_workload()
```

Chạy thực nghiệm trên lập tức chứng minh: ngay khi gặp hai đợt quét tuần tự, **LRU** sụp đổ tỷ lệ trúng vì cả 400 trang lạnh lần lượt đá bay tập nóng 100 trang ra khỏi bộ đệm; trong khi **LRU-2**, **Clock** (có bộ đếm `usage_count`) và **S3-FIFO** giữ vững gần trọn vẹn tập nóng trên RAM!

### Lớp 3 — Đánh giá 2026 & Trade-offs: S3-FIFO và Bỏ qua `Buffer Pool` bằng Scan-Sharing

Nhìn về năm 2026, **S3-FIFO** đang trở thành ngôi sao mới trong thiết kế bộ đệm hiện đại vì nó đạt tỷ lệ Miss ngang bằng hoặc vượt `LRU-2`/`ARC` mà chỉ dùng các hàng đợi FIFO cực kỳ đơn giản — cho phép triển khai dễ dàng bằng vòng đệm không khóa hoặc shard nhỏ mà không cần duy trì cây ưu tiên `O(log N)` cho `K-distance` như `LRU-K`! Ngoài ra, nhiều hệ thống (PostgreSQL `Synchronized Sequential Scans`, SQL Server `Merry-go-round Scan`) còn dùng hai mẹo bổ sung khi buộc phải quét tuần tự bảng lớn:
1. **Buffer Pool Bypass (Ring Buffer):** Cấp cho truy vấn quét tuần tự một vòng đệm tí hon riêng (ví dụ 32 trang = 256 KB trong PostgreSQL) thay vì cho phép nó chiếm hết Buffer Pool chung.
2. **Scan Sharing:** Nếu hai khách hàng cùng chạy truy vấn `SELECT COUNT(*)` trên bảng 500 GB cách nhau 3 giây, luồng đến sau nối thẳng vào dòng trang đĩa đang được luồng trước đọc dở rồi vòng lại đọc nốt đoạn đầu sau — cắt giảm 50% I/O đĩa.

## 3. Background Flushing, Checkpoint Pacing & I/O Latency Spikes

### Lớp 1 — Bài toán & Trực giác thực tế

Một hệ thống chạy êm ru ở tốc độ 50.000 TPS bỗng nhiên **treo cứng 8 giây liền** cứ mỗi 5 phút một lần — biểu đồ giám sát cho thấy độ trễ p99 vọt từ 2 ms lên 8.000 ms và băng thông ghi NVMe chạm trần 100% đúng vào giây đó. Sau 8 giây, mọi thứ lại trở về bình thường! Hiện tượng kinh điển này gọi là **Checkpoint Storm (Bão Điểm kiểm tra)**, gây ra bởi việc quản lý xả trang bẩn thiếu điều tiết.

### Lớp 2 — Giải phẫu Cơ chế: Fuzzy Checkpoint, WAL Pressure & Pacing

Để đảm bảo phục hồi nhanh nếu mất điện (Chương 6), cơ sở dữ liệu không được phép giữ các trang bẩn trong Buffer Pool mãi mãi mà không ghi xuống đĩa: nếu tích tụ tới 50 GB trang bẩn chưa xả, khi sập nguồn máy chủ sẽ phải đọc lại 50 GB WAL mất hàng chục phút để khởi động! Do đó hệ thống phải định kỳ tạo mốc **Checkpoint** (xả các trang bẩn và ghi nhận vị trí LSN an toàn mới để có thể cắt bớt tệp WAL cũ).

Nếu triển khai ngây thơ (**Sharp Checkpoint** — tạm dừng giao dịch, xả toàn bộ 100.000 trang bẩn hết tốc lực trong 1 cục), cả ổ SSD và nhân OS bị ngập lụt hàng chục nghìn lệnh ghi ngẫu nhiên cùng lúc, bóp nghẹt mọi luồng đọc/ghi người dùng khác! Vì vậy mọi engine hiện đại đều dùng **Fuzzy Checkpoint** kết hợp **Background Writer / Page Cleaner Pacing**:

```text
+-------------------------------------------------------------------------+
|              CHECKPOINT PACING & BACKGROUND FLUSHING                    |
+-------------------------------------------------------------------------+
| Mục tiêu: Trải đều chi phí xả N trang bẩn trong khoảng thời gian T_ckpt |
|           (ví dụ PostgreSQL checkpoint_completion_target = 0.9)         |
|                                                                         |
|  Ngưỡng WAL / Thời gian Checkpoint: [0% ==========================> 90%] |
|  Tốc độ xả nền được tính động:                                          |
|    flush_rate = remaining_dirty_pages / remaining_time_to_target        |
|                                                                         |
|  Ba vòng điều tiết (Adaptive Flushing như MySQL InnoDB / PostgreSQL):   |
|   1. Vùng Xanh (< 50% dirty): Background Writer xả nhẹ nhàng lúc rảnh.  |
|   2. Vùng Vàng (50%-75% dirty hoặc WAL gần đầy): Tăng tốc dần tuyến tính|
|   3. Vùng Đỏ (> 85% dirty / hết chỗ WAL): Cảnh báo! Ép luồng foreground |
|      tự xả trang (Furious Flushing) -> Gây suy giảm TPS khốc liệt!      |
+-------------------------------------------------------------------------+
```

Ba kỹ thuật tối ưu thực chiến để triệt tiêu **I/O Latency Spikes** lúc Checkpoint:
1. **Sắp xếp theo Vị trí Đĩa (Elevator / Spatial Sorting):** Trước khi xả một lô 1.024 trang bẩn xuống đĩa, Background Writer sắp xếp danh sách theo `(FileID, PageID)` tăng dần để hợp nhất các trang kề nhau thành một lệnh ghi lớn duy nhất (ví dụ 64 KB – 1 MB) và tránh làm xáo trộn bộ điều khiển SSD.
2. **Completion Target Trải đều (`0.9`):** Thay vì xả hết 100% trang bẩn trong 10 giây đầu của chu kỳ 5 phút, hệ thống kéo giãn tốc độ xả trải đều suốt `90%` khoảng thời gian giữa hai Checkpoint (`4 phút 30 giây`), giữ tải ghi SSD phẳng lì dưới 30% băng thông.
3. **Checkpoint Smoothing với OS `sync_file_range` / `O_DIRECT`:** Nếu không dùng `O_DIRECT`, hàng loạt lệnh `pwrite()` của Checkpointer chỉ tích tụ trong OS Page Cache cho tới khi chạm lệnh `fsync()` cuối cùng làm Linux đồng loạt đổ hàng chục GB xuống SSD trong 1 giây! Do đó cả PostgreSQL lẫn InnoDB đều cấu hình `checkpoint_flush_after` (ép OS xả từng cụm nhỏ 256 KB – 1 MB ngay lập tức trên đường đi) hoặc dùng hẳn `O_DIRECT` để kiểm soát trực tiếp nhịp ghi phần cứng.

### Lớp 3 — Đánh giá 2026 & Trade-offs: Pointer Swizzling (LeanStore / Umbra) & S3-FIFO

:::modern2026 Pointer Swizzling (LeanStore/Umbra) & S3-FIFO Năm 2026 | status=evolved
Hai bước đột phá giúp Buffer Pool Manager thoát khỏi giới hạn CPU và tranh chấp khóa trên phần cứng 64–256 nhân năm 2026:
- **Pointer Swizzling (Hoán chuyển Con trỏ trong LeanStore & Umbra):** Trên một cây B+ Tree nằm hầu hết trong RAM, mỗi lần duyệt qua 4 tầng nút đều phải gọi `PageTable.lookup(PageID)` + chốt Latch + tăng/giảm `Pin Count` tới 4 lần, ngốn hơn **50% chu kỳ CPU**! Pointer Swizzling khắc phục bằng cách tận dụng bit cao nhất của con trỏ 64-bit bên trong nút cha: nếu trang con đang nằm trong Buffer Pool, bật cờ `SWIZZLED = 1` và ghi **trực tiếp địa chỉ con trỏ RAM (`Page*`)** vào 63 bit còn lại để các luồng nhảy thẳng tới vùng nhớ mà không qua Hash Table! Chỉ khi trang con bị chọn đuổi ra đĩa mới thực hiện *unswizzle* ngược về `PageID`.
- **S3-FIFO thay thế LRU/ARC:** Mô hình 3 hàng đợi FIFO tĩnh (`Small 10%` + `Main 90%` + `Ghost`) giúp chống Sequential Flooding ngang bằng `LRU-K` nhưng giữ tỷ lệ tranh chấp khóa thấp hơn hẳn và loại bỏ hoàn toàn con trỏ danh sách liên kết đôi nặng nề.
:::

Sơ đồ minh họa cơ chế **Pointer Swizzling** kết hợp phân vùng **Buffer Pool**:

```text
Con trỏ 64-bit bên trong Nút Cha B+ Tree (LeanStore / Umbra):
  [Bit 63 = 0] -> Unswizzled: 63 bit còn lại là PageID vật lý trên đĩa (vd: Page #9042)
                  -> Bắt buộc tra Page Table Hash Map + đọc từ NVMe nếu Miss!
  [Bit 63 = 1] -> Swizzled:   63 bit còn lại là Con trỏ RAM trực tiếp (0x7f8a_1040_0000)
                  -> Nhảy thẳng tới Frame trong RAM với 0 Hash Lookup, 0 Pin/Unpin!
```

Một điểm nghẽn thầm lặng khác của Buffer Pool cổ điển mới lộ rõ khi chuyển sang kỷ nguyên RAM hàng trăm GB và NVMe siêu nhanh năm 2026: **chi phí CPU của chính Buffer Pool Manager**! Trong một cây B+ Tree nằm 100% trong RAM, mỗi lần đi từ Root xuống lá qua 4 tầng nút đều phải cầm `PageID` 64-bit đi tra bảng băm `Page Table` (kèm chốt Latch + tăng/giảm `Pin Count`) tới **4 lần cho mỗi truy vấn**! Thực nghiệm của Viktor Leis (nhóm HyPer/Umbra/LeanStore) chứng minh rằng **hơn 50% số lệnh CPU khi duyệt B+ Tree trong RAM bị đốt chỉ để tra Page Table và quản lý Pin/Unpin của Buffer Pool!**

Giải pháp đột phá được các Storage Engine thế hệ mới (**LeanStore**, **Umbra**, **ScaleStore**) áp dụng năm 2025–2026 là **Pointer Swizzling (Hoán chuyển Con trỏ)**:
- Một con trỏ 64-bit bên trong nút cha của B+ Tree không nhất thiết phải luôn là `PageID` logic. Nếu trang con đã được nạp vào Buffer Pool, bit cao nhất của giá trị 64-bit đó được bật cờ (`Swizzled = 1`) và **63 bit còn lại lưu thẳng địa chỉ con trỏ RAM thật (`Page*`)** tới Frame chứa trang con!
- Khi luồng đọc duyệt cây đi qua các trang nóng trên RAM, nó chỉ cần kiểm tra bit cao nhất (`if (ptr & SWIZZLED_BIT)`) và nhảy thẳng tới địa chỉ bộ nhớ mà **không cần gọi `PageTable.lookup(PageID)`, không cần `Pin/Unpin`, không chạm vào Hash Map** — đạt tốc độ ngang ngửa một cấu trúc dữ liệu thuần trên RAM (In-Memory Speed) trong khi vẫn hỗ trợ đầy đủ việc đẩy trang lạnh ra đĩa NVMe (unswizzle ngược con trỏ cha về `PageID` trước khi evict trang con)!
