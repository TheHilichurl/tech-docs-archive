# Chương 1: Mô hình Lỗi Mạng, Thời gian, Nhân quả & Định lý Phân tán

Trước khi viết một dòng mã sao chép hay bầu cử thủ lĩnh nào, kỹ sư hệ thống phân tán phải đối mặt với ba sự thật phũ phàng của thế giới vật lý: **mạng có thể chậm vô hạn**, **không có chiếc đồng hồ chung nào đáng tin cậy hoàn toàn**, và **chính lý thuyết toán học đặt ra các giới hạn bất khả vượt qua** (như FLP và CAP). Chương này đặt nền móng hình thức và trực giác vận hành cho toàn bộ các chương còn lại.

---

## 1. Mô hình Mạng & Hệ thống Phân cấp Lỗi Phân tán

### Lớp 1 — Bài toán & Trực giác thực tế

Nếu giao thức mạng TCP bảo đảm truyền lại gói mất và xếp đúng thứ tự byte (xem chi tiết phần tầng giao vận tại sách *Mạng Máy tính*), tại sao các kỹ sư phân tán vẫn liên tục mất ngủ vì lỗi mạng? Câu trả lời nằm ở **sự mơ hồ của im lặng (ambiguity of timeout)**.

Khi dịch vụ $A$ gửi một yêu cầu trừ tiền sang nút $B$ và chờ $2{,}000\text{ ms}$ không thấy phản hồi, giao thức mạng chỉ trả về một trạng thái duy nhất là `ETIMEDOUT`. Nhưng phía bên kia sợi cáp quang có thể đang xảy ra một trong sáu tình huống trái ngược hoàn toàn: yêu cầu bị rớt trước khi tới $B$; yêu cầu đang nằm kẹt trong hàng đợi bộ đệm switch (*bufferbloat*); $B$ đang bị đóng băng do *Stop-the-World GC* hoặc tráo trang đĩa (xem *OSTEP*); $B$ đã xử lý xong và ghi xuống đĩa rồi mới cúp nguồn; hoặc $B$ đã trả lời xong nhưng gói phản hồi bị tường lửa làm rớt. Vì không thể phân biệt "đã chết" với "đang rất chậm", mọi thiết kế giao thức phân tán đều phải khai báo rõ ràng nó giả định **mô hình mạng** và **mô hình lỗi** nào.

### Lớp 2 — Giải phẫu Cơ chế: Ba Mô hình Đồng bộ Mạng & Bốn Lớp Lỗi Nút

Trong lý thuyết phân tán, độ mạnh của một thuật toán phụ thuộc trực tiếp vào giả định về thời gian truyền tin:

| Mô hình Mạng | Giả định Độ trễ Tin nhắn & Đồng hồ | Thực tế Hạ tầng | Khả năng Giải Đồng thuận Tất định |
| :--- | :--- | :--- | :--- |
| **Đồng bộ (Synchronous)** | Mọi tin nhắn tới đích trong chặn trên $\Delta$ cố định; trôi đồng hồ bị chặn trên chặt $\rho$. | Chỉ gần đúng trong bus phần cứng thời gian thực (CAN bus, FPGA/chiplet). **Không tồn tại trên IP/Cloud.** | Giải được dễ dàng bằng vòng đếm timeout cứng. |
| **Bất đồng bộ (Asynchronous)** | Không có bất kỳ chặn trên nào cho độ trễ mạng hay tốc độ xử lý; tin nhắn có thể trễ $1\text{ ms}$ hoặc $10\text{ ngày}$. | Mô hình bi quan nhất cho mạng Internet/LAN đang nghẽn hoặc VM bị treo vô hạn. | **Bất khả thi** theo định lý FLP (chỉ cần 1 nút sập). |
| **Đồng bộ Từng phần (Partial Synchrony)** | Mạng có thể bất đồng bộ hỗn loạn trong một giai đoạn, nhưng sau thời điểm **GST** (*Global Stabilization Time*), độ trễ bị chặn bởi $\Delta$ chưa biết trước. | Mô hình chuẩn của thực tế Internet & Cloud Datacenter (99.9% thời gian ổn định, thi thoảng bão mạng/GC). | **An toàn (Safety) luôn đúng**; **Sống (Liveness)** đạt được sau GST. |

Song song với mạng, hành vi hỏng của một nút (node) được phân loại theo bốn bậc tăng dần độ khó:

1. **Crash-Stop (Fail-Stop):** Nút hỏng bằng cách dừng hẳn và không bao giờ chạy lại (hoặc mất sạch RAM không khôi phục).
2. **Crash-Recovery (Fail-Recovery):** Sát thực tế nhất — nút có thể sập bất kỳ lúc nào và khởi động lại sau đó với đĩa cứng (*stable storage* chứa WAL/Raft log) còn nguyên vẹn nhưng bộ nhớ RAM bị xóa sạch. Đây là mô hình mặc định của Raft, Paxos và mọi cơ sở dữ liệu hiện đại.
3. **Omission Fault:** Nút vẫn chạy nhưng thỉnh thoảng làm rơi gói gửi đi (*send omission*) hoặc làm rơi gói nhận về (*receive omission*).
4. **Byzantine Fault:** Nút có thể hành xử tùy ý — im lặng, nói dối mâu thuẫn với các nút khác (gửi cho $A$ giá trị $X$ nhưng gửi cho $B$ giá trị $Y$), hoặc bị hacker chiếm quyền kiểm soát. Các thuật toán như PBFT, Tendermint/CometBFT chịu được tối đa $f$ nút Byzantine khi tổng số nút $N \ge 3f + 1$ (do có thể có $f$ nút im lặng và $f$ nút nói dối đồng thời, đòi hỏi $N - f \ge 2f + 1$). Trong trung tâm dữ liệu nội bộ tin cậy, chi phí $3f+1$ và chữ ký mật mã của Byzantine hiếm khi đáng giá bằng mô hình Crash-Recovery $2f+1$.

```text
MÔ HÌNH LỖI & NGƯỠNG CHỊU LỖI QUORUM TỐI THIỂU
=========================================================================
Crash-Recovery (Raft / Paxos / etcd / CockroachDB):
  N = 2f + 1  --->  f=1 cần N=3 | f=2 cần N=5 | Quorum Q = f + 1

Byzantine Fault Tolerant (PBFT / CometBFT / HotStuff):
  N = 3f + 1  --->  f=1 cần N=4 | f=2 cần N=7 | Quorum Q = 2f + 1
  Lý do: f nút hỏng có thể im lặng -> chỉ chắc chắn đợi được (N - f) phiếu;
         trong (N - f) phiếu đó có thể lẫn thêm f kẻ nói dối -> cần phần
         trung thực áp đảo: (N - f) - f > f  ===>  N > 3f  ===>  N >= 3f + 1!
```

### Lớp 3 — Đánh giá 2026 & Bẫy Hạ tầng Đám mây

Trên hạ tầng đám mây năm 2026 (AWS/GCP/Kubernetes), ranh giới giữa Crash-Recovery và Omission/Asymmetry trở nên tinh vi hơn do mạng định nghĩa bằng phần mềm (SDN) và *gray failures*. Một card mạng lỗi có thể làm rớt 40% gói tin lớn (MTU 1500B) trong khi gói ICMP `ping` nhỏ vẫn thông suốt, hoặc nút $A$ và $B$ mất kết nối trực tiếp nhưng cả hai đều nói chuyện được với $C$ (*non-transitive network partition*). Mọi thiết kế giao thức năm 2026 phải giả định **Partial Synchrony** và kiểm thử cả phân mảnh bất đối xứng thay vì chỉ giả định đứt đôi cụm đối xứng.

---

## 2. Định lý Bất khả thi FLP (FLP Impossibility)

### Lớp 1 — Bài toán & Trực giác thực tế

Năm 1985, ba nhà khoa học Michael Fischer, Nancy Lynch và Michael Paterson công bố một kết quả chấn động (đoạt giải Dijkstra Prize): **trong một mạng bất đồng bộ hoàn toàn, không một thuật toán đồng thuận tất định nào có thể bảo đảm vừa không bao giờ quyết định sai (Safety) vừa chắc chắn luôn ra được quyết định (Liveness), ngay cả khi chỉ có đúng 1 nút bị sập êm ái.**

Thoạt nghe điều này có vẻ vô lý: nếu chỉ có 1 nút sập trong cụm 5 nút, 4 nút còn lại thừa sức bỏ phiếu quyết định! Nhưng cái bẫy nằm ở chỗ trong mạng bất đồng bộ, 4 nút không hề có đồng hồ giới hạn để biết nút thứ 5 thực sự đã chết hay chỉ đang phản hồi chậm thêm một chút.

### Lớp 2 — Giải phẫu Chứng minh Trực giác (Bivalent Configurations)

:::concept Giải phẫu Chứng minh Định lý FLP (Fischer–Lynch–Paterson, 1985)
Xét bài toán đồng thuận nhị phân đơn giản nhất: mỗi nút khởi tạo với bit đầu vào `0` hoặc `1`, và cả cụm phải đồng loạt chọn một giá trị duy nhất (`0` hoặc `1`) khớp với một trong các đầu vào. Cấu hình toàn cục của cụm tại một thời điểm được chia làm hai loại:
- **Univalent (0-valent hoặc 1-valent):** Bất kể lịch trình phân phối tin nhắn nào tiếp theo, kết quả cuối cùng của cụm đã được định đoạt chắc chắn là `0` (hoặc `1`).
- **Bivalent (Lưỡng trị):** Từ cấu hình này, tùy thuộc vào việc tin nhắn nào đến trước hay nút nào tạm chậm lại, cụm vẫn có khả năng kết thúc ở `0` lẫn kết thúc ở `1`.

Chứng minh FLP đi theo 2 bước:
1. **Khởi đầu phải có ít nhất 1 cấu hình Bivalent:** Nếu đầu vào toàn `0` thì phải ra `0` (0-valent); toàn `1` phải ra `1` (1-valent). Nếu ta lật từng bit đầu vào từ `0` sang `1`, phải tồn tại hai cấu hình hàng xóm chỉ khác nhau đúng 1 nút $p$ sao cho một bên ép ra `0` và bên kia ép ra `1`. Giả sử ta giữ nút $p$ bị trì hoãn (tương đương giả vờ $p$ chết trước khi kịp gửi tin), các nút còn lại không thể phân biệt được hai đầu vào nên buộc phải đi về cùng một kết quả — dẫn đến mâu thuẫn, trừ phi cấu hình chung trước đó là **Bivalent**!
2. **Bộ lập lịch đối kháng (Adversary) luôn đẩy tiếp được sang một cấu hình Bivalent khác:** Từ một cấu hình Bivalent $C$, nếu có một sự kiện $e = (p, m)$ đưa hệ thống vào vùng quyết định 0-valent hoặc 1-valent, bộ lập lịch đơn giản chỉ cần **trì hoãn** tin nhắn $m$ tới nút $p$ (gửi đi mọi tin nhắn khác trước), đẩy hệ thống trượt sang một cấu hình Bivalent mới $C'$, rồi mới thả tin nhắn $m$ vào lúc muộn hơn! Lặp lại vô hạn bước như vậy tạo ra một kịch bản chạy hợp lệ trong mạng bất đồng bộ nhưng **không bao giờ dừng lại được**.
:::

Vì lý thuyết FLP là định lý toán học tuyệt đối không thể phá vỡ bằng kỹ thuật lập trình, mọi hệ thống thực tế vượt qua FLP bằng một trong ba lối thoát hợp lệ (tức thay đổi giả định đầu vào của định lý):

1. **Hạ xuống Đồng bộ Từng phần (Partial Synchrony):** Dùng trong **Raft, Multi-Paxos, Viewstamped Replication**. Tính đúng đắn (*Safety* — không bao giờ ghi 2 giá trị mâu thuẫn) luôn được giữ vững bất kể mạng chậm hay đứt ra sao; chỉ có tiến trình bầu cử (*Liveness*) tạm ngừng khi mạng hỗn loạn và tự động hoàn tất ngay khi mạng yên ổn vượt quá khoảng `election_timeout` (sau GST).
2. **Ngẫu nhiên hóa (Randomization):** Dùng trong **Ben-Or** hay **HoneyBadgerBFT**. Dùng tung đồng xu ngẫu nhiên để phá vỡ đối xứng vô tận của bộ lập lịch; thuật toán vẫn chạy trong mạng bất đồng bộ hoàn toàn với xác suất hội tụ tiến tới $1$ khi số vòng $k \to \infty$ (Randomized Liveness).
3. **Bộ phát hiện Lỗi (Unreliable Failure Detectors $\diamond W$ / $\diamond S$):** Đóng gói các giả định thời gian vào một thành phần trừu tượng bên ngoài giao thức cốt lõi.

### Lớp 3 — Đánh giá 2026 & Ý nghĩa Thực chiến

Định lý FLP lý giải một nguyên tắc kiến trúc vàng năm 2026: **Không bao giờ đánh đổi Safety để cứu Liveness khi mạng bất ổn.** Khi một cụm etcd hay CockroachDB mất đa số nút do đứt mạng, nó *cố ý từ chối ghi* (treo Liveness) thay vì mạo hiểm bầu ra hai Leader song song. Hiểu FLP giúp bạn giải thích ngay lập tức vì sao việc tăng `timeout` quá thấp không làm hệ thống "nhanh hơn" mà chỉ làm các nút liên tục bầu lại Leader và giậm chân tại chỗ trong một vòng lặp Bivalent thực tế!

---

## 3. Đồng hồ Vật lý, NTP Drift, TrueTime & Hybrid Logical Clocks (HLC)

### Lớp 1 — Bài toán & Trực giác thực tế

Nếu hai người dùng ở Tokyo và Frankfurt cùng nhấn nút sửa một bản ghi gần như cùng lúc, bản ghi nào thắng? Câu trả lời tưởng chừng hiển nhiên nhất của lập trình viên là gắn `updated_at = time.Now()` rồi chọn số lớn hơn. Nhưng trong Linux và các hệ điều hành hiện đại, tồn tại hai loại đồng hồ hoàn toàn khác biệt với hai mục đích trái ngược nhau:

- **Time-of-Day Clock (`CLOCK_REALTIME` / `System.currentTimeMillis()`):** Trả về ngày giờ lịch (Unix epoch), có thể bị dịch vụ **NTP** chỉnh nhảy vọt tới tương lai hoặc **nhảy lùi về quá khứ** để khớp với đồng hồ nguyên tử chuẩn. **Tuyệt đối cấm dùng để đo khoảng thời gian (`elapsed = t2 - t1`) hay làm Lease Timeout!**
- **Monotonic Clock (`CLOCK_MONOTONIC` / `time.monotonic()` / `QueryPerformanceCounter`):** Chỉ đếm tiến đều từ một mốc khởi động tùy ý trên **một máy duy nhất**, không bao giờ nhảy lùi, nhưng giá trị thô của nó **vô nghĩa hoàn toàn khi đem so sánh giữa hai máy chủ khác nhau**.

### Lớp 2 — Giải phẫu Cơ chế: NTP Drift, Google TrueTime & HLC

Bộ dao động thạch anh trên bo mạch chủ máy chủ giá rẻ có độ trôi tự nhiên khoảng $\pm 50\text{--}200\text{ ppm}$ ($100\text{ ppm} \approx 8.64\text{ giây/ngày}$). Dịch vụ NTP đồng bộ định kỳ qua UDP thường chỉ đạt độ chính xác vài mili-giây trên mạng LAN tốt và $10\text{--}100\text{ ms}$ qua Internet vì NTP chỉ đo được thời gian khứ hồi RTT rồi giả định độ trễ chiều đi bằng đúng nửa RTT ($RTT/2$). Nếu đường truyền bị bất đối xứng (chiều đi $5\text{ ms}$, chiều về $45\text{ ms}$), NTP sẽ đặt đồng hồ lệch hẳn $20\text{ ms}$! Tệ hơn nữa, một số hệ điều hành khi đồng bộ *step* hoặc chèn giây nhuận (leap second) làm `CLOCK_REALTIME` đi giật lùi.

Để giải quyết triệt để vấn đề thời gian thực toàn cầu, hai kiến trúc đỉnh cao đã ra đời:

#### 1. Google TrueTime API (Phần cứng GPS + Đồng hồ Nguyên tử)
Thay vì trả về một con số thời điểm giả tạo độ chính xác, **TrueTime** trong Google Spanner trả về một **khoảng bất định** `TT.now() -> [earliest, latest]` bảo đảm chắc chắn thời gian vật lý thực $t_{\text{abs}}$ nằm trong đoạn $[t - \varepsilon, t + \varepsilon]$, với $\varepsilon$ được giữ rất nhỏ (thường $1\text{--}7\text{ ms}$) nhờ hai nguồn đồng bộ độc lập trong mỗi datacenter: bộ thu **GPS** (nhận biết lỗi ăng-ten, nhiễu thời tiết) và **đồng hồ nguyên tử Rubidium** (chạy ổn định ngay cả khi GPS mất tín hiệu trong thời gian ngắn).

Để bảo đảm nếu giao dịch $T_2$ bắt đầu sau khi $T_1$ đã hoàn tất theo thời gian thực thì chắc chắn $s_1 < s_2$, Spanner áp dụng **Commit Wait**:
1. Giao dịch $T_1$ chọn timestamp $s_1 = \text{TT.now().latest}$ khi chuẩn bị commit.
2. Trước khi trả lời thành công cho client và mở khóa, $T_1$ **ngủ chờ** cho tới khi $\text{TT.now().earliest} > s_1$ (tức chờ tối đa khoảng $2\varepsilon \approx 2\text{--}14\text{ ms}$). Nhờ đợi qua hết bán kính bất định $\varepsilon$, mọi giao dịch $T_2$ khởi phát sau thời điểm $T_1$ trả lời đều chắc chắn lấy được $s_2 \ge \text{TT.now().latest} > s_1$!

#### 2. Hybrid Logical Clocks (HLC) — Không cần GPS/Atomic Clock
Các hệ thống mã nguồn mở và chạy trên Cloud công cộng (CockroachDB, YugabyteDB, MongoDB cluster time) không có quyền truy cập vào đồng hồ nguyên tử vật lý. Thay vào đó, chúng sử dụng **Hybrid Logical Clock (HLC)** do Kulkarni et al. (2014) đề xuất. Mỗi dấu thời gian HLC là một cặp `(pt, lc)`:
- `pt` (*physical time*): luôn bám sát `max(pt_old, physical_wall_clock, pt_msg)` nên không bao giờ đi giật lùi khi NTP nhảy lùi!
- `lc` (*logical counter*): đếm số sự kiện nhân quả xảy ra trong cùng một mili-giây/nano-giây vật lý hoặc khi nhận được tin nhắn từ nút có đồng hồ vật lý chạy nhanh hơn một chút.

```python
# hlc_demo.py — Cài đặt chuẩn thuật toán cập nhật Hybrid Logical Clock (HLC)
class HybridLogicalClock:
    def __init__(self, wall_fn, max_offset_ms=500):
        self.pt = 0          # Physical component (ms)
        self.lc = 0          # Logical counter
        self.wall_fn = wall_fn
        self.max_offset_ms = max_offset_ms

    def now_local_event(self):
        phys = self.wall_fn()
        pt_old = self.pt
        self.pt = max(pt_old, phys)
        if self.pt == pt_old:
            self.lc += 1
        else:
            self.lc = 0
        return (self.pt, self.lc)

    def receive_event(self, msg_pt, msg_lc):
        phys = self.wall_fn()
        if msg_pt - phys > self.max_offset_ms:
            raise RuntimeError(f"Clock skew vuot nguong {self.max_offset_ms}ms!")
        pt_old = self.pt
        self.pt = max(pt_old, msg_pt, phys)
        if self.pt == pt_old == msg_pt:
            self.lc = max(self.lc, msg_lc) + 1
        elif self.pt == pt_old:
            self.lc += 1
        elif self.pt == msg_pt:
            self.lc = msg_lc + 1
        else:
            self.lc = 0
        return (self.pt, self.lc)

# Thử nghiệm khi đồng hồ vật lý nút B chậm hơn nút A 15ms:
hlc_a = HybridLogicalClock(lambda: 1015)
hlc_b = HybridLogicalClock(lambda: 1000)
t_a = hlc_a.now_local_event()               # (1015, 0)
t_b = hlc_b.receive_event(*t_a)             # B nhận tin từ A -> (1015, 1) > (1015, 0)!
t_b2 = hlc_b.now_local_event()              # Đồng hồ vật lý B vẫn là 1000 -> (1015, 2)!
print("A event:", t_a, "-> B recv:", t_b, "-> B next:", t_b2)
```

Nhìn cách HLC vận hành: nó chỉ tốn đúng **64 bit** (ví dụ 48 bit cho `pt` + 16 bit cho `lc`), đọc từ nguồn đồng hồ vật lý chuẩn NTP nhưng **luôn tăng đơn điệu toàn phần** và **bảo toàn $100\%$ quan hệ nhân quả** ngay cả khi NTP của máy $B$ bị chậm hoặc nhảy lùi!

### Lớp 3 — Đánh giá 2026 & Bẫy Triển khai

:::modern2026 Đồng hồ trên Cloud Năm 2026: TrueTime vs AWS Time Sync vs HLC | status=evolved
Đến năm 2026, ngay cả ngoài hệ sinh thái Google Cloud Spanner, hạ tầng cloud thương mại cũng đã cải thiện mạnh về đồng bộ thời gian: **AWS Time Sync Service** sử dụng card mạng Nitro gắn đồng hồ tham chiếu phần cứng địa phương đạt sai số micro-giây ($\mu\text{s}$), còn giao thức **PTP (Precision Time Protocol / IEEE 1588)** dần xuất hiện trên các hạ tầng giao dịch tài chính và cluster bare-metal. Dù vậy, trên VM thông thường và multi-cloud, **HLC kết hợp cơ chế Read Restart** (khi phát hiện một bản ghi có HLC nằm trong vùng bất định $[t_{\text{read}}, t_{\text{read}} + \text{max\_offset}]$ — như cách CockroachDB xử lý) vẫn là chuẩn mặc định thực tế vì không phụ thuộc phần cứng chuyên dụng.
:::

---

## 4. Thời gian Logic: Lamport Timestamps vs Vector Clocks

### Lớp 1 — Bài toán & Trực giác thực tế

Nếu ta vứt bỏ hoàn toàn đồng hồ treo tường và chỉ quan tâm **sự kiện nào có khả năng gây ra sự kiện nào**, ta cần ngôn ngữ **Quan hệ Nhân quả (Causality)**. Trong bài báo kinh điển năm 1978, Leslie Lamport định nghĩa quan hệ **Happens-Before ($a \to b$)** như sau:
1. Nếu $a$ và $b$ xảy ra trên **cùng một tiến trình** và $a$ xảy ra trước $b$, thì $a \to b$.
2. Nếu $a$ là sự kiện **gửi một tin nhắn** và $b$ là sự kiện **nhận đúng tin nhắn đó**, thì $a \to b$.
3. Tính chất **bắc cầu**: Nếu $a \to b$ và $b \to c$, thì $a \to c$.

Nếu không có $a \to b$ lẫn $b \to a$, ta nói hai sự kiện **xảy ra đồng thời (concurrent)**, ký hiệu $a \parallel b$. Chú ý từ *concurrent* trong hệ thống phân tán **không có nghĩa là trùng thời gian vật lý** — nó thuần túy có nghĩa là *không có dòng thông tin nhân quả nào kết nối hai sự kiện đó* (hai sự kiện cách nhau hẳn 3 tiếng đồng hồ vẫn là *concurrent* nếu hai nút chưa trao đổi thông điệp nào từ lúc đó!).

### Lớp 2 — Giải phẫu Cơ chế: Lamport Clock vs Vector Clock

#### 1. Đồng hồ Lamport (`L(e)` — Số vô hướng)
Mỗi nút giữ 1 bộ đếm số nguyên $L_i = 0$:
- Trước mỗi sự kiện nội bộ hoặc gửi tin: $L_i \leftarrow L_i + 1$ (đính kèm $L_i$ vào gói tin).
- Khi nhận tin nhắn mang nhãn $L_{\text{msg}}$: $L_i \leftarrow \max(L_i, L_{\text{msg}}) + 1$.

**Định lý Lamport:** $a \to b \implies L(a) < L(b)$. Nhưng **chiều ngược lại KHÔNG ĐÚNG**: từ $L(a) < L(b)$ ta **không thể kết luận** $a \to b$, vì có thể $a \parallel b$ (như ta đã chứng minh ở *Thí nghiệm 1 Chương 0*). Để tạo ra một tổng thứ tự toàn cục (Total Order) hoàn toàn tất định (chẳng hạn dùng cho hàng đợi khóa phân tán), Lamport nối thêm ID nút để phá vỡ hòa: $(L(a), \text{node\_id}(a)) < (L(b), \text{node\_id}(b))$. Tuy nhiên, tổng thứ tự này vẫn không cho biết hai client có ghi đè mâu thuẫn lên cùng một khóa hay không!

#### 2. Đồng hồ Vector (`V(e)` — Vector $N$ chiều)
Để bắt được cả hai chiều ($\iff$), ta mở rộng bộ đếm từ 1 số nguyên thành một vector kích thước $N$ nút: $V_i[0..N-1]$.
- Mỗi nút $i$ chỉ tự tăng phần tử của chính mình: $V_i[i] \leftarrow V_i[i] + 1$ trước sự kiện nội bộ hoặc gửi tin (đính kèm cả vector $V_i$).
- Khi nhận tin nhắn mang vector $V_{\text{msg}}$, nút $j$ tăng $V_j[j] \leftarrow V_j[j] + 1$ và lấy cực đại theo từng thành phần: $\forall k \in [0..N-1]: V_j[k] \leftarrow \max(V_j[k], V_{\text{msg}}[k])$.

:::concept Phép So sánh Thứ tự Từng phần (Partial Order) trên Vector Clock
Cho hai vector thời gian $U$ và $W$ cùng độ dài $N$:
- **$U \le W$** khi và chỉ khi $\forall k: U[k] \le W[k]$.
- **$U < W$ (Gây ra / Ancestor):** $U \le W$ **và** tồn tại ít nhất một vị trí $k$ sao cho $U[k] < W[k]$. Định lý vàng: **$a \to b \iff V(a) < V(b)$**!
- **$U \parallel W$ (Xung đột Đồng thời / Concurrent Siblings):** Tồn tại chỉ số $i$ mà $U[i] > W[i]$ **đồng thời** tồn tại chỉ số $j$ mà $U[j] < W[j]$ (ví dụ `[2, 0, 1]` và `[1, 1, 1]`). Đây chính là dấu hiệu toán học chính xác 100% báo cho hệ thống Dynamo/Riak biết hai bản ghi là **anh em đồng thời (siblings)** không được phép tự ý ghi đè mà phải hợp nhất!
:::

```python
# vector_clock.py — Mô phỏng Vector Clock phát hiện xung đột giỏ hàng
def vc_compare(v1, v2):
    le = all(a <= b for a, b in zip(v1, v2))
    ge = all(a >= b for a, b in zip(v1, v2))
    if le and ge:
        return "EQUAL"
    if le:
        return "BEFORE (v1 -> v2)"
    if ge:
        return "AFTER  (v2 -> v1)"
    return "CONCURRENT (v1 || v2 -> SIBLING CONFLICT!)"

def vc_merge(v1, v2):
    return [max(a, b) for a, b in zip(v1, v2)]

# Cụm 3 nút điều phối [S0, S1, S2]
# 1. Client A thêm Sữa qua S0 -> ctx1 = [1, 0, 0]
v_a1 = [1, 0, 0]
# 2. Client A đọc được [1, 0, 0], thêm Trứng qua S0 -> [2, 0, 0]
v_a2 = [2, 0, 0]
# 3. Trong lúc đó Client B vẫn đang giữ phiên bản cũ [1, 0, 0], thêm Bánh mì qua S1 -> [1, 1, 0]
v_b1 = [1, 1, 0]

print("v_a1 vs v_a2:", vc_compare(v_a1, v_a2))  # BEFORE -> Sữa+Trứng thay thế Sữa sạch sẽ
print("v_a2 vs v_b1:", vc_compare(v_a2, v_b1))  # CONCURRENT -> Phải giữ cả Trứng lẫn Bánh mì!
print("Merged VC   :", vc_merge(v_a2, v_b1))    # [2, 1, 0]
```

### Lớp 3 — Đánh giá 2026 & Bẫy Phình Kích thước Vector Clock

Hạn chế lớn nhất của Vector Clock chuẩn nằm ở kích thước $O(N)$ theo số lượng **client** chứ không chỉ số máy chủ nếu gán ID theo từng client! Trong Amazon Dynamo gốc và Riak đời đầu, nếu hàng nghìn client ghi vào cùng một khóa mà không có cơ chế cắt tỉa (*pruning*), vector clock phình to bất thường; tệ hơn, nếu đánh dấu ID theo từng *server* thay vì *client*, hai client đồng thời ghi vào cùng một server điều phối vẫn có thể tạo ra xung đột giả hoặc ghi đè lẫn nhau nếu thiếu ngữ cảnh đúng. Hệ thống hiện đại (như Riak 2.0+) giải quyết bằng **Dotted Version Vectors (DVV)** — chỉ giữ số đếm theo số lượng ít bản sao máy chủ cộng thêm một *dot* `(replica_id, counter)` gọn nhẹ cho mỗi ghi nhận đồng thời, sau đó kết hợp **CRDT** (Chương 6) để tự động hợp nhất ở tầng ứng dụng.

---

## 5. Định lý CAP, Khung Đánh đổi PACELC & Phổ Nhất quán

### Lớp 1 — Bài toán & Trực giác thực tế

Khẩu hiệu "CAP Theorem — Chọn 2 trong 3 (Consistency, Availability, Partition Tolerance)" là câu nói bị hiểu sai nhiều nhất trong lịch sử kỹ thuật phần mềm. Rất nhiều kỹ sư lầm tưởng mình có thể chọn `CA` — tức "tôi không cần chịu lỗi phân mảnh mạng $P$, nên hệ thống của tôi vừa nhất quán tuyệt đối vừa luôn sẵn sàng!".

Sự thật vật lý phũ phàng là **bạn không thể tắt tính năng đứt cáp mạng ($P$)!** Mạng lưới phân tán *chắc chắn* sẽ gặp sự cố chia cắt từng phần theo thời gian. Do đó, CAP thực chất chỉ đưa ra **một lựa chọn duy nhất vào khoảnh khắc mạng bị chia cắt**: hoặc giữ **Consistency (Linearizability)** bằng cách từ chối phục vụ ở nhánh thiểu số (*CP*), hoặc giữ **Total Availability** bằng cách cho phép cả hai phía tiếp tục trả lời dù dữ liệu có nguy cơ bị phân kỳ cũ (*AP*).

### Lớp 2 — Giải phẫu Cơ chế: Phổ Nhất quán & Chứng minh CAP / PACELC

Để hiểu chính xác chữ `C` trong CAP, ta phải phân biệt rạch ròi bốn cấp độ trong **Phổ Nhất quán (Consistency Spectrum)** từ yếu nhất đến mạnh nhất:

| Mô hình Nhất quán | Đảm bảo Cốt lõi | Yêu cầu Chi phí Mạng | Hệ thống Tiêu biểu |
| :--- | :--- | :--- | :--- |
| **Eventual Consistency** | Nếu ngừng mọi lệnh ghi mới, cuối cùng mọi bản sao sẽ hội tụ về cùng một giá trị; không bảo đảm thứ tự đọc trung gian. | **0 RTT đồng bộ** (ghi 1 nút rồi trả lời ngay). | DNS, Dynamo (Sloppy Quorum), Cassandra `CL=ONE`. |
| **Causal Consistency** | Mọi tiến trình nhìn thấy các sự kiện có quan hệ nhân quả ($a \to b$) theo đúng một thứ tự; các ghi độc lập ($a \parallel b$) có thể thấy khác thứ tự nhau. | Theo dõi metadata nhân quả (Vector Clock / HLC). Đây là mô hình **mạnh nhất vẫn đạt được tính Sẵn sàng (A)** khi đứt mạng! | MongoDB Causal Sessions, CockroachDB (một số chế độ), COPS. |
| **Sequential Consistency** | Mọi tiến trình nhìn thấy **cùng một tổng thứ tự** hợp lệ tôn trọng thứ tự chương trình (*program order*) của từng client, nhưng **không ràng buộc thời gian thực**. | Phải qua một nút/log sắp xếp thứ tự chung; cho phép bản sao đọc hơi trễ một chút miễn giữ đều trình tự. | Bộ nhớ đa lõi tuần tự lý thuyết, ZooKeeper Read mặc định (stale nhưng giữ thứ tự FIFO!). |
| **Linearizability (Atomic)** | Như thể toàn hệ thống chỉ có **1 bản sao duy nhất**: mọi thao tác dường như có hiệu lực tại một **điểm tuyến tính hóa** nằm trọn trong khoảng $[t_{\text{invoke}}, t_{\text{response}}]$ theo thời gian thực! | Tối thiểu **1 RTT qua Quorum đa số** (nếu mạng đứt nhánh thiểu số buộc phải báo lỗi / treo!). | `etcd` (Linearizable Read), `ZooKeeper sync()`, Spanner (External Consistency). |

:::concept Điểm Khác biệt Sống còn giữa Sequential Consistency và Linearizability
Hãy xét ví dụ kinh điển với hai tiến trình $P_1, P_2$ trên cùng thanh ghi $x$ (giá trị ban đầu `0`):
- Từ $t=0\text{s}$ đến $t=1\text{s}$, $P_1$ gọi `write(x, 1)` và nhận về `OK` tại $t=1\text{s}$.
- Tại $t=2\text{s}$ (hoàn toàn *sau* khi lệnh ghi của $P_1$ đã thành công theo đồng hồ vạn vật), $P_2$ gọi `read(x)`.

**Theo Sequential Consistency:** Hệ thống được phép trả về `0` cho $P_2$ tại $t=2\text{s}$ miễn sao nó đặt điểm đọc của $P_2$ đứng *trước* điểm ghi của $P_1$ trong lịch sử tuần tự chung (vì $P_1$ và $P_2$ là hai tiến trình khác nhau không có quan hệ *program order* trực tiếp với nhau).
**Theo Linearizability:** Hệ thống **BẮT BUỘC** trả về `1`! Bởi vì khoảng thời gian $[t_{\text{invoke}}(P_2), t_{\text{response}}(P_2)]$ nằm hoàn toàn bên phải điểm kết thúc của `write(x, 1)`, nên mọi điểm tuyến tính hóa khả dĩ của lệnh đọc đều phải đứng *sau* lệnh ghi.
:::

```text
TIMELINE ĐỐI CHIẾU LINEARIZABILITY vs SEQUENTIAL CONSISTENCY
===========================================================================
Trục thời gian thực:  t=0s -------- t=1s -------- t=2s -------- t=3s
  P1:                 [── write(x,1) -> OK ──]
  P2:                                             [── read(x) ──]

  • Linearizability:       CHỈ HỢP LỆ nếu read(x) trả về 1!
    (Điểm tuyến tính hóa | nằm trong khoảng invoke..response; write xong trước
     khi read bắt đầu => buộc write đứng trước read trên thời gian thực!)
  • Sequential Consistency: CHO PHÉP read(x) trả về 0,
    miễn là mọi tiến trình đồng ý lịch sử toàn cục là [P2:read->0, P1:write=1]
    (bảo toàn thứ tự nội bộ từng tiến trình, bỏ qua ranh giới t=1s vs t=2s!).
```

Bây giờ hãy xem chứng minh 3 dòng tuyệt đẹp của Seth Gilbert & Nancy Lynch (2002) cho định lý CAP:
Giả sử có 2 nút $G_1$ và $G_2$ giữ chung thanh ghi $x = 0$. Mạng giữa $G_1$ và $G_2$ bị cắt đứt hoàn toàn (Partition).
1. Client ghi `write(x, 1)` vào $G_1$. Nếu hệ thống có tính **Availability (A)**, $G_1$ buộc phải trả lời `OK` dù không liên lạc được với $G_2$.
2. Ngay sau đó, một Client khác gửi `read(x)` tới $G_2$. Nếu hệ thống vẫn phải đảm bảo **Availability (A)**, $G_2$ không thể từ chối hay chờ mạng nối lại mà buộc phải trả về `0` (vì nó không hề hay biết $G_1$ vừa đổi $x=1$).
3. Kết quả `0` vi phạm **Linearizability (C)**! Như vậy, ngay khi mạng đứt, không một hệ thống nào thỏa mãn đồng thời cả `C` (Linearizable) và `A` (mọi nút còn sống đều phải trả lời thành công mọi yêu cầu).

Nhưng định lý CAP chỉ mô tả trạng thái **khi có lỗi chia cắt mạng ($P$)**. 99.9% thời gian vận hành bình thường, mạng không hề bị đứt — vậy tại sao DynamoDB hay Cassandra vẫn nhanh hơn Spanner ở cấu hình mặc định? Năm 2012, Daniel Abadi đưa ra **Định lý PACELC** bổ sung vế thứ hai bị CAP bỏ quên:

```text
KHUNG ĐÁNH ĐỔI PACELC (Abadi, 2012)
==========================================================================
  if (Partition):
      chọn giữa  Availability (A)   <--->   Consistency (C)
  else (Mạng bình thường không đứt):
      chọn giữa  Latency (L)        <--->   Consistency (C)

Ánh xạ Thực chiến Các Cơ sở Dữ liệu Năm 2026:
  • DynamoDB / Cassandra (mặc định) : PA / EL  (Sẵn sàng cao khi đứt, Cực nhanh lúc thường)
  • Google Spanner / CockroachDB    : PC / EC  (Chặn nhánh thiểu số, Luôn Linearizable/Serializable)
  • etcd / ZooKeeper                : PC / EC  (Đọc linearizable hỏi đa số; ZooKeeper stale read là PC/EL)
  • MongoDB (WriteConcern majority) : PC / EC  (Nếu đọc từ Secondary async là đánh đổi sang PC/EL)
```

### Lớp 3 — Đánh giá 2026 & Tư duy Thiết kế theo Workload

:::modern2026 Tại sao Đọc Tuyến tính (Linearizable) Tốn Chi phí Ngay cả Khi Không Ghi? | status=valid
Một sai lầm phổ biến trong thiết kế kiến trúc là nghĩ rằng "tôi chỉ cần nhất quán cao cho lệnh ghi, còn lệnh đọc cứ lấy bừa từ một bản sao nào đó cho nhẹ". Thực tế năm 2026 chứng minh: **tính chất Linearizable là tính chất toàn cục của cả cặp Đọc và Ghi.** Nếu một nút Leader bị cô lập bởi mạng hoặc ngủ quên vì GC pause vẫn phục vụ đọc từ RAM cục bộ mà không xác minh với đa số (xem kỹ thuật *ReadIndex* ở Chương 4), khách hàng sẽ nhận được dữ liệu cũ (*stale read*) — phá vỡ ngay tức khắc tính Linearizability! Vì vậy, mọi dịch vụ cấu hình hoặc khóa phân tán năm 2026 (`etcd`, `Consul`, `TiKV`) tách riêng hai cờ API: đọc mặc định tuyến tính tốn 1 nhịp xác minh đa số (*PC/EC*), và đọc nhanh cục bộ chấp nhận cũ (*Stale/EL*) cho các bảng điều khiển ít nhạy cảm.
:::

Nắm vững mô hình lỗi mạng, FLP, đồng hồ TrueTime/HLC, Vector Clock và phổ nhất quán CAP/PACELC ở chương này, ta đã sẵn sàng bước vào **Chương 2**: xem các nút thực sự **sao chép dữ liệu** cho nhau ra sao và những cái bẫy tinh vi nào phát sinh khi độ trễ sao chép len lỏi vào từng phiên người dùng.
