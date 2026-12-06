# Chương 7: Đồng thuận Phân tán (Paxos/Raft), Cron Phân tán & Toàn vẹn Dữ liệu

> *"Không ai thực sự muốn sao lưu (backups); điều mọi người thực sự cần là khả năng khôi phục (restores)."* — Chương 26, *Site Reliability Engineering*

Các dịch vụ phi trạng thái (stateless) có thể dễ dàng mở rộng ngang và phục hồi trong vài giây nhờ cân bằng tải ở Chương 6. Nhưng ở tầng lõi của mọi nền tảng đám mây luôn tồn tại **trạng thái trọng yếu (critical state)**: ai đang là nút trưởng (leader), khóa phân tán thuộc về ai, lịch tác vụ định kỳ đã chạy hay chưa, và dữ liệu người dùng có còn nguyên vẹn tuyệt đối sau hàng tỷ giao dịch hay không. Chỉ một lỗi nhất quán nhỏ ở tầng này cũng có thể gây **tách não (split-brain)** hoặc **mất dữ liệu vĩnh viễn** — thứ tổn hại không một bản vá nóng nào cứu vãn nổi.

Chương 7 giải phẫu ba trụ cột trạng thái khó nhất trong *Google SRE* (Chương 23, 24 và 26): **Đồng thuận Phân tán (Paxos/Chubby/Raft/etcd)**, **Thiết kế Cron Phân tán chống chạy đúp/bỏ sót**, và **Phòng thủ Đa tầng cho Toàn vẹn Dữ liệu**.

---

## 7.1. Giới hạn FLP/CAP & Vì sao Phối hợp Thủ công (Heartbeat/STONITH) Luôn Thất bại

Trong một mạng phân tán thực tế, phân mảnh mạng (network partition) không chỉ là đứt cáp hoàn toàn; những dạng nguy hiểm nhất là **mạng chậm cục bộ**, **rơi gói tin bán phần** hoặc **tắc nghẽn một chiều (asymmetric partition)**. Mọi thiết kế trạng thái phân tán đều bị trói buộc bởi hai định lý nền tảng:

1. **Định lý Bất khả thi FLP (Fischer–Lynch–Paterson, 1985)**: Trong mô hình mạng bất đồng bộ (độ trễ truyền tin không có cận trên xác định), **không tồn tại thuật toán đồng thuận tất định nào** vừa đảm bảo *Tính an toàn (Safety — mọi nút đồng ý cùng một giá trị)* vừa đảm bảo *Tính sống (Liveness — thuật toán luôn kết thúc trong thời gian hữu hạn)* ngay cả khi chỉ có **1 nút duy nhất** bị treo/sập. Các giao thức thực chiến (Paxos, Raft, Zab) vượt qua rào cản FLP bằng cách **bảo vệ tuyệt đối Safety 100%** trong mọi điều kiện mạng, còn **Liveness đạt được theo xác suất** nhờ cơ chế timeout và trì hoãn ngẫu nhiên (randomized backoff) tránh tranh chấp vô tận.
2. **Định lý CAP (Brewer / Gilbert & Lynch)**: Khi phân mảnh mạng (**P**) xảy ra — điều tất yếu ở quy mô trung tâm dữ liệu — hệ thống chỉ được chọn một trong hai: giữ **Tính nhất quán mạnh (CP)** bằng cách từ chối ghi ở phía thiểu số, hoặc giữ **Tính sẵn sàng cục bộ (AP / BASE — Eventual Consistency)** và chấp nhận nguy cơ xung đột dữ liệu. Như Jeff Shute (Google Spanner/F1) đúc kết trong Chương 23: *nếu cơ sở dữ liệu chỉ cung cấp BASE/Eventual Consistency, lập trình viên ứng dụng sẽ đốt phần lớn thời gian xây dựng các cơ chế bù trừ phức tạp và đầy lỗi; đối với trạng thái trọng yếu, tính đúng đắn phải được giải quyết triệt để ở tầng đồng thuận và cơ sở dữ liệu*.

### Ba sai lầm kinh điển khi "tự chế" cơ chế bầu chọn không dùng Đồng thuận

Chương 23 chỉ ra ba kịch bản thực tế từng gây ra các vụ mất dữ liệu và downtime nghiêm trọng khi kỹ sư né tránh thuật toán đồng thuận chuẩn:
- **Split-Brain do Heartbeat + STONITH**: Hai máy chủ tệp (Leader–Follower) giám sát nhau bằng heartbeat; khi mất liên lạc, bên kia gửi lệnh **STONITH** (*Shoot The Other Node In The Head*) để tắt đối phương rồi chiếm quyền ghi. Khi mạng rớt gói hoặc chậm, cả hai cùng quá hạn heartbeat: hoặc gói STONITH bị rơi khiến **cả hai cùng làm Leader ghi đè làm hỏng toàn bộ hệ thống tệp**, hoặc cả hai cùng nhận STONITH khiến **cả hai tự bắn chết nhau**!
- **Failover phụ thuộc Con người**: Khi Primary mất liên lạc với Secondary, hệ thống tự ngắt để tránh split-brain và gọi kỹ sư trực quyết định thăng cấp. Cách này vừa đánh sập độ sẵn sàng vừa đẩy gánh nặng vào đúng lúc hạ tầng đang gặp sự cố diện rộng — khi mà con người cũng không có đủ thông tin mạng hơn thuật toán!
- **Bầu chọn dựa trên Gossip Protocol**: Các nút khám phá nhau qua giao thức tin đồn (gossip) rồi tự bầu leader. Khi mạng bị chia đôi thành hai nửa, **mỗi nửa tự bầu ra một leader riêng** và đồng thời chấp nhận ghi/xóa, dẫn tới phân kỳ trạng thái không thể hợp nhất.

---

## 7.2. Cơ chế Quorum, Multi-Paxos/Raft, Leases & Fencing Tokens

Mọi bài toán *bầu chọn Leader*, *quản lý thành viên cụm (group membership)*, *khóa phân tán có thời hạn (distributed leases)*, *hàng đợi đáng tin cậy* và *phát sóng nguyên tử (atomic broadcast)* đều tương đương toán học với **Bài toán Đồng thuận Phân tán**. Cách triển khai chuẩn mực trong sản xuất là xây dựng **Máy trạng thái Nhân bản (Replicated State Machine — RSM)** nằm ngay trên lớp đồng thuận (như **Chubby**, **ZooKeeper**, **etcd**, **Consul**): lớp đồng thuận chốt thứ tự toàn cục của chuỗi lệnh, còn RSM thực thi tuần tự các lệnh đó trên mọi nút.

```text
   Client                     Stable Leader (Multi-Paxos / Raft)              Followers / Acceptors
     |                                        |                                  (N = 5, Q = 3)
     |--- 1. Propose(cmd, term=7) ----------->|                                        |
     |                                        |--- 2. AppendEntries / Accept (log) --->| (song song)
     |                                        | [fsync WAL cục bộ]                     | [fsync WAL]
     |                                        |<-- 3. Accepted / Ack (đủ Quorum >= 3)--|
     |                                        |   (Commit Entry & Apply vào RSM)       |
     |<-- 4. Response (Committed) ------------|                                        |
```

*Hình 7.1: Luồng ghi 1 RTT trong trạng thái ổn định của Multi-Paxos / Raft và nguyên lý giao cắt Quorum.*

### Toán học Quorum và Quy tắc Chọn Số lượng Bản sao ($3$ vs. $5$)

Trong môi trường lỗi sập–phục hồi (crash-recover, phi Byzantine), để chịu đựng đồng thời $f$ nút hỏng mà vẫn giữ được tiến độ và tính an toàn, số bản sao tối thiểu là:

$$N = 2f + 1, \qquad Q = \left\lfloor \frac{N}{2} \right\rfloor + 1 = f + 1$$

Vì bất kỳ hai tập đa số (Quorum) kích thước $Q$ nào cũng phải có tổng phần tử $2Q = 2f + 2 > N$, theo nguyên lý Dirichlet chúng **bắt buộc giao nhau tại ít nhất $1$ nút**. Nút giao này là nhân chứng bảo đảm không thể tồn tại hai giá trị khác nhau được cam kết cho cùng một vị trí nhật ký, và mọi Leader mới đều nắm được toàn bộ lịch sử đã cam kết. (Với lỗi Byzantine — nút độc hại gửi tin giả — yêu cầu $N = 3f + 1$).

- **Vì sao Production SRE khuyến nghị 5 nút thay vì 3 nút?** Cụm 3 nút chịu được $f = 1$ lỗi. Nhưng phần lớn thời gian gián đoạn thực tế đến từ **bảo trì có kế hoạch** (nâng cấp nhân, thay phần cứng). Nếu 1 trong 3 nút đang bảo trì, cụm mất hoàn toàn khả năng chịu lỗi ($0$ dự phòng) — chỉ cần thêm 1 nút bất ngờ sập là toàn bộ cụm đồng thuận tê liệt! Cụm **5 nút** ($f = 2$) cho phép duy trì hoạt động liên tục ngay cả khi mất đồng thời 1 nút bảo trì và 1 nút sự cố đột xuất. Nếu mất quá nửa số nút (mất Quorum), hệ thống rơi vào trạng thái không thể tự phục hồi an toàn mà không chấp nhận nguy cơ mất dữ liệu đã cam kết trên các nút bị mất.

### Multi-Paxos, Raft, Tối ưu Hiệu năng & Quorum Leases

- **Multi-Paxos & Raft**: Thay vì chạy đủ 2 pha (*Prepare/Promise* rồi *Accept/Accepted*) cho mỗi lệnh, hệ thống bầu một **Stable Leader** cho một nhiệm kỳ (*term/view*). Trong nhiệm kỳ đó, mọi phép ghi chỉ cần **Pha 2 (1 RTT mạng + 1 lần ghi đồng bộ đĩa `fsync`)**. Để tránh hiện tượng *Dueling Proposers* (hai nút liên tục tranh quyền đề xuất tạo livelock), Raft dùng **randomized election timeout** (thời gian chờ bầu chọn ngẫu nhiên, ví dụ 150–300ms) cực kỳ hiệu quả.
- **Tối ưu Tầng Đĩa & Mạng**: Nếu mỗi phép `fsync` tốn $10\text{ ms}$ và hệ thống xử lý từng lệnh lẻ một, thông lượng bị kẹt ở mức $\frac{1000}{10} = 100\text{ ops/s}$! Ba kỹ thuật bắt buộc trong thực tế để đẩy lên hàng chục nghìn ops/s là: **(1) Batching** (gom nhiều lệnh client vào một mục nhật ký đồng thuận), **(2) Pipelining** (cho phép nhiều lô lệnh đồng thời đang bay giống cửa sổ trượt TCP), và **(3) Gộp Nhật ký** (gộp log của Paxos/Raft và transaction log của RSM vào chung một tệp tuần tự để tránh đầu đọc đĩa di chuyển qua lại, đồng thời chạy `fsync` của Leader song song với Followers).
- **Mở rộng Luồng Đọc bằng Leader Leases & Quorum Leases**: Để đọc nhất quán tuyến tính (*linearizable read*) mà không phải chạy một vòng đồng thuận đầy đủ qua Quorum, hệ thống có thể cấp **Leader Lease** (Leader phục vụ đọc cục bộ trong khoảng thời gian hợp đồng thuê còn hiệu lực với đồng hồ bị chặn sai lệch) hoặc **Quorum Leases** (cấp quyền thuê đọc cục bộ cho một tập con các bản sao gần người dùng về địa lý; đổi lại mọi lệnh ghi phải được toàn bộ tập giữ lease xác nhận).

### Split-Brain từ "Zombie Leader" và Phòng thủ bằng Fencing Tokens

Ngay cả khi bạn dùng hệ thống đồng thuận chuẩn như Chubby, ZooKeeper hay etcd để cấp **khóa phân tán có thời hạn (distributed lease)**, một lỗi cực kỳ tinh vi vẫn có thể phá hủy dữ liệu: **Zombie Leader** (nút giữ khóa cũ bị dừng đột ngột do **GC Pause** của JVM/Go, tráo trang bộ nhớ hoặc tắc mạng kéo dài vượt quá thời hạn lease).

```text
[Client 1] --(1. Lấy Lease, Token=33)--> [Chubby / etcd]
     |                                          |
     | (2. GC Pause 15s -> Lease HẾT HẠN!)      |
     |                                          |<--(3. Lấy Lease mới, Token=34)-- [Client 2]
     |                                          |                                       |
     |                                          |         [Storage Service] <---(4. Write(Token=34))--
     |                                          |         (Lưu max_token = 34)
     |---(5. Tỉnh dậy, gửi Write(Token=33))---->|------>  [Storage Service]
                                                          Kiểm tra: 33 < 34 => TỪ CHỐI (409 Conflict)!
```

*Hình 7.2: Cơ chế Fencing Token tăng đơn điệu chặn đứng thao tác ghi muộn từ Zombie Leader.*

:::concept Nguyên lý Fencing Token: Không bao giờ tin Khóa Phân tán nếu Tầng Lưu trữ không kiểm tra Token
Một khóa phân tán (như `etcd` Lease hay Redis Redlock) chỉ mang ý nghĩa **tư vấn (advisory)** nếu máy chủ lưu trữ đích không tham gia xác thực quyền sở hữu. Trong kịch bản Hình 7.2, Client 1 hoàn toàn không biết mình vừa bị dừng 15 giây bởi Stop-the-World GC; khi tỉnh lại nó vẫn tin mình là chủ khóa hợp lệ và gửi gói ghi đè lên dữ liệu mà Client 2 vừa cập nhật!

**Giải pháp chuẩn mực (Fencing Token)**: Mỗi lần hệ thống đồng thuận (Chubby/etcd/ZooKeeper) cấp một lease mới, nó gắn kèm một **số nguyên tăng nghiêm ngặt đơn điệu** (trong `etcd` chính là `mod_revision` hoặc `create_revision` do Raft sinh ra). Client bắt buộc phải gửi kèm `fencing_token` này trong mọi lệnh ghi xuống tầng lưu trữ; tầng lưu trữ chỉ chấp nhận lệnh ghi nếu `incoming_token >= current_max_token` (và cập nhật `current_max_token`), lập tức từ chối mọi gói tin đi lạc từ Zombie Leader quá khứ!
:::

---

## 7.3. Thiết kế Hệ thống Cron Phân tán (Distributed Periodic Scheduling)

Trên một máy chủ đơn lẻ, `crond` chỉ cần đọc tệp `crontab` và khởi chạy tiến trình theo kiểu *bắn-và-quên (fire-and-forget)*. Nhưng khi nâng lên quy mô trung tâm dữ liệu với hàng chục nghìn máy chủ, bài toán Cron phân tán (Chương 24) đối mặt với bốn thách thức hoàn toàn mới: **(1) Mất máy chủ đột ngột và độ trễ lập lịch lại vượt quá chu kỳ 1 phút**, **(2) Sự không lũy đẳng (non-idempotency) của tác vụ**, **(3) Lỗi cục bộ giữa chừng khi gọi nhiều RPC khởi chạy**, và **(4) Hiệu ứng đàn trâu (Thundering Herd) lúc 00:00**.

### Lũy đẳng (Idempotency) và Nguyên tắc "Fail Closed"

Một số tác vụ Cron (như dọn rác — garbage collection) có tính lũy đẳng: chạy 2 lần liên tiếp không gây hại. Ngược lại, nhiều tác vụ nghiệp vụ (chạy bảng lương, gửi bản tin email cho hàng triệu khách hàng, trừ tiền định kỳ) **tuyệt đối không được phép chạy đúp**. Khi đứng trước sự đánh đổi bất khả kháng giữa *bỏ sót một lần chạy (skipped launch)* và *chạy đúp (double launch)*, kiến trúc Google Cron chọn nguyên tắc **"Fail Closed" — thà bỏ sót một lần chạy còn hơn liều lĩnh chạy đúp**, bởi chủ sở hữu tác vụ có thể dễ dàng giám sát và kích hoạt bù một lần bị lỡ, còn việc thu hồi một đợt gửi nhầm email hay thanh toán đúp gần như bất khả thi.

### Kiến trúc Google Distributed Cron trên nền Paxos

Thay vì lưu trạng thái nhỏ lẻ lên hệ thống tệp phân tán (như GFS/HDFS — vốn tối ưu cho tệp lớn và chịu độ trễ cao với các phép ghi nhỏ, đồng thời tạo phụ thuộc chéo vào hạ tầng nặng), Google triển khai dịch vụ Cron như một cụm nhỏ gồm **3 bản sao (hot spares)** đặt rải rác qua các miền lỗi nguồn điện (PDU) khác nhau trong cùng trung tâm dữ liệu, tự đồng bộ trạng thái bằng **Paxos**:

1. **Một Leader duy nhất**: Bản sao đóng vai Paxos Leader đồng thời là Cron Leader duy nhất được phép gửi RPC khởi chạy tác vụ tới bộ lập lịch trung tâm dữ liệu (Borg). Ngay khi mất vai trò Leader (do chia cắt mạng hoặc quá hạn lease), nó phải **ngừng tức thì mọi tương tác với bộ lập lịch** để bảo đảm loại trừ tương hỗ.
2. **Hai Điểm Đồng bộ Hóa Bắt buộc (Two Synchronization Points)**: Mỗi lần khởi chạy tác vụ đều được định danh duy nhất bằng cặp `(job_name, scheduled_launch_time)` và kẹp giữa hai thao tác đồng thuận **đồng bộ (synchronous)** qua Paxos Quorum:
   - *Điểm 1 — Trước khi chạy*: Leader ghi nhận vào Paxos rằng *"Sắp khởi chạy job $J$ cho mốc thời gian $T$, tính sẵn lịch chạy kế tiếp $T_{\text{next}}$"* và **chỉ gọi RPC khởi chạy sau khi Quorum xác nhận**. Các Follower cập nhật ngay $T_{\text{next}}$ và đưa $(J, T)$ vào danh sách *open launches* (đang mở).
   - *Điểm 2 — Sau khi gọi RPC*: Dù bộ lập lịch trả về thành công hay thất bại bên ngoài, Leader ghi nhận đồng bộ vào Paxos rằng *"Đã hoàn tất nỗ lực khởi chạy $(J, T)$"*, đóng bản ghi khỏi *open launches*.
3. **Giải quyết Lỗi Bán phần (Partial Failure Recovery)**: Điều gì xảy ra nếu Leader chết đúng vào khoảng giữa Điểm 1 và Điểm 2? Một Follower được bầu làm Leader mới (hội tụ trong vài giây, nhanh hơn nhiều mốc chu kỳ 1 phút) sẽ thấy $(J, T)$ còn nằm trong *open launches*. Để biết chắc Leader cũ đã gửi RPC thành công hay chưa, hệ thống bắt buộc phải thỏa mãn ít nhất một trong hai điều kiện: **(a) Thao tác tạo job có tính lũy đẳng**, hoặc **(b) Có thể tra cứu tường minh trạng thái từ bộ lập lịch**. Giải pháp thanh lịch của Google là **tạo sẵn tên job tiền định có nhúng mốc thời gian `scheduled_launch_time`** (ví dụ `billing-sync-20261207-0200`) và đồng bộ tên này qua Paxos trước khi gọi RPC. Leader mới chỉ cần tra cứu tên tiền định đó trên Borg/Kubernetes: nếu chưa tồn tại thì khởi chạy, nếu đã tồn tại (kể cả đã chạy xong!) thì chỉ cần đánh dấu hoàn tất — triệt tiêu hoàn toàn chạy đúp!
4. **Nén Nhật ký (Snapshots) & Trải đều Thundering Herd**: Để nhật ký Paxos không phình vô hạn, các bản sao định kỳ tạo **Snapshot trạng thái** lưu trên đĩa cục bộ và sao lưu lên hệ thống tệp phân tán (còn log Paxos chỉ lưu đĩa cục bộ ở 3 nút để giữ tốc độ ghi cao; nếu xui rủi mất đồng thời cả 3 máy, cụm khôi phục từ Snapshot và chỉ mất một lát log rất ngắn). Cuối cùng, để chặn hàng nghìn đội ngũ cùng đặt lịch `0 0 * * *` (00:00 mỗi đêm) đánh sập cụm tính toán, Google mở rộng cú pháp `crontab` với **ký tự dấu hỏi `?`**: ví dụ `? ? * * *` cho phép hệ thống tự băm định danh cấu hình job vào các khoảng `0..59` (phút) và `0..23` (giờ), rải đều đỉnh tải ra suốt 24 giờ.

```yaml
# distributed-cron-idempotent-pattern.yaml
# Mẫu Kubernetes CronJob áp dụng triết lý Google SRE Ch.24 (Fail-Closed + Idempotency Key)
apiVersion: batch/v1
kind: CronJob
metadata:
  name: daily-invoice-reconcile
  namespace: billing-prod
spec:
  schedule: "17 3 * * *"                 # Băm lệch phút/giờ (tránh 0 0 * * * Thundering Herd)
  timeZone: "UTC"
  concurrencyPolicy: Forbid              # Fail-Closed: không chạy đúp nếu lượt trước chưa xong
  startingDeadlineSeconds: 300           # Quá hạn 5 phút thì bỏ qua thay vì dồn ứ chạy bù
  successfulJobsHistoryLimit: 3
  failedJobsHistoryLimit: 5
  jobTemplate:
    spec:
      backoffLimit: 2
      template:
        spec:
          restartPolicy: Never
          containers:
            - name: reconciler
              image: registry.internal/billing/reconciler:v2.14.0
              env:
                # Truyền định danh (job_name + scheduled_timestamp) làm Idempotency Key xuống DB
                - name: IDEMPOTENCY_KEY
                  valueFrom:
                    fieldRef:
                      fieldPath: metadata.labels['batch.kubernetes.io/job-name']
```

---

## 7.4. Phòng thủ Đa tầng cho Toàn vẹn Dữ liệu (Data Integrity)

Chương 26 (*Data Integrity: What You Read Is What You Wrote*) đặt ra một góc nhìn khiến mọi kiến trúc sư phải giật mình: **dữ liệu bị mất, dữ liệu bị hỏng hay dữ liệu không thể truy cập kéo dài (ví dụ 4 ngày như sự cố Gmail 2011) đều giống hệt nhau trong mắt người dùng**. Hơn thế nữa, yêu cầu của Toàn vẹn Dữ liệu khắt khe hơn Độ sẵn sàng dịch vụ rất nhiều bậc:
- Một dịch vụ đạt **99.99% uptime** chỉ gián đoạn ~52 phút/năm — đạt chuẩn xuất sắc.
- Nhưng một tệp cơ sở dữ liệu 2 GB chỉ giữ được **99.99% byte đúng** nghĩa là chứa tới **$200\text{ KB}$ byte rác** — đủ để phá hủy hoàn toàn cấu trúc B-Tree và làm tệp không thể nạp lên được!

Do đó, *"Toàn vẹn dữ liệu là phương tiện; Tính sẵn sàng của dữ liệu (Data Availability) mới là đích đến"* — và bí quyết đạt tới gần 100% toàn vẹn dưới góc nhìn người dùng là **Phát hiện Chủ động (Proactive Detection) + Khôi phục Thần tốc (Rapid Repair)**.

### Ma trận 24 Chế độ Hỏng hóc & Tại sao Replication ≠ Backup

Google SRE phân loại mọi nguy cơ mất dữ liệu theo tổ hợp 3 trục gồm **$6 \times 2 \times 2 = 24$ chế độ hỏng hóc**:
- **6 Nguyên nhân gốc**: Lỗi người dùng (user error), Lỗi vận hành (operator error), **Lỗi phần mềm ứng dụng (application bugs — nguyên nhân phổ biến nhất qua khảo sát 19 vụ khôi phục lớn tại Google!)**, Lỗi hạ tầng, Hỏng phần cứng, và Thảm họa toàn trung tâm dữ liệu.
- **2 Phạm vi (Scope)**: Diện rộng (toàn hệ thống) hoặc Hẹp/Có mục tiêu (một nhóm nhỏ tài khoản).
- **2 Tốc độ (Rate)**: Bùng phát tức thì (*big bang*: xóa 1 triệu dòng trong 1 phút) hoặc Âm thầm gặm nhấm (*creeping*: xóa/làm hỏng 10 dòng mỗi phút kéo dài nhiều tuần tới nhiều tháng trước khi bị phát hiện!).

**Ngộ nhận chết người phổ biến nhất**: *"Chúng tôi không cần Backup vì đã có Replication đa vùng!"* Thực tế, **Replication tuyệt đối không phải là Backup**. Nhân bản đồng bộ/bất đồng bộ bảo vệ bạn khỏi hỏng ổ cứng hay cháy trung tâm dữ liệu, nhưng nó sẽ **nhân bản trung thành và tức thì** một lỗi xóa nhầm do bug ứng dụng hay câu lệnh `DELETE` thiếu `WHERE` sang toàn bộ các bản sao trong tích tắc! Tương tự, **Archive** (lưu trữ dài hạn phục vụ kiểm toán/pháp lý, mất cả tuần mới lấy ra được) cũng **không phải là Backup** (bản sao có thể nạp thẳng lại vào ứng dụng sản xuất trong giới hạn RPO/RTO của SLO).

### Kiến trúc Phòng thủ Chiều sâu 3 Lớp (Defense in Depth)

```text
[ Thao tác Xóa / Lỗi Ứng dụng / Lỗi Hạ tầng / Thảm họa Site ]
                              |
      +-----------------------v-----------------------+
      | LỚP 1: SOFT DELETION & LAZY DELETION          |  <-- Chặn 80%+ sự cố do User / Bug ứng dụng / Hijack
      | (Thùng rác 30d -> Soft delete 15-60d -> Purge)|      Khôi phục trong vài giây/phút, ít toil hỗ trợ
      +-----------------------+-----------------------+
                              | (Nếu dữ liệu bị ghi đè/xóa xuyên qua Lớp 1)
      +-----------------------v-----------------------+
      | LỚP 2: TIERED BACKUPS & PITR (TIME-TRAVEL)    |  <-- Tầng 1: Local CoW Snapshot (giờ-vài ngày, phục hồi phút)
      | + MEDIA ISOLATION (Disk -> DFS -> Tape/WORM)  |      Tầng 2: Site DFS Backup (1-2 tuần, phục hồi giờ)
      +-----------------------+-----------------------+      Tầng 3: Offsite/Tape (30-90 ngày, chống lỗi site/0-day)
                              | (Chống Creeping Corruption kéo dài hàng tháng)
      +-----------------------v-----------------------+
      | LỚP 3: EARLY DETECTION (OUT-OF-BAND VALIDATOR)|  <-- Pipeline độc lập kiểm chứng bất biến hàng ngày
      | + CONTINUOUS END-TO-END RESTORE TESTING       |      + Cảnh báo tốc độ xóa toàn cục (>10x p95)
      +-----------------------------------------------+      + Tự động diễn tập khôi phục liên tục có Heartbeat
```

*Hình 7.3: Mô hình Phòng thủ Đa tầng (Defense in Depth) cho Toàn vẹn Dữ liệu theo Chương 26 Google SRE.*

1. **Lớp 1 — Xóa mềm (Soft Deletion) & Xóa lười (Lazy Deletion)**: Dữ liệu bị xóa được đánh dấu ẩn ngay lập tức khỏi giao diện người dùng (đáp ứng bảo mật) nhưng vẫn giữ lại trong **15–60 ngày** (đa số sự cố chiếm đoạt tài khoản hoặc lỗi xóa nhầm được phát hiện trong vòng 60 ngày) để công cụ quản trị khôi phục tức thì. Ở tầng nền tảng đám mây cung cấp API cho lập trình viên, bổ sung thêm **Lazy Deletion** ở tầng lưu trữ để chặn các đường ống batch (như MapReduce) vô tình vượt rào xóa sạch dữ liệu. Phải áp dụng xóa mềm cho cả **lịch sử phiên bản (revision history)**.
2. **Lớp 2 — Sao lưu Phân tầng, Cô lập Phương tiện (Media Isolation) & Bài toán Quy mô Exabyte**:
   - **Tầng 1 (Snapshots cục bộ)**: Tần suất dày, giữ vài ngày, khôi phục tính bằng phút — đối phó nhanh lỗi ứng dụng.
   - **Tầng 2 (Backup trên DFS)**: Giữ 1–2 tuần, khôi phục tính bằng giờ — bảo vệ trước lỗi công nghệ lưu trữ chính.
   - **Tầng 3 (Nearline / Offline Tape / Media Isolation)**: Giữ 30–90 ngày (cân bằng giữa phát hiện lỗi âm thầm và độ tương thích schema). **Đa dạng phương tiện** là sống còn: một lỗ hổng zero-day ở driver đĩa hay hệ thống tệp có thể làm hỏng cả database lẫn tệp export trên cùng hệ thống tệp đó, nhưng không thể chạm tới băng từ ngoại tuyến (**GTape** đã cứu sống toàn bộ tài khoản người dùng trong sự cố Gmail tháng 2/2011!).
   - **Từ 1 Terabyte đến 1 Exabyte**: Với $700\text{ PB}$ dữ liệu, ngay cả ở tốc độ đọc $300\text{ MB/s}$, một tiến trình đơn lẻ quét xác thực toàn bộ mất tới **~74 năm**! Giải pháp là thiết lập các **điểm tin cậy bất biến theo thời gian (Trust Points)**, kết hợp **sao lưu gia tăng (incremental)** có độ dài chuỗi hợp lý và **phân mảnh song song (sharded parallel copy/verify)**.
3. **Lớp 3 — Phát hiện Sớm (Out-of-Band Validators) & Kiểm thử Khôi phục Liên tục**:
   - *"Dữ liệu hỏng không đứng yên — nó lan truyền."* Trong sự cố **Google Music (tháng 3/2012)**, một race condition trong pipeline xóa dữ liệu theo chính sách quyền riêng tư đã âm thầm xóa nhầm **600.000 bản nhạc của 21.000 người dùng suốt hơn một tháng** trước khi được phát hiện; đội SRE phải huy động xe tải thu hồi **5.337 băng từ (1.5 PB)** qua 5.475 lệnh khôi phục tự động (gặp cả 17 băng hỏng phải dùng mã xóa dự phòng Reed-Solomon và 1.862 băng bị đối tác sót) mất 5 ngày khôi phục thực tế.
   - Bài học xương máu: phải chạy **Out-of-Band Data Validators** kiểm tra chéo các bất biến cốt lõi (như metadata khớp blob) hàng ngày, thiết lập cảnh báo **tốc độ xóa tổng hợp toàn cục** (ví dụ báo động khi vượt $10\times$ phân vị thứ 95), và quan trọng nhất: **tự động hóa kiểm thử khôi phục đầu-cuối liên tục (Continuous End-to-End Restore Testing)** kèm cảnh báo heartbeat nếu quá hạn không chạy thành công. Như ẩn dụ bóng đèn cháy của Chương 26: *nếu bạn không bật công tắc kiểm tra định kỳ, bạn sẽ chỉ phát hiện bóng đèn đã hỏng khi căn phòng tối đen và bạn vừa vấp ngã*.

:::concept Bài học từ Gmail (2011) và Google Music (2012): Tại sao Khôi phục Chỉ Thành công khi Được Diễn tập?
Cả hai cuộc giải cứu dữ liệu lịch sử trong Chương 26 đều cho thấy cùng một chân lý kỹ thuật:
- Trong sự cố **Gmail 2011**, dù toàn bộ các lớp dự phòng trực tuyến đều bị ảnh hưởng cùng lúc, nhóm SRE vẫn đưa ra dự báo thời gian chính xác và khôi phục thành công $>99\%$ tài khoản từ **GTape** trước hạn — hoàn toàn nhờ các cuộc **diễn tập khô (dry runs)** đã làm trước đó.
- Trong sự cố **Google Music 2012**, kỳ diễn tập **DiRT** diễn ra chỉ vài tuần trước sự cố đã giúp đội ngũ nhận ra rằng *nhân viên kỹ thuật nạp 5.000 băng từ bằng tay nhanh gấp hàng trăm lần cánh tay robot mặc định của hãng*, đồng thời đã kiểm thử sẵn công cụ ánh xạ tệp sang mã băng từ. Không có tự động hóa và diễn tập trước, 5.475 lệnh khôi phục thủ công sẽ kéo dài thảm họa thêm nhiều tuần lễ.
:::

---

## 7.5. Đối chiếu Thực tế Hệ sinh thái Đồng thuận, Lập lịch & Toàn vẹn Dữ liệu Năm 2026

:::modern2026 Từ Chubby/Paxos nội bộ & GTape (2016) đến Raft/etcd, Multi-Raft SQL, Temporal & Immutable Backups (2026) | status=evolved
Các định lý nền tảng (FLP, CAP, giao cắt Quorum, Fencing Tokens, Fail-Closed Cron và Phòng thủ 3 lớp cho Toàn vẹn Dữ liệu) trong Chương 23, 24 và 26 là **chân lý bất biến** năm 2026, đồng thời đã tiến hóa sâu sắc về kiến trúc triển khai:

1. **Raft & Multi-Raft thống trị Hạ tầng Cloud-Native**:
   - Trong khi Paxos vẫn là nền tảng học thuật, **Raft** (dễ hiểu và dễ kiểm chứng hơn) đã trở thành tiêu chuẩn công nghiệp cho lớp điều phối: **`etcd`** là bộ não lưu trạng thái của mọi cụm **Kubernetes** toàn cầu (sử dụng chính `revision` làm Fencing Token, Lease với TTL, và khuyến nghị cứng 3 hoặc 5 nút có đĩa NVMe độ trễ fsync $<10\text{ ms}$).
   - Ở tầng cơ sở dữ liệu phân tán quy mô lớn năm 2026 (**CockroachDB, TiDB, YugabyteDB, Google Cloud Spanner**), mô hình **Multi-Raft / Multi-Paxos** chia dữ liệu thành hàng trăm nghìn phạm vi (ranges/tablets), mỗi phạm vi là một nhóm đồng thuận độc lập — xóa bỏ hoàn toàn nút thắt cổ chai của một Leader duy nhất. Kết hợp với **TrueTime** (đồng hồ nguyên tử + GPS của Spanner) hoặc **Hybrid Logical Clocks (HLC)**, hệ thống cung cấp giao dịch ACID toàn cầu với tính nhất quán ngoài (external consistency) và đọc cục bộ độ trễ thấp (Follower Reads).
2. **Tiến hóa Distributed Cron thành Durable Execution Engines**:
   - Bên cạnh **Kubernetes `CronJob`** (hỗ trợ `concurrencyPolicy: Forbid`, `timeZone`, `startingDeadlineSeconds`), các quy trình định kỳ nghiệp vụ phức tạp năm 2026 đang chuyển dịch mạnh sang các **Durable Execution Engines** như **Temporal**, **Restate** hay **Cloud Workflows**. Các hệ thống này tích hợp sẵn lịch chạy định kỳ (*Schedules*) với trạng thái sự kiện bền vững, cơ chế chống chạy đúp theo Workflow ID, jitter phân tán mặc định và tự động nối tiếp từ điểm dừng chính xác sau sự cố mà không cần lập trình viên tự xây máy trạng thái hai pha thủ công.
3. **Phòng thủ Toàn vẹn Dữ liệu 2026 trước kỷ nguyên Ransomware & Lakehouse**:
   - Khái niệm *Media Isolation* (băng từ GTape) năm 2016 nay có bản nâng cấp đám mây cực kỳ mạnh mẽ là **Immutable Object Storage / WORM (Write-Once-Read-Many)** (như **AWS S3 Object Lock Compliance Mode**, **GCP Bucket Lock**, **Azure Immutable Blob** và **Logical Air-Gapped Vaults**): ngay cả khi kẻ tấn công chiếm được tài khoản `root`/admin đám mây (ransomware), chúng cũng **không thể xóa hay mã hóa bản sao lưu** trước khi hết thời hạn khóa phần cứng/chính sách.
   - Ở tầng dữ liệu phân tích và cơ sở dữ liệu, **Time-Travel / PITR** đã trở thành tính năng tích hợp mặc định trong **Apache Iceberg, Delta Lake, PostgreSQL WAL archiving (pgBackRest / Barman)** và các hệ thống tệp **Copy-on-Write (OpenZFS)** kèm checksum đầu-cuối chống *silent bit-rot*. Kết hợp **Continuous Restore Drills** chạy tự động hàng tuần qua GitOps/CI vào môi trường sandbox cô lập, nguyên tắc *"Trust, but verify"* của Google SRE đã bước sang giai đoạn tự kiểm chứng hoàn toàn.
:::
