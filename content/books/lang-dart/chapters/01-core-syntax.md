# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Dart 3 là một ngôn ngữ hướng đối tượng thuần túy có kiểu tĩnh vững chắc (*sound static typing*), kế thừa bề mặt cú pháp họ C/Java nhưng mang ngữ nghĩa thiết kế tối ưu cho cả biên dịch JIT (Just-In-Time) lẫn AOT (Ahead-Of-Time). Trong Dart 3, mọi giá trị — kể cả số nguyên `int`, hàm ẩn danh và `null` — đều là đối tượng có lớp cha tối cao là `Object?` (phiên bản không-null là `Object`). Tuy nhiên, khác với định kiến về các ngôn ngữ "mọi thứ đều là Object", trình biên dịch AOT của Dart thực hiện tối ưu hóa unboxing và loại bỏ kiểm tra null hoàn toàn ở thời gian chạy nhờ đảm bảo tính **soundness** ở thời điểm biên dịch.

## 1. Biến, Bất biến & Vòng đời Khởi tạo

Dart phân biệt rạch ròi giữa bất biến tham chiếu ở thời điểm chạy (`final`), bất biến sâu được chuẩn hóa ở thời điểm biên dịch (`const`), và khởi tạo trì hoãn có kiểm tra (`late`). Việc chọn đúng từ khóa tác động trực tiếp đến cấp phát bộ nhớ trên Heap và cây tối ưu hóa của trình biên dịch.

- `var`: Khai báo biến khả biến với cơ chế suy luận kiểu cục bộ (*local type inference*). Khi khởi tạo bằng một giá trị cụ thể, kiểu tĩnh được chốt vĩnh viễn và không thể gán kiểu khác. Nếu khai báo `var x;` không kèm giá trị khởi tạo, kiểu của `x` mặc định rơi về `dynamic` — một thói quen nên tránh tuyệt đối trong mã sản xuất.
- `final`: Chỉ cho phép gán đúng một lần duy nhất (*single-assignment*). Biến `final` bảo vệ tham chiếu chứ không làm bất biến nội dung bên trong cấu trúc dữ liệu (một `final list = <int>[1, 2]` vẫn có thể gọi `list.add(3)`). Trong class, các trường `final` phải được khởi tạo trước khi thân constructor chạy thông qua *initializer list*.
- `const`: Bất biến sâu (*deeply immutable*) và được định giá ở thời điểm biên dịch (*compile-time constant*). Mọi thể hiện `const` có cùng giá trị và kiểu sẽ được **canonicalize** (chuẩn hóa thành một thực thể duy nhất nằm trong vùng bộ nhớ bất biến của snapshot). Nhờ vậy, phép so sánh `identical(const [1, 2], const [1, 2])` trả về `true` trong thời gian $O(1)$ và không tốn chi phí cấp phát Heap lặp lại.
- `late`: Khai báo một biến non-nullable sẽ được gán giá trị sau thời điểm khai báo, trước lần đọc đầu tiên. Với biến cục bộ hoặc trường thực thể không có biểu thức khởi tạo, `late` tạo ra một biến ẩn (*sentinel check*) ở runtime và ném `LateInitializationError` nếu đọc trước khi ghi. Ngược lại, khi `late final x = expensiveCompute();` đi kèm biểu thức khởi tạo, Dart tự động biến nó thành **lazy initialization**: hàm `expensiveCompute()` chỉ chạy đúng một lần khi `x` được truy cập lần đầu.

```dart
class TelemetryBuffer {
  // Compile-time constant: canonicalized, dùng chung toàn bộ Isolate
  static const int maxCapacity = 4096;
  static const List<int> defaultHeader = [0xDE, 0xAD, 0xBE, 0xEF];

  // Final: bất biến tham chiếu, gán qua initializer list trước thân constructor
  final String channelId;
  final DateTime createdAt;

  // Late final + initializer: khởi tạo lười biếng (thread-safe trong Isolate đơn luồng)
  late final List<int> _scratchPad = List<int>.filled(maxCapacity, 0);

  // Late không initializer: tin tưởng hợp đồng definite assignment của lập trình viên
  late String _activeEndpoint;

  TelemetryBuffer(this.channelId) : createdAt = DateTime.now().toUtc();

  void attach(String endpoint) => _activeEndpoint = endpoint;

  int reserveSlot(int index, int value) {
    // Đọc _scratchPad lần đầu mới kích hoạt cấp phát mảng 4096 phần tử
    _scratchPad[index] = value;
    return _scratchPad[index];
  }

  String describe() => '[$channelId @ $_activeEndpoint] created $createdAt';
}
```

## 2. Hệ Kiểu Sound Null Safety & Flow-Sensitive Promotion

Kể từ Dart 3.0, chế độ *unsound null safety* đã bị loại bỏ hoàn toàn: mọi gói mã nguồn đều bắt buộc tuân thủ **Sound Null Safety**. Trong hệ thống kiểu này, lưới kiểu (*type lattice*) được tổ chức chặt chẽ:

- **Top types**: `Object?` (kiểu cha của mọi kiểu kể cả `Null`), `dynamic` (tắt kiểm tra tĩnh, chuyển sang dynamic dispatch ở runtime), và `void` (biểu thị giá trị trả về không được phép sử dụng).
- **Non-nullable root**: `Object` là cha của mọi giá trị hợp lệ không phải `null`. Mọi khai báo mặc định như `String`, `int`, `Future<User>` đều không chấp nhận `null`; để cho phép `null` phải gắn hậu tố `?` (`String?`).
- **Bottom type**: `Never` là kiểu con của mọi kiểu khác và không có giá trị nào thuộc kiểu `Never`. Một hàm trả về `Never` đảm bảo sẽ không bao giờ hoàn tất bình thường (luôn `throw` hoặc lặp vô tận), cho phép bộ phân tích luồng điều khiển (*control-flow analysis*) cắt nhánh chết chính xác.

:::concept Flow-Sensitive Type Promotion & Private Field Promotion (Dart 3.2+)
Trình phân tích tĩnh của Dart theo dõi luồng điều khiển (*definite assignment* và *reachability*) để tự động thu hẹp kiểu của biến cục bộ từ `T?` xuống `T` sau các kiểm tra `if (x != null)`, `if (x is String)`, hoặc các nhánh thoát sớm kết thúc bằng biểu thức kiểu `Never` (`throw`, `return`).

Trước Dart 3.2, các trường (*fields*) của class không thể được promote vì lớp con có thể ghi đè getter và trả về `null` ở lần đọc thứ hai. Từ Dart 3.2 trở đi, Dart cho phép **Private Final Field Promotion**: một trường thỏa mãn đồng thời các điều kiện `private` (bắt đầu bằng `_`), `final`, không bị ghi đè getter trong cùng library, và không có `external` sẽ được tự động promote an toàn mà không cần copy sang biến cục bộ tạm thời.
:::

```dart
Never failInvalidState(String reason) => throw StateError(reason);

class AuthSession {
  // Trường private + final: được tự động type promotion từ Dart 3.2+
  final String? _bearerToken;
  final DateTime? _expiresAt;

  const AuthSession(this._bearerToken, this._expiresAt);

  String buildAuthHeader() {
    // Nhánh này có kiểu Never => bộ phân tích biết chắc phía sau _bearerToken != null
    if (_bearerToken == null) failInvalidState('Missing bearer token');

    // _bearerToken được promote từ String? -> String mà không cần dấu '!'
    final int tokenLen = _bearerToken.length;

    // Promotion kết hợp toán tử null-aware
    final expiry = _expiresAt;
    if (expiry != null && expiry.isBefore(DateTime.now().toUtc())) {
      failInvalidState('Token expired at $expiry');
    }
    return 'Bearer $_bearerToken (len=$tokenLen)';
  }
}
```

## 3. Kiểu Số, Chuỗi UTF-16 & Typed Data Buffers

Dart giữ hệ kiểu số học tối giản nhưng ẩn chứa khác biệt quan trọng giữa mục tiêu Native (VM/AOT) và Web (JS/Wasm):

- `num` là lớp cha trừu tượng (`sealed` về mặt ngữ nghĩa nền tảng) của đúng hai kiểu: `int` và `double`.
- Trên **Dart VM / Native AOT**, `int` là số nguyên có dấu 64-bit bù hai (`-2^63` đến `2^63 - 1`, tự động tràn vòng theo modulo 64-bit giống C/Java cho phép toán bit), còn `double` là số thực IEEE-754 64-bit. Khi biên dịch sang JavaScript (`dart2js`), `int` bị giới hạn độ chính xác an toàn ở 53-bit do bản chất kiểu `Number` của JS; với mục tiêu **WasmGC** (`dart compile wasm`), `int` khôi phục lại chuẩn 64-bit nguyên bản.
- `String` trong Dart là chuỗi bất biến lưu trữ các **UTF-16 code units** (tương tự Java/C#/JS). Thuộc tính `str.length` và toán tử chỉ mục `str[i]` trả về số lượng code unit 16-bit chứ không phải ký tự Unicode (rune) hay cụm đồ họa người dùng nhìn thấy (*grapheme cluster*). Ví dụ, emoji cờ hoặc ký tự tiếng Việt tổ hợp có thể chiếm nhiều code unit UTF-16; việc cắt chuỗi bằng `substring()` giữa cặp surrogate sẽ sinh chuỗi lỗi UTF-16. Do đó, xử lý văn bản người dùng cần dùng `str.runes` (code points UTF-32) hoặc gói chuẩn `package:characters`.
- Đối với xử lý nhị phân hiệu năng cao (mạng, mã hóa, giải mã ảnh), tuyệt đối tránh `List<int>` thông thường (vì mỗi phần tử chiếm một slot con trỏ/word 64-bit trên Heap). Thay vào đó, sử dụng `dart:typed_data` như `Uint8List`, `Int32List`, `Float64List` và `ByteData`. Phương thức `Uint8List.sublistView(buffer, start, end)` tạo ra **zero-copy slice** (một view trỏ chung vào `ByteBuffer` gốc, độ phức tạp $O(1)$ về thời gian và không gian), tương tự khái niệm slice trong Go hay Rust.

```dart
import 'dart:convert';
import 'dart:typed_data';

void inspectBinaryAndStrings() {
  // Chuỗi UTF-16: '🚀' nằm ngoài BMP nên chiếm 2 UTF-16 code units (surrogate pair)
  const sample = 'Dart🚀';
  assert(sample.length == 6); // 4 ASCII + 2 UTF-16 code units
  assert(sample.runes.length == 5); // 5 Unicode code points

  // Zero-copy slice với dart:typed_data
  final rawBytes = Uint8List.fromList(utf8.encode('HDR1\x00\x2A_PAYLOAD'));
  final headerView = Uint8List.sublistView(rawBytes, 0, 4);
  final payloadView = Uint8List.sublistView(rawBytes, 6);

  // Đọc big-endian uint16 trực tiếp từ vùng nhớ gốc không cấp phát mảng mới
  final byteData = ByteData.sublistView(rawBytes, 4, 6);
  final packetId = byteData.getUint16(0, Endian.big);

  assert(ascii.decode(headerView) == 'HDR1');
  assert(packetId == 42);
  assert(utf8.decode(payloadView) == '_PAYLOAD');
}
```

## 4. Collections Khai báo & Luồng Điều khiển với Pattern Matching

Cấu trúc dữ liệu cốt lõi của Dart gồm `List<E>` (mảng động có thứ tự), `Set<E>` (mặc định triển khai qua `LinkedHashSet`, duy trì thứ tự chèn), và `Map<K, V>` (mặc định `LinkedHashMap`, duy trì thứ tự chèn). Lưu ý một chi tiết dễ nhầm từ tài liệu cũ: `Map<K, V>` **không** kế thừa `Iterable` — để duyệt map, bạn truy cập qua `.entries`, `.keys`, hoặc `.values`.

Dart tích hợp mạnh mẽ phong cách xây dựng collection khai báo (*declarative collection literals*) thông qua **spread (`...`, `...?`)**, **collection-if**, và **collection-for**. Cơ chế này cho phép xây dựng cấu trúc dữ liệu (đặc biệt là cây giao diện lồng nhau) bằng một biểu thức duy nhất mà không phải khởi tạo mảng rỗng rồi gọi `.add()` rời rạc:

```dart
Map<String, Object> buildPipelineConfig({
  required String env,
  List<String>? extraPlugins,
  bool enableTracing = false,
}) {
  final stages = <String>[
    'lexer',
    'parser',
    if (enableTracing) 'trace-injector',
    if (extraPlugins case final plugins? when plugins.isNotEmpty)
      for (final p in plugins) 'plugin:$p',
    'codegen',
  ];

  return {
    'env': env,
    'stages': List<String>.unmodifiable(stages),
    if (env == 'prod') 'optLevel': 3 else 'optLevel': 0,
  };
}
```

Trong Dart 3, luồng điều khiển vượt xa câu lệnh `if`/`switch` truyền thống bằng **Pattern Matching** tích hợp trực tiếp vào khai báo biến, vòng lặp `for-in`, nhánh `if-case`, và biểu thức `switch`:

- **Switch expression**: Trả về một giá trị trực tiếp, không có fall-through ẩn giữa các nhánh (loại bỏ lỗi quên `break`), hỗ trợ toán tử kết hợp `||`, `&&`, so sánh quan hệ (`>=`, `<`) và mệnh đề bảo vệ `when`.
- **If-case**: Vừa kiểm tra cấu trúc/kiểu dữ liệu vừa giải nén (*destructure*) các trường cục bộ trong một điều kiện duy nhất, rất hữu hiệu khi đọc JSON đã parse thành `Map<String, Object?>`.

```dart
String classifyHttpEvent(Map<String, Object?> rawJson) {
  // Destructuring + kiểm tra kiểu runtime + guard clause trong một lệnh if-case
  if (rawJson case {'status': int code, 'path': String path} when code >= 500) {
    return 'CRITICAL [$code] on $path';
  }

  // Switch expression với relational pattern & destructuring
  return switch (rawJson['status']) {
    int c when c >= 200 && c < 300 => 'OK ($c)',
    301 || 302 || 307 || 308 => 'REDIRECT',
    >= 400 && < 500 => 'CLIENT_ERR',
    null => 'MISSING_STATUS',
    _ => 'UNKNOWN',
  };
}
```

## 5. Hàm Hạng nhất, Closure, Tear-offs & Reified Generics

Hàm trong Dart là đối tượng hạng nhất (*first-class objects*) có kiểu tường minh viết dưới dạng `ReturnType Function(ParamTypes)`. Dart hỗ trợ ba nhóm tham số không thể trộn tùy tiện: tham số vị trí bắt buộc (*required positional*), tham số vị trí tùy chọn (`[int port = 8080]`), và tham số đặt tên (`{required String host, bool tls = true}`). Các tham số tùy chọn bắt buộc phải có giá trị mặc định là `const` hoặc mang kiểu nullable.

- **Closure & Lexical Scoping**: Closure bắt giữ **biến (ô nhớ)** chứ không chỉ giá trị tại thời điểm tạo — tương tự JavaScript `let` hay C# — vì vậy biến trong vòng lặp `for (var i = 0; ...)` tạo một ô nhớ mới cho mỗi vòng lặp, tránh hoàn toàn bẫy kinh điển của `var` trong JS cũ.
- **Function & Constructor Tear-offs**: Thay vì bọc một lambda thừa thãi như `items.map((x) => User.fromJson(x))`, Dart cho phép trích xuất trực tiếp tham chiếu phương thức hoặc constructor (`items.map(User.fromJson)` hoặc `ids.map(Node.new)`). Tear-off còn giữ nguyên quy tắc đẳng thức: hai tear-off từ cùng một hàm top-level hoặc static method luôn bằng nhau (`==`).
- **Reified Generics**: Khác với Java (sử dụng *type erasure* ở thời gian chạy), **Generics trong Dart được reify hoàn toàn ở runtime**. Một đối tượng `List<String>` thực sự lưu trữ tham số kiểu `String` bên trong metadata của nó, do đó biểu thức `list is List<String>` hoạt động chính xác ở runtime và có thể kiểm tra kiểu sâu trong pattern matching.

Một điểm cần lưu ý ở cấp độ thiết kế kiểu là **covariant generics**: trong Dart, `List<Cat>` là kiểu con của `List<Animal>`. Điều này giúp mã nguồn ngắn gọn hơn so với wildcard `List<? extends Animal>` của Java, nhưng đánh đổi bằng việc Dart phải chèn các bước kiểm tra kiểu ở runtime (*covariant parameter checks*) khi gọi các phương thức nhận `T` ở vị trí tham số (ví dụ `list.add(dog)` trên một biến có kiểu tĩnh `List<Animal>` trỏ tới `List<Cat>` sẽ ném `TypeError` ở runtime). Nắm rõ điểm đánh đổi này giúp lập trình viên hiểu chính xác nơi trình biên dịch AOT có thể loại bỏ check và nơi cần `Iterable<T>` bất biến để giữ tốc độ cao nhất.
