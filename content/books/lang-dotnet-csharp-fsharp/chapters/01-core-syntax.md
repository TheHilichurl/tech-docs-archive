# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Hệ sinh thái .NET hiện đại vận hành trên cùng một hạ tầng Common Language Runtime (CLR) và Common Type System (CTS), nhưng phơi bày hai hệ hình lập trình bổ trợ nhau ở tầng bề mặt: **C# 13/14** (hướng đối tượng, hướng dữ liệu hiệu năng cao, ngày càng hấp thụ cú pháp hàm) và **F# 9** (lập trình hàm thuần túy mặc định, suy diễn kiểu Hindley-Milner toàn cục, biểu đạt đại số gọn chặt). Cả hai cùng biên dịch xuống tập lệnh trung gian Common Intermediate Language (CIL) theo chuẩn ECMA-335, nghĩa là mọi khái niệm cú pháp dưới đây đều ánh xạ trực tiếp sang cấu trúc kiểu và ngữ nghĩa bộ nhớ thống nhất của CLR.

## 1. Biến, Bất biến và Hệ kiểu Thống nhất (CTS)

Trong .NET, ranh giới quan trọng nhất của hệ kiểu không nằm ở "kiểu nguyên thủy vs đối tượng" như Java, mà ở **Value Types** (`struct`, `enum`, các kiểu số nguyên/thực) so với **Reference Types** (`class`, `interface`, `delegate`, `string`, mảng). Mọi kiểu đều kế thừa về mặt khái niệm từ `System.Object` thông qua cơ chế boxing khi cần đa hình, nhưng Value Types lưu trực tiếp dữ liệu nội tuyến (inline) trên stack, thanh ghi CPU hoặc nhúng liền mạch bên trong mảng và đối tượng bao ngoài.

C# 13/14 phân tách rõ bốn mức bất biến: `const` (hằng số biên dịch được chèn thẳng vào CIL metadata), `readonly` (chỉ gán trong constructor), `init` (chỉ gán khi khởi tạo đối tượng), và `readonly struct` (đảm bảo không có phương thức nào thay đổi trạng thái nội tại, giúp trình biên dịch Roslyn loại bỏ hoàn toàn các bản sao phòng thủ — defensive copies). Từ C# 8 trở đi, **Nullable Reference Types (NRT)** biến `string` thành non-nullable về mặt phân tích tĩnh và yêu cầu khai báo tường minh `string?` khi cho phép `null`.

Ngược lại, F# 9 đảo ngược mặc định: mọi liên kết `let` đều **bất biến** và **không chấp nhận null** đối với các kiểu định nghĩa trong F#. Để thay đổi trạng thái tại chỗ, lập trình viên phải đánh dấu tường minh `let mutable`. F# 9 đồng thời bổ sung cú pháp nullable reference type (`string | null`) nhằm đồng bộ chặt chẽ với NRT khi gọi thư viện C# mà không làm vỡ tính an toàn tĩnh.

```csharp
// C# 13/14: Value type bất biến, primary constructor, required/init và field keyword
public readonly record struct Money(decimal Amount, string Currency)
{
    public static Money Zero(string currency) => new(0m, currency);
    public Money Add(Money other) =>
        Currency == other.Currency
            ? this with { Amount = Amount + other.Amount }
            : throw new InvalidOperationException("Currency mismatch");
}

public sealed class OrderLine(string sku, int quantity)
{
    public string Sku { get; } = string.IsNullOrWhiteSpace(sku)
        ? throw new ArgumentException("Empty SKU", nameof(sku))
        : sku;

    // C# 14: từ khóa ngữ cảnh `field` thay thế backing field thủ công
    public int Quantity
    {
        get => field;
        set => field = value >= 0 ? value : throw new ArgumentOutOfRangeException(nameof(value));
    } = quantity;

    public required Money UnitPrice { get; init; }
}
```

```fsharp
// F# 9: Bất biến mặc định, struct record, Units of Measure và nullable interop
[<Measure>] type ms
[<Measure>] type bytes

[<Struct>]
type TelemetryPacket =
    { TimestampMs: int64<ms>
      PayloadSize: int<bytes>
      Tag: string | null } // F# 9: kiểu tham chiếu nullable tường minh

let normalizeTag (pkt: TelemetryPacket) : string =
    match pkt.Tag with
    | null -> "untagged"
    | nonNull -> nonNull.Trim().ToUpperInvariant()

let mutable counter = 0 // Bắt buộc khai báo mutable để dùng toán tử <-
counter <- counter + 1
```

Điểm đáng chú ý ở ví dụ F# trên là **Units of Measure** (`int64<ms>`, `int<bytes>`): đơn vị đo được trình biên dịch kiểm tra tĩnh ở pha type-checking để ngăn lỗi cộng nhầm mili-giây với byte, sau đó bị **xóa bỏ hoàn toàn** khi sinh mã CIL (zero runtime overhead).

:::concept Value Types vs Reference Types & Tính nhất quán CTS
Trong Common Type System (CTS), `int` là bí danh của `System.Int32` (một `struct`), còn `string` là bí danh của `System.String` (một `sealed class` bất biến). Nhờ cấu trúc này, mảng `Money[]` với 10.000 phần tử trong C# hoặc `TelemetryPacket[]` trong F# chỉ cấp phát **duy nhất một khối bộ nhớ liên tục** trên heap (tăng tối đa tỷ lệ trúng L1/L2 cache), thay vì 10.001 đối tượng rời rạc với con trỏ nhảy bậc như mảng đối tượng trong JVM.
:::

## 2. Chuỗi, Bộ đệm Slice và Tập hợp Hiện đại

Chuỗi (`System.String`) trong .NET biểu diễn nội bộ dưới dạng mảng ký tự **UTF-16** bất biến được gắn tiền tố độ dài 32-bit. Do thao tác cắt chuỗi truyền thống (`Substring`) luôn cấp phát đối tượng `string` mới trên heap, hệ sinh thái .NET hiện đại chuyển trọng tâm xử lý dữ liệu chuỗi và nhị phân sang `ReadOnlySpan<char>`, `ReadOnlySpan<byte>` và chuỗi UTF-8 literal (`"GET /health"u8` — cấp phát trực tiếp trong phân đoạn tĩnh `.rdata` của PE/ELF binary mà không tốn chi phí heap).

Về cú pháp khởi tạo tập hợp, C# 12–14 chuẩn hóa **Collection Expressions** (`[1, 2, ..other]`) hoạt động đồng nhất cho mảng, `List<T>`, `ImmutableArray<T>` và `ReadOnlySpan<T>`. Kết hợp với toán tử chỉ mục từ cuối (`^1`) và phạm vi (`1..^1`), mã nguồn thao tác vùng nhớ đạt độ cô đọng cao nhưng vẫn sinh mã truy cập mảng không cấp phát phụ khi dùng trên `Span<T>`. Trong F#, ba cấu trúc tập hợp cốt lõi phân tách rõ đặc tính độ phức tạp: `list` (danh sách liên kết đơn bất biến `[1; 2; 3]`, $O(1)$ cons), `array` (mảng liên tục khả biến `[| 1; 2; 3 |]`, $O(1)$ random access), và `seq` (ánh xạ thẳng sang `IEnumerable<T>` đánh giá lười).

```csharp
using System.Buffers;

// UTF-8 literal nằm trong static data section (ReadOnlySpan<byte>)
ReadOnlySpan<byte> httpPrefix = "HTTP/1.1 "u8;

// SearchValues<char>: xây bảng SIMD/bitmap tối ưu tìm kiếm nhiều ký tự
SearchValues<char> delimiters = SearchValues.Create([':', ';', ',']);

static int CountTokens(ReadOnlySpan<char> line, SearchValues<char> sep)
{
    int count = 0;
    while (!line.IsEmpty)
    {
        int idx = line.IndexOfAny(sep);
        if (idx < 0) { count++; break; }
        if (idx > 0) count++;
        line = line[(idx + 1)..]; // Cắt slice O(1), zero-allocation
    }
    return count;
}

// Collection expression + spread operator (C# 12/13)
int[] head = [10, 20];
int[] combined = [0, ..head, 30, 40];
ReadOnlySpan<int> middle = combined.AsSpan()[1..^1]; // [10, 20, 30]
```

## 3. Luồng Điều khiển và Pattern Matching

Pattern matching trong C# 13/14 đã tiến hóa thành một biểu thức hoàn chỉnh (`switch expression`) hỗ trợ kết hợp kiểu dữ liệu, thuộc tính lồng nhau, quan hệ số học (`>`, `<=`), tổ hợp logic (`and`, `or`, `not`) và **list/slice patterns** (`[var first, .. var rest, var last]`). Trình biên dịch Roslyn biên dịch cây mẫu này thành đồ thị quyết định tối ưu (decision DAG) để tránh kiểm tra lặp lại cùng một thuộc tính hoặc đọc lại phần tử mảng nhiều lần.

Trong F# 9, `match ... with` là trụ cột điều khiển luồng cùng với **Exhaustiveness Checking** (kiểm tra phủ kín mọi nhánh lúc biên dịch) và **Active Patterns** — cơ chế cho phép đóng gói logic phân tách phức tạp thành các nhãn mẫu tái sử dụng được như bộ phân giải gốc của ngôn ngữ.

```csharp
// C# 13/14: List pattern kết hợp property pattern & relational pattern
static string ClassifyFrame(ReadOnlySpan<byte> frame) => frame switch
{
    [] => "Empty",
    [0x89, 0x50, 0x4E, 0x47, ..] => "PNG Header",
    [var version, var flags, .. var payload]
        when version is >= 1 and <= 3 && (flags & 0x01) != 0
        => $"Compressed v{version}, payload={payload.Length}B",
    [var version, _, ..] => $"Raw v{version}",
};
```

```fsharp
// F# 9: Partial Active Pattern & Exhaustive Pattern Matching
let (|Prefix|_|) (prefix: string) (input: string) =
    if input.StartsWith(prefix, System.StringComparison.Ordinal) then
        Some(input.Substring(prefix.Length))
    else
        None

let routeCommand cmd =
    match cmd with
    | Prefix "SET " rest -> Ok("Store: " + rest)
    | Prefix "GET " key  -> Ok("Fetch: " + key)
    | ""                 -> Error "Empty command"
    | other              -> Error("Unknown: " + other)
```

## 4. Hàm, Closure, Generics Thật (Reified) và `allows ref struct`

Điểm khác biệt kiến trúc sâu sắc giữa .NET và JVM là **True Reified Generics**: tham số kiểu `T` không bị xóa bỏ (type erasure) sau khi biên dịch mà được bảo toàn nguyên vẹn trong metadata CIL và truyền trực tiếp xuống CLR JIT. Hệ quả là `List<int>` thực sự lưu mảng `int[]` khít trong bộ nhớ mà không boxing, còn các toán tử số học tổng quát (**Generic Math** với `INumber<T>` và `static abstract` interface members từ C# 11+) có thể biên dịch trực tiếp thành lệnh CPU (`add`, `vaddps`) ở tốc độ native.

C# 13 bổ sung anti-constraint **`allows ref struct`** (`where T : allows ref struct`), phá vỡ giới hạn tồn tại nhiều năm vốn cấm truyền `Span<T>` vào kiểu generic hoặc delegate. Nhờ đó, các API lõi như `Action<T>`, `Func<T>` hay phương thức tiện ích tự định nghĩa có thể chấp nhận `ref struct` một cách an toàn mà không vi phạm quy tắc sống trên stack. Đối với closure, C# cung cấp từ khóa `static` trước lambda (`static x => x * 2`) để buộc trình biên dịch từ chối mọi phép bắt giữ biến cục bộ (capture) gây cấp phát display class trên heap.

Trong F#, mọi hàm nhiều tham số mặc định ở dạng **curried** (`'a -> 'b -> 'c`) nhằm phục vụ áp dụng từng phần (partial application) và đường ống `|>`. Khi cần tối ưu hóa bỏ chi phí gọi hàm ảo hoặc đa hình tĩnh không qua interface, F# sử dụng hàm `inline` kết hợp **Statically Resolved Type Parameters (SRTP)** (`^T`) để chuyên biệt hóa mã ngay tại thời điểm biên dịch.

```csharp
using System.Numerics;

// Generic Math (static abstract interface members) + C# 13 `allows ref struct`
public static class Algo
{
    public static T Sum<T>(ReadOnlySpan<T> data) where T : INumber<T>
    {
        T acc = T.Zero;
        foreach (var item in data) acc += item;
        return acc;
    }

    // Chấp nhận cả ref struct như ReadOnlySpan<byte> làm tham số kiểu T
    public static int Measure<T>(T value, Func<T, int> selector)
        where T : allows ref struct
        => selector(value);
}

// Static lambda đảm bảo zero closure allocation trên heap
int len = Algo.Measure("hello"u8, static span => span.Length);
```

| Khía cạnh cú pháp | C# 13 / C# 14 | F# 9 | Tác động ở tầng CIL / CLR |
| :--- | :--- | :--- | :--- |
| Trạng thái mặc định | Khả biến (`var`), hỗ trợ `readonly`/`init` | Bất biến (`let`), tường minh `mutable` | `initonly` field, tối ưu hóa bỏ defensive copy |
| Đa hình kiểu tĩnh | Reified Generics + `INumber<T>` + `allows ref struct` | Hindley-Milner + `inline` SRTP (`^T`) | Chuyên biệt hóa JIT cho Value Types, không boxing |
| Cắt vùng nhớ | `Span<T>`, `ReadOnlySpan<T>`, `..` range | `Span<'T>`, slice `arr.[1..^1]` | Interior managed pointer, không cấp phát heap |
| Biểu thức hàm | Lambda, `static` lambda, local function | Curried function, `\|>`, `>>`, Active Pattern | `FastFunc` (F#) hoặc `Delegate` / Display Class (C#) |

Cú pháp cô đọng của C# 13/14 và F# 9 phản ánh rõ triết lý tiến hóa của .NET: đưa các bất biến an toàn bộ nhớ (`readonly`, `ref struct`, NRT, exhaustiveness) lên kiểm tra tĩnh ở pha biên dịch, đồng thời giữ đường đi thẳng xuống tập lệnh máy hiệu năng cao của CLR. Chương tiếp theo sẽ giải phẫu những đặc trưng tạo nên bản sắc độc bản của cả hai ngôn ngữ — từ `Span<T>`/`stackalloc` đến Discriminated Unions và Computation Expressions.
