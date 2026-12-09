# Chương 2: Tầng Giao vận — UDP, Máy trạng thái TCP, Sliding Window & CUBIC vs BBRv3

Tầng Mạng (IP) chỉ cung cấp một dịch vụ tối giản mang tên *Best-Effort*: nó đẩy các gói tin từ địa chỉ IP nguồn tới địa chỉ IP đích, nhưng **không cam kết** gói tin có đến nơi không, có đến đúng thứ tự hay không, có bị nhân đôi không, hay đường truyền phía trước có đang quá tải không. Nhiệm vụ biến chiếc đường ống chập chờn đó thành các kênh giao tiếp giữa **hai tiến trình cụ thể** thuộc về Tầng Giao vận (Layer 4).

Ở Tầng 4 tồn tại hai thái cực thiết kế đối lập nhau hoàn toàn:
- **UDP (User Datagram Protocol):** Giữ nguyên bản chất thô sơ, bảo toàn ranh giới từng bản tin (*datagram*), chỉ bổ sung đúng số cổng và mã kiểm lỗi checksum để gửi nhanh nhất có thể — trở thành bệ phóng lý tưởng cho DNS, truyền phát thời gian thực, game online và **QUIC/HTTP/3**.
- **TCP (Transmission Control Protocol):** Dựng lên một cỗ máy trạng thái đồ sộ để biến những gói IP rời rạc thành một **luồng byte đáng tin cậy, đúng thứ tự, tự điều tiết lưu lượng và tự né tránh tắc nghẽn**.

Chương này mổ xẻ toàn bộ 20+ byte cấu trúc header của UDP và TCP, cơ chế bắt tay 3 bước và phòng thủ SYN Flood bằng **SYN Cookies**, quy trình đóng kết nối 4 bước và lý do sinh tồn của **`TIME_WAIT` (`2*MSL`)**, toán học **Sliding Window / Window Scale / SACK**, bộ đếm phát lại **RTO + Thuật toán Karn**, và cuộc đối đầu định hình hiệu năng Internet hiện đại giữa **CUBIC (loss-based)** với **BBRv3 (model-based)**.

---

## 2.1. UDP Header, Pseudo-Header Checksum & Giao diện TCP 20-Byte+

### Lớp 1 — Bài toán & Trực giác Thực tế

Khi gọi video WebRTC hoặc gửi truy vấn DNS ngắn vỏn vẹn 40 byte, bạn không muốn tốn 1 vòng khứ hồi (RTT) chờ bắt tay, càng không muốn một gói âm thanh bị rớt cách đây 100 mili-giây làm khựng toàn bộ luồng phát lại trong lúc chờ TCP gửi lại (*Head-of-Line Blocking*). Đó là lúc **UDP** tỏa sáng: nó không tạo kết nối, không lưu trạng thái trong nhân cho từng phiên gửi, và chỉ đội thêm đúng **8 byte** lên đầu dữ liệu ứng dụng.

Ngược lại, khi tải tệp nhị phân hay thực hiện giao dịch ngân hàng, mất hoặc đảo lộn dù chỉ 1 byte là thảm họa. **TCP** phải gánh vác trọn vẹn gánh nặng kiểm soát phiên, đánh số thứ tự từng byte và phát hiện mất gói — cái giá phải trả là một phần header tối thiểu **20 byte** (lên tới **60 byte** khi có Options) cùng một máy trạng thái 11 trạng thái nằm trong nhân hệ điều hành.

### Lớp 2 — Giải phẫu Bit Layout UDP (8B) & TCP Header (20B + Options)

Hãy quan sát cấu trúc từng bit của **UDP Header** (trên) và **TCP Header** (dưới):

```text
  UDP Header (RFC 768 — Cố định đúng 8 bytes):
   0                   1                   2                   3
   0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |          Source Port          |       Destination Port        |  Byte 0..3
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |            Length             |           Checksum            |  Byte 4..7
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+

  TCP Header (RFC 9293 — Tối thiểu 20 bytes, mở rộng tối đa 60 bytes):
   0                   1                   2                   3
   0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |          Source Port          |       Destination Port        |  Byte 0..3
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |                        Sequence Number                        |  Byte 4..7
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |                    Acknowledgment Number                      |  Byte 8..11
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |  Data |       |C|E|U|A|P|R|S|F|                               |
  | Offset| Resvd |W|C|R|C|S|S|Y|I|          Window Size          |  Byte 12..15
  | (4 b) | (4 b) |R|E|G|K|H|T|N|N|          (16 bits)            |
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |           Checksum            |         Urgent Pointer        |  Byte 16..19
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |                    Options (0..40 bytes, padding 4B)          |  Byte 20..
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
```

Đừng bỏ qua **hai chi tiết cực kỳ quan trọng** ở tầng byte của UDP và TCP:
1. **Phá vỡ ranh giới tầng qua Pseudo-Header (Checksum TCP/UDP):**
   Cả UDP Checksum lẫn TCP Checksum đều **không chỉ** tính trên header Tầng 4 + payload, mà còn ghép thêm một **Pseudo-Header ảo 12 byte (IPv4)** hoặc **40 byte (IPv6)** mượn từ Tầng 3: gồm `SrcIP`, `DstIP`, byte `0`, `Protocol (17/6)` và độ dài đoạn L4! Tại sao phải "phạm quy" thiết kế phân tầng như vậy? Vì **IPv6 đã xóa bỏ IP Header Checksum**, và ngay cả trên IPv4, nếu bộ nhớ router bị lỗi bit làm biến đổi `DstIP` (hoặc NAT cấu hình sai), tầng L4 dựa vào Pseudo-Header để phát hiện gói tin đã giao nhầm máy chủ! Lưu ý thêm: trên IPv4, UDP cho phép đặt `Checksum = 0` để tắt kiểm lỗi, nhưng **trên IPv6 thì UDP Checksum là BẮT BUỘC** (nếu tính ra `0x0000` phải truyền thành `0xFFFF`).
2. **Bốn TCP Options định hình tốc độ mạng hiện đại:**
   - **MSS (Kind=2, 4B):** Chỉ xuất hiện trong gói `SYN` / `SYN-ACK`, thông báo kích thước dữ liệu tối đa mỗi phân đoạn TCP có thể nhận (ví dụ `1460` byte cho Ethernet IPv4).
   - **Window Scale (Kind=3, 3B):** Chỉ trao đổi trong `SYN` / `SYN-ACK`, khai báo hệ số dịch bit `shift_cnt` ($0 \dots 14$) nhân kích thước `Window Size` 16-bit lên tối đa $65535 \times 2^{14} \approx 1\text{ GiB}$.
   - **SACK Permitted (Kind=4, 2B) & SACK Blocks (Kind=5):** Cho phép bên nhận liệt kê tới 3–4 cặp `[Left Edge, Right Edge)` các khối byte đã nhận thành công phía sau lỗ hổng mất gói, giúp bên gửi **chỉ gửi lại đúng phần bị mất** thay vì gửi lại dây chuyền.
   - **Timestamps (Kind=8, 10B + 2B NOP = 12B):** Gắn nhãn thời gian `TSval` và phản hồi `TSecr` vào mọi gói tin để đo RTT chính xác liên tục và chống hiện tượng tràn số 32-bit `Sequence Number` ở mạng tốc độ cao (**PAWS — Protection Against Wrapped Sequences**).

Hãy kiểm chứng cách tính **UDP Pseudo-Header Checksum** bằng đoạn mã Python sau:

```python
import struct

def udp_ipv4_checksum(src_ip: str, dst_ip: str, sport: int, dport: int, payload: bytes) -> int:
    s_bytes = bytes(map(int, src_ip.split(".")))
    d_bytes = bytes(map(int, dst_ip.split(".")))
    udp_len = 8 + len(payload)
    pseudo = s_bytes + d_bytes + struct.pack("!BBH", 0, 17, udp_len)
    udp_hdr = struct.pack("!HHHH", sport, dport, udp_len, 0)
    buf = pseudo + udp_hdr + payload
    if len(buf) % 2 == 1:
        buf += b"\x00"
    total = sum(struct.unpack(f"!{len(buf) // 2}H", buf))
    while total >> 16:
        total = (total & 0xFFFF) + (total >> 16)
    res = (~total) & 0xFFFF
    return 0xFFFF if res == 0 else res

ck = udp_ipv4_checksum("192.168.1.42", "93.184.216.34", 50000, 5353, b"PING")
print(f"UDP Checksum (with IPv4 Pseudo-Header): 0x{ck:04x}")  # 0x915e
```

---

## 2.2. Máy trạng thái TCP: Bắt tay 3 Bước, SYN Cookies, Đóng 4 Bước & `TIME_WAIT`

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy tưởng tượng hai người cần đồng bộ hóa hai quyển sổ ghi chép qua bưu điện không đáng tin cậy: cả hai phải chắc chắn mình đọc được nhau từ hai chiều và thống nhất trang bắt đầu đánh số trước khi gửi thư thật — đó là **Bắt tay 3 bước (3-Way Handshake)**. Khi kết thúc cuộc trò chuyện, vì cả hai chiều gửi và nhận trong TCP hoạt động độc lập (*full-duplex*), mỗi bên phải tự đóng chiều gửi của mình bằng một gói `FIN` riêng biệt — tạo ra quy trình **Đóng kết nối 4 bước (4-Way Teardown)**.

Nhưng điều khiến hầu hết lập trình viên bất ngờ là **trạng thái `TIME_WAIT`**: tại sao phía chủ động đóng kết nối (`close()`) lại không được giải phóng cổng ngay mà phải đứng giữ kết nối đó thêm tận **60 giây**?

### Lớp 2 — Giải phẫu Chuỗi Seq/Ack, SYN Cookies & Vòng đời `TIME_WAIT`

```text
  KHỞI TẠO (3-Way Handshake)                    ĐÓNG KẾT NỐI (4-Way Teardown)
  Client                    Server              Client (Active Close)     Server (Passive Close)
  [SYN_SENT]                [LISTEN]            [ESTABLISHED]             [ESTABLISHED]
    |-- SYN, Seq=x -------->|  (SYN Queue)        |-- FIN, Seq=u -------->|
    |                       | [SYN_RCVD]          [FIN_WAIT_1]            [CLOSE_WAIT]
    |<-- SYN-ACK,           |                     |<-- ACK, Ack=u+1 ------|
    |    Seq=y, Ack=x+1 ----|                     [FIN_WAIT_2]            | (Chờ app server close())
  [ESTABLISHED]             |                     |                       |-- FIN, Seq=w -------->|
    |-- ACK, Seq=x+1,       |                     |                       [LAST_ACK]
    |   Ack=y+1 ----------->|  (Accept Queue)     |<-- ACK, Ack=w+1 ------|
                            [ESTABLISHED]       [TIME_WAIT]               [CLOSED] (Xong ngay!)
                                                  | (Giữ nguyên 2 * MSL = 60s trên Linux)
                                                [CLOSED]
```

Hãy nắm thật chắc **4 quy tắc vận hành cốt lõi** bên trong máy trạng thái này:

1. **Cờ `SYN` và `FIN` tiêu tốn đúng `1` đơn vị không gian `Sequence Number` (Ghost Byte):**
   Dù gói `SYN` không chở byte dữ liệu ứng dụng nào, bên nhận vẫn tăng `Ack = x + 1` ở bước 2; tương tự khi đóng kết nối, `FIN` tiêu tốn `1` đơn vị `Seq` nên `Ack = u + 1`. Tại sao? Vì `SYN` và `FIN` cũng phải được xác nhận tin cậy và phát hiện mất gói y hệt như dữ liệu thật! (Còn gói `ACK` thuần không chở dữ liệu không làm tăng `Seq`).
2. **Tại sao `ISN` (Initial Sequence Number) phải sinh ngẫu nhiên mật mã chứ không bắt đầu từ `0`?**
   Theo RFC 6528, Linux dùng hàm băm **SipHash** trên `(SrcIP, SrcPort, DstIP, DstPort, secret_key) + clock` để sinh `ISN`. Nếu `ISN` dễ đoán hoặc luôn bắt đầu từ `0`: (a) kẻ tấn công ngoài mạng (*blind spoofing*) có thể giả mạo `SrcIP` chèn gói `RST` hoặc dữ liệu giả vào phiên TCP đang chạy; (b) các gói tin trễ còn sót lại của kết nối trước có cùng 4-tuple sẽ khớp đúng vùng `Seq` của kết nối mới và làm hỏng dữ liệu!
3. **Tấn công SYN Flood & Cơ chế Phòng vệ Không Trạng thái SYN Cookies:**
   Khi kẻ tấn công gửi hàng triệu gói `SYN` với `SrcIP` giả mạo mà không bao giờ gửi `ACK` bước 3, hàng đợi bán mở **SYN Queue** (`tcp_max_syn_backlog`) trên máy chủ nhanh chóng đầy nghẹt, khiến người dùng thật không bắt tay được.
   **SYN Cookies (RFC 4987)** cứu hệ thống bằng mẹo mật mã thiên tài: thay vì cấp phát cấu trúc `struct request_sock` trong RAM khi nhận `SYN`, máy chủ **mã hóa toàn bộ trạng thái kết nối ngay vào 32 bit `Seq = y` của gói `SYN-ACK`**!
   - **5 bit cao:** `(t mod 32)` — bộ đếm thời gian tăng mỗi 64 giây.
   - **3 bit tiếp theo:** Mã hóa chỉ số gần đúng của **MSS** client đã đề xuất (`0..7` tương ứng bảng 8 mức MSS chuẩn).
   - **24 bit thấp:** Kết quả hàm băm mật mã của `(SrcIP, SrcPort, DstIP, DstPort, t, Client_ISN, Server_Secret)`.
   Khi client thật gửi lại bước 3 (`ACK` mang `Ack = y + 1`), máy chủ chỉ việc trừ đi `1`, kiểm tra lại giá trị băm 24 bit với `t` hiện tại (hoặc `t - 1`), giải mã lại `MSS` và dựng thẳng socket `ESTABLISHED` vào Accept Queue — **tốn đúng `0 byte` RAM cho các gói `SYN` giả mạo!** *(Lưu ý đánh đổi: SYN Cookies cổ điển làm mất các TCP Options nâng cao như `Window Scale` và `SACK` trừ khi dùng kết hợp TCP Timestamps để nhét thêm cờ vào các bit thấp của `TSval`).*
4. **Hai Lý do Sinh tồn của `TIME_WAIT` (`2 * MSL`) & Hiểm họa Cạn Cổng:**
   `MSL` (*Maximum Segment Lifetime*) theo chuẩn RFC là 2 phút, còn nhân Linux gán cứng thời gian `TIME_WAIT = 2 * MSL = 60 giây` (`TCP_TIMEWAIT_LEN`). Chỉ **bên chủ động gửi `FIN` trước** mới rơi vào `TIME_WAIT` vì hai lý do không thể bỏ:
   - **Đảm bảo gói `ACK` cuối cùng tới nơi:** Nếu gói `ACK` ở bước 4 bị rớt trên mạng, máy chủ đang ở `LAST_ACK` sẽ hết hạn `RTO` và gửi lại `FIN`. Nhờ client vẫn giữ kết nối ở `TIME_WAIT`, nó nhận lại `FIN` đó và gửi lại `ACK` (nếu đóng ngay lập tức, client sẽ trả về `RST`, khiến server báo lỗi kết nối!).
   - **Chờ mọi gói tin "lang thang" của phiên cũ biến mất khỏi mạng:** Đợi tối đa `2 * MSL` (thời gian sống tối đa một chiều đi + một chiều về) bảo đảm không còn gói `Seq` trễ nào của phiên cũ có thể nhảy vào phiên mới trùng 4-tuple.
   - **Bẫy Production:** Nếu một API Gateway mở `1.000 kết nối/giây` tới một máy chủ cơ sở dữ liệu cố định `10.0.1.5:5432` rồi **tự đóng trước** sau mỗi truy vấn, trong vòng `60 giây` sẽ tích tụ $1.000 \times 60 = 60.000$ kết nối `TIME_WAIT` chiếm trọn dải cổng ephemeral mặc định của Linux (`net.ipv4.ip_local_port_range = 32768 60999`, tức chỉ `28.232` cổng!) → lập tức ném lỗi `EADDRNOTAVAIL`! Giải pháp đúng không phải tắt `TIME_WAIT` (cấm dùng `tcp_tw_recycle` vốn đã bị xóa khỏi Linux 4.12 vì làm gãy kết nối sau NAT!), mà là dùng **Connection Pooling**, gán nhiều IP đích/nguồn để đa dạng hóa 4-tuple, hoặc chỉ bật `net.ipv4.tcp_tw_reuse = 1` cho kết nối outbound khi có TCP Timestamps.

---

## 2.3. Sliding Window, Flow Control (`rwnd`), RTO, Thuật toán Karn & Fast Retransmit

### Lớp 1 — Bài toán & Trực giác Thực tế

Nếu TCP gửi từng gói `1460 byte` rồi dừng chờ `ACK` mới gửi gói tiếp theo (*Stop-and-Wait*), trên tuyến Hà Nội – Singapore có độ trễ `RTT = 40 ms`, thông lượng tối đa chỉ đạt vỏn vẹn $1460 \times 8 / 0{,}04 = 292\text{ Kbps}$ bất chấp bạn thuê đường cáp quang 10 Gbps! Để lấp đầy đường ống khổng lồ (*pipe*) đang chờ tín hiệu quay về, bên gửi phải được phép bơm liên tiếp một lượng byte đang bay (*in-flight*) trước khi nhận `ACK` đầu tiên. Lượng dữ liệu tối ưu để giữ đường ống đầy mà không tràn bộ đệm là **Bandwidth-Delay Product (BDP)**:

$$BDP = \text{Bandwidth (bits/s)} \times \text{RTT (s)}$$

Ví dụ trên đường truyền `1 Gbps` có `RTT = 80 ms`, lượng dữ liệu cần luôn duy trì đang bay trên dây là:

$$BDP = \frac{10^9 \times 0{,}080}{8} = 10{,}000{,}000\text{ byte} \approx 9{,}54\text{ MiB}$$

Nếu không bật **TCP Window Scale** (trần `Window Size` 16-bit kẹt ở `65.535` byte), tốc độ truyền tối đa trên tuyến này bị bóp nghẹt xuống chỉ còn $(65535 \times 8) / 0{,}080 = 6{,}553\text{ Mbps}$ — lãng phí tới **99,3%** băng thông cáp quang!

### Lớp 2 — Giải phẫu Cửa sổ Trượt, Công thức RTO & Thuật toán Karn

Bên gửi TCP duy trì khái niệm **Sliding Window** trên luồng byte liên tục qua ba mốc con trỏ:

```text
  Luồng Byte Phía Gửi (Send Buffer):
  ... [ 1..999 Đã ACK ] [ 1000..3919 Đã gửi, chờ ACK ] [ 3920..6839 Cho phép gửi ] [ 6840.. Chưa được phép ]
                        ^                              ^                          ^
                     SND.UNA                        SND.NXT               SND.UNA + Effective_Win

  Cửa sổ hiệu dụng (Effective Window): W_eff = min(cwnd, rwnd)
  Lượng byte được phép gửi thêm ngay = W_eff - (SND.NXT - SND.UNA)
```

- **Flow Control (`rwnd` — Receive Window):** Do **bên nhận** thông báo trong trường `Window Size` (nhân với $2^{\text{wscale}}$), phản ánh dung lượng trống còn lại trong `Recv Buffer` của nhân ứng dụng bên kia (`SO_RCVBUF`). Nếu tiến trình ứng dụng bên nhận bị treo không chịu gọi `recv()`, `rwnd` tụt dần về `0` (**Zero Window**). Lúc này bên gửi phải ngừng truyền dữ liệu và bật đồng hồ **Zero-Window Probe (ZWP)** gửi thăm dò định kỳ `1 byte` để phát hiện khi bên nhận mở cửa sổ trở lại (tránh deadlock nếu gói `Window Update` bị rớt!).
- **Ước lượng `RTO` (Retransmission Timeout — RFC 6298):**
  Làm sao TCP biết một gói bị rớt chứ không chỉ đến chậm? Nó duy trì hai bộ lọc trung bình động hàm mũ (EWMA) từ các mẫu đo `RTT` thực tế $R$:
  $$\text{RTTVAR} \leftarrow (1 - \beta) \cdot \text{RTTVAR} + \beta \cdot |\text{SRTT} - R| \quad (\beta = 1/4)$$
  $$\text{SRTT} \leftarrow (1 - \alpha) \cdot \text{SRTT} + \alpha \cdot R \quad (\alpha = 1/8)$$
  $$\text{RTO} = \text{SRTT} + \max(G,\ 4 \cdot \text{RTTVAR})$$
  *(Ví dụ: đang có $\text{SRTT} = 40\text{ ms}$, $\text{RTTVAR} = 20\text{ ms}$; khi đo được một mẫu tăng vọt $R = 72\text{ ms}$, ta tính được $\text{RTTVAR}_{\text{mới}} = 0{,}75 \times 20 + 0{,}25 \times |40 - 72| = 23\text{ ms}$, $\text{SRTT}_{\text{mới}} = 0{,}875 \times 40 + 0{,}125 \times 72 = 44\text{ ms}$, suy ra $\text{RTO} = 44 + 4 \times 23 = 136\text{ ms}$, trên Linux kẹp tối thiểu `RTO_MIN = 200 ms`).*
- **Thuật toán Karn (Karn's Algorithm — Giải quyết Nhập nhằng Phát lại):**
  Giả sử gói `Seq=1000` được gửi lúc $t=0$, hết `RTO` ở $t=200\text{ ms}$ nên TCP gửi lại gói `Seq=1000` lần 2; đến $t=230\text{ ms}$ nhận được `Ack=2460`. Hỏi RTT thật là `230 ms` (gói 1 đến chậm) hay `30 ms` (gói 1 rớt, gói 2 đến)? **Không thể phân biệt nếu không có Timestamp!** Thuật toán Karn đặt ra hai luật sắt: (1) **Tuyệt đối không** cập nhật `SRTT`/`RTTVAR` từ các mẫu đo của phân đoạn đã từng phải phát lại; (2) Sau mỗi lần timeout phát lại, nhân đôi `RTO` (**Exponential Backoff**) và giữ nguyên giá trị backoff đó cho tới khi nhận được ACK sạch của một phân đoạn *không hề bị phát lại*.
- **Fast Retransmit & SACK (Tránh chờ Timeout đắt đỏ):**
  Chờ `RTO` tối thiểu `200 ms` là quá chậm khi RTT mạng chỉ `10 ms`. Khi gói thứ 2 bị rớt nhưng gói thứ 3, 4, 5 tới được bên nhận, bên nhận lập tức phát ra **3 gói Duplicate ACK** lặp lại cùng một số `Ack` cũ của gói bị thiếu. Bên gửi phát hiện 3 DupACK liền **phát lại ngay gói bị thiếu (Fast Retransmit)** mà không cần đợi `RTO`, và kết hợp **SACK** để biết chính xác gói nào phía sau đã tới an toàn.

---

## 2.4. Kiểm soát Tắc nghẽn: `CUBIC` (Loss-Based) vs `BBRv3` (Model-Based)

### Lớp 1 — Bài toán & Trực giác Thực tế

Phân biệt rạch ròi: **Flow Control (`rwnd`)** bảo vệ *máy nhận* khỏi bị tràn RAM; còn **Congestion Control (`cwnd`)** bảo vệ *toàn bộ mạng lưới các router ở giữa* khỏi bị nghẽn cổ chai!

Trong hơn 30 năm (từ Tahoe, Reno đến **CUBIC**), các thuật toán kiểm soát tắc nghẽn truyền thống hoạt động theo triết lý **Loss-Based**: *cứ tăng dần lượng gói đang bay `cwnd` cho đến khi hàng đợi (buffer) của router thắt cổ chai đầy tràn và làm rớt gói tin, lúc đó mới giật mình giảm mạnh `cwnd` xuống rồi leo lại!*
Cách tiếp cận đó tạo ra thảm họa **Bufferbloat** ở các mạng hiện đại vốn có bộ đệm router/modem rất sâu: `CUBIC` liên tục bơm đầy 100% buffer của router chỉ để "dò" điểm rớt gói, làm độ trễ xếp hàng (*queueing delay*) vọt từ `20 ms` lên `300–800 ms` dù băng thông không hề tăng thêm!

Đó là lý do Google phát minh ra **BBR (Bottleneck Bandwidth and Round-trip propagation time)** — chuyển hẳn sang mô hình **Model-Based**: không cần phải làm rớt gói mới biết đường truyền đang đầy, mà trực tiếp đo đạc năng lực vật lý của đường ống rồi chủ động điều tiết tốc độ gửi (**pacing**) khớp chính xác với điểm tối ưu.

### Lớp 2 — Giải phẫu Toán học & Trạng thái của `CUBIC` vs `BBRv3`

:::concept Đối chiếu Cơ chế Lõi: TCP CUBIC (RFC 9438) vs BBRv3 (2026)
1. **TCP CUBIC (Mặc định truyền thống trên Linux từ nhân 2.6.19):**
   - **Slow Start:** Khởi đầu tại `IW = 10` phân đoạn (RFC 6928), tăng gấp đôi `cwnd` sau mỗi RTT (`+1 MSS` cho mỗi ACK) cho tới khi chạm ngưỡng `ssthresh` hoặc phát hiện mất gói đầu tiên.
   - **Hàm Tăng trưởng Lập phương (Congestion Avoidance):** Khi mất gói xảy ra ở kích thước cửa sổ $W_{\max}$, CUBIC giảm cửa sổ đi hệ số nhân $\beta_{\text{cubic}} = 0{,}7$ (tức giữ lại `70%`, tốt hơn mức `50%` của Reno), rồi tăng trưởng lại theo hàm thời gian thực $t$ (tính từ lúc giảm cửa sổ, **độc lập với RTT**):
     $$W_{\text{cubic}}(t) = C \cdot (t - K)^3 + W_{\max}, \quad K = \sqrt[3]{\frac{W_{\max} \cdot (1 - \beta_{\text{cubic}})}{C}} \quad (C = 0{,}4)$$
   - **Ví dụ số thực:** Giả sử mất gói tại $W_{\max} = 100$ phân đoạn: cửa sổ lập tức tụt về $70$ phân đoạn và $K = \sqrt[3]{100 \times 0{,}3 / 0{,}4} = 4{,}217\text{ s}$. Trong giai đoạn đầu ($t < K$, dạng lõm), cửa sổ hồi phục nhanh về $95{,}64$ ở $t=2\text{ s}$, đi ngang thăm dò quanh điểm cân bằng $100$ tại $t = 4{,}22\text{ s}$ (ổn định lâu tại băng thông tối đa), rồi nếu chưa mất gói mới bắt đầu tăng vọt theo nhánh lồi ($t = 6\text{ s} \implies 102{,}27$).
   - **Nhược điểm chí mạng:** Ở đường truyền tốc độ cao có mất gói ngẫu nhiên không do tắc nghẽn (ví dụ nhiễu Wi-Fi/5G mất 1% gói), `CUBIC` hiểu nhầm là tắc nghẽn router và cắt 30% thông lượng liên tục! Ở đường truyền có buffer lớn, `CUBIC` giữ buffer luôn đầy gây *Bufferbloat*.

2. **BBRv3 (Bottleneck Bandwidth and RTT — Thế hệ 3):**
   Điểm vận hành tối ưu của Kleinrock nằm đúng tại điểm mà lượng gói đang bay bằng đúng $1\times \text{BDP} = \text{BtlBw} \times \text{RTprop}$: băng thông đạt cực đại 100% mà hàng đợi router vẫn gần như rỗng (độ trễ = $\text{RTprop}$ thuần túy!).
   BBRv3 liên tục theo dõi hai cận vật lý qua bộ lọc cửa sổ trượt: **$\text{BtlBw}$** (tốc độ giao nhận `delivery_rate` cực đại đo được) và **$\text{RTprop}$** (RTT tối thiểu đo được trong 10 giây gần nhất), rồi vận hành qua máy 4 trạng thái:
   - **`Startup`:** Bơm tăng tốc với hệ số `pacing_gain = 2.77x` (`2/ln(2)` trong BBRv2/3) cho đến khi `delivery_rate` không tăng thêm nữa suốt 3 vòng RTT (đã chạm trần băng thông vật lý!).
   - **`Drain`:** Lập tức hãm tốc độ (`pacing_gain = 0.35x` hoặc `0.5x`) để xả sạch lượng gói dư thừa nằm trong hàng đợi router về đúng $1\times \text{BDP}$.
   - **`ProbeBW` (Trạng thái chính):** Giữ tốc độ gửi bằng `1.0x BtlBw` (lượng in-flight mục tiêu `1.0–2.0x BDP`), định kỳ vài giây thực hiện một chu kỳ `ProbeUP` (`1.25x`) để dò xem băng thông mới có trống thêm không, theo sau bởi `ProbeDOWN` (`0.75x`/`0.91x`) để xả queue. Khác hẳn BBRv1 từng bất chấp mất gói gây bão retransmit (lên tới 10–25% loss!), **BBRv3 phản ứng trực tiếp với cả tỷ lệ mất gói (> 2%) và tín hiệu ECN** để giữ hàng đợi an toàn và công bằng khi chạy chung tuyến với `CUBIC`.
   - **`ProbeRTT`:** Nếu `RTprop` không thấy kỷ lục thấp mới trong 5–10 giây, hạ `cwnd` về mức tối thiểu (`4` gói hoặc `0.5x BDP`) trong đúng `200 ms` để xả mọi hàng đợi trên mạng và đo lại độ trễ truyền dẫn thuần túy thật sự!
:::

| Tiêu chí So sánh | TCP CUBIC (RFC 9438) | BBRv1 (2016) | BBRv3 (2023–2026) |
| :--- | :--- | :--- | :--- |
| **Tín hiệu Điều khiển** | Chỉ dựa vào **Mất gói** (hoặc ECN cơ bản) | Chỉ dựa vào **Delivery Rate & Min RTT** | **Delivery Rate + Min RTT + Loss + ECN** |
| **Độ nhạy Mất gói Ngẫu nhiên (1% Wi-Fi)** | Giảm thông lượng thảm hại | Bỏ qua mất gói, giữ thông lượng cao | Giữ thông lượng cao nếu loss < ngưỡng 2%, phản ứng mượt khi nghẽn thật |
| **Hiện tượng Bufferbloat** | **Nghiêm trọng** (cố ý lấp đầy buffer) | Nhẹ, nhưng dễ xả queue quá tay hoặc chèn ép | **Rất thấp** (giữ `inflight <= 2*BDP`, độ trễ thấp ổn định) |
| **Công bằng với Luồng `CUBIC` khác** | Chuẩn tham chiếu | **Kém** (thường chiếm tới 80–90% đường truyền) | **Tốt** (tinh chỉnh `ProbeBW` & giới hạn `inflight_hi` hài hòa với `CUBIC`) |

### Lớp 3 — Đánh giá 2026: RACK-TLP, L4S & Lựa chọn Thực tế

Hãy tự chạy đoạn Python dưới đây để kiểm chứng cách tính **RTO theo RFC 6298** và đường cong hồi phục cửa sổ của **TCP CUBIC (RFC 9438)** với các con số thực:

```python
# 1. Tính SRTT, RTTVAR, RTO theo RFC 6298 khi có mẫu đo R tăng đột ngột
srtt, rttvar = 40.0, 20.0
for r_sample in [72.0, 48.0, 42.0]:
    rttvar = 0.75 * rttvar + 0.25 * abs(srtt - r_sample)
    srtt = 0.875 * srtt + 0.125 * r_sample
    rto = srtt + max(1.0, 4.0 * rttvar)
    print(f"Sample R={r_sample:4.1f}ms -> SRTT={srtt:5.2f}ms, RTTVAR={rttvar:5.2f}ms, RTO={rto:6.2f}ms")

# 2. Đường cong cửa sổ CUBIC (C=0.4, beta=0.7) sau sự kiện mất gói ở W_max = 100 segs
w_max, C, beta = 100.0, 0.4, 0.7
K = ((w_max * (1.0 - beta)) / C) ** (1.0 / 3.0)
print(f"\nCUBIC K = {K:.3f}s (W giảm ngay về {w_max * beta:.0f} segs)")
for t in [0.0, 1.0, 2.0, 3.0, K, 6.0]:
    w_t = C * ((t - K) ** 3) + w_max
    print(f"  t={t:5.2f}s -> W(t) = {w_t:6.2f} segments")
```

:::modern2026 Thực tế Kiểm soát Tắc nghẽn Năm 2026: RACK-TLP, L4S & Phổ cập BBRv3 | status=evolved
Ngoài bước tiến lên **BBRv3**, ngăn xếp TCP năm 2026 của nhân Linux (6.x+) mặc định dùng **RACK-TLP (Recent ACK — Tail Loss Probe, RFC 8985)** để phát hiện mất gói theo thời gian thực (*time-based*) thay cho quy tắc cứng 3 DupACK cổ điển — đặc biệt cứu mạng các kết nối ngắn hoặc gói cuối cùng của phản hồi (*tail loss*) vốn không có đủ 3 gói phía sau để tạo DupACK! Đồng thời, kiến trúc **L4S (Low Latency, Low Loss, Scalable Throughput — RFC 9330)** kết hợp bit `ECT(1)` của ECN cho phép các router hiện đại báo hiệu tắc nghẽn siêu mịn mà không làm rớt gói tin, kéo độ trễ xếp hàng xuống dưới `1–2 ms` ngay cả khi truyền tải ở tốc độ hàng gigabit.
:::

Khi nào nên dùng `CUBIC` và khi nào bật `BBR` (`sysctl net.ipv4.tcp_congestion_control=bbr` với `fq` pacing qdisc)?
- **Dùng `BBR` (kết hợp `tc qdisc ... fq`):** Bắt buộc cho **mọi máy chủ phục vụ người dùng cuối qua mạng WAN/Wi-Fi/4G-5G**, streaming video, CDN, VPN tunnel và tải tệp xuyên lục địa có độ trễ > `30 ms` — nơi thông lượng có thể tăng từ **2x đến 10x** và độ trễ đuôi P99 giảm mạnh.
- **Giữ `CUBIC` (hoặc DCTCP / ECN-enabled):** Phù hợp bên trong mạng nội bộ Datacenter độ trễ cực thấp (`< 0.5 ms`) với switch có bộ đệm nông nơi thuật toán TCP pacing ở tần suất micro-giây khó căn chuẩn nếu không dùng NIC offloading phần cứng.

---

### Tóm tắt Nhanh Chương 2
- **UDP (8B) & Pseudo-Header:** Tối giản, giữ ranh giới datagram, dùng Pseudo-Header IP để kiểm lỗi giao nhầm máy chủ.
- **TCP State Machine:** `SYN` và `FIN` đều chiếm 1 byte `Seq`; **SYN Cookies** chống SYN Flood không tốn RAM backlog; **`TIME_WAIT` (`2*MSL = 60s`)** bảo vệ `ACK` cuối và chặn gói lạc phiên cũ, đòi hỏi thiết kế pooling để không cạn 28.232 cổng ephemeral.
- **Sliding Window & Phát lại:** Tách `rwnd` (Flow Control) và `cwnd` (Congestion Control), cần **Window Scale** để đạt trọn BDP mạng gigabit; **Karn's Algorithm** cấm đo RTT từ gói đã phát lại; **Fast Retransmit/SACK/RACK-TLP** khôi phục mất gói mà không chờ hết `RTO`.
- **CUBIC vs BBRv3:** CUBIC dựa vào mất gói nên dễ gây Bufferbloat và tụt tốc trên mạng không dây; **BBRv3** ước lượng `BtlBw` + `RTprop` + loss/ECN để giữ đường ống đầy mà hàng đợi luôn rỗng.
