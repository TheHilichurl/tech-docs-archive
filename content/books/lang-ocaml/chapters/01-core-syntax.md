# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

OCaml 5 thuộc họ ngôn ngữ ML (Meta Language): đánh giá nghiêm ngặt theo giá trị (**strict / call-by-value**), kiểu tĩnh mạnh (**strongly, statically typed**) với suy luận kiểu toàn cục **Hindley-Milner**, đặt trọng tâm vào lập trình hàm thuần túy nhưng tích hợp sẵn các nguyên thủy mệnh lệnh có kiểm soát để tối ưu hiệu năng thực tế. Toàn bộ chương trình OCaml được tổ chức quanh biểu thức (**expression-oriented**): ngay cả `if ... then ... else ...` hay `match ... with` đều trả về giá trị thay vì chỉ là câu lệnh điều khiển luồng.

## 1. Liên kết Bất biến, Biến đổi Cục bộ & Quy tắc Khối

Trong OCaml, từ khóa `let` tạo ra một **binding** (liên kết tên với giá trị bất biến), không phải phép gán vào ô nhớ thay đổi được. Liên kết có phạm vi từ vựng (**lexical scope**): ở cấp top-level của module, `let x = expr` tồn tại xuyên suốt phần còn lại của module; trong thân hàm, `let x = expr1 in expr2` chỉ có hiệu lực trong `expr2`. Việc định nghĩa lại cùng tên (`shadowing`) hoàn toàn hợp lệ và không làm thay đổi giá trị cũ đã bị bắt giữ bởi các closure trước đó.

Để biểu diễn trạng thái thay đổi được (**mutability**), OCaml cung cấp hai cơ chế tường minh ở tầng kiểu:
- **Mutable record fields**: đánh dấu trực tiếp trường trong `type` bằng từ khóa `mutable`, cập nhật qua toán tử `<-`.
- **Reference cells (`'a ref`)**: thực chất chỉ là cú pháp đường (syntactic sugar) cho một record một trường duy nhất `type 'a ref = { mutable contents : 'a }`, khởi tạo bằng `ref v`, đọc bằng `!r`, ghi bằng `r := v'`.

Khi cần thực thi nhiều biểu thức tạo hiệu ứng phụ liên tiếp (như ghi log, cập nhật mảng), toán tử dấu chấm phẩy `;` nối các biểu thức tuần tự. Trình biên dịch đòi hỏi mọi biểu thức đứng trước `;` phải có kiểu `unit` (giá trị duy nhất là `()`), nếu không trình biên dịch sẽ phát cảnh báo (`Warning 10`) để ngăn lỗi bỏ quên kết quả tính toán. Nếu muốn nhóm nhiều biểu thức tuần tự trong một nhánh `if` hoặc `match`, lập trình viên dùng cặp `begin ... end` (tương đương hoàn toàn với dấu ngoặc tròn `(...)`).

```ocaml
(* Top-level immutable bindings & shadowing *)
let max_retries = 3
let max_retries = max_retries + 2 (* shadow biến cũ, giá trị mới = 5 *)

(* Chuỗi biểu thức với let ... in và định nghĩa đồng thời let ... and *)
let compute_window base delta =
  let lo = base - delta
  and hi = base + delta in
  let width = hi - lo in
  (lo, hi, width)

(* Trạng thái thay đổi tường minh: mutable record field & ref cell *)
type ring_cursor = {
  capacity : int;
  mutable head : int;
  mutable dropped : int;
}

let advance_cursor (c : ring_cursor) steps =
  let counter = ref 0 in
  while !counter < steps do
    c.head <- (c.head + 1) mod c.capacity;
    incr counter (* chuẩn Stdlib: counter := !counter + 1 *)
  done;
  if c.head = 0 then begin
    c.dropped <- c.dropped + 1;
    Printf.eprintf "Ring wrapped (dropped=%d)\n" c.dropped
  end
```

## 2. Hệ Kiểu Nguyên thủy, Không Ép kiểu Ngầm & Đa hình Tham số

Một nguyên tắc thiết kế không khoan nhượng của OCaml là **tuyệt đối không có ép kiểu số ngầm định** và **không có nạp chồng toán tử số học**. Kiểu số nguyên mặc định `int` trên kiến trúc 64-bit thực tế có độ rộng **63-bit có dấu** (phạm vi từ `-2^62` đến `2^62 - 1`), bởi 1 bit thấp nhất (LSB) được dành cho thẻ nhận diện của bộ thu gom rác (GC tag bit). Các kiểu số nguyên cố định độ rộng đầy đủ tồn tại dưới dạng kiểu boxed: `int32`, `int64`, và `nativeint` (tương ứng kích thước con trỏ máy). Kiểu số thực `float` tuân theo chuẩn IEEE-754 64-bit (`double`), nhưng sử dụng bộ toán tử riêng có dấu chấm đi kèm: `+.`, `-.`, `*.`, `/.` và `**`.

Để viết mã tổng quát mà không cần khai báo generic kiểu `<T>` rườm rà, OCaml sử dụng **tham số kiểu đa hình (parametric polymorphism)** ký hiệu bằng dấu nháy đơn: `'a`, `'b`, `'k`, `'v`. Mọi kiểu nguyên thủy và kiểu phức hợp đều tương thích nhất quán với suy luận kiểu Hindley-Milner:

| Kiểu OCaml | Biểu diễn & Ngữ nghĩa | Toán tử / Chuyển đổi tiêu biểu |
| :--- | :--- | :--- |
| `int` | 63-bit signed immediate (trên 64-bit) | `+`, `-`, `*`, `/`, `mod`, `land`, `lor`, `lsr`, `asr` |
| `float` | IEEE-754 64-bit double | `+.`, `-.`, `*.`, `/.`, `float_of_int`, `Float.to_int` |
| `int32` / `int64` | Boxed 32-bit / 64-bit signed | `Int64.(add a b)`, literal `42L` (`int64`), `42l` (`int32`) |
| `bool` | `true` / `false` (immediate 1 / 0) | `&&`, `||`, `not` (short-circuit evaluation) |
| `char` | 8-bit unsigned byte (ASCII/Latin-1) | `'a'`, `'\x1b'`, `Char.code`, `Char.chr` |
| `unit` | Kiểu đơn trị duy nhất `()` | Dùng cho hàm thuần side-effect hoặc thunk `fun () -> ...` |

:::concept Suy luận kiểu Hindley-Milner & Value Restriction
Hệ thống kiểu của OCaml mở rộng thuật toán Hindley-Milner (Algorithm W với mức cấp phát level-based generalization) cho phép suy luận kiểu tổng quát nhất (**principal type**) của hầu hết biểu thức mà không cần chú thích kiểu. Tuy nhiên, sự kết hợp giữa đa hình tham số và trạng thái mutable có thể phá vỡ tính an toàn kiểu (**type soundness**) nếu một ô nhớ `ref` được tổng quát hóa thành `'a list ref` (cho phép ghi `int` rồi đọc ra `string`). Để ngăn chặn lỗ hổng này, OCaml áp dụng **Value Restriction** (và bản nới lỏng *relaxed value restriction* của Garrigue): trình biên dịch chỉ tổng quát hóa biến kiểu thành đa hình thực sự (`'a`) đối với các biểu thức *syntactic values* (như hàm `fun x -> ...`, hằng số, constructor áp dụng lên values) hoặc các biến kiểu xuất hiện ở vị trí covariant. Nếu một biểu thức là kết quả lời gọi hàm (ví dụ `let cache = ref []` hoặc `let id_partial = Fun.id Fun.id`), biến kiểu bị hạ cấp thành **weak type variable** (`'_weak1`), vốn chỉ có thể thống nhất với đúng một kiểu cụ thể duy nhất tại lần sử dụng đầu tiên.
:::

## 3. Chuỗi, Bộ đệm Byte & Các Cấu trúc Tập hợp Cốt lõi

Kể từ OCaml 4.06+ (mặc định `-safe-string` bắt buộc trong OCaml 5), chuỗi ký tự được tách rạch ròi làm hai kiểu độc lập ở tầng compiler:
- **`string`**: mảng byte **bất biến** (immutable), truy cập ngẫu nhiên O(1) qua cú pháp `s.[i]`. Lưu ý `string` của OCaml là chuỗi byte thô (thường chứa UTF-8 theo quy ước), không tự giải mã codepoint; việc duyệt Unicode thực hiện qua `String.get_utf_8_uchar` có sẵn từ OCaml 4.14+/5.x.
- **`bytes`**: bộ đệm byte **khả biến** (mutable), ghi bằng `b.[i] <- c`, thường dùng cho I/O buffer, xây dựng giao thức nhị phân và chuyển đổi không cấp phát khi kết thúc qua `Bytes.unsafe_to_string` nếu không còn tham chiếu nào giữ buffer.

Về tập hợp dữ liệu (**collections**), OCaml phân chia sắc nét giữa cấu trúc **thuần hàm bền vững (persistent/immutable)** và **khả biến hiệu năng cao (imperative/mutable)**:
1. **Danh sách liên kết đơn (`'a list`)**: bất biến, cấu tạo từ `[]` (Nil) và toán tử gắn đầu `::` (Cons) mất O(1). Phép nối `l1 @ l2` tốn O(|l1|) vì phải sao chép toàn bộ `l1`.
2. **Mảng (`'a array`)**: khả biến, kích thước cố định sau khi cấp phát, truy cập O(1) bằng `arr.(i)` và ghi `arr.(i) <- v` (mặc định có kiểm tra biên bounds-check).
3. **Chuỗi lười (`'a Seq.t`)**: kiểu thunk `unit -> 'a Seq.node` được chuẩn hóa trong `Stdlib.Seq`, cho phép pipeline xử lý dữ liệu theo dòng (lazy streaming) mà không tạo danh sách trung gian.
4. **Cấu trúc tra cứu**: `Map.Make(Key)` và `Set.Make(Elem)` là cây AVL cân bằng bất biến (O(log n)) sinh qua Functor; `Hashtbl.t` là bảng băm khả biến (O(1) kỳ vọng) dùng bucket chaining; `Bigarray` cung cấp mảng đa chiều liên tục bộ nhớ ngoài sự quản lý phần tử của GC, tương thích trực tiếp với C/Fortran và hỗ trợ slice O(1) (`Bigarray.Array1.sub`) không sao chép.

```ocaml
(* Thao tác bytes/string an toàn, array, list và lazy Seq.t *)
let hex_encode (src : string) : string =
  let len = String.length src in
  let dst = Bytes.create (len * 2) in
  let hex = "0123456789abcdef" in
  for i = 0 to len - 1 do
    let b = Char.code src.[i] in
    Bytes.set dst (i * 2) hex.[b lsr 4];
    Bytes.set dst (i * 2 + 1) hex.[b land 0x0f]
  done;
  Bytes.unsafe_to_string dst

(* Lazy pipeline với Stdlib.Seq: không cấp phát danh sách trung gian *)
let top_even_squares limit =
  Seq.ints 1
  |> Seq.take limit
  |> Seq.filter (fun n -> n mod 2 = 0)
  |> Seq.map (fun n -> n * n)
  |> List.of_seq

(* Zero-copy slice trên Bigarray cho xử lý nhị phân hiệu năng cao *)
let slice_packet (buf : (char, Bigarray.int8_unsigned_elt, Bigarray.c_layout) Bigarray.Array1.t) =
  let header = Bigarray.Array1.sub buf 0 16 in
  let payload = Bigarray.Array1.sub buf 16 (Bigarray.Array1.dim buf - 16) in
  (header, payload)
```

## 4. Điều khiển Luồng & Pattern Matching Toàn diện

Thay vì phụ thuộc vào chuỗi `if/else if` hay câu lệnh `switch` dễ sai sót, cơ chế điều khiển trung tâm của OCaml là **Pattern Matching** (`match expr with ...`). Điểm làm nên sức mạnh biên dịch của OCaml là bộ kiểm tra ma trận mẫu (**pattern-matching compiler** dựa trên thuật toán Luc Maranget): trình biên dịch chứng minh tĩnh hai thuộc tính quan trọng ở thời điểm biên dịch:
- **Exhaustiveness (Tính đầy đủ)**: cảnh báo lỗi (`Warning 8`) ngay khi thiếu dù chỉ một tổ hợp nhánh có thể xảy ra.
- **Redundancy (Tính dư thừa)**: cảnh báo (`Warning 11`) nếu một nhánh không bao giờ có thể khớp vì các nhánh trước đã phủ kín.

Mẫu hỗ trợ phân rã sâu lồng nhau (nested destructuring trên tuple, record, list, variant), **or-patterns** (`A | B -> ...`), **as-patterns** (`(x :: _ as full_list)` để vừa phân rã vừa giữ tham chiếu toàn bộ khối tránh cấp phát lại), **range patterns** (`'0'..'9'`), và **guards** (`when condition`). Lưu ý rằng sự xuất hiện của `when` làm tắt khả năng chứng minh đầy đủ cho nhánh đó vì trình biên dịch không đánh giá biểu thức boolean tùy ý lúc biên dịch. Ngoài ra, cú pháp `function | p1 -> e1 | p2 -> e2` là dạng rút gọn trực tiếp cho `fun x -> match x with ...`.

Về vòng lặp mệnh lệnh, OCaml cung cấp `for i = start to stop do ... done` (và `downto`), cùng `while cond do ... done`. Không có `break` hay `continue` tích hợp trong cú pháp vòng lặp; thoát sớm trong vòng lặp thường dùng đệ quy đuôi (**tail recursion**) — vốn được `ocamlopt` biên dịch thành lệnh nhảy `jmp` có chi phí ngăn xếp O(1) — hoặc ném ngoại lệ cục bộ (`exception Exit`).

## 5. Hàm, Currying, Tham số Nhãn & Đa hình Bậc cao

Trong OCaml, **mọi hàm đều nhận đúng một đối số**. Một hàm nhiều tham số như `let add x y = x + y` có kiểu `int -> int -> int`, kết hợp phải thành `int -> (int -> int)`. Nhờ cơ chế **currying** tự nhiên này, việc áp dụng một phần (**partial application**) như `let inc = add 1` không đòi hỏi cú pháp tạo closure thừa thãi, dù về mặt runtime trình biên dịch vẫn tối ưu lời gọi đủ tham số (direct known-call) thành truyền trực tiếp toàn bộ tham số qua thanh ghi CPU mà không cấp phát closure trung gian.

Các đặc điểm hàm thiết yếu trong mã thực chiến bao gồm:
- **Đệ quy tường minh**: hàm không thể tự gọi mình trừ khi gắn `let rec`. Hai hàm đệ quy tương hỗ bắt buộc viết chung khối `let rec f ... and g ...`.
- **Labeled & Optional arguments**: tham số gắn nhãn `~host ~port` giúp gọi hàm không phụ thuộc thứ tự và tăng độ rõ nghĩa cho API nhiều tham số cùng kiểu; tham số tùy chọn `?(timeout = 5.0)` tự động bọc trong `option` khi truyền tường minh qua `?timeout`. Một hàm có tham số tùy chọn bắt buộc phải có ít nhất một tham số không nhãn (thường là `()`) đứng sau nó để trình biên dịch biết thời điểm kết thúc quá trình áp dụng hàm và điền giá trị mặc định.
- **Tail-call Optimization (TCO) & `[@tailcall]`**: thuộc tính `[@tailcall]` (hoặc `[@tail_mod_cons]` từ OCaml 4.14+/5.x) cho phép yêu cầu trình biên dịch xác minh lời gọi đệ quy thực sự được tối ưu hóa không tốn stack frame, và đặc biệt `[@tail_mod_cons]` cho phép biến các hàm xây dựng list đệ quy (như `List.map`) thành vòng lặp O(1) stack space bằng cách điền con trỏ đuôi tại chỗ trước khi hoàn trả.
- **Locally Abstract Types & Explicit Polymorphism**: khi viết hàm đệ quy đa hình (polymorphic recursion) hoặc hàm thao tác với GADT, ta dùng chú thích `let rec f : 'a. 'a tree -> int = ...` hoặc `let f (type a) (x : a) = ...` để phá bỏ giới hạn đơn hình của đệ quy Hindley-Milner mặc định.

```ocaml
(* Labeled, optional arguments và Tail-Modulo-Cons (@tail_mod_cons) *)
let connect ?(retries = 3) ?(backoff_ms = 100) ~host ~port () =
  Printf.sprintf "tcp://%s:%d (retries=%d, backoff=%dms)"
    host port retries backoff_ms

(* OCaml 5 [@tail_mod_cons]: xây list O(1) stack không cần accumulator + List.rev *)
let[@tail_mod_cons] rec filter_map f = function
  | [] -> []
  | x :: xs ->
      match f x with
      | None -> filter_map f xs
      | Some y -> y :: (filter_map f xs [@tailcall])

(* Đệ quy tương hỗ + Pattern matching sâu với as-pattern và guard *)
type expr =
  | Const of int
  | Add of expr * expr
  | Neg of expr

let rec simplify = function
  | Neg (Neg e) -> simplify e
  | Add (Const 0, e) | Add (e, Const 0) -> simplify e
  | Add (Const a, Const b) -> Const (a + b)
  | Add (l, r) as orig ->
      let l' = simplify l and r' = simplify r in
      if l' == l && r' == r then orig else simplify (Add (l', r'))
  | (Const _ | Neg _) as leaf -> leaf
```

Đoạn mã cuối cũng minh họa sự phân biệt cực kỳ quan trọng giữa hai toán tử so sánh của OCaml: `=` kiểm tra **bằng nhau theo cấu trúc (structural equality)** bằng cách duyệt đệ quy bộ nhớ heap, trong khi `==` kiểm tra **bằng nhau theo định danh vật lý (physical equality)** bằng đúng một lệnh so sánh hai từ máy (pointer/immediate identity) mất O(1). Hiểu rõ sự tách biệt giữa bất biến, currying, exhaustiveness checking và biểu diễn giá trị là nền tảng trực tiếp để bước vào các cấu trúc tạo nên bản sắc độc đáo của OCaml ở Chương 2.
