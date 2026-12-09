# Chương 5: Giao dịch Phân tán — Two-Phase Commit, Spanner & Mô hình Saga

Trên một máy chủ đơn, giao dịch ACID (xem chi tiết trang dữ liệu, khóa MVCC và nhật ký WAL tại *Database Internals* và *SQL Chương 4*) bảo đảm tính nguyên tử *All-or-Nothing* cực kỳ gọn nhẹ. Nhưng khi dữ liệu nằm trên hai mảnh (*shards*) khác nhau, hoặc vắt qua hai microservice tách biệt hoàn toàn (ví dụ *Order Service* và *Payment Service*), tính nguyên tử không còn tự nhiên tồn tại nữa.

Để không rơi vào cảnh *"đã trừ tiền tài khoản A nhưng chưa cộng vào tài khoản B"*, kỹ sư phải chọn giữa hai thế giới triết lý đối lập: thế giới **Cam kết Nguyên tử Đồng bộ (`2PC`, `Percolator`, `Spanner`)** giữ chặt tính toàn vẹn ACID tuyệt đối nhưng trả giá bằng khóa và độ trễ mạng; và thế giới **Giao dịch Bù trừ Bất đồng bộ (`Saga Pattern` + `Transactional Outbox CDC`)** giải phóng khóa để đạt thông lượng đám mây cao nhưng phải tự quản lý các dị thường thiếu cô lập.

---

## 1. Atomic Commit Phân tán & Giao thức Two-Phase Commit (`2PC` / `XA`)

### Lớp 1 — Bài toán & Trực giác thực tế

Giả sử khách hàng đặt đơn hàng cần thực hiện đồng thời hai thao tác trên hai cơ sở dữ liệu độc lập: (1) trừ tồn kho $1$ chiếc laptop ở Shard Kho (`DB_Inventory`), và (2) trừ $20\text{ triệu}$ ở Shard Ví (`DB_Wallet`). Nếu bạn chỉ chạy song song hai lệnh `COMMIT` riêng lẻ tới hai DB, rất dễ gặp thảm kịch `DB_Inventory` commit xong nhưng `DB_Wallet` bị lỗi *Deadlock* hoặc rớt mạng rồi rollback — kho mất hàng mà ví chưa bị trừ tiền!

**Two-Phase Commit (2PC)** giải bài toán *Atomic Commit* qua một nút trung tâm gọi là **Coordinator (Điều phối viên)** phối hợp với các nút giữ dữ liệu gọi là **Participants (Thành viên)**. Ý tưởng cốt lõi cực kỳ trực giác: *không ai được phép tự ý `COMMIT` cho đến khi TẤT CẢ mọi thành viên cùng thề chắc chắn là mình có thể commit được.*

### Lớp 2 — Giải phẫu Cơ chế `2PC`, Vấn đề Treo Khóa (`Blocking`) & Bẫy `XA`

```text
QUY TRÌNH HAI PHA CỦA TWO-PHASE COMMIT (2PC) & ĐIỂM TREO IN-DOUBT
===========================================================================
  Coordinator                       Participant 1 (Kho)     Participant 2 (Ví)
       │                                    │                       │
       │──[Phase 1: PREPARE(tx_id)]────────►│                       │
       │──[Phase 1: PREPARE(tx_id)]─────────┼──────────────────────►│
       │                          (Ép fsync WAL 'Prepared'          │
       │                           và GIỮ CHẶT ROW LOCKS!)          │
       │◄──────────[VOTE: YES]──────────────│                       │
       │◄──────────[VOTE: YES]──────────────┼───────────────────────│
       │                                    │                       │
  (Coordinator ép fsync WAL 'COMMIT'!)      │                       │
  ═════╪═══► [NẾU COORDINATOR SẬP TẠI ĐÂY!] ╪═══════════════════════╪══════
       │     Cả P1 và P2 đều đã trả YES     │  TRẠNG THÁI IN-DOUBT  │
       │     nhưng CHƯA NHẬN ĐƯỢC QUYẾT!    │  KHÔNG THỂ TỰ ABORT   │
       │     (LOCKS BỊ GIAM VÔ THỜI HẠN!)   │  KHÔNG THỂ TỰ COMMIT! │
       ▼                                    ▼                       ▼
  (Khi Coordinator hồi sinh, đọc WAL và gửi tiếp Phase 2:)
       │──[Phase 2: COMMIT(tx_id)]─────────►│                       │
       │──[Phase 2: COMMIT(tx_id)]──────────┼──────────────────────►│
       │◄──────────[ACK]────────────────────│◄──────────[ACK]───────│
```

:::concept Giải phẫu Tại sao 2PC Là Giao thức Chặn (Blocking Protocol)
Hãy theo dõi chặt chẽ hai lời hứa không thể rút lại trong 2PC:
1. **Pha 1 (`Prepare`):** Coordinator gửi `Prepare(tx_id)` hỏi từng Participant. Để trả lời `YES`, Participant **bắt buộc phải**: (a) kiểm tra đủ điều kiện toàn vẹn (đủ tiền/tồn kho, không deadlock), (b) **giữ chặt toàn bộ các khóa ghi (write locks)** trên các bản ghi liên quan, và (c) **ghi bền vững xuống WAL (`fsync`) trạng thái `PREPARED`** để dù mất điện khởi động lại vẫn nhớ lời hứa này! Một khi đã nói `YES`, Participant **từ bỏ hoàn toàn quyền tự quyết**: nó KHÔNG ĐƯỢC PHÉP tự ý rollback hay commit nữa!
2. **Pha 2 (`Commit` / `Abort`):** Ngay khi nhận đủ 100% phiếu `YES` (hoặc chỉ cần 1 phiếu `NO` / timeout thì quyết `ABORT`), Coordinator **ghi bền vững quyết định xuống WAL (`fsync`) của chính mình** — khoảnh khắc này chính là **điểm không thể quay đầu (Point of No Return)** của giao dịch — rồi phát lệnh `COMMIT`/`ABORT` tới tất cả Participants.

**Thảm họa Coordinator Crash Blocking:** Nếu Coordinator sập *sau* khi P1 và P2 đã trả `YES` và *trước* khi lệnh `COMMIT/ABORT` kịp đến nơi, P1 và P2 rơi vào trạng thái **In-Doubt (Lưỡng lự)**. P1 không thể tự hủy giao dịch (vì nhỡ trước khi sập Coordinator đã kịp gửi `COMMIT` sang cho P2 rồi thì sao?!), và P1 cũng không thể tự commit (vì nhỡ Coordinator đã quyết `ABORT`!). Kết quả là **P1 và P2 buộc phải khóa cứng các dòng dữ liệu liên quan vô thời hạn** cho đến khi Coordinator được sửa sống dậy từ đĩa cũ! Nếu ổ đĩa của Coordinator hỏng vĩnh viễn, kỹ sư vận hành phải can thiệp thủ công giải phóng các giao dịch XA treo.
:::

Ngoài bẫy Blocking, chuẩn **X/Open XA** dùng để chạy 2PC từ tầng ứng dụng (Java JTA, MS DTC, MySQL XA) còn dính thêm ba điểm yếu chí tử:
1. **Khuếch đại xác suất chết ($\prod$ thay vì chịu lỗi):** Chỉ cần **1 trong $M$** thành viên sập ở Pha 1 là toàn bộ giao dịch hủy bỏ. Độ sẵn sàng tổng thể giảm tỷ lệ nghịch với số nút tham gia ($0.99^{10} \approx 0.904$).
2. **Độ trễ & Bùng nổ `fsync`:** Mỗi giao dịch tốn ít nhất **2 lần `fsync` nối tiếp qua mạng** (WAL `PREPARED` trên Participants + WAL `COMMIT` trên Coordinator) và có thể tốn tới 4 lần `fsync` nếu ghi bền vững cả Phase 2, làm tăng thời gian giữ khóa gấp $10\text{--}100\times$ giao dịch đơn nút.
3. **Bóng ma giao dịch XA mồ côi:** Khi ứng dụng web khởi động lại giữa lúc chạy XA, nó quên mất ID các giao dịch đang giữ khóa trong DB, dẫn đến những bản ghi bị treo khóa *In-Doubt* hàng ngày trời không ai hay biết cho tới khi cả bảng bị tắc nghẽn.

### Lớp 3 — Đánh giá 2026: XA Chết ở Tầng Ứng dụng, Sống Khỏe Bên Trong Distributed SQL

Đến năm 2026, chuẩn XA từ ứng dụng gọi ngang qua các database rời rạc gần như bị loại bỏ hoàn toàn trong kiến trúc cloud-native. Tuy nhiên, bản thân giao thức **2PC lại không hề chết** — trái lại, nó chạy hàng tỷ lần mỗi giây ngay bên trong lõi của **Google Spanner, CockroachDB, TiDB/TiKV và YugabyteDB**! Bí quyết nằm ở chỗ các hệ thống này đã loại bỏ tận gốc lỗi treo của Coordinator bằng cách **bọc Coordinator vào trong nhóm đồng thuận Raft/Paxos** (Mục 2 ngay sau đây).

---

## 2. Giải Bài toán Blocking & Độ trễ bằng Đồng thuận: `Percolator` & `Google Spanner`

### Lớp 1 — Bài toán & Trực giác thực tế

Tại sao Coordinator sập lại làm 2PC bị treo? Vì Coordinator chỉ là **một máy tính đơn lẻ** nắm giữ trạng thái quyết định trong WAL cục bộ! Nếu thay Coordinator đơn lẻ đó bằng một **nhóm đồng thuận Raft/Paxos 3 hoặc 5 nút** — và tương tự mỗi Participant cũng là một nhóm Raft/Paxos thay vì 1 máy đơn — thì ngay cả khi máy giữ vai trò Leader của Coordinator bốc cháy giữa Pha 1 và Pha 2, nhóm Raft đó lập tức bầu ra Leader mới giữ nguyên trạng thái quyết định giao dịch và hoàn tất Pha 2 trong vài trăm mili-giây!

### Lớp 2 — Giải phẫu Kiến trúc Google Percolator & Google Spanner

#### 1. Google Percolator (Nền tảng của TiKV / TiDB)
Xây dựng trên Bigtable với một **Timestamp Oracle (TSO)** cấp dấu thời gian đơn điệu toàn cục, **Percolator** cài đặt giao dịch đa khóa theo mô hình **2PC phi tập trung dựa trên Primary Lock**:
- Worker xin `start_ts` từ TSO và đọc bản ghi theo Snapshot Isolation (MVCC) tại `start_ts`.
- **Pha 1 (`Prewrite`):** Worker chọn ngẫu nhiên 1 khóa trong tập ghi làm **`Primary Lock`**, các khóa còn lại làm **`Secondary Locks`** (mỗi Secondary Lock ghi một con trỏ trỏ tới tọa độ của Primary Lock!). Worker ghi dữ liệu tạm và đặt khóa lên tất cả các dòng (nếu gặp xung đột ghi từ giao dịch mới hơn $\implies$ Abort).
- **Pha 2 (`Commit`):** Worker xin `commit_ts` từ TSO rồi **chỉ cần xóa `Primary Lock` và ghi bản ghi Commit vào đúng dòng Primary đó** bằng 1 thao tác nguyên tử trên 1 dòng duy nhất! Khoảnh khắc Primary chuyển từ trạng thái *Locked* sang *Committed* chính thức là **điểm Commit toàn cục của cả giao dịch**; ngay sau đó Worker có thể trả lời thành công cho Client và đi dọn các Secondary Locks ở chế độ nền.
- **Sức mạnh tự phục hồi (No Blocking):** Nếu Worker chết giữa chừng để lại hàng tá Secondary Locks mồ côi, bất kỳ Worker nào khác đụng phải Secondary Lock đó chỉ việc đi theo con trỏ kiểm tra đúng dòng **Primary Lock**: nếu Primary đã Commit $\implies$ Worker kia giúp hoàn tất nốt Secondary; nếu Primary vẫn còn treo quá hạn TTL $\implies$ Worker kia xóa Primary để hủy sạch giao dịch mà không bao giờ bị khóa chết!

#### 2. Google Spanner (`2PL + 2PC + Multi-Paxos + TrueTime`)
**Google Spanner** tiến thêm một bước vượt bậc để đạt tới **External Consistency (Strict Serializability)** ở quy mô toàn cầu mà không cần một Timestamp Oracle (TSO) tập trung làm cổ chai:

```text
KIẾN TRÚC GIAO DỊCH ĐA SHARD CỦA GOOGLE SPANNER
===========================================================================
  Client ──► Shard A [Paxos Group A] (Participant + Lock Table + TrueTime)
         └─► Shard B [Paxos Group B] (Coordinator Leader + Paxos WAL)

  Luồng Đọc-Ghi (Read-Write Tx với Strict Two-Phase Locking 2PL):
   1. Client xin Read/Write locks tại các Paxos Leader của từng shard liên quan.
   2. Khi Commit, chọn Shard B làm Coordinator Leader; chạy 2PC qua Paxos:
      • Mỗi shard tự ghi record Prepare/Commit vào nhật ký PAXOS ĐA SỐ (chịu lỗi!).
   3. Coordinator lấy timestamp s >= TT.now().latest; CHỜ HẾT COMMIT WAIT (2*epsilon)
      trước khi trả kết quả về cho Client và nhả locks!
   => Mọi Read-Only Transaction (chỉ đọc) tại bất kỳ bản sao Paxos gần nhất nào
      chỉ cần đọc tại s_read = TT.now().latest mà KHÔNG CẦN LOCK, KHÔNG CẦN 2PC!
```

Điểm thiên tài của Spanner nằm ở chỗ kết hợp bốn mảnh ghép đã học từ Chương 1 đến Chương 4:
- **Multi-Paxos** trên từng shard loại bỏ lỗi Coordinator Crash Blocking của 2PC.
- **Strict 2PL (Two-Phase Locking)** bảo đảm tính Tuần tự hóa (Serializability) cho các giao dịch đọc-ghi.
- **2PC** bảo đảm tính Nguyên tử (Atomicity) giữa nhiều nhóm Paxos khác nhau.
- **TrueTime + Commit Wait ($2\varepsilon$)** bảo đảm thứ tự timestamp khớp tuyệt đối với thời gian thực (**External Consistency**), từ đó biến mọi truy vấn **Read-Only** (thường chiếm >90% tải hệ thống) thành thao tác **không khóa (lock-free)** và **không cần hỏi Coordinator** tại ngay bản sao gần người dùng nhất!

### Lớp 3 — Đánh giá 2026: Parallel Commits & Tối ưu 1 RTT

:::modern2026 CockroachDB Parallel Commits & TiKV Async Commit (Giảm 50% Độ trễ 2PC) | status=evolved
Nhược điểm cố hữu của 2PC là tốn 2 nhịp mạng (1 RTT `Prepare` + 1 RTT `Commit`). Đến năm 2026, cả **CockroachDB (Parallel Commits)** và **TiKV (Async Commit)** đều đã rút gọn đường găng xuống chỉ còn **1 RTT duy nhất**! Bằng cách ghi nhận danh sách tất cả các khóa tham gia ngay trong bản ghi giao dịch ở trạng thái `STAGING` và chạy ghi các Intent Locks song song với lệnh xác thực trạng thái, hệ thống có thể xác định giao dịch đã chắc chắn commit ngay khi toàn bộ các Intent ghi xong xuống các nhóm Raft — trả lời `OK` cho Client ngay ở cuối Pha 1 mà không cần đợi thêm vòng mạng Pha 2!
:::

---

## 3. Mô hình Saga — Giao dịch Bù trừ Dài hạn (Long-Lived Transactions)

### Lớp 1 — Bài toán & Trực giác thực tế

2PC/Spanner giải quyết hoàn hảo bài toán khi mọi shard nằm chung trong một cơ sở dữ liệu phân tán thống nhất. Nhưng hãy xét quy trình đặt vé máy bay và thanh toán thương mại điện tử vắt qua 4 microservice tách rời nhau hoàn toàn (thậm chí dùng 4 loại database khác nhau + API cổng thanh toán Stripe/VNPay bên thứ ba):
1. `Order Service` tạo đơn `PENDING` (PostgreSQL).
2. `Inventory Service` giữ chỗ hàng (MySQL).
3. `Wallet / Payment API` trừ tiền thẻ tín dụng (Stripe REST API — không hề hỗ trợ giao thức `XA Prepare`!).
4. `Shipping Service` lên lịch giao vận.

Nếu giữ khóa cơ sở dữ liệu suốt thời gian chờ cổng thanh toán bên thứ ba phản hồi ($2\text{--}10\text{ giây}$), toàn bộ bảng đơn hàng và tồn kho sẽ tắc cứng! Giải pháp cho kiến trúc microservice rời rạc là **Saga Pattern** (do Hector Garcia-Molina & Kenneth Salem đề xuất từ năm 1987, được hiện đại hóa làm chuẩn mực Microservices).

### Lớp 2 — Giải phẫu Cơ chế: Chuỗi Giao dịch Bù trừ, Pivot & Orchestration vs Choreography

**Saga** bẻ một giao dịch phân tán dài thành một chuỗi gồm $n$ **Giao dịch Cục bộ ACID độc lập** $T_1, T_2, \dots, T_n$. Ngay sau khi mỗi $T_i$ hoàn tất, nó **commit thật sự xuống DB cục bộ và giải phóng khóa ngay lập tức**. Nếu bước $T_{k+1}$ thất bại vì lý do nghiệp vụ (ví dụ hết tiền hoặc hết hàng), Saga thực thi chuỗi **Giao dịch Bù trừ (Compensating Transactions)** theo **chiều ngược lại**: $C_k, C_{k-1}, \dots, C_1$ để hoàn tác tác động ngữ nghĩa (ví dụ cộng trả lại tồn kho, hoàn tiền, đánh dấu đơn hàng `CANCELLED`).

Để thiết kế một Saga không bị kẹt nửa chừng, mọi bước trong Saga bắt buộc phân loại rõ thành ba nhóm:

```text
CẤU TRÚC BA NHÓM GIAO DỊCH TRONG MỘT SAGA CHUẨN
===========================================================================
  [ T1: Tạo Đơn ] ──► [ T2: Giữ Kho ] ──► [ T3: Trừ Tiền (PIVOT) ] ──► [ T4: Giao Hàng ]
  (Compensatable)     (Compensatable)       (Điểm Không Quay Đầu!)       (Retryable!)
        ▲                   ▲                        │                        │
        │                   │            Nếu T3 thất bại:             BẮT BUỘC THÀNH CÔNG!
        └─── C1: Hủy Đơn ◄──┴── C2: Nhả Kho     chạy ngược C2 -> C1!   (Thử lại có Exponential
                                                                        Backoff tới khi xong)
```

1. **Compensatable Transactions ($T_1 \dots T_{p-1}$):** Các bước nằm trước *Pivot*, có thể hoàn tác sạch sẽ bằng một giao dịch bù trừ ngữ nghĩa ($C_i$). Lưu ý: bù trừ **không** khôi phục lại lịch sử y hệt như chưa từng xảy ra (dòng thời gian đã lưu vết tạo đơn rồi hủy đơn), mà đưa trạng thái nghiệp vụ về tương đương hợp lệ.
2. **Pivot Transaction ($T_p$):** **Ranh giới quyết định thành bại của cả Saga!** Nếu Pivot thất bại, Saga quay đầu chạy bù trừ ngược; khoảnh khắc Pivot thành công, Saga **không được phép quay đầu nữa** mà bắt buộc phải tiến tới đích bằng mọi giá. (Ví dụ: thao tác gọi API trừ tiền thẻ khách hàng hoặc phát hành vé không hoàn hủy).
3. **Retryable Transactions ($T_{p+1} \dots T_n$):** Các bước nằm sau Pivot, được thiết kế chỉ chạm tới lỗi hạ tầng tạm thời (rớt mạng, DB restart) chứ không được phép từ chối vì lỗi nghiệp vụ (vì mọi kiểm tra điều kiện nghiệp vụ đã phải khóa/kiểm từ trước Pivot!). Toàn bộ các bước này và mọi giao dịch bù trừ $C_i$ **bắt buộc phải có tính Lũy đẳng (Idempotent)** để thử lại an toàn cho tới khi thành công!

Hai cách điều phối Saga trong thực tế:

| Tiêu chí So sánh | Choreography (Vũ đạo Phi tập trung) | Orchestration (Nhạc trưởng Điều phối) |
| :--- | :--- | :--- |
| **Cách vận hành** | Không có bộ điều phối trung tâm; mỗi dịch vụ commit xong tự bắn sự kiện (`OrderCreated`, `StockReserved`) lên Kafka/Event Bus để dịch vụ tiếp theo nghe và chạy tiếp. | Một **Saga Orchestrator** trung tâm (state machine bền vững) gửi lệnh tường minh tới từng dịch vụ (`ReserveStock`, `ChargeCard`), theo dõi trạng thái và chủ động kích hoạt bù trừ khi lỗi. |
| **Ưu điểm** | Rất gọn khi chỉ có 2–3 bước; các dịch vụ ít phụ thuộc trực tiếp vào nhau (*loose coupling*). | Luồng nghiệp vụ tập trung ở một nơi dễ đọc, dễ xử lý Timeout/Bù trừ ngược phức tạp và không bị vòng lặp phụ thuộc sự kiện (*cyclic dependency*). |
| **Nhược điểm** | Khi workflow lên 6–10 bước, logic luồng phân tán rải rác khắp 10 repo dịch vụ, cực kỳ khó debug hoặc thêm bước bù trừ mới. | Nguy cơ biến Orchestrator thành "God Service" chứa quá nhiều logic nghiệp vụ thay vì chỉ giữ khung điều phối trạng thái. |

### Lớp 3 — Đánh giá 2026: Trỗi dậy của Durable Execution (`Temporal` / `Restate`)

:::modern2026 Saga Hiện đại Năm 2026: Durable Execution Engines (Temporal · Restate) | status=evolved
Việc tự viết tay bảng trạng thái Saga Orchestrator cùng hàng chục bảng hẹn giờ timeout và bảng bù trừ rất dễ sót edge case khi tiến trình Orchestrator bị crash giữa chừng. Đến năm 2026, chuẩn mực công nghiệp cho Saga Orchestration đã chuyển mạnh sang **Durable Execution Engines** như **Temporal.io** và **Restate**: lập trình viên viết luồng Saga như một hàm code tuần tự bình thường (`try { reserve(); charge(); ship(); } catch { compensate(); }`), trong khi nền tảng tự động lưu vết nhật ký sự kiện bền vững cho từng bước gọi mạng — nếu tiến trình Orchestrator sập hay restart sau 3 ngày, nó tự phát lại nhật ký (*deterministic replay*) phục hồi đúng dòng `await` đang dở dang mà không chạy lặp lại các bước đã hoàn tất!
:::

---

## 4. Vấn đề Thiếu Cô lập (`ACD` không có `I`) trong Saga & Các Biện pháp Đối phó

### Lớp 1 — Bài toán & Trực giác thực tế

Hầu hết kỹ sư áp dụng Saga chỉ nhớ tới hai chữ *Atomicity* (qua bù trừ) mà quên mất một sự thật động trời: **Saga chỉ có `A-C-D` chứ HOÀN TOÀN KHÔNG CÓ `I` (Isolation)!** Bởi vì mỗi bước $T_1, T_2$ đều commit thật xuống cơ sở dữ liệu ngay lập tức, toàn bộ dữ liệu trung gian dang dở lập tức bị phơi bày ra cho mọi giao dịch đồng thời khác nhìn thấy!

Điều này sinh ra ba dị thường nghiêm trọng:
1. **Lost Updates (Mất Cập nhật):** Saga A đọc số dư `1.000.000đ` ở $T_1$; trong lúc Saga A đang chạy tiếp $T_2$, Saga B nhảy vào cộng thêm `500.000đ` thành `1.500.000đ`; sau đó Saga A thất bại ở $T_3$ và chạy bù trừ ghi đè lại giá trị cũ `1.000.000đ` $\implies$ mất trắng `500.000đ` của Saga B!
2. **Dirty Reads (Đọc Bẩn):** Saga A trừ số dư ví xuống `0đ` ở $T_1$ để chuẩn bị mua hàng; ngay khoảnh khắc đó Saga B đọc thấy số dư bằng `0đ` và từ chối một thanh toán hóa đơn khẩn cấp khác; vài mili-giây sau Saga A bị lỗi hết hàng nên hoàn lại tiền $\implies$ Saga B bị từ chối oan ức dựa trên dữ liệu chưa hoàn tất!
3. **Fuzzy / Non-repeatable Reads:** Một báo cáo tài chính đọc 2 bước trong Saga ở hai thời điểm khác nhau thấy tổng tiền không khớp.

### Lớp 2 — Giải phẫu 5 Biện pháp Đối phó Thiếu Cô lập (ACD Countermeasures)

Để khóa chặn ba dị thường trên mà vẫn không dùng 2PC giữ khóa vật lý, kiến trúc Saga bắt buộc áp dụng các biện pháp **Cô lập Ngữ nghĩa (Semantic Countermeasures)** ở tầng ứng dụng:

| Biện pháp Đối phó | Cơ chế Kỹ thuật Cụ thể | Dị thường Được Chặn |
| :--- | :--- | :--- |
| **1. Semantic Lock (Khóa Ngữ nghĩa)** | Bước có thể bù trừ ($T_1$) không ghi đè thẳng trạng thái cuối mà đánh dấu bản ghi bằng một cờ nghiệp vụ như `status = APPROVAL_PENDING` hoặc `reserved_by_tx = saga_id`. Các Saga khác nhìn thấy cờ này phải chờ hoặc từ chối xử lý dòng đang `PENDING`. Bước cuối hoặc bước bù trừ sẽ gỡ cờ về `APPROVED` / `CANCELLED`. | Chặn **Dirty Read** và **Lost Update** ở tầng ứng dụng! |
| **2. Commutative Updates (Cập nhật Giao hoán)** | Thiết kế mọi thao tác sửa số liệu thành phép cộng/trừ delta nguyên tử (`UPDATE wallets SET balance = balance - 500 WHERE id = 1 AND balance >= 500`) thay vì đọc ra RAM rồi ghi đè giá trị tuyệt đối (`SET balance = 500`). Vì phép cộng và phép trừ giao hoán ($+500 - 200 = -200 + 500$), bù trừ chỉ việc cộng trả đúng phần delta (`+200`) mà không làm mất cập nhật của Saga xen giữa! | Triệt tiêu hoàn toàn **Lost Update**! |
| **3. Pessimistic View (Sắp xếp Bi quan)** | Đảo thứ tự các bước trong Saga để đưa các thao tác dễ gây Dirty Read theo hướng thuận lợi về cuối, hoặc chạy bước "trừ/giữ hạn mức" trước bước "cộng thêm hạn mức" nhằm đảm bảo nếu Saga thất bại nửa chừng, người dùng không thể lạm dụng số dư ảo trung gian để rút vượt mức! | Chặn lỗ hổng **chi tiêu hai lần (Double-spend)** do Dirty Read! |
| **4. Reread Value (Đọc lại Kiểm chứng Lạc quan)** | Trước khi ghi đè bản ghi ở bước bù trừ hoặc bước cuối, đọc lại giá trị kèm `version` (`Optimistic Locking`): nếu bản ghi đã bị giao dịch khác sửa xen vào, hủy bỏ nhánh hiện tại và xử lý xung đột thay vì ghi đè mù. | Chặn **Lost Update**. |
| **5. Idempotency Keys (Khóa Lũy đẳng)** | Lưu một cột khóa duy nhất `(saga_id, step_id)` vào bảng `processed_requests` ngay trong cùng giao dịch ACID cục bộ của từng dịch vụ (chi tiết xem *Shared Glossary — Idempotency Key*). Mọi thông điệp trùng từ Kafka/Retry khi mạng chập chờn đều chỉ thực thi đúng một lần duy nhất về mặt ngữ nghĩa (**Effectively-Once**). | Chặn trừ tiền / hoàn tiền **2 lần** khi retry bù trừ! |

```python
# saga_semantic_lock.py — Mô phỏng Saga với Semantic Lock + Commutative Delta + Idempotency
class WalletDB:
    def __init__(self, balance):
        self.balance = balance
        self.holds = {}        # saga_id -> held_amount (Semantic Lock!)
        self.idempotency = {}  # req_id -> result

    def reserve_funds(self, saga_id, req_id, amount):
        if req_id in self.idempotency:
            return self.idempotency[req_id]
        # Giao dịch ACID cục bộ: kiểm tra đủ tiền, trừ delta và đánh dấu Semantic Lock (holds)
        if self.balance < amount:
            res = (False, "INSUFFICIENT_FUNDS")
        else:
            self.balance -= amount
            self.holds[saga_id] = amount
            res = (True, f"HELD {amount} (avail={self.balance})")
        self.idempotency[req_id] = res
        return res

    def commit_hold(self, saga_id):
        # Chốt chính thức sau Pivot: gỡ Semantic Lock hold mà không đổi balance
        return self.holds.pop(saga_id, 0)

    def compensate_release(self, saga_id, req_id):
        if req_id in self.idempotency:
            return self.idempotency[req_id]
        held = self.holds.pop(saga_id, 0)
        self.balance += held  # Commutative delta: hoàn trả đúng phần đã giữ!
        res = (True, f"RELEASED {held} (avail={self.balance})")
        self.idempotency[req_id] = res
        return res

db = WalletDB(balance=1000)
print("Saga1 reserve 600:", db.reserve_funds("s1", "req-s1-res", 600))
print("Saga2 reserve 500 (blocked by Semantic Lock effect!):", db.reserve_funds("s2", "req-s2-res", 500))
print("Saga1 fails downstream -> compensate:", db.compensate_release("s1", "req-s1-comp"))
print("Saga1 retry compensate (idempotent!):", db.compensate_release("s1", "req-s1-comp"))
print("Final balance (MUST BE 1000):", db.balance)
```

---

## 5. Bẫy Ghi Kép (`Dual-Write`) & Transactional Outbox + Log-Based CDC

### Lớp 1 — Bài toán & Trực giác thực tế

Khi viết mã xử lý bước $T_1$ trong Choreography Saga (hoặc bất kỳ microservice nào cần phát sự kiện sang Kafka sau khi lưu Database), 90% lập trình viên mới viết đoạn code tưởng chừng vô hại sau:

```python
# CẢNH BÁO: CODE LỖI DUAL-WRITE KINH ĐIỂN!
def create_order(order):
    db.execute("INSERT INTO orders VALUES (...)")
    db.commit()                 # <--- Điểm (1)
    kafka.publish("OrderCreated", order)  # <--- Điểm (2)
```

Nếu tiến trình sập hoặc rớt mạng ngay giữa Điểm (1) và Điểm (2): **Đơn hàng đã nằm trong DB nhưng sự kiện `OrderCreated` biến mất vĩnh viễn** — các dịch vụ phía sau không bao giờ xử lý đơn đó! Ngược lại, nếu bạn đảo thứ tự gọi `kafka.publish()` lên *trước* `db.commit()`, thì khi DB bị rollback vì lỗi khóa ngoại, Kafka vẫn bắn ra một **sự kiện ma** khiến dịch vụ kho trừ hàng cho một đơn không hề tồn tại! Hiện tượng ghi độc lập vào hai hệ thống khác nhau không chung giao dịch này gọi là **Dual-Write Problem**.

### Lớp 2 — Giải phẫu Kiến trúc Transactional Outbox & Log-Based CDC (`Debezium`)

Cách duy nhất loại bỏ Dual-Write mà không dùng 2PC giữa PostgreSQL và Kafka là **biến việc phát sự kiện thành một phần của chính giao dịch ACID cục bộ duy nhất**:

```text
KIẾN TRÚC TRANSACTIONAL OUTBOX + LOG-BASED CDC (DEBEZIUM)
===========================================================================
1. Giao dịch ACID cục bộ duy nhất trong DB nghiệp vụ:
   BEGIN;
     INSERT INTO orders (id, user_id, status) VALUES ('o1', 'u9', 'PENDING');
     INSERT INTO outbox (event_id, aggregate_id, topic, payload)
       VALUES ('ev-101', 'o1', 'orders.events', '{"type":"OrderCreated",...}');
   COMMIT;   <-- Hoặc CẢ HAI cùng vào đĩa, hoặc CẢ HAI cùng biến mất! (0% Dual-Write!)

2. Đẩy sự kiện ra Kafka đáng tin cậy (chọn 1 trong 2 cách):
   • Cách A (Polling Publisher): Worker định kỳ SELECT * FROM outbox ORDER BY id LIMIT 100
     -> publish Kafka -> DELETE FROM outbox WHERE id IN (...). (Đơn giản, nhưng tăng tải DB).
   • Cách B (Log-Based CDC — Debezium): Đọc trực tiếp luồng Replication WAL / Binlog của DB!
     PostgreSQL WAL ──► [ Debezium Connector ] ──► [ Kafka Topic ] ──► [ Consumer (+Dedup) ]
     (Độ trễ ~5-20ms, 0 truy vấn SELECT lên bảng nghiệp vụ, giữ nguyên thứ tự commit!)
```

Bởi vì Log-Based CDC (như Debezium đọc *PostgreSQL Logical Decoding Replication Slot* hoặc *MySQL Binlog*) chỉ đọc tuần tự tệp nhật ký WAL vốn đã tồn tại sẵn của DB:
1. **Không bao giờ bỏ sót sự kiện:** Chỉ những bản ghi `outbox` nằm trong giao dịch đã `COMMIT` thành công mới được CDC phát hành; các giao dịch bị `ROLLBACK` tự động bị bỏ qua!
2. **Bảo đảm At-Least-Once Delivery:** Nếu Debezium hoặc Kafka broker sập giữa lúc đẩy tin và chưa kịp lưu offset đã xác nhận, khi sống lại Debezium đọc tiếp từ vị trí LSN cũ và gửi lại thông điệp đó — không bao giờ mất tin, chỉ có khả năng gửi trùng tối thiểu 1 lần khi crash.
3. **Consumer-Side Idempotent Deduplication (Đạt chuẩn Effectively-Once):** Phía nhận (Consumer) lấy `event_id` của thông điệp kiểm tra/chèn vào bảng `inbox` / `processed_events(event_id PRIMARY KEY)` trong chính giao dịch DB của dịch vụ nhận để lọc sạch bản sao trùng lặp!

### Lớp 3 — Đánh giá 2026 & Chuẩn Thực chiến Microservices

:::modern2026 Transactional Outbox + CDC Là Chuẩn Bất Di Bất Dịch Năm 2026 | status=valid
Đến năm 2026, sự kết hợp **Saga (Orchestration via Durable Execution hoặc Choreography) + Semantic Locks + Transactional Outbox + Log-Based CDC (`Debezium` / `Kafka Connect`) + Idempotency Keys** đã hoàn toàn đánh bại giao dịch phân tán XA trong kiến trúc microservices. Các đội ngũ cũng áp dụng triệt để kỹ thuật **Outbox Table Partitioning** (chia bảng `outbox` theo ngày để `DROP PARTITION` thay vì `DELETE` từng dòng gây phình MVCC dead-tuples/bloat trên PostgreSQL) hoặc dùng chế độ không lưu trữ lâu dài chỉ cần `INSERT` vào `outbox` rồi dùng WAL CDC phát thẳng mà không để tích tụ bảng chính.
:::

Chúng ta đã đi qua những giao thức đòi hỏi trật tự nghiêm ngặt và thỏa thuận đa số khắt khe (Raft, Paxos, 2PC/Spanner, Saga). Nhưng còn một họ hệ thống phân tán khác hoàn toàn — nơi hàng nghìn nút giao tiếp ngang hàng không có Leader trung tâm, và người dùng trên nhiều châu lục sửa chung một tài liệu ngay cả khi đang tắt Wi-Fi trên máy bay? **Chương 6** sẽ bóc tách **Giao thức Gossip / SWIM**, toán học hội tụ kỳ diệu của **CRDTs**, và cuộc cách mạng kiểm chứng hệ thống phân tán năm 2026: **Deterministic Simulation Testing (DST)** và **Jepsen**.
