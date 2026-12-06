# Chương 2: Lập lịch CPU — Từ FIFO/SJF/STCF đến MLFQ, Chia sẻ Tỷ lệ & Đa bộ xử lý

Ở Chương 1, ta đã hoàn thiện toàn bộ **cơ chế (mechanisms)** tầng thấp cho ảo hóa CPU: nhờ Thực thi Trực tiếp Có Giới hạn (LDE), bảng bẫy, ngắt đồng hồ và chuyển đổi ngữ cảnh hai tầng, hệ điều hành có thể dừng bất kỳ tiến trình nào và chạy tiến trình khác bất cứ lúc nào nó muốn. Giờ đây, ta bước lên tầng **chính sách (policies)** để trả lời câu hỏi trí tuệ nhất của ảo hóa CPU: *Khi có nhiều tiến trình cùng ở trạng thái sẵn sàng (`Ready`), bộ lập lịch nên chọn tiến trình nào để chạy tiếp theo, và cho nó chạy trong bao lâu?*

Nguồn gốc của khoa học lập lịch thực chất còn ra đời trước cả máy tính điện tử — bắt nguồn từ ngành vận trù học (operations research) và quản trị dây chuyền sản xuất nhằm tối ưu hóa thời gian chờ và thông lượng. Chương này dẫn dắt bạn đi trọn vẹn hành trình tiến hóa của các chính sách lập lịch CPU trong OSTEP: bắt đầu từ khung lý thuyết cơ bản với **FIFO, SJF, STCF và Round Robin**; vượt qua giới hạn "không biết trước tương lai" bằng thuật toán kinh điển **Hàng đợi Phản hồi Đa cấp (MLFQ)**; chuyển sang trường phái đảm bảo thị phần CPU với **Lottery, Stride và Linux CFS**; và cuối cùng đối mặt với bài toán phức tạp của phần cứng hiện đại: **Lập lịch Đa bộ xử lý (Multiprocessor Scheduling)** cùng những bước tiến mang tính cách mạng như **EEVDF**, **lõi lai P-core/E-core** và **`sched_ext` eBPF**.

---

## 2.1. Khung tư duy Lập lịch Cơ bản: Độ đo và Các Chính sách Kinh điển (`cpu-sched`)

> **Điểm mấu chốt**: Làm thế nào xây dựng một khung phân tích bài bản cho các chính sách lập lịch? Những giả định tải công việc (workload) và độ đo đánh giá (metrics) nào quyết định sự thành bại của một thuật toán?

Để không bị choáng ngợp ngay từ đầu, OSTEP áp dụng phương pháp khoa học mẫu mực: khởi đầu bằng **năm giả định đơn giản hóa** (thậm chí phi thực tế) về tập tiến trình — gọi chung là **tải công việc (workload)** — rồi lần lượt **nới lỏng từng giả định một** để phát triển nên một bộ lập lịch hoàn chỉnh:

1. Mọi tác vụ (job) đều cần **thời gian chạy bằng nhau**.
2. Mọi tác vụ đều **đến hệ thống cùng một lúc** ($T_{\text{arrival}} = 0$).
3. Một khi đã bắt đầu chạy, tác vụ **chạy một mạch cho tới khi hoàn thành** (không bị ngắt ngang — non-preemptive).
4. Mọi tác vụ chỉ dùng CPU, **không thực hiện bất kỳ thao tác I/O nào**.
5. **Thời gian chạy của từng tác vụ được biết trước** (giả định "nhà tiên tri" phi thực tế nhất!).

### Độ đo Thứ nhất: Thời gian Hoàn thành (Turnaround Time)

Để so sánh hai chính sách lập lịch một cách khách quan, ta cần **độ đo (metric)**. Độ đo hiệu năng nền tảng đầu tiên là **thời gian hoàn thành (turnaround time)** — khoảng thời gian kể từ lúc tác vụ đến hệ thống cho tới khi nó hoàn tất toàn bộ công việc:

$$T_{\text{turnaround}} = T_{\text{completion}} - T_{\text{arrival}}$$

Lưu ý rằng thời gian hoàn thành là một **độ đo hiệu năng (performance metric)**, thường xuyên mâu thuẫn với **độ đo tính công bằng (fairness metric)** (như Chỉ số Công bằng Jain — *Jain's Fairness Index*). Một bộ lập lịch có thể tối ưu hóa hiệu năng cực tốt bằng cách ưu ái một số tác vụ và bỏ rơi vài tác vụ khác — tạo ra sự đánh đổi cố hữu xuyên suốt ngành thiết kế hệ thống.

### 1. FIFO (First In, First Out / FCFS) và Hiệu ứng Hộ tống (Convoy Effect)

Thuật toán sơ khai nhất là **Vào trước, Ra trước (FIFO — First In, First Out)** hay *Đến trước, Phục vụ trước (FCFS)*. Ưu điểm lớn nhất của FIFO là cực kỳ đơn giản và dễ cài đặt.

- **Khi cả 5 giả định đều đúng**: Giả sử 3 tác vụ $A, B, C$ cùng đến ở $t = 0$ (với $A$ đến trước $B$ một chút, $B$ trước $C$ một chút) và mỗi tác vụ chạy đúng 10 giây. $A$ xong ở 10, $B$ ở 20, $C$ ở 30 $\implies$ Thời gian hoàn thành trung bình là $\frac{10 + 20 + 30}{3} = 20\text{ giây}$.
- **Nới lỏng Giả định 1 (các tác vụ có độ dài khác nhau)**: Giả sử $A$ chạy **100 giây**, trong khi $B$ và $C$ mỗi tác vụ chỉ chạy **10 giây**, tất cả đến ở $t = 0$:

```text
FIFO (A=100s, B=10s, C=10s):
|===================== A (100s) =====================|== B ==|== C ==|
0                                                   100     110     120 (giây)
```

$A$ hoàn tất ở 100s, $B$ ở 110s, $C$ ở 120s $\implies$ Thời gian hoàn thành trung bình vọt lên mức thảm họa:

$$\overline{T}_{\text{turnaround}}^{\text{FIFO}} = \frac{100 + 110 + 120}{3} = 110\text{ giây}$$

Hiện tượng này được giới hệ thống gọi là **Hiệu ứng hộ tống (Convoy Effect)** (Blasgen & Gray, 1979): hàng loạt tác vụ ngắn nhẹ bị mắc kẹt dài cổ phía sau một "gã khổng lồ" tiêu thụ tài nguyên nặng — hệt như cảnh bạn chỉ mua một chai nước nhưng phải xếp sau gia đình đẩy ba xe hàng chất đầy nhu yếu phẩm ở quầy thanh toán siêu thị!

### 2. SJF (Shortest Job First — Tác vụ Ngắn nhất Trước)

Vay mượn trực tiếp từ vận trù học (Cobham 1954; Phipps & Van Voorhis 1956), **SJF** giải quyết triệt để hiệu ứng hộ tống bằng nguyên lý tự nhiên (giống quầy thanh toán *"10 món trở xuống"* ở siêu thị): **luôn chạy tác vụ có thời gian thực thi ngắn nhất trước**.

Với cùng tải công việc trên ($A=100\text{s}, B=10\text{s}, C=10\text{s}$ cùng đến ở $t = 0$), SJF chạy $B$ rồi $C$ trước khi chạy $A$:

```text
SJF (A=100s, B=10s, C=10s cùng đến t=0):
|== B ==|== C ==|===================== A (100s) =====================|
0      10      20                                                   120 (giây)
```

$$\overline{T}_{\text{turnaround}}^{\text{SJF}} = \frac{10 + 20 + 120}{3} = 50\text{ giây}$$

Thời gian hoàn thành trung bình giảm hơn một nửa (từ 110s xuống 50s)! Thực tế, có thể chứng minh toán học rằng nếu mọi tác vụ đến cùng lúc, **SJF là thuật toán tối ưu tuyệt đối về Turnaround Time**.

- **Nới lỏng Giả định 2 (các tác vụ đến ở các thời điểm khác nhau)**: Giả sử $A$ (100s) đến ở $t = 0$, còn $B$ và $C$ (mỗi cái 10s) đến muộn hơn một chút ở **$t = 10$**. Vì SJF theo định nghĩa là **không trưng dụng (non-preemptive)**, $A$ đã lỡ chạy từ $t = 0$ nên $B$ và $C$ buộc phải đứng nhìn $A$ chạy hết 90 giây còn lại!

```text
SJF với B, C đến ở t=10:
|===================== A (100s) =====================|== B ==|== C ==|
0     10                                            100     110     120 (giây)
      ^ [B, C đến]
```

$$\overline{T}_{\text{turnaround}}^{\text{SJF (trễ)}} = \frac{(100 - 0) + (110 - 10) + (120 - 10)}{3} = \frac{310}{3} \approx 103.33\text{ giây}$$

Hiệu ứng hộ tống lập tức quay trở lại!

### 3. STCF (Shortest Time-to-Completion First — Thời gian Còn lại Ngắn nhất Trước)

Để cứu vãn tình hình, ta **nới lỏng Giả định 3**: cho phép bộ lập lịch **trưng dụng (preemptive)** — tức sử dụng cơ chế ngắt và chuyển đổi ngữ cảnh của Chương 1 để tạm dừng tác vụ đang chạy nếu có tác vụ mới tiềm năng hơn xuất hiện.

**STCF** (hay **PSJF — Preemptive Shortest Job First**, Coffman & Kleinrock 1968) hoạt động như sau: bất cứ khi nào có tác vụ mới gia nhập hệ thống, bộ lập lịch so sánh **thời gian chạy còn lại** của tất cả các tác vụ (bao gồm tác vụ đang chạy và tác vụ mới) rồi lập tức chạy tác vụ có thời gian còn lại ngắn nhất.

Ở $t = 10$, $A$ còn lại 90 giây, trong khi $B$ và $C$ chỉ cần 10 giây. STCF lập tức trưng dụng $A$, chạy trọn $B$ (từ 10 đến 20) và $C$ (từ 20 đến 30), sau đó mới cho $A$ chạy nốt 90 giây còn lại (từ 30 đến 120):

```text
STCF (Preemptive SJF):
|== A ==|== B ==|== C ==|================== A (còn 90s) ==================|
0      10      20      30                                                120 (giây)
        ^ [B, C đến -> trưng dụng A!]
```

$$\overline{T}_{\text{turnaround}}^{\text{STCF}} = \frac{(120 - 0) + (20 - 10) + (30 - 10)}{3} = \frac{150}{3} = 50\text{ giây}$$

Khi biết trước độ dài tác vụ và chỉ tối ưu Turnaround Time, **STCF là thuật toán tối ưu toán học** cho mọi kịch bản đến bất kỳ.

### 4. Độ đo Thứ hai: Thời gian Phản hồi (Response Time) và Thuật toán Round Robin (RR)

Kỷ nguyên chia sẻ thời gian tương tác (time-sharing) buộc người dùng ngồi trước màn hình terminal kỳ vọng máy phản hồi ngay lập tức sau mỗi lần gõ phím. Điều đó khai sinh ra độ đo trọng yếu thứ hai: **Thời gian phản hồi (Response Time)** — khoảng thời gian từ khi tác vụ đến hệ thống cho đến **lần đầu tiên** nó được lập lịch chạy trên CPU:

$$T_{\text{response}} = T_{\text{firstrun}} - T_{\text{arrival}}$$

Hãy xét ba tác vụ $A, B, C$ cùng đến ở $t = 0$, mỗi tác vụ dài 5 giây:
- Với **SJF / STCF**: $A$ chạy từ 0–5, $B$ từ 5–10, $C$ từ 10–15 $\implies$ $T_{\text{response}}$ lần lượt là $0, 5, 10$, trung bình $\frac{0 + 5 + 10}{3} = 5\text{ giây}$ (cực tệ cho tương tác!).
- **Round Robin (RR — Chia lát cắt thời gian / Time-slicing)** (Kleinrock, 1964) giải quyết bài toán này bằng cách: thay vì chạy hết tác vụ, chỉ cho mỗi tác vụ chạy trong một **lát cắt thời gian (time slice / scheduling quantum)** cố định rồi xoay vòng sang tác vụ kế tiếp trong hàng đợi sẵn sàng. Lưu ý rằng độ dài time slice bắt buộc phải là **bội số nguyên của chu kỳ ngắt đồng hồ** (nếu ngắt đồng hồ nổ mỗi 10 ms, lát cắt có thể là 10 ms, 20 ms...).

Với lát cắt $q = 1\text{ giây}$ cho 3 tác vụ dài 5s trên:

```text
SJF (tốt cho Turnaround = 10s, tệ cho Response = 5s):
|==== A ====|==== B ====|==== C ====|
0           5          10          15

Round Robin với quantum q = 1s (tốt cho Response = 1s, tệ cho Turnaround = 14s):
|A|B|C|A|B|C|A|B|C|A|B|C|A|B|C|
0 1 2 3 4 5 6 7 8 9 10  12  14 15
```

- **Response Time trung bình của RR**: $A$ chạy ở 0, $B$ ở 1, $C$ ở 2 $\implies \frac{0 + 1 + 2}{3} = 1\text{ giây}$ (tốt gấp 5 lần SJF!).
- **Turnaround Time trung bình của RR**: $A$ xong ở 13, $B$ ở 14, $C$ ở 15 $\implies \frac{13 + 14 + 15}{3} = 14\text{ giây}$ (cực kỳ tồi tệ, còn tệ hơn cả FIFO đơn giản vì RR cố tình "kéo giãn" thời điểm hoàn tất của mọi tác vụ ra gần cuối cùng!).

#### Nghệ thuật Khấu hao (Amortization) khi chọn Lát cắt Thời gian

Trong Round Robin, độ dài lát cắt $q$ chứa đựng một đánh đổi kinh điển:
- Nếu $q$ **quá ngắn** (ví dụ $q = 10\text{ ms}$ trong khi chi phí context switch tốn $1\text{ ms}$), tới **10% thời gian CPU** bị đốt sạch vào việc chuyển đổi ngữ cảnh! Quan trọng hơn, như nghiên cứu kinh điển của Mogul & Borg (ASPLOS 1991) chỉ ra, chi phí ẩn của chuyển ngữ cảnh không chỉ là vài chục lệnh lưu thanh ghi, mà còn là việc làm **"nguội" toàn bộ bộ nhớ đệm CPU (L1/L2/L3 caches), TLB và bộ dự đoán nhánh (branch predictor)** của tiến trình cũ.
- Nếu tăng $q$ lên $100\text{ ms}$, chi phí chuyển ngữ cảnh bị **khấu hao (amortized)** xuống dưới 1% — nhưng bù lại độ trễ phản hồi cho người dùng tăng vọt nếu có nhiều tiến trình cùng chạy (với $N$ tiến trình, thời gian phản hồi xấu nhất của RR là $(N - 1) \cdot q$).

Tổng quát hóa, ta chạm tới một **định luật bảo toàn bất khả kháng của lập lịch**: bất kỳ chính sách nào **công bằng (fair)** chia đều CPU trong khung thời gian ngắn (như RR) sẽ **tệ về Turnaround Time**; ngược lại, muốn tối ưu Turnaround Time (như SJF/STCF) bắt buộc phải **bất công** (chạy xong việc ngắn rồi mới đoái hoài tới việc dài).

### 5. Nới lỏng Giả định 4: Tích hợp I/O và Nguyên lý Chồng lấp (Overlap)

Mọi chương trình hữu ích đều thực hiện I/O. Khi một tiến trình phát ra lệnh đọc đĩa tốn hàng mili-giây, nó chuyển sang trạng thái `Blocked`; bộ lập lịch cần lập tức đưa tiến trình khác lên CPU để **chồng lấp (overlap)** thời gian chờ I/O với tính toán CPU.

Xét hai tác vụ $A$ và $B$ cùng cần tổng cộng 50 ms CPU:
- $A$ mang tính tương tác/I/O: cứ chạy **10 ms CPU** lại phát ra **10 ms I/O đĩa** (lặp lại 5 chu kỳ).
- $B$ thuần CPU: cần chạy liền 50 ms CPU không I/O.

Nếu bộ lập lịch ngây thơ coi $A$ là một khối liền 50 ms và không tận dụng lúc $A$ chờ I/O (Hình 7.8 OSTEP), tổng thời gian kéo dài tới 140–150 ms và CPU bị bỏ không trong 5 khoảng chờ đĩa. Cách làm chuẩn mực của STCF là **xem mỗi đợt sử dụng CPU (CPU burst) dài 10 ms của $A$ như một tác vụ con độc lập**:

```text
Chồng lấp CPU & I/O tối ưu với STCF (coi mỗi 10ms burst của A là 1 sub-job):
CPU : | A | B | A | B | A | B | A | B | A | B |
Disk:     |A_io|  |A_io|  |A_io|  |A_io|  |A_io|
      0   10  20  30  40  50  60  70  80  90 100 (ms)
```

Tại $t = 0$, bộ lập lịch chọn sub-job $A$ (10 ms) ngắn hơn $B$ (50 ms). Khi $A$ phát I/O ở $t = 10$, $B$ lập tức chiếm CPU chạy từ 10 đến 20 song song với ổ đĩa phục vụ $A$. Tại $t = 20$, ngắt hoàn tất I/O nổ ra, sub-job tiếp theo của $A$ (10 ms) ngắn hơn phần còn lại của $B$ (40 ms) nên $A$ trưng dụng $B$. Nhờ sự chồng lấp hoàn hảo này, cả CPU lẫn đĩa đạt mức khai thác tối đa và toàn bộ tải hoàn thành ở đúng 100 ms (thay vì 150 ms)!

Giờ chỉ còn duy nhất **Giả định 5** chưa được gỡ bỏ: trong HĐH đa dụng thực tế, **không ai biết trước một tiến trình sẽ chạy trong bao lâu**. Làm sao vừa xấp xỉ STCF (ưu tiên việc ngắn/tương tác), vừa giữ phản hồi mượt như RR mà không có quả cầu pha lê? Câu trả lời chính là **MLFQ**.

---

## 2.2. Hàng đợi Phản hồi Đa cấp (Multi-Level Feedback Queue — MLFQ)

Được Fernando Corbató cùng cộng sự khai sinh năm 1962 trong hệ thống CTSS (và sau đó là Multics — công trình mang lại giải Turing danh giá cho ông), **MLFQ** là một trong những thuật toán lập lịch thành công nhất lịch sử, trở thành bộ xương sống của BSD Unix, Solaris và toàn bộ họ Windows NT cho tới nay.

> **Điểm mấu chốt**: Làm sao thiết kế một bộ lập lịch vừa giảm thiểu Response Time cho tiến trình tương tác, vừa giảm thiểu Turnaround Time mà hoàn toàn không cần biết trước thời gian chạy của tiến trình?

Bí quyết của MLFQ nằm ở một nguyên lý phổ quát của khoa học máy tính (cũng được dùng trong bộ dự đoán nhánh phần cứng và bộ nhớ đệm): **Học từ quá khứ để dự đoán tương lai (Learn from History)**. Nếu một tiến trình liên tục nhường CPU sớm để chờ bàn phím/đĩa, MLFQ suy luận nó là tiến trình tương tác và giữ nó ở mức ưu tiên cao. Nếu nó liên tục vắt kiệt CPU suốt nhiều lát cắt, MLFQ suy luận nó là tiến trình chạy lô nặng CPU và đẩy nó xuống hàng đợi thấp hơn.

### Cấu trúc và Hai Quy tắc Nền tảng

MLFQ tổ chức các tiến trình `Ready` thành **nhiều hàng đợi riêng biệt** xếp theo thứ tự ưu tiên từ cao xuống thấp (ví dụ $Q_8$ cao nhất đến $Q_1$ thấp nhất). Tại mọi thời điểm, một tiến trình sẵn sàng nằm trong đúng một hàng đợi:

```text
[Ưu tiên cao]   Q8:  [ A ] -> [ B ]       (chạy luân phiên Round Robin)
                Q7:  (trống)
                ...
                Q4:  [ C ]                (chỉ chạy khi Q5..Q8 đều trống)
                ...
[Ưu tiên thấp]  Q1:  [ D ]                (chỉ chạy khi Q2..Q8 đều trống)
```

- **Quy tắc 1**: Nếu $\text{Priority}(A) > \text{Priority}(B)$, thì $A$ được chạy ($B$ không chạy).
- **Quy tắc 2**: Nếu $\text{Priority}(A) = \text{Priority}(B)$, thì $A$ và $B$ chạy luân phiên theo **Round Robin** sử dụng độ dài lát cắt của hàng đợi đó.

### Thử nghiệm #1: Cơ chế Thay đổi Mức ưu tiên & Khái niệm Định mức (Allotment)

Để điều chỉnh mức ưu tiên động theo hành vi quan sát được, MLFQ định nghĩa khái niệm **định mức thời gian (allotment)** — lượng thời gian CPU tối đa mà một tiến trình được phép tiêu thụ tại một mức hàng đợi trước khi bị hạ cấp (ban đầu tạm coi bằng một time slice):

- **Quy tắc 3**: Khi một tiến trình mới bước vào hệ thống, nó luôn được đặt vào **hàng đợi có ưu tiên cao nhất** (hàng đợi đỉnh).
- **Quy tắc 4a (bản nháp)**: Nếu tiến trình dùng hết toàn bộ định mức trong khi đang chạy, mức ưu tiên của nó bị **giảm đi một bậc** (rớt xuống hàng đợi thấp hơn kế tiếp).
- **Quy tắc 4b (bản nháp)**: Nếu tiến trình tự nguyện nhường CPU (ví dụ gọi I/O) trước khi dùng hết định mức, nó **giữ nguyên mức ưu tiên cũ** (và định mức của nó được đặt lại từ đầu).

Hãy kiểm chứng sức mạnh của bộ quy tắc nháp này trên ba kịch bản kinh điển của OSTEP (hệ thống 3 hàng đợi $Q_2 > Q_1 > Q_0$, time slice = 10 ms):

1. **Một tiến trình chạy dài đơn lẻ**: Vào hệ thống ở $Q_2$, chạy hết 10 ms bị giáng xuống $Q_1$; chạy hết 10 ms nữa bị giáng xuống đáy $Q_0$ và nằm lì ở đó tới khi kết thúc.
2. **Tiến trình ngắn xuất hiện giữa chừng (xấp xỉ SJF)**: Tiến trình dài $A$ đã rớt xuống đáy $Q_0$ từ sớm. Tại $T = 100$, tiến trình ngắn $B$ (cần 20 ms) mới xuất hiện. Theo Quy tắc 3, MLFQ *lạc quan giả định $B$ có thể là tác vụ ngắn* nên xếp $B$ vào $Q_2$. $B$ lập tức trưng dụng $A$, chạy 10 ms ở $Q_2$, rớt xuống $Q_1$ chạy nốt 10 ms nữa là hoàn thành ở $T = 120$ — hoàn toàn giống SJF mà không hề cần biết trước $B$ dài 20 ms!
3. **Tiến trình tương tác kèm I/O**: Giả sử $B$ chỉ chạy 1 ms CPU rồi phát yêu cầu I/O chờ người dùng/đĩa, cạnh tranh với tiến trình lô dài $A$. Vì $B$ luôn nhường CPU trước khi hết định mức 10 ms, Quy tắc 4b giữ $B$ mãi ở đỉnh $Q_2$, đảm bảo độ trễ phản hồi siêu nhanh mỗi khi $B$ thức dậy.

### Ba Lỗ hổng Chí mạng của MLFQ Phiên bản Nháp

Trông thì thật hoàn hảo, nhưng một kỹ sư hệ thống sắc sảo sẽ lập tức vạch ra **ba điểm yếu chết người**:

1. **Đói CPU (Starvation)**: Nếu có quá nhiều tiến trình tương tác liên tục luân phiên chiếm đóng hàng đợi đỉnh $Q_2$, các tiến trình tính toán nặng nằm dưới đáy $Q_0$ sẽ **không bao giờ nhận được lấy một mili-giây CPU nào** — chúng chết đói vĩnh viễn!
2. **Chơi xấu bộ lập lịch (Gaming the Scheduler)**: Một lập trình viên tinh quái (hoặc người thuê tài nguyên ác ý trên đám mây đa người dùng) có thể dễ dàng qua mặt Quy tắc 4a/4b: viết chương trình chạy đúng **99% định mức** (9.9 ms), sau đó cố tình phát ra một lệnh I/O giả (ví dụ đọc 1 byte từ một tệp bất kỳ) để tự nhường CPU. Theo Quy tắc 4b, tiến trình đó giữ nguyên đỉnh $Q_2$ và được xóa sạch bộ đếm định mức, lặp đi lặp lại thủ đoạn này để **độc chiếm gần như 99% toàn bộ CPU của máy chủ**!
3. **Thay đổi hành vi theo pha (Phase Change)**: Một tiến trình có thể bắt đầu bằng pha tính toán nặng (rớt xuống $Q_0$), nhưng sau đó chuyển sang pha tương tác người dùng. Với bộ quy tắc cũ, tiến trình đó không bao giờ có lối quay trở lại hàng đợi cao.

### Thử nghiệm #2: Tăng Ưu tiên Định kỳ (Priority Boost — Quy tắc 5)

Để trị cùng lúc bệnh **đói CPU** và bệnh **đổi pha hành vi**, MLFQ bổ sung một quy tắc cực kỳ mạnh mẽ:

- **Quy tắc 5 (Priority Boost)**: Sau mỗi khoảng thời gian $S$, **đẩy tất cả các tiến trình trong hệ thống lên lại hàng đợi ưu tiên cao nhất**.

Nhờ Quy tắc 5, cứ sau chu kỳ $S$ (ví dụ 100 ms trong Hình 8.4 OSTEP hoặc ~1 giây trong thực tế), ngay cả tiến trình nặng CPU bị đẩy xuống đáy $Q_0$ cũng được đưa lên đỉnh để chia sẻ Round Robin với các tác vụ tương tác (đảm bảo luôn có tiến triển, không bao giờ chết đói); đồng thời nếu nó vừa chuyển sang pha tương tác, nó sẽ bám trụ lại được ở hàng đợi cao.

Tuy nhiên, tham số $S$ lại là hiện thân kinh điển của thứ mà Giáo sư John Ousterhout gọi là **Hằng số Ma thuật (Voo-doo Constant — Luật Ousterhout)**: nếu đặt $S$ quá lớn, tiến trình dài vẫn bị đói rất lâu; nếu đặt $S$ quá nhỏ, các tiến trình nặng liên tục tràn lên đỉnh làm giật lag các tiến trình tương tác.

### Thử nghiệm #3: Kế toán Thời gian Chặt chẽ (Better Accounting — Chống Gaming)

Thủ phạm tạo ra lỗ hổng chơi xấu chính là việc Quy tắc 4b "quên sạch" phần thời gian CPU mà tiến trình đã tiêu thụ trước khi gọi I/O. Giải pháp cực kỳ thanh lịch: **gộp Quy tắc 4a và 4b thành một Quy tắc 4 duy nhất có tích lũy kế toán**:

- **Quy tắc 4 (Chống Gaming)**: Một khi tiến trình đã tiêu thụ hết **tổng định mức thời gian** ở một mức ưu tiên (**bất kể nó đã tự nguyện nhường CPU bao nhiêu lần**), mức ưu tiên của nó lập tức bị giảm đi một bậc (chuyển xuống hàng đợi kế tiếp).

Dù kẻ tấn công chia 10 ms định mức thành một đợt liền 10 ms hay 10 đợt nhỏ 1 ms xen kẽ lệnh I/O giả, bộ đếm tích lũy tại hàng đợi vẫn ghi nhận đủ 10 ms và thẳng tay giáng nó xuống hàng đợi thấp hơn.

### Tổng kết 5 Quy tắc Chuẩn mực và Tinh chỉnh Thực tế của MLFQ

Bộ năm quy tắc hoàn chỉnh của MLFQ kết tinh toàn bộ trí tuệ lập lịch phản hồi:

1. **Quy tắc 1**: Nếu $\text{Priority}(A) > \text{Priority}(B)$, $A$ chạy ($B$ không chạy).
2. **Quy tắc 2**: Nếu $\text{Priority}(A) = \text{Priority}(B)$, $A$ và $B$ chạy Round Robin theo lát cắt thời gian của hàng đợi đó.
3. **Quy tắc 3**: Tiến trình mới gia nhập luôn nằm ở hàng đợi ưu tiên cao nhất.
4. **Quy tắc 4**: Khi tiến trình dùng hết tổng định mức ở một mức (bất kể số lần nhường CPU), nó bị giáng xuống hàng đợi kế tiếp.
5. **Quy tắc 5**: Sau mỗi chu kỳ $S$, toàn bộ tiến trình được đẩy lên lại hàng đợi cao nhất.

Khi triển khai ngoài đời thực, các HĐH còn tinh chỉnh nhiều tham số (hằng số ma thuật) quan trọng:
- **Lát cắt dài dần theo chiều giảm ưu tiên**: Hàng đợi đỉnh chứa tiến trình tương tác nên dùng lát cắt ngắn (ví dụ 10 ms) để phản hồi cực nhanh; hàng đợi đáy chứa tiến trình tính toán dài nên dùng lát cắt dài hơn nhiều (40 ms đến hàng trăm ms) để khấu hao chi phí chuyển ngữ cảnh và giữ ấm cache.
- **Bảng cấu hình Solaris TS**: Lớp lập lịch Time-Sharing của Solaris dùng mặc định **60 hàng đợi**, lát cắt tăng dần từ **20 ms** (đỉnh) lên vài trăm ms (đáy), và chu kỳ Priority Boost khoảng **1 giây** — quản trị viên có thể chỉnh trực tiếp bảng tham số này.
- **Công thức suy giảm (Decay-Usage) trong FreeBSD 4.3**: Thay vì nhảy bậc rời rạc và boost đồng loạt kiểu Quy tắc 5, FreeBSD tính độ ưu tiên bằng công thức toán học dựa trên lượng CPU đã dùng và cho giá trị tiêu thụ đó **suy giảm dần theo hàm mũ theo thời gian** (Epema, SIGMETRICS 1995), tạo ra hiệu ứng phục hồi ưu tiên mượt mà liên tục.
- **Dành mức đỉnh cho nhân & Lời khuyên người dùng (`nice`)**: Nhiều hệ thống khóa các mức ưu tiên cao nhất cho luồng nhân, đồng thời cung cấp công cụ `nice` như một dạng **lời khuyên (user advice)** giúp người dùng gợi ý mức độ quan trọng của tiến trình cho HĐH (tương tự `madvise` trong bộ nhớ ảo).

:::concept Nghịch lý Turnaround Time vs Response Time và MLFQ dưới góc nhìn An ninh Hệ thống
Bảng đối chiếu dưới đây tổng hợp bản chất đánh đổi giữa 5 họ thuật toán kinh điển đã học:

| Thuật toán | Trưng dụng? | Cần biết trước độ dài? | Turnaround Time | Response Time | Điểm yếu chí mạng |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **FIFO / FCFS** | Không | Không | Kém (Convoy Effect) | Kém | Một tác vụ nặng chặn toàn bộ hàng đợi phía sau |
| **SJF** | Không | Có | Tối ưu (nếu đến cùng lúc) | Kém | Đói việc dài; dính Convoy Effect nếu việc ngắn đến muộn |
| **STCF / PSJF** | Có | Có | **Tối ưu tuyệt đối** | Kém | Bất khả thi vì cần tiên tri; hại tương tác |
| **Round Robin** | Có | Không | Rất kém (gần tệ nhất) | **Rất tốt** | Kéo giãn mọi tiến trình; overhead nếu lát cắt quá nhỏ |
| **MLFQ (5 quy tắc)** | Có | **Không** | Tốt (xấp xỉ STCF) | **Rất tốt** | Nhiều hằng số ma thuật ($S$, số hàng đợi, kích thước lát cắt) |

Đáng chú ý hơn cả là góc nhìn **An ninh Lập lịch (Scheduling as Security)** mà OSTEP nhấn mạnh (dẫn chứng cả nghiên cứu hệ thống lưu trữ phân tán Hive/Cassandra/MongoDB của nhóm Arpaci-Dusseau tại OSDI 2018): trong kỷ nguyên điện toán đám mây đa người thuê (multi-tenant datacenters), bộ lập lịch không còn chỉ là bộ tối ưu tốc độ nội bộ mà là **tuyến phòng thủ cách ly hiệu năng (performance isolation)**. Bất kỳ lỗ hổng kế toán nào giống Quy tắc 4b cũ đều lập tức trở thành công cụ tấn công từ chối dịch vụ (CPU starvation DoS) cho phép một container ác ý cướp trọn CPU của các khách hàng láng giềng!
:::

---

## 2.3. Lập lịch Chia sẻ Tỷ lệ (Proportional-Share Scheduling) & Linux CFS (`cpu-sched-lottery`)

Thay vì cố gắng tối ưu trực tiếp Turnaround Time hay Response Time, trường phái **Chia sẻ Tỷ lệ (Proportional-Share / Fair-Share)** đặt ra một mục tiêu hoàn toàn khác biệt và cực kỳ hữu ích trong trung tâm dữ liệu ảo hóa: **đảm bảo mỗi tiến trình (hoặc mỗi người dùng / máy ảo) nhận được một tỷ lệ phần trăm xác định của tổng năng lực CPU**.

> **Điểm mấu chốt**: Làm thế nào chia sẻ CPU theo đúng tỷ lệ mong muốn với chi phí quản trị thấp, khả năng mở rộng cao và không bị lệch trên cả khung thời gian ngắn lẫn dài?

### 1. Lập lịch Xổ số (Lottery Scheduling)

Được Carl Waldspurger và William Weihl công bố tại OSDI 1994, **Lottery Scheduling** xoay quanh một trừu tượng cực kỳ đẹp: **Vé (Tickets)**. Tỷ lệ số vé một tiến trình nắm giữ trên tổng số vé toàn hệ thống biểu thị đúng thị phần CPU mà nó xứng đáng nhận được. Ví dụ: Tiến trình $A$ giữ 75 vé (từ `0` đến `74`), Tiến trình $B$ giữ 25 vé (từ `75` đến `99`). Mỗi lát cắt thời gian, bộ lập lịch quay một con số ngẫu nhiên từ `0` đến `99` — chủ nhân của tấm vé trúng thưởng sẽ được chạy!

Điểm quyến rũ của Lottery Scheduling nằm ở **ba cơ chế thao tác vé đầy quyền lực**:
1. **Tiền tệ vé (Ticket Currency)**: Người dùng $A$ và $B$ mỗi người được cấp 100 vé toàn cục. Người dùng $A$ tự do phát hành 1.000 vé theo "đồng tiền riêng của $A$" (chia 500 cho $A_1$, 500 cho $A_2$), còn $B$ chỉ dùng 10 vé nội bộ cho $B_1$. Hệ thống tự động quy đổi về tiền tệ toàn cục: $A_1 = 50$, $A_2 = 50$, $B_1 = 100$ (tổng 200 vé). Nhờ đó người dùng tự quản lý ưu tiên nội bộ mà không làm ảnh hưởng tỷ lệ của người dùng khác.
2. **Chuyển nhượng vé (Ticket Transfer)**: Trong mô hình Client–Server, khi tiến trình khách gửi yêu cầu nhờ tiến trình chủ xử lý, khách có thể **tạm chuyển toàn bộ vé của mình sang cho chủ** để đẩy nhanh tốc độ phục vụ (tương đương kế thừa ưu tiên); xử lý xong, chủ trả vé lại cho khách.
3. **Lạm phát vé (Ticket Inflation)**: Trong một nhóm tiến trình tin cậy lẫn nhau, tiến trình nào đột nhiên cần thêm CPU có thể tự in thêm vé cho mình mà không cần nhắn tin phối hợp với các tiến trình khác (tất nhiên cơ chế này không dùng được trong môi trường cạnh tranh không tin cậy).

Về mặt cài đặt, Lottery Scheduling gọn nhẹ đến kinh ngạc (Hình 9.1 OSTEP):

```c
// counter: tích lũy tổng số vé đã đi qua để xác định người thắng cuộc
int counter = 0;

// winner: sinh số ngẫu nhiên trong đoạn [0, totaltickets - 1]
int winner = getrandom(0, totaltickets);

// Duyệt danh sách liên kết các tiến trình (tốt nhất sắp giảm dần theo tickets)
node_t *current = head;
while (current) {
    counter = counter + current->tickets;
    if (counter > winner)
        break; // Đã tìm thấy tiến trình trúng thưởng!
    current = current->next;
}
// Lập lịch chạy tiến trình 'current'...
```

Việc sử dụng **tính ngẫu nhiên (randomness)** mang lại ba lợi ích lớn: (1) miễn nhiễm với các kịch bản bệnh lý theo chu kỳ (khác với LRU trong bộ nhớ ảo), (2) trạng thái lưu trữ trên mỗi tiến trình cực nhẹ (chỉ cần đúng 1 số nguyên `tickets`, **không có trạng thái toàn cục** nên thêm/bớt tiến trình tức thì), và (3) tốc độ quyết định rất nhanh.

Tuy nhiên, nhược điểm chí tử của Lottery là **chỉ công bằng theo xác suất trên khung thời gian dài**. Xét hai tiến trình có cùng 100 vé và độ dài $R$, với độ đo công bằng $F = \frac{T_{\text{finish,1}}}{T_{\text{finish,2}}}$ (lý tưởng $F = 1$). Kết quả thực nghiệm trên 30 lần thử (Hình 9.2 OSTEP) cho thấy khi $R$ nhỏ (dưới 10 lát cắt), $F$ rất tệ (có thể rơi xuống $0.5$ khi một tiến trình thắng liền và xong trước); chỉ khi $R$ lên tới vài trăm đến 1.000 lát cắt thì $F$ mới tiệm cận $1.0$. Ngoài ra, Lottery vẫn để ngỏ bài toán khó: **Phân bổ vé (Ticket-assignment problem)** — làm sao biết trình duyệt cần bao nhiêu vé so với trình biên dịch?

### 2. Lập lịch Bước sải (Stride Scheduling)

Để khắc phục sai số ngẫu nhiên ngắn hạn của Lottery, chính Waldspurger (luận án Tiến sĩ MIT, 1995) đã phát minh ra **Stride Scheduling** — một thuật toán chia sẻ tỷ lệ hoàn toàn **xác định (deterministic)**.

Mỗi tiến trình được gán một **bước sải (stride)** tỷ lệ nghịch với số vé của nó, tính bằng cách lấy một hằng số lớn $L$ chia cho số vé:

$$\text{stride}_i = \frac{L}{\text{tickets}_i}$$

Ví dụ chọn $L = 10{,}000$ cho ba tiến trình $A$ (100 vé), $B$ (50 vé), $C$ (250 vé) $\implies \text{stride}_A = 100,\ \text{stride}_B = 200,\ \text{stride}_C = 40$. Mỗi tiến trình mang một bộ đếm tiến độ gọi là **`pass`**. Ở mỗi bước lập lịch, HĐH làm đúng ba thao tác:

```c
curr = remove_min(queue);     // Chọn tiến trình có giá trị pass nhỏ nhất
schedule(curr);               // Cho chạy 1 lát cắt thời gian
curr->pass += curr->stride;   // Cộng thêm bước sải vào bộ đếm pass
insert(queue, curr);          // Đưa trở lại hàng đợi ưu tiên
```

Theo dõi vết thực thi một chu kỳ trọn vẹn (Hình 9.3 OSTEP):

| Bước | `Pass(A)` (stride=100) | `Pass(B)` (stride=200) | `Pass(C)` (stride=40) | Tiến trình được chạy |
| :---: | :---: | :---: | :---: | :---: |
| 1 | **0** | 0 | 0 | **A** (pass $\to 100$) |
| 2 | 100 | **0** | 0 | **B** (pass $\to 200$) |
| 3 | 100 | 200 | **0** | **C** (pass $\to 40$) |
| 4 | 100 | 200 | **40** | **C** (pass $\to 80$) |
| 5 | 100 | 200 | **80** | **C** (pass $\to 120$) |
| 6 | **100** | 200 | 120 | **A** (pass $\to 200$) |
| 7 | 200 | 200 | **120** | **C** (pass $\to 160$) |
| 8 | 200 | 200 | **160** | **C** (pass $\to 200$) |
| 9 | 200 | 200 | 200 | Chu kỳ mới lặp lại hoàn hảo! |

Kết thúc đúng 8 lát cắt: $C$ chạy 5 lần, $A$ chạy 2 lần, $B$ chạy 1 lần — **khớp chính xác tuyệt đối tỷ lệ 250 : 100 : 50**! Thế nhưng đánh đổi lại, Stride đòi hỏi phải duy trì **trạng thái toàn cục (`pass`)**: nếu một tiến trình $D$ mới tinh gia nhập giữa chừng khi `pass` các tiến trình kia đã lên tới 10.000 mà ta gán `pass(D) = 0`, $D$ sẽ độc chiếm CPU suốt một thời gian dài (do đó trong thực tế phải khởi tạo `pass(D)` bằng giá trị `pass` toàn cục hiện hành — tư tưởng trực tiếp dẫn sang Linux CFS).

### 3. Linux Completely Fair Scheduler (CFS)

Trong hơn 15 năm (từ Linux 2.6.23 năm 2007 cho tới Linux 6.5 năm 2023), **CFS** do Ingo Molnár thiết kế là bộ lập lịch chia sẻ tỷ lệ thực chiến phổ biến nhất hành tinh. Động lực hiệu năng của CFS cực kỳ thực tế: nghiên cứu kinh điển của Kanev et al. trên các trung tâm dữ liệu Google (ISCA 2015) chỉ ra rằng gần **20% chu kỳ CPU** bị tiêu tốn bên trong nhân HĐH, và **riêng bộ lập lịch chiếm tới ~5% tổng năng lực tính toán toàn datacenter**!

#### Cơ chế `vruntime`, `sched_latency` và `min_granularity`

Thay vì cố định một lát cắt cứng, CFS gán cho mỗi tiến trình một bộ đếm **thời gian chạy ảo (`vruntime` — virtual runtime)**. Khi tiến trình chạy trên CPU vật lý, `vruntime` của nó tăng lên; ở mỗi quyết định lập lịch, CFS luôn chọn tiến trình có **`vruntime` nhỏ nhất** để chạy tiếp.

Để cân bằng giữa tính công bằng tức thời và chi phí chuyển ngữ cảnh, CFS dùng hai tham số điều khiển:
- **`sched_latency`** (mặc định thường 48 ms): Cửa sổ thời gian mục tiêu mà trong đó mọi tiến trình sẵn sàng đều phải được chạy ít nhất một lượt. Với $n$ tiến trình ngang trọng số, lát cắt động của mỗi tiến trình là $\text{time\_slice} = \frac{\text{sched\_latency}}{n}$ (ví dụ $n = 4 \implies 12\text{ ms}$; khi 2 tiến trình kết thúc còn $n = 2$, lát cắt tự động nới rộng thành $24\text{ ms}$).
- **`min_granularity`** (mặc định thường 6 ms): Sàn dưới cứng cho lát cắt thời gian. Nếu $n = 10$, phép chia $48 / 10 = 4.8\text{ ms}$ sẽ bị CFS kẹp lên tối thiểu $6\text{ ms}$ để ngăn bão context switch làm sụp đổ hiệu năng.

Lưu ý rằng CFS kiểm tra thời gian chạy trong ngắt đồng hồ định kỳ (ví dụ mỗi 1 ms), nhưng vì `vruntime` được kế toán chính xác tới nano-giây nên ngay cả khi lát cắt không chia hết cho chu kỳ tick, về dài hạn chia sẻ CPU vẫn chính xác.

#### Trọng số theo `nice` và Bảng `prio_to_weight[40]`

CFS không dùng "vé" mà kế thừa mức **`nice`** cổ điển của Unix chạy từ **`-20`** (ưu tiên cao nhất) đến **`+19`** (ưu tiên thấp nhất), mặc định là `0`. Mỗi mức `nice` được ánh xạ sang một trọng số nguyên trong mảng `prio_to_weight[40]` của nhân Linux:

```c
static const int prio_to_weight[40] = {
 /* -20 */ 88761, 71755, 56483, 46273, 36291,
 /* -15 */ 29154, 23254, 18705, 14949, 11916,
 /* -10 */  9548,  7620,  6100,  4904,  3906,
 /*  -5 */  3121,  2501,  1991,  1586,  1277,
 /*   0 */  1024,   820,   655,   526,   423,
 /*   5 */   335,   272,   215,   172,   137,
 /*  10 */   110,    87,    70,    56,    45,
 /*  15 */    36,    29,    23,    18,    15,
};
```

Điểm thiên tài trong bảng trọng số này là nó tạo thành một **cấp số nhân với công bội xấp xỉ $1.25$** (mỗi bước giảm 1 đơn vị `nice` làm tăng ~10% thị phần CPU khi đấu cặp). Nhờ tính chất hàm mũ này, **chỉ hiệu số giữa hai mức `nice` mới quyết định tỷ lệ CPU**: cặp `(nice -5, nice 0)` cho tỷ lệ $3121 : 1024 \approx 3 : 1$, hoàn toàn giống hệt cặp `(nice 5, nice 10)` cho tỷ lệ $335 : 110 \approx 3 : 1$!

Công thức lát cắt thời gian và cập nhật `vruntime` tổng quát cho $n$ tiến trình của CFS:

$$\text{time\_slice}_k = \frac{\text{weight}_k}{\sum_{i=0}^{n-1} \text{weight}_i} \cdot \text{sched\_latency}$$

$$\text{vruntime}_i \leftarrow \text{vruntime}_i + \frac{\text{weight}_0}{\text{weight}_i} \cdot \text{runtime}_i \quad (\text{với } \text{weight}_0 = 1024)$$

Như vậy, tiến trình $A$ (`nice = -5`, trọng số 3121) tích lũy `vruntime` **chậm hơn gấp 3 lần** so với $B$ (`nice = 0`, trọng số 1024), nên $A$ nhận được $\frac{3}{4}$ CPU (36 ms) còn $B$ nhận $\frac{1}{4}$ CPU (12 ms).

#### Cây Đỏ–Đen (Red-Black Tree) và Bài toán Tiến trình Ngủ

Trên máy chủ có hàng nghìn tiến trình, duyệt danh sách liên kết ($O(n)$) mỗi mili-giây sẽ hủy hoại hiệu năng. CFS lưu trữ **riêng các tiến trình đang chạy hoặc sẵn sàng chạy** (`RUNNING`/`RUNNABLE`) trong một **Cây Đỏ–Đen (Red-Black Tree)** tự cân bằng sắp xếp theo khóa `vruntime` (tiến trình ngủ/I/O bị gỡ khỏi cây):

```text
                      [ 14 ]
                     /      \
               [ 9 ]          [ 21 ]
              /     \        /      \
          [ 5 ]    [ 10 ] [ 18 ]   [ 22 ]
          /               /             \
      [ 1 ]*           [ 17 ]          [ 24 ]

  * Nút cực trái (leftmost = min vruntime) được lưu cache con trỏ -> lấy trong O(1)!
```

Mọi thao tác chèn, xóa và cập nhật trên cây đỏ–đen đều có độ phức tạp $O(\log n)$, và việc lấy tiến trình kế tiếp (`rb_leftmost`) đạt $O(1)$!

Còn với **tiến trình ngủ chờ I/O lâu** (ví dụ $B$ ngủ 10 giây trong khi $A$ chạy liên tục), nếu giữ nguyên `vruntime` cũ của $B$ khi thức dậy, $B$ sẽ tụt hậu 10 giây và độc chiếm CPU suốt 10 giây liền làm chết đói $A$. CFS ngăn chặn điều này bằng cách **đặt lại `vruntime` của tiến trình vừa thức dậy bằng giá trị nhỏ nhất hiện có trên cây (`min_vruntime`)** (kèm một lượng thưởng nhỏ gọi là *sleeper bonus* trong các bản Linux thực tế để ưu ái tương tác). Dù tránh được starvation, giải pháp này cũng có đánh đổi: các tiến trình hay ngủ ngắn lặp đi lặp lại đôi khi không nhận đủ trọn vẹn thị phần CPU lý thuyết của mình (Arpaci-Dusseau & Culler, 1997).

---

## 2.4. Lập lịch Đa bộ xử lý (Multiprocessor Scheduling) (`cpu-sched-multi`)

Khi giới hạn vật lý về nhiệt năng và công suất khiến việc tăng xung nhịp một lõi CPU gặp bức tường chắn, toàn bộ ngành công nghiệp chuyển sang **bộ xử lý đa lõi (multicore processors)**. Thế nhưng một chương trình đơn luồng bình thường không tự động chạy nhanh hơn trên máy 16 lõi — nó cần đa luồng (concurrency) — và về phía hệ điều hành, bài toán lập lịch lập tức nảy sinh những thách thức phần cứng hoàn toàn mới.

> **Điểm mấu chốt**: Phần cứng đa lõi khác gì đơn lõi? Tại sao ta không thể đơn giản bê nguyên bộ lập lịch đơn nhân sang chạy trên máy nhiều CPU?

### Nền tảng Phần cứng Đa lõi: Cache, Cache Coherence và Đồng bộ hóa

Trên hệ thống đơn CPU, bộ nhớ đệm phần cứng (L1/L2/L3 cache) tăng tốc truy cập RAM từ hàng trăm nano-giây xuống chỉ vài nano-giây nhờ khai thác hai dạng **tính cục bộ (locality)**:
- **Tính cục bộ thời gian (Temporal Locality)**: Dữ liệu/lệnh vừa được truy cập rất có khả năng sẽ sớm bị truy cập lại (biến trong vòng lặp).
- **Tính cục bộ không gian (Spatial Locality)**: Khi truy cập địa chỉ $x$, chương trình có xu hướng sớm truy cập các địa chỉ lân cận $x$ (duyệt mảng tuần tự, thực thi lệnh liên tiếp).

Khi đặt nhiều CPU có bộ đệm riêng cùng nối vào một bộ nhớ chính dùng chung, vấn đề **Nhất quán Bộ đệm (Cache Coherence)** lập tức xuất hiện:

```text
    +-------+                 +-------+
    | CPU 1 |                 | CPU 2 |
    +---+---+                 +---+---+
    | Cache | [A: D -> D']    | Cache | (chưa có A)
    +---+---+                 +---+---+
        |                         |
  ======+=========================+=======  Shared Bus (Bus Snooping)
                     |
              +------+------+
              | Main Memory | [A: vẫn là D cũ nếu write-back chưa đẩy xuống!]
              +-------------+
```

Giả sử tiến trình chạy trên CPU 1 đọc giá trị `D` ở địa chỉ `A`, sửa thành `D'` trong cache ghi trễ (write-back cache) của CPU 1 rồi chưa kịp đẩy xuống RAM. Ngay lúc đó, HĐH chuyển tiến trình này sang chạy trên CPU 2! Nếu không có cơ chế bảo vệ, CPU 2 đọc địa chỉ `A` từ RAM sẽ lấy nhầm giá trị cũ `D`!

Phần cứng giải quyết bài toán này (trên kiến trúc bus) bằng kỹ thuật **Nghe lén Bus (Bus Snooping)** (Goodman, ISCA 1983) và các giao thức trạng thái dòng cache (như MESI/MOESI): mọi bộ đệm liên tục theo dõi các giao dịch ghi trên bus; khi phát hiện bản sao dữ liệu mình đang giữ bị CPU khác sửa đổi, nó lập tức **vô hiệu hóa (invalidate)** hoặc **cập nhật (update)** dòng cache tương ứng.

Tuy nhiên, **Cache Coherence phần cứng KHÔNG hề thay thế cho khóa đồng bộ hóa phần mềm (locks)**! Xét hàm xóa phần tử đầu danh sách liên kết `List_Pop()` (Hình 10.3 OSTEP):

```c
typedef struct __Node_t {
    int value;
    struct __Node_t *next;
} Node_t;

int List_Pop() {
    Node_t *tmp = head;       // Cả 2 luồng trên 2 CPU cùng đọc 1 con trỏ head!
    int value = head->value;
    head = head->next;
    free(tmp);                // Thảm họa: Double-free cùng một nút!
    return value;
}
```

Dù phần cứng đảm bảo cả hai CPU nhìn thấy giá trị `head` nhất quán, việc không bao bọc bằng `pthread_mutex_lock(&m)` / `unlock(&m)` vẫn khiến hai luồng đồng thời đọc cùng một `head`, trả về trùng giá trị và gây lỗi giải phóng bộ nhớ hai lần (**double free**). Nhưng ngược lại, việc dùng khóa lại là kẻ thù số một của **khả năng mở rộng (scalability)** khi số lõi CPU tăng lên.

### Ái lực Bộ đệm (Cache Affinity)

Một hệ quả hiệu năng quan trọng khác của phần cứng đa lõi là **Ái lực Bộ đệm (Cache Affinity)** (Torrellas et al., 1995): khi một tiến trình chạy trên CPU $k$, nó nạp đầy dữ liệu làm việc vào cache L1/L2 và bảng dịch địa chỉ TLB của chính CPU $k$. Lần sau tiến trình đó được lập lịch lại, chạy nó **tiếp tục trên CPU $k$** sẽ nhanh hơn rất nhiều so với chuyển sang CPU $j$ (nơi nó phải chịu hàng nghìn lượt cache miss lạnh để nạp lại toàn bộ dữ liệu). Do đó, một bộ lập lịch đa nhân thông minh phải ưu tiên giữ tiến trình bám lấy CPU quen thuộc của nó.

### Kiến trúc 1: Lập lịch Hàng đợi Đơn (SQMS — Single-Queue Multiprocessor Scheduling)

Cách tiếp cận trực diện nhất là giữ nguyên **một hàng đợi sẵn sàng toàn cục duy nhất** cho tất cả các CPU. Dù cực kỳ dễ kế thừa từ bộ lập lịch đơn nhân, SQMS vấp phải **hai nhược điểm nghiêm trọng**:

1. **Thiếu khả năng mở rộng (Poor Scalability)**: Mọi lõi CPU mỗi khi cần chọn tiến trình mới đều phải tranh giành **cùng một khóa toàn cục (single lock)** bảo vệ hàng đợi chung. Khi hệ thống có 16, 64 hay 128 lõi, tranh chấp khóa (lock contention) ngốn sạch thời gian CPU (Anderson, 1990).
2. **Phá hủy Ái lực Bộ đệm (Broken Cache Affinity)**: Giả sử có 5 tác vụ `A, B, C, D, E` chạy Round Robin trên 4 lõi CPU từ một hàng đợi chung:

```text
SQMS ngây thơ (5 việc trên 4 CPU -> mọi việc nhảy lung tung qua tất cả các lõi!):
CPU 0: | A | E | D | C | B | ...
CPU 1: | B | A | E | D | C | ...
CPU 2: | C | B | A | E | D | ...
CPU 3: | D | C | B | A | E | ...

SQMS cải tiến có cơ chế Affinity (cố định A..D, chỉ luân chuyển E):
CPU 0: | A | E | A | A | A | ...
CPU 1: | B | B | E | B | B | ...
CPU 2: | C | C | C | E | C | ...
CPU 3: | D | D | D | D | E | ...
```

Cách cải tiến cố định `A–D` và chỉ di chuyển `E` giúp bảo toàn cache cho đa số tác vụ (và luân phiên đổi vai trò tác vụ di chuyển ở chu kỳ sau để công bằng ái lực), nhưng làm bộ lập lịch trở nên phức tạp trong khi nút thắt khóa toàn cục vẫn không biến mất.

### Kiến trúc 2: Lập lịch Đa Hàng đợi (MQMS — Multi-Queue Multiprocessor Scheduling)

Để giải phóng nút thắt khóa, **MQMS** cấp cho **mỗi lõi CPU một hàng đợi lập lịch riêng biệt** (`Q0`, `Q1`, ...). Khi tiến trình mới đến, nó được gán vào một hàng đợi (theo ngẫu nhiên hoặc chọn hàng đợi ít việc nhất) và chạy độc lập trên CPU đó. MQMS đạt ngay **hai ưu điểm vượt trội**: mở rộng tự nhiên theo số lõi (hầu như không tranh chấp khóa giữa các CPU) và **tự động bảo toàn Cache Affinity**.

Tuy nhiên, MQMS lại đẻ ra một căn bệnh cố hữu mới: **Mất cân bằng Tải (Load Imbalance)**. Xét hệ thống 2 CPU ban đầu có `Q0 = {A, C}` và `Q1 = {B, D}`:
- Khi $C$ hoàn tất, ta còn `Q0 = {A}` và `Q1 = {B, D}` $\implies$ Tiến trình $A$ độc chiếm CPU 0 và nhận **gấp đôi** lượng CPU so với $B$ và $D$!
- Tệ hơn nữa, nếu cả $A$ lẫn $C$ đều hoàn tất, ta còn `Q0 = {}` và `Q1 = {B, D}` $\implies$ **CPU 0 ngồi chơi hoàn toàn nhàn rỗi** trong khi CPU 1 phải gánh cả hai việc!

> **Điểm mấu chốt**: Làm thế nào MQMS khắc phục tình trạng mất cân bằng tải mà không đánh mất lợi thế về mở rộng và ái lực cache?

Giải pháp là **Di chuyển Tiến trình (Migration)** giữa các hàng đợi:
- Khi CPU 0 rỗng còn CPU 1 có `{B, D}`, chỉ cần di chuyển một lần duy nhất ($B$ hoặc $D$ sang CPU 0) là cân bằng hoàn hảo.
- Trong kịch bản khó hơn (`Q0 = {A}`, `Q1 = {B, D}`), một lần di chuyển đơn lẻ không bao giờ chia đều 3 việc cho 2 CPU — hệ thống buộc phải thực hiện **di chuyển liên tục (continuous migration)**: sau vài lát cắt, chuyển $B$ sang cạnh tranh với $A$ trên CPU 0 để $D$ chạy một mình trên CPU 1, rồi lại xoay tua để tổng thị phần CPU của cả ba tiến trình đều hội tụ về $\frac{2}{3}$ lõi!

Cơ chế quyết định di chuyển phổ biến nhất là **Đánh cắp Công việc (Work Stealing)** (lấy cảm hứng từ ngôn ngữ song song Cilk-5 của Frigo, Leiserson & Randall, PLDI 1998): một hàng đợi ít việc (hoặc rỗng) sẽ định kỳ **"nhìn trộm" (peek)** sang hàng đợi của các CPU khác; nếu thấy hàng đợi đích nhiều việc hơn đáng kể, nó sẽ khóa hàng đợi đích và "đánh cắp" một hoặc vài tiến trình về chạy. Ở đây lại xuất hiện bài toán hằng số ma thuật cho **chu kỳ nhìn trộm (peek interval)**: nhìn quá thường xuyên sẽ tái tạo tranh chấp khóa và làm mất tính mở rộng của MQMS; nhìn quá thưa sẽ khiến hệ thống chịu mất cân bằng tải kéo dài.

Trong lịch sử nhân Linux, cả hai kiến trúc đều từng được chứng minh thực tiễn: bộ lập lịch **`O(1)`** (ưu tiên kiểu MLFQ) và **`CFS`** đều dùng **MQMS** (mỗi CPU một runqueue riêng kèm cân bằng tải phân cấp), trong khi bộ lập lịch **`BFS`** (Brain Fuck Scheduler của Con Kolivas — nhắm vào độ trễ thấp trên máy tính cá nhân ít lõi) lại chọn **SQMS** kết hợp ý tưởng EEVDF!

:::concept Tam giác Đánh đổi của Lập lịch Đa lõi và Hiện tượng Tăng tốc Siêu tuyến tính (Super-linear Speedup)
Mọi bộ lập lịch đa nhân thực tế đều phải cân bằng bên trong một **tam giác lực xung khắc nhau**:

```text
                    Khả năng mở rộng (Scalability)
                    [Giảm tranh chấp khóa toàn cục]
                                  /\
                                 /  \
                                /    \
                               /      \
                              /________\
            Ái lực Bộ đệm                  Cân bằng Tải
           (Cache Affinity)               (Load Balance)
       [Giữ nguyên lõi cũ]          [Di chuyển sang lõi rảnh]
```

- Muốn tối đa **Cân bằng Tải** (di chuyển ngay khi lõi khác rảnh) sẽ liên tục phá vỡ **Ái lực Bộ đệm** và tăng chi phí khóa giữa các lõi.
- Muốn tối đa **Ái lực Bộ đệm** và **Mở rộng** (khóa chặt tiến trình vào từng lõi) sẽ làm bùng phát **Mất cân bằng Tải**.

Một hệ quả kiến trúc cực kỳ thú vị được khảo sát trong bài tập mô phỏng `multi.py` cuối Chương 10 OSTEP là hiện tượng **Tăng tốc Siêu tuyến tính (Super-linear Speedup)**: về lý thuyết đơn giản, chạy 3 tác vụ trên 3 CPU chỉ có thể nhanh gấp tối đa 3 lần so với 1 CPU. Nhưng giả sử mỗi tác vụ có tập dữ liệu làm việc (working set) là 100 KB, và mỗi lõi CPU sở hữu bộ đệm riêng 100 KB:
- Trên **1 CPU**, 3 tác vụ (tổng 300 KB) liên tục đẩy dữ liệu của nhau ra khỏi cache 100 KB (**cache thrashing**), khiến mọi tác vụ chạy ở tốc độ RAM chậm chạp!
- Trên **3 CPU** (nhờ MQMS + Cache Affinity), mỗi tác vụ nằm trọn vẹn trong cache 100 KB của riêng CPU mình, đạt tốc độ cache nóng (nhanh gấp 2–3 lần tốc độ RAM) $\implies$ tốc độ tổng thể có thể vượt xa hệ số $3\times$ (ví dụ đạt $5\times$–$6\times$)! Điều đó chứng tỏ **Cache Affinity không phải chi tiết tối ưu nhỏ lẻ mà là đòn bẩy hiệu năng mang tính bậc thang**.
:::

:::modern2026 Từ CFS đến Cách mạng Lập lịch Linux 2024–2026: EEVDF, Lõi lai P-core/E-core và `sched_ext` eBPF | status=evolved
Ngay ở phần kết Chương 9 OSTEP (bản cập nhật mới nhất), các tác giả đã nhắc tới sự thay đổi lịch sử của nhân Linux. Tính đến giai đoạn **Linux 6.6 – 6.12+ (năm 2026)**, nghệ thuật lập lịch CPU đã trải qua ba cuộc chuyển mình sâu sắc:

1. **Linux EEVDF (Earliest Eligible Virtual Deadline First) chính thức thay thế CFS (từ Linux 6.6+)**:
   - CFS từng gặp rất nhiều khó khăn với các tác vụ nhạy cảm độ trễ (âm thanh, khung hình UI, RPC microservices), buộc các nhà phát triển nhân phải chắp vá hàng loạt mẹo heuristic khó kiểm soát (`START_DEBIT`, `GENTLE_FAIR_SLEEPERS`, `LAST_BUDDY`, `sched_latency`...).
   - Dựa trên thuật toán toán học kinh điển của Ion Stoica & Hussein Abdel-Wahab (1995), Peter Zijlstra đã tái thiết kế hoàn toàn bộ lập lịch công bằng của Linux bằng **EEVDF**. Hai khái niệm cốt lõi thay đổi cuộc chơi:
     - **Độ trễ công bằng (`Lag`)**: Với mỗi tiến trình $i$, gọi $V$ là thời gian ảo trung bình có trọng số của hệ thống và $v_i$ là `vruntime` của tiến trình $i$. Độ lệch $\text{lag}_i = V - v_i$ đo chính xác tiến trình đang bị "nợ" CPU ($\text{lag}_i > 0$) hay đã "ứng trước" CPU ($\text{lag}_i < 0$). Một tiến trình chỉ được coi là **Hợp lệ (Eligible)** để tranh cử khi $\text{lag}_i \ge 0$ (tức chưa tiêu lố phần của mình).
     - **Hạn chót ảo (`Virtual Deadline`)**: Thay vì chỉ chọn `vruntime` nhỏ nhất, mỗi tiến trình có một yêu cầu lát cắt mong muốn $r_i$ (mặc định là `slice` cơ sở, hoặc ngắn hơn cho tác vụ cần độ trễ thấp) và được tính **hạn chót ảo**:
       $$vd_i = v_i + \frac{r_i}{w_i}$$
       Trong tập tất cả các tiến trình **hợp lệ (eligible)**, EEVDF luôn chọn tiến trình có **$vd_i$ sớm nhất** (vẫn lưu trên cây đỏ–đen mở rộng — augmented RB-tree — với độ phức tạp $O(\log n)$)!
   - **Hệ quả đột phá**: Một tiến trình cần phản hồi cực nhanh chỉ cần xin lát cắt $r_i$ nhỏ hơn (ví dụ 0.5 ms thay vì 3 ms) — nó lập tức có hạn chót ảo $vd_i$ sớm hơn và được chạy ngay **mà vẫn giữ nguyên tổng thị phần CPU công bằng dài hạn** theo đúng trọng số $w_i$! Tác vụ nặng chạy lô xin $r_i$ lớn sẽ có ít context switch hơn và giữ cache ấm hơn. Toàn bộ các heuristic chắp vá của CFS bị loại bỏ gọn gàng.

2. **Lập lịch Lõi lai Bất đối xứng (Hybrid Core Scheduling — P-core / E-core, Intel Thread Director & EAS)**:
   - Giả định của OSTEP rằng mọi lõi CPU đều giống hệt nhau (Symmetric Multiprocessing — SMP) không còn đúng trên đa số máy tính và điện thoại năm 2026: bộ xử lý Apple Silicon (M-series), ARM big.LITTLE/DynamIQ và Intel Core (Meteor/Arrow/Lunar Lake) đều kết hợp **lõi hiệu năng cao (P-core)** và **lõi tiết kiệm điện (E-core)** có năng lực tính toán (IPC), tập lệnh và đường cong tiêu thụ điện năng khác hẳn nhau.
   - Nhân Linux kết hợp **EAS (Energy-Aware Scheduling)** (tính toán mức năng lượng tiêu thụ theo từng tần số DVFS của từng cụm lõi) cùng **phản hồi phần cứng thời gian thực** như **Intel Thread Director** (HFI — Hardware Feedback Interface): phần cứng theo dõi trực tiếp dòng lệnh của mỗi luồng (đang tính toán nặng vector/FP hay đang chờ bộ nhớ/spin-wait) ở cấp độ micro-giây rồi báo gợi ý để nhân đặt luồng tính toán nặng lên P-core và luồng nền/chờ bộ nhớ xuống E-core. Đồng thời trên máy chủ 128–256 lõi đa chiplet (AMD EPYC / Intel Xeon), bộ lập lịch MQMS phân cấp phải nhận thức đầy đủ tô-pô **NUMA node** và **miền chia sẻ L3 Cache (CCX/CCD)** để chỉ đánh cắp công việc từ lõi gần nhất trước khi băng qua liên kết liên-socket đắt đỏ.

3. **`sched_ext` (Extensible Scheduler Class bằng eBPF — hợp nhất chính thức từ Linux 6.12)**:
   - Lần đầu tiên trong lịch sử nhân Linux, nguyên lý **Tách biệt Chính sách và Cơ chế** đạt tới đỉnh cao tuyệt đối: **`sched_ext`** cho phép lập trình viên triển khai toàn bộ chính sách lập lịch CPU bằng các chương trình **eBPF** nạp động vào nhân (không cần biên dịch lại kernel hay reboot máy!).
   - Bộ kiểm chứng eBPF (eBPF verifier) cùng cơ chế watchdog tự động đảm bảo rằng nếu bộ lập lịch tùy biến gặp lỗi hoặc làm đói một luồng quá hạn (ví dụ 30 giây), nhân lập tức gỡ bỏ nó và quay về EEVDF an toàn mà không bao giờ gây kernel panic. Điều này mở ra kỷ nguyên **bộ lập lịch chuyên biệt theo tải công việc**: Meta vận hành `scx_rusty` trên hàng trăm nghìn máy chủ để tối ưu miền L3/NUMA; cộng đồng Linux desktop và gaming (như SteamOS / Valve) triển khai `scx_lavd` (Latency-criticality Aware Virtual Deadline) giảm mạnh độ giật khung hình (frame-time jitter) dưới tải nặng.
:::

---

## Tóm tắt Trọng tâm Chương 2

1. **Khung phân tích lập lịch cơ bản**: Giữa hai độ đo cốt lõi là **Turnaround Time** và **Response Time** luôn tồn tại đánh đổi căn bản. FIFO dễ dính **Convoy Effect**; **SJF/STCF** tối ưu Turnaround Time nhưng bất khả thi vì đòi hỏi biết trước thời gian chạy và kém tương tác; **Round Robin** tối ưu Response Time (với điều kiện chọn lát cắt đủ lớn để khấu hao chi phí context switch và cache miss) nhưng tệ về Turnaround Time. Tích hợp I/O bằng cách coi mỗi CPU burst là một tác vụ con giúp chồng lấp tối đa CPU và đĩa.
2. **MLFQ**: Học từ lịch sử chạy để xấp xỉ STCF và RR mà không cần tiên tri. Năm quy tắc kinh điển giải quyết trọn vẹn bài toán ưu tiên việc ngắn/tương tác (Quy tắc 1–3), chống **chơi xấu (gaming)** bằng kế toán tổng định mức (Quy tắc 4 hợp nhất), và chống **đói CPU (starvation)** cũng như đổi pha hành vi bằng **Priority Boost** định kỳ (Quy tắc 5).
3. **Chia sẻ Tỷ lệ**: **Lottery Scheduling** nhẹ, không trạng thái toàn cục nhưng chỉ đúng theo xác suất dài hạn; **Stride Scheduling** xác định tuyệt đối theo chu kỳ nhưng có trạng thái `pass` toàn cục; **Linux CFS** thực chiến hóa tư tưởng công bằng bằng `vruntime`, bảng trọng số hàm mũ `prio_to_weight[40]`, cây đỏ–đen $O(\log n)$ và chuẩn hóa `min_vruntime` khi tiến trình thức dậy.
4. **Đa bộ xử lý & Tương lai 2026**: Phần cứng đa lõi đặt ra bài toán **Cache Coherence** (phần cứng lo), **Đồng bộ hóa** (khóa phần mềm lo) và **Cache Affinity**. **SQMS** dễ làm nhưng nghẽn khóa và phá cache; **MQMS** mở rộng tốt và giữ cache ấm nhưng cần **Work Stealing / Migration** trị mất cân bằng tải. Trong kỷ nguyên 2026, **EEVDF** thay thế CFS bằng khái niệm Eligible Lag + Virtual Deadline, lập lịch lõi lai nhận thức **P-core/E-core**, và **`sched_ext` eBPF** cho phép lập trình hóa chính sách lập lịch theo từng ứng dụng.
