# Chương 7: Chuyển Ngữ cảnh (Context Switch), Bộ lập lịch & Sleep/Wakeup

Chương này giải phẫu trọn vẹn Chương 7 (*Scheduling*) của nguyên tác MIT xv6 RISC-V Rev 4 — phần lõi tạo nên ảo giác kỳ diệu nhất của mọi hệ điều hành đa nhiệm: **khi số tiến trình lớn hơn rất nhiều số lõi CPU vật lý, mỗi tiến trình vẫn cảm giác như mình đang sở hữu trọn vẹn một CPU ảo riêng biệt**.

Để hiện thực hóa quá trình **ghép kênh thời gian (multiplexing)** trong suốt và an toàn trên máy RISC-V đa lõi, nhân hệ điều hành phải kết hợp nhuần nhuyễn bốn cơ chế tinh vi: hàm hợp ngữ chuyển ngữ cảnh **`swtch.S`** lưu/khôi phục đúng 14 thanh ghi *callee-saved*, kiến trúc **coroutine hai chặng `sched()` ↔ `scheduler()`** chạy trên ngăn xếp riêng của từng CPU kèm nghi thức chuyển giao khóa **`p->lock`**, bộ nguyên thủy đồng bộ có điều kiện **`sleep(chan, lk)` / `wakeup(chan)`** triệt tiêu bài toán **Lost Wakeup**, và giao thức dọn dẹp vòng đời tiến trình **`wait()` / `exit()` / `kill()`** không lỗi tranh chấp.

---

## 7.1. Đa nhiệm Hợp tác, Đa nhiệm Trưng dụng & 6 Thách thức Cốt lõi

Xv6 ghép kênh các tiến trình lên các CPU vật lý bằng cách chuyển đổi CPU từ tiến trình này sang tiến trình khác trong **hai tình huống**:

1. **Chuyển đổi tự nguyện / Đa nhiệm hợp tác (Voluntary Switch)**: Xảy ra khi một tiến trình thực hiện lời gọi hệ thống phải chờ một sự kiện chưa sẵn sàng — chẳng hạn `read()` chờ bàn phím hoặc ổ đĩa, `wait()` chờ con kết thúc, hoặc `sleep()` chờ nhịp đồng hồ. Tiến trình chủ động gọi cơ chế `sleep` để nhường CPU cho tiến trình khác.
2. **Chuyển đổi cưỡng bức / Đa nhiệm trưng dụng (Involuntary / Preemptive Switch)**: Xảy ra định kỳ khi tiến trình chạy tính toán liên tục (*compute-bound*) mà không chịu gọi hệ thống chặn nào. Ngắt bộ định thời (Timer Interrupt — Chương 5) cắt ngang tiến trình sau mỗi lát cắt thời gian (~100 ms trên QEMU) và cưỡng chế gọi `yield()`.

Cài đặt cơ chế multiplexing hoàn chỉnh trên máy đa lõi đặt ra **6 thách thức kỹ thuật căn bản** mà toàn bộ chương này sẽ giải quyết từng bước:

| # | Thách thức kỹ thuật | Giải pháp kiến trúc trong xv6 |
| :-: | :--- | :--- |
| 1 | **Chuyển luồng thực thi không thể viết bằng C thuần** | Hàm hợp ngữ `swtch(old, new)` trong `kernel/swtch.S` tráo `ra`, `sp`, `s0–s11` |
| 2 | **Cưỡng chế chuyển đổi trong suốt với tiến trình user** | Ngắt bộ định thời Sstc (`stimecmp`) → `devintr()` trả `2` → `yield()` |
| 3 | **Nhiều CPU cùng truy cập bảng tiến trình `proc[]` chung** | Nghi thức khóa `p->lock` truyền tay xuyên qua `swtch()` & `wait_lock` |
| 4 | **Tiến trình thoát không thể tự giải phóng ngăn xếp đang dùng** | Chuyển sang trạng thái `ZOMBIE`, nhường CPU vĩnh viễn để cha `wait()` thu dọn |
| 5 | **Mỗi CPU đa lõi phải biết mình đang chạy tiến trình nào** | Thanh ghi `tp` giữ `hartid` → `mycpu()` / `myproc()` trỏ tới `cpus[id].proc` |
| 6 | **Chờ sự kiện mà không bị rơi mất tín hiệu đánh thức** | Cơ chế `sleep(chan, lk)` / `wakeup(chan)` với giao thức khóa chồng lấn |

---

## 7.2. Chuyển Ngữ cảnh (`swtch.S`) & Mô hình 2 Chặng qua Scheduler Thread

Hình 7.1 trong nguyên tác mô tả toàn bộ hành trình chuyển từ một tiến trình người dùng (ví dụ `shell`) sang một tiến trình khác (ví dụ `cat`) trên cùng một CPU. Điểm đặc biệt sống còn là xv6 **không chuyển trực tiếp từ ngăn xếp nhân của `shell` sang ngăn xếp nhân của `cat`**, mà luôn đi qua **hai lần gọi `swtch()`** thông qua một **luồng lập lịch riêng của CPU (`scheduler thread`)**:

```
   [shell (User Space)]                                       [cat (User Space)]
            │ (1) Trap (Timer / Syscall)                               ▲ (6) sret (usertrapret)
            ▼                                                          │
   [shell Kernel Thread]  (chạy trên p_shell->kstack)         [cat Kernel Thread] (chạy trên p_cat->kstack)
            │ (2) yield()/sleep() -> sched()                           ▲ (5) swtch() trả về sched()
            │     swtch(&p_shell->context, &c->context)                │     của cat!
            ▼                                                          │
            └───────────────▶ [Per-CPU Scheduler Thread] ──────────────┘
                              (chạy trên ngăn xếp boot riêng của CPU!)
                              (3) Nhả p_shell->lock, tìm proc RUNNABLE (cat)
                              (4) Giữ p_cat->lock, swtch(&c->context, &p_cat->context)
```

### Tại sao Mỗi CPU Bắt buộc Phải có Một Luồng Scheduler & Ngăn xếp Riêng?

Giả sử thay vì có ngăn xếp riêng cho `scheduler()`, nhân cho hàm `scheduler()` chạy trực tiếp trên ngăn xếp nhân `p_shell->kstack` của tiến trình `shell` vừa nhường CPU:
- Ngay khi `scheduler()` đánh dấu `shell` là `RUNNABLE` và nhả `p_shell->lock` để tìm tiến trình mới, một **CPU thứ hai** đang rảnh có thể lập tức nhìn thấy `shell` đang `RUNNABLE`, đánh thức và chạy `shell` trên chính `p_shell->kstack` đó!
- Kết quả là **hai CPU vật lý đồng thời đẩy/bật khung ngăn xếp trên CÙNG một vùng nhớ `p_shell->kstack`**, làm nát toàn bộ địa chỉ trả về và biến cục bộ trong chớp mắt!
- Do đó, mỗi CPU vật lý có một **ngăn xếp scheduler độc lập** (chính là ngăn xếp khởi động `stack0` cấp sẵn cho từng hart lúc boot) và một bản lưu thanh ghi riêng `cpu->context`. Nhờ có nhiều ngăn xếp scheduler độc lập (một cái cho mỗi CPU), nhiều CPU có thể đồng thời chuyển ngữ cảnh mà không giẫm chân lên nhau.

### `struct context` & Giải phẫu Hợp ngữ `kernel/swtch.S`

Hàm `swtch(struct context *old, struct context *new)` hoàn toàn không hiểu khái niệm tiến trình, khóa hay bảng trang; việc duy nhất của nó là **lưu bộ thanh ghi của luồng cũ vào `old`, nạp bộ thanh ghi của luồng mới từ `new`, rồi thực hiện lệnh `ret`**.

Trên kiến trúc RISC-V 64-bit, `struct context` (`kernel/proc.h:2`) chỉ lưu đúng **14 thanh ghi 64-bit (112 byte)** — toàn bộ là các thanh ghi **callee-saved** theo quy ước gọi hàm (ABI) của RISC-V:

```c
// kernel/proc.h:2 — Đúng 14 thanh ghi Callee-Saved của RISC-V ABI
struct context {
  uint64 ra;   // Offset 0:   Return Address (địa chỉ lệnh kế tiếp sau lời gọi swtch)
  uint64 sp;   // Offset 8:   Stack Pointer (chuyển sang ngăn xếp nhân của luồng mới!)
  uint64 s0;   // Offset 16:  Callee-saved registers s0 (fp) .. s11
  uint64 s1;   // Offset 24
  uint64 s2;   // Offset 32
  uint64 s3;   // Offset 40
  uint64 s4;   // Offset 48
  uint64 s5;   // Offset 56
  uint64 s6;   // Offset 64
  uint64 s7;   // Offset 72
  uint64 s8;   // Offset 80
  uint64 s9;   // Offset 88
  uint64 s10;  // Offset 96
  uint64 s11;  // Offset 104
};
```

Và đây là toàn bộ 33 dòng hợp ngữ tuyệt tác của **`kernel/swtch.S`**:

```asm
# void swtch(struct context *old, struct context *new);
# Tham số ABI RISC-V: a0 = old, a1 = new
.globl swtch
swtch:
  # Pha 1: Lưu 14 thanh ghi callee-saved của luồng CŨ vào struct context *old (a0)
  sd ra, 0(a0)
  sd sp, 8(a0)
  sd s0, 16(a0)
  sd s1, 24(a0)
  sd s2, 32(a0)
  sd s3, 40(a0)
  sd s4, 48(a0)
  sd s5, 56(a0)
  sd s6, 64(a0)
  sd s7, 72(a0)
  sd s8, 80(a0)
  sd s9, 88(a0)
  sd s10, 96(a0)
  sd s11, 104(a0)

  # Pha 2: Khôi phục 14 thanh ghi callee-saved của luồng MỚI từ struct context *new (a1)
  ld ra, 0(a1)
  ld sp, 8(a1)     # <--- KHOẢNH KHẮC ĐỔI NGĂN XẾP! CPU chuyển sang stack của luồng mới
  ld s0, 16(a1)
  ld s1, 24(a1)
  ld s2, 32(a1)
  ld s3, 40(a1)
  ld s4, 48(a1)
  ld s5, 56(a1)
  ld s6, 64(a1)
  ld s7, 72(a1)
  ld s8, 80(a1)
  ld s9, 88(a1)
  ld s10, 96(a1)
  ld s11, 104(a1)

  ret              # <--- KHOẢNH KHẮC ĐỔI LUỒNG LỆNH! pc <- ra (trả về nơi luồng mới từng gọi swtch!)
```

Ba câu hỏi kinh điển khi đọc `swtch.S`:
1. **Tại sao `swtch.S` KHÔNG cần lưu các thanh ghi *caller-saved* (`t0–t6`, `a0–a7`)?** Vì đối với trình biên dịch C (GCC), `swtch()` chỉ là một **lời gọi hàm C bình thường**! Trình biên dịch đã tự động sinh mã trong hàm gọi (`sched()` hoặc `scheduler()`) để cất mọi thanh ghi *caller-saved* còn dùng lên ngăn xếp *trước* khi `call swtch`, và tự nạp lại từ ngăn xếp *sau* khi `swtch` quay về.
2. **Tại sao `swtch.S` KHÔNG lưu thanh ghi bộ đếm chương trình `pc`?** Vì CPU RISC-V không có lệnh đọc/ghi trực tiếp `pc`, và quan trọng hơn ta *không muốn* quay lại giữa thân hàm `swtch`, mà muốn quay về **câu lệnh ngay sau lời gọi `swtch()` trong hàm đã gọi nó** — địa chỉ đó nằm gọn trong thanh ghi **`ra` (Return Address)**! Khi lệnh `ret` (`jalr zero, 0(ra)`) chạy ở cuối `swtch.S`, nó nạp `ra` vừa khôi phục từ `new` vào `pc`: thế là lời gọi `swtch()` từ `sched()` lại **"trả về" ngay vào giữa vòng lặp của `scheduler()`** trên ngăn xếp của `scheduler()`!
3. **Tại sao `swtch.S` KHÔNG đổi bảng trang `satp`?** Vì `swtch()` chuyển đổi giữa hai **luồng nhân** (hoặc giữa luồng nhân và luồng scheduler), mà mọi luồng nhân trong xv6 đều dùng chung một bảng trang nhân **`kernel_pagetable`**! Việc chuyển sang bảng trang người dùng `p->pagetable` chỉ diễn ra khi tiến trình rời nhân trở về user space tại `usertrapret()` → `userret` (`trampoline.S`).

---

## 7.3. Luồng Coroutine `sched()` ↔ `scheduler()`, Chuyển giao `p->lock` & Ngoại lệ `forkret`

Lấy `swtch()` làm viên gạch nền tảng, hãy khảo sát cách hai hàm **`sched()`** (`kernel/proc.c:491`) và **`scheduler()`** (`kernel/proc.c:445`) phối hợp như một cặp **đồng trình (coroutines)** đối xứng để hoán đổi tiến trình trên từng CPU.

### Giao thức Nghiêm ngặt khi Nhường CPU (`yield`, `sleep`, `exit` → `sched`)

Bất kỳ luồng nhân nào muốn từ bỏ CPU (dù là qua `yield()`, `sleep()`, hay `exit()`) đều bắt buộc tuân theo đúng 4 bước:
1. Chiếm khóa tiến trình của chính mình: `acquire(&p->lock)`.
2. Nhả mọi khóa khác mà nó đang nắm giữ (để không gây deadlock).
3. Cập nhật trạng thái mới của chính mình (`p->state = RUNNABLE` trong `yield()`, `SLEEPING` trong `sleep()`, hoặc `ZOMBIE` trong `exit()`).
4. Gọi **`sched()`**.

```c
// kernel/proc.c:491 — Cổng duy nhất để một luồng nhân nhường CPU cho scheduler
void sched(void) {
  int intena;
  struct proc *p = myproc();

  // Kiểm tra 4 bất biến sống còn trước khi chuyển ngữ cảnh:
  if (!holding(&p->lock))
    panic("sched p->lock");          // Phải đang giữ p->lock
  if (mycpu()->noff != 1)
    panic("sched locks");            // CHỈ ĐƯỢC GIỮ ĐÚNG 1 KHÓA DUY NHẤT (p->lock)!
  if (p->state == RUNNING)
    panic("sched running");          // Trạng thái phải đã đổi rời khỏi RUNNING
  if (intr_get())
    panic("sched interruptible");    // Ngắt phải đang TẮT

  // Lưu intena (thuộc tính của luồng nhân, KHÔNG phải của CPU!) trước khi swtch
  intena = mycpu()->intena;
  swtch(&p->context, &mycpu()->context);
  mycpu()->intena = intena;          // Khôi phục intena khi luồng được đánh thức sau này!
}
```

### Vòng lặp Bộ lập lịch `scheduler()` trên Mỗi CPU

Mỗi lõi RISC-V sau khi khởi tạo xong ở `main()` đều nhảy vào vòng lặp vô tận `scheduler()` (`kernel/proc.c:445`) và sống mãi trong đó:

```c
// kernel/proc.c:445 — Bộ lập lịch xoay vòng (Round-Robin) chạy trên mỗi CPU
void scheduler(void) {
  struct proc *p;
  struct cpu *c = mycpu();
  c->proc = 0;

  for (;;) {
    // QUAN TRỌNG: Bật ngắt ở mỗi vòng lặp để tránh deadlock khi mọi tiến trình đều ngủ
    // (cần ngắt bàn phím / đĩa / timer đánh thức chúng!).
    intr_on();

    int found = 0;
    for (p = proc; p < &proc[NPROC]; p++) {
      acquire(&p->lock);
      if (p->state == RUNNABLE) {
        // Đánh dấu đang chạy và chuyển ngữ cảnh sang tiến trình p!
        p->state = RUNNING;
        c->proc = p;
        swtch(&c->context, &p->context);

        // Khi tiến trình p gọi sched() nhường CPU, swtch() trả về ĐÚNG TẠI ĐÂY!
        // Tiến trình p lúc này đã đổi state rời khỏi RUNNING và ngừng dùng p->kstack.
        c->proc = 0;
        found = 1;
      }
      release(&p->lock);   // <-- ĐÂY mới là nơi nhả p->lock mà yield()/sleep()/exit() đã chiếm!
    }
    if (found == 0) {
      // Không có tiến trình nào sẵn sàng: ngủ tiết kiệm điện chờ ngắt phần cứng (RISC-V WFI)
      intr_on();
      asm volatile("wfi");
    }
  }
}
```

*(Lưu ý kỹ thuật Rev 4: phiên bản xv6 mới nhất đã bổ sung luôn lệnh `asm volatile("wfi")` — Wait For Interrupt — khi `found == 0` để lõi CPU không đốt 100% điện năng quay vòng vô ích lúc hệ thống rảnh!)*

:::concept Giao thức Chuyển giao p->lock Xuyên qua swtch() & Ngoại lệ Khởi sinh forkret()
**1. Vì sao xv6 Phá vỡ Quy tắc Thông thường bằng cách Giữ `p->lock` Xuyên qua `swtch()`?**

Thông thường, hàm nào gọi `acquire()` thì chính hàm đó sẽ gọi `release()`. Nhưng trong chuyển ngữ cảnh xv6, **tiến trình gọi `acquire(&p->lock)` trong `yield()`/`sleep()`/`exit()`, rồi chuyển sang `scheduler()` để `scheduler()` gọi `release(&p->lock)`** — và ngược lại, **`scheduler()` gọi `acquire(&p->lock)` rồi nhảy sang tiến trình để tiến trình gọi `release(&p->lock)`**!

Lý do sống còn là **`p->lock` bảo vệ bất biến ghép cặp giữa `p->state` và quyền sử dụng ngăn xếp `p->kstack` cùng `p->context`**:
- Giả sử `yield()` đặt `p->state = RUNNABLE` rồi nhả `p->lock` *trước* khi gọi `swtch()`. Khoảnh khắc ngay trước khi `swtch()` kịp lưu thanh ghi và rời khỏi `p->kstack`, **CPU 2** chạy `scheduler()` thấy `p->state == RUNNABLE`, liền nạp `p->context` cũ (chưa kịp lưu mới!) và chạy tiến trình `p` trên chính ngăn xếp `p->kstack` mà CPU 1 vẫn đang dùng — gây sập nhân tức thì!
- Nhờ giữ chặt `p->lock` xuyên suốt thân hàm `swtch()`, CPU 2 nếu chạm tới `p` sẽ phải đứng chờ tại `acquire(&p->lock)` cho đến khi CPU 1 đã **rời khỏi hoàn toàn `p->kstack`**, đặt xong `c->proc = 0` trên ngăn xếp scheduler, và nhả `p->lock`. Điểm nhả khóa sớm nhất hợp lệ duy nhất chính là sau khi `c->proc = 0` trong `scheduler()`!
- Điều tương tự diễn ra chiều ngược lại: khi `scheduler()` đổi `p->state = RUNNING`, nó phải giữ `p->lock` xuyên qua `swtch()` cho tới khi tiến trình `p` đã ổn định hoàn toàn trên `p->kstack` của mình (trở về sau `sched()` trong `yield()`/`sleep()` rồi mới nhả `p->lock`).

**2. Ngoại lệ duy nhất của Cặp Coroutine: Tiến trình Mới sinh `forkret()`**

Nếu ghi vết mọi lệnh `swtch()` trong nhân, ta sẽ thấy một điệu nhảy Coroutine đều đặn: `(proc.c:466 trong scheduler)` ↔ `(proc.c:506 trong sched)`. Ngoại lệ duy nhất là **lần đầu tiên một tiến trình mới tạo (từ `fork()` hoặc tiến trình `init`) được chạy**: nó chưa bao giờ gọi `sched()` trước đó!
- Trong `allocproc()` (`kernel/proc.c:141`), nhân khởi tạo thủ công `p->context.ra = (uint64)forkret` và `p->context.sp = p->kstack + PGSIZE`.
- Khi `scheduler()` chọn tiến trình mới này lần đầu (trong khi đang giữ `p->lock`) và gọi `swtch()`, lệnh `ret` cuối `swtch.S` nhảy thẳng vào đầu hàm **`forkret()`** (`kernel/proc.c:524`).
- Sứ mệnh cốt lõi của `forkret()` là thực hiện đúng nghi thức nhả khóa **`release(&p->lock)`** mà `scheduler()` vừa bàn giao (và riêng tiến trình `init` đầu tiên còn gọi `fsinit(ROOTDEV)` để đọc superblock và khôi phục log hệ thống tệp trong ngữ cảnh tiến trình được phép ngủ!), trước khi gọi `usertrapret()` đưa tiến trình vào không gian người dùng!
:::

---

## 7.4. Định danh Lõi & Tiến trình Hiện hành: `mycpu()` và `myproc()`

Trên máy đơn lõi cổ điển, nhân chỉ cần một biến toàn cục `struct proc *curproc`. Trên máy RISC-V đa lõi, mỗi CPU chạy đồng thời một tiến trình khác nhau nên cần một mảng **`struct cpu cpus[NCPU]`** và một cách nhanh nhất để mỗi lõi biết **mình là CPU số mấy (`hartid`)**.

### Bí mật của Thanh ghi `tp` (Thread Pointer)

Kiến trúc RISC-V có thanh ghi CSR `mhartid` chứa chỉ số phần cứng của lõi, nhưng **`mhartid` chỉ được phép đọc ở chế độ Machine (M-mode), bị cấm đọc ở chế độ Supervisor (S-mode)**! Xv6 hóa giải hạn chế phần cứng này bằng một quy ước thanh ghi khéo léo:
1. Lúc khởi động trong M-mode (`kernel/start.c:45`), mỗi lõi đọc `mhartid` và cất vào thanh ghi đa dụng **`tp` (x4)** (`w_tp(id)`).
2. Khi chạy trong nhân, trình biên dịch C (GCC RISC-V) bảo đảm **không bao giờ tự ý sửa thanh ghi `tp`**. Nhờ vậy `cpuid()` chỉ cần đúng 1 lệnh đọc thanh ghi `r_tp()`, và `mycpu()` trả về `&cpus[cpuid()]`.
3. Vì mã người dùng (user space) hoàn toàn có quyền tự do ghi đè thanh ghi `tp` (thư viện C/TLS dùng `tp` cho *Thread-Local Storage*), `usertrapret()` phải lưu `tp` của nhân vào `p->trapframe->kernel_hartid`, và mỗi lần bẫy quay vào nhân qua `uservec` (`kernel/trampoline.S:78`), hợp ngữ sẽ **khôi phục ngay `tp` từ `trapframe`** trước khi gọi bất kỳ hàm C nào!

### Tính Mong manh của `mycpu()` vs Tính An toàn của `myproc()`

- **`mycpu()` cực kỳ mong manh (Fragile)**: Nếu ngắt đang bật khi mã nhân gọi `c = mycpu()`, một ngắt bộ định thời có thể ập tới ngay ở dòng kế tiếp, khiến tiến trình bị `yield()`, ngủ rồi lát sau được **CPU khác** chạy tiếp! Lúc đó con trỏ `c` vẫn trỏ tới `struct cpu` của CPU cũ — gây hỏng dữ liệu chéo giữa hai lõi! Do đó, **bất kỳ mã nào gọi `cpuid()` hoặc `mycpu()` bắt buộc phải tắt ngắt** (như đang giữ spinlock hoặc gọi `push_off()`) cho tới khi dùng xong con trỏ trả về.
- **`myproc()` hoàn toàn an toàn ngay cả khi ngắt bật**:

```c
// kernel/proc.c:83 — Đọc an toàn con trỏ struct proc của tiến trình hiện hành
struct proc* myproc(void) {
  push_off();            // Tắt ngắt để ngăn di cư CPU trong lúc tra cpus[cpuid()]
  struct cpu *c = mycpu();
  struct proc *p = c->proc;
  pop_off();             // Bật lại ngắt (nếu ban đầu bật)
  return p;              // An toàn! Dù tiến trình đổi sang CPU khác, địa chỉ `struct proc *p` của nó KHÔNG ĐỔI!
}
```

---

## 7.5. Đồng bộ Có điều kiện: `sleep()`, `wakeup()` & Bài toán Lost Wakeup

Khóa spinlock giúp *che giấu* hành động của các luồng khỏi nhau, nhưng một hệ điều hành còn cần cơ chế để các luồng **chủ động phối hợp theo trình tự (sequence coordination / conditional synchronization)**: tiến trình đọc pipe chờ tiến trình ghi đẩy dữ liệu, tiến trình cha `wait()` chờ con `exit()`, tiến trình đọc đĩa chờ ngắt VirtIO hoàn tất.

Xv6 giải quyết tất cả những kịch bản này bằng cặp nguyên thủy nhẹ nhàng: **`sleep(chan, lk)`** và **`wakeup(chan)`**.

### Tiến hóa 4 Phiên bản Semaphore: Giải phẫu Nguồn gốc của Lost Wakeup

Nguyên tác dẫn nhập tuyệt đẹp bằng cách xây dựng một **Semaphore** (có hai thao tác `V` — nhà sản xuất tăng `count`, và `P` — người tiêu dùng chờ `count > 0` rồi giảm `count`) qua 4 phiên bản từ ngây thơ đến hoàn hảo:

#### Phiên bản 1 — Busy-Waiting (Đốt CPU)
```c
void P(struct semaphore *s) {
  while (s->count == 0) ; // Quay vòng vô ích tiêu tốn 100% CPU nếu producer chậm!
  acquire(&s->lock);
  s->count -= 1;
  release(&s->lock);
}
```
*(Chưa kể nếu có 2 consumer cùng thoát `while` lúc `count == 1`, cả hai sẽ trừ `count` xuống `-1`!)*

#### Phiên bản 2 — `sleep(chan)` đơn giản: Thảm họa **Lost Wakeup**!
Giả sử ta có `sleep(chan)` (đưa tiến trình đi ngủ trên kênh `chan`) và `wakeup(chan)` (đánh thức mọi tiến trình ngủ trên `chan`):
```c
void V(struct semaphore *s) {
  acquire(&s->lock);
  s->count += 1;
  wakeup(s);           // Đánh thức consumer nếu đang ngủ trên kênh `s`
  release(&s->lock);
}

void P(struct semaphore *s) {
  while (s->count == 0)  // Dòng 212: Kiểm tra điều kiện
    sleep(s);            // Dòng 213: Đi ngủ chờ V()
  acquire(&s->lock);
  s->count -= 1;
  release(&s->lock);
}
```
**Kịch bản Lost Wakeup (Mất tín hiệu đánh thức)**:
1. CPU 1 chạy `P()`: tại Dòng 212 thấy `s->count == 0` nên chuẩn bị gọi `sleep(s)` ở Dòng 213.
2. **Đúng khe hở giữa Dòng 212 và Dòng 213**, CPU 2 chạy trọn vẹn `V()`: tăng `s->count` lên `1`, gọi `wakeup(s)` — nhưng `P` **vẫn chưa gọi `sleep(s)`**, nên `wakeup(s)` chẳng thấy ai đang ngủ và không làm gì cả!
3. CPU 1 tiếp tục chạy Dòng 213: gọi `sleep(s)` và **ngủ thiếp đi mãi mãi**, chờ một lời gọi `V()` đã xảy ra từ trước trong khi `s->count` đang bằng `1`! Bất biến *"P chỉ ngủ khi `s->count == 0`"* đã bị vỡ giữa Dòng 212 và 213!

#### Phiên bản 3 — Giữ `s->lock` khi gọi `sleep(s)`: Thảm họa **Deadlock**!
Nếu ta di chuyển `acquire(&s->lock)` lên trên vòng `while` trong `P()` để bọc nguyên tử cả kiểm tra điều kiện lẫn `sleep(s)`:
```c
void P(struct semaphore *s) {
  acquire(&s->lock);
  while (s->count == 0)
    sleep(s);          // DEADLOCK! P đi ngủ mà tay vẫn nắm chặt s->lock!
  s->count -= 1;
  release(&s->lock);
}
```
Đúng là `V()` không chen vào giữa Dòng 212–213 được nữa — nhưng vì `P()` **đi ngủ khi vẫn giữ `s->lock`**, nên khi `V()` chạy sau đó sẽ bị kẹt vĩnh viễn tại `acquire(&s->lock)` và **không bao giờ đánh thức được `P()`**!

#### Phiên bản 4 — Giải pháp Kinh điển của xv6: Truyền kèm Khóa Điều kiện `sleep(chan, &s->lock)`
Chìa khóa tháo gỡ nút thắt nằm ở giao diện của `sleep`: **người gọi phải truyền khóa điều kiện (`condition lock`, ở đây là `&s->lock`) vào cho `sleep(chan, lk)`**. Nhiệm vụ của `sleep()` là thực hiện **nguyên tử dưới con mắt của `wakeup()`** hai hành động: **đánh dấu tiến trình đang `SLEEPING` trên `chan` VÀ nhả khóa `lk`**. Khi tỉnh dậy sau này, `sleep()` tự động **chiếm lại `lk`** trước khi trả về cho vòng `while`!

```c
void P(struct semaphore *s) {
  acquire(&s->lock);
  while (s->count == 0)
    sleep(s, &s->lock); // ĐÚNG TUYỆT ĐỐI: nguyên tử nhả &s->lock + chuyển sang SLEEPING!
  s->count -= 1;
  release(&s->lock);
}
```

### Hiện thực `sleep()` & `wakeup()` trong `kernel/proc.c`

```c
// kernel/proc.c:548 — Giao thức khóa chồng lấn triệt tiêu hoàn toàn Lost Wakeup
void sleep(void *chan, struct spinlock *lk) {
  struct proc *p = myproc();

  // Phải chiếm p->lock TRƯỚC khi nhả lk!
  // Nhờ vậy tại mọi thời điểm, luồng đang đi ngủ luôn giữ ÍT NHẤT một trong hai khóa (lk hoặc p->lock)
  acquire(&p->lock);  // (1) Chiếm khóa tiến trình (chú ý thứ tự toàn cục: lk -> p->lock!)
  release(lk);        // (2) Giờ mới an toàn nhả khóa điều kiện lk!

  // (3) Ghi kênh chờ, đổi trạng thái sang SLEEPING và nhường CPU qua sched()
  p->chan = chan;
  p->state = SLEEPING;
  sched();            // scheduler() sẽ nhả p->lock SAU khi p đã rời p->kstack!

  // (4) Đã được wakeup() đánh thức và scheduler() chọn chạy lại (đang giữ p->lock):
  p->chan = 0;

  // (5) Bắt buộc nhả p->lock TRƯỚC khi chiếm lại lk (để tôn trọng thứ tự khóa lk -> p->lock!)
  release(&p->lock);
  acquire(lk);
}

// kernel/proc.c:579 — Đánh thức mọi tiến trình đang ngủ trên kênh `chan`
void wakeup(void *chan) {
  struct proc *p;
  for (p = proc; p < &proc[NPROC]; p++) {
    if (p != myproc()) {
      acquire(&p->lock);
      if (p->state == SLEEPING && p->chan == chan) {
        p->state = RUNNABLE;
      }
      release(&p->lock);
    }
  }
}
```

:::concept Chứng minh Toán học Chống Lost Wakeup bằng Giao thức Khóa Chồng lấn (lk → p->lock)
Tại sao giao thức 2 dòng `acquire(&p->lock); release(lk);` trong `sleep()` kết hợp yêu cầu bên gọi `wakeup()` giữ `lk` lại **chứng minh tuyệt đối không bao giờ xảy ra Lost Wakeup**?

Hãy theo dõi hai khoảng thời gian giữ khóa của **Luồng Ngủ (Sleeper)** và **Luồng Đánh thức (Waker)**:
- **Sleeper**: Giữ liên tục ít nhất một trong hai khóa trong tập $\{lk,\; p\text{->lock}\}$ (cụ thể: giữ $lk$ từ trước lúc kiểm tra điều kiện → giữ **cả hai** $\{lk, p\text{->lock}\}$ tại điểm bàn giao → giữ $p\text{->lock}$ xuyên suốt lúc gán `p->state = SLEEPING` và `sched()`, cho tới tận khi `scheduler()` nhả `p->lock`).
- **Waker**: Phải chiếm được $lk$ để thay đổi điều kiện (vd. `s->count += 1`), và trong thân `wakeup()` (được gọi khi đang giữ $lk$ — hoặc ngay sau khi chiếm/nhả $lk$) phải chiếm được $p\text{->lock}$ để kiểm tra `p->state == SLEEPING && p->chan == chan`.

Vì $lk$ và $p\text{->lock}$ đều có tính loại trừ tương hỗ, chỉ có đúng **2 thứ tự toàn phần** khả dĩ giữa Waker và Sleeper:
1. **Trường hợp A — Waker chiếm `lk` TRƯỚC khi Sleeper chiếm `lk` kiểm tra điều kiện**: Khi Sleeper lấy được `lk` sau đó, nó chắc chắn nhìn thấy điều kiện đã đúng (`s->count > 0`) ngay trong vòng `while` và **không hề đi ngủ**.
2. **Trường hợp B — Sleeper chiếm `lk` TRƯỚC Waker**: Waker bị chặn tại `acquire(lk)` cho tới khi Sleeper đã chiếm thành công `p->lock` rồi mới nhả `lk`. Lúc Waker vượt qua `acquire(lk)`, cập nhật điều kiện và đi vào `wakeup()`, nó sẽ bị chặn tiếp tại `acquire(&p->lock)` cho tới khi Sleeper đã gán xong `p->chan = chan`, `p->state = SLEEPING` và `scheduler()` đã nhả `p->lock`! Khi Waker giành được `p->lock`, nó **chắc chắn 100% nhìn thấy `p->state == SLEEPING`** và đổi trạng thái sang `RUNNABLE`!

**Không tồn tại bất kỳ khe hở thời gian nào** để Waker lọt qua giữa lúc Sleeper kiểm tra điều kiện và lúc Sleeper chính thức `SLEEPING`! *(Ghi chú phụ ở chân trang 78 nguyên tác: về mặt lý thuyết, chỉ cần `wakeup()` chạy **sau** khi Waker chiếm `lk` — tức gọi `wakeup()` ngay sau `release(lk)` — vẫn không mất wakeup, vì Sleeper phải đã chiếm `p->lock` trước khi nhả `lk`, nên mọi `acquire(&p->lock)` sau đó trong `wakeup()` vẫn nhìn thấy `SLEEPING`! Tuy nhiên gọi `wakeup()` khi đang giữ `lk` dễ suy luận và nhất quán hơn).*

**Tại sao `sleep()` LUÔN phải đặt trong vòng `while`, không bao giờ dùng `if`?**
Vì `wakeup(chan)` đánh thức **tất cả** tiến trình đang ngủ trên cùng kênh `chan` (và thậm chí hai phân hệ khác nhau có thể vô tình dùng chung một số `chan`), một tiến trình khác tỉnh dậy trước có thể ăn hết dữ liệu trong pipe trước khi tiến trình thứ hai kịp giành lại `lk`. Đối với tiến trình thứ hai, cú đánh thức đó là **đánh thức giả (spurious wakeup)** — vòng lặp `while` buộc nó kiểm tra lại điều kiện và ngủ tiếp an toàn!
:::

---

## 7.6. Ứng dụng Điển hình: Giải phẫu Đường ống (Pipes) — `pipewrite` & `piperead`

Đường ống (`kernel/pipe.c`) là minh họa sống động nhất về cách `sleep`/`wakeup` và spinlock điều phối nhà sản xuất (`pipewrite`) và người tiêu dùng (`piperead`) chạy song song trên hai CPU:

```c
// kernel/pipe.c — Cấu trúc ống dẫn 512 byte với bộ đếm đơn điệu
#define PIPESIZE 512
struct pipe {
  struct spinlock lock;
  char data[PIPESIZE];
  uint nread;     // Tổng số byte đã đọc (tăng đơn điệu, KHÔNG đặt lại về 0)
  uint nwrite;    // Tổng số byte đã ghi (tăng đơn điệu, KHÔNG đặt lại về 0)
  int readopen;   // Đầu đọc vẫn đang mở?
  int writeopen;  // Đầu ghi vẫn đang mở?
};
```

Tương tự hàng đợi UART ở Chương 5, việc giữ cho `nread` và `nwrite` tăng liên tục (và đánh chỉ số mảng bằng `data[nread % PIPESIZE]` / `data[nwrite % PIPESIZE]`) cho phép phân biệt rành mạch mà không lãng phí byte nào:
- **Pipe rỗng**: `pi->nread == pi->nwrite`.
- **Pipe đầy**: `pi->nwrite == pi->nread + PIPESIZE`.

Kịch bản đồng bộ hóa hai chiều giữa `pipewrite()` và `piperead()`:
1. **`pipewrite()`** (`kernel/pipe.c:77`) chiếm `pi->lock` và ghi từng byte từ bộ nhớ người dùng vào `pi->data[pi->nwrite++ % PIPESIZE]`.
   - Nếu đang ghi dở mà bộ đệm bị đầy (`pi->nwrite == pi->nread + PIPESIZE`): trước khi đi ngủ, `pipewrite` **gọi `wakeup(&pi->nread)`** để đánh thức các tiến trình đọc đang chờ dữ liệu, rồi mới gọi **`sleep(&pi->nwrite, &pi->lock)`** (tự động nhả `pi->lock` và nhường CPU).
   - Trước khi ngủ, vòng `while` cũng kiểm tra `pi->readopen == 0 || killed(pr)` — nếu mọi đầu đọc đã đóng hoặc tiến trình bị `kill`, nó nhả khóa và trả về `-1` ngay để tránh treo vĩnh viễn!
   - Sau khi ghi xong toàn bộ `n` byte (hoặc khi thoát vòng), `pipewrite()` gọi `wakeup(&pi->nread)` rồi nhả `pi->lock`.
2. **`piperead()`** (`kernel/pipe.c:106`) chiếm `pi->lock`:
   - Nếu pipe đang rỗng và vẫn còn đầu ghi mở (`pi->nread == pi->nwrite && pi->writeopen`), kiểm tra `killed(pr)` rồi gọi **`sleep(&pi->nread, &pi->lock)`**.
   - Khi có dữ liệu, nó sao chép tối đa `min(n, pi->nwrite - pi->nread)` byte ra bộ nhớ người dùng, tăng `pi->nread`, rồi gọi **`wakeup(&pi->nwrite)`** để đánh thức các tiến trình ghi đang ngủ chờ chỗ trống, cuối cùng nhả `pi->lock`.

**Điểm tinh tế về hai kênh chờ tách biệt**: Dùng `&pi->nread` cho các tiến trình đọc ngủ và `&pi->nwrite` cho các tiến trình ghi ngủ đảm bảo rằng khi một tiến trình ghi đẩy dữ liệu vào, nó chỉ đánh thức các tiến trình *đọc*, không đánh thức nhầm các tiến trình *ghi* khác đang chờ chỗ trống!

---

## 7.7. Vòng đời Kết thúc Tiến trình: `wait()`, `exit()`, `kill()` & 9 Bất biến của `p->lock`

Tương tác giữa `exit()` của tiến trình con, `wait()` của tiến trình cha và `kill()` từ bên thứ ba là phần chứa logic đồng thời tinh tế nhất toàn bộ hệ thống tiến trình của xv6.

### Bài toán Dọn dẹp Tiến trình & Trạng thái `ZOMBIE`

Khi một tiến trình con kết thúc (`exit()`), hai vấn đề lớn nảy sinh:
1. **Không thể tự hủy ngăn xếp của chính mình**: Luồng nhân của con đang thực thi *ngay trên* `p->kstack` của nó; nó không thể gọi `kfree(p->kstack)` hay xóa `struct proc` của chính mình khi đang cần chính ngăn xếp đó để nhảy sang `scheduler()`!
2. **Bảo toàn mã thoát cho cha đến sau**: Tiến trình cha có thể đang ngủ trong `wait()`, nhưng cũng có thể đang bận việc khác và chỉ gọi `wait()` rất lâu sau khi con đã chết.

Do đó, `exit()` (`kernel/proc.c:347`) chuyển con sang trạng thái **`ZOMBIE`**: đóng mọi tệp đang mở, thả thư mục hiện hành `cwd`, chuyển toàn bộ con cái của nó (nếu có) sang cho tiến trình **`init`** (PID 1 — luôn chạy vòng lặp vô tận gọi `wait()` để không sinh ra zombie mồ côi) qua hàm **`reparent(p)`**, lưu mã thoát vào `p->xstate`, đánh thức cha, gán `p->state = ZOMBIE` và gọi `sched()` nhường CPU vĩnh viễn. Chỉ khi tiến trình cha gọi `wait()` tìm thấy con ở trạng thái `ZOMBIE`, cha mới sao chép `xstate`, gọi `freeproc()` giải phóng bảng trang/bộ nhớ người dùng/slot `proc[]` (đổi sang `UNUSED`) và trả về PID của con.

### Vai trò Sống còn của `wait_lock` & Thứ tự Khóa `wait_lock → p->lock`

Để chống *lost wakeup* giữa `wait()` và `exit()`, đồng thời tránh race khi **cha và con cùng lúc gọi `exit()`** (trong lúc cha đang chạy `reparent()` chuyển con sang `init`!), xv6 dùng một khóa toàn cục duy nhất là **`wait_lock`**:

```c
// Thứ tự khóa bất biến chống deadlock cho cả wait() và exit():
//       wait_lock  ──────▶  p->lock
```

Hãy quan sát cách **`exit()`** phối hợp `wait_lock` và `p->lock` cực kỳ khéo léo (`kernel/proc.c:366-385`):
1. `exit()` chiếm `wait_lock` **trước**.
2. Gọi `reparent(p)` (an toàn sửa `child->parent = initproc` vì đang giữ `wait_lock`).
3. Gọi **`wakeup(p->parent)`** để đánh thức cha (hoặc `init` nếu cha vừa chết).
4. Chiếm **`p->lock`**, lưu `p->xstate = status`, đặt **`p->state = ZOMBIE`**.
5. Nhả **`wait_lock`**, rồi gọi **`sched()`** (vẫn đang giữ `p->lock`!).

> **Câu hỏi kinh điển: Tại sao `exit()` dám gọi `wakeup(p->parent)` TRƯỚC cả khi đặt `p->state = ZOMBIE`?**
> Thoạt nhìn tưởng như cha tỉnh dậy ngay lập tức trên CPU 2, quét bảng tiến trình và thấy con *chưa phải* `ZOMBIE` nên ngủ lại mất! Nhưng hãy nhìn kỹ các khóa: ngay lúc `wakeup(p->parent)` chạy, `exit()` **vẫn đang giữ chặt `wait_lock`**, nên cha trên CPU 2 (trong `sleep()` cần chiếm lại `wait_lock` trước khi thoát!) bị chặn hoàn toàn. Sau khi `exit()` đã gán xong `p->state = ZOMBIE` và chiếm xong `p->lock` thì mới nhả `wait_lock`. Lúc này cha vượt qua được `wait_lock`, quét tới tiến trình con và cố gọi `acquire(&child->lock)` — nhưng `exit()` vẫn giữ `child->lock` xuyên qua `sched()` cho tới khi `scheduler()` trên CPU 1 đã chuyển hẳn sang ngăn xếp scheduler và nhả `child->lock`! Vì vậy, cha **chỉ bao giờ nhìn thấy con SAU khi con đã là `ZOMBIE` VÀ đã hoàn toàn ngừng sử dụng ngăn xếp của mình**!

**Tại sao `wait_lock` là khóa toàn cục thay vì khóa nằm trong tiến trình cha (`parent->lock`)?** Bởi vì khi một tiến trình con chuẩn bị khóa cha mình, cha nó có thể vừa gọi `exit()` và `reparent()` đổi `p->parent` sang `init`! Trước khi chiếm được `wait_lock`, tiến trình con thậm chí không biết chắc ai mới là cha hiện tại của mình.

### Cơ chế `kill()` Trì hoãn & Phân loại Vòng lặp `sleep()`

Hàm **`kill(int pid)`** (`kernel/proc.c:598`) tuyệt đối **không tiêu diệt trực tiếp nạn nhân ngay lập tức**: nạn nhân có thể đang chạy trên CPU khác ở giữa một thao tác cập nhật cấu trúc dữ liệu nhân hoặc đang giữ nhiều khóa hệ thống tệp! Hủy ngang nạn nhân sẽ để lại khóa bị treo vĩnh viễn và đĩa cứng hỏng hóc.

Thay vào đó, `kill()` làm công việc cực kỳ tối giản:
1. Quét `proc[]`, chiếm `p->lock`, nếu `p->pid == pid` thì đặt **`p->killed = 1`**.
2. Nếu `p->state == SLEEPING`, đổi ngay **`p->state = RUNNABLE`** để kéo nạn nhân ra khỏi giấc ngủ.
3. Nạn nhân khi tiếp tục thực thi tới ranh giới ra/vào nhân (`usertrap()`) sẽ tự kiểm tra `if (killed(p)) exit(-1);` và tự kết thúc sạch sẽ sau khi đã nhả hết khóa!

Tuy nhiên, khi `kill()` đánh thức cưỡng bức một tiến trình đang `SLEEPING`, điều kiện nó đang chờ *chưa hề đúng*. Xv6 chia các vòng lặp `while` bọc `sleep()` thành hai nhóm:
- **Nhóm kiểm tra `killed(p)` và bỏ dở an toàn**: Ví dụ `piperead()`, `pipewrite()`, `consoleread()`, `wait()` — các tác vụ có thể chờ vô hạn mà không làm hỏng bất biến nhân nếu thoát sớm. Chúng kiểm tra `killed(p)` trong vòng `while`, nhả khóa và trả lỗi `-1` về `usertrap()` để `exit(-1)`.
- **Nhóm KHÔNG kiểm tra `killed(p)`**: Ví dụ trình điều khiển ổ đĩa **`virtio_disk_rw()`** (`kernel/virtio_disk.c:285`). Một thao tác ghi đĩa có thể chỉ là một phần trong chuỗi ghi nhiều khối của giao dịch hệ thống tệp; nếu bỏ dở giữa chừng khi bị `kill`, dữ liệu đĩa hoặc trạng thái bộ đệm sẽ bị sai lệch! Do đó tiến trình bị `kill` lúc đang đợi đĩa sẽ hoàn tất nốt lời gọi hệ thống hiện tại rồi mới chết sạch sẽ tại `usertrap()`.

### Toàn bộ 9 Nhiệm vụ Bảo vệ của `p->lock` (Khóa Phức tạp Nhất trong xv6)

Ở bề nổi, `p->lock` bảo vệ 5 trường dữ liệu của `struct proc` (`p->state`, `p->chan`, `p->killed`, `p->xstate`, `p->pid`). Ở tầng thuật toán, nguyên tác liệt kê trọn vẹn **9 bất biến cao cấp** mà `p->lock` gánh vác:

1. Kết hợp với `p->state`, ngăn tranh chấp khi nhiều CPU cùng gọi `allocproc()` tìm slot `UNUSED` trong bảng `proc[]`.
2. Che giấu tiến trình khỏi tầm mắt của `scheduler()` và các tiến trình khác khi nó đang trong giai đoạn khởi tạo nửa vời hoặc đang bị hủy.
3. Ngăn `wait()` của cha thu dọn một tiến trình con đã gán `p->state = ZOMBIE` nhưng chưa kịp gọi `swtch()` rời khỏi ngăn xếp.
4. Ngăn bộ lập lịch của CPU khác chọn chạy một tiến trình vừa gán `p->state = RUNNABLE` trong `yield()` nhưng chưa kịp hoàn tất `swtch()`.
5. Bảo đảm chỉ duy nhất **một CPU** chọn chạy một tiến trình `RUNNABLE` tại cùng thời điểm.
6. Nhờ tắt ngắt cục bộ (`push_off`), ngăn ngắt bộ định thời làm tiến trình `yield()` ngay giữa lúc đang thực thi `swtch()`.
7. Kết hợp với khóa điều kiện `lk`, ngăn `wakeup()` bỏ sót tiến trình đang gọi `sleep()` nhưng chưa hoàn tất nhường CPU.
8. Ngăn nạn nhân của `kill()` kịp thoát và bị tái cấp phát cho PID mới ở khoảng trống giữa lúc `kill()` kiểm tra `p->pid` và gán `p->killed = 1`.
9. Làm cho thao tác kiểm tra `p->state == SLEEPING` và gán `p->state = RUNNABLE` trong `kill()` diễn ra hoàn toàn nguyên tử.

---

## 7.8. Thế giới Thực: Chính sách Lập lịch, Priority Inversion, Thundering Herd & Bài tập

Phần *Real World* của Chương 7 mở rộng tầm nhìn từ bộ lập lịch xoay vòng đơn giản của xv6 ra những bài toán hóc búa nhất của hệ điều hành sản xuất:

- **Lập lịch Theo Độ ưu tiên (Priority Scheduling), Đảo ngược Ưu tiên & Đoàn tàu (Convoys)**:
  - Xv6 dùng thuật toán **Round-Robin** (duyệt tuần tự `proc[0..NPROC-1]`), đơn giản nhưng không phân biệt được tác vụ tương tác nhạy độ trễ với tác vụ chạy nền. Các hệ điều hành thực tế dùng độ ưu tiên (*priority*), cân bằng giữa công bằng (*fairness*), thông lượng (*throughput*) và độ trễ đáp ứng (*responsiveness*).
  - Tuy nhiên, lập lịch ưu tiên sinh ra hai hiện tượng bệnh lý nổi tiếng:
    1. **Đảo ngược ưu tiên (Priority Inversion)**: Tiến trình ưu tiên thấp $L$ giữ khóa $M$; tiến trình ưu tiên cao $H$ đòi khóa $M$ phải ngủ chờ; trong lúc đó một tiến trình ưu tiên trung bình $M_{\text{mid}}$ chiếm CPU chạy liên tục, khiến $L$ không chạy được để nhả khóa, làm $H$ bị chặn vô thời hạn! (Sự cố kinh điển từng làm treo tàu tự hành *Mars Pathfinder* năm 1997; khắc phục bằng **Kế thừa ưu tiên — Priority Inheritance**).
    2. **Hiệu ứng đoàn tàu (Lock Convoy)**: Một chuỗi dài các tiến trình ưu tiên cao xếp hàng chờ một tiến trình ưu tiên thấp đang giữ khóa dùng chung; ngay cả khi khóa nhả ra, đoàn tàu vẫn tiếp tục tự tái tạo và kéo tụt thông lượng hệ thống.
- **Khắc phục Quét Tuyến tính & Thundering Herd trong `sleep`/`wakeup`**:
  - Quét toàn bộ mảng `proc[NPROC]` trong `wakeup()` tốn $O(N)$ và cực chậm khi có hàng chục nghìn tiến trình. Các nhân thực tế thay kênh số vô hướng `chan` bằng một **hàng đợi chờ tường minh có khóa nội bộ**: **Wait Queue** trong Linux, **Rendezvous Point** trong Plan 9 (dùng hàm callback kiểm tra điều kiện lần cuối dưới khóa lập lịch), hay **Condition Variable (`wait`/`signal`/`broadcast`)** trong Pthreads.
  - Ngoài ra, `wakeup()` đánh thức **toàn bộ** tiến trình chờ trên kênh gây hiện tượng **Bầy súc vật hoảng loạn (Thundering Herd)** — hàng trăm tiến trình cùng tỉnh dậy tranh giành một mẩu dữ liệu duy nhất rồi 99 tiến trình lại lủi thủi đi ngủ lại. Biến điều kiện khắc phục bằng cách tách riêng **`signal`** (đánh thức đúng 1 tiến trình) và **`broadcast`** (đánh thức tất cả); còn **Semaphore** (có biến đếm tường minh) tự nhiên triệt tiêu cả *lost wakeup*, *spurious wakeup* lẫn *thundering herd*.
- **Tín hiệu Unix (`EINTR`) & Lỗi Tranh chấp `kill()`–`sleep()` còn tồn đọng trong xv6**:
  - Hệ điều hành Unix thật hỗ trợ **Signals** (như `SIGINT`, `SIGTERM`): khi tín hiệu đánh thức tiến trình đang ngủ sâu trong nhân, lời gọi hệ thống phải tháo gỡ sạch sẽ mọi tài nguyên trên ngăn xếp (khó khăn trong C vì không có cơ chế *exception*) và trả về `-1` với `errno = EINTR`.
  - Xv6 thực chất **vẫn tồn tại một lỗi race nhỏ giữa `kill()` và `sleep()`**: nếu `kill()` đặt `p->killed = 1` và gọi `wakeup()` đúng ngay *sau* khi vòng `while` của nạn nhân kiểm tra `if (killed(p))` nhưng *trước* khi nạn nhân gọi `sleep()`, nạn nhân sẽ không nhận ra mình đã bị `kill` và vẫn đi ngủ chờ sự kiện (có thể treo mãi nếu người dùng không bao giờ gõ phím console!). Bài tập 2 cuối chương yêu cầu người đọc tự vá lỗ hổng tinh tế này (bằng cách kiểm tra `p->killed` *sau* khi đã chiếm `p->lock` bên trong `sleep()` hoặc trả trạng thái lỗi từ `sleep()`).

---

:::modern2026 Tiến hóa Bộ lập lịch & Đồng bộ năm 2026: Linux EEVDF thay CFS, `sched_ext` (eBPF), Work-Stealing & Futex2 | status=evolved
Từ vòng lặp Round-Robin $O(N)$ với bảng `proc[]` toàn cục và `sleep`/`wakeup` của xv6, bộ lập lịch và cơ chế chặn luồng trong hệ điều hành hiện đại năm 2026 đã tiến hóa qua bốn cột mốc kiến trúc lớn:

1. **Linux `EEVDF` (Earliest Eligible Virtual Deadline First) Chính thức Thay thế `CFS`**:
   - Suốt 16 năm (2007–2023), nhân Linux dùng bộ lập lịch **CFS (Completely Fair Scheduler)** dựa trên cây đỏ-đen (*Red-Black Tree*) theo dõi thời gian chạy ảo `vruntime`. Tuy công bằng theo trọng số, CFS thiếu khái niệm rõ ràng về **yêu cầu độ trễ**, phải vá chằng chịt bằng các tham số cảm tính (*heuristics* như `sleeper fairness` hay `WAKEUP_PREEMPTION`).
   - Từ **Linux 6.6 trở đi (chuẩn mặc định suốt năm 2024–2026)**, **EEVDF** (dựa trên công trình kinh điển của Stoica & Abdel-Wahab năm 1995, do Peter Zijlstra triển khai) chính thức thay thế CFS:
     - Mỗi tiến trình có một **độ trễ nợ (*lag*)** và chỉ được coi là **đủ điều kiện (*eligible*)** nếu chưa chạy vượt phần công bằng của mình (`lag >= 0`).
     - Mỗi tác vụ có một kích thước lát cắt yêu cầu $r_i$ (tác vụ tương tác/âm thanh/UI xin lát cắt nhỏ, tác vụ batch xin lát cắt lớn), sinh ra **Hạn chót ảo (Virtual Deadline)**: $vd_i = ve_i + r_i / w_i$.
     - Tại mọi thời điểm, EEVDF chọn chạy **tác vụ đủ điều kiện có Virtual Deadline sớm nhất** (lưu trong cây đỏ-đen tăng cường). Nhờ đó EEVDF vừa duy trì công bằng toán học chặt chẽ, vừa tự động ưu tiên các tác vụ nhạy độ trễ mà không cần mẹo vặt thủ công!

2. **`sched_ext` (SCX) — Kỷ nguyên Bộ lập lịch Nhân Cắm nóng bằng eBPF (Linux 6.12+)**:
   - Đột phá kiến trúc táo bạo nhất của lập lịch hệ điều hành giai đoạn 2024–2026 là **`sched_ext`** — khung lập lịch mở rộng được hợp nhất chính thức vào nhánh chính **Linux 6.12**.
   - `sched_ext` cho phép kỹ sư viết toàn bộ thuật toán lập lịch CPU (như `scx_lavd` tối ưu chơi game/Steam Deck của Valve, `scx_rusty` đa miền LLC của Meta, `scx_bpfland` tối ưu độ trễ tương tác) bằng **Rust hoặc C biên dịch sang bytecode eBPF**, nạp nóng vào nhân đang chạy trong vài mili giây mà không cần biên dịch lại hay khởi động lại nhân! Bộ kiểm chứng **eBPF Verifier** và đồng hồ giám sát (*watchdog*) bảo đảm nếu bộ lập lịch tùy chỉnh có lỗi làm bỏ đói tác vụ, nhân tự động hạ cấp an toàn về lại EEVDF mà không bao giờ treo máy.

3. **Hàng đợi Riêng từng Lõi (Per-CPU Runqueues) & Cân bằng Tải Work-Stealing**:
   - Trái ngược với bảng `proc[]` toàn cục gây tranh chấp khóa ở xv6, mọi bộ lập lịch hiện đại (Linux SMP per-CPU `rq`, bộ lập lịch user-space của **Go runtime**, **Rust Tokio**, **Rayon**) đều duy trì **hàng đợi sẵn sàng cục bộ trên từng lõi CPU** để luồng trên lõi nào tự lấy việc trên lõi đó với $0$ tranh chấp khóa.
   - Khi một lõi cạn việc, nó áp dụng thuật toán **Đánh cắp công việc (Work-Stealing)** kết hợp nhận thức cấu trúc liên kết phần cứng (**NUMA / L3 Cache Domain / Big.LITTLE P-core vs E-core / Energy-Aware Scheduling**), kéo các tác vụ từ đuôi hàng đợi của lõi quá tải trong cùng cụm L3 Cache trước khi vượt qua liên kết NUMA đắt đỏ.

4. **Futex & Futex2 (`futex_waitv`) — Khóa & Biến Điều kiện Lai User/Kernel**:
   - Trong thế giới user-space đa luồng (Pthreads, C++ `std::mutex`, Rust `parking_lot`, Go runtime), gọi vào nhân (`sleep`/`wakeup`) cho mỗi lần chiếm khóa sẽ quá đắt (~vài trăm nano giây cho mỗi syscall).
   - Linux giải quyết bằng **`futex` (Fast Userspace Mutex)** và thế hệ mới **`futex2`** (Linux 5.16–6.x hỗ trợ đa kích thước 8/16/32/64-bit, nhận thức NUMA và chờ đa khóa nguyên tử `futex_waitv` tối ưu mạnh cho game/Proton/Wine): trên **đường nhanh không tranh chấp (uncontended fast path)**, luồng chỉ thực hiện đúng **1 lệnh nguyên tử CAS ở user space** (không gọi syscall nào!). Chỉ khi thực sự có xung đột, luồng mới gọi syscall `futex(FUTEX_WAIT)` xuống nhân — nơi nhân kiểm tra lại nguyên tử biến user-space ngay dưới khóa hàng đợi băm *wait queue* để triệt tiêu bài toán **Lost Wakeup** y hệt triết lý `sleep(chan, lk)` của xv6!
:::

---

## 7.9. Tóm tắt & Phân tích Bài tập Chương 7

### Bản đồ Đường đi Chuyển Ngữ cảnh & Đồng bộ Chương 7

| Thành phần | Tệp nguồn xv6 | Cơ chế trọng tâm | Bất biến sống còn |
| :--- | :--- | :--- | :--- |
| **`swtch(old, new)`** | `kernel/swtch.S` | Lưu/nạp 14 thanh ghi callee-saved (`ra`, `sp`, `s0–s11`) rồi `ret` | Không đụng `satp`; caller-saved do GCC tự lưu trên stack |
| **`sched()` ↔ `scheduler()`** | `kernel/proc.c` | Cặp coroutine chuyển qua ngăn xếp scheduler riêng mỗi CPU | Giữ duy nhất `p->lock` (`noff == 1`) xuyên qua `swtch()` |
| **`mycpu()` / `myproc()`** | `kernel/proc.c` | Thanh ghi `tp` chứa `hartid` lưu/phục hồi qua `trampoline.S` | `mycpu()` phải tắt ngắt; `myproc()` tự bọc `push_off`/`pop_off` |
| **`sleep(chan, lk)` / `wakeup()`** | `kernel/proc.c` | `acquire(&p->lock)` trước `release(lk)`; vòng `while` chống spurious | Triệt tiêu tuyệt đối *Lost Wakeup*; thứ tự khóa `lk → p->lock` |
| **`wait()` / `exit()` / `kill()`** | `kernel/proc.c` | Trạng thái `ZOMBIE`, `reparent()` cho `init`, `wait_lock` toàn cục | Thứ tự khóa `wait_lock → p->lock`; `kill()` trì hoãn an toàn |

### Phân tích Hướng dẫn Bài tập Chương 7 (Nguyên tác)

1. **Cài đặt Semaphore không dùng `sleep`/`wakeup` (dùng spinlock + hàng đợi tiến trình chờ riêng)**:
   - *Phân tích*: Thay vì quét toàn bảng `proc[]`, mỗi `struct semaphore` chứa `count`, `struct spinlock lock` và một danh sách liên kết các tiến trình đang chờ (hoặc mảng hàng đợi vòng `struct proc *waiters[NPROC]`). Trong `P()`, nếu `count == 0`, đưa `myproc()` vào hàng đợi, chiếm `p->lock`, nhả `s->lock`, gán `p->state = SLEEPING` và gọi `sched()`. Trong `V()`, nếu hàng đợi có tiến trình chờ, chỉ đánh thức **đúng 1 tiến trình đầu hàng đợi** — loại bỏ hoàn toàn quét $O(N)$ lẫn *thundering herd*!
2. **Vá lỗi tranh chấp (race) giữa `kill()` và `sleep()`**:
   - *Phân tích*: Bên trong `sleep(chan, lk)`, ngay *sau* khi đã chiếm `p->lock` (đồng bộ trực tiếp với `kill()` vốn cũng giữ `p->lock`!) nhưng *trước* khi đặt `p->state = SLEEPING`, kiểm tra `if (p->killed)` (khi được gọi từ chế độ có thể hủy ngang, ví dụ thêm biến thể `sleep_interruptible()`). Nếu `p->killed` đã bật, không ngủ mà nhả `p->lock`, chiếm lại `lk` và trả về mã lỗi `-1` để vòng lặp ngoài thoát ngay.
3. **Thiết kế cho phép mọi vòng `sleep` (kể cả `virtio_disk`) kiểm tra `p->killed`**:
   - *Phân tích*: Phải thiết kế giao thức *hủy yêu cầu DMA* hoặc đánh dấu giao dịch hệ thống tệp thất bại sạch sẽ (*rollback* mọi thay đổi trong bộ đệm trước `commit()` và nhả toàn bộ sleep-lock theo đúng thứ tự ngược lại) để không bỏ lại dữ liệu nửa vời trên đĩa hay làm rò rỉ bộ mô tả DMA VirtIO.
4. **Chuyển ngữ cảnh trực tiếp 1 chặng (Process A → Process B, bỏ qua luồng Scheduler trung gian)**:
   - *Phân tích*: Cực kỳ hóc búa! Luồng A đang chạy trên `kstack_A` phải tự tìm tiến trình B `RUNNABLE` và giữ đồng thời `pA->lock` và `pB->lock` (cần quy tắc thứ tự khóa, ví dụ khóa theo thứ tự chỉ số mảng/địa chỉ `pA < pB` để tránh AB–BA deadlock khi A chọn B còn B trên CPU khác chọn A!), xử lý trường hợp không có tiến trình nào khác sẵn sàng (cần *idle process* riêng cho mỗi CPU), và giải quyết trường hợp tiến trình `ZOMBIE` không thể tự giải phóng stack của mình.
5. **Bổ sung lệnh `WFI` (Wait For Interrupt) khi bộ lập lịch không tìm thấy tiến trình `RUNNABLE`**:
   - *Phân tích*: Khi quét hết `proc[]` không có tiến trình nào sẵn sàng, CPU bật ngắt và chạy `asm volatile("wfi")` (như xv6 Rev 4 đã tích hợp!). Lưu ý tinh tế về đa lõi: nếu một tiến trình vừa trở thành `RUNNABLE` nhờ một CPU khác gọi `wakeup()` (chứ không phải ngắt thiết bị trên lõi đang `WFI`), lõi đang `WFI` sẽ chỉ tỉnh dậy ở ngắt timer tiếp theo (~100 ms sau), trừ khi CPU gọi `wakeup()` gửi thêm một **Ngắt Liên Lõi (Software Interrupt / IPI)** để đánh thức tức thời lõi đang ngủ!
