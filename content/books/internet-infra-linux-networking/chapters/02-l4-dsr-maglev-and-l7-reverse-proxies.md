# Chương 2: Cân bằng tải L4 (DSR · Maglev) & Reverse Proxy L7 (Nginx · Envoy)

Ngay khi lưu lượng từ Internet đổ vào một trung tâm dữ liệu PoP qua cửa ngõ BGP Anycast, bạn lập tức đụng phải một bài toán quy mô vật lý: một máy chủ đơn lẻ dù mạnh tới đâu cũng có trần băng thông card mạng (25–100 Gbps), giới hạn số bộ mô tả socket mở và giới hạn sức mạnh CPU để giải mã TLS. Bạn buộc phải đặt **hàng chục đến hàng trăm máy chủ** phía sau một địa chỉ VIP công cộng (`198.51.100.10:443`). Nhưng hệ thống không bao giờ cho phép dùng trực tiếp một Reverse Proxy L7 đơn lẻ ở ngoài cùng để gánh toàn bộ tải.

Thay vào đó, mọi hạ tầng lưu lượng lớn đều tách đôi thành **hai tầng phối hợp**: tầng trước là **Cân bằng tải Lớp 4 (L4 Load Balancer)** không trạng thái hoặc trạng thái nhẹ dùng **DSR (Direct Server Return)** và **Google Maglev** để rải hàng triệu gói/giây với chi phí tối thiểu; tầng sau là đội quân **Reverse Proxy Lớp 7 (Nginx / Envoy)** thực hiện chấm dứt TLS, định tuyến HTTP/gRPC, giới hạn tốc độ và bảo vệ mạch dịch vụ backend.

---

## 1. Cân bằng tải L4: L4 NAT Đối xứng vs Direct Server Return (DSR)

### Lớp 1 — Bài toán & Trực giác thực tế

Hãy hình dung bạn vận hành một dịch vụ phát video hoặc tải tệp lớn: mỗi yêu cầu từ người dùng gửi vào chỉ nặng **200 byte** (`GET /video/chunk42.ts`), nhưng phản hồi trả ra lại nặng **4 MB** (tỷ lệ băng thông đi ra / đi vào là **20.000 : 1**).

Nếu bạn cấu hình bộ cân bằng tải L4 theo kiểu **L4 NAT hai chiều (Symmetric L4 NAT / LVS-NAT)**:
1. Bộ cân bằng tải nhận gói vào (`Src: ClientIP -> Dst: VIP`), viết lại địa chỉ đích thành `BackendIP` (**DNAT**) và đồng thời sửa hoặc theo dõi bảng kết nối (**`conntrack`**).
2. Khi máy chủ Backend xử lý xong `4 MB` dữ liệu, nó buộc phải gửi toàn bộ `4 MB` đó **quay ngược lại qua bộ cân bằng tải** để bộ cân bằng tải đổi địa chỉ nguồn từ `BackendIP` về lại `VIP` (**SNAT**) trước khi trả về cho Client.
3. Kết quả: **100 bộ cân bằng tải cũng có thể sập băng thông chỉ vì phải cõng hộ 4 MB chiều ra**, dù thực chất chúng không hề chạm vào nội dung dữ liệu!

**Direct Server Return (DSR)** giải quyết triệt để nút thắt này bằng **định tuyến bất đối xứng (Asymmetric Routing)**: bộ cân bằng tải L4 **chỉ xử lý chiều đi vào (200 byte)**, còn toàn bộ `4 MB` phản hồi đi ra **chạy thẳng từ card mạng của máy chủ Backend qua Router về thẳng Client**, bỏ qua hoàn toàn bộ cân bằng tải!

### Lớp 2 — Giải phẫu Cơ chế: L2 MAC Rewrite vs IP-in-IP / GRE Encapsulation

Làm thế nào máy chủ Backend có thể tự gửi gói trả lời thẳng cho Client mà Client vẫn tin gói tin đến từ `VIP (198.51.100.10)` chứ không vứt bỏ vì thấy địa chỉ IP lạ? Điều kiện tiên quyết của DSR là **mỗi máy chủ Backend phải tự cấu hình địa chỉ `VIP` lên giao diện `lo` (loopback) của mình** — nhưng bắt buộc phải vô hiệu hóa phản hồi ARP cho VIP đó để không gây xung đột IP trong mạng LAN (`ARP Flux`):

```bash
# Cấu hình bắt buộc trên MỌI máy chủ Backend Linux khi tham gia L4 DSR:
sudo ip addr add 198.51.100.10/32 dev lo

# Chống ARP Flux / ARP Spoofing (tránh Backend tự trả lời ARP cho VIP thay vì L4 LB):
sudo sysctl -w net.ipv4.conf.all.arp_ignore=1
sudo sysctl -w net.ipv4.conf.all.arp_announce=2
sudo sysctl -w net.ipv4.conf.lo.arp_ignore=1
sudo sysctl -w net.ipv4.conf.lo.arp_announce=2
```

Vì `arp_ignore=1` chỉ trả lời ARP nếu IP đích nằm trên chính card mạng vật lý nhận gói (`eth0`), còn VIP nằm trên `lo`, chỉ có **L4 Load Balancer** mới trả lời ARP cho `198.51.100.10` (hoặc BGP ECMP trỏ tuyến `/32` về cụm L4 LB). Khi gói tin đi vào L4 LB, có **2 cách triển khai chuyển tiếp DSR** tùy thuộc vào khoảng cách mạng giữa L4 LB và Backend:

```text
================================================================================
PHƯƠNG ÁN A: L2 DSR (MAC Rewrite — LVS-DR) — Yêu cầu chung VLAN / L2 Subnet
================================================================================
[Client] ──(SrcIP: 203.0.113.45, DstIP: 198.51.100.10, DstMAC: MAC_LB)──▶ [L4 LB]
  │                                                                         │
  │   L4 LB KHÔNG sửa IP! Chỉ thay DstMAC = MAC_Backend2 & gửi ra Switch   │
  │                                                                         ▼
  │         [Backend 2] (eth0: 10.0.1.11, lo: 198.51.100.10/32)
  │            Nhận gói vì DstMAC == MAC_Backend2 & thấy DstIP VIP trên lo!
  │            Tạo phản hồi: SrcIP = 198.51.100.10 (VIP), DstIP = 203.0.113.45
  ▲            │
  └────────────┴──────(Qua Default Gateway Router đi thẳng về Client!)──────────

================================================================================
PHƯƠNG ÁN B: L3 DSR (IP-in-IP / GRE Tunneling) — Xuyên mọi L3 Subnet / Rack
================================================================================
[Client] ──(Inner: 203.0.113.45 -> 198.51.100.10)──▶ [L4 LB (10.10.1.5)]
                                                         │
     Bọc thêm 20B IPv4 Header (Proto=4 IPIP) hoặc GRE:   │
     Outer: 10.10.1.5 -> 10.10.2.12 (Backend IP)         │
     Inner: 203.0.113.45 -> 198.51.100.10 (Giữ nguyên!)  ▼
                                                    [Backend (tunl0 decapsulate)]
                                                     Bóc vỏ 20B -> thấy VIP trên lo
                                                     Trả thẳng Router -> Client!
```

So sánh hai biến thể DSR trong vận hành thực tế:
- **L2 DSR (MAC Rewrite):** Không tốn thêm bất kỳ byte header nào nên không ảnh hưởng MTU (`1500 byte` nguyên vẹn). Tuy nhiên nhược điểm chí mạng là **L4 LB và toàn bộ Backend phải nằm chung một miền quảng bá L2 (VLAN/Subnet)** — điều cực kỳ khó mở rộng trong kiến trúc mạng trung tâm dữ liệu hiện đại vốn chia nhỏ từng rack theo L3 Leaf-Spine Clos Network.
- **L3 DSR (IP-in-IP / GRE / GENEVE):** L4 LB bọc gói IP gốc vào bên trong một gói IPv4 mới gửi tới địa chỉ IP thật của Backend xuyên qua hàng chục router L3 khác nhau. Chi phí đổi lại là **overhead bọc vỏ** (`20 byte` cho IP-in-IP `ipproto=4`, hoặc `24 byte` cho GRE tối giản). Nếu gói vào từ Client đã chạm trần **MTU `1500 byte`**, việc bọc thêm `20 byte` lên `1520 byte` có thể làm gói bị rơi âm thầm trên đường tới Backend nếu switch nội bộ không bật **Jumbo Frames (`MTU >= 1520` hoặc `9000`)** hoặc không chạy **TCP MSS Clamping (`1440 byte` thay vì `1460 byte`)** tại biên!

| Thuộc tính | L4 Symmetric NAT | L4 L2 DSR (MAC Rewrite) | L4 L3 DSR (IP-in-IP / GRE) |
| :--- | :--- | :--- | :--- |
| **Lưu lượng qua LB** | Cả chiều vào và chiều ra | Chỉ chiều vào (Ingress) | Chỉ chiều vào (Ingress) |
| **Yêu cầu Topo mạng** | Linh hoạt xuyên L3 | Bắt buộc **chung L2 Subnet** | Linh hoạt **xuyên L3 / Đa Rack** |
| **Overhead & MTU** | 0 byte (nhưng tốn `conntrack`) | 0 byte (`MTU 1500` nguyên vẹn) | `+20B` (IPIP) / `+24B+` (GRE) — cần Jumbo MTU hoặc giảm MSS |
| **Ẩn thông tin Client IP** | Cần Proxy Protocol hoặc mất Client IP nếu SNAT | Giữ nguyên 100% `SrcIP` gốc của Client | Giữ nguyên 100% `SrcIP` gốc của Client |

### Lớp 3 — Đánh giá 2026 & Trade-offs: XDP DSR (Katran / Cilium) & Rào cản Cloud

Trong năm **2026**, L4 DSR không còn chạy bằng nhân Linux `IPVS` truyền thống mà được viết lại bằng **eBPF/XDP** (tiêu biểu là **Meta Katran** dùng IPIP/GUE encapsulation và **Cilium eBPF DSR** dùng GENEVE/IP-Option). Nhờ thực thi `XDP_TX` ngay ở tầng driver card mạng (ta sẽ mổ xẻ ở Chương 5), một máy chủ x86 phổ thông có thể định tuyến L4 DSR đạt **>10–25 triệu gói/giây** trên mỗi card 100GbE. Tuy nhiên, **bẫy trade-off lớn nhất của DSR** nằm ở môi trường Public Cloud (AWS/GCP/Azure): hầu hết VPC SDN mặc định áp dụng **Source/Destination IP Anti-Spoofing** — nếu máy ảo Backend tự gửi ra một gói tin mang địa chỉ nguồn là `VIP` (khác IP gán trên ENI của VM), lớp ảo hóa SDN của Cloud sẽ vứt bỏ gói tin ngay lập tức trừ khi bạn tắt kiểm tra nguồn/đích hoặc dùng dịch vụ GWLB (Gateway Load Balancer) chuyên dụng.

---

## 2. Consistent Hashing & Bảng Hoán vị $O(1)$ Google Maglev

### Lớp 1 — Bài toán & Trực giác thực tế

Quay lại bài toán từ Chương 1: phía sau lớp router ECMP của trung tâm dữ liệu là một cụm $K$ máy chủ L4 Load Balancer độc lập không chia sẻ RAM trạng thái TCP với nhau (stateless L4 forwarding). Nếu sử dụng thuật toán chia tải đơn giản:
$$\text{backend} = \text{Hash}(\text{5-tuple}) \bmod N$$

Khi bạn có $N = 3$ máy chủ backend và một máy bị hỏng còn $N = 2$, phép chia lấy dư $\bmod\ 3 \to \bmod\ 2$ làm **khoảng 66,7% đến 85% tổng số kết nối TCP đang chạy bị băm sang một máy chủ mới**. Máy mới không có trạng thái kết nối đó sẽ lập tức trả về **`TCP RST`** đánh sập hàng loạt phiên người dùng!

**Consistent Hashing (Băm Nhất quán)** ra đời để thu hẹp tỷ lệ gián đoạn về mức tối ưu lý thuyết **$1/N$** (chỉ những kết nối từng đi vào máy chết mới bị đổi chỗ, còn lại giữ nguyên). Tuy nhiên, vòng băm **Consistent Hash Ring** truyền thống (như dùng trong Memcached hoặc Ketama) gặp hai vấn đề lớn khi áp dụng ở tốc độ hàng triệu gói/giây của L4 LB:
1. **Chi phí tra cứu $O(\log V)$:** Phải tìm kiếm nhị phân trên mảng hàng trăm/nghìn *virtual nodes* (`vnodes`), gây nhiều lần truy cập cache miss vào RAM ở tốc độ dây.
2. **Độ lệch phân bố (Load Imbalance):** Nếu số `vnodes` ít, một máy chủ có thể nhận gấp 2–3 lần tải so với máy khác; muốn đều hơn lại phải tăng mạnh số `vnodes`, khiến bảng tra cứu phình to vượt khỏi CPU L1/L2 Cache.

Năm 2016, Google công bố hệ thống cân bằng tải phần mềm **Maglev** kèm thuật toán **Maglev Hashing**: đạt đồng thời **tra cứu $O(1)$ chỉ bằng 1 phép truy cập mảng**, **phân tải gần như đồng đều tuyệt đối** và **giảm thiểu tối đa xáo trộn khi backend chết hoặc thêm mới**.

### Lớp 2 — Giải phẫu Cơ chế: Thuật toán Lập Bảng Hoán vị Google Maglev

:::concept Giải phẫu Thuật toán Bảng Hoán vị Google Maglev (O(1) Lookup)
Thay vì đặt các backend lên một vòng tròn rồi đi tìm nhị phân, **Maglev** dựng sẵn một **bảng tra cứu phẳng `lookup[0 .. M-1]`** có kích thước là một **số nguyên tố $M$** (trong thực tế Google chọn $M = 65537$, lớn hơn rất nhiều so với số backend $N$, sao cho mảng vừa khít L2 Cache của CPU).
Khi gói tin đi vào, L4 LB chỉ tính 1 phép duy nhất:
$$\text{backend\_id} = \text{lookup}\big[\text{Hash}(\text{5-tuple}) \bmod M\big]$$

Cách điền đầy bảng `lookup` kích thước $M$ diễn ra theo **trò chơi "chọn chỗ lần lượt theo danh sách ưa thích"**:
1. Với mỗi backend $b_i \in \{0, \dots, N-1\}$, tính hai giá trị băm độc lập để tạo ra bước nhảy tuyến tính trong trường số nguyên tố $\mathbb{Z}_M$:
   $$\text{offset}_i = h_1(b_i) \bmod M, \qquad \text{skip}_i = \big(h_2(b_i) \bmod (M - 1)\big) + 1$$
2. Do $M$ là số nguyên tố và $1 \le \text{skip}_i \le M - 1$, dãy:
   $$\text{perm}_i[j] = (\text{offset}_i + j \cdot \text{skip}_i) \bmod M \quad (j = 0, \dots, M-1)$$
   chắc chắn là một **hoán vị đầy đủ** chứa trọn vẹn mọi chỉ số từ $0$ đến $M-1$ không trùng lặp!
3. Các backend thay phiên nhau theo vòng (`round-robin` $i = 0, 1, \dots, N-1$): đến lượt backend $i$, nó dò theo `perm_i` lấy ô trống đầu tiên chưa bị ai chiếm trong `lookup`, điền tên mình vào ô đó, rồi nhường lượt cho backend tiếp theo. Vòng lặp dừng khi tất cả $M$ ô đều đã có chủ!
:::

Vì mọi backend có số lượt điền như nhau, mỗi backend chắc chắn nhận đúng $\lfloor M/N \rfloor$ hoặc $\lceil M/N \rceil$ ô — **độ chênh lệch tải tối đa chỉ đúng 1 ô trên toàn bộ bảng!** Còn khi một backend $b_k$ chết và ta dựng lại bảng từ danh sách còn lại, thứ tự ưu tiên `perm_i` của các backend sống vẫn hoàn toàn không đổi, nên đại đa số các ô từng thuộc về backend sống vẫn do chính chúng giành lại được.

Dưới đây là mã nguồn Python hoàn chỉnh (bám sát nguyên bản bài báo Maglev NSDI'16) giúp bạn tự chạy và đo thực nghiệm tỷ lệ xáo trộn giữa **Maglev ($M=65537$)** và **Modulo Hash (`hash % N`)** khi 1 trong 10 backend gặp sự cố:

```python
import hashlib

def maglev_hash_pair(name: str, M: int) -> tuple[int, int]:
    d1 = hashlib.sha256(f"h1:{name}".encode()).digest()
    d2 = hashlib.sha256(f"h2:{name}".encode()).digest()
    offset = int.from_bytes(d1[:8], "little") % M
    skip = (int.from_bytes(d2[:8], "little") % (M - 1)) + 1
    return offset, skip

def build_maglev_table(backends: list[str], M: int = 65537) -> list[str]:
    N = len(backends)
    perms = []
    for b in backends:
        off, skip = maglev_hash_pair(b, M)
        perms.append((off, skip))

    next_idx = [0] * N
    lookup = [-1] * M
    filled = 0

    while filled < M:
        for i in range(N):
            off, skip = perms[i]
            # Tìm ô trống tiếp theo trong dãy hoán vị của backend i
            c = (off + next_idx[i] * skip) % M
            while lookup[c] != -1:
                next_idx[i] += 1
                c = (off + next_idx[i] * skip) % M
            lookup[c] = i
            next_idx[i] += 1
            filled += 1
            if filled == M:
                break

    return [backends[idx] for idx in lookup]

# Kiểm chứng thực tế: 10 backend -> chết 1 backend (còn 9)
M = 65537
nodes_before = [f"envoy-{i:02d}" for i in range(10)]
nodes_after = [n for n in nodes_before if n != "envoy-04"]

tbl_before = build_maglev_table(nodes_before, M)
tbl_after = build_maglev_table(nodes_after, M)

# Đo tỷ lệ xáo trộn trên 10.000 luồng 5-tuple ngẫu nhiên (không tính các luồng vốn trỏ vào envoy-04)
surviving_flows = 0
maglev_remapped = 0
modulo_remapped = 0

for flow_id in range(10000):
    h = int.from_bytes(hashlib.blake2b(f"flow-{flow_id}".encode(), digest_size=8).digest(), "little")
    old_m = tbl_before[h % M]
    new_m = tbl_after[h % M]
    old_mod = nodes_before[h % len(nodes_before)]
    new_mod = nodes_after[h % len(nodes_after)]
    if old_m != "envoy-04":
        surviving_flows += 1
        if old_m != new_m:
            maglev_remapped += 1
    if old_mod != "envoy-04" and old_mod != new_mod:
        modulo_remapped += 1

print(f"Maglev surviving-flow disruption: {maglev_remapped}/{surviving_flows} ({maglev_remapped/surviving_flows:.2%})")
print(f"Modulo (hash % N) disruption:     {modulo_remapped}/9000 ({modulo_remapped/9000:.2%})")
```

Khi chạy đoạn mã trên, bạn sẽ thấy một kết quả kinh ngạc: **Modulo Hash** làm hỏng gần **88–90%** các kết nối vẫn còn backend sống sót, trong khi **Maglev** giữ được gần như toàn bộ (tỷ lệ xáo trộn thêm trên các nút sống chỉ rơi vào khoảng **1–5%** tùy thuộc độ đầy, tổng thay đổi toàn bảng sát ngưỡng tối ưu lý thuyết $1/N = 10\%$!).

> **Lưu ý về độ phức tạp lập bảng:** Khi $N$ rất lớn (hàng trăm backend) và một vài nút hỏng cùng lúc, việc tính lại toàn bộ bảng $M=65537$ mất khoảng `1–3 ms` trong user-space rồi hoán đổi con trỏ bảng nguyên tử (hoặc cập nhật `BPF_MAP_TYPE_ARRAY` trong XDP). Ngay cả trong khoảng vài giây có một nút LB chưa kịp cập nhật bảng so với nút khác, sự phối hợp giữa nhiều L4 LB chạy cùng hàm băm chuẩn Maglev đảm bảo **bất kỳ L4 LB nào nhận gói thuộc cùng 5-tuple đều đẩy về đúng một Backend duy nhất**!

### Lớp 3 — Đánh giá 2026 & Trade-offs: Maglev + Conntrack Cục bộ

Mặc dù Maglev giảm mạnh tỷ lệ xáo trộn, vẫn còn khoảng 1–5% luồng sống sót có thể bị chuyển sang backend khác khi có nút mới gia nhập cụm (làm các ô trong bảng dịch chuyển). Để đạt **0% xáo trộn cho các kết nối đang mở**, các hệ thống L4 LB sản xuất năm **2026** (như **Meta Katran** hoặc **Cilium Maglev DSR**) kết hợp thêm **Local Connection Cache (LRU Map)** ngay trên mỗi L4 LB:
- Khi gói `TCP SYN` mở kết nối mới đi qua, L4 LB tra bảng **Maglev**, lưu cặp `(5-tuple -> backend_id)` vào **eBPF LRU Hash Map** cục bộ.
- Các gói dữ liệu tiếp theo của kết nối đó tra LRU Map trước (với điều kiện backend cũ vẫn còn khỏe mạnh!), nên dù cụm vừa tự động thêm 5 máy chủ mới làm đổi bảng Maglev, các kết nối đang truyền tệp cũ vẫn đi êm ru về đúng backend ban đầu!

---

## 3. Reverse Proxy L7: Nginx Event-Driven Workers vs Envoy xDS Control Plane

### Lớp 1 — Bài toán & Trực giác thực tế

Tới được lớp Reverse Proxy L7 (như **Nginx** hoặc **Envoy**), nhiệm vụ không còn là đẩy gói IP thô nữa. Tầng L7 cần đọc sâu vào giao thức ứng dụng: giải mã **HTTPS (TLS 1.3)**, định tuyến theo đường dẫn URL (`/v1/payments` sang cụm thanh toán, `/static` sang cache), cân bằng tải ở **tầng từng HTTP Request / gRPC Stream** (thay vì kẹt 1 kết nối TCP dài hơi vào mãi 1 backend qua HTTP/2 Multiplexing!), nén gzip/brotli, kiểm tra JWT và bảo vệ dịch vụ phía sau khỏi quá tải.

### Lớp 2 — Giải phẫu Cơ chế: Kiến trúc Xử lý L7, TLS Termination & Connection Pooling

Sự khác biệt căn bản giữa **L4 LB** và **L7 Reverse Proxy** nằm ở mô hình **Hai Kết nối Độc lập (Dual-Socket Termination)**:

```text
[Client] ══════(1. TCP + TLS 1.3 / HTTP2 / HTTP3)══════▶ [L7 Reverse Proxy (Nginx / Envoy)]
               (Handshake chấm dứt ngay tại đây)               │
                                                                 │ Đọc HTTP Method/Path/Headers
                                                                 │ Áp dụng Token Bucket + Circuit Breaker
                                                                 ▼
[Backend App] ◄══════(2. Upstream Connection Pool — TCP/HTTP1.1 hoặc HTTP2/mTLS Nóng sẵn)══════╝
```

Nhờ tách đôi hai kết nối tại Proxy, chúng ta thu được ba vũ khí hiệu năng và an toàn khổng lồ:
1. **TLS Termination tại Biên:** Máy chủ Backend viết bằng Python, Go hay Java không còn phải đốt CPU thực hiện bắt tay **ECDHE / X25519 / RSA** hay quản lý chứng chỉ công cộng Let's Encrypt. Toàn bộ mật mã nặng nhọc tập trung ở đội quân Proxy L7 tối ưu phần cứng (`AES-NI` / `BoringSSL` / `OpenSSL 3.x`), có thể bật **TLS Session Resumption (Session Tickets)** và **OCSP Stapling** đồng bộ trên cả cụm.
2. **Upstream Connection Pooling (Tái sử dụng Kết nối Nóng):** Thay vì mỗi yêu cầu của người dùng lại bắt Backend mở mới một kết nối TCP (`+1 RTT`, cấp phát bộ nhớ socket mới, khởi đầu lại TCP Slow Start `cwnd=10`), Envoy/Nginx giữ sẵn một bể kết nối TCP/HTTP2 mở liên tục tới từng Backend. Yêu cầu từ 10.000 người dùng khác nhau đi vào Proxy có thể được ghép kênh (**multiplexed**) qua đúng **50 kết nối nóng** tới Backend với **`cwnd` đã mở rộng tối đa**.
3. **L7 Per-Request Load Balancing:** Nếu dùng L4 LB cho **gRPC trên HTTP/2**, vì HTTP/2 dồn hàng nghìn RPC vào **một kết nối TCP duy nhất**, L4 LB sẽ đẩy 100% tải của một client vào duy nhất 1 pod Backend! Chỉ có L7 Proxy mới tách được từng khung HTTP/2 `HEADERS`/`DATA` để rải đều từng request gRPC sang nhiều pod khác nhau.

Đi sâu vào kiến trúc bên trong của hai đại diện tiêu biểu là **Nginx** và **Envoy**:

| Chiều So sánh Kiến trúc | Nginx (Event-Driven Multi-Process) | Envoy Proxy (Thread-Per-Core + xDS) |
| :--- | :--- | :--- |
| **Mô hình Đa luồng / Tiến trình** | **1 Master Process + N Worker Processes** đơn luồng (dùng `epoll` / `kqueue`), chia sẻ bộ nhớ qua *shared memory zones* có khóa lock khi cần. | **1 Main Thread + N Worker Threads** (mỗi nhân CPU 1 thread `libevent` riêng), theo triết lý **Thread-Local Storage hoàn toàn không khóa (Lock-free)** trên đường dữ liệu. |
| **Cách tải Cấu hình Mới** | Đọc tệp `nginx.conf` tĩnh; mỗi lần đổi danh sách Pod Kubernetes phải phát tín hiệu `SIGHUP` sinh bộ worker mới và để worker cũ drain (gây giật tải khi pod đổi liên tục!). | **xDS API động qua gRPC (`LDS`, `RDS`, `CDS`, `EDS`, `SDS`)**: cập nhật hàng nghìn endpoint backend, route, chứng chỉ mTLS **trong vài mili-giây không reload tiến trình**. |
| **Hỗ trợ gRPC / HTTP/2 / HTTP/3** | Tốt ở chiều client, nhưng Upstream HTTP/2 & gRPC routing/observability kém linh hoạt hơn Envoy. | Hỗ trợ hạng nhất từ thiết kế gốc (HTTP/1.1 ↔ HTTP/2 ↔ gRPC ↔ HTTP/3 QUIC, shadow mirroring, canary traffic splitting). |
| **Khả năng mở rộng (Extensibility)** | C modules (phải biên dịch lại), Lua/OpenResty, NJS. | L7 Filter Chain bằng C++, WebAssembly (**Proxy-Wasm**), hoặc `ext_proc` gRPC. |

Dưới đây là cấu hình **Envoy Proxy** minh họa trực tiếp luồng nhận kết nối TLS, tra cứu Route, giới hạn tốc độ cục bộ, bật Connection Pool và bảo vệ mạch Backend:

```yaml
static_resources:
  listeners:
  - name: https_ingress
    address:
      socket_address: { address: 0.0.0.0, port_value: 443 }
    filter_chains:
    - transport_socket:
        name: envoy.transport_sockets.tls
        typed_config:
          "@type": type.googleapis.com/envoy.extensions.transport_sockets.tls.v3.DownstreamTlsContext
          common_tls_context:
            tls_certificates:
            - certificate_chain: { filename: "/etc/certs/fullchain.pem" }
              private_key: { filename: "/etc/certs/privkey.pem" }
      filters:
      - name: envoy.filters.network.http_connection_manager
        typed_config:
          "@type": type.googleapis.com/envoy.extensions.filters.network.http_connection_manager.v3.HttpConnectionManager
          stat_prefix: ingress_http
          route_config:
            name: api_routes
            virtual_hosts:
            - name: api_host
              domains: ["api.example.com"]
              routes:
              - match: { prefix: "/api/orders" }
                route:
                  cluster: orders_service
                  timeout: 2.5s
                  retry_policy:
                    retry_on: "5xx,connect-failure,reset"
                    num_retries: 2
          http_filters:
          - name: envoy.filters.http.local_ratelimit
            typed_config:
              "@type": type.googleapis.com/envoy.extensions.filters.http.local_ratelimit.v3.LocalRateLimit
              stat_prefix: http_local_rate_limiter
              token_bucket:
                max_tokens: 500
                tokens_per_fill: 200
                fill_interval: 1s
          - name: envoy.filters.http.router
            typed_config:
              "@type": type.googleapis.com/envoy.extensions.filters.http.router.v3.Router

  clusters:
  - name: orders_service
    type: STRICT_DNS
    lb_policy: LEAST_REQUEST   # Chọn pod có ít request đang xử lý nhất (Power of Two Choices)
    circuit_breakers:
      thresholds:
      - priority: DEFAULT
        max_connections: 1024
        max_pending_requests: 512
        max_requests: 2048
        max_retries: 32        # Chặn Retry Storm!
    outlier_detection:
      consecutive_5xx: 5
      interval: 10s
      base_ejection_time: 30s
      max_ejection_percent: 50 # Luôn giữ lại tối thiểu 50% pod (Panic Threshold!)
```

### Lớp 3 — Cơ chế Chống Sập Dây Chuyền: Token Bucket, Circuit Breaker & Outlier Detection

Hãy chú ý hai tham số bảo vệ cực kỳ tinh tế trong đoạn YAML Envoy ở trên (giúp kết nối nguyên lý hệ thống phân tán với tầng Proxy L7):
1. **Token Bucket Rate Limiting:** Thùng chứa tối đa `max_tokens = 500` thẻ bài, được bơm thêm `200` thẻ mỗi giây (`fill_interval: 1s`). Nhờ dung lượng dự trữ `500`, một người dùng gửi dồn `300` yêu cầu trong `100 ms` đầu tiên (burst hợp pháp khi tải trang web) vẫn đi qua trót lọt, nhưng nếu duy trì tốc độ `>200 req/s` kéo dài, thùng cạn thẻ và Envoy trả ngay `HTTP 429 Too Many Requests` mà không lãng phí một chu kỳ CPU nào của Backend.
2. **Circuit Breaker (`max_pending_requests`, `max_retries`) + Outlier Detection (Passive Health Check):**
   - Trong `circuit_breakers`, **`max_retries: 32`** ngăn **Retry Storm**: khi Backend bắt đầu chậm lại, nếu hàng nghìn request đồng loạt retry `2` lần, lưu lượng dội vào Backend lập tức tăng gấp 3 lần và giết chết toàn cụm! Giới hạn ngân sách retry giữ tải ở mức an toàn.
   - **`outlier_detection`** hoạt động như **Circuit Breaker theo từng cá thể Pod (Per-Host Circuit Breaking)**: nếu một pod `10.10.2.15` trả về `5` lỗi `5xx` liên tiếp (`consecutive_5xx: 5`) trong khi các pod khác bình thường, Envoy tự động **loại bỏ tạm thời (eject)** pod đó khỏi pool trong `30s` (lần tiếp theo tăng dần `60s`, `90s`), không cần chờ tới chu kỳ Active Health Check tiếp theo. Đặc biệt cờ **`max_ejection_percent: 50`** tạo thành **Panic Threshold**: nếu quá nửa số pod trong cụm đồng loạt báo lỗi (ví dụ do lỗi DB chung chứ không phải hỏng 1 máy), Envoy ngừng eject để không tự tay xóa sạch toàn bộ cụm máy chủ!

:::modern2026 Hạ tầng Reverse Proxy Năm 2026: Kubernetes Gateway API, Pingora (Rust) & HTTP/3 QUIC | status=evolved
Hai xu hướng lớn định hình tầng Proxy L7 vào năm **2026**:
1. **Kubernetes Gateway API thay thế Ingress:** Chuẩn Ingress cũ quá nghèo nàn (buộc phải nhồi hàng chục `annotations` độc quyền của `ingress-nginx`, vốn đã bước vào giai đoạn bảo trì ngừng phát triển tính năng mới để nhường sân cho Gateway API). Gateway API tách rạch ròi vai trò `GatewayClass` / `Gateway` (hạ tầng) khỏi `HTTPRoute` / `GRPCRoute` (ứng dụng), với **Envoy Gateway** và **Cilium Gateway** làm mặt phẳng dữ liệu chuẩn xDS/eBPF.
2. **An toàn Bộ nhớ & Đa luồng Thống nhất (Rust Pingora / River):** Bên cạnh Envoy (C++), ngành công nghiệp năm 2026 chứng kiến làn sóng các Proxy L7 viết bằng **Rust** (tiêu biểu là **Cloudflare Pingora** xử lý hơn 40 triệu request/giây) thay thế Nginx C để loại bỏ các lỗ hổng tràn bộ đệm / Use-After-Free (CVE-202x trong bộ phân tích HTTP/C) trong khi chia sẻ chung không gian bộ nhớ giữa các luồng (multi-threaded work-stealing) thay vì chia cắt cache theo từng tiến trình độc lập như Nginx.
:::

---

Gói tin từ người dùng đi qua BGP Anycast, L4 Maglev DSR và L7 Reverse Proxy Envoy đã tới được máy chủ dịch vụ. Nhưng không phải mọi kết nối trên Internet đều tuân theo mô hình *Client → Edge Server VIP*. Khi hai thiết bị nằm sâu trong mạng gia đình hoặc mạng di động **CGNAT** muốn gọi thoại/video **trực tiếp cho nhau (WebRTC P2P)**, hay thiết lập lưới **VPN Mesh**, cả hai đều không có địa chỉ IP công cộng cố định nào cả! **Chương 3** sẽ giải mã nghệ thuật xuyên thấu tường lửa và bộ định tuyến NAT bằng bộ ba giao thức **STUN · TURN · ICE**.
