# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu Chương 1 cho thấy Dart 3 có bề mặt thân thiện với kỹ sư Java, C# hay TypeScript, thì bản sắc thực sự của Dart 3 lại nằm ở sự kết hợp giữa **lập trình kiểu dữ liệu đại số (Algebraic Data Types)**, **hệ thống khóa phân cấp lớp (Class Modifiers)**, **Extension Types không tốn chi phí runtime**, và **bộ cú pháp hướng xây dựng cấu trúc khai báo**. Đây là các tính năng được đội ngũ thiết kế ngôn ngữ tại Google xây dựng bài bản từ phiên bản 3.0 đến 3.x nhằm giải quyết cùng lúc hai bài toán: thiết kế thư viện quy mô lớn an toàn và tối ưu hóa cấp phát bộ nhớ trên giao diện 60–120 FPS.

## 1. Records: Kiểu Tích Cấu trúc (Anonymous Product Types)

Trong lịch sử Dart 2, muốn trả về nhiều giá trị từ một hàm (ví dụ kết quả phân tích cùng vị trí lỗi, hoặc tọa độ `(x, y)`), lập trình viên buộc phải khai báo một class bao bọc (*boilerplate wrapper class*) kèm constructor, `operator ==` và `hashCode`, hoặc chấp nhận mất an toàn kiểu với `List<Object>`. Dart 3 giải quyết triệt để vấn đề này bằng **Records** — kiểu dữ liệu ẩn danh, bất biến và định kiểu theo cấu trúc (*structural typing*).

Hai Record có cùng "hình dạng" (*shape* — tức cùng số lượng trường vị trí và cùng tập tên trường đặt tên) được xem là cùng kiểu, bất kể chúng được tạo ra ở hai thư viện hoàn toàn độc lập:

- **Trường vị trí (Positional fields)** truy cập bằng `$1`, `$2`, ... (đánh chỉ số từ 1).
- **Trường đặt tên (Named fields)** đặt trong cặp `{}` và truy cập bằng tên trực tiếp (`.status`, `.latencyMs`). Thứ tự khai báo các trường đặt tên không làm thay đổi hình dạng kiểu: `({int a, String b})` đồng nhất với `({String b, int a})`.
- **Value Equality & HashCode tự động**: Dart tự động tổng hợp `operator ==` và `hashCode` so sánh sâu theo từng trường, giúp Record dùng trực tiếp làm khóa trong `Map` hoặc phần tử trong `Set` mà không cần gói ngoài như `equatable`.

```dart
// Định nghĩa typedef cho Record giúp chữ ký hàm sạch mà vẫn giữ structural typing
typedef ParseOutcome<T> = (T? value, {int offset, String? error});

ParseOutcome<int> parsePort(String raw, int startOffset) {
  final trimmed = raw.trim();
  final parsed = int.tryParse(trimmed);
  if (parsed == null || parsed < 1 || parsed > 65535) {
    return (null, offset: startOffset, error: 'Invalid TCP port: "$trimmed"');
  }
  return (parsed, offset: startOffset + raw.length, error: null);
}

void consumeRecord() {
  // Destructuring đồng thời cả positional lẫn named fields
  final (port, :offset, error: err) = parsePort('8443', 12);
  if (err == null && port != null) {
    print('Bound port $port, next cursor=$offset');
  }

  // Value equality và hashCode tự sinh: có thể dùng làm composite key trong Map
  final cache = <(String, int), bool>{('api.internal', 8443): true};
  assert(cache[('api.internal', 8443)] == true);
}
```

## 2. Sealed Classes & Exhaustive Pattern Matching (Algebraic Data Types)

Nếu Record đóng vai trò **Product Type** (kiểu tích: $A \times B$), thì `sealed class` đóng vai trò **Sum Type** (kiểu tổng / tagged union: $A + B + C$). Khi một lớp được đánh dấu `sealed`:

1. Nó mặc định là `abstract` (không thể khởi tạo trực tiếp).
2. Chỉ các lớp nằm **trong cùng một library** mới được phép `extends` hoặc `implements` lớp đó. Không một gói bên ngoài nào có thể mở rộng thêm biến thể mới.
3. Nhờ tập hợp lớp con trực tiếp đóng kín và biết trước ở thời điểm biên dịch, trình biên dịch Dart thực thi **Exhaustiveness Checking** (kiểm tra vét cạn) cho mọi biểu thức `switch` hoặc câu lệnh `switch` duyệt trên kiểu `sealed`.

Điểm ăn tiền của thiết kế này là bạn **không nên thêm nhánh `default` hay `_`** vào `switch` trên `sealed class`. Khi dự án phát triển và bạn bổ sung thêm một biến thể trạng thái mới vào cây `sealed`, trình biên dịch sẽ lập tức báo lỗi biên dịch tại mọi điểm xử lý bị thiếu trên toàn bộ codebase — biến lỗi logic khó phát hiện ở runtime thành lỗi biên dịch tức thì.

```dart
sealed class SyncState {
  const SyncState();
}

final class Idle extends SyncState {
  const Idle();
}

final class Syncing extends SyncState {
  final int completed;
  final int total;
  const Syncing({required this.completed, required this.total});
}

final class SyncFailed extends SyncState {
  final int code;
  final String message;
  final bool retryable;
  const SyncFailed(this.code, this.message, {this.retryable = true});
}

final class Synced extends SyncState {
  final DateTime timestamp;
  final int revision;
  const Synced(this.timestamp, this.revision);
}

String renderBanner(SyncState state) => switch (state) {
  Idle() => 'Sẵn sàng đồng bộ',
  Syncing(completed: final c, total: final t) when t > 0 =>
    'Đang đồng bộ: ${(c * 100 ~/ t)}%',
  Syncing() => 'Đang khởi tạo phiên...',
  SyncFailed(code: 401 || 403, :final message) => 'Lỗi xác thực: $message',
  SyncFailed(:final message, retryable: true) => 'Tạm lỗi ($message) — tự thử lại',
  SyncFailed(:final code, :final message, retryable: false) =>
    'Lỗi nghiêm trọng [$code]: $message',
  Synced(:final revision, :final timestamp) =>
    'Đã đồng bộ rev#$revision lúc ${timestamp.toIso8601String()}',
};
```

Lưu ý chi tiết tinh tế trong nhánh `Syncing`: vì có mệnh đề guard `when t > 0`, trình phân tích vét cạn không thể chứng minh điều kiện số học đó luôn đúng, nên bắt buộc phải có thêm một nhánh `Syncing()` dự phòng phía sau để giữ tính vét cạn chặt chẽ.

## 3. Hệ thống Class Modifiers: Kiểm soát Kế thừa & Hợp đồng Thư viện

Trước Dart 3, mọi `class` đều mang đồng thời ba khả năng: khởi tạo được, kế thừa thực thi được (`extends`), và triển khai giao diện được (`implements`, vì mọi class trong Dart đều ngầm định sinh ra một *implicit interface*). Sự tự do quá mức này tạo ra **Fragile Base Class Problem**: tác giả thư viện không thể thêm một phương thức mới vào class công khai mà không phá vỡ mã của người dùng đã `implements` class đó, hoặc không thể giả định bất biến nội bộ vì người dùng đã `extends` và ghi đè một phương thức bất ngờ.

Dart 3 chuẩn hóa các **Class Modifiers** áp dụng tại biên giới **ngoài library** (bên trong cùng library, tác giả vẫn có toàn quyền mở rộng):

| Modifier | Khởi tạo (`new`) | `extends` ngoài lib | `implements` ngoài lib | `with` (Mixin) | Mục đích thiết kế |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `class` (mặc định) | Có | Có | Có | Không | Giữ tương thích ngược mã Dart cũ |
| `base class` | Có | Có | **Không** | Không | Đảm bảo constructor & triển khai gốc luôn chạy; lớp con cũng phải là `base`/`final`/`sealed` |
| `interface class` | Có | **Không** | Có | Không | Cho phép mock/triển khai hợp đồng, cấm kế thừa logic nền |
| `abstract interface class` | **Không** | **Không** | Có | Không | Thuần túy tương đương `interface` trong Java/C#/Go |
| `final class` | Có | **Không** | **Không** | Không | Đóng hoàn toàn phân cấp kiểu; giúp AOT devirtualization mạnh hơn |
| `sealed class` | **Không** | **Không** | **Không** | Không | Đóng phân cấp cho exhaustive pattern matching (ADT) |
| `mixin class` | Có | Có | Có | Có | Vừa dùng như class thường vừa trộn bằng `with` (không có generative constructor) |

:::concept Ý nghĩa Compiler của `final` và `base`
Class Modifiers không chỉ là luật hướng đối tượng trên giấy. Trong trình biên dịch Dart AOT (*whole-program optimization* với TFA — Type Flow Analysis), một lớp đánh dấu `final` hoặc `sealed` làm thu hẹp mạnh tập các kiểu cụ thể (*concrete subclasses*) có thể xuất hiện tại một vị trí gọi hàm (*call site*). Khi tập kiểu khả dĩ giảm xuống còn 1 (*monomorphic*), trình biên dịch thay thế lệnh gọi động qua bảng phân phối bằng lệnh gọi trực tiếp (*static dispatch*) và tiếp tục **inline** toàn bộ thân hàm, loại bỏ chi phí tra cứu runtime.
:::

## 4. Extension Methods & Extension Types (Zero-Cost Abstractions)

Dart cung cấp hai cơ chế mở rộng kiểu tĩnh nhưng phục vụ hai mục đích kiến trúc hoàn toàn khác nhau:

1. **Extension Methods**: Bổ sung phương thức/getter/toán tử vào kiểu có sẵn (kể cả kiểu lõi như `String`, `int`, `Iterable<T>`) mà không tạo lớp con. Lời gọi được phân giải **tĩnh** ở thời điểm biên dịch dựa trên kiểu tĩnh của biểu thức (không hoạt động với biến kiểu `dynamic`).
2. **Extension Types** (ra mắt từ Dart 3.3): Tạo một **lớp vỏ kiểu tĩnh hoàn toàn mới** bọc lấy một kiểu đại diện bên dưới (*representation type*) với **chi phí bộ nhớ bằng 0 ở thời gian chạy** (*zero-cost wrapper*).

Khác với class thông thường vốn cấp phát một đối tượng wrapper trên Heap để bọc một số nguyên hay con trỏ, `extension type` bị **xóa bỏ hoàn toàn** sau giai đoạn kiểm tra kiểu: ở runtime, giá trị chỉ tồn tại dưới dạng kiểu đại diện thô (ví dụ `int` hoặc `Pointer<Void>`). Đây là công cụ lý tưởng để tạo các kiểu miền an toàn (*newtype pattern* như `UserId` vs `OrderId` đều bọc `int` nhưng không thể truyền nhầm lẫn nhau) hoặc bọc API JS/FFI mà không cấp phát đối tượng trung gian.

```dart
// Zero-cost wrapper: ở runtime chỉ là số nguyên int 64-bit, không cấp phát Heap Object!
extension type const Milliseconds._(int value) {
  const Milliseconds(int ms)
      : assert(ms >= 0, 'Duration must be non-negative'),
        value = ms;

  // Khai báo operator chỉ cho phép cộng cùng đơn vị Milliseconds
  Milliseconds operator +(Milliseconds other) => Milliseconds._(value + other.value);

  bool get isExpired => value == 0;
}

extension type const Seconds(int value) {
  Milliseconds toMillis() => Milliseconds._(value * 1000);
}

// Extension method cho Iterable để tính tổng thời lượng sạch sẽ
extension MillisIterableX on Iterable<Milliseconds> {
  Milliseconds sum() => fold(const Milliseconds(0), (acc, e) => acc + e);
}

void scheduleTimeout() {
  const connectTimeout = Seconds(5);
  const readTimeout = Milliseconds(1500);

  // Lỗi biên dịch nếu viết: connectTimeout + readTimeout (an toàn đơn vị tĩnh)
  final total = [connectTimeout.toMillis(), readTimeout].sum();
  assert(total.value == 6500);
  // Cảnh báo quan trọng về erasure: ở runtime, `total is int` là TRUE!
  assert(total is int);
}
```

Cần nắm rõ mặt trái của **type erasure** trên `extension type`: vì không có wrapper thực thể ở runtime, kiểm tra `total is Milliseconds` tương đương `total is int`, và ép kiểu `rawInt as Milliseconds` sẽ vượt qua mọi kiểm tra runtime mà không chạy constructor hay `assert` của `Milliseconds`. Do đó, `extension type` bảo vệ tính đúng đắn ở tầng hợp đồng tĩnh chứ không phải ranh giới bảo mật chống mã `dynamic` hoặc ép kiểu bất cẩn.

## 5. Idioms Đặc trưng: Cascades, Mixins Linearization & Factory Constructors

Bên cạnh hệ thống kiểu hiện đại của Dart 3, ngôn ngữ này sở hữu những idiom tạo nên phong cách viết mã đặc trưng (đặc biệt rõ nét trong kiến trúc widget của Flutter và các thư viện cấu hình):

- **Cascade Notation (`..` và `?..`)**: Cho phép thực hiện chuỗi thao tác lên cùng một đối tượng đích rồi trả về **chính đối tượng đó** (bất kể giá trị trả về của từng phương thức trung gian là gì). Điều này loại bỏ hoàn toàn nhu cầu viết Builder Pattern trả về `this` rườm rà như trong Java/C++.
- **Mixins với ràng buộc `on` và Tuyến tính hóa (*Linearization*)**: Khác với đa kế thừa kim cương phức tạp của C++, Dart giải quyết `class C extends A with M1, M2` bằng chuỗi kế thừa đơn tuyến tính hóa `Object -> A -> A&M1 -> A&M1&M2 -> C`. Thứ tự khai báo quyết định độ ưu tiên ghi đè (*last-one-wins*), và từ khóa `mixin Loggable on ServiceBase` cho phép mixin gọi an toàn `super.dispatch()` của lớp nền mà nó ràng buộc.
- **Factory Constructors & `const` Canonicalization**: Một `factory` constructor không bắt buộc cấp phát thực thể mới: nó có thể trả về thể hiện lấy từ bộ nhớ đệm (*object pool / flyweight*), trả về một lớp con cụ thể dựa trên dữ liệu đầu vào (ví dụ giải mã JSON thành các biến thể của `sealed class`), hoặc trỏ về constructor chuyển tiếp (*redirecting factory*). Kết hợp với `const` constructor, Dart cho phép khai báo cả cây đối tượng bất biến phức tạp được cấp phát tĩnh ngay trong vùng nhớ chỉ đọc của chương trình, giảm mạnh áp lực lên Garbage Collector.

```dart
abstract base class HttpMiddleware {
  Future<void> handle(List<String> trace);
}

// Mixin chỉ áp dụng được cho lớp kế thừa HttpMiddleware
mixin TimingMiddleware on HttpMiddleware {
  @override
  Future<void> handle(List<String> trace) async {
    trace.add('timer:start');
    await super.handle(trace);
    trace.add('timer:end');
  }
}

final class CoreHandler extends HttpMiddleware with TimingMiddleware {
  final Map<String, String> headers = {};
  int retryLimit = 0;

  @override
  Future<void> handle(List<String> trace) async {
    trace.add('core:execute');
  }
}

CoreHandler createConfiguredHandler() {
  // Cascade notation: cấu hình trực tiếp mà không cần Builder class
  return CoreHandler()
    ..retryLimit = 3
    ..headers['x-client'] = 'dart-3-runtime'
    ..headers['accept'] = 'application/json';
}
```
