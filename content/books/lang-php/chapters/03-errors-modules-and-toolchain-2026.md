# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Xây dựng hệ thống PHP ở quy mô sản xuất năm 2026 đòi hỏi phải hiểu rõ hai ranh giới lịch sử quan trọng của ngôn ngữ: thứ nhất là cơ chế xử lý lỗi song song giữa hệ thống ngoại lệ hướng đối tượng hiện đại (`Throwable`) với các tín hiệu lỗi kiểu C thời kỳ cũ (`E_WARNING`, `E_DEPRECATED`); thứ hai là việc PHP không có trình biên dịch đóng gói module nguyên bản mà vận hành dựa trên chuẩn nạp lớp tự động (PSR-4) kết hợp hệ sinh thái toolchain mạnh mẽ từ Composer, PHPStan, Rector đến các công cụ viết bằng Rust.

## 1. Kiến trúc Xử lý Lỗi: Hệ phân cấp `Throwable` & Cầu nối Legacy Error

Từ PHP 7 trở đi và hoàn thiện trong PHP 8.x, hầu hết các lỗi từng làm sập tiến trình (fatal errors) đã được nâng cấp thành ngoại lệ có thể bắt được dưới giao diện gốc **`Throwable`**. Hệ phân cấp tách bạch rõ thành hai nhánh:
- **`Error` (Lỗi lập trình & lỗi Engine)**: Bao gồm `TypeError`, `ValueError` (PHP 8.0+), `ArgumentCountError`, `ArithmeticError`, `DivisionByZeroError`, `UnhandledMatchError`, `ParseError` và `FiberError`. Các lỗi này thường phản ánh lỗi logic mã nguồn hoặc vi phạm hợp đồng kiểu; trong ứng dụng web, chúng thường được bắt ở tầng biên (top-level exception boundary) để ghi log có cấu trúc và trả HTTP 500 thay vì nuốt lỗi cục bộ.
- **`Exception` (Lỗi nghiệp vụ & I/O có thể khôi phục)**: Gồm `RuntimeException`, `LogicException`, `PDOException`, `JsonException` (khi dùng cờ `JSON_THROW_ON_ERROR`) và các ngoại lệ miền do ứng dụng tự định nghĩa.

PHP 8 hỗ trợ **multi-catch** (`catch (TimeoutException | ConnectionException $e)`) và **non-capturing catch** (`catch (NotFoundException)`) khi không cần biến `$e`, đồng thời khối `finally` luôn chạy trước khi trả về hoặc ném tiếp ngoại lệ (kể cả khi bên trong `try` có câu lệnh `return`).

Tuy nhiên, một phần đáng kể hàm thư viện chuẩn kế thừa từ C (như `file_get_contents()`, `fopen()`, `unserialize()`, `preg_match()`) vẫn phát ra **PHP Errors/Warnings** thay vì ném `Exception`. Vì vậy, thực hành chuẩn bắt buộc ở mọi ứng dụng sản xuất là cài đặt một **Error-to-Exception Bridge** bằng `set_error_handler()` ngay tại điểm khởi động (bootstrap), đồng thời tuyệt đối tránh toán tử im lặng lỗi `@` (vốn ép Engine thay đổi `error_reporting` cục bộ trên mọi biểu thức và dễ che giấu lỗi chí mạng).

```php
<?php

declare(strict_types=1);

namespace App\Bootstrap;

use ErrorException;
use JsonException;
use Throwable;

final class ErrorBootstrap
{
    public static function register(): void
    {
        // Báo cáo toàn bộ lỗi; chuyển Warning/Notice thành ErrorException
        error_reporting(E_ALL);

        set_error_handler(
            static function (int $severity, string $message, string $file, int $line): bool {
                // Tôn trọng cờ error_reporting hiện tại (tránh xung đột với thư viện ngoài dùng @)
                if (!(error_reporting() & $severity)) {
                    return false;
                }

                // Tách biệt deprecation log để không làm gián đoạn luồng production
                if ($severity === E_DEPRECATED || $severity === E_USER_DEPRECATED) {
                    error_log("[DEPRECATED] {$message} in {$file}:{$line}");
                    return true;
                }

                throw new ErrorException($message, 0, $severity, $file, $line);
            }
        );
    }

    /** @return array<string, mixed> */
    public static function decodePayload(string $rawJson): array
    {
        try {
            // Luôn dùng JSON_THROW_ON_ERROR thay vì kiểm tra json_last_error()
            $decoded = json_decode($rawJson, associative: true, depth: 32, flags: JSON_THROW_ON_ERROR);
            if (!is_array($decoded)) {
                throw new \UnexpectedValueException('JSON root must be an object or array.');
            }
            return $decoded;
        } catch (JsonException | \UnexpectedValueException $e) {
            throw new \RuntimeException('Invalid request payload.', previous: $e);
        }
    }
}
```

## 2. Hệ thống Namespace, Autoloading PSR-4 & Thiếu vắng Package Visibility

PHP **không** có khái niệm module hệ thống kiểu ES Modules (`import`/`export`), Rust crates hay Java JPMS. Thay vào đó, tổ chức mã nguồn dựa trên hai cơ chế tách biệt:
1. **Không gian tên logic (`namespace`)**: Chỉ là tiền tố phân tách định danh cho lớp, interface, trait, enum, hàm và hằng số. Từ khóa `use` trong PHP **không tải tệp tin** — nó đơn thuần tạo alias ở thời điểm biên dịch.
2. **Nạp lớp lười (Lazy Class Autoloading)**: Khi Zend Engine lần đầu gặp một lớp chưa định nghĩa trong bảng `EG(class_table)`, nó gọi chuỗi callback đăng ký qua `spl_autoload_register()`. Chuẩn công nghiệp **PSR-4** ánh xạ trực tiếp tiền tố namespace sang đường dẫn thư mục vật lý (ví dụ `App\Billing\Invoice` → `src/Billing/Invoice.php`).

Điểm yếu kiến trúc đáng lưu ý là **autoloading trong PHP chỉ hoạt động cho Class, Interface, Trait và Enum — KHÔNG hoạt động cho Functions và Constants**. Do đó, các gói chứa hàm tự do phải khai báo mục `"files"` trong `composer.json`, khiến tệp đó bị `require_once` vô điều kiện trên mọi request dù không được gọi tới (gây chi phí boot nhẹ nhưng tích lũy ở dự án lớn).

Ở môi trường phát triển, PSR-4 quét hệ thống tệp để tìm file theo namespace. Nhưng ở môi trường production, **bắt buộc** chạy:
```bash
composer dump-autoload --no-dev --classmap-authoritative
```
Lệnh này biên dịch toàn bộ lớp thành một mảng ánh xạ tĩnh (`vendor/composer/autoload_classmap.php`) được nạp trực tiếp vào bộ nhớ dùng chung của OPcache. Nhờ `--classmap-authoritative`, Composer không bao giờ gọi syscall `stat()` xuống đĩa để dò tìm file nữa — nếu lớp không có trong classmap, autoloader lập tức kết luận không tồn tại.

Về kiểm soát phạm vi hiển thị (visibility), PHP hiện chỉ có `public`, `protected` (cùng cây kế thừa) và `private` (cùng lớp). Ngôn ngữ vẫn **chưa có `internal` / `package-private` visibility** ở tầng runtime (một số RFC về namespace-scoped visibility đã được thảo luận nhưng chưa đạt đồng thuận). Thay thế thực tế năm 2026 là chú thích `@internal` kết hợp luật kiến trúc tĩnh (Deptrac, PHPStan, Pest Architecture Tests) để chặn truy cập vượt ranh giới module ngay trên CI.

## 3. Hệ sinh thái Toolchain chuẩn 2026: Composer, Static Analysis, Rector & PIE

Sức mạnh lớn nhất của PHP hiện đại không chỉ nằm ở bản thân ngôn ngữ mà ở hệ sinh thái công cụ kiểm chứng và tự động hóa đã trưởng thành vượt bậc:

### Composer 2.8+ & Quản trị Phụ thuộc
**Composer** là trình quản lý gói và sinh autoloader chuẩn mực duy nhất của PHP. File `composer.json` định nghĩa ràng buộc phiên bản, ánh xạ PSR-4, scripts và chính sách nền tảng; `composer.lock` ghim chặt mã băm và phiên bản chính xác cho mọi bản dựng tái lập (reproducible builds). Từ Composer 2.4–2.8+, tính năng **`composer audit`** được tích hợp sẵn để rà soát lỗ hổng bảo mật (CVE/GHSA) dựa trên cơ sở dữ liệu Packagist và FriendsOfPHP; trong khi `config.platform` đảm bảo độ phân giải phụ thuộc khớp chính xác phiên bản PHP của container production bất kể máy lập trình viên đang cài phiên bản nào.

### Phân tích Tĩnh (Static Analysis): PHPStan & Psalm
Vì PHP là ngôn ngữ kiểm tra kiểu ở runtime và không có runtime generics, **PHPStan** (mức 0–10, trong đó Level 9 kiểm soát chặt `mixed` và Level 10 áp đặt kiểm tra `mixed` triệt để hơn cả lên giá trị trả về ngầm) cùng **Psalm** đóng vai trò như "trình biên dịch pha trước" (ahead-of-time type checker). Chúng hiểu sâu PHPDoc Generics (`@template`), kiểu hình dạng mảng (`array{id: int, email: string}`), thu hẹp kiểu (`@phpstan-assert-if-true`), phát hiện nhánh mã chết, và kiểm tra tính tương thích ngược trước khi một dòng mã nào kịp chạm vào production.

### Định dạng, Tái cấu trúc Tự động & Kiểm thử
- **PER Coding Style 2.0**: Kế thừa PSR-12 (vốn đã lỗi thời trước cú pháp PHP 8.x), bao phủ đầy đủ định dạng cho Enums, Attributes, Property Hooks và Asymmetric Visibility. Thực thi qua **PHP-CS-Fixer**, **Laravel Pint** hoặc bộ công cụ mới nổi viết bằng Rust như **Mago**.
- **Rector**: Công cụ biến đổi AST (Abstract Syntax Tree) tự động hóa quá trình nâng cấp PHP từ 7.4/8.1 lên 8.4 (chuyển constructor property promotion, thêm `#[\Override]`, thay thế hàm deprecated, chuyển annotation sang Attribute) với độ chính xác cấu trúc thay vì tìm-thay regex.
- **PHPUnit 11/12 & Pest 3**: PHPUnit thế hệ mới loại bỏ dần cấu hình bằng comment `@test` / `@dataProvider` để chuyển hoàn toàn sang PHP Attributes (`#[Test]`, `#[DataProvider]`, `#[CoversClass]`). **Pest 3** xây dựng trên nền PHPUnit, nổi bật với cú pháp súc tích, **Architecture Testing** (khẳng định luật kiến trúc như `expect('App\Domain')->toUseStrictTypes()->not->toUse('Illuminate')`) và **Mutation Testing** (Infection / Pest `--mutate`) đo lường chất lượng thực chất của bộ test.

:::modern2026 Chuẩn hóa Toolchain 2026: PIE thay PECL, PHPStan Level 10 & Công cụ viết bằng Rust | status=evolved
Giai đoạn 2025–2026 chứng kiến ba bước nhảy vọt về hạ tầng phát triển PHP:
1. **PIE (PHP Installer for Extensions)**: Được The PHP Foundation chính thức bảo trợ để thay thế **PECL** cổ điển (vốn gắn với hạ tầng PEAR hàng thập kỷ tuổi). PIE sử dụng siêu dữ liệu tương thích Composer (`composer.json` loại `php-ext`) để tải, biên dịch và cài đặt các extension C/Rust (như Redis, Swoole, Xdebug) một cách đồng nhất, có kiểm chứng phiên bản và tích hợp chặt với Packagist.
2. **PHPStan 2.0 (Level 10) & PHPUnit 11/12**: PHPStan 2.0 giảm mạnh tiêu thụ RAM (~50–70% nhờ tối ưu hóa AST cache), giới thiệu Level 10 khắt khe tuyệt đối với kiểu `mixed` ngầm, trong khi PHPUnit chuẩn hóa 100% metadata bằng native Attributes.
3. **Làn sóng Toolchain viết bằng Rust (Mago)**: Tương tự cách Ruff/Biome thay đổi hệ sinh thái Python và JS, các công cụ linter/formatter/static-analyzer PHP viết bằng Rust (nổi bật là Mago của Carthage Software) bắt đầu được đưa vào CI nhằm rút thời gian kiểm tra hàng nghìn tệp từ hàng chục giây xuống dưới một giây.
:::

## 4. Cấu hình Thực chiến Chuẩn 2026

Dưới đây là bộ cấu hình chuẩn sản xuất cho một dịch vụ PHP 8.4 kết hợp Composer 2.8, PHPStan Level 10 và PHPUnit 11 Attributes:

```json
{
  "name": "acme/billing-service",
  "type": "project",
  "require": {
    "php": "^8.4",
    "ext-mbstring": "*",
    "ext-pdo": "*"
  },
  "require-dev": {
    "phpstan/phpstan": "^2.1",
    "phpunit/phpunit": "^11.5",
    "rector/rector": "^2.0",
    "friendsofphp/php-cs-fixer": "^3.68"
  },
  "autoload": {
    "psr-4": {
      "App\\": "src/"
    }
  },
  "autoload-dev": {
    "psr-4": {
      "Tests\\": "tests/"
    }
  },
  "config": {
    "sort-packages": true,
    "optimize-autoloader": true,
    "classmap-authoritative": true,
    "platform": {
      "php": "8.4.4"
    },
    "audit": {
      "abandoned": "fail"
    }
  },
  "scripts": {
    "ci": [
      "@composer audit",
      "phpstan analyse --memory-limit=512M",
      "php-cs-fixer check --diff",
      "phpunit --colors=always"
    ]
  }
}
```

```php
<?php

declare(strict_types=1);

namespace Tests\Domain\Billing;

use App\Domain\Billing\Subscription;
use App\Domain\Billing\SubscriptionStatus;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

#[CoversClass(Subscription::class)]
final class SubscriptionTest extends TestCase
{
    #[Test]
    public function itNormalizesBillingEmailViaPropertyHook(): void
    {
        $sub = new Subscription('sub_01', '  Billing@Example.COM ', 4900);

        self::assertSame('billing@example.com', $sub->billingEmail);
        self::assertSame(SubscriptionStatus::Pending, $sub->status);
        self::assertFalse($sub->isActive);

        $sub->activate();
        self::assertTrue($sub->isActive);
    }

    /** @return iterable<string, array{string}> */
    public static function invalidEmailProvider(): iterable
    {
        yield 'missing domain' => ['user@'];
        yield 'empty string'   => ['   '];
        yield 'malformed'      => ['not-an-email'];
    }

    #[Test]
    #[DataProvider('invalidEmailProvider')]
    public function itRejectsInvalidBillingEmail(string $rawEmail): void
    {
        $this->expectException(\InvalidArgumentException::class);

        new Subscription('sub_02', $rawEmail, 1000);
    }
}
```

Với chuỗi phòng vệ gồm `declare(strict_types=1)` ở từng tệp, Error-to-Exception Bridge ở tầng bootstrap, classmap authoritative ở tầng triển khai và PHPStan 2.0 + Rector + PHPUnit 11 ở tầng CI, PHP 8.4 đạt độ tin cậy kỹ thuật tương đương các ngôn ngữ biên dịch tĩnh trong phần lớn tác vụ backend. Sang Phần 2, chúng ta sẽ bóc tách lớp vỏ cú pháp để đi thẳng vào nội tại Zend Engine 4: bố cục bộ nhớ `zval` 16 byte, Copy-on-Write, vòng đời cô lập request và Tracing JIT.
