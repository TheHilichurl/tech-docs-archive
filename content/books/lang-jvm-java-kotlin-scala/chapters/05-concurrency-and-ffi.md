# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Hai ranh giới khó nhất của mọi nền tảng runtime hiện đại là: (1) mở rộng quy mô đồng thời lên hàng trăm nghìn tác vụ I/O mà không làm sập bộ nhớ hay mất khả năng gỡ lỗi stack trace; và (2) gọi sang thư viện mã máy C/C++/Rust (`.so`, `.dll`, `.dylib`) với chi phí gần bằng 0 mà không phá vỡ an toàn bộ nhớ hay làm tê liệt bộ thu gom rác. Trong giai đoạn Java 21–25, JVM đã giải quyết cả hai mặt trận này bằng hai dự án nền tảng mang tính cách mạng: **Project Loom (Virtual Threads & Structured Concurrency)** và **Project Panama (Foreign Function & Memory API)**, song hành cùng mô hình **Kotlin Coroutines**.

## 1. Project Loom: Virtual Threads, Mounting/Unmounting & Bài toán Carrier Pinning

Trước Java 21, mỗi `java.lang.Thread` ánh xạ 1:1 với một luồng nhân hệ điều hành (OS platform thread), tiêu tốn khoảng 1–2 MB bộ nhớ ngăn xếp dự phòng và chi phí chuyển ngữ cảnh nhân hệ điều hành đắt đỏ. Điều đó buộc hệ sinh thái JVM phải xây dựng các framework phản ứng (Reactive như WebFlux/Reactor, Vert.x) với chuỗi callback bất đồng bộ làm đứt gãy hoàn toàn stack trace, không dùng được `try/catch` thông thường và cực kỳ khó bảo trì.

**Virtual Threads** (chính thức từ Java 21, JEP 444) đảo ngược hoàn toàn mô hình đó theo kiến trúc đồng thời **M:N** ngay bên trong HotSpot JVM:
- Hàng triệu Virtual Thread nhẹ (chỉ tốn vài trăm byte ban đầu) được lập lịch bởi một `ForkJoinPool` ở chế độ FIFO gồm số lượng nhỏ **Carrier Threads** (mặc định bằng số lõi CPU `Runtime.getRuntime().availableProcessors()`).
- Mỗi Virtual Thread bọc bên trong một đối tượng **`Continuation`** (stackful continuation). Khi Virtual Thread thực thi, JVM gắn (mount) nó lên một Carrier Thread. Ngay khi nó gặp một tác vụ chặn I/O được JDK nhận biết (socket `read()`, `LockSupport.park()`, `ReentrantLock.lock()`, JDBC driver hiện đại), JVM tự động **tháo (unmount)** Virtual Thread: sao chép phần stack frame đang dùng thành đối tượng **`StackChunk`** lưu trên Heap (được ZGC/G1 quản lý bình thường), giải phóng ngay Carrier Thread cho Virtual Thread khác chạy. Khi kernel báo dữ liệu socket sẵn sàng qua `epoll`/`kqueue`/`IOCP`, JVM gắn lại `StackChunk` lên một Carrier Thread rảnh và chạy tiếp y hệt mã đồng bộ tuyến tính!

Tuy nhiên, trong thực chiến Java 21–23, kỹ sư phải đối mặt với cái bẫy lớn nhất của Loom: **Carrier Thread Pinning (Ghim luồng mang)**. Khi một Virtual Thread gọi tác vụ chặn (blocking I/O) **bên trong một khối `synchronized`** hoặc bên trong khung gọi native (JNI/FFI), JVM bản 21–23 không thể di chuyển màn hình khóa monitor gắn liền với OS thread sang Heap, khiến Virtual Thread **ghim chặt Carrier Thread** cho đến khi I/O kết thúc — nếu đủ số Virtual Thread bị ghim bằng số lõi CPU, toàn bộ dịch vụ rơi vào trạng thái nghẽn (thread starvation). Bước ngoặt lớn đến ở **Java 24 (JEP 491: Synchronize Virtual Threads without Pinning)**: HotSpot đã viết lại cơ chế object monitor để tách quyền sở hữu khóa `synchronized` ra khỏi OS platform thread, cho phép Virtual Thread unmount sạch sẽ ngay cả khi đang giữ khóa `synchronized`! Từ Java 24 trở đi, pinning chỉ còn xảy ra khi thực thi **native method / FFI upcall** đang nắm khung C stack.

```java
// Java 21–25: Virtual Threads + Structured Concurrency + ScopedValue (thay ThreadLocal)
import java.time.Duration;
import java.util.concurrent.*;

public final class LoomOrderAggregator {
    // ScopedValue (Preview 21-24, chính thức Java 25 - JEP 506): bất biến, kế thừa 0 chi phí
    private static final ScopedValue<String> TRACE_ID = ScopedValue.newInstance();

    public record OrderSnapshot(String user, String inventory) {}

    public static OrderSnapshot fetchOrder(String traceId, String orderId) throws Exception {
        // Gắn ngữ cảnh TRACE_ID chỉ trong phạm vi động (bounded lifetime), không rò rỉ như ThreadLocal
        return ScopedValue.where(TRACE_ID, traceId).call(() -> {
            // StructuredTaskScope: luồng con không bao giờ sống sót quá phạm vi try-with-resources
            try (var scope = new StructuredTaskScope.ShutdownOnFailure()) {
                StructuredTaskScope.Subtask<String> userTask =
                        scope.fork(() -> callRemoteService("user-svc", orderId));
                StructuredTaskScope.Subtask<String> invTask =
                        scope.fork(() -> callRemoteService("inv-svc", orderId));

                scope.joinUntil(java.time.Instant.now().plus(Duration.ofSeconds(2)));
                scope.throwIfFailed(); // Hủy ngay nhánh còn lại nếu một nhánh lỗi

                return new OrderSnapshot(userTask.get(), invTask.get());
            }
        });
    }

    private static String callRemoteService(String svc, String id) throws InterruptedException {
        Thread.sleep(Duration.ofMillis(40)); // Tự động unmount khỏi carrier thread, 0 chặn OS thread
        return svc + ":" + id + "@trace=" + TRACE_ID.get();
    }
}
```

## 2. Kotlin Coroutines & Giao thoa với Virtual Threads

Nếu Loom dùng **stackful continuation** ở tầng JVM runtime để giữ nguyên cú pháp đồng bộ, thì **Kotlin Coroutines** dùng **stackless CPS** ở tầng trình biên dịch K2 kết hợp nguyên lý **Structured Concurrency** qua `CoroutineScope` và `Job` hierarchy. Điểm mạnh đặc thù của Kotlin Coroutines mà Virtual Threads không trực tiếp thay thế gồm:
1. **Hủy bỏ hợp tác (Cooperative Cancellation) ở độ mịn cực cao** tích hợp sẵn trong mọi hàm `suspend` và kênh luồng dữ liệu phản áp (**`Flow<T>`** với backpressure, `buffer`, `conflate`, `flatMapLatest`).
2. **Chạy đa nền tảng (Kotlin Multiplatform)** trên JVM, Android, iOS (Kotlin/Native) và JS/Wasm bằng cùng một mã nguồn bất đồng bộ.
3. **Kết hợp trực tiếp với Loom trên JVM 21+**: Bạn hoàn toàn có thể bọc `Executors.newVirtualThreadPerTaskExecutor().asCoroutineDispatcher()` làm dispatcher cho các tác vụ blocking JDBC/File I/O cũ mà không làm tắc `Dispatchers.IO`.

```kotlin
// Kotlin 2.x: Structured Concurrency với CoroutineScope, async/await & Dispatchers trên Virtual Threads
import kotlinx.coroutines.*
import java.util.concurrent.Executors

val VirtualDispatcher = Executors.newVirtualThreadPerTaskExecutor().asCoroutineDispatcher()

suspend fun syncAccountState(accountId: String): Pair<Long, List<String>> = coroutineScope {
    // Hai tác vụ chạy song song; nếu một tác vụ ném lỗi, coroutineScope tự động hủy tác vụ kia
    val balanceDeferred = async(VirtualDispatcher) {
        // An toàn khi gọi API blocking đồng bộ (VD: JDBC cổ điển) trên Virtual Thread
        Thread.sleep(25)
        420_000L
    }
    val alertsDeferred = async(Dispatchers.Default) {
        // Tác vụ CPU-bound nên giữ trên Dispatchers.Default (giới hạn đúng theo số lõi CPU)
        (1..3).map { "ALERT-$accountId-$it" }
    }
    balanceDeferred.await() to alertsDeferred.await()
}
```

:::concept Tại sao KHÔNG nên dùng Virtual Threads hoặc `ThreadLocal` như trước?
Có hai quy tắc sống còn khi chuyển sang Virtual Threads: (1) **Tuyệt đối không pool Virtual Threads** — chúng không phải tài nguyên khan hiếm; hãy tạo mới một Virtual Thread cho mỗi tác vụ (và dùng `Semaphore` nếu cần giới hạn số kết nối đồng thời tới cơ sở dữ liệu). (2) **Hạn chế tối đa `ThreadLocal` cho đối tượng nặng** (như `ByteBuffer` hay bộ đệm mã hóa): trước đây một pool 200 platform thread chỉ giữ 200 bản sao `ThreadLocal`, nhưng với 200.000 Virtual Threads, `ThreadLocal` sẽ nhân bản 200.000 đối tượng làm nổ Heap. Hãy thay bằng **`ScopedValue`** (chính thức ở Java 25) để truyền ngữ cảnh bất biến chia sẻ giữa luồng cha và toàn bộ cây luồng con với chi phí bộ nhớ O(1).
:::

## 3. Giao tiếp Native (FFI): Project Panama — Foreign Function & Memory API (JEP 454)

Trong gần 30 năm, **JNI (Java Native Interface)** là cầu nối duy nhất giữa JVM và thư viện C/C++, nhưng nó nổi tiếng là cơn ác mộng bảo trì: lập trình viên phải sinh tệp header C (`javac -h`), viết mã keo C thủ công biên dịch thành thư viện `.so`/`.dll` riêng cho từng hệ điều hành/kiến trúc CPU, chịu chi phí chuyển đổi trạng thái luồng nặng nề giữa Java và C, và rất dễ gây lỗi `SIGSEGV` đánh sập cả JVM nếu sai lệch kiểu con trỏ. Trong khi đó, `sun.misc.Unsafe` nhanh nhưng không có kiểm tra biên bộ nhớ và đang dần bị loại bỏ hoàn toàn trong giai đoạn Java 23–26 (JEP 471/498).

**Foreign Function & Memory (FFM) API** (chính thức hóa toàn diện từ Java 22, **JEP 454**) thay thế cả JNI lẫn `Unsafe` bằng một giao diện thuần Java an toàn bộ nhớ, không cần viết một dòng mã keo C nào:
- **`MemorySegment`**: Đại diện vùng bộ nhớ liên tục (có thể là off-heap native memory, file memory-mapped `mmap`, hoặc mảng trên heap) với kiểm tra biên không gian (**spatial bounds check**) và kiểm tra vòng đời (**temporal liveness check**).
- **`Arena`**: Quản lý vòng đời bộ nhớ off-heap theo cách tất định (deterministic deallocation — không phụ thuộc GC!): `Arena.ofConfined()` gắn với 1 luồng (cực nhanh, gần bằng con trỏ C trần), `Arena.ofShared()` an toàn đa luồng đóng bằng cơ chế handshake toàn cục, và `Arena.ofAuto()` giao cho GC.
- **`Linker` & `SymbolLookup`**: Tải trực tiếp hàm C ABI từ thư viện hệ thống (`libc.so.6`, `ucrtbase.dll`, `libzstd.so`, `libcuda.so`) và tạo ra một `MethodHandle` được C2 JIT inline thành lệnh gọi native trực tiếp (`call`), nhanh hơn JNI từ 2 đến 5 lần.

```java
// Java 22–25 (Project Panama FFM API — JEP 454): Gọi trực tiếp hàm C chuẩn strlen() trong libc / ucrtbase
import java.lang.foreign.*;
import java.lang.invoke.MethodHandle;

public final class PanamaNativeBridge {
    public static long callNativeStrlen(String text) throws Throwable {
        // 1. Lấy Native Linker tuân thủ C ABI của nền tảng hiện tại (SysV AMD64 / Win64 / AAPCS64)
        Linker linker = Linker.nativeLinker();
        SymbolLookup stdlib = linker.defaultLookup();

        // 2. Tra cứu địa chỉ symbol 'strlen' trong thư viện C mặc định (không cần mã keo JNI)
        MemorySegment strlenAddr = stdlib.find("strlen")
                .orElseThrow(() -> new UnsatisfiedLinkError("Symbol strlen not found"));

        // 3. Mô tả chữ ký C ABI: size_t strlen(const char *s)
        FunctionDescriptor descriptor = FunctionDescriptor.of(
                ValueLayout.JAVA_LONG, // Kiểu trả về: size_t (64-bit)
                ValueLayout.ADDRESS    // Tham số 0: const char* (con trỏ native)
        );

        // 4. Tạo downcall MethodHandle; C2 JIT biên dịch thành lời gọi mã máy sát trần
        //    Có thể thêm Linker.Option.critical(false) cho hàm C siêu ngắn không callback về Java
        MethodHandle strlen = linker.downcallHandle(strlenAddr, descriptor);

        // 5. Arena.ofConfined(): cấp phát off-heap và giải phóng tất định ngay khi rời khối try!
        try (Arena arena = Arena.ofConfined()) {
            MemorySegment cString = arena.allocateFrom(text); // Cấp phát chuỗi kết thúc bằng '\0'
            return (long) strlen.invokeExact(cString);
        }
    }
}
```

Với những hàm C cực ngắn, không chặn I/O và không gọi ngược vào JVM (như tính hàm băm SIMD, nén dữ liệu LZ4/Zstd trên mảng byte), tùy chọn **`Linker.Option.critical(true)`** còn cho phép truyền thẳng con trỏ trực tiếp tới mảng `byte[]` trên Heap mà không cần sao chép sang off-heap (zero-copy heap pinning ngắn hạn) và bỏ qua thủ tục chuyển trạng thái luồng Java→Native, đưa hiệu năng FFI của Java tiến sát ngang ngửa C/Rust. Kết hợp công cụ **`jextract`** tự động sinh lớp binding Java từ tệp `.h` C, ranh giới native từng là gót chân Achilles của JVM nay đã trở thành một giao diện hạng nhất sạch sẽ, an toàn và cực nhanh.
