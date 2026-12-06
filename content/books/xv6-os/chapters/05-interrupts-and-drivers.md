# Chương 5: Ngắt Phần cứng (PLIC), UART & Trình điều khiển Thiết bị

Chương này giải phẫu trọn vẹn Chương 5 của nguyên tác *xv6: a simple, Unix-like teaching operating system (RISC-V Rev 4)* về **Ngắt phần cứng (Interrupts)** và **Trình điều khiển thiết bị (Device Drivers)**. Nếu các chương trước thiết lập ranh giới cách ly giữa tiến trình người dùng và nhân qua bảng trang Sv39 cùng cơ chế bẫy (`trap`), thì chương này mở cánh cửa giao tiếp giữa nhân hệ điều hành với thế giới vật lý bên ngoài — nơi các thiết bị phần cứng vận hành **đồng thời (concurrently)** và **bất đồng bộ (asynchronously)** với CPU.

Trọng tâm của chương xoay quanh bốn trụ cột: cơ chế **Memory-Mapped I/O (MMIO)** để phần mềm đọc/ghi thanh ghi phần cứng thay vì RAM, bộ điều khiển ngắt ngoài **PLIC** trên RISC-V, kiến trúc **hai nửa (Top-Half / Bottom-Half)** cùng hàng đợi vòng **producer–consumer** của trình điều khiển bàn điều khiển **Console/UART 16550A**, và **ngắt bộ định thời (Timer Interrupts)** bằng phần mở rộng **RISC-V Sstc (`stimecmp`)** giúp nhân đo đạc thời gian và cưỡng chế chuyển ngữ cảnh đa nhiệm.

---

## 5.1. Bản chất của Trình điều khiển Thiết bị & Mô hình Top-Half / Bottom-Half

Một **trình điều khiển thiết bị (driver)** là đoạn mã nằm trong nhân hệ điều hành chịu trách nhiệm quản lý trọn vòng đời của một loại phần cứng cụ thể:

1. **Cấu hình phần cứng (Initialization)**: Thiết lập các thanh ghi điều khiển, tốc độ truyền (baud rate), bật/tắt hàng đợi FIFO và đăng ký loại sự kiện nào được phép phát sinh ngắt.
2. **Ra lệnh thực thi (Command Dispatch)**: Đón nhận yêu cầu I/O từ các lời gọi hệ thống (`read`, `write`, truy xuất khối đĩa) và chuyển dịch chúng thành các thao tác ghi vào thanh ghi thiết bị hoặc bộ mô tả DMA.
3. **Xử lý ngắt phản hồi (Interrupt Handling)**: Nhận tín hiệu ngắt khi phần cứng hoàn tất công việc hoặc có dữ liệu mới đến, kiểm tra trạng thái lỗi và tiếp tục nạp công việc tiếp theo.
4. **Phối hợp tiến trình (Process Coordination)**: Cho tiến trình gọi hệ thống ngủ (`sleep`) khi thiết bị chưa sẵn sàng và đánh thức (`wakeup`) khi dữ liệu đã về tới bộ đệm.

Viết trình điều khiển là một trong những công việc dễ sinh lỗi bậc nhất trong phát triển nhân hệ điều hành vì hai lý do kinh điển: thứ nhất, **trình điều khiển luôn chạy đồng thời với chính phần cứng mà nó điều khiển** (thiết bị có mạch điện độc lập, không chờ CPU chạy xong hàm C); thứ hai, **giao diện phần cứng của các thiết bị thực tế thường phức tạp, đầy trạng thái ẩn và tài liệu hóa kém**.

### Ngắt thiết bị là một dạng Trap đặc biệt

Các thiết bị cần sự chú ý của hệ điều hành thường được cấu hình để phát sinh **ngắt (interrupt)** — một trong ba loại **bẫy (trap)** trên RISC-V (bên cạnh ngoại lệ *exception* và lời gọi hệ thống *ecall*). Khi ngắt xảy ra, mạch bẫy của CPU tạm dừng luồng lệnh hiện hành, chuyển quyền điều khiển vào vector bẫy của nhân (`uservec` hoặc `kernelvec`), rồi tiến vào hàm xử lý C (`usertrap` hoặc `kerneltrap`). Tầng bẫy gọi **`devintr()`** (`kernel/trap.c:185`) để đọc thanh ghi trạng thái nguyên nhân `scause` và phân phối tới đúng hàm xử lý ngắt của thiết bị tương ứng.

### Kiến trúc Hai Nửa: Top-Half và Bottom-Half

Phần lớn trình điều khiển thiết bị trong các hệ điều hành giống Unix — bao gồm cả xv6 — thực thi mã trong **hai ngữ cảnh (contexts) hoàn toàn tách biệt**:

```
   Tiến trình người dùng (User Process: vd. sh)
            │  read() / write() syscall
            ▼
  ┌──────────────────────────────────────────────────────────────────┐
  │  TOP HALF (Ngữ cảnh Luồng Nhân của Tiến trình — Process Context) │
  │  • Chạy trên ngăn xếp nhân p->kstack của một tiến trình cụ thể   │
  │  • Có thể gọi myproc(), copyin()/copyout(), và có thể sleep()    │
  │  • Khởi phát thao tác I/O, đợi hoàn tất trên hàng đợi / bộ đệm   │
  └──────────────────────────┬───────────────────────▲───────────────┘
                             │ Đẩy dữ liệu / Ra lệnh │ wakeup(chan)
                             ▼                       │
          ┌────────────────────────────────────────────────────┐
          │   Bộ đệm vòng dùng chung + Khóa Spinlock (Lock)    │
          │   (cons.buf + cons.lock | uart_tx_buf + uart_tx_lock)│
          └──────────────────┬───────────────────────▲─────────┘
                             │ Đọc/Ghi thanh ghi MMIO│ Dữ liệu mới / Xong truyền
                             ▼                       │
  ┌──────────────────────────────────────────────────────────────────┐
  │  BOTTOM HALF (Ngữ cảnh Ngắt — Interrupt Context: uartintr/...)   │
  │  • Chạy tức thời khi phần cứng kéo đường IRQ qua PLIC            │
  │  • Độc lập với tiến trình bị ngắt; KHÔNG được sleep/copyout      │
  │  • Đọc dữ liệu vào buffer, đánh thức top-half, kích tác vụ kế    │
  └──────────────────────────────────────────────────────────────────┘
```

- **Nửa trên (Top Half)**: Chạy trong ngữ cảnh luồng nhân (kernel thread) của tiến trình vừa thực hiện lời gọi hệ thống (`read`, `write`). Nửa trên biết chính xác tiến trình nào đang gọi mình (`myproc()`), có quyền truy cập không gian địa chỉ ảo của tiến trình đó thông qua `copyin`/`copyout`, và quan trọng nhất là **được phép ngủ (`sleep`)** để nhường CPU trong lúc chờ phần cứng chậm chạp hoàn tất thao tác.
- **Nửa dưới (Bottom Half)**: Chạy tại thời điểm ngắt (*interrupt time*) bên trong hàm xử lý ngắt của trình điều khiển (ví dụ `uartintr()` và `consoleintr()`). Nửa dưới không thuộc về tiến trình nào cả — nó có thể nhảy chen ngang giữa chừng một tiến trình hoàn toàn không liên quan đang chạy trên CPU đó, hoặc thậm chí chen vào khi CPU đang rảnh trong vòng lặp bộ lập lịch. Do đó, nửa dưới phải **ngắn gọn, nhanh chóng, tuyệt đối không ngủ**, chỉ làm đúng ba việc: xác định thao tác nào vừa hoàn tất, di chuyển dữ liệu vào/ra bộ đệm nhân và đánh thức nửa trên nếu cần, đồng thời ra lệnh cho phần cứng bắt đầu yêu cầu tiếp theo đang xếp hàng.

---

## 5.2. Memory-Mapped I/O (MMIO), Chip UART 16550A & Bộ điều khiển Ngắt PLIC

Để hiểu đường đi của một phím bấm từ bàn phím tới tiến trình shell trong xv6, cần nhìn rõ cách RISC-V và máy ảo QEMU (`-machine virt`) nối dây giữa CPU, chip nối tiếp **UART 16550A** và bộ điều khiển ngắt ngoài **PLIC (Platform-Level Interrupt Controller)**.

### Memory-Mapped I/O (MMIO) trên RISC-V

Khác với kiến trúc x86 cổ điển vốn có không gian địa chỉ cổng I/O tách biệt với cặp lệnh riêng (`IN` / `OUT`), kiến trúc RISC-V sử dụng thuần nhất mô hình **Memory-Mapped I/O (MMIO)**. Trong mô hình này, một số dải địa chỉ vật lý nhất định không được mạch giải mã địa chỉ nối tới chip RAM (DRAM) mà được nối trực tiếp tới các thanh ghi điều khiển bên trong thiết bị ngoại vi.

Khi CPU thực thi một lệnh nạp (`lb`/`lw`) hoặc lưu (`sb`/`sw`) bình thường vào các địa chỉ MMIO đó, tín hiệu trên bus hệ thống đi thẳng vào mạch điện của thiết bị. Để nhân xv6 có thể truy cập các thanh ghi này khi cơ chế phân trang Sv39 đang bật, hàm `kvmmake()` (`kernel/vm.c`) đã ánh xạ đồng nhất (**identity mapping**: địa chỉ ảo = địa chỉ vật lý) cho toàn bộ dải MMIO trong bảng trang nhân `kernel_pagetable`:

| Thiết bị / Vùng vật lý | Hằng số trong `memlayout.h` | Địa chỉ vật lý nền | Kích thước ánh xạ | Chức năng chính |
| :--- | :--- | :--- | :--- | :--- |
| **UART0 (NS16550A)** | `UART0` | `0x1000_0000` | `PGSIZE` (4 KB) | Cổng nối tiếp bàn điều khiển (bàn phím / màn hình trên QEMU) |
| **VirtIO Disk MMIO** | `VIRTIO0` | `0x1000_1000` | `PGSIZE` (4 KB) | Ổ đĩa khối ảo hóa VirtIO sử dụng hàng đợi DMA |
| **PLIC** | `PLIC` | `0x0C00_0000` | `0x40_0000` (4 MB) | Bộ điều khiển ngắt ngoài đa lõi cấp nền tảng RISC-V |
| **RAM Vật lý (DRAM)** | `KERNBASE` → `PHYSTOP` | `0x8000_0000` | `128 MB` | Mã nhân, dữ liệu nhân, heap và bộ nhớ tiến trình |

> **Cảnh báo về tối ưu hóa trình biên dịch & bộ nhớ đệm (Volatile & I/O Ordering)**: Mọi thao tác đọc/ghi thanh ghi MMIO trong `kernel/uart.c` đều phải ép kiểu con trỏ thành **`volatile unsigned char *`** thông qua macro `Reg(reg)`. Từ khóa `volatile` buộc trình biên dịch không được giữ giá trị thanh ghi trong thanh ghi CPU, không được gộp hai lần ghi liên tiếp vào cùng một địa chỉ (ví dụ ghi hai byte liên tiếp vào `THR`), và không được xóa bỏ một phép đọc thanh ghi chỉ vì giá trị trả về không được dùng (vì riêng hành động đọc `RHR` hay `ISR` đã làm thay đổi trạng thái phần cứng!). Đồng thời, trên phần cứng thật, vùng MMIO phải được đánh dấu thuộc tính **Strongly Ordered / Non-Cacheable (PMA/PBMT)** để CPU không đệm giá trị thanh ghi phần cứng vào L1/L2 Cache.

### Cấu trúc Thanh ghi Chip UART 16550A

Con chip UART mà QEMU giả lập cho xv6 là chuẩn công nghiệp **National Semiconductor NS16550A** (ra đời năm 1987). Trên máy tính vật lý cổ điển, chip 16550A quản lý đường truyền nối tiếp RS-232 nối CPU tới thiết bị đầu cuối (terminal) hoặc máy tính khác; trong QEMU, nó được nối thẳng tới luồng nhập/xuất bàn phím và màn hình terminal của máy chủ.

UART 16550A lộ ra một tập thanh ghi điều khiển có bề rộng **1 byte (8-bit)** nằm liên tiếp từ địa chỉ `UART0` (`0x10000000`). Mạch thu (*receive hardware*) và mạch phát (*transmit hardware*) hoạt động gần như độc lập với nhau, và một số độ lệch (offset) dùng chung cho hai thanh ghi khác nhau tùy theo thao tác đọc hay ghi (hoặc tùy bit `DLAB` trong thanh ghi `LCR`):

```c
// kernel/uart.c — Bản đồ thanh ghi NS16550A (mỗi thanh ghi rộng 1 byte)
#define Reg(reg) ((volatile unsigned char *)(UART0 + (reg)))
#define ReadReg(reg) (*(Reg(reg)))
#define WriteReg(reg, v) (*(Reg(reg)) = (v))

#define RHR 0                 // Receive Holding Register (Đọc byte đầu vào từ FIFO thu)
#define THR 0                 // Transmit Holding Register (Ghi byte đầu ra để phát đi)
#define IER 1                 // Interrupt Enable Register
#define IER_RX_ENABLE (1<<0)  // Bật ngắt khi có dữ liệu thu
#define IER_TX_ENABLE (1<<1)  // Bật ngắt khi thanh ghi phát trống (transmit complete)
#define FCR 2                 // FIFO Control Register (Ghi: bật/xóa FIFO 16-byte)
#define FCR_FIFO_ENABLE (1<<0)
#define FCR_FIFO_CLEAR  (3<<1)
#define ISR 2                 // Interrupt Status Register (Đọc: kiểm tra nguyên nhân ngắt)
#define LCR 3                 // Line Control Register (Khung truyền 8-bit, parity, DLAB)
#define LCR_EIGHT_BITS  (3<<0)
#define LCR_BAUD_LATCH  (1<<7)// Chế độ đặc biệt để cài đặt bộ chia tốc độ baud
#define LSR 5                 // Line Status Register (Cờ trạng thái phần cứng)
#define LSR_RX_READY    (1<<0)// Bit 0 = 1: có ít nhất 1 byte đang chờ đọc trong RHR
#define LSR_TX_IDLE     (1<<5)// Bit 5 = 1: THR đang trống, sẵn sàng nhận byte mới
```

Cơ chế hoạt động của các thanh ghi cốt lõi:
- **Thu dữ liệu (`LSR` & `RHR`)**: Khi người dùng gõ phím, phần cứng UART đẩy byte tương ứng vào hàng đợi **FIFO thu nội bộ** (16 byte trên 16550A) và bật bit `LSR_RX_READY` (`bit 0`). Mỗi khi phần mềm đọc thanh ghi `RHR`, phần cứng UART tự động lấy bỏ byte đó khỏi đầu hàng đợi FIFO; chỉ khi FIFO hoàn toàn rỗng, phần cứng mới xóa bit `LSR_RX_READY` về `0`.
- **Phát dữ liệu (`LSR` & `THR`)**: Nếu bit `LSR_TX_IDLE` (`bit 5`) bằng `1`, phần mềm ghi 1 byte vào `THR` để ra lệnh cho mạch phát đẩy các bit ra đường dây nối tiếp. Khi phát xong byte đó, phần cứng bật lại `LSR_TX_IDLE` và (nếu `IER_TX_ENABLE` đang bật) kích hoạt **ngắt hoàn tất truyền (transmit complete interrupt)**.

Hàm **`uartinit()`** (`kernel/uart.c:53`, được gọi từ `consoleinit()` trong `main()`) thực hiện đúng trình tự khởi tạo chuẩn phần cứng của NS16550A:
1. Tắt toàn bộ ngắt (`WriteReg(IER, 0x00)`) để cấu hình an toàn.
2. Bật chế độ cài tốc độ baud (`WriteReg(LCR, LCR_BAUD_LATCH)`), ghi bộ chia tốc độ **38.4K baud** vào byte thấp (offset `0` = `0x03`) và byte cao (offset `1` = `0x00`).
3. Rời chế độ baud latch và chọn khung truyền **8N1** — 8 bit dữ liệu, không bit chẵn lẻ (`WriteReg(LCR, LCR_EIGHT_BITS)`).
4. Xóa sạch và bật hàng đợi FIFO thu/phát (`WriteReg(FCR, FCR_FIFO_ENABLE | FCR_FIFO_CLEAR)`).
5. Bật đồng thời ngắt thu và ngắt hoàn tất phát (`WriteReg(IER, IER_TX_ENABLE | IER_RX_ENABLE)`).

### Bộ điều khiển Ngắt Ngoài PLIC (Platform-Level Interrupt Controller)

Trên hệ thống RISC-V đa lõi (SMP), nhiều thiết bị ngoại vi (UART0 có `IRQ = 10`, VirtIO Disk có `IRQ = 1`, v.v.) cùng nối dây vào một khối phần cứng tập trung gọi là **PLIC**, thay vì nối trực tiếp vào từng lõi CPU. PLIC đóng vai trò trạm điều phối ngắt toàn cục, thực hiện định tuyến ngắt từ các nguồn thiết bị tới các **ngữ cảnh thực thi (hart contexts)** (ví dụ chế độ Supervisor của từng lõi `hart`).

Trong `kernel/plic.c`, xv6 khởi tạo PLIC theo hai pha:
- **Pha toàn cục (`plicinit()`, gọi 1 lần trên hart 0)**: Ghi độ ưu tiên khác 0 (giá trị `1`) vào các thanh ghi `PLIC_PRIORITY` cho `UART0_IRQ` (10) và `VIRTIO0_IRQ` (1). Theo đặc tả PLIC, bất kỳ nguồn ngắt nào có độ ưu tiên bằng `0` đều bị vô hiệu hóa hoàn toàn.
- **Pha riêng từng lõi (`plicinithart()`, gọi trên mỗi hart)**:
  1. Bật mặt nạ nhận ngắt từ `UART0_IRQ` và `VIRTIO0_IRQ` cho chế độ Supervisor của lõi hiện tại tại thanh ghi `PLIC_SENABLE(hart)`.
  2. Đặt ngưỡng ưu tiên `PLIC_SPRIORITY(hart) = 0`, cho phép mọi ngắt có độ ưu tiên `> 0` (tức là `>= 1`) được truyền tới lõi này.

:::concept Giải phẫu Chu trình Giao thức Ngắt Ngoài RISC-V PLIC & Bẫy devintr()
Khi một thiết bị như UART0 kéo đường dây ngắt lên cao, toàn bộ chuỗi bắt tay giữa **Thiết bị ↔ PLIC ↔ Lõi RISC-V ↔ Nhân xv6** diễn ra theo 6 bước chặt chẽ nhằm bảo đảm trên máy đa lõi **chỉ duy nhất một CPU xử lý một sự kiện ngắt**:

```
  [UART 16550A] ──(IRQ 10)──▶ [PLIC Gateway]
                                   │ (Kiểm tra Priority > Threshold & Enable bit)
                                   ▼
                        Bật cờ SEIP (bit 9) trong thanh ghi sip
                        trên MỌI lõi (hart) đã bật UART0_IRQ
                                   │
           (CPU đầu tiên đang có sstatus.SIE = 1 & sie.SEIE = 1 nhận trap)
                                   ▼
                CPU nhảy vào uservec / kernelvec ──▶ usertrap / kerneltrap
                                   │
                                   ▼
                         devintr() kiểm tra scause:
                   scause == 0x8000000000000009L (Supervisor External Interrupt)
                                   │
            ┌──────────────────────┴──────────────────────┐
            ▼                                             ▼
   Bước CLAIM: irq = plic_claim()             Nếu có CPU thứ 2 cũng vào claim
   Đọc thanh ghi MMIO PLIC_SCLAIM(hart)       cùng lúc ──▶ PLIC trả về irq = 0
   • Trả về số IRQ cao nhất đang chờ (10)     (ngắt đã có chủ, CPU 2 thoát ngay!)
   • Xóa bit pending & chặn lại tại Gateway
            │
            ▼
   Phân phối trình điều khiển:
   if (irq == UART0_IRQ)   uartintr();
   if (irq == VIRTIO0_IRQ) virtio_disk_intr();
            │
            ▼
   Bước COMPLETE: plic_complete(irq)
   Ghi lại số irq (10) vào thanh ghi PLIC_SCLAIM(hart)
   • Báo cho PLIC Gateway mở chốt nhận ngắt kế tiếp từ UART0
```

**Hai điểm thiết kế tinh vi của giao thức Claim / Complete trong PLIC**:
1. **Triệt tiêu tranh chấp đa lõi (Atomic Claim)**: Dù PLIC quảng bá tín hiệu `SEIP` tới mọi hart rảnh, thao tác đọc thanh ghi `PLIC_SCLAIM(hart)` mang tính **nguyên tử phần cứng**. Hart nào đọc trước sẽ nhận về `irq = 10` và độc quyền xử lý; mọi hart khác kịp chạy tới `plic_claim()` sẽ nhận về `0` và bỏ qua an toàn.
2. **Chống mất ngắt & tránh bão ngắt (Gateway Latch)**: Trong khoảng thời gian giữa `claim` và `complete`, PLIC Gateway tạm giữ các xung ngắt mới từ cùng nguồn `IRQ 10` mà không gửi lại vào CPU, ngăn chặn tình trạng ngắt đè liên tục lên cùng một lõi. Chỉ sau khi `uartintr()` đã vét sạch toàn bộ byte trong FIFO thu và `devintr()` gọi `plic_complete(10)`, Gateway mới mở lại cổng để chuyển tiếp tín hiệu ngắt kế tiếp.
:::

---

## 5.3. Giải phẫu Luồng Nhập Bàn điều khiển (Console Input)

Trình điều khiển bàn điều khiển trong xv6 được chia làm hai lớp có trách nhiệm rành mạch:
- **Lớp dưới — Trình điều khiển phần cứng UART (`kernel/uart.c`)**: Chỉ hiểu thanh ghi chip 16550A, FIFO thu/phát và truyền nhận từng byte thô.
- **Lớp trên — Trình điều khiển dòng bàn điều khiển (`kernel/console.c`)**: Cung cấp ngữ nghĩa thiết bị đầu cuối Unix (chế độ *canonical / cooked mode*): gom ký tự thành từng dòng, hiển thị phản hồi (*echo*) ngược ra màn hình, và xử lý các phím điều khiển đặc biệt như Backspace, `Ctrl-U`, `Ctrl-D`, `Ctrl-P`.

Tiến trình khởi đầu `init` (`user/init.c:19`) mở tệp thiết bị đặc biệt `"console"` thành bộ mô tả tệp `0` (stdin), `1` (stdout), `2` (stderr) trước khi `exec` shell `sh`. Do đó, mỗi lần shell gọi `read(0, buf, n)`, lời gọi hệ thống đi qua lớp `sys_read` → `fileread` → bảng thiết bị `devsw[CONSOLE].read` và hạ cánh xuống hàm **`consoleread()`** (`kernel/console.c:80`).

### Cấu trúc Bộ đệm Vòng 3 Con trỏ `cons`

Khác với hàng đợi vòng thông thường chỉ có 2 chỉ số (`read` và `write`), cấu trúc `cons` trong `kernel/console.c` sử dụng **3 chỉ số tăng đơn điệu (không đặt lại về 0, chỉ lấy dư `% INPUT_BUF_SIZE` khi đánh chỉ số)** trên mảng vòng 128 byte:

```c
// kernel/console.c — Hàng đợi vòng biên tập dòng với 3 con trỏ (r, w, e)
#define INPUT_BUF_SIZE 128
struct {
  struct spinlock lock;
  char buf[INPUT_BUF_SIZE];
  uint r;  // Read index:  vị trí kế tiếp mà consoleread() sẽ đọc
  uint w;  // Write index: ranh giới các dòng đã chốt (sẵn sàng cho consoleread)
  uint e;  // Edit index:  vị trí con trỏ gõ hiện tại (có thể xóa bằng Backspace/Ctrl-U)
} cons;
```

Sự tách biệt giữa `w` (*write/commit index*) và `e` (*edit index*) giải thích một cách thanh lịch cách thiết bị đầu cuối hỗ trợ sửa lỗi gõ trước khi nhấn Enter:

```
  buf[ ... |  r ........ w | w ........ e |  trống  | ... ]
             ▲             ▲              ▲
             │             │              └─ Ký tự vừa gõ (có thể Backspace / Ctrl-U)
             │             └─ Dữ liệu đã chốt bằng '\n' hoặc Ctrl-D (chờ consoleread lấy)
             └─ Vị trí consoleread() đang đọc giao cho user space
```

- Khi người dùng gõ các ký tự bình thường (`l`, `s`, ` `, `-`, `l`), chúng được ghi vào `cons.buf[cons.e++ % INPUT_BUF_SIZE]`, tức là chỉ **`e` tăng lên**, còn **`w` đứng yên**. Vì `cons.r == cons.w`, hàm `consoleread()` vẫn thấy chưa có dữ liệu hoàn chỉnh và tiếp tục ngủ (`sleep(&cons.r, &cons.lock)`).
- Nếu người dùng nhấn **Backspace (`0x7f` / `\x08`)**: chỉ cần kiểm tra `cons.e != cons.w`, giảm `cons.e--` và gửi chuỗi xóa màn hình `\b \b` ra UART. Người dùng không thể xóa lùi vượt qua ranh giới dòng trước đã chốt (`cons.w`).
- Nếu người dùng nhấn **`Ctrl-U`** (xóa cả dòng hiện tại): vòng lặp giảm `cons.e--` cho đến khi chạm `cons.w` hoặc gặp ký tự `\n`.
- Khi người dùng nhấn **Enter (`\r` được đổi thành `\n`)** hoặc **`Ctrl-D` (EOF)** hoặc bộ đệm đầy (`cons.e - cons.r == INPUT_BUF_SIZE`): hàm **`consoleintr()`** chốt toàn bộ dòng đang biên tập bằng lệnh **`cons.w = cons.e`** rồi gọi **`wakeup(&cons.r)`** để đánh thức `consoleread()`.
- Nếu người dùng nhấn **`Ctrl-P`**: `consoleintr()` gọi ngay **`procdump()`** để in bảng trạng thái toàn bộ tiến trình phục vụ gỡ lỗi nhân trực tiếp trên console!

### Đường đi Đầy đủ của Một Phím bấm (Bottom-Half → Top-Half)

1. **Top-Half ngủ chờ**: Shell gọi `read(0, userbuf, n)` → `consoleread()` chiếm `cons.lock`. Thấy `cons.r == cons.w` (chưa có dòng nào sẵn sàng), nó gọi `sleep(&cons.r, &cons.lock)` — nguyên tử nhả `cons.lock` và chuyển tiến trình sang trạng thái `SLEEPING` (chi tiết cơ chế tránh *lost wakeup* ở Chương 7).
2. **Ngắt phần cứng & Vét FIFO**: Người dùng gõ `"ls\n"`. Với mỗi byte, UART bật `LSR_RX_READY` và kéo `IRQ 10` lên PLIC. CPU bị bẫy vào `devintr()` → `plic_claim()` → `uartintr()` (`kernel/uart.c:177`). Hàm `uartintr()` dùng vòng lặp vô hạn gọi `uartgetc()` để **vét sạch mọi ký tự đang nằm trong FIFO thu** (chứ không chỉ đọc 1 ký tự rồi thoát, và cũng tuyệt đối không chờ nếu FIFO rỗng vì ký tự tương lai sẽ tạo ngắt mới), chuyển từng ký tự lên `consoleintr(c)`.
3. **Chốt dòng & Đánh thức**: `consoleintr()` chiếm `cons.lock`, xử lý ký tự đặc biệt, gọi `consputc(c)` để hiển thị phản hồi (*echo*) ngay lập tức ra màn hình, lưu vào `cons.buf`, và khi gặp `'\n'`, nó cập nhật `cons.w = cons.e`, gọi `wakeup(&cons.r)` rồi nhả `cons.lock`.
4. **Top-Half thức dậy & Sao chép sang User Space**: Bộ lập lịch chọn lại tiến trình shell; `consoleread()` thức dậy với `cons.lock` đã được chiếm lại. Nó lấy từng byte từ `cons.buf[cons.r++ % INPUT_BUF_SIZE]`, kiểm tra `Ctrl-D` (nếu đã đọc được ít nhất 1 byte trước đó thì trả lại `Ctrl-D` bằng `cons.r--` để lần `read` tiếp theo nhận EOF `0` byte), gọi `either_copyout()` để sao chép byte vào bộ nhớ ảo của tiến trình shell, và ngay khi gặp `'\n'` sẽ thoát vòng lặp, nhả `cons.lock` và trả về số byte đã đọc.

---

## 5.4. Giải phẫu Luồng Xuất Bàn điều khiển (Console Output) & Tính Đồng thời I/O

Ngược chiều với luồng nhập, khi tiến trình người dùng gọi `write(1, buf, n)`, lời gọi hệ thống đi tới `consolewrite()` (`kernel/console.c:57`). Hàm này duyệt từng byte, dùng `either_copyin()` sao chép từ không gian người dùng rồi gọi **`uartputc(c)`** (`kernel/uart.c:87`) để gửi xuống phần cứng UART.

### Hàng đợi Vòng Producer–Consumer `uart_tx_buf`

Đường truyền nối tiếp UART ở tốc độ 38.400 bps cực kỳ chậm so với CPU GHz: gửi đi 1 byte tốn khoảng $260\,\mu\text{s}$ — tương đương hàng trăm nghìn chu kỳ CPU! Nếu `uartputc()` ngồi chờ phần cứng phát xong từng byte (bằng vòng lặp kiểm tra `LSR_TX_IDLE`), CPU sẽ bị đóng băng hoàn toàn mỗi khi tiến trình in vài dòng chữ.

Để tách rời tốc độ CPU khỏi tốc độ thiết bị, `kernel/uart.c` duy trì một **bộ đệm vòng xuất kích thước 32 byte (`uart_tx_buf`)** bảo vệ bởi `uart_tx_lock`:

```c
// kernel/uart.c — Hàng đợi vòng phát Producer (uartputc) / Consumer (uartstart)
#define UART_TX_BUF_SIZE 32
struct spinlock uart_tx_lock;
char uart_tx_buf[UART_TX_BUF_SIZE];
uint64 uart_tx_w; // Ghi tiếp theo tại uart_tx_buf[uart_tx_w % UART_TX_BUF_SIZE]
uint64 uart_tx_r; // Đọc tiếp theo tại uart_tx_buf[uart_tx_r % UART_TX_BUF_SIZE]

void uartputc(int c) {
  acquire(&uart_tx_lock);
  if (panicked) { for(;;) ; }
  while (uart_tx_w == uart_tx_r + UART_TX_BUF_SIZE) {
    // Bộ đệm đầy: tiến trình ngủ chờ uartstart() giải phóng chỗ trống
    sleep(&uart_tx_r, &uart_tx_lock);
  }
  uart_tx_buf[uart_tx_w % UART_TX_BUF_SIZE] = c;
  uart_tx_w += 1;
  uartstart();
  release(&uart_tx_lock);
}
```

Cơ chế phối hợp nhịp nhàng giữa **`uartputc()`**, **`uartstart()`** và **`uartintr()`**:
1. **Lượt mồi đầu tiên (Kick-start)**: Khi tiến trình gọi `write()` ghi một chuỗi 20 byte (ví dụ `"hello world from xv6"`):
   - Byte đầu tiên `'h'` được `uartputc()` đưa vào `uart_tx_buf` và gọi `uartstart()`. Thấy thanh ghi `THR` đang trống (`(ReadReg(LSR) & LSR_TX_IDLE) != 0`), `uartstart()` rút `'h'` ra khỏi bộ đệm, ghi ngay vào thanh ghi `THR` và quay về.
   - 19 byte còn lại (`'e'`, `'l'`, ..., `'6'`) được `uartputc()` đẩy liên tiếp vào `uart_tx_buf` với tốc độ RAM (vài nano giây!). Khi gọi `uartstart()` cho 19 byte này, mạch phát vẫn đang bận phát byte `'h'` (`LSR_TX_IDLE == 0`), nên `uartstart()` lập tức thoát. Tiến trình người dùng kết thúc `write()` và tiếp tục tính toán mà **không phải chờ thiết bị**!
   - Tình huống duy nhất khiến `uartputc()` phải gọi `sleep(&uart_tx_r, &uart_tx_lock)` là khi chuỗi ghi dài vượt quá sức chứa 32 byte của `uart_tx_buf`.
2. **Chuỗi tự nuôi bằng ngắt (Interrupt-Driven Chaining)**: Khi chip UART phát xong byte `'h'`, phần cứng bật `LSR_TX_IDLE` và kích hoạt **ngắt hoàn tất truyền**. CPU vào `uartintr()`, chiếm `uart_tx_lock` và gọi `uartstart()`:
   - `uartstart()` kiểm tra thấy bộ đệm không rỗng (`uart_tx_w != uart_tx_r`) và `LSR_TX_IDLE != 0`.
   - Nó lấy byte kế tiếp `'e'`, tăng `uart_tx_r++`, gọi `wakeup(&uart_tx_r)` (đánh thức tiến trình nào đang ngủ vì bộ đệm đầy), và ghi `'e'` vào `THR`.
   - Khi `'e'` phát xong, phần cứng lại phát ngắt, lại gọi `uartstart()` để đẩy `'l'`... Chuỗi phản ứng dây chuyền tự động chạy cho tới khi `uart_tx_w == uart_tx_r`.

> **Ngoại lệ đặc biệt `uartputc_sync()`**: Đối với hàm `printf()` của chính nhân (nhất là khi nhân đang gặp lỗi `panic()` hoặc đang giữ khóa mà không được phép gọi `sleep()`), xv6 cung cấp phiên bản **đồng bộ không dùng ngắt `uartputc_sync(int c)`** (`kernel/uart.c:114`). Hàm này tắt ngắt (`push_off()`), ngồi **chờ bận (busy-wait polling)** `while((ReadReg(LSR) & LSR_TX_IDLE) == 0);` rồi ghi thẳng byte vào `THR` để bảo đảm thông điệp lỗi `panic` luôn in ra màn hình ngay cả khi hệ thống ngắt đã tê liệt!

### Nguyên lý Kiến trúc: Tính Đồng thời I/O (I/O Concurrency)

Cách thiết kế của trình điều khiển UART minh họa một mẫu kiến trúc phổ quát trong mọi hệ điều hành: **tách rời hoạt động của thiết bị khỏi hoạt động của tiến trình bằng bộ đệm (buffering) và ngắt (interrupts)** — được gọi là **tính đồng thời I/O (I/O concurrency)**.

Nhờ sự tách rời này:
- Thiết bị đầu vào vẫn tiếp tục thu nhận và đệm phím bấm ngay cả khi không có tiến trình nào đang gọi `read()`; lần `read()` sau đó vẫn nhận đủ dữ liệu không bị mất.
- Tiến trình ghi đầu ra không bị chặn chờ thiết bị chậm chạp mà tiếp tục chạy song song với quá trình truyền vật lý của UART.
- Các ký tự gõ phím được *echo* phản hồi ngay lập tức ra màn hình trong ngữ cảnh ngắt (độ trễ cực thấp), tạo cảm giác phản hồi tức thì cho người dùng.

---

## 5.5. Đồng thời trong Trình điều khiển: Ba Nguy cơ & Giới hạn của Ngữ cảnh Ngắt

Khác với mã ứng dụng bình thường, một trình điều khiển như `console.c` hay `uart.c` phải hứng chịu sự xen kẽ thực thi phức tạp từ cả **đa lõi phần cứng** lẫn **ngắt bất đồng bộ**.

### Ba Nguy cơ Đồng thời Kinh điển (Three Concurrency Dangers)

Xét dữ liệu dùng chung `cons.buf`, `cons.r`, `cons.w`, `cons.e` được truy cập bởi cả `consoleread()` (top-half) và `consoleintr()` (bottom-half). Nguyên tác xv6 chỉ rõ **3 kịch bản tranh chấp (race conditions)** buộc phải dùng khóa `cons.lock` (spinlock):

1. **Hai luồng Top-Half trên hai CPU khác nhau**: Hai tiến trình (ví dụ tiến trình cha và tiến trình con chia sẻ cùng stdin) chạy song song trên CPU 0 và CPU 1 cùng gọi `consoleread()`. Nếu không có khóa, cả hai cùng đọc và tăng `cons.r`, làm trùng lặp hoặc mất ký tự.
2. **Ngắt xen ngang trên CÙNG một CPU đang chạy Top-Half**: CPU 0 đang chạy bên trong `consoleread()` và đang giữ `cons.lock`. Nếu phần cứng gửi ngắt UART ngay vào CPU 0 tại thời điểm đó, `consoleintr()` sẽ nhảy lên chạy trên chính ngăn xếp của CPU 0 và cố chiếm lại `cons.lock` — dẫn tới **tự khóa chết (self-deadlock)** vĩnh viễn vì `consoleread()` không bao giờ chạy tiếp được để nhả khóa! (Chương 6 sẽ chứng minh vì sao `acquire()` trong xv6 bắt buộc phải gọi `push_off()` để tắt ngắt cục bộ trên CPU hiện hành).
3. **Ngắt xảy ra trên một CPU KHÁC song song với Top-Half**: CPU 0 đang chạy `consoleread()` (đã tắt ngắt trên CPU 0), nhưng PLIC định tuyến ngắt UART sang CPU 1. Lúc này `consoleintr()` trên CPU 1 sẽ thực thi đồng thời với `consoleread()` trên CPU 0. Nhờ `cons.lock` là spinlock toàn cục (dùng lệnh nguyên tử `amoswap`), CPU 1 sẽ quay vòng chờ CPU 0 nhả `cons.lock` chứ không làm hỏng cấu trúc dữ liệu `cons`.

### Quy tắc Vàng của Ngữ cảnh Ngắt (Interrupt Handler Constraints)

Một đặc tính cực kỳ quan trọng khác của đồng thời trong trình điều khiển là **sự vô danh về tiến trình của hàm xử lý ngắt**:

- Tiến trình A đang ngủ trong `consoleread()` chờ dữ liệu bàn phím, nhưng khi người dùng gõ phím, CPU nhận ngắt có thể đang chạy **tiến trình B** (hoàn toàn không liên quan), hoặc thậm chí **không chạy tiến trình nào cả** (đang quay trong vòng lặp `scheduler()` với `c->proc == 0`).
- Vì thế, **một hàm xử lý ngắt tuyệt đối không được giả định hay chạm vào trạng thái của tiến trình đang bị ngắt**:
  - **Cấm gọi `copyout()` / `copyin()` với bảng trang hiện tại**: Thanh ghi `satp` đang nạp bảng trang nhân (hoặc nếu lấy `myproc()->pagetable` thì đó là bảng trang của tiến trình B, không phải tiến trình A!). Ghi dữ liệu bàn phím của A vào địa chỉ ảo của B sẽ làm hỏng bộ nhớ nghiêm trọng.
  - **Cấm gọi `sleep()` hoặc khóa ngủ (`acquiresleep()`)**: Nếu hàm xử lý ngắt gọi `sleep()`, nó sẽ ru ngủ nhầm tiến trình B đang vô tội bị chen ngang — hoặc gây `panic` nếu CPU đang chạy `scheduler()` không có `struct proc`.
  - **Thiết kế chuẩn mực**: Hàm xử lý ngắt (bottom-half) chỉ làm lượng công việc tối thiểu nhất — rút byte từ phần cứng vào bộ đệm nhân `cons.buf`, sau đó gọi `wakeup()` để nhường phần sao chép vào không gian người dùng (`copyout`) cho nửa trên (top-half) thực thi trong đúng ngữ cảnh của tiến trình A.

:::concept Đồng bộ Producer–Consumer giữa Top-Half & Bottom-Half cùng Cơ chế Timer Sstc
**1. Bất biến (Invariants) của Hàng đợi Vòng Không Đặt lại Chỉ số**

Cả `cons` (128 byte) và `uart_tx_buf` (32 byte) trong xv6 đều dùng kiểu số nguyên không dấu (`uint` / `uint64`) tăng liên tục thay vì đặt lại về `0` khi chạm cuối mảng:
- **Trạng thái rỗng**: `r == w` (số byte khả dụng = `w - r == 0`).
- **Trạng thái đầy**: `w - r == BUF_SIZE` (hoặc `w == r + BUF_SIZE`). Không hề lãng phí 1 ô trống như thiết kế ring buffer cổ điển `(w + 1) % N == r`!
- **An toàn tràn số nguyên (Unsigned Wrap-Around)**: Miễn là `BUF_SIZE` là lũy thừa của 2 ($2^k$, ở đây $32 = 2^5$ và $128 = 2^7$) và độ chênh lệch không vượt quá `BUF_SIZE`, phép trừ không dấu `w - r` theo số học modulo $2^{32}$ hoặc $2^{64}$ vẫn cho kết quả chính xác tuyệt đối ngay cả khi `w` quay vòng vượt qua giá trị lớn nhất `UINT_MAX` rồi về `0`.

**2. Bước tiến Kiến trúc của xv6 Rev 4: Từ CLINT M-mode sang Phần mở rộng Sstc (`stimecmp`)**

Trong các phiên bản xv6 cũ hơn (Rev 1–3), RISC-V không cho phép chế độ Supervisor (S-mode) lập trình trực tiếp bộ định thời phần cứng **CLINT (`mtimecmp`)**. Nhân buộc phải nhận ngắt timer ở chế độ Machine (M-mode) tại `timervec` (`kernelvec.S`), lập lịch `mtimecmp` tiếp theo trong M-mode, rồi tự kích hoạt một **Ngắt Phần mềm Supervisor (SSIP — `sip` bit 1)** để chuyển tiếp lên S-mode!

Từ **xv6 Rev 4 (2024)** trở đi, MIT đã nâng cấp lên phần mở rộng chuẩn **RISC-V Sstc (Supervisor-mode Timer Interrupts)**:
- Trong `kernel/start.c:53`, lúc khởi động ở M-mode, nhân bật bit `MENVCFG_STCE` (bit 63 của thanh ghi `menvcfg`) và bit `MCOUNTEREN_TM` (bit 1 của `mcounteren`) để cấp quyền cho S-mode đọc thanh ghi `time` và ghi trực tiếp vào thanh ghi **`stimecmp`**.
- Nhờ đó, bộ đếm thời gian tạo thẳng **Supervisor Timer Interrupt** (`scause = 0x8000000000000005L`), loại bỏ hoàn toàn đường vòng tốn kém qua M-mode `timervec` và giảm độ trễ xử lý ngắt định thời!
:::

---

## 5.6. Ngắt Bộ định thời (Timer Interrupts), `clockintr()` & Trưng dụng CPU

Một hệ điều hành đa nhiệm không thể trông chờ các tiến trình tự giác nhường CPU (ví dụ một tiến trình rơi vào vòng lặp vô hạn `while(1);` sẽ chiếm trọn CPU mãi mãi). Xv6 sử dụng **ngắt bộ định thời (timer interrupts)** cho hai mục đích sống còn:
1. **Duy trì khái niệm thời gian thực (Timekeeping)**: Đếm số nhịp đồng hồ (`ticks`) để phục vụ lời gọi hệ thống `sleep(n)` và `uptime()`.
2. **Đa nhiệm trưng dụng (Preemptive Multiplexing)**: Định kỳ cắt ngang các tiến trình thiên về tính toán (*compute-bound*) để chia sẻ CPU công bằng giữa mọi tiến trình sẵn sàng chạy.

### Khởi tạo Phần cứng Bộ định thời trên Mỗi Lõi (`start.c`)

Mỗi lõi RISC-V (hart) sở hữu một đồng hồ phần cứng gắn liền (thuộc cụm CLINT/ACLINT hoặc bộ đếm thời gian toàn hệ thống `time`) và một thanh ghi so sánh riêng **`stimecmp`**. Thanh ghi `time` tăng đều đặn theo một tần số phần cứng cố định. Khi giá trị của `time >= stimecmp`, phần cứng tự động dựng cờ ngắt định thời Supervisor (**STIP**, bit 5 của `sip`).

Trong hàm `timerinit()` (`kernel/start.c:53`), chạy trên **từng CPU** ngay trong quá trình boot ở M-mode trước khi chuyển xuống S-mode:

```c
// kernel/start.c — Kích hoạt phần mở rộng RISC-V Sstc cho từng lõi
void timerinit() {
  // 1. Bật ngắt bộ định thời cấp Supervisor trong thanh ghi sie
  w_sie(r_sie() | SIE_STIE);

  // 2. Bật phần mở rộng Sstc trong menvcfg (bit 63: cho phép S-mode ghi stimecmp)
  w_menvcfg(r_menvcfg() | (1L << 63));

  // 3. Cho phép S-mode đọc thanh ghi thời gian 'time' qua mcounteren
  w_mcounteren(r_mcounteren() | 2);

  // 4. Lập lịch ngắt định thời đầu tiên sau 1.000.000 chu kỳ (~0.1 giây trên QEMU)
  w_stimecmp(r_time() + 1000000);
}
```

Trên môi trường giả lập QEMU RISC-V, bộ đếm `time` chạy ở tần số 10 MHz (10.000.000 nhịp/giây), nên khoảng `1.000.000` đơn vị tương ứng xấp xỉ **1/10 giây (100 ms / 10 Hz)**.

### Xử lý Ngắt Bộ định thời trong `devintr()` và `clockintr()`

Khi `time` đạt tới `stimecmp` (và bit `sstatus.SIE` đang bật), CPU phát sinh bẫy vào `usertrap()` (nếu đang chạy user space) hoặc `kerneltrap()` (nếu đang chạy trong nhân). Cả hai đều gọi `devintr()` (`kernel/trap.c:185`):

- `devintr()` đọc `scause`. Nếu `scause == 0x8000000000000005L` (bit 63 = `1` biểu thị ngắt, 4 bit thấp = `5` biểu thị **Supervisor Timer Interrupt**):
  1. Gọi **`clockintr()`** (`kernel/trap.c:164`).
  2. Trả về giá trị **`2`** (khác với `1` của ngắt thiết bị ngoài qua PLIC và `0` nếu không nhận diện được).

Bên trong **`clockintr()`**:

```c
// kernel/trap.c — Cập nhật đồng hồ hệ thống và lập lịch nhịp kế tiếp
void clockintr() {
  if (cpuid() == 0) {
    acquire(&tickslock);
    ticks++;
    wakeup(&ticks);
    release(&tickslock);
  }
  // Xóa ngắt hiện tại và hẹn ngắt kế tiếp sau 1.000.000 đơn vị thời gian
  w_stimecmp(r_time() + 1000000);
}
```

Chú ý ba chi tiết cực kỳ tinh tế trong hàm nhỏ này:
1. **Chỉ lõi `cpuid() == 0` mới tăng `ticks`**: Vì mọi CPU đều nhận ngắt timer 10 lần/giây, nếu tất cả 4 CPU đều tăng `ticks++`, thời gian hệ thống sẽ trôi nhanh gấp 4 lần thực tế! Do đó chỉ hart 0 chịu trách nhiệm tăng `ticks` (dưới sự bảo vệ của `tickslock`) và gọi `wakeup(&ticks)` để đánh thức các tiến trình đang gọi `sys_sleep()`.
2. **Mọi CPU đều tự lập lịch lại `stimecmp`**: Lệnh `w_stimecmp(r_time() + 1000000)` chạy trên **mọi CPU** — vừa có tác dụng xóa cờ ngắt đang treo (vì `time < stimecmp` trở lại), vừa đảm bảo mỗi lõi đều tiếp tục có ngắt định kỳ để trưng dụng tiến trình đang chạy trên chính lõi đó.
3. **Giá trị trả về `2` kích hoạt `yield()`**: Tại cả `usertrap()` lẫn `kerneltrap()`, khi thấy `which_dev == 2` (và có tiến trình đang ở trạng thái `RUNNING`), nhân lập tức gọi **`yield()`** để nhường CPU cho bộ lập lịch chọn tiến trình khác.

### Hệ quả Sâu sắc của Ngắt Timer bên trong Nhân (In-Kernel Preemption)

Khác với một số hệ điều hành đơn giản chỉ cho phép ngắt khi đang ở user space, xv6 cho phép **ngắt thiết bị và thậm chí cả chuyển ngữ cảnh qua `yield()` xảy ra ngay khi CPU đang chạy mã trong nhân** (`kerneltrap`). Điều này mang lại thời gian đáp ứng nhanh ngay cả khi một tiến trình đang thực thi lời gọi hệ thống kéo dài (như đọc tệp lớn), nhưng kéo theo hai hệ quả sống còn mà mọi lập trình viên nhân phải khắc cốt ghi tâm:

1. **Bắt buộc lưu thanh ghi CSR (`sepc`, `sstatus`, `scause`) trước khi bật ngắt**: Trong `usertrap()`, nếu nhân bật lại ngắt (`intr_on()`) trước khi lưu `sepc` vào `p->trapframe->epc`, một ngắt định thời có thể ập đến, ghi đè `sepc` bằng địa chỉ bên trong nhân, rồi gọi `yield()` chuyển sang tiến trình khác — phá hủy vĩnh viễn địa chỉ quay về user space của tiến trình ban đầu!
2. **Di cư CPU bất ngờ (Unexpected CPU Migration)**: Một luồng nhân đang thực thi trên CPU 0 có thể bị ngắt timer ép gọi `yield()`, ngủ chờ, và lát sau được bộ lập lịch của **CPU 2** chọn chạy tiếp! Vì vậy, mã nhân không bao giờ được giả định rằng mình sẽ ở yên trên một CPU duy nhất khi ngắt đang bật (chính là lý do `mycpu()` yêu cầu tắt ngắt ở Chương 7).

---

## 5.7. Thế giới Thực: Programmed I/O vs DMA, Polling vs Interrupts, `ioctl` & Hệ Thời gian Thực

Phần cuối Chương 5 của nguyên tác đối chiếu trình điều khiển UART đơn giản của xv6 với các đánh đổi kỹ thuật của những hệ điều hành sản xuất quy mô lớn (Linux, BSD, Windows) — nơi **mã nguồn các trình điều khiển thiết bị thường lớn hơn cả phần lõi nhân cộng lại** (trên Linux hiện đại, thư mục `drivers/` chiếm trên 60% tổng số dòng mã của toàn bộ nhân!).

### 1. Programmed I/O (PIO) vs Direct Memory Access (DMA)

- **Programmed I/O (PIO)**: Trình điều khiển UART của xv6 đọc/ghi từng byte một bằng cách để CPU trực tiếp đọc/ghi thanh ghi `RHR`/`THR`. Cách này đơn giản nhưng đốt cháy chu kỳ CPU khi thông lượng lớn (ví dụ không thể dùng CPU đọc từng byte qua MMIO cho ổ NVMe 7 GB/s hay card mạng 100 Gbps!).
- **Direct Memory Access (DMA)**: Các thiết bị tốc độ cao (ổ đĩa VirtIO trong xv6, NVMe, NIC, GPU) sở hữu mạch DMA cho phép thiết bị **tự đọc và ghi trực tiếp vào RAM vật lý** mà không cần CPU can thiệp vào từng byte. Trình điều khiển chỉ cần chuẩn bị sẵn bộ đệm dữ liệu và bảng mô tả (descriptor ring) trong RAM, sau đó thực hiện **một lệnh ghi duy nhất vào thanh ghi MMIO** (gọi là *doorbell write*) để báo thiết bị tự lấy dữ liệu bằng DMA, rồi đi làm việc khác cho tới khi nhận ngắt hoàn tất.

### 2. Ngắt (Interrupts) vs Thăm dò (Polling) vs Gộp Ngắt (Interrupt Coalescing)

| Cơ chế | Nguyên lý hoạt động | Ưu điểm | Nhược điểm & Kịch bản phù hợp |
| :--- | :--- | :--- | :--- |
| **Ngắt thuần túy (Pure Interrupts)** | Thiết bị phát IRQ cho từng sự kiện hoàn tất | Không tốn CPU khi thiết bị rảnh; độ trễ đánh thức thấp khi tải nhẹ | Chi phí ngữ cảnh trap/save/restore cao; **bão ngắt (interrupt livelock)** khi lưu lượng đạt triệu gói/giây |
| **Gộp ngắt (Interrupt Coalescing)** | Phần cứng gom nhiều gói tin / yêu cầu xong thành **1 ngắt duy nhất** theo ngưỡng số lượng hoặc bộ đếm micro giây | Giảm mạnh tỷ lệ ngắt/giây, tăng thông lượng tổng | Tăng nhẹ độ trễ đuôi (tail latency) cho từng gói tin đơn lẻ |
| **Thăm dò (Polling)** | Tắt hẳn ngắt thiết bị; CPU liên tục kiểm tra thanh ghi / vòng hoàn tất trong RAM | Thông lượng tối đa, độ trễ cực thấp & ổn định (không có chi phí trap/cache pollution) | Đốt 100% lõi CPU ngay cả khi thiết bị hoàn toàn rảnh |
| **Lai động (Dynamic Hybrid)** | Tải thấp dùng ngắt; tải cao tự động tắt ngắt chuyển sang polling rồi bật lại khi hết việc | Kết hợp điểm mạnh của cả hai thế giới | Phức tạp hơn trong máy trạng thái tránh mất gói (vd. Linux NAPI) |

### 3. Giảm Sao chép Kép (Double Copy → Zero-Copy DMA)

Trong trình điều khiển UART của xv6, mỗi byte đầu vào bị sao chép **hai lần**: lần 1 từ thiết bị vào bộ đệm nhân `cons.buf`, lần 2 từ `cons.buf` vào bộ đệm không gian người dùng qua `copyout()`. Ở tốc độ bàn phím vài chục byte/giây, chi phí này bằng không; nhưng với luồng mạng 100 Gbps hoặc đọc ghi ổ lưu trữ nhiều GB/s, sao chép kép làm nghẽn băng thông RAM và xóa sạch L1/L2/L3 Cache. Các hệ điều hành hiện đại tìm cách **ghim trang bộ nhớ người dùng (page pinning)** và thiết lập DMA truyền trực tiếp giữa phần cứng và bộ đệm ứng dụng (*Zero-Copy I/O*, như `O_DIRECT`, `sendfile`, `MSG_ZEROCOPY`, `RDMA`).

### 4. Giao diện Điều khiển Thiết bị `ioctl`

Triết lý Unix biến thiết bị thành tệp tin (`read`/`write`), nhưng nhiều thuộc tính đặc thù phần cứng không thể biểu đạt qua luồng byte thuần túy — chẳng hạn bật/tắt chế độ đệm dòng (raw vs canonical mode trên TTY), đổi tốc độ baud, cấu hình chế độ hàng đợi card mạng hay đẩy khay đĩa. Unix bổ sung lời gọi hệ thống đa năng **`ioctl(fd, request, argp)`** (*I/O control*) như van thoát hiểm chuẩn hóa cho các thao tác điều khiển ngoài băng (out-of-band control).

### 5. Giới hạn Thời gian Thực (Hard & Soft Real-Time OS)

Các hệ thống an toàn tối trọng (*safety-critical*: điều khiển bay, túi khí ô tô, thiết bị y tế) yêu cầu **thời gian thực cứng (Hard Real-Time)** — bảo đảm toán học về thời gian đáp ứng tệ nhất (*WCET — Worst-Case Execution Time*). Xv6 hoàn toàn không phù hợp cho cả *hard real-time* lẫn *soft real-time* (như xử lý âm thanh độ trễ thấp) bởi hai lý do căn bản: bộ lập lịch xoay vòng (*round-robin*) không có độ ưu tiên thời hạn, và nhân xv6 có những đoạn đường thực thi tắt ngắt quá dài (như khi giữ spinlock hoặc vòng lặp `uartputc_sync`).

---

:::modern2026 Kiến trúc Ngắt & I/O Hiệu năng Cao năm 2026: MSI-X, Linux NAPI, VirtIO/NVMe Multi-Queue & Bảo vệ DMA bằng IOMMU | status=evolved
So với mô hình PLIC + UART PIO đơn hàng đợi trong xv6, tầng I/O và xử lý ngắt của các hệ điều hành máy chủ và điện toán đám mây năm 2026 (Linux 6.x, Windows Server, FreeBSD) đã tiến hóa vượt bậc qua bốn trụ cột kiến trúc nhằm phục vụ máy chủ hàng trăm lõi CPU, mạng 400–800 Gbps và ổ cứng NVMe triệu IOPS:

1. **Từ đường dây IRQ cố định / PLIC cổ điển sang MSI-X & RISC-V AIA (IMSIC + APLIC)**:
   - Trên bus PCIe hiện đại, các dây ngắt vật lý chia sẻ (INTx) và bộ định tuyến tập trung tắc nghẽn đã bị thay thế hoàn toàn bởi **MSI-X (Message Signaled Interrupts - Extended)**. Thiết bị phát ngắt bằng cách thực hiện một **giao dịch ghi DMA đặc biệt** vào địa chỉ bộ điều khiển ngắt của một lõi CPU đích cụ thể, hỗ trợ tới **2.048 vector ngắt độc lập** trên mỗi thiết bị — cho phép gắn chặt từng hàng đợi I/O vào đúng một lõi CPU (*IRQ Affinity / RSS*) mà không cần giao thức `claim/complete` tranh chấp toàn cục.
   - Riêng trên hệ sinh thái **RISC-V 2024–2026**, chuẩn **AIA (Advanced Interrupt Architecture)** bổ sung **IMSIC** (bộ điều khiển MSI cục bộ trên từng hart) và **APLIC**, đưa năng lực ngắt MSI trực tiếp tương đương x86 APIC/MSI-X và ARM GICv3/v4 ITS lên các chip RISC-V máy chủ.

2. **Linux NAPI, Busy Polling, XDP & DPDK — Vượt qua Giới hạn của Ngắt**:
   - Trong ngăn xếp mạng Linux, cơ chế **NAPI (New API)** hiện thực hóa hoàn hảo mô hình lai giữa ngắt và polling: khi gói đầu tiên tới, NIC bắn 1 ngắt nhẹ chỉ làm đúng việc **tắt ngắt NIC và đưa thiết bị vào danh sách thăm dò mềm (`NET_RX_SOFTIRQ`)**. Nhân sau đó xử lý theo lô (mặc định ngân sách `budget = 64` gói/lượt) mà không hứng thêm bất kỳ ngắt nào, kết hợp **Threaded NAPI** và **Adaptive IRQ Moderation (DIM)** tự tinh chỉnh độ gộp ngắt theo lưu lượng.
   - Ở ngưỡng 100–800 Gbps hoặc độ trễ micro giây, các khung như **XDP (eXpress Data Path)** xử lý gói tin ngay tại trình điều khiển trước cả khi cấp phát `sk_buff`, còn **DPDK / SPDK** đưa toàn bộ trình điều khiển lên user-space chạy **100% lockless polling** bỏ qua hoàn toàn ngắt phần cứng lẫn chuyển ngữ cảnh nhân.

3. **Kiến trúc Đa hàng đợi Khóa-trần (Multi-Queue Rings) của VirtIO & NVMe**:
   - Nếu `virtio_disk.c` của xv6 chỉ dùng một vòng mô tả duy nhất bảo vệ bởi khóa toàn cục `vdisk_lock` (gây tắc nghẽn nặng trên đa lõi), thì chuẩn **NVMe** và **VirtIO 1.2/1.3** hiện đại thiết kế hàng trăm cặp **Submission Queue (SQ) / Completion Queue (CQ)** độc lập — ánh xạ **1-đối-1 tới từng lõi CPU** (tầng **Linux `blk-mq`**). Mỗi lõi nộp yêu cầu vào hàng đợi riêng và nhận ngắt MSI-X riêng trên chính lõi đó, triệt tiêu hoàn toàn tranh chấp khóa liên lõi (*lock contention*) và hiệu ứng nảy dòng cache (*cache-line bouncing*).

4. **Cách ly & Ánh xạ Địa chỉ DMA bằng IOMMU (Intel VT-d, AMD-Vi, ARM SMMU, RISC-V IOMMU)**:
   - Một lỗ hổng chí mạng của DMA thô trong thiết kế cổ điển là thiết bị ngoại vi truy cập trực tiếp **địa chỉ vật lý toàn hệ thống**: một trình điều khiển lỗi hoặc thiết bị PCIe độc hại cắm vào cổng Thunderbolt/PCIe có thể dùng DMA đọc trộm khóa mã hóa hoặc ghi đè mã nhân!
   - Năm 2026, **IOMMU (Input–Output Memory Management Unit)** là lớp bảo vệ bắt buộc trên mọi máy chủ và máy trạm hiện đại (cũng như đặc tả **RISC-V IOMMU v1.0** đã hoàn tất chuẩn hóa). IOMMU đặt một **bảng trang I/O riêng (IOVA → Physical Address)** giữa thiết bị và RAM: thiết bị chỉ thấy và chỉ được phép DMA vào đúng các trang bộ nhớ mà nhân cấp phép tường minh. Ngoài chống tấn công DMA, IOMMU còn cho phép **VFIO / PCI Passthrough** (giao thẳng card mạng/GPU cho máy ảo hoặc trình điều khiển user-space an toàn mà không cần copy dữ liệu).
:::

---

## 5.8. Tóm tắt & Bài tập Thực hành (Exercises)

### Tóm tắt Kiến trúc Chương 5

| Thành phần | Tệp nguồn xv6 | Cơ chế cốt lõi | Bất biến & Lưu ý an toàn |
| :--- | :--- | :--- | :--- |
| **MMIO & UART 16550A** | `kernel/uart.c` | Thanh ghi 1 byte từ `0x10000000`, FIFO thu/phát, `uart_tx_buf[32]` | Dùng `volatile`, `uartputc_sync()` polling cho `panic()` |
| **Console Line Discipline** | `kernel/console.c` | Bộ đệm vòng `cons.buf[128]` với 3 chỉ số `r`, `w`, `e` | Phân tách `e` (biên tập) và `w` (đã chốt dòng) |
| **PLIC Dispatch** | `kernel/plic.c`, `kernel/trap.c` | `plic_claim()` → `uartintr()`/`virtio_disk_intr()` → `plic_complete()` | `claim` nguyên tử trên đa lõi; gateway chốt ngắt tới khi `complete` |
| **Timer Interrupts (Sstc)** | `kernel/start.c`, `kernel/trap.c` | Bật `menvcfg.STCE`, ghi `stimecmp`, `devintr()` trả về `2` | Chỉ hart 0 tăng `ticks`; mọi hart lập lịch `stimecmp` và gọi `yield()` |

### Phân tích Hướng dẫn Bài tập Chương 5 (Nguyên tác)

1. **Chuyển đổi `uart.c` sang chế độ Polling hoàn toàn (không dùng ngắt)**:
   - *Phân tích*: Tắt `IER` (không bật `IER_RX_ENABLE` và `IER_TX_ENABLE`) và không đăng ký `UART0_IRQ` trên PLIC. Với đầu ra, `uartputc()` thay bằng vòng chờ bận kiểm tra `LSR_TX_IDLE` rồi ghi thẳng `THR` (tương tự `uartputc_sync()`). Với đầu vào, vì không có `uartintr()` gọi `consoleintr()`, cần một cơ chế thăm dò định kỳ (ví dụ gọi `uartgetc()` trong `clockintr()` hoặc trong vòng lặp chờ của `consoleread()` kết hợp `yield()` để không treo CPU) nhằm rút ký tự từ `RHR` đẩy lên `consoleintr()`. Bài tập này giúp thấy trực tiếp cái giá về độ trễ và CPU của polling thuần so với ngắt.
2. **Viết trình điều khiển card mạng Ethernet (ví dụ Intel E1000 trên QEMU)**:
   - *Phân tích*: Khác với UART dùng PIO từng byte, trình điều khiển E1000 yêu cầu cấp phát **vòng bộ mô tả DMA thu (`rx_ring`) và phát (`tx_ring`)** căn chỉnh theo trang trong RAM, lập trình các thanh ghi MMIO (`RDBAL`, `TDBAL`, `RDH/RDT`, `TDH/TDT`), kích hoạt ngắt qua PLIC, và phối hợp khóa bảo vệ vòng mô tả giữa top-half (`e1000_transmit`) với bottom-half (`e1000_intr`). Đây chính là bài lab *Networking* kinh điển trong khóa MIT 6.1810!
