# Chương 3: Bộ xử lý Đường ống 5 Tầng, Xung đột Pipeline & Dự đoán Rẽ nhánh

Nếu chạy từng lệnh một từ đầu đến cuối trong một chu kỳ xung nhịp khổng lồ (*Single-Cycle Processor*), xung nhịp toàn CPU sẽ bị kéo chậm theo đúng lệnh ì ạch nhất — lệnh `ld` vừa đọc bộ nhớ lệnh, giải mã, tính địa chỉ, tra Cache dữ liệu rồi ghi lại thanh ghi. Giải pháp vĩ đại nhất của kiến trúc máy tính cổ điển là **Đường ống hóa (Pipelining)**: chẻ hành trình thực thi thành 5 công đoạn ngắn đều nhau (**`IF → ID → EX → MEM → WB`**) để gối đầu nhiều lệnh chạy song song như một dây chuyền lắp ráp ô tô. Tuy nhiên, dây chuyền chạy càng nhanh thì càng dễ va chạm: hai lệnh liên tiếp tranh nhau thanh ghi chưa tính xong (**Data Hazard**), hoặc gặp lệnh rẽ nhánh `beq` chưa biết đi ngả nào (**Control Hazard**). Chương này giải phẫu chi tiết cơ chế từng thanh ghi đường ống, đường nối tắt **Forwarding**, bong bóng **Load-Use Stall**, và các bộ dự đoán rẽ nhánh từ **2-bit Counter đến TAGE** cùng mặt tối bảo mật **Spectre**.

---

## 1. Từ Single-Cycle đến Đường ống 5 Tầng (`IF → ID → EX → MEM → WB`)

### Lớp 1 — Bài toán & Trực giác thực tế

Hãy hình dung một tiệm giặt là gồm 4 công đoạn: Giặt (30 phút), Sấy (30 phút), Gấp (30 phút), Xếp tủ (30 phút). Nếu làm tuần tự (*Single-Cycle*), 1 mẻ quần áo mất 2 giờ, và 4 mẻ tốn tròn 8 giờ dù máy sấy và bàn gấp bỏ không tới 75% thời gian! Nếu chuyển sang dây chuyền (*Pipelining*), ngay khi mẻ 1 sang máy Sấy thì mẻ 2 vào máy Giặt: thời gian giặt xong **1 mẻ riêng lẻ (Latency)** vẫn là 2 giờ, nhưng cứ **mỗi 30 phút (Cycle Time)** lại có 1 mẻ hoàn tất — **thông lượng (Throughput)** tăng gần gấp 4 lần!

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Giả sử độ trễ từng khối phần cứng bên trong CPU RV64I là: Đọc I-Cache (`IF = 200 ps`), Đọc Register File & Giải mã (`ID = 100 ps`), Tính ALU (`EX = 200 ps`), Đọc/Ghi D-Cache (`MEM = 200 ps`), và Ghi Register File (`WB = 100 ps`).

- **Mô hình Đơn chu kỳ (Single-Cycle):** Chu kỳ bắt buộc phải bằng tổng độ trễ dài nhất của lệnh `ld`: $T_{\text{clk}} = 200 + 100 + 200 + 200 + 100 = 800\text{ ps}$ ($F_{\max} = 1.25\text{ GHz}$), $\text{CPI} = 1$. Thời gian chạy 1 lệnh là $800\text{ ps}$.
- **Mô hình Đa chu kỳ (Multi-Cycle):** Tách mỗi công đoạn thành một bước đồng hồ dài theo tầng chậm nhất $T_{\text{clk}} = 200\text{ ps}$ ($5.0\text{ GHz}$), nhưng chỉ chạy từng lệnh một nên lệnh `ld` tốn 5 chu kỳ, lệnh ALU tốn 4 chu kỳ ($\text{CPI}_{\text{avg}} \approx 4.2 \implies 840\text{ ps/lệnh}$, thông lượng thậm chí không tăng!).
- **Mô hình Đường ống 5 tầng (5-Stage Pipeline):** Giữ chu kỳ đồng hồ theo tầng chậm nhất $T_{\text{clk}} = 200\text{ ps}$ (bỏ qua $t_{\text{su}}/t_{\text{cq}}$ thanh ghi để dễ tính, thực tế cộng thêm $\sim 30\text{ ps}$) VÀ cho phép 5 lệnh khác nhau nằm đồng thời ở 5 tầng. Khi đường ống đã đầy (*steady state*), cứ mỗi chu kỳ $200\text{ ps}$ lại có 1 lệnh hoàn thành ($\text{CPI}_{\text{ideal}} = 1.0$) — **tăng tốc gấp $\approx 4\times$** so với Single-Cycle!

Để giữ thông tin của tối đa 5 lệnh không bị lẫn lộn sang nhau giữa các tầng, kiến trúc sư đặt **4 thanh ghi đường ống (Pipeline Registers)** đóng vai trò tường ngăn đồng bộ theo cạnh lên xung nhịp:

```text
+-----+   +-------+   +-----+   +-------+   +-----+   +--------+   +-----+   +--------+   +-----+
|  IF |-->| IF/ID |-->|  ID |-->| ID/EX |-->|  EX |-->| EX/MEM |-->| MEM |-->| MEM/WB |-->|  WB |
|I-Mem|   | PC+4  |   | Reg |   | rs1,2 |   | ALU |   | ALUOut |   |D-Mem|   | MemOut |   |Write|
| PC  |   | Inst  |   | Dec |   | imm,rd|   | Br  |   | WriteD |   |     |   | ALUOut |   | Reg |
+-----+   +-------+   +-----+   +-------+   +-----+   +--------+   +-----+   +--------+   +-----+
   ▲                                           │           │          │           │          │
   └─────────── Branch Target / Flush ─────────┘           └─Forward──┴──Forward──┴──────────┘
```

Vai trò dữ liệu chảy qua 4 thanh ghi trung gian:
1. **`IF/ID` (~96 bit):** Chứa địa chỉ `PC` (hoặc `PC + 4`) của lệnh vừa nạp và từ lệnh 32-bit từ `I-Cache`.
2. **`ID/EX` (~280 bit):** Chứa giá trị đọc ra từ `rs1`, `rs2`, hằng số `imm` đã mở rộng dấu 64-bit, `PC`, mã thanh ghi `rs1`/`rs2`/`rd`, và các bit tín hiệu điều khiển cho tầng `EX`, `MEM`, `WB` (`RegWrite`, `MemRead`, `MemWrite`, `ALUSrc`, `MemToReg`, `Branch`).
3. **`EX/MEM` (~200 bit):** Chứa kết quả đầu ra 64-bit của ALU, địa chỉ đích rẽ nhánh, giá trị dữ liệu chuẩn bị ghi (cho lệnh `sd`), số hiệu `rd`, và các bit điều khiển còn lại cho `MEM`, `WB`.
4. **`MEM/WB` (~135 bit):** Chứa dữ liệu 64-bit vừa đọc từ D-Cache (nếu là `ld`), kết quả ALU chuyển tiếp qua từ `EX/MEM`, số hiệu `rd`, và 2 bit điều khiển `RegWrite`, `MemToReg`.

**Xung đột Cấu trúc (Structural Hazards):** Xảy ra khi hai lệnh ở hai tầng khác nhau cùng đòi dùng chung một khối phần cứng trong cùng một chu kỳ. Đường ống 5 tầng RV64I hóa giải triệt để xung đột này bằng hai thiết kế chuẩn:
1. **Kiến trúc Harvard tách biệt L1i và L1d Cache:** Tầng `IF` đọc từ **Instruction Cache (`L1i`)** cùng lúc tầng `MEM` đọc/ghi vào **Data Cache (`L1d`)**, không bao giờ tranh chấp cổng đọc bộ nhớ.
2. **Kỹ thuật Ghi-trước-Đọc-sau nửa chu kỳ (Half-Cycle Register Write/Read):** Ở cùng một chu kỳ, lệnh thứ 1 đang ở tầng `WB` muốn ghi kết quả vào thanh ghi `x10`, trong khi lệnh thứ 4 đang ở tầng `ID` lại đọc `x10`. Phần cứng thiết kế Register File ghi dữ liệu vào **nửa đầu chu kỳ (cạnh xuống hoặc đầu pha)** và đọc dữ liệu ra ở **nửa sau chu kỳ**, nhờ vậy lệnh ở tầng `ID` đọc được ngay giá trị mới nhất mà không tốn chu kỳ chờ!

### Lớp 3 — Đánh giá 2026 & Trade-offs

Tại sao các CPU thương mại năm 2026 không chia đường ống sâu tới 50 hay 100 tầng để đẩy xung nhịp lên 15 GHz? Bài học lịch sử đau đớn từ Pentium 4 (Prescott 31 tầng) đã chứng minh ngưỡng gãy: đường ống càng sâu, **chi phí điện năng và diện tích của chính các thanh ghi D-FF trung gian** ($t_{\text{cq}} + t_{\text{su}}$) càng chiếm tỷ trọng lớn trong chu kỳ, trong khi hình phạt mỗi lần rẽ nhánh đoán sai hoặc Cache Miss lại nhân lên gấp bội. Vì thế, các lõi hiệu năng cao năm 2026 giữ độ sâu đường ống ở "điểm ngọt" khoảng **12–16 tầng** (trong khi vi điều khiển nhúng đơn giản vẫn bám sát **3–5 tầng In-Order**).

---

## 2. Xung đột Dữ liệu (Data Hazards), Forwarding & Bong bóng Load-Use

### Lớp 1 — Bài toán & Trực giác thực tế

Trong một chương trình thực tế, các lệnh không đứng rời rạc mà phụ thuộc chặt chẽ vào nhau: lệnh sau lấy kết quả của lệnh trước làm đầu vào (`RAW — Read-After-Write`). Nếu lệnh cộng `add a0, a1, a2` mới vừa tính xong giá trị `a0` tại cuối tầng `EX` (nhưng phải đi qua `MEM` và tới tận `WB` mới ghi vào Register File), thì lệnh ngay kế sau `sub a3, a0, a4` bước vào tầng `EX` sẽ đọc nhầm giá trị cũ rích của `a0`! Chờ đợi thụ động (*Stall*) sẽ phá tan hiệu năng pipeline; giải pháp thông minh hơn là **nối dây tắt (Forwarding / Bypassing)** đưa thẳng kết quả từ đầu ra ALU quay ngược lại đầu vào ALU của lệnh sau.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Có 3 dạng phụ thuộc dữ liệu về mặt lý thuyết:
- **RAW (*Read-After-Write* — True Dependency):** Lệnh sau đọc thanh ghi mà lệnh trước ghi. Đây là phụ thuộc thật duy nhất tồn tại trong đường ống 5 tầng In-Order.
- **WAR (*Write-After-Read* — Anti-dependency) & WAW (*Write-After-Write* — Output Dependency):** Chỉ là phụ thuộc giả do tái sử dụng tên thanh ghi; đường ống 5 tầng In-Order không bao giờ dính WAR/WAW vì mọi lệnh đều đọc ở `ID` và ghi ở `WB` đúng thứ tự (chỉ khi sang bộ xử lý OoO ở Chương 6 mới cần Register Renaming để gỡ WAR/WAW).

:::concept Giải phẫu Kỹ thuật: Bộ Chuyển tiếp (Forwarding Unit) & Bong bóng Load-Use 1 Chu kỳ
Mạch **Forwarding Unit** nằm ở tầng `EX`, so sánh số hiệu thanh ghi nguồn của lệnh hiện tại (`ID/EX.rs1`, `ID/EX.rs2`) với thanh ghi đích của hai lệnh đi trước đang nằm ở `EX/MEM` và `MEM/WB` (điều kiện: `RegWrite == 1` và `rd != x0`):

1. **Ưu tiên 1 — Chuyển tiếp từ `EX/MEM` (`ForwardA/B = 10`):**
   Nếu `EX/MEM.RegWrite && EX/MEM.rd != 0 && EX/MEM.rd == ID/EX.rs1`, bộ MUX đầu vào ALU kéo thẳng dây từ `EX/MEM.ALUOut` vào cổng A của ALU. (Ví dụ: `add t0, a1, a2` ngay trước `sub t1, t0, a3` -> **0 chu kỳ stall!**).
2. **Ưu tiên 2 — Chuyển tiếp từ `MEM/WB` (`ForwardA/B = 01`):**
   Nếu điều kiện 1 không xảy ra, nhưng `MEM/WB.RegWrite && MEM/WB.rd != 0 && MEM/WB.rd == ID/EX.rs1`, bộ MUX kéo dây từ đầu ra `MEM/WB` (kết quả vừa lấy từ D-Cache hoặc ALU 2 nhịp trước) vào ALU. Quy tắc ưu tiên 1 trước 2 cực kỳ quan trọng khi hai lệnh liên tiếp đều ghi vào cùng một thanh ghi `rd` (*Double Data Hazard*): lệnh sau phải nhận giá trị mới nhất từ `EX/MEM`, không được lấy giá trị cũ hơn từ `MEM/WB`!
3. **Ngoại lệ Bất khả kháng — Load-Use Hazard (`1-cycle Bubble`):**
   Xét cặp lệnh:
   `[1] ld  t0, 0(a0)`
   `[2] add t1, t0, a1`
   Tại chu kỳ $T$, lệnh `[1]` đang ở `EX` (chỉ mới tính địa chỉ `a0 + 0`, CHƯA đọc D-Cache!), còn lệnh `[2]` ở `ID`. Đến chu kỳ $T+1$, lệnh `[1]` mới bước vào `MEM` để đọc D-Cache (dữ liệu `t0` chỉ xuất hiện ở **cuối** chu kỳ $T+1$ tại `MEM/WB`), nhưng ngay đầu chu kỳ $T+1$ lệnh `[2]` đã bước vào `EX` đòi `t0`! Không thể gửi dữ liệu ngược thời gian về quá khứ!
   **Đơn vị Phát hiện Xung đột (Hazard Detection Unit)** tại tầng `ID` kiểm tra:
   `if (ID/EX.MemRead && (ID/EX.rd == IF/ID.rs1 || ID/EX.rd == IF/ID.rs2))`
   Khi khớp, phần cứng buộc thực hiện **3 thao tác đồng thời**:
   - Đóng băng thanh ghi `PC` (`PCWrite = 0`) để không nạp lệnh mới.
   - Đóng băng thanh ghi `IF/ID` (`IF/IDWrite = 0`) để giữ nguyên lệnh `[2]` ở tầng `ID` thêm 1 nhịp.
   - Xóa các bit điều khiển ghi xuống `0` khi đẩy vào `ID/EX` (`RegWrite = 0, MemWrite = 0`), biến chu kỳ đó tại tầng `EX` thành một lệnh **`NOP` (bong bóng phần cứng)**. Sau 1 chu kỳ stall đó, lệnh `[1]` sang `WB` và chuyển tiếp ngược từ `MEM/WB -> EX` cho lệnh `[2]` chạy trơn tru!
:::

Hãy theo dõi bảng vết chu kỳ cho một chuỗi 4 lệnh RV64I điển hình (trong đó có cả **Load-Use Stall** lẫn **EX-to-EX Forwarding**) khi bật Forwarding so với khi tắt Forwarding (chỉ Stall):

```text
Chuỗi lệnh RV64I:
  I1: ld   t0, 0(a0)      # Đọc 8 byte tại [a0] vào t0
  I2: add  t1, t0, a1     # Load-Use Hazard với I1 (phụ thuộc t0)!
  I3: sub  t2, t1, a2     # ALU-to-ALU Hazard với I2 (phụ thuộc t1)!
  I4: sd   t2, 8(a0)      # Lưu t2 vào [a0+8] (phụ thuộc t2 từ I3)

[Chế độ 1: Có Forwarding (Bypassing ON)] — Tổng = 9 chu kỳ (CPI = 9/4 = 2.25; trừ 4 nhịp fill còn 5 nhịp hiệu dụng)
Chu kỳ:   C1   C2   C3   C4   C5   C6   C7   C8   C9
I1 (ld) : IF | ID | EX | MEM| WB
I2 (add):      IF | ID | ** | EX | MEM| WB     (** = 1 chu kỳ Bong bóng Load-Use! Nhận t0 từ MEM/WB->EX ở C5)
I3 (sub):           IF | -- | ID | EX | MEM| WB  (-- = giữ ở IF/ID; Nhận t1 từ EX/MEM->EX ở C6!)
I4 (sd) :                -- | IF | ID | EX | MEM| WB (Nhận t2 từ EX/MEM->MEM hoặc MEM/WB->EX ở C7!)

[Chế độ 2: Không có Forwarding (Stall-Only)] — Tổng = 13 chu kỳ!
Mỗi phụ thuộc RAW đều bắt buộc đợi lệnh trước hoàn tất WB ở nửa đầu chu kỳ trước khi lệnh sau giải mã xong ở ID:
I1 tốn C1..C5; I2 kẹt 2 chu kỳ ở ID (C3, C4) chờ I1 qua WB ở C5 mới bước vào EX ở C6;
I3 lại kẹt 2 chu kỳ chờ I2 qua WB; I4 lại kẹt tiếp -> Phí mất 4 chu kỳ vô ích so với có Forwarding!
```

Một mẹo tối ưu kinh điển của trình biên dịch (`gcc -O2` hoặc lập trình viên hợp ngữ) gọi là **Lập lịch Lệnh (Instruction Scheduling)**: nếu có một lệnh độc lập ở gần đó (ví dụ `addi a3, a3, 1`), trình biên dịch chỉ cần nhấc lệnh độc lập đó chèn vào giữa `ld t0, 0(a0)` và `add t1, t0, a1`, bong bóng 1 chu kỳ Load-Use hoàn toàn biến mất không tốn một đồng phần cứng nào!

### Lớp 3 — Đánh giá 2026 & Trade-offs

Forwarding trong đường ống 5 tầng rất rẻ về diện tích vì chỉ cần thêm 2 cặp MUX 3-to-1 và một khối so sánh địa chỉ thanh ghi 5-bit. Tuy nhiên, khi mở rộng lên máy nhiều đường ống song song (**Superscalar 4-wide / 8-wide**) ở năm 2026, mạng dây dẫn (*Bypass Network*) nối từ đầu ra của 6–8 đơn vị ALU về đầu vào của 6–8 đơn vị ALU khác tăng theo cấp số nhân $O(W^2)$ — trở thành một trong những khối dây đồng nóng nhất và chậm nhất trên bề mặt chip, đòi hỏi thiết kế chia cụm (*Clustered Microarchitecture*) hoặc đánh đổi thêm tầng đường ống Wakeup/Select.

---

## 3. Xung đột Điều khiển (Control Hazards), Dự đoán Rẽ nhánh & Bẫy Spectre

### Lớp 1 — Bài toán & Trực giác thực tế

Trong một chương trình thông thường, cứ trung bình 5–6 lệnh lại có một lệnh rẽ nhánh (`beq`, `bne`, `blt` cho vòng lặp hoặc câu lệnh `if/else`). Khác với xung đột dữ liệu có thể khắc phục bằng dây nối tắt Forwarding, ở thời điểm tầng `IF` cần biết địa chỉ lệnh kế tiếp để nạp trong chu kỳ sau, lệnh `beq` vừa mới lọt vào đường ống và **chưa ai biết điều kiện có thỏa mãn hay không**, thậm chí chưa giải mã xong địa chỉ đích! Nếu CPU cứ đứng chờ giải xong điều kiện rẽ nhánh ở tầng `EX` mới nạp lệnh tiếp theo, mỗi lần rẽ nhánh sẽ mất 2–3 chu kỳ chết đứng (*Control Stall*), kéo sụp hiệu năng tới 30%–50%.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Cách phần cứng giải quyết Control Hazard trải qua 3 bước tiến hóa:

1. **Tối ưu phần cứng giải quyết sớm & Phạt Xả (Flush Penalty):**
   Nếu quyết định rẽ nhánh nằm ở tầng `EX`, khi phát hiện lệnh `beq` thực sự nhảy (*Taken*), 2 lệnh đã lỡ nạp vào tầng `IF` và `ID` bị sai hướng và phải bị **xả sạch (Flush)** bằng cách biến chúng thành `NOP` (mất **2 chu kỳ phạt**). Nếu dời bộ so sánh `rs1 == rs2` và bộ cộng tính đích `PC + imm` lên ngay tầng `ID` (với giả định giá trị `rs1/rs2` không vừa mới bị lệnh ngay trước thay đổi), phạt rẽ nhánh rút xuống còn **1 chu kỳ**. Tuy nhiên với các đường ống hiện đại sâu 14–16 tầng, chờ đến khi tính xong điều kiện có thể mất tới 14–20 chu kỳ phạt — hoàn toàn không thể chấp nhận nếu thiếu dự đoán!

2. **Dự đoán Tĩnh (Static Branch Prediction):**
   - *Predict-Not-Taken:* Luôn giả định không nhảy, cứ nạp tiếp `PC + 4`. Nếu đúng mất 0 phạt; nếu nhảy thì xả đường ống.
   - *BTFNT (Backward-Taken, Forward-Not-Taken):* Dựa trên quy luật lập trình thực tế: các nhánh nhảy lùi (`offset < 0`) thường là quay lại đầu vòng lặp `for/while` (tỷ lệ nhảy ~90%), còn nhảy tiến (`offset > 0`) thường là nhánh kiểm tra lỗi `if (err)` (hiếm khi xảy ra).

3. **Dự đoán Động (Dynamic Branch Prediction — BHT, BTB, GShare & TAGE):**
   Phần cứng ghi nhớ hành vi lịch sử của từng lệnh rẽ nhánh ngay tại tầng `IF` qua hai bảng tra cứu tốc độ cao:
   - **BTB (Branch Target Buffer):** Một bộ nhớ đệm nhỏ đánh chỉ mục theo các bit thấp của `PC` (hoặc bảng kết hợp tag), lưu trực tiếp **địa chỉ đích nhảy** của lệnh nhánh đó. Nhờ BTB, ngay ở tầng `IF` (khi còn chưa giải mã lệnh!), CPU đã biết *nhảy đi đâu* mà không cần đợi tới `ID/EX`.
   - **BHT (Branch History Table) với Bộ đếm Bão hòa 2-bit (2-bit Saturating Counter):** Nếu dùng bộ đếm 1-bit, một vòng lặp chạy 100 lần sẽ đoán sai **tới 2 lần** ở cuối mỗi vòng lặp (sai ở lần thoát vòng thứ 100, rồi lật trạng thái sang "Không nhảy" khiến lần vào lại vòng lặp mới ở lượt 1 cũng đoán sai!). Bộ đếm **2-bit Saturating Counter** có 4 trạng thái (`00 = Strongly Not Taken`, `01 = Weakly Not Taken`, `10 = Weakly Taken`, `11 = Strongly Taken`): phải đoán sai **2 lần liên tiếp** mới đảo chiều dự đoán, giúp giữ vững dự đoán "Nhảy" ở đầu vòng lặp kế tiếp (chỉ sai đúng 1 lần lúc thoát vòng lặp!).

```text
Máy Trạng thái Bộ đếm Bão hòa 2-bit (2-bit Saturating Counter):

    [Taken]            [Taken]            [Taken]
  ┌─────────┐        ┌─────────┐        ┌─────────┐       ┌─────────┐
  │ 00: SN  ├───────►│ 01: WN  ├───────►│ 10: WT  ├──────►│ 11: ST  │
  │(Đoán NT)│◄───────┤(Đoán NT)│◄───────┤(Đoán T) │◄──────┤ (Đoán T)│
  └────┬────┘ [NT]   └─────────┘ [NT]   └─────────┘ [NT]  └────▲────┘
       │                                                       │
       └───[Not Taken] giữ nguyên ở 00           [Taken] giữ ──┘
```

   - **Bộ dự đoán Tương quan Toàn cục GShare:** Nhiều nhánh `if` không chỉ phụ thuộc vào lịch sử của riêng nó mà phụ thuộc kết quả các nhánh `if` đứng ngay trước đó! **GShare** dùng một thanh ghi dịch **GHR (Global History Register)** lưu kết quả T/NT của $k$ nhánh gần nhất, rồi tính chỉ số tra bảng PHT bằng phép **`PC[k+1:2] XOR GHR`**: nhờ phép XOR này, cùng một lệnh rẽ nhánh `if` nằm trong các ngữ cảnh gọi khác nhau sẽ ánh xạ vào các ô đếm 2-bit khác nhau, đẩy độ chính xác vượt mốc 92%–95%.

```text
Cấu trúc Bộ dự đoán Tương quan GShare (ví dụ k = 10 bit -> 1024 bộ đếm 2-bit):

  PC[11:2] (10 bit địa chỉ nhánh) ─────┐
                                       ├──► ( XOR ) ──► Index (10 bit) ──► [ PHT: 1024 x 2-bit Counter ]
  GHR[9:0] (Lịch sử 10 nhánh gần nhất)─┘                                          │
                                                                                  ▼
                                                                     Bit MSB = 1: Taken | 0: Not-Taken
```
   - **Trực giác TAGE (TAgged GEometric history length predictor):** Là đỉnh cao dự đoán rẽ nhánh trong CPU thương mại hiện nay (và sẽ được nhắc tiếp ở góc độ tối ưu hóa x86 trong `agner-optimizing-assembly` Ch.04). Thay vì chỉ dùng một độ dài lịch sử cố định $k$ như GShare, **TAGE** vận hành song song nhiều bảng tra cứu với chiều dài lịch sử toàn cục tăng theo cấp số nhân (ví dụ: 0, 4, 8, 16, 32, 64, 128, 256 nhánh!). Bảng có lịch sử dài nhất khớp thẻ (*Tag Hit*) sẽ giành quyền dự đoán — giúp bộ dự đoán nhận ra các chu kỳ lặp rất dài và phức tạp với độ chính xác đạt **97%–99%**.

```python
# file: branch_predictor_sim.py -> So sánh độ chính xác 1-bit vs 2-bit Saturating Counter trên vòng lặp lồng nhau
def sim_predictors(outer=10, inner=8):
    # Mô phỏng nhánh vòng lặp trong chạy (inner-1) lần Taken, lần cuối Not-Taken, lặp lại `outer` lần
    outcomes = ([1] * (inner - 1) + [0]) * outer
    st1, hit1 = 1, 0
    st2, hit2 = 2, 0 # Bắt đầu tại Weakly Taken (2)
    for actual in outcomes:
        hit1 += int(st1 == actual)
        st1 = actual

        pred2 = 1 if st2 >= 2 else 0
        hit2 += int(pred2 == actual)
        if actual == 1:
            st2 = min(3, st2 + 1)
        else:
            st2 = max(0, st2 - 1)
    n = len(outcomes)
    print(f"Total branches={n} | 1-bit acc={hit1}/{n} ({100*hit1/n:.1f}%) | 2-bit acc={hit2}/{n} ({100*hit2/n:.1f}%)")

sim_predictors()
```

:::warning Mặt tối của Thực thi Suy đoán: Lỗ hổng Kênh kề Spectre
Khi kết hợp **Branch Prediction** với **Speculative Execution** (thực thi suy đoán trên CPU OoO), nếu bộ dự đoán đoán rằng nhánh `if (x < array1_size)` là đúng (dù thực tế `x` lớn hơn mảng do kẻ tấn công truyền vào và đã "huấn luyện" BHT đoán Taken!), CPU sẽ **tạm thời thực thi suy đoán** lệnh đọc bí mật `y = array1[x]` rồi dùng `y` đánh chỉ mục nạp một Cache Line của `array2[y * 4096]` **vào trong L1D Cache** trước khi phát hiện `x >= array1_size`!

Dù CPU lập tức hủy bỏ mọi thanh ghi kiến trúc (`x0–x31`) khi nhận ra đoán sai (*architectural rollback*), **dấu vết dòng Cache vừa được nạp vào L1D lại KHÔNG bị xóa!** Kẻ tấn công chỉ việc đo thời gian truy cập từng trang của `array2` (*Flush+Reload*) để đọc trọn vẹn từng byte dữ liệu mật trong nhân OS hay tiến trình khác. Đó là lý do các lõi RISC-V bảo mật năm 2026 bổ sung chỉ thị rào cản thực thi suy đoán và cách ly BTB theo ngữ cảnh đặc quyền.
:::

:::modern2026 Thực tế 2026: Dự đoán Không nhánh (Zicond) & Phòng vệ Kênh kề trong RVA23 | status=valid
Dù TAGE đạt độ chính xác 98%, những dữ liệu ngẫu nhiên hoàn toàn (như tìm kiếm nhị phân ngẫu nhiên hoặc phân loại gói tin bất định) vẫn làm bộ dự đoán sai 50% số lần và trả giá đắt bằng hàng chục chu kỳ xả pipeline. Vì vậy, hồ sơ **RISC-V RVA23** chuẩn hóa phần mở rộng **`Zicond`** với các lệnh chọn có điều kiện không nhánh **`czero.eqz`** và **`czero.nez`** (tương tự `CMOV` trên x86-64 hay `CSEL` trên ARM64). Trình biên dịch `gcc`/`llvm` 2026 tự động chuyển các `if/else` ngắn và khó đoán sang chuỗi không nhánh bằng `czero`, loại bỏ hoàn toàn Control Hazard lẫn nguy cơ rò rỉ kênh kề Spectre trên các nhánh đó.
:::

---

## Tổng kết Chương 3

Đường ống 5 tầng `IF-ID-EX-MEM-WB` là minh họa kinh điển cho nghệ thuật đánh đổi trong kiến trúc máy tính: giữ nguyên độ trễ từng lệnh để tăng gấp 4–5 lần thông lượng hoàn thành lệnh nhờ các thanh ghi trung gian. **Forwarding** hóa giải các xung đột dữ liệu ALU nối tiếp không mất chu kỳ chờ, chỉ để lại duy nhất 1 chu kỳ bong bóng **Load-Use Stall** khi lệnh đọc bộ nhớ đi ngay trước lệnh tính toán; còn **BHT/BTB/GShare/TAGE** biến xung đột rẽ nhánh thành những dự đoán chính xác trên 97% (nhưng mở ra bài toán bảo mật kênh kề Spectre). Tuy nhiên, tất cả những con số $\text{CPI} \approx 1.0$ tuyệt đẹp ấy đều dựa trên một giả định táo bạo: bộ nhớ `I-Cache` và `D-Cache` trả về dữ liệu chỉ trong **1 chu kỳ**! Chuyện gì xảy ra nếu CPU phải chờ thanh RAM DRAM chậm gấp **200 lần**? **Chương 4** sẽ đi sâu vào phân cấp bộ nhớ và giải phẫu toàn bộ kiến trúc Cache.
