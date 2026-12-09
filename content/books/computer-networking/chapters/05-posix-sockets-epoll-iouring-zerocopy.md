# Chương 5: POSIX Sockets, I/O Bất đồng bộ (`epoll` · `io_uring`) & Zero-Copy trong Nhân

Mọi giao thức tuyệt mỹ từ Chương 1 đến Chương 4 — Ethernet, IP, TCP, HTTP/3 — cuối cùng đều hội tụ về một câu hỏi thực dụng trên máy chủ: **Làm thế nào một tiến trình ứng dụng phục vụ đồng thời `100.000` kết nối (bài toán C10K → C10M) mà không làm CPU nghẹt thở vì chuyển ngữ cảnh và sao chép bộ nhớ?**

Nếu lập trình theo kiểu truyền thống (mỗi kết nối sinh một thread OS và gọi `read()`/`write()` đồng bộ), `100.000` thread sẽ ngốn hàng trăm megabyte đến gigabyte RAM chỉ cho call stack, làm bộ lập lịch nhân quay cuồng và lãng phí hàng tỷ chu kỳ CPU copy đi copy lại từng byte qua ranh giới User/Kernel. Chương này bóc tách đường dẫn dữ liệu bên trong nhân Linux: từ giao diện **POSIX Socket & hai hàng đợi `SYN`/`Accept`**, bước nhảy từ `select`/`poll` $O(N)$ sang **`epoll` Edge-Triggered**, mô hình vòng đệm chia sẻ **`io_uring`**, đến kỹ thuật truyền dữ liệu **Zero-Copy** bằng `sendfile`, `splice` và `MSG_ZEROCOPY`.

> **Tham chiếu chéo Hệ điều hành:** Khái niệm nền tảng về Bảng Bộ mô tả Tệp (*File Descriptor Table*), cơ chế ngủ/đánh thức tiến trình và chuyển ngữ cảnh User/Kernel đã được trình bày trong **OSTEP (`ostep`, Ch.01 & Ch.06)**. Chương này đi thẳng vào cấu trúc mạng của nhân Linux (`struct socket`, `sk_buff`, hàng đợi kết nối, `epoll` red-black tree, `io_uring` ring pointers và DMA scatter-gather).

---

## 5.1. POSIX Sockets, Cấu trúc Địa chỉ & Hai Hàng đợi `SYN` / `Accept`

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong triết lý UNIX *"Mọi thứ đều là tệp"*, một kết nối mạng cũng hiện diện trước ứng dụng dưới dạng một số nguyên **File Descriptor (`fd`)**. Tuy nhiên, khác với tệp tin trên đĩa mở bằng một chuỗi đường dẫn `"/etc/hosts"`, một socket mạng cần mô tả cặp `(Họ địa chỉ, IP, Cổng)` cho cả IPv4 lẫn IPv6. Hơn nữa, ở phía máy chủ, trước khi hàm `accept()` kịp trả về cho bạn một `conn_fd` mới, nhân Linux phải tự mình hoàn tất bắt tay 3 bước và giữ hàng loạt kết nối đang xếp hàng chờ bên trong hai hàng đợi riêng biệt.

### Lớp 2 — Giải phẫu `struct sockaddr`, `O_NONBLOCK` & Vòng đời Listen Backlog

Trong thư viện C POSIX (`<sys/socket.h>`, `<netinet/in.h>`), các cấu trúc địa chỉ sử dụng kỹ thuật **kế thừa thủ công kiểu C** (dùng trường đầu `sa_family` 2 byte để phân biệt loại cấu trúc):

```c
// Cấu trúc tổng quát 16 byte (dùng để ép kiểu tham số truyền vào bind/connect)
struct sockaddr {
    sa_family_t sa_family;      // AF_INET (2) hoặc AF_INET6 (10)
    char        sa_data[14];
};

// IPv4 (16 bytes) — MỌI TRƯỜNG PORT & IP ĐỀU PHẢI LÀ BIG-ENDIAN!
struct sockaddr_in {
    sa_family_t    sin_family;  // AF_INET
    in_port_t      sin_port;    // htons(443) -> 0xbb01 trên x86-64 little-endian!
    struct in_addr sin_addr;    // htonl() / inet_pton()
    unsigned char  sin_zero[8];
};

// Để viết code sạch hỗ trợ cả IPv4 và IPv6 (28 bytes), luôn khai báo sockaddr_storage (128B):
struct sockaddr_storage peer_addr;
```

Khi server gọi tuần tự `socket()` → `setsockopt(SO_REUSEADDR)` → `bind()` → `listen(listen_fd, backlog)`, nhân Linux thiết lập **hai hàng đợi tách biệt** cho riêng `listen_fd` đó:

```text
  Client gửi SYN ──▶ [ 1. SYN Queue (Half-Open: SYN_RCVD) ] ──(Nhận ACK bước 3)──▶ [ 2. Accept Queue (ESTABLISHED) ] ──▶ accept4()
                      Giới hạn: tcp_max_syn_backlog                               Giới hạn: min(backlog, net.core.somaxconn)
                      (Có thể bỏ qua nếu bật SYN Cookies)                         (Tràn hàng đợi này => DROP ACK hoặc gửi RST!)
```

- **Tại sao server không chạm `FD` đã nhận `ACK` vẫn làm rớt kết nối?** Khi ứng dụng của bạn bận xử lý nặng không gọi `accept()` kịp, các kết nối đã bắt tay xong dồn ứ trong **Accept Queue**. Khi số lượng vượt ngưỡng `min(backlog, net.core.somaxconn)` (mặc định trên Linux mới là `4096`, bản cũ từng chỉ là **`128`**!), nhân Linux **mặc định lặng lẽ bỏ qua gói `ACK` bước 3** (`tcp_abort_on_overflow = 0`), khiến Client tưởng đã `ESTABLISHED` rồi gửi dữ liệu HTTP, trong khi Server giữ nguyên trạng thái `SYN_RCVD` gửi lại `SYN-ACK` gây treo kết nối hàng giây! Kiểm tra tràn hàng đợi này trên Linux bằng `nstat -az TcpExtListenOverflows` hoặc cột `Recv-Q` / `Send-Q` của lệnh `ss -lnt`.

#### Blocking vs Non-Blocking Socket (`O_NONBLOCK`)

Mặc định, `socket()` tạo ra **Blocking FD**: nếu bộ đệm nhận trong nhân (*Recv Buffer*) rỗng, lời gọi `recv()` sẽ đưa luồng của bạn vào giấc ngủ (*sleep*), kích hoạt chuyển ngữ cảnh sang tiến trình khác cho tới khi card mạng nhận gói tin. Nếu bạn muốn một luồng duy nhất quản lý 50.000 socket, bạn **tuyệt đối không thể để luồng đó bị ngủ chết trên một socket bất kỳ**.
Bằng cách truyền `SOCK_NONBLOCK | SOCK_CLOEXEC` vào `socket()` hoặc `accept4()`, mọi lời gọi I/O trở thành **Non-Blocking**:
- `recv()`: Nếu chưa có dữ liệu trong nhân, lập tức trả về `-1` với `errno == EAGAIN` (hoặc `EWOULDBLOCK`).
- `send()`: Nếu `Send Buffer` của socket đầy (bên nhận báo `Zero Window` hoặc đường truyền nghẽn), `send()` ghi được bao nhiêu byte còn chỗ thì trả về bấy nhiêu (Partial Write!), hoặc trả `-1` với `errno == EAGAIN` nếu đầy cứng 100%.
- `connect()`: Trả về ngay `-1` với `errno == EINPROGRESS` trong lúc gói `SYN` đang bay trên mạng; ta dùng `epoll` theo dõi sự kiện ghi (`EPOLLOUT`) và gọi `getsockopt(fd, SOL_SOCKET, SO_ERROR, ...)` để biết bắt tay thành công hay thất bại!

---

## 5.2. Từ `select`/`poll` O(N) đến `epoll` (`LT` vs `ET` & `EPOLLONESHOT`)

### Lớp 1 — Bài toán & Trực giác Thực tế

Khi có `10.000` kết nối non-blocking mở đồng thời nhưng mỗi giây chỉ có `50` kết nối thực sự phát sinh dữ liệu, vòng lặp ngây thơ tự hỏi từng kết nối (`while` lặp 10.000 lần `recv()`) sẽ đốt cháy 100% CPU vô ích (*Busy Polling*). Ta cần nhân hệ điều hành làm người gác cổng: *"Tôi đưa cho nhân danh sách 10.000 socket; hãy đánh thức tôi dậy **chỉ khi** có ít nhất một socket sẵn sàng đọc/ghi, và chỉ đưa tôi danh sách những socket đang sẵn sàng đó!"*

### Lớp 2 — Giải phẫu `select`/`poll` vs Cấu trúc Cây Đỏ-Đen của `epoll`

Lý do **`select` (1983)** và **`poll` (1986)** sụp đổ ở quy mô lớn (C10K) không nằm ở việc chúng blocking hay non-blocking, mà nằm ở **kiến trúc API phi trạng thái (stateless)**:

| Tiêu chí | `select()` | `poll()` | `epoll()` (Linux 2.6+) |
| :--- | :--- | :--- | :--- |
| **Giới hạn số FD** | Cứng **`FD_SETSIZE = 1024`** (tràn mảng bitmask nếu FD >= 1024!) | Không giới hạn (mảng `struct pollfd[]`) | Không giới hạn (tới `ulimit -n` / `fs.nr_open`) |
| **Chi phí mỗi vòng lặp** | **$O(N)$ Copy + $O(N)$ Scan:** Copy cả 3 bitmask từ User→Kernel, nhân quét toàn bộ từ `0` đến `max_fd + 1`, rồi User lại lặp quét lại cả bitmask! | **$O(N)$ Copy + $O(N)$ Scan:** Copy nguyên mảng 10.000 `pollfd` (~80 KB) qua ranh giới User/Kernel mỗi lần gọi, nhân quét sạch từng phần tử! | **Đăng ký 1 lần, Nhận về $O(K)$:** Nhân lưu sẵn trong cấu trúc **Red-Black Tree (`rbr`)** ($O(\log N)$ khi `epoll_ctl`), `epoll_wait` chỉ copy đúng **$K$ sự kiện sẵn sàng** từ danh sách liên kết **`rdllist`**! |
| **Độ phức tạp với 100k FD, 50 active** | Gãy (vượt 1024) | Chậm thảm hại (quét 100.000 mục liên tục) | Nhanh tức thì (chỉ chạm đúng 50 mục trong `rdllist`) |

Bên trong nhân Linux (`fs/eventpoll.c`), một `epoll_fd` duy nhất quản lý hai cấu trúc dữ liệu vàng:
1. **Cây Đỏ-Đen (`rbr` — Red-Black Tree):** Lưu toàn bộ `epitem` được đăng ký qua `epoll_ctl(EPOLL_CTL_ADD/MOD/DEL)`. Khi bạn đăng ký 100.000 socket, nó nằm yên trong RAM của nhân — không bao giờ phải copy lại ở `epoll_wait`! Đồng thời nhân gắn một hàm callback (`ep_poll_callback`) vào hàng đợi chờ (`wait_queue`) của từng `struct sock` tương ứng.
2. **Danh sách Sẵn sàng (`rdllist` — Doubly Linked List):** Ngay khoảnh khắc card mạng nhận dữ liệu đẩy vào `sk_buff` của một socket, ngắt mềm `NET_RX_SOFTIRQ` chạy `ep_poll_callback` móc `epitem` của socket đó vào `rdllist` và đánh thức tiến trình đang ngủ ở `epoll_wait()`. Khi thức dậy, `epoll_wait` chỉ việc quét danh sách `rdllist` dài đúng $K$ phần tử và trả về User-space!

#### Level-Triggered (`LT`) vs Edge-Triggered (`EPOLLET`) & Cạm bẫy Starvation

`epoll` hỗ trợ hai chế độ kích hoạt hoàn toàn khác biệt, và hiểu sai chế độ **`EPOLLET`** là nguyên nhân gây bug treo kết nối số 1 khi viết server C/Rust/Go:

:::concept Cơ chế Sống còn: Level-Triggered (`LT`) vs Edge-Triggered (`EPOLLET`)
Giả sử phía Client gửi **`6.000 byte`** tới Server, còn vòng lặp Server cấp buffer đọc mỗi lần chỉ dài **`4.096 byte`**:
1. **Chế độ Mặc định — Level-Triggered (`LT`):** Nhân kiểm tra *"Trạng thái hiện tại: `Recv Buffer` của socket có đang còn dữ liệu (> 0 byte) hay không?"*.
   - Lượt `epoll_wait()` 1: Trả về `fd` sẵn sàng đọc. App gọi `read(fd, buf, 4096)` đọc được `4096` byte; trong nhân vẫn còn **`1904 byte`** chưa đọc!
   - Lượt `epoll_wait()` 2: Vì mức dữ liệu trong buffer **vẫn > 0**, nhân lập tức đưa `fd` vào `rdllist` và **báo lại lần nữa** cho App đọc nốt `1904` byte! An toàn tuyệt đối, khó bỏ sót dữ liệu, nhưng dễ sinh nhiều lượt `epoll_wait` thừa nếu chưa kịp xử lý.
2. **Chế độ Hiệu năng cao — Edge-Triggered (`EPOLLET`):** Nhân chỉ đẩy `fd` vào `rdllist` **ĐÚNG MỘT LẦN DUY NHẤT** tại thời điểm có **sự chuyển đổi trạng thái (edge)** (tức là khi có gói tin mới vừa từ mạng tới `Recv Buffer`, chuyển từ rỗng sang có dữ liệu hoặc tăng thêm)!
   - **Cạm bẫy Starvation Chết người:** Nếu ở lượt `epoll_wait()` 1, App chỉ gọi `read(fd, buf, 4096)` **đúng 1 lần** rồi quay lại ngủ ở `epoll_wait()` mà không đọc nốt `1904` byte còn sót lại trong nhân: **App sẽ NGỦ VĨNH VIỄN không bao giờ nhận được thông báo cho `1904` byte đó nữa** (trừ khi Client tình cờ gửi thêm gói mới)! Nếu Client đang chờ phản hồi cho đúng 6000 byte kia, hai bên rơi vào **Deadlock tuyệt đối**!
   - **Quy tắc Sắt của `EPOLLET`:** Khi `EPOLLET` đánh thức một `fd`: (a) `fd` **BẮT BUỘC phải là `O_NONBLOCK`**; (b) Bạn **BẮT BUỘC phải lặp `while ((n = read(...)) > 0)` (hoặc `accept4()` liên tiếp) cho đến khi `read()` trả về `-1` với `errno == EAGAIN`** mới được quay lại `epoll_wait()`!
3. **Phối hợp Đa luồng — `EPOLLONESHOT` & `EPOLLEXCLUSIVE`:**
   - Ngay cả khi dùng `EPOLLET`, nếu nhiều Worker Thread cùng gọi `epoll_wait()` trên một `epoll_fd` và dữ liệu mới bất ngờ tới giữa lúc Thread 1 đang xử lý `fd`, Thread 2 có thể bị đánh thức và **đọc trùng cùng một socket với Thread 1** làm rối loạn thứ tự byte! Cờ **`EPOLLONESHOT`** buộc nhân tự động vô hiệu hóa sự kiện cho `fd` đó sau lần trả về đầu tiên; Thread 1 sau khi đọc cạn tới `EAGAIN` sẽ chủ động kích hoạt lại bằng `epoll_ctl(EPOLL_CTL_MOD)`.
   - Khi nhiều tiến trình/thread dùng chung một `listen_fd` trên các `epoll_fd` riêng, cờ **`EPOLLEXCLUSIVE`** (hoặc dùng `SO_REUSEPORT` mỗi thread một socket riêng!) ngăn nhân đánh thức toàn bộ hàng chục thread chỉ để phục vụ **1 kết nối mới** (*Thundering Herd*).
:::

Dưới đây là khung mã C chuẩn xác minh họa vòng lặp `epoll` **Edge-Triggered + Non-Blocking + Drain-to-EAGAIN** hoàn chỉnh:

```c
// Biên dịch: gcc -Wall -Wextra -O2 epoll_et_echo.c -o epoll_et_echo
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <stdio.h>
#include <sys/epoll.h>
#include <sys/socket.h>
#include <unistd.h>

static void set_nonblock(int fd) {
    int flags = fcntl(fd, F_GETFL, 0);
    fcntl(fd, F_SETFL, flags | O_NONBLOCK);
}

int main(void) {
    int lfd = socket(AF_INET, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    int opt = 1;
    setsockopt(lfd, SOL_SOCKET, SO_REUSEADDR, &opt, sizeof(opt));

    struct sockaddr_in addr = { .sin_family = AF_INET, .sin_port = htons(9090), .sin_addr.s_addr = htonl(INADDR_ANY) };
    bind(lfd, (struct sockaddr *)&addr, sizeof(addr));
    listen(lfd, 4096);

    int ep = epoll_create1(EPOLL_CLOEXEC);
    struct epoll_event ev = { .events = EPOLLIN | EPOLLET, .data.fd = lfd }, events[128];
    epoll_ctl(ep, EPOLL_CTL_ADD, lfd, &ev);

    while (1) {
        int nfds = epoll_wait(ep, events, 128, -1);
        for (int i = 0; i < nfds; i++) {
            if (events[i].data.fd == lfd) {
                // Bắt buộc accept() cạn tới EAGAIN trong chế độ EPOLLET!
                while (1) {
                    int cfd = accept4(lfd, NULL, NULL, SOCK_NONBLOCK | SOCK_CLOEXEC);
                    if (cfd < 0) { if (errno == EAGAIN || errno == EWOULDBLOCK) break; else break; }
                    struct epoll_event cev = { .events = EPOLLIN | EPOLLET | EPOLLRDHUP, .data.fd = cfd };
                    epoll_ctl(ep, EPOLL_CTL_ADD, cfd, &cev);
                }
            } else {
                int cfd = events[i].data.fd;
                char buf[4096];
                // Bắt buộc read() cạn tới EAGAIN để tránh EPOLLET Starvation!
                while (1) {
                    ssize_t n = read(cfd, buf, sizeof(buf));
                    if (n > 0) {
                        write(cfd, buf, (size_t)n); // Thực tế cần xử lý partial write bằng Send Queue
                    } else if (n == 0 || (n < 0 && errno != EAGAIN && errno != EWOULDBLOCK)) {
                        close(cfd); break;
                    } else {
                        break; // EAGAIN: Đã hút sạch Recv Buffer trong nhân
                    }
                }
            }
        }
    }
}
```

---

## 5.3. `io_uring`: Vòng đệm Chia sẻ SQ/CQ & Giao thức Không Tốn Syscall

### Lớp 1 — Bài toán & Trực giác Thực tế

Ngay cả với `epoll`, bạn vẫn rơi vào mô hình **Reactor (Readiness-Based)**:
1. Gọi syscall `epoll_wait()` hỏi nhân *"Ai sẵn sàng?"* → chuyển ngữ cảnh lần 1.
2. Nhân trả về 500 `fd` sẵn sàng → App lặp gọi 500 lần syscall `recv()` hoặc `send()` để thực sự chuyển dữ liệu → **500 lần chuyển ngữ cảnh và kiểm tra quyền/Meltdown/Spectre mitigation** trong thời đại hậu-2018!
Ngoài ra, `epoll` hoàn toàn bất lực với tệp tin đĩa thông thường (tệp trên đĩa luôn báo "sẵn sàng" trong `epoll` nhưng `read()` đĩa vẫn chặn luồng nếu bị cache miss).

Năm 2019, Jens Axboe đưa **`io_uring`** vào nhân Linux 5.1 để tái thiết kế toàn bộ giao diện I/O theo mô hình **Proactor thực thụ (Completion-Based) dựa trên bộ nhớ chia sẻ**: thay vì gọi syscall cho từng thao tác mạng lẻ tẻ, ứng dụng và nhân dùng chung **hai băng chuyền vòng tròn (Ring Buffer)** đặt trong RAM!

### Lớp 2 — Giải phẫu SQ/CQ Ring Buffers, Con trỏ Head/Tail & Tính năng 2026

Khi gọi `io_uring_setup()`, nhân Linux cấp phát vùng nhớ liền mạch và ánh xạ (`mmap()`) thẳng vào không gian địa chỉ ảo của tiến trình User-Space:

```text
  USER-SPACE                              SHARED MEMORY (mmap)                 KERNEL-SPACE
  ┌─────────────────────┐                 ┌──────────────────────────┐         ┌──────────────────────┐
  │ 1. Điền SQE (64B):  │ ──(ghi tail)──▶ │  Submission Queue (SQ)   │ ──đọc─▶ │ 2. Thực thi bất đồng │
  │    OP_RECV / ACCEPT │                 │  [SQE0][SQE1]...[SQE_N]  │  head   │    bộ (DMA / Socket) │
  │    (không syscall!) │                 │  User->tail | Kernel->hd │         │                      │
  └─────────────────────┘                 └──────────────────────────┘         └──────────┬───────────┘
                                                                                          │ hoàn tất
  ┌─────────────────────┐                 ┌──────────────────────────┐                    ▼
  │ 4. Lấy kết quả (n): │ ◀──(đọc tail)── │  Completion Queue (CQ)   │ ◀──(ghi CQE 16B & tăng tail)
  │    cập nhật CQ head │                 │  [CQE0][CQE1]...[CQE_M]  │
  └─────────────────────┘                 └──────────────────────────┘
```

Cơ chế giao tiếp bằng **vòng đệm không khóa (Lock-Free Single-Producer/Single-Consumer Ring)** hoạt động vô cùng tinh gọn với bộ quy tắc con trỏ `head` / `tail` dùng hàng rào bộ nhớ (*memory barrier* `acquire`/`release`):
1. **Submission Queue (`SQ`):**
   - Mỗi mục **SQE (`struct io_uring_sqe`)** dài **`64 byte`**, mô tả mã thao tác (`IORING_OP_ACCEPT`, `IORING_OP_RECV`, `IORING_OP_SEND`, `IORING_OP_READ`), `fd`, địa chỉ buffer và `user_data` (con trỏ tới coroutine/state của bạn).
   - User-space ghi liên tiếp 100 SQE vào mảng SQ, tăng con trỏ **`SQ tail`** thêm `100` (chỉ là một phép cộng số nguyên trong RAM user-space — **0 syscall!**).
   - Chỉ gọi **đúng 1 lần syscall `io_uring_enter()`** để báo cho nhân thu hoạch cả lô 100 SQE đó (đồng thời có thể ngủ chờ luôn CQE). Thậm chí nếu bật cờ **`IORING_SETUP_SQPOLL`**, một luồng nhân chuyên dụng sẽ tự động quay quét `SQ tail` — giúp ứng dụng gửi I/O với **ĐÚNG `0` SYSCALL** ở tốc độ cao!
2. **Completion Queue (`CQ`):**
   - Khi gói tin mạng tới nơi hoặc gửi xong, nhân ghi một **CQE (`struct io_uring_cqe`)** dài **`16 byte`** (chứa `user_data` và `res` — số byte đọc/ghi được hoặc mã lỗi âm `-errno`) vào vị trí `CQ tail` rồi tăng **`CQ tail`**.
   - Ứng dụng chỉ cần đọc thẳng vùng nhớ user-space kiểm tra `cq_head != cq_tail` để thu hoạch kết quả mà **không tốn thêm bất kỳ syscall nào**!
3. **Ba Vũ khí Mạng của `io_uring` hiện đại (Linux 5.19–6.x):**
   - **Registered Files & Fixed Buffers (`IORING_REGISTER_BUFFERS`):** Ghim sẵn các vùng đệm RAM và bảng `fd` vào nhân một lần duy nhất lúc khởi động để bỏ qua chi phí tăng/giảm tham chiếu `fget()`/`fput()` và khóa trang nhớ trên mỗi gói tin.
   - **Provided Buffer Rings:** Thay vì phải cấp phát riêng 100.000 buffer `recv` cho 100.000 kết nối rảnh rỗi, ứng dụng nạp một kho buffer dùng chung cho nhân; chỉ khi nào socket nào có dữ liệu tới, nhân mới tự bốc một buffer rỗng từ vòng đó đổ dữ liệu vào và báo ID buffer qua CQE!
   - **Multishot Accept / Recv (`IORING_OP_ACCEPT` / `RECV` với `IORING_RECV_MULTISHOT`):** Chỉ cần nộp **đúng 1 SQE duy nhất**, nhân sẽ tự động bắn liên tiếp nhiều CQE mỗi khi có kết nối mới hoặc dữ liệu mới đổ về cho tới khi vòng buffer đầy, loại bỏ luôn công sức phải nộp lại SQE sau mỗi gói tin!

---

## 5.4. Đường dẫn Zero-Copy trong Nhân: `read+write` vs `sendfile` vs `splice` & `MSG_ZEROCOPY`

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy xét tác vụ kinh điển nhất của máy chủ Web, CDN hay Message Broker (như Nginx, Kafka): **đọc một tệp tĩnh `video.mp4` 100 MB từ ổ đĩa NVMe và gửi nguyên vẹn ra socket TCP tới người dùng mà không hề chỉnh sửa nội dung tệp đó**.

Nếu viết theo cách thông thường trong vòng lặp `read(file_fd, buf, 64KB)` rồi `write(sock_fd, buf, n)`, ứng dụng của bạn chẳng đụng một phép toán nào lên `buf`, thế nhưng CPU và bus bộ nhớ RAM vẫn phải **vận chuyển 100 MB đó tới 4 lần qua lại giữa ổ đĩa, nhân Linux, user-space và card mạng!** Ở đường truyền `40–100 Gbps`, 4 lần copy này ngốn cạn sạch băng thông RAM và bộ nhớ đệm L1/L2/L3 của CPU!

### Lớp 2 — Giải phẫu Đếm Số Lần Copy & Chuyển Ngữ cảnh

Hãy đặt 4 cơ chế truyền dữ liệu trên bàn mổ để đếm chính xác **số lần chuyển ngữ cảnh (Context Switches)**, **số lần sao chép qua DMA** và **số lần CPU phải copy bộ nhớ**:

```text
  1) TRUYỀN THỐNG: read(file_fd, buf) + write(sock_fd, buf)
     [Đĩa] ──(1. DMA)──▶ [Kernel Page Cache] ──(2. CPU Copy)──▶ [User Buffer]
                                                                       │ (3. CPU Copy)
     [NIC] ◀──(4. DMA)── [Kernel Socket Buffer (sk_buff)] ◀────────────┘
     => Tổng: 4 lần copy (2 DMA + 2 CPU Copy nóng!) | 4 lần Context Switch User<->Kernel

  2) SENDFILE (với Scatter-Gather NIC hỗ trợ NETIF_F_SG):
     [Đĩa] ──(1. DMA)──▶ [Kernel Page Cache] ──(Chỉ truyền con trỏ & độ dài!)──▶ [sk_buff]
                                 │                                                    │
                                 └───────────────────(2. DMA Gather)────────────────▶ [NIC]
     => Tổng: 2 lần DMA, 0 LẦN CPU COPY DỮ LIỆU! | 2 lần Context Switch (gọi 1 syscall sendfile)

  3) SPLICE (Hai FD bất kỳ qua đường ống Kernel Pipe nội bộ):
     [Socket A / File] ──▶ [Kernel Pipe (chỉ chuyển tham chiếu struct page*)] ──▶ [Socket B]
     => Tổng: 0 LẦN CPU COPY (chỉ tăng refcount trang nhớ Page Cache / sk_buff!)

  4) MSG_ZEROCOPY (Từ User-Space thẳng ra NIC — Linux 4.14+):
     [User Buffer (đã tạo sẵn dữ liệu động)] ──(Ghim trang RAM + DMA trực tiếp)──▶ [NIC]
     => Tổng: 0 LẦN CPU COPY từ User vào sk_buff! (Nhưng cần nghe MSG_ERRQUEUE!)
```

Đừng bỏ qua **những chi tiết kỹ thuật tinh tế** phân định ranh giới sử dụng giữa các cơ chế này:
1. **`sendfile(out_fd, in_fd, offset, count)`:**
   Hoàn hảo để gửi tệp tin tĩnh từ **Page Cache** ra **Socket**. Nhờ tính năng **Scatter-Gather DMA (`NETIF_F_SG`)** của card mạng hiện đại, `sk_buff` trong nhân không cần chứa bản sao byte tệp — nó chỉ giữ **một mảng con trỏ trỏ thẳng vào các trang bộ nhớ vật lý trong Page Cache** kèm `offset` và `length`; bộ điều khiển DMA trên NIC sẽ tự thu thập (*gather*) các mảnh từ Page Cache và đẩy thẳng ra dây mạng!
   - **Giới hạn chí mạng của `sendfile`:** Nếu bạn dùng **HTTPS/TLS trong User-Space** (OpenSSL chuẩn), `sendfile()` **KHÔNG thể mã hóa dữ liệu trước khi gửi**, nên máy chủ buộc phải đọc dữ liệu về user-space để mã hóa! *(Để cứu `sendfile` với HTTPS, nhân Linux từ bản 4.13+ trang bị **kTLS — Kernel TLS**: ứng dụng bắt tay TLS ở user-space rồi đẩy khóa phiên AES-GCM xuống nhân qua `setsockopt(SOL_TLS, TLS_TX)`, sau đó gọi `sendfile()` trực tiếp trên socket đã bật kTLS để nhân hoặc card mạng SmartNIC mã hóa phần cứng không copy qua user-space!)*
2. **`splice(fd_in, ..., fd_out, ..., len, flags)`:**
   Khắc phục giới hạn của `sendfile` (vốn yêu cầu một đầu phải là tệp hỗ trợ mmap/Page Cache) để nối trực tiếp **hai socket với nhau** (rất hữu ích cho **TCP Proxy / Load Balancer L4**) thông qua một ống dẫn `pipe` trung gian trong nhân mà chỉ truyền con trỏ `struct page*` không copy byte dữ liệu.
3. **`send(fd, buf, len, MSG_ZEROCOPY)`:**
   Giải quyết trường hợp ứng dụng tự sinh dữ liệu động trong RAM User-Space (ví dụ khung video, tensor AI, block dữ liệu DB lớn) muốn đẩy ra mạng mà không muốn nhân mất công copy từ User Buffer vào `sk_buff`. Bạn bật `setsockopt(fd, SOL_SOCKET, SO_ZEROCOPY, &one, sizeof(one))` rồi gọi `send(..., MSG_ZEROCOPY)`: nhân sẽ **ghim cứng (pin) các trang RAM user-space đó** để NIC đọc thẳng qua DMA.
   - **Cạm bẫy Phải Nhớ của `MSG_ZEROCOPY`:** Vì hàm `send()` trả về ngay lập tức trong khi NIC vẫn đang đọc DMA ngầm từ `buf`, **nếu bạn ghi đè hoặc `free(buf)` ngay sau `send()`, dữ liệu gửi ra mạng sẽ bị rách nát (data corruption)!** Ứng dụng bắt buộc phải đọc hàng đợi thông báo **`recvmsg(fd, &msg, MSG_ERRQUEUE)`** tìm bản ghi `SO_EE_ORIGIN_ZEROCOPY` để biết NIC đã hoàn tất truyền DMA tới số hiệu thông báo nào rồi mới được giải phóng `buf`! Do chi phí ghim trang (*page pinning*) và đọc thông báo `MSG_ERRQUEUE`, `MSG_ZEROCOPY` chỉ có lãi khi kích thước gói ghi **lớn hơn `~10 KB`** (thậm chí chậm hơn `memcpy` nếu gửi gói nhỏ vài trăm byte!).

Đoạn mã C dưới đây đối chiếu trực tiếp cách gọi **`sendfile()`** (0 CPU copy cho tệp tĩnh) với việc thu nhận thông báo hoàn tất DMA của **`MSG_ZEROCOPY`** qua `MSG_ERRQUEUE`:

```c
// 1. Gửi tệp tĩnh hoàn toàn trong nhân với sendfile() (0 CPU copy, 2 DMA pass)
off_t offset = 0;
ssize_t sent = sendfile(sock_fd, file_fd, &offset, file_size);

// 2. Gửi buffer động user-space bằng MSG_ZEROCOPY và chờ tín hiệu giải phóng từ NIC
int one = 1;
setsockopt(sock_fd, SOL_SOCKET, SO_ZEROCOPY, &one, sizeof(one));
send(sock_fd, large_buf, 65536, MSG_ZEROCOPY);
// Trước khi tái sử dụng/free(large_buf), kiểm tra hàng đợi lỗi MSG_ERRQUEUE:
struct msghdr msg = {0};
char cbuf[128];
msg.msg_control = cbuf;
msg.msg_controllen = sizeof(cbuf);
if (recvmsg(sock_fd, &msg, MSG_ERRQUEUE) >= 0) {
    // Đọc struct sock_extended_err (ee_origin == SO_EE_ORIGIN_ZEROCOPY) để lấy phạm vi ee_info..ee_data đã xong!
}
```

### Lớp 3 — Đánh giá 2026: Nên Chọn `epoll`, `io_uring`, hay `kTLS + sendfile`?

:::modern2026 Thực tế Kiến trúc I/O Nhân Linux Năm 2026: epoll vs io_uring vs kTLS | status=evolved
Bức tranh lựa chọn kiến trúc I/O mạng hiệu năng cao năm 2026 phân hóa theo đúng tính chất môi trường triển khai:
- **90% dịch vụ Web/API/Microservices (Go `netpoller`, Rust `tokio`, Nginx, Node.js `libuv`):** **`epoll` (`EPOLLET` / `kqueue` trên BSD/macOS)** vẫn là nền tảng ổn định, nhẹ nhàng và an toàn nhất; đặc biệt trong môi trường container Kubernetes nhiều bộ lọc `seccomp` mặc định vẫn khóa bớt hoặc kiểm soát chặt `io_uring` do lịch sử các lỗ hổng leo thang đặc quyền trong nhân liên quan đến bề mặt syscall phức tạp của `io_uring`.
- **Proxy, Storage Engine & Datapath Cực Đại (PostgreSQL 18+ AIO, Envoy/Pingora, ScyllaDB, TigerBeetle):** Trên hệ thống kiểm soát hoàn toàn kernel Linux 6.x+, **`io_uring` kết hợp Multishot Recv/Accept + Provided Buffer Rings + `IORING_OP_SEND_ZC` (Zero-Copy Send trên `io_uring`)** cắt giảm tới 25–40% chi phí CPU ở ngưỡng hàng triệu IOPS/RPS.
- **Máy chủ CDN / Video Streaming HTTPS:** Kết hợp **`kTLS` + `sendfile()`** (hoặc `io_uring` + `splice` + kTLS offload NIC) giữ mức CPU cực thấp khi phát trực tiếp nội dung mã hóa TLS 1.3 ở tốc độ hàng trăm Gbps trên một máy chủ đơn lẻ.
:::

---

### Tóm tắt Nhanh Chương 5
- **POSIX Socket & Queues:** Địa chỉ mạng luôn ở dạng **Big-Endian**; phía server luôn tách biệt **SYN Queue** và **Accept Queue (`min(backlog, somaxconn)`)**.
- **`epoll` vs `select`/`poll`:** `select` kẹt `1024 FD` và cùng `poll` chịu chi phí $O(N)$ copy/scan; `epoll` dùng **Red-Black Tree + Ready List** đạt $O(1)$ theo tập sự kiện sẵn sàng. Dùng **`EPOLLET`** bắt buộc phải kết hợp **`O_NONBLOCK` + đọc/accept cạn tới `EAGAIN`** và **`EPOLLONESHOT`** nếu đa luồng.
- **`io_uring`:** Chuyển sang mô hình Completion-Based qua **cặp vòng chia sẻ SQ (64B SQE) & CQ (16B CQE)**, triệt tiêu syscall bằng batching / `SQPOLL` và Multishot.
- **Zero-Copy:** `read+write` tốn **4 copies / 4 context switches**; `sendfile()` (với SG NIC + kTLS) giảm còn **2 DMA passes / 0 CPU copy**; `MSG_ZEROCOPY` cho buffer user-space lớn (`> 10 KB`) đòi hỏi đồng bộ hoàn tất DMA qua **`MSG_ERRQUEUE`**.
