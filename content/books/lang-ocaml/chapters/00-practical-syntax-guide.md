# Chương 0: Cẩm nang Cú pháp Thực tế OCaml 5 — Từ Số 0 đến Tự viết Chương trình

Nếu bạn chưa từng viết code hàm (functional programming), hoặc chuyển từ Python, JavaScript, Java, C++ hay Go sang, OCaml thoạt nhìn hơi lạ vì không có `{ }`, không có `return`, và ít dùng vòng lặp `for`. Thực tế cú pháp OCaml rất nhỏ gọn: chỉ cần nắm vài quy tắc cốt lõi, bạn đã viết được chương trình native chạy nhanh và được bắt lỗi kiểu ngay lúc biên dịch.

Chương 0 giải thích **ý nghĩa từng ký hiệu, từng dòng lệnh** với mã chạy được ngay, trước khi sang phần nội tại kiểu và runtime ở Chương 1–6.

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Tệp mã nguồn OCaml có đuôi `.ml` (ví dụ `hello.ml`). Khác với C hay Java, bạn không cần tạo `class` hay `main`; mã chạy từ trên xuống dưới, và điểm vào chuẩn được viết là `let () = ...`.

```bash
# Chạy trực tiếp như script
ocaml hello.ml

# Biên dịch thành tệp thực thi native độc lập
ocamlopt -o hello hello.ml
./hello        # Trên Windows: .\hello.exe

# Tạo và chạy dự án nhiều tệp với Dune
dune init proj my_app
cd my_app
dune exec my_app
```

Khi thử lệnh trong **REPL** (`ocaml` hoặc `utop`), bạn kết thúc mỗi lệnh bằng `;;` (như `1 + 2;;`). Trong tệp `.ml`, bạn **không** cần `;;`.

```ocaml
(* Comment một dòng hoặc nhiều dòng *)
(* Comment lồng nhau: (* bên trong *) vẫn hợp lệ! *)
(** Doc comment cho công cụ odoc *)

let () =
  print_endline "Xin chào OCaml 5!"; (* In kèm xuống dòng *)
  print_string "Tên của bạn: ";       (* Không xuống dòng *)
  flush stdout;                       (* Đẩy chữ ra màn hình ngay *)
  let name = read_line () in
  print_string "Năm sinh: ";
  flush stdout;
  let year = read_line () |> int_of_string_opt |> Option.value ~default:2000 in
  Printf.printf "Chào %s! Năm 2026 bạn khoảng %d tuổi (%.0f%%).\n"
    name (2026 - year) 100.0
```

Giải thích từng dòng:
- `(* ... *)`: chú thích, lồng được nhiều lớp.
- `let () = ...`: điểm chạy chính; `()` (*unit*) giống `void`.
- Dấu `;`: ngăn cách các lệnh tuần tự; dòng cuối khối không cần `;`.
- `read_line ()`: đọc một dòng từ bàn phím thành `string`.
- `flush stdout`: đẩy bộ đệm ra màn hình trước khi chờ nhập.
- `Printf.printf`: định dạng `%s` (chuỗi), `%d` (số nguyên), `%.0f` (số thực), `%%` (dấu `%`).

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Trong OCaml, `let` tạo **liên kết bất biến** không sửa trực tiếp được; viết lại `let x = ...` chỉ tạo tên mới che tên cũ (*shadowing*). Khi cần biến thay đổi được, dùng `ref`: tạo bằng `ref 0`, đọc bằng `!r`, gán bằng `r := ...` (hoặc `incr r` / `decr r`).

OCaml **không tự ép kiểu** giữa `int` và `float`, và **không có `null`** — thay vào đó dùng `'a option` (`Some v` hoặc `None`).

```ocaml
let app_version = "5.3"
let price = 120_000        (* Dấu _ tách hàng nghìn cho dễ đọc *)
let price = price + 30_000 (* Shadowing: tạo giá trị mới = 150000 *)
let visits = ref 0         (* Biến thay đổi được *)

let () =
  visits := !visits + 1; incr visits;
  let count : int = 42 and ratio : float = 0.75 in
  let ready : bool = true and grade : char = 'A' in
  let raw_path : string = {|C:\data\log.txt|} in (* Chuỗi thô *)
  let unit_val : unit = () in
  let port = int_of_string_opt "8080" |> Option.value ~default:3000 in
  let total = float_of_int count *. ratio in
  let tag = String.make 1 grade ^ "-" ^ string_of_int (int_of_float total) in
  ignore unit_val;
  Printf.printf "v%s price=%d visits=%d ready=%b port=%d %s %s\n"
    app_version price !visits ready port tag raw_path
```

Lưu ý: bên trong hàm hay khối `let () = ...`, biến cục bộ luôn viết dạng `let ten = gia_tri in` rồi mới dùng ở các dòng sau. Chuỗi `{|...|}` rất tiện để viết JSON hoặc đường dẫn Windows chứa `\`.

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

OCaml tách riêng toán tử nguyên và số thực:
- **`int`**: `+`, `-`, `*`, `/` (chia nguyên), `mod` (chia dư).
- **`float`**: `+.`, `-.`, `*.`, `/.`, `**` (luôn có dấu chấm).
- **So sánh**: `=` (bằng), `<>` (khác — thay cho `!=`), `<`, `<=`, `>`, `>=` (cặp `==`/`!=` chỉ so sánh địa chỉ bộ nhớ).
- **Logic & Pipe**: `&&`, `||`, `not` (không dùng `!` vì `!` đọc `ref`), và `|>` truyền kết quả trái làm đối số cuối bên phải.

`if ... then ... else ...` trả về giá trị nên hai nhánh phải cùng kiểu; chỉ bỏ `else` khi `then` trả về `()`. Thay cho `switch`, dùng `match ... with` kèm kiểm tra thiếu nhánh. Vòng `for`/`while` **không có `break`/`continue`**: chọn `for`/`while` cho mảng và I/O đơn giản; `List.map`/`List.filter`/`List.fold_left` cho biến đổi tập dữ liệu; `let rec` khi cần dừng sớm.

```ocaml
let rec first_over limit = function
  | [] -> None
  | x :: rest -> if x > limit then Some x else first_over limit rest

let classify_temp t =
  if t < 15.0 then "Lạnh" else if t <= 28.0 then "Mát" else "Nóng"

let describe_day day =
  match String.lowercase_ascii day with
  | "sat" | "sun" -> "Cuối tuần"
  | ("mon" | "tue" | "wed" | "thu" | "fri") as d -> "Ngày làm (" ^ d ^ ")"
  | other -> "Không rõ: " ^ other

let () =
  let area = 3.14 *. (2.5 ** 2.0) in
  Printf.printf "area=%.2f | temp=%s | %s\n" area (classify_temp 26.5) (describe_day "Sat");
  for i = 1 to 3 do Printf.printf "%d " i done;
  print_newline ();
  let n = ref 2 in
  while !n > 0 do Printf.printf "tick=%d\n" !n; decr n done;
  let sum_sq =
    [1; 2; 3; 4] |> List.filter (fun x -> x mod 2 = 0)
    |> List.map (fun x -> x * x) |> List.fold_left (+) 0
  in
  let found = first_over 10 [3; 15; 2] |> Option.value ~default:(-1) in
  Printf.printf "sum_sq=%d | found=%d\n" sum_sq found
```

Khi truyền số âm cho hàm, luôn bọc ngoặc `(-1)` để tránh nhầm với phép trừ.

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hàm khai báo bằng `let`, tham số cách nhau bằng khoảng trắng (`f a b`, không viết `f(a, b)`), biểu thức cuối là giá trị trả về (không có `return`).

- **Đệ quy**: bắt buộc viết `let rec`.
- **Tham số nhãn (`~name`) & tùy chọn (`?(prefix = "...")`)**: truyền không phụ thuộc thứ tự; cần thêm tham số không nhãn (thường là `()`) ở cuối để điền giá trị mặc định.
- **Lambda & Closure**: `fun x -> ...` tạo hàm ẩn danh giữ được biến bên ngoài; truyền thiếu đối số tạo hàm mới (*partial application*).

```ocaml
let rect_area w h = w *. h
let clamp (x : int) (lo : int) (hi : int) : int =
  if x < lo then lo else if x > hi then hi else x

let rec factorial n = if n <= 1 then 1 else n * factorial (n - 1)

let greet ?(prefix = "Xin chào") ~name ~role () =
  Printf.sprintf "%s, %s [%s]" prefix name role

let make_adder step = fun x -> x + step

let () =
  let add10 = make_adder 10 in
  let double_w = rect_area 2.0 in (* Partial application *)
  let out = List.map (fun x -> add10 (x * 2)) [1; 2; 3] in
  print_endline (greet ~role:"Dev" ~name:"Minh" ());
  print_endline (greet ~prefix:"Chào" ~name:"Lan" ~role:"Lead" ());
  Printf.printf "area=%.1f fact=%d clamp=%d out=%s\n"
    (double_w 5.5) (factorial 5) (clamp 120 0 100)
    (String.concat "," (List.map string_of_int out))
```

Mẹo nhỏ: muốn dùng phép nhân làm hàm, hãy viết `( * )` có khoảng trắng hai bên vì `(*)` sẽ bị hiểu là dấu mở comment!

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

- **Tuple `(a, b)`**: nhóm nhiều kiểu, giải nén `let x, y = p`.
- **Record (`type user = { ... }`)**: tương tự `struct`; cập nhật bản sao `{ u with name = "Bình" }`, hoặc thêm `mutable` để gán bằng `<-`.
- **Variant (`type role = Admin | Member of string`)**: liệt kê có dữ liệu kèm `match`.
- **List (`[1; 2; 3]`)**: bất biến, ngăn bởi **chấm phẩy `;`**. Thêm đầu `x :: xs`, nối `xs @ ys`, sửa/lọc bằng `List.map` / `List.filter`.
- **Array (`[|10; 20|]`)**: sửa trực tiếp `arr.(i) <- v`, đọc `arr.(i)`.
- **Từ điển & Tập hợp**: dùng `Hashtbl.create` (`Hashtbl.replace` để ghi đè) khi cần mutable; dùng `Map.Make(String)` và `Set.Make(String)` khi cần bất biến.
- **Chuỗi (`String` & `Buffer`)**: ghép `^`, đọc ký tự `s.[i]`, `trim`, `split_on_char`, `concat`, `starts_with`, và `Buffer` cho vòng lặp ghép chuỗi.

```ocaml
type role = Admin | Member of string
type user = { id : int; name : string; mutable active : bool }
module SMap = Map.Make (String)
module SSet = Set.Make (String)

let () =
  let x, y = (10, 20) in
  let u1 = { id = 1; name = "An"; active = true } in
  let u2 = { u1 with id = 2; name = "Bình" } in
  u1.active <- false;
  let badge = function Admin -> "Admin" | Member t -> "Team:" ^ t in

  let tags = "fp" :: ["ocaml"; "cli"] |> List.map String.uppercase_ascii in
  let tags = List.filter (fun t -> t <> "CLI") tags in
  let nums = [|10; 20; 30|] in
  nums.(1) <- 99;

  let scores = Hashtbl.create 8 in
  Hashtbl.replace scores "An" 98;
  let cfg = SMap.empty |> SMap.add "port" 8080 in
  let envs = SSet.of_list ["api"; "web"; "api"] in

  let parts = "  OCaml, Rust , Go  " |> String.trim |> String.split_on_char ',' |> List.map String.trim in
  let joined = String.concat " | " parts in
  let buf = Buffer.create 32 in
  Buffer.add_string buf ("Stack: " ^ joined);

  Printf.printf "(%d,%d) %s=%b %s tags=%s arr1=%d\n"
    x y u2.name u1.active (badge (Member "Core")) (String.concat "," tags) nums.(1);
  Printf.printf "An=%d port=%d set=%d starts=%b %s\n"
    (Hashtbl.find_opt scores "An" |> Option.value ~default:0)
    (SMap.find_opt "port" cfg |> Option.value ~default:0)
    (SSet.cardinal envs) (String.starts_with ~prefix:"OCaml" joined) (Buffer.contents buf)
```

Phân biệt nhanh 3 dấu truy cập: `s.[i]` cho chuỗi, `arr.(i)` cho mảng, và `List.nth_opt xs i` cho list.

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

**Tổ chức mã với Module:** Mỗi tệp `utils.ml` tự tạo module `Utils` (viết hoa chữ đầu); trong cùng tệp dùng `module Ten = struct ... end`. Ưu tiên gọi `Module.ham` hoặc mở cục bộ `Printf.(sprintf ...)` thay vì `open` tràn lan; thêm `.mli` để giấu chi tiết nội bộ.

**Hai cơ chế xử lý lỗi:**
1. **`result` (`Ok v` / `Error e`)**: dùng cho lỗi dữ liệu dự kiến; `let ( let* ) = Result.bind` giúp nối bước kiểm tra gọn như `?` trong Rust.
2. **`try ... with` & `exception` pattern**: dùng cho lỗi I/O bất ngờ (`Sys_error`, `End_of_file`) kèm `Fun.protect ~finally` để đóng file an toàn.

```ocaml
module Text_utils = struct
  let non_empty s =
    let t = String.trim s in
    if t = "" then Error "Chuỗi rỗng" else Ok t
end

let ( let* ) = Result.bind

let parse_port raw =
  let* s = Text_utils.non_empty raw in
  match int_of_string_opt s with
  | Some p when p >= 1 && p <= 65535 -> Ok p
  | Some _ -> Error "Port ngoài khoảng [1..65535]"
  | None -> Error ("Không phải số: " ^ s)

let read_first_line path =
  match open_in path with
  | exception Sys_error msg -> Error ("Lỗi mở file: " ^ msg)
  | ic ->
      Fun.protect ~finally:(fun () -> close_in_noerr ic) (fun () ->
        try Ok (input_line ic) with End_of_file -> Error "File rỗng")

let () =
  (match parse_port " 8080 " with
   | Ok p -> Printf.printf "Port: %d\n" p
   | Error e -> Printf.printf "Lỗi: %s\n" e);
  match read_first_line "khong_ton_tai.txt" with
  | Ok s -> print_endline s
  | Error e -> print_endline e
```

**Bài tập Tổng hợp: Bộ Thống kê Chi tiêu từ CSV**

Chương trình 39 dòng dưới đây kết hợp `record`, chuỗi, `result`/`option`, `Hashtbl`, `ref`, sắp xếp và `Printf.printf`. Lưu thành `expense_summary.ml` và chạy `ocaml expense_summary.ml`:

```ocaml
(* expense_summary.ml — chạy bằng: ocaml expense_summary.ml *)
type expense = { category : string; amount : int }

let parse_line line =
  match String.split_on_char ',' line with
  | [ cat; raw_amt ] ->
      let cat = String.trim cat |> String.lowercase_ascii in
      (match int_of_string_opt (String.trim raw_amt) with
       | Some n when cat <> "" && n > 0 -> Ok { category = cat; amount = n }
       | Some _ -> Error ("Dữ liệu âm/rỗng: " ^ line)
       | None -> Error ("Không phải số: " ^ raw_amt))
  | _ -> Error ("Sai định dạng CSV: " ^ line)

let summarize ?(currency = "VND") lines =
  let totals = Hashtbl.create 8 in
  let grand_total = ref 0 in
  List.iteri (fun idx raw ->
    let s = String.trim raw in
    if s <> "" then (
      match parse_line s with
      | Ok item ->
          let cur = Hashtbl.find_opt totals item.category |> Option.value ~default:0 in
          Hashtbl.replace totals item.category (cur + item.amount);
          grand_total := !grand_total + item.amount
      | Error msg -> Printf.eprintf "[Bỏ qua dòng %d] %s\n" (idx + 1) msg)
  ) lines;
  let sorted =
    Hashtbl.fold (fun k v acc -> (k, v) :: acc) totals []
    |> List.sort (fun (_, a) (_, b) -> Int.compare b a)
  in
  Printf.printf "=== BÁO CÁO CHI TIÊU (%s) ===\n" currency;
  List.iter (fun (c, v) -> Printf.printf "- %-12s: %8d %s\n" c v currency) sorted;
  Printf.printf "TỔNG CỘNG     : %8d %s\n" !grand_total currency

let () =
  let sample =
    ["An uong, 65000"; "Di chuyen, 35000"; "an uong , 45000"; "  "; "Sach, abc"; "Ca phe, -10000"; "Di chuyen, 50000"]
  in
  summarize sample
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Dùng `+`, `*`, `/` cho `float`:** Phải thêm dấu chấm (`1.5 +. 2.0`) và dùng `float_of_int` khi tính cùng `int`.
2. **Viết `[1, 2, 3]` thay vì `[1; 2; 3]`:** Dấu phẩy `,` tạo *tuple*, nên `[1, 2, 3]` là list chỉ có 1 phần tử kiểu `(int * int * int)`.
3. **Nhầm `!=` và `!flag`:** Dùng `<>` để so sánh khác giá trị và `not flag` để phủ định boolean (`!x` chỉ dùng đọc `ref`).
4. **Quên ngoặc số âm hoặc `(*)`:** Viết `foo (-5)` thay vì `foo -5`, và `( * )` có khoảng trắng thay vì `(*)`.
5. **Thiếu `else` hoặc thừa `;;`:** Bỏ `else` chỉ hợp lệ khi `then` trả về `()`. Chỉ gõ `;;` trong REPL, không dùng trong `.ml`.
6. **Dùng `Hashtbl.add` để cập nhật:** `add` chồng thêm khóa trùng; luôn dùng `Hashtbl.replace` để ghi đè.
:::

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Bảng dưới đây tổng hợp nhanh cú pháp OCaml 5.x và Dune cho 14 tác vụ lập trình hàng ngày kèm ý nghĩa và quy tắc cần nhớ:

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi tạo dự án & chạy / biên dịch | `dune init proj app && dune exec app` / `ocaml app.ml` / `ocamlopt -o app app.ml` | `dune` quản lý dự án; `ocaml` chạy script; `ocamlopt` biên dịch native; `utop` mở REPL (kết thúc bằng `;;`) |
| Chú thích mã nguồn (Comment) | `(* 1 dòng hoặc nhiều dòng *)` / `(** doc comment *)` | Hỗ trợ lồng nhau `(* ngoài (* trong *) *)`; `(** ... *)` dùng cho tài liệu `odoc` |
| Module & nạp thư viện | `module M = struct let x = 1 end` / `open Printf` / `Printf.(sprintf "%d" x)` | Mỗi tệp `utils.ml` là module `Utils`; ưu tiên `M.f` hoặc mở cục bộ `M.(...)` thay `open` tràn lan |
| Biến bất biến & cục bộ | `let x = 10` / `let y = x + 1 in y * 2` | `let` gắn tên bất biến (viết lại chỉ che tên cũ); biến cục bộ trong hàm luôn kết thúc bằng `in` |
| Biến khả biến (`ref`) | `let c = ref 0 in c := !c + 1; incr c` | Đọc giá trị bằng `!c`, gán lại bằng `:=`, tăng/giảm nhanh bằng `incr` / `decr` |
| Khai báo hằng số cấp module | `let vat_rate = 0.1` | Không có từ khóa `const` riêng; `let` cấp cao nhất mặc định là giá trị cố định bất biến |
| Kiểu cơ bản & toán tử số thực | `let a : int = 5 and b : float = 2.0 in float_of_int a +. b` | Không tự trộn `int` và `float`; toán tử số thực luôn có dấu chấm (`+.`, `-.`, `*.`, `/.`, `**`) |
| Ép kiểu chuỗi ↔ số & so sánh | `int_of_string_opt "42"` / `string_of_int 42` / `a <> b` | `int_of_string_opt` trả `Some`/`None` an toàn; so sánh khác giá trị dùng `<>`, phủ định dùng `not` |
| Nhập / Xuất (`I/O`) & định dạng | `print_endline "Hi"` / `let s = read_line ()` / `Printf.printf "%s: %d\n" k v` | Gọi `flush stdout` trước `read_line ()` để hiện câu nhắc ngay; `;` nối các lệnh `unit` |
| Rẽ nhánh biểu thức (`if / else`) | `if cond then a else b` | Trả về giá trị nên hai nhánh phải cùng kiểu; chỉ được bỏ `else` khi nhánh `then` trả về `()` |
| Khớp mẫu đa nhánh (`match`) | `match x with \| 0 -> "zero" \| n when n > 0 -> "pos" \| _ -> "neg"` | Thay `switch`; trình biên dịch kiểm tra đủ nhánh và hỗ trợ điều kiện phụ `when` |
| Vòng lặp mệnh lệnh (`for / while`) | `for i = 0 to n - 1 do ... done` / `while !ok do ... done` | Dùng `downto` để đếm ngược; không có `break`/`continue` (thay bằng đệ quy hoặc exception nhẹ) |
| Xử lý tập hợp & Pipeline (`\|>`) | `[1; 2; 3] \|> List.filter (fun x -> x > 1) \|> List.fold_left (+) 0` | `\|>` đẩy kết quả bên trái làm đối số cuối bên phải; truyền toán tử nhân nhớ viết `( * )` |
| Định nghĩa hàm & đệ quy | `let add a b = a + b` / `let rec fact n = if n <= 1 then 1 else n * fact (n - 1)` | Gọi `add 2 3` không ngoặc; tự trả biểu thức cuối; hàm đệ quy bắt buộc có `rec` |
| Tham số nhãn & tùy chọn | `let greet ?(pre = "Chào") ~name () = pre ^ " " ^ name` | Gọi không cần đúng thứ tự `greet ~name:"An" ()`; thêm `()` cuối để điền mặc định |
| Hàm ẩn danh (`Lambda`) & Closure | `fun x -> x + 1` / `function \| Some v -> v \| None -> 0` | `fun` tạo closure giữ biến ngoài; `function` rút gọn cho `fun x -> match x with ...` |
| Kiểu dữ liệu tự định nghĩa (Variant/Record) | `type role = Admin \| Member of string` / `type u = { id : int; mutable ok : bool }` | Cập nhật bản sao Record `{ u with id = 2 }`; trường `mutable` gán tại chỗ bằng `u.ok <- false` |
| `List`, `Array` & `Tuple` | `0 :: [1; 2]` / `let a = [\|10; 20\|] in a.(0) <- 99` / `let x, y = (1, 2)` | List ngăn bởi `;` và gắn đầu `::`; Array dùng `[\|...\|]` sửa tại chỗ `a.(i)`; Tuple ngăn bởi `,` |
| `Map` bất biến & `Hashtbl` | `module SMap = Map.Make(String)` / `Hashtbl.replace t k v` / `Hashtbl.find_opt t k` | `Map.Make` tạo từ điển bất biến; `Hashtbl` khả biến (dùng `replace` thay `add` để ghi đè khóa) |
| Xử lý lỗi (`option` / `result` / `try`) | `Ok v` / `Error e` / `let ( let* ) = Result.bind` / `try ... with End_of_file -> ...` | Dùng `option`/`result` cho lỗi logic dự kiến; `try ... with` và `Fun.protect ~finally` cho lỗi `I/O` |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã nắm vững cú pháp thực hành ở Chương 0, bạn có thể học tiếp phần chuyên sâu:
- **Chương 1 (Cú pháp Cốt lõi):** Suy luận kiểu Hindley-Milner, chuỗi lười `Seq.t`, `Bigarray`, `[@tail_mod_cons]` và `=` vs `==`.
- **Chương 2 (Idioms Độc bản):** ADTs nâng cao, GADTs, Polymorphic Variants và Module/Functors bậc nhất.
- **Chương 3 (Lỗi, Module & Toolchain 2026):** Ranh giới `.mli`, `private type`, `raise_notrace`, `opam 2.2` và `dune 3.16+`.
- **Chương 4–6 (Runtime, Đồng thời & Phản biện):** Giá trị gắn thẻ 64-bit, `ocamlopt`, GC đa lõi, Effects (`Eio`), C FFI và đánh đổi kiến trúc.
:::
