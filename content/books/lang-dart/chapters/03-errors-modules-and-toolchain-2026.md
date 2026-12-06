# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Trong kỹ thuật phần mềm thực tế, năng suất và độ tin cậy của một ngôn ngữ phụ thuộc nặng nề vào cách nó phân định ranh giới lỗi, đóng gói mã nguồn đa mô-đun, và vận hành chuỗi công cụ biên dịch/kiểm thử. Dart 3 (chuẩn 2026) cung cấp một toolchain hợp nhất xoay quanh nhị phân `dart` duy nhất, nhưng cũng đòi hỏi kỷ luật kiến trúc rõ ràng để tránh các cạm bẫy từ ngoại lệ không kiểm tra (*unchecked exceptions*) và hệ sinh thái sinh mã (*code generation*).

## 1. Phân tầng Lỗi: `Error` vs `Exception`, `Result` ADT & `Zone`

Dart kế thừa cơ chế ngoại lệ không kiểm tra (*unchecked exceptions*) — hàm không khai báo `throws` trong chữ ký, và cú pháp cho phép `throw` bất kỳ đối tượng non-null nào (dù chuẩn mực nghiêm ngặt cấm `throw 'string'`). Thư viện lõi `dart:core` phân chia rạch ròi hai nhánh gốc hoàn toàn khác nhau về ngữ nghĩa xử lý:

1. **`Error`** (như `RangeError`, `StateError`, `ArgumentError`, `TypeError`, `LateInitializationError`): Đại diện cho **lỗi lập trình viên** hoặc vi phạm bất biến nội bộ. Theo quy ước của đội ngũ Dart, mã ứng dụng **không nên bắt và nuốt `Error`** để tiếp tục chạy; nó cần làm lộ lỗi trong giai đoạn phát triển hoặc được báo cáo lên hệ thống giám sát crash ở tầng ngoài cùng.
2. **`Exception`** (như `FormatException`, `IOException`, `TimeoutException`): Đại diện cho **điều kiện thất bại dự kiến được** từ môi trường ngoài (mạng ngắt, JSON hỏng, tệp không tồn tại). Lập trình viên bắt chọn lọc bằng mệnh đề `on SpecificException catch (e, st)`.

Hai nguyên tắc sống còn khi làm việc với ngoại lệ trong Dart:
- Luôn dùng `rethrow` thay vì `throw e` khi cần đẩy tiếp ngoại lệ sau khi ghi log. Câu lệnh `throw e` khởi tạo lại stack trace tại vị trí ném mới, phá hủy dấu vết gốc của lỗi; trong khi `rethrow` bảo toàn nguyên vẹn `StackTrace` ban đầu.
- Đối với luồng nghiệp vụ trọng yếu mà lỗi là một phần bình thường của hợp đồng API (như xác thực, thanh toán, parser), xu hướng chủ đạo trong Dart 3 là **không dùng `throw`** mà trả về kiểu tổng `sealed class Result<T, E>` kết hợp exhaustive pattern matching, biến đường đi lỗi thành dữ liệu kiểm chứng được lúc biên dịch.

```dart
import 'dart:async';
import 'dart:convert';

sealed class Result<T, E> {
  const Result();
}

final class Ok<T, E> extends Result<T, E> {
  final T value;
  const Ok(this.value);
}

final class Err<T, E> extends Result<T, E> {
  final E error;
  final StackTrace? stackTrace;
  const Err(this.error, [this.stackTrace]);
}

sealed class ConfigFailure {
  const ConfigFailure();
}

final class MalformedJson extends ConfigFailure {
  final String detail;
  const MalformedJson(this.detail);
}

final class MissingKey extends ConfigFailure {
  final String key;
  const MissingKey(this.key);
}

Result<String, ConfigFailure> extractApiKey(String rawPayload) {
  try {
    final decoded = jsonDecode(rawPayload);
    if (decoded case {'apiKey': String key} when key.isNotEmpty) {
      return Ok(key);
    }
    return const Err(MissingKey('apiKey'));
  } on FormatException catch (e, st) {
    // Chỉ bắt đúng Exception dự kiến; Error bất ngờ (ví dụ OutOfMemory) vẫn nổi lên
    return Err(MalformedJson(e.message), st);
  }
}

void bootstrapWithZoneGuard(Future<void> Function() appMain) {
  // Bắt mọi uncaught async error trong Isolate để ghi telemetry tập trung
  runZonedGuarded(
    () => appMain(),
    (Object error, StackTrace stack) {
      // Tuyệt đối giữ nguyên stack gốc để giải mã với symbol file (--split-debug-info)
      print('Uncaught async error: $error\n$stack');
    },
  );
}
```

Ở tầng bất đồng bộ (`Future`/`Stream`), một lỗi ném ra bên trong callback lịch trình sự kiện sẽ không thể bị bắt bởi khối `try/catch` đồng bộ bên ngoài. Dart cung cấp cơ chế **`Zone`** (`dart:async`) — một ngữ cảnh thực thi bất đồng bộ có khả năng chặn (*intercept*) các timer, microtask, `print`, và đặc biệt là `runZonedGuarded` hoặc `PlatformDispatcher.instance.onError` (trong Flutter) để thu gom lỗi bất đồng bộ không được xử lý trước khi chúng làm sập Isolate.

## 2. Hệ thống Module, Library Visibility & Deferred Loading

Một điểm khác biệt kiến trúc quan trọng giữa Dart với Java/C#/C++ là **đơn vị đóng gói truy cập trong Dart là Library, không phải Class**. Dart không có các từ khóa `public`, `protected`, `private`, hay `internal`:

- Mọi định danh (class, hàm, trường, phương thức, constructor) bắt đầu bằng dấu gạch dưới `_` đều là **library-private**: chúng chỉ nhìn thấy được bởi mã nằm trong cùng một library, nhưng mọi class khác trong cùng file library đó đều có thể truy cập trực tiếp trường `_secret` của nhau.
- Mỗi tệp `.dart` mặc định là một library độc lập (trừ khi nó khai báo `part of` để gắn làm tệp con của một library lớn hơn). Để giữ API công khai gọn gàng, một gói thư viện đặt chi tiết triển khai trong thư mục `lib/src/` (theo quy ước của trình phân tích, mã ngoài package không được phép import `package:foo/src/...`) và chỉ tái xuất (*re-export*) các biểu tượng công khai qua tệp đầu mối `lib/foo.dart`.
- Kiểm soát không gian tên bằng `import ... as prefix`, `show` (chỉ nạp biểu tượng chỉ định), và `hide` (ẩn biểu tượng xung đột).
- **Deferred Loading (`import 'heavy_module.dart' deferred as heavy;`)**: Cho phép tách mã nguồn thành các phân đoạn nạp lười (*lazy chunks*). Trước khi dùng bất kỳ biểu tượng nào từ `heavy`, mã nguồn gọi `await heavy.loadLibrary()`. Trên nền tảng Web (JS/Wasm), cơ chế này thực hiện code-splitting tự động qua mạng; trên Android/AOT, nó hỗ trợ deferred components tải theo nhu cầu để giảm kích thước bộ cài ban đầu.

```dart
// Tệp công khai: lib/telemetry.dart
library telemetry;

// Chỉ phơi bày hợp đồng công khai, che giấu toàn bộ triển khai trong lib/src/
export 'src/client.dart' show TelemetryClient, TelemetryConfig;
export 'src/models.dart' hide InternalWireHeader;

// Bên trong ứng dụng tiêu thụ:
// import 'package:analytics/heavy_chart.dart' deferred as chart;
// Future<void> openAnalyticsScreen() async {
//   await chart.loadLibrary();
//   chart.renderHistogram();
// }
```

## 3. Build Toolchain, Pub Workspaces & Chuẩn Kỹ thuật 2026

Công cụ dòng lệnh `dart` tích hợp toàn bộ vòng đời phát triển: quản lý gói (`dart pub`), phân tích tĩnh (`dart analyze`), định dạng mã nguồn (`dart format`), chạy kiểm thử (`dart test`), sinh tài liệu (`dart doc`), và biên dịch đa mục tiêu (`dart compile`).

Hệ thống biên dịch đa đích từ một mã nguồn duy nhất bao gồm:
- `dart compile exe`: Biên dịch AOT ra tệp thực thi nhị phân độc lập (tự đóng gói sẵn Dart AOT runtime nhỏ gọn, khởi động trong vài mili-giây, phù hợp cho CLI và microservice).
- `dart compile aot-snapshot`: Sinh snapshot mã máy AOT chạy qua `dartaotruntime`, giảm kích thước khi triển khai nhiều dịch vụ dùng chung runtime.
- `dart compile wasm`: Biên dịch trực tiếp sang **WebAssembly Garbage Collection (WasmGC)**, đạt hiệu năng thực thi ổn định và ngữ nghĩa số nguyên 64-bit chuẩn thay cho các đánh đổi của `dart compile js`.

:::modern2026 Chuẩn Toolchain Dart 3.6–3.x (2026): Pub Workspaces, Native Assets & Định hướng Thay thế Macros | status=evolved
So với giai đoạn Dart 3.0 (2023), hệ sinh thái công cụ Dart năm 2026 đã trải qua bốn bước chuyển dịch kiến trúc lớn:

1. **Pub Workspaces (Dart 3.6+)**: Hỗ trợ monorepo gốc ngay trong `pubspec.yaml` (`resolution: workspace`). Toàn bộ các package con chia sẻ một tệp `pubspec.lock` duy nhất và chạy phân tích tĩnh thống nhất, chấm dứt việc phải phụ thuộc hoàn toàn vào công cụ ngoài như Melos chỉ để giải quyết xung đột phiên bản nội bộ.
2. **Tall-Style Formatter (Dart 3.7+)**: `dart format` áp dụng bộ quy tắc định dạng mới tự động quản lý dấu phẩy cuối dòng (*trailing commas*) và căn lề nhất quán theo chiều dọc cho cây biểu thức lồng sâu, giảm mạnh tranh cãi code review.
3. **Native Assets (`hook/build.dart`)**: Chuẩn hóa việc biên dịch và đóng gói thư viện C/C++/Rust đi kèm gói Dart thông qua build hooks chuẩn của `dart` và `flutter`, tự động biên dịch chéo cho Android/iOS/Windows/Linux/macOS mà không cần viết tay các script Gradle/Xcode/CMake rời rạc.
4. **Hủy bỏ Dart Macros thử nghiệm & Tối ưu hóa Build / Augmentations**: Sau nhiều năm phát triển thử nghiệm tính năng metaprogramming *Static Macros* (kỳ vọng thay thế `build_runner`), đội ngũ Dart đã chính thức **dừng triển khai Macros** do chi phí hiệu năng quá lớn đối với Analyzer thời gian thực và độ phức tạp bùng nổ trong IDE. Thay vào đó, lộ trình 2025–2026 tập trung vào tính năng ngôn ngữ **Augmentation Libraries** (cho phép tách/bổ sung thân class sạch sẽ hơn `part`), cải tiến tốc độ `build_runner`, và bổ sung **Analyzer Plugins** chính thức thay thế kiến trúc plugin cũ nặng nề.
:::

Cấu hình chuẩn cho một monorepo Dart 2026 kết hợp `pubspec.yaml` workspace và `analysis_options.yaml` siết chặt kiểu tĩnh:

```yaml
# pubspec.yaml ở thư mục gốc monorepo (Dart 3.6+ Pub Workspace)
name: _workspace_root
publish_to: none
environment:
  sdk: ^3.7.0
workspace:
  - packages/core_protocol
  - packages/native_crypto
  - apps/edge_cli

# --- analysis_options.yaml chuẩn sản xuất ---
include: package:lints/recommended.yaml

analyzer:
  language:
    strict-casts: true      # Cấm ép kiểu ngầm từ dynamic sang kiểu cụ thể
    strict-inference: true  # Cấm suy luận âm thầm rơi về dynamic
    strict-raw-types: true  # Bắt buộc ghi rõ tham số kiểu, ví dụ List<int> thay vì List
  errors:
    missing_required_param: error
    unawaited_futures: error

linter:
  rules:
    - always_declare_return_types
    - cancel_subscriptions
    - close_sinks
    - prefer_const_constructors
    - unawaited_futures
```

Về kiểm thử, `dart test` chạy song song trên nhiều nền tảng (`-p vm`, `-p chrome`, `-p node`) với cơ chế phân tách Isolate cho từng tệp test, hỗ trợ bộ lọc theo tag (`@Tags(['integration'])`), golden snapshots và thu thập độ phủ mã nguồn trực tiếp qua `dart test --coverage=coverage` sử dụng VM Service protocol tích hợp sẵn mà không cần công cụ chèn mã (*instrumentation*) bên ngoài.
