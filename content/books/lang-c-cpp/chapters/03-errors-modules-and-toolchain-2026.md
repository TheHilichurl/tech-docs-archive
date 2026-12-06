# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Trong hệ sinh thái C/C++, những thách thức lớn nhất ở dự án quy mô hàng triệu dòng mã không còn nằm ở cú pháp thuật toán mà nằm ở ba trục kỹ thuật hệ thống: cách lan truyền lỗi xác định mà không phá vỡ hiệu năng, cách thay thế mô hình tiền xử lý `#include` 50 năm tuổi bằng C++20 Modules, và cách kiểm soát chuỗi công cụ build/package phân mảnh trong thực chiến năm 2026.

## 1. Chiến lược Xử lý Lỗi: Từ Mã trả về C → Ngoại lệ → `std::expected` (C++23)

Hệ sinh thái C/C++ hiện tồn tại song song ba mô hình xử lý lỗi với hồ sơ hiệu năng và kích thước mã hoàn toàn khác biệt:

1. **Mã trả về tường minh & Thang dọn dẹp `goto` (C23)**: C không có ngoại lệ và không có destructor tự động. Chuẩn thực chiến là trả về `int` âm (kiểu `-EINVAL`, `-ENOMEM` trong nhân Linux) hoặc kiểu `enum Status`, kết hợp `[[nodiscard]]` của C23 để ép trình biên dịch cảnh báo nếu người gọi bỏ qua mã lỗi, và cấu trúc `goto cleanup` ở cuối hàm nhằm giải phóng tài nguyên theo đúng thứ tự ngược (LIFO). Biến toàn cục theo luồng `errno` chỉ còn dùng khi gọi trực tiếp syscall POSIX vì dễ bị ghi đè bởi các lệnh gọi trung gian.
2. **Ngoại lệ C++ (*Zero-Cost Table-Based Exceptions*)**: Trên nền tảng hiện đại (Itanium C++ ABI dùng bảng `.eh_frame` DWARF; Windows x64 dùng bảng `.pdata`/`.xdata`), luồng thực thi bình thường (*happy path*) không tốn lệnh kiểm tra nhánh nào. Tuy nhiên, "zero-cost" chỉ đúng khi không có ngoại lệ được ném ra:
   - Tệp nhị phân vẫn phải mang theo siêu dữ liệu bảng unwind (tăng kích thước binary khoảng 5%–15%) và ngăn cản một số tối ưu hóa tái sắp xếp lệnh của trình biên dịch quanh các hàm có thể ném lỗi.
   - Khi ngoại lệ thực sự được `throw`, quá trình cấp phát đối tượng ngoại lệ (`__cxa_allocate_exception`), tra cứu bảng unwind (sử dụng khóa toàn cục trên một số phiên bản `libgcc`/`dl_iterate_phdr`) và giải phóng stack tốn từ hàng nghìn đến hàng chục nghìn chu kỳ CPU — không xác định (non-deterministic) về độ trễ. Do đó, các hệ thống nhúng, nhân OS, trình duyệt, game engine và giao dịch tần suất cao (HFT) thường biên dịch với `-fno-exceptions`.
3. **Kiểu Tổng Không Ngoại lệ `std::expected<T, E>` (C++23)**: Được chuẩn hóa trong `<expected>`, `std::expected<T, E>` chứa tại chỗ (in-place, không cấp phát heap) hoặc giá trị hợp lệ `T` hoặc đối tượng lỗi `E` (đánh dấu bằng `std::unexpected(err)`). Quan trọng hơn, C++23 trang bị đầy đủ các phép toán đơn tử (**monadic operations**: `and_then`, `transform`, `or_else`, `transform_error`), cho phép ghép chuỗi xử lý lỗi mạch lạc không cần `if (!res) return ...` lặp lại, đồng thời giữ chi phí hoàn toàn xác định ($O(1)$, biên dịch thành lệnh rẽ nhánh thông thường và hoạt động mượt dưới `-fno-exceptions`).

```cpp
// C++23: Lan truyền lỗi không ngoại lệ với std::expected & phép toán monadic
#include <cstdint>
#include <expected>
#include <string_view>

enum class ParseErr : uint8_t { Empty, BadPrefix, Overflow };

struct ConfigPort { uint16_t port; };

std::expected<std::string_view, ParseErr> strip_prefix(std::string_view raw) noexcept {
    if (raw.empty()) return std::unexpected(ParseErr::Empty);
    if (!raw.starts_with("tcp:")) return std::unexpected(ParseErr::BadPrefix);
    return raw.substr(4);
}

std::expected<uint16_t, ParseErr> parse_u16(std::string_view digits) noexcept {
    uint32_t acc = 0;
    for (char c : digits) {
        if (c < '0' || c > '9') return std::unexpected(ParseErr::BadPrefix);
        acc = acc * 10u + static_cast<uint32_t>(c - '0');
        if (acc > 65535u) return std::unexpected(ParseErr::Overflow);
    }
    return static_cast<uint16_t>(acc);
}

std::expected<ConfigPort, ParseErr> load_endpoint(std::string_view spec) noexcept {
    return strip_prefix(spec)
        .and_then(parse_u16)
        .transform([](uint16_t p) noexcept { return ConfigPort{p}; });
}
```

Song song đó, từ khóa `noexcept` không chỉ là tài liệu hướng dẫn mà là **hợp đồng ảnh hưởng trực tiếp tới mã máy**: `std::vector::push_back` khi cấp phát lại vùng nhớ chỉ dùng phép di chuyển (`move`) nếu move constructor được đánh dấu `noexcept` (hoặc kiểu không copy được); nếu thiếu `noexcept`, `std::vector` buộc phải thoái hóa về sao chép từng phần tử để bảo đảm tính toàn vẹn ngoại lệ mạnh (*Strong Exception Guarantee*).

## 2. Hệ thống Module: C++20 Modules vs Vụ nổ `#include`

Mô hình tổ chức mã truyền thống của C và C++ dựa trên chỉ thị tiền xử lý `#include` — thực chất là cơ chế sao chép văn bản thuần túy (textual inclusion) trước khi trình phân tích cú pháp chạy. Một tệp `.cpp` chỉ có 50 dòng nhưng `#include <vector>`, `<algorithm>`, `<ranges>`, `<format>` có thể phình ra thành hơn **250.000 dòng mã sau tiền xử lý**, và trình biên dịch phải phân tích lại toàn bộ lượng mã tiêu đề này từ đầu cho *mỗi* đơn vị dịch (Translation Unit — TU). Thêm vào đó, macro từ tệp tiêu đề này âm thầm rò rỉ làm hỏng định danh trong tệp tiêu đề khác (ví dụ kinh điển: macro `min`/`max` trong `<windows.h>` phá vỡ `std::min`).

**C++20 Modules** và **`import std;` (C++23)** thay thế cơ chế sao chép văn bản bằng biên dịch ngữ nghĩa theo đơn vị biên dịch nhị phân (**BMI — Binary Module Interface**, đuôi `.pcm` trên Clang, `.ifc` trên MSVC, `.gcm` trên GCC):

- **Cách ly Macro hoàn toàn**: Các macro định nghĩa bên trong module không bao giờ rò rỉ ra ngoài `import`, và ngược lại các macro bên ngoài không thể làm biến dạng ngữ nghĩa của module đã biên dịch.
- **Phạm vi hiển thị (Visibility) thực thụ**: Chỉ những thực thể có từ khóa `export` mới lộ ra giao diện công khai; toàn bộ hàm trợ giúp nội bộ trong module mang **module linkage**, giảm tải cho linker và cho phép tối ưu hóa nội bộ mạnh hơn.
- **Module Partitions**: Cho phép chia một module lớn thành nhiều tệp con nội bộ (`export module net:socket;`) mà người dùng cuối chỉ cần một lệnh `import net;`.
- **Global Module Fragment (`module;`)**: Khoang cách ly đặt ở đầu tệp module interface dành riêng cho `#include` các header C/OS cũ (như `<sys/epoll.h>` hay `<windows.h>`) trước khi khai báo `export module`.

```cpp
// File: telemetry.ixx (hoặc telemetry.cppm) — C++23 Module Interface Unit
module;                      // Global Module Fragment: nhúng header C truyền thống
#include <cstdint>

export module engine.telemetry;
import std;                  // C++23: nhập toàn bộ Standard Library dạng BMI

// Hàm nội bộ (module linkage) — không lộ ra ngoài, không cần namespace detail
constexpr uint64_t fnv1a_step(uint64_t h, uint8_t b) noexcept {
    return (h ^ b) * 1099511628211ULL;
}

export namespace engine::telemetry {
    struct Sample {
        uint64_t timestamp_ns;
        double   value;
    };

    [[nodiscard]] uint64_t fingerprint(std::span<const Sample> samples) noexcept {
        uint64_t hash = 14695981039346656037ULL;
        for (const auto& s : samples) {
            auto bits = std::bit_cast<uint64_t>(s.value);
            for (int i = 0; i < 8; ++i) {
                hash = fnv1a_step(hash, static_cast<uint8_t>((bits >> (i * 8)) & 0xFFu));
            }
        }
        return hash;
    }
}
```

## 3. Build System, Trình Quản lý Gói & Chuỗi Kiểm định Năm 2026

Khác với Cargo của Rust hay `go build` của Go, C/C++ không có công cụ build chuẩn hóa duy nhất. Trong thực chiến năm 2026, hệ sinh thái hội tụ về ba nhóm công cụ chủ lực:

1. **Hệ thống Build**:
   - **CMake 3.30+ kết hợp Ninja & `CMakePresets.json`**: Là chuẩn mặc định của ngành, hỗ trợ chính thức C++20/23 Modules (`FILE_SET CXX_MODULES`), tự động quét phụ thuộc theo đặc tả **P1689** (`clang-scan-deps`, `cl /scanDependencies`) và hỗ trợ `import std;` thử nghiệm/ổn định trên MSVC, Clang/libc++ và GCC 15/libstdc++.
   - **Meson**: Cú pháp khai báo sạch kiểu Python, tốc độ cấu hình nhanh vượt trội CMake, được cộng đồng Linux/C23 (GNOME, Mesa, systemd, QEMU) ưa chuộng mạnh mẽ.
   - **Bazel / Buck2**: Thống trị các monorepo khổng lồ (Google, Meta) nhờ bộ đệm build phân tán (remote caching) và tính tái lập chặt chẽ (hermetic build).
2. **Trình Quản lý Gói (Package Managers)**:
   - **vcpkg (Manifest Mode — `vcpkg.json`)**: Tích hợp tự nhiên với CMake toolchain file, hỗ trợ binary caching và khóa phiên bản theo git baseline, phổ biến nhất ở các đội phát triển đa nền tảng Windows/Linux/macOS.
   - **Conan 2.0 (`conanfile.py` / `conanfile.txt`)**: Vượt trội ở môi trường doanh nghiệp phức tạp cần quản lý ma trận ABI đa cấu hình (nhiều kiến trúc cross-compile, compiler flags, libc/libstdc++ khác nhau) và kho nhị phân nội bộ Artifactory.
3. **Phân tích Tĩnh, Sanitizers & Kiểm thử**:
   - **LSP & Lint**: `clangd` (dựa trên `compile_commands.json`), `clang-tidy` (kiểm tra CppCoreGuidelines, bugprone, modernize), `clang-format`.
   - **Sanitizers (bắt buộc trong CI)**: AddressSanitizer (**ASan** bắt tràn bộ đệm, use-after-free), UndefinedBehaviorSanitizer (**UBSan** bắt signed overflow, misaligned load, null deref), ThreadSanitizer (**TSan** bắt data race), và MemorySanitizer (**MSan** bắt đọc bộ nhớ chưa khởi tạo trên Clang).
   - **Unit Test & Microbenchmark**: **Catch2 v3**, **GoogleTest**, **doctest**, và **Google Benchmark** / **nanobench**.

```cmake
# CMakeLists.txt hiện đại (CMake 3.30+ / 2026) dùng FILE_SET CXX_MODULES & preset
cmake_minimum_required(VERSION 3.30)
project(telemetry_core LANGUAGES CXX)

add_library(telemetry_core)
target_compile_features(telemetry_core PUBLIC cxx_std_23)

target_sources(telemetry_core
    PUBLIC
        FILE_SET CXX_MODULES FILES
            src/telemetry.cppm
)

# Bật cảnh báo nghiêm ngặt và Sanitizers cho cấu hình Debug/CI
if(MSVC)
    target_compile_options(telemetry_core PRIVATE /W4 /WX /permissive-)
else()
    target_compile_options(telemetry_core PRIVATE -Wall -Wextra -Wpedantic -Wconversion)
    if(ENABLE_SANITIZERS)
        target_compile_options(telemetry_core PUBLIC -fsanitize=address,undefined -fno-omit-frame-pointer)
        target_link_options(telemetry_core PUBLIC -fsanitize=address,undefined)
    endif()
endif()
```

:::modern2026 Thực trạng C++20 Modules, `import std;` và Chuỗi Toolchain năm 2026 | status=evolved
So với giai đoạn 2020–2023 khi C++20 Modules còn ở trạng thái thử nghiệm rời rạc, đến năm 2026 cả ba trình biên dịch lớn (**MSVC**, **Clang 19–21**, **GCC 15**) kết hợp **CMake 3.30+ / Ninja** đã hỗ trợ đầy đủ quét phụ thuộc P1689, `FILE_SET CXX_MODULES` và mô-đun thư viện chuẩn `import std;` (giúp rút ngắn thời gian biên dịch dự án dùng nặng STL từ 2x đến 5x so với `#include`).

Tuy vậy, một điểm nghẽn kiến trúc cốt lõi vẫn chưa biến mất: **tệp BMI (`.pcm`/`.ifc`/`.gcm`) không mang tính di động nhị phân**. BMI gắn chặt với đúng phiên bản trình biên dịch, chuẩn ngôn ngữ và các cờ biên dịch (compiler flags) sinh ra nó. Do đó, các thư viện phân phối qua vcpkg/Conan năm 2026 vẫn phải phân phối mã nguồn `.cppm`/`.ixx` để hệ thống build của người dùng biên dịch lại BMI cục bộ — tương tự cách xử lý header trước đây, chỉ khác là tách biệt được đồ thị phụ thuộc và loại bỏ phân tích lặp. Đối với các dự án thuần C23, hệ thống module không tồn tại trong chuẩn ISO; Meson + CMake + PCH và kỷ luật phân tách header nhỏ gọn (IWYU — *Include What You Use*) vẫn là chuẩn mực công nghiệp.
:::
