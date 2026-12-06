## Hệ thống Phân cấp Bộ nhớ đệm CPU (Cache Hierarchy)

Tốc độ tính toán của lõi CPU đã tăng nhanh hơn tốc độ truy xuất RAM chính (DRAM) hàng chục lần trong suốt nhiều thập kỷ. Trên một bộ vi xử lý hiện đại:

* Đọc từ **L1 Data Cache (L1d):** khoảng **3–5 chu kỳ** đồng hồ.
* Đọc từ **L2 Cache:** khoảng **10–16 chu kỳ** đồng hồ.
* Đọc từ **L3 Cache (LLC — Last Level Cache):** khoảng **30–50 chu kỳ** đồng hồ.
* Đọc từ **RAM chính (DRAM):** khoảng **100–300+ chu kỳ** đồng hồ — thậm chí còn dài hơn nếu vượt ranh giới trang DRAM (*row buffer miss*) hoặc dính lỗi trang (*TLB miss / page fault*).

Một lần trượt cache (*cache miss*) xuống RAM có thể làm lãng phí thời gian tương đương **hàng trăm phép cộng/nhân vector SIMD**. Vì vậy, việc tổ chức dữ liệu và mã lệnh sao cho thân thiện với hệ thống cache thường quyết định 50%–90% hiệu năng thực tế của chương trình.

### Kiến trúc Set-Associative Cache và Dòng Cache 64 Byte (Cache Line)

Bộ nhớ đệm không nạp từng byte lẻ tẻ mà luôn nạp và quản lý theo từng khối cố định gọi là **Dòng Cache (*Cache Line*)**, có kích thước chuẩn **64 byte** trên toàn bộ vi xử lý x86-64 hiện đại, luôn căn chỉnh tại địa chỉ chia hết cho 64. Khi bạn đọc 1 byte tại địa chỉ chia hết cho 64, toàn bộ 63 byte liền kề phía sau được nạp sẵn vào L1d gần như miễn phí.

Để tra cứu nhanh trong vài chu kỳ, cache được tổ chức theo mô hình **Liên kết tập hợp $W$-đường (*$W$-way Set-Associative Cache*)**. Lấy ví dụ kinh điển của Agner Fog trên L1d 32 KB (8-way) của Intel Skylake (và tương tự trên các thế hệ 48 KB 12-way hay 64 KB 8-way mới hơn):

* Tổng dung lượng 32 KB gồm $32{,}768 / 64 = 512$ dòng cache.
* Chia thành $W = 8$ đường (*ways*) mỗi tập hợp $\Rightarrow$ có $512 / 8 = 64$ tập hợp (*sets*).
* Địa chỉ bộ nhớ được phần cứng cắt ra như sau:
  * **Bit `0–5` (6 bit):** Vị trí byte bên trong dòng cache 64 byte (*Line Offset*).
  * **Bit `6–11` (6 bit):** Chỉ số chọn 1 trong 64 tập hợp (*Set Index*).
  * **Bit `12` trở lên:** Thẻ định danh (*Tag*) để phân biệt các vùng nhớ khác nhau cùng rơi vào một set.

**Hệ quả toán học cực kỳ nguy hiểm — Xung đột tập hợp (*Cache Set Contention / Thrashing*):** Bất kỳ hai địa chỉ bộ nhớ nào cách nhau đúng một bội số của **$2^{12} = 4096$ byte (4 KB)** đều có bit `6–11` giống hệt nhau, nên chúng bị ép rơi vào **cùng một set** của L1d! Nếu vòng lặp của bạn truy cập đồng thời 9 mảng có địa chỉ cách nhau đúng bội số 4 KB (hoặc duyệt cột một ma trận có kích thước hàng là lũy thừa lớn của 2 như `1024 × 4 = 4096` byte), toàn bộ 9 dòng cache sẽ giằng co trong 8 khe của cùng một set và liên tục đẩy nhau ra ngoài (*conflict misses*), trong khi 63 set còn lại của L1d hoàn toàn bỏ trống!

### L1i, Trace Cache, µop Cache và Loopback Buffer

Bên cạnh L1d chứa dữ liệu, CPU còn có hệ thống đệm cho luồng lệnh:

* **L1 Instruction Cache (L1i):** Thường 32 KB hoặc 64 KB, tổ chức set-associative tương tự L1d; L2 và L3 thường dùng chung cho cả mã lệnh lẫn dữ liệu.
* **Trace Cache (lịch sử):** Pentium 4 (NetBurst) từng thay thế L1i bằng Trace Cache lưu trực tiếp µops theo thứ tự thực thi, nhưng nhược điểm là tốn dung lượng lưu trữ lớn nên đã bị loại bỏ.
* **µop Cache (DSB trên Intel / OpCache trên AMD):** Có mặt từ Intel Sandy Bridge và AMD Zen 1 trở đi, đặt *phía sau* bộ giải mã x86. Dung lượng tăng dần từ **1,536 µops** (Skylake) và **2,048–4,096 µops** (Zen 1–3) lên hơn **5,000–6,700 µops** trên các thế hệ 2024–2026. Khi vòng lặp nóng nằm gọn trong µop Cache, CPU bỏ qua hoàn toàn nút thắt giải mã lệnh độ dài biến đổi của x86.
* **Loop Stream Detector (LSD / Loopback Buffer):** Một bộ đệm siêu nhỏ (30–60+ µops trên nhiều đời Intel) khóa hẳn vòng lặp ngắn ngay tại hàng đợi µop mà không cần truy cập cả L1i lẫn µop Cache.

### Store-to-Load Forwarding và False Sharing trong Đa luồng

Hai bẫy hiệu năng bộ nhớ tinh vi nhất trên CPU hiện đại không xuất phát từ việc thiếu dung lượng cache, mà từ **cách tương tác giữa Store và Load**:

1. **Chuyển tiếp Ghi-sang-Đọc (*Store-to-Load Forwarding*):** Khi bạn vừa ghi dữ liệu vào một địa chỉ (`mov [rsp], eax`) và ngay sau đó đọc lại (`mov ebx, [rsp]`), CPU không chờ dữ liệu đi xuống L1d mà chuyển thẳng từ **Store Buffer** sang lệnh Load với độ trễ chỉ ~4–5 chu kỳ. Tuy nhiên, chuyển tiếp chỉ thành công khi vùng byte của Load **nằm trọn vẹn bên trong** vùng byte của Store trước đó (thường tốt nhất là trùng địa chỉ và kích thước). Nếu bạn ghi hai biến 32-bit rồi đọc chung thành một giá trị 64-bit, hoặc đọc lệch offset giao cắt một phần với Store trước, **Store-to-Load Forwarding sẽ thất bại (*stall*)**: lệnh Load buộc phải dừng lại **10–20 chu kỳ** chờ Store xả hoàn toàn xuống L1d rồi mới được đọc!
2. **Chia sẻ Giả (*False Sharing*) trong Đa luồng:** Vì đơn vị đồng bộ cache giữa các lõi CPU là **dòng cache 64 byte** chứ không phải từng biến 4/8 byte, nếu Luồng 1 liên tục ghi biến `counter[0]` và Luồng 2 liên tục ghi biến `counter[1]` nằm kế bên nhau trong cùng một Cache Line 64 byte, hai lõi CPU sẽ liên tục cướp quyền sở hữu độc quyền dòng cache đó qua lại trên bus liên kết (*cache line ping-pong*), khiến tốc độ tụt giảm **5–20 lần** dù hai luồng không hề chia sẻ dữ liệu logic! Cách giải quyết triệt để là đệm từng biến cục bộ của mỗi luồng cách nhau tối thiểu 64 byte (C++17: `alignas(std::hardware_destructive_interference_size)` tức `alignas(64)`).

:::concept Giải nghĩa Kỹ thuật: Giải phẫu Hiện tượng 4K Aliasing và Giao thức Đồng bộ Cache MESIF / MOESI
**1. Hiện tượng 4K Aliasing (Xung đột 12 bit thấp giữa Store và Load):**
Để lệnh `Load` có thể thực thi loạn thứ tự (OoO) vượt lên trước một lệnh `Store` đứng trước đó mà vẫn đảm bảo đúng tính nhất quán bộ nhớ, bộ kiểm tra địa chỉ bộ nhớ (*Memory Disambiguator*) phải so sánh địa chỉ của `Load` với mọi `Store` chưa hoàn tất trong Store Buffer.
* Để tiết kiệm điện năng và diện tích mạch so sánh trong chu kỳ đầu tiên, nhiều lõi CPU (đặc biệt các thế hệ Intel từ Sandy Bridge đến Skylake/Golden Cove) **chỉ so sánh 12 bit thấp (`bits[11:0]`, tức địa chỉ modulo 4096 byte)** trước khi bộ dịch địa chỉ TLB kịp trả về đầy đủ địa chỉ vật lý!
* Nếu `Load` tại `[rdi]` và `Store` trước đó tại `[rsi]` rơi vào tình huống `(rdi & 0xFFF) == (rsi & 0xFFF)` (tức cách nhau đúng bội số **4096 byte** — rất hay gặp khi xử lý hai mảng `dst` và `src` cấp phát bằng `malloc` ở ranh giới trang 4 KB!), phần cứng nghi ngờ hai lệnh truy cập cùng một ô nhớ, lập tức **tạm dừng và phát lại (*replay*) lệnh Load** sau khi tính xong địa chỉ đầy đủ — gây phạt **5–12 chu kỳ trên MỖI lần lặp**!
* **Khắc phục:** Khi xử lý đồng thời nhiều mảng lớn (`src`, `dst`), tránh để khoảng cách giữa con trỏ đọc và ghi là bội số của 4096 byte (hoặc lệch chúng đi 64–256 byte), hoặc dùng bước trải/offset phù hợp.

**2. Giao thức Đồng bộ Cache MESIF (Intel) và MOESI (AMD):**
Trên CPU đa nhân, mỗi dòng cache 64 byte trong L1/L2 gắn kèm một trạng thái để mọi lõi luôn thấy dữ liệu nhất quán (*Cache Coherence*):
* **M (*Modified*):** Chỉ lõi hiện tại giữ bản sao và dữ liệu đã bị sửa (bẩn — khác với RAM). Mọi lõi khác muốn đọc/ghi phải lấy dữ liệu trực tiếp từ lõi này.
* **E (*Exclusive*):** Chỉ lõi hiện tại giữ bản sao và dữ liệu sạch (khớp RAM). Lõi có thể tự do ghi (chuyển `E → M`) mà không cần phát tín hiệu trên bus.
* **S (*Shared*):** Nhiều lõi cùng đang giữ bản sao sạch (chỉ đọc). Nếu một lõi muốn ghi, nó bắt buộc phải gửi thông điệp **RFO (*Read-For-Ownership*) / Invalidate** hủy toàn bộ bản sao ở các lõi khác trước khi chuyển sang `M` — đây chính là gốc rễ vật lý của **False Sharing**!
* **I (*Invalid*):** Dòng cache không hợp lệ / trống.
* **F (*Forward* — Intel MESIF):** Mở rộng trạng thái `S` bằng cách chỉ định đúng 1 lõi làm đầu mối phản hồi nhanh khi lõi mới yêu cầu đọc, tránh nhiều lõi cùng phản hồi gây nghẽn interconnect.
* **O (*Owned* — AMD MOESI):** Cho phép một lõi giữ bản sao bẩn (*dirty*) chia sẻ trực tiếp dữ liệu cho các lõi khác ở trạng thái `S` mà chưa cần ghi ngay xuống RAM, giảm đáng kể băng thông ghi DRAM trong khối lượng công việc đa luồng.
:::

---

## Căn chỉnh Dữ liệu (Data Alignment) và Căn chỉnh Mã lệnh (Code Alignment)

### Quy tắc Căn chỉnh Dữ liệu (Bảng 11.1)

Dữ liệu nằm lệch ranh giới kích thước tự nhiên của nó — đặc biệt khi vắt ngang hai dòng cache 64 byte (*cache line split*) — buộc CPU phải thực hiện hai lần truy xuất cache và ghép byte lại, gây phạt nhiều chu kỳ. Các lệnh SSE truyền thống (`MOVDQA`, `MOVAPS`) thậm chí ném lỗi phần cứng `#GP` (crash ngay lập tức) nếu địa chỉ không chia hết cho 16; trong khi các lệnh AVX/AVX-512 dạng *unaligned* (`VMOVDQU`, `VMOVUPS`) hoạt động gần như nhanh ngang dạng *aligned* miễn là dữ liệu không cắt ngang ranh giới dòng cache 64 byte.

**Bảng 11.1: Mức căn chỉnh ưu tiên cho từng kích thước toán hạng**

| Kích thước toán hạng (Byte) | Tên kiểu Assembly | Mức căn chỉnh khuyến nghị |
| :---: | :--- | :---: |
| 1 | `byte` | 1 |
| 2 | `word` | 2 |
| 4 | `dword` | 4 |
| 8 | `qword` | 8 |
| 16 | `oword` / `xmmword` | 16 |
| 32 | `ymmword` | 32 |
| 64 | `zmmword` (trùng 1 Cache Line!) | 64 |

#### Căn chỉnh Dữ liệu Tĩnh, Ngăn xếp (Stack) và `struct` C++

```nasm
; Ví dụ 11.1: Căn chỉnh dữ liệu tĩnh trong phân đoạn .data
section .data align=16
A:    dq  0, 0         ; Căn chỉnh 16 byte
B:    times 32 db 0    ; Căn chỉnh 16 byte
C:    dd  0            ; +0 (chia hết 16)
D:    dw  0            ; +4 (chia hết 4 -> dư sức cho word 2 byte)
align 16               ; BẮT BUỘC chèn đệm trước E để dùng movdqa!
E:    dq  0, 0         ; Căn chỉnh 16 byte

; Ví dụ 11.2a: Tự căn chỉnh Stack theo bội số 32 hoặc 64 byte (cho YMM/ZMM)
FuncWithAlign32:
    push    rbp                ; Lưu RBP cũ
    mov     rbp, rsp           ; RBP giữ mốc đọc tham số & khôi phục stack
    sub     rsp, LocalSpace    ; Cấp phát biến cục bộ
    and     rsp, -32           ; Làm tròn xuống bội số 32 (-32 = 0xFFFFFFFFFFFFFFE0)!
    ; ... dùng [rsp] đã căn chỉnh 32 byte cho vmovdqa ymm ...
    mov     rsp, rbp           ; Khôi phục chính xác RSP cũ trước khi ret
    pop     rbp
    ret
```

Trong C++, để tránh trình biên dịch chèn quá nhiều byte đệm thừa giữa các trường và đảm bảo cấu trúc khớp tuyệt đối khi giao tiếp với hợp ngữ, hãy **sắp xếp các thành viên từ kích thước lớn nhất xuống nhỏ nhất** (`Example 11.3a/b`):

```cpp
// Ví dụ 11.3a (Lãng phí 9 byte padding, tổng kích thước 24 byte)
struct abcd_bad {
    unsigned char a;  // 1 byte + 3 byte padding
    int b;            // 4 byte
    short int c;      // 2 byte + 6 byte padding
    double d;         // 8 byte
};

// Ví dụ 11.3b (Gọn chỉ 16 byte, căn chỉnh hoàn hảo cho mọi phần tử trong mảng)
struct abcd_good {
    double d;         // 8 byte (offset 0)
    int b;            // 4 byte (offset 8)
    short int c;      // 2 byte (offset 12)
    unsigned char a;  // 1 byte (offset 14)
    char unused[1];   // 1 byte đệm tường minh -> tổng chẵn 16 byte
};
```

### Căn chỉnh Mã lệnh (Code Alignment) không tốn Chu kỳ NOP

Căn chỉnh đầu hàm (bằng `ALIGN 16` hoặc `ALIGN 32`) hoàn toàn miễn phí vì các byte đệm nằm *phía trước* hàm và không bao giờ bị chạy. Ngược lại, căn chỉnh nhãn đầu vòng lặp nằm *giữa* hàm buộc luồng chạy trước khi vào vòng lặp phải bước qua các lệnh Multi-byte NOP. Agner Fog chỉ ra một mẹo tuyệt đẹp trong NASM (`Example 11.4`): **dịch chuyển chính địa chỉ bắt đầu của hàm** sao cho nhãn vòng lặp trong cùng tự động rơi vào bội số 16 byte mà **không chèn bất kỳ NOP nào vào đường thực thi**:

```nasm
; Ví dụ 11.4: Dịch điểm đầu hàm trong NASM để căn chỉnh chính xác nhãn innerloop
section .text
align 16
; Chèn đúng số byte NOP trước điểm vào hàm để (innerloop % 16 == 0):
times -(innerloop - innerfunction) % 16 nop

innerfunction:               ; Địa chỉ đầu hàm có thể lệch nhẹ (chỉ gọi 1 lần)
    mov  rax, rdi            ; Con trỏ mảng (SysV ABI)
    mov  ecx, 0x10000        ; Kích thước mảng
    add  rax, rcx            ; Trỏ tới cuối mảng
    xor  edx, edx            ; Tổng = 0
    neg  rcx                 ; Chỉ số âm = -size
innerloop:                   ; Nhãn nóng này TỰ ĐỘNG căn chỉnh đúng bội số 16!
    add  edx, [rax + rcx]
    add  rcx, 4
    jnz  innerloop
    mov  eax, edx
    ret
```

---

## Tổ chức Bố cục Bộ nhớ (SoA vs AoS) và Lệnh Kiểm soát Cache

### Tính Cục bộ Dữ liệu và Bố cục SoA vs AoS

Để tối đa hóa tỷ lệ trúng cache (cache hit rate):
* **Ưu tiên đặt biến tạm trên Stack:** Vùng đỉnh ngăn xếp liên tục được tái sử dụng giữa các lời gọi hàm nên gần như luôn nằm "nóng" sẵn trong L1d Cache.
* **Nạp hằng số dấu phẩy động không đụng L1d (`Example 11.5b`):** Nếu L1d đang căng thẳng hoặc hằng số nằm rải rác trong `.rodata`, ở chế độ 64-bit ta có thể nạp hằng 64-bit vào thanh ghi số nguyên rồi chuyển thẳng sang `XMM`:
  ```nasm
  mov  rax, 0x3FF0000000000000   ; 1.0 dưới dạng bit IEEE-754 double
  movq xmm0, rax                 ; Không gây đọc bộ nhớ dữ liệu!
  ```
* **Tách mã Nóng / Lạnh (Hot / Cold Code Splitting):** Gom các hàm lõi vào cùng vùng bộ nhớ liền kề và đẩy mã xử lý lỗi hiếm gặp sang phân đoạn `.text.unlikely` (lạnh) để không làm loãng L1 I-Cache. Tránh để quá nhiều thư viện động DLL/`.so` tải ở địa chỉ tròn dễ gây xung đột set trong I-Cache.

Một quyết định kiến trúc mang tính bước ngoặt khi thiết kế dữ liệu cho CPU hiện đại và SIMD là chọn giữa **AoS (*Array of Structures*)** và **SoA (*Structure of Arrays*)**:

```cpp
// AoS (Array of Structures): Các trường x, y, z, w nằm xen kẽ nhau
struct ParticleAoS { float x, y, z, mass; };
ParticleAoS particles[N];
// Bộ nhớ: [x0 y0 z0 m0 | x1 y1 z1 m1 | x2 y2 z2 m2 | ...]

// SoA (Structure of Arrays): Mỗi thuộc tính là một mảng liên tục riêng biệt
struct ParticlesSoA {
    alignas(64) float x[N];
    alignas(64) float y[N];
    alignas(64) float z[N];
    alignas(64) float mass[N];
};
// Bộ nhớ x: [x0 x1 x2 x3 x4 x5 x6 x7 | ...] -> 1 lệnh VMOVAPS nạp thẳng 8-16 giá trị x!
```

* **Khi nào SoA vượt trội tuyệt đối:** Khi vòng lặp SIMD chỉ cần thao tác trên một vài trường (ví dụ cập nhật `x[i] += vx[i] * dt`). Với AoS, mỗi dòng cache 64 byte nạp vào mang theo cả các trường không dùng (`mass`, `color`, `id`...), lãng phí băng thông RAM và buộc phải dùng lệnh *gather/shuffle* tốn kém để gom các `x` vào một thanh ghi vector. Với **SoA**, 100% băng thông cache line chứa dữ liệu có ích và nạp thẳng 8–16 phần tử song song bằng 1 lệnh `VMOVAPS` duy nhất!
* **Khi nào AoS (hoặc lai AoSoA) lại tốt hơn:** Nếu vòng lặp truy cập ngẫu nhiên một đối tượng đơn lẻ và cần dùng đồng thời *tất cả* các trường của nó, AoS chỉ tốn 1 cache miss thay vì 4 cache miss ở 4 mảng rời; ngoài ra nếu có quá nhiều mảng SoA cùng lúc (> 8–16 luồng dữ liệu song song), số lượng bộ theo dõi của Hardware Prefetcher có thể bị vượt ngưỡng. Giải pháp dung hòa chuẩn công nghiệp cho các engine lớn là **AoSoA** (gói từng khối 8 hoặc 16 phần tử SoA nằm cạnh nhau vừa khít kích thước vector SIMD).

### Lệnh Kiểm soát Cache: `PREFETCH` và Non-Temporal Stores (`MOVNTDQ`/`VMOVNTDQ`)

1. **Nạp trước tường minh (`PREFETCHT0`, `PREFETCHT1`, `PREFETCHT2`, `PREFETCHNTA`):**
   * `PREFETCHT0 [addr]`: Nạp dòng cache vào tất cả các cấp (L1, L2, L3).
   * `PREFETCHT1` / `PREFETCHT2`: Nạp vào L2/L3 hoặc chỉ L3 (tránh làm tràn L1).
   * `PREFETCHNTA`: Nạp dữ liệu dùng một lần (*Non-Temporal*), hạn chế tối đa việc đẩy dữ liệu hữu ích khác ra khỏi L2/L3.
   * **Cảnh báo của Agner Fog:** Trên CPU hiện đại, **Hardware Prefetcher tự động** cực kỳ thông minh với mọi mẫu truy cập tuyến tính hoặc có bước nhảy (*stride*) đều đặn — chèn `PREFETCH` tay vào vòng lặp tuyến tính thường làm chậm mã đi vì tốn thêm µops và băng thông Load port! Chỉ dùng `PREFETCH` tay cho **truy xuất bất quy tắc** (duyệt danh sách liên kết, cây nhị phân, bảng băm, *gather* gián tiếp `A[index[i]]`) nơi phần cứng không thể đoán trước địa chỉ tiếp theo.
2. **Ghi không lưu đệm (*Non-Temporal / Streaming Stores*):**
   Trong một bộ nhớ đệm kiểu **Write-Back** chuẩn, khi bạn ghi vào một địa chỉ chưa có trong cache, CPU buộc phải thực hiện **Read-For-Ownership (RFO)**: đọc toàn bộ dòng cache 64 byte đó từ RAM lên L1d, sửa đổi nó, rồi sau này lại ghi ngược xuống RAM — tốn **gấp đôi băng thông bộ nhớ** và đẩy hàng loạt dữ liệu quý giá khác ra khỏi cache!
   Các lệnh **Non-Temporal Store** (`MOVNTI`, `MOVNTDQ`, `VMOVNTDQ`, `VMOVNTPS`, `VMOVNTPD`) ghi trực tiếp qua **Write-Combining Buffers (WC)** xuống RAM mà **bỏ qua hoàn toàn hệ thống cache và bỏ qua RFO**:
   ```nasm
   ; Ghi luồng mảng cực lớn không làm ô nhiễm Cache (địa chỉ PHẢI căn chỉnh 32/64 byte)
   vmovntdq [rdi + rcx], ymm0     ; Ghi thẳng 32 byte qua WC Buffer, không gây RFO
   ; ... sau khi hoàn tất toàn bộ khối ghi non-temporal:
   sfence                         ; Hàng rào đảm bảo mọi ghi WC đã hiển thị với các lõi khác
   ```
   **Quy tắc vàng của Agner Fog:** Chỉ sử dụng Non-Temporal Stores khi kích thước khối dữ liệu cần ghi **lớn hơn một nửa dung lượng bộ nhớ đệm cấp cuối (L3 Cache)** và bạn chắc chắn sẽ không đọc lại vùng nhớ đó ngay lập tức. Nếu ghi mảng nhỏ nằm vừa trong L2/L3, lệnh `VMOVDQA`/`VMOVDQU` thông thường nhanh hơn nhiều!

---

## Tối ưu hóa Vòng lặp (Chương 12)

Vì các điểm nóng CPU hầu như luôn nằm ở vòng lặp trong cùng (*innermost loop*), Chương 12 của Agner Fog cung cấp một hệ thống phương pháp luận hoàn chỉnh từ việc rút gọn từng lệnh điều khiển đến phân tích nút thắt từng chu kỳ trên các Execution Port.

### 1. Giảm Chi phí Điều khiển Vòng lặp (Loop Overhead)

Xét một vòng lặp `for (int i = 0; i < n; i++)` cơ bản. Dạng chưa tối ưu đặt kiểm tra đầu vòng và nhảy cuối vòng sẽ tốn **2 lệnh nhảy** mỗi vòng lặp (`jge LoopEnd` và `jmp LoopTop`).

**Bước 1 — Đưa nhánh kiểm tra xuống cuối vòng lặp (`Example 12.1c`):** Chỉ còn 1 lệnh nhảy duy nhất bên trong vòng (thêm 1 bước kiểm tra `n <= 0` bên ngoài trước khi vào vòng). Ngay cả vòng lặp có điều kiện thoát ở giữa (`while (true) { FuncA(); if (++i >= n) break; FuncB(); }`) cũng đưa được nhánh về cuối bằng cách nhảy thẳng vào điểm `LoopEntry` ở giữa vòng (`Example 12.2b`):

```nasm
; Ví dụ 12.2b: Đưa điều kiện thoát ở giữa về cuối vòng lặp (chỉ còn 1 nhánh/vòng)
    xor  eax, eax            ; i = 0
    jmp  LoopEntry           ; Nhảy vào giữa ở lần đầu tiên
LoopTop:
    call FuncB               ; Nửa dưới đặt lên trên
LoopEntry:
    call FuncA               ; Nửa trên đặt xuống dưới
    add  eax, 1
    cmp  eax, r12d           ; So sánh với n
    jl   LoopTop             ; Điều kiện duy nhất nằm gọn ở cuối vòng
```

**Bước 2 — Đếm ngược về 0 tận dụng cờ `ZF` và Macro-op Fusion (`Example 12.3`):** Khi đếm ngược từ `n` về `0`, lệnh `sub ecx, 1` (hoặc `dec ecx`) tự động thiết lập cờ Zero `ZF`, loại bỏ hoàn toàn lệnh `cmp` và được CPU gộp **Macro-op Fusion** cùng `jnz LoopTop` thành **duy nhất 1 µop**! (Lưu ý: tuyệt đối tránh lệnh `LOOP` và `JECXZ`/`JRCXZ` cổ điển vì chúng giải mã ra nhiều µops và rất chậm trên CPU hiện đại).

```nasm
; Ví dụ 12.3: Overhead tối giản nhất có thể (1 fused µop nhờ Macro-Fusion)
    mov  ecx, [n]
    test ecx, ecx
    jle  LoopEnd
LoopTop:
    ; ... thân vòng lặp ...
    sub  ecx, 1              ; Đặt cờ ZF, tránh phụ thuộc cờ bộ phận của DEC
    jnz  LoopTop             ; Macro-fused với SUB -> chỉ 1 µop!
LoopEnd:
```

**Bước 3 — Kỹ thuật Chỉ số Âm tính từ Cuối mảng (`Example 12.4b/c`):** Khi duyệt mảng, ta không muốn duyệt lùi từ cuối về đầu vì bộ nhớ đệm và Hardware Prefetcher tối ưu nhất cho duyệt **xuôi từ thấp lên cao**. Giải pháp thiên tài của Agner Fog: cho con trỏ nền trỏ tới **cuối mảng** (`Array + n * elem_size`), rồi đếm tăng dần biến chỉ số **âm từ `-n` tiến về `0`**!

```nasm
; Ví dụ 12.4c: Duyệt xuôi mảng thân thiện Cache + không cần lệnh CMP!
    mov  ecx, [n]            ; n phần tử (mỗi phần tử 4 byte)
    shl  rcx, 2              ; rcx = n * 4 (tổng số byte)
    jle  LoopEnd             ; Thoát nếu n <= 0
    lea  rsi, [rel Array]    ; Địa chỉ đầu mảng
    add  rsi, rcx            ; rsi trỏ ngay sau phần tử cuối cùng của mảng
    neg  rcx                 ; rcx = -4*n (chỉ số âm)
LoopTop:
    add  dword [rsi + rcx], 1 ; Truy cập tuần tự xuôi: Array[0], Array[1], ...
    add  rcx, 4               ; Tiến lên 4 byte (về phía 0)
    js   LoopTop              ; Hoặc jnz LoopTop -> Macro-fused, KHÔNG CẦN CMP!
LoopEnd:
```

Ngoài ra, **luôn dùng biến đếm số nguyên** làm điều kiện thoát vòng lặp thay vì so sánh số thực dấu phẩy động (ngay cả với vòng lặp lặp Newton-Raphson hay chuỗi Taylor, chạy cố định số lần lặp xấu nhất bằng bộ đếm số nguyên thường nhanh hơn nhiều nhờ nhánh cực dễ đoán và cho phép CPU OoO tính trước hàng chục bước lặp).

### 2. Biến Quy nạp (Induction Variables) và LICM

* **Cẩn trọng với Biến quy nạp (*Induction Variables*, `Example 12.5`):** Ngày xưa trình biên dịch hay thay `sin(0.01 * i)` bằng biến `x += 0.01` để đỡ phép nhân. Trên CPU hiện đại, `x += 0.01` lại **tệ hơn** vì tạo ra một **chuỗi phụ thuộc dấu phẩy động xuyên vòng lặp** (*loop-carried dependency*), tích lũy sai số làm tròn và phá hỏng khả năng vector hóa SIMD! Tính trực tiếp từ chỉ số nguyên `i` độc lập hoàn toàn giữa các vòng lặp.
* **Đưa mã bất biến ra ngoài vòng lặp (*LICM — Loop-Invariant Code Motion*):** Mọi biểu thức, địa chỉ nền, hay giá trị hằng không đổi trong vòng lặp phải được đưa ra trước nhãn vòng. Đặc biệt, nếu có một lệnh `if (flag)` mà `flag` không đổi suốt vòng lặp, hãy áp dụng **Loop Unswitching**: đưa `if (flag)` ra ngoài và nhân bản thành 2 vòng lặp riêng biệt không chứa nhánh rẽ nào bên trong.

### 3. Phân bổ đều µops giữa các Execution Ports & Phân tích DAXPY từng Chu kỳ

Để biết chính xác vòng lặp đang bị kẹt ở đâu (*Cache? Dependency chain? Fetch/Decode/Retire? Execution Port? Execution Unit?*), Agner Fog giới thiệu quy trình phân rã từng µop theo bảng lệnh:

1. **Giới hạn Hoàn tất (*Retirement / Frontend bound*):**
   $$T_{\text{retire}} = \frac{\text{Tổng số fused µops trong vòng lặp}}{\text{Độ rộng Retire / Decode (4–8 µops/chu kỳ)}}$$
2. **Giới hạn Cổng Thực thi (*Execution Port bound*):** Mỗi cổng trên Intel thường xử lý tối đa 1 µop/chu kỳ. Nếu một cổng nhận số µops vượt quá $T_{\text{retire}}$, cổng đó chính là nút thắt.
3. **Giới hạn Đơn vị Thực thi (*Execution Unit bound*):** Tính bằng $\text{Số µops vào đơn vị} \times \text{Reciprocal Throughput}$ (ví dụ bộ chia hoặc bộ nhân không đầy đủ trên mọi cổng).

Hãy áp dụng ngay vào bài toán đại số tuyến tính kinh điển **DAXPY**: `for (i = 0; i < n; i++) Y[i] = Y[i] - DA * X[i];`.

#### Phiên bản 1: SSE2 (2 `double` / vòng lặp — `Example 12.6b` & `12.6c`)

```nasm
; Ví dụ 12.6b: Vòng lặp DAXPY bản SSE2 (xử lý 2 double = 16 byte mỗi vòng)
L1: movapd xmm1, [rsi + rax]  ; Load X[i..i+1]              (1 fused µop -> Port 2/3)
    mulpd  xmm1, xmm2         ; X * DA                      (1 fused µop -> Port 0/1, FMUL)
    movapd xmm0, [rdi + rax]  ; Load Y[i..i+1]              (1 fused µop -> Port 2/3)
    subpd  xmm0, xmm1         ; Y - X * DA                  (1 fused µop -> Port 0/1, FADD)
    movapd [rdi + rax], xmm0  ; Store Y[i..i+1]             (1 fused µop -> Port 2/3/7 + Port 4)
    add    eax, 16            ; Tăng chỉ số 16 byte         (1 fused µop -> Port 0/1/5/6)
    cmp    eax, ecx           ; So sánh với n*8             (1 fused µop -> Port 0/1/5/6)
    jl     L1                 ; Nhảy lặp                    (1 fused µop -> Port 6; macro-fused với cmp trên CPU mới!)
```

**Bảng phân tích phân bổ µops (Ví dụ 12.6b trên kiến trúc 4-wide điển hình):**

| Lệnh | Fused µops | Port 0/1 (FP) | Port 0/1/5/6 (ALU) | Port 6 (Branch) | Port 2/3/7 (AGU/Load) | Port 4 (Store Data) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `movapd xmm1, [rsi+rax]` | 1 | — | — | — | 1 | — |
| `mulpd xmm1, xmm2` | 1 | 1 | — | — | — | — |
| `movapd xmm0, [rdi+rax]` | 1 | — | — | — | 1 | — |
| `subpd xmm0, xmm1` | 1 | 1 | — | — | — | — |
| `movapd [rdi+rax], xmm0` | 1 | — | — | — | 1 | 1 |
| `add eax, 16` | 1 | — | 1 | — | — | — |
| `cmp eax, ecx` | 1 | — | 1 | — | — | — |
| `jl L1` | 1 | — | — | 1 | — | — |
| **Tổng cộng** | **8** | **2** | **2** | **1** | **3** | **1** |

* **Đánh giá nút thắt:** Tổng 8 fused µops chia độ rộng 4 µops/chu kỳ cho giới hạn lý thuyết **2.0 chu kỳ/vòng lặp** (chú ý chuỗi độ trễ `Load(2) + Mul(4) + Sub(4) + Store(3) = 13` chu kỳ nhưng **không xuyên vòng lặp**, nên CPU OoO gối đầu nhiều vòng song song!).
* **Tối ưu thành `Example 12.6c`:** Đổi dấu `DA` thành `-DA` bên ngoài vòng lặp (bằng `xorpd` với bit dấu), gộp phép `Load Y + Add` thành `addpd xmm1, [rdi + rax]` (micro-op fusion!), và dùng chỉ số âm bỏ `cmp` → cắt giảm từ 8 còn **6 µops**, hạ sàn lý thuyết xuống **1.5 chu kỳ/vòng lặp**!

#### Phiên bản 2: Nâng cấp lên FMA3 (`Example 12.6d`) và AVX-512 (`Example 12.6e`)

Với **FMA3**, phép nhân và phép trừ hợp nhất thành duy nhất một lệnh `vfnmadd231pd` (độ chính xác còn cao hơn vì chỉ làm tròn 1 lần thay vì 2). Với **AVX-512**, mỗi vòng lặp xử lý **8 số `double` (64 byte = tròn 1 dòng cache)** chỉ bằng 5 lệnh:

```nasm
; Ví dụ 12.6e: Vòng lặp DAXPY bản AVX-512 (8 double = 64 byte mỗi vòng lặp!)
    mov    eax, n * 8                 ; n chia hết cho 8
    lea    rsi, [rel X]
    lea    rdi, [rel Y]
    add    rsi, rax
    add    rdi, rax
    neg    rax
    vbroadcastsd zmm2, [rel DA]       ; Nhân bản DA ra cả 8 làn 64-bit trong ZMM2
L1:
    vmovupd      zmm1, [rdi + rax]            ; Nạp 8 phần tử Y[i..i+7]
    vfnmadd231pd zmm1, zmm2, [rsi + rax]      ; zmm1 = zmm1 - zmm2 * X[i..i+7]
    vmovupd      [rdi + rax], zmm1            ; Ghi lại 8 phần tử Y
    add          rax, 64                      ; Tiến đúng 1 Cache Line (64 byte)
    jl           L1                           ; Macro-fused với add -> 1.5 chu kỳ/8 double trên Skylake!
```

So với bản SSE2 ban đầu (2 chu kỳ cho 2 `double` = 1.0 chu kỳ/phần tử), bản AVX-512 chỉ tốn ~1.5 chu kỳ cho 8 `double` (**~0.19 chu kỳ/phần tử** — nhanh gấp **>5 lần** về thông lượng thuần, và lúc này nút thắt thực sự chuyển hẳn sang băng thông L1/L2/L3 Cache!).

### 4. Trải Vòng lặp (Loop Unrolling): Lợi ích và Cái bẫy µop Cache

Trải vòng lặp với hệ số $r$ (lặp $n/r$ lần, mỗi lần làm $r$ việc) mang lại nhiều ích lợi thực sự:
1. Giảm $r$ lần chi phí điều khiển vòng lặp (chỉ có ích khi loop overhead thật sự là nút thắt).
2. Bắt buộc để **vector hóa SIMD** ($r$ bằng số phần tử trong vector).
3. **Phá vỡ chuỗi phụ thuộc xuyên vòng lặp** bằng $r$ thanh ghi cộng dồn độc lập.
4. Loại bỏ phép chia/modulo theo biến đếm `i % r` hoặc nhánh có chu kỳ lặp $r$ bên trong vòng lặp.
5. Trải hoàn toàn ($r = n$ hằng số nhỏ) qua **Macro Loop** (như macro `INTPOWER` ở `Example 12.14` tính $x^n$ bằng bình phương nhị phân tại thời điểm hợp dịch — không còn bất kỳ vòng lặp hay nhánh nào!).

**Tuy nhiên, Agner Fog cảnh báo 5 nhược điểm nghiêm trọng khi lạm dụng Loop Unrolling:**
1. **Làm tràn µop Cache và Loopback Buffer:** Bộ đệm µop có dung lượng rất quý giá; trải vòng lặp quá to đẩy vòng lặp ra khỏi µop Cache/LSD, buộc CPU quay về bộ giải mã cũ chậm hơn nhiều!
2. **Tăng tỷ lệ trượt L1 I-Cache:** Khi bạn viết micro-benchmark đo riêng một vòng lặp cô lập, bạn **không thấy** tác hại này, nhưng trong ứng dụng thật nó đẩy mã của các hàm khác ra khỏi L1i.
3. **Trên CPU OoO siêu rộng hiện đại**, 1–2 µops overhead vòng lặp thường chạy hoàn toàn song song miễn phí ở các cổng ALU còn dư.
4. **Cạn kiệt thanh ghi kiến trúc** gây tràn ra stack (*register spilling*).
5. **Phức tạp hóa phần dư (`n % r`):** Cần thêm mã kiểm tra và vòng lặp đuôi (*tail loop*, như `Example 12.7` với AVX2) làm tăng kích thước mã và số lượng nhánh dễ đoán sai — trừ khi bạn cấp phát dư mảng thêm $r-1$ phần tử khởi tạo bằng `0.0` hợp lệ (tránh `NaN` hay *subnormal* gây sụp tốc độ dấu phẩy động) hoặc dùng **mặt nạ AVX-512**.

### 5. Vòng lặp Vector AVX-512 với Thanh ghi Mặt nạ (`k1..k7`)

AVX-512 loại bỏ hoàn toàn nỗi đau xử lý phần tử lẻ cuối mảng khi $n$ không chia hết cho kích thước vector bằng **8 thanh ghi mặt nạ `k0..k7`** (gắn mặt nạ trực tiếp lên lệnh Load, Tính toán và Store với **chi phí hiệu năng bằng 0**, đồng thời không gây lỗi phân trang `#PF` ở các làn bị tắt mặt nạ!). Agner Fog trình bày 3 chiến lược:

* **Chiến lược A — Tạo mặt nạ trong vòng lặp bằng vector đếm ngược (`Example 12.8`):** Dùng `vpcmpud k1, ymm0, ymm1, 5` sinh mặt nạ cho mọi lần lặp; đặc biệt chú ý cờ xóa 0 **`{k1}{z}`** ở lệnh nạp `vmovupd zmm3 {k1}{z}, [rdi+rax*8]` để xóa sạch các làn không dùng, **ngăn phụ thuộc giả** vào giá trị cũ của `zmm3` từ vòng lặp trước!
* **Chiến lược B — Tạo mặt nạ bằng lệnh số nguyên BMI2 (`bzhi` + `kmovw`, `Example 12.10`):** Giảm tải cho cổng vector khi cổng vector bị nghẽn (áp dụng khi $n < 256$ do `bzhi` chỉ đọc 8 bit thấp của thanh ghi đếm).
* **Chiến lược C — Vòng lặp chính không mặt nạ + Đuôi mặt nạ 1 lần duy nhất (`Example 12.11` — Nhanh nhất cho mảng lớn):**

```nasm
; Ví dụ 12.11: Vòng lặp chính AVX-512 tốc độ tối đa + Xử lý phần dư (n % 8) bằng mặt nạ k1
    lea    rsi, [rel X]
    lea    rdi, [rel Y]
    vbroadcastsd zmm2, [rel DA]
    mov    edx, [rel n]
    and    edx, -8                    ; Làm tròn xuống bội số của 8
    jz     TailOnly
    lea    rsi, [rsi + rdx*8]         ; Trỏ cuối phần chính của X
    lea    rdi, [rdi + rdx*8]         ; Trỏ cuối phần chính của Y
    neg    rdx                        ; Chỉ số âm chạy về 0
L1:                                   ; Vòng lặp chính: CHỈ 5 LỆNH, không tốn công tính mask!
    vmovupd      zmm3, [rdi + rdx*8]
    vfnmadd231pd zmm3, zmm2, [rsi + rdx*8]
    vmovupd      [rdi + rdx*8], zmm3
    add          rdx, 8
    jnz          L1
TailOnly:
    mov    edx, [rel n]
    and    edx, 7                     ; Số phần tử dư: 0..7
    jz     Done                       ; Bỏ dòng này nếu nhánh khó đoán (mask = 0 vẫn chạy an toàn!)
    mov    eax, -1                    ; Toàn bit 1
    bzhi   eax, eax, edx              ; Giữ lại đúng (n % 8) bit thấp bằng 1, còn lại = 0
    kmovw  k1, eax                    ; Nạp vào thanh ghi mặt nạ k1
    vmovupd      zmm3 {k1}{z}, [rdi]  ; {z} xóa làn tắt -> KHÔNG tạo phụ thuộc giả!
    vfnmadd231pd zmm3 {k1}, zmm2, [rsi]
    vmovupd      [rdi] {k1}, zmm3     ; Chỉ ghi đúng các làn có bit mask = 1
Done:
```

### 6. Song song hóa Vòng lặp bằng Nhiều Thanh ghi Cộng dồn Vector (`Example 12.12b`)

Khi tính tổng mảng (giảm chiều — *reduction*), hãy kết hợp cả **vector hóa SIMD** lẫn **nhiều thanh ghi cộng dồn độc lập** (`ymm0`, `ymm1`, `ymm2`) để phá vỡ chuỗi phụ thuộc xuyên vòng lặp, sau đó mới gom ngang (*horizontal reduction*) một lần duy nhất ngoài vòng lặp (tránh lệnh `vhaddpd` chậm chạp):

```nasm
; Ví dụ 12.12b: Cộng 100 số double bằng 3 thanh ghi cộng dồn AVX2 (12 phần tử/vòng)
    lea     rsi,  [rel list]
    vmovapd ymm0, [rsi]               ; 4 tổng riêng đầu tiên
    vmovapd ymm1, [rsi + 32]          ; 4 tổng riêng tiếp theo
    vmovapd ymm2, [rsi + 64]          ; 4 tổng riêng tiếp theo
    add     rsi,  96
    mov     ecx,  7                   ; 7 * 12 = 84 phần tử (+12 đầu +4 cuối = 100)
L1:
    vaddpd  ymm0, ymm0, [rsi]         ; 3 chuỗi phụ thuộc chạy song song hoàn toàn!
    vaddpd  ymm1, ymm1, [rsi + 32]
    vaddpd  ymm2, ymm2, [rsi + 64]
    add     rsi,  96
    sub     ecx,  1
    jnz     L1
    vaddpd  ymm0, ymm0, [rsi]         ; Cộng 4 phần tử cuối cùng
    vaddpd  ymm1, ymm1, ymm2          ; Gộp 3 thanh ghi cộng dồn -> 1 thanh ghi ymm0
    vaddpd  ymm0, ymm0, ymm1
    ; Gom ngang 4 phần tử trong ymm0 về 1 scalar double trong xmm0 (nhanh hơn vhaddpd):
    vextractf128 xmm1, ymm0, 1        ; Lấy 128 bit cao vào xmm1
    vaddpd       xmm0, xmm0, xmm1     ; 4 -> 2 phần tử
    vunpckhpd    xmm1, xmm0, xmm0     ; Lấy phần tử cao của xmm0 sang xmm1
    vaddsd       xmm0, xmm0, xmm1     ; Kết quả cuối nằm ở phần tử thấp của xmm0
```

---

:::modern2026 Kỷ nguyên AMD 3D V-Cache, DDR5 Đa kênh và Phương pháp Luận Chuẩn Công nghiệp TMA (2026) | status=valid
Toàn bộ các nguyên tắc của Agner Fog về Cache Line 64 byte, 4K Aliasing, SoA, Non-Temporal Store và cân bằng Execution Port không những **còn nguyên giá trị tuyệt đối** mà còn trở thành nền tảng cho cả phần cứng lẫn bộ công cụ đo đạc chuẩn mực năm 2026:

1. **Cách mạng Phần cứng Cache & Băng thông Bộ nhớ (2024–2026):**
   * **AMD 3D V-Cache (Ryzen 7000X3D / 9000X3D & EPYC Genoa-X / Turin):** Bằng công nghệ xếp chồng silicon 3D (*Hybrid Bonding*), AMD nâng dung lượng L3 Cache từ 32 MB lên **96 MB–128 MB trên mỗi CCD** (và lên tới **>1 GB L3** trên máy chủ EPYC). Các ứng dụng từng bị bó chân bởi L3 miss (game engine, mô phỏng CFD, cơ sở dữ liệu trong RAM, biên dịch) tăng tốc 15%–50% tức thì — đồng thời nâng mạnh ngưỡng dung lượng trước khi cần dùng **Non-Temporal Stores** (`> 50% L3` nay tương đương > 48–64 MB thay vì 4–8 MB như thập kỷ trước!).
   * **Băng thông DDR5 đa kênh & L2 cỡ lớn:** L2 riêng của từng lõi đã phình to lên **1–2 MB/lõi** (Intel Lion Cove 2.5–3 MB L2, AMD Zen 5 1 MB L2), kết hợp hệ thống DDR5 2–12 kênh (băng thông >100 GB/s trên PC và >500 GB/s trên máy chủ) giúp giảm đau cho các luồng quét tuyến tính, nhưng **độ trễ truy xuất DRAM vẫn giậm chân ở ~70–100 ns (~350–500 chu kỳ ở xung 5 GHz!)** — khiến tính cục bộ dữ liệu và SoA càng trở nên sống còn hơn bao giờ hết.

2. **Chuẩn Phân tích Nút thắt Công nghiệp 2026 — Top-Down Microarchitecture Analysis (TMA):**
   Thay vì chỉ đếm tay bảng µops trên giấy như ví dụ Chương 12.8, kỹ sư hiệu năng năm 2026 áp dụng khung phân cấp 4 nhóm **TMA (do Ahmad Yasin / Intel chuẩn hóa và được cả AMD hỗ trợ rộng rãi)** để định vị chính xác tỷ lệ % khe pipeline bị lãng phí:
   * **Retiring:** Tỷ lệ khe thực thi hiệu quả (mục tiêu tối đa hóa).
   * **Bad Speculation:** Lãng phí do đoán sai rẽ nhánh (*Branch Misprediction*) hoặc *Machine Clears* (như xung đột bộ nhớ).
   * **Frontend Bound:** Nghẽn nạp lệnh / giải mã / trượt L1i hoặc trượt µop Cache.
   * **Backend Bound:** Tách tiếp thành **Memory Bound** (L1/L2/L3/DRAM/Store-to-Load/4K Aliasing) và **Core Bound** (nghẽn Execution Port hoặc chuỗi phụ thuộc dữ liệu).
   * **Bộ công cụ thực chiến chuẩn 2026:**
     * **Đo động trên phần cứng thật:** `perf stat --topdown` trên Linux, **Intel VTune Profiler** (chế độ *Microarchitecture Exploration*), và **AMD uProf**.
     * **Mô phỏng tĩnh từng chu kỳ vòng lặp (Static Throughput Analyzers):** **`llvm-mca`** (tích hợp sẵn trong LLVM/Clang, cho bảng áp lực từng Port và dòng thời gian lệnh) và **`uiCA`** (*uops.info Code Analyzer* — mô hình hóa siêu chính xác đường ống Frontend + µop Cache + Backend của các CPU Intel hiện đại).
:::
