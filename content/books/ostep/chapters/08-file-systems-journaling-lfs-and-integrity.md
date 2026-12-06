# Chương 8: Hệ thống Tệp (VSFS · FFS), Ghi nhật ký (Journaling), LFS & Toàn vẹn Dữ liệu

Sau khi nắm vững bản chất cơ học của đĩa từ, toán học RAID và vật lý NAND Flash ở Chương 7, chúng ta bước vào đỉnh cao của Trụ cột Lưu trữ Bền vững (Persistence): **Hệ thống Tệp (File Systems)** — phần mềm thuần túy biến một mảng tuyến tính hàng tỷ sector vô tri thành cây thư mục trực quan, tốc độ cao, chống chịu được mất điện đột ngột và tự bảo vệ trước sự suy thoái âm thầm của phần cứng.

Chương 8 tổng hợp và giải phẫu trọn vẹn sáu chương kinh điển khép lại phần lưu trữ trong OSTEP: **`file-intro`** (Chương 39 — Giao diện Tệp & Thư mục UNIX), **`file-implementation`** (Chương 40 — Hiện thực VSFS), **`file-ffs`** (Chương 41 — Cục bộ hóa & Berkeley Fast File System), **`file-journaling`** (Chương 42 — Nhất quán sau sự cố với `fsck` & Write-Ahead Logging), **`file-lfs`** (Chương 43 — Hệ thống tệp cấu trúc nhật ký LFS), và **`file-integrity`** (Chương 45 — Toàn vẹn dữ liệu, Checksum & chống Misdirected/Lost Writes), kết nối thẳng tới kỷ nguyên **Copy-on-Write (`ZFS`, `Btrfs`, `APFS`, `bcachefs`)** và **lưu trữ phân tán / NVMe-oF** năm 2026.

---

## 8.1. Giao diện Hệ thống Tệp UNIX: Tệp, Thư mục, Liên kết & An toàn (`file-intro`)

### Hai Trừu tượng Cốt lõi & Vòng đời Mô tả Tệp (File Descriptors)

Hệ điều hành ảo hóa thiết bị lưu trữ bền vững thông qua hai trừu tượng thanh lịch:
1. **Tệp (File)**: Một mảng byte tuyến tính có thể đọc/ghi, mang một định danh cấp thấp duy nhất trong phân vùng gọi là **số inode (inode number / i-number)**. Hệ điều hành cố ý không áp đặt định dạng lên nội dung tệp — mọi quy ước đuôi `.c`, `.jpg` chỉ thuộc về tầng ứng dụng.
2. **Thư mục (Directory)**: Một loại tệp đặc biệt có `i-number` riêng, nhưng nội dung được nhân kiểm soát chặt chẽ là danh sách các cặp **`(tên người đọc, i-number)`** tạo thành một cây phân cấp bắt đầu từ gốc **`/`**. Mọi thư mục rỗng mới tạo bằng `mkdir()` đều mặc định chứa hai mục đặc biệt: **`.`** (trỏ về chính nó) và **`..`** (trỏ về thư mục cha). Nhờ tính thống nhất định danh (*uniform naming*), UNIX đặt mọi thứ — tệp đĩa, USB, đường ống, thiết bị (`/dev`), thậm chí tiến trình (`/proc`) — dưới cùng một cây thư mục nhờ cơ chế **`mkfs`** (khởi tạo FS lên phân vùng) và **`mount`** (gắn FS vào một điểm gắn *mount point* bất kỳ trên cây).

Khi theo dõi lệnh `cat foo` bằng **`strace`**, ta thấy rõ luồng giao tiếp chuẩn mực:
- `open("foo", O_RDONLY)` trả về **Mô tả tệp (File Descriptor — FD)** có giá trị **`3`** (vì `0`, `1`, `2` đã dành sẵn cho `stdin`, `stdout`, `stderr`).
- Mỗi tiến trình có mảng `ofile[NOFILE]` trỏ tới một mục trong **Bảng Tệp Mở toàn hệ thống (Open File Table)** lưu `ref` (bộ đếm tham chiếu), quyền đọc/ghi, con trỏ `struct inode *ip` và **vị trí đọc/ghi hiện tại (`off`)**.
- **`lseek(fd, offset, whence)`** (`SEEK_SET`, `SEEK_CUR`, `SEEK_END`) **chỉ thay đổi giá trị biến `off` trong RAM** của Open File Table — hoàn toàn **không phát sinh bất kỳ thao tác tìm rãnh đĩa (*disk seek*) nào**!
- Hai tiến trình mở cùng một tệp độc lập sẽ có 2 mục Open File Table riêng (2 con trỏ `off` độc lập). Ngược lại, sau **`fork()`** (cha–con) hoặc **`dup()` / `dup2()`** (chuyển hướng I/O trong shell), hai FD sẽ **chia sẻ chung 1 mục Open File Table** (`refcnt = 2`) và dùng chung một vị trí `off`!

### `fsync()`, `rename()` Nguyên tử, Hard Link vs Symlink & Lỗ hổng TOCTTOU

- **Bền vững Tường minh với `fsync(fd)`**: Bình thường `write()` chỉ ghi vào bộ nhớ đệm RAM (trễ 5–30 giây mới đẩy xuống đĩa). Các ứng dụng trọng yếu như CSDL phải gọi **`fsync(fd)`** để ép toàn bộ dữ liệu bẩn xuống đĩa vật lý. **Chi tiết sống còn thường bị bỏ sót (Pillai et al., OSDI '14)**: khi tạo một tệp mới `foo`, gọi `fsync(fd)` trên `foo` chỉ đảm bảo nội dung tệp xuống đĩa; muốn tên tệp `foo` thực sự tồn tại bền vững sau mất điện, ứng dụng còn phải gọi **`fsync()` lên cả thư mục cha chứa `foo`**!
- **Cập nhật Tệp Nguyên tử bằng `rename(old, new)`**: Lời gọi `rename()` được thiết kế nguyên tử trước mất điện. Vì thế mọi trình soạn thảo tin cậy đều cập nhật `foo.txt` theo quy trình 4 bước: mở `foo.txt.tmp` → `write()` nội dung mới → `fsync(fd)` → `close(fd)` → **`rename("foo.txt.tmp", "foo.txt")`**. Nếu mất điện ở bất kỳ khoảnh khắc nào, `foo.txt` hoặc vẫn là bản cũ hoàn chỉnh, hoặc đã là bản mới hoàn chỉnh!
- **Giải mã `unlink()` — Hard Link vs Symbolic Link**:
  - **Hard Link (`ln file file2`)**: Tạo thêm một mục tên mới trong thư mục trỏ vào **cùng một số inode gốc** (không sao chép dữ liệu) và tăng `st_nlink` (bộ đếm liên kết) trong inode lên `1`. Do đó lệnh xóa tệp có tên là **`unlink()`**: nó gỡ bỏ liên kết tên khỏi thư mục và giảm `st_nlink` đi 1; hệ thống tệp **chỉ thực sự thu hồi inode và các khối dữ liệu khi `st_nlink == 0`** (và không còn tiến trình nào đang mở tệp!). Hard link có hai giới hạn: không thể tạo tới thư mục (tránh sinh vòng lặp trong cây thư mục) và không vượt qua ranh giới hai phân vùng khác nhau (vì `i-number` chỉ duy nhất trong 1 phân vùng).
  - **Symbolic / Soft Link (`ln -s file file2`)**: Là một **tệp thực thụ kiểu `l`** có inode riêng, nội dung lưu chuỗi đường dẫn đích (`"file"` → kích thước 4 byte). Symlink vượt được ranh giới phân vùng và trỏ được tới thư mục, nhưng có thể tạo ra **tham chiếu lơ lửng (dangling reference)** nếu tệp gốc bị xóa.
- **Quyền Truy cập & Lỗ hổng TOCTTOU**: UNIX bảo vệ tệp bằng 9 bit quyền (`rwx` cho `owner/group/other` — với thư mục, bit `x` cho phép `cd`/duyệt vào trong) hoặc danh sách kiểm soát truy cập chi tiết **ACL** (như trong AFS). Một lỗ hổng bảo mật kinh điển gắn liền với tên tệp là **TOCTTOU (Time-Of-Check To Time-Of-Use)**: nếu tiến trình đặc quyền `root` gọi `lstat()` kiểm tra tệp hộp thư là tệp thường rồi mới gọi `open()` ghi thêm dữ liệu, kẻ tấn công có thể chen vào giữa 2 lời gọi đó dùng `rename()` tráo tệp hộp thư thành symlink trỏ tới `/etc/passwd` để leo thang đặc quyền! Biện pháp phòng vệ chuẩn mực là dùng cờ **`O_NOFOLLOW`** và họ hàm mở theo FD thư mục **`openat()` / `fstat()`**.

---

## 8.2. Hiện thực Hệ thống Tệp Cốt lõi — VSFS (`file-implementation`)

Để thấu hiểu bất kỳ hệ thống tệp nào, OSTEP đề xuất khung tư duy gồm đúng hai trụ cột: **(1) Cấu trúc dữ liệu trên đĩa (On-disk Data Structures)** và **(2) Phương thức truy cập (Access Methods)**. Hãy giải phẫu **VSFS (Very Simple File System)** trên một phân vùng mẫu gồm 64 khối kích thước 4 KB (`0..63`):

```text
  Khối:  [ 0 ] [ 1 ] [ 2 ] [ 3   4   5   6   7 ] [ 8  9  10  ...  63 ]
         ┌───┐ ┌───┐ ┌───┐ ┌───────────────────┐ ┌───────────────────┐
         │ S │ │ i │ │ d │ │   Inode Table (I) │ │  Data Region (D)  │
         └───┘ └───┘ └───┘ └───────────────────┘ └───────────────────┘
         Super i-map d-map  5 khối = 80 inodes     56 khối dữ liệu
         (4KB) (4KB) (4KB)  (mỗi inode 256 byte)   (56 × 4 KB = 224 KB)
```

### 1. Bốn Cấu trúc Trên đĩa của VSFS

1. **Superblock (`S`, Khối 0)**: Lưu siêu dữ liệu toàn cục của phân vùng — số định danh (*magic number* xác định loại FS), tổng số inode (`80`), tổng số khối dữ liệu (`56`), vị trí bắt đầu Inode Table (`khối 3` = `12 KB`). Khi `mount`, HĐH đọc Superblock đầu tiên.
2. **Bitmaps cấp phát (`i` ở Khối 1, `d` ở Khối 2)**: Mỗi bit biểu thị 1 đối tượng đang trống (`0`) hay đã dùng (`1`). (Ngoài bitmap, FS thực tế còn có thể dùng *free list* hoặc cây **B-Tree** quản lý không gian trống như trong SGI XFS).
3. **Bảng Inode (`I`, Khối 3..7)** & **Chỉ mục Đa tầng (Multi-Level Index)**:
   Mỗi inode (256 byte, 16 inode/khối 4 KB) lưu toàn bộ siêu dữ liệu của tệp (`mode`, `uid/gid`, `size`, `atime/mtime/ctime/dtime`, `links_count`, `blocks` và mảng con trỏ khối dữ liệu). Từ số `inumber`, địa chỉ vật lý được tính trực tiếp bằng phép số học $O(1)$:
   $$\text{blk} = \left\lfloor \frac{\text{inumber} \times \text{sizeof(inode\_t)}}{\text{blockSize}} \right\rfloor, \qquad \text{sector} = \frac{\text{blk} \times \text{blockSize} + \text{inodeStartAddr}}{\text{sectorSize}}$$
   Ví dụ với `inumber = 32`, `inodeStartAddr = 12 KB`: `32 × 256 = 8192 B = 8 KB` $\implies$ địa chỉ byte `20 KB` $\implies$ sector `40`!
   - **Tại sao dùng Cây Chỉ mục Đa tầng Bất cân xứng (12 Direct + 1 Single + 1 Double + 1 Triple Indirect)?** Khảo sát thực nghiệm 5 năm của Agrawal et al. (FAST '07, Hình 40.2) khẳng định quy luật bất biến: **đa số tệp cực nhỏ (~2 KB)** nhưng **đa số dung lượng đĩa lại nằm trong một vài tệp rất lớn**!
     - Với 12 con trỏ trực tiếp, tệp $\le 48\text{ KB}$ đọc thẳng dữ liệu không cần bước nhảy gián tiếp.
     - Thêm 1 khối gián tiếp cấp 1 (chứa $4\text{ KB}/4\text{ B} = 1024$ con trỏ) hỗ trợ $(12 + 1024) \times 4\text{ KB} = 4.144\text{ KB}$.
     - Thêm 1 khối gián tiếp cấp 2 hỗ trợ $(12 + 1024 + 1024^2) \times 4\text{ KB} > 4\text{ GB}$, và cấp 3 vượt quá $4\text{ TB}$!
     - *(So sánh với **Extents** trong `ext4`/XFS: thay vì lưu từng con trỏ cho mỗi khối 4 KB, một extent chỉ lưu cặp `(địa chỉ đầu, độ dài liên tiếp)` — nén siêu dữ liệu cực gọn cho tệp lớn liên tiếp; trong khi **FAT** kiểu Windows cũ lưu bảng danh sách liên kết con trỏ `next` trên RAM và nhúng metadata ngay vào mục thư mục nên không hỗ trợ hard link).*
4. **Thư mục trên đĩa**: Được lưu như một tệp bình thường (inode có kiểu `directory`), khối dữ liệu chứa danh sách các bản ghi có độ dài biến thiên **`(inum, reclen, strlen, name)`**. Khi một tệp bị `unlink()`, `inum` được đặt về `0` còn trường `reclen` giúp mục mới tạo sau đó tái sử dụng khoảng trống ở giữa! (XFS dùng **B-Tree** thay danh sách tuyến tính để tạo/tìm tệp trong thư mục hàng triệu tệp không bị chậm $O(N)$).

### 2. Giải phẫu Đường dẫn Truy cập (Access Paths) & Caching

Giả sử Superblock đã nằm trên RAM, mọi cấu trúc khác còn trên đĩa (chưa cache):
- **Đọc tệp `/foo/bar` (kích thước 12 KB = 3 khối, Hình 40.3)**:
  1. `open("/foo/bar")` bắt đầu từ số inode gốc đã biết trước (**`inode 2`** trong UNIX): đọc `root inode` → đọc `root data` (tìm thấy `foo → 44`) → đọc `foo inode` → đọc `foo data` (tìm thấy `bar → inum`) → đọc `bar inode` (**5 lần đọc đĩa!** Đường dẫn càng sâu, số lần đọc càng lớn).
  2. Mỗi lời gọi `read()` 4 KB: đọc `bar inode` → đọc `bar data[i]` → **ghi cập nhật `atime`** vào `bar inode`! *(Lưu ý quan trọng: thao tác ĐỌC **KHÔNG BAO GIỜ truy cập Inode Bitmap hay Data Bitmap**!)*
- **Tạo mới và Ghi 3 khối vào `/foo/bar` (Hình 40.4)**:
  1. `open("/foo/bar", O_CREAT)` phát sinh tới **10 thao tác I/O**: 4 lượt đọc duyệt tới `foo` + đọc `inode bitmap` + ghi `inode bitmap` + đọc `foo data` + đọc `bar inode` *(Read-Modify-Write cả khối 4 KB chứa 16 inode để chỉ sửa đúng 256 byte của `bar`!)* + ghi `bar inode` + ghi `foo data` + ghi `foo inode`!
  2. Mỗi lời gọi `write()` cấp phát khối mới phát sinh **5 thao tác I/O**: đọc `bar inode` + đọc `data bitmap` + ghi `data bitmap` + ghi `bar data[i]` + ghi `bar inode`!

**Cứu tinh Hiệu năng — Unified Page Cache & Write Buffering**:
Chạy thẳng hàng chục I/O đĩa như trên là bất khả thi. Mọi HĐH hiện đại hợp nhất bộ nhớ đệm trang VM và bộ nhớ đệm đĩa thành một **Bộ đệm Trang Hợp nhất (Unified Page Cache)** phân hoạch động theo nhu cầu.
- Với **Đọc**: Cache triệt tiêu gần như hoàn toàn I/O cho các tệp và thư mục nóng.
- Với **Ghi (Write Buffering — trễ 5–30 giây)**: Dù dữ liệu bền vững vẫn phải xuống đĩa, trì hoãn ghi mang lại **ba lợi ích khổng lồ**: (1) **Gom lô (Batching)** nhiều cập nhật vào cùng 1 khối bitmap/inode thành 1 lần ghi; (2) **Lập lịch lại** theo thứ tự tối ưu cho đĩa; và (3) **Triệt tiêu hoàn toàn ghi (Write Avoidance)** với các tệp tạm được tạo ra rồi xóa ngay trong vài giây!

---

## 8.3. Cục bộ hóa & Hệ thống Tệp Nhanh Berkeley — FFS (`file-ffs`)

Hệ thống tệp UNIX nguyên thủy của Ken Thompson chỉ đặt `[Superblock | Inodes | Data]` nối tiếp nhau với khối 512 byte và danh sách khối trống không có thứ tự. Như Kirk McKusick và cộng sự tại UC Berkeley đo đạc (1984), hệ thống tệp cũ bị phân mảnh kinh hoàng và tách xa Inode khỏi Data đến mức **chỉ khai thác được vỏn vẹn 2% băng thông thực tế của ổ đĩa**!

### Kiến trúc Cylinder Group (Block Group) & Chính sách Cục bộ hóa

Đột phá của **Berkeley Fast File System (FFS)** là giữ nguyên 100% giao diện POSIX nhưng thiết kế lại nội tại theo triết lý **"nhận thức đặc tính đĩa từ (disk-aware)"**:
1. **Chia đĩa thành nhiều Nhóm Trụ (Cylinder Groups)** — trên ổ đĩa hiện đại ẩn hình học vật lý, các hậu duệ như **Linux `ext2/ext3/ext4`** gọi là **Nhóm Khối (Block Groups)**. Mỗi nhóm chứa trọn bộ cấu trúc tự trị: bản sao dự phòng `Superblock (S)`, `Inode Bitmap (ib)`, `Data Bitmap (db)`, vùng `Inodes` và vùng `Data`.
2. **Triết lý Đặt vị trí**: *"Đặt những thứ liên quan gần nhau, tách những thứ không liên quan ra xa!"*
   - **Thư mục mới**: Chọn nhóm có **ít thư mục đã phân bổ** (cân bằng tải) và **nhiều inode trống** (đủ chỗ cho các tệp con sắp tạo).
   - **Tệp mới & Khối dữ liệu**: Luôn đặt inode của tệp và **các khối dữ liệu của nó vào cùng một Block Group với thư mục cha**!
   - Đo đạc trên tập dấu vết thực tế **SEER** (Hình 41.1 OSTEP) chứng minh triết lý này trúng đích: **gần 40% lượt mở tệp** rơi vào đúng tệp vừa mở hoặc tệp anh em trong cùng thư mục (khoảng cách cây $\le 1$), và thêm **25%** có khoảng cách bằng 2 (vd. nhảy qua lại giữa `proj/src/foo.c` và `proj/obj/foo.o`).

### Ngoại lệ Tệp Lớn (Large-File Exception) & Khấu hao (Amortization)

Nếu một tệp khổng lồ (vd. video 2 GB) tuân theo quy tắc trên, nó sẽ **lấp đầy toàn bộ Block Group của thư mục cha**, đẩy mọi tệp nhỏ liên quan sau đó sang các nhóm khác và phá hủy tính cục bộ!
- **Giải pháp của FFS**: Chỉ đặt **12 khối trực tiếp đầu tiên (48 KB)** cùng nhóm với inode; mỗi cụm khối thuộc một **khối gián tiếp (1024 khối = 4 MB)** kế tiếp được rải sang một **Block Group khác** có tỷ lệ sử dụng thấp.
- **Toán học Khấu hao (Amortization)**: Việc rải cụm khối làm phát sinh thêm 1 lần định vị đĩa $T_{\text{pos}}$ khi đọc tuần tự giữa hai nhóm, nhưng nếu kích thước cụm đủ lớn, chi phí định vị sẽ được khấu hao gần như bằng 0! Với đĩa có $T_{\text{pos}} = 10\text{ ms}$ và băng thông $40\text{ MB/s}$:
  - Để đạt **50%** băng thông đỉnh (10 ms truyền / 10 ms định vị): kích thước cụm cần là $40\text{ MB/s} \times 0{,}01\text{ s} = \mathbf{409{,}6\text{ KB}}$.
  - Để đạt **90%** băng thông đỉnh: cần cụm **3,69 MB** (khớp đẹp với cụm 4 MB của FFS!).
  - Để đạt **99%** băng thông đỉnh: cần cụm tới **39,6 MB**!

Bên cạnh đó, FFS còn khắc phục phân mảnh nội cho tệp nhỏ 2 KB (khi tăng kích thước khối lên 4 KB) bằng **Sub-blocks 512 byte** (kết hợp đệm 4 KB trong `libc`), tối ưu hóa vị trí khối cách quãng (**Parameterization**) trước thời đại có Track Buffer, đồng thời đưa vào những tính năng làm nên chuẩn mực UNIX hiện đại: **tên tệp dài**, **Symbolic Links** và **`rename()` nguyên tử**.

---

## 8.4. Tính Nhất quán Sau Sự cố (`file-journaling`): `fsck` vs Journaling (WAL)

### Bài toán Crash Consistency & 6 Kịch bản Mất điện

Xét thao tác kinh điển: nối thêm 1 khối dữ liệu `Db` (khối 5) vào tệp đang có `I[v1]` và `Da` (khối 4). Hệ thống tệp phải ghi **3 khối riêng biệt** xuống đĩa: Inode mới `I[v2]` (trỏ tới khối 4 & 5), Data Bitmap mới `B[v2]` (bật bit 5), và Khối dữ liệu `Db`. Vì đĩa chỉ cam kết nguyên tử từng ghi lẻ, mất điện giữa chừng tạo ra **6 kịch bản hỏng hóc một phần**:

| Kịch bản Đã ghi xuống Đĩa | Chưa xuống Đĩa | Hệ quả Trạng thái Trên đĩa |
| :--- | :--- | :--- |
| Chỉ **`Db`** | `I[v2]`, `B[v2]` | Nhất quán metadata (như chưa từng ghi), nhưng mất dữ liệu người dùng. |
| Chỉ **`I[v2]`** | `B[v2]`, `Db` | **Lỗi kép**: Bất nhất quán (Inode trỏ khối 5 nhưng Bitmap báo trống) + đọc phải **dữ liệu rác** tại khối 5! |
| Chỉ **`B[v2]`** | `I[v2]`, `Db` | **Rò rỉ không gian (Space Leak)**: Bitmap báo khối 5 đã dùng nhưng không inode nào trỏ tới! |
| **`I[v2]` + `B[v2]`** | `Db` | **Đáng sợ nhất**: Metadata **nhất quán 100%** (qua mặt `fsck`!), nhưng tệp trỏ vào **rác cũ** tại khối 5! |
| **`I[v2]` + `Db`** | `B[v2]` | Bất nhất quán giữa Inode và Bitmap (dễ dẫn tới cấp phát trùng khối 5 cho tệp khác về sau!). |
| **`B[v2]` + `Db`** | `I[v2]` | Bất nhất quán & khối mồ côi (không biết khối 5 thuộc tệp nào). |

### Giải pháp 1: Công cụ Kiểm tra Hệ thống Tệp — `fsck`

Các hệ thống tệp cổ điển (FFS, `ext2`) chấp nhận để đĩa hỏng rồi chạy **`fsck`** trước khi `mount` lại sau sự cố qua 7 pha: kiểm tra Superblock → quét toàn bộ Inode/Indirect Blocks để **dựng lại Bitmap chuẩn** (tin Inode hơn Bitmap) → kiểm tra tính hợp lệ từng Inode → duyệt toàn bộ cây thư mục tính lại **`links_count`** (đẩy inode mồ côi vào `/lost+found`) → gỡ con trỏ trùng lặp (*duplicates*) → xóa con trỏ vượt biên (*bad blocks*) → xác thực cấu trúc thư mục (`.`, `..`, không chu trình).

**Tử huyệt của `fsck`**: Thứ nhất, không thể phát hiện trường hợp `I[v2] + B[v2]` trỏ vào rác; thứ hai, **quá chậm đến mức bất khả thi** — để sửa hậu quả của 3 khối vừa ghi dở, `fsck` phải quét **toàn bộ phân vùng** ($O(\text{Dung lượng đĩa})$), mất hàng giờ trên mảng RAID nhiều Terabyte!

### Giải pháp 2: Ghi nhật ký (Journaling / Write-Ahead Logging — WAL)

Mượn trực tiếp kỹ thuật **Write-Ahead Logging (WAL)** từ thế giới CSDL (áp dụng lần đầu ở *Cedar*, sau đó phổ biến rộng rãi trong Linux **`ext3`/`ext4`**, XFS, NTFS), hệ thống tệp dành ra một vùng nhật ký vòng (**Journal / Circular Log**) ghi trước "giấy ghi chú" về giao dịch sắp làm trước khi ghi đè tại chỗ (*in-place*). Nhờ đó thời gian phục hồi sụp đổ từ $O(\text{Dung lượng đĩa})$ xuống chỉ còn **$O(\text{Kích thước nhật ký})$** (vài mili-giây đến vài giây!).

#### (a) Data Journaling (4 Pha) & Tối ưu Checksum `ext4`

Mỗi giao dịch trong Journal gồm: khối mở đầu **`TxB`** (Transaction Begin + `TID` + địa chỉ đích), các khối nội dung cập nhật (**physical logging**: `I[v2]`, `B[v2]`, `Db`), và khối chốt **`TxE`** (Transaction End + `TID` kích thước 512 byte nguyên tử):

```text
  Pha 1 (Journal Write)  : Ghi [TxB | I[v2] | B[v2] | Db] vào Journal ──▶ Đợi hoàn tất (Barrier!)
  Pha 2 (Journal Commit) : Ghi [TxE] (512B nguyên tử) vào Journal     ──▶ Đợi hoàn tất (ĐÃ COMMIT!)
  Pha 3 (Checkpoint)     : Ghi I[v2], B[v2], Db về vị trí đích thật trên hệ thống tệp
  Pha 4 (Free)           : Cập nhật Journal Superblock giải phóng không gian vòng trong Journal
```

- **Tại sao phải tách Pha 1 và Pha 2 bằng Barrier?** Nếu bắn cả 5 khối cùng lúc, bộ lập lịch đĩa có thể đảo thứ tự ghi `TxE` trước `Db`! Nếu mất điện đúng lúc đó, Journal chứa một giao dịch trông có vẻ hợp lệ nhưng chứa rác `??` ở vị trí `Db`, và khi phục hồi **Redo Logging** sẽ đắp rác đó đè lên hệ thống tệp!
- **Tối ưu đột phá từ Đại học Wisconsin (Prabhakaran et al., SOSP '05 → tích hợp vào Linux `ext4`)**: Thay vì phải trả thêm 1 vòng quay đĩa chờ tách rời giữa Pha 1 và Pha 2, `ext4` nhúng **mã kiểm tra Checksum của toàn bộ nội dung giao dịch** vào khối `TxB`/`TxE` và ghi **một mạch cả 5 khối cùng lúc**! Nếu mất điện giữa chừng làm thiếu khối `Db`, khi phục hồi chỉ cần thấy Checksum không khớp là lập tức bỏ qua giao dịch dở dang đó!
- Ngoài ra, để tránh ghi đi ghi lại cùng một khối bitmap/inode khi tạo nhiều tệp liên tiếp, `ext3/ext4` gom toàn bộ cập nhật trong cửa sổ ~5 giây vào **một giao dịch toàn cục (Group Commit / Batching)**.

#### (b) Metadata Journaling (Ordered Mode) & Cạm bẫy Tái sử dụng Khối (Block Reuse)

Điểm yếu lớn nhất của Data Journaling là **mọi dữ liệu người dùng đều bị ghi 2 lần** (1 lần vào Journal, 1 lần khi Checkpoint), cắt đôi băng thông ghi tuần tự! Vì vậy, chế độ mặc định của `ext3`/`ext4`, XFS và NTFS là **Metadata Journaling (Ordered Mode)** — chỉ ghi siêu dữ liệu (`I[v2]`, `B[v2]`) vào Journal, còn khối dữ liệu `Db` ghi thẳng một lần vào vùng đích!

Để đảm bảo `I[v2]` không bao giờ trỏ vào rác sau mất điện, giao thức Ordered Mode cưỡng chế quy tắc bất biến **"ghi đối tượng được trỏ TRƯỚC KHI commit con trỏ"**:

```text
  1. Ghi song song: [Data Db về vị trí đích]  VÀ  [TxB, I[v2], B[v2] vào Journal]
  ─────────────────────────── WRITE BARRIER (Tất cả phải xong!) ───────────────────────────
  2. Journal Commit: Ghi [TxE] vào Journal  (Giao dịch + dữ liệu đã nhất quán tuyệt đối!)
  ─────────────────────────── WRITE BARRIER ───────────────────────────────────────────────
  3. Checkpoint Metadata: Ghi I[v2], B[v2] về vị trí đích trên hệ thống tệp
  4. Free: Cập nhật Journal Superblock thu hồi không gian log
```

---

:::concept Giải phẫu Cạm bẫy "Block Reuse" của Stephen Tweedie & Bản ghi Revoke trong `ext3/ext4`
Stephen Tweedie — kiến trúc sư trưởng của `ext3` — từng thốt lên: *"Phần ghê rợn nhất của toàn bộ hệ thống tệp là XÓA tệp... mọi cơn ác mộng đều bắt nguồn từ việc một khối bị xóa rồi được cấp phát tái sử dụng!"* Hãy theo dõi chính xác kịch bản gây hỏng dữ liệu trong Metadata Journaling:

1. Người dùng thêm tệp vào thư mục `foo`. Vì **dữ liệu của thư mục được coi là metadata**, toàn bộ nội dung khối `1000` của thư mục `foo` (`D[foo]`) cùng `I[foo]` được ghi vào Journal trong Giao dịch `Tx1`.
2. Ngay sau đó (trước khi `Tx1` kịp được giải phóng khỏi Journal), người dùng xóa sạch thư mục `foo` → **khối `1000` được giải phóng**.
3. Người dùng lập tức tạo tệp thường `bar` và hệ thống tệp cấp phát lại **đúng khối `1000`** làm **khối dữ liệu người dùng** cho `bar`! Do chạy Metadata Journaling, nội dung tệp `bar` ghi thẳng xuống khối `1000`, còn Journal chỉ ghi `Tx2: I[bar] (ptr: 1000)` (KHÔNG ghi dữ liệu `bar`).
4. **Mất điện xảy ra!** Khi khởi động lại, hệ thống duyệt lại Journal từ đầu: nó **replay `Tx1` và ghi đè dữ liệu thư mục cũ `D[foo]` thẳng lên khối `1000`** — **phá hủy hoàn toàn dữ liệu người dùng hợp lệ của tệp `bar`**!

**Cách vá kinh điển của `ext3`/`ext4` — Bản ghi Thu hồi (`Revoke Record`)**: Khi xóa thư mục `foo`, hệ thống tệp ghi thêm một **`Revoke Record(block = 1000)`** vào Journal. Trong quá trình phục hồi sau sự cố, hệ thống quét Journal **2 lượt**: lượt 1 thu thập toàn bộ danh sách các khối bị thu hồi (`Revoke`); lượt 2 khi replay các giao dịch cũ hơn mốc Revoke sẽ **tuyệt đối bỏ qua không ghi lại khối `1000`**, bảo toàn nguyên vẹn dữ liệu của `bar`!
:::

---

Ngoài `fsck` và Journaling, OSTEP còn điểm qua ba tiếp cận nghiên cứu sáng tạo khác: **Soft Updates** (Ganger & Patt, 1994 — tính toán đồ thị phụ thuộc ghi phức tạp không cần log, dùng trên BSD), **Backpointer-Based Consistency (BBC)** (đại học Wisconsin, FAST '12 — không ép thứ tự ghi, kiểm tra nhất quán lười bằng con trỏ ngược), và **Copy-on-Write (CoW)** — vốn khởi nguồn từ **LFS** ngay sau đây!

---

## 8.5. Hệ thống Tệp Cấu trúc Nhật ký — LFS (`file-lfs`)

Đầu thập niên 1990, Mendel Rosenblum và John Ousterhout (UC Berkeley, SOSP '91) đặt ra một câu hỏi táo bạo: *Khi RAM ngày càng khổng lồ hấp thụ hầu hết lượt đọc, lưu lượng chạm tới đĩa chủ yếu là GHI; trong khi đó FFS tạo ra vô số ghi nhỏ phân tán và RAID-4/5 bị tê liệt bởi Small-Write Problem. Làm thế nào biến **100% thao tác ghi của hệ thống tệp thành ghi tuần tự lớn**?* Câu trả lời là **LFS (Log-Structured File System)**.

### 1. Đệm Ghi theo Segment & Toán học Kích thước Segment

LFS **không bao giờ ghi đè dữ liệu hay inode tại chỗ (never overwrite in place)**. Thay vào đó, mọi cập nhật (khối dữ liệu mới, inode mới, thư mục mới, và mảnh bảng ánh xạ) đều được gom đệm trên RAM thành một **Phân đoạn lớn (Segment — vài MB)** rồi ghi **một mạch tuần tự** vào vùng trống kế tiếp trên đĩa.

Tại sao cần đệm đủ lớn thành Segment? Vì nếu ghi từng khối tuần tự cách nhau một khoảng thời gian $\delta$, đĩa đã quay quá vị trí $A+1$ và buộc phải chờ thêm $T_{\text{rotation}} - \delta$! Để băng thông ghi hiệu dụng $R_{\text{effective}} = \frac{D}{T_{\text{position}} + D/R_{\text{peak}}}$ đạt tỷ lệ $F \in (0, 1)$ của băng thông đỉnh $R_{\text{peak}}$, kích thước đệm $D$ cần thỏa mãn phương trình (43.6) của OSTEP:
$$D = \frac{F}{1 - F} \times R_{\text{peak}} \times T_{\text{position}}$$
Ví dụ: với đĩa có $T_{\text{position}} = 10\text{ ms}$ và $R_{\text{peak}} = 100\text{ MB/s}$, muốn đạt **90%** băng thông đỉnh ($F = 0{,}9$) ta cần kích thước Segment:
$$D = \frac{0{,}9}{0{,}1} \times 100\text{ MB/s} \times 0{,}01\text{ s} = \mathbf{9\text{ MB}}$$
(Muốn đạt 95% cần 19 MB; muốn đạt 99% cần tới 99 MB!).

### 2. Tầng Gián tiếp: Inode Map (`imap`) & Checkpoint Region (`CR`)

Vì LFS không ghi đè tại chỗ, mỗi khi tệp $k$ được cập nhật, **inode mới `I[k]` lại di chuyển sang một địa chỉ đĩa hoàn toàn mới**! Nếu không có cách tìm, hai thảm họa xảy ra: (1) không thể tính địa chỉ inode từ `i-number` như VSFS/FFS, và (2) dính **Bài toán Cập nhật Đệ quy (Recursive Update Problem)** — inode di chuyển buộc phải sửa thư mục cha chứa nó, khiến inode thư mục cha di chuyển, kéo theo hiệu ứng domino cập nhật ngược lên tận thư mục gốc `/`!

LFS giải quyết triệt để **cả hai bài toán cùng lúc** bằng một tầng gián tiếp kinh điển — **Bản đồ Inode (`imap`)**:
- `imap` là mảng ánh xạ `inumber → địa chỉ đĩa mới nhất của inode`. Thư mục vẫn chỉ lưu `(tên tệp, inumber)` **không hề thay đổi khi inode tệp dời chỗ** → chấm dứt hoàn toàn hiệu ứng cập nhật đệ quy!
- Bản thân `imap` được xẻ thành từng mảnh nhỏ và **ghi tuần tự ngay cạnh dữ liệu và inode mới trong cùng Segment** (`[Data Dk] → [Inode I[k]] → [imap chunk: m[k]=A1]`).
- Để định vị các mảnh `imap` rải rác khắp đĩa khi khởi động, LFS duy trì **hai Vùng Điểm kiểm tra (Checkpoint Region — `CR`)** ở hai vị trí cố định đầu và cuối đĩa, chỉ cập nhật định kỳ (vd. mỗi 30 giây) bằng cách ghi luân phiên theo giao thức **`[Header + Timestamp] → [Danh sách con trỏ tới mọi mảnh imap] → [Footer + Timestamp]`** (nếu crash giữa chừng làm lệch timestamp đầu–cuối, LFS chỉ việc dùng bản `CR` kia!). Sau khi `mount`, toàn bộ `imap` được nạp và cache trên RAM nên **đọc tệp trên LFS nhanh ngang ngửa FFS**.
- Để không mất 30 giây dữ liệu mới nhất giữa hai lần cập nhật `CR`, khi phục hồi sau crash LFS thực hiện **Roll Forward**: xuất phát từ con trỏ đuôi log lưu trong `CR`, đọc nối tiếp các Segment đã ghi thành công sau thời điểm `CR` để tái tạo trạng thái mới nhất!

### 3. Thu gom Rác Phân đoạn (Segment Cleaning)

Ghi không ghi đè làm phát sinh các phiên bản cũ bị bỏ hoang (**rác — garbage**) rải rác trong các Segment cũ. LFS không thể giải phóng từng khối lẻ (sẽ làm phân mảnh đĩa phá hỏng khả năng ghi Segment tuần tự!), mà phải chạy trình **Dọn Phân đoạn (Segment Cleaner)**: đọc $M$ phân đoạn cũ bị rỗng một phần, trích lọc các khối còn sống nén gọn vào $N$ phân đoạn mới ($N < M$), rồi giải phóng trọn $M$ phân đoạn cũ.

- **Cơ chế nhận diện Khối Sống/Chết**: Đầu mỗi Segment có một **Khối Tóm tắt Phân đoạn (Segment Summary Block — `SS`)** ghi lại `(inode_num N, offset T)` cho từng khối dữ liệu `A` bên trong Segment đó. Trình dọn chỉ cần thực hiện 3 dòng kiểm tra:
  ```c
  (N, T) = SegmentSummary[A];
  inode  = Read(imap[N]);
  if (inode[T] == A)  /* Khối A CÒN SỐNG -> giữ lại */
  else                /* Khối A ĐÃ CHẾT (garbage) -> bỏ qua */
  ```
  *(Tối ưu lối tắt: lưu thêm **số phiên bản `version`** của tệp vào cả `imap` lẫn `SS`; khi tệp bị xóa/cắt, tăng `version` trong `imap` → trình dọn chỉ cần so sánh số `version` trên RAM là biết ngay khối đã chết mà không cần đọc inode từ đĩa!)*
- **Chính sách Chọn Segment (Hot vs Cold Segregation)**: Rosenblum & Ousterhout khám phá ra quy tắc phản trực giác: hãy **dọn các Segment LẠNH sớm hơn** (vì dữ liệu lạnh ổn định, ít thay đổi, giải phóng chỗ xong sẽ yên ổn lâu dài) và **chờ đợi lâu hơn trước khi dọn Segment NÓNG** (vì dữ liệu nóng bị ghi đè liên tục, càng chờ thì tỷ lệ khối chết tự tăng lên gần 100%, giúp dọn gần như miễn phí!).

---

:::concept Sự Hội tụ Kiến trúc: Từ LFS (1991) → NetApp WAFL → Flash FTL (Chương 7) → CoW Hiện đại
Hãy quan sát sự song hành kinh ngạc giữa **LFS ở Chương 8** và **Log-Structured FTL của SSD ở Chương 7**:
- **LFS Segment** $\longleftrightarrow$ **Flash Erase Block** (cả hai đều gom ghi tuần tự và chỉ thu hồi/xóa theo đơn vị lớn!).
- **LFS `imap`** $\longleftrightarrow$ **FTL Mapping Table** (cả hai dùng tầng gián tiếp ánh xạ định danh logic sang địa chỉ vật lý luôn dịch chuyển!).
- **LFS Segment Summary (`SS`)** $\longleftrightarrow$ **Flash Out-Of-Band (`OOB`) Area** (cả hai lưu siêu dữ liệu ngược ngay cạnh khối dữ liệu để phục vụ Garbage Collection!).
- **LFS Hot/Cold Cleaning** $\longleftrightarrow$ **SSD Write Amplification & Wear Leveling**.

Và bài học vàng *"Biến khuyết điểm thành tính năng (Turn Flaws Into Virtues)"*: thay vì coi các phiên bản cũ trong LFS là "rác" phiền phức phải dọn ngay, Dave Hitz và cộng sự đã thiết kế **NetApp WAFL** (1994) giữ lại các con trỏ gốc cũ để biến chúng thành tính năng **Snapshot tức thì $O(1)$** — đặt nền móng trực tiếp cho OpenZFS, Btrfs và APFS ngày nay!
:::

---

## 8.6. Toàn vẹn & Bảo vệ Dữ liệu (`file-integrity`)

Ở Chương 7, RAID được xây dựng trên giả định đơn giản **Fail-Stop** (đĩa hoặc hoàn hảo hoặc chết hẳn). Nhưng thực tế trung tâm dữ liệu tàn khốc hơn nhiều: nghiên cứu thực chứng khổng lồ của **Lakshmi Bairavasundaram et al. (SIGMETRICS '07 & FAST '08)** trên **1,5 triệu ổ đĩa trong suốt 3 năm** đã buộc cả ngành lưu trữ chuyển sang **Mô hình Lỗi Một phần (Fail-Partial Disk Model)** với hai dạng lỗi đơn khối phổ biến:

| Loại Lỗi Một phần | Tỷ lệ trên Ổ Rẻ (SATA) | Tỷ lệ trên Ổ Đắt (SCSI/FC) | Đặc điểm & Cách Phát hiện |
| :--- | :---: | :---: | :--- |
| **LSE** *(Latent Sector Error)* | **9,40%** | **1,40%** | Lỗi vật lý mặt đĩa/tia vũ trụ vượt quá khả năng sửa của ECC nội bộ đĩa; **đĩa tự báo lỗi đọc** (*non-silent*). |
| **Silent Block Corruption** *(Bit Rot)* | **0,50%** | **0,05%** | Lỗi firmware đĩa, nhiễu bus truyền tải; **đĩa trả về dữ liệu sai mà KHÔNG hề báo lỗi** (*silent fault*)! |

### 1. Xử lý LSE & Bài toán "LSE trong lúc Rebuild RAID-5"

Vì LSE tự báo lỗi tường minh, hệ thống RAID dễ dàng khôi phục khối hỏng bằng bản sao gương (RAID-1) hoặc giải phương trình XOR từ dải Parity (RAID-4/5). **Tuy nhiên**, nếu một đĩa trong mảng RAID-5 chết hẳn và trong lúc đọc toàn bộ các đĩa sống còn lại để *rebuild*, hệ thống đụng phải dù chỉ **1 LSE duy nhất**, quá trình *rebuild* sẽ thất bại và mất dữ liệu! Đó là lý do các mảng doanh nghiệp bắt buộc nâng cấp lên **RAID-6 / NetApp RAID-DP** (2 khối Parity độc lập trên mỗi dải).

### 2. Chống Hỏng Âm thầm (Silent Corruption) bằng Checksum

Để phát hiện dữ liệu bị biến đổi âm thầm, hệ thống lưu trữ tính một **Mã kiểm tra (Checksum — thường 4 đến 8 byte)** $C_s(D)$ cho mỗi khối dữ liệu 4 KB khi ghi. Khi đọc lại khối $D$, hệ thống tính lại $C_c(D)$ và so sánh: nếu $C_c(D) \neq C_s(D)$, chắc chắn dữ liệu đã hỏng và cần đọc từ bản sao dự phòng (hoặc báo lỗi nếu không có bản sao).

**So sánh các Hàm Checksum phổ biến** (đánh đổi giữa tốc độ tính toán và xác suất đụng độ *collision*):
- **XOR Checksum**: Rất nhanh, chia khối thành từng từ 4 byte rồi XOR theo cột — nhưng **mù trước 2 bit bị lật ở cùng vị trí** trên hai hàng khác nhau!
- **Addition Checksum**: Cộng bù hai bỏ qua tràn — nhanh, nhưng kém trước lỗi dịch bit hoặc đổi thứ tự từ.
- **Fletcher Checksum (Fletcher-16/32/64)**: Tính hai tổng tích lũy phụ thuộc vị trí $s_1 = (s_1 + d_i) \bmod 255$ và $s_2 = (s_2 + s_1) \bmod 255$ — phát hiện mọi lỗi 1-bit, 2-bit và nhiều lỗi chùm, nhạy với cả hoán vị thứ tự byte (vd. `[1,2,3,4]` khác `[4,3,2,1]`).
- **CRC (Cyclic Redundancy Check — tiêu biểu là CRC32C)**: Coi cả khối 4 KB là một đa thức nhị phân lớn và lấy phần dư phép chia cho đa thức sinh $k$; độ tin cậy cực cao trước lỗi chùm, đặc biệt **CRC32C** được tăng tốc trực tiếp bằng lệnh phần cứng CPU (`SSE4.2 crc32` trên x86-64, `CRC32` trên ARMv8) đạt hàng chục GB/s! *(Ngoài ra, hệ thống hiện đại dùng **xxHash64/XXH3** hoặc băm mật mã **SHA-256 / BLAKE3** khi cần chống đụng độ tuyệt đối).*

**Bố cục Lưu Checksum & Chi phí**:
- *Ổ đĩa doanh nghiệp (520 byte/sector)*: Gắn 8 byte Checksum sát cạnh mỗi 512 byte dữ liệu → ghi trọn vẹn trong 1 thao tác I/O duy nhất.
- *Ổ đĩa tiêu chuẩn (512B/4KB)*: Gom nhiều Checksum vào một sector riêng đặt trước nhóm $n$ khối dữ liệu → tương thích mọi đĩa nhưng khi ghi đè 1 khối $D_1$ phải **đọc–sửa–ghi sector Checksum** (1 đọc + 2 ghi).
- *Chi phí*: Không gian lưu trữ cực nhỏ (**8 byte / 4 KB $\approx$ 0,19%**); chi phí CPU có thể tối ưu bằng cách **gộp bước tính Checksum ngay trong vòng lặp sao chép bộ nhớ (combined copy-and-checksum)** giữa page cache và user buffer.

### 3. Hai Dạng Lỗi Quỷ quyệt Hơn: Misdirected Writes, Lost Writes & Disk Scrubbing

Checksum thông thường chỉ bảo vệ *nội dung* khối, nhưng hoàn toàn bất lực trước hai dạng lỗi tinh vi bậc nhất của phần cứng lưu trữ:

1. **Ghi Lệch Đích (Misdirected Writes)**: Do lỗi firmware bộ điều khiển đĩa/RAID, khối $D_x$ được ghi hoàn chỉnh kèm đúng Checksum hợp lệ nhưng lại ghi **nhầm sang địa chỉ $y$** (hoặc nhầm sang đĩa $j$ thay vì đĩa $i$)! Khi đọc địa chỉ $y$, dữ liệu $D_x$ và Checksum $C(D_x)$ vẫn **khớp nhau 100%**!
   - **Cách chặn đứng**: Nhúng thêm **Định danh Vật lý (Physical ID: `disk_id` + `block_offset`)** vào cùng cấu trúc Checksum. Khi đọc khối `block=4` trên `disk=10`, nếu metadata đi kèm ghi `disk=10, block=9` thì lập tức vạch trần *misdirected write*!
2. **Ghi Mất Tích (Lost Writes)**: Thiết bị báo "đã ghi xong", nhưng thực tế **không hề ghi gì xuống mặt đĩa** — khối dữ liệu cũ vẫn nằm nguyên tại chỗ! Lúc đọc lại, cả Checksum cũ lẫn Physical ID cũ của khối cũ đều **hoàn toàn hợp lệ**!
   - **Cách chặn đứng**: *Read-After-Write (Write Verify)* đọc kiểm tra lại ngay sau khi ghi nhưng làm **chậm gấp đôi mọi thao tác ghi**. Giải pháp thiên tài của **ZFS** (và Btrfs) là **tách Checksum ra khỏi khối dữ liệu và lưu Checksum của khối con ngay bên trong khối cha (Inode / Indirect Block)** tạo thành một **Cây Merkle (Merkle Tree)** lên tới tận gốc (*Uberblock*)! Khi ghi mới khối dữ liệu bị *lost write* nhưng Inode cha đã cập nhật Checksum mới, lúc đọc lại Inode sẽ phát hiện ngay Checksum của khối dữ liệu cũ không khớp — triệt tiêu cả *Silent Corruption*, *Misdirected Write* lẫn *Lost Write* chỉ bằng một cơ chế duy nhất!
3. **Chà Đĩa Định kỳ (Disk Scrubbing)**: Checksum chỉ phát huy tác dụng khi khối dữ liệu được đọc. Với kho dữ liệu lạnh hàng năm không ai mở, *bit rot* có thể âm thầm ăn mòn lần lượt tất cả các bản sao dự phòng! Do đó mọi hệ thống lưu trữ tin cậy phải chạy **Disk Scrubbing** định kỳ (hàng đêm/hàng tuần) quét đọc từng khối, đối chiếu Checksum và tự động tái tạo (*self-healing*) ngay khi phát hiện bản sao đầu tiên bị hỏng.

---

:::concept Ma trận Phòng thủ 4 Lớp Lỗi Lưu trữ & Kiến trúc Cây Merkle Tự Chữa lành của ZFS
| Dạng Lỗi Lưu trữ | ECC Nội bộ Đĩa | Checksum kèm Khối | Checksum + Physical ID | Checksum ở Khối Cha (Merkle Tree — ZFS) |
| :--- | :---: | :---: | :---: | :---: |
| **Latent Sector Error (LSE)** | Phát hiện (báo lỗi) | Phát hiện | Phát hiện | Phát hiện + Tự chữa từ bản sao |
| **Silent Block Corruption (Bit Rot)** | Bỏ lọt | **Phát hiện** | **Phát hiện** | **Phát hiện + Tự chữa (Self-Healing)** |
| **Misdirected Write (Ghi lệch chỗ)** | Bỏ lọt | Bỏ lọt | **Phát hiện** | **Phát hiện + Tự chữa** |
| **Lost Write (Ghi mất tích)** | Bỏ lọt | Bỏ lọt | Bỏ lọt | **Phát hiện** *(trừ khi cả cha & con mất đồng thời)* |

Trong kiến trúc **Merkle Tree** của ZFS: mỗi con trỏ khối (*Block Pointer*) trong khối cha chứa không chỉ địa chỉ đĩa của khối con mà còn chứa **Checksum 256-bit** của khối con đó; bản thân khối cha lại được bảo vệ bởi Checksum trong ông của nó, kéo dài lên tận **Uberblock** gốc (được nhân bản nhiều bản và tự checksum). Nhờ tách biệt vị trí lưu dữ liệu và Checksum của nó, ZFS biến mọi phép đọc thành một phép chứng minh toán học đầu-cuối (*End-to-End Data Integrity*) mà không cần phần cứng đĩa đặc biệt 520-byte!
:::

---

:::modern2026 Hệ thống Tệp & Lưu trữ Năm 2026: Kỷ nguyên Copy-on-Write (`ZFS` · `Btrfs` · `APFS` · `bcachefs`) & Lưu trữ Phân tán / NVMe-oF | status=evolved
Những bài học cốt lõi của VSFS, FFS, Journaling, LFS và Data Integrity là bệ phóng trực tiếp cho thế hệ hệ thống tệp và hạ tầng lưu trữ năm 2026 — nơi **Copy-on-Write (CoW)** tích hợp **End-to-End Checksum** và **lưu trữ tách rời mạng tốc độ cao** đã trở thành chuẩn mực công nghiệp:

1. **Tứ trụ Hệ thống Tệp Copy-on-Write (CoW) Hiện đại**:
   - **OpenZFS**: Chuẩn vàng của lưu trữ doanh nghiệp và NAS — kết hợp Hệ thống tệp + Trình quản lý Volume + **RAID-Z1/Z2/Z3** (chiều rộng dải linh hoạt loại bỏ hoàn toàn *RAID-5 Write Hole* mà không cần NVRAM pin!), cây Merkle End-to-End Checksum (Fletcher4/SHA-256/BLAKE3), tự chữa lành khi đọc/scrubbing, nén trong suốt Zstd, bộ đệm **ARC (Adaptive Replacement Cache)** và Snapshot/Send-Receive gia tăng tức thì.
   - **Btrfs (Linux)**: Hệ thống tệp CoW mặc định trên nhiều bản phân phối Linux lớn (Fedora, openSUSE, SUSE) và hệ thống container — dùng cây **B-Tree CoW** thống nhất cho cả metadata, extents và checksums (`CRC32C`/`XXHASH64`/`SHA256`/`BLAKE2B`), hỗ trợ *subvolumes*, nhân bản tệp tức thì không tốn chỗ (**`reflink` / `cp --reflink`**), và hỗ trợ gốc cho **NVMe ZNS**.
   - **Apple APFS**: Thay thế hoàn toàn HFS+ trên mọi thiết bị macOS/iOS — thiết kế thuần CoW tối ưu sâu cho Flash/NVMe tốc độ cao với *Space Sharing* (nhiều volume chia sẻ chung bể dung lượng không cần chia phân vùng cứng), *Clones* tức thì, *Snapshots* nguyên tử cho cập nhật hệ điều hành và mã hóa phần cứng từng tệp (*per-file multi-key encryption*).
   - **`bcachefs` (Chính thức vào nhân Linux 6.7+)**: Thế hệ CoW hiện đại nhất của hệ sinh thái Linux (do Kent Overstreet phát triển), hội tụ toàn bộ sức mạnh của ZFS và Btrfs ngay trong nhân Linux gốc theo giấy phép GPL — hỗ trợ đa thiết bị phân tầng thông minh (tự động dùng NVMe làm tầng cache nóng cho mảng HDD lạnh), End-to-End Checksum, Erasure Coding tích hợp, Snapshot và phục hồi tốc độ cao không cần nhật ký cồng kềnh. *(Trong khi đó, `ext4` và `XFS` vẫn giữ vững vị thế cho các tải CSDL độ trễ cực thấp nhờ tránh được hiện tượng phân mảnh CoW khi ghi ngẫu nhiên liên tục — mặc dù XFS hiện đại cũng đã bổ sung `reflink` CoW và metadata CRC32C!).*

2. **Lưu trữ Đối tượng Phân tán (Distributed Object Storage) & Hạ tầng Tách rời NVMe-oF**:
   - Ở quy mô đám mây và huấn luyện AI năm 2026, ranh giới "một hệ thống tệp trên một máy chủ" đã bị phá vỡ hoàn toàn. Dữ liệu hàng Exabyte sống trên các **Kho Đối tượng Phân tán** (AWS S3, Google Colossus, Ceph RADOS, MinIO) từ bỏ hoàn toàn ngữ nghĩa cập nhật tại chỗ phức tạp của POSIX để chuyển sang mô hình **đối tượng bất biến (immutable objects)** bảo vệ bằng **Erasure Coding** và **End-to-End Checksums** đa vùng địa lý.
   - Đối với các tác vụ đòi hỏi giao diện khối/tệp độ trễ siêu thấp (như cơ sở dữ liệu đám mây và nạp dữ liệu GPU AI), kiến trúc **Disaggregated Storage** tách rời hoàn toàn cụm máy chủ tính toán (*Compute*) khỏi cụm lưu trữ Flash (*Storage Pool*) thông qua giao thức **NVMe-oF (NVMe over Fabrics)** chạy trên **RDMA (RoCEv2 / InfiniBand 400–800 Gbps)** hoặc TCP — cho phép hàng trăm máy chủ truy cập các ổ NVMe ở xa qua mạng với độ trễ chỉ vài chục micro-giây như thể đang cắm trực tiếp vào khe PCIe cục bộ!
:::

---

## 8.7. Tóm tắt & Tổng kết Toàn bộ Trụ cột Lưu trữ Bền vững

1. **Giao diện và Kiến trúc Cốt lõi**: Tệp, Thư mục, Inode, Open File Table và cơ chế `unlink()`/`rename()`/`fsync()` tạo nên bộ giao diện UNIX trường tồn; VSFS minh họa trọn vẹn cấu trúc `Superblock + Bitmaps + Inode Table + Data` và gánh nặng I/O ẩn sau mỗi thao tác tưởng chừng đơn giản, đòi hỏi **Unified Page Cache** và **Write Buffering**.
2. **Tôn trọng Vật lý Đĩa (FFS & LFS)**: FFS nâng hiệu suất từ 2% lên gần đỉnh nhờ **Cylinder/Block Groups** bảo toàn tính cục bộ và **Large-File Exception** khấu hao chi phí seek; LFS đẩy tư tưởng đó tới cực hạn khi đệm toàn bộ ghi thành **Segment tuần tự** nhờ tầng gián tiếp **`imap`** và **Segment Cleaning** phân tách nóng/lạnh.
3. **Bền bỉ Trước Mất điện (`fsck` → Journaling → CoW)**: `fsck` chậm theo dung lượng đĩa $O(\text{Disk})$; **Write-Ahead Logging (Journaling)** (đặc biệt *Ordered Metadata Journaling* + *Transaction Checksums* + *Revoke Records*) đưa thời gian phục hồi về $O(\text{Log})$; còn **Copy-on-Write** (ZFS, Btrfs, APFS, bcachefs) đảm bảo trạng thái đĩa luôn nguyên tử và mở khóa Snapshot $O(1)$.
4. **Không Tin tưởng Phần cứng Tuyệt đối**: Dưới mô hình **Fail-Partial**, chỉ có sự kết hợp giữa **End-to-End Checksum theo Cây Merkle** (chặn đứng đồng thời *Silent Corruption*, *Misdirected Write* và *Lost Write*), **dự phòng đa lớp (RAID-6/Z2 hoặc Erasure Coding)** và **Disk Scrubbing định kỳ** mới thực sự bảo vệ trọn vẹn dữ liệu qua hàng thập kỷ.
