# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để hiểu vì sao hai đoạn mã Swift trông gần như giống hệt nhau lại có thể chênh lệch hiệu năng hàng chục lần, kỹ sư cần nhìn xuyên qua cú pháp bậc cao xuống biểu diễn vật lý trong bộ nhớ (memory layout), kiến trúc **Automatic Reference Counting (ARC)** với bảng phụ yếu (side table), cấu trúc **Existential Container 40 byte**, và đường ống biên dịch từ **SIL (Swift Intermediate Language)** sang mã máy LLVM AOT.

## 1. Bố cục Bộ nhớ: Value Type trên Stack vs `HeapObject` trên Heap

Mọi kiểu `struct` và `enum` thuần túy trong Swift đều được bố trí phẳng (inline), không có con trỏ bảng phương thức ảo (vtable) hay tiêu đề đối tượng (object header). Khi khai báo một biến cục bộ `struct Point { var x, y: Double }`, 16 byte của `Point` nằm trực tiếp trên thanh ghi CPU hoặc khung stack. Swift còn tự động **tái sắp xếp các trường (field reordering)** của `struct` thuần Swift để giảm padding căn lề (tương tự Rust `repr(Rust)`), trừ khi kiểu đó được đánh dấu tương thích bố cục C.

Ba đại lượng nền tảng có thể truy vấn trực tiếp qua `MemoryLayout<T>`:
- `size`: số byte thực tế cần để lưu dữ liệu của `T`.
- `alignment`: yêu cầu căn lề địa chỉ bộ nhớ (lũy thừa của 2).
- `stride`: khoảng cách tính bằng byte giữa hai phần tử liền kề trong một mảng liên tục `[T]` (luôn là bội số của `alignment`).

Đối với `enum` có dữ liệu đính kèm (associated values), kích thước bằng payload lớn nhất cộng thêm các bit thẻ phân biệt (tag). Tuy nhiên, nếu kiểu payload có **extra inhabitants** (các tổ hợp bit không hợp lệ của kiểu đó — ví dụ địa chỉ `0x0..0xFFF` trên con trỏ lớp 64-bit, hoặc giá trị `2..255` trên `Bool`), trình biên dịch nhồi thẻ `enum` trực tiếp vào những bit dư này. Kết quả là `MemoryLayout<Optional<AnyObject>>.size == 8` và `MemoryLayout<Optional<Bool>>.size == 1` — hoàn toàn không tốn thêm byte nào.

Ngược lại, mọi thực thể `class` (reference type) đều được cấp phát trên heap qua `swift_allocObject` với **tiêu đề cố định 16 byte (`HeapObject`)** trên kiến trúc 64-bit:

```text
+-------------------------------------------------------------------+
|                 Swift HeapObject (64-bit Layout)                  |
+---------------------------------+---------------------------------+
| Offset +0x00 (8 bytes)          | Offset +0x08 (8 bytes)          |
| metadata / isa pointer          | InlineRefCounts (64-bit atomic) |
| -> trỏ tới TypeMetadata + VTable| [flags | strongRC | unownedRC]  |
+---------------------------------+---------------------------------+
| Offset +0x10 ... (Stored Properties được căn lề & sắp xếp)        |
+-------------------------------------------------------------------+

Khi đối tượng có ít nhất 1 tham chiếu `weak` (Lazy Side-Table Allocation):
+---------------------------------+---------------------------------+
| Offset +0x00: metadata pointer  | Offset +0x08: [bit62=1 | ptr*]  |
+---------------------------------+----------------|----------------+
                                                   v
                        +-------------------------------------------+
                        | HeapObjectSideTableEntry (32 bytes)       |
                        | - object pointer (8B)                     |
                        | - strongRC + unownedRC + flags (8B)       |
                        | - weakRC (4B) + padding (4B)              |
                        +-------------------------------------------+
```

## 2. ARC Tất định, Bộ đếm Nguyên tử & Chi phí Weak Side-Table

Khác với Garbage Collector (GC) theo vết chạy định kỳ kiểu JVM hay Go, Swift dùng **Automatic Reference Counting (ARC)** tất định: trình biên dịch chèn các lời gọi `swift_retain` và `swift_release` tại các điểm vòng đời trong pha SIL, và khi bộ đếm chạm 0, `deinit` chạy ngay lập tức trên luồng cuối cùng thả tham chiếu. Không có pha "stop-the-world" và độ trễ đuôi (tail latency) ổn định cao.

Tuy nhiên, ARC không hề miễn phí. Mọi đối tượng Swift có thể được chia sẻ giữa nhiều luồng (trừ khi chứng minh cô lập tĩnh), nên thao tác tăng/giảm `InlineRefCounts` trên từ 64-bit thứ hai của `HeapObject` phải sử dụng **chỉ thị nguyên tử phần cứng** (`LOCK XADD` / `CMPXCHG` trên x86-64 hoặc `LDADDAL` / `CASAL` trên ARM64). Khi nhiều lõi CPU cùng giữ và thả tham chiếu đến một đối tượng nóng (hot shared object), đường đệm bộ nhớ cache L1/L2 (cache line 64 byte chứa header đối tượng) bị kéo qua lại liên tục theo giao thức đồng bộ cache MESI (**cache-line bouncing**).

Cơ chế xử lý `weak` và `unowned` của Swift là một thiết kế kỹ thuật đáng chú ý với **5 trạng thái vòng đời** (`Live` → `Deiniting` → `Deinited` → `Freed` → `Dead`):
1. **`unowned` (tham chiếu không sở hữu)**: Tăng trường `unownedRC` ngay trong 64-bit `InlineRefCounts` mà **không cấp phát thêm bộ nhớ**. Khi `strongRC == 0`, đối tượng chạy `deinit` (chuyển sang trạng thái `Deinited`), nhưng vùng nhớ `HeapObject` vẫn **chưa được trả về allocator** cho đến khi `unownedRC == 0` để mọi truy cập `unowned` sau đó có thể đọc trạng thái và dừng an toàn (trap) thay vì gây lỗi use-after-free.
2. **`weak` (tham chiếu yếu)**: Ở lần đầu tiên tạo tham chiếu `weak`, runtime cấp phát lười một cấu trúc **Side Table (`HeapObjectSideTableEntry`)** riêng trên heap, di chuyển các bộ đếm sang side table, và ghi con trỏ trỏ tới side table vào ô `InlineRefCounts` của đối tượng gốc (đánh dấu bit cờ `UseSlowRC`). Tham chiếu `weak` trỏ trực tiếp tới side table thay vì đối tượng gốc. Nhờ vậy, khi `strongRC == 0`, bộ nhớ đối tượng lớn (có thể vài KB hoặc MB) được giải phóng hoàn toàn ngay cả khi các tham chiếu `weak` vẫn tồn tại; chỉ còn lại side table 32 byte cho đến khi `weakRC == 0`. Đổi lại, mọi lần giải tham chiếu `weak` đều phải đi qua một bước gián tiếp con trỏ bổ sung và thao tác nguyên tử.

```swift
// Minh họa trực quan kích thước thực tế trong bộ nhớ bằng MemoryLayout
final class NodeClass {
    var id: Int64 = 0     // 8B
    var active: Bool = false // 1B (+7B padding -> 16B payload + 16B header = 32B trên heap)
}

struct CompactStruct {
    var a: UInt8 = 1      // 1B
    var b: Int64 = 2      // 8B
    var c: UInt8 = 3      // 1B
    // Trình biên dịch tự sắp xếp lại: [b: 8B][a: 1B][c: 1B][pad: 6B] -> size=10, stride=16
}

protocol Drawable { func draw() }
struct SmallShape: Drawable { var x, y, z: Double; func draw() {} }          // 24B -> vừa inline buffer
struct LargeShape: Drawable { var a, b, c, d: Double; func draw() {} }       // 32B -> tràn sang heap!

func inspectLayouts() {
    print("CompactStruct: size=\(MemoryLayout<CompactStruct>.size), stride=\(MemoryLayout<CompactStruct>.stride)")
    print("Optional<NodeClass>: size=\(MemoryLayout<NodeClass?>.size)")      // 8 bytes (extra inhabitant!)
    print("any Drawable: size=\(MemoryLayout<any Drawable>.size)")           // 40 bytes (5 words)
    print("SmallShape: \(MemoryLayout<SmallShape>.size)B vs LargeShape: \(MemoryLayout<LargeShape>.size)B")
}
```

## 3. Existential Container vs Generics Specialization

Một trong những cơ chế quan trọng nhất cần hiểu rõ ở tầng máy của Swift là sự khác biệt giữa **Existential (`any Protocol`)** và **Generic (`<T: Protocol>` / `some Protocol`)**.

Khi một biến có kiểu `any Drawable`, trình biên dịch không biết tại biên dịch kiểu cụ thể nào sẽ nằm bên trong (`SmallShape` 24 byte hay `LargeShape` 32 byte). Để mọi phần tử trong mảng `[any Drawable]` có cùng kích thước đồng nhất, Swift đóng gói mỗi giá trị vào một **Existential Container** kích thước cố định **5 từ máy (40 byte trên 64-bit)**:

```text
+-------------------------------------------------------------------+
|            Existential Container for `any Protocol` (40B)         |
+-------------------------------------------------------------------+
| Word 0 (8B) | Inline Value Buffer [0..7]   (hoặc Heap Box Ptr*)   |
| Word 1 (8B) | Inline Value Buffer [8..15]                         |
| Word 2 (8B) | Inline Value Buffer [16..23]                        |
+-------------------------------------------------------------------+
| Word 3 (8B) | Value Witness Table (VWT) pointer                   |
|             | -> allocate, copy, destroy, size, stride, align     |
+-------------------------------------------------------------------+
| Word 4 (8B) | Protocol Witness Table (PWT) pointer                |
|             | -> con trỏ hàm tới các phương thức của Protocol     |
+-------------------------------------------------------------------+
(* Mỗi protocol ghép thêm trong `any P & Q` tốn thêm 1 word PWT = +8B)
```

Quy tắc **3-word Inline Buffer (24 byte)** tạo ra một ranh giới hiệu năng sắc bén:
- Nếu kiểu cụ thể có kích thước $\le 24$ byte và căn lề $\le 8$ byte (`SmallShape`), giá trị nằm gọn trong 3 từ đầu tiên của container — **không cấp phát heap**.
- Chỉ cần thêm **1 byte** vượt ngưỡng 24 byte (`LargeShape`, 32 byte), Value Witness Table sẽ tự động gọi `swift_allocObject` cấp phát một hộp trung gian trên heap (có kèm bộ đếm ARC!) và chỉ lưu con trỏ 8 byte vào Word 0. Một mảng 100.000 phần tử `[any Drawable]` khi đó bất ngờ biến thành 100.000 lần cấp phát heap nhỏ lẻ kèm 100.000 lượt ARC retain/release khi sao chép mảng!

Ngược lại, với hàm Generic `func render<S: Drawable>(_ shape: S)` (hoặc `some Drawable`):
- Khi biên dịch trong cùng module (hoặc bật Whole-Module Optimization / đánh dấu `@inlinable`), trình biên dịch thực hiện **Generic Specialization** (monomorphization): sinh ra phiên bản mã máy riêng cho từng kiểu cụ thể `render_SmallShape` và `render_LargeShape`, loại bỏ hoàn toàn cả VWT lẫn PWT, và cho phép LLVM inline thân hàm `draw()` trực tiếp vào vòng lặp.
- Nếu hàm generic nằm ở một module nhị phân khác mà không được đánh dấu `@inlinable` (đặc biệt ở chế độ Library Evolution), Swift sử dụng cơ chế **reified generics** bằng cách truyền ẩn hai con trỏ `TypeMetadata` và `PWT` trong thanh ghi hàm — vẫn tránh được cấp phát Existential Container 40 byte nhưng phải gọi gián tiếp qua witness table thay vì inline.

:::concept SIL (Swift Intermediate Language) — Lớp IR Hiểu Ngữ nghĩa Giá trị & ARC
Khác với C/C++ đi thẳng từ Clang AST xuống LLVM IR, trình biên dịch `swiftc` chèn một tầng trung gian chuyên biệt là **SIL** (biểu diễn SSA định kiểu cao) trước khi hạ xuống LLVM IR. Lý do mang tính sống còn: ở tầng LLVM IR, cấu trúc `Array`, `Optional`, quy tắc `borrowing`/`consuming` và các lời gọi `swift_retain`/`swift_release` đã bị hạ thành phép toán con trỏ và hàm C mờ đục mà LLVM không thể phân tích an toàn. Tại tầng SIL, trình biên dịch thực hiện:
1. **Definite Initialization** và kiểm tra **Ownership SSA (OSSA)** cho kiểu `~Copyable` và `sending`.
2. **ARC Optimizer**: triệt tiêu các cặp `retain`/`release` dư thừa, nâng `retain` ra ngoài vòng lặp, và chuyển quy ước truyền tham số từ `+1` (owned) sang `+0` (guaranteed/borrowed).
3. **Devirtualization & Generic Specialization**: thay đổi lời gọi vtable/PWT thành lời gọi trực tiếp (static call) trước khi bàn giao mã sạch cho backend LLVM tối ưu hóa thanh ghi và vector hóa SIMD.
:::

## 4. Đường ống Biên dịch AOT, Calling Convention & Ổn định ABI

Swift là ngôn ngữ biên dịch **AOT (Ahead-of-Time)** thuần túy không có máy ảo (VM) hay JIT runtime:

```text
Swift Source (.swift)
   │  [Parser + SwiftSyntax]
   ▼
Type-Checked AST  ◄── [Constraint Solver & Macro Expansion Plugins]
   │  [SILGen]
   ▼
Raw SIL           ──► [Definite Init, Ownership/Move Checking, Concurrency Isolation]
   │
   ▼
Canonical SIL     ──► [Generic Specialization, Devirtualization, ARC Opt, Inlining]
   │  [IRGen]
   ▼
LLVM IR (.ll)     ──► [LLVM Passes: SROA, Loop Vectorize, RegAlloc, LTO]
   │
   ▼
Native Machine Code (Mach-O / ELF / PE-COFF)
```

Từ Swift 5 trên nền tảng Apple (Darwin), Swift đạt **ABI Stability** với quy ước gọi riêng **`swiftcc`** được tích hợp vào LLVM. Thay vì dùng chung quy ước C (`ccc`), `swiftcc` dành riêng thanh ghi phần cứng cho con trỏ ngữ cảnh phương thức (`swiftself` — `x20` trên ARM64, `r13` trên x86-64), thanh ghi lỗi trả về (`swifterror` — `x21`/`r12`) giúp cơ chế `throws` không tốn lệnh nhánh phụ khi thành công, và con trỏ khung tác vụ bất đồng bộ (`swiftasync` — `x22`/`r14`) phục vụ trực tiếp cho Swift Concurrency.

```swift
// Gợi ý trình biên dịch chuyên biệt hóa qua ranh giới module hoặc tối ưu vòng lặp nóng
@inlinable
public func dotProduct<C: RandomAccessCollection>(
    _ lhs: C,
    _ rhs: C
) -> Double where C.Element == Double {
    precondition(lhs.count == rhs.count)
    var sum = 0.0
    var i = lhs.startIndex
    var j = rhs.startIndex
    while i < lhs.endIndex {
        sum += lhs[i] * rhs[j]
        lhs.formIndex(after: &i)
        rhs.formIndex(after: &j)
    }
    return sum
}
```

Với `@inlinable`, thân hàm SIL của `dotProduct` được xuất trực tiếp vào tệp `.swiftmodule`, cho phép module khách chuyên biệt hóa nó cho `[Double]` hoặc `ContiguousArray<Double>` và để LLVM tự động vector hóa bằng tập lệnh NEON/AVX2. Đánh đổi của quyết định này là phần cài đặt trở thành một phần cam kết ABI công khai — một chủ đề chúng ta sẽ phân tích sâu hơn ở góc độ kiến trúc tại Chương 6.
