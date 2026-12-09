# Chương 4: Chiến lược Kiểm thử Vượt trên Kim tự tháp — Fakes, Contracts, Property-Based & Fuzzing

Một trong những khoảnh khắc cay đắng nhất của kỹ sư phần mềm là nhìn thấy bảng điều khiển CI báo **100% bài kiểm thử đơn vị PASS (độ phủ 94%)**, để rồi ngay sau khi triển khai, hệ thống sập trên production vì câu lệnh `SQL INSERT` sai tên cột, một trường JSON bị thiếu dấu phẩy thập phân, hoặc một chuỗi đầu vào gồm hai giá trị giống nhau làm treo vòng lặp. Vấn đề không nằm ở việc bạn viết *thiếu số lượng* bài test — vấn đề nằm ở **cách phân bổ sai chiến lược kiểm thử và lạm dụng Mock** để kiểm tra cách mã được nối dây thay vì kiểm tra hành vi thực tế của hệ thống.

Chương này xây dựng chiến lược kiểm thử toàn diện cho hệ thống hiện đại: chuyển dịch từ **Kim tự tháp Cổ điển** sang **Cúp Kiểm thử (Test Trophy)** và **Kiểm thử Khép kín (Hermetic Tests)** của Google; phân tích vì sao **Verified Fake** đánh bại **Over-Mocking**; tự động khóa giao ước liên dịch vụ với **Contract Testing**; săn lỗi biên bằng **Property-Based Testing & Shrinking**; đào sâu **Coverage-Guided Fuzzing**; và dùng **Mutation Testing** đo sức khỏe thực chất của bộ test.

---

## 1. Vượt trên Kim tự tháp Kiểm thử: Test Trophy, Test Sizes & Hermeticity

### Lớp 1 — Bài toán & Trực giác thực tế

*Kim tự tháp Kiểm thử (Test Pyramid)* được đề xuất năm 2009 khi khởi tạo một cơ sở dữ liệu kiểm thử mất hàng phút và máy CI chậm chạp. Vì thế, lời khuyên kinh điển là viết 70–80% **Unit Test** cô lập hoàn toàn, 15–20% **Integration Test** và < 10% **E2E Test**. Nhưng trong ứng dụng backend hiện đại năm 2026 — nơi 80% lỗi thực tế phát sinh ở ranh giới tương tác (truy vấn SQL, giao dịch đồng thời, tuần tự hóa JSON/Protobuf, cấu hình middleware, HTTP timeout) chứ không phải ở phép cộng hai số nguyên — việc cô lập quá mức biến tầng đáy Unit Test thành hàng trăm bài test giả lập vô nghĩa.

### Lớp 2 — Giải phẫu Chiến lược: Test Trophy, Test Sizes & Tính Khép kín (Hermeticity)

Kent C. Dodds cùng các đội ngũ kỹ thuật cloud-native hiện đại đề xuất **Mô hình Cúp Kiểm thử (Test Trophy)**, song song với phân loại **Test Sizes (Small / Medium / Large)** trong *Software Engineering at Google*:

```text
   KIM TỰ THÁP CỔ ĐIỂN (2009)            TEST TROPHY & GOOGLE HERMETIC MODEL (2026)
              /\                                     ___________
             /E2E\  (Chậm, dễ Flaky)                 \   E2E   /  (<5%: Luồng sống còn)
            /─────\                                   \───────/
           /Integr.\                                  /       \
          /─────────\                                / Integr. \ (Trọng tâm lớn nhất:
         / Unit Tests\  (Nhiều Mock ->               \ & Fakes /  Real DB / Testcontainers /
        /─────────────\  test giả cấu trúc!)          \───────/   Verified Fakes + Contracts)
                                                       │Unit │   (Thuật toán thuần & Property-Based)
                                                      ┌┴─────┴┐
                                                      │Static │  (Types, Linters, buf breaking)
                                                      └───────┘
```

| Tiêu chuẩn Google SWE | Phạm vi Môi trường & Độ trễ Mục tiêu | Nguồn Dữ liệu & Phụ thuộc Cho phép | Vai trò Chính |
| :--- | :--- | :--- | :--- |
| **Small Test** | 1 tiến trình/luồng duy nhất, `< 100 ms`, **0 chạm đĩa/mạng** | Thuần RAM, Verified Fakes, không `sleep()`, không clock thật | Kiểm chứng logic miền, thuật toán, Property-Based Tests |
| **Medium Test** | 1 máy localhost, `< 1–5 s`, loopback/container cục bộ | Postgres/Redis ephemeral qua **Testcontainers** hoặc SQLite | Kiểm chứng SQL query, khóa giao dịch, HTTP serialization |
| **Large Test** | Đa nút / môi trường gần production, vài chục giây | Cụm sandbox riêng, tuyệt đối chạy ít & ổn định | Kiểm chứng luồng kinh doanh end-to-end (Checkout -> Payment) |

Yếu tố quan trọng nhất quyết định một bộ kiểm thử có được kỹ sư tin tưởng hay bị vứt bỏ là **Tính Khép kín (Hermeticity)**:
- Một bài kiểm thử **Hermetic** tự mang theo toàn bộ dữ liệu khởi tạo, đồng hồ giả (`FakeClock`), bộ sinh số ngẫu nhiên có hạt giống cố định (`seed`), và cơ sở hạ tầng cục bộ riêng biệt — **tuyệt đối không dùng chung staging DB với người khác, không gọi ra Internet, và không dựa vào `time.sleep(0.2)` để chờ worker chạy xong**.
- Khi vi phạm Hermeticity, hệ thống sinh ra **Kiểm thử Chập chờn (Flaky Tests — lúc xanh lúc đỏ không sửa code)**. Dữ liệu từ Google cho thấy chỉ cần tỷ lệ flaky của một bài test là $1\%$, qua 50 bài chạy song song trong CI thì xác suất ít nhất một bài trượt ngẫu nhiên mỗi lần đẩy PR lên tới $1 - 0.99^{50} \approx 39.5\%$! Khi đó lập trình viên mất niềm tin vào CI, bấm nút "Re-run failed jobs" như phản xạ vô điều kiện và bỏ qua luôn cả lỗi thật.

### Lớp 3 — Trade-offs Giữa Testcontainers và Pure In-Memory

Sử dụng Postgres thật trong container Docker (qua Testcontainers) bắt được 100% sai khác phương ngữ SQL, ràng buộc khóa ngoại, và cơ chế MVCC; đổi lại mỗi bộ test mất 1.5–4 giây khởi động container nếu không dùng tái sử dụng container dùng chung kết hợp cô lập bằng transaction rollback hoặc schema riêng mỗi worker. Kiến trúc **Hexagonal Ports & Adapters** (Chương 2) cho phép bạn phối hợp tối ưu cả hai: chạy hàng nghìn test miền nghiệp vụ ở tốc độ nano-giây trên **Verified Fakes** khi lập trình từng phút, và chạy bộ test **Integration Contract** với **Testcontainers Postgres** thật trước khi hợp nhất PR.

---

## 2. Test Doubles: Tại sao Over-Mocking Kiểm tra Cách viết chứ không Kiểm tra Hành vi

### Lớp 1 — Bài toán & Trực giác thực tế

Hãy hình dung cảnh tượng quen thuộc: bạn tái cấu trúc nội bộ mô-đun `OrderService` — không hề thay đổi đầu vào hay kết quả đầu ra ở biên API — nhưng vừa chạy `pytest`, **38 bài unit test lập tức đỏ rực**! Mở xem lỗi thì thấy dòng thông báo: `AssertionError: Expected 'save' to be called once with Order(v1), actual calls: save_batch([Order(v1)])`. Những bài test đó không bảo vệ bạn trước lỗi; chúng đang **khóa chặt cấu trúc cài đặt nội bộ** khiến mọi nỗ lực cải thiện mã nguồn (Chương 1) đều trở nên đau đớn.

### Lớp 2 — Phân biệt 5 Loại Test Double & Mô hình "Verified Fake"

Gerard Meszaros phân chia các đối tượng thế thân (**Test Doubles**) thành năm loại rõ ràng, trong đó ranh giới quyết định chất lượng bộ test nằm ở **Mock** (kiểm tra tương tác) và **Fake** (thực thi trạng thái thật thu gọn):

- **Dummy / Stub:** Trả về giá trị cố định dựng sẵn (`stub_clock.now() -> 2026-01-01`). An toàn cho đầu vào đọc.
- **Spy / Mock:** Ghi lại danh sách các hàm đã gọi và tham số truyền vào để khẳng định (`assert_called_once_with(...)`). Rất dễ gây **Over-Mocking**!
- **Fake:** Một bản cài đặt **hoạt động thật nhưng rút gọn nhẹ** (như `InMemoryOrderRepo` dùng Python `dict`, hoặc SQLite `:memory:` thay cho Postgres).

Hãy đối chiếu trực tiếp hai cách kiểm thử cùng một hành vi *tạo đơn hàng và kiểm tra trùng mã đơn* trong Python:

```python
from unittest.mock import MagicMock
import pytest


# --- CÁCH XẤU (OVER-MOCKING): Khóa chặt cách gọi hàm nội bộ, bỏ lọt bug thực tế! ---
def test_create_order_over_mocked():
    mock_repo = MagicMock()
    mock_repo.get.return_value = None  # Tác giả tự bịa ra câu trả lời!
    svc = OrderService(repo=mock_repo)

    svc.create("ord-1", amount=500)

    # Chỉ test xem code có gọi đúng hàm 'save' không -> Refactor sang 'upsert' là test VỠ!
    mock_repo.get.assert_called_once_with("ord-1")
    mock_repo.save.assert_called_once()
    # NGUY HIỂM: Nếu hàm create() quên kiểm tra amount < 0 hoặc DB thực có ràng buộc UNIQUE bị gãy,
    # test với MagicMock vẫn XANH RÌ 100%!


# --- CÁCH CHUẨN (STATE-BASED VERIFIED FAKE + CONTRACT TEST SUITE): Test hành vi thật! ---
class InMemoryOrderRepo:
    """Fake thực thi đúng bất biến trạng thái: lưu thật, tìm thật, ném DuplicateError thật!"""
    def __init__(self) -> None:
        self._rows: dict[str, dict] = {}

    def insert_unique(self, order_id: str, amount: int) -> None:
        if order_id in self._rows:
            raise DuplicateOrderError(order_id)
        self._rows[order_id] = {"id": order_id, "amount": amount}

    def get(self, order_id: str) -> dict | None:
        return self._rows.get(order_id)


# Chìa khóa chống Fake bị "lệch chuẩn" so với Postgres thật: Contract Test dùng chung!
@pytest.mark.parametrize("repo_factory", [make_in_memory_repo, make_postgres_testcontainer_repo])
def test_order_repo_contract(repo_factory):
    """Mọi Fake và Adapter thật ĐỀU phải vượt qua chung một bộ kiểm thử hành vi!"""
    repo = repo_factory()
    repo.insert_unique("ord-99", 1500)
    assert repo.get("ord-99")["amount"] == 1500
    with pytest.raises(DuplicateOrderError):
        repo.insert_unique("ord-99", 1500)
```

Nhìn vào bài test `test_order_repo_contract`: điểm yếu duy nhất của *Fake* trước đây là nỗi lo *"Fake chạy đúng trong RAM nhưng Postgres thật lại ném ngoại lệ khác hoặc xử lý null khác"*. Bằng cách chạy **cùng một bộ Contract Test Suite** cho cả `InMemoryOrderRepo` (Fake) lẫn `PostgresOrderRepo` (Adapter thật), bạn khóa chặt **100% tương đồng hành vi** giữa Fake và thực tế — đây chính là tiêu chuẩn **Verified Fake** trong *Software Engineering at Google*.

### Lớp 3 — Quy tắc Chọn Test Double (Ưu tiên của Google SWE)

Thứ tự ưu tiên khi viết test cho phụ thuộc ngoài:
1. **Dùng bản cài đặt thật** nếu nó nhẹ, nhanh và hermetic (ví dụ thư viện tính toán, bộ phân tích cú pháp, hoặc SQLite/Postgres container dùng chung).
2. **Dùng Verified Fake** do chính chủ sở hữu mô-đun cung cấp kèm Contract Test.
3. **Dùng Stub** khi chỉ cần cung cấp dữ liệu đầu vào cố định (như tỉ giá hối đoái hôm nay hoặc đồng hồ `FakeClock`).
4. **Dùng Mock/Spy như lựa chọn cuối cùng** — chỉ khi cần xác minh một hiệu ứng phụ không thể quan sát trạng thái cục bộ (ví dụ: khẳng định rằng dịch vụ đã phát sự kiện cảnh báo bảo mật tới hệ thống ngoài).

---

## 3. Contract Testing Liên dịch vụ (`Pact` & Kiểm tra Tương thích Lược đồ)

### Lớp 1 — Bài toán & Trực giác thực tế

Trong hệ thống có 15 dịch vụ, làm sao biết chắc bản sửa API của đội `Orders` hôm nay sẽ không làm sập ứng dụng di động hoặc dịch vụ `Billing` ngày mai? Dựng toàn bộ 15 dịch vụ lên một môi trường Staging chung để chạy E2E vừa chậm hàng chục phút, vừa cực kỳ dễ vỡ do dữ liệu test đụng độ nhau. Ngược lại, nếu mỗi bên chỉ chạy unit test với JSON giả tự bịa ở máy mình, cả hai bên đều xanh trong khi ngoài production vẫn không giao tiếp được vì bên gửi đổi trường `total` thành `amount_cents`!

### Lớp 2 — Cơ chế Consumer-Driven Contract Testing (`Pact`) & `buf breaking`

**Kiểm thử Hợp đồng Hướng Tiêu thụ (Consumer-Driven Contract Testing — CDCT)**, tiêu biểu là công cụ **Pact**, giải quyết bài toán trên mà **không cần dựng hai dịch vụ chạy cùng lúc**:

```text
  [1. CONSUMER CI (BillingSvc)]                     [2. PACT BROKER]          [3. PROVIDER CI (OrderSvc)]
   BillingSvc test với Pact Mock Server               Lưu hợp đồng v1.4           OrderSvc kéo hợp đồng về
   -> Phát tệp pact.json chỉ chứa những     ───────▶  + Ma trận Tương thích  ───▶ Replay request thật lên
      trường Billing thực sự đọc!                     (can-i-deploy?)             OrderSvc Handler + Verify!
   (Không cần chạy OrderSvc thật!)                                                (Không cần chạy BillingSvc!)
```

Quy trình 3 nhịp của Consumer-Driven Contract Testing hoạt động như sau:
1. **Consumer (ví dụ `BillingSvc`) tự định nghĩa kỳ vọng tối thiểu:** Khi chạy unit test của `BillingSvc`, thư viện Pact dựng một máy chủ giả cục bộ lắng nghe lời gọi và xuất ra tệp hợp đồng JSON ghi rõ: *"Khi gửi `GET /orders/ord-42`, tôi chỉ cần status `200`, `id` là chuỗi và `total_cents` là số nguyên — các trường khác như `notes` hay `promo_tag` tôi không đọc."*
2. **Đẩy hợp đồng lên Pact Broker:** Hợp đồng được gắn thẻ phiên bản Git SHA và môi trường đang chạy (`prod`, `staging`).
3. **Provider (`OrderSvc`) tự xác minh độc lập trong CI:** Mỗi khi `OrderSvc` có PR mới, CI tự động kéo toàn bộ hợp đồng từ mọi Consumer (`Billing`, `Fulfillment`, `Mobile`), bắn thẳng các HTTP request đó vào `OrderSvc` thật (gắn DB test/Fake) và đối chiếu phản hồi thực tế. Chỉ cần `OrderSvc` vô tình đổi `total_cents` thành chuỗi `"1500"` hay xóa mất trường đó, CI của `OrderSvc` lập tức báo đỏ trước khi code được phép merge!

Song song với Pact cho REST/JSON, nếu hệ thống dùng **gRPC / Protobuf** hoặc **OpenAPI**, các cổng kiểm tra lược đồ tự động (**Schema Compatibility Gates**) như **`buf breaking`** (so sánh `.proto` nhánh PR với nhánh `main`) và **`openapi-diff`** mang lại mức bảo vệ tương tự với chi phí bảo trì gần như bằng không: tự động từ chối PR nếu phát hiện đổi kiểu wire, xóa trường chưa `reserved`, hay siết chặt ràng buộc yêu cầu đầu vào làm gãy client cũ.

### Lớp 3 — Khi nào Dùng Pact vs Schema Compatibility?

Không nên lạm dụng Pact khi một hệ thống cùng dùng chung **Protobuf / OpenAPI sinh mã từ một kho lược đồ trung tâm** — lúc đó `buf breaking` kết hợp kiểm thử biên đã chặn 90% lỗi cấu trúc giao ước với chi phí vận hành rẻ hơn nhiều. Pact phát huy sức mạnh lớn nhất khi nhiều đội ngũ dùng các công nghệ khác nhau giao tiếp qua JSON linh hoạt và muốn biết chính xác *trường nào thực sự có người dùng* để mạnh dạn dọn dẹp các trường thừa trong API.

---

## 4. Property-Based Testing (`Hypothesis` / `QuickCheck`) & Thuật toán Shrinking

### Lớp 1 — Bài toán & Trực giác thực tế

Kiểm thử dựa trên ví dụ (*Example-Based Testing*) có một điểm mù cố hữu: **bạn chỉ kiểm tra được đúng những trường hợp mà bạn đủ trí tưởng tượng để nghĩ ra trước**. Nếu tác giả viết hàm tính chiết khấu giỏ hàng quên mất trường hợp *hai mã giảm giá có cùng độ ưu tiên*, hoặc danh sách chứa số âm/giá trị 0, thì chính tác giả đó cũng gần như không bao giờ tự viết ví dụ test cho trường hợp mà họ đã quên!

**Kiểm thử Dựa trên Tính chất (Property-Based Testing — PBT)**, khởi nguồn từ *QuickCheck* (Haskell) và phổ biến rộng rãi qua *Hypothesis* (Python), *proptest* (Rust), *fast-check* (TypeScript), lật ngược cách tiếp cận: thay vì tự gõ 3 ví dụ đầu vào/đầu ra, bạn phát biểu các **Bất biến Toán học (Invariants / Properties)** phải đúng với *mọi* đầu vào hợp lệ, rồi để bộ máy tự sinh hàng trăm tới hàng nghìn tổ hợp dữ liệu quái dị tấn công hàm của bạn.

### Lớp 2 — Bốn Mẫu Bất biến Kinh điển & Cơ chế Co nhỏ Phản ví dụ (`Shrinking`)

#### A. Bốn Bất biến Mạnh nhất Trong Thực chiến
1. **Tính Khứ hồi (Round-Trip / Symmetry):** `decode(encode(x)) == x`, `deserialize(serialize(msg)) == msg`, `decompress(compress(buf)) == buf`.
2. **Tính Lũy đẳng (Idempotence):** `normalize(normalize(x)) == normalize(x)`, `apply_dedup(apply_dedup(xs)) == apply_dedup(xs)`.
3. **Kiểm chứng Đối chiếu (Differential Oracle):** So sánh thuật toán mới phức tạp (ví dụ: thuật toán tính giá song song hoặc bộ lọc chỉ mục nhanh) với một thuật toán tham chiếu ngây thơ nhưng chắc chắn đúng: `fast_query(dataset, q) == naive_scan(dataset, q)`.
4. **Kiểm thử Máy trạng thái có Trạng thái (Stateful Model-Based Testing):** Phát sinh ngẫu nhiên một chuỗi thao tác (`deposit(50) -> withdraw(20) -> cancel() -> deposit(10)`) và khẳng định mọi bất biến tài chính (`total_balance >= 0`, tổng tiền vào trừ ra bằng số dư cuối) sau **từng bước** thực thi trên cả hệ thống thật và mô hình đơn giản.

#### B. Giải phẫu Cơ chế `Shrinking` (Co nhỏ Phản ví dụ)

Sức mạnh khiến Hypothesis trở nên thực dụng không chỉ nằm ở việc *tìm ra lỗi*, mà nằm ở khả năng **Shrinking**: biến một đầu vào lỗi ngẫu nhiên xấu xí như `[91, -4, 17, 17, 42, 0, 91]` thành phản ví dụ tối giản nhất `[1, 1]`.

:::concept Cơ chế Shrinking Từng Bước (Delta Deletion + Binary Value Reduction)
Khi bộ sinh ngẫu nhiên tìm thấy đầu vào `X_fail` làm vi phạm bất biến, trình chạy PBT không dừng lại ngay mà kích hoạt vòng lặp thu gọn giữ nguyên tính chất lỗi (`still_fails(candidate) == True`):
1. **Pha 1 — Thu gọn Cấu trúc (Delta Debugging / Binary Chunk Deletion):** Cố gắng xóa từng nửa mảng (rồi từng phần tử đơn lẻ) khỏi `[91, -4, 17, 17, 42, 0, 91]`. Các phần tử nhiễu không góp phần gây lỗi (`91`, `-4`, `42`, `0`, `91`) bị loại bỏ nhanh chóng, chỉ giữ lại đúng lõi kích hoạt lỗi `[17, 17]` (`len = 2`).
2. **Pha 2 — Thu gọn Giá trị (Binary Search Toward Zero):** Với từng số còn lại trong `[17, 17]`, thử giảm giá trị theo phép chia đôi về `0` (nếu dữ liệu dương hoặc đối xứng qua dấu): thử `[8, 8] -> vẫn lỗi`, thử `[4, 4] -> vẫn lỗi`, thử `[2, 2] -> vẫn lỗi`, thử `[1, 1] -> vẫn lỗi`, thử `[0, 0] -> qua (không lỗi!)`.
3. **Kết quả:** In ra đúng phản ví dụ tối giản **`[1, 1]`** — giúp kỹ sư nhìn thấy ngay nguyên nhân là *"hai phần tử dương bằng nhau"* chỉ trong 1 giây đọc màn hình! *(Trong Hypothesis hiện đại, toàn bộ thao tác shrink đều chạy thống nhất trên chuỗi byte lựa chọn ngẫu nhiên nội tại — Conjecture IR — nên hoạt động đồng đều cho cả string, JSON lồng nhau lẫn chuỗi lệnh Stateful).*
:::

Dưới đây là một bài test thực tế bằng Python + `hypothesis` (kèm phần chạy đối chứng độc lập) kiểm tra bất biến cho hàm loại bỏ phần tử trùng liên tiếp nhưng giữ nguyên tổng giá trị duy nhất:

```python
# Yêu cầu cài đặt: pip install hypothesis pytest
from hypothesis import given, strategies as st


def compact_sorted_dedup(xs: list[int]) -> list[int]:
    """Hàm có lỗi biên ẩn: chỉ loại trùng khi x < 0 hoặc x > 10, nhưng giữ lại nếu viết nhầm nhánh else!"""
    if not xs:
        return []
    arr = sorted(xs)
    res = [arr[0]]
    for x in arr[1:]:
        # Lỗi ngầm: điều kiện sai khi phần tử bằng nhau và > 0 nhưng <= 100
        if x != res[-1] or (1 <= x <= 100 and len(res) < 2):
            res.append(x)
    return res


@given(st.lists(st.integers(min_value=-1000, max_value=1000), min_size=0, max_size=40))
def test_compact_dedup_invariants(xs: list[int]) -> None:
    out = compact_sorted_dedup(xs)
    # Bất biến 1: Đầu ra phải không có phần tử trùng lặp
    assert len(out) == len(set(out)), f"Trùng lặp ở đầu ra: {out}"
    # Bất biến 2: Bảo toàn chính xác tập phần tử duy nhất của đầu vào
    assert set(out) == set(xs)
    # Bất biến 3: Đầu ra phải được sắp tăng dần
    assert out == sorted(out)

# Khi chạy `pytest`, Hypothesis sẽ tự tìm mảng lỗi ngẫu nhiên ~15 phần tử
# rồi shrink chính xác về: Falsifying example: test_compact_dedup_invariants(xs=[1, 1])!
```

### Lớp 3 — Trade-offs của Property-Based Testing

PBT cực kỳ mạnh ở tầng thuật toán, bộ phân tích cú pháp, hàm chuẩn hóa, máy trạng thái tài chính và cấu trúc dữ liệu, nhưng không thay thế được toàn bộ test nghiệp vụ cụ thể (vì có những quy tắc kinh doanh là các bảng tra rời rạc như *"Ngày Quốc khánh giảm 15%"* vốn là ví dụ cố định). Ngoài ra, nếu hạt giống ngẫu nhiên chạy khác nhau mỗi lần không lưu **Failure Database** (`.hypothesis/examples`), bộ test có thể bị xem là bất định; vì vậy luôn lưu các phản ví dụ đã tìm thấy bằng `@example(...)` để biến mọi lỗi từng bắt được thành bài test hồi quy vĩnh viễn!

---

## 5. Coverage-Guided Fuzzing & Mutation Testing

### Lớp 1 — Bài toán & Trực giác thực tế

Nếu Property-Based Testing tấn công **tính đúng đắn logic** bằng dữ liệu có cấu trúc, thì **Fuzzing** tấn công **sự ổn định và an toàn biên** của các bộ phân tích cú pháp (JSON, Protobuf, Markdown, ảnh, giao thức mạng) bằng hàng triệu đầu vào biến dị mỗi phút. Mặt khác, làm sao bạn biết bộ kiểm thử hiện tại có thực sự kiểm tra kỹ hay chỉ "chạy lướt qua cho có coverage"? Đó là lúc **Mutation Testing** xuất hiện làm "bài kiểm tra cho chính bộ kiểm thử".

### Lớp 2 — Giải phẫu Greybox Fuzzing (`libFuzzer`/`AFL++`) & Mutation Testing

#### A. Coverage-Guided Greybox Fuzzing
Thay vì bắn byte ngẫu nhiên mù quáng (Black-box Fuzzing — gần như không bao giờ vượt qua nổi câu lệnh `if header == b"MAGIC":`), **Greybox Fuzzing** (`libFuzzer`, `AFL++`, `cargo-fuzz`, `Atheris` cho Python, `go test -fuzz`) chèn các bộ đếm siêu nhẹ vào từng cạnh nhảy (edge) của đồ thị luồng điều khiển (CFG) khi biên dịch:

```text
  [Corpus Đầu vào] ──▶ [Mutator: lật bit, chèn số biên, ghép khối] ──▶ [Hàm Mục tiêu]
         ▲                                                                   │
         │ (Nếu kích hoạt CẠNH MỚI trong Edge Coverage Bitmap!)              ▼
         └────────────────────────── [Giữ lại vào Corpus!]        [Gặp Panic / Crash /
                                                                    Vi phạm Bất biến -> Lưu Artifact!]
```

Cơ chế **Edge Coverage Bitmap** (mảng băm 64 KB trong `AFL++` ghi nhận cặp `(prev_block >> 1) ^ curr_block`) giúp fuzzer tự động "khám phá" từng nhánh `if` lồng nhau như mở từng chốt khóa mà không cần hiểu ngữ nghĩa mã nguồn. Chương trình **OSS-Fuzz** của Google chạy fuzzing liên tục trên hàng nghìn thư viện mã nguồn mở cốt lõi (như `openssl`, `sqlite`, `zlib`, `protobuf`) và đã phát hiện hàng chục nghìn lỗ hổng tràn bộ đệm, ReDoS và lỗi hỏng dữ liệu trước khi tin tặc kịp khai thác.

#### B. Mutation Testing (Kiểm thử Đột biến)
Giả sử một đoạn mã tính điều kiện miễn phí vận chuyển như sau: `if total_cents >= 50000: return 0`. Bạn viết một bài test với `total_cents = 60000` -> `assert fee == 0`. Độ phủ dòng lệnh đạt **100%**! Nhưng thực ra nếu ai đó sửa `>=` thành `>`, trường hợp biên `50000` sẽ sai hoàn toàn mà bài test của bạn không hề hay biết.

**Mutation Testing** (`mutmut` cho Python, `Stryker` cho JS/TS, `PITest` cho Java, `cargo-mutants` cho Rust) tự động tạo ra hàng loạt bản sao lỗi nhỏ gọi là **Mutants**:
- Đổi toán tử so sánh (`>=` $\to$ `>`, `==` $\to$ `!=`).
- Đổi toán tử số học (`+` $\to$ `-`, `*` $\to$ `/`).
- Đảo điều kiện `if` hoặc thay `return x` bằng `return None`.

Sau đó chạy lại bộ test trên từng mutant:
- Nếu ít nhất 1 bài test **THẤT BẠI** $\implies$ Mutant bị **TIÊU DIỆT (Killed)** (bộ test có giá trị!).
- Nếu toàn bộ bộ test **VẪN XANH** $\implies$ Mutant **SỐNG SÓT (Survived)** — vạch trần ngay một điểm mù thiếu kiểm thử biên hoặc thiếu `assert`!

$$\text{Mutation Score} = \frac{\text{Mutants Killed}}{\text{Total Non-Equivalent Mutants}} \times 100\%$$

### Lớp 3 — Cảnh báo Năm 2026 về Bài Test do AI Sinh ra

:::modern2026 AI Test Generation & Kỷ luật Bảo vệ Độ tin cậy Năm 2026 | status=evolved
Trong năm 2026, việc nhờ AI sinh bộ unit test đạt 90%–100% coverage chỉ mất vài chục giây — nhưng đây lại là cái bẫy lớn nếu không có bộ lọc chất lượng:
1. **Bệnh "Test Đồng nhất Ngữ nghĩa" (Tautological AI Tests):** Nếu giao cho AI đọc code triển khai rồi viết test bằng cách *bắt chước lại đúng giả định và mock đúng những gì code đang gọi*, bài test đó sẽ **khẳng định lại luôn cả lỗi của tác giả** và đạt 100% line coverage với **Mutation Score chỉ 30%–45%**!
2. **Giải pháp Kỷ luật Năm 2026:** Đảo ngược quy trình — giao AI triển khai mã dưới ràng buộc của **Contract Tests (Pact / `buf`)**, **Verified Fakes**, **Property-Based Invariants (Hypothesis)** do kỹ sư định nghĩa bất biến trước, và chạy **Mutation Testing** trên các mô-đun cốt lõi (Thanh toán, Phân quyền, Định giá) để đảm bảo mọi điều kiện biên đều thực sự có assertion giữ cửa.
:::

---

## Tóm tắt Chương 4 & Bước chuyển sang Chương 5

Một chiến lược kiểm thử vững chắc đặt trọng tâm vào **Test Trophy & Hermeticity**, thay **Over-Mocking** bằng **Verified Fakes**, khóa biên dịch vụ bằng **Contract Testing (`Pact`/`buf`)**, truy quét lỗi ẩn bằng **Property-Based Shrinking** và **Greybox Fuzzing**, rồi kiểm định lại chính bộ test qua **Mutation Testing**. Nhưng một hệ thống hoàn hảo lúc mới viết vẫn sẽ liên tục biến đổi hàng tuần: thay tên cột cơ sở dữ liệu khi đang có lưu lượng trực tiếp, nâng cấp thư viện dính xung đột phiên bản kim cương, hay gộp hàng chục PR mỗi ngày vào nhánh chính. Chương 5 sẽ trang bị trọn bộ kỹ nghệ **Tái cấu trúc An toàn, Quản lý Phụ thuộc & Đường ống CI/CD Không Gián đoạn**.
