# Chương 6: Thực thi Loạn thứ tự (OoO), Mở rộng RVV 1.0 & Hệ sinh thái Silicon 2026

Đường ống 5 tầng In-Order ở Chương 3 dù có Forwarding hoàn hảo vẫn vướng một giới hạn vật lý trần cứng: **tối đa chỉ đạt $\text{IPC} \le 1.0$**, và chỉ cần một lệnh `ld` ở đầu trượt xuống DRAM (mất 250 chu kỳ) là hàng trăm lệnh độc lập hoàn toàn ở phía sau phải đứng xếp hàng chờ chết lặng! Để phá vỡ trần $\text{IPC} = 1$ và che giấu độ trễ bộ nhớ, mọi CPU hiệu năng cao hiện nay — từ laptop cho đến lõi máy chủ RISC-V RVA23 năm 2026 — đều kết hợp **Siêu vô hướng (Superscalar)** với **Thực thi Loạn thứ tự (Out-of-Order Execution — OoO)**, đi kèm các đơn vị tính toán song song dữ liệu thế hệ mới như **RISC-V Vector (`RVV 1.0`)**. Chương cuối này cung cấp bức tranh trực giác tinh gọn về **Tomasulo & Reorder Buffer (ROB)** (tránh trùng lặp với hướng dẫn tối ưu vi kiến trúc x86-64 chi tiết trong `agner-optimizing-assembly`), giải phẫu sâu thiết kế vượt trội của **RVV 1.0** và tổng quan hệ sinh thái **Chiplet UCIe & AI/NPU năm 2026**.

---

## 1. Siêu vô hướng (Superscalar) & Thực thi Loạn thứ tự (Tomasulo + ROB)

### Lớp 1 — Bài toán & Trực giác thực tế

Hãy quay lại ví dụ tiệm giặt là hoặc dây chuyền bếp nhà hàng: một dây chuyền In-Order 1 làn chỉ làm được tối đa 1 món mỗi nhịp và bị kẹt cứng cả hàng nếu món số 1 phải hầm xương mất 30 phút (`Cache Miss`). Một đầu bếp thông minh (**Out-of-Order Execution**) sẽ làm hai việc cùng lúc: *(1) Mở rộng bếp để xào nấu đồng thời 4–8 chảo khác nhau mỗi nhịp* (**Superscalar Multi-Issue**), và *(2) Trong lúc nồi súp số 1 đang chờ hầm, tranh thủ cắt gọt và xào xong các món số 2, 3, 4 không liên quan, nhưng khi bưng ra bàn cho khách (**Commit / Retire**) vẫn đặt đúng thứ tự hóa đơn!*

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

#### Tại sao Đổi tên Thanh ghi (Register Renaming) lại Xóa sạch Xung đột Giả `WAR/WAW`?

Xét đoạn mã RV64I 4 lệnh sau:
```riscv
[1] ld   t0, 0(a0)      # Trượt L3 Cache -> Tốn 150 chu kỳ!
[2] add  t1, t0, a1     # Phụ thuộc thật (RAW) vào I1 -> Phải đợi I1
[3] li   t0, 42         # Độc lập hoàn toàn! NHƯNG ghi đè lại thanh ghi tên `t0` (WAW với I1, WAR với I2)!
[4] add  t2, t0, a2     # Chỉ phụ thuộc vào giá trị `42` mới của I3 -> Rất muốn chạy ngay!
```
Trên máy In-Order, `[3]` và `[4]` bị kẹt cứng sau `[1]` và `[2]` chỉ vì lập trình viên (hoặc trình biên dịch) tái sử dụng cùng cái tên thanh ghi `t0` (*Anti-dependence WAR* giữa `[2]` đọc `t0` và `[3]` ghi `t0`; *Output-dependence WAW* giữa `[1]` và `[3]`).

Ở phần cứng OoO, 32 thanh ghi kiến trúc (`x0–x31`) mà lập trình viên nhìn thấy **không còn gắn cứng vào 32 ô vật lý cố định nữa**! Bên dưới silicon là một **Tập Thanh ghi Vật lý (PRF — Physical Register File)** khổng lồ gồm **128–256 thanh ghi vật lý (`p0..p191`)**. Tại tầng **Rename**, bảng ánh xạ **RAT (Register Alias Table)** cấp cho mỗi lần ghi vào `t0` một thanh ghi vật lý hoàn toàn mới:
- `[1]` ghi vào **`p32`** (`t0 -> p32`); `[2]` đọc `p32` và ghi vào `p33`.
- `[3]` cấp hẳn thanh ghi mới **`p34`** (`t0 -> p34`, không đụng gì đến `p32` mà `[1]` và `[2]` đang dùng!); `[4]` đọc `p34` và ghi vào `p35`.

Ngay lập tức, mọi xiềng xích **`WAR` và `WAW` biến mất sạch sẽ**! Lệnh `[3]` và `[4]` có thể chạy vèo trong 2 chu kỳ đầu tiên trong khi `[1]` vẫn đang lặn lội dưới DRAM!

#### Thuật toán Tomasulo, Common Data Bus (CDB) & Reorder Buffer (ROB)

Toàn bộ chu trình của một lõi OoO hiện đại kết hợp **Tomasulo** với **ROB** chảy qua 4 giai đoạn chính:

```text
[Fetch / Decode / Rename] (4–8 lệnh/chu kỳ)
         │
         ├──► Đẩy vào hàng đợi thứ tự chương trình: [ Reorder Buffer (ROB) ]
         │                                             (Giữ PC, đích vật lý, trạng thái Done/Exception)
         ▼
[Issue Queue / Reservation Stations (RS)] (Chờ toán hạng sẵn sàng!)
         │  (Khi nguồn dữ liệu có mặt trên CDB -> Wakeup & Dispatch!)
         ▼
[Execution Units] (Nhiều ALU, Branch Unit, FMA/FP, Load/Store AGUs song song)
         │
         ├──► Phát kết quả + Tag vật lý lên: [ Common Data Bus (CDB) ] (Wakeup các lệnh chờ ở RS & cập nhật ROB)
         ▼
[Commit / Retire (In-Order từ đầu ROB!)]
         └──► Chỉ khi lệnh ĐẦU HÀNG ĐỢI ROB xong không lỗi mới chính thức cập nhật RAT kiến trúc & ghi Store ra L1D!
```

Hai cơ chế then chốt giúp thiết kế này vừa siêu nhanh vừa an toàn tuyệt đối:
1. **Thực thi hướng Dữ liệu (Dataflow Execution tại Reservation Stations):** Lệnh vào Trạm chờ (*RS / Issue Queue*) không chạy theo thứ tự dòng code, mà chỉ ngủ chờ cho đến khi cả hai toán hạng nguồn được đánh dấu sẵn sàng (nhờ nghe ngóng mã định danh vật lý trên đường truyền **CDB**). Hễ đủ dữ liệu là lập tức nhảy vào một ALU rảnh để chạy!
2. **Cam kết Đúng thứ tự (In-Order Commit tại ROB — Precise Exceptions):** Khi lệnh `[3]` và `[4]` chạy xong trước lệnh `[1]`, kết quả của chúng chỉ nằm tạm ở trạng thái **suy đoán (Speculative)** trong PRF/ROB — tuyệt đối **chưa được phép** hiển thị ra bộ nhớ Cache (`Store` phải đợi ở Store Queue) hay đóng dấu hoàn tất kiến trúc! Nhờ **ROB** duyệt cam kết tuần tự từ đầu hàng đợi:
   - Nếu lệnh `[1]` gặp lỗi **Page Fault** ở chu kỳ 150, phần cứng chỉ việc xả sạch mọi lệnh đứng sau `[1]` trong ROB (kể cả `[3]` và `[4]` đã chạy xong!), khôi phục bảng RAT về trạng thái sạch ngay trước `[1]` và nhảy vào trình xử lý bẫy `stvec` của OS — đảm bảo **Ngoại lệ Chính xác (Precise Exceptions)** hệt như CPU chạy tuần tự từng lệnh!
   - Cơ chế xả ROB này cũng chính là thứ tự động hủy kết quả nếu bộ dự đoán rẽ nhánh TAGE đoán sai đường.

```python
# file: rob_rename_trace.py -> Minh họa Register Renaming gỡ bỏ WAW/WAR và giải phóng IPC trong ROB
instructions = [
    ("I1", "ld",  "t0", ["a0"],       10),  # Giả lập Cache Miss 10 chu kỳ
    ("I2", "add", "t1", ["t0", "a1"],  1),  # Phụ thuộc RAW vào I1 (p32)
    ("I3", "li",  "t0", [],            1),  # Ghi đè t0 -> Rename sang p34! (Gỡ WAW/WAR!)
    ("I4", "add", "t2", ["t0", "a2"],  1),  # Phụ thuộc p34 -> Chạy xong ở chu kỳ 2 trước I1!
]
rat = {"a0": "p10", "a1": "p11", "a2": "p12", "t0": "p5", "t1": "p6", "t2": "p7"}
next_p = 32
print("=== Bảng ánh xạ Register Renaming & Thời điểm Execute vs Commit ===")
for iid, op, dst, srcs, lat in instructions:
    phys_srcs = [rat[s] for s in srcs]
    phys_dst = f"p{next_p}"; next_p += 1
    rat[dst] = phys_dst
    exec_done = "C11 (chờ L3)" if iid == "I1" else ("C12 (sau I1)" if iid == "I2" else ("C1 (xong sớm!)" if iid == "I3" else "C2 (xong sớm!)"))
    commit_at = "C11" if iid == "I1" else "C12 (I2..I4 cùng Commit In-Order sau I1!)"
    print(f"{iid}: {op:3s} {dst}({phys_dst}) <- {phys_srcs} | ExecDone={exec_done:18s} | ROB Commit={commit_at}")
```

*(Lưu ý ranh giới kho tri thức: Để nghiên cứu cách tối ưu từng vòng lặp Assembly x86-64 cho đường ống OoO cụ thể của Intel/AMD — như µop Cache, Port Contention, Latency vs Throughput của từng lệnh và tránh tách chuỗi phụ thuộc — hãy đọc chuyên sâu cuốn **`agner-optimizing-assembly` (`Ch.04`–`Ch.06`)**.)*

### Lớp 3 — Đánh giá 2026 & Trade-offs

Độ rộng của máy OoO năm 2026 đã tiến lên mức **6-wide đến 8-wide Decode/Rename** (như SiFive P870, Ventana Veyron V2 hay ARM Neoverse V3 / Apple M-series 8–10 wide) với **ROB sâu 300–600 mục** để che giấu độ trễ DRAM và khai thác song song mức lệnh (**ILP**). Tuy nhiên, phần cứng kiểm tra độ phụ thuộc giữa các lệnh trong hàng đợi Issue Queue mở rộng theo hàm bậc hai $O(W^2)$ khiến việc mở rộng OoO vượt quá 10-wide bị suy giảm hiệu suất trên mỗi watt điện nặng nề. Vì vậy, muốn bứt phá hiệu năng cho tính toán ma trận, đồ họa và AI, kiến trúc máy tính chuyển trọng tâm từ **ILP** sang **DLP (Data-Level Parallelism)** qua phần mở rộng **RISC-V Vector (`RVV 1.0`)**.

---

## 2. Hệ sinh thái Mở rộng RISC-V (`RV64GC` + `Bitmanip/Crypto`) & Vector `RVV 1.0`

### Lớp 1 — Bài toán & Trực giác thực tế

Trong thế giới x86-64 truyền thống (như đã thấy ở `agner-optimizing-assembly` Ch.06), cứ mỗi vài năm Intel/AMD lại phải đẻ ra một tập thanh ghi và bộ lệnh SIMD mới rộng hơn: **MMX (64-bit) $\to$ SSE (128-bit) $\to$ AVX2 (256-bit) $\to$ AVX-512 (512-bit)**. Mỗi lần phần cứng tăng gấp đôi độ rộng vector, hàng tỷ dòng mã nhị phân cũ *không tự chạy nhanh gấp đôi được* — lập trình viên buộc phải viết lại mã bằng intrinsics mới, biên dịch lại ra nhiều phiên bản nhị phân rồi chèn logic CPU Dispatching lúc khởi động, kèm hàng đống mã phụ xử lý phần đuôi mảng (*tail loop*) khi kích thước mảng không chia hết cho độ rộng vector!

**RISC-V Vector Extension (`RVV 1.0`)** giải quyết triệt để căn bệnh lịch sử đó bằng triết lý **Vector-Length Agnosticism (VLA — Độc lập Độ dài Vector)**.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

#### Tổng quan Hồ sơ `RV64GC` + `Bitmanip` + `Crypto`

Trước khi mổ xẻ `RVV 1.0`, hãy điểm nhanh các mô-đun cốt lõi hợp thành tập lệnh ứng dụng chuẩn **RVA23** năm 2026:
- **`RV64GC`:** Gồm `I` (số nguyên nền tảng), `M` (nhân/chia phần cứng `mul`, `mulh`, `div`), `A` (nguyên tử `lr`/`sc` và `amoswap`/`amoadd` hỗ trợ `.aq/.rl`), `F` & `D` (IEEE 754 đơn/kép kèm `fmadd`), `C` (nén 16-bit), `Zicsr` & `Zifencei`.
- **`Bitmanip` (`Zba`, `Zbb`, `Zbs`):** Bổ sung các lệnh xử lý bit và tính địa chỉ siêu tốc thường bị thiếu trong RV64I tối giản: `sh1add/sh2add/sh3add` (cộng kèm dịch trái `rs1 << 3 + rs2` trong đúng 1 lệnh thay vì `slli` + `add` cho phép đánh chỉ mục mảng `a[i]`!), `clz`/`ctz`/`cpop` (đếm bit 0 đầu/cuối và số bit 1), `rol`/`ror` (xoay bit), `bset`/`bext` (thao tác từng bit lẻ).
- **`Scalar Crypto` (`Zk*`):** Tăng tốc phần cứng trực tiếp cho AES (`aes64es`), SHA-256/512 và SM3/SM4 trên các thanh ghi tiêu chuẩn `x0–x31` với thời gian thực thi hằng số (*constant-time*) chống tấn công kênh kề định thời.

#### Cách mạng Vector Bất biến Độ dài `RVV 1.0`

:::concept Giải phẫu Kỹ thuật: Cơ chế Gộp nhóm Thanh ghi (`LMUL`) & Cấu hình Động `vsetvli`
Trong `RVV 1.0`, phần cứng tách rạch ròi ba tham số cấu hình tại thanh ghi trạng thái vector `vtype`:
1. **`VLEN` (Hằng số silicon cố định của từng con chip):** Độ rộng bit của một thanh ghi vector `v0..v31` (ví dụ `128`, `256`, `512` hoặc `1024` bit). Lập trình viên không mã hóa cứng `VLEN` vào lệnh máy.
2. **`SEW` (Selected Element Width):** Độ rộng mỗi phần tử dữ liệu đang tính (`e8`, `e16`, `e32`, `e64`).
3. **`LMUL` (Vector Register Group Multiplier):** Hệ số gộp nhóm `m1`, `m2`, `m4`, `m8` (hoặc phân đoạn `mf2`, `mf4`, `mf8`). Với `LMUL = m4`, bốn thanh ghi vật lý `v0..v3` ghép nối thành một thanh ghi vector logic duy nhất, nâng số phần tử tối đa mỗi lần thực thi lên $\text{VLMAX} = \frac{\text{VLEN} \times \text{LMUL}}{\text{SEW}}$.

Mỗi vòng lặp vector bắt đầu bằng lệnh `vsetvli rd, rs1, vtypei` (truyền số phần tử còn lại vào `rs1`), phần cứng tự tính `vl = min(rs1, VLMAX)` và trả về `rd`, đồng thời vô hiệu hóa tự động các phần tử vượt quá `vl` và hỗ trợ mặt nạ từng làn qua thanh ghi `v0.t`.
:::

Trong `RVV 1.0`, CPU có **32 thanh ghi vector `v0`–`v31`**, mỗi thanh ghi rộng **`VLEN` bit** (tùy con chip phần cứng: chip IoT dùng `VLEN = 128`, máy chủ AI dùng `VLEN = 512` hoặc `1024`). Điểm thần kỳ nằm ở chỗ: **mã máy hợp ngữ KHÔNG BAO GIỜ ghi cứng con số `VLEN` vào tập lệnh!**

Thay vào đó, vòng lặp vector dùng một lệnh cấu hình động tên là **`vsetvli rd, rs1, vtypei`**:
- Chương trình truyền vào `rs1` = **tổng số phần tử còn lại của mảng (`AVL`)** cần xử lý (ví dụ `n = 1003` phần tử `float32`).
- Truyền vào `vtypei` hai tham số kiểu dữ liệu: **`SEW`** (độ rộng phần tử: `e8`, `e16`, `e32`, `e64`) và **`LMUL`** (hệ số gộp nhóm thanh ghi vector: `m1`, `m2`, `m4`, `m8` cho phép gộp tối đa 8 thanh ghi vector liên tiếp thành một thanh ghi logic siêu dài để tăng thông lượng!).
- Phần cứng tự kiểm tra độ rộng `VLEN` vật lý của chính mình lúc chạy và **trả về `rd = vl` (Vector Length)** — số lượng phần tử sẽ xử lý ở lượt này (`vl = min(AVL, VLMAX)`), đồng thời đặt tự động thanh ghi CSR `vl`!

```riscv
# Hàm SAXPY trong RVV 1.0: y[i] = a * x[i] + y[i] (void saxpy(size_t n, float a, float *x, float *y))
# a0 = n (AVL), fa0 = a, a1 = x, a2 = y
# ĐỘC LẬP HOÀN TOÀN VỚI VLEN (chạy mượt trên chip 128-bit lẫn 1024-bit, KHÔNG CẦN TAIL LOOP!)
saxpy_rvv:
    beqz a0, .done
.loop:
    vsetvli t0, a0, e32, m4, ta, ma  # Xin xử lý tối đa phần tử float32 (e32), gộp 4 thanh ghi (m4)
                                     # Phần cứng trả số phần tử thực tế lượt này vào t0 (= vl)
    vle32.v v0, (a1)                 # Nạp t0 phần tử từ x[] vào nhóm thanh ghi v0..v3
    vle32.v v4, (a2)                 # Nạp t0 phần tử từ y[] vào nhóm thanh ghi v4..v7
    vfmacc.vf v4, fa0, v0            # Fused Multiply-Accumulate: v4[k] = fa0 * v0[k] + v4[k]
    vse32.v v4, (a2)                 # Ghi t0 phần tử kết quả ra y[]

    sub  a0, a0, t0                  # Giảm số phần tử còn lại: n -= vl
    slli t1, t0, 2                   # Số byte vừa xử lý = vl * 4 (sizeof(float))
    add  a1, a1, t1                  # Tiến con trỏ x
    add  a2, a2, t1                  # Tiến con trỏ y
    bnez a0, .loop                   # Lặp lại cho đến khi hết phần tử (tự xử lý luôn phần đuôi!)
.done:
    ret
```

Hãy chiêm ngưỡng vẻ đẹp của 10 dòng hợp ngữ trên bằng một phép tính thực tế với `n = 100` (`float32`):
- **Trên chip giá rẻ `VLEN = 128 bit` (nhóm `m4` $\implies 4 \times 128 = 512$ bit = tối đa 16 float/lượt):** Lượt 1–6 xử lý `vl = 16` phần tử/lượt (96 phần tử), lượt 7 `vsetvli` tự đặt `vl = 4` để dọn sạch đúng 4 phần tử cuối mà **không bao giờ đọc/ghi lố ra ngoài mảng**!
- **Mang ĐÚNG FILE NHỊ PHÂN ĐÓ lên máy chủ AI `VLEN = 1024 bit` (nhóm `m4` $\implies 4096$ bit = tối đa 128 float/lượt):** Ngay ở lượt 1, `vsetvli` thấy `n = 100 <= 128` nên đặt `vl = 100` và giải quyết xong toàn bộ mảng trong **duy nhất 1 vòng lặp**, không cần biên dịch lại một bit nào!

#### So sánh Kiến trúc SIMD Cố định vs RVV 1.0 VLA

| Tiêu chí Kỹ thuật | Fixed-Width SIMD (`SSE` / `AVX2` / `AVX-512`) | `RVV 1.0` (Vector-Length Agnostic) |
| :--- | :--- | :--- |
| **Kích thước Thanh ghi** | Cứng trong tên lệnh (`xmm`=128b, `ymm`=256b, `zmm`=512b) | Ẩn hoàn toàn (`VLEN` chỉ biết lúc chạy qua `vsetvli`) |
| **Khả năng di động Nhị phân** | Đổi thế hệ chip rộng hơn phải biên dịch lại / viết code dispatch | **1 file nhị phân duy nhất** chạy nhanh tỉ lệ thuận trên mọi `VLEN` |
| **Xử lý Phần đuôi Mảng (*Tail*)** | Phải viết thêm nhánh vô hướng (*scalar tail loop*) hoặc mặt nạ thủ công | Tự động 100% qua thanh ghi `vl` ngay trong cùng vòng lặp |
| **Gộp Thanh ghi (`LMUL`)** | Không có (cố định từng thanh ghi, dễ thiếu thanh ghi hoặc code phình) | `m1/m2/m4/m8` tăng cường độ tính toán và ẩn độ trễ tải bộ nhớ |
| **Phạt chuyển trạng thái** | Từng dính phạt chuyển đổi `SSE <-> AVX` (`VZEROUPPER`) | Không tồn tại phạt chuyển chế độ |

---

## 3. Hệ sinh thái Silicon 2026: Lõi RISC-V Mở, Chiplets UCIe & Tăng tốc AI/NPU

### Lớp 1 — Bài toán & Trực giác thực tế

Suốt bốn thập kỷ, định luật Moore giúp các hãng làm những con chip nguyên khối (*Monolithic Die*) ngày càng to và chứa nhiều lõi hơn trên cùng một miếng silicon. Nhưng tới tiến trình 3 nm – 2 nm năm 2026, mặt nạ quang khắc đạt trần kích thước (~858 mm²), tỷ lệ phế phẩm (*Defect Density*) trên một miếng silicon khổng lồ tăng vọt khiến giá thành trở nên phi lý — chỉ cần một hạt bụi siêu nhỏ rơi trúng một góc là phải vứt bỏ cả con chip đắt tiền! Ngành bán dẫn năm 2026 đã chuyển hướng sang **Kiến trúc Chiplet đóng gói tiên tiến (UCIe)** kết hợp làn sóng **Silicon RISC-V mở và Bộ tăng tốc AI/NPU**.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

1. **Từ Chip Nguyên khối sang Chiplet & Chuẩn Kết nối Die-to-Die `UCIe`:**
   Thay vì đúc cả CPU, L3 Cache, bộ điều khiển PCIe/DDR5 và NPU trên cùng một tấm die 3 nm cực đắt đỏ, nhà sản xuất chia nhỏ thành các mảnh (**Chiplets**) tối ưu cho từng tiến trình:
   - Các chiplet tính toán CPU / NPU dùng tiến trình đắt nhất (3 nm / 2 nm) với diện tích nhỏ để tỷ lệ sống (*Yield*) đạt >85%.
   - Chiplet I/O và điều khiển bộ nhớ SRAM/PCIe dùng tiến trình cũ rẻ hơn (6 nm / 12 nm) vì mạch analog/I/O hầu như không thu nhỏ được.
   - Các chiplet được đặt cạnh nhau trên bộ ghép trung gian (*Silicon Interposer* hoặc cầu *EMIB*) và giao tiếp xuyên suốt qua chuẩn mở **UCIe (Universal Chiplet Interconnect Express)**: hàng nghìn đường mạch siêu nhỏ mật độ cực cao với độ trễ dưới 2 ns và mức tiêu thụ năng lượng dưới **0.25–0.5 pJ/bit** — biến nhiều mảnh chiplet rời rạc thành một hệ thống nhất quán Cache (hỗ trợ giao thức nhất quán `CXL.cache` / `CHI` qua UCIe) mà phần mềm nhìn vào như một chip thống nhất.

```text
Kiến trúc Gói SiP Chiplet Hiện đại 2026 (2.5D / 3D Packaging + UCIe + HBM3e):

   +-------------+     UCIe     +--------------------+     UCIe     +-------------+
   |   HBM3e     |◄════════════►| Compute Chiplet 0  |◄════════════►| Compute     |
   | High-BW Mem |  (Sub-2ns,   | (8x RV64GCV OoO +  |  (Coherent   | Chiplet 1   |
   |  (TB/s)     |  <0.5pJ/bit) |  Matrix NPU Array) |   NoC Mesh)  | (AI / RVV)  |
   +-------------+              +---------+----------+              +------+------+
                                          ▲                                ▲
                                          └──────────┬─────────────────────┘
                                                     ▼ (UCIe Die-to-Die)
                                      +-----------------------------+
                                      | I/O & Memory Die (6nm/12nm) |
                                      |  PCIe Gen6 · DDR5 · NIC     |
                                      +-----------------------------+
```

2. **Bộ tăng tốc AI/NPU & Mảng Tâm thu (Systolic Arrays) song hành cùng RISC-V:**
   Ngay cả `RVV 1.0` cũng được sinh ra cho phép tính vector 1D; còn tác vụ cốt lõi của Transformer/LLM năm 2026 là phép nhân ma trận dày đặc (**GEMM** — $C = A \times B$). Để đạt hàng trăm nghìn tỷ phép tính mỗi giây (TOPS), các **NPU (Neural Processing Units)** hiện đại tích hợp **Mảng Tâm thu (Systolic Array)** gồm hàng nghìn bộ MAC `FP16/BF16/FP8` (thực hiện FMA từ Chương 1!) truyền dữ liệu trực tiếp từ ô này sang ô kề bên theo từng nhịp xung nhịp mà không phải đọc/ghi vào thanh ghi trung tâm ở mỗi phép nhân (tái sử dụng dữ liệu cực đại, giảm triệt để truy cập SRAM). Trong rất nhiều hệ thống AI năm 2026, chính các lõi RISC-V nhỏ gọn hoặc lõi OoO RV64GCV đóng vai trò bộ điều phối (*Control Plane* + nạp DMA + xử lý các toán tử phi tuyến như Softmax/LayerNorm qua `RVV 1.0`) điều khiển dàn Systolic Array hoặc chiplet HBM3e kề bên.

3. **Silicon RISC-V Thực chiến năm 2026:**
   Từ chỗ chỉ là tập lệnh giảng dạy ở đại học và vi điều khiển nhúng giá rẻ, đến năm 2026 RISC-V đã bước vào kỷ nguyên thương mại trưởng thành nhờ hồ sơ chuẩn **RVA23**: các dòng lõi Out-of-Order thương mại hiệu năng cao (như **SiFive Performance P870**, **Ventana Veyron V2**, các chip 8–64 lõi từ **SpacemiT**, **Sophgo**, **Tenstorrent Ascalon**) đạt thông lượng tương đương ARM Cortex-A720/X-series và Neoverse, chạy nguyên bản Linux Debian/Ubuntu, trình biên dịch `gcc`/`llvm`, Docker và là nền tảng tiêu chuẩn giảng dạy hệ điều hành như **`xv6-os`**.

### Lớp 3 — Đánh giá 2026 & Trade-offs

:::modern2026 Đánh giá Toàn cục 2026: Lợi thế Mở vs Thách thức Phần mềm của RISC-V | status=evolved
**Điểm thắng tuyệt đối năm 2026:**
- **Tính Mở & Tự chủ Thiết kế:** Không phí bản quyền kiến trúc đắt đỏ, tự do gắn phần mở rộng tùy biến (NPU/Crypto/ISP) ngay vào đường ống CPU mà vẫn dùng chung chuỗi công cụ chuẩn.
- **Sự sạch sẽ của Tập lệnh:** Không mang gánh nặng di sản 40 năm như x86-64 (16-bit real mode, mã hóa prefix dài tới 15 byte), giúp tối ưu mạnh cho giáo dục, nghiên cứu bảo mật và vi kiến trúc tự chủ.

**Những thách thức vẫn tồn tại:**
- **Độ chín Hệ sinh thái Nhị phân:** Mặc dù `RVA23` đã chốt chuẩn cho Linux server/desktop, phần mềm đóng gói thương mại x86-64 và ARM64 (đặc biệt game, driver đồ họa rời và phần mềm desktop chuyên dụng) vẫn chiếm ưu thế áp đảo về độ phủ cài đặt sẵn.
- **Khoảng cách Độ trễ Tối ưu hóa Biến thể Vi kiến trúc:** Các trình biên dịch LLVM/GCC cho ARM64 và x86-64 đã được tinh chỉnh hàng chục năm; hiệu năng trên mỗi watt của một số chip RISC-V thương mại vẫn đang thu hẹp dần khoảng cách với Apple M-series hay AMD Zen 5.
:::

---

## Tổng kết Chương 6 & Toàn bộ Cuốn sách

Hành trình từ một dòng C đơn giản `a[i] = b + c;` đến đây đã khép lại trọn vẹn một vòng tròn kiến trúc máy tính hiện đại:
1. Ở tầng đáy (**Ch.01**), số nguyên âm bù 2, số thực IEEE 754 và mạch cộng Carry-Lookahead chạy trong ngân sách `Setup/Hold Time` biến điện áp thành giá trị số học chính xác.
2. Ở tầng hợp đồng ISA (**Ch.02**), RISC-V RV64I chuẩn hóa 32 thanh ghi, 6 khuôn mẫu lệnh 32-bit, ABI 16-byte, lệnh nén RVC và 3 vòng đặc quyền `M/S/U` cùng `CSR`.
3. Ở tầng đường ống lõi (**Ch.03**), `IF-ID-EX-MEM-WB` nâng thông lượng lên 1 lệnh/chu kỳ nhờ đường nối tắt Forwarding, chấp nhận bong bóng 1 chu kỳ Load-Use và tăng tốc rẽ nhánh bằng TAGE/BTB trong khi đề phòng rò rỉ Spectre.
4. Ở tầng bộ nhớ (**Ch.04**), cấu trúc `Tag | Set Index | Byte Offset`, Set-Associative, Write-Back và VIPT 4 KiB/way vượt qua bức tường độ trễ DRAM.
5. Ở tầng đa lõi & bộ nhớ ảo (**Ch.05**), MESI giữ nhất quán từng Cache Line 64B (tránh False Sharing bằng `alignas(64)`), RVWMO điều phối thứ tự bằng `fence`, còn TLB + ASID + Sv39 Hardware PTW (+ Huge Pages) bảo vệ ảo hóa bộ nhớ với chi phí tối thiểu.
6. Và ở tầng đỉnh (**Ch.06**), thuật toán Tomasulo/ROB kết hợp cùng vector bất biến độ dài `RVV 1.0`, chiplet `UCIe` và mảng NPU mở ra kỷ nguyên phần cứng mở năm 2026.

Từ nền tảng vững chắc này, hai cánh cửa lớn tiếp theo trong thư viện đang chờ bạn mở ra: đọc **`xv6-os`** để tự tay viết nhân hệ điều hành RISC-V vận hành trên chính chế độ `S-mode`, bảng trang `Sv39` và khóa `amoswap` vừa học; hoặc đọc **`agner-optimizing-assembly`** để đi sâu vào nghệ thuật ép từng chu kỳ OoO và SIMD trên phần cứng x86-64.
