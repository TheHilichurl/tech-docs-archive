# Chương 5: Đa luồng, Lệnh Nguyên tử Phần cứng & Thiết kế Khóa (Locks)

Trong bốn chương đầu của *Operating Systems: Three Easy Pieces (OSTEP)*, chúng ta đã giải phẫu trọn vẹn Trụ cột thứ nhất — **Ảo hóa (Virtualization)** — nơi hệ điều hành biến một CPU vật lý thành nhiều CPU ảo (thông qua tiến trình và lập lịch) và biến một mảng RAM hữu hạn thành các không gian địa chỉ riêng biệt (thông qua phân trang, TLB và hoán đổi). Bước sang Trụ cột thứ hai — **Đồng thời (Concurrency)** — chúng ta đối diện với một thực tại phức tạp hơn gấp bội: chuyện gì xảy ra khi **nhiều luồng thực thi hoạt động đan xen trong cùng một không gian địa chỉ chia sẻ**?

Chương 5 tổng hợp và giải phẫu trọn vẹn chiều sâu kỹ thuật của bốn chương kinh điển trong OSTEP — `threads-intro` (Chương 26), `threads-api` (Chương 27), `threads-locks` (Chương 28) và `threads-locks-usage` (Chương 29). Từ giải phẫu ở mức thanh ghi x86 nguyên nhân sinh ra *race condition*, giao diện chuẩn POSIX `pthread`, hành trình tiến hóa của cơ chế **Khóa (Locks)** từ tắt ngắt phần cứng, các lệnh nguyên tử **Test-And-Set**, **Compare-And-Swap**, **Load-Linked/Store-Conditional**, **Fetch-And-Add (Ticket Lock)**, cho đến sự can thiệp của nhân hệ điều hành bằng **`park`/`unpark`**, **Linux `futex`**, **Two-Phase Locks**, và nghệ thuật thiết kế các cấu trúc dữ liệu đồng thời có khả năng mở rộng trên máy đa lõi (**Sloppy Counters**, **Hand-over-Hand Linked List**, **Michael & Scott Concurrent Queue**, **Concurrent Hash Table**).

---

## 5.1. Trừu tượng hóa Luồng (Threads) & Căn nguyên của Hỗn loạn Đồng thời

### Luồng là gì? So sánh Tiến trình (Process) và Luồng (Thread)

Trong mô hình tiến trình kinh điển, mỗi chương trình đang chạy chỉ có **một điểm thực thi duy nhất** (một thanh ghi con trỏ lệnh `PC` — *Program Counter* duy nhất nạp và chạy từng lệnh tuần tự). Hệ điều hành mở rộng trừu tượng này bằng khái niệm **luồng (thread)**: một tiến trình đa luồng (*multi-threaded process*) sở hữu **nhiều điểm thực thi độc lập** (`PC` riêng) nhưng **dùng chung toàn bộ không gian địa chỉ ảo (address space)** và vì thế có thể truy cập trực tiếp vào cùng một vùng dữ liệu toàn cục và heap.

Xét về trạng thái thực thi, một luồng gần như tương đồng với một tiến trình:
- Mỗi luồng có bộ thanh ghi riêng (`PC`, thanh ghi đa dụng, con trỏ ngăn xếp `SP`) để thực hiện tính toán.
- Khi hệ điều hành chuyển CPU từ luồng `T1` sang luồng `T2` trên cùng một lõi vật lý, một phép **chuyển ngữ cảnh (context switch)** vẫn phải diễn ra: lưu trạng thái thanh ghi của `T1` vào **Khối Điều khiển Luồng (TCB — Thread Control Block)** của `T1` và khôi phục trạng thái của `T2` từ TCB của `T2` (tương tự PCB của tiến trình).
- **Khác biệt cốt lõi thứ nhất (Không đổi bảng trang)**: Vì `T1` và `T2` thuộc cùng một tiến trình, không gian địa chỉ ảo không hề thay đổi — nhân hệ điều hành **không cần chuyển đổi bảng trang (page table)** (ví dụ không cần nạp lại thanh ghi `CR3` trên x86-64 hay `satp` trên RISC-V), nhờ đó tránh được chi phí xả TLB tốn kém.
- **Khác biệt cốt lõi thứ hai (Đa ngăn xếp — Multi-Stack Layout)**: Trong tiến trình đơn luồng, toàn bộ không gian địa chỉ chỉ có một ngăn xếp (*stack*) duy nhất mọc ngược từ đỉnh xuống và một vùng *heap* mọc từ đáy lên. Trong tiến trình đa luồng, mỗi luồng có thể gọi chuỗi hàm riêng nên **mỗi luồng bắt buộc phải có một ngăn xếp riêng biệt** — lưu trữ biến cục bộ, tham số hàm và địa chỉ trả về (thường gọi là vùng lưu trữ cục bộ theo luồng — *thread-local storage*).

```text
  Tiến trình Đơn luồng (Single-Threaded)       Tiến trình Đa luồng (Multi-Threaded)
  ┌────────────────────────────────────┐       ┌────────────────────────────────────┐ 16 KB
  │               Stack                │       │             Stack (1)              │
  │                 ↓                  │       │                 ↓                  │
  ├────────────────────────────────────┤       ├────────────────────────────────────┤
  │                                    │       │              (free)                │
  │               (free)               │       ├────────────────────────────────────┤
  │                                    │       │             Stack (2)              │
  │                                    │       │                 ↓                  │
  ├────────────────────────────────────┤       ├────────────────────────────────────┤
  │                 ↑                  │       │              (free)                │
  │                Heap                │       ├────────────────────────────────────┤
  ├────────────────────────────────────┤       │                 ↑                  │
  │         Program Code (.text)       │       │                Heap                │
  └────────────────────────────────────┘ 0 KB  ├────────────────────────────────────┤
                                               │         Program Code (.text)       │
                                               └────────────────────────────────────┘ 0 KB
```

Bố cục nhiều ngăn xếp phá vỡ sự đối xứng đẹp đẽ ban đầu giữa *stack* và *heap* (vốn chỉ cạn kiệt khi cả hai chạm nhau). Tuy nhiên, trong thực tế điều này hiếm khi gây rắc rối vì phần lớn ngăn xếp luồng không cần kích thước lớn (trừ các thuật toán đệ quy quá sâu, nơi nguy cơ tràn ngăn xếp đè sang ngăn xếp luồng kế cận phải được chặn bằng *Guard Page*).

### Hai Lý do Cốt lõi để Sử dụng Đa luồng

OSTEP chỉ ra hai động lực kiến trúc nền tảng thúc đẩy lập trình đa luồng:

1. **Song song hóa tính toán (Parallelism)**: Giả sử bạn cần cộng hai mảng dữ liệu khổng lồ hoặc tăng giá trị từng phần tử trên máy tính đa lõi (*multiprocessor*). Trên một CPU duy nhất, tiến trình chỉ có thể chạy tuần tự. Trên hệ thống $P$ lõi CPU, chia dữ liệu thành $P$ phần và giao mỗi lõi một luồng (*thread per CPU*) cho phép tăng tốc độ thực thi gần tuyến tính theo số lõi.
2. **Che giấu độ trễ I/O chậm (Avoiding I/O Blocking / Overlapping I/O with Computation)**: Khi một chương trình gửi/nhận gói tin mạng, đọc đĩa tường minh, hoặc chịu một **lỗi trang (page fault)** ngầm phải nạp dữ liệu từ ổ cứng, luồng thực hiện thao tác đó sẽ rơi vào trạng thái bị chặn (*blocked*). Thay vì để cả chương trình đóng băng chờ I/O, bộ lập lịch có thể chuyển CPU sang chạy các luồng sẵn sàng (*ready*) khác trong cùng tiến trình để tính toán tiếp hoặc phát thêm yêu cầu I/O song song. Đây chính là lý do hầu hết máy chủ web, hệ quản trị cơ sở dữ liệu (DBMS) và hệ thống lưu trữ đều dựa vào đa luồng.

So với mô hình đa tiến trình (*multi-process*), đa luồng vượt trội khi các tác vụ cần chia sẻ cấu trúc dữ liệu lớn trong bộ nhớ mà không muốn chịu chi phí sao chép hoặc giao tiếp liên tiến trình (IPC). Ngược lại, đa tiến trình an toàn hơn cho các tác vụ tách biệt về logic và đòi hỏi cô lập lỗi (*fault isolation*).

### Khởi tạo Luồng & Tính Bất định của Bộ lập lịch

Xét ví dụ kinh điển `t0.c` trong OSTEP (Hình 26.2): luồng `main` tạo hai luồng `T1` (in `"A"`) và `T2` (in `"B"`), sau đó gọi `Pthread_join()` (hàm bọc kiểm tra mã lỗi của `pthread_join()`) để chờ cả hai hoàn tất trước khi in `"main: end"`:

```c
#include <stdio.h>
#include <assert.h>
#include <pthread.h>
#include "common_threads.h"

void *mythread(void *arg) {
    printf("%s\n", (char *) arg);
    return NULL;
}

int main(int argc, char *argv[]) {
    pthread_t p1, p2;
    printf("main: begin\n");
    Pthread_create(&p1, NULL, mythread, "A");
    Pthread_create(&p2, NULL, mythread, "B");
    Pthread_join(p1, NULL);
    Pthread_join(p2, NULL);
    printf("main: end\n");
    return 0;
}
```

Khác với lời gọi hàm thông thường (nơi hàm được gọi chạy ngay lập tức và trả về), `pthread_create()` chỉ sinh ra một thực thể thực thi độc lập mới rồi trao quyền định đoạt thời điểm chạy cho **bộ lập lịch của hệ điều hành (OS scheduler)**. Chính vì vậy, ngay cả chương trình cực đơn giản này cũng có ít nhất ba kịch bản thực thi hoàn toàn hợp lệ:
- **Kịch bản 1**: `main` tạo xong cả `T1` và `T2`, gọi `join(T1)` → bộ lập lịch chạy `T1` (in `"A"`), rồi chạy `T2` (in `"B"`), cuối cùng `main` in `"main: end"`.
- **Kịch bản 2**: Ngay khi `main` vừa tạo `T1`, bộ lập lịch lập tức chạy `T1` cho đến xong (in `"A"`) trước khi `main` kịp tạo `T2`; rồi chạy ngay `T2` (in `"B"`); hai lệnh `join` của `main` trả về ngay lập tức vì cả hai luồng đã kết thúc.
- **Kịch bản 3**: `main` tạo `T1` rồi `T2`, nhưng bộ lập lịch lại chọn chạy **`T2` trước `T1`** — kết quả in ra `"B"` trước `"A"` dù `T1` được tạo trước! Không bao giờ có sự bảo đảm nào rằng luồng tạo trước sẽ chạy trước.

### Thảm họa Dữ liệu Dùng chung & Giải phẫu Hợp ngữ x86

Mọi thứ trở nên nghiêm trọng thực sự khi nhiều luồng cùng cập nhật **biến dùng chung (shared data)**. Trong ví dụ `t1.c` (Hình 26.6), hai luồng `A` và `B` cùng cộng `1` vào biến toàn cục `static volatile int counter = 0;` đúng $10^7$ (10 triệu) lần mỗi luồng. Kết quả kỳ vọng tuyệt đối phải là `20000000`. Thế nhưng khi chạy thực tế — ngay cả trên **một lõi CPU duy nhất** — kết quả không những sai mà còn biến thiên hỗn loạn sau mỗi lần chạy:

```text
prompt> ./main
main: begin (counter = 0)
A: begin
B: begin
A: done
B: done
main: done with both (counter = 19345221)

prompt> ./main
main: begin (counter = 0)
A: begin
B: begin
A: done
B: done
main: done with both (counter = 19221041)
```

Để giải mã bí ẩn "máy tính không còn tất định" này, OSTEP hướng dẫn dùng trình dịch ngược **`objdump -d main`** soi trực tiếp mã máy x86 do trình biên dịch sinh ra cho câu lệnh tưởng chừng nguyên tử `counter = counter + 1;`. Giả sử `counter` nằm ở địa chỉ `0x8049a1c` và đoạn mã nạp tại địa chỉ `100`:

```x86
100: mov  0x8049a1c, %eax    ; (5 byte) Đọc giá trị counter từ RAM vào thanh ghi %eax
105: add  $0x1, %eax         ; (3 byte) Cộng 1 vào thanh ghi %eax cục bộ của luồng
108: mov  %eax, 0x8049a1c    ; (5 byte) Ghi giá trị mới từ %eax ngược trở lại RAM
```

Câu lệnh C một dòng thực chất là **chuỗi 3 lệnh máy Load–Modify–Store tách rời**! Nếu một **ngắt bộ định thời (timer interrupt)** xảy ra đúng lúc `Thread 1` vừa thực thi xong lệnh tại địa chỉ `105` (khi `counter = 50`), hệ điều hành sẽ lưu toàn bộ ngữ cảnh (kể cả `%eax = 51` và `PC = 108`) vào TCB của `Thread 1` và chuyển sang `Thread 2`:

```text
  Thời điểm / Hành động                     Thread 1         Thread 2         PC    %eax   counter
  ──────────────────────────────────────  ───────────────  ───────────────  ─────  ──────  ───────
  Trước khi vào vùng găng                                                    100      0       50
  T1 chạy: mov 0x8049a1c, %eax            [Đọc 50]                           105     50       50
  T1 chạy: add $0x1, %eax                 [%eax = 51]                        108     51       50
  *** TIMER INTERRUPT ***                 [Lưu TCB T1]     [Nạp TCB T2]      100      0       50
  T2 chạy: mov 0x8049a1c, %eax                             [Đọc vẫn là 50!]  105     50       50
  T2 chạy: add $0x1, %eax                                  [%eax = 51]       108     51       50
  T2 chạy: mov %eax, 0x8049a1c                             [Ghi 51 vào RAM]  113     51       51
  *** TIMER INTERRUPT ***                 [Nạp TCB T1]     [Lưu TCB T2]      108     51       51
  T1 chạy: mov %eax, 0x8049a1c            [Ghi ĐÈ 51!]                       113     51       51
```

Cả hai luồng đều đã thực thi trọn vẹn lệnh tăng `counter`, nhưng giá trị cuối cùng trong RAM chỉ là **`51` thay vì `52`** — một phép cập nhật đã bị xóa sổ hoàn toàn (**lost update**).

### Bốn Khái niệm Nền tảng của Dijkstra & Ước muốn về Tính Nguyên tử

Từ hiện tượng trên, Edsger W. Dijkstra (trong công trình tiên phong *Cooperating Sequential Processes*, 1965–1968) đã định hình bốn thuật ngữ trụ cột của toàn bộ ngành khoa học đồng thời:

1. **Vùng găng (Critical Section)**: Một đoạn mã truy cập vào tài nguyên dùng chung (biến toàn cục, danh sách liên kết, bảng trang, inode...) và tuyệt đối không được phép để nhiều hơn một luồng thực thi đồng thời.
2. **Điều kiện tranh chấp (Race Condition / Data Race)**: Tình huống phát sinh khi nhiều luồng cùng tiến vào vùng găng gần như cùng lúc và cố gắng cập nhật dữ liệu dùng chung, khiến kết quả phụ thuộc vào nhịp đan xen (*timing*) ngẫu nhiên của bộ lập lịch.
3. **Chương trình Bất định (Indeterminate Program)**: Chương trình tồn tại ít nhất một *race condition*, dẫn đến đầu ra thay đổi khó lường giữa các lần chạy thay vì tất định (*deterministic*).
4. **Loại trừ Tương hỗ (Mutual Exclusion)**: Tính chất bảo đảm rằng tại mọi thời điểm chỉ duy nhất một luồng được phép hiện diện trong vùng găng, qua đó loại bỏ *race condition* và khôi phục tính tất định.

Lý tưởng nhất, ta ước gì phần cứng có một "siêu lệnh nguyên tử" như `memory-add 0x8049a1c, $0x1` thực hiện toàn bộ chuỗi đọc–cộng–ghi trong một đơn vị không thể bị cắt ngang (*all or nothing* — hoặc chạy trọn vẹn, hoặc chưa chạy gì cả). Tuy nhiên, tập lệnh phần cứng không thể cung cấp siêu lệnh cho mọi cấu trúc dữ liệu tùy biến (không ai chế tạo lệnh CPU *"cập nhật nguyên tử cây B-Tree"*!). Vì vậy, thiết kế hệ thống hiện đại đi theo hướng tổng quát: **phần cứng cung cấp một tập nhỏ các lệnh nguyên tử nền tảng, kết hợp với hỗ trợ lập lịch từ hệ điều hành, để xây dựng các nguyên thủy đồng bộ hóa (synchronization primitives)** phục vụ cho hai nhu cầu phổ quát:
- **Tính nguyên tử cho vùng găng** → Giải quyết bằng **Khóa (Locks)** (Chương này).
- **Chờ đợi và đánh thức giữa các luồng** (*waiting for another*, ví dụ chờ I/O hoàn tất hay chờ dữ liệu vào hàng đợi) → Giải quyết bằng **Biến điều kiện (Condition Variables)** và **Semaphore** (Chương 6).

---

## 5.2. Giao diện Lập trình Luồng POSIX (`pthread`) & Những Cạm bẫy Thực chiến

Chương 27 (*Interlude: Thread API*) giới thiệu bộ giao diện chuẩn POSIX Threads (`<pthread.h>`, biên dịch kèm cờ `-pthread` với `gcc -o main main.c -Wall -pthread`). Dù có hơn 100 hàm trong `man -k pthread`, phần cốt lõi xoay quanh bốn nhóm API sau:

### 1. Khởi tạo (`pthread_create`) & Thu dọn (`pthread_join`)

```c
int pthread_create(pthread_t *thread,
                   const pthread_attr_t *attr,
                   void *(*start_routine)(void *),
                   void *arg);

int pthread_join(pthread_t thread, void **value_ptr);
```

- `thread`: Con trỏ tới định danh luồng `pthread_t` dùng để tương tác về sau (như `join`).
- `attr`: Thuộc tính tùy chọn (kích thước stack, độ ưu tiên lập lịch — khởi tạo qua `pthread_attr_init()`; thông thường truyền `NULL` để dùng mặc định).
- `start_routine` và `arg`: Con trỏ hàm nhận đúng một tham số `void *` và trả về `void *`. Việc sử dụng con trỏ tổng quát `void *` cho phép truyền/nhận bất kỳ kiểu dữ liệu nào (thường bằng cách đóng gói nhiều trường vào một `struct` hoặc ép kiểu trực tiếp một số nguyên `long long int` nếu chỉ có một giá trị đơn).

**Cạm bẫy kinh điển — Con trỏ lơ lửng trên Stack của Luồng Con**:
Một lỗi cực kỳ nguy hiểm mà lập trình viên C hay mắc phải khi trả kết quả về cho `pthread_join()` là trả về địa chỉ của một biến cục bộ nằm trên ngăn xếp của luồng con:

```c
void *mythread(void *arg) {
    myret_t oops;           // CẤP PHÁT TRÊN STACK: LỖI NGHIÊM TRỌNG!
    oops.x = 1;
    oops.y = 2;
    return (void *) &oops;  // Ngay khi return, stack frame của luồng bị thu hồi!
}
```

Khi `mythread` kết thúc, toàn bộ ngăn xếp của nó bị giải phóng. Luồng cha gọi `pthread_join()` nhận về một **dangling pointer** trỏ vào vùng nhớ đã chết, dẫn tới đọc rác hoặc lỗi phân đoạn (*segmentation fault*). Cách làm đúng bắt buộc phải cấp phát kết quả trả về trên **heap** bằng `malloc()` (và luồng cha chịu trách nhiệm gọi `free()` sau khi `join`), hoặc trả giá trị vô hướng ép kiểu trực tiếp sang `void *` (như `return (void *) (value + 1);`).

Ngoài ra, không phải mọi chương trình đa luồng đều dùng `pthread_join()`: một máy chủ web đa luồng thường khởi tạo một nhóm luồng công nhân (*worker thread pool*) sống suốt vòng đời dịch vụ để xử lý yêu cầu vô tận. Ngược lại, các tác vụ tính toán song song theo pha luôn dùng `join` để đồng bộ rào cản trước khi sang pha kế tiếp.

### 2. Khóa Loại trừ Tương hỗ (`pthread_mutex_t`)

```c
pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;   // Khởi tạo tĩnh
// Hoặc khởi tạo động:
int rc = pthread_mutex_init(&lock, NULL);
assert(rc == 0);

Pthread_mutex_lock(&lock);    // Hàm bọc (wrapper) kiểm tra assert(rc == 0)
balance = balance + 1;
Pthread_mutex_unlock(&lock);

pthread_mutex_destroy(&lock); // Giải phóng tài nguyên khóa khi không còn dùng
```

OSTEP nhấn mạnh **hai lỗi phổ biến** khi dùng `pthread_mutex_t`:
1. **Quên khởi tạo khóa**: Khai báo `pthread_mutex_t lock;` mà không gán `PTHREAD_MUTEX_INITIALIZER` hoặc gọi `pthread_mutex_init()` sẽ khiến trạng thái nội bộ của khóa chứa byte rác, gây hành vi hỗn loạn.
2. **Bỏ qua mã lỗi trả về**: Mọi lời gọi thư viện POSIX đều có thể thất bại. Nếu `pthread_mutex_lock()` trả về lỗi mà chương trình phớt lờ, nhiều luồng sẽ âm thầm chui vào cùng vùng găng! Do đó, mã sản xuất phải xử lý mã lỗi, còn mã giảng dạy tối thiểu phải dùng hàm bọc (*wrapper* theo phong cách Stevens) có `assert(rc == 0)`.

POSIX cũng cung cấp hai biến thể bổ trợ là `pthread_mutex_trylock()` (trả về lỗi ngay lập tức nếu khóa đang bận thay vì chặn) và `pthread_mutex_timedlock()` (chờ tối đa tới mốc thời gian tuyệt đối `abs_timeout`). Thông thường nên tránh dùng chúng trừ những kịch bản đặc thù như phá vỡ *deadlock* (xem Chương 6).

### 3. Biến Điều kiện (`pthread_cond_t`) & Hiểm họa của "Ad Hoc Synchronization"

Để một luồng ngủ chờ tín hiệu từ luồng khác, POSIX cung cấp cặp hàm luôn gắn liền với một mutex:

```c
// Luồng chờ (Waiter)
Pthread_mutex_lock(&lock);
while (ready == 0)                     // LUÔN dùng while, KHÔNG dùng if!
    Pthread_cond_wait(&cond, &lock);   // Nhả lock + ngủ nguyên tử; tỉnh dậy tự chiếm lại lock
Pthread_mutex_unlock(&lock);

// Luồng báo hiệu (Signaler)
Pthread_mutex_lock(&lock);
ready = 1;
Pthread_cond_signal(&cond);
Pthread_mutex_unlock(&lock);
```

Tại sao không dùng một biến cờ đơn giản như `while (ready == 0) ;` ở bên chờ và `ready = 1;` ở bên báo? OSTEP cảnh báo mạnh mẽ **tuyệt đối không dùng đồng bộ tự chế (ad hoc synchronization)** vì hai lý do: thứ nhất, quay chờ (*spin*) đốt sạch chu kỳ CPU; thứ hai, nghiên cứu thực nghiệm của Xiong et al. (OSDI 2010, *"Ad Hoc Synchronization Considered Harmful"*) chứng minh **gần 50% các đoạn mã tự đồng bộ bằng cờ trong phần mềm thực tế đều chứa lỗi** (từ lỗi treo vĩnh viễn do trình biên dịch cache biến vào thanh ghi cho tới *race condition* vi tế dưới mô hình bộ nhớ yếu).

### Tám Nguyên tắc Vàng Khi Lập trình với Thread API

1. **Giữ thiết kế đơn giản hết mức**: Logic khóa/tín hiệu càng rắc rối càng dễ sinh lỗi đồng thời.
2. **Tối thiểu hóa tương tác giữa các luồng**: Giảm tối đa số điểm chia sẻ trạng thái và tuân thủ các mẫu đã được kiểm chứng.
3. **Luôn khởi tạo khóa và biến điều kiện** trước khi sử dụng.
4. **Luôn kiểm tra mã trả về** của mọi hàm `pthread_*`.
5. **Cẩn trọng tuyệt đối với tham số và giá trị trả về**: Không truyền tham chiếu tới biến trên stack có vòng đời ngắn hơn luồng nhận.
6. **Ghi nhớ mỗi luồng có stack riêng**: Muốn chia sẻ dữ liệu giữa các luồng, dữ liệu phải nằm trên heap hoặc vùng tĩnh toàn cục.
7. **Luôn dùng Condition Variable để gửi tín hiệu**, không dùng biến cờ spin tự chế.
8. **Sử dụng công cụ kiểm tra tự động**: Tận dụng `valgrind --tool=helgrind` (hoặc ThreadSanitizer) và đọc kỹ trang hướng dẫn `man pthread_*`.

---

## 5.3. Kiến trúc Xây dựng Khóa (Building Locks): Từ Phần cứng tới Nhân Hệ điều hành

Một **khóa (lock)** về bản chất là một biến trạng thái nắm giữ một trong hai giá trị: **rảnh (available / unlocked / free)** hoặc **đang bị giữ (acquired / locked / held)** bởi đúng một luồng chủ sở hữu (*owner*). Việc tách biệt nhiều biến khóa cho từng cấu trúc dữ liệu khác nhau (chiến lược **khóa hạt mịn — fine-grained locking**) cho phép tăng mức độ song song so với việc dùng một khóa khổng lồ cho toàn chương trình (**khóa hạt thô — coarse-grained locking**).

Trước khi thiết kế bất kỳ cơ chế khóa nào, OSTEP thiết lập **ba tiêu chí đánh giá chuẩn mực**:
1. **Loại trừ tương hỗ (Mutual Exclusion / Correctness)**: Khóa có thực sự ngăn được nhiều luồng cùng bước vào vùng găng không?
2. **Tính công bằng (Fairness)**: Mọi luồng cùng tranh chấp có cơ hội công bằng để chiếm khóa khi nó rảnh không, hay có luồng bị **bỏ đói (starvation)** chờ đợi vô thời hạn?
3. **Hiệu năng (Performance)**: Chi phí phụ trội (*overhead*) của khóa ra sao trong 3 kịch bản: (a) không có tranh chấp (*no contention* — 1 luồng chạy), (b) nhiều luồng tranh chấp trên **1 CPU**, và (c) nhiều luồng tranh chấp trên **đa CPU**?

Hãy đi theo đúng lộ trình tiến hóa lịch sử mà OSTEP vạch ra để xây dựng một khóa hoàn chỉnh!

### Nỗ lực 1: Tắt Ngắt Phần cứng (Controlling Interrupts)

Giải pháp sơ khai nhất trên hệ thống đơn lõi là tắt toàn bộ ngắt phần cứng khi vào vùng găng và bật lại khi thoát:

```c
void lock()   { DisableInterrupts(); }
void unlock() { EnableInterrupts();  }
```

Cách này cực kỳ đơn giản nhưng sụp đổ trước **bốn nhược điểm chí tử**:
- **Rủi ro tin cậy đặc quyền**: Tắt/bật ngắt là thao tác đặc quyền (*privileged operation*). Nếu cho phép ứng dụng người dùng gọi tùy ý, một tiến trình tham lam có thể gọi `lock()` ngay lúc mở đầu để độc chiếm CPU, hoặc tệ hơn, một ứng dụng lỗi rơi vào vòng lặp vô hạn khi đang giữ khóa sẽ khiến hệ điều hành **mất quyền kiểm soát vĩnh viễn** (chỉ còn cách khởi động lại máy).
- **Hoàn toàn thất bại trên hệ đa lõi (Multiprocessors)**: Tắt ngắt trên CPU 0 không hề ngăn được một luồng đang chạy trên CPU 1 cùng bước vào vùng găng!
- **Nguy cơ đánh mất ngắt thiết bị (Lost Interrupts)**: Tắt ngắt quá lâu khiến CPU bỏ lỡ tín hiệu ngắt quan trọng (ví dụ ổ đĩa báo đã đọc xong dữ liệu), làm tiến trình chờ I/O bị treo vĩnh viễn.
- **Kém hiệu năng**: Các lệnh che mặt nạ ngắt thực thi chậm hơn đáng kể so với lệnh thông thường trên vi kiến trúc CPU hiện đại.

Vì vậy, tắt ngắt ngày nay chỉ được sử dụng trong phạm vi cực hẹp **bên trong chính nhân hệ điều hành** (nơi nhân tự tin tưởng mình) để đồng bộ giữa mã nhân và trình xử lý ngắt trên cùng một lõi.

### Nỗ lực 2: Dùng Biến Cờ Load/Store Thuần (Thất bại) & Góc nhìn Dekker/Peterson

Nếu không tắt ngắt, ta thử dùng một biến nguyên `flag` (`0` = rảnh, `1` = bận) với lệnh đọc/ghi bộ nhớ thông thường:

```c
typedef struct __lock_t { int flag; } lock_t;

void lock(lock_t *mutex) {
    while (mutex->flag == 1)  // TEST cờ (Load)
        ;                     // spin-wait
    mutex->flag = 1;          // SET cờ (Store)
}
void unlock(lock_t *mutex) { mutex->flag = 0; }
```

Thiết kế này **thất bại cả về tính đúng đắn lẫn hiệu năng**:
- **Lỗi loại trừ tương hỗ**: Dưới kịch bản "Bộ lập lịch Ác ý" (*Malicious Scheduler*), `Thread 1` kiểm tra thấy `flag == 0` rồi bị ngắt **ngay trước dòng `flag = 1`**. `Thread 2` chạy vào, cũng thấy `flag == 0`, đặt `flag = 1` và vào vùng găng. Khi `Thread 1` chạy lại, nó tiếp tục đặt `flag = 1` và **cùng bước vào vùng găng**!
- **Lỗi hiệu năng (Spin-waiting)**: Vòng lặp chờ bận (*spin-wait*) đốt sạch chu kỳ CPU một cách vô ích — đặc biệt tai hại trên máy đơn lõi vì luồng đang giữ khóa không thể chạy tiếp để nhả khóa cho đến khi hết lát cắt thời gian (*time slice*) của luồng đang quay!

> **Bên lề lịch sử — Thuật toán Dekker (1965) & Peterson (1981)**: Về lý thuyết, hai thuật toán nổi tiếng này giải quyết loại trừ tương hỗ cho 2 luồng chỉ bằng `load`/`store` thông thường nhờ mảng ý định `flag[2]` và biến nhường lượt `turn` (`flag[self] = 1; turn = 1 - self; while (flag[1-self] == 1 && turn == 1 - self);`). Tuy nhiên, như OSTEP thẳng thắn chỉ ra, các thuật toán thuần phần mềm này đã rơi vào "sọt rác lịch sử" trên phần cứng hiện đại: các bộ xử lý có **mô hình bộ nhớ yếu (relaxed memory consistency)** và **bộ đệm ghi (store buffer)** tự ý đảo thứ tự cặp lệnh ghi `flag[self]=1` và đọc `flag[1-self]`, làm sụp đổ hoàn toàn tính loại trừ tương hỗ nếu không chèn rào cản bộ nhớ phần cứng đắt đỏ!

### Nỗ lực 3: Spinlock với Lệnh Nguyên tử `Test-And-Set` (Atomic Exchange)

Để giải quyết triệt để lỗi tách rời giữa `TEST` và `SET`, phần cứng CPU (từ chiếc Burroughs B5000 đầu thập niên 1960 với lệnh `RDLK`, đến `xchg` có tiền tố `LOCK` trên x86, `ldstub` trên SPARC, `amoswap` trên RISC-V) cung cấp lệnh nguyên tử **Test-And-Set** thực thi trọn gói 3 bước sau không thể chia cắt:

```c
// Ngữ nghĩa nguyên tử của phần cứng (KHÔNG thể bị ngắt giữa chừng)
int TestAndSet(int *old_ptr, int new_val) {
    int old = *old_ptr;   // Đọc giá trị cũ
    *old_ptr = new_val;   // Ghi giá trị mới
    return old;           // Trả về giá trị cũ
}

void lock(lock_t *lock) {
    while (TestAndSet(&lock->flag, 1) == 1)
        ; // spin-wait cho đến khi giành được giá trị cũ là 0
}

void unlock(lock_t *lock) {
    lock->flag = 0;
}
```

Khi `flag == 0`, luồng đầu tiên gọi `TestAndSet(&lock->flag, 1)` nhận về `0` đồng thời nguyên tử đổi `flag` thành `1` → thoát vòng lặp và sở hữu khóa. Mọi luồng đến sau gọi `TestAndSet` đều nhận về `1` (và ghi đè `1` trở lại), buộc phải quay vòng (*spin*) cho đến khi chủ sở hữu gọi `unlock()`. Lưu ý: để spinlock hoạt động trên **đơn CPU**, hệ điều hành bắt buộc phải có **bộ lập lịch trưng dụng (preemptive scheduler)** dùng ngắt định thời; nếu không, luồng đang quay sẽ chiếm CPU vĩnh viễn!

**Đánh giá Spinlock TAS theo 3 tiêu chí**:
- **Đúng đắn**: **ĐẠT** — đảm bảo tuyệt đối loại trừ tương hỗ.
- **Công bằng**: **KHÔNG ĐẠT** — không có bất kỳ bảo đảm FIFO nào; một luồng xui xẻo có thể quay mãi mãi dưới mức tranh chấp cao (**starvation**).
- **Hiệu năng**: **TỆ trên đơn CPU** (nếu chủ khóa bị trưng dụng trong vùng găng, $N-1$ luồng còn lại có thể lần lượt đốt hết $N-1$ *time slices* chỉ để quay vô ích!); **KHÁ ỔN trên đa CPU** nếu số luồng xấp xỉ số lõi và vùng găng cực ngắn (luồng trên CPU 2 chỉ quay vài chục chu kỳ trong khi CPU 1 nhanh chóng nhả khóa).

### Nỗ lực 4: `Compare-And-Swap` (CAS) — Nền tảng của Lập trình Không khóa

Lệnh **Compare-And-Swap** (trên SPARC, hay **`LOCK CMPXCHG`** trên x86) mạnh mẽ hơn Test-And-Set: nó kiểm tra giá trị tại `ptr` có khớp `expected` hay không; chỉ khi khớp mới cập nhật thành `new_val`, và luôn trả về giá trị gốc ban đầu:

```c
int CompareAndSwap(int *ptr, int expected, int new_val) {
    int original = *ptr;
    if (original == expected)
        *ptr = new_val;
    return original;
}

void lock(lock_t *lock) {
    while (CompareAndSwap(&lock->flag, 0, 1) == 1)
        ; // spin
}
```

Nếu chỉ dùng để dựng spinlock đơn giản, CAS có hành vi giống hệt TAS. Tuy nhiên, về mặt lý thuyết đồng thời (định lý phân cấp đồng thuận của Maurice Herlihy, 1991), TAS chỉ có *consensus number = 2*, trong khi CAS có *consensus number = $\infty$* — khiến CAS trở thành viên gạch tối thượng để xây dựng các thuật toán **lock-free** và **wait-free**.

### Nỗ lực 5: Cặp lệnh `Load-Linked` & `Store-Conditional` (LL/SC)

Các kiến trúc RISC (MIPS `ll`/`sc`, PowerPC `lwarx`/`stwcx`, Alpha `ldl_l`/`stl_c`, ARMv7/v8 `ldrex`/`strex`/`ldaxr`/`stlxr`, RISC-V `lr`/`sc`) thay vì một lệnh nguyên tử đơn lẻ lại cung cấp một **cặp lệnh phối hợp**:
- `LoadLinked(ptr)`: Đọc giá trị tại `ptr` và đồng thời **đặt một dấu đăng ký giám sát phần cứng (reservation)** lên dòng cache chứa địa chỉ đó.
- `StoreConditional(ptr, value)`: Chỉ ghi `value` vào `*ptr` và trả về `1` (thành công) **nếu và chỉ nếu không có bất kỳ thao tác ghi nào từ lõi khác (hoặc ngắt ngữ cảnh) can thiệp vào địa chỉ `ptr` kể từ thời điểm `LoadLinked`**; ngược lại không ghi gì và trả về `0` (thất bại).

```c
void lock(lock_t *lock) {
    while (1) {
        while (LoadLinked(&lock->flag) == 1)
            ; // Chỉ đọc chờ cho tới khi thấy flag == 0
        if (StoreConditional(&lock->flag, 1) == 1)
            return; // Thành công giành khóa nguyên tử!
        // Thất bại (có luồng khác xen ngang cập nhật flag) -> lặp lại
    }
}
```

Một phiên bản viết gọn tài tình (do sinh viên David Capel đề xuất trong lớp OSTEP nhờ cơ chế *short-circuit* của toán tử `||`):

```c
void lock(lock_t *lock) {
    while (LoadLinked(&lock->flag) || !StoreConditional(&lock->flag, 1))
        ; // spin
}
```

Nếu hai luồng cùng gọi `LoadLinked` và cùng thấy `0`, khi cả hai thực hiện `StoreConditional(&lock->flag, 1)`, phần cứng bảo đảm **chỉ duy nhất một luồng thành công** (trả về `1`); luồng thứ hai thấy dấu *reservation* đã bị vô hiệu hóa nên `StoreConditional` trả về `0` và phải thử lại từ đầu. (Một ưu điểm vi kiến trúc lớn của LL/SC so với CAS là khả năng tự nhiên phát hiện thay đổi giá trị kiểu $A \to B \to A$!).

### Nỗ lực 6: `Fetch-And-Add` & Ticket Lock — Đảm bảo Công bằng FIFO

Các khóa dựa trên TAS, CAS và LL/SC đều gặp chung một khuyết tật: **không chống được đói (starvation)**. Mellor-Crummey và Scott (1991) đã giải quyết triệt để bài toán công bằng bằng **Ticket Lock** dựa trên lệnh phần cứng **Fetch-And-Add** (như `LOCK XADD` trên x86 hay `amoadd` trên RISC-V), nguyên tử cộng `1` vào bộ nhớ và trả về giá trị trước khi cộng:

```c
typedef struct __lock_t {
    int ticket; // Số thứ tự phát tiếp theo
    int turn;   // Số thứ tự đang được phục vụ
} lock_t;

void lock_init(lock_t *lock) {
    lock->ticket = 0;
    lock->turn   = 0;
}

void lock(lock_t *lock) {
    int myturn = FetchAndAdd(&lock->ticket); // Bốc số thứ tự nguyên tử
    while (lock->turn != myturn)             // Chờ đúng lượt mình
        ; // spin
}

void unlock(lock_t *lock) {
    lock->turn = lock->turn + 1;             // Mời người mang số kế tiếp!
}
```

Cơ chế giống hệt máy phát số thứ tự ở tiệm bánh hay ngân hàng: mỗi luồng muốn vào vùng găng bốc một vé `myturn` duy nhất. Khi chủ khóa hoàn tất, `unlock()` tăng `lock->turn` lên `1`, trao quyền độc quyền cho đúng luồng mang vé kế tiếp. Nhờ vậy, Ticket Lock bảo đảm **công bằng tuyệt đối theo thứ tự FIFO (guaranteed progress)** — triệt tiêu hoàn toàn nguy cơ *starvation* chỉ trong vỏn vẹn vài dòng mã (minh họa hoàn hảo cho **Định luật Lauer**: *mã ngắn hơn, rõ ràng hơn luôn ít lỗi hơn*).

---

:::concept Giải phẫu Phần cứng: MESI Cache-Line Bouncing, TAS vs TTAS & Cái bẫy False Sharing
Tại sao trên máy chủ 32 hay 64 lõi, một Spinlock `Test-And-Set` đơn giản lại làm hiệu năng sụp đổ thê thảm ngay cả khi vùng găng chỉ có vài lệnh? Câu trả lời nằm ở **giao thức nhất quán bộ nhớ đệm (Cache Coherence — MESI / MOESI)**:

1. **Thảm họa Cache-Line Bouncing của TAS thuần**: Mỗi lệnh `TestAndSet` (`LOCK XCHG`) là một **thao tác GHI nguyên tử**. Dù `lock->flag` đang bằng `1`, mỗi vòng lặp quay của 31 lõi đang chờ vẫn phát thông điệp **RFO (Read-For-Ownership)** lên bus liên kết (*interconnect*) để vô hiệu hóa dòng cache 64-byte ở các lõi khác và kéo quyền sở hữu độc quyền (*Modified*) về L1d của mình. Kết quả: 31 lõi liên tục "đá bóng" cùng một dòng cache qua lại làm bão hòa toàn bộ bus, thậm chí bóp nghẹt chính Lõi 0 đang cố ghi `0` để nhả khóa!
2. **Cải tiến TTAS (Test-and-Test-and-Set)**: Trước khi bắn lệnh nguyên tử ghi, luồng chỉ quay bằng lệnh đọc thông thường `while (lock->flag == 1) ;` (chính là điều mà LL/SC hay Ticket Lock làm một phần). Khi chỉ đọc, cả 31 lõi cùng giữ dòng cache ở trạng thái **Shared (S)** trong L1d cục bộ với **0 lưu lượng bus**. Tuy nhiên, ngay khi chủ khóa ghi `0` để nhả khóa, cả 31 lõi đồng loạt nhận *invalidation* và tạo ra một **"cơn bão RFO" (invalidation storm)** khi cùng tranh nhau kéo dòng cache về.
3. **Nút cổ chai của Ticket Lock ở quy mô hàng trăm lõi**: Dù Ticket Lock công bằng FIFO và luồng chờ chỉ đọc `lock->turn`, nhưng `ticket` và `turn` thường nằm chung một dòng cache 64-byte, đồng thời mọi luồng chờ đều đọc chung `turn` → mỗi lần `unlock()` tăng `turn` vẫn buộc phần cứng phát thông điệp vô hiệu hóa tới tất cả $N-1$ lõi đang chờ ($O(N)$ lưu lượng bus cho mỗi lần chuyển khóa!).
4. **Cái bẫy False Sharing trong Sloppy Counter**: Trong cấu trúc `int local[NUMCPUS]` (Mục 5.4), vì mỗi `int` chỉ chiếm 4 byte, cả 16 bộ đếm cục bộ của 16 CPU nằm gọn trong **cùng một dòng cache 64-byte**! Dù CPU 0 chỉ cập nhật `local[0]` và CPU 1 chỉ cập nhật `local[1]` (hai biến logic hoàn toàn độc lập), phần cứng nhất quán ở cấp độ **64-byte cache line** nên hai CPU vẫn vô hiệu hóa dòng cache của nhau liên tục! Để thực sự đạt *perfect scaling* trong thực tế, mỗi phần tử cục bộ bắt buộc phải được đệm căn chỉnh theo ranh giới dòng cache (`alignas(64)`).
:::

---

### Vượt qua Quay Vô ích: Sự Can thiệp của Hệ điều hành (`yield`, `park/unpark` & Linux `futex`)

Phần cứng thuần túy đã mang lại tính đúng đắn và công bằng FIFO, nhưng vẫn bó tay trước bài toán cốt lõi: **làm sao tránh đốt CPU quay chờ khi luồng giữ khóa bị ngắt giữa chừng (đặc biệt khi số luồng vượt xa số lõi)?** Chúng ta cần sự phối hợp của **hệ điều hành**.

#### Bước đệm 1: Nhường CPU (`yield()`) — "Just Yield, Baby"

Ý tưởng đầu tiên là gọi lời gọi hệ thống `yield()` mỗi khi thử khóa thất bại:

```c
void lock() {
    while (TestAndSet(&flag, 1) == 1)
        yield(); // Tự nguyện chuyển từ trạng thái RUNNING -> READY
}
```

Với 2 luồng trên 1 CPU, cách này hoạt động rất tốt: luồng chờ nhường CPU ngay lập tức cho chủ khóa chạy tiếp. Nhưng xét trường hợp **100 luồng** cùng tranh chấp 1 khóa: khi chủ khóa bị trưng dụng, 99 luồng còn lại lần lượt được lập lịch, mỗi luồng thử khóa thất bại rồi gọi `yield()` — tạo ra **99 lần chuyển ngữ cảnh (context switches) cực tốn kém** trước khi chủ khóa quay lại chạy! Hơn nữa, `yield()` vẫn để bộ lập lịch định đoạt ngẫu nhiên và **không hề giải quyết được starvation**.

#### Bước đệm 2: Hàng đợi Chờ & Ngủ bằng `park()` / `unpark()` (Mô hình Solaris)

Thay vì để luồng chờ ở trạng thái `READY` (liên tục bị lập lịch chạy rồi lại nhường CPU), khóa cần một **hàng đợi tường minh (`queue_t`)** và hai nguyên thủy nhân giúp chuyển luồng sang trạng thái **ngủ (blocked/sleeping)** rồi đánh thức đích danh: `park()` (đưa luồng gọi vào giấc ngủ) và `unpark(threadID)` (đánh thức luồng mang ID tương ứng):

```c
typedef struct __lock_t {
    int flag;       // 0: khóa rảnh, 1: khóa đang bị giữ
    int guard;      // Spinlock nội bộ cực ngắn bảo vệ flag và hàng đợi q
    queue_t *q;     // Hàng đợi các threadID đang ngủ chờ khóa
} lock_t;

void lock(lock_t *m) {
    while (TestAndSet(&m->guard, 1) == 1)
        ; // Chiếm guard lock (chỉ quay cực ngắn cho vài lệnh nội bộ!)
    if (m->flag == 0) {
        m->flag  = 1; // Chiếm được khóa
        m->guard = 0;
    } else {
        queue_add(m->q, gettid());
        setpark();    // (Bản vá Solaris chống wakeup/waiting race!)
        m->guard = 0; // PHẢI nhả guard TRƯỚC khi gọi park()!
        park();       // Ngủ chờ cho tới khi được unpark()
    }
}

void unlock(lock_t *m) {
    while (TestAndSet(&m->guard, 1) == 1)
        ; // Chiếm guard lock
    if (queue_empty(m->q))
        m->flag = 0;  // Không ai chờ -> trả khóa về trạng thái rảnh
    else
        unpark(queue_remove(m->q)); // CHUYỂN GIAO KHÓA TRỰC TIẾP: giữ nguyên flag = 1!
    m->guard = 0;
}
```

Thiết kế tinh tế này ẩn chứa **ba chi tiết sống còn** mà mọi kỹ sư hệ thống phải khắc cốt ghi tâm:
1. **Nhả `guard` trước khi `park()`**: Nếu gọi `park()` trước khi đặt `m->guard = 0`, luồng sẽ đi ngủ trong khi ôm chặt `guard`, khiến luồng chủ khóa khi gọi `unlock()` bị treo cứng mãi mãi ở vòng lặp chờ `guard` → **deadlock tức thì**!
2. **Chuyển giao quyền sở hữu trực tiếp (Lock Handoff)**: Trong `unlock()`, nếu hàng đợi không rỗng, ta **không đặt `m->flag = 0`**, mà giữ nguyên `flag = 1` và đánh thức luồng đầu hàng đợi. Lý do: khi luồng chờ tỉnh dậy từ `park()`, nó không giữ `guard` nên không thể tự sửa `flag` an toàn; việc truyền thẳng quyền sở hữu bảo đảm không có luồng thứ ba nào nhảy cóc cướp khóa giữa chừng.
3. **Lỗi Wakeup/Waiting Race & Bản vá `setpark()`**: Hãy tưởng tượng "Bộ lập lịch Ác ý" chen ngang **đúng khe hở giữa dòng `m->guard = 0;` và dòng `park();`**! Luồng `T_wait` vừa ghi tên mình vào `m->q` và nhả `guard` nhưng chưa kịp gọi `park()`. Lúc này luồng chủ `T_hold` chạy `unlock()`, rút tên `T_wait` ra khỏi `m->q` và gọi `unpark(T_wait)` — nhưng vì `T_wait` chưa hề ngủ, tín hiệu `unpark` rơi vào khoảng không! Ngay sau đó `T_wait` chạy tiếp lệnh `park()` và **ngủ vĩnh viễn không bao giờ tỉnh dậy**! Solaris giải quyết kẽ hở này bằng lời gọi thứ ba **`setpark()`** (đặt *trước* `m->guard = 0;`) báo trước với nhân rằng *"tôi sắp ngủ"*: nếu một lệnh `unpark()` xảy ra ngay sau `setpark()` và trước `park()`, lệnh `park()` tiếp theo sẽ trả về ngay lập tức thay vì ngủ!

> **Cảnh báo Đảo ngược Ưu tiên (Priority Inversion) — Bài học Mars Pathfinder (1997)**:
> Spinlock không chỉ tốn CPU mà còn có thể gây **treo cứng hệ thống (deadlock)** khi kết hợp với bộ lập lịch theo độ ưu tiên! Xét 2 luồng trên 1 CPU: `T1` (ưu tiên thấp) đang giữ spinlock thì `T2` (ưu tiên cao) tỉnh dậy, trưng dụng `T1`, rồi đòi đúng spinlock đó → `T2` quay vô hạn vì ưu tiên cao hơn nên `T1` không bao giờ được chạy để nhả khóa! Tệ hơn, ngay cả với **khóa ngủ (blocking lock)**, hệ 3 luồng (`T1` thấp, `T2` trung bình, `T3` cao) vẫn dính **Unbounded Priority Inversion**: `T1` giữ khóa → `T3` chờ khóa của `T1` nên ngủ → `T2` (ưu tiên cao hơn `T1` nhưng thấp hơn `T3`) chen vào chiếm trọn CPU khiến `T1` không thể chạy để nhả khóa cho `T3`! Đây chính là sự cố nổi tiếng khiến tàu tự hành **Mars Pathfinder (1997)** liên tục tự khởi động lại trên sao Hỏa (và là lý do `OSSpinLock` bị khai tử trên macOS/iOS). Giải pháp chuẩn mực là **Kế thừa Ưu tiên (Priority Inheritance)**: khi `T3` bị chặn vì khóa của `T1`, nhân tạm thời nâng ưu tiên của `T1` lên bằng `T3` để `T1` vượt qua `T2`, hoàn tất vùng găng và nhả khóa.

#### Bước hoàn thiện: Linux `futex` (Fast Userspace Mutex) & Two-Phase Locks

Linux xây dựng một cơ chế gọn gàng và tối ưu hơn hẳn Solaris mang tên **`futex`** (Fast Userspace Mutex), kết hợp một ô nhớ nguyên 32-bit trong không gian người dùng với hàng đợi ngủ trong nhân được băm theo địa chỉ vật lý của ô nhớ đó:
- `futex_wait(address, expected)`: Nhân kiểm tra **nguyên tử** xem `*address == expected` hay không. Nếu bằng, đưa luồng vào hàng đợi ngủ của `address`; nếu khác, trả về ngay lập tức mà không ngủ.
- `futex_wake(address)`: Đánh thức một (hoặc nhiều) luồng đang ngủ trong hàng đợi gắn với `address`.

Dưới đây là mã nguồn kinh điển trích từ `lowlevellock.h` của thư viện `glibc` (NPTL) mà OSTEP phân tích chi tiết (Hình 28.10):

```c
void mutex_lock(int *mutex) {
    int v;
    // FASTPATH: Nếu bit 31 đang là 0 (khóa rảnh), đặt bit 31 thành 1 nguyên tử -> XONG! (0 syscall!)
    if (atomic_bit_test_set(mutex, 31) == 0)
        return;

    // SLOWPATH: Khóa đang bận -> tăng bộ đếm số luồng chờ (31 bit thấp)
    atomic_increment(mutex);
    while (1) {
        // Thử chiếm lại khóa lần nữa trước khi chấp nhận trả giá syscall để ngủ
        if (atomic_bit_test_set(mutex, 31) == 0) {
            atomic_decrement(mutex); // Giành được khóa -> giảm số luồng chờ
            return;
        }
        // Đọc trạng thái hiện tại; phải chắc chắn bit 31 đang bật (v < 0) mới gọi ngủ
        v = *mutex;
        if (v >= 0)
            continue;
        futex_wait(mutex, v); // Ngủ NẾU VÀ CHỈ NẾU *mutex vẫn còn bằng v!
    }
}

void mutex_unlock(int *mutex) {
    // Cộng 0x80000000 (xóa bit 31). Tổng bằng 0 <=> không có luồng nào đang chờ (31 bit thấp = 0)!
    if (atomic_add_zero(mutex, 0x80000000))
        return; // FASTPATH: 0 syscall!

    // Có ít nhất 1 luồng đang chờ -> gọi nhân đánh thức 1 luồng
    futex_wake(mutex);
}
```

---

:::concept Giải phẫu Mã Thực chiến Linux `futex`: Tối ưu Đường nhanh & Triệt tiêu Wakeup/Waiting Race
Đoạn mã `mutex_lock`/`mutex_unlock` chỉ dài chưa đầy 30 dòng ở trên hội tụ ba đỉnh cao của kỹ thuật lập trình hệ thống Linux:

1. **Nén trạng thái vào đúng 1 biến `int` 32-bit**: Bit cao nhất (bit 31 — bit dấu theo chuẩn bù hai) biểu thị trạng thái khóa (`0` = rảnh, `1` = đang bị giữ, tức giá trị số nguyên có dấu `< 0`). Toàn bộ 31 bit còn lại (`bits 0..30`) đếm **số lượng luồng đang chờ khóa**. Nhờ phép cộng bù hai `0x80000000` (tức $-2^{31}$), khi khóa đang bị giữ và không có ai chờ (`*mutex == 0x80000000`), phép `atomic_add_zero(mutex, 0x80000000)` làm tràn bit 31 về `0` và trả về kết quả đúng `0` trong **đúng 1 lệnh máy nguyên tử**!
2. **Đường nhanh không gọi hệ thống (Zero-Syscall Fastpath)**: Trong trường hợp phổ biến nhất (không tranh chấp — *uncontended*), cả `mutex_lock()` lẫn `mutex_unlock()` thực thi **100% ở User Space**, hoàn toàn không vượt biên giới vào nhân hệ điều hành! Chi phí giảm từ hàng nghìn chu kỳ CPU (syscall + context switch) xuống chỉ còn ~15–25 chu kỳ của một lệnh nguyên tử.
3. **Triệt tiêu hoàn toàn Wakeup/Waiting Race**: Hãy thử đặt "Bộ lập lịch Ác ý" chen vào **đúng giữa dòng `v = *mutex;` (thấy `v < 0`) và dòng `futex_wait(mutex, v);`**. Giả sử chủ khóa chen vào gọi `mutex_unlock()`, xóa bit 31 (làm `*mutex` đổi từ số âm sang số dương $\ge 0$) rồi gọi `futex_wake()` (lúc này chưa ai ngủ). Khi luồng chờ chạy lại và gọi `futex_wait(mutex, v)`, nhân hệ điều hành giữ khóa nội bộ của hàng đợi futex, kiểm tra thấy **`*mutex != v`** (vì `*mutex` nay đã không còn âm!), lập tức hủy bỏ việc ngủ và trả về `EAGAIN`! Vòng lặp `while (1)` quay lại và giành được khóa thành công. Không bao giờ có chuyện ngủ quên vĩnh viễn!
:::

---

#### Khóa Hai pha (Two-Phase Locks / Dahm Locks)

Tiếp nối tư tưởng từ *Dahm Locks* đầu thập niên 1960, **Khóa Hai pha (Two-Phase Lock)** kết hợp thế mạnh của cả quay vòng lẫn ngủ:
- **Pha 1 (Spin Phase)**: Khi thấy khóa đang bận, luồng thử quay vòng trong một khoảng thời gian ngắn cố định (hoặc thích nghi), kỳ vọng chủ khóa trên lõi khác sắp hoàn tất vùng găng ngắn và nhả khóa — tránh chi phí hàng micro-giây của `futex_wait` và chuyển ngữ cảnh.
- **Pha 2 (Sleep Phase)**: Nếu hết pha quay mà khóa vẫn chưa rảnh (chủ khóa đang bị trưng dụng hoặc giữ vùng găng dài), luồng chuyển sang gọi `futex_wait()` đi ngủ để nhường CPU.

Thực tế `mutex_lock()` của Linux ở trên chính là một khóa hai pha với số lần quay bằng 1, còn `PTHREAD_MUTEX_ADAPTIVE_NP` trong glibc và cơ chế *optimistic spinning* trong nhân Linux mở rộng pha 1 thành vòng lặp quay thích nghi theo lịch sử thời gian giữ khóa.

### Bảng Tổng hợp So sánh các Cơ chế Xây dựng Khóa

| Cơ chế Khóa | Cần Hỗ trợ | Đúng đắn (Mutex) | Công bằng (No Starvation) | Hiệu năng Đơn CPU (Tranh chấp) | Hiệu năng Đa CPU (Tranh chấp cao) |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **Tắt Ngắt** | Đặc quyền CPU | Chỉ trên 1 CPU | Không | Tốt (nhưng mất ngắt/treo máy) | **SAI** (không loại trừ đa lõi) |
| **Biến cờ `flag` thuần** | Không | **SAI** | Không | Kém (spin-wait) | **SAI** |
| **Spinlock TAS / CAS / LL-SC** | Lệnh nguyên tử | **ĐẠT** | Không (dễ đói) | **Rất tệ** (đốt $N-1$ lát cắt) | Trung bình (dính *cache-line bouncing*) |
| **Ticket Lock (`Fetch-And-Add`)** | Lệnh `XADD` | **ĐẠT** | **ĐẠT (FIFO)** | **Rất tệ** (đốt lát cắt) | Khá (nhưng vẫn $O(N)$ bus traffic khi unlock) |
| **TAS + `yield()`** | Atomics + OS `yield` | **ĐẠT** | Không | Trung bình ($N-1$ context switches) | Kém khi luồng $\gg$ lõi |
| **Solaris `park`/`unpark` + `setpark`** | Atomics + OS Queue | **ĐẠT** | **ĐẠT (Queue)** | **Tốt** (ngủ chờ, không đốt CPU) | Tốt (nhưng luôn tốn syscall khi chờ) |
| **Linux `futex` + Two-Phase** | Atomics + Kernel Futex | **ĐẠT** | Tùy chính sách | **Xuất sắc** (0 syscall fastpath) | **Xuất sắc** (cân bằng spin ngắn & sleep) |

---

## 5.4. Cấu trúc Dữ liệu Đồng thời dựa trên Khóa (`threads-locks-usage`)

Khi đã có công cụ khóa tin cậy, thách thức tiếp theo (Chương 29 OSTEP) là: **làm sao bổ sung khóa vào các cấu trúc dữ liệu kinh điển để chúng vừa an toàn luồng (*thread-safe*) vừa mở rộng tốt (*scalable*) trên phần cứng đa lõi?**

### 1. Bộ đếm Đồng thời (Concurrent Counters) & Sloppy / Approximate Counters

Cách trực quan nhất để biến một bộ đếm thành *thread-safe* là gắn **một khóa duy nhất (`pthread_mutex_t lock`)** bọc quanh `increment()`, `decrement()` và `get()` (giống mô hình *Monitor* của Per Brinch Hansen). Cách này tuyệt đối đúng đắn, nhưng kết quả đo đạc thực nghiệm trong OSTEP (trên máy iMac 4 lõi Intel i5 2.7 GHz, mỗi luồng tăng biến đếm $10^6$ lần) phơi bày sự sụp đổ thảm khốc của khả năng mở rộng:
- **1 luồng**: hoàn tất 1 triệu lần tăng chỉ trong **`~0.03` giây**.
- **2 luồng**: tổng thời gian tăng vọt lên **hơn `5.0` giây** (chậm gấp hơn **160 lần**!).
- **4 luồng**: vượt quá `10+` giây — càng thêm CPU càng chậm khủng khiếp do tranh chấp khóa và nảy dòng cache!

Mục tiêu lý tưởng là **khả năng mở rộng hoàn hảo (perfect scaling)**: 4 luồng chạy song song trên 4 CPU (tổng 4 triệu phép tăng) cũng chỉ tốn xấp xỉ `0.03` giây như 1 luồng chạy 1 triệu phép tăng!

**Giải pháp: Bộ đếm Xấp xỉ (Approximate Counter / Sloppy Counter)** — kỹ thuật nổi tiếng được dùng trực tiếp trong nhân Linux (như nghiên cứu Boyd-Wickizer et al., OSDI 2010):
- Thay vì một biến đếm duy nhất, biểu diễn một bộ đếm logic bằng **$N_{\text{CPU}}$ bộ đếm cục bộ (`local[NUMCPUS]`)** kèm khóa cục bộ riêng (`llock[NUMCPUS]`), cộng thêm **một bộ đếm toàn cục (`global`)** có khóa `glock`.
- Khi một luồng trên lõi `cpu` gọi `update()`, nó chỉ khóa `llock[cpu]` và cộng vào `local[cpu]` — hoàn toàn **không có tranh chấp giữa các lõi khác nhau**.
- Chỉ khi `local[cpu]` đạt tới **ngưỡng dịch chuyển $S$ (`threshold`)**, luồng mới chiếm `glock`, dồn giá trị `local[cpu]` vào `global`, rồi đặt `local[cpu] = 0`.

```c
typedef struct __counter_t {
    int             global;              // Giá trị toàn cục (xấp xỉ)
    pthread_mutex_t glock;               // Khóa toàn cục
    int             local[NUMCPUS];      // Bộ đếm cục bộ mỗi lõi
    pthread_mutex_t llock[NUMCPUS];      // Khóa cục bộ mỗi lõi
    int             threshold;           // Ngưỡng gom S
} counter_t;

void update(counter_t *c, int threadID, int amt) {
    int cpu = threadID % NUMCPUS;
    pthread_mutex_lock(&c->llock[cpu]);
    c->local[cpu] += amt;
    if (c->local[cpu] >= c->threshold) { // Đạt ngưỡng S -> xả về global
        pthread_mutex_lock(&c->glock);
        c->global += c->local[cpu];
        pthread_mutex_unlock(&c->glock);
        c->local[cpu] = 0;
    }
    pthread_mutex_unlock(&c->llock[cpu]);
}

int get(counter_t *c) {
    pthread_mutex_lock(&c->glock);
    int val = c->global;
    pthread_mutex_unlock(&c->glock);
    return val; // Chỉ mang tính xấp xỉ!
}
```

Xét dấu vết với 4 CPU và ngưỡng $S = 5$ (Hình 29.3 OSTEP): tại bước thời gian 6, `L1` đạt `5` nên tự xả `5` vào `G` và reset về `0`; tại bước 7, `L4` đạt `5` nên xả vào `G` (lên `10`) và reset về `0`.

**Đánh đổi Toán học giữa Độ chính xác và Khả năng Mở rộng**:
- Sai số tối đa giữa giá trị `get()` trả về và tổng thực tế tại mọi thời điểm bị chặn trên bởi:
  $$\Delta_{\max} = N_{\text{CPU}} \times (S - 1) < N_{\text{CPU}} \times S$$
- Nếu $S$ nhỏ ($S = 1, 2$), giá trị toàn cục cực kỳ chính xác nhưng mọi lần cập nhật đều đụng `glock` → chậm như bộ đếm truyền thống.
- Nếu $S$ lớn ($S = 1024$), số lần đụng `glock` giảm đi **1.024 lần**! Đồ thị thực nghiệm của OSTEP (Hình 29.5 & 29.6) cho thấy với $S = 1024$, đường cong thời gian chạy từ 1 đến 4 luồng gần như **nằm ngang hoàn hảo (~0.03s)**, dù giá trị `get()` có thể trễ tối đa $4 \times 1024 = 4096$ đơn vị. (Nếu thực sự cần đọc giá trị chính xác tuyệt đối, ta có thể khóa toàn bộ `llock[0..N-1]` và `glock` theo một thứ tự cố định chống *deadlock*, nhưng thao tác đọc sẽ không còn mở rộng).

### 2. Danh sách Liên kết Đồng thời & Hand-over-Hand Locking

Với danh sách liên kết đơn (`List_Insert`, `List_Lookup`), phiên bản ngây thơ đặt `pthread_mutex_lock(&L->lock)` ngay đầu hàm `List_Insert()` trước cả `malloc()`. Khi `malloc()` thất bại (trả về `NULL`), hàm phải nhớ gọi `pthread_mutex_unlock(&L->lock)` trước khi `return -1;`. OSTEP dẫn chứng nghiên cứu phân tích hàng nghìn bản vá nhân Linux (FAST '11 & FAST '13): **gần 40% lỗi trong nhân hệ điều hành nằm trên các nhánh xử lý lỗi hiếm khi được chạy tới** (quên nhả khóa, quên giải phóng bộ nhớ)!

Hai nguyên tắc tái cấu trúc (Hình 29.8) giải quyết triệt để vấn đề này:
1. **Đưa mã không cần đồng bộ ra khỏi vùng găng**: Vì `malloc()` chuẩn C hiện đại vốn đã *thread-safe*, ta cấp phát và gán `new->key` hoàn toàn bên ngoài khóa; chỉ khóa đúng 2 dòng nối con trỏ `new->next = L->head; L->head = new;` → vừa rút ngắn vùng găng, vừa **xóa sổ hoàn toàn nhánh `unlock` trên đường lỗi `malloc == NULL`**.
2. **Hội tụ về một điểm thoát duy nhất (Single Exit Path)**: Trong `List_Lookup()`, thay vì gọi `unlock()` và `return` rải rác ở nhiều nhánh (tìm thấy vs không thấy), ta lưu kết quả vào `int rv = -1;`, dùng `break;` thoát vòng lặp khi thấy khóa, và thực hiện đúng **một cặp `unlock()` + `return rv;` duy nhất ở cuối hàm**.

**Mở rộng bằng Hand-over-Hand Locking (Lock Coupling)**:
Thay vì một khóa cho cả danh sách, ta cấp cho **mỗi nút (`node_t`) một mutex riêng**. Khi duyệt danh sách từ nút hiện tại `curr` sang `curr->next`, luồng chiếm khóa của `curr->next` trước rồi mới nhả khóa của `curr` (giống động tác leo dây từng tay một).

Tuy nhiên, OSTEP rút ra một bài học thực nghiệm vô giá: **"Nhiều đồng thời hơn không đồng nghĩa với nhanh hơn!"** (*More concurrency isn't necessarily faster*). Chi phí chiếm và nhả mutex ở **từng nút một** trong suốt quá trình duyệt danh sách khổng lồ là quá đắt đỏ, khiến Hand-over-Hand Locking trên thực tế thường **chậm hơn rất nhiều** so với phiên bản 1 khóa đơn giản! Chỉ khi kết hợp lai (ví dụ 1 khóa bảo vệ một cụm $K$ nút) hoặc khi công việc xử lý tại mỗi nút rất nặng thì phương pháp này mới có cơ hội thắng thế. Quy tắc tối thượng: **luôn xây dựng cả hai phương án và đo đạc thực nghiệm**.

### 3. Hàng đợi Đồng thời Michael & Scott (Two-Lock Concurrent Queue)

Thay vì dùng 1 khóa duy nhất tuần tự hóa cả đầu thêm (`enqueue`) lẫn đầu lấy (`dequeue`), Maged Michael và Michael Scott (1998) đề xuất thiết kế **hai khóa độc lập** (`head_lock` và `tail_lock`) kết hợp với một **nút giả (dummy node)** khởi tạo ban đầu:

```c
typedef struct __node_t {
    int              value;
    struct __node_t *next;
} node_t;

typedef struct __queue_t {
    node_t          *head;
    node_t          *tail;
    pthread_mutex_t  head_lock, tail_lock;
} queue_t;

void Queue_Init(queue_t *q) {
    node_t *tmp = malloc(sizeof(node_t)); // Cấp phát Dummy Node
    tmp->next = NULL;
    q->head = q->tail = tmp;              // Cả head và tail ban đầu đều trỏ vào Dummy
    pthread_mutex_init(&q->head_lock, NULL);
    pthread_mutex_init(&q->tail_lock, NULL);
}

void Queue_Enqueue(queue_t *q, int value) {
    node_t *tmp = malloc(sizeof(node_t));
    assert(tmp != NULL);
    tmp->value = value;
    tmp->next  = NULL;

    pthread_mutex_lock(&q->tail_lock);    // CHỈ khóa đầu tail!
    q->tail->next = tmp;
    q->tail       = tmp;
    pthread_mutex_unlock(&q->tail_lock);
}

int Queue_Dequeue(queue_t *q, int *value) {
    pthread_mutex_lock(&q->head_lock);    // CHỈ khóa đầu head!
    node_t *tmp      = q->head;           // tmp là Dummy Node hiện tại
    node_t *new_head = tmp->next;         // Phần tử dữ liệu thực đầu tiên
    if (new_head == NULL) {
        pthread_mutex_unlock(&q->head_lock);
        return -1; // Hàng đợi rỗng
    }
    *value  = new_head->value;            // Lấy giá trị từ new_head
    q->head = new_head;                   // new_head trở thành Dummy Node MỚI!
    pthread_mutex_unlock(&q->head_lock);
    free(tmp);                            // Giải phóng Dummy Node CŨ ngoài vùng găng!
    return 0;
}
```

---

:::concept Tại sao Dummy Node là Mấu chốt Toán học của Hàng đợi Michael & Scott?
Nếu không có *Dummy Node* (tức hàng đợi rỗng biểu diễn bởi `head == tail == NULL`), hãy xem chuyện gì xảy ra khi hàng đợi đang có **0 hoặc 1 phần tử**:
- Khi hàng đợi rỗng (`head == NULL`), `Queue_Enqueue` buộc phải sửa **cả `q->head` lẫn `q->tail`** → buộc phải chiếm cả `head_lock` và `tail_lock`.
- Khi hàng đợi có đúng 1 phần tử (`head == tail == N1`), `Queue_Dequeue` lấy `N1` ra và phải đặt lại cả `q->head = NULL` lẫn `q->tail = NULL`, đồng thời có nguy cơ `free(N1)` đúng lúc `Queue_Enqueue` đang ghi `q->tail->next = tmp` (tức ghi vào `N1->next` đã bị giải phóng — **Use-After-Free**)!

Sự xuất hiện của **Dummy Node** bảo toàn một bất biến tuyệt đẹp: **hàng đợi luôn chứa ít nhất 1 nút (chính là nút `q->head` đóng vai trò làm Dummy Node)**!
- `Queue_Enqueue` **không bao giờ chạm vào `q->head`**, chỉ ghi vào `q->tail->next` và dịch `q->tail`.
- `Queue_Dequeue` **không bao giờ chạm vào `q->tail`**, và khi giải phóng nút `tmp` cũ, `tmp` chắc chắn đứng **trước** `new_head` nên không thể trùng với `q->tail` (bởi `new_head != NULL` chứng tỏ `q->tail` đã tiến ít nhất tới `new_head` hoặc xa hơn!).
- Nút `new_head` sau khi đã được đọc `*value` lập tức đảm nhận vai trò làm **Dummy Node mới**, duy trì bất biến vĩnh viễn. Nhờ đó, `Enqueue` và `Dequeue` chạy song song hoàn toàn mà không cần đụng chạm chung bất kỳ khóa nào!
:::

---

### 4. Bảng băm Đồng thời (Concurrent Hash Table) & Định luật Knuth

Bảng băm đồng thời kích thước cố định (`BUCKETS = 101`) trong OSTEP (Hình 29.10) là ví dụ điển hình về kỹ thuật **phân mảnh khóa (Lock Striping)**: thay vì một khóa cho cả bảng, mỗi *bucket* là một `list_t` sở hữu mutex riêng. Các thao tác `Hash_Insert` và `Hash_Lookup` rơi vào các bucket khác nhau thực thi hoàn toàn song song. Biểu đồ thực nghiệm OSTEP (Hình 29.11, 4 luồng thực hiện từ 10.000 đến 50.000 phép chèn) chứng minh bảng băm đồng thời mở rộng xuất sắc (đường cong gần như sát trục hoành), trong khi danh sách liên kết 1 khóa tăng vọt tuyến tính theo độ tranh chấp.

Kết thúc Chương 29, OSTEP nhắc lại **Định luật Donald Knuth**: *"Tối ưu hóa sớm là cội nguồn của mọi tai họa (Premature optimization is the root of all evil)."* Khi xây dựng một cấu trúc dữ liệu đồng thời, hãy luôn bắt đầu bằng **một khóa lớn duy nhất** để đảm bảo đúng đắn tuyệt đối — chính Linux và SunOS thời kỳ đầu chuyển lên đa lõi cũng dùng **Big Kernel Lock (BKL)** trong nhiều năm trước khi phân rã dần thành khóa hạt mịn khi phần cứng đa lõi thực sự biến BKL thành nút cổ chai.

---

:::modern2026 Đồng bộ Hóa & Cấu trúc Dữ liệu Đa lõi Năm 2026: MCS/`qspinlock`, `futex2` & Lock-Free với Hazard Pointers / EBR | status=valid
Mọi nền tảng trong Chương 5 — lệnh nguyên tử phần cứng, quy tắc tối ưu đường nhanh user-space, tránh quay lãng phí, và tư duy đánh đổi giữa tranh chấp khóa với khả năng mở rộng — vẫn **còn nguyên giá trị cốt lõi 100%** trong năm 2026. Tuy nhiên, trên các máy chủ hiện đại sở hữu **128 đến 512+ lõi CPU với nhiều nút NUMA**, thế giới hệ thống đã tiến hóa vượt bậc ở ba mũi nhọn trực tiếp nối dài chương này:

1. **Từ Ticket Lock → MCS Lock → Linux `qspinlock` (Chuẩn mực Nhân Đa lõi)**:
   - Ticket Lock giải quyết bài toán công bằng FIFO nhưng thất bại ở quy mô lớn vì mọi lõi chờ đều quay trên cùng một biến `turn` dùng chung.
   - **MCS Lock** (Mellor-Crummey & Scott) khắc phục bằng cách cấp cho mỗi lõi chờ một nút cục bộ nằm trong L1d Cache riêng của chính nó; mỗi lõi chỉ quay trên cờ cục bộ của riêng mình (**0 lưu lượng bus liên kết**). Khi nhả khóa, chủ cũ chỉ ghi đúng vào nút của lõi kế tiếp ($O(1)$ cache miss).
   - **Queued Spinlock (`qspinlock`)** — chuẩn spinlock mặc định của Linux 6.x trên x86-64, ARM64 và RISC-V — gói gọn toàn bộ cơ chế hàng đợi MCS vào đúng **4 byte** kích thước của `spinlock_t` cũ! Ở đường nhanh (1 lõi chiếm khóa, hoặc lõi thứ 2 đến khi khóa sắp rảnh), `qspinlock` dùng bit `pending` tránh chạm vào hàng đợi; khi $\ge 3$ lõi tranh chấp, nó tự động nối vào mảng nút MCS cố định theo từng CPU (`per-CPU mcs_spinlock`). Đồng thời, biến thể **PV-qspinlock** (Paravirtualized) phát hiện khi vCPU chủ khóa bị hypervisor trưng dụng trên đám mây để nhường CPU thay vì quay đốt điện.

2. **Từ `futex` kinh điển → `futex2` & `futex_waitv` (Linux 5.16–6.7+)**:
   - `futex` truyền thống của Linux bị trói cố định vào số nguyên 32-bit, dùng chung một bảng băm toàn cục (gây nhiễu loạn NUMA giữa các socket) và không hỗ trợ chờ đồng thời nhiều futex cùng lúc (nút cổ chai lớn cho tầng tương thích Wine/Proton chạy game Windows vốn dùng `WaitForMultipleObjects`).
   - Dòng nhân Linux hiện đại đã tích hợp họ lời gọi hệ thống **`futex2`**: **`futex_waitv()`** (chờ nguyên tử tối đa 128 futex cùng lúc), **`futex_wait()` / `futex_wake()` / `futex_requeue()`** thế hệ mới hỗ trợ linh hoạt kích thước **8-bit, 16-bit, 32-bit và 64-bit** cùng cờ **`FUTEX2_NUMA`** cho phép gắn hàng đợi chờ vào đúng nút bộ nhớ NUMA cục bộ để tránh truy cập chéo socket.

3. **Cấu trúc Dữ liệu Lock-Free, Bài toán ABA & Thu hồi Bộ nhớ An toàn (Hazard Pointers / EBR)**:
   - Trong các hàng đợi, bảng băm và bộ cấp phát hiệu năng cực cao (như `folly`, `crossbeam`, nhân Linux RCU), người ta thay khóa bằng lệnh nguyên tử CAS kết hợp mô hình bộ nhớ **C11/C++11 Acquire–Release** (thay cho rào cản toàn phần nặng nề) để tạo cấu trúc **Lock-Free** (ít nhất một luồng luôn tiến triển dù các luồng khác bị dừng).
   - Lập trình Lock-Free phải giải quyết hai "quái vật" kinh điển:
     - **Bài toán ABA**: Luồng 1 đọc con trỏ `head == A`, bị ngắt; luồng 2 lấy `A` ra, lấy `B` ra, rồi cấp phát lại đúng địa chỉ `A` và đẩy vào `head`. Luồng 1 chạy lại thấy `CAS(&head, A, ...)` thành công nhầm lẫn trong khi cấu trúc bên dưới đã hoàn toàn thay đổi! Giải pháp là dùng **Tagged Pointers** (gắn bộ đếm phiên bản vào các bit cao chưa dùng hoặc dùng Double-Width CAS 128-bit `CMPXCHG16B`).
     - **Thu hồi Bộ nhớ An toàn (Safe Memory Reclamation — SMR)**: Trong danh sách/hàng đợi không khóa, ta không thể gọi `free(node)` ngay khi gỡ nút khỏi danh sách vì một luồng đọc khác có thể đang giữ con trỏ tới `node` đó! Hai giải pháp công nghiệp thống trị năm 2026 là:
       - **Hazard Pointers (Con trỏ Nguy hiểm)**: Mỗi luồng công bố địa chỉ nút mình đang đọc vào một khe công khai (*hazard slot*) trước khi truy cập; luồng xóa chỉ được `free()` nút khi không có hazard slot nào còn trỏ tới nó. Kỹ thuật này quan trọng đến mức đã được chuẩn hóa trực tiếp vào **C++26 (`<hazard_pointer>`)**.
       - **Epoch-Based Reclamation (EBR)** (như `crossbeam-epoch` trong Rust và tương đồng về tư tưởng với **RCU** trong nhân Linux): Chia thời gian thành các kỷ nguyên (*epochs*); một nút bị gỡ ở kỷ nguyên $e$ chỉ được giải phóng khi mọi luồng hoạt động đều đã tiến qua kỷ nguyên $e + 2$, giúp đường đọc nhanh gần như bằng 0 chi phí nguyên tử.
:::

---

## 5.5. Tóm tắt & Bài học Thiết kế Chương 5

1. **Đồng thời biến phép toán đơn giản thành hỗn loạn**: Chuỗi `load → add → store` không nguyên tử tạo ra *race condition* và khiến chương trình trở nên bất định; cần *mutual exclusion* để bảo vệ các *critical sections*.
2. **Dùng đúng POSIX Thread API**: Luôn khởi tạo khóa/CV, kiểm tra mọi mã lỗi trả về, tuyệt đối không trả con trỏ tới biến stack từ luồng con, và nói không với *ad hoc synchronization*.
3. **Khóa thực tế là sự cộng hưởng giữa Phần cứng và Hệ điều hành**: Lệnh nguyên tử (`Test-And-Set`, `CAS`, `LL/SC`, `Fetch-And-Add`) bảo đảm tính đúng đắn và công bằng; cơ chế ngủ có kiểm soát của nhân (`setpark`/`park` hay `futex_wait`/`futex_wake`) và chiến lược *Two-Phase* triệt tiêu lãng phí CPU và *wakeup/waiting race*.
4. **Đo đạc trước khi tối ưu hóa đồng thời**: Bắt đầu từ khóa hạt thô đúng đắn (Định luật Knuth), sau đó áp dụng có chọn lọc *Approximate Counters* (chú ý căn chỉnh cache-line chống *False Sharing*), *Dummy Node* tách đầu/đuôi như Michael & Scott Queue, hoặc *Lock Striping* cho bảng băm — tránh những cấu trúc phức tạp như *Hand-over-Hand* khi chi phí khóa vượt quá lợi ích song song.
