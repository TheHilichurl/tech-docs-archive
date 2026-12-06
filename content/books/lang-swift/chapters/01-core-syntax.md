# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Swift 6 không còn là ngôn ngữ "Objective-C không có C" như ấn tượng năm 2014; nó là một ngôn ngữ biên dịch tĩnh (AOT) dựa trên LLVM với hệ thống kiểu biểu cảm cao, ngữ nghĩa giá trị (value semantics) làm mặc định, quản lý bộ nhớ tất định qua ARC và kiểm tra an toàn tranh chấp dữ liệu (data-race safety) ngay tại thời điểm biên dịch. Chương này hệ thống hóa cú pháp cốt lõi ở mật độ kỹ sư, tập trung vào ngữ nghĩa máy và ranh giới hệ kiểu thay vì ví dụ nhập môn.

## 1. Liên kết Bất biến, Khởi tạo Xác định & Hệ kiểu Nghiêm ngặt

Swift phân biệt triệt để giữa ràng buộc bất biến (`let`) và biến khả biến (`var`). Khác với `const` hay `final` trong các ngôn ngữ hướng đối tượng truyền thống, `let` áp dụng lên **giá trị của toàn bộ biểu thức**: đối với `struct` hoặc `enum`, `let` đóng băng đệ quy mọi trường bên trong; đối với `class`, `let` chỉ đóng băng con trỏ tham chiếu (reference), còn trạng thái heap của đối tượng vẫn khả biến.

Trình biên dịch thực thi phân tích **Definite Initialization (DI)** ở tầng SIL (Swift Intermediate Language). Một biến `let` hoặc `var` có thể khai báo chưa gán giá trị, miễn là mọi nhánh điều khiển đều gán đúng một lần trước điểm đọc đầu tiên. Nếu không, quá trình biên dịch dừng ngay lập tức thay vì sinh giá trị rác hay zero-initialization ngầm.

Swift cấm tuyệt đối ép kiểu số học ngầm định (implicit numeric widening/narrowing). Mọi chuyển đổi giữa `Int`, `Int64`, `UInt8`, `Double` đều phải gọi initializer tường minh (`Double(count)` hoặc `Int(exactly: raw)`). Các phép toán số học mặc định (`+`, `-`, `*`) kiểm tra tràn số (overflow trapping) ở cả chế độ debug lẫn release; lập trình viên cần toán tử bọc bit (`&+`, `&-`, `&*`) khi triển khai thuật toán băm hoặc mật mã.

```swift
// Definite Initialization & phép toán số học an toàn / bọc bit
func computeChecksum(bytes: [UInt8], salt: UInt32) -> UInt32 {
    let header: UInt32
    if bytes.isEmpty {
        header = 0x811C_9DC5
    } else {
        header = UInt32(bytes[0]) &+ salt
    }
    // header được đảm bảo đã khởi tạo trên mọi nhánh
    var hash = header
    for byte in bytes {
        hash = (hash ^ UInt32(byte)) &* 0x0100_0193 // FNV-1a, không trap khi overflow
    }
    return hash
}

// Optional<T> thực chất là generic enum với tối ưu niche/extra-inhabitant
enum LookupResult<Value> {
    case hit(Value, ttlSeconds: UInt32)
    case miss
}

let rawPort: String? = "8443"
// Optional chaining kết hợp flatMap và nil-coalescing
let port: UInt16 = rawPort.flatMap(UInt16.init) ?? 443
```

Trong Swift, `T?` chỉ là cú pháp đường hóa (syntactic sugar) của `Optional<T>`, một `enum` chuẩn có hai trường hợp `.none` và `.some(Wrapped)`. Nhờ tối ưu **extra inhabitants** của trình biên dịch Swift, `Optional<SomeClass>` hoặc `Optional<String>` không tốn thêm byte nào cho thẻ phân biệt (discriminator tag): giá trị con trỏ `0x0` hoặc bit mẫu bất hợp lệ của kiểu gốc được tái sử dụng để biểu diễn `nil`.

:::concept Optional là Algebraic Sum Type, không phải Null Pointer
Trong Java, C# hay Go, `null`/`nil` là một trạng thái đặc biệt tồn tại song song với mọi tham chiếu, buộc runtime phải kiểm tra con trỏ null hoặc chấp nhận ngoại lệ lúc chạy. Ngược lại, `Optional<T>` trong Swift là một **tagged union (sum type)** tường minh trong hệ thống kiểu: `String` và `String?` là hai kiểu hoàn toàn khác biệt, thậm chí có thể lồng nhau (`Int??`) để phân biệt "khóa không tồn tại" với "khóa tồn tại nhưng mang giá trị rỗng". Toàn bộ chi phí giải gói được xử lý tĩnh tại biên dịch hoặc tối ưu thành phép so sánh thanh ghi đơn lẻ qua extra inhabitants.
:::

## 2. Chuỗi UTF-8, Grapheme Cluster & Ngữ nghĩa Slice

`String` trong Swift lưu trữ nội bộ dưới dạng bộ đệm **UTF-8 liên tục** (từ Swift 5 trở đi) và áp dụng **Small String Optimization (SSO)**: chuỗi ngắn tối đa 15 byte UTF-8 trên kiến trúc 64-bit được nhồi trực tiếp vào 16 byte của cấu trúc `String` trên stack mà không cấp phát heap. Tuy nhiên, điểm khác biệt lớn nhất của Swift so với Rust hay Go nằm ở giao diện chỉ mục: `String` là `BidirectionalCollection` của `Character` — tức **Extended Grapheme Cluster** theo chuẩn Unicode, không phải byte hay mã điểm UTF-32.

Hệ quả trực tiếp là `String` **không hỗ trợ truy cập chỉ số nguyên $O(1)$** như `s[3]`. Mọi phép dịch chỉ số phải đi qua `String.Index` hoặc truy cập trực tiếp các góc nhìn cấp thấp (`s.utf8`, `s.unicodeScalars`) khi cần thông lượng phân tích giao thức ở tốc độ byte.

Các thao tác cắt lát trên chuỗi (`Substring`) hoặc mảng (`ArraySlice<Element>`) **không sao chép vùng nhớ gốc**; chúng chia sẻ cùng bộ đệm tham chiếu với chỉ số `startIndex` và `endIndex` mới. Điều này mang lại hiệu năng cắt $O(1)$ nhưng cũng tạo ra một bẫy bộ nhớ kinh điển: giữ một `Substring` dài 4 byte trong bộ nhớ đệm dài hạn sẽ giữ sống toàn bộ `String` gốc 10 MB cho đến khi lập trình viên chuyển đổi tường minh thành `String(slice)`. Đặc biệt, `ArraySlice` bảo toàn chỉ số gốc (ví dụ `slice.startIndex` có thể bằng `5`, không phải `0`), nên truy cập `slice[0]` sẽ gây crash runtime; mã chuẩn luôn phải dùng `slice.startIndex` hoặc `slice.indices`.

```swift
// Phân tích dòng HTTP hiệu năng cao bằng UTF-8 view và Substring zero-copy
func parseRequestLine(_ line: Substring) -> (method: Substring, path: Substring)? {
    let utf8 = line.utf8
    guard let firstSpace = utf8.firstIndex(of: UInt8(ascii: " ")) else {
        return nil
    }
    let afterMethod = utf8.index(after: firstSpace)
    guard let secondSpace = utf8[afterMethod...].firstIndex(of: UInt8(ascii: " ")) else {
        return nil
    }
    // Chuyển ngược index sang Substring mà không cấp phát bộ đệm mới
    return (line[..<firstSpace], line[afterMethod..<secondSpace])
}

// Raw string literal và multi-line string giữ thụt lề tương đối
let regexPattern = #"^(GET|POST)\s+(/[^\s]*)\s+HTTP/1\.[01]$"#
let payload = """
    {"service": "ingest", "pattern": #"\(regexPattern)"#}
    """
```

## 3. Collection, Copy-on-Write & Ràng buộc Quyền sở hữu

Ba cấu trúc dữ liệu chuẩn `Array<T>`, `Dictionary<K, V>` và `Set<T>` đều là `struct` (value types), nhưng lưu phần tử thực tế trên một bộ đệm heap nội bộ được bọc cơ chế **Copy-on-Write (CoW)**. Gán `var b = a` chỉ sao chép con trỏ bộ đệm (8 byte) và tăng bộ đếm tham chiếu nguyên tử lên 1 ($O(1)$). Chỉ khi thực hiện thao tác ghi (`b.append(x)`), runtime mới kiểm tra tính duy nhất của tham chiếu (`isKnownUniquelyReferenced`); nếu refcount lớn hơn 1, Swift mới cấp phát bộ đệm mới và sao chép dữ liệu.

Cơ chế này giúp truyền mảng cỡ lớn qua hàm theo ngữ nghĩa giá trị mà không tốn chi phí sao chép, đồng thời đảm bảo tính cô lập dữ liệu (data isolation) tự nhiên giữa các tác vụ đồng thời. Tuy nhiên, khi dùng trong vòng lặp sửa đổi phần tử lồng nhau (ví dụ `dict[key]?.append(item)`), Swift hỗ trợ **mutable accessor (`_modify` / yielding coroutines)** nội tại để tránh tạo bản sao trung gian không cần thiết khi lấy giá trị ra khỏi `Dictionary` rồi ghi đè lại.

Trong kỷ nguyên Swift 6, hệ thống kiểu bổ sung **Noncopyable Types (`~Copyable`)** (SE-0390, SE-0427) và các bộ điều chỉnh quyền sở hữu tham số `borrowing` và `consuming`. Mặc định mọi kiểu tuân thủ giao thức `Copyable`, nhưng khi khai báo `struct FileDescriptor: ~Copyable`, trình biên dịch buộc giá trị chỉ có duy nhất một chủ sở hữu (move-only semantics), cho phép gắn `deinit` trực tiếp lên `struct` mà không cần cấp phát heap như `class`.

## 4. Luồng Điều khiển, Pattern Matching & Biểu thức Điều kiện

Câu lệnh `switch` trong Swift bắt buộc **vét cạn (exhaustive)** trên mọi trường hợp khả dĩ, không rơi xuyên (no implicit fallthrough), và hỗ trợ đối khớp mẫu mạnh mẽ: khoảng giá trị (`0..<100`), tuple kết hợp điều kiện phụ (`where`), giải nén `enum` có dữ liệu đính kèm (associated values), kiểm tra kiểu (`is`, `as`), và nạp chồng toán tử đối khớp `~=`.

Từ Swift 5.9/6, cả `if` và `switch` đều hoạt động như **biểu thức (expressions)** trả về giá trị trực tiếp mà không cần biến tạm hay closure gọi tức thì. Kết hợp với `guard let` để thoát sớm (early exit), luồng điều khiển của Swift giảm tối đa độ sâu lồng ngoặc (pyramid of doom) và giữ biến giải gói sống trong toàn bộ scope hiện hành.

```swift
enum Frame {
    case data(streamID: UInt32, payload: [UInt8], endStream: Bool)
    case ping(UInt64)
    case goAway(lastStreamID: UInt32, errorCode: UInt32)
}

func classify(_ frame: Frame) -> String {
    // switch hoạt động như một biểu thức trả về giá trị (SE-0380)
    switch frame {
    case let .data(id, bytes, true) where bytes.isEmpty:
        "FIN-only on stream \(id)"
    case let .data(id, bytes, _) where bytes.count > 16_384:
        "Oversized frame (\(bytes.count)B) on stream \(id)"
    case let .data(id, bytes, _):
        "Data (\(bytes.count)B) on stream \(id)"
    case .ping(let nonce):
        "Ping \(nonce)"
    case .goAway(_, let code) where code == 0:
        "Graceful shutdown"
    case .goAway(let last, let code):
        "Error \(code) after stream \(last)"
    }
}
```

## 5. Hàm, Closure, Generics & Parameter Packs

Hàm trong Swift là kiểu công dân hạng nhất (first-class value) với nhãn tham số bên ngoài (argument label) tách biệt tên biến nội bộ — một di sản thiết kế từ Objective-C giúp điểm gọi đọc như mệnh đề rõ ràng. Tham số mặc định là hằng `borrowing` (hoặc truyền giá trị bất biến); để sửa trực tiếp biến của bên gọi, cần từ khóa `inout` đi kèm tiền tố `&` tại điểm gọi (tuân thủ quy tắc Law of Exclusivity — cấm hai quyền truy cập chồng lấn lên cùng vùng nhớ tại cùng thời điểm).

Closure trong Swift phân tách rõ **non-escaping** (mặc định — sống gọn trong lời gọi hàm, không cần cấp phát context trên heap, không bắt buộc ghi `self.`) và **`@escaping`** (có thể thoát ra khỏi hàm để lưu trữ hoặc chạy bất đồng bộ). Khi closure bắt biến tham chiếu, danh sách bắt `[weak self, unowned coordinator]` kiểm soát rõ ràng vòng đời ARC để triệt tiêu vòng tham chiếu (retain cycles).

Ở tầng lập trình tổng quát (Generics), Swift phân biệt rạch ròi giữa **Opaque Types (`some Protocol`)** — kiểu cụ thể bị ẩn với người gọi nhưng biết tĩnh tại biên dịch, cho phép trình biên dịch chuyên biệt hóa (monomorphization/specialization) hoàn toàn — và **Existential Types (`any Protocol`)** — hộp trừu tượng động cho phép chứa nhiều kiểu cụ thể khác nhau trong cùng một tập hợp với chi phí boxing. Bên cạnh đó, **Value & Type Parameter Packs** (`repeat each T`, SE-0393) giải quyết triệt để vấn đề variadic generics: cho phép viết hàm, tuple hoặc `zip` nhận số lượng kiểu bất kỳ mà không phải lặp lại 10 overload thủ công như các phiên bản Swift trước đây.

```swift
// Variadic Generics bằng Parameter Packs (SE-0393) + Opaque Return Type
func makeTuple<each T: Equatable>(_ values: repeat each T) -> (repeat each T) {
    return (repeat each values)
}

func allEqual<each T: Equatable>(
    lhs: (repeat each T),
    rhs: (repeat each T)
) -> Bool {
    for (left, right) in repeat (each lhs, each rhs) {
        if left != right { return false }
    }
    return true
}

// Non-escaping closure kết hợp inout và borrowing
func transformInPlace<T>(
    _ buffer: inout [T],
    using body: (borrowing T) -> T
) {
    for index in buffer.indices {
        buffer[index] = body(buffer[index])
    }
}
```

Tóm lại, cú pháp cốt lõi của Swift 6 xoay quanh một trục nhất quán: đẩy tối đa các bất biến về khởi tạo, nullability, tràn số, vét cạn nhánh, quyền sở hữu và đa hình tĩnh lên hệ thống kiểu để trình biên dịch LLVM có thể vừa đảm bảo an toàn bộ nhớ vừa tối ưu hóa sát phần cứng.
