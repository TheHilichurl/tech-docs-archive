# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

C (chuẩn mới nhất **ISO/IEC 9899:2024 — C23**) và C++ (chuẩn **C++23** và bản đặc tả **C++26**) chia sẻ chung lớp cú pháp bề mặt nhưng vận hành trên hai máy trừu tượng (abstract machine) và hai hệ kiểu (type system) đã phân kỳ sâu sắc. Nếu C23 giữ triết lý tối giản hóa tầng trừu tượng để ánh xạ gần như 1-đối-1 xuống mã máy và ABI hệ điều hành, thì C++23/26 xây dựng hệ thống kiểu tĩnh mạnh hơn, cho phép tính toán tại thời điểm biên dịch (compile-time evaluation) và tạo trừu tượng chi phí bằng không (zero-overhead abstraction) thông qua đơn hình hóa (monomorphization).

## 1. Biến, Bất biến & Thời điểm Đánh giá (`const`, `constexpr`, `consteval`, `constinit`)

Trong cả C23 lẫn C++23/26, biến mặc định là khả biến (mutable). Từ khóa `const` chỉ thiết lập hợp đồng chỉ đọc thông qua đường dẫn truy cập (access path) tại thời điểm biên dịch, chứ không đồng nghĩa dữ liệu nằm trong vùng nhớ chỉ đọc `.rodata` hay bất biến thực sự — trừ khi đối tượng gốc được khai báo `const` hoặc `constexpr`.

Điểm ngoặt của **C23** là lần đầu tiên đưa `constexpr` (chỉ áp dụng cho đối tượng, chưa áp dụng cho hàm) và `auto` (suy luận kiểu từ biểu thức khởi tạo, thay thế hoàn toàn nghĩa storage-class lỗi thời từ C89) vào ngôn ngữ C chuẩn. Trước C23, hằng số thực sự trong C dùng làm kích thước mảng hay nhãn `case` buộc phải khai báo qua macro `#define` hoặc `enum` (vốn bị giới hạn trong phạm vi `int`). Ngược lại, **C++20/23/26** phân tầng rõ ràng ba mức đánh giá hằng:

- `constexpr`: có thể đánh giá tại compile-time hoặc runtime tùy ngữ cảnh; từ C++20 hỗ trợ cấp phát động ngắn hạn (`std::vector`, `std::string`) bên trong hàm `constexpr` miễn là bộ nhớ được giải phóng trước khi thoát biểu thức hằng.
- `consteval` (immediate function): bắt buộc đánh giá tại compile-time, lỗi biên dịch nếu rơi xuống runtime.
- `constinit`: đảm bảo biến có thời gian sống tĩnh (static/thread storage duration) được khởi tạo tĩnh tại compile-time, triệt tiêu hoàn toàn lỗi thứ tự khởi tạo tĩnh (*Static Initialization Order Fiasco*) mà vẫn giữ khả năng thay đổi giá trị lúc chạy.

Về rẽ nhánh con trỏ rỗng, **C23** chính thức chuẩn hóa `nullptr` với kiểu riêng `nullptr_t`, chấm dứt sự nhập nhằng kéo dài nhiều thập kỷ của macro `NULL` (vốn có thể mở rộng thành `0` kiểu `int` hoặc `(void*)0`, gây sai lệch khi truyền vào hàm variadic `...` hoặc `typeof`). C23 cũng cho phép khởi tạo rỗng thống nhất `T x = {};` (zero-initialization cho mọi kiểu, kể cả VLA và struct lồng nhau) thay vì cú pháp `{0}` hay sinh cảnh báo thiếu trường.

## 2. Hệ Kiểu Nguyên thủy, Hợp thành & Kiểu Số nguyên Chính xác theo Bit (`_BitInt`)

Hệ kiểu số nguyên kinh điển (`short`, `int`, `long`, `long long`) chỉ quy định độ rộng tối thiểu theo mô hình dữ liệu nền tảng (**LP64** trên Linux/macOS 64-bit có `long` = 8 byte; **LLP64** trên Windows x64 có `long` = 4 byte). Trong mã hệ thống thực chiến, lập trình viên dùng các kiểu định cỡ cố định từ `<stdint.h>` / `<cstdint>` (`int8_t`..`uint64_t`, `size_t`, `uintptr_t`).

Bắt đầu từ **C23**, chuẩn bổ sung kiểu nguyên thủy mới mang tính đột phá cho phần cứng, mật mã học và FPGA/DSP: **`_BitInt(N)`** (và `unsigned _BitInt(N)`). Kiểu này cho phép khai báo số nguyên chính xác đến từng bit với độ rộng tùy ý $N$ lên đến `BITINT_MAXWIDTH` (thường từ 128 bit đến 8.388.608 bit trên Clang/GCC), và **không chịu quy tắc thăng cấp số nguyên ngầm định (integer promotion)** sang `int` như `short` hay `char`. Nhờ vậy, phép toán trên `unsigned _BitInt(256)` cho mật mã đường cong Elliptic không cần thư viện bignum cồng kềnh mà được trình biên dịch hạ trực tiếp xuống chuỗi lệnh `ADC`/`MULX` tối ưu.

```c
// Chuẩn C23: _BitInt, typeof, constexpr, nullptr, enum có kiểu nền cố định
#include <stdint.h>
#include <stddef.h>
#include <stdio.h>

enum PacketFlags : uint8_t {   // C23: chỉ định underlying type cho enum
    FLAG_NONE = 0x00,
    FLAG_SYN  = 0x01,
    FLAG_ACK  = 0x02,
    FLAG_FIN  = 0x04
};

constexpr size_t MAX_SLOTS = 64; // C23: hằng số thực thụ, có kiểu và phạm vi

// Macro an toàn kiểu bằng typeof (C23), tránh đánh giá biểu thức 2 lần
#define CLAMP_C23(val, lo, hi) ({          \
    typeof(val) _v = (val);                \
    typeof(lo)  _l = (lo);                 \
    typeof(hi)  _h = (hi);                 \
    _v < _l ? _l : (_v > _h ? _h : _v);    \
})

typedef struct {
    unsigned _BitInt(128) trace_id;        // Số nguyên 128-bit chuẩn hóa
    enum PacketFlags      flags;
    uint16_t              payload_len;
} FrameHeader;

void inspect_header(const FrameHeader *hdr) {
    if (hdr == nullptr) return;            // C23 nullptr có kiểu nullptr_t
    auto len = hdr->payload_len;           // C23 auto suy luận uint16_t
    typeof_unqual(*hdr) local_copy = {};   // C23 bỏ const qualifier & zero-init
    local_copy.payload_len = (uint16_t)CLAMP_C23(len, 0u, 1500u);
    printf("len=%u flags=0x%02x\n", local_copy.payload_len, hdr->flags);
}
```

Về kiểu hợp thành (compound types):
- **Struct & Union**: `struct` gom các trường liên tiếp có căn chỉnh (alignment); `union` xếp chồng các trường lên cùng địa chỉ gốc (chỉ một thành viên được phép hoạt động tại một thời điểm — đọc thành viên khác trong C++ là Undefined Behavior, còn trong C được phép đọc biểu diễn byte trừ trap representation). Trong C++, `std::variant<Ts...>` thay thế tagged union viết tay bằng kiểu tổng (sum type) an toàn kiểu, đi kèm `std::visit`.
- **Enum**: C23 hỗ trợ chỉ định kiểu nền (`enum E : uint16_t`) nhưng hằng enum vẫn rò rỉ ra phạm vi ngoài và tự ép kiểu sang số nguyên. C++ sử dụng `enum class E : uint16_t` để cô lập tên và cấm chuyển đổi ngầm sang `int` (từ C++23 dùng `std::to_underlying(e)` để lấy giá trị số nguyên tường minh).
- **Con trỏ & Tham chiếu**: C chỉ có con trỏ (`T*`) và `restrict` (cam kết không chồng lấp vùng nhớ để compiler tối ưu vector hóa). C++ bổ sung lvalue reference (`T&` — không null, không gán lại đích trỏ) và rvalue reference (`T&&` — gắn kết với đối tượng tạm hoặc đối tượng sắp hủy để hỗ trợ di chuyển tài nguyên).

## 3. Chuỗi, Slice & Cấu trúc Collection Hiện đại

Trong C, chuỗi chỉ là quy ước vùng nhớ `char[]` kết thúc bằng byte `'\0'` (null-terminated string). Việc tính độ dài bằng `strlen` tốn $O(n)$ và mảng tĩnh luôn bị thoái hóa thành con trỏ (array-to-pointer decay) khi truyền vào hàm, đánh mất thông tin kích thước — nguyên nhân gốc rễ của hàng loạt lỗ hổng tràn bộ đệm (buffer overflow).

C++ hiện đại tách bạch rạch ròi giữa **chủ sở hữu vùng nhớ (owning container)** và **góc nhìn mượn không sở hữu (non-owning view/slice)**:
- `std::string` sở hữu bộ đệm động với tối ưu hóa chuỗi ngắn (**SSO — Small String Optimization**, lưu chuỗi $\le 15$–$22$ byte trực tiếp trên stack không gọi `malloc`). `std::string_view` (C++17) chỉ là cặp fat pointer `{const char* ptr, size_t len}` kích thước 16 byte, cho phép cắt lát (slicing) $O(1)$ không cấp phát heap, nhưng **không đảm bảo kết thúc bằng `'\0'`**.
- `std::span<T, Extent>` (C++20) là lát cắt liên tục tổng quát trên mảng C, `std::array`, hoặc `std::vector`. Với `Extent` động (`std::dynamic_extent`), `std::span` chiếm 16 byte; với `Extent` tĩnh (`std::span<const uint8_t, 32>`), kích thước thu về đúng 8 byte (một con trỏ thuần) nhưng kiểm tra biên độ dài tại compile-time.
- Các collection cốt lõi trong STL gồm: `std::vector<T>` (mảng động liên tục, mặc định ưu tiên số một vì thân thiện CPU cache), `std::array<T, N>` (mảng kích thước cố định trên stack, không decay thành con trỏ), `std::deque<T>` (mảng các khối cố định), `std::flat_map` / `std::flat_set` (mới trong **C++23**, bộ điều hợp lưu khóa-giá trị trên hai mảng liên tục đã sắp xếp thay vì cây đỏ-đen cấp phát từng nút như `std::map`), và `std::inplace_vector<T, N>` (mới trong **C++26**, mảng động dung lượng tối đa $N$ nằm hoàn toàn trên stack, không bao giờ gọi heap).

```cpp
// C++23: Non-owning views (span, string_view), flat_map, structured bindings & std::variant
#include <array>
#include <cstdint>
#include <ranges>
#include <span>
#include <string_view>
#include <variant>
#include <vector>

struct TcpEvent  { uint16_t port; uint32_t seq; };
struct UdpEvent  { uint16_t port; std::span<const std::byte> payload; };
struct CloseEvent { int err_code; };
using NetEvent = std::variant<TcpEvent, UdpEvent, CloseEvent>;

template<class... Ts>
struct Overloaded : Ts... { using Ts::operator()...; }; // Idiom pattern-matching C++17/20/23

constexpr uint32_t checksum_slice(std::span<const uint8_t> buf) noexcept {
    uint32_t acc = 0;
    for (uint8_t b : buf) acc = (acc << 5) - acc + b;
    return acc;
}

int dispatch_event(const NetEvent& ev, std::string_view tag) {
    // Khai báo biến cục bộ trực tiếp trong if (init-statement C++17+)
    if (auto prefix = tag.substr(0, 3); prefix == "DBG") {
        // Xử lý nhanh không cấp phát bộ nhớ
    }
    return std::visit(Overloaded{
        [](const TcpEvent& t)   { return static_cast<int>(t.port + t.seq); },
        [](const UdpEvent& u)   { return static_cast<int>(u.payload.size()); },
        [](const CloseEvent& c) { return -c.err_code; }
    }, ev);
}
```

## 4. Điều khiển Luồng, Khớp Mẫu & Biểu thức Lambda / Generics

Cả C23 và C++23 duy trì các cấu trúc rẽ nhánh và vòng lặp có cấu trúc (`if`/`else`, `switch`, `for`, `while`, `do-while`, `goto`). Tuy nhiên, C++23 mang lại độ biểu đạt cao hơn đáng kể ở tầng biên dịch:
- **Rẽ nhánh tĩnh `if constexpr`**: Loại bỏ hoàn toàn nhánh không thỏa mãn điều kiện hằng ở pha instantiate template, giúp nhánh bị loại không cần phải hợp lệ về mặt kiểu cho kiểu `T` hiện tại — giảm mạnh nhu cầu dùng kỹ thuật SFINAE rối rắm.
- **Structured bindings (`auto [k, v] = pair;`)**: Giải cấu trúc tuple, `std::pair`, mảng tĩnh hoặc struct public trực tiếp thành các biến có tên; từ C++26 hỗ trợ pack binding `auto [first, ...rest] = tuple;`.
- **Switch & Attributes**: Nhãn `case` mặc định rơi xuống (fallthrough) nếu thiếu `break`; dùng `[[fallthrough]]` để khai báo ý định tường minh và `[[likely]]`/`[[unlikely]]` (C++20) hoặc `std::unreachable()` (C++23) / `unreachable()` (C23) để dẫn hướng tối ưu hóa bố cục khối cơ bản (basic block layout) của trình biên dịch.
- **Pattern Matching**: C++ chưa đưa cú pháp `inspect` (P2688) vào C++26, nên mẫu thực chiến chuẩn mực là kết hợp `std::variant` + `std::visit` + struct `Overloaded` (như ví dụ trên), trong đó trình biên dịch hạ xuống bảng nhảy (jump table) dựa trên chỉ số `index()` của variant với chi phí tương đương `switch`.

Về **Hàm, Closure và Generics**:
- C không có closure hay generics kiểu đơn hình hóa thực thụ; C11/C23 dùng `_Generic(expr, type1: fn1, ...)` để mô phỏng đa hình chọn hàm tại compile-time dựa trên kiểu tĩnh của biểu thức, cùng với con trỏ hàm + `void* user_data` cho callback.
- C++ triển khai closure thông qua **Lambda expression** (`[capture]<typename T>(params) noexcept -> Ret { ... }`). Mỗi lambda thực chất được trình biên dịch sinh thành một lớp ẩn danh (anonymous functor class) duy nhất chứa các biến capture làm trường dữ liệu và nạp chồng `operator()`. Một lambda không capture chuyển đổi ngầm được thành con trỏ hàm C thuần.
- Generics trong C++ là **Templates** kết hợp **Concepts (C++20)** và cú pháp rút gọn (abbreviated function template) với `auto` có ràng buộc:

```cpp
// C++20/23: Abbreviated constrained template, generic lambda & compile-time branching
#include <concepts>
#include <cstdint>
#include <type_traits>

template<typename T>
concept NumericBuffer = requires(const T& buf) {
    { buf.data() } -> std::convertible_to<const typename T::value_type*>;
    { buf.size() } -> std::convertible_to<std::size_t>;
    requires std::is_arithmetic_v<typename T::value_type>;
};

// Cú pháp hàm generic ngắn gọn kết hợp concept & if constexpr
auto sum_scaled(const NumericBuffer auto& buf, auto factor) noexcept {
    using Elem = typename std::remove_cvref_t<decltype(buf)>::value_type;
    using Acc  = std::common_type_t<Elem, decltype(factor)>;

    Acc total{};
    // Generic lambda (C++20 template head) được compiler inline 100%
    auto accumulate = [&total, factor]<typename U>(U x) noexcept {
        if constexpr (std::floating_point<Acc>) {
            total += static_cast<Acc>(x) * static_cast<Acc>(factor);
        } else {
            total += static_cast<Acc>(x) * static_cast<Acc>(factor);
        }
    };
    for (std::size_t i = 0; i < buf.size(); ++i) accumulate(buf.data()[i]);
    return total;
}
```

:::concept Cơ chế Kiểm tra Kiểu, Hai pha Tìm kiếm Tên & Đơn hình hóa Template
Hệ kiểu của C và C++ hoàn toàn khác nhau ở cách xử lý kiểm tra kiểu và sinh mã:

1. **Chuyển đổi ngầm định & Integer Promotion (C và C++)**: Mọi phép toán số học trên kiểu nhỏ hơn `int` (như `uint8_t`, `int16_t`) đều tự động thăng cấp lên `int` trước khi thực thi (`uint8_t a = 200, b = 200; auto c = a + b;` tạo ra `int` = 400). Riêng `_BitInt(N)` trong C23 là ngoại lệ cố ý không bị thăng cấp lên `int`, giữ nguyên độ rộng chính xác $N$ bit.
2. **Suy luận kiểu `typeof` (C23) vs `decltype`/`auto` (C++)**: `typeof(expr)` của C23 giữ nguyên toàn bộ qualifiers (`const`, `volatile`, `_Atomic`), còn `typeof_unqual(expr)` tước bỏ chúng — tương đương `std::remove_cv_t<decltype(expr)>`. Trong C++, `auto` tuân theo quy tắc suy luận tham số template (tước bỏ reference và top-level `const`), trong khi `decltype(auto)` giữ nguyên cả value category lẫn qualifiers.
3. **Two-Phase Name Lookup & Monomorphization trong C++**: Khi phân tích một template, trình biên dịch thực hiện 2 pha. Ở **Pha 1** (định nghĩa template), trình biên dịch chỉ kiểm tra cú pháp và tìm kiếm các tên không phụ thuộc (non-dependent names). Ở **Pha 2** (khởi tạo — instantiation tại điểm gọi với kiểu cụ thể `T`), trình biên dịch mới kiểm tra các tên phụ thuộc vào `T`, đánh giá biểu thức `requires` của Concepts, chọn bản chuyên biệt hóa phù hợp nhất (partial ordering / subsumption), rồi **sinh ra một bản mã máy riêng biệt cho từng tổ hợp tham số kiểu**. Đây là cơ chế monomorphization giúp loại bỏ hoàn toàn boxing/vtable runtime, nhưng đổi lại làm phình kích thước nhị phân (code bloat) và tăng thời gian biên dịch.
:::

## 5. Khác biệt Ngầm định Cần Lưu ý Giữa C23 và C++23

Dù C++ kế thừa phần lớn cú pháp C, nhiều cấu trúc có nghĩa khác nhau khi biên dịch bằng trình biên dịch C23 (`gcc -std=c23`) so với C++23 (`g++ -std=c++23`):

| Đặc trưng | C23 (`ISO/IEC 9899:2024`) | C++23 (`ISO/IEC 14882:2024`) | Hệ quả thực chiến |
| :--- | :--- | :--- | :--- |
| Kích thước ký tự `'a'` | `sizeof('a') == sizeof(int)` (4 byte) | `sizeof('a') == 1` (`char`) | Ảnh hưởng nạp chồng hàm và macro kích thước |
| Hàm không tham số `void f();` | Từ C23: nghĩa là `void f(void)` (đã bỏ K&R prototype) | Luôn có nghĩa không nhận tham số | C23 cuối cùng đồng bộ với C++ ở điểm này |
| Ép kiểu từ `void*` | Ngầm định hợp lệ (`int* p = malloc(4);`) | Lỗi biên dịch, bắt buộc `static_cast<int*>` | Mã header chia sẻ cần cast tường minh |
| `struct Foo` | Phải viết `struct Foo x;` trừ khi có `typedef` | `Foo x;` trực tiếp trong cùng namespace | Header C dùng `typedef struct Foo Foo;` |
| Biến `const` toàn cục | Có external linkage mặc định | Có internal linkage mặc định | Trong C++, hằng trong header không gây trùng symbol |
| `_BitInt(N)` & `#embed` | Đã chuẩn hóa chính thức trong C23 | `#embed` vào **C++26**; `_BitInt` chưa chuẩn hóa | Kiểm tra feature-test macro khi viết mã liên ngôn ngữ |
