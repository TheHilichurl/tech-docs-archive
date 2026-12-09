# Chương 0: Cẩm nang Cú pháp Thực tế PHP 8.3/8.4 — Từ Số 0 đến Tự viết Chương trình

Nếu bạn mới bắt đầu học lập trình hoặc đã quen Python, JavaScript, Java hay C# và muốn viết được ngay chương trình PHP chạy thật trước khi đào sâu vào bộ nhớ và kiến trúc nội tại ở Chương 1–6, đây là chương dành cho bạn.

PHP hiện đại (**8.3 / 8.4**) chạy tốt cả trên dòng lệnh (CLI) lẫn web, có cú pháp họ C rõ ràng, kiểm tra kiểu chặt chẽ và bộ hàm xử lý chuỗi/mảng rất đầy đủ. Chương này tập trung vào **từng ký hiệu, từ khóa dùng để làm gì** và cách viết mã chạy được ngay.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

PHP là ngôn ngữ thông dịch: lưu mã vào tệp `.php` rồi gọi `php` để chạy trực tiếp, không cần bước biên dịch riêng.

```bash
php -v                  # Kiểm tra phiên bản PHP (khuyến nghị 8.3+)
php -l hello.php        # Kiểm tra nhanh lỗi cú pháp mà không chạy mã
php hello.php           # Chạy tệp PHP qua dòng lệnh (CLI)
```

Cấu trúc tối giản của một tệp PHP chuẩn:
- **`<?php` (Thẻ mở)**: Báo hiệu mã PHP bắt đầu. Với tệp chỉ chứa mã PHP, **không viết thẻ đóng `?>` ở cuối tệp** để tránh rò rỉ khoảng trắng thừa gây lỗi HTTP header.
- **`declare(strict_types=1);`**: Bật kiểm tra kiểu nghiêm ngặt cho tệp (không tự ép chuỗi `'42'` thành số `42` khi gọi hàm).
- **Dấu `;`**: Bắt buộc kết thúc mỗi câu lệnh.
- **Comment**: `//` (1 dòng, phổ biến nhất), `#` (1 dòng kiểu shell; lưu ý `#[...]` là Attribute trong PHP 8), `/* ... */` (nhiều dòng) và `/** ... */` (DocBlock cho IDE).
- **Xuất dữ liệu**: `echo` in chuỗi; `printf` in theo mẫu (`%s` chuỗi, `%d` số nguyên); `PHP_EOL` xuống dòng chuẩn hệ điều hành; `var_dump(...)` in cả **kiểu lẫn giá trị** để debug.
- **Nhập CLI (`fgets(STDIN)`)**: Đọc một dòng từ bàn phím; bọc `trim((string) fgets(STDIN))` để bỏ ký tự Enter ở cuối và xử lý an toàn nếu luồng đóng.

```php
<?php

declare(strict_types=1); // Bật kiểm tra kiểu nghiêm ngặt

// Comment 1 dòng
# Comment 1 dòng kiểu shell
/* Comment nhiều dòng */

echo "=== Chào mừng đến với PHP 8.3/8.4 ===" . PHP_EOL;

echo "Nhập tên của bạn: ";
$rawName = fgets(STDIN);
$name = $rawName !== false ? trim($rawName) : 'Bạn mới';
if ($name === '') {
    $name = 'Bạn mới';
}

echo "Nhập tuổi của bạn: ";
$age = (int) trim((string) fgets(STDIN)); // Ép chuỗi thành số nguyên

printf("Xin chào %s! Năm sau bạn %d tuổi.%s", $name, $age + 1, PHP_EOL);
var_dump($name, $age); // Xem kiểu và giá trị thực tế
```

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Khác với JS (`let`/`const`) hay Python, **mọi biến PHP đều bắt đầu bằng `$`** và được tạo ngay khi gán `=`. Tên biến phân biệt hoa/thường (`$total` khác `$Total`), thường viết kiểu `camelCase`.

**Hằng số (Constant)** **không có dấu `$`** và viết dạng `UPPER_SNAKE_CASE`:
- `const VAT_RATE = 0.08;`: Hằng thời điểm biên dịch, dùng làm mặc định (từ PHP 8.3, hằng lớp còn gắn được kiểu như `public const string ROLE = 'admin';`).
- `define('APP_ENV', 'local');`: Hằng thời điểm chạy (chỉ cần khi định nghĩa có điều kiện trong `if`).

Năm kiểu dữ liệu nền tảng hằng ngày:
1. **`int`**: Số nguyên (`42`, `-7`, hỗ trợ dấu `_` như `1_000_000`).
2. **`float`**: Số thực (`3.14`, `1.5e3`). Tiền tệ nên lưu bằng đơn vị nhỏ nhất dạng `int` để tránh sai số dấu phẩy động.
3. **`bool`**: `true` hoặc `false`.
4. **`string`**:
   - **Nháy đơn `'...'`**: Văn bản thô, không nội suy biến (nhanh, an toàn khi chứa `$`).
   - **Nháy kép `"..."`**: Cho phép **nội suy biến** với `{$name}` và ký tự thoát (`\n`, `\t`).
   - **Heredoc (`<<<TXT ... TXT;`) / Nowdoc (`<<<'TXT' ... TXT;`)**: Chuỗi nhiều dòng (Heredoc nội suy biến, Nowdoc giữ nguyên văn).
5. **`null`**: Chưa có giá trị. Thêm `?` trước kiểu khi cho phép `null` (ví dụ `?string`).

Ép kiểu tường minh bằng `(int)`, `(float)`, `(string)`, `(bool)` và kiểm tra kiểu bằng `get_debug_type($bien)`.

```php
<?php

declare(strict_types=1);

const VAT_RATE = 0.08;
define('CURRENCY', 'VND');

$productName = 'Bàn phím cơ';     // string (nháy đơn)
$quantity    = 2;                 // int
$unitPrice   = 1_250_000;         // int
$discount    = 0.15;              // float
$inStock     = true;              // bool
$note        = null;              // null

$subtotal = $quantity * $unitPrice * (1 - $discount);
$total    = (int) round($subtotal * (1 + VAT_RATE));

$summary = "Sản phẩm: {$productName} | SL: {$quantity} | Tổng: {$total} " . CURRENCY;
echo $summary . PHP_EOL;

$receipt = <<<TXT
--- BIÊN NHẬN ---
Mặt hàng  : {$productName}
Thành tiền: {$total}
TXT;
echo $receipt . PHP_EOL;

$rawPort = '8080';
$port    = (int) $rawPort;
echo 'Kiểu $rawPort: ' . get_debug_type($rawPort) . PHP_EOL;
echo 'Kiểu $port   : ' . get_debug_type($port) . " ({$port})" . PHP_EOL;
```

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

Ba điểm khác biệt toán tử quan trọng khi chuyển sang PHP:
- **Nối chuỗi là dấu `.` (và `.=`), KHÔNG phải `+`**: `"A" . "B"` ra `"AB"`. Dấu `+` chỉ làm toán; `"abc" + "5"` ném `TypeError`.
- **So sánh nghiêm ngặt `===` và `!==`**: So sánh cả giá trị lẫn kiểu (`5 === '5'` là `false`). Tránh `==` vì tự ép kiểu ngầm. Toán tử `<=>` trả về `-1`, `0`, `1` dùng cho sắp xếp.
- **Logic dùng `&&`, `||`, `!` và Null Coalescing `??`**: Tránh `and`/`or` vì độ ưu tiên thấp hơn `=`. Toán tử `??` (và `??=`) lấy giá trị mặc định chỉ khi vế trái là `null` hoặc chưa tồn tại (an toàn hơn `?:`).

Chia `/` trả về `float` nếu dư (`5 / 2 === 2.5`); chia nguyên dùng `intdiv(5, 2)`, chia dư `%`, lũy thừa `**`.

**Chọn rẽ nhánh:**
- **`if` / `elseif` / `else`** (viết liền `elseif`): Dùng cho khoảng giá trị hoặc điều kiện phức hợp; câu ngắn 1 dòng dùng `$a ? $b : $c`.
- **`match` (PHP 8.0+)**: Ưu tiên thay `switch` khi ánh xạ giá trị rời rạc. `match` so sánh `===`, gộp nhánh bằng dấu phẩy, **không cần `break`**, trả về giá trị và ném `UnhandledMatchError` nếu thiếu nhánh (trong khi `switch` dùng `==` và dễ quên `break`).

**Chọn vòng lặp:**
- **`foreach ($list as $v)` / `foreach ($map as $k => $v)`**: Chuẩn mực nhất để duyệt mảng và từ điển.
- **`for ($i = 0; $i < $n; $i++)`**: Khi lặp theo số lần hoặc chỉ số cụ thể.
- **`while (...)` / `do { ... } while (...)`**: Khi lặp theo điều kiện động (`do-while` chạy ít nhất 1 lần).
- **`continue`** sang lượt kế; **`break`** thoát vòng lặp (`break 2;` thoát 2 vòng lồng nhau).

```php
<?php

declare(strict_types=1);

$displayName = null;
$user = $displayName ?? ('Trần' . ' ' . 'Minh');
echo "Xin chào {$user} | 2^4 = " . (2 ** 4) . ' | intdiv(7, 2) = ' . intdiv(7, 2) . PHP_EOL;

$score = 84;
if ($score >= 90) {
    $rank = 'Xuất sắc';
} elseif ($score >= 75) {
    $rank = 'Khá giỏi';
} else {
    $rank = 'Cần cố gắng';
}
echo "Đánh giá: {$rank}" . PHP_EOL;

$httpCode = 404;
$message = match ($httpCode) {
    200, 201 => 'Thành công',
    400      => 'Yêu cầu không hợp lệ',
    401, 403 => 'Từ chối truy cập',
    404      => 'Không tìm thấy',
    default  => 'Lỗi hệ thống',
};
echo "HTTP {$httpCode}: {$message}" . PHP_EOL;

for ($i = 1; $i <= 5; $i++) {
    if ($i === 3) {
        continue; // Bỏ qua 3
    }
    echo "for #{$i}" . PHP_EOL;
}

$attempt = 0;
while ($attempt < 5) {
    $attempt++;
    if ($attempt === 2) {
        echo "Thành công ở lần {$attempt}" . PHP_EOL;
        break;
    }
}

foreach (['Đọc cấu hình', 'Kết nối DB'] as $idx => $task) {
    echo 'Tác vụ ' . ($idx + 1) . ": {$task}" . PHP_EOL;
}
```

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hàm khai báo bằng `function`, kèm kiểu tham số và kiểu trả về sau dấu `:`:
- `: void` khi hàm không trả về giá trị; `?string` nếu có thể trả `null`; `int|float` (Union Type) khi nhận nhiều kiểu.
- Tham số có giá trị mặc định đặt ở cuối.
- **Named Arguments (PHP 8.0+)**: Gọi theo tên `formatPrice(amount: 50000, withSymbol: false)`, bỏ qua tham số giữa và tránh nhầm thứ tự.
- **Variadic (`...$nums`)**: Nhận số đối số tùy ý thành mảng; `...$arr` lúc gọi để giải nén mảng.
- **Giá trị vs Tham chiếu (`&$var`)**: Mặc định PHP truyền **theo giá trị** (an toàn, sửa biến/mảng trong hàm không đổi biến gốc). Thêm `&` trước tham số nếu muốn sửa trực tiếp biến ngoài.
- **Closure & Arrow Function (`fn`)**: Closure `function ($x) use ($vat) { ... }` phải khai báo `use (...)` để đọc biến ngoài. Arrow function `fn($x) => $x * $vat` chỉ 1 biểu thức nhưng **tự động** đọc biến ngoài.

```php
<?php

declare(strict_types=1);

function formatPrice(int|float $amount, string $currency = 'VND', bool $withSymbol = true): string
{
    $formatted = number_format((float) $amount, 0, ',', '.');
    return $withSymbol ? "{$formatted} {$currency}" : $formatted;
}

echo formatPrice(250_000) . PHP_EOL;
echo formatPrice(amount: 1299.5, withSymbol: false) . PHP_EOL; // Named arguments

function sumAll(int ...$numbers): int
{
    $total = 0;
    foreach ($numbers as $n) {
        $total += $n;
    }
    return $total;
}

$extra = [10, 20, 30];
echo 'Tổng: ' . sumAll(5, ...$extra) . PHP_EOL; // 65

function addBonus(int &$score, int $bonus): void
{
    $score += $bonus;
}

$myScore = 70;
addBonus($myScore, 15);
echo "Điểm mới: {$myScore}" . PHP_EOL; // 85

$vatRate = 0.10;
$calcClosure = function (float $p) use ($vatRate): float {
    return $p * (1 + $vatRate);
};
$calcArrow = fn(float $p): float => $p * (1 + $vatRate);

echo 'Closure: ' . $calcClosure(100_000) . ' | Arrow: ' . $calcArrow(100_000) . PHP_EOL;
```

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Trong PHP, kiểu **`array`** là mảng băm có thứ tự đảm nhiệm **cả List lẫn Map/Dictionary**:
- **List (chỉ số `0, 1, 2...`)**: Thêm cuối `$list[] = 'x';`, đếm `count($list)`, kiểm tra `in_array($v, $list, true)` (luôn truyền `true` để so sánh `===`). Xóa phần tử giữa dùng `array_splice($list, $idx, 1)` để đánh lại chỉ số liên tục (khác `unset()` vốn để lại lỗ hổng chỉ số).
- **Map (key → value)**: Khai báo `['name' => 'An']`, đọc an toàn `$m['email'] ?? 'N/A'`, kiểm tra key (kể cả value `null`) bằng `array_key_exists('email', $m)`, xóa bằng `unset($m['key'])`.
- **Biến đổi & Destructuring**: `array_values(array_filter($arr, fn...))` lọc và đặt lại chỉ số; `array_map(fn..., $arr)` biến đổi; `[...$a, ...$b]` gộp mảng; `[$a, $b] = $pair;` bóc tách biến. Lưu ý `sort()`/`arsort()` sửa **tại chỗ** và trả về `bool`.
- **Set & Record**: Dùng `array_values(array_unique($tags))` hoặc key mảng (`$seen['php'] = true;`) thay Set. Dùng **`readonly class`** (PHP 8.2+) với Constructor Property Promotion thay cho Tuple/mảng kết hợp nhiều trường để có kiểm tra kiểu chặt chẽ.

```php
<?php

declare(strict_types=1);

// 1. List: CRUD
$langs = ['PHP', 'Python', 'Go'];
$langs[] = 'Rust';
$langs[1] = 'TypeScript';
array_splice($langs, 2, 1); // Xóa 'Go', giữ chỉ số 0, 1, 2
if (in_array('PHP', $langs, true)) {
    echo 'Có PHP (' . count($langs) . ' mục)' . PHP_EOL;
}

// 2. Map: CRUD
$profile = ['username' => 'giang_dev', 'role' => 'backend'];
$profile['level'] = 'senior';
$profile['role']  = 'fullstack';
$email = $profile['email'] ?? 'chưa có';
unset($profile['level']);
echo "User: {$profile['username']} | Email: {$email}" . PHP_EOL;

// 3. Filter, Map và Set chống trùng
$prices     = [120_000, 45_000, 300_000, 80_000];
$highPrices = array_values(array_filter($prices, fn(int $p): bool => $p >= 100_000));
$discounted = array_map(fn(int $p): int => (int) ($p * 0.9), $highPrices);
echo 'Sau giảm: ' . implode(', ', $discounted) . PHP_EOL;
echo 'Unique  : ' . implode(' | ', array_values(array_unique(['php', 'api', 'php']))) . PHP_EOL;

// 4. Record bất biến thay Tuple/Struct (PHP 8.2+)
readonly class ServerConfig
{
    public function __construct(public string $host, public int $port) {}
}

$cfg = new ServerConfig(host: '127.0.0.1', port: 8080);
echo "Server: {$cfg->host}:{$cfg->port}" . PHP_EOL;
```

**Xử lý chuỗi & Tiếng Việt UTF-8**: Tách chuỗi bằng `explode(',', $s)`, ghép mảng bằng `implode(', ', $arr)`, cắt khoảng trắng bằng `trim($s)`, thay thế bằng `str_replace()`, kiểm tra chuỗi con bằng `str_contains()`, `str_starts_with()`, `str_ends_with()`. Với tiếng Việt có dấu UTF-8, `strlen()`/`substr()` đếm theo byte nên sẽ cắt hỏng chữ — luôn dùng **`mb_strlen($s, 'UTF-8')`** và **`mb_substr($s, 0, $len, 'UTF-8')`**.

```php
<?php

declare(strict_types=1);

$parts = array_map(fn(string $s): string => trim($s), explode(',', trim("  php, laravel , api  ")));
echo 'Chuẩn hóa: ' . strtoupper(implode(' / ', $parts)) . PHP_EOL;

$url = 'https://api.example.com/v2/orders';
if (str_starts_with($url, 'https://') && str_contains($url, '/v2/')) {
    echo 'Mới: ' . str_replace('/v2/', '/v3/', $url) . PHP_EOL;
}

$title = 'Lập trình PHP hiện đại';
echo 'Bytes: ' . strlen($title) . ' | Ký tự UTF-8: ' . mb_strlen($title, 'UTF-8') . PHP_EOL;
echo '9 ký tự đầu: ' . mb_substr($title, 0, 9, 'UTF-8') . PHP_EOL;
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Quên `$` ở biến hoặc đặt `$` vào hằng số**: Biến luôn là `$name`; hằng `const MAX = 10;` không có `$`.
2. **Dùng `+` để nối chuỗi**: Luôn dùng `.` (`"Xin " . $name`) hoặc `"{$name}"`, vì `+` chỉ cộng số.
3. **Dùng `==` hoặc quên `true` trong `in_array`**: Luôn dùng `===`, `!==` và `in_array($v, $arr, true)`.
4. **Dùng `unset($list[$i])` rồi lặp `for`**: Gây hổng chỉ số (`Undefined array key`); hãy xóa bằng `array_splice()` hoặc lặp `foreach`.
5. **Quên `use ($var)` trong Closure hoặc nhầm thứ tự đối số**: Closure cần `use ($var)` (hoặc dùng `fn() => ...`). Nhớ rằng `array_map($fn, $arr)` nhận hàm trước, `array_filter($arr, $fn)` nhận mảng trước.
:::

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

Để tổ chức mã sạch khi mở rộng chương trình:
- **`class` & `enum`**: Constructor Property Promotion khai báo thuộc tính ngay trong `__construct`. Truy cập đối tượng dùng `->` (`$item->amount`), truy cập hằng/tĩnh của lớp dùng `::` (`Status::Paid`). Từ PHP 8.1, `enum` biểu diễn tập giá trị đóng an toàn.
- **Namespace & Nạp tệp**: Khai báo `namespace App\Billing;` đầu tệp và nhập bằng `use App\Billing\Invoice;`. Ghép tệp thủ công dùng `require_once __DIR__ . '/helpers.php';` (dừng ngay nếu thiếu tệp, an toàn hơn `include`); dự án thực tế nạp tự động mọi lớp qua Composer bằng `require_once __DIR__ . '/vendor/autoload.php';`.
- **Xử lý lỗi (`try / catch / finally` & `throw`)**: Ném ngoại lệ bằng `throw new InvalidArgumentException('...');` (từ PHP 8.0, `throw` còn là biểu thức dùng được sau `??`). Bọc mã rủi ro trong `try { ... } catch (...) { ... }` để xử lý êm đẹp thay vì sập chương trình; khối `finally` luôn chạy dù có lỗi hay không.

Chương trình hoàn chỉnh **44 dòng** dưới đây (`php expense_report.php`) gộp toàn bộ kiến thức đã học để phân tích và tổng hợp chi tiêu từ dữ liệu CSV:

```php
<?php
declare(strict_types=1);
const MONTHLY_BUDGET = 500_000;

readonly class Expense
{
    public function __construct(public string $category, public string $title, public int $amount) {}
}

function parseExpense(string $line): Expense
{
    $parts = array_map(fn(string $s): string => trim($s), explode(',', $line));
    if (count($parts) !== 3 || $parts[0] === '' || !is_numeric($parts[2]) || (int) $parts[2] <= 0) {
        throw new InvalidArgumentException("Dòng lỗi: '{$line}'");
    }
    return new Expense(strtolower($parts[0]), $parts[1], (int) $parts[2]);
}

$rows = [
    'an-uong, Cà phê sáng, 45000',
    'an-uong, Cơm trưa, 65000',
    'sai-dinh-dang, Thiếu số tiền',
    'hoc-tap, Mua sách PHP, 420000',
];

[$byCategory, $grandTotal, $errors] = [[], 0, 0];
foreach ($rows as $row) {
    try {
        $item = parseExpense($row);
        $byCategory[$item->category] = ($byCategory[$item->category] ?? 0) + $item->amount;
        $grandTotal += $item->amount;
    } catch (InvalidArgumentException $e) {
        $errors++;
        echo '[Cảnh báo] ' . $e->getMessage() . PHP_EOL;
    }
}

arsort($byCategory);
echo "=== BÁO CÁO CHI TIÊU THÁNG ===" . PHP_EOL;
foreach ($byCategory as $cat => $sum) {
    printf("- %-12s: %10s VND%s", $cat, number_format($sum, 0, ',', '.'), PHP_EOL);
}
$status = $grandTotal > MONTHLY_BUDGET ? 'VƯỢT NGÂN SÁCH' : 'Trong hạn mức';
printf("Tổng: %s VND (%s) | Lỗi bỏ qua: %d%s", number_format($grandTotal, 0, ',', '.'), $status, $errors, PHP_EOL);
```

Khi chạy `php expense_report.php`, dòng sai định dạng ở vị trí thứ 3 bị `parseExpense()` ném `InvalidArgumentException` và được khối `catch` ghi nhận vào `$errors` mà không làm dừng báo cáo; các mục hợp lệ được cộng dồn theo `$item->category`, sắp xếp giảm dần bằng `arsort()` và báo `VƯỢT NGÂN SÁCH` (`530.000 VND`).

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
- **Chương 1–2**: Đi vào hệ thống kiểu đại số (Intersection, DNF types), Property Hooks & Asymmetric Visibility (8.4), Enums và Attributes.
- **Chương 3**: Nắm phân cấp lỗi `Throwable`, PSR-4 Autoloading với Composer 2.8, PHPStan 2.0 và PHPUnit 11.
- **Chương 4–5**: Giải phẫu cách Zend Engine lưu biến `$x` thành `zval` 16-byte, OPcache + Tracing JIT, cùng mô hình đồng thời FrankenPHP, Fibers và FFI.
- **Chương 6**: Phản biện đánh đổi kiến trúc, nợ lịch sử và ngưỡng hiệu năng PHP 2026.
:::

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Tra cứu nhanh các mẫu cú pháp **PHP 8.3 / 8.4** viết chuẩn ngay từ dòng đầu — nhớ luôn bắt đầu bằng `<?php declare(strict_types=1);`, biến có `$`, hằng không có `$` và nối chuỗi bằng dấu `.`.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi tạo dự án & gói (`CLI`) | `composer init && composer require guzzlehttp/guzzle` | Tạo `composer.json` và tự động nạp lớp PSR-4 qua `vendor/autoload.php` |
| Kiểm tra & chạy tệp (`CLI`) | `php -l app.php` / `php app.php` / `php -a` | Kiểm tra lỗi cú pháp, chạy script CLI hoặc mở shell tương tác `php -a` |
| Thẻ mở & chú thích (`Comment`) | `<?php declare(strict_types=1);` / `// 1 dòng` / `/* Nhiều dòng */` | Không đóng `?>` ở cuối tệp thuần PHP; `#` cũng là comment 1 dòng (`#[...]` là Attribute) |
| Nhập không gian tên & tệp | `use App\Billing\Invoice;` / `require_once __DIR__ . '/vendor/autoload.php';` | `use` rút gọn tên lớp theo `namespace`; `require_once` dừng ngay nếu thiếu tệp |
| Tạo biến & nối chuỗi | `$count = 0; $msg = 'Hi ' . $name;` | Tên biến luôn bắt đầu bằng `$`; nối chuỗi dùng `.` (không dùng `+`), kết thúc lệnh bằng `;` |
| Khai báo hằng số | `const MAX_TRY = 3;` / `define('APP_ENV', 'prod');` | Hằng số **không** có dấu `$`; ưu tiên `const` trong `class` và ở đầu tệp |
| Kiểu cơ bản & kiểu hợp | `int`, `float`, `string`, `bool`, `null` / `int \| string \| null` | Bật `strict_types=1` để chặn tự ép kiểu; dùng `===` / `!==` để so sánh cả kiểu lẫn giá trị |
| Ép kiểu & toán tử `null` an toàn | `(int) $s`, `(string) $n`, `$p = $env ?? 8080`, `$u?->name` | `??` thay giá trị chỉ khi vế trái là `null` hoặc chưa có; `?->` gọi phương thức/thuộc tính an toàn |
| Xuất dữ liệu & định dạng chuỗi | `echo "Chào {$name}" . PHP_EOL;` / `printf('%.2f', $val);` | Nháy kép `"{$var}"` nội suy biến, nháy đơn giữ thô; `var_dump($x)` in kiểu và giá trị để debug |
| Đọc nhập liệu bàn phím (`I/O`) | `$line = trim((string) fgets(STDIN));` | Đọc 1 dòng từ `STDIN`, ép `(string)` phòng luồng đóng và `trim()` để xóa `\n` |
| Rẽ nhánh điều kiện (`if`/`elseif`) | `if ($a > 0) { ... } elseif ($a === 0) { ... } else { ... }` | `elseif` viết liền; toán tử 3 ngôi gọn: `$tag = $ok ? 'OK' : 'Err';` |
| Khớp nhánh hiện đại (`match`) | `$r = match ($c) { 200, 201 => 'OK', default => 'Err' };` | PHP 8.0+, so sánh bằng `===`, không rơi xuống nhánh dưới (`fall-through`) và trả về giá trị |
| Vòng lặp duyệt mảng / từ điển | `foreach ($map as $k => $v) { ... }` / `for ($i = 0; $i < $n; $i++)` | `foreach` duyệt danh sách lẫn mảng kết hợp an toàn ngay cả khi chỉ số không liên tục |
| Vòng lặp có điều kiện (`while`) | `while ($ok) { ... if ($skip) continue; if ($stop) break; }` | `continue` nhảy sang lượt kế tiếp; `do { ... } while ($cond);` luôn chạy ít nhất 1 lần |
| Định nghĩa hàm & tham số tên | `function add(int $a, int $b = 0): int { return $a + $b; }` | Gắn kiểu chặt chẽ; gọi theo tên linh hoạt: `add(b: 2, a: 1)` (PHP 8.0+) |
| Hàm ẩn danh (`Arrow`/`Closure`) | `fn(int $x): int => $x * $k` / `function ($x) use ($k) { ... }` | `fn()` tự đọc biến ngoài theo giá trị; `function()` nhiều dòng cần khai báo `use ($k)` |
| Kiểu tự định nghĩa (`class`/`enum`) | `readonly class User { public function __construct(public string $name) {} }` | Rút gọn khai báo thuộc tính ngay trong `__construct`; tập hằng đóng dùng `enum Status: string` |
| Danh sách (`List`) & thao tác mảng | `$arr[] = 'x'; in_array('x', $arr, true); array_map($fn, $arr)` | `[] =` thêm cuối mảng; truyền `true` vào `in_array` để so nghiêm ngặt; lưu ý `array_filter($arr, $fn)` |
| Mảng kết hợp (`Map`) & UTF-8 | `$m['k'] = 1; unset($m['k']);` / `mb_strlen($s, 'UTF-8')` | Mảng PHP kiêm List và Map; xóa phần tử danh sách dùng `array_splice()`; tiếng Việt dùng `mb_*` |
| Xử lý lỗi (`try`/`catch`/`finally`) | `try { throw new InvalidArgumentException('Sai'); } catch (Throwable $e) { ... }` | Từ PHP 8.0 `throw` dùng được làm biểu thức sau `??`; khối `finally` luôn chạy để dọn tài nguyên |
