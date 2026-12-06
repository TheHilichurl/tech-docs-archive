# Chương 8: Hệ thống Tệp 7 Tầng, Ghi nhật ký (Logging) & Tổng kết Đồng thời

Chương cuối cùng này kết hợp trọn vẹn ba chương đỉnh cao khép lại cuốn sách MIT xv6 RISC-V Rev 4: **Chương 8 (*File system*)**, **Chương 9 (*Concurrency revisited*)** và **Chương 10 (*Summary*)**. Nếu bảy chương trước xây dựng nên một chiếc máy tính ảo hóa CPU và RAM hoàn chỉnh, thì Hệ thống tệp (File System) mang lại chiều kích còn thiếu — **tính bền vững (persistence)** vượt qua các lần mất điện, cùng khả năng **tổ chức và chia sẻ dữ liệu có cấu trúc** giữa các tiến trình.

Hơn thế nữa, Hệ thống tệp là "bãi thử lửa" khốc liệt nhất của mọi kỹ thuật đồng bộ đã học: nơi khóa quay vòng (`spinlock`), khóa ngủ (`sleeplock`), bộ đếm tham chiếu (`refcnt`), khóa giao dịch (`log`) và trình điều khiển DMA đĩa (`virtio_disk`) đan xen chặt chẽ trong **kiến trúc 7 tầng kinh điển**. Sau khi giải phẫu từng tầng từ đĩa vật lý lên tới lời gọi hệ thống, chúng ta sẽ đúc kết toàn bộ **các mẫu thiết kế đồng thời tinh vi nhất của nhân xv6 (Chương 9)** và rút ra những **tinh hoa kiến trúc bất biến của khoa học hệ điều hành (Chương 10)**.

---

## 8.1. Tổng quan Kiến trúc 7 Tầng & Bố cục Đĩa của Hệ thống Tệp xv6

Một hệ thống tệp hoàn chỉnh phải giải quyết đồng thời bốn bài toán kỹ thuật lớn:
1. **Cấu trúc dữ liệu trên đĩa (On-disk structures)**: Biểu diễn cây thư mục, tên tệp, ánh xạ từ tệp tới các khối dữ liệu và theo dõi khối nào còn trống.
2. **Phục hồi sau sự cố (Crash Recovery)**: Bảo đảm nếu mất điện đột ngột giữa chừng một chuỗi nhiều thao tác ghi đĩa (như tạo hay cắt ngắn tệp), đĩa không bao giờ rơi vào trạng thái mâu thuẫn (ví dụ một khối vừa bị gán cho tệp, vừa bị đánh dấu là trống!).
3. **Phối hợp đồng thời (Concurrency)**: Nhiều tiến trình có thể cùng đọc/ghi tệp và sửa đổi cây thư mục trên nhiều CPU mà vẫn giữ vững mọi bất biến.
4. **Bộ nhớ đệm hiệu năng (Caching)**: Đĩa chậm hơn RAM hàng nghìn đến hàng triệu lần, buộc nhân phải giữ các khối truy cập thường xuyên trong bộ nhớ đệm RAM.

### Sơ đồ Kiến trúc 7 Tầng (Hình 8.1 Nguyên tác)

Để chế ngự sự phức tạp đó, xv6 chia hệ thống tệp thành **7 tầng trừu tượng xếp chồng**, mỗi tầng chỉ dựa vào giao diện sạch sẽ của tầng ngay dưới nó:

```
  ┌─────────────────────────────────────────────────────────────────────┐
  │  Tầng 7: File Descriptor (kernel/file.c, sysfile.c)                 │
  │          Thống nhất tệp, pipe, thiết bị (console) qua struct file   │
  ├─────────────────────────────────────────────────────────────────────┤
  │  Tầng 6: Pathname (kernel/fs.c — namex, namei, nameiparent)         │
  │          Phân giải đường dẫn phân cấp /usr/rtm/xv6/fs.c đệ quy      │
  ├─────────────────────────────────────────────────────────────────────┤
  │  Tầng 5: Directory (kernel/fs.c — dirlookup, dirlink)               │
  │          Thư mục là inode đặc biệt chứa mảng struct dirent (name+in)│
  ├─────────────────────────────────────────────────────────────────────┤
  │  Tầng 4: Inode & Block Allocator (kernel/fs.c — ialloc,iget,bmap..) │
  │          Tệp ẩn danh định danh bởi i-number, mảng direct+indirect   │
  ├─────────────────────────────────────────────────────────────────────┤
  │  Tầng 3: Logging / WAL (kernel/log.c — begin_op, log_write, end_op) │
  │          Gói nhiều lần ghi khối thành giao dịch nguyên tử crash-safe│
  ├─────────────────────────────────────────────────────────────────────┤
  │  Tầng 2: Buffer Cache LRU (kernel/bio.c — bread, bwrite, brelse)    │
  │          Đệm khối đĩa trong RAM + đồng bộ độc quyền từng khối       │
  ├─────────────────────────────────────────────────────────────────────┤
  │  Tầng 1: Disk / VirtIO Driver (kernel/virtio_disk.c)                │
  │          Đọc/ghi khối 1024 byte qua vòng mô tả DMA & ngắt PLIC      │
  └─────────────────────────────────────────────────────────────────────┘
```

### Bố cục Vật lý trên Đĩa (Hình 8.2 Nguyên tác)

Ổ đĩa truyền thống trình diện dữ liệu như dãy tuần tự các cung từ (**sector**) 512 byte. Xv6 chọn kích thước khối hệ thống tệp là **`BSIZE = 1024` byte** (bằng 2 sector) và chia toàn bộ không gian đĩa thành 6 phân vùng cố định do công cụ **`mkfs`** định dạng sẵn từ trước:

```
  Block:    0       1         2 ... (2+nlog-1)     inodes        bitmap          data blocks
        ┌───────┬─────────┬────────────────────┬─────────────┬────────────┬───────────────────────┐
        │ boot  │  super  │        log         │   inodes    │  bit map   │  data  |  data  | ... │
        │       │  block  │ (header + blocks)  │ (dinode[])  │ (1 bit/blk)│ (nội dung tệp & dir)  │
        └───────┴─────────┴────────────────────┴─────────────┴────────────┴───────────────────────┘
```

- **Block 0 (Boot sector)**: Dành cho mã khởi động; hệ thống tệp không chạm tới.
- **Block 1 (Superblock)**: Lưu siêu dữ liệu toàn hệ thống tệp (`struct superblock`): tổng số khối (`size`), số khối dữ liệu (`nblocks`), số inode (`ninodes`), số khối log (`nlog`) và chỉ số khối khởi đầu của vùng log (`logstart`), inode (`inodestart`) và bitmap (`bmapstart`).
- **Vùng Log (từ Block 2)**: Gồm 1 khối tiêu đề (*header block*) theo sau bởi tối đa `LOGSIZE` (30) khối dữ liệu nhật ký phục vụ phục hồi sau mất điện.
- **Vùng Inodes**: Lưu liền kề các `struct dinode` (mỗi `dinode` 64 byte → 16 inode nằm gọn trong một khối 1024 byte).
- **Vùng Bitmap**: Mỗi bit đại diện trạng thái của 1 khối trên đĩa (`0` = trống, `1` = đang sử dụng); 1 khối bitmap 1024 byte quản lý được $1024 \times 8 = 8192$ khối dữ liệu (~8 MB).
- **Vùng Data Blocks**: Toàn bộ các khối còn lại lưu nội dung tệp, thư mục và các khối gián tiếp (*indirect blocks*).

---

## 8.2. Tầng 2: Bộ nhớ đệm Khối — Buffer Cache LRU (`kernel/bio.c`)

Tầng Buffer Cache thực hiện đồng thời **hai sứ mệnh cốt lõi**:
1. **Đồng bộ hóa truy cập đĩa**: Đảm bảo tại mọi thời điểm có **tối đa một bản sao duy nhất** của mỗi khối đĩa tồn tại trong RAM, và tại mỗi khoảnh khắc chỉ **duy nhất một luồng nhân** được phép đọc/sửa bản sao đó (bảo vệ bằng một **sleep-lock `b->lock`** riêng trên từng `struct buf`).
2. **Đệm khối phổ biến (LRU Caching)**: Lưu giữ `NBUF` (30) khối mới dùng gần đây nhất để tránh phải đọc lại từ ổ đĩa chậm chạp.

### Cấu trúc `struct buf` & Danh sách Liên kết Kép MRU–LRU

Hàm `binit()` (`kernel/bio.c:43`) nối toàn bộ mảng tĩnh `bcache.buf[NBUF]` thành một **danh sách liên kết kép vòng (circular doubly-linked list)** khởi đầu tại `bcache.head`. Mỗi `struct buf` chứa:
- `int valid`: Bằng `1` nếu mảng `data[BSIZE]` đã chứa dữ liệu hợp lệ đọc từ đĩa; bằng `0` nếu vừa mới tái chế buffer cho một khối mới và chưa đọc đĩa.
- `int disk`: Cờ đánh dấu trình điều khiển VirtIO đang nắm buffer để thực hiện DMA (cũng dùng làm điều kiện `sleep`/`wakeup` trong `virtio_disk_rw()`).
- `uint dev, blockno`: Định danh thiết bị và số hiệu khối đĩa.
- `struct sleeplock lock`: Khóa ngủ bảo vệ **nội dung** `data[]` của chính khối này.
- `uint refcnt`: Đếm số luồng nhân đang giữ tham chiếu tới buffer này (kể cả đang ngủ chờ `b->lock` hoặc bị tầng `log` ghim lại!).

### Giải phẫu Chu trình `bread()` → `bget()` → `bwrite()` → `brelse()`

```c
// Giao diện công khai của Tầng Buffer Cache (kernel/bio.c)
struct buf* bread(uint dev, uint blockno) {
  struct buf *b = bget(dev, blockno); // Trả về buffer ĐÃ ĐƯỢC KHÓA sleep-lock!
  if (!b->valid) {
    virtio_disk_rw(b, 0);             // Đọc từ ổ đĩa VirtIO (có thể sleep!)
    b->valid = 1;
  }
  return b;
}

void bwrite(struct buf *b) {
  if (!holdingsleep(&b->lock)) panic("bwrite");
  virtio_disk_rw(b, 1);               // Ghi đồng bộ xuống ổ đĩa VirtIO
}

void brelse(struct buf *b) {
  if (!holdingsleep(&b->lock)) panic("brelse");
  releasesleep(&b->lock);             // Nhả sleep-lock nội dung

  acquire(&bcache.lock);
  b->refcnt--;
  if (b->refcnt == 0) {
    // Không còn ai dùng: đưa lên ĐẦU danh sách (MRU — Most Recently Used)!
    b->next->prev = b->prev;
    b->prev->next = b->next;
    b->next = bcache.head.next;
    b->prev = &bcache.head;
    bcache.head.next->prev = b;
    bcache.head.next = b;
  }
  release(&bcache.lock);
}
```

Cơ chế hai vòng lặp tinh tế bên trong **`bget(dev, blockno)`** (`kernel/bio.c:59`):
1. **Vòng lặp 1 (Duyệt xuôi từ `head.next` — MRU trước)**: Tìm xem khối `(dev, blockno)` đã có trong cache chưa. Duyệt từ đầu MRU giúp tối ưu tốc độ tra cứu khi chương trình có tính cục bộ thời gian cao. Nếu tìm thấy (*cache hit*), tăng `b->refcnt++`, **nhả `bcache.lock`**, rồi gọi **`acquiresleep(&b->lock)`** và trả về.
2. **Vòng lặp 2 (Duyệt ngược từ `head.prev` — LRU trước)**: Nếu *cache miss*, phải tái chế một buffer rảnh (`b->refcnt == 0`) cũ nhất. Ngay khi tìm được nạn nhân LRU, `bget()` gán `b->dev = dev`, `b->blockno = blockno`, **`b->valid = 0`** (cực kỳ quan trọng để buộc `bread()` đọc dữ liệu mới từ đĩa thay vì dùng nhầm dữ liệu cũ của khối trước!), đặt `b->refcnt = 1`, **nhả `bcache.lock`**, rồi gọi `acquiresleep(&b->lock)`.
3. **Bất biến đồng thời sống còn**:
   - **`bcache.lock` được giữ liên tục xuyên suốt cả Vòng lặp 1 lẫn Vòng lặp 2** cho tới sau khi ghi xong `(dev, blockno, refcnt = 1)`. Điều này bảo đảm thao tác *"kiểm tra xem khối đã có chưa, nếu chưa thì đăng ký mới"* là **nguyên tử** — hai CPU cùng hỏi một khối chưa đệm không bao giờ cấp phát hai `struct buf` khác nhau cho cùng 1 khối đĩa!
   - **Tại sao gọi `acquiresleep(&b->lock)` NGOÀI `bcache.lock` lại vừa bắt buộc vừa an toàn?** Bắt buộc vì không được gọi `acquiresleep` khi đang giữ spinlock `bcache.lock`; và hoàn toàn an toàn vì `b->refcnt` đã được tăng lên `>= 1` trước khi nhả `bcache.lock`, nên không luồng nào có thể cướp/tái chế `b` cho khối khác!
   - Nếu toàn bộ `NBUF` buffer đều đang có `refcnt > 0`, `bget()` gọi `panic("bget: no buffers")` thay vì ngủ chờ (vì nếu hai luồng cùng giữ buffer này và ngủ chờ buffer kia sẽ dễ dẫn đến deadlock cạn kiệt tài nguyên).

---

## 8.3. Tầng 3: Ghi nhật ký Trước — Write-Ahead Logging (`kernel/log.c`)

Mọi thao tác hệ thống tệp quan trọng (như tạo tệp, xóa tệp, ghi mở rộng tệp hay cắt ngắn tệp `itrunc`) đều phải sửa **nhiều khối đĩa khác nhau**: khối inode, khối thư mục, khối bitmap, khối dữ liệu. Nếu hệ thống mất điện khi mới ghi được một phần các khối đó:
- Giả sử đang cắt ngắn tệp: nếu khối bitmap đã đánh dấu khối dữ liệu là *trống*, nhưng khối inode chưa kịp xóa con trỏ trỏ tới khối đó thì máy sập nguồn! Sau khi khởi động lại, hệ điều hành có thể cấp phát lại đúng khối đó cho một tệp mới của người dùng khác → **hai tệp cùng trỏ vào chung một khối vật lý** (hỏng dữ liệu nghiêm trọng và là lỗ hổng bảo mật chết người trên hệ đa người dùng!).

### Nguyên lý Write-Ahead Logging (WAL) & Thiết kế Giao dịch

Xv6 khắc phục triệt để bài toán mất điện bằng **Write-Ahead Logging (Ghi nhật ký trước)**: các lời gọi hệ thống **không bao giờ ghi trực tiếp** thay đổi vào vị trí thật trên hệ thống tệp trong khi đang chạy. Thay vào đó, mọi lời gọi hệ thống thao tác FS phải bọc mã trong cặp **`begin_op()` ... `end_op()`**, và thay mọi lời gọi `bwrite(bp)` bằng **`log_write(bp)`**:

```c
// Mẫu chuẩn bọc giao dịch nguyên tử (ví dụ trong filewrite, kernel/file.c:135)
begin_op();
ilock(f->ip);
r = writei(f->ip, ...);   // Bên trong gọi log_write(bp) thay vì bwrite(bp)!
iunlock(f->ip);
end_op();
```

Ba cơ chế thông minh bên trong `kernel/log.c`:
1. **Bảo lưu không gian & Chặn tràn Log (`begin_op`)**: Vùng log trên đĩa có dung lượng cố định `LOGSIZE` (30 khối). Biến `log.outstanding` đếm số lời gọi hệ thống đang chạy đồng thời trong giao dịch hiện tại. `begin_op()` bảo thủ giả định mỗi syscall có thể ghi tối đa **`MAXOPBLOCKS = 10`** khối khác nhau; nó sẽ ngủ (`sleep(&log, &log.lock)`) nếu log đang trong quá trình `commit()`, hoặc nếu không gian dự trữ `(log.lh.n + (log.outstanding + 1) * MAXOPBLOCKS) > LOGSIZE`. (Chính vì trần `MAXOPBLOCKS` này mà `filewrite()` phải **chia nhỏ các phép ghi tệp lớn** thành vòng lặp nhiều giao dịch con liên tiếp!).
2. **Ghim Bộ đệm & Hấp thụ Lần ghi (`log_write` — Buffer Pinning & Write Absorption)**:
   - `log_write(bp)` **không hề ghi ra đĩa ngay**! Nó chỉ ghi nhận số hiệu khối `bp->blockno` vào mảng trong RAM `log.lh.block[]` và gọi **`bpin(bp)`** (`b->refcnt++`) để **ghim chặt buffer đó trong Buffer Cache** — tuyệt đối cấm LRU đẩy buffer ra khỏi RAM trước khi giao dịch commit (vì bản sao trong RAM lúc này là nơi duy nhất giữ nội dung đã sửa, vừa không được ghi sớm xuống đĩa thật trước khi commit, vừa phải hiển thị cho các phép đọc tiếp theo trong cùng giao dịch!).
   - **Write Absorption (Hấp thụ ghi trùng)**: Nếu cùng một khối (ví dụ khối chứa nhiều inode hay khối bitmap dùng chung) bị sửa nhiều lần trong cùng một giao dịch, `log_write()` phát hiện `bp->blockno` đã có sẵn trong `log.lh.block[]` và **dùng lại đúng slot cũ**, vừa tiết kiệm không gian log quý giá vừa giảm số lần ghi đĩa vật lý!
3. **Group Commit (Gộp nhiều Syscall vào một Giao dịch)**: Khi nhiều tiến trình cùng gọi `begin_op()` song song, tất cả chúng cùng góp các khối sửa đổi vào chung một giao dịch; `end_op()` chỉ kích hoạt `commit()` khi **`log.outstanding` giảm về đúng `0`** (không còn syscall nào đang dở dang để tránh xé đôi một syscall ra hai giao dịch!). Nhờ đó chi phí cố định của một lần commit (đặc biệt là ghi khối header) được phân bổ cho nhiều lời gọi hệ thống cùng lúc.

:::concept Giải phẫu 4 Pha Commit của Write-Ahead Logging (WAL) & Phục hồi Nguyên tử Trước Mất Điện
Khi `log.outstanding` về `0`, hàm **`commit()`** (`kernel/log.c:191`) đặt cờ `log.committing = 1`, nhả `log.lock` (để không giữ spinlock khi ghi đĩa!) và thực hiện **đúng 4 bước tuần tự nghiêm ngặt**:

```
  Buffer Cache (RAM)               Vùng Log trên Đĩa             Hệ thống Tệp Thật (Home Location)
  ┌────────────────┐              ┌───────────────────┐          ┌──────────────────────────────┐
  │ Khối đã sửa    │──(1) write_─▶│ Logged Blocks     │          │                              │
  │ (đang bị pin)  │     log()    │ (block 3, 4, ...) │          │  (CHƯA BỊ CHẠM TỚI!)         │
  └────────────────┘              ├───────────────────┤          │                              │
         │                        │ Log Header (blk 2)│          │                              │
         │          (2) write_───▶│ n = k, block[0..k]│ ◀══ COMMIT POINT! (Điểm Không Quay Đầu) │
         │             head()     └─────────┬─────────┘          │                              │
         │                                  │ (3) install_trans()│                              │
         └──────────────────────────────────┼───────────────────▶│ Ghi vào vị trí thật + bunpin │
                                            │                    │                              │
                    (4) write_───▶┌─────────▼─────────┐          │                              │
                       head(n=0)  │ Log Header (blk 2)│          │                              │
                                  │ n = 0 (XÓA LOG!)  │          └──────────────────────────────┘
                                  └───────────────────┘
```

**Phân tích mọi điểm mất điện (Crash Point Analysis) khi khởi động lại (`initlog` → `recover_from_log` chạy trong `forkret` trước mọi tiến trình user)**:
- **Mất điện TRƯỚC khi Pha (2) `write_head()` hoàn tất**: Khối tiêu đề Log trên đĩa vẫn có `n == 0`. Khi reboot, `recover_from_log()` đọc header thấy `n == 0` nên bỏ qua toàn bộ log. Vì vị trí thật trên đĩa chưa hề bị đụng tới, trạng thái đĩa nguyên vẹn như thể giao dịch **chưa từng bắt đầu (0%)**!
- **Mất điện SAU Pha (2) `write_head()` nhưng TRƯỚC khi Pha (4) xóa header hoàn tất** (kể cả đang ghi dở giữa chừng Pha (3) `install_trans()`!): Khối tiêu đề Log trên đĩa có `n > 0` và toàn bộ `n` bản sao hoàn chỉnh đã nằm an toàn trong vùng Log. Khi reboot, `recover_from_log()` chạy lại `install_trans()` chép đè lại toàn bộ `n` khối từ Log vào vị trí thật (thao tác **lũy đẳng — idempotent**, lặp lại bao nhiêu lần vẫn cho đúng 1 kết quả!), rồi ghi `n = 0` xóa log. Giao dịch xuất hiện **trọn vẹn 100%**!
- **Tại sao Pha (4) xóa header (`n = 0`) bắt buộc phải xong TRƯỚC khi giao dịch mới được ghi vào vùng Log?** Nếu giao dịch mới kịp ghi đè dữ liệu của nó vào các Logged Blocks trong khi header vẫn còn giữ `n > 0` của giao dịch cũ, một cú mất điện sẽ làm `recover_from_log()` lấy **header của giao dịch cũ ghép với dữ liệu của giao dịch mới** — gây thảm họa ghi nhầm dữ liệu vào sai vị trí đĩa!
:::

---

## 8.4. Tầng 4: Bộ cấp phát Khối (`balloc`/`bfree`) & Tầng Inode

### Bộ cấp phát Khối Đĩa Bitmap (`balloc` / `bfree`)

Hai hàm `balloc(dev)` (`kernel/fs.c:72`) và `bfree(dev, b)` (`kernel/fs.c:92`) quản lý không gian đĩa trống bằng vùng **bitmap** (1 bit cho mỗi khối; `0` là trống, `1` là đang dùng). `balloc()` dùng vòng lặp hai tầng: vòng ngoài duyệt từng khối bitmap `bread(dev, BBLOCK(b, sb))`, vòng trong duyệt `BPB` (8192) bit bên trong khối bitmap đó; khi gặp bit `0`, nó bật thành `1`, gọi `log_write(bp)`, `brelse(bp)`, xóa trắng toàn bộ nội dung khối mới bằng `bzero()` và trả về số hiệu khối.

> **Điểm thú vị về đồng bộ**: Cả `balloc()` lẫn `bfree()` đều **không cần một spinlock riêng cho bitmap**, bởi vì giao diện `bread()` / `brelse()` của Tầng Buffer Cache đã tự động khóa độc quyền từng khối bitmap bằng `b->lock`! Dĩ nhiên, cả hai đều bắt buộc phải gọi bên trong giao dịch `begin_op()`/`end_op()`.

### Hai Diện mạo của Inode: `struct dinode` (Đĩa) vs `struct inode` (RAM)

Thuật ngữ *inode* mang hai nghĩa song hành trong xv6:
1. **`struct dinode` trên đĩa (`kernel/fs.h:32`, 64 byte)**: Chứa `type` (`0` = trống, `T_DIR`, `T_FILE`, `T_DEVICE`), `major`/`minor` (số thiết bị), `nlink` (số mục thư mục đang trỏ vào inode này), `size` (kích thước byte), và mảng **`addrs[NDIRECT + 1]`** (13 số nguyên 32-bit trỏ tới các khối dữ liệu).
2. **`struct inode` trên RAM (`kernel/file.h:17`, lưu trong bảng `itable`)**: Là bản sao hoạt động của `dinode` trong nhân kèm thông tin quản lý runtime: `dev`, `inum`, **`ref`** (số con trỏ C trong nhân đang trỏ tới inode này — từ file descriptor, `p->cwd`, hoặc mã `exec`/`namex`), **`struct sleeplock lock`**, và cờ `valid` (đã nạp `dinode` từ đĩa vào RAM chưa).

### Bốn Cơ chế Đồng bộ & Sự Tách biệt Sống còn giữa `iget()` và `ilock()`

Tầng Inode phối hợp nhịp nhàng **4 cơ chế khóa / tựa-khóa**:
1. **`itable.lock` (Spinlock)**: Bảo vệ tính duy nhất của mỗi `(dev, inum)` trong `itable` và tính chính xác của bộ đếm `ip->ref`.
2. **`ip->lock` (Sleep-lock)**: Bảo vệ độc quyền toàn bộ metadata và nội dung khối dữ liệu của inode đó.
3. **`ip->ref` (In-memory reference count)**: Miễn `ip->ref > 0`, slot trong `itable` được ghim giữ và con trỏ `struct inode *` luôn hợp lệ, không bao giờ bị tái sử dụng cho inode khác.
4. **`ip->nlink` (On-disk hard link count)**: Miễn `ip->nlink > 0`, inode và các khối dữ liệu của nó trên đĩa không bao giờ bị thu hồi.

**Tại sao xv6 tách rời `iget()` (lấy con trỏ, KHÔNG khóa, KHÔNG đọc đĩa) khỏi `ilock()` (chiếm sleep-lock & nạp từ đĩa)?**
- Nhiều tiến trình cần giữ đồng thời các tham chiếu dài hạn tới cùng một inode (như mở cùng một tệp hoặc lấy cùng một thư mục làm `cwd`) mà không được phép giữ khóa suốt đời.
- Quan trọng nhất: trong quá trình tra cứu đường dẫn (`dirlookup` / `namex`), luồng đang giữ khóa thư mục cha `dp`. Nếu `iget()` tự động khóa luôn inode tìm thấy, việc tra cứu đường dẫn `"."` (bí danh của chính `dp`!) sẽ **tự khóa chết (self-deadlock)** ngay lập tức, còn tra cứu `".."` song song giữa hai tiến trình sẽ gây AB–BA deadlock! Nhờ `iget()` trả về inode **chưa khóa nhưng đã tăng `ref`**, bên gọi có thể an toàn gọi `iunlock(dp)` rồi mới `ilock(next)`.

### Giải phẫu `iput()`, Bẫy Transaction của `read()` & Bài toán Orphan Inodes

Hàm **`iput(ip)`** (`kernel/fs.c:337`) giảm `ip->ref`. Khi `ip->ref == 1 && ip->valid && ip->nlink == 0` (tức đây là con trỏ C cuối cùng trong RAM VÀ đã bị `unlink` khỏi mọi thư mục trên đĩa):
- `iput()` chiếm `ip->lock`, gọi `itrunc(ip)` để giải phóng mọi khối dữ liệu, đặt `ip->type = 0`, gọi `iupdate(ip)` ghi xuống đĩa, rồi mới xóa slot `itable` bằng `ip->ref = 0`.
- **Chứng minh an toàn đồng thời của `iput()`**: Không thể có luồng khác chờ `ilock(ip)` để đọc tệp bị xóa, bởi vì khi `nlink == 0` và `ref == 1`, không tồn tại con đường hợp lệ nào để bất kỳ lời gọi hệ thống nào khác lấy thêm tham chiếu tới `ip` (mọi liên kết tên đã biến mất!). Chỉ có `ialloc()` có thể nhìn thấy `type == 0` sau khi `iupdate()` ghi đĩa, nhưng race này **vô hại (benign)** vì `ialloc()` trả về qua `iget()` và bên dùng sau đó sẽ lịch sự chờ `ilock()` cho tới khi `iput()` hoàn tất nhả khóa!
- **Hệ quả bất ngờ cực quan trọng**: Vì bất kỳ lời gọi hệ thống nào chạm tới tệp (kể cả lời gọi tưởng như **chỉ-đọc** như `read()` hay `stat()` nếu tệp bị tiến trình khác `unlink` trong lúc đang đọc!) đều có thể trở thành người cuối cùng gọi `iput()` làm **ghi đĩa giải phóng inode**, nên **mọi lời gọi hệ thống liên quan tới hệ thống tệp đều phải nằm trong giao dịch `begin_op()` / `end_op()`**!
- **Hạn chế Orphan Inodes khi Crash**: Nếu một tiến trình mở tệp rồi `unlink()` nó (`nlink == 0`, `ref == 1`) và hệ thống **mất điện trước khi tiến trình đóng tệp**, khối inode và dữ liệu của tệp đó vẫn bị đánh dấu đang dùng trên đĩa mà không thư mục nào trỏ tới — gọi là **inode mồ côi (orphan inode)** gây rò rỉ dung lượng đĩa vĩnh viễn! Các hệ thống tệp thực tế giải quyết bằng 1 trong 2 cách: (1) quét toàn đĩa khi boot (`fsck`), hoặc (2) duy trì một **danh sách liên kết các orphan inodes ngay trên đĩa** (như `s_last_orphan` trong ext4 superblock) để xóa sạch ngay trong pha phục hồi boot. Xv6 bỏ qua cả hai để giữ mã đơn giản.

### Cấu trúc Khối Dữ liệu (Direct + Single Indirect) & `bmap()` (Hình 8.3 Nguyên tác)

Mỗi `struct dinode` có mảng `addrs[13]`:
- **12 khối trực tiếp (`NDIRECT = 12`)**: Chứa trực tiếp số hiệu của 12 khối đầu tiên → quản lý $12 \times 1024 = \mathbf{12\text{ KB}}$ dữ liệu mà không cần thêm lần đọc đĩa gián tiếp nào (tối ưu cho đa số tệp nhỏ!).
- **1 khối gián tiếp đơn (`addrs[12]`)**: Chứa số hiệu của một khối 1024 byte lưu mảng $1024 / 4 = \mathbf{256}$ (`NINDIRECT`) số hiệu khối dữ liệu `uint` → mở rộng thêm $256 \times 1024 = \mathbf{256\text{ KB}}$.
- **Kích thước tệp tối đa của xv6 (`MAXFILE`)**: $12 + 256 = 268\text{ khối} = \mathbf{268\text{ KB}}$ (274.432 byte).

Hàm **`bmap(ip, bn)`** (`kernel/fs.c:383`) che giấu hoàn toàn cấu trúc 2 tầng này khỏi `readi()` và `writei()`: nhận vào chỉ số khối logic `bn`, tự động tra trực tiếp hoặc đọc khối gián tiếp, và **cấp phát khối mới theo nhu cầu (`balloc`)** mỗi khi gặp phần tử `0`. Nhờ `bmap()`, `readi()` và `writei()` chỉ là vòng lặp đơn giản chép dữ liệu theo từng lát cắt khối giữa Buffer Cache và không gian người dùng/nhân.

---

## 8.5. Tầng 5, 6 & 7: Thư mục, Đường dẫn (`namex`) & Bộ mô tả Tệp (`struct file`)

### Tầng Thư mục (`dirlookup`, `dirlink`) & Tầng Đường dẫn (`namex`)

Một **thư mục** trong xv6 về bản chất chỉ là một inode bình thường mang kiểu `T_DIR`, mà nội dung byte của nó là một mảng liên tiếp các mục **`struct dirent`** (`kernel/fs.h:56`, mỗi mục 16 byte gồm `ushort inum` + `char name[DIRSIZ]` với `DIRSIZ = 14`; `inum == 0` biểu thị ô trống).

- **`dirlookup(dp, name, poff)`**: Quét tuyến tính từng `struct dirent` trong thư mục `dp` (đã được khóa trước bởi người gọi). Khi khớp tên, gọi `iget(dp->dev, de.inum)` và trả về inode **không khóa**.
- **`namex(path, nameiparent, name)`** (`kernel/fs.c:652`): Là động cơ chung cho cả `namei()` (trả về inode đích) lẫn `nameiparent()` (dừng trước thành phần cuối, trả về inode thư mục cha và chép tên cuối vào `name`).
  - Nếu `path` bắt đầu bằng `'/'`, bắt đầu từ `iget(ROOTDEV, ROOTINO)`; ngược lại bắt đầu từ `idup(myproc()->cwd)`.
  - Vòng lặp dùng `skipelem()` bóc từng thành phần tên một:
    1. `ilock(ip)` (cần khóa không phải vì `ip->type` có thể đổi, mà vì chỉ sau `ilock` thì `ip->type` mới chắc chắn đã nạp từ đĩa!). Kiểm tra `ip->type == T_DIR`.
    2. Nếu là `nameiparent` và đã hết phần đuôi → `iunlock(ip)` và trả về `ip`.
    3. Gọi `next = dirlookup(ip, name, 0)`. (Lúc này `next->ref` đã được tăng lên `>= 1` trong khi vẫn giữ `ip->lock`!).
    4. Gọi **`iunlockput(ip)`** — **nhả khóa thư mục cha TRƯỚC khi sang vòng lặp kế tiếp khóa `next`**!
    5. Gán `ip = next` và lặp tiếp.

Thiết kế 5 bước của `namex()` đạt được **ba mục tiêu đồng thời**: (1) **song song hóa tối đa** (hai tiến trình duyệt hai nhánh cây khác nhau không bao giờ chặn nhau dù phải chờ I/O đĩa); (2) **chống race xóa thư mục giữa đường** (nhờ `dirlookup` tăng `next->ref` trước khi `namex` nhả `ip->lock`, dù luồng khác kịp `unlink` `next` ngay sau đó, `next` vẫn tồn tại nguyên vẹn cho tới khi `namex` hoàn tất); (3) **triệt tiêu deadlock với `"."` và `".."`** vì không bao giờ giữ hai khóa thư mục cùng lúc!

### Tầng Bộ mô tả Tệp (`struct file`) & Các Lời gọi Hệ thống (`sysfile.c`)

Tầng trên cùng tạo nên vẻ đẹp đồng nhất *"mọi thứ đều là tệp"* của Unix. Mỗi tiến trình có mảng `p->ofile[NOFILE]` trỏ vào các đối tượng **`struct file`** nằm trong bảng toàn cục **`ftable`** (bảo vệ bởi `ftable.lock`):
- Mỗi `struct file` bọc một nguồn tài nguyên (`FD_PIPE`, `FD_INODE`, `FD_DEVICE`), cờ quyền `readable`/`writable`, bộ đếm tham chiếu `f->ref`, và một **con trỏ vị trí đọc/ghi riêng `f->off`**.
- Gọi `open()` độc lập hai lần tạo ra **hai `struct file` khác nhau** (hai `f->off` độc lập); ngược lại, dùng `dup()` hoặc `fork()` chỉ tăng `f->ref++` để nhiều bộ mô tả tệp **chia sẻ chung cùng một `struct file` và cùng một `f->off`** (nhờ vậy `echo a; echo b` chuyển hướng vào cùng một tệp ghi nối tiếp nhau không đè lên nhau!).
- Trong `fileread()` / `filewrite()`, việc cập nhật `f->off += r` diễn ra ngay **bên trong vùng găng `ilock(f->ip)`**, biến nó thành thao tác nguyên tử giữa các tiến trình cùng chia sẻ một `struct file`.

Ba lời gọi hệ thống tiêu biểu phô diễn sức mạnh của kiến trúc 7 tầng trong `kernel/sysfile.c`:
1. **`sys_link(old, new)`**: Nhờ có giao dịch WAL (`begin_op()`/`end_op()`), `sys_link` chỉ việc tăng `ip->nlink++`, ghi `iupdate(ip)`, rồi thêm mục thư mục mới ở `new` (nếu lỗi khác thiết bị hoặc trùng tên thì giảm lại `ip->nlink--`) mà không phải đau đầu sắp thứ tự ghi đĩa chống sập nguồn!
2. **`create(path, type, major, minor)`**: Là hàm dùng chung cho cả `open(O_CREATE)`, `mkdir` và `mknod`. Nó giữ đồng thời hai sleep-lock là thư mục cha `dp->lock` và inode mới tạo `ip->lock` (để khởi tạo `.` và `..` cho thư mục mới trước khi gắn vào `dp`). **Tại sao giữ 2 khóa inode này không bao giờ deadlock?** Bởi vì `ip` vừa mới được `ialloc()` cấp phát ra và chưa hề có tên trong bất kỳ thư mục nào — tuyệt đối không có luồng thứ hai nào trong toàn hệ thống có thể biết và khóa `ip` trước rồi đòi khóa `dp`!
3. **`sys_open()`**: Phân nhánh gọi `create()` (trả về inode **đã khóa**) nếu có `O_CREATE`, hoặc `namei()` (trả về inode **chưa khóa** nên phải tự `ilock()`). Kiểm tra không cho mở thư mục ở chế độ ghi, sau đó cấp phát `struct file` và slot `fd` trong bảng cục bộ tiến trình.

### Thế giới Thực của Hệ thống Tệp (Mục 8.15 Nguyên tác)

Nguyên tác chỉ rõ các điểm đơn giản hóa của xv6 so với hệ thống tệp sản xuất:
- **Buffer Cache**: Thay vì danh sách liên kết $O(N)$ tách rời bộ nhớ ảo, hệ thống thực dùng bảng băm + cấu trúc LRU phức tạp và **hợp nhất Buffer Cache với hệ thống bộ nhớ ảo (Unified Page Cache)** để hỗ trợ tệp ánh xạ bộ nhớ (`mmap`).
- **Logging**: Log của xv6 chặn toàn bộ syscall khi commit, ghi trọn cả khối 1024B dù chỉ sửa 1 byte, và ghi đồng bộ từng khối một. Các hệ thống thật cho phép giao dịch mới chạy song song với commit cũ, ghi nhật ký ở mức bản ghi/metadata và ghi bất đồng bộ theo lô.
- **Scavenger (`fsck`) vs Logging**: Unix đời đầu dùng chương trình quét toàn đĩa `fsck` lúc boot (mất hàng giờ trên ổ đĩa lớn và không bảo đảm tính nguyên tử syscall), nay đã bị thay thế bởi journaling/CoW.
- **Cấu trúc Thư mục**: Quét tuyến tính `dirlookup()` quá chậm với thư mục hàng trăm nghìn tệp; NTFS, HFS+/APFS, XFS, ZFS, ext4 (HTree) đều tổ chức thư mục thành **cây cân bằng B-tree / B+ tree** cho tốc độ tra cứu $O(\log N)$.
- **Đa đĩa, Lỗi phần cứng & VFS**: Xv6 `panic` ngay khi đĩa lỗi và đóng cứng 1 đĩa duy nhất; hệ thống thật chịu lỗi từng khối, kết hợp nhiều đĩa bằng phần mềm (Software RAID / LVM / ZFS tích hợp quản lý volume + snapshots), và thay các câu lệnh `if (f->type == ...)` bằng **bảng con trỏ hàm VFS (Virtual File System)** hỗ trợ cả ổ đĩa cục bộ, `/proc`, mạng NFS hay hệ thống tệp user-space (FUSE).

---

## 8.6. Chương 9 Nguyên tác: Tổng kết Đồng thời (Concurrency Revisited)

Chương 9 (*Concurrency revisited*) là chương ngắn nhưng chứa đựng **trí tuệ cô đọng bậc nhất của toàn bộ giáo trình MIT 6.1810**: nhìn xuyên qua toàn bộ 10.000 dòng mã nhân xv6 để tổng kết những tình huống mà quy tắc *"cứ đặt `acquire`/`release` quanh biến là xong"* không còn đủ, và phân loại chúng thành 4 nhóm kỹ thuật bậc thầy.

### 1. Bốn Mẫu Dùng Khóa Tinh vi (Locking Patterns — Mục 9.1)

1. **Khóa Tập hợp + Khóa Từng Phần tử (Set Lock + Per-Item Lock)**:
   - *Bài toán*: Mỗi `struct buf` có `b->lock`, nhưng nếu khối đĩa `X` **chưa có trong cache**, chẳng có `struct buf` nào để mà khóa — hai CPU cùng tìm `X` sẽ tạo ra 2 bản sao trùng lặp!
   - *Mẫu giải pháp*: Dùng một khóa toàn cục (`bcache.lock` hoặc `itable.lock`) bảo vệ **tập hợp định danh các phần tử đang đệm**, kết hợp với một khóa riêng cho **từng phần tử** (`b->lock` hoặc `ip->lock`). Giữ set-lock để tìm/đăng ký nguyên tử và tăng `refcnt`, rồi nhả set-lock trước khi khóa riêng phần tử đó.
2. **Chiếm Khóa và Nhả Khóa ở Khác Hàm, Khác Luồng, Thậm chí Khác CPU**:
   - Đừng nghĩ khóa thuộc về một *hàm* hay một *đại lý cố định*. Bản chất chính xác của khóa là **đánh dấu điểm bắt đầu và điểm kết thúc của một chuỗi thao tác phải có tính nguyên tử**.
   - Ví dụ 1: `yield()` chiếm `p->lock`, nhưng `scheduler()` (một luồng khác trên cùng CPU) mới là bên nhả `p->lock`!
   - Ví dụ 2: `ilock()` gọi `acquiresleep(&ip->lock)` trên CPU 0, rồi tiến trình đi ngủ chờ đĩa VirtIO, lát sau tỉnh dậy chạy trên **CPU 3** và gọi `iunlock()` nhả khóa trên CPU 3!
3. **Thu hồi Đối tượng có Khóa Nhúng Bên trong (Freeing an Object with an Embedded Lock)**:
   - Nếu `struct pipe` chứa chính `pi->lock` bên trong nó, việc đang giữ `pi->lock` **không đủ an toàn để gọi `kfree(pi)`**! Bởi vì một CPU khác có thể đang quay vòng trong `acquire(&pi->lock)` — giải phóng vùng nhớ chứa `pi` sẽ phá hủy luôn chính cái khóa mà CPU kia đang đọc!
   - *Mẫu giải pháp*: Bắt buộc kết hợp **đếm tham chiếu / cờ mở** (`pi->readopen` và `pi->writeopen` trong `pipeclose()`, `ip->ref` trong `iput()`): chỉ được phép giải phóng đối tượng khi đã chứng minh chắc chắn **không còn bất kỳ tham chiếu nào khác** có thể chạm tới nó nữa.
4. **Tại sao Phải Khóa Quanh Biến Đơn (`p->killed`)? — C Undefined Behavior & Register Caching**:
   - Xét `setkilled()` (chỉ ghi `p->killed = 1`) và `killed()` (chỉ đọc `p->killed`). Một người viết C thiếu kinh nghiệm sẽ nghĩ *"chỉ đọc/ghi 1 số `int` thì cần gì khóa?"*.
   - **Sai lầm chí mạng!** Theo chuẩn ngôn ngữ C (*C11/C17 Memory Model*), truy cập đồng thời không đồng bộ vào cùng ô nhớ mà có ít nhất 1 phép ghi là **Data Race → Hành vi Không xác định (Undefined Behavior — UB)**! Trình biên dịch hoàn toàn hợp pháp khi tối ưu vòng lặp gọi `killed()` bằng cách **nạp `p->killed` vào thanh ghi CPU đúng 1 lần duy nhất** rồi đọc mãi giá trị cũ đó — khiến tiến trình **không bao giờ nhìn thấy cờ `p->killed = 1`** từ CPU khác! Bọc `acquire(&p->lock)` / `release(&p->lock)` quanh `p->killed` vừa loại bỏ C UB vừa tạo rào cản chống lưu đệm thanh ghi.

### 2. Bốn Mẫu "Tựa Khóa" Không Cần Giữ Khóa Tường minh (Lock-like Patterns — Mục 9.2)

1. **Cờ trạng thái & Bộ đếm tham chiếu chống giải phóng sớm**: Dù chính bản thân biến `p->state`, `f->ref`, `ip->ref`, `b->refcnt` được bảo vệ bằng khóa khi cập nhật, nhưng **chính giá trị của chúng** mới là thứ đóng vai trò "chốt giữ" ngăn đối tượng bị hủy hay tái sử dụng sau khi khóa đã nhả!
2. **Dùng Reference Count làm Khóa Chia sẻ (Shared Lock)**: Như đã thấy trong `namex()`, `ip->ref > 0` cho phép nhiều tiến trình đồng thời đi qua cùng một thư mục mà thư mục không thể bị xóa khối đĩa, giải quyết gọn gàng deadlock của `"."` và `".."`.
3. **Bảo vệ Biến thiên theo Vòng đời & Quyền Sở hữu Cấu trúc Ngầm (Implicit Structural Ownership)**:
   - Một trang vật lý 4 KB duy nhất trong xv6 có thể trải qua **ba cơ chế bảo vệ hoàn toàn khác nhau** trong đời nó:
     - *Khi đang trống*: được bảo vệ bởi spinlock **`kmem.lock`**.
     - *Khi cấp phát cho một pipe*: được bảo vệ bởi spinlock nhúng **`pi->lock`**.
     - *Khi cấp phát làm bộ nhớ người dùng cho tiến trình mới trong `fork()`*: **KHÔNG được bảo vệ bởi bất kỳ khóa nào cả!** Thay vào đó, **cấu trúc logic của nhân** bảo đảm độc quyền: đầu tiên chỉ tiến trình cha sở hữu nó lúc sao chép trong `fork()`, rồi tiến trình con độc quyền dùng nó khi chạy (vì `kalloc()` không bao giờ cấp trang này cho ai khác cho tới khi được `kfree()`), và cuối cùng khi con chết thành `ZOMBIE`, quyền sở hữu lại quay về tiến trình cha trong `wait()` để trả lại `kfree()`.
4. **Tắt ngắt làm Khóa Chống Di cư CPU**: Bao quanh `mycpu()` bằng `push_off()` / `pop_off()` biến đoạn mã thành nguyên tử đối với ngắt bộ định thời để ngăn luồng bị chuyển sang CPU khác giữa chừng.

### 3. Ba Tình huống Không Dùng Khóa (No Locks at All — Mục 9.3)

1. **Lệnh nguyên tử phần cứng trong Spinlock**: Bản thân `acquire()`/`release()` không dùng khóa phần mềm nào bao ngoài nó, mà dựa vào "khóa phần cứng" bên trong lệnh `amoswap`.
2. **Biến đồng bộ khởi động `volatile static int started` (`kernel/main.c:7`)**: Giữ các CPU phụ đứng chờ trong vòng lặp cho tới khi CPU 0 khởi tạo xong toàn bộ nhân (`__sync_synchronize(); started = 1;`). Từ khóa `volatile` buộc trình biên dịch thực sự phát sinh lệnh đọc/ghi bộ nhớ thay vì tối ưu vòng lặp `while(started == 0);` thành vòng lặp vô tận chết!
3. **Phân pha Đọc/Ghi + Rào cản Bộ nhớ Ngầm trong `fork()`**: Cha ghi dữ liệu vào các trang nhớ mới của con trên CPU 0, còn con đọc các trang nhớ đó trên CPU 1 mà không có khóa riêng bảo vệ các trang này. Về logic thời gian thì không có race (con chưa chạy trước khi cha ghi xong), nhưng dưới mô hình bộ nhớ yếu **RVWMO**, nếu không có rào cản bộ nhớ thì CPU 1 vẫn có thể không thấy dữ liệu cha vừa ghi! Điều cứu xv6 là **tính bắc cầu rào cản (`__sync_synchronize()`)**: sau khi chép xong trang nhớ, cha chiếm/nhả `p->lock` để đặt con thành `RUNNABLE` (phát `fence rw,rw`), và CPU 1 khi chạy `scheduler()` chiếm `p->lock` của con (cũng phát `fence rw,rw`) — thiết lập quan hệ *happens-before* bảo đảm CPU 1 nhìn thấy trọn vẹn 100% byte cha đã ghi!

:::concept Ma trận Mẫu Đồng thời trong xv6 (Chương 9): Bức tranh Tổng hợp Toàn Nhân
| Mẫu Đồng thời | Ví dụ Điển hình trong xv6 | Cơ chế cốt lõi | Bẫy né tránh được |
| :--- | :--- | :--- | :--- |
| **Set Lock + Item Lock** | `bcache.lock` + `b->lock`; `itable.lock` + `ip->lock` | Khóa tập hợp để tra/cấp phát nguyên tử + tăng `refcnt`; khóa phần tử ngoài set-lock | Trùng lặp bản sao trong cache; giữ spinlock khi gọi sleep-lock |
| **Cross-Context Handoff** | `yield()` → `scheduler()`; `ilock()` (CPU A) → `iunlock()` (CPU B) | Khóa bọc trọn *chuỗi nguyên tử* thay vì gắn vào 1 hàm/CPU | CPU khác chạy trên stack chưa giải phóng; khóa treo khi tiến trình di cư |
| **Refcount Teardown** | `pipeclose()` (`readopen`/`writeopen`); `iput()` (`ip->ref`) | Chỉ giải phóng vùng nhớ khi tham chiếu cuối cùng về 0 | Use-After-Free trên chính spinlock nhúng bên trong đối tượng |
| **Single-Var Lock** | `setkilled()` / `killed()` dùng `p->lock` | Khóa quanh biến `int` đơn lẻ | C Data Race Undefined Behavior & tối ưu hóa giữ biến trong thanh ghi |
| **Implicit Ownership** | Trang nhớ user trong `fork()` → chạy → `wait()` | Chuyển giao quyền sở hữu độc nhất theo pha vòng đời + rào cản ngầm từ `p->lock` | Tốn khóa vô ích trên từng trang RAM người dùng; lỗi nhìn thấy bộ nhớ cũ trên RVWMO |
:::

### 4. Phân tích Tính Song song (Parallelism — Mục 9.4) & Chương 10 Summary

Khóa vốn sinh ra để **kiềm chế sự song song nhằm đổi lấy tính đúng đắn**. Mục 9.4 đánh giá thẳng thắn mức độ song song hóa thực sự của xv6 qua ba ví dụ đối chiếu:
- **Pipes (Song song tốt giữa nhiều pipe)**: Mỗi pipe có `pi->lock` riêng nên các cặp tiến trình giao tiếp qua các pipe khác nhau chạy song song hoàn toàn trên nhiều lõi; chỉ trên *cùng một pipe* thì bên đọc và bên ghi mới phải chờ khóa nhau.
- **Context Switching (Song song một phần)**: Hai CPU có thể gọi `yield()`, `sched()` và `swtch()` hoàn toàn song song vì mỗi tiến trình có `p->lock` riêng. Nhưng khi cả hai cùng vào vòng quét tuyến tính `scheduler()` tìm tiến trình `RUNNABLE` trong bảng `proc[]` chung, chúng sẽ va chạm trên `p->lock` của từng tiến trình!
- **`fork()` song song (Nhiều điểm nghẽn thô nhưng pha nặng lại song song!)**: Hai CPU cùng gọi `fork()` sẽ tranh chấp nhau ở `pid_lock`, `kmem.lock` (cấp phát trang) và quét bảng `proc[]`, **nhưng** phần tốn thời gian nhất — sao chép nội dung trang bộ nhớ người dùng (`memmove`) và điền các mục PTE bảng trang — lại chạy **song song 100%**!

> **Bài học thực chứng của Chương 9**: Đừng tối ưu khóa theo cảm tính! Việc thay một khóa thô bằng thiết kế phức tạp hơn có đáng công hay không hoàn toàn phụ thuộc vào **đo đạc trên tải thực tế (measurement on realistic workloads)**: tần suất gọi, thời gian giữ khóa tranh chấp, số lõi CPU và việc liệu có nút cổ chai nào lớn hơn ở chỗ khác hay không.

### Chương 10 Nguyên tác (Summary): Tinh hoa Bất biến vs Hiện thực Minh họa

Khép lại hành trình đọc mã nhân từng dòng của MIT xv6, Chương 10 vạch ra ranh giới sáng rõ giữa hai lớp tri thức trong cuốn sách:
1. **Những dòng mã kết tinh Tinh hoa Bất biến của Hệ điều hành** — mỗi dòng đều mang ý nghĩa kiến trúc sống còn và lặp lại trong mọi hệ điều hành hiện đại (Linux, Windows, macOS, seL4):
   - Ranh giới cách ly đặc quyền User/Kernel (`sstatus`, `ecall`/`sret`, trampoline, bảng trang Sv39).
   - Cơ chế chuyển ngữ cảnh lưu/khôi phục thanh ghi (`swtch.S`) và ngăn xếp lập lịch tách biệt.
   - Đồng bộ đa lõi bằng lệnh nguyên tử (`amoswap`), thứ tự khóa chống deadlock, rào cản bộ nhớ (`fence rw,rw`) và chống *lost wakeup* (`sleep`/`wakeup`).
   - Ghi nhật ký giao dịch nguyên tử (*Write-Ahead Logging*) bảo toàn dữ liệu trước mất điện.
2. **Những dòng mã chỉ là Hiện thực Minh họa có thể thay thế dễ dàng**: Thuật toán lập lịch xoay vòng $O(N)$, danh sách đệm liên kết tuyến tính, bảng inode cố định một ổ đĩa hay log đồng bộ đơn giao dịch — những thứ mà các hệ điều hành sản xuất thay bằng cây đỏ-đen EEVDF, B+ tree, Copy-on-Write và `io_uring`.

Tất cả những ý tưởng đó được trình bày thông qua **giao diện lời gọi hệ thống Unix** (1974) — một giao diện hẹp nhưng kết hợp đa năng kỳ diệu đã vượt qua hơn nửa thế kỷ thử thách và vẫn định hình điện toán hiện đại.

---

:::modern2026 Lưu trữ, I/O & Thiết kế Nhân năm 2026: Journaling (ext4/XFS) vs Copy-on-Write (Btrfs/ZFS/bcachefs), NVMe & `io_uring`, và Làn sóng Nhân Hiện đại | status=evolved
Từ hệ thống tệp 7 tầng 268 KB với Write-Ahead Logging đồng bộ của xv6, tầng lưu trữ và kiến trúc nhân hệ điều hành năm 2026 đã tiến hóa vượt bậc trên ba mặt trận chiến lược:

1. **Hệ thống Tệp Hiện đại: Journaling (ext4, XFS) vs Copy-on-Write (ZFS, Btrfs, bcachefs)**:
   - **Journaling Thế hệ mới (ext4 / XFS)**: Kế thừa trực tiếp tư tưởng Write-Ahead Logging của xv6 nhưng khắc phục mọi nhược điểm: dùng **Extents** (lưu dải khối liên tiếp thay cho mảng block rời rạc giúp hỗ trợ tệp hàng trăm TB), **B+ tree / HTree** cho thư mục hàng triệu tệp, **Delayed Allocation**, **Metadata-only Journaling** (chế độ `data=ordered` trên ext4 chỉ ghi metadata vào journal để không bị ghi gấp đôi dữ liệu người dùng!), và **Asynchronous Log Commit** cho phép nhiều giao dịch xếp chồng song song.
   - **Kiến trúc Copy-on-Write — CoW (OpenZFS, Btrfs, và `bcachefs` mới nổi trên Linux 6.7+)**: Đảo ngược hoàn toàn triết lý ghi đè tại chỗ + WAL! Mọi sửa đổi dữ liệu hay metadata đều được **ghi sang các khối trống MỚI**, sau đó cập nhật con trỏ gốc (*Uberblock / Superblock root*) bằng một thao tác nguyên tử duy nhất (tạo thành cây Merkle bất biến). CoW tự nhiên mang lại:
     - **Crash Consistency không cần nhật ký replay** và **triệt tiêu lỗi RAID Write Hole**.
     - **End-to-End Checksums (CRC32C / BLAKE2b / SHA256)** lưu ở nút cha để phát hiện và tự chữa lành hỏng dữ liệu âm thầm (*silent bit-rot*) — điều ext4/XFS cổ điển không tự phát hiện trên dữ liệu người dùng.
     - **Snapshots & Clones tức thời ($O(1)$)**, nén trong suốt (Zstd/LZ4), chống trùng lặp dữ liệu và gộp quản lý đa đĩa (multi-device pooling) ngay trong hệ thống tệp.

2. **Cuộc Cách mạng I/O Lưu trữ: Ổ cứng NVMe & Giao diện Bất đồng bộ `io_uring`**:
   - Mô hình I/O đồng bộ từng khối của xv6 (`read()` → chặn ngủ chờ đĩa → thức dậy → lặp lại) sinh ra hàng triệu lời gọi hệ thống và chuyển ngữ cảnh, trở thành nút cổ chai chí mạng trước ổ **NVMe PCIe Gen 5** (đạt >14 GB/s và hàng triệu IOPS với độ trễ chỉ vài chục micro giây!).
   - **`io_uring`** (do Jens Axboe thiết kế trên Linux, trưởng thành toàn diện trên Linux 6.x năm 2026) tái định nghĩa hoàn toàn giao diện I/O: thay vì gọi syscall cho từng thao tác, ứng dụng và nhân **chia sẻ chung hai bộ đệm vòng không khóa trong bộ nhớ dùng chung** — **Submission Queue (SQ)** và **Completion Queue (CQ)** (tương tự chính mô hình hàng đợi phần cứng NVMe!).
   - Ứng dụng có thể nộp hàng trăm yêu cầu đọc/ghi/mở tệp/mạng vào SQ và gặt kết quả từ CQ với **rất ít — hoặc bằng 0 — lời gọi hệ thống** (ở chế độ `SQPOLL` có luồng nhân chuyên thăm dò SQ, kết hợp `Registered Buffers`, `Fixed Files` và `NVMe Passthrough` `IORING_OP_URING_CMD` đẩy thông lượng vượt mốc chục triệu IOPS trên một máy chủ!).

3. **Xu hướng Thiết kế Nhân Hệ điều hành năm 2026: An toàn Bộ nhớ (Rust), RCU VFS & Kiểm chứng Hình thức**:
   - **Lockless Path Walking (Linux VFS RCU-walk)**: Trong Linux hiện đại, tra cứu đường dẫn thông thường (`/usr/bin/ls`) đi qua **RCU-walk** hoàn toàn **không chiếm bất kỳ khóa nào lẫn không ghi tăng biến `refcnt`** (tránh *cache-line bouncing* trên thư mục gốc `/` bị hàng trăm lõi cùng tra cứu mỗi micro giây!), chỉ lùi về *ref-walk* có khóa khi gặp *cache miss*!
   - **Rust-for-Linux & Nhân An toàn Bộ nhớ**: Hàng thập kỷ lỗ hổng CVE nhân (tràn bộ đệm, Use-After-Free khi thu hồi khóa nhúng, data races) đã thúc đẩy làn sóng tích hợp **Rust** vào nhân Linux 6.x (hỗ trợ trình điều khiển NVMe, mạng PHY, Binder Android, hệ thống tệp) và các nhân viết hoàn toàn bằng Rust — nơi hệ thống **Ownership & Borrow Checker** ép buộc ngay tại lúc biên dịch các quy tắc *quyền sở hữu ngầm* và *đồng bộ `Send`/`Sync`* mà Chương 9 xv6 phải giữ bằng kỷ luật thủ công!
   - **eBPF & Formal Verification (seL4)**: Kết hợp khả năng quan sát và lập trình động an toàn trong nhân bằng **eBPF** (theo dõi độ trễ mọi lock, I/O, page fault ở chế độ sản xuất không cần biên dịch lại nhân) cùng tiến bộ của **kiểm chứng toán học hình thức** (kế thừa từ vi nhân **seL4** được trích dẫn ngay trong tài liệu tham khảo [8] của xv6!) mở ra kỷ nguyên những hệ thống lõi vừa đạt hiệu năng cực đại vừa có bảo chứng an toàn nghiêm ngặt.
:::

---

## 8.7. Tóm tắt Toàn bộ Chương 8–10 & Phân tích Bài tập Trọng tâm

### Bảng Tổng kết 7 Tầng Hệ thống Tệp xv6

| Tầng | Tệp nguồn | Cấu trúc chính | Cơ chế đồng bộ trọng tâm | Điểm sáng kiến trúc |
| :--- | :--- | :--- | :--- | :--- |
| **1. Disk / VirtIO** | `virtio_disk.c` | Vòng DMA `desc`/`avail`/`used` | `vdisk_lock` + `sleep(&b->disk)` | DMA truyền trực tiếp khối 1024B vào `b->data` |
| **2. Buffer Cache** | `bio.c` | Danh sách kép `bcache.head` (`NBUF=30`) | `bcache.lock` + `b->lock` (sleep) + `refcnt` | Độc nhất 1 bản sao/khối; quét MRU hit / LRU evict |
| **3. Logging (WAL)** | `log.c` | `struct logheader` + `LOGSIZE=30` | `log.lock` + `bpin()` + `outstanding` | 4 pha commit nguyên tử; Group Commit & Absorption |
| **4. Block & Inode** | `fs.c` | `dinode`, `inode`, `itable`, bitmap | `itable.lock` + `ip->lock` + `ref` + `nlink` | Tách `iget`/`ilock`; 12 direct + 256 indirect (268 KB) |
| **5. Directory** | `fs.c` | `struct dirent` (16B: `inum` + 14B tên) | `dp->lock` (chỉ giữ 1 khóa khi tìm) | `dirlookup()` trả inode mở khóa tránh deadlock `.`/`..` |
| **6. Pathname** | `fs.c` | `namex()`, `namei()`, `nameiparent()` | Khóa luân phiên từng bước + `ip->ref` | Duyệt song song đa nhánh & miễn nhiễm race `unlink` |
| **7. File Descriptor** | `file.c`, `sysfile.c` | `struct file`, `ftable`, `p->ofile[]` | `ftable.lock` + `ilock(f->ip)` | Thống nhất File/Pipe/Device; chia sẻ offset khi `dup`/`fork` |

### Phân tích Hướng dẫn một số Bài tập Tiêu biểu (Chương 8 & 9 Nguyên tác)

1. **Tại sao `balloc()` và `ialloc()` gọi `panic()` (hoặc trả `0`) khi hết chỗ, còn `filealloc()` lại trả lỗi nhẹ nhàng cho user?**
   - *Phân tích*: Trong thực tế, một ứng dụng mở quá nhiều tệp (cạn bảng `ftable`) là lỗi hoàn toàn phổ biến ở mức người dùng, nhân phải trả về lỗi `ENFILE`/`EMFILE` (`-1`) mà không làm sập máy. Tương tự, một hệ thống tệp sản xuất phải trả về `ENOSPC` từ `balloc()`/`ialloc()` và cuộn lại sạch sẽ mọi cập nhật trước đó thay vì `panic`, nhưng trong xv6 xử lý lỗi giữa chừng giao dịch nhiều bước sẽ làm phình to mã giảng dạy.
2. **Nếu tệp `ip` bị tiến trình khác `unlink` ngay giữa `iunlock(ip)` và `dirlink()` trong `sys_link()`, liên kết mới có hợp lệ không?**
   - *Phân tích*: **Hoàn toàn hợp lệ!** Trước khi `iunlock(ip)`, `sys_link()` đã kịp tăng `ip->nlink++` (lên ít nhất `2`) và ghi `iupdate(ip)` xuống đĩa; nên nếu tiến trình kia `unlink` tên cũ thì `ip->nlink` chỉ giảm từ `2` xuống `1` (chưa về `0`, không bị xóa!). Sau đó `dirlink()` gắn tên mới vào, khớp chuẩn xác với `nlink == 1`!
3. **Tại sao `sys_chdir()` có thể gọi `iunlock(ip)` *sau* `iput(cp->cwd)` mà không bị deadlock?**
   - *Phân tích*: `iput(cp->cwd)` chỉ khóa `cp->cwd` khi `ref == 1 && nlink == 0` (tức `cp->cwd` đã bị `unlink` khỏi cây thư mục và không còn tiến trình nào khác giữ tham chiếu tới nó!). Vì không ai khác sở hữu tham chiếu tới `cp->cwd`, không thể tồn tại tiến trình thứ hai nào đang giữ `cp->cwd` rồi đòi khóa `ip` để tạo chu trình AB–BA deadlock!
4. **Hỗ trợ Tệp lớn (Double-Indirect Blocks), Liên kết mềm (Symbolic Links) & `mmap` (Bài tập 8.9–8.11)**:
   - *Phân tích*: Thay 1 direct block (giảm `NDIRECT` từ `12` xuống `11`) thành con trỏ **gián tiếp kép (doubly-indirect block)** chứa 256 con trỏ tới 256 khối gián tiếp đơn → tăng dung lượng tệp tối đa lên $11 + 256 + 256 \times 256 = 65.803$ khối (~65,8 MB)! Hỗ trợ **Symbolic Links** chỉ cần thêm loại inode mới `T_SYMLINK` lưu chuỗi đường dẫn đích làm dữ liệu tệp, cho `sys_open()` đệ quy giải phân giải tối đa N vòng (ví dụ 10 vòng để chặn vòng lặp vô hạn `a -> b -> a`).
5. **Tối ưu Song song cho Pipe, `scheduler()` và `fork()` (Bài tập Chương 9)**:
   - *Phân tích*: Với **Pipe**, có thể chuyển sang hàng đợi vòng không khóa một-đọc-một-ghi (SPSC Lock-Free Ring Buffer dùng `acquire`/`release` memory barriers trên `nread`/`nwrite`, chỉ dùng khóa khi cần `sleep`/`wakeup`) để đọc và ghi cùng một pipe chạy song song trên hai CPU! Với **`scheduler()`**, chuyển từ bảng `proc[]` quét chung sang **Per-CPU Runqueues** (hàng đợi `RUNNABLE` riêng từng lõi kèm cơ chế *work-stealing*) sẽ triệt tiêu tranh chấp khóa `p->lock` giữa các lõi CPU khi tìm việc.
