# Chương 1: Đóng gói L2–L7, Tầng Liên kết, Địa chỉ IP, CIDR, MTU & NAT

Khi một ứng dụng gửi đi vỏn vẹn 100 byte dữ liệu HTTP hoặc RPC, card mạng không bao giờ đẩy nguyên 100 byte trần trụi ra cáp quang. Trước khi chạm tới dây đồng hoặc sóng vô tuyến, khối dữ liệu đó phải trải qua một chuỗi **đóng gói phân tầng (encapsulation)**: mỗi tầng giao thức bọc bên ngoài một lớp phong bì chứa thông tin điều hướng riêng của mình. Ngược lại ở phía nhận, từng tầng lần lượt bóc bỏ lớp vỏ tương ứng (*decapsulation*), kiểm tra tính toàn vẹn rồi mới giao lại đúng 100 byte thuần túy cho ứng dụng.

Chương này giải phẫu từ dưới lên trên toàn bộ **nửa dưới của ngăn xếp mạng (Tầng Liên kết L2 và Tầng Mạng L3)**: cách khung Ethernet II bảo vệ từng bit bằng CRC-32, cách ARP ánh xạ IP thành địa chỉ MAC và những lỗ hổng cố hữu của nó, cấu trúc từng bit của gói tin IPv4 so với IPv6, cơ chế khớp tiền tố dài nhất (Longest-Prefix Match) trên bảng định tuyến CIDR, nghẽn đường ống ẩn mang tên Path MTU Discovery và bản chất biến đổi địa chỉ của các loại NAT/CGNAT hiện đại.

---

## 1.1. Đóng gói L2–L7, Thứ tự Byte Mạng & Tầng Liên kết (Ethernet II · CRC-32 · ARP)

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy tưởng tượng một bức thư giấy gửi từ phòng kế toán của công ty A tại Hà Nội đến phòng nhân sự của công ty B tại Tokyo. Trên mặt phong bì trong cùng ghi tên phòng ban người nhận (**Cổng TCP/UDP** ở Tầng 4). Phong bì thứ hai bọc bên ngoài ghi địa chỉ phố và quốc gia đích (**Địa chỉ IP** ở Tầng 3). Phong bì thứ ba ngoài cùng ghi biển số chiếc xe tải chở bưu kiện ở **chặng đường ngay trước mắt** từ văn phòng ra bưu cục quận (**Địa chỉ MAC** ở Tầng 2).

Tại mỗi trạm bưu cục trung chuyển (*Router*), người ta **xé bỏ phong bì xe tải chặng cũ** (L2 Ethernet), nhìn vào địa chỉ quốc gia (L3 IP) xem bước tiếp theo cần chuyển lên máy bay hay tàu hỏa nào, rồi dán **một phong bì chặng mới** với biển số phương tiện kế tiếp. Đáng chú ý là mọi giao thức chuẩn Internet đều sử dụng **Network Byte Order (Big-Endian)** — tức là byte có trọng số cao nhất (*Most Significant Byte*) luôn nằm ở địa chỉ thấp nhất trên dây mạng, trái ngược với kiến trúc CPU x86-64/ARM64 vốn dùng Little-Endian trong RAM! Nếu lập trình viên quên gọi `htons()`/`htonl()`, cổng `443` (`0x01BB`) sẽ biến thành `0xBB01` (`47873`), khiến gói tin đi lạc ngay từ ngưỡng cửa.

### Lớp 2 — Giải phẫu Khung Ethernet II, CRC-32 & Giao thức ARP

Ở Tầng Liên kết Dữ liệu (Layer 2), **Ethernet II (DIX)** là định dạng thống trị mạng có dây và đóng vai trò mô hình tham chiếu cho cả Wi-Fi 802.11 lẫn veth ảo trong Linux. Trên dây dẫn vật lý, một khung Ethernet đầy đủ có bố cục như sau:

```text
  Bố cục Vật lý & Khung Ethernet II (IEEE 802.3):
  ┌──────────────┬────────┬───────────────┬───────────────┬───────────┬─────────────────────┬──────────┐
  │ Preamble     │ SFD    │ Dst MAC       │ Src MAC       │ EtherType │ Payload (IP/ARP...) │ FCS      │
  │ 7 bytes 0xAA │ 1B 0xAB│ 6 bytes       │ 6 bytes       │ 2 bytes   │ 46 .. 1500 bytes    │ 4 bytes  │
  └──────────────┴────────┴───────────────┴───────────────┴───────────┴─────────────────────┴──────────┘
   \______ Tầng Vật lý L1 (NIC tự sinh & tước bỏ) ______/ \_________ 14B Header + Payload + 4B CRC-32 _______/
```

Các chi tiết kỹ thuật cốt lõi trong khung Ethernet II cần nắm chắc từng byte:
- **Preamble (7 byte `0x55`) & SFD (1 byte `0xD5` tính theo bit chuẩn LSB-first):** Giúp bộ thu đồng bộ xung nhịp phần cứng trước khi đọc bit đầu tiên của `Dst MAC`; nhân hệ điều hành và `tcpdump` không nhìn thấy 8 byte này.
- **Địa chỉ MAC 48-bit (6 byte):** Ba byte đầu là **OUI** (*Organizationally Unique Identifier* do IEEE cấp cho nhà sản xuất card mạng), 3 byte sau định danh thiết bị. Bit thấp nhất của byte đầu tiên là cờ **Unicast (`0`) / Multicast (`1`)**; riêng địa chỉ `ff:ff:ff:ff:ff:ff` là **Broadcast L2** đánh thức mọi card mạng trong cùng miền quảng bá. Bit kế tiếp (bit `0x02` của byte đầu) là cờ **U/L (Universal vs Locally Administered)** — mọi địa chỉ MAC ảo do VM, container hay macOS ngẫu nhiên hóa đều bật bit này (ví dụ byte đầu là `x2`, `x6`, `xA`, `xE`).
- **EtherType (2 byte Big-Endian):** Cho tầng L2 biết loại giao thức nằm bên trong payload: `0x0800` = IPv4, `0x0806` = ARP, `0x86DD` = IPv6, `0x8100` = thẻ VLAN 802.1Q (chèn thêm 4 byte Tag giữa Src MAC và EtherType). Nếu giá trị trường này `<= 1500` (`0x05DC`), đó không phải EtherType mà là trường *Length* của chuẩn IEEE 802.3 cũ.
- **Kích thước Tối thiểu 64 byte (14B Header + tối thiểu 46B Payload + 4B FCS):** Quy chuẩn Ethernet lịch sử dùng cơ chế CSMA/CD đòi hỏi thời gian phát khung phải đủ dài để tín hiệu kịp dội về phát hiện xung đột (collision) trên cáp đồng trục 500m (slot time 512 bit = 64 byte ở 10 Mbps). Vì vậy, dù gói ARP chỉ dài 28 byte hay gói TCP ACK rỗng bọc IPv4 dài 40 byte, card mạng bắt buộc chèn thêm byte `0x00` đệm (*padding*) để đủ `46 byte` payload trước khi tính FCS!
- **FCS (Frame Check Sequence — 4 byte CRC-32):** Tính toán trên toàn bộ phần `Dst MAC + Src MAC + EtherType + Payload` bằng đa thức chuẩn IEEE 802.3 (`0x04C11DB7`), truyền theo thứ tự Little-Endian ở cuối khung. Khi nhận được khung có FCS sai lệch do nhiễu điện từ, card mạng lập tức vứt bỏ âm thầm mà không báo lên tầng trên.

Hãy kiểm chứng tận tay cả phép tính **IPv4 Header Checksum** lẫn **Ethernet CRC-32** trên một khung tối thiểu 64 byte bằng đoạn mã Python sau:

```python
import binascii
import struct

def ipv4_checksum(header_20b: bytes) -> int:
    # Đặt trường checksum (byte 10..12) bằng 0 trước khi tính tổng bù 1 16-bit
    zeroed = header_20b[:10] + b"\x00\x00" + header_20b[12:]
    words = struct.unpack("!10H", zeroed)
    total = sum(words)
    while total >> 16:
        total = (total & 0xFFFF) + (total >> 16)
    return (~total) & 0xFFFF

dst_mac = bytes.fromhex("525400123456")
src_mac = bytes.fromhex("525400abcdef")
ethertype = struct.pack("!H", 0x0800)  # IPv4

# IPv4 header mẫu: Version=4, IHL=5 (20B), Len=40, ID=1, Flags/Frag=0, TTL=64, Proto=6(TCP)
# Src=192.168.1.42 (c0a8012a), Dst=93.184.216.34 (5db8d822)
ip_no_ck = bytes.fromhex("450000280001000040060000c0a8012a5db8d822")
ck = ipv4_checksum(ip_no_ck)
ip_hdr = ip_no_ck[:10] + struct.pack("!H", ck) + ip_no_ck[12:]

# Giả lập 20B TCP header + 6B padding để đủ payload tối thiểu 46B của Ethernet
payload = ip_hdr + (b"\x00" * 26)
frame_no_fcs = dst_mac + src_mac + ethertype + payload
crc = binascii.crc32(frame_no_fcs) & 0xFFFFFFFF
fcs_wire = struct.pack("<I", crc)  # Little-Endian trên dây mạng Ethernet

print(f"IPv4 Checksum : 0x{ck:04x}")
print(f"Frame (no FCS): {len(frame_no_fcs)} bytes")
print(f"CRC-32 Value  : 0x{crc:08x} | Wire FCS: {fcs_wire.hex()} (Total 64B)")
```

Kết quả tính toán cho thấy: IPv4 Checksum bằng `0x8322`, phần khung trước FCS dài đúng `60 byte` (`14 + 46`) và giá trị CRC-32 thu được là `0xf18251fb` (truyền thành `fb5182f1` ở cuối để hoàn thành khung 64 byte).

#### Cơ chế Phân giải Địa chỉ ARP & Lỗ hổng ARP Spoofing

Trước khi máy `192.168.1.42` đóng gói được khung Ethernet gửi tới Default Gateway `192.168.1.1`, nó chỉ biết địa chỉ IP của gateway chứ chưa biết `Dst MAC` 48-bit. **ARP (Address Resolution Protocol — RFC 826)** đóng vai trò cầu nối giữa Tầng 3 và Tầng 2 trên cùng một phân đoạn LAN:

1. **ARP Request (Broadcast L2):** Máy `192.168.1.42` phát đi một gói tin dài 28 byte (được đệm thêm 18 byte 0 thành 46B payload Ethernet) có `Dst MAC = ff:ff:ff:ff:ff:ff` và `EtherType = 0x0806`, mang thông điệp: *"Ai giữ IP `192.168.1.1`? Xin hãy trả lời về MAC `52:54:00:ab:cd:ef`"*.
2. **ARP Reply (Unicast L2):** Mọi máy trong LAN đều nhận và kiểm tra khung broadcast đó, nhưng chỉ gateway `192.168.1.1` phản hồi lại bằng gói unicast chứa cặp `(192.168.1.1 -> 52:54:00:12:34:56)`. Máy khách lưu cặp ánh xạ này vào **ARP Cache** (`ip neigh show` trên Linux) trong vài chục giây đến vài phút.
3. **Gratuitous ARP (GARP):** Một máy chủ có thể tự phát gói ARP Request/Reply hỏi chính IP của bản thân để phát hiện trùng IP trên LAN hoặc ép toàn bộ switch/router cập nhật lại địa chỉ MAC mới khi thực hiện chuyển đổi dự phòng (*failover* VRRP/Keepalived).

:::concept Bản chất Phi trạng thái của ARP & Cuộc Tấn công ARP Spoofing
ARP được thiết kế vào năm 1982 trong giả định một mạng nội bộ hoàn toàn tin cậy nên **không hề có bất kỳ trường chữ ký số hay xác thực nào**, thậm chí nhiều hệ điều hành mặc định chấp nhận cập nhật ARP Cache ngay cả khi nhận một gói **ARP Reply không hề được yêu cầu (*unsolicited*)**!
- **Cơ chế ARP Spoofing / Poisoning (Man-in-the-Middle L2):** Kẻ tấn công nằm trong cùng mạng LAN chỉ cần gửi liên tục hai gói ARP Reply giả mạo: bảo với nạn nhân `192.168.1.42` rằng *"IP `192.168.1.1` (Gateway) là MAC của tôi"*, đồng thời bảo với Gateway `192.168.1.1` rằng *"IP `192.168.1.42` là MAC của tôi"*. Nếu bật `net.ipv4.ip_forward = 1`, toàn bộ lưu lượng giữa nạn nhân và Internet đều đi xuyên qua máy kẻ tấn công để nghe lén hoặc chỉnh sửa trước khi chuyển tiếp mà kết nối không hề đứt!
- **Phòng thủ thực tế:** Trên hạ tầng mạng doanh nghiệp, switch lớp truy cập bật **DHCP Snooping** kết hợp **Dynamic ARP Inspection (DAI)** (đối chiếu mọi gói ARP đi qua cổng switch với bảng liên kết `IP-MAC-Port` hợp lệ do DHCP cấp); trong cloud/container, nền tảng SDN chặn giả mạo MAC/IP ngay tại cổng ảo (`port security`).
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs Tầng Liên kết

Năm 2026, chuẩn Ethernet 100GbE / 400GbE / 800GbE trong trung tâm dữ liệu vẫn giữ nguyên cấu trúc khung Ethernet II 14 byte header và CRC-32 ở tầng MAC, nhưng hai thay đổi lớn đã diễn ra trong thực tế:
- **Từ Broadcast ARP sang Proxy/EVPN & IPv6 NDP:** Trong mạng LAN lớn hoặc cụm Kubernetes hàng nghìn node, lưu lượng broadcast ARP gây bão gói tin. Các hệ thống ảo hóa hiện đại (VXLAN EVPN, Cilium) chặn ARP Request cục bộ và trả lời trực tiếp bằng bảng phân tán (*ARP suppression*) thay vì quảng bá mù quáng.
- **Jumbo Frames (`MTU 9000`):** Trong mạng nội bộ trung tâm dữ liệu (Storage/AI training RDMA/RoCEv2), bật Jumbo Frame `9000 byte` giảm tới **6 lần** số lần xử lý header L2/L3/L4 và ngắt phần cứng trên mỗi megabyte dữ liệu so với khung `1500 byte` chuẩn Internet, nhưng không thể định tuyến qua mạng WAN công cộng nếu bất kỳ chặng trung gian nào không hỗ trợ.

---

## 1.2. Giải phẫu Bit Layout IPv4 vs IPv6 & Thuật toán Khớp Tiền tố CIDR

### Lớp 1 — Bài toán & Trực giác Thực tế

Tầng Liên kết chỉ giải quyết được việc truyền khung giữa hai thiết bị cắm cùng một switch hoặc cùng một trạm phát Wi-Fi. Để đưa gói tin vượt qua hàng chục nhà mạng xuyên lục địa, Tầng Mạng (Layer 3) cần hai thứ: **một hệ thống địa chỉ toàn cầu có cấu trúc phân cấp** (giống mã vùng quốc gia + mã tỉnh + số nhà) và **một bộ quy tắc chuyển tiếp gói tin không vòng lặp**.

Ban đầu (RFC 791, 1981), **IPv4** dùng địa chỉ 32-bit (~4,29 tỷ địa chỉ) chia cứng theo lớp A (`/8`), B (`/16`), C (`/24`). Cách chia thô cứng đó nhanh chóng gây lãng phí khủng khiếp (một công ty cần 300 máy phải xin cả khối Class B 65.534 IP!) và làm nổ tung bảng định tuyến toàn cầu. Năm 1993, **CIDR (Classless Inter-Domain Routing)** ra đời giải quyết vấn đề bằng mặt nạ độ dài bất kỳ, còn **IPv6** mở rộng không gian địa chỉ lên 128-bit ($3{,}4 \times 10^{38}$ địa chỉ) đồng thời tái thiết kế phần header để bộ định tuyến phần cứng xử lý nhanh hơn nhiều.

### Lớp 2 — Giải phẫu Bit Layout: IPv4 (20B+) vs IPv6 (40B Cố định)

Hãy đặt hai cấu trúc header IPv4 và IPv6 cạnh nhau theo đúng chuẩn từng bit (mỗi hàng rộng 32 bit = 4 byte):

```text
  IPv4 Header (RFC 791 — Tối thiểu 20 bytes, có thể mở rộng tới 60 bytes via Options):
   0                   1                   2                   3
   0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |Version|  IHL  |    DSCP   |ECN|         Total Length          |  Byte 0..3
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |         Identification        |Flags|      Fragment Offset    |  Byte 4..7
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |  Time to Live |    Protocol   |         Header Checksum       |  Byte 8..11
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |                       Source IPv4 Address                     |  Byte 12..15
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |                    Destination IPv4 Address                   |  Byte 16..19
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |                    Options (0..40 bytes, tùy chọn)            |  Byte 20..
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+

  IPv6 Header (RFC 8200 — LUÔN CỐ ĐỊNH 40 bytes, nối chuỗi qua Next Header):
   0                   1                   2                   3
   0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |Version| Traffic Class |           Flow Label (20 bits)        |  Byte 0..3
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |         Payload Length        |  Next Header  |   Hop Limit   |  Byte 4..7
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |                                                               |
  +                         Source Address                        +  Byte 8..23
  |                          (128 bits)                           |  (16 bytes)
  +                                                               +
  |                                                               |
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
  |                                                               |
  +                      Destination Address                      +  Byte 24..39
  |                          (128 bits)                           |  (16 bytes)
  +                                                               +
  |                                                               |
  +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
```

So sánh chi tiết từng trường giữa hai phiên bản hé lộ triết lý thiết kế sâu sắc của kỹ sư mạng qua ba thập kỷ:

| Khía cạnh Kỹ thuật | IPv4 (20–60 byte) | IPv6 (Cố định 40 byte) | Lý do Tái thiết kế |
| :--- | :--- | :--- | :--- |
| **Kích thước Header** | Độ dài thay đổi (`IHL * 4` byte, từ 20 đến 60B) | **Cố định tuyệt đối 40 byte** | Router phần cứng không cần tính độ dài header trước khi nhảy tới tầng L4/payload. |
| **Header Checksum** | Có (16-bit one's complement sum) | **BỊ XÓA BỎ HOÀN TOÀN** | Vì mỗi router giảm `TTL` đi 1 nên phải tính lại IPv4 checksum ở mọi hop! Tầng L2 (CRC-32) và L4 (TCP/UDP checksum) đã tự kiểm lỗi đủ an toàn. |
| **Phân mảnh tại Router** | Cho phép (nếu cờ `DF = 0`), router tự cắt gói | **CẤM TUYỆT ĐỐI ở Router** | Chỉ máy gửi ban đầu được phép phân mảnh thông qua *Fragmentation Extension Header*; router chỉ việc vứt gói vượt MTU và gửi `ICMPv6 Packet Too Big`. |
| **Mở rộng (Options)** | Nhồi vào trong IPv4 header | Đẩy ra **Extension Headers** xếp chuỗi qua `Next Header` | Router trung gian chỉ đọc `Hop-by-Hop` (nếu có), còn lại bỏ qua thẳng tới `TCP=6`/`UDP=17`/`ICMPv6=58`. |
| **Cờ Điều khiển Tắc nghẽn** | 2 bit **ECN** (tách từ byte ToS cũ) + 6 bit DSCP | 8 bit **Traffic Class** (6 bit DSCP + 2 bit ECN) + **20-bit Flow Label** | `Flow Label` cho phép cân bằng tải ECMP trên router phân tán mà không cần giải mã header TCP/UDP bên trong (hữu ích khi mã hóa IPsec!). |
| **Phát hiện Vòng lặp** | `TTL` (Time to Live, giảm 1 mỗi hop) | `Hop Limit` (tên gọi chính xác hơn, giảm 1 mỗi hop) | Khi giá trị giảm về `0`, router hủy gói và trả về `ICMP Time Exceeded` (cơ chế nền tảng của công cụ `traceroute`). |

Chú ý hai trường cực kỳ hay bị đọc nhầm trong IPv4:
1. **`Flags` (3 bit):** Bit `0` luôn bằng `0` (*Reserved*, từng là trò đùa cá tháng tư "Evil Bit" RFC 3514); Bit `1` là **`DF` (Don't Fragment)** — cấm mọi router phân mảnh gói tin; Bit `2` là **`MF` (More Fragments)** — bằng `1` ở mọi mảnh trừ mảnh cuối cùng của một gói bị cắt.
2. **`Fragment Offset` (13 bit):** Không đếm bằng từng byte mà đếm theo **đơn vị khối 8-byte (64 bit)**! Nhờ đó trường 13 bit ($2^{13} - 1 = 8191$) biểu diễn được độ lệch tối đa $8191 \times 8 = 65.528$ byte (khớp với `Total Length` 16-bit tối đa `65.535` byte). Hệ quả bắt buộc: mọi mảnh IPv4 không phải mảnh cuối **bắt buộc có kích thước phần payload chia hết cho 8 byte**!

#### Định tuyến CIDR & Thuật toán Khớp Tiền tố Dài nhất (Longest-Prefix Match — LPM)

Trong **CIDR (RFC 4632)**, một dải mạng được biểu diễn bằng `<IP>/<n>`, trong đó `n` là số bit đầu tiên dùng làm phần định danh mạng (*Network Prefix*), và `32 - n` bit còn lại (với IPv4) hoặc `128 - n` bit (với IPv6) dùng cho thiết bị (*Host ID*). Chú ý cách tính nhanh cho bài toán subnetting:
- Khối `192.168.10.64/26`: mặt nạ 26 bit đầu (`255.255.255.192` = `11000000` ở octet cuối). Số bit host còn lại là $32 - 26 = 6 \implies 2^6 = 64$ địa chỉ (`192.168.10.64` .. `192.168.10.127`), trong đó `.64` là Network Address, `.127` là Broadcast Address, còn `62` địa chỉ `.65`..`.126` gán được cho thiết bị (riêng liên kết điểm-điểm `/31` theo RFC 3021 tận dụng được cả 2 địa chỉ!).

Khi một router nhận gói tin có IP đích `D` (ví dụ `10.24.132.55`), bảng định tuyến có thể chứa đồng thời nhiều mục cùng khớp với `D`:
- `0.0.0.0/0` (Default route — khớp 0 bit, Next-Hop `ISP-GW`)
- `10.24.0.0/16` (Khớp 16 bit đầu, Next-Hop `Core-A`)
- `10.24.128.0/20` (Khớp 20 bit đầu: `128`..`143` ở octet 3, Next-Hop `Core-B`)
- `10.24.132.0/24` (Khớp 24 bit đầu, Next-Hop `Rack-Switch-3`)

Quy tắc bất biến của mọi router (từ nhân Linux tới chip chuyển mạch Broadcom Tomahawk/Cisco Silicon One) là **Longest-Prefix Match (LPM)**: **tuyến nào có độ dài tiền tố `/n` lớn nhất trong số các tuyến khớp bit với `D` sẽ thắng tuyệt đối**, bất kể thứ tự khai báo hay metric. Trong ví dụ trên, tuyến `10.24.132.0/24` (`n = 24`) thắng. Nếu triển khai LPM bằng quét tuyến tính bảng 1 triệu tuyến BGP thì router sẽ sập; thực tế nhân Linux dùng cây nhị phân nén **LC-Trie / FIB Trie**, còn phần cứng ASIC dùng **TCAM (Ternary Content-Addressable Memory)** tìm kiếm song song toàn bảng trong **đúng 1 chu kỳ xung nhịp**.

Hãy tự chạy đoạn Python dưới đây để kiểm chứng quy tắc khớp bit LPM và phân mảnh payload IPv4 theo bội số 8 byte:

```python
import ipaddress

routing_table = [
    ("0.0.0.0/0",       "ISP-GW"),
    ("10.24.0.0/16",    "Core-A"),
    ("10.24.128.0/20",  "Core-B"),
    ("10.24.132.0/24",  "Rack-Switch-3"),
]

def longest_prefix_match(dst_ip: str, table: list[tuple[str, str]]):
    ip_int = int(ipaddress.IPv4Address(dst_ip))
    best = None
    for cidr, nh in table:
        net = ipaddress.IPv4Network(cidr, strict=False)
        mask = int(net.netmask)
        if (ip_int & mask) == int(net.network_address):
            if best is None or net.prefixlen > best[0]:
                best = (net.prefixlen, cidr, nh)
    return best

for target in ["10.24.132.55", "10.24.140.9", "10.24.5.1", "8.8.8.8"]:
    plen, prefix, hop = longest_prefix_match(target, routing_table)
    print(f"Dst {target:13s} -> match {prefix:16s} (/{plen:<2d}) -> Next-Hop: {hop}")
```

### Lớp 3 — Đánh giá 2026 & Thực trạng Triển khai IPv6

Đến năm 2026, kho địa chỉ IPv4 công cộng `/24` trên thị trường chuyển nhượng vẫn dao động quanh mức 35–45 USD/IP, trong khi **tỷ lệ lưu lượng IPv6 toàn cầu đã vượt mốc 45–50%** (đặc biệt trên mạng di động 5G và mạng hộ gia đình đạt trên 60–75% tại nhiều quốc gia). Mọi ứng dụng client hiện đại chạy mô hình **Dual-Stack kết hợp Happy Eyeballs v2 (RFC 8305)**: khi phân giải được cả bản ghi `AAAA` (IPv6) và `A` (IPv4), client thử kết nối IPv6 trước; nếu sau khoảng `250 ms` kết nối IPv6 chưa phản hồi, client lập tức mở song song kết nối IPv4 và giữ kết nối nào bắt tay xong trước!

Tuy nhiên, người vận hành vẫn gặp một bẫy kinh điển của IPv6: nhiều máy chủ bật IPv6 cục bộ (`::1`) nhưng cấu hình sai tường lửa hoặc định tuyến trên mạng đám mây, khiến kết nối rơi vào trạng thái đợi timeout 250 ms ở mọi lượt gọi trước khi dự phòng về IPv4.

---

## 1.3. MTU, Path MTU Discovery (PMTUD) & Hiểm họa Phân mảnh IP

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy tưởng tượng một đoàn xe tải xuất phát từ kho hàng nhà bạn trên đường cao tốc rộng 4 làn (**Ethernet chuẩn `MTU = 1500` byte**). Giữa đường, đoàn xe phải chui qua một chiếc hầm hẹp chỉ vừa thùng xe rộng **1400 byte** (ví dụ đường hầm VPN WireGuard, GRE, IPsec hoặc PPPoE trừ bớt phần vỏ bọc). Nếu một gói tin IP dài trọn 1500 byte lao tới cửa hầm 1400 byte, sẽ có hai kịch bản xảy ra: hoặc chiếc xe bị cưa đôi thành hai mảnh nhỏ (*IP Fragmentation*), hoặc trạm gác hầm trả xe quay đầu bắt đóng gói lại cho vừa hầm (*Path MTU Discovery*). Nghe qua tưởng đơn giản, nhưng đây chính là nguồn gốc của những lỗi "treo kết nối bí ẩn" khó debug nhất trên Internet!

### Lớp 2 — Giải phẫu PMTUD, Phép chia Mảnh 8-Byte & ICMP Blackhole

**MTU (Maximum Transmission Unit)** là kích thước tối đa của toàn bộ gói tin Layer 3 (`IP Header + Transport Header + Payload`) có thể nhét vừa vào phần tải của một khung Layer 2 mà không phải cắt nhỏ. Trên Ethernet chuẩn, `MTU = 1500 byte`. Từ đây suy ra **MSS (Maximum Segment Size)** — kích thước tối đa phần *dữ liệu thuần TCP* trong một gói:
- Trên IPv4 (20B IP + 20B TCP không tính Options): $MSS = 1500 - 20 - 20 = 1460\text{ byte}$ (nếu bật Timestamp 12B như mặc định Linux, mỗi gói chở tối đa $1448\text{ byte}$ dữ liệu ứng dụng).
- Trên IPv6 (40B IP + 20B TCP): $MSS = 1500 - 40 - 20 = 1440\text{ byte}$ (hoặc $1428\text{ byte}$ nếu có TCP Timestamp).

Khi đi qua mạng đường hầm (chẳng hạn WireGuard thêm `32B` header + `16B` auth tag + `8B` UDP + `20B/40B` IP ngoài), MTU thực tế chỉ còn `1420` hoặc `1400 byte`. Hai cơ chế xử lý sự chênh lệch này hoạt động như sau:

1. **Phân mảnh IPv4 cổ điển (`DF = 0`):** Nếu máy gửi không bật cờ `DF` (ví dụ một số gói UDP DNSSEC hoặc ping lớn) dài `2000 byte` (20B IP header + 1980B dữ liệu) đi qua chặng `MTU 1500`:
   - Mảnh 1: 20B IP header + phần dữ liệu tối đa vừa $1500 - 20 = 1480\text{ byte}$. Kiểm tra $1480 \div 8 = 185$ (chia hết cho 8!). Vậy Mảnh 1 có `Total Length = 1500`, `MF = 1`, `Fragment Offset = 0`.
   - Mảnh 2: 20B IP header + $1980 - 1480 = 500\text{ byte}$ dữ liệu còn lại. Vậy Mảnh 2 có `Total Length = 520`, `MF = 0`, `Fragment Offset = 1480 / 8 = 185`.
   - **Tại sao IP Fragmentation cực kỳ độc hại?** Thứ nhất, nếu **chỉ 1 trong 2 mảnh bị rớt** trên mạng, toàn bộ gói gốc 2000 byte bị hủy và tầng trên phải gửi lại từ đầu (*khuếch đại tỷ lệ mất gói*). Thứ hai, nhiều router/tường lửa không lưu trạng thái mảnh phân mảnh nên không thấy được `SrcPort`/`DstPort` nằm ở mảnh 1 khi đọc mảnh 2, dẫn đến các kỹ thuật **vượt tường lửa hoặc tấn công DoS (Teardrop, FragFlood)** — đến mức nhiều nhà cung cấp cloud và DNS root chặn thẳng gói IP phân mảnh!
2. **Path MTU Discovery (PMTUD — RFC 1191 / RFC 8201):**
   Mọi hệ điều hành hiện đại (Linux, Windows, macOS) mặc định bật cờ **`DF = 1` (Don't Fragment)** cho **tất cả các gói TCP** (và phần lớn QUIC). Nếu gói `1500B` gặp chặng đường hầm `MTU 1420B`, router trung gian không được phép cắt gói mà phải hủy bỏ nó và gửi ngược về máy gửi bản tin **ICMP Type 3, Code 4 (*Fragmentation Needed / Datagram Too Big*)** (hoặc **ICMPv6 Type 2 *Packet Too Big***) kèm giá trị `Next-Hop MTU = 1420`. Khi nhận được bản tin ICMP này, máy gửi cập nhật bảng *Path MTU cache*, giảm kích thước gói xuống `1420B` và gửi lại!

```text
  Luồng Path MTU Discovery (PMTUD) vs ICMP Blackhole:
  Sender (MTU 1500) ──── IP(Len=1500, DF=1) ───▶ [Tunnel Router: Out MTU = 1420]
         ▲                                                │ (Không được cắt vì DF=1 -> DROP!)
         │                                                ▼
         └─── ICMP Type 3 Code 4 (Next-Hop MTU=1420) ─────┘
              *Nếu Firewall ở giữa chặn ICMP => BLACKHOLE: Sender phát lại 1500B mãi mãi!*
```

Đoạn mã Python sau minh họa chính xác cách tách một gói IPv4 `2000 byte` (`20B` header + `1980B` payload) khi đi qua chặng `MTU 1500` với `DF = 0`, kiểm chứng điều kiện bội số `8 byte` của trường `Fragment Offset`:

```python
def fragment_ipv4(total_payload_bytes: int, mtu: int = 1500, ip_hdr_len: int = 20):
    max_data = ((mtu - ip_hdr_len) // 8) * 8  # Làm tròn xuống bội số của 8: 1480B
    offset = 0
    frags = []
    while offset < total_payload_bytes:
        chunk = min(max_data, total_payload_bytes - offset)
        mf = 1 if (offset + chunk) < total_payload_bytes else 0
        frags.append({
            "total_len": ip_hdr_len + chunk,
            "payload": chunk,
            "MF": mf,
            "frag_offset_units_8B": offset // 8,
            "byte_range": f"{offset}..{offset + chunk - 1}",
        })
        offset += chunk
    return frags

for i, f in enumerate(fragment_ipv4(1980, mtu=1500), 1):
    print(f"Mảnh {i}: TotalLen={f['total_len']}B, Payload={f['payload']}B, MF={f['MF']}, Offset={f['frag_offset_units_8B']} ({f['byte_range']})")
```

:::concept Cạm bẫy "ICMP Blackhole" — Tại sao Kết nối Bắt tay Xong rồi Treo Chết?
Triệu chứng kinh điển của **PMTUD Blackhole** ngoài thực tế khiến hàng loạt kỹ sư mất hàng ngày trời gỡ lỗi:
1. Lệnh `ping` nhỏ (64 byte), bắt tay TCP (`SYN`/`SYN-ACK` ~60 byte) và bắt tay TLS `ClientHello` (~500 byte) **thành công 100%**.
2. Nhưng ngay khi máy chủ gửi chứng chỉ lớn hoặc phản hồi HTTP dài `1500 byte` (với cờ `DF = 1`), gói tin đụng vào bộ định tuyến VPN/PPPoE có `MTU 1420`.
3. Router gửi ngược lại gói `ICMP Fragmentation Needed (MTU=1420)`.
4. **Thảm họa xảy ra:** Quản trị viên một tường lửa nằm giữa mạng đã chặn **toàn bộ ICMP** theo lời khuyên bảo mật sai lầm cổ điển! Gói ICMP báo lỗi bị nuốt chửng; máy chủ không bao giờ biết đường truyền bị thắt cổ chai, cứ phát lại mãi gói 1500 byte sau mỗi chu kỳ `RTO` rồi kết nối rớt thảm hại!
- **Hai giải pháp thực chiến:** (a) Không bao giờ chặn mù quáng ICMP Type 3 Code 4 (IPv4) và ICMPv6 Type 2 (IPv6); (b) Bật **TCP MSS Clamping** tại router biên (`iptables/nftables tcp option maxseg size set rt mtu`) để ép giảm ngay trường MSS trong gói `SYN` lúc bắt tay xuống dưới ngưỡng đường hầm.
:::

### Lớp 3 — Đánh giá 2026: PLPMTUD (RFC 8899) & Chuẩn Mặc định Linux

Để không phụ thuộc sinh tử vào bản tin ICMP từ mạng trung gian vốn thường xuyên bị lọc mất, chuẩn **Packetization Layer Path MTU Discovery (PLPMTUD — RFC 4821 & RFC 8899)** được tích hợp sâu vào cả nhân Linux (`net.ipv4.tcp_mtu_probing = 1`) lẫn **giao thức QUIC (HTTP/3)**: tầng giao vận chủ động bắt đầu ở mức an toàn (chẳng hạn `1200 byte` đối với QUIC) rồi thăm dò tăng dần kích thước gói tin ứng dụng kèm cơ chế theo dõi ACK tầng trên. Nếu gói thăm dò `1450 byte` bị rớt liên tiếp trong khi gói `1280 byte` vẫn qua bình thường, tầng giao vận tự rút ra Path MTU thực tế mà không cần đợi bất kỳ bản tin ICMP nào từ router trung gian!

---

## 1.4. Phân loại NAT (Full Cone → Symmetric NAT), CGNAT & Cơ chế Vượt NAT

### Lớp 1 — Bài toán & Trực giác Thực tế

Khi 4,29 tỷ địa chỉ IPv4 trở nên quá ít ỏi so với hàng chục tỷ điện thoại, laptop và thiết bị IoT, Internet sống sót qua ba thập kỷ nhờ **NAT (Network Address Translation)**. Thiết bị phát Wi-Fi ở nhà bạn chỉ nhận duy nhất một địa chỉ IPv4 công cộng từ nhà mạng (hoặc thậm chí chỉ nhận một địa chỉ nội bộ của nhà mạng nếu đi qua CGNAT!), nhưng cho phép hàng chục thiết bị trong dải `192.168.1.0/24` cùng truy cập web đồng thời.

> **Tham chiếu chéo:** Cách nhân Linux dựng cặp giao diện ảo `veth`, cầu nối `Linux bridge` và dùng quy tắc `nftables MASQUERADE`/`DNAT` kết hợp bảng trạng thái `conntrack` cho từng container cục bộ đã được giải phẫu chi tiết trong **Git, Linux Primitives & Containers (`git-linux-containers`, Ch.05)**. Tại đây, chúng ta tập trung vào **hệ phân loại NAT trên Internet (RFC 3489 / RFC 4787)**, **Carrier-Grade NAT (CGNAT)** và **kỹ thuật đục lỗ P2P (STUN/TURN/ICE)**.

### Lớp 2 — Bốn Cấp độ NAT & Cơn ác mộng Symmetric NAT + CGNAT

Bản chất của NAPT (*Network Address Port Translation* — thường gọi tắt là NAT) là duy trì một bảng ánh xạ 5-tuple trong bộ nhớ router: khi máy khách nội bộ `192.168.1.42:50000` gửi gói ra ngoài tới máy chủ `A` (`203.0.113.10:443`), router viết lại địa chỉ nguồn thành `(IP_WAN:Port_mapped)`, chẳng hạn `198.51.100.7:62001`. Cách router quyết định **ai được phép gửi gói quay ngược vào cổng `62001`** và **liệu cổng `62001` có thay đổi khi đổi máy chủ đích `B` hay không** chia NAT thành 4 loại kinh điển:

| Loại NAT | Quy tắc Cấp cổng Ngoài khi Nội bộ Gửi tới Đích Khác | Ai Bên Ngoài Được Phép Gửi Ngược Vào `198.51.100.7:62001`? | Khả năng Kết nối P2P Trực tiếp (UDP Hole Punching) |
| :--- | :--- | :--- | :--- |
| **1. Full Cone (Endpoint-Independent Mapping & Filtering)** | Giữ nguyên `62001` cho mọi đích (`A`, `B`, `C`...) miễn cùng nguồn `192.168.1.42:50000`. | **BẤT KỲ AI** trên Internet biết `198.51.100.7:62001` đều gửi vào được. | **Rất dễ:** Chỉ cần biết cổng public qua STUN là hai peer nối thẳng. |
| **2. Address-Restricted Cone** | Giữ nguyên `62001` cho mọi đích. | Chỉ IP đích nào mà máy nội bộ **đã từng gửi gói ra trước đó** (bất kỳ cổng nào của IP đó). | **Dễ:** Hai peer gửi đồng thời 1 gói UDP tới nhau để mở bộ lọc IP. |
| **3. Port-Restricted Cone** *(Phổ biến ở router gia đình)* | Giữ nguyên `62001` cho mọi đích. | Chỉ đúng cặp **(IP đích + Cổng đích)** mà máy nội bộ đã gửi ra trước đó. | **Khả thi:** Hai peer phải biết chính xác cả IP lẫn Port public của nhau rồi đục lỗ đồng thời. |
| **4. Symmetric NAT** *(Doanh nghiệp / 4G-5G / nhiều CGNAT)* | **Cấp một cổng ngoài HOÀN TOÀN KHÁC** (`62002`, `62003`...) cho **mỗi cặp `(IP_dst, Port_dst)` khác nhau**! | Chỉ đúng cặp `(IP_dst, Port_dst)` tương ứng với cổng đã cấp cho nó. | **THẤT BẠI với STUN đơn thuần:** Cổng `62001` hỏi được từ STUN server khác hoàn toàn với cổng `62002` dùng để nói chuyện với Peer! |

Hãy theo dõi kịch bản **Symmetric NAT bẻ gãy P2P** để hiểu rõ từng bước:
1. Máy A nằm sau Symmetric NAT muốn gọi thoại WebRTC trực tiếp cho Máy B. Máy A hỏi máy chủ STUN (`stun.example.org:3478`). NAT của A cấp ánh xạ `(192.168.1.42:50000) <-> (198.51.100.7:62001)` và STUN báo lại cho A rằng: *"Địa chỉ ngoài của bạn là `198.51.100.7:62001`"*.
2. Máy A báo cho Máy B qua máy chủ tín hiệu (*signaling*): *"Hãy gửi gói UDP tới `198.51.100.7:62001`"*.
3. Nhưng ngay khi Máy A gửi gói đục lỗ hướng sang IP của Máy B, Symmetric NAT nhận thấy đây là **đích mới**, nên cấp cổng ánh xạ khác là `62002` — không phải `62001`! Gói của Máy B gửi vào `62001` bị Symmetric NAT chặn đứng ngay tại cửa vì địa chỉ nguồn là B chứ không phải máy chủ STUN!

Thêm vào đó, một hiện tượng ít người để ý là **NAT Hairpinning (Loopback Translation)**: khi hai máy trong **cùng một mạng LAN** cố gắng nói chuyện với nhau thông qua **IP WAN công cộng** của chính router nhà mình (ví dụ qua tên miền DDNS), gói tin đi tới cổng WAN của router và phải quay đầu ngược lại vào LAN. Nếu router giá rẻ không hỗ trợ Hairpin NAT, kết nối nội bộ qua tên miền public sẽ thất bại hoàn toàn!

#### Carrier-Grade NAT (CGNAT) & Kiến trúc Vượt NAT (STUN · TURN · ICE)

Vì thiếu IPv4, hàng loạt nhà mạng di động 4G/5G và nhà mạng cáp quang (ISP) ngày nay không cấp IPv4 public riêng cho router nhà bạn nữa, mà đặt thêm một tầng NAT khổng lồ ở hạ tầng nhà mạng gọi là **CGNAT (Carrier-Grade NAT)** sử dụng dải địa chỉ dùng chung **RFC 6598 (`100.64.0.0/10` — từ `100.64.0.0` đến `100.127.255.255`)**. Khi bạn mở trang cấu hình router thấy WAN IP bắt đầu bằng `100.64..100.127`, gói tin của bạn đang đi qua **ít nhất 2 tầng NAT lồng nhau (Double NAT)**! Kết quả là bạn không thể mở cổng (*port forwarding*) lưu trữ web tại nhà, giới hạn số cổng mỗi hộ gia đình bị bóp chặt (dễ rớt các game online/BitTorrent mở nhiều phiên UDP), và xác suất dính Symmetric NAT tăng vọt.

Bộ ba chuẩn **ICE (Interactive Connectivity Establishment — RFC 8445)** kết hợp **STUN** và **TURN** giải quyết bài toán này theo thứ tự ưu tiên chi phí:
1. **Thu thập ứng viên (Host, Server-Reflexive từ STUN, Relay từ TURN):** Thiết bị hỏi máy chủ **STUN** (chi phí cực rẻ, chỉ phản chiếu lại IP:Port công cộng nhìn thấy được) đồng thời giữ sẵn một kênh dự phòng trên máy chủ **TURN** (chuyển tiếp toàn bộ lưu lượng).
2. **Thử đục lỗ trực tiếp (UDP Hole Punching):** Nếu ít nhất một bên nằm sau Cone NAT hoặc hai bên dùng IPv6 thuần, các gói kiểm tra ICE xuyên thẳng qua được NAT — lưu lượng P2P chạy trực tiếp với độ trễ tối thiểu, không tốn băng thông máy chủ trung gian. (Mạng lưới Tailscale/WireGuard hiện đại thậm chí áp dụng thêm kỹ thuật *Birthday Attack* thử hàng loạt cổng khi gặp Symmetric NAT "khó tính").
3. **Chuyển tiếp qua TURN (Fallback bắt buộc):** Nếu cả hai đầu đều nằm sau Symmetric NAT không thể đoán cổng hoặc bị tường lửa doanh nghiệp chặn UDP hoàn toàn, ICE tự động chuyển qua **TURN** (bọc trong TLS trên cổng TCP 443 nếu cần) để bảo đảm kết nối thành công 100% dù tốn chi phí băng thông máy chủ relay.

:::modern2026 Thực tế Địa chỉ IP, MTU & NAT Năm 2026 | status=evolved
Đến năm 2026, kiến trúc tầng L2–L3 trên Internet vận hành theo bức tranh lai hai thế hệ:
1. **IPv6 Dual-Stack & Happy Eyeballs trở thành tuyến chính trên di động:** Hơn một nửa lưu lượng Web toàn cầu đi qua IPv6 thuần đầu–cuối **không qua bất kỳ tầng NAT nào**, triệt tiêu nhu cầu port forwarding và giúp P2P/QUIC đạt kết nối trực tiếp tức thì (miễn firewall stateful cho phép luồng phản hồi).
2. **CGNAT phủ sóng phần lớn kết nối IPv4 dân dụng:** Mọi ứng dụng thời gian thực (WebRTC, gọi video, game, mesh VPN như Tailscale/Netbird) buộc phải triển khai đầy đủ ICE/STUN/TURN, quản lý giữ sống bảng ánh xạ NAT (*NAT keepalive* mỗi 15–25 giây để không bị router xóa entry UDP idle), và kết hợp **QUIC Connection Migration** (Ch.04) để sống sót khi IP ánh xạ CGNAT thay đổi đột ngột lúc chuyển trạm phát sóng.
3. **PLPMTUD thay thế niềm tin vào ICMP:** Vì các middlebox và firewall vẫn tiếp tục lọc gói ICMP sai cách, mọi giao thức vận chuyển mới năm 2026 không còn tin tưởng tuyệt đối vào PMTUD cổ điển mà tự thăm dò Path MTU ở tầng giao vận, bảo đảm đường truyền thông suốt ngay cả qua nhiều lớp đóng gói VPN/tunnel chồng chéo.
:::

---

### Tóm tắt Nhanh Chương 1
- **Đóng gói & Byte Order:** Dữ liệu đi xuống từ L7→L2 được bọc thêm header từng tầng theo chuẩn **Big-Endian (Network Byte Order)**. Ethernet II dài tối thiểu **64 byte** (14B header + tối thiểu 46B payload + 4B **CRC-32**).
- **ARP:** Phân giải IP cục bộ thành MAC bằng gói Broadcast L2, không có xác thực nên dễ bị **ARP Spoofing** nếu switch thiếu bảo vệ DAI.
- **IPv4 vs IPv6:** IPv6 chuẩn hóa **header cố định 40 byte**, bỏ **Header Checksum** và **cấm router phân mảnh** để tăng tốc chuyển mạch phần cứng.
- **CIDR & LPM:** Router luôn chọn tuyến có độ dài tiền tố khớp dài nhất (Longest-Prefix Match).
- **MTU & NAT:** Bật cờ `DF` mà gặp **ICMP Blackhole** sẽ làm treo kết nối truyền dữ liệu lớn (khắc phục bằng MSS Clamping / PLPMTUD). Trong 4 loại NAT, **Symmetric NAT** kết hợp **CGNAT (`100.64.0.0/10`)** vô hiệu hóa STUN thuần túy và buộc phải dựa vào **ICE + TURN** (hoặc chuyển sang IPv6).
