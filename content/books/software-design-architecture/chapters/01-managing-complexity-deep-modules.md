# Chương 1: Quản trị Độ phức tạp — Deep Modules & Giấu Thông tin

Nếu chỉ có một câu hỏi duy nhất phân định kỹ sư thiết kế phần mềm xuất sắc với lập trình viên chỉ biết viết cho chạy, đó là: **"Đoạn mã bạn vừa thêm làm giảm hay làm tăng độ phức tạp tổng thể của hệ thống trong 12 tháng tới?"**. Hầu hết mọi công cụ, mẫu thiết kế (design patterns) hay kiến trúc hiện đại — từ đóng gói đối tượng, lập trình hàm cho tới Hexagonal hay Microservices — đều chỉ là những phương tiện phục vụ một mục tiêu tối thượng: **kiểm soát độ phức tạp sao cho trí óc con người (và ngày nay là cửa sổ ngữ cảnh của AI) vẫn suy luận chính xác được khi hệ thống phình lên hàng trăm nghìn dòng mã**.

Chương này giải phẫu lý thuyết thiết kế cốt lõi từ John Ousterhout (*A Philosophy of Software Design*) kết hợp thực tiễn kỹ nghệ phần mềm quy mô lớn: cách nhận diện ba triệu chứng độ phức tạp, sự khác biệt sinh tử giữa lập trình chiến thuật và chiến lược, nghệ thuật xây dựng **Deep Modules**, bẫy **Temporal Decomposition**, và cách **Định nghĩa lỗi ra ngoài sự tồn tại**.

---

## 1. Bản chất Độ phức tạp & Ba Triệu chứng Nguy hiểm

### Lớp 1 — Bài toán & Trực giác thực tế

Khi mới học lập trình, người ta thường đánh đồng "phức tạp" với "nhiều dòng lệnh" hoặc "thuật toán khó". Nhưng trong thực tế sản xuất, một hàm nhân ma trận 120 dòng tự đóng gói gọn gàng có thể dễ bảo trì hơn gấp mười lần một lớp `OrderProcessor` chỉ dài 40 dòng nhưng gọi chéo qua 6 dịch vụ, đọc 3 biến cấu hình toàn cục và ngầm sửa một cờ trạng thái trong bộ nhớ đệm.

Ousterhout định nghĩa **Độ phức tạp (Complexity)** một cách cực kỳ thực dụng: đó là **bất cứ điều gì liên quan đến cấu trúc hệ thống khiến việc hiểu và chỉnh sửa hệ thống trở nên khó khăn**. Quan trọng hơn, độ phức tạp tích lũy không tỷ lệ thuận thuần túy với từng thành phần riêng lẻ, mà được tính bằng tổng có trọng số tần suất chạm vào:

$$C = \sum_{p \in \text{Modules}} c_p \cdot t_p$$

Trong đó $c_p$ là độ phức tạp nội tại của thành phần $p$, còn $t_p$ là **tỷ lệ thời gian kỹ sư phải làm việc với $p$**. Công thức này lý giải một nghịch lý quan trọng: nếu bạn cô lập được một thuật toán nén dữ liệu rất hóc búa vào trong một mô-đun đóng kín hoàn toàn mà cả năm không ai phải sửa ($t_p \approx 0$), đóng góp của nó vào $C$ gần như bằng 0. Ngược lại, một quy ước đặt tên khóa Redis mơ hồ xuất hiện ở 30 endpoint ($t_p$ rất lớn) sẽ đầu độc toàn bộ tốc độ phát triển của cả công ty.

### Lớp 2 — Giải phẫu Ba Triệu chứng Độ phức tạp

Độ phức tạp không tự bộc lộ dưới dạng lỗi biên dịch; nó âm thầm hiện ra qua **ba triệu chứng** cụ thể mỗi khi bạn thực hiện một thay đổi nhỏ:

| Triệu chứng | Định nghĩa Kỹ thuật | Dấu hiệu Nhận biết Trong Kho mã | Hệ quả Chi phí |
| :--- | :--- | :--- | :--- |
| **1. Khuếch đại Thay đổi (Change Amplification)** | Một thay đổi tưởng chừng đơn giản buộc bạn phải sửa mã ở hàng loạt nơi khác nhau. | Đổi kiểu tiền tệ từ `float` sang `int` (cents) phải sửa 18 tệp: DTO, mapper, validator, controller, email template, unit test mocks. | Mất hàng ngày cho việc vặt; dễ sót 1 trong 18 nơi gây sai lệch âm thầm. |
| **2. Tải Nhận thức (Cognitive Load)** | Lượng dữ kiện, điều kiện tiên quyết và trạng thái ngầm tối thiểu bạn phải giữ trong đầu để làm một việc an toàn. | Để thêm 1 endpoint, bạn phải nhớ gọi `init_ctx()`, đặt `tenant_id` vào thread-local, đăng ký ở 2 file router, và tự đóng transaction. | Người mới mất nhiều tháng mới dám sửa code; tỷ lệ tạo bug cao vọt khi mệt mỏi hoặc vội vã. |
| **3. Ẩn số Chưa biết (Unknown Unknowns)** | Tệ nhất trong ba triệu chứng: bạn **không hề biết** những chỗ nào cần sửa hoặc thông tin nào cần phải biết trước khi làm. | Sửa một cột bảng `users` nhưng không biết một worker báo cáo viết bằng ngôn ngữ khác đang đọc thẳng bảng đó qua chuỗi SQL thô. | Chỉ phát hiện khi sự cố nổ ra trên production; sinh tâm lý sợ hãi khi chạm vào mã cũ. |

Hãy quan sát ví dụ Python dưới đây cho thấy **Cả ba triệu chứng** cùng xuất hiện trong một đoạn code tưởng như rất "sạch" về mặt cú pháp:

```python
# VÍ DỤ XẤU: Đầy đủ Change Amplification + Cognitive Load + Unknown Unknowns
# Tệp 1: cache_keys.py (không có abstraction đóng gói format)
def build_user_key(uid: int) -> str:
    return f"v2:user:{uid}"

# Tệp 2: billing_worker.py (đọc trực tiếp quy ước chuỗi thay vì gọi API mô-đun User!)
def invalidate_user_billing_cache(redis_client, uid: int) -> None:
    # Unknown Unknown: nếu ai đó đổi prefix 'v2:user:' trong cache_keys.py,
    # billing_worker âm thầm xóa nhầm khóa không tồn tại mà KHÔNG báo lỗi!
    redis_client.delete(f"v2:user:{uid}")
    redis_client.delete(f"v2:user:{uid}:limits")

# Tệp 3: promo_service.py (Cognitive Load: người gọi phải tự nhớ thứ tự 2 hàm!)
def apply_vip_discount(redis_client, user_repo, uid: int) -> None:
    user = user_repo.get(uid)
    user.tier = "VIP"
    user_repo.save(user)
    # Quên gọi 2 dòng dưới => dữ liệu cũ tồn tại 24h ngoài production!
    redis_client.delete(f"v2:user:{uid}")
    redis_client.delete(f"v2:user:{uid}:limits")
```

Đoạn mã trên minh họa rõ nguồn gốc của **Unknown Unknowns**: quy ước khóa Redis `v2:user:{uid}` và `v2:user:{uid}:limits` bị rải ở ba nơi khác nhau. Khi một kỹ sư mới sửa `build_user_key` sang `v3:user:{uid}`, trình biên dịch và bài test đơn vị đều không báo lỗi, nhưng bộ nhớ đệm của dịch vụ thanh toán ngừng bị xóa vĩnh viễn!

### Lớp 3 — Lập trình Chiến thuật vs Chiến lược & Trade-offs

Độ phức tạp không sinh ra sau một lần viết ẩu duy nhất mà do **Lập trình Chiến thuật (Tactical Programming)** tích tụ qua hàng trăm PR nhỏ. Trong chế độ *Tactical*, mục tiêu duy nhất của lập trình viên là *"làm cho tính năng này chạy càng nhanh càng tốt để kịp sprint"*. Mỗi lần gấp gáp, người ta thêm một cờ `if is_special_case:`, copy một đoạn truy vấn, hay đặt thêm biến toàn cục — những thứ trông vô hại trong một PR nhưng đẩy tổng độ phức tạp lên từng nấc. Khi xuất hiện một **"Cơn lốc Chiến thuật" (Tactical Tornado)** — người luôn ra tính năng nhanh gấp đôi đồng nghiệp bằng cách để lại hàng đống mã vá víu — cả đội ngũ thực chất đang gánh khoản nợ kỹ thuật cho người đó dọn suốt nhiều quý sau.

Ngược lại, **Lập trình Chiến lược (Strategic Programming)** chấp nhận nguyên tắc **"Chỉ chạy được thôi là chưa đủ"** (*Working code isn't enough*). Khi thêm một tính năng, bạn đầu tư thêm khoảng **10%–20% thời gian** ngay lúc đó để rà soát ranh giới mô-đun, dọn trùng lặp tri thức, viết bình luận giải thích *tại sao* bất biến tồn tại, và thiết kế giao diện sạch cho người đến sau. Tuy nhiên, cần tránh thái cực ngược lại: thiết kế quá mức (*Over-engineering*) cho những kịch bản tưởng tượng 5 năm nữa chưa chắc xảy ra. Đầu tư chiến lược tốt là **những cải tiến nhỏ, liên tục, giữ cho độ phức tạp tăng chậm hơn tuyến tính theo kích thước mã nguồn**.

```text
Tốc độ phát triển (Velocity)
  ▲
  │  \   Chiến thuật (Tactical): Nhanh tháng đầu, sụp đổ ở tháng 6–12
  │   \  ....................................................
  │    \     Chiến lược (Strategic): Chậm hơn 15% lúc đầu, giữ tốc độ ổn định nhiều năm
  │     \───/───────────────────────────────────────────────▶
  │      \ /
  │       X  <-- Điểm giao cắt (~3–6 tháng)
  │      / \
  └─────┴───┴───────────────────────────────────────────────▶ Thời gian
```

---

## 2. Deep Modules vs Shallow Modules: Thước đo Vàng của Thiết kế

### Lớp 1 — Bài toán & Trực giác thực tế

Hầu hết lập trình viên đều từng nghe lời khuyên: *"Hàm nên ngắn (10–20 dòng), lớp nên nhỏ, tách càng nhỏ càng tốt"*. Thực tế cho thấy việc cắt vụn máy móc theo số dòng là một trong những nguyên nhân lớn nhất tạo ra kho mã khó đọc — hiện tượng Ousterhout gọi là **Viêm lớp (Classitis)**. Khi chia một logic mạch lạc 80 dòng thành 8 lớp mỗi lớp 10 dòng, bạn vừa xóa bỏ 0 dòng phức tạp nghiệp vụ nào, lại vừa **tạo thêm 8 giao diện mới**, 8 kiểu truyền tham số và 8 bước nhảy ngữ cảnh trong đầu người đọc.

Hãy hình dung mỗi mô-đun (hàm, lớp, gói, dịch vụ) như một **hình chữ nhật**:
- **Cạnh trên (Interface):** Độ phức tạp của giao diện mà người dùng mô-đun phải học (số hàm, số tham số, điều kiện tiên quyết, ngoại lệ có thể ném, hiệu ứng phụ ngầm). Đây là **Chi phí (Cost)**.
- **Diện tích bên trong (Functionality / Implementation):** Lượng công việc hữu ích và phức tạp được giải quyết gọn bên trong. Đây là **Lợi ích (Benefit)**.

```text
   DEEP MODULE (Tỷ lệ Lợi ích / Chi phí CAO)       SHALLOW MODULE (Tỷ lệ THẤP)
  ┌──────────┐  <-- Giao diện rất hẹp              ┌──────────────────────────────┐
  │          │                                     │      Giao diện rất rộng      │
  │  Rất     │                                     └──────────────────────────────┘
  │  nhiều   │                                       └── Cài đặt mỏng dính / chỉ
  │  chức    │                                           chuyển tiếp (pass-through)
  │  năng    │
  │  phức    │
  │  tạp     │
  └──────────┘
```

### Lớp 2 — Giải phẫu Cấp thấp: Unix I/O vs Java I/O & Tái cấu trúc Shallow Classitis

Ví dụ kinh điển bậc nhất về **Deep Module** trong lịch sử khoa học máy tính là giao diện hệ thống tệp POSIX/Unix chỉ gồm **5 lời gọi cốt lõi**:

```c
int open(const char *path, int flags, mode_t mode);
ssize_t read(int fd, void *buf, size_t count);
ssize_t write(int fd, const void *buf, size_t count);
off_t lseek(int fd, off_t offset, int whence);
int close(int fd);
```

Với vẻn vẹn 5 chữ ký hàm và một số nguyên `int fd` làm định danh, giao diện này che giấu hàng trăm nghìn dòng mã nhân hệ điều hành bên dưới: phân giải đường dẫn VFS (`inode`/`dentry`), quản lý `OS Page Cache`, cơ chế đọc trước (read-ahead), gom ghi trễ (writeback), lập lịch đĩa NVMe/SATA, khóa đồng thời và hàng chục định dạng `ext4`, `xfs`, `btrfs`, `OverlayFS`. Ngược lại, trong thiết kế thư viện I/O Java cổ điển (`java.io`), để đọc một tệp văn bản có bộ đệm, người dùng thường phải tự lắp ghép ba lớp nông kế tiếp nhau:

```java
// SHALLOW BOILERPLATE (Java I/O cổ điển: đẩy gánh nặng lắp ghép lên người gọi)
FileInputStream fileStream = new FileInputStream("orders.log");
BufferedInputStream bufferedStream = new BufferedInputStream(fileStream);
ObjectInputStream objectStream = new ObjectInputStream(bufferedStream);
```

Tại sao phải bắt hàng triệu lập trình viên tự nhớ quấn `BufferedInputStream` quanh `FileInputStream` trong 99% trường hợp đọc tệp, thay vì cung cấp bộ đệm mặc định ngay bên trong hoặc một phương thức đơn giản (điều mà `java.nio.file.Files.readString(Path)` sau này đã sửa)? Đó chính là hệ quả của **Shallow Modules**: bản thân mỗi lớp không làm được đủ việc hữu ích để bù đắp chi phí khái niệm mà nó áp đặt lên người dùng.

Tình trạng tương tự xảy ra tràn lan trong các dự án web hiện đại dưới dạng **Lớp chuyển tiếp (Pass-through Methods)** và **Bộ trang trí thừa (Pass-through Variables)**. Hãy xem đoạn mã minh họa tái cấu trúc 3 lớp nông thành 1 Deep Module trong hệ thống gửi thông báo:

```python
# --- TRƯỚC: 3 Shallow Classes + Pass-through Methods ---
class EmailTemplateRenderer:
    def render(self, tpl: str, ctx: dict) -> str:
        return tpl.format(**ctx)

class SmtpPayloadBuilder:
    def build(self, to_addr: str, subject: str, body: str) -> dict:
        return {"to": to_addr, "subject": subject, "body": body}

class SmtpSender:
    def __init__(self, renderer: EmailTemplateRenderer, builder: SmtpPayloadBuilder, client):
        self._r, self._b, self._client = renderer, builder, client

    def send_welcome(self, to_addr: str, name: str, timeout_s: float = 5.0) -> None:
        body = self._r.render("Chào {name}!", {"name": name})
        payload = self._b.build(to_addr, "Chào mừng", body)
        self._client.post("/send", json=payload, timeout=timeout_s)

# --- SAU: 1 Deep Module giấu kết nối pool, retry, template và rate limit ---
from dataclasses import dataclass
import time


@dataclass(frozen=True)
class MailReceipt:
    message_id: str
    attempts: int


class Mailer:
    """Deep Module: người gọi chỉ cần 1 phương thức send_templated();
    mọi chi tiết template caching, retry có jitter, circuit breaker và HTTP format đều ẩn bên trong."""

    def __init__(self, transport, max_retries: int = 3):
        self._transport = transport
        self._max_retries = max_retries
        self._templates = {
            "welcome": ("Chào mừng tới OrderFlow", "Chào {name}, tài khoản của bạn đã sẵn sàng."),
        }

    def send_templated(self, to_addr: str, template_id: str, ctx: dict) -> MailReceipt:
        if template_id not in self._templates:
            raise KeyError(f"Unknown template: {template_id}")
        subj, tpl = self._templates[template_id]
        payload = {"to": to_addr, "subject": subj, "body": tpl.format(**ctx)}

        last_err = None
        for attempt in range(1, self._max_retries + 1):
            try:
                msg_id = self._transport.dispatch(payload)
                return MailReceipt(message_id=msg_id, attempts=attempt)
            except TimeoutError as exc:
                last_err = exc
                if attempt < self._max_retries:
                    time.sleep(0.05 * (2 ** (attempt - 1)))
        raise RuntimeError(f"Failed after {self._max_retries} attempts") from last_err
```

:::concept Deep Module & Nguyên tắc Kéo Độ phức tạp Xuống dưới (Pull Complexity Downwards)
Một **Deep Module** tối ưu tỷ số $\frac{\text{Chức năng ẩn bên trong}}{\text{Diện tích giao diện công khai}}$. Để đạt được điều đó, tác giả mô-đun phải chấp nhận **tự gánh lấy phần khó nhọc** (*Pull Complexity Downwards*):
1. Tự chọn giá trị mặc định thông minh (`max_retries=3`, kích thước buffer 64 KB, chính sách backoff) thay vì đẩy 12 tham số cấu hình ra hàm khởi tạo bắt mọi nơi gọi phải tự đoán.
2. Tự xử lý các ca biên phổ thông (lỗi mạng tạm thời, làm sạch khoảng trắng, đệm I/O) thay vì trả gánh nặng về cho từng caller.
3. Gộp hai lớp lại nếu lớp ngoài chỉ chuyển tiếp tham số vào lớp trong với chữ ký gần giống hệt nhau (*Pass-through Methods*).
:::

### Lớp 3 — Khi nào Tách Mô-đun vẫn Hợp lý & Trade-offs

Tư duy Deep Module **không** cổ vũ viết một "God Class" 5,000 dòng làm mọi thứ từ HTTP parsing tới tính thuế và gửi email. Bạn nên tách mô-đun khi việc tách đó **làm giảm độ phức tạp nhận thức**, tức là thỏa mãn ít nhất một trong ba điều kiện:
1. **Ranh giới tri thức độc lập:** Phần bị tách ra sở hữu một quyết định thiết kế riêng biệt có thể thay đổi độc lập (ví dụ: thuật toán ký JWT hoặc bộ giải mã Protobuf).
2. **Tái sử dụng thực sự cho nhiều ngữ cảnh khác nhau** mà giao diện chung gọn hơn hẳn việc viết lại tại chỗ.
3. **Cô lập tác vụ rủi ro hoặc phụ thuộc ngoài (I/O boundary)** như tách lõi tính giá thuần túy khỏi trình điều khiển PostgreSQL (sẽ phân tích kỹ ở Chương 2).

Dấu hiệu cảnh báo bạn đã tách quá đà (Classitis) là khi phải đọc qua 4–5 tệp nhảy theo dấu `Call -> Delegate -> Handler -> Impl` chỉ để biết một yêu cầu làm gì, và mỗi tệp chỉ dài 15–25 dòng với 80% là khai báo kiểu và truyền tham số qua lại.

---

## 3. Giấu Thông tin, Rò rỉ Thông tin & Bẫy Phân rã Theo Thời gian

### Lớp 1 — Bài toán & Trực giác thực tế

"Giấu thông tin" (*Information Hiding* — khái niệm kinh điển của David Parnas từ năm 1972) thường bị hiểu nhầm thành "đặt từ khóa `private` trước thuộc tính trong OOP". Thực ra, một lớp có mọi trường `private` nhưng vẫn cung cấp `getRawBuffer()`, `setOffset()` hoặc trả về nguyên cấu trúc JSON của cơ sở dữ liệu thì **chẳng giấu được thông tin gì cả**. Giấu thông tin đích thực nghĩa là **mỗi mô-đun đóng gói hoàn toàn một quyết định thiết kế (thiết kế lưu trữ, giao thức, chiến lược cache, cấu trúc hàng đợi) sao cho phần còn lại của hệ thống không phụ thuộc vào quyết định đó**.

Ngược lại, **Rò rỉ Thông tin (Information Leakage)** xảy ra khi một quyết định thiết kế xuất hiện đồng thời trong ít nhất hai mô-đun khác nhau — dù hai mô-đun đó không hề gọi trực tiếp lẫn nhau!

### Lớp 2 — Bẫy Phân rã Theo Thời gian (Temporal Decomposition)

Con đường nhanh nhất dẫn tới Rò rỉ Thông tin là **Phân rã Theo Thời gian (Temporal Decomposition)**: tổ chức cấu trúc mã theo trình tự các bước chạy trước – chạy sau (*Bước 1: Đọc tệp -> Bước 2: Phân tích cú pháp -> Bước 3: Ghi tệp*), thay vì tổ chức theo **tri thức mà mô-đun nắm giữ**.

```text
TRƯỚC (Temporal Decomposition — Rò rỉ định dạng tệp ra 3 nơi!):
  [1. InvoiceFileReader] ──(biết cấu trúc header/delimiter)──┐
  [2. InvoiceValidator]  ──(biết cấu trúc cột & phiên bản)──┼─▶ Đổi sang Parquet/JSONL => SỬA CẢ 3!
  [3. InvoiceFileWriter] ──(biết cấu trúc header/delimiter)──┘

SAU (Information Hiding — Gói chung theo tri thức định dạng):
  [InvoiceStorageCodec]  <-- Độc quyền biết định dạng trên đĩa (CSV/Parquet/Protobuf)
        │  Interface tối giản: read_batch(path) / write_batch(path, records)
        ▼
  [InvoiceDomainRules]   <-- Chỉ làm việc với danh sách Record trong RAM, mù tịt về định dạng đĩa!
```

Quan sát sơ đồ trên: trong hệ thống thực tế, thao tác đọc và ghi cùng một định dạng tệp gần như luôn phải thay đổi cùng lúc. Việc tách `Reader` và `Writer` thành hai lớp riêng chỉ vì lúc chạy chúng được gọi ở đầu và cuối quy trình là cái bẫy kinh điển của Temporal Decomposition. Khi hợp nhất chúng thành một `InvoiceStorageCodec`, mọi chi tiết về byte magic header, phiên bản mã hóa hay thuật toán nén `zstd` bị nhốt chặt trong một tệp duy nhất.

Một dạng rò rỉ khác tinh vi hơn là **Rò rỉ Tham số Cấu hình (Configuration Sprawl)**: thay vì tự tính toán hoặc tự điều chỉnh ngưỡng thích ứng (*auto-tuning*), một mô-đun thư viện đẩy ra ngoài hàng chục biến `cache_eviction_water_mark`, `retry_backoff_multiplier`, `connection_idle_ttl_ms`. Trong 95% trường hợp, người gọi không đủ thông tin nội bộ để chọn con số tối ưu hơn chính tác giả mô-đun! Nếu tham số cấu hình không giải quyết một nhu cầu nghiệp vụ rõ ràng của người dùng, hãy giữ nó làm hằng số hoặc cơ chế tự thích ứng bên trong.

### Lớp 3 — Áp dụng thực tế với DTO, ORM và Cloud SDK (2026)

Trong phát triển backend hiện đại, ví dụ rõ nhất của Information Leakage là việc trả thẳng **Entity của ORM** (SQLAlchemy, Prisma, Hibernate) làm **HTTP Response JSON** hoặc nhận thẳng JSON từ HTTP Request đưa xuống lệnh `UPDATE` DB. Chỉ cần một cột nội bộ như `password_hash` hoặc `internal_risk_score` được thêm vào bảng DB, hoặc tên cột bị đổi từ `zip_code` sang `postal_code`, toàn bộ giao ước API bên ngoài lập tức bị rò rỉ hoặc gãy vỡ. Phải luôn có lớp chuyển đổi rõ ràng tại biên giao tiếp (Boundary Mapping) để cấu trúc lưu trữ vật lý có thể tự do tiến hóa tách rời khỏi giao ước bên ngoài.

---

## 4. Định nghĩa Lỗi ra ngoài Sự tồn tại & Mô-đun Đa năng Vừa đủ

### Lớp 1 — Bài toán & Trực giác thực tế

Mã xử lý ngoại lệ (*exception handling*) là một trong những nguồn sinh độ phức tạp cao nhất nhưng lại ít được chú ý nhất. Ở nhiều hệ thống, hơn 40% dòng mã trong tầng nghiệp vụ bị phủ kín bởi các khối `try ... except`, kiểm tra `if x is None: raise ...`, hoặc mã trả về lỗi nối tầng. Trớ trêu thay, các nhánh bắt lỗi này thường ít được kiểm thử kỹ nhất và lại hay gây ra sự cố sập hệ thống dây chuyền khi kích hoạt lần đầu tiên trên production.

Ousterhout chỉ ra một chân lý phản trực giác: **Cách tốt nhất để xử lý ngoại lệ là giảm tối đa số lượng nơi ngoại lệ có thể được phát sinh ngay từ lúc thiết kế API.**

### Lớp 2 — Bốn Kỹ thuật Giảm Phức tạp Ngoại lệ & Thiết kế Đa năng Vừa đủ

Thay vì đẻ thêm lớp `CustomXxxException` và bắt mọi người gọi phải viết `try/catch`, hãy áp dụng thứ tự ưu tiên **4 kỹ thuật** sau:

1. **Định nghĩa Lỗi ra ngoài Sự tồn tại (Define Errors Out of Existence):** Thay đổi ngữ nghĩa hàm sao cho mọi trạng thái biên hợp lý đều có kết quả tự nhiên, không còn là "lỗi".
   - *Ví dụ Tcl `unset` vs Python/Java:* Thay vì ném `KeyError` khi xóa một biến không tồn tại, lệnh `unset` chỉ đảm bảo hậu điều kiện "sau khi gọi, biến đó không tồn tại". Trong Python, `dict.pop(k, None)` và `os.makedirs(path, exist_ok=True)` là hai ví dụ xuất sắc áp dụng nguyên lý này.
   - *Ví dụ `substring` kẹp biên:* Trong Java/Python, `s[start:end]` của Python tự động kẹp chỉ số vượt quá độ dài chuỗi hoặc trả chuỗi rỗng `""` nếu `start >= end`, trong khi `String.substring()` của Java ném `StringIndexOutOfBoundsException` ép hàng triệu lập trình viên phải viết `Math.min(end, s.length())` lặp đi lặp lại.
   - *Ví dụ Xóa tệp đang mở trên Unix vs Windows:* Trên Unix, `unlink()` xóa tên tệp khỏi thư mục ngay cả khi tiến trình khác đang giữ file descriptor mở (inode chỉ giải phóng khi FD cuối cùng đóng), loại bỏ hoàn toàn lớp lỗi `FileInUseException` mà lập trình viên Windows phải vật lộn xử lý.

```python
# KỸ THUẬT: Định nghĩa Lỗi ra ngoài Sự tồn tại trong bộ đệm khóa/tạo thư mục & cắt lát
from dataclasses import dataclass


@dataclass
class TokenBucketView:
    tokens: list[str]

    def slice_window(self, start: int, end: int) -> list[str]:
        """Thay vì ném IndexError khi caller truyền offset > len hoặc start < 0,
        kẹp thẳng về biên hợp lệ [0 .. len(tokens)] — caller không cần bọc try/except."""
        n = len(self.tokens)
        lo = max(0, min(start, n))
        hi = max(lo, min(end, n))
        return self.tokens[lo:hi]


def remove_tag(tags: set[str], tag: str) -> None:
    """discard() đảm bảo hậu điều kiện 'tag không nằm trong tập', không ném KeyError nếu vốn đã vắng."""
    tags.discard(tag)
```

2. **Che giấu Ngoại lệ (Exception Masking):** Xử lý và phục hồi lỗi ngay ở tầng thấp nhất nơi đủ ngữ cảnh xử lý, để lỗi không bao giờ rò rỉ lên tầng nghiệp vụ. Ví dụ: trình điều khiển mạng NFS hoặc gRPC Client tự động thử lại gói tin rớt mạng tạm thời trong nội bộ thay vì ném `TransientSocketError` lên từng hàm thanh toán.
3. **Gom cụm Ngoại lệ (Exception Aggregation):** Thay vì viết khối `catch (NotFoundError)` riêng rẽ tại 25 endpoint REST, đẩy mọi lỗi nghiệp vụ đã phân loại rõ ràng lên một **Middleware / Top-level Dispatcher** duy nhất ở biên HTTP để ánh xạ thống nhất sang RFC 9457 `Problem Details` (`404`, `409`, `422`).
4. **Dừng hẳn khi Không thể Phục hồi (Just Crash):** Với những lỗi lập trình bất khả kháng như hỏng bất biến nội bộ (assertion failure), thiếu tệp khóa mật mã khi khởi động hay cạn kiệt bộ nhớ không thể thu hồi, việc cố "nuốt lỗi" bằng `catch (Exception)` chỉ làm dữ liệu bị hỏng âm thầm lan rộng. Thất bại ồn ào ngay lập tức (Fail Fast) để bộ điều phối tiến trình khởi động lại bản sạch sẽ an toàn hơn gấp bội.

Song song với xử lý lỗi, một câu hỏi thiết kế luôn gây tranh cãi là: **Nên viết mô-đun *Chuyên biệt (Special-Purpose)* hay *Đa năng (General-Purpose)*?** Câu trả lời cân bằng là **Đa năng Vừa đủ (Somewhat General-Purpose)**:
- **Quá chuyên biệt** (như hàm `find_unpaid_vietnam_orders_sorted_by_date_for_pdf()`) tạo ra hàng tá hàm gần giống nhau không tái sử dụng được, ép mô-đun phải hiểu cả PDF lẫn lọc thuế Việt Nam.
- **Quá tổng quát kiểu Enterprise** (`AbstractGenericOrderQueryFactoryStrategyBuilder`) lại sinh ra 6 tầng trừu tượng chỉ để phục vụ 1 truy vấn SQL đơn giản — vi phạm nghiêm trọng tiêu chuẩn **Deep Module**.
- **Đa năng Vừa đủ** cung cấp một bộ nguyên thủy sạch, ít hàm nhưng tổ hợp được (như `query_orders(filter_spec, cursor, limit)` kết hợp bộ xuất PDF độc lập), giữ giao diện đơn giản cho nhu cầu hôm nay nhưng mở đường tự nhiên cho thay đổi ngày mai.

:::modern2026 Nguyên lý Deep Modules & Hệ thống Kiểu Hiện đại Năm 2026 | status=valid
Mặc dù xuất bản từ năm 2018, các nguyên lý quản trị độ phức tạp của *A Philosophy of Software Design* không hề bị lỗi thời trong năm 2026 — trái lại, chúng trở thành tiêu chuẩn kiểm soát chất lượng cho cả đội ngũ kỹ sư lẫn công cụ sinh mã AI:

- **Kiểu Dữ liệu đại số thay cho Ngoại lệ ẩn:** Các ngôn ngữ và hệ sinh thái chủ đạo năm 2026 (Rust `Result<T, E>`, Go trả về `error` rõ ràng, TypeScript discriminated unions, Python `dataclass`/`TypedDict` + Pydantic strict) chuyển hóa phần lớn *Unknown Unknowns* thành lỗi kiểm tra tĩnh tại thời điểm biên dịch hoặc xác thực biên. Tuy nhiên, hệ thống kiểu chặt **không tự động tạo ra Deep Module** — người lập trình vẫn có thể dùng Rust hay TypeScript để viết ra hàng trăm kiểu bao bọc nông (Shallow Wrappers) đầy rò rỉ thông tin!
- **Chi phí Cửa sổ Ngữ cảnh AI:** Các mô hình lập trình AI hoạt động chính xác nhất khi mỗi mô-đun có giao diện ngắn gọn, bất biến rõ ràng và ít phụ thuộc chéo ẩn. Một codebase đầy Temporal Decomposition và pass-through methods buộc agent AI phải đọc 15 tệp mới sửa được 1 hành vi, làm tăng vọt tỷ lệ sửa sót và phá vỡ ngầm các chỗ gọi liên quan.
:::

---

## Tóm tắt Chương 1 & Bước chuyển sang Chương 2

Quản trị độ phức tạp bắt đầu từ ranh giới từng mô-đun đơn lẻ: giảm thiểu tải nhận thức, triệt tiêu rò rỉ thông tin do phân rã theo thời gian, giữ giao diện hẹp sau phần cài đặt phong phú (**Deep Modules**), và dọn sạch ngoại lệ thừa bằng cách định nghĩa lỗi ra ngoài sự tồn tại. Tuy nhiên, khi hệ thống lớn lên từ một vài mô-đun thành nhiều miền nghiệp vụ tương tác qua cơ sở dữ liệu, hàng đợi và HTTP, câu hỏi tiếp theo xuất hiện: **Chúng ta nên sắp xếp các Deep Modules đó vào một kiến trúc tổng thể như thế nào?** Chương 2 sẽ giải phẫu ba mô hình kiến trúc hệ thống chủ đạo — **Layered**, **Hexagonal** và **Event-Driven** — cùng cuộc tranh luận thực chiến giữa **Modular Monolith** và **Microservices**.
