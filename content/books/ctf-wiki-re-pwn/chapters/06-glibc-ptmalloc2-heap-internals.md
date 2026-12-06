# Chương 6: Giải phẫu Nội tại Trình Cấp phát Bộ nhớ Glibc (`ptmalloc2`)

Nếu ngăn xếp (stack) là vùng nhớ có kỷ luật nghiêm ngặt với vòng đời LIFO gắn liền với lời gọi hàm, thì **Heap** là không gian bộ nhớ động linh hoạt nhưng phức tạp hơn gấp nhiều lần: kích thước đối tượng chỉ biết tại thời điểm chạy, thứ tự cấp phát và giải phóng hoàn toàn ngẫu nhiên, và nhiều luồng (threads) phải chia sẻ không gian địa chỉ chung mà vẫn đạt độ trễ nanô-giây. Để đáp ứng bài toán đó mà không phải thực hiện lời gọi hệ thống (syscall) tốn kém mỗi lần `malloc()` hay `free()`, thư viện chuẩn **GNU C Library (`glibc`)** tích hợp một lớp trung gian tinh vi giữa ứng dụng và nhân Linux mang tên **`ptmalloc2`** (*pthreads malloc 2*).

Chương này dịch và giải phẫu hệ thống toàn bộ kiến trúc nội tại của `ptmalloc2` dựa trên nguồn tư liệu `pwn/linux/user-mode/heap/ptmalloc2/` của **CTF Wiki** đối chiếu trực tiếp với mã nguồn `malloc/malloc.c` và `malloc/arena.c` của `glibc`. Trọng tâm của chương là cấu trúc vi mô `malloc_chunk`, kiến trúc đa phân vùng `malloc_state` (Main Arena vs Thread Arena), vòng đời hoàn chỉnh của một khối nhớ đi qua **5 cấu trúc thùng chứa (bin)** (`tcache`, `fastbin`, `unsorted bin`, `smallbin`, `largebin`) cùng `top chunk`, và đối chiếu kiến trúc với thế hệ trình cấp phát bảo mật hiện đại năm 2026.

---

## 6.1. Tổng quan Kiến trúc `ptmalloc2` & Tầng Syscall Nền (`brk` vs `mmap`)

### Từ `dlmalloc` đến `ptmalloc2` và Nguyên lý Ánh xạ Trì hoãn (Demand Paging)

Tiền thân của bộ cấp phát trên Linux là **`dlmalloc`** (*Doug Lea's malloc*), nổi tiếng với thuật toán phân vùng theo ranh giới (boundary tags) và cơ chế ghép khối gọn nhẹ. Tuy nhiên, `dlmalloc` ban đầu chỉ duy trì một vùng Heap duy nhất dùng chung cho toàn tiến trình; trong các ứng dụng đa luồng, mọi lời gọi `malloc`/`free` đều phải tranh chấp trên cùng một khóa mutex toàn cục, gây nghẽn cổ chai nghiêm trọng trên hệ thống đa nhân. **Wolfram Gloger** đã mở rộng `dlmalloc` thành `ptmalloc` và sau đó là **`ptmalloc2`** (tích hợp chính thức từ `glibc 2.3.x`), bổ sung khái niệm **Arena (Phân vùng cấp phát độc lập)** để nhiều luồng có thể cấp phát song song với mức tranh chấp khóa tối thiểu.

Đứng giữa mã ứng dụng và nhân Linux, `ptmalloc2` đảm nhiệm hai vai trò cốt lõi:
1. **Xin trước vùng nhớ ảo lớn từ nhân (Pre-allocation & Caching)**: Thay vì gọi nhân Linux cho mỗi lần `malloc(32)`, `ptmalloc2` yêu cầu một khối lớn (mặc định `132 KB` = `0x21000` byte cho lần cấp phát đầu tiên của luồng chính) rồi tự chia nhỏ và quản lý hoàn toàn ở không gian người dùng (User Space).
2. **Tái chế bộ nhớ đã giải phóng (Free-list Recycling)**: Khi ứng dụng gọi `free(ptr)`, bộ nhớ thường **không được trả ngay về hệ điều hành**, mà được đưa vào các danh sách rỗi (bins) nội bộ để phục vụ ngay các yêu cầu `malloc()` kế tiếp.

Một nguyên lý nền tảng của nhân Linux mà CTF Wiki lưu ý là **cấp phát trang vật lý theo nhu cầu (Demand Paging)**: khi `ptmalloc2` xin mở rộng `132 KB` hoặc ánh xạ vùng `64 MB` qua `mmap`, nhân Linux ban đầu chỉ cấp phát **vùng địa chỉ ảo (VMA — Virtual Memory Area)** trong `mm_struct`. Các khung trang RAM vật lý (4 KB) chỉ thực sự được ánh xạ vào bảng trang khi tiến trình phát sinh lỗi trang nhẹ (minor page fault) lúc đọc hoặc ghi lần đầu vào trang đó.

### Hai Cơ chế Syscall Nền: `(s)brk` và `mmap`/`munmap`

`ptmalloc2` giao tiếp với nhân Linux thông qua hai nhóm lời gọi hệ thống:

1. **`brk()` / `sbrk()` — Mở rộng Phân đoạn `[heap]` của Main Arena**:
   Trong cấu trúc quản lý bộ nhớ `mm_struct` của tiến trình, nhân Linux lưu cặp con trỏ `start_brk` (đầu Heap) và `brk` (đỉnh hiện tại của Heap — *program break*). Khi khởi động, `start_brk == brk`: nếu tắt ASLR, chúng nằm ngay sau cuối phân đoạn `.bss`; nếu bật ASLR, nhân cộng thêm một độ lệch ngẫu nhiên (heap randomization) phía trên `.bss`. Ở lần gọi `malloc()` đầu tiên của luồng chính, `ptmalloc2` gọi `sbrk()` đẩy `brk` lên cao thêm `0x21000` byte (132 KB), tạo ra vùng `[heap]` tăng trưởng liên tục từ địa chỉ thấp lên địa chỉ cao.

2. **`mmap()` / `munmap()` — Khối Độc lập Cỡ lớn và Thread Arena**:
   `ptmalloc2` sử dụng `mmap(NULL, size, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0)` trong hai trường hợp:
   - **Yêu cầu vượt ngưỡng `M_MMAP_THRESHOLD`** (mặc định khởi đầu là `128 KB` = `0x20000`, và có thể tự động điều chỉnh động lên tới `32 MB` trên 64-bit theo cơ chế Dynamic Mmap Threshold của `glibc` khi người dùng giải phóng các khối `mmap` lớn): Khối nhớ được ánh xạ độc lập trong vùng Memory Mapping Segment (gần các thư viện `.so`), mang cờ `IS_MMAPPED` (`M = 1`), và khi `free()` sẽ được trả thẳng về nhân bằng `munmap()` ngay lập tức.
   - **Khởi tạo phân vùng cho luồng phụ (Non-Main / Thread Arena)**: Vì chỉ có duy nhất một phân đoạn `brk` cho toàn tiến trình, các luồng phụ không thể dùng `sbrk()`. Thay vào đó, `ptmalloc2` gọi `mmap()` cấp phát một vùng ánh xạ liên tiếp căn chỉnh theo `HEAP_MAX_SIZE` (64 MB trên 64-bit, chỉ mở quyền `PROT_READ | PROT_WRITE` cho 132 KB đầu tiên và để phần còn lại là `PROT_NONE` làm vùng dự phòng tăng trưởng).

---

## 6.2. Giải phẫu Cấu trúc Vi mô `malloc_chunk` & Quy tắc Không gian

### Thiết kế Một Cấu trúc Thống nhất cho Cả Hai Trạng thái

Triết lý thiết kế kinh điển của `ptmalloc2` (kế thừa từ `dlmalloc`) là **lưu siêu dữ liệu ngay trong băng (In-band Metadata)**: thông tin quản lý kích thước và các con trỏ danh sách liên kết được đặt trực tiếp liền kề với dữ liệu người dùng. Mọi khối bộ nhớ — bất kể kích thước lớn hay nhỏ, đang cấp phát hay đã giải phóng — đều được mô tả bởi cùng một cấu trúc `struct malloc_chunk` trong `malloc/malloc.c`:

```c
struct malloc_chunk {
    INTERNAL_SIZE_T      mchunk_prev_size;  /* Kích thước chunk liền trước (chỉ hợp lệ khi P == 0) */
    INTERNAL_SIZE_T      mchunk_size;       /* Tổng kích thước chunk hiện tại + 3 bit cờ [A|M|P]  */

    struct malloc_chunk* fd;                /* Con trỏ xuôi trong danh sách rỗi (chỉ khi free)     */
    struct malloc_chunk* bk;                /* Con trỏ ngược trong danh sách rỗi (chỉ khi free)    */

    /* Chỉ sử dụng khi chunk nằm trong largebin (trạng thái free) */
    struct malloc_chunk* fd_nextsize;       /* Trỏ tới chunk có kích thước nhỏ hơn kế tiếp         */
    struct malloc_chunk* bk_nextsize;       /* Trỏ tới chunk có kích thước lớn hơn kế tiếp         */
};
```

Trên kiến trúc 64-bit Linux (`LP64`), `INTERNAL_SIZE_T` có kiểu `size_t` (8 byte, `SIZE_SZ = 8`), và độ căn chỉnh tối thiểu **`MALLOC_ALIGNMENT = 2 * SIZE_SZ = 16` byte** (`0x10`). *(Lưu ý chi tiết từ CTF Wiki: kể từ `glibc 2.26`, ngay cả trên hệ thống 32-bit x86, `MALLOC_ALIGNMENT` cũng được nâng cố định lên `16` byte trong `sysdeps/i386/malloc-alignment.h` để tương thích với các lệnh vector SSE yêu cầu căn chỉnh 16 byte.)*

Vì mọi kích thước chunk hợp lệ trên 64-bit đều là bội số của `16` (`0x10`), **4 bit thấp nhất của trường `mchunk_size` luôn bằng `0`**. `ptmalloc2` tận dụng 3 bit thấp nhất làm **ba cờ trạng thái (Size Flags — `SIZE_BITS = 0x7`)**:

- **Bit 0 (`0x1`) — `P` (`PREV_INUSE`)**: Cho biết chunk **liền kề vật lý phía địa chỉ thấp hơn** có đang được sử dụng hay không (`1` = đang cấp phát hoặc đang nằm trong `fastbin`/`tcache`; `0` = đã giải phóng và nằm trong `unsorted`/`small`/`large bin`). Khi `P == 0`, trường `mchunk_prev_size` chứa kích thước chính xác của chunk phía trước để phục vụ phép gộp lùi (`prev_chunk(p) = (char *)p - prev_size(p)`). Chunk đầu tiên của Heap luôn có `P = 1` để ngăn không cho allocator đọc ngược ra ngoài ranh giới Heap.
- **Bit 1 (`0x2`) — `M` (`IS_MMAPPED`)**: Bằng `1` nếu chunk được cấp phát trực tiếp qua syscall `mmap()` (nằm ngoài arena, không liên kết vào bất kỳ bin nào; khi `free()` sẽ gọi thẳng `munmap()`).
- **Bit 2 (`0x4`) — `A` (`NON_MAIN_ARENA`)**: Bằng `0` nếu chunk thuộc `main_arena`; bằng `1` nếu chunk thuộc một `thread arena` phụ. Khi `free(mem)`, `ptmalloc2` kiểm tra bit `A` để biết cần tìm `malloc_state` từ biến toàn cục `main_arena` hay tính mặt nạ địa chỉ `heap_for_ptr(p)` để lấy `heap_info->ar_ptr`.

### Kích thước Tối thiểu (`MINSIZE`), Quy đổi `request2size()` & Tái sử dụng Không gian (Spatial Reuse)

Một điểm cực kỳ tinh tế trong `ptmalloc2` thường gây bối rối cho người mới đọc Heap là **cơ chế tái sử dụng trường `mchunk_prev_size` của chunk kế tiếp**:
- Khi một chunk `A` đang ở trạng thái **Allocated (đang sử dụng)**, bit `P` của chunk `B` liền sau nó bằng `1`. Do đó, `B->mchunk_prev_size` hoàn toàn **không có ý nghĩa quản lý** và được `ptmalloc2` cho phép **nhượng lại làm 8 byte cuối cùng trong vùng dữ liệu người dùng của chunk `A`**!
- Nhờ cơ chế tái sử dụng này, một chunk đang cấp phát chỉ chịu **chi phí tiêu đề thực tế là `1 * SIZE_SZ` (8 byte trên 64-bit)** chứ không phải 16 byte!
- Tuy nhiên, khi chunk đó được giải phóng vào danh sách liên kết đôi (`unsorted`/`small`/`large bin`), nó bắt buộc phải chứa đủ 4 trường cơ bản (`prev_size`, `size`, `fd`, `bk`). Do đó, kích thước tối thiểu của mọi chunk là:
  $$\text{MINSIZE} = \text{offsetof}(\texttt{malloc\_chunk}, \texttt{fd\_nextsize}) = 4 \times \texttt{SIZE\_SZ} = 32\text{ byte (0x20 trên 64-bit)}$$

Công thức quy đổi từ số byte người dùng yêu cầu `req` sang kích thước thực tế của chunk trên 64-bit:

```c
#define SIZE_SZ           8
#define MALLOC_ALIGN_MASK 15   /* 0x0F */
#define MINSIZE           32   /* 0x20 */

#define request2size(req) \
    (((req) + SIZE_SZ + MALLOC_ALIGN_MASK < MINSIZE) \
        ? MINSIZE \
        : ((req) + SIZE_SZ + MALLOC_ALIGN_MASK) & ~MALLOC_ALIGN_MASK)
```

Ví dụ minh họa cụ thể trên x86-64:
- `malloc(0)` đến `malloc(24)` (`0x00`..`0x18`): `req + 8 <= 32` → đều cấp phát chunk **`0x20` (32 byte)**; vùng dữ liệu khả dụng thực tế (`malloc_usable_size`) là **24 byte** (16 byte nội tại + 8 byte mượn từ `prev_size` của chunk kế tiếp).
- `malloc(25)` (`0x19`): `(25 + 8 + 15) & ~15 = 48` → nhảy lên chunk **`0x30` (48 byte)** với 40 byte khả dụng! Đây là lý do trong phân tích Heap 64-bit, các yêu cầu có dạng `0x18`, `0x28`, `0x38`, `0x48`... lấp đầy sát mép trường `mchunk_size` của chunk liền kề phía sau (cội nguồn trực tiếp của lỗ hổng Off-by-One/Off-by-Null ở Chương 7).

:::concept Giải phẫu Bố cục 64-bit của `malloc_chunk` (Allocated vs Free) & Chuyển đổi Con trỏ
Con trỏ mà `malloc()` trả về cho ứng dụng (`mem`) **không trỏ vào đầu `malloc_chunk`** mà trỏ vào độ lệch `+0x10` (`chunk2mem(p) = (char *)p + 16`), ngay sau hai trường tiêu đề `prev_size` và `size`. Sơ đồ ASCII dưới đây đối chiếu bố cục từng dòng 8 byte (64-bit) của cùng một khối nhớ ở hai trạng thái:

```text
  [A] TRẠNG THÁI ĐANG CẤP PHÁT (Allocated)              [B] TRẠNG THÁI ĐÃ GIẢI PHÓNG (Free - Regular Bin)
  Địa chỉ tăng từ trên xuống dưới (mỗi ô = 8 byte)       Địa chỉ tăng từ trên xuống dưới (mỗi ô = 8 byte)

  chunk (p) -> +-----------------------------------+     chunk (p) -> +-----------------------------------+
    +0x00      | prev_size (của chunk trước nếu    |       +0x00      | prev_size (nếu chunk trước free)  |
               | P=0; hoặc là dữ liệu chunk trước) |                  | (hoặc dữ liệu chunk trước nếu P=1)|
               +-----------------------------------+                  +-----------------------------------+
    +0x08      | size của chunk p         | A|M|P |       +0x08      | size của chunk p         | A|0|P |
  mem -------> +===================================+     mem -------> +===================================+
    +0x10      |                                   |       +0x10      | fd  (con trỏ chunk kế trong bin)  |
               |   Vùng dữ liệu người dùng         |                  +-----------------------------------+
    +0x18      |   (User Data: malloc_usable_size) |       +0x18      | bk  (con trỏ chunk trước trong bin)|
               |   ...                             |                  +-----------------------------------+
    +0x20      |   ...                             |       +0x20      | fd_nextsize (chỉ dùng ở largebin) |
               |   ...                             |                  +-----------------------------------+
    +0x28      |   ...                             |       +0x28      | bk_nextsize (chỉ dùng ở largebin) |
  next_chunk-> +-----------------------------------+                  +-----------------------------------+
  (p + size)   | next->prev_size (TÁI SỬ DỤNG làm  |       ...        | Không gian trống (có thể 0 byte)  |
               | 8 byte dữ liệu cuối của chunk p!) |     next_chunk-> +-----------------------------------+
               +-----------------------------------+     (p + size)   | next->prev_size = size của p      |
               | next->size               | A|0|1 |                  +-----------------------------------+
               +-----------------------------------+                  | next->size               | A|0|0 |
                                                                      +-----------------------------------+
```

Chú ý hai bất biến quan trọng nhất của sơ đồ trên:
1. Khi chunk `p` được giải phóng vào `unsorted`/`small`/`large bin`, kích thước của nó được ghi ở **hai nơi** (Boundary Tags): đầu chunk (`p->mchunk_size`) và chân chunk (`next_chunk(p)->mchunk_prev_size`), đồng thời bit `PREV_INUSE` của `next_chunk` bị xóa về `0`.
2. **Ngoại lệ của 3 trường hợp**: (i) `top chunk` không cần chân chunk vì không có chunk vật lý phía sau; (ii) chunk `mmap` (`M=1`) đứng độc lập khỏi arena; (iii) chunk trong `fastbin` và `tcache` **cố tình giữ nguyên `PREV_INUSE = 1`** ở `next_chunk` để tránh kích hoạt gộp chunk tốn thời gian.
:::

---

## 6.3. Cấu trúc Vĩ mô: `malloc_state`, `heap_info` & Quản lý Đa luồng

### Main Arena vs Non-Main (Thread) Arena

Trong `ptmalloc2`, toàn bộ trạng thái quản lý của một vùng cấp phát (khóa mutex, con trỏ `top`, mảng `fastbinsY`, mảng `bins`, `binmap`, thống kê dung lượng) được lưu trong cấu trúc **`struct malloc_state`** (thường gọi tắt là **Arena**):

```c
struct malloc_state {
    __libc_lock_define (, mutex);          /* Khóa tuần tự hóa truy cập đa luồng vào arena     */
    int flags;                             /* FASTCHUNKS_BIT(1), NONCONTIGUOUS_BIT(2), CORRUPT */
    int have_fastchunks;                   /* (Từ glibc 2.27 tách riêng khỏi flags để giảm contention) */
    mfastbinptr fastbinsY[NFASTBINS];      /* Mảng 10 con trỏ đầu danh sách fastbin            */
    mchunkptr top;                         /* Con trỏ tới top chunk (wilderness)               */
    mchunkptr last_remainder;              /* Phần dư từ lần tách chunk gần nhất               */
    mchunkptr bins[NBINS * 2 - 2];         /* Mảng 254 con trỏ cho unsorted, small, large bins */
    unsigned int binmap[BINMAPSIZE];       /* Bitmap 128 bit đánh dấu bin nào đang không rỗng  */
    struct malloc_state *next;             /* Danh sách vòng liên kết tất cả arena             */
    struct malloc_state *next_free;        /* Danh sách các arena chưa có luồng gắn kết        */
    INTERNAL_SIZE_T attached_threads;      /* Số luồng đang sử dụng arena này                  */
    INTERNAL_SIZE_T system_mem;            /* Tổng dung lượng hiện cấp phát từ OS cho arena    */
    INTERNAL_SIZE_T max_system_mem;        /* Mức đỉnh lịch sử của system_mem                  */
};
```

Điểm phân biệt kiến trúc quan trọng giữa hai loại Arena:
- **Main Arena (`main_arena`)**: Không nằm trong phân đoạn `[heap]`, mà là một **biến tĩnh toàn cục nằm trong phân đoạn `.data` của thư viện `libc.so.6`**. Main Arena chỉ có một vùng Heap liên tiếp duy nhất mở rộng qua `brk()`/`sbrk()` (vì vậy không cần cấu trúc `heap_info`). Chính vì `main_arena` nằm trong `libc`, mọi chunk rỗi nằm trong `unsorted`/`small`/`large bin` đầu/cuối danh sách đều chứa con trỏ `fd`/`bk` trỏ thẳng về bên trong `main_arena.bins[]` — đây là lý do bất kỳ lỗi đọc bộ nhớ chưa khởi tạo hay UAF trên unsorted bin đều có thể tiết lộ địa chỉ nền của `libc` (như sẽ phân tích ở Chương 7).
- **Non-Main / Thread Arena**: Mỗi khi một luồng mới gọi `malloc()` và `main_arena` đang bận khóa, `ptmalloc2` tạo ra một Arena mới thông qua `mmap()` (giới hạn tổng số Arena tối đa theo mặc định là **`8 * số_lõi_CPU` trên 64-bit** và `2 * số_lõi_CPU` trên 32-bit, có thể chỉnh bằng `MALLOC_ARENA_MAX`). Mỗi phân vùng ánh xạ con (sub-heap, kích thước tối đa `HEAP_MAX_SIZE = 64 MB` trên 64-bit) bắt đầu bằng tiêu đề **`struct _heap_info`** lưu `ar_ptr` (trỏ tới `malloc_state` đặt ngay sau `heap_info` đầu tiên), `prev` (nối chuỗi các sub-heap nếu một Thread Arena dùng hết 64 MB và phải `mmap` thêm), `size`, và `mprotect_size`. Nhờ căn chỉnh địa chỉ nền của sub-heap theo bội số lũy thừa 2 của `HEAP_MAX_SIZE`, macro `heap_for_ptr(ptr)` chỉ cần một phép toán mặt nạ bit duy nhất `(ptr & ~(HEAP_MAX_SIZE - 1))` để tìm ngược ra `heap_info` và `malloc_state` trong $O(1)$!

:::concept Kỹ thuật Nén Mảng `bins[NBINS * 2 - 2]` và Macro `bin_at(m, i)`
Trong `struct malloc_state`, có tất cả `126` bin thường (`1` unsorted bin ở chỉ số `1`, `62` small bins ở chỉ số `2..63`, và `63` large bins ở chỉ số `64..126`, nên `NBINS = 128`). Nếu mỗi đầu bin (bin header) lưu trọn vẹn một `struct malloc_chunk` 48 byte (trên 64-bit), riêng bảng bin sẽ phình to và gây lãng phí cache L1 vì đầu bin không bao giờ cần `prev_size`, `size`, hay `*_nextsize` — nó chỉ cần duy nhất cặp con trỏ `fd` và `bk`!

Do đó, `ptmalloc2` chỉ cấp phát **2 con trỏ (`16` byte trên 64-bit) cho mỗi bin** trong mảng `mchunkptr bins[254]`, rồi dùng mẹo dịch ngược địa chỉ (repositioning trick) trong macro `bin_at(m, i)`:
```c
#define bin_at(m, i) \
    (mbinptr) (((char *) &((m)->bins[((i) - 1) * 2])) - offsetof(struct malloc_chunk, fd))
```
Nhờ trừ đi `offsetof(struct malloc_chunk, fd)` (tức `-0x10` trên 64-bit), khi mã nguồn truy cập `bin_at(av, 1)->fd`, bộ xử lý đọc đúng `&av->bins[0]`; khi truy cập `bin_at(av, 1)->bk`, nó đọc `&av->bins[1]`! Nói cách khác, phần `prev_size`/`size` ảo của `bin_at(av, i)` chồng lấn lên `fd`/`bk` thực của `bin_at(av, i - 1)` — hoàn toàn an toàn miễn là mã allocator không bao giờ đọc `size` trên một bin header. Chính phép trừ `0x10` này giải thích tại sao địa chỉ `unsorted_chunks(av)` (con trỏ xuất hiện trong `fd`/`bk` của chunk unsorted bin đơn lẻ) lại nằm ở độ lệch `main_arena + 0x60` (ngay trên trường `top` và `last_remainder`!), chứ không phải đầu mảng `bins[0]` (`main_arena + 0x70`).
:::

---

## 6.4. Vòng đời Chunk qua 5 Cấu trúc Bin & `top chunk`

Toàn bộ hiệu năng cũng như độ phức tạp của `ptmalloc2` xoay quanh **5 tầng thùng chứa (bins)** phân cấp theo kích thước, tốc độ truy cập và chính sách gộp mảnh, cùng vùng dự trữ cuối cùng là `top chunk`.

### Bảng Tổng hợp So sánh 5 Cấu trúc Bin của `ptmalloc2` (x86-64)

| Cấu trúc Bin | Vị trí lưu trữ | Số lượng & Dải kích thước (64-bit) | Kiểu danh sách & Thứ tự | Tắt `PREV_INUSE`? (Gộp chunk?) | Con trỏ liên kết trỏ tới đâu? |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **1. `tcache`** *(glibc 2.26+)* | Per-thread TLS (`tcache_perthread_struct` trên Heap) | 64 bins (`0x20` .. `0x410`, bước `0x10`), tối đa **7 chunk/bin** | Liên kết đơn, **LIFO** (không cần khóa mutex!) | **Không** (giữ `P=1`, không gộp) | Vùng `mem` (`chunk + 0x10`) |
| **2. `fastbin`** | `malloc_state.fastbinsY[]` | Mặc định 7 bins (`0x20`..`0x80`, tối đa 10 bins tới `0xb0`), không giới hạn số lượng | Liên kết đơn, **LIFO** (dùng atomic CAS hoặc arena lock) | **Không** (giữ `P=1`, chỉ gộp hàng loạt khi consolidate) | Đầu `chunk` (`chunk + 0x00`) |
| **3. `unsorted bin`** | `bin_at(av, 1)` | 1 bin duy nhất, nhận mọi chunk `>= 0x20` không vào tcache/fastbin | Vòng đôi, **FIFO** (chèn đầu `fd`, rút đuôi `bk`) | **Có** (`P=0`, gộp liền kề ngay khi free) | Đầu `chunk` (`chunk + 0x00`) |
| **4. `smallbin`** | `bin_at(av, 2..63)` | 62 bins kích thước cố định (`0x20` .. `0x3f0`, bước `0x10`, `< 1024 B`) | Vòng đôi, **FIFO** (chèn đầu, rút đuôi) | **Có** (`P=0`, đã gộp trước khi vào bin) | Đầu `chunk` (`chunk + 0x00`) |
| **5. `largebin`** | `bin_at(av, 64..126)` | 63 bins theo 6 nhóm công sai (`>= 0x400` / `1024 B`) | Vòng đôi + Skip-list `fd_nextsize`/`bk_nextsize`, sắp **giảm dần** | **Có** (`P=0`, đã gộp trước khi vào bin) | Đầu `chunk` (`chunk + 0x00`) |

### 1. `tcache` (Thread Local Cache — Từ `glibc 2.26`)

Được DJ Delorie đưa vào `glibc 2.26` nhằm tăng tốc mạnh mẽ các ứng dụng đa luồng (như web server và cơ sở dữ liệu) bằng cách loại bỏ hoàn toàn chi phí giành khóa `arena->mutex` trên đường dẫn nóng (fast path), `tcache` hoạt động như một bộ đệm cấp 1 riêng biệt cho từng luồng thông qua biến TLS `static __thread tcache_perthread_struct *tcache = NULL`:

```c
typedef struct tcache_entry {
    struct tcache_entry *next;
    /* Từ glibc 2.29 bổ sung trường 'key' (trỏ tới tcache_perthread_struct hoặc giá trị ngẫu nhiên
     * tcache_key từ glibc 2.34) để phát hiện Double-Free trong O(1) */
    uintptr_t key;
} tcache_entry;

typedef struct tcache_perthread_struct {
    uint16_t counts[TCACHE_MAX_BINS];     /* 64 bộ đếm (char ở 2.26-2.29, uint16_t từ 2.30+) */
    tcache_entry *entries[TCACHE_MAX_BINS]; /* 64 đầu danh sách liên kết đơn LIFO            */
} tcache_perthread_struct;
```

- **Khởi tạo (`tcache_init`)**: Ngay ở lần `malloc()` đầu tiên của một luồng, `MAYBE_INIT_TCACHE()` cấp phát một chunk từ arena (kích thước `0x250` trên glibc 2.26–2.29 hoặc **`0x290`** trên glibc 2.30+ do `counts[]` tăng từ `char` lên `uint16_t`) để lưu chính cấu trúc `tcache_perthread_struct` ngay đầu vùng Heap của luồng đó!
- **Quy tắc định chỉ số**: `tc_idx = csize2tidx(size) = (size - MINSIZE) / MALLOC_ALIGNMENT`. Với `64` bin (`tc_idx` từ `0` đến `63`), `tcache` bao phủ toàn bộ các chunk có kích thước từ `0x20` (`32` byte, ứng với `malloc(0..24)`) đến **`0x410` (`1040` byte, ứng với `malloc(1017..1032)`)**.
- **Đặc tính vận hành**:
  - Mỗi bin chứa tối đa `mp_.tcache_count = 7` chunk. Khi đầy 7 chunk, chunk thứ 8 được giải phóng cùng kích thước sẽ tràn xuống đường dẫn `fastbin` hoặc `unsorted bin` truyền thống.
  - Khác với mọi bin khác, con trỏ `e->next` trỏ tới **phần user data (`chunk2mem`)** thay vì đầu header `malloc_chunk`, giúp `tcache_get()` trả thẳng con trỏ `(void *)e` mà không cần cộng độ lệch.
  - **Cơ chế Stashing (Chuyển hàng loạt sang Tcache)**: Khi `tcache` rỗng nhưng `_int_malloc` tìm thấy các chunk cùng kích thước trong `fastbin` hoặc `smallbin`, sau khi lấy một chunk trả cho người dùng, `ptmalloc2` tranh thủ rút tiếp các chunk còn lại trong bin đó nạp sẵn vào `tcache` cho đến khi đủ 7 phần tử (hoặc bin rỗng). Hệ quả phụ thú vị là thứ tự LIFO của `tcache` sẽ đảo ngược thứ tự của chuỗi chunk vừa chuyển từ `fastbin`/`smallbin`.

### 2. `fastbin` — Danh sách Đơn LIFO cho Khối Nhỏ

Trước khi `tcache` ra đời, `fastbin` là tầng tăng tốc chính của `ptmalloc2`. Mặc định `DEFAULT_MXFAST = 64 * SIZE_SZ / 4 = 128` byte (`0x80`) trên 64-bit (tương ứng 7 bin có kích thước chunk từ `0x20` đến `0x80`; cấu trúc cho phép cấu hình tối đa tới `0xb0` = 10 bin).
- Vì chỉ chèn và rút ở đầu danh sách (LIFO — tận dụng tính cục bộ bộ nhớ cache CPU), `fastbin` chỉ cần con trỏ đơn `fd` (bỏ qua `bk`) và thậm chí trong nhiều phiên bản cập nhật đầu danh sách bằng lệnh nguyên tử `Compare-And-Swap` không khóa.
- Các chunk trong `fastbin` **không xóa cờ `PREV_INUSE` của chunk kế tiếp** — tức là ở góc nhìn của bộ gộp mảnh, chúng vẫn đang "bận". Chúng chỉ thực sự được tháo ra và gộp mảnh hàng loạt khi `malloc_consolidate()` được gọi trong các tình huống: (1) một yêu cầu `malloc` thuộc dải `largebin` đi vào `_int_malloc`, (2) một chunk có kích thước (sau khi gộp) lớn hơn `FASTBIN_CONSOLIDATION_THRESHOLD` (`65536` byte) được giải phóng, hoặc (3) `top chunk` không đủ đáp ứng và cần mở rộng qua `sysmalloc()`.

### 3. `unsorted bin` & Cơ chế Gộp Chunk (Consolidation / `unlink_chunk`)

Khi một chunk không vào `tcache`, không thuộc `fastbin` (hoặc `fastbin` không bật), và không phải chunk `mmap` được truyền vào `_int_free()`:
1. **Kiểm tra Gộp Lùi (Backward Consolidation)**: Nếu `!prev_inuse(p)` (chunk liền trước đang rỗi), `ptmalloc2` đọc `prevsize = prev_size(p)`, lùi con trỏ `p = chunk_at_offset(p, -prevsize)`, tăng `size += prevsize`, rồi gọi **`unlink_chunk(av, p)`** để gỡ chunk liền trước ra khỏi bin hiện tại của nó.
2. **Kiểm tra Gộp Tiến (Forward Consolidation)**: Xét `nextchunk = chunk_at_offset(p, size)`.
   - Nếu `nextchunk == av->top`: Chunk đang giải phóng chạm sát đỉnh Heap — nó lập tức được **hòa nhập thẳng vào `top chunk`** (`av->top = p; set_head(p, size + nextsize | PREV_INUSE)`), không cần đưa vào `unsorted bin`!
   - Nếu `nextchunk != av->top`: Kiểm tra trạng thái sử dụng của `nextchunk` bằng cách xem bit `PREV_INUSE` của chunk **kế tiếp sau `nextchunk`** (`inuse_bit_at_offset(nextchunk, nextsize)`). Nếu bằng `0` (tức `nextchunk` đang rỗi), `ptmalloc2` gọi `unlink_chunk(av, nextchunk)` gỡ nó khỏi bin và cộng dồn `size += nextsize`; ngược lại chỉ xóa bit `PREV_INUSE` của `nextchunk`.
3. **Đưa vào `unsorted bin`**: Khối nhớ đã hợp nhất (đảm bảo bất biến **"không bao giờ có hai chunk rỗi thường nằm liền kề nhau vật lý"**) được chèn vào đầu danh sách vòng đôi `unsorted_chunks(av)` (`bin_at(av, 1)`), đồng thời ghi `size` vào cả header `p->mchunk_size` lẫn footer `next_chunk->mchunk_prev_size`.

Khi `_int_malloc()` không tìm thấy chunk khớp trong `tcache`, `fastbin`, hay `smallbin`, nó duyệt `unsorted bin` từ đuôi (`bk` — FIFO) về đầu. Mỗi chunk `victim` trong `unsorted bin` chỉ có **đúng một cơ hội** được dùng lại ngay:
- Nếu `victim` khớp chính xác kích thước yêu cầu `nb`: tách ra trả cho người dùng (hoặc nạp vào `tcache` nếu kích thước nằm trong dải `tcache`).
- Nếu yêu cầu là `small` và `unsorted bin` chỉ có duy nhất một chunk chính là `last_remainder` đủ lớn để cắt: cắt trả phần `nb`, giữ phần dư làm `last_remainder` mới (nhằm duy trì tính liền kề không gian cho các chuỗi cấp phát nhỏ liên tiếp).
- Ngược lại, **mọi chunk không khớp đều bị gỡ khỏi `unsorted bin` và phân loại vĩnh viễn vào `smallbin` hoặc `largebin` tương ứng**!

### 4. `smallbin` & `largebin` — Phân loại Dài hạn và Tìm kiếm Best-Fit

- **`smallbin` (`bin_at(av, 2..63)`)**: Chứa các chunk `< 1024` byte (`0x400`) trên 64-bit, bước nhảy 16 byte (`0x20, 0x30, ..., 0x3f0`). Vì mọi phần tử trong cùng một `smallbin` có kích thước **hoàn toàn bằng nhau**, cả chèn (vào đầu `fd`) và rút (từ đuôi `bk` — FIFO) đều tốn thời gian hằng số $O(1)$.
- **`largebin` (`bin_at(av, 64..126)`)**: Chứa mọi chunk `>= 1024` byte (`0x400`), gom thành **63 bin chia làm 6 nhóm với công sai tăng theo lũy thừa của 8**:

| Nhóm Largebin | Số lượng bin | Công sai dải kích thước mỗi bin | Ví dụ phạm vi (x86-64) |
| :---: | :---: | :---: | :--- |
| Nhóm 1 | 32 bins | `64 B` (`0x40`) | `[0x400, 0x440)`, `[0x440, 0x480)`, ... |
| Nhóm 2 | 16 bins | `512 B` (`0x200`) | Tiếp nối nhóm 1, bước nhảy 512 B |
| Nhóm 3 | 8 bins | `4 KB` (`0x1000`) | Bước nhảy 1 trang bộ nhớ |
| Nhóm 4 | 4 bins | `32 KB` (`0x8000`) | Bước nhảy 32 KB |
| Nhóm 5 | 2 bins | `256 KB` (`0x40000`) | Bước nhảy 256 KB |
| Nhóm 6 | 1 bin | Không giới hạn (`∞`) | Mọi chunk khổng lồ còn lại (`bin 126`) |

Vì một `largebin` chứa nhiều kích thước khác nhau, `ptmalloc2` duy trì **hai lớp danh sách vòng đôi lồng nhau** bên trong mỗi `largebin`:
1. **Lớp `fd` / `bk`**: Nối tất cả mọi chunk trong bin theo thứ tự kích thước **giảm dần** (lớn nhất ở đầu `bin->fd`, nhỏ nhất ở đuôi `bin->bk`). Nếu có nhiều chunk trùng kích thước, chunk mới chèn vào sẽ đứng *sau* chunk đại diện đầu tiên cùng kích thước để không phải cập nhật lại các con trỏ `*_nextsize` phức tạp.
2. **Lớp `fd_nextsize` / `bk_nextsize` (Danh sách nhảy theo kích thước)**: Chỉ nối các **chunk đại diện đầu tiên của mỗi bậc kích thước khác nhau** (`fd_nextsize` nhảy sang bậc kích thước nhỏ hơn kế tiếp; `bk_nextsize` nhảy ngược sang bậc lớn hơn kế tiếp). Nhờ cấu trúc tương tự Skip-list 2 tầng này, khi cần tìm chunk phù hợp nhất (**Best-Fit** — nhỏ nhất nhưng `>= nb`), `_int_malloc` đi ngược từ cuối lên (hoặc xuôi từ đầu qua `fd_nextsize`) để nhảy qua hàng chục chunk cùng kích thước chỉ bằng một bước giải tham chiếu! Nếu bin hiện tại không có chunk đủ lớn, `ptmalloc2` sử dụng mảng bit **`av->binmap`** (kèm lệnh đếm bit thấp nhất) để nhảy thẳng tới bin có kích thước lớn hơn kế tiếp đang không rỗng, cắt phần `nb` trả cho người dùng và đưa phần dư (nếu `>= MINSIZE`) trở lại `unsorted bin` làm `last_remainder`.

### 5. `top chunk` (`wilderness`) & Sơ đồ Luồng Quyết định `_int_malloc`

Khi toàn bộ 5 cấu trúc bin trên đều không thể thỏa mãn yêu cầu `nb`:
1. `ptmalloc2` kiểm tra `av->top`: nếu `chunksize(av->top) >= nb + MINSIZE` (bắt buộc phải chừa lại ít nhất `MINSIZE` byte cho `top chunk` mới tồn tại), nó cắt phần đầu kích thước `nb` trả về và đẩy `av->top` tiến lên `nb` byte.
2. Nếu `top chunk` không đủ nhưng `have_fastchunks(av)` đang đúng: `ptmalloc2` gọi `malloc_consolidate(av)` để gom toàn bộ các mảnh trong `fastbin` vào `unsorted bin` (và có thể gộp thẳng vào `top chunk` nếu kề cận) rồi quay lại vòng lặp tìm kiếm.
3. Cuối cùng, nếu vẫn không đủ, `ptmalloc2` gọi **`sysmalloc()`**: ở Main Arena, gọi `sbrk()` kéo dài `top chunk` (nếu vùng mở rộng mới không liền kề do một `mmap` xen giữa, nó đánh dấu `NONCONTIGUOUS_BIT` và chèn 2 fencepost chunk giả cuối vùng cũ); ở Thread Arena, mở rộng `mprotect_size` trong sub-heap hiện tại hoặc `mmap()` một sub-heap 64 MB mới; hoặc cấp phát thẳng bằng `mmap()` nếu `nb >= mp_.mmap_threshold`.

```text
  Luồng Quyết định Cốt lõi của __libc_malloc(bytes) trong glibc 2.26+
  ────────────────────────────────────────────────────────────────────
  bytes ──► request2size(bytes) -> nb
              │
              ├─[1] tc_idx < 64 && tcache->entries[tc_idx] != NULL ──► tcache_get() [O(1), lockless]
              │
              ▼ (Lock arena->mutex, gọi _int_malloc)
              ├─[2] nb <= global_max_fast && fastbin[idx] != NULL ───► Rút fastbin (+ stash sang tcache)
              │
              ├─[3] in_smallbin_range(nb) && smallbin[idx] != NULL ──► Rút smallbin FIFO (+ stash tcache)
              │
              ├─[4] Nếu !in_smallbin_range(nb) && have_fastchunks ───► malloc_consolidate() gom fastbin
              │
              ├─[5] Duyệt unsorted bin (FIFO từ bk):
              │      ├─ Khớp chính xác / cắt last_remainder ─────────► Trả chunk (hoặc stash tcache)
              │      └─ Không khớp ──────────────────────────────────► Phân loại sang smallbin / largebin
              │
              ├─[6] Tìm Best-Fit trong largebin tương ứng + binmap ──► Cắt chunk, phần dư -> unsorted bin
              │
              ├─[7] top_size >= nb + MINSIZE ────────────────────────► Cắt từ top chunk (wilderness)
              │
              └─[8] Vẫn thiếu ──► malloc_consolidate() (nếu còn fast) ──► sysmalloc() (sbrk / mmap)
```

:::modern2026 Đối chiếu `ptmalloc2` với Thế hệ Trình Cấp phát Hiện đại Năm 2026 | status=evolved
Kiến trúc **siêu dữ liệu đặt trong băng (In-band Metadata)** của `ptmalloc2` (đặt `size`/`fd`/`bk` kề sát dữ liệu người dùng và dùng chung một Heap tuyến tính cho mọi loại đối tượng) từng tối ưu bộ nhớ vào thập niên 1990, nhưng sang thập niên 2020 nó bộc lộ hai điểm yếu cấu trúc: (1) độ nhạy cảm cao trước tràn bộ đệm Heap và UAF (vì ghi tràn 1 byte có thể sửa ngay tiêu đề chunk kế cận), và (2) hiện tượng phân mảnh bộ nhớ dài hạn kèm tranh chấp khóa khi số lõi CPU lên tới hàng trăm.

Hệ sinh thái hệ thống năm 2026 vận hành song song nhiều trình cấp phát thế hệ mới với triết lý thiết kế tách biệt hoàn toàn:

| Trình cấp phát | Triển khai thực tế 2026 | Quản lý Siêu dữ liệu | Cách cô lập & Phòng thủ Bộ nhớ nổi bật |
| :--- | :--- | :--- | :--- |
| **`ptmalloc2`** (`glibc`) | Mặc định trên đa số distro Linux | **In-band** (ngay trong chunk) | Tcache per-thread, Safe-Linking XOR con trỏ (2.32+), bỏ hooks (2.34), nhưng vẫn giữ in-band header để tương thích ABI lâu dài |
| **`jemalloc`** | FreeBSD, Firefox, Rust (tùy chọn), Redis, Meta | **Out-of-band** (Slab/Extent + Bitmap tách riêng) | Chia trang theo lớp kích thước (size class) cố định; không có `size` header liền kề dữ liệu người dùng nên tràn bộ đệm không thể phá hủy kích thước chunk; per-CPU arenas giảm tối đa tranh chấp |
| **`mimalloc`** | Microsoft, nhiều runtime hiệu năng cao & ngôn ngữ | **Out-of-band** theo từng Page 64 KB | Free-list sharding per-page; chế độ *Secure Mode* bật mã hóa con trỏ free-list bằng khóa ngẫu nhiên theo trang, xáo trộn thứ tự cấp phát, và chèn Guard Page `PROT_NONE` ngăn tràn xuyên trang |
| **`PartitionAlloc`** | Chromium / Chrome, Electron, PDFium | **Out-of-band** + **Phân vùng theo Kiểu (Type-Isolated Partitions)** | Tách vật lý các đối tượng nhạy cảm (DOM nodes, mảng bộ đệm, chuỗi) sang các vùng nhớ riêng biệt nhằm chặn tấn công UAF xuyên kiểu; tích hợp **MiraclePtr (`raw_ptr<T>`)** giữ cách ly (quarantine) vùng nhớ khi vẫn còn con trỏ treo |
| **`Scudo`** (LLVM) | Mặc định trên **Android 11–16+**, Fuchsia | **Tách Primary/Secondary + Checksum Header** | Header 8-byte được băm CRC32 kèm khóa bí mật ngẫu nhiên (phát hiện tức thì nếu bị tràn sửa); xáo trộn ngẫu nhiên các khối trong vùng Primary; hỗ trợ cách ly (Quarantine) và tích hợp gốc **ARM MTE** |

Dù `ptmalloc2` vẫn là xương sống của Linux user-space vì tính tương thích ngược tuyệt đối với hàng triệu tệp nhị phân ELF, việc nắm vững cả mô hình in-band của `ptmalloc2` lẫn mô hình out-of-band/partitioned của `jemalloc`/`PartitionAlloc`/`Scudo` là tiêu chuẩn bắt buộc của kỹ sư bảo mật hệ thống năm 2026.
:::
