# Chương 6: Khóa Đồng bộ (Spinlocks), Tránh Deadlock & Thứ tự Bộ nhớ

Chương này trình bày trọn vẹn và mở rộng sâu về vi kiến trúc toàn bộ Chương 6 (*Locking*) của nguyên tác MIT xv6 RISC-V Rev 4. Nếu Chương 5 phơi bày thực tế khắc nghiệt rằng nhân hệ điều hành phải sống chung với thiết bị phần cứng bất đồng bộ, thì Chương 6 đặt ra câu hỏi nền tảng cho toàn bộ khoa học hệ thống đa lõi: **làm thế nào để nhiều luồng lệnh chạy song song trên cùng một bộ nhớ vật lý mà không phá hủy cấu trúc dữ liệu của nhau?**

Chúng ta sẽ lần lượt đi qua bản chất của **điều kiện tranh chấp (race conditions)** và **bất biến dữ liệu (invariants)**, cách hiện thực **Spinlock** bằng lệnh nguyên tử phần cứng **`amoswap`** của RISC-V, kỷ luật **thứ tự khóa toàn cục (global lock ordering)** chống khóa chết (*deadlock*), lý do xv6 khước từ **khóa tái nhập (re-entrant locks)**, cơ chế tắt ngắt lồng nhau **`push_off`/`pop_off`**, mô hình bộ nhớ yếu **RVWMO** với rào cản **`__sync_synchronize()` (`fence rw,rw`)**, và cuối cùng là **Sleep-locks** dành cho các thao tác I/O kéo dài.

---

## 6.1. Đồng thời (Concurrency), Điều kiện Tranh chấp (Races) & Bất biến Dữ liệu

Hầu hết mọi nhân hệ điều hành hiện đại — bao gồm xv6 — đều xen kẽ (*interleave*) quá trình thực thi của nhiều hoạt động cùng lúc. Từ **đồng thời (concurrency)** chỉ mọi tình huống mà nhiều luồng lệnh đan xen truy cập vào các cấu trúc dữ liệu dùng chung, xuất phát từ **ba nguồn gốc độc lập**:

1. **Song song phần cứng đa lõi (Multiprocessor / SMP Parallelism)**: Trên máy RISC-V đa lõi, nhiều CPU thực thi độc lập nhưng cùng chia sẻ chung một không gian RAM vật lý. Hai lõi có thể đồng thời đọc và ghi vào cùng một danh sách liên kết trong nhân (như danh sách trang trống của `kalloc()`).
2. **Chuyển ngữ cảnh luồng (Thread Switching / Preemption)**: Ngay cả trên máy chỉ có **1 CPU duy nhất**, ngắt bộ định thời hoặc lời gọi `sleep()` có thể ngắt ngang một luồng nhân đang cập nhật dở dang dữ liệu để chuyển sang một luồng nhân khác cũng động chạm tới dữ liệu đó.
3. **Hàm xử lý ngắt thiết bị (Device Interrupt Handlers)**: Một ngắt phần cứng (như `clockintr` hoặc `consoleintr`) có thể nhảy chen vào giữa một đoạn mã nhân đang sửa đổi cấu trúc dữ liệu dùng chung và làm hỏng nó nếu rơi đúng thời điểm nhạy cảm.

Nhân hệ điều hành khao khát sự đồng thời vì nó mang lại **hiệu năng cao nhờ song song hóa** và **khả năng đáp ứng nhanh**. Tuy nhiên, sự đồng thời buộc người thiết kế nhân phải chứng minh tính đúng đắn trong mọi kịch bản đan xen có thể xảy ra — đó là sứ mệnh của các **kỹ thuật kiểm soát đồng thời (concurrency control techniques)**, trong đó phổ biến và nền tảng nhất là **khóa (lock)**.

### Giải phẫu một Lỗi Tranh chấp Kinh điển: Danh sách Liên kết `push()` / `kfree()`

Xét tình huống thực tế trong xv6: hai tiến trình cha trên **CPU 1** và **CPU 2** cùng lúc gọi `wait()` để thu dọn hai tiến trình con đã thoát. Cả hai CPU sẽ đồng thời gọi `kfree()` (`kernel/kalloc.c:47`) để đẩy các trang vật lý vừa giải phóng vào đầu danh sách trang trống (`kmem.freelist`). Hãy xem điều gì xảy ra nếu thao tác đẩy đầu danh sách liên kết được viết **không có khóa**:

```c
struct element {
  int data;
  struct element *next;
};

struct element *list = 0;

void push(int data) {
  struct element *l;
  l = malloc(sizeof *l);
  l->data = data;
  l->next = list;   // Dòng 15: Đọc con trỏ đầu danh sách hiện tại
  list = l;         // Dòng 16: Cập nhật con trỏ đầu danh sách sang phần tử mới
}
```

Khi chạy đơn lẻ, hàm `push()` hoàn toàn đúng. Nhưng khi CPU 1 và CPU 2 thực thi đồng thời trên hệ thống bộ nhớ chia sẻ (Hình 6.1 & 6.2 trong nguyên tác), kịch bản đan xen sau đây rất dễ xảy ra:

```
  Thời gian       CPU 1 (đẩy phần tử l1)             CPU 2 (đẩy phần tử l2)            Trạng thái RAM (list)
  ─────────  ──────────────────────────────     ──────────────────────────────       ───────────────────────
     t0      l1 = malloc(); l1->data = d1       l2 = malloc(); l2->data = d2         list ──▶ [OldHead]
     t1      Dòng 15: l1->next = list           Dòng 15: l2->next = list             cả l1->next và l2->next
             (l1->next trỏ tới OldHead)         (l2->next cũng trỏ tới OldHead!)     đều trỏ tới OldHead
     t2      Dòng 16: list = l1                                                      list ──▶ [l1] ──▶ [OldHead]
     t3                                         Dòng 16: list = l2                   list ──▶ [l2] ──▶ [OldHead]
                                                                                     (l1 BỊ THẤT LẠC VĨNH VIỄN!)
```

Hiện tượng ghi đè làm biến mất phần tử `l1` tại Dòng 16 là một ví dụ điển hình về **mất cập nhật (lost update)** gây ra bởi **điều kiện tranh chấp (race condition)**.

> **Định nghĩa chính xác của Race**: Một *race* xảy ra khi một ô nhớ bị truy cập đồng thời bởi ít nhất hai luồng/CPU, và **ít nhất một trong các truy cập đó là thao tác ghi (write)**. Race thường dẫn tới hai thảm họa: **mất cập nhật** (nếu cả hai đều ghi) hoặc **đọc phải trạng thái nửa vời chưa nhất quán** (nếu một bên ghi, một bên đọc). Đáng sợ nhất là kết quả của race phụ thuộc vào mã máy trình biên dịch sinh ra, nhịp xung nhịp từng nano giây và thứ tự bộ đệm cache — biến lỗi race thành *Heisenbug* cực kỳ khó tái hiện (chỉ cần thêm một dòng `printf` để gỡ lỗi cũng đủ làm đổi nhịp thời gian khiến lỗi "tạm biến mất"!).

### Vùng găng (Critical Section), Loại trừ Tương hỗ & Bất biến (Invariants)

Cách chuẩn mực để loại bỏ race là dùng **khóa (lock)** tạo ra tính **loại trừ tương hỗ (mutual exclusion)**: tại mọi thời điểm chỉ duy nhất một CPU được phép giữ khóa và thực thi đoạn mã nhạy cảm nằm giữa `acquire()` và `release()`, gọi là **vùng găng (critical section)**:

```c
struct element *list = 0;
struct spinlock listlock;

void push(int data) {
  struct element *l;
  l = malloc(sizeof *l);    // Nằm NGOÀI vùng găng để không tuần tự hóa malloc!
  l->data = data;

  acquire(&listlock);       // Bắt đầu vùng găng
  l->next = list;           // Dòng 17: Tạm thời vi phạm bất biến
  list = l;                 // Dòng 18: Khôi phục hoàn toàn bất biến
  release(&listlock);       // Kết thúc vùng găng
}
```

Cần thấu hiểu bản chất sâu xa của câu nói *"khóa bảo vệ dữ liệu"*: thực chất **khóa bảo vệ một tập hợp các bất biến (invariants) gắn với dữ liệu đó**. Bất biến là những tính chất logic phải luôn đúng trước khi một thao tác bắt đầu và sau khi nó kết thúc (ví dụ với danh sách liên kết: *`list` trỏ đúng vào phần tử đầu tiên và mọi phần tử đều nối tiếp nhau tới nút cuối*). Trong quá trình thực thi vùng găng, mã chương trình **được phép tạm thời vi phạm bất biến** (giữa Dòng 17 và Dòng 18, `l->next` đã trỏ vào đầu cũ nhưng `list` chưa trỏ tới `l`), nhưng bắt buộc phải **khôi phục trọn vẹn bất biến trước khi nhả khóa**. Nhờ khóa tuần tự hóa (*serialize*) các vùng găng, mọi CPU khác chỉ bao giờ nhìn thấy các cập nhật đã hoàn tất nguyên tử (*atomic*), không bao giờ thấy trạng thái vỡ bất biến ở giữa chừng.

### Tranh chấp Khóa (Lock Contention) & Vị trí Đặt Khóa

Cái giá của khóa là nó **triệt tiêu tính song song**: nếu hai CPU cùng gọi `kfree()`, chúng bị buộc chạy nối tiếp nhau. Khi nhiều CPU đồng thời đòi cùng một khóa, ta gọi đó là **xung đột (conflict)** hay **tranh chấp khóa (lock contention)**.

Vị trí đặt `acquire()`/`release()` ảnh hưởng trực tiếp tới hiệu năng: trong hàm `push()` ở trên, đặt `acquire(&listlock)` trước dòng `malloc()` vẫn **đúng về mặt logic**, nhưng sẽ làm sụt giảm hiệu năng vì ép toàn bộ quá trình cấp phát bộ nhớ của các CPU phải xếp hàng tuần tự vô ích. Nguyên tắc vàng là **giữ vùng găng gọn nhất có thể**, miễn vẫn bọc trọn toàn bộ khoảng thời gian bất biến bị vi phạm.

---

## 6.2. Hiện thực Spinlock bằng Lệnh Nguyên tử `amoswap` trên RISC-V

Xv6 cung cấp hai loại khóa: **spinlocks** (khóa quay vòng) và **sleep-locks** (khóa ngủ). Một spinlock được biểu diễn bằng `struct spinlock` (`kernel/spinlock.h:2`):

```c
// kernel/spinlock.h
struct spinlock {
  uint locked;       // 0: khóa đang rảnh; 1 (khác 0): khóa đang bị giữ

  // Các trường phục vụ gỡ lỗi (chỉ sửa khi đang giữ khóa):
  char *name;        // Tên định danh của khóa (vd. "kmem", "cons", "proc")
  struct cpu *cpu;   // Con trỏ tới CPU hiện đang sở hữu khóa
};
```

### Tại sao Hiện thực Ngây thơ bằng C Thất bại trên SMP?

Thoạt nhìn, ta có thể tưởng tượng hàm `acquire()` chỉ đơn giản là một vòng lặp kiểm tra `lk->locked`:

```c
void acquire(struct spinlock *lk) { // SAI HOÀN TOÀN TRÊN ĐA LÕI!
  for (;;) {
    if (lk->locked == 0) {   // Bước 1: Đọc kiểm tra (Load)
      lk->locked = 1;        // Bước 2: Ghi đánh dấu (Store)
      break;
    }
  }
}
```

Cách viết này **phá sản hoàn toàn trên máy đa lõi**: CPU 1 và CPU 2 có thể đồng thời chạy Bước 1, cả hai đều đọc thấy `lk->locked == 0`, rồi cả hai cùng chạy Bước 2 ghi `1` và thoát vòng lặp — dẫn đến **hai CPU cùng lúc đi vào vùng găng**, vi phạm trực diện tính loại trừ tương hỗ! Để sửa triệt để, Bước 1 (đọc kiểm tra) và Bước 2 (ghi `1`) phải được gộp lại thành **một thao tác nguyên tử không thể chia cắt (atomic read-modify-write)** do phần cứng CPU bảo đảm.

### Lệnh Nguyên tử `amoswap` của Tập lệnh RISC-V (Extension A)

Phần mở rộng nguyên tử **RV64A** của RISC-V cung cấp họ lệnh **AMO (Atomic Memory Operations)**, tiêu biểu là lệnh **`amoswap.w.aq rd, rs2, (rs1)`** (trao đổi nguyên tử một word 32-bit):
1. Đọc giá trị 32-bit hiện có tại địa chỉ bộ nhớ `rs1` (tức `&lk->locked`).
2. Ghi giá trị mới từ thanh ghi `rs2` (hằng số `1`) vào địa chỉ `rs1`.
3. Trả giá trị cũ vừa đọc được vào thanh ghi đích `rd`.

Toàn bộ chu trình *đọc – ghi – trả về* diễn ra **nguyên tử ở tầng phần cứng** (bộ điều khiển cache coherence bảo đảm khóa dòng cache ở trạng thái độc quyền *Modified/Exclusive* không cho bất kỳ lõi nào khác xen vào giữa pha đọc và pha ghi).

Trong `kernel/spinlock.c`, xv6 không viết trực tiếp hợp ngữ inline mà gọi các hàm nội tại di động (compiler builtins) của GCC/Clang biên dịch trực tiếp thành `amoswap`:

```c
// kernel/spinlock.c:22 — Hàm acquire() hoàn chỉnh của xv6
void acquire(struct spinlock *lk) {
  push_off();                         // (1) Tắt ngắt cục bộ TRƯỚC khi chạm vào khóa!
  if (holding(lk))
    panic("acquire");                 // (2) Chặn khóa tái nhập (self-deadlock detection)

  // (3) Vòng lặp quay vòng (spinning) dùng lệnh nguyên tử RISC-V:
  //     amoswap.w.aq a5, a5, (s1)
  //     Tráo 1 vào lk->locked; chỉ thoát vòng khi giá trị CŨ trả về là 0!
  while (__sync_lock_test_and_set(&lk->locked, 1) != 0)
    ;

  // (4) Rào cản bộ nhớ (fence rw,rw): cấm CPU/compiler đẩy mọi load/store
  //     bên trong vùng găng chạy SỚM hơn thời điểm chiếm khóa!
  __sync_synchronize();

  // (5) Ghi lại chủ sở hữu khóa để gỡ lỗi (an toàn vì ta đã giữ khóa)
  lk->cpu = mycpu();
}

// kernel/spinlock.c:47 — Hàm release() hoàn chỉnh của xv6
void release(struct spinlock *lk) {
  if (!holding(lk))
    panic("release");                 // Chỉ CPU đang giữ khóa mới được nhả!

  lk->cpu = 0;                        // (1) Xóa chủ sở hữu TRƯỚC khi nhả khóa

  // (2) Rào cản bộ nhớ (fence rw,rw): bảo đảm mọi thao tác ghi trong vùng găng
  //     đều đã hiển thị ra bộ nhớ TRƯỚC khi lk->locked trở về 0!
  __sync_synchronize();

  // (3) Nhả khóa nguyên tử bằng amoswap.w zero, (s1) (không dùng phép gán C thường!)
  __sync_lock_release(&lk->locked);

  pop_off();                          // (4) Khôi phục trạng thái ngắt SAU khi đã nhả khóa!
}
```

> **Tại sao `release()` phải dùng `__sync_lock_release(&lk->locked)` thay vì `lk->locked = 0;`?**
> Theo đặc tả chuẩn ngôn ngữ C, một phép gán thông thường không bắt buộc phải dịch thành một lệnh ghi nguyên tử duy nhất (trình biên dịch có quyền tách thành nhiều lệnh ghi nhỏ hơn hoặc tối ưu hóa lại). Dùng `__sync_lock_release(&lk->locked)` bảo đảm trình biên dịch sinh ra đúng một lệnh nguyên tử RISC-V **`amoswap.w.rl zero, zero, (a0)`** (hoặc `sw` nguyên tử có ngữ nghĩa release), không bao giờ bị xé lẻ hay tối ưu sai lệch đối với mã chạy đồng thời.

---

## 6.3. Thiết kế Chiến lược Khóa, Độ mịn Khóa & Bản đồ 14 Khóa trong xv6

Câu hỏi khó nhất khi thiết kế một nhân hệ điều hành không phải là *"viết `acquire()` thế nào"*, mà là **"nên có bao nhiêu khóa, và mỗi khóa bảo vệ chính xác những dữ liệu cùng bất biến nào?"**. Nguyên tác xv6 đúc kết hai nguyên tắc nền tảng:

1. **Quy tắc truy cập đồng thời**: Bất cứ khi nào một biến có thể bị ghi bởi một CPU cùng lúc một CPU khác có thể đọc hoặc ghi nó, **bắt buộc phải có khóa** ngăn hai thao tác đó chồng lấn nhau.
2. **Quy tắc bảo vệ bất biến đa biến**: Nếu một bất biến liên quan đồng thời tới nhiều ô nhớ (như `cons.buf`, `cons.r`, `cons.w`, `cons.e`), **toàn bộ các ô nhớ đó phải được bảo vệ bởi cùng một khóa duy nhất** để không lõi nào quan sát được trạng thái khập khiễng.

### Đánh đổi Độ mịn Khóa: Coarse-Grained vs Fine-Grained Locking

Hai nguyên tắc trên cho biết khi nào khóa là *cần thiết*, nhưng không nói khi nào khóa là *dư thừa*. Khóa càng thô thì code càng đơn giản nhưng song song càng kém:

- **Khóa cực thô — Big Kernel Lock (BKL)**: Nhiều hệ điều hành đơn nhân cổ điển (bao gồm cả Linux 2.0 thập niên 1990) khi chuyển sang đa lõi đã dùng duy nhất **một khóa toàn nhân** chiếm lúc vào kernel và nhả lúc thoát kernel. Cách này biến toàn bộ nhân thành đơn luồng: dù máy có 64 lõi CPU, tại mỗi thời điểm chỉ có đúng 1 lõi được thực thi mã nhân!
- **Khóa thô trong xv6 (`kmem.lock`)**: Bộ cấp phát trang vật lý `kernel/kalloc.c` dùng chung một danh sách `freelist` duy nhất bảo vệ bởi một `kmem.lock`. Nếu 8 tiến trình trên 8 CPU cùng lúc cấp phát trang (ví dụ trong `fork` hoặc page fault), 7 CPU phải quay vòng vô ích trong `acquire(&kmem.lock)`. Giải pháp nâng cao (chính là Bài tập 3 của chương này và bài lab *Allocator* của MIT 6.1810) là tách thành **danh sách trang trống riêng cho từng CPU (per-CPU freelist)** kèm khóa riêng, chỉ "ăn trộm" (*steal*) trang từ danh sách CPU khác khi danh sách cục bộ rỗng.
- **Khóa mịn trong xv6 (`ip->lock`, `pi->lock`, `b->lock`)**: Xv6 cấp một khóa riêng cho mỗi tệp/inode, mỗi ống dẫn (`pipe`), mỗi khối đệm (`buf`) và mỗi tiến trình (`proc`). Nhờ đó, hai tiến trình thao tác trên hai tệp khác nhau hoặc hai đường ống khác nhau có thể chạy song song trọn vẹn trên hai CPU. Có thể làm mịn hơn nữa (ví dụ khóa theo từng dải byte của cùng một tệp để cho phép ghi song song nhiều vùng của 1 tệp), nhưng **quyết định độ mịn luôn phải cân bằng giữa đo đạc hiệu năng thực tế và độ phức tạp (đặc biệt là nguy cơ deadlock)**.

### Toàn cảnh Hệ thống 14 Khóa trong Nhân xv6 (Hình 6.3 Nguyên tác)

| Tên Khóa | Loại Khóa | Vị trí khai báo | Dữ liệu & Bất biến được bảo vệ |
| :--- | :--- | :--- | :--- |
| `bcache.lock` | Spinlock | `kernel/bio.c` | Danh sách liên kết LRU và ánh xạ `(dev, blockno) → struct buf` trong bộ đệm khối |
| `buf->lock` (`b->lock`) | **Sleep-lock** | `kernel/buf.h` | Nội dung dữ liệu (1024 byte) và thao tác đọc/ghi đĩa của từng khối đệm `struct buf` |
| `cons.lock` | Spinlock | `kernel/console.c` | Bộ đệm vòng `cons.buf`, chỉ số `r`/`w`/`e` và tuần tự hóa xuất/nhập bàn điều khiển |
| `uart_tx_lock` | Spinlock | `kernel/uart.c` | Bộ đệm vòng phát `uart_tx_buf`, chỉ số `uart_tx_r`/`uart_tx_w` của phần cứng UART |
| `ftable.lock` | Spinlock | `kernel/file.c` | Cấp phát và đếm tham chiếu `f->ref` của các `struct file` trong bảng tệp toàn cục |
| `itable.lock` | Spinlock | `kernel/fs.c` | Cấp phát, tra cứu duy nhất và đếm tham chiếu `ip->ref` trong bảng inode trên RAM |
| `inode->lock` (`ip->lock`) | **Sleep-lock** | `kernel/file.h` | Metadata (`type`, `nlink`, `size`, `addrs[]`) và toàn bộ nội dung khối của từng inode |
| `vdisk_lock` | Spinlock | `kernel/virtio_disk.c` | Phần cứng đĩa VirtIO, vòng bộ mô tả DMA (`desc`, `avail`, `used`) và trạng thái yêu cầu |
| `kmem.lock` | Spinlock | `kernel/kalloc.c` | Danh sách liên kết trang vật lý trống `kmem.freelist` của bộ cấp phát nhân |
| `log.lock` | Spinlock | `kernel/log.c` | Trạng thái giao dịch Write-Ahead Log (`outstanding`, `committing`, danh sách khối log) |
| `pipe->lock` (`pi->lock`) | Spinlock | `kernel/pipe.c` | Bộ đệm vòng dữ liệu, bộ đếm `nread`/`nwrite` và cờ `readopen`/`writeopen` của từng pipe |
| `pid_lock` | Spinlock | `kernel/proc.c` | Tuần tự hóa thao tác cấp phát và tăng biến `nextpid` toàn cục |
| `proc->lock` (`p->lock`) | Spinlock | `kernel/proc.c` | Trạng thái vòng đời tiến trình (`p->state`, `p->chan`, `p->killed`, `p->xstate`, `p->pid`) |
| `wait_lock` | Spinlock | `kernel/proc.c` | Quan hệ cha–con `p->parent` và đóng vai trò *condition lock* chống *lost wakeup* ở `wait()`/`exit()` |
| `tickslock` | Spinlock | `kernel/trap.c` | Biến đếm thời gian `ticks` chia sẻ giữa `clockintr()` và `sys_sleep()`/`sys_uptime()` |

---

## 6.4. Khóa chết (Deadlock) & Kỷ luật Thứ tự Khóa Toàn cục

Khi một luồng thực thi trong nhân cần nắm giữ **nhiều hơn một khóa cùng lúc**, một hiểm họa chết người xuất hiện: **khóa chết (deadlock)**.

### Kịch bản AB–BA Deadlock Kinh điển

Giả sử hai nhánh mã trong nhân đều cần giữ đồng thời hai khóa **A** và **B**:
- Nhánh mã 1 chiếm theo thứ tự **A → B**.
- Nhánh mã 2 chiếm theo thứ tự **B → A**.

Nếu Luồng T1 chạy Nhánh 1 và chiếm thành công khóa **A**, trong khi cùng khoảnh khắc đó Luồng T2 trên CPU khác chạy Nhánh 2 và chiếm thành công khóa **B**:
- T1 tiếp tục đòi khóa **B** và bị kẹt chờ T2 nhả **B**.
- T2 tiếp tục đòi khóa **A** và bị kẹt chờ T1 nhả **A**.
Cả hai luồng (và hai lõi CPU nếu là spinlock!) sẽ **đóng băng vĩnh viễn** vì không ai có thể nhả khóa đang cầm trước khi chiếm được khóa còn lại.

### Quy tắc Thứ tự Khóa Toàn cục (Global Lock Ordering)

Biện pháp căn cơ duy nhất để triệt tiêu hoàn toàn deadlock loại này là quy ước một **thứ tự phân cấp toàn cục (global total/partial order)** trên toàn bộ tập khóa của nhân: **mọi nhánh mã trong toàn nhân bắt buộc phải chiếm các khóa theo đúng cùng một thứ tự tăng dần**.

Hệ quả kiến trúc cực kỳ quan trọng: **khóa trở thành một phần ẩn trong đặc tả giao diện (specification) của mọi hàm trong nhân**. Người gọi hàm `foo()` phải biết hàm `foo()` bên trong sẽ chiếm những khóa nào để đảm bảo thứ tự khóa không bị đảo ngược!

#### Các chuỗi thứ tự khóa tiêu biểu trong xv6

1. **Chuỗi độ dài 2 với `p->lock` (khắp nơi trong nhân)**: Do cơ chế `wakeup()` phải duyệt bảng tiến trình và chiếm `p->lock` của tiến trình đang ngủ trong khi bên gọi đang giữ khóa điều kiện (*condition lock*), mọi khóa điều kiện (như `cons.lock`, `tickslock`, `pi->lock`, `wait_lock`, `log.lock`) **bắt buộc phải có thứ tự đứng TRƯỚC mọi `p->lock`**:
   $$\text{cons.lock} \;\longrightarrow\; \text{p->lock}$$
   $$\text{wait\_lock} \;\longrightarrow\; \text{p->lock}$$
2. **Chuỗi khóa dài nhất trong xv6 — Tạo tệp tin trong Hệ thống tệp (5 khóa đồng thời!)**:
   Khi tạo một tệp mới trong thư mục (`create()` trong `kernel/sysfile.c`), có thời điểm luồng nhân nắm giữ hoặc đi qua một dây chuyền khóa lên tới **5 tầng**:
   $$\text{Directory } \texttt{dp->lock} \;\longrightarrow\; \text{New File } \texttt{ip->lock} \;\longrightarrow\; \text{Buffer } \texttt{b->lock} \;\longrightarrow\; \texttt{vdisk\_lock} \;\longrightarrow\; \texttt{p->lock}$$
   (Cụ thể: đang giữ sleep-lock của thư mục cha `dp`, cấp phát và khóa sleep-lock của inode mới `ip`, gọi `bread()` giữ sleep-lock của khối đệm `b`, gọi `virtio_disk_rw()` chiếm spinlock `vdisk_lock`, và trong đó gọi `sleep()` chiếm spinlock `p->lock`). Toàn bộ mã hệ thống tệp xv6 tuân thủ nghiêm ngặt thứ tự từ tầng trên xuống tầng dưới này nên không bao giờ tạo chu trình khóa.

### Ba Thách thức Thực tế của Thứ tự Khóa

Tuân thủ thứ tự khóa toàn cục trong thực tế khó hơn nhiều so với lý thuyết vì ba lý do:
- **Xung đột với cấu trúc phân tầng module**: Đôi khi module M1 gọi module M2 một cách tự nhiên về mặt nghiệp vụ, nhưng quy tắc chống deadlock lại đòi khóa của M2 phải được chiếm *trước* khóa của M1.
- **Không biết trước định danh khóa kế tiếp**: Khi duyệt đường dẫn `/a/b/c` trong `namex()` hay quét bảng tiến trình tìm con trong `wait()`/`exit()`, bạn buộc phải giữ một khóa trước mới đọc được dữ liệu để biết khóa tiếp theo là đối tượng nào! (Xv6 giải quyết bằng thủ thuật tách `iget`/`ilock` trong Chương 8 và dùng `wait_lock` toàn cục trong Chương 7).
- **Giới hạn độ mịn khóa**: Càng tách nhỏ thành nhiều khóa để giảm contention thì đồ thị phụ thuộc khóa càng phức tạp và nguy cơ vô tình tạo vòng lặp deadlock càng tăng vọt.

---

## 6.5. Khóa Tái nhập (Re-entrant / Recursive Locks): Vì sao xv6 Từ chối?

Thoạt đầu, một số lập trình viên tự hỏi: *nếu một CPU/luồng đang giữ khóa `L` rồi gọi một hàm con lại cố `acquire(L)`, tại sao không cho phép nó đi qua luôn (gọi là **khóa tái nhập — re-entrant / recursive lock**, đếm số lần lồng nhau) thay vì làm nhân `panic("acquire")`?*

Nguyên tác xv6 chứng minh bằng một phản ví dụ sắc bén rằng **khóa tái nhập làm sụp đổ trực giác cốt lõi rằng các vùng găng là nguyên tử đối với nhau**, khiến việc suy luận về tính đúng đắn trở nên cực kỳ nguy hiểm:

```c
struct spinlock lock;
int data = 0; // Bất biến: call_once() chỉ được gọi DUY NHẤT 1 LẦN khi data chuyển 0 -> 1

void f() {
  acquire(&lock);
  if (data == 0) {
    call_once();   // Đã gọi lần 1 — nhưng data VẪN ĐANG LÀ 0 (bất biến tạm vỡ!)
    h();           // Giả sử sâu bên trong h() vô tình gọi g()!
    data = 1;      // Khôi phục bất biến
  }
  release(&lock);
}

void g() {
  acquire(&lock);  // Nếu khóa là re-entrant: g() CHUI LỌT QUA được đây!
  if (data == 0) { // THẢM HỌA: g() vẫn thấy data == 0!
    call_once();   // call_once() bị gọi LẦN THỨ HAI!
    data = 1;
  }
  release(&lock);
}
```

So sánh hai hành vi khi `h()` vô tình gọi `g()`:
- **Với khóa tái nhập (Re-entrant)**: `g()` vượt qua `acquire(&lock)` ngay giữa lúc bất biến của `f()` đang bị tạm phá vỡ (`call_once()` đã chạy nhưng `data` chưa kịp gán `1`). Hậu quả là `call_once()` bị gọi **hai lần**, tạo ra một **lỗi sai lệch dữ liệu âm thầm (silent corruption)** cực kỳ khó lần ra dấu vết!
- **Với khóa không tái nhập của xv6 (Non-re-entrant)**: Khi `g()` gọi `acquire(&lock)`, hàm `holding(&lock)` phát hiện ngay chính CPU hiện tại đang giữ khóa và lập tức kích hoạt **`panic("acquire")`**. Theo triết lý kỹ thuật hệ thống (*fail-fast*), một cú `panic` ầm ĩ ngay tại hiện trường lỗi dễ phát hiện và sửa triệt để hơn gấp vạn lần so với một lỗi hỏng dữ liệu ngấm ngầm.

*(Lưu ý: Nếu thực sự muốn hiện thực khóa tái nhập, ta phải bổ sung một bộ đếm lồng nhau `lk->depth` bên trong `struct spinlock` tương tự cơ chế `c->noff` của `push_off()`, tăng lên mỗi lần CPU sở hữu gọi lại `acquire()` và chỉ nhả thật sự khi đếm về `0`).*

---

## 6.6. Khóa Spinlock & Hàm Xử lý Ngắt: Cơ chế `push_off()` / `pop_off()`

Một trong những nguồn deadlock dễ mắc nhất trong lập trình nhân là sự tương tác giữa **spinlock** và **ngắt phần cứng (interrupts)**.

### Kịch bản Tự khóa chết qua Ngắt (Interrupt Self-Deadlock)

Xét biến đếm thời gian `ticks`, được truy cập bởi cả luồng nhân `sys_sleep()` (`kernel/sysproc.c:61`) lẫn hàm xử lý ngắt định thời `clockintr()` (`kernel/trap.c:164`), cả hai đều dùng chung spinlock `tickslock`:

1. CPU 0 chạy `sys_sleep()`, gọi `acquire(&tickslock)` thành công.
2. Giả sử ngắt trên CPU 0 **vẫn đang bật**. Ngay lúc `sys_sleep()` đang đọc `ticks`, ngắt bộ định thời ập xuống **chính CPU 0**.
3. Phần cứng tạm dừng `sys_sleep()`, lưu trạng thái lên ngăn xếp và nhảy thẳng vào `clockintr()` trên CPU 0.
4. `clockintr()` gọi `acquire(&tickslock)`. Nó thấy `tickslock.locked == 1` nên bắt đầu quay vòng (`while`) chờ người đang giữ khóa nhả ra.
5. **Bế tắc tuyệt đối**: Người duy nhất có thể nhả `tickslock` là `sys_sleep()`, nhưng `sys_sleep()` bị đóng băng bên dưới khung ngăn xếp ngắt và **không bao giờ được chạy tiếp cho đến khi `clockintr()` kết thúc**! CPU 0 chết cứng vĩnh viễn, và mọi CPU khác cần `tickslock` cũng bị kéo chết theo!

### Giải pháp Bảo thủ của xv6 & Bộ đếm Lồng nhau `push_off` / `pop_off`

Để triệt tiêu hoàn toàn nguy cơ này, quy tắc tối thiểu là *không bao giờ giữ một spinlock dùng chung với ngắt khi ngắt đang bật trên lõi hiện hành*. Xv6 chọn quy tắc **bảo thủ và an toàn tuyệt đối hơn**: **mỗi khi một CPU chiếm BẤT KỲ spinlock nào, xv6 đều tắt ngắt trên chính CPU đó**. (Ngắt vẫn hoàn toàn có thể xảy ra trên các **CPU khác**: nếu `clockintr()` chạy trên CPU 1 trong lúc CPU 0 giữ `tickslock`, CPU 1 cứ yên tâm quay vòng chờ vì CPU 0 vẫn đang chạy bình thường và sẽ nhả `tickslock` sau vài nano giây).

Tuy nhiên, một hàm có thể giữ nhiều spinlock lồng nhau (ví dụ chiếm khóa A → chiếm khóa B → nhả khóa B → nhả khóa A). Nếu nhả khóa B mà lập tức bật lại ngắt (`intr_on()`), khóa A vẫn đang bị giữ với ngắt bật! Ngoài ra, nếu trước khi chiếm khóa A mà ngắt vốn dĩ đã tắt sẵn (ví dụ đang ở trong hàm xử lý ngắt), thì sau khi nhả khóa A **không được phép** tự tiện bật ngắt lên.

Do đó, `struct cpu` duy trì hai trường: `noff` (độ sâu lồng nhau của `push_off`) và `intena` (trạng thái ngắt *trước* lần `push_off` ngoài cùng nhất):

```c
// kernel/spinlock.c:89 — Theo dõi trạng thái tắt ngắt lồng nhau trên mỗi CPU
void push_off(void) {
  int old = intr_get();    // Đọc bit sstatus.SIE TRƯỚC khi tắt ngắt!
  intr_off();              // Xóa bit sstatus.SIE (cấm ngắt trên lõi này)
  if (mycpu()->noff == 0)
    mycpu()->intena = old; // Lưu lại trạng thái ban đầu ở lớp ngoài cùng
  mycpu()->noff += 1;
}

void pop_off(void) {
  struct cpu *c = mycpu();
  if (intr_get())
    panic("pop_off - interruptible");
  if (c->noff < 1)
    panic("pop_off");
  c->noff -= 1;
  if (c->noff == 0 && c->intena)
    intr_on();             // Chỉ bật lại ngắt khi đã nhả HẾT khóa VÀ ban đầu ngắt vốn bật!
}
```

**Thứ tự bắt buộc sống còn trong `acquire()` và `release()`**:
- Trong `acquire()`: **`push_off()` PHẢI chạy nghiêm ngặt TRƯỚC lệnh `amoswap`**. Nếu đảo ngược (đặt `lk->locked = 1` trước rồi mới `push_off()`), sẽ tồn tại một "cửa sổ tử thần" kéo dài vài chu kỳ xung nhịp mà khóa đã bị chiếm trong khi ngắt vẫn đang mở — một ngắt rơi đúng khe hở này sẽ làm treo cứng máy!
- Trong `release()`: **`pop_off()` PHẢI chạy nghiêm ngặt SAU lệnh `__sync_lock_release`**. Nếu bật lại ngắt trước khi xóa `lk->locked = 0`, một ngắt kịp xen vào trước lệnh nhả khóa sẽ lại gây tự khóa chết y hệt!

---

## 6.7. Thứ tự Lệnh, Mô hình Bộ nhớ Yếu RISC-V (RVWMO) & Rào cản `__sync_synchronize()`

Với người mới lập trình hệ thống, trực giác tự nhiên là máy tính sẽ thực thi từng dòng lệnh đúng theo thứ tự từ trên xuống dưới trong mã nguồn C. Mô hình tinh thần đó (*Sequential Consistency*) **đúng với chương trình đơn luồng**, nhưng **sụp đổ hoàn toàn trên bộ xử lý đa lõi hiện đại** bởi hai tầng đảo thứ tự:

1. **Đảo thứ tự do Trình biên dịch (Compiler Reordering)**: Ở các mức tối ưu `-O2`/`-O3`, trình biên dịch tự do đổi chỗ hai lệnh load/store độc lập nhau, hoặc giữ biến toàn cục trong thanh ghi CPU thay vì đọc/ghi ra RAM, miễn kết quả nhìn từ **một luồng đơn lẻ** không đổi.
2. **Đảo thứ tự do Vi kiến trúc CPU (Out-of-Order Execution & Store Buffers)**: CPU hiện đại có bộ đệm ghi (*Store Buffer*), bộ đệm mất hiệu lực (*Invalidation Queue*) và đường ống thực thi loạn thứ tự (*OoO*). Nếu lệnh B không phụ thuộc dữ liệu vào lệnh A (hoặc dữ liệu của A đang chờ cache miss), CPU hoàn toàn có thể thực thi và đẩy hiệu ứng bộ nhớ của B ra RAM trước A!

### Thảm họa Đảo thứ tự trong Vùng găng `push()`

Quay lại đoạn mã `push()` đã có khóa:

```c
1: l = malloc(sizeof *l);
2: l->data = data;
3: acquire(&listlock);
4: l->next = list;       // Ghi A: khởi tạo con trỏ next của nút mới
5: list = l;             // Ghi B: công bố nút mới lên đầu danh sách
6: release(&listlock);   // Ghi C: gán listlock.locked = 0
```

Giả sử **không có rào cản bộ nhớ** trong `release()`. Cả trình biên dịch lẫn CPU RISC-V đều nhìn thấy Dòng 4 (`l->next = list`) và Dòng 6 (`listlock.locked = 0`) ghi vào hai địa chỉ bộ nhớ hoàn toàn khác nhau, không có phụ thuộc dữ liệu trong một luồng! Vì vậy CPU hoàn toàn được phép đẩy lệnh ghi `listlock.locked = 0` ra hệ thống bộ nhớ chung **TRƯỚC** khi lệnh ghi `l->next = list` (hoặc `l->data = data`) kịp thoát khỏi Store Buffer!

Khi đó, **CPU 2** đang đợi trong `acquire(&listlock)` sẽ lập tức thấy khóa về `0`, bước vào vùng găng, đọc thấy con trỏ `list` mới (đã trỏ tới `l`), nhưng khi giải tham chiếu `list->next` lại đọc trúng **giá trị rác chưa được khởi tạo** — phá hủy toàn bộ danh sách dù cả hai CPU đều tuân thủ 100% quy tắc gọi `acquire`/`release`!

Tương tự ở chiều `acquire()`: nếu không có rào cản bộ nhớ sau khi chiếm khóa, CPU có thể **đọc suy đoán (speculative load)** giá trị `list` ở Dòng 4 **TRƯỚC** khi vòng lặp `amoswap` thực sự chiếm được khóa, khiến nó đọc phải giá trị cũ trước khi CPU trước đó hoàn tất cập nhật!

### Rào cản Bộ nhớ `__sync_synchronize()` và `fence rw,rw` trong RVWMO

Kiến trúc RISC-V định nghĩa một **mô hình bộ nhớ yếu — RVWMO (RISC-V Weak Memory Ordering)**: theo mặc định, hầu như mọi cặp thao tác đọc/ghi tới các địa chỉ khác nhau trên cùng một hart đều có thể xuất hiện theo thứ tự khác nhau dưới con mắt của các hart khác (trừ khi có phụ thuộc địa chỉ/dữ liệu/điều khiển hoặc lệnh rào cản tường minh).

Để buộc cả trình biên dịch lẫn phần cứng CPU tôn trọng biên giới vùng găng, xv6 chèn **`__sync_synchronize()`** ngay **sau vòng `amoswap`** trong `acquire()` và ngay **trước `__sync_lock_release`** trong `release()`. Trên RISC-V, `__sync_synchronize()` thực hiện đồng thời hai nhiệm vụ:
- **Rào cản trình biên dịch (Compiler Barrier)**: Cấm GCC/Clang di chuyển bất kỳ phép đọc/ghi bộ nhớ nào vượt qua điểm này và buộc nạp lại các giá trị đã đệm trong thanh ghi.
- **Rào cản phần cứng (Hardware Memory Barrier)**: Phát ra lệnh máy **`fence rw,rw`** — buộc mọi thao tác đọc (`r`) và ghi (`w`) đứng trước `fence` phải hoàn tất và hiển thị toàn cục trước khi bất kỳ thao tác đọc (`r`) hoặc ghi (`w`) nào đứng sau `fence` được phép hiển thị với các hart khác.

:::concept Giải phẫu Cặp acquire() / release() xuống từng Lệnh Máy RISC-V & RVWMO
Hãy quan sát mã hợp ngữ RISC-V mà GCC biên dịch từ `acquire()` và `release()` trong `kernel/spinlock.c` để thấy cách 3 lớp bảo vệ (**Tắt ngắt** + **Nguyên tử** + **Thứ tự bộ nhớ RVWMO**) ăn khớp tuyệt đối với nhau:

```asm
# === acquire(struct spinlock *lk) ===
  call   push_off              # 1. Tắt sstatus.SIE (chặn ngắt trên chính hart này)
  ...                          # 2. Kiểm tra holding(lk) -> panic nếu tái nhập
  li     t0, 1
.L_spin:
  amoswap.w.aq t1, t0, (a0)    # 3. Tráo nguyên tử 1 vào lk->locked (cờ .aq = Acquire)
  bnez   t1, .L_spin           #    Nếu giá trị cũ != 0 -> tiếp tục quay vòng chờ!
  fence  rw, rw                # 4. Rào cản toàn phần (__sync_synchronize):
                               #    CẤM mọi Load/Store của vùng găng trôi LÊN TRÊN điểm này!
  ...                          # 5. Lưu lk->cpu = mycpu()

# === [ CRITICAL SECTION — Đọc/Ghi cấu trúc dữ liệu dùng chung ] ===

# === release(struct spinlock *lk) ===
  ...                          # 1. Kiểm tra holding(lk); ghi lk->cpu = 0
  fence  rw, rw                # 2. Rào cản toàn phần (__sync_synchronize):
                               #    ÉP mọi Load/Store của vùng găng ĐỔ HẾT ra bộ nhớ
                               #    TRƯỚC khi lệnh nhả khóa chạy!
  amoswap.w.rl zero, zero, (a0)# 3. Ghi nguyên tử 0 vào lk->locked (cờ .rl = Release)
  call   pop_off               # 4. Bật lại sstatus.SIE (nếu noff == 0 && intena == 1)
```

**Ghi chú tinh tế về cờ `.aq`/`.rl` vs `fence rw,rw`**:
Trên kiến trúc RISC-V RVWMO, bản thân hậu tố **`.aq` (Acquire)** trên `amoswap.w.aq` đã đủ cấm các lệnh sau trôi lên trước nó, và hậu tố **`.rl` (Release)** trên `amoswap.w.rl` đã đủ cấm các lệnh trước trôi xuống sau nó (*Release–Acquire Synchronization*). Tuy nhiên, xv6 vẫn gọi tường minh `__sync_synchronize()` (`fence rw,rw`) vì lý do giáo dục rõ ràng và để bảo đảm rào cản **hai chiều đầy đủ (full memory barrier)** kể cả với các biến thể trình biên dịch khác nhau — bảo đảm mọi phép ghi của CPU nhả khóa luôn thiết lập quan hệ *happens-before* nghiêm ngặt với mọi phép đọc của CPU chiếm khóa kế tiếp.
:::

---

## 6.8. Khóa Ngủ (Sleep-Locks): Đồng bộ cho Tác vụ I/O Kéo dài

Spinlocks là lựa chọn tuyệt vời cho các vùng găng cực ngắn (vài chục đến vài trăm chu kỳ CPU như `kalloc`, `consoleintr`, `pipewrite`). Nhưng trong hệ thống tệp (Chương 8), nhân cần khóa một khối đĩa (`struct buf`) hoặc một tệp (`struct inode`) suốt thời gian đọc/ghi đĩa kéo dài **hàng chục mili giây** (tương đương hàng chục triệu chu kỳ CPU!). Nếu dùng spinlock cho những tác vụ này sẽ nảy sinh **hai vấn đề chí mạng**:

1. **Lãng phí CPU thảm khốc**: Trong suốt 10 ms tiến trình A chờ đĩa quay, nếu tiến trình B trên CPU khác cần cùng inode đó, CPU của B sẽ đốt điện vô ích hàng chục triệu chu kỳ chỉ để quay vòng `amoswap`.
2. **Không được phép `yield()` (nhường CPU) khi đang giữ spinlock**: Tiến trình A trong lúc đợi ổ đĩa VirtIO hoàn tất DMA *muốn* ngủ để nhường CPU cho tiến trình khác chạy. Nhưng **giữ spinlock mà nhường CPU là bất hợp pháp tuyệt đối** vì hai lý do:
   - *Nguy cơ Deadlock trên cùng CPU*: Giả sử trên máy 1 CPU (hoặc khi mọi CPU đều bận), luồng A giữ spinlock `L` rồi nhường CPU; luồng B chạy lên và gọi `acquire(L)`. Vì `acquire()` quay vòng vô hạn mà không chịu nhường CPU (lại còn tắt ngắt timer bằng `push_off()`!), luồng B sẽ chiếm cứng CPU mãi mãi — luồng A không bao giờ được lập lịch chạy lại để nhả `L`!
   - *Vi phạm bất biến tắt ngắt*: Spinlock yêu cầu ngắt phải luôn tắt suốt thời gian nắm giữ, trong khi một tiến trình đi ngủ lại đòi ngắt (đặc biệt là ngắt hoàn tất đĩa và ngắt timer) phải bật để có thể đánh thức nó sau này!

### Hiện thực `struct sleeplock` trong `kernel/sleeplock.c`

Để giải quyết cả hai hạn chế, xv6 xây dựng **Sleep-lock** — một loại khóa cho phép **tiến trình chờ sẽ ngủ (`sleep`) nhường CPU**, đồng thời **ngắt và chuyển ngữ cảnh vẫn hoạt động bình thường** trong suốt thời gian giữ khóa:

```c
// kernel/sleeplock.h
struct sleeplock {
  uint locked;        // 0: rảnh, 1: đang bị một tiến trình nắm giữ
  struct spinlock lk; // Spinlock NỘI BỘ chỉ dùng bảo vệ trường `locked` trong vài chu kỳ!

  // Thông tin gỡ lỗi:
  char *name;
  int pid;            // PID của tiến trình đang sở hữu sleep-lock (chú ý: PID, KHÔNG phải CPU!)
};

// kernel/sleeplock.c:22
void acquiresleep(struct sleeplock *lk) {
  acquire(&lk->lk);          // Chiếm spinlock nội bộ (rất ngắn)
  while (lk->locked) {
    // Ngủ chờ: atomically nhả lk->lk và chuyển tiến trình sang SLEEPING!
    sleep(lk, &lk->lk);
  }
  lk->locked = 1;
  lk->pid = myproc()->pid;
  release(&lk->lk);          // Nhả spinlock nội bộ -> NGẮT BẬT LẠI BÌNH THƯỜNG!
}

void releasesleep(struct sleeplock *lk) {
  acquire(&lk->lk);
  lk->locked = 0;
  lk->pid = 0;
  wakeup(lk);                // Đánh thức các tiến trình đang ngủ chờ sleep-lock này
  release(&lk->lk);
}
```

### Quy tắc Sử dụng & So sánh Spinlock vs Sleep-Lock

Nhìn vào cơ chế vận hành của `acquiresleep()`, ta rút ra ngay **hai điều cấm kỵ tuyệt đối** khi dùng sleep-lock:
- **Cấm dùng Sleep-lock trong hàm xử lý ngắt (Interrupt Handlers)**: Vì `acquiresleep()` có thể gọi `sleep()` nhường CPU (điều bất hợp pháp trong ngữ cảnh ngắt), hơn nữa sleep-lock để ngắt bật nên có thể gây self-deadlock nếu ngắt đụng lại đúng khóa đó.
- **Quy tắc lồng nhau bất đối xứng**: **Được phép** chiếm một spinlock *bên trong* vùng găng của một sleep-lock (như `bread()` giữ sleep-lock `b->lock` rồi gọi `virtio_disk_rw()` chiếm spinlock `vdisk_lock`), nhưng **TUYỆT ĐỐI CẤM** gọi `acquiresleep()` *bên trong* vùng găng của một spinlock (vì sẽ cố ngủ trong khi đang giữ spinlock và tắt ngắt!).

| Tiêu chí so sánh | Spinlock (`struct spinlock`) | Sleep-Lock (`struct sleeplock`) |
| :--- | :--- | :--- |
| **Hành vi khi chờ khóa** | Chờ bận (*busy-waiting* / quay vòng `amoswap`) | Ngủ (*blocking* via `sleep()`), nhường CPU cho tiến trình khác |
| **Trạng thái ngắt khi giữ khóa** | **Tắt ngắt** trên lõi hiện hành (`push_off`) | **Ngắt vẫn bật** bình thường (chỉ tắt ngắt thoáng qua lúc chạm `lk->lk`) |
| **Chủ sở hữu & Di cư CPU** | Gắn chặt vào **1 CPU cụ thể** (`lk->cpu`), cấm `yield()` | Gắn vào **1 Tiến trình** (`lk->pid`), có thể ngủ & tỉnh dậy trên **CPU khác**! |
| **Dùng trong Interrupt Handler?** | **CÓ** (được thiết kế cho cả top-half lẫn bottom-half) | **KHÔNG** (gây `panic` hoặc deadlock ngay lập tức) |
| **Độ dài vùng găng phù hợp** | Cực ngắn (vài chục đến vài trăm chu kỳ, không I/O) | Dài (hàng mili giây: đọc/ghi đĩa trong `bio.c`, `fs.c`) |
| **Quan hệ lồng nhau** | Không được gọi `acquiresleep()` khi đang giữ spinlock | Hoàn toàn hợp lệ khi chiếm/nhả spinlock bên trong vùng găng sleep-lock |

:::concept Tại sao Spinlock Đơn giản Gây Thảm họa Cache-Line Bouncing trên Máy Đa lõi?
Hãy nhìn sâu xuống tầng phần cứng **giao thức nhất quán bộ nhớ đệm (Cache Coherence — MESI / MOESI)** khi 16 lõi CPU cùng tranh chấp một spinlock kiểu `amoswap` của xv6:

1. Lõi 0 đang giữ khóa (`lk->locked == 1`). Dòng cache 64-byte chứa biến `lk->locked` nằm ở trạng thái **Modified (M)** trong L1d Cache của Lõi 0.
2. Lõi 1..15 cùng chạy vòng lặp `while (__sync_lock_test_and_set(&lk->locked, 1) != 0);`.
3. **Nút thắt tử thần của Test-And-Set (TAS) thuần**: Mỗi lệnh `amoswap` là một **thao tác GHI**, nên nó buộc phần cứng phát thông điệp **RFO (Read-For-Ownership)** lên bus liên kết (*interconnect*) để **vô hiệu hóa (invalidate)** bản sao dòng cache ở tất cả các lõi khác và kéo dòng cache đó về trạng thái độc quyền ở lõi mình!
4. Kết quả là ngay cả khi khóa chưa hề được nhả, **15 lõi đang chờ liên tục giằng co kéo qua kéo lại cùng một dòng cache 64-byte qua interconnect** — hiện tượng **Cache-Line Bouncing (nảy dòng cache)**. Băng thông liên kết bị bão hòa hoàn toàn, làm chậm luôn cả Lõi 0 đang giữ khóa (khi Lõi 0 muốn ghi `0` để nhả khóa, chính nó cũng phải xếp hàng gửi RFO để đòi lại dòng cache từ tay 15 lõi kia!).

**Cải tiến đầu tiên — TTAS (Test-and-Test-and-Set)**: Trước khi phát lệnh nguyên tử `amoswap`, CPU chỉ đọc kiểm tra bằng lệnh `load` thông thường (`while (lk->locked != 0)`). Khi đó cả 15 lõi đều giữ bản sao dòng cache ở trạng thái **Shared (S)** trong L1d cục bộ mà **không hề phát lưu lượng nào lên bus**! Tuy nhiên, ngay khoảnh khắc Lõi 0 ghi `0` để nhả khóa, toàn bộ 15 lõi cùng lúc thấy `0` và đồng loạt bắn 15 lệnh `amoswap` gây ra "cơn bão vô hiệu hóa" (*invalidation storm*), đồng thời không có tính công bằng (*FIFO fairness* — một lõi có thể bị bỏ đói *starvation*). Để giải quyết triệt để cả *bouncing* lẫn *fairness*, các nhân hệ điều hành hiện đại tiến hóa sang **Ticket Lock, MCS Lock và `qspinlock`**.
:::

---

## 6.9. Thế giới Thực: Pthreads, Chi phí Khóa, Lập trình Không khóa & Bài tập

Phần *Real World* của Chương 6 nêu bật những góc nhìn thực tiễn quan trọng khi bước ra khỏi khuôn khổ giảng dạy của xv6:

- **Đóng gói khóa & Công cụ phát hiện Race**: Lập trình trực tiếp với khóa rất dễ bỏ sót một bất biến nào đó. Thực hành tốt trong phần mềm lớn là giấu khóa bên trong các cấu trúc trừu tượng bậc cao (như hàng đợi đồng bộ, kênh truyền *channels* trong Go/Rust) và sử dụng các công cụ kiểm tra tự động phát hiện race động như **ThreadSanitizer (TSan)** hay **KCSAN (Kernel Concurrency Sanitizer)** trong Linux, kết hợp **Lockdep** để phát hiện tự động mọi nguy cơ đảo ngược thứ tự khóa trước cả khi deadlock thực sự xảy ra.
- **Đa luồng Người dùng (POSIX Threads — Pthreads) & Hỗ trợ từ Nhân**: Các hệ điều hành thực tế cho phép một tiến trình chứa nhiều luồng (*threads*) chia sẻ chung không gian địa chỉ ảo và chạy song song trên nhiều lõi CPU. Pthreads cung cấp khóa user-level (`pthread_mutex_t`, có tùy chọn `PTHREAD_MUTEX_RECURSIVE`), biến điều kiện và rào cản. Để hỗ trợ Pthreads, nhân phải giải quyết hai bài toán mà xv6 chưa có: (1) nếu một luồng bị chặn trong lời gọi hệ thống, các luồng khác cùng tiến trình vẫn phải tiếp tục chạy bình thường; (2) khi một luồng thay đổi bảng trang chung (ví dụ gọi `munmap()`), nhân phải gửi **Ngắt Liên Lõi (IPI — Inter-Processor Interrupt)** để ép mọi CPU khác đang chạy luồng của cùng tiến trình thực hiện **TLB Shootdown** (`sfence.vma`).
- **Thuật toán Thuần Phần mềm vs Lệnh Nguyên tử**: Về mặt lý thuyết, có thể xây dựng loại trừ tương hỗ không cần lệnh nguyên tử phần cứng (như *Lamport's Bakery Algorithm* năm 1974 hay thuật toán *Peterson*), nhưng chúng quá chậm và dễ vỡ dưới mô hình bộ nhớ yếu hiện đại nên mọi hệ điều hành thực tế đều dùng lệnh nguyên tử phần cứng (`amoswap`, `lr/sc`, `LOCK CMPXCHG`, `LDAXR/STLXR`).
- **Lập trình Không khóa (Lock-Free Programming)**: Để né chi phí khóa và tranh chấp dòng cache, các nhân hiệu năng cao sử dụng thuật toán *lock-free* (ví dụ danh sách liên kết cho phép đọc hoàn toàn không cần khóa và chèn bằng 1 lệnh nguyên tử CAS). Tuy nhiên, lập trình lock-free cực kỳ tinh vi vì phải tự xử lý thủ công thứ tự bộ nhớ yếu, vấn đề **ABA** và bài toán thu hồi bộ nhớ an toàn (*safe memory reclamation*) — do đó xv6 chủ động tránh lock-free để giữ nhân dễ hiểu và chứng minh được tính đúng đắn.

---

:::modern2026 Đồng bộ Hóa Nhân Hiện đại năm 2026: Ticket / MCS / `qspinlock`, RCU trong Linux 6.x & Mô hình Bộ nhớ C11 / LKMM | status=valid
Toàn bộ nguyên lý của Chương 6 — **loại trừ tương hỗ bảo vệ bất biến, thứ tự khóa chống deadlock, tắt ngắt khi giữ spinlock và rào cản bộ nhớ chống đảo thứ tự** — vẫn là nền tảng bất biến tuyệt đối trong năm 2026. Trên nền tảng đó, các nhân hệ điều hành máy chủ quy mô 128–512+ lõi CPU (tiêu biểu là **Linux 6.x**) đã nâng cấp các nguyên thủy đồng bộ lên ba tầng công nghệ đỉnh cao:

1. **Tiến hóa của Spinlock: Từ TAS (xv6) → Ticket Lock → MCS Lock → Linux `qspinlock`**:
   - **Ticket Spinlock** (Linux 2.6.25–4.1): Giống máy bốc số ở ngân hàng — mỗi CPU dùng `atomic_fetch_add` lấy một số thứ tự (`tail`) và quay vòng chờ cho tới khi `head == my_ticket`. Ticket lock bảo đảm **công bằng tuyệt đối theo thứ tự FIFO** (triệt tiêu *starvation*), nhưng mọi CPU chờ vẫn quay vòng trên **cùng một biến `head` chung**, nên khi nhả khóa vẫn gây bão vô hiệu hóa cache trên hàng trăm lõi!
   - **MCS Lock** (Mellor-Crummey & Scott): Mỗi CPU chờ tự tạo một nút cục bộ trên ngăn xếp riêng và nối vào hàng đợi liên kết của khóa; mỗi CPU chỉ quay vòng đọc **biến cục bộ của riêng mình** nằm gọn trong L1d Cache của chính nó (0 lưu lượng bus!). Khi nhả khóa, chủ cũ chỉ ghi đúng 1 bit vào nút của CPU đứng ngay kế tiếp (*O(1) cache miss*).
   - **Queued Spinlock (`qspinlock`)** — Chuẩn mặc định của Linux trên x86-64, ARM64 và RISC-V hiện đại: Kết hợp sự nhỏ gọn **đúng 4 byte** của spinlock truyền thống với khả năng mở rộng của MCS Lock! Khi không có tranh chấp (fast path), `qspinlock` chiếm khóa bằng 1 lệnh nguyên tử duy nhất; khi có >= 2 lõi tranh chấp (slow path), các lõi tự động nối vào mảng nút MCS riêng theo từng CPU (`per-CPU mcs_spinlock`), giữ thông lượng ổn định ngay cả trên máy chủ 256 lõi NUMA, đồng thời hỗ trợ **PV-qspinlock** cho máy ảo để tránh *Lock Holder Preemption*.

2. **RCU (Read-Copy-Update) — Vũ khí Mở rộng Đọc-Nhiều-Ghi-Ít của Linux 6.x**:
   - Nhiều cấu trúc cốt lõi của nhân (bảng định tuyến mạng, cây thư mục VFS `dcache`, danh sách tiến trình, chính sách bảo mật) có tỷ lệ **99.9% đọc và 0.1% ghi**. Nếu dùng spinlock hay thậm chí reader-writer lock (`rwlock`), hàng trăm luồng đọc vẫn phải ghi nguyên tử tăng/giảm biến đếm `readers_count` trên cùng một dòng cache — vẫn gây *cache-line bouncing* thảm khốc!
   - **RCU** cho phép **bên đọc (`rcu_read_lock()` / `rcu_read_unlock()`) chạy với chi phí GẦN BẰNG 0**: không lệnh nguyên tử, không rào cản bộ nhớ phần cứng (trên phần lớn kiến trúc), không ghi vào bất kỳ dòng cache dùng chung nào (trên nhân non-preemptible, `rcu_read_lock()` đơn thuần chỉ tắt preemption!).
   - Khi cần cập nhật, **bên ghi** thực hiện 3 bước: (a) **Copy** sang bản sao mới và sửa đổi, (b) **Update** công bố con trỏ mới bằng đúng một lệnh ghi nguyên tử có ngữ nghĩa release (`rcu_assign_pointer`), và (c) chờ hết một **Chu kỳ ân hạn (Grace Period — `synchronize_rcu()` / `call_rcu()`)** — khoảng thời gian bảo đảm mọi luồng đọc cũ còn đang tham chiếu phiên bản cũ đã đi qua trạng thái tĩnh (*quiescent state*) — rồi mới giải phóng bộ nhớ cũ. Linux 6.x mở rộng RCU mạnh mẽ với **SRCU (Sleepable RCU)**, **Tasks RCU** (phục vụ gắn/gỡ probe eBPF và ftrace) và cơ chế thu hồi tự động giảm độ trễ cho hệ thống thời gian thực `PREEMPT_RT` (chính thức hợp nhất vào nhánh chính Linux 6.12!).

3. **Mô hình Bộ nhớ C11/C++11 & LKMM (Linux Kernel Memory Model) — Vượt ra ngoài `fence rw,rw`**:
   - Dùng `fence rw,rw` toàn phần như xv6 luôn an toàn nhưng khá nặng nề trên kiến trúc yếu như ARM64 và RISC-V. Chuẩn **C11/C++11 `<stdatomic.h>`** và đặc tả hình thức **LKMM (Linux Kernel Memory Model — kiểm chứng tự động bằng công cụ `herd7`)** phân tách chi tiết các mức thứ tự bộ nhớ:
     - `memory_order_relaxed`: Chỉ bảo đảm nguyên tử (không xé dữ liệu), không áp đặt thứ tự (dùng cho bộ đếm thống kê).
     - `memory_order_acquire` / `memory_order_release` (`smp_load_acquire` / `smp_store_release`): Chỉ tạo rào cản **một chiều** vừa đủ cho mô hình *Producer–Consumer* và khóa — nhẹ hơn đáng kể so với rào cản hai chiều toàn phần `smp_mb()` (`fence rw,rw`).
     - `memory_order_seq_cst`: Tuần tự nhất quán toàn cục, mạnh nhất nhưng tốn kém nhất.
   - Đồng thời, trên Linux, cộng đồng dùng macro **`READ_ONCE()` / `WRITE_ONCE()`** thay vì truy cập trần vào biến dùng chung để chống các phép tối ưu hóa nguy hiểm của trình biên dịch hiện đại (như *load/store tearing*, *load fusing*, *invented loads* và *C data-race Undefined Behavior* mà Chương 9 xv6 nhắc tới).
:::

---

## 6.10. Tóm tắt & Phân tích Bài tập Chương 6

### Tóm tắt Bất biến Thiết kế Khóa trong xv6

1. **Bất biến loại trừ tương hỗ**: `acquire()` dùng `amoswap` quay vòng cho tới khi tráo thành công `0 → 1`.
2. **Bất biến chống tự khóa chết do ngắt**: `push_off()` chạy *trước* `amoswap`; `pop_off()` chạy *sau* `__sync_lock_release`.
3. **Bất biến chống tái nhập**: `holding(lk)` gây `panic` nếu chính CPU đó đòi lại khóa mình đang cầm.
4. **Bất biến thứ tự bộ nhớ RVWMO**: `__sync_synchronize()` (`fence rw,rw`) kẹp chặt hai đầu vùng găng.
5. **Bất biến phân tách Spinlock vs Sleep-lock**: Không bao giờ `yield()` khi giữ spinlock; không bao giờ `acquiresleep()` trong hàm ngắt hoặc khi đang giữ spinlock.

### Phân tích Hướng dẫn Bài tập Chương 6 (Nguyên tác)

1. **Bỏ `acquire`/`release` trong `kalloc()` và thử kích phát lỗi**:
   - *Phân tích*: Ngay cả khi bỏ khóa trong `kalloc()`, hệ thống vẫn có thể boot và chạy vài lệnh đơn giản mà không sập ngay — minh họa rõ sự quỷ quyệt của race condition! Khi chạy `usertests` đa tiến trình trên nhiều CPU (`CPUS=3`) hoặc chèn vòng lặp trễ giả vào giữa dòng đọc `r = kmem.freelist` và cập nhật `kmem.freelist = r->next`, hai CPU sẽ nhận về **cùng một trang vật lý** cho hai tiến trình khác nhau, dẫn tới hỏng bảng trang, hỏng ngăn xếp và `panic` hỗn loạn.
2. **Bỏ khóa trong `kfree()` (giữ khóa trong `kalloc()`)**:
   - *Phân tích*: Lỗi trong `kfree()` **không hề ít nguy hiểm hơn** `kalloc()`! Nếu hai CPU đồng thời gọi `kfree()` sẽ gây *lost update* (rò rỉ trang vật lý vĩnh viễn); tệ hơn, nếu một CPU gọi `kfree()` cùng lúc CPU khác gọi `kalloc()` (dù `kalloc` có giữ khóa, `kfree` lại không thèm chiếm khóa!), danh sách liên kết bị phá hỏng hoàn toàn dẫn tới con trỏ rác hoặc chu trình vô hạn.
3. **Tối ưu song song cho `kalloc.c` (Per-CPU Freelist)**:
   - *Phân tích*: Thay `struct { struct spinlock lock; struct run *freelist; } kmem;` thành mảng `kmem[NCPU]`. Trong `kfree()` và `kalloc()`, tắt ngắt (`push_off()`), lấy `id = cpuid()` để thao tác trực tiếp trên `kmem[id]` với `kmem[id].lock`. Nếu `kmem[id].freelist == 0`, duyệt sang các CPU khác `other`, chiếm `kmem[other].lock` và lấy trộm trang trống. (Để tránh deadlock khi hai CPU cạn trang đồng thời trộm chéo nhau, chỉ giữ khóa của **một** CPU tại một thời điểm: nhả `kmem[id].lock` trước khi chiếm `kmem[other].lock`!).
4. **Bảng băm song song (Parallel Hash Table) dùng Pthreads**:
   - *Phân tích*: Chuyển từ 1 mutex toàn bảng sang **khóa riêng cho từng bucket (lock striping)** cho phép thao tác `put`/`get` mở rộng gần tuyến tính theo số lõi CPU.
5. **Hiện thực tập con Pthreads trong xv6**:
   - *Phân tích*: Yêu cầu tách biệt khái niệm **không gian địa chỉ (process / address space)** khỏi **luồng thực thi (kernel thread)** để nhiều `struct proc` chia sẻ chung 1 `pagetable` (cần khóa đồng bộ cho `sbrk()` và cơ chế đồng bộ `sz` giữa các luồng).
