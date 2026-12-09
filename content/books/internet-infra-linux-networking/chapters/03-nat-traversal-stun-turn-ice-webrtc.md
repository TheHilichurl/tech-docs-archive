# Chương 3: Xuyên thấu NAT (STUN · TURN · ICE) & Truyền tải Thời gian Thực WebRTC

Ở Chương 1 và Chương 2, gói tin luôn đi theo hướng thuận tự nhiên của Internet: Client chủ động mở kết nối tới một địa chỉ IP công cộng bất biến (VIP) của máy chủ Edge. Thế nhưng hàng tỷ thiết bị người dùng hiện đại — điện thoại 4G/5G, laptop sau Wi-Fi gia đình, máy tính văn phòng — đều không hề sở hữu một địa chỉ IPv4 công cộng nào. Chúng ẩn mình sau ít nhất một (hoặc thậm chí hai) lớp **NAT (Network Address Translation)** và **CGNAT (Carrier-Grade NAT)**.

Khi hai thiết bị này muốn thiết lập kết nối ngang hàng trực tiếp (**Peer-to-Peer**) cho cuộc gọi video **WebRTC**, truyền tệp hay đồng bộ lưới **VPN Mesh**, chúng rơi vào nghịch lý "con gà và quả trứng": **máy A không biết IP:Port công cộng của máy B ở đâu để gửi gói đầu tiên, và kể cả có biết thì router NAT trước mặt máy B cũng thẳng tay vứt bỏ mọi gói tin lạ từ bên ngoài nếu máy B chưa từng gửi gói ra tới đúng địa chỉ đó!** Chương này bóc tách phân loại hành vi NAT theo chuẩn RFC 4787, giải phẫu từng byte gói tin **STUN / TURN**, thuật toán đục lỗ **ICE (RFC 8445)** và ngăn xếp truyền tải **WebRTC (`DTLS-SRTP`, `SCTP`)**.

---

## 1. Tại sao CGNAT và Symmetric NAT Phá vỡ Kết nối P2P?

### Lớp 1 — Bài toán & Trực giác thực tế

Trong mạng gia đình bình thường, router Wi-Fi nhà bạn có một địa chỉ IP công cộng (ví dụ `14.161.22.10`) còn laptop của bạn nhận IP nội bộ (`192.168.1.10:50000`). Khi bạn gửi một gói UDP ra ngoài, router sửa địa chỉ nguồn thành `14.161.22.10:41200` và ghi nhớ vào bảng ánh xạ NAT.

Với mạng di động 4G/5G và nhiều nhà mạng cáp quang hiện nay, tình trạng cạn kiệt IPv4 khiến bản thân **router nhà bạn cũng không còn IP công cộng nữa**, mà chỉ nhận một IP dùng chung nội bộ nhà mạng thuộc dải **CGNAT (`100.64.0.0/10` theo RFC 6598)**. Như vậy gói tin đi qua **2 tầng NAT lồng nhau (Double NAT)**: `192.168.1.10 -> 100.64.18.5 -> 203.0.113.77`. Đáng sợ hơn nữa là cách bộ định tuyến cấp phát cổng ánh xạ ở hai tình huống:
- Ở **Router dễ tính (Endpoint-Independent Mapping)**: hễ laptop dùng cùng socket `192.168.1.10:50000` gửi đi đâu (tới máy chủ STUN hay tới Peer B), router đều giữ nguyên đúng một cổng công cộng `41200`. Vậy chỉ cần hỏi máy chủ STUN xem cổng của mình là bao nhiêu (`41200`) rồi nhắn cho Peer B qua kênh báo hiệu (WebSocket/SIP), Peer B bắn gói tới `14.161.22.10:41200` là trúng!
- Ở **Symmetric NAT (Endpoint-Dependent Mapping)**: cứ mỗi lần laptop dùng cùng socket `50000` gửi gói tới **một đích IP:Port mới**, router NAT lại **sinh ngẫu nhiên một cổng công cộng hoàn toàn khác**! Hỏi máy chủ STUN thấy cổng `41200`, nhưng khi quay sang gửi cho Peer B thì router lại đổi sang cổng `49817`. Cổng `41200` mà Peer B cố bắn tới hoàn toàn vô dụng hoặc bị từ chối!

### Lớp 2 — Giải phẫu Cơ chế: Phân loại Mapping vs Filtering theo RFC 4787

Trong tài liệu cũ (RFC 3489) thường phân loại NAT thành 4 tên gọi gây nhầm lẫn (*Full Cone, Restricted Cone, Port Restricted Cone, Symmetric*). Chuẩn kỹ thuật hiện đại (**RFC 4787**) tách hành vi của một bộ NAT UDP thành **hai trục độc lập hoàn toàn**:

1. **Hành vi Ánh xạ (NAT Mapping Behavior — Chiều đi ra):** Khi socket nội bộ `(X:x)` gửi gói tới đích `(Y1:y1)` và sau đó gửi tới đích `(Y2:y2)`, cổng công cộng được cấp có thay đổi không?
   - **Endpoint-Independent Mapping (EIM):** Giữ nguyên một cặp `(X':x')` cho mọi đích `Y`. *Đây là điều kiện vàng giúp STUN dự đoán đúng cổng cho P2P!*
   - **Address-Dependent Mapping (ADM):** Đổi cổng `x'` nếu IP đích `Y2 != Y1`.
   - **Address and Port-Dependent Mapping (APDM — tức Symmetric NAT):** Đổi cổng `x'` mỗi khi *hoặc IP đích hoặc Port đích* thay đổi (`(Y2:y2) != (Y1:y1)`).

2. **Hành vi Lọc (NAT Filtering Behavior — Chiều đi vào):** Khi đã có ánh xạ `(X:x) <-> (X':x')` do đã gửi gói tới `(Y1:y1)`, gói tin từ một đích khác `(Y2:y2)` bắn vào `(X':x')` có được cho qua không?
   - **Endpoint-Independent Filtering (EIF):** Cho phép bất kỳ ai trên Internet gửi vào `(X':x')`.
   - **Address-Dependent Filtering (ADF):** Chỉ cho phép gói từ đúng IP `Y1` (bất kỳ cổng nào của `Y1`) đi vào.
   - **Address and Port-Dependent Filtering (APDF):** Chỉ cho phép gói có nguồn trùng khít cả IP `Y1` lẫn cổng `y1` mà `X` đã từng gửi tới trước đó.

```text
KỊCH BẢN A: EIM + APDF (NAT gia đình phổ biến)     KỊCH BẢN B: Symmetric NAT (APDM + APDF)
===============================================     ==========================================
Peer A (192.168.1.10:50000)                         Peer A (192.168.1.10:50000)
  ├── Gửi STUN (198.51.100.2:3478)                    ├── Gửi STUN (198.51.100.2:3478)
  │   ==> NAT A cấp: 198.51.100.42:41200              │   ==> NAT A cấp: 198.51.100.42:41200
  └── Gửi Peer B (203.0.113.80:60100)                 └── Gửi Peer B (203.0.113.80:60100)
      ==> NAT A VẪN DÙNG: 198.51.100.42:41200!            ==> NAT A ĐỔI SANG: 198.51.100.42:49817!
      (Vì Mapping là Endpoint-Independent)                (Peer B gửi về :41200 -> BỊ DROP!)
```

Dưới đây là ma trận quyết định khả năng **đục lỗ UDP trực tiếp (Direct Hole Punching)** giữa hai thiết bị Peer A và Peer B:

| NAT của Peer A \ NAT của Peer B | **EIM (Cone)** | **Symmetric (APDM — Không đoán được cổng)** |
| :--- | :--- | :--- |
| **EIM (Cone)** | **Thành công (~95%+)** — Cả hai đều giữ cố định cổng `x'` mà STUN nhìn thấy; chỉ cần bắn chéo gói vào nhau để mở khóa bộ lọc APDF. | **Thành công** (miễn là Peer B *gửi gói đi trước* vào cổng `x'` cố định của A, khi đó NAT của A học được cổng mới `49817` của B qua gói STUN đến — gọi là *Peer-Reflexive Candidate*!). |
| **Symmetric (APDM)** | **Thành công** (tương tự, Peer A bắn vào cổng cố định của B để B học được cổng thực tế mới của A). | **THẤT BẠI (~99%)** — Cả hai bên đều đổi cổng sang số ngẫu nhiên mới khi bắn tới nhau, không bên nào đoán được cổng mở sẵn của bên kia → **Bắt buộc chuyển tiếp qua TURN Relay!** |

### Lớp 3 — Đánh giá 2026 & Trade-offs: Làn sóng CGNAT trên 5G & Vai trò IPv6

:::modern2026 CGNAT, Symmetric NAT & IPv6 Dual-Stack trong Hạ tầng 2026 | status=valid
Mặc dù **IPv6** đã đạt tỷ lệ phổ cập trên 45–50% lưu lượng Internet toàn cầu vào năm **2026** (đặc biệt trên mạng di động LTE/5G nơi mỗi điện thoại nhận hẳn một tiền tố `/64` công cộng không cần NAT!), tỷ lệ người dùng doanh nghiệp, Wi-Fi công cộng và một số ISP cố định vẫn chạy IPv4-only sau **CGNAT + Symmetric NAT** (cùng tường lửa Stateful chặn toàn bộ kết nối đến chưa được khởi tạo từ trong ra trên cả IPv6!).
Do đó:
- Ngay cả khi có IPv6, cơ chế kiểm tra xuyên thấu **ICE** vẫn **bắt buộc** để mở khóa trạng thái stateful firewall ở cả hai đầu.
- Trên mạng di động CGNAT chạy IPv4, các nhà mạng thường đặt **thời gian sống của bảng ánh xạ UDP (UDP NAT Binding Timeout)** rất ngắn (chỉ `30–60 giây`, có nơi `15 giây`), buộc các ứng dụng WebRTC hoặc VPN phải gửi **Keepalive / STUN Consent Freshness** định kỳ mỗi `15–25 giây` để tránh bị nhà mạng âm thầm xóa mất lỗ NAT đang dùng!
:::

---

## 2. Giao thức STUN & TURN: Giải phẫu Khung Gói tin & Chuyển tiếp

### Lớp 1 — Bài toán & Trực giác thực tế

Để giải quyết hai mảnh ghép của bài toán NAT ở trên, cộng đồng IETF chuẩn hóa hai giao thức song hành chạy trên cùng nền tảng gói tin nhị phân gọn nhẹ:
- **STUN (Session Traversal Utilities for NAT — RFC 8489):** Chiếc "gương soi" siêu nhẹ. Thiết bị gửi một gói UDP `20 byte` lên máy chủ STUN công cộng (cổng `3478`); máy chủ STUN không lưu trạng thái gì mà chỉ đọc địa chỉ nguồn ở tầng IP/UDP của gói tin vừa đến, gói lại thành thuộc tính `XOR-MAPPED-ADDRESS` và trả về ngay. Nhờ vậy thiết bị biết được IP:Port công cộng mà NAT vừa gán cho mình.
- **TURN (Traversal Using Relays around NAT — RFC 8656):** "Trạm chuyển tiếp" bắt buộc khi hai bên đều nằm sau Symmetric NAT (hoặc tường lửa chặn UDP trực tiếp). Một bên xác thực với máy chủ TURN (dùng cơ chế tài khoản dài hạn hoặc mật khẩu tạm thời *TURN REST API*), thuê hẳn một địa chỉ IP:Port công cộng trên máy chủ TURN (`Relay Candidate`) để máy chủ TURN đứng giữa nhận gói từ bên này và đẩy sang bên kia.

### Lớp 2 — Giải phẫu Cơ chế: Cấu trúc Byte Header STUN & Mã hóa `XOR-MAPPED-ADDRESS`

Tại sao STUN không gửi thẳng IP và Port dạng rõ (*clear text*) trong phần payload mà lại phải thực hiện phép **XOR**? Câu trả lời xuất phát từ một lỗi kinh điển của các router giá rẻ tích hợp **SIP ALG (Application Level Gateway)**: các router này tò mò soi vào payload UDP, hễ thấy 4 byte giống hệt địa chỉ IP nội bộ/công cộng của mình là tự tiện viết lại payload, làm hỏng dữ liệu hoặc chữ ký toàn vẹn của giao thức! Phép XOR với **Magic Cookie `0x2112A442`** ngụy trang hoàn toàn IP và Port khỏi mắt của các ALG thô sơ đó.

```text
 0                   1                   2                   3
 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|0 0|     STUN Message Type     |         Message Length        |  <- 4B: 2 bit đầu LUÔN là 00!
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|                   Magic Cookie (0x2112A442)                   |  <- 4B: Hằng số nhận dạng STUN
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|                                                               |
|                     Transaction ID (96 bits)                  |  <- 12B: Mã giao dịch ngẫu nhiên
|                                                               |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|                     Attributes (TLV format)...                |  <- 0x0020 XOR-MAPPED-ADDRESS
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
```

Hãy quan sát cách tính chính xác từng bit của thuộc tính **`XOR-MAPPED-ADDRESS` (`Type = 0x0020`)** cho một địa chỉ công cộng quan sát được là **`198.51.100.42:41200`**:
- **Port gốc:** `41200` = `0xA0F0`. Lấy 16 bit cao của Magic Cookie (`0x2112`):
  $$\text{X-Port} = \text{0xA0F0} \oplus \text{0x2112} = \text{0x81E2}$$
- **IPv4 gốc:** `198.51.100.42` = `0xC633642A`. Lấy toàn bộ 32 bit Magic Cookie (`0x2112A442`):
  $$\text{X-Address} = \text{0xC633642A} \oplus \text{0x2112A442} = \text{0xE721C068}$$

Đoạn mã Python sau minh họa cách tự đóng gói một gói **STUN Binding Request** `20 byte` thô và giải mã trực tiếp `XOR-MAPPED-ADDRESS` từ phản hồi của máy chủ STUN thực tế:

```python
import os, socket, struct

MAGIC_COOKIE = 0x2112A442

def stun_discover(stun_host: str = "stun.l.google.com", stun_port: int = 19302):
    tx_id = os.urandom(12)
    # Header 20 byte: Type=0x0001 (Binding Request), Length=0, Magic Cookie, 12B Transaction ID
    req = struct.pack("!HHI12s", 0x0001, 0, MAGIC_COOKIE, tx_id)

    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.settimeout(3.0)
    sock.sendto(req, (stun_host, stun_port))
    data, _ = sock.recvfrom(2048)

    msg_type, msg_len, cookie, resp_tx = struct.unpack("!HHI12s", data[:20])
    assert msg_type == 0x0101 and cookie == MAGIC_COOKIE and resp_tx == tx_id

    offset = 20
    while offset < 20 + msg_len:
        attr_type, attr_len = struct.unpack("!HH", data[offset:offset+4])
        val = data[offset+4 : offset+4+attr_len]
        if attr_type == 0x0020:  # XOR-MAPPED-ADDRESS
            _, family, xport, xaddr = struct.unpack("!BBHI", val[:8])
            if family == 0x01:  # IPv4
                pub_port = xport ^ (MAGIC_COOKIE >> 16)
                pub_ip_int = xaddr ^ MAGIC_COOKIE
                pub_ip = socket.inet_ntoa(struct.pack("!I", pub_ip_int))
                return pub_ip, pub_port
        # Các thuộc tính STUN luôn căn chỉnh bội số 4 byte (padding 4B)
        offset += 4 + ((attr_len + 3) & ~3)
    return None
```

Khi STUN bó tay (cả hai đầu đều sau Symmetric NAT hoặc tường lửa chặn UDP), **TURN** mở rộng chính định dạng thông điệp STUN đó qua chuỗi lệnh kiểm soát chi phí băng thông:
1. **`Allocate` (Xác thực HMAC-SHA1 `MESSAGE-INTEGRITY`):** Thuê một socket trên máy chủ TURN (`203.0.113.99:55100`) với thời gian sống `Lifetime = 600s` (phải gửi `Refresh` định kỳ).
2. **`CreatePermission`:** Chỉ cho phép các IP đối tác hợp lệ gửi dữ liệu qua cổng thuê này — chống biến máy chủ TURN thành proxy mở cho kẻ tấn công lạm dụng.
3. **`Send` / `Data` Indication vs `ChannelBind`:** Ban đầu dữ liệu đi trong gói TURN có overhead lớn (`36+ byte` TLV header); để tối ưu hóa hàng nghìn gói âm thanh/video mỗi giây, TURN cho phép ánh xạ một cặp địa chỉ đích vào số hiệu 16-bit **`ChannelNumber`** (`0x4000..0x7FFF`) — khi đó mọi gói **ChannelData** chỉ tốn đúng **4 byte** tiêu đề bọc ngoài!

### Lớp 3 — Đánh giá 2026 & Trade-offs: Chi phí Băng thông TURN & Vượt Tường lửa qua TURN-over-TLS

Vận hành **STUN** gần như **miễn phí** (một máy chủ nhỏ `2 vCPU` xử lý được hàng trăm nghìn gói Binding `20 byte`/giây không tốn trạng thái). Ngược lại, **TURN cực kỳ đắt đỏ**: toàn bộ luồng video `2–4 Mbps` của cuộc gọi phải đi vòng lên máy chủ TURN rồi đi xuống, nhân đôi chi phí băng thông egress đám mây! Do đó mọi hệ thống chuyên nghiệp (như LiveKit, Jitsi, Discord, Google Meet) đều tối ưu để tỷ lệ phải dùng TURN giữ ở mức thấp (`~10–15%` tổng phiên), nhưng luôn triển khai TURN trên cả **UDP 3478**, **TCP 443** và **TURN-over-TLS 443** (ngụy trang thành lưu lượng HTTPS tiêu chuẩn) để cứu các người dùng ngồi trong mạng doanh nghiệp có tường lửa chặn mọi cổng ngoài trừ `443`.

---

## 3. Thuật toán ICE: Thu thập Ứng viên, Tính điểm Ưu tiên & Nhịp Đục lỗ UDP

### Lớp 1 — Bài toán & Trực giác thực tế

Một máy tính hiện đại thường có nhiều card mạng (Wi-Fi, Ethernet, giao diện VPN ảo, IPv4 và IPv6), cộng thêm địa chỉ STUN và địa chỉ TURN. Làm sao hai thiết bị tự động chọn ra **đường kết nối nhanh nhất và rẻ nhất** (ưu tiên chạy nội bộ LAN nếu cùng phòng, nhì là P2P qua Internet, cuối cùng mới bất đắc dĩ dùng TURN Relay) mà không cần người dùng cấu hình tay bất kỳ thứ gì?

**ICE (Interactive Connectivity Establishment — RFC 8445)** biến bài toán kết nối ngang hàng thành một **cuộc đua thăm dò có thứ tự ưu tiên**: thay vì đoán mò trước xem mạng nhà ai là Cone hay Symmetric, ICE thu thập mọi địa chỉ khả dĩ (**Candidates**), ghép cặp giữa hai bên, sắp xếp từ tốt nhất đến tệ nhất, rồi lần lượt gửi các gói **STUN Binding Check** theo nhịp thời gian đều đặn (*pacing*) để tự phát hiện đường đi thực sự thông suốt!

### Lớp 2 — Giải phẫu Cơ chế: 4 Loại Ứng viên, Công thức RFC 8445 & Hole Punching

:::concept Giải phẫu Quy trình 5 Bước & Công thức Tính điểm ICE (RFC 8445)
ICE phân loại 4 loại ứng viên theo thứ tự ưu tiên giảm dần (`type_preference`):
1. **`host` (`type_pref = 126`):** Địa chỉ IP cục bộ gắn thẳng trên card mạng thiết bị (ví dụ `192.168.1.10:50000` hoặc IPv6 công cộng). Nếu hai máy chung mạng LAN hoặc cùng có IPv6 mở, đây là đường nhanh nhất (0 bước NAT, 0 chi phí relay).
2. **`prflx` (`type_pref = 110` — Peer-Reflexive):** Địa chỉ NAT thực tế mà đối phương bất ngờ phát hiện ra khi nhận gói kiểm tra STUN đến từ một cổng lạ (cứu tinh khi một bên là Symmetric NAT!).
3. **`srflx` (`type_pref = 100` — Server-Reflexive):** Địa chỉ IP:Port công cộng do máy chủ STUN báo về (`198.51.100.42:41200`).
4. **`relay` (`type_pref = 0`):** Địa chỉ thuê trên máy chủ TURN (`203.0.113.99:55100`). Luôn đứng bét bảng để chỉ kích hoạt khi các đường trực tiếp thất bại.

Mỗi ứng viên được chấm một giá trị **Priority 32-bit** theo đúng công thức chuẩn **RFC 8445 Section 5.1.2.1**:
$$\text{priority} = 2^{24} \times \text{type\_preference} + 2^{8} \times \text{local\_preference} + (256 - \text{component\_id})$$

Sau khi trao đổi danh sách ứng viên qua kênh báo hiệu (**SDP Offer/Answer**), hai bên ghép từng ứng viên của mình với từng ứng viên của đối phương thành các **Candidate Pairs** và chấm điểm **Pair Priority 64-bit** (với $G$ là điểm ứng viên của *Controlling Agent*, $D$ là của *Controlled Agent*):
$$\text{pair\_priority} = 2^{32} \times \min(G, D) + 2 \times \max(G, D) + \begin{cases} 1 & \text{nếu } G > D \\ 0 & \text{ngược lại} \end{cases}$$
:::

Tại sao công thức ghép cặp lại dùng $\min(G, D)$ nhân với $2^{32}$? Hãy nghĩ xem: nếu cặp đôi là `(host của A, relay của B)`, dù `host` của A rất cao ($G = 2130706431$) nhưng `relay` của B lại bằng $0$ ($D = 16777215$), thực chất gói tin vẫn phải đi qua máy chủ TURN đắt đỏ! Dùng $\min(G, D)$ đảm bảo **mọi cặp có dính tới `relay` đều bị đẩy xuống đáy danh sách**, nhường chỗ cho các cặp `(srflx, srflx)` hoặc `(host, srflx)` chạy thử trước!

Cơ chế **Hole Punching (Đục lỗ đồng thời)** trong pha **Connectivity Checks** diễn ra theo trình tự cực kỳ chính xác để qua mặt bộ lọc **APDF** của cả hai router NAT:

```text
Peer A (NAT A: EIM+APDF)             Kênh Báo hiệu (WebSocket)            Peer B (NAT B: EIM+APDF)
192.168.1.10:50000                     (Trao đổi SDP Candidates)            10.0.0.20:60000
Pub: 198.51.100.42:41200                                                    Pub: 203.0.113.80:60100
        │                                                                            │
        │=========(1) ICE Check 1: Gửi STUN Binding tới 203.0.113.80:60100 =========▶│ (Bị NAT B DROP
        │  [NAT A ghi nhận bảng: cho phép 203.0.113.80:60100 trả về :41200!]         │  vì B chưa gửi ra!)
        │                                                                            │
        │◀========(2) ICE Check 1: Gửi STUN Binding tới 198.51.100.42:41200 =========│
        │  [XUYÊN THỦNG NAT A thành công vì NAT A đã mở lỗ ở bước (1)!]              │ [NAT B ghi nhận mở lỗ
        │                                                                            │  cho 198.51.100.42:41200!]
        │=========(3) Trả STUN Binding Success + USE-CANDIDATE ====================▶│
        │  [XUYÊN THỦNG NAT B thành công!]                                           │
        ▼                                                                            ▼
   [CẶP P2P TRỰC TIẾP ĐÃ THÔNG SUỐT! Chuyển thẳng sang DTLS-SRTP Handshake]
```

Lưu ý chi tiết **Pacing & TTL** sống còn khi đục lỗ:
- ICE **không bắn ồ ạt 100 cặp ứng viên cùng một micro-giây** (sẽ kích hoạt bộ chống bão UDP flood / tràn bảng NAT của router rẻ tiền và làm rớt gói). Chuẩn RFC 8445 quy định **Pacing Interval $T_a$** (thường mỗi `20–50 ms` mới phát 1 gói kiểm tra cho cặp tiếp theo).
- **Trickle ICE:** Thay vì chờ `2–3 giây` gom xong toàn bộ phản hồi STUN và TURN Allocate mới gửi SDP Offer, **Trickle ICE** gửi ngay danh sách `host` từ mili-giây thứ 0 và bắn dần từng ứng viên `srflx`/`relay` qua WebSocket ngay khi vừa thu được, cắt giảm một nửa thời gian thiết lập cuộc gọi.

### Lớp 3 — Đánh giá 2026 & Trade-offs: ICE-TCP, Pacing & Consent Freshness

Một bẫy hay gặp trên thực tế là khi đục lỗ thành công, ứng dụng ngừng gửi kiểm tra STUN. Nếu người dùng ở mạng di động tạm ngừng nói chuyện (Silence Suppression) trong `30 giây`, bảng ánh xạ NAT nhà mạng có thể hết hạn và tự đóng lại! Do đó **RFC 7675 (STUN Consent Freshness)** bắt buộc các trình duyệt WebRTC liên tục gửi gói STUN Binding Request có kiểm tra xác thực mỗi `4–6 giây` trong suốt cuộc gọi — vừa giữ lỗ NAT luôn mở, vừa phát hiện tức thì nếu bên kia sập mạng để ngắt luồng truyền tải. Đồng thời, trong năm 2026, chuẩn **ICE-TCP (RFC 6544)** và kết nối TURN-over-TLS giữ vai trò phao cứu sinh bắt buộc cho các mạng doanh nghiệp siết chặt toàn bộ cổng UDP.

---

## 4. Ngăn xếp Truyền tải WebRTC: DTLS-SRTP, SCTP & Dồn kênh trên 1 Cổng UDP

### Lớp 1 — Bài toán & Trực giác thực tế

Một khi ICE đã đục lỗ thông suốt được **đúng một cặp IP:Port UDP** giữa Peer A và Peer B, cuộc gọi WebRTC không hề muốn đi xin thêm cổng thứ hai cho âm thanh, cổng thứ ba cho video và cổng thứ tư cho chat/truyền tệp (vì mỗi cổng mới lại phải đục lỗ NAT lại từ đầu!). Hơn nữa, cả hai trình duyệt không có chứng chỉ CA hợp lệ gắn với IP gia đình để bắt tay TLS truyền thống. Vậy WebRTC làm thế nào để vừa **mã hóa an toàn**, vừa **truyền cả video thời gian thực (chấp nhận mất gói)** lẫn **dữ liệu tin cậy (`DataChannel`)** trên **duy nhất một cổng UDP**?

### Lớp 2 — Giải phẫu Cơ chế: Kiến trúc Xếp chồng & Dồn kênh RFC 7983

```text
+-----------------------------------------------------------------------+
| Ứng dụng WebRTC:  [ Audio / Video Media ]       [ RTCDataChannel ]    |
|                          │                              │             |
|                   RTP / RTCP Frames                 SCTP Messages     |
|                          │                              │             |
|              SRTP (AES-GCM / Chống phát lại)      DTLS 1.2 / 1.3      |
|                          │                              │             |
|                          └──────────┬───────────────────┘             |
|                                     ▼                                 |
|        [ Demultiplexer RFC 7983 trên CÙNG 1 Socket UDP (ICE) ]        |
|        (Kiểm tra Byte đầu tiên: STUN [0..3], DTLS [20..63], RTP [128..191])
+-----------------------------------------------------------------------+
```

Hãy quan sát 3 mảnh ghép kiến trúc hoạt động nhịp nhàng bên trong ngăn xếp trên:
1. **Xác thực Ngang hàng không cần CA (`DTLS Fingerprint` qua SDP):** Vì Peer A không có chứng chỉ CA cho IP nhà riêng `198.51.100.42`, Peer A tự sinh một cặp khóa ECDSA/RSA tạm thời ngay trong trình duyệt, tính mã băm **SHA-256 Fingerprint** của chứng chỉ tự ký đó, rồi gửi qua kênh báo hiệu bảo mật (HTTPS/WSS SDP): `a=fingerprint:sha-256 4A:8F:...`. Khi bắt tay **DTLS (Datagram TLS)** trực tiếp trên đường UDP vừa đục lỗ xong, hai bên đối chiếu chứng chỉ nhận được với Fingerprint trong SDP — chặn đứng tấn công xen giữa MITM trên đường P2P.
2. **Tách biệt Chìa khóa & Luồng Dữ liệu (`DTLS-SRTP` — RFC 5764):** Tại sao WebRTC không mã hóa từng khung hình video thẳng bằng gói tin DTLS mà lại chỉ dùng DTLS để trao đổi khóa rồi chuyển sang **SRTP (Secure RTP)**? Vì tiêu đề bản ghi của DTLS dài hơn và không tối ưu cho **giải mã độc lập từng khung hình + nén tiêu đề RTP (Header Compression)**. Ngay sau khi DTLS Handshake hoàn tất, hai bên dùng hàm xuất khóa (`TLS-Exporter`) trích xuất khóa phiên đối xứng đưa cho tầng **SRTP** (mã hóa bằng `AEAD_AES_128_GCM`) để bảo vệ các gói âm thanh/hình ảnh độ trễ cực thấp (không gửi lại gói mất).
3. **Kênh Dữ liệu Linh hoạt (`SCTP over DTLS` — RFC 8261):** Cho các ứng dụng chat, truyền tệp hoặc đồng bộ trạng thái game trong `RTCDataChannel`, WebRTC không dùng TCP (vì không chạy được trong luồng UDP đã đục lỗ, dễ bị *Head-of-Line Blocking* toàn cục) mà bọc giao thức **SCTP (Stream Control Transmission Protocol)** chạy bên trên lớp mã hóa DTLS. SCTP cho phép chạy nhiều luồng (*streams*) độc lập song song trên một kết nối và cấu hình linh hoạt trên từng kênh: vừa có thể tin cậy + đúng thứ tự (như TCP cho gửi tệp), vừa có thể cấu hình không thứ tự + giới hạn số lần thử lại (`maxRetransmits: 0` cho tọa độ nhân vật game!).
4. **Dồn kênh Tự động (RFC 7983):** Làm sao bộ thu nhận trên cùng một socket UDP phân biệt ngay lập tức gói vừa tới là **STUN Keepalive**, **bắt tay DTLS** (chứa cả SCTP DataChannel) hay **khung media SRTP** chỉ trong vài nano-giây? Bí quyết nằm ở **byte đầu tiên ($B_0$) của phần payload UDP**:
   - Nếu $0 \le B_0 \le 3$: Gói **STUN** (nhờ 2 bit đầu của STUN header luôn là `00`!).
   - Nếu $20 \le B_0 \le 63$: Bản ghi **DTLS** (ContentType `20..23` hoặc các giá trị dự phòng).
   - Nếu $128 \le B_0 \le 191$: Gói **RTP / RTCP** (vì 2 bit phiên bản RTP luôn là `10`, tức `0b10xxxxxx` nằm từ `128` đến `191`).

### Lớp 3 — Đánh giá 2026 & Trade-offs: SFU (Selective Forwarding Unit) & WebTransport

Trong thực tế năm **2026**, mô hình **Pure P2P Mesh** của WebRTC chỉ mở rộng tối đa cho nhóm nhỏ `3–4` người (vì với $N$ người, mỗi thiết bị phải tự nén và upload $N-1$ luồng video riêng biệt, nhanh chóng làm nghẽn băng thông upload gia đình và sập pin điện thoại). Các nền tảng họp trực tuyến lớn đều dùng kiến trúc **SFU (Selective Forwarding Unit)**: mỗi máy chỉ kết nối ICE + DTLS-SRTP tới **1 máy chủ SFU duy nhất** (vẫn tận dụng toàn bộ bộ giao thức ở Chương này để xuyên tường lửa doanh nghiệp!), còn máy chủ SFU chỉ thực hiện *chuyển tiếp có chọn lọc* (Simulcast / SVC — gửi bản 1080p cho màn hình chính, bản 180p cho các ô thu nhỏ) mà không tốn CPU giải mã/nén lại video.

Song song đó, đối với các bài toán Client–Server độ trễ thấp không cần mô hình P2P hay SDP (như live streaming một chiều, cloud gaming hoặc đồng bộ trạng thái ứng dụng), giao thức **WebTransport (xây trên HTTP/3 QUIC)** đang phát triển mạnh trong năm 2026, cung cấp trực tiếp cả **Unreliable Datagrams** lẫn **Multiplexed Streams** trên nền QUIC chỉ với `1-RTT` hoặc `0-RTT` handshake mà không phải gánh sự phức tạp của ICE/SDP.

---

Từ bài toán xuyên qua NAT cho từng cuộc gọi đơn lẻ, **Chương 4** sẽ mở rộng sang bài toán xây dựng **Mạng Riêng Ảo (VPN) và Lưới Zero-Trust** toàn công ty: nơi **WireGuard** kết hợp mật mã hiện đại **Noise_IKpsk2** với nguyên lý xuyên NAT từ Chương 3 để thiết lập các mạng lưới **Mesh Overlay** chạy gần tốc độ dây cáp quang!
