# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Sức mạnh thực chiến của OCaml không chỉ đến từ hệ thống kiểu Hindley-Milner thanh lịch, mà còn từ một quyết định thiết kế runtime cực kỳ nhất quán được giữ vững suốt ba thập kỷ và vừa được tái kiến trúc toàn diện cho đa lõi trong OCaml 5: **mọi giá trị OCaml đều có kích thước đúng 1 từ máy (1 word = 64-bit trên x86-64/ARM64)** với mô hình biểu diễn gắn thẻ đồng nhất (**Uniform Tagged Value Representation**). Quyết định duy nhất này quyết định trực tiếp tốc độ biên dịch, kiến trúc bộ thu gom rác (GC), hiệu năng hàm đa hình và hành vi bộ nhớ đệm CPU của toàn bộ ngôn ngữ.

## 1. Biểu diễn Giá trị 64-bit Đồng nhất (Uniform Tagged Value)

Trong C++ hay Rust, một hàm đa hình `fn id<T>(x: T) -> T` phải trải qua quá trình **monomorphization** (sinh bản sao mã máy riêng cho từng kích thước kiểu `u8`, `u64`, `Struct128B`), gây phình kích thước mã và chậm thời gian biên dịch. OCaml đi theo hướng ngược lại hoàn toàn: mọi giá trị `'a` được truyền qua thanh ghi hoặc lưu trong ô nhớ đều thuộc kiểu C `value` (rộng đúng 64-bit). Nhờ đó, hàm đa hình chỉ cần biên dịch **đúng một lần duy nhất** mà không cần biết kiểu cụ thể của `'a`, đồng thời GC có thể duyệt toàn bộ đồ thị bộ nhớ mà không cần siêu dữ liệu kiểu phức tạp (type descriptors) của từng đối tượng.

Để GC phân biệt được một từ 64-bit là **giá trị tức thời (immediate / unboxed)** hay **con trỏ tới khối heap (boxed pointer)** trong đúng 1 chu kỳ CPU, OCaml tận dụng quy luật căn chỉnh bộ nhớ 8-byte (mọi con trỏ heap hợp lệ trên kiến trúc 64-bit đều có 3 bit thấp nhất là `000`):

- **Bit thấp nhất LSB = `1` (Immediate value)**: số nguyên 63-bit có dấu `int` (mã hóa bằng công thức `(n << 1) | 1`, giải mã bằng phép dịch số học `v >> 1`), `char`, `bool` (`false = 0`, `true = 1`), `unit` (`() = 0`), danh sách rỗng `[]` (`0`), `None` (`0`), và toàn bộ các **constant constructors** của kiểu variant (đánh số lần lượt `0, 1, 2, ...` rồi mã hóa thành immediate). Toàn bộ nhóm này **không bao giờ cấp phát trên heap** và GC bỏ qua ngay lập tức khi thấy `v & 1 == 1`.
- **Bit thấp nhất LSB = `0` (Boxed heap pointer)**: con trỏ 64-bit trỏ trực tiếp tới **trường đầu tiên (field 0)** của một khối dữ liệu trên heap. Đứng ngay phía trước trường 0 (tại offset `-8 bytes`) là **1-word GC Header (64-bit)** mô tả đầy đủ cấu trúc khối mà không cần thêm metadata nào khác.

```text
+-------------------------------------------------------------------------+
|                  OCAML 5 UNIFORM 64-BIT VALUE LAYOUT                    |
+-------------------------------------------------------------------------+

(A) IMMEDIATE VALUE (LSB = 1) — int, bool, char, unit, [], None, const tag:
 63                                                                  1   0
+---------------------------------------------------------------------+---+
|                  63-bit signed integer / tag ordinal                | 1 |
+---------------------------------------------------------------------+---+
  Ví dụ: int 42  -->  (42 << 1) | 1  =  85  (0x0000000000000055)
  Phép cộng OCaml (a + b):  (a + b - 1)  hoặc  (a - 1) + b  (1-2 lệnh ALU!)

(B) BOXED HEAP BLOCK POINTER (LSB = 0) — Tuple, Record, Variant, Closure:
  value ptr ---------------------------------------+
                                                   v
  Offset:   -8 bytes (GC Header: 64-bit)           0       +8      +16
          +-------------------------------+--------+-------+-------+------+
          |  wosize (54b) | color (2b) | tag (8b)  | fld 0 | fld 1 | ...  |
          +-------------------------------+--------+-------+-------+------+
            bits 63..10     bits 9..8   bits 7..0

  Các giá trị Tag (8-bit) quan trọng:
  - 0 .. 245 (No_scan_tag - 1): Structured blocks (Tuple, Record, Variant)
      -> GC quét đệ quy mọi field 0..(wosize-1).
      -> Non-constant constructor thứ k có tag = k (ví dụ Some x -> tag=0, size=1).
  - 247 (Closure_tag)  : Closure (code_ptr, closinfo, free vars...)
  - 248 (Object_tag)   : OCaml object
  - 249 (Infix_tag)    : Điểm vào hàm đệ quy tương hỗ trong cùng closure block
  - 251 (Abstract_tag) : Raw C data (không quét nội dung)
  - 252 (String_tag)   : string / bytes (byte cuối lưu padding count cho độ dài)
  - 253 (Double_tag)   : Boxed IEEE-754 float đơn lẻ (wosize = 1)
  - 254 (Double_array_tag): Flat unboxed float array (wosize = N)
  - 255 (Custom_tag)   : C custom block (con trỏ custom_operations + raw payload)
  * Quy tắc vàng GC: Mọi block có tag >= No_scan_tag (251) KHÔNG chứa con trỏ OCaml!
```

Nhìn vào sơ đồ trên, ta thấy ngay giá thành bộ nhớ chính xác tới từng byte của các kiểu dữ liệu OCaml phổ biến:
- Một nút danh sách liên kết `x :: xs` là khối có `tag = 0`, `wosize = 2` (gồm `head` và `tail`), cộng thêm 1 word header → **24 bytes/nút**.
- Một record toàn các trường `int` gồm 3 trường `{ a; b; c }` có `tag = 0`, `wosize = 3`, cộng 1 word header → **32 bytes**.
- Một `string` dài `n` bytes có kích thước làm tròn lên bội số của 8 byte cộng thêm 1 byte kết thúc null và byte cuối mã hóa số byte đệm (`padding = 7 - (n mod 8)`), giúp hàm `String.length` tính độ dài trong O(1) mà không cần thêm trường độ dài riêng!

## 2. Unboxing cho `float`, `Double_array_tag` & Thuộc tính `[@unboxed]`

Vì số thực `float` cần đủ 64 bit theo chuẩn IEEE-754 nên không thể nhường 1 bit cho GC tag. Ở trạng thái tổng quát (khi lưu vào tuple `(float * int)`, truyền vào hàm đa hình `'a -> 'a`, hoặc nằm trong cấu trúc hỗn hợp), `float` bị **boxed** thành một khối heap riêng biệt có `Double_tag (253)` nặng 16 bytes (8 bytes header + 8 bytes payload). Để tránh thảm họa cấp phát khi tính toán số học, trình biên dịch `ocamlopt` áp dụng bốn kỹ thuật unboxing chiến lược:

1. **Local Float Unboxing trong thân hàm**: các biến `float` cục bộ, vòng lặp số học, và biểu thức tính toán liên tiếp được giữ hoàn toàn trong thanh ghi XMM/SSE2 (x86-64) hoặc V0–V31 (ARM64), hoàn toàn không chạm heap miễn là không thoát ra ngoài ranh giới hàm không được inline.
2. **All-Float Records (`Double_array_tag = 254`)**: một record mà *tất cả* các trường đều có kiểu tĩnh `float` (ví dụ `type vec3 = { x : float; y : float; z : float }`) được lưu liền kề trực tiếp các giá trị IEEE-754 64-bit trong một khối có `Double_array_tag` (32 bytes thay vì 32 + 3×16 = 80 bytes).
3. **Flat Float Arrays vs. `Float.Array.t` (`floatarray`)**: theo cấu hình lịch sử mặc định, một `float array` cũng được tối ưu thành khối liền kề `Double_array_tag`. Tuy nhiên, cái giá phải trả là bất kỳ hàm đa hình nào truy cập `'a array` đều phải chèn nhánh kiểm tra động `if Tag_val(arr) == Double_array_tag` ở runtime! Xu hướng hiện đại cho phép biên dịch runtime với cờ `--disable-flat-float-array` và sử dụng kiểu chuyên biệt `Float.Array.t` (`floatarray`) bất cứ khi nào cần mảng số thực unboxed mà không làm chậm mảng đa hình.
4. **Thuộc tính `[@unboxed]`**: gắn lên single-field record (`type user_id = { id : int } [@@unboxed]`) hoặc single-constructor variant (`type meters = Meters of float [@@unboxed]`) để xóa sạch lớp vỏ heap block trung gian — đạt **zero-cost newtype abstraction** tương đương Rust `struct Meters(f64)`.

```ocaml
(* Zero-cost newtype nhờ [@@unboxed]: biểu diễn runtime giống hệt kiểu bên trong *)
type order_id = Order_id of int [@@unboxed]
type price_cents = { raw : int64 } [@@unboxed]

(* All-float record: tự động lưu flat unboxed với Double_array_tag (254) *)
type vec3 = { x : float; y : float; z : float }

(* Khai báo trực tiếp kiểu mảng float unboxed chuyên biệt không dính tag-check đa hình *)
let dot_product (a : floatarray) (b : floatarray) =
  let len = Float.Array.length a in
  let acc = ref 0.0 in
  (* ocamlopt unbox hoàn toàn biến acc thành thanh ghi XMM/FP trong vòng lặp này *)
  for i = 0 to len - 1 do
    acc := !acc +. (Float.Array.unsafe_get a i *. Float.Array.unsafe_get b i)
  done;
  !acc
```

## 3. Pipeline Biên dịch AOT `ocamlopt`, Closure & ABI Native

Khác với JVM hay V8 dựa vào JIT phức tạp mất thời gian khởi động nóng (warm-up) và khó dự đoán độ trễ đuôi, `ocamlopt` là trình biên dịch **AOT (Ahead-Of-Time) thuần túy** nổi tiếng với tốc độ biên dịch cực nhanh (biên dịch hàng chục nghìn dòng/giây) và sinh mã máy rất dễ đoán hiệu năng. Đường ống biến đổi qua 7 tầng trung gian rõ ràng:

```text
  Source (.ml / .mli)
        |
        v  [Parsing & PPX]
  Parsetree (AST thô)
        |
        v  [Hindley-Milner Typechecker + Pattern-Match Exhaustiveness]
  Typedtree (AST đầy đủ kiểu)
        |
        v  [Desugaring ADTs, Modules -> Blocks, Switch tables]
  Lambda IR (Untyped functional IR với primitive tags)
        |
        v  [Closure conversion & Optimization]
  Clambda  (mặc định, cực nhanh)  HOẶC  Flambda / Flambda2 (inlining sâu, unboxing)
        |
        v  [C-- lowering: tách GC allocations, write barriers, safepoints]
  Cmm  -->  Mach (register allocation: IRC/Linear Scan)  -->  Linear  -->  Emit (x86-64 / ARM64)
```

- **Biểu diễn Closure (`Closure_tag = 247`)**: một closure trên heap chứa (1) con trỏ tới mã máy hàm (entry point), (2) từ `closinfo` đóng gói **arity** (số tham số của hàm) và độ lệch tới môi trường biến bắt giữ, (3) nếu hàm có nhiều hơn 1 tham số thì có thêm địa chỉ hàm currying tổng quát (`caml_curryN`), và (4) nối tiếp ngay sau đó là các **biến tự do (free variables)** bị bắt giữ. Khi các hàm đệ quy tương hỗ chia sẻ cùng môi trường, OCaml gom chung chúng vào một khối heap duy nhất và đặt `Infix_tag (249)` để đánh dấu offset nội bộ — giảm đáng kể số lần cấp phát.
- **Native ABI & Calling Convention**: trên x86-64, OCaml **không** tuân theo System V C ABI cho lời gọi nội bộ giữa các hàm OCaml với nhau: nó dành riêng các thanh ghi cố định cho trạng thái runtime (`r14` giữ con trỏ `Domain_state`, `r15` giữ con trỏ cấp phát nhanh `young_ptr` của Minor Heap!), truyền tới 10 tham số trực tiếp qua thanh ghi (`rax`, `rbx`, `rdi`, `rsi`, `rdx`, `rcx`, `r8`, `r9`, `r12`, `r13`), và phát sinh **frametable** tĩnh (bản đồ đánh dấu chính xác thanh ghi và khe stack nào đang chứa con trỏ GC tại mọi điểm gọi hàm / safepoint) giúp GC quét stack chính xác 100% (**exact/precise GC**) mà không cần保守 scanning.

## 4. Kiến trúc Bộ thu gom rác Đa lõi OCaml 5 (Multicore GC)

Thay đổi mang tính cách mạng nhất từ OCaml 4 sang OCaml 5 là việc **xóa bỏ hoàn toàn Global Runtime Lock** và viết lại bộ thu gom rác cho kỷ nguyên đa lõi mà vẫn giữ được đặc tính thời gian tạm dừng cực thấp (**sub-millisecond pauses**) vốn làm nên thương hiệu của OCaml:

- **Domain-local Minor Heap (Thế hệ trẻ cục bộ từng lõi)**: mỗi `Domain` (ánh xạ 1:1 tới OS thread) sở hữu riêng một vùng **Minor Heap** kích thước cố định (mặc định 256K words = 2 MB/domain). Cấp phát một đối tượng mới chỉ tốn **đúng 2 lệnh máy**: giảm con trỏ thanh ghi `r15` (`sub r15, size`), so sánh với giới hạn `young_limit` — nhanh ngang cấp phát trên stack! Bởi hơn 90% đối tượng trong mã hàm chết rất sớm (generational hypothesis), phần lớn rác biến mất mà không bao giờ rời khỏi Minor Heap. Khi Minor Heap của một domain đầy, runtime kích hoạt một **Minor GC dừng ngắn (STW)** để sao chép các đối tượng còn sống sang Major Heap bằng thuật toán Cheney copying và đặt lại con trỏ `r15`.
- **Shared Concurrent Non-Moving Major Heap (Thế hệ già dùng chung)**: các đối tượng sống sót qua Minor GC được thăng hạng vào một **Major Heap chia sẻ chung giữa mọi Domain**, sử dụng bộ cấp phát phân lớp kích thước (**size-class segregated pools** lấy cảm hứng từ mimalloc/streamflow cho các khối nhỏ <= 128 words, kết hợp free-list cho khối lớn). Major GC áp dụng thuật toán **Concurrent Mark-and-Sweep không di chuyển đối tượng (non-moving)** dựa trên kỹ thuật **Snapshot-at-the-Beginning (SatB / Yuasa-style)** với **write barrier** (thực thi bên trong `caml_modify` / `Store_field` mỗi khi ghi con trỏ vào trường mutable của khối nằm trên Major Heap).
- **Quản lý màu & Không gian con trỏ liên thế hệ**: mỗi khối heap sử dụng 2 bit màu trong GC Header (`Marked`, `Unmarked`, `Garbage`, `Not_markable`) thay vì bảng bitmap tách rời. Trong pha đánh dấu đồng thời, các Domain vừa chạy mã ứng dụng vừa thực hiện từng lát nhỏ (**incremental slices**) công việc đánh dấu và quét (sweep) tương ứng với tốc độ cấp phát của chính mình — loại bỏ hiện tượng "stop-the-world hàng trăm mili-giây" trên heap nhiều gigabyte.

:::concept Tại sao OCaml 5 bỏ Compaction tự động trên Major Heap và đưa lại `Gc.compact` từ 5.2?
Trong OCaml 4 đơn luồng, Major GC thỉnh thoảng chạy pha **Compaction** để dồn toàn bộ các khối sống về đầu vùng nhớ, chống phân mảnh bộ nhớ. Trên OCaml 5 đa lõi, việc di chuyển đối tượng đồng thời đòi hỏi read-barrier tốn kém trên mọi thao tác đọc con trỏ (kiểu ZGC/Shenandoah) — điều sẽ hủy hoại tốc độ truy cập bộ nhớ cực nhanh của mã OCaml đơn luồng và làm phức tạp hóa C FFI. Do đó, nhóm thiết kế OCaml 5 chọn **non-moving size-class pools** giúp giảm mạnh phân mảnh nội bộ mà **không cần read-barrier**. Đối với các dịch vụ chạy dài ngày có chu kỳ tải biến động mạnh cần trả lại RAM vật lý cho hệ điều hành, OCaml 5.2+ đã khôi phục hàm tường minh `Gc.compact ()` thực hiện dồn bộ nhớ theo chế độ stop-the-world có kiểm soát.
:::

Ngoài ra, cần lưu ý về **tác động của Write Barrier và Remembered Set**: mọi trường hợp ghi con trỏ trỏ từ Major Heap ngược về Minor Heap (xảy ra khi cập nhật mảng hoặc trường `mutable` của đối tượng sống lâu) đều bị ghi nhận vào bảng **remembered set** cục bộ của domain để Minor GC không phải quét toàn bộ Major Heap. Điều này giải thích một nghịch lý hiệu năng kinh điển trong OCaml: mã lập trình hàm bất biến cấp phát dữ liệu mới thường chạy *nhanh hơn* mã mệnh lệnh đột biến liên tục các mảng con trỏ lớn nằm trong thế hệ già. Hiểu rõ sự tương tác giữa Minor Heap, Major Heap, và Domain-local state là chìa khóa trực tiếp để khai thác an toàn mô hình song song đa lõi và C FFI ở Chương 5.
