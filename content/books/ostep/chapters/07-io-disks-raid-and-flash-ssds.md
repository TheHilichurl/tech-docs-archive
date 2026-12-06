# Chương 7: Thiết bị I/O, Đĩa Từ, Kiến trúc RAID & Nội tại Flash/NVMe SSD

Bước sang Trụ cột thứ ba của *Operating Systems: Three Easy Pieces (OSTEP)* — **Lưu trữ Bền vững (Persistence)** — chúng ta rời khỏi thế giới bộ nhớ bay hơi (*volatile*) của thanh ghi và DRAM để đối diện với một yêu cầu sống còn khác: **làm thế nào lưu giữ dữ liệu an toàn, bền bỉ vượt qua mất điện và sự cố phần cứng, với dung lượng khổng lồ và tốc độ cao nhất có thể?**

Trước khi xây dựng bất kỳ hệ thống tệp (*file system*) nào ở Chương 8, một kỹ sư hệ thống bắt buộc phải thấu hiểu sâu sắc tầng phần cứng nằm bên dưới. Chương 7 giải phẫu trọn vẹn bốn chương phần cứng lưu trữ kinh điển trong OSTEP: **`file-devices`** (Chương 36 — Kiến trúc I/O, Polling vs Interrupts, DMA, MMIO vs Port I/O & Device Driver), **`file-disks`** (Chương 37 — Hình học đĩa từ HDD, toán học độ trễ & lập lịch đĩa), **`file-raid`** (Chương 38 — Kiến trúc mảng đĩa dự phòng RAID-0/1/4/5 & bài toán *Small-Write*), và **`file-ssd`** (Chương 44 — Vật lý NAND Flash, lớp dịch FTL, khuếch đại ghi, thu gom rác & cân bằng mòn), kèm góc nhìn cập nhật 2026 về PCIe Gen5 NVMe, ZNS và Erasure Coding.

---

## 7.1. Kiến trúc Hệ thống I/O & Giao tiếp Thiết bị (`file-devices`)

### Phân cấp Bus Hệ thống: Quy luật của Vật lý và Chi phí

Một máy tính không cắm trực tiếp tất cả các thiết bị vào cùng một đường truyền duy nhất mà tổ chức thành **hệ thống phân cấp bus (hierarchical bus architecture)**:

```text
                        ┌─────────────┐         ┌─────────────┐
                        │     CPU     │═════════│  Main RAM   │  <── Memory Bus (ngắn nhất,
                        └──────┬──────┘         └─────────────┘      băng thông cao nhất)
                               │ PCIe (x16)
                     ┌─────────┴─────────┐
                     │ Graphics / GPU    │  <── Thiết bị tốc độ siêu cao nối thẳng CPU
                     └───────────────────┘
                               │ DMI / Interconnect
                        ┌──────┴──────┐
                        │  I/O Chip   │  <── Cầu nối I/O (Chipset)
                        └─┬────┬────┬─┘
              ┌───────────┘    │    └───────────────┐
              ▼ PCIe           ▼ SATA/eSATA         ▼ USB
      ┌──────────────┐   ┌───────────────┐   ┌──────────────┐
      │ NIC / NVMe   │   │  HDD / RAID   │   │ Keyboard /   │
      │ SSD tốc độ   │   │  Arrays       │   │ Mouse        │
      └──────────────┘   └───────────────┘   └──────────────┘
```

Tại sao phải phân cấp như vậy? Câu trả lời nằm ở **vật lý điện từ và chi phí kỹ thuật**: đường bus càng nhanh thì càng phải **ngắn** (để hạn chế nhiễu tín hiệu, suy hao và độ lệch pha đồng hồ), dẫn đến chỉ cắm được rất ít thiết bị gần CPU (như DRAM và GPU). Ngược lại, các bus ngoại vi (*peripheral bus* như SATA, SCSI, USB) nằm xa CPU hơn, chạy chậm hơn nhưng rẻ và cho phép gắn hàng loạt thiết bị chậm.

### Thiết bị Chuẩn tắc (Canonical Device) & Giao thức 4 Bước

Mọi thiết bị phần cứng (từ ổ cứng đến bộ điều khiển RAID chạy hàng trăm nghìn dòng firmware) đều gồm hai phần tách biệt: **Giao diện phần cứng (Hardware Interface)** phơi bày tập thanh ghi điều khiển và **Nội tại thiết bị (Internals)** gồm vi điều khiển (micro-controller), bộ nhớ SRAM/DRAM và các chip chuyên dụng.

Giao diện tối giản của một thiết bị chuẩn tắc gồm đúng 3 thanh ghi: **`STATUS`** (đọc trạng thái rảnh/bận), **`COMMAND`** (ra lệnh thực thi) và **`DATA`** (truyền/nhận dữ liệu). Giao thức điều khiển sơ khai nhất từ HĐH diễn ra qua 4 bước:

```text
1. while (STATUS == BUSY) ;            // Bước 1: Thăm dò (Polling) chờ thiết bị rảnh
2. Write data to DATA register         // Bước 2: CPU tự đẩy dữ liệu (Programmed I/O — PIO)
3. Write command to COMMAND register   // Bước 3: Phát lệnh khởi chạy thiết bị
4. while (STATUS == BUSY) ;            // Bước 4: Tiếp tục Polling chờ thiết bị hoàn tất
```

Giao thức này hoạt động nhưng bộc lộ **hai điểm nghẽn nghiêm trọng tiêu tốn CPU**: *Polling* ở Bước 1 & 4 và *Programmed I/O (PIO)* ở Bước 2.

### 1. Polling vs Ngắt Phần cứng (Interrupts)

Khi sử dụng **Polling**, trong suốt hàng mili-giây chờ đĩa quay, CPU chỉ lặp đi lặp lại lệnh đọc thanh ghi `STATUS` (ký hiệu `p`) mà không làm được việc gì hữu ích. **Ngắt phần cứng (Hardware Interrupt)** giải phóng CPU khỏi vòng lặp vô ích đó: HĐH gửi lệnh I/O, đưa Tiến trình 1 vào trạng thái ngủ (*blocked*), rồi lập lịch cho **Tiến trình 2** chạy trên CPU. Khi đĩa xong việc, nó phát tín hiệu ngắt ép CPU nhảy vào **Trình phục vụ Ngắt (ISR — Interrupt Service Routine)** trong nhân để hoàn tất yêu cầu và đánh thức Tiến trình 1:

```text
  [Dùng Polling — CPU bị lãng phí hoàn toàn khi đĩa làm việc]
  CPU :  1  1  1  1  1  p  p  p  p  p  1  1  1  1  1
  Disk:                 [=== I/O ===]

  [Dùng Interrupt — Chồng lấn tính toán (Tiến trình 2) với I/O của Tiến trình 1]
  CPU :  1  1  1  1  1  2  2  2  2  2  1  1  1  1  1
  Disk:                 [=== I/O ===] ↑ (Interrupt đánh thức P1!)
```

**Tuy nhiên, Interrupt KHÔNG phải lúc nào cũng thắng Polling!** OSTEP nhấn mạnh ba kịch bản thực tế quan trọng:
1. **Thiết bị cực nhanh (Fast Devices)**: Nếu thiết bị hoàn tất chỉ trong vài micro-giây (như NVMe SSD thế hệ mới), chi phí lưu ngữ cảnh, chuyển sang tiến trình khác, nhảy vào ISR và quay lại còn **đắt hơn** vài vòng *polling* ngắn! Giải pháp tối ưu cho thiết bị tốc độ biến thiên là **Hybrid (Two-Phase)**: thăm dò một khoảng ngắn trước, nếu chưa xong mới ngủ chờ ngắt.
2. **Bão Ngắt & Receive Livelock (Mogul & Ramakrishnan, 1996)**: Khi máy chủ web hứng bão gói tin mạng, nếu mỗi gói tin đều phát một ngắt, CPU sẽ dành **100% thời gian chỉ để chạy ISR** mà tiến trình web ở User Space không bao giờ được chạy để xử lý yêu cầu → hệ thống rơi vào **Receive Livelock**! Lúc này nhân phải chuyển sang **chế độ polling có kiểm soát** (chính là nguyên lý của **Linux NAPI**).
3. **Gom Ngắt (Interrupt Coalescing)**: Thiết bị cố tình nán lại một khoảng thời gian ngắn trước khi bắn ngắt để gom nhiều yêu cầu vừa hoàn tất vào **một ngắt duy nhất** — giảm mạnh chi phí CPU nhưng đánh đổi bằng tăng nhẹ độ trễ cho từng yêu cầu đơn lẻ.

### 2. Programmed I/O (PIO) vs DMA (Direct Memory Access)

Ngay cả khi có ngắt, ở Bước 2 của giao thức chuẩn tắc, **PIO** vẫn bắt CPU tự tay sao chép từng từ dữ liệu (`c`) từ RAM sang thanh ghi `DATA` của thiết bị (ví dụ 1.024 lần ghi cho một khối 4 KB) trước khi thiết bị bắt đầu làm việc.

Giải pháp là **Truy cập Bộ nhớ Trực tiếp (DMA — Direct Memory Access)**: một bộ máy phần cứng chuyên biệt có khả năng tự luân chuyển dữ liệu thẳng giữa RAM và thiết bị mà **không cần CPU nhúng tay**. HĐH chỉ cần lập trình cho DMA Engine ba tham số (địa chỉ đầu trong RAM, kích thước byte, thiết bị đích) rồi lập tức chuyển sang chạy Tiến trình 2; khi DMA sao chép xong và đĩa ghi xong, ngắt báo hoàn tất sẽ đánh thức Tiến trình 1:

```text
  [PIO — CPU tốn chu kỳ tự chép dữ liệu 'c']
  CPU :  1  1  1  1  c  c  c  2  2  2  2  1  1
  Disk:                       [=== I/O ===]

  [DMA — CPU rảnh ngay lập tức để chạy Tiến trình 2 song song với quá trình copy]
  CPU :  1  1  1  1  2  2  2  2  2  2  2  1  1
  DMA :              c  c  c
  Disk:                       [=== I/O ===]
```

### 3. Hai Phương thức Giao tiếp Thanh ghi: Port I/O vs MMIO

Làm sao CPU thực sự đọc/ghi thanh ghi của thiết bị? Có hai cơ chế phần cứng song hành trong lịch sử:
- **Lệnh I/O Tường minh (Port-Mapped I/O)**: Kiến trúc cung cấp các lệnh máy đặc quyền riêng biệt — tiêu biểu là lệnh `in` và `out` trên x86 (`inb`, `outb`, `insl`, `outsl`) thao tác trên một không gian **cổng I/O (I/O ports)** tách biệt với RAM. Ví dụ trình điều khiển đĩa IDE kinh điển của xv6 (`ide.c`, Hình 36.6) ghi số sector và địa chỉ LBA 28-bit vào các cổng `0x1F2`–`0x1F6`, ra lệnh đọc/ghi ở cổng `0x1F7`, và đẩy/nhận 512 byte dữ liệu qua cổng `0x1F0`. Vì các lệnh này là **đặc quyền (privileged)**, chỉ nhân HĐH mới được phép gọi nhằm ngăn tiến trình người dùng chiếm đoạt phần cứng.
- **I/O Ánh xạ Bộ nhớ (Memory-Mapped I/O — MMIO)**: Phần cứng ánh xạ trực tiếp thanh ghi thiết bị vào một dải địa chỉ trong không gian địa chỉ vật lý. Nhân chỉ cần dùng các lệnh **`load` và `store`** thông thường (qua con trỏ `volatile`), còn phần cứng bus sẽ tự định tuyến truy cập đó tới thiết bị thay vì RAM. MMIO không đòi hỏi bổ sung lệnh máy riêng và là chuẩn mực áp đảo trên các kiến trúc RISC hiện đại (ARM64, RISC-V) cũng như toàn bộ thiết bị PCIe/NVMe ngày nay.

### 4. Trình điều khiển Thiết bị (Device Driver) & Ngăn xếp Lưu trữ

Để giữ cho Hệ thống tệp (File System) và phần lớn nhân HĐH **độc lập với phần cứng (device-neutral)**, nhân đóng gói toàn bộ chi tiết đặc thù của từng giao thức phần cứng vào một tầng phần mềm thấp nhất gọi là **Trình điều khiển Thiết bị (Device Driver)**:

```text
  [User Space]    Application ───(POSIX: open, read, write)───┐   ┌── Raw Interface (fsck, mkfs)
  ────────────────────────────────────────────────────────────┼───┼─────────────────────────────
  [Kernel Space]                       File System            │   │
                                           │                  ▼   ▼
                                  Generic Block Layer  (Giao diện khối trừu tượng chung)
                                           │
                          Device Drivers [NVMe, SCSI, SATA/ATA, USB...]
```

Cái giá của tính đóng gói này có hai mặt trái rõ rệt mà OSTEP chỉ ra:
1. **Mẫu số chung thấp nhất (Lowest Common Denominator)**: Các thiết bị cao cấp như SCSI có hệ thống mã lỗi chẩn đoán cực kỳ chi tiết, nhưng khi đi qua tầng khối chung (*Generic Block Layer*) để thống nhất với ổ ATA đơn giản, mọi lỗi đều bị nén lại thành một mã duy nhất mờ mịt là **`EIO`** (Gunawi et al., FAST '08).
2. **Điểm yếu Độ tin cậy của Nhân**: Device Driver chiếm tới **hơn 70% tổng số dòng mã của nhân Linux** và có tỷ lệ lỗi cao gấp **7 lần** so với mã nhân cốt lõi (Chou et al., SOSP '01), trở thành nguyên nhân hàng đầu gây sập nhân (*kernel panic / BSOD*).

---

## 7.2. Nội tại Đĩa Từ Cơ học — HDD (`file-disks`)

### Giao diện, Tính Nguyên tử 512-Byte & "Hợp đồng Bất thành văn"

Bên ngoài, một đĩa từ cứng (HDD) phơi bày giao diện cực kỳ giản dị: một mảng tuyến tính gồm $n$ **sector** (mỗi sector chuẩn **512 byte**, hoặc 4 KB trên chuẩn *Advanced Format*), đánh số địa chỉ khối logic (*LBA*) từ `0` đến `n - 1`.

Dù hệ thống tệp thường đọc/ghi theo đơn vị khối 4 KB (8 sector), nhà sản xuất đĩa chỉ cam kết **tính nguyên tử (atomicity) ở mức duy nhất 1 sector 512 byte**. Nếu mất điện đột ngột giữa một thao tác ghi 4 KB, có khả năng 3 sector đầu đã ghi dữ liệu mới còn 5 sector sau vẫn giữ dữ liệu cũ — hiện tượng gọi là **ghi rách (torn write)**, đặt nền móng cho toàn bộ bài toán nhất quán sau sự cố ở Chương 8.

Bên cạnh giao diện tường minh, đĩa từ vận hành theo một **"hợp đồng bất thành văn" (unwritten contract)** (Schlosser & Ganger, 2004): truy cập hai khối có địa chỉ gần nhau nhanh hơn rất nhiều so với hai khối cách xa nhau, và **đọc/ghi tuần tự (sequential) nhanh gấp hàng trăm lần so với ngẫu nhiên (random)**.

### Hình học Cơ khí & Ba Thành phần Độ trễ I/O

Một ổ đĩa từ gồm nhiều **đĩa tròn phủ từ tính (platters)** (mỗi đĩa có 2 bề mặt *surfaces*) gắn chung trên một **trục quay (spindle)** xoay liên tục ở vận tốc góc không đổi (thường **7.200 RPM đến 15.000 RPM**). Dữ liệu trên mỗi bề mặt được xếp thành hàng chục nghìn vòng tròn đồng tâm gọi là **rãnh (tracks)**. Một **cánh tay cơ khí (disk arm)** mang theo các **đầu đọc/ghi (disk heads — 1 đầu/bề mặt)** dịch chuyển ra vào để định vị đúng rãnh.

Tổng thời gian phục vụ một yêu cầu I/O trên đĩa từ là tổng của **ba thành phần vật lý**:
$$T_{\text{I/O}} = T_{\text{seek}} + T_{\text{rotation}} + T_{\text{transfer}}$$
Và **tốc độ I/O hiệu dụng (effective I/O rate)** được xác định bởi:
$$R_{\text{I/O}} = \frac{\text{Size}_{\text{Transfer}}}{T_{\text{I/O}}}$$

1. **Thời gian Tìm rãnh ($T_{\text{seek}}$)**: Thời gian dịch chuyển cánh tay từ track hiện tại sang track đích, gồm 4 pha vật lý: *tăng tốc (acceleration)* → *trượt tốc độ tối đa (coasting)* → *giảm tốc (deceleration)* → *ổn định đầu đọc (settling — tốn riêng 0,5 đến 2 ms)*.
   - **Chứng minh tích phân khoảng cách seek trung bình bằng $\frac{1}{3}$ toàn bề mặt**: Với $N$ track đánh số từ $0$ đến $N$, trung bình khoảng cách $|x - y|$ trên mọi cặp $(x, y) \in [0, N]^2$ là:
     $$\bar{d} = \frac{1}{N^2}\int_0^N \int_0^N |x - y|\,dy\,dx = \frac{1}{N^2}\int_0^N \left(x^2 - Nx + \frac{N^2}{2}\right)dx = \frac{N^3/3}{N^2} = \frac{N}{3}$$
2. **Độ trễ Quay ($T_{\text{rotation}}$)**: Thời gian chờ sector đích xoay tới đúng bên dưới đầu đọc. Dùng phân tích thứ nguyên (*dimensional analysis*): một đĩa quay 10.000 RPM có chu kỳ quay trọn vòng $R = \frac{60.000\text{ ms}}{10.000} = 6\text{ ms}$, nên độ trễ quay trung bình bằng nửa vòng: $T_{\text{rotation}} = \frac{R}{2} = 3\text{ ms}$. Với đĩa 15.000 RPM, $R = 4\text{ ms}$ và $T_{\text{rotation}} = 2\text{ ms}$; với đĩa 7.200 RPM, $R \approx 8{,}33\text{ ms}$ và $T_{\text{rotation}} \approx 4{,}17\text{ ms}$.
3. **Thời gian Truyền dữ liệu ($T_{\text{transfer}}$)**: Thời gian sector đi qua dưới đầu đọc để đọc/ghi bit từ tính, bằng kích thước truyền chia cho băng thông bề mặt đĩa.

**Các tinh chỉnh hình học thực tế**:
- **Độ lệch Rãnh (Track Skew)**: Khi đọc tuần tự vượt ranh giới từ track này sang track kế tiếp (ví dụ từ sector 11 sang sector 12), đầu đọc mất một khoảng thời gian ngắn để dịch sang rãnh kế. Nhà sản xuất cố tình **đặt lệch vị trí sector đầu của rãnh kế đi 2–3 sector** để khi đầu đọc vừa ổn định thì sector kế tiếp vừa kịp xoay tới — tránh phải chờ mất nguyên một vòng quay!
- **Đĩa Đa vùng (Multi-Zoned Disks)**: Vì các track phía ngoài có chu vi lớn hơn nhiều so với track phía trong, đĩa được chia thành nhiều vùng (*zones*); các vùng ngoài chứa nhiều sector/track hơn và cho băng thông truyền cao hơn rõ rệt.
- **Bộ đệm Rãnh (Track Buffer / Disk Cache — 8 đến 16+ MB)**: Bộ nhớ DRAM tích hợp ngay trên ổ đĩa giúp đọc trước nguyên cả track. Khi ghi, ổ đĩa có hai chế độ: **Write-Through** (chỉ báo hoàn tất sau khi đã ghi thực sự lên mặt đĩa từ) và **Write-Back Caching / Immediate Reporting** (báo hoàn tất ngay khi dữ liệu vừa vào DRAM của ổ đĩa — tăng tốc ảo nhưng cực kỳ nguy hiểm cho thứ tự ghi khi mất điện!).

### Chênh lệch Chấn động giữa Tải Ngẫu nhiên và Tuần tự

OSTEP so sánh định lượng hai ổ đĩa Seagate tiêu biểu (Hình 37.5 & 37.6): **Cheetah 15K.5** (SCSI hiệu năng cao: 15.000 RPM, $T_{\text{seek}} = 4\text{ ms}$, $T_{\text{rot}} = 2\text{ ms}$, max transfer 125 MB/s) và **Barracuda** (SATA dung lượng lớn: 7.200 RPM, $T_{\text{seek}} = 9\text{ ms}$, $T_{\text{rot}} \approx 4{,}17\text{ ms}$, max transfer 105 MB/s):

| Kịch bản Tải | Seagate Cheetah 15K.5 (SCSI) | Seagate Barracuda (SATA) | Nhận xét Kỹ thuật |
| :--- | :---: | :---: | :--- |
| **Đọc Ngẫu nhiên 4 KB** | $T_{\text{I/O}} \approx 6{,}03\text{ ms} \implies$ **`0,66 MB/s`** | $T_{\text{I/O}} \approx 13{,}2\text{ ms} \implies$ **`0,31 MB/s`** | 99,5% thời gian bị đốt vào định vị cơ khí! |
| **Đọc Tuần tự 100 MB** | $T_{\text{I/O}} \approx 806\text{ ms} \implies$ **`125 MB/s`** | $T_{\text{I/O}} \approx 963\text{ ms} \implies$ **`105 MB/s`** | Chi phí seek + rotation chỉ trả 1 lần duy nhất |
| **Tỷ lệ Tuần tự / Ngẫu nhiên** | **~190×** | **~338×** | Mệnh lệnh thiết kế: *luôn gom I/O đĩa thành tuần tự!* |

### Thuật toán Lập lịch Đĩa (Disk Scheduling)

Khác với lập lịch CPU (không biết trước thời gian chạy của tiến trình), bộ lập lịch đĩa có thể ước lượng tốt chi phí từng yêu cầu để áp dụng nguyên lý **SJF (Shortest Job First)**:

1. **SSTF (Shortest Seek Time First) / NBF (Nearest-Block-First)**: Chọn yêu cầu trên track gần vị trí đầu đọc hiện tại nhất (vì HĐH không biết chính xác hình học vật lý, nó xấp xỉ bằng địa chỉ khối gần nhất — NBF). **Nhược điểm chí tử**: dễ gây **bỏ đói (starvation)** cho các track xa nếu dòng yêu cầu liên tục đổ về track gần đầu đọc.
2. **Thuật toán Thang máy — Elevator (SCAN / F-SCAN / C-SCAN)**: Đầu đọc quét tuần tự qua lại từ rãnh ngoài vào rãnh trong (một lượt gọi là *sweep*) giống thang máy đi hết một chiều rồi mới đổi hướng, **triệt tiêu hoàn toàn starvation**.
   - **F-SCAN**: Đóng băng hàng đợi hiện tại trong suốt lượt quét; các yêu cầu mới đến bị đẩy sang lượt sau để tránh bỏ đói yêu cầu ở cuối hành trình.
   - **C-SCAN (Circular SCAN)**: Chỉ phục vụ theo một chiều cố định (ngoài → trong) rồi quay về đầu rãnh ngoài — công bằng hơn cho các track rìa (vì SCAN hai chiều đi qua vùng giữa 2 lần trước khi quay lại vùng rìa).
3. **SPTF / SATF (Shortest Positioning / Access Time First)**: Cả SSTF lẫn SCAN đều có điểm mù là **phớt lờ độ trễ quay ($T_{\text{rotation}}$)**. Xét ví dụ Hình 37.8 (đầu đọc đang ở sector 30 trên track trong, có hai yêu cầu là sector 16 ở track giữa và sector 8 ở track ngoài): nếu $T_{\text{seek}}$ nhanh hơn $T_{\text{rotation}}$, dịch xa hơn ra track ngoài để hứng đúng sector 8 sắp xoay tới lại **nhanh hơn** dịch ngắn sang track giữa rồi phải chờ gần trọn vòng quay cho sector 16! Do chỉ firmware bên trong ổ đĩa mới biết chính xác góc quay hiện tại, trên hệ thống hiện đại HĐH chỉ thực hiện **gộp I/O (I/O merging)** (gộp block 33 và 34 thành 1 yêu cầu) và gửi lô ~16–32 yêu cầu xuống cho **bộ lập lịch SPTF nội bộ của đĩa** (qua NCQ/TCQ).
4. **Lập lịch Tiên đoán (Anticipatory Disk Scheduling — Iyer & Druschel, SOSP '01)**: Đôi khi thay vì *work-conserving* (có yêu cầu nào bắn ngay xuống đĩa), chiến lược *non-work-conserving* cố tình **đợi vài mili-giây** sau khi hoàn tất 1 yêu cầu đọc đồng bộ — vì xác suất rất cao cùng tiến trình đó sắp gửi tiếp yêu cầu đọc khối liền kề tuần tự, tránh nhảy đầu đọc sang phục vụ tiến trình khác làm hỏng tính tuần tự!

---

## 7.3. Kiến trúc Mảng Đĩa Dự phòng — RAID (`file-raid`)

Để biến nhiều ổ đĩa rẻ tiền thành một hệ thống lưu trữ duy nhất **lớn hơn, nhanh hơn và tin cậy hơn** mà **trong suốt hoàn toàn (transparent)** với hệ điều hành phía trên, David Patterson, Garth Gibson và Randy Katz (UC Berkeley, 1988) đã đề xuất kiến trúc **RAID (Redundant Arrays of Inexpensive Disks)**.

Trong phân tích cơ bản của OSTEP (Chương 38), ta giả định **mô hình lỗi dừng hẳn (Fail-Stop Fault Model)**: một đĩa chỉ có 2 trạng thái *hoạt động bình thường* hoặc *chết hoàn toàn và được phát hiện ngay* (các lỗi âm thầm tinh vi hơn sẽ được giải phẫu ở Chương 8). Ta xét mảng gồm **$N$ đĩa**, mỗi đĩa dung lượng **$B$ khối**, băng thông tuần tự **$S$ MB/s**, băng thông ngẫu nhiên **$R$ MB/s** ($S \gg R$; ví dụ tính trong OSTEP: 10 MB tuần tự đạt $S = 47{,}62\text{ MB/s}$ trong khi 10 KB ngẫu nhiên chỉ đạt $R = 0{,}981\text{ MB/s}$, tỷ lệ $S/R \approx 50$), và độ trễ đơn lẻ 1 đĩa là **$T$**.

### 1. RAID-0: Chia dải (Striping — Không Dự phòng)

Phân bổ các khối logic tuần hoàn (*round-robin*) qua tất cả $N$ đĩa; một hàng khối trải ngang qua cả $N$ đĩa gọi là một **dải (stripe)**. Với kích thước mảng con (*chunk size*) bằng 1 khối, ánh xạ khối logic $A$ cực kỳ đơn giản:
$$\text{Disk} = A \bmod N, \qquad \text{Offset} = \lfloor A / N \rfloor$$
- **Đánh đổi Chunk Size**: Chunk nhỏ (4 KB) tối đa hóa tính song song cho một tệp đơn lẻ nhưng kéo dài độ trễ định vị (bằng cực đại định vị của tất cả các đĩa tham gia); chunk lớn (64 KB–256 KB) giảm song song trong 1 tệp nhưng giảm chi phí định vị và tối ưu cho nhiều yêu cầu đồng thời.
- **Đánh giá**: Dung lượng tối đa $N \cdot B$, thông lượng đạt trần lý thuyết $N \cdot S$ (tuần tự) và $N \cdot R$ (ngẫu nhiên), nhưng độ tin cậy bằng **0** (hỏng bất kỳ 1 đĩa nào là mất trắng toàn mảng!).

### 2. RAID-1: Nhân bản Gương (Mirroring — RAID-10 vs RAID-01)

Lưu **2 bản sao giống hệt nhau** của mỗi khối trên hai đĩa vật lý khác nhau (trải dải trên các cặp gương gọi là **RAID-10 / RAID 1+0**, ngược với nhân gương hai mảng RAID-0 gọi là **RAID-01**).
- **Dung lượng**: Tốn gấp đôi chi phí → chỉ còn $\frac{N}{2} \cdot B$.
- **Độ tin cậy**: Chắc chắn chịu được **1 đĩa hỏng** (may mắn tối đa chịu được $N/2$ đĩa hỏng nếu mỗi cặp chỉ hỏng đúng 1 đĩa).
- **Hiệu năng**: Đọc ngẫu nhiên phân tải đều trên tất cả $N$ đĩa → đạt trọn vẹn **$N \cdot R$**! Ghi ngẫu nhiên và ghi tuần tự mỗi lần phải ghi 2 bản sao → giảm một nửa còn **$\frac{N}{2} \cdot R$** và **$\frac{N}{2} \cdot S$**. Đáng ngạc nhiên là **đọc tuần tự ngây thơ cũng chỉ đạt $\frac{N}{2} \cdot S$** (xem hộp Giải phẫu bên dưới!).
- **Bài toán Cập nhật Nhất quán (RAID Consistent-Update Problem)**: Nếu mất điện đúng lúc RAID-1 đã ghi xong bản sao mới lên Disk 0 nhưng chưa kịp ghi lên Disk 1, hai bản gương sẽ lệch dữ liệu vĩnh viễn! Các bộ điều khiển RAID phần cứng khắc phục bằng một **Write-Ahead Log lưu trong NVRAM có pin dự phòng (battery-backed RAM)** ghi nhận ý định cập nhật trước khi đẩy xuống cả hai đĩa.

### 3. RAID-4: Tiết kiệm Dung lượng bằng Khối Chẵn lẻ (Dedicated Parity) & Bài toán Ghi nhỏ

Thay vì mất 50% dung lượng như RAID-1, RAID-4 dùng **$N - 1$ đĩa chứa dữ liệu** và đúng **1 đĩa chuyên dụng chứa khối chẵn lẻ (Parity)** được tính bằng phép **`XOR` ($\oplus$) theo từng bit** trên toàn bộ dải:
$$P = D_0 \oplus D_1 \oplus \dots \oplus D_{N-2}$$
Bất biến cốt lõi: **tổng số bit `1` tại mọi vị trí bit trên cả dải (gồm cả bit Parity) luôn là số chẵn**. Nếu bất kỳ 1 đĩa nào chết (vd. mất $D_2$), ta chỉ cần đọc toàn bộ các đĩa còn sống kể cả $P$ rồi `XOR` lại để khôi phục chính xác 100% dữ liệu $D_2$!
- **Dung lượng & Độ tin cậy**: $(N - 1) \cdot B$ (hiệu suất dung lượng cực cao khi $N$ lớn!); chịu được **1 đĩa hỏng**.
- **Đọc/Ghi Tuần tự**: Đọc tuần tự đạt $(N - 1) \cdot S$. Khi ghi nguyên cả một dải đầy đủ (**Full-Stripe Write**), RAID-4 tính luôn $P$ mới ngay trên RAM rồi ghi song song tất cả $N$ đĩa → thông lượng ghi tuần tự cũng đạt trọn vẹn **$(N - 1) \cdot S$**!
- **Ghi Ngẫu nhiên Nhỏ & Bài toán Small-Write Problem**: Khi chỉ ghi đè **1 khối duy nhất** $C_{\text{new}}$ (thay cho $C_{\text{old}}$), ta phải cập nhật cả $P_{\text{old}} \to P_{\text{new}}$. Có hai cách:
  1. *Additive Parity*: Đọc toàn bộ $N - 2$ khối dữ liệu khác trong dải, XOR với $C_{\text{new}}$ để ra $P_{\text{new}}$ → quá tốn đọc khi $N$ lớn!
  2. *Subtractive Parity*: Chỉ đọc đúng 2 khối cũ ($C_{\text{old}}$ và $P_{\text{old}}$), tính:
     $$P_{\text{new}} = (C_{\text{old}} \oplus C_{\text{new}}) \oplus P_{\text{old}}$$
     rồi ghi song song 2 khối mới ($C_{\text{new}}$ và $P_{\text{new}}$) → tổng cộng **4 thao tác I/O vật lý (2 đọc + 2 ghi)** cho mỗi 1 thao tác ghi logic!
  - **Thảm họa nút cổ chai của RAID-4**: Vì **mọi khối Parity đều nằm trên cùng một đĩa duy nhất (Disk $N-1$)**, hai lệnh ghi nhỏ vào hai dải hoàn toàn độc lập (vd. khối 4 trên Disk 0 và khối 13 trên Disk 1) vẫn **đụng độ trực diện trên đĩa Parity duy nhất**! Đĩa Parity phải làm 2 I/O (1 đọc + 1 ghi) cho từng lệnh ghi nhỏ, **tuần tự hóa 100% mọi lệnh ghi nhỏ** → thông lượng ghi ngẫu nhiên của cả hệ thống kẹt cứng ở **$\frac{1}{2}R$ MB/s** dù bạn có gắn 4 hay 40 đĩa!

### 4. RAID-5: Xoay Vòng Parity (Rotating Parity)

RAID-5 giữ nguyên toán học XOR của RAID-4 nhưng **xoay vòng vị trí đĩa chứa khối Parity qua lần lượt tất cả $N$ đĩa theo từng dải** (Hình 38.7):

```text
  Disk 0    Disk 1    Disk 2    Disk 3    Disk 4
  ──────    ──────    ──────    ──────    ──────
    0         1         2         3        [P0]
    5         6         7        [P1]       4
   10        11       [P2]        8         9
   15       [P3]       12        13        14
  [P4]       16        17        18        19
```

Nhờ xóa bỏ nút cổ chai đĩa Parity cố định, hai lệnh ghi nhỏ vào khối `1` (Disk 1 + Parity Disk 4) và khối `10` (Disk 0 + Parity Disk 2) giờ đây **chạy hoàn toàn song song**!
- **Đọc ngẫu nhiên**: Dữ liệu rải trên cả $N$ đĩa → tăng lên **$N \cdot R$**.
- **Ghi ngẫu nhiên**: Vì tất cả $N$ đĩa đều tham gia song song nhưng mỗi ghi logic vẫn tốn **4 I/O vật lý** (2 đọc + 2 ghi), thông lượng tăng vọt lên **$\frac{N}{4} \cdot R$** — mở rộng tuyến tính theo số đĩa $N$! Vì RAID-5 vượt trội hoàn toàn RAID-4 ở hầu hết mọi mặt (trừ các hệ thống đặc thù như NetApp WAFL chỉ ghi *full-stripe*), RAID-5 đã thay thế gần như hoàn toàn RAID-4.

### Bảng So sánh Toàn diện RAID-0, RAID-1, RAID-4 & RAID-5 (Hình 38.8 OSTEP)

| Tiêu chí Đánh giá | RAID-0 (Striping) | RAID-1 (Mirroring) | RAID-4 (Dedicated Parity) | RAID-5 (Rotated Parity) |
| :--- | :---: | :---: | :---: | :---: |
| **Dung lượng Hữu dụng** | $N \cdot B$ | $(N \cdot B) / 2$ | $(N - 1) \cdot B$ | $(N - 1) \cdot B$ |
| **Chịu lỗi Đĩa (Fail-Stop)** | $0$ | $1$ (tối đa $N/2$ nếu may) | $1$ | $1$ |
| **Thông lượng Đọc Tuần tự** | $N \cdot S$ | $(N / 2) \cdot S$ | $(N - 1) \cdot S$ | $(N - 1) \cdot S$ |
| **Thông lượng Ghi Tuần tự** | $N \cdot S$ | $(N / 2) \cdot S$ | $(N - 1) \cdot S$ | $(N - 1) \cdot S$ |
| **Thông lượng Đọc Ngẫu nhiên** | $N \cdot R$ | $N \cdot R$ | $(N - 1) \cdot R$ | $N \cdot R$ |
| **Thông lượng Ghi Ngẫu nhiên** | $N \cdot R$ | $(N / 2) \cdot R$ | $\frac{1}{2} \cdot R$ *(Nút cổ chai!)* | $\frac{N}{4} \cdot R$ |
| **Độ trễ 1 Đọc / 1 Ghi** | $T$ / $T$ | $T$ / $T$ | $T$ / $2T$ | $T$ / $2T$ |

---

:::concept Giải phẫu Toán học RAID: Điểm Chuyển giao Parity & Bí ẩn Đọc Tuần tự RAID-1
1. **Điểm chuyển giao (Cross-Over Point) giữa Additive và Subtractive Parity**:
   - *Additive Parity* cần đọc $(N - 2)$ khối dữ liệu còn lại trong dải rồi ghi 2 khối (dữ liệu mới + parity mới) → tổng cộng **$N$ I/O vật lý**.
   - *Subtractive Parity* luôn cần đọc 2 khối cũ ($C_{\text{old}}, P_{\text{old}}$) và ghi 2 khối mới → tổng cộng cố định **$4$ I/O vật lý**.
   - So sánh $N$ với $4$: với mảng nhỏ **$N = 3$ đĩa**, *Additive* chỉ tốn **3 I/O** (ít hơn 4 I/O của *Subtractive*!); tại **$N = 4$ đĩa** cả hai hòa nhau (4 I/O); từ **$N \ge 5$ đĩa trở lên**, *Subtractive* luôn thắng tuyệt đối! (Và khi ghi đè đồng thời hơn nửa số khối trong một dải, *Additive* lại rẻ hơn *Subtractive*!).
2. **Tại sao Đọc Tuần tự trên RAID-1 (4 đĩa) lại chỉ đạt $(N/2) \cdot S$ thay vì $N \cdot S$?**:
   - Xét 4 đĩa gương `{D0, D1}` chứa các khối chẵn `0, 2, 4, 6` và `{D2, D3}` chứa các khối lẻ `1, 3, 5, 7`. Nếu phân bổ đọc luân phiên: D0 đọc `0, 4`, D1 đọc `2, 6`, D2 đọc `1, 5`, D3 đọc `3, 7`.
   - Nhìn kỹ vào **Disk 0**: trên mặt đĩa vật lý, các khối nằm liên tiếp là `0 → 2 → 4 → 6`. Khi D0 chỉ đọc `0` rồi bỏ qua `2` để đọc `4`, mặt đĩa cơ học **vẫn phải xoay ngang qua khối `2` mà không truyền dữ liệu có ích** — mất đúng **50% băng thông bề mặt**! Do cả 4 đĩa đều chỉ dùng 50% vòng quay, tổng băng thông bị kẹt ở $4 \times \frac{S}{2} = \frac{N}{2} \cdot S$! (Chỉ bằng cách đọc từng dải dài hàng chục MB lệch vùng — vd. D0 đọc `[0..10MB]`, D1 đọc `[10..20MB]` — hệ thống thông minh mới có thể tiệm cận $N \cdot S$ trên RAID-1).
:::

---

## 7.4. Nội tại Ổ Thể rắn NAND Flash SSD (`file-ssd`)

Khác hoàn toàn HDD, **Ổ thể rắn (Solid-State Drive — SSD)** dựa trên bộ nhớ **NAND Flash** (do Fujio Masuoka phát minh thập niên 1980) hoàn toàn **không có bộ phận cơ khí chuyển động**: bit dữ liệu được lưu bền vững bằng lượng điện tích bẫy bên trong các transistor cổng nổi (*floating-gate / charge-trap*). Tuy nhiên, vật lý bán dẫn của NAND Flash áp đặt hai ràng buộc khắc nghiệt làm thay đổi hoàn toàn cách thiết kế tầng lưu trữ: **đơn vị xóa lớn hơn đơn vị ghi rất nhiều** và **tế bào nhớ bị mài mòn sau hữu hạn chu kỳ ghi/xóa**.

### 1. Mật độ Lưu trữ (SLC / MLC / TLC / QLC) & Ba Thao tác Bất đối xứng

| Loại Cell Flash | Số bit / Transistor | Mức Điện áp | Đọc Page (µs) | Ghi Program (µs) | Xóa Block (µs) | Độ bền (Chu kỳ P/E) | Đặc điểm Ứng dụng |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **SLC** (*Single-Level*) | 1 bit | 2 mức | ~25 µs | 200–300 µs | 1.500–2.000 µs | ~100.000 | Nhanh nhất, bền nhất, cực đắt (làm bộ đệm *SLC write cache*) |
| **MLC** (*Multi-Level*) | 2 bit | 4 mức | ~50 µs | 600–900 µs | ~3.000 µs | ~10.000 | Cân bằng tốc độ và độ bền (enterprise thế hệ cũ) |
| **TLC** (*Triple-Level*) | 3 bit | 8 mức | ~75 µs | 900–1.350 µs | ~4.500 µs | ~1.000–3.000 | Phổ biến nhất trên PC & trung tâm dữ liệu hiện nay |
| **QLC** (*Quad-Level*) | 4 bit | 16 mức | ~100+ µs | ~1.500+ µs | ~5.000+ µs | ~300–1.000 | Dung lượng cực lớn, giá rẻ/GB cho tải thiên đọc (read-heavy) |

Một chip Flash chia thành nhiều *banks/planes*; mỗi bank chứa nhiều **Khối xóa (Erase Blocks — 128 KB đến vài MB)**; mỗi block chứa nhiều **Trang (Pages — 2 KB đến 16 KB)**. Ba thao tác cơ bản mang tính bất đối xứng cực đoan:
- **Read (theo Page)**: Nhanh đồng đều ở mọi vị trí (vài chục µs — thực sự là thiết bị truy cập ngẫu nhiên), không làm đổi trạng thái trang.
- **Erase (theo cả Block)**: Rất chậm (hàng mili-giây), đặt toàn bộ bit trong **cả block** về `1` (`ERASED`), **phá hủy toàn bộ dữ liệu của mọi page nằm trong block đó**!
- **Program (theo Page)**: Chậm hơn đọc (hàng trăm µs), đổi một số bit `1 → 0` để chuyển trang từ `ERASED (E)` sang `VALID (V)`. **Tuyệt đối không thể ghi đè trực tiếp một trang đã `VALID`** mà không xóa toàn bộ block chứa nó! Ngoài ra, để giảm **nhiễu chương trình (program disturb)** và **nhiễu đọc (read disturb)** (làm lật bit ở các trang lân cận), trang trong một block đã xóa thường phải được lập trình **tuần tự từ trang thấp đến trang cao**.

```text
  Chu kỳ trạng thái một Flash Block 4 trang (i = INVALID, E = ERASED, V = VALID):
  [ i | i | i | i ] ──Erase(Block)──▶ [ E | E | E | E ] ──Program(p0)──▶ [ V | E | E | E ]
                    ──Program(p0)──▶ LỖI (Không thể ghi đè trang đã VALID!)
                    ──Program(p1)──▶ [ V | V | E | E ] ──Erase(Block)──▶ [ E | E | E | E ]
```

### 2. Lớp Dịch Flash — FTL (Flash Translation Layer)

Để hệ điều hành và hệ thống tệp cũ sử dụng SSD hoàn toàn trong suốt qua giao diện khối 512B/4KB quen thuộc, bộ điều khiển bên trong SSD chạy một lớp phần mềm vi mã phức tạp mang tên **FTL (Flash Translation Layer)** chuyển đổi địa chỉ khối logic (*LBA*) thành các lệnh *Read / Erase / Program* vật lý trên hàng loạt chip Flash song song.

- **Tại sao Direct-Mapped FTL thất bại thảm hại?** Nếu ánh xạ tĩnh 1-1 (trang logic `N` $\to$ trang vật lý `N`), mỗi lần ghi đè 1 trang 4 KB buộc FTL phải đọc nguyên cả block 256 KB vào DRAM, xóa cả block đó, rồi lập trình lại cả 64 trang — gây **Khuếch đại Ghi (Write Amplification)** lên tới 64× (chậm hơn cả HDD!) và làm cháy mòn tức khắc các block chứa metadata nóng!
- **Giải pháp chuẩn mực — Log-Structured FTL**:
  - Giống hệ thống tệp LFS (Chương 8), mọi thao tác ghi của máy chủ (kể cả ghi đè ngẫu nhiên!) đều được FTL **ghi nối tiếp vào trang `ERASED` trống kế tiếp** ở đầu log hiện hành, đồng thời cập nhật bảng ánh xạ `LBA → Physical Page` trong DRAM nội bộ của SSD (và lưu metadata ngược trong vùng **Out-Of-Band — OOB** của mỗi trang hoặc log/checkpoint riêng để khôi phục bảng ánh xạ khi mất điện).
  - Nhờ đó, **mọi thao tác ghi ngẫu nhiên đều biến thành ghi tuần tự tốc độ cao**, giải thích kết quả thực nghiệm gây bất ngờ trong OSTEP (Hình 44.4): trên các SSD đời đầu như Samsung 840 Pro, **ghi ngẫu nhiên (287 MB/s) còn nhanh hơn cả đọc ngẫu nhiên (103 MB/s)** — và nhanh hơn **> 140 lần** so với HDD 15K RPM (chỉ ~2 MB/s)!

### 3. Thu gom Rác (Garbage Collection), Write Amplification, `TRIM` & Overprovisioning

Cái giá trực tiếp của Log-Structured FTL là khi máy chủ ghi đè khối logic `100` và `101` (vốn nằm ở trang vật lý `0, 1` của Block 0), FTL ghi phiên bản mới `c1, c2` sang trang `4, 5` của Block 1 và cập nhật bảng ánh xạ (`100 → 4`, `101 → 5`). Lúc này trang vật lý `0` và `1` trong Block 0 biến thành **rác (garbage / dead pages)** chiếm chỗ vô ích.

Để thu hồi không gian, FTL phải chạy tiến trình **Thu gom Rác (Garbage Collection — GC)**:
1. Chọn một block nạn nhân có chứa trang chết (ví dụ Block 0 gồm 2 trang chết `0, 1` và 2 trang sống `2, 3`).
2. Tra cứu bảng ánh xạ kết hợp metadata OOB của block để nhận diện các **trang còn sống (live pages)**.
3. Đọc các trang sống (`2000 → b1`, `2001 → b2`) và **ghi di cư chúng sang đuôi log mới** (trang `6, 7` của Block 1), cập nhật bảng ánh xạ.
4. Gọi lệnh **`Erase(Block 0)`** trả toàn bộ Block 0 về trạng thái sạch `EEEE`.

Hoạt động di cư trang sống này sinh ra **Hệ số Khuếch đại Ghi (Write Amplification Factor — WAF)**:
$$\text{WAF} = \frac{\text{Tổng lượng byte FTL ghi vật lý xuống chip Flash}}{\text{Tổng lượng byte máy chủ yêu cầu ghi}}$$
Nếu WAF = 3, mỗi 1 GB bạn ghi sẽ tạo ra 3 GB ghi vật lý thực tế xuống Flash — vừa làm giảm 3 lần băng thông ghi, vừa **rút ngắn 3 lần tuổi thọ SSD**! Để kéo WAF xuống thấp nhất, SSD sử dụng hai vũ khí song hành:
- **Lệnh `TRIM` (ATA) / `Deallocate` (NVMe)**: Khi bạn xóa tệp trong hệ điều hành, hệ thống tệp chỉ đánh dấu khối là trống trong bitmap của mình mà không báo cho ổ đĩa biết → FTL vẫn tưởng các trang đó là *live* và tốn công di cư chúng suốt đời trong GC! Lệnh `TRIM(addr, len)` phá vỡ ranh giới đóng gói truyền thống để báo thẳng cho FTL loại bỏ ánh xạ và đánh dấu ngay các trang đó là rác — một minh chứng kinh điển trong OSTEP rằng *hiện thực phần cứng định hình lại giao diện phần mềm*.
- **Dự phòng Dung lượng Ẩn (Overprovisioning — OP)**: Nhà sản xuất gắn dư 7%–28% dung lượng Flash vật lý ẩn không phơi bày cho hệ điều hành (vd. ổ 256 GiB vật lý chỉ bán dưới nhãn 240 GB). Dung lượng dư giúp FTL luôn có sẵn block sạch hấp thụ ghi đột biến, trì hoãn GC ra nền khi rảnh và giảm mạnh xác suất phải dọn block còn đầy trang sống.

### 4. Bài toán Kích thước Bảng Ánh xạ FTL & Cân bằng Mòn (Wear Leveling)

Một ổ SSD 1 TB dùng ánh xạ cấp trang 4 KB cần tới $\frac{1\text{ TB}}{4\text{ KB}} = 2{,}5 \times 10^8$ mục; mỗi mục 4 byte sẽ ngốn trọn **1 GB DRAM đắt đỏ** ngay bên trong chiếc SSD! OSTEP phân tích 3 chiến lược giải quyết:
1. **Ánh xạ cấp Block (Block-Based Mapping)**: Chỉ lưu 1 con trỏ cho mỗi *chunk* kích thước bằng 1 Flash Block (tách LBA thành `chunk_number | offset`). Tiết kiệm RAM gấp $\frac{\text{Size}_{\text{block}}}{\text{Size}_{\text{page}}}$ lần (vd. 64×), nhưng bất kỳ lệnh ghi nhỏ 4 KB nào cũng buộc phải đọc–chép lại toàn bộ các trang còn lại của block sang block mới → **WAF tăng vọt**.
2. **Ánh xạ Lai (Hybrid Mapping — Kim et al., 2002)**: Duy trì một bảng **Data Table** ánh xạ cấp block cho phần lớn ổ đĩa và một bảng **Log Table** nhỏ ánh xạ cấp page cho vài *log blocks* đang mở nhận ghi mới. Khi log block đầy, FTL hợp nhất nó về Data Table bằng 1 trong 3 phép hợp nhất tăng dần chi phí:
   - **Switch Merge** *(Lý tưởng)*: Log block chứa đúng trọn vẹn và đúng thứ tự tất cả các trang mới của một data block → chỉ cần tráo 1 con trỏ trong Data Table và xóa data block cũ (**0 bản sao thừa**!).
   - **Partial Merge**: Log block chỉ ghi đè một phần đầu của data block → đọc bù các trang chưa đổi từ data block cũ nối tiếp vào log block rồi tráo con trỏ.
   - **Full Merge** *(Ác mộng)*: Log block chứa các trang ngẫu nhiên đến từ nhiều data block khác nhau → FTL phải đọc và viết lại hàng loạt data block mới, đẩy WAF lên cực cao!
3. **Ánh xạ cấp Page + Bộ đệm Chọn lọc (DFTL — Gupta et al., ASPLOS '09)**: Lưu toàn bộ bảng ánh xạ cấp trang lên chính các trang Flash chuyên dụng và chỉ **cache phần bảng ánh xạ đang nóng (working set)** trong SRAM/DRAM nhỏ của SSD (hoặc mượn RAM máy chủ qua cơ chế **HMB — Host Memory Buffer** của NVMe).

Cuối cùng, bên cạnh *Dynamic Wear Leveling* (tự nhiên có được nhờ log-structuring), FTL bắt buộc phải chạy **Cân bằng Mòn Tĩnh (Static Wear Leveling)**: định kỳ đọc các **dữ liệu lạnh** (như tệp hệ điều hành ít khi bị sửa đổi, vốn nằm lì vĩnh viễn trên một số block làm chúng không bao giờ bị GC) và di cư chúng sang các block đã mòn nhiều, trả lại các block còn "tươi mới" kia vào bể nhận ghi nóng — đánh đổi thêm một ít WAF để toàn bộ các block trên SSD mòn đồng đều và đạt tuổi thọ tối đa.

---

:::concept "Hợp đồng Bất thành văn" của SSD (EuroSys '17) & Cái bẫy Write-Back Cache
1. **Năm Quy tắc Vàng của "Hợp đồng Bất thành văn" trên SSD** (Jun He, Andrea & Remzi Arpaci-Dusseau, EuroSys 2017): Dù SSD không có đầu đọc cơ khí, muốn đạt hiệu năng đỉnh và tuổi thọ cao, phần mềm phía trên (hệ thống tệp, CSDL) vẫn phải tôn trọng 5 quy tắc ngầm của FTL:
   - *Quy mô yêu cầu (Request Scale)*: Đẩy nhiều I/O song song / kích thước lớn để tận dụng hàng chục chip/kênh Flash song song bên trong.
   - *Tính cục bộ (Locality)*: Giữ tập dữ liệu nóng gọn để đạt tỷ lệ trúng cache bảng ánh xạ DFTL cao.
   - *Tuần tự căn chỉnh (Aligned Sequentiality)*: Ghi tuần tự căn đúng ranh giới trang Flash (4 KB / 16 KB) và erase block để tránh đọc-sửa-ghi.
   - *Gom nhóm theo "thời điểm chết" (Grouping by Death Time)*: Đặt các khối dữ liệu có vòng đời tương tự (sắp bị xóa/ghi đè cùng lúc) vào chung một erase block — khi chúng chết đồng loạt, GC chỉ việc `Erase` cả block với **0 trang sống cần di cư (WAF $\to 1$)**!
   - *Vòng đời đồng đều (Uniform Lifetime)*: Tránh trộn lẫn dữ liệu siêu nóng (như WAL log) với dữ liệu siêu lạnh vào cùng một erase block.
2. **Tại sao Write-Back Cache của ổ đĩa (HDD & SSD) đe dọa trực tiếp Crash Consistency?**:
   Khi hệ điều hành ghi khối A rồi mới ghi khối B (ví dụ ghi dữ liệu trước rồi mới ghi bản ghi *Commit* trong Journal), nếu ổ đĩa bật *Write-Back Caching*, firmware của đĩa có toàn quyền **đảo thứ tự ghi xuống mặt đĩa/Flash** để tối ưu SPTF hoặc gom page! Nếu mất điện khi B đã xuống đĩa còn A vẫn nằm trong DRAM bay hơi của ổ đĩa, hệ thống tệp sẽ bị hỏng nặng! Do đó, hệ điều hành bắt buộc phải phát lệnh **Xả bộ đệm (`FLUSH CACHE` / `SYNCHRONIZE CACHE`)** hoặc cờ **Force Unit Access (`FUA`)** tại các điểm rào cản bền vững (như `fsync()`).
:::

---

:::modern2026 Lưu trữ Phần cứng Năm 2026: PCIe Gen5 NVMe (64K Hàng đợi), ZNS (Zoned Namespaces) & Erasure Coding Đám mây | status=evolved
Kiến trúc I/O và thiết bị lưu trữ trong giai đoạn 2020–2026 đã trải qua một cuộc đại phẫu lịch sử, xóa bỏ những nút cổ chai thiết kế từ thời đĩa từ quay thập niên 1980–2000:

1. **PCIe Gen5 NVMe — Từ 1 Hàng đợi AHCI (32 lệnh) lên 64.000 Hàng đợi Đa lõi**:
   - Giao thức SATA/AHCI cổ điển được sinh ra cho HDD: chỉ có **1 hàng đợi duy nhất chứa tối đa 32 lệnh**, buộc mọi lõi CPU trên máy chủ 128 lõi phải tranh giành **1 khóa toàn cục** và đi vòng qua cầu chipset với băng thông trần 600 MB/s.
   - Chuẩn **NVMe (Non-Volatile Memory Express)** nối trực tiếp qua **PCIe Gen4/Gen5** (đạt **14,5+ GB/s** tuần tự và **> 3 triệu IOPS** mỗi ổ, tiến tới Gen6 28 GB/s) hỗ trợ tối đa **65.535 cặp hàng đợi Submission/Completion (SQ/CQ)**, mỗi hàng đợi chứa tới **65.535 lệnh**!
   - Nhân Linux kết hợp trực tiếp NVMe với tầng khối đa hàng đợi **`blk-mq`** (mỗi lõi CPU sở hữu riêng một cặp hàng đợi NVMe không cần khóa chia sẻ!), kết nối thẳng với **`io_uring` + `IORING_SETUP_IOPOLL`** (thăm dò không ngắt ở độ trễ dưới **10 µs**) — hiện thực hóa trọn vẹn lời tiên đoán của OSTEP rằng *polling sẽ trở lại ngôi vương khi thiết bị đạt tốc độ cực nhanh*!

2. **ZNS (Zoned Namespaces) & FDP (Flexible Data Placement) — Dỡ bỏ "Hộp đen FTL"**:
   - Như ta vừa giải phẫu, một ổ SSD truyền thống 16–64 TB phải gánh một lớp FTL khổng lồ: tiêu tốn **16–64 GB DRAM** nội bộ, ép nhà sản xuất bỏ phí **7–28% dung lượng cho Overprovisioning**, và tạo ra những đợt **đột biến độ trễ đuôi (tail latency spikes)** khó lường mỗi khi GC chạy nền — trong khi bản thân các CSDL phía trên (RocksDB, Cassandra, Btrfs, F2FS) vốn đã ghi theo dạng Log/LSM-Tree! Chạy một Log-Structured FS trên một Log-Structured FTL gọi là thảm họa **"Log-on-Log"** đẩy WAF nhân đôi!
   - Chuẩn **NVMe ZNS (Zoned Namespaces)** loại bỏ bảng ánh xạ trang phức tạp và GC bên trong SSD: phơi bày ổ đĩa thành hàng nghìn **Zone** (mỗi zone ứng với cụm Erase Block) bắt buộc **chỉ được ghi nối tiếp tuần tự (append-only)** và đặt lại bằng lệnh `Zone Reset` tường minh từ máy chủ! Nhờ đó, SSD ZNS giảm tới **80% DRAM nội bộ**, loại bỏ hoàn toàn Overprovisioning ẩn, giảm WAF về sát **1,0**, và cho độ trễ đuôi siêu ổn định. Song song đó, chuẩn **NVMe FDP (Flexible Data Placement)** mang lại hướng tiếp cận mềm dẻo hơn cho phép phần mềm gắn thẻ "nhóm vòng đời" (*Reclaim Unit Handles*) mà vẫn giữ được giao diện khối tương thích ngược!

3. **Erasure Coding (Reed-Solomon & LRC) Thay thế RAID-5/6 trong Trung tâm Dữ liệu Đám mây**:
   - Với ổ đĩa HDD dung lượng **24–30 TB** (công nghệ HAMR/MAMR) năm 2026, **RAID-5 truyền thống đã thực sự lỗi thời ở quy mô sản xuất**: khi 1 đĩa chết, quá trình đọc 30 TB để tái tạo (*rebuild*) kéo dài hàng ngày trời; với tỷ lệ lỗi đọc không sửa được (URE) tiêu chuẩn $10^{-14}$–$10^{-15}$ bit, xác suất gặp lỗi đọc thứ hai làm **sập toàn bộ mảng RAID-5 trong lúc rebuild** là cực kỳ cao!
   - Mọi hệ thống lưu trữ đám mây (AWS S3, Google Colossus, Azure Storage, Ceph, MinIO) đều thay RAID phần cứng bằng **Mã Xóa (Erasure Coding — EC)** ở tầng phần mềm phân tán trải qua nhiều máy chủ/rack: chia đối tượng thành $k$ mảnh dữ liệu và tính $m$ mảnh dự phòng bằng đại số trường hữu hạn **Reed-Solomon $RS(k, m)$** (chịu hỏng đồng thời bất kỳ $m$ nút/đĩa nào, chẳng hạn $RS(10, 4)$ chỉ tốn **1,4×** dung lượng so với **3×** của sao lưu 3 bản, nhưng chịu hỏng tới 4 nút!). Để khắc phục chi phí đọc $k$ mảnh khi chỉ hỏng 1 nút, Azure và Google phát triển **LRC (Locally Repairable Codes)** bổ sung các mảnh parity cục bộ giúp giảm một nửa lưu lượng mạng khi sửa chữa một lỗi đơn lẻ.
:::

---

## 7.5. Tóm tắt & Bài học Kiến trúc Chương 7

1. **Tối ưu đường I/O**: Dùng **Interrupt** cho thiết bị chậm để chồng lấn tính toán, chuyển sang **Polling / Hybrid / Coalescing** cho thiết bị siêu nhanh hoặc khi đối mặt *Receive Livelock*; luôn dùng **DMA** thay cho PIO để giải phóng CPU; trừu tượng hóa phần cứng qua **Device Driver** nhưng cảnh giác với sự đánh đổi độ tin cậy và mất chi tiết lỗi.
2. **Vật lý quyết định Hiệu năng Đĩa từ**: Độ trễ cơ khí ($T_{\text{seek}} + T_{\text{rotation}}$) tạo ra hố sâu **200×–300×** giữa truy cập tuần tự và ngẫu nhiên — định hình toàn bộ tư duy thiết kế hệ thống tệp (FFS, Journaling, LFS) ở Chương 8.
3. **Đánh đổi Ba trục của RAID**: **RAID-0** tối đa hiệu năng/dung lượng nhưng 0 chịu lỗi; **RAID-1** xuất sắc cho tải ghi ngẫu nhiên và chịu lỗi đơn giản nhưng mất 50% dung lượng; **RAID-5** tối ưu dung lượng $(N-1)B$ và tải tuần tự nhờ xoay vòng Parity giải cứu nút cổ chai RAID-4, nhưng vẫn chịu phạt $4\times$ I/O vật lý cho ghi nhỏ (*Small-Write Problem*) và cần tiến hóa sang **Erasure Coding** trên đám mây.
4. **Nghịch lý Nội tại của Flash SSD**: Tốc độ đọc/ghi ngẫu nhiên vượt trội HDD hàng trăm lần, nhưng đặc tính *Program theo Page / Erase theo Block* buộc phải có **Log-Structured FTL**, kéo theo chi phí **Garbage Collection**, **Write Amplification**, **Mapping Table RAM** và **Wear Leveling** — những nút thắt đang được giải phóng bởi **NVMe đa hàng đợi**, **`TRIM`**, **ZNS** và **FDP**.
