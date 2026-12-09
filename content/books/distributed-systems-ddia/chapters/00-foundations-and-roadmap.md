# Chương 0: Nhập môn Hệ thống Phân tán — Từ Máy Đơn đến Thực tại Lỗi Từng phần

Khi bạn viết một chương trình chạy trên một máy tính đơn lẻ, hầu như mọi thứ đều mang tính **tất định và cục bộ**. Nếu bạn gọi một hàm cộng hai số hoặc ghi một khối dữ liệu vào RAM, thao tác đó hoặc thành công trọn vẹn trong vài nanosecond, hoặc toàn bộ tiến trình chết ngay lập tức khi mất điện hay gặp lỗi phần cứng (*fail-stop*). Bộ nhớ dùng chung được bảo vệ bởi giao thức nhất quán cache phần cứng (MESI) và nguyên thủy khóa của nhân hệ điều hành; thời gian chạy tuân theo một nguồn xung nhịp thạch anh duy nhất.

Khoảnh khắc bạn nối hai máy tính trở lên qua một sợi cáp mạng — dù là cáp quang 100 Gbps trong cùng một tủ rack hay đường truyền xuyên lục địa — toàn bộ những giả định êm đẹp đó sụp đổ. Hệ thống phân tán không đơn thuần là "nhiều máy đơn ghép lại cho khỏe hơn"; nó là một mô hình tính toán hoàn toàn khác, nơi các nút hỏng độc lập, mạng lưới làm rơi hoặc trì hoãn gói tin vô hạn, và không tồn tại một chiếc đồng hồ chung nào để phân định sự kiện nào xảy ra trước sự kiện nào.

---

## 1. Hành trình Đầu–Cuối: Một Yêu cầu Phân tán Khác Máy Đơn ở Đâu?

Hãy hình dung một nghiệp vụ tưởng chừng đơn giản: người dùng bấm nút **Thanh toán 500.000đ** cho một đơn hàng. Trên một máy chủ đơn chạy PostgreSQL đơn nút, toàn bộ tiến trình gói gọn trong một giao dịch `BEGIN ... UPDATE accounts ... INSERT orders ... COMMIT`: hoặc tất cả cùng được ghi xuống Write-Ahead Log (`fsync`) và thành công, hoặc tất cả cùng `ROLLBACK` sạch sẽ không dấu vết.

Bây giờ hãy tách bài toán đó ra cụm phân tán gồm Máy khách $C$, Máy chủ Điều phối $A$ (Order Service), Máy chủ Thanh toán $B$ (Payment DB đặt tại Availability Zone khác), và 3 bản sao lưu trữ dữ liệu $R_1, R_2, R_3$. Ngay lúc $A$ gửi một yêu cầu `POST /charge` sang $B$, hàng loạt kịch bản bất định đồng thời xuất hiện:

```text
KỊCH BẢN MỘT YÊU CẦU MẠNG ĐƠN GIẢN (A ---> B)
===========================================================================
Client A gửi "Trừ tiền 500k" --------\
                                      \---> (1) Mất gói trước khi tới B?
                                       \--> (2) Hàng đợi mạng nghẽn 8 giây?
                                        \-> (3) B đã trừ tiền xong, nhưng B chết
                                                trước khi kịp gửi ACK về cho A?
                                         \> (4) B đã gửi ACK, nhưng gói ACK rơi
                                                trên switch?
                                          > (5) B bị GC Pause đóng băng 12 giây,
                                                tưởng mình vẫn nhanh rồi mới xử lý?

=> Từ góc nhìn của A sau khi hết Timeout (ví dụ 2.000 ms):
   5 trường hợp trên ĐỀU CHO RA ĐÚNG MỘT TRIỆU CHỨNG: "KHÔNG NHẬN ĐƯỢC PHẢN HỒI!"
```

Đây chính là bản chất cốt lõi tạo nên mọi độ phức tạp của hệ thống phân tán, gói gọn trong bốn lực đẩy vật lý sau:

1. **Lỗi từng phần (Partial Failure) thay cho Fail-Stop:** Trên máy đơn, lỗi phần cứng thường khiến toàn bộ hệ thống dừng hẳn (kernel panic hoặc cúp nguồn) — không có chuyện CPU chạy đúng nhưng RAM bỗng dưng im lặng không trả lời mà không báo lỗi. Trong hệ thống phân tán, một vài nút hoặc một nhánh mạng có thể bị cô lập hoàn toàn trong khi các nút khác vẫn phục vụ khách hàng bình thường. Tệ hơn, vì không có kênh chia sẻ trạng thái vật lý tức thời ngoài chính mạng lưới đó, bên gửi không thể phân biệt giữa *nút đích đã chết* và *mạng hoặc nút đích đang quá chậm*.
2. **Độ trễ mạng không chặn trên (Unbounded Network Delays):** Dù TCP bảo đảm truyền lại gói mất và xếp đúng thứ tự byte (xem nền tảng giao vận ở sách *Mạng Máy tính*), bản thân mạng IP bất đồng bộ không hề có giới hạn trên cho thời gian một gói tin đi từ $A$ đến $B$. Switch gặp tình trạng *bufferbloat*, cáp quang bị cắt khiến BGP đổi tuyến vòng qua nửa vòng trái đất, hay tranh chấp hàng đợi ảo hóa (virtual switch queue) đều có thể đẩy độ trễ từ $0.2\text{ ms}$ vọt lên $15\text{ giây}$ mà không hề đứt kết nối.
3. **Đồng hồ vật lý lệch nhịp (Clock Skew & NTP Jumps):** Mỗi máy chủ đo thời gian bằng bộ dao động thạch anh (quartz crystal) có sai số chế tạo tự nhiên khoảng $20\text{--}200\text{ ppm}$ (parts per million — tương đương trôi $1.7\text{--}17\text{ giây/ngày}$ nếu không hiệu chỉnh). Giao thức NTP đồng bộ qua mạng bất đối xứng thường chỉ giữ sai số thực tế ở mức vài mili-giây đến hàng trăm mili-giây, và tệ hơn: **đồng hồ tường (`CLOCK_REALTIME`) có thể nhảy lùi về quá khứ** khi NTP điều chỉnh bước nhảy (*step*) hoặc xử lý giây nhuận (*leap second*). Mọi thuật toán dựa vào `timestamp_A < timestamp_B` giữa hai máy khác nhau để quyết định bản ghi nào mới hơn đều ẩn chứa nguy cơ mất dữ liệu thầm lặng!
4. **Khoảng dừng tiến trình (Process Pauses / GC Stop-The-World):** Ngay cả khi mạng cực nhanh và đồng hồ không lệch, bản thân tiến trình trên một nút cũng có thể bị đóng băng đột ngột trong nhiều giây. Bộ thu gom rác (*Stop-the-World GC* trong JVM, Go, .NET), sự cố tráo trang bộ nhớ (*paging/swapping* ra đĩa chậm), hay *CPU steal time* khi máy ảo bị hypervisor tạm dừng để nhường lõi cho máy ảo hàng xóm sẽ khiến một nút đang giữ vai trò *Leader* ngủ quên suốt $10\text{ giây}$. Trong thời gian đó, cụm bầu chọn ra *Leader* mới; khi *Leader* cũ tỉnh dậy, nó vẫn tin đồng hồ chưa trôi qua thời hạn thuê (*lease*) của mình và tiếp tục phát lệnh ghi đè dữ liệu — gây ra thảm họa **Zombie Leader**.

:::note Từ máy đơn sang đa nút: Những cầu nối cần thiết
Nếu bạn muốn ôn lại chi tiết cách một nút đơn bảo đảm bền vững dữ liệu trên đĩa bằng Write-Ahead Log (`fsync`) và khóa đồng thời, hãy tham khảo *OSTEP Chương 1* (tiến trình & đồng thời) và *Database Internals* / *SQL Chương 4* (cấu trúc WAL & MVCC). Cuốn sách này bắt đầu ngay tại ranh giới nơi một máy chủ đơn không còn đủ sức chứa dữ liệu hoặc không thể đáp ứng yêu cầu chịu lỗi sập phần cứng — buộc chúng ta bước vào thế giới nhiều nút phối hợp qua mạng không tin cậy.
:::

---

## 2. Bản đồ Kiến thức Toàn sách (`Ch.01` – `Ch.06`)

Thay vì học rời rạc từng công nghệ như Redis, Kafka, Cassandra hay CockroachDB, sáu chương chuyên sâu của cuốn sách này ghép lại thành một cỗ máy hoàn chỉnh từ nền móng vật lý đến các hệ thống dữ liệu sản xuất năm 2026:

```text
  [Ch.01] Thời gian, Lỗi Mạng & Định lý (FLP · Lamport/Vector · TrueTime/HLC · CAP/PACELC)
             │
             ├──► [Ch.02] Sao chép nhiều bản (Single/Multi-Leader · Quorum W+R>N · Merkle Tree)
             │
             ├──► [Ch.03] Chia nhỏ dữ liệu (Key-Range vs Hash · Consistent Hashing + vnodes · Indexes)
             │
             └──► [Ch.04] Thỏa thuận tuyệt đối (Raft Election · Log Safety Fig.8 · Paxos · Fencing Token)
                             │
                             ▼
                  [Ch.05] Giao dịch đa vùng (2PC/XA Blocking · Spanner/Percolator · Saga + Outbox CDC)
                             │
                             ▼
                  [Ch.06] Phi tập trung & Kiểm chứng 2026 (Gossip/SWIM · CRDTs · DST/Antithesis/Jepsen)
```

Bảng dưới đây ánh xạ từng câu hỏi cốt lõi bạn sẽ làm chủ sau khi hoàn thành mỗi chương, kèm liên kết sang các phòng thí nghiệm tương tác (**Interactive Labs**) và tài liệu bổ trợ trong kho lưu trữ:

| Chương | Chủ đề Cốt lõi | Câu hỏi Trung tâm được Giải đáp | Điểm nhấn Thực hành & Giao điểm 2026 |
| :--- | :--- | :--- | :--- |
| **Ch.01** | Lỗi Mạng, Thời gian, Nhân quả & CAP/PACELC | Vì sao FLP chứng minh đồng thuận tất định bất khả thi trong mạng bất đồng bộ? Khác biệt giữa **Lamport Clock** và **Vector Clock**? **Linearizability** khác gì **Sequential Consistency**? | Giải phẫu **TrueTime** ($[t-\varepsilon, t+\varepsilon]$), **HLC** trong CockroachDB và **Lab tương tác Ch.02** đối chiếu Vector Clock + Quorum. |
| **Ch.02** | Sao chép Dữ liệu (Replication) & Hệ thống Quorum | Cách chặn 3 dị thường *Replication Lag* (**Read-Your-Writes**, **Monotonic Reads**, **Consistent Prefix**)? Vì sao `W + R > N` vẫn có thể trả về dữ liệu cũ? | Phân tích bẫy mất dữ liệu thầm lặng của **LWW**, **Sloppy Quorum / Hinted Handoff** và cây **Merkle Anti-Entropy**. |
| **Ch.03** | Phân mảnh (Sharding) & Consistent Hashing | Tại sao `hash(k) mod N` gây bão di chuyển dữ liệu khi thêm máy? **Virtual Nodes (vnodes)** thu hẹp phương sai tải theo $1/\sqrt{K}$ như thế nào? | Đối chiếu **Local vs Global Secondary Index** và **Lab tương tác Ch.03** tính toán góc vòng băm & độ lệch tải với $K$ vnodes. |
| **Ch.04** | Đồng thuận Phân tán: Raft & Paxos | Tại sao cụm 2 nút vô dụng khi đứt mạng? Vì sao **Raft** cấm commit trực tiếp log của `term` cũ (**Figure 8 bug**)? **Fencing Token** chặn *Zombie Leader* sau GC Pause ra sao? | Đối chiếu **Single-Decree / Multi-Paxos** với Raft, **ReadIndex/LeaseRead**, **KRaft** và **Lab tương tác Ch.04** mô phỏng Split-Brain. |
| **Ch.05** | Giao dịch Phân tán: `2PC` vs `Saga` | Vì sao **Coordinator Crash** làm **2PC/XA** treo khóa vô thời hạn? **Spanner** kết hợp Paxos + 2PL + TrueTime thế nào? **Saga** chống *Dirty Read* và lỗi *Dual-Write* ra sao? | Kiến trúc **Percolator Primary Lock**, **Semantic Locks**, và **Transactional Outbox + Log-based CDC (Debezium)**. |
| **Ch.06** | Gossip, `CRDTs` & Kiểm chứng 2026 | Giao thức **SWIM** phát hiện lỗi trong $O(\log N)$ vòng mà không báo chết giả thế nào? **CvRDT** dùng *Join-Semilattice* giải quyết xung đột ra sao? | So sánh **Spanner / FoundationDB / TiKV / TigerBeetle**, **Jepsen/Elle** và **Deterministic Simulation Testing (DST / Antithesis)**. |

---

## 3. Bốn Thí nghiệm Python Tự Kiểm chứng Nền tảng Phân tán

Trước khi đi sâu vào chứng minh hình thức ở các chương sau, bạn hãy tự chạy trực tiếp bốn đoạn mã Python thuần túy dưới đây trên terminal. Mỗi đoạn mã mô phỏng một cơ chế cốt lõi và phơi bày ngay bằng số liệu cụ thể chỗ mà trực giác thông thường dễ sụp đổ nhất.

### Thí nghiệm 1: Đồng hồ Lamport bắt được Nhân quả nhưng Bó tay trước Đồng thời

Quy tắc Lamport cực kỳ đơn giản: mỗi nút giữ một số nguyên `L`; trước mỗi sự kiện nội bộ tăng `L += 1`; khi gửi tin nhắn đính kèm `L`; khi nhận tin nhắn đặt `L = max(L_local, L_msg) + 1`. Đoạn mã dưới đây chứng minh tính chất $a \to b \implies L(a) < L(b)$, đồng thời chỉ ra hai sự kiện **hoàn toàn độc lập** $e_1 \parallel e_2$ vẫn có $L(e_1) < L(e_2)$ khiến đồng hồ Lamport không phân biệt được quan hệ cha–con với ghi đè đồng thời:

```python
# sim_lamport.py — Chạy: python3 sim_lamport.py
def run_lamport_demo():
    L = {"A": 0, "B": 0, "C": 0}

    def local_event(node, label):
        L[node] += 1
        print(f"  [{node}] {label:22s} -> L={L[node]}")
        return (node, L[node])

    def send(src, dst, label):
        L[src] += 1
        ts = L[src]
        print(f"  [{src}->{dst}] send {label:14s} (msg_L={ts})")
        return ts

    def recv(dst, msg_ts, label):
        L[dst] = max(L[dst], msg_ts) + 1
        print(f"  [{dst}] recv {label:19s} -> L={L[dst]}")
        return (dst, L[dst])

    print("=== Chuỗi nhân quả (A -> B -> C) và sự kiện độc lập tại C ===")
    a1 = local_event("A", "write x=1")          # L(A)=1
    c1 = local_event("C", "write y=9 (doc lap)") # L(C)=1
    c2 = local_event("C", "read z (doc lap)")   # L(C)=2
    m1 = send("A", "B", "msg1")                 # msg_L=2
    b1 = recv("B", m1, "msg1")                  # L(B)=max(0,2)+1=3
    m2 = send("B", "C", "msg2")                 # msg_L=4
    c3 = recv("C", m2, "msg2")                  # L(C)=max(2,4)+1=5

    print("\nKiểm chứng:")
    print(f"  Nhân quả a1 -> b1: L(a1)={a1[1]} < L(b1)={b1[1]} (Đúng!)")
    print(f"  Độc lập  a1 || c2: L(a1)={a1[1]} < L(c2)={c2[1]} "
          f"(CẨN THẬN: L nhỏ hơn nhưng a1 KHÔNG gây ra c2!)")

if __name__ == "__main__":
    run_lamport_demo()
```

Chạy mã trên, bạn sẽ thấy `L(a1) = 1 < L(c2) = 2` dù `A` và `C` chưa hề liên lạc gì với nhau trước bước `c2`! Muốn phân biệt rạch ròi `a -> b` với `a || b`, ta buộc phải nâng cấp lên **Vector Clock** ở Chương 1.

### Thí nghiệm 2: Kiểm chứng Toán học Giao nhau của Dynamo Quorum (`W + R > N`)

Giả sử một khóa được sao chép lên $N = 5$ nút (`S0..S4`). Khi dùng `W` và `R` hợp lệ sao cho $W + R > N$, theo nguyên lý chuồng bồ câu (Pigeonhole Principle), mọi tập con kích thước $W$ và mọi tập con kích thước $R$ trong tập $N$ phần tử đều bắt buộc giao nhau tại tối thiểu $W + R - N \ge 1$ nút. Ngược lại, nếu chỉ hạ xuống $W = 2, R = 2$ ($2 + 2 = 4 \le 5$), tồn tại các tổ hợp đọc trượt hoàn toàn dữ liệu mới nhất:

```python
# sim_quorum.py — Chạy: python3 sim_quorum.py
from itertools import combinations

def analyze_quorum(N: int, W: int, R: int):
    nodes = list(range(N))
    write_sets = list(combinations(nodes, W))
    read_sets = list(combinations(nodes, R))
    total_pairs = len(write_sets) * len(read_sets)
    stale_pairs = 0
    min_overlap = N

    for ws in write_sets:
        wset = set(ws)
        for rs in read_sets:
            overlap = len(wset & set(rs))
            min_overlap = min(min_overlap, overlap)
            if overlap == 0:
                stale_pairs += 1

    print(
        f"N={N}, W={W}, R={R} (W+R={W+R}): "
        f"min_overlap={min_overlap}, "
        f"stale_reads={stale_pairs}/{total_pairs} "
        f"({stale_pairs / total_pairs * 100:.1f}%)"
    )

if __name__ == "__main__":
    for N, W, R in [(3, 2, 2), (3, 3, 1), (3, 1, 2), (5, 3, 3), (5, 2, 2), (5, 4, 2)]:
        analyze_quorum(N, W, R)
```

Với $N=5, W=2, R=2$, có tới **30.0%** cặp tổ hợp $(W, R)$ cho ra `overlap = 0` — nghĩa là khách hàng nhận được giá trị cũ hoàn toàn dù lệnh ghi trước đó đã báo thành công! Còn với $N=5, W=3, R=3$, tỷ lệ trượt rơi xuống chính xác `0/100 (0.0%)`.

### Thí nghiệm 3: Thảm họa Dịch chuyển `hash(k) % N` vs Vòng Băm Nhất quán (`vnodes`)

Khi cụm lưu trữ phân tán mở rộng từ $N = 4$ nút lên $N = 5$ nút để chứa $20.000$ khóa, phép chia lấy dư truyền thống làm xáo trộn gần như toàn bộ cụm (gây bão đọc đĩa và nghẽn mạng liên vùng), trong khi vòng băm nhất quán gắn $K$ nút ảo (*virtual nodes*) vừa giữ tỷ lệ di chuyển đúng lý thuyết $\approx 1/5 = 20\%$, vừa giảm độ lệch chuẩn tải giữa các nút từ thảm họa xuống vài phần trăm:

```python
# sim_consistent_hashing.py — Chạy: python3 sim_consistent_hashing.py
import bisect
import hashlib
import statistics

def h32(text: str) -> int:
    return int.from_bytes(hashlib.sha256(text.encode()).digest()[:4], "big")

def build_ring(nodes, vnodes):
    ring = []
    for node in nodes:
        for v in range(vnodes):
            ring.append((h32(f"{node}#vn{v}"), node))
    ring.sort()
    return [p[0] for p in ring], [p[1] for p in ring]

def lookup(positions, owners, key):
    idx = bisect.bisect_left(positions, h32(key))
    return owners[0] if idx == len(positions) else owners[idx]

def run_comparison(num_keys=20000):
    keys = [f"user:{i}" for i in range(num_keys)]
    nodes4 = [f"N{i}" for i in range(4)]
    nodes5 = [f"N{i}" for i in range(5)]

    # 1. Naive hash(k) % N
    moved_mod = sum(1 for k in keys if (h32(k) % 4) != (h32(k) % 5))
    print(f"[Naive mod N] 4->5 nodes moved: {moved_mod}/{num_keys} ({moved_mod/num_keys*100:.2f}%)")

    # 2. Consistent Hashing với số lượng vnodes khác nhau
    for v in (1, 16, 128):
        p4, o4 = build_ring(nodes4, v)
        p5, o5 = build_ring(nodes5, v)
        moved = 0
        counts5 = {n: 0 for n in nodes5}
        for k in keys:
            a = lookup(p4, o4, k)
            b = lookup(p5, o5, k)
            counts5[b] += 1
            if a != b:
                moved += 1
        mean_k = num_keys / len(nodes5)
        rel_std = statistics.pstdev(counts5.values()) / mean_k * 100
        print(
            f"[Ring vnodes={v:3d}] 4->5 moved: {moved/num_keys*100:5.2f}% "
            f"| 5-node load std: {rel_std:5.2f}% | min={min(counts5.values())} max={max(counts5.values())}"
        )

if __name__ == "__main__":
    run_comparison()
```

Kết quả thực nghiệm chứng minh sức mạnh rõ rệt: `Naive mod N` xê dịch ~80% toàn bộ khóa, còn `Ring vnodes=1` chỉ dịch chuyển ~20% nhưng phân bổ tải cực kỳ méo mó; ngay khi tăng lên `vnodes=128`, tỷ lệ di chuyển giữ nguyên ~20% trong khi độ lệch chuẩn tải giữa 5 nút thu gọn còn dưới 8%.

### Thí nghiệm 4: Toán học Đa số Raft (`floor(N/2) + 1`) & Lý do Cụm 2 Nút Vô nghĩa

Thuật toán đồng thuận dựa trên đa số (*majority quorum*) yêu cầu $Q = \lfloor N/2 \rfloor + 1$ phiếu bầu. Một cụm kích thước $N$ chỉ chịu được tối đa $f = N - Q = \lfloor (N-1)/2 \rfloor$ nút sập đồng thời. Thử nghiệm nhỏ sau tính bảng sức chịu lỗi cho $N = 1..7$ và chỉ ra vì sao tăng cụm từ $N=3$ lên $N=4$ không tăng khả năng chịu lỗi (vẫn chỉ chịu được $f=1$):

```python
# sim_raft_quorum.py — Chạy: python3 sim_raft_quorum.py
def raft_quorum_table(max_n: int = 7):
    print("  N | Quorum Q | Max Faults f | Min Alive | Ghi chú Vận hành")
    print("----+----------+--------------+-----------+--------------------------------------")
    for n in range(1, max_n + 1):
        q = (n // 2) + 1
        f = n - q
        note = "Không chịu lỗi" if f == 0 else (
            "Lãng phí so với N-1 (quorum tăng, f giữ nguyên)" if n % 2 == 0
            else "Tối ưu (số lẻ chuẩn công nghiệp)"
        )
        print(f" {n:2d} | {q:8d} | {f:12d} | {q:9d} | {note}")

if __name__ == "__main__":
    raft_quorum_table()
```

Chú ý hàng $N=2$: Quorum $Q = 2$, $f = 0$ — chỉ cần 1 máy hỏng hoặc đứt dây mạng giữa 2 máy là **toàn cụm ngưng phục vụ ghi**! Chú ý hàng $N=4$: phải cần tới $Q=3$ nút sống mới ghi được, tức cũng chỉ chịu được $f=1$ nút chết giống hệt $N=3$, thậm chí xác suất sập 2 trong 4 nút còn **cao hơn** xác suất sập 2 trong 3 nút! Vì vậy các cụm `etcd`, `Consul`, `Raft`, `KRaft` luôn triển khai số lượng nút lẻ ($3, 5, 7$).

---

## 4. Tám Ngộ nhận Kinh điển (8 Fallacies) & Cạm bẫy Đồng hồ

:::tip 8 Ngộ nhận của Hệ thống Phân tán (Peter Deutsch) & Bẫy Đồng hồ
Khi mới chuyển từ lập trình ứng dụng đơn nút sang kiến trúc phân tán, kỹ sư thường mắc phải **8 giả định sai lầm kinh điển** (do L. Peter Deutsch và các kỹ sư Sun Microsystems đúc kết) cùng hai cạm bẫy về thời gian:

1. **Mạng là đáng tin cậy (The network is reliable):** Thực tế gói tin rơi ngẫu nhiên, switch treo âm thầm, cáp bị đứt; mọi lời gọi RPC không có phản hồi đều rơi vào vùng bất định *không rõ thành công hay chưa*.
2. **Độ trễ bằng không (Latency is zero):** Một lời gọi hàm nội bộ tốn ~1 nanosecond; một vòng gọi RPC nội vùng tốn ~0.3–1 ms (gấp **1 triệu lần**), và xuyên lục địa tốn 80–150 ms. Thiết kế chatty gọi lặp N+1 RPC qua mạng sẽ phá hủy thông lượng ngay lập tức.
3. **Băng thông là vô hạn (Bandwidth is infinite):** Sao chép bảng lớn qua mạng, gửi toàn bộ trạng thái khi tái cân bằng hoặc truyền nhầm *Full Snapshot* thay vì *Delta/Merkle* dễ làm bão hòa NIC liên vùng.
4. **Mạng là an toàn (The network is secure):** Phân mảnh nội bộ vẫn cần mTLS, xác thực token, và phân biệt rạch ròi mô hình lỗi *Crash-Recovery* (nút tin cậy nhưng có thể sập) với mô hình *Byzantine* (nút bị xâm chiếm hoặc gửi tin giả dối).
5. **Cấu trúc mạng không thay đổi (Topology doesn't change):** VM tự di chuyển (live migration), Pod Kubernetes bật tắt liên tục, IP đổi động; không bao giờ hardcode danh sách IP tĩnh thay cho cơ chế khám phá dịch vụ (Service Discovery / Gossip / etcd).
6. **Chỉ có một quản trị viên (There is one administrator):** Hệ thống thực tế chạy qua nhiều đội ngũ (DB team, Cloud VPC, DNS, CDN), nơi một thay đổi firewall hay nâng cấp kernel âm thầm có thể tạo ra phân mảnh mạng bất đối xứng (ví dụ nút $A$ nói chuyện được với $B$ và $C$, nhưng $B$ không thấy $C$).
7. **Chi phí tuần tự hóa dữ liệu bằng không (Transport cost is zero):** Mã hóa/giải mã JSON/Protobuf/TLS và copy buffer qua kernel tốn tỷ lệ CPU đáng kể — đôi khi chiếm tới 20–40% tải của microservice.
8. **Mạng là đồng nhất (The network is homogeneous):** Thiết bị mạng, card NIC, mức tải và độ trễ đuôi $p99$ giữa các vùng khả dụng khác nhau hoàn toàn.

**Hai ngộ nhận bổ sung về Thời gian:**
- **Ngộ nhận A ("Đồng bộ NTP đủ để dùng Last-Write-Wins"):** Chỉ cần đồng hồ hai máy lệch $5\text{ ms}$, một bản ghi xảy ra *sau* hoàn toàn trên thời gian thực có thể mang `wall_clock` *nhỏ hơn* và bị hệ thống âm thầm vứt bỏ!
- **Ngộ nhận B ("Lock Lease 10 giây bảo đảm không bao giờ có 2 Leader"):** Nếu *Leader* cũ kiểm tra đồng hồ lúc $t=1.0\text{s}$ thấy còn $9\text{s}$ lease rồi rơi vào **GC Pause $12\text{s}$**, khi tỉnh dậy ở $t=13.0\text{s}$ mà gửi gói ghi đi ngay không kiểm tra lại, nó sẽ ghi đè lên dữ liệu của *Leader* mới. Luôn dùng **Fencing Token** ở phía nhận thay vì tin vào đồng hồ của bên giữ khóa!
:::

---

## 5. Lộ trình Đọc Sách theo Cấp độ & Mục tiêu

:::note Lộ trình học tập gợi ý trong cuốn sách
Mỗi chương từ `Ch.01` đến `Ch.06` được cấu trúc chặt chẽ theo nguyên tắc **Phân tầng 3 Lớp**: *Lớp 1 (Bài toán & Trực giác thực tế)* $\rightarrow$ *Lớp 2 (Giải phẫu Cơ chế Tầng thấp với công thức & code chạy được)* $\rightarrow$ *Lớp 3 (Đánh giá 2026 & Trade-offs sản xuất)*.

- **Lộ trình A — Kỹ sư Backend / Cloud Architecture (Tập trung Thiết kế Hệ thống & Microservices):**
  Đọc trọn **Ch.00**, nắm *Lớp 1 + Lớp 2* của **Ch.01** (CAP/PACELC, Vector Clock vs NTP), đọc kỹ toàn bộ **Ch.02** (3 dị thường Replication Lag và Quorum $W+R>N$), **Ch.03** (Consistent Hashing vnodes & Local/Global Index), nắm cơ chế **Fencing Token** ở **Ch.04**, và đọc sâu toàn bộ **Ch.05** (tại sao bỏ XA 2PC để chọn Saga + Semantic Locks + Transactional Outbox CDC).
- **Lộ trình B — Kỹ sư Hạ tầng / Storage Engine / Distributed Database (Tập trung Nội tại Giao thức):**
  Đọc toàn vẹn **tất cả 3 lớp** từ **Ch.01** đến **Ch.06**: chứng minh FLP & cơ chế **TrueTime/HLC** (**Ch.01**), giải phẫu **Merkle Tree Anti-Entropy** & edge-case **Read Repair** (**Ch.02**), **Dynamic Range Multi-Raft** (**Ch.03**), **Raft Figure 8 commit rule**, **ReadIndex/LeaseRead** và đối chiếu **Multi-Paxos** (**Ch.04**), **Google Percolator Primary Lock & Spanner 2PL+2PC+Paxos** (**Ch.05**), đến **SWIM Suspicion**, **CRDT Join-Semilattice (OR-Set/RGA)** và **Deterministic Simulation Testing (DST / FoundationDB / TigerBeetle / Antithesis)** (**Ch.06**).
- **Gợi ý Thực hành Interactive Labs:** Đừng bỏ qua 3 **Interactive Labs** được nhúng trực tiếp tại **Ch.01/Ch.02** (Vector Clock & Dynamo Quorum), **Ch.03** (Consistent Hashing Ring với vnodes) và **Ch.04** (Raft Election, Log Replication & Split-Brain Fencing) — toàn bộ thông số băm, trạng thái term và giao nhau tập quorum đều được kiểm chứng số liệu thật để bạn bấm từng bước quan sát cơ chế vận hành sống động.
:::

---

## 6. Chuẩn bị Tư duy cho Chương 1: Định nghĩa Chính xác Cái Gọi là "Đúng"

Trước khi xây dựng bất kỳ hệ thống sao chép hay đồng thuận nào, ta cần trả lời câu hỏi nền tảng nhất của lý thuyết hệ thống phân tán: **Khi nào một hệ thống chạy trên nhiều máy cách xa nhau được coi là hành xử "đúng"?**

Trong lập trình đa luồng trên một CPU (xem *OSTEP* hoặc *C++/Rust Memory Model*), chúng ta dùng khái niệm **Happens-Before** và **Memory Ordering**. Trong hệ thống phân tán, câu trả lời nằm ở hai trục khái niệm lớn mà **Chương 1** sẽ bóc tách tận gốc:

1. **Thời gian và Thứ tự Nhân quả:** Nếu không có đồng hồ vật lý chính xác tuyệt đối, ta lấy gì để sắp xếp sự kiện? Câu trả lời là bộ đôi **Đồng hồ Logic (Lamport / Vector Clock)** và cầu nối thế hệ mới **TrueTime / Hybrid Logical Clocks (HLC)**.
2. **Mô hình Nhất quán (Consistency Models):** Sự khác biệt chí tử giữa *Eventual Consistency* (cuối cùng rồi cũng giống nhau), *Causal Consistency* (giữ đúng thứ tự nguyên nhân–kết quả), *Sequential Consistency* (mọi nút thấy chung một kịch bản tuần tự), và **Linearizability** (mọi thao tác có hiệu lực tức thời trên trục thời gian thực như thể chỉ có đúng 1 bản sao duy nhất).

Hãy bước vào **Chương 1** để dựng vững nền móng lý thuyết trước khi giải phẫu từng giao thức thực chiến.
