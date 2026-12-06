# Chương 6: Biến Điều kiện, Semaphore, Đồng thời Hướng Sự kiện & Lỗi Đồng thời Kinh điển

Ở Chương 5, chúng ta đã làm chủ **Khóa (Locks)** — công cụ bảo đảm tính **loại trừ tương hỗ (mutual exclusion)** cho các vùng găng. Tuy nhiên, trong lập trình hệ thống thực tế, khóa chỉ giải quyết được một nửa bài toán đồng thời. Nửa còn lại — vừa phổ biến vừa tinh vi hơn — là **đồng bộ hóa theo điều kiện và thứ tự (signaling & ordering)**: làm sao để một luồng tạm dừng (ngủ) một cách hiệu quả khi một trạng thái logic chưa thỏa mãn (chẳng hạn hàng đợi đang rỗng, bộ đệm đã đầy, hoặc luồng con chưa hoàn tất), và được đánh thức chính xác khi trạng thái đó thay đổi?

Chương 6 giải phẫu toàn bộ bốn chương còn lại của Trụ cột Đồng thời trong OSTEP: **`threads-cv`** (Chương 30 — Biến điều kiện), **`threads-sema`** (Chương 31 — Semaphore của Dijkstra), **`threads-bugs`** (Chương 32 — Phân loại lỗi đồng thời thực tế & Deadlock), và **`threads-events`** (Chương 33 — Đồng thời hướng sự kiện). Qua từng phân tích dấu vết luồng (*thread trace*) chi tiết, chúng ta sẽ thấy vì sao một câu lệnh `if` tưởng chừng vô hại có thể phá sập cả máy chủ, làm thế nào bốn điều kiện Coffman sinh ra *deadlock*, và tại sao cuộc tranh luận giữa **Threads** và **Events** lại dẫn thẳng tới cuộc cách mạng `io_uring` và `async/await` năm 2026.

---

## 6.1. Biến Điều kiện (Condition Variables) & Bài toán Producer/Consumer

### Định nghĩa & Hai Lỗi Kinh điển Khi Tự Cài đặt `join()`

Xét bài toán luồng cha tạo luồng con rồi chờ luồng con chạy xong mới in `"parent: end"`. Giải pháp quay chờ bằng biến cờ `while (done == 0) ;` cực kỳ lãng phí CPU. Để đưa luồng vào trạng thái ngủ và đánh thức đúng lúc, ta sử dụng **Biến điều kiện (Condition Variable — CV)** — khái niệm bắt nguồn từ *private semaphores* của Dijkstra (1968) và được C.A.R. Hoare đặt tên trong công trình *Monitors* (1974).

Về bản chất, một biến điều kiện `pthread_cond_t c` là **một hàng đợi tường minh** nơi các luồng tự đưa mình vào ngủ khi điều kiện thực thi chưa thỏa mãn, thông qua hai thao tác cốt lõi luôn gắn liền với một mutex `m`:
- `pthread_cond_wait(pthread_cond_t *c, pthread_mutex_t *m)`: Yêu cầu luồng gọi **phải đang giữ khóa `m`**; thao tác này thực hiện **nguyên tử** việc nhả khóa `m` và đưa luồng vào trạng thái ngủ trên hàng đợi `c`. Khi được đánh thức sau đó, nó **tự động chiếm lại khóa `m`** trước khi trả về cho mã gọi.
- `pthread_cond_signal(pthread_cond_t *c)`: Đánh thức một luồng đang ngủ trên hàng đợi `c` (nếu có); nếu không có luồng nào đang ngủ thì không làm gì cả.

Phiên bản cài đặt `thr_join()` và `thr_exit()` chuẩn mực trong OSTEP (Hình 30.3):

```c
int done = 0;
pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;
pthread_cond_t  c = PTHREAD_COND_INITIALIZER;

void thr_exit() {
    Pthread_mutex_lock(&m);
    done = 1;
    Pthread_cond_signal(&c);
    Pthread_mutex_unlock(&m);
}

void thr_join() {
    Pthread_mutex_lock(&m);
    while (done == 0)
        Pthread_cond_wait(&c, &m);
    Pthread_mutex_unlock(&m);
}
```

Để hiểu sâu vai trò bắt buộc của từng thành phần trong đoạn mã 12 dòng trên, OSTEP thử bỏ từng thành phần và chứng minh hệ thống lập tức hỏng:

1. **Thử bỏ biến trạng thái `done` (Hình 30.4)**: Nếu `thr_exit()` chỉ gọi `signal(&c)` và `thr_join()` chỉ gọi `wait(&c, &m)`, chuyện gì xảy ra khi luồng con chạy xong **trước** khi luồng cha kịp vào `thr_join()`? Luồng con bắn `signal(&c)` vào hàng đợi trống (tín hiệu tan biến vào không trung!), sau đó luồng cha mới gọi `wait(&c, &m)` và **ngủ mãi mãi**! Do đó, **biến trạng thái (`done`) là bắt buộc** để ghi nhớ sự kiện đã xảy ra hay chưa.
2. **Thử bỏ khóa mutex `m` (Hình 30.5)**: Luồng cha kiểm tra `if (done == 0)` (đúng!), nhưng ngay trước khi gọi `wait(&c)` thì bị ngắt chuyển sang luồng con. Luồng con đặt `done = 1` và gọi `signal(&c)` (chưa ai ngủ!). Luồng cha chạy lại, tiếp tục chui vào `wait(&c)` và **ngủ vĩnh viễn** (đúng lỗi *Lost Wakeup*!). Chính sự kết hợp nguyên tử *nhả khóa + ngủ* của `pthread_cond_wait(&c, &m)` kết hợp với quy tắc **luôn giữ khóa `m` khi sửa biến trạng thái và khi gọi `signal()`** đã khóa chặt khe hở này.

### Giải phẫu Bài toán Producer/Consumer (Bounded Buffer) qua 3 Phiên bản

Bài toán **Nhà sản xuất / Người tiêu dùng (Producer/Consumer)** hay **Bộ đệm Hữu hạn (Bounded Buffer)** do Dijkstra đặt ra năm 1972 xuất hiện khắp mọi hệ thống thực tế: hàng đợi công việc HTTP trong máy chủ web đa luồng, hay đường ống UNIX `grep foo file.txt | wc -l` (tiến trình `grep` là producer đẩy dòng văn bản vào bộ đệm nhân của `pipe`, tiến trình `wc` là consumer rút dòng ra đếm).

Giả sử ban đầu ta dùng bộ đệm đơn 1 ô (`int buffer; int count = 0;`) với hàm `put(value)` (khẳng định `assert(count == 0); count = 1;`) và `get()` (khẳng định `assert(count == 1); count = 0;`). Hãy theo dõi hai lỗi chết người khi có **nhiều Producer hoặc nhiều Consumer** (chẳng hạn 1 Producer `Tp` và 2 Consumer `Tc1`, `Tc2`):

#### Phiên bản 1 (Lỗi 1 — Dùng `if` với 1 CV, Hình 30.8 & 30.9): Thảm họa Chen ngang dưới Ngữ nghĩa Mesa

```c
// PHIÊN BẢN LỖI V1: Dùng if và chỉ 1 biến điều kiện cond
void *consumer(void *arg) {
    for (int i = 0; i < loops; i++) {
        Pthread_mutex_lock(&mutex);        // c1
        if (count == 0)                    // c2: NGUY HIỂM! Dùng if thay vì while
            Pthread_cond_wait(&cond, &mutex); // c3
        int tmp = get();                   // c4: assert(count == 1) SẼ NỔ!
        Pthread_cond_signal(&cond);        // c5
        Pthread_mutex_unlock(&mutex);      // c6
    }
}
```

Hãy theo dõi dấu vết đan xen thực thi (Hình 30.9 OSTEP):

```text
  Bước  Tc1 (Consumer 1)     Tc2 (Consumer 2)     Tp (Producer)         count  Diễn biến
  ────  ───────────────────  ───────────────────  ────────────────────  ─────  ───────────────────────────────
   1    c1, c2, c3 -> SLEEP  Ready                Ready                   0    Bộ đệm rỗng, Tc1 đi ngủ
   2    Sleep                Ready                p1, p2, p4 (put)        1    Tp nạp 1 phần tử vào buffer
   3    READY (được wake!)   Ready                p5 (signal) -> p6       1    Tp đánh thức Tc1 (chuyển Ready)
   4    Ready                Ready                p1, p2, p3 -> SLEEP     1    Tp lặp vòng sau, thấy đầy -> ngủ
   5    Ready                c1, c2, c4 (get!)    Sleep                   0    Tc2 CHEN NGANG cướp phần tử!
   6    Ready                c5 (wake Tp), c6     READY                   0    Tc2 tiêu thụ xong, đánh thức Tp
   7    c4: get() -> CRASH!  Ready                Ready                   0    Tc1 tỉnh dậy, KHÔNG kiểm tra lại!
```

Tại bước 3, khi `Tp` gọi `signal()`, `Tc1` chỉ được chuyển từ `SLEEP` sang trạng thái **`READY`** (sẵn sàng chạy), **không hề được chạy ngay lập tức**! Khoảng thời gian giữa lúc `Tc1` được đánh thức và lúc `Tc1` thực sự tái chiếm CPU & mutex cho phép `Tc2` lẻn vào vét sạch dữ liệu. Khi `Tc1` tỉnh dậy từ `c3`, vì dùng câu lệnh `if`, nó mù quáng chạy thẳng xuống `c4: get()` trên bộ đệm đã rỗng và làm chương trình sập ngay tại `assert(count == 1)`!

Đây chính là hệ quả trực tiếp của **Ngữ nghĩa Mesa (Mesa Semantics)** (Lampson & Redell, 1980): tín hiệu `signal()` chỉ là một **gợi ý (hint)** rằng trạng thái *có thể* đã thay đổi, tuyệt đối không đảm bảo trạng thái vẫn còn giữ nguyên vào khoảnh khắc luồng chờ chạy lại. Do đó, OSTEP khắc ghi quy tắc bất biến:

> **Quy tắc Vàng với Condition Variable: LUÔN LUÔN dùng vòng lặp `while`, KHÔNG BAO GIỜ dùng `if`!**

#### Phiên bản 2 (Lỗi 2 — Dùng `while` nhưng vẫn chỉ có 1 CV, Hình 30.10 & 30.11): Cả Hệ thống Ngủ Chết

Đổi `if` thành `while` sửa xong lỗi thứ nhất, nhưng với 1 biến điều kiện `cond` dùng chung cho cả Producer lẫn Consumer, hệ thống rơi vào bẫy thứ hai (Hình 30.11):
1. `Tc1` và `Tc2` lần lượt chạy trước, thấy `count == 0` nên cả hai đều ngủ trên cùng hàng đợi `cond`.
2. `Tp` chạy, nạp 1 phần tử (`count = 1`), gọi `signal(&cond)` đánh thức `Tc1`, rồi lặp vòng kế tiếp thấy `count == 1` nên **`Tp` cũng đi ngủ trên chính `cond`**. Lúc này hàng đợi `cond` chứa cả `Tc2` (Consumer) và `Tp` (Producer).
3. `Tc1` tỉnh dậy, kiểm tra `while (count == 0)` (sai), lấy phần tử ra (`count = 0`), rồi gọi `signal(&cond)` để báo *"có chỗ trống"*.
4. **Thảm họa**: Vì chỉ có 1 hàng đợi `cond`, lời gọi `signal(&cond)` của `Tc1` có thể đánh thức nhầm **`Tc2`** thay vì `Tp`! `Tc2` tỉnh dậy, kiểm tra `while (count == 0)` (đúng!) nên **quay lại ngủ tiếp**. `Tc1` quay vòng mới, thấy `count == 0` cũng đi ngủ. Còn `Tp` chưa bao giờ được đánh thức! **Cả ba luồng `Tc1`, `Tc2`, `Tp` ngủ bất tỉnh vĩnh viễn!**

#### Phiên bản 3 (Hoàn chỉnh — 2 Biến Điều kiện `empty`, `fill` + `while` + Bộ đệm Vòng `MAX`, Hình 30.13 & 30.14)

Giải pháp triệt để là **định hướng tín hiệu bằng 2 biến điều kiện riêng biệt** — Producer chỉ chờ trên `empty` và đánh thức `fill`; Consumer chỉ chờ trên `fill` và đánh thức `empty` — đồng thời mở rộng bộ đệm thành hàng đợi vòng kích thước `MAX` để giảm chuyển ngữ cảnh và tăng thông lượng song song:

```c
int buffer[MAX];
int fill_ptr = 0, use_ptr = 0, count = 0;

void put(int value) {
    buffer[fill_ptr] = value;
    fill_ptr = (fill_ptr + 1) % MAX;
    count++;
}

int get() {
    int tmp = buffer[use_ptr];
    use_ptr = (use_ptr + 1) % MAX;
    count--;
    return tmp;
}

pthread_cond_t  empty = PTHREAD_COND_INITIALIZER;
pthread_cond_t  fill  = PTHREAD_COND_INITIALIZER;
pthread_mutex_t mutex = PTHREAD_MUTEX_INITIALIZER;

void *producer(void *arg) {
    for (int i = 0; i < loops; i++) {
        Pthread_mutex_lock(&mutex);
        while (count == MAX)                 // Chờ khi bộ đệm đầy
            Pthread_cond_wait(&empty, &mutex);
        put(i);
        Pthread_cond_signal(&fill);          // Đánh thức ĐÍCH DANH Consumer!
        Pthread_mutex_unlock(&mutex);
    }
}

void *consumer(void *arg) {
    for (int i = 0; i < loops; i++) {
        Pthread_mutex_lock(&mutex);
        while (count == 0)                   // Chờ khi bộ đệm rỗng
            Pthread_cond_wait(&fill, &mutex);
        int tmp = get();
        Pthread_cond_signal(&empty);         // Đánh thức ĐÍCH DANH Producer!
        Pthread_mutex_unlock(&mutex);
        printf("%d\n", tmp);
    }
}
```

### Điều kiện Bao phủ (Covering Conditions) & `pthread_cond_broadcast()`

Không phải lúc nào luồng phát tín hiệu cũng biết chính xác *nên đánh thức luồng nào*. OSTEP trích dẫn ví dụ kinh điển từ hệ điều hành Pilot (Lampson & Redell, 1980) — một thư viện cấp phát bộ nhớ đa luồng (Hình 30.15):
- Hiện tại `bytesLeft == 0`. Luồng `Ta` gọi `allocate(100)` và đi ngủ trên CV `c`. Tiếp theo, luồng `Tb` gọi `allocate(10)` và cũng đi ngủ trên `c`.
- Luồng `Tc` gọi `free(50)` làm `bytesLeft` tăng lên `50`. Nếu `Tc` chỉ gọi `pthread_cond_signal(&c)`, hệ thống có thể đánh thức nhầm **`Ta`** (cần 100 byte > 50 byte) nên `Ta` lại quay vào ngủ, trong khi **`Tb`** (chỉ cần 10 byte $\le$ 50 byte) bị bỏ rơi ngủ vĩnh viễn!
- **Giải pháp**: Thay `pthread_cond_signal(&c)` bằng **`pthread_cond_broadcast(&c)`** để đánh thức **tất cả** các luồng đang chờ trên `c`. Mọi luồng sẽ lần lượt giành mutex và kiểm tra lại điều kiện `while (bytesLeft < size)`: `Tb` thỏa mãn và lấy 10 byte, còn `Ta` không đủ nên tự quay lại ngủ. Lampson và Redell gọi đây là **Điều kiện Bao phủ (Covering Condition)** — đánh đổi tính đơn giản và chắc chắn đúng lấy chi phí hiệu năng từ những lần đánh thức thừa (*thundering herd*). Lưu ý: nếu chương trình Producer/Consumer của bạn chỉ chạy đúng khi đổi `signal` thành `broadcast`, rất có thể bạn đã thiết kế thiếu CV (như Lỗi V2 ở trên) — hãy sửa gốc rễ thay vì lạm dụng `broadcast`!

---

:::concept Ngữ nghĩa Mesa vs Ngữ nghĩa Hoare & Nguyên nhân Nội tại của Spurious Wakeups
Tại sao hầu như 100% hệ điều hành thực tế (Linux NPTL, Windows SRW/Condition Variables, macOS, Java, C++ `std::condition_variable`, Rust `Condvar`) đều chọn **Ngữ nghĩa Mesa** thay vì **Ngữ nghĩa Hoare**, và vì sao vẫn tồn tại hiện tượng **đánh thức giả (spurious wakeups)**?

1. **Ngữ nghĩa Hoare (1974)**: Định nghĩa rằng ngay khi luồng `A` gọi `signal()`, hệ điều hành **phải lập tức chuyển quyền thực thi và trao thẳng mutex cho luồng chờ `B`** (đình chỉ ngay luồng `A`). Với Hoare semantics, câu lệnh `if` mới đúng về mặt lý thuyết vì không luồng nào kịp chen ngang. Tuy nhiên, trên phần cứng đa lõi SMP hiện đại, ép bộ lập lịch chuyển ngữ cảnh đồng bộ tức thì sang đúng luồng `B` (có thể đang gắn ở lõi khác) phá vỡ hoàn toàn tính tối ưu lập lịch, tăng mạnh độ trễ và gây cực kỳ nhiều chuyển ngữ cảnh dư thừa.
2. **Ngữ nghĩa Mesa (1980)**: `signal()` chỉ đánh dấu luồng `B` là `READY` (đưa vào hàng đợi chạy của bộ lập lịch) trong khi luồng `A` tiếp tục chạy bình thường tới khi `unlock()`. Thiết kế này đơn giản, hiệu năng cao vượt trội trên đa lõi, nhưng đẩy trách nhiệm kiểm tra lại điều kiện về vòng lặp `while` phía người lập trình.
3. **Spurious Wakeups (Đánh thức Giả)**: Ngay cả khi chỉ có 1 luồng chờ và không có luồng nào khác chen ngang, chuẩn POSIX vẫn cho phép `pthread_cond_wait()` **tỉnh dậy dù chưa có `signal()` tương ứng**! Nguyên nhân nằm ngay trong tầng nhân (như Linux `futex` và cơ chế tín hiệu UNIX): khi một tiến trình nhận tín hiệu hệ thống (`EINTR`), hoặc khi thư viện glibc tối ưu hóa tránh giữ khóa nội bộ nặng nề trên đường `signal`/`wait` (như bài phân tích trong trang `man 3 pthread_cond_signal`), lời gọi ngủ có thể bị ngắt sớm và trả về người dùng. Vì vậy, vòng lặp `while` bảo vệ chương trình đồng thời trước **cả hai mối đe dọa**: luồng khác chen ngang (Mesa) lẫn đánh thức giả từ nhân!
:::

---

## 6.2. Semaphore của Dijkstra, Các Bài toán Kinh điển & Zemaphore

### Định nghĩa & Quy tắc Chọn Giá trị Khởi tạo

Trước khi Lock và Condition Variable được tách làm hai khái niệm riêng, Edsger Dijkstra (trong hệ điều hành *THE* năm 1968) đã phát minh ra **Semaphore** như một nguyên thủy đồng bộ thống nhất duy nhất có thể đảm nhận **cả vai trò khóa lẫn vai trò điều kiện thứ tự**. Một semaphore là một đối tượng chứa một giá trị nguyên được thao tác nguyên tử qua hai hàm (lịch sử Dijkstra gọi là `P()` — *prolaag / passering* và `V()` — *verhoog / vrijgave*; chuẩn POSIX `<semaphore.h>` gọi là `sem_wait()` và `sem_post()`):

```c
// Ngữ nghĩa nguyên tử của POSIX Semaphore (sem_init(&s, 0, init_val))
int sem_wait(sem_t *s) {
    // Giảm giá trị s đi 1
    // Nếu giá trị mới của s < 0 -> Đưa luồng gọi vào hàng đợi ngủ!
}

int sem_post(sem_t *s) {
    // Tăng giá trị s lên 1
    // Nếu có >= 1 luồng đang ngủ chờ (giá trị cũ < 0) -> Đánh thức 1 luồng!
}
```

**Bất biến quan trọng của Semaphore Dijkstra**: Khi giá trị của semaphore là số âm $-k$, trị tuyệt đối $k$ chính bằng **số lượng luồng đang ngủ chờ** trên semaphore đó. Để không bao giờ nhầm lẫn giá trị khởi tạo ban đầu `init_val`, hãy dùng quy tắc trực giác của Perry Kivolowitz trong OSTEP: **hãy đặt giá trị ban đầu bằng số lượng tài nguyên bạn sẵn sàng cấp phát ngay lập tức sau khi khởi tạo**:

1. **Binary Semaphore (Dùng làm Khóa — Mutual Exclusion)**: Khởi tạo **`1`** (sẵn sàng cho đúng 1 luồng vào vùng găng ngay lập tức).
   - Luồng `T0` gọi `sem_wait(&m)`: `1 → 0` ($\ge 0$, tiếp tục vào vùng găng).
   - Luồng `T1` đến khi `T0` chưa thoát, gọi `sem_wait(&m)`: `0 → -1` ($< 0$, ngủ!).
   - `T0` gọi `sem_post(&m)`: `-1 → 0`, đánh thức `T1` chạy tiếp vùng găng rồi `T1` gọi `sem_post(&m)` trả về `1`.
2. **Semaphore Định thứ tự (Ordering — Cha chờ Con)**: Khởi tạo **`0`** (chưa có sự kiện hoàn tất nào để trao lúc ban đầu).
   - *Trường hợp 1 (Cha gọi `sem_wait` trước)*: `0 → -1` (Cha ngủ) → Con xong gọi `sem_post` (`-1 → 0`, đánh thức Cha).
   - *Trường hợp 2 (Con chạy xong trước)*: Con gọi `sem_post` (`0 → 1`, không ai ngủ) → Cha sau đó gọi `sem_wait` (`1 → 0`, không phải ngủ mà đi thẳng qua!). Khác với CV, bản thân số nguyên bên trong Semaphore đã tự đóng vai trò lưu trạng thái!

### Producer/Consumer bằng Semaphore & Bẫy Deadlock Phạm vi Khóa

Dùng hai Counting Semaphore `empty` (khởi tạo `MAX` — số ô trống sẵn có) và `full` (khởi tạo `0` — số ô đã nạp):
- **Nỗ lực 1 (chưa có mutex, Hình 31.10)**: Producer gọi `sem_wait(&empty) → put(i) → sem_post(&full)`; Consumer gọi `sem_wait(&full) → get() → sem_post(&empty)`. Với `MAX = 1`, cách này chạy đúng; nhưng khi `MAX > 1` và có nhiều Producer (`Pa`, `Pb`), cả hai cùng đi qua `sem_wait(&empty)` và cùng ghi vào `buffer[fill]` trước khi kịp tăng `fill` → **Race Condition ghi đè mất dữ liệu**!
- **Nỗ lực 2 (Thêm `mutex` sai vị trí — Bọc ngoài `empty`/`full`, Hình 31.11)**:
  - Consumer chiếm `sem_wait(&mutex)` trước rồi mới gọi `sem_wait(&full)`. Khi bộ đệm rỗng, Consumer **đi ngủ trong khi vẫn ôm chặt `mutex`**!
  - Producer chạy vào, gọi `sem_wait(&mutex)` để có thể nạp dữ liệu và `post(&full)` → bị kẹt vĩnh viễn vì Consumer đang giữ `mutex` → **DEADLOCK kinh điển**!
- **Giải pháp Hoàn chỉnh (Thu hẹp phạm vi `mutex` vào bên trong, Hình 31.12)**:

```c
void *producer(void *arg) {
    for (int i = 0; i < loops; i++) {
        sem_wait(&empty);    // 1. Xin chỗ trống TRƯỚC
        sem_wait(&mutex);    // 2. Chỉ khóa vùng găng truy cập buffer
        put(i);
        sem_post(&mutex);    // 3. Nhả khóa ngay
        sem_post(&full);     // 4. Báo có phần tử mới
    }
}

void *consumer(void *arg) {
    for (int i = 0; i < loops; i++) {
        sem_wait(&full);     // 1. Xin phần tử đầy TRƯỚC
        sem_wait(&mutex);    // 2. Chỉ khóa vùng găng truy cập buffer
        int tmp = get();
        sem_post(&mutex);    // 3. Nhả khóa ngay
        sem_post(&empty);    // 4. Báo có chỗ trống mới
        printf("%d\n", tmp);
    }
}
```

### Reader-Writer Lock, Bài toán 5 Triết gia & Tiết lưu Luồng

1. **Khóa Đọc–Ghi (Reader-Writer Lock — Courtois, Heymans & Parnas, 1971, Hình 31.13)**:
   Cho phép **nhiều luồng đọc đồng thời**, nhưng **chỉ 1 luồng ghi độc quyền** (không chung với bất kỳ luồng đọc hay ghi nào khác):

```c
typedef struct _rwlock_t {
    sem_t lock;       // Binary semaphore bảo vệ biến đếm readers
    sem_t writelock;  // Cho phép 1 Writer HOẶC N Readers
    int   readers;    // Số luồng đọc hiện đang trong vùng găng
} rwlock_t;

void rwlock_acquire_readlock(rwlock_t *rw) {
    sem_wait(&rw->lock);
    rw->readers++;
    if (rw->readers == 1)          // Luồng đọc ĐẦU TIÊN khóa chặn mọi Writer
        sem_wait(&rw->writelock);
    sem_post(&rw->lock);
}

void rwlock_release_readlock(rwlock_t *rw) {
    sem_wait(&rw->lock);
    rw->readers--;
    if (rw->readers == 0)          // Luồng đọc CUỐI CÙNG mở đường cho Writer
        sem_post(&rw->writelock);
    sem_post(&rw->lock);
}

void rwlock_acquire_writelock(rwlock_t *rw) { sem_wait(&rw->writelock); }
void rwlock_release_writelock(rwlock_t *rw) { sem_post(&rw->writelock); }
```

   - **Điểm yếu chí tử (Writer Starvation)**: Nếu các luồng đọc liên tục nối đuôi nhau đi vào khiến `rw->readers` không bao giờ tụt về `0`, luồng ghi chờ trên `writelock` sẽ bị **bỏ đói vô thời hạn**! (Để vá, cần thêm một khóa cổng *turnstile* chặn các luồng đọc đến sau khi đã có luồng ghi đang xếp hàng).
   - **Định luật Hill (*Simple and Dumb Can Be Better*)**: OSTEP dẫn chứng bài báo nổi tiếng của Cantrill & Bonwick (2008) rằng chi phí phụ trội của Reader-Writer Lock (tăng/giảm biến đếm `readers` nguyên tử trên cùng một dòng cache) thường làm nó **chậm hơn một mutex đơn giản** nếu vùng găng đọc ngắn!

2. **Bài toán 5 Triết gia Ăn tối (The Dining Philosophers — Dijkstra, 1971)**:
   Năm triết gia $P_0 \dots P_4$ ngồi quanh bàn tròn xen kẽ 5 chiếc nĩa $f_0 \dots f_4$ (`left(p) = p`, `right(p) = (p + 1) % 5`). Để ăn, triết gia cần cầm cả nĩa trái lẫn nĩa phải.
   - *Cách làm sai*: Mọi triết gia đều gọi `sem_wait(&forks[left(p)])` rồi `sem_wait(&forks[right(p)])`. Nếu cả 5 cùng cầm nĩa trái cùng lúc ($P_0$ giữ $f_0$, ..., $P_4$ giữ $f_4$), cả bàn lập tức rơi vào **Deadlock vòng tròn**!
   - *Giải pháp phá chu trình của Dijkstra (Hình 31.16)*: Chỉ cần thay đổi thứ tự lấy nĩa của **một triết gia duy nhất** (ví dụ $P_4$ lấy nĩa phải $f_0$ trước, rồi mới lấy nĩa trái $f_4$; các triết gia $P_0 \dots P_3$ vẫn lấy trái trước phải). Chu trình chờ khép kín bị bẻ gãy hoàn toàn — luôn có ít nhất một triết gia ăn được và giải phóng nĩa cho bàn ăn!

3. **Tiết lưu Luồng (Thread Throttling / Admission Control)**:
   Như Linus Torvalds từng chỉ ra (1999), một ứng dụng cực kỳ thực tiễn của Counting Semaphore là giới hạn tối đa $K$ luồng được phép đi vào một vùng mã ngốn nhiều RAM cùng lúc (`sem_init(&throttle, 0, K)`), ngăn tổng nhu cầu bộ nhớ vượt quá RAM vật lý và đẩy hệ thống vào thảm họa *thrashing* (tráo trang đĩa liên miên).

### Cài đặt Zemaphore từ Lock + CV & Giới hạn của Sự Tổng quát hóa

Ta có thể xây dựng Semaphore (OSTEP gọi vui là **Zemaphore**) chỉ bằng đúng 1 mutex, 1 CV và 1 số nguyên `value` (Hình 31.17):

```c
typedef struct __Zem_t {
    int             value;
    pthread_cond_t  cond;
    pthread_mutex_t lock;
} Zem_t;

void Zem_wait(Zem_t *s) {
    Mutex_lock(&s->lock);
    while (s->value <= 0)
        Cond_wait(&s->cond, &s->lock);
    s->value--;
    Mutex_unlock(&s->lock);
}

void Zem_post(Zem_t *s) {
    Mutex_lock(&s->lock);
    s->value++;
    Cond_signal(&s->cond);
    Mutex_unlock(&s->lock);
}
```

Điểm tinh tế: khác với định nghĩa gốc của Dijkstra, giá trị `s->value` của Zemaphore **không bao giờ giảm xuống dưới `0`** (trùng khớp với cách cài đặt thực tế của Linux `sem_t`!).

---

:::concept Tại sao Xây dựng Condition Variable từ Semaphore Lại Là Một Cạm bẫy Khét tiếng?
Ngược lại với Zemaphore (chỉ mất 15 dòng để dựng Semaphore từ Lock + CV), việc cố gắng cài đặt ngược lại **Condition Variable dựa trên Semaphore** lại khó đến mức nhiều chuyên gia đồng thời kỳ cựu nhất thế giới — trong đó có **Andrew Birrell** (tác giả tài liệu hướng dẫn đa luồng kinh điển tại DEC/Microsoft Research, 2004) — từng mắc hàng loạt lỗi vi tế khi dựng CV trên Windows trước thời Windows Vista!

Căn nguyên của sự bất đối xứng nằm ở chỗ **Semaphore lưu trữ trạng thái tích lũy (có bộ nhớ), còn Condition Variable thì KHÔNG (stateless)**:
- Nếu cài đặt ngây thơ `CV_wait(cv, m)` thành `unlock(m); sem_wait(cv->sem); lock(m);` và `CV_signal(cv)` thành `sem_post(cv->sem);`:
  1. **Lỗi Mất Nguyên tử giữa `unlock` và `sem_wait`**: Nếu luồng báo hiệu chen vào giữa `unlock(m)` và `sem_wait()`, tín hiệu sẽ làm tăng semaphore lên `1`. Điều này nghe có vẻ ổn cho 1 luồng, **nhưng lại phá vỡ ngữ nghĩa CV**: nếu không có ai đang chờ khi `signal()` được gọi, `signal()` phải là một phép không làm gì (*no-op*), chứ KHÔNG được "tích lũy vé đánh thức" cho một luồng gọi `wait()` mãi về sau!
  2. **Lỗi Cướp Tín hiệu & Đánh thức Sai trong `broadcast()`**: Khi thêm biến đếm `waiters` để chỉ gọi `sem_post()` khi `waiters > 0`, vẫn nảy sinh race giữa lúc `signal()` tăng semaphore và lúc luồng mới gọi `wait()` cướp mất vé của luồng cũ đang nằm trong hàng đợi, hoặc lỗi không công bằng khi `broadcast()` giải phóng đồng loạt nhiều luồng mà không có thêm một semaphore cổng thứ hai (*handshake semaphore*) để đồng bộ ngược lại với bên gọi `broadcast()`.

Đó là lý do Butler Lampson cảnh báo: *"Đừng tổng quát hóa quá mức; những sự tổng quát hóa thường sai lầm."* Tách bạch **Lock** (bảo vệ bất biến) và **Condition Variable** (chờ điều kiện trạng thái) tỏ ra tự nhiên, rõ ràng và ít lỗi hơn hẳn việc ép mọi thứ vào Semaphore!
:::

---

## 6.3. Lỗi Đồng thời Kinh điển (`threads-bugs`): Phi-Deadlock & Deadlock

Chương 32 OSTEP đặt trọng tâm vào thực chứng kỹ thuật, dựa trên công trình khảo sát nổi tiếng của **Shan Lu et al. (ASPLOS 2008)** phân tích 105 lỗi đồng thời thực tế đã được phát hiện và vá trong bốn dự án mã nguồn mở đồ sộ:

| Ứng dụng Thực tế | Loại Hệ thống | Lỗi Phi-Deadlock (Non-Deadlock) | Lỗi Khóa chết (Deadlock) | Tổng số Lỗi |
| :--- | :--- | :---: | :---: | :---: |
| **MySQL** | Hệ quản trị CSDL | 14 | 9 | 23 |
| **Apache** | Máy chủ Web | 13 | 4 | 17 |
| **Mozilla** | Trình duyệt Web | 41 | 16 | 57 |
| **OpenOffice** | Bộ Ứng dụng Văn phòng | 6 | 2 | 8 |
| **Tổng cộng** | | **74 (70,5%)** | **31 (29,5%)** | **105 (100%)** |

Phát hiện chấn động của nghiên cứu: **lỗi Phi-Deadlock chiếm đa số (hơn 70%)**, và **97% tổng số lỗi Phi-Deadlock** rơi gọn vào đúng **hai mẫu lỗi kinh điển**:

### 1. Hai Mẫu Lỗi Phi-Deadlock Thống trị Thực tế

#### (a) Vi phạm Tính Nguyên tử (Atomicity-Violation Bugs)
Định nghĩa: *"Tính khả tuần tự mong muốn giữa nhiều phép truy cập bộ nhớ bị vi phạm — một đoạn mã được ngầm định phải chạy nguyên tử nhưng lại không được bảo vệ thực sự khi thực thi."*

Ví dụ thực tế từ mã nguồn **MySQL** (Hình 32.2):
```c
// Thread 1 (đọc kiểm tra rồi dùng)       // Thread 2 (xóa con trỏ)
if (thd->proc_info) {                     thd->proc_info = NULL;
    fputs(thd->proc_info, ...);
}
```
Nếu `Thread 1` kiểm tra thấy `thd->proc_info != NULL`, sau đó bị ngắt trước dòng `fputs()`, `Thread 2` chen vào gán `thd->proc_info = NULL`. Khi `Thread 1` chạy tiếp, `fputs(NULL, ...)` lập tức gây **NULL-pointer dereference crash**!
**Cách sửa**: Bọc cả hai đoạn mã truy cập `thd->proc_info` bằng cùng một khóa `pthread_mutex_lock(&proc_info_lock)` (Hình 32.3).

#### (b) Vi phạm Thứ tự (Order-Violation Bugs)
Định nghĩa: *"Thứ tự mong muốn giữa hai nhóm truy cập bộ nhớ bị đảo ngược — đoạn mã A luôn phải chạy trước đoạn mã B, nhưng không có cơ chế đồng bộ nào cưỡng chế thứ tự đó."*

Ví dụ thực tế từ mã nguồn **Mozilla** (Hình 32.4):
```c
// Thread 1 (khởi tạo)                    // Thread 2 (chạy hàm mMain)
void init() {                             void mMain(...) {
    mThread = PR_CreateThread(mMain);         mState = mThread->State; // CRASH nếu chạy trước khi gán!
}                                         }
```
Nếu `Thread 2` được bộ lập lịch chạy ngay bên trong `PR_CreateThread()` **trước khi** giá trị trả về kịp gán vào biến toàn cục `mThread`, `Thread 2` sẽ giải tham chiếu `mThread == NULL` và sập ngay lập tức!
**Cách sửa**: Dùng Biến điều kiện (`mtCond`) + Mutex (`mtLock`) + cờ `mtInit` (hoặc Semaphore khởi tạo `0`) để buộc `Thread 2` chờ cho tới khi `Thread 1` hoàn tất việc gán `mThread` và đặt `mtInit = 1` rồi mới báo hiệu `pthread_cond_signal(&mtCond)` (Hình 32.5).

### 2. Khóa chết (Deadlock): 4 Điều kiện Coffman & Các Chiến lược Đối phó

**Deadlock** xảy ra khi tồn tại một chu trình chờ khép kín trên đồ thị phụ thuộc tài nguyên (ví dụ `T1` giữ `L1` và chờ `L2`, trong khi `T2` giữ `L2` và chờ `L1`). Trong hệ thống phần mềm lớn, deadlock cực kỳ khó tránh vì hai nguyên nhân cấu trúc:
1. **Phụ thuộc chéo hai chiều giữa các phân hệ lớn**: Ví dụ trong nhân HĐH, phân hệ Bộ nhớ ảo (VM) khi gặp lỗi trang phải gọi xuống Hệ thống tệp (FS) để đọc khối đĩa; ngược lại, Hệ thống tệp cần cấp phát trang RAM đệm nên lại gọi ngược lên VM!
2. **Xung đột giữa Tính Đóng gói (Encapsulation) và Khóa**: Nguyên lý hướng đối tượng giấu chi tiết khóa bên trong phương thức. Xét phương thức chuẩn `v1.AddAll(v2)` của lớp `Vector` trong Java: bên trong nó khóa `v1` rồi khóa `v2`. Nếu hai luồng đồng thời gọi `v1.AddAll(v2)` và `v2.AddAll(v1)`, chúng tạo ra **deadlock âm thầm** hoàn toàn ẩn sau giao diện tưởng chừng vô hại!

Theo định lý kinh điển của **Coffman, Elphick & Shoshani (1971)**, Deadlock xảy ra **khi và chỉ khi cả 4 điều kiện sau cùng lúc thỏa mãn**:
1. **Loại trừ tương hỗ (Mutual Exclusion)**: Tài nguyên (khóa) bị chiếm giữ độc quyền bởi tối đa một luồng.
2. **Giữ và Chờ (Hold-and-Wait)**: Luồng đang giữ ít nhất một tài nguyên lại tiếp tục yêu cầu thêm tài nguyên khác đang bị giữ bởi luồng khác.
3. **Không Trưng dụng (No Preemption)**: Tài nguyên không thể bị tước đoạt cưỡng bức khỏi luồng đang giữ mà chỉ do luồng đó tự nguyện nhả.
4. **Chờ Vòng tròn (Circular Wait)**: Tồn tại một chu trình khép kín $T_1 \to T_2 \to \dots \to T_k \to T_1$ mà mỗi luồng giữ tài nguyên luồng kế tiếp đang chờ.

**Bốn Chiến lược Phòng ngừa Deadlock (Phá vỡ 1 trong 4 Điều kiện Coffman)**:

| Điều kiện bị phá vỡ | Kỹ thuật Hiện thực trong OSTEP | Ưu điểm & Đánh đổi Thực tế |
| :--- | :--- | :--- |
| **1. Circular Wait** *(Thực tiễn nhất!)* | Áp đặt **Thứ tự Khóa Toàn phần hoặc Bán phần (Total / Partial Lock Ordering)** (vd. Linux `mm/filemap.c`: `i_mutex → i_mmap_rwsem → swap_lock`). Với hàm nhận 2 khóa tùy ý `do_something(m1, m2)`, sắp xếp tự động theo **địa chỉ bộ nhớ**: `if (m1 > m2) { lock(m1); lock(m2); } else { lock(m2); lock(m1); }` (cần xử lý riêng trường hợp `m1 == m2`). | **Hiệu năng cao, phổ biến nhất trong mọi nhân HĐH**. Nhược điểm: chỉ là kỷ luật quy ước, cần hiểu sâu toàn bộ chuỗi gọi hàm. |
| **2. Hold-and-Wait** | Bọc toàn bộ các lời gọi chiếm khóa trong một **khóa toàn cục `prevention`** (`lock(prevention); lock(L1); lock(L2); unlock(prevention);`) để chiếm mọi khóa cùng lúc nguyên tử. | Triệt tiêu hold-and-wait, nhưng **phá vỡ đóng gói** (phải biết trước mọi khóa cần dùng) và **làm giảm nghiêm trọng tính song song**. |
| **3. No Preemption** | Giao thức tự rút lui mềm bằng **`pthread_mutex_trylock()`**: chiếm `L1`, gọi `trylock(L2)`; nếu thất bại thì **`unlock(L1)` rồi nhảy `goto top` thử lại**. | Không cần thứ tự khóa toàn cục. Nhược điểm lớn: dễ sinh **Livelock** (hai luồng liên tục nhả–thử đồng bộ mà không tiến triển → phải chèn *random backoff*) và khó hoàn tác các tài nguyên trung gian đã cấp phát sau `L1`. |
| **4. Mutual Exclusion** | Loại bỏ hoàn toàn khóa bằng cấu trúc dữ liệu **Lock-Free / Wait-Free** (Herlihy 1991/1993) dùng lệnh `CompareAndSwap` (vd. `AtomicIncrement` hoặc chèn đầu danh sách liên kết `do { n->next = head; } while (!CAS(&head, n->next, n));`). | **Không bao giờ có Deadlock!** Tuy nhiên rất khó thiết kế cho cấu trúc phức tạp (xóa nút, ABA, thu hồi bộ nhớ) và vẫn có nguy cơ *livelock*. |

Ngoài phòng ngừa (*Prevention*), OSTEP còn phân tích hai hướng tiếp cận khác:
- **Tránh Deadlock qua Lập lịch (Deadlock Avoidance — Thuật toán Nhà băng / Banker's Algorithm của Dijkstra, 1964)**: Bộ lập lịch phải biết trước toàn bộ ma trận tài nguyên mà từng luồng sẽ đòi (ví dụ biết cả `T1`, `T2`, `T3` đều dùng `L1` và `L2` nên ép chạy nối tiếp trên cùng CPU 1 thay vì chạy song song trên CPU 1 & CPU 2). Cách này chỉ khả thi trong hệ thống nhúng tĩnh và làm **giảm mạnh tính song song** do quá bảo thủ.
- **Phát hiện và Phục hồi (Detect and Recover)**: Cho phép deadlock thỉnh thoảng xảy ra; một bộ phát hiện chạy định kỳ dựng đồ thị chờ (*wait-for graph*) tìm chu trình để hủy/khởi động lại giao dịch (chuẩn mực trong mọi **Hệ quản trị CSDL** như PostgreSQL/InnoDB). Theo **Định luật Tom West** (*"Không phải mọi thứ đáng làm đều đáng làm cho hoàn hảo"*), nếu một hệ điều hành chỉ deadlock mỗi năm một lần thì khởi động lại còn kinh tế hơn là đánh đổi 30% hiệu năng để phòng ngừa tuyệt đối!

---

## 6.4. Đồng thời Hướng Sự kiện (`threads-events`)

Liệu đa luồng có phải con đường duy nhất để xây dựng phần mềm đồng thời? Chương 33 OSTEP giới thiệu một trường phái kiến trúc hoàn toàn khác — **Đồng thời Hướng Sự kiện (Event-Based Concurrency)** — nền tảng của các ứng dụng GUI (John Ousterhout, 1996), máy chủ hiệu năng cao (Nginx, Redis, Flash Web Server) và runtime **Node.js**.

### Vòng lặp Sự kiện (Event Loop) & Đa hợp I/O (`select` / `poll` / `epoll`)

Mô hình hướng sự kiện hoạt động xoay quanh một **Vòng lặp Sự kiện (Event Loop)** duy nhất chạy trong một luồng đơn:

```c
while (1) {
    events = getEvents();        // Chờ một tập sự kiện I/O sẵn sàng từ nhân
    for (e in events)
        processEvent(e);         // Gọi hàm xử lý sự kiện (Event Handler) cực ngắn, KHÔNG chặn!
}
```

Vì tại mọi thời điểm chỉ có **đúng một event handler** được thực thi trên 1 luồng duy nhất, ứng dụng giành lại **quyền kiểm soát lập lịch tường minh** (chọn xử lý sự kiện nào trước) và trên máy đơn lõi **hoàn toàn không cần khóa (no locks needed)** — loại bỏ sạch sẽ mọi *race condition* và *deadlock* của đa luồng!

Để nhân thông báo các kết nối mạng nào có dữ liệu đến hoặc sẵn sàng ghi, UNIX cung cấp các lời gọi hệ thống đa hợp I/O, khởi đầu bằng **`select()`**:

```c
int select(int nfds, fd_set *readfds, fd_set *writefds,
           fd_set *errorfds, struct timeval *timeout);
```

- `select()` kiểm tra các mô tả tệp (*file descriptors*) từ `0` đến `nfds - 1` trong 3 tập bit `readfds`, `writefds`, `errorfds`; khi trả về, nó ghi đè lên các tập đó chỉ giữ lại các FD sẵn sàng.
- `timeout == NULL` làm `select()` ngủ chờ vô hạn cho đến khi có sự kiện; `timeout == 0` trả về ngay lập tức (*polling*).
- Trong vòng lặp (Hình 33.1), ứng dụng phải liên tục `FD_ZERO(&readFDs)`, đặt từng bit bằng `FD_SET(fd, &readFDs)`, gọi `select()`, rồi lại duyệt tuyến tính toàn bộ FD kiểm tra `FD_ISSET(fd, &readFDs)`. `poll()` khắc phục giới hạn cứng 1.024 FD của `select()` bằng mảng `struct pollfd`, nhưng cả hai vẫn chịu độ phức tạp $O(N)$ theo tổng số kết nối đang mở.

---

:::concept Tiến hóa Đa hợp I/O & Bài toán C10K: `select` → `poll` → `epoll` (LT vs ET)
Khi các máy chủ Internet vượt ngưỡng **10.000 kết nối đồng thời (bài toán C10K)**, cả `select()` lẫn `poll()` đều bộc lộ ba nút cổ chai nghiêm trọng:
1. **Sao chép tập FD lặp đi lặp lại User ↔ Kernel**: Mỗi lần gọi `select()`/`poll()`, toàn bộ danh sách $N$ kết nối phải được copy từ User Space vào Kernel Space và copy ngược lại.
2. **Quét tuyến tính $O(N)$**: Ngay cả khi chỉ có **3 kết nối** có gói tin đến trong số **100.000 kết nối** đang mở, cả nhân lẫn ứng dụng đều phải quét toàn bộ 100.000 FD!
3. **Giới hạn `FD_SETSIZE = 1024`** cố định khi biên dịch của `select()`.

**Linux `epoll` (và `kqueue` trên BSD/macOS)** giải quyết triệt để bài toán bằng mô hình trạng thái lưu trong nhân:
- `epoll_create1()` tạo một đối tượng epoll chứa một **cây Đỏ–Đen (Red-Black Tree)** lưu toàn bộ FD đã đăng ký (`epoll_ctl` với độ phức tạp $O(\log N)$) và một **danh sách sẵn sàng (Ready List)**.
- Khi card mạng báo ngắt có gói tin đến cho socket $X$, callback trong nhân đẩy $X$ thẳng vào Ready List trong $O(1)$.
- `epoll_wait()` chỉ trả về mảng đúng $K$ kết nối thực sự sẵn sàng ($O(K)$ thay vì $O(N)$!).
- `epoll` hỗ trợ hai chế độ kích hoạt: **Level-Triggered (LT — mặc định)**: tiếp tục báo miễn là bộ đệm còn dữ liệu chưa đọc hết (an toàn, dễ lập trình); và **Edge-Triggered (ET — `EPOLLET`)**: chỉ báo **đúng 1 lần** khi trạng thái chuyển từ rỗng sang có dữ liệu, giảm số lần gọi `epoll_wait` nhưng buộc socket phải ở chế độ `O_NONBLOCK` và ứng dụng phải đọc/ghi cạn kiệt cho tới khi nhận lỗi `EAGAIN`!
:::

---

### Điểm yếu Chí tử: Lời gọi Hệ thống Chặn, AIO Đĩa & Quản lý Ngăn xếp Thủ công

Mô hình Event Loop gặp rào cản khổng lồ ngay khi một sự kiện cần đọc tệp từ đĩa (`open()`, `read()`): **quy tắc tối thượng của máy chủ hướng sự kiện là TUYỆT ĐỐI KHÔNG BAO GIỜ CHẶN (No Blocking Calls)**. Trong máy chủ đa luồng, 1 luồng bị chặn đọc đĩa thì các luồng khác vẫn chạy bình thường. Trong Event Loop đơn luồng, **một lệnh `read()` đĩa chậm 10 ms sẽ làm đóng băng toàn bộ máy chủ cùng hàng chục nghìn kết nối khách hàng khác!**

1. **Giải pháp I/O Bất đồng bộ (Asynchronous I/O — POSIX AIO)**:
   Hệ điều hành cung cấp cấu trúc `struct aiocb` (chứa `aio_fildes`, `aio_offset`, `aio_buf`, `aio_nbytes`) cùng `aio_read(&cb)` trả về ngay lập tức trước khi đĩa đọc xong. Để biết khi nào đĩa hoàn tất, ứng dụng có hai cách:
   - *Thăm dò (Polling)*: Gọi `aio_error(&cb)` định kỳ (trả về `0` khi xong hoặc `EINPROGRESS` nếu đang chạy) — tốn công quản lý khi có hàng trăm I/O song song.
   - *Tín hiệu Ngắt (UNIX Signals)*: Cấu hình nhân bắn một tín hiệu UNIX (như `SIGIO` hay tín hiệu thời gian thực) đánh thức trình xử lý tín hiệu (*signal handler*) của tiến trình ngay khi I/O hoàn tất.
   - *Mô hình Lai (Hybrid)*: Trên các nền tảng thiếu AIO đĩa tốt, các hệ thống thực tế (như máy chủ web *Flash* của Pai et al., 1999, hay `libuv` của Node.js) dùng Event Loop cho mạng kết hợp với một **bể luồng phụ trợ (thread pool)** riêng chuyên xử lý đọc/ghi đĩa chặn!

2. **Cái giá của Sự kiện: Quản lý Ngăn xếp Thủ công (Manual Stack Management & Continuations)**:
   Hãy so sánh thao tác *"đọc tệp `fd` rồi gửi qua socket `sd`"* ở hai mô hình:
   - *Đa luồng*: Chỉ cần viết 2 dòng liên tiếp `read(fd, buf, size); write(sd, buf, size);` — biến cục bộ `sd` được **lưu tự động trên stack của luồng** trong lúc ngủ!
   - *Hướng sự kiện*: Khi handler phát `aio_read(fd, ...)` rồi thoát ngay về Event Loop, toàn bộ stack frame của nó bị hủy! Để khi I/O hoàn tất sau đó biết phải gửi dữ liệu đi đâu, lập trình viên phải tự thực hiện **quản lý ngăn xếp thủ công (manual stack management)** (Adya et al., USENIX ATC 2002): đóng gói ngữ cảnh tiếp nối gọi là **Continuation** (lưu `sd`, `buf`, trạng thái giao thức vào một bảng băm đánh chỉ mục theo `fd`), để handler kế tiếp tra cứu lại khi nhận sự kiện hoàn tất.

3. **Bốn Thách thức Chưa có Lời giải Hoàn hảo trong Mô hình Event Kinh điển**:
   - **Đa lõi (Multicore)**: Muốn tận dụng 64 lõi CPU, máy chủ phải chạy nhiều vòng lặp sự kiện song song → nếu chia sẻ trạng thái giữa các lõi, **khóa và lỗi đồng thời lập tức quay trở lại**! (Các kiến trúc hiện đại như Nginx/ScyllaDB khắc phục bằng mô hình *Shared-Nothing / Thread-per-Core*).
   - **Chặn ngầm do Lỗi trang (Implicit Page Fault Blocking)**: Dù tránh mọi lệnh đọc/ghi đĩa chặn tường minh, nếu Event Handler truy cập một vùng bộ nhớ bị đẩy ra *swap* hoặc ánh xạ `mmap()` chưa nạp vào RAM, **page fault** vẫn sẽ chặn đứng toàn bộ Event Loop!
   - **Độ giòn khi Bảo trì (Brittle Evolution)**: Nếu một hàm thư viện vô tình đổi từ không chặn sang chặn (ví dụ tra cứu DNS hoặc đọc tệp cấu hình), toàn bộ chuỗi Event Handler gọi nó phải bị "xé đôi" thành hai pha tách rời kèm *continuation*.
   - **Sự chia rẽ giữa Network I/O và Disk I/O**: Trong thế giới POSIX truyền thống, `select()`/`epoll` hoạt động hoàn hảo cho socket mạng nhưng luôn coi tệp đĩa cục bộ là "sẵn sàng" (không hỗ trợ non-blocking thực sự), buộc lập trình viên phải chắp vá hai giao diện rời rạc (`epoll` cho mạng + `POSIX AIO` / thread pool cho đĩa).

---

:::modern2026 Đồng thời & I/O Bất đồng bộ Năm 2026: Linux `io_uring`, Rust `Send`/`Sync`, Structured Concurrency & ThreadSanitizer | status=evolved
Những bài toán đau đầu nhất ở Chương 30–33 OSTEP — sự chia rẽ giữa `epoll` và AIO đĩa, nỗi ác mộng *manual stack management*, lỗi *data race* tàng hình và *deadlock* — đã có những bước tiến hóa mang tính cách mạng trong kỷ nguyên 2026:

1. **Linux `io_uring` — Cuộc Cách mạng Thống nhất Toàn bộ I/O Bất đồng bộ**:
   - Ra mắt từ Linux 5.1 (Jens Axboe) và trưởng thành hoàn toàn trên Linux 6.x năm 2026, **`io_uring`** chấm dứt vĩnh viễn sự chia rẽ giữa mạng (`epoll`) và đĩa (`POSIX AIO`) mà OSTEP Chương 33 từng chỉ trích!
   - Thay vì gọi từng syscall riêng lẻ, ứng dụng và nhân chia sẻ hai **hàng đợi vòng không khóa (lock-free ring buffers)** ánh xạ chung trong bộ nhớ: **Submission Queue (SQ)** (nơi ứng dụng đẩy hàng loạt yêu cầu bất kỳ: `read`, `write`, `accept`, `recv`, `openat`, `fsync`, `futex`...) và **Completion Queue (CQ)** (nơi nhân ghi kết quả hoàn tất).
   - Ở chế độ **`IORING_SETUP_SQPOLL`**, một luồng nhân chuyên dụng tự động quét SQ, cho phép ứng dụng đẩy và nhận **hàng triệu thao tác I/O mỗi giây với 0 lời gọi hệ thống (zero-syscall)**, hỗ trợ *registered buffers* (zero-copy) và *buffer rings*, trở thành trái tim của các CSDL/máy chủ thế hệ mới (TigerBeetle, ScyllaDB, Glommio, Tokio-uring).

2. **Hệ thống Kiểu Rust (`Send` / `Sync`) — Triệt tiêu Data Race ở Thời điểm Biên dịch**:
   - Khác với C/C++ (nơi `Atomicity Violation` và `Data Race` âm thầm biên dịch thành công rồi gây *Heisenbug* ở sản xuất), ngôn ngữ **Rust** mã hóa kỷ luật đồng thời trực tiếp vào hệ thống kiểu tĩnh thông qua hai *marker traits*:
     - **`Send`**: Cho phép chuyển quyền sở hữu giá trị sang luồng khác an toàn.
     - **`Sync`**: Cho phép nhiều luồng cùng giữ tham chiếu bất biến `&T` đồng thời (`T: Sync` $\iff$ `&T: Send`).
   - Kết hợp với **Borrow Checker** (một tham chiếu khả biến độc quyền `&mut T` **hoặc** nhiều tham chiếu bất biến `&T`, không bao giờ cả hai) và đóng gói dữ liệu trực tiếp bên trong khóa (`Mutex<T>` — bạn **không thể** chạm vào `T` nếu chưa gọi `.lock()`!), Rust chặn đứng 100% *Data Race* ngay lúc biên dịch (*Fearless Concurrency*), dù vẫn cần kỷ luật thiết kế để tránh *Deadlock* và *Logic Atomicity/Order Violations*.

3. **Xóa sổ "Manual Stack Management" bằng `async/await` & Structured Concurrency**:
   - Nỗi đau quản lý *continuation* thủ công của Chương 33 đã được trình biên dịch tự động hóa hoàn toàn nhờ **`async/await`** (Rust, C++20/23 Coroutines, Go Goroutines, Java 21+ Virtual Threads — Project Loom): lập trình viên viết mã thẳng tuần tự như đa luồng, còn trình biên dịch tự động chuyển đổi thành **máy trạng thái hữu hạn (state machine)** gọn nhẹ không cần stack OS hàng MB.
   - Song song đó, mô hình **Đồng thời có Cấu trúc (Structured Concurrency)** (Swift `TaskGroup`, Kotlin Coroutines, Python `TaskGroup`, Tokio `JoinSet`) ràng buộc chặt chẽ vòng đời mọi tác vụ con vào phạm vi khối lệnh cha — bảo đảm mọi tác vụ con đều hoàn tất hoặc bị hủy sạch sẽ (*cancellation propagation*) trước khi thoát phạm vi, triệt tiêu hoàn toàn luồng mồ côi và rò rỉ tài nguyên.

4. **Kiểm chứng Tự động Chống Lỗi Đồng thời: ThreadSanitizer (TSan), KCSAN, Lockdep & Loom**:
   - Thay vì mò mẫm bằng `printf`, quy trình CI/CD hệ thống năm 2026 bắt buộc tích hợp:
     - **ThreadSanitizer (TSan v3)** (LLVM/GCC): Dùng thuật toán vector clock *happens-before* bắt chính xác từng *data race* trên từng byte bộ nhớ với chi phí thấp hơn nhiều so với `helgrind` cũ của Valgrind.
     - **Linux Lockdep & KCSAN**: Lockdep tự động xây đồ thị thứ tự chiếm khóa lúc chạy và cảnh báo ngay lập tức mọi nguy cơ *deadlock* tiềm ẩn (kể cả khi deadlock chưa hề xảy ra trong lần chạy đó!); KCSAN săn *data race* trực tiếp trong nhân Linux 6.x.
     - **Kiểm tra Mô hình (Model Checking — Rust `loom`, TLA+)**: Khám phá có hệ thống toàn bộ các lịch trình đan xen ác ý (*malicious interleavings*) theo mô hình bộ nhớ C11 để chứng minh tuyệt đối tính đúng đắn của các nguyên thủy khóa và cấu trúc lock-free.
:::

---

## 6.5. Tóm tắt & Nguyên tắc Thực hành Chương 6

1. **Kỷ luật Biến Điều kiện**: Luôn gắn CV với một **biến trạng thái** và một **mutex**; luôn giữ mutex khi sửa trạng thái, khi gọi `wait()` và `signal()`; **luôn dùng vòng lặp `while`** để chống cả *Mesa semantics* lẫn *spurious wakeups*; dùng riêng 2 CV (`empty`, `fill`) cho Producer/Consumer và chỉ dùng `broadcast()` khi thực sự có *covering condition*.
2. **Dùng đúng Semaphore**: Đặt giá trị khởi tạo bằng số tài nguyên khả dụng ngay lập tức (`1` cho khóa, `0` cho thứ tự, `MAX` cho bộ đệm, `K` cho throttling). Luôn thu hẹp phạm vi `mutex` vào bên trong các lệnh chờ tài nguyên để tránh deadlock; thận trọng với *Writer Starvation* ở Reader-Writer Lock.
3. **Săn lùng 3 Lớp Lỗi Đồng thời**: Chú ý hàng đầu tới *Atomicity Violations* (bọc vùng kiểm tra–sử dụng trong cùng 1 khóa) và *Order Violations* (cưỡng chế thứ tự bằng CV/Semaphore). Chống *Deadlock* hiệu quả nhất bằng **thứ tự khóa toàn phần/bán phần** (phá vỡ *Circular Wait*).
4. **Chọn Mô hình Đồng thời Phù hợp**: Đa luồng tự nhiên cho tính toán đa lõi và mã tuần tự dễ đọc; Event Loop (`epoll`) cho độ trễ thấp và hàng trăm nghìn kết nối không khóa trên từng lõi; còn trên Linux hiện đại năm 2026, sự kết hợp **Thread-per-Core + `io_uring` + `async/await` + Structured Concurrency** hội tụ tinh hoa của cả hai thế giới.
