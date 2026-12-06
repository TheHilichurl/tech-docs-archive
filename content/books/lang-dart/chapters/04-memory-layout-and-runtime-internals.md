# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Điểm khác biệt kiến trúc sâu sắc nhất của Dart so với phần lớn các ngôn ngữ ứng dụng hiện đại là thiết kế **Dual Runtime (JIT + AOT)** cùng chung một biểu diễn trung gian (IR). Khi lập trình, Dart chạy trên một trình biên dịch JIT có khả năng nạp nóng mã nguồn giữ nguyên trạng thái (*Stateful Hot Reload*) dưới một giây; khi phát hành sản phẩm, chính mã nguồn đó được biên dịch AOT sang mã máy bản địa (ARM64/x64) không còn trình biên dịch JIT nào tồn tại trên thiết bị người dùng. Chương này giải phẫu toàn bộ đường ống từ cú pháp Dart xuống tổ chức bộ nhớ Heap, con trỏ gắn thẻ (*tagged pointers*), cơ chế phân phối phương thức, và bộ thu gom rác hai thế hệ của Dart VM.

## 1. Đường ống Biên dịch Kép: CFE, Kernel AST, JIT & AOT

Mọi mục tiêu thực thi của Dart — từ Dart VM JIT, Native AOT, `dart2js` cho đến `dart2wasm` — đều bắt đầu bằng một mặt trước duy nhất gọi là **CFE (Common Front End)**. CFE phân tích cú pháp, kiểm tra kiểu *Sound Null Safety*, giải nén cú pháp đường mật (*desugaring* như `async`/`await`, pattern matching, extension types) và xuất ra **Kernel AST** (định dạng nhị phân `.dill`).

```text
                        ┌─────────────────────────────┐
                        │   Mã nguồn Dart (.dart)     │
                        └──────────────┬──────────────┘
                                       ▼
                        ┌─────────────────────────────┐
                        │ CFE (Common Front End)      │
                        │ Sound Types + Desugaring    │
                        └──────────────┬──────────────┘
                                       ▼
                        ┌─────────────────────────────┐
                        │   Kernel Binary AST (.dill) │
                        └──────┬───────────────┬──────┘
                               │               │
         ┌─────────────────────┘               └─────────────────────┐
         ▼ (Development: JIT)                                        ▼ (Production: AOT)
┌────────────────────────────────────┐            ┌────────────────────────────────────┐
│ Dart VM JIT Engine                 │            │ gen_snapshot (Whole-Program AOT)   │
│ 1. Unoptimized Code + Inline Cache │            │ 1. TFA (Type Flow Analysis)        │
│ 2. Hotness Counter + Type Feedback │            │ 2. Tree-Shaking + Devirtualization │
│ 3. Optimizing JIT (SSA Flow Graph) │            │ 3. Unboxing + Global Dispatch Tab  │
│ 4. Deopt Bailout & Hot Reload Diff │            │ 4. Native ELF / Mach-O Snapshot    │
└────────────────────────────────────┘            └────────────────────────────────────┘
```

### Chế độ JIT và Cơ chế Stateful Hot Reload dưới 1 giây
Trong môi trường phát triển, Dart VM nạp tệp `.dill` và biên dịch lười (*lazy compilation*) từng hàm khi nó được gọi lần đầu thành mã máy chưa tối ưu (*unoptimized code*) đi kèm các **Inline Caches (ICs)**. Mỗi IC ghi nhận trực tiếp các `Class ID` thực tế đi qua vị trí gọi hàm (*type feedback*). Khi bộ đếm tần suất gọi của một hàm vượt ngưỡng nóng, **Optimizing JIT** chuyển hàm đó sang đồ thị luồng SSA (*Static Single Assignment*), thực hiện *speculative optimization* (giả định kiểu dựa trên IC để inline và unbox số học). Nếu giả định bị phá vỡ ở tương lai, cơ chế **Deoptimization** tái tạo khung ngăn xếp (*stack frame*) chưa tối ưu và tiếp tục thực thi an toàn.

Chính kiến trúc tách biệt **bảng mã hàm/lớp** khỏi **đồ thị đối tượng sống trên Heap** cho phép **Stateful Hot Reload**:
1. Khi lập trình viên lưu tệp, trình biên dịch gia tăng (*Incremental CFE*) chỉ biên dịch phần chênh lệch thành một *delta `.dill`* nhỏ gọn.
2. Dart VM gửi delta này vào Isolate đang chạy qua VM Service Protocol, cập nhật con trỏ bảng phương thức của các lớp thay đổi, và giữ nguyên toàn bộ đối tượng đang sống trên Heap (trạng thái đăng nhập, vị trí cuộn, dữ liệu đệm).
3. Các khung ngăn xếp hiện tại vẫn tiếp tục chạy mã cũ cho đến khi trả về, còn mọi lời gọi mới lập tức nhảy sang thân hàm mới; riêng với Flutter, framework kích hoạt `reassemble()` để dựng lại cây Widget với mã mới trong vòng 200–500 mili-giây.

### Chế độ AOT: TFA, Tree-Shaking & Snapshot Mã máy
Khi biên dịch sản xuất (`gen_snapshot`), Dart bỏ hoàn toàn trình biên dịch JIT lẫn khả năng tải mã động (`dart:mirrors` bị cấm). Thay vào đó, trình biên dịch thực hiện phân tích toàn chương trình (**TFA — Type Flow Analysis**) trên đồ thị `.dill`:
- **Tree-shaking triệt để**: Mọi lớp, phương thức, trường và hằng số không có đường dẫn tới từ hàm `main()` đều bị loại bỏ trước khi sinh mã máy.
- **Devirtualization & Unboxing**: Nhờ *Sound Null Safety* và phân tích tập kiểu cụ thể của TFA, nhiều lệnh kiểm tra null biến mất hoàn toàn; các trường `int`/`double` non-nullable và biến cục bộ số học được **unbox** trực tiếp thành thanh ghi CPU 64-bit thay vì cấp phát đối tượng hộp (*Mint* / *Double* trên Heap).
- **AOT Snapshot**: Kết quả là một thư viện bản địa (`libapp.so` trên Android, `App.framework` trên iOS, hoặc nhị phân độc lập) chứa sẵn đoạn mã máy chỉ đọc (`.text`) và **Read-Only Object Pool** chứa toàn bộ hằng số `const`, chuỗi tĩnh và bảng siêu dữ liệu được ánh xạ trực tiếp bằng `mmap` khi khởi chạy, đạt thời gian khởi động lạnh chỉ vài mili-giây.

## 2. Biểu diễn Giá trị: Tagged Pointers, Smi & Pointer Compression

Một hiểu lầm phổ biến là "mọi thứ trong Dart là Object nên `int` lúc nào cũng phải cấp phát trên Heap". Trên thực tế, Dart VM dùng kỹ thuật **Tagged Pointers** (con trỏ gắn thẻ ở bit thấp nhất — LSB) tương tự V8 nhưng tối ưu riêng cho 64-bit và thiết bị di động:

```text
[1] Smi (Small Integer — LSB = 0, KHÔNG cấp phát Heap):
┌─────────────────────────────────────────────────────────────┬───┐
│                Signed Integer Payload (63-bit / 31-bit)     │ 0 │
└─────────────────────────────────────────────────────────────┴───┘

[2] HeapObject Pointer (LSB = 1, trỏ tới đối tượng căn chỉnh 8/16 byte):
┌─────────────────────────────────────────────────────────────┬───┐
│              Heap Address (aligned) + 1 (Tag bit)           │ 1 │
└─────────────────────────────────────────────────────────────┴───┘
  ↳ Truy cập trường ở offset k dùng địa chỉ thực: (ptr + k - 1)
    (CPU ARM64/x64 gộp phép trừ -1 trực tiếp vào offset của lệnh LDR/MOV!)

[3] Bố cục một Dart HeapObject (Instance) trong bộ nhớ:
+0x00 ┌───────────────────────────────────────────────────────────┐
      │ Object Header (tags: 32-bit/64-bit)                       │
      │ [GC Mark | New/Old | SizeTag | ClassId (cid) | HashBits]  │
+0x08 ├───────────────────────────────────────────────────────────┤
      │ [Tùy chọn] TypeArguments* (nếu lớp có Reified Generics)   │
+0x0C ├───────────────────────────────────────────────────────────┤
      │ Field 0 (Compressed 32-bit Tagged Ptr hoặc Unboxed 64-bit)│
+0x10 ├───────────────────────────────────────────────────────────┤
      │ Field 1 ... Field N (bố cục cố định theo Class layout)    │
      └───────────────────────────────────────────────────────────┘
```

Ba kỹ thuật cốt lõi giúp giảm mạnh chi phí bộ nhớ của bố cục trên:
- **Smi (Small Integer)**: Mọi số nguyên vừa vặn trong 63-bit có dấu (trên kiến trúc 64-bit không nén) hoặc 31-bit có dấu (khi bật Pointer Compression) được mã hóa trực tiếp trong thanh ghi/ô nhớ mà không hề chạm tới Heap. Chỉ khi vượt phạm vi Smi mới cần cấp phát đối tượng **Mint** (Medium Integer 64-bit) trên Heap — trừ khi trình biên dịch AOT đã unbox biến đó thành thanh ghi `int64` thuần.
- **Class ID (`cid`) thay cho con trỏ Vtable 64-bit**: Thay vì nhúng một con trỏ vtable 64-bit cồng kềnh vào đầu mỗi đối tượng như C++, Dart VM chỉ lưu một số nguyên ngắn gọn **Class ID (`cid`, khoảng 16–20 bit)** bên trong từ tiêu đề `tags`. Mọi thông tin lớp, kích thước, và phân phối hàm được tra cứu qua `cid`.
- **Compressed Pointers (64-bit ARM64/x64)**: Trên thiết bị di động ARM64, Dart VM và Flutter bật **Pointer Compression** theo mặc định: toàn bộ Heap của một Isolate Group nằm trong một dải địa chỉ ảo 4 GB liên tiếp, và địa chỉ nền (`HEAP_BASE`) được giữ thường trực trong một thanh ghi CPU dành riêng (ví dụ `X28` trên ARM64). Mọi trường tham chiếu trong đối tượng chỉ lưu **offset 32-bit** thay vì 64-bit, cắt giảm 30–40% dung lượng RAM cho cây đối tượng dày đặc và tăng đáng kể tỷ lệ trúng bộ nhớ đệm L1/L2.

:::concept Cơ chế Phân phối Phương thức: Inline Cache (JIT) vs Global Dispatch Table (AOT)
Trong chế độ AOT, với các lời gọi đa hình không thể devirtualize tĩnh, Dart không sử dụng vtable rời rạc theo từng lớp (vốn dễ gây phình bảng khi ngôn ngữ cho phép mọi class đều là implicit interface). Thay vào đó, Dart AOT sử dụng **Global Dispatch Table (GDT)** — một mảng phẳng khổng lồ duy nhất lưu địa chỉ hàm đích, được đánh chỉ mục bằng `selector_offset + object.cid`. Nhờ kỹ thuật tô màu bảng (*row displacement / table compaction*) ở thời điểm biên dịch, phép gọi đa hình ở runtime chỉ tốn đúng một phép đọc `cid` từ header và một lệnh nhảy gián tiếp `BLR GDT[cid + selector_offset]`, giữ chi phí hằng số $O(1)$ với mức sử dụng bộ nhớ nhỏ gọn.
:::

## 3. Phân bổ Bộ nhớ & Bộ thu gom rác Hai Thế hệ (Generational GC)

Kiến trúc giao diện khai báo kiểu Flutter tạo ra hàng nghìn đối tượng `Widget` sống cực ngắn (chỉ tồn tại trong một khung hình 8,3 ms ở 120 Hz rồi lập tức trở thành rác). Để tránh giật khung hình (*jank*), Dart VM thiết kế bộ thu gom rác hai thế hệ tối ưu cực đoan cho **giả thuyết thế hệ yếu** (*weak generational hypothesis* — phần lớn đối tượng chết rất trẻ).

```text
┌──────────────────────────────────────────────────────────┐
│                 ISOLATE GROUP HEAP                       │
│                                                          │
│  ┌─────────────────────────┐  ┌────────────────────────┐ │
│  │ NEW SPACE (Semi-Spaces) │  │ OLD SPACE (Pages)      │ │
│  │ [From-Space] [To-Space] │  │                        │ │
│  │ Bump-pointer: top += sz │─▶│ Concurrent Mark-Sweep  │ │
│  │ (Cheney Scavenger GC)   │  │ + Compactor khi phân   │ │
│  └───────────▲─────────────┘  │   mảnh                 │ │
│              │                └───────────┬────────────┘ │
│              │     Store Buffer (Write    │              │
│              └───────── Barrier) ─────────┘              │
└──────────────────────────────────────────────────────────┘
```

1. **New Space — Bump-Pointer Allocation & Parallel Scavenger**:
   - New Space chia thành hai nửa (*semi-spaces*: From-Space và To-Space, kích thước nhỏ cỡ vài MB). Cấp phát một đối tượng mới chỉ là cộng con trỏ `top` và kiểm tra biên (`if (top + size <= end)`) — tốn khoảng 3–5 lệnh máy, nhanh tương đương cấp phát trên Stack!
   - Khi vùng cấp phát đầy, **Scavenger** tạm dừng ngắn luồng mutator và dùng thuật toán sao chép Cheney (có song song hóa đa nhân): chỉ duyệt và sao chép các đối tượng **còn sống** sang nửa kia rồi lật vai trò hai nửa. Các đối tượng đã chết (95%+ cây Widget cũ) tốn **chi phí thu gom bằng 0**.
2. **Old Space — Concurrent Mark-Sweep & Write Barriers**:
   - Đối tượng sống sót qua vài chu kỳ Scavenger (hoặc đối tượng lớn như mảng ảnh) được thăng hạng (*promote*) lên Old Space.
   - Old Space dùng **Concurrent Mark-Sweep**: các luồng nền (*background marker threads*) đánh dấu đồ thị đối tượng song song trong khi mã Dart vẫn đang chạy. Để đảm bảo an toàn khi mã Dart sửa đổi con trỏ đang được đánh dấu (hoặc khi một đối tượng Old Space ghi tham chiếu trỏ xuống New Space), trình biên dịch tự động chèn một **Write Barrier** gọn nhẹ (kiểm tra bit trên header đối tượng đích và ghi vào *Store Buffer* nếu cần).
3. **Idle-Time GC Scheduling**:
   - Thay vì để GC bùng nổ bất ngờ giữa lúc dựng khung hình, Dart VM cho phép bộ máy nhúng (như Flutter Engine) gửi tín hiệu `NotifyIdle(deadline)` trong khoảng thời gian nhàn rỗi còn dư sau khi GPU đã nhận xong lệnh vẽ khung hình hiện tại. Dart VM tận dụng chính các khoảng trống vài mili-giây này để chạy quét rác hoặc hoàn tất pha đánh dấu mà người dùng hoàn toàn không cảm nhận được độ trễ.

## 4. Ảnh hưởng trực tiếp của Thiết kế Cú pháp lên ABI & Heap

Hiểu rõ tầng runtime giải thích ngay lý do các khuyến nghị cú pháp trong Dart 3 mang lại hiệu quả đo đếm được:

```dart
import 'dart:typed_data';

// Tránh cấp phát thừa: lớp final với các trường non-nullable primitive
// cho phép Dart AOT unbox cả 3 trường double thành 24 byte liền kề sau Header!
final class Vec3 {
  final double x;
  final double y;
  final double z;

  const Vec3(this.x, this.y, this.z);

  double dot(Vec3 other) => x * other.x + y * other.y + z * other.z;
}

// Khi xử lý hàng triệu điểm: tránh List<Vec3> (mỗi Vec3 vẫn tốn 1 HeapObject Header
// + 1 con trỏ tham chiếu trong mảng List). Dùng Structure-of-Arrays (SoA) với Float64List:
final class PointCloudSoA {
  final Float64List xs;
  final Float64List ys;
  final Float64List zs;

  PointCloudSoA(int count)
      : xs = Float64List(count),
        ys = Float64List(count),
        zs = Float64List(count);

  double sumDotOrigin() {
    var acc = 0.0;
    // Vòng lặp truy cập tuần tự Float64List được AOT tối ưu thành lệnh load double
    // trực tiếp không boxing và thân thiện với CPU hardware prefetcher.
    for (var i = 0; i < xs.length; i++) {
      final x = xs[i];
      final y = ys[i];
      final z = zs[i];
      acc += x * x + y * y + z * z;
    }
    return acc;
  }
}
```

Đoạn mã trên minh họa ranh giới phần cứng của Dart: ngay cả khi `Vec3` có các trường `double` được unbox, bản thân từng thực thể `Vec3` vẫn là một đối tượng Heap độc lập (tốn thêm Header + con trỏ trỏ tới nó từ `List<Vec3>`), khác với `struct Vec3` nằm nội tuyến (*inline value array*) trong C# hay Rust. Khi khối lượng dữ liệu đạt hàng triệu phần tử, chuyển sang bố cục **Structure-of-Arrays (SoA)** bằng `Float64List` hoặc `Float32x4List` (hỗ trợ SIMD 128-bit qua `dart:typed_data`) là chìa khóa để khai thác tối đa băng thông bộ nhớ đệm CPU trên Dart AOT.
