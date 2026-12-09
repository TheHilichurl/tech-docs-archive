# Chương 4: Bảo mật TLS 1.3 & Giao vận Web Hiện đại (HTTP/2 vs HTTP/3 trên QUIC)

Ở ba chương đầu, chúng ta đã dựng nên một đường ống truyền dữ liệu tin cậy giữa hai tiến trình qua TCP hoặc UDP. Nhưng ngay cả khi TCP giao nhận đủ 100% byte không sai lệch, trên Internet công cộng vẫn tồn tại hai vấn đề lớn: (1) **Ai cũng có thể nghe lén hoặc sửa gói tin ở các router trung gian** nếu dữ liệu không được mã hóa và xác thực danh tính máy chủ; và (2) **TCP bộc lộ giới hạn độ trễ nghiêm trọng** khi phục vụ Web hiện đại vốn tải đồng thời hàng chục đến hàng trăm tài nguyên song song qua mạng di động không ổn định.

Chương này giải phẫu cuộc cách mạng ở nửa trên ngăn xếp mạng: cách **TLS 1.3** cắt giảm một nửa thời gian bắt tay xuống `1-RTT`, mã hóa toàn bộ chứng chỉ, và đánh đổi của chế độ `0-RTT`; sau đó đi sâu vào hành trình tiến hóa từ **HTTP/1.1 → HTTP/2 → HTTP/3 trên nền QUIC** để triệt tiêu tận gốc bẫy *Head-of-Line Blocking* và sống sót qua biến động IP khi chuyển mạng Wi-Fi sang 5G.

> **Tham chiếu chéo Mật mã học:** Chương này tập trung vào **máy trạng thái giao thức mạng, bố cục bản tin trên dây truyền, đường thời gian RTT và kiến trúc luồng**. Toàn bộ phần toán học sâu về đường cong Elliptic `X25519` (Montgomery Ladder), cấu trúc hàm dẫn xuất `HKDF` và cơ chế toán học của `AES-GCM` trên trường hữu hạn $GF(2^{128})$ / `ChaCha20-Poly1305` đã được trình bày đầy đủ trong chuyên khảo **Toán Rời rạc, Automata & Mật mã học Ứng dụng (`discrete-math-crypto`, Ch.04 & Ch.05)**.

---

## 4.1. Bắt tay TLS 1.3 (`1-RTT` ECDHE · HKDF Key Schedule · `0-RTT` Replay)

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong kỷ nguyên **TLS 1.2 (RFC 5246)**, để mở một phiên HTTPS mới qua TCP, máy khách phải trả một "hóa đơn độ trễ" đắt đỏ trước khi gửi được byte HTTP đầu tiên:
- `1 RTT` cho bắt tay TCP (`SYN` → `SYN-ACK` → `ACK`).
- `2 RTT` nữa cho bắt tay TLS 1.2 (`ClientHello` → `ServerHello + Certificate + ServerKeyExchange` → `ClientKeyExchange + ChangeCipherSpec` → `Server Finished`).
- Tức là trên tuyến Việt Nam – Mỹ (`RTT = 180 ms`), người dùng phải ngồi nhìn màn hình trắng suốt **`3 × 180 = 540 ms`** chỉ để mở cổng nói chuyện! Tệ hơn nữa, TLS 1.2 cho phép dùng bộ mã hóa **RSA Key Transport** không có *Forward Secrecy* (nếu khóa bí mật máy chủ bị đánh cắp sau nhiều năm, kẻ địch giải mã lại được toàn bộ lưu lượng cũ đã ghi âm!), để lộ **chứng chỉ X.509 ở dạng bản rõ**, và hỗ trợ nhiều chế độ đệm dễ bị tấn công kênh kề (*Padding Oracle*, *BEAST*, *ROBOT*).

**TLS 1.3 (RFC 8446)** dọn sạch hàng chục bộ mã hóa lỗi thời chỉ giữ lại đúng 5 bộ **AEAD** hiện đại (`TLS_AES_128_GCM_SHA256`, `TLS_AES_256_GCM_SHA384`, `TLS_CHACHA20_POLY1305_SHA256`, cùng hai bản CCM nhẹ cho IoT), bắt buộc **Ephemeral Diffie–Hellman (ECDHE)** bảo đảm *Forward Secrecy* cho 100% phiên, và cắt gọt bắt tay xuống còn đúng **`1-RTT`**!

### Lớp 2 — Giải phẫu Luồng Bản tin TLS 1.3 & HKDF Key Schedule

Bí quyết giúp TLS 1.3 rút từ `2-RTT` xuống `1-RTT` nằm ở một thay đổi tư duy táo bạo: thay vì đợi Server nói *"Tôi chọn thuật toán X25519"* rồi Client mới gửi khóa công khai Diffie–Hellman tạm thời ở lượt thứ hai, **Client "đoán trước" nhóm đường cong phổ biến nhất (`x25519` hoặc `X25519MLKEM768`) và nhét luôn khóa công khai tạm thời `KeyShare` vào ngay gói `ClientHello` đầu tiên!**

```text
  TLS 1.2 (2-RTT Handshake + Chứng chỉ Bản rõ):        TLS 1.3 (1-RTT Handshake + Chứng chỉ Mã hóa):
  Client                              Server           Client                               Server
    |--- ClientHello ------------------>|                |--- ClientHello                   |
    |<-- ServerHello + Cert (CLEAR!)    |                |    + key_share (X25519) -------->| [Tính Shared Secret]
    |    + ServerKeyExchange (ECDHE) ---|                |                                  | [Dẫn xuất Handshake Key]
    |--- ClientKeyExchange              |                |<-- ServerHello (+ key_share)     |
    |    + ChangeCipherSpec + Finished >|                |  { EncryptedExtensions }         | (ĐÃ MÃ HÓA từ đây!)
    |<-- ChangeCipherSpec + Finished ---|                |  { Certificate + CertVerify }    |
    |=== Application Data (sau 2 RTT) ==|                |  { Finished } <------------------|
                                                         |--- { Finished } + HTTP Request ->| (Chỉ mất 1 RTT!)
                                                         |<== Application Data =============|
  *(Ký hiệu { ... } biểu thị phần đã được mã hóa bằng Handshake Traffic Key)*
```

Nếu tình cờ Client đoán sai nhóm đường cong mà Server không hỗ trợ, Server trả về `HelloRetryRequest` tốn thêm 1 RTT — nhưng trong thực tế hơn 99% kết nối hỗ trợ `x25519` nên bắt tay thành công ngay trong **`1-RTT`**.

#### Giải phẫu HKDF Key Schedule của TLS 1.3

TLS 1.3 dẫn xuất toàn bộ khóa theo mô hình **tách biệt chặt chẽ từng giai đoạn qua `HKDF-Extract` và `HKDF-Expand-Label`**, ràng buộc mật mã vào **`Transcript-Hash`** (mã băm cộng dồn toàn bộ các bản tin bắt tay đã trao đổi để chống sửa đổi hoặc hạ cấp giao thức):

```text
                       0 (hoặc PSK nếu nối lại phiên 0-RTT)
                       │
                       ▼
                 HKDF-Extract ──▶ Early Secret ──▶ binder_key / client_early_traffic_secret (0-RTT)
                       │
                 Derive-Secret(..., "derived", "")
                       │
      ECDHE Shared ──▶ HKDF-Extract ──▶ Handshake Secret
      Secret (X25519)       ├──▶ client_handshake_traffic_secret (Mã hóa Client Finished)
                            └──▶ server_handshake_traffic_secret (Mã hóa Cert & Server Finished!)
                       │
                 Derive-Secret(..., "derived", "")
                       │
           0 ────────▶ HKDF-Extract ──▶ Master Secret
                            ├──▶ client_application_traffic_secret_0 (Mã hóa HTTP Request)
                            ├──▶ server_application_traffic_secret_0 (Mã hóa HTTP Response)
                            └──▶ resumption_master_secret ──▶ sinh NewSessionTicket cho lần sau
```

Nhìn sơ đồ dẫn xuất khóa trên, bạn thấy ngay một điểm tiến bộ vượt bậc về bảo mật của TLS 1.3:
- Ngay sau khi Server gửi xong `ServerHello` (chứa `KeyShare` của Server), cả hai bên đã có đủ đầu vào để tính **`server_handshake_traffic_secret`**! Nhờ vậy, **`EncryptedExtensions` (ALPN), `Certificate` (chứng chỉ X.509 chứa danh tính tổ chức), `CertificateVerify` (chữ ký chứng minh Server giữ Private Key của chứng chỉ) và `Finished` đều ĐƯỢC MÃ HÓA HOÀN TOÀN** trước khi rời khỏi Server! Kẻ nghe lén thụ động không còn nhìn thấy chứng chỉ của bạn là ai nữa.
- Khi Server gửi xong `Finished`, nó có thể gửi tiếp **`NewSessionTicket`** chứa một vé phiên (*Pre-Shared Key — PSK*) dùng cho lần quay lại tiếp theo.

#### Cơ chế `0-RTT` Early Data & Hiểm họa Replay Attack

Nếu Client đã từng kết nối với Server trước đó và lưu lại vé phiên `PSK` từ `NewSessionTicket`, ở lần kết nối tiếp theo Client có thể chuyển sang chế độ **`0-RTT Early Data`**: Client gửi ngay `ClientHello` (mang `pre_shared_key` + `early_data`) **kèm theo dữ liệu HTTP Request đã mã hóa bằng `client_early_traffic_secret` ngay trong gói tin đầu tiên mà không cần chờ Server trả lời gì cả!**

:::concept Rủi ro Sống còn của TLS 1.3 `0-RTT`: Tấn công Phát lại (Replay Attack)
Mặc dù `0-RTT` nghe vô cùng hấp dẫn vì giảm độ trễ thiết lập TLS về `0 ms` (chỉ còn `1-RTT` của TCP nếu dùng TCP, hoặc thực sự **`0-RTT` tổng thể** khi chạy trên **QUIC**!), RFC 8446 cảnh báo cực kỳ gay gắt về một lỗ hổng cố hữu: **`0-RTT` KHÔNG có cơ chế chống phát lại tự động ở tầng TLS và KHÔNG có Forward Secrecy cho gói tin đầu tiên đó!**
- **Kịch bản Tấn công:** Một kẻ tấn công đứng trên đường mạng bắt được gói tin đầu tiên chứa `ClientHello + {POST /api/transfer?to=hacker&amount=1000}` gửi ở chế độ `0-RTT`. Kẻ tấn công **không cần giải mã được nội dung bên trong** — nó chỉ cần **copy nguyên xi chuỗi byte thô đó và gửi lặp lại 100 lần** tới máy chủ! Vì gói `0-RTT` chưa có sự tham gia của số ngẫu nhiên mới `ServerHello.random` và chưa có `ECDHE` mới, máy chủ sẽ giải mã thành công cả 100 lần nếu không tự triển khai bộ nhớ trạng thái chống trùng lặp!
- **Quy tắc Bắt buộc khi Dùng `0-RTT`:**
  1. **Chỉ cho phép trên các thao tác Lũy đẳng (Idempotent):** Chỉ dùng cho `GET` đọc dữ liệu tĩnh hoặc tìm kiếm; máy chủ HTTP/Reverse Proxy (Nginx, Cloudflare, Envoy) mặc định gắn thêm header `Early-Data: 1` khi chuyển tiếp để ứng dụng backend biết từ chối mọi `POST`/`PUT`/`DELETE` (trả về mã trạng thái HTTP **`425 Too Early`** buộc client gửi lại sau khi hoàn tất 1-RTT!).
  2. **Giới hạn Cửa sổ Thời gian & Single-Use Tickets:** Server chỉ chấp nhận `0-RTT` trong một cửa sổ thời gian rất ngắn quanh `ticket_age` (ví dụ `±10 giây`) và dùng bộ lọc Bloom Filter/cache phân tán theo dõi ticket đã dùng để giảm thiểu phát lại.
:::

---

## 4.2. Từ HTTP/1.1 → HTTP/2 (Binary Framing, HPACK) & Bẫy TCP Head-of-Line Blocking

### Lớp 1 — Bài toán & Trực giác Thực tế

Một trang web hiện đại trung bình cần tải `40–100` tài nguyên (HTML, CSS, JS, font, ảnh, API JSON). Trong **HTTP/1.1**, mỗi kết nối TCP chỉ phục vụ **tuần tự từng cặp Request/Response một**: mặc dù *HTTP Keep-Alive* cho phép dùng lại kết nối TCP đó cho yêu cầu thứ hai sau khi yêu cầu thứ nhất xong, và *HTTP Pipelining* từng thử cho gửi dồn nhiều yêu cầu liên tiếp nhưng vẫn bắt buộc máy chủ trả về đúng thứ tự FIFO (một truy vấn API chậm phía đầu làm đứng hình toàn bộ ảnh phía sau — *Application-Layer HoL Blocking*). Để lách luật, các trình duyệt đành mở **6 kết nối TCP song song cho mỗi tên miền** (gây lãng phí bắt tay TCP/TLS gấp 6 lần, tranh chấp cửa sổ tắc nghẽn `cwnd`, và ép kỹ sư dùng các mẹo domain sharding).

**HTTP/2 (RFC 9113, 2015)** ra đời với lời hứa giải phóng hoàn toàn giới hạn 6 kết nối: **ghép toàn bộ hàng trăm yêu cầu và phản hồi song song vào DUY NHẤT MỘT kết nối TCP** thông qua định dạng khung nhị phân (**Binary Framing**).

### Lớp 2 — Giải phẫu Khung Nhị phân HTTP/2, HPACK & Cái bẫy TCP HoL Blocking

Bên trong một kết nối TCP của HTTP/2, khái niệm văn bản dòng lệnh biến mất hoàn toàn. Mọi giao tiếp được cắt thành **Frame nhị phân dài tối thiểu 9 byte header**:

```text
  HTTP/2 Binary Frame Header (9 bytes):
  +-----------------------------------------------+
  |                 Length (24 bits)              |  Độ dài Payload (mặc định tối đa 16.384 B)
  +---------------+---------------+---------------+
  |   Type (8b)   |   Flags (8b)  |
  +-+-------------+---------------+-------------------------------+
  |R|                 Stream Identifier (31 bits)                 |  Client mở ID lẻ (1,3,5...)
  +-+-------------------------------------------------------------+  Server mở ID chẵn (2,4,6...)
  |                   Frame Payload (0...)                        |
  +---------------------------------------------------------------+
```

Các loại khung cốt lõi gồm `HEADERS` (`0x1`, mang header đã nén), `DATA` (`0x0`, mang body), `SETTINGS` (`0x4`), `WINDOW_UPDATE` (`0x8`, cơ chế Flow Control riêng ở tầng HTTP/2 cho từng stream và toàn kết nối để một stream tải file lớn không làm ngạt stream khác!), `PING` (`0x6`), `RST_STREAM` (`0x3`, hủy riêng một stream mà không đóng kết nối TCP), và `GOAWAY` (`0x7`).

Để không lặp lại hàng trăm byte lặp đi lặp lại như `User-Agent`, `:authority`, `Cookie` trên mỗi request, HTTP/2 sử dụng bộ nén **HPACK (RFC 7541)**: kết hợp **Static Table** (61 cặp header phổ biến cố định), **Dynamic Table** (bảng FIFO động tự cập nhật đồng bộ giữa hai đầu kết nối — nếu giá trị giống lần trước, chỉ cần gửi **1 byte chỉ số** thay vì cả chuỗi!), và **Huffman Coding**.

#### Tại sao HTTP/2 Vẫn Tắc Cứng khi Mạng Mất Gói? (TCP Head-of-Line Blocking)

Dù HTTP/2 xóa sạch HoL Blocking ở tầng ứng dụng (Stream 3 trả lời xong trước vẫn có thể gửi frame xen kẽ trước Stream 1!), nó **vẫn chạy trên một luồng byte tuần tự duy nhất của TCP**. Và nhân hệ điều hành (Kernel TCP Stack) hoàn toàn mù tịt trước khái niệm "Stream ID" của HTTP/2!

Hãy theo dõi kịch bản thực tế tai hại này:
1. Máy chủ gửi 3 phân đoạn TCP liên tiếp qua một kết nối HTTP/2:
   - Gói TCP #1 (`Seq=1000..2448`) chứa dữ liệu của **Stream 1** (JS bundle).
   - Gói TCP #2 (`Seq=2448..3896`) chứa dữ liệu của **Stream 3** (CSS).
   - Gói TCP #3 (`Seq=3896..5344`) chứa dữ liệu của **Stream 5** (API JSON).
2. **Sự cố:** Gói TCP #1 **bị rớt** trên mạng Wi-Fi, trong khi Gói #2 (Stream 3) và Gói #3 (Stream 5) **đã tới card mạng của bạn nguyên vẹn và sạch sẽ!**
3. **Thảm họa:** Nhân Linux ở máy bạn giữ Gói #2 và Gói #3 lại bên trong vùng đệm Out-of-Order của kernel, **từ chối giao một byte nào của Stream 3 và Stream 5 cho trình duyệt qua `recv()`** cho tới khi Gói #1 được máy chủ phát lại và tới nơi (mất thêm ít nhất `1–2 RTT`)! Toàn bộ 100 stream HTTP/2 đang ghép kênh trên kết nối TCP đó bị **đóng băng đồng loạt (TCP Head-of-Line Blocking)**! Kết quả thực nghiệm cho thấy khi tỷ lệ mất gói vượt ngưỡng **2–5%**, HTTP/2 trên 1 kết nối TCP thậm chí chạy **chậm hơn** mô hình 6 kết nối TCP cổ điển của HTTP/1.1!

---

## 4.3. Bước nhảy HTTP/3 & QUIC (UDP-Based · Independent Streams · Connection Migration)

### Lớp 1 — Bài toán & Trực giác Thực tế

Để giải quyết tận gốc cơn ác mộng *TCP HoL Blocking* và sự chậm chạp của bắt tay TCP+TLS rời rạc, tại sao kỹ sư không sửa trực tiếp giao thức TCP trong nhân Linux? Câu trả lời thực tế đầy cay đắng gọi là **"Middlebox Ossification" (Sự hóa đá của các hộp trung gian)**: hàng trăm triệu router, NAT và tường lửa doanh nghiệp trên khắp thế giới đã cài cứng bộ lọc đọc header TCP truyền thống; bất kỳ cờ TCP mới hay tùy chọn mới nào (như Multipath TCP hay TCP Fast Open) đi qua mạng công cộng thường bị chặn rơi không thương tiếc! Ngoài ra, cập nhật nhân OS của hàng tỷ thiết bị mất cả thập kỷ.

Giải pháp thiên tài của Jim Roskind (Google) và chuẩn hóa bởi IETF thành **QUIC (RFC 9000 / 9001 / 9002)** cùng **HTTP/3 (RFC 9114)** là: **xây dựng một giao thức giao vận đáng tin cậy, kiểm soát tắc nghẽn và mã hóa tích hợp hoàn toàn trên nền UDP cổng 443, chạy ngay trong User-Space!**

### Lớp 2 — Giải phẫu Kiến trúc QUIC, Bắt tay Gộp, QPACK & Connection Migration

QUIC không phải là "UDP không đáng tin cậy" — QUIC **tự triển khai lại toàn bộ sự tin cậy của TCP (ACK, retransmission, sliding window, congestion control CUBIC/BBRv3)** nhưng tái thiết kế sạch sẽ từ tờ giấy trắng dựa trên 35 năm bài học của TCP:

```text
  So sánh Ngăn xếp Truyền tải:
  [ HTTP/2 ]                             [ HTTP/3 ]
  [ TLS 1.3 (lớp bọc tách rời) ]         [ QPACK + HTTP/3 Framing ]
  [ TCP (trong Kernel: 1 byte-stream) ]  [ QUIC (User-space: Multi-Stream + Tích hợp TLS 1.3!) ]
  [ IP ]                                 [ UDP (8B) ]
                                         [ IP ]
```

Hãy bóc tách **5 đột phá kiến trúc** bên trong khung dây của QUIC và HTTP/3:

```text
  Khắc phục TCP HoL Blocking & Di trú Kết nối trên QUIC:
  [HTTP/2 trên 1 TCP]   Gói TCP #1 (Stream 1) MẤT ──▶ Gói TCP #2 (Stream 3) & #3 (Stream 5) BỊ KẸT trong Kernel!
  [HTTP/3 trên QUIC]    UDP #1 (Stream 1) MẤT     ──▶ UDP #2 (Stream 3) & UDP #3 (Stream 5) GIAO NGAY LẬP TỨC!

  Connection Migration (Wi-Fi -> 5G):
  [Client Wi-Fi 192.168.1.5:51200] ──(DCID=0x8a3f9c..., PATH_CHALLENGE)──▶ [Server giữ nguyên phiên!]
  [Client 5G    10.20.4.9:61044]   ──(Cùng DCID=0x8a3f9c...!)────────────▶ [Tiếp tục tải không rớt!]
```

1. **Gộp Bắt tay Giao vận & Mật mã xuống `1-RTT` (và `0-RTT` Thực thụ):**
   QUIC nhúng thẳng máy trạng thái bắt tay **TLS 1.3** vào bên trong các gói tin **`QUIC Initial`** đầu tiên (bắt buộc đệm tối thiểu `1200 byte` ngay ở gói Initial đầu để vừa kiểm tra Path MTU vừa chống tấn công khuếch đại DDoS UDP!). Nhờ đó:
   - Lượt đầu tiên (`1-RTT`): Client gửi `QUIC Initial (TLS ClientHello + KeyShare)` → Server trả lời ngay `QUIC Initial + QUIC Handshake (ServerHello + Encrypted Cert + Finished)` → **Ngay sau đúng 1 RTT, cả lớp giao vận lẫn lớp mã hóa đã sẵn sàng truyền dữ liệu HTTP/3!** (So với `2 RTT` của TCP + TLS 1.3, và `3–4 RTT` của TCP + TLS 1.2).
   - Ở chế độ nối lại phiên **`0-RTT`**, Client gửi thẳng dữ liệu HTTP/3 mã hóa cùng lúc với gói `QUIC Initial` — đạt đúng **`0 RTT`** thực nghĩa trước khi nhận bất kỳ phản hồi nào từ Server!
2. **Đa luồng Độc lập Không Khóa Lẫn nhau (Independent Stream Multiplexing):**
   Trong QUIC, khái niệm **Stream** nằm ngay bên trong tầng giao vận (chứ không phải tầng ứng dụng như HTTP/2!). Mỗi gói UDP chở một **QUIC Packet** chứa các khung `STREAM` có `Stream ID` và `Offset` độc lập. Nếu gói UDP chở `Stream 3` bị rớt, phía nhận chỉ giữ riêng vùng nhớ chờ phát lại của `Stream 3`, còn `Stream 1` và `Stream 5` nằm ở các gói UDP khác **được giải mã và giao ngay lập tức lên ứng dụng HTTP/3 mà không hề chờ đợi!**
3. **Di trú Kết nối bằng `Connection ID` (Wi-Fi ↔ 5G Seamless Migration):**
   TCP nhận diện kết nối cứng bằng bộ 4 `(SrcIP, SrcPort, DstIP, DstPort)`. Khi bạn bước ra khỏi cửa nhà khiến điện thoại chuyển từ Wi-Fi sang mạng di động 5G, `SrcIP` và ánh xạ NAT `SrcPort` thay đổi lập tức — mọi kết nối TCP đang chạy lập tức chết ngắt và phải bắt tay lại từ đầu!
   QUIC tách rời định danh kết nối khỏi địa chỉ IP bằng trường **`Destination Connection ID (DCID)`** (0–20 byte ngẫu nhiên) nằm ở phần đầu không mã hóa của mọi gói QUIC. Khi thiết bị đổi sang IP 5G mới và gửi gói QUIC tiếp theo mang cùng `DCID`, máy chủ nhìn vào `DCID` nhận ra ngay phiên cũ, chạy một kiểm tra ngắn **`PATH_CHALLENGE` / `PATH_RESPONSE`** xác minh địa chỉ IP mới không bị giả mạo, và **tiếp tục luồng tải tệp hoặc cuộc gọi video mượt mà không đứt quãng!**
4. **Bộ nén Header `QPACK` (RFC 9204 — Thay thế `HPACK` chống HoL):**
   Tại sao HTTP/3 không thể dùng nguyên `HPACK` của HTTP/2? Vì bảng động của `HPACK` yêu cầu mọi gói `HEADERS` phải giải mã đúng thứ tự gửi; nếu gói tin mang cập nhật bảng động đến sau gói tham chiếu nó trên một stream khác, `HPACK` sẽ giải mã sai bét! **QPACK** giải quyết bằng cách tách hai **Stream Điều khiển Một chiều** riêng biệt cho Encoder/Decoder (`QPACK Encoder Stream` & `Decoder Stream`), buộc bên gửi chỉ tham chiếu đến các mục Dynamic Table đã được phía bên kia xác nhận nhận thành công (*Known Received Count*), bảo toàn lợi thế độc lập luồng 100%.
5. **Mã hóa Header Giao vận & Giải quyết Nhập nhằng Đo RTT (Loss Recovery RFC 9002):**
   - Trong TCP, mọi trường `Seq`, `Ack`, `Window`, `SYN/FIN` truyền ở dạng **bản rõ**, cho phép middlebox tùy tiện đọc, sửa hoặc đóng băng thiết kế giao thức. Trong QUIC, **toàn bộ payload và hầu hết các trường điều khiển giao vận (như `ACK`, `STREAM`, `CONNECTION_CLOSE`, cả số thứ tự `Packet Number`) đều ĐƯỢC MÃ HÓA AEAD**, chỉ chừa lại vài bit đầu (*Short Header + DCID*) cho router/load balancer định tuyến!
   - **Xóa bỏ Thuật toán Karn bằng `Packet Number` đơn điệu tăng:** Trong QUIC, mỗi gói tin gửi đi **luôn mang một `Packet Number` mới tăng ngặt** (gói #1 gửi lại dữ liệu cũ không dùng lại số `#1` mà mang số mới `#5`, bên trong chứa khung `STREAM` mang cùng `Stream Offset` cũ!). Do đó, khi nhận `ACK` xác nhận `Packet #5`, bên gửi biết chắc chắn 100% đó là phản hồi cho lần gửi lúc gửi `#5`, đo được RTT chính xác tuyệt đối không bao giờ nhầm lẫn như TCP!

| Tiêu chí Kỹ thuật | HTTP/1.1 (Keep-Alive) | HTTP/2 (over TCP + TLS 1.3) | HTTP/3 (over QUIC / UDP + TLS 1.3) |
| :--- | :--- | :--- | :--- |
| **Độ trễ Bắt tay Lần đầu** | 1 RTT (TCP) + 1 RTT (TLS 1.3) = **2 RTT** | 1 RTT (TCP) + 1 RTT (TLS 1.3) = **2 RTT** | **1 RTT** (Gộp QUIC + TLS 1.3) |
| **Độ trễ Nối lại (`0-RTT`)** | Tối thiểu **1 RTT** (vẫn tốn TCP SYN) | Tối thiểu **1 RTT** (vẫn tốn TCP SYN) | **0 RTT thực thụ** (gửi HTTP ngay gói đầu) |
| **HoL Blocking Tầng Ứng dụng** | **Nặng** (phải mở 6 TCP connections) | **Không** (nhờ Binary Framing) | **Không** |
| **HoL Blocking Tầng Giao vận** | Có trên từng kết nối | **Nặng** (1 gói TCP rớt đóng băng mọi stream) | **Không** (Stream mất gói tách biệt hoàn toàn) |
| **Chuyển mạng Wi-Fi ↔ 5G** | Rớt kết nối (4-tuple thay đổi) | Rớt kết nối (4-tuple thay đổi) | **Sống sót** (`Connection ID Migration`) |
| **Nén Header** | Không (văn bản lặp lại) | `HPACK` (phụ thuộc thứ tự TCP) | `QPACK` (chống HoL giữa các stream) |
| **Tối ưu Kernel / CPU 2026** | Tận dụng `GRO/GSO` & `sendfile` cực tốt | Tận dụng `GRO/GSO` & `kTLS` cực tốt | Tốn CPU user-space hơn (~1.5–2x nếu chưa bật `UDP GSO`/`GRO`) |

### Lớp 3 — Đánh giá 2026: Thực trạng HTTP/3, Hiệu năng CPU & Tối ưu UDP GSO/GRO

:::modern2026 Thực tế Triển khai TLS 1.3 & HTTP/3/QUIC Năm 2026 | status=evolved
Đến năm 2026, **HTTP/3 trên nền QUIC đã chiếm khoảng 30–35% tổng lưu lượng Web toàn cầu** (và gần như thống trị tại Google, Meta, Cloudflare, YouTube). Tuy nhiên, hai thực tế kỹ thuật cần cân nhắc kỹ khi vận hành:
1. **Chi phí CPU cao hơn TCP truyền thống & Giải pháp UDP GSO/GRO:** TCP tận dụng 40 năm tối ưu hóa trong nhân Linux và chip NIC (`TSO/LRO`, `kTLS`). Để thu hẹp khoảng cách chi phí CPU user-space của QUIC, các máy chủ năm 2026 bắt buộc bật **`UDP_SEGMENT` (GSO)** và **`UDP_GRO`** (trên nhân Linux 5.x/6.x) để gom hàng chục gói QUIC 1.2KB thành một lượt chuyển qua ranh giới User/Kernel, kết hợp kiểm tra trực tiếp bằng `openssl s_client` và `curl --http3-only`.
2. **Happy Eyeballs cho HTTP/3:** Vì ~3–5% mạng doanh nghiệp vẫn chặn hoặc bóp băng thông UDP/443, trình duyệt năm 2026 chạy đua song song kết nối QUIC (dựa vào `HTTPS` DNS record hoặc `Alt-Svc`) với TCP HTTP/2 để tự động fallback không gián đoạn.
:::

Bạn có thể kiểm tra bắt tay TLS 1.3, nhóm khóa trao đổi (`X25519` hoặc `X25519MLKEM768`) và vé phiên `NewSessionTicket` trực tiếp trên terminal bằng `openssl`:

```bash
# Soi chi tiết bắt tay TLS 1.3, ALPN h2, nhóm khóa Server Temp Key và NewSessionTicket
openssl s_client -connect cloudflare.com:443 -tls1_3 -alpn h2 -msg -brief < /dev/null 2>&1 | head -n 30
```

---

### Tóm tắt Nhanh Chương 4
- **TLS 1.3:** Bắt buộc ECDHE (*Forward Secrecy*), nhét `KeyShare` vào `ClientHello` để đạt **bắt tay `1-RTT`**, mã hóa cả chứng chỉ bằng `server_handshake_traffic_secret` dẫn xuất qua **HKDF**, và giới hạn **`0-RTT`** chỉ cho thao tác lũy đẳng do rủi ro **Replay Attack**.
- **HTTP/2:** Đa kênh bằng Binary Framing và nén `HPACK` trên **một kết nối TCP**, giải quyết HoL tầng ứng dụng nhưng mắc bẫy **TCP Head-of-Line Blocking** khi mạng mất gói.
- **HTTP/3 trên QUIC:** Chạy trên UDP cổng `443`, gộp bắt tay còn **`1-RTT` (`0-RTT` thực thụ)**, tách độc lập từng **Stream**, dùng **QPACK**, bảo vệ định danh phiên qua biến động IP bằng **Connection ID Migration**, và mã hóa cả header giao vận để chống *middlebox ossification*.
