# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Sức mạnh hiệu năng của .NET hiện đại không đến từ "phép màu máy ảo", mà từ việc Common Language Runtime (CLR) phơi bày trực tiếp các khái niệm bố cục bộ nhớ (memory layout) ra tầng ngôn ngữ rồi để trình biên dịch JIT hoặc NativeAOT sinh mã máy sát phần cứng. Để tối ưu hóa hệ thống có độ trễ thấp (low-latency) trên C# và F#, lập trình viên cần đọc hiểu chính xác đường đi từ mã nguồn xuống từng byte trên stack, managed heap, bảng phương thức (MethodTable) và chu kỳ thu gom rác (GC).

## 1. Bố cục Bộ nhớ: Managed Object Header, Alignment và Value Types

Trên kiến trúc 64-bit, mọi thể hiện của kiểu tham chiếu (`class`) cấp phát trên managed heap đều bắt buộc mang **Object Header dài 16 byte** trước trường dữ liệu đầu tiên:
- **8 byte đầu (`ObjectHeader` / `SyncBlockIndex`)**: lưu hash code mặc định đã tính, trạng thái khóa thin-lock (cho `Monitor` cũ), chỉ mục vào bảng `SyncBlock` khi tranh chấp khóa, hoặc các bit đánh dấu phục vụ GC mark phase.
- **8 byte tiếp theo (`MethodTable*`)**: con trỏ trực tiếp tới cấu trúc `MethodTable` mô tả kiểu dữ liệu, kích thước thể hiện, GCDesc (bản đồ vị trí các con trỏ tham chiếu bên trong đối tượng), và **vtable** dùng cho dispatch hàm ảo/interface.

CLR căn chỉnh địa chỉ đối tượng theo bội số 8 byte (64-bit) và yêu cầu kích thước tối thiểu của một đối tượng rỗng là **24 byte** (16 byte header + ít nhất 8 byte payload rỗng). Tham chiếu tới đối tượng luôn trỏ vào vị trí `MethodTable*` (offset `0`), tức `ObjectHeader` thực chất nằm ở offset `-8`.

Ngược lại, **Value Types (`struct`)** khi nằm trên stack, trong thanh ghi CPU, hoặc nhúng bên trong một `class`/mảng thì **không hề có 16 byte header** — chúng chỉ tiêu tốn đúng tổng kích thước các trường cộng phần padding căn chỉnh. Đặc biệt, mặc định Roslyn gắn `[StructLayout(LayoutKind.Sequential)]` cho `struct` (giữ nguyên thứ tự trường để tương thích C ABI) và `LayoutKind.Auto` cho `class` (cho phép CLR tự sắp xếp lại thứ tự trường để nén padding giảm kích thước RAM). Nếu một `struct` chứa trường tham chiếu (managed reference) hoặc lập trình viên muốn tiết kiệm bộ nhớ nội bộ mà không truyền qua FFI, đánh dấu `LayoutKind.Auto` cho phép CLR gom trường chặt hơn.

```text
+=======================================================================+
|  64-bit Managed Heap: Reference Type (class) vs Value Type Array      |
+=======================================================================+

1) Reference Type (e.g. `class PointRef { int X; int Y; }`):
   Offset -8         Offset 0           Offset +8    Offset +12
  +-----------------+------------------+------------+------------+
  | SyncBlockIndex  |  MethodTable*    |   int X    |   int Y    |  = 24 bytes
  |    (8 bytes)    |   (8 bytes)      | (4 bytes)  | (4 bytes)  |
  +-----------------+------------------+------------+------------+
                     ^
                     |-- `PointRef` reference points here!

2) Array of Value Types (`PointVal[]` with 3 elements, `struct PointVal { int X, Y; }`):
   -8        0              +8       +12      +16      +24      +32
  +---------+--------------+--------+--------+--------+--------+--------+
  | ObjHdr  | MethodTable* | Length |  pad   | X0, Y0 | X1, Y1 | X2, Y2 |
  |  (8B)   |    (8B)      |  (4B)  |  (4B)  |  (8B)  |  (8B)  |  (8B)  |
  +---------+--------------+--------+--------+--------+--------+--------+
   => Duy nhất 1 header mảng; các phần tử nằm khít liên tục trên cùng cache line 64B!

3) `Span<T>` trên Stack (16 bytes trên x64/ARM64):
  +----------------------------------+-----------------+----------------+
  |  ByReference<T> _reference (8B)  | int _length (4B)|  padding (4B)  |
  +----------------------------------+-----------------+----------------+
     ^ Interior managed pointer: GC tự cập nhật địa chỉ nếu mảng gốc bị compact!
```

Điểm tinh vi nhất trong sơ đồ trên là **Interior Managed Pointer** bên trong `Span<T>`: khác với con trỏ thô C/C++ (`T*`) sẽ trở thành con trỏ hỏng nếu Compacting GC di chuyển mảng chủ sang vùng nhớ khác, `_reference` của `Span<T>` được báo cáo trong bảng `GCInfo` của stack frame. Khi GC dịch chuyển mảng nguồn trên heap, runtime tự động tìm khối chứa gốc (thông qua brick table / card table) và **cập nhật lại địa chỉ nội bộ** trong `Span<T>` ngay trên stack hoặc thanh ghi. Tuy nhiên, chính vì không được phép ghi một interior pointer lên heap (nơi GC quét đối tượng không muốn tốn chi phí truy ngược gốc từng trường), CLR cấm tuyệt đối `Span<T>` rời khỏi stack.

Từ .NET 8/C# 12 trở đi, thuộc tính **`[InlineArray(N)]`** còn cho phép khai báo mảng kích thước cố định nằm hoàn toàn nội tuyến trong một `struct` mà không cần ngữ cảnh `unsafe fixed`, được Roslyn và RyuJIT tận dụng mạnh cho `params ReadOnlySpan<T>` và cấu trúc đệm tốc độ cao.

```csharp
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;

// InlineArray: 8 số double nằm nội tuyến trong struct (64 byte = đúng 1 CPU cache line)
[InlineArray(8)]
public struct Vector8D
{
    private double _element0;
}

// Kiểm soát bố cục tường minh chống False Sharing giữa các luồng CPU
[StructLayout(LayoutKind.Explicit, Size = 128)]
public struct PaddedCounter
{
    [FieldOffset(0)]  public long ProducerCount;
    [FieldOffset(64)] public long ConsumerCount; // Cách biệt cache line 64B
}
```

## 2. True Reified Generics: Chuyên biệt hóa Mã Máy vs Chia sẻ `__Canon`

Khi biên dịch mã generic sang CIL, trình biên dịch C#/F# giữ nguyên tham số kiểu (`!0`, `!!0`) và dùng lệnh `constrained.callvirt` để trì hoãn quyết định gọi trực tiếp hay qua boxing cho tới pha JIT/AOT. Tại runtime, CLR áp dụng hai chiến lược sinh mã khác hẳn nhau:

- **Với Value Types** (`List<int>`, `Dictionary<Guid, long>`, `Algo.Sum<float>`): CLR sinh **một bản mã máy chuyên biệt riêng** cho từng kiểu giá trị. Mọi kích thước phần tử, offset trường và lệnh toán học được nội tuyến hóa hoàn toàn. Hệ quả là `List<int>` đạt tốc độ gần tương đương `std::vector<int>` của C++, không tốn chi phí boxing, nhưng đánh đổi bằng lượng bộ nhớ mã máy tăng lên nếu chương trình khởi tạo quá nhiều tổ hợp generic struct.
- **Với Reference Types** (`List<string>`, `List<Order>`, `List<Customer>`): vì mọi tham chiếu đối tượng trên 64-bit đều có kích thước đồng nhất 8 byte và ngữ nghĩa GC giống nhau, CLR chỉ biên dịch **một bản mã máy dùng chung duy nhất** với kiểu đại diện nội bộ là `System.__Canon`. Để tra cứu kiểu thực tế `T` lúc chạy (ví dụ `typeof(T)`, `new T()`, kiểm tra ép kiểu `is T`), phương thức dùng chung nhận thêm một con trỏ ẩn trỏ vào **`GenericDictionary`** gắn liền với `MethodTable` của kiểu cụ thể.

:::concept Tại sao `constrained.callvirt` loại bỏ Boxing cho Struct triển khai Interface?
Giả sử ta viết hàm `void Log<T>(T value) where T : IFormattable` và gọi `value.ToString(...)`. Ở tầng CIL, Roslyn phát ra tiền tố `constrained. !!T` ngay trước `callvirt`. Khi RyuJIT biên dịch phiên bản chuyên biệt cho một `struct` đã override `ToString`, nó nhìn thấy `constrained.` và thay thế toàn bộ chuỗi `box + callvirt` bằng một lệnh `call` tĩnh trực tiếp truyền địa chỉ `ref T` — loại bỏ 100% chi phí heap allocation. Boxing chỉ xảy ra nếu `struct` không override phương thức đó và phải gọi phiên bản gốc trên `System.ValueType`.
:::

## 3. Pipeline Thực thi: RyuJIT Tiered Compilation, OSR & Dynamic PGO

Quá trình từ mã nguồn đến mã máy trong .NET hiện đại có hai đường ống chính: **CoreCLR JIT (RyuJIT)** cho ứng dụng máy chủ/desktop cần thông lượng đỉnh cao, và **NativeAOT (ILC)** cho khởi động tức thì/container siêu gọn.

Trên CoreCLR (.NET 8–10), RyuJIT không còn biên dịch một lần cố định mà vận hành theo mô hình **Tiered Compilation kết hợp Dynamic PGO (Profile-Guided Optimization)** bật mặc định:

1. **Tier 0 (QuickJIT + Instrumentation)**: Khi một phương thức được gọi lần đầu, QuickJIT biên dịch cực nhanh với rất ít tối ưu hóa để đạt thời gian khởi động ngắn, đồng thời chèn các bộ đếm nhẹ (instrumentation probes) ghi nhận nhánh rẽ thực tế (`if/else`) và **kiểu cụ thể thực sự đi qua các lời gọi ảo/interface** (`IEnumerable<T>`, `Stream`, `IComparer<T>`).
2. **OSR (On-Stack Replacement)**: Nếu một hàm chứa vòng lặp chạy rất dài (ví dụ vòng lặp xử lý hàng triệu bản ghi nằm ngay trong `Main` chỉ được gọi đúng 1 lần), CLR không chờ hàm thoát ra mà biên dịch phiên bản tối ưu hóa rồi **chuyển khung thực thi đang chạy giữa chừng** từ mã Tier 0 sang mã Tier 1 ngay tại biên vòng lặp.
3. **Tier 1 (RyuJIT Full Optimization + Dynamic PGO)**: Sau ngưỡng số lần gọi (thường ~30 lần), một luồng nền tái biên dịch hàm sử dụng hồ sơ PGO thu thập được:
   - **Guarded Devirtualization (GDV)**: Nếu hồ sơ cho thấy 99% lời gọi `list.Add()` đi qua `List<T>` thay vì `IList<T>` trừu tượng, RyuJIT chèn một phép kiểm tra con trỏ `MethodTable*` duy nhất (`cmp [rcx], List_MT`), nếu khớp sẽ **inline thẳng thân hàm `List<T>.Add`** vào hàm gọi!
   - **Loop Cloning & Bounds-Check Elimination**: Tách đường vòng lặp để loại bỏ lệnh kiểm tra biên mảng (`index < span.Length`) bên trong thân vòng lặp, mở đường cho **Auto-Vectorization / Hardware Intrinsics** (`Vector256<T>`, `Vector512<T>`, AVX-512, ARM64 SVE/NEON).
   - **Escape Analysis & Object Stack Allocation (tiến hóa mạnh trên .NET 9–10)**: Cho phép phân tích đối tượng nhỏ hoặc mảng kích thước nhỏ không thoát ra khỏi phạm vi hàm (đặc biệt sau khi GDV + inlining) để cấp phát trực tiếp trên stack thay vì Gen0 heap.

```csharp
using System.Runtime.Intrinsics;
using System.Runtime.Intrinsics.X86;

// Minh họa SIMD cross-platform trong .NET 9/10 (RyuJIT hạ xuống AVX2/AVX-512/NEON)
public static int SumVectorized(ReadOnlySpan<int> data)
{
    int i = 0;
    int total = 0;

    if (Vector256.IsHardwareAccelerated && data.Length >= Vector256<int>.Count)
    {
        Vector256<int> vsum = Vector256<int>.Zero;
        ref int ptr = ref MemoryMarshal.GetReference(data);
        int limit = data.Length - Vector256<int>.Count;

        for (; i <= limit; i += Vector256<int>.Count)
        {
            vsum += Vector256.LoadUnsafe(ref ptr, (nuint)i);
        }
        total = Vector256.Sum(vsum);
    }

    for (; i < data.Length; i++) total += data[i];
    return total;
}
```

## 4. Kiến trúc Garbage Collector: Generational, LOH, POH, Write Barriers & DATAS

Bộ thu gom rác của .NET là một **Tracing, Generational, Compacting/Sweeping GC** với hai chế độ cấu hình chính: **Workstation GC** (1 heap chung, ưu tiên độ trễ UI/desktop) và **Server GC** (mỗi lõi CPU sở hữu 1 heap và 1 luồng GC riêng, tối đa hóa thông lượng máy chủ).

Managed heap được chia thành **5 phân vùng thế hệ/chuyên biệt** (từ .NET 7+ quản lý dưới dạng các **GC Regions** linh hoạt 4MB+ thay vì Segments cứng nhắc cũ):
- **Gen0 (Ephemeral)**: Nơi cấp phát mọi đối tượng nhỏ mới (chỉ tốn phép cộng con trỏ bump-pointer siêu nhanh). Thu gom cực nhanh (< 1ms) và thường xuyên; đối tượng sống sót thăng hạng lên Gen1.
- **Gen1**: Vùng đệm giữa đối tượng chết yểu và đối tượng sống dài hạn.
- **Gen2**: Đối tượng sống lâu (cache, singleton, cấu hình). Thu gom Gen2 toàn phần rất tốn kém nên CLR dùng **Background GC** (quét đánh dấu đồng thời song song với luồng ứng dụng để rút ngắn thời gian tạm dừng Stop-The-World).
- **LOH (Large Object Heap)**: Chứa mọi đối tượng có kích thước **>= 85.000 byte** (như mảng đệm lớn). Mặc định LOH **không nén (non-compacting)** để tránh chi phí chép khối bộ nhớ khổng lồ, chỉ quét gom vào danh sách trống (free list) trong chu kỳ Gen2 — đây là nguồn gốc phổ biến của phân mảnh bộ nhớ nếu cấp phát mảng > 85KB liên tục thay vì dùng `ArrayPool<T>`.
- **POH (Pinned Object Heap)**: Bổ sung từ .NET 5, dành riêng cho các mảng cố định địa chỉ dài hạn (`GC.AllocateArray<byte>(len, pinned: true)`). Tách biệt hoàn toàn đối tượng bị pin ra khỏi Gen0/Gen2 giúp Compacting GC không bị "đóng đinh" chướng ngại vật gây phân mảnh heap thường.

Để thu gom Gen0 mà không phải quét toàn bộ hàng gigabyte dữ liệu trên Gen2, CLR sử dụng **Write Barriers (`JIT_WriteBarrier`)** và **Card Tables**: mỗi khi mã nguồn gán một tham chiếu đối tượng vào trường của một đối tượng khác (`oldObj.Child = newObj`), JIT chèn một đoạn mã ngắn đánh dấu bit tương ứng trên Card Table (mỗi bit đại diện cho một vùng nhớ 256 byte hoặc lớn hơn) nếu đối tượng bị gán nằm ở thế hệ cũ. Nhờ vậy, khi thu gom Gen0, GC chỉ cần quét các vùng nhớ Gen2 có bit "bẩn" (dirty) trên Card Table.

Cuối cùng, từ .NET 9–10, cơ chế **DATAS (Dynamic Adaptation To Application Sizes)** trở thành mặc định cho Server GC: thay vì giữ khư khư lượng RAM khổng lồ tỷ lệ thuận với số lõi CPU (vốn là nỗi ám ảnh khi chạy container Kubernetes nhiều vCPU nhưng lưu lượng thấp), DATAS tự động co giãn số lượng heap và ngân sách Gen0 theo khối lượng tập sống (live data size) thực tế của ứng dụng.

Ở phía đối lập với RyuJIT là **NativeAOT (ILCompiler — ILC)**: toàn bộ mã CIL của ứng dụng và phần BCL còn lại sau pha trimming được biên dịch tĩnh thành mã máy native (PE/ELF/Mach-O) ngay lúc build. Binary đầu ra không chứa trình biên dịch JIT, chỉ giữ lại một bản vi-runtime nhẹ chứa GC, hệ thống ngoại lệ và bảng kiểu đã tinh giản — đánh đổi khả năng Dynamic PGO/tải assembly động để lấy thời gian khởi động cỡ vài mili-giây và dung lượng RAM khởi điểm cực thấp.
