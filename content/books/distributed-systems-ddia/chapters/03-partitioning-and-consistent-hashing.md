# Chương 3: Phân mảnh Dữ liệu (Sharding), Chỉ mục Phân tán & Consistent Hashing

Sao chép dữ liệu ở Chương 2 giúp hệ thống sống sót khi mất máy và tăng băng thông đọc, nhưng không giải quyết được vấn đề dung lượng: mọi nút vẫn phải gánh 100% toàn bộ cơ sở dữ liệu. Khi bảng dữ liệu phình lên $50\text{ TB}$ hoặc lưu lượng ghi vượt ngưỡng $200{,}000\text{ IOPS}$ của một máy đơn, ta buộc phải **Phân mảnh (Partitioning / Sharding)** — xẻ nhỏ tập dữ liệu thành nhiều phần rời nhau (*shards / partitions / ranges*), mỗi phần cư trú trên một cụm sao chép riêng.

Chương này giải phẫu cách chia khóa mà không tạo điểm nóng nghẽn cổ chai, chứng minh vì sao phép chia lấy dư ngây thơ `hash(k) mod N` gây thảm họa di chuyển dữ liệu khi mở rộng cụm, phân tích toán học **Vòng Băm Nhất quán với Virtual Nodes**, hai chiến lược phân mảnh chỉ mục thứ cấp (*Local vs Global*), và cách định tuyến gói tin tới đúng mảnh dữ liệu bằng `etcd`/`ZooKeeper`.

---

## 1. Key-Range Sharding (Hotspot Trap) vs Hash Partitioning

### Lớp 1 — Bài toán & Trực giác thực tế

Ở một nút đơn, dữ liệu được lưu ngăn nắp trong **B+ Tree** hoặc **LSM-Tree** (xem cấu trúc chi tiết tại *Database Internals* và *Cấu trúc Dữ liệu & Giải thuật*). Khi chia bảng ra $P$ máy chủ khác nhau, mục tiêu số một là **rải đều cả dung lượng lưu trữ lẫn lưu lượng đọc/ghi** lên cả $P$ máy. Nếu 90% truy vấn dồn hết vào duy nhất Shard 3 trong khi 9 shard còn lại ngồi chơi, toàn hệ thống sẽ nghẽn y hệt như khi chạy trên 1 máy đơn — đây gọi là **Skewed Load (lệch tải)** hoặc **Hotspot (điểm nóng)**.

Làm thế nào chọn hàm ánh xạ từ khóa `key` sang `shard_id`? Có hai trường phái đối lập nhau hoàn toàn.

### Lớp 2 — Giải phẫu Cơ chế: Chia theo Dải Khóa vs Chia theo Băm

#### 1. Key-Range Partitioning (Phân mảnh theo Dải Khóa Liên tục)
Giống cách chia từ điển bách khoa thành các tập `A–C`, `D–G`, `H–M`..., các khóa được sắp xếp theo thứ tự từ điển và cắt thành các khoảng liên tiếp giao cho từng shard.
- **Ưu điểm vàng:** Giữ nguyên thứ tự khóa! Truy vấn quét dải (*Range Scan*) như `WHERE created_at BETWEEN '2026-10-01' AND '2026-10-07'` chỉ cần chạm đúng 1 hoặc 2 shard chứa dải đó với độ phức tạp $O(\log N + K)$.
- **Cạm bẫy chết người — Hotspot trên Khóa Tăng Đơn điệu:** Nếu khóa chính là `timestamp` thời gian thực hoặc `auto_increment` ID, **mọi lệnh ghi tại thời điểm hiện tại luôn rơi vào đúng 1 shard cuối cùng** (shard chứa mốc "hôm nay")! $N - 1$ shard chứa dữ liệu quá khứ nằm im lìm 0% CPU ghi trong khi shard cuối cùng cháy CPU và đầy hàng đợi WAL.
- **Kỹ thuật vá Hotspot (Key Salting / Prefix Hashing):** Nối thêm một tiền tố băm cố định vài ký tự vào trước timestamp (ví dụ `07_2026-10-01T12:00:00` với tiền tố `00..15` từ `hash(sensor_id) % 16`). Lưu lượng ghi được rải đều ra 16 shard; đổi lại khi cần quét dải theo thời gian, client phải gửi song song 16 truy vấn tới 16 dải tiền tố rồi trộn lại.

#### 2. Hash Partitioning (Phân mảnh theo Hàm Băm)
Đưa khóa qua một hàm băm phân tán đồng đều không phụ thuộc mật mã như **MurmurHash3**, **xxHash64**, hay **CityHash** (tránh dùng `hash()` mặc định của ngôn ngữ lập trình vì Python/Rust/Java ngẫu nhiên hóa seed theo từng lần khởi động tiến trình để chống HashDoS — hai tiến trình sẽ tính ra hai hash khác nhau!).
- **Ưu điểm vàng:** Phá hủy hoàn toàn tính tuần tự của đầu vào; ngay cả `user_0001`, `user_0002`, `user_0003` hoặc chuỗi timestamp liên tiếp cũng văng đều khắp các shard với phân phối đồng nhất tuyệt đẹp.
- **Nhược điểm chí mạng:** **Mất hoàn toàn khả năng Range Scan hiệu quả!** Vì `hash(k1)` và `hash(k2)` nằm ở hai đầu trời khác nhau, một truy vấn `WHERE age BETWEEN 20 AND 30` buộc phải gửi tới **tất cả $P$ shard** (*Scatter-Gather*).
- **Giải pháp Dung hòa (Compound Partition Key — Cassandra/DynamoDB):** Chia khóa chính làm hai phần `(partition_key, clustering_key)` — ví dụ `(user_id, created_at)`:
  - `partition_key` (`user_id`) được **băm** để chọn đúng 1 shard phân bố đều toàn cụm.
  - `clustering_key` (`created_at`) được **lưu sắp xếp theo Key-Range** ngay bên trong B+Tree/SSTable của shard đó, giúp quét toàn bộ tin nhắn 7 ngày gần nhất của một user chỉ tốn đúng 1 truy vấn cục bộ cực nhanh!

```text
SO SÁNH BỐ CỤC DỮ LIỆU CỦA BA CHIẾN LƯỢC PHÂN MẢNH
=========================================================================
1. Key-Range thuần (key = timestamp):
   Shard 0 [t < 09:00]     Shard 1 [09:00..12:00]     Shard 2 [12:00..NOW]
   (Idle 0% ghi)           (Idle 0% ghi)             (HOTSPOT 100% GHI!)

2. Hash Partitioning thuần (key = hash(k)):
   hash("user_1")->S2 | hash("user_2")->S0 | hash("user_3")->S1
   => Ghi đều 33%/shard, nhưng Range Scan bắt buộc hỏi cả S0, S1, S2!

3. Compound Key (partition = hash(user_id), clustering = timestamp DESC):
   Shard 0: [user_2 -> (t3, t2, t1)] | [user_8 -> (t9, t4)]
   => Ghi rải đều nhiều user; quét lịch sử của 1 user chỉ chạm ĐÚNG 1 Shard!
```

### Lớp 3 — Đánh giá 2026 & Xử lý Siêu điểm nóng (Celebrity Hot Key)

Ngay cả khi dùng Hash Partitioning hoàn hảo, một thực tế năm 2026 vẫn không tránh khỏi: **Skew tự nhiên do quy luật Zipf (Celebrity Hot Key)**. Nếu một ngôi sao nổi tiếng đăng bài viết khiến hàng triệu người đọc/like đúng một khóa `post:99999` trong 1 giây, hàm băm hoàn hảo đến mấy cũng vẫn đổ toàn bộ 1 triệu yêu cầu đó vào đúng 1 shard duy nhất! Hệ thống hiện đại xử lý bằng hai lớp: (1) tầng Read Cache đặt trước DB để chặn 99% tải đọc, và (2) *Write Sharding / Sub-key Splitting* cho các bộ đếm nóng (tách `like:99999` thành `like:99999#0 .. #63` trên 64 shard rồi cộng gộp nền — xem kỹ thuật CRDT Counters ở Chương 6).

---

## 2. Thảm họa Dịch chuyển `hash(k) mod N` vs Vòng Băm Nhất quán

### Lớp 1 — Bài toán & Trực giác thực tế

Cách đơn giản nhất để ánh xạ `hash(k)` vào $N$ máy chủ là công thức quen thuộc: `shard = hash(k) % N`. Cách này chạy hoàn hảo miễn là $N$ **không bao giờ thay đổi**. Nhưng trong cụm sản xuất thật, ta phải thêm máy mới khi dung lượng tăng ($N \to N + 1$) hoặc thay máy hỏng ($N \to N - 1$). Ngay khoảnh khắc $N$ đổi từ $4$ thành $5$, hầu như toàn bộ phép chia lấy dư đều đổi kết quả — hàng chục Terabyte dữ liệu đồng loạt bị đánh dấu "nằm sai máy" và phải chạy ùn ùn qua mạng để chuyển nhà!

### Lớp 2 — Giải phẫu Toán học: Chứng minh `mod N` vs Vòng tròn $[0, 2^{32}-1]$

Xét hai số nguyên tố cùng nhau $N$ và $N+1$ (theo định lý Thặng dư Trung Hoa — Chinese Remainder Theorem, cặp `(x % N, x % (N+1))` chạy đều qua toàn bộ $N(N+1)$ cặp khả dĩ). Xác suất một khóa bất kỳ giữ nguyên đúng chỉ số cũ (`x % N == x % (N+1)`) chỉ xảy ra khi phần dư `x % (N*(N+1))` rơi vào nhóm nhỏ $< N$ — tức xác suất đứng yên chỉ là $\frac{N}{N(N+1)} = \frac{1}{N+1}$ (hoặc thậm chí còn thấp hơn tùy vị trí đồng dư). Tỷ lệ khóa **buộc phải di chuyển** khi thêm chỉ 1 nút vào cụm $N$ nút là:
$$P_{\text{moved}}(\text{mod } N \to N+1) \approx 1 - \frac{1}{N+1} = \frac{N}{N+1}$$
Với $N=4 \to 5$, có tới **$80\%$** dữ liệu phải di chuyển! Với $N=99 \to 100$, có tới **$99\%$** dữ liệu bị xáo trộn sạch! Trên cụm Redis hoặc Memcached đang nhận 1 triệu req/s, biến động này đồng nghĩa với 99% Cache Miss tức thì — một cơn bão đánh sập cơ sở dữ liệu phía sau (*Thundering Herd*).

Năm 1997, Karger et al. (MIT) phát minh ra **Consistent Hashing (Vòng Băm Nhất quán)** để giải quyết triệt để bài toán này:

:::concept Giải phẫu Vòng Băm Nhất quán (Consistent Hashing Ring)
1. **Không gian vòng tròn cố định $M$ (ví dụ $M = 2^{32}$, từ $0$ đến $4{,}294{,}967{,}295$, nối $2^{32}-1$ quay về $0$):** Không phụ thuộc vào $N$!
2. **Đặt máy chủ lên vòng:** Mỗi máy chủ $S_i$ được băm (qua SHA-1, Murmur3 hoặc MD5) thành một tọa độ góc $\text{pos}(S_i) = h(S_i) \bmod 2^{32}$ trên vòng tròn.
3. **Đặt khóa dữ liệu và quy tắc Sở hữu Theo chiều Kim đồng hồ:** Khóa $k$ được ánh xạ tới $\text{pos}(k) = h(k) \bmod 2^{32}$. Để tìm chủ nhân của $k$, ta **đi theo chiều kim đồng hồ** từ $\text{pos}(k)$ cho tới khi gặp **nút máy chủ đầu tiên** có $\text{pos}(S_i) \ge \text{pos}(k)$ (nếu vượt qua đỉnh vòng thì quấn vòng về nút có tọa độ nhỏ nhất).
4. **Tính chất Vàng khi Thêm/Xóa 1 Nút:** Khi thêm một nút mới $S_{\text{new}}$ vào vị trí $p$ giữa $S_{\text{prev}}$ và $S_{\text{next}}$, **chỉ duy nhất các khóa nằm trong cung $(S_{\text{prev}}, p]$** chuyển sang chủ mới $S_{\text{new}}$; toàn bộ $N-1$ cung còn lại không xê dịch một byte nào! Trung bình chỉ đúng **$\frac{1}{N+1}$** lượng dữ liệu di chuyển (giảm từ $99\%$ xuống $1\%$ khi $N=99 \to 100$).
:::

```text
MINH HỌA VÒNG BĂM NHẤT QUÁN [0 .. 2^32 - 1] KHI THÊM NÚT S_new
==========================================================================
                         0 / 2^32
                    . - - [ S0 @ 100 ] - - .
                 /                            \
         (Cung của S0)                   (Cung của S1)
               /                                \
     [ S2 @ 3.1B ]                       [ S1 @ 1.2B ]
               \                                /
                \        (Cung của S2)         /
                 ' - - [ *S_new @ 2.1B ] - - '
                            ▲
         Chỉ các khóa trong (1.2B, 2.1B] chuyển từ S2 -> S_new!
         Các khóa thuộc S0 và phần (2.1B, 3.1B] của S2 GIỮ NGUYÊN 100%!
```

Dưới đây là đoạn mã Python kiểm chứng độ dài cung và tỷ lệ khóa di chuyển chính xác trên không gian 32-bit:

```python
# consistent_ring_anatomy.py — Kiểm chứng phân bổ góc và lượng khóa di chuyển trên vòng 32-bit
import bisect
import hashlib

RING_SIZE = 1 << 32

def hash32(s: str) -> int:
    return int.from_bytes(hashlib.sha256(s.encode()).digest()[:4], "big")

def make_ring(nodes, vnodes=1):
    pts = []
    for n in nodes:
        for v in range(vnodes):
            pos = hash32(f"{n}#v{v}")
            pts.append((pos, n))
    pts.sort()
    return [p[0] for p in pts], [p[1] for p in pts]

def find_owner(positions, owners, key):
    h = hash32(key)
    idx = bisect.bisect_left(positions, h)
    return owners[0] if idx == len(positions) else owners[idx]

# Thử nghiệm với 10,000 keys khi mở rộng từ 4 nút -> 5 nút
keys = [f"order:{i}" for i in range(10000)]
for vnodes in (1, 64):
    p4, o4 = make_ring(["N0", "N1", "N2", "N3"], vnodes)
    p5, o5 = make_ring(["N0", "N1", "N2", "N3", "N4"], vnodes)
    moved = sum(1 for k in keys if find_owner(p4, o4, k) != find_owner(p5, o5, k))
    loads = {n: 0 for n in ["N0", "N1", "N2", "N3", "N4"]}
    for k in keys:
        loads[find_owner(p5, o5, k)] += 1
    print(f"vnodes={vnodes:2d} | moved={moved/len(keys)*100:5.2f}% | loads={loads}")
```

---

## 3. Virtual Nodes (vnodes) & Phương sai Phân phối Tải

### Lớp 1 — Bài toán & Trực giác thực tế

Ngay khi chạy thử kịch bản `vnodes = 1` ở đoạn mã trên, bạn sẽ chứng kiến một vấn đề nghiêm trọng của Consistent Hashing nguyên thủy: **độ dài các cung bị lệch cực kỳ ngẫu nhiên!** Với chỉ 4 hoặc 5 điểm ném lên vòng tròn $2^{32}$, rất dễ xảy ra tình trạng nút `N1` chiếm tới 45% chu vi vòng tròn còn `N3` chỉ chiếm 6% chu vi! Tệ hơn nữa: nếu `N1` chết đột ngột, **toàn bộ 45% tải của `N1` đổ ập xuống duy nhất 1 người hàng xóm kế bên theo chiều kim đồng hồ**, tạo ra hiệu ứng sụp đổ dây chuyền (*cascading overload*).

### Lớp 2 — Giải phẫu Cơ chế: Chia Nút Vật lý thành $K$ Nút Ảo (vnodes)

Giải pháp kinh điển trong Amazon Dynamo và Apache Cassandra là tách khái niệm máy chủ vật lý khỏi tọa độ vòng: thay vì đặt 1 điểm duy nhất cho máy `N0`, ta băm và rải **$K$ Nút Ảo (Virtual Nodes — vnodes)** cho mỗi máy vật lý: `N0#v0`, `N0#v1`, ..., `N0#v(K-1)`.

Toán học xác suất của khoảng cách ngẫu nhiên trên vòng đơn vị cho kết quả kỳ diệu:
1. **Độ lệch chuẩn tải thu hẹp theo $1/\sqrt{K}$:** Nếu mỗi nút vật lý giữ $K$ vnodes trong cụm $N$ máy ($N \cdot K$ điểm trên vòng), độ dài kỳ vọng mỗi cung là $\frac{1}{NK}$, tổng tải kỳ vọng của mỗi máy là $1/N$, và độ lệch chuẩn tương đối của phân phối tải giữa các nút giảm tỷ lệ nghịch với $\sqrt{K}$:
   $$\sigma_{\text{rel}} \approx \frac{1}{\sqrt{K}}$$
   - Với $K = 1$: sai lệch tải trung bình $\sim 100\%$ (nút to nhất gấp 4–10 lần nút nhỏ nhất!).
   - Với $K = 64$: $\sigma_{\text{rel}} \approx 1/\sqrt{64} = 12.5\%$.
   - Với $K = 256$: $\sigma_{\text{rel}} \approx 1/\sqrt{256} = 6.25\%$.
   (Trong thực tế còn kết hợp chọn ranh giới có kiểm soát hoặc *Bounded-Load Consistent Hashing* của Google để chặn cứng tải tối đa không vượt quá $(1+\epsilon)$ lần trung bình).
2. **Phân tán bán kính nổ khi sập nút:** Nếu `N1` có 128 vnodes rải xen kẽ trên khắp vòng tròn và bị chết, 128 cung nhỏ của `N1` sẽ được chuyển đều cho nhiều nút khác nhau trong cụm cùng gánh đỡ (mỗi nút chỉ nhận thêm vài % tải) và quá trình hồi phục dữ liệu diễn ra song song từ tất cả các nút thay vì nghẽn cổ chai ở 1 cặp máy.
3. **Hỗ trợ Phần cứng Không đồng nhất (Heterogeneous Nodes):** Máy chủ 64 vCPU / 8 TB NVMe được cấp $K = 256$ vnodes; máy cũ 16 vCPU / 2 TB NVMe chỉ cần cấp $K = 64$ vnodes!

#### Quy tắc Placement Cho $N_{\text{rep}}$ Bản sao Khác Rack / AZ
Khi kết hợp Consistent Hashing (Ch.03) với Sao chép $N_{\text{rep}} = 3$ bản sao (Ch.02): để tìm 3 bản sao cho khóa `k`, ta đi theo chiều kim đồng hồ trên vòng vnodes. **Cạm bẫy quan trọng:** Vì một máy vật lý sở hữu nhiều vnode liên tiếp có thể đứng cạnh nhau trên vòng, thuật toán tìm `preference list` **bắt buộc phải bỏ qua** các vnode thuộc về cùng một nút vật lý (và trong triển khai sản xuất multi-AZ, bỏ qua các vnode nằm cùng Rack hoặc cùng Availability Zone đã chọn) cho tới khi gom đủ $N_{\text{rep}}$ máy chủ vật lý độc lập ở các vùng lỗi tách biệt!

```text
TÌM 3 BẢN SAO KHÁC MÁY & KHÁC AZ TRÊN VÒNG VNODES
==========================================================================
Đi theo chiều kim đồng hồ từ hash(k):
  1. Gặp vnode [N2#v14 | AZ-B]  ---> CHỌN Bản sao #1 = N2 (ghi nhận AZ-B)
  2. Gặp vnode [N2#v89 | AZ-B]  ---> BỎ QUA! (Trùng nút vật lý N2)
  3. Gặp vnode [N4#v03 | AZ-B]  ---> BỎ QUA nếu bắt buộc khác AZ! (hoặc chỉ
                                     dùng khi hết AZ khác để chống mất 1 AZ)
  4. Gặp vnode [N1#v52 | AZ-A]  ---> CHỌN Bản sao #2 = N1 (AZ-A)
  5. Gặp vnode [N3#v19 | AZ-C]  ---> CHỌN Bản sao #3 = N3 (AZ-C)
=> Tập bản sao cho k = {N2 (AZ-B), N1 (AZ-A), N3 (AZ-C)}. Chịu sập cả 1 AZ!
```

### Lớp 3 — Đánh giá 2026 & Bounded-Load / Jump Consistent Hash

:::modern2026 Từ Vòng Băm Cổ điển đến Bounded-Load, Jump Hash & Multi-Raft Ranges | status=evolved
Đến năm 2026, kỹ nghệ phân tán có ba tiến hóa quan trọng vượt lên trên vòng vnodes ngẫu nhiên đời đầu:
- **Bounded-Load Consistent Hashing (Mirrokni / Google, 2017–2026):** Áp trần tải tối đa $c \cdot \lceil m/n \rceil$ (thường $c = 1.25$) cho mỗi máy chủ trong CDN/Load Balancer (Vimeo, HAProxy, Envoy Maglev): nếu nút đầu tiên trên vòng đã chạm trần, gói tin trượt tiếp sang nút kế trên vòng, giữ độ xáo trộn thấp mà triệt tiêu hoàn toàn điểm nóng.
- **Jump Consistent Hash (Lamping & Veach, Google):** Chỉ tốn **5 dòng mã C++, 0 byte RAM, $O(\ln N)$ CPU** và phân phối lệch $< 0.01\%$ — cực kỳ lý tưởng khi danh sách shard đánh số liên tục `0..N-1` không rút tùy ý ở giữa (không dùng được khi cần rút một nút bất kỳ ở giữa cụm).
- **Cassandra 4.0+/5.0 & Multi-Raft DBs:** Cassandra giảm mặc định `num_tokens` từ 256 xuống **16 vnodes** (với thuật toán phân bổ thông minh *allocate_tokens_for_keyspace*) vì 256 vnodes làm phình bảng metadata Gossip và tăng rủi ro mất dữ liệu khi mất đồng thời nhiều cặp nút (*copyset* nổ tổ hợp!). Trong khi đó các DB giao dịch hiện đại (TiKV, CockroachDB, YugabyteDB) chuyển hẳn sang **Range-based Multi-Raft**.
:::

---

## 4. Phân mảnh Chỉ mục Thứ cấp (Secondary Indexes: Local vs Global)

### Lớp 1 — Bài toán & Trực giác thực tế

Phân mảnh theo khóa chính (`user_id` hay `order_id`) rất đơn giản vì mỗi khóa chính chỉ rơi đúng vào 1 shard. Nhưng ứng dụng thực tế không chỉ tra theo ID! Người dùng sẽ lọc theo trạng thái đơn hàng, tìm xe theo màu sắc, hoặc tìm sản phẩm theo nhãn `tag = "laptop"`. Những truy vấn theo cột không phải khóa phân mảnh chính được gọi là **Secondary Index (Chỉ mục Thứ cấp)**. Khó khăn cốt lõi nằm ở chỗ: một giá trị phụ (ví dụ `color = "red"`) xuất hiện rải rác ở **hàng nghìn bản ghi nằm trên tất cả mọi shard**!

### Lớp 2 — Giải phẫu Cơ chế: Document-Partitioned (Local) vs Term-Partitioned (Global)

Có đúng hai kiến trúc tổ chức chỉ mục thứ cấp trên cụm phân mảnh, đối lập hoàn toàn về điểm nghẽn đọc và ghi:

| Tiêu chí Kỹ thuật | Local Index (Document-Partitioned) | Global Index (Term-Partitioned) |
| :--- | :--- | :--- |
| **Cách đặt Chỉ mục** | Mỗi Shard $i$ tự giữ một chỉ mục riêng chỉ lập danh mục cho các tài liệu **nằm bên trong Shard $i$**. | Chỉ mục cho toàn cụm được xây dựng tập trung logic rồi **tự phân mảnh theo giá trị từ khóa (`term`)** ra các Shard khác nhau (ví dụ `a–m` ở Index Shard 0, `n–z` ở Index Shard 1). |
| **Độ phức tạp Ghi / Sửa / Xóa** | **1 Shard duy nhất!** Viết bản ghi và cập nhật chỉ mục cục bộ trong 1 giao dịch ACID trên đúng 1 nút. Không cần giao tiếp liên shard. | **Đa Shard!** Một bản ghi mới chứa 3 tags `red`, `sedan`, `2026` phải bắn lệnh cập nhật tới tới **4 shard khác nhau** (1 data shard + 3 index shards). |
| **Độ phức tạp Đọc (`WHERE color='red'`)** | **Scatter-Gather (Hỏi toàn cụm $P$ shards)!** Nếu cụm có 64 shard, buộc phải gửi 64 truy vấn song song, gộp kết quả rồi mới trả về. | **1 Index Shard duy nhất!** Hỏi thẳng shard chứa term `"red"` để lấy danh sách `doc_ids`, rồi đi lấy tài liệu gốc (hoặc đọc trực tiếp nếu là Covering Index). |
| **Nhược điểm Sản xuất Lớn nhất** | **Khuếch đại Độ trễ Đuôi (Tail Latency Amplification):** Chỉ cần 1 trong 64 shard bị GC pause hay đĩa chậm $500\text{ ms}$, cả truy vấn của người dùng phải chờ đủ $500\text{ ms}$! | Cập nhật đồng bộ đa shard bằng 2PC rất chậm và dễ khóa; nếu cập nhật bất đồng bộ (*async*) thì đọc chỉ mục có thể thấy dữ liệu cũ nhẹ (*eventual consistency*). |
| **Hệ thống Đại diện** | MongoDB (local shard indexes), Elasticsearch, Cassandra secondary indexes, Riak Search. | DynamoDB **GSI** (Global Secondary Index — async), CockroachDB Global Indexes (via Raft+2PC), TiDB. |

```text
LOCAL (DOCUMENT-PARTITIONED) INDEX          GLOBAL (TERM-PARTITIONED) INDEX
======================================      ======================================
Query: color = "red"                        Query: color = "red"
  │                                           │
  ├──► Shard 0 [docs 0..N | idx_0("red")]     └──► Index Shard A [a..m] -> "red": [id1, id42]
  ├──► Shard 1 [docs ...  | idx_1("red")]     (Chỉ chạm 1 shard cho pha tìm ID; nhưng lúc GHI
  └──► Shard 2 [docs ...  | idx_2("red")]      doc mới vào Shard 2 phải cập nhật sang cả Shard A!)
  (Chạm TẤT CẢ shards -> dính p99 chậm nhất!)
```

### Lớp 3 — Đánh giá 2026 & Hướng Khắc phục Tail Latency

:::modern2026 Chiến lược Chỉ mục Phân tán Chuẩn 2026: Global Async (GSI) vs Distributed SQL | status=evolved
Trong thực tế thiết kế ứng dụng năm 2026:
1. Nếu dùng **NoSQL hiệu năng cao (DynamoDB, Cassandra)**, hãy tránh hoàn toàn *Scatter-Gather* ở luồng nóng người dùng cuối; hãy dùng **DynamoDB Global Secondary Index (GSI)** (cập nhật bất đồng bộ trong vài mili-giây sau lệnh ghi gốc để giữ tốc độ ghi không khóa) hoặc thiết kế *Partition-Key-prefixed queries* sao cho 99% truy vấn biết trước `partition_key`.
2. Nếu dùng **Distributed SQL (CockroachDB, TiDB, YugabyteDB)**, chỉ mục thứ cấp là **Global Index được bảo vệ bằng Multi-Raft + Distributed Transaction (Percolator/2PC)**, bảo đảm nhất quán mạnh không có độ trễ sao chép chỉ mục — nhưng cần định mức lưu lượng ghi hợp lý vì mỗi chỉ mục thứ cấp cộng thêm nhân tố khuếch đại ghi đa nút.
:::

---

## 5. Tái cân bằng (Rebalancing) & Định tuyến Yêu cầu (`ZooKeeper` / `etcd`)

### Lớp 1 — Bài toán & Trực giác thực tế

Khi cụm cần thêm 10 máy mới hoặc thay một máy chết, hệ thống phải thực hiện **Rebalancing** (tái cân bằng — chuyển bớt các mảnh dữ liệu từ máy cũ sang máy mới) mà không làm gián đoạn dịch vụ đang phục vụ. Song song đó, khi một gói tin từ client bay vào cụm, **làm thế nào client biết mảnh dữ liệu `key = "user:42"` vừa chuyển từ Máy 3 sang Máy 7?**

### Lớp 2 — Giải phẫu Cơ chế: 3 Chiến lược Rebalance & 3 Mô hình Routing

#### Ba Chiến lược Tái cân bằng Dữ liệu
1. **Số lượng Phân mảnh Cố định ($P \gg N$ — Fixed Partitions):** Ngay lúc khởi tạo cụm, chia không gian khóa thành một số lượng lớn cố định các phân mảnh logic (ví dụ **Redis Cluster dùng đúng $16{,}384$ hash slots**, Couchbase dùng 1024 vbuckets, Elasticsearch/Riak định sẵn số shards). Khi chỉ có 4 máy, mỗi máy cầm $4{,}096$ slots; khi thêm máy thứ 5, mỗi máy cũ chỉ việc bàn giao lại nguyên vẹn ~819 slots sang máy mới! Ranh giới khóa không bao giờ phải tính lại, chỉ chuyển quyền sở hữu từng cục nhỏ.
2. **Tách/Gộp Động theo Kích thước (Dynamic Range Splitting — TiKV / CockroachDB / HBase):** Bắt đầu với ít phân mảnh lớn; mỗi khi một dải dữ liệu vượt ngưỡng kích thước (ví dụ **64 MB trong CockroachDB**, **96 MB trong TiKV**), nút giữ dải đó tự động chẻ đôi (*split*) thành hai dải nhỏ hơn; nếu nhiều dải xóa dữ liệu còn quá nhỏ, hệ thống gộp (*merge*) lại. Kết hợp hoàn hảo với Key-Range Partitioning!
3. **Tỷ lệ theo Số nút (Proportional to Nodes — Cassandra vnodes):** Mỗi khi thêm máy mới, máy mới tự chọn ngẫu nhiên $K$ vị trí vnode mới để chẻ các cung có sẵn của các nút cũ.

**Cảnh báo Vận hành:** Tuyệt đối **không bật Auto-Rebalancing mù quáng không giới hạn tốc độ**! Nếu một nút bị GC pause $20\text{ giây}$ khiến cụm tưởng nút đó chết rồi lập tức khởi động chuyển hàng trăm GB dữ liệu sang nút khác, cơn bão băng thông mạng + đĩa sẽ kéo thêm các nút khác chậm theo và làm sập cả cụm! Mọi hệ thống 2026 đều áp dụng *grace period* (ví dụ 5–10 phút trước khi coi nút mất hẳn), *bandwidth throttling* (giới hạn MB/s copy nền), và xác nhận từ người vận hành đối với cụm lớn.

#### Ba Mô hình Định tuyến Yêu cầu (Request Routing / Service Discovery)

```text
MÔ HÌNH 1: ANY NODE + FORWARD      MÔ HÌNH 2: ROUTING TIER (PROXY)    MÔ HÌNH 3: SMART CLIENT
==============================     ==============================    =============================
Client -> Nút B (bất kỳ)           Client -> Partition-aware Proxy   Client (lưu sẵn Topology)
             │                                    │                            │
     (Biết k nằm ở Nút C)                 (Tra bảng định tuyến)         (Bắn thẳng 1 hop tới C!)
             ▼                                    ▼                            ▼
           Nút C                                Nút C                        Nút C
```

1. **Client gọi bất kỳ nút nào, nút đó tự Forward:** Đơn giản cho client (dùng DNS/Round-Robin bình thường), nhưng tốn thêm 1 hop mạng nội bộ khi bắn nhầm nút.
2. **Tầng Proxy nhận biết Phân mảnh (Partition-aware Routing Tier):** Proxy (như `Vitess VTGate`, `TiDB`, `Citus coordinator`, `Mongos`) giữ bảng định tuyến mới nhất trong RAM và chuyển thẳng tới shard đích.
3. **Client Thông minh (Smart Client):** Thư viện driver (như Redis Cluster client, Cassandra driver, Kafka producer) tự kết nối nhận sơ đồ phân mảnh mới nhất và gọi thẳng tới chủ nhân đích chỉ trong 1 hop — nếu sơ đồ trong cache của client bị cũ (vừa mới rebalance), shard nhận nhầm trả về mã chuyển hướng `MOVED <slot> <new_host:port>` (Redis) hoặc `NotLeader` (TiKV) để client làm mới cache.

**Xương sống Điều phối Metadata (`ZooKeeper` / `etcd` / `Consul`):**
Ai là người giữ "sự thật duy nhất" xem Shard nào đang nằm ở máy nào, và máy nào đang là Leader? Hệ thống không thể tự tin vào tin đồn bất đồng bộ cho bảng định tuyến cốt lõi, vì thế mọi cụm lớn đều neo vào một **dịch vụ điều phối đồng thuận mạnh (Consensus Coordination Service)** như **ZooKeeper** hoặc **etcd** (dùng thuật toán Raft ở Chương 4):
- Mỗi nút dữ liệu đăng ký **Ephemeral Node / Lease** (khóa sống ngắn hạn gắn heartbeat) vào `etcd`.
- Bộ điều phối cụm hoặc Proxy/Smart Client mở một kết nối **Watch (Long-polling / gRPC Watch stream)** theo dõi cây khóa cấu hình trong `etcd`; ngay giây phút một Shard dời nhà hoặc bầu xong Leader mới, `etcd` đẩy sự kiện cập nhật theo thứ tự tuyến tính tới toàn bộ tầng định tuyến.

### Lớp 3 — Đánh giá 2026 & Kiến trúc Multi-Raft Tự Động Phục hồi

:::modern2026 Kiến trúc Hội tụ Năm 2026: Dynamic Range + Multi-Raft (TiKV · CockroachDB · Spanner) | status=evolved
Nếu trước đây kỹ sư phải đau đầu chọn giữa *Hash Ring không quét dải được* và *Key-Range dính hotspot*, thì đến năm 2026 các cơ sở dữ liệu phân tán thế hệ mới (CockroachDB, TiKV, YugabyteDB, Google Spanner) đã hợp nhất cả hai bằng kiến trúc **Dynamic Range Multi-Raft**:
- Toàn bộ không gian khóa được sắp xếp theo thứ tự từ điển nhưng tự động tách thành hàng chục nghìn dải nhỏ 64–96 MB.
- Mỗi dải nhỏ 64 MB **tự tạo thành một nhóm Raft 3 hoặc 5 nút độc lập** (thường rải trên 3 Availability Zones).
- Khi một dải gặp điểm nóng truy cập (*load-based splitting* — tính năng chuẩn của TiKV/CockroachDB 2026), hệ thống tự động tách đôi dải nóng đó dù kích thước mới chỉ 5 MB và chuyển quyền **Raft Leader** của một nửa sang một nút máy chủ rảnh rỗi khác chỉ bằng một lệnh trao đổi tin nhắn nhẹ mà không cần copy lại dữ liệu vật lý ngay lập tức!
:::

Trong chương này, ta đã nhắc nhiều lần tới cụm từ **"nhóm Raft"**, **"bầu chọn Leader mới"**, và **"bỏ phiếu đồng thuận"**. Làm thế nào 3 hay 5 máy chủ tự thỏa thuận chọn đúng 1 Leader duy nhất và giữ mọi bản ghi y hệt nhau qua mọi sự cố mất điện, chia cắt mạng hay GC pause? **Chương 4** sẽ mở nắp hộp đen của thuật toán đồng thuận kinh điển **Raft & Paxos** để giải phẫu từng biến trạng thái và thông điệp RPC.
