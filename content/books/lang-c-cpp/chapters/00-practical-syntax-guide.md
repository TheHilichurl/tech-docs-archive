# Chương 0: Cẩm nang Cú pháp Thực tế C & C++ — Từ Số 0 đến Tự viết Chương trình

Nếu mở thẳng Chương 1, bạn sẽ gặp ngay các khái niệm chuyên sâu như ABI hay mô hình bộ nhớ. Chương 0 giúp người mới hiểu từng dấu câu, từ khóa dùng để làm gì, và giúp lập trình viên từ Python, JS hay Java viết được ngay chương trình chạy thực tế.

Tài liệu bao quát cả hai ngôn ngữ: **C** (chuẩn C17/C23 — tối giản, kiểm soát thủ công) và **C++** (chuẩn C++20/C++23 — kế thừa cú pháp C nhưng có sẵn chuỗi, mảng động và công cụ an toàn hơn).

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

C và C++ là ngôn ngữ **biên dịch**: bạn viết mã vào tệp `.c` hoặc `.cpp`, dịch ra tệp thực thi rồi mới chạy:
- **C**: `gcc -std=c23 -Wall -Wextra hello_io.c -o hello_io` (hoặc `-std=c17`), chạy `./hello_io` (`hello_io.exe` trên Windows).
- **C++**: `g++ -std=c++23 -Wall -Wextra hello_io.cpp -o hello_io` (hoặc `-std=c++20`), chạy `./hello_io`.

Cờ `-Wall -Wextra` bật cảnh báo để bắt sớm lỗi phổ biến. Dưới đây là chương trình I/O tối thiểu trong **C**:

```c
// hello_io.c — gcc -std=c17 -Wall -Wextra hello_io.c -o hello_io
#include <stdio.h>   // Nạp printf (in) và fgets/scanf (nhập)
#include <string.h>  // Nạp strcspn để xóa ký tự xuống dòng

/* Comment nhiều dòng dùng cặp gạch chéo-sao.
   main() là điểm bắt đầu bắt buộc của mọi chương trình C/C++. */
int main(void) {
    char name[64];   // Đủ chứa tối đa 63 ký tự + '\0' kết thúc chuỗi
    int age = 0;

    printf("Nhap ten cua ban: ");
    if (fgets(name, sizeof(name), stdin) != NULL) {
        name[strcspn(name, "\n")] = '\0'; // Bỏ dấu Enter ở cuối
    }
    printf("Nhap tuoi cua ban: ");
    if (scanf("%d", &age) != 1) age = 0;  // '&' lấy địa chỉ biến age

    printf("Xin chao %s! Ban %d tuoi.\n", name, age);
    return 0;        // 0 báo cho hệ điều hành là chạy thành công
}
```

Còn đây là bản **C++** hiện đại, gọn và an toàn hơn vì `std::string` tự co giãn độ dài:

```cpp
// hello_io.cpp — g++ -std=c++20 -Wall -Wextra hello_io.cpp -o hello_io
#include <iostream>  // Nạp std::cin và std::cout
#include <string>    // Nạp std::string và std::getline

int main() {
    std::string name;
    int age = 0;

    std::cout << "Nhap ten cua ban: ";
    std::getline(std::cin, name); // Đọc trọn một dòng gồm cả dấu cách

    std::cout << "Nhap tuoi cua ban: ";
    if (!(std::cin >> age)) age = 0; // '>>' đọc số nguyên vào age

    std::cout << "Xin chao " << name << "! Ban " << age << " tuoi.\n";
    return 0;
}
```

**Ý nghĩa từng thành phần:**
- `#include <...>`: Nạp thư viện chuẩn trước khi biên dịch.
- `// ...` và `/* ... */`: Ghi chú một dòng hoặc nhiều dòng; trình biên dịch bỏ qua.
- `{ ... }` và `;`: Ngoặc nhọn gom khối lệnh (không dùng thụt lề như Python); dấu `;` **bắt buộc** kết thúc mỗi câu lệnh.
- `printf` (C) dùng `%s` (chuỗi), `%d` (số nguyên), `%.2f` (số thực); C++ dùng `<<` xuất ra `std::cout` (C++23 có thêm `std::println("Xin chao {}!", name);` trong `<print>`). Tiền tố `std::` là không gian tên chuẩn C++.

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

C/C++ có **kiểu tĩnh**: biến phải có kiểu rõ ràng và nên khởi tạo ngay (`int n = 0;`) để tránh chứa giá trị rác.
- **Biến & Hằng**: Biến thường đổi được giá trị; `const` khóa chỉ đọc lúc chạy; `constexpr` (C++11+ và **C23**) là hằng biết trước lúc biên dịch (thay `#define`).
- **Suy luận `auto`**: C++ (và C23) cho phép `auto x = 19.5;` tự suy ra kiểu `double`.
- **Kiểu số**: `int` (32-bit, ~±2,1 tỷ), `int64_t` / `long long` (64-bit), `size_t` (không âm, cho độ dài/chỉ số), `double` (số thực mặc định), `float` (32-bit).
- **Logic, Ký tự & Chuỗi**: `bool` (`true`/`false`, có sẵn ở C++ và C23; C17 cần `<stdbool.h>`); `char` dùng nháy đơn `'A'`, chuỗi dùng nháy kép `"ABC"` (`char[]` ở C, `std::string` ở C++).
- **Rỗng & Tùy chọn**: `nullptr` (C++ và C23, thay `NULL`) là con trỏ rỗng; C++ có `std::optional<T>` cho giá trị có thể vắng mặt.
- **Ép kiểu**: Chia hai số nguyên luôn bỏ phần lẻ (`5 / 2 == 2`). Muốn ra `2.5`, viết `static_cast<double>(a) / b` (C++) hoặc `(double)a / b` (C).

```cpp
// types_demo.cpp — g++ -std=c++20 -Wall -Wextra types_demo.cpp -o types_demo
#include <cstdint>
#include <iostream>
#include <optional>
#include <string>

int main() {
    constexpr int MAX_RETRY = 3;         // Hằng biên dịch
    const double vat_rate = 0.08;        // Biến chỉ đọc lúc chạy
    int quantity = 5;
    int64_t big_total = 3'000'000'000LL; // Dấu ' giúp đọc số lớn
    auto unit_price = 19.5;              // Tự suy luận là double
    bool is_member = true;
    char grade = 'A';
    std::string item = "Ban phim co";

    double half_qty = static_cast<double>(quantity) / 2; // Ra 2.5 thay vì 2
    double total = quantity * unit_price * (1.0 + vat_rate);

    const char* note = nullptr;
    std::optional<int> discount = is_member ? std::optional<int>{10} : std::nullopt;

    int id = std::stoi("42");            // Chuỗi -> số nguyên
    std::string tag = "SP-" + std::to_string(id); // Số -> chuỗi

    std::cout << item << " [" << tag << "], hang " << grade
              << ", retry=" << MAX_RETRY << ", half=" << half_qty
              << ", big=" << big_total << ", tong=" << total << "\n";
    if (discount.has_value() && note == nullptr) {
        std::cout << "Uu dai: " << *discount << "%\n";
    }
    return 0;
}
```

*Bên C*: Không có `std::string`, `std::stoi` hay `std::optional`; bạn chuyển chuỗi sang số bằng `strtol`/`strtod` (`<stdlib.h>`), định dạng sang chuỗi bằng `snprintf` và dùng `(double)a / b` để ép kiểu.

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

- **Toán tử**: Số học `+`, `-`, `*`, `/`, `%` (chia dư số nguyên); gán gộp `+=`, `-=`, `++i`, `--i`; so sánh `==` (khác với phép gán `=`), `!=`, `<`, `<=`, `>`, `>=`; logic `&&` (VÀ), `||` (HOẶC), `!` (PHỦ ĐỊNH).
- **Rẽ nhánh**: `if (...) { ... } else if (...) { ... } else { ... }`, toán tử 3 ngôi `cond ? a : b`, và `switch (val)` cho giá trị nguyên/`char`/`enum` (luôn đặt `break;` cuối mỗi `case`).
- **Vòng lặp**: `for (int i = 0; i < n; ++i)` khi cần chỉ số; **range-based `for`** `for (const auto& x : ds)` (C++) để duyệt an toàn; `while` lặp theo điều kiện; `do { ... } while (...);` chạy ít nhất 1 lần. `break` thoát vòng lặp; `continue` sang lượt kế tiếp.

```c
// flow_control.c — gcc -std=c17 -Wall -Wextra flow_control.c -o flow_control
#include <stdio.h>

int main(void) {
    int scores[] = {95, 72, -1, 48, 999};
    int count = (int)(sizeof(scores) / sizeof(scores[0]));

    for (int i = 0; i < count; ++i) {
        int s = scores[i];
        if (s == 999) {
            printf("Ma dung 999 -> thoat.\n");
            break;
        }
        if (s < 0 || s > 100) {
            printf("Diem %d loi -> bo qua.\n", s);
            continue;
        }
        char rank = (s >= 85) ? 'A' : (s >= 70 ? 'B' : 'C');
        switch (rank) {
            case 'A': printf("Diem %d: Xuat sac\n", s); break;
            case 'B': printf("Diem %d: Kha\n", s);      break;
            default:  printf("Diem %d: Can co gang\n", s); break;
        }
    }

    int countdown = 3;
    while (countdown > 0) {
        printf("Dem nguoc: %d...\n", countdown);
        --countdown;
    }
    return 0;
}
```

Trong **C++**, vòng `for` đếm chỉ số ở trên viết gọn hẳn thành `for (int s : scores) { ... }` mà không cần tự tính `count`.

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hàm phải được khai báo trước khi gọi (đặt trên `main()` hoặc viết dòng nguyên mẫu `prototype;` ở đầu tệp). Hàm không trả về giá trị dùng kiểu `void`.

**Cách truyền tham số quan trọng nhất:**
- **Theo giá trị (`int x`, `std::string s`)**: Tạo bản sao; an toàn nhưng chậm nếu dữ liệu lớn.
- **Theo tham chiếu (chỉ có trong C++)**: `const T&` mượn trực tiếp để **chỉ đọc** (nhanh, không copy — mặc định nên dùng cho `std::string`/`std::vector`); `T&` cho phép sửa trực tiếp biến gốc.
- **Theo con trỏ (`int* p`)**: Dùng trong C để sửa biến gốc (truyền địa chỉ `&x`, sửa qua `*p`).
- **Tham số mặc định & Lambda (C++)**: C++ hỗ trợ `int width = 3` và hàm ẩn danh `[capture](params) { ... }` truyền cho thuật toán; C không có hai tính năng này.

```cpp
// functions_demo.cpp — g++ -std=c++20 -Wall -Wextra functions_demo.cpp -o fn
#include <algorithm>
#include <iostream>
#include <string>
#include <utility>
#include <vector>

std::pair<int, int> min_max(const std::vector<int>& nums); // Khai báo trước

void print_banner(const std::string& title, int width = 3) {
    for (int i = 0; i < width; ++i) std::cout << "=";
    std::cout << " " << title << " ";
    for (int i = 0; i < width; ++i) std::cout << "=";
    std::cout << "\n";
}

void apply_bonus(int& score, int bonus) { score += bonus; } // Sửa trực tiếp biến ngoài

int main() {
    print_banner("Ket qua"); // Dùng giá trị mặc định width = 3

    int my_score = 80;
    apply_bonus(my_score, 5);
    std::cout << "Diem moi: " << my_score << "\n";

    std::vector<int> values = {14, 3, 29, 8, 19};
    auto [low, high] = min_max(values); // Giải nén 2 giá trị trả về
    std::cout << "Min: " << low << ", Max: " << high << "\n";

    int threshold = 10;
    auto passed = std::count_if(values.begin(), values.end(),
        [threshold](int v) { return v >= threshold; }); // Lambda gọn tại chỗ
    std::cout << "So muc >= " << threshold << ": " << passed << "\n";
    return 0;
}

std::pair<int, int> min_max(const std::vector<int>& nums) {
    if (nums.empty()) return {0, 0};
    int lo = nums[0], hi = nums[0];
    for (int v : nums) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
    }
    return {lo, hi};
}
```

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

**C++** cung cấp sẵn các cấu trúc dữ liệu co giãn tự động trong STL:
- `std::vector<T>`: Mảng động ưu tiên số một (`push_back`, `.size()`, `[i]`, `.at(i)`, `.erase`).
- `std::unordered_map<K, V>`: Bảng băm Khóa → Giá trị (`.contains(k)` ở C++20+, `.erase(k)`).
- `std::set<T>` & `std::tuple<...>`: Tập hợp tự lọc trùng có thứ tự, và bộ giá trị giải nén bằng `auto [a, b, c] = ...`.
- `std::string`: Nối `+`/`+=`, cắt `.substr(pos, len)`, tìm `.find(...)`, cắt khoảng trắng và tách chuỗi bằng `std::stringstream`.

Ngược lại, **C** chỉ có mảng kích thước cố định và chuỗi `char[]` kết thúc bằng `'\0'` thao tác qua `<string.h>`.

```cpp
// collections_strings.cpp — g++ -std=c++20 -Wall -Wextra collections_strings.cpp -o cs
#include <iostream>
#include <set>
#include <sstream>
#include <string>
#include <tuple>
#include <unordered_map>
#include <vector>

std::string trim(const std::string& s) {
    size_t a = s.find_first_not_of(" \t\r\n");
    if (a == std::string::npos) return "";
    return s.substr(a, s.find_last_not_of(" \t\r\n") - a + 1);
}

std::vector<std::string> split(const std::string& s, char delim) {
    std::vector<std::string> out;
    std::stringstream ss(s);
    std::string part;
    while (std::getline(ss, part, delim)) out.push_back(trim(part));
    return out;
}

int main() {
    std::vector<std::string> tasks = {"Doc tai lieu", "Viet code"};
    tasks.push_back("Chay test");        // Thêm
    tasks[1] = "Viet code C++";          // Sửa
    tasks.erase(tasks.begin());          // Xóa phần tử đầu

    std::unordered_map<std::string, int> stock = {{"apple", 10}, {"milk", 4}};
    stock["bread"] = 7;                  // Thêm/cập nhật
    if (stock.contains("apple")) stock["apple"] -= 2;
    stock.erase("milk");                 // Xóa theo khóa

    std::set<int> ids = {30, 10, 20, 10}; // Còn {10, 20, 30}
    std::tuple<std::string, int, bool> user = {"An", 24, true};
    auto [uname, uage, active] = user;

    auto langs = split("  C23 , C++23 , Rust  ", ',');
    std::string joined;
    for (size_t i = 0; i < langs.size(); ++i) {
        if (i > 0) joined += " | ";
        joined += langs[i];
    }

    std::cout << "Task: " << tasks.front() << " | Tao: " << stock["apple"]
              << " | User: " << uname << " (" << uage << ")"
              << (active ? " [active]" : "") << "\n";
    std::cout << "Set: " << ids.size() << " | Joined: " << joined << "\n";
    return 0;
}
```

**Đối chiếu chuỗi C thuần (`<string.h>` & `<stdio.h>`):**

| Thao tác | C++ (`std::string`) | C (`char[]` + `<string.h>`) |
| :--- | :--- | :--- |
| Độ dài chuỗi | `s.size()` | `strlen(s)` |
| So sánh bằng | `a == b` | `strcmp(a, b) == 0` (không dùng `==`) |
| Nối / Định dạng | `a + " " + std::to_string(n)` | `snprintf(buf, sizeof(buf), "%s %d", a, n);` |
| Tách chuỗi | `std::getline(ss, part, ',')` | `strtok(buf, ",")` (sửa trực tiếp chuỗi gốc) |

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

- **`struct` và `class`**: `struct` gom nhiều trường thành một kiểu dữ liệu mới (`item.price` với biến thường, `p->price` với con trỏ). Trong C++, `struct` mặc định `public`, còn `class` mặc định `private` để giấu dữ liệu nội bộ và chỉ mở các hàm hợp lệ ở mục `public:`.
- **Header & Namespace**: Tách khai báo sang tệp `.h`/`.hpp` (kèm `#pragma once`), viết cài đặt ở `.c`/`.cpp`, rồi nạp bằng `#include "file.hpp"`. C++ dùng `namespace` để tránh trùng tên (và C++23 có thêm `import std;`, xem Chương 3).
- **Xử lý lỗi**: **C** trả về mã trạng thái (`0` = ổn, `-1` = lỗi) hoặc `NULL`/`nullptr` kèm `perror`. **C++** dùng `try { ... } catch (const std::exception& e)` quanh thao tác có thể ném lỗi (`std::stoi`, `std::stod`, `.at()`), hoặc trả `bool`/`std::optional`.

Ví dụ C dùng `typedef struct`, con trỏ `->` và mã trả về `0`/`-1`:

```c
// c_struct_error.c — gcc -std=c17 -Wall -Wextra c_struct_error.c -o c_err
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>

typedef struct {
    char name[32];
    int price_vnd;
} Product;

int parse_price(const char *text, int *out_price) {
    if (text == NULL || out_price == NULL) return -1;
    char *end = NULL;
    long val = strtol(text, &end, 10);
    if (end == text || *end != '\0' || val <= 0 || val > INT_MAX) return -1;
    *out_price = (int)val;
    return 0;
}

int main(void) {
    Product item;
    snprintf(item.name, sizeof(item.name), "%s", "Ca phe sua");
    if (parse_price("35000", &item.price_vnd) != 0) {
        fprintf(stderr, "Loi: gia khong hop le!\n");
        return 1;
    }
    const Product *p = &item;
    printf("San pham: %s | Gia: %d VND\n", p->name, p->price_vnd);
    return 0;
}
```

### Bài tập Tổng hợp Hoàn chỉnh (C++): Thống kê Chi tiêu từ Dữ liệu Thô

Chương trình 44 dòng dưới đây kết hợp `struct`, hàm tham chiếu, `std::vector`, `std::unordered_map`, vòng lặp `for`, bắt lỗi bằng `try/catch` và in báo cáo căn cột:

```cpp
// expense_tracker.cpp — g++ -std=c++20 -Wall -Wextra expense_tracker.cpp -o tracker
#include <exception>
#include <iomanip>
#include <iostream>
#include <string>
#include <unordered_map>
#include <vector>

struct Expense { std::string category; double amount; };

bool parse_expense(const std::string& line, Expense& out, std::string& err) {
    size_t sep = line.find(':');
    if (sep == std::string::npos || sep == 0 || sep + 1 >= line.size()) {
        err = "Sai dinh dang 'Muc:Tien'"; return false;
    }
    try {
        size_t idx = 0;
        double val = std::stod(line.substr(sep + 1), &idx);
        if (idx != line.size() - sep - 1 || val <= 0.0) {
            err = "So tien phai duong va chi gom chu so"; return false;
        }
        out = {line.substr(0, sep), val};
        return true;
    } catch (const std::exception& e) { err = e.what(); return false; }
}

int main() {
    std::vector<std::string> raw = {"An uong:12.5", "Di lai:4.2", "Loi:abc", "An uong:8.3", "Sach:-5"};
    std::unordered_map<std::string, double> by_cat;
    double total = 0.0;
    for (const auto& entry : raw) {
        Expense item; std::string err;
        if (!parse_expense(entry, item, err)) {
            std::cerr << "[Bo qua] '" << entry << "' -> " << err << "\n"; continue;
        }
        by_cat[item.category] += item.amount;
        total += item.amount;
    }
    std::cout << "--- BAO CAO CHI TIEU ---\n" << std::fixed << std::setprecision(2);
    for (const auto& [cat, sum] : by_cat)
        std::cout << std::left << std::setw(12) << cat << ": " << sum << " USD\n";
    std::cout << "Tong cong   : " << total << " USD\n";
    return 0;
}
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Nhầm `=` (gán) với `==` (so sánh)**: `if (x = 5)` luôn đúng và ghi đè `x`. Luôn bật `-Wall -Wextra` để trình biên dịch cảnh báo.
2. **Quên `break;` trong `switch`**: Thiếu `break;` khiến chương trình chạy trôi xuống các `case` bên dưới.
3. **Chia số nguyên mất phần lẻ**: `5 / 2` ra `2`; viết `static_cast<double>(a) / b` (C++) hoặc `(double)a / b` (C).
4. **So sánh chuỗi C bằng `==`**: `char[]` dùng `==` là so địa chỉ; bên C dùng `strcmp(a, b) == 0`, bên C++ dùng `std::string`.
5. **Trôi `std::getline` sau `std::cin >>`**: Dấu `\n` còn sót làm `getline` đọc chuỗi rỗng; gọi `std::cin.ignore();` trước `std::getline`.
6. **Biến chưa khởi tạo hoặc vượt biên mảng**: Gây *Undefined Behavior* (crash ngẫu nhiên); luôn gán giá trị đầu và ưu tiên `std::vector`.
:::

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Bảng dưới đây đối chiếu nhanh cú pháp **C** (`C17/C23`) và **C++** (`C++20/C++23`) theo 14 nhóm tác vụ cốt lõi để bạn tra cứu và viết mã ngay.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi tạo & chạy / biên dịch (CLI) | `C: gcc -std=c23 -Wall -Wextra main.c -o app && ./app` · `C++: g++ -std=c++23 -Wall -Wextra main.cpp -o app && ./app` | Biên dịch kèm cảnh báo phổ biến và chạy tệp thực thi (`app.exe` trên Windows). |
| Chú thích mã nguồn (Comment) | `// Ghi chú 1 dòng` · `/* Ghi chú nhiều dòng */` | Dùng giống nhau ở cả C và C++; trình biên dịch bỏ qua hoàn toàn. |
| Nhập thư viện / Header / Module | `C: #include <stdio.h>` · `C++: #include <iostream>` · `#include "my_lib.hpp"` · `C++23: import std;` | `<...>` nạp thư viện chuẩn, `"..."` nạp header nội bộ; C++20/23 hỗ trợ Modules. |
| Điểm khởi chạy & khối lệnh | `C: int main(void) { return 0; }` · `C++: int main() { return 0; }` | Chương trình bắt đầu từ `main`; khối lệnh bọc trong `{ ... }`, kết thúc lệnh bằng `;`. |
| Tạo biến & suy luận kiểu | `int n = 0; const int ro = 5;` · `C++/C23: auto rate = 0.08;` | Luôn khởi tạo biến để tránh giá trị rác; `const` chỉ đọc lúc chạy; `auto` tự suy kiểu. |
| Khai báo hằng số biên dịch | `C17: #define MAX 64` · `C23/C++: constexpr int MAX = 64;` | `constexpr` giữ kiểm tra kiểu và phạm vi chặt chẽ, ưu tiên dùng thay `#define`. |
| Kiểu cơ bản & ép kiểu tường minh | `int64_t id = 1; bool ok = true;` · `C: (double)a / b` · `C++: static_cast<double>(a) / b` | Ép kiểu tránh chia nguyên mất phần lẻ (`5 / 2 == 2`); C17 cần `<stdbool.h>` cho `bool`. |
| Chuỗi ký tự & đổi chuỗi ↔ số | `C: char s[32] = "42"; long n = strtol(s, NULL, 10);` · `C++: std::string s = "42"; int n = std::stoi(s);` | Chuỗi C kết thúc `'\0'` (so bằng `strcmp(a, b) == 0`); C++ dùng `std::string` (`a == b`). |
| Nhập / Xuất (I/O) & định dạng | `C: fgets(buf, sizeof(buf), stdin); printf("%s: %.2f\n", s, x);` · `C++: std::getline(std::cin, s); std::cout << s;` | `fgets` đọc trọn dòng an toàn; C++23 có thêm `std::println("{}: {:.2f}", s, x);` (`<print>`). |
| Rẽ nhánh `if` / `else` & 3 ngôi | `if (x > 0) { ... } else if (x == 0) { ... } else { ... }` · `auto tag = ok ? "Y" : "N";` | Điều kiện đặt trong `(...)`; phép logic dùng `&&`, `\|\|`, `!`. |
| Rẽ nhánh nhiều giá trị (`switch`) | `switch (cmd) { case 1: ...; break; default: ...; }` | Nhận số nguyên/`char`/`enum`; nhớ đặt `break;` cuối mỗi nhánh để tránh trôi lệnh. |
| Vòng lặp đếm & duyệt danh sách | `for (int i = 0; i < n; ++i) { ... }` · `C++: for (const auto& x : items) { ... }` | Range-based `for` kèm `const auto&` trong C++ duyệt an toàn mà không sao chép phần tử. |
| Vòng lặp điều kiện (`while` / `do-while`) | `while (cond) { ... }` · `do { ... } while (cond);` | `while` kiểm tra trước; `do-while` chạy ít nhất 1 lần (`break` thoát, `continue` qua lượt). |
| Định nghĩa hàm & truyền tham số | `C: void bump(int *p) { (*p)++; }` · `C++: void bump(int& x, int step = 1) { x += step; }` | C truyền con trỏ `&x` để sửa biến gốc; C++ ưu tiên `&` (sửa) và `const T&` (chỉ đọc). |
| Hàm ẩn danh (Lambda) & Con trỏ hàm | `C: int (*op)(int) = sq;` · `C++: auto ok = [lim](int x) { return x >= lim; };` | C truyền callback qua con trỏ hàm; C++ dùng lambda `[capture](params){ ... }` tại chỗ. |
| Kiểu tự định nghĩa (`struct`, `enum`, `class`) | `C: typedef struct { int id; } User;` · `C++: struct User { int id; }; class Bank { int bal = 0; public: int get() const; };` | `struct` mặc định `public`, `class` (C++) mặc định `private`; `enum class` tránh trùng tên hằng. |
| Header & Không gian tên (`namespace`) | `// user.hpp: #pragma once` · `C++: namespace app { void run(); }` | `#pragma once` chống nạp trùng header; `namespace` ngăn xung đột tên hàm và kiểu toàn cục. |
| Mảng động & Vector (`List`) | `C: int *a = malloc(n * sizeof(int)); free(a);` · `C++: std::vector<int> v = {1, 2}; v.push_back(3);` | C tự cấp phát và `free(a)` thủ công; C++ dùng `std::vector` tự quản lý kích thước theo RAII. |
| Từ điển (`Map`) & Tập hợp (`Set`) | `C++: std::unordered_map<std::string, int> m = {{"k", 1}}; m.contains("k");` · `std::set<int> st;` | Tra cứu O(1) theo khóa (`.contains` từ C++20); C thuần tự cài hoặc dùng thư viện ngoài. |
| Xử lý lỗi & Giá trị tùy chọn | `C: if (res != 0) { perror("err"); return -1; }` · `C++: try { ... } catch (const std::exception& e) { ... }` · `std::optional<int>` | C kiểm tra mã lỗi/`NULL`/`errno`; C++ dùng `try/catch` hoặc `std::expected` (C++23). |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã nắm vững cú pháp ở Chương 0, bạn có thể đọc tiếp lộ trình chuyên sâu:
- **Chương 1 (`Core Syntax`)**: Nâng cấp lên **C23** (`_BitInt`, `typeof`, `enum` có kiểu nền) và **C++23/26** (`std::span`, `std::string_view`, `std::variant`, Templates/Concepts).
- **Chương 2 (`Idioms`)**: Làm chủ **RAII** (tự dọn bộ nhớ/tệp), Move Semantics và Ranges.
- **Chương 3 (`Errors, Modules & Toolchain 2026`)**: Chuyển sang `std::expected`, C++20 Modules (`import std;`), CMake/Ninja, vcpkg/Conan và Sanitizers.
- **Chương 4 (`Memory & ABI`)**: Giải phẫu bố cục `struct`, `vector`, `class` trên Stack/Heap và ABI.
- **Chương 5 & Chương 6**: Đa luồng (`std::jthread`, atomics), FFI chuẩn C và phản biện lựa chọn kiến trúc C/C++.
:::
