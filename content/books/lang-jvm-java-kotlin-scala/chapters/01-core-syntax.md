# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Ba ngôn ngữ chủ lực trên máy ảo JVM — **Java (21–25)**, **Kotlin (2.x với K2)** và **Scala 3 (Dotty)** — chia sẻ chung một tập lệnh bytecode và mô hình thực thi HotSpot, nhưng lại thể hiện ba triết lý thiết kế bề mặt hoàn toàn khác biệt: Java đặt trọng tâm vào tính tường minh và khả năng đọc tuyến tính của mã doanh nghiệp quy mô lớn; Kotlin hướng tới tính công thái học (ergonomics), an toàn null ở tầng biên dịch và tương thích hai chiều gần như không ma sát với Java; còn Scala 3 hợp nhất lập trình hướng đối tượng với hệ kiểu hàm đại số bậc cao (dependent types, union/intersection types, typeclasses). Khi đọc mã của ba ngôn ngữ này với con mắt của kỹ sư biên dịch, câu hỏi cốt lõi không phải là cú pháp nào ngắn hơn, mà là mỗi cấu trúc cú pháp được hạ cấp (desugar/lower) thành lệnh JVM bytecode nào (`aload`, `iload`, `invokedynamic`, `checkcast`) và chi phí hộp hóa (boxing) hay cấp phát heap ẩn sau đó là gì.

## 1. Biến, Tính Bất biến & Hệ Kiểu Nguyên thủy vs Tham chiếu

Trên JVM, ranh giới sâu nhất của hệ kiểu nằm giữa **8 kiểu nguyên thủy** (`byte`, `short`, `int`, `long`, `float`, `double`, `boolean`, `char`) lưu trực tiếp giá trị trên operand stack hoặc trong slot của frame cục bộ, với **kiểu tham chiếu** (`Object` và các lớp con) trỏ tới vùng nhớ heap. Java phơi bày ranh giới này một cách tường minh: `int` là giá trị 32-bit có dấu, còn `Integer` là đối tượng heap có header và tham chiếu có thể `null`. Từ Java 10 trở đi, từ khóa `var` cho phép suy luận kiểu biến cục bộ tại thời điểm biên dịch mà không chuyển sang kiểu động; kết hợp với `final` (hoặc quy ước "effectively final" cho lambda), biến cục bộ không thể gán lại tham chiếu, dù trạng thái nội tại của đối tượng khả biến vẫn có thể thay đổi.

Kotlin và Scala 3 ẩn bớt sự phân tách nguyên thủy/tham chiếu ở tầng cú pháp nhưng vẫn phải tôn trọng nó khi sinh bytecode. Trong Kotlin, `val` khai báo tham chiếu chỉ đọc (tương đương `final` ở biến cục bộ, hoặc sinh getter không có setter ở thuộc tính lớp) và `var` là biến khả biến. Một biến kiểu `Int` (non-null) được trình biên dịch K2 hạ cấp thẳng xuống kiểu nguyên thủy `I` trong JVM bytecode; ngược lại, ngay khi bạn thêm dấu hỏi `Int?` hoặc đưa `Int` vào một tham số kiểu tổng quát như `List<Int>`, trình biên dịch bắt buộc phải boxing sang `java.lang.Integer` để tương thích với kiểu tham chiếu bị xóa kiểu (erased generic type) của JVM. Tương tự, Scala 3 phân biệt `val` (đánh giá háo hức, bất biến), `lazy val` (khởi tạo trễ có đồng bộ hóa bằng bitmap và khóa kép trong Scala 3) và `var`, đồng thời cung cấp `opaque type` giúp tạo kiểu bọc mới ở tầng kiểm tra kiểu mà hoàn toàn không tốn chi phí cấp phát đối tượng bọc (zero-cost wrapper) lúc chạy.

```java
// Java 21–25: Primitive vs Reference, var & Compact Strings / Text Blocks
import java.util.*;

public final class CorePrimitives {
    public static void inspectTypes() {
        final int count = 100_000;            // JVM primitive 'I' trên stack
        final long mask = 0xFF_FF_00_01L;     // 2 slot (64-bit) trên operand stack
        var boxed = Integer.valueOf(count);   // Heap allocation (ngoài cache -128..127)

        // Text block (JEP 378): chuẩn hóa thụt lề tại compile-time
        String sql = """
                SELECT id, payload
                FROM ledger_entries
                WHERE amount > %d
                """.formatted(count);

        // Java 9+ Compact Strings: byte[] + coder (LATIN1=0 hoặc UTF16=1)
        byte[] rawUtf8 = sql.getBytes(java.nio.charset.StandardCharsets.UTF_8);
        System.out.printf("len=%d, utf8=%d, mask=%x, boxed=%d%n",
                sql.length(), rawUtf8.length, mask, boxed);
    }
}
```

## 2. Chuỗi, Slice & Bộ sưu tập (Collections)

Khác với C++, Rust hay Go — nơi khái niệm *slice* là một bộ ba con trỏ `(ptr, len, cap)` ánh xạ trực tiếp một cửa sổ bộ nhớ liên tiếp mà không sao chép — JVM không có con trỏ nội bộ trỏ vào giữa một mảng (interior pointer) ở tầng ngôn ngữ chuẩn. Do đó, các thao tác cắt lát trên JVM luôn phải chọn giữa hai phương án: sao chép vùng dữ liệu mới hoặc tạo một đối tượng view bọc lấy mảng gốc cùng hai chỉ số `offset` và `length`. Trong Java, `List.subList(from, to)` và `ByteBuffer.slice()` tạo ra view O(1) chia sẻ bộ nhớ nền, nhưng giữ tham chiếu mạnh tới toàn bộ mảng lớn phía sau — một nguồn rò rỉ bộ nhớ kinh điển nếu chỉ giữ lại lát cắt nhỏ từ buffer hàng chục megabyte. Tương tự, `String.substring()` từng chia sẻ `char[]` gốc trước Java 7u6 và gây rò rỉ heap nghiêm trọng, nên từ Java 7u6 trở đi luôn sao chép mảng nền; kể từ Java 9 (Compact Strings), `String` lưu `byte[] value` kèm cờ `byte coder` (Latin-1 dùng 1 byte/ký tự, UTF-16 dùng 2 byte/ký tự), giảm gần một nửa dung lượng heap cho văn bản ASCII.

Ở tầng bộ sưu tập, Java phân tách khá lỏng lẻo giữa khả biến và bất biến bằng giao diện: `List.of(...)`, `Map.of(...)` và `List.copyOf(...)` trả về các cài đặt bất biến thực sự có bố cục trường phẳng gọn (ví dụ `ImmutableCollections.List12` chỉ giữ hai trường `e0`, `e1` thay vì cấp phát `Object[]`), ném `UnsupportedOperationException` nếu gọi `add()` lúc chạy. Kotlin nâng sự phân tách này lên tầng kiểu bằng cặp `List<T>` (chỉ đọc, không có phương thức ghi trên giao diện, nhưng vẫn có thể là một view lên `MutableList<T>` bên dưới) và `MutableList<T>`. Trong khi đó, bộ sưu tập mặc định của Scala 3 trong `scala.collection.immutable` là **cấu trúc dữ liệu bền vững (persistent data structures)** dùng cây radix 32 nhánh (`Vector` dựa trên RRB-Tree, `HashMap` dựa trên CHAMP — Compressed Hash-Array Mapped Prefix-tree) chia sẻ cấu trúc giữa các phiên bản cũ và mới trong thời gian $O(\log_{32} n)$.

```kotlin
// Kotlin 2.x: Null-safety, Read-only vs Mutable Collections, inline value class
@JvmInline
value class AccountId(val raw: Long) // Hạ cấp thành 'long' nguyên thủy khi không bị boxing

fun processTransfers(amounts: List<Long>, feeBps: Int?): Map<AccountId, Long> {
    val effectiveFee = feeBps ?: 25 // Elvis operator: nhánh null được kiểm tra tại compile-time
    // Sequence chạy đánh giá lười (lazy), tránh tạo mảng/List trung gian ở mỗi bước
    return amounts.asSequence()
        .filter { it > 0L }
        .mapIndexed { idx, amt ->
            val net = amt - (amt * effectiveFee / 10_000L)
            AccountId(idx.toLong() + 1L) to net
        }
        .toMap() // Chỉ cấp phát LinkedHashMap cuối cùng một lần
}
```

:::concept Tại sao `Sequence` (Kotlin), `Stream` (Java) và `LazyList` (Scala) khác biệt về chi phí cấp phát?
Các phương thức tập hợp eager như `list.filter(...).map(...)` trong Kotlin hay Scala tạo ra một collection trung gian hoàn chỉnh sau mỗi toán tử, nhân đôi hoặc nhân ba áp lực cấp phát trên Young Generation (Eden). Ngược lại, `java.util.stream.Stream` và `kotlin.sequences.Sequence` xây dựng đường ống pull-based chỉ kéo từng phần tử đi xuyên qua các bước biến đổi. Tuy nhiên, `Stream` của Java mang chi phí tạo đối tượng `Spliterator`, pipeline stage và boxing với kiểu nguyên thủy (trừ khi dùng `IntStream`/`LongStream`), nên với tập dữ liệu nhỏ (vài chục đến vài trăm phần tử), vòng lặp `for` truyền thống vẫn thường vượt trội cả về thông lượng lẫn số lệnh CPU thực thi trước khi C2 JIT thực hiện escape analysis.
:::

## 3. Luồng Điều khiển, Biểu thức & Pattern Matching Hiện đại

Một chuyển dịch kiến trúc lớn của toàn bộ hệ sinh thái JVM giai đoạn 2021–2026 là việc chuyển từ câu lệnh mệnh lệnh (`statement`) sang biểu thức trả về giá trị (`expression`) kết hợp **khớp mẫu đại số đầy đủ (exhaustive pattern matching)**. Kotlin và Scala từ đầu đã coi `if`, `when`/`match` và `try` là biểu thức; còn Java hiện đại (Java 14–21+) đã bổ sung `switch` expression (JEP 361), pattern matching cho `switch` (JEP 441), record patterns (JEP 440) và primitive types in patterns (preview ở Java 23–25, JEP 455/488).

Khi kết hợp `sealed interface` với `record` trong Java 21+, trình biên dịch `javac` có thể chứng minh tính vét cạn (exhaustiveness) tại thời điểm biên dịch mà không cần nhánh `default` dư thừa. Đáng chú ý ở tầng bytecode, thay vì sinh ra chuỗi `instanceof` tuyến tính tốn kém, `javac` phát ra lệnh `invokedynamic` gọi tới `java.lang.runtime.SwitchBootstraps.typeSwitch`, cho phép JVM xây dựng bảng nhảy tối ưu lúc chạy và khớp cấu trúc lồng nhau với guard `when`. Trong Scala 3, `match` còn mạnh hơn nhờ `enum` đại số (ADT), extractor `unapply` tùy biến, và khả năng kiểm tra khớp mẫu trên union types (`Int | String`).

```scala
// Scala 3: Algebraic Data Types (enum), Union Types, Pattern Matching & Opaque Types
object LedgerDomain:
  opaque type Cents = Long
  object Cents:
    def apply(v: Long): Cents = v
    extension (c: Cents)
      def +(other: Cents): Cents = c + other
      def raw: Long = c

  enum Event:
    case Deposit(account: String, amount: Cents)
    case Withdraw(account: String, amount: Cents, urgent: Boolean)
    case Close(account: String)

  // Union type: không cần wrapper class Either nếu chỉ cần phân biệt kiểu cục bộ
  def route(ev: Event): Cents | String = ev match
    case Event.Deposit(_, amt)                 => amt
    case Event.Withdraw(_, amt, true) if amt.raw > 10_000L => s"HIGH_PRIORITY:${amt.raw}"
    case Event.Withdraw(_, amt, _)             => amt
    case Event.Close(acc)                      => s"CLOSED:$acc"
```

## 4. Hàm, Closure, Lambdas & Generics trên Nền Type Erasure

Cả ba ngôn ngữ đều hỗ trợ hàm bậc cao và closure, nhưng cách chúng biên dịch xuống JVM bytecode lại tạo ra những hồ sơ bộ nhớ khác hẳn nhau:

1. **Java Lambdas (`invokedynamic` + `LambdaMetafactory`)**: Khác với anonymous inner class cổ điển (mỗi lần khai báo sinh ra một tệp `.class` riêng và luôn cấp phát đối tượng mới khi chạy), biểu thức lambda trong Java biên dịch thành một phương thức tĩnh (hoặc phương thức private instance) kèm lệnh `invokedynamic` trỏ tới `LambdaMetafactory.metafactory`. Với **non-capturing lambda** (không bắt biến ngoài), JVM chỉ cấp phát đúng một thực thể singleton duy nhất cho cả vòng đời ứng dụng — chi phí cấp phát trên mỗi lần gọi bằng 0. Với **capturing lambda** (bắt biến `effectively final`), đối tượng lambda mới được cấp phát (dù HotSpot C2 thường xóa bỏ cấp phát này qua Escape Analysis và Scalar Replacement).
2. **Kotlin `inline` Lambdas**: Kotlin giải quyết triệt để chi phí đối tượng `FunctionN` và boxing kiểu nguyên thủy bằng từ khóa `inline` đặt trước hàm bậc cao. Khi gọi một hàm `inline`, trình biên dịch K2 chép thẳng thân hàm và thân lambda vào vị trí gọi (call site), triệt tiêu 100% chi phí cấp phát đối tượng closure và mở đường cho `non-local return` cũng như tham số kiểu `reified` (vì kiểu thực tế được thay trực tiếp vào bytecode tại call site). Đánh đổi là kích thước bytecode tăng lên nếu lạm dụng `inline` cho hàm lớn, có thể đẩy phương thức vượt ngưỡng `FreqInlineSize` (mặc định 325 byte) của HotSpot C2.
3. **Generics và Biến thiên (Variance)**: Vì JVM sử dụng **Type Erasure** (xóa tham số kiểu khi biên dịch xuống bytecode, thay `List<T>` thành `List` thô và chèn lệnh `checkcast` ở biên đọc), cả ba ngôn ngữ đều phải xử lý phương sai kiểu ở tầng biên dịch. Java dùng **use-site variance** với wildcard có giới hạn (`? extends T` cho covariance/producer và `? super T` cho contravariance/consumer — quy tắc PECS). Kotlin và Scala 3 hỗ trợ **declaration-site variance**: `out T` / `+T` cho kiểu chỉ sản xuất (như `List<out T>`) và `in T` / `-T` cho kiểu chỉ tiêu thụ (như `Comparator<in T>`), giúp chữ ký API sạch hơn hẳn mà vẫn đảm bảo an toàn kiểu tĩnh trước khi xóa kiểu xuống JVM.

| Khía cạnh Cú pháp | Java 21–25 | Kotlin 2.x (K2) | Scala 3 (Dotty) | Biểu diễn JVM Bytecode |
| :--- | :--- | :--- | :--- | :--- |
| Biến chỉ đọc | `final var x = ...` | `val x = ...` | `val x = ...` | Local slot bất biến / `final` field + getter |
| Bọc kiểu 0 chi phí | Chờ Project Valhalla | `@JvmInline value class` | `opaque type` | Hạ cấp trực tiếp về kiểu nền (trừ khi boxing) |
| An toàn `null` | Quy ước (`@Nullable`, `Optional`) | Tích hợp hệ kiểu (`T` vs `T?`) | `explicitNulls` (`T \| Null`) | Thêm `Intrinsics.checkNotNullParameter` (Kotlin) |
| Lambda bậc cao | `invokedynamic` (`LambdaMetafactory`) | `FunctionN` hoặc `inline` | `invokedynamic` / `FunctionN` | Method handle hoặc inlining tại compile-time |
| Phương sai Generics | Use-site (`? extends` / `? super`) | Declaration-site (`out` / `in`) | Declaration-site (`+T` / `-T`) | Xóa kiểu (Type Erasure) + `checkcast` |

Nắm chắc bảng ánh xạ từ cú pháp bề mặt xuống bytecode này là tiền đề trực tiếp để bước vào Chương 2, nơi các cấu trúc đặc trưng nhất của Java hiện đại, Kotlin K2 và Scala 3 thể hiện sức mạnh kiến trúc thực sự của chúng.
