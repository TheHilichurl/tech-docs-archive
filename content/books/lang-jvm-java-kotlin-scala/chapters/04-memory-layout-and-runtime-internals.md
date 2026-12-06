# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Sức mạnh lớn nhất — đồng thời cũng là nguồn gốc của phần lớn điểm nghẽn hiệu năng — của hệ sinh thái Java, Kotlin và Scala nằm bên dưới tệp `.class`: **HotSpot JVM**. Khác với C++ hay Rust nơi trình biên dịch tĩnh (AOT) quyết định bố cục bộ nhớ và mã máy ngay từ lúc build, HotSpot vận hành như một hệ thống thích nghi động: nó phân bổ đối tượng theo từng luồng cực nhanh, thu thập hồ sơ thực thi (profiling) theo thời gian thực, biên dịch lại mã nóng thành mã máy siêu tối ưu nhờ **Tiered JIT C1/C2**, sẵn sàng hủy tối ưu (deoptimize) nếu giả định bị phá vỡ, và dọn rác song song gần như không dừng với **Generational ZGC**.

## 1. Stack vs Heap, Object Header, CompressedOops & Project Lilliput

Trên HotSpot JVM, mỗi luồng (platform thread) sở hữu một **JVM Stack** chứa các **Stack Frame** (gồm Local Variable Array chứa biến nguyên thủy và tham chiếu, cùng Operand Stack cho các phép tính trung gian). Về mặt quy chuẩn ngôn ngữ, mọi thực thể lớp và mảng đều được cấp phát trên **Heap** dùng chung (ngoại trừ trường hợp JIT C2 chứng minh được đối tượng không thoát khỏi hàm qua **Escape Analysis** và thực hiện **Scalar Replacement** — tách thẳng các trường của đối tượng lên thanh ghi CPU hoặc stack frame).

Điểm đắt giá nhất về bộ nhớ trên JVM là **Object Header** đi kèm mọi đối tượng trên heap. Trên HotSpot 64-bit truyền thống (trước Project Lilliput), mỗi đối tượng thông thường mang phần đầu gồm hai thành phần:
1. **Mark Word (8 byte / 64-bit)**: Lưu đa năng tùy trạng thái đối tượng — identity hash code, tuổi GC (4-bit age cho phân vùng Young/Old), bit trạng thái khóa (`unlocked`, `lightweight locked`, `inflated monitor`, `marked for GC`).
2. **Klass Pointer (4 byte với `-XX:+UseCompressedClassPointers` hoặc 8 byte nếu tắt)**: Con trỏ trỏ tới cấu trúc siêu dữ liệu lớp `Klass` nằm trong vùng **Metaspace** (chứa bảng phương thức ảo `vtable`, `itable`, bố cục trường). Với mảng, cộng thêm **4 byte Array Length**.

Ngoài ra, HotSpot ép mọi đối tượng căn chỉnh theo ranh giới **8 byte** (`ObjectAlignmentInBytes = 8`). Nhờ tính chất này (3 bit thấp của địa chỉ đối tượng luôn là `000`), HotSpot kích hoạt mặc định **CompressedOops** (`-XX:+UseCompressedOops`) cho heap nhỏ hơn 32 GiB: mọi tham chiếu đối tượng trên heap chỉ tốn **4 byte (32-bit)** thay vì 8 byte, bằng cách dịch trái 3 bit (`oop << 3`) cộng với địa chỉ nền (heap base) để định địa chỉ lên tới $2^{32} \times 8 = 32\text{ GiB}$. Tuy nhiên, ngay khi bạn cấp `-Xmx33g`, CompressedOops bị tắt, mọi tham chiếu phình gấp đôi lên 8 byte và vùng heap hữu dụng thực tế lại giảm xuống tương đương mức ~26 GiB!

```text
BỐ CỤC ĐỐI TƯỢNG HOTSPOT 64-BIT (VD: record Point(int x, int y))

[A] HotSpot truyền thống (CompressedOops + CompressedClassPointers = ON, Heap < 32 GiB):
+-----------------------------+--------------------+----------+----------+
| Mark Word (8 bytes)         | Klass Ptr (4 B)    | x (4 B)  | y (4 B)  |  --> 20 B -> Padding 4 B = 24 bytes!
+-----------------------------+--------------------+----------+----------+
  0                           8                    12         16         20..24 (8-byte aligned)

[B] Project Lilliput — Compact Object Headers (-XX:+UseCompactObjectHeaders, Java 24 JEP 450 / Java 25 JEP 519):
+--------------------------------------------------+----------+----------+
| Compact Header (8 bytes: Mark bits + 22-bit Klass)| x (4 B)  | y (4 B)  |  --> Đúng 16 bytes! (Giảm 33% RAM)
+--------------------------------------------------+----------+----------+
  0                                                8          12         16
```

**Project Lilliput** (thử nghiệm ở Java 24 — JEP 450, chính thức sản phẩm ở Java 25 — JEP 519) là cuộc đại phẫu phần đầu đối tượng: nó nén cả Mark Word lẫn 22-bit Compressed Klass Pointer vào chung đúng **64 bit (8 byte)**, giảm tiêu thụ heap trung bình 10–20% và tăng mật độ L1/L2 CPU cache đáng kể cho các hệ thống đầy ắp đối tượng nhỏ. Một chi tiết vi kiến trúc khác cũng cần lưu ý là **False Sharing**: khi hai luồng liên tục ghi vào hai trường `volatile` nằm chung một dòng cache 64 byte (cache line), các lõi CPU phải đẩy nhau qua giao thức đồng bộ MESI; JDK nội bộ dùng annotation `@jdk.internal.vm.annotation.Contended` (cần cờ `-XX:-RestrictContended` cho mã ứng dụng) để chèn đệm 128 byte cách ly trường dữ liệu.

## 2. Cấp phát TLAB & Đường ống Tiered JIT Compilation (Interpreter → C1 → C2)

Trái với định kiến phổ biến rằng cấp phát bộ nhớ trên heap JVM rất chậm, thao tác `new Object()` trong HotSpot thực chất nhanh tương đương hoặc nhanh hơn `malloc` của C nhờ **TLAB (Thread-Local Allocation Buffer)**. Mỗi luồng được cấp một lát cắt bộ nhớ riêng trong vùng Eden; khi cấp phát đối tượng nhỏ, luồng chỉ việc thực hiện phép cộng con trỏ (**bump-the-pointer**): kiểm tra `top + size <= end`, tăng `top += size` — mất khoảng 5–10 lệnh máy và hoàn toàn không cần khóa (lock-free).

Về thực thi mã, thay vì biên dịch hết ngay từ đầu, HotSpot áp dụng **Tiered Compilation** (5 tầng, từ 0 đến 4) để cân bằng giữa thời gian khởi động và thông lượng đỉnh:

```text
PIPELINE THỰC THI TIERED COMPILATION TRONG HOTSPOT JVM

  Bytecode (.class)
        │
        ▼
  [Tier 0] Template Interpreter
        │  (đếm invocation counter & backedge counter)
        ▼
  [Tier 3] C1 Client Compiler (Full Profiling)
        │  - Biên dịch nhanh, chèn bộ đếm nhánh (branch profile),
        │    nhận diện kiểu động tại call site (receiver type profile)
        ▼
  [Tier 4] C2 Server Compiler (Sea-of-Nodes IR -> Optimistic Machine Code)
        │  - Method Inlining + Devirtualization (CHA / Bimorphic IC)
        │  - Escape Analysis -> Scalar Replacement & Lock Elision
        │  - Loop Unrolling, Range Check Elimination, Auto-Vectorization (SIMD)
        │
        └─── Nếu giả định suy đoán bị phá vỡ (VD: nạp class con thứ 2) ───►
             [UNCOMMON TRAP -> Speculative Deoptimization]
             Chuyển khung stack mã máy ngược về Interpreter Frame, rồi biên dịch lại!
```

Sức mạnh vượt trội của **C2 JIT** nằm ở **tối ưu hóa suy đoán (Speculative Optimization)** mà trình biên dịch AOT tĩnh (như `clang`/`rustc` không có PGO đầy đủ) khó lòng đạt tới khi làm việc với mã đa hình cao. Khi gọi một phương thức giao diện `shape.area()`, C1 (Tier 3) thu thập hồ sơ cho thấy 100% thời gian đối tượng thực tế đều thuộc lớp `Circle` (**Monomorphic call site**). C2 lập tức khử gọi ảo (devirtualize), **inline thẳng thân hàm `Circle.area()`** vào bên trong vòng lặp của hàm gọi, rồi đặt một phép kiểm tra bảo vệ siêu rẻ (`if (obj.klass != Circle.klass) trap()`) hoặc thậm chí bỏ luôn phép kiểm tra nhờ **CHA (Class Hierarchy Analysis)** nếu `Circle` là cài đặt duy nhất từng được nạp vào JVM. Khi hàm đã được inline, C2 nhìn xuyên qua ranh giới hàm, phát hiện đối tượng tạm không thoát ra ngoài (**Escape Analysis**), xóa bỏ luôn lệnh cấp phát trên heap và giữ thẳng trường `double radius` trong thanh ghi XMM.

Nếu 3 giờ sau, một plugin nạp thêm lớp `Rectangle implements Shape`, CHA bị vô hiệu hóa ngay lập tức: HotSpot kích hoạt **Deoptimization**, dừng luồng tại safepoint, tái dựng lại các stack frame thông dịch từ metadata (OopMap/DebugInfo) và cho biên dịch lại với **Bimorphic Inline Cache**. Đổi lại, nếu một call site gặp từ 3 kiểu cụ thể trở lên (**Megamorphic call site**), C2 từ bỏ inlining và rơi về tra cứu `vtable`/`itable` gián tiếp, gây đứt gãy toàn bộ chuỗi tối ưu phía sau.

```java
// Minh họa tác động của Monomorphic vs Megamorphic & Escape Analysis dưới C2 JIT
public final class JitBehaviorDemo {
    record Vec2(double x, double y) {}

    // Khi gọi đủ nóng (>10.000 lần), C2 thực hiện Escape Analysis -> Scalar Replacement:
    // KHÔNG có bất kỳ đối tượng Vec2 nào được cấp phát trên Heap trong vòng lặp này!
    public static double sumMagnitudes(double[] xs, double[] ys) {
        double total = 0.0;
        for (int i = 0; i < xs.length; i++) {
            Vec2 v = new Vec2(xs[i], ys[i]); // Bị xóa cấp phát hoàn toàn sau C2
            total += Math.hypot(v.x(), v.y());
        }
        return total;
    }
}
```

## 3. Thu gom Rác Hiện đại: Generational ZGC vs G1GC

Bộ thu gom rác mặc định từ Java 9 là **G1GC (Garbage-First)**, nhưng cột mốc kiến trúc thực sự của JVM giai đoạn 2023–2026 là **Generational ZGC** (giới thiệu ở Java 21 — JEP 439, trở thành chế độ duy nhất của ZGC từ Java 23/24 — JEP 474/490). Sự khác biệt giữa hai bộ GC này bắt nguồn trực tiếp từ cơ chế rào chắn (barriers) và cách xử lý di chuyển đối tượng (compaction):

- **G1GC (Region-based, Stop-The-World Evacuation)**: Chia heap thành hàng nghìn vùng kích thước cố định (1–32 MB). G1 dùng **Write Barriers** (cập nhật Card Table và Remembered Sets theo dõi tham chiếu từ Old sang Young) để có thể thu gom từng tập vùng riêng lẻ. Tuy nhiên, pha **di chuyển đối tượng sống (Evacuation)** của G1 vẫn yêu cầu **Stop-The-World (STW)** — dừng mọi luồng ứng dụng để sao chép đối tượng và cập nhật con trỏ. G1 tối ưu cân bằng thông lượng và độ trễ mục tiêu (`-XX:MaxGCPauseMillis=200`), nhưng với heap lớn (64–256 GiB) hoặc áp lực cấp phát cao, các lần dừng STW 50–300 ms (hay thậm chí Full GC kéo dài nhiều giây) vẫn có thể xảy ra.
- **Generational ZGC (Concurrent, Colored Pointers + Load Barriers)**: Tách heap thành Young Generation (chứa đối tượng ngắn hạn chết nhanh theo giả thuyết thế hệ — weak generational hypothesis) và Old Generation, nhưng thực hiện **cả đánh dấu (marking) lẫn di chuyển đối tượng (relocation) hoàn toàn song song với luồng ứng dụng**. Để làm được điều đó mà không cần dừng ứng dụng khi đối tượng đang bị di chuyển sang địa chỉ mới, ZGC mã hóa siêu dữ liệu trạng thái ngay vào các bit cao của con trỏ 64-bit (**Colored Pointers**) và chèn một **Load Barrier** (chỉ vài lệnh máy `test` + nhánh dự đoán đúng >99%) mỗi khi ứng dụng đọc một tham chiếu từ heap. Nếu luồng ứng dụng lỡ đọc một con trỏ cũ đang trỏ vào vùng đang di chuyển, Load Barrier tự động tra bảng chuyển tiếp (forwarding table), lấy địa chỉ mới và **tự sửa (self-heal)** con trỏ ngay lập tức. Kết quả là thời gian dừng STW của Generational ZGC bị giới hạn ở mức **dưới 0.5–1 mili-giây** bất kể heap rộng 4 GiB hay 4 TiB!

:::concept Project Valhalla: Value Classes & Heap Flattening — Mảnh ghép cuối của Bộ nhớ JVM
Dù Project Lilliput giảm Object Header xuống 8 byte và C2 có Scalar Replacement, JVM vẫn mang nhược điểm căn bản khi lưu dữ liệu vào mảng hoặc collection: `Point[]` trong Java hiện tại thực chất là một **mảng con trỏ** trỏ rải rác tới hàng triệu đối tượng `Point` riêng lẻ trên heap (**pointer chasing**), tàn phá bộ nhớ đệm CPU L1/L2 và tiêu tốn hàng chục megabyte header dư thừa. **Project Valhalla** (JEP 401 — Value Classes and Objects, đang tiến vào giai đoạn preview 2025–2026) bổ sung từ khóa `value class` cho phép lập trình viên từ bỏ *object identity* (không có `synchronized`, không so sánh địa chỉ `==`). Khi không có danh tính, HotSpot có thể làm phẳng (**heap flattening**) mảng `Point[]` thành chuỗi byte liên tiếp `[x0, y0, x1, y1, ...]` y hệt `struct Point[]` trong C/Rust và truyền trực tiếp qua thanh ghi CPU — giải quyết tận gốc khoảng cách mật độ dữ liệu giữa JVM và các ngôn ngữ hệ thống.
:::

## 4. Bảng So sánh Nhanh G1GC, Generational ZGC và Shenandoah

| Tiêu chí Kỹ thuật | G1GC (Mặc định) | Generational ZGC (`-XX:+UseZGC`) | Shenandoah GC |
| :--- | :--- | :--- | :--- |
| Pha di chuyển (Relocation) | Stop-The-World (STW) | Song song hoàn toàn (Concurrent) | Song song hoàn toàn (Concurrent) |
| Cơ chế Barrier | Write Barrier (SATB + Card Table) | Colored Pointers + Load/Store Barrier | Load Reference Barrier (Brooks-style) |
| Độ trễ dừng P99.9 | 15 ms – 250 ms (tùy kích thước heap) | **< 1 ms** (độc lập với kích thước heap) | ~1 ms – 5 ms |
| Chi phí CPU & RAM phụ trội | Thấp nhất (tối ưu thông lượng thô) | Cao hơn ~5–10% CPU, cần thêm headroom heap | Tương đương ZGC, không dùng Colored Pointers |
| Phù hợp nhất (2026) | Batch job, ứng dụng thông lượng tối đa | Hệ thống giao dịch, API nhạy cảm độ trễ P99 | Workload cần pause thấp trên heap nhỏ/vừa |

Nắm rõ cách HotSpot vận hành ở tầng Object Header, C1/C2 JIT và ZGC giúp ta lý giải chính xác điều gì xảy ra ở Chương 5, khi hàng triệu Virtual Threads leo lên/xuống carrier threads và giao tiếp thẳng với thư viện C qua Project Panama.
