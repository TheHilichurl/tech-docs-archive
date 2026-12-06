# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

## 1. Kiến trúc Ngoại lệ Zero-Cost, Exception Chaining & `except*`

Triết lý xử lý lỗi của Python là **EAFP** (*Easier to Ask for Forgiveness than Permission*) thay vì **LBYL** (*Look Before You Leap*). Trong CPython 3.11–3.14, triết lý này được hậu thuẫn trực tiếp ở tầng máy ảo bởi kiến trúc **Zero-Cost Exception Handling**: trình biên dịch không còn phát sinh các lệnh bytecode `SETUP_FINALLY` / `POP_BLOCK` khi bước vào hoặc rời khối `try`. Thay vào đó, mọi ánh xạ từ khoảng địa chỉ bytecode `[start, end)` sang địa chỉ nhánh `except`/`finally` được nén thành bảng tĩnh **`co_exceptiontable`** (tương tự bảng `.eh_frame` của C++ Itanium ABI). Kết quả là khối `try` khi không ném lỗi có chi phí thực thi đúng bằng **0 chu kỳ lệnh**; chi phí chỉ phát sinh khi thực sự có ngoại lệ được ném và bộ giải ngăn xếp (unwinder) tra cứu `co_exceptiontable` + cấp phát đối tượng `PyTracebackObject`.

Phân cấp ngoại lệ tách biệt dứt khoát giữa `BaseException` (gồm các tín hiệu kiểm soát luồng sống còn: `SystemExit`, `KeyboardInterrupt`, `GeneratorExit`, `asyncio.CancelledError`) và `Exception` (lỗi ứng dụng). Bắt trơ `except:` hoặc `except BaseException:` mà không ném lại là lỗi kiến trúc nghiêm trọng vì nó chặn đứng cả `Ctrl+C` lẫn lệnh hủy tác vụ có cấu trúc của `asyncio`.

Ba năng lực xử lý lỗi hiện đại bắt buộc thành thạo ở Python 3.11–3.14:
1. **Chuỗi ngoại lệ tường minh (`raise ... from ...`)**: Phân biệt `__cause__` (nguyên nhân trực tiếp khi chuyển đổi tầng trừu tượng bằng `raise DomainError(...) from raw_err`, hoặc xóa chuỗi nhiễu bằng `from None`) với `__context__` (ngoại lệ vô tình phát sinh trong khi đang xử lý ngoại lệ khác).
2. **Gắn ngữ cảnh bất biến `exc.add_note(...)` (PEP 678)**: Bổ sung siêu dữ liệu vận hành (ví dụ `request_id`, số lần thử lại, bản ghi hỏng) thẳng vào đối tượng ngoại lệ mà không làm mất kiểu gốc hay tạo ngoại lệ bọc thừa.
3. **Nhóm ngoại lệ `ExceptionGroup` & cú pháp `except*` (PEP 654)**: Thiết kế riêng cho đồng thời có cấu trúc (`asyncio.TaskGroup`) và kiểm thử hàng loạt, nơi nhiều tác vụ con có thể thất bại đồng thời với các kiểu lỗi khác nhau. Khác với `except` cổ điển chỉ khớp đúng một nhánh, `except*` có thể **tách (split)** một `ExceptionGroup` và thực thi **nhiều nhánh khớp liên tiếp**, đồng thời tự động ném tiếp phần ngoại lệ con chưa được xử lý.

```python
import asyncio

class TransientNetworkError(Exception):
    pass

class SchemaValidationError(Exception):
    pass

async def fetch_shard(shard_id: int) -> str:
    await asyncio.sleep(0.01)
    if shard_id == 1:
        err = TransientNetworkError(f"shard {shard_id} timeout")
        err.add_note(f"retry_budget=0, endpoint=shard-{shard_id}.internal")
        raise err
    if shard_id == 2:
        raise SchemaValidationError(f"shard {shard_id} corrupt header")
    return f"ok:{shard_id}"

async def gather_all() -> list[str]:
    results: list[str] = []
    try:
        async with asyncio.TaskGroup() as tg:
            tasks = [tg.create_task(fetch_shard(i)) for i in range(3)]
        results = [t.result() for t in tasks]
    except* TransientNetworkError as net_eg:
        # Cả hai khối except* này đều có thể chạy trên cùng một ExceptionGroup
        print(f"Cần retry {len(net_eg.exceptions)} shard lỗi mạng")
    except* SchemaValidationError as schema_eg:
        # Nếu không muốn nuốt lỗi, ném lại có ngữ cảnh nghiệp vụ
        raise RuntimeError("Dữ liệu shard bị hỏng cấu trúc") from schema_eg
    return results
```

Lưu ý bổ sung ở Python 3.14 (PEP 758): biểu thức bắt nhiều ngoại lệ không dùng `as` nay cho phép bỏ cặp ngoặc đơn (`except ValueError, KeyError:` và `except* TimeoutError, OSError:`), giúp cú pháp gọn gàng hơn mà vẫn giữ ngữ nghĩa tương đương hoàn toàn với tuple.

## 2. Hệ thống Module, Đường ống Import PEP 451 & Visibility

Mọi tệp `.py` đều là một thực thể `types.ModuleType` sống trong bộ đệm toàn cục **`sys.modules`** (`dict[str, ModuleType]`). Khi câu lệnh `import pkg.sub` chạy, CPython vận hành đường ống **PEP 451** hoàn toàn có thể mở rộng bằng mã Python thuần:

1. **Tra cứu cache `sys.modules`**: Nếu `"pkg.sub"` đã tồn tại (kể cả khi đang nạp dở trong import vòng — circular import!), trả về ngay tham chiếu trong cache.
2. **Tìm kiếm qua `sys.meta_path`**: Lần lượt gọi `finder.find_spec(fullname, path)` qua các `MetaPathFinder` chuẩn (`BuiltinImporter` → `FrozenImporter` → `PathFinder`). `PathFinder` quét `sys.path` (và `pkg.__path__` đối với submodule) để trả về đối tượng **`ModuleSpec`** chứa thông tin tệp nguồn, bytecode `.pyc` trong `__pycache__`, và đối tượng `Loader`.
3. **Khởi tạo & Thực thi 2 pha**: Gọi `loader.create_module(spec)` (tạo đối tượng module rỗng), **đăng ký ngay vào `sys.modules[fullname]` trước khi thực thi mã** (nhằm chống đệ quy vô hạn khi có circular import), rồi mới gọi `loader.exec_module(module)` để chạy thân tệp top-level.

Phân biệt hai loại package:
- **Regular Package**: Thư mục chứa `__init__.py`; khi import, mã trong `__init__.py` được chạy và quy định bề mặt API công khai.
- **Implicit Namespace Package (PEP 420)**: Thư mục *không* có `__init__.py`; cho phép phân tán các subpackage dưới cùng một tiền tố tên miền (ví dụ `company.auth` và `company.billing` nằm ở hai wheel cài đặt độc lập) bằng cách hợp nhất đường dẫn vào `pkg.__path__`.

Python không có từ khóa kiểm soát truy cập ở tầng trình biên dịch (`public`/`private`). Tính đóng gói dựa trên ba cơ chế kỷ luật:
- Quy ước `_internal_name`: Công cụ lint (`ruff`), type checker và `from mod import *` coi là nội bộ.
- **Name Mangling (`__attr`)**: Trình biên dịch biến đổi tĩnh tên `__attr` bên trong lớp `Foo` thành `_Foo__attr` nhằm tránh va chạm thuộc tính khi kế thừa đa tầng (không phải cơ chế bảo mật).
- Danh sách xuất công khai **`__all__`**: Khai báo chính thức API được xuất khẩu; cả runtime (`import *`) lẫn bộ kiểm tra kiểu tĩnh (`pyright` strict / `ruff`) dùng `__all__` để phát hiện việc tái xuất khẩu (re-export) hợp lệ hay rò rỉ nội bộ.

Ngoài ra, để cắt đứt vòng lặp import chỉ phục vụ type hint và tăng tốc khởi động CLI, chuẩn thực hành là kết hợp khối `if typing.TYPE_CHECKING:` cùng đánh giá trì hoãn PEP 649/749 (3.14+). Với thư viện phát hành lên PyPI, tệp rỗng **`py.typed`** (PEP 561) nằm trong thư mục package là tín hiệu bắt buộc để `mypy`/`pyright`/`ty` biết gói có cung cấp chú thích kiểu tin cậy.

## 3. Hệ Công cụ Build, Dependency, Lint & Test Chuẩn 2026

Giai đoạn 2010–2023 từng là cơn ác mộng phân mảnh của hệ sinh thái Python: `pip`, `virtualenv`, `venv`, `pyenv`, `pip-tools`, `pipenv`, `poetry`, `pdm`, `conda`, `flake8`, `isort`, `black`, `pylint`, `pyupgrade`, `setup.py` chồng chéo và chạy bằng Python nên cực kỳ chậm. Bước sang năm **2026**, cuộc cách mạng hợp nhất xoay quanh **`pyproject.toml`** và các công cụ lõi viết bằng **Rust** đã định hình một bộ chuẩn công nghiệp thống nhất, tốc độ cao gấp $10\times$–$100\times$:

- **Đặc tả dự án `pyproject.toml` (PEP 517 / 518 / 621 / 735)**: Một tệp khai báo duy nhất cho build backend (`hatchling` cho pure Python, `maturin` cho Rust/PyO3, `scikit-build-core` cho C/C++/CMake), metadata chuẩn `[project]`, và **`[dependency-groups]` (PEP 735)** thay thế hoàn toàn các bảng không chuẩn để tách biệt nhóm `dev`, `test`, `lint`, `docs` mà không đưa chúng vào metadata phân phối wheel.
- **`uv` (Astral)**: Trình quản lý vòng đời Python hợp nhất viết bằng Rust, thay thế đồng thời `pyenv` (tải và cô lập bản dựng Python 3.13/3.14/3.14t từ `python-build-standalone` trong vài giây), `venv`/`virtualenv`, `pip`, `pip-tools`, `pipx` và một phần lớn vai trò của `poetry`. `uv` sử dụng bộ giải ràng buộc PubGrub siêu nhanh, bộ đệm toàn cục bằng hardlink/reflink (Copy-on-Write), tệp khóa đa nền tảng `uv.lock` (và hỗ trợ chuẩn hóa khóa liên công cụ **PEP 751 `pylock.toml`**), cùng **uv Workspaces** cho monorepo nhiều package. Ngoài ra `uv run script.py` thực thi trực tiếp các script độc lập có khối metadata **PEP 723** (`# /// script`) mà không cần tạo virtualenv thủ công.
- **`ruff` (Astral)**: Linter + Formatter hợp nhất viết bằng Rust, thay thế trọn bộ `flake8` (+ hàng chục plugin như `bugbear`, `bandit`, `comprehension`), `isort`, `black`, `pyupgrade` và `autoflake` trong dưới 50 mili-giây cho cả repo lớn.
- **Kiểm tra kiểu tĩnh (Static Type Checking)**: `pyright` / `basedpyright` và `mypy` vẫn là trụ cột sản xuất, song năm 2026 chứng kiến sự trỗi dậy của thế hệ type checker viết bằng Rust đạt độ trễ IDE tức thì như **Astral `ty`** và **Meta `pyrefly`**.
- **Kiểm thử (Testing)**: `pytest` kết hợp `pytest-asyncio`, `hypothesis` (property-based testing sinh ca kiểm thử biên tự động), và `coverage.py` (dùng `sys.monitoring` PEP 669 của Python 3.12+ giúp giảm phụ phí đo coverage từ ~200% xuống dưới 15%).

```toml
# pyproject.toml chuẩn sản xuất 2026 (PEP 621 + PEP 735 + uv + ruff + pytest)
[build-system]
requires = ["hatchling>=1.27"]
build-backend = "hatchling.build"

[project]
name = "telemetry-engine"
version = "2.4.0"
requires-python = ">=3.13"
dependencies = [
    "pydantic>=2.10",
    "httpx>=0.28",
]

[dependency-groups]
dev = [
    "pytest>=8.3",
    "pytest-asyncio>=0.25",
    "hypothesis>=6.125",
    "ruff>=0.9",
    "basedpyright>=1.26",
]

[tool.uv.workspace]
members = ["packages/*"]

[tool.ruff]
target-version = "py313"
line-length = 100

[tool.ruff.lint]
select = ["E", "F", "I", "UP", "B", "SIM", "ASYNC", "RUF"]

[tool.pytest.ini_options]
asyncio_mode = "auto"
addopts = "-q --strict-markers --strict-config"
```

```bash
# Quy trình làm việc chuẩn 2026 với uv & ruff (không cần cài python/pip hệ thống)
uv python install 3.13 3.14t          # Tải cả bản GIL 3.13 và Free-Threaded 3.14t
uv sync --locked                      # Đồng bộ .venv theo uv.lock với độ tái lập tuyệt đối
uv run ruff check --fix . && uv run ruff format --check .
uv run basedpyright src/
uv run --python 3.14t pytest -n auto  # Chạy bộ test kiểm chứng an toàn đa luồng No-GIL
```

:::modern2026 Từ `setup.py` + `pip` + `flake8/black` sang Hệ sinh thái Rust (`uv` + `ruff` + PEP 735/751) | status=evolved
Trước năm 2023, khởi tạo một dự án Python chuyên nghiệp đòi hỏi kết hợp 5–7 công cụ độc lập (`pyenv` + `poetry`/`pip-tools` + `black` + `isort` + `flake8` + `mypy`), thời gian giải phụ thuộc (dependency resolution) thường kéo dài hàng chục giây tới nhiều phút do phải tải toàn bộ wheel hoặc chạy `setup.py egg_info` bằng mã Python tùy ý để đọc metadata.

Đến năm 2026, chuẩn hóa đặc tả đóng gói (PEP 517/621/658 metadata riêng trong chỉ mục PyPI, PEP 723 inline scripts, PEP 735 `[dependency-groups]`, và PEP 751 `pylock.toml`) kết hợp với các công cụ lõi Rust (`uv`, `ruff`, `maturin`, và thế hệ type checker `ty`/`pyrefly`) đã giải quyết triệt để nút cổ chai tốc độ và tính tái lập (reproducibility). Tệp `setup.py` động gần như đã bị khai tử trong các dự án mới; mọi bản build đều khai báo tĩnh trong `pyproject.toml`, khóa đồ thị phụ thuộc đa nền tảng bằng hash SHA-256 và cài đặt môi trường sạch trong vài trăm mili-giây nhờ cơ chế liên kết tệp cấp hệ thống tệp.
:::
