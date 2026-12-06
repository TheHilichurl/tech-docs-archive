# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Trong hệ thống production thực tế, khả năng diễn đạt lỗi mà không phá vỡ hiệu năng, cách kiểm soát biên giới phụ thuộc giữa hàng trăm module, và độ tin cậy của chuỗi công cụ build/test quyết định trực tiếp chi phí bảo trì. Swift 6 đánh dấu bước chuyển mình căn bản ở cả ba mặt trận này: bổ sung **Typed Throws** cho xử lý lỗi không cấp phát, siết chặt cô lập module với **`package` access** và **access-level imports**, đồng thời thay thế hoàn toàn hạ tầng kiểm thử cũ bằng **`swift-testing`** và biên dịch chéo tĩnh sang Linux qua **Static Linux SDK**.

## 1. Xử lý Lỗi: Từ Untyped `throws` đến Typed Throws (SE-0413)

Mô hình lỗi truyền thống của Swift khác căn bản với ngoại lệ (exceptions) kiểu C++ hay Java: Swift **không thực hiện stack unwinding**. Một hàm đánh dấu `throws` về mặt ABI thực chất trả về một kết quả ngầm theo quy ước gọi đặc biệt (sử dụng thanh ghi lỗi riêng, ví dụ `x21` trên ARM64 hoặc `r12` trên x86-64). Nếu không có lỗi, đường thực thi chính gần như không tốn chi phí (zero-overhead happy path); nếu có lỗi, hàm ghi giá trị lỗi vào thanh ghi lỗi và thực hiện `return` bình thường, còn hàm gọi kiểm tra thanh ghi đó để rẽ nhánh tới khối `catch`.

Tuy nhiên, trước Swift 6, mọi hàm `throws` đều xóa kiểu lỗi thành existential `any Error` (untyped throws). Điều này kéo theo hai hệ lụy: (1) phát sinh cấp phát heap (error boxing) khi tung lỗi; (2) bất khả thi trong môi trường không có runtime động như **Embedded Swift** (vi điều khiển, kernel).

**Typed Throws (SE-0413)** trong Swift 6 cho phép chỉ định chính xác kiểu lỗi cụ thể: `throws(NetworkError)`. Khi có kiểu lỗi cụ thể:
- Khối `do { ... } catch` trở thành **vét cạn (exhaustive)** theo đúng các `case` của enum lỗi, không cần nhánh `catch` dự phòng mù.
- Giá trị lỗi được truyền trực tiếp qua giá trị (value semantics), loại bỏ hoàn toàn chi phí boxing `any Error`.
- Hai trường hợp biên được hợp nhất hoàn hảo vào hệ kiểu: `throws(Never)` tương đương hoàn toàn với hàm không tung lỗi (non-throwing), còn `throws(any Error)` tương đương với `throws` cổ điển. Nhờ đó, một hàm bậc cao như `map` viết với chữ ký `throws(E)` có thể tái sử dụng cho cả closure không lỗi, lỗi cụ thể lẫn lỗi untyped.

```swift
enum ConfigError: Error, Equatable {
    case missingKey(String)
    case invalidPort(String)
    case ioFailure(errno: Int32)
}

struct ServerConfig: Sendable {
    let host: String
    let port: UInt16
}

// Typed throws: zero boxing, kiểm tra vét cạn tại điểm bắt lỗi
func parseConfig(_ env: [String: String]) throws(ConfigError) -> ServerConfig {
    guard let host = env["APP_HOST"], !host.isEmpty else {
        throw .missingKey("APP_HOST") // Suy luận trực tiếp từ ConfigError!
    }
    guard let rawPort = env["APP_PORT"] else {
        throw .missingKey("APP_PORT")
    }
    guard let port = UInt16(rawPort), port > 0 else {
        throw .invalidPort(rawPort)
    }
    return ServerConfig(host: host, port: port)
}

func boot(env: [String: String]) {
    var fdOpen = true
    defer {
        // Chạy theo thứ tự LIFO khi thoát scope bất kể return hay throw
        fdOpen = false
    }
    do {
        let cfg = try parseConfig(env)
        print("Listening on \(cfg.host):\(cfg.port), fd=\(fdOpen)")
    } catch .missingKey(let k) {
        print("Thiếu biến môi trường: \(k)")
    } catch .invalidPort(let raw) {
        print("Cổng không hợp lệ: \(raw)")
    } catch .ioFailure(let code) {
        print("Lỗi hệ thống: \(code)")
    }
    // Không cần `catch` tổng quát vì trình biên dịch đã chứng minh vét cạn!
}
```

Cần phân biệt rõ ba tầng lỗi trong idiom Swift:
1. **Lỗi nghiệp vụ / có thể phục hồi**: dùng `throws(E)` (nội bộ module, thư viện hiệu năng cao, Embedded Swift) hoặc untyped `throws` (ở biên giới API công khai cần tiến hóa linh hoạt mà không làm vỡ tương thích nguồn mỗi khi thêm mã lỗi mới).
2. **Giá trị vắng mặt đơn giản**: dùng `Optional<T>`.
3. **Vi phạm bất biến lập trình (programmer error)**: dùng `precondition(_:)` hoặc `fatalError(_:)` để dừng chương trình tức thì (trap) thay vì để trạng thái hỏng lan truyền.

## 2. Hệ thống Module, Kiểm soát Khả kiến & Biên giới Phụ thuộc

Đơn vị biên dịch và đóng gói trong Swift là **Module** (tương ứng một `target` trong SwiftPM). Swift cung cấp sáu mức độ truy cập theo thứ tự thu hẹp dần:
- `open`: công khai ra ngoài module và cho phép lớp bên ngoài kế thừa / ghi đè phương thức.
- `public`: công khai ra ngoài module nhưng cấm kế thừa/ghi đè từ bên ngoài (ngăn fragile base class).
- **`package` (SE-0386)**: khả kiến giữa tất cả các module nằm chung một Swift Package nhưng ẩn hoàn toàn với người dùng bên ngoài package — lấp khoảng trống kiến trúc kéo dài gần một thập kỷ khi trước đây mọi API chia sẻ nội bộ giữa hai target đều phải mở `public`.
- `internal` (mặc định): chỉ thấy trong cùng module.
- `fileprivate` và `private`: giới hạn trong tệp nguồn hoặc khai báo hiện tại (kèm các `extension` trong cùng tệp).

Một đột phá quan trọng về kiểm soát đồ thị biên dịch trong Swift 6 là **Access-level Modifiers on Import Declarations (SE-0409)**. Trước đây, mọi câu lệnh `import Foo` mặc định làm rò rỉ kiểu của `Foo` ra giao diện công khai (`.swiftinterface`), buộc toàn bộ module hạ lưu phải tải theo đồ thị phụ thuộc bắc cầu và làm chậm biên dịch tăng dần. Từ Swift 6, lập trình viên có thể viết `internal import CryptoExtras` hoặc `private import SQLiteC`; trình biên dịch sẽ báo lỗi ngay nếu bất kỳ hàm `public` nào vô tình để lộ kiểu từ module `internal import`, thu hẹp đáng kể bề mặt ABI và thời gian tái biên dịch.

Đối với thư viện nhị phân phân phối dạng `.xcframework` (Library Evolution mode — `-enable-library-evolution`), Swift tách biệt kiểu ổn định bố cục (`@frozen struct` / `@frozen enum`) với kiểu có thể mở rộng trường mới trong tương lai mà không phá vỡ ABI của ứng dụng đã biên dịch sẵn (đổi lại chi phí gián tiếp khi truy cập bố cục kiểu không `@frozen`).

```swift
// Kiểm soát chặt biên giới phụ thuộc trong Swift 6 (SE-0386 & SE-0409)
public import Foundation          // Cho phép xuất hiện trong chữ ký public API
internal import CompressionC      // Ẩn hoàn toàn khỏi .swiftinterface của module

package struct WireFrameHeader: Sendable {
    package let version: UInt8
    package let flags: UInt8
    package let length: UInt32
}

@frozen
public enum CompressionLevel: UInt8, Sendable {
    case none = 0
    case fast = 1
    case balanced = 6
    case max = 9
}
```

## 3. Build Toolchain, SwiftPM, Testing & Chuẩn Vận hành 2026

Hệ sinh thái công cụ của Swift năm 2026 đã thoát khỏi sự phụ thuộc độc quyền vào Xcode GUI để hình thành chuỗi CLI chuẩn hóa trên cả macOS, Linux và Windows:

1. **Swift Package Manager (`Package.swift`)**: Tệp manifest viết trực tiếp bằng Swift. Trong Swift 6, gói khai báo `// swift-tools-version: 6.0` (hoặc 6.1/6.2) sẽ mặc định kích hoạt **Swift 6 Language Mode** (bật hoàn toàn kiểm tra data-race tại biên dịch). Các dự án di trú dần có thể giữ `.v5` ở cấp package và bật từng tính năng bằng `SwiftSetting.enableUpcomingFeature(...)` cho từng target.
2. **Static Linux SDK**: Cho phép máy trạm macOS (Apple Silicon) biên dịch chéo trực tiếp ra tệp thực thi Linux tĩnh hoàn toàn (`swift build --swift-sdk x86_64-swift-linux-musl -c release`) liên kết tĩnh với `musl` và Swift runtime — triển khai thẳng vào container `FROM scratch` mà không cần cài thư viện hệ thống hay Docker build chậm chạp.
3. **`swift-testing`**: Thư viện kiểm thử hiện đại thay thế `XCTest`, sử dụng Swift Macros (`@Test`, `@Suite`, `#expect`, `#require`). Khác với `XCTAssertEqual` cồng kềnh, `#expect(a == b)` phân tích AST tại biên dịch để in chi tiết từng vế biểu thức khi thất bại; các test mặc định chạy **song song trong tiến trình** qua Swift Concurrency, hỗ trợ test tham số hóa (`arguments:`) và gắn thẻ (`.tags(...)`).
4. **`swift-format` & `swiftly`**: Công cụ định dạng và lint `swift-format` đã được tích hợp trực tiếp vào toolchain chuẩn (`swift format lint --strict`). Việc quản lý đa phiên bản toolchain trên Linux/macOS được chuẩn hóa qua **`swiftly`** (tương đương `rustup` trong hệ sinh thái Rust).

```swift
// Package.swift chuẩn Swift 6 (2026) với kiểm tra đồng thời và swift-testing
// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "EdgeRouter",
    platforms: [.macOS(.v15)],
    products: [
        .library(name: "RouterCore", targets: ["RouterCore"]),
        .executable(name: "edge-router", targets: ["EdgeRouterCLI"])
    ],
    dependencies: [
        .package(url: "https://github.com/apple/swift-nio.git", from: "2.75.0"),
        .package(url: "https://github.com/apple/swift-log.git", from: "1.6.0")
    ],
    targets: [
        .target(
            name: "RouterCore",
            dependencies: [.product(name: "Logging", package: "swift-log")],
            swiftSettings: [
                .enableUpcomingFeature("ExistentialAny"),
                .enableUpcomingFeature("InternalImportsByDefault")
            ]
        ),
        .executableTarget(
            name: "EdgeRouterCLI",
            dependencies: ["RouterCore", .product(name: "NIOCore", package: "swift-nio")]
        ),
        .testTarget(
            name: "RouterCoreTests",
            dependencies: ["RouterCore"]
        )
    ]
)
```

```swift
// Kiểm thử song song hiện đại với swift-testing (2026)
import Testing
@testable import RouterCore

@Suite("Config Parsing", .tags(.fast))
struct ConfigParserTests {
    @Test("Từ chối cổng không hợp lệ", arguments: ["0", "-1", "70000", "abc"])
    func rejectsInvalidPorts(rawPort: String) {
        let env = ["APP_HOST": "127.0.0.1", "APP_PORT": rawPort]
        #expect(throws: ConfigError.invalidPort(rawPort)) {
            try parseConfig(env)
        }
    }

    @Test("Giải mã cấu hình hợp lệ")
    func parsesValidConfig() throws {
        let cfg = try #require(try? parseConfig(["APP_HOST": "0.0.0.0", "APP_PORT": "8080"]))
        #expect(cfg.host == "0.0.0.0")
        #expect(cfg.port == 8080)
    }
}
```

:::modern2026 Tiến hóa Toolchain & Hệ sinh thái Build Swift (2024 → 2026) | status=evolved
So với giai đoạn Swift 5.x còn gắn chặt với Xcode, XCTest đơn luồng và phụ thuộc nặng vào container Ubuntu lớn khi triển khai server, bộ công cụ Swift 6 năm 2026 đã chuyển dịch rõ rệt theo hướng hệ thống độc lập nền tảng:
- **`swift-testing`** thay thế mặc định cho `XCTest` ở tầng unit/integration test nhờ cú pháp macro `#expect`/`#require`, chạy song song bằng cooperative thread pool và loại bỏ yêu cầu kế thừa `XCTestCase` (vốn dựa trên Objective-C runtime trên Apple và danh sách `LinuxMain` thủ công trước kia).
- **Static Linux SDK** kết hợp `musl` giúp xuất binary tĩnh đơn lẻ dưới vài chục MB từ máy macOS mà không phụ thuộc phiên bản glibc của máy chủ đích.
- **`swift-format` tích hợp sẵn** trong toolchain chính thức cùng trình quản lý **`swiftly`** và **SourceKit-LSP** cải tiến (hỗ trợ nền biên dịch index trên nền tảng VS Code/Neovim) thu hẹp đáng kể khoảng cách trải nghiệm phát triển ngoài Xcode, dù thời gian biên dịch sạch của SwiftPM trên đồ thị macro `SwiftSyntax` vẫn là một nút cổ chai cần tối ưu.
:::

Bằng cách hợp nhất Typed Throws, cô lập phụ thuộc `internal import`/`package`, kiểm thử song song `swift-testing` và xuất binary tĩnh Linux, Swift 6 hoàn thiện nền móng kỹ thuật để vận hành ngoài phạm vi ứng dụng di động Apple — chuẩn bị trực tiếp cho phần giải phẫu bộ nhớ và runtime ở Chương 4.
