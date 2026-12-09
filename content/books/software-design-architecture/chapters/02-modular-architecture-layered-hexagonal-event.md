# Chương 2: Kiến trúc Mô-đun — Layered, Hexagonal, Event-Driven & Bounded Context

Sau khi nắm vững cách đóng gói một mô-đun sâu ở Chương 1, bài toán kế tiếp ở quy mô toàn hệ thống là: **Làm sao phân chia hàng chục nghìn dòng mã thành các vùng ranh giới rõ ràng, và nên đặt ranh giới đó trong bộ nhớ (process boundary) hay qua mạng (network boundary)?** Rất nhiều dự án thất bại không phải vì chọn sai cơ sở dữ liệu hay ngôn ngữ lập trình, mà vì nhầm lẫn giữa **tính mô-đun logic** với **phân tách vật lý qua mạng** — hoặc để lớp hạ tầng (SQL, ORM, HTTP framework) thấm ngược vào lõi quy tắc nghiệp vụ.

Chương này bóc tách chi tiết bốn trụ cột kiến trúc hệ thống hiện đại: ảo tưởng **Microservices mặc định** so với **Modular Monolith**, chuyển dịch từ **Layered** sang **Hexagonal (Ports & Adapters)**, phổ kiến trúc **Event-Driven (`Notification` · `ECST` · `CQRS` · `Event Sourcing`)**, và nghệ thuật vẽ ranh giới **Bounded Context** dưới quy luật **Conway's Law**.

---

## 1. Modular Monolith vs Microservices & Bẫy "Distributed Monolith"

### Lớp 1 — Bài toán & Trực giác thực tế

Từ năm 2015 đến 2022, ngành phần mềm trải qua cơn sốt tách nhỏ mọi ứng dụng mới thành hàng loạt dịch vụ độc lập (Microservices) ngay từ lúc đội ngũ chỉ có 5–10 kỹ sư. Lý do nghe rất hấp dẫn: *"Tách nhỏ để từng đội làm việc độc lập, scale riêng từng phần và dễ thay công nghệ"*. Thế nhưng thực tế tại vô số doanh nghiệp (bao gồm những câu chuyện hồi quy nổi tiếng của Amazon Prime Video chuyển một thành phần xử lý video từ phân tán Serverless về một tiến trình thống nhất để giảm 90% chi phí, hay Shopify duy trì Modular Monolith phục vụ hàng triệu đơn hàng mỗi phút) đã phơi bày sự thật: **Microservices giải quyết bài toán tổ chức ở quy mô hàng trăm kỹ sư, nhưng lại nhân độ phức tạp vận hành lên gấp mười lần cho đội ngũ nhỏ.**

### Lớp 2 — Giải phẫu Định lượng: Ranh giới Bộ nhớ vs Ranh giới Mạng

Để thấy cái giá vật lý của việc thay thế một lời gọi hàm trong RAM bằng một lời gọi mạng HTTP/gRPC, hãy đối chiếu các thông số kỹ thuật thực tế:

| Thuộc tính Kỹ thuật | Modular Monolith (1 Tiến trình / Ranh giới Logic) | Distributed Microservices (Nhiều Tiến trình / Ranh giới Mạng) |
| :--- | :--- | :--- |
| **Độ trễ gọi liên mô-đun** | ~**5–50 nano-giây** (lời gọi hàm / virtual dispatch) | ~**0.5–5 mili-giây** LAN (chậm hơn $10^4$–$10^5$ lần) + JSON/Protobuf serialize |
| **Mô hình Lỗi (Failure Mode)** | Hoặc cả tiến trình chạy, hoặc crash toàn bộ; **không có lỗi mạng một nửa** | **Partial Failure**: gói tin mất, timeout không rõ đã commit chưa, cần Retry + Idempotency |
| **Tính Nhất quán Dữ liệu** | **ACID Transaction** cục bộ trong 1 DB (`BEGIN ... COMMIT`) | Phải chấp nhận **Eventual Consistency** hoặc dùng Outbox / Saga |
| **Kiểm tra Ranh giới** | Trình biên dịch & linter tĩnh (`import-linter`, `ArchUnit`, Go `internal/`) | Giao ước mạng (`OpenAPI`, `Protobuf`, `Pact`) + kiểm thử tích hợp phân tán |
| **Tái cấu trúc Ranh giới** | Rẻ: chuyển hàm giữa các gói nội bộ mất vài phút trong IDE | Rất đắt: đụng tới hợp đồng API, định tuyến mạng và triển khai đa repo |

Khi một đội tách dịch vụ qua mạng nhưng vẫn chia sẻ chung một cơ sở dữ liệu hoặc vẫn phải triển khai đồng thời 4 dịch vụ mới chạy được 1 tính năng, họ rơi vào trạng thái tồi tệ nhất trong kiến trúc phần mềm: **Khối Phân tán (Distributed Monolith)**. Nó mang **toàn bộ độ trễ, độ phức tạp mạng và lỗi từng phần** của Microservices nhưng lại giữ nguyên **sự ghép nối cứng (tight coupling)** của Monolith tệ hại.

Ngược lại, **Modular Monolith** đặt toàn bộ các miền nghiệp vụ (*Catalog, Orders, Billing, Fulfillment*) vào cùng một đơn vị triển khai, nhưng **cấm tuyệt đối** việc truy cập chéo bảng DB của nhau hoặc import trực tiếp các lớp nội bộ của miền khác:

```text
  [MODULAR MONOLITH CÓ KỶ LUẬT]                     [DISTRIBUTED MONOLITH ĐỘC HẠI]
  ┌─────────────────────────────────────┐          ┌──────────┐  HTTP  ┌──────────┐
  │ ┌───────────┐       ┌───────────┐   │          │ OrderSvc │───────▶│ PromoSvc │
  │ │ Orders    │─API──▶│  Billing  │   │          └────┬─────┘        └────┬─────┘
  │ │ (Private) │Public │ (Private) │   │               │ (dùng chung!)     │
  │ └─────┬─────┘       └─────┬─────┘   │               ▼                   ▼
  │       │ schema:orders     │ schema:billing     ┌──────────────────────────────┐
  │ ──────┴───────────────────┴──────── │          │   1 Bảng DB chung khổng lồ   │
  └─────────────────────────────────────┘          └──────────────────────────────┘
  -> Ép bằng Linter + Schema DB riêng biệt!        -> Lỗi mạng + Khóa chéo + Deploy chung!
```

Bạn có thể cưỡng chế ranh giới Modular Monolith một cách tự động ngay trong CI mà không cần viết thêm dòng code runtime nào:
- **Go:** đặt mã nội bộ trong thư mục `internal/` — trình biên dịch Go chặn đứng mọi import từ ngoài module cha.
- **Java / Kotlin:** dùng **Spring Modulith** hoặc **ArchUnit** viết unit test kiến trúc (`noClasses().that().resideInPackage("..orders..").should().dependOnClassesThat().resideInPackage("..billing.internal..")`).
- **Python:** dùng **`import-linter`** cấu hình hợp đồng độc lập (`independence` contract) trong `pyproject.toml`.

```toml
# Ví dụ thực chiến: Ép ranh giới Modular Monolith trong Python bằng import-linter
[tool.importlinter]
root_package = "orderflow"

[[tool.importlinter.contracts]]
name = "Miền Orders và Billing không được import nội bộ của nhau"
type = "independence"
modules = [
    "orderflow.orders.internal",
    "orderflow.billing.internal",
    "orderflow.fulfillment.internal",
]

[[tool.importlinter.contracts]]
name = "Tầng Domain tuyệt đối không phụ thuộc Infrastructure hoặc Web"
type = "forbidden"
source_modules = ["orderflow.orders.domain"]
forbidden_modules = ["fastapi", "sqlalchemy", "httpx", "redis"]
```

### Lớp 3 — Conway's Law & Ngưỡng Tách Dịch vụ Hợp lý

Năm 1967, Melvin Conway phát biểu quy luật nổi tiếng: **"Bất kỳ tổ chức nào thiết kế một hệ thống đều sẽ tạo ra bản thiết kế có cấu trúc sao chép đúng cấu trúc giao tiếp của tổ chức đó"** (*Conway's Law*). Nếu bạn chia công ty thành ba bộ phận tách biệt — nhóm Frontend, nhóm Backend và nhóm DBA — mọi yêu cầu thay đổi nhỏ nhất đều biến thành ba phiếu bàn giao qua lại, còn kiến trúc sẽ tụ về mô hình phân tầng ngang cứng nhắc. Ngược lại, **Thao tác Đảo ngược Conway (Inverse Conway Maneuver)** chủ động tổ chức nhân sự thành các **đội ngũ liên chức năng bám dọc theo từng miền nghiệp vụ (Stream-Aligned Teams)** khớp đúng với ranh giới mô-đun mong muốn.

Khi nào thì thực sự nên tách một mô-đun ra khỏi Modular Monolith thành Microservice độc lập? Chỉ khi ít nhất một trong ba điều kiện đo lường được xảy ra: (1) yêu cầu **mở rộng tài nguyên dị biệt** (ví dụ: một thành phần xử lý AI/Video cần GPU riêng biệt so với phần web CRUD); (2) yêu cầu **cô lập bảo mật hoặc pháp lý** nghiêm ngặt (ví dụ: dịch vụ giữ khóa PCI-DSS tách vùng mạng riêng); hoặc (3) **quy mô tổ chức vượt quá ngưỡng điều phối** trong một kho mã hợp nhất (thường khi đội ngũ vượt mốc 40–80 kỹ sư với chu kỳ phát hành xung đột mạnh, dù ngay cả lúc đó nhiều công ty vẫn chọn Monorepo kết hợp deploy nhiều binary độc lập).

---

## 2. Kiến trúc Phân tầng (Layered) vs Kiến trúc Lục giác (Hexagonal)

### Lớp 1 — Bài toán & Trực giác thực tế

Gần như mọi giáo trình web truyền thống đều dạy **Kiến trúc Phân tầng Cổ điển (3-Layer Architecture)**: `Presentation (Controller) -> Business Logic (Service) -> Data Access (Repository/ORM) -> Database`. Mô hình này cực kỳ dễ bắt đầu, nhưng sau 6–12 tháng vận hành thường rơi vào hai căn bệnh kinh niên:
1. **Mô hình Miền Thiếu máu (Anemic Domain Model):** Tầng `Entity` chỉ là túi chứa dữ liệu có getter/setter phản ánh nguyên xi các cột bảng SQL, còn toàn bộ quy tắc nghiệp vụ nằm vương vãi trong các lớp `OrderService` dài hàng nghìn dòng.
2. **Nhảy tầng & Phụ thuộc Đảo ngược sai chiều (Layer Skipping & DB Coupling):** Vì mũi tên phụ thuộc luôn chỉ thẳng xuống dưới (`Controller -> Service -> Repository -> SQLAlchemy/Postgres`), lõi nghiệp vụ không thể chạy nếu thiếu kết nối cơ sở dữ liệu thật; chỉ cần nâng cấp thư viện ORM hay đổi cách lưu trữ từ Postgres sang API ngoài là toàn bộ quy tắc nghiệp vụ bị kéo theo sửa đổi.

### Lớp 2 — Giải phẫu Hexagonal Architecture (`Ports & Adapters`) & Dependency Inversion

**Kiến trúc Lục giác (Hexagonal Architecture)** — còn gọi là **Ports and Adapters** do Alistair Cockburn đề xuất — lật ngược hoàn toàn chiều mũi tên phụ thuộc bằng nguyên lý **Đảo ngược Phụ thuộc (Dependency Inversion Principle — DIP)**: *Lõi nghiệp vụ nằm ở trung tâm không bao giờ import bất kỳ thư viện cơ sở hạ tầng nào (HTTP, SQL, Kafka, SMTP). Thay vào đó, lõi tự định nghĩa các giao diện trừu tượng gọi là **Ports**, còn các thành phần bên ngoài phải viết **Adapters** để uốn mình khớp theo giao diện đó.*

```text
   CÁC TÁC NHÂN GỌI VÀO (Driving / Primary)        CÁC HỆ THỐNG BỊ GỌI (Driven / Secondary)
  ┌───────────────────┐                            ┌──────────────────────┐
  │ FastAPI HTTP      │                            │ PostgresOrderAdapter │ (Production)
  │ Adapter           │──┐                      ┌─▶│ (SQLAlchemy / Psycopg)│
  └───────────────────┘  │   ┌──────────────┐   │  └──────────────────────┘
                         ├──▶│  INBOUND     │   │
  ┌───────────────────┐  │   │  PORT        │   │  ┌──────────────────────┐
  │ CLI / Test Suite  │──┘   │              │   ├─▶│ InMemoryFakeAdapter  │ (Hermetic Test)
  │ / Worker Consumer │      │  DOMAIN CORE │   │  └──────────────────────┘
  └───────────────────┘      │ (Pure Logic  │   │
                             │  & Entities) │   │  ┌──────────────────────┐
                             │  OUTBOUND    ├───┼─▶│ StripeHttpAdapter    │ (Production)
                             │  PORT        │   │  └──────────────────────┘
                             └──────────────┘   │  ┌──────────────────────┐
                                                └─▶│ FakeGatewayAdapter   │ (Test nhanh 0.1ms)
                                                   └──────────────────────┘
```

:::concept Ranh giới Port & Adapter (Dependency Inversion trong Hexagonal)
Trong Layered truyền thống, `Domain` gọi trực tiếp `PostgresRepo` nên `Domain` **phụ thuộc vào** `PostgresRepo`. Trong Hexagonal:
1. `Domain` định nghĩa một giao thức trừu tượng (`OrderRepository` Port) nằm ngay trong gói `domain`.
2. `PostgresOrderRepository` (nằm ở lớp `adapters/outbound`) triển khai giao thức `OrderRepository` đó — tức là **Adapter phụ thuộc ngược vào Domain**, hoàn toàn không có chiều ngược lại!
3. Nhờ vậy, lõi nghiệp vụ có thể biên dịch và chạy kiểm thử hàng nghìn kịch bản phức tạp trong vài mili-giây bằng một `InMemoryOrderRepository` (**Verified Fake**) mà không cần Docker, không cần mạng và không bị trói vào một framework web cụ thể nào.
:::

Dưới đây là mã nguồn Python hoàn chỉnh minh họa kiến trúc Hexagonal thực chiến cho nghiệp vụ xác nhận đơn hàng (`PlaceOrder`), sử dụng `typing.Protocol` làm Port (kiểu cấu trúc — *structural typing* không đòi hỏi Adapter phải kế thừa cứng) và tách bạch hoàn toàn lõi tính giá khỏi SQLite/Postgres lẫn HTTP:

```python
from dataclasses import dataclass, field
from typing import Protocol
import sqlite3


# === 1. DOMAIN CORE (Thuần túy 100%, KHÔNG import sqlite3 hay fastapi) ===
class InsufficientStockError(Exception):
    pass


@dataclass(frozen=True)
class OrderLine:
    sku: str
    qty: int
    unit_price_cents: int

    def subtotal(self) -> int:
        if self.qty <= 0 or self.unit_price_cents < 0:
            raise ValueError("Số lượng và đơn giá phải hợp lệ")
        return self.qty * self.unit_price_cents


@dataclass
class Order:
    order_id: str
    customer_id: str
    lines: list[OrderLine]
    status: str = "PENDING"
    total_cents: int = field(init=False)

    def __post_init__(self) -> None:
        if not self.lines:
            raise ValueError("Đơn hàng không được rỗng")
        self.total_cents = sum(line.subtotal() for line in self.lines)

    def confirm(self, available_stock: dict[str, int]) -> None:
        for line in self.lines:
            if available_stock.get(line.sku, 0) < line.qty:
                raise InsufficientStockError(f"Thiếu tồn kho cho SKU {line.sku}")
        self.status = "CONFIRMED"


# === 2. OUTBOUND PORTS (Giao diện do Domain làm chủ) ===
class OrderRepoPort(Protocol):
    def save(self, order: Order) -> None: ...
    def get(self, order_id: str) -> Order | None: ...


class InventoryPort(Protocol):
    def reserve(self, lines: list[OrderLine]) -> dict[str, int]: ...


# === 3. APPLICATION USE CASE (Điều phối Port & Domain) ===
class PlaceOrderUseCase:
    def __init__(self, orders: OrderRepoPort, inventory: InventoryPort) -> None:
        self._orders = orders
        self._inventory = inventory

    def execute(self, order_id: str, customer_id: str, lines: list[OrderLine]) -> Order:
        order = Order(order_id=order_id, customer_id=customer_id, lines=lines)
        stock_snapshot = self._inventory.reserve(order.lines)
        order.confirm(stock_snapshot)
        self._orders.save(order)
        return order


# === 4. DRIVEN ADAPTERS (Có thể tráo đổi tự do: Fake cho Test vs SQLite cho Prod) ===
class InMemoryOrderAdapter:
    def __init__(self) -> None:
        self._store: dict[str, Order] = {}

    def save(self, order: Order) -> None:
        self._store[order.order_id] = order

    def get(self, order_id: str) -> Order | None:
        return self._store.get(order_id)


class SqliteOrderAdapter:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self._conn = conn
        self._conn.execute(
            "CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, customer_id TEXT, total_cents INT, status TEXT)"
        )

    def save(self, order: Order) -> None:
        with self._conn:
            self._conn.execute(
                "INSERT OR REPLACE INTO orders VALUES (?, ?, ?, ?)",
                (order.order_id, order.customer_id, order.total_cents, order.status),
            )

    def get(self, order_id: str) -> Order | None:
        row = self._conn.execute("SELECT id, customer_id, status FROM orders WHERE id = ?", (order_id,)).fetchone()
        return None if not row else Order(row[0], row[1], [OrderLine("stub", 1, 0)], row[2])
```

### Lớp 3 — Tránh Bệnh "Cầu kỳ Hexagonal Quá mức" (Over-Ceremony Trade-offs)

Hexagonal là công cụ sắc bén cho những miền có quy tắc nghiệp vụ phong phú hoặc phụ thuộc ngoài hay thay đổi, nhưng nếu áp dụng rập khuôn cho **mọi endpoint CRUD đơn giản** (như đọc danh sách tỉnh thành hay cập nhật hồ sơ cá nhân chỉ có 3 trường), việc đẻ ra `InputDTO -> DomainEntity -> Port -> Adapter -> OrmModel -> OutputDTO` sẽ tự tạo ra hàng loạt **Shallow Modules** gây khuếch đại thay đổi (Chương 1). Quy tắc thực chiến là **áp dụng kiến trúc thích ứng theo độ phức tạp từng miền**: dùng Transaction Script / Layered gọn nhẹ cho màn hình CRUD phụ trợ, và chỉ dùng Hexagonal + Rich Domain Model cho các miền lõi như Định giá, Thanh toán, Tồn kho hay Quy tắc Tuân thủ.

---

## 3. Kiến trúc Hướng Sự kiện (`Notification`, `ECST`, `CQRS` & `Event Sourcing`)

### Lớp 1 — Bài toán & Trực giác thực tế

Khi một đơn hàng được xác nhận thành công, hệ thống cần thực hiện bốn việc: trừ kho, tạo vận đơn, cộng điểm thưởng và gửi email hóa đơn. Nếu viết theo kiểu gọi đồng bộ tuần tự (`place_order` gọi `Inventory -> Shipping -> Loyalty -> Email`), hai tai họa lập tức xuất hiện:
1. **Nhân chuỗi xác suất hỏng (Availability Coupling):** Giả sử mỗi dịch vụ có độ sẵn sàng $99.9\%$. Khi ghép nối tiếp đồng bộ 4 dịch vụ không có cơ chế đệm bất đồng bộ, xác suất cả quy trình thành công giảm xuống $0.999^4 = 99.60\%$ — tức thời gian gián đoạn tăng gấp **4 lần**, và chỉ cần dịch vụ Email bảo trì là khách hàng không mua được hàng!
2. **Mối ghép ngược (Inverse Coupling):** Mô-đun `Orders` phải biết danh sách mọi mô-đun hạ nguồn quan tâm tới đơn hàng. Mỗi lần công ty ra thêm mô-đun `Analytics` hay `Fraud`, kỹ sư lại phải mở mã nguồn của `Orders` để chèn thêm lời gọi.

Kiến trúc Hướng Sự kiện (**Event-Driven Architecture — EDA**) đảo ngược mối quan hệ này: mô-đun `Orders` chỉ phát ra một sự kiện bất biến (*"Đơn hàng #901 đã được xác nhận"*) và không cần biết ai đang lắng nghe phía sau.

### Lớp 2 — Bốn Mẫu Hình Event-Driven (Phân loại của Martin Fowler) & Outbox

Một sai lầm rất phổ biến là đánh đồng mọi hệ thống dùng Kafka/RabbitMQ là giống nhau. Martin Fowler phân biệt rạch ròi **4 mô hình khác nhau về bản chất** bên dưới cái tên chung "Event-Driven":

| Mẫu Hình | Dữ liệu Trong Thông điệp | Giao tiếp Ngược về Nguồn? | Đánh đổi Chính |
| :--- | :--- | :--- | :--- |
| **1. Event Notification** | Tối giản: chỉ có `order_id`, `event_type`, `occurred_at`. | **Có** — Consumer tự gọi lại API của `Orders` nếu cần chi tiết. | Ít phình payload, giữ nguồn sự thật tập trung; nhưng gây đột biến lưu lượng callback vào nguồn. |
| **2. Event-Carried State Transfer (ECST)** | Đầy đủ: mang trọn snapshot (`items`, `total_cents`, `shipping_addr`). | **Không** — Consumer lưu bản sao cục bộ và tự phục vụ đọc. | Khả năng chịu lỗi cực cao (nguồn sập consumer vẫn chạy); nhưng tồn tại dữ liệu cũ tạm thời & phình kích thước message. |
| **3. Event Sourcing (ES)** | Chuỗi sự kiện biến đổi trạng thái (`OrderCreated`, `ItemAdded`, `Paid`) là **nguồn sự thật duy nhất**. | Không — Trạng thái hiện tại là hàm `fold(events)` cộng dồn từ log bất biến (kèm Snapshot mỗi $K$ bước). | Nhật ký kiểm toán 100%, quay ngược thời gian (*time-travel debug*); nhưng nâng cấp schema sự kiện cũ (upcasting) rất phức tạp. |
| **4. CQRS (Command Query Responsibility Segregation)** | Tách hẳn mô hình **Write (Command)** kiểm tra bất biến khỏi các hình chiếu **Read (Query Projection)** tối ưu cho từng màn hình. | Độc lập — Read Store cập nhật bất đồng bộ từ luồng sự kiện. | Truy vấn đọc siêu nhanh $O(1)$ không cần `JOIN` phức tạp; nhưng phải xử lý **Nhất quán Cuối cùng (Eventual Consistency)**. |

Một lỗi kỹ thuật chí mạng khi triển khai EDA là **Bài toán Ghi kép (Dual-Write Problem)**: ứng dụng cập nhật xong bảng `orders` trong PostgreSQL, rồi gọi `kafka_producer.send(...)`. Nếu tiến trình bị OOM Kill hoặc rớt mạng ngay giữa hai dòng lệnh đó, cơ sở dữ liệu đã ghi đơn hàng nhưng Kafka không bao giờ nhận được sự kiện — gây lệch dữ liệu vĩnh viễn! Giải pháp tiêu chuẩn năm 2026 là mẫu **Hộp thư đi Giao dịch (Transactional Outbox Pattern)**: ghi bản ghi nghiệp vụ VÀ bản ghi sự kiện vào bảng `outbox_events` trong **cùng một giao dịch ACID cục bộ**, sau đó một tiến trình chuyển tiếp (như Debezium CDC đọc WAL hoặc polling worker) đẩy sự kiện ra broker với bảo đảm *At-Least-Once*. *(Để tìm hiểu sâu về giao thức đồng thuận Raft, giao dịch Saga bù trừ và cơ chế Change Data Capture phân tán, tham khảo thêm tại **Distributed Systems (`distributed-systems-ddia`, Ch.04 & Ch.05)**).*

### Lớp 3 — Bẫy Eventual Consistency, Ordering & Cân nhắc Event Sourcing

Áp dụng **CQRS** và **Event Sourcing** không phải miễn phí — nó mang theo hai cái giá đắt mà kiến trúc sư bắt buộc phải giải trình:
1. **Bẫy "Đọc lại ngay thứ mình vừa ghi" (Read-Your-Own-Writes):** Người dùng bấm nút "Tạo đơn", HTTP `201` trả về tức thì, trình duyệt chuyển sang trang `/orders/901` gửi `GET`, nhưng hình chiếu đọc (Read Projection) của CQRS trễ 150 ms so với luồng sự kiện nên trả về `404 Not Found`! Cách khắc phục chuẩn là trả về **phiên bản sự kiện (`sequence_number` / `ETag`)** sau lệnh ghi để phía đọc chờ ngắn hoặc đọc dự phòng từ Write Store khi version chưa bắt kịp.
2. **Ảo tưởng Event Sourcing toàn hệ thống:** Chỉ nên dùng **Event Sourcing** cho những miền thực sự đòi hỏi lịch sử bất biến pháp lý hoặc hoàn tác trạng thái phức tạp (sổ cái kế toán tài chính, ví tiền, tồn kho kho hàng). Với 85% mô-đun thông thường, lưu trạng thái hiện tại trong bảng quan hệ kèm một bảng **Outbox / Audit Log** đơn giản hơn, dễ di trú schema hơn và tránh hoàn toàn cơn ác mộng *Event Schema Upcasting* khi hệ thống chạy qua nhiều năm.

---

## 4. Ngữ cảnh Giới hạn (`Bounded Context`) & Nghệ thuật Phân ranh

### Lớp 1 — Bài toán & Trực giác thực tế

Hãy thử nhìn từ `Product` (Sản phẩm) hay `Account` (Tài khoản) trong một công ty thương mại điện tử. Khi đội ngũ cố gắng tạo ra **một bảng `products` và một class `Product` duy nhất dùng chung cho toàn bộ công ty**, lớp `Product` nhanh chóng phình lên thành quái vật 85 cột: `sku`, `weight_grams`, `warehouse_aisle`, `tax_rate`, `seo_slug`, `discount_tier`, `return_policy_days`, `supplier_lead_time`... Mọi đội ngũ đều sửa chung một mô hình, gây xung đột merge liên miên và khóa ngoại chằng chịt.

Lý do sâu xa là: **một từ vựng ngoài đời thực mang những ý nghĩa và bất biến hoàn toàn khác nhau ở từng ngữ cảnh nghiệp vụ**. Với bộ phận **Catalog**, `Product` là ảnh, mô tả SEO và danh mục hiển thị; với bộ phận **Pricing/Checkout**, `Product` là giá đơn vị, thuế VAT và quy tắc khuyến mãi tại thời điểm chốt đơn; còn với **Fulfillment (Kho vận)**, `Product` là khối lượng, kích thước hộp đóng gói và vị trí kệ hàng!

### Lớp 2 — Giải phẫu Bounded Context & Anti-Corruption Layer (ACL)

Thiết kế Hướng Miền Chiến lược (*Strategic Domain-Driven Design*) giải quyết triệt để vấn đề này bằng **Ngữ cảnh Giới hạn (Bounded Context)**: vẽ ra ranh giới rõ ràng nơi một mô hình ngôn ngữ thống nhất (*Ubiquitous Language*) có hiệu lực tuyệt đối. Bên trong ranh giới đó, tên gọi và bất biến nhất quán 100%; còn khi vượt qua biên giới sang ngữ cảnh khác, hệ thống chỉ truyền định danh (`product_id`) hoặc sao chép một hình chiếu tối giản thông qua **Lớp Chống Thối rữa (Anti-Corruption Layer — ACL)**.

```text
  ┌──────────────────────────┐        ┌───────────────────────────────────┐
  │  CATALOG CONTEXT         │        │  CHECKOUT & PRICING CONTEXT       │
  │  Product:                │        │  OrderItemSnapshot:               │
  │   - sku, title, images   │        │   - sku, locked_unit_price_cents  │
  │   - category_tree        │        │   - vat_rate_bps, discount_cents  │
  └────────────┬─────────────┘        └─────────────────▲─────────────────┘
               │ (Phát ECST: CatalogItemUpdated)        │
               ▼                                        │
  ┌─────────────────────────────────────────────────────┴─────────────────┐
  │  ANTI-CORRUPTION LAYER (ACL): Dịch schema ngoài về mô hình nội bộ     │
  │  Chặn đứng các trường thừa (seo_html, warehouse_aisle) tràn vào lõi!  │
  └───────────────────────────────────────────────────────────────────────┘
               │
               ▼
  ┌──────────────────────────┐
  │  FULFILLMENT CONTEXT     │
  │  ParcelItem:             │
  │   - sku, weight_g, dims  │
  │   - bin_location         │
  └──────────────────────────┘
```

Vai trò sống còn của **Anti-Corruption Layer (ACL)** thể hiện rõ nhất khi tích hợp với hệ thống kế thừa (Legacy ERP) hoặc API đối tác bên thứ ba hay thay đổi (cổng thanh toán, đơn vị vận chuyển). Thay vì để kiểu dữ liệu kỳ quặc của đối tác (như mã trạng thái `"TXN_004_PENDING_HOLD"`, tiền tệ định dạng chuỗi `"125.50"`) tràn khắp 20 tệp trong lõi ứng dụng, ACL đứng ngay tại cửa ngõ để dịch chuyển toàn bộ sang kiểu nội bộ sạch sẽ (enum rõ ràng, tiền tệ số nguyên `int` theo đơn vị nhỏ nhất). Khi đối tác nâng cấp API v3, bạn chỉ cần sửa duy nhất lớp ACL.

### Lớp 3 — Thực tế Kiến trúc Mô-đun Năm 2026

:::modern2026 Xu hướng Modular Monolith + Outbox & Ranh giới Kiến trúc Năm 2026 | status=evolved
So với giai đoạn 2016–2021 khi mọi bài viết kiến trúc đều mặc định khuyên tách nhỏ thành Microservices qua HTTP/REST, bức tranh thực tiễn kỹ nghệ phần mềm năm 2026 đã dịch chuyển rõ rệt theo hướng **thực dụng và đo lường bằng độ phức tạp**:

1. **Modular Monolith là mặc định khởi đầu chuẩn mực:** Các nền tảng lớn như Spring Modulith (Java), Nx/Module Boundaries (TypeScript), Go `internal/` và Python `import-linter` cho phép thiết lập ranh giới Bounded Context nghiêm ngặt ngay trong một đơn vị triển khai duy nhất — giữ được giao dịch ACID và lời gọi nano-giây mà vẫn sẵn sàng tách rời thành dịch vụ độc lập nếu sau này có áp lực tải thực sự.
2. **Hexagonal có chọn lọc (Selective Ports & Adapters):** Đội ngũ không còn bọc DTO qua lại cho các bảng tra cứu CRUD đơn giản, mà tập trung Ports & Adapters cho lõi nghiệp vụ trọng yếu và ranh giới I/O bên ngoài nhằm mở khóa **Verified Fakes** chạy bộ test hoàn chỉnh dưới 2 giây.
3. **Outbox + Event-Carried State Transfer (ECST) thắng thế trước chuỗi RPC đồng bộ:** Thay vì xâu chuỗi 5 cuộc gọi HTTP đồng bộ giữa các miền, mô-đun ghi trạng thái + sự kiện Outbox trong cùng giao dịch cục bộ rồi đẩy bất đồng bộ qua broker, bảo vệ độ sẵn sàng độc lập cho từng phần hệ thống.
:::

---

## Tóm tắt Chương 2 & Bước chuyển sang Chương 3

Một kiến trúc mô-đun khỏe mạnh phân chia hệ thống theo **Bounded Context**, bảo vệ lõi nghiệp vụ bằng **Hexagonal Ports & Adapters**, tận dụng **Modular Monolith + Outbox** để tránh chi phí mạng sớm, và tổ chức đội ngũ theo **Inverse Conway Maneuver** khớp đúng với ranh giới mô-đun. Nhưng dù hai mô-đun nằm cạnh nhau trong một tiến trình hay giao tiếp qua mạng giữa hai lục địa, điểm quyết định xem chúng có thể tiến hóa độc lập suốt nhiều năm hay không nằm ở **Giao ước biên (Contract)**. Chương 3 sẽ đi sâu vào kỹ nghệ thiết kế API & giao ước (`REST`, `gRPC`, `WebSocket`), giải mã **Định luật Hyrum**, thiết kế **Idempotency Keys** và xử lý dứt điểm bài toán **Phân trang toàn vẹn**.
