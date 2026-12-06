# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu Chương 1 cho thấy PHP 8.3/8.4 đã bắt kịp chuẩn mực hệ kiểu hiện đại, thì Chương 2 tập trung vào những cấu trúc tạo nên **bản sắc kỹ thuật độc bản** của PHP giai đoạn 2024–2026. Đặc biệt với sự ra đời của PHP 8.4 (phát hành cuối năm 2024 và phổ cập mạnh mẽ trong giai đoạn 2025–2026), các tính năng như **Property Hooks**, **Asymmetric Visibility** kết hợp cùng **Backed Enums**, **Readonly Classes** và **Attributes** đã tái định nghĩa hoàn toàn kiến trúc hướng đối tượng (OOP) trong PHP — xóa sổ hàng nghìn dòng boilerplate getter/setter cũ kỹ của thời kỳ Java-style OOP.

## 1. Property Hooks (PHP 8.4): Cách mạng Hóa Đóng gói Thuộc tính

Trong suốt hai thập kỷ, lập trình viên PHP buộc phải bọc mọi thuộc tính bằng cặp `private $prop` + `getProp()` + `setProp()` chỉ để phòng ngừa nhu cầu xác thực hoặc tính toán phát sinh trong tương lai — hoặc tệ hơn, lạm dụng magic methods `__get()` / `__set()` vốn đánh mất hoàn toàn kiểm tra kiểu tĩnh, phá hủy tối ưu hóa bảng thuộc tính của Zend Engine và gây khó hiểu cho IDE.

**Property Hooks** (RFC lấy cảm hứng trực tiếp từ C#, Kotlin và Swift) cho phép gắn logic `get` và `set` trực tiếp lên khai báo thuộc tính, trong khi phía gọi (caller) vẫn truy cập tự nhiên bằng cú pháp `$obj->prop` và `$obj->prop = $val`.

Có hai dạng Property Hooks cốt lõi:
- **Backed Property**: Hook có tham chiếu trực tiếp đến biến lưu trữ nền thông qua `$this->propName`. Ví dụ, hook `set` chuẩn hóa dữ liệu hoặc kiểm tra bất biến trước khi gán vào `$this->email = mb_strtolower($value)`.
- **Virtual Property**: Không có hook nào đọc/ghi trực tiếp vào `$this->propName`. Zend Engine **không cấp phát ô nhớ (slot)** cho thuộc tính này trong bảng thuộc tính của đối tượng; giá trị được tính toán hoàn toàn động mỗi lần truy cập (ví dụ `$user->fullName`).

Điểm đột phá mang tính hệ thống nhất là **Interface Properties**: từ PHP 8.4, `interface` có thể khai báo yêu cầu thuộc tính kèm khả năng đọc/ghi (`public string $fullName { get; }`). Một lớp triển khai có thể thỏa mãn hợp đồng đó bằng một thuộc tính `public` thông thường, một thuộc tính `readonly`, hoặc một Virtual Property Hook — giúp mô hình hóa hợp đồng dữ liệu thanh thoát chưa từng có.

:::concept Property Hooks vs Magic `__get`/`__set` ở tầng Engine
Khác với `__get`/`__set` chỉ kích hoạt như cơ chế fallback khi truy cập một thuộc tính *không tồn tại* hoặc *không thể truy cập*, Property Hooks được biên dịch thành các phương thức nội bộ mang tên chuẩn hóa (ví dụ `$prop::get`, `$prop::set`) gắn trực tiếp vào bảng `zend_property_info` của lớp. Nhờ vậy: (1) chúng tôn trọng đầy đủ kế thừa, `parent::$prop::get()`, covariance/contravariance kiểu dữ liệu; (2) hook `set` nhận tham số có thể **mở rộng kiểu đầu vào** so với kiểu thuộc tính (ví dụ thuộc tính kiểu `string` nhưng `set(string|Stringable $value)` vẫn hợp lệ); (3) chi phí kiểm tra nhanh hơn và tương thích tuyệt đối với PHPStan/Psalm cũng như Reflection API.
:::

## 2. Asymmetric Visibility (PHP 8.4): Đọc Công khai, Ghi Có Kiểm soát

Trước PHP 8.4, tồn tại một khoảng trống thiết kế khó chịu giữa `public` (ai cũng sửa được, phá vỡ bất biến miền — domain invariants) và `public readonly` (chỉ gán được đúng một lần, không thể chuyển trạng thái về sau). Kết quả là các thực thể nghiệp vụ (Entities/Aggregates) vẫn phải quay về `private` kèm các hàm `getStatus()`, `getBalance()`.

**Asymmetric Visibility** giải quyết dứt điểm bài toán này bằng cú pháp phân tách phạm vi đọc và ghi: `public private(set)` hoặc `public protected(set)`. Quy tắc bất biến ngôn ngữ là **phạm vi `set` không bao giờ được rộng hơn phạm vi `get`** (ví dụ `protected public(set)` là lỗi biên dịch). Khi viết ngắn gọn `private(set) string $state;`, PHP ngầm hiểu phạm vi đọc là `public`.

Đặc biệt, để bảo vệ tính toàn vẹn của `private(set)`, PHP cấm lấy tham chiếu (`&$obj->prop`) từ bên ngoài phạm vi `set` cho phép — ngăn chặn hành vi lách luật đột biến gián tiếp qua reference. Sự kết hợp giữa Property Hooks và Asymmetric Visibility tạo nên phong cách mô hình hóa Entity cực kỳ sắc gọn:

```php
<?php

declare(strict_types=1);

namespace App\Domain\Billing;

interface Identifiable
{
    public string $id { get; }
}

final class Subscription implements Identifiable
{
    // Đọc công khai, chỉ lớp Subscription mới được phép ghi (Asymmetric Visibility)
    public private(set) string $id;
    public private(set) SubscriptionStatus $status;

    // Backed Property Hook: chuẩn hóa email và mở rộng kiểu đầu vào khi set
    public string $billingEmail {
        set(string|\Stringable $value) {
            $normalized = mb_trim(mb_strtolower((string) $value));
            if (!filter_var($normalized, FILTER_VALIDATE_EMAIL)) {
                throw new \InvalidArgumentException("Invalid billing email: {$normalized}");
            }
            $this->billingEmail = $normalized;
        }
    }

    // Virtual Property Hook: không tốn slot bộ nhớ trong đối tượng
    public bool $isActive {
        get => $this->status === SubscriptionStatus::Active;
    }

    public function __construct(
        string $id,
        string $billingEmail,
        public private(set) int $amountCents,
    ) {
        $this->id = $id;
        $this->billingEmail = $billingEmail; // Kích hoạt set hook ngay trong constructor
        $this->status = SubscriptionStatus::Pending;
    }

    public function activate(): void
    {
        if ($this->status !== SubscriptionStatus::Pending) {
            throw new \DomainException('Only pending subscriptions can be activated.');
        }
        $this->status = SubscriptionStatus::Active;
    }
}
```

## 3. Backed Enums & Mô hình Hóa Trạng thái Khép kín

Ra mắt từ PHP 8.1, **Enums** trong PHP không phải là alias của số nguyên như C/C++ mà là một loại lớp đặc biệt (`UnitEnum` và `BackedEnum`) nơi mỗi `case` là một thực thể đơn nhất (singleton instance) được tạo một lần duy nhất trong bộ nhớ. Nhờ đó, phép so sánh hai enum luôn là so sánh định danh con trỏ `===` với chi phí tối thiểu.

**Backed Enums** gắn kèm kiểu vô hướng duy nhất (`int` hoặc `string`), cung cấp sẵn thuộc tính chỉ đọc `->value`, `->name` và hai factory method chuẩn hóa:
- `Enum::from($raw)`: Ánh xạ từ dữ liệu thô (DB/JSON/HTTP), ném `ValueError` nếu không tồn tại case khớp.
- `Enum::tryFrom($raw)`: Trả về `null` nếu không khớp, lý tưởng để kiểm tra dữ liệu đầu vào không tin cậy.

Điểm mạnh khiến Backed Enums trở thành idiom cốt lõi trong Domain-Driven Design trên PHP là chúng **có thể chứa phương thức, hằng số, triển khai `interface` và dùng `trait`** (nhưng bị cấm chứa trạng thái động / properties). Kết hợp với `match`, Enum tạo thành máy trạng thái hữu hạn (Finite State Machine) gọn nhẹ và an toàn kiểu tuyệt đối:

```php
<?php

declare(strict_types=1);

namespace App\Domain\Billing;

enum SubscriptionStatus: string
{
    case Pending   = 'pending';
    case Active    = 'active';
    case PastDue   = 'past_due';
    case Cancelled = 'cancelled';

    public function canTransitionTo(self $next): bool
    {
        return match ($this) {
            self::Pending   => $next === self::Active || $next === self::Cancelled,
            self::Active    => $next === self::PastDue || $next === self::Cancelled,
            self::PastDue   => $next === self::Active || $next === self::Cancelled,
            self::Cancelled => false,
        };
    }

    public function isBillable(): bool
    {
        return $this === self::Active || $this === self::PastDue;
    }
}
```

## 4. Readonly Classes & Wither Pattern với Deep Cloning (PHP 8.3)

Nếu Asymmetric Visibility sinh ra cho các Entity có vòng đời biến đổi, thì **`readonly class`** (PHP 8.2+) là lựa chọn mặc định cho **Value Objects, DTO, Events và Commands**. Đánh dấu `readonly` ở cấp độ lớp tự động biến mọi thuộc tính thành `readonly` đồng thời ngăn chặn việc tạo thuộc tính động (`AllowDynamicProperties` bị cấm trên lớp `readonly`).

Một bài toán kinh điển của lập trình bất biến là **Wither Pattern** (ví dụ chuẩn PSR-7 HTTP `RequestInterface::withHeader()`): làm sao tạo bản sao của một đối tượng `readonly` với một thuộc tính thay đổi? Trước PHP 8.3, việc ghi đè thuộc tính `readonly` bên trong `__clone()` bị cấm, buộc phải sao chép thủ công mọi tham số qua `new self(...)`. Từ **PHP 8.3**, PHP cho phép **tái khởi tạo (re-initialize) thuộc tính `readonly` đúng một lần duy nhất trong quá trình thực thi `__clone()`**, hỗ trợ cả deep cloning cho các thuộc tính là đối tượng con.

```php
<?php

declare(strict_types=1);

namespace App\Http;

final readonly class Money
{
    public function __construct(
        public int $amountMinor,
        public string $currency,
    ) {
        if ($amountMinor < 0) {
            throw new \InvalidArgumentException('Amount cannot be negative.');
        }
    }
}

final readonly class InvoiceDraft
{
    public function __construct(
        public string $invoiceNo,
        public Money $total,
        public \DateTimeImmutable $issuedAt,
    ) {}

    public function __clone()
    {
        // PHP 8.3+: cho phép tái khởi tạo thuộc tính readonly trong __clone()
        $this->issuedAt = new \DateTimeImmutable('now');
    }

    public function withTotal(Money $newTotal): self
    {
        // Sao chép nông + tạo lại đối tượng bất biến với tổng tiền mới
        return new self($this->invoiceNo, $newTotal, $this->issuedAt);
    }
}
```

## 5. Attributes (Metadata Có Cấu trúc) & Built-in Compiler Attributes

Trước PHP 8.0, các framework lớn (Symfony, Doctrine, API Platform) phải nhúng siêu dữ liệu vào comment dạng `@Route("/users")` rồi phân tích chuỗi bằng parser tự viết ở runtime — chậm, dễ sai cú pháp và vô hình trước trình phân tích ngôn ngữ. **Attributes** (`#[...]`) đưa siêu dữ liệu thành **nút AST hạng nhất (first-class AST node)** trong Zend Engine.

Attributes được thiết kế theo triết lý **khởi tạo lười (lazy instantiation)**: trình phân tích chỉ lưu tên lớp attribute và mảng đối số ở thời điểm biên dịch; hàm khởi tạo `__construct()` của lớp Attribute **chỉ chạy khi mã ứng dụng gọi `$reflectionAttr->newInstance()`**. Nhờ đó, gắn hàng chục attributes lên controller không gây chi phí cấp phát đối tượng cho các request không chạm tới Reflection.

Hơn nữa, PHP 8.3 và 8.4 tận dụng chính cơ chế Attribute để cung cấp các kiểm tra hợp đồng ở tầng Engine:
- `#[\Override]` (**PHP 8.3**): Cam kết phương thức này đang ghi đè một phương thức của lớp cha hoặc interface. Nếu lớp cha đổi tên hoặc xóa phương thức đó trong lúc tái cấu trúc, PHP lập tức ném lỗi biên dịch (`Fatal error`) thay vì âm thầm tạo ra một phương thức mồ côi.
- `#[\Deprecated]` (**PHP 8.4**): Chuẩn hóa việc đánh dấu hàm, phương thức, hằng lớp lỗi thời với thông điệp và phiên bản `since`, tự động phát `E_DEPRECATED` khi gọi — đồng bộ cơ chế userland với các hàm lõi C của PHP.
- `#[\SensitiveParameter]` (**PHP 8.2+**): Ẩn giá trị mật khẩu, API key, JWT khỏi stack trace và log ngoại lệ bằng cách bọc vào `SensitiveParameterValue`.

```php
<?php

declare(strict_types=1);

namespace App\Http\Routing;

use Attribute;
use ReflectionClass;

#[Attribute(Attribute::TARGET_METHOD | Attribute::IS_REPEATABLE)]
final readonly class Route
{
    /** @param list<string> $methods */
    public function __construct(
        public string $path,
        public array $methods = ['GET'],
    ) {}
}

abstract class BaseController
{
    abstract public function health(): array;
}

final class OrderController extends BaseController
{
    #[\Override]
    #[Route('/health', methods: ['GET'])]
    public function health(): array
    {
        return ['status' => 'ok'];
    }

    #[Route('/api/v1/orders', methods: ['POST'])]
    public function create(
        string $customerId,
        #[\SensitiveParameter] string $paymentToken,
    ): void {
        // $paymentToken sẽ bị che thành Object(SensitiveParameterValue) nếu có Exception
    }

    #[\Deprecated(message: 'Use create() with idempotency key instead', since: '2.4')]
    public function legacyCreate(): void {}
}

// Khám phá metadata bằng Reflection API (lazy instantiation)
$ref = new ReflectionClass(OrderController::class);
foreach ($ref->getMethods() as $method) {
    foreach ($method->getAttributes(Route::class) as $attr) {
        $route = $attr->newInstance(); // Chỉ lúc này Route::__construct mới chạy
        // Đăng ký [$route->methods, $route->path] => [$ref->getName(), $method->getName()]
    }
}
```

## 6. Idioms Thực chiến: `__invoke`, `new MyClass()->method()` & Kỷ luật Trait

Một số đặc trưng cú pháp khác hoàn thiện phong cách PHP 8.4 hiện đại:
- **Single-Action Invokable Classes (`__invoke`)**: Thay vì dồn 15 action vào một Controller phình to, kiến trúc hiện đại (ADR — Action-Domain-Responder, Command Handlers) thường định nghĩa mỗi nghiệp vụ là một lớp `final readonly` cài đặt `__invoke()`, vừa tiêm phụ thuộc (DI) gọn gàng vừa hoạt động trực tiếp như một `callable`.
- **Khởi tạo không cần ngoặc bao (PHP 8.4)**: Trước 8.4, muốn gọi ngay phương thức trên đối tượng mới tạo phải bọc `(new RequestBuilder())->withTimeout(5)->build()`. PHP 8.4 loại bỏ cặp ngoặc thừa: `new RequestBuilder()->withTimeout(5)->build()`, giúp mã fluent/pipeline sáng sủa hơn hẳn.
- **Traits và Kỷ luật Thành phần hóa**: Trait trong PHP là cơ chế **sao chép ngang ở thời điểm biên dịch (compiler-assisted horizontal reuse)** — không phải đa kế thừa (multiple inheritance). Khi hai trait trùng tên phương thức, lập trình viên phải giải quyết tường minh bằng `insteadof` và `as`. Nguyên tắc vàng của PHP hiện đại là dùng Trait hạn chế cho các tiện ích trạng thái thuần (như `ClockAwareTrait` hoặc helper test), tránh biến Trait thành "thùng rác logic" ẩn giấu phụ thuộc.

:::concept Khi nào dùng Readonly Class vs Asymmetric Visibility vs Property Hooks?
Ba công cụ của PHP 8.2–8.4 phục vụ ba tầng mô hình khác nhau: (1) dùng **`final readonly class`** cho **DTO / Value Object / Domain Event** bất biến hoàn toàn; (2) dùng **`public private(set)`** cho **Entity / Aggregate Root** cần đọc tự do từ tầng trình bày/serializer nhưng chỉ cho phép thay đổi trạng thái qua các phương thức nghiệp vụ có kiểm soát; (3) dùng **Property Hooks** khi cần tính toán dẫn xuất không tốn bộ nhớ (virtual property), chuẩn hóa dữ liệu đầu vào tại ranh giới, hoặc thỏa mãn hợp đồng dữ liệu trên `interface`.
:::

Tổng hợp lại, PHP 8.3/8.4 đã rũ bỏ hoàn toàn gánh nặng cú pháp rườm rà của thập kỷ trước. Tuy nhiên, cú pháp tốt chỉ phát huy tối đa giá trị khi đứng trong một quy trình xử lý lỗi nhất quán, kiến trúc autoload tối ưu và bộ công cụ kiểm tra tĩnh nghiêm ngặt — trọng tâm của Chương 3.
