# Chương 4: Đồng thuận Phân tán — Giải phẫu Raft, Paxos & Chống Split-Brain

Từ khóa phân tán (`etcd`, `ZooKeeper`, `Consul`), hàng đợi sự kiện (`Kafka KRaft`), cho tới từng dải dữ liệu 64 MB bên trong `CockroachDB`, `TiKV` và `Google Spanner`, mọi hạ tầng tin cậy đều xoay quanh một bài toán nền tảng duy nhất: **Làm sao để $N$ máy chủ độc lập thỏa thuận chọn cùng một chuỗi lệnh giống hệt nhau theo đúng một thứ tự, bất chấp máy chết, khởi động lại, chia cắt mạng hay hoán đổi gói tin?**

Đó là bài toán **Đồng thuận Phân tán (Distributed Consensus)** và mô hình **Máy Trạng thái Sao chép (Replicated State Machine — RSM)**. Trong chương này, ta sẽ bóc tách tận từng trường biến và từng gói tin RPC của thuật toán **Raft**, phân tích cái bẫy nổi tiếng nhất trong lịch sử thiết kế đồng thuận (**Figure 8 Commit Bug**), cách **Fencing Token** tiêu diệt *Zombie Leader* sau khoảng dừng GC, và đối chiếu trực giác với **Paxos / Multi-Paxos**.

---

## 1. Tại sao Đa số 2 Nút Thất bại & Mô hình Replicated State Machine

### Lớp 1 — Bài toán & Trực giác thực tế

Tại sao hầu hết mọi hệ thống đồng thuận trong công nghiệp lại chạy tối thiểu **3 nút** (hoặc **5 nút**) mà không phải 2 nút? Hãy thử chạy một cụm gồm đúng 2 nút $A$ và $B$, rồi cắt đứt sợi cáp mạng nối giữa chúng:
- Nếu $A$ vẫn tự cho phép mình lên làm Leader và nhận ghi, trong khi $B$ bên kia bức tường mạng cũng tự cho phép mình làm Leader và nhận ghi $\implies$ **Split-Brain (Chia tách Não)** lập tức xảy ra, hai nhánh ghi đè trái ngược nhau!
- Nếu $A$ đòi hỏi phải có sự đồng ý của cả $B$ (tức đa số $Q = \lfloor 2/2 \rfloor + 1 = 2$ nút) mới được ghi $\implies$ chỉ cần $B$ tắt nguồn bảo trì hoặc đứt cáp, **cụm 2 nút chết cứng 100%**, khả năng chịu lỗi thực tế bằng **0** ($f = 2 - 2 = 0$), còn tệ hơn cả dùng 1 máy đơn!

Bước nhảy từ $N=2$ sang $N=3$ tạo ra điều kỳ diệu của **Giao nhau Đa số (Quorum Intersection)**: bất kỳ hai tập đa số nào (kích thước tối thiểu $Q = \lfloor N/2 \rfloor + 1$) trong cụm $N$ nút cũng **bắt buộc phải có ít nhất 1 nút chung**! Nút chung đó chính là chiếc cầu nối truyền lại quyết định của thế hệ trước sang thế hệ sau.

### Lớp 2 — Giải phẫu Kiến trúc Replicated State Machine (RSM)

```text
KIẾN TRÚC REPLICATED STATE MACHINE (RSM) TRONG RAFT / PAXOS
===========================================================================
  Client ──(cmd)──► [ Consensus Module (Raft) ] ──(AppendEntries)──► Followers
                            │
                            ▼ (Khi đa số ghi xong xuống đĩa -> Commit!)
                     [ Replicated Log ]
                     Idx:  1      2      3      4
                     Cmd: x=3    y=1    x=9    del y
                            │
                            ▼ (Áp dụng tuần tự theo thứ tự commitIndex)
                     [ State Machine (KV Store / SQL / Lock Table) ]
```

Nếu mọi máy chủ đều bắt đầu từ cùng trạng thái khởi tạo rỗng, chạy cùng một đoạn mã tất định (*deterministic state machine*), và nhận **đúng cùng một chuỗi nhật ký lệnh theo đúng một thứ tự**, thì trạng thái cuối cùng trên toàn bộ các máy chắc chắn giống hệt nhau! Giao thức đồng thuận phải bảo đảm hai bất biến sống còn (nhắc lại giới hạn FLP ở Chương 1):
1. **Safety (Tính An toàn — Không bao giờ thỏa hiệp):** Không bao giờ trả về kết quả sai; hai nút không bao giờ áp dụng hai lệnh khác nhau tại cùng một vị trí chỉ mục `log[i]`; trong mỗi nhiệm kỳ (`Term`), tối đa **1 Leader** được bầu.
2. **Liveness (Tính Sống — Đạt được khi mạng ổn định):** Miễn có đa số ($\ge \lfloor N/2 \rfloor + 1$) nút còn sống và liên lạc được với nhau sau giai đoạn ổn định (Partial Synchrony), cụm cuối cùng sẽ bầu ra được Leader và tiếp nhận lệnh mới.

### Lớp 3 — Đánh giá 2026 & Kích thước Cụm Tối ưu

Năm 2026, nguyên tắc chọn $N$ nút lẻ cho cụm đồng thuận giữ nguyên giá trị tuyệt đối:
- **$N = 3$ ($Q = 2, f = 1$):** Cấu hình tiêu chuẩn cho đại đa số ứng dụng (`etcd` Kubernetes control plane, dải dữ liệu Multi-Raft của CockroachDB/TiKV). Chịu được 1 nút sập hoặc 1 Availability Zone bảo trì.
- **$N = 5$ ($Q = 3, f = 2$):** Dùng cho hạ tầng siêu quan trọng: chịu được trường hợp 1 nút đang tắt bảo trì nâng cấp và **đồng thời** 1 nút khác gặp sự cố bất ngờ.
- **$N \ge 7$:** Hiếm khi dùng cho một nhóm Raft đơn lẻ vì mỗi lệnh ghi phải chờ Leader gửi mạng tới $Q-1$ nút (tăng áp lực CPU mạng cho Leader và tăng độ trễ đuôi $p99$); thay vào đó người ta kết hợp **Read-only Learners / Non-voting Replicas** để tăng băng thông đọc mà không làm phình kích thước Quorum ghi!

---

## 2. Phân rã Raft — Bầu cử Thủ lĩnh (Leader Election)

### Lớp 1 — Bài toán & Trực giác thực tế

Diego Ongaro & John Ousterhout thiết kế **Raft (2014)** với mục tiêu rõ ràng: thay vì một khối thuật toán khó hiểu như Paxos, hãy **chẻ nhỏ bài toán đồng thuận thành 3 mảnh độc lập**: (1) *Leader Election*, (2) *Log Replication*, và (3) *Safety & Reconfiguration*.

Trong Raft, mọi nút tại một thời điểm chỉ đóng đúng một trong ba vai trò:
- **Follower:** Thụ động hoàn toàn, chỉ trả lời các RPC từ Leader và Candidate.
- **Candidate:** Trạng thái chuyển tiếp khi một Follower không nghe thấy nhịp tim (*Heartbeat*) từ Leader trong khoảng thời gian chờ và đứng ra tranh cử.
- **Leader:** Toàn quyền nhận mọi yêu cầu ghi từ Client, đóng gói thành mục nhật ký và sao chép xuống các Follower.

Thời gian trong Raft được chia thành các nhiệm kỳ đánh số tăng dần gọi là **Term** (`term = 1, 2, 3, ...`). Mỗi Term bắt đầu bằng một cuộc bầu cử; Term đóng vai trò như một **Đồng hồ Logic Lamport** giúp cả cụm nhận diện ngay lập tức thông tin cũ lỗi thời (bất kỳ nút nào thấy `term > currentTerm` đều phải cập nhật ngay và thoái lui về Follower!).

### Lớp 2 — Giải phẫu Biến Trạng thái, Election Timeout & Quy tắc Bỏ phiếu

Mỗi nút Raft giữ hai nhóm trạng thái hoàn toàn tách biệt:

| Loại Trạng thái | Tên Biến | Nơi Lưu trữ & Tác dụng Sống còn |
| :--- | :--- | :--- |
| **Bền vững (Persistent — BẮT BUỘC `fsync` trước khi trả lời RPC!)** | `currentTerm`, `votedFor`, `log[]` | Phải ghi xuống đĩa ổn định **trước khi gửi phản hồi** `RequestVote` hay `AppendEntries`! Nếu quên `fsync` `votedFor`, một nút có thể bỏ phiếu cho Ứng viên A, khởi động lại vì mất điện, quên mình đã bầu rồi bỏ phiếu tiếp cho Ứng viên B trong **cùng một Term** $\implies$ đẻ ra 2 Leader cùng Term! |
| **Khả biến trên Mọi nút (Volatile)** | `commitIndex`, `lastApplied` | Chỉ mục cao nhất đã biết là được đa số commit, và chỉ mục cao nhất đã thực thi lên State Machine cục bộ. Khi khởi động lại khôi phục từ `0` và đọc lại qua Heartbeat của Leader. |
| **Khả biến chỉ trên Leader** | `nextIndex[]`, `matchIndex[]` | Theo dõi đối với từng Follower: chỉ mục tiếp theo Leader định gửi sang (`nextIndex`, khởi đầu bằng `lastLogIndex + 1`) và chỉ mục cao nhất đã xác nhận sao chép thành công trên Follower đó (`matchIndex`, khởi đầu bằng `0`). |

#### Cơ chế Phá vỡ Bế tắc Split Vote: Randomized Election Timeout
Nếu 3 nút cùng mất liên lạc với Leader tại $t=0$ và cả 3 đều đợi đúng $200\text{ ms}$ rồi cùng tự ứng cử và tự bỏ phiếu cho chính mình ở `term = 2`, không ai đạt đa số 2/3 phiếu (*Split Vote*), cả 3 lại đợi $200\text{ ms}$ và đụng độ vô tận! Raft giải quyết cực kỳ thanh lịch: mỗi Follower chọn ngẫu nhiên một **Election Timeout** trong dải $[150\text{ ms}, 300\text{ ms}]$ (đối với mạng LAN; rộng hơn như $1\text{--}2\text{ giây}$ cho liên vùng WAN). Nút nào hết giờ sớm nhất (ví dụ $162\text{ ms}$) sẽ tăng `currentTerm += 1`, tự bỏ phiếu cho mình, phát `RequestVote` và gom đủ phiếu đa số **trước khi** hai nút kia kịp thức dậy (ở mốc $245\text{ ms}$ và $281\text{ ms}$).

:::concept Luật An toàn Bầu cử: Log Completeness Rule trong RequestVote
Một sai lầm chết người nếu bạn nghĩ: *"Ai nhanh tay gửi `RequestVote` trước là thắng cử!"* Giả sử Follower `S3` bị rớt mạng lúc Leader cũ ghi 5 lệnh đã commit vào `S1, S2`. Khi Leader cũ chết, nếu `S3` (chỉ có log trống rỗng!) hết giờ sớm hơn và trúng cử làm Leader mới, `S3` sẽ ghi đè nhật ký trống của mình lên `S1, S2` — **xóa sạch dữ liệu đã từng báo thành công cho khách hàng!**

Để ngăn chặn tuyệt đối, Raft buộc ứng viên gửi kèm `(lastLogIndex, lastLogTerm)` trong RPC `RequestVote(term, candidateId, lastLogIndex, lastLogTerm)`. Một cử tri chỉ đồng ý cấp phiếu (`voteGranted = true`) khi thỏa mãn đồng thời:
1. `candidate.term >= voter.currentTerm` và `(voter.votedFor == null || voter.votedFor == candidateId)`.
2. **Nhật ký của ứng viên phải "mới ít nhất ngang bằng" nhật ký của cử tri (Log Completeness):**
$$\text{lastLogTerm}_{\text{cand}} > \text{lastLogTerm}_{\text{voter}} \quad \lor \quad \big(\text{lastLogTerm}_{\text{cand}} == \text{lastLogTerm}_{\text{voter}} \land \text{lastLogIndex}_{\text{cand}} \ge \text{lastLogIndex}_{\text{voter}}\big)$$

Vì bất kỳ ứng viên nào trúng cử đều phải gom đủ đa số phiếu, và mọi mục đã commit cũng đã nằm trên đa số nút, hai tập đa số chắc chắn giao nhau tại ít nhất 1 cử tri giữ mọi mục đã commit — nên ứng viên nào có log thiếu bất kỳ mục đã commit nào **không bao giờ** qua nổi cửa kiểm tra của cử tri đó! Đây gọi là **Leader Completeness Property**.
:::

---

## 3. Sao chép Nhật ký (Log Replication) & Bẫy Lỗi Hình 8 (Figure 8)

### Lớp 1 — Bài toán & Trực giác thực tế

Sau khi thắng cử, Leader mới tiếp nhận lệnh ghi từ Client, nối vào cuối `log[]` của mình kèm `currentTerm`, và liên tục phát RPC `AppendEntries` tới tất cả Follower (khi không có lệnh mới, Leader vẫn phát `AppendEntries` rỗng theo chu kỳ **Heartbeat**, ví dụ mỗi $50\text{ ms}$, để giữ Follower không mở bầu cử mới).

### Lớp 2 — Giải phẫu `AppendEntries` & Bẫy Commit Nhật ký Cũ (Figure 8 Bug)

Mỗi gói tin `AppendEntries(term, leaderId, prevLogIndex, prevLogTerm, entries[], leaderCommit)` mang theo một **Kiểm tra Nhất quán (Consistency Check)** cực kỳ chặt chẽ:
- Leader gửi vị trí và term của mục đứng **ngay trước** các mục mới định chèn: `(prevLogIndex, prevLogTerm)`.
- Follower kiểm tra xem tại chỉ mục `prevLogIndex` của mình có tồn tại mục mang đúng `prevLogTerm` hay không:
  - Nếu **KHÔNG khớp** (do Follower bị thiếu log hoặc mang log rác từ một Leader thất bại trước đó): Follower từ chối (`success = false`). Leader lập tức giảm `nextIndex[follower]` lùi về quá khứ (hoặc lùi nhanh theo *ConflictTerm* tối ưu) cho đến khi tìm được điểm chung khớp hoàn toàn giữa hai nhật ký, rồi ghi đè toàn bộ phần đuôi sai lệch của Follower bằng log chuẩn của Leader!
  - Nếu **KHỚP**: Follower nối `entries[]` vào sau `prevLogIndex`, cập nhật `commitIndex = min(leaderCommit, lastNewIndex)`, và trả về `success = true`.

Nhờ phép quy nạp trên `prevLogIndex/prevLogTerm`, Raft bảo đảm **Log Matching Property**: *Nếu hai nhật ký trên hai nút khác nhau có một mục tại cùng `index` mang cùng `term`, thì toàn bộ phần tiền tố nhật ký từ chỉ mục `1` cho đến `index` trên hai nút đó giống hệt nhau 100%!*

#### Giải phẫu Lỗi Kinh điển Figure 8 (Tại sao Cấm Commit Trực tiếp Log của Term Cũ!)

```text
DIỄN BIẾN LỖI FIGURE 8 TRONG BÀI BÁO RAFT (ONGARO & OUSTERHOUT)
===========================================================================
Cụm 5 nút (S1..S5), Quorum đa số = 3 nút. Khối ghi (Index | Term):

  (a) Term 2: S1 là Leader, ghi mục [idx=2, term=2] mới chỉ sang S2 -> S1 SẬP!
      S1: [1:t1] [2:t2]
      S2: [1:t1] [2:t2]
      S3: [1:t1]
      S4: [1:t1]
      S5: [1:t1]

  (b) Term 3: S5 trúng cử (nhận phiếu từ S3, S4, S5 -> log đều kết thúc ở t1).
      S5 nhận lệnh Client ghi [idx=2, term=3] vào cục bộ S5 -> S5 SẬP trước khi kịp chép!
      S5: [1:t1] [2:t3]

  (c) Term 4: S1 tỉnh dậy và trúng cử lại (qua S1, S2, S3, S4). S1 tiếp tục chép
      mục CŨ [idx=2, term=2] sang S3! Lúc này [2:t2] ĐÃ NẰM TRÊN ĐA SỐ (S1, S2, S3 = 3/5 nút)!
      S1: [1:t1] [2:t2]
      S2: [1:t1] [2:t2]
      S3: [1:t1] [2:t2]   <-- ĐÃ ĐỦ 3/5 BẢN SAO! NHƯNG NẾU S1 COMMIT NGAY Ở ĐÂY THÌ...
      S4: [1:t1]
      S5: [1:t1] [2:t3]

  (d) NẾU S1 CHẾT NGAY LÚC NÀY: S5 tỉnh dậy trong Term 5 xin phiếu của S2, S3, S4!
      Lý do S2, S3 PHẢI bỏ phiếu cho S5: LastLog của S5 là term=3 > term=2 của S2, S3!!
      S5 thắng cử, dùng AppendEntries GHI ĐÈ [2:t3] lên S1, S2, S3 -> XÓA SẠCH [2:t2] ĐÃ COMMIT!!
```

Đây là một trong những phát hiện sâu sắc nhất của Raft: tại bước `(c)`, dù `[idx=2, term=2]` đã nằm trên tới 3 trên 5 nút, **S1 TUYỆT ĐỐI KHÔNG ĐƯỢC PHÉP tự đánh dấu `[2:t2]` là committed**! Bởi vì `S5` đang giữ `[2:t3]` có `term=3 > 2`, vẫn đủ chuẩn *Log Completeness* để thắng phiếu của `S2, S3, S4` trong Term 5 và xóa sổ `[2:t2]`!

**Quy tắc Vàng Khắc phục Figure 8:**
> **Leader chỉ được phép nâng `commitIndex` lên bằng cách đếm đa số cho các mục thuộc `currentTerm` của CHÍNH MÌNH!**

Hãy xem điều kỳ diệu ở bước `(e)`: nếu `S1` ở Term 4 chép một mục mới thuộc Term 4 (`[idx=3, term=4]` — hoặc một *no-op entry* ngay khi vừa nhậm chức!) sang đa số `{S1, S2, S3}` rồi mới commit `[idx=3, term=4]`:
1. Khi `[3:t4]` đã nằm trên `{S1, S2, S3}`, thì theo *Log Matching Property*, toàn bộ tiền tố trước nó (bao gồm `[2:t2]`) cũng đã nằm chắc chắn trên `{S1, S2, S3}`!
2. Lúc này nếu `S5` (`[1:t1, 2:t3]`) đòi tranh cử trong Term 5, `S1, S2, S3` đều có `lastLogTerm = 4 > 3`, **từ chối bỏ phiếu sạch sẽ cho `S5`**! `S5` không bao giờ gom đủ đa số 3 phiếu nữa — do đó `[2:t2]` được commit gián tiếp một cách **bất khả xâm phạm**!

```python
# raft_safety_sim.py — Kiểm chứng Log Completeness & Quy tắc Commit của Raft
def is_log_at_least_as_up_to_date(cand_last_term, cand_last_idx, voter_last_term, voter_last_idx):
    if cand_last_term != voter_last_term:
        return cand_last_term > voter_last_term
    return cand_last_idx >= voter_last_idx

def can_advance_commit(current_term, log, match_index, quorum):
    # log[i] = (term, cmd); index 1-based; match_index = list các chỉ mục cao nhất trên từng nút
    new_commit = 0
    for idx in range(len(log) - 1, 0, -1):
        entry_term = log[idx][0]
        # QUY TẮC FIGURE 8: CHỈ commit trực tiếp entry thuộc current_term!
        if entry_term != current_term:
            continue
        replicated_count = sum(1 for m in match_index if m >= idx)
        if replicated_count >= quorum:
            new_commit = idx
            break
    return new_commit

# Mô phỏng đúng tình huống Figure 8 bước (c):
# Term hiện tại của S1 là 4; log của S1 có idx=2 thuộc term=2 (đã trên 3/5 nút), chưa có entry term=4!
log_s1 = [None, (1, "init"), (2, "x=99")]
match_s1 = [2, 2, 2, 1, 1]  # S1, S2, S3 ở idx=2; S4, S5 ở idx=1
print("Fig 8(c) commitIndex (MUST BE 0):", can_advance_commit(4, log_s1, match_s1, quorum=3))
print("Can S5(lastTerm=3,idx=2) beat S3(lastTerm=2,idx=2)?",
      is_log_at_least_as_up_to_date(3, 2, 2, 2))  # True -> NGUY HIỂM NẾU COMMIT Ở ĐÂY!

# Mô phỏng bước (e): S1 ghi thêm entry (4, "noop") và chép sang S2, S3:
log_s1_e = [None, (1, "init"), (2, "x=99"), (4, "noop")]
match_s1_e = [3, 3, 3, 1, 1]
print("Fig 8(e) commitIndex (SAFE -> 3):", can_advance_commit(4, log_s1_e, match_s1_e, quorum=3))
print("Can S5(lastTerm=3,idx=2) beat S3(lastTerm=4,idx=3)?",
      is_log_at_least_as_up_to_date(3, 2, 4, 3))  # False -> AN TOÀN TUYỆT ĐỐI!
```

---

## 4. Split-Brain, Zombie Leader (GC Pause), Fencing Tokens & Linearizable Reads

### Lớp 1 — Bài toán & Trực giác thực tế

Giả sử bạn không tự cài Raft lưu dữ liệu, mà dùng một cụm `etcd` hoặc `ZooKeeper` làm **Dịch vụ Khóa Phân tán (Distributed Lock Service)** để chọn ra đúng 1 Worker ghi vào một Storage Server / S3 / Object Store dùng chung bên ngoài. Chuyện gì xảy ra nếu Worker 1 lấy được khóa thuê (*lease*) 10 giây, nhưng giữa đường **JVM Stop-the-World GC đóng băng Worker 1 suốt 15 giây**?

```text
THẢM HỌA ZOMBIE LEADER & CƠ CHẾ BẢO VỆ BẰNG FENCING TOKEN
===========================================================================
Thời gian   Worker 1 (Bị GC Pause)        Lock Service (etcd)     Storage Server
---------   ----------------------        -------------------     --------------
t = 0s      Xin lock -> Nhận Lease 10s
            (kèm Token = 33)
t = 2s      Chuẩn bị ghi, ĐỘT NGỘT BỊ
            GC STOP-THE-WORLD ĐÓNG BĂNG!
t = 10s     (Vẫn đang ngủ đông!)          Lease của W1 hết hạn!
t = 11s                                   Cấp lock cho Worker 2
                                          (kèm Token = 34!)
t = 12s                                   Worker 2 ghi [val="B", Token=34] ──► Lưu OK (maxToken=34)
t = 17s     TỈNH DẬY! Tưởng mình vẫn
            giữ lock, gửi ghi [val="A", Token=33] ──────────────────────────► TỪ CHỐI! (33 < 34!)
```

Nếu không có cột `Token` và việc kiểm tra ở tầng Storage Server cuối cùng, Worker 1 tỉnh dậy ở `t=17s` sẽ gửi gói ghi `val="A"` đến **ghi đè nát** dữ liệu của Worker 2 dù Worker 1 đã thực sự mất khóa từ 7 giây trước! Ngay cả khi Worker 1 có tự kiểm tra `if (now < lease_expiry)` ngay trước câu lệnh gửi mạng, gói tin vẫn có thể bị kẹt trên switch mạng thêm 10 giây trước khi chạm tới Storage Server!

### Lớp 2 — Giải phẫu Cơ chế: Fencing Tokens & Đọc Tuyến tính (`ReadIndex` vs `LeaseRead`)

#### 1. Fencing Tokens (Thẻ Rào chắn Đơn điệu Tăng)
Nguyên tắc bất biến của Martin Kleppmann (DDIA): **Việc kiểm tra tính hợp lệ của quyền giữ khóa KHÔNG BAO GIỜ được đặt niềm tin hoàn toàn vào bên giữ khóa — chính tài nguyên đích (Storage Server) phải đóng vai trò người gác cổng!**
- Dịch vụ đồng thuận (`ZooKeeper zxid`, `etcd revision`, `Raft term`) cấp kèm một số nguyên tăng đơn điệu tuyệt đối (**Fencing Token**) mỗi khi cấp khóa hoặc bầu Leader mới (`33 -> 34 -> 35`).
- Mọi thao tác ghi vào Storage Server (hoặc kiểm tra điều kiện `UPDATE ... WHERE fencing_token <= :token` / Conditional Put / File Version) đều phải mang theo `token`.
- Storage Server lưu lại `max_seen_token`; bất kỳ yêu cầu nào mang `token < max_seen_token` đều bị từ chối thẳng tay dù đến từ một *Zombie Leader* vừa tỉnh giấc từ GC pause hay từ một gói tin lạc đường lâu năm.

#### 2. Phục vụ Đọc Tuyến tính (Linearizable Reads): `ReadIndex` vs `LeaseRead`
Một cái bẫy khác ngay bên trong chính bản thân cụm Raft: khi Client gửi lệnh **Đọc (`GET key`)**, Leader cũ $L_1$ có được phép đọc thẳng từ State Machine trong RAM của mình và trả lời ngay lập tức không?
**CÂU TRẢ LỜI LÀ KHÔNG!** Nếu $L_1$ vừa bị cô lập khỏi đa số nút ($S_2, S_3, S_4$ đã bầu ra Leader mới $L_2$ ở Term mới và ghi giá trị mới xong xuôi), nhưng $L_1$ chưa nhận ra mình bị truất ngôi, việc $L_1$ trả lời trực tiếp từ RAM sẽ trả về **dữ liệu cũ (Stale Read)**, vi phạm hoàn toàn tính *Linearizability*!

Để phục vụ Đọc Tuyến tính nhanh hơn hẳn việc đẩy một lệnh đọc vô nghĩa qua cả quy trình ghi đĩa WAL, các hệ thống Raft 2026 (`etcd`, `TiKV`, `CockroachDB`) dùng hai kỹ thuật sau:
1. **`ReadIndex` (An toàn Tuyệt đối, Không phụ thuộc Đồng hồ):**
   - Bước 1: Leader ghi nhớ chỉ mục `readIndex = commitIndex` tại thời điểm nhận truy vấn đọc (bảo đảm trong Term hiện tại Leader đã commit ít nhất 1 mục no-op đầu nhiệm kỳ).
   - Bước 2: Leader phát một vòng **Heartbeat xác nhận quyền lãnh đạo** tới đa số nút. Nếu đa số nút trả lời ACK khẳng định `term` vẫn chưa tăng, nghĩa là **tại thời điểm phát Heartbeat, không tồn tại bất kỳ Leader nào khác trên toàn cụm** — do đó `readIndex` chắc chắn bao gồm mọi dữ liệu đã commit mới nhất!
   - Bước 3: Chờ `lastApplied >= readIndex` trên State Machine cục bộ rồi đọc RAM trả về cho Client.
   - *Chi phí:* **0 lệnh ghi đĩa (0 `fsync`)**, chỉ tốn 1 nhịp Heartbeat nhẹ trên RAM/mạng!
2. **`LeaseRead` (Tốc độ tối đa 0 RTT nhưng phụ thuộc Clock Drift):**
   Leader tận dụng một khoảng thời gian thuê ngắn hơn `election_timeout` (được gia hạn sau mỗi lần nhận đa số Heartbeat ACK, tính bằng `CLOCK_MONOTONIC` trừ đi hệ số bất định trôi đồng hồ tối đa `clock_drift_bound`). Trong khoảng Lease còn hiệu lực, các Follower cam kết *không bỏ phiếu* cho ai khác, nên Leader trả lời đọc thẳng trong RAM với độ trễ $0\text{ RTT}$! Tuy nhiên, nếu VM bị CPU stall hay clock drift vượt giới hạn giả định, *LeaseRead* vẫn có nguy cơ trả về dữ liệu cũ nhỏ — đó là lý do `etcd` mặc định chọn `ReadIndex` an toàn tuyệt đối (kèm cờ tùy chọn `ReadOnlyLeaseBased`).

### Lớp 3 — Đánh giá 2026: Raft Tối ưu & KRaft Thay thế ZooKeeper

:::modern2026 Tiến hóa Sản xuất của Raft Năm 2026: Batching, Pipelining & Kafka KRaft | status=valid
Một cài đặt Raft ngây thơ theo đúng sách giáo khoa (gửi từng entry một, tuần tự đợi phản hồi mới gửi tiếp) chỉ đạt vài trăm giao dịch/giây. Hệ thống Raft sản xuất năm 2026 (`etcd`, `TiKV`, `CockroachDB`, `Dragonboat`) đạt hàng trăm nghìn ops/giây nhờ bốn kỹ thuật tối ưu:
1. **Batching & Pipelining:** Gom hàng trăm yêu cầu ghi vào một lần `fsync` (Group Commit) và đẩy liên tiếp nhiều gói `AppendEntries` trên đường ống TCP mà không chờ ACK từng gói đơn lẻ.
2. **Pre-Vote Extension:** Trước khi tăng `currentTerm` làm xáo trộn cụm, một Follower bị cô lập hỏi thăm trước bằng gói `PreVote`; nếu không chạm được đa số hoặc các nút khác vẫn đang nghe Leader sống khỏe, nó *không tăng Term*, triệt tiêu hoàn toàn bão bầu cử khi một nút lẻ tái kết nối mạng!
3. **Leader Stickiness & Witness Nodes:** Đặt nút thứ 3 chỉ lưu log mà không giữ State Machine đầy đủ (*Witness* trong CockroachDB/Raft) để tiết kiệm chi phí lưu trữ multi-AZ.
4. **Apache Kafka KRaft (KIP-500):** Đến năm 2026 (Kafka 4.0+), Kafka đã loại bỏ hoàn toàn cụm ZooKeeper bên ngoài, chuyển toàn bộ quản trị metadata partition và controller failover vào chính cụm Raft nội tại (**KRaft**) — cắt giảm một hệ thống phân tán phải vận hành và rút ngắn thời gian khôi phục hàng chục nghìn partition từ vài phút xuống mili-giây!
:::

---

## 5. So sánh Trực giác Single-Decree Paxos, Multi-Paxos & Raft

### Lớp 1 — Bài toán & Trực giác thực tế

Trước khi Raft xuất hiện, **Paxos** (Leslie Lamport, 1989/1998) là đồng nghĩa duy nhất của từ "đồng thuận". Tuy nhiên, bài báo gốc *The Part-Time Parliament* nổi tiếng khó đọc, và phiên bản *Paxos Made Simple* chỉ mô tả cách đồng thuận trên **đúng 1 giá trị duy nhất (Single-Decree / Synod)** — để biến thành chuỗi log thực tế (**Multi-Paxos**), hàng chục chi tiết tối quan trọng (bầu Leader, điền lỗ hổng nhật ký, thay đổi cấu hình cụm) bị bỏ ngỏ khiến mỗi nhóm kỹ sư phải tự vá theo một kiểu khác nhau.

### Lớp 2 — Giải phẫu Single-Decree Paxos & Khác biệt Kiến trúc với Raft

Trong **Single-Decree Paxos**, mọi nút chia làm hai pha để chốt đúng 1 giá trị cho một ô nhớ duy nhất:
- **Pha 1 (`Prepare(n)` / `Promise`):** Proposer chọn một số đề xuất duy nhất tăng dần `n = (round, node_id)` gửi tới đa số Acceptors. Nếu `n > minProposal` của Acceptor, Acceptor hứa (*Promise*) sẽ **không bao giờ chấp nhận bất kỳ số đề xuất nào `< n` nữa**, đồng thời trả lại `(acceptedProposal, acceptedValue)` có số cao nhất mình từng nhận trước đó (nếu có).
- **Pha 2 (`Accept(n, v)` / `Accepted`):**
  - **Quy tắc Chọn Giá trị Sống còn của Paxos:** Nếu trong đa số câu trả lời `Promise` ở Pha 1 có bất kỳ Acceptor nào đã từng chấp nhận một giá trị trước đây, Proposer **BẮT BUỘC PHẢI từ bỏ giá trị riêng của mình và chọn lại `v` của `acceptedProposal` LỚN NHẤT** mà nó nhìn thấy! Chỉ khi không có Acceptor nào từng chấp nhận giá trị nào trước đó, Proposer mới được quyền đề xuất giá trị `v` của chính mình.
  - Gửi `(n, v)` tới đa số; khi đa số chấp nhận, giá trị `v` chính thức được chốt!

```text
ĐỐI CHIẾU KIẾN TRÚC: MULTI-PAXOS vs RAFT
=========================================================================
Thuộc tính                   Multi-Paxos                      Raft
-------------------------    ----------------------------     ---------------------------
Quyền ghi vào Log Slot i     Bất kỳ nút nào có n lớn nhất     CHỈ Leader duy nhất được ghi
Thứ tự sao chép Log          Cho phép lỗ hổng (Out-of-order)  Tuần tự tuyệt đối không lỗ hổng
Lúc bầu Leader mới           Phải chạy Pha 1 Prepare qua      CẤM bầu ứng viên thiếu log!
                             từng slot để kéo dữ liệu cũ      (Log Completeness Filter)
Tính dễ hiểu & Bảo trì       Rất nhiều biến thể tự chế        Đặc tả đơn nhất, rõ ràng
Ứng dụng Tiêu biểu 2026      Google Chubby, Spanner,          etcd, CockroachDB, TiKV,
                             Cassandra Accord (EPaxos/Paxos2) Kafka KRaft, Consul, HashiCorp
```

Thấy rõ sự đánh đổi thiên tài của Raft: Multi-Paxos cho phép bất kỳ nút nào có `Prepare(n)` cao hơn làm chủ và cho phép chép song song các slot bị hổng ở giữa (nhưng hậu quả là Leader mới không thể biết mình thiếu gì nên phải chạy lại pha kéo ngược log từ Follower về Leader). Ngược lại, Raft chấp nhận **giới hạn bầu cử chặt hơn** (chỉ cho nút có log đầy đủ mới nhất thắng cử) để dòng chảy dữ liệu chỉ bao giờ đi **một chiều duy nhất từ Leader xuống Follower**, đơn giản hóa triệt để việc chứng minh an toàn và cài đặt đúng không bug!

#### Thay đổi Cấu hình Cụm An toàn (Joint Consensus vs Single-Server Step)
Một cái bẫy chết người trong cả Raft lẫn Paxos: khi chuyển cấu hình cụm từ 3 nút (`C_old = {S1, S2, S3}`) sang 5 nút (`C_new = {S1, S2, S3, S4, S5}`), nếu bạn đổi cấu hình bằng cách cập nhật file config lần lượt từng nút một, tại một thời điểm chuyển giao: `S1, S2` vẫn dùng `C_old` (chỉ cần `{S1, S2}` là đa số 2/3!) trong khi `S3, S4, S5` đã nạp `C_new` (tạo thành đa số 3/5!) $\implies$ **Hai tập đa số rời nhau hoàn toàn cùng tồn tại song song**, cụm tách làm đôi ngay lập tức!

Raft tránh thảm họa này bằng một trong hai cách chuẩn hóa:
1. **Single-Server Membership Change:** Mỗi lần chỉ được phép thêm hoặc bớt **đúng 1 nút duy nhất**. Khi đổi $N \to N \pm 1$, mọi tập đa số của cấu hình cũ và mọi tập đa số của cấu hình mới **vẫn luôn giao nhau ít nhất 1 nút**! (Ví dụ chuyển từ 3 sang 5 phải qua hai bước: $3 \to 4 \to 5$).
2. **Joint Consensus ($C_{\text{old,new}}$):** Leader phát hành một mục cấu hình trung gian đặc biệt $C_{\text{old,new}}$ đòi hỏi mọi quyết định và bầu cử phải đạt **đồng thời** đa số trong $C_{\text{old}}$ VÀ đa số trong $C_{\text{new}}$, sau đó mới chuyển sang $C_{\text{new}}$ (xử lý được cả việc thay thế đồng loạt nhiều máy hoặc đổi từ cụm 3 máy ở DC cũ sang 3 máy hoàn toàn khác ở DC mới!).

### Lớp 3 — Đánh giá 2026: Liệu Raft Có Thống trị Tuyệt đối?

Tuy Raft là chuẩn mặc định cho đại đa số hệ thống mới năm 2026, nhánh **Leaderless Consensus** (như **EPaxos**, **Caesar**, và **Cassandra Accord**) vẫn giữ vị thế riêng trong kịch bản **liên lục địa (Multi-Region WAN)**: bởi vì Raft ép mọi lệnh ghi phải đi vòng qua 1 Leader duy nhất (ví dụ đặt ở US-East), người dùng ở Châu Âu chịu độ trễ cao; còn các biến thể Paxos tối ưu WAN cho phép nút gần người dùng tự chốt nhanh khi hai giao dịch không xung đột khóa trên cùng một phân vùng, chỉ mất 1 RTT nội vùng thay vì đi vòng xuyên đại dương!

Sau khi đã có các nhóm Raft bảo đảm mỗi dải dữ liệu nhỏ (Shard) hoạt động tin cậy tuyệt đối như một chiếc máy tính không bao giờ chết, một bài toán lớn hơn nữa xuất hiện: **Làm sao thực hiện một giao dịch ngân hàng chuyển tiền từ Shard A sang Shard B (hai nhóm Raft độc lập nhau) sao cho hoặc cả hai cùng thành công, hoặc cả hai cùng hủy bỏ?** Câu trả lời nằm trọn trong **Chương 5: Giao dịch Phân tán (`2PC` vs `Saga`)**.
