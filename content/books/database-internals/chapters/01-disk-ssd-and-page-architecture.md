# Chương 1: Vật lý Đĩa cứng, SSD FTL & Kiến trúc Trang Dữ liệu

Mọi hệ quản trị cơ sở dữ liệu giao dịch đều phải giải quyết một nghịch lý vật lý cơ bản: CPU và RAM làm việc ở tốc độ **nano-giây** theo đơn vị byte hoặc cache line 64 byte và mất sạch dữ liệu khi mất điện, còn thiết bị lưu trữ bền vững (HDD, NVMe SSD) làm việc theo từng **khối (Block / Page)** lớn hơn nhiều lần và chậm hơn từ **1.000 đến 100.000 lần**. Toàn bộ nghệ thuật thiết kế bộ máy lưu trữ thực chất là nghệ thuật che giấu và thuần hóa khoảng cách vật lý này.

Chương này đi từ cấu trúc phần cứng của đĩa từ và chip NAND Flash (FTL, Erase Block), qua ranh giới gọi hệ thống giữa hệ điều hành và cơ sở dữ liệu (`O_DIRECT`, `io_uring`, Double Buffering), xuống đến cách đóng gói từng bản ghi có độ dài thay đổi vào bên trong **Slotted Page** và cơ chế phòng chống thảm họa xé trang (**Torn Page**).

## 1. Vật lý Thiết bị Lưu trữ: Từ HDD Seek đến SSD FTL & Write Amplification

### Lớp 1 — Bài toán & Trực giác thực tế

Người mới thường hình dung ổ SSD giống như một mảng RAM siêu lớn chậm hơn một chút: muốn sửa 100 byte ở giữa tệp dữ liệu thì chỉ việc ghi đè đúng 100 byte đó tại chỗ. Thực tế phần cứng **hoàn toàn khác**. Trên đĩa từ HDD truyền thống, đầu đọc cơ khí phải di chuyển qua các rãnh đồng tâm (Seek) và chờ mặt đĩa xoay tới đúng Sector (Rotational Latency), mất tới **5–10 ms** cho một lần truy cập ngẫu nhiên (~150 IOPS).

Khi ngành công nghiệp chuyển sang **NVMe SSD (NAND Flash)**, độ trễ truy cập ngẫu nhiên giảm hàng trăm lần xuống còn **20–80 µs** (~500K–2M IOPS) vì không còn bộ phận cơ khí chuyển động. Tuy nhiên, NAND Flash mang trong mình một ràng buộc vật lý khắc nghiệt mà mọi kỹ sư cơ sở dữ liệu đều phải tôn trọng: **SSD đọc và ghi theo từng trang NAND (Flash Page 4 KB–16 KB), nhưng chỉ có thể XÓA theo từng khối khổng lồ gọi là Erase Block (thường từ 2 MB đến 16 MB, chứa hàng trăm tới hàng nghìn trang)**. Bạn **không bao giờ được phép ghi đè trực tiếp lên một trang NAND đã có dữ liệu** trừ khi toàn bộ Erase Block chứa nó đã bị xóa trắng về trạng thái toàn bit `1`.

```text
Đĩa Từ Cơ Học (HDD)                      Ổ Thể Rắn NVMe SSD (NAND Flash + FTL)
=====================                    ===========================================
[Đầu đọc cơ khí]                         [Host OS gửi lệnh LBA: Write 4KB @ Offset X]
   |-- Seek Time: ~4-8 ms                             |
   |-- Rotational Wait: ~2-4 ms                       v
   v                                     +-----------------------------------------+
Track / Sector (512B / 4KB)              | Flash Translation Layer (FTL Controller)|
- Ghi đè tại chỗ: CÓ                     |  - Bảng ánh xạ LBA -> Physical Page     |
- Đọc tuần tự: ~200 MB/s                 |  - Wear-Leveling & Garbage Collection   |
- Đọc ngẫu nhiên: ~150 IOPS              +-----------------------------------------+
                                                      |
                                         [NAND Erase Block #42 (ví dụ 4 MB = 1024 Pages)]
                                         [Page 0: Valid][Page 1: Stale][Page 2: Valid]...
                                         * Muốn tái sử dụng Page 1 đã cũ:
                                           PHẢI chép Page 0, 2 sang Block mới -> Xóa trọn Block #42!
```

### Lớp 2 — Giải phẫu Cơ chế: Flash Translation Layer (FTL), Garbage Collection & WAF

Để giữ tương thích với giao diện khối logic (LBA — Logical Block Addressing) của hệ điều hành, mỗi ổ SSD gắn một bộ vi xử lý chuyên dụng chạy firmware **FTL (Flash Translation Layer)** kèm một lượng DRAM đệm nội bộ:

1. **Ánh xạ Out-of-Place Update:** Khi cơ sở dữ liệu ra lệnh "ghi đè 4 KB tại địa chỉ LBA `0x1000`", FTL không sửa tại vị trí NAND cũ. Thay vào đó, FTL chọn một trang NAND trống sạch ở một Erase Block đang mở, ghi 4 KB dữ liệu mới vào đó, cập nhật bảng ánh xạ trong FTL (`LBA 0x1000 -> Physical Page 9942`), và đánh dấu trang vật lý cũ là **Stale (rác)**.
2. **Thu gom Rác Nội tại (SSD Garbage Collection) & Khuếch đại Ghi (WAF):** Khi số lượng khối trống giảm xuống dưới ngưỡng (thường nhờ vùng dự trữ ẩn **Over-Provisioning** 7%–28%), FTL phải thu hồi các trang Stale. Vì chỉ xóa được cả Erase Block, bộ điều khiển phải: (a) đọc toàn bộ các trang còn sống (**Valid Pages**) nằm xen kẽ bên trong Erase Block nạn nhân, (b) ghi chép chúng sang một Erase Block mới sạch sẽ, rồi (c) phát xung điện áp cao xóa sạch toàn bộ Erase Block cũ. Quá trình di dời dữ liệu ngầm này tạo ra **Khuếch đại Ghi phần cứng (Hardware Write Amplification Factor — WAF)**:

$$\text{WAF}_{\text{SSD}} = \frac{\text{Tổng byte ghi xuống chip NAND vật lý}}{\text{Tổng byte do Database gửi xuống FTL}}$$

Nếu cơ sở dữ liệu (như B+ Tree) liên tục sửa ngẫu nhiên rải rác các trang 4 KB–16 KB trên toàn bộ ổ đĩa, mọi Erase Block đều bị lẫn lộn trang sống và trang chết ("Swiss cheese effect"). Khi GC chạy, nó có thể phải chép lại 70%–80% trang sống trước khi xóa một khối, đẩy $\text{WAF}_{\text{SSD}}$ lên **3× đến 8×**, làm nghẽn băng thông ghi của cả máy chủ và bào mòn nhanh chu kỳ xóa/ghi giới hạn (P/E Cycles) của tế bào nhớ TLC/QLC NAND. Ngược lại, nếu Storage Engine ghi tuần tự thành từng luồng lớn nối tiếp (như WAL hoặc xả SSTable của LSM-Tree) và xóa cả tệp một lúc (gửi lệnh **`TRIM` / `Deallocate`** xuống FTL khi Compaction xong), cả một Erase Block chết đồng loạt mà không cần sao chép trang sống nào ($\text{WAF}_{\text{SSD}} \approx 1.0 - 1.1$).

### Lớp 3 — Đánh giá 2026 & Trade-offs: NVMe Gen5, ZNS SSD & FDP

:::modern2026 Từ FTL hộp đen → ZNS SSD & Flexible Data Placement (FDP) năm 2026 | status=evolved
Trên máy chủ hiệu năng cao năm 2026, việc để FTL đoán mò luồng dữ liệu nào nóng/lạnh gây lãng phí tới 28% dung lượng Over-Provisioning DRAM trên SSD và tạo ra các đợt khựng độ trễ đuôi (p99 GC tail latency spikes) khi ổ đĩa chạy GC nền. Hai chuẩn NVMe hiện đại đã mở trực tiếp phần cứng cho Storage Engine:
- **ZNS (Zoned Namespaces SSD):** Chia ổ đĩa thành các vùng tuần tự (Zones) khớp chính xác với kích thước Erase Block (ví dụ 1–2 GB). Hệ điều hành/DB chỉ được phép **ghi nối tiếp (append-only)** bên trong mỗi Zone và tự quyết định lúc nào phát lệnh `Zone Reset` để xóa cả khối. Nhờ loại bỏ hoàn toàn GC ngầm trong FTL, ZNS SSD (hỗ trợ trực tiếp trong RocksDB ZenFS và Ceph) hạ $\text{WAF}_{\text{SSD}}$ về **1.00**, giảm độ trễ đuôi p99 hơn 3× và giảm RAM DRAM nội bộ trên SSD.
- **FDP (Flexible Data Placement):** Giải pháp thực dụng thống trị thị trường đám mây hyperscaler (Meta, Google) năm 2025–2026 vì giữ nguyên tương thích LBA thông thường (không ép ứng dụng viết lại thành append-only như ZNS), cho phép DB gắn nhãn **Reclaim Unit Handle (RUH)** vào từng lệnh ghi để gom dữ liệu có cùng vòng đời (ví dụ: WAL riêng, SSTable L1 riêng, SSTable L4 riêng) vào đúng các Erase Block tách biệt, triệt tiêu trộn lẫn rác mà vẫn giữ nguyên cấu trúc Storage Engine hiện có.
:::

## 2. Biên giới Hệ điều hành: `O_DIRECT`, Double Buffering & `io_uring`

### Lớp 1 — Bài toán & Trực giác thực tế

Khi viết một chương trình bình thường bằng C hoặc Python gọi `read()` và `write()`, hệ điều hành Linux (xem thêm nền tảng quản lý trang ảo trong *OSTEP Chương 7–8*) không cho phép chương trình chạm thẳng vào phần cứng đĩa. Nhân hệ điều hành giữ một vùng đệm khổng lồ gọi là **OS Page Cache** chiếm hầu hết RAM rảnh: lệnh `write()` thực ra chỉ chép dữ liệu từ bộ nhớ của bạn vào Page Cache rồi trả về ngay, còn việc ghi thực xuống đĩa diễn ra âm thầm sau đó vài giây bởi luồng `pdflush`/`writeback`.

Cơ chế này rất tiện cho trình soạn thảo văn bản hay web server, nhưng lại là **cơn ác mộng đối với một Database Storage Engine**:
1. **Double Buffering (Bộ đệm Kép):** Database đã dành sẵn 64 GB RAM cho **Buffer Pool** của riêng mình. Khi đọc 1 trang từ đĩa qua `read()`, Linux chép trang đó vào OS Page Cache trước rồi mới `memcpy` sang Buffer Pool — cùng một trang dữ liệu chiếm gấp đôi dung lượng RAM quý giá.
2. **Mất quyền kiểm soát thứ tự xả đĩa:** Để bảo đảm phục hồi sau mất điện, bản ghi WAL bắt buộc phải xuống đĩa trước trang dữ liệu bẩn. Nếu để OS Page Cache tự ý gom và sắp xếp lại thứ tự xả các trang bẩn, toàn bộ bất biến an toàn của giao dịch có thể vỡ vụn.
3. **Bẫy `mmap()`:** Một số hệ thống từng dùng `mmap()` ánh xạ thẳng tệp dữ liệu vào không gian địa chỉ ảo để tránh `memcpy` (như LMDB hoặc MongoDB MMAPv1 cũ). Nhưng với các DB giao dịch cần kiểm soát khóa trang và thu hồi bộ nhớ phức tạp, `mmap()` gây ra ba tử huyệt: (a) OS tự ý đẩy trang ra đĩa bất cứ lúc nào gây dừng luồng không kiểm soát (Major Page Fault làm nghẽn toàn bộ worker thread); (b) không thể kiểm tra `PageLSN <= flushedLSN` trước khi OS xả trang bẩn; và (c) nếu gặp lỗi đĩa I/O (bad sector), tiến trình nhận tín hiệu `SIGBUS` chết đột ngột thay vì trả mã lỗi sạch sẽ.

### Lớp 2 — Giải phẫu Cơ chế: Direct I/O (`O_DIRECT`) & Quy tắc Căn chỉnh DMA

Để giành lại quyền sinh sát lên RAM và đĩa, hầu hết các Storage Engine hiệu năng cao (MySQL InnoDB, RocksDB, ClickHouse, ScyllaDB) mở tệp dữ liệu với cờ **`O_DIRECT`** trên Linux (hoặc `FILE_FLAG_NO_BUFFERING` trên Windows).

```text
Buffered I/O thông thường (read/write):
  [Disk NVMe] --(DMA)--> [OS Page Cache (Kernel RAM)] --(CPU memcpy)--> [DB Buffer Pool (User RAM)]
                          ^ Lãng phí 2x RAM & mất kiểm soát thứ tự writeback!

Direct I/O (open với O_DIRECT):
  [Disk NVMe] ---------------(DMA trực tiếp qua PCIe Bus)--------------> [DB Buffer Pool (User RAM)]
                              ^ Yêu cầu bắt buộc:
                                1. Buffer Address % 4096 == 0 (posix_memalign / aligned_alloc)
                                2. File Offset    % 4096 == 0
                                3. Byte Length    % 4096 == 0 (hoặc Physical Sector Size)
```

Khi bật `O_DIRECT`, bộ điều khiển DMA của thiết bị NVMe truyền dữ liệu thẳng giữa vùng bộ nhớ User Space và ổ đĩa mà hoàn toàn bỏ qua OS Page Cache. Đổi lại, phần cứng áp đặt **ba ràng buộc căn chỉnh (Alignment Constraints)** cực kỳ nghiêm ngặt: địa chỉ con trỏ bộ nhớ đệm, vị trí offset trong tệp, và kích thước truyền tải đều phải là bội số nguyên của kích thước khối logic ổ đĩa (thường là 512 byte hoặc 4.096 byte — tiêu chuẩn 4K Advanced Format). Nếu vi phạm dù chỉ 1 byte, lời gọi hệ thống trả về ngay lỗi `EINVAL`.

Đoạn mã C hoàn chỉnh dưới đây minh họa cách cấp phát vùng nhớ căn chỉnh 4 KB, mở tệp bằng `O_DIRECT` và đo thông lượng đọc thực tế:

```c
// direct_io_page.c — Biên dịch trên Linux: gcc -O2 -D_GNU_SOURCE direct_io_page.c -o direct_io_page
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#define PAGE_SIZE 4096

int main(void) {
    const char *path = "/tmp/db_page_test.dat";
    // 1. Cấp phát bộ đệm căn chỉnh đúng ranh giới 4096B cho DMA
    void *buf = NULL;
    if (posix_memalign(&buf, PAGE_SIZE, PAGE_SIZE) != 0) {
        perror("posix_memalign");
        return 1;
    }
    memset(buf, 0xAB, PAGE_SIZE);
    snprintf((char *)buf, 64, "DB_PAGE_ID=42|LSN=10240|PAYLOAD=OK");

    // 2. Mở tệp với O_DIRECT (bỏ qua OS Page Cache)
    // Lưu ý: Trên một số filesystem ảo như tmpfs, O_DIRECT không hỗ trợ và trả về EINVAL; cần chạy trên ext4/xfs/btrfs.
    int fd = open(path, O_RDWR | O_CREAT | O_DIRECT, 0644);
    if (fd < 0) {
        fprintf(stderr, "open(O_DIRECT) failed (%s). Fallback to standard I/O.\n", strerror(errno));
        fd = open(path, O_RDWR | O_CREAT, 0644);
        if (fd < 0) { free(buf); return 1; }
    }

    // 3. Ghi đúng 4096 byte ở offset 0, sau đó ép xuống thiết bị bền vững bằng fdatasync()
    ssize_t nw = pwrite(fd, buf, PAGE_SIZE, 0);
    if (nw != PAGE_SIZE) { perror("pwrite"); }
    // fdatasync() nhanh hơn fsync() vì bỏ qua cập nhật siêu dữ liệu không cần thiết (như mtime) nếu kích thước tệp không đổi
    if (fdatasync(fd) != 0) { perror("fdatasync"); }

    // 4. Đọc lại trực tiếp từ thiết bị vào vùng nhớ mới đã căn chỉnh
    void *read_buf = NULL;
    posix_memalign(&read_buf, PAGE_SIZE, PAGE_SIZE);
    ssize_t nr = pread(fd, read_buf, PAGE_SIZE, 0);
    if (nr == PAGE_SIZE) {
        printf("Read %zdB via DMA/pwrite: Header='%s'\n", nr, (char *)read_buf);
    }

    close(fd);
    free(buf);
    free(read_buf);
    return 0;
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs: Lối thoát `io_uring` cho Nút cổ chai Syscall

Vào năm 2026, khi một ổ NVMe Gen5 có thể phục vụ tới **2.000.000 IOPS** (tương đương 1 thao tác hoàn thành mỗi **0.5 µs**), mô hình gọi `pread()` đồng bộ chặn từng luồng (blocking thread per I/O) hoặc ngay cả `libaio` cũ của Linux đều trở nên quá chậm chạp vì chi phí chuyển ngữ cảnh vào nhân (**Syscall Overhead** + Spectre/Meltdown mitigation tốn ~100–300 ns mỗi lần).

Giải pháp tiêu chuẩn trên Linux hiện đại (đã tích hợp sâu vào RocksDB, ScyllaDB, DuckDB, TigerBeetle và PostgreSQL 18 AIO) là **`io_uring`**: nhân Linux và tiến trình Database chia sẻ trực tiếp hai hàng đợi vòng (**Submission Queue — SQ** và **Completion Queue — CQ**) trong vùng nhớ chung. Luồng thực thi của Database chỉ việc nhét hàng trăm yêu cầu đọc trang `O_DIRECT` vào SQ trong User Space rồi gọi một syscall duy nhất `io_uring_enter()` (hoặc thậm chí **0 syscall** khi bật chế độ `IORING_SETUP_SQPOLL`), sau đó tiếp tục thực thi các phép tính khác trong lúc NVMe hoàn tất hàng chục lệnh I/O song song vào CQ. Cách tiếp cận bất đồng bộ dựa trên vòng đệm dùng chung này cho phép một nhân CPU duy nhất bão hòa hàng trăm nghìn IOPS NVMe mà không cần sinh hàng trăm luồng hệ điều hành gây tốn kém Context Switch.

## 3. Lưu trữ Bản ghi: Fixed-Length vs Variable-Length & Slotted Page

### Lớp 1 — Bài toán & Trực giác thực tế

Một tệp dữ liệu (Heap File hoặc Data File) của bảng gồm hàng triệu trang nhớ kích thước cố định (4 KB, 8 KB hoặc 16 KB). Câu hỏi đầu tiên mà mọi người thiết kế Storage Engine phải trả lời là: *Làm thế nào để đóng gói các hàng dữ liệu (Tuples / Records) vào bên trong một trang kích thước cố định 8 KB để vừa tìm kiếm nhanh, vừa hỗ trợ xóa/sửa mà không làm gãy địa chỉ tham chiếu từ các chỉ mục bên ngoài?*

Nếu mọi cột đều có kích thước cố định (ví dụ `id INT64, age INT32, balance INT64` = đúng 20 byte mỗi hàng), bài toán cực kỳ tầm thường: mỗi trang lưu được $\lfloor (8192 - \text{Header}) / 20 \rfloor$ ô cố định kèm một mảng bit (**Bitmap**) đánh dấu ô nào đang trống hay đã có dữ liệu. Muốn đọc bản ghi thứ $k$, ta nhảy thẳng tới độ dời $\text{Header} + k \times 20$. Nhưng ngay khi bảng có thêm cột `VARCHAR`, `TEXT` hay `JSONB` với độ dài mỗi hàng thay đổi thất thường từ 30 byte đến 1.500 byte, mảng ô cố định phá sản hoàn toàn. Nếu ta xếp nối đuôi các bản ghi liên tiếp nhau, khi xóa bản ghi dài 200 byte ở giữa và chèn bản ghi 250 byte vào, trang sẽ xuất hiện các "lỗ thủng" phân mảnh bên trong; và nếu ta dồn dịch chuyển các bản ghi phía sau để lấp lỗ thủng, địa chỉ byte của tất cả bản ghi đó thay đổi — làm hỏng toàn bộ hàng chục chỉ mục B+ Tree đang trỏ vào chúng!

### Lớp 2 — Giải phẫu Cơ chế: Kiến trúc Slotted Page & Con trỏ Gián tiếp RID

Giải pháp thanh lịch thống trị toàn bộ ngành cơ sở dữ liệu quan hệ (từ System R, PostgreSQL, SQLite tới InnoDB) là **Slotted Page (Trang có Khe)**. Nguyên lý thiên tài của Slotted Page là **tách biệt Định danh Logic của bản ghi (Record ID — `RID`) khỏi Vị trí Byte Vật lý bên trong trang** thông qua một mảng khe gián tiếp (Indirection Slot Array):

```text
+-------------------------------------------------------------------------+
|                    SLOTTED PAGE TỔNG QUÁT (ví dụ 8192 bytes)            |
+-------------------------------------------------------------------------+
| Page Header (24–64 bytes):                                              |
|  [PageID (4B)] [PageLSN (8B)] [CRC32C (4B)] [NumSlots (2B)]             |
|  [FreeSpaceStart (offset cuối Slot Array)] [FreeSpaceEnd (đỉnh Tuples)] |
+-------------------------------------------------------------------------+
| Slot Array (Mọc TỪ TRÊN XUỐNG DƯỚI ->)                                  |
|  Slot[0]: (offset=7960, len=232) | Slot[1]: (offset=7812, len=148)      |
|  Slot[2]: (offset=0, len=0) [TOMBSTONE / FREE SLOT]                     |
|  Slot[3]: (offset=7590, len=222) | ... -> FreeSpaceStart                |
+-------------------------------------------------------------------------+
|                                                                         |
|                       FREE SPACE (Không gian trống)                     |
|                                                                         |
+-------------------------------------------------------------------------+
|                  <- FreeSpaceEnd (Mọc NGƯỢC TỪ DƯỚI LÊN TRÊN)           |
|  ... | Tuple #3 (222B) | [Lỗ trống do xóa Slot #2] | Tuple #1 | Tuple #0|
+-------------------------------------------------------------------------+

Định danh bất biến của một bản ghi (RID):  RID = (PageID, SlotID)
  -> Chỉ mục B+ Tree bên ngoài CHỈ lưu RID (ví dụ: Page 510, Slot 3).
  -> Khi nén trang (In-page Compaction), Slot[3].offset đổi từ 7590 sang 7738,
     nhưng SlotID vẫn mãi mãi là 3 -> KHÔNG BAO GIỜ phải sửa lại chỉ mục!
```

*Lưu ý tham chiếu chéo:* Bố cục Slotted Page trên là nguyên lý chung của mọi Storage Engine hướng hàng. Để xem giải phẫu chi tiết triển khai thực tế của **PostgreSQL** (`PageHeaderData` 24 byte, `ItemIdData` 4 byte, căn chỉnh cột "Column Tetris" theo bội số 8B, nén **TOAST** cho trường > 2 KB và tối ưu **HOT Update** nối `t_ctid` nội trang), hãy đối chiếu trực tiếp với tài liệu *SQL Chuẩn Hiện đại (`lang-sql`) Chương 4*.

Dưới đây là cài đặt Python đầy đủ mô phỏng cấu trúc **Slotted Page 4 KB** chuẩn nhị phân (`struct.pack`) kèm thuật toán **chèn, xóa, đọc theo `SlotID` và nén trang (Defragmentation / Compaction)** giữ nguyên toàn bộ `SlotID` hiện hành:

```python
# slotted_page_sim.py — python3 slotted_page_sim.py
import struct

PAGE_SIZE = 4096
# Header: page_id (I), lsn (Q), num_slots (H), free_start (H), free_end (H), flags (H) = 20 bytes
HDR_FMT = "<IQHHHH"
HDR_SIZE = struct.calcsize(HDR_FMT)
# Mỗi Slot: offset (H), length (H) = 4 bytes (offset=0, length=0 đánh dấu slot đã xóa)
SLOT_FMT = "<HH"
SLOT_SIZE = struct.calcsize(SLOT_FMT)


class SlottedPage:
    def __init__(self, page_id: int):
        self.buf = bytearray(PAGE_SIZE)
        self.page_id = page_id
        self.lsn = 0
        self.num_slots = 0
        self.free_start = HDR_SIZE
        self.free_end = PAGE_SIZE
        self.flags = 0
        self._flush_header()

    def _flush_header(self):
        struct.pack_into(HDR_FMT, self.buf, 0, self.page_id, self.lsn,
                         self.num_slots, self.free_start, self.free_end, self.flags)

    def _read_slot(self, slot_id: int) -> tuple[int, int]:
        return struct.unpack_from(SLOT_FMT, self.buf, HDR_SIZE + slot_id * SLOT_SIZE)

    def _write_slot(self, slot_id: int, offset: int, length: int):
        struct.pack_into(SLOT_FMT, self.buf, HDR_SIZE + slot_id * SLOT_SIZE, offset, length)

    def contiguous_free_space(self) -> int:
        return self.free_end - self.free_start

    def insert_tuple(self, data: bytes) -> int | None:
        need = len(data)
        # Thử tái sử dụng slot trống trước; nếu không có mới cấp thêm SLOT_SIZE ở mảng slot
        reuse_id = None
        for sid in range(self.num_slots):
            off, ln = self._read_slot(sid)
            if ln == 0:
                reuse_id = sid
                break

        extra_slot = 0 if reuse_id is not None else SLOT_SIZE
        if self.contiguous_free_space() < need + extra_slot:
            # Thử nén trang thu hồi các lỗ hổng đã xóa trước khi đầu hàng
            self.compact()
            if self.contiguous_free_space() < need + extra_slot:
                return None  # Trang đã thực sự đầy

        self.free_end -= need
        self.buf[self.free_end:self.free_end + need] = data

        if reuse_id is not None:
            sid = reuse_id
        else:
            sid = self.num_slots
            self.num_slots += 1
            self.free_start += SLOT_SIZE

        self._write_slot(sid, self.free_end, need)
        self._flush_header()
        return sid

    def delete_tuple(self, slot_id: int):
        # Lưu ý: giữ nguyên vị trí slot_id trong mảng để không làm lệch SlotID của các bản ghi khác!
        self._write_slot(slot_id, 0, 0)

    def get_tuple(self, slot_id: int) -> bytes | None:
        if slot_id >= self.num_slots:
            return None
        off, ln = self._read_slot(slot_id)
        if ln == 0:
            return None
        return bytes(self.buf[off:off + ln])

    def compact(self):
        # Dồn toàn bộ các tuple đang sống sát xuống đáy trang (PAGE_SIZE), cập nhật offset trong Slot
        live_items = []
        for sid in range(self.num_slots):
            off, ln = self._read_slot(sid)
            if ln > 0:
                live_items.append((sid, bytes(self.buf[off:off + ln])))

        cursor = PAGE_SIZE
        for sid, raw in live_items:
            cursor -= len(raw)
            self.buf[cursor:cursor + len(raw)] = raw
            self._write_slot(sid, cursor, len(raw))
        self.free_end = cursor
        self._flush_header()


if __name__ == "__main__":
    p = SlottedPage(page_id=105)
    s0 = p.insert_tuple(b"user=alice;plan=pro;balance=5000")
    s1 = p.insert_tuple(b"user=bob;plan=free;balance=120")
    s2 = p.insert_tuple(b"user=charlie;plan=enterprise;balance=99000")
    print(f"Sau chèn 3 dòng: free_space={p.contiguous_free_space()}B, s2={p.get_tuple(s2)}")

    p.delete_tuple(s1)
    p.compact()
    print(f"Sau xóa s1 & compact(): free_space={p.contiguous_free_space()}B, s2 vẫn ở slot {s2}: {p.get_tuple(s2)}")
```

### Lớp 3 — Đánh giá 2026 & Trade-offs: Overflow Pages cho Dữ liệu Siêu lớn (BLOB / TOAST)

Chuyện gì xảy ra nếu một cột chứa chuỗi JSON hoặc vector nhúng kích thước **32 KB**, lớn hơn hẳn kích thước một Slotted Page 8 KB? Không một Storage Engine tốt nào kéo giãn Slotted Page lên 64 KB chỉ để chứa vài dòng ngoại cỡ, vì làm vậy sẽ phá vỡ sự đồng nhất của các Frame trong Buffer Pool. Thay vào đó, các engine giải quyết bằng **Overflow Pages**: phần Slotted Page chính chỉ giữ một bản ghi thu gọn chứa con trỏ `(OverflowPageID, TotalBytes)` trỏ sang một chuỗi liên kết đơn các trang tràn (**Overflow Page Chain**) nằm riêng biệt.

Trong trường hợp dữ liệu nhỏ hơn vài trăm KB nhưng hay bị truy vấn cục bộ (ví dụ chỉ đọc cột `id` và `status` trong `SELECT`, không đụng cột `payload`), việc tách cột lớn ra Overflow Page / TOAST (hoặc dùng lưu trữ lai **PAX — Partition Attributes Across**, chia trang theo từng cột bên trong một trang vật lý) giúp giữ mật độ bản ghi trên trang chính cao gấp nhiều lần và tránh đọc oan hàng chục KB rác vào Buffer Pool.

## 4. Toàn vẹn Trang Dữ liệu: Checksum (`CRC32C`) & Phòng chống Torn Page

### Lớp 1 — Bài toán & Trực giác thực tế

Một sai lầm chết người của người thiết kế bộ máy lưu trữ sơ khai là tin rằng đĩa cứng luôn ghi nguyên vẹn một trang 8 KB hoặc 16 KB thành một thao tác nguyên tử duy nhất, và dữ liệu đọc ra từ đĩa luôn giống hệt những gì đã ghi xuống. Trong thực tế phòng máy chủ, hai sự cố phần cứng xảy ra thường xuyên hơn nhiều so với tưởng tượng:

1. **Silent Data Corruption (Bit Rot / Misdirected Write):** Một tia vũ trụ, sự suy giảm điện tích NAND Flash theo thời gian hoặc lỗi firmware bộ điều khiển RAID có thể làm đảo một vài bit bên trong trang đĩa hoặc ghi nhầm trang `A` vào vị trí trang `B` mà hệ điều hành không hề báo lỗi I/O. Nếu không phát hiện kịp, dữ liệu sai lệch âm thầm lan sang bản sao dự phòng (Backup) và phá hủy toàn bộ chỉ mục.
2. **Torn Page (Trang bị Xé Nửa):** Kích thước trang của Database thường là **8 KB** (PostgreSQL) hoặc **16 KB** (MySQL InnoDB), trong khi đơn vị ghi nguyên tử tối thiểu được phần cứng đĩa/ổ SSD bảo đảm khi mất điện đột ngột thường chỉ là **512 byte** hoặc **4 KB**. Khi mất điện xảy ra ngay giữa lúc Buffer Pool đang xả một trang 16 KB xuống đĩa, hai sector 4 KB đầu tiên có thể đã mang dữ liệu mới còn hai sector 4 KB sau vẫn mang dữ liệu cũ — tạo ra một trang quái dị nửa cũ nửa mới không thể phục hồi ngay cả bằng nhật ký WAL (vì WAL thường chỉ ghi phần chênh lệch **Logical/Physiological Redo**, ví dụ *"cộng thêm 50 vào offset 120 của Slot 4"*, chứ không chứa toàn bộ ảnh trang gốc để dựng lại phần bị xé!).

### Lớp 2 — Giải phẫu Cơ chế: `CRC32C` Phần cứng, Doublewrite Buffer & Full-Page Writes

:::concept Checksum Phần cứng (`CRC32C`) & Hai Chiến lược Chống Torn Page
Mọi trang đĩa hiện đại đều dành 4–8 byte ngay trong Header (hoặc ở đầu + cuối trang như LSN-matching của InnoDB) để lưu mã kiểm tra **Checksum**, phổ biến nhất là **`CRC32C` (Castagnoli)** nhờ hỗ trợ trực tiếp bởi tập lệnh phần cứng `CRC32` trên CPU x86-64 SSE4.2 và ARMv8 (đạt tốc độ kiểm tra >15–20 GB/s trên một nhân, chi phí CPU gần như bằng 0). Checksum được tính lại ngay trước khi xả trang xuống đĩa và được xác minh ngay khi Buffer Pool nạp trang từ đĩa lên RAM. Lưu ý: mọi trang bị chỉnh sửa **in-memory** trong Buffer Pool có thể tạm chưa cập nhật checksum để tránh tốn CPU vô ích trên từng thao tác sửa nhỏ; checksum chỉ chốt lại tại ranh giới thoát khỏi RAM.

Để tiêu diệt hoàn toàn hiểm họa **Torn Page**, ngành cơ sở dữ liệu phát minh ra hai cơ chế đối xứng nhau:

1. **Doublewrite Buffer (MySQL InnoDB):** Trước khi ghi đè các trang bẩn 16 KB rải rác vào vị trí chính thức trong tệp bảng (`.ibd`), InnoDB gom thành lô (ví dụ 64 trang = 1 MB) và ghi tuần tự liên tiếp vào một vùng đệm đặc biệt trên đĩa gọi là **Doublewrite Buffer**, sau đó gọi `fsync()`. Chỉ sau khi bản sao an toàn này đã nằm vững trên đĩa, InnoDB mới bắt đầu ghi từng trang vào vị trí chính thức. Nếu mất điện làm xé nát một trang trong tệp chính khi khởi động lại, cơ chế phục hồi chỉ cần đối chiếu Checksum: phát hiện trang hỏng -> lấy ngay bản sao nguyên vẹn tương ứng từ Doublewrite Buffer đè lại rồi mới phát tiếp WAL Redo!
2. **Full-Page Writes — FPW (PostgreSQL):** PostgreSQL không dùng vùng Doublewrite riêng mà tận dụng chính luồng WAL: **ở lần sửa đổi ĐẦU TIÊN chạm tới bất kỳ trang 8 KB nào sau mỗi mốc Checkpoint**, PostgreSQL ghi **toàn bộ ảnh chụp 8 KB của trang đó** (Full-Page Image — FPI) thẳng vào WAL trước khi ghi các bản ghi sửa đổi nhỏ tiếp theo. Nếu trang 8 KB trên đĩa bị xé nửa khi mất điện, khi phục hồi từ mốc Checkpoint gần nhất, PostgreSQL chỉ việc đắp lại trọn vẹn ảnh trang 8 KB nguyên lành từ FPI trong WAL (bất chấp trang trên đĩa lúc đó nát thế nào) rồi mới áp dụng tiếp các bản ghi WAL nối sau!
:::

So sánh chi tiết hai chiến lược chống Torn Page giúp thấy rõ bài toán đánh đổi I/O:

```text
+---------------------------+----------------------------------------+----------------------------------------+
| Tiêu chí so sánh          | Doublewrite Buffer (MySQL InnoDB)      | Full-Page Writes / FPW (PostgreSQL)    |
+---------------------------+----------------------------------------+----------------------------------------+
| Nơi chứa bản sao an toàn  | Vùng đĩa đệm tuần tự cố định (~2 MB)   | Trực tiếp bên trong luồng WAL          |
| Chi phí ghi bình thường   | Ghi mọi trang bẩn 2 lần khi Flush/Ckpt | Phình dung lượng WAL đột biến ngay sau |
|                           | (nhưng ghi Doublewrite rất tuần tự)    | Checkpoint (giảm dần tới ckpt kế tiếp)|
| Tác động băng thông mạng  | KHÔNG làm phình luồng Replication WAL  | Làm phình cả WAL Replication sang      |
|                           | gửi sang các Read Replicas             | Replica (cần nén wal_compression=lz4)  |
| Tối ưu phần cứng 2026     | Tắt được trên Linux/NVMe hỗ trợ Atomic | Tắt được chỉ khi FS/Storage đảm bảo    |
|                           | Torn-Write Prevention (ext4/xfs 16KB)  | ghi nguyên tử đúng bằng PageSize (8KB) |
+---------------------------+----------------------------------------+----------------------------------------+
```

### Lớp 3 — Đánh giá 2026 & Trade-offs: Atomic Writes của NVMe & Tương lai Tắt Doublewrite

Một trong những bước tiến phần cứng quan trọng nhất của giai đoạn 2024–2026 là sự phổ cập của chuẩn **NVMe Atomic Write** kết hợp hỗ trợ trong nhân Linux 6.11+ (`RWF_ATOMIC` trên `pwritev2` / `io_uring`) và hệ thống tệp `XFS` / `ext4` hỗ trợ khối nguyên tử đa-block (16 KB hoặc 32 KB). Khi bộ điều khiển NVMe và nhân hệ điều hành cam kết phần cứng rằng một lệnh ghi 16 KB sẽ hoặc hoàn thành 100% hoặc không thay đổi byte nào ngay cả khi mất điện (nhờ tụ điện giữ nguồn **Power-Loss Protection — PLP** tích hợp trên Enterprise SSD cho phép FTL chốt gọn giao dịch đang bay), cơ sở dữ liệu có thể tắt an toàn Doublewrite Buffer (`innodb_doublewrite = OFF`) hoặc tắt Full-Page Writes (`full_page_writes = off`). Điều này lập tức **cắt giảm 30%–50% tổng lưu lượng ghi xuống đĩa** và nhân đôi thông lượng OLTP — nhưng **chỉ an toàn tuyệt đối** khi toàn bộ chuỗi lưu trữ từ DB -> OS Filesystem -> Kernel Block Layer -> SSD Firmware đều xác thực cam kết Atomic Write cùng kích thước! Trên các ổ đĩa đám mây ảo hóa (EBS, Persistent Disk) không bảo đảm atomic 16 KB, tắt Doublewrite hay FPW vẫn là hành động tự sát với toàn vẹn dữ liệu.
