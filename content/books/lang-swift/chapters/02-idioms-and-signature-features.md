# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu cú pháp cơ bản của Swift trông thân quen với bất kỳ kỹ sư nào từng làm việc với Rust, Kotlin hay TypeScript, thì bản sắc thực sự của Swift nằm ở giao điểm giữa **Protocol-Oriented Programming (POP)**, **Copy-on-Write Value Semantics**, **Noncopyable Ownership (`~Copyable`)**, sự phân tách tường minh giữa **`some` và `any`**, cùng hệ thống **Swift Macros** xử lý trực tiếp trên cây cú pháp `SwiftSyntax`. Hiểu sai những cơ chế này là nguyên nhân phổ biến nhất dẫn đến lỗi điều phối hàm (dispatch bug), cấp phát heap ngoài ý muốn và suy giảm hiệu năng nghiêm trọng.

## 1. Protocol-Oriented Programming & Bẫy Static vs Dynamic Dispatch

Khác với hướng đối tượng cổ điển dựa trên cây kế thừa lớp (class inheritance), Swift khuyến khích mô hình hóa hành vi thông qua **Protocol** kết hợp với **`struct` / `enum`** và **Protocol Extensions** cung cấp cài đặt mặc định. Protocol trong Swift không chỉ định nghĩa phương thức mà còn định nghĩa **Associated Types** (kiểu liên kết), điều kiện ràng buộc (`where Element: Comparable`), và có thể mở rộng hồi tố (retroactive conformance) cho các kiểu có sẵn từ thư viện khác.

Tuy nhiên, thiết kế này ẩn chứa một **bẫy điều phối (dispatch pitfall)** kinh điển mà mọi kỹ sư Swift cần nắm rõ ở cấp độ bảng chứng kiến (Protocol Witness Table — PWT):
- Nếu một phương thức được khai báo trong **thân `protocol`** và có cài đặt mặc định trong `extension`, nó xuất hiện trong PWT. Khi gọi qua biến kiểu existential (`any Protocol`) hoặc ngữ cảnh generic, lời gọi đi qua **dynamic dispatch** (hoặc witness table lookup) và chọn đúng bản ghi đè của kiểu cụ thể.
- Nếu một phương thức **chỉ được định nghĩa trong `extension`** mà không có mặt trong yêu cầu của thân `protocol`, nó được liên kết tĩnh (**static dispatch**) dựa trên kiểu khai báo tại điểm gọi, bất chấp kiểu cụ thể có định nghĩa một phương thức cùng tên hay không.

```swift
protocol MetricSink {
    func record(_ value: Double) // Có trong Protocol Witness Table -> Dynamic Dispatch
}

extension MetricSink {
    func record(_ value: Double) {
        print("Default sink: \(value)")
    }
    // KHÔNG có trong thân protocol -> Static Dispatch theo kiểu tĩnh!
    func flush() {
        print("Default flush (static)")
    }
}

struct PrometheusSink: MetricSink {
    func record(_ value: Double) {
        print("Prometheus: \(value)")
    }
    func flush() {
        print("Prometheus flush (shadowing!)")
    }
}

let concrete = PrometheusSink()
let erased: any MetricSink = concrete

concrete.record(1.0) // "Prometheus: 1.0"
erased.record(1.0)   // "Prometheus: 1.0" (qua PWT)
concrete.flush()     // "Prometheus flush (shadowing!)"
erased.flush()       // "Default flush (static)" <-- BẪY KINH ĐIỂN!
```

Quy tắc kiến trúc an toàn là: mọi điểm mở rộng được phép ghi đè (customization point) bắt buộc phải khai báo trong thân `protocol`; các hàm chỉ nằm trong `extension` chỉ nên là hàm tiện ích (convenience wrapper) không bao giờ bị kiểu con định nghĩa trùng chữ ký.

## 2. Tự xây dựng Copy-on-Write (CoW) Value Semantics

Swift không tự động áp dụng Copy-on-Write cho `struct` do người dùng tự định nghĩa. Nếu một `struct` chứa 10 trường dữ liệu lớn, gán nó sẽ sao chép toàn bộ (eager copy); ngược lại nếu `struct` bọc một `class` lưu trữ nội bộ mà không kiểm tra tính duy nhất, hai biến `struct` sẽ vô tình chia sẻ cùng trạng thái khả biến (reference semantics bị rò rỉ).

Idiom chuẩn trong Swift để cài đặt cấu trúc dữ liệu giá trị cỡ lớn (như B-Tree, RingBuffer, Persistent Vector) là kết hợp một lớp lưu trữ nội bộ (`private final class Storage`) với hàm runtime **`isKnownUniquelyReferenced(&storage)`**. Hàm này kiểm tra nguyên tử xem bộ đếm tham chiếu mạnh (strong refcount) của đối tượng có đúng bằng 1 và không có tham chiếu Objective-C nào hay không.

```swift
// Triển khai CoW RingBuffer chuẩn mực với value semantics tuyệt đối
struct ByteBuffer: Equatable {
    private final class Storage {
        var bytes: [UInt8]
        init(_ bytes: [UInt8]) { self.bytes = bytes }
        func clone() -> Storage { Storage(bytes) }
    }

    private var storage: Storage

    init(_ bytes: [UInt8] = []) {
        self.storage = Storage(bytes)
    }

    private mutating func ensureUnique() {
        // Phải truyền &storage trực tiếp, không gán qua biến tạm!
        if !isKnownUniquelyReferenced(&storage) {
            storage = storage.clone()
        }
    }

    mutating func append(_ byte: UInt8) {
        ensureUnique()
        storage.bytes.append(byte)
    }

    subscript(index: Int) -> UInt8 {
        get { storage.bytes[index] }
        set {
            ensureUnique()
            storage.bytes[index] = newValue
        }
    }

    static func == (lhs: ByteBuffer, rhs: ByteBuffer) -> Bool {
        // Fast-path O(1) nếu hai value cùng trỏ tới một Storage bất biến
        if lhs.storage === rhs.storage { return true }
        return lhs.storage.bytes == rhs.storage.bytes
    }
}
```

Lưu ý chi tiết tinh vi: `isKnownUniquelyReferenced` **chỉ trả về `true` cho các lớp Swift thuần (pure Swift class)**. Nếu lớp `Storage` kế thừa từ `NSObject` để tương tác Objective-C, hàm này luôn trả về `false` vì Objective-C runtime có thể nắm giữ tham chiếu yếu hoặc autorelease không kiểm soát được theo cùng cơ chế nội bộ của Swift, dẫn đến việc sao chép bộ đệm xảy ra ở mọi phép ghi!

## 3. Noncopyable Types (`~Copyable`) & Quyền sở hữu Tinh gọn

Trước Swift 5.9/6, muốn quản lý tài nguyên hệ thống có tính duy nhất (file descriptor, socket, mutex guard, vùng bộ nhớ `mmap`) một cách tự động bằng `deinit`, lập trình viên buộc phải dùng `class` — chấp nhận chi phí cấp phát heap, header 16 byte và phép tăng/giảm ARC nguyên tử.

Swift 6 chuẩn hóa **Noncopyable Types (`~Copyable`)** kết hợp đầy đủ với generics (`<T: ~Copyable>`, SE-0427) và hỗ trợ `Optional` cho kiểu không sao chép. Một `struct: ~Copyable` nằm hoàn toàn trên stack (zero heap allocation, zero ARC refcount), có thể khai báo `deinit` chạy tất định ngay khi ra khỏi scope, và cung cấp các phương thức `consuming` (nuốt trọn giá trị, kết thúc vòng đời tại điểm gọi) và `borrowing` (mượn đọc không chuyển quyền sở hữu).

```swift
import Glibc // hoặc Darwin trên Apple platforms

struct OwnedFD: ~Copyable {
    private let fd: Int32

    init(rawFD: Int32) {
        self.fd = rawFD
    }

    // Mượn chỉ đọc, không tiêu thụ quyền sở hữu
    borrowing func isValid() -> Bool {
        fd >= 0
    }

    // Tiêu thụ giá trị và huỷ kích hoạt deinit bằng `discard self`
    consuming func closeExplicitly() throws {
        let descriptor = self.fd
        discard self // Ngăn deinit đóng trùng fd lần thứ hai
        if close(descriptor) != 0 {
            throw POSIXError(.EBADF)
        }
    }

    deinit {
        if fd >= 0 {
            _ = close(fd)
        }
    }
}
```

Cú pháp `discard self` trong hàm `consuming` là chi tiết thiết kế then chốt: nó báo cho trình biên dịch hủy bỏ lời gọi `deinit` tự động của đối tượng sau khi tài nguyên đã được chuyển giao hoặc đóng tường minh (có kiểm tra lỗi), giải quyết bài toán kinh điển mà `Drop` trong Rust phải xử lý bằng `ManuallyDrop` hoặc `mem::forget`.

:::concept `some Protocol` (Opaque) vs `any Protocol` (Existential)
Swift 6 bắt buộc phân biệt tường minh giữa hai hình thức trừu tượng hóa giao thức:
- **`some Sequence<Int>` (Opaque Type)**: Kiểu cụ thể chỉ có **một** và được quyết định tại biên dịch (từ phía người gọi khi dùng ở tham số, hoặc từ phía thân hàm khi dùng ở giá trị trả về). Cho phép compiler thực hiện specialization, inline và giữ định danh kiểu (type identity) mà không tốn chi phí boxing.
- **`any Sequence<Int>` (Existential Type)**: Một hộp chứa động có thể lưu **nhiều kiểu cụ thể khác nhau** tại thời điểm chạy (ví dụ `[any Shape]`). Trả giá bằng cấu trúc Existential Container (40 byte trên 64-bit), khả năng cấp phát heap nếu payload vượt quá 24 byte, và gián tiếp qua bảng chứng kiến (VWT/PWT). Nguyên tắc vàng của Swift 6: luôn ưu tiên `some` và chỉ dùng `any` khi thực sự cần tập hợp dị kiểu (heterogeneous collection) hoặc lưu trữ xóa kiểu động.
:::

## 4. Primary Associated Types, Result Builders & Swift Macros

Để giảm bớt cú pháp `where` rườm rà khi làm việc với opaque và existential types, Swift giới thiệu **Primary Associated Types** (`protocol Collection<Element>`). Thay vì phải viết `<C: Collection> (_ items: C) where C.Element == Int`, kỹ sư có thể viết cô đọng `(_ items: some Collection<Int>)` hoặc `(_ items: any Collection<Int>)`. Nhờ cơ chế **implicit existential opening** (SE-0352), một giá trị `any P` có thể truyền thẳng vào hàm nhận `some P` hoặc `<T: P>` — trình biên dịch tự động "mở hộp" existential tại điểm gọi để khôi phục ngữ cảnh generic.

Một idiom độc bản khác làm nên sức mạnh DSL của SwiftUI và các thư viện cấu hình là **Result Builders (`@resultBuilder`)**. Trình biên dịch chuyển đổi một khối câu lệnh khai báo (chứa `if/else`, `for...in`, biểu thức nối tiếp) thành chuỗi lời gọi tĩnh `buildBlock`, `buildOptional`, `buildEither`, bảo toàn hoàn toàn kiểu tĩnh của cây kết quả thay vì tạo mảng `Any` động.

Cuối cùng, **Swift Macros** (SE-0382, SE-0389) — chia thành `@freestanding(expression/declaration)` (`#URL(...)`, `#Predicate`) và `@attached(member/peer/accessor/extension)` (`@Observable`, `@Codable`) — thay thế hoàn toàn nhu cầu dùng preprocessor text như C hay reflection runtime kiểu Objective-C/Java. Khác với macro C cắt dán chuỗi mù quáng, Swift Macro là một plugin biên dịch chạy trong sandbox tách biệt, nhận trực tiếp cây cú pháp có kiểu từ **`SwiftSyntax`**, sinh ra mã nguồn Swift hợp lệ, sau đó mã sinh ra vẫn phải trải qua toàn bộ quá trình kiểm tra kiểu (type-checking) và kiểm tra đồng thời của trình biên dịch Swift 6.

```swift
// Sử dụng Primary Associated Types + Implicit Existential Opening + Freestanding Macro
protocol Parser<Output> {
    associatedtype Output
    func parse(_ input: inout Substring) throws -> Output
}

func runAll(_ parsers: [any Parser<Int>], on raw: String) throws -> [Int] {
    try parsers.map { parser in
        var slice = raw[...]
        // Trình biên dịch tự mở hộp `any Parser<Int>` sang kiểu generic cụ thể
        return try execute(parser, input: &slice)
    }
}

func execute<P: Parser<Int>>(_ parser: P, input: inout Substring) throws -> Int {
    try parser.parse(&input)
}
```

Tổng thể các idioms của Swift 6 hướng về một triết lý xuyên suốt: kết hợp tính biểu cảm cao của lập trình khai báo và trừu tượng giao thức với chi phí tĩnh bằng không (zero-cost static abstraction) bất cứ khi nào hình thái kiểu cho phép, đồng thời đánh dấu rõ ràng bằng từ khóa (`any`, `~Copyable`, `consuming`) những nơi chi phí hoặc ràng buộc đặc biệt xuất hiện.
