# Chương 0: Cẩm nang Cú pháp Thực tế Java, Kotlin & Scala (JVM) — Từ Số 0 đến Tự viết Chương trình

Nếu bạn mới học lập trình hoặc chuyển từ ngôn ngữ khác (Python, C, JavaScript) sang hệ sinh thái JVM, đây là điểm xuất phát thực chiến dành cho bạn. Trên cùng nền tảng **Java Virtual Machine (JVM)**, ba ngôn ngữ **Java (21–25)**, **Kotlin (2.x)** và **Scala 3** có thể gọi thư viện của nhau trực tiếp: Java tường minh và chuẩn mực; Kotlin gọn gàng, an toàn `null`; Scala 3 cô đọng theo phong cách hàm và thụt lề. Chương 0 tập trung giúp bạn hiểu rõ từng từ khóa, ký hiệu và tự viết được chương trình chạy ngay trước khi bước vào phần nội tại ở Chương 1–6.

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Mọi chương trình đều cần điểm khởi đầu để máy biết chạy từ đâu, kèm ghi chú (comment), đọc dữ liệu nhập vào (Input) và in kết quả (Output).

**Java (21–25)**: Mã nguồn đặt trong `class` và bắt đầu từ `main`. Lưu thành `Main.java` rồi chạy thẳng bằng `java Main.java` (hoặc biên dịch bằng `javac Main.java` rồi chạy `java Main`). Java 25 còn hỗ trợ file rút gọn chỉ cần `void main()`, nhưng dạng `public class Main` dưới đây chạy ổn định trên mọi bản Java 21–25:

```java
// Comment 1 dòng: trình biên dịch bỏ qua dòng này

/*
 * Comment nhiều dòng:
 * dùng giải thích logic dài hoặc tạm khóa mã nguồn.
 */
import java.util.Scanner; // Nạp công cụ đọc dữ liệu từ bàn phím

public class Main { // Tên class public bắt buộc trùng tên file Main.java
    public static void main(String[] args) { // Điểm khởi đầu chương trình
        Scanner scanner = new Scanner(System.in); // Gắn Scanner với bàn phím

        System.out.print("Nhập tên của bạn: "); // In KHÔNG xuống dòng
        String name = scanner.nextLine();        // Đọc cả dòng chữ người dùng nhập

        System.out.print("Nhập tuổi của bạn: ");
        int age = Integer.parseInt(scanner.nextLine().trim()); // Đọc chữ rồi đổi sang số

        // printf định dạng: %s = chuỗi, %d = số nguyên, %n = xuống dòng
        System.out.printf("Xin chào %s! Năm sau bạn sẽ %d tuổi.%n", name, age + 1);
        scanner.close(); // Đóng scanner khi dùng xong
    }
}
```

Ý nghĩa từng ký hiệu trong chương trình Java trên:
- `import ...;` mượn lớp có sẵn từ thư viện chuẩn.
- `public` mở quyền truy cập để JVM từ bên ngoài gọi vào được.
- `class Main` tạo khung chứa mã nguồn tên `Main`.
- `static` cho phép chạy `main` trực tiếp mà chưa cần tạo đối tượng từ `Main`.
- `void` báo hiệu hàm chỉ thực thi lệnh, không trả giá trị về.
- `main(String[] args)` là điểm xuất phát chuẩn; `args` nhận tham số dòng lệnh nếu có.
- `{ ... }` bọc một khối lệnh; `;` bắt buộc kết thúc mỗi câu lệnh Java.

**Kotlin 2.x**: Không cần bọc `class`, không cần `;`, dùng `readln()` để đọc bàn phím và `$` để chèn biến vào chuỗi. Lưu thành `Main.kt`, biên dịch bằng `kotlinc Main.kt -include-runtime -d Main.jar` rồi chạy bằng `java -jar Main.jar`:

```kotlin
// File: Main.kt — gọn nhẹ, không cần class hay dấu ';'
fun main() {
    print("Nhập tên của bạn: ")
    val name = readln() // Đọc 1 dòng từ bàn phím

    print("Nhập tuổi của bạn: ")
    val age = readln().trim().toInt() // Cắt khoảng trắng rồi đổi sang số nguyên

    println("Xin chào $name! Năm sau bạn sẽ ${age + 1} tuổi.") // Chèn biến bằng '$'
}
```

**Scala 3**: Dùng `@main def` đánh dấu điểm khởi chạy và thụt lề thay `{ }`. Lưu thành `Main.scala` và chạy bằng `scala run Main.scala` (hoặc `scalac Main.scala` rồi `scala hello`):

```scala
// File: Main.scala — dùng @main và thụt lề thay cho ngoặc nhọn
import scala.io.StdIn.readLine

@main def hello(): Unit =
  print("Nhập tên của bạn: ")
  val name = readLine()

  print("Nhập tuổi của bạn: ")
  val age = readLine().trim.toInt // Hàm không tham số không cần '()'

  println(s"Xin chào $name! Năm sau bạn sẽ ${age + 1} tuổi.") // Tiền tố s"..." chèn biến
```

Cả ba ngôn ngữ đều dùng `//` (comment 1 dòng) và `/* ... */` (comment nhiều dòng). Để chèn biến vào chuỗi, Kotlin viết `` `$name` `` hoặc `` `${age + 1}` ``, Scala 3 thêm tiền tố `s` thành `` `s"..."` ``, còn Java dùng phép nối `+` hoặc `printf`.

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Java, Kotlin và Scala đều là ngôn ngữ **kiểu tĩnh**: mỗi biến có kiểu rõ ràng lúc biên dịch để bắt lỗi sai kiểu trước khi chạy.

- **Biến thay đổi được vs Chỉ đọc (Hằng)**:
  - **Java**: Ghi kiểu ở đầu (`int age = 20;`) hoặc dùng `var` để tự suy luận (`var city = "Hà Nội";`). Thêm `final` để khóa không cho gán lại (`final double PI = 3.14;`).
  - **Kotlin & Scala 3**: Dùng `val` cho biến chỉ đọc (ưu tiên mặc định) và `var` khi cần gán lại. Có thể ghi rõ kiểu (`val age: Int = 20`) hoặc bỏ qua để tự suy luận (`val age = 20`).
- **Kiểu dữ liệu cơ bản**:
  - **Số nguyên**: `int` / `Int` (32-bit, đến ~2,1 tỷ) và `long` / `Long` (64-bit cho số lớn, thêm `L` như `100_000_000L`).
  - **Số thực**: `double` / `Double` (nên dùng cho số thập phân như `49.95`) và `float` / `Float` (thêm `f` như `3.14f`).
  - **Logic, Ký tự & Chuỗi**: `boolean` / `Boolean` (`true`/`false`), `char` / `Char` (1 ký tự trong nháy đơn `'A'`), `String` (chuỗi trong nháy kép `"JVM"`).
- **Xử lý giá trị rỗng (`null` / `Option`)**:
  - **Java**: Biến đối tượng có thể mang `null` (dễ sập `NullPointerException` nếu quên kiểm tra); dùng `Optional<String>` để bọc an toàn.
  - **Kotlin**: Chống lỗi rỗng ngay lúc viết code! `String` không bao giờ nhận `null`; muốn cho phép rỗng phải ghi `String?`, truy cập an toàn qua `?.` và lấy giá trị dự phòng bằng `?:` (ví dụ `nick?.length ?: 0`).
  - **Scala 3**: Tránh `null` bằng `Option[String]` gồm `Some("An")` hoặc `None`, kèm `.getOrElse("Khách")`.
- **Chuyển đổi kiểu tường minh**:
  - **Java**: Ép kiểu `(int) price` (cắt phần lẻ), đổi chuỗi sang số bằng `Integer.parseInt("42")` / `Double.parseDouble("3.14")`, đổi sang chuỗi bằng `String.valueOf(42)`.
  - **Kotlin**: Bắt buộc gọi `.toInt()`, `.toLong()`, `.toDouble()`, `.toString()`; đổi chuỗi an toàn bằng `"42".toIntOrNull()`.
  - **Scala 3**: Gọi `.toInt`, `.toDouble`, `.toString`; đổi chuỗi an toàn bằng `"42".toIntOption`.

```java
// File: VariablesDemo.java — Biến, hằng số, kiểu cơ bản, Optional và chuyển đổi kiểu
import java.util.Optional;

public class VariablesDemo {
    public static void main(String[] args) {
        int score = 85;                   // Số nguyên 32-bit
        long population = 100_000_000L;   // Số nguyên 64-bit, '_' giúp dễ đọc
        double price = 49.95;             // Số thực 64-bit
        boolean isActive = true;          // Giá trị đúng/sai
        char grade = 'A';                 // 1 ký tự đơn
        var message = "Học JVM";          // Tự suy luận kiểu String
        final double VAT_RATE = 0.1;      // Hằng số: gán lại lần 2 sẽ lỗi

        score = 90;                       // Hợp lệ vì 'score' không có 'final'
        double totalWithVat = price * (1 + VAT_RATE);

        String nickname = null;           // Có thể rỗng trong Java
        String display = Optional.ofNullable(nickname).orElse("Khách");

        int truncated = (int) totalWithVat;       // Cắt phần thập phân -> 54
        int parsed = Integer.parseInt("42");      // Chuỗi "42" -> số 42
        String textScore = String.valueOf(score); // Số 90 -> chuỗi "90"

        System.out.printf("%s | %s | giá=%d | chữ=%s%n", message, display, truncated, textScore);
        System.out.println("Dân số=" + population + ", Đạt=" + isActive + ", Hạng=" + grade + ", +8=" + (parsed + 8));
    }
}
```

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

- **Toán tử**:
  - **Số học**: `+`, `-`, `*`, `/`, `%` (chia lấy dư). Lưu ý: chia hai số nguyên luôn ra số nguyên (`7 / 2` bằng `3`), muốn ra `3.5` phải đổi một vế thành số thực (`7.0 / 2` hoặc `a.toDouble() / b`).
  - **So sánh & Logic**: `==`, `!=`, `<`, `>`, `<=`, `>=`, và `&&` (VÀ), `||` (HOẶC), `!` (PHỦ ĐỊNH). Với chuỗi, Kotlin và Scala dùng `==` để so sánh nội dung; riêng **Java phải dùng `s1.equals(s2)`**.
- **Rẽ nhánh `if / else` & Chọn nhiều nhánh (`switch` / `when` / `match`)**:
  - **Java**: `if (cond) { ... } else { ... }`, toán tử 3 ngôi `(score >= 50) ? "Đạt" : "Trượt"`. Java 21+ dùng `switch` mũi tên trả về trực tiếp: `String m = switch (code) { case 200, 201 -> "OK"; default -> "Khác"; };`.
  - **Kotlin**: `if / else` tự trả giá trị (`val s = if (score >= 50) "Đạt" else "Trượt"`), không cần `? :`. Dùng `when` thay `switch`, hỗ trợ khoảng `in 400..499`.
  - **Scala 3**: Viết `if score >= 50 then "Đạt" else "Trượt"`, và khớp mẫu `match` (`code match { case 200 | 201 => "OK"; case _ => "Khác" }`).
- **Vòng lặp & Cách chọn**:
  - Chọn **`for`** khi biết trước số lần hoặc duyệt danh sách: Java `for (int i = 0; i < 5; i++)` / `for (var x : list)`; Kotlin `for (i in 1..5)` (`0 until 5` bỏ số 5); Scala 3 `for i <- 1 to 5 do ...` (lọc thêm bằng `if i % 2 == 0`).
  - Chọn **`while`** khi lặp tới lúc thỏa điều kiện dừng (như đọc nhập liệu tới `"exit"`).
  - Java và Kotlin dùng `break` (thoát vòng lặp) và `continue` (sang lượt mới); Scala 3 ưu tiên lọc sẵn bằng `if` trong `for` hoặc `.filter(...)`.
  - Từ 3 nhánh theo giá trị hoặc khoảng trở lên, ưu tiên `switch` / `when` / `match` cho dễ đọc.

```kotlin
// File: FlowControl.kt — Toán tử, if/when và vòng lặp trong Kotlin 2.x
fun main() {
    val a = 7
    val b = 2
    println("Chia nguyên: ${a / b}, Chia thực: ${a.toDouble() / b}, Dư: ${a % b}")

    val score = 78
    val status = if (score >= 50) "Đạt" else "Chưa đạt" // if trả về giá trị
    println("Trạng thái: $status")

    val httpCode = 404
    val message = when (httpCode) { // Thay thế switch, không bị rơi nhánh
        200, 201 -> "Thành công"
        in 400..499 -> "Lỗi phía client ($httpCode)"
        in 500..599 -> "Lỗi máy chủ"
        else -> "Mã không xác định"
    }
    println(message)

    print("Tăng 1..5: ")
    for (i in 1..5) print("$i ")
    println()

    print("Lùi bước 2: ")
    for (i in 6 downTo 0 step 2) print("$i ")
    println()

    var attempt = 0
    while (attempt < 6) {
        attempt++
        if (attempt == 2) continue // Bỏ qua lượt 2
        if (attempt == 5) break    // Thoát hẳn tại 5
        print("Lượt=$attempt ")
    }
    println()
}
```

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hàm đóng gói một đoạn xử lý tái sử dụng được, nhận tham số đầu vào và trả kết quả.

- **Khai báo hàm & Giá trị trả về**:
  - **Java**: `static int add(int a, int b) { return a + b; }` (bắt buộc có `return`; dùng `void` nếu không trả gì).
  - **Kotlin**: `fun add(a: Int, b: Int): Int { return a + b }`, hoặc viết 1 dòng `fun add(a: Int, b: Int) = a + b`. Hàm không trả về dùng `Unit` (có thể bỏ qua).
  - **Scala 3**: `def add(a: Int, b: Int): Int = a + b`. Biểu thức cuối cùng trong khối tự động là giá trị trả về, không cần `return`.
- **Tham số mặc định & Truyền theo tên**:
  - **Kotlin & Scala 3** hỗ trợ đặt giá trị mặc định (`greeting: String = "Xin chào"`) và truyền theo tên (`greet(greeting = "Chào", name = "Lan")`).
  - **Java** không có tham số mặc định; phải viết nhiều hàm trùng tên khác số tham số (**method overloading**) rồi gọi chéo nhau.
- **Hàm ẩn danh (Lambda / Closure)**:
  - **Java**: `x -> x * 2` (thường truyền vào `.stream().map(x -> x * 2)`).
  - **Kotlin**: `{ x: Int -> x * 2 }`, rút gọn 1 tham số bằng `it` (như `nums.filter { it > 0 }`).
  - **Scala 3**: `x => x * 2` hoặc viết tắt bằng `_ * 2` (`nums.filter(_ > 0)`).

```scala
// File: FunctionsDemo.scala — Hàm, tham số mặc định, truyền theo tên và lambda
def calculateTotal(price: Double, quantity: Int): Double =
  price * quantity // Tự động trả về kết quả dòng cuối

def greetUser(name: String, greeting: String = "Xin chào"): Unit =
  println(s"$greeting, $name!") // Unit tương đương void trong Java

def applyTwice(x: Int, transform: Int => Int): Int =
  transform(transform(x)) // Nhận một hàm khác làm tham số

@main def runFunctions(): Unit =
  val total = calculateTotal(25.5, 3)
  println(f"Tổng tiền: $total%.2f") // 'f' định dạng 2 chữ số thập phân

  greetUser("Minh") // Dùng giá trị mặc định
  greetUser(greeting = "Chào buổi sáng", name = "Lan") // Đảo thứ tự nhờ gọi theo tên

  val r1 = applyTwice(10, n => n + 5) // (10 + 5) + 5 = 20
  val r2 = applyTwice(10, _ * 2)      // (10 * 2) * 2 = 40
  println(s"Kết quả lambda: $r1 và $r2")
```

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

- **Mảng (Array) & Danh sách (List)**:
  - Mảng cố định: Java `int[] a = {1, 2};`, Kotlin `arrayOf(1, 2)`.
  - Danh sách chỉ đọc: Java `List.of("A", "B")`, Kotlin `listOf("A", "B")`, Scala 3 `List("A", "B")` / `Vector("A", "B")` (mặc định bất biến).
  - Danh sách thêm/sửa/xóa (CRUD): Java `new ArrayList<>(...)` (`.add()`, `.get()`, `.set()`, `.remove()`), Kotlin `mutableListOf(...)`, Scala 3 `scala.collection.mutable.ListBuffer(...)`.
- **Từ điển (Map) & Tập không trùng (Set)**:
  - `Map`: Java `new HashMap<>()` (`.put()`, `.getOrDefault()`, `.remove()`), Kotlin `mutableMapOf("Bút" to 10)` (đọc/ghi qua `map["Bút"]`), Scala 3 `Map("Bút" -> 10)` (`.getOrElse("Bút", 0)`).
  - `Set`: Java `HashSet`, Kotlin `setOf`/`mutableSetOf`, Scala 3 `Set(...)` — tự lọc trùng và kiểm tra tồn tại nhanh.
- **Nhóm dữ liệu gọn (Record / Data Class / Case Class / Tuple)**:
  - Java: `record Task(int id, String title) {}` (tự sinh constructor, getter `t.id()`, `equals`, `toString`).
  - Kotlin: `data class Task(val id: Int, var title: String)` (có `.copy(...)`) và `Pair`/`Triple` hỗ trợ tách biến `val (x, y) = pair`.
  - Scala 3: `case class Task(id: Int, title: String)` và Tuple sẵn có `(200, "OK")`.
- **Xử lý chuỗi**: Cắt khoảng trắng `.trim()`, tách mảng `.split(",")`, ghép chuỗi (`String.join(", ", list)` trong Java, `.joinToString(", ")` trong Kotlin, `.mkString(", ")` trong Scala), tìm/sửa bằng `.contains(...)`, `.replace(...)`, `.substring(...)`.

```kotlin
// File: CollectionsDemo.kt — CRUD trên List, Map, Set, Data Class và Chuỗi
data class Task(val id: Int, var title: String)

fun main() {
    // 1. MutableList - Create, Read, Update, Delete (CRUD)
    val tasks = mutableListOf("Đọc tài liệu", "Viết code")
    tasks.add("Chạy kiểm thử")                             // Create / Add
    println("Đầu tiên: ${tasks[0]}")                       // Read theo chỉ số
    tasks[1] = "Viết code sạch"                            // Update
    tasks.remove("Đọc tài liệu")                           // Delete
    println("Danh sách: $tasks")

    // 2. MutableMap - CRUD theo Khóa -> Giá trị
    val stock = mutableMapOf("Bút" to 10, "Vở" to 5)
    stock["Thước"] = 8                                     // Create
    stock["Bút"] = (stock["Bút"] ?: 0) + 2                 // Update
    val bookCount = stock["Sách"] ?: 0                     // Read an toàn
    stock.remove("Vở")                                     // Delete
    println("Kho: $stock | Sách=$bookCount")

    // 3. MutableSet - Không chứa phần tử trùng
    val tags = mutableSetOf("jvm", "kotlin", "jvm")
    tags.add("java")
    println("Có 'kotlin'? ${"kotlin" in tags} | Tags: $tags")

    // 4. Data class & Pair (Tuple)
    val updated = Task(1, "Học Kotlin").copy(title = "Thành thạo Kotlin")
    val (code, status) = Pair(200, "OK")
    println("$updated | $code - $status")

    // 5. Chuỗi: trim, split, biến đổi, join và tìm kiếm
    val rawCsv = "  java , kotlin , scala  "
    val langs = rawCsv.trim().split(",").map { it.trim().uppercase() }
    val joined = langs.joinToString(" - ")
    println("Chứa 'KOTLIN'? ${joined.contains("KOTLIN")} | Kết quả: $joined")
}
```

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

- **Tổ chức mã (`package`, `import`, `class`/`object`)**: Khai báo `package com.myapp;` ở đầu file để phân nhóm theo thư mục và dùng `import` để nạp thư viện từ gói khác. Khi gom hàm tiện ích dùng chung, Java đặt từ khóa `static` trong `class`, còn Kotlin và Scala dùng `object TênKhối { ... }` để tạo thực thể duy nhất toàn cục.
- **Xử lý lỗi cơ bản (`try / catch / finally`)**: Bọc mã dễ lỗi (như chuyển chuỗi sang số, đọc file) trong `try { ... }` và đón lỗi tại `catch (LoạiLỗi e) { ... }` để chương trình không sập ngang; `finally` luôn chạy sau cùng nếu cần dọn dẹp tài nguyên. Lưu ý: Java bắt buộc xử lý các lỗi kiểm tra sẵn như `IOException`, trong khi Kotlin dùng gọn `runCatching { ... }.getOrElse { 0 }` và Scala 3 dùng `Try(...).getOrElse(0)` (`scala.util.Try`).

Chương trình **Java hoàn chỉnh 41 dòng** dưới đây tổng kết toàn bộ kiến thức ở trên để phân tích danh sách chi tiêu thô, bỏ qua dòng sai định dạng/số âm bằng `try/catch` và in báo cáo theo danh mục. Lưu thành `ExpenseReport.java` và chạy bằng `java ExpenseReport.java`:

```java
import java.util.*;

public class ExpenseReport {
    record Expense(String category, double amount) {} // Kiểu dữ liệu gọn cho một khoản chi

    static List<Expense> parseExpenses(List<String> rawLines) {
        var result = new ArrayList<Expense>();
        for (String line : rawLines) {
            String[] parts = line.split(",");
            if (parts.length != 2) {
                System.out.println("[Bỏ qua] Sai định dạng: " + line);
                continue;
            }
            try {
                String category = parts[0].trim();
                double amount = Double.parseDouble(parts[1].trim());
                if (amount <= 0) throw new IllegalArgumentException("Số tiền phải > 0");
                result.add(new Expense(category, amount));
            } catch (IllegalArgumentException e) {
                System.out.println("[Cảnh báo] Lỗi dòng '" + line + "': " + e.getMessage());
            }
        }
        return result;
    }

    public static void main(String[] args) {
        var raw = List.of("Ăn uống, 120000", "Di chuyển, 45000", "Ăn uống, abc", "Sách, -10", "Lỗi", "Sách, 185000");
        List<Expense> expenses = parseExpenses(raw);
        Map<String, Double> byCategory = new LinkedHashMap<>();
        double total = 0.0;
        for (Expense item : expenses) {
            byCategory.put(item.category(), byCategory.getOrDefault(item.category(), 0.0) + item.amount());
            total += item.amount();
        }
        System.out.println("=== BÁO CÁO CHI TIÊU ===");
        for (var entry : byCategory.entrySet()) {
            System.out.printf("- %-12s: %,10.0f VND%n", entry.getKey(), entry.getValue());
        }
        System.out.printf("Tổng (%d khoản hợp lệ): %,.0f VND%n", expenses.size(), total);
    }
}
```

Hàm `parseExpenses` tách từng dòng bằng dấu phẩy; dòng `"Lỗi"` bị bỏ qua ở kiểm tra độ dài, còn `"Ăn uống, abc"` và `"Sách, -10"` rơi vào `catch (IllegalArgumentException e)` (do `NumberFormatException` cũng thuộc `IllegalArgumentException`) nên chỉ báo cảnh báo rồi chạy tiếp. Các khoản hợp lệ được cộng dồn vào `LinkedHashMap` và in thành bảng ngay ngắn.

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Dùng `==` so sánh chuỗi trong Java**: Trong Java, `a == b` kiểm tra địa chỉ bộ nhớ chứ không kiểm tra nội dung chữ. **Khắc phục**: Dùng `a.equals(b)` hoặc `Objects.equals(a, b)` (còn Kotlin và Scala thì `==` so sánh nội dung sẵn).
2. **Chia hai số nguyên bị mất phần lẻ**: `5 / 2` trong cả ba ngôn ngữ đều ra `2`. **Khắc phục**: Đổi ít nhất một vế thành số thực (`5.0 / 2` hoặc `a.toDouble() / b`).
3. **Bẫy `nextInt()` với `nextLine()` trong Java `Scanner`**: Gọi `nextInt()` xong gọi `nextLine()` sẽ đọc nhầm dấu Enter sót lại thành chuỗi rỗng. **Khắc phục**: Luôn đọc bằng `scanner.nextLine()` rồi mới chuyển sang số qua `Integer.parseInt(...)`.
4. **Nhầm `val`/`final` là khóa luôn dữ liệu bên trong**: `val list = mutableListOf(1, 2)` chỉ cấm gán biến `list` sang danh sách khác, vẫn `.add(3)` được. **Khắc phục**: Dùng `List.of(...)` (Java), `listOf(...)` (Kotlin) hoặc `List(...)` (Scala) khi cần bất biến thực sự.
5. **Tên file Java không khớp tên `public class`**: Lưu `public class MyApp` vào file `myapp.java` sẽ lỗi biên dịch. **Khắc phục**: Đặt tên file khớp chính xác chữ hoa/thường (`MyApp.java`).
:::

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Tra nhanh cú pháp song song cho **Java (21–25)**, **Kotlin (2.x)** và **Scala 3** ở cột giữa cùng quy tắc mặc định và bẫy hay gặp ở cột phải.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Chạy nhanh & biên dịch (CLI) | Java: `java Main.java` · `javac Main.java && java Main`<br>Kt: `kotlinc Main.kt -include-runtime -d app.jar && java -jar app.jar`<br>Sc: `scala run Main.scala` | Java 11+ chạy trực tiếp 1 tệp `.java`; Scala CLI (`scala run`) biên dịch và chạy ngay tệp `.scala`. |
| Khởi tạo dự án & Điểm vào `main` | Java: `public static void main(String[] args) { ... }`<br>Kt: `fun main(args: Array<String>) { ... }`<br>Sc: `@main def app(): Unit = ...` | Hàm đầu tiên JVM tìm khi khởi chạy; Java 25 cho phép rút gọn thành `void main()`; Kotlin có thể bỏ `args`. |
| Chú thích mã nguồn (Comment) | Java / Kt / Sc: `// 1 dòng` · `/* nhiều dòng */` · `/** Doc */` | Cả 3 ngôn ngữ dùng chung cú pháp; riêng Kotlin và Scala cho phép lồng cặp `/* /* ... */ */` bên trong nhau. |
| Khai báo gói & Nhập thư viện | Java: `package app;` · `import java.util.*;`<br>Kt: `package app` · `import kotlin.math.max`<br>Sc: `package app` · `import scala.io.StdIn.*` | Java dùng `*` và bắt buộc `;`; Kotlin bỏ `;`; Scala 3 dùng dấu `*` thay `_` cũ để nhập mọi thành phần. |
| Tạo biến (Chỉ đọc vs Sửa được) | Java: `final var x = 1;` · `var y = 2;`<br>Kt: `val x = 1` · `var y = 2`<br>Sc: `val x = 1` · `var y = 2` | Ưu tiên `final` / `val` (chỉ gán lại được khi dùng `var`); cả 3 đều suy luận kiểu tĩnh tại chỗ. |
| Hằng số biên dịch & hằng lớp | Java: `static final int MAX = 100;`<br>Kt: `const val MAX = 100`<br>Sc: `inline val MAX = 100` | Hằng cố định toàn cục; `const val` (Kotlin) đặt ngoài hàm/`object`; `inline val` (Scala 3) thay trực tiếp lúc biên dịch. |
| Kiểu cơ bản & Ép kiểu tường minh | Java: `int a = (int) 3.9;` · `Integer.parseInt("42")`<br>Kt: `val a = 3.9.toInt()` · `"42".toIntOrNull()`<br>Sc: `val a = 3.9.toInt` · `"42".toIntOption` | Cả 3 là kiểu tĩnh; Kotlin/Scala bắt buộc gọi `.toInt()` tường minh và có `*OrNull`/`*Option` để đọc chuỗi không crash. |
| Xử lý rỗng an toàn (`null` / `Option`) | Java: `Optional.ofNullable(s).orElse("N/A")`<br>Kt: `val len = s?.length ?: 0`<br>Sc: `val res = opt.getOrElse("N/A")` | Kotlin chặn `NullPointerException` khi thiếu `?`; `?.` gọi an toàn và `?:` gán mặc định; Scala 3 dùng `Some`/`None`. |
| Xuất màn hình & Định dạng chuỗi | Java: `System.out.printf("%s: %d%n", s, n);`<br>Kt: `println("$s: ${n + 1}")`<br>Sc: `println(s"$s: ${n + 1}")` · `println(f"$p%.2f")` | Nội suy chuỗi trực tiếp trong Kotlin (`"..."`) và Scala (`s"..."`, `f"..."`); Java dùng `printf` hoặc `.formatted(...)`. |
| Đọc dữ liệu bàn phím (`stdin`) | Java: `var sc = new Scanner(System.in); sc.nextLine()`<br>Kt: `val line = readln()` (hoặc `readlnOrNull()`)<br>Sc: `val line = scala.io.StdIn.readLine()` | Luôn đọc cả dòng rồi mới ép sang số để tránh lỗi kẹt dấu Enter còn sót như `nextInt()` trong Java `Scanner`. |
| Rẽ nhánh `if / else` (trả giá trị) | Java: `var s = (x >= 5) ? "Đạt" : "Trượt";`<br>Kt: `val s = if (x >= 5) "Đạt" else "Trượt"`<br>Sc: `val s = if x >= 5 then "Đạt" else "Trượt"` | `if/else` của Kotlin và Scala 3 là biểu thức trả về giá trị trực tiếp nên không cần toán tử ba ngôi `? :`. |
| Khớp mẫu nhiều nhánh (`switch`/`when`/`match`) | Java: `switch (c) { case 200, 201 -> "OK"; default -> "Khác"; }`<br>Kt: `when (c) { in 200..299 -> "OK"; else -> "Khác" }`<br>Sc: `c match { case 200 \| 201 => "OK"; case _ => "Khác" }` | Cả 3 không tự trôi nhánh (`fall-through`); Scala dùng dấu đứng ghép mẫu và nhánh `_` mặc định. |
| Vòng lặp theo chỉ số / dải số (`for`) | Java: `for (int i = 0; i < 5; i++) { ... }`<br>Kt: `for (i in 0..<5) { ... }`<br>Sc: `for i <- 0 until 5 do ...` | Duyệt `0..4`; Kotlin dùng `1..5` (gồm `5`) hoặc `0..<5` (bỏ `5`); Scala 3 dùng `1 to 5` hoặc `0 until 5`. |
| Vòng lặp `while` & Duyệt bộ sưu tập | Java: `for (var x : list) { }` · `while (ok) { }`<br>Kt: `for (x in list) { }` · `while (ok) { }`<br>Sc: `for x <- list do ...` · `while ok do ...` | Dùng `for` duyệt phần tử không cần chỉ số; `while` khi chưa biết trước số lượt (`break`/`continue` có ở Java & Kotlin). |
| Định nghĩa hàm & tham số mặc định | Java: `static int add(int a, int b) { return a + b; }`<br>Kt: `fun add(a: Int, b: Int = 0) = a + b`<br>Sc: `def add(a: Int, b: Int = 0): Int = a + b` | Kotlin/Scala hỗ trợ tham số mặc định và gọi theo tên (`add(b = 2, a = 1)`); Java phải viết nhiều hàm nạp chồng. |
| Hàm ẩn danh (`Lambda` / `Closure`) | Java: `list.stream().map(x -> x * 2).toList()`<br>Kt: `list.map { it * 2 }`<br>Sc: `list.map(_ * 2)` (hoặc `x => x * 2`) | Kotlin rút gọn 1 tham số thành `it`; Scala rút gọn thành `_`; Java cần mở `.stream()` trước khi `.map()`/`.filter()`. |
| Kiểu dữ liệu gọn (`record` / `data` / `case`) | Java: `record User(int id, String name) {}`<br>Kt: `data class User(val id: Int, var name: String)`<br>Sc: `case class User(id: Int, name: String)` | Tự sinh `equals`, `hashCode`, `toString`; Kotlin và Scala có sẵn `.copy(...)` để tạo bản sao sửa vài trường. |
| Kiểu liệt kê (`enum`) & Giao diện (`interface`) | Java: `enum Role { ADMIN, USER }` · `sealed interface Res {}`<br>Kt: `enum class Role { ADMIN, USER }` · `sealed interface Res`<br>Sc: `enum Role: case ADMIN, USER` · `trait Res` | `sealed` khóa cây kiểu con trong cùng gói/file để `switch`/`when`/`match` kiểm tra đủ mọi nhánh lúc biên dịch. |
| Cấu trúc dữ liệu: Danh sách & Map | Java: `new ArrayList<String>()` · `new HashMap<String, Integer>()`<br>Kt: `mutableListOf("A")` · `mutableMapOf("A" to 1)`<br>Sc: `ListBuffer("A")` · `mutable.Map("A" -> 1)` | `List.of(...)` (Java), `listOf(...)` (Kotlin), `List(...)` (Scala) tạo danh sách bất biến; thêm `mutable*`/`ArrayList` để sửa. |
| Xử lý lỗi (`try/catch`, `runCatching`, `Try`) | Java: `try { ... } catch (Exception e) { ... }`<br>Kt: `runCatching { ... }.getOrElse { 0 }`<br>Sc: `Try { ... }.getOrElse(0)` (gói `scala.util.Try`) | Bắt lỗi không làm sập luồng; Java bắt buộc xử lý checked exception (`IOException`); Kotlin/Scala có thể gói thành `Result`/`Try`. |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Sau khi đã chạy thành thạo các ví dụ trên, bạn có thể tiến vào 6 chương chuyên sâu:
- **Chương 1 (Cú pháp Cốt lõi Cô đọng)**: So sánh sâu cách Java 21–25, Kotlin 2 và Scala 3 thiết kế hệ kiểu, tập hợp lười (`Stream`/`Sequence`) và pattern matching đại số.
- **Chương 2 (Cú pháp Đặc trưng & Idioms Độc bản)**: Khám phá `sealed interface` + `record`, extension/scope functions hay `opaque type`.
- **Chương 3 (Xử lý Lỗi, Module & Toolchain 2026)**: Quản lý lỗi ở quy mô dự án (`Result`, `Either`), chia module và dùng Maven, Gradle, sbt, Scala CLI.
- **Chương 4 (Ánh xạ Bộ nhớ & Runtime Internals)**: Hiểu cách JVM quản lý bộ nhớ và tối ưu tốc độ thực thi khi chạy chương trình.
- **Chương 5 (Đồng thời & Giao tiếp Native)**: Viết tác vụ chạy song song quy mô lớn với Virtual Threads, Coroutines và kết nối thư viện bên ngoài.
- **Chương 6 (Phản biện Kiến trúc & Đánh đổi 2026)**: Đánh giá điểm mạnh, giới hạn thực tế của Java, Kotlin và Scala để chọn đúng công cụ cho dự án.
:::
