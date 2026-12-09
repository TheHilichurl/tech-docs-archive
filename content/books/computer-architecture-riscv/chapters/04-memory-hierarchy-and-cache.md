# Chương 4: Phân cấp Bộ nhớ & Vi kiến trúc Cache (`Tag | Index | Offset`, 3C & VIPT)

Ở Chương 3, đường ống 5 tầng đạt thông lượng kỳ diệu $1\text{ CPI}$ nhờ giả định lệnh `ld` đọc xong dữ liệu từ bộ nhớ chỉ trong **1 chu kỳ xung nhịp** ($\sim 0.25\text{ ns}$ trên chip 4 GHz). Nhưng thực tế vật lý phũ phàng hơn rất nhiều: nếu phải với xuống thanh RAM DDR5 ngoài bo mạch chủ, CPU sẽ phải đợi tới **60–100 ns** — tương đương **240–400 chu kỳ** chết đứng không làm được gì! Khoảng cách tốc độ giữa CPU và DRAM (gọi là **Memory Wall**) khiến mọi tối ưu hóa đường ống đều trở nên vô nghĩa nếu không có một hệ thống **Bộ nhớ đệm phân cấp (Memory Hierarchy & Cache)** thông minh. Chương này giải phẫu toàn bộ cơ chế từ công nghệ tế bào **SRAM/DRAM**, cách cắt bit địa chỉ **`Tag | Set Index | Byte Offset`**, tổ chức **Direct-Mapped vs Set-Associative**, phân loại lỗi **3C**, thuật toán thay thế **LRU/PLRU**, chính sách ghi **Write-Back** đến giới hạn **VIPT 4 KiB/way**.

---

## 1. Nguyên lý Cục bộ (Locality) & Bức tường Công nghệ SRAM vs DRAM vs Flash

### Lớp 1 — Bài toán & Trực giác thực tế

Tại sao chúng ta không làm toàn bộ 64 GiB RAM bằng cùng loại bộ nhớ siêu nhanh như L1 Cache, để CPU đọc bất kỳ byte nào cũng mất 1 nanô-giây? Câu trả lời nằm ở ba rào cản vật lý bất khả kháng: **diện tích silicon**, **điện năng rò rỉ** và **tốc độ truyền dẫn điện tử trên dây đồng**. Một máy tính không thể vừa to bằng cả căn phòng để chứa 64 GiB SRAM, vừa mát mẻ mà vẫn rẻ như thanh RAM thông thường. May mắn thay, mã nguồn do con người viết ra không truy cập bộ nhớ ngẫu nhiên hoàn toàn — nó tuân thủ chặt chẽ **Nguyên lý Cục bộ (Principle of Locality)**, cho phép một lớp Cache nhỏ bé vài chục KiB gánh tới **95%–99%** tổng số lượt truy cập bộ nhớ!

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

#### Hai dạng Cục bộ: Thời gian & Không gian

1. **Cục bộ Thời gian (Temporal Locality):** Một vùng nhớ vừa được truy cập rất có khả năng sẽ **được truy cập lại nhiều lần nữa** trong tương lai gần (ví dụ: biến đếm vòng lặp `i`, con trỏ ngăn xếp `sp`, đầu hàm hay mảng trọng số nhỏ được lặp đi lặp lại). Giải pháp phần cứng: giữ dữ liệu vừa dùng ở tầng Cache gần CPU nhất.
2. **Cục bộ Không gian (Spatial Locality):** Nếu địa chỉ `A` vừa được đọc, các địa chỉ nằm kề sát bên cạnh `A + 4`, `A + 8`, ..., `A + 60` rất dễ được dùng tiếp ngay sau đó (ví dụ: đọc tuần tự phần tử mảng `a[0], a[1], a[2]`, hoặc CPU nạp từng lệnh kế tiếp `PC, PC+4, PC+8`). Giải pháp phần cứng: nạp cả một khối liên tiếp **64 byte (1 Cache Line)** mỗi lần truy cập trượt Cache.

```c
// file: locality_matrix.c -> Minh họa trực diện Spatial Locality trong phép duyệt ma trận C (Row-major)
#include <stdint.h>

#define N 2048
static int64_t mat[N][N];

// TỐT (Spatial Locality cao): duyệt theo hàng (row-major) -> nhảy +8 byte, tận dụng trọn 8 số int64 / 64B Line!
int64_t sum_row_major(void) {
    int64_t s = 0;
    for (int i = 0; i < N; i++)
        for (int j = 0; j < N; j++)
            s += mat[i][j];
    return s;
}

// KÉM (Stride 16 KiB): duyệt theo cột -> mỗi bước nhảy +16,384 byte, vứt bỏ 7/8 phần tử trong Cache Line vừa nạp!
int64_t sum_col_major(void) {
    int64_t s = 0;
    for (int j = 0; j < N; j++)
        for (int i = 0; i < N; i++)
            s += mat[i][j];
    return s;
}
```

Trên ma trận $2048 \times 2048$ (`32 MiB`), `sum_col_major` thường chậm hơn `sum_row_major` **từ 8 đến 20 lần** dù tổng số phép cộng `s += ...` giống hệt nhau!

#### Khoảng cách Vật lý: SRAM vs DRAM vs NVMe Flash

| Tầng lưu trữ | Công nghệ Tế bào | Dung lượng Điển hình (2026) | Độ trễ Truy cập | Chu kỳ CPU (4 GHz) | Đặc điểm Vật lý & Vai trò |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Thanh ghi CPU** | D-Flip-Flop (~20–30T) | 32 × 8B = 256 B (`x0–x31`) | `< 0.25 ns` | `0–1` | Nằm trong lõi, đa cổng đọc/ghi đồng thời |
| **L1 Cache (L1i/L1d)** | **SRAM 6-Transistor (6T)** | 32–64 KiB / lõi | `~1 ns` | `3–4` | Không cần làm tươi; tiêu tốn diện tích silicon lớn |
| **L2 Cache** | **SRAM 6T** mật độ cao | 512 KiB – 2 MiB / lõi | `~3–5 ns` | `12–18` | Riêng tư từng lõi (Private) hoặc theo cụm nhỏ |
| **L3 Cache (LLC)** | **SRAM** (hoặc eDRAM) | 16–256 MiB (dùng chung) | `~12–25 ns` | `45–90` | Chia sẻ giữa mọi lõi; chốt chặn cuối trước RAM |
| **Bộ nhớ chính (RAM)** | **DRAM (1T1C — 1 Transistor + 1 Tụ)** | 16 GiB – 1 TiB | `~60–100 ns` | `240–400` | Rẻ và dày đặc gấp ~10x SRAM; tụ điện rò rỉ nên phải **Refresh mỗi 64 ms** |
| **Ổ cứng NVMe SSD** | **3D NAND Flash** | 512 GiB – 16 TiB | `~15–80 µs` | `60,000–320,000` | Lưu trữ bền vững không mất điện; truy cập theo khối Page 4–16 KiB |

### Lớp 3 — Đánh giá 2026 & Trade-offs

Ở tiến trình silicon tiên tiến 3 nm – 2 nm năm 2026, mật độ logic (transistor tính toán) tiếp tục co nhỏ nhưng **tế bào nhớ SRAM 6T gần như chững lại không thu nhỏ được nữa** vì rào cản nhiễu điện áp đọc/ghi ở kích thước nguyên tử! Hệ quả trực tiếp là phần SRAM L1/L2/L3 chiếm tới **40%–60% diện tích toàn bộ chip CPU hiện đại**, thúc đẩy công nghệ đóng gói xếp chồng **3D V-Cache** (dán trực tiếp một lớp silicon SRAM L3 lên trên lưng chip xử lý) và chuẩn bộ nhớ băng thông cao **HBM3e/HBM4** kề sát die để vượt qua bức tường bộ nhớ.

---

## 2. Giải phẫu Cache (`Valid | Dirty | Tag | Data`) & Cắt bit Địa chỉ

### Lớp 1 — Bài toán & Trực giác thực tế

L1 Data Cache giống như một tủ hồ sơ gồm nhiều ngăn kéo nhỏ chứa các bản sao tạm thời của trang sách từ thư viện RAM khổng lồ. Khi CPU cần đọc byte ở địa chỉ vật lý `0x80200018`, phần cứng phải trả lời tức thì hai câu hỏi trong vòng 1 nano-giây: *(1) Phải lục ở ngăn kéo nào?* và *(2) Cuốn sách đang nằm trong ngăn kéo đó có đúng là cuốn ta cần tìm hay là của một địa chỉ khác tình cờ dùng chung ngăn kéo?* Bộ giải phẫu bit **`Tag | Set Index | Byte Offset`** biến một địa chỉ 32-bit hoặc 64-bit thành tọa độ tra cứu phần cứng thuần túy không cần tìm kiếm tuần tự.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Mỗi khe lưu trữ (**Cache Way / Block Entry**) bên trong phần cứng Cache không chỉ giữ dữ liệu 64 byte — nó chứa đủ **4 trường thông tin phần cứng**:

```text
Một khe lưu trữ (Cache Entry) trong phần cứng Cache Write-Back:
+-------+-------+--------------------+----------------------------------------------+
| Valid | Dirty |   Tag (nhãn bit)   |         Data Block (Cache Line: 64B)         |
|  1 b  |  1 b  |   T bit cao        |  Byte 0   Byte 1   ...   Byte 62   Byte 63   |
+-------+-------+--------------------+----------------------------------------------+
```

- **`Valid` (1 bit):** Cho biết khe này có đang chứa dữ liệu thật hay đang trống rác (khi mới bật máy hoặc sau lệnh xóa Cache, toàn bộ bit `Valid = 0`).
- **`Dirty` (1 bit — chỉ có ở Cache Write-Back):** Đánh dấu dòng Cache này đã bị CPU ghi sửa đổi mới hơn bản dưới RAM; nếu `Dirty == 1`, trước khi đẩy dòng này ra nhường chỗ cho dòng khác (*Eviction*), bắt buộc phải ghi ngược nó xuống tầng dưới (*Write-Back*).
- **`Tag` ($T$ bit):** Phần bit cao còn lại của địa chỉ, dùng để đối chiếu xác thực xem khối 64B đang nằm ở đây có thực sự đến từ đúng địa chỉ yêu cầu hay không.
- **`Data` (64 byte = 512 bit):** Dữ liệu thực tế sao chép từ RAM. Kích thước tiêu chuẩn trên hầu hết CPU RISC-V, ARM64 và x86-64 hiện nay là **64 byte/line** (một số chip Apple M-series dùng 128B).

#### Công thức Cắt bit Địa chỉ (`Tag | Set Index | Byte Offset`)

Giả sử hệ thống có không gian địa chỉ vật lý $A$ bit (ví dụ $A = 32$ bit hoặc $A = 56$ bit trên RV64 Sv39/Sv48), kích thước Cache tổng là $C$ byte, độ kết hợp là $W$ ways (*associativity*), và kích thước một dòng Cache là $B$ byte ($B = 64$). Khi đó:

1. **Số tập (Number of Sets):**
   $$S = \frac{C}{W \times B}$$
2. **Số bit `Byte Offset` ($b$):** Chọn đúng 1 byte (hoặc word/doubleword) bên trong dòng $B$ byte:
   $$b = \log_2(B)$$
   Với $B = 64$ byte $\implies b = 6$ bit (`addr[5:0]`).
3. **Số bit `Set Index` ($s$):** Chọn đúng 1 trong $S$ tập hợp:
   $$s = \log_2(S)$$
4. **Số bit `Tag` ($t$):** Phần địa chỉ còn lại ở phía cao nhất:
   $$t = A - s - b$$

```text
Cắt bit Địa chỉ Vật lý 32-bit (ví dụ: Cache C = 1024 B, W = 4-way, B = 64 B -> S = 4 Sets):
  31                               8 7       6 5               0
 +----------------------------------+---------+-----------------+
 |            Tag (24 bit)          |Index(2b)|   Offset (6b)   |
 +----------------------------------+---------+-----------------+
                                        │              └─ Chọn byte 0..63 trong Cache Line
                                        └─ Chọn Set 0..3 (4 tập, mỗi tập chứa 4 Ways)
```

:::concept Giải phẫu Kỹ thuật: Kiểm chứng Chi tiết Hai Cấu hình Cache Cùng Dung lượng `1 KiB` (`1024 B`)
Hãy so sánh hai bộ nhớ đệm có **cùng dung lượng dữ liệu `1024 byte` (`16 dòng × 64 B`)** trên không gian địa chỉ 32-bit, nhận chuỗi truy cập cách đều `1024 B` (`0x00001000`, `0x00001400`, `0x00001800`, `0x00001C00`) lặp lại 2 vòng:

- **Cấu hình A — Direct-Mapped `1 KiB` ($W=1, S=16$ sets):**
  - `Offset` = 6 bit `[5:0]`, `Set Index` = $\log_2(16) = 4$ bit `[9:6]`, `Tag` = 22 bit `[31:10]`.
  - Cả 4 địa chỉ `0x1000`, `0x1400`, `0x1800`, `0x1C00` đều có bit `[9:6] == 0b0000` (`Set Index = 0`) nhưng khác `Tag` (`0x04, 0x05, 0x06, 0x07`).
  - **Kết quả thảm họa:** Vì `Set 0` chỉ có đúng $W=1$ khe, mỗi phần tử mới đều đá văng phần tử cũ dù 15 tập còn lại (`Set 1..15`) nằm trống không! Cả vòng lặp 8 lần truy cập dính **8/8 Miss (Hit Rate = 0% — Conflict Thrashing!)**.

- **Cấu hình B — 4-Way Set-Associative `1 KiB` ($W=4, S=4$ sets, LRU):**
  - `Offset` = 6 bit `[5:0]`, `Set Index` = $\log_2(4) = 2$ bit `[7:6]`, `Tag` = 24 bit `[31:8]`.
  - Khi độ kết hợp tăng từ 1 lên 4, đường ranh giới dịch 2 bit từ `Index` sang `Tag` (`22b|4b|6b` $\to$ `24b|2b|6b`). Cả 4 địa chỉ vẫn rơi vào `Set 0` (`Tag` khác nhau là `0x10, 0x14, 0x18, 0x1C`), nhưng `Set 0` giờ có **4 khe (`Way 0..3`)** chứa trọn cả 4 dòng cùng lúc!
  - **Kết quả:** Vòng 1 chịu 4 Compulsory Miss; toàn bộ vòng 2 **Hit 4/4 (Hit Rate tổng = 50% và tiến dần tới 100% khi lặp nhiều lần!)** trên **cùng một lượng SRAM 1 KiB**.
:::

---

## 3. Tổ chức Tập kết hợp, 3C Misses, LRU/PLRU & Chính sách Ghi

### Lớp 1 — Bài toán & Trực giác thực tế

Nếu cho phép một dòng Cache nằm ở *bất kỳ khe nào* trong toàn bộ Cache (**Fully-Associative**), ta không bao giờ gặp xung đột chỗ ngồi, nhưng mạch phần cứng phải so sánh **hàng trăm bộ so sánh `Tag` song song** mỗi chu kỳ — quá đắt điện và quá chậm! Ngược lại, gò mỗi địa chỉ vào **đúng 1 khe duy nhất** (**Direct-Mapped**) lại cực rẻ phần cứng nhưng chỉ cần hai mảng vô tình trùng `Index` là Cache sụp đổ hoàn toàn. Cấu trúc **N-Way Set-Associative** nằm ở điểm cân bằng vàng giữa hai thái cực đó.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

#### So sánh 3 Mô hình Tổ chức Cache

| Tiêu chí | Direct-Mapped ($W=1$) | $N$-Way Set-Associative ($W = 4, 8, 16$) | Fully-Associative ($S=1, W=\text{All}$) |
| :--- | :--- | :--- | :--- |
| **Cách tìm kiếm** | Tra đúng 1 khe bằng `Index`, 1 bộ so sánh `Tag` | Tra 1 Set bằng `Index`, so sánh $W$ `Tag` song song | Không có `Index`; so sánh **mọi `Tag`** song song (CAM) |
| **Độ trễ Hit & Năng lượng** | Rất nhanh, ít tốn điện nhất | Trung bình — tối ưu tốt ở $W=4..16$ | Rất tốn điện & chậm (chỉ dùng cho **TLB** hoặc buffer nhỏ) |
| **Nguy cơ Conflict Miss** | **Cực cao** (nhảy bước $2^k$ dễ thảm họa) | Rất thấp ($W \ge 8$ gần như bằng Fully-Associative) | **Bằng 0** (chỉ trượt do Capacity/Compulsory) |

#### Phân loại 3 Nguồn gốc Trượt Cache (Mô hình 3C Misses)

Mỗi lần CPU đọc/ghi mà không thấy dòng dữ liệu hợp lệ trong Cache (*Cache Miss*), lỗi đó luôn rơi vào một trong 3 nguyên nhân **3C**:
1. **Compulsory Miss (Cold Miss):** Lần chạm đầu tiên trong đời vào một Cache Line chưa từng được nạp bao giờ. Tăng kích thước Cache không giảm được loại này; chỉ có **Hardware Prefetcher** đoán trước và kéo về sớm mới che giấu được Cold Miss.
2. **Capacity Miss:** Tổng tập dữ liệu làm việc (*Working Set*) lớn hơn toàn bộ dung lượng $C$ của Cache, khiến các dòng cũ buộc phải bị đẩy ra dù đã tổ chức Fully-Associative. Cách giải quyết: tối ưu hóa thuật toán chia nhỏ khối (*Cache Blocking / Tiling*) hoặc tăng dung lượng Cache.
3. **Conflict Miss (Collision Miss):** Tổng tập dữ liệu nhỏ hơn dung lượng Cache, nhưng quá nhiều địa chỉ cùng ánh xạ vào chung một `Set Index` vượt quá số khe $W$ của tập đó! Cách giải quyết: tăng độ kết hợp $W$ (từ 1-way lên 4-way/8-way) hoặc điều chỉnh padding/stride mảng tránh bội số lũy thừa của 2.

#### Chính sách Thay thế: `LRU` Chính xác vs `Tree-PLRU`

Khi một tập $W$-way đã đầy và có dòng mới từ RAM nạp vào, phần cứng phải chọn 1 trong $W$ khe làm "nạn nhân" (*Victim*) để đẩy ra ngoài:
- **LRU (Least Recently Used):** Chọn đúng khe lâu chưa được dùng nhất. Với $W=2$, chỉ cần 1 bit; với $W=4$, để theo dõi mọi thứ tự $4! = 24$ hoán vị cần $\ge 5$ bit; lên $W=8$ hay $W=16$ ($16! \approx 2 \times 10^{13}$) mạch cập nhật LRU chính xác quá phức tạp cho một chu kỳ xung nhịp.
- **Tree-PLRU (Pseudo-LRU Dạng Cây Nhị phân):** Trong thực tế, CPU $W=4$ hoặc $W=8$ sử dụng cây nhị phân chỉ tốn đúng **$W - 1$ bit** cho mỗi Set! Với 4-way, cây chỉ có 3 bit (`b0` chia nửa `{W0,W1}` vs `{W2,W3}`; `b1` chọn trong `{W0,W1}`; `b2` chọn trong `{W2,W3}`). Mỗi lần Hit vào một Way, các bit trên đường đi từ gốc tới Way đó lật ngược mũi tên trỏ sang phía đối diện; khi cần thay thế, phần cứng chỉ việc đi theo chiều mũi tên đang chỉ để tìm "nạn nhân tương đối cũ" trong đúng 1 bước logic cực nhanh!

#### Chính sách Ghi: `Write-Through` vs `Write-Back`

Khi lệnh `sd` của RISC-V ghi đè 8 byte vào một địa chỉ:
- **Write-Through (+ No-Write-Allocate):** Mỗi lần ghi vào L1, dữ liệu được đẩy thẳng đồng thời xuống L2/RAM thông qua một **Write Buffer** (hàng đợi FIFO nhỏ giữ lại vài thao tác ghi để CPU không phải đứng chờ RAM). Ưu điểm: L1 không bao giờ cần bit `Dirty`, dữ liệu luôn đồng bộ với tầng dưới (dễ phục hồi lỗi ECC chẵn lẻ). Nhược điểm: **ngốn băng thông bus bộ nhớ khủng khiếp** nếu chương trình liên tục ghi vào cùng một biến cục bộ!
- **Write-Back (+ Write-Allocate):** Nếu ghi trúng (*Write Hit*), CPU chỉ sửa dữ liệu **ngay trong L1** và bật bit **`Dirty = 1`**, hoàn toàn không làm phiền L2/RAM! Nếu ghi trượt (*Write Miss*), phần cứng nạp dòng 64B từ tầng dưới lên L1 (**Write-Allocate / Read-For-Ownership**) rồi mới sửa 8 byte và đánh dấu `Dirty = 1`. Dòng dữ liệu chỉ thực sự bị ghi ngược xuống tầng dưới khi bị đẩy khỏi Cache (*Eviction*). Gần như **100% L1d/L2/L3 Cache CPU hiện đại** dùng `Write-Back + Write-Allocate` để hấp thụ hàng trăm lần ghi vào cùng biến Stack hoặc bộ đệm nóng mà chỉ tốn 1 giao dịch bus lúc cuối.

```python
# file: cache_sim_3c.py -> So sánh Direct-Mapped vs 4-Way LRU trên cùng chuỗi truy cập nhảy stride 256B
from collections import OrderedDict

def simulate_cache(trace, total_bytes=1024, ways=1, line_bytes=64):
    num_sets = total_bytes // (ways * line_bytes)
    sets = [OrderedDict() for _ in range(num_sets)]
    hits, misses = 0, 0
    for addr in trace:
        block = addr // line_bytes
        s_idx = block % num_sets
        tag = block // num_sets
        cache_set = sets[s_idx]
        if tag in cache_set:
            hits += 1
            cache_set.move_to_end(tag)  # Cập nhật mới dùng (MRU)
        else:
            misses += 1
            if len(cache_set) >= ways:
                cache_set.popitem(last=False)  # Đẩy LRU ra ngoài
            cache_set[tag] = True
    return hits, misses

# 4 địa chỉ cách nhau đúng 1024 byte (cùng rơi vào Set 0 ở cả 1-Way và 4-Way trên cùng 1 KiB Cache!)
trace = [0x1000, 0x1400, 0x1800, 0x1C00] * 4
for w in [1, 2, 4]:
    h, m = simulate_cache(trace, total_bytes=1024, ways=w, line_bytes=64)
    print(f"{w}-Way 1 KiB | Hits={h:2d}, Misses={m:2d} | Hit Rate={100*h/len(trace):.1f}%")
```

---

## 4. Kỹ thuật L1 VIPT (Virtually Indexed, Physically Tagged) & Giới hạn Trang 4 KiB

### Lớp 1 — Bài toán & Trực giác thực tế

Đọc đến đây, nếu bạn ghép Chương 4 với khái niệm bộ nhớ ảo (TLB dịch địa chỉ ảo `VA -> PA`), một nút thắt thời gian chết người lập tức lộ diện: **L1 Cache dùng địa chỉ Vật lý (`PA`) để tra cứu, nhưng CPU chỉ sinh ra địa chỉ Ảo (`VA`) ở tầng `EX`!** Nếu L1 Cache phải ngồi chờ TLB dịch xong `VA -> PA` (tốn 1 chu kỳ) rồi mới bắt đầu cắt `Index` chui vào mảng SRAM L1 (tốn thêm 2 chu kỳ), tổng độ trễ L1 Hit sẽ phình to thành 3–4 chu kỳ và làm tắc toàn bộ đường ống! Có cách nào để tra `Set Index` của L1 **song song cùng lúc** với lúc TLB đang dịch địa chỉ không?

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Câu trả lời kinh điển là kỹ thuật **VIPT — Virtually Indexed, Physically Tagged (Đánh chỉ mục Ảo, Gắn thẻ Vật lý)**:

```text
Địa chỉ Ảo 39-bit (Sv39):
 [     Virtual Page Number VPN (27 bit)     |   Page Offset (12 bit: VA[11:0])   ]
                       │                                      │
                       ▼ (Tra TLB song song!)                 │ (KHÔNG ĐỔI khi dịch trang 4 KiB!)
              [ Physical Page Number PPN ]                    │
                       │                                      ▼
                       │                       [ Index (6b: [11:6]) | Offset (6b: [5:0]) ]
                       ▼                                      │
             [  Physical Tag (từ PPN)  ]◄──── So sánh? ────►[ L1 SRAM Array (64 Sets x 8 Ways) ]
```

Bí mật nằm ở phần **Page Offset (`VA[11:0]`, 12 bit thấp nhất)** của trang bộ nhớ 4 KiB: khi MMU/TLB dịch từ một trang ảo sang một khung trang vật lý, **12 bit thấp nhất giữ nguyên y hệt giữa `VA` và `PA`** (`PA[11:0] == VA[11:0]`)!

Do đó, miễn là toàn bộ các bit dùng cho `Byte Offset` + `Set Index` đều nằm gọn bên trong 12 bit bất biến `[11:0]` đó — tức là:
$$2^{s + b} = \frac{\text{Cache Size } C}{\text{Associativity } W} \le \text{Page Size } (4096\text{ byte} = 4\text{ KiB})$$
thì mọi bit `Set Index` lấy từ `VA` chắc chắn trùng khít 100% với bit `Set Index` của `PA`!

Điều này giải thích một con số kỳ lạ nhưng thống trị ngành phần cứng suốt ba thập kỷ qua: **tại sao hầu như mọi CPU máy tính từ RISC-V, ARM64 đến x86-64 đều thiết kế L1 Cache đúng 32 KiB 8-way (hoặc 64 KiB 16-way)?**
- Tính kiểm chứng: $\frac{32\text{ KiB}}{8\text{ ways}} = \mathbf{4\text{ KiB}}$! ($6\text{ bit Offset} + 6\text{ bit Index} = 12\text{ bit}$ — khớp hoàn hảo biên trang 4 KiB!).
- Nếu tăng kích thước một Way vượt quá 4 KiB (chẳng hạn L1 64 KiB nhưng chỉ làm 8-way $\implies 8\text{ KiB/way}$, cần tới bit `VA[12]` làm Index), bit `VA[12]` có thể khác `PA[12]`! Hai địa chỉ ảo khác nhau cùng trỏ tới một địa chỉ vật lý (*Virtual Synonym / Aliasing*) sẽ rơi vào hai Set Index khác nhau trong L1 Cache — gây lỗi hai bản sao mâu thuẫn dữ liệu nếu phần cứng không làm cơ chế dò ngược hoặc tô màu trang (*Page Coloring*) rất tốn kém!

:::modern2026 Thực tế 2026: L1 VIPT 64 KiB, Hardware Prefetcher & Data-Oriented Design | status=valid
Trên các lõi RISC-V hiệu năng cao và Apple Silicon / AMD Zen 5 năm 2026, khi muốn nâng dung lượng L1 lên 64 KiB hoặc 128 KiB mà vẫn giữ tra cứu VIPT nhanh 4 chu kỳ:
- Hoặc phần cứng nâng số way lên **16-way** ($64\text{ KiB}/16 = 4\text{ KiB}$), hoặc trên một số hệ thống ARM64/Apple chuyển trang hệ điều hành mặc định lên **16 KiB** để đẩy giới hạn mỗi way lên $16\text{ KiB}$, hoặc dùng L1i kiểu PIPT/VIPT có phần cứng khử alias (`aliasing hardware check`).
- Song song đó, **Hardware Stride/Stream Prefetcher** quan sát mẫu địa chỉ trượt của L1/L2 và kéo trước các dòng Cache kế tiếp vào Cache trước khi lệnh `ld` chạm tới. Vì vậy kỹ sư phần mềm năm 2026 theo đuổi **Data-Oriented Design (AoS $\to$ SoA)**: tách riêng mảng trường nóng (*hot fields*) để mỗi Cache Line 64B chỉ chứa toàn dữ liệu cần tính toán, giúp Hardware Prefetcher và L1 VIPT đạt hiệu suất tối đa.
:::

---

## Tổng kết Chương 4

Chương 4 đã mở nắp chiếc hộp đen bộ nhớ đệm: do khoảng cách tốc độ hàng trăm lần giữa SRAM L1 (`~1 ns`) và DRAM (`~80 ns`), toàn bộ hiệu năng CPU dựa vào **Spatial & Temporal Locality**. Địa chỉ vật lý được cắt rạch ròi thành **`Tag | Set Index | Byte Offset`**, trong đó độ kết hợp **Set-Associative** (thường 4-way hoặc 8-way kèm **Tree-PLRU** và **Write-Back**) triệt tiêu **Conflict Miss**, còn điều kiện vàng $\text{Size}/W \le 4\text{ KiB}$ cho phép **VIPT L1 Cache** tra tập hợp song song cùng TLB. Nhưng khi đặt 8, 64 hay 128 lõi CPU lên cùng một con chip — mỗi lõi lại sở hữu một L1 Cache Write-Back riêng tư — làm thế nào để Lõi 1 không bao giờ đọc phải dữ liệu đã cũ trong khi Lõi 0 vừa sửa giá trị đó ngay trong L1 của mình? **Chương 5** sẽ giải quyết bài toán nhất quán đa lõi **MESI**, bẫy **False Sharing**, mô hình bộ nhớ yếu **RVWMO** và bộ đệm **TLB phần cứng**.
