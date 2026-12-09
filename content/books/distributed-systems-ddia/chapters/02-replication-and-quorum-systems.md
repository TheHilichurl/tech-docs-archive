# Chương 2: Sao chép Dữ liệu (Replication) & Hệ thống Đa số Quorum

Nếu dữ liệu chỉ nằm trên một ổ đĩa ở một máy chủ duy nhất, chỉ cần cháy nguồn hoặc lỗi bo mạch chủ là toàn bộ dịch vụ ngừng hoạt động. **Sao chép dữ liệu (Replication)** — giữ bản sao giống hệt của cùng một tập dữ liệu trên nhiều máy đặt ở nhiều rack hoặc vùng khả dụng khác nhau — giải quyết đồng thời ba mục tiêu: tăng độ sẵn sàng (*high availability*), chịu lỗi phần cứng (*fault tolerance*) và hạ độ trễ bằng cách đưa bản sao lại gần người dùng về mặt địa lý.

Khó khăn cốt lõi của sao chép không nằm ở việc dữ liệu tĩnh giống nhau (đó chỉ là sao lưu), mà nằm ở **việc xử lý dữ liệu đang thay đổi liên tục**. Có ba kiến trúc kinh điển giải bài toán này: **Single-Leader**, **Multi-Leader**, và **Leaderless (Dynamo-style)**. Mỗi kiến trúc mang theo những dị thường tinh vi mà nếu bỏ sót, hệ thống vẫn chạy xanh đèn nhưng âm thầm làm mất hoặc đảo lộn dữ liệu người dùng.

---

## 1. Kiến trúc Single-Leader: Đồng bộ, Bất đồng bộ & Thảm họa Failover

### Lớp 1 — Bài toán & Trực giác thực tế

Trong mô hình phổ biến nhất — **Single-Leader (Primary–Replica / Master–Slave)**, toàn bộ các lệnh **Ghi** đều phải đi qua một nút duy nhất gọi là **Leader**. Leader ghi thay đổi vào nhật ký bền vững cục bộ (Write-Ahead Log — xem cấu trúc trang và WAL trong *Database Internals* và *SQL Chương 4*), rồi phát luồng thay đổi đó sang các **Follower**. Các nút Follower nhận nhật ký và áp dụng lại theo đúng trình tự, từ đó có thể phục vụ các truy vấn **Đọc** để chia tải.

Nhưng một câu hỏi sống còn lập tức nảy sinh: **Khi Leader vừa ghi xong vào đĩa của mình, nó có nên đợi các Follower xác nhận ghi xong rồi mới báo thành công cho Client hay không?** Câu trả lời chia kiến trúc Single-Leader làm ba chế độ với sự đánh đổi nghiệt ngã giữa **độ trễ/khả năng sống** và **nguy cơ mất dữ liệu (RPO)**.

### Lớp 2 — Giải phẫu Cơ chế: Sync vs Async vs Semi-Sync & Rủi ro Failover

| Chế độ Sao chép | Cơ chế Xác nhận Ghi (Write Path) | Độ trễ Ghi & Độ sẵn sàng | Rủi ro Mất dữ liệu (Failover) |
| :--- | :--- | :--- | :--- |
| **Synchronous (Đồng bộ toàn phần)** | Leader đợi **mọi** Follower ghi xuống đĩa và trả ACK rồi mới báo `OK` cho Client. | Rất chậm; **chỉ cần 1 Follower sập hay đứt mạng là toàn hệ thống treo ghi vĩnh viễn!** | Bằng **0** (RPO = 0) nếu mọi Follower cùng đồng bộ. |
| **Asynchronous (Bất đồng bộ)** | Leader ghi xuống WAL cục bộ và trả `OK` ngay lập tức; đẩy log sang Follower ở nền. | Nhanh nhất (1 RTT tới Leader); Leader vẫn ghi tốt dù toàn bộ Follower đều chết. | **Mất dữ liệu!** Mọi giao dịch đã commit trên Leader nhưng chưa kịp gửi tới Follower mới lên ngôi sẽ bị mất vĩnh viễn. |
| **Semi-Synchronous (Bán đồng bộ)** | Chọn **đúng 1 Follower** chạy đồng bộ (`sync_standby`), các Follower còn lại chạy bất đồng bộ. Nếu Follower đồng bộ chết, thăng cấp ngay một Follower khác lên làm đồng bộ. | Trễ thêm 1 RTT tới Follower gần nhất; vẫn sống khi 1 Follower hỏng. | Bảo đảm luôn có ít nhất **2 bản sao** giữ dữ liệu (Leader + 1 Sync Follower). |

```text
LUỒNG SAO CHÉP BÁN ĐỒNG BỘ & THẢM HỌA CẮT CỤT NHẬT KÝ KHI FAILOVER
============================================================================
1. Vận hành Semi-Sync bình thường:
   Client --[write X=42, LSN=105]--> Leader (WAL: 105)
                                       ├──[Sync  RTT]──> Follower A (WAL: 105) -> ACK
                                       └──[Async ...]──> Follower B (WAL: 102, chậm!)

2. Sự cố Split-Brain / Unclean Failover (Async):
   • Leader cũ L1 chết cứng ở LSN=108 (Client ĐÃ nhận OK cho 106, 107, 108!).
   • Follower B (mới có tới LSN=102) được thăng cấp lên làm Leader L2,
     nhận ngay lệnh ghi mới ở LSN=103..106.
   • L1 khởi động lại, nhận thấy L2 có Epoch/Term cao hơn: L1 buộc phải CẮT CỤT
     (truncate) toàn bộ LSN 103..108 của mình để đồng bộ lại từ L2!
   => Các bản ghi 106..108 đã từng trả OK cho Client BỐC HƠI VĨNH VIỄN!
```

Quá trình thay thế Leader chết (**Failover**) là một trong những thời điểm nguy hiểm nhất trong vận hành hệ thống phân tán, chứa ba cái bẫy lớn:
1. **Phát hiện chết giả do Timeout:** Nếu `heartbeat_timeout` đặt quá ngắn ($2\text{ giây}$), một đợt tăng đột biến tải mạng hoặc GC pause ngắn cũng kích hoạt failover không cần thiết, làm tụt thông lượng gấp bội do đồng bộ lại và làm rớt kết nối hàng loạt.
2. **Nguy cơ Split-Brain (Hai Leader cùng sống):** Nếu Follower B tự phong làm Leader mới trong khi Leader cũ L1 thực chất chỉ bị đứt cáp tạm thời hoặc vừa tỉnh dậy từ GC pause, cả hai đều nhận lệnh ghi từ hai nhóm client khác nhau. Nếu hệ thống không có cơ chế đồng thuận đa số (Chương 4) và không khóa cổng nguồn (**STONITH** — *Shoot The Other Node In The Head*) hoặc **Fencing Token**, hai nhánh sẽ ghi đè nát dữ liệu của nhau!
3. **Bẫy WAL Truncation & Khóa tự động tăng (Auto-Increment Collision):** Nếu L1 đã cấp `user_id = 1005` cho bản ghi bị cắt cụt lúc failover, còn L2 cũng cấp `user_id = 1005` cho một người dùng hoàn toàn khác ở bảng phụ thuộc (như Redis Cache hoặc Kafka), tham chiếu khóa ngoại toàn hệ thống sẽ bị nhiễm chéo vĩnh viễn (*GitHub/MySQL 2012 outage* kinh điển).

### Lớp 3 — Đánh giá 2026 & Thực tế PostgreSQL / MySQL

Trên thực tế sản xuất năm 2026, hầu như không hệ thống OLTP nào chạy **Synchronous Replication** toàn cụm. PostgreSQL triển khai chuẩn mực `synchronous_commit = remote_apply` hoặc `on` kết hợp `synchronous_standby_names = 'ANY 1 (replica1, replica2)'` (bán đồng bộ linh hoạt theo ngưỡng Quorum nhỏ) để tránh 1 bản sao chậm kéo chết cả Primary. Đồng thời, các cụm đám mây như AWS Aurora hoặc Neon tách hẳn tầng Compute và Storage: Primary không gửi trực tiếp cả trang dữ liệu mà chỉ bắn các bản ghi WAL siêu nhẹ qua một **Quorum Storage Layer** 6 nút (ghi 4/6 nút qua 3 AZ), loại bỏ hoàn toàn quá trình cắt cụt WAL rủi ro khi thay thế nút Primary tính toán.

---

## 2. Bốn Dị thường Độ trễ Sao chép (Replication Lag) & Cách Khắc phục

### Lớp 1 — Bài toán & Trực giác thực tế

Trong hệ thống đọc-nhiều ghi-ít (*read-heavy*), kỹ sư thường đặt một Leader nhận lệnh ghi và dàn $5\text{--}10$ Read Replicas chạy bất đồng bộ để chia tải đọc. Trên giấy tờ, độ trễ sao chép (*replication lag*) bình thường chỉ khoảng $5\text{--}20\text{ ms}$, nghe hoàn toàn vô hại. Nhưng khi replica bị kẹt truy vấn nặng hoặc nghẽn mạng, độ trễ này nhảy vọt lên vài giây đến vài phút — tạo ra ba hiện tượng "ma quái" khiến người dùng tưởng hệ thống vừa đánh mất dữ liệu của họ.

### Lớp 2 — Giải phẫu Ba Bảo đảm Mức Phiên (Session Consistency Guarantees)

#### 1. Read-Your-Writes (Đọc lại được Dữ liệu Vừa Ghi của Chính Mình)
**Hiện tượng lỗi:** Người dùng vừa cập nhật tiểu sử hoặc đăng bình luận mới (lệnh ghi đi tới **Leader** và báo thành công). Trình duyệt lập tức gọi `GET /profile` để tải lại trang, bộ cân bằng tải đẩy yêu cầu đọc sang **Replica 2** đang chậm $3\text{ giây}$: bình luận vừa đăng biến mất không dấu vết! Người dùng tưởng lỗi nên bấm gửi lại liên tục.

**Cơ chế khắc phục:**
- **Định tuyến theo quyền sở hữu:** Các dữ liệu chỉ chính chủ sửa được (như trang hồ sơ cá nhân) luôn đọc từ Leader, hoặc chỉ đọc từ Leader trong cửa sổ $1\text{ phút}$ sau lần ghi cuối của chính user đó.
- **Theo dõi chỉ số LSN/Timestamp phiên (`write_lsn`):** Khi client ghi thành công, server trả kèm vị trí nhật ký mới nhất (ví dụ PostgreSQL LSN `0/1A04F28`). Ở các lần đọc tiếp theo của client đó, tầng điều phối chỉ chọn Replica có `applied_lsn >= client.last_write_lsn` — nếu chưa Replica nào kịp bắt kịp, yêu cầu đợi vài mili-giây hoặc chuyển thẳng lên Leader.

#### 2. Monotonic Reads (Đọc Đơn điệu — Không Quay ngược Thời gian)
**Hiện tượng lỗi:** Người dùng mở trang xem bảng tin: lần tải thứ nhất (từ **Replica 1** rất tươi, lag $10\text{ ms}$) hiển thị đầy đủ 3 bình luận mới nhất; $2\text{ giây}$ sau người dùng bấm F5, lần tải thứ hai rơi vào **Replica 2** đang lag $45\text{ giây}$ — bình luận số 2 và số 3 biến mất ngược về quá khứ!

**Cơ chế khắc phục:**
- **Ghim phiên theo người dùng (Consistent Replica Pinning):** Băm `hash(user_id) % num_replicas` để mọi lần đọc của cùng một người dùng luôn rơi vào đúng **một Replica cố định** (miễn Replica đó còn sống). Vì mỗi Replica áp dụng WAL tuần tự, một Replica đơn lẻ không bao giờ tự đi lùi lại quá khứ!
- **Hoặc truyền `last_seen_lsn`:** Client/Session cookie mang theo LSN cao nhất mà mình từng nhìn thấy; bất kỳ Replica nào được hỏi phải có `applied_lsn >= last_seen_lsn`.

#### 3. Consistent Prefix Reads (Đọc Đúng Tiền tố Nhân quả)
**Hiện tượng lỗi:** Xảy ra khi cơ sở dữ liệu kết hợp **nhiều phân vùng (sharding)** mà độ trễ sao chép ở các phân vùng khác nhau không đồng đều:
1. Người A đặt câu hỏi ở Shard 1: *"Hôm nay giá vàng bao nhiêu?"* (Shard 1 lag $20\text{ giây}$).
2. Người B nhìn thấy câu hỏi trên Leader và trả lời ở Shard 2: *"85 triệu/lượng!"* (Shard 2 lag $10\text{ ms}$).
3. Người C (người quan sát thứ ba) đọc bản sao của Shard 1 và Shard 2 cùng lúc: anh ta thấy câu trả lời *"85 triệu/lượng!"* xuất hiện **trước khi** câu hỏi tồn tại! Trong hội thoại, hiệu ứng còn đi trước cả nguyên nhân.

```text
HIỆN TƯỢNG ĐẢO NGƯỢC NHÂN QUẢ TRÊN HAI SHARD SAO CHÉP LỆCH NHỊP
========================================================================
  Shard 1 (Câu hỏi) ----[lag = 20,000 ms]----> Replica Shard 1 (Chưa thấy!)
  Shard 2 (Trả lời) ----[lag =     10 ms]----> Replica Shard 2 (Đã thấy!)
  => Người quan sát C đọc thấy:
     1. B: "85 triệu/lượng!"
     2. A: "Hôm nay giá vàng bao nhiêu?"  (Vô lý về nhân quả!)
```

**Cơ chế khắc phục:** Nếu các bản ghi liên quan nhân quả không thể gom chung vào một phân vùng (để đi qua chung một chuỗi LSN duy nhất), hệ thống buộc phải ghi nhận rõ mối phụ thuộc nhân quả qua **Lamport Timestamp / Vector Clock / Causal Token** (Chương 1) và không cho phép Replica hiển thị sự kiện con trước khi sự kiện cha được áp dụng.

### Lớp 3 — Đánh giá 2026 & Hỗ trợ Gắn sẵn trong Database Hiện đại

:::modern2026 Causal Sessions & Read-Replica Routing Năm 2026 | status=valid
Đến năm 2026, các cơ sở dữ liệu lớn đã tích hợp sẵn giải pháp cho 3 dị thường độ trễ ngay ở tầng giao thức thay vì bắt lập trình viên tự chế hack thủ công bằng `sleep()`: **MongoDB** cung cấp *Causal Consistency Sessions* sử dụng Cluster Time (HLC) + Operation Time để tự động gắn hậu tố `afterClusterTime` vào các lần đọc từ Secondary; **PostgreSQL 14–17+** cung cấp `pg_current_wal_lsn()` và `pg_last_wal_replay_lsn()` giúp tầng proxy (`Pgpool-II`, `ProxySQL`, hoặc ứng dụng ORM) thực hiện **LSN-aware Read Routing** chính xác tới từng byte WAL.
:::

---

## 3. Multi-Leader Replication & Bẫy Mất dữ liệu Thầm lặng của LWW

### Lớp 1 — Bài toán & Trực giác thực tế

Single-Leader có một nhược điểm chí mạng cho ứng dụng toàn cầu: nếu Leader nằm ở Virginia (Mỹ), một người dùng tại Singapore muốn ghi dữ liệu phải chịu độ trễ khứ hồi $220\text{ ms}$ vượt Thái Bình Dương — và nếu cáp quang biển đứt làm rớt đường sang Virginia, toàn bộ châu Á không thể ghi gì cả.

**Multi-Leader (Active–Active)** đặt một Leader tại mỗi trung tâm dữ liệu (Mỹ, Châu Âu, Châu Á) hoặc ngay trên từng thiết bị di động ở chế độ *Offline-First* (như lịch Google Calendar, ứng dụng ghi chú Notion/Linear cục bộ). Mỗi Leader nhận ghi cục bộ cực nhanh rồi đồng bộ bất đồng bộ sang các Leader còn lại. Nhưng cái giá phải trả ngay lập tức là **Xung đột Ghi (Write Conflicts)**: hai người dùng ở hai châu lục có thể sửa cùng một bản ghi trước khi thay đổi kịp truyền tới bên kia!

### Lớp 2 — Giải phẫu Cơ chế: Giải quyết Xung đột & Bẫy Last-Write-Wins (LWW)

Làm thế nào hai Leader hội tụ về cùng một kết quả mà không cần hỏi ý kiến con người? Kỹ nghệ phân tán sử dụng bốn chiến lược chính:

1. **Tránh xung đột ngay từ kiến trúc (Conflict Avoidance):** Định tuyến mọi lệnh ghi của một `user_id` cố định về đúng **1 Home Datacenter** duy nhất (chỉ chuyển sang DC khác nếu DC gốc sập hẳn — khi đó thực chất hành xử như Single-Leader theo từng người dùng).
2. **Last-Write-Wins (LWW) — Cạm bẫy Mất dữ liệu Thầm lặng Nguy hiểm Nhất:** Gắn một timestamp cho mỗi lần ghi rồi chọn giá trị có timestamp lớn nhất, **vứt bỏ không thương tiếc** mọi giá trị nhỏ hơn.

```python
# lww_trap_sim.py — Mô phỏng Last-Write-Wins (LWW) làm mất dữ liệu hợp lệ khi đồng hồ lệch
# Giả sử Leader US đồng hồ chuẩn t=1000ms; Leader EU bị NTP chậm 25ms (đọc ra 985ms khi thực tế đã là 1010ms!)

write_1_us = {"key": "status", "val": "Draft",     "real_t": 1000, "clock_ts": 1000, "node": "US"}
write_2_eu = {"key": "status", "val": "Published", "real_t": 1010, "clock_ts": 985,  "node": "EU"}

# Ở thực tế nhân quả, write_2 (Published) xảy ra SAU hoàn toàn (t=1010 > 1000).
# Nhưng khi đồng bộ sang nhau bằng quy tắc LWW so sánh clock_ts:
winner = max([write_1_us, write_2_eu], key=lambda w: w["clock_ts"])
print("LWW chon gia tri:", winner["val"], "| Gia tri bi VUT BO AM THAM:",
      "Published" if winner["val"] == "Draft" else "Draft")
```

Chạy tình huống trên, ngay cả khi lệnh ghi `"Published"` xảy ra *sau* hoàn toàn trên thời gian thực (thậm chí ngay cả khi người dùng ở EU vừa đọc `"Draft"` rồi mới sửa thành `"Published"`!), độ trễ đồng hồ NTP $25\text{ ms}$ biến `"Published"` thành `clock_ts = 985 < 1000`, khiến cả cụm âm thầm quay ngược về `"Draft"` mà không hề báo lỗi! Tệ hơn nữa, ngay cả khi đồng hồ đồng bộ tuyệt đối và hai client ghi đồng thời ở đúng cùng mili-giây, LWW cũng chọn bừa một bản ghi và xóa sạch công sức của người kia. Đó là lý do DDIA cảnh báo: **chỉ dùng LWW khi dữ liệu có thể chấp nhận mất (như cache tạm), hoặc khi mọi khóa là UUID sinh mới bất biến không bao giờ ghi đè (append-only immutable keys).**

3. **Giữ lại Anh em Xung đột (Siblings) bằng Vector Clock / Version Vector:** Không tự động xóa; trả về cả hai phiên bản xung đột cho lần đọc tiếp theo để tầng ứng dụng tự hợp nhất có ngữ nghĩa (ví dụ hợp nhất giỏ hàng bằng phép hợp tập hợp `union` thay vì ghi đè — nhưng cẩn thận nếu xóa sản phẩm khỏi giỏ hàng thì `union` đơn thuần lại làm sản phẩm "hồi sinh từ cõi chết" trừ phi giữ **Tombstone**!).
4. **Cấu trúc Dữ liệu Hội tụ Tự động (CRDTs & Operational Transformation):** Thiết kế toán học cho phép các thao tác cộng/trừ/thêm/xóa tự giao hoán và kết hợp để luôn hội tụ chính xác mà không mất dữ liệu (giải phẫu chi tiết ở Chương 6).

### Lớp 3 — Đánh giá 2026 & Vị trí của Active–Active

Năm 2026, Active–Active Multi-Leader cho phép ghi tự do trên cùng một dòng dữ liệu vẫn là giải pháp **nguy cơ lỗi cao** đối với dữ liệu tài chính hoặc tồn kho. Đa số hệ thống toàn cầu hiện đại chọn một trong hai hướng rạch ròi: (1) dùng **Geo-partitioned Single-Leader / Multi-Raft** (mỗi người dùng ở khu vực nào có Leader Raft đặt ngay tại khu vực đó — ví dụ CockroachDB Geo-Partitioning), hoặc (2) dùng **CRDTs / Local-First** chuyên biệt cho cộng tác tài liệu, giỏ hàng và bộ đếm phân tán.

---

## 4. Leaderless Replication (Dynamo-Style) & Toán học Quorum (`W + R > N`)

### Lớp 1 — Bài toán & Trực giác thực tế

Khác hoàn toàn hai mô hình trên, kiến trúc **Leaderless** (khởi nguồn từ bài báo *Amazon Dynamo 2007*, phổ biến qua Cassandra, ScyllaDB, Riak, Voldemort) **xóa bỏ hoàn toàn vai trò Leader**. Mọi bản sao đều bình đẳng. Khi Client muốn ghi hoặc đọc một khóa nằm trên $N$ bản sao, chính Client (hoặc một nút điều phối bất kỳ — *Coordinator node*) gửi song song yêu cầu tới cả $N$ bản sao cùng lúc.

Nhờ không có Leader duy nhất, không bao giờ tồn tại quá trình failover dừng hệ thống khi một nút chết! Miễn là đủ $W$ nút trả lời thành công, lệnh ghi được coi là xong; miễn là đủ $R$ nút trả lời, lệnh đọc hoàn tất.

### Lớp 2 — Giải phẫu Cơ chế: Điều kiện Giao nhau `W + R > N` & Cạm bẫy Cạnh Biên

:::concept Điều kiện Quorum Nghiêm ngặt (W + R > N) & Giới hạn Linearizability
Cho một khóa được lưu trên $N$ bản sao (ví dụ $N = 3$ hoặc $N = 5$). Giả sử mỗi lệnh ghi chỉ được báo thành công khi nhận đủ ACK từ **$W$ nút**, và mỗi lệnh đọc hỏi tối thiểu **$R$ nút** rồi lấy giá trị có số phiên bản (*version / timestamp*) cao nhất trong $R$ câu trả lời đó.

Theo **Nguyên lý Chuồng bồ câu (Pigeonhole Principle)**, nếu:
$$W + R > N$$
thì tập $W$ nút vừa ghi xong và tập $R$ nút được đọc **bắt buộc giao nhau tại tối thiểu $W + R - N \ge 1$ nút chung**! Ví dụ với cấu hình kinh điển $N=3, W=2, R=2$ (hoặc $N=5, W=3, R=3$), ngay cả khi 1 (hoặc 2) nút trong cụm chết hẳn hoặc chưa kịp nhận ghi, tập đọc $R$ vẫn chắc chắn chạm được ít nhất 1 nút mang phiên bản mới nhất.

**CẢNH BÁO KỸ THUẬT:** Dù thỏa mãn $W + R > N$, hệ thống Dynamo thuần túy **VẪN KHÔNG ĐẠT ĐƯỢC LINEARIZABILITY** trong ba kịch bản cạnh biên sau:
1. **Lệnh ghi dở dang trả lỗi nhưng vẫn nằm lại trên một số nút (Sloppy/Partial Write):** Client A gửi ghi `x=1` tới 3 nút: `S0` ghi xong, `S1` và `S2` đứt mạng nên sau timeout Client A nhận `WriteFailed`. Tuy nhiên giá trị `x=1` không hề bị rollback khỏi `S0`! Lần đọc sau đọc trúng `{S0, S1}` thấy `x=1`, lần đọc tiếp theo lại đọc trúng `{S1, S2}` thấy `x=0`!
2. **Đọc đồng thời khi Ghi đang lan truyền (Read-After-Read Inversion without Read Repair):** Client A đang ghi `x=1` (đã tới `S0`, đang bay tới `S1`, chưa tới `S2`). Client B1 đọc `{S0, S1}` thấy `x=1` (vì `S0` có bản mới!). Một mili-giây sau, Client B2 đọc `{S1, S2}` (khi `S1` vẫn chưa nhận được `x=1`) và **nhận lại `x=0` cũ hơn** — vi phạm tính đơn điệu và Linearizability! Muốn đạt Linearizable ở đây, Client B1 **bắt buộc phải hoàn thành Read Repair đồng bộ** lên `S1` trước khi trả kết quả `x=1` về cho ứng dụng (như thuật toán *ABD — Attiya, Bar-Noy, Dolev*).
3. **Hai lệnh ghi đồng thời dựa vào LWW:** Nếu không có Vector Clock mà phân xử bằng timestamp vật lý LWW, hai lệnh ghi đồng thời vào hai tập $W$ khác nhau có thể bị đồng hồ lệch làm mất bản ghi.
:::

```text
KỊCH BẢN VI PHẠM LINEARIZABILITY DÙ THỎA MÃN W + R > N (N=3, W=2, R=2)
===========================================================================
Trạng thái ban đầu: S0[x=0], S1[x=0], S2[x=0]

t=1ms: Writer A gửi write(x=1) tới S0, S1, S2:
       -> S0 nhận trước -> S0[x=1]
       -> Gói tới S1, S2 bị trễ trên mạng (chưa tới!)

t=2ms: Reader B1 gọi read(x), hỏi được S0 và S1:
       -> S0 trả x=1, S1 trả x=0 -> B1 chọn max version => B1 trả về x=1!
       (Nhưng B1 KHÔNG sửa S1 đồng bộ trước khi trả lời!)

t=3ms: Reader B2 gọi read(x) (SAU khi B1 đã kết thúc!), hỏi S1 và S2:
       -> S1 chưa nhận được gói từ A -> trả x=0!
       -> S2 trả x=0!
       => B2 trả về x=0! (Dù B1 trước đó đã đọc được x=1!)
```

Dưới đây là bảng đối chiếu chọn tham số $(N, W, R)$ thực chiến trong Cassandra / DynamoDB / ScyllaDB:

| Cấu hình $(N, W, R)$ | Khả năng Chịu lỗi Ghi | Khả năng Chịu lỗi Đọc | Đảm bảo Giao nhau $W+R>N$ | Mục đích Sử dụng |
| :--- | :--- | :--- | :--- | :--- |
| $(3, 2, 2)$ (`QUORUM`) | 1 nút chết | 1 nút chết | Có ($2+2 > 3$) | Cân bằng đọc/ghi chuẩn OLTP bán mạnh. |
| $(3, 3, 1)$ (`ALL / ONE`) | **0 nút chết** | 2 nút chết | Có ($3+1 > 3$) | Đọc cực nhanh mọi lúc, nhưng 1 nút chết là tắc ghi. |
| $(3, 1, 3)$ (`ONE / ALL`) | 2 nút chết | **0 nút chết** | Có ($1+3 > 3$) | Nuốt ghi siêu tốc (logging), nhưng đọc bị treo nếu 1 nút sập. |
| $(5, 3, 3)$ (`QUORUM`) | 2 nút chết | 2 nút chết | Có ($3+3 > 5$) | Chịu lỗi kép (bảo trì 1 nút + sập đột ngột 1 nút vẫn sống!). |
| $(3, 1, 1)$ (`ONE / ONE`) | 2 nút chết | 2 nút chết | **Không** ($1+1 \le 3$) | Độ trễ tối thiểu; chấp nhận đọc dữ liệu cũ tạm thời (*PA/EL*). |

---

## 5. Sloppy Quorums, Hinted Handoff, Read Repair & Anti-Entropy Merkle Trees

### Lớp 1 — Bài toán & Trực giác thực tế

Giả sử cụm có $100$ nút, mỗi khóa đặt trên đúng $N = 3$ nút gốc (*home nodes* theo vòng băm nhất quán). Đột nhiên một đợt chia cắt mạng cắt rời Client khỏi $2$ trong $3$ nút gốc đó (chỉ còn chạm được đúng $1$ nút gốc), trong khi Client vẫn nhìn thấy $90$ nút khác trong cụm đang rảnh rỗi! Nếu áp dụng **Strict Quorum ($W=2$)**, Client buộc phải từ chối lệnh ghi vì chỉ với tới $1 < 2$ nút gốc.

Triết lý của Amazon Dynamo đặt câu hỏi táo bạo: *Khi khách hàng bấm "Thêm vào giỏ hàng", thà nhận đại bản ghi vào một nút rảnh bên cạnh rồi lát nữa mạng thông sẽ trả về đúng chỗ, còn hơn báo lỗi 503 làm mất đơn hàng!*

### Lớp 2 — Giải phẫu Cơ chế Phục hồi Đồng bộ Nền

#### 1. Sloppy Quorum & Hinted Handoff
- **Sloppy Quorum:** Khi không chạm đủ $W$ nút trong danh sách $N$ nút gốc (*preference list*), hệ thống vẫn ghi dữ liệu tạm vào các nút khỏe mạnh bên ngoài danh sách gốc để đạt đủ $W$ xác nhận (*write availability*). Mỗi bản ghi tạm này mang kèm một mảnh siêu dữ liệu (**Hint**) ghi rõ địa chỉ nút gốc thực sự sở hữu khóa đó.
- **Hinted Handoff:** Khi mạng khôi phục và nút gốc sống lại, nút giữ tạm tự động đẩy trả bản ghi đó về đúng nút gốc rồi xóa bản tạm trên đĩa của mình.
- **Hệ quả đánh đổi sống còn:** Trong khoảng thời gian dữ liệu nằm ở nút tạm ngoài danh sách gốc, **mọi lệnh đọc hỏi vào $R$ nút gốc sẽ KHÔNG nhìn thấy dữ liệu vừa ghi dù $W+R>N$!** Sloppy Quorum thực chất đánh đổi tính giao nhau của Quorum để đổi lấy tính sẵn sàng ghi (*Write Availability*) tuyệt đối.

#### 2. Read Repair (Sửa khi Đọc)
Khi Coordinator gửi truy vấn đọc song song tới $R$ (hoặc toàn bộ $N$) bản sao và phát hiện bản sao `S0` trả về `version=7` trong khi `S2` trả về `version=5` cũ hơn, Coordinator chủ động gửi một lệnh ghi nền chứa `version=7` tới riêng `S2` để vá lỗ hổng ngay lập tức. Cơ chế này siêu nhẹ và không tốn băng thông quét nền, nhưng **nhược điểm là các khóa hiếm khi được đọc ("cold keys") sẽ không bao giờ được sửa** — nếu hai bản sao còn lại hỏng đĩa, bản ghi cũ ở `S2` sẽ trở thành bản duy nhất còn sót lại!

#### 3. Anti-Entropy & Cây Băm Merkle (Merkle Trees)
Để sửa cả dữ liệu nguội ít đọc, các hệ thống Leaderless chạy tiến trình nền (**Anti-Entropy**) liên tục so sánh và vá lệch giữa các bản sao. Nếu có $10{,}000{,}000$ khóa, hai nút không thể gửi toàn bộ $10\text{ triệu}$ khóa qua mạng chỉ để dò xem khóa nào bị thiếu. Giải pháp chuẩn mực là **Merkle Tree (Cây Băm Nhị phân)**:

```text
CẤU TRÚC MERKLE TREE SO SÁNH ĐỒNG BỘ HAI BẢN SAO A VÀ B
===========================================================================
                        [ Root Hash: H(L || R) ]
                        /                      \
            [ Hash(0..499K) ]              [ Hash(500K..999K) ]
            (A == B -> BỎ QUA!)            (A != B -> ĐI XUỐNG!)
                                            /                  \
                                 [ H(500K..749K) ]      [ H(750K..999K) ]
                                 (A == B -> BỎ QUA!)    (A != B -> ĐI XUỐNG!)
                                                               ...
                                                     => Chỉ tìm đúng 1-2 dải lá
                                                        chứa khóa lệch (O(log K))!
```

Hai nút trước hết trao đổi đúng **1 mã băm gốc (Root Hash — 32 byte)**:
- Nếu `root_A == root_B`: Toàn bộ hàng triệu khóa trên hai nút giống hệt nhau 100%, kết thúc ngay sau đúng 32 byte!
- Nếu `root_A != root_B`: Hai nút trao đổi tiếp cặp con trái/phải. Nhánh nào trùng băm thì cắt bỏ toàn bộ cây con bên dưới; nhánh nào khác băm mới đi sâu xuống cho tới nút lá để truyền đúng tập khóa sai lệch.

```python
# merkle_sync.py — Mô phỏng Anti-Entropy bằng Merkle Tree tìm chính xác bucket bị lệch
import hashlib

def sha(data: str) -> str:
    return hashlib.sha256(data.encode()).hexdigest()[:12]

class MerkleNode:
    def __init__(self, lo, hi, digest, left=None, right=None):
        self.lo, self.hi = lo, hi
        self.digest = digest
        self.left, self.right = left, right

def build_merkle(buckets, lo, hi):
    if lo == hi:
        # Lá chứa băm nối toàn bộ (key, value) đã sắp xếp trong bucket lo
        items = "|".join(f"{k}:{v}" for k, v in sorted(buckets[lo].items()))
        return MerkleNode(lo, hi, sha(items))
    mid = (lo + hi) // 2
    left = build_merkle(buckets, lo, mid)
    right = build_merkle(buckets, mid + 1, hi)
    return MerkleNode(lo, hi, sha(left.digest + right.digest), left, right)

def diff_merkle(n1, n2, stats):
    stats["hashes_compared"] += 1
    if n1.digest == n2.digest:
        return []
    if n1.left is None:
        return [n1.lo]
    return diff_merkle(n1.left, n2.left, stats) + diff_merkle(n1.right, n2.right, stats)

# 16 buckets (đại diện 16 dải khóa); chỉ duy nhất bucket #11 trên Replica B bị thiếu mất 1 key!
rep_a = [{f"k{i}": f"v{i}"} for i in range(16)]
rep_b = [{f"k{i}": f"v{i}"} for i in range(16)]
rep_b[11]["k11"] = "STALE_VALUE"

tree_a = build_merkle(rep_a, 0, 15)
tree_b = build_merkle(rep_b, 0, 15)
stats = {"hashes_compared": 0}
dirty_buckets = diff_merkle(tree_a, tree_b, stats)
print(f"Dirty buckets detected: {dirty_buckets} | Total hashes compared: {stats['hashes_compared']}/31")
```

### Lớp 3 — Đánh giá 2026 & Sự Dịch chuyển Sang Paxos/Raft Cho Metadata

:::modern2026 Từ Gossip + Dynamo Thuần Túy đến Raft-Augmented Leaderless (Cassandra 5.0 / ScyllaDB 2026) | status=evolved
Trải nghiệm vận hành thực tế suốt hơn một thập kỷ cho thấy hai điểm yếu cố hữu của kiến trúc Dynamo thuần: (1) Merkle Tree rất đắt đỏ để xây lại mỗi khi ranh giới phân mảnh (*vnode range*) thay đổi; và (2) dùng Gossip + LWW cho các thao tác hiếm nhưng tối quan trọng như tạo bảng (*schema DDL*) hay giao dịch có điều kiện (`INSERT IF NOT EXISTS` — LWT) thường gây ra xung đột schema chia tách cụm. Vì vậy, đến năm 2026, **ScyllaDB (Consistent Topology via Raft)** và **Cassandra Accord / Paxos v2 (CEP-15)** giữ nguyên đường dữ liệu tốc độ cao Leaderless `W+R>N` cho workload thường, nhưng chuyển toàn bộ quản trị cấu trúc bảng, danh sách nút (*topology*), và các giao dịch điều kiện sang giao thức đồng thuận **Raft / Multi-Paxos** an toàn tuyệt đối!
:::

Chúng ta đã nắm trọn cách nhân bản cùng một tập dữ liệu lên nhiều máy chủ. Nhưng khi tổng dung lượng dữ liệu vượt quá sức chứa đĩa hoặc RAM của một máy đơn — từ hàng chục Terabyte đến hàng Petabyte — ta không thể chỉ nhân bản mãi mà buộc phải **chẻ nhỏ dữ liệu ra nhiều máy**. Đó chính là chủ đề trung tâm của **Chương 3: Phân mảnh Dữ liệu & Consistent Hashing**.
