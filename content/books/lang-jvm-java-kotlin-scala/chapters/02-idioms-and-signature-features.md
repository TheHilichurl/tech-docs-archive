# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu Chương 1 cho thấy điểm giao nhau của Java, Kotlin và Scala trên nền bytecode chung, thì Chương 2 giải phẫu những cấu trúc làm nên bản sắc không thể trộn lẫn của từng ngôn ngữ trong hệ sinh thái JVM giai đoạn 2025–2026: **Data-Oriented Programming** bằng Records, Sealed Types và Pattern Matching trong Java 21–25; **trình biên dịch K2 (FIR)** cùng **extension functions, DSL builders và biên dịch Coroutines theo CPS** trong Kotlin 2.x; và **Contextual Abstractions (`given`/`using`), Typeclasses và lập trình Direct-Style** của Scala 3. Mọi idiom dưới đây đều được mổ xẻ ở hai tầng: ngữ nghĩa thiết kế và mã máy/bytecode sinh ra sau biên dịch.

## 1. Java 21–25: Data-Oriented Programming (Records, Sealed Hierarchies & Deconstruction)

Trong hơn hai thập kỷ, Java gắn liền với khuôn mẫu hướng đối tượng đóng gói trạng thái khả biến qua lớp JavaBean nặng nề. Từ Java 17 đến Java 25, đội ngũ thiết kế ngôn ngữ (Project Amber) đã định hình lại hoàn toàn phong cách viết mã chuẩn mực sang **Data-Oriented Programming (DOP)**: mô hình hóa dữ liệu bằng **tập hợp đóng (sum types)** qua `sealed interface` và **bộ tích bất biến (product types)** qua `record`, rồi tách rời hành vi ra ngoài thông qua `switch` pattern matching có chứng minh vét cạn.

Một `record` trong Java không đơn thuần là cú pháp rút gọn (syntactic sugar) cho `equals`/`hashCode`/`toString`. Ở tầng runtime, lớp `record` kế thừa ngầm `java.lang.Record`, mọi trường thành phần đều là **trusted final fields** (JVM tin tuyệt đối rằng chúng không thể bị thay đổi kể cả qua Reflection `Field.setAccessible(true)`), nhờ đó trình biên dịch JIT C2 có thể thực hiện hằng hóa (constant folding) cực mạnh trên trường của `record`. Hơn nữa, quá trình tuần tự hóa (serialization) của `record` đi qua **canonical constructor** thay vì dùng `Unsafe.allocateInstance` bỏ qua bất biến nghiệp vụ như lớp truyền thống, bịt kín hàng loạt lỗ hổng bảo mật deserialization.

```java
// Java 21–25: Data-Oriented Programming với Sealed Interface, Record Patterns & Guards
public sealed interface PaymentCommand permits Authorize, Capture, Refund {}

public record Money(long minorUnits, String currency) {
    // Compact constructor: chuẩn hóa và xác thực bất biến ngay khi khởi tạo
    public Money {
        if (minorUnits < 0) throw new IllegalArgumentException("Negative amount");
        if (currency == null || currency.length() != 3) {
            throw new IllegalArgumentException("ISO-4217 code required");
        }
    }
}

public record Authorize(String txId, Money amount, boolean threeDsVerified) implements PaymentCommand {}
public record Capture(String txId, Money amount) implements PaymentCommand {}
public record Refund(String txId, Money amount, String reason) implements PaymentCommand {}

public final class RiskEngine {
    public static String evaluate(PaymentCommand cmd) {
        // Record pattern deconstruction + guarded pattern (when) + exhaustiveness check
        return switch (cmd) {
            case Authorize(var id, Money(var amt, "USD"), false) when amt > 500_00L ->
                    "CHALLENGE_3DS:" + id;
            case Authorize(var id, Money(var amt, _), _) -> // Unnamed pattern '_' (JEP 456, Java 22+)
                    "APPROVE_AUTH:" + id + ":" + amt;
            case Capture(var id, Money(var amt, var cur)) ->
                    "SETTLE:" + id + ":" + amt + cur;
            case Refund(var id, _, var reason) when reason.isBlank() ->
                    "REJECT_REFUND:" + id;
            case Refund(var id, Money(var amt, _), _) ->
                    "EXECUTE_REFUND:" + id + ":" + amt;
        };
    }
}
```

Đáng chú ý trong đoạn mã trên là **unnamed pattern `_`** (chính thức ở Java 22, JEP 456) giúp loại bỏ biến rác khi giải cấu trúc lồng sâu, cùng với nguyên lý không viết nhánh `default`: nếu một kỹ sư khác thêm `record Chargeback(...) implements PaymentCommand`, trình biên dịch `javac` lập tức báo lỗi ở mọi `switch` chưa xử lý `Chargeback`. Đây là bảo đảm tính đúng đắn ở thời điểm biên dịch mạnh hơn hẳn chuỗi `if/else instanceof` truyền thống.

## 2. Kotlin 2.x: Trình biên dịch K2, Extension Functions, Receiver DSL & CPS State Machines

Bước ngoặt kỹ thuật lớn nhất của Kotlin giai đoạn 2024–2026 là **trình biên dịch K2** (mặc định từ Kotlin 2.0), thay thế hoàn toàn frontend cũ bằng biểu diễn trung gian thống nhất **FIR (Frontend Intermediate Representation)**. Thay vì vừa phân tích cú pháp vừa giải kiểu trên cây PSI cồng kềnh với hàng chục bản đồ tra cứu phân mảnh, K2 tổ chức kiểm tra kiểu thành các pha tuyến tính sạch sẽ trên FIR, giúp tăng tốc biên dịch gần gấp đôi, cải thiện thông minh hóa kiểu (`smart casts` hoạt động xuyên qua biểu thức logic phức tạp và inline lambda) và mở đường cho các tính năng như **Guard Conditions in `when`** và **Context Parameters** (tiến hóa từ context receivers thử nghiệm).

Về mặt idiom cú pháp, sức mạnh định hình bản sắc Kotlin nằm ở bộ ba: **Extension Functions**, **Lambda with Receiver** (xây dựng Type-Safe DSL không cần macro) và **Suspend Functions biên dịch theo CPS (Continuation-Passing Style)**. Một extension function như `fun ByteBuffer.readVarInt(): Int` không hề chỉnh sửa bytecode của lớp `ByteBuffer`; nó chỉ biên dịch thành một phương thức `public static final int readVarInt(ByteBuffer $this$readVarInt)` trong lớp tiện ích, nên có độ phân giải tĩnh (static dispatch) cực nhanh và hoàn toàn không chịu chi phí bảng phương thức ảo (`invokevirtual`). Trong khi đó, `suspend fun` được trình biên dịch K2 biến đổi thành một hàm nhận thêm tham số ẩn `Continuation<T>`, đồng thời tách thân hàm tại mỗi điểm tạm dừng (suspension point) thành một **máy trạng thái hữu hạn (finite state machine)** với biến nguyên `label` và bảng `tableswitch` — toàn bộ khung biến cục bộ sống sót qua điểm dừng được lưu thành trường trong đối tượng `ContinuationImpl` trên heap, không cần giữ bất kỳ luồng hệ điều hành nào.

```kotlin
// Kotlin 2.x: Type-Safe DSL (Lambda with Receiver) + Delegated Properties + CPS Suspend
@DslMarker
annotation class PipelineDsl

@PipelineDsl
class RouteBuilder {
    private val middlewares = mutableListOf<suspend (Request) -> Request>()
    var timeoutMs: Long = 1_500L

    fun intercept(block: suspend (Request) -> Request) {
        middlewares += block
    }

    // Hàm suspend: K2 tự chèn tham số ẩn Continuation<Response> và sinh state machine
    suspend fun execute(initial: Request, terminal: suspend (Request) -> Response): Response {
        var current = initial
        for (mw in middlewares) {
            current = mw(current) // Suspension point -> label chuyển trạng thái tại đây
        }
        return terminal(current)
    }
}

data class Request(val path: String, val headers: Map<String, String>)
data class Response(val status: Int, val body: String)

fun route(init: RouteBuilder.() -> Unit): RouteBuilder = RouteBuilder().apply(init)

// Cách dùng DSL cực gọn nhưng được kiểm tra kiểu tĩnh 100%, @DslMarker chặn rò rỉ scope cha
val authRoute = route {
    timeoutMs = 800L
    intercept { req -> req.copy(headers = req.headers + ("X-Trace" to "k2-cps")) }
}
```

:::concept Giải phẫu CPS State Machine của Kotlin Coroutines vs Stackful Continuation của Loom
Khi K2 biên dịch hàm `execute` ở trên, nó sinh ra một lớp ẩn kế thừa `ContinuationImpl` chứa các trường `L$0` (`this`), `L$1` (`terminal`), `L$2` (`Iterator`), `label: Int` và `result: Object`. Mỗi khi lời gọi `mw(current)` trả về hằng số đánh dấu `COROUTINE_SUSPENDED`, hàm `execute` thoát ngay khỏi JVM call stack và trả quyền điều khiển về dispatcher. Khi I/O hoàn tất, callback gọi `continuation.resumeWith(value)`, nhảy thẳng vào đúng nhánh `case 1:` của `tableswitch` và tiếp tục vòng lặp. Nhờ biến đổi ở tầng trình biên dịch (stackless CPS), mỗi coroutine chỉ tốn vài chục đến vài trăm byte heap thay vì nguyên một ngăn xếp gọi hàm — nhưng đổi lại tạo ra hiệu ứng "hàm có màu" (`suspend` không gọi trực tiếp được từ hàm thường không phải `inline`).
:::

## 3. Scala 3: Contextual Abstractions (`given`/`using`), Typeclasses & Lập trình Direct-Style

Scala 2 từng nổi tiếng là mạnh mẽ nhưng dễ lạm dụng vì từ khóa `implicit` kiêm nhiệm quá nhiều vai trò lẫn lộn (chuyển đổi kiểu ngầm định, phương thức mở rộng, truyền ngữ cảnh, dẫn xuất typeclass). **Scala 3** đã thiết kế lại hoàn toàn cơ chế trừu tượng ngữ cảnh theo nguyên tắc *một khái niệm, một cú pháp*:
- `extension` chỉ dùng để thêm phương thức mở rộng.
- `given` định nghĩa thực thể chứng nhận chuẩn tắc (canonical instance) cho một kiểu — nền tảng để cài đặt **Typeclass** mà không cần kế thừa lớp.
- `using` khai báo tham số ngữ cảnh được trình biên dịch tự động tổng hợp tại thời điểm biên dịch (implicit resolution).
- `derives` tự động sinh thực thể typeclass cho ADT thông qua cơ chế siêu lập trình `Mirror` an toàn kiểu của Scala 3, thay thế gần như hoàn toàn các macro đen khó gỡ lỗi của Scala 2.

Một xu hướng lớn khác của hệ sinh thái Scala 3 trong năm 2025–2026 là sự chuyển dịch từ phong cách Monadic thuần túy (`IO[A]` / `ZIO[R, E, A]` lồng `for`-comprehension sâu) sang **Direct-Style Programming** (điển hình là thư viện Ox, Gears và thiết kế **Capture Checking** thử nghiệm trong Scala 3.5+). Nhờ Virtual Threads của Java 21+ giải phóng lập trình viên khỏi chi phí chặn luồng hệ điều hành, mã Scala 3 hiện đại có thể viết tuần tự trực tiếp mà vẫn giữ tính an toàn hiệu ứng (effect safety) bằng **Context Functions** (`Capability ?=> Result`) truyền năng lực thực thi (`Boundary`, `Raise`, `Ox` scope) một cách tường minh qua hệ kiểu.

```scala
// Scala 3: Typeclasses với given/using, Extension Methods & Direct-Style Boundary/Break
import scala.util.boundary, boundary.break

// 1. Định nghĩa Typeclass Encoder (không bắt buộc kiểu T phải kế thừa interface nào)
trait JsonEncoder[A]:
  extension (value: A) def toJson: String

object JsonEncoder:
  given JsonEncoder[String] with
    extension (s: String) def toJson: String = s"\"${s.replace("\"", "\\\"")}\""

  given JsonEncoder[Long] with
    extension (n: Long) def toJson: String = n.toString

  // Tự động tổng hợp Encoder cho mọi List[A] miễn là có sẵn Encoder[A] trong scope
  given [A](using enc: JsonEncoder[A]): JsonEncoder[List[A]] with
    extension (xs: List[A]) def toJson: String =
      xs.map(_.toJson).mkString("[", ",", "]")

// 2. Context Function (Direct-Style Error Channel bằng boundary/Label, không dùng Exception stack trace)
type Raise[E] = boundary.Label[Either[E, Nothing]]

def parsePositive(raw: String)(using Raise[String]): Long =
  raw.toLongOption match
    case Some(v) if v > 0 => v
    case _                => break(Left(s"Invalid positive long: $raw"))

def encodeValidIds(inputs: List[String]): Either[String, String] =
  boundary:
    val parsed = inputs.map(parsePositive) // Tự truyền chứng nhận Raise[String]
    Right(parsed.toJson)                   // Tự tổng hợp JsonEncoder[List[Long]]
```

Ở tầng bytecode, `scala.util.boundary` và `break` hoạt động cực kỳ tinh vi: nếu điểm `break` nằm trong cùng khung gọi (non-escaping), trình biên dịch Scala 3 hạ cấp nó thành lệnh nhảy cục bộ (`goto`) với chi phí bằng 0; nếu vượt qua ranh giới closure, nó dùng một `Break` exception nội bộ tắt hoàn toàn việc thu thập stack trace (`fillInStackTrace` bị vô hiệu hóa), tránh gánh nặng hàng nghìn chu kỳ CPU vốn có của `Exception` thông thường.

## 4. Đối chiếu Triết lý Idiom Giữa Ba Ngôn ngữ trên Cùng Một JVM

| Đặc trưng Thiết kế | Java 21–25 | Kotlin 2.x (K2) | Scala 3 | Chi phí Runtime & Bytecode |
| :--- | :--- | :--- | :--- | :--- |
| Dữ liệu bất biến | `record` (trusted final fields) | `data class` (`copy`, `componentN`) | `case class` (`Mirror`, `copy`) | `record` lợi nhất cho C2 constant folding |
| Tập hợp đóng (ADT) | `sealed interface` + `record` | `sealed interface` + `data object`/`class` | `enum` đại số | Đều dùng thuộc tính `PermittedSubclasses` (JVM 17+) |
| Mở rộng kiểu không kế thừa | Không có (dùng static utility) | `extension fun` (static dispatch) | `extension` + `given` typeclass | Static dispatch (0 overhead); Typeclass qua tham số ẩn |
| Lập trình bất đồng bộ | Virtual Threads (Loom, stackful) | Coroutines (K2 CPS, stackless) | Direct-Style (Loom) hoặc `IO`/`ZIO` | Loom đổi heap stack chunk; Kotlin đổi CPS state object |
| Kiểm tra vét cạn | `switch` trên `sealed` / `enum` | `when` expression trên `sealed` | `match` trên `enum` / Union Types | Java 21+ phát `invokedynamic` `typeSwitch` |

Sự phân hóa idiom này giải thích tại sao ba ngôn ngữ vẫn cùng tồn tại bền bỉ trên JVM: Java tối ưu cho độ minh bạch dài hạn và đồng bộ chặt với tối ưu hóa của HotSpot; Kotlin tối ưu cho năng suất kỹ thuật đa nền tảng (JVM, Android, KMP) với chi phí chuyển đổi thấp; còn Scala 3 là phòng thí nghiệm tiên phong cho lập trình bậc kiểu (type-level) và năng lực kiểm soát hiệu ứng mà sau này chính Java và Kotlin thường kế thừa một phần.
