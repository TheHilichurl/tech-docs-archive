# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

## 1. Mô hình Liên kết Tên (Name Binding) & Tính Bất biến

Khác với C, C++ hay Rust — nơi biến (variable) là một vùng nhớ tĩnh có địa chỉ và kích thước cố định trên stack — Python áp dụng mô hình **liên kết tên (name binding)**. Mọi định danh chỉ là một nhãn (name) lưu trong không gian tên (namespace, thường là `dict` hoặc mảng cục bộ `fastlocals`) trỏ tới một thực thể đối tượng `PyObject` nằm trên heap. Phép gán `x = expr` không sao chép giá trị vào ô nhớ `x`; nó tăng bộ đếm tham chiếu (reference count) của đối tượng kết quả và liên kết tên `x` vào con trỏ đối tượng đó.

Vì vậy, Python phân biệt rạch ròi giữa **đồng nhất thực thể (`is`)** — so sánh trực tiếp địa chỉ con trỏ `id(a) == id(b)` trong $O(1)$ — và **tương đương giá trị (`==`)** — gọi phương thức đặc biệt `__eq__`. Tính **bất biến (immutability)** thuộc về kiểu đối tượng chứ không thuộc về biến (Python không có từ khóa `const` hay `val` ở tầng runtime; `typing.Final` chỉ có hiệu lực cho công cụ kiểm tra kiểu tĩnh). Khi thực hiện `s += "x"` trên `str` (bất biến), CPython cấp phát một đối tượng `str` mới (trừ trường hợp tối ưu cục bộ khi `refcnt == 1`) và gắn lại tên `s`; ngược lại, `lst += [4]` gọi `__iadd__` biến đổi trực tiếp mảng nội bộ của `list` mà giữ nguyên `id(lst)`.

CPython áp dụng bộ đệm **Small Integer Caching** (mặc định giữ sẵn các `PyLongObject` từ $-5$ đến $256$) và **String Interning** cho các định danh/chuỗi hằng ngắn. Tuy nhiên, dựa vào `is` để so sánh số nguyên hoặc chuỗi là lỗi thiết kế nghiêm trọng vì hành vi cache phụ thuộc vào phiên bản runtime và cơ chế gộp hằng số (constant folding) của trình biên dịch bytecode; quy chuẩn duy nhất cho `is` là so sánh với singleton như `None`, `True`, `False` hoặc sentinel object tự định nghĩa (`_MISSING = object()`).

## 2. Hệ Kiểu Nguyên thủy, Chuỗi & Giao thức Buffer

Python có hệ kiểu **động (dynamically typed)** và **mạnh (strongly typed)**: kiểu gắn với đối tượng trên heap chứ không gắn với biến, và runtime từ chối ép kiểu ngầm gây mơ hồ (ví dụ `"3" + 4` ném `TypeError`). Toàn bộ giá trị nguyên thủy đều là đối tượng hạng nhất (first-class objects) kế thừa từ `object`:

- **`int` (Số nguyên độ chính xác tùy ý)**: Không có giới hạn 64-bit hay tràn số (integer overflow). CPython biểu diễn số nguyên bằng mảng các chữ số cơ số $2^{30}$ (`digit` 32-bit, dùng 30 bit trên nền tảng 64-bit). Phép chia `/` luôn trả về `float` (IEEE 754 binary64), phép chia nguyên `//` làm tròn về $-\infty$ (floor division), và phép chia dư `%` luôn cùng dấu với số chia (khác C/Java dùng truncated division): `-7 // 3 == -3` và `-7 % 3 == 2`.
- **`bool`**: Là lớp con trực tiếp của `int` (`issubclass(bool, int) is True`), với `True == 1` và `False == 0`. Hệ quả là `True + True == 2` và `hash(True) == hash(1)`, khiến `{1: "a", True: "b"}` chỉ còn 1 phần tử `{1: "b"}`.
- **`float` & `complex`**: `float` bọc trực tiếp kiểu `double` 64-bit của C (`NaN != NaN` theo chuẩn IEEE 754); số học tài chính chính xác dùng `decimal.Decimal`, số hữu tỉ dùng `fractions.Fraction`.
- **`str` vs `bytes` / `bytearray` / `memoryview`**: Từ PEP 393, `str` là chuỗi mã điểm Unicode (code points) bất biến sử dụng **Flexible String Representation** — tự động chọn độ rộng 1 byte (Latin-1/ASCII), 2 byte (UCS-2) hoặc 4 byte (UCS-4) tùy mã điểm lớn nhất trong chuỗi, giúp truy cập `s[i]` đạt $O(1)$ thay vì $O(n)$ như UTF-8. Dữ liệu nhị phân thô dùng `bytes` (bất biến) hoặc `bytearray` (khả biến). Để thao tác slice trên vùng nhớ nhị phân lớn mà không sao chép byte (**zero-copy**), Python cung cấp `memoryview` xây trên **C Buffer Protocol**.

```python
from array import array

# Zero-copy slicing trên vùng nhớ nhị phân bằng memoryview
raw = bytearray(b"\x01\x02\x03\x04\x05\x06\x07\x08")
mv = memoryview(raw)
header, payload = mv[:2], mv[2:]        # Không cấp phát buffer mới
payload[0] = 0xFF                        # Biến đổi trực tiếp raw[2]
as_uint16 = mv.cast("H")                 # Diễn giải lại kiểu C uint16_t không copy

# Toán tử Walrus (:=) gán và đánh giá trong cùng biểu thức (PEP 572)
def read_chunks(buf: memoryview, size: int) -> list[int]:
    offset = 0
    checksums: list[int] = []
    while len(chunk := buf[offset : offset + size]) > 0:
        checksums.append(sum(chunk))
        offset += size
    return checksums

# Numeric literals hỗ trợ dấu gạch dưới và tiền tố nhị phân/bát phân/thập lục phân
MASK = 0b1111_0000_1010_0101
HEX_ADDR = 0x7FFF_FFFF_E000
print(hex(raw[2]), list(as_uint16), read_chunks(mv, 4))
```

Cú pháp cắt lát `seq[start:stop:step]` được trình biên dịch hạ tầng biên dịch thành việc khởi tạo đối tượng `slice(start, stop, step)` và chuyển cho phương thức `__getitem__`. Với `list`, `tuple`, `str` và `bytes`, thao tác slice tạo bản sao nông (shallow copy) tốn $O(k)$ bộ nhớ và thời gian theo độ dài lát cắt $k$; chỉ `memoryview` và các mảng NumPy/Arrow thực hiện zero-copy view.

## 3. Cấu trúc Dữ liệu Tập hợp & Cơ chế Băm (Collections & Hashing)

Bốn cấu trúc tập hợp cốt lõi của Python được tối ưu sâu bằng C trong CPython và chi phối trực tiếp độ phức tạp thuật toán:

| Cấu trúc | Khả biến | Thứ tự | Cài đặt CPython nội tại | Chi phí trung bình |
| :--- | :--- | :--- | :--- | :--- |
| `list` | Có | Bảo toàn | Mảng động các con trỏ `PyObject**` (cấp phát dư ~12.5%) | `append`/index $O(1)$, `insert(0)` $O(n)$ |
| `tuple` | Không | Bảo toàn | `PyVarObject` cấp phát liền khối (inline pointer array) | Index $O(1)$, nhẹ hơn `list`, hashable nếu phần tử hashable |
| `dict` | Có | Thứ tự chèn (3.7+) | Bảng băm nén (Compact Hash Table) 2 mảng: indices + entries | Tra cứu/chèn/xóa $O(1)$ kỳ vọng |
| `set` / `frozenset` | Có / Không | Không | Bảng băm địa chỉ mở (open addressing) với linear + perturbation probe | Kiểm tra `in`, giao `&`, hợp `\|`, hiệu `-` $O(1)$/$O(n)$ |

Mọi khóa của `dict` và phần tử của `set` bắt buộc thỏa mãn giao thức **Hashable**: có `__hash__` bất biến suốt vòng đời đối tượng và thỏa mãn bất biến toán học `a == b` suy ra `hash(a) == hash(b)`. CPython 3.3+ bật ngẫu nhiên hóa hàm băm SipHash-1-3 (`PYTHONHASHSEED`) theo từng tiến trình để ngăn tấn công Hash-Flooding DoS khiến tra cứu `dict` suy thoái về $O(n^2)$.

Phép mở gói mở rộng (**Extended Iterable Unpacking**, PEP 3132) và gộp từ điển (`|`, `|=`, PEP 584) giúp biểu đạt chuyển đổi dữ liệu cô đọng mà không tạo biến tạm thừa:

```python
# Extended unpacking (PEP 3132) & dict merge operator (PEP 584)
records = ("HEAD", 10, 20, 30, "TAIL")
head, *middle, tail = records            # middle là list [10, 20, 30]

defaults = {"timeout": 5.0, "retries": 3, "tls": True}
overrides = {"timeout": 1.5, "pool_size": 16}
merged = defaults | overrides            # Tạo dict mới, khóa bên phải thắng

# Dict/Set/List comprehensions & Generator expressions
squares_map = {n: n * n for n in range(10) if n & 1}
unique_mods = {n % 4 for n in range(20)}
lazy_sum = sum(x * x for x in range(1_000_000))  # O(1) RAM, không tạo list trung gian
```

Lưu ý chi tiết biên dịch quan trọng ở Python 3.12+ (PEP 709 — **Inlined Comprehensions**): trước 3.12, mỗi list/dict/set comprehension tạo một hàm ẩn danh và frame thực thi riêng trên call stack; từ 3.12 trở đi, CPython nội tuyến (inline) bytecode của comprehension thẳng vào frame hiện hành (vẫn giữ phạm vi cục bộ cô lập cho biến lặp), giúp tăng tốc thực thi tới $2\times$ cho các vòng lặp ngắn.

## 4. Điều khiển Luồng & Khớp Mẫu Cấu trúc (Structural Pattern Matching)

Ngoài `if/elif/else`, biểu thức ba ngôi `a if cond else b`, phép so sánh nối chuỗi `0 <= x < limit` (chỉ đánh giá `x` đúng một lần) và mệnh đề `else` trên vòng lặp `for`/`while` (chỉ chạy khi vòng lặp kết thúc tự nhiên mà không gặp `break`), bước ngoặt cú pháp lớn nhất của Python hiện đại là **Structural Pattern Matching** (`match`/`case`, PEP 634–636).

`match`/`case` hoàn toàn không phải câu lệnh `switch` của C (dựa trên bảng nhảy số nguyên hằng số). Nó là bộ khớp cấu trúc đệ quy kiểm tra đồng thời hình dạng (shape), kiểu động (`isinstance`), độ dài chuỗi, khóa ánh xạ và trích xuất ràng buộc biến cục bộ. Cả `match` và `case` đều là **từ khóa mềm (soft keywords)** do trình phân tích cú pháp PEG (PEP 617) xử lý theo ngữ cảnh, nên tên biến `match = re.search(...)` vẫn hợp lệ hoàn toàn.

```python
from dataclasses import dataclass

@dataclass(slots=True)
class HttpRequest:
    method: str
    path: list[str]
    headers: dict[str, str]
    body: bytes = b""

def route_request(req: HttpRequest | dict[str, object]) -> tuple[int, str]:
    match req:
        # Class pattern kết hợp sequence pattern (*rest) và mapping pattern (**_)
        # Mapping pattern mặc định bỏ qua khóa dư thừa; sequence pattern khớp chính xác độ dài
        case HttpRequest(
            method="GET" | "HEAD" as verb,
            path=["api", "v2", "users", user_id, *subpath],
            headers={"authorization": token},
        ) if token.startswith("Bearer ") and user_id.isdigit():
            return 200, f"{verb} user={int(user_id)} sub={subpath}"

        case HttpRequest(method="POST", path=["api", "v2", "events"], body=payload) if len(payload) > 0:
            return 202, f"accepted {len(payload)} bytes"

        # Mapping pattern trực tiếp trên dict JSON giải mã
        case {"type": "ping", "seq": int(seq_no)}:
            return 200, f"pong:{seq_no}"

        # Wildcard '_' không liên kết biến và là mẫu bất khả bác bỏ (irrefutable)
        case _:
            return 404, "not_found"
```

Hai quy tắc ngữ nghĩa rất dễ gây bẫy khi viết `match`/`case`:
1. **Tên đơn lẻ không có dấu chấm luôn là Capture Pattern**: `case STATUS_OK:` sẽ bắt mọi giá trị và ghi đè biến cục bộ `STATUS_OK` thay vì so sánh bằng! Để so sánh với hằng số, bắt buộc truy cập qua thuộc tính có dấu chấm (Value Pattern), ví dụ `case HttpStatus.OK:`.
2. **Thứ tự đánh giá Guard**: Biến trong mẫu được liên kết *trước* khi đánh giá mệnh đề `if <guard>`. Nếu guard trả về `False`, nhánh thất bại nhưng các biến đã bắt có thể vẫn tồn tại trong phạm vi hàm (Python không tạo scope riêng cho mỗi nhánh `case`).

## 5. Hàm, Closure, Tham số Nghiêm ngặt & Generics PEP 695/696

Hàm trong Python là đối tượng `PyFunctionObject` được tạo tại thời điểm thực thi câu lệnh `def`. Để thiết kế API bền vững không bị rò rỉ tên tham số nội bộ ra caller, Python hỗ trợ dấu `/` (PEP 570 — mọi tham số bên trái chỉ nhận theo vị trí, **positional-only**) và dấu `*` (PEP 3102 — mọi tham số bên phải chỉ nhận theo từ khóa, **keyword-only**).

Phân giải tên tuân theo quy tắc **LEGB** (Local → Enclosing → Global → Built-in), trong đó phạm vi biến được trình biên dịch bytecode xác định **tĩnh tại thời điểm biên dịch hàm** (lexical scoping). Bất kỳ phép gán nào cho tên `x` trong thân hàm đều khiến `x` bị coi là biến cục bộ (`LOAD_FAST`) cho toàn bộ hàm — trừ khi khai báo tường minh `global x` hoặc `nonlocal x`. Các biến bị hàm con bắt giữ (captured) từ hàm bao ngoài không được sao chép giá trị mà được bọc trong một đối tượng hộp **`PyCellObject`** (`__closure__`), dẫn đến hiện tượng **late binding** (các lambda tạo trong vòng lặp dùng chung một cell).

Từ **Python 3.12 (PEP 695)** và **Python 3.13 (PEP 696 — mặc định cho tham số kiểu)**, cú pháp Generics đã loại bỏ hoàn toàn mã mẫu rườm rà `T = TypeVar("T")` ở cấp module, đưa danh sách tham số kiểu `[T, **P, *Ts]` trực tiếp vào khai báo `def`, `class` và từ khóa mềm `type`:

```python
from collections.abc import Callable, Iterable

# PEP 695 Type Alias với tham số kiểu & PEP 696 Type Parameter Defaults (3.13+)
type Result[T, E = ValueError] = tuple[T, None] | tuple[None, E]

# Hàm generic với positional-only (/), keyword-only (*), ParamSpec (**P)
def retry[T, **P](
    fn: Callable[P, T],
    /,
    *,
    attempts: int = 3,
) -> Callable[P, Result[T, Exception]]:
    def wrapper(*args: P.args, **kwargs: P.kwargs) -> Result[T, Exception]:
        last_err: Exception | None = None
        for _ in range(attempts):
            try:
                return fn(*args, **kwargs), None
            except Exception as exc:
                last_err = exc
        assert last_err is not None
        return None, last_err
    return wrapper

class RingBuffer[T = bytes]:
    def __init__(self, capacity: int, seed: Iterable[T] = ()) -> None:
        self._cap = capacity
        self._buf: list[T] = list(seed)[-capacity:]

    def push(self, item: T) -> None:
        if len(self._buf) == self._cap:
            self._buf.pop(0)
        self._buf.append(item)
```

:::concept Hệ Kiểu Dần Dần (Gradual Typing), PEP 695 & Đánh giá Trì hoãn PEP 649/749
Trình thông dịch CPython **không bao giờ kiểm tra kiểu tĩnh (type checking) tại runtime** dựa trên type annotations. Các chú thích kiểu như `x: int` hay `def f[T](a: T) -> list[T]` chỉ được lưu dưới dạng metadata để các công cụ phân tích tĩnh bên ngoài (`pyright`/`basedpyright`, `mypy`, `ty`, `pyrefly`) kiểm chứng trước khi chạy, hoặc để thư viện phản xạ runtime như `pydantic`, `fastapi`, `beartype` tự đọc qua `annotationlib.get_annotations()`.

Về mặt biên dịch bytecode, cú pháp `type Alias[T] = ...` và danh sách `[T]` của PEP 695 không tạo ra đối tượng kiểu ngay lập tức mà biên dịch thành đối tượng `typing.TypeAliasType` kèm một hàm đánh giá trì hoãn (lazy thunk). Nhờ vậy, các khai báo kiểu đệ quy (ví dụ `type Json = None | bool | int | float | str | list[Json] | dict[str, Json]`) và tham chiếu xuôi (forward references) hoạt động tự nhiên mà không cần bọc chuỗi `"Json"` hay dùng `from __future__ import annotations`.

Đặc biệt, **Python 3.14 (PEP 649 & PEP 749)** chính thức thay thế cơ chế đánh giá chú thích kiểu ngay lúc định nghĩa hàm/lớp bằng **hàm `__annotate__(format)` đánh giá trì hoãn (deferred evaluation)**: trình biên dịch chỉ tạo một code object nhẹ và chỉ thực thi biểu thức kiểu khi có người gọi đọc `__annotations__` hoặc `annotationlib.get_annotations(obj, format=Format.VALUE | Format.FORWARDREF | Format.STRING)`. Cơ chế này vừa xóa bỏ chi phí import-time của các type hint phức tạp, vừa chấm dứt xung đột kinh niên giữa chuỗi hóa PEP 563 và introspection runtime của Pydantic/SQLAlchemy.
:::
