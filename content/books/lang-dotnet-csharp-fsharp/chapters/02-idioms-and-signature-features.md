# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu Chương 1 phác họa phần giao chung trên nền Common Type System, thì bản sắc thật sự của hệ sinh thái .NET bộc lộ rõ nhất ở hai cực biểu đạt hiếm thấy cùng tồn tại trên một runtime quản lý bộ nhớ (managed runtime): năng lực lập trình hệ thống **zero-allocation** trong C# thông qua `ref struct`, `Span<T>`, `Memory<T>`, `stackalloc` cùng các cải tiến C# 13/14; và năng lực mô hình hóa miền nghiệp vụ đại số chuẩn mực trong F# 9 thông qua **Discriminated Unions (DU)** và **Computation Expressions (CE)**.

## 1. `Span<T>`, `Memory<T>`, `stackalloc` và Kỷ luật `ref struct`

Trong phần lớn ngôn ngữ có Garbage Collector (như Java hay Go), việc xử lý giao thức mạng, parser nhị phân hay giải nén dữ liệu ở thông lượng hàng triệu gói tin mỗi giây thường vấp phải áp lực cấp phát mảng đệm liên tục trên heap. C# giải quyết bài toán này ở tầng ngôn ngữ và runtime bằng bộ ba `ref struct`, `Span<T>` và quy tắc **ref safety (`scoped`)**.

`Span<T>` là một `readonly ref struct` gồm đúng hai trường (trên kiến trúc 64-bit chiếm 16 byte): một con trỏ nội bộ được quản lý (`ref T _reference`, ánh xạ nội tại sang kiểu `ByReference<T>` của CLR) và một số nguyên 32-bit (`int _length`). Chính vì `_reference` có thể trỏ vào **giữa** một mảng trên heap, một vùng nhớ cấp phát trên stack qua `stackalloc`, hoặc một vùng nhớ native qua con trỏ `void*`, CLR bắt buộc `Span<T>` **không bao giờ được thoát lên managed heap**. Trình biên dịch Roslyn thực thi bất biến này bằng cách cấm boxing `Span<T>`, cấm làm trường của `class`, cấm bắt giữ trong closure và cấm vượt qua ranh giới `await` trong phương thức `async`.

Khi cần truyền vùng đệm xuyên qua các tác vụ bất đồng bộ (`async`/`await`) hoặc lưu trữ lâu dài trên heap, lập trình viên dùng **`Memory<T>`** (một `struct` thông thường giữ tham chiếu tới đối tượng chủ `object?` + offset + length) hoặc **`IMemoryOwner<T>`** lấy từ `MemoryPool<T>.Shared`, và chỉ trích xuất `.Span` ngay tại đoạn xử lý đồng bộ nóng (hot loop).

Mẫu thiết kế kinh điển nhất trong C# hiệu năng cao là **Stackalloc-or-ArrayPool Hybrid**: với dữ liệu nhỏ hơn ngưỡng an toàn (thường 256–1024 byte) để tránh tràn stack (`StackOverflowException`), bộ đệm được cấp phát tức thì trên stack bằng `stackalloc`; vượt quá ngưỡng đó, bộ đệm mượn từ `ArrayPool<T>.Shared` và trả lại trong khối `finally`.

```csharp
using System.Buffers;
using System.Text;

public static class FastUtf8Processor
{
    private const int StackAllocLimit = 512;

    // C# 13: `params ReadOnlySpan<T>` — gọi hàm với nhiều tham số mà KHÔNG cấp phát mảng!
    public static int ComputeCombinedHash(params ReadOnlySpan<string> segments)
    {
        var hash = new HashCode();
        foreach (var seg in segments)
        {
            hash.Add(ProcessSegment(seg));
        }
        return hash.ToHashCode();
    }

    private static int ProcessSegment(ReadOnlySpan<char> input)
    {
        int maxBytes = Encoding.UTF8.GetMaxByteCount(input.Length);
        byte[]? rented = null;

        // Cấp phát stack nếu nhỏ, mượn ArrayPool nếu lớn — cùng một biến Span<byte>
        Span<byte> buffer = maxBytes <= StackAllocLimit
            ? stackalloc byte[StackAllocLimit]
            : (rented = ArrayPool<byte>.Shared.Rent(maxBytes));

        try
        {
            int written = Encoding.UTF8.GetBytes(input, buffer);
            ReadOnlySpan<byte> utf8 = buffer[..written];
            return Crc32Fold(utf8);
        }
        finally
        {
            if (rented is not null)
                ArrayPool<byte>.Shared.Return(rented, clearArray: false);
        }
    }

    private static int Crc32Fold(ReadOnlySpan<byte> bytes)
    {
        int acc = unchecked((int)0x811C9DC5);
        foreach (byte b in bytes)
            acc = (acc ^ b) * 16777619;
        return acc;
    }
}
```

Để ngăn `Span<T>` trả về con trỏ treo (dangling pointer) tới vùng `stackalloc` sau khi hàm kết thúc, C# dùng phân tích **ref-safe-context** và bổ ngữ **`scoped`**. Một tham số `scoped ReadOnlySpan<byte>` hứa với caller rằng hàm sẽ không để lộ tham chiếu vùng nhớ đó thoát ra qua giá trị trả về hoặc tham số `out`/`ref`, nhờ vậy caller có thể truyền trực tiếp vùng nhớ `stackalloc` vào hàm mà trình biên dịch vẫn chứng minh được tính an toàn bộ nhớ tuyệt đối lúc biên dịch.

:::concept Tại sao `params ReadOnlySpan<T>` trong C# 13 lại quan trọng?
Trước C# 13, mọi phương thức nhận `params object[]` hoặc `params string[]` đều buộc trình biên dịch cấp phát một mảng mới trên Gen0 heap ở **mỗi lần gọi** (trừ trường hợp 0 đối số dùng `Array.Empty<T>()`). Với `params ReadOnlySpan<T>`, Roslyn cấp phát bộ đệm tham số ngay trên stack frame (thông qua `InlineArray` ẩn danh) và truyền thẳng `ReadOnlySpan<T>` vào hàm, đưa chi phí heap allocation về đúng 0 byte trên các hot path như logging, định dạng chuỗi và truy vấn dữ liệu.
:::

## 2. C# 13/14: Extension Members, Implicit Span Conversions và Interceptors

C# 14 (phát hành cùng .NET 10) tiếp tục làm sắc nét ngôn ngữ ở tầng biểu đạt không tốn chi phí runtime. Hai cải tiến tiêu biểu là **Extension Blocks** (cho phép khai báo không chỉ extension methods mà cả **extension properties**, toán tử và thành viên tĩnh mở rộng lên kiểu có sẵn mà không cần lớp bao wrapper) và **chuyển đổi ngầm định hạng nhất giữa `T[]`, `Span<T>` và `ReadOnlySpan<T>`** trong quá trình suy luận kiểu generic và overload resolution, giúp mã dùng `Span<T>` hòa quyện mượt mà với LINQ và API truyền thống.

Song song đó, cơ chế **Interceptors** (ổn định dần từ C# 12–14 cho các Source Generator) cho phép trình biên dịch chuyển hướng một lời gọi phương thức cụ thể tại vị trí tệp/dòng xác định sang một hàm chuyên biệt hóa được sinh sẵn lúc biên dịch. Đây là xương sống kỹ thuật giúp ASP.NET Core Minimal APIs, Dapper AOT và System.Text.Json thay thế hoàn toàn cơ chế reflection động khi chạy dưới NativeAOT.

```csharp
// C# 14: Extension block với cả instance property và static member trên ReadOnlySpan<T>
public static class SpanExtensions
{
    extension<T>(ReadOnlySpan<T> source)
    {
        public bool HasContent => !source.IsEmpty;

        public ReadOnlySpan<T> TrimHead(int count) =>
            count >= source.Length ? ReadOnlySpan<T>.Empty : source[count..];

        public static ReadOnlySpan<T> EmptyView => ReadOnlySpan<T>.Empty;
    }
}

// C# 14: Null-conditional assignment tránh nhánh if lặp lại
public static void UpdateTimestamp(Session? session, DateTimeOffset now)
{
    session?.LastSeenUtc = now; // Chỉ đánh giá vế phải khi session != null
}
```

## 3. F# 9: Discriminated Unions (DU) & Modeling Illegal States Unrepresentable

Ở phía F#, công cụ thiết kế sắc bén nhất là **Discriminated Unions (Sum Types)** kết hợp với Records (Product Types). Thay vì dùng hệ phân cấp kế thừa rườm rà hoặc tập hợp cờ `bool` rời rạc dễ rơi vào trạng thái bất nhất (ví dụ `IsPaid = true` nhưng `PaymentId = null`), F# mô hình hóa máy trạng thái nghiệp vụ thành một kiểu đại số đóng (closed algebraic data type). Khi thêm một trạng thái mới vào DU, trình biên dịch lập tức cảnh báo mọi vị trí `match` chưa xử lý nhánh mới đó trên toàn dự án.

F# 9 bổ sung hai nâng cấp rất thiết thực cho DU trong sản xuất: tự động sinh thuộc tính **`.Is<CaseName>`** trên mọi DU (giúp kiểm tra nhanh nhánh trong các biểu thức điều kiện hoặc LINQ/C# interop mà không cần viết hàm bao), và tiếp tục tối ưu **Struct Discriminated Unions (`[<Struct>]`)** để lưu trữ các kiểu kết hợp nhỏ ngay trên stack mà không gây cấp phát đối tượng cho từng case.

```fsharp
// F# 9: Máy trạng thái thanh toán bằng Discriminated Union + thuộc tính .Is* tự động
type PaymentError =
    | InsufficientFunds of required: decimal * available: decimal
    | GatewayTimeout of retryAfterSec: int
    | FraudBlocked of reasonCode: string

[<Struct>]
type SettlementState =
    | Pending of createdAtUtc: int64
    | Authorized of authCode: string * amount: decimal
    | Settled of txId: string * settledAtUtc: int64
    | Failed of err: PaymentError

let canCapture (state: SettlementState) =
    // F# 9 tự sinh .IsAuthorized mà không cần pattern match dài dòng
    state.IsAuthorized

let describe state =
    match state with
    | Pending ts -> $"Waiting since {ts}"
    | Authorized (code, amt) -> $"Authorized {amt} ({code})"
    | Settled (tx, _) -> $"Completed tx={tx}"
    | Failed (InsufficientFunds (req, avail)) -> $"Short by {req - avail}"
    | Failed (GatewayTimeout sec) -> $"Retry in {sec}s"
    | Failed (FraudBlocked code) -> $"Blocked [{code}]"
```

Cần lưu ý đánh đổi bố cục bộ nhớ của `[<Struct>]` DU trong F#: kích thước của struct union bằng tổng kích thước trường `Tag` cộng với kích thước của nhánh lớn nhất (hoặc từng trường tách biệt tùy tham chiếu/value để đảm bảo GC quét chính xác con trỏ). Do đó `[<Struct>]` chỉ nên áp dụng cho DU nhỏ (như `ValueOption<'T>` hay `Result` nhẹ) nhằm tránh chi phí sao chép theo giá trị (copy-by-value) lớn trên stack.

## 4. F# Computation Expressions (CE) và Resumable State Machines

Trong khi C# phải bổ sung từng cặp từ khóa mới vào ngữ pháp ngôn ngữ cho mỗi hiệu ứng điều khiển (`yield return` cho iterator, `await` cho bất đồng bộ, `await foreach` cho async stream), F# tổng quát hóa toàn bộ cơ chế đó thành một hạ tầng mở duy nhất: **Computation Expressions (`builder { ... }`)**.

Một Computation Expression thực chất là phép khử đường cú pháp (desugaring) có định hướng theo kiểu: `let!` gọi `builder.Bind`, `return` gọi `builder.Return`, `return!` gọi `builder.ReturnFrom`, `and!` gọi `builder.MergeSources` (hỗ trợ applicative validation song song), và `use!` gọi `builder.Using`. Nhờ đó, lập trình viên có thể viết mã tuần tự sạch sẽ cho `result {}` (Railway-Oriented Programming), `seq {}` (sinh chuỗi lười), `async {}` (bất đồng bộ có hủy ngầm và tail-call của F#), hay **`task {}`** (bất đồng bộ tương thích 100% với `Task<T>` của C#).

Đặc biệt, từ F# 6–9, khối `task {}` được biên dịch thông qua hạ tầng **Resumable Code (`[<ResumableCode>]`)**: trình biên dịch F# sinh trực tiếp một **struct state machine** ở tầng CIL có hiệu năng ngang bằng hoàn toàn với bộ máy `async`/`await` của Roslyn C#, loại bỏ hoàn toàn gánh nặng cấp phát closure dây chuyền vốn có ở các CE kiểu `Bind` truyền thống.

```fsharp
// Tự xây dựng ResultBuilder cho Railway-Oriented Programming trong F# 9
type ResultBuilder() =
    member inline _.Bind(m: Result<'T, 'E>, f: 'T -> Result<'U, 'E>) =
        Result.bind f m
    member inline _.Return(x: 'T) = Ok x
    member inline _.ReturnFrom(m: Result<'T, 'E>) = m
    member inline _.Zero() = Ok ()

let result = ResultBuilder()

type Account = { Id: string; Balance: decimal; IsFrozen: bool }

let validateTransfer (src: Account) (amount: decimal) =
    result {
        do! if src.IsFrozen then Error "Account frozen" else Ok ()
        do! if amount <= 0m then Error "Non-positive amount" else Ok ()
        do! if src.Balance < amount then Error "Insufficient balance" else Ok ()
        return { src with Balance = src.Balance - amount }
    }

// Tận dụng task {} dựa trên ResumableCode: zero-overhead interop với .NET Task<T>
let fetchPayloadAsync (client: System.Net.Http.HttpClient) (url: string) =
    task {
        use! resp = client.GetAsync(url)
        resp.EnsureSuccessStatusCode() |> ignore
        return! resp.Content.ReadAsStringAsync()
    }
```

## 5. Song song hóa Khả năng Phối hợp Đa ngôn ngữ trên CLR

Một ưu thế thực chiến ít nền tảng nào có được là C# và F# cùng chia sẻ chung metadata assembly (`.dll`). Các nhóm kỹ thuật thường viết lớp lõi nghiệp vụ, bộ phân tích quy tắc hoặc trình biên dịch DSL bằng F# (tận dụng DU + Pattern Matching + Immutability), còn lớp API biên, hot-path xử lý `Span<byte>`/SIMD và tầng tích hợp ASP.NET Core viết bằng C#. Tuy nhiên, tại biên giới gọi chéo giữa hai ngôn ngữ, cần tuân thủ quy ước thiết kế: tránh phơi bày F# curried function (`FSharpFunc`) hoặc `FSharpList` ra API công khai cho C#; thay vào đó dùng phương thức nhận tuple, `ReadOnlySpan<T>`, `IReadOnlyList<T>` và kiểu `Task<T>` từ khối `task {}`.

Sự kết hợp giữa kiểm soát bộ nhớ sát phần cứng của C# và sức mạnh biểu đạt đại số của F# tạo thành bộ công cụ hoàn chỉnh. Nhưng để vận hành ổn định trong hệ thống lớn năm 2026, kiến trúc sư còn phải nắm vững mô hình xử lý lỗi, tổ chức assembly/visibility và hệ sinh thái build/trimming/NativeAOT — nội dung trọng tâm của Chương 3.
