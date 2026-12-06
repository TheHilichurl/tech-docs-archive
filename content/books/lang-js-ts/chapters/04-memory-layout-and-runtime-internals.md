# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

JavaScript không có con trỏ tường minh, không có `struct` bố trí theo byte, và mọi kiểu tĩnh TypeScript đều đã bốc hơi trước khi động cơ nhìn thấy mã nguồn. Thế nhưng hiệu năng thực tế của một chương trình JS/TS có thể chênh lệch từ **5× đến 50×** chỉ nhờ cách bố trí thuộc tính đối tượng, thứ tự khởi tạo trường, hoặc kiểu phần tử trong mảng. Lý do nằm hoàn toàn ở kiến trúc bên trong **V8** (động cơ của Chrome, Node.js, Deno, Electron và Cloudflare Workers). Chương này giải phẫu trực tiếp cách V8 ánh xạ cú pháp bậc cao xuống thanh ghi CPU, bố cục bộ nhớ nén 4GB, hệ thống Hidden Classes và đường ống JIT 4 tầng.

## 1. Pointer Compression (4GB Cage), Tagged Values: Smi vs HeapObject

Theo đặc tả ECMAScript, mọi giá trị số là IEEE-754 64-bit và mọi biến có thể đổi kiểu bất kỳ lúc nào. Nếu V8 cấp phát một đối tượng trên Heap cho từng con số nguyên đơn giản như biến đếm `i = 0`, tốc độ sẽ sụp đổ vì chi phí cấp phát và bộ đệm CPU cache miss. Để tránh điều đó, V8 dùng kỹ thuật **Pointer Tagging** kết hợp **V8 Pointer Compression** (mặc định trên kiến trúc 64-bit x86-64 và ARM64 từ V8 8.0+).

Trên hệ thống 64-bit, một con trỏ gốc chiếm 8 byte — nhưng phần lớn tiến trình JS (mỗi Isolate) dùng dưới 4GB Heap. V8 dành một vùng không gian địa chỉ ảo liên tục gọi là **V8 Heap Cage 4GB** (căn chỉnh biên 4GB), lưu địa chỉ gốc 32-bit cao vào một thanh ghi chuyên dụng (**Cage Base Register**, ví dụ `r14` trên x86-64 hoặc `x28` trên ARM64). Mọi con trỏ trong Heap khi đó chỉ còn **32-bit (4 byte)** — giảm ~40% dung lượng Heap và tăng mật độ L1/L2 CPU cache.

Bit thấp nhất (LSB — bit 0) của từ 32-bit nén đóng vai trò thẻ phân loại (**Tagged Value**):

```text
+---------------------------------------------------------------+
|  V8 Pointer Compression (64-bit host, 32-bit compressed slot) |
+---------------------------------------------------------------+
|  Smi (Small Integer - 31-bit signed: -1,073,741,824 .. 2^30-1)|
|  [  31-bit signed integer payload  | 0 ]   <-- LSB = 0        |
|  Lưu trực tiếp trong slot/thanh ghi, ZERO heap allocation     |
+---------------------------------------------------------------+
|  HeapObject Pointer (Strong Reference)                        |
|  [ 30-bit 4-byte-aligned offset  | 0 | 1 ] <-- LSB = 1        |
|  Địa chỉ thực = CageBase (r14/x28) + zero_extend(slot) - 1    |
+---------------------------------------------------------------+
|  HeapNumber (khi số thực hoặc vượt 31-bit Smi)                |
|  [ Map ptr (4B) | IEEE-754 double payload (8B) ] = 12B Heap   |
+---------------------------------------------------------------+
```

Hệ quả trực tiếp trên mã nguồn:
- Các số nguyên nằm trong khoảng `[-2^30, 2^30 - 1]` (khoảng ±1,07 tỷ) được lưu nội tuyến dưới dạng **Smi** (Small Integer) — cộng trừ trực tiếp trên thanh ghi mà không chạm tới Heap.
- Ngay khi một số nguyên vượt quá 31 bit (như timestamp `Date.now()` ~ `1.77e12`) hoặc có phần thập phân (`3.14`), V8 phải đóng gói nó thành một **`HeapNumber`** (tốn 12 byte trên Heap trừ khi TurboFan thực hiện unboxing cục bộ trong thanh ghi XMM/FP).
- Do vùng nhớ mỗi Isolate bị giới hạn trong **4GB V8 Heap Cage** (mặc dù `ArrayBuffer` backing stores nằm ngoài cage trong vùng nhớ C++ native), việc đặt `--max-old-space-size` vượt quá ~4096MB trên bản build có Pointer Compression chuẩn sẽ không thể mở rộng Heap object thông thường nếu không biên dịch lại V8 tắt Pointer Compression (đổi lại tốn gấp đôi RAM cho con trỏ).

## 2. Bố cục `JSObject`, Hidden Classes (`Map` / Shape) & Transition Tree

Trong một ngôn ngữ động, nếu mỗi đối tượng `{ x: 1, y: 2 }` đều là một bảng băm (hash table), mỗi phép đọc `obj.x` sẽ phải tính hàm băm chuỗi `"x"`, dò tìm bucket và xử lý đụng độ — chậm hơn hàng chục lần so với truy cập `struct` trong C (`mov eax, [rdi + 12]`).

V8 (kế thừa ý tưởng từ ngôn ngữ Self) giải quyết bài toán này bằng **Hidden Class** — nội bộ V8 gọi là **`Map`** (SpiderMonkey gọi là *Shape*, JavaScriptCore gọi là *Structure*). Mọi `JSObject` trên Heap đều bắt đầu bằng 3 trường header cố định (mỗi trường 4 byte nhờ Pointer Compression, tổng 12 byte):

```text
JSObject trên V8 Heap (Pointer Compression bật):
+---------------------+-------------------------------------------+
| Offset +0  (4B)     | Map pointer -> Hidden Class (Shape)       |
| Offset +4  (4B)     | Properties pointer -> Out-of-object store |
| Offset +8  (4B)     | Elements pointer -> Indexed array backing |
+---------------------+-------------------------------------------+
| Offset +12 (4B)     | In-object property #0 (ví dụ: x = Smi 10) |
| Offset +16 (4B)     | In-object property #1 (ví dụ: y = Smi 20) |
| ...                 | (V8 ước lượng slack tracking khi tạo obj) |
+---------------------+-------------------------------------------+

Map (Hidden Class) giữ DescriptorArray dùng chung:
  Map_M0 {} --("x": offset +12)--> Map_M1 {x} --("y": offset +16)--> Map_M2 {x, y}
```

Khi hai đối tượng được khởi tạo **cùng tập thuộc tính theo đúng cùng một thứ tự**, chúng đi qua cùng một nhánh của **Transition Tree** và trỏ tới **cùng một đối tượng `Map`**. Mọi siêu dữ liệu (tên thuộc tính, offset bộ nhớ, kiểu biểu diễn Smi/Double/Tagged, cờ writable/enumerable) nằm trong `DescriptorArray` của `Map`, còn bản thân thực thể `JSObject` chỉ chứa mảng giá trị thô nằm sát nhau (in-object properties). Nếu thêm thuộc tính vượt quá sức chứa in-object, chúng tràn sang mảng tuyến tính `properties` (fast out-of-object).

Ngược lại, nếu bạn dùng **`delete obj.x`** trên một đối tượng nóng hoặc thêm hàng trăm thuộc tính động tùy tiện, V8 buộc phải chuyển `JSObject` sang **Dictionary Mode (Slow Properties)** — thay `properties` bằng bảng băm `NameDictionary` ngay trên từng đối tượng, phá vỡ toàn bộ lợi ích chia sẻ `Map`.

## 3. Elements Kinds Lattice & Inline Caching (IC) Deopt Cliffs

Thuộc tính đánh chỉ số số nguyên (`0, 1, 2...`) không lưu trong `properties` mà nằm trong con trỏ **`elements`** và được V8 phân loại theo **Elements Kinds** theo một dàn đơn điệu (monotonic lattice — **chỉ có thể đi xuống trạng thái tổng quát hơn, KHÔNG BAO GIỜ tự nâng ngược lại**):

```text
PACKED_SMI_ELEMENTS           [1, 2, 3]          (mảng đặc 31-bit Smi, nhanh nhất)
        | (gán 3.5)
        v
PACKED_DOUBLE_ELEMENTS        [1, 2, 3.5]        (mảng đặc double 64-bit unboxed)
        | (gán "a" hoặc object)
        v
PACKED_ELEMENTS               [1, 2, 3.5, "a"]   (mảng đặc con trỏ tagged)
        | (tạo lỗ hổng: arr[10] = 1 hoặc `delete arr[1]` hoặc `new Array(100)`)
        v
HOLEY_SMI -> HOLEY_DOUBLE -> HOLEY_ELEMENTS      (mỗi phép đọc phải check TheHole + prototype chain!)
```

Một mảng `HOLEY_*` đắt giá hơn nhiều so với `PACKED_*`: mỗi khi đọc một phần tử có giá trị sentinel `the_hole`, V8 không được phép trả `undefined` ngay mà bắt buộc phải kiểm tra tiếp dọc theo `Array.prototype` và `Object.prototype` xem có ai định nghĩa getter tại chỉ số đó hay không!

Cơ chế biến Hidden Classes thành tốc độ gần mã gốc chính là **Inline Caching (IC)**. Tại mỗi vị trí truy cập thuộc tính (`call-site` / bytecode feedback slot) như `p.x`, V8 gắn một **Feedback Vector** ghi nhận các `Map` đã từng đi qua điểm đó:

1. **Uninitialized**: Chưa chạy lần nào.
2. **Monomorphic (1 Map)**: Call-site luôn thấy đúng 1 Hidden Class `M2`. JIT chỉ cần sinh 1 lệnh so sánh `cmp [obj], M2` rồi đọc thẳng `mov eax, [obj + 12]` — tốc độ ngang truy cập struct C.
3. **Polymorphic (2–4 Maps)**: Call-site gặp từ 2 đến 4 Hidden Class khác nhau. JIT sinh một chuỗi kiểm tra tuyến tính `if (map == M2) ... else if (map == M3) ...` — vẫn còn khá nhanh nhưng tăng áp lực nhánh rẽ CPU.
4. **Megamorphic (> 4 Maps)**: Call-site vượt quá ngưỡng 4 hình dạng. V8 bỏ cuộc, không chuyên biệt hóa offset tại chỗ nữa mà rơi xuống tra cứu trong **Global Megamorphic Stub Cache** (hoặc hàm runtime) — hiệu năng rơi thẳng đứng từ **5× đến 20×**.

```ts
// Bẫy Megamorphic & thứ tự khởi tạo Hidden Class
interface Point { x: number; y: number; z?: number }

// XẤU: Thứ tự thuộc tính lộn xộn + gán thiếu trường tạo nhiều Map khác nhau
function makeBadPoints() {
  const a: Record<string, number> = { x: 1, y: 2 };
  const b: Record<string, number> = { y: 2, x: 1 }; // Map khác hẳn a!
  const c: Record<string, number> = { x: 1, y: 2, z: 3 };
  delete a.x;                                       // Rơi xuống Dictionary Mode!
  return [a, b, c];
}

// TỐT: Luôn khởi tạo ĐẦY ĐỦ thuộc tính theo ĐÚNG THỨ TỰ (dùng undefined thay vì bỏ qua/delete)
class FastPoint {
  x: number;
  y: number;
  z: number | undefined;
  constructor(x: number, y: number, z: number | undefined = undefined) {
    this.x = x;
    this.y = y;
    this.z = z;
  }
}

// Call-site `p.x + p.y` luôn giữ trạng thái Monomorphic 100%
function sumXY(points: readonly FastPoint[]): number {
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    total += points[i]!.x + points[i]!.y;
  }
  return total;
}
```

:::concept Speculative Optimization & Vách đá Deoptimization (Deopt Cliff)
Trình biên dịch tối ưu hóa của V8 không bao giờ biết trước kiểu dữ liệu (vì TypeScript đã bị xóa sạch!). Nó **đặt cược (speculate)** dựa trên thống kê từ Feedback Vector: *"Tại dòng này, 10.000 lần trước `a` và `b` đều là `Smi` và `obj` luôn có `Map_M2`"*. Nó sinh mã máy cực nhanh kèm các lệnh bảo vệ (**Type Guard** như `CheckSmi`, `CheckMaps`). Nếu ở lần gọi thứ 10.001, ai đó truyền vào một chuỗi hoặc một đối tượng có `Map` khác, lệnh bảo vệ thất bại và kích hoạt **Deoptimization (Deopt)**: V8 phải dựng lại toàn bộ ngăn xếp khung thông dịch từ thanh ghi CPU, vứt bỏ mã máy đã tối ưu, và nhảy ngược về thông dịch bytecode trong Ignition. Nếu một hàm bị rơi vào vòng lặp tối ưu hóa rồi deopt liên tục (*deopt loop*), hiệu năng sụt giảm nghiêm trọng.
:::

## 4. Đường ống Thực thi 4 Tầng của V8 & Orinoco Garbage Collector

Để cân bằng giữa **thời gian khởi động cực nhanh** (cold start) và **thông lượng cực đại** cho vòng lặp nóng (peak throughput), V8 hiện đại (2024–2026) vận hành một đường ống biên dịch **4 tầng (4-Tier Execution Pipeline)** đầy tinh vi:

```text
Source JS ─► Parser ─► AST ─► [1. Ignition] (Register-based Bytecode Interpreter + thu Feedback)
                                    │ (hàm chạy ấm)
                                    ▼
                             [2. Sparkplug] (Baseline JIT: dịch thẳng Bytecode -> Machine Code 1:1, không IR)
                                    │ (hàm chạy nóng hơn)
                                    ▼
                             [3. Maglev]    (Mid-tier SSA CFG JIT: tối ưu nhanh dựa trên Feedback, compile cực lẹ)
                                    │ (vòng lặp cực nóng / CPU-bound dài hạn)
                                    ▼
                             [4. TurboFan / Turboshaft] (Top-tier Optimizing JIT: Inlining, Escape Analysis,
                                                         Load Elimination, Unboxing, Register Allocation)
                                    │
                                    └──(Type Guard thất bại / Deopt)──► quay về [1. Ignition]
```

Điểm sáng kiến trúc lớn nhất giai đoạn gần đây là sự xuất hiện của **Maglev** (lấp khoảng trống giữa Sparkplug quá thô sơ và TurboFan biên dịch tốn CPU) và việc chuyển đổi backend tối ưu hóa từ đồ thị Sea-of-Nodes cồng kềnh sang **Turboshaft** (CFG-based IR giúp tốc độ biên dịch nhanh hơn ~2× và dễ bảo trì hơn cho SIMD/Wasm/JS). Đặc biệt, **Escape Analysis** trong TurboFan cho phép **Scalar Replacement**: nếu một đối tượng tạm như `{ x, y }` được cấp phát bên trong vòng lặp nóng nhưng không bao giờ "thoát" (escape) ra ngoài phạm vi hàm, TurboFan loại bỏ hoàn toàn phép cấp phát Heap và đặt trực tiếp `x`, `y` vào thanh ghi CPU.

Về quản lý bộ nhớ, V8 vận hành bộ thu gom rác phân thế hệ **Orinoco**:
- **Young Generation (New Space, vài MB–vài chục MB)**: Chứa đối tượng ngắn hạn theo giả thuyết phân thế hệ (*generational hypothesis* — hầu hết đối tượng chết rất sớm). Sử dụng thuật toán **Scavenger** (Cheney semi-space copy song song trên nhiều luồng phụ, hoặc **MinorMS** — concurrent mark-sweep cho Young Gen trong V8 mới) giúp cấp phát bằng phép tăng con trỏ tuyến tính (*bump-pointer allocation*) chỉ mất vài chu kỳ CPU.
- **Old Generation (Old Space)**: Đối tượng sống sót qua hai chu kỳ Young GC được thăng hạng (*promoted*) lên Old Space. Orinoco dùng **Concurrent & Incremental Mark-Sweep-Compact** kết hợp **Write Barriers** (mỗi phép ghi con trỏ từ Old sang Young cập nhật *Remembered Set*) để hầu hết quá trình đánh dấu và quét diễn ra song song trên background threads, giữ độ trễ dừng thế giới (**Stop-the-World pause**) thường chỉ ở mức dưới vài mili giây — ngoại trừ khi Heap phình sát trần 4GB hoặc chứa hàng triệu đối tượng sống sót lâu dài gây áp lực Old Gen GC liên tục.
