# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Khi đưa một ngôn ngữ hệ thống vào sản xuất, cú pháp thanh lịch là chưa đủ: cách ngôn ngữ xử lý lỗi trên đường nóng (hot path), đóng gói mô-đun, quản lý phụ thuộc và tích hợp vào quy trình CI/CD mới quyết định chi phí bảo trì dài hạn. Từ 2024 đến 2026, hệ sinh thái công cụ của Mojo đã trải qua một cuộc tái cấu trúc triệt để — chuyển từ trình quản lý độc quyền `modular` sang hạ tầng nguồn mở dựa trên `magic` / `pixi` (Conda-forge & Rattler) và thống nhất kho mã nguồn MAX + Mojo.

## 1. Mô hình Xử lý Lỗi: `raises`, `Error` và Chi phí Bằng 0 cho Đường không Lỗi

Mojo không sử dụng cơ chế ném ngoại lệ bằng bảng giải nén ngăn xếp (zero-cost DWARF stack unwinding / `.eh_frame`) nặng nề và khó dự đoán như C++, cũng không dùng hộp đối tượng động đầy traceback tốn kém như CPython. Thay vào đó, mô hình lỗi của Mojo lấy cảm hứng trực tiếp từ **Swift typed/untyped throws** và **Zig error union**, nhưng giữ bề mặt cú pháp `try / except / raise` quen thuộc của Python.

Các nguyên tắc cốt lõi của cơ chế xử lý lỗi trong Mojo:
1. **Hợp đồng `raises` tường minh**: Trong `fn`, hàm mặc định là không ném lỗi (non-throwing). Nếu thân hàm có khả năng `raise Error(...)` hoặc gọi một hàm `raises` khác mà không bọc `try/except`, chữ ký hàm bắt buộc phải khai báo `raises`. Trong `def`, `raises` được bật ngầm định.
2. **Lan truyền bằng giá trị trả về ẩn (Alternative Return Value)**: Ở tầng ABI/MLIR, một hàm `fn foo() raises -> Int` được hạ bậc thành hàm trả về một cặp `(status_flag, Int | Error)` hoặc thanh ghi cờ lỗi chuyên biệt (tương tự cơ chế `swifterror` trong LLVM). Không có bảng unwinding DWARF phức tạp, không cần hỗ trợ ngoại lệ C++ từ runtime, và hoàn toàn chạy được trong môi trường bare-metal hoặc kernel GPU (nơi stack unwinding truyền thống bất khả thi).
3. **Nâng cấp Typed Throws (2025–2026)**: Ở Mojo 24.x, mọi lỗi đều chỉ có duy nhất một kiểu là `Error` (chứa thông điệp chuỗi `String`). Sang giai đoạn 2025–2026, Mojo mở rộng hỗ trợ **typed errors** (`raises CustomError`) cho phép ném các kiểu lỗi dạng value struct/enum nhẹ không cấp phát bộ nhớ heap cho chuỗi mô tả, cực kỳ quan trọng cho các trình phân tích cú pháp (parsers) và driver phần cứng.
4. **Dọn dẹp tài nguyên an toàn qua `with` (Context Managers)**: Khi ngoại lệ thoát khỏi hàm, cơ chế ASAP destruction kết hợp `__exit__` của context manager đảm bảo mọi tài nguyên (`FileHandle`, `OwnedBuffer`, khóa đồng bộ) được giải phóng chính xác trước khi hàm trả lỗi về bên gọi.

```mojo
@fieldwise_init
struct ParseError(Copyable, Movable, Writable):
    var offset: Int
    var code: Int32

    fn write_to[W: Writer](self, mut writer: W):
        writer.write("ParseError(code=", self.code, ", offset=", self.offset, ")")

fn parse_positive_int(text: StringSlice) raises -> Int:
    if len(text) == 0:
        raise Error("Chuỗi đầu vào rỗng")
    var result: Int = 0
    for b in text.as_bytes():
        if b < ord("0") or b > ord("9"):
            raise Error("Ký tự không phải chữ số tại chuỗi: " + String(text))
        result = result * 10 + Int(b - ord("0"))
    return result

fn safe_loader(raw: StringSlice) -> Int:
    try:
        return parse_positive_int(raw)
    except e:
        print("Cảnh báo phân tích cú pháp:", e)
        return -1
```

Điểm đánh đổi đáng lưu ý: trong Mojo, vì `Error` mặc định không tự động chụp toàn bộ stack trace tại thời điểm `raise` (tránh chi phí đi bộ stack như Java/Python), việc gỡ lỗi chuỗi gọi sâu đòi hỏi lập trình viên đính kèm ngữ cảnh lỗi khi bắt-và-ném-lại (wrap & re-raise) hoặc kích hoạt chế độ gỡ lỗi có symbol DWARF.

## 2. Hệ thống Module, Package (`.mojopkg`) và Tầm nhìn (Visibility)

Mojo kế thừa cấu trúc tổ chức thư mục thành gói (package) của Python, nhưng bổ sung thêm định dạng gói biên dịch nhị phân để rút ngắn thời gian biên dịch và phân phối thư viện.

- **Module**: Mỗi tệp `.mojo` (hoặc phần mở rộng biểu tượng `.🔥` — dù trong sản xuất luôn khuyến nghị dùng `.mojo` để tránh lỗi công cụ CI/Windows/Git) là một module độc lập.
- **Package**: Một thư mục chứa tệp `__init__.mojo`. Khi thực hiện `from mypkg.kernels import matmul`, trình biên dịch tìm theo đường dẫn gói tương đối hoặc danh sách `-I <include_path>`.
- **Biên dịch gói `.mojopkg`**: Lệnh `mojo package <dir> -o lib.mojopkg` đóng gói toàn bộ mã nguồn đã tiền biên dịch sang dạng biểu diễn MLIR/AST tuần tự hóa (serialized KGEN IR). Điều cực kỳ quan trọng là `.mojopkg` **không phải** thư viện nhị phân cố định cho một CPU cụ thể như `.a`/`.so` của C; nó lưu trữ mã tham số hóa (parameterized IR) để người dùng cuối vẫn có thể gọi các hàm generic `matmul[DType.bfloat16, 128]` và để trình biên dịch chuyên biệt hóa cho CPU/GPU đích của chính họ!
- **Tầm nhìn (Visibility & Encapsulation)**: Đến Mojo 25.x, cơ chế giới hạn tầm nhìn giống `pub`/`private` của Rust vẫn đang trong lộ trình hoàn thiện dần. Hiện tại, quy ước đặt gạch dưới dẫn đầu (`_internal_helper`) được công cụ LSP và tài liệu nhận diện là nội bộ (internal), kết hợp kiểm soát xuất biểu tượng trong `__init__.mojo` để định nghĩa bề mặt API công khai của gói.

```mojo
# Cấu trúc thư mục chuẩn của một thư viện Mojo:
# tensor_ops/
# ├── __init__.mojo       # Tái xuất API công khai
# ├── gemm.mojo           # Cài đặt kernel nhân ma trận
# └── _internal.mojo      # Tiện ích nội bộ (quy ước gạch dưới)

# Trong tensor_ops/__init__.mojo:
from .gemm import tiled_gemm, GemmConfig
```

## 3. Build Toolchain, Quản lý Gói, Kiểm thử & Lint chuẩn 2026

Giai đoạn 2023–2024, việc cài đặt Mojo thông qua `modular auth` và `modular install mojo` là nguồn cơn phàn nàn lớn vì đóng kín, khó tái lập môi trường (non-reproducible) và xung đột phiên bản thư viện hệ thống (`libedit`, `glibc`). Bức tranh công cụ năm 2026 đã thay đổi hoàn toàn.

:::modern2026 Chuyển dịch từ `modular CLI` sang `pixi` / `magic` & Kho mã nguồn thống nhất | status=evolved
Từ nửa cuối 2024 sang 2025–2026, Modular đã loại bỏ hoàn toàn trình quản lý `modular` cũ và hợp nhất việc phân phối Mojo + MAX Engine thông qua hệ sinh thái **Conda-forge / Pixi** (ban đầu bọc dưới tên `magic`, sau đó hỗ trợ trực tiếp `pixi` chuẩn và cài đặt trực tiếp gói `modular` / `max` qua `pip` hoặc `uv` cho môi trường Python). Mọi dự án Mojo chuẩn 2026 đều khai báo môi trường xác định (deterministic lockfile `pixi.lock` / `mojoproject.toml`), tích hợp đồng thời phiên bản Python, CUDA Toolkit, trình biên dịch `mojo`, và các gói MAX Kernels mà không làm bẩn hệ thống host.
:::

Các lệnh cốt lõi của bộ công cụ `mojo` CLI chuẩn 2026:
- `mojo run main.mojo`: Biên dịch JIT tức thì qua MLIR → LLVM ORC JIT và thực thi (rất nhanh cho vòng lặp phát triển).
- `mojo build main.mojo -o app`: Biên dịch AOT tạo tệp thực thi nhị phân độc lập (hoặc `--emit shared-lib` / `--emit object` để xuất thư viện C ABI `.so`/`.dylib`).
- `mojo package src/mylib -o dist/mylib.mojopkg`: Đóng gói thư viện tham số hóa.
- `mojo format`: Trình định dạng mã nguồn chính thức (tương đương `rustfmt` / `ruff format`), đảm bảo nhất quán tuyệt đối trong nhóm.
- `mojo doc`: Sinh tài liệu JSON/Markdown trực tiếp từ docstring có kiểm tra cấu trúc (`Args:`, `Parameters:`, `Returns:`, `Raises:`).
- `mojo test`: Trình chạy kiểm thử đơn vị tích hợp tự động phát hiện các hàm `test_*()` sử dụng module `testing` (`assert_equal`, `assert_almost_equal`, `assert_raises`).
- `mojo debug`: Tích hợp LLDB mở rộng có khả năng đọc hiểu kiểu struct, `String`, `List`, và giá trị tham số của Mojo.

```toml
# pixi.toml — Chuẩn cấu hình dự án Mojo & MAX năm 2026
[workspace]
name = "fast-llm-kernels"
version = "0.2.0"
channels = ["https://conda.modular.com/max", "conda-forge"]
platforms = ["linux-64", "osx-arm64"]

[dependencies]
modular = ">=25.2,<26"
python = ">=3.12,<3.13"

[tasks]
build = "mojo build -O3 src/main.mojo -o build/kernel_bench"
pkg   = "mojo package src/kernels -o build/kernels.mojopkg"
test  = "mojo test tests/"
fmt   = "mojo format src/ tests/"
```

```mojo
# tests/test_math.mojo — Kiểm thử đơn vị chuẩn Mojo 2026
from testing import assert_equal, assert_almost_equal, assert_raises
from kernels import parse_positive_int

def test_parse_valid():
    assert_equal(parse_positive_int("4096"), 4096)

def test_parse_invalid_raises():
    with assert_raises(contains="không phải chữ số"):
        _ = parse_positive_int("12a4")

def test_simd_dot_precision():
    var a = SIMD[DType.float32, 4](1.0, 2.0, 3.0, 4.0)
    var b = SIMD[DType.float32, 4](0.5, 0.5, 0.5, 0.5)
    assert_almost_equal((a * b).reduce_add(), 5.0, atol=1e-6)
```

Một điểm đáng chú ý trong quy trình làm việc năm 2026 là sự phân tách vai trò rõ ràng: khi xây dựng tiện ích hoặc kernel tích hợp vào ứng dụng PyTorch/MAX, nhóm kỹ sư thường dùng `pixi` hoặc `uv` để đồng bộ phiên bản Python + Mojo; còn khi kiểm tra chất lượng mã, `mojo format --check` cùng `mojo test` và bộ cảnh báo (warnings-as-errors `-Werror` cho các hàm `deprecate` hoặc biến không sử dụng) trở thành cổng bắt buộc trên CI. Tuy nhiên, hệ sinh thái lint sâu (tương đương `clippy` của Rust hay `clang-tidy` của C++) vẫn đang ở giai đoạn sơ khai, chủ yếu dừng ở chẩn đoán trực tiếp từ trình biên dịch Mojo và Language Server (`mojo-lsp-server`).
