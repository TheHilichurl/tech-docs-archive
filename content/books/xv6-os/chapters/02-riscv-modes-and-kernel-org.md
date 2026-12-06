# Chương 2: Chế độ Đặc quyền RISC-V & Tổ chức Nhân Hệ điều hành

Một yêu cầu nền tảng của mọi hệ điều hành đa nhiệm là hỗ trợ nhiều hoạt động diễn ra đồng thời. Thông qua giao diện lời gọi hệ thống đã trình bày ở Chương 1, một tiến trình có thể liên tục sinh ra các tiến trình mới bằng `fork()`. Từ đó, hệ điều hành bắt buộc phải đáp ứng trọn vẹn **bộ ba yêu cầu kiến trúc (three core requirements)**:

1. **Đa hợp tài nguyên (Multiplexing)**: Chia sẻ thời gian (time-sharing) phần cứng máy tính giữa các tiến trình. Ngay cả khi số lượng tiến trình vượt xa số lõi CPU vật lý, hệ điều hành phải bảo đảm mọi tiến trình đều có cơ hội được thực thi một cách công bằng.
2. **Cô lập mạnh (Isolation)**: Nếu một tiến trình có lỗi (bug) hoặc bị tấn công, sự cố của nó không được phép phá hỏng nhân hay các tiến trình độc lập khác.
3. **Tương tác có kiểm soát (Interaction)**: Cô lập tuyệt đối lại quá cực đoan, vì các tiến trình vẫn cần chủ động phối hợp và trao đổi dữ liệu với nhau (như đường ống pipeline hay hệ thống tệp dùng chung).

Chương này giải phẫu cách tổ chức nội tại của một hệ điều hành để thỏa mãn cả ba yêu cầu trên, tập trung vào mô hình chính thống được đa số hệ điều hành Unix sử dụng là **nhân nguyên khối (monolithic kernel)**. Đồng thời, ta sẽ đi sâu vào ba chế độ đặc quyền của kiến trúc **RISC-V**, cấu trúc mã nguồn nhân xv6, giải phẫu chi tiết đơn vị cô lập `struct proc`, và theo dấu từng câu lệnh hợp ngữ lẫn mã C trong **chuỗi khởi động (boot sequence)** từ lúc bật nguồn (`entry.S` → `start()` → `main()`) cho đến khi tiến trình đầu tiên thực hiện lời gọi hệ thống mở shell.

### Môi trường phần cứng mục tiêu: RISC-V 64-bit và QEMU `virt`

xv6 chạy trên bộ vi xử lý **RISC-V đa lõi (multi-core)** — gồm nhiều CPU (hay *hart*) chia sẻ chung bộ nhớ RAM nhưng thực thi song song, mỗi lõi có bộ thanh ghi riêng. Rất nhiều cơ chế tầng thấp của xv6 (như chuyển mạch chế độ, bảng trang, khởi động và bẫy phần cứng) gắn chặt với đặc tả kiến trúc tập lệnh **RV64GC** (User-level ISA và Privileged Architecture).

Vì RISC-V là kiến trúc 64-bit, xv6 được biên dịch theo mô hình dữ liệu **LP64 C**:
- Kiểu `long` (`L`) và mọi con trỏ (`P`, `uint64`, `void *`) có kích thước **64 bit (8 byte)**.
- Kiểu `int` có kích thước **32 bit (4 byte)**.

Xung quanh lõi CPU luôn có hệ thống phần cứng hỗ trợ và các giao diện I/O. xv6 nhắm tới bo mạch giả lập **`qemu -machine virt`**, cung cấp đầy đủ phần cứng chuẩn: bộ nhớ RAM vật lý (đặt từ `0x80000000`), vùng ROM chứa mã khởi động (boot ROM), bộ điều khiển ngắt ngoài PLIC, bộ định thời CLINT, cổng nối tiếp UART kết nối bàn phím/màn hình người dùng, và bộ điều khiển đĩa ảo **VirtIO disk** cho lưu trữ bền vững.

---

## 2.1. Trừu tượng hóa Tài nguyên Vật lý (Abstracting Physical Resources)

Câu hỏi đầu tiên mà bất kỳ kỹ sư hệ thống nào cũng nên đặt ra khi tiếp cận môn Hệ điều hành là: **tại sao ta cần một nhân hệ điều hành tách biệt ngay từ đầu?** Hoàn toàn có thể tưởng tượng một phương án thay thế: cài đặt toàn bộ 20 lời gọi hệ thống ở Hình 1.2 dưới dạng một **thư viện (library)** liên kết trực tiếp vào từng ứng dụng. Theo mô hình *library OS* này, mỗi ứng dụng có thể tự tùy biến thư viện cho phù hợp nhất và truy cập trực tiếp vào phần cứng để đạt hiệu năng tối đa hoặc độ trễ tiền định. Trên thực tế, một số hệ điều hành nhúng (embedded) hoặc hệ thống thời gian thực (RTOS) đúng là được xây dựng theo cách đó.

Nhược điểm chí mạng của mô hình thư viện xuất hiện ngay khi có **từ hai ứng dụng trở lên chạy đồng thời**: mọi ứng dụng buộc phải "cư xử mẫu mực" (well-behaved). Chẳng hạn, mỗi ứng dụng phải tự giác định kỳ nhường CPU (cooperative time-sharing) để ứng dụng khác được chạy, và phải tự giác không ghi đè lên vùng RAM hay vùng đĩa của ứng dụng kia. Cơ chế hợp tác thiện chí này chỉ đứng vững nếu mọi chương trình đều tin cậy lẫn nhau tuyệt đối và hoàn toàn không có lỗi. Trong thế giới thực, ứng dụng luôn có lỗi lập trình và thường không thể tin cậy nhau — vì vậy ta cần **sự cô lập mạnh (strong isolation)** được cưỡng chế bởi phần cứng.

Để đạt được cô lập mạnh, hệ điều hành **cấm tuyệt đối ứng dụng truy cập trực tiếp vào tài nguyên phần cứng nhạy cảm**, và thay vào đó **trừu tượng hóa tài nguyên vật lý thành các dịch vụ**:

- **Lưu trữ đĩa → Hệ thống tệp (`open`, `read`, `write`, `close`)**: Ứng dụng không bao giờ đọc/ghi trực tiếp vào sector đĩa hay thanh ghi bộ điều khiển ổ cứng. Hệ thống tệp vừa mang lại sự tiện lợi của đường dẫn tên tệp (pathnames), vừa giao trọn quyền quản lý phân bổ khối và bảo vệ dữ liệu trên đĩa cho nhân. Ngay cả khi không bàn về bảo mật, chương trình vẫn thấy tệp tin tiện dụng hơn nhiều so với việc tự tính toán số hiệu sector.
- **CPU vật lý → Tiến trình đa nhiệm cưỡng bức (Preemptive Time-sharing)**: Nhân tự động chuyển đổi lõi CPU giữa các tiến trình một cách trong suốt, lưu và khôi phục tập thanh ghi mà ứng dụng không hề hay biết. Nhờ tính trong suốt kèm ngắt định thời phần cứng, hệ điều hành vẫn chia đều CPU ngay cả khi một ứng dụng rơi vào vòng lặp vô hạn `while(1) {}`.
- **RAM vật lý → Ảnh bộ nhớ ảo (`exec`, `sbrk`)**: Thay vì thao tác trực tiếp với địa chỉ RAM vật lý, tiến trình dùng `exec()` để dựng ảnh bộ nhớ từ tệp thực thi trên đĩa. Nhân giữ toàn quyền quyết định đặt tiến trình ở đâu trong RAM vật lý — thậm chí khi RAM cạn kiệt, nhân có thể đẩy tạm một phần dữ liệu ít dùng của tiến trình ra đĩa (paging/swap) mà chương trình vẫn chạy bình thường.
- **Kênh trao đổi dữ liệu → Bộ mô tả tệp (File Descriptors)**: Không chỉ che giấu nơi dữ liệu thực sự cư ngụ (đĩa, bộ đệm pipe, thiết bị), `fd` còn đơn giản hóa kịch bản lỗi khi tương tác — ví dụ nếu một chương trình trong pipeline sập giữa chừng, nhân lập tức sinh tín hiệu kết thúc luồng (EOF) sạch sẽ cho tiến trình đứng kế tiếp.

---

## 2.2. Ba Chế độ Đặc quyền RISC-V: Machine, Supervisor và User Mode

Cô lập mạnh đòi hỏi một **ranh giới cứng ở cấp độ phần cứng (hard hardware boundary)** giữa ứng dụng và hệ điều hành. Nếu một ứng dụng gặp lỗi, nhân hệ điều hành và các ứng dụng khác phải đứng vững; nhân có trách nhiệm dọn dẹp tiến trình hỏng và tiếp tục phục vụ phần còn lại. Cụ thể, phần cứng và nhân phải bảo đảm hai bất biến an ninh tuyệt đối:
1. Ứng dụng **không thể sửa đổi (và thậm chí không thể đọc)** mã lệnh và cấu trúc dữ liệu nội bộ của nhân.
2. Ứng dụng **không thể truy cập** bộ nhớ của bất kỳ tiến trình nào khác.

Kiến trúc đặc quyền RISC-V (Privileged ISA) cung cấp ba chế độ thực thi (privilege modes) phân cấp rõ ràng:

| Chế độ (Privilege Mode) | Mã hóa | Đặc quyền & Vai trò cốt lõi | Cách xv6 sử dụng |
| :--- | :---: | :--- | :--- |
| **Machine Mode (M-mode)** | `11` (3) | Mức đặc quyền **cao nhất tuyệt đối**; toàn quyền truy cập mọi CSR (`mstatus`, `mepc`, `medeleg`, `mideleg`), mọi địa chỉ vật lý và cấu hình phần cứng gốc. CPU luôn khởi động ở M-mode. | Chỉ dùng cho giai đoạn khởi động cực ngắn (`entry.S` và `start.c`) để cấu hình ủy quyền bẫy và bộ định thời, sau đó lập tức hạ xuống S-mode bằng `mret`. |
| **Supervisor Mode (S-mode)** | `01` (1) | Mức đặc quyền **nhân hệ điều hành**; được phép thực thi lệnh đặc quyền: bật/tắt ngắt (`sstatus`), đọc/ghi thanh ghi gốc bảng trang `satp`, quản lý bộ nhớ ảo, giao tiếp MMIO thiết bị. | Toàn bộ nhân xv6 (**kernel space**) chạy trong S-mode sau khi thoát khỏi `start()`. |
| **User Mode (U-mode)** | `00` (0) | Mức đặc quyền **thấp nhất**; chỉ được phép thực thi lệnh tính toán thông thường (số học, rẽ nhánh, đọc/ghi vùng nhớ được cấp cờ `PTE_U`). Tuyệt đối bị cấm dùng lệnh đặc quyền hay chạm vào CSR của S/M-mode. | Toàn bộ ứng dụng người dùng (**user space** — `init`, `sh`, `cat`, `wc`...) chạy trong U-mode. |

*(Ghi chú: Giá trị mã hóa `10` được kiến trúc RISC-V dành riêng/dự phòng cho mở rộng ảo hóa Hypervisor, sẽ đề cập ở mục Đối chiếu 2026).*

### Cơ chế Chuyển đổi Đặc quyền có Kiểm soát qua `ecall`

Nếu một ứng dụng đang chạy ở User mode cố tình (hoặc vô tình) thực thi một lệnh đặc quyền — chẳng hạn đọc/ghi thanh ghi bảng trang `satp`, tắt ngắt trong `sstatus`, hoặc chạy `sret` — phần cứng CPU sẽ **từ chối thực thi lệnh đó**, tự động phát sinh ngoại lệ (illegal instruction exception) và chuyển quyền điều khiển sang Supervisor mode để nhân xử lý (trong xv6, nhân lập tức chấm dứt tiến trình vi phạm).

Vậy khi một ứng dụng hợp lệ muốn nhờ nhân thực hiện dịch vụ (như `read()`), nó không thể dùng lệnh `call` hay `jal` để nhảy thẳng vào địa chỉ hàm `sys_read` của nhân. Thay vào đó, CPU RISC-V cung cấp lệnh đặc biệt **`ecall` (Environment Call)**:

1. Lệnh `ecall` nâng mức đặc quyền phần cứng từ User mode lên Supervisor mode một cách nguyên tử (atomic).
2. Đồng thời, CPU **bắt buộc chuyển thanh ghi đếm chương trình `pc` tới đúng địa chỉ điểm vào (entry point)** do nhân đã nạp sẵn vào thanh ghi điều khiển `stvec`.
3. Khi đã đứng vững ở Supervisor mode tại điểm vào kiểm soát được, nhân mới tiến hành kiểm định toàn bộ tham số của lời gọi hệ thống (ví dụ kiểm tra địa chỉ bộ đệm có thực sự thuộc vùng nhớ người dùng hợp lệ của tiến trình không), xác minh quyền thực hiện thao tác, rồi mới thực thi hoặc từ chối.

Tại sao việc **nhân độc quyền kiểm soát địa chỉ điểm vào (`stvec`)** lại có ý nghĩa sống còn về bảo mật? Hãy tưởng tượng nếu ứng dụng được phép tự chọn địa chỉ đích khi nâng lên Supervisor mode: một ứng dụng độc hại có thể nhảy thẳng vào giữa thân hàm `sys_write` — **bỏ qua hoàn toàn bước kiểm tra tham số và xác thực con trỏ ở đầu hàm** — qua đó dễ dàng ép nhân ghi đè lên chính mã lệnh nhân và chiếm đoạt toàn quyền hệ thống!

---

## 2.3. Tổ chức Nhân: Monolithic Kernel vs. Microkernel

Một câu hỏi kiến trúc kinh điển trong thiết kế hệ điều hành là: **những thành phần nào của hệ điều hành nên chạy trong Supervisor mode (kernel space), và những thành phần nào nên đẩy ra User mode?** Hai trường phái đối lập lớn nhất là **Nhân nguyên khối (Monolithic Kernel)** và **Vi nhân (Microkernel)**.

### Nhân nguyên khối (Monolithic Kernel)

Trong mô hình **monolithic kernel**, toàn bộ hệ điều hành — lập lịch tiến trình, quản lý bộ nhớ ảo, hệ thống tệp, bộ nhớ đệm đĩa (buffer cache), ngăn xếp mạng, trình điều khiển thiết bị — đều là một chương trình duy nhất chạy với toàn bộ đặc quyền Supervisor mode. Toàn bộ phần cài đặt của mọi lời gọi hệ thống cư trú trong nhân.

- **Ưu điểm**:
  - Thuận tiện cho kiến trúc sư hệ điều hành: không phải phân tách rạch ròi phần nào cần đặc quyền phần nào không.
  - **Hiệu năng cao và cộng tác chặt chẽ giữa các phân hệ**: Các thành phần có thể gọi hàm trực tiếp qua lại với chi phí vài chu kỳ CPU và chia sẻ trực tiếp cấu trúc dữ liệu trong cùng không gian địa chỉ. Ví dụ, hệ thống tệp và hệ thống bộ nhớ ảo dễ dàng dùng chung một bộ nhớ đệm trang/khối thống nhất (unified page/buffer cache) mà không cần sao chép dữ liệu nhiều lần.
- **Nhược điểm**:
  - **Bề mặt lỗi lớn và hậu quả chí mạng**: Sự tương tác đan xen giữa hàng triệu dòng mã nhân rất phức tạp (như khóa đồng bộ, ngắt, quản lý bộ nhớ), khiến lập trình viên dễ mắc sai lầm. Trong nhân nguyên khối, một lỗi con trỏ null hay tràn bộ đệm ở bất kỳ trình điều khiển ngoại vi nhỏ nào chạy trong Supervisor mode cũng có thể làm sập toàn bộ nhân (**kernel panic**), kéo theo toàn bộ ứng dụng trên máy chết theo và buộc phải khởi động lại.

### Vi nhân (Microkernel)

Để thu hẹp tối đa lượng mã đặc quyền — hay **Cơ sở Tính toán Tin cậy (Trusted Computing Base — TCB)** — nhằm giảm thiểu nguy cơ sập nhân, trường phái **microkernel** đẩy phần lớn dịch vụ hệ điều hành (hệ thống tệp, trình điều khiển thiết bị, ngăn xếp mạng) ra chạy như các tiến trình không gian người dùng thông thường gọi là **máy chủ dịch vụ (servers)**.

```text
           +------------------+     Gửi thông điệp     +------------------+
           |      shell       | <====================> |   File server    |
           |  (ứng dụng user) |  (qua IPC của nhân)    |  (dịch vụ user)  |
           +--------+---------+                        +--------+---------+
  Không gian        |                                           ^
  người dùng        | Gửi thông điệp                            | Nhận / phản hồi
====================|===========================================|===============
  Không gian        v                                           |
  nhân     +----------------------------------------------------+----+
           |                      Microkernel                        |
           |  (IPC truyền thông điệp, Lập lịch, Bộ nhớ tối giản)    |
           +---------------------------------------------------------+
```

*Hình 2.1: Tổ chức Vi nhân (Microkernel) với máy chủ hệ thống tệp chạy ở không gian người dùng.*

Trong thiết kế ở Hình 2.1, giao diện của vi nhân chỉ gồm một số ít nguyên thủy tối giản: khởi tạo tác vụ, **giao tiếp liên tiến trình (IPC — truyền thông điệp)**, ánh xạ không gian địa chỉ cơ bản và ủy quyền truy cập phần cứng. Khi `shell` muốn đọc một tệp, thay vì gọi thẳng mã hệ thống tệp trong nhân, nó nhờ vi nhân gửi một thông điệp IPC sang tiến trình `File server` rồi chờ thông điệp phản hồi. Nếu `File server` gặp lỗi và sập, vi nhân vẫn nguyên vẹn và có thể khởi động lại `File server` mà không làm sập máy!

### Đánh giá thực tế hai trường phái

Trong thế giới sản xuất, **cả hai mô hình đều có chỗ đứng vững chắc** và cuộc tranh luận xem kiến trúc nào "tốt hơn" vẫn không có câu trả lời tuyệt đối vì tiêu chí đánh giá phụ thuộc vào ngữ cảnh (tốc độ thô, kích thước mã TCB, độ tin cậy của nhân hay độ tin cậy tổng thể của toàn hệ điều hành):

| Tiêu chí so sánh | Monolithic Kernel (Linux, FreeBSD, xv6) | Microkernel (seL4, QNX, Minix, Fuchsia/Zircon) |
| :--- | :--- | :--- |
| **Mã chạy ở Supervisor mode** | Toàn bộ hệ điều hành (FS, drivers, network, VM, scheduler) | Cực nhỏ: chỉ IPC, chuyển ngữ cảnh, bảng trang cốt lõi, ủy quyền ngắt |
| **Chi phí giao tiếp nội bộ** | Gọi hàm C trực tiếp (~vài nanô giây), chia sẻ RAM trực tiếp | Bắt buộc chuyển ngữ cảnh + IPC qua vi nhân (tốn chi phí đổi không gian địa chỉ, trừ khi tối ưu IPC cực mạnh như L4) |
| **Cô lập lỗi (Fault Isolation)** | Lỗi trong 1 driver có thể gây `kernel panic` sập toàn máy | Lỗi trong File Server / Driver Server bị chặn trong tiến trình đó, có thể khởi động lại độc lập |
| **Kiểm chứng hình thức (Formal Verification)** | Gần như bất khả thi trên toàn bộ hàng chục triệu dòng mã | Khả thi thực tế: **seL4** (~10.000 dòng C) đã được chứng minh toán học đầy đủ về an toàn bộ nhớ và tính đúng đắn chức năng! |
| **Lĩnh vực thống trị** | Máy chủ đám mây, siêu máy tính, PC, Android (Linux) | Hệ thống nhúng an toàn tối trọng (ô tô QNX, hàng không vũ trụ, quốc phòng seL4, enclave bảo mật) |

Trong thực tế, ranh giới giữa hai trường phái cũng được pha trộn linh hoạt vì lý do thực dụng: một số hệ điều hành nền microkernel (như macOS XNU hay Windows NT dạng *hybrid kernel*) vẫn kéo một số dịch vụ nhạy cảm hiệu năng vào chạy trong không gian nhân; ngược lại, Linux dù là monolithic vẫn đặt nhiều phân hệ lớn (như hệ thống cửa sổ Wayland/X11, hệ thống tệp FUSE, trình điều khiển DPDK/VFIO) ở không gian người dùng.

Về mặt giáo dục, hai mô hình vẫn chia sẻ trọn vẹn các cơ chế hạt nhân: lời gọi hệ thống, bảng trang, xử lý ngắt, đa tiến trình, khóa đồng bộ và hệ thống tệp. **xv6 được xây dựng theo mô hình monolithic kernel** giống Unix cổ điển — giao diện nhân trùng khớp với giao diện hệ điều hành. Dù tổng kích thước mã nguồn xv6 chỉ khoảng ~8.000 dòng C/Assembly (thậm chí nhỏ hơn cả một số microkernel thương mại), về mặt khái niệm kiến trúc nó là một nhân nguyên khối thuần túy.

---

## 2.4. Tổ chức Mã nguồn Nhân xv6 (`kernel/`)

Toàn bộ mã nguồn nhân xv6 nằm gọn trong thư mục `kernel/`, phân chia mô-đun rõ ràng theo từng phân hệ chức năng, và mọi giao diện hàm liên mô-đun đều được khai báo tập trung trong một tệp tiêu đề duy nhất là `kernel/defs.h`. Dưới đây là bản đồ đầy đủ 27 tệp nguồn lõi của nhân xv6 (Hình 2.2 gốc):

| Nhóm phân hệ | Tên tệp nguồn | Chức năng kiến trúc cụ thể |
| :--- | :--- | :--- |
| **Khởi động (Boot)** | `entry.S` | Những lệnh hợp ngữ đầu tiên chạy ở Machine mode (`0x80000000`), dựng ngăn xếp `stack0` và gọi `start()`. |
| | `start.c` | Cấu hình sớm ở Machine mode (CSR, ủy quyền bẫy, timer), sau đó hạ xuống Supervisor mode gọi `main()`. |
| | `main.c` | Điều phối thứ tự khởi tạo toàn bộ phân hệ nhân và đánh thức các lõi CPU phụ (hart 1..N). |
| **Bộ nhớ & Bảng trang** | `kalloc.c` | Bộ cấp phát trang bộ nhớ vật lý 4096-byte theo danh sách liên kết tự do. |
| | `vm.c` | Quản lý bảng trang Sv39, không gian địa chỉ nhân/người dùng (`walk`, `mappages`, `copyin`, `copyout`). |
| **Tiến trình & Lập lịch** | `proc.c` | Vòng đời tiến trình (`userinit`, `fork`, `exit`, `wait`, `growproc`), bộ lập lịch (`scheduler`, `sched`, `yield`, `sleep`, `wakeup`). |
| | `swtch.S` | Mã hợp ngữ lưu/khôi phục thanh ghi callee-saved khi chuyển ngữ cảnh giữa hai luồng nhân. |
| | `exec.c` | Trình nạp tệp nhị phân ELF cho lời gọi hệ thống `exec()`. |
| **Bẫy & Lời gọi hệ thống** | `trampoline.S` | Hợp ngữ trang cầu nối (`uservec`, `userret`) chuyển đổi giữa user space và kernel space. |
| | `kernelvec.S` | Hợp ngữ xử lý bẫy/ngắt xảy ra khi CPU đang thực thi bên trong nhân. |
| | `trap.c` | Mã C phân loại và xử lý bẫy từ user (`usertrap`, `usertrapret`) và từ kernel (`kerneltrap`, `devintr`). |
| | `syscall.c` | Bảng điều phối lời gọi hệ thống (`syscalls[]`) và hàm trích tham số (`argint`, `argaddr`, `fetchstr`). |
| | `sysproc.c` | Phần cài đặt các lời gọi hệ thống nhóm tiến trình (`sys_fork`, `sys_exit`, `sys_wait`, `sys_sbrk`, `sys_sleep`...). |
| | `sysfile.c` | Phần cài đặt các lời gọi hệ thống nhóm tệp/I/O (`sys_open`, `sys_read`, `sys_write`, `sys_pipe`, `sys_exec`, `sys_link`...). |
| **Đồng bộ hóa (Locks)** | `spinlock.c` | Khóa quay vòng (spinlock) bảo vệ đoạn găng ngắn, tắt ngắt cục bộ và không nhường CPU. |
| | `sleeplock.c` | Khóa ngủ (sleeplock) cho phép luồng nhường CPU khi chờ khóa kéo dài qua thao tác đĩa. |
| **Hệ thống tệp & I/O** | `bio.c` | Bộ nhớ đệm khối đĩa (disk block buffer cache) quản lý theo LRU. |
| | `log.c` | Ghi nhật ký giao dịch trước khi ghi (write-ahead logging) và phục hồi sau sự cố mất điện. |
| | `fs.c` | Hệ thống tệp: superblock, phân bổ khối/inode, thư mục và phân giải đường dẫn (`namei`). |
| | `file.c` | Tầng trừu tượng bộ mô tả tệp (`struct file`), `filealloc`, `filedup`, `fileread`, `filewrite`. |
| | `pipe.c` | Bộ đệm vòng đường ống (`struct pipe`), `pipealloc`, `piperead`, `pipewrite`. |
| **Trình điều khiển & Tiện ích** | `plic.c` | Bộ điều khiển ngắt ngoài RISC-V PLIC (Platform-Level Interrupt Controller). |
| | `uart.c` | Trình điều khiển cổng nối tiếp UART 16550 cho console. |
| | `console.c` | Lớp đệm dòng bàn phím/màn hình gắn kết UART với thiết bị `/console`. |
| | `virtio_disk.c` | Trình điều khiển ổ đĩa ảo VirtIO MMIO (vòng descriptor & DMA). |
| | `printf.c` | Xuất định dạng ra console nhân và xử lý `panic()`. |
| | `string.c` | Thư viện thao tác chuỗi và mảng byte nội bộ của nhân (`memset`, `memmove`, `strncmp`...). |

---

## 2.5. Tổng quan về Tiến trình (Process Overview) và `struct proc`

Đơn vị cô lập cơ bản trong xv6 (cũng như toàn bộ họ Unix) là **tiến trình (process)**. Trừu tượng hóa tiến trình ngăn chặn một chương trình phá hoại hay đọc trộm bộ nhớ, thanh ghi CPU, bộ mô tả tệp của tiến trình khác, đồng thời bảo vệ chính nhân khỏi bị vượt quyền. Nhân phải triển khai tiến trình hết sức cẩn trọng trước giả định rằng ứng dụng có thể bị lỗi hoặc cố ý đánh lừa phần cứng/nhân. Ba trụ cột kỹ thuật tạo nên tiến trình là: **cờ chế độ User/Supervisor**, **không gian địa chỉ riêng qua bảng trang**, và **chia sẻ thời gian luồng (time-slicing of threads)**.

Bản chất của một tiến trình là tạo ra **ảo giác máy tính riêng tư (private machine illusion)** cho chương trình bằng cách gom hai khái niệm lại làm một:
1. **Không gian địa chỉ (Address Space)**: Tạo ảo giác chương trình sở hữu một bộ nhớ RAM riêng tư bắt đầu từ địa chỉ `0`, không ai khác đọc hay ghi vào được.
2. **Luồng điều khiển (Thread of Control)**: Tạo ảo giác chương trình sở hữu riêng một CPU chuyên trách thực thi lệnh của nó.

*(Trong xv6, mỗi tiến trình gồm đúng **1 không gian địa chỉ và 1 luồng**. Các hệ điều hành sản xuất như Linux cho phép một tiến trình chứa nhiều luồng chia sẻ chung không gian địa chỉ để tận dụng song song nhiều lõi CPU).*

### Bố cục Không gian Địa chỉ Ảo của Tiến trình

xv6 sử dụng **bảng trang phần cứng (hardware page tables)** của RISC-V để ánh xạ **địa chỉ ảo (virtual address)** — địa chỉ mà lệnh RISC-V thao tác — sang **địa chỉ vật lý (physical address)** gửi tới bộ nhớ RAM. Mỗi tiến trình có một bảng trang riêng biệt định nghĩa không gian địa chỉ ảo như minh họa ở Hình 2.3:

```text
  MAXVA (0x3fffffffff = 2^38 - 1)
  +-----------------------------------+  <-- 0x3fffffffff
  |       trampoline (4096 B)         |  Mã chuyển đổi User <-> Kernel (chỉ S-mode, không PTE_U)
  +-----------------------------------+  <-- TRAMPOLINE = MAXVA - PGSIZE
  |       trapframe  (4096 B)         |  Vùng lưu 32 thanh ghi user & thông số nhân (không PTE_U)
  +-----------------------------------+  <-- TRAPFRAME  = TRAMPOLINE - PGSIZE
  |                                   |
  |          (Chưa ánh xạ)            |
  |                                   |
  +-----------------------------------+  <-- p->sz (tăng dần lên cao khi gọi sbrk)
  |              heap                 |  Vùng cấp phát động (malloc / sbrk)
  +-----------------------------------+
  |           user stack              |  Ngăn xếp người dùng (cố định 1 trang; ngay dưới là guard page)
  +-----------------------------------+
  |       user text and data          |  Mã lệnh (.text) và biến toàn cục (.data/.bss)
  +-----------------------------------+  <-- 0x0000000000
```

*Hình 2.3: Bố cục không gian địa chỉ ảo của một tiến trình xv6 (Sv39 với trần `MAXVA`).*

Hãy chú ý tới giới hạn địa chỉ tối đa `MAXVA` (`kernel/riscv.h:378`):
- Con trỏ trên RISC-V rộng 64 bit.
- Phần cứng phân trang **Sv39** chỉ sử dụng **39 bit thấp** (từ bit 0 đến bit 38) để tra cứu bảng trang.
- Tuy nhiên, theo đặc tả RISC-V, bit 38 là bit mở rộng dấu (sign-extension bit: bit 39..63 phải bằng bit 38). Để tránh sử dụng nửa trên địa chỉ âm (canonical upper half), **xv6 chỉ sử dụng 38 bit thấp** (bit 38 luôn bằng 0).
- Do đó, giá trị đỉnh không gian địa chỉ ảo trong xv6 là:

$$
\text{MAXVA} = 2^{38} = \text{0x4000000000} \quad (\text{địa chỉ byte hợp lệ cao nhất là } 2^{38} - 1 = \text{0x3fffffffff}, \text{ tương đương } 256\text{ GiB})
$$

Ở ngay sát đỉnh `MAXVA`, nhân ánh xạ hai trang đặc biệt (cả hai đều **không đặt cờ `PTE_U`** nên mã người dùng không thể đọc/ghi/chạy chúng):
- **`TRAMPOLINE` (4096 byte)**: Chứa mã hợp ngữ `trampoline.S` để nhảy qua lại giữa không gian người dùng và không gian nhân khi đổi bảng trang.
- **`TRAPFRAME` (4096 byte)**: Nơi nhân lưu trữ toàn bộ 32 thanh ghi của người dùng cùng các con trỏ nội bộ (ngăn xếp nhân, bảng trang nhân, `hartid`) trong quá trình xử lý bẫy.

### Giải phẫu cấu trúc `struct proc` và cơ chế Hai Ngăn xếp (Dual Stacks)

Nhân xv6 gom toàn bộ trạng thái nội bộ của từng tiến trình vào cấu trúc `struct proc` (`kernel/proc.h:85`). Các trường cốt lõi bao gồm:

```c
// Trích lược các trường thiết yếu của struct proc (kernel/proc.h)
struct proc {
  struct spinlock lock;        // Khóa bảo vệ các trường trạng thái tiến trình
  enum procstate state;        // UNUSED, USED, SLEEPING, RUNNABLE, RUNNING, ZOMBIE
  void *chan;                  // Kênh ngủ (nếu state == SLEEPING)
  int killed;                  // Khác 0 nếu tiến trình đã bị đánh dấu hủy
  int xstate;                  // Mã thoát (exit status) chờ cha đọc qua wait()
  int pid;                     // Mã định danh tiến trình (Process ID)

  struct proc *parent;         // Con trỏ tới tiến trình cha (bảo vệ bởi wait_lock)

  // Các trường riêng tư của chính tiến trình đang chạy:
  uint64 kstack;               // Địa chỉ ảo (trong kernel VA) của ngăn xếp nhân
  uint64 sz;                   // Kích thước bộ nhớ người dùng (byte)
  pagetable_t pagetable;       // Con trỏ tới trang gốc bảng trang người dùng
  struct trapframe *trapframe; // Địa chỉ vật lý/kernel của trang dữ liệu trapframe
  struct context context;      // Các thanh ghi callee-saved cho swtch() khi đổi luồng nhân
  struct file *ofile[NOFILE];  // Bảng các bộ mô tả tệp đang mở (fd 0..15)
  struct inode *cwd;           // Thư mục làm việc hiện hành (Current Working Directory)
  char name[16];               // Tên tiến trình phục vụ gỡ lỗi
};
```

Ba thành phần quan trọng nhất của `struct proc` là **`p->pagetable`**, **`p->kstack`**, và **`p->state`**:

1. **Hai ngăn xếp tách biệt — User Stack & Kernel Stack (`p->kstack`)**:
   - Mọi biến cục bộ và địa chỉ trả về của một luồng đều lưu trên ngăn xếp. Mỗi tiến trình xv6 sở hữu **đúng hai ngăn xếp độc lập**: ngăn xếp người dùng (nằm trong không gian địa chỉ user) và ngăn xếp nhân `p->kstack` (nằm trong không gian địa chỉ nhân, được bảo vệ hoàn toàn khỏi mã user).
   - Khi tiến trình thực thi ở **user space**, nó chỉ dùng user stack; lúc này kernel stack hoàn toàn trống.
   - Khi tiến trình đi vào nhân qua `ecall` (lời gọi hệ thống) hay bị ngắt/ngoại lệ, điểm vào nhân lập tức chuyển thanh ghi `sp` sang `p->kstack`. Trong suốt thời gian thực thi bên trong nhân, user stack vẫn giữ nguyên dữ liệu nhưng không hề được đụng tới.
   - Khi dịch vụ nhân xong xuôi, nhân chuyển ngược về user stack và thực thi lệnh **`sret`** để hạ đặc quyền về User mode và chạy tiếp ngay lệnh sau `ecall`.
   - **Tại sao bắt buộc phải có `kstack` riêng biệt?** Bởi vì mã người dùng có thể bị lỗi hoặc cố tình phá hỏng con trỏ `sp` của chính nó (ví dụ gán `sp = 0` hoặc trỏ vào vùng đọc-only rồi gọi `ecall`). Nhờ nhân chuyển sang `p->kstack` riêng tư và sạch sẽ, nhân vẫn hoạt động an toàn tuyệt đối để bắt lỗi và tiêu diệt tiến trình hỏng mà không bị kéo sập theo!
2. **Trạng thái vòng đời `p->state`**: Cho biết tiến trình đang ở khe trống (`UNUSED`), mới cấp phát (`USED`), sẵn sàng chạy (`RUNNABLE`), đang thực thi trên một lõi CPU (`RUNNING`), đang ngủ chờ I/O hoặc sự kiện (`SLEEPING` — khi luồng bị *block* ngay bên trong nhân rồi phục hồi đúng vị trí đó khi I/O xong), hay đã thoát chờ cha thu dọn (`ZOMBIE`).
3. **Bảng trang `p->pagetable`**: Lưu cấu trúc bảng trang đúng định dạng phần cứng RISC-V Sv39 yêu cầu. Khi chuyển tiến trình vào chạy user space, nhân nạp `p->pagetable` vào thanh ghi `satp`. Đồng thời, trong xv6, bảng trang còn đóng vai trò **sổ cái duy nhất** ghi nhận những trang RAM vật lý nào đang được cấp phát cho tiến trình đó.

---

## 2.6. Giải phẫu Chuỗi Khởi động xv6: Từ Bật nguồn đến Tiến trình Đầu tiên

Để gắn kết toàn bộ khái niệm trừu tượng vào mã nguồn thực tế, hãy lần theo chính xác con đường khởi động của xv6 từ lệnh đầu tiên sau khi cấp điện cho tới khi dấu nhắc shell hiện ra trên màn hình.

```text
[Bật nguồn / Reset] (Machine Mode, Paging TẮT)
       │
       ▼
Boot ROM (0x1000) ──► Nạp nhân xv6 vào RAM vật lý tại 0x80000000
       │
       ▼
kernel/entry.S (_entry)  [M-mode]
  • Thiết lập stack riêng 4096B cho từng hart: sp = stack0 + (hartid + 1) * 4096
  • Nhảy vào hàm C: call start
       │
       ▼
kernel/start.c (start()) [M-mode]
  • Cấu hình mstatus.MPP = Supervisor (01b)
  • Ghi địa chỉ main() vào mepc
  • Tắt phân trang tạm thời: satp = 0
  • Ủy quyền toàn bộ ngoại lệ & ngắt cho S-mode (medeleg = 0xffff, mideleg = 0xffff)
  • Bật quyền truy cập bộ nhớ vật lý PMP (pmpaddr0, pmpcfg0) cho S-mode
  • Cấu hình bộ định thời (timer interrupts) & lưu mhartid vào thanh ghi tp
  • Thực thi lệnh: mret  ══════► HẠ ĐẶC QUYỀN TỪ M-MODE XUỐNG S-MODE & NHẢY VÀO main()
       │
       ▼
kernel/main.c (main())   [S-mode]
  • Hart 0 khởi tạo: console, kinit (RAM), kvminit (bảng trang nhân), kvminithart (bật satp),
    procinit, trapinit, plicinit, binit, iinit, fileinit, virtio_disk_init...
  • Gọi userinit() tạo tiến trình đầu tiên (PID 1) nạp mã máy user/initcode.S
  • Bật cờ started = 1 đánh thức các hart phụ (cũng gọi kvminithart, trapinithart, plicinithart)
  • Tất cả các hart gọi scheduler() ──► Chọn chạy tiến trình PID 1
       │
       ▼
user/initcode.S          [U-mode, PID 1]
  • Nạp tham số: a0 = "/init", a1 = argv, a7 = SYS_exec (7)
  • Thực thi lệnh: ecall ══════► LỜI GỌI HỆ THỐNG ĐẦU TIÊN TRONG xv6
       │
       ▼
syscall() -> sys_exec("/init", argv) [S-mode]
  • Thay thế bộ nhớ PID 1 bằng tệp thực thi ELF /init từ ổ đĩa VirtIO
  • Trả về user space qua sret tại entry point của /init
       │
       ▼
user/init.c (/init)      [U-mode, PID 1]
  • Tạo thiết bị /console (mknod) nếu chưa có; mở làm fd 0, dup(0) -> fd 1, fd 2
  • Vòng lặp vô hạn: fork() + exec("sh", argv) khởi chạy Shell trên console & wait()!
```

### Bước 1: Boot Loader và `kernel/entry.S` (Machine Mode)

Khi máy tính RISC-V bật nguồn, phần cứng tự khởi tạo trong **Machine mode** với cơ chế phân trang tắt hoàn toàn (mọi địa chỉ dùng trực tiếp là địa chỉ vật lý). Bộ nạp khởi động (boot loader) nằm trong ROM đọc-only sẽ nạp ảnh nhị phân nhân xv6 vào RAM tại địa chỉ vật lý **`0x80000000`** rồi nhảy vào ký hiệu `_entry` (`kernel/entry.S:7`).

Tại sao nhân được đặt ở `0x80000000` mà không phải địa chỉ `0x0`? Bởi vì trên bản đồ phần cứng QEMU `virt`, toàn bộ dải địa chỉ vật lý thấp `0x00000000` đến `0x7FFFFFFF` được dành cho **boot ROM và các thanh ghi điều khiển thiết bị I/O ánh xạ bộ nhớ (MMIO)** như CLINT (`0x02000000`), PLIC (`0x0C000000`), UART0 (`0x10000000`) và VirtIO (`0x10001000`). RAM chính thực sự bắt đầu từ `0x80000000`.

Mã C không thể chạy nếu chưa có một ngăn xếp hợp lệ trong thanh ghi `sp`. Do đó nhiệm vụ cốt lõi của `_entry` là gán cho mỗi lõi CPU (`mhartid`) một vùng ngăn xếp riêng rộng 4096 byte nằm trong mảng tĩnh `stack0` khai báo ở `kernel/start.c:11`. Vì ngăn xếp trên RISC-V **phát triển từ địa chỉ cao xuống địa chỉ thấp (grows downward)**, `_entry` phải nạp đỉnh trên cùng của từng lát 4096 byte:

```riscv
# kernel/entry.S — Thiết lập ngăn xếp khởi động cho từng lõi CPU (hart)
.section .text
.global _entry
_entry:
        # sp = stack0 + (hartid * 4096) + 4096
        la sp, stack0         # Nạp địa chỉ cơ sở mảng stack0
        li a0, 1024*4         # Kích thước ngăn xếp mỗi CPU = 4096 byte
        csrr a1, mhartid      # Đọc chỉ số định danh lõi CPU (0, 1, 2, ...)
        addi a1, a1, 1        # +1 để trỏ tới ĐỈNH trên của ngăn xếp (vì stack mọc xuống)
        mul a0, a0, a1        # Tính độ lệch (hartid + 1) * 4096
        add sp, sp, a0        # Gán sp trỏ tới đỉnh ngăn xếp riêng của lõi này
        call start            # Đã có stack -> nhảy vào hàm C start() tại kernel/start.c
spin:
        j spin                # Không bao giờ chạy tới đây
```

### Bước 2: Chuyển từ Machine Mode sang Supervisor Mode trong `kernel/start.c`

Hàm `start()` (`kernel/start.c:15`) chạy trong Machine mode để thực hiện một loạt cấu hình đặc quyền mà Supervisor mode không được phép chạm vào, sau đó thực hiện một "cú hạ cánh có tính toán" xuống Supervisor mode.

RISC-V không có lệnh chuyên dụng kiểu "chuyển thẳng xuống S-mode"; thay vào đó nó dùng lệnh **`mret` (Machine Return)** — vốn thiết kế để quay lại S-mode sau khi xử lý bẫy ở M-mode. `start()` **giả lập trạng thái như thể vừa nhận một bẫy từ S-mode**:

1. **Đặt chế độ trước đó là Supervisor trong `mstatus`**: Xóa hai bit trường `MPP` (Machine Previous Privilege) rồi ghi giá trị `MSTATUS_MPP_S` (`01b`). Khi `mret` chạy, CPU sẽ chuyển chế độ hiện hành thành đúng giá trị ghi trong `MPP`.
2. **Đặt địa chỉ trả về `mepc = (uint64)main`**: Lệnh `mret` sẽ nạp giá trị `mepc` vào `pc`, nhờ vậy CPU nhảy thẳng vào đầu hàm `main()` ngay khi hạ xuống S-mode.
3. **Tắt dịch địa chỉ ảo tạm thời (`satp = 0`)**: Bảo đảm `main()` khởi chạy bằng địa chỉ vật lý thuần túy cho đến khi `kvminit()` dựng xong bảng trang nhân.
4. **Ủy quyền toàn bộ bẫy cho Supervisor mode**: Ghi `0xffff` vào `medeleg` (Machine Exception Delegation) và `mideleg` (Machine Interrupt Delegation) để mọi ngoại lệ (như `ecall` từ U-mode, lỗi trang) và ngắt thiết bị được gửi thẳng vào S-mode thay vì làm phiền M-mode; đồng thời bật các bit nhận ngắt tương ứng trong `sie`.
5. **Cấu hình PMP (Physical Memory Protection)**: Cấp quyền đọc/ghi/thực thi toàn bộ dải địa chỉ vật lý cho S-mode (nếu không cấu hình PMP, phần cứng RISC-V chuẩn sẽ chặn mọi truy cập RAM ngay khi rời khỏi M-mode!).
6. **Lập trình chip đồng hồ (Timer Interrupt)**: Cấu hình bộ định thời (CLINT hoặc mở rộng Sstc) để phát sinh ngắt đồng hồ định kỳ phục vụ lập lịch chia sẻ thời gian, và lưu `mhartid` vào thanh ghi `tp` (thread pointer) để mã S-mode luôn biết mình đang chạy trên lõi CPU nào (vì S-mode không được phép đọc trực tiếp CSR `mhartid`!).
7. **Thực thi `mret`**: CPU nguyên tử chuyển xuống Supervisor mode và nhảy ngay vào `main()` (`kernel/main.c:11`).

### Bước 3: `main()`, `userinit()`, Lời gọi Hệ thống Đầu tiên `initcode.S` và `/init`

Sau khi vào Supervisor mode tại `main()`, lõi CPU số 0 (`cpuid() == 0`) lần lượt khởi tạo toàn bộ các phân hệ của nhân: bảng console, bộ cấp phát RAM vật lý (`kinit`), bảng trang nhân (`kvminit`), kích hoạt phân trang trên lõi 0 (`kvminithart`), bảng tiến trình (`procinit`), vector bẫy (`trapinit`, `trapinithart`), bộ điều khiển ngắt (`plicinit`, `plicinithart`), bộ đệm đĩa (`binit`), bảng inode (`iinit`), bảng tệp (`fileinit`), ổ đĩa VirtIO (`virtio_disk_init`), và cuối cùng gọi **`userinit()`** (`kernel/proc.c:233`) để dựng nên tiến trình đầu tiên (PID 1).

Điều thú vị là nhân không thể nạp ngay tệp `/init` bằng `exec()` trong `userinit()`, bởi `exec()` đọc hệ thống tệp có thể phải ngủ chờ đĩa (cần ngữ cảnh một tiến trình đầy đủ đang chạy dưới sự điều hành của bộ lập lịch và ngắt đã bật). Thay vào đó, `userinit()` chép một đoạn mã máy siêu nhỏ biên dịch từ **`user/initcode.S`** vào trang bộ nhớ đầu tiên (địa chỉ ảo `0x0`) của PID 1 và đặt trạng thái là `RUNNABLE`.

Khi bộ lập lịch `scheduler()` chọn chạy PID 1 và trả về User mode, CPU thực thi `user/initcode.S` — thực hiện **lời gọi hệ thống đầu tiên trong lịch sử phiên chạy xv6**:

```riscv
# user/initcode.S — Chương trình người dùng đầu tiên gọi exec("/init", argv)
#include "syscall.h"

.globl start
start:
        la a0, init         # Tham số 1 (a0): con trỏ chuỗi "/init"
        la a1, argv         # Tham số 2 (a1): con trỏ mảng tham số { "/init", 0 }
        li a7, SYS_exec     # Thanh ghi a7: mã số lời gọi hệ thống SYS_exec (số 7)
        ecall               # Nhảy vào nhân thực thi exec("/init", argv)!

exit:
        li a7, SYS_exit     # Nếu exec() thất bại, lặp vô hạn gọi exit()
        ecall
        jal exit

init:
        .string "/init\0"

.p2align 2
argv:
        .quad init
        .quad 0
```

Luồng xử lý lời gọi hệ thống đầu tiên diễn ra trọn vẹn như sau:
1. Lệnh `ecall` đẩy CPU từ U-mode vào S-mode qua trang `trampoline`, lưu ngữ cảnh vào `trapframe`, rồi gọi `usertrap()` → `syscall()` (`kernel/syscall.c:132`).
2. `syscall()` đọc mã số lời gọi từ bản sao thanh ghi `a7` trong `trapframe` (`SYS_exec`), tra bảng con trỏ hàm `syscalls[]` (`kernel/syscall.c:107`) và gọi `sys_exec()`.
3. `sys_exec()` đọc tệp nhị phân ELF `/init` từ ổ đĩa VirtIO, thay thế sạch toàn bộ bộ nhớ và thanh ghi của PID 1 bằng chương trình `/init`, rồi trả về User mode ngay tại hàm `main()` của `/init`.
4. Chương trình **`user/init.c`** (`user/init.c:15`) kiểm tra và tạo tệp thiết bị `/console` bằng `mknod("console", CONSOLE, 0)` nếu chưa tồn tại, mở nó làm `fd 0` (`stdin`), sau đó gọi `dup(0)` hai lần để tạo `fd 1` (`stdout`) và `fd 2` (`stderr`).
5. Cuối cùng, `/init` bước vào vòng lặp vĩnh cửu: gọi `fork()` và `exec("sh", argv)` để khởi chạy **shell** trên console, rồi `wait()` canh chừng — nếu shell bị thoát, `/init` lại lập tức khởi động shell mới; đồng thời thu dọn mọi tiến trình mồ côi (orphan processes) bị bỏ lại trên hệ thống. Lúc này toàn bộ hệ điều hành đã chính thức hoạt động!

:::concept Tại sao `start.c` phải cấu hình PMP và lưu `mhartid` vào `tp` trước lệnh `mret`?
Nhiều người học khi đọc `kernel/start.c` thường thắc mắc hai dòng mã tưởng như bí ẩn: thiết lập hai thanh ghi `pmpaddr0`/`pmpcfg0` và lệnh `w_tp(id)`. Cả hai đều bắt nguồn trực tiếp từ thiết kế an ninh nghiêm ngặt của đặc tả đặc quyền RISC-V:

1. **Cơ chế Bảo vệ Bộ nhớ Vật lý — PMP (Physical Memory Protection)**:
   - Theo đặc tả RISC-V Privileged Architecture (phiên bản 1.11 trở đi), nếu bộ xử lý triển khai PMP nhưng chưa có mục PMP nào được cấu hình cho phép truy cập, thì **mặc định mọi truy cập đọc/ghi/thực thi từ S-mode và U-mode tới bất kỳ địa chỉ vật lý nào đều bị TỪ CHỐI bằng ngoại lệ Access Fault!** (Chỉ M-mode được miễn kiểm tra khi chưa bật cờ khóa).
   - Vì vậy, ngay trước khi hạ đặc quyền bằng `mret`, `start()` phải ghi `pmpaddr0 = 0x3fffffffffffffull` và `pmpcfg0 = 0xf` (chế độ TOR — Top of Range, cấp đủ quyền R/W/X cho toàn bộ dải địa chỉ vật lý 54-bit). Trong hệ thống thực (chẳng hạn dùng OpenSBI làm firmware M-mode), PMP chính là bức tường sắt ngăn nhân Linux ở S-mode đọc trộm mã bí mật hoặc khóa mật mã của firmware M-mode!
2. **Ẩn danh phần cứng lõi CPU ở S-mode (`mhartid` → `tp`)**:
   - Thanh ghi `mhartid` là CSR chỉ đọc ở M-mode; S-mode không thể thực thi `csrr a0, mhartid` (lệnh này sẽ nổ ngoại lệ Illegal Instruction!).
   - Thiết kế này có chủ đích: phần mềm M-mode (hoặc Hypervisor) có thể ảo hóa số hiệu lõi CPU trước khi trao cho S-mode. Do đó, `start()` đọc `r_mhartid()` một lần duy nhất ở M-mode và cất vào thanh ghi đa dụng `tp` (Thread Pointer — thanh ghi `x4`). Trong suốt thời gian vận hành ở nhân, hàm `cpuid()` chỉ cần đọc cực nhanh thanh ghi `tp` để truy xuất `cpus[cpuid()]` mà không bao giờ phải quay lại M-mode! (Và khi chuyển vào user space, `trampoline` lưu `tp` của nhân vào `trapframe->kernel_hartid` để không xung đột với `tp` của ứng dụng user).
:::

---

## 2.7. Mô hình Bảo mật (Security Model) trong Thiết kế Nhân

Một kỹ sư hệ điều hành phải luôn tự hỏi: **nhân đối phó thế nào với mã nguồn lỗi hoặc mã độc hại?** Vì chống lại kẻ tấn công có chủ đích (malice) luôn khó hơn hẳn việc chống lỗi vô tình (accidental bugs), mô hình bảo mật hệ điều hành được xây dựng trên giả định phòng thủ trước **kẻ thù chủ động ở không gian người dùng**.

### Giả định đối với Mã Người dùng (Untrusted User Code)

Nhân bắt buộc phải giả định rằng mã chạy ở User mode sẽ làm mọi thủ đoạn tinh vi nhất để phá sập nhân hoặc xâm nhập tiến trình khác:
- Cố giải tham chiếu con trỏ nằm ngoài không gian địa chỉ được cấp (như địa chỉ vùng nhớ nhân hoặc con trỏ null).
- Cố thực thi mọi mã lệnh RISC-V hợp lệ lẫn bất hợp lệ, kể cả các lệnh đặc quyền (`mret`, `sret`, `sfence.vma`).
- Cố đọc hoặc ghi các thanh ghi điều khiển trạng thái (CSR) của S-mode/M-mode.
- Cố truy cập trực tiếp địa chỉ MMIO của đĩa, UART hay PLIC.
- Truyền các tham số "độc hại" (crafted arguments) vào lời gọi hệ thống (ví dụ địa chỉ tràn số nguyên, chuỗi không có ký tự kết thúc `\0`, `fd` âm hoặc vượt quá `NOFILE`) nhằm lừa nhân ghi đè dữ liệu của chính nhân.

Mục tiêu bất di bất dịch của nhân là khóa chặt mỗi tiến trình người dùng trong đúng ba quyền năng hợp pháp:
1. Đọc/ghi/thực thi **chỉ** trong bộ nhớ người dùng của riêng nó (tuân theo cờ `PTE_R/W/X/U`).
2. Sử dụng **32 thanh ghi đa dụng** RISC-V.
3. Tác động lên nhân và các tiến trình khác **duy nhất** thông qua các kênh được thiết kế sẵn bởi giao diện lời gọi hệ thống.

Mọi hành vi vượt ngoài ba giới hạn này đều phải bị ngăn chặn tuyệt đối.

### Giả định đối với Mã Nhân và Phần cứng (Trusted Computing Base)

Ngược lại, trong phân tích cơ bản như ở xv6, **mã nguồn nhân** được giả định viết bởi các lập trình viên cẩn trọng, thiện chí, không có lỗi nghiêm trọng và tuân thủ mọi bất biến nội bộ (ví dụ dùng đúng quy tắc khóa `spinlock`, không làm tràn `kstack`). Tương tự, **phần cứng** (CPU RISC-V, RAM, bộ điều khiển đĩa) được giả định hoạt động đúng hệt đặc tả, không có lỗi phần cứng.

Tuy nhiên, cuốn sách thẳng thắn chỉ ra **bốn kẽ hở khắc nghiệt của thế giới thực**:
1. **Tấn công cạn kiệt tài nguyên (Resource Exhaustion / DoS)**: Rất khó ngăn một chương trình người dùng hợp pháp đánh sập hoặc làm tê liệt hệ thống bằng cách nuốt sạch tài nguyên dùng chung — như bom `fork()` chiếm trọn bảng tiến trình, ghi đầy 100% dung lượng đĩa hay đốt hết CPU (xv6 chưa có cơ chế quota hay cgroups để chống loại tấn công này).
2. **Lỗi trong nhân không thể tránh khỏi**: Trên thực tế, gần như bất khả thi khi viết hàng chục triệu dòng mã C nhân hoàn toàn sạch lỗi. Ngay cả các nhân trưởng thành nhất như Linux hay Windows vẫn liên tục phát hiện lỗ hổng leo thang đặc quyền (Local Privilege Escalation — LPE). Vì vậy, nhân sản xuất luôn phải nhúng sẵn các lớp phòng thủ chiều sâu (defense-in-depth): kiểm tra bất biến (`assert`/`BUG_ON`), trang bảo vệ ngăn xếp nhân (kernel stack guard pages), kiểm tra kiểu chặt chẽ, KASLR, và không tin tưởng dữ liệu phần cứng ngoại vi.
3. **Lỗi phần cứng vi kiến trúc**: Phần cứng hiện đại có thể chứa lỗi thực thi suy đoán (như Meltdown, Spectre, Foreshadow) phá vỡ giả định cô lập của bảng trang và chế độ đặc quyền!
4. **Ranh giới User/Kernel bị làm mờ**: Một số tiến trình người dùng đặc quyền (daemon chạy quyền `root` như `systemd`, `dbus`) về bản chất là phần mở rộng của hệ điều hành; và ngược lại, nhiều nhân cho phép mã đặc quyền nạp động mô-đun mới thẳng vào không gian nhân (Loadable Kernel Modules — LKM trên Linux).

:::concept Trách nhiệm kép của Ranh giới Bảo vệ: Tại sao Nhân KHÔNG BAO GIỜ được tin Con trỏ từ User Space?
Một trong những nguồn lỗ hổng an ninh kinh điển nhất mọi thời đại trong các nhân monolithic là lỗi **"Confused Deputy" (Người đại diện bị lừa)** khi xử lý con trỏ truyền qua lời gọi hệ thống.

Xét lời gọi `read(fd, user_buf, n)` từ một tiến trình độc hại. Giả sử kẻ tấn công cố tình truyền `user_buf = 0x80001000` (địa chỉ của chính mã lệnh nhân trong RAM vật lý) hoặc một địa chỉ của tiến trình khác. Vì hàm `sys_read()` đang thực thi trong **Supervisor mode**, CPU cho phép mã nhân đọc và ghi vào bất kỳ địa chỉ nào hợp lệ trong bảng trang nhân! Nếu mã nhân ngây thơ dùng thẳng `user_buf` để ghi dữ liệu từ tệp vào bộ nhớ, chính nhân sẽ tự tay dùng đặc quyền S-mode của mình để **ghi đè mã độc từ tệp lên vùng mã nhân**!

xv6 ngăn chặn triệt để kịch bản này nhờ **hai lớp tường lửa kiến trúc**:
1. **Tách rời hoàn toàn bảng trang Nhân và bảng trang Người dùng**: Khi vào S-mode, `satp` trỏ sang bảng trang nhân chứ không chứa ánh xạ bộ nhớ người dùng, do đó mã nhân về mặt cú pháp không thể giải tham chiếu trực tiếp con trỏ người dùng (mọi truy cập buộc phải đi qua cổng kiểm duyệt `copyin`/`copyout`/`copyinstr`).
2. **Kiểm tra cờ `PTE_U` bắt buộc trong `walkaddr()`**: Mỗi khi dịch địa chỉ `user_buf` trong bảng trang của tiến trình `p->pagetable`, hàm `walkaddr()` (`kernel/vm.c:109`) kiểm tra đồng thời `va < MAXVA`, `(pte & PTE_V) != 0` **và đặc biệt `(pte & PTE_U) != 0`**. Nhờ vậy, ngay cả khi kẻ tấn công truyền địa chỉ `TRAMPOLINE` hay `TRAPFRAME` (vốn có mặt trong `p->pagetable` nhưng **không có cờ `PTE_U`**), `walkaddr()` lập tức phát hiện và từ chối!
:::

---

## 2.8. Đối chiếu Thế giới Thực (Real World) & Tiến hóa Kiến trúc RISC-V và Nhân OS

Hầu hết các hệ điều hành hiện đại đều kế thừa mô hình tiến trình của Unix/xv6, nhưng bổ sung **đa luồng bên trong một tiến trình (multi-threading)** để một ứng dụng duy nhất có thể khai thác song song hàng chục lõi CPU. Điều này kéo theo sự phức tạp đáng kể trong cả nội bộ nhân lẫn giao diện lời gọi hệ thống — ví dụ lời gọi `clone()` của Linux là phiên bản tổng quát hóa của `fork()`, cho phép chỉ định chi li tập cờ (flags) xem luồng mới sẽ chia sẻ hay tách riêng không gian địa chỉ (`CLONE_VM`), bảng bộ mô tả tệp (`CLONE_FILES`), bảng xử lý tín hiệu (`CLONE_SIGHAND`) hay thư mục gốc.

:::modern2026 RISC-V RVA23, Mở rộng Ảo hóa Hypervisor (H), Rust-for-Linux và Khả năng Mở rộng An toàn eBPF năm 2026 | status=evolved
Kể từ khi bản xv6 RISC-V ra đời nhắm tới tập lệnh nền RV64GC tối giản (3 chế độ M/S/U, nhân viết 100% bằng C không an toàn bộ nhớ), cả kiến trúc phần cứng RISC-V lẫn kỹ nghệ xây dựng nhân hệ điều hành năm 2026 đã có những bước nhảy vọt mang tính bước ngoặt:

1. **Hồ sơ chuẩn hóa RISC-V RVA23 (Application Processor Profile)**:
   - Một thách thức lớn của hệ sinh thái RISC-V giai đoạn đầu là sự phân mảnh mở rộng (extension fragmentation), khiến các bản phân phối Linux gặp khó khi biên dịch một ảnh nhị phân chuẩn chung.
   - Được phê chuẩn cuối năm 2024 và trở thành chuẩn mực phần cứng máy chủ/PC RISC-V năm 2025–2026, hồ sơ **RVA23U64 / RVA23S64** thống nhất bắt buộc hàng loạt năng lực hiện đại mà xv6 chưa khai thác:
     - **Vector Extension (`V` 1.0)** làm chuẩn bắt buộc thay thế SIMD truyền thống.
     - **Mở rộng bộ định thời S-mode (`Sstc`)**: Cho phép nhân S-mode tự lập trình thanh ghi `stimecmp` trực tiếp mà **không cần bẫy tốn kém lên M-mode (SBI)** mỗi lần đặt lại timer interrupt (xv6 Rev 4 mới nhất đã bắt đầu tận dụng Sstc để bỏ hoàn toàn `timervec` ở M-mode!).
     - **Bảo vệ an ninh phần cứng (`Zicfilp` / `Zicfiss`)**: Hỗ trợ Control-Flow Integrity (Landing Pads & Shadow Stack) chống tấn công ROP/JOP ngay ở cấp độ tập lệnh, cùng mở rộng **`Svpbmt`** (thuộc tính vùng nhớ theo từng trang) và **`Svnapot`** (gộp trang liên tiếp tăng độ phủ TLB).

2. **Chế độ Đặc quyền thứ tư: Mở rộng Ảo hóa RISC-V Hypervisor (`H` Extension)**:
   - Mô hình 3 chế độ `M → S → U` của xv6 không đủ để chạy máy ảo (VM) hiệu năng cao vì cả Hypervisor (KVM) lẫn nhân hệ điều hành khách (Guest OS) đều đòi hỏi chạy ở Supervisor mode.
   - Mở rộng **`H` (Hypervisor Extension)** — nay là yêu cầu chuẩn trong RVA23S64 — biến S-mode thành **HS-mode (Hypervisor-extended Supervisor)** và bổ sung hai chế độ ảo hóa phần cứng trực giao: **VS-mode (Virtual Supervisor)** cho nhân khách và **VU-mode (Virtual User)** cho ứng dụng khách.
   - Phần cứng hỗ trợ **dịch địa chỉ hai giai đoạn (Two-Stage Address Translation)**: GVA (Guest Virtual Address) → GPA (Guest Physical Address qua `vsatp`) → HPA (Host Physical Address qua `hgatp`), đồng thời ảo hóa ngắt trực tiếp qua chuẩn **AIA (Advanced Interrupt Architecture — IMSIC/APLIC)** thay thế PLIC cổ điển, giúp KVM trên RISC-V đạt hiệu năng gần tương đương bare-metal.

3. **Giải bài toán "Lỗi nhân chí mạng" của Monolithic Kernel mà không cần viết lại thành Microkernel: Rust-for-Linux & eBPF**:
   - Như Mục 2.3 và 2.7 chỉ ra, điểm yếu chí mạng của nhân nguyên khối là hàng triệu dòng mã C (đặc biệt ở tầng driver) đầy rẫy lỗ hổng tràn bộ đệm, use-after-free và data race. Thay vì đập bỏ Linux để chuyển sang microkernel (chịu phạt IPC), cộng đồng nhân năm 2026 tấn công trực diện vào bài toán an toàn theo hai hướng đột phá:
     - **Rust-for-Linux**: Từ Linux 6.1 đến 6.12+ và bước vào giai đoạn sản xuất rộng rãi năm 2025–2026 (với các trình điều khiển thực tế như NVMe, DRM/GPU Nova & Tyr, PHY mạng, Android Binder viết bằng Rust), hệ thống **kiểm tra quyền sở hữu và vòng đời lúc biên dịch (borrow checker)** của Rust loại bỏ triệt để nhóm lỗi an toàn bộ nhớ (vốn chiếm ~65–70% lỗ hổng CVE nhân Linux) ngay ở bước biên dịch mà **không tốn chi phí runtime hay chuyển ngữ cảnh IPC**.
     - **eBPF (Extended Berkeley Packet Filter)**: Biến nhân monolithic thành một nền tảng có thể **lập trình mở rộng an toàn từ user space** mà không cần nạp Loadable Kernel Module (LKM) nguy hiểm. Chương trình eBPF đi qua một **trình kiểm chứng tĩnh (in-kernel Verifier)** chứng minh nó không lặp vô hạn, không truy cập con trỏ ngoài biên, không rò rỉ dữ liệu nhân, rồi được biên dịch JIT sang mã máy bản địa chạy ngay trong không gian nhân cho mạng (XDP), bảo mật (LSM), quan sát hệ thống và thậm chí cả **bộ lập lịch CPU tùy biến (`sched_ext`)** từ Linux 6.12!
:::

---

## 2.9. Bài tập Thực hành Chương 2 (Phân tích Kỹ thuật)

Cuối Chương 2, sách xv6 đề xuất bài tập:

> **Bài tập 2.1 (Thêm lời gọi hệ thống đo bộ nhớ trống)**: Bổ sung một lời gọi hệ thống mới vào xv6 trả về tổng dung lượng bộ nhớ vật lý còn trống (free memory) hiện có trong hệ thống.

**Lộ trình triển khai đầy đủ xuyên suốt kiến trúc nhân xv6**:
1. **Khai báo mã số lời gọi hệ thống**: Thêm `#define SYS_freemem 22` vào `kernel/syscall.h`.
2. **Tạo stub người dùng (User-space wrapper)**: Khai báo nguyên mẫu `uint64 freemem(void);` trong `user/user.h` và thêm dòng `entry("freemem");` vào kịch bản sinh hợp ngữ `user/usys.pl` (tự động sinh lệnh `li a7, SYS_freemem; ecall; ret`).
3. **Đăng ký vào bảng điều phối nhân**: Khai báo `extern uint64 sys_freemem(void);` và ánh xạ `[SYS_freemem] sys_freemem,` trong mảng `syscalls[]` tại `kernel/syscall.c`.
4. **Cài đặt hàm đếm trang trống trong `kernel/kalloc.c`**: Viết hàm `uint64 kfreemem(void)` — bắt buộc **giữ khóa `acquire(&kmem.lock)`** trước khi duyệt danh sách liên kết `kmem.freelist` để tránh race condition với các lõi CPU khác đang gọi `kalloc()`/`kfree()`, đếm số nút `count`, nhả khóa `release(&kmem.lock)` và trả về `count * PGSIZE` (số byte trống).
5. **Nối vào `sys_freemem()`**: Khai báo `kfreemem` trong `kernel/defs.h`, cài đặt `uint64 sys_freemem(void) { return kfreemem(); }` trong `kernel/sysproc.c`. Lưu ý rằng giá trị trả về của `sys_freemem()` sẽ tự động được `syscall()` ghi vào `p->trapframe->a0` để trả về cho chương trình người dùng!
