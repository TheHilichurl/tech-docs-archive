# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu cú pháp lõi ở Chương 1 chia sẻ nhiều điểm chung với các ngôn ngữ hàm hiện đại, thì sức mạnh thực sự khiến OCaml thống trị các lĩnh vực xây dựng trình biên dịch (Rust bootstrap compiler ban đầu, Hack/Flow của Meta, Coq/Rocq, Semgrep), hệ thống giao dịch tần suất cao (Jane Street) và công cụ phân tích tĩnh nằm ở bốn trụ cột thiết kế: **Algebraic Data Types & GADTs**, **Polymorphic Variants**, **Hệ thống Module bậc nhất với Functors**, và **Binding Operators** kết hợp phong cách lập trình hướng luồng dữ liệu.

## 1. Algebraic Data Types (ADTs) & Generalized Algebraic Data Types (GADTs)

Cốt lõi mô hình hóa miền dữ liệu trong OCaml là phương châm **"Make illegal states unrepresentable"** thông qua tổ hợp đại số giữa **Product Types** (Tuple `a * b` và Record `{ f1 : t1; f2 : t2 }`) với **Sum Types** (Variants `type t = A | B of int | C of { x : float; y : float }`). OCaml hỗ trợ **inline records** ngay trong constructor của variant: thay vì phải cấp phát một block riêng cho record rồi nhét con trỏ của nó vào variant (tốn 2 heap allocations và 1 lần dereference thêm), inline record nhúng thẳng các trường vào chính khối heap của variant.

Nâng cấp vượt trội hơn ADT chuẩn là **GADT (Generalized Algebraic Data Types)**. Trong ADT thông thường, mọi constructor của `type 'a t` đều phải trả về cùng một kiểu `'a t`. Với GADT, mỗi constructor được phép **chuyên biệt hóa tham số kiểu đầu ra** (ví dụ `Int : int expr`, `Bool : bool expr`), tạo ra bằng chứng kiểu (**type equality witness**) ở thời điểm biên dịch. Khi thực hiện `match` trên giá trị GADT, trình biên dịch tự động tinh chỉnh (refine) kiểu của các nhánh — thậm chí loại bỏ hoàn toàn các nhánh bất khả thi mà không cần viết nhánh fallback giả (`assert false`). Điều này biến OCaml thành công cụ lý tưởng để viết trình thông dịch an toàn kiểu tuyệt đối (tagless-final hoặc well-typed AST), định dạng chuỗi (`Printf.format`), và máy trạng thái có xác minh tĩnh.

```ocaml
(* GADT: Well-typed AST đảm bảo không thể cộng bool với int ngay lúc biên dịch *)
type _ expr =
  | Int  : int -> int expr
  | Bool : bool -> bool expr
  | Add  : int expr * int expr -> int expr
  | Eq   : 'a expr * 'a expr -> bool expr
  | If   : bool expr * 'a expr * 'a expr -> 'a expr

(* Bắt buộc dùng locally abstract type (type a) để bộ kiểm kiểu tinh chỉnh 'a *)
let rec eval : type a. a expr -> a = function
  | Int n -> n
  | Bool b -> b
  | Add (x, y) -> eval x + eval y
  | Eq (x, y) -> eval x = eval y
  | If (cond, t_branch, f_branch) ->
      if eval cond then eval t_branch else eval f_branch

(* Inline record trong Variant: chỉ tốn 1 heap block duy nhất *)
type tcp_event =
  | Syn of { seq : int32; window : int }
  | Data of { seq : int32; payload : bytes; mutable acked : bool }
  | Fin
```

## 2. Polymorphic Variants: Kiểu Cấu trúc & Kết hợp Mở

Variant thông thường (nominal variants) gắn chặt với một định nghĩa `type` duy nhất trong một module cụ thể; hai kiểu khác nhau không thể chia sẻ chung constructor nếu không đặt trong module khác nhau, và một hàm chỉ nhận tập con constructor buộc phải chuyển đổi kiểu thủ công. **Polymorphic Variants** — ký hiệu bằng dấu backtick trước tên thẻ như `` `Ok ``, `` `Timeout of float `` — giải quyết trực diện bài toán này bằng **kiểu cấu trúc (structural typing)** kết hợp cơ chế kiểu hàng (row-like constraints).

Polymorphic variants không cần khai báo kiểu trước khi sử dụng. Trình biên dịch tự suy luận hai giới hạn ràng buộc kiểu đối ngẫu nhau:
- **Lower bound `[> `A | `B of int ]`**: kiểu có chứa *ít nhất* các thẻ `A` và `B` (thường là kiểu trả về của hàm sinh dữ liệu, giúp hàm dễ dàng kết hợp vào một tập union lớn hơn mà không cần ép kiểu).
- **Upper bound `[< `A | `B of int ]`**: kiểu chỉ chứa *tối đa* các thẻ `A` và `B` (thường là kiểu đầu vào của hàm `match` xử lý dữ liệu).
- **Exact closed type `[ `A | `B ]`**: tập thẻ đóng chính xác.

Nhờ toán tử kế thừa kiểu `#type_name` trong pattern matching, lập trình viên có thể viết các bộ phân loại, bộ xử lý lỗi phân tầng, hoặc AST mở rộng theo giai đoạn (nanopass compiler) với khả năng tái sử dụng hàm cực kỳ tự nhiên. Tuy nhiên, cái giá phải trả nằm ở biểu diễn bộ nhớ (mã băm 31-bit của tên constructor thay vì chỉ số tuần tự 0, 1, 2) và thông báo lỗi kiểu dài hơn nếu không viết chữ ký `.mli` rõ ràng.

```ocaml
(* Chia sẻ và mở rộng tập lỗi bằng Polymorphic Variants không cần wrapper *)
type io_err = [ `Eof | `Broken_pipe | `Timeout of float ]
type parse_err = [ `Invalid_header of int | `Truncated ]
type protocol_err = [ io_err | parse_err ]

let handle_io_error = function
  | `Eof -> "connection closed"
  | `Broken_pipe -> "peer reset"
  | `Timeout sec -> Printf.sprintf "timed out after %.2fs" sec

(* #io_err phân phối lại toàn bộ nhóm nhánh cho hàm con một cách an toàn kiểu *)
let format_protocol_error (err : protocol_err) : string =
  match err with
  | #io_err as e -> "[IO] " ^ handle_io_error e
  | `Invalid_header code -> Printf.sprintf "[PARSE] bad header %d" code
  | `Truncated -> "[PARSE] unexpected end of frame"
```

## 3. Hệ thống Module, Functors & First-Class Modules

Điểm khiến OCaml tách biệt khỏi phần lớn ngôn ngữ lập trình hiện đại (kể cả Haskell lẫn Rust) là **ngôn ngữ Module (Module Language)** — một ngôn ngữ bậc cao hoàn chỉnh nằm *phía trên* ngôn ngữ lõi (Core Language). Trong OCaml, module không chỉ là namespace chứa hàm mà là một đơn vị tính toán có kiểu riêng (**Module Type / Signature**), có thể tham số hóa bằng hàm ánh xạ từ module sang module (**Functor**), và có thể đóng gói thành giá trị thông thường để truyền lúc runtime (**First-class Module**).

Cơ chế kiểm soát tính trừu tượng trong module cực kỳ tinh vi:
- **Abstract Types & Sharing Constraints**: một signature `sig type t ... end` che giấu hoàn toàn biểu diễn bên trong của `t`. Khi kết hợp hai module cần đồng nhất kiểu trừu tượng, ta dùng `with type t = ...` hoặc **destructive substitution** (`with type t := ...`, loại bỏ luôn trường `type t` khỏi signature kết quả để tránh xung đột tên khi `include`).
- **Applicative vs. Generative Functors**: theo mặc định, functor `module F (X : S) = ...` trong OCaml có tính **applicative** — nếu áp dụng `F(M)` ở hai nơi khác nhau cho cùng một module đường dẫn `M`, các kiểu trừu tượng `F(M).t` được trình biên dịch coi là *đồng nhất*. Khi functor tạo trạng thái mutable nội bộ hoặc cần tạo kiểu danh nghĩa tươi mới (fresh nominal type) ở mỗi lần gọi, ta dùng **generative functor** `module F (X : S) () = ...` (nhận thêm tham số `()`).
- **First-class Modules**: cho phép biến một module thành giá trị `(module M : S)`, lưu vào `Hashtbl` hay `list`, chọn implementation động lúc runtime (như plugin driver, crypto backend, storage engine), sau đó giải nén lại thành module tĩnh qua `let module M = (val m : S) in ...`. Đây chính là cách OCaml đạt được đa hình động (dynamic dispatch tương đương trait object của Rust hay interface của Go) mà không cần tới hệ thống hướng đối tượng kế thừa cồng kềnh.

:::concept Vì sao OCaml chọn Module & Functors thay vì Typeclasses?
Trong Haskell hay Rust, typeclasses/traits đòi hỏi tính **coherence** toàn cục: với một kiểu dữ liệu `T` và một giao diện `Ord`, chỉ được tồn tại duy nhất một cách cài đặt `Ord` cho `T` trên toàn chương trình (dẫn đến "orphan rule" nổi tiếng). Ngược lại, trong OCaml, cấu trúc dữ liệu `Map.Make(Key)` được tham số hóa tường minh qua **Functor**. Bạn có thể dễ dàng tạo hai bản đồ trên cùng kiểu `string` ngay trong một file: một `CaseSensitiveMap` và một `CaseInsensitiveMap`, mà không cần bọc `string` trong các kiểu newtype giả tạo. Hệ thống kiểu đảm bảo tĩnh rằng hai kiểu `CaseSensitiveMap.t` và `CaseInsensitiveMap.t` không thể trộn lẫn nhau dù chung kiểu khóa. Đánh đổi là lập trình viên phải gọi hàm có tiền tố module (`Int.compare`, `StringMap.find`) thay vì nạp chồng ngầm tự động — một lựa chọn đề cao tính minh bạch cục bộ và tốc độ biên dịch tách rời.
:::

```ocaml
(* Signature trừu tượng + Functor + Destructive Substitution + First-Class Module *)
module type CODEC = sig
  type t
  val name : string
  val encode : t -> bytes
  val decode : bytes -> (t, string) result
end

(* Functor sinh bộ khung truyền tải khung tin có checksum cho mọi CODEC *)
module MakeFramedTransport (C : CODEC) : sig
  type payload = C.t
  val wrap : payload -> bytes
  val unwrap : bytes -> (payload, string) result
end = struct
  type payload = C.t

  let wrap v =
    let body = C.encode v in
    let len = Bytes.length body in
    let frame = Bytes.create (len + 4) in
    Bytes.set_int32_be frame 0 (Int32.of_int len);
    Bytes.blit body 0 frame 4 len;
    frame

  let unwrap frame =
    if Bytes.length frame < 4 then Error "frame too short"
    else
      let len = Int32.to_int (Bytes.get_int32_be frame 0) in
      if Bytes.length frame <> len + 4 then Error "length mismatch"
      else C.decode (Bytes.sub frame 4 len)
end

(* First-class module: đăng ký đa hình động các codec có kiểu nội bộ ẩn danh *)
type any_codec = Packed : (module CODEC with type t = 'a) * 'a -> any_codec

let serialize_any (Packed ((module C), value)) =
  Printf.printf "Encoding with %s\n" C.name;
  C.encode value
```

## 4. Binding Operators (`let*`, `let+`, `and+`) & Idioms Hướng Dữ liệu

Mặc dù không có cú pháp `do-notation` gắn cứng với typeclass `Monad` như Haskell hay `async/await` gắn cứng với một runtime duy nhất, từ OCaml 4.08+ và phổ cập tuyệt đối trong OCaml 5, **Binding Operators** (`let*`, `let+`, `and*`, `and+`) cung cấp cú pháp phẳng sạch cho mọi ngữ cảnh monadic và applicative (như `Option`, `Result`, parser combinators, hoặc các truy vấn đồng thời).

Nguyên lý hoạt động thuần túy là phép viết lại cú pháp (desugaring) theo quy ước định danh trong phạm vi hiện tại:
- `let* x = e1 in e2` được biên dịch thành `(let*) e1 (fun x -> e2)` (tương ứng `bind`).
- `let+ x = e1 in e2` được biên dịch thành `(let+) e1 (fun x -> e2)` (tương ứng `map`).
- `let+ x = e1 and+ y = e2 in e3` biên dịch thành `(let+) ((and+) e1 e2) (fun (x, y) -> e3)` (tương ứng phép tích applicative song song).

Kết hợp với hai toán tử hướng luồng dữ liệu có sẵn trong `Stdlib` là **reverse application `|>`** (`x |> f` là `f x`, giúp viết pipeline đọc từ trái sang phải tự nhiên như đường ống Unix) và **application `@@`** (`f @@ g @@ x` là `f (g x)`, giúp xóa bỏ rừng dấu ngoặc lồng nhau), mã OCaml hiện đại đạt độ súc tích cao mà vẫn giữ nguyên 100% tính minh bạch của lời gọi hàm.

```ocaml
(* Monadic Result syntax với let* / let+ kết hợp Local Open *)
module Result_syntax = struct
  let ( let* ) = Result.bind
  let ( let+ ) r f = Result.map f r
end

let parse_port s =
  match int_of_string_opt s with
  | Some p when p > 0 && p <= 65535 -> Ok p
  | _ -> Error ("invalid port: " ^ s)

let parse_host s =
  if String.length s > 0 then Ok (String.trim s)
  else Error "empty host"

let build_endpoint raw_host raw_port =
  let open Result_syntax in
  let* host = parse_host raw_host in
  let+ port = parse_port raw_port in
  Printf.sprintf "%s:%d" host port
```

Một idiom đặc trưng khác đáng chú ý là **Local Open** (`Module.(expr)` hoặc `let open Module in ...`). Thay vì đưa toàn bộ định danh của một module vào không gian toàn cục gây nhiễu và đè bóng toán tử (ví dụ mở `Int64` sẽ che mất `+` của `int`), lập trình viên mở cục bộ `Int64.(add (mul a b) 1L)` chỉ cho đúng một biểu thức duy nhất. Tính kỷ luật cục bộ này giúp mã OCaml quy mô hàng trăm nghìn dòng vẫn dễ đọc và không gây bất ngờ về ngữ nghĩa toán tử.
