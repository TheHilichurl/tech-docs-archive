# Chương 5: Đồng bộ Đa lõi MESI, Nhất quán Bộ nhớ RVWMO & TLB Phần cứng

Một bộ xử lý đơn lõi với L1 Cache Write-Back hoạt động hoàn hảo vì chỉ có duy nhất một thực thể đọc và ghi lên bộ nhớ. Nhưng ngay khi đặt 2, 8 hay 64 lõi CPU RISC-V lên cùng một đế silicon — mỗi lõi đều giữ riêng một L1/L2 Cache chứa bản sao của cùng một vùng RAM — thảm họa lập tức xảy ra nếu thiếu điều phối: Lõi 0 sửa biến `lock = 0` trong L1 của mình (với chính sách Write-Back chưa hề đẩy xuống RAM), còn Lõi 1 vẫn nhìn thấy bản sao `lock = 1` nằm lì trong L1 của Lõi 1 và quay vòng vĩnh viễn! Chương này giải phẫu hai trụ cột phần cứng điều phối bộ nhớ của máy đa lõi hiện đại: **Giao thức Nhất quán Cache MESI** (và cái bẫy hiệu năng thảm khốc **False Sharing**), **Mô hình Nhất quán Bộ nhớ yếu RVWMO (`fence`)**, và **Bộ đệm TLB phần cứng cùng Bộ dò Bảng trang Sv39/Sv48** bắc cầu thẳng sang nhân hệ điều hành **`xv6-os`**.

---

## 1. Giao thức Nhất quán Cache MESI & Bẫy False Sharing 64 Byte

### Lớp 1 — Bài toán & Trực giác thực tế

Trong một tòa soạn báo có 4 biên tập viên (4 lõi CPU) cùng làm việc trên bản sao cá nhân (L1 Cache riêng) của cùng một bản thảo từ kho lưu trữ trung tâm (L3/DRAM). Nếu Biên tập viên 0 gạch sửa dòng số 5 trên bản photo riêng của mình mà không hét lên báo cho 3 người kia biết, 3 người kia sẽ tiếp tục đọc và in bản cũ bị sai! **Giao thức Nhất quán Bộ nhớ đệm (Cache Coherence — tiêu biểu là MESI)** chính là hệ thống loa nội bộ (*Snooping Bus* hoặc *Directory*) bảo đảm hai bất biến sống còn: *(1) Mọi thao tác ghi vào cùng một địa chỉ đều được toàn bộ các lõi nhìn thấy theo đúng một thứ tự tuần tự (Write Serialization)*, và *(2) Không một lõi nào được đọc lại dữ liệu cũ sau khi một lõi khác đã ghi xong (Single-Writer, Multiple-Reader).*

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

#### Máy Trạng thái 4 Chế độ `M - E - S - I`

Ở mức phần cứng, mỗi dòng Cache 64 byte trong L1/L2 riêng tư của từng lõi được gắn thêm 2 bit trạng thái biểu diễn một trong 4 trạng thái của **giao thức MESI** (*Illinois Protocol*):

| Trạng thái | Tên đầy đủ | Hợp lệ? | Sạch / Bẩn? | Có mặt ở Lõi khác? | Quyền thao tác tại chỗ (không cần hỏi Bus) |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **`M`** | **Modified** | Có | **Dirty** (khác RAM) | **Không** (chỉ mình lõi này giữ) | Tự do **Đọc & Ghi** ngay trong L1; có trách nhiệm trả lời nếu lõi khác đòi đọc |
| **`E`** | **Exclusive** | Có | **Clean** (khớp RAM) | **Không** (chỉ mình lõi này giữ) | Tự do **Đọc**; nếu **Ghi** thì âm thầm chuyển sang **`M`** với **0 giao dịch bus!** |
| **`S`** | **Shared** | Có | **Clean** (khớp RAM) | **Có thể có** (nhiều lõi giữ chung) | Chỉ được **Đọc** tại chỗ; muốn **Ghi** BẮT BUỘC phát tín hiệu vô hiệu hóa các lõi khác! |
| **`I`** | **Invalid** | **Không** | Không dùng | Không xác định | Coi như **Cache Miss**: mọi thao tác Đọc/Ghi đều phải phát giao dịch ra Bus |

Sức mạnh của trạng thái **`E` (Exclusive)** so với giao thức 3 trạng thái MSI cổ điển thể hiện rõ nhất ở các tiến trình đơn luồng: khi một lõi đọc một biến riêng (chưa ai khác nắm giữ), dòng Cache vào trạng thái `E`. Khi lõi đó ghi vào biến đó ngay sau đó, nó lật thẳng `E -> M` nội bộ mà **không tốn một giao dịch bus vô hiệu hóa nào**!

#### Các Giao dịch trên Bus Liên kết (`Snooping Bus Transactions`)

Mỗi bộ điều khiển Cache (*Cache Controller*) vừa phục vụ yêu cầu Đọc/Ghi từ lõi CPU của mình (`PrRd`, `PrWr`), vừa liên tục nghe lén (*snoop*) các thông điệp từ các lõi khác trên Bus chung (hoặc mạng NoC):
- **`BusRd` (Read Request):** Lõi muốn đọc một dòng Cache hiện đang ở trạng thái `I`. Nếu có lõi khác đang giữ dòng đó ở trạng thái `M`, lõi kia lập tức cản giao dịch RAM, đẩy dữ liệu mới nhất lên bus (**`Flush`**) cho cả lõi xin lẫn RAM (hoặc chuyển thẳng Cache-to-Cache), rồi hạ trạng thái mình từ `M -> S`. Nếu không ai giữ bản nào (`S` hoặc `E`), RAM cấp dữ liệu và dòng vào trạng thái **`E`**; nếu có lõi đang ở `E` hoặc `S`, cả hai cùng đứng ở **`S`**.
- **`BusRdX` (Read Exclusive / Read-For-Ownership — RFO):** Lõi muốn **ghi** vào một dòng đang ở `I` (Write Miss). Tín hiệu `BusRdX` vừa xin lấy dữ liệu 64B mới nhất, vừa ép **mọi lõi khác đang giữ dòng đó (`E`, `S`, hoặc `M`) phải lập tức hạ trạng thái xuống `I` (Invalid)**! Nếu có lõi đang giữ `M`, lõi đó phải `Flush` dữ liệu mới nhất ra trước khi tự chuyển sang `I`. Sau đó lõi xin chuyển thẳng vào **`M`**.
- **`BusUpgr` (Upgrade / Invalidate):** Lõi muốn **ghi** vào một dòng hiện đang giữ ở **`S`** (Write Hit trên bản sao chung!). Lõi đã có sẵn 64B dữ liệu rồi nên không cần kéo lại từ RAM — chỉ cần phát xung `BusUpgr` vô hiệu hóa các lõi đang giữ `S` xuống `I`, rồi tự nâng lên **`M`**.

```text
Luồng Chuyển Trạng thái MESI Kinh điển giữa 2 Lõi (Lõi 0 & Lõi 1 chung dòng 0x1000):

Bước  Sự kiện từ CPU             Bus Transaction         Lõi 0 (0x1000)   Lõi 1 (0x1000)
────  ─────────────────────────  ──────────────────────  ──────────────   ──────────────
 1    Khởi đầu (Cache trống)     —                       I (Invalid)      I (Invalid)
 2    Lõi 0 đọc x (0x1000)       BusRd (không ai có)     E (Exclusive)    I (Invalid)
 3    Lõi 1 đọc x (0x1000)       BusRd (Lõi 0 snoop!)    S (Shared)       S (Shared)
 4    Lõi 0 ghi x = 42           BusUpgr (vô hiệu hóa!)  M (Modified)     I (Invalid!)
 5    Lõi 1 đọc lại x            BusRd (Lõi 0 Flush!)    S (Shared)       S (Shared, nhận 42)
 6    Lõi 1 ghi y (0x1008!)      BusUpgr / BusRdX        I (Invalid!)     M (Modified!)
```

:::concept Giải phẫu Kỹ thuật: Thảm họa False Sharing (Chia sẻ Giả) trên Dòng 64 Byte
Hãy nhìn thật kỹ **Bước 5 & 6** trong sơ đồ trên: Lõi 0 chỉ chạm vào biến `x` ở địa chỉ **`0x1000` (byte 0..7)**, còn Lõi 1 chỉ chạm vào biến hoàn toàn độc lập `y` ở **`0x1008` (byte 8..15)**. Trong code C/C++, hai luồng không hề dùng chung biến nào — không có Race Condition!

Thế nhưng **giao thức MESI quản lý nhất quán ở đơn vị 64 byte (`0x1000 .. 0x103F`)**, không biết từng biến 8 byte riêng lẻ! Kết quả là:
1. Lõi 0 ghi `x` $\implies$ phát `BusUpgr/BusRdX` đá dòng `0x1000` của Lõi 1 xuống `Invalid`, Lõi 0 lên `Modified`.
2. Ngay nano-giây kế tiếp, Lõi 1 ghi `y` (`0x1008`) $\implies$ bị **Cache Miss** vì dòng của Lõi 1 vừa bị đá thành `Invalid`! Lõi 1 phải phát `BusRdX`, ép Lõi 0 xả (`Flush`) dòng `0x1000` qua bus liên kết liên lõi (tốn **40–100 ns**, tương đương hàng trăm chu kỳ!) rồi vô hiệu hóa ngược lại Lõi 0!
3. Hai lõi đánh bóng bàn dòng Cache 64B qua lại hàng triệu lần mỗi giây (**Cache-line Ping-pong**), làm hai luồng chạy song song trên 2 lõi **chậm hơn 5x–15x so với chạy tuần tự trên 1 lõi duy nhất!**

Cách sửa triệt để trong C11/C++11+ và Rust là căn chỉnh mỗi bộ đếm riêng của từng lõi ra một dòng Cache 64B độc lập bằng **`alignas(64)`** (đẩy `y` sang `0x1040`, thuộc một Cache Line hoàn toàn khác!) hoặc tích lũy vào biến cục bộ thanh ghi rồi mới cộng 1 lần khi kết thúc vòng lặp.
:::

```cpp
// file: false_sharing_bench.cpp -> g++ -O2 -std=c++17 -pthread false_sharing_bench.cpp -o fs_bench && ./fs_bench
#include <iostream>
#include <thread>
#include <chrono>
#include <cstdint>

struct UnpaddedPair {
    volatile uint64_t core0_cnt; // Offset +0  (cùng Cache Line 64B!)
    volatile uint64_t core1_cnt; // Offset +8  (cùng Cache Line 64B!)
};

struct PaddedPair {
    alignas(64) volatile uint64_t core0_cnt; // Dòng Cache 0: [0x00 .. 0x3F]
    alignas(64) volatile uint64_t core1_cnt; // Dòng Cache 1: [0x40 .. 0x7F]
};

template <typename Pair>
double run_test(const char *label) {
    Pair p{0, 0};
    constexpr uint64_t ITERS = 100'000'000ULL;
    auto t0 = std::chrono::steady_clock::now();
    std::thread th0([&] { for (uint64_t i = 0; i < ITERS; ++i) p.core0_cnt = p.core0_cnt + 1; });
    std::thread th1([&] { for (uint64_t i = 0; i < ITERS; ++i) p.core1_cnt = p.core1_cnt + 1; });
    th0.join();
    th1.join();
    auto t1 = std::chrono::steady_clock::now();
    double ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
    std::cout << label << ": " << ms << " ms (sizeof=" << sizeof(Pair) << " B)\n";
    return ms;
}

int main() {
    run_test<UnpaddedPair>("False Sharing (same 64B line)");
    run_test<PaddedPair>("Padded alignas(64) (no conflict)");
    return 0;
}
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Snooping Bus chung hoạt động tốt với 2–8 lõi, nhưng khi chip máy chủ năm 2026 lên tới **64, 128 hoặc 192 lõi**, việc phát sóng (*broadcast*) mọi lệnh `BusRdX` đi khắp 192 lõi sẽ làm nghẽn mạch mạng nội bộ. Do đó các hệ thống đa lõi lớn chuyển sang giao thức **Directory-Based Coherence** (như chuẩn AMBA CHI hoặc các trạng thái mở rộng **MOESI / MESIF** có thêm trạng thái **`O` (Owned)** cho phép một lõi giữ bản sao bẩn chia sẻ dữ liệu thẳng sang lõi khác mà không phải ghi xuống DRAM ngay). Dù hạ tầng truyền tin đổi từ Bus sang Mesh NoC có Directory, **bốn trạng thái nền tảng `M/E/S/I` và bẫy False Sharing 64B vẫn giữ nguyên bản chất** (và là nguyên nhân hàng đầu khiến hiệu năng hệ thống đa luồng tụt dốc nếu không theo dõi PMU event `HITM`).

---

## 2. Mô hình Nhất quán Bộ nhớ: TSO vs RVWMO & Lệnh `fence`

### Lớp 1 — Bài toán & Trực giác thực tế

Cache Coherence (MESI) chỉ trả lời câu hỏi về **một địa chỉ duy nhất**: mọi lõi đồng ý về thứ tự giá trị trên biến `x`. Nhưng khi chương trình viết mẫu truyền tin kinh điển giữa hai luồng dùng **hai địa chỉ khác nhau** (`data` và `flag`), MESI không đủ bảo vệ bạn!

```text
Lõi 0 (Producer):                 Lõi 1 (Consumer):
  data = 42;     // Ghi A           while (flag == 0) {}  // Đọc B
  flag = 1;      // Ghi B           print(data);          // Đọc A
```

Trực giác con người tin rằng nếu Lõi 1 thấy `flag == 1`, chắc chắn `data` phải bằng `42`. Nhưng trên phần cứng RISC-V hiện đại, Lõi 1 hoàn toàn có thể in ra **`data == 0`**! Tại sao một lõi phần cứng đúng chuẩn lại có thể làm ra chuyện ngược đời như vậy?

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Lý do nằm ở các hàng đợi đệm hiệu năng bên trong từng lõi (đặc biệt là **Store Buffer** và bộ nhớ thực thi loạn thứ tự **Out-of-Order Load/Store Queue**):

1. **Store Buffer & Invalidate Queue:** Khi Lõi 0 chạy lệnh `sd data = 42`, giả sử dòng Cache chứa `data` chưa thuộc quyền `M`, Lõi 0 không đứng chờ `BusRdX` xong rồi mới chạy tiếp! Nó nhét `data = 42` vào **Store Buffer** cục bộ và chạy ngay sang lệnh `flag = 1` (tình cờ dòng `flag` đã ở trạng thái `M` sẵn nên `flag = 1` lộ ra L1 Cache và Bus **trước** khi `data = 42` kịp rời khỏi Store Buffer!).
2. **TSO (Total Store Order — x86-64):** Kiến trúc x86-64 chọn mô hình bộ nhớ rất chặt: phần cứng đảm bảo thứ tự **Load-Load**, **Load-Store**, và **Store-Store** luôn giữ nguyên với bên ngoài. Trên x86-64 chỉ có duy nhất một dạng đảo thứ tự hợp lệ là **Store-Load** (một lệnh đọc sau được phép vượt mặt lệnh ghi đang nằm trong Store Buffer của chính lõi đó, ví dụ trong thuật toán khóa Dekker!). Nhờ vậy ví dụ `data`/`flag` ở trên tình cờ *không lỗi* trên x86-64.
3. **RVWMO (RISC-V Weak Memory Ordering — Mô hình Bộ nhớ Yếu):** Cũng giống ARM64, RISC-V chọn mô hình bộ nhớ yếu nhằm giải phóng phần cứng khỏi chi phí duy trì trật tự gắt trên Store Buffer và mạng NoC đa lõi. Trong **RVWMO**, hai lệnh đọc/ghi tới các địa chỉ khác nhau **có thể bị phần cứng sắp xếp lại theo cả 4 cặp: `Load-Load`, `Load-Store`, `Store-Store`, và `Store-Load`**!

Để khóa chặt thứ tự quan sát giữa các lõi khi cần đồng bộ, tập lệnh RISC-V cung cấp lệnh rào chắn bộ nhớ **`fence pred, succ`** (mặc định đầy đủ là `fence iorw, iorw`):
- Đặt **`fence w, w`** (hoặc `fence rw, w` — ngữ nghĩa *Release*) giữa `data = 42;` và `flag = 1;` ép phần cứng xả toàn bộ thao tác ghi `data` ra hệ thống nhất quán *trước khi* `flag = 1` được phép hiển thị cho lõi khác.
- Đặt **`fence r, r`** (hoặc `fence r, rw` — ngữ nghĩa *Acquire*) sau vòng lặp `while (flag == 0)` và trước `print(data)` bảo đảm Lõi 1 không bao giờ đọc suy đoán trước biến `data` trước khi nhìn thấy `flag == 1`.

```riscv
# Ví dụ Spinlock Chuẩn trên RISC-V (giống hệt cơ chế trong nhân xv6-os Ch.06!)
# a0 chứa địa chỉ của biến khóa lock (0 = rảnh, 1 = bận)
acquire:
    li   t0, 1
.retry:
    lw   t1, 0(a0)              # Đọc thử trước (Test-and-Test-and-Set) giảm bão BusRdX!
    bnez t1, .retry             # Đang bận -> chỉ đọc lặp trên bản sao Shared (0 giao dịch bus!)
    amoswap.w.aq t1, t0, (a0)   # Hoán đổi nguyên tử kèm bit .aq (Acquire barrier!)
    bnez t1, .retry             # Nếu vẫn nhận về 1 (lõi khác nhanh tay hơn) -> thử lại
    ret                         # Vào vùng găng an toàn; mọi load/store sau đều sau .aq!

release:
    amoswap.w.rl zero, zero, (a0) # Ghi 0 trả khóa kèm bit .rl (Release barrier!)
    ret                         # Mọi ghi dữ liệu vùng găng chắc chắn xong trước khi nhả khóa!
```

Chú ý hai chi tiết tuyệt đẹp trong đoạn mã trên (cầu nối trực tiếp tới **`xv6-os` Ch.06**):
- Tập mở rộng nguyên tử **A (`RV64A`)** gắn trực tiếp hậu tố **`.aq` (Acquire)** và **`.rl` (Release)** vào các lệnh `amoswap` / `lr.w` / `sc.w`, tránh tốn thêm lệnh `fence` rời rạc mà vẫn thực thi chính xác khóa đồng bộ theo chuẩn RVWMO.
- Thủ thuật **Test-and-Test-and-Set (`lw` kiểm tra trước `amoswap`)** ngăn chặn cơn bão `BusRdX` từ hàng chục lõi đang chờ khóa cùng phát lệnh ghi nguyên tử liên hồi lên bus.

### Lớp 3 — Đánh giá 2026 & Trade-offs

Việc RISC-V và ARM64 chọn mô hình yếu (**RVWMO**) thay vì **TSO** của x86-64 từng gây tranh cãi vì lập trình viên chuyển từ x86 sang dễ gặp lỗi thiếu `fence` khi viết cấu trúc *lock-free* bằng tay. Tuy nhiên tới năm 2026, chuẩn bộ nhớ hình thức trong **C11/C++11 (`std::atomic` với `memory_order_acquire`/`release`)** và **Rust (`std::sync::atomic::Ordering`)** đã trừu tượng hóa hoàn toàn vấn đề này: trình biên dịch tự động phát sinh `amoswap.w.aq`/`fence` chính xác trên RISC-V mà không tốn lệnh thừa trên x86-64 — mang lại lợi thế tiết kiệm điện và mở rộng đa lõi vượt trội cho mô hình bộ nhớ yếu.

---

## 3. Bộ đệm TLB Phần cứng, ASID & Bộ dò Bảng trang Sv39/Sv48

### Lớp 1 — Bài toán & Trực giác thực tế

Từ đầu sách đến giờ ta nhắc nhiều tới **Địa chỉ Ảo (Virtual Address — `VA`)** được dịch sang **Địa chỉ Vật lý (`PA`)** thông qua bảng trang nhiều tầng (*Page Table*) nằm trong RAM do hệ điều hành quản lý. Nhưng thử tính nhanh một phép toán đáng sợ: trong kiến trúc **RISC-V Sv39**, bảng trang có **3 cấp** nằm trên thanh RAM DRAM. Nếu cứ mỗi lần chạy một lệnh (tầng `IF` nạp lệnh, tầng `MEM` chạy `ld/sd`), CPU phải chui xuống RAM đọc 3 lần bảng trang mới biết được địa chỉ vật lý, thì **1 lần đọc biến `int` sẽ biến thành 4 lần đọc RAM ($\approx 320\text{ ns}$ — chậm hơn gấp 300 lần!)**. Để bảo vệ ảo hóa bộ nhớ mà vẫn giữ tốc độ truy xuất ngang L1 Cache, phần cứng trang bị **TLB (Translation Lookaside Buffer)** và **Hardware Page-Table Walker (PTW)**.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

#### Cấu trúc Cắt bit Sv39 & Sv48 trên RISC-V

Hệ điều hành **`xv6-os`** và phần lớn hệ thống Linux RISC-V dùng chuẩn phân trang **Sv39** (không gian địa chỉ ảo 39 bit có dấu, tức 512 GiB mỗi nửa User/Kernel, sử dụng 3 cấp bảng trang: L2 $\to$ L1 $\to$ L0, mỗi bảng chiếm đúng 1 trang 4 KiB gồm 512 mục PTE 8-byte); các máy chủ lớn hơn dùng **Sv48** (4 cấp, 256 TiB).

```text
Giải phẫu Địa chỉ Ảo Sv39 (39 bit có nghĩa, bit [63:39] phải bằng bit 38 — Canonical!):
  38        30 29        21 20        12 11               0
 +------------+------------+------------+------------------+
 |  VPN[2]    |  VPN[1]    |  VPN[0]    | Page Offset (12b)|
 |  (9 bit)   |  (9 bit)   |  (9 bit)   |   (4 KiB Page)   |
 +------------+------------+------------+------------------+
       │            │            │
       ▼            ▼            ▼
 [satp.PPN] ─► [PTE L2] ───► [PTE L1] ───► [PTE L0] ───► PPN (44 bit) + Offset = PA (56 bit)
```

Mỗi mục bảng trang **PTE (Page Table Entry — 64 bit)** chứa `PPN` 44-bit ở bit `[53:10]` cùng 10 bit cờ quyền ở bit `[9:0]`: **`V`** (Valid), **`R`** (Read), **`W`** (Write), **`X`** (Execute), **`U`** (User accessible), **`G`** (Global), **`A`** (Accessed), **`D`** (Dirty). Nếu bit `R/W/X` đều bằng `0`, PTE đó là con trỏ trỏ xuống cấp bảng trang thấp hơn; ngay khi gặp một PTE có ít nhất một bit `R` hoặc `X` bằng `1`, đó là **PTE Lá (Leaf PTE)** — kể cả ở cấp L2 (**Gigapage 1 GiB**) hoặc L1 (**Megapage 2 MiB**)!

#### Bộ đệm TLB, Định danh ASID & Bộ dò Bảng trang Phần cứng (Hardware PTW)

1. **TLB (Translation Lookaside Buffer):** Là một bộ nhớ đệm phần cứng nhỏ (thường 32–128 mục cho L1 iTLB/dTLB, tổ chức Fully-Associative hoặc 4/8-way; cộng với L2 STLB 1024–2048 mục dùng chung) lưu trực tiếp cặp `(VPN -> PPN + Cờ R/W/X/U)`. Khi lệnh `ld` tra TLB trúng (**TLB Hit**), quá trình dịch địa chỉ hoàn tất trong **0–1 chu kỳ** song song với đánh chỉ mục L1 VIPT!
2. **ASID (Address Space Identifier — Thanh ghi `satp[59:44]`):** Trước đây, mỗi khi hệ điều hành chuyển ngữ cảnh (*Context Switch*) từ Tiến trình A sang Tiến trình B, thanh ghi `satp` đổi sang bảng trang mới khiến phần cứng phải **xóa sạch toàn bộ TLB (`sfence.vma`)** — làm Tiến trình B dính hàng loạt TLB Miss lạnh lúc mới tỉnh dậy! Bằng cách gắn thêm mã định danh **ASID** (tối đa 16 bit trên RV64) vào mỗi mục trong TLB, bảng dịch của Tiến trình A (`ASID=1`) và Tiến trình B (`ASID=2`) cùng nằm yên chung sống hòa bình trong TLB mà không cần xả khi chuyển đổi ngữ cảnh! (Gắn thêm cờ `G` — *Global* — cho các trang nhân hệ điều hành dùng chung mọi tiến trình).
3. **Trượt TLB & Bộ dò Bảng trang Phần cứng (Hardware PTW):** Khi **TLB Miss** xảy ra trên RISC-V, phần cứng (trái ngược với một số kiến trúc MIPS cũ đẩy cho phần mềm) tự kích hoạt mạch FSM **Hardware PTW** lấy `satp.PPN << 12` làm địa chỉ gốc, tự động phát 3 lượt đọc bộ nhớ tìm `PTE[VPN[2]] -> PTE[VPN[1]] -> PTE[VPN[0]]` (nếu nằm trong L2/L3 Cache thì mất ~30–60 chu kỳ, nếu phải xuống DRAM thì mất **tới ~300–600 chu kỳ**!), nạp kết quả vào TLB rồi chạy lại lệnh bị treo. Nếu PTE cuối không hợp lệ (`V=0`) hoặc vi phạm quyền (`U`/`R`/`W`/`X`), PTW dừng ngay và ném ngoại lệ **Page Fault (`scause = 12/13/15`)** sang cho nhân **`xv6-os` (`Ch.03/Ch.04`)** xử lý!

#### Tầm phủ TLB (TLB Reach) & Sức mạnh của Huge Pages (`2 MiB` / `1 GiB`)

Giả sử một lõi CPU có L1 dTLB **64 mục** cho trang chuẩn 4 KiB. Tổng vùng bộ nhớ tối đa mà dTLB đó phủ kín không bị Miss (**TLB Reach**) chỉ vỏn vẹn:
$$64 \times 4\text{ KiB} = \mathbf{256\text{ KiB}}!$$
Với một cơ sở dữ liệu hoặc mô hình AI chiếm 64 GiB RAM, 256 KiB giống như hạt cát giữa sa mạc: dTLB trượt liên tục! Nếu hệ điều hành bật **Huge Pages `2 MiB`** (dừng ngay ở bảng trang L1 của Sv39 thay vì chui xuống L0), 64 mục dTLB lập tức phủ tới $64 \times 2\text{ MiB} = \mathbf{128\text{ MiB}}$ (**tăng tầm phủ lên gấp 512 lần!**), và mỗi lần TLB Miss chỉ tốn tối đa 2 cấp tra RAM thay vì 3 cấp! Với **Gigapage `1 GiB`** (dừng ngay ở bảng trang L2), chỉ 1 mục TLB duy nhất đã ánh xạ trọn 1 GiB RAM nhân hệ điều hành hoặc GPU/NPU buffer.

```python
# file: sv39_walker_calc.py -> Giải phẫu bit Virtual Address Sv39 & tính TLB Reach
def decode_sv39_va(va):
    offset = va & 0xFFF
    vpn0 = (va >> 12) & 0x1FF
    vpn1 = (va >> 21) & 0x1FF
    vpn2 = (va >> 30) & 0x1FF
    return vpn2, vpn1, vpn0, offset

for va in [0x00000000_00401018, 0x0000003F_FFFFFF00]:
    v2, v1, v0, off = decode_sv39_va(va)
    print(f"VA=0x{va:010X} -> VPN[2]={v2:3d} | VPN[1]={v1:3d} | VPN[0]={v0:3d} | Offset=0x{off:03X}")

for page_kb, label in [(4, "4 KiB Standard"), (2048, "2 MiB Megapage"), (1048576, "1 GiB Gigapage")]:
    reach_mb = (64 * page_kb) / 1024.0
    print(f"64-entry dTLB ({label:16s}) -> TLB Reach = {reach_mb:8.2f} MiB")
```

:::modern2026 Thực tế 2026: Phân trang 5 cấp Sv57, Huge Pages cho AI & Bảo mật Bảng trang | status=evolved
Khi máy chủ AI/LLM năm 2026 mang tới hàng Terabyte RAM và vùng nhớ hợp nhất CXL/GPU, Sv39 (512 GiB) trở nên chật chội — Linux RISC-V hỗ trợ tự động **Sv48** (256 TiB) và chuẩn **Sv57** (5 cấp bảng trang, không gian ảo $128\text{ PiB}$!). Đồng thời, để chống lại gánh nặng 5 lần tra RAM mỗi khi TLB Miss trên Sv57, các lõi máy chủ tích hợp **Translation Cache / Page Walk Cache** (lưu riêng các nút trung gian L4/L3/L2 để nhảy cóc thẳng xuống lá L0), kết hợp **Transparent Huge Pages (THP)** 2 MiB và phần mở rộng **`Svnapot`** của RISC-V cho phép gom 16 trang 4 KiB liên tiếp thành một mục TLB **64 KiB** gọn nhẹ hơn. Ngoài ra, cờ PTE mới **`Svpbmt`** cho phép đánh dấu thuộc tính bộ nhớ (Cacheable vs Uncacheable I/O) trực tiếp từng trang cho driver thiết bị.
:::

---

## Tổng kết Chương 5

Chương 5 đã kết nối những mảnh ghép tinh vi nhất của phần cứng đa lõi hiện đại: **MESI** điều phối quyền đọc/ghi từng dòng Cache 64B qua `BusRd`/`BusRdX`/`BusUpgr` (đồng thời tạo ra bẫy **False Sharing** đòi hỏi `alignas(64)`); **RVWMO** hy sinh trật tự khắt khe của TSO để tối đa hóa thông lượng đa lõi và trao lại quyền kiểm soát trật tự qua **`fence` / `.aq` / `.rl`**; còn **TLB + ASID + Sv39 Hardware PTW** (cùng **Huge Pages**) giải quyết bài toán dịch địa chỉ ảo mà không làm nghẽn CPU. Với nền tảng vững chắc của Chương 2 và Chương 5, bạn đã hoàn toàn sẵn sàng bước sang **`xv6-os`** để tự tay lập trình bảng trang và khóa đồng bộ nhân OS. Trước đó, **Chương 6** sẽ mở rộng tầm nhìn lên tầng đỉnh của vi kiến trúc CPU hiện đại: **Out-of-Order Execution (Tomasulo/ROB)**, tập lệnh vector bất biến độ dài **RVV 1.0**, và hệ sinh thái **Chiplet UCIe & AI/NPU năm 2026**.
