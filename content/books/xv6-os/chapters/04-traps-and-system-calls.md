# Chương 4: Bẫy Phần cứng (Traps), Ngoại lệ & Luồng Lời gọi Hệ thống

Có ba loại sự kiện buộc CPU phải tạm gác luồng thực thi bình thường và cưỡng bức chuyển quyền điều khiển sang một đoạn mã đặc biệt để xử lý:

1. **Lời gọi hệ thống (System call)**: Khi chương trình người dùng chủ động thực thi lệnh **`ecall`** để yêu cầu nhân cung cấp dịch vụ.
2. **Ngoại lệ (Exception)**: Khi một lệnh máy (ở cả user space lẫn kernel space) thực hiện hành động bất hợp pháp hoặc không thể hoàn tất trực tiếp, chẳng hạn truy cập địa chỉ ảo không hợp lệ (page fault), lệnh đặc quyền trái phép, hay lỗi truy cập bộ nhớ.
3. **Ngắt thiết bị (Device interrupt)**: Khi phần cứng ngoại vi hoặc bộ định thời phát tín hiệu báo cần được nhân phục vụ — ví dụ bộ điều khiển đĩa VirtIO vừa hoàn tất yêu cầu đọc/ghi khối dữ liệu, UART vừa nhận phím bấm mới, hoặc bộ định thời vừa điểm nhịp lập lịch.

Cuốn sách sử dụng thuật ngữ chung là **bẫy (trap)** để gọi cả ba loại sự kiện trên. Trong đa số trường hợp, đoạn mã đang chạy tại thời điểm xảy ra bẫy cần được khôi phục chạy tiếp về sau mà **không hề hay biết có điều gì bất thường vừa diễn ra** — tức là bẫy phải **trong suốt (transparent)**. Tính trong suốt đặc biệt sống còn đối với ngắt thiết bị, vì đoạn mã bị ngắt hoàn toàn không thể dự đoán thời điểm ngắt xảy ra. Chuỗi vận hành chuẩn của một trap gồm 5 bước: (1) chuyển quyền điều khiển vào nhân; (2) nhân lưu tập thanh ghi và trạng thái để có thể phục hồi; (3) nhân chạy trình xử lý thích hợp (lời gọi hệ thống hoặc trình điều khiển thiết bị); (4) nhân khôi phục trạng thái đã lưu và thoát bẫy; (5) mã gốc tiếp tục chạy ngay từ chỗ bị gián đoạn.

xv6 xử lý **toàn bộ 100% trap trong nhân** (không chuyển giao trực tiếp ngoại lệ lên user space như cơ chế signal POSIX): điều này tự nhiên với lời gọi hệ thống, bắt buộc với ngắt thiết bị (vì yêu cầu cô lập phần cứng và chia sẻ thiết bị giữa nhiều tiến trình), và gọn gàng với ngoại lệ (xv6 mặc định tiêu diệt ngay tiến trình người dùng gây ra ngoại lệ).

Quá trình xử lý trap trong xv6 chia làm **bốn giai đoạn (four stages)**:
1. **Hành động phần cứng** do CPU RISC-V tự động thực hiện nguyên tử.
2. **Mã hợp ngữ chuyển tiếp (vector)** dọn đường để chạy mã C nhân.
3. **Hàm điều phối C (handler)** xác định nguyên nhân trap và định tuyến xử lý.
4. **Thủ tục dịch vụ** (cài đặt lời gọi hệ thống hoặc trình điều khiển thiết bị).

Mặc dù ba loại trap có nhiều điểm chung, thực tế cài đặt rất thuận tiện khi tách thành **hai đường dẫn riêng biệt**: **bẫy phát sinh từ không gian người dùng (traps from user space)** và **bẫy phát sinh ngay khi đang chạy trong nhân (traps from kernel space)**.

---

## 4.1. Cơ chế Bẫy Phần cứng RISC-V (RISC-V Trap Machinery)

Mỗi lõi CPU RISC-V sở hữu một bộ **thanh ghi điều khiển và trạng thái (Control and Status Registers — CSRs)** riêng biệt dành cho chế độ Supervisor (khai báo và bao bọc trong `kernel/riscv.h`). Nhân ghi vào các CSR này để dặn CPU cách phản ứng khi có bẫy, và đọc từ chúng để chẩn đoán bẫy vừa xảy ra. Các CSR này **tuyệt đối không thể đọc hoặc ghi từ User mode**.

### Năm (và Sáu) Thanh ghi CSR Cốt lõi cho Bẫy S-mode

| Thanh ghi CSR | Chức năng chi tiết trong chu trình Trap S-mode |
| :--- | :--- |
| **`stvec`** *(Supervisor Trap Vector)* | Nhân ghi địa chỉ hàm xử lý bẫy đầu tiên vào đây (`uservec` khi chạy user, `kernelvec` khi chạy kernel). Khi trap xảy ra, phần cứng nhảy `pc` thẳng tới `stvec`. |
| **`sepc`** *(Supervisor Exception PC)* | Khi trap xảy ra, phần cứng tự động chép `pc` hiện tại vào `sepc` (vì `pc` sắp bị ghi đè bởi `stvec`). Lệnh thoát bẫy **`sret`** sẽ chép ngược `sepc` về `pc`. Nhân có thể sửa `sepc` (ví dụ cộng `4` sau `ecall`) để chọn chính xác lệnh tiếp theo sau khi trả về. |
| **`scause`** *(Supervisor Cause)* | Phần cứng ghi mã nguyên nhân gây trap: **bit cao nhất (bit 63) = `1`** biểu thị ngắt bất đồng bộ (interrupt), **`0`** biểu thị ngoại lệ đồng bộ (exception). Ví dụ: `scause == 8` là `ecall` từ U-mode; `12/13/15` là lỗi trang Instruction/Load/Store. |
| **`sscratch`** *(Supervisor Scratch)* | Thanh ghi nháp 64-bit dành riêng cho S-mode. `uservec` dùng `sscratch` để giải bài toán "không còn thanh ghi đa dụng nào trống" khi cần lưu 32 thanh ghi người dùng mà không ghi đè chúng! |
| **`sstatus`** *(Supervisor Status)* | Chứa các bit trạng thái trọng yếu: **`SIE`** (bit 1 — cho phép/chặn ngắt thiết bị ở S-mode), **`SPIE`** (bit 5 — lưu bản sao `SIE` trước trap để `sret` khôi phục), và **`SPP`** (bit 8 — ghi nhận chế độ trước khi trap: `0` = User mode, `1` = Supervisor mode, đồng thời quyết định chế độ mà `sret` sẽ hạ/quay về). |
| **`stval`** *(Supervisor Trap Value)* | Lưu thông tin bổ sung đặc thù theo ngoại lệ — đặc biệt khi xảy ra **Page Fault**, phần cứng ghi chính xác **địa chỉ ảo gây lỗi** vào `stval`. |

Vì mỗi lõi trên chip đa lõi có một bộ CSR riêng, nhiều lõi CPU có thể xử lý đồng thời nhiều bẫy độc lập nhau.

### Tám bước Phần cứng Nguyên tử khi CPU RISC-V kích hoạt Trap

Bất cứ khi nào một sự kiện trap kích hoạt, phần cứng CPU RISC-V thực hiện nguyên tử **đúng 8 bước** sau cho mọi loại trap:

1. Nếu trap là **ngắt thiết bị** nhưng bit `sstatus.SIE == 0` (ngắt đang tắt), **bỏ qua** (tạm hoãn ngắt cho đến khi nhân bật lại `SIE`, không làm các bước 2–8). *(Lưu ý: ngắt khi đang chạy ở User mode luôn được chấp nhận bất kể giá trị `sstatus.SIE`!).*
2. **Tắt ngắt thiết bị**: Xóa bit `sstatus.SIE = 0` (và sao lưu giá trị cũ sang `SPIE`) để tránh bẫy mới cắt ngang lúc mã hợp ngữ đầu trap chưa ổn định trạng thái.
3. **Lưu đếm chương trình**: Chép `pc` hiện tại vào `sepc`.
4. **Lưu chế độ đặc quyền hiện hành**: Ghi chế độ hiện tại (U-mode = `0` hay S-mode = `1`) vào bit `sstatus.SPP`.
5. **Ghi nguyên nhân bẫy**: Nạp mã sự kiện vào `scause` (và địa chỉ lỗi vào `stval` nếu có).
6. **Nâng đặc quyền**: Chuyển chế độ CPU sang **Supervisor mode**.
7. **Nhảy vào vector bẫy**: Chép nội dung `stvec` vào `pc`.
8. **Tiếp tục thực thi** ngay tại địa chỉ `pc` mới.

### Những gì Phần cứng CỐ TÌNH KHÔNG LÀM — và Bài học An ninh của `stvec`

Hãy đặc biệt chú ý ba việc cực kỳ quan trọng mà CPU RISC-V **KHÔNG tự động thực hiện** khi xảy ra trap:
- **Không đổi bảng trang**: Thanh ghi `satp` vẫn giữ nguyên bảng trang của tiến trình người dùng!
- **Không đổi ngăn xếp**: Thanh ghi `sp` vẫn trỏ tới ngăn xếp người dùng (vốn có thể đã hỏng hoặc độc hại)!
- **Không lưu bất kỳ thanh ghi đa dụng nào** trong số 32 thanh ghi (`x1..x31`), ngoại trừ `pc`!

Mọi công việc trên được giao trọn cho **phần mềm nhân**. Lý do các kiến trúc sư RISC-V cố tình giữ hành động phần cứng tối giản là để mang lại **sự linh hoạt và tốc độ tối đa cho phần mềm** — ví dụ những hệ điều hành áp dụng bảng trang hợp nhất không cần đổi `satp` khi vào bẫy, nhờ đó giảm đáng kể chi phí trap.

Ngược lại, liệu ta có thể bỏ bớt bước nào trong 8 bước trên để trap nhanh hơn nữa không? Tuyệt đối cẩn trọng! Hãy lấy **Bước 7 (`pc <- stvec`)** làm ví dụ: nếu CPU nâng lên Supervisor mode (Bước 6) mà không ép nhảy `pc` sang địa chỉ `stvec` do nhân kiểm soát, thì chương trình người dùng sẽ tiếp tục chạy **chính mã lệnh của kẻ tấn công nhưng với đặc quyền Supervisor mode** — nó chỉ cần thực thi một lệnh `csrw satp, ...` là chiếm trọn toàn bộ RAM vật lý và phá sập hoàn toàn ranh giới cô lập!

---

## 4.2. Giải phẫu Đường dẫn Bẫy từ Không gian Người dùng (Traps from User Space)

Bẫy từ user space phát sinh khi chương trình người dùng gọi `ecall`, gây ngoại lệ (như page fault, illegal instruction), hoặc bị ngắt thiết bị/đồng hồ cắt ngang. Toàn bộ vòng tròn khép kín đi-vào và đi-ra của bẫy người dùng gồm **4 chặng nối tiếp nhau**:

```text
  [User Space: ecall / exception / interrupt]  (U-mode, satp = user_pagetable)
                       │
                       ▼  (8 bước phần cứng: S-mode, pc = TRAMPOLINE + uservec, satp VẪN LÀ user!)
  Chặng 1: uservec (kernel/trampoline.S:22)
    • csrw sscratch, a0        (cất a0 tạm vào sscratch -> giải phóng thanh ghi a0!)
    • li a0, TRAPFRAME         (nạp địa chỉ ảo cố định của trang trapframe trong user PT)
    • Lưu 31 thanh ghi user vào offset 40..280 của TRAPFRAME; đọc lại a0 gốc từ sscratch lưu vào trapframe->a0
    • Nạp trạng thái nhân từ trapframe: sp = kernel_sp, tp = kernel_hartid, t0 = kernel_trap, t1 = kernel_satp
    • sfence.vma; csrw satp, t1; sfence.vma  (ĐỔI SANG BẢNG TRANG NHÂN — vẫn chạy mượt nhờ TRAMPOLINE!)
    • jr t0                    (nhảy vào hàm C usertrap() trên kernel stack!)
                       │
                       ▼  (S-mode, satp = kernel_pagetable, sp = p->kstack)
  Chặng 2: usertrap() (kernel/trap.c:37)
    • Đặt stvec = kernelvec    (mọi trap từ lúc này là trap trong nhân)
    • Lưu p->trapframe->epc = r_sepc()  (tránh bị ghi đè nếu yield() đổi tiến trình!)
    • Phân loại scause:
        - scause == 8 (syscall): p->trapframe->epc += 4; intr_on(); syscall();
        - devintr() != 0       : xử lý ngắt UART / VirtIO / Timer
        - ngoại lệ khác        : in lỗi & setkilled(p)
    • Nếu p bị killed -> exit(-1); nếu timer interrupt (which_dev == 2) -> yield()
    • Gọi usertrapret()
                       │
                       ▼
  Chặng 3: usertrapret() (kernel/trap.c:90)
    • intr_off()               (tắt ngắt trong suốt quá trình chuẩn bị chuyển sang uservec!)
    • Đặt stvec = TRAMPOLINE + (uservec - trampoline)
    • Ghi cập nhật các trường kernel_* vào p->trapframe (kernel_satp, kernel_sp, kernel_trap, kernel_hartid)
    • Cấu hình sstatus: SPP = 0 (U-mode), SPIE = 1 (sret sẽ tự động bật lại ngắt!)
    • Ghi sepc = p->trapframe->epc
    • Tính satp = MAKE_SATP(p->pagetable) và nhảy tới hàm TRAMPOLINE + (userret - trampoline)
                       │
                       ▼  (S-mode, vẫn chạy trong TRAMPOLINE)
  Chặng 4: userret (kernel/trampoline.S:101)
    • sfence.vma; csrw satp, a0; sfence.vma  (ĐỔI VỀ BẢNG TRANG USER — vẫn chạy mượt nhờ TRAMPOLINE!)
    • li a0, TRAPFRAME
    • Khôi phục toàn bộ 31 thanh ghi user từ TRAPFRAME, cuối cùng khôi phục a0
    • Thực thi sret            (Hạ về U-mode theo SPP=0, bật ngắt theo SPIE=1, pc <- sepc!)
                       │
                       ▼
  [User Space: Chạy tiếp lệnh ngay sau ecall hoặc lệnh bị ngắt!]
```

### Tại sao bắt buộc phải có Trang Cầu nối `TRAMPOLINE` và Trang `TRAPFRAME`?

Thiết kế trap của xv6 bị chi phối bởi một ràng buộc sắt thép: **phần cứng RISC-V KHÔNG đổi `satp` khi vào trap**. Điều đó kéo theo hai hệ quả bắt buộc:
1. Ngay lệnh đầu tiên của `uservec` (tại địa chỉ trong `stvec`) phải thực thi bằng **bảng trang người dùng** ⇒ `uservec` bắt buộc phải có ánh xạ hợp lệ trong **mọi bảng trang người dùng** (không đặt `PTE_U` để user không đọc/chạy được ở U-mode, nhưng S-mode chạy được!).
2. Giữa chừng, `uservec` thực thi lệnh `csrw satp, t1` để đổi sang **bảng trang nhân**, rồi CPU ngay lập tức nạp lệnh kế tiếp tại `pc + 4` bằng bảng trang nhân ⇒ trang chứa `uservec` bắt buộc phải được ánh xạ ở **cùng một địa chỉ ảo giống hệt nhau (`TRAMPOLINE`)** trong cả bảng trang người dùng lẫn bảng trang nhân!

Nhờ ánh xạ kép ở cùng địa chỉ ảo `TRAMPOLINE` (tại đỉnh `MAXVA - PGSIZE`) trong cả hai thế giới, lệnh ngay sau `csrw satp` vẫn ánh xạ về đúng byte mã máy kế tiếp trên cùng một trang vật lý — quá trình chuyển bảng trang diễn ra êm ái không hề vấp ngã!

### Nghệ thuật giải bài toán "0 Thanh ghi trống" trong `uservec` (`kernel/trampoline.S`)

Khoảnh khắc CPU vừa nhảy vào `uservec`, **toàn bộ 32 thanh ghi đa dụng đều đang chứa dữ liệu sống của chương trình người dùng** — không được phép làm mất dù chỉ 1 bit! Thế nhưng để lưu các thanh ghi đó ra RAM bằng lệnh `sd reg, offset(base)`, ta lại cần ít nhất **một thanh ghi làm con trỏ `base`**! Đây là bài toán con gà và quả trứng kinh điển ở tầng hợp ngữ.

RISC-V trao cho nhân chiếc chìa khóa giải quyết: thanh ghi **`sscratch`**! Phiên bản xv6 Rev 4 xử lý cực kỳ gọn gàng như sau:
1. Lệnh đầu tiên của `uservec` là **`csrw sscratch, a0`** (hoặc `csrrw a0, sscratch, a0`): đẩy giá trị `a0` của người dùng cất tạm vào CSR `sscratch`. Ngay lập tức, `uservec` có **một thanh ghi tự do là `a0`**!
2. Nhân đã cấp phát riêng cho mỗi tiến trình một trang vật lý 4096 byte chứa cấu trúc `struct trapframe` (`kernel/proc.h:43`), và ánh xạ nó vào vị trí cố định **`TRAPFRAME`** (ngay dưới `TRAMPOLINE`) trong bảng trang người dùng của tiến trình đó (không đặt `PTE_U`). Đồng thời, `p->trapframe` lưu địa chỉ vật lý/ánh xạ trực tiếp của chính trang đó để mã C nhân truy cập trực tiếp sau khi đổi sang bảng trang nhân.
3. `uservec` nạp hằng số `TRAPFRAME` vào `a0` (`li a0, TRAPFRAME`) rồi thực hiện 31 lệnh `sd` liên tiếp cất toàn bộ thanh ghi `ra`, `sp`, `gp`, `tp`, `t0..t6`, `s0..s11`, `a1..a7` vào `TRAPFRAME`.
4. Sau khi `t0` đã được lưu an toàn, `uservec` đọc lại giá trị `a0` gốc của người dùng từ `sscratch` (`csrr t0, sscratch`) và lưu vào đúng khe `trapframe->a0` (`sd t0, 112(a0)`).
5. Tiếp theo, vẫn dùng `a0` trỏ tới `TRAPFRAME`, `uservec` đọc 4 thông số nhân đã được `usertrapret()` nạp sẵn từ trước:
   - `ld sp, 8(a0)` → khôi phục ngăn xếp nhân `p->trapframe->kernel_sp`.
   - `ld tp, 32(a0)` → khôi phục `hartid` của lõi CPU này (`p->trapframe->kernel_hartid`).
   - `ld t0, 16(a0)` → nạp địa chỉ hàm C `usertrap` (`p->trapframe->kernel_trap`).
   - `ld t1, 0(a0)` → nạp giá trị `kernel_satp`.
6. Thực thi bộ ba chuyển bảng trang: `sfence.vma zero, zero` → `csrw satp, t1` → `sfence.vma zero, zero`.
7. Thực thi **`jr t0`** nhảy thẳng vào hàm C **`usertrap()`** (lúc này đã có đủ bảng trang nhân, ngăn xếp nhân sạch sẽ, và `tp` đúng lõi CPU!).

### Phân tích chi tiết `usertrap()` và `usertrapret()` (`kernel/trap.c`)

Trong `usertrap()` (`kernel/trap.c:37`), từng dòng mã đều ẩn chứa một lý do sâu sắc về đồng thời và an toàn:

```c
// Trích lược cấu trúc lõi của usertrap() (kernel/trap.c)
void
usertrap(void)
{
  int which_dev = 0;

  // Kiểm tra chắc chắn bẫy thực sự xuất phát từ User mode (SPP == 0)
  if((r_sstatus() & SSTATUS_SPP) != 0)
    panic("usertrap: not from user mode");

  // Đổi ngay stvec sang kernelvec vì từ đây ta đang chạy trong nhân!
  w_stvec((uint64)kernelvec);

  struct proc *p = myproc();

  // Lưu ngay sepc vào trapframe riêng của tiến trình,
  // vì tiến trình này có thể gọi yield() nhường CPU cho tiến trình khác dùng sepc!
  p->trapframe->epc = r_sepc();

  if(r_scause() == 8){
    // Lời gọi hệ thống (ecall từ User mode)
    if(killed(p))
      exit(-1);

    // sepc trỏ đúng vào lệnh ecall (rộng 4 byte); cộng 4 để khi sret
    // chạy tiếp lệnh KẾ TIẾP (tránh vòng lặp gọi ecall vô hạn!).
    p->trapframe->epc += 4;

    // Đã đọc xong mọi CSR nhạy cảm (sepc, scause, sstatus) -> an toàn bật lại ngắt!
    intr_on();

    syscall();
  } else if((which_dev = devintr()) != 0){
    // Ngắt thiết bị hoặc đồng hồ đã được devintr() xử lý xong
  } else {
    // Ngoại lệ user (page fault, illegal instruction...) -> hủy tiến trình vi phạm
    printf("usertrap(): unexpected scause 0x%lx pid=%d\n", r_scause(), p->pid);
    printf("            sepc=0x%lx stval=0x%lx\n", r_sepc(), r_stval());
    setkilled(p);
  }

  if(killed(p))
    exit(-1);

  // Nếu là ngắt đồng hồ (which_dev == 2), nhường CPU cho bộ lập lịch
  if(which_dev == 2)
    yield();

  usertrapret();
}
```

Hãy đặc biệt lưu ý **ba chi tiết sống còn**:
1. **Tại sao phải lưu `p->trapframe->epc = r_sepc()` TRƯỚC khi bật ngắt hay xử lý?** Vì khi đang xử lý lời gọi hệ thống (chẳng hạn `read()` chờ đĩa) hoặc ngắt đồng hồ (`yield()`), lõi CPU này sẽ chuyển sang chạy một tiến trình B khác; tiến trình B quay về User space sẽ nạp lại `sepc` của nó, làm mất sạch giá trị `sepc` của tiến trình A nếu ta không cất nó vào `p->trapframe->epc`!
2. **Tại sao phải cộng `epc += 4` CHỈ cho `ecall` (`scause == 8`)?** Theo đặc tả RISC-V, với `ecall`, phần cứng lưu địa chỉ của **chính lệnh `ecall`** vào `sepc`. Vì lệnh `ecall` chuẩn rộng 4 byte, nếu không cộng 4 thì khi `sret` quay về user space, CPU sẽ chạy lại đúng lệnh `ecall` cũ và kẹt trong vòng lặp vô hạn! Ngược lại, với **ngắt thiết bị** hoặc **page fault có thể khôi phục (như COW)**, ta **không được cộng 4** vì lệnh đang bị gián đoạn cần được thực thi lại hoàn chỉnh.
3. **Trình tự trong `usertrapret()` (`kernel/trap.c:90`)**:
   - Đầu tiên gọi **`intr_off()`** tắt ngắt! Nếu để ngắt mở sau khi đã đổi `stvec` sang `uservec` mà CPU vẫn đang ở S-mode, một ngắt thiết bị ập tới sẽ chạy nhầm `uservec` trong ngữ cảnh bảng trang nhân và làm sập máy tức thì!
   - Ghi địa chỉ `uservec` (tính qua địa chỉ ảo trong `TRAMPOLINE`: `TRAMPOLINE + (uservec - trampoline)`) vào `stvec`.
   - Nạp lại 4 trường `kernel_satp`, `kernel_sp`, `kernel_trap`, `kernel_hartid` vào `p->trapframe` để sẵn sàng cho lần trap tiếp theo.
   - Sửa `sstatus`: xóa bit `SPP` về `0` (báo `sret` phải hạ xuống **User mode**) và bật bit **`SPIE = 1`** (báo `sret` phải **tự động bật lại ngắt** ngay khoảnh khắc bước ra User mode — vì ta không được phép bật `SIE` sớm khi vẫn đang ở S-mode!).
   - Ghi `p->trapframe->epc` vào `sepc`, rồi nhảy tới địa chỉ ảo của `userret` trên trang `TRAMPOLINE`, truyền `satp` bảng trang người dùng trong thanh ghi `a0`.
4. **Chặng cuối `userret` (`kernel/trampoline.S:101`)**: Đổi `satp` sang bảng trang người dùng (kèm `sfence.vma` trước/sau). Kể từ sau lệnh `csrw satp`, toàn bộ bảng trang nhân biến mất — dữ liệu duy nhất `userret` còn thấy được chỉ là thanh ghi và trang `TRAPFRAME`. Nó nạp `TRAPFRAME` vào `a0`, khôi phục 31 thanh ghi người dùng, cuối cùng `ld a0, 112(a0)` khôi phục nốt `a0` (lúc này chứa **giá trị trả về của lời gọi hệ thống!**), và thực thi **`sret`** hạ cánh hoàn hảo về không gian người dùng!

---

## 4.3. Điều phối Lời gọi Hệ thống (`syscall.c`) & Đọc Tham số An toàn

Quay lại ví dụ lời gọi hệ thống đầu tiên từ Chương 2 (`user/initcode.S`): chương trình người dùng đặt tham số thứ nhất vào `a0` (`"/init"`), tham số thứ hai vào `a1` (`argv`), và mã số lời gọi hệ thống vào **`a7`** (`SYS_exec = 7`), rồi thực thi `ecall`.

### Bảng Điều phối `syscalls[]` và Quy ước Trả về

Khi `usertrap()` gọi `syscall()` (`kernel/syscall.c:132`):

```c
void
syscall(void)
{
  int num;
  struct proc *p = myproc();

  // Đọc mã số lời gọi hệ thống từ bản sao thanh ghi a7 trong trapframe
  num = p->trapframe->a7;
  if(num > 0 && num < NELEM(syscalls) && syscalls[num]) {
    // Gọi hàm cài đặt (vd: sys_exec) và ghi kết quả trực tiếp vào trapframe->a0!
    p->trapframe->a0 = syscalls[num]();
  } else {
    printf("%d %s: unknown sys call %d\n", p->pid, p->name, num);
    p->trapframe->a0 = -1;
  }
}
```

Cơ chế này khớp khít tuyệt đối với **RISC-V C Calling Convention**: hàm wrapper người dùng (do `user/usys.pl` sinh ra) giữ nguyên các đối số trong `a0..a5`, nạp mã số vào `a7`, gọi `ecall`, và kỳ vọng nhận giá trị trả về trong `a0`. Khi `syscall()` ghi kết quả của `sys_exec()` vào `p->trapframe->a0`, đến bước `userret` nạp lại thanh ghi `a0` cho tiến trình người dùng, lệnh `ret` trong wrapper trả về đúng giá trị đó cho mã C người dùng! (Theo quy ước Unix, số âm `-1` báo lỗi, số `>= 0` báo thành công).

### Trích xuất Tham số & Vượt qua hai Thách thức của Con trỏ Người dùng

Vì mọi thanh ghi tham số người dùng (`a0..a5`) đã được `uservec` cất vào `p->trapframe`, các hàm `sys_*` không nhận tham số trực tiếp kiểu C mà dùng bộ hàm trợ giúp trong `kernel/syscall.c`:
- **`argraw(int n)`** (`kernel/syscall.c:34`): Trả về giá trị thô 64-bit của `p->trapframe->a0` .. `a5` tương ứng với $n = 0..5$.
- **`argint(int n, int *ip)`**: Trích tham số thứ $n$ kiểu số nguyên 32-bit.
- **`argaddr(int n, uint64 *ip)`**: Trích tham số thứ $n$ kiểu địa chỉ ảo 64-bit.
- **`argfd(int n, int *pfd, struct file **pf)`** (`kernel/sysfile.c`): Trích số hiệu `fd`, đồng thời kiểm tra `0 <= fd < NOFILE` và `p->ofile[fd] != 0` để tránh truy cập ngoài mảng!

Tuy nhiên, nhiều lời gọi hệ thống như `exec`, `open`, `read`, `write` truyền **con trỏ trỏ tới bộ nhớ người dùng** (chẳng hạn mảng chuỗi đối số hay bộ đệm `buf`). Việc nhân đọc/ghi qua các con trỏ này đối mặt với **hai thách thức lớn**:
1. **Thách thức Bảo mật**: Chương trình người dùng có thể bị lỗi hoặc độc hại, truyền vào con trỏ rác, con trỏ chưa ánh xạ, hoặc con trỏ cố tình trỏ vào vùng nhớ đặc quyền để lừa nhân đọc/ghi trái phép.
2. **Thách thức Kiến trúc Bảng trang Tách biệt**: Vì `satp` lúc này đang trỏ tới **`kernel_pagetable`** chứ không phải `p->pagetable`, nhân **không thể** dùng lệnh `ld`/`sd` thông thường lên địa chỉ ảo người dùng!

xv6 giải quyết đồng thời cả hai thách thức bằng bộ hàm chuyển dữ liệu an toàn giữa hai không gian: **`fetchstr`**, **`copyinstr`**, **`copyin`**, và **`copyout`** (`kernel/vm.c`). Hãy xem cách `fetchstr()` → `copyinstr()` (`kernel/vm.c:415`) hoạt động khi `sys_exec()` cần đọc chuỗi đường dẫn tệp từ địa chỉ ảo người dùng `srcva`:

1. `copyinstr(pagetable, dst, srcva, max)` lặp theo từng ranh giới trang:
2. Tại mỗi trang ảo `va0 = PGROUNDDOWN(srcva)`, nó gọi **`walkaddr(pagetable, va0)`** (`kernel/vm.c:109`).
3. `walkaddr()` thực hiện phép đi bộ bảng trang phần mềm qua `walk(pagetable, va0, 0)` và **kiểm tra nghiêm ngặt ba điều kiện an ninh**:
   - `va0 < MAXVA` (nằm trong biên địa chỉ hợp lệ).
   - `pte != 0 && (*pte & PTE_V) != 0` (trang đã được ánh xạ hợp lệ).
   - **`(*pte & PTE_U) != 0`** (trang **thực sự thuộc quyền truy cập của User mode**, chặn đứng mọi ý đồ đọc trộm `TRAMPOLINE`, `TRAPFRAME` hay trang bảo vệ!).
4. Nếu hợp lệ, `walkaddr()` trả về địa chỉ vật lý `pa0`. Nhờ **ánh xạ trực tiếp của bảng trang nhân**, `copyinstr()` dùng thẳng `pa0 + (srcva - va0)` như con trỏ địa chỉ ảo nhân để sao chép từng byte sang `dst` cho đến khi gặp ký tự kết thúc `'\0'` hoặc chạm giới hạn `max`!
5. Nếu `walkaddr()` trả về `0` (địa chỉ bất hợp lệ), `copyinstr()` lập tức dừng lại và trả về **`-1`** — lời gọi hệ thống báo lỗi sạch sẽ mà nhân không hề bị page fault hay `panic`! Hàm `copyout()` (sao chép từ nhân ra user) và `copyin()` (sao chép từ user vào nhân) vận hành theo đúng nguyên tắc kiểm duyệt an toàn này (riêng `copyout` còn phải kiểm tra thêm cờ `PTE_W` để không ghi đè trang chỉ-đọc `.text` của user!).

---

## 4.4. Bẫy phát sinh trong Không gian Nhân (`kernelvec.S` & `kerneltrap`)

Khi CPU đã tiến vào trong nhân (đang xử lý lời gọi hệ thống, chạy bộ lập lịch hay trình điều khiển), một ngắt thiết bị (như ngắt đồng hồ timer hoặc đĩa xong DMA) hoặc một ngoại lệ lỗi nhân hoàn toàn có thể xảy ra. Vì `usertrap()` đã chuyển `stvec` sang **`kernelvec`** (`kernel/kernelvec.S:12`), mọi bẫy lúc này đi theo đường dẫn nhân — đơn giản hơn nhiều so với đường dẫn user!

### Tại sao `kernelvec` đơn giản hơn `uservec` và Lưu Thanh ghi lên Kernel Stack?

Vì `kernelvec` chỉ bao giờ chạy khi CPU **đã đang ở Supervisor mode**, nó được thừa hưởng sẵn hai điều kiện mà `uservec` không có:
1. `satp` **đã là bảng trang nhân** (`kernel_pagetable`) ⇒ không cần trang `TRAMPOLINE` và không cần đổi `satp`!
2. Thanh ghi `sp` **đã trỏ tới một ngăn xếp nhân hợp lệ** (`p->kstack` hoặc ngăn xếp của bộ lập lịch) ⇒ không cần `sscratch` hay `TRAPFRAME`!

Do đó, `kernelvec` chỉ cần làm ba việc gọn gàng:
1. Hạ con trỏ ngăn xếp `addi sp, sp, -256` để mở khung lưu trữ ngay trên **ngăn xếp nhân của luồng đang bị ngắt**, rồi đẩy toàn bộ các thanh ghi caller-saved (hoặc đầy đủ thanh ghi cần bảo toàn) xuống ngăn xếp đó.
2. Gọi hàm C **`call kerneltrap`**.
3. Khi `kerneltrap()` trở về, khôi phục toàn bộ thanh ghi từ ngăn xếp, cộng trả `addi sp, sp, 256`, và thực thi **`sret`** để tiếp tục đoạn mã nhân bị ngắt.

> **Tại sao việc lưu thanh ghi lên NGĂN XẾP CỦA LUỒNG BỊ NGẮT lại mang tính sống còn?**
> Giả sử tiến trình A đang thực thi trong nhân thì gặp **ngắt đồng hồ (timer interrupt)**; `kerneltrap()` gọi `yield()` để chuyển ngữ cảnh sang tiến trình B! Khi đó, các thanh ghi đã lưu của A vẫn nằm **an toàn, bất biến trên `kstack` của riêng tiến trình A**, trong khi tiến trình B tự chạy và tự thoát trap trên `kstack` của B. Về sau, khi bộ lập lịch quay lại chạy A, `yield()` trong A trả về đúng điểm gọi bên trong `kerneltrap()` của A, `kerneltrap()` trả về `kernelvec`, và `kernelvec` rút đúng các thanh ghi của A từ `kstack` của A để `sret` tiếp tục!

### Xử lý trong `kerneltrap()` (`kernel/trap.c:135`) và Bảo toàn `sepc`/`sstatus` qua `yield()`

```c
// Trích lược cốt lõi của kerneltrap() (kernel/trap.c)
void
kerneltrap()
{
  int which_dev = 0;
  uint64 sepc = r_sepc();       // BẮT BUỘC lưu lại trên biến cục bộ (kstack)!
  uint64 sstatus = r_sstatus(); // BẮT BUỘC lưu lại trước khi có thể gọi yield()!
  uint64 scause = r_scause();

  if((sstatus & SSTATUS_SPP) == 0)
    panic("kerneltrap: not from supervisor mode");
  if(intr_get() != 0)
    panic("kerneltrap: interrupts enabled");

  if((which_dev = devintr()) == 0){
    // Không phải ngắt thiết bị -> NGOẠI LỆ TRONG NHÂN -> LỖI CHÍ MẠNG!
    printf("scause 0x%lx\n", scause);
    printf("sepc=0x%lx stval=0x%lx\n", r_sepc(), r_stval());
    panic("kerneltrap");
  }

  // Nếu là ngắt đồng hồ VÀ đang chạy luồng nhân của 1 tiến trình (không phải scheduler!)
  // thì nhường CPU để đảm bảo chia sẻ thời gian ngay cả khi syscall chạy lâu
  if(which_dev == 2 && myproc() != 0 && myproc()->state == RUNNING)
    yield();

  // yield() có thể đã chuyển sang tiến trình khác và làm xáo trộn sepc & sstatus!
  // Khôi phục lại từ biến cục bộ trước khi trả về kernelvec để chạy sret!
  w_sepc(sepc);
  w_sstatus(sstatus);
}
```

Hai điểm tinh tế tuyệt đẹp trong `kerneltrap()`:
1. **Lưu và khôi phục `sepc`, `sstatus` qua `yield()`**: Khi `kerneltrap()` gọi `yield()`, CPU có thể nhảy sang chạy một tiến trình khác (thậm chí thoát ra User mode rồi lại vào trap mới!), làm thay đổi hoàn toàn giá trị trong các thanh ghi phần cứng `sepc` và `sstatus` của lõi CPU. Nhờ `kerneltrap()` đã cất hai CSR này vào biến cục bộ nằm trên `kstack` ở đầu hàm rồi nạp lại (`w_sepc`, `w_sstatus`) ở cuối hàm, lệnh `sret` trong `kernelvec` luôn quay về đúng địa chỉ và đúng chế độ Supervisor của đoạn mã nhân bị ngắt ban đầu!
2. **Cửa sổ không ngắt (Interrupt-Disabled Window) khi chuyển `stvec`**: Quan sát khoảng thời gian cực ngắn từ khi CPU nhảy vào `uservec` cho tới lúc `usertrap()` hoàn thành dòng `w_stvec((uint64)kernelvec)`. Trong cửa sổ này, CPU **đã ở Supervisor mode** nhưng `stvec` **vẫn đang trỏ tới `uservec`**! Nếu một ngắt thiết bị nổ ra trong cửa sổ này, `uservec` sẽ bị gọi khi đang dùng bảng trang nhân — thảm họa tức thì! May mắn thay, **Bước 2 của phần cứng RISC-V luôn tự động xóa `sstatus.SIE = 0`** ngay khi nhận trap, và `usertrap()` chỉ gọi `intr_on()` **SAU KHI** đã gán `stvec = kernelvec` xong xuôi! Cơ chế khóa cửa sổ ngắt này bảo vệ tính toàn vẹn của ranh giới chuyển đổi.

---

## 4.5. Ngoại lệ Lỗi Trang (Page-Fault Exceptions) & Các Kỹ thuật Bộ nhớ Ảo Cao cấp

Cách xv6 phản ứng với ngoại lệ khá "nhàm chán": ngoại lệ ở user space → giết tiến trình; ngoại lệ ở kernel space → `panic` dừng máy. Tuy nhiên, trong các hệ điều hành thực tế, **sự kết hợp giữa bảng trang và ngoại lệ lỗi trang (page-fault exceptions)** chính là mảnh đất màu mỡ sinh ra hầu hết những tối ưu hóa bộ nhớ ảo xuất sắc nhất của khoa học máy tính!

### Ba loại Lỗi trang trên RISC-V

CPU RISC-V phát sinh ngoại lệ lỗi trang bất cứ khi nào một lệnh sử dụng địa chỉ ảo mà PTE tương ứng không tồn tại, có `PTE_V == 0`, hoặc vi phạm các bit quyền (`PTE_R`, `PTE_W`, `PTE_X`, `PTE_U`). Phần cứng phân biệt rạch ròi **ba loại page fault** thông qua giá trị ghi trong `scause`, đồng thời ghi **địa chỉ ảo gây lỗi** vào thanh ghi **`stval`**:

| Giá trị `scause` | Loại ngoại lệ Lỗi trang | Nguyên nhân phát sinh điển hình |
| :---: | :--- | :--- |
| **`12`** | **Instruction Page Fault** | Lỗi khi nạp lệnh máy tại `pc` (chưa ánh xạ, thiếu `PTE_X`, hoặc thiếu `PTE_U` ở U-mode). |
| **`13`** | **Load Page Fault** | Lỗi khi thực thi lệnh đọc bộ nhớ (`ld`, `lw`, `lb`...) vào trang không hợp lệ hoặc thiếu `PTE_R`/`PTE_U`. |
| **`15`** | **Store/AMO Page Fault** | Lỗi khi thực thi lệnh ghi (`sd`, `sw`...) hoặc nguyên tử vào trang không hợp lệ hoặc **thiếu `PTE_W`** (chìa khóa của COW!). |

### Năm kỹ thuật Bộ nhớ Ảo Đỉnh cao xây dựng trên Page Fault

#### 1. Sao chép khi Ghi — Copy-on-Write (COW) `fork()`

Trong xv6 gốc, `fork()` gọi `uvmcopy()` (`kernel/vm.c:313`) cấp phát mới và sao chép toàn bộ từng trang vật lý của cha sang con. Điều này cực kỳ tốn kém — đặc biệt trong kịch bản phổ biến nhất là shell gọi `fork()` rồi ngay lập tức gọi `exec()` (toàn bộ hàng trăm megabyte vừa kỳ công sao chép bị vứt bỏ ngay sau vài micro giây!).

Giải pháp **COW `fork()`** khai thác `Store Page Fault` (`scause == 15`) hoàn toàn **trong suốt với ứng dụng**:
1. **Lúc `fork()`**: Thay vì sao chép trang vật lý, nhân cho bảng trang của con **trỏ chung vào đúng các trang vật lý của cha**, nhưng **xóa cờ `PTE_W`** (chuyển sang chỉ-đọc — read-only) ở cả bảng trang cha lẫn con (đồng thời đánh dấu 1 bit trong trường `RSW` của PTE để nhân phân biệt trang COW với trang chỉ-đọc thật như `.text`), và tăng **bộ đếm tham chiếu (reference count)** của từng trang vật lý lên 1.
2. **Khi cả hai chỉ đọc**: Cha và con đọc chung dữ liệu từ cùng các trang RAM vật lý ở tốc độ tối đa không tốn thêm bộ nhớ nào.
3. **Khi một bên thực hiện lệnh ghi (`Store Page Fault`)**: Phần cứng nổ ngoại lệ `scause == 15` với địa chỉ ảo lỗi trong `stval`. Trình xử lý page fault của nhân kiểm tra thấy trang có đánh dấu COW:
   - Cấp phát một trang vật lý mới bằng `kalloc()`, chép nội dung 4096 byte từ trang cũ sang trang mới.
   - Giảm bộ đếm tham chiếu của trang cũ đi 1.
   - Cập nhật PTE của tiến trình gây lỗi trỏ sang trang mới với đầy đủ quyền **`PTE_W`** (và xả TLB).
   - Quay về User mode tại **đúng `sepc` cũ** (không cộng 4!) để CPU **chạy lại lệnh ghi vừa lỗi** — lần này quyền ghi đã hợp lệ nên lệnh chạy thông suốt!
4. **Tối ưu hóa sổ cái `refcount == 1`**: Nếu một tiến trình gây Store Page Fault trên trang COW nhưng bộ đếm tham chiếu của trang vật lý đó hiện chỉ còn **`1`** (tức bên kia đã thoát, gọi `exec()`, hoặc tự tách bản sao từ trước), nhân **không cần cấp phát hay sao chép gì cả** — chỉ cần bật lại cờ `PTE_W` trực tiếp trên trang hiện có!

#### 2. Cấp phát Lười — Lazy Allocation cho `sbrk()`

Nhiều ứng dụng xin trước vùng heap rất lớn (ví dụ gọi `sbrk(1 GiB)` tức $262{,}144$ trang 4 KiB) nhưng trên thực tế chỉ ghi vào một phần rất nhỏ vùng đó. Nếu cấp phát và xóa trắng toàn bộ 1 GiB ngay trong `sbrk()`, ứng dụng bị khựng lâu và lãng phí RAM nghiêm trọng.

**Lazy Allocation** chia `sbrk(n)` thành hai nửa trong suốt:
- **Pha 1 (Lúc gọi `sbrk(n)`)**: Nhân chỉ đơn giản cộng `p->sz += n` rồi trả về ngay lập tức trong $O(1)$ — **không gọi `kalloc()` và không cài bất kỳ PTE nào**!
- **Pha 2 (Khi ứng dụng chạm tới trang mới lần đầu)**: CPU nổ Load/Store Page Fault tại địa chỉ `va = r_stval()`. Nhân kiểm tra thấy `va < p->sz` (và cao hơn guard page ngăn xếp), lập tức `kalloc()` một trang vật lý, `memset(..., 0, PGSIZE)`, ánh xạ vào `p->pagetable` và cho chạy lại lệnh vừa lỗi.
- **Đánh đổi & Tối ưu**: Lazy allocation tiết kiệm toàn bộ RAM và CPU cho những trang không bao giờ dùng tới, đồng thời dàn trải chi phí cấp phát theo thời gian. Bù lại, nó tốn chi phí trap user ↔ kernel cho mỗi trang mới chạm lần đầu — hệ điều hành sản xuất khắc phục bằng cách **cấp phát theo lô (batching)** nhiều trang liền kề (ví dụ *fault-around* 8–16 trang hoặc cấp luôn 1 folio lớn) trong một lần page fault.

#### 3. Phân trang theo Yêu cầu — Demand Paging cho `exec()`

Trong xv6, `exec()` đọc 100% đoạn `.text` và `.data` của tệp thực thi từ ổ đĩa vào RAM trước khi cho chương trình chạy lệnh đầu tiên. Với ứng dụng lớn hàng trăm MB (trình duyệt web, IDE, compiler), độ trễ khởi động sẽ rất nặng nề, trong khi nhiều hàm (như nhánh xử lý lỗi hiếm gặp) thậm chí không bao giờ được gọi tới trong suốt phiên chạy.

Với **Demand Paging**, `exec()` chỉ ghi nhận ánh xạ metadata (VMA — Virtual Memory Area liên kết dải địa chỉ ảo với tệp ELF trên đĩa) và để mọi PTE là không hợp lệ (`PTE_V = 0`), rồi cho tiến trình chạy ngay lập tức! Mỗi khi tiến trình nhảy tới một trang mã hoặc đọc trang dữ liệu lần đầu tiên, page fault xảy ra → nhân cấp trang RAM, đọc đúng 1 trang (hoặc cụm vài trang đọc trước — *readahead*) từ tệp ELF trên đĩa, cập nhật PTE và phục hồi thực thi.

#### 4. Phân trang ra Đĩa — Paging to Disk (Swap), Đuổi trang (Eviction) & Tính cục bộ

Tổng dung lượng bộ nhớ mà các tiến trình yêu cầu thường vượt xa dung lượng RAM vật lý thực tế (đặc biệt trên máy chủ đám mây đa người thuê và điện thoại thông minh). Nhân khắc phục bằng cách chỉ giữ một tập con "nóng" các trang trong RAM và đẩy các trang "nguội" ra vùng phân trang trên đĩa (**paging area / swap**), đồng thời xóa `PTE_V = 0` (và cất vị trí khối đĩa vào các bit còn lại của PTE không hợp lệ!).
- Khi ứng dụng chạm lại trang đã bị đẩy ra đĩa → **Page Fault** → nhân thực hiện **page-in**: cấp trang RAM trống, đọc từ đĩa vào RAM, khôi phục PTE hợp lệ.
- Nếu RAM đã đầy kín (không còn trang trống), nhân bắt buộc phải **đuổi trang (eviction / page-out)**: chọn một trang nạn nhân đang nằm trong RAM (dựa vào bit phần cứng **`PTE_A` (Accessed)** và **`PTE_D` (Dirty)** để xấp xỉ thuật toán ít dùng gần nhất — LRU/Clock), nếu trang bị "bẩn" (`PTE_D == 1`) thì ghi nó xuống đĩa, vô hiệu hóa mọi PTE đang trỏ tới nó (kèm xả TLB trên mọi lõi CPU!), rồi mới tái sử dụng trang RAM vật lý đó.
- Vì thao tác đĩa chậm hơn RAM hàng nghìn đến hàng trăm nghìn lần, paging to disk chỉ hiệu quả khi phần mềm có **tính cục bộ tham chiếu tốt (good locality of reference)** — tức tổng **tập làm việc (working set)** của các tiến trình đang hoạt động lọt gọn trong RAM vật lý để hiện tượng đuổi trang xảy ra rất hiếm hoi (tránh thảm họa *thrashing*).

#### 5. Tự động Mở rộng Ngăn xếp & Tệp Ánh xạ Bộ nhớ (`mmap`)

Ngoài 4 kỹ thuật trên, page fault còn là động cơ cho:
- **Tự động nới rộng ngăn xếp (Stack Auto-Extension)**: Khi ngăn xếp chạm xuống trang chưa ánh xạ ngay dưới đáy stack (trong giới hạn `RLIMIT_STACK`), nhân bắt page fault và tự động cấp thêm trang ngăn xếp mới.
- **Tệp ánh xạ bộ nhớ (`mmap`)**: Cho phép ứng dụng gắn trực tiếp một tệp trên đĩa vào không gian địa chỉ ảo để đọc/ghi tệp bằng lệnh `ld`/`sd` thông thường như một mảng trong RAM; mọi thao tác nạp dữ liệu từ đĩa và đánh dấu trang cần ghi ngược xuống đĩa (`PTE_D`) đều diễn ra tự động thông qua page fault!

:::concept Cạm bẫy Tinh vi khi Cài đặt Lazy Allocation & COW: Lỗi `copyin()`/`copyout()` khi Địa chỉ User chưa có Trang Vật lý!
Một lỗi cực kỳ phổ biến khi sinh viên triển khai **Bài tập 4.2 (Lazy Allocation)** và **Bài tập 4.3 (COW `fork`)** trong xv6 là quên kiểm tra tương tác giữa **page fault** và **lời gọi hệ thống có truyền con trỏ user** (như `read(fd, buf, n)` hoặc `pipe`)!

Hãy xét kịch bản:
1. Chương trình người dùng gọi `char *p = sbrk(4096);` (nhân mới tăng `proc->sz` chứ **chưa cấp trang vật lý** cho `p`).
2. Ngay lập tức, thay vì tự ghi `*p = 0`, chương trình truyền thẳng `p` vào lời gọi hệ thống `read(fd, p, 100);`!
3. Bên trong nhân, `sys_read()` gọi `copyout(pagetable, p, ...)` → `walkaddr(pagetable, p)`.
4. Bởi vì lệnh ghi xảy ra **qua phép đi bộ bảng trang bằng phần mềm trong `copyout()` chứ KHÔNG phải lệnh `sd` từ User mode**, **phần cứng CPU hoàn toàn không phát sinh Page Fault nào cả!** Nếu `walkaddr()` chỉ thấy `PTE_V == 0` rồi trả lỗi `-1`, lệnh `read()` hợp pháp sẽ thất bại oan ức!
5. **Tương tự với COW `fork()`**: Nếu tiến trình con gọi `read(fd, buf, n)` vào một vùng nhớ đang ở trạng thái COW (`PTE_W == 0`), `copyout()` trong nhân sẽ ghi thẳng qua địa chỉ vật lý ánh xạ trực tiếp của nhân **đè bẹp lên trang dùng chung của tiến trình cha** (vi phạm nghiêm trọng tính cô lập COW!) trừ khi chính `copyout()` chủ động kiểm tra cờ COW và kích hoạt hàm tách bản sao (COW fault handler) trước khi ghi!

Đây là bài học sâu sắc về kiến trúc hệ điều hành: bất kỳ tối ưu hóa bộ nhớ ảo dựa trên phần cứng nào (Lazy/COW/Demand Paging) đều phải được **phản chiếu đồng bộ** ở cả hai con đường — đường phần cứng (trap handler) lẫn đường phần mềm nhân (`copyin`/`copyout`).
:::

:::concept Cơ chế Phản xạ Ngắt & An toàn Đa luồng trên Đường biên Trap: Tại sao `usertrapret()` bật `SPIE` thay vì `SIE`?
Một câu hỏi phỏng vấn OS Internals cực hay về RISC-V: *Khi chuẩn bị quay về User mode trong `usertrapret()`, nhân cần ngắt thiết bị được bật lại khi chương trình người dùng chạy; tại sao nhân KHÔNG gọi `intr_on()` (đặt `sstatus.SIE = 1`) mà phải tắt `SIE = 0` và đặt `sstatus.SPIE = 1`?*

Xét trình tự hai thao tác bắt buộc trong `usertrapret()`:
1. Đổi `stvec` từ `kernelvec` sang `uservec`.
2. Thực thi `userret` để đổi `satp` sang bảng trang người dùng rồi `sret` hạ xuống U-mode.

Nếu nhân bật `sstatus.SIE = 1` ở bất kỳ thời điểm nào trước lệnh `sret`, một ngắt thiết bị bất đồng bộ (UART, đĩa, đồng hồ) có thể ập xuống **ngay giữa `usertrapret()` hoặc giữa `userret`**. Lúc đó:
- CPU vẫn đang ở **Supervisor mode**, nhưng `stvec` đã trỏ sang **`uservec`**!
- `uservec` giả định đang đi vào từ U-mode với bảng trang user và thanh ghi user; nó sẽ lưu đè thanh ghi nhân vào `TRAPFRAME` (phá sạch trạng thái user vừa chuẩn bị), hoặc cố truy cập địa chỉ ảo `TRAPFRAME` khi `satp` vẫn đang là `kernel_pagetable` (nơi không ánh xạ `TRAPFRAME`!) → **vòng lặp page fault kép (double fault) làm treo cứng CPU!**

Kiến trúc RISC-V giải quyết gọn gàng bài toán nguyên tử này bằng bit **`SPIE` (Supervisor Previous Interrupt Enable)**:
- Trong toàn bộ `usertrapret()` và `userret`, `SIE` giữ chặt bằng `0` (bất khả xâm phạm trước mọi ngắt thiết bị).
- `usertrapret()` đặt sẵn `SPIE = 1` và `SPP = 0`.
- Lệnh **`sret`** ở dòng cuối cùng của `userret` thực hiện **đồng thời, nguyên tử trong đúng một chu kỳ chuyển trạng thái**: (1) hạ chế độ sang User mode (`SPP = 0`), (2) nhảy `pc` về `sepc`, và (3) chép `SPIE → SIE` bật lại ngắt! Nhờ đó, **không tồn tại dù chỉ một chu kỳ xung nhịp hở sườn** giữa lúc đổi `stvec` và lúc hạ cánh về User mode!
:::

---

## 4.6. Đối chiếu Thế giới Thực (Real World) & Tiến hóa Chi phí Syscall năm 2026

Cuối Chương 4, sách xv6 nhìn lại toàn cảnh thiết kế trap:
- Trang `trampoline` và `trapframe` thoạt nhìn khá phức tạp, nhưng đó là hệ quả trực tiếp của triết lý **phần cứng tối giản** của RISC-V kết hợp với lựa chọn **tách biệt bảng trang nhân và người dùng** của xv6.
- Nếu ánh xạ sẵn toàn bộ nhân vào mọi bảng trang người dùng (không đặt `PTE_U`), nhân có thể loại bỏ hoàn toàn trang `trampoline`, không cần đổi `satp` khi vào trap, và cho phép mã nhân giải tham chiếu trực tiếp con trỏ người dùng (nhiều hệ điều hành truyền thống từng làm vậy để tối đa hóa tốc độ). xv6 cố ý tránh thiết kế đó để loại bỏ lớp lỗi an ninh do dùng nhầm con trỏ người dùng trong nhân và tránh sự phức tạp khi quản lý chồng lấn địa chỉ ảo nhân/người dùng.
- Các hệ điều hành sản xuất không chỉ cài đầy đủ COW `fork`, lazy allocation, demand paging, paging to disk, và tận dụng 100% RAM dư làm bộ nhớ đệm tệp (page cache), mà còn trao quyền kiểm soát tinh vi không gian địa chỉ cho ứng dụng thông qua hệ sinh thái lời gọi hệ thống phong phú: **`mmap`/`munmap`** (ánh xạ tệp & bộ nhớ ẩn danh), **`sigaction`** (bắt tín hiệu `SIGSEGV` tự xử lý lỗi trang ở user space), **`mlock`** (ghim trang vào RAM cấm đẩy ra swap, thiết yếu cho mật mã học và hệ thống thời gian thực), và **`madvise`** (gợi ý hành vi truy cập như `MADV_SEQUENTIAL`, `MADV_WILLNEED`, `MADV_DONTNEED`, `MADV_HUGEPAGE` để nhân tối ưu đọc trước và thu hồi trang).

:::modern2026 vDSO, Khắc phục Lỗ hổng Vi kiến trúc (Spectre/Retbleed) tại Ranh giới Syscall và `io_uring` năm 2026 | status=evolved
Đường dẫn `ecall` → `trampoline` → `usertrap` → `syscall` → `sret` trong Chương 4 xv6 mô tả chính xác khung xương của lời gọi hệ thống hiện đại, nhưng chi phí thực tế của một lần vượt ranh giới User ↔ Kernel trên CPU siêu vô hướng hiện đại năm 2026 đã biến đổi sâu sắc dưới tác động của hai lực đối nghịch: **gánh nặng phòng thủ bảo mật vi kiến trúc** và **các kỹ thuật vượt ranh giới không tốn trap**:

1. **Tăng vọt chi phí Ranh giới Syscall vì các lớp phòng thủ Kênh kề (Spectre, Retbleed, GDS, RFDS)**:
   - Một lệnh `ecall` (RISC-V) / `syscall` (x86-64) / `svc` (ARM64) trên phần cứng thuần vốn chỉ mất khoảng 100–150 chu kỳ CPU (~30–50 ns).
   - Tuy nhiên, chuỗi lỗ hổng thực thi suy đoán kéo dài từ 2018 đến 2024–2026 (**Spectre v1/v2**, **Meltdown**, **MDS**, **Retbleed**, **Inception**, **BHI — Branch History Injection**) đã biến **ranh giới chuyển đổi User → Kernel** trở thành chiến tuyến bảo mật đắt đỏ nhất trong toàn bộ nhân!
   - Tại cửa vào/ra lời gọi hệ thống trên nhân Linux hiện đại, đường dẫn entry assembly phải chèn thêm hàng loạt rào chắn vi kiến trúc tùy thế hệ CPU: **IBRS/eIBRS** hoặc **Retpoline** (chặn đầu độc bộ dự đoán nhánh gián tiếp BTB), **BHB clearing** (xóa lịch sử nhánh chống BHI), **RSB stuffing** (nhồi ngăn xếp trả về chống Retbleed), **VERW buffer clearing** (xả bộ đệm vi kiến trúc CPU trước khi về user space), và **KPTI đổi bảng trang** trên các chip ảnh hưởng Meltdown.
   - Hệ quả: một lời gọi hệ thống tối giản (như `getpid()`) trên nhiều máy chủ đám mây bật đủ phòng thủ năm 2026 có thể tốn từ **300 đến hơn 1.000 chu kỳ CPU** (gấp 3–8 lần thời kỳ trước 2018), đồng thời còn làm ô nhiễm L1 cache và bộ dự đoán nhánh của ứng dụng.

2. **Loại bỏ hoàn toàn Trap cho Syscall chỉ-đọc tần suất cao → vDSO (Virtual Dynamic Shared Object)**:
   - Hàng triệu ứng dụng (cơ sở dữ liệu, hệ thống giao dịch tài chính, bộ đo độ trễ, logger) gọi `clock_gettime()`, `gettimeofday()`, `getcpu()` và trên Linux 6.11+ cả **`getrandom()`** hàng triệu lần mỗi giây. Nếu mỗi lần đọc đồng hồ đều phải chịu `ecall` + phòng thủ Spectre, hiệu năng hệ thống sụp đổ.
   - Giải pháp chuẩn trên Linux (cả x86-64, ARM64 lẫn **RISC-V**) là **vDSO**: nhân ánh xạ một trang mã thư viện chia sẻ chỉ-đọc (`PTE_R | PTE_X | PTE_U`) cùng một trang dữ liệu chỉ-đọc (`vvar` chứa thông số hiệu chuẩn đồng hồ được nhân cập nhật định kỳ) thẳng vào **không gian địa chỉ ảo của mọi tiến trình** (tương tự ý tưởng ánh xạ `TRAMPOLINE`, nhưng có bật `PTE_U` để user chạy trực tiếp!).
   - Khi ứng dụng gọi `clock_gettime()`, thư viện `libc` nhảy thẳng vào hàm vDSO chạy 100% ở **User mode**: nó đọc trực tiếp thanh ghi bộ đếm thời gian phần cứng (lệnh `rdtime` trên RISC-V hoặc `rdtsc` trên x86-64) và tính kết quả chỉ trong **~15–25 nanô giây** với **0 trap, 0 chuyển chế độ đặc quyền, 0 đổi bảng trang**!

3. **Khấu hao chi phí Chuyển ngữ cảnh bằng Gộp lô Bất đồng bộ → `io_uring` & User-Space Bypass**:
   - Với các lời gọi I/O bắt buộc phải đụng phần cứng nhân (đọc/ghi đĩa NVMe, mạng TCP/UDP, mở tệp), vDSO không dùng được. Thay vào đó, **`io_uring`** (Linux 5.1 → hoàn thiện mạnh mẽ năm 2026 với zero-copy network send/recv, multishot accept/recv và hỗ trợ passthrough lệnh NVMe trực tiếp) giải quyết tận gốc chi phí trap bằng cách **tách rời hành động phát yêu cầu khỏi lời gọi hệ thống**:
     - Ứng dụng ghi hàng chục/hàng trăm tác vụ I/O vào vòng bộ nhớ dùng chung **Submission Queue (SQ)** ở User mode, rồi chỉ thực hiện **một** lời gọi hệ thống duy nhất để báo nhân (khấu hao chi phí trap xuống $1/N$), hoặc chạy ở chế độ **`IORING_SETUP_SQPOLL`** để luồng nhân trên lõi chuyên trách tự quét SQ — đạt **zero-syscall I/O** với thông lượng hàng triệu IOPS trên mỗi lõi CPU!
   - Song song đó, với hạ tầng siêu thấp độ trễ (tài chính cao tần, mạng 400GbE), các mô hình **Kernel Bypass** như **DPDK** và **SPDK** ánh xạ thẳng thanh ghi MMIO của card mạng/ổ NVMe vào user space thông qua IOMMU (VFIO) — bỏ qua hoàn toàn nhân trên đường dữ liệu nóng (data path), chỉ giữ lại nhân cho mặt phẳng điều khiển (control path).
:::

---

## 4.7. Bài tập Thực hành Chương 4 (Hướng dẫn Thiết kế)

Sáu bài tập cuối Chương 4 là những bài thực hành xuất sắc nhất của khóa học MIT 6.1810 (trước đây là 6.S081), kiểm chứng khả năng làm chủ trọn vẹn Chương 3 và Chương 4:

1. **Ánh xạ User vào Kernel Page Table để `copyin` dùng `memcpy`**: Ánh xạ vùng nhớ user của tiến trình đang chạy vào vùng địa chỉ thấp `< PLIC` (`0x0C000000`) của một bảng trang nhân riêng theo tiến trình; khi đó `copyin`/`copyinstr` chỉ cần kiểm tra địa chỉ `< p->sz` rồi gọi thẳng `memcpy` dựa vào phần cứng MMU dịch địa chỉ (lưu ý giới hạn kích thước tiến trình tối đa phải nhỏ hơn `PLIC`, và phải cập nhật đồng bộ mỗi khi `fork`, `exec`, `sbrk` thay đổi bảng trang user!).
2. **Triển khai Lazy Memory Allocation**: Sửa `sys_sbrk()` chỉ tăng `p->sz` (trường hợp $n < 0$ vẫn giải phóng thật bằng `uvmdealloc`); bổ sung nhánh bắt `scause == 13 || scause == 15` trong `usertrap()` kiểm tra `va = r_stval()` nằm trong `[guard_page + PGSIZE, p->sz)` để `kalloc` + `memset(0)` + `mappages`; đừng quên xử lý trường hợp trang chưa cấp phát trong `uvmunmap()`, `uvmcopy()`, và `walkaddr()`/`copyin()`/`copyout()`!
3. **Triển khai Copy-on-Write (COW) `fork`**: Duy trì mảng đếm tham chiếu `refcnt[PHYSTOP / PGSIZE]` bảo vệ bởi spinlock trong `kalloc.c` (khởi tạo `1` trong `kalloc()`, chỉ thực sự giải phóng trang trong `kfree()` khi `--refcnt == 0`); tận dụng bit 8 trong `RSW` của PTE làm cờ `PTE_COW`; sửa `uvmcopy()` xóa `PTE_W`, bật `PTE_COW`, chia sẻ PPN và tăng `refcnt`; xử lý `scause == 15` trên trang có `PTE_COW` trong `usertrap()` **và cả trong `copyout()`**!
4. **Loại bỏ ánh xạ `TRAPFRAME` khỏi bảng trang User?**: Câu hỏi tư duy sâu — liệu `uservec` có thể lưu 32 thanh ghi thẳng lên `kstack` hay `struct proc` mà không cần ánh xạ `TRAPFRAME` vào user page table không? *Gợi ý*: Muốn chạm vào `kstack` hay `struct proc`, `uservec` phải đổi `satp` sang `kernel_pagetable` trước; nhưng để đổi `satp` cần ít nhất 1 thanh ghi chứa giá trị `kernel_satp` và 1 thanh ghi chứa `kstack` — trong khi `sscratch` chỉ giữ được **duy nhất 1 giá trị 64-bit**! (Ta vẫn làm được nếu lưu con trỏ `struct proc` vào `sscratch`, đổi sang dùng `sscratch` để lấy `kernel_satp`, nhưng sẽ phải hy sinh thanh ghi hoặc cấu trúc per-CPU tĩnh vì không còn thanh ghi trống thứ hai trước khi đổi `satp`).
5. **Loại bỏ ánh xạ `TRAMPOLINE`?**: Chỉ có thể loại bỏ hoàn toàn trang `TRAMPOLINE` nếu toàn bộ mã nhân (ít nhất là phần văn bản chứa `uservec`/`userret`) được ánh xạ sẵn ở cùng địa chỉ ảo trong mọi bảng trang người dùng (không bật `PTE_U`) — tức quay về mô hình bảng trang hợp nhất như phân tích ở Mục 4.6 (và đổi lại đánh mất ưu thế tách biệt kiểu KPTI).
6. **Triển khai `mmap` / `munmap`**: Thêm bảng mảng vùng ánh xạ `struct vma vmas[16]` vào `struct proc` (lưu `addr`, `len`, `prot`, `flags`, `file`, `offset`); lời gọi `mmap()` chỉ tìm dải địa chỉ ảo trống (ví dụ dưới `TRAPFRAME`) và ghi VMA mà chưa đọc đĩa; bắt page fault trong `usertrap()` để nạp lười từng trang từ `vma->file` bằng `readi()`; trong `munmap()` và `exit()`, ghi ngược các trang bẩn (`PTE_D` hoặc trang `MAP_SHARED`) xuống tệp trước khi hủy ánh xạ và giảm `fileclose()`.
