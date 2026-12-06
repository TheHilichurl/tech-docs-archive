# Chương 3: Bảng trang Sv39 & Quản lý Bộ nhớ Ảo

**Bảng trang (Page tables)** là cơ chế phổ biến và mạnh mẽ nhất giúp hệ điều hành cấp cho mỗi tiến trình một không gian địa chỉ riêng biệt và cô lập. Bảng trang định nghĩa ý nghĩa thực sự của mọi địa chỉ bộ nhớ mà chương trình chạm tới, đồng thời quy định chính xác vùng RAM vật lý nào được phép đọc, ghi hoặc thực thi. Chúng cho phép xv6 cô lập hoàn toàn bộ nhớ giữa các tiến trình và đa hợp nhiều không gian địa chỉ lên chung một thanh RAM vật lý duy nhất.

Lý do bảng trang trở thành nền tảng không thể thay thế trong thiết kế hệ điều hành là vì nó chèn thêm một **tầng gián tiếp (level of indirection)** giữa CPU và RAM, mở khóa hàng loạt kỹ thuật tinh vi. Ngay trong nhân xv6 tối giản, ta đã thấy hai thủ thuật kinh điển nhờ tầng gián tiếp này: (1) ánh xạ **cùng một trang vật lý** (trang cầu nối `trampoline`) vào mọi không gian địa chỉ người dùng lẫn nhân ở cùng một địa chỉ ảo; và (2) đặt một **trang bảo vệ không ánh xạ (unmapped guard page)** ngay bên dưới mọi ngăn xếp nhân và ngăn xếp người dùng để bắt lỗi tràn ngăn xếp ngay lập tức. Chương này giải phẫu trọn vẹn phần cứng phân trang RISC-V **Sv39** cùng toàn bộ mã nguồn quản lý bộ nhớ ảo (`vm.c`), bộ cấp phát trang vật lý (`kalloc.c`), lời gọi `sbrk()` và trình nạp ELF `exec()` trong xv6.

---

## 3.1. Phần cứng Phân trang RISC-V Sv39 (Paging Hardware)

Mọi lệnh máy RISC-V có giải tham chiếu bộ nhớ (như `ld`, `sd`, `lw`, `sw`, `jal`, nạp lệnh từ `pc`) — ở cả chế độ người dùng lẫn chế độ nhân sau khi bật phân trang — đều thao tác trên **địa chỉ ảo (Virtual Address — VA)**. Trong khi đó, các ô nhớ thực trong RAM lại được đánh địa chỉ bằng **địa chỉ vật lý (Physical Address — PA)**. Bộ phận phần cứng quản lý bộ nhớ (**MMU — Memory Management Unit**) của CPU RISC-V đóng vai trò cầu nối, dịch từng địa chỉ ảo sang địa chỉ vật lý thông qua bảng trang.

### Cấu trúc Bit Địa chỉ Ảo Sv39 và Địa chỉ Vật lý 56-bit

xv6 vận hành ở chế độ phân trang **Sv39** của RISC-V 64-bit:
- Trong một địa chỉ ảo 64-bit, phần cứng **chỉ sử dụng 39 bit thấp** (bit `0..38`); **25 bit cao** (bit `39..63`) không tham gia vào phép tra cứu (theo đặc tả RISC-V, chúng phải mở rộng dấu giống bit `38` để địa chỉ là *canonical*).
- Độ mịn quản lý ánh xạ là từng **trang (page)** căn chỉnh kích thước $2^{12} = 4096\text{ byte}$ (`PGSIZE = 4096`), do đó **12 bit thấp** (bit `0..11`) là độ lệch nội trang (**page offset**), được sao chép nguyên vẹn từ địa chỉ ảo sang địa chỉ vật lý.
- **27 bit còn lại** (bit `12..38`) là **chỉ số trang ảo (Virtual Page Number — VPN)**. Về mặt logic đơn giản nhất (Hình 3.1), ta có thể tưởng tượng bảng trang là một mảng phẳng khổng lồ gồm $2^{27} = 134{,}217{,}728$ **mục bảng trang (Page Table Entries — PTEs)**. Mỗi PTE rộng 64 bit (8 byte), chứa một **Số trang vật lý 44-bit (Physical Page Number — PPN)** cùng 10 bit cờ điều khiển.
- Khi ghép **44-bit PPN** từ PTE với **12-bit Offset** từ địa chỉ ảo, phần cứng thu được **địa chỉ vật lý 56-bit** (đủ định địa chỉ $2^{56}$ byte RAM và thanh ghi thiết bị MMIO; thậm chí định dạng PTE 64-bit vẫn còn dư 10 bit dự phòng cho tương lai).
- Các kiến trúc sư RISC-V chọn $2^{39} = 512\text{ GiB}$ làm không gian địa chỉ ảo tiêu chuẩn Sv39 vì đủ lớn cho đa số ứng dụng, và khi cần nhiều hơn họ định nghĩa sẵn **Sv48** (48-bit VA, 4 cấp) và **Sv57** (57-bit VA, 5 cấp).

### Cấu trúc Cây 3 cấp (Three-Level Radix Tree) của Sv39

Nếu thực sự lưu bảng trang dưới dạng một mảng phẳng liên tục gồm $2^{27}$ PTE (8 byte mỗi PTE), riêng **một bảng trang cho một tiến trình** sẽ ngốn tới:

$$
2^{27} \times 8\text{ byte} = 2^{30}\text{ byte} = 1\text{ GiB RAM vật lý!}
$$

Với máy 128 MiB RAM như QEMU chạy xv6, cách làm mảng phẳng hoàn toàn bất khả thi. Để giải quyết triệt để bài toán tiêu tốn bộ nhớ, phần cứng Sv39 tổ chức bảng trang dưới dạng **cây phân cấp 3 tầng (three-level radix tree)** lưu trong RAM vật lý:

```text
Địa chỉ ảo 64-bit (Sv39):
 63                 39 38       30 29       21 20       12 11             0
+---------------------+-----------+-----------+-----------+---------------+
|  EXT (25 bit, =b38) |  L2 (9b)  |  L1 (9b)  |  L0 (9b)  |  Offset (12b) |
+---------------------+-----+-----+-----+-----+-----+-----+-------+-------+
                            |           |           |             |
            +---------------+           |           |             |
            v                           |           |             |
   [satp] -> Root Page Dir (L2)         |           |             |
             512 PTE x 8B = 4096B       |           |             |
             +-------------------+      |           |             |
             | ...               |      |           |             |
             | PTE[L2] -> PPN_1  |--+   |           |             |
             +-------------------+  |   |           |             |
                                    v   v           |             |
                            Page Dir (L1)           |             |
                            512 PTE x 8B = 4096B    |             |
                            +-------------------+   |             |
                            | PTE[L1] -> PPN_0  |-+ |             |
                            +-------------------+ | |             |
                                                  v v             |
                                          Page Table (L0)         |
                                          512 PTE x 8B = 4096B    |
                                          +-------------------+   |
                                          | PTE[L0] -> PPN    |   |
                                          +---------+---------+   |
                                                    |             |
                                                    v             v
Địa chỉ vật lý 56-bit:               +-----------------------+---------------+
                                     |       PPN (44 bit)    |  Offset (12b) |
                                     +-----------------------+---------------+
```

*Hình 3.2: Cơ chế dịch địa chỉ 3 cấp của phần cứng RISC-V Sv39.*

Mỗi nút của cây là một **trang bảng trang (page-table page)** kích thước đúng 4096 byte, chứa chính xác $4096 / 8 = 512 = 2^9$ mục PTE. Con số 27 bit VPN được chẻ thành ba chỉ số 9-bit:
1. **Cấp 2 (Root — bit `38..30`)**: 9 bit cao nhất chọn 1 trong 512 PTE ở trang thư mục gốc (địa chỉ vật lý lưu trong thanh ghi `satp`). PTE này trỏ tới địa chỉ vật lý của một trang thư mục Cấp 1.
2. **Cấp 1 (Intermediate — bit `29..21`)**: 9 bit giữa chọn 1 trong 512 PTE ở trang Cấp 1, trỏ tới trang bảng trang Cấp 0.
3. **Cấp 0 (Leaf — bit `20..12`)**: 9 bit cuối chọn 1 trong 512 PTE ở trang lá Cấp 0; PPN 44-bit trong PTE lá này ghép với 12-bit Offset tạo thành địa chỉ vật lý 56-bit cuối cùng.

Nếu ở bất kỳ tầng nào trong 3 bước trên, PTE tương ứng không hợp lệ (`PTE_V == 0`) hoặc vi phạm quyền truy cập, phần cứng lập tức dừng phép dịch và phát sinh **ngoại lệ lỗi trang (page-fault exception)** để nhân xử lý (Chương 4).

**Hiệu quả tiết kiệm bộ nhớ ngoạn mục**: Trong trường hợp phổ biến khi một ứng dụng nhỏ chỉ dùng vài trang nhớ bắt đầu từ địa chỉ `0`, các mục từ `1` đến `511` của trang gốc L2 đều để trống (`PTE_V = 0`). Khi đó nhân **không cần cấp phát** 511 trang thư mục trung gian L1 và càng không cần cấp phát $511 \times 512 = 261{,}632$ trang lá L0 phía dưới chúng! Cả không gian địa chỉ ảo 512 GiB của tiến trình nhỏ chỉ tốn vỏn vẹn **3 trang vật lý (12 KiB)** cho toàn bộ cây bảng trang (1 trang L2 + 1 trang L1 + 1 trang L0).

### Cấu trúc Bit của Mục Bảng trang (PTE) và Các Cờ Quyền

Mỗi mục PTE 64-bit có cấu trúc bit chính xác (định nghĩa trong `kernel/riscv.h`) như sau:

```text
 63        54 53                                    10 9   8 7 6 5 4 3 2 1 0
+------------+----------------------------------------+-----+-+-+-+-+-+-+-+-+
| Reserved   |          PPN (44 bit)                  | RSW |D|A|G|U|X|W|R|V|
| (10 bit)   |   PPN[2](26b) | PPN[1](9b) | PPN[0](9b)| (2b)| | | | | | | | |
+------------+----------------------------------------+-----+-+-+-+-+-+-+-+-+
```

| Bit | Ký hiệu & Macro xv6 | Chức năng phần cứng trong Sv39 |
| :---: | :--- | :--- |
| `0` | **`V`** (`PTE_V`) | **Valid**: Mục PTE có hợp lệ không. Nếu `V = 0`, mọi truy cập đều nổ page fault; 63 bit còn lại bị phần cứng bỏ qua. |
| `1` | **`R`** (`PTE_R`) | **Readable**: Cho phép lệnh đọc (load) dữ liệu từ trang này. |
| `2` | **`W`** (`PTE_W`) | **Writable**: Cho phép lệnh ghi (store) dữ liệu vào trang này (lưu ý: tổ hợp `W=1, R=0` là bất hợp lệ/dự phòng trong RISC-V). |
| `3` | **`X`** (`PTE_X`) | **Executable**: Cho phép CPU nạp và thực thi nội dung trang này như lệnh máy. |
| `4` | **`U`** (`PTE_U`) | **User**: Nếu `U = 1`, mã ở User mode được phép truy cập trang (theo các cờ R/W/X); nếu `U = 0`, trang chỉ truy cập được ở Supervisor mode. |
| `5` | **`G`** (`PTE_G`) | **Global**: Đánh dấu ánh xạ toàn cục tồn tại chung across mọi không gian địa chỉ (giúp TLB không cần xả khi đổi ASID; xv6 không dùng). |
| `6` | **`A`** (`PTE_A`) | **Accessed**: Phần cứng (hoặc nhân) đánh dấu trang đã được đọc/ghi/chạy kể từ lần xóa cờ gần nhất (hữu ích cho thuật toán thay thế trang LRU). |
| `7` | **`D`** (`PTE_D`) | **Dirty**: Đánh dấu trang đã bị ghi sửa đổi (luôn bằng `0` ở PTE thư mục trung gian; hữu ích để biết có cần ghi lại xuống đĩa khi đẩy trang ra swap không). |
| `8–9` | **`RSW`** | **Reserved for Supervisor Software**: 2 bit dành riêng cho phần mềm nhân tự định nghĩa (rất thường dùng để đánh dấu trang Copy-on-Write!). |
| `10–53` | **`PPN`** | **Physical Page Number (44 bit)**: Chuyển đổi qua lại với địa chỉ vật lý bằng `PA2PTE(pa) = ((pa >> 12) << 10)` và `PTE2PA(pte) = ((pte >> 10) << 12)`. |

> **Quy tắc phân biệt PTE Thư mục (Non-leaf) và PTE Lá (Leaf)**: Trong đặc tả RISC-V, nếu `PTE_V == 1` và **cả ba bit `R = W = X = 0`**, PTE đó là con trỏ trỏ xuống trang bảng trang cấp thấp hơn. Ngược lại, nếu ít nhất một trong ba bit `R`, `W`, hoặc `X` bằng `1`, PTE đó là **PTE lá** kết thúc quá trình tra cứu (điều này cho phép tạo siêu trang 2 MiB ngay ở cấp L1 hoặc 1 GiB ngay ở cấp L2!).

### Thanh ghi `satp`, Bộ nhớ đệm TLB và Lệnh `sfence.vma`

Để ra lệnh cho một lõi CPU sử dụng bảng trang nào, nhân ghi địa chỉ vật lý của trang gốc L2 vào thanh ghi điều khiển **`satp` (Supervisor Address Translation and Protection)**:

```text
 63    60 59             44 43                                             0
+--------+-----------------+------------------------------------------------+
|  MODE  |   ASID (16b)    |              Root Page Table PPN (44b)         |
+--------+-----------------+------------------------------------------------+
  8=Sv39   (xv6 đặt = 0)     (root_pa >> 12)
```

Trong xv6, macro `MAKE_SATP(pagetable)` dựng giá trị `satp` bằng `(8L << 60) | (((uint64)pagetable) >> 12)`. Mỗi lõi CPU có thanh ghi `satp` độc lập, nhờ vậy trên hệ thống đa lõi, lõi 0 và lõi 1 có thể chạy đồng thời hai tiến trình khác nhau với hai bảng trang hoàn toàn tách biệt.

**Vấn đề hiệu năng 3 lần truy cập RAM và TLB**: Dù việc đi bộ 3 tầng cây bảng trang (hardware page-table walk) được thực hiện bằng phần cứng, mỗi lệnh `ld`/`sd` đơn lẻ trên lý thuyết sẽ phải tốn thêm **3 lần đọc RAM** chỉ để lấy PTE L2 → L1 → L0 trước khi đọc được dữ liệu thật — làm chậm CPU đi 4 lần! Để xóa bỏ gánh nặng này, mỗi lõi RISC-V tích hợp một bộ nhớ đệm phần cứng siêu tốc gọi là **TLB (Translation Look-aside Buffer)** lưu sẵn các cặp dịch `(VPN → PPN, Flags)` vừa dùng gần đây.

**Bắt buộc xả TLB với `sfence.vma`**: Phần cứng TLB **không tự động biết** khi phần mềm nhân sửa đổi PTE trong RAM hay nạp bảng trang mới vào `satp`. Nếu nhân đổi bảng trang mà không xả TLB, TLB có thể tái sử dụng bản ánh xạ cũ trỏ tới một trang vật lý nay đã bị cấp phát cho tiến trình khác — gây ra lỗ hổng rò rỉ hoặc ghi đè bộ nhớ cực kỳ nghiêm trọng giữa các tiến trình! Vì vậy, RISC-V cung cấp lệnh **`sfence.vma`** để xả TLB của lõi CPU hiện tại.

xv6 thực thi `sfence.vma` ở hai thời điểm then chốt (trong `kvminithart` và trong `trampoline.S:89`), và **gọi `sfence.vma` cả TRƯỚC lẫn SAU khi ghi `satp`**:
1. **`sfence.vma` trước khi đổi `satp`**: Đóng vai trò rào chắn bộ nhớ (memory barrier), ép CPU hoàn tất mọi lệnh đọc/ghi đang tồn đọng bằng bảng trang cũ và đảm bảo mọi ghi sửa đổi vào bảng trang mới đã thực sự hiện diện trong bộ nhớ.
2. **Ghi `satp`** (`csrw satp, ...`): Chuyển sang trang gốc bảng trang mới.
3. **`sfence.vma` sau khi đổi `satp`**: Xóa sạch mọi mục TLB cũ còn sót lại của không gian địa chỉ trước đó để các lệnh tiếp theo tra cứu chuẩn xác theo bảng trang mới.

*(Trên các CPU RISC-V hỗ trợ **ASID — Address Space Identifiers**, nhân có thể gắn thẻ mã không gian địa chỉ 16-bit vào `satp` để các mục TLB của nhiều tiến trình chung sống trong TLB mà không phải xả sạch mỗi khi chuyển ngữ cảnh; xv6 bỏ qua ASID để giữ mã đơn giản).*

### Chuẩn hóa Thuật ngữ Bộ nhớ

Để tránh nhầm lẫn xuyên suốt các chương sau, cần phân biệt rành mạch bốn khái niệm:
- **Bộ nhớ vật lý (Physical memory)**: Các ô nhớ thực trong thanh RAM, đánh số bằng *địa chỉ vật lý*.
- **Không gian địa chỉ (Address space)**: Tập hợp các *địa chỉ ảo* hợp lệ trong một bảng trang cụ thể (mỗi tiến trình có một user address space riêng; nhân có một kernel address space riêng).
- **Bộ nhớ người dùng (User memory)**: Không gian địa chỉ người dùng của tiến trình kết hợp với các trang vật lý mà bảng trang cho phép tiến trình truy cập.
- **Bộ nhớ ảo (Virtual memory)**: Tổng thể các ý tưởng và kỹ thuật xoay quanh quản lý bảng trang nhằm đạt cô lập, bảo vệ và tối ưu hóa sử dụng RAM.

---

## 3.2. Không gian Địa chỉ Nhân (Kernel Address Space) & Ánh xạ Trực tiếp

xv6 duy trì **một bảng trang riêng cho từng tiến trình** mô tả không gian địa chỉ người dùng của nó, cộng thêm **duy nhất một bảng trang toàn cục cho nhân** mô tả không gian địa chỉ nhân (hằng số bố cục khai báo trong `kernel/memlayout.h`).

Trên bo mạch giả lập QEMU `virt`, bản đồ địa chỉ vật lý mà phần cứng trình ra gồm:
- **Từ `0x00000000` đến dưới `0x80000000`**: Boot ROM và các **thanh ghi điều khiển thiết bị I/O ánh xạ bộ nhớ (MMIO)** — khi nhân đọc/ghi vào các địa chỉ đặc biệt này (CLINT `0x02000000`, PLIC `0x0C000000`, UART0 `0x10000000`, VirtIO disk `0x10001000`), bus phần cứng định tuyến tín hiệu thẳng tới chip ngoại vi thay vì RAM.
- **Từ `KERNBASE = 0x80000000` đến `PHYSTOP = 0x88000000`**: Vùng bộ nhớ **RAM vật lý 128 MiB** nơi nhân xv6 được nạp vào và quản lý.

```text
  Không gian Địa chỉ Ảo Nhân (Kernel VA)       Không gian Địa chỉ Vật lý (PA)
  ======================================       ==============================
  MAXVA (0x3fffffffff)                         2^56 - 1
  +------------------------+                   +------------------------+
  | Trampoline       (R-X) | ----+             | Chưa sử dụng / I/O khác|
  +------------------------+     |             +------------------------+
  | Kstack 0         (RW-) | ---+|             PHYSTOP (0x88000000)
  +------------------------+    ||             +------------------------+
  | Guard page       (---) |    ||             |                        |
  +------------------------+    ||             |   RAM trống (Free mem) |
  | Kstack 1         (RW-) | --+||             |   (chứa cả kstack vật  |
  +------------------------+   |||             |    lý & user pages)    |
  | Guard page       (---) |   |||             +------------------------+
  +------------------------+   |||             | Kernel data            |
  |      ... (trống) ...   |   |||             +------------------------+
  +------------------------+   |||             | Kernel text (+trampol.)|
  PHYSTOP (0x88000000)         |||             KERNBASE (0x80000000)
  +------------------------+   |||             +------------------------+
  | Free memory      (RW-) | ===||===========> | RAM 0x80000000..0x88M  |
  +------------------------+   |||  (Ánh xạ    | (Ánh xạ 1-1: VA == PA) |
  | Kernel data      (RW-) | ===||== trực tiếp)|                        |
  +------------------------+   |||             +------------------------+
  | Kernel text      (R-X) | ===|+===========> |                        |
  KERNBASE (0x80000000)        ||              +------------------------+
  +------------------------+   ||              0x10001000 VIRTIO disk
  | VIRTIO disk      (RW-) | ==||============> 0x10000000 UART0
  | UART0            (RW-) | ==||============> 0x0C000000 PLIC
  | PLIC             (RW-) | ==||============> 0x02000000 CLINT
  +------------------------+                   0x00001000 boot ROM
  0x00000000                                   0x00000000
```

*Hình 3.3: Đối chiếu Không gian Địa chỉ Ảo Nhân xv6 (trái) và Không gian Địa chỉ Vật lý (phải).*

### Nguyên lý Ánh xạ Trực tiếp (Direct Mapping / Identity Mapping)

xv6 áp dụng chiến lược **ánh xạ trực tiếp (`VA == PA`)** cho toàn bộ RAM vật lý (`KERNBASE` đến `PHYSTOP`) và các thanh ghi thiết bị MMIO (UART0, VirtIO, PLIC). Ví dụ, mã nhân nằm ở `0x80000000` ở cả địa chỉ ảo nhân lẫn địa chỉ vật lý.

Ưu điểm lớn của ánh xạ trực tiếp là **đơn giản hóa mã nhân tối đa khi thao tác trên địa chỉ vật lý**:
- Khi `kalloc()` cấp phát một trang RAM vật lý trả về địa chỉ vật lý `pa`, mã nhân (như `fork()` sao chép RAM cho tiến trình con, hay `walk()` truy cập vào trang bảng trang con từ PPN của PTE) có thể **ép kiểu thẳng `pa` thành con trỏ địa chỉ ảo và đọc/ghi ngay lập tức** mà không cần tính toán độ lệch chuyển đổi!
- Tuy nhiên, có **đúng hai vùng trong không gian địa chỉ nhân KHÔNG dùng ánh xạ trực tiếp**:
  1. **Trang `TRAMPOLINE`**: Được ánh xạ lên đúng đỉnh `MAXVA - PGSIZE` (cùng vị trí y hệt trong mọi bảng trang người dùng). Điều thú vị là trang vật lý chứa mã `trampoline.S` thực chất được **ánh xạ hai lần (double-mapped)** trong không gian địa chỉ nhân: một lần ở ngay đỉnh `TRAMPOLINE`, và một lần nằm trong vùng ánh xạ trực tiếp của `Kernel text`!
  2. **Các trang Ngăn xếp Nhân (`Kstack 0`, `Kstack 1`, ...)**: Mỗi tiến trình trong mảng `proc[NPROC]` được cấp một trang ngăn xếp nhân ánh xạ ở vùng địa chỉ ảo cao (tính bởi macro `KSTACK(p)`), ngay phía dưới mỗi ngăn xếp nhân là một **trang bảo vệ không ánh xạ (guard page với `PTE_V = 0`)**. Nếu một hàm nhân đệ quy quá sâu hoặc khai báo mảng cục bộ quá lớn làm tràn ngăn xếp 4096 byte, truy cập vượt biên sẽ đâm trúng guard page và nổ ngoại lệ gây **`kernel panic` tức thì**, ngăn chặn việc ghi đè âm thầm sang vùng dữ liệu nhân khác (một cú `panic` rõ ràng luôn tốt hơn dữ liệu bị hỏng lặng lẽ!). Tại sao không dùng ngăn xếp trực tiếp qua ánh xạ 1-1? Vì nếu đặt guard page bằng cách hủy ánh xạ một trang ngay trong vùng ánh xạ trực tiếp `KERNBASE..PHYSTOP`, trang RAM vật lý nằm ở vị trí đó sẽ bị "chết cứng" không dùng làm gì được nữa — trong khi ánh xạ ở vùng VA cao cho phép guard page chỉ tốn không gian địa chỉ ảo mà **không lãng phí dù chỉ 1 byte RAM vật lý**!

Về phân quyền PTE trong bảng trang nhân:
- `Kernel text` và `TRAMPOLINE`: gắn quyền **`PTE_R | PTE_X`** (chỉ đọc và thực thi, cấm ghi đè mã nhân).
- `Kernel data`, `Free memory`, MMIO thiết bị và `Kstack`: gắn quyền **`PTE_R | PTE_W`** (đọc và ghi, cấm thực thi dữ liệu).
- `Guard pages`: không hợp lệ (`PTE_V = 0`).

---

## 3.3. Giải phẫu Mã nguồn `kernel/vm.c`: `kvminit`, `walk`, `mappages` và `kvminithart`

Toàn bộ logic xây dựng và thao tác bảng trang cư trú trong `kernel/vm.c`. Kiểu dữ liệu trung tâm là `typedef uint64 *pagetable_t;` — thực chất là con trỏ trỏ tới mảng 512 phần tử 64-bit của trang gốc L2 (có thể là `kernel_pagetable` hoặc `p->pagetable`). Quy ước đặt tên nhất quán trong `vm.c`:
- Tiền tố **`kvm*`**: thao tác lên bảng trang nhân (kernel virtual memory).
- Tiền tố **`uvm*`**: thao tác lên bảng trang người dùng (user virtual memory).
- Hàm chung (`walk`, `mappages`, `walkaddr`, `copyout`, `copyin`, `copyinstr`): dùng cho cả hai hoặc cầu nối giữa hai không gian.

### Khởi tạo Bảng trang Nhân (`kvminit` → `kvmmake` → `kvmmap`)

Sớm trong quá trình khởi động (`main()`), trước khi bật phân trang (lúc `satp == 0`, mọi địa chỉ đều là địa chỉ vật lý), `main()` gọi `kvminit()` (`kernel/vm.c:54`), hàm này gọi `kvmmake()` (`kernel/vm.c:20`):
1. Gọi `kalloc()` xin một trang 4096 byte xóa trắng về 0 làm trang gốc L2 (`kpgtbl`).
2. Lần lượt gọi `kvmmap()` để cài đặt các ánh xạ trực tiếp:
   - Thanh ghi MMIO: `UART0`, `VIRTIO0`, `PLIC` với quyền `PTE_R | PTE_W`.
   - Mã lệnh nhân từ `KERNBASE` đến `etext` với quyền `PTE_R | PTE_X`.
   - Dữ liệu nhân và toàn bộ RAM vật lý còn lại từ `etext` đến `PHYSTOP` với quyền `PTE_R | PTE_W`.
   - Trang `TRAMPOLINE` ánh xạ lên địa chỉ ảo `TRAMPOLINE` từ địa chỉ vật lý `(uint64)trampoline` với quyền `PTE_R | PTE_X`.
3. Gọi **`proc_mapstacks(kpgtbl)`** (`kernel/proc.c:33`): duyệt tất cả `NPROC` (64) khe tiến trình, cấp phát cho mỗi khe một trang vật lý bằng `kalloc()`, rồi ánh xạ lên địa chỉ ảo cao `KSTACK(i) = TRAMPOLINE - (i + 1) * 2 * PGSIZE` — nhân hệ số `2 * PGSIZE` chính là để chừa trống 1 trang **guard page** ngay bên dưới mỗi `kstack`!

### Cặp hàm cốt lõi: `walk()` và `mappages()`

Hàm **`walk(pagetable_t pagetable, uint64 va, int alloc)`** (`kernel/vm.c:86`) mô phỏng bằng phần mềm chính xác thuật toán đi bộ 3 tầng của phần cứng Sv39 (Hình 3.2):

```c
// kernel/vm.c — Tìm địa chỉ của mục PTE cấp L0 cho địa chỉ ảo va.
// Nếu alloc != 0, tự động cấp phát các trang bảng trang trung gian còn thiếu.
pte_t *
walk(pagetable_t pagetable, uint64 va, int alloc)
{
  if(va >= MAXVA)
    panic("walk");

  for(int level = 2; level > 0; level--) {
    pte_t *pte = &pagetable[PX(level, va)]; // Trích 9 bit chỉ số ở tầng 'level'
    if(*pte & PTE_V) {
      // Mục hợp lệ: lấy địa chỉ vật lý trang bảng trang cấp dưới làm con trỏ VA!
      pagetable = (pagetable_t)PTE2PA(*pte);
    } else {
      if(!alloc || (pagetable = (pde_t*)kalloc()) == 0)
        return 0;
      memset(pagetable, 0, PGSIZE);          // Xóa trắng 512 PTE mới về 0 (invalid)
      *pte = PA2PTE(pagetable) | PTE_V;      // Lưu PPN + bật cờ hợp lệ (R=W=X=0 -> non-leaf)
    }
  }
  return &pagetable[PX(0, va)];              // Trả về con trỏ tới PTE lá ở tầng L0
}
```

Hãy quan sát hai chi tiết cực kỳ tinh tế trong `walk()`:
- Macro `PX(level, va)` trích đúng 9 bit tương ứng: `(((uint64)(va) >> (12 + 9 * level)) & 0x1FF)`.
- Dòng `pagetable = (pagetable_t)PTE2PA(*pte);` **phụ thuộc trực tiếp vào cơ chế ánh xạ trực tiếp của nhân**! Bởi `PTE2PA(*pte)` trả về một **địa chỉ vật lý**, và ngay vòng lặp tiếp theo `walk()` giải tham chiếu `&pagetable[PX(level, va)]` như một **địa chỉ ảo**. Điều này chỉ chạy đúng vì mọi trang RAM vật lý đều được ánh xạ tại `VA == PA` trong bảng trang nhân!

Hàm **`mappages(pagetable_t pagetable, uint64 va, uint64 size, uint64 pa, int perm)`** (`kernel/vm.c:144`) cài đặt ánh xạ cho một vùng địa chỉ ảo liên tục `[va, va + size)` sang `[pa, pa + size)` theo từng bước nhảy `PGSIZE` (4096 byte):
1. Căn chỉnh đầu `a = PGROUNDDOWN(va)` và cuối `last = PGROUNDDOWN(va + size - 1)`.
2. Với mỗi trang `a`: gọi `pte = walk(pagetable, a, 1)` (bật `alloc = 1` để tự tạo các trang L1/L0 nếu chưa có).
3. Kiểm tra an toàn `if(*pte & PTE_V) panic("mappages: remap");` để phát hiện lỗi lập trình ánh xạ chồng chéo.
4. Ghi giá trị PTE hoàn chỉnh: `*pte = PA2PTE(pa) | perm | PTE_V;`, sau đó tăng `a += PGSIZE; pa += PGSIZE;` cho tới khi xong `last`.

### Kích hoạt Bảng trang Nhân trên từng lõi CPU (`kvminithart`)

Sau khi `kvminit()` xây xong `kernel_pagetable`, từng lõi CPU gọi `kvminithart()` (`kernel/vm.c:62`) để bật phân trang phần cứng:

```c
void
kvminithart()
{
  // Đợi mọi lệnh ghi vào cấu trúc bảng trang hoàn tất trước khi bật satp
  sfence_vma();

  // Ghi địa chỉ gốc bảng trang nhân + chế độ Sv39 (8) vào satp
  w_satp(MAKE_SATP(kernel_pagetable));

  // Xả sạch các mục TLB cũ (stale entries)
  sfence_vma();
}
```

Điều kỳ diệu xảy ra ngay khoảnh khắc câu lệnh `csrw satp` hoàn tất: CPU lập tức chuyển từ chạy địa chỉ vật lý thuần sang chạy qua bảng trang Sv39, nhưng luồng thực thi **không hề bị đứt gãy hay nhảy sai**! Lý do là nhờ ánh xạ trực tiếp: địa chỉ `pc` của lệnh kế tiếp (nằm trong dải `KERNBASE..etext`) được bảng trang nhân dịch ra **đúng địa chỉ vật lý y hệt**, giúp CPU bước mượt mà vào kỷ nguyên bộ nhớ ảo.

---

## 3.4. Bộ Cấp phát Bộ nhớ Vật lý (`kernel/kalloc.c`)

Trong quá trình vận hành, nhân phải liên tục cấp phát và thu hồi các trang RAM vật lý 4096 byte cho bốn loại đối tượng: **trang bảng trang**, **bộ nhớ người dùng**, **ngăn xếp nhân**, và **bộ đệm đường ống (`pipe`)**.

xv6 sử dụng toàn bộ dải RAM vật lý từ ký hiệu `end` (địa chỉ ngay sau đoạn dữ liệu/BSS của nhân do linker script `kernel.ld` sinh ra) cho tới `PHYSTOP` (`0x88000000`) làm bể nhớ động. Chiến lược cấp phát của `kernel/kalloc.c` cực kỳ tối giản nhưng sắc sảo: **cấp phát và thu hồi theo đơn vị nguyên trang 4096 byte**, tổ chức các trang rảnh thành một **danh sách liên kết đơn nhúng trực tiếp vào bên trong chính các trang rảnh đó (intrusive free list)**.

### Cấu trúc Dữ liệu `struct run` và Cơ chế Khởi tạo `kinit()`

Một câu hỏi thú vị: *nút của danh sách liên kết `struct run` lấy bộ nhớ ở đâu để lưu trữ?* Câu trả lời rất gọn: **lưu ngay ở 8 byte đầu tiên của chính trang RAM đang rảnh!** Vì trang đó chưa thuộc về ai nên không có dữ liệu nào bị ghi đè.

```c
// kernel/kalloc.c
struct run {
  struct run *next;   // Con trỏ 8 byte đặt ngay tại byte 0..7 của trang vật lý rảnh
};

struct {
  struct spinlock lock; // Khóa quay vòng bảo vệ freelist trên hệ thống đa lõi
  struct run *freelist; // Đầu danh sách liên kết các trang rảnh
} kmem;
```

Gói chung `lock` và `freelist` trong cùng một `struct` là kỷ luật lập trình tốt trong nhân để thể hiện rõ ràng khóa `kmem.lock` bảo vệ trường dữ liệu nào.

Khi `main()` gọi `kinit()` (`kernel/kalloc.c:27`), bộ cấp phát ban đầu **không có trang nhớ nào** (`freelist == 0`). `kinit()` gọi `freerange(end, (void*)PHYSTOP)`:
- Lưu ý hạn chế đơn giản hóa của xv6: thay vì đọc cấu trúc Device Tree (DTB) từ phần cứng để biết dung lượng RAM thật, xv6 giả định cứng máy có đúng 128 MiB (`PHYSTOP = KERNBASE + 128*1024*1024`).
- Vì mọi PTE chỉ có thể tham chiếu địa chỉ vật lý **căn chỉnh bội số 4096 byte**, `freerange()` dùng macro `PGROUNDUP((uint64)pa_start)` để làm tròn `end` lên biên trang gần nhất, rồi lặp nhảy từng bước `PGSIZE` gọi `kfree(p)` để nạp từng trang vào `freelist`.
- Sở dĩ `kalloc.c` có nhiều phép ép kiểu C (`(uint64)pa` và `(struct run*)pa`) là bởi bộ cấp phát có **vai trò kép**: lúc thì coi địa chỉ như số nguyên để cộng trừ/căn chỉnh trang (`p += PGSIZE`), lúc lại coi nó như con trỏ để đọc ghi cấu trúc `struct run` nằm trong trang đó.

### Cơ chế "Đầu độc Bộ nhớ" (Memory Poisoning) trong `kfree()`

Hãy chú ý một kỹ thuật phòng thủ lỗi kinh điển trong hàm `kfree(void *pa)` (`kernel/kalloc.c:47`):

```c
void
kfree(void *pa)
{
  struct run *r;

  if(((uint64)pa % PGSIZE) != 0 || (char*)pa < end || (uint64)pa >= PHYSTOP)
    panic("kfree");

  // Đổ đầy byte rác 0x01 lên toàn bộ 4096 byte để phát hiện sớm lỗi Use-After-Free!
  memset(pa, 1, PGSIZE);

  r = (struct run*)pa;

  acquire(&kmem.lock);
  r->next = kmem.freelist;  // Chèn trang vừa giải phóng vào đầu danh sách (O(1))
  kmem.freelist = r;
  release(&kmem.lock);
}
```

Tại sao `kfree()` lại tốn công chạy `memset(pa, 1, PGSIZE)` điền số `1` vào toàn bộ trang vừa trả lại (thay vì để nguyên dữ liệu cũ hay điền số `0`)?
- Nếu một đoạn mã nhân mắc lỗi **dangling reference / use-after-free** (tiếp tục đọc dữ liệu từ trang đã gọi `kfree()`), nếu để nguyên nội dung cũ thì lỗi sẽ ẩn nấp rất lâu rồi mới nổ ngẫu nhiên. Còn nếu điền `0`, con trỏ thành `NULL` hoặc biến đếm thành `0` đôi khi vẫn trông "có vẻ hợp lệ".
- Việc đổ đầy byte `0x01` biến mọi con trỏ 64-bit cũ thành địa chỉ rác không căn chỉnh **`0x0101010101010101`**, khiến mọi mã sai trái chạm vào nó lập tức văng lỗi và **`panic` ngay tại chỗ (fail-fast)**, giúp kỹ sư phát hiện lỗi cực nhanh! *(Tương tự, `kalloc()` lấy phần tử đầu danh sách trong $O(1)$ và điền byte rác `5` — `0x0505050505050505` — trước khi trả về, nhằm tóm sớm các đoạn mã nhân quên khởi tạo bộ nhớ sau khi cấp phát!).*

---

## 3.5. Không gian Địa chỉ Tiến trình, Gia cố Bảo vệ & Lời gọi `sbrk()`

Mỗi tiến trình sở hữu bảng trang người dùng riêng `p->pagetable`. Khi bộ lập lịch chuyển giữa hai tiến trình, nhân đồng thời chuyển `satp` sang bảng trang của tiến trình mới. Địa chỉ ảo người dùng bắt đầu từ `0x0` và có thể mở rộng tối đa lên tới `MAXVA` (về nguyên tắc 256 GiB).

### Bố cục chi tiết và Gia cố Quyền truy cập Trang (W^X Hardening)

Hình 3.4 trong sách xv6 phóng to bố cục vùng thấp của không gian địa chỉ người dùng ngay sau khi `exec()` tải xong chương trình:

```text
  Địa chỉ cao
  +-----------------------------------------------+ <-- p->sz (đỉnh heap hiện tại)
  |                    Heap                       |  PTE_R | PTE_W | PTE_U
  |        (mở rộng lên cao khi gọi sbrk)         |
  +-----------------------------------------------+ <-- sp ban đầu sau exec()
  |   [chuỗi argv[0], argv[1], ... + mảng ptrs]   |
  |                User Stack (1 trang)           |  PTE_R | PTE_W | PTE_U
  |         (phát triển từ trên xuống dưới)       |
  +-----------------------------------------------+
  |        User Stack Guard Page (1 trang)        |  PTE_U = 0 (KHÔNG cho U-mode truy cập!)
  +-----------------------------------------------+
  |               Program Data (.data/.bss)       |  PTE_R | PTE_W | PTE_U
  +-----------------------------------------------+
  |               Program Text (.text)            |  PTE_R | PTE_X | PTE_U
  +-----------------------------------------------+ <-- 0x0000000000
```

*Hình 3.4: Không gian địa chỉ người dùng của tiến trình xv6 ngay sau `exec()`, với trang ngăn xếp khởi tạo sẵn tham số dòng lệnh và trang bảo vệ ngăn xếp.*

Việc thiết lập rạch ròi các bit quyền PTE là kỹ thuật **gia cố tiến trình (process hardening — nguyên tắc W^X: Write XOR Execute)** mang lại lợi ích kép về cả gỡ lỗi lẫn an ninh:

1. **Vùng mã lệnh (`.text`) chỉ có `PTE_R | PTE_X | PTE_U` (KHÔNG có `PTE_W`)**: Ngăn chương trình vô tình tự sửa mã máy của chính mình. Một lỗi kinh điển trong C là **ghi qua con trỏ NULL** (`*p = 42` khi `p == 0`). Vì địa chỉ `0x0` trong xv6 chứa mã lệnh `.text` không có `PTE_W`, phần cứng lập tức từ chối lệnh ghi và phát sinh **Store Page Fault**, nhân tiêu diệt tiến trình và báo lỗi rõ ràng thay vì để chương trình chạy tiếp với mã lệnh bị hỏng!
2. **Vùng dữ liệu, ngăn xếp, heap chỉ có `PTE_R | PTE_W | PTE_U` (KHÔNG có `PTE_X`)**: Ngăn chương trình vô tình nhảy vào vùng dữ liệu để chạy rác, và quan trọng hơn trong thế giới thực, **chặn đứng kiểu tấn công tràn bộ đệm chèn shellcode kinh điển** (kẻ tấn công bơm mã máy độc hại vào bộ đệm trên stack/heap rồi ghi đè địa chỉ trả về nhảy tới đó — CPU sẽ nổ Instruction Page Fault ngay khi cố thực thi trang không có `PTE_X`). Trong các hệ điều hành thực tế, kỹ thuật này còn kết hợp với **ASLR (Address Space Layout Randomization)** để làm khó hơn nữa các cuộc tấn công khai thác lỗi.
3. **Trang bảo vệ Ngăn xếp Người dùng (User Stack Guard Page)**: `exec()` chỉ cấp đúng **1 trang (4096 byte)** cho ngăn xếp người dùng (chứa các chuỗi đối số `argv`, mảng con trỏ tới chúng và trạng thái sẵn sàng gọi `main(argc, argv)`). Ngay bên dưới trang stack đó, `exec()` đặt một trang bảo vệ bằng cách **xóa bit `PTE_U`** (`uvmclear()`). Nếu chương trình đệ quy quá sâu gây tràn ngăn xếp quá 4 KiB và chạm xuống trang này, CPU lập tức phát sinh page fault thay vì để ngăn xếp âm thầm ghi đè xuống vùng `.data` ngay bên dưới! *(Khác với xv6 chỉ giết tiến trình, hệ điều hành thực như Linux có thể bắt page fault này và tự động cấp thêm trang mở rộng ngăn xếp động).*

Từ bức tranh tổng thể, ta thấy **ba sức mạnh trụ cột của bảng trang**:
1. **Cô lập**: Bảng trang các tiến trình khác nhau dịch cùng một địa chỉ ảo (ví dụ `0x1000`) sang các trang RAM vật lý khác nhau.
2. **Liên tục ảo trên nền phân mảnh vật lý**: Mỗi tiến trình thấy bộ nhớ của mình liền mạch từ `0` đến `p->sz`, dù các trang vật lý bên dưới nằm rải rác tùy ý khắp thanh RAM.
3. **Chia sẻ có kiểm soát**: Một trang vật lý duy nhất (`TRAMPOLINE`) hiện diện ở đỉnh mọi không gian địa chỉ, nhưng vì không có `PTE_U` nên chỉ nhân mới chạm vào được.

### Giải phẫu mã nguồn `sbrk()` và Vai trò "Sổ cái" của Bảng trang

Lời gọi hệ thống `sbrk(int n)` dùng để mở rộng (nếu $n > 0$) hoặc thu hẹp (nếu $n < 0$) vùng heap của tiến trình. Phần cài đặt nằm trong `growproc(int n)` (`kernel/proc.c:260`):

- **Khi $n > 0$ (mở rộng)**: Gọi **`uvmalloc(pagetable, sz, sz + n, PTE_W)`** (`kernel/vm.c:233`). Hàm làm tròn `sz` lên biên trang, lặp từng trang: gọi `kalloc()` lấy 1 trang vật lý, gọi `memset(mem, 0, PGSIZE)` xóa trắng về 0 (tránh rò rỉ dữ liệu cũ của tiến trình trước — một lỗ hổng an ninh nghiêm trọng nếu quên!), rồi gọi `mappages()` cài PTE với các cờ `PTE_W | PTE_R | PTE_U | PTE_V`.
- **Khi $n < 0$ (thu hẹp)**: Gọi **`uvmdealloc()` → `uvmunmap(pagetable, va, npages, do_free=1)`** (`kernel/vm.c:178`). Hàm dùng `walk()` tra ngược từng PTE trong bảng trang của tiến trình, trích lấy địa chỉ vật lý `pa = PTE2PA(*pte)`, gọi `kfree((void*)pa)` trả lại RAM cho bộ cấp phát, và xóa sạch `*pte = 0`.

> **Chi tiết kiến trúc quan trọng**: Trong xv6, `p->pagetable` **không chỉ là cấu trúc cho phần cứng MMU đọc**, mà còn là **sổ cái duy nhất (only record)** lưu danh sách những trang vật lý nào đang thuộc quyền sở hữu của tiến trình! Đó là lý do mọi thao tác thu hồi bộ nhớ (`uvmunmap`, `uvmfree` khi `exit` hay `exec`) đều phải duyệt cây bảng trang của tiến trình để tìm ra các trang vật lý cần `kfree()`.

---

## 3.6. Giải phẫu Trình nạp Nhị phân ELF `exec()` (`kernel/exec.c`)

Lời gọi hệ thống `exec(char *path, char **argv)` (`kernel/exec.c:23`) thay thế toàn bộ không gian địa chỉ người dùng của tiến trình gọi bằng một tệp nhị phân thực thi định dạng **ELF (Executable and Linkable Format)** định nghĩa trong `kernel/elf.h`.

### Cấu trúc Tệp ELF và Minh họa thực tế `user/_init`

Một tệp ELF bao gồm tiêu đề chính **`struct elfhdr`** (đứng ở đầu tệp, bắt đầu bằng 4 byte "số ma thuật" `ELF_MAGIC` = `0x7F, 'E', 'L', 'F'`) theo sau là một mảng các tiêu đề đoạn chương trình **`struct proghdr`** (`elf.phnum` đoạn). Mỗi `proghdr` mô tả một đoạn cần nạp vào RAM. Hãy quan sát kết quả lệnh `objdump -p user/_init` trích trực tiếp từ sách xv6:

```text
# objdump -p user/_init
user/_init:     file format elf64-little

Program Header:
0x70000003 off    0x0000000000006bb0 vaddr 0x0000000000000000 paddr 0x0000000000000000 align 2**0
           filesz 0x000000000000004a memsz 0x0000000000000000 flags r--
    LOAD   off    0x0000000000001000 vaddr 0x0000000000000000 paddr 0x0000000000000000 align 2**12
           filesz 0x0000000000001000 memsz 0x0000000000001000 flags r-x
    LOAD   off    0x0000000000002000 vaddr 0x0000000000001000 paddr 0x0000000000001000 align 2**12
           filesz 0x0000000000000010 memsz 0x0000000000000030 flags rw-
   STACK   off    0x0000000000000000 vaddr 0x0000000000000000 paddr 0x0000000000000000 align 2**4
           filesz 0x0000000000000000 memsz 0x0000000000000000 flags rw-
```

Phân tích hai đoạn `ELF_PROG_LOAD` của `/init`:
1. **Đoạn 1 (`.text`)**: Đọc từ độ lệch tệp `off = 0x1000`, nạp vào địa chỉ ảo `vaddr = 0x0`, kích thước `0x1000` (4096 byte), gắn cờ **`r-x`** (chuyển sang `PTE_R | PTE_X | PTE_U` — tuyệt đối không cho ghi!).
2. **Đoạn 2 (`.data` + `.bss`)**: Đọc từ `off = 0x2000`, nạp vào địa chỉ ảo `vaddr = 0x1000` (đúng biên trang `2**12`), gắn cờ **`rw-`** (chuyển sang `PTE_R | PTE_W | PTE_U` — tuyệt đối không cho thực thi!). Đặc biệt chú ý: **`filesz = 0x10` nhỏ hơn `memsz = 0x30`**. Khoảng chênh `0x20` byte này chính là vùng **`.bss`** chứa các biến toàn cục C khởi tạo bằng `0` — trình liên kết không cần lưu các byte 0 thừa thãi trên đĩa; thay vào đó `exec()` dùng `uvmalloc()` cấp phát và xóa trắng đủ `memsz` (`0x30` byte), rồi chỉ đọc `filesz` (`0x10` byte) dữ liệu khởi tạo từ tệp đè vào đầu vùng đó!

### Quy trình 6 bước An toàn và Giao dịch Nguyên tử của `exec()`

1. **Mở tệp và xác thực tiêu đề ELF**: Dùng `namei(path)` tìm inode tệp, khóa inode (`ilock`), đọc `struct elfhdr` bằng `readi()`, kiểm tra `elf.magic == ELF_MAGIC`.
2. **Tạo bảng trang mới sạch sẽ**: Gọi `proc_pagetable(p)` tạo bảng trang mới chỉ chứa sẵn hai trang đặc biệt `TRAMPOLINE` và `TRAPFRAME` (chưa có ánh xạ user nào). **Tuyệt đối không động chạm hay xóa bảng trang cũ ở bước này!**
3. **Nạp từng đoạn `LOAD`**: Duyệt từng `proghdr`:
   - Kiểm tra chặt chẽ tính hợp lệ an ninh (xem mục dưới).
   - Gọi `uvmalloc()` cấp phát trang vật lý với đúng quyền ánh xạ từ `ph.flags` (`flags2perm(ph.flags)`).
   - Gọi **`loadseg()`** (`kernel/exec.c:10`): lặp từng trang, dùng `walkaddr()` tìm địa chỉ vật lý của trang vừa cấp phát, rồi gọi `readi()` đọc trực tiếp dữ liệu từ đĩa vào địa chỉ vật lý đó (lại một lần nữa tận dụng ánh xạ trực tiếp của nhân!).
4. **Dựng User Stack, Guard Page và Đẩy tham số `argv`**:
   - Làm tròn `sz` lên biên trang, gọi `uvmalloc()` cấp thêm **2 trang** (tổng `2 * PGSIZE` byte).
   - Gọi `uvmclear(pagetable, sz - 2*PGSIZE)` **xóa cờ `PTE_U`** ở trang thấp hơn để biến nó thành **Guard Page**. Trang cao hơn trở thành User Stack, đặt `sp = sz` và `stackbase = sp - PGSIZE`.
   - Đẩy từng chuỗi tham số `argv[i]` từ đỉnh `sp` xuống dưới (căn chỉnh 16 byte theo ABI RISC-V) bằng hàm **`copyout()`**, đồng thời lưu địa chỉ ảo của từng chuỗi vào mảng tạm `ustack[]` và kết thúc bằng con trỏ `0`.
   - Một hiệu ứng phụ rất thông minh của Guard Page: nếu người dùng truyền quá nhiều đối số vượt quá 4 KiB, `sp` sẽ tụt qua `stackbase` (hoặc đâm xuống Guard Page không có `PTE_U`), khi đó kiểm tra `sp < stackbase` hoặc `copyout()` lập tức trả lỗi `-1` mà không ghi đè sang vùng `.data`!
   - Đẩy mảng con trỏ `ustack[]` lên stack, ghi địa chỉ của nó vào **`p->trapframe->a1`** (tham số `argv` của `main`), và trả về giá trị **`argc`** làm kết quả hàm `exec()` (sẽ được `syscall()` nạp vào **`p->trapframe->a0`** — đúng chuẩn quy ước gọi hàm RISC-V cho `main(int argc, char *argv[])`!).
5. **Cam kết nguyên tử (Commit Point) và Thu hồi ảnh cũ**:
   - Chỉ sau khi **mọi bước trên đã thành công 100%** (từ điểm này trở đi không còn bất kỳ khả năng lỗi nào nữa), `exec()` mới thực hiện tráo đổi: lưu con trỏ `oldpagetable = p->pagetable`, gán `p->pagetable = pagetable`, cập nhật `p->sz = sz`, nạp điểm vào `p->trapframe->epc = elf.entry` và `p->trapframe->sp = sp`.
   - Cuối cùng mới gọi `proc_freepagetable(oldpagetable, oldsz)` giải phóng ảnh bộ nhớ cũ.
   - **Tại sao phải trì hoãn xóa ảnh cũ đến tận bước cuối?** Vì nếu giữa chừng phát hiện tệp ELF hỏng hay hết RAM, `exec()` nhảy tới nhãn `bad:`, thu hồi sạch bảng trang mới đang làm dở và **trả `-1` về cho tiến trình cũ** đang gọi `exec()`. Nếu đã lỡ xóa ảnh cũ quá sớm, sẽ không còn chương trình nào để nhận giá trị trả về `-1` nữa!

### Phòng thủ Lỗ hổng Tràn Số nguyên trong ELF

Vì người dùng có thể tự chế tạo bất kỳ tệp ELF độc hại nào với giá trị `ph.vaddr`, `ph.memsz`, `ph.filesz` tùy ý rồi truyền cho `exec()`, khâu nạp ELF là một trong những bề mặt tấn công nguy hiểm nhất của nhân. xv6 cài đặt loạt rào chắn kiểm tra trong vòng lặp đọc `proghdr`:

```c
// kernel/exec.c — Các kiểm tra phòng thủ bắt buộc trên từng ELF Program Header
if(ph.memsz < ph.filesz)
  goto bad;                       // Không thể đọc từ tệp nhiều byte hơn bộ nhớ cấp phát
if(ph.vaddr + ph.memsz < ph.vaddr)
  goto bad;                       // CHỐNG TRÀN SỐ NGUYÊN 64-BIT (Integer Overflow)!
if(ph.vaddr % PGSIZE != 0)
  goto bad;                       // Bắt buộc căn chỉnh biên trang 4096 byte
```

Hãy phân tích lỗ hổng mà dòng `if(ph.vaddr + ph.memsz < ph.vaddr)` chặn đứng:
- Một kẻ tấn công có thể chế tệp ELF đặt `ph.vaddr = 0xfffffffffffff000` và `ph.memsz = 0x2000`. Khi cộng không dấu 64-bit, kết quả bị **tràn vòng (wrap around)** về `0x1000` — một số nhỏ trông hoàn toàn hợp lệ trước kiểm tra `< MAXVA`!
- Trong phiên bản xv6 x86 cổ điển (nơi không gian nhân được ánh xạ chung ở nửa trên của bảng trang người dùng), bỏ sót kiểm tra tràn số này cho phép kẻ tấn công lừa `loadseg()` ghi dữ liệu từ tệp ELF thẳng đè lên bộ nhớ nhân để chiếm quyền root!
- Trên xv6 RISC-V, bản thân kiến trúc tách rời bảng trang nhân và bảng trang người dùng đã chặn lớp tấn công ghi đè trực tiếp vào bảng trang nhân đó (`loadseg()` luôn nạp vào bảng trang mới của tiến trình), nhưng kiểm tra tràn số nguyên vẫn là tuyến phòng thủ bắt buộc. Dù vậy, cuốn sách cũng cảnh báo thực tế: việc lập trình viên nhân bỏ sót một kiểm tra biên nhỏ rất dễ xảy ra, và lịch sử Linux/Windows ghi nhận vô số lỗ hổng leo thang đặc quyền bắt nguồn từ các lỗi xác thực dữ liệu đầu vào tương tự.

:::concept Tại sao xv6 RISC-V dùng Bảng trang Tách biệt (Separate Kernel & User Page Tables) thay vì Gộp chung như Unix Cổ điển?
Trong suốt nhiều thập kỷ (kể cả xv6 x86 gốc và Linux trước năm 2018), thiết kế chuẩn mực là **ánh xạ toàn bộ nhân ở nửa trên của mọi bảng trang người dùng** (chỉ tắt bit `PTE_U` để user mode không chạm được). Khi xảy ra lời gọi hệ thống, CPU chỉ cần chuyển sang Supervisor mode mà **không cần đổi thanh ghi bảng trang (`satp`/`CR3`)**, tránh được chi phí xả TLB và cho phép mã nhân giải tham chiếu thẳng con trỏ người dùng.

Ngược lại, xv6 RISC-V chọn kiến trúc **tách hoàn toàn bảng trang nhân và bảng trang người dùng** (chỉ chia sẻ 2 trang `TRAMPOLINE` và `TRAPFRAME`). Lựa chọn kiến trúc này mang lại ba bài học lớn:
1. **Giảm mạnh rủi ro lỗ hổng con trỏ trong nhân**: Không thể có chuyện mã nhân vô tình giải tham chiếu trực tiếp một con trỏ người dùng chưa kiểm duyệt hay ghi đè vùng nhân trong lúc nạp ELF, vì bảng trang nhân không ánh xạ vùng nhớ người dùng và ngược lại.
2. **Đơn giản hóa bố cục không gian địa chỉ**: Không gian địa chỉ ảo người dùng không bao giờ bị xung đột hay phải né tránh dải địa chỉ ánh xạ trực tiếp của phần cứng (`0x0..0x88000000`) — tiến trình thoải mái dùng trọn dải liên tục từ `0x0` tới gần `MAXVA`.
3. **Tương đồng trực tiếp với KPTI chống Meltdown hiện đại**: Như phân tích ở mục 2026 bên dưới, sau lỗ hổng phần cứng Meltdown (2018), chính Linux và các hệ điều hành thương mại lớn đã buộc phải quay sang áp dụng thiết kế trang cầu nối (`trampoline`) và tách bảng trang nhân khỏi bảng trang người dùng — **giống hệt kiến trúc mà xv6 RISC-V đang dạy bạn ở đây!**
:::

:::concept Bảng trang Đa cấp (Radix Tree) vs. Độ trễ TLB Miss: Cái giá của Ảo hóa Lồng nhau
Trong Sv39 (3 cấp), mỗi lần **TLB miss** buộc bộ phần cứng *page table walker* thực hiện tối đa **3 lần tra cứu bộ nhớ** (L2 → L1 → L0) cộng 1 lần đọc dữ liệu thật = **4 truy cập RAM**. Với Sv48 (4 cấp) con số là 5 truy cập RAM; với Sv57 (5 cấp) là 6 truy cập RAM.

Điều này trở nên cực kỳ khốc liệt trong **môi trường ảo hóa (VM — Two-Stage Translation)** như KVM: mỗi mức bảng trang của máy ảo (Guest VA → Guest PA) bản thân nó lại là một địa chỉ vật lý giả (GPA) cần phải đi qua trọn bộ bảng trang giai đoạn 2 của Host (GPA → Host PA)! Với bảng trang 4 cấp ở cả Guest và Host, một lần TLB miss tồi tệ nhất có thể gây ra:

$$
(4 + 1) \times (4 + 1) - 1 = 24 \text{ lần tra cứu bộ nhớ chỉ cho MỘT lệnh load!}
$$

Để chống lại sự bùng nổ độ trễ này, CPU hiện đại phải kết hợp hai vũ khí: (1) **Paging-Structure Caches (PWCs)** lưu đệm ngay các mức trung gian L2/L1 để cắt ngắn đường đi bộ cây; và (2) **Siêu trang (Superpages / Hugepages 2 MiB và 1 GiB)** để dừng sớm quá trình đi bộ ngay ở cấp L1 hoặc L2, đồng thời mở rộng độ phủ bộ nhớ của mỗi khe TLB lên gấp $512\times$ hoặc $262{,}144\times$!
:::

---

## 3.7. Đối chiếu Thế giới Thực (Real World) & Tiến hóa Quản lý Bộ nhớ Ảo

Cuối Chương 3, sách xv6 chỉ ra bốn giới hạn lớn giữa bản cài đặt sư phạm của xv6 và hệ điều hành sản xuất:
1. **Phụ thuộc vào giả định RAM ở `0x80000000`**: Ánh xạ trực tiếp `VA == PA` chạy ổn trên QEMU, nhưng trên phần cứng thật (nơi các hãng SoC đặt RAM và MMIO ở những vùng địa chỉ vật lý rất khác nhau và có thể phân mảnh), nhân thực tế luôn dùng bảng trang để biến bản đồ vật lý tùy ý thành một bố cục không gian địa chỉ ảo nhân cố định, dễ đoán (thường đặt ở nửa địa chỉ âm cao như `0xffffffff80000000`).
2. **Chưa khai thác Siêu trang (Superpages)**: Với máy tính dung lượng RAM nhỏ, trang 4 KiB là hợp lý để giảm phân mảnh nội (nếu chương trình chỉ cần 8 KiB mà cấp trang 2 MiB hay 4 MiB thì quá lãng phí). Tuy nhiên trên máy chủ hàng trăm GiB RAM, siêu trang giúp giảm đột biến kích thước bảng trang và giảm TLB miss.
3. **Thiếu bộ cấp phát đối tượng nhỏ (Small-Object / Slab Allocator)**: `kalloc.c` chỉ cấp phát được khối 4096 byte. Nếu nhân muốn cấp phát động một cấu trúc nhỏ 64 byte (như gói tin mạng, nút cây đỏ-đen VMA), dùng `kalloc()` sẽ lãng phí >98% RAM! Do đó nhân sản xuất bắt buộc phải có tầng cấp phát đối tượng nhỏ (như **SLUB/Slab allocator** trên Linux) xây phía trên bộ cấp phát trang (Buddy Allocator).
4. **Chưa kết hợp bảng trang với xử lý ngoại lệ lỗi trang (Page Faults)**: Các tính năng cao cấp như Copy-on-Write, Demand Paging và Swap sẽ được giải phẫu ở Chương 4.

:::modern2026 Sv48/Sv57, Linux Folios & Multi-Size THP, Copy-on-Write/Demand Paging và KPTI chống Meltdown năm 2026 | status=evolved
Kiến trúc quản lý bộ nhớ ảo trên Linux và các nền tảng RISC-V/x86-64/ARM64 năm 2026 phát triển trực tiếp từ các nguyên lý Sv39 trong Chương 3, nhưng được nâng cấp toàn diện để đáp ứng máy chủ AI/cơ sở dữ liệu có hàng terabyte RAM và yêu cầu bảo mật vi kiến trúc khắc nghiệt:

1. **Vượt trần 512 GiB của Sv39 → Sv48 (256 TiB) và Sv57 (128 PiB)**:
   - Không gian địa chỉ ảo 512 GiB của Sv39 (và 256 GiB người dùng trong xv6) đã quá chật chội cho các máy chủ cơ sở dữ liệu trong bộ nhớ (in-memory DB), suy luận LLM hay hệ thống phân bổ RAM CXL đa terabyte.
   - Nhân Linux trên RISC-V năm 2026 mặc định tự động thương lượng chế độ cao nhất mà phần cứng hỗ trợ lúc khởi động: **Sv48** (4 cấp bảng trang: 9-9-9-9 + 12, hỗ trợ không gian địa chỉ ảo 256 TiB) và **Sv57** (5 cấp bảng trang: 9-9-9-9-9 + 12, tương đương 5-level paging LA57 trên x86-64, hỗ trợ tới 128 PiB VA), đồng thời vẫn giữ khả năng hạ cấp linh hoạt xuống Sv39 cho thiết bị nhúng ít RAM nhằm giảm số tầng đi bộ bảng trang.

2. **Tiến hóa khỏi đơn vị 4 KiB cố định → Hugepages, Multi-Size THP (mTHP) và Linux Folios**:
   - Đánh đổi kinh điển ở Mục 3.9 (4 KiB gây bão TLB miss và tốn CPU quản lý hàng trăm triệu `struct page`, còn 2 MiB gây phình bộ nhớ cho ứng dụng nhỏ) đã được nhân Linux hiện đại giải quyết bằng cuộc cải tổ kiến trúc **Memory Folios** (từ Linux 5.16 đến 6.12+ và hoàn thiện sâu năm 2025–2026).
   - Thay vì buộc toàn bộ phân hệ quản lý bộ nhớ (page cache, LRU reclaim, writeback) theo dõi từng trang 4 KiB rời rạc, một **`struct folio`** gom một khối trang vật lý liên tiếp lũy thừa của 2 ($2^k \times 4\text{ KiB}$: 16 KiB, 64 KiB, 256 KiB, 2 MiB...) thành một đối tượng quản lý duy nhất — cắt giảm mạnh chi phí khóa LRU, giảm kích thước danh sách trang và tăng tốc độ quét bộ nhớ đệm tệp.
   - Kết hợp với **mTHP (Multi-size Transparent Huge Pages)** và mở rộng phần cứng RISC-V **`Svnapot`** (gộp 16 trang 4 KiB liền kề thành một mục TLB 64 KiB duy nhất mà không cần chạm mức L1 2 MiB), ứng dụng được hưởng lợi lớn về độ phủ TLB mà không bị lãng phí RAM như trang khổng lồ 2 MiB truyền thống.

3. **Copy-on-Write `fork()`, Demand Paging và `userfaultfd`**:
   - Khác với xv6 sao chép toàn bộ RAM trong `fork()` và đọc 100% tệp ELF vào RAM trong `exec()`, mọi hệ điều hành năm 2026 đều áp dụng triệt để **Demand Paging** (nạp lười từng trang/folio tệp nhị phân vào Page Cache khi có page fault, giúp các tiến trình chia sẻ chung trang `.text` vật lý chỉ đọc trong RAM!) và **Copy-on-Write `fork()`** kết hợp tối ưu chống tấn công khai thác COW (như cờ `PTE_SWP_EXCLUSIVE` chống lỗ hổng Dirty COW/Dirty Pagetable).
   - Các trình quản lý máy ảo (QEMU/KVM, Firecracker) còn khai thác lời gọi **`userfaultfd`** để chuyển quyền xử lý page fault lên không gian người dùng phục vụ di trú nóng máy ảo (live migration) qua mạng!

4. **KPTI (Kernel Page-Table Isolation) chống tấn công kênh kề Meltdown**:
   - Cuối năm 2017 / đầu 2018, lỗ hổng phần cứng **Meltdown (CVE-2017-5754)** chứng minh rằng trên nhiều CPU thực thi ngoài thứ tự (Out-of-Order Execution), mã người dùng có thể đọc suy đoán (speculatively load) dữ liệu từ các trang nhân dù bit `PTE_U = 0` và trích xuất dữ liệu bí mật đó qua kênh kề bộ nhớ đệm L1 (Flush+Reload) trước khi phần cứng kịp hủy lệnh và báo page fault!
   - Biện pháp khắc phục phần mềm kinh điển trên Linux là **KPTI (KAISER)**: **gỡ bỏ hoàn toàn ánh xạ không gian nhân khỏi bảng trang người dùng**, chỉ giữ lại một dải tối thiểu tương đương đúng **trang `TRAMPOLINE` của xv6** để chuyển `CR3`/`satp` khi vào nhân! Trên các CPU mới hơn (được sửa lỗi silicon ở cấp vi kiến trúc), KPTI có thể được tắt để lấy lại hiệu năng, nhưng thiết kế tách bảng trang của xv6 đã trở thành mẫu hình trực quan nhất để hiểu bản chất của KPTI.
:::

---

## 3.8. Bài tập Thực hành Chương 3 (Hướng dẫn Phân tích)

Năm bài tập cuối Chương 3 mở rộng trực tiếp các cơ chế vừa học:

1. **Đọc RISC-V Device Tree (DTB)**: Thay hằng số `PHYSTOP` (128 MiB) bằng cách phân tích khối FDT (Flattened Device Tree) mà QEMU truyền địa chỉ trong thanh ghi `a1` khi nhảy vào `_entry`, tìm nút `/memory` để trích xuất kích thước RAM vật lý thực tế.
2. **Khảo sát `sbrk(1)` ở cấp PTE**: Khi chương trình người dùng gọi `sbrk(1)`, `uvmalloc()` vẫn phải cấp phát **nguyên một trang vật lý 4096 byte** (vì MMU Sv39 chỉ bảo vệ ở độ mịn trang) và cài một PTE lá có đủ cờ `PTE_V | PTE_R | PTE_W | PTE_U` trỏ tới PPN của trang vừa cấp; 4095 byte dư còn lại trong trang đó về mặt phần cứng vẫn truy cập được (dù `p->sz` chỉ tăng thêm 1).
3. **Siêu trang 2 MiB cho nhân**: Trong `kvmmake()`, với vùng RAM ánh xạ trực tiếp căn chỉnh 2 MiB (`2 * 1024 * 1024` byte), dừng `walk()` ở **cấp `level = 1`** thay vì đi xuống `level = 0`, rồi ghi trực tiếp `PA2PTE(pa) | PTE_R | PTE_W | PTE_V` vào PTE cấp L1 (nhờ có `R` hoặc `W` khác 0, phần cứng Sv39 tự nhận diện đây là PTE lá 2 MiB!).
4. **Hỗ trợ shebang `#!` trong `exec()`**: Trong `kernel/exec.c`, trước khi kiểm tra `ELF_MAGIC`, đọc dòng đầu tệp; nếu bắt đầu bằng `#!`, tách đường dẫn trình thông dịch `/interp` rồi xây lại mảng `argv` mới `{ "/interp", path, old_argv[1], ... }` và nạp ELF của `/interp`.
5. **KASLR (Kernel Address Space Layout Randomization)**: Thay vì đặt cố định nhân ở địa chỉ ảo `KERNBASE = 0x80000000`, dịch chuyển không gian địa chỉ ảo nhân theo một độ lệch ngẫu nhiên lúc khởi động (đòi hỏi biên dịch nhân dạng mã độc lập vị trí — PIE và cập nhật các hàm chuyển đổi `VA ↔ PA`).
