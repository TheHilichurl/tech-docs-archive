# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Khác với Go (goroutines + M:N scheduler tích hợp) hay Rust (Tokio async runtime đa luồng), PHP vốn sinh ra trong mô hình đồng thời **đa tiến trình không chia sẻ trạng thái (Shared-Nothing Multi-Process)** do máy chủ web và trình quản lý tiến trình điều phối. Tuy nhiên, trong giai đoạn 2024–2026, bức tranh đồng thời và tích hợp tầng thấp của PHP đã mở rộng mạnh mẽ theo ba hướng: (1) chuyển dịch từ PHP-FPM sang các **Persistent Application Workers** như FrankenPHP, RoadRunner và Swoole; (2) hợp nhất lập trình bất đồng bộ không tô màu hàm bằng **Fibers**; và (3) kết nối trực tiếp vào thư viện C/Rust native thông qua **`FFI::cdef()`** mà không cần viết PHP C-extension.

## 1. PHP-FPM Shared-Nothing vs Persistent Workers (FrankenPHP, RoadRunner, Swoole)

Ở kiến trúc truyền thống (**Nginx + PHP-FPM**), một tiến trình master quản lý nhóm các worker OS độc lập (`pm.max_children`). Mỗi worker chỉ phục vụ đúng **một HTTP request tại một thời điểm** trên một luồng duy nhất; khi request chờ truy vấn PostgreSQL hay gọi API bên thứ ba, toàn bộ worker đó bị chặn (blocking I/O). Đổi lại, lập trình viên không bao giờ phải xử lý mutex, deadlock hay data race trong không gian ứng dụng, và mọi trạng thái đều sạch bóng sau mỗi request.

Nhược điểm lớn của PHP-FPM là **chi phí boot lặp lại**: dù OPcache đã loại bỏ chi phí biên dịch mã nguồn, mỗi request vẫn phải khởi tạo lại DI Container, nạp cấu hình, thiết lập router và mở lại kết nối TCP/TLS tới cơ sở dữ liệu hoặc Redis (nếu không đi qua proxy như PgBouncer).

Để phá vỡ trần độ trễ (latency floor) ~5–15 ms đó, hệ sinh thái PHP hiện đại ứng dụng rộng rãi mô hình **Persistent Worker** — khởi động ứng dụng một lần duy nhất trong RAM rồi dùng chính vòng lặp worker xử lý hàng nghìn request liên tiếp:
- **FrankenPHP** (được The PHP Foundation chính thức bảo trợ): Xây dựng trực tiếp trên máy chủ web Caddy (viết bằng Go) và nhúng thẳng thư viện `libphp` (biên dịch ở chế độ ZTS — Zend Thread Safety) qua CGo. Trong **Worker Mode**, FrankenPHP loại bỏ hoàn toàn lớp proxy FastCGI giữa Nginx và PHP-FPM, đồng thời cung cấp sẵn HTTP/3, Early Hints (103), tự động cấp chứng chỉ TLS và nén Zstandard.
- **RoadRunner**: Application server viết bằng Go điều phối một pool các tiến trình PHP worker dài hạn qua giao thức IPC tốc độ cao (Goridge) trên pipe hoặc Unix domain socket — giữ hoàn toàn cô lập bộ nhớ ở cấp tiến trình OS.
- **Swoole / OpenSwoole**: Extension C++ đưa thẳng event loop (`epoll`/`kqueue`) và hệ thống coroutine vào bên trong PHP, tự động hook các hàm I/O chặn (`PDO`, `mysqli`, `curl`, `file_get_contents`) thành non-blocking I/O, cho phép một worker duy nhất phục vụ hàng nghìn kết nối đồng thời.

```php
<?php

declare(strict_types=1);

// FrankenPHP Worker Mode: boot ứng dụng 1 lần, phục vụ N request liên tiếp
require __DIR__ . '/../vendor/autoload.php';

$kernel = new \App\Http\Kernel($_ENV['APP_ENV'] ?? 'prod');
$kernel->boot();

$maxRequests = (int) ($_ENV['MAX_REQUESTS'] ?? 5000);
$handled = 0;

$handler = static function () use ($kernel): void {
    $request = \App\Http\ServerRequest::fromGlobals();
    try {
        $response = $kernel->handle($request);
        $response->emit();
    } finally {
        // BẮT BUỘC: tẩy sạch mọi trạng thái theo từng request để ngăn state leakage
        $kernel->resetRequestState();
    }
};

while ($handled < $maxRequests && \frankenphp_handle_request($handler)) {
    ++$handled;
    // Thu gom chu kỳ tham chiếu vòng định kỳ nhằm tránh đỉnh RAM kéo dài
    if ($handled % 250 === 0) {
        gc_collect_cycles();
    }
}
```

:::concept Kỷ luật Vệ sinh Trạng thái (State Hygiene) trong Persistent Workers
Khi rời bỏ PHP-FPM sang FrankenPHP, RoadRunner hay Swoole, bạn **đánh đổi cơ chế bảo vệ "Zero Leak" tự động của `RSHUTDOWN`** lấy thông lượng gấp 3–6 lần. Mọi thuộc tính `static`, bộ đệm in-memory trong singleton, hoặc `AuthContext` gắn nhầm vào dịch vụ chia sẻ sẽ **tồn tại xuyên suốt từ request của Người dùng A sang Người dùng B** — gây ra lỗ hổng rò rỉ dữ liệu xuyên phiên (cross-tenant data leak) cực kỳ nghiêm trọng. Quy tắc bắt buộc khi vận hành Persistent Worker: (1) triển khai giao diện `ResetInterface` cho mọi service có trạng thái cục bộ; (2) tuyệt đối không lưu dữ liệu phiên trong biến `static` hoặc siêu biến toàn cục; (3) cấu hình giới hạn `maxRequests` (ví dụ 2.000–10.000) để tự động tái chế worker và cắt đứt mọi rò rỉ bộ nhớ tiềm ẩn từ C-extension.
:::

## 2. Fibers (PHP 8.1+) & Đồng thời Hợp tác (Cooperative Multitasking)

Trước PHP 8.1, việc viết mã bất đồng bộ trong PHP (ReactPHP, AMPHP v2) buộc phải dựa vào chuỗi Promise lồng nhau (`->then()->then()`) hoặc lạm dụng `Generator` (`yield`) — kéo theo bài toán kinh điển **"Function Coloring"**: mọi hàm nằm trên đường gọi tới một thao tác I/O bất đồng bộ đều phải đổi chữ ký sang trả về `Promise`/`Generator`, phá vỡ tính tương thích với các giao diện đồng bộ chuẩn PSR.

**`Fiber`** (PHP 8.1+) giải quyết tận gốc vấn đề này bằng **stackful coroutines** (coroutine có ngăn xếp đầy đủ). Mỗi `Fiber` sở hữu một ngăn xếp C (C stack) và khung thực thi VM riêng biệt (cấp phát qua `boost.context` hoặc `ucontext`). Nhờ đó, mã ứng dụng có thể gọi `Fiber::suspend($value)` ở **bất kỳ độ sâu gọi hàm nào**, tạm dừng toàn bộ chuỗi lời gọi hiện tại để nhường CPU cho bộ lập lịch (scheduler), rồi sau đó tiếp tục chính xác tại câu lệnh tiếp theo thông qua `$fiber->resume($result)` mà **không cần đổi chữ ký hàm trung gian**.

Cần nhấn mạnh một ranh giới thiết kế quan trọng: **`Fiber` KHÔNG phải là đa luồng song song (parallelism)** và bản thân PHP lõi **không kèm event loop mặc định**. Tất cả các Fiber chạy trên cùng một luồng OS theo mô hình hợp tác (cooperative); nếu một Fiber chạy vòng lặp CPU-bound nặng mà không gọi `suspend()`, toàn bộ các Fiber khác sẽ bị chặn. Trong thực tế sản xuất 2026, kỹ sư không tự viết event loop thủ công mà dùng **RevoltPHP** (lớp event loop chuẩn chung) cùng **AMPHP v3** hoặc **ReactPHP** để thực hiện truy vấn HTTP/SQL/Redis đồng thời không chặn.

Dưới đây là một bộ lập lịch non-blocking thu gọn sử dụng `Fiber` kết hợp `stream_select()` minh họa đúng cơ chế vận hành bên dưới RevoltPHP/AMPHP:

```php
<?php

declare(strict_types=1);

namespace App\Async;

use Fiber;

final class MiniEventLoop
{
    /** @var array<int, array{stream: resource, fiber: Fiber}> */
    private array $readWatchers = [];

    /** @var list<Fiber> */
    private array $fibers = [];

    public function spawn(callable $task): void
    {
        $fiber = new Fiber($task);
        $this->fibers[] = $fiber;
        $fiber->start();
    }

    /**
     * Tạm dừng Fiber hiện tại cho tới khi socket sẵn sàng đọc dữ liệu (non-blocking).
     * @param resource $stream
     */
    public function awaitReadable($stream): string
    {
        $fiber = Fiber::getCurrent();
        if ($fiber === null) {
            throw new \LogicException('awaitReadable() must be called inside a Fiber.');
        }

        stream_set_blocking($stream, false);
        $id = (int) $stream;
        $this->readWatchers[$id] = ['stream' => $stream, 'fiber' => $fiber];

        // Nhường CPU về cho vòng lặp sự kiện mà không làm đổi chữ ký caller
        return (string) Fiber::suspend();
    }

    public function run(): void
    {
        while ($this->readWatchers !== []) {
            $read = array_column($this->readWatchers, 'stream');
            $write = $except = null;

            if (stream_select($read, $write, $except, 1, 0) > 0) {
                foreach ($read as $readyStream) {
                    $id = (int) $readyStream;
                    $watcher = $this->readWatchers[$id];
                    unset($this->readWatchers[$id]);

                    $chunk = stream_get_contents($readyStream);
                    $watcher['fiber']->resume($chunk === false ? '' : $chunk);
                }
            }
        }
    }
}
```

## 3. Giao tiếp Native (FFI): `FFI::cdef()`, Struct C & Tối ưu hóa Preload

Trước PHP 7.4, muốn tận dụng một thư viện C, C++ hay Rust biên dịch ra `.so` / `.dll` / `.dylib` (ví dụ nén dữ liệu, mật mã học, xử lý ảnh, inference mô hình nhẹ), đội ngũ kỹ thuật bắt buộc phải viết một PHP Extension bằng C, làm việc trực tiếp với macro nội bộ Zend Engine (`ZEND_PARSE_PARAMETERS_START`, `RETURN_STRINGL`) và biên dịch lại cho từng bản minor của PHP.

Extension lõi **`ext-ffi`** (dựa trên `libffi`) cho phép mã PHP thuần khai báo trực tiếp các chữ ký hàm và cấu trúc dữ liệu C qua **`FFI::cdef()`**, tải thư viện chia sẻ động, cấp phát mảng/struct C nằm ngoài ZendMM và gọi thẳng vào ABI C bản địa.

```php
<?php

declare(strict_types=1);

namespace App\Native;

use FFI;

final class ZlibNativeBridge
{
    private FFI $ffi;

    public function __construct(string $sharedLib = 'libz.so.1')
    {
        // Định nghĩa C header tối giản tương thích ABI của zlib (.so trên Linux / zlib1.dll trên Windows)
        $cHeader = <<<'C'
            typedef unsigned long uLong;
            typedef unsigned long uLongf;
            typedef unsigned char Bytef;

            const char *zlibVersion(void);
            uLong compressBound(uLong sourceLen);
            int compress2(Bytef *dest, uLongf *destLen, const Bytef *source, uLong sourceLen, int level);
            uLong crc32(uLong crc, const Bytef *buf, unsigned int len);
        C;

        $this->ffi = FFI::cdef($cHeader, $sharedLib);
    }

    public function version(): string
    {
        return (string) $this->ffi->zlibVersion();
    }

    public function compressFast(string $payload, int $level = 6): string
    {
        $srcLen = strlen($payload);
        $maxDestLen = $this->ffi->compressBound($srcLen);

        // Cấp phát bộ đệm C native (được quản lý bởi FFI::CData và giải phóng tự động khi hết scope)
        $destBuf = $this->ffi->new("Bytef[{$maxDestLen}]");
        $destLen = $this->ffi->new('uLongf');
        $destLen->cdata = $maxDestLen;

        $status = $this->ffi->compress2($destBuf, FFI::addr($destLen), $payload, $srcLen, $level);
        if ($status !== 0) {
            throw new \RuntimeException("zlib compress2 failed with native status code: {$status}");
        }

        // Chép đúng số byte đã nén từ vùng nhớ C về chuỗi nhị phân zend_string của PHP
        return FFI::string($destBuf, (int) $destLen->cdata);
    }
}
```

### Kỷ luật Hiệu năng & Bảo mật của FFI trong Sản xuất

Dù tiện lợi, `FFI::cdef()` mang ba đánh đổi kỹ thuật nghiêm trọng cần kiểm soát chặt:
1. **Chi phí phân tích C Header**: Gọi `FFI::cdef()` trực tiếp trong từng HTTP request buộc PHP phân tích lại toàn bộ khai báo C mỗi lần chạy — cực kỳ tốn CPU. Giải pháp chuẩn sản xuất là cấu hình `ffi.enable=preload` trong `php.ini`, khai báo tiêu đề C trong tệp `.h` có chỉ thị `#define FFI_SCOPE "ZLIB_SCOPE"` và `#define FFI_LIB "libz.so.1"`, nạp **một lần duy nhất** bằng `FFI::load(__DIR__ . '/zlib.h')` trong script `opcache.preload`, rồi ở mã ứng dụng chỉ gọi `FFI::scope('ZLIB_SCOPE')` với chi phí gần như bằng 0.
2. **Chi phí Marshalling & Call Overhead**: Mỗi lời gọi xuyên ranh giới `zval ↔ libffi ↔ C ABI` chậm hơn gọi hàm PHP thuần hoặc C-extension gốc. Do đó, FFI **không phù hợp cho các lời gọi li ti lặp hàng triệu lần** (chatty API — ví dụ gọi hàm C xử lý từng pixel một), mà chỉ hiệu quả khi truyền khối dữ liệu lớn (coarse-grained batch) để mã C/Rust xử lý trọn vẹn bên trong một lần gọi.
3. **Thoát khỏi Sandbox An toàn Bộ nhớ**: Mọi thao tác con trỏ sai lệch, tràn bộ đệm (`buffer overflow`), hoặc giải phóng bộ nhớ không sở hữu (`FFI::new(..., owned: false)`) sẽ lập tức gây **`SIGSEGV` (Segmentation Fault)** đánh sập toàn bộ tiến trình worker PHP — điều không bao giờ xảy ra trong mã PHP thuần. Đó cũng là lý do cấu hình mặc định an toàn nhất trên production là `ffi.enable=preload`, không bao giờ bật `ffi.enable=true` tràn lan cho web worker.

```c
/* config/ffi/crypto_bridge.h — Nạp 1 lần qua opcache.preload */
#define FFI_SCOPE "CRYPTO_NATIVE"
#define FFI_LIB "/usr/local/lib/libfast_hash.so"

typedef struct {
    unsigned char digest[32];
    unsigned long elapsed_ns;
} HashResult;

int fast_blake3_hash(const unsigned char *input, size_t input_len, HashResult *out);
```

```php
<?php

declare(strict_types=1);

// 1) Trong config/preload.php (chạy duy nhất 1 lần lúc khởi động master process):
// FFI::load(__DIR__ . '/ffi/crypto_bridge.h');

// 2) Trong tầng ứng dụng (không phân tích lại header, không cần ffi.enable=true):
$ffi = \FFI::scope('CRYPTO_NATIVE');
$result = $ffi->new('HashResult');
$input = 'payload-to-hash';

if ($ffi->fast_blake3_hash($input, strlen($input), \FFI::addr($result)) !== 0) {
    throw new \RuntimeException('Native hash computation failed.');
}

$rawDigest = \FFI::string($result->digest, 32);
$hexDigest = bin2hex($rawDigest);
```

Từ PHP-FPM cô lập tuyệt đối, FrankenPHP Worker Mode siêu tốc, Fibers hợp tác không tô màu hàm cho tới FFI gọi trực tiếp thư viện C/Rust, PHP 8.4 sở hữu một hộp công cụ vận hành đa dạng đáng kinh ngạc. Nhưng mọi lựa chọn kiến trúc đều mang cái giá phải trả — Chương 6 sẽ thực hiện cuộc phản biện kỹ thuật thẳng thắn về các điểm yếu cốt lõi, nợ lịch sử và những ranh giới nơi kỹ sư không nên chọn PHP vào năm 2026.
