# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Khác với Java, C++ hay C# cho phép nhiều luồng hệ điều hành tự do đọc ghi lên cùng một vùng bộ nhớ Heap rồi buộc lập trình viên tự bảo vệ bằng khóa `mutex`/`atomic`, Dart áp dụng triết lý **Share-Nothing Concurrency** lấy cảm hứng từ mô hình Actor (tương tự Erlang): mọi mã Dart đều thực thi bên trong một **Isolate** đơn luồng có vòng lặp sự kiện riêng biệt, không bao giờ chia sẻ trực tiếp trạng thái khả biến với Isolate khác. Đồng thời, để phá vỡ giới hạn của VM khi cần tận dụng thư viện hệ thống hay tăng tốc tính toán bản địa, Dart cung cấp hệ thống giao tiếp **`dart:ffi`** gọi thẳng xuống chuẩn C ABI mà không phải trả chi phí tuần tự hóa (*serialization*) như Platform Channels truyền thống.

## 1. Vòng lặp Sự kiện Đơn luồng: Microtask Queue, Event Queue & `async`/`await`

Bên trong mỗi Isolate tồn tại đúng một luồng thực thi Dart điều phối hai hàng đợi FIFO:
1. **Microtask Queue (ưu tiên cao hơn)**: Chứa các tác vụ nội bộ cực ngắn đăng ký qua `scheduleMicrotask()` hoặc các continuation hoàn tất tức thời của `Future`. Vòng lặp sự kiện **phải xả cạn hoàn toàn Microtask Queue** trước khi lấy tiếp một sự kiện mới từ Event Queue.
2. **Event Queue (ưu tiên thường)**: Chứa các sự kiện I/O bất đồng bộ (socket, file), bộ đếm thời gian (`Timer`), thông điệp từ `ReceivePort` của Isolate khác, và sự kiện cảm ứng/vẽ khung hình từ hệ điều hành.

Từ khóa `async`/`await` không tạo ra luồng mới; trình biên dịch CFE biến thân hàm `async` thành một **máy trạng thái (*state machine*)** chia cắt tại mỗi điểm `await`, đóng gói biến cục bộ vào khung ngữ cảnh và đăng ký phần còn lại làm callback khi `Future` hoàn tất. Chính vì bản chất đơn luồng hợp tác (*cooperative multitasking*), hai bẫy kỹ thuật cần tránh tuyệt đối là:
- **CPU Starvation**: Thực thi tác vụ nặng (như giải mã JSON 5 MB hoặc băm mật khẩu Argon2) ngay trong Isolate chính sẽ chặn Event Queue, làm đơ hoàn toàn giao diện hoặc ngưng phản hồi mọi kết nối HTTP khác.
- **Microtask Starvation**: Một vòng lặp đệ quy gọi `scheduleMicrotask` vô hạn sẽ khiến Event Queue không bao giờ được chạm tới, treo cứng mọi timer và I/O dù CPU vẫn chạy 100%.

## 2. Share-Nothing Isolates, Isolate Groups & Zero-Copy Ownership Transfer

Để tận dụng CPU đa nhân cho tác vụ nặng, Dart cung cấp **Isolate** (`dart:isolate`). Một bước tiến kiến trúc bước ngoặt từ Dart 2.15 trở đi là khái niệm **Isolate Groups**:
- Trước đây, mỗi Isolate khởi tạo một Heap độc lập hoàn toàn và tải lại cấu trúc chương trình, tốn ~30 ms và hàng MB RAM.
- Với **Isolate Groups**, mọi Isolate được tạo bằng `Isolate.spawn()` hoặc `Isolate.run()` đều chung một **Isolate Group**: chúng **dùng chung mã máy đã biên dịch, bảng lớp, hằng số bất biến và một bộ quản lý Heap chung** ở tầng VM, nhưng vẫn **cô lập chặt chẽ đồ thị tham chiếu đối tượng khả biến** ở tầng ngôn ngữ (không bao giờ xảy ra data race giữa hai Isolate).
- Kết quả: chi phí khởi tạo một Isolate mới giảm xuống dưới 1 mili-giây và chỉ tốn vài chục KB bộ nhớ đệm! Hơn nữa, vì chung tầng quản lý bộ nhớ của Isolate Group, Dart VM kích hoạt cơ chế **Zero-Copy Transfer** trong hai tình huống đặc biệt:
  1. **`Isolate.exit(sendPort, result)`**: Khi worker Isolate kết thúc, nó bàn giao toàn bộ đồ thị đối tượng `result` sang Isolate cha trong thời gian $O(1)$ mà **không cần sao chép từng trường**, vì VM biết chắc worker đã chết và không còn giữ tham chiếu nào tới `result`.
  2. **`TransferableTypedData`**: Cho phép chuyển quyền sở hữu một khối byte lớn (`Uint8List`) giữa hai Isolate đang sống trong thời gian $O(1)$ — sau khi gửi, phía gửi mất quyền truy cập buffer đó.

```dart
import 'dart:async';
import 'dart:convert';
import 'dart:isolate';
import 'dart:typed_data';

// 1. One-shot offload ngắn gọn: Isolate.run() tự động spawn trong cùng Isolate Group,
// chạy hàm tính toán nặng, dùng Isolate.exit() để trả kết quả với chi phí tối thiểu.
Future<Map<String, Object?>> parseLargeJsonOffMain(Uint8List rawBytes) async {
  // Đóng gói zero-copy buffer trước khi gửi sang Worker Isolate
  final transferable = TransferableTypedData.fromList([rawBytes]);

  return Isolate.run(() {
    // Materialize lấy lại quyền sở hữu Uint8List trong O(1), không copy mảng byte
    final bytes = transferable.materialize().asUint8List();
    final text = utf8.decode(bytes);
    return jsonDecode(text) as Map<String, Object?>;
  });
}

// 2. Worker Isolate sống lâu dài (Long-lived Actor) cho luồng xử lý liên tục
final class HashWorkerPool {
  final SendPort _commands;
  final ReceivePort _responses;
  final Map<int, Completer<int>> _pending = {};
  int _nextId = 0;

  HashWorkerPool._(this._commands, this._responses) {
    _responses.listen((dynamic message) {
      if (message case (int id, int checksum)) {
        _pending.remove(id)?.complete(checksum);
      }
    });
  }

  static Future<HashWorkerPool> spawn() async {
    final initPort = ReceivePort();
    await Isolate.spawn(_workerEntry, initPort.sendPort);
    final commandPort = await initPort.first as SendPort;
    initPort.close();

    final responsePort = ReceivePort();
    commandPort.send(responsePort.sendPort);
    return HashWorkerPool._(commandPort, responsePort);
  }

  Future<int> computeFnv1a(Uint8List chunk) {
    final id = _nextId++;
    final completer = Completer<int>();
    _pending[id] = completer;
    _commands.send((id, TransferableTypedData.fromList([chunk])));
    return completer.future;
  }

  void close() {
    _commands.send('shutdown');
    _responses.close();
  }

  static void _workerEntry(SendPort initPort) {
    final inbox = ReceivePort();
    initPort.send(inbox.sendPort);

    SendPort? replyPort;
    inbox.listen((dynamic message) {
      switch (message) {
        case SendPort port:
          replyPort = port;
        case 'shutdown':
          inbox.close();
        case (int id, TransferableTypedData payload):
          final bytes = payload.materialize().asUint8List();
          var hash = 0xcbf29ce484222325;
          for (final b in bytes) {
            hash ^= b;
            hash = (hash * 0x100000001b3) & 0xFFFFFFFFFFFFFFFF;
          }
          replyPort?.send((id, hash));
      }
    });
  }
}
```

:::concept Flutter Background Isolates & `BackgroundIsolateBinaryMessenger`
Trong ứng dụng Flutter, trước đây chỉ có **Root Isolate** (UI Isolate) mới được phép gọi Platform Channels (`MethodChannel`) xuống mã Android/iOS bản địa, buộc lập trình viên phải định tuyến mọi lệnh đọc SQLite/Keychain/Camera về lại luồng UI. Từ Flutter 3.7 trở đi, cơ chế **`RootIsolateToken`** giải quyết triệt để rào cản này:
1. Root Isolate lấy token định danh qua `final token = RootIsolateToken.instance!;` và truyền nó sang Background Isolate.
2. Trong Background Isolate, gọi `BackgroundIsolateBinaryMessenger.ensureInitialized(token);` đúng một lần trước khi dùng bất kỳ plugin nào.
Khi đó, Background Isolate có thể gọi thẳng các Platform Channels bản địa mà không đánh thức hay cản trở UI Isolate (chỉ lưu ý plugin phía native vẫn có thể chạy handler trên main thread của Android/iOS trừ khi plugin đó cấu hình *background task queue*).
:::

## 3. Giao tiếp Bản địa Trực tiếp với `dart:ffi`, `Arena` & `NativeCallable`

Khi ứng dụng cần hiệu năng cấp độ C/C++/Rust (SQLite, mã hóa OpenSSL/BoringSSL, xử lý âm thanh/ảnh thời gian thực, hoặc gọi trực tiếp API hệ điều hành Win32/POSIX), `dart:ffi` cho phép mã Dart gọi trực tiếp hàm xuất khẩu từ thư viện động (`.so`, `.dylib`, `.dll`) hoặc thư viện liên kết tĩnh trong chính tiến trình. Trong chế độ AOT, một lời gọi FFI không đi qua JSON hay giao thức nhị phân nào: trình biên dịch phát sinh trực tiếp vài lệnh chuyển khung stack và nhảy thẳng tới địa chỉ hàm C (`BL`/`CALL`).

Ba trụ cột an toàn bộ nhớ khi lập trình `dart:ffi` trong Dart 3:
1. **Quản lý bộ nhớ thủ công theo phạm vi bằng `Arena` (`package:ffi`)**: Mọi vùng nhớ cấp phát qua `calloc`/`malloc` nằm ngoài tầm kiểm soát của Dart GC. Bọc vùng nhớ tạm bằng khối `using((Arena arena) { ... })` đảm bảo toàn bộ con trỏ cấp phát từ `arena` được tự động `free()` theo đúng kỷ luật RAII ngay cả khi ngoại lệ xảy ra.
2. **Dọn dẹp tự động tài nguyên sống lâu dài bằng `NativeFinalizer`**: Với các handle C tồn tại theo vòng đời đối tượng Dart (ví dụ con trỏ `sqlite3*` hoặc bộ đệm native lớn), lập trình viên gắn `NativeFinalizer(cDestroyFnPtr)` vào lớp Dart bao bọc (triển khai `Finalizable`). Nếu người dùng quên gọi `.dispose()`, Dart GC sẽ tự động kích hoạt hàm hủy phía C khi đối tượng Dart bị thu hồi — đồng thời vẫn nên dùng `reachabilityFence` / `Finalizable` để ngăn trình biên dịch AOT thu gom sớm đối tượng bao bọc khi con trỏ C bên trong vẫn đang được sử dụng.
3. **Callback đa luồng từ C về Dart bằng `NativeCallable.listener` (Dart 3.1+)**: Trước Dart 3.1, `Pointer.fromFunction` chỉ cho phép C gọi ngược về Dart trên **cùng luồng OS của Isolate**; nếu một thư viện C đa luồng (như libuv, PortAudio, hay callback mạng) gọi con trỏ hàm đó từ luồng nền khác, tiến trình sẽ crash tức khắc. **`NativeCallable<Void Function(Int32)>.listener(dartCallback)`** tạo ra một trampoline an toàn đa luồng (*thread-safe*): bất kỳ luồng C nào gọi vào đều tự động đóng gói tham số và đẩy thông điệp an toàn vào Event Queue của Dart Isolate đích mà không gây xung đột bộ nhớ.

```dart
import 'dart:ffi';
import 'dart:io' show Platform;
import 'package:ffi/ffi.dart';

// 1. Ánh xạ Struct C với bố cục bộ nhớ chính xác từng byte (ABI-compatible)
final class NativeMetric extends Struct {
  @Uint64()
  external int timestampNs;

  @Double()
  external double value;

  @Int32()
  external int statusCode;
}

// 2. Chữ ký hàm C (Native signature) và chữ ký hàm Dart tương ứng
typedef CProcessMetric = Int32 Function(
  Pointer<Utf8> label,
  Pointer<NativeMetric> outMetric,
  Pointer<NativeFunction<Void Function(Int32)>> onProgress,
);
typedef DartProcessMetric = int Function(
  Pointer<Utf8> label,
  Pointer<NativeMetric> outMetric,
  Pointer<NativeFunction<Void Function(Int32)>> onProgress,
);

// 3. Tự động dọn dẹp handle C nếu lập trình viên quên gọi dispose()
final class NativeEngineHandle implements Finalizable {
  static final _lib = DynamicLibrary.open(
    Platform.isWindows
        ? 'metric_core.dll'
        : Platform.isMacOS
            ? 'libmetric_core.dylib'
            : 'libmetric_core.so',
  );

  static final _destroyPtr = _lib.lookup<NativeFunction<Void Function(Pointer<Void>)>>(
    'metric_engine_destroy',
  );
  static final _finalizer = NativeFinalizer(_destroyPtr);

  final Pointer<Void> _handle;
  bool _closed = false;

  NativeEngineHandle(this._handle) {
    // Gắn vòng đời đối tượng Dart với hàm hủy phía C (báo kích thước ước lượng cho GC)
    _finalizer.attach(this, _handle, detach: this, externalSize: 64 * 1024);
  }

  void runAnalysis(String tag, void Function(int percent) onProgress) {
    if (_closed) throw StateError('Native handle already disposed');

    final processFn = _lib.lookupFunction<CProcessMetric, DartProcessMetric>(
      'metric_engine_process',
    );

    // NativeCallable.listener: AN TOÀN khi thư viện C gọi từ luồng OS bất kỳ!
    final callback = NativeCallable<Void Function(Int32)>.listener(onProgress);

    try {
      // Arena (RAII): tự động giải phóng cả chuỗi Utf8 và struct NativeMetric sau khi thoát khối
      using((Arena arena) {
        final cLabel = tag.toNativeUtf8(allocator: arena);
        final outPtr = arena<NativeMetric>();

        final rc = processFn(cLabel, outPtr, callback.nativeFunction);
        if (rc != 0) throw StateError('Native C error code: $rc');

        print('ts=${outPtr.ref.timestampNs}, val=${outPtr.ref.value}');
      });
    } finally {
      callback.close();
    }
  }

  void dispose() {
    if (_closed) return;
    _closed = true;
    _finalizer.detach(this);
    _destroyPtr.asFunction<void Function(Pointer<Void>)>()(_handle);
  }
}
```

## 4. Tự động hóa Liên kết: `ffigen`, `jnigen` & Native Interop trực tiếp

Viết tay định nghĩa `Struct` và `typedef` FFI cho các thư viện lớn rất dễ sai lệch độ căn chỉnh (*padding/alignment*) hoặc độ rộng kiểu phụ thuộc nền tảng (`long` 32-bit trên Windows x64 nhưng 64-bit trên Linux x64). Chuẩn công nghiệp trong Dart 3 là sử dụng bộ công cụ sinh liên kết tự động kết hợp **Native Assets (`hook/build.dart`)**:

- **`package:ffigen` (C, Objective-C & Swift)**: Sử dụng `libclang` để phân tích tệp tiêu đề `.h` và tự động sinh mã Dart FFI chuẩn xác theo ABI mục tiêu (sử dụng kiểu `AbiSpecificInteger` như `Long`, `Size` để tự khớp 32/64-bit). Đặc biệt, `ffigen` hỗ trợ sinh lớp vỏ giao tiếp trực tiếp với **Objective-C runtime** trên macOS/iOS (và API Swift xuất khẩu qua `@objc`), cho phép gọi thẳng CoreBluetooth, AVFoundation hay Metal từ Dart mà không cần viết một dòng mã Objective-C/Swift trung gian nào cho Platform Channel.
- **`package:jnigen` (Java & Kotlin trên Android)**: Quét bytecode `.jar`/`.class` hoặc mã nguồn Java để sinh mã bọc FFI gọi trực tiếp qua **Android JNI**, giúp mã Dart tương tác với các API Android SDK với độ trễ thấp hơn nhiều so với kênh tuần tự hóa `StandardMessageCodec` truyền thống.
- **`@Native<T>()` annotation**: Cho phép khai báo hàm `external` liên kết trực tiếp ở cấp độ tĩnh với thư viện đóng gói qua Native Assets, mở đường cho trình biên dịch AOT loại bỏ cả bước tra cứu `DynamicLibrary.lookup` ở thời gian chạy.
