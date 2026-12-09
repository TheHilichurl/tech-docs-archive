# Chương 0: Cẩm nang Cú pháp Thực tế Python — Từ Số 0 đến Tự viết Chương trình

Dành cho cả người mới bắt đầu từ con số 0 lẫn lập trình viên chuyển từ C/C++, Java, JS hay Go muốn gõ và chạy code Python 3.13/3.14 ngay lập tức trước khi đi vào nội tại ở Chương 1–6.

Python bỏ dấu chấm phẩy `;` cuối dòng và cặp ngoặc nhọn `{ }`. Thay vào đó, dấu hai chấm `:` mở đầu một khối lệnh mới, còn **thụt lề 4 dấu cách (4 spaces)** xác định những dòng nằm trong khối đó.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

File Python (`.py`) không cần hàm `main()` hay lớp bao ngoài: trình thông dịch chạy tuần tự từ trên xuống dưới. Khi script lớn dần, ta thường đặt phần chạy chính trong `if __name__ == "__main__":` để code không tự chạy khi được `import` từ file khác.

Các lệnh terminal chuẩn để kiểm tra và chạy chương trình:

```bash
python --version        # Kiểm tra phiên bản (macOS/Linux thường dùng python3)
python hello.py         # Chạy file Python (hoặc: uv run hello.py)
python                  # Mở chế độ tương tác (REPL) để gõ thử từng dòng lệnh
```

Chương trình đầu tiên minh họa chú thích, đọc nhập liệu từ bàn phím và in chuỗi có định dạng:

```python
"""Chương trình chào hỏi và ước tính năm sinh cơ bản."""  # Docstring mô tả file

# Dấu '#' bắt đầu chú thích 1 dòng: Python bỏ qua phần sau '#' khi chạy
APP_NAME = "Trợ lý Python"

# print() in ra màn hình; tiền tố f"..." nhúng thẳng giá trị biến vào { }
print(f"=== Chào mừng bạn đến với {APP_NAME} ===")

# input() chờ người dùng gõ và nhấn Enter; LUÔN trả về kiểu chuỗi (str)
name = input("Nhập tên của bạn: ")
age_text = input("Nhập tuổi hiện tại: ")

# int(...) ép chuỗi "22" sang số nguyên 22 để làm được phép trừ
age = int(age_text)
birth_year = 2026 - age

# sep ngăn cách các đối số; end=" | " giữ con trỏ trên cùng dòng thay vì xuống dòng
print("Xin chào", name, sep=": ", end=" | ")
print(f"Bạn sinh khoảng năm {birth_year}.")
```

**Giải thích từng ký hiệu và hàm:**
- **`#` vs `"""..."""`**: Python không có `/* ... */`; muốn vô hiệu hóa nhiều dòng, đặt `#` ở đầu mỗi dòng. Ba dấu nháy `"""..."""` đặt đầu file/hàm/lớp là **docstring** (tài liệu chính thức cho `help()`).
- **`print(...)` & f-string**: Mặc định `print()` xuống dòng sau khi in (`end="\n"`). `f"..."` giúp chèn biến và định dạng gọn như `{val:.2f}` thay cho phép cộng chuỗi.
- **`input(...)`**: Luôn trả về `str`. Phải bọc `int(...)` hoặc `float(...)` trước khi tính toán.

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Python không cần từ khóa `var`, `let` hay kiểu đứng trước tên biến — chỉ cần `ten_bien = gia_tri`. Bạn có thể gắn thêm **gợi ý kiểu** (`age: int = 25`) để trình soạn thảo kiểm tra lỗi sớm. Quy ước đặt tên: biến/hàm dùng `snake_case` (`total_price`), hằng số dùng `UPPER_SNAKE_CASE` (`MAX_RETRIES = 3` — Python không khóa cứng hằng số lúc chạy, viết HOA là quy ước báo không được gán lại).

Năm kiểu dữ liệu dùng hàng ngày:
- **`int`**: số nguyên không giới hạn kích thước (`-5`, `0`, `1_000_000` dùng `_` cho dễ đọc).
- **`float`**: số thực dấu phẩy động (`3.14`, `1.5e6`).
- **`bool`**: chỉ gồm `True` hoặc `False` (bắt buộc viết hoa chữ đầu).
- **`str`**: chuỗi trong `'...'`, `"..."` hoặc `"""..."""`; thêm tiền tố `r"..."` (raw string) để giữ nguyên `\` trong đường dẫn Windows.
- **`None`**: giá trị rỗng (như `null`/`nil`), luôn kiểm tra bằng `is None` hoặc `is not None`.

```python
# 1. Hằng số quy ước và biến kèm chú thích kiểu tùy chọn
VAT_RATE: float = 0.08            # Hằng số quy ước viết HOA
unit_price = 120_000              # int: vẫn là 120000
discount = 12.5                   # float: số thực
is_member = True                  # bool: True / False viết hoa chữ cái đầu
note: str | None = None           # None: đại diện trạng thái chưa có dữ liệu

# 2. Chuỗi thường, raw string và chuỗi nhiều dòng
product_name = "Bàn phím cơ"
win_path = r"C:\Users\new_user\notes.txt"  # r"..." ngăn '\n' biến thành xuống dòng
banner = """HÓA ĐƠN BÁN HÀNG
----------------"""

# 3. Gán nhiều biến & kiểm tra None đúng chuẩn
width, height = 1920, 1080
if note is None:
    note = "Không có ghi chú"

# 4. Ép kiểu tường minh (Python cấm tự cộng "3" + 1)
qty = int("3")                    # Chuỗi -> int (nếu "abc" sẽ báo ValueError)
rate = float("1.08")              # Chuỗi -> float
label = "SP-" + str(105)          # Số -> chuỗi để nối

total = unit_price * qty * (1 + VAT_RATE)
print(f"{product_name} ({label}): {total:,.0f} VND | Còn hàng: {bool(qty)}")
```

Khi gọi `bool(x)` hoặc dùng trong `if x:`, các giá trị rỗng (`False`, `0`, `0.0`, `""`, `[]`, `{}`, `set()`, `None`) đều tính là sai (**Falsy**), còn lại là đúng (**Truthy**).

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

- **Số học**: `+`, `-`, `*`, `/` (luôn trả `float`, ví dụ `6 / 2 == 3.0`), `//` (chia lấy nguyên `7 // 2 == 3`), `%` (chia dư), `**` (lũy thừa `2 ** 10 == 1024`), và gán rút gọn `+=`, `-=`. **Lưu ý**: Python **không có `++` hay `--`**, dùng `count += 1`.
- **So sánh & Logic**: `==`, `!=`, `<`, `<=`, `>`, `>=` (hỗ trợ viết gộp `0 <= score <= 10`), logic viết bằng chữ `and`, `or`, `not` (thay cho `&&`, `||`, `!`), kiểm tra thành viên `in` / `not in`.
- **Chọn cấu trúc rẽ nhánh**: dùng `if / elif / else` cho điều kiện khoảng giá trị (`score >= 8.0`); dùng `match / case` (từ Python 3.10+) thay cho `switch/case` khi rẽ nhánh theo lệnh hoặc mã rời rạc — mỗi `case` tự dừng nên **không cần `break`**.
- **Chọn vòng lặp**: dùng `for` khi duyệt tập dữ liệu có sẵn hoặc đếm bước cố định (`range`, `enumerate`); dùng `while` khi lặp tới lúc một điều kiện thay đổi. Dùng `break` để thoát vòng, `continue` để nhảy sang lượt kế.

```python
# 1. Toán tử số học
print("Chia (/):", 7 / 2, "| Chia nguyên (//):", 7 // 2, "| Dư (%):", 7 % 2)
print("Lũy thừa (**):", 2 ** 10)

# 2. if / elif / else, so sánh gộp và biểu thức 3 ngôi
score = 8.4
if 8.0 <= score <= 10.0:
    rank = "Giỏi"
elif score >= 6.5:
    rank = "Khá"
else:
    rank = "Trung bình"
status = "Đạt" if score >= 5.0 else "Học lại"
print(f"Điểm {score}: {rank} ({status})")

# 3. match / case (không cần break, '|' là HOẶC, '_' là mặc định)
role = "editor"
match role:
    case "admin" | "owner":
        print("Quyền: Toàn hệ thống")
    case "editor":
        print("Quyền: Tạo và sửa bài")
    case _:
        print("Quyền: Chỉ xem")

# 4. Vòng lặp for với range() (không lấy số cuối) và enumerate()
for step in range(1, 3):          # Chạy với step = 1, 2
    print("Chuẩn bị bước", step)

for idx, srv in enumerate(["api-1", "cache-1", "db-1"], start=1):
    if "cache" in srv:
        continue                  # Bỏ qua cache-1
    print(f"Kiểm tra #{idx}: {srv}")

# 5. Vòng lặp while với break
attempts = 3
while attempts > 0:
    print("Thử kết nối, còn:", attempts)
    attempts -= 1
    if attempts == 1:
        print("Kết nối thành công!")
        break
```

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hàm khai báo bằng `def`, theo sau là tên hàm, tham số trong `(...)`, gợi ý kiểu trả về `-> Kieu` (tùy chọn) và dấu `:`. Câu lệnh `return` trả kết quả về ngay lập tức; nếu thiếu `return`, hàm mặc định trả `None`.

Các tính năng tham số thực chiến:
- **Giá trị mặc định & truyền theo tên**: `discount: float = 0.0` cho phép bỏ qua khi gọi, hoặc truyền tường minh `discount=0.2`. **Cảnh báo**: không bao giờ đặt `[]` hay `{}` làm giá trị mặc định trong `def` vì chúng bị dùng chung giữa các lần gọi; hãy đặt `= None` rồi khởi tạo bên trong hàm.
- **Trả nhiều giá trị**: `return a, b` rồi mở gói ngay bằng `lo, hi = func()`.
- **`*args` và `**kwargs`**: gom số lượng đối số vị trí tùy ý vào `tuple`, và đối số có tên tùy ý vào `dict`.
- **`lambda` & Closure**: `lambda x: x * 2` viết hàm 1 biểu thức (tiện khi truyền `key=` cho `sorted()`); hàm lồng bên trong (closure) nhớ được biến của hàm bao ngoài.

```python
# 1. Hàm có tham số mặc định và chú thích kiểu
def format_price(amount: float, currency: str = "VND", discount: float = 0.0) -> str:
    """Tính giá sau giảm và trả về chuỗi tiền tệ."""
    return f"{amount * (1 - discount):,.0f} {currency}"

print(format_price(250_000))
print(format_price(250_000, discount=0.2))

# 2. Trả về nhiều giá trị bằng tuple unpacking
def get_min_max(values: list[int]) -> tuple[int, int]:
    return min(values), max(values)

lo, hi = get_min_max([12, 4, 39, 7])
print(f"Min: {lo}, Max: {hi}")

# 3. Tránh bẫy tham số mặc định khả biến (dùng None thay cho [])
def add_tag(new_tag: str, existing: list[str] | None = None) -> list[str]:
    tags = [] if existing is None else list(existing)
    tags.append(new_tag.strip().lower())
    return tags

print(add_tag("Python"), add_tag("Web", ["backend"]))

# 4. *args (tuple) & **kwargs (dict)
def log_event(level: str, *messages: str, **meta: object) -> None:
    print(f"[{level}] {' '.join(messages)} | {meta}")

log_event("WARN", "Phản hồi", "chậm", endpoint="/orders", ms=840)

# 5. lambda sắp xếp và closure đơn giản
students = [{"name": "Bình", "score": 7.5}, {"name": "An", "score": 9.2}]
top = sorted(students, key=lambda s: s["score"], reverse=True)
print("Top 1:", top[0]["name"])

def make_multiplier(factor: int):
    def multiply(n: int) -> int:
        return n * factor         # Nhớ biến 'factor' của hàm cha
    return multiply

print("Nhân đôi 15 =", make_multiplier(2)(15))
```

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Bốn cấu trúc dữ liệu cốt lõi và thao tác chuỗi phổ biến:
- **`list` (`[...]`)**: danh sách có thứ tự, thêm/sửa/xóa được. Hỗ trợ chỉ số âm (`items[-1]` là phần tử cuối), cắt lát `items[1:3]` và **List Comprehension** `[x * 2 for x in nums if x > 0]`.
- **`tuple` (`(...)`)**: giống `list` nhưng bất biến sau khi tạo; tuple 1 phần tử bắt buộc có dấu phẩy đuôi `("one",)`.
- **`dict` (`{"k": v}`)**: bảng tra cứu khóa–giá trị. Đọc an toàn bằng `d.get(k, mac_dinh)` để tránh `KeyError`, duyệt bằng `for k, v in d.items():`.
- **`set` (`{"a", "b"}`)**: tập hợp phần tử duy nhất, kiểm tra `in` rất nhanh. Lưu ý `{}` là `dict` rỗng; `set` rỗng phải viết `set()`.
- **`str`**: chuỗi bất biến, nên `.strip()`, `.split()`, `.join()`, `.replace()` luôn trả về chuỗi/list mới.

```python
# 1. LIST: CRUD & List Comprehension
tasks = ["Thiết kế DB", "Viết API"]
tasks.append("Viết test")            # Create
print("Đầu:", tasks[0], "| Cuối:", tasks[-1])  # Read
tasks[1] = "Viết REST API"           # Update
tasks.remove("Viết test")            # Delete (hoặc tasks.pop())
api_tasks = [t.upper() for t in tasks if "API" in t]

# 2. TUPLE: bộ cố định & mở gói
lat, lng = (10.7769, 106.7009)
single = ("duy nhất",)               # Phải có dấu phẩy nếu chỉ 1 phần tử

# 3. DICT: CRUD an toàn
profile = {"name": "Linh", "role": "viewer"}
profile["role"] = "admin"
profile["team"] = "Platform"
email = profile.get("email", "Chưa có")  # Trả giá trị mặc định nếu thiếu khóa
profile.pop("team", None)            # Xóa an toàn không văng lỗi
for k, v in profile.items():
    print(f"- {k}: {v}")

# 4. SET: khử trùng & giao/hiệu
tags_a = {"python", "sql", "docker", "python"}  # Tự loại 'python' trùng
tags_b = {"docker", "linux"}
empty_set = set()                    # KHÔNG viết {} vì {} là dict rỗng
print("Chung:", tags_a & tags_b, "| Chỉ A:", tags_a - tags_b)

# 5. XỬ LÝ CHUỖI
raw_csv = "  Tran Minh , backend , 95.5  \n"
cols = [c.strip() for c in raw_csv.strip().split(",")]
pretty = " | ".join(cols).replace("backend", "Backend Dev")
print(pretty, "| Bắt đầu 'Tran'?", cols[0].startswith("Tran"))
print(f"Căn cột: {cols[0]:<12} | Điểm: {float(cols[2]):>5.1f}")
```

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

Ba mảnh ghép để viết chương trình thực tế gọn gàng và bền vững:
1. **Module & `import`**: Nạp thư viện chuẩn (`import math`, `from pathlib import Path`) hoặc file tự viết (`from helpers import calc`). Đặt code chạy chính trong `if __name__ == "__main__":`.
2. **`class` & `@dataclass`**: Gom dữ liệu và phương thức (`self`) vào một kiểu tự định nghĩa; `@dataclass` tự sinh sẵn `__init__` và cách in đẹp.
3. **File `with` & `try / except`**: `with open(...) as f:` tự đóng file kể cả khi gặp lỗi. Bọc đoạn dễ lỗi trong `try / except SpecificError as err:` và dùng `raise ValueError(...)` khi dữ liệu sai quy tắc.

```python
from dataclasses import dataclass
from pathlib import Path

@dataclass
class Product:
    sku: str
    price: int

    def discounted(self, percent: float) -> float:
        if not 0 <= percent <= 100:
            raise ValueError("Phần trăm giảm giá phải từ 0 đến 100")
        return self.price * (1 - percent / 100)

# Ghi & đọc file an toàn với 'with'
note_file = Path("quick_note.txt")
with note_file.open("w", encoding="utf-8") as f:
    f.write("Kiểm tra tồn kho\n")
print("Nội dung:", note_file.read_text(encoding="utf-8").strip())
note_file.unlink(missing_ok=True)    # Dọn file tạm sau khi chạy thử

# Bắt đúng loại lỗi cụ thể
item = Product(sku="KB-01", price=500_000)
try:
    print("Giảm 150%:", item.discounted(150))
except ValueError as err:
    print("Đã chặn đầu vào sai:", err)
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Trộn Tab và Space (`IndentationError`)**: Luôn cấu hình trình soạn thảo đổi phím `Tab` thành 4 dấu cách.
2. **Quên ép kiểu `input()`**: `"5" + "3"` thành `"53"`; luôn bọc `int(...)` hoặc `float(...)` trước khi tính.
3. **Dùng `{}` tạo tập rỗng**: `{}` là `dict` rỗng; `set` rỗng phải gọi `set()`.
4. **Tham số mặc định `[]` hoặc `{}`**: Bị dùng chung giữa các lần gọi; luôn đặt `= None`.
5. **Sửa `list` ngay trong vòng `for`**: Dễ bỏ sót phần tử; hãy lọc sang list mới bằng comprehension.
6. **Viết `except:` trơn**: Che giấu bug và chặn cả `Ctrl+C`; luôn ghi rõ loại lỗi (`except ValueError:`).
:::

### Bài tập Tổng hợp Hoàn chỉnh: Trình Phân tích & Báo cáo Chi tiêu

Lưu đoạn mã sau thành `expense_report.py` rồi chạy `python expense_report.py`:

```python
from dataclasses import dataclass

ALERT_THRESHOLD = 500_000

@dataclass
class Expense:
    category: str
    amount: int

def parse_expense(raw_line: str) -> Expense:
    parts = [col.strip() for col in raw_line.split(",")]
    if len(parts) != 2 or not parts[0]:
        raise ValueError("Cần đủ 2 cột: danh_mục, số_tiền")
    amount = int(parts[1])
    if amount <= 0:
        raise ValueError("Số tiền phải lớn hơn 0")
    return Expense(parts[0].lower(), amount)

def summarize_expenses(lines: list[str]) -> None:
    totals: dict[str, int] = {}
    for idx, raw in enumerate(lines, start=1):
        if not raw.strip():
            continue
        try:
            item = parse_expense(raw)
        except ValueError as err:
            print(f"[Bỏ qua dòng {idx}] {err}")
            continue
        totals[item.category] = totals.get(item.category, 0) + item.amount

    print("=== BÁO CÁO CHI TIÊU ===")
    for cat, total in sorted(totals.items(), key=lambda kv: kv[1], reverse=True):
        flag = " (! Vượt ngưỡng)" if total >= ALERT_THRESHOLD else ""
        print(f"- {cat:<12}: {total:>10,} VND{flag}")
    print(f"TỔNG CỘNG    : {sum(totals.values()):>10,} VND")

if __name__ == "__main__":
    sample_logs = [
        "Ăn uống, 180000", "Đi lại, 65000",
        "Học tập, abc", "Ăn uống, 350000", "Thiết bị, -50000",
    ]
    summarize_expenses(sample_logs)
```

Chương trình xử lý an toàn cả hai dòng lỗi (`"abc"` và `"-50000"`), chuẩn hóa danh mục, cộng dồn vào `dict`, sắp xếp giảm dần bằng `lambda` và in bảng báo cáo căn lề thẳng hàng.

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Tra cứu nhanh các mẫu cú pháp cốt lõi để gõ đúng chuẩn Python 3.13/3.14 ngay khi viết mã — lưu ý quy tắc thụt lề 4 dấu cách, `is None` và bắt đúng lớp ngoại lệ.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi tạo dự án & gói (`CLI`) | `uv init app && uv add httpx` | Tạo dự án chuẩn `pyproject.toml` với `uv` (hoặc dùng `python -m venv .venv && pip install httpx`) |
| Chạy tệp & mở REPL (`CLI`) | `python app.py` / `uv run app.py` / `python` | Chạy kịch bản `.py` hoặc mở shell tương tác để gõ thử từng dòng lệnh |
| Chú thích mã nguồn (`Comment`) | `# 1 dòng` / `"""Nhiều dòng (Docstring)"""` | `#` bị bỏ qua khi chạy; chuỗi `"""..."""` đầu tệp/hàm làm mô tả tài liệu |
| Nhập thư viện / mô-đun | `import math` / `from pathlib import Path` | Nạp cả mô-đun chuẩn hoặc chỉ lấy tên cần dùng; tệp cục bộ dùng `from mod import fn` |
| Tạo biến & chú thích kiểu | `count = 0` / `name: str = "An"` | Không cần `var`/`let`; kiểu suy luận động, type hint `: str` giúp IDE/linter kiểm tra tĩnh |
| Khai báo hằng số | `MAX_TRY = 3` / `VER: Final[str] = "v2"` | Python không khóa cứng lúc chạy; quy ước viết `UPPER_CASE`, kết hợp `typing.Final` |
| Kiểu cơ bản & giá trị rỗng | `int`, `float`, `bool`, `str`, `None` | `None` là giá trị rỗng; luôn kiểm tra bằng `if x is None:` hoặc `is not None` |
| Ép kiểu & chia số | `int("42")`, `float(s)`, `7 // 2`, `2 ** 3` | Python cấm tự cộng `"3" + 1`; `/` luôn ra `float`, `//` chia nguyên, `**` là lũy thừa |
| Xuất dữ liệu & định dạng chuỗi | `print(f"{name}: {val:,.2f}")` | Nhúng biến trực tiếp vào f-string, thêm dấu phẩy hàng nghìn và làm tròn 2 số lẻ |
| Đọc nhập liệu bàn phím (`I/O`) | `n = int(input("Nhập số: "))` | `input()` luôn trả về `str`, cần bọc `int()` hoặc `float()` trước khi tính toán |
| Rẽ nhánh điều kiện (`if`/`elif`) | `if a > 0: ... elif a == 0: ... else: ...` | Mở khối bằng `:` và thụt lề 4 space; viết gọn 1 dòng: `x if ok else y` |
| Khớp mẫu (`match`/`case`) | `match cmd: case "a" \| "b": ... case _: ...` | Thay `switch/case` (Python 3.10+), gộp nhánh với `\|`, nhánh mặc định `_`, không cần `break` |
| Vòng lặp duyệt bộ sưu tập | `for i, x in enumerate(items, 1):` | Lấy đồng thời chỉ số (từ `1`) và phần tử; đếm số dùng `for i in range(0, 10, 2):` |
| Vòng lặp có điều kiện (`while`) | `while ok: ... break / continue` | Dùng khi chưa biết trước số lượt; `break` thoát ngay, `continue` nhảy sang lượt kế |
| Định nghĩa hàm & tham số an toàn | `def f(x: int, xs: list[int] \| None = None) -> int:` | Tránh đặt `[]` làm mặc định khả biến; trả nhiều giá trị bằng tuple `return a, b` |
| Hàm ẩn danh (`Lambda`) & Closure | `sorted(rows, key=lambda r: r[1], reverse=True)` | Viết hàm 1 biểu thức cho `key`/`map`/`filter`; hàm lồng tự nhớ biến ngoài (closure) |
| Kiểu tự định nghĩa (`@dataclass`/`Enum`) | `@dataclass class Item: sku: str; price: int` | Tự sinh `__init__`, `__repr__`, `==`; tập hằng đóng dùng `class Role(Enum): ADMIN = "admin"` |
| Danh sách động (`list`) & Comprehension | `nums.append(3); [x * 2 for x in nums if x > 0]` | Mảng động thay đổi kích thước; List Comprehension lọc và biến đổi gọn trong 1 dòng |
| Từ điển (`dict`) & Tập hợp (`set`) | `cfg.get("port", 8080)` / `seen = set(items)` | `.get()` tránh `KeyError` khi thiếu khóa; `{}` là `dict` rỗng, phải viết `set()` tạo tập rỗng |
| Xử lý lỗi & ngữ cảnh tự đóng | `with open("a.txt", encoding="utf-8") as f:` / `try: ... except ValueError as e:` | `with` tự đóng tệp khi thoát khối; bắt đúng loại lỗi cụ thể và dùng `raise` để ném lỗi |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã nắm vững cú pháp thực hành ở Chương 0, bạn có thể đọc tiếp theo lộ trình:
- **Chương 1 (`Core Syntax`)**: Hiểu phép gán theo nhãn (name binding), phân biệt `is` với `==`, `memoryview` và `match/case` cấu trúc nâng cao.
- **Chương 2 (`Idioms & Signature Features`)**: Làm chủ Generator (`yield`), Decorator, Context Manager (`with`), Dataclass nâng cao, Descriptor và Generics.
- **Chương 3 (`Errors, Modules & Toolchain 2026`)**: Tổ chức dự án lớn với `pyproject.toml`, `ExceptionGroup` và bộ công cụ `uv` / `ruff`.
- **Chương 4 (`Memory & Runtime Internals`)**: Khám phá cách CPython quản lý bộ nhớ, bộ thu gom rác và tối ưu thực thi.
- **Chương 5 (`Concurrency & FFI`)**: Viết code đồng thời với `asyncio`, đa luồng, chế độ Free-Threaded No-GIL (3.13/3.14) và gọi thư viện C/Rust.
- **Chương 6 (`Critical Review & 2026 Trade-offs`)**: Đánh giá khách quan ưu/nhược điểm và bài toán chọn ngôn ngữ trong thực tế.
:::
