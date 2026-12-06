# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Hai năng lực định hình vị thế hệ thống của Swift 6 là: (1) mô hình **Structured Concurrency kết hợp kiểm tra an toàn data-race tĩnh tại thời điểm biên dịch**, thay thế hoàn toàn mô hình hàng đợi callback dễ gây bùng nổ luồng của Grand Central Dispatch (GCD); và (2) năng lực **giao tiếp trực tiếp không cần lớp keo trung gian (zero-boilerplate FFI)** với C ABI, Objective-C và đặc biệt là C++ hai chiều.

## 1. Cooperative Thread Pool, Coroutines & Structured Concurrency

Ở tầng runtime, `async`/`await` trong Swift được hiện thực hóa dưới dạng **stackless coroutines** (tương tự Rust async hoặc C++20 coroutines nhưng được cấp phát khung trạng thái qua bộ cấp phát slab chuyên dụng theo từng `Task` — **Task Allocator**). Khi một hàm `async` chạm tới điểm tạm dừng `await`, trình biên dịch đã chia tách hàm đó tại tầng SIL/LLVM thành nhiều hàm tiếp nối (continuation split functions). Toàn bộ trạng thái sống qua điểm `await` được lưu vào khung `AsyncContext` cấp phát cực nhanh kiểu LIFO trên slab của task (O(1) gần như không khóa), sau đó luồng hệ điều hành được giải phóng tức thì để phục vụ task khác.

Trái tim điều phối là **Cooperative Thread Pool**: số lượng luồng hệ điều hành trong pool được giới hạn chặt chẽ đúng bằng **số lõi vật lý của CPU**. Không còn hiện tượng *thread explosion* (tạo hàng trăm luồng OS khiến bộ nhớ stack phình to và bộ lập lịch nhân hệ điều hành đảo ngữ cảnh liên tục như khi dùng `DispatchQueue.global()`). Đổi lại, runtime đặt ra **hợp đồng tiến trình về phía trước (Forward-Progress Contract)**: mã chạy trong Swift Concurrency **tuyệt đối không được block luồng OS** bằng `pthread_mutex_lock`, `DispatchSemaphore.wait()`, I/O đồng bộ hay `sleep()`. Nếu toàn bộ N lõi đều bị chặn chờ một khóa đang bị giữ bởi một task khác đang đợi vào pool, hệ thống sẽ rơi vào deadlock toàn cục.

Trên nền thực thi đó, **Structured Concurrency** gắn chặt vòng đời tác vụ con vào phạm vi từ vựng (lexical scope) của tác vụ cha thông qua `async let` và `withThrowingTaskGroup`: tác vụ cha không bao giờ thoát khỏi scope trước khi mọi tác vụ con hoàn tất, đồng thời tín hiệu hủy (`CancellationError`) và mức độ ưu tiên (priority escalation) tự động lan truyền từ trên xuống dưới.

```swift
struct ShardStats: Sendable {
    let shardID: Int
    let latencyMs: Double
}

// Structured Concurrency với giới hạn đồng thời (bounded fan-out)
func collectClusterStats(shards: [Int], maxInFlight: Int) async throws -> [ShardStats] {
    try await withThrowingTaskGroup(of: ShardStats.self) { group in
        var iterator = shards.makeIterator()
        var results: [ShardStats] = []
        results.reserveCapacity(shards.count)

        // Khởi tạo trước đúng `maxInFlight` tác vụ để tạo backpressure
        for _ in 0..<maxInFlight {
            guard let id = iterator.next() else { break }
            group.addTask { try await fetchShard(id) }
        }

        // Mỗi khi 1 tác vụ hoàn tất (hoặc bị hủy), mới đẩy tiếp tác vụ kế tiếp
        for try await stat in group {
            results.append(stat)
            if let nextID = iterator.next() {
                group.addTask { try await fetchShard(nextID) }
            }
        }
        return results
    }
}

func fetchShard(_ id: Int) async throws -> ShardStats {
    try Task.checkCancellation()
    try await Task.sleep(for: .milliseconds(15))
    return ShardStats(shardID: id, latencyMs: 15.0)
}
```

## 2. Swift 6 Data-Race Safety: `Actor`, `Sendable`, Region Isolation & `sending`

Bước nhảy lớn nhất của Swift 6 là nâng toàn bộ kiểm tra đồng thời lên thành **lỗi biên dịch bắt buộc** (Complete Concurrency Checking). Hệ thống dựa trên ba trụ cột bổ trợ lẫn nhau:

1. **`Actor` (Miền cô lập trạng thái)**: Một `actor` là kiểu tham chiếu bảo vệ trạng thái khả biến bên trong bằng một `SerialExecutor` nội bộ. Mọi truy cập từ bên ngoài vào trạng thái của `actor` đều phải đi qua `await` (chuyển sang miền cô lập của actor). Tuy nhiên, **`actor` trong Swift có tính tái nhập (reentrant)**: ngay khi một phương thức của actor gặp từ khóa `await`, actor nhả quyền khóa logic để xử lý thông điệp khác trong hàng đợi trong lúc chờ I/O hoàn thành. Khi phương thức tiếp tục chạy sau `await`, trạng thái nội bộ của actor có thể đã bị thay đổi bởi lời gọi chen ngang! Vì thế, kỹ sư phải luôn kiểm tra lại bất biến sau `await` hoặc lưu đối tượng `Task` đang chạy để chống chạy trùng (in-flight coalescing).
2. **`Sendable` & `Synchronization.Mutex`**: Giao thức đánh dấu `Sendable` xác nhận một kiểu an toàn khi truyền qua biên giới miền đồng thời (mọi `struct`/`enum` chỉ chứa trường `Sendable` được tự động suy luận trong cùng module; `actor` luôn là `Sendable`). Khi cần trạng thái chia sẻ đồng bộ cực nhanh mà không muốn chịu độ trễ bất đồng bộ hay tính tái nhập của `actor`, Swift 6 cung cấp `Mutex<Value>` trong module chuẩn `Synchronization` — một kiểu `~Copyable` không khóa luồng dài hạn và có thể bọc dữ liệu trong lớp `final class: Sendable`.
3. **Region-Based Isolation (SE-0414) & từ khóa `sending` (SE-0430)**: Trong Swift 5.10, bất kỳ kiểu nào không tuân thủ `Sendable` đều bị cấm truyền sang `Task` hoặc `actor` khác, buộc lập trình viên phải biến mọi đối tượng thành `Sendable` một cách khiên cưỡng. Swift 6 triển khai phân tích luồng điều khiển theo vùng (Region-Based Isolation): nếu trình biên dịch chứng minh được một biến non-`Sendable` không còn được tham chiếu ở miền nguồn sau điểm truyền, nó được phép **chuyển giao quyền sở hữu độc quyền (transfer)** sang miền đích mà không cần `Sendable` hay sao chép. Từ khóa `sending` ghi rõ cam kết chuyển giao vùng này ngay trên chữ ký hàm.

```swift
import Synchronization

// Lớp khả biến KHÔNG phải Sendable
final class MutablePacket {
    var payload: [UInt8]
    init(_ payload: [UInt8]) { self.payload = payload }
}

actor PacketProcessor {
    private var processedCount = 0
    private var inFlightTasks: [String: Task<Int, Error>] = [:]

    // `sending` cho phép nhận đối tượng non-Sendable một cách an toàn tuyệt đối tại biên dịch
    func ingest(_ packet: sending MutablePacket) -> Int {
        packet.payload.append(0xFF) // Độc quyền sở hữu bên trong actor
        processedCount += 1
        return packet.payload.count
    }

    // Mẫu chống lỗi Reentrancy: lưu Task đang chạy trước điểm `await`
    func fetchDeduped(key: String) async throws -> Int {
        if let existing = inFlightTasks[key] {
            return try await existing.value
        }
        let task = Task {
            try await Task.sleep(for: .milliseconds(20))
            return key.utf8.count
        }
        inFlightTasks[key] = task
        defer { inFlightTasks[key] = nil } // dọn dẹp sau khi hoàn tất
        return try await task.value
    }
}

// Dùng Mutex (~Copyable) cho đường nóng đồng bộ tốc độ nanosecond
final class AtomicCounter: Sendable {
    private let state = Mutex<Int>(0)
    func increment() -> Int {
        state.withLock { count in
            count += 1
            return count
        }
    }
}
```

:::concept Tại sao Region-Based Isolation + `sending` là chìa khóa giúp Swift 6 khả thi thực tế?
Nếu chỉ dựa vào giao thức `Sendable` thuần túy, mã nguồn thực tế sẽ vấp phải nghịch lý: một đối tượng tạm thời được tạo ra trên luồng A (như builder hoặc AST node chưa đóng băng) chỉ cần được gửi một lần duy nhất sang `actor` B để xử lý, nhưng lại không nên biến thành `Sendable` (vì bản thân nó có trạng thái khả biến không khóa). Phân tích Region-Based Isolation (SE-0414) tách rời hai khái niệm: **chia sẻ đồng thời** (`Sendable`) và **chuyển giao độc quyền không còn alias** (`sending`). Nếu luồng A cố tình truy cập biến `packet` sau dòng `await processor.ingest(packet)`, trình biên dịch Swift 6 sẽ báo lỗi ngay lập tức — đạt độ an toàn gần tương đương phép chuyển quyền (move) của Rust nhưng vẫn tương thích với mô hình ARC.
:::

## 3. Giao tiếp C ABI, Thư viện Động (`.so`/`.dylib`) & Objective-C

Nhờ tích hợp sẵn **Clang Importer** trực tiếp bên trong `swiftc`, Swift không cần công cụ sinh binding ngoài (như `bindgen` hay `cgo`) để gọi thư viện C. Chỉ cần cung cấp tệp header `.h` và `module.modulemap` trong một `systemLibrary` target của SwiftPM, trình biên dịch sẽ tự động ánh xạ các kiểu C (`int32_t` → `Int32`, `const char *` → `UnsafePointer<CChar>?`, `struct` C → `struct` Swift giữ nguyên bố cục ABI).

Để gọi hàm từ thư viện động lúc chạy (`.so` trên Linux, `.dylib` trên macOS) hoặc xuất hàm Swift cho C/Python/Rust gọi ngược lại, kỹ sư dùng bộ kiểu `Unsafe*Pointer`, `unsafeBitCast` và thuộc tính xuất ký hiệu C ABI (`@_cdecl` — đang được chuẩn hóa thành `@c` trong hệ sinh thái Swift 6.x):

```swift
#if canImport(Darwin)
import Darwin
#elseif canImport(Glibc)
import Glibc
#endif

// 1. Nạp động thư viện chia sẻ (.so / .dylib) bằng C ABI dlopen/dlsym
typealias Crc32Fn = @convention(c) (UInt32, UnsafePointer<UInt8>?, UInt32) -> UInt32

func computeZlibCRC32(data: [UInt8]) -> UInt32? {
    #if os(macOS)
    let libName = "libz.dylib"
    #else
    let libName = "libz.so.1"
    #endif
    guard let handle = dlopen(libName, RTLD_NOW) else { return nil }
    defer { dlclose(handle) }

    guard let sym = dlsym(handle, "crc32") else { return nil }
    let crc32 = unsafeBitCast(sym, to: Crc32Fn.self)

    return data.withUnsafeBufferPointer { buf in
        crc32(0, buf.baseAddress, UInt32(buf.count))
    }
}

// 2. Xuất hàm Swift chuẩn C ABI để gọi từ C / Rust / Python ctypes
@_cdecl("swift_fast_hash")
public func swiftFastHash(
    _ ptr: UnsafePointer<UInt8>?,
    _ length: Int
) -> UInt64 {
    guard let ptr, length > 0 else { return 0 }
    let buffer = UnsafeBufferPointer(start: ptr, count: length)
    var hash: UInt64 = 14695981039346656037
    for byte in buffer {
        hash = (hash ^ UInt64(byte)) &* 1099511628211
    }
    return hash
}
```

Đối với **Objective-C** trên nền tảng Apple, tương tác hoạt động sâu ở mức runtime: lớp Swift kế thừa `NSObject` hoặc hàm gắn `@objc dynamic` sử dụng cơ chế gửi thông điệp động `objc_msgSend` và hỗ trợ Key-Value Observing (KVO) / method swizzling. Tuy nhiên, cần cảnh giác **chi phí bridging ẩn**: chuyển đổi `NSString` ↔ `String` có thể tốn $O(N)$ chuyển mã nếu chuỗi gốc là UTF-16 không phải ASCII; tương tự, chuyển đổi `[MyStruct]` sang `NSArray` phải lặp toàn bộ mảng để bọc từng phần tử vào hộp Objective-C.

## 4. Giao tiếp C++ Hai chiều Trực tiếp (Bidirectional C++ Interop)

Từ Swift 5.9 và hoàn thiện sâu trong Swift 6 (bật qua `.interoperabilityMode(.Cxx)` trong `Package.swift`), Swift hỗ trợ **gọi trực tiếp C++ mà không cần viết lớp vỏ bọc `extern "C"`**. Đây là lợi thế cực hiếm trong nhóm ngôn ngữ hệ thống hiện đại:
- **Gọi C++ từ Swift**: Trình biên dịch nhập trực tiếp `struct`/`class` C++ thành kiểu giá trị Swift, gọi được phương thức thành viên, hàm nạp chồng, `std::string`, `std::vector<T>`, và thậm chí ánh xạ trực tiếp **C++ move-only types** (như `std::unique_ptr<T>`) sang kiểu **`~Copyable`** của Swift 6! Các kiểu tham chiếu C++ có bộ đếm tham chiếu nội bộ (như `intrusive_ptr`) có thể gắn chú thích `SWIFT_SHARED_REFERENCE(retainFn, releaseFn)` để Swift quản lý tự động bằng ARC mà không cần bọc thêm lớp trung gian.
- **Gọi Swift từ C++**: Trình biên dịch tự sinh header `ModuleName-Swift.h` chứa các lớp C++ đại diện (inline wrapper), cho phép mã nguồn C++ khởi tạo `struct`/`class` Swift, gọi phương thức Swift (kể cả `throws` ánh xạ sang `swift::Expected<T>`) với độ trễ lời gọi hàm trực tiếp ngang C++.

```swift
// Ví dụ tiêu thụ trực tiếp C++ STL và kiểu C++ nội bộ trong Swift 6
// Yêu cầu swiftSettings: [.interoperabilityMode(.Cxx)]
import CxxStdlib
import NativeEngineCxx // Chứa C++ struct AudioDSP và class BufferPool

func runNativeDSP(samples: [Float]) -> Float {
    // Khởi tạo trực tiếp std::vector<float> của C++
    var vec = std.vector<Float>()
    vec.reserve(samples.count)
    for s in samples {
        vec.push_back(s)
    }
    // Gọi phương thức C++ trực tiếp không qua cầu nối C thủ công
    var dsp = AudioDSP(sampleRate: 48_000)
    return dsp.computeRMS(vec)
}
```

Năng lực đồng thời kiểm tra tĩnh bằng Region Isolation kết hợp với cầu nối C/Objective-C/C++ trực tiếp giúp Swift 6 đứng vào vị trí đặc thù: vừa có thể thay thế dần các phân hệ C++ lõi bằng mã an toàn bộ nhớ mà không cần viết lại toàn bộ hệ thống một lần, vừa duy trì chi phí biên giới FFI ở mức tối thiểu. Tuy nhiên, kiến trúc đầy tham vọng này cũng đi kèm những cái giá thực tế rất rõ ràng ở trình biên dịch, runtime và hệ sinh thái — sẽ được mổ xẻ thẳng thắn trong Chương 6.
