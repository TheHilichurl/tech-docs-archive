# Chương 0: Cẩm nang Cú pháp Thực tế Dart 3 — Từ Số 0 đến Tự viết Chương trình

Nếu bạn mới học lập trình hoặc đang chuyển từ Python, JavaScript, Java hay C# sang **Dart 3**, chương này giúp bạn hiểu **từng từ khóa, dấu câu làm nhiệm vụ gì** và **tự gõ, chạy được chương trình hoàn chỉnh ngay lập tức** trước khi bước vào Chương 1–6.

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Mọi chương trình Dart bắt đầu chạy từ hàm `main()` trong một tệp `.dart` (ví dụ `hello.dart`). Chỉ cần cài Dart SDK (hoặc Flutter SDK, vốn đã kèm sẵn Dart), bạn có thể chạy thẳng tệp mã nguồn bằng terminal:

```bash
dart --version                    # Kiểm tra phiên bản Dart (3.x)
dart run hello.dart               # Chạy trực tiếp một tệp Dart
dart create my_cli_app            # Tạo dự án CLI nhiều tệp
dart compile exe hello.dart -o hi # Đóng gói thành file thực thi độc lập
```

Tạo tệp `hello.dart` với nội dung sau rồi chạy `dart run hello.dart`:

```dart
import 'dart:io';

/// Hàm main là điểm bắt đầu của chương trình.
void main() {
  // Comment 1 dòng: bỏ qua phần chữ sau dấu //
  /* Comment nhiều dòng:
     dùng cho giải thích dài hoặc tạm tắt nhiều lệnh */
  const language = 'Dart 3';
  print('Chào mừng bạn đến với $language!');

  stdout.write('Nhập tên của bạn: ');
  final String rawInput = stdin.readLineSync() ?? '';
  final String name = rawInput.trim().isEmpty ? 'Bạn mới' : rawInput.trim();

  print('Xin chào, $name! Tên của bạn dài ${name.length} ký tự.');
}
```

Giải thích từng thành phần quan trọng:

- `import 'dart:io';`: Nạp thư viện chuẩn `dart:io` để dùng `stdin` và `stdout`. Mỗi câu lệnh đơn trong Dart **bắt buộc kết thúc bằng dấu `;`**.
- `void main() { ... }`: Điểm khởi chạy chương trình. `void` nghĩa là hàm không trả giá trị về nơi gọi; `{ ... }` bọc khối lệnh bên trong.
- `'...'` và `"..."`: Dart nhận cả hai cho chuỗi ký tự, nhưng quy ước chuẩn ưu tiên nháy đơn `'...'`.
- `//`, `/* ... */`, `///`: Ghi chú 1 dòng, nhiều dòng và *doc comment* tạo tài liệu cho hàm/lớp.
- `print(...)` vs `stdout.write(...)`: `print` tự xuống dòng sau khi in; `stdout.write` giữ nguyên con trỏ để người dùng gõ ngay cạnh lời nhắc.
- `stdin.readLineSync() ?? ''`: Đọc một dòng từ bàn phím; toán tử `?? ''` thay thế bằng chuỗi rỗng nếu kết quả là `null`.
- Nội suy chuỗi: Viết `$language` để nhúng biến trực tiếp vào chuỗi, hoặc `${name.length}` cho biểu thức phức tạp hơn.

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Dart có **kiểu tĩnh an toàn (*statically typed*)**: mỗi biến đều có kiểu cố định lúc biên dịch nhưng có thể tự suy luận kiểu để viết gọn.

- **Khai báo biến & hằng số**:
  - `var`: Tạo biến đổi được giá trị; Dart tự suy ra kiểu từ giá trị đầu (`var age = 20;` chốt kiểu `int`). Tránh viết `var x;` bỏ trống vì `x` sẽ rơi về `dynamic`, làm mất kiểm tra lỗi tĩnh.
  - Khai báo kiểu tường minh (`int`, `double`, `bool`, `String`): Dùng khi muốn ghi rõ kiểu ngay từ đầu.
  - `final`: Chỉ **gán giá trị một lần lúc chương trình chạy** (ví dụ dữ liệu nhập vào), sau đó không thể gán lại. Hãy ưu tiên `final` theo mặc định.
  - `const`: Hằng số cố định **biết trước hoàn toàn lúc biên dịch** (như số π, giới hạn cố định).
  - `late`: Hứa với Dart rằng biến sẽ được gán trước lần đọc đầu tiên.
- **Kiểu dữ liệu nền tảng**: `int` (số nguyên, hỗ trợ `1_000_000`), `double` (số thực `3.14`), `num` (chung cho `int` và `double`), `bool` (`true`/`false`), và `String` (dùng `'''...'''` cho nhiều dòng).
- **Null Safety (`?`, `?.`, `??`)**: Mặc định biến trong Dart 3 **không được chứa `null`**. Muốn cho phép rỗng, thêm `?` sau kiểu (như `String?`). Dùng `?.` để truy cập an toàn và `??` để đặt giá trị dự phòng.
- **Chuyển đổi kiểu**: Dùng `int.tryParse(...)` / `double.tryParse(...)` để đổi chữ sang số an toàn (trả `null` nếu lỗi thay vì sập); dùng `.toString()`, `.toStringAsFixed(2)`, `.toDouble()`, `.toInt()` cho các chuyển đổi còn lại.

```dart
void main() {
  // 1. Khai báo biến và hằng số
  var score = 85; // Dart tự suy luận kiểu int
  score = 92; // Đổi giá trị bình thường

  final int currentYear = 2026; // Chỉ gán 1 lần lúc chạy
  const int maxRetries = 3; // Hằng số cố định từ lúc biên dịch

  late String statusLabel; // Hứa sẽ gán giá trị trước khi đọc
  statusLabel = score >= 50 ? 'Đạt chuẩn' : 'Cần ôn lại';

  // 2. Các kiểu dữ liệu nền tảng
  int activeUsers = 1_250;
  double vatRate = 0.08;
  bool isPublished = true;
  String summary = '''
Năm: $currentYear
Trạng thái: $statusLabel''';

  // 3. Null Safety với dấu ?, ?. và ??
  String? nickname = activeUsers > 5_000 ? 'Bạc' : null;
  final int nickLen = nickname?.length ?? 0;
  final String displayName = nickname ?? 'Khách chưa đặt tên';

  // 4. Chuyển đổi kiểu (String <-> Số)
  const rawPrice = '149.75';
  const brokenNumber = '12abc';
  final double? price = double.tryParse(rawPrice); // 149.75
  final int fallbackCount = int.tryParse(brokenNumber) ?? maxRetries; // 3
  final int roundedPrice = (price ?? 0).round(); // 150

  print('Users: $activeUsers | VAT: ${(vatRate * 100).toStringAsFixed(0)}%');
  print('Published: $isPublished | Display: $displayName (len=$nickLen)');
  print('Price: $price -> Rounded: $roundedPrice | Retries: $fallbackCount');
  print(summary);
}
```

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

Dart dùng bộ toán tử quen thuộc họ C, với hai lưu ý quan trọng cho người mới:

- **Số học**: `+`, `-`, `*`, `%` (chia dư). Đặc biệt, **phép chia `/` luôn trả về `double`** (`5 / 2 == 2.5`); muốn chia lấy phần nguyên như C/Java hãy dùng `~/` (`5 ~/ 2 == 2`).
- **So sánh & Logic**: `==`, `!=`, `<`, `>`, `<=`, `>=`, cùng `&&` (VÀ), `||` (HOẶC), `!` (PHỦ ĐỊNH). Điều kiện trong `if` và `while` **bắt buộc phải có kiểu `bool`** (không thể viết `if (count)` với một số nguyên).
- **Gán & Rút gọn**: `=`, `+=`, `-=`, `*=`, `++`, `--`, ba ngôi `đk ? a : b`, và `??=` (chỉ gán nếu biến đang bằng `null`).
- **Rẽ nhánh `if / else` & `switch`**: Dùng `if / else if / else` cho điều kiện kết hợp nhiều biến; dùng `switch` khi phân nhánh theo một giá trị duy nhất. Trong Dart 3, `switch` không tự trôi nhánh nếu quên `break`, và biểu thức `switch` dùng mũi tên `=>` kèm `||` hoặc `_` (mặc định) rất gọn.
- **Chọn vòng lặp đúng mục đích**:
  - `for (final item in list)`: **Ưu tiên hàng đầu** khi duyệt từng phần tử mà không cần chỉ số.
  - `for (var i = 0; i < n; i++)`: Dùng khi cần chỉ số `i` hoặc bước nhảy tùy chỉnh (`i += 2`).
  - `while` / `do-while`: Dùng khi chưa biết trước số lần lặp (`do-while` luôn chạy ít nhất 1 lần). Dùng `break` để thoát vòng lặp và `continue` để nhảy qua lượt tiếp theo.

```dart
void main() {
  // 1. Chia thực (/) vs chia nguyên (~/) và ??=
  const totalTasks = 17;
  const perBatch = 5;
  print('Chia thực: ${totalTasks / perBatch}'); // 3.4
  print('Số lô đầy: ${totalTasks ~/ perBatch}, dư: ${totalTasks % perBatch}');

  String? deployEnv = totalTasks > 100 ? 'production' : null;
  deployEnv ??= 'staging'; // Gán 'staging' vì deployEnv đang null
  print('Môi trường chạy: $deployEnv');

  // 2. Rẽ nhánh if / else if / else
  const cpuLoad = 78;
  if (cpuLoad >= 90) {
    print('Cảnh báo: CPU quá tải');
  } else if (cpuLoad >= 70) {
    print('Lưu ý: CPU đang ở mức cao');
  } else {
    print('Hệ thống ổn định');
  }

  // 3. Biểu thức switch của Dart 3: kiểm tra khoảng giá trị & trả về kết quả
  const httpCode = 404;
  final String message = switch (httpCode) {
    >= 200 && < 300 => 'Thành công',
    401 || 403 => 'Từ chối truy cập',
    404 => 'Không tìm thấy đường dẫn',
    _ => 'Mã trạng thái khác ($httpCode)',
  };
  print('HTTP $httpCode -> $message');

  // 4. Vòng lặp for theo chỉ số, continue và break
  const steps = ['lint', 'skip-e2e', 'build', 'abort'];
  for (var i = 0; i < steps.length; i++) {
    if (steps[i] == 'skip-e2e') continue; // Bỏ qua bước này
    if (steps[i] == 'abort') break; // Dừng vòng lặp
    print('Bước ${i + 1}: ${steps[i]}');
  }

  // 5. Vòng lặp for-in và while
  for (final tag in ['v1', 'v2']) {
    print('Phiên bản: $tag');
  }

  var attempt = 0;
  while (attempt < 2) {
    attempt++;
    print('Thử kết nối lần $attempt');
  }
}
```

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hàm gom nhóm lệnh thành khối tái sử dụng theo cú pháp `[KiểuTrảVề] tênHàm([ThamSố]) { ... }` (hoặc `=> biểu_thức;` cho hàm 1 dòng). Tên hàm theo chuẩn viết bằng *camelCase* (ví dụ `computeStats`). Dart có ba kiểu tham số rõ ràng:

1. **Vị trí bắt buộc**: `(int a, int b)` — truyền đủ và đúng thứ tự.
2. **Vị trí tùy chọn**: `[String level = 'INFO']` — có thể bỏ qua để dùng giá trị mặc định.
3. **Tham số đặt tên (*named parameters*)**: `{required String host, int port = 443}` — gọi rõ tên tham số (`host: '...'`), không phụ thuộc thứ tự; thêm `required` cho tham số bắt buộc.

Dart 3 còn cho phép hàm trả về nhiều giá trị qua **Record** (như `({int count, double avg})`) và truyền **hàm ẩn danh (lambda / closure)** `(x) => x * 2` trực tiếp vào `.where(...)`, `.map(...)`.

```dart
// 1. Hàm một biểu thức với mũi tên =>
double toFahrenheit(double celsius) => celsius * 9 / 5 + 32;

// 2. Tham số vị trí tùy chọn [...]
String makeLog(String text, [String level = 'INFO']) {
  return '[$level] $text';
}

// 3. Tham số đặt tên {...} kết hợp required và giá trị mặc định
String buildEndpoint({
  required String host,
  int port = 443,
  bool tls = true,
}) {
  final scheme = tls ? 'https' : 'http';
  return '$scheme://$host:$port';
}

// 4. Trả về nhiều giá trị đặt tên bằng Record
({int count, double avg}) computeStats(List<int> numbers) {
  if (numbers.isEmpty) return (count: 0, avg: 0.0);
  var sum = 0;
  for (final n in numbers) {
    sum += n;
  }
  return (count: numbers.length, avg: sum / numbers.length);
}

void main() {
  print('30°C = ${toFahrenheit(30)}°F');
  print(makeLog('Máy chủ đã sẵn sàng'));
  print(makeLog('Không tìm thấy cấu hình', 'WARN'));

  print(buildEndpoint(host: 'api.myapp.vn'));
  print(buildEndpoint(host: 'localhost', port: 8080, tls: false));

  final scores = [55, 72, 88, 91, 64];
  final summary = computeStats(scores);
  print('Tổng bài: ${summary.count}, Trung bình: ${summary.avg.toStringAsFixed(1)}');

  // 5. Lambda & Closure: hàm ẩn danh bắt biến minPass từ bên ngoài
  const minPass = 70;
  final passed = scores.where((s) => s >= minPass).map((s) => '$s điểm').toList();
  print('Danh sách đạt (>= $minPass): $passed');
}
```

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Bốn cấu trúc dữ liệu thường dùng và các thao tác chuỗi cốt lõi trong Dart:

- **`List<T>` (Danh sách có thứ tự)**: Chỉ số từ `0`. Đọc qua `list[0]`, `.first`, `.last`, `.length`, `.contains('A')`; sửa/thêm/xóa bằng `.add(...)`, `.insert(0, ...)`, `list[1] = ...`, `.remove(...)`, `.removeAt(0)`; nối danh sách bằng `[...a, ...b]`.
- **`Map<K, V>` (Từ điển khóa → giá trị)**: Đọc `ages['Chi']` trả về kiểu nullable `int?` vì khóa có thể vắng mặt. Ghi `ages['Chi'] = 22`, xóa `ages.remove('An')`, duyệt qua `ages.entries`.
- **`Set<T>` (Tập hợp không trùng lặp)**: Loại trùng tự động. Lưu ý `{}` là `Map` rỗng, còn `Set` rỗng phải viết `<String>{}`.
- **`Record` (Bộ giá trị cố định)**: Gọn nhẹ như *tuple*: truy cập dạng vị trí `('Hà Nội', 21.0)` bằng `.$1`, `.$2` (hoặc giải nén `final (city, lat) = ...`), hay đặt tên `(city: 'Hà Nội', temp: 29.5)`.
- **Xử lý `String`**: Chuỗi là bất biến nên các hàm trả về chuỗi mới: `.trim()`, `.toLowerCase()`, `.toUpperCase()`, `.split(',')`, `list.join(' | ')`, `.contains()`, `.startsWith()`/`.endsWith()`, `.replaceAll()`, `.substring()`, `.padLeft(2, '0')`.

```dart
void main() {
  // 1. CRUD trên List
  final menu = <String>['Phở', 'Bún bò'];
  menu.add('Cơm tấm');
  menu.insert(1, 'Bánh mì');
  menu[0] = 'Phở bò';
  menu.remove('Bún bò');
  print('Thực đơn (${menu.length} món): ${menu.join(' | ')}');

  // 2. CRUD trên Map
  final stock = <String, int>{'táo': 10, 'cam': 4};
  stock['xoài'] = 7; // Thêm khóa mới
  stock['cam'] = (stock['cam'] ?? 0) + 6; // Cộng thêm số lượng
  stock.remove('táo'); // Xóa khóa
  for (final e in stock.entries) {
    print('Kho [${e.key}]: ${e.value} kg');
  }

  // 3. Set loại trùng lặp
  final skills = <String>{'dart', 'sql', 'dart'};
  skills.add('git');
  print('Kỹ năng: $skills | Biết sql? ${skills.contains('sql')}');

  // 4. Record: đóng gói và giải nén nhanh
  final (city, tempC) = ('Đà Nẵng', 29.5);
  print('Thời tiết $city hiện tại: $tempC°C');

  // 5. Chuẩn hóa chuỗi CSV
  const rawEmails = '  An@Mail.com , binh@mail.com , CHI@MAIL.COM  ';
  final cleaned = rawEmails
      .trim()
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .toList();
  print('Email sạch: $cleaned | Đầu tiên là an@? ${cleaned.first.startsWith('an@')}');
}
```

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

- **`class` & Quy tắc `_` (library-private)**: Dart cho phép gán thẳng tham số constructor vào trường (`Product(this.name, this.price);`). Đặc biệt, Dart **không có từ khóa `public`/`private`**: mọi tên bắt đầu bằng dấu gạch dưới `_` (như `_balance`) sẽ ẩn khỏi các tệp `.dart` khác nhưng vẫn dùng được trong cùng tệp.
- **`import`**: Nạp thư viện chuẩn (`import 'dart:math' as math;`), tệp nội bộ (`import 'models/user.dart';`), hoặc gói ngoài (`import 'package:http/http.dart' as http;`).
- **`try / on / catch / finally` & `throw`**: Bọc đoạn mã có thể lỗi trong `try`, dùng `on TênLỗi catch (e)` để bắt đúng loại ngoại lệ (`FormatException`, `ArgumentError`) và `finally` để luôn chạy bước dọn dẹp sau cùng. Tự báo lỗi bằng `throw ArgumentError('...')`; còn khi kiểm tra nhập liệu thông thường, ưu tiên `tryParse` (trả `null`).

```dart
import 'dart:math' as math;

class Circle {
  // Tiền tố _ giúp _radius ẩn khỏi các tệp .dart khác
  double _radius;

  Circle(double radius) : _radius = radius {
    if (radius <= 0) throw ArgumentError('Bán kính phải lớn hơn 0');
  }

  double get area => math.pi * _radius * _radius;

  void scale(double factor) {
    if (factor <= 0) throw ArgumentError('Hệ số phóng phải dương');
    _radius *= factor;
  }
}

void main() {
  for (final raw in ['5', '-2', 'abc']) {
    try {
      final r = double.parse(raw);
      final c = Circle(r);
      c.scale(2);
      print('"$raw" -> Diện tích mới: ${c.area.toStringAsFixed(2)}');
    } on FormatException catch (e) {
      print('"$raw" -> Sai định dạng số: ${e.message}');
    } on ArgumentError catch (e) {
      print('"$raw" -> Giá trị không hợp lệ: ${e.message}');
    } finally {
      print('  -> Hoàn tất kiểm tra "$raw"');
    }
  }
}
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Nhầm `{}` là `Set` rỗng**: Trong Dart, `{}` được hiểu là `Map` rỗng. Muốn tạo `Set` rỗng, hãy viết `<String>{}` hoặc `Set<String>()`.
2. **Quên phép chia `/` luôn ra số thập phân**: `10 / 4` cho kết quả `2.5` (kiểu `double`), nên không thể gán trực tiếp cho biến `int`. Muốn chia lấy phần nguyên, dùng `10 ~/ 4` (ra `2`).
3. **Lạm dụng dấu `!` để ép bỏ `null`**: Viết `userInput!` sẽ làm chương trình văng lỗi và dừng đột ngột ngay khi giá trị đó là `null`. Hãy ưu tiên `??`, `?.` hoặc kiểm tra `if (x != null)` — bên trong nhánh `if`, Dart tự hiểu `x` không còn `null` nữa.
4. **Khai báo `var x;` không khởi tạo**: Làm `x` mang kiểu `dynamic` và tắt toàn bộ kiểm tra lỗi tĩnh. Nếu chưa có giá trị ngay, hãy viết rõ kiểu như `int? x;` hoặc `late int x;`.
5. **Quên dấu `;` và quy tắc dấu `_`**: Mọi câu lệnh đơn cần `;` ở cuối, và dấu `_` chỉ ẩn biến/hàm với các tệp khác chứ các hàm cùng nằm trong một tệp vẫn thấy được `_` của nhau.
:::

### Bài tập tổng hợp hoàn chỉnh: Bộ phân tích chi tiêu từ dữ liệu CSV

Chương trình 42 dòng tự chạy dưới đây kết hợp toàn bộ kiến thức từ đầu chương (`class`, `const`/`final`/`var`, `List`, `Map`, `Record`, chuỗi, vòng lặp, hàm và `try/on/catch`) để đọc các dòng chi tiêu thô, lọc bỏ dòng sai định dạng hoặc số tiền âm, rồi xuất báo cáo tổng hợp theo danh mục:

```dart
class Expense {
  final String title, category;
  final double amount;
  Expense(this.title, this.category, this.amount) {
    if (amount <= 0) throw ArgumentError('Số tiền <= 0 ($title)');
  }
}

({int valid, double total, String top}) summarize(List<String> lines) {
  final byCat = <String, double>{};
  var valid = 0, total = 0.0;
  for (final line in lines) {
    try {
      final p = line.split(',').map((s) => s.trim()).toList();
      if (p.length != 3 || p[0].isEmpty) throw const FormatException('Thiếu cột');
      final item = Expense(p[0], p[1], double.parse(p[2]));
      valid++;
      total += item.amount;
      byCat[item.category] = (byCat[item.category] ?? 0) + item.amount;
    } on FormatException catch (e) {
      print('[Bỏ qua] "$line" -> ${e.message}');
    } on ArgumentError catch (e) {
      print('[Bỏ qua] "$line" -> ${e.message}');
    }
  }
  var top = 'Không có';
  for (final e in byCat.entries) {
    print('  • ${e.key.padRight(10)}: ${e.value.toStringAsFixed(0)} VND');
    if (e.value > (byCat[top] ?? -1)) top = e.key;
  }
  return (valid: valid, total: total, top: top);
}

void main() {
  const rows = [
    'Cà phê, Ăn uống, 45000', 'Xe buýt, Đi lại, 15000', 'Bún chả, Ăn uống, 60000',
    'Dòng lỗi, Thiếu cột', 'Hoàn sai, Khác, -10000',
  ];
  print('=== BÁO CÁO CHI TIÊU ===');
  final s = summarize(rows);
  print('Hợp lệ: ${s.valid}/${rows.length} | Tổng: ${s.total.toStringAsFixed(0)} VND | Cao nhất: ${s.top}');
}
```

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Tra nhanh cú pháp chuẩn **Dart 3** ở cột giữa cùng quy tắc Null Safety, kiểu tĩnh và các bẫy hay gặp ở cột phải.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi tạo, chạy & biên dịch (CLI) | `dart create app && cd app && dart run` · `dart compile exe app.dart -o app` | Tạo dự án CLI chuẩn bằng `dart create`, chạy trực tiếp với `dart run` hoặc đóng gói thành tệp thực thi gốc (`exe`). |
| Chú thích mã nguồn (Comment) | `// 1 dòng` · `/* nhiều dòng */` · `/// Doc comment` | Dùng `///` trước lớp/hàm để công cụ `dart doc` sinh tài liệu và hiện gợi ý trong IDE. |
| Nhập thư viện & gói ngoài (`import`) | `import 'dart:io';` · `import 'dart:math' as math;` · `import 'package:http/http.dart' as http;` | Nạp thư viện chuẩn (`dart:*`), tệp nội bộ hoặc gói từ `pubspec.yaml` (`package:*`); `as` đặt tên gọi tránh xung đột. |
| Tạo biến (`var`, `final`, `late`) | `var a = 1; final b = compute(); late String cfg;` | Ưu tiên `final` (gán 1 lần lúc chạy); tránh viết `var x;` bỏ trống vì `x` sẽ biến thành `dynamic`. |
| Khai báo hằng số (`const`) | `const double pi = 3.14159;` · `const items = [1, 2];` | Hằng số cố định biết trước hoàn toàn lúc biên dịch; giúp trình biên dịch dùng chung một bản thể trong bộ nhớ. |
| Kiểu cơ bản, Chia nguyên & Ép kiểu | `final n = int.tryParse(txt) ?? 0;` · `final q = 17 ~/ 5;` · `x.toDouble()` | `/` luôn trả về `double` (`17 / 5 == 3.4`), dùng `~/` để chia lấy phần nguyên; `tryParse` trả `null` nếu sai định dạng. |
| An toàn `null` (Null Safety) | `String? tag; final v = tag ?? 'none';` · `tag ??= 'default';` · `tag?.trim()` | Biến mặc định không thể chứa `null`; gắn `?` khi cho phép rỗng; tránh `!` nếu chưa kiểm tra khác `null`. |
| Xuất màn hình & Nội suy chuỗi | `print('Chào $name (${name.length} ký tự)');` · `stdout.write('Nhập: ');` | Ưu tiên nháy đơn `'...'`; dùng `$tenBien` hoặc `${bieu_thuc}` để nhúng giá trị trực tiếp vào chuỗi. |
| Đọc dữ liệu bàn phím (`stdin`) | `final line = (stdin.readLineSync() ?? '').trim();` | Cần `import 'dart:io';`; đọc đồng bộ 1 dòng văn bản và dùng `?? ''` để chuyển an toàn từ `String?`. |
| Rẽ nhánh điều kiện (`if / else`) | `if (ok) { ... } else if (b) { ... } else { ... }` · `if (x case int n when n > 0) { }` | Điều kiện bắt buộc mang kiểu `bool`; Dart 3 hỗ trợ `if-case` để vừa khớp mẫu vừa giải nén biến. |
| Biểu thức `switch` & Pattern Matching | `final s = switch (code) { >= 200 && < 300 => 'OK', 401 \|\| 403 => 'Cấm', _ => 'Khác' };` | Không cần `break` và không tự trôi nhánh; biểu thức `switch` bắt buộc phủ đủ mọi trường hợp (dùng `_` mặc định). |
| Vòng lặp `for` & `for-in` | `for (final item in list) { ... }` · `for (var i = 0; i < n; i++) { ... }` | Ưu tiên `for-in` khi không cần chỉ số; cũng viết được `[for (var x in a) x * 2]` lồng thẳng trong tập hợp. |
| Vòng lặp `while` / `do-while` | `while (ok) { ... if (skip) continue; if (stop) break; }` · `do { ... } while (cond);` | Dùng khi chưa biết trước số lần lặp; `do-while` bảo đảm thân vòng lặp chạy ít nhất một lần. |
| Định nghĩa hàm & Tham số đặt tên | `void open({required String url, int port = 80}) { ... }` · `int add(int a, int b) => a + b;` | `{...}` tạo tham số đặt tên (gắn `required` nếu bắt buộc); `[...]` tạo tham số vị trí tùy chọn; `=>` cho hàm 1 biểu thức. |
| Hàm ẩn danh (`Lambda` / `Closure`) | `nums.where((x) => x > 0).map((x) => x * 2).toList()` | `.where`/`.map` trả về `Iterable` lười; gọi `.toList()` khi cần thu về danh sách cụ thể ngay. |
| Lớp (`class`), Đóng gói (`_`) & `Record` | `class User { final String name; int _age; User(this.name, this._age); }` · `final (a, b) = (1, 'ok');` | Tiền tố `_` ẩn thành phần khỏi các tệp `.dart` khác; `Record` trả về nhiều giá trị gọn không cần tạo `class`. |
| Kiểu liệt kê (`enum`) & Lớp đóng (`sealed`) | `enum Role { admin, user }` · `sealed class Result {}` · `abstract interface class Repo { void save(); }` | `sealed class` giúp `switch` kiểm tra đủ nhánh lúc biên dịch; `interface class` chỉ cho `implements`, không cho `extends`. |
| Cấu trúc dữ liệu: `List` & `Set` | `final a = <int>[1, 2]..add(3);` · `final s = <String>{'dart', 'sql'};` | Toán tử `..` gọi nối tiếp nhiều hàm trên cùng đối tượng; `{}` là `Map` rỗng, `Set` rỗng phải viết `<T>{}`. |
| Cấu trúc dữ liệu: `Map` (Từ điển) | `final m = <String, int>{'a': 1}; m['b'] = (m['b'] ?? 0) + 1; m.remove('a');` | Tra cứu `m[key]` trả về `V?` vì khóa có thể vắng; hỗ trợ `[...a, ...b]` trải phần tử cho cả `List`, `Set`, `Map`. |
| Xử lý lỗi (`try / on / catch / finally`) | `try { ... } on FormatException catch (e) { ... } finally { ... }` · `throw ArgumentError('...');` | Dùng `on TênLỗi` bắt chọn lọc đúng ngoại lệ dự đoán được; `finally` luôn chạy sau cùng để dọn dẹp tài nguyên. |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã quen tay với toàn bộ cú pháp trong Chương 0, bạn đã sẵn sàng bước vào phần kiến thức chuyên sâu của cuốn tài liệu:
- **Chương 1–2 (`01` & `02`)**: Mở rộng cách dùng `final`/`const`/`late`, viết câu lệnh `if`/`for` lồng trực tiếp bên trong `List`/`Map`, làm chủ *Pattern Matching* nâng cao với `sealed class`, `Record` và các bộ điều chỉnh lớp (*Class Modifiers*).
- **Chương 3 (`03`)**: Phân biệt rạch ròi giữa `Error` và `Exception`, thiết kế kiểu `Result` thay thế ngoại lệ, tổ chức gói/module lớn và dùng thành thạo công cụ `dart analyze`, `dart test`, `dart compile`.
- **Chương 4–6 (`04`–`06`)**: Giải thích cơ chế phía sau những gì bạn vừa viết — cách Dart chạy nhanh nhờ vừa có Hot Reload vừa biên dịch ra mã máy, xử lý tác vụ bất đồng bộ và đa luồng không xung đột bằng *Isolates*, gọi thư viện C qua FFI, cùng phân tích thẳng thắn ưu/nhược điểm của Dart 3.
:::
