# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu Chương 1 phác thảo nền cú pháp chung, chương này giải phẫu những cơ chế tạo nên bản sắc độc nhất của C23 và C++20/23/26 — những đặc trưng không tồn tại hoặc hoạt động theo triết lý hoàn toàn khác ở các ngôn ngữ dùng Garbage Collector hay runtime trung gian.

## 1. Bước nhảy Hệ thống của C23: `#embed`, `constexpr` và Toán học Kiểm tra Tràn

Trong hơn hai thập kỷ, để nhúng tệp nhị phân (firmware blob, shader SPIR-V, font chữ, bảng tra mật mã) vào chương trình C/C++, kỹ sư phải chạy công cụ ngoài (`xxd -i`, Python script) để biến từng byte thành mảng ký tự thập lục phân khổng lồ — khiến trình tiền xử lý và trình phân tích AST tiêu tốn hàng gigabyte RAM và hàng chục giây biên dịch.

**C23** giải quyết triệt để vấn đề này bằng chỉ thị tiền xử lý **`#embed`** (và tính năng này cũng đã được WG21 đưa vào **C++26** qua đề xuất P1967). `#embed` nạp trực tiếp dữ liệu nhị phân thành chuỗi hằng số nguyên tại pha tiền xử lý mà trình biên dịch có thể tối ưu đọc thẳng xuống vùng `.rodata` không cần tạo hàng triệu nút AST. Chỉ thị hỗ trợ các tham số tiêu chuẩn như `limit(N)`, `prefix(...)`, `suffix(...)` và `if_empty(...)`, đồng thời kết hợp hoàn hảo với `[[nodiscard]]`, `[[reproducible]]`, `[[unsequenced]]` (gợi ý hàm thuần túy không trạng thái để compiler loại bỏ gọi trùng — CSE) và bộ hàm toán học chống tràn `<stdckdint.h>` (`ckd_add`, `ckd_sub`, `ckd_mul`).

```c
// C23: Nhúng dữ liệu nhị phân bằng #embed, kiểm tra tràn số nguyên & thuộc tính tối ưu
#include <stdckdint.h>
#include <stddef.h>
#include <stdint.h>

static constexpr uint8_t kFallbackKey[] = { 0xDE, 0xAD, 0xBE, 0xEF };

// Nạp tối đa 4096 byte trực tiếp vào mảng const, tự gắn byte '\0' ở cuối nếu không rỗng
static const uint8_t kEmbeddedBlob[] = {
#if __has_embed("shader.spv")
    #embed "shader.spv" limit(4096) suffix(, 0x00) if_empty(0x00)
#else
    0x00
#endif
};

// [[unsequenced]]: cam kết hàm hoàn toàn không phụ thuộc/thay đổi trạng thái toàn cục
[[nodiscard, unsequenced]]
bool compute_buffer_bytes(size_t count, size_t stride, size_t *out_bytes) {
    size_t product = 0;
    // ckd_mul trả về true NẾU xảy ra tràn số (hạ trực tiếp xuống lệnh MUL + JO/SETO)
    if (ckd_mul(&product, count, stride)) {
        return false;
    }
    if (ckd_add(out_bytes, product, sizeof(kEmbeddedBlob))) {
        return false;
    }
    return true;
}
```

## 2. RAII, Ngữ nghĩa Di chuyển (Move Semantics) & Quy tắc Số Không (Rule of Zero)

Trụ cột kiến trúc quan trọng nhất của C++ là **RAII (Resource Acquisition Is Initialization)**: vòng đời của mọi tài nguyên (bộ nhớ heap, file descriptor, mutex lock, kết nối mạng, bộ nhớ GPU) được gắn cứng vào thời gian sống xác định (deterministic lifetime) của một đối tượng trên stack. Constructor đảm bảo bất biến khởi tạo thành công; Destructor tự động thực thi khi đối tượng rời khỏi phạm vi — kể cả khi hàm thoát sớm hoặc xảy ra stack unwinding do ngoại lệ.

Để tài nguyên sở hữu độc quyền có thể luân chuyển giữa các phạm vi mà không sao chép sâu (deep copy) tốn kém, C++11 giới thiệu **Move Semantics** dựa trên phân loại biểu thức (**Value Categories**):
- **lvalue**: có danh tính địa chỉ (biến có tên, tham chiếu lvalue).
- **prvalue** (*pure rvalue*): giá trị khởi tạo chưa gắn danh tính (literal, giá trị trả về theo trị của hàm). Từ C++17, **Guaranteed Copy Elision** đảm bảo `T x = make_T();` khởi tạo trực tiếp `T` vào ô nhớ đích của `x` mà không hề gọi copy hay move constructor — thậm chí hoạt động với kiểu không copy, không move được như `std::mutex` hoặc `std::atomic`.
- **xvalue** (*expiring value*): đối tượng có danh tính nhưng sắp hết vòng đời, thường tạo ra bằng `std::move(obj)` (thực chất chỉ là ép kiểu tĩnh `static_cast<T&&>(obj)`, hoàn toàn không sinh bất kỳ lệnh máy nào).

**Rule of Zero** là idiom vàng của C++ hiện đại: các lớp nghiệp vụ không tự viết destructor, copy/move constructor hay toán tử gán; thay vào đó, ủy thác việc nắm giữ tài nguyên cho các lớp bao chuyên dụng (`std::unique_ptr`, `std::vector`, `std::jthread`, hoặc một handle RAII nhỏ gọn tuân theo **Rule of Five**).

```cpp
// C++23: Rule of Five cho Handle OS + Deducing this (Explicit Object Parameter)
#include <cstdio>
#include <utility>

class FileHandle {
    std::FILE* fp_ = nullptr;
public:
    explicit FileHandle(const char* path, const char* mode) noexcept
        : fp_(std::fopen(path, mode)) {}

    ~FileHandle() noexcept {
        if (fp_) std::fclose(fp_);
    }

    // Cấm copy để bảo đảm sở hữu độc quyền (unique ownership)
    FileHandle(const FileHandle&) = delete;
    FileHandle& operator=(const FileHandle&) = delete;

    // Move constructor & move assignment PHẢI gắn noexcept
    FileHandle(FileHandle&& other) noexcept
        : fp_(std::exchange(other.fp_, nullptr)) {}

    FileHandle& operator=(FileHandle&& other) noexcept {
        if (this != &other) {
            if (fp_) std::fclose(fp_);
            fp_ = std::exchange(other.fp_, nullptr);
        }
        return *this;
    }

    // C++23 Deducing this: một hàm duy nhất tự suy luận const/non-const & lvalue/rvalue
    template<typename Self>
    auto&& raw(this Self&& self) noexcept {
        return std::forward_like<Self>(self.fp_);
    }

    [[nodiscard]] explicit operator bool() const noexcept { return fp_ != nullptr; }
};
```

Tính năng **Deducing `this`** (P0847, chuẩn hóa trong **C++23**) loại bỏ triệt để sự lặp mã kinh điển khi phải viết 4 phiên bản nạp chồng (`&`, `const&`, `&&`, `const&&`) cho cùng một phương thức getter, đồng thời mở ra **lambda đệ quy không cần `std::function`** (`auto fib = [](this auto self, int n) { ... };`) và thay thế mẫu CRTP (Curiously Recurring Template Pattern) rườm rà bằng cú pháp trực quan hơn.

## 3. Concepts, Ranges Pipeline & Đa chiều không Sao chép (`std::mdspan`)

Trước C++20, việc ràng buộc tham số template phải dựa vào kỹ thuật SFINAE (`std::enable_if_t`), tạo ra các thông báo lỗi biên dịch dài hàng trăm dòng khi sai kiểu. **Concepts** cho phép mô tả đặc tả giao diện kiểu trực tiếp bằng biểu thức `requires`, đồng thời hỗ trợ cơ chế **subsumption** (ràng buộc chặt hơn tự động thắng trong phân giải nạp chồng mà không gây mơ hồ).

Trên nền Concepts, thư viện **C++20/23 Ranges** mang phong cách đường ống lười (lazy pipeline) vào C++ với chi phí runtime tiệm cận vòng lặp viết tay. Các bộ điều hợp (range adaptors) như `views::filter`, `views::transform`, `views::chunk`, `views::slide`, `views::zip` và `views::enumerate` (C++23) không cấp phát mảng trung gian; chúng chỉ ghép các iterator thành một đối tượng nhẹ và đánh giá từng phần tử khi duyệt. Đến C++23, `std::ranges::to<Container>()` bổ sung mảnh ghép còn thiếu để hiện thực hóa (materialize) đường ống lười thành container cụ thể.

Ở mảng tính toán khoa học, đồ họa và AI/ML, **C++23 `std::mdspan`** là bước ngoặt lớn: nó là góc nhìn đa chiều không sở hữu (multidimensional non-owning view) lên một vùng nhớ tuyến tính liên tục. `std::mdspan<ElementType, Extents, LayoutPolicy, AccessorPolicy>` tách rời hoàn toàn bốn trục thiết kế:
- **Extents**: kích thước từng chiều có thể hỗn hợp giữa tĩnh (compile-time) và động (runtime), ví dụ `std::extents<size_t, std::dynamic_extent, 4>` chỉ tốn 8 byte cho chiều động thay vì lưu cả hai chiều.
- **LayoutPolicy**: `std::layout_right` (row-major kiểu C/NumPy), `std::layout_left` (column-major kiểu Fortran/BLAS), `std::layout_stride` (bước nhảy tùy biến cho slicing tensor) hoặc layout tùy chọn kiểu Morton/Z-order.
- **AccessorPolicy**: kiểm soát cách đọc/ghi từng phần tử (ví dụ `std::aligned_accessor` trong C++26 giúp gợi ý lệnh SIMD căn chỉnh, hoặc atomic accessor).

```cpp
// C++23: Ranges lazy pipeline kết hợp std::mdspan đa chiều không cấp phát trung gian
#include <cstddef>
#include <mdspan>
#include <ranges>
#include <vector>

double trace_filtered_matrix(std::span<const double> raw_buf, std::size_t n) {
    // Ánh xạ bộ đệm phẳng 1D thành ma trận n x n kiểu row-major không copy
    std::mdspan<const double, std::dextents<std::size_t, 2>> mat(raw_buf.data(), n, n);

    // Đường ống lười C++23: lọc đường chéo chính có giá trị dương và bình phương
    auto diag_pos_sq = std::views::iota(std::size_t{0}, n)
        | std::views::transform([&](std::size_t i) { return mat[i, i]; }) // C++23 multidimensional []
        | std::views::filter([](double v) { return v > 0.0; })
        | std::views::transform([](double v) { return v * v; });

    double sum = 0.0;
    for (double x : diag_pos_sq) sum += x;
    return sum;
}
```

Lưu ý toán tử chỉ số đa chiều `mat[i, j]` là cú pháp mới của **C++23** (P2128), chấm dứt việc phải viết `mat(i, j)` bằng `operator()` hay proxy lồng nhau `mat[i][j]`. Sang **C++26**, hệ sinh thái này tiếp tục mở rộng với `std::submdspan` (cắt ma trận con $O(1)$) và `<linalg>` (giao diện BLAS chuẩn hóa chạy trực tiếp trên `mdspan`).

## 4. Phản xạ Tĩnh (Static Reflection P2996) & Hợp đồng (Contracts) trong C++26

Trong suốt hơn 40 năm, C++ thiếu khả năng tự kiểm tra cấu trúc kiểu tại thời điểm biên dịch (compile-time reflection), buộc cộng đồng phải phụ thuộc vào macro tiền xử lý cồng kềnh (`BOOST_DESCRIBE`), bộ sinh mã ngoài (`protoc`, `moc` của Qt, Unreal Header Tool), hoặc thủ thuật template dễ gãy.

Bước tiến lịch sử của **C++26** là việc WG21 thông qua đề xuất **P2996 (Reflection for C++26)** cùng vòng lặp mở rộng `template for` (P1306). Thay vì lưu metadata nặng nề lúc chạy (như Reflection của Java/C#), Reflection của C++26 diễn ra **100% ở thời điểm biên dịch** với chi phí runtime bằng 0:
- Toán tử phản xạ `^^Entity` (reflection operator) chuyển đổi một kiểu, biến, hàm hoặc enum thành giá trị hằng kiểu `std::meta::info` (chỉ tồn tại ở ngữ cảnh `consteval`).
- Các hàm chuẩn trong `std::meta` như `nonstatic_data_members_of(^^T, ctx)`, `identifier_of(r)`, `type_of(r)` cho phép truy vấn cấu trúc struct như thao tác trên mảng thông thường.
- Toán tử ghép ngược (splicer) `[: r :]` chuyển giá trị `std::meta::info` trở lại thành thực thể cú pháp C++ (tên kiểu, tên trường dữ liệu `obj.[:member:]`, hoặc lời gọi hàm).

```cpp
// C++26 (P2996 Reflection + P1306 template for): Tự động tuần tự hóa JSON zero-overhead
#include <meta>
#include <string>
#include <format>

struct Telemetry {
    int   node_id;
    float cpu_temp;
    bool  healthy;
};

template<typename T>
std::string to_json_c26(const T& obj) {
    std::string out = "{";
    bool first = true;
    constexpr auto ctx = std::meta::access_context::current();
    // Mở rộng tại compile-time: sinh thẳng chuỗi lệnh format từng trường, 0 vòng lặp runtime
    template for (constexpr auto mem : std::define_static_array(
                      std::meta::nonstatic_data_members_of(^^T, ctx))) {
        if (!first) out += ", ";
        first = false;
        out += std::format("\"{}\": {}", std::meta::identifier_of(mem), obj.[:mem:]);
    }
    out += "}";
    return out;
}
```

Song song với Reflection, **C++26** chuẩn hóa **Contracts (P2900)** với các mệnh đề `pre(...)`, `post(r: ...)`, `contract_assert(...)` cho phép kiểm chứng tiền/hậu điều kiện với các chế độ đánh giá cấu hình được (`ignore`, `observe`, `enforce`, `quick_enforce`) và **Erroneous Behavior (P2795)** biến việc đọc biến cục bộ chưa khởi tạo từ Undefined Behavior nguy hiểm thành hành vi sai lỗi có kiểm soát (khởi tạo bằng mẫu bit xác định khi không đánh dấu `[[indeterminate]]`).

:::concept Cơ chế Phản xạ Tĩnh P2996 vs RTTI & Quy tắc Biến đổi Giá trị (Value Categories)
Sự khác biệt cốt lõi giữa **C++26 Static Reflection (P2996)** và **RTTI (Run-Time Type Information)** nằm ở pha tồn tại và bố cục nhị phân:
- **RTTI** (`typeid`, `dynamic_cast`) bắt buộc trình biên dịch sinh bảng `std::type_info` trong phân đoạn `.rodata` và trỏ từ vtable của lớp đa hình; nó chỉ biết tên đã mã hóa (mangled name) và quan hệ kế thừa ở runtime, hoàn toàn mù về tên trường hay phương thức.
- **P2996** định nghĩa `std::meta::info` là một **consteval-only type** (kiểu chỉ được phép xuất hiện trong biểu thức đánh giá lúc biên dịch, không bao giờ có địa chỉ hay kích thước tồn tại trong tệp nhị phân đích). Trong ví dụ `to_json_c26`, vòng lặp `template for` được trình biên dịch trải phẳng (unroll) hoàn toàn thành 3 lệnh `std::format` nối tiếp trên `obj.node_id`, `obj.cpu_temp`, `obj.healthy`. Kết quả hợp ngữ sinh ra giống hệt mã viết tay — không có bảng reflection, không phân bổ từ điển tên trường lúc chạy.

Tương tự, hiểu đúng **Move Semantics** giúp tránh ảo tưởng rằng `std::move` "di chuyển dữ liệu": thực chất `std::move` chỉ chuyển đổi một **lvalue** thành **xvalue** để trình phân giải nạp chồng (overload resolution) chọn `T(T&&)` thay vì `T(const T&)`. Nếu kiểu `T` là `const`, `std::move(const_obj)` tạo ra `const T&&`, vốn **khớp ngược lại `T(const T&)`** và âm thầm thực hiện sao chép sâu thay vì di chuyển! Trong C++ hiện đại, trả về biến cục bộ theo giá trị (`return local_var;`) tự động kích hoạt NRVO (Named Return Value Optimization) hoặc implicit move; viết thừa `return std::move(local_var);` lại **phá hỏng NRVO** và buộc gọi move constructor không cần thiết.
:::
