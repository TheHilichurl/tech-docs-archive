# Chương 1: Kiến trúc Internet Quy mô Lớn — ASN, Peering/IXP, BGP Anycast & Edge CDN

Mạng Internet không phải một "đám mây" đồng nhất thuộc quyền kiểm soát của bất kỳ tập đoàn đơn lẻ nào. Về mặt vật lý và kinh tế, Internet là một **liên mạng của hơn 75.000 mạng tự trị độc lập (Autonomous Systems — AS)** đấu nối với nhau qua hàng chục nghìn sợi cáp quang biển, đường trục đất liền và hàng trăm trạm chuyển mạch trung lập (**IXP**). Mọi ứng dụng phân tán quy mô lớn — từ CDN phục vụ hàng chục terabit video mỗi giây đến hệ thống DNS `1.1.1.1` hay cổng API thanh toán — đều phải sống chung với các quy luật định tuyến liên mạng của **BGP4**, chi phí kinh tế giữa **Peering** và **Transit**, và những cái bẫy hội tụ tuyến đường có thể đánh sập hàng triệu kết nối TCP chỉ trong vài giây.

Chương này bóc tách kiến trúc vĩ mô của Internet theo 3 lớp từ trực giác thực tế xuống cấu trúc bảng định tuyến BGP, bẫy ECMP khi vận hành Anycast, kỹ thuật lọc tấn công DDoS ở biên và thực tế bảo mật định tuyến **RPKI** năm 2026.

---

## 1. Hệ thống Tự trị (ASN) và Kinh tế Kết nối: Tier-1, Peering vs IP Transit & IXP

### Lớp 1 — Bài toán & Trực giác thực tế

Giả sử công ty bạn thuê một dải địa chỉ IP `/24` (256 địa chỉ IPv4) và đặt một cụm máy chủ tại Thành phố Hồ Chí Minh. Làm sao một người dùng ở Tokyo hay London biết đường gửi gói tin tới dải IP của bạn? Công ty bạn không thể kéo cáp quang riêng tới từng hộ gia đình trên Trái Đất, cũng không thể tự ký hợp đồng nối dây trực tiếp với toàn bộ hơn 75.000 nhà mạng khác nhau (vì số dây nối lưới tăng theo $O(N^2)$, tức gần 3 tỷ liên kết!).

Thay vào đó, thế giới Internet tổ chức thành mô hình phân cấp kết hợp mạng lưới ngang hàng dựa trên hai loại quan hệ thương mại hoàn toàn khác biệt:
- **IP Transit (Mua đường đi toàn cầu):** Bạn trả tiền cho một nhà mạng lớn hơn (thượng nguồn — *Upstream Provider*) để họ quảng bá dải IP của bạn ra toàn thế giới và nhận về **toàn bộ bảng định tuyến toàn cầu (Full BGP Routing Table — hơn 950.000 tiền tố IPv4 và 210.000 tiền tố IPv6 năm 2026)**. Nhà mạng thượng nguồn chịu trách nhiệm đưa gói tin của bạn tới *bất kỳ đâu* trên Internet.
- **Peering (Kết nối ngang hàng):** Hai mạng thỏa thuận nối thẳng với nhau để trao đổi lưu lượng **chỉ giữa khách hàng của bên A và khách hàng của bên B** (thường miễn phí theo nguyên tắc *Settlement-Free Peering* khi lưu lượng hai chiều cân bằng, hoặc trả phí một chiều *Paid Peering*). Không bên nào đi qua bên kia để vươn ra phần Internet còn lại.

### Lớp 2 — Giải phẫu Cơ chế: Phân cấp Tier-1/2/3 & Hạ tầng Điểm Trao đổi IXP

Trên đỉnh kim tự tháp của hệ thống phân cấp này là một nhóm rất nhỏ (khoảng hơn chục) nhà mạng **Tier-1** (như Arelion/Telia, NTT, Lumen, Cogent, Tata, Hurricane Electric cho IPv6). Định nghĩa chính xác của **Tier-1** không phải là "lớn nhất", mà là **mạng lưới có thể tiếp cận toàn bộ Internet chỉ thông qua Peering ngang hàng với các Tier-1 khác mà KHÔNG cần mua IP Transit từ bất kỳ ai**. Ngược lại, **Tier-2** (các nhà mạng quốc gia/khu vực như VNPT, Viettel, FPT hay các mạng CDN như Cloudflare, Akamai) thực hiện peering rộng rãi tại nhiều điểm để tiết kiệm chi phí và giảm độ trễ, nhưng vẫn phải mua IP Transit từ một hoặc nhiều Tier-1 cho phần đuôi dài các tuyến đường chưa peering trực tiếp. **Tier-3** là các ISP địa phương hoặc doanh nghiệp thuần túy mua Transit từ Tier-2/Tier-1.

```text
         [Tier-1 A (AS1299)] ◄════ Settlement-Free Peering ════► [Tier-1 B (AS2914)]
                 │                                                        │
           (IP Transit)                                             (IP Transit)
                 ▼                                                        ▼
         [Tier-2 / ISP VN] ◄══════ Public Peering tại IXP ══════► [Cloud / CDN PoP]
          (AS45899)          (Switch L2 100GbE + Route Server)     (AS13335)
                 │                                                        │
                 ▼                                                        ▼
          Thuê bao CGNAT                                          Origin / Backend
```

Nếu hai mạng Tier-2 phải tự kéo một sợi cáp riêng (*PNI — Private Network Interconnect*) ở mỗi thành phố, chi phí thuê cổng quang và cáp sẽ khổng lồ. **Điểm Trao đổi Internet (IXP — Internet Exchange Point)** như DE-CIX Frankfurt, AMS-IX Amsterdam, Equinix SG hoặc VNIX tại Việt Nam giải quyết triệt để vấn đề này bằng một kiến trúc cực kỳ gọn nhẹ: **một hạ tầng chuyển mạch Ethernet Tầng 2 (L2 Switch Fabric) tốc độ 100G/400G dùng chung một dải IP subnet công cộng**.

Thay vì tự kéo 200 sợi cáp tới 200 đối tác, bạn chỉ cần kéo **1 sợi cáp duy nhất** vào tủ rack của IXP, nhận 1 địa chỉ IP trên subnet chung của IXP (ví dụ `185.1.10.25/23`). Nhưng nếu có 500 thành viên cắm vào switch IXP đó, chẳng lẽ bạn phải cấu hình tay 500 phiên BGP song phương? Câu trả lời nằm ở **Route Server (RS)** đặt ngay trong IXP:

:::concept Giải phẫu BGP Route Server tại IXP
Một **Route Server** (thường chạy BIRD hoặc OpenBGPD) tại IXP thực chất là một bộ phản chiếu tuyến eBGP đặc biệt **chỉ tham gia mặt phẳng điều khiển (Control Plane) chứ không nằm trên đường đi dữ liệu (Data Plane)**:
1. Mỗi thành viên chỉ cần dựng **1 phiên BGP duy nhất** tới Route Server của IXP.
2. Khi mạng X gửi tiền tố `198.51.100.0/24` (Next-Hop = `185.1.10.10`) cho Route Server, Route Server chuyển tiếp quảng bá đó cho hàng trăm thành viên khác **nhưng giữ nguyên thuộc tính `NEXT_HOP = 185.1.10.10` và không chèn ASN của chính Route Server vào `AS_PATH`** (nhờ cờ cấu hình không sửa next-hop của eBGP RS).
3. Kết quả: gói dữ liệu thực tế từ Router của bạn gửi đi thẳng qua **L2 Switch Fabric của IXP** tới MAC address của mạng X (`185.1.10.10`), hoàn toàn không đi qua CPU của Route Server! Nếu hai bên có lưu lượng cực lớn (>10–40 Gbps), họ mới nâng cấp từ Public Peering qua IXP sang đấu nối **PNI** cáp quang trực tiếp để tránh chia sẻ băng thông cổng switch IXP.
:::

Quy tắc định tuyến kinh tế cơ bản trong bộ định tuyến biên của một AS tuân theo thứ tự ưu tiên **`LOCAL_PREF` (Gao-Rexford Model)**:
1. **Đích là Khách hàng (Customer Routes — ưu tiên cao nhất, ví dụ `LOCAL_PREF = 200`):** Ta nhận tiền từ khách hàng, nên mọi lưu lượng tới khách hàng phải đi đường trực tiếp xuống khách hàng.
2. **Đích là Đối tác Peering (Peer Routes — ưu tiên nhì, `LOCAL_PREF = 150`):** Không mất phí lưu lượng trên mỗi Mbps, độ trễ thấp vì ít bước nhảy AS.
3. **Đích là Nhà cung cấp Thượng nguồn (Transit/Provider Routes — ưu tiên thấp nhất, `LOCAL_PREF = 100`):** Chỉ dùng khi không có đường xuống khách hàng hay qua peer vì ta phải trả tiền cho mỗi bit đi qua cổng Transit.

```text
! Ví dụ cấu hình thực tế trên BIRD 2.x (Linux BGP Router) thể hiện chính sách Gao-Rexford:
protocol bgp peer_ixp_rs {
    local 185.1.10.25 as 65100;
    neighbor 185.1.10.1 as 6695; # DE-CIX Route Server ASN
    ipv4 {
        import filter {
            if bgp_path.len > 32 then reject;
            if !rpki_valid() then reject; # Bắt buộc xác thực RPKI ROV
            bgp_local_pref = 150;         # Ưu tiên Peering cao hơn Transit (100)
            accept;
        };
        export filter {
            if source = RTS_STATIC && net ~ [ 198.51.100.0/24 ] then accept;
            reject; # Tuyệt đối không export tuyến học từ Transit sang Peer (chống Route Leak!)
        };
    };
}
```

Đoạn bộ lọc `export` trên minh họa luật sống còn của BGP: **Valley-Free Routing (Định tuyến Không Thung lũng)**. Một AS không bao giờ được phép quảng bá tuyến đường học được từ nhà cung cấp Transit A sang cho Peer B hoặc sang nhà cung cấp Transit C — nếu lỡ tay mở bộ lọc đó, mạng của bạn sẽ trở thành "cầu nối Transit miễn phí" hút cạn lưu lượng giữa hai nhà mạng khổng lồ và sập băng thông trong vài phút (**BGP Route Leak**).

### Lớp 3 — Đánh giá 2026 & Trade-offs: RPKI Route Origin Validation & PeeringDB Automation

:::modern2026 Bảo mật Định tuyến BGP với RPKI ROV & MANRS | status=evolved
Suốt hơn 30 năm, BGP4 vận hành dựa trên "niềm tin mù quáng": bất kỳ AS nào gõ nhầm cấu hình quảng bá tiền tố `8.8.8.0/24` đều có thể hút lưu lượng toàn cầu về phía mình (**BGP Hijacking**).
Đến **năm 2026**, bức tranh này đã trưởng thành rõ rệt nhờ **RPKI (Resource Public Key Infrastructure)**:
- Chủ sở hữu hợp pháp của dải IP (ví dụ `198.51.100.0/24`) phát hành một bản ghi mật mã **ROA (Route Origin Authorization)** tại RIR (APNIC, RIPE NCC, ARIN) xác nhận: *"Chỉ duy nhất `AS13335` mới được phép khởi phát tiền tố `198.51.100.0/24` với độ dài tối đa `/24`"*.
- Hầu hết các nhà mạng Tier-1 và IXP Route Server lớn năm 2026 đều bật **RPKI ROV (Route Origin Validation)** mặc định: mọi thông báo BGP mang trạng thái **`Invalid`** (sai ASN gốc hoặc sai độ dài tiền tố cụ thể hơn `maxLength`) bị **Drop ngay tại cửa vào**, không cho phép lan truyền.
- **Giới hạn vẫn còn:** RPKI ROV mới chỉ xác minh **ASN khởi phát (Origin AS)** ở cuối chuỗi `AS_PATH`, chứ chưa xác thực toàn bộ chuỗi các AS trung gian trên đường đi (vốn đòi hỏi BGPsec vẫn rất ít triển khai năm 2026 do chi phí CPU ký/xác thực từng bước). Do đó kỹ sư vẫn cần kết hợp **ASPA (Autonomous System Provider Authorization)** đang lên dần trong chuẩn IETF và hệ thống lọc IRR/PeeringDB.
:::

---

## 2. BGP Anycast, Thuật toán Chọn Tuyến & Bẫy ECMP Khi Thay Đổi Topo

### Lớp 1 — Bài toán & Trực giác thực tế

Nếu bạn vận hành một dịch vụ toàn cầu đặt cụm máy chủ ở 3 nơi: Singapore (`SIN`), Frankfurt (`FRA`) và Virginia (`IAD`). Cách cổ điển là dùng **GeoDNS (DNS-based Traffic Steering)**: gán 3 địa chỉ IP khác nhau (`1.0.0.1` cho châu Á, `2.0.0.1` cho châu Âu, `3.0.0.1` cho châu Mỹ) và dựa vào vị trí IP của resolver DNS người dùng để trả về IP gần nhất.

GeoDNS mắc ba nhược điểm chí mạng:
1. Người dùng thường cấu hình DNS trung gian ở xa (như dùng VPN hoặc DNS công cộng không hỗ trợ EDNS Client Subnet), khiến GeoDNS trả về nhầm châu lục.
2. Khi một trung tâm dữ liệu sập nguồn, trình duyệt và resolver vẫn lưu cache bản ghi DNS cũ suốt thời gian **TTL** (60–300 giây hoặc hơn nếu resolver lì lợm phớt lờ TTL), khiến người dùng tiếp tục đâm đầu vào IP chết.
3. Khó chống đỡ tấn công DDoS khổng lồ vì toàn bộ hỏa lực dội vào đúng một địa chỉ IP duy nhất tại một trung tâm dữ liệu.

**BGP Anycast** đảo ngược hoàn toàn bài toán: **toàn bộ 3 PoP (SIN, FRA, IAD) cùng sử dụng CHUNG MỘT DẢI IP `/24` (ví dụ `198.51.100.0/24`) và đồng loạt quảng bá nó vào bảng định tuyến BGP toàn cầu**. Khi đó, chính các router của hàng chục nghìn ISP trên Trái Đất tự động dẫn gói tin tới PoP có đường đi tốt nhất, phân tán tự nhiên tải người dùng lẫn lưu lượng DDoS ra toàn cầu mà không phụ thuộc vào cache DNS!

### Lớp 2 — Giải phẫu Cơ chế: BGP Path Selection, ECMP & Sự cố Đứt Kết nối TCP

Tại sao BGP Anycast hoạt động trơn tru với **UDP/DNS** (1 gói hỏi – 1 gói đáp phi trạng thái), nhưng lại cực kỳ nguy hiểm với **TCP / QUIC dài hạn** (như tải tệp, kết nối gRPC hay WebSocket) khi có biến động định tuyến? Để hiểu nguyên nhân, hãy xem xét **Quy trình Chọn Đường đi Tốt nhất của BGP (BGP Best Path Selection)** kết hợp với **ECMP (Equal-Cost Multi-Path)** bên trong router mạng:

```text
Thuật toán BGP Best Path (rút gọn các bước quyết định chính):
  1. Highest WEIGHT (Cisco/cục bộ router)
  2. Highest LOCAL_PREF (Chính sách AS: Customer > Peer > Transit)
  3. Locally Originated (tuyến tự sinh ưu tiên hơn tuyến học từ ngoài)
  4. Shortest AS_PATH (Số bước nhảy AS ít nhất -> cơ chế chọn PoP gần nhất!)
  5. Lowest ORIGIN (IGP < EGP < Incomplete)
  6. Lowest MED (Multi-Exit Discriminator)
  7. eBGP over iBGP
  8. Lowest IGP Metric to BGP NEXT_HOP (khoảng cách nội bộ AS)
  ───▶ Nếu hai đường BẰNG NHAU từ bước 1 đến bước 8 ──▶ Kích hoạt ECMP!
```

Khi một router biên của ISP nhìn thấy **hai PoP Anycast có độ dài `AS_PATH` bằng nhau** (ví dụ từ ISP ở Ấn Độ đi sang Singapore mất 2 AS và đi sang Mumbai mất 2 AS với chi phí ngang nhau), nếu router bật tính năng **BGP Multipath (ECMP)**, nó sẽ nạp **cả 2 đường đi** vào bảng chuyển tiếp FIB (*Forwarding Information Base*).

Để tránh các gói tin trong cùng một kết nối TCP bị đánh rơi sai thứ tự (*packet reordering*), router ECMP không chia gói theo kiểu Round-Robin từng gói mà dùng **băm 5-tuple**:
$$\text{PathIndex} = \text{Hash}(\text{SrcIP}, \text{DstIP}, \text{Protocol}, \text{SrcPort}, \text{DstPort}) \bmod K$$

Trong điều kiện mạng ổn định, mọi gói tin thuộc cùng một luồng TCP luôn cho ra cùng một `PathIndex`, đi xuyên suốt tới đúng PoP Singapore. **Thảm họa xảy ra khi:**
1. Một liên kết cáp quang rung lắc (*route flap*) hoặc bạn rút tuyến một PoP, hoặc thêm một PoP mới làm giá trị `K` (hoặc chi phí IGP/AS_PATH) thay đổi!
2. Phép tính $\bmod K$ lập tức đổi kết quả: gói `ACK` hoặc gói dữ liệu tiếp theo của một kết nối TCP **đang `ESTABLISHED` ở PoP Singapore** bỗng dưng bị router ngoài Internet bẻ lái gửi sang **PoP Frankfurt**!
3. PoP Frankfurt **không hề có bản ghi socket TCP đó trong bộ nhớ**, nên nhân Linux tại Frankfurt lập tức trả về gói **`TCP RST` (Reset)** theo đúng RFC 9293 — **chặt đứt kết nối đang truyền tải của người dùng ngay giữa chừng!**

Sự cố này càng nghiêm trọng hơn ngay **bên trong mỗi PoP** khi dùng cụm router biên chia tải ECMP xuống nhiều máy chủ L4 Load Balancer (chúng ta sẽ giải phẫu thuật toán **Google Maglev** trong Chương 2 để giải quyết chính bài toán tối thiểu hóa tỷ lệ xé toạc kết nối này!).

| Tiêu chí Kỹ thuật | GeoDNS (Unicast phân vùng) | BGP Anycast |
| :--- | :--- | :--- |
| **Đơn vị điều hướng** | Bản ghi DNS (theo vị trí Resolver) | Tiền tố BGP nhỏ nhất (`/24` IPv4, `/48` IPv6) |
| **Thời gian chuyển đổi sự cố (Failover)** | Phụ thuộc DNS TTL + trình duyệt cache (`30s` – `300s+`) | Phụ thuộc **BGP Convergence** (`1s` – `30s`, hoặc `<1s` với BFD nội bộ) |
| **Khả năng điều khiển lưu lượng tinh tế** | Rất cao (trả về % theo trọng số, theo từng người dùng) | Khó (chỉ chỉnh thô qua `AS_PATH Prepending`, BGP Communities) |
| **Tính ổn định kết nối TCP dài hạn** | Rất cao (mỗi PoP giữ IP riêng, không bị bẻ lái giữa chừng) | Dễ bị `TCP RST` nếu đường BGP giữa hai PoP dao động (ECMP flap) |
| **Khả năng hấp thụ DDoS L3/L4** | Thấp (tập trung toàn bộ về IP của 1 vùng) | Tuyệt vời (mỗi PoP hấp thụ lưu lượng của vùng lân cận mình) |

### Lớp 3 — Đánh giá 2026 & Trade-offs: BGP Anycast Graceful Shutdown & Kiểm soát Tắc nghẽn Vùng

Vì bất kỳ thay đổi đột ngột nào trên mặt phẳng BGP đều gây mất gói và đứt TCP trong vài giây hội tụ, các mạng Edge lớn năm 2026 (như Cloudflare, Fastly, AWS Global Accelerator) áp dụng hai kỹ thuật bắt buộc:
- **BGP Graceful Shutdown (`WELL-KNOWN COMMUNITY 65535:0` / RFC 8326):** Trước khi bảo trì một PoP, thay vì cắt thẳng phiên BGP (gây hội tụ cưỡng bức mất gói), kỹ sư gắn cộng đồng `65535:0` vào tuyến quảng bá. Các router đối tác nhận diện community này tự động hạ **`LOCAL_PREF` xuống 0**, giúp các router chuyển sang đường dự phòng một cách êm ái trước khi phiên BGP tắt hẳn; đồng thời PoP sắp tắt tiếp tục chuyển tiếp các kết nối cũ qua đường hầm riêng nội bộ (*Anycast state drain*) hoặc để hoàn tất trong vài giây.
- **Unicast Fallback cho Tác vụ Dài (Hybrid Anycast + Unicast):** Với tải tệp dung lượng lớn, kết nối WebSocket hay game streaming nhạy cảm độ trễ/đứt phiên, điểm biên Anycast chỉ tiếp nhận yêu cầu đầu tiên (hoặc xử lý TLS Handshake) rồi cấp một token chuyển hướng (`HTTP 302` / `Alt-Svc`) sang tên miền Unicast của PoP đó, vừa hưởng lợi thế định tuyến gần nhất + chống DDoS của Anycast, vừa bảo toàn 100% tính bền vững của kết nối TCP.

---

## 3. Kiến trúc Edge CDN, PoP Health-Checking & DDoS Scrubbing Centers

### Lớp 1 — Bài toán & Trực giác thực tế

Tại sao các dịch vụ CDN hiện đại đặt máy chủ ở **hơn 300 thành phố (Edge PoP)** trên toàn cầu dù Origin (cơ sở dữ liệu gốc) chỉ đặt tại 1–2 vùng? Hãy tính toán bài toán vật lý của tốc độ ánh sáng trong sợi cáp quang thủy tinh (chiết suất $n \approx 1.47$, tốc độ truyền tín hiệu $\approx 204.000\text{ km/s}$):
- Khoảng cách cáp quang Hà Nội ↔ Virginia (Mỹ) là khoảng `18.000 km` một chiều. Riêng thời gian truyền vật lý khứ hồi tối thiểu đã là $\frac{2 \times 18.000}{204.000} \approx 176\text{ ms}$, cộng thêm độ trễ xếp hàng ở hàng chục router lên tới **`220–260 ms` RTT**.
- Nếu không có Edge PoP, một kết nối **HTTPS cổ điển** (1 RTT TCP + 1–2 RTT TLS 1.3/1.2 + 1 RTT HTTP Request) mất gần **1 giây** chỉ để hiện byte HTML đầu tiên, chưa kể thuật toán kiểm soát tắc nghẽn TCP (**Slow Start**) mất nhiều vòng RTT mới mở rộng được cửa sổ gửi `cwnd`!
- Khi đặt **Edge PoP tại Hà Nội/Singapore** (RTT chỉ `5–20 ms`), kết nối TCP + TLS chấm dứt ngay tại rìa gần người dùng chỉ trong `10–40 ms`. Sau đó, từ Edge PoP đi về Origin, hệ thống dùng **các kết nối TCP dài hạn đã mở sẵn (`Warm Persistent Connection Pool`) có `cwnd` lớn**, kết hợp **Argo / Tiered Caching** chọn đường xương sống riêng ít tắc nghẽn hơn đường Internet công cộng.

### Lớp 2 — Giải phẫu Cơ chế: Anycast PoP Health-Checking & Trung tâm Lọc DDoS (Scrubbing)

Một cái bẫy chết người khi vận hành BGP Anycast là **"Blackholing PoP"**: máy chủ web (Envoy/Nginx) bên trong PoP Singapore bị treo hoặc cạn RAM OOM, nhưng router biên tại Singapore vẫn khỏe mạnh và vẫn phát quảng bá `198.51.100.0/24` ra Internet! Hàng triệu người dùng châu Á vẫn bị BGP đẩy tới Singapore chỉ để nhận lỗi timeout.

Để ngăn thảm họa này, mọi Edge PoP phải chạy kiến trúc **Routing-Coupled Health Check** (thường dùng `BIRD` / `ExaBGP` kết hợp script kiểm tra dịch vụ nội bộ):

```text
+-------------------------------------------------------------------+
| Edge PoP (Singapore)                                              |
|                                                                   |
|  [Service Daemons: Katran L4 + Envoy L7]                          |
|         ▲                                                         |
|         │ HTTP/TCP/Synthetic Probe mỗi 1 giây                     |
|         ▼                                                         |
|  [Health Checker Agent] ──(Trạng thái DOWN 3 lần liên tiếp)       |
|         │                  ──▶ Ra lệnh ExaBGP / BIRD rút tuyến!   |
|         ▼                                                         |
|  [PoP Edge Router (BGP)] ──(Withdraw 198.51.100.0/24)──▶ IXP/ISP  |
+-------------------------------------------------------------------+
```

```python
# Minh họa logic Health-Check Agent điều khiển ExaBGP qua stdout (chạy thực tế ở PoP)
import sys, time, urllib.request

VIP_PREFIX = "198.51.100.0/24"
NEXT_HOP = "185.1.10.25"
PROBE_URL = "http://127.0.0.1:10000/ready"

announced = False
fail_streak = 0
pass_streak = 0

while True:
    healthy = False
    try:
        with urllib.request.urlopen(PROBE_URL, timeout=0.8) as resp:
            healthy = (resp.status == 200)
    except Exception:
        healthy = False

    if healthy:
        fail_streak = 0
        pass_streak += 1
        if not announced and pass_streak >= 3:
            # Phát lệnh vào pipe cho ExaBGP quảng bá tuyến Anycast
            sys.stdout.write(f"announce route {VIP_PREFIX} next-hop {NEXT_HOP}\n")
            sys.stdout.flush()
            announced = True
    else:
        pass_streak = 0
        fail_streak += 1
        if announced and fail_streak >= 2:
            # Rút tuyến ngay lập tức để BGP đẩy lưu lượng sang PoP khác!
            sys.stdout.write(f"withdraw route {VIP_PREFIX} next-hop {NEXT_HOP}\n")
            sys.stdout.flush()
            announced = False
    time.sleep(1.0)
```

Cơ chế tương tự cũng là trái tim của **DDoS Scrubbing Center (Trung tâm Lọc Lưu lượng)** khi một trung tâm dữ liệu Unicast hoặc một PoP nhỏ bị tấn công **Volumetric DDoS** (như UDP Amplification hoặc SYN Flood 500 Gbps — vượt quá băng thông cổng cáp quang của PoP):

```text
[1. Khi bình thường]
   Internet ──────────────────────────────────────▶ Origin DC (198.51.100.0/24)

[2. Khi bị tấn công 500 Gbps — Kích hoạt BGP Diversion]
   Scrubbing Center (Anycast toàn cầu) quảng bá 198.51.100.0/24 (hoặc /24 cụ thể hơn!)
   Internet (Gói sạch + Gói DDoS)
        │
        ▼
   [Scrubbing Center PoPs: XDP / Hardware FPGA / Flowspec]
        ├──▶ Drop 495 Gbps lưu lượng bẩn (SYN flood, DNS/NTP amp, sai chữ ký TCP)
        └──▶ 5 Gbps lưu lượng SẠCH
                  │ (Đóng gói vào đường hầm GRE / IP-in-IP)
                  ▼
             Origin DC (nhận qua GRE, giải mã và trả phản hồi thẳng về Internet qua DSR!)
```

Trong kiến trúc Scrubbing trên, lưu ý hai cơ chế phối hợp tuyệt đẹp:
1. **BGP Diversion + Longest Prefix Match:** Trung tâm lọc phát quảng bá tiền tố `/24` chứa IP nạn nhân (nếu bình thường Origin quảng bá `/22` hay `/23`, luật *Longest Prefix Match* của BGP đảm bảo 100% Internet đổi hướng về Scrubbing Center trong vài giây; hoặc dùng **BGP Flowspec — RFC 8955** để yêu cầu thẳng router nhà mạng drop/rate-limit gói UDP cổng `53`/`123` ngay từ biên ISP!).
2. **Đóng gói Bất đối xứng (GRE Tunnel In, Direct Return Out):** Scrubbing Center chỉ đẩy 5 Gbps lưu lượng **sạch** qua đường hầm **GRE** về Origin DC. Sau khi xử lý xong, Origin DC **không gửi phản hồi ngược lại qua đường hầm GRE** (tránh tốn băng thông hai chiều và độ trễ đi vòng), mà đẩy thẳng phản hồi ra cổng Internet địa phương của mình (mô hình trả về trực tiếp — tiền đề của **DSR** ở Chương 2!). Lúc này kỹ sư phải đặc biệt chú ý giảm **MTU trên giao diện GRE** (thường còn `1476 byte` nếu GRE 24 byte, hoặc `1400 byte` cho an toàn) và bật **TCP MSS Clamping**, nếu không các gói phản hồi lớn bị kẹt vì DF (*Don't Fragment*) khi router trung gian chặn ICMP Fragmentation Needed!

### Lớp 3 — Đánh giá 2026 & Trade-offs: Edge Compute, Always-On Scrubbing & Rào cản Băng thông

:::modern2026 Từ CDN Cache Tĩnh đến Always-On Anycast Edge Compute năm 2026 | status=evolved
Kiến trúc **On-Demand BGP Scrubbing** (chỉ định tuyến qua trung tâm lọc khi phát hiện tấn công) từng là tiêu chuẩn tiết kiệm chi phí, nhưng bộc lộ hai điểm yếu lớn trước các cuộc tấn công **Carpet Bombing / Pulse Wave DDoS** hiện đại (tấn công chớp nhoáng 30 giây rồi tắt, lặp lại liên tục nhanh hơn thời gian hội tụ BGP):
- Khi chưa kịp hội tụ BGP để chuyển hướng sang Scrubbing Center, Origin DC đã nghẽn cứng và sập trong 10 giây đầu tiên.
- Việc chuyển hướng đột ngột sang Scrubbing Center gây thay đổi độ trễ và có thể rớt các phiên TCP đang chạy.

Vì vậy, chuẩn mực hạ tầng biên năm **2026** chuyển sang mô hình **Always-On Anycast Edge + Programmable Data Plane**:
- Mọi lưu lượng đi **luôn luôn** qua lớp Anycast Edge (nơi kết hợp sẵn L4 **XDP/eBPF** lọc DDoS ở tốc độ dòng 100+ Gbps trên mỗi PoP + Reverse Proxy L7 **Envoy/Pingora** + **Edge Compute** chạy V8 Isolates / WebAssembly ngay tại PoP).
- Origin DC không còn phơi địa chỉ IP công cộng ra Internet mà chỉ chấp nhận lưu lượng từ dải IP của lớp Edge hoặc đi xuyên qua **đường hầm WireGuard / Cloudflare Tunnel / Tailscale** khởi tạo từ bên trong ra, triệt tiêu hoàn toàn nguy cơ lộ IP gốc để kẻ tấn công đánh thẳng vào Origin.
:::

---

Như vậy, gói tin của chúng ta đã vượt qua hàng chục hệ thống tự trị ASN và các cổng switch IXP, được định tuyến BGP Anycast đưa an toàn tới đúng trung tâm dữ liệu PoP gần nhất. Ngay tại cửa vào PoP đó, gói tin không đi thẳng vào ứng dụng web mà chạm mặt tầng phòng tuyến và chia tải đầu tiên: **Cân bằng tải L4 (DSR · Google Maglev)** và **Reverse Proxy L7 (Nginx · Envoy)** — chủ đề trung tâm của **Chương 2**.
