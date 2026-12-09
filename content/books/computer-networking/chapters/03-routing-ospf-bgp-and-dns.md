# Chương 3: Hạ tầng Định tuyến Internet (OSPF · BGP-4 · RPKI) & Hệ thống Tên miền DNS

Gói tin rời khỏi máy tính của bạn với một địa chỉ IP đích như `93.184.216.34`, nhưng trên Internet không hề có tấm bản đồ trung tâm nào chỉ sẵn đường đi từ nhà bạn đến đích. Toàn cầu là một tấm lưới chắp vá gồm gần **80.000 Hệ thống Tự trị (Autonomous System — AS)** độc lập thuộc các nhà mạng (VNPT, Viettel, NTT, Cloudflare, Google, AWS...) kết nối chằng chịt với nhau. Làm sao hàng trăm nghìn bộ định tuyến biết chuyển gói tin đi đâu mà không tạo vòng lặp vĩnh viễn, và làm sao tên miền `api.example.com` biến thành đúng địa chỉ IP ở trạm gần nhất chỉ trong vài mili-giây?

Chương này mở nắp hai hệ thống điều phối vô hình làm nên xương sống Internet: **mặt phẳng định tuyến hai tầng** (OSPF nội miền bằng thuật toán trạng thái liên kết và BGP-4 liên miền theo chính sách thương mại kết hợp khiên mật mã RPKI) và **hệ thống phân giải tên miền DNS** (từ định dạng gói tin 12 byte, cơ chế mở rộng EDNS0, định tuyến Anycast đến lớp phòng vệ DNSSEC, DoT và DoH).

---

## 3.1. Định tuyến Nội miền (Intra-AS): Giao thức OSPF & Thuật toán Dijkstra

### Lớp 1 — Bài toán & Trực giác Thực tế

Bên trong mạng nội bộ của một doanh nghiệp, trường đại học hoặc một nhà cung cấp dịch vụ (một **Autonomous System — AS** dưới cùng một quyền quản trị), mục tiêu kỹ thuật tương đối thuần khiết: **tìm đường đi có tổng chi phí (cost) nhỏ nhất từ mọi router đến mọi dải mạng con nội bộ, đồng thời hội tụ thật nhanh nếu có một sợi cáp quang bị đứt**.

Giao thức Distance-Vector cũ kỹ như **RIP** (mỗi router chỉ kể cho hàng xóm nghe khoảng cách tới đích theo kiểu "tin đồn") gặp vấn đề hội tụ cực chậm (*count-to-infinity*) và giới hạn 15 hop. Ngược lại, **OSPF (Open Shortest Path First — RFC 2328 / OSPFv3 RFC 5340 cho IPv6)** chọn cách tiếp cận minh bạch tuyệt đối: **mọi router tự vẽ toàn bộ bản đồ đồ thị mạng (LSDB) rồi tự chạy thuật toán đường đi ngắn nhất Dijkstra**.

### Lớp 2 — Giải phẫu LSAs, LSDB, OSPF Areas & Thuật toán SPF

OSPF chạy trực tiếp trên tầng IP (Protocol number **`89`**, không qua TCP hay UDP!) và giao tiếp với hàng xóm thông qua hai địa chỉ multicast dành riêng `224.0.0.5` (*AllSPFRouters*) và `224.0.0.6` (*AllDRouters*). Chu trình vận hành của OSPF gồm 4 bước chặt chẽ:

1. **Khám phá hàng xóm (Hello Protocol) & Bầu chọn DR/BDR:**
   Các router trao đổi gói `Hello` mỗi 10 giây. Trên mạng Ethernet chia sẻ có $N$ router cắm chung một switch, nếu mọi cặp đều thiết lập quan hệ đồng bộ đầy đủ sẽ tốn $N(N-1)/2$ liên kết. OSPF giải quyết bằng cách bầu ra một **Designated Router (DR)** và một **Backup Designated Router (BDR)** giữ vai trò trung tâm thu gom và phát lại cập nhật cho cả phân đoạn mạng đó.
2. **Phát tán Gói Quảng bá Trạng thái Liên kết (LSA — Link-State Advertisement):**
   Khi một cổng mạng lên/xuống hoặc đổi trọng số băng thông ($\text{Cost} = \frac{\text{Reference BW}}{\text{Interface BW}}$, mặc định tham chiếu `100 Mbps`, nhưng trong mạng 10G/100G hiện đại phải chỉnh `auto-cost reference-bandwidth 100000` trở lên nếu không liên kết 1G và 100G đều bị gán `Cost = 1`!), router chỉ gửi bản tin **LSA** mô tả các liên kết trực tiếp của *riêng mình* bằng cơ chế flooding tin cậy tới mọi router khác trong vùng.
3. **Đồng bộ Cơ sở Dữ liệu Trạng thái Liên kết (LSDB):**
   Sau khi flooding ổn định, **tất cả các router trong cùng một OSPF Area sở hữu một bản đồ LSDB giống hệt nhau đến từng cạnh**.
4. **Chạy Thuật toán Dijkstra (SPF — Shortest Path First):**
   Mỗi router đặt chính mình làm gốc cây và chạy thuật toán tham lam Dijkstra trên đồ thị LSDB để tính chi phí tối ưu tới mọi nút, rồi nạp kết quả Next-Hop vào bảng định tuyến FIB của nhân hệ điều hành.

Hãy xem quy mô phân vùng **OSPF Multi-Area** và kiểm chứng thuật toán SPF qua đồ thị 5 router thực tế:

```text
  OSPF Multi-Area Topology:                     Ví dụ Đồ thị Nội miền Area 0:
                                                         10
  [Area 1] ───(ABR)─── [ Backbone Area 0 ]         R1 ──────── R2
                            │    │                  │         /  \ 4
                          (ABR)(ASBR)               │ 2   3 /     R4
                            │    └──> BGP / Static  │     /   9  /  1
                        [Area 2]                    R3 ─────────/── R5
                                                          6
```

- **Tại sao phải chia `Area` xoay quanh `Area 0` (Backbone)?** Nếu một AS lớn có 2.000 router nằm chung một vùng phẳng, mỗi lần một cổng mạng chập chờn là cả 2.000 router phải chạy lại Dijkstra và lưu LSDB khổng lồ. Bằng cách tách thành nhiều vùng nhánh (`Area 1`, `Area 2`) nối vào xương sống **`Area 0`**, router biên vùng (**ABR — Area Border Router**) chặn đứng **Router-LSA (Type 1)** chi tiết bên trong vùng và chỉ tóm tắt thành tiền tố mạng (**Summary-LSA Type 3**) sang vùng khác! Trong khi đó, **ASBR** đưa tuyến đường từ ngoài AS (như tuyến tĩnh hoặc BGP) vào OSPF qua **External-LSA (Type 5)**.

Đoạn Python sau mô phỏng chính xác bước tính cây SPF tại router `R1` trên đồ thị trên:

```python
import heapq

lsdb = {
    "R1": [("R2", 10), ("R3", 2)],
    "R2": [("R1", 10), ("R3", 3), ("R4", 4)],
    "R3": [("R1", 2), ("R2", 3), ("R4", 9), ("R5", 6)],
    "R4": [("R2", 4), ("R3", 9), ("R5", 1)],
    "R5": [("R3", 6), ("R4", 1)],
}

def ospf_spf(graph: dict[str, list[tuple[str, int]]], root: str):
    dist = {node: float("inf") for node in graph}
    parent = {node: None for node in graph}
    dist[root] = 0
    pq = [(0, root)]

    while pq:
        d, u = heapq.heappop(pq)
        if d > dist[u]:
            continue
        for v, cost in graph[u]:
            if d + cost < dist[v]:
                dist[v] = d + cost
                parent[v] = u
                heapq.heappush(pq, (dist[v], v))
    return dist, parent

dist, parent = ospf_spf(lsdb, "R1")
for node in sorted(dist):
    print(f"Đích {node}: Tổng Cost = {dist[node]:2d} | Cha trực tiếp = {parent[node]}")
# R1->R3 (2), R1->R3->R2 (5, rẻ hơn đường thẳng R1-R2 cost 10!),
# R1->R3->R5 (8), R1->R3->R2->R4 (9)
```

Nhìn kết quả trên: mặc dù `R1` nối trực tiếp tới `R2` với `Cost = 10`, thuật toán SPF phát hiện đi vòng qua `R3` (`2 + 3 = 5`) rẻ hơn một nửa, và để đi tới `R4` thì tuyến `R1 -> R3 -> R2 -> R4` (`Cost = 9`) thắng tuyến `R1 -> R3 -> R5 -> R4` (`2 + 6 + 1 = 9`, hòa cost — cho phép cân bằng tải ECMP hai đường cùng lúc!).

### Lớp 3 — Đánh giá 2026: OSPF vs IS-IS & BFD Hội tụ Dưới 50 ms

Trong mạng lõi nhà cung cấp dịch vụ (ISP backbone) và trung tâm dữ liệu siêu lớn năm 2026, mặc dù **OSPFv2/OSPFv3** vẫn thống trị mạng doanh nghiệp, nhiều nhà mạng Tier-1 và hạ tầng Cloud chuyển sang **IS-IS** (hoặc **BGP-in-the-DC**) nhờ thiết kế TLV linh hoạt gánh cả IPv4 lẫn IPv6 trong một phiên và không gắn chặt vào địa chỉ IP. Đồng thời, để khắc phục thời gian phát hiện đứt cáp chậm của gói `Hello` mặc định (40 giây dead interval), mọi liên kết lõi đều bật giao thức **BFD (Bidirectional Forwarding Detection — RFC 5880)** gửi gói kiểm tra siêu nhẹ mỗi `10–50 ms` ở tầng phần cứng để thông báo tức thời cho OSPF/BGP chuyển hướng lưu lượng trước khi người dùng kịp nhận ra gián đoạn.

---

## 3.2. Định tuyến Liên miền (Inter-AS): BGP-4, Quyết định Chính sách & RPKI ROA

### Lớp 1 — Bài toán & Trực giác Thực tế

Khi ra khỏi phạm vi một nhà mạng để nối toàn cầu, tiêu chí *"tổng khoảng cách ngắn nhất"* của OSPF hoàn toàn sụp đổ. Tại sao? Vì mạng lưới toàn cầu vận hành dựa trên **tiền bạc, thỏa thuận thương mại và chính sách an ninh**, không phải lòng tốt!
- Nếu mạng của công ty bạn mua đường truyền từ hai nhà mạng lớn (`ISP-A` và `ISP-B` — mô hình *Multi-homed*), bạn tuyệt đối **không muốn** biến hệ thống mạng nội bộ của mình thành cầu nối trung chuyển miễn phí cho lưu lượng từ khách hàng của `ISP-A` đi sang `ISP-B`!
- Hoặc có thể một tuyến đường dài 5 bước qua nhà cung cấp chất lượng cao lại được ưu tiên hơn tuyến 2 bước đi qua nhà mạng hay nghẽn cổ chai.

Để điều phối hàng chục nghìn hệ thống tự trị không hoàn toàn tin tưởng nhau, Internet chỉ dùng duy nhất một giao thức định tuyến bên ngoài (EGP): **BGP-4 (Border Gateway Protocol — RFC 4271)**.

### Lớp 2 — Giải phẫu Path-Vector BGP-4, Thứ bậc Chọn đường & Thảm họa BGP Hijack

Khác với OSPF chạy thẳng trên IP, **BGP-4 chạy trên giao thức TCP cổng `179`** để đảm bảo đồng bộ bảng định tuyến khổng lồ (hiện đã vượt mốc **980.000 tiền tố IPv4** và **220.000 tiền tố IPv6** trong bảng DFZ — Default-Free Zone!) mà không cần tự thiết kế lại cơ chế phát lại. Hai router nói chuyện BGP qua hai vai trò:

```text
  Tấn công BGP Hijack & Cơ chế Chặn đứng bằng RPKI ROA:
  [AS 15169 (Chủ hợp pháp)] ──(Thông báo 8.8.8.0/24, AS-PATH: 15169)──▶ [Tier-1 Router]
                                                                               ▲ (Kiểm tra ROA!)
  [AS 99999 (Kẻ chiếm tuyến)] ──(Thông báo 8.8.8.0/25, AS-PATH: 99999)────────┘
     *Không có RPKI: 8.8.8.0/25 thắng vì LPM (/25 > /24) -> Hút toàn bộ traffic!*
     *Có RPKI ROA (8.8.8.0/24, max=/24, AS=15169): 8.8.8.0/25 bị gắn INVALID -> DROP!*
```
- **eBGP (External BGP):** Giữa các router nằm ở **hai AS khác nhau** (ví dụ `AS 45899` nối với `AS 13335`). Khi quảng bá tuyến sang AS khác, router gắn thêm số hiệu `AS` của mình vào đầu danh sách **`AS-PATH`**. Nếu một router nhận thấy số AS của chính nó đã có mặt trong `AS-PATH`, nó lập tức **vứt bỏ tuyến đó** để triệt tiêu vòng lặp ở quy mô toàn cầu!
- **iBGP (Internal BGP):** Phân phối các tuyến đường học từ bên ngoài vào giữa các router **cùng một AS** (dùng *Route Reflector* hoặc *Full Mesh* để tránh quy tắc iBGP split-horizon không cho chuyển tiếp tuyến học từ peer iBGP này sang peer iBGP khác).

Khi có nhiều đường đi tới cùng một dải tiền tố (ví dụ `198.51.100.0/24`), BGP chọn đường thắng cuộc theo **thang quyết định có thứ tự ưu tiên nghiêm ngặt**:

| Thứ tự | Thuộc tính BGP | Phạm vi & Ý nghĩa Kỹ thuật | Quy tắc Thắng & Chiến lược Thực tế |
| :--- | :--- | :--- | :--- |
| **1** | **`Weight`** *(đặc thù vendor)* / **`LOCAL_PREF`** | Nội bộ router (`Weight`) hoặc toàn AS (`LOCAL_PREF`, mặc định 100). | **Giá trị CAO NHẤT thắng.** Dùng để ép toàn công ty ưu tiên luồng đi ra (*egress*) qua nhà mạng giá rẻ hoặc đường truyền chính. |
| **2** | **`AS-PATH` Length** | Danh sách các AS mà quảng bá tuyến đã đi qua. | **Chuỗi NGẮN NHẤT thắng.** Kỹ sư thường chèn lặp lại số AS của chính mình (**AS-PATH Prepending**, vd `64500 64500 64500`) lên đường dự phòng để làm nó trông "dài hơn" nhằm lái lưu lượng chiều về (*ingress*) đi sang đường chính! |
| **3** | **`ORIGIN`** | Nguồn gốc tuyến (`IGP` < `EGP` < `Incomplete`). | `IGP` (từ lệnh `network`) thắng `Incomplete` (`redistribute`). |
| **4** | **`MED` (Multi-Exit Discriminator)** | Gợi ý gửi cho AS hàng xóm khi hai AS có nhiều điểm nối chung. | **Giá trị THẤP NHẤT thắng** (chỉ so sánh mặc định khi nhận từ cùng một AS hàng xóm). |
| **5** | **eBGP vs iBGP** | Tuyến học trực tiếp từ AS ngoài vs học lại qua iBGP trong nhà. | **eBGP thắng iBGP.** |
| **6** | **IGP Cost tới BGP Next-Hop** | Chi phí OSPF/IS-IS từ router hiện tại tới cổng biên `Next-Hop`. | **Cost THẤP NHẤT thắng** — tạo nên chiến lược **Hot-Potato Routing** ("đẩy củ khoai nóng ra khỏi mạng mình càng nhanh càng tốt!"). |

:::concept Tại sao BGP Hijack Xảy ra Dễ dàng & Cơ chế Phòng thủ RPKI (ROA / ASPA)
BGP-4 nguyên thủy ra đời năm 1994 mang một điểm yếu chết người: **nó hoàn toàn không xác thực quyền sở hữu hợp pháp của tiền tố IP**. Nếu một nhà mạng `AS 99999` bất kỳ (do cấu hình gõ nhầm hoặc cố ý tấn công) phát thông báo BGP quảng bá *"Tôi là đường đi ngắn nhất tới dải mạng `8.8.8.0/24`"* — hoặc thậm chí thông báo một dải cụ thể hơn như `8.8.8.0/25` (nên nhớ **Longest-Prefix Match luôn thắng!**) — thông báo sai lệch đó lan truyền qua eBGP ra toàn thế giới trong vài chục giây, hút toàn bộ lưu lượng của nạn nhân vào hố đen hoặc máy chủ nghe lén (**BGP Hijack** & **Route Leak**)!

**Giải pháp Hạ tầng — RPKI (Resource Public Key Infrastructure — RFC 6480 / 6811):**
1. **ROA (Route Origin Authorization):** Chủ sở hữu hợp pháp của dải IP (được các cơ quan cấp số khu vực như APNIC, ARIN, RIPE ký chuỗi chứng thư mật mã) phát hành một bản ghi **ROA** công bố: *"`AS 15169` (Google) được phép khởi phát tiền tố `8.8.8.0/24` với độ dài tiền tố tối đa (`maxLength`) là `/24`"*.
2. **ROV (Route Origin Validation tại Router Biên):** Các bộ định tuyến BGP đồng bộ dữ liệu ROA đã xác thực từ trình kiểm định cục bộ (như `Routinator` qua giao thức RTR) và gán cho mỗi tuyến nhận vào 1 trong 3 trạng thái:
   - **`Valid`:** Khớp cả `Origin AS` lẫn `maxLength` → Chấp nhận bình thường.
   - **`Invalid`:** Sai `Origin AS` hoặc vượt quá `maxLength` (kẻ chiếm tuyến quảng bá `/25`!) → **Router tự động HỦY BỎ (Drop) ngay tại cửa eBGP!**
   - **`Unknown`:** Chủ nhân thật chưa tạo ROA cho dải IP đó → Vẫn chấp nhận để tránh đứt mạng nhưng bị hạ độ ưu tiên.
:::

### Lớp 3 — Đánh giá 2026: RPKI Phủ sóng Toàn cầu & Sự trỗi dậy của ASPA

Đến năm 2026, hơn **50–55%** số tiền tố IPv4/IPv6 trong bảng định tuyến Internet toàn cầu đã được bảo vệ bởi **RPKI ROA**, và toàn bộ các nhà mạng Tier-1 cùng IXP lớn đều đã bật **Drop RPKI Invalid** mặc định — chặn đứng gần như mọi lỗi cấu hình gõ nhầm nguồn AS (*accidental origin hijack*).

Tuy nhiên, RPKI ROA chỉ xác minh **AS cuối cùng (Origin AS)** chứ chưa ngăn được một kẻ tấn công tinh vi giả mạo toàn bộ đường dẫn ở giữa (`AS_kẻ_tấn_công` nối thêm `AS_nạn_nhân` giả vào cuối `AS-PATH`!). Giao thức **BGPsec** (ký mật mã từng bước nhảy) gặp rào cản phần cứng CPU router quá nặng, nên cộng đồng IETF và ngành mạng năm 2026 đang đẩy mạnh chuẩn nhẹ hơn rất nhiều là **ASPA (Autonomous System Provider Authorization — dự thảo chuẩn sidrops)**: mỗi AS đăng ký danh sách các nhà cung cấp thượng nguồn hợp pháp của mình vào RPKI để phát hiện tức thì cả tấn công giả mạo `AS-PATH` lẫn sự cố rò rỉ tuyến (*Route Leak*) giữa hai nhà cung cấp ngang hàng.

---

## 3.3. Hệ thống Tên miền (DNS): Phân giải Lặp/Đệ quy, Wire Format, EDNS0 & Anycast

### Lớp 1 — Bài toán & Trực giác Thực tế

Con người nhớ tên miền `docs.example.org`, còn tầng IP chỉ hiểu dãy số `93.184.216.34`. Một danh bạ tập trung dạng file `hosts.txt` như thuở sơ khai ARPANET sẽ sụp đổ ngay lập tức khi có hàng trăm triệu tên miền thay đổi mỗi phút. **DNS (Domain Name System — RFC 1034 / 1035)** giải quyết bài toán bằng một **cơ sở dữ liệu cây phân cấp phân tán toàn cầu** kết hợp chiến lược bộ nhớ đệm tích cực theo **TTL (Time-to-Live)**.

### Lớp 2 — Giải phẫu Luồng Phân giải, DNS Wire Format & EDNS0

Khi ứng dụng gọi `getaddrinfo("api.example.org")`, luồng phân giải thường kết hợp **hai cơ chế song song**:
1. **Truy vấn Đệ quy (Recursive Query):** Từ **Stub Resolver** (trên máy bạn) gửi tới **Recursive Resolver** (như `1.1.1.1`, `8.8.8.8`, hoặc DNS nhà mạng). Stub Resolver chỉ gửi một câu hỏi và đòi nhận lại câu trả lời IP cuối cùng; toàn bộ công việc đi hỏi vòng quanh do Recursive Resolver gánh vác.
2. **Truy vấn Lặp (Iterative Query):** Recursive Resolver (nếu chưa có trong cache) tự thân đi hỏi từng nấc từ trên xuống dưới (như bạn đã tự tay kiểm chứng ở Lệnh 2 trong `Ch.00` bằng `dig +trace`!):
   - Hỏi **Root Server (`.`)** → nhận về danh sách **TLD `.org` Name Servers** (Referral).
   - Hỏi **TLD `.org`** → nhận về danh sách **Authoritative Name Servers** của `example.org` kèm *Glue Record* nếu tên miền NS nằm ngay trong `.org`.
   - Hỏi **Authoritative NS** → nhận về câu trả lời chính thức `A` / `AAAA` kèm bộ đếm **TTL** (ví dụ `300 giây`).

#### Giải phẫu Gói tin Nhị phân DNS & Giới hạn UDP 512B → EDNS0

```text
  DNS Header (Cố định 12 bytes — Big-Endian):
   0  1  2  3  4  5  6  7  8  9 10 11 12 13 14 15
  +--+--+--+--+--+--+--+--+--+--+--+--+--+--+--+--+
  |               Transaction ID (16b)            |  Byte 0..1
  +--+--+--+--+--+--+--+--+--+--+--+--+--+--+--+--+
  |QR|   Opcode  |AA|TC|RD|RA| Z|AD|CD|   RCODE   |  Byte 2..3 (Flags)
  +--+--+--+--+--+--+--+--+--+--+--+--+--+--+--+--+
  |                    QDCOUNT                    |  Byte 4..5 (Số câu hỏi)
  +--+--+--+--+--+--+--+--+--+--+--+--+--+--+--+--+
  |                    ANCOUNT                    |  Byte 6..7 (Số bản ghi trả lời)
  +--+--+--+--+--+--+--+--+--+--+--+--+--+--+--+--+
  |                    NSCOUNT                    |  Byte 8..9 (Số bản ghi thẩm quyền)
  +--+--+--+--+--+--+--+--+--+--+--+--+--+--+--+--+
  |                    ARCOUNT                    |  Byte 10..11 (Số bản ghi bổ sung / OPT)
  +--+--+--+--+--+--+--+--+--+--+--+--+--+--+--+--+

  Mã hóa QNAME (Label Length-Prefixed + Pointer Compression 0xC0xx):
  "example.org" -> [0x07] 'e''x''a''m''p''l''e' [0x03] 'o''r''g' [0x00]
```

Hãy nắm vững **4 cơ chế tầng thấp** của giao thức DNS hay bị hiểu sai:
- **Nén tên miền (`0xC0` DNS Name Compression):** Để tiết kiệm byte trong gói UDP nhỏ bé, thay vì lặp lại chuỗi `example.org` ở phần Answer, bản ghi trả lời chỉ cần đặt 2 byte bắt đầu bằng 2 bit `11` (`0xC0` + độ lệch offset 14-bit tính từ byte đầu của DNS header) để trỏ ngược về chuỗi `example.org` đã xuất hiện ở phần Question!
- **Giới hạn UDP `512 byte`, cờ `TC=1` & `EDNS0` (RFC 6891):** Chuẩn RFC 1035 năm 1987 đặt trần kích thước gói DNS trên UDP chỉ vỏn vẹn **`512 byte`** để không bao giờ bị phân mảnh IP. Nếu câu trả lời lớn hơn 512 byte, máy chủ bật cờ **`TC=1` (Truncated)** để ép client chuyển sang gọi lại qua **TCP cổng 53**. Nhưng khi **DNSSEC** (chứa chữ ký khóa dài), danh sách nhiều IP hay bản ghi `HTTPS` ra đời, 512 byte trở nên quá chật chội! **EDNS0** giải quyết khéo léo mà không phá vỡ tương thích ngược bằng cách đặt một **Pseudo-RR `OPT` (Type = `41`)** trong phần *Additional (`ARCOUNT = 1`)*: dùng trường `Class` 16-bit vốn dành cho mạng để khai báo kích thước UDP payload tối đa mới (hiện nay chuẩn **DNS Flag Day** khuyến nghị **`1232 byte`** để nằm gọn trong giới hạn MTU IPv6 `1280` mà không bị phân mảnh!).
- **Tập Bản ghi Cốt lõi & Bản ghi Mới `HTTPS`/`SVCB` (RFC 9460):**
  - `A` (`1`, IPv4 32-bit), `AAAA` (`28`, IPv6 128-bit), `NS` (`2`, Name Server ủy quyền), `PTR` (`12`, phân giải ngược IP→tên miền trên `in-addr.arpa`), `MX` (`15`, máy chủ thư kèm độ ưu tiên), `TXT` (`16`, xác thực SPF/DKIM/ACME).
  - `CNAME` (`5`): Bí danh ánh xạ tên miền này sang tên miền khác. **Cấm kỵ tuyệt đối:** Không được đặt `CNAME` tại đỉnh miền (*Zone Apex* như `example.org` trần) vì chuẩn DNS cấm `CNAME` đứng chung với bản ghi `SOA` và `NS` bắt buộc của đỉnh miền! Đó là lý do Cloudflare/Route53 cung cấp tính năng giả lập *CNAME Flattening / ALIAS* tự phân giải ở phía authoritative rồi trả về `A`/`AAAA` trực tiếp.
  - `SRV` (`33`): Khai báo `priority`, `weight`, `port`, `target` cho các dịch vụ phân tán (như gRPC/Kubernetes service discovery).
  - **`HTTPS` (`65`) & `SVCB` (`64`):** Bước đột phá lớn của hệ sinh thái Web! Thay vì phải kết nối TCP+TLS thử rồi mới biết server có HTTP/3 hay không qua header `Alt-Svc`, trình duyệt truy vấn `HTTPS` record song song với `A`/`AAAA` để nhận ngay `alpn="h3,h2"`, `ipv4hint`/`ipv6hint` và đặc biệt là cấu hình khóa **`ech` (Encrypted Client Hello)**!
- **Negative Caching & TTL:** Không chỉ kết quả thành công (`NOERROR`) được cache theo `TTL` của bản ghi, ngay cả kết quả **"Tên miền không tồn tại" (`NXDOMAIN`)** cũng bị Recursive Resolver lưu cache lại theo trường `MINIMUM` (hoặc `SOA TTL`) trong bản ghi `SOA` đi kèm (RFC 2308)! Đây là lý do nếu bạn tạo bản ghi mới muộn vài phút sau khi ai đó lỡ truy vấn trước, bạn có thể phải đợi hết chu kỳ negative cache.

Hãy chạy thử đoạn Python dưới đây tự tay đóng gói một gói tin **DNS Query chuẩn EDNS0 (`1232 byte`)** gửi trực tiếp qua UDP tới `1.1.1.1:53` và giải mã phần trả lời:

```python
import socket
import struct

def build_dns_query(domain: str, qtype: int = 1, txid: int = 0x4B1D) -> bytes:
    header = struct.pack("!HHHHHH", txid, 0x0100, 1, 0, 0, 1)  # RD=1, QD=1, AR=1 (EDNS0)
    qname = b"".join(bytes([len(p)]) + p.encode("ascii") for p in domain.split(".")) + b"\x00"
    question = qname + struct.pack("!HH", qtype, 1)  # Class IN = 1
    opt_rr = b"\x00" + struct.pack("!HHIH", 41, 1232, 0, 0)  # Type=41(OPT), UDP=1232B
    return header + question + opt_rr

pkt = build_dns_query("example.org", qtype=1)
print(f"Raw DNS+EDNS0 query ({len(pkt)}B): {pkt.hex()}")

# Thử gửi trực tiếp qua UDP tới 1.1.1.1:53 nếu máy có kết nối Internet:
with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
    s.settimeout(2.0)
    s.sendto(pkt, ("1.1.1.1", 53))
    resp, _ = s.recvfrom(2048)
    r_txid, r_flags, qd, an, ns, ar = struct.unpack("!HHHHHH", resp[:12])
    print(f"Reply TXID=0x{r_txid:04x}, RCODE={r_flags & 0xF}, Answers={an}, Last4B(IP)={'.'.join(map(str, resp[-4:]))}")
```

#### IP Anycast DNS: Một Địa chỉ IP Phục vụ Hàng trăm Thành phố

Làm sao `1.1.1.1`, `8.8.8.8` hay `a.root-servers.net` có độ trễ chỉ `3–15 ms` ở cả Tokyo, Frankfurt lẫn Hà Nội dù chỉ mang **một địa chỉ IP duy nhất**? Câu trả lời là sự kết hợp tuyệt mỹ giữa **DNS và BGP Anycast**:
- Thay vì chỉ đặt một cụm máy chủ ở Mỹ, nhà điều hành dựng hàng trăm cụm PoP (*Point of Presence*) đặt tại các trung tâm Internet khắp thế giới, và cấu hình **tất cả các PoP đó cùng gán chung một IP (`1.1.1.1/32` hoặc `/24`)**, rồi dùng BGP-4 quảng bá cùng tiền tố `/24` đó ra các nhà mạng địa phương!
- Giao thức BGP của nhà mạng tại Hà Nội tự động chọn đường có `AS-PATH` ngắn nhất — đưa gói tin của bạn thẳng tới PoP đặt ngay trong nước chỉ mất vài mili-giây; nếu PoP đó sập hoặc đứt cáp, phiên BGP rút tuyến và lưu lượng tự động chuyển hướng sang PoP lân cận (Singapore/Hồng Kông) trong vài giây!
- *(Lưu ý: Anycast hoạt động hoàn hảo cho giao thức phi trạng thái như **DNS trên UDP**, nhưng với kết nối TCP/QUIC dài hơi có thể đối mặt rủi ro thay đổi tuyến BGP giữa chừng — đòi hỏi kiến trúc đồng bộ trạng thái phiên hoặc dùng Anycast ở tầng cân bằng tải L4 nội bộ cẩn trọng).*

#### Chuỗi Tin cậy DNSSEC & Mã hóa Kênh Truy vấn (DoT · DoH)

DNS cổ điển trên UDP/53 gặp **hai lỗ hổng chí mạng hoàn toàn tách biệt**:
1. **Tính Toàn vẹn & Chống Giả mạo Câu trả lời (DNS Spoofing / Kaminsky Cache Poisoning):** Vì UDP không bắt tay, kẻ tấn công có thể đoán hoặc đua phát gói trả lời DNS giả mạo khớp `Transaction ID` 16-bit (`65.536` khả năng) và cổng nguồn UDP trước khi máy chủ thật kịp hồi đáp. Mặc dù chuẩn hiện đại bắt buộc **ngẫu nhiên hóa cổng nguồn UDP** (nâng không gian tìm kiếm lên $65536 \times \sim 64000 \approx 4{,}2\text{ tỷ}$) và ghép thêm bit ngẫu nhiên hoa/thường (*0x20 bit encoding*), nó vẫn không có chứng thực mật mã.
   - **DNSSEC (RFC 4033–4035)** khắc phục bằng chữ ký số bất đối xứng: Authoritative Server ký các tập bản ghi (`RRset`) bằng khóa riêng để tạo ra bản ghi **`RRSIG`**, công bố khóa công khai trong **`DNSKEY`**, và gửi bản băm của khóa đó lên vùng cha dưới dạng bản ghi **`DS` (Delegation Signer)** tạo thành chuỗi tin cậy liền mạch từ **Root Zone (`.`)** xuống tận tên miền đích! *(Cảnh báo: DNSSEC chứng minh dữ liệu KHÔNG bị sửa giả trên đường đi, nhưng mọi dữ liệu vẫn truyền dưới dạng **bản rõ**!)*.
2. **Tính Riêng tư Kênh Truy vấn (DNS over TLS — DoT & DNS over HTTPS — DoH):**
   Để nhà mạng hoặc kẻ nghe lén trên Wi-Fi công cộng không đọc được bạn đang truy cập tên miền nào, hai chuẩn mã hóa đường truyền DNS ra đời:
   - **DoT (RFC 7858):** Bọc luồng DNS trong kênh **TLS 1.3 trên cổng TCP `853`**. Dễ nhận diện và quản lý ở mức tường lửa doanh nghiệp, nhưng dễ bị chặn cổng `853` ở mạng công cộng hạn chế.
   - **DoH (RFC 8484):** Đóng gói truy vấn DNS nhị phân (`application/dns-message`) thành yêu cầu HTTP/2 hoặc HTTP/3 trên **cổng `443`**, hòa lẫn hoàn toàn vào lưu lượng HTTPS thông thường (và chuẩn **DoQ — DNS over QUIC RFC 9250** dùng cổng UDP `853` để loại bỏ TCP HoL Blocking).

Bạn có thể tự kiểm tra chữ ký DNSSEC (`RRSIG`, `DNSKEY`), bản ghi dịch vụ `HTTPS` (`alpn=h3,h2`) và truy vấn qua **DoH** ngay trên dòng lệnh:

```bash
# 1. Xem chuỗi chữ ký DNSSEC và bản ghi HTTPS (alpn=h3, ech)
dig +dnssec +multi cloudflare.com A | head -n 25
dig @1.1.1.1 cloudflare.com HTTPS +short

# 2. Gửi truy vấn DoH (RFC 8484 JSON API) trực tiếp qua HTTPS cổng 443
curl -s -H "accept: application/dns-json" "https://cloudflare-dns.com/dns-query?name=example.org&type=A"
```

:::modern2026 Hạ tầng Định tuyến & DNS Năm 2026 | status=evolved
Đến năm 2026, mặt phẳng điều khiển Internet chứng kiến ba bước chuyển mình rõ rệt:
1. **RPKI ROV trở thành hàng rào chuẩn mực:** Các sự cố BGP Hijack làm tê liệt dịch vụ lớn giảm mạnh nhờ tỷ lệ phủ sóng ROA vượt mốc 50% và các nhà mạng Tier-1 tự động hủy tuyến `RPKI Invalid`, trong khi chuẩn **ASPA** bắt đầu bổ sung lớp bảo vệ chống giả mạo `AS-PATH` và rò rỉ tuyến.
2. **Bản ghi DNS `HTTPS` (Type 65) dẫn đường cho HTTP/3 & ECH:** Trình duyệt hiện đại mặc định gửi đồng thời 3 truy vấn `A`, `AAAA` và `HTTPS` qua **DoH/DoT**; nhờ thông số `alpn="h3"` và `ech=...` trong bản ghi `HTTPS`, client kết nối thẳng HTTP/3 và mã hóa luôn tên miền SNI ngay từ gói `ClientHello` đầu tiên (Ch.04 & Ch.06).
3. **DNS Flag Day & EDNS0 `1232 byte`:** Để tránh phân mảnh IP và bão tấn công khuếch đại DNS (*DNS Amplification DDoS*), hầu hết máy chủ DNS nguồn mở (BIND, Unbound, PowerDNS, Knot) giới hạn kích thước UDP EDNS0 mặc định ở `1232 byte`, chuyển mượt mà sang TCP/TLS cho các phản hồi DNSSEC lớn.
:::

---

### Tóm tắt Nhanh Chương 3
- **OSPF (Intra-AS):** Giao thức Link-State chạy trên IP `89`, đồng bộ bản đồ **LSDB** thông qua **LSA** và tự chạy **Dijkstra SPF**; chia vùng quanh **`Area 0`** để giới hạn phạm vi flooding và tính toán lại.
- **BGP-4 (Inter-AS):** Giao thức Path-Vector chạy trên **TCP/179**, ra quyết định theo chính sách (`LOCAL_PREF` → `AS-PATH` → `ORIGIN` → `MED` → eBGP/iBGP → IGP cost / *Hot-Potato*); bảo vệ chống chiếm tuyến bằng **RPKI ROA / ROV** (và **ASPA**).
- **DNS:** Kết hợp truy vấn **đệ quy** (client→resolver) và **lặp** (resolver→Root→TLD→Authoritative); mở rộng ngưỡng UDP `512B` bằng **EDNS0** (`1232B`), nhân bản toàn cầu nhờ **BGP Anycast**, xác thực dữ liệu bằng **DNSSEC** (`RRSIG`/`DNSKEY`/`DS`) và bảo mật riêng tư bằng **DoT/DoH/DoQ**.
