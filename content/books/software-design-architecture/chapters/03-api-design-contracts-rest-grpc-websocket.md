# Chương 3: Thiết kế API & Kỹ nghệ Giao ước (`REST`, `gRPC`, `WebSocket`)

Khi bạn triển khai một thư viện hoặc một API dịch vụ cho đội ngũ khác dùng, ranh giới giữa hai bên được định nghĩa bằng một **Giao ước (Contract)**. Bề ngoài, giao ước trông giống một tài liệu OpenAPI hoặc một tệp `.proto` đơn giản. Nhưng trong thực tế nhiều năm vận hành, mọi sai sót nhỏ tại biên giao ước — từ việc quên bảo vệ khóa lũy đẳng khi mạng đứt, chọn sai kiểu phân trang `OFFSET` trên bảng có dữ liệu mới chèn liên tục, cho tới tái sử dụng một số trường Protobuf đã xóa — đều trở thành sự cố production rất khó thu hồi.

Chương này đi sâu vào **Kỹ nghệ Giao ước (Contract Engineering)**: bắt đầu từ **Định luật Hyrum** giải thích tại sao mọi chi tiết ngầm đều có thể bị khách hàng phụ thuộc, giải phẫu định dạng nhị phân **gRPC/Protobuf** so với **REST** và **WebSocket/SSE**, thiết kế **Idempotency Keys** an toàn tuyệt đối cho giao dịch tài chính, vạch trần bẫy **Offset Pagination** so với **Keyset Cursor**, và chuẩn hóa **API Versioning** cùng tiêu đề **Rate Limiting / Backpressure**.

---

## 1. Định luật Hyrum (Hyrum's Law) & Kỷ luật Bảo vệ Giao ước

### Lớp 1 — Bài toán & Trực giác thực tế

Một đội ngũ phát hành API `GET /v1/orders` với tài liệu chỉ cam kết trả về danh sách đơn hàng dạng mảng JSON, **không hề hứa** danh sách đó được sắp xếp theo thứ tự nào hay chuỗi lỗi trả về câu chữ cụ thể ra sao. Hai năm sau, khi kỹ sư tối ưu hóa câu SQL bỏ mệnh đề ngầm định hoặc dịch câu báo lỗi sang chuẩn mới hơn, ứng dụng di động của đối tác bỗng nhiên sập hàng loạt! Hóa ra ứng dụng di động đó tự mặc định phần tử `[0]` là đơn mới nhất và dùng regex `if "out of stock" in resp.message:` để bật màn hình hết hàng.

Hiện tượng phổ quát này được Hyrum Wright (kỹ sư Google) khái quát thành **Định luật Hyrum (Hyrum's Law)**:
> *"Với số lượng người dùng API đủ lớn, việc bạn hứa hẹn gì trong tài liệu giao ước không còn quan trọng nữa: **mọi hành vi quan sát được của hệ thống đều sẽ bị ai đó phụ thuộc vào**."*

### Lớp 2 — Năm Kênh Rò rỉ Ngầm của Định luật Hyrum & Cách Phòng vệ

Định luật Hyrum chỉ ra rằng diện tích bề mặt thực tế của một giao ước lớn hơn nhiều so với tài liệu OpenAPI hay `.proto`. Năm chi tiết triển khai hay bị khách hàng "bám víu" trái phép nhất gồm:

1. **Thứ tự mặc định không xác định:** Thứ tự khóa trong JSON object hoặc thứ tự phần tử khi truy vấn thiếu `ORDER BY` (PostgreSQL có thể đổi thứ tự dòng vật lý sau `VACUUM` hoặc Parallel Seq Scan).
2. **Định dạng chuỗi nội bộ & Con trỏ lộ cấu trúc DB:** Trả về `next_page_token="offset=40&ts=1710000100"` khiến client tự lắp ghép tham số `ts` giả mạo thay vì coi con trỏ là chuỗi mờ.
3. **Thông điệp lỗi văn bản tự do (`"Item 42 missing"`):** Client dùng regex phân tích chuỗi tiếng Anh thay vì đọc mã lỗi máy đọc (`error_code`).
4. **Độ trễ thực thi (Timing Assumptions):** Client mặc định một endpoint ghi đồng bộ xong xuôi trước khi phản hồi, hoặc quên cấu hình timeout vì bình thường API phản hồi dưới 50 ms.
5. **Phân biệt `null` và Thiếu trường (Omitted Field):** Một số trình phân tích JSON ở client phân biệt `{"discount": null}` với `{}`.

Để **chủ động chống lại Định luật Hyrum**, đội ngũ Google SWE và các nhóm hạ tầng API 2026 áp dụng bốn kỹ thuật thiết kế phòng thủ:
- **Làm mờ mọi mã định danh nội bộ (Opaque Cursors & IDs):** Mã hóa con trỏ phân trang bằng Base64url + chữ ký HMAC (hoặc bọc chuỗi vô nghĩa không chứa tên cột SQL) để client không thể tự chế hay bóc tách nội dung.
- **Chuẩn hóa mã lỗi máy đọc (RFC 9457 Problem Details):** Cố định trường `type` (URI định danh lỗi) và `code`, giữ thông điệp `detail` chỉ dành cho con người đọc khi gỡ lỗi.
- **Tài liệu hóa tường minh hành vi không đảm bảo & Xáo trộn trong Test (Determinism Breaking):** Một số thư viện (như map iteration trong Go tự động randomize seed ngẫu nhiên mỗi lần chạy) cố tình phá vỡ thứ tự lặp ngầm để ép người tiêu thụ không thể phụ thuộc vào thứ tự vô định!

### Lớp 3 — Trade-offs Giao ước Công khai vs Nội bộ

Mức độ phòng thủ Hyrum's Law cần tỷ lệ thuận với **bán kính kiểm soát (Blast Radius)**. Với **API Công khai (Public External API)** phục vụ hàng nghìn đối tác không thể nâng cấp đồng loạt, bạn gần như không bao giờ được phá vỡ các hành vi quan sát được cũ — mọi thay đổi cấu trúc phải tạo đường dẫn hoặc trường mới hoàn toàn. Với **API Nội bộ (Internal RPC)** trong cùng một Monorepo nơi đội ngũ sở hữu công cụ tái cấu trúc tự động trên toàn bộ người gọi, chi phí đổi giao ước thấp hơn nhiều, nhưng vẫn cần kiểm tra tương thích lăn (rolling deploy compatibility) giữa phiên bản `v1` và `v2` đang chạy song song.

---

## 2. Giao thức & Định dạng Giao tiếp: `REST` vs `gRPC` vs `WebSocket` / `SSE`

### Lớp 1 — Bài toán & Trực giác thực tế

Không có giao thức truyền tải nào tối ưu cho mọi bài toán. Chọn REST JSON cho luồng truyền 50,000 bản ghi/giây giữa hai dịch vụ nội bộ sẽ đốt CPU vào phân tích chuỗi văn bản; ngược lại, ép đối tác web bên ngoài cài đặt gRPC-Web cho một API tạo hóa đơn thưa thớt lại gây ma sát tích hợp không đáng có. Kỹ sư hệ thống phải hiểu tận gốc cơ chế đóng gói trên dây truyền (wire format) và mô hình luồng dữ liệu của từng chuẩn.

### Lớp 2 — Giải phẫu Cấp thấp: REST RFC 9457, Protobuf Wire Format & WebSocket/SSE

#### A. REST / HTTP+JSON Chuẩn mực
REST hiệu quả nhất cho giao tiếp hướng tài nguyên (resource-oriented) qua Internet công cộng nhờ khả năng đi xuyên mọi proxy, CDN và bộ đệm HTTP. Một thiết kế REST trưởng thành tuân thủ chặt ngữ nghĩa phương thức và mã trạng thái HTTP:
- **An toàn (Safe — không đổi trạng thái):** `GET`, `HEAD`.
- **Lũy đẳng (Idempotent — gọi nhiều lần kết quả trạng thái như gọi 1 lần):** `PUT` (thay thế toàn phần), `DELETE`, `GET`. Lưu ý: **`POST` không lũy đẳng tự nhiên** — bắt buộc gắn `Idempotency-Key` nếu dùng cho thanh toán/tạo đơn!
- **Mã trạng thái chuẩn xác:** Tránh bẫy trả `200 OK` kèm `{"success": false}` (làm vô hiệu hóa toàn bộ hệ thống metric/retry của HTTP proxy!). Dùng `409 Conflict` cho xung đột trạng thái/lũy đẳng đang xử lý, `422 Unprocessable Content` cho dữ liệu đúng JSON nhưng sai quy tắc nghiệp vụ, `429 Too Many Requests` (kèm `Retry-After`) cho giới hạn lưu lượng, và định dạng lỗi **RFC 9457** (`Content-Type: application/problem+json`).

#### B. Giải phẫu Định dạng Nhị phân `gRPC` & `Protobuf Wire Format`
gRPC chạy trên HTTP/2 (hỗ trợ ghép kênh nhiều luồng đồng thời qua 1 kết nối TCP — chi tiết xem **Computer Networking (`computer-networking`)**) và tuần tự hóa dữ liệu bằng **Protocol Buffers (Protobuf)**. Lý do khiến Protobuf vừa nhỏ hơn JSON 3–10 lần vừa miễn nhiễm với đổi tên biến nằm ở **Wire Format định địa chỉ bằng Số hiệu Trường (Field Number)** thay vì chuỗi tên trường:

```text
Message định nghĩa:                  Payload thật: order_id = 150, status = "OK"
  message OrderAck {                 Wire Bytes (chỉ 6 byte tổng cộng!):
    int64  order_id = 1;               [08] [96 01]   [12] [02] [4F 4B]
    string status   = 2;                │     │        │    │     └─ "OK" UTF-8
  }                                     │     │        │    └─ Độ dài len = 2 bytes
                                        │     │        └─ Tag 2: (2 << 3) | 2(LEN) = 0x12
                                        │     └─ Varint(150): 10010110 00000001
                                        └─ Tag 1: (1 << 3) | 0(Varint) = 0x08
```

Hãy đọc kỹ phép tính bit ngay trên sơ đồ trên:
1. **Tag Byte = `(field_number << 3) | wire_type`:** 3 bit thấp mã hóa kiểu truyền dây (`0 = Varint` cho int32/int64/bool/enum; `1 = I64` cho fixed64/double; `2 = LEN` cho string/bytes/sub-message kèm tiền tố độ dài; `5 = I32` cho fixed32/float). Các bit cao hơn mã hóa số hiệu trường (`1, 2, 3...`).
2. **Mã hóa Varint:** Số nguyên nhỏ chiếm ít byte! Số `150` (`0b10010110`) được cắt thành từng nhóm 7 bit từ thấp lên cao (little-endian): nhóm thấp `0010110` (22) gắn bit tiếp tục MSB=`1` -> `10010110` (`0x96`), nhóm cao `0000001` (1) gắn MSB=`0` -> `00000001` (`0x01`). Tổng cộng chỉ tốn **2 byte** thay vì 8 byte cố định hoặc chuỗi ASCII `"150"` kèm tên khóa `"order_id":`.
3. **Quy tắc Tiến hóa Lược đồ (Forward & Backward Compatibility):**
   - Bên đọc gặp một `field_number` chưa biết (do bên gửi ở phiên bản mới hơn vừa thêm) sẽ dựa vào 3 bit `wire_type` để biết chính xác cần bỏ qua bao nhiêu byte mà **không bị lệch luồng giải mã**!
   - Bạn có thể thoải mái đổi tên biến `status` thành `order_status` mà **không vỡ dây truyền**, miễn giữ nguyên số `= 2` và kiểu tương thích.
   - **Cấm kỵ tuyệt đối:** Không bao giờ đổi kiểu dữ liệu không tương thích trên cùng một số trường (như đổi `string = 2` sang `int64 = 2`) và **không bao giờ tái sử dụng số hiệu trường đã xóa** — phải đánh dấu bằng từ khóa `reserved 4, 7; reserved "legacy_tax";`.
   - Hỗ trợ **4 chế độ truyền tải gRPC**: Unary (1-1), Server Streaming (1-N), Client Streaming (N-1), và Bidirectional Streaming (N-N).

Dưới đây là một đoạn Python ngắn trực tiếp giải mã một gói byte Protobuf wire format thô không cần file `.proto`, chứng minh cơ chế tách Tag và Varint ở tầng bit:

```python
def decode_varint(buf: bytes, offset: int) -> tuple[int, int]:
    result, shift = 0, 0
    while True:
        b = buf[offset]
        offset += 1
        result |= (b & 0x7F) << shift
        if not (b & 0x80):
            return result, offset
        shift += 7


def inspect_protobuf_wire(raw: bytes) -> list[dict]:
    pos, fields = 0, []
    while pos < len(raw):
        tag, pos = decode_varint(raw, pos)
        field_num, wire_type = tag >> 3, tag & 0x07
        if wire_type == 0:  # Varint
            val, pos = decode_varint(raw, pos)
            fields.append({"field": field_num, "wire": "VARINT", "value": val})
        elif wire_type == 2:  # Length-delimited
            ln, pos = decode_varint(raw, pos)
            payload = raw[pos : pos + ln]
            pos += ln
            fields.append({"field": field_num, "wire": "LEN", "value": payload.decode("utf-8", "replace")})
        else:
            raise ValueError(f"Wire type {wire_type} chưa hỗ trợ trong ví dụ")
    return fields


wire_sample = bytes.fromhex("08960112024f4b")
print("Protobuf decoded:", inspect_protobuf_wire(wire_sample))
# Output: [{'field': 1, 'wire': 'VARINT', 'value': 150}, {'field': 2, 'wire': 'LEN', 'value': 'OK'}]
```

#### C. Giao tiếp Đẩy Thời gian thực: `WebSocket` vs `Server-Sent Events (SSE)`

| Tiêu chí Kỹ thuật | REST (HTTP/JSON) | gRPC (HTTP/2 + Protobuf) | Server-Sent Events (SSE) | WebSocket (RFC 6455) |
| :--- | :--- | :--- | :--- | :--- |
| **Hướng truyền** | Request / Response | Unary & 4 kiểu Streaming | **1 chiều Server -> Client** trên HTTP | **2 chiều Full-Duplex** (sau HTTP `101`) |
| **Tương thích Trình duyệt / Proxy** | Tối đa (cache CDN tốt) | Cần gRPC-Web / Connect proxy | Rất tốt (HTTP chuẩn, tự nối lại kèm `Last-Event-ID`) | Cần nâng cấp kết nối stateful, một số proxy chặn |
| **Hiệu suất & Hợp đồng** | Trung bình; OpenAPI / JSON Schema | Rất cao (nhị phân); Protobuf chặt | Nhẹ cho văn bản streaming (Token LLM!) | Rất nhẹ cho khung nhị phân nhỏ tần suất cao |
| **Bài toán Phù hợp** | Public CRUD, tích hợp đối tác | Microservices nội bộ, mobile app hiệu năng cao | Luồng token AI, thông báo trạng thái, ticker | Game thời gian thực, cộng tác đa người sửa, chat |

### Lớp 3 — Hệ sinh thái Giao ước API Năm 2026

:::modern2026 Protobuf Editions, ConnectRPC & Chuẩn SSE cho AI Streaming Năm 2026 | status=evolved
Hai xu hướng kỹ thuật lớn định hình thiết kế giao ước API trong giai đoạn 2024–2026:
1. **Protobuf Editions (2023/2024) & ConnectRPC:** Protobuf Editions hợp nhất hai nhánh `proto2` và `proto3`, giải quyết bài toán nhức nhối trước đây của `proto3` là thiếu phân biệt giữa *"giá trị 0 mặc định"* và *"không truyền trường"* bằng cấu hình `features.field_presence = EXPLICIT`. Song song, **ConnectRPC** cho phép một máy chủ duy nhất tự động phục vụ đồng thời chuẩn gRPC nhị phân (cho backend Go/Rust/Java), gRPC-Web, và **HTTP/JSON thông thường** (cho trình duyệt và lệnh `curl` gỡ lỗi) mà không cần Envoy proxy trung gian; kết hợp công cụ `buf breaking` trong CI để chặn mọi PR phá vỡ tương thích dây truyền.
2. **SSE lên ngôi nhờ LLM Streaming:** Trong các ứng dụng AI tạo sinh năm 2026, **SSE** (chạy mượt qua HTTP/2 và HTTP/3 multiplexing) áp đảo WebSocket ở luồng sinh token văn bản một chiều vì không tốn chi phí duy trì bắt tay stateful hai chiều và hỗ trợ tự động khôi phục luồng bằng tiêu đề chuẩn `Last-Event-ID`.
:::

---

## 3. Khóa Lũy đẳng (`Idempotency-Key`) & An toàn Thử lại Mạng

### Lớp 1 — Bài toán & Trực giác thực tế

Trong mạng phân tán, một lệnh gọi `POST /v1/payments` có **ba** kết cục chứ không phải hai: (1) Thành công và nhận phản hồi; (2) Lỗi trước khi đến máy chủ; và (3) **Vùng mù Ambiguous Timeout** — máy chủ đã trừ tiền và ghi nhận giao dịch xong, nhưng gói phản hồi HTTP `200 OK` bị mất trên mạng Wi-Fi hoặc Load Balancer ngắt kết nối ở giây thứ 30! Nếu ứng dụng di động tự động bấm thử lại sau 2 giây mà API không có cơ chế lũy đẳng, khách hàng bị **trừ tiền hai lần**.

### Lớp 2 — Máy trạng thái Giao dịch Nguyên tử của `Idempotency-Key`

Một thiết kế `Idempotency-Key` sai lầm rất hay gặp là: *kiểm tra `SELECT` trong Redis trước, nếu chưa thấy thì gọi cổng thanh toán, xong rồi mới `SET` vào Redis*. Cách làm kiểm tra-rồi-mới-làm (*Check-Then-Act*) đó dính lỗi **Race Condition**: nếu hai request giống hệt nhau do người dùng nhấn đúp chuột tới cùng lúc trong 2 mili-giây, cả hai đều đọc thấy "chưa tồn tại" và cả hai cùng chạy vào cổng thanh toán!

Thiết kế chuẩn xác bắt buộc dùng **Khóa Duy nhất (Unique Constraint) kết hợp Giao dịch Nguyên tử (Atomic Lock & State Machine)** ngay trong cơ sở dữ liệu của miền nghiệp vụ:

```text
  Client gửi: POST /v1/payments  | Header: Idempotency-Key: k-9f2a  | BodyHash: H(payload)
         │
         ▼
  [B1] INSERT INTO idempotency_keys(key, req_hash, status='IN_PROGRESS') ON CONFLICT DO NOTHING
         ├── Thành công (rowcount == 1): Ta thắng khóa!
         │     └── Thực thi trừ tiền + UPDATE status='COMPLETED', http_status=200, body=... (1 DB TX!)
         │         (Lưu ý: nếu gọi API Stripe ngoài DB, cập nhật trạng thái COMPLETED ngay khi nhận kết quả)
         │
         └── Trùng khóa (rowcount == 0): Đọc bản ghi hiện có
               ├── req_hash != H(payload) ──▶ Trả 422 Unprocessable Content (Chặn tái sử dụng sai payload!)
               ├── status == 'IN_PROGRESS' ─▶ Trả 409 Conflict + Retry-After: 1 (Đang xử lý song song!)
               └── status == 'COMPLETED'  ──▶ Phát lại (Replay) chính xác http_status + body đã lưu!
```

Bốn nguyên tắc vận hành sống còn cho bảng `idempotency_keys`:
1. **Phạm vi khóa gắn theo `tenant_id / user_id` (`PRIMARY KEY (user_id, idempotency_key)`):** Ngăn người dùng khác vô tình hoặc cố ý đoán khóa của nạn nhân để đọc lén phản hồi thanh toán đã lưu.
2. **Kiểm tra băm SHA-256 toàn bộ Payload (`req_hash`):** Nếu client gửi lại cùng một `Idempotency-Key` nhưng đổi `amount` từ `50,000` thành `500,000`, hệ thống tuyệt đối không được phát lại kết quả cũ mà phải trả lỗi `422`.
3. **Cơ chế Hết hạn Khóa Treo (`locked_at` TTL):** Nếu worker thắng khóa bị sập nguồn (`SIGKILL`) ngay lúc đang `IN_PROGRESS`, cột `locked_at` quá ngưỡng (ví dụ 60 giây) cho phép yêu cầu tiếp theo thu hồi hoặc kiểm tra lại trạng thái từ hệ thống thanh toán thay vì treo vĩnh viễn ở `409`.
4. **Dọn dẹp (TTL Pruning):** Bảng khóa lũy đẳng không lưu vĩnh viễn — thường đặt vòng đời **24 giờ đến 7 ngày** tùy cửa sổ thử lại tối đa của client, tách phân vùng bảng theo ngày để `DROP PARTITION` tức thì không làm phình bảng chính.

### Lớp 3 — Trade-offs Giữa Redis và Database Quan hệ cho Idempotency

Nhiều hệ thống đặt lớp khóa lũy đẳng trong Redis để tăng tốc độ. Tuy nhiên, nếu dùng Redis tách rời với PostgreSQL chứa số dư tài khoản, bạn lại đối mặt với lỗi **Ghi kép (Dual-Write)** (ví dụ: trừ tiền trong PostgreSQL xong nhưng Redis sập trước khi kịp lưu kết quả, hoặc Redis rớt dữ liệu khi failover). Với các thao tác tài chính hoặc ghi trạng thái quan trọng, đặt bảng `idempotency_keys` **trong cùng một cơ sở dữ liệu ACID với dữ liệu nghiệp vụ** là lựa chọn an toàn vượt trội. Redis chỉ nên dùng làm lớp chắn nhanh bổ trợ hoặc cho các tác vụ không yêu cầu toàn vẹn tài chính tuyệt đối.

---

## 4. Toàn vẹn Phân trang (`LIMIT/OFFSET` vs Keyset Cursor), Phiên bản hóa & Điều tiết Lưu lượng

### Lớp 1 — Bài toán & Trực giác thực tế

Hãy mở bảng tin mạng xã hội hoặc danh sách giao dịch ngân hàng: bạn xem hết 10 mục ở Trang 1, đợi vài giây rồi bấm sang Trang 2. Bỗng nhiên hai bài viết cuối của Trang 1 lại **hiện lặp lại** ở đầu Trang 2 — hoặc tệ hơn, khi xuất báo cáo bằng vòng lặp phân trang trong lúc có người dùng xóa bản ghi, một số giao dịch bị **nhảy cóc biến mất hoàn toàn** khỏi báo cáo! Đó không phải lỗi giao diện frontend; đó là lỗi kiến trúc kinh điển của câu lệnh SQL `LIMIT ... OFFSET ...`.

### Lớp 2 — Giải phẫu Cấp thấp: Trôi Dòng `OFFSET`, Chi phí Quét $O(N)$ & Keyset Cursor

#### A. Vì sao `LIMIT/OFFSET` hỏng cả về Độ chính xác lẫn Hiệu năng?

Giả sử bảng `orders` có 10 bản ghi `id = [110, 109, 108, 107, 106, 105, 104, 103, 102, 101]` sắp xếp giảm dần theo `(created_at DESC, id DESC)`.
- **Truy vấn Trang 1 (`LIMIT 4 OFFSET 0`):** trả về `[110, 109, 108, 107]`.
- **Sự kiện đồng thời:** Trong 3 giây người dùng đọc Trang 1, hệ thống chèn thêm 2 đơn hàng mới `id = 112, 111` vào đầu bảng. Danh sách thực tế lúc này là: `[112, 111, 110, 109, 108, 107, 106, 105, 104, 103, ...]`.
- **Truy vấn Trang 2 (`LIMIT 4 OFFSET 4`):** Bộ máy SQL đếm bỏ qua đúng 4 vị trí đầu (`112, 111, 110, 109`) và lấy 4 dòng kế tiếp: **`[108, 107, 106, 105]`**. Kết quả: **hai đơn hàng `108` và `107` bị lặp lại**! Ngược lại, nếu trong 3 giây đó có 2 đơn hàng cũ ở Trang 1 bị xóa (`DELETE`), thì 2 đơn đầu Trang 2 bị đẩy lên vùng `OFFSET 0..3` và **biến mất vĩnh viễn** khi client yêu cầu `OFFSET 4`.
- **Cái bẫy Quét Tuyến tính $O(\text{offset} + \text{limit})$:** Ngay cả khi không ai chèn hay xóa dữ liệu, để trả về 20 dòng ở trang thứ 5,000 (`LIMIT 20 OFFSET 100000`), PostgreSQL/MySQL bắt buộc phải duyệt qua tất cả **100,020 mục trong cây B+ Tree**, đọc hàng loạt trang dữ liệu để kiểm tra visibility MVCC rồi vứt bỏ 100,000 dòng đầu! *(Xem giải phẫu cơ chế quét trang B+ Tree và MVCC tại **Database Internals (`database-internals`, Ch.02 & Ch.06)**).*

#### B. Keyset / Seek Cursor Pagination với Con trỏ Mờ (Opaque Cursor)

**Phân trang Keyset (Cursor/Seek Pagination)** thay thế phép đếm vị trí tương đối (`OFFSET`) bằng **vị trí neo tuyệt đối** trên một thứ tự sắp xếp xác định (total ordering). Để tránh va chạm khi hai bản ghi có cùng dấu thời gian `created_at` (ví dụ cùng mili-giây), điều kiện sắp xếp bắt buộc phải ghép thêm khóa duy nhất `id` làm phần tử phân thắng bại (**tie-breaker**):

```sql
-- BẮT BUỘC có Composite Index khớp đúng thứ tự sắp xếp:
CREATE INDEX idx_orders_created_id_desc ON orders (created_at DESC, id DESC);

-- Trang 1:
SELECT id, created_at, total_cents
FROM orders
ORDER BY created_at DESC, id DESC
LIMIT 4;

-- Giả sử dòng cuối Trang 1 là (created_at = 1710000107, id = 107).
-- Trang 2 dùng phép so sánh bộ (Tuple Comparison — B+ Tree Seek trực tiếp!):
SELECT id, created_at, total_cents
FROM orders
WHERE (created_at, id) < (1710000107, 107)
ORDER BY created_at DESC, id DESC
LIMIT 4;
```

:::concept Tại sao Keyset Seek đạt O(log N + limit) & Bất biến trước Chèn/Xóa Đồng thời?
1. **Tìm kiếm trực tiếp trên B+ Tree:** Điều kiện `(created_at, id) < (1710000107, 107)` tương đương logic `(created_at < 1710000107) OR (created_at = 1710000107 AND id < 107)`. Trên cây chỉ mục `idx_orders_created_id_desc`, bộ thực thi nhảy thẳng $O(\log N)$ tới đúng nút lá chứa `(1710000107, 107)` và đọc đúng **4 bản ghi** kế tiếp — bất kể trước đó có 10 dòng hay 100 triệu dòng!
2. **Miễn nhiễm Trôi Dòng:** Khi có bản ghi mới `112, 111` chèn vào đầu danh sách, cặp `(created_at, id)` của chúng lớn hơn `(1710000107, 107)` nên hoàn toàn không làm xê dịch tập kết quả Trang 2 `[106, 105, 104, 103]`.
3. **Bọc Con trỏ Mờ (Chống Hyrum's Law):** Không bao giờ trả ra REST JSON kiểu `?after_ts=1710000107&after_id=107`. Thay vào đó, mã hóa đối tượng con trỏ thành chuỗi Base64url ký HMAC (ví dụ `cursor=eyJ0cyI6MTcxMDAwMDEwNywiaWQiOjEwN30.a9f3c2`) để tự do thay đổi cấu trúc sắp xếp nội bộ về sau mà không phá vỡ bất kỳ client nào.
:::

Dưới đây là mã nguồn Python đầy đủ minh họa bộ mã hóa/xác thực Opaque Cursor dùng HMAC-SHA256 chống giả mạo và chống lộ cấu trúc cột DB:

```python
import base64
import hashlib
import hmac
import json


CURSOR_SECRET = b"rotate-via-kms-in-prod-32bytes!"


def encode_cursor(ts: int, row_id: int) -> str:
    payload = json.dumps({"t": ts, "i": row_id}, separators=(",", ":")).encode()
    b64 = base64.urlsafe_b64encode(payload).rstrip(b"=").decode()
    sig = hmac.new(CURSOR_SECRET, b64.encode(), hashlib.sha256).hexdigest()[:16]
    return f"{b64}.{sig}"


def decode_cursor(token: str) -> tuple[int, int]:
    try:
        b64, sig = token.split(".", 1)
        expected = hmac.new(CURSOR_SECRET, b64.encode(), hashlib.sha256).hexdigest()[:16]
        if not hmac.compare_digest(sig, expected):
            raise ValueError("Chữ ký con trỏ không hợp lệ")
        padded = b64 + "=" * (-len(b64) % 4)
        obj = json.loads(base64.urlsafe_b64decode(padded))
        return int(obj["t"]), int(obj["i"])
    except Exception as exc:
        raise ValueError("Cursor hỏng hoặc bị giả mạo") from exc


tok = encode_cursor(1710000107, 107)
print("Opaque cursor:", tok, "=> decoded:", decode_cursor(tok))
```

#### C. Tiến hóa Phiên bản API (Versioning) & Tiêu đề Rate Limiting / Backpressure

1. **API Versioning — Ưu tiên Tiến hóa Cộng thêm (Additive Evolution):** Thay vì vội vã tạo `/v2/orders` nhân đôi chi phí bảo trì cho mọi thay đổi nhỏ, hãy thiết kế JSON/Protobuf hỗ trợ mở rộng cộng thêm: chỉ thêm trường tùy chọn mới, giữ nguyên trường cũ với thông báo ngừng hỗ trợ qua tiêu đề HTTP chuẩn **`Deprecation`** và **`Sunset`**, và dùng `v1 -> v2` ở đường dẫn URL (`/v2/...`) hoặc gRPC package (`package orders.v2;`) **chỉ khi** có thay đổi ngữ nghĩa hoặc mô hình tài nguyên căn bản không thể dung hòa.
2. **Rate Limiting & Backpressure Headers:** Một API bền vững không âm thầm ngắt kết nối hay trả lỗi `500` khi quá tải, mà phát tín hiệu điều tiết rõ ràng để client lùi lại có kiểm soát (*Exponential Backoff + Jitter*):
   - Khi còn hạn mức hoặc vừa chạm trần: trả mã **`429 Too Many Requests`** kèm tiêu đề chuẩn **`RateLimit-Limit`**, **`RateLimit-Remaining`**, **`RateLimit-Reset`** (chuẩn IETF) và **`Retry-After: 5`** (tính bằng giây).
   - Khi máy chủ quá tải nội bộ hàng đợi (cạn DB connection pool): trả **`503 Service Unavailable`** kèm **`Retry-After`** để Load Balancer định tuyến sang nút khỏe và ngăn sụp đổ dây chuyền (chi tiết về Load Shedding xem thêm tại **Google SRE (`google-sre`, Ch.06)**).

### Lớp 3 — Trade-offs của Keyset Pagination

Keyset Cursor giải quyết hoàn hảo bài toán trôi dòng và hiệu năng quét sâu, nhưng không phải phép màu không nhược điểm: nó **không hỗ trợ nhảy thẳng tới "Trang số 47"** một cách tự nhiên nếu không có cơ chế ước lượng trước, và yêu cầu mọi cột cho phép sắp xếp động (ví dụ: sắp xếp theo giá hoặc theo mức độ phổ biến thay đổi liên tục) phải nằm trong chỉ mục cùng khóa phụ `id`. Trong giao diện quản trị nội bộ bảng nhỏ (< 5,000 dòng) cần nhảy số trang ngẫu nhiên, `OFFSET` vẫn chấp nhận được nếu khóa cứng giới hạn trần `offset <= 5000`; còn với mọi API danh sách công khai, nguồn cấp sự kiện (feed), lịch sử giao dịch hoặc kết xuất dữ liệu lớn, **Keyset Cursor Pagination** là yêu cầu bắt buộc.

---

## Tóm tắt Chương 3 & Bước chuyển sang Chương 4

Một giao ước API xuất sắc kết hợp ba lớp bảo vệ: thiết kế phòng thủ chống lại **Định luật Hyrum**, chọn đúng truyền tải **REST / gRPC (Protobuf Wire Format) / SSE / WebSocket** theo tính chất luồng dữ liệu, và bảo đảm toàn vẹn dữ liệu qua **Idempotency-Key nguyên tử** cùng **Keyset Cursor Pagination**. Nhưng ngay cả bản thiết kế giao ước hoàn hảo nhất trên giấy cũng sẽ bị bẻ gãy trong những lần phát hành vội vã nếu không có hệ thống kiểm chứng tự động giữ kỷ luật cho nó. Chương 4 sẽ phá bỏ khuôn mẫu "Kim tự tháp Kiểm thử" cũ kỹ để khám phá bộ công cụ kiểm thử thực chiến hiện đại: **Test Trophy**, **Verified Fakes vs Over-Mocking**, **Contract Testing**, **Property-Based Shrinking**, **Greybox Fuzzing** và **Mutation Testing**.
