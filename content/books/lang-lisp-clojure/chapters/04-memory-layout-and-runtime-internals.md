# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để hiểu vì sao một hàm Common Lisp biên dịch bằng **SBCL** có thể chạy tiệm cận tốc độ C trên thanh ghi CPU trong khi **Clojure** lại đánh đổi một phần băng thông bộ nhớ để đổi lấy tính bất biến an toàn đa luồng trên **JVM**, ta phải mổ xẻ trực tiếp cách từng runtime ánh xạ S-expression xuống thanh ghi, ngăn xếp, cấu trúc object header trên heap và bộ thu gom rác (GC).

## 1. Biểu diễn Giá trị: Tagged Pointers (SBCL/Chez) vs JVM Object Headers (Clojure)

Vì họ Lisp mang kiểu động tại runtime, mọi giá trị di chuyển qua biến hoặc thanh ghi phải tự mang danh tính kiểu của nó. Hai kiến trúc thực thi giải quyết bài toán này theo hai hướng đối lập:

### SBCL & Chez Scheme: Pointer Tagging ở các bit thấp (Lowtag)
Trên kiến trúc 64-bit (x86-64/ARM64), mọi đối tượng cấp phát trên heap trong SBCL đều được căn chỉnh (aligned) ở ranh giới **16 byte** (4 bit thấp nhất của địa chỉ bộ nhớ luôn bằng `0000`). SBCL tận dụng chính 4 bit thấp này (gọi là **lowtag**) để mã hóa kiểu trực tiếp ngay trong từ máy 64-bit (`descriptor`) mà không cần giải tham chiếu bộ nhớ:

```text
=== Biểu diễn Descriptor 64-bit trong SBCL (x86-64) ===

[ 63 bit giá trị số nguyên có dấu                     | 0 ] -> Fixnum (63-bit unboxed immediate!)
[ 56 bit mã Unicode / ký tự                  | 01001001 ] -> Character immediate (không cấp phát heap)
[ 60 bit địa chỉ căn chỉnh 16-byte           |   0111   ] -> List Pointer (Cons cell: [CAR 8B | CDR 8B])
[ 60 bit địa chỉ căn chỉnh 16-byte           |   0011   ] -> Instance Pointer (CLOS object / Struct)
[ 60 bit địa chỉ căn chỉnh 16-byte           |   1111   ] -> Other Pointer (Vector, String, Bignum, Float)
[ 60 bit địa chỉ căn chỉnh 16-byte           |   1011   ] -> Function Pointer (Closure / Simple-fun)
```

Thiết kế lowtag mang lại hai hệ quả hiệu năng khổng lồ:
1. **Fixnum và ký tự không bao giờ cấp phát heap**: Phép cộng hai `fixnum` (`(+ a b)`) biên dịch thẳng thành duy nhất một lệnh `ADD rax, rdx` (vì bit tag là `0`, cộng hai số đã dịch trái 1 bit tự động cho kết quả đúng có bit tag `0`) kèm kiểm tra cờ tràn `JO` để chuyển sang nhánh `bignum`.
2. **Cons cell không có Object Header**: Vì bản thân con trỏ đã mang tag `0111` (list pointer), một cặp `(cons a d)` chỉ chiếm đúng **16 byte** (8 byte `CAR` + 8 byte `CDR`) trên heap — không tốn một byte header nào! Chỉ các đối tượng trỏ bởi `other-pointer` hoặc `instance-pointer` mới có header word 8 byte (widtag + length/layout) ở đầu vùng nhớ.

### Clojure trên JVM: Object Header 12–16 byte & Compressed Oops
Clojure kế thừa hoàn toàn mô hình bộ nhớ của HotSpot JVM. Trên JVM 64-bit (với `-XX:+UseCompressedOops` mặc định cho heap dưới 32 GB), mọi đối tượng tham chiếu đều mang **Object Header 12 byte** (8 byte Mark Word chứa hash/lock/GC age + 4 byte Compressed Klass Pointer trỏ tới bảng kiểu vtable) và được đệm căn chỉnh theo bội số 8 byte. Do đó, một nút `Cons` trong Clojure tốn tối thiểu **24 byte** (12B header + 4B `_first` + 4B `_more` + 4B `_meta`), gấp 1.5 lần SBCL. Để tránh chi phí boxing các số `java.lang.Long` (16 byte mỗi số), trình biên dịch Clojure sinh ra các giao diện chuyên biệt `clojure.lang.IFn$LL` / `IFn$DDD` cho phép hàm có type hint `^long` và `^double` nhận/trả thẳng kiểu nguyên thủy 64-bit trên thanh ghi CPU mà không bọc thành đối tượng heap.

## 2. Pipeline Biên dịch: SBCL Native (IR1/IR2) & CLOS Dispatch vs Clojure Bytecode & HotSpot JIT

### SBCL (Python Compiler) và Unboxing Tĩnh Cục bộ
Trình biên dịch lõi của SBCL (có tên lịch sử là *Python*, ra đời trước ngôn ngữ Python) không sử dụng trình thông dịch bytecode cho mã biên dịch: mọi biểu mẫu nạp vào REPL đều được biên dịch thẳng xuống **mã máy gốc x86-64/ARM64** qua 4 pha:
1. **Macroexpansion → IR1 (Continuation-Passing Flow Graph)**: Thực hiện suy diễn kiểu luồng dữ liệu (dataflow type inference) và lan truyền hằng số. Nếu bạn khai báo `(type (simple-array double-float (*)) a)`, IR1 suy diễn được mọi biểu thức con đều là `double-float` và kiểm tra tính hợp lệ tại biên giới hàm.
2. **Representation Selection**: Quyết định giữ các biến trung gian ở dạng **unboxed** ngay trong thanh ghi `XMM0–XMM15` (SSE/AVX) hoặc thanh ghi đa dụng thay vì gắn lowtag, chỉ box lại khi giá trị thoát ra ngoài phạm vi hàm.
3. **IR2 (Virtual Operations — VOPs) & Register Allocation**: Ánh xạ phép toán trừu tượng sang tập lệnh kiến trúc đích bằng thuật toán tô màu đồ thị (graph coloring) trên stack/registers.
4. **CLOS Multiple Dispatch Optimization**: Gọi hàm generic CLOS `(collide? a b)` không thực hiện duyệt cây kế thừa tốn kém mỗi lần gọi. SBCL biên dịch một **Discriminating Function** động kèm bảng băm **Inline Cache** khóa theo bộ `(layout-id(a), layout-id(b))`: trong trường hợp trúng cache (99% đường dẫn nóng), chi phí phân phối đa tham số chỉ tốn một vài lệnh tra cứu mảng bảng băm O(1) và nhảy gián tiếp.

### Clojure Compiler → JVM Bytecode → HotSpot C2 JIT
Trình biên dịch Clojure (viết bằng Java trong `clojure.lang.Compiler`) chuyển đổi AST sang JVM bytecode bằng thư viện ASM **trực tiếp trong bộ nhớ** (không qua mã nguồn Java trung gian):
- **Mỗi hàm `fn` / `defn` biên dịch thành một lớp JVM riêng** kế thừa `clojure.lang.AFunction` (triển khai `IFn`). Biến lexical bị bắt giữ (captured) trong closure trở thành các trường `final` trên thể hiện lớp đó.
- **Var Indirection**: Mọi lời gọi hàm toàn cục `(foo x)` mặc định biên dịch thành `Var.getRawRoot().invoke(x)` — đọc con trỏ từ đối tượng `Var` trước khi gọi. Điều này làm cho REPL live-reloading hoạt động tức thời (sửa định nghĩa `foo` chỉ cần trỏ lại `root` trong `Var`), nhưng ngăn chặn HotSpot C2 inline hoàn toàn nếu không bật cờ biên dịch **`-Dclojure.compiler.direct-linking=true`**. Khi bật direct-linking trong bản build sản xuất, Clojure phát sinh lệnh `invokestatic` trực tiếp vào phương thức tĩnh của lớp hàm, mở khóa toàn bộ khả năng inlining và escape analysis của HotSpot C2 JIT.

## 3. Giải phẫu Clojure Persistent Structures: 32-way HAMT, Structural Sharing & Transients

Trái tim kỹ thuật giúp Clojure đạt hiệu năng thực tế cao dù **mọi tập hợp đều bất biến** chính là cấu trúc cây phân nhánh 32 chiều (**32-way branching trie**) được Rich Hickey thiết kế dựa trên công trình của Phil Bagwell (**HAMT — Hash Array Mapped Trie**).

```text
=== Structural Sharing trong PersistentVector (32-way Radix Trie + Tail) ===

Phiên bản v1 (1050 phần tử)            Phiên bản v2 = (assoc v1 35 :NEW)
      [ Root v1 ]                              [ Root v2 ] (cấp phát mới!)
       /   |   \                                /   |    \
      /    |    \______________________        /    |     \
     v     v                           v      v     |      \ (chia sẻ nguyên bản!)
  [Node A] [Node B]  <--- chia sẻ --- [Node A]   [Node B'] (cấp phát mới!)
  (0..31)  (32..63)                              (32..63)
              |                                     |
          v[35]=:OLD                           v[35]=:NEW

  * Toàn bộ 30 nhánh con khác của Root và mọi lá không nằm trên đường dẫn
    từ Root -> Node B đều được chia sẻ (Structural Sharing) với chi phí 0 byte!
  * Độ sâu tối đa cho 1 tỷ phần tử: log_32(10^9) = 6 mức (O(1) hiệu dụng).
```

### Cơ chế Bitmap Nén trong `PersistentHashMap` (HAMT)
Nếu mỗi nút trong `PersistentHashMap` cấp phát đủ mảng 32 con trỏ dù chỉ chứa 2 khóa, bộ nhớ sẽ bị lãng phí trầm trọng. Thay vào đó, mỗi nút `BitmapIndexedNode` chỉ chứa:
1. Một số nguyên 32-bit `int bitmap`: bit thứ $k$ bằng `1` nếu khe thứ $k$ (tính bằng cách cắt từng lát **5 bit** của mã băm 32-bit của khóa: `(hash >>> shift) & 0x1f`) đang có dữ liệu.
2. Một mảng đặc `Object[] array` có kích thước **đúng bằng số bit `1`** nhân 2 (cặp key/val).

Để tìm chỉ số thực trong mảng đặc từ vị trí bit `bit = 1 << ((hash >>> shift) & 0x1f)`, JVM thực thi chỉ thị phần cứng CPU đơn chu kỳ `POPCNT` thông qua:
```java
// Trích lược lõi tra cứu chỉ số mảng nén trong Clojure BitmapIndexedNode
int bit = 1 << ((hash >>> shift) & 0x1f);
if ((bitmap & bit) == 0) return null; // Không tồn tại khóa
int idx = Integer.bitCount(bitmap & (bit - 1)); // 1 lệnh CPU POPCNT!
Object keyOrNull = array[2 * idx];
Object valOrNode = array[2 * idx + 1];
```

### Tối ưu hóa Tail & Transients cho Tải Ghi Lớn
- **Tail Optimization trong `PersistentVector`**: 32 phần tử cuối cùng của vector được lưu trong một mảng phẳng `Object[] tail` gắn trực tiếp vào đầu vector. Do đó, thao tác thêm vào cuối `(conj v x)` trong 31/32 trường hợp **không hề đụng vào cây trie** mà chỉ sao chép mảng tail tối đa 32 phần tử (nhanh tương đương $O(1)$).
- **Transients (`transient` / `conj!` / `persistent!`)**: Khi xây dựng một vector hoặc map 1 triệu phần tử trong một vòng lặp cục bộ, việc cấp phát path-copy ở mỗi bước là thừa thãi vì không ai khác có tham chiếu đến các phiên bản trung gian. Hàm `(transient coll)` gắn một thẻ sở hữu `AtomicReference<Thread> edit` (lưu luồng sở hữu hiện tại) vào nút gốc. Mọi thao tác `conj!`/`assoc!` kiểm tra xem nút cần sửa có mang đúng token `edit` không: nếu đúng thì **ghi đè trực tiếp tại chỗ (in-place mutation)** không cấp phát mảng mới; nếu không (nút thuộc bản gốc) thì mới copy một lần duy nhất và gắn token `edit`. Khi gọi `(persistent! t)`, trường `edit` bị xóa về `null`, lập tức khóa cứng toàn bộ cấu trúc trở lại thành bất biến trong $O(1)$ không cần sao chép dữ liệu!

```clojure
;; === Clojure: So sánh xây dựng Persistent thuần vs Transient (In-place cục bộ) ===
(defn build-index-map ^clojure.lang.IPersistentMap [items]
  (let [t (transient {})]
    (loop [xs (seq items)
           acc t]
      (if xs
        (let [item (first xs)]
          (recur (next xs) (assoc! acc (:id item) item)))
        ;; O(1): Xóa cờ `edit`, đóng băng hoàn toàn thành PersistentHashMap bất biến
        (persistent! acc)))))
```

## 4. Thu gom Rác (GC) & Sức ép Cấp phát của Cấu trúc Bất biến

Sự khác biệt về bộ thu gom rác giữa hai thế giới phản ánh trực tiếp tải bộ nhớ đặc thù:
- **SBCL (GENCGC & Mark-Region GC)**: SBCL sử dụng bộ thu gom rác phân thế hệ **GENCGC** (Generational Mostly-Conservative trên x86-64 do quét bảo thủ khung stack C/Lisp và thu gom chính xác trên heap) với 6 thế hệ và cơ chế đóng băng vùng nhớ tĩnh (static/read-only space) khi lưu Lisp Image. Từ SBCL 2.4+, bộ thu gom **Mark-Region GC** song song tùy chọn giúp giảm mạnh độ trễ dừng (pause time) trên máy nhiều nhân.
- **Clojure trên JVM (G1GC & Generational ZGC trên JDK 21/25)**: Mô hình lập trình bất biến của Clojure tạo ra **tốc độ cấp phát đối tượng ngắn hạn cực cao** (allocation churn: các nút trung gian path-copy, đối tượng `LazySeq` chunked, closure tạm). Đây lại chính là kịch bản mà **TLAB (Thread-Local Allocation Buffer)** và thuật toán thu gom phân thế hệ của JVM tối ưu xuất sắc nhất: cấp phát một đối tượng trên TLAB chỉ tốn một phép cộng con trỏ (bump-the-pointer, tương đương vài chu kỳ CPU), và thế hệ trẻ (Eden/Young Gen) dọn sạch hàng triệu nút chết mà không cần quét từng đối tượng chết (chỉ sao chép các đối tượng còn sống). Với **Generational ZGC** trên JDK 21/25, các hệ thống Clojure độ trễ thấp đạt pause time dưới **1 mili-giây** ngay cả với heap hàng chục GB.

:::concept Tại sao phân nhánh 32 chiều (5 bit/mức) là "điểm vàng" phần cứng của HAMT?
Tại sao Clojure chọn hệ số phân nhánh 32 thay vì cây nhị phân (2 nhánh) hay cây 64 nhánh?
- **Cây nhị phân cân bằng (Red-Black / AVL Tree)**: Với 1 triệu phần tử, độ sâu lên tới $\approx 20$ mức — nghĩa là mỗi thao tác `assoc` phải cấp phát 20 nút mới và gây ra tới 20 lần **pointer chasing** nhảy ngẫu nhiên qua các dòng cache (cache-line miss).
- **Cây 64 nhánh (6 bit/mức)**: Độ sâu giảm nhẹ từ 4 xuống 3–4 mức, nhưng mỗi lần path-copy phải sao chép mảng tới 64 con trỏ (256–512 byte), và bitmap cần kiểu 64-bit (`long`) kém hiệu quả hơn trên JVM 32-bit lịch sử.
- **Cây 32 nhánh (5 bit/mức)**: Với 1 triệu phần tử, độ sâu tối đa chỉ là **4 mức** ($\log_{32} 10^6 = 4$); một mảng nút tối đa 32 con trỏ nén (128 byte trên Compressed Oops) nằm gọn trong đúng **2 dòng cache CPU (64 byte/line)**, và mặt nạ `int bitmap` 32-bit kết hợp chỉ thị phần cứng `POPCNT` tạo ra điểm cân bằng tối ưu giữa chi phí đọc, chi phí sao chép path-copy và mật độ cache L1/L2.
:::
