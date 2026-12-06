# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

## 1. Giao thức Descriptor — Xương sống của Mô hình Đối tượng Python

Nếu phải chọn một cơ chế duy nhất giải thích cách hầu như toàn bộ lập trình hướng đối tượng của Python vận hành — từ phương thức gắn kết (bound method), `@property`, `@classmethod`, `@staticmethod` cho tới `__slots__` và ORM field — đó chính là **Giao thức Descriptor (Descriptor Protocol)**.

Một descriptor đơn giản là bất kỳ đối tượng nào gắn trên **lớp (class)** có cài đặt ít nhất một trong ba phương thức đặc biệt: `__get__(self, obj, objtype=None)`, `__set__(self, obj, value)`, hoặc `__delete__(self, obj)`. Từ Python 3.6 (PEP 487), giao thức bổ sung thêm hook `__set_name__(self, owner, name)` được `type.__new__` tự động gọi khi khởi tạo lớp để descriptor biết tên thuộc tính mà nó được gán mà không cần lập trình viên lặp lại chuỗi tên thủ công.

Descriptor được chia thành hai nhóm với mức độ ưu tiên tra cứu hoàn toàn khác nhau:
- **Data Descriptor**: Cài đặt `__set__` hoặc `__delete__` (có thể kèm `__get__`), ví dụ `@property` hoặc `member_descriptor` của `__slots__`. Data descriptor **luôn thắng** từ điển thuộc tính cá nhân `instance.__dict__`.
- **Non-data Descriptor**: Chỉ cài đặt `__get__`, ví dụ mọi đối tượng hàm (`PyFunctionObject`), `@classmethod`, `@staticmethod` và `functools.cached_property`. Non-data descriptor có độ ưu tiên **thấp hơn** `instance.__dict__` — đây chính là lý do `cached_property` hoạt động: lần đầu truy cập gọi `__get__`, tính giá trị và ghi thẳng vào `instance.__dict__[name]`; mọi lần truy cập sau tìm thấy trực tiếp trong `instance.__dict__` và bỏ qua hoàn toàn descriptor với tốc độ $O(1)$.

```python
from typing import Any, overload

class BoundedInt:
    """Data descriptor kiểm tra biên số nguyên & lưu vào slot riêng trên instance."""
    __slots__ = ("min_val", "max_val", "storage_name")

    def __init__(self, min_val: int, max_val: int) -> None:
        self.min_val = min_val
        self.max_val = max_val
        self.storage_name = ""

    def __set_name__(self, owner: type[Any], name: str) -> None:
        self.storage_name = f"_{name}"

    @overload
    def __get__(self, obj: None, objtype: type[Any]) -> "BoundedInt": ...
    @overload
    def __get__(self, obj: Any, objtype: type[Any] | None = None) -> int: ...

    def __get__(self, obj: Any, objtype: type[Any] | None = None) -> "BoundedInt | int":
        if obj is None:
            return self  # Truy cập trên lớp (Config.port) trả về chính descriptor
        return getattr(obj, self.storage_name)

    def __set__(self, obj: Any, value: int) -> None:
        if not (self.min_val <= value <= self.max_val):
            raise ValueError(f"{self.storage_name[1:]}={value} ngoài [{self.min_val}, {self.max_val}]")
        setattr(obj, self.storage_name, value)

class ServerConfig:
    __slots__ = ("_port", "_workers")
    port = BoundedInt(1, 65535)
    workers = BoundedInt(1, 256)

    def __init__(self, port: int, workers: int = 4) -> None:
        self.port = port
        self.workers = workers
```

Mọi hàm viết bằng `def` đều là một non-data descriptor. Khi bạn viết `obj.method(x)`, CPython tra cứu `method` trên lớp `type(obj)`, thấy nó có `__get__`, liền gọi `func.__get__(obj, type(obj))` để sinh một đối tượng `PyMethodObject` gắn sẵn `self = obj` (nhờ tối ưu `LOAD_METHOD` + `CALL` trong CPython 3.11+, lời gọi phương thức trực tiếp bỏ qua việc cấp phát tạm `PyMethodObject` trên heap).

:::concept Thứ tự Tra cứu Thuộc tính (`object.__getattribute__`) trong CPython
Khi biểu thức `obj.attr` thực thi, CPython gọi hàm C `_PyObject_GenericGetAttrWithDict` theo chuỗi ưu tiên bất biến sau (không có ngoại lệ trừ khi lớp ghi đè `__getattribute__`):

1. **Duyệt chuỗi kế thừa MRO của lớp (`type(obj).__mro__`)** để tìm `attr` trong bảng băm kiểu (có tăng tốc qua Type Attribute Cache toàn cục và inline cache PEP 659). Nếu tìm thấy đối tượng `descr` là **Data Descriptor** (có `tp_descr_set != NULL`), lập tức gọi `descr.__get__(obj, type(obj))` và trả kết quả — **không bao giờ kiểm tra `obj.__dict__`**.
2. **Kiểm tra từ điển thực thể `obj.__dict__`** (nếu kiểu hỗ trợ `__dict__`). Nếu tồn tại khóa `attr`, trả trực tiếp giá trị. Đây là điểm khiến việc gán `obj.method = custom_fn` có thể che khuất phương thức lớp (vì hàm là non-data descriptor), nhưng gán vào `obj.__dict__["prop"]` không thể qua mặt `@property` (vì `property` là data descriptor).
3. **Quay lại kết quả `descr` tìm thấy ở Bước 1**: nếu `descr` là **Non-data Descriptor** (`tp_descr_get != NULL`), gọi `descr.__get__(obj, type(obj))`; nếu là thuộc tính lớp thông thường, trả thẳng `descr`.
4. **Dự phòng `__getattr__(self, name)`**: chỉ được gọi nếu cả 3 bước trên thất bại; nếu lớp cũng không cài `__getattr__`, ném `AttributeError`.

Riêng các phương thức đặc biệt (dunder methods như `__len__`, `__add__`, `__enter__`) dùng cơ chế **Special Method Lookup**: trình thông dịch tra cứu trực tiếp trên **kiểu (`type(obj)`)** thông qua các khe con trỏ hàm C (type slots như `sq_length`, `nb_add`) và bỏ qua hoàn toàn `obj.__dict__`, nhằm ngăn chặn sự không nhất quán khi gán đè `obj.__len__ = ...` trên một thực thể đơn lẻ.
:::

## 2. Đường ống Khởi tạo Lớp, Metaclass & C3 Linearization

Trong Python, lớp cũng là đối tượng — là thực thể của lớp cha kiểu (metaclass), mặc định là `type`. Toàn bộ câu lệnh `class Child(Base, metaclass=Meta, flag=True): ...` là cú pháp rút gọn cho đường ống 4 bước tại runtime:
1. Xác định metaclass thích hợp nhất (most derived metaclass giữa `Meta` và metaclass của các lớp cha; nếu xung đột thứ bậc sẽ ném `TypeError: metaclass conflict`).
2. Gọi `namespace = Meta.__prepare__("Child", (Base,), flag=True)` để tạo mapping chứa thân lớp (mặc định là `dict` bảo toàn thứ tự khai báo).
3. Thực thi thân lớp với `namespace` làm cục bộ (`exec(body, globals, namespace)`).
4. Gọi `Meta("Child", (Base,), namespace, flag=True)`, kích hoạt `Meta.__new__` (nơi gọi `__set_name__` trên các descriptor và gọi `Base.__init_subclass__(cls, flag=True)`), rồi `Meta.__init__`.

Trong Python hiện đại (3.6–3.14), **90% trường hợp từng phải viết Metaclass nặng nề nay nên thay bằng `__init_subclass__` (PEP 487) hoặc Class Decorator**. Chỉ dùng Metaclass thực thụ khi cần can thiệp vào `namespace` trước khi thân lớp chạy (`__prepare__`), thay đổi hành vi toán tử trên chính lớp (ví dụ `Enum` cho phép `Color["RED"]`), hoặc kiểm soát quá trình khởi tạo thực thể qua `Meta.__call__`.

Khi đa kế thừa (multiple inheritance), Python tính **Thứ tự Phân giải Phương thức (MRO — Method Resolution Order)** bằng thuật toán **C3 Linearization** đảm bảo tính đơn điệu (monotonicity) và thứ tự ưu tiên cục bộ (local precedence order). Mọi lời gọi `super()` không gọi "lớp cha trực tiếp", mà ủy quyền tới **lớp kế tiếp trong danh sách `type(self).__mro__`** (cooperative multiple inheritance).

## 3. Dataclasses, Structural Subtyping (`Protocol`) & Template Strings (3.14)

Để tránh lặp lại mã khởi tạo `__init__`, `__repr__`, `__eq__`, `__hash__` mà vẫn kiểm soát sát bố cục bộ nhớ, Python tiêu chuẩn hóa `@dataclass` (PEP 557). Trên hệ thống sản xuất năm 2026, ba cờ bắt buộc cần cân nhắc mỗi khi khai báo dataclass là:
- `slots=True` (3.10+): Sinh lớp có `__slots__`, loại bỏ hoàn toàn bảng băm `__dict__` trên mỗi thực thể, giảm 40–60% RAM và tăng tốc truy cập thuộc tính.
- `frozen=True`: Tạo lớp bất biến giả lập (biến đổi gán thuộc tính thành `FrozenInstanceError`) và tự động sinh `__hash__` để dùng làm khóa `dict`/`set`.
- `kw_only=True` (3.10+): Ép truyền tham số bằng từ khóa, triệt tiêu lỗi đảo nhầm thứ tự trường khi tái cấu trúc.

Đồng thời, Python 3.13 bổ sung hàm chuẩn `copy.replace(obj, **changes)` cùng giao thức `__replace__` (tự sinh trên `dataclass`, `NamedTuple`, `datetime`), chuẩn hóa thao tác cập nhật bất biến (functional update).

Về trừu tượng hóa giao diện, thay vì ép kế thừa danh nghĩa (nominal subtyping) qua `abc.ABC`, Python 3.8–3.14 đề cao **Structural Subtyping** bằng `typing.Protocol` (PEP 544 — "static duck typing"): bất kỳ lớp nào có đủ chữ ký phương thức đều tự động thỏa mãn `Protocol` mà không cần kế thừa tường minh.

```python
from copy import replace
from dataclasses import dataclass, field
from typing import Protocol, runtime_checkable
from string.templatelib import Template, Interpolation  # Python 3.14 PEP 750

@runtime_checkable
class Serializer(Protocol):
    def dumps(self, payload: dict[str, object]) -> bytes: ...

@dataclass(frozen=True, slots=True, kw_only=True)
class MetricEvent:
    service: str
    latency_ms: float
    tags: tuple[str, ...] = field(default_factory=tuple)

e1 = MetricEvent(service="auth", latency_ms=4.2, tags=("prod",))
e2 = replace(e1, latency_ms=3.8)  # Python 3.13+ copy.replace chuẩn hóa

# Python 3.14 PEP 750: Template Strings (t-strings) ngăn SQL/HTML injection ở tầng cú pháp
def safe_sql(tmpl: Template) -> tuple[str, list[object]]:
    sql_parts: list[str] = []
    params: list[object] = []
    for item in tmpl:
        if isinstance(item, Interpolation):
            sql_parts.append("?")
            params.append(item.value)
        else:
            sql_parts.append(item)
    return "".join(sql_parts), params

user_input = "alice' OR '1'='1"
query, bound = safe_sql(t"SELECT id FROM users WHERE name = {user_input}")
# query == "SELECT id FROM users WHERE name = ?", bound == ["alice' OR '1'='1"]
```

Điểm đột phá cú pháp của **Python 3.14 (PEP 750)** là **Template Strings (`t"..."`)**: có cú pháp y hệt f-string (đã được nới lỏng hoàn toàn ở Python 3.12 qua PEP 701 cho phép lồng ngoặc kép, backslash và comment bên trong `{...}`), nhưng thay vì nối thành `str` ngay lập tức, `t"..."` trả về đối tượng `Template` tách bạch mảng chuỗi tĩnh (`strings`) và danh sách biểu thức nội suy (`interpolations`). Nhờ vậy, thư viện SQL, HTML, shell hay logging có thể tự động thoát ký tự (escaping) hoặc tham số hóa an toàn ngay tại biên gọi hàm.

## 4. Generator, Giao thức Coroutine & Context Managers

Một hàm chứa từ khóa `yield` không thực thi thân hàm khi được gọi; nó trả về ngay một **Generator Object** (`PyGenObject`) đóng gói một khung ngăn xếp (execution frame) tạm dừng được trên heap. Mỗi lệnh `next(g)` khôi phục khung thực thi đó, chạy tới `yield` kế tiếp rồi đình chỉ lại — giữ nguyên toàn bộ biến cục bộ và con trỏ lệnh bytecode `lasti`. Đây là nền tảng vừa cho xử lý luồng dữ liệu lười (lazy pipelines) tốn $O(1)$ RAM, vừa cho toàn bộ hệ sinh thái bất đồng bộ `asyncio` (xây trên cặp giao thức `send(value)`, `throw(exc)`, `close()` và lệnh ủy quyền `yield from` của PEP 380).

Quản lý tài nguyên xác định (deterministic resource cleanup — tương đương RAII trong C++/Rust nhưng tường minh ở điểm gọi) được chuẩn hóa bằng **Context Manager Protocol** (`__enter__` / `__exit__`). Giao thức bảo đảm `__exit__(exc_type, exc_val, exc_tb)` luôn chạy kể cả khi thân `with` ném ngoại lệ; nếu `__exit__` trả về giá trị truthy, ngoại lệ được nuốt có chủ đích. Khi cần quản lý số lượng tài nguyên động (ví dụ mở $N$ tệp hoặc khóa không biết trước số lượng), `contextlib.ExitStack` và `AsyncExitStack` cho phép xếp chồng context manager theo thứ tự LIFO sạch sẽ mà không cần lồng `with` thụt lề sâu.

```python
from collections.abc import Callable, Generator, Iterator
from contextlib import ExitStack, contextmanager
from functools import wraps
from time import perf_counter_ns
from typing import ParamSpec, TypeVar

P = ParamSpec("P")
R = TypeVar("R")

# Decorator bảo toàn metadata (__name__, __doc__, __wrapped__, __annotations__)
def trace_ns(label: str) -> Callable[[Callable[P, R]], Callable[P, R]]:
    def decorator(fn: Callable[P, R]) -> Callable[P, R]:
        @wraps(fn)
        def wrapper(*args: P.args, **kwargs: P.kwargs) -> R:
            t0 = perf_counter_ns()
            try:
                return fn(*args, **kwargs)
            finally:
                dt_us = (perf_counter_ns() - t0) / 1_000
                print(f"[{label}] {fn.__name__}: {dt_us:.1f} us")
        return wrapper
    return decorator

# Context manager viết bằng generator + yield: ngắn gọn, an toàn trước ngoại lệ
@contextmanager
def scoped_resource(name: str) -> Iterator[str]:
    print(f"acquire:{name}")
    try:
        yield f"handle:{name}"
    finally:
        print(f"release:{name}")

# Generator pipeline 2 chiều (coroutine cổ điển / streaming accumulator)
def running_ema(alpha: float) -> Generator[float, float, None]:
    val = yield 0.0
    ema = val
    while True:
        val = yield ema
        ema = alpha * val + (1.0 - alpha) * ema

with ExitStack() as stack:
    handles = [stack.enter_context(scoped_resource(f"db{i}")) for i in range(2)]
    ema = running_ema(0.25)
    next(ema)  # Prime generator tới yield đầu tiên
    print(handles, ema.send(10.0), ema.send(14.0))
```

Cuối cùng, **Decorator** (`@dec`) chỉ là cú pháp nạp lại tên ngay sau `def` hoặc `class`: `fn = dec(fn)`. Điểm cốt tử trong kỹ thuật sản xuất là luôn gắn `@functools.wraps(fn)` cho hàm bọc — nếu thiếu, mọi công cụ introspection (`inspect.signature`, `pickle`, `pytest`, framework routing) sẽ nhận nhầm tên hàm `wrapper` và đánh mất thuộc tính `__wrapped__` dẫn tới hỏng toàn bộ chuỗi phản xạ và kiểm thử.
