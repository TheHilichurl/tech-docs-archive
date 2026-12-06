# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

PHP hiện đại ở thế hệ 8.3 và 8.4 không còn là ngôn ngữ kịch bản nhúng mẫu (template scripting) lỏng lẻo của thời kỳ PHP 5. Dưới lớp vỏ cú pháp quen thuộc với tiền tố `$`, Zend Engine 4 cung cấp một hệ thống kiểu thời gian chạy (runtime type system) nghiêm ngặt có chọn lọc, biểu thức khớp mẫu cạn kiệt (`match`), cấu trúc dữ liệu mảng băm có thứ tự thống nhất và cú pháp lập trình hàm cô đọng. Chương này giải phẫu trực diện phần cốt lõi cú pháp của PHP 8.3/8.4 ở mật độ cao dành cho kỹ sư hệ thống.

## 1. Khởi đầu Tệp tin, `declare(strict_types=1)` và Quy tắc Biên dịch

Mọi tệp mã thuần PHP chuẩn sản xuất đều mở đầu bằng thẻ `<?php` và **không** đóng thẻ `?>` ở cuối tệp để triệt tiêu nguy cơ rò rỉ khoảng trắng (trailing whitespace) ra luồng HTTP output trước khi gửi header. Ngay sau thẻ mở là chỉ thị `declare(strict_types=1);` — nền tảng bắt buộc cho mọi codebase hiện đại.

Mặc định, PHP vận hành ở chế độ ép kiểu yếu (coercive mode): truyền chuỗi `"42"` vào tham số `int` sẽ âm thầm chuyển thành số nguyên `42`, thậm chí trong quá khứ chuỗi `"42px"` cũng bị cắt gọt. Khi kích hoạt `strict_types=1`, Zend Engine gắn cờ `ZEND_ACC_STRICT_TYPES` lên bảng lệnh (op_array) của tệp hiện tại, buộc mọi lời gọi hàm thực hiện **từ bên trong tệp đó** phải khớp chính xác kiểu scalar (`int`, `float`, `string`, `bool`), ngoại lệ duy nhất là phép mở rộng không mất mát từ `int` sang `float`.

:::concept Ngữ nghĩa Call-Site của `declare(strict_types=1)`
`declare(strict_types=1)` không thay đổi chữ ký của hàm được định nghĩa trong tệp (callee), mà kiểm soát cơ chế kiểm tra kiểu tại **điểm gọi hàm (call-site)** nằm trong tệp đó và giá trị `return` từ các hàm của chính tệp đó. Nếu tệp A (bật `strict_types=1`) gọi một hàm thư viện nằm ở tệp B (không bật `strict_types=1`), lời gọi từ A vẫn chịu kiểm tra nghiêm ngặt và ném `TypeError` nếu sai kiểu. Ngược lại, nếu tệp C (tắt `strict_types`) gọi hàm của tệp A, lời gọi từ C vẫn bị ép kiểu yếu. Vì lý do này, quy tắc kỹ thuật bắt buộc là phủ `declare(strict_types=1);` trên 100% tệp nguồn thông qua kiểm tra CI.
:::

## 2. Biến, Bất biến, Hằng số có Kiểu & Hệ thống Kiểu 8.3/8.4

Biến trong PHP mang tiền tố `$` và được cấp phát động trong bảng biến biên dịch (Compiled Variables — CV) của khung hàm hiện tại. Khác với biến cục bộ vốn không có từ khóa khai báo `let`/`var`, các thành phần lớp (properties), tham số, giá trị trả về và hằng lớp (từ PHP 8.3) đều hỗ trợ khai báo kiểu tường minh.

Hệ thống kiểu PHP 8.3/8.4 bao phủ một phổ rộng các kiểu đại số thực dụng:
- **Kiểu nguyên thủy (Scalar) & Đơn vị (Unit/Standalone)**: `int` (64-bit có dấu trên hệ thống x86_64/ARM64), `float` (IEEE 754 double-precision), `string` (mảng byte nhị phân), `bool`, cùng các kiểu literal độc lập `null`, `false`, `true` (cho phép biểu diễn chính xác các hàm stdlib cổ điển trả về `string|false`).
- **Kiểu đỉnh (Top) và Kiểu đáy (Bottom)**: `mixed` tương đương `object|resource|array|string|float|int|bool|null`; `void` biểu thị hàm không trả về giá trị (cấm `return null;`); `never` (bottom type) cam kết hàm luôn ném ngoại lệ, gọi `exit()` hoặc lặp vô hạn — không bao giờ trả điều khiển về cho caller.
- **Kiểu hợp, giao và dạng chuẩn tuyển (Union, Intersection & DNF Types)**: PHP 8.0 thêm Union (`int|float|string`), PHP 8.1 thêm Intersection (`Countable&Iterator`), và PHP 8.2 hợp nhất cả hai bằng **Disjunctive Normal Form (DNF)** — cho phép viết kiểu dạng `(A&B)|null` hoặc `(LoggerInterface&Flushable)|NullLogger` theo chuẩn đại số Boole (tuyển của các hội).
- **Hằng số có kiểu (Typed Class Constants — PHP 8.3)** & **Tính bất biến (`readonly`)**: `const` được giải quyết ở thời điểm biên dịch (compile-time) và thuộc phạm vi namespace hoặc lớp, trái ngược với `define()` chạy ở runtime. Từ PHP 8.3, hằng số lớp và interface có thể gắn kiểu (`public const string PROTOCOL = 'HTTP/2';`) nhằm ngăn lớp con vô tình ghi đè sai kiểu dữ liệu. Từ khóa `readonly` áp dụng cho thuộc tính (8.1) hoặc toàn bộ lớp (8.2), bảo đảm thuộc tính chỉ được gán đúng một lần trong phạm vi lớp khai báo.

```php
<?php

declare(strict_types=1);

namespace App\Core;

use Countable;
use Iterator;

interface CacheDriver
{
    public const int DEFAULT_TTL = 300; // Typed class constant (PHP 8.3+)
    public const string NAMESPACE_PREFIX = 'app:';
}

final readonly class RetryPolicy
{
    public const int MAX_ATTEMPTS = 5;

    public function __construct(
        public int $maxAttempts = self::MAX_ATTEMPTS,
        public float $backoffMultiplier = 1.5,
        public bool $jitter = true,
    ) {}
}

final class BatchProcessor
{
    /**
     * DNF Type: chấp nhận đối tượng thỏa cả Countable và Iterator, hoặc null.
     */
    public function process((Countable&Iterator)|null $stream): int|false
    {
        if ($stream === null) {
            return false;
        }

        $processed = 0;
        foreach ($stream as $item) {
            ++$processed;
        }

        return $processed;
    }

    public function abort(string $reason): never
    {
        throw new \RuntimeException("Batch aborted: {$reason}");
    }
}
```

## 3. Chuỗi Nhị phân, Nội suy & Xử lý Unicode

Một đặc tính cốt lõi thường gây nhầm lẫn cho lập trình viên từ Go, Rust hay Java: kiểu `string` của PHP **không phải là chuỗi Unicode UTF-8**, mà là một **vùng đệm byte an toàn nhị phân (binary-safe byte array)** đi kèm độ dài nguyên 64-bit (`size_t len`). Chuỗi có thể chứa byte `0x00` (NUL) ở giữa mà không bị cắt cụt như C-string, đồng thời phép toán `strlen($s)` chạy trong thời gian $O(1)$ nhưng trả về **số byte**, không phải số điểm mã Unicode (code points) hay cụm chữ cái (grapheme clusters).

Cú pháp khai báo chuỗi chia làm hai nhóm rõ rệt về chi phí phân tích cú pháp:
- **Không nội suy (Raw)**: Dấu nháy đơn `'...'` và **Nowdoc** (`<<<'SQL' ... SQL;`) chỉ xử lý escape tối thiểu (`\'` và `\\`), không quét biến, thích hợp cho truy vấn SQL, regex hoặc biểu mẫu chứa ký tự `$`.
- **Có nội suy (Interpolated)**: Dấu nháy kép `"..."` và **Heredoc** (`<<<JSON ... JSON;`) hỗ trợ chèn biến dạng `"{$user->name}"` và các ký tự điều khiển `\n`, `\t`, `\u{1F680}`. Lưu ý PHP 8.2 đã đánh dấu lỗi thời (deprecate) cú pháp `${var}` gây mơ hồ; chuẩn hiện hành là `{$var}`.

Để thao tác văn bản đa ngôn ngữ chính xác, PHP 8.x sử dụng extension `mbstring` và `intl`: `mb_strlen()`, `mb_substr()`, cùng các bổ sung mới trong PHP 8.4 như `mb_trim()`, `mb_ltrim()`, `mb_rtrim()`, `mb_ucfirst()` giải quyết triệt để vấn đề cắt khoảng trắng Unicode mà `trim()` thuần ASCII bỏ sót. Các hàm tìm kiếm hiện đại `str_contains()`, `str_starts_with()`, `str_ends_with()` (PHP 8.0+) thay thế hoàn toàn idiom lỗi thời `strpos($haystack, $needle) !== false`.

## 4. `array`: Cấu trúc Ordered HashMap Duy nhất & Ngữ nghĩa Value-Semantics

PHP không phân tách thành `List`, `Vec`, `Map` hay `LinkedHashMap` ở tầng cú pháp lõi. Mọi collection nguyên bản đều là một `array` — thực chất là một **Bảng băm có thứ tự (Ordered HashMap)** bảo toàn thứ tự chèn (insertion order) với khóa là `int` hoặc `string`.

Một đặc tính thiết kế then chốt: `array` trong PHP mang **ngữ nghĩa truyền theo giá trị (value semantics)**, khác biệt hoàn toàn với `object` (vốn truyền handle đối tượng theo tham chiếu ngầm) và khác với `list`/`dict` của Python hay `Array`/`Object` của JavaScript. Khi truyền một mảng 100.000 phần tử vào hàm, PHP không sao chép ngay lập tức nhờ kỹ thuật **Copy-on-Write (CoW)** ở tầng `zval`; vùng nhớ chỉ bị nhân bản thực sự khi một trong hai phía thực hiện ghi (mutation).

:::concept Packed Array vs Hash Array dưới lớp `array`
Từ PHP 7 trở đi (và tiếp tục tối ưu ở PHP 8.2+), Zend Engine tự động phân loại ngầm một `array` thành **Packed Array** nếu các khóa của nó là số nguyên tăng dần liên tiếp `0, 1, 2, ..., n-1` (tương ứng hàm kiểm tra `array_is_list($arr)`). Ở chế độ Packed, engine bỏ qua hoàn toàn bảng băm (hash table index) và lưu thẳng mảng `zval` liên tiếp trong bộ nhớ, giảm gần một nửa mức tiêu thụ RAM và tối ưu hóa CPU cache locality. Chỉ cần chèn một khóa chuỗi hoặc tạo khoảng trống khóa (ví dụ `unset($arr[1])`), mảng sẽ tự động chuyển đổi (convert) sang cấu trúc HashMap đầy đủ.
:::

Cú pháp thao tác mảng ở PHP 8.3/8.4 hỗ trợ đầy đủ **destructuring** theo cả chỉ mục và khóa chuỗi, **array unpacking** (`...$arr`) cho cả khóa chuỗi (từ PHP 8.1), và bộ hàm tìm kiếm mới cực kỳ hữu dụng của **PHP 8.4**: `array_find()`, `array_find_key()`, `array_any()`, `array_all()` giúp thoát khỏi vòng lặp boilerplate hay `array_filter()` vốn cấp phát mảng trung gian không cần thiết.

```php
<?php

declare(strict_types=1);

$defaults = ['timeout' => 5, 'retries' => 3, 'tls' => true];
$override = ['timeout' => 15, 'region' => 'ap-southeast-1'];

// Unpacking với khóa chuỗi (PHP 8.1+): khóa trùng sau ghi đè khóa trước
$config = [...$defaults, ...$override];

// Destructuring theo khóa tường minh kết hợp giá trị mặc định qua ??
['timeout' => $timeout, 'region' => $region] = $config;

// Danh sách (Packed Array) kiểm tra bằng array_is_list()
$nodes = [
    ['id' => 'n1', 'healthy' => true,  'latency_ms' => 42],
    ['id' => 'n2', 'healthy' => false, 'latency_ms' => 980],
    ['id' => 'n3', 'healthy' => true,  'latency_ms' => 18],
];
assert(array_is_list($nodes));

// PHP 8.4: Short-circuit traversal, không cấp phát mảng phụ
$fastHealthyNode = array_find(
    $nodes,
    static fn(array $n): bool => $n['healthy'] && $n['latency_ms'] < 50,
);

$allHealthy = array_all($nodes, static fn(array $n): bool => $n['healthy']);
$hasDegraded = array_any($nodes, static fn(array $n): bool => $n['latency_ms'] > 500);
```

## 5. Luồng Điều khiển Hiện đại: `match`, Nullsafe & So sánh Nghiêm ngặt

Cấu trúc điều khiển hiện đại trong PHP xoay quanh việc loại bỏ tính mơ hồ của phép so sánh lỏng `==` và giảm thiểu nhánh kiểm tra `null` lồng nhau:

- **Biểu thức `match` (PHP 8.0+)**: Khắc phục toàn bộ khuyết tật của `switch`. Thứ nhất, `match` là **expression** (trả về giá trị trực tiếp) chứ không phải statement. Thứ hai, `match` sử dụng **so sánh nghiêm ngặt `===`** (không ép `"0"` bằng `0`). Thứ ba, không có `fall-through` ngầm nên không cần `break`. Thứ tư, `match` mang tính **cạn kiệt (exhaustive)**: nếu không có nhánh nào khớp và thiếu nhánh `default`, engine ném ngay `UnhandledMatchError` thay vì im lặng đi qua.
- **Toán tử Nullsafe `?->`** và **Null Coalescing `??` / `??=`**: Cho phép chuỗi truy cập thuộc tính/phương thức ngắn mạch (short-circuit) an toàn khi gặp `null`, kết hợp gán mặc định nếu chưa khởi tạo hoặc bằng `null`.
- **So sánh 3 chiều (`<=>` — Spaceship Operator)**: Trả về `-1`, `0`, hoặc `1`, kết hợp với `usort()` và so sánh mảng tuần tự (lexicographical tuple comparison) cho phép sắp xếp đa tiêu chí chỉ bằng một dòng lệnh.

```php
<?php

declare(strict_types=1);

$statusCode = 503;

// match sử dụng strict === và gộp nhiều nhánh trên một biểu thức
$action = match (true) {
    $statusCode >= 200 && $statusCode < 300 => 'commit',
    $statusCode === 429, $statusCode === 503 => 'retry_with_backoff',
    $statusCode >= 400 && $statusCode < 500 => 'dead_letter',
    default => throw new \UnexpectedValueException("Unhandled HTTP status: {$statusCode}"),
};

// Nullsafe short-circuiting kết hợp null coalescing assignment
$country = $request?->getSession()?->getUser()?->profile?->countryCode ?? 'UNKNOWN';
$cache[$country] ??= 0;
++$cache[$country];

// Sắp xếp đa tiêu chí bằng Spaceship operator trên tuple mảng
usort($metrics, static fn(array $a, array $b): int =>
    [$a['priority'], $b['score']] <=> [$b['priority'], $a['score']]
);
```

## 6. Hàm, Closure, First-Class Callables & Thực trạng Generics

PHP cung cấp đầy đủ công cụ lập trình hàm bậc cao với các quy tắc capture tường minh nhằm tránh bẫy rò rỉ tham chiếu không mong muốn:

- **Anonymous Functions (`function () use ($x)`)**: Biến ngoài phạm vi **không** tự động rò vào trong closure; lập trình viên phải liệt kê rõ trong mệnh đề `use ($a, &$b)`. Sử dụng `static function` khi closure không cần `$this` giúp Zend Engine tránh giữ tham chiếu mạnh tới đối tượng bao ngoài (ngăn memory leak trong event listener).
- **Arrow Functions (`fn ($x) => ...`)**: Cú pháp rút gọn đơn biểu thức, **tự động capture theo giá trị (by-value)** mọi biến từ phạm vi cha mà nó tham chiếu. Vì capture theo giá trị, arrow function không thể đột biến biến nguyên thủy ở scope ngoài, tăng tính dự đoán.
- **First-Class Callable Syntax (PHP 8.1+)**: Thay vì viết chuỗi dễ gãy khi refactor như `'strlen'` hoặc `[$service, 'handle']`, cú pháp `strlen(...)` hay `$service->handle(...)` tạo trực tiếp một đối tượng `Closure` chuẩn, tôn trọng scope truy cập (`private`/`protected`) tại vị trí khởi tạo và được công cụ phân tích tĩnh kiểm tra hoàn toàn.
- **Named Arguments & Variadics**: Cho phép gọi hàm bằng tên tham số (`setcookie(name: 'sid', httponly: true, secure: true)`), bỏ qua các tham số tùy chọn ở giữa. Tuy nhiên, lưu ý rằng từ PHP 8.0+, tên tham số trở thành một phần của hợp đồng API công khai (breaking change nếu đổi tên trong thư viện).
- **Generics ở PHP 8.3/8.4**: PHP **không có Runtime Generics** (dù cộng đồng và The PHP Foundation đã nghiên cứu reified vs erased generics nhiều năm, chi phí kiểm tra kiểu tại runtime trên VM đơn luồng vẫn là rào cản lớn). Thực hành chuẩn công nghiệp năm 2026 là dùng **PHPDoc Generics** (`@template T`, `@param list<T>`, `@return Collection<int, T>`) được kiểm chứng tĩnh tuyệt đối ở pha CI bởi PHPStan hoặc Psalm.

```php
<?php

declare(strict_types=1);

/**
 * @template TKey of array-key
 * @template TValue
 */
final readonly class Pipeline
{
    /** @param array<TKey, TValue> $items */
    public function __construct(private array $items) {}

    /**
     * @template TOut
     * @param callable(TValue): TOut $mapper
     * @return self<TKey, TOut>
     */
    public function map(callable $mapper): self
    {
        return new self(array_map($mapper, $this->items));
    }

    /** @return array<TKey, TValue> */
    public function all(): array
    {
        return $this->items;
    }
}

$factor = 1.1;
$normalize = static fn(string $s): string => mb_trim(mb_strtolower($s));

// First-class callable syntax: strlen(...) tạo Closure trực tiếp
$lengths = (new Pipeline(['  Alpha ', ' BETA ']))
    ->map($normalize)
    ->map(strlen(...))
    ->map(static fn(int $len): float => $len * $factor)
    ->all();
```

Tóm lại, cú pháp cốt lõi PHP 8.3/8.4 hội tụ về một phong cách tường minh, chặt chẽ ở biên hàm thông qua `strict_types=1` và DNF types, an toàn hơn ở nhánh rẽ với `match`, và tận dụng tốc độ của Packed Array cùng sức mạnh kiểm tra tĩnh từ hệ sinh thái bên ngoài. Ở chương tiếp theo, chúng ta sẽ đi sâu vào những tính năng đặc trưng định hình bản sắc thiết kế của PHP hiện đại: Property Hooks, Asymmetric Visibility, Backed Enums và Attributes.
