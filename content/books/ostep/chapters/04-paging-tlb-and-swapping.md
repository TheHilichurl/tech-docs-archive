# Chương 4: Phân trang (Paging), Bộ đệm TLB, Bảng trang Đa cấp & Hoán đổi Trang (Swapping)

Ở Chương 3, ta đã thấy nỗ lực phân chia không gian địa chỉ thành các phân đoạn có kích thước biến đổi (Segmentation) cuối cùng vẫn bế tắc trước căn bệnh cố hữu **phân mảnh ngoài (external fragmentation)** và sự cứng nhắc khi gặp một đoạn heap lớn nhưng sử dụng thưa. Để giải quyết triệt để bài toán ảo hóa bộ nhớ, các kiến trúc sư hệ thống — bắt đầu từ cỗ máy huyền thoại Atlas tại Đại học Manchester năm 1962 — đã rẽ sang trường phái thứ hai: **chặt nhỏ không gian thành những đơn vị kích thước cố định bằng nhau**, kỹ thuật mang tên **Phân trang (Paging)**.

Phân trang triệt tiêu hoàn toàn phân mảnh ngoài và mang lại sự linh hoạt tuyệt đối cho không gian địa chỉ, nhưng bản thân dạng sơ khai của nó lại đẻ ra hai vấn đề khổng lồ: **quá chậm** (vì mỗi truy cập RAM kéo theo truy cập bảng trang) và **quá tốn bộ nhớ** (vì bảng trang tuyến tính phình to hàng megabyte cho mỗi tiến trình). Chương cuối cùng của Trụ cột Ảo hóa này giải phẫu trọn vẹn năm chương lõi của OSTEP (`vm-paging`, `vm-tlbs`, `vm-smalltables`, `vm-beyondphys`, `vm-beyondphys-policy`): từ nguyên lý ánh xạ **VPN $\to$ PFN**, tăng tốc phần cứng bằng **TLB** và **ASID/PCID**, nén bảng trang bằng **Bảng trang Đa cấp** và **Bảng trang Đảo**, cho tới cơ chế **Hoán đổi trang (Swapping)**, xử lý **Page Fault**, các thuật toán thay thế kinh điển (**Optimal, FIFO, LRU, Clock**) và những đột phá kiến trúc của Linux năm 2026 (**Memory Folios, MGLRU, ZRAM và CXL Memory Tiering**).

---

## 4.1. Phân trang Cơ bản: VPN, PFN và Cấu trúc PTE (`vm-paging`)

> **Điểm mấu chốt**: Làm thế nào ảo hóa bộ nhớ bằng các trang kích thước cố định để xóa sổ hoàn toàn các khuyết tật của phân đoạn mà vẫn kiểm soát được chi phí thời gian và không gian?

### Nguyên lý Cốt lõi: Trang Ảo (Pages) và Khung Trang Vật lý (Page Frames)

Thay vì cắt không gian địa chỉ thành 3 phân đoạn biến đổi (Code, Heap, Stack), phân trang chia toàn bộ không gian địa chỉ ảo thành các mảnh cố định gọi là **trang (pages)**, và chia RAM vật lý thành một mảng các khe cố định có kích thước đúng bằng kích thước trang gọi là **khung trang (page frames)**.

Xét mô hình thu nhỏ trong Hình 18.1 & 18.2 OSTEP: không gian địa chỉ ảo cỡ `64 byte` chia làm 4 trang 16 byte (`VP 0..3`), đặt vào RAM vật lý `128 byte` gồm 8 khung trang (`PF 0..7`, trong đó `PF 0` dành cho HĐH):

```text
  KHÔNG GIAN ẢO (64 B, 4 trang)      BẢNG TRANG (Page Table)        RAM VẬT LÝ (128 B, 8 khung)
  +------------------+               +------+-----+                 +-------------------------+ 0
  | VP 0 (0..15)     | ------------> | VP 0 | PF3 | ------------+   | PF 0: Dành cho HĐH      |
  +------------------+               +------+-----+             |   +-------------------------+ 16
  | VP 1 (16..31)    | ------------> | VP 1 | PF7 | ----------+ |   | PF 1: (trống)           |
  +------------------+               +------+-----+           | |   +-------------------------+ 32
  | VP 2 (32..47)    | ------------> | VP 2 | PF5 | --------+ | |   | PF 2: VP 3 của tiến trình
  +------------------+               +------+-----+         | | |   +-------------------------+ 48
  | VP 3 (48..63)    | ------------> | VP 3 | PF2 | ------+ | | +-> | PF 3: VP 0 của tiến trình
  +------------------+               +------+-----+       | | |     +-------------------------+ 64
                                                          | | |     | PF 4: (trống)           |
                                                          | | |     +-------------------------+ 80
                                                          | | +---> | PF 5: VP 2 của tiến trình
                                                          | |       +-------------------------+ 96
                                                          | |       | PF 6: (trống)           |
                                                          | |       +-------------------------+ 112
                                                          | +-----> | PF 7: VP 1 của tiến trình
                                                          |         +-------------------------+ 128
                                                          +-------> (trỏ về PF 2 ở trên)
```

*Hình 4.1 (Hình 18.1–18.4 OSTEP): Ánh xạ không gian địa chỉ 64 byte vào RAM vật lý 128 byte qua Bảng trang.*

Phân trang lập tức mang lại hai ưu thế vượt trội so với phân đoạn:
1. **Linh hoạt tối đa**: HĐH không cần quan tâm tiến trình đặt Heap ở đâu hay Stack phát triển theo chiều nào; bất kỳ trang ảo nào cũng có thể nằm ở bất kỳ khung vật lý nào.
2. **Quản lý RAM trống cực kỳ đơn giản**: Khi cần cấp 4 trang cho tiến trình mới, HĐH chỉ việc bốc 4 khung trang bất kỳ từ danh sách khung trống (`free list`) — hoàn toàn **không còn phân mảnh ngoài**!

### Dịch Địa chỉ Ảo: Tách VPN và Offset

Để ghi nhớ từng trang ảo nằm ở khung vật lý nào, HĐH duy trì cho mỗi tiến trình một cấu trúc dữ liệu gọi là **Bảng trang (Page Table)**. Mọi địa chỉ ảo (Virtual Address — VA) sinh ra bởi CPU được tách làm hai phần:
- **Số hiệu Trang Ảo (`VPN` — Virtual Page Number)**: Các bit cao dùng để định danh trang ảo (làm chỉ số tra cứu bảng trang).
- **Độ dời trong Trang (`Offset`)**: Các bit thấp chỉ vị trí byte cụ thể bên trong trang đó — **giữ nguyên không thay đổi** sau khi dịch!

Với không gian 64 byte ($2^6$) và kích thước trang 16 byte ($2^4$): địa chỉ ảo dài 6 bit gồm **2 bit VPN** và **4 bit Offset**. Xét lệnh `movl 21, %eax`:
- Địa chỉ ảo `21` ở hệ nhị phân 6 bit là `010101` $\implies$ `VPN = 01` (trang ảo 1), `Offset = 0101` (byte thứ 5).
- Tra bảng trang tại chỉ số `VPN = 1` tìm thấy **Số hiệu Khung Vật lý (`PFN` — Physical Frame Number)** là `7` (nhị phân `111`).
- Thay `VPN` bằng `PFN` và ghép nguyên `Offset`: `111` + `0101` = `1110101` (**`117`** thập phân = $7 \times 16 + 5$)!

### Bảng trang Tuyến tính và Giải phẫu Mục Bảng trang (PTE)

Cấu trúc đơn giản nhất là **Bảng trang tuyến tính (Linear Page Table)** — một mảng phẳng đặt trong RAM vật lý, được chỉ tới bởi thanh ghi **Page-Table Base Register (`PTBR`)** trong MMU. Mỗi phần tử của mảng là một **Mục Bảng trang (Page Table Entry — PTE)**.

Hãy quan sát cấu trúc thực tế của một PTE 32-bit trên kiến trúc **Intel x86** (Hình 18.5 OSTEP):

```text
 31                           12 11   9  8   7   6   5   4   3   2   1   0
+-------------------------------+------+---+---+---+---+---+---+---+---+---+
|             PFN               |Avail | G |PAT| D | A |PCD|PWT|U/S|R/W| P |
+-------------------------------+------+---+---+---+---+---+---+---+---+---+
```

*Hình 4.2 (Hình 18.5 OSTEP): Bố cục 32 bit của một Mục Bảng trang (PTE) kiến trúc x86.*

Ý nghĩa kỹ thuật của từng nhóm bit cốt lõi trong PTE:
- **`PFN` (bit 31..12)**: 20 bit định danh khung trang vật lý 4 KB tương ứng.
- **`P` (Present — bit 0)**: Cho biết trang có đang cư trú trong RAM vật lý (`1`) hay không (`0` — đã bị swap ra đĩa hoặc hoàn toàn không hợp lệ). *(Lưu ý phần Aside của OSTEP: x86 không có bit `Valid` tách riêng với `Present`; khi `P = 0`, phần cứng bắn trap về HĐH, và HĐH sẽ tra cấu trúc quản trị vùng nhớ nội bộ như `vm_area_struct` trên Linux để phân biệt trang hợp lệ đang ở đĩa với truy cập trái phép!)*
- **`R/W` (Read/Write — bit 1)** & **`U/S` (User/Supervisor — bit 2)**: Các **bit bảo vệ (protection bits)** quyết định trang có được phép ghi hay không và mã User Mode có được phép chạm vào hay chỉ dành riêng cho Kernel Mode. (Trên x86-64 còn bổ sung bit **`NX/XD`** ở bit 63 cấm thực thi mã trên trang dữ liệu.)
- **`A` (Accessed / Reference — bit 5)**: Phần cứng tự bật lên `1` mỗi khi trang được đọc hoặc ghi — dữ liệu đầu vào cốt lõi cho thuật toán thay thế trang (như Clock/LRU).
- **`D` (Dirty / Modified — bit 6)**: Phần cứng tự bật lên `1` khi trang bị **ghi sửa đổi** kể từ lúc nạp vào RAM — báo cho HĐH biết có cần ghi ngược xuống đĩa khi đuổi trang hay không.
- **`PWT`, `PCD`, `PAT`, `G` (bit 3, 4, 7, 8)**: Điều khiển chế độ bộ nhớ đệm phần cứng (Write-Through, Cache Disable, Page Attribute Table) và cờ **Global (`G`)** giữ mục dịch của nhân không bị xóa khi xả TLB.

### Hai Khuyết tật Chí mạng của Phân trang Ngây thơ

Dù loại bỏ được phân mảnh ngoài, phân trang tuyến tính ngây thơ vấp ngay phải hai bức tường lớn:

1. **Quá tốn bộ nhớ (Too Big)**: Xét hệ thống 32-bit ($2^{32} = 4\text{ GB}$), trang 4 KB ($2^{12}$ byte) $\implies$ mỗi tiến trình có $2^{20} \approx 1\text{ triệu}$ mục PTE. Với mỗi PTE dài 4 byte, **một bảng trang tuyến tính chiếm tới 4 MB**. Chạy 100 tiến trình sẽ đốt **400 MB RAM** chỉ riêng cho bảng trang (còn trên không gian 64-bit thì kích thước bảng tuyến tính là con số thiên văn bất khả thi!).
2. **Quá chậm (Too Slow)**: Vì bảng trang nằm trong RAM vật lý, để thực thi mỗi lệnh truy cập bộ nhớ, phần cứng phải làm **hai lượt truy cập RAM**: lượt 1 đọc `PTE = AccessMemory(PTBR + VPN * sizeof(PTE))`, kiểm tra `Valid` và `ProtectBits`, rồi lượt 2 mới truy cập dữ liệu thực `AccessMemory((PTE.PFN << SHIFT) | offset)` (Hình 18.6 OSTEP).
   - Xét vết thực thi vòng lặp C đơn giản `for (i = 0; i < 1000; i++) array[i] = 0;` biên dịch ra 4 lệnh x86 (`movl`, `incl`, `cmpl`, `jne`, Hình 18.7 OSTEP): mỗi vòng lặp có 4 lần nạp lệnh + 1 lần ghi mảng = **5 truy cập bộ nhớ gốc**, nhưng vì mỗi truy cập phải tra bảng trang 1 lần nên thực tế phát sinh tới **10 truy cập RAM vật lý** — làm chậm chương trình đi **gấp 2 lần hoặc hơn**!

Hai mục tiếp theo sẽ lần lượt giải quyết triệt để hai bài toán này: **TLB** để tăng tốc độ và **Bảng trang Đa cấp** để thu nhỏ kích thước.

---

## 4.2. Tăng tốc Dịch Địa chỉ bằng Bộ đệm TLB (`vm-tlbs`)

> **Điểm mấu chốt**: Làm thế nào loại bỏ lượt truy cập bảng trang chậm chạp trên hầu hết các phép đọc/ghi bộ nhớ để phân trang chạy nhanh ngang ngửa bộ nhớ vật lý?

### Cơ chế Bộ đệm TLB (Translation-Lookaside Buffer)

Giải pháp kinh điển đến từ phần cứng (được John Couleur & Edward Glaser sáng chế năm 1964 và đặt tên *Translation-Lookaside Buffer* trong kiến trúc IBM System/370): tích hợp ngay trong MMU một bộ nhớ đệm tốc độ siêu cao chứa các bản dịch `VPN -> PFN` vừa dùng gần đây — gọi là **TLB** (tên gọi chính xác hơn về bản chất là *address-translation cache*). Một TLB điển hình chỉ có **32, 64 hoặc 128 mục** nhưng là **bộ đệm liên kết toàn phần (fully-associative cache)** — phần cứng so khớp song song đồng thời tất cả các mục chỉ trong 1–2 chu kỳ xung nhịp!

```c
// Luồng điều khiển TLB do phần cứng quản lý (Hardware-Managed TLB, Hình 19.1 OSTEP)
VPN = (VirtualAddress & VPN_MASK) >> SHIFT;
(Success, TlbEntry) = TLB_Lookup(VPN);
if (Success == True) {                           // ---> TLB HIT (nhanh nhất!)
    if (CanAccess(TlbEntry.ProtectBits) == True) {
        Offset   = VirtualAddress & OFFSET_MASK;
        PhysAddr = (TlbEntry.PFN << SHIFT) | Offset;
        Register = AccessMemory(PhysAddr);       // Chỉ đúng 1 lần đọc RAM!
    } else {
        RaiseException(PROTECTION_FAULT);
    }
} else {                                         // ---> TLB MISS (chậm!)
    PTEAddr = PTBR + (VPN * sizeof(PTE));
    PTE     = AccessMemory(PTEAddr);             // Đọc bảng trang từ RAM
    if (PTE.Valid == False)
        RaiseException(SEGMENTATION_FAULT);
    else if (CanAccess(PTE.ProtectBits) == False)
        RaiseException(PROTECTION_FAULT);
    else {
        TLB_Insert(VPN, PTE.PFN, PTE.ProtectBits);
        RetryInstruction();                      // Chạy lại lệnh -> lần này TLB Hit!
    }
}
```

### Tính Cục bộ (Locality) và Phép màu của TLB trên Mảng Dữ liệu

Xét vòng lặp cộng dồn mảng 10 số nguyên 4-byte `a[0..9]` đặt từ địa chỉ ảo `100` trong hệ thống trang 16 byte (`VPN=06` chứa `a[0..2]`, `VPN=07` chứa `a[3..6]`, `VPN=08` chứa `a[7..9]`, Hình 19.2 OSTEP):
- Truy cập `a[0]` (`VPN=06`): **TLB Miss** $\to$ nạp ánh xạ `VPN 06` vào TLB.
- Truy cập `a[1]`, `a[2]`: **TLB Hit, Hit** (vì nằm chung trang `VPN=06`!).
- Truy cập `a[3]` (`VPN=07`): **TLB Miss**, sau đó `a[4..6]`: **Hit, Hit, Hit**.
- Truy cập `a[7]` (`VPN=08`): **TLB Miss**, sau đó `a[8..9]`: **Hit, Hit**.

Tổng kết 10 lần truy cập: `miss, hit, hit, miss, hit, hit, hit, miss, hit, hit` $\implies$ tỷ lệ trúng **70%** ngay ở lần quét đầu tiên nhờ **Tính cục bộ Không gian (Spatial Locality)**! Trên trang thực tế 4 KB (chứa tới 1.024 số nguyên 4-byte), ta chỉ dính **1 TLB miss duy nhất cho mỗi 1.024 phần tử** (tỷ lệ trúng > 99.9%). Và nếu chương trình sớm duyệt lại mảng đó lần thứ hai, toàn bộ 10 truy cập đều **100% TLB Hit** nhờ **Tính cục bộ Thời gian (Temporal Locality)**.

Tuy nhiên, quy luật vật lý (tốc độ ánh sáng & diện tích mạch so sánh song song) ép TLB phải **nhỏ** để giữ độ trễ cực thấp. Nếu một chương trình truy cập ngẫu nhiên số lượng trang vượt quá **Độ phủ TLB (TLB Coverage)** (số mục TLB $\times$ kích thước trang), nó sẽ bị bão TLB miss làm sụp đổ hiệu năng — nguyên lý mà OSTEP vinh danh là **Định luật Culler (*RAM isn't always RAM*)**. Phép đo thực nghiệm `tlb.c` (dựa trên phương pháp Saavedra-Barrera 1992, Hình 19.5 OSTEP) cho thấy bậc thang độ trễ rõ rệt trên hệ thống có TLB 2 cấp:
- $\le 8$ trang (vừa L1 TLB): **~5 ns/truy cập**.
- $16 \dots 512$ trang (tràn sang L2 TLB): nhảy vọt lên **~20 ns/truy cập**.
- $\ge 1024$ trang (tràn L2 TLB, phải tra bảng trang RAM): vọt lên **~70 ns/truy cập** — chậm gấp **14 lần**!

### CISC (Hardware-Managed TLB) vs RISC (Software-Managed TLB)

Ai là người đi tìm PTE khi xảy ra TLB Miss? Cuộc chiến lịch sử CISC vs RISC (Patterson & Hennessy) tạo ra hai trường phái rõ rệt:

| Tiêu chí | Hardware-Managed TLB (CISC: Intel x86 / x86-64, ARM64) | Software-Managed TLB (RISC cổ điển: MIPS R4000, SPARC v9) |
| :--- | :--- | :--- |
| **Cơ chế khi TLB Miss** | Mạch phần cứng (**Page Table Walker**) tự đọc thanh ghi `CR3`, duyệt bảng trang theo định dạng cứng của CPU, nạp TLB và chạy lại lệnh. | Phần cứng chỉ bắn ngoại lệ **`TLB_MISS`** sang Kernel Mode; **trình xử lý bẫy bằng phần mềm của HĐH** tự tra bảng trang và gọi lệnh đặc quyền nạp TLB. |
| **Ưu điểm** | Xử lý miss nhanh (không tốn chi phí chuyển chế độ bẫy trap); đơn giản hóa mã nhân. | **Linh hoạt tuyệt đối** — HĐH tự do chọn bất kỳ cấu trúc dữ liệu bảng trang nào (cây, bảng băm, mảng) mà phần cứng không cần biết; mạch phần cứng đơn giản hơn. |
| **Chi tiết kỹ thuật đặc biệt** | Định dạng PTE và số cấp bảng trang bị khóa cứng theo chuẩn phần cứng. | (1) `return-from-trap` phải quay lại **chính lệnh gây miss** (khác syscall quay về lệnh sau); (2) phải tránh **vòng lặp TLB miss vô tận** bằng cách đặt mã handler ở vùng vật lý không ánh xạ hoặc dùng mục TLB ghim cố định (**wired entries**). |

Trên MIPS R4000 (Hình 19.4 OSTEP), mỗi mục TLB 64-bit chứa `VPN` (19 bit cho nửa không gian người dùng), `G` (Global bit), `ASID` (8 bit), `PFN` (24 bit hỗ trợ tới 64 GB RAM), `C` (3 bit Coherence), `D` (Dirty), `V` (Valid); và cung cấp 4 lệnh đặc quyền thao tác TLB (`TLBP` dò tìm, `TLBR` đọc, `TLBWI` ghi theo chỉ số, `TLBWR` ghi ngẫu nhiên) cùng thanh ghi `wired` ghim các mục cố định cho nhân.

### Bài toán Chuyển đổi Ngữ cảnh (Context Switch) & Cơ chế ASID / PCID

TLB chứa các ánh xạ `VPN -> PFN` chỉ đúng cho **tiến trình hiện tại**. Nếu Tiến trình P1 ánh xạ `VPN 10 -> PFN 100` và Tiến trình P2 ánh xạ `VPN 10 -> PFN 170`, ta tuyệt đối không thể để cả hai mục nằm chung trong TLB mà không phân biệt được của ai!

*(Lưu ý phân biệt: **TLB Valid Bit** chỉ cho biết khe TLB đó hiện có đang lưu một bản dịch hợp lệ hay đang trống; khác hoàn toàn với **Page Table Valid Bit** vốn cho biết trang ảo có thuộc phạm vi hợp pháp của tiến trình hay không!)*

Có hai giải pháp để giữ an toàn TLB khi Context Switch:
1. **Xả sạch TLB (TLB Flush)**: Đặt toàn bộ bit `valid` trong TLB về `0` mỗi khi đổi tiến trình (trên x86 truyền thống, ghi giá trị mới vào thanh ghi `CR3` tự động xả sạch các mục TLB không gắn cờ Global `G`). Giải pháp này đúng tuyệt đối nhưng **đắt đỏ**: mỗi lần quay lại chạy, tiến trình đều phải chịu hàng loạt TLB miss lạnh.
2. **Mã định danh Không gian Địa chỉ — ASID (MIPS/ARM) / PCID (x86-64)**: Bổ sung một trường nhãn ngắn (**ASID** — Address Space Identifier, ví dụ 8 bit trên MIPS hay 12 bit **PCID** trên x86-64) vào mỗi mục TLB, kèm thanh ghi đặc quyền lưu ASID của tiến trình đang chạy:

```text
+-----+-----+-------+------+------+
| VPN | PFN | valid | prot | ASID |
+-----+-----+-------+------+------+
|  10 | 100 |   1   | rwx  |   1  |  <-- của Tiến trình P1
|  10 | 170 |   1   | rwx  |   2  |  <-- của Tiến trình P2 (cùng tồn tại an toàn!)
|  50 | 101 |   1   | r-x  |   2  |  <-- cùng chia sẻ trang mã vật lý PFN 101 với P1
+-----+-----+-------+------+------+
```

Nhờ ASID/PCID, nhiều tiến trình cùng chia sẻ TLB mà **không cần xả sạch khi chuyển ngữ cảnh**! Riêng các trang dùng chung toàn hệ thống (như mã nhân) được gắn bit **Global (`G = 1`)** để phần cứng bỏ qua kiểm tra ASID. Khi số tiến trình vượt quá $2^8 = 256$ (hoặc $2^{12} = 4096$), HĐH chỉ cần xoay vòng/tái phân bổ ASID và xả TLB ở thời điểm xoay vòng đó.

Cuối cùng, khi TLB đầy và cần nạp mục mới, phần cứng dùng chính sách thay thế **LRU** hoặc **Random** (chính sách Random có lợi thế tránh trường hợp bệnh lý khi vòng lặp duyệt đúng $n + 1$ trang trên TLB cỡ $n$ khiến LRU trượt 100%).

---

## 4.3. Thu nhỏ Bảng trang: Bảng trang Đa cấp & Bảng trang Đảo (`vm-smalltables`)

> **Điểm mấu chốt**: Làm thế nào thu nhỏ kích thước bảng trang xuống mức tỷ lệ với phần bộ nhớ *thực sự đang dùng* của không gian địa chỉ thưa, thay vì tỷ lệ với tổng kích thước không gian ảo 32-bit hay 64-bit?

### Hai Bước đệm Trước khi Tới Đa cấp

1. **Giải pháp đơn giản — Tăng kích thước trang (Bigger Pages)**: Tăng trang từ 4 KB lên 16 KB giúp giảm kích thước bảng trang tuyến tính 4 lần (từ 4 MB xuống 1 MB). Nhưng nhược điểm là làm bùng phát **Phân mảnh Trong** khi ứng dụng cấp nhiều vùng nhỏ rải rác; do đó trang cơ sở vẫn giữ ở 4 KB (x86/ARM/RISC-V) hoặc 8 KB (SPARC). *(Tuy nhiên, hỗ trợ **đa kích thước trang — Multiple Page Sizes / Superpages** 2 MB, 4 MB, 1 GB lại cực kỳ hữu ích không phải để tiết kiệm bảng trang mà để tăng **TLB Coverage** cho các hệ quản trị CSDL truy cập ngẫu nhiên mảng dữ liệu khổng lồ!)*
2. **Giải pháp lai — Kết hợp Phân đoạn và Phân trang (Hybrid Paging & Segments)** (Jack Dennis — Multics): Tách địa chỉ ảo thành `[Seg (2 bit) | VPN | Offset]`, dùng 3 cặp thanh ghi `Base`/`Bounds` riêng cho Code, Heap, Stack — trong đó `Base` trỏ tới **địa chỉ vật lý của bảng trang của đoạn đó**, còn `Bounds` lưu số trang hợp lệ tối đa của đoạn đó. Khoảng trống mênh mông giữa Heap và Stack biến mất khỏi bảng trang! Thế nhưng phương pháp lai vẫn vướng hai nhược điểm cố hữu của phân đoạn: (a) kém hiệu quả nếu bản thân đoạn Heap dùng thưa, và (b) **Phân mảnh Ngoài quay trở lại** vì bảng trang của từng đoạn có kích thước biến đổi tùy ý, khó cấp phát liên tục trong RAM vật lý.

### Giải pháp Chuẩn mực Toàn ngành: Bảng trang Đa cấp (Multi-Level Page Tables)

Để loại bỏ hoàn toàn các vùng bảng trang vô hiệu mà **không cần phân đoạn**, kiến trúc máy tính hiện đại biến bảng trang tuyến tính thành một **cấu trúc cây** mang tên **Bảng trang Đa cấp (Multi-Level Page Table)**:

1. Chặt bảng trang tuyến tính thành các mảnh vừa khít đúng **1 trang vật lý**.
2. Nếu một trang bảng trang chứa **100% PTE không hợp lệ**, **tuyệt đối không cấp phát khung RAM vật lý cho nó**.
3. Dùng một bảng cấp trên gọi là **Thư mục trang (Page Directory)** gồm các **PDE (Page Directory Entry)** — mỗi PDE có 1 bit `valid` và 1 `PFN` trỏ tới một trang của bảng trang cấp dưới (nếu `PDE.valid == 1` nghĩa là trang PT cấp dưới đó tồn tại và có ít nhất 1 PTE hợp lệ; nếu `PDE.valid == 0`, cả vùng không gian ảo tương ứng là trống rỗng!).

#### Giải phẫu từng Bit trên Ví dụ 2 Cấp Kinh điển (Hình 20.4 & 20.5 OSTEP)

Xét không gian ảo `16 KB` với trang `64 byte`, PTE `4 byte`:
- Tổng địa chỉ ảo: **14 bit** = **8 bit VPN** (256 trang ảo) + **6 bit Offset**.
- Mỗi trang 64 byte chứa được đúng $\frac{64}{4} = 16$ PTE $\implies$ cần **4 bit `PTIndex`** chọn 1 trong 16 PTE trên 1 trang bảng trang.
- 256 PTE chia làm $\frac{256}{16} = 16$ trang bảng trang $\implies$ Page Directory có 16 PDE $\implies$ cần **4 bit `PDIndex`** cao nhất!

```text
  Bit:    13 12 11 10   9  8  7  6   5  4  3  2  1  0
         +-----------+ +----------+ +----------------+
         |  PDIndex  | | PTIndex  | |     Offset     |
         +-----------+ +----------+ +----------------+
         |<-------- 8-bit VPN --->| |<- 6-bit offset>|
```

Giả sử tiến trình chỉ dùng `VPN 0, 1` (Code), `VPN 4, 5` (Heap) và `VPN 254, 255` (Stack):
- Thay vì cấp phát cả **16 trang** cho bảng tuyến tính, bảng 2 cấp chỉ cấp đúng **3 trang**: 1 trang Page Directory (`PDBR`) + 1 trang PT ở `PFN 100` (chứa VPN `0..15`, nơi chỉ 0, 1, 4, 5 hợp lệ) + 1 trang PT ở `PFN 101` (chứa VPN `240..255`, nơi chỉ 254, 255 hợp lệ). Toàn bộ 14 trang PT ở giữa (`PDIndex = 1..14`) bị đánh dấu `PDE.valid = 0` và **không tốn lấy 1 byte RAM**!

**Truy vết dịch địa chỉ ảo `0x3F80`** (byte đầu của trang Stack `VPN 254`):
- Nhị phân 14-bit: `1111` (`PDIndex = 15`) | `1110` (`PTIndex = 14`) | `000000` (`Offset = 0`).
- **Bước 1 (đọc PDE)**: `PDEAddr = PDBR + (15 * sizeof(PDE))` $\to$ thấy `valid = 1`, `PDE.PFN = 101`.
- **Bước 2 (đọc PTE)**: `PTEAddr = (101 << 6) + (14 * sizeof(PTE))` $\to$ thấy `valid = 1`, `prot = rw-`, `PTE.PFN = 55` (`0x37`).
- **Bước 3 (ghép địa chỉ vật lý)**: `PhysAddr = (55 << 6) | 0 = 0x0DC0`.

#### Mở rộng lên 3, 4 và 5 Cấp (More Than Two Levels)

Nguyên tắc vàng của bảng trang đa cấp là **mọi mảnh bảng ở mọi cấp đều phải vừa khít đúng 1 trang vật lý** để HĐH có thể cấp phát từng trang lẻ ở bất kỳ đâu (không bao giờ cần cấp vùng liên tục nhiều trang!). Xét hệ thống địa chỉ 30-bit, trang 512 byte, PTE 4 byte:
- 9 bit Offset $\implies$ còn **21 bit VPN**.
- Mỗi trang 512 byte chứa $\frac{512}{4} = 128$ mục $\implies$ cần **7 bit** cho mỗi cấp chỉ số!
- Nếu chỉ dùng 2 cấp, `PDIndex` còn tới $21 - 7 = 14\text{ bit}$ ($2^{14}$ mục = 128 trang — phá vỡ mục tiêu 1 trang!).
- Do đó ta cắt tiếp Page Directory thành 2 cấp nữa, tạo thành **cây 3 cấp**: `PD Index 0 (7 bit)` | `PD Index 1 (7 bit)` | `PT Index (7 bit)` | `Offset (9 bit)`!

#### Đánh đổi Thời gian – Không gian (Time–Space Trade-off) và Bảng trang Đảo

Bảng trang đa cấp là biểu tượng kinh điển của đánh đổi **Thời gian vs Không gian**:
- **Được Không gian & Quản trị**: Bộ nhớ bảng trang chỉ tỷ lệ với phần không gian ảo *thực sự sử dụng*; mọi trang bảng trang nằm rời rạc tùy ý trong RAM vật lý nhờ tầng gián tiếp.
- **Mất Thời gian khi TLB Miss & Tăng Độ phức tạp**: Khi TLB Hit, tốc độ vẫn y hệt (1 truy cập RAM). Nhưng khi **TLB Miss**, bảng $k$ cấp buộc phải thực hiện **$k$ lần truy cập RAM tuần tự** (2 lần cho bảng 2 cấp, 4 lần cho bảng 4 cấp x86-64) mới lấy được PTE!

Ở cực tiết kiệm không gian tuyệt đối hơn nữa là **Bảng trang Đảo (Inverted Page Table)** (từng dùng trên kiến trúc PowerPC): thay vì mỗi tiến trình có một bảng trang riêng, toàn bộ hệ thống chỉ duy trì **duy nhất một bảng** có đúng $M$ mục ứng với $M$ khung trang vật lý (mục thứ $i$ ghi rõ khung vật lý $i$ hiện đang thuộc về `(PID, VPN)` nào), kết hợp một bảng băm (hash table) phủ lên trên để tránh quét tuyến tính $O(M)$. Ngoài ra, trong các hệ thống chịu áp lực bộ nhớ cực lớn (như VAX/VMS), ngay cả bản thân các trang bảng trang cũng có thể đặt trong không gian ảo của nhân và **hoán đổi (swap) ra đĩa** khi cần!

:::concept Chuỗi Dịch Địa chỉ Hoàn chỉnh & "Cơn ác mộng 2D Page Walk" trong Ảo hóa Phần cứng
Tổng hợp TLB + Bảng trang Đa cấp, một phép đọc bộ nhớ bình thường tưởng chừng vô hại trong C (`int val = *p;`) ẩn chứa toàn bộ cỗ máy phần cứng phức tạp sau:
1. **Đường dẫn nóng (TLB Hit — ~99%+ trường hợp)**: Tra song song L1/L2 TLB $\to$ kiểm tra `ASID/PCID` và quyền `R/W/X/U` $\to$ ghép `PFN | Offset` $\to$ truy cập L1/L2/L3 Cache (chỉ ~1–4 chu kỳ CPU).
2. **Đường dẫn lạnh (TLB Miss trên bảng 4 cấp x86-64)**: Bộ duyệt bảng trang phần cứng (*Hardware Page Walker*) phải thực hiện **4 lần đọc RAM nối tiếp phụ thuộc nhau** (`CR3 -> PML4E -> PDPTE -> PDE -> PTE`) — nếu tất cả đều trượt L3 Cache, riêng việc dịch 1 địa chỉ đã ngốn tới **~300–400 chu kỳ CPU** trước khi đọc được 1 byte dữ liệu!
3. **Ảo hóa Lồng nhau (VM Hypervisor — Intel EPT / AMD NPT)**: Khi chạy hệ điều hành khách (Guest OS) bên trong máy ảo đám mây (KVM/VMware), bản thân mỗi bước đọc bảng trang 4 cấp của Guest lại phải đi qua bảng trang 4 cấp của Host (EPT) để dịch *Guest Physical Address $\to$ Host Physical Address*! Nếu trượt hết các bộ đệm, **1 lần TLB Miss đơn lẻ có thể bùng nổ thành tối đa $(4 + 1) \times (4 + 1) - 1 = 24$ lần truy cập bộ nhớ**!

Để thuần hóa chi phí này, CPU hiện đại trang bị thêm **Page-Walk Caches (Paging-Structure Caches)** chuyên lưu các mục cấp trên (`PML4E`, `PDPTE`, `PDE`) giúp cắt bớt 2–3 bước duyệt đầu tiên, và sử dụng rộng rãi **Huge Pages (2 MB / 1 GB)** nhằm vừa mở rộng độ phủ TLB lên 512 lần, vừa cắt ngắn độ sâu cây bảng trang xuống còn 3 hoặc 2 cấp!
:::

---

## 4.4. Vượt ra ngoài Bộ nhớ Vật lý: Swapping & Xử lý Page Fault (`vm-beyondphys`)

> **Điểm mấu chốt**: Làm thế nào HĐH khai thác một thiết bị lưu trữ lớn hơn nhưng chậm hơn (HDD/SSD) để mang lại ảo giác không gian bộ nhớ ảo lớn hơn nhiều lần dung lượng RAM vật lý thực tế?

Trước thời bộ nhớ ảo, lập trình viên phải dùng kỹ thuật **Lớp phủ Bộ nhớ (Memory Overlays)** — tự viết mã nạp/xả từng khúc chương trình từ đĩa vào RAM bằng tay trước khi gọi hàm! Để giải phóng lập trình viên và phục vụ đa chương trình, HĐH tạo ra một tầng bổ sung bên dưới RAM trong hệ phân cấp bộ nhớ: **Không gian Hoán đổi (Swap Space)**.

### Swap Space, Bit Hiện diện (`Present Bit`) và Vùng Nhị phân Chỉ đọc

HĐH dành sẵn một vùng trên đĩa cứng/SSD (gọi là **swap space**) để đọc/ghi các trang bộ nhớ theo đơn vị đúng bằng kích thước trang. Hình 21.1 OSTEP minh họa một máy có 4 khung RAM vật lý và 8 khối swap: ba tiến trình (`Proc 0, 1, 2`) giữ các trang nóng trong RAM và cất các trang nguội ngoài swap, còn `Proc 3` bị đẩy toàn bộ ra swap.

*(Lưu ý tối ưu quan trọng: Không phải mọi trang bị đuổi đều phải ghi ra swap! Các trang **mã lệnh nhị phân chỉ đọc** vốn đã có bản gốc bất biến trong tệp thực thi trên hệ thống tệp; khi cần chỗ trống, HĐH chỉ việc vứt bỏ khung RAM đó đi và sau này nạp lại trực tiếp từ tệp nhị phân trên đĩa.)*

Để phân biệt một trang hợp lệ đang ở trong RAM hay đang nằm ngoài đĩa, mỗi PTE mang **Bit Hiện diện (`Present bit`, `P`)**:
- `P = 1`: Trang đang có mặt trong RAM vật lý tại `PTE.PFN`.
- `P = 0`: Trang hiện **không ở trong RAM** mà nằm ngoài đĩa! Lúc này, HĐH khéo léo tái sử dụng chính các bit `PFN` của PTE để cất **địa chỉ khối trên đĩa (`DiskAddr`)** của trang đó.

### Luồng Điều khiển Xử lý Lỗi trang (Page Fault)

Khi tiến trình truy cập một trang hợp lệ có `P = 0`, phần cứng không thể tự xử lý và bắn ra ngoại lệ **Lỗi trang (Page Fault)** *(về bản chất là một "page miss" hợp pháp chứ không phải lỗi chương trình)*, chuyển quyền sang **Trình xử lý Lỗi trang của HĐH (OS Page-Fault Handler)**.

**Tại sao 100% các hệ thống (kể cả x86 dùng hardware-managed TLB) đều giao Page Fault cho phần mềm HĐH xử lý?** Vì hai lý do thuyết phục: (1) Đọc đĩa tốn hàng mili-giây nên chi phí chạy vài nghìn lệnh phần mềm là hạt cát giữa sa mạc, và (2) mạch phần cứng không nên phải gánh sự phức tạp của trình điều khiển ổ đĩa hay cấu trúc quản lý không gian swap.

Toàn bộ luồng phối hợp Phần cứng (Hình 21.2 OSTEP) và Phần mềm (Hình 21.3 OSTEP) diễn ra chặt chẽ qua hai pha:

```c
// === PHA 1: PHẦN CỨNG (Khi TLB Miss) ===
PTEAddr = PTBR + (VPN * sizeof(PTE));
PTE     = AccessMemory(PTEAddr);
if (PTE.Valid == False)
    RaiseException(SEGMENTATION_FAULT);     // Truy cập địa chỉ bất hợp pháp -> giết!
else if (CanAccess(PTE.ProtectBits) == False)
    RaiseException(PROTECTION_FAULT);       // Vi phạm quyền đọc/ghi/thực thi -> giết!
else if (PTE.Present == True) {
    TLB_Insert(VPN, PTE.PFN, PTE.ProtectBits);
    RetryInstruction();
} else {                                    // Valid == True NHƯNG Present == False!
    RaiseException(PAGE_FAULT);             // Trao quyền cho OS Page-Fault Handler
}

// === PHA 2: PHẦN MỀM (OS Page-Fault Handler) ===
PFN = FindFreePhysicalPage();
if (PFN == -1)                              // RAM vật lý đã đầy!
    PFN = EvictPage();                      // Chạy chính sách thay thế trang đuổi 1 trang
DiskRead(PTE.DiskAddr, PFN);                // Phát I/O đĩa -> chuyển tiến trình sang BLOCKED!
                                            // (HĐH tranh thủ chạy tiến trình khác trong lúc chờ)
PTE.Present = True;                         // Khi I/O xong: đánh dấu trang đã vào RAM
PTE.PFN     = PFN;                          // Ghi khung vật lý mới vào PTE
RetryInstruction();                         // Chạy lại lệnh gây lỗi -> TLB miss -> TLB hit!
```

### Đuổi trang Chủ động trong Nền: High/Low Watermark và Swap Daemon

Trên thực tế, HĐH không bao giờ thụ động ngồi chờ đến khi RAM cạn sạch 0 khung trống mới hốt hoảng đi đuổi trang. Thay vào đó, nhân duy trì hai ngưỡng nước: **Ngưỡng thấp (Low Watermark — `LW`)** và **Ngưỡng cao (High Watermark — `HW`)**, cùng một luồng nền gọi là **Swap Daemon / Page Daemon** (thuật ngữ *daemon* được nhóm Fernando Corbató ở Project MAC lấy cảm hứng từ *"Con quỷ của Maxwell"* trong nhiệt động lực học năm 1963 — tác tử cần mẫn dọn dẹp âm thầm trong nền!).

- Khi số trang RAM trống tụt xuống dưới **`LW`**, Swap Daemon thức dậy và bắt đầu đuổi các trang ít dùng ra đĩa cho tới khi số trang trống phục hồi lên mức **`HW`**, rồi lại đi ngủ.
- Làm việc theo lô trong nền mang lại lợi ích lớn (nguyên lý *Do Work in the Background*): HĐH có thể **gom cụm (cluster/group)** nhiều trang bẩn thành một lượt ghi liên tục lớn xuống đĩa, giảm mạnh thời gian di chuyển đầu đọc (seek/rotational overhead), đồng thời giúp tiến trình gặp Page Fault luôn có sẵn khung trống để nạp ngay mà không bị chặn chờ đuổi trang! Trên Linux, bạn có thể trực tiếp theo dõi lưu lượng hoán đổi theo từng giây qua cột `si` (swap-in) và `so` (swap-out) của lệnh `vmstat 1` và kiểm tra vùng swap bằng `swapon -s` hay `cat /proc/meminfo`.

---

## 4.5. Chính sách Thay thế Trang (Page Replacement) & Hiện tượng Thrashing (`vm-beyondphys-policy`)

> **Điểm mấu chốt**: Khi bộ nhớ chịu áp lực lớn, HĐH nên chọn đuổi trang nào để tối thiểu hóa số lần phải đọc đĩa chậm chạp? Và làm sao triển khai chính sách đó với chi phí gần bằng không?

### RAM là Bộ đệm & Công thức AMAT Khắc nghiệt

Vì RAM vật lý lưu tập con các trang nóng của toàn bộ không gian ảo, ta đánh giá hiệu năng hệ thống bộ nhớ ảo bằng đúng công thức **Thời gian Truy cập Bộ nhớ Trung bình (AMAT — Average Memory Access Time)** của kiến trúc máy tính:

$$\text{AMAT} = T_M + (P_{\text{Miss}} \cdot T_D)$$

Trong đó $T_M$ là độ trễ truy cập RAM (~$100\text{ ns}$), $T_D$ là độ trễ truy cập ổ đĩa (~$10\text{ ms} = 10{,}000{,}000\text{ ns}$ — chậm gấp **100.000 lần** RAM!), và $P_{\text{Miss}} = 1 - P_{\text{Hit}}$ là xác suất trượt (page fault):
- Nếu $P_{\text{Hit}} = 90\%$ ($P_{\text{Miss}} = 0.1$): $\text{AMAT} = 100\text{ ns} + 0.1 \times 10\text{ ms} \approx \mathbf{1\text{ ms}}$ — chậm gấp **10.000 lần** RAM!
- Ngay cả khi $P_{\text{Hit}} = 99.9\%$ ($P_{\text{Miss}} = 0.001$): $\text{AMAT} = 100\text{ ns} + 10\ \mu\text{s} = \mathbf{10.1\ \mu\text{s}}$ — vẫn chậm gấp **100 lần** RAM!

Con số lạnh lùng đó chứng minh: **tỷ lệ trúng trang phải tiệm cận cực sát 100%**, nếu không ứng dụng sẽ bò với tốc độ ổ đĩa! Trong phân loại **3C Cache Misses** của Mark Hill (1987) — gồm *Compulsory (khởi động lạnh)*, *Capacity (tràn dung lượng)* và *Conflict (xung đột ánh xạ)* — bộ đệm trang của HĐH có tính liên kết toàn phần nên chỉ tồn tại 2 loại đầu (không có Conflict miss).

### So sánh Bốn Chính sách Kinh điển trên Cùng Chuỗi Truy cập

Xét chuỗi tham chiếu chuẩn của OSTEP: **`0, 1, 2, 0, 1, 3, 0, 3, 1, 2, 1`** với bộ nhớ chứa tối đa **3 trang**:

1. **Tối ưu Belady (Optimal / MIN — 1966)**: Luôn đuổi trang **sẽ được dùng lại xa nhất trong tương lai**. Khi `3` đến (cache đang có `{0, 1, 2}`), nhìn về tương lai thấy `0` sắp dùng ngay, `1` sau đó, còn `2` xa nhất $\implies$ đuổi `2`. Khi `2` đến (cache `{0, 1, 3}`), đuổi `3` (hoặc `0`). Kết quả: **6 Hit / 5 Miss (54.5% — hoặc 85.7% nếu trừ 4 compulsory miss)**. Dù bất khả thi vì cần biết tương lai, Optimal là thước đo chuẩn vàng để đánh giá mọi thuật toán thực tế.
2. **FIFO (First-In, First-Out)**: Đuổi trang nạp vào sớm nhất. Khi `3` đến, FIFO mù quáng đuổi ngay `0` (dù `0` vừa dùng và sắp dùng lại ngay ở bước kế tiếp!), gây chuỗi miss dây chuyền trên `0`, `1`, `2`. Kết quả: chỉ **4 Hit / 7 Miss (36.4%)**. Tệ hơn nữa, FIFO dính căn bệnh kỳ dị mang tên **Nghịch lý Belady** (phân tích kỹ trong hộp Khái niệm bên dưới).
3. **Random**: Chọn ngẫu nhiên một trang để đuổi. Kết quả phụ thuộc vận may: chạy 10.000 lần thử trên chuỗi mẫu (Hình 22.4 OSTEP), hơn 40% số lần Random đạt tới 6 Hit ngang Optimal, nhưng cũng có lúc tụt còn 2 Hit.
4. **LRU (Least-Recently-Used) & LFU (Least-Frequently-Used)**: Học từ quá khứ dựa trên **nguyên lý tính cục bộ** (Peter Denning, 1970) — trang vừa được dùng gần đây (recency) hoặc dùng nhiều lần (frequency) có xác suất cao sẽ sớm được dùng lại. Trên chuỗi mẫu (Hình 22.5 OSTEP), khi `3` đến, LRU thấy `2` lâu nhất chưa đụng tới nên đuổi `2`; khi `2` đến, đuổi `0` $\implies$ đạt trọn vẹn **6 Hit / 5 Miss ngang ngửa Optimal**!

### Hiệu năng trên Ba Tải Công việc Thực nghiệm (OSTEP Hình 22.6–22.8)

| Tải công việc (Workload) | Đặc điểm dòng truy cập | Hành vi của OPT, LRU, FIFO, Random |
| :--- | :--- | :--- |
| **1. Không cục bộ (No-Locality)** | Truy cập ngẫu nhiên đều vào 100 trang duy nhất (10.000 lượt). | **LRU $\approx$ FIFO $\approx$ Random**: tỷ lệ trúng tăng tuyến tính đúng bằng tỷ lệ kích thước cache / 100. OPT vượt trội vì biết trước. |
| **2. Quy luật 80–20 (Hot/Cold)** | 80% truy cập rơi vào 20% trang "nóng"; 20% vào 80% trang "lạnh". | **LRU thắng áp đảo FIFO và Random** vì giữ chặt nhóm 20 trang nóng ở lại trong RAM (đạt ~80% hit ngay khi cache cỡ 20–30 trang!). |
| **3. Lặp tuần tự (Looping-Sequential)** | Quét lặp lại tuần tự 50 trang `0..49, 0..49...` (phổ biến trong CSDL — Chou & DeWitt, VLDB 1985). | **Thảm họa cho LRU & FIFO**: ngay cả khi cache lớn tới **49 trang**, cả hai đều đạt **0% Hit Rate** vì luôn đuổi đúng trang sắp quay vòng tới! **Random** lại sống sót tốt hơn hẳn (không có góc chết bệnh lý). |

### Xấp xỉ LRU Trong Thực tế: Thuật toán Đồng hồ (Clock / Second-Chance) & Bit Bẩn (`Dirty Bit`)

Tại sao không một hệ điều hành nào cài đặt **LRU hoàn hảo (Perfect LRU)**? Vì hai rào cản hiệu năng chí tử:
1. Ở **mọi lần đọc/ghi RAM**, hệ thống sẽ phải cập nhật danh sách liên kết hoặc ghi dấu thời gian (làm chậm gấp nhiều lần mọi lệnh CPU).
2. Khi đuổi trang trên máy 4 GB (1 triệu trang 4 KB) hay 256 GB (67 triệu trang), quét tìm trang có dấu thời gian nhỏ nhất là bất khả thi!

Giải pháp kinh điển của Fernando Corbató (Multics, 1969) là **Thuật toán Đồng hồ (Clock / Second-Chance Algorithm)** dùng duy nhất **1 bit sử dụng (`Use / Reference bit`, `A`)** trên mỗi trang:
- Mỗi khi trang được đọc hoặc ghi, **phần cứng tự động bật `use = 1`** (không bao giờ tự xóa).
- HĐH sắp xếp các khung trang thành một vòng tròn với một **kim đồng hồ (clock hand)** trỏ tới vị trí quét hiện tại.
- Khi cần đuổi trang, HĐH kiểm tra trang $P$ tại kim đồng hồ:
  - Nếu `use == 1`: Trang vừa được dùng gần đây $\implies$ cho nó **"cơ hội thứ hai"** bằng cách **xóa `use = 0`** và dịch kim sang trang kế tiếp ($P + 1$).
  - Nếu `use == 0`: Trang đã không hề bị chạm tới kể từ lượt quét trước $\implies$ **chọn làm nạn nhân đuổi ngay lập tức** và dịch kim sang trang tiếp theo!

Kết quả thực nghiệm trên tải 80–20 (Hình 22.9 OSTEP) chứng minh Clock bám cực sát LRU hoàn hảo với chi phí gần như bằng 0!

**Cải tiến Xét đến Trang Bẩn (Modified / Dirty Bit `D`)**: Corbató còn đề xuất bổ sung bit `Dirty` (phần cứng bật `D = 1` khi trang bị ghi). Đuổi một **trang sạch (`D = 0`)** hoàn toàn miễn phí (chỉ cần xóa ánh xạ và tái sử dụng khung RAM ngay), còn đuổi một **trang bẩn (`D = 1`)** buộc phải ghi ra đĩa tốn hàng mili-giây. Vì vậy Clock cải tiến (Enhanced Clock) ưu tiên tìm trang `(use = 0, dirty = 0)` để đuổi trước; nếu không có mới chấp nhận đuổi `(use = 0, dirty = 1)`.

### Chính sách VM Bổ trợ & Hiện tượng Thrashing (Giã Đĩa)

Ngoài thay thế trang, hệ thống VM còn quyết định **chính sách nạp trang** — kết hợp **nạp theo nhu cầu (Demand Paging)** với **nạp trước (Prefetching)** (ví dụ nạp mã trang $P$ thì đoán sẽ sớm chạy sang trang $P + 1$ nên nạp trước luôn) — và **gom cụm ghi (Write Clustering)** khi đẩy trang ra đĩa.

Cuối cùng, điều gì xảy ra nếu tổng **tập trang làm việc (working set)** của tất cả tiến trình đang chạy lớn hơn tổng dung lượng RAM vật lý? Không thuật toán thay thế trang nào có thể làm phép màu được nữa: hệ thống rơi vào trạng thái **Thrashing (Giã đĩa)** (Peter Denning, 1970) — mọi tiến trình liên tục dính Page Fault, đuổi trang của nhau ra rồi lại nạp vào liên hồi, khiến ổ đĩa quay 100% còn CPU gần như đóng băng! Hai hướng xử lý kinh điển:
1. **Kiểm soát Thu nạp (Admission Control)**: Tạm đình chỉ (suspend) bớt một số tiến trình để tổng working set của nhóm còn lại nằm gọn trong RAM và tiến triển bình thường (*"làm ít việc cho xong còn hơn ôm tất cả rồi cùng đứng im"*).
2. **OOM Killer (Out-Of-Memory Killer)** của Linux: Biện pháp quyết liệt chọn một tiến trình tiêu thụ nhiều RAM nhất (dựa trên điểm `oom_score`) và **giết thẳng tay** để giải phóng ngay hàng gigabyte bộ nhớ cứu hệ thống — dù nếu cấu hình không khéo nó từng nổi tiếng vì giết nhầm cả trình hiển thị X server hay cơ sở dữ liệu chính!

:::concept Nghịch lý Belady, Tính chất Ngăn xếp (Stack Property) & Kháng Quét (Scan Resistance)
Phát hiện gây sốc năm 1969 của Belady, Nelson và Shedler (*Belady's Anomaly*) chứng minh trực giác "tăng RAM chắc chắn giảm page fault" là **sai** đối với FIFO! Hãy kiểm chứng trực tiếp trên chuỗi 12 truy cập kinh điển: **`1, 2, 3, 4, 1, 2, 5, 1, 2, 3, 4, 5`**:

| Truy cập | `1` | `2` | `3` | `4` | `1` | `2` | `5` | `1` | `2` | `3` | `4` | `5` | Tổng Miss |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :---: |
| **FIFO (3 khung)** | M `[1]` | M `[1,2]` | M `[1,2,3]` | M `[2,3,4]` | M `[3,4,1]` | M `[4,1,2]` | M `[1,2,5]` | **H** | **H** | M `[2,5,3]` | M `[5,3,4]` | **H** | **9 Miss** |
| **FIFO (4 khung)** | M `[1]` | M `[1,2]` | M `[1,2,3]` | M `[1,2,3,4]` | **H** | **H** | M `[2,3,4,5]` | M `[3,4,5,1]` | M `[4,5,1,2]` | M `[5,1,2,3]` | M `[1,2,3,4]` | M `[2,3,4,5]` | **10 Miss (!)** |

Tăng dung lượng bộ nhớ lên 33% nhưng số lỗi trang lại **tăng từ 9 lên 10**! Mattson et al. (1970) đã giải thích bản chất toán học của hiện tượng này bằng **Tính chất Ngăn xếp (Stack Property)**: một thuật toán thỏa mãn Stack Property nếu tại mọi thời điểm $t$, tập trang nằm trong cache cỡ $N$ luôn là **tập con** của tập trang nằm trong cache cỡ $N + 1$ ($C_N(t) \subseteq C_{N+1}(t)$). **Optimal** và **LRU** thỏa mãn Stack Property nên không bao giờ dính Belady's Anomaly; còn **FIFO** và **Random** vi phạm (ở bước truy cập `5` thứ nhất, `1, 2` có mặt trong cache 3 nhưng bị đẩy lệch pha trong cache 4!).

Tuy nhiên, LRU lại có điểm yếu chí tử trước **tải quét một lần / lặp tuần tự**: chỉ cần một tác vụ sao lưu (`tar`/`backup`) hay quét toàn bảng CSDL đọc lướt qua 10 GB dữ liệu không bao giờ dùng lại, LRU thuần túy sẽ **quét sạch toàn bộ tập trang nóng** của ứng dụng chính khỏi RAM! Vì thế các hệ thống thực tế (như **ARC** của Megiddo & Modha tại FAST 2003, **2Q**, hay **Linux 2-list/MGLRU**) đều tích hợp cơ chế **Kháng Quét (Scan Resistance)**: trang mới nạp lần đầu vào danh sách *Inactive* không được đẩy ngay vào vùng *Active* nóng, mà phải chứng minh mình được truy cập lại lần thứ hai (kết hợp cả *recency* lẫn *frequency*) mới được thăng hạng bảo vệ!
:::

:::modern2026 Từ Paging 2 Cấp & Clock Cổ điển đến x86-64 5-Level Paging, Linux Memory Folios, MGLRU & CXL Tiering (2026) | status=evolved
Trải qua hơn sáu thập kỷ từ chiếc máy Atlas, bộ khung phân trang của OSTEP vẫn là trái tim của Linux 6.x năm 2026, nhưng từng thành phần cốt lõi đều đã tiến hóa mạnh mẽ để thích ứng với máy chủ hàng terabyte RAM và kỷ nguyên AI:

1. **x86-64 4-Level và 5-Level Paging (`LA57`)**:
   - Không gian địa chỉ 64-bit chuẩn trên x86-64 hiện nay sử dụng **48-bit địa chỉ ảo** (256 TB) với **bảng trang 4 cấp** (`PML4` $\to$ `PDPT` $\to$ `PD` $\to$ `PT`): trang cơ sở 4 KB (`12 bit` Offset), mỗi PTE dài **8 byte** nên 1 trang chứa đúng $\frac{4096}{8} = 512$ mục (`9 bit` cho mỗi cấp $\implies 9 \times 4 + 12 = 48\text{ bit}$!).
   - Với các siêu máy chủ AI và cơ sở dữ liệu trong bộ nhớ (in-memory DB) vượt ngưỡng 64 TB RAM vật lý, Intel Xeon và AMD EPYC hỗ trợ **5-Level Paging (`LA57`)**: thêm cấp thứ 5 (`PML5`, 9 bit nữa $\implies 9 \times 5 + 12 = 57\text{ bit}$ VA = **128 Petabyte** không gian ảo và 4 PB RAM vật lý!). Khi cần dịch nhanh với ít tầng hơn, phần cứng cho phép kết thúc sớm ở cấp `PD` (trang **2 MB**) hoặc cấp `PDPT` (trang **1 GB**).

2. **Transparent Huge Pages (THP) & Cuộc cách mạng Linux Memory Folios (`struct folio`)**:
   - Trước đây, Linux phải đánh đổi gay gắt giữa trang 4 KB (tốn TLB, quản lý hàng chục triệu `struct page` trên danh sách LRU gây nghẽn khóa) và **Transparent Huge Pages (THP 2 MB)** (giảm 512 lần áp lực TLB nhưng dễ gây phình RAM nội bộ và khựng độ trễ do nén bộ nhớ — memory compaction).
   - Từ Linux 5.16 đến 6.12+ (2026), cuộc tái cấu trúc lịch sử **`struct folio`** do Matthew Wilcox dẫn dắt đã thay thế tư duy "mọi thứ đều là trang 4 KB rời rạc" bằng trừu tượng **Folio** — một nhóm các trang vật lý liên tiếp cỡ $2^k \times 4\text{ KB}$ được quản trị như **một đối tượng nguyên tử duy nhất** (một khóa, một bộ đếm tham chiếu, một nút trên danh sách LRU). Nhờ `folio`, Linux hỗ trợ mượt mà **multi-size THP (`mTHP`: 16 KB, 32 KB, 64 KB, 128 KB, 256 KB, 512 KB, 2 MB)** — đạt cân bằng hoàn hảo giữa giảm phân mảnh trong, tăng độ phủ TLB (đặc biệt khi kết hợp cờ `CONT-PTE` 64 KB trên CPU ARM64), và giảm tới 30–50% chi phí quản trị bộ nhớ nhân!

3. **MGLRU (Multi-Generational LRU — Hợp nhất từ Linux 6.1+ và Mặc định rộng rãi 2026)**:
   - Cơ chế Active/Inactive 2 danh sách kiểu Clock truyền thống của Linux bộc lộ nhiều điểm yếu khi RAM lên hàng trăm GB: tốn rất nhiều CPU để quét ngược bảng trang (*rmap walk*), độ phân giải tuổi trang quá thô (chỉ 2 bậc nóng/lạnh), và dễ chọn nhầm trang nóng làm nạn nhân gây giật lag trên Android/ChromeOS.
   - **MGLRU** (do Yu Zhao tại Google phát triển) tổ chức các trang thành **nhiều thế hệ (thường 4 thế hệ từ trẻ nhất đến già nhất)**, tách biệt rõ tệp (file-backed) và ẩn danh (anonymous). Thay vì quét từng trang vật lý ngược về bảng trang tốn kém, MGLRU duyệt trực tiếp bảng trang theo tiến trình (tận dụng tính cục bộ của `PMD`/`PTE` và bộ lọc Bloom bỏ qua nhánh không đổi), tự động cân chỉnh ngưỡng giữa trang ẩn danh và trang đệm tệp bằng bộ điều khiển phản hồi PID. Trên thực tế triển khai toàn cầu tại Google/Android, MGLRU giảm tới **~40% thời gian CPU của `kswapd`**, giảm **85% số lần OOM kill ngoài ý muốn** và giảm mạnh độ trễ khởi động ứng dụng!

4. **ZRAM, `zswap` và Phân tầng Bộ nhớ CXL (CXL Memory Tiering)**:
   - Như OSTEP nhận định ở cuối Chương 22, sự thu hẹp khoảng cách độ trễ giữa RAM và các tầng lưu trữ mới đang làm **hồi sinh khoa học thuật toán thay thế trang**:
     - Trên smartphone (Android), Chromebook và laptop, **ZRAM** (thiết bị khối nén ngay trong RAM) và **`zswap`** (bộ đệm nén trước khi đẩy xuống SSD) dùng thuật toán nén siêu tốc `lz4`/`zstd` nén trang lạnh xuống ~35–40% kích thước gốc ngay trong DRAM với độ trễ chỉ vài micro-giây (nhanh hơn đĩa cứng hàng nghìn lần!).
     - Trong trung tâm dữ liệu năm 2026, giao thức **CXL (Compute Express Link)** trên nền PCIe tạo nên hệ sinh thái **Memory Tiering (Phân tầng Bộ nhớ)**: **Tier 0** là DRAM DDR5 gắn trực tiếp (~90 ns), **Tier 1** là bộ nhớ mở rộng/chia sẻ qua CXL (~250–350 ns, dung lượng lớn hơn và giá rẻ hơn), và **Tier 2** là NVMe SSD. Nhân Linux hiện đại không còn chỉ "swap ra đĩa" mà liên tục thực hiện **hạ tầng (demotion)** trang nguội từ DDR5 xuống CXL DRAM và **thăng tầng (promotion)** trang nóng ngược lại DDR5 thông qua theo dõi truy cập phần cứng (NUMA balancing, DAMON, Intel PEBS) kết hợp MGLRU — tối đa hóa hiệu năng trên mỗi USD chi phí bộ nhớ!
:::

---

## Tóm tắt Trọng tâm Chương 4

1. **Phân trang (Paging)**: Chia không gian ảo thành **trang cố định (`VPN`)** và RAM vật lý thành **khung trang (`PFN`)**, xóa sổ hoàn toàn phân mảnh ngoài và cho phép đặt trang tùy ý. Mỗi PTE lưu `PFN` cùng các cờ cốt lõi (`Present`, `R/W`, `U/S`, `Accessed`, `Dirty`).
2. **Bộ đệm TLB**: Bộ nhớ đệm phần cứng liên kết toàn phần trong MMU giúp 99%+ phép dịch địa chỉ diễn ra không cần chạm bảng trang nhờ tính cục bộ không gian và thời gian. Phân biệt **Hardware-managed TLB** (x86) vs **Software-managed TLB** (MIPS), vai trò của **ASID/PCID** tránh xả TLB khi Context Switch, và **Định luật Culler** về độ phủ TLB.
3. **Bảng trang Đa cấp & Bảng trang Đảo**: Biến mảng tuyến tính thành cây (Page Directory + Page Table nhiều cấp, mỗi mảnh vừa đúng 1 trang vật lý) giúp không gian thưa chỉ tốn bộ nhớ bảng trang tỷ lệ với vùng đang dùng, đánh đổi bằng $k$ lần đọc RAM mỗi khi TLB Miss.
4. **Swapping, Chính sách Thay thế & Kỷ nguyên 2026**: Khi `Present = 0`, phần cứng bắn **Page Fault** để phần mềm HĐH đọc trang từ Swap Space (chồng lấp I/O và gom cụm ghi qua Swap Daemon với ngưỡng LW/HW). Từ công thức **AMAT** khốc liệt, **Optimal (Belady)** làm mốc trần, **FIFO** vướng **Nghịch lý Belady**, **LRU** mạnh trên tải 80–20 nhưng yếu trước quét tuần tự, và **Clock (Second-Chance)** + **Dirty bit** xấp xỉ LRU siêu nhẹ. Ở năm 2026, **5-level paging (`LA57`), Linux Memory Folios (`mTHP`), MGLRU, ZRAM và CXL Memory Tiering** đang tiếp nối trực tiếp di sản ấy ở quy mô petabyte.
