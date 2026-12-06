# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Khả năng mở rộng của một ngôn ngữ hệ thống và máy chủ được kiểm chứng ở hai ranh giới khắc nghiệt nhất: cách nó điều phối hàng chục nghìn tác vụ I/O và tính toán song song trên các lõi CPU mà không gây tranh chấp khóa hay áp lực GC, và cách nó băng qua ranh giới ABI để gọi thẳng thư viện C/C++/Rust native (`.so`/`.dll`/`.dylib`) với độ trễ tối thiểu. Trong .NET hiện đại, cả hai ranh giới này đều đã được tái kiến trúc sâu bằng kỹ thuật sinh mã tĩnh lúc biên dịch (compiler state machine & source-generated P/Invoke).

## 1. Giải phẫu `async`/`await`, `Task<T>` vs `ValueTask<T>` và `System.Threading.Lock`

Mô hình bất đồng bộ chủ đạo của .NET là **Task-based Asynchronous Pattern (TAP)** dựa trên bộ điều phối luồng work-stealing `ThreadPool` (tích hợp `epoll` trên Linux, `kqueue` trên macOS và `IOCP` trên Windows). Khi trình biên dịch Roslyn (hoặc F# `task {}` với `[<ResumableCode>]`) gặp phương thức `async`, nó không tạo luồng hệ điều hành mới mà **biến đổi thân hàm thành một máy trạng thái `struct` triển khai `IAsyncStateMachine`**.

Chi tiết nội tại quan trọng nhất của thiết kế này là **tối ưu hóa đường đồng bộ (synchronous completion fast-path)**: máy trạng thái khởi đầu nằm hoàn toàn trên **stack**. Nếu mọi biểu thức `await` bên trong hoàn tất ngay lập tức (ví dụ đọc dữ liệu có sẵn trong bộ đệm socket hoặc bộ nhớ đệm RAM), hàm kết thúc mà **không bao giờ boxing máy trạng thái lên heap**. Chỉ khi gặp tác vụ thực sự phải tạm dừng chờ I/O, `AsyncTaskMethodBuilder` mới boxing `struct` máy trạng thái lên heap, đăng ký continuation callback và trả luồng về `ThreadPool`.

Tuy nhiên, bản thân đối tượng trả về `Task<T>` là một `class` (reference type), nên dù hoàn tất đồng bộ vẫn tốn một phép cấp phát `Task<T>` mới cho mỗi giá trị trả về (ngoại trừ một vài giá trị được cache sẵn như `Task.CompletedTask` hoặc `Task<bool>`). Để đạt **zero-allocation async** trên đường nóng như Kestrel HTTP server hay driver cơ sở dữ liệu, .NET cung cấp **`ValueTask<T>`**: một `readonly struct` hoạt động như discriminated union giữa giá trị `T` trực tiếp (nếu xong ngay) hoặc tham chiếu tới `Task<T>` / **`IValueTaskSource<T>`** tái sử dụng được (pooled object). Đánh đổi đi kèm là `ValueTask<T>` chỉ được phép `await` **đúng một lần duy nhất** và không được gọi `.Result` khi chưa hoàn tất.

Về đồng bộ hóa khóa loại trừ tương hỗ (mutual exclusion), C# 13 và .NET 9 giới thiệu kiểu **`System.Threading.Lock`**. Trước đây, câu lệnh `lock (obj)` phải dựa vào trường `SyncBlockIndex` trong header của đối tượng `System.Object` bất kỳ thông qua `Monitor.Enter/Exit`, dễ tạo ra bảng `SyncBlock` phình to và không an toàn kiểu. Khi biến truyền vào `lock (_gate)` có kiểu tĩnh là `System.Threading.Lock`, Roslyn hạ mã thành `using (_gate.EnterScope())` — gọi thẳng cấu trúc khóa tối ưu bằng C#/native không đụng đến `SyncBlock` của `ObjectHeader`.

```csharp
using System.Threading.Channels;

// Pipeline Producer-Consumer không khóa nặng bằng Channel<T> + C# 13 System.Threading.Lock
public sealed class TelemetryIngestor
{
    private readonly Channel<ReadOnlyMemory<byte>> _channel;
    private readonly Lock _metricsLock = new(); // C# 13 / .NET 9 dedicated Lock type
    private long _processedBytes;

    public TelemetryIngestor(int capacity = 4096)
    {
        _channel = Channel.CreateBounded<ReadOnlyMemory<byte>>(new BoundedChannelOptions(capacity)
        {
            SingleReader = true,   // Bật thuật toán lock-free tối ưu cho 1 consumer
            SingleWriter = false,
            FullMode = BoundedChannelFullMode.Wait // Backpressure tự nhiên
        });
    }

    // ValueTask tránh cấp phát Task khi hàng đợi còn chỗ trống (hot fast-path)
    public ValueTask PublishAsync(ReadOnlyMemory<byte> frame, CancellationToken ct) =>
        _channel.Writer.TryWrite(frame)
            ? ValueTask.CompletedTask
            : _channel.Writer.WriteAsync(frame, ct);

    public async Task RunConsumerAsync(CancellationToken ct)
    {
        await foreach (var frame in _channel.Reader.ReadAllAsync(ct).ConfigureAwait(false))
        {
            // Xử lý đồng bộ zero-copy qua .Span
            int len = frame.Span.Length;
            lock (_metricsLock) // Roslyn sinh `_metricsLock.EnterScope()` (ref struct)
            {
                _processedBytes += len;
            }
        }
    }
}
```

Cần lưu ý nguyên tắc vàng ở thư viện lõi: luôn đính kèm **`.ConfigureAwait(false)`** khi không cần quay lại `SynchronizationContext` ban đầu (như UI thread của WPF/WinUI/MAUI), nhằm tránh chi phí marshaling continuation và ngăn ngừa deadlock khi caller lỡ gọi `.GetAwaiter().GetResult()`.

:::concept `System.Threading.Channels` vs `BlockingCollection<T>`
`BlockingCollection<T>` khóa cứng luồng hệ điều hành (OS thread blocking) khi hàng đợi đầy hoặc rỗng, dễ gây cạn kiệt `ThreadPool` (thread starvation) dưới tải cao. Ngược lại, `Channel<T>` là hàng đợi bất đồng bộ hiện đại sử dụng `IValueTaskSource<T>` tái sử dụng nội bộ: khi cài đặt `SingleReader = true`, nó kích hoạt cài đặt hàng đợi không khóa (lock-free single-consumer queue) với gần như 0 byte cấp phát trên mỗi thông điệp truyền qua.
:::

## 2. Mô hình Đồng thời trong F# 9: `async {}`, `task {}` và `MailboxProcessor`

F# hỗ trợ song song hai mô hình bất đồng bộ và một mô hình Actor tích hợp sẵn trong `FSharp.Core`:
- **`async {}` (`Async<'T>`)**: Khác với `Task<T>` (chạy ngay khi khởi tạo — hot task), `Async<'T>` là **cold computation** (mô tả tác vụ chưa thực thi cho tới khi gọi `Async.Start` / `Async.RunSynchronously`). Ưu điểm của `Async<'T>` là hỗ trợ **lan truyền hủy tác vụ tự động (implicit CancellationToken propagation)** ở mọi bước `let!`, hỗ trợ đệ quy đuôi bất đồng bộ không tràn stack, và dễ dàng ghép song song bằng `Async.Parallel`.
- **`task {}`**: Sinh máy trạng thái `Task<T>` chuẩn .NET (hot task) với chi phí thấp nhất khi giao tiếp trực tiếp với ASP.NET Core hay thư viện C#.
- **`MailboxProcessor<'Msg>`**: Cài đặt mô hình **Actor** nhẹ (tương tự Erlang process về tư duy cô lập trạng thái), trong đó mỗi actor sở hữu hàng đợi tin nhắn riêng và tuần tự hóa cập nhật trạng thái cục bộ bằng vòng lặp đệ quy `async {}` mà không cần bất kỳ `lock` nào.

```fsharp
// F# 9: Actor không khóa (MailboxProcessor) cô lập trạng thái đơn hàng
type CounterMsg =
    | Increment of delta: int
    | GetTotal of AsyncReplyChannel<int>

let createCounterActor () =
    MailboxProcessor<CounterMsg>.Start(fun inbox ->
        let rec loop currentTotal = async {
            let! msg = inbox.Receive()
            match msg with
            | Increment delta ->
                return! loop (currentTotal + delta)
            | GetTotal reply ->
                reply.Reply(currentTotal)
                return! loop currentTotal
        }
        loop 0)
```

## 3. Giao tiếp Native (FFI): `[LibraryImport]` Source-Generated P/Invoke vs Legacy `[DllImport]`

Trong suốt hơn hai thập kỷ, P/Invoke truyền thống dùng thuộc tính **`[DllImport]`** phụ thuộc vào trình marshaler tích hợp trong CLR: ở lần gọi đầu tiên lúc chạy, runtime phải động sinh một đoạn mã chuyển đổi trung gian (IL stub) để sao chép chuỗi UTF-16 sang ANSI/UTF-8, chuyển đổi `bool` (1 byte trong C# sang 4 byte `BOOL` Win32), và đóng gói cấu trúc phức tạp. Cơ chế động này gây **hai vấn đề nghiêm trọng**: làm tăng độ trễ khởi động/JIT và **xung đột trực tiếp với NativeAOT** (nơi không có trình sinh IL lúc chạy).

Từ .NET 7–10, chuẩn vàng bắt buộc là **`[LibraryImport]`** kết hợp thuộc tính mức assembly `[assembly: DisableRuntimeMarshalling]`:
- Roslyn Source Generator (`Microsoft.Interop.LibraryImportGenerator`) đọc chữ ký hàm `partial` và sinh **mã C# marshaling tường minh ngay lúc biên dịch** — hoàn toàn minh bạch, kiểm tra tĩnh được, không cần IL stub runtime và tương thích 100% NativeAOT.
- Chỉ chấp nhận trực tiếp các kiểu **Blittable** (kiểu có biểu diễn bộ nhớ giống hệt nhau giữa CLR và C ABI như `int`, `double`, con trỏ `byte*`, `struct` chỉ gồm kiểu blittable); với kiểu phi-blittable như `string` hoặc `bool`, lập trình viên phải chỉ định tường minh marshaller như `StringMarshalling.Utf8` hoặc `[MarshalAs(UnmanagedType.U1)]`.
- Với chuỗi ngắn, `[LibraryImport]` tự động dùng `stackalloc` để chuyển đổi UTF-16 → UTF-8 ngay trên stack mà không cấp phát heap!

Đối với chiều gọi ngược từ thư viện C/Rust vào mã .NET (callback hiệu năng cao hoặc xuất hàm C từ thư viện NativeAOT), .NET cung cấp **`[UnmanagedCallersOnly]`** kết hợp **Unmanaged Function Pointers (`delegate* unmanaged[Cdecl]<...>`)**. Khác với `Marshal.GetFunctionPointerForDelegate` cũ (phải tạo thunk động và giữ đối tượng delegate không bị GC thu gom), `delegate* unmanaged` biên dịch thẳng xuống lệnh `calli` của CPU mà không hề cấp phát delegate object hay qua cầu nối CLR nặng nề.

```csharp
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;

[assembly: DisableRuntimeMarshalling]

// Blittable struct khớp 1:1 với C struct: struct NativeHashCtx { uint64_t seed; uint32_t flags; };
[StructLayout(LayoutKind.Sequential)]
public struct NativeHashCtx
{
    public ulong Seed;
    public uint Flags;
}

public static unsafe partial class NativeCryptoBindings
{
    // Source-generated P/Invoke (AOT-safe, stackalloc UTF-8 marshaling, zero runtime IL stub)
    [LibraryImport("libfastcrypto", EntryPoint = "fc_hash_buffer", StringMarshalling = StringMarshalling.Utf8)]
    [UnmanagedCallConv(CallConvs = [typeof(CallConvCdecl)])]
    public static partial int HashBuffer(
        ref readonly NativeHashCtx ctx,
        string label,
        byte* data,
        nuint length,
        delegate* unmanaged[Cdecl]<nuint, void> progressCallback);

    // Reverse P/Invoke không cấp phát delegate thunk, gọi trực tiếp từ C qua con trỏ hàm
    [UnmanagedCallersOnly(CallConvs = [typeof(CallConvCdecl)])]
    public static void OnProgress(nuint bytesDone)
    {
        // Lưu ý: Không được để Exception thoát ra biên C ABI (sẽ làm sập tiến trình)
    }

    public static int ComputeZeroCopy(ReadOnlySpan<byte> payload, string label)
    {
        var ctx = new NativeHashCtx { Seed = 0x9E3779B97F4A7C15UL, Flags = 1 };

        // `fixed` pin tạm thời vùng nhớ managed (hoặc không tốn chi phí nếu payload nằm trên stack/native)
        fixed (byte* ptr = payload)
        {
            return HashBuffer(in ctx, label, ptr, (nuint)payload.Length, &OnProgress);
        }
    }
}
```

## 4. Chiến lược Quản lý Pinning và Bộ nhớ Native ngoài GC

Khi truyền vùng nhớ managed sang thư viện native cho các thao tác đồng bộ ngắn, câu lệnh `fixed (byte* p = span)` đánh dấu biến con trỏ được pin trên stack frame (rất rẻ, chỉ ghi vào bảng GCInfo). Tuy nhiên, nếu thư viện C giữ con trỏ đó cho thao tác I/O bất đồng bộ kéo dài, việc pin một mảng thông thường trên Gen0/Gen2 bằng `GCHandle.Alloc(..., GCHandleType.Pinned)` sẽ ngăn Compacting GC dồn vùng nhớ, gây phân mảnh nghiêm trọng.

Giải pháp chuẩn 2026 gồm hai hướng sạch:
1. Cấp phát mảng cố định trên **Pinned Object Heap (POH)** bằng `GC.AllocateArray<byte>(size, pinned: true)` — đối tượng tồn tại vĩnh viễn tại một địa chỉ vật lý mà không cản trở quá trình nén của Gen0/Gen1/Gen2.
2. Cấp phát trực tiếp ngoài phạm vi quản lý của GC bằng **`NativeMemory.Alloc` / `NativeMemory.AlignedAlloc`** (bọc trong `SafeHandle` hoặc `IMemoryOwner<T>` triển khai `IDisposable`) khi cần kiểm soát hoàn toàn vòng đời bộ đệm lớn giao tiếp với GPU, DMA hoặc thư viện C/C++ dài hạn.

Nhờ bộ đôi `[LibraryImport]` + `UnmanagedCallersOnly` + `Span<T>`/`POH`, .NET đã rút hẹp đáng kể khoảng cách FFI với các ngôn ngữ hệ thống. Dẫu vậy, chính sự tồn tại song song giữa CLR động (JIT + Reflection) và NativeAOT tĩnh lại tạo ra những vết gãy kiến trúc và điểm đánh đổi sâu sắc mà Chương 6 sẽ mổ xẻ thẳng thắn.
