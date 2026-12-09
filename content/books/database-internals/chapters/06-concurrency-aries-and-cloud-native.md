# Chương 6: Kiểm soát Đồng thời (2PL/OCC/MVCC), Phục hồi ARIES & Kiến trúc 2026

Mọi thiết kế tối ưu về trang đĩa, cây chỉ mục và động cơ vector hóa đều trở nên vô nghĩa nếu hai khách hàng chuyển khoản cùng lúc làm mất tiền của nhau (**Concurrency Anomaly**), hoặc một sự cố mất điện giữa lúc ghi làm cơ sở dữ liệu khởi động lại trong trạng thái nửa sống nửa chết (**Partial / Corrupted State**).

Chương cuối cùng giải phẫu toàn bộ tầng bảo vệ tính toàn vẹn của Storage Engine: phân biệt dứt khoát **Lock vs Latch**, ba trường phái kiểm soát đồng thời (**Strict `2PL`**, **OCC**, **MVCC/SSI**), thuật toán phục hồi sự cố bất tử **ARIES (`Analysis -> Redo -> Undo` + `CLR`)**, và bức tranh chuyển dịch mạnh mẽ năm 2026 sang **Lưu trữ Tách rời (Aurora / Neon)**, **Apache Iceberg Lakehouse** và **`io_uring`**.

## 1. Lock vs Latch & Kiểm soát Đồng thời Bi quan (`Strict 2PL` & Deadlock)

### Lớp 1 — Bài toán & Trực giác thực tế

Khi giải thích đồng thời trong cơ sở dữ liệu, tài liệu phổ thông thường gộp chung mọi cơ chế chờ đợi thành từ "khóa". Trong kỹ thuật Storage Engine, nhầm lẫn giữa **Lock** và **Latch** là lỗi thiết kế nghiêm trọng nhất:

```text
+-----------------------+-----------------------------------+-----------------------------------+
| Đặc tính              | LOCK (Khóa Giao dịch Logic)       | LATCH (Chốt Đồng bộ Vật lý)       |
+-----------------------+-----------------------------------+-----------------------------------+
| Đối tượng bảo vệ      | Bản ghi, Bảng, Phạm vi khóa logic | Cấu trúc RAM (Buffer Frame, B+Tree|
|                       | (Row, Table, Key-Range)           | Page, Hash Bucket, Queue)         |
+-----------------------+-----------------------------------+-----------------------------------+
| Thời gian nắm giữ     | Suốt giao dịch (ms -> nhiều giây) | Vài nano-giây đến micro-giây      |
| Chế độ khóa           | S, X, IS, IX, SIX (Đa độ hạt)     | S (Read), X (Write)               |
| Deadlock              | CÓ THỂ xảy ra -> Hủy (Rollback)   | TUYỆT ĐỐI CẤM! (Phải giữ thứ tự)  |
| Ai giữ nó?            | Transaction (TxnID)               | Thread / Worker CPU               |
| Tác động khi bị chặn  | Trì hoãn giao dịch / Abort Retry  | Spin/Futex chờ trong vài chu kỳ   |
+-----------------------+-----------------------------------+-----------------------------------+
```

Ở tầng giao dịch logic, trường phái **Bi quan (Pessimistic)** mặc định tin rằng hai giao dịch đồng thời có nguy cơ xung đột cao nên phải chặn trước từ đầu bằng giao thức **Strict Two-Phase Locking (Strict 2PL)**.

### Lớp 2 — Giải phẫu Cơ chế: Strict 2PL, Khóa Đa Độ Hạt (`IS/IX`) & Chống Deadlock

Một lịch trình thực thi song song được gọi là **Khả tuần tự xung đột (Conflict-Serializable)** nếu kết quả cuối cùng luôn tương đương với một thứ tự chạy nối tiếp từng giao dịch một. Giao thức **2PL** gồm hai pha:
1. **Pha Tăng trưởng (Growing Phase):** Giao dịch được quyền xin cấp các khóa mới (`S-Lock` để đọc, `X-Lock` để sửa) từ **Lock Manager**, nhưng không được nhả bất kỳ khóa nào.
2. **Pha Thu hẹp (Shrinking Phase):** Ngay khi giao dịch nhả khóa đầu tiên, nó không bao giờ được xin thêm khóa mới.

Tuy nhiên, 2PL cơ bản vẫn mắc lỗi **Cascading Aborts**: nếu $T_1$ sửa bản ghi `A`, nhả khóa `X(A)` sớm trong pha thu hẹp rồi mới `ABORT`, mà $T_2$ đã kịp đọc `A` bẩn đó thì $T_2$ (và cả $T_3, T_4$ đọc theo) đều bị ép hủy dây chuyền! Vì vậy mọi hệ thống thực tế bắt buộc dùng **Strict 2PL**: **giữ toàn bộ `X-Lock` (và thường cả `S-Lock` ở mức Serializable, plus Index/Gap Lock chống Phantom Read) cho đến đúng khoảnh khắc `COMMIT` hoặc `ABORT`**!

Khi khóa trên hệ thống phân cấp `Database -> Table -> Page -> Row`, để một giao dịch muốn khóa `X` trên 1 dòng mà không phải quét toàn bộ 10 triệu dòng kiểm tra xem có ai đang khóa cả bảng hay không, Lock Manager dùng **Intention Locks (Khóa Ý định)**:
- **`IS` (Intention-Shared):** Thông báo có giao dịch đang giữ `S-Lock` ở cấp con bên dưới.
- **`IX` (Intention-Exclusive):** Thông báo có giao dịch đang giữ `X-Lock` ở cấp con bên dưới.
- **`SIX` (Shared + Intention-Exclusive):** Đọc toàn bộ bảng (`S`) nhưng chỉ sửa vài dòng cụ thể bên dưới (`IX`).

Vì Strict 2PL giữ khóa cho đến cuối giao dịch, hai giao dịch $T_1$ và $T_2$ rất dễ rơi vào **Deadlock** ($T_1$ giữ $A$ chờ $B$, $T_2$ giữ $B$ chờ $A$). Hệ thống xử lý Deadlock theo một trong hai chiến lược:
1. **Deadlock Detection (Phát hiện qua Wait-For Graph):** Một luồng nền định kỳ dựng đồ thị có hướng **Wait-For Graph** (đỉnh là `TxnID`, cạnh $T_i \to T_j$ nghĩa là $T_i$ đang bị chặn bởi khóa mà $T_j$ nắm giữ). Khi phát hiện chu trình (bằng DFS/Tarjan), hệ thống chọn một **nạn nhân (Victim)** có chi phí rollback rẻ nhất (ít bản ghi log nhất hoặc mới chạy nhất) để `ABORT` phá vỡ chu trình.
2. **Deadlock Prevention (Phòng ngừa bằng Dấu thời gian — Không cần đồ thị chờ):** Gán cho mỗi giao dịch một dấu thời gian duy nhất `TS(T)` ngay lúc bắt đầu (`TS` nhỏ hơn = giao dịch **già hơn**). Khi $T_{\text{req}}$ xin khóa đang bị $T_{\text{hold}}$ giữ xung đột:
   - **Wait-Die ("Già chờ Trẻ, Trẻ tự sát" — Non-preemptive):** Nếu `TS(req) < TS(hold)` ($T_{\text{req}}$ già hơn) -> cho phép chờ; ngược lại ($T_{\text{req}}$ trẻ hơn) -> tự hủy `ABORT` chính mình ngay lập tức!
   - **Wound-Wait ("Già giết Trẻ, Trẻ chờ Già" — Preemptive):** Nếu `TS(req) < TS(hold)` ($T_{\text{req}}$ già hơn) -> tước khóa bằng cách ép $T_{\text{hold}}$ phải `ABORT` (*wound*); ngược lại ($T_{\text{req}}$ trẻ hơn) -> ngoan ngoãn chờ! (Trong cả hai quy tắc, mọi cạnh chờ đều hướng đơn điệu theo tuổi nên **100% không bao giờ tồn tại chu trình Deadlock**!).

Đoạn mã Python sau cài đặt và kiểm chứng trực tiếp cả hai cơ chế **Wait-For Graph Cycle Detection** và **Deadlock Prevention (Wait-Die vs Wound-Wait)**:

```python
# deadlock_2pl_sim.py — python3 deadlock_2pl_sim.py
def detect_wait_for_cycle(wait_for_edges: dict[str, list[str]]) -> list[str] | None:
    state = {}  # 0=unvisited, 1=visiting, 2=done
    path = []

    def dfs(u: str) -> list[str] | None:
        state[u] = 1
        path.append(u)
        for v in wait_for_edges.get(u, []):
            if state.get(v, 0) == 1:
                return path[path.index(v):] + [v]
            if state.get(v, 0) == 0:
                cyc = dfs(v)
                if cyc:
                    return cyc
        path.pop()
        state[u] = 2
        return None

    for node in sorted(wait_for_edges):
        if state.get(node, 0) == 0:
            cyc = dfs(node)
            if cyc:
                return cyc
    return None


def prevent_deadlock(scheme: str, ts_req: int, ts_hold: int) -> str:
    # TS nhỏ hơn = giao dịch GIÀ hơn (bắt đầu trước)
    if scheme == "wait-die":
        return "WAIT (Older waits for Younger)" if ts_req < ts_hold else "ABORT_REQ (Younger dies)"
    if scheme == "wound-wait":
        return "WOUND_HOLDER (Older aborts Younger)" if ts_req < ts_hold else "WAIT (Younger waits for Older)"
    raise ValueError(scheme)


if __name__ == "__main__":
    wfg = {"T1": ["T2"], "T2": ["T3"], "T3": ["T1"]}
    print("Wait-For Graph cycle:", detect_wait_for_cycle(wfg))
    print("Wait-Die   (T1[ts=10] xin khóa của T2[ts=25]):", prevent_deadlock("wait-die", 10, 25))
    print("Wound-Wait (T1[ts=10] xin khóa của T2[ts=25]):", prevent_deadlock("wound-wait", 10, 25))
```

### Lớp 3 — Đánh giá 2026 & Trade-offs: Tại sao Strict 2PL Thuần Túy Dần Nhường Chỗ cho MVCC?

Nhược điểm chí mạng của Strict 2PL thuần túy trong các ứng dụng web/microservices có nhiều truy vấn đọc báo cáo lẫn ghi giao dịch là **Đọc chặn Ghi và Ghi chặn Đọc**: một câu lệnh `SELECT` dài 3 giây giữ `S-Lock` sẽ treo đứng hàng nghìn lệnh `UPDATE` của khách hàng khác! Ngoại trừ các trường hợp cần khóa rõ ràng (`SELECT ... FOR UPDATE`), đa số các RDBMS hiện đại chỉ dùng Strict 2PL làm **lớp khóa ghi-ghi (Write-Write Lock)** trên dòng, kết hợp với **MVCC** để giải phóng hoàn toàn luồng đọc.

## 2. Kiểm soát Lạc quan (`OCC`) & Đa Phiên bản (`MVCC` / `SSI`)

### Lớp 1 — Bài toán & Trực giác thực tế

Nếu một cơ sở dữ liệu có 100 triệu bản ghi và phần lớn các giao dịch chỉ đụng tới các khóa ngẫu nhiên hoàn toàn tách biệt (xác suất hai giao dịch chạm cùng một hàng < 0.01%), việc duy trì bảng băm Lock Manager khổng lồ, xin/nhả khóa cho từng dòng và chạy kiểm tra Deadlock là một gánh nặng CPU vô nghĩa! Ngược lại, trong các hệ thống có lượng đọc lớn xen kẽ ghi, ta muốn **luồng đọc và luồng ghi hoàn toàn không bao giờ chặn nhau**. Hai kiến trúc giải quyết triệt để hai bài toán này là **OCC (Optimistic Concurrency Control)** và **MVCC (Multi-Version Concurrency Control)**.

### Lớp 2 — Giải phẫu Cơ chế: 3 Pha của OCC & Bố cục Phiên bản MVCC

#### 1. Optimistic Concurrency Control (OCC — Kung & Robinson, 1981)
OCC giả định xung đột rất hiếm khi xảy ra nên **không hề xin bất kỳ Lock giao dịch nào trong suốt quá trình chạy**. Mỗi giao dịch đi qua ba pha rạch ròi:
1. **Read Phase (Pha Đọc):** Giao dịch đọc dữ liệu từ DB vào không gian làm việc riêng (**Private Workspace**) và ghi lại toàn bộ các bản ghi đã đọc vào tập **`ReadSet`**, mọi thay đổi ghi vào tập riêng **`WriteSet`** (chưa sửa bất kỳ bản ghi công khai nào!).
2. **Validation Phase (Pha Xác thực):** Khi giao dịch gọi `COMMIT`, hệ thống gán cho nó một số thứ tự hoàn tất tuần tự và đối chiếu **`ReadSet`** của nó với **`WriteSet`** của các giao dịch khác đã/đang commit đan xen trong khoảng thời gian sống của nó (theo **Backward Validation** — kiểm tra quá khứ, hoặc **Forward Validation** — kiểm tra các giao dịch đang chạy dở). Nếu không có giao thoa nguy hiểm, giao dịch hợp lệ!
3. **Write Phase (Pha Ghi):** Chép toàn bộ `WriteSet` từ Private Workspace ra bộ nhớ chung của Storage Engine (và ghi WAL). Nếu pha Validate thất bại, hủy bỏ sạch `Private Workspace` (rất rẻ vì chưa chạm vào trang chung!) và chạy lại giao dịch.

#### 2. Multi-Version Concurrency Control (MVCC) & Snapshot Isolation
Thay vì ghi đè bản ghi cũ, MVCC duy trì đồng thời **nhiều phiên bản vật lý (Versions)** cho cùng một bản ghi logic, mỗi phiên bản gắn cặp nhãn thời gian sống `[begin_ts, end_ts]` (hoặc `[xmin, xmax]`). Một giao dịch đọc bắt đầu ở thời điểm `read_ts` nhận một **Snapshot** và chỉ nhìn thấy các phiên bản đã commit thỏa mãn `begin_ts <= read_ts < end_ts`.

Ba cách tổ chức chuỗi phiên bản (Version Storage) trong các Storage Engine thực tế:
- **Append-Only (PostgreSQL):** Mọi phiên bản (cũ và mới) nằm chung trong các Slotted Page của bảng chính, nối với nhau qua con trỏ `t_ctid` (hướng **Old-to-New** hoặc New-to-Old). Ưu điểm là ghi phiên bản mới nhanh, nhưng sau hàng triệu lượt sửa trang bảng bị phình to bởi các bản ghi chết và đòi hỏi tiến trình **`VACUUM`** dọn dẹp liên tục.
- **Time-Travel Table (SQL Server):** Phiên bản hiện hành mới nhất nằm sạch sẽ trong bảng chính; các phiên bản cũ bị đẩy sang một bảng/vùng đệm tách riêng (như `tempdb`).
- **Delta Storage (MySQL InnoDB / Oracle):** Bảng chính (Clustered B+ Tree) **CHỈ chứa phiên bản mới nhất** (giúp đường nóng đọc hiện tại cực nhanh và không cần Vacuum bảng chính!); khi cập nhật, phần chênh lệch (Delta) để dựng ngược lại phiên bản cũ được đẩy vào **Undo Log / Rollback Segment** theo chuỗi **New-to-Old**.

```text
SO SÁNH CHUỖI PHIÊN BẢN MVCC TRONG RAM / ĐĨA:

  [A] Append-Only Old-to-New (PostgreSQL):
      Index -> [V1: xmin=10, xmax=25 | ctid -> V2] -> [V2: xmin=25, xmax=INF | ctid=self]
      (Trang bảng chứa cả V1 đã chết lẫn V2 đang sống -> Cần VACUUM thu gom rác!)

  [B] Delta Storage New-to-Old (MySQL InnoDB / Oracle):
      B+ Tree Leaf -> [V2: RollPtr -> Undo]  (Bảng chính CHỈ lưu bản mới nhất!)
                           |
                           v
                      [Undo Log Segment: Delta(V2 -> V1, trx_id=25)]
```

*Lưu ý tham chiếu chéo:* Dù MVCC giải phóng đọc–ghi, mức **Snapshot Isolation** vẫn dính lỗi **Write Skew** khi hai giao dịch đồng thời đọc cùng tập điều kiện và ghi vào hai dòng khác nhau. Hãy xem chi tiết ví dụ SQL bác sĩ trực ca, cơ chế khóa nhẹ `SIREAD` và thuật toán phát hiện cấu trúc hai cạnh phụ thuộc đọc–ghi (*rw-antidependency*) trong **SSI (Serializable Snapshot Isolation)** tại *SQL Chuẩn Hiện đại (`lang-sql`) Chương 5*.

### Lớp 3 — Đánh giá 2026 & Trade-offs: Khi nào OCC Sụp đổ & Nút cổ chai `VACUUM` trên MVCC

- **Cảnh báo OCC dưới Tranh chấp Cao:** OCC (như **Silo** hoặc **TicToc**) đạt thông lượng hàng triệu giao dịch/giây khi độ tranh chấp thấp; nhưng ngay khi có một bản ghi "nóng" (*Hot Row*, ví dụ đếm tồn kho sản phẩm Flash Sale hay cập nhật ví tổng), hàng trăm luồng chạy xong cả giao dịch rồi đều bị hủy đồng loạt ở pha Validation (**Livelock / Thrashing**), làm thông lượng hiệu dụng tụt về gần 0! Lúc đó **Strict 2PL / Pessimistic Locking** thắng áp đảo vì xếp hàng trật tự ngay từ đầu.
- **Chi phí ẩn của MVCC (Long-Running Transaction Poisoning):** Trong MVCC kiểu Append-Only (PostgreSQL) hoặc Undo Log (InnoDB), chỉ cần có **duy nhất một truy vấn phân tích chạy quên mất suốt 4 tiếng** giữ mở một Snapshot cũ, hệ thống tuyệt đối **không dám dọn rác bất kỳ phiên bản nào được tạo/xóa sau mốc Snapshot đó**! Bảng dữ liệu chính hoặc Undo Log phình to hàng trăm GB và làm chậm toàn bộ hệ thống OLTP — đây là lý do quản trị viên 2026 luôn đặt trần `idle_in_transaction_session_timeout` và tách tải OLAP sang Read Replica hoặc Lakehouse.

## 3. Phục hồi Sự cố ARIES (`WAL`, `LSN`, `DPT`, `ATT` & `Analysis -> Redo -> Undo`)

### Lớp 1 — Bài toán & Trực giác thực tế

Quay trở lại câu hỏi tối hậu về **Tính Nguyên tử (Atomicity)** và **Tính Bền vững (Durability)**:
- Để đạt hiệu năng cao, Buffer Pool phải tuân theo chính sách **`Steal` + `No-Force`**:
  - **`Steal` (Được phép ăn cắp khung nhớ):** Khi thiếu RAM, Buffer Pool *được quyền* xả một trang bẩn do giao dịch $T_1$ (đang chạy dở, **CHƯA commit!**) sửa đổi xuống đĩa để lấy chỗ cho luồng khác. -> Nếu mất điện lúc này, đĩa đang chứa dữ liệu rác chưa commit của $T_1$ => khi khởi động lại phải **UNDO** $T_1$!
  - **`No-Force` (Không ép xả trang dữ liệu lúc Commit):** Khi $T_2$ bấm `COMMIT`, ta *không bắt buộc* xả hết mọi trang bẩn của $T_2$ ra vị trí chính trên đĩa (chỉ bắt buộc `fsync()` bản ghi WAL!). -> Nếu mất điện 10 giây sau khi $T_2$ đã báo thành công cho khách hàng, trang dữ liệu chính trên đĩa vẫn chưa có cập nhật của $T_2$ => khi khởi động lại phải **REDO** $T_2$!

Làm sao một thuật toán phục hồi duy nhất vừa biết chính xác cái gì cần `REDO`, cái gì cần `UNDO`, vừa **chịu được cả thảm họa sập nguồn lần hai ngay giữa lúc đang phục hồi**? Câu trả lời kinh điển từ IBM Research (Mohan et al., 1992) làm nền tảng cho PostgreSQL, SQL Server, Db2 và InnoDB chính là **ARIES (Algorithms for Recovery and Isolation Exploiting Semantics)**.

### Lớp 2 — Giải phẫu Cơ chế: Ba Trạng thái Cốt lõi & Ba Pha Phục hồi ARIES

Mọi bản ghi trong nhật ký **WAL** đều được gắn một mã số nguyên 64-bit tăng đơn điệu **`LSN` (Log Sequence Number)** (thường chính là byte offset trong luồng WAL), kèm trường **`prevLSN`** trỏ ngược về bản ghi WAL trước đó của **cùng một giao dịch `TxnID`** (tạo thành danh sách liên kết ngược cho từng giao dịch!). Đồng thời, mọi trang dữ liệu đều mang trường **`PageLSN`** ghi nhận `LSN` của bản ghi WAL gần nhất đã sửa trang đó.

Trên RAM, động cơ duy trì hai bảng trạng thái sống còn (và ghi kèm định kỳ vào bản ghi **Fuzzy Checkpoint** trong WAL):
1. **Active Transaction Table (ATT):** Danh sách các giao dịch đang chạy chưa kết thúc, mỗi dòng lưu `(TxnID, Status, lastLSN)` — trong đó `lastLSN` là LSN mới nhất mà giao dịch đó vừa tạo ra.
2. **Dirty Page Table (DPT):** Danh sách các trang đang bị bẩn trong Buffer Pool mà chưa xả xuống đĩa, mỗi dòng lưu `(PageID, recLSN)` — trong đó **`recLSN` (Recovery LSN)** là `LSN` của thao tác **đầu tiên** làm bẩn trang đó kể từ lần sạch gần nhất!

```text
KHI KHỞI ĐỘNG SAU MẤT ĐIỆN — BA PHA CỦA ARIES:

  [Checkpoint Begin] ... [LSN 30: T1 Update P2] ... [LSN 50: T2 Commit] ... [CRASH!]
       |                        ^
       |                        | min(recLSN) trong DPT = 30
       v                        v
  =====[1] PHA ANALYSIS========> (Quét xuôi từ Checkpoint -> cuối WAL)
       Dựng lại ATT (tìm các Txn chưa Commit/Abort = Losers) và DPT (với recLSN).

       [2] PHA REDO (Repeating History)=====================================>
       Quét xuôi từ min(recLSN) -> cuối WAL!
       Lặp lại MỌI thao tác sửa trang (kể cả của Loser T1!) trừ khi:
         - PageID không nằm trong DPT, HOẶC
         - recLSN > LSN bản ghi hiện tại, HOẶC
         - Đọc trang từ đĩa thấy PageLSN >= LSN hiện tại (đã xuống đĩa rồi!).

  <====[3] PHA UNDO (Hoàn tác Các Loser Txn)=================================
       Quét NGƯỢC từ lastLSN lớn nhất trong ATT (Losers) lần theo prevLSN!
       Mỗi bước hoàn tác trên trang phải GHI MỘT BẢN GHI CLR (Compensation Log Record)
       với trường UndoNextLSN = prevLSN của thao tác vừa hoàn tác!
```

:::concept Tại sao ARIES Bắt buộc Phải "Redo Cả Giao dịch Chết" (Repeating History) & Ghi `CLR`?
Hai quy tắc khiến người mới học ARIES hay ngạc nhiên nhất thực chất lại là chìa khóa cho tính đúng đắn tuyệt đối của thuật toán:
1. **Vì sao Pha Redo lặp lại cả thao tác của giao dịch chưa Commit (Loser)?** Bởi vì nhật ký WAL ghi các thay đổi dạng **Physiological** (gắn liền với cấu trúc vật lý bên trong trang, ví dụ *"xóa khe Slot #3 của Page 10"*), nên Pha Undo chỉ hoạt động chính xác nếu trạng thái vật lý của mọi trang được đưa trở về đúng khoảnh khắc ngay trước khi sập nguồn! Hơn nữa, nếu một trang từng bị Loser $T_1$ sửa rồi bị giao dịch thắng cuộc $T_2$ sửa tiếp mà chưa kịp xả đĩa, việc lặp lại toàn bộ lịch sử đảm bảo trật tự biến đổi không bao giờ xung đột và bảo vệ cấu trúc trang khỏi lỗi con trỏ.
2. **Vì sao Pha Undo phải ghi bản ghi CLR (Compensation Log Record) xuống WAL?** Giả sử ngay giữa lúc máy chủ đang chạy Pha Undo để hoàn tác $T_1$ (đã Undo được 50% số lệnh), điện lại cúp một lần nữa! Nếu không ghi CLR xuống WAL, khi khởi động lần thứ ba hệ thống sẽ không biết $T_1$ đã hoàn tác được đến đâu và có thể Undo đè hai lần làm hỏng dữ liệu! Bản ghi **CLR** là một bản ghi **Chỉ-Redo (Redo-Only)** mang theo trường **`UndoNextLSN`** trỏ thẳng tới `prevLSN` tiếp theo còn phải hoàn tác. Nhờ vậy, nếu sập nguồn giữa lúc phục hồi, lần khởi động sau ở Pha Redo phát lại luôn các CLR đã ghi (để đưa trang về đúng bước Undo dở dang), và Pha Undo nhảy vọt qua `UndoNextLSN` tiếp tục hoàn tác phần còn lại **mà không bao giờ Undo lặp lại một thao tác hai lần**!
:::

Đoạn mã Python sau cài đặt gọn gàng một bộ mô phỏng **ARIES Recovery 3 Pha (`Analysis -> Redo -> Undo`)** trên dữ liệu có Checkpoint, nhiều trang đĩa với `PageLSN` và giao dịch Commit/Active bị ngắt điện đột ngột:

```python
# aries_recovery_sim.py — python3 aries_recovery_sim.py
def run_aries_recovery(wal: list[dict], disk_pages: dict[int, dict], ckpt_idx: int):
    # --- PHA 1: ANALYSIS (Từ Checkpoint đến cuối WAL) ---
    att = {}  # txn_id -> {"status": "RUNNING", "lastLSN": lsn}
    dpt = {}  # page_id -> recLSN
    for rec in wal[ckpt_idx:]:
        lsn, txn, typ = rec["lsn"], rec.get("txn"), rec["type"]
        if typ == "CHECKPOINT":
            for t, info in rec.get("att", {}).items():
                att[t] = dict(info)
            for p, rlsn in rec.get("dpt", {}).items():
                dpt[p] = rlsn
            continue
        if txn:
            att[txn] = {"status": att.get(txn, {}).get("status", "RUNNING"), "lastLSN": lsn}
        if typ in ("UPDATE", "CLR"):
            pid = rec["page"]
            if pid not in dpt:
                dpt[pid] = lsn
        elif typ in ("COMMIT", "ABORT"):
            att[txn]["status"] = typ
        elif typ == "END":
            att.pop(txn, None)

    losers = {t: info for t, info in att.items() if info["status"] == "RUNNING"}
    redo_start_lsn = min(dpt.values()) if dpt else None
    print(f"[1. ANALYSIS] Losers ATT = {losers} | DPT = {dpt} | min(recLSN) = {redo_start_lsn}")

    # --- PHA 2: REDO (Repeating History từ min(recLSN)) ---
    redo_actions = []
    if redo_start_lsn is not None:
        for rec in wal:
            if rec["lsn"] < redo_start_lsn or rec["type"] not in ("UPDATE", "CLR"):
                continue
            pid = rec["page"]
            if pid not in dpt or rec["lsn"] < dpt[pid]:
                continue
            if disk_pages[pid]["pageLSN"] >= rec["lsn"]:
                continue  # Trang trên đĩa đã chứa thay đổi này rồi -> SKIP!
            disk_pages[pid]["val"] = rec["after"]
            disk_pages[pid]["pageLSN"] = rec["lsn"]
            redo_actions.append(f"Redo LSN {rec['lsn']} -> P{pid}={rec['after']}")
    print(f"[2. REDO]     Actions = {redo_actions}")

    # --- PHA 3: UNDO (Lùi theo lastLSN / UndoNextLSN của Losers và ghi CLR) ---
    wal_by_lsn = {r["lsn"]: r for r in wal}
    next_lsn = wal[-1]["lsn"] + 10
    to_undo = {info["lastLSN"]: t for t, info in losers.items()}
    clrs = []
    while to_undo:
        cur_lsn = max(to_undo)
        txn = to_undo.pop(cur_lsn)
        rec = wal_by_lsn[cur_lsn]
        if rec["type"] == "CLR":
            nxt = rec["undoNextLSN"]
            if nxt is not None:
                to_undo[nxt] = txn
            continue
        if rec["type"] == "UPDATE":
            pid = rec["page"]
            disk_pages[pid]["val"] = rec["before"]
            disk_pages[pid]["pageLSN"] = next_lsn
            nxt = rec["prevLSN"]
            clr = {"lsn": next_lsn, "txn": txn, "type": "CLR", "page": pid,
                   "after": rec["before"], "undoNextLSN": nxt}
            wal.append(clr)
            clrs.append(clr)
            next_lsn += 10
            if nxt is not None:
                to_undo[nxt] = txn
            else:
                wal.append({"lsn": next_lsn, "txn": txn, "type": "END"})
                next_lsn += 10
    print(f"[3. UNDO]     CLRs generated = {len(clrs)} | Final Disk Pages = {disk_pages}")


if __name__ == "__main__":
    # Kịch bản: T1 COMMIT (sửa P1 chưa kịp xả đĩa - No-Force); T2 CRASH (sửa P2 đã bị Steal xuống đĩa!)
    sample_wal = [
        {"lsn": 10, "type": "CHECKPOINT", "att": {}, "dpt": {}},
        {"lsn": 20, "txn": "T1", "type": "UPDATE", "prevLSN": None, "page": 1, "before": 100, "after": 150},
        {"lsn": 30, "txn": "T2", "type": "UPDATE", "prevLSN": None, "page": 2, "before": 500, "after": 999},
        {"lsn": 40, "txn": "T1", "type": "COMMIT", "prevLSN": 20},
        {"lsn": 50, "txn": "T1", "type": "END", "prevLSN": 40},
    ]
    # Trạng thái đĩa lúc mất điện: P1 vẫn là bản cũ 100 (No-Force), P2 đã dính 999 (Steal!)
    disk = {1: {"val": 100, "pageLSN": 0}, 2: {"val": 999, "pageLSN": 30}}
    run_aries_recovery(sample_wal, disk, ckpt_idx=0)
    assert disk[1]["val"] == 150 and disk[2]["val"] == 500
```

## 4. Bộ máy Lưu trữ Đám mây Năm 2026: Disaggregated Storage & Open Lakehouse

### Lớp 1 — Bài toán & Trực giác thực tế

Từ thập niên 1970 đến khoảng năm 2015, phần mềm cơ sở dữ liệu gắn chặt bộ xử lý (Compute) với ổ đĩa vật lý gắn trực tiếp trên cùng một máy chủ (Shared-Nothing Monolithic DB). Kiến trúc này gặp ba nút thắt lớn trên đám mây hiện đại:
1. Muốn nhân đôi dung lượng đĩa từ 2 TB lên 4 TB, bạn thường phải nâng cấp cả máy chủ Compute đắt đỏ (hoặc ngược lại).
2. Khi máy chủ chính hỏng nặng cần chuyển sang Standby, việc sao chép lại 1 TB dữ liệu qua mạng mất hàng giờ (và các trang bẩn trên đĩa cũ buộc phải chạy ARIES Redo lại từ đầu).
3. Tách rời dữ liệu giao dịch OLTP ra khỏi hệ thống phân tích OLAP đòi hỏi xây dựng đường ống ETL cồng kềnh liên tục sao chép dữ liệu sang kho riêng.

### Lớp 2 — Giải phẫu Cơ chế: "The Log IS the Database" (Aurora / Neon) & Open Table Formats

:::modern2026 Storage Engine Đám mây Năm 2026: Lưu trữ Tách rời (Neon/Aurora) & Iceberg Lakehouse | status=evolved
Kiến trúc cơ sở dữ liệu năm 2026 chứng kiến ba cuộc dịch chuyển mang tính nền tảng được xây dựng trực tiếp trên chính các nguyên lý WAL, LSN và Immutable Blocks mà bạn vừa học:

1. **Disaggregated Log-as-Storage (AWS Aurora, Google AlloyDB, Neon Serverless Postgres):**
   Ý tưởng đột phá (lấy cảm hứng từ bài báo *Socrates* & *Aurora*): **Nút Compute KHÔNG BAO GIỜ ghi trang dữ liệu 8 KB xuống mạng!** Khi một giao dịch sửa trang và `COMMIT`, nút Compute **chỉ gửi các bản ghi WAL LSN nhỏ gọn** qua mạng tới cụm **Storage Nodes / Pageservers** phân tán ở dưới. Chính tầng Storage tự áp dụng các bản ghi WAL đó lên các trang dữ liệu nền (tương tự pha Redo của ARIES chạy thường trực ở tầng lưu trữ!) và trả về đúng phiên bản trang tại `read_lsn` mỗi khi Compute yêu cầu.
   - **Hệ quả ngoạn mục:** Không còn bão ghi Full-Page Writes hay Doublewrite qua mạng; **phục hồi sự cố mất dưới 1 giây** vì không cần pha Analysis/Redo tập trung lúc khởi động lại; và cho phép **Copy-on-Write Instant Database Branching** (rẽ nhánh cả một cơ sở dữ liệu 10 TB cho môi trường test/staging trong < 1 giây chỉ bằng cách trỏ mốc LSN!).

2. **Object-Store Native Engines (SlateDB, Turbopuffer, DuckDB trên S3):**
   Nhờ chuẩn S3 / Object Storage đạt độ bền 11 số 9 và chi phí rẻ hơn SSD NVMe gấp 10 lần, các LSM-Tree mới (như SlateDB) xả thẳng các khối SSTable bất biến lên S3 Object Storage, kết hợp một lớp NVMe cache cục bộ (`io_uring`) cho các khối nóng!

3. **Open Table Formats & Lakehouse (Apache Iceberg / Delta Lake):**
   Thay vì nhốt dữ liệu phân tích vào định dạng nhị phân độc quyền của từng hãng, năm 2026 toàn bộ thế giới phân tích hợp nhất về định dạng mở: dữ liệu lưu trong các tệp cột **Apache Parquet** nén Zstd + Zone Maps (Min/Max), được điều phối bởi một lớp siêu dữ liệu giao dịch ACID bất biến (Snapshot Manifest List + **Deletion Vectors** thay thế cho Tombstone quét chậm của LSM), cho phép cả **Spark, DuckDB, ClickHouse, Snowflake và PostgreSQL** đọc ghi đồng thời trên cùng một kho dữ liệu S3 không cần ETL!
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs: Tổng kết Lựa chọn Bộ máy Lưu trữ

Nhìn lại toàn bộ hành trình từ Chương 0 đến Chương 6, không tồn tại một "Storage Engine tối thượng cho mọi bài toán" — chỉ có những lựa chọn đánh đổi dựa trên vật lý phần cứng và phân bố tải:

- **Tải OLTP đọc-ghi cân bằng, truy vấn phức tạp, cần ổn định độ trễ đuôi:** **B+ Tree / B-Link Tree + Buffer Pool (`Clock`/`LRU-K`/`S3-FIFO`) + WAL/ARIES + MVCC/SSI** (PostgreSQL, MySQL InnoDB, Neon).
- **Tải ghi ngẫu nhiên cường độ cực cao, lưu trữ Key-Value lớn, chuỗi thời gian hoặc nhúng trong ứng dụng:** **LSM-Tree + Ribbon Filter + Range Tombstones + Key-Value Separation (`BlobDB`)** (RocksDB, Pebble, TiKV, SlateDB).
- **Tải phân tích OLAP, tổng hợp hàng trăm triệu dòng:** **Columnar Storage (Parquet / DuckDB / Iceberg) + Zone Maps + Vectorized SIMD Execution (`DataChunk` 1024 + `SelectionVector`) hoặc Push-based JIT (Umbra)**.

Hiểu trọn vẹn cách từng byte đi từ thanh ghi CPU qua Buffer Pool xuống đến FTL của chip NAND Flash sẽ giúp bạn đọc vị được tận gốc mọi hiện tượng nghẽn cổ chai, tối ưu chuẩn xác kiến trúc hệ thống và tự tin thiết kế những bộ máy dữ liệu tin cậy ở bất kỳ quy mô nào.
