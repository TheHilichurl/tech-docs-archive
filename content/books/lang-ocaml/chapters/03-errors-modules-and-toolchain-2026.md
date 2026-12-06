# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Trong các hệ thống sản xuất viết bằng OCaml 5, chiến lược xử lý lỗi, tổ chức ranh giới biên dịch bằng `.mli`, và quy trình xây dựng bằng `opam` + `dune` tạo thành một bộ khung kỹ thuật rất chặt chẽ. Chương này phân tích cách kết hợp giữa ngoại lệ hiệu năng cao với kiểu dữ liệu đại số tường minh, kiểm soát khả năng hiển thị (visibility) giữa các đơn vị biên dịch, và hệ sinh thái toolchain chuẩn năm 2026.

## 1. Chiến lược Xử lý Lỗi Kép: `result`/`option` vs. `exception`

OCaml duy trì song song hai cơ chế báo lỗi có chi phí runtime và mục đích thiết kế rất khác nhau:

1. **Lỗi tường minh ở tầng kiểu (`'a option` và `('a, 'e) result`)**:
   Đây là chuẩn mực cho mọi **lỗi miền nghiệp vụ dự kiến được** (lỗi phân tích cú pháp, lỗi mạng, thiếu khóa tra cứu, vi phạm quyền truy cập). Nhờ bộ kiểm tra exhaustiveness, caller bắt buộc phải xử lý trường hợp `Error e` hoặc truyền tiếp lên trên qua `let*` (`Result.bind`). Khi cần gom nhiều nguồn lỗi từ các module khác nhau mà không muốn định nghĩa kiểu enum trung gian rườm rà, các thư viện hiện đại sử dụng Polymorphic Variants làm tham số lỗi `('a, [> `Io of string | `Decode of int ]) result`.

2. **Ngoại lệ (`exception`) — kiểu Extensible Variant `exn`**:
   Trong OCaml, `exception My_error of string` không phải hệ phân cấp lớp (class hierarchy) như Java/C++, mà mở rộng một kiểu biến thể mở toàn cục tên là `exn` (`type exn = ..`). Điểm cực kỳ đặc biệt của runtime OCaml là **ném và bắt ngoại lệ cực kỳ nhanh** khi không ghi lại stack backtrace (`raise_notrace`): trình biên dịch lưu một con trỏ `trap` ngay trên ngăn xếp/thanh ghi chuyên dụng; lệnh `raise_notrace` chỉ nhảy trực tiếp tới địa chỉ `trap` và phục hồi stack pointer trong vài chu kỳ CPU (nhanh hơn nhiều so với C++ zero-cost DWARF unwinding). Tuy nhiên, `raise` thông thường khi bật `Printexc.record_backtrace true` (khuyến nghị bật trong production cho lỗi bất ngờ) phải điền bộ đệm backtrace nên có chi phí lớn hơn.
   Do đó, quy ước kỹ thuật trong OCaml 5 là:
   - Dùng `result` / `option` cho luồng lỗi dự kiến trong API công khai.
   - Dùng `exception` cho lỗi bất biến lập trình (**programming bugs**, `Invalid_argument`, `Assert_failure`), lỗi hủy tác vụ (cancellation trong Eio), hoặc thoát sớm cục bộ bên trong thuật toán tìm kiếm bằng `raise_notrace`.
   - Mọi thao tác cấp phát tài nguyên (file descriptor, mutex, socket) phải được bảo vệ bởi `Fun.protect ~finally:(fun () -> ...)` để bảo đảm giải phóng sạch ngay cả khi phát sinh ngoại lệ hoặc hủy fiber.

```ocaml
(* Kết hợp Result + Polymorphic Variant Error + Fun.protect + match exception *)
type read_error = [ `File_not_found of string | `Empty_file | `Sys of string ]

let read_first_line (path : string) : (string, [> read_error ]) result =
  match open_in_bin path with
  | exception Sys_error msg ->
      if not (Sys.file_exists path) then Error (`File_not_found path)
      else Error (`Sys msg)
  | ic ->
      Fun.protect
        ~finally:(fun () -> close_in_noerr ic)
        (fun () ->
          match input_line ic with
          | line -> Ok line
          | exception End_of_file -> Error `Empty_file)

(* Ngoại lệ cục bộ thoát sớm O(1) với raise_notrace: không lộ ra ngoài hàm *)
let find_index_fast pred arr =
  let exception Found of int in
  try
    for i = 0 to Array.length arr - 1 do
      if pred arr.(i) then raise_notrace (Found i)
    done;
    None
  with Found idx -> Some idx
```

Chú ý cú pháp `match expr with | val_pat -> ... | exception Exn -> ...`: đây là **exception pattern** chuẩn từ OCaml 4.02+, giúp xử lý ngoại lệ xảy ra *chỉ trong* biểu thức `expr` mà không vô tình nuốt ngoại lệ phát sinh bên trong thân nhánh xử lý thành công (vốn không còn nằm trong khối `try` và giữ nguyên được tối ưu hóa tail-call!).

## 2. Hệ thống Module, Compilation Units & Kiểm soát Visibility

Mỗi cặp tệp `foo.ml` (implementation) và `foo.mli` (interface) ánh xạ trực tiếp thành một **compilation unit** tương ứng module `Foo` (tự động viết hoa chữ cái đầu). Tệp `.mli` đóng vai trò bản hợp đồng API và tường lửa biên dịch:
- **Encapsulation**: mọi hàm trợ giúp, biến nội bộ, hoặc biểu diễn kiểu không được liệt kê trong `.mli` đều ẩn hoàn toàn với bên ngoài. Thậm chí `ocamlopt` có thể tối ưu hóa mạnh hơn (dead-code elimination, inlining, specialization) vì biết chắc các hàm nội bộ không bị gọi từ module khác.
- **Private Types (`type t = private ...`)**: một cơ chế tinh tế nằm giữa kiểu hoàn toàn mở và kiểu hoàn toàn trừu tượng. Kiểu `type port = private int` cho phép người dùng đọc giá trị bằng ép kiểu an toàn `(p :> int)` hoặc pattern matching (nếu là variant/record), nhưng **cấm** tự ý khởi tạo giá trị bên ngoài module — bắt buộc phải đi qua smart constructor có kiểm chứng tính hợp lệ.
- **Module Wrapping & Aliasing trong Dune**: theo mặc định, Dune bọc (wrap) tất cả các file `.ml` của một thư viện `mylib` vào một module gốc `Mylib` thông qua cơ chế **module alias** (`-no-alias-deps`, sinh tệp `mylib.ml` ẩn chứa `module Foo = Mylib__Foo`). Điều này giải quyết triệt để nạn đụng độ tên file (`Utils`, `Config`) giữa các thư viện bên thứ ba mà không phát sinh bất kỳ chi phí runtime nào, đồng thời giữ thời gian biên dịch tăng dần cực ngắn khi chỉ thay đổi thân `.ml` mà không đổi `.mli`.

```ocaml
(* Ví dụ tệp port.mli — kiểm soát chặt bất biến bằng private type *)
module type PORT = sig
  type t = private int
  val of_int : int -> (t, string) result
  val to_int : t -> int
  val well_known : t -> bool
end

module Port : PORT = struct
  type t = int
  let of_int n =
    if n >= 1 && n <= 65535 then Ok n
    else Error (Printf.sprintf "port %d out of range [1..65535]" n)
  let to_int p = p
  let well_known p = p < 1024
end

(* Người dùng có thể ép kiểu lên int bằng (:>), nhưng không thể gán thẳng int thành Port.t *)
let is_http (p : Port.t) = (p :> int) = 80
```

## 3. Build Toolchain, Quản lý Gói, Định dạng & Kiểm thử Chuẩn 2026

Hệ sinh thái phát triển OCaml đã hội tụ rất rõ ràng quanh một bộ công cụ thống nhất, loại bỏ sự phân mảnh của các công cụ đời cũ như `ocamlbuild`, `OASIS` hay `jbuilder`:

- **Dune (`dune` 3.16+)**: hệ thống build chuẩn công nghiệp cho OCaml, viết bằng chính OCaml, sử dụng cấu hình S-expression khai báo ngắn gọn (`dune-project`, `dune`). Dune xử lý song song hóa đồ thị phụ thuộc ở mức tệp, biên dịch đa ngữ cảnh (native, bytecode, `js_of_ocaml`, `melange`), tích hợp `ppx` preprocessors, chạy kiểm thử và sinh tài liệu `odoc`.
- **opam (`opam` 2.2+)**: trình quản lý gói và môi trường cô lập (**switches**, tương tự virtualenv/rustup toolchain nhưng gắn chặt từng phiên bản trình biên dịch OCaml và bộ thư viện biên dịch từ mã nguồn). Mỗi dự án hiện đại dùng **local switch** (`opam switch create . 5.3.0 --deps-only`) kết hợp lockfile (`*.opam.locked`) để tái lập chính xác môi trường CI/CD.
- **IDE & Chất lượng mã**: `ocaml-lsp-server` (dựa trên engine phân tích tăng dần `Merlin`) cung cấp hover type tức thì, nhảy tới định nghĩa, kiểm tra hole `_`, và hành động refactor trực tiếp trong VS Code / Neovim / Emacs. `ocamlformat` là bộ định dạng mã duy nhất theo chuẩn cấu hình `.ocamlformat`, còn `odoc` sinh tài liệu HTML/manpage từ comment `(** ... *)` trong `.mli`.
- **Chiến lược Kiểm thử (Testing)**:
  - **Unit testing**: `Alcotest` (tối giản, đầu ra gọn gàng, hỗ trợ Eio/Lwt).
  - **Expect tests (`ppx_expect`)**: phong cách kiểm thử đặc sản từ Jane Street — viết mã chạy và chèn thẳng khối `[%expect {| ... |}]`, chạy `dune runtest` rồi chấp nhận sai khác bằng `dune promote`. Cực kỳ hiệu quả cho compiler, parser, và định dạng đầu ra phức tạp.
  - **Property-based testing**: `QCheck` (và `QCheck-STM` / `DSCheck` đặc biệt quan trọng trên OCaml 5 để kiểm chứng tính tuyến tính và tìm lỗi race condition trong cấu trúc dữ liệu đồng thời đa lõi).

```dune
; Tệp dune-project (cấp thư mục gốc dự án)
(lang dune 3.16)
(name netcodec)
(generate_opam_files true)

(package
 (name netcodec)
 (depends
  (ocaml (>= 5.2.0))
  (dune (>= 3.16))
  (eio_main (>= 1.1))
  (alcotest :with-test)
  (ppx_expect :with-test)))

; Tệp lib/dune
(library
 (name netcodec)
 (public_name netcodec)
 (libraries eio unix)
 (preprocess (pps ppx_deriving.show))
 (flags (:standard -warn-error -A+8+11+27)))

; Tệp test/dune
(library
 (name netcodec_tests)
 (inline_tests)
 (libraries netcodec alcotest)
 (preprocess (pps ppx_expect)))
```

:::modern2026 Chuẩn Toolchain OCaml 2026: opam 2.2 Native Windows & Dune Package Management | status=evolved
Hai rào cản lịch sử lớn nhất của hệ sinh thái công cụ OCaml đã chuyển biến sâu sắc trong giai đoạn 2024–2026. Thứ nhất, **opam 2.2+** chính thức hỗ trợ **native Windows** (không còn phải dựa vào Cygwin thủ công hay WSL cho quy trình cơ bản), giúp triển khai CI đa nền tảng trơn tru hơn đáng kể. Thứ hai, **Dune Package Management** (tính năng hợp nhất quản lý gói ngay bên trong `dune` thông qua `dune pkg lock` và `dune build`, xây dựng dự án mà không cần cấu hình `opam switch` thủ công) đã đạt độ chín thực tiễn cao cho các dự án thuần OCaml — đưa trải nghiệm khởi tạo dự án gần lại với mô hình `cargo` của Rust. Cùng lúc đó, tiêu chuẩn CI 2026 khuyến nghị tách biệt hai chế độ cờ cảnh báo của Dune: dùng profile `dev` cho lập trình hằng ngày (cho phép cảnh báo không chặn build) và `--profile=release` cùng kiểm tra nghiêm ngặt trên CI đối với `Warning 8` (partial match) và `Warning 11` (redundant pattern).
:::

Một lưu ý quan trọng trong tệp `dune` ở trên là cờ `-warn-error`: tuyệt đối không đặt `-warn-error +A` trong bản phát hành public package (vì phiên bản OCaml mới hơn có thể thêm warning mới làm vỡ build của người dùng hạ nguồn); Dune tự động tắt `warn-error` ở chế độ `--profile=release` để ngăn thảm họa phụ thuộc này. Với nền tảng vững chắc về cú pháp, module và quy trình build, Chương 4 sẽ đi thẳng xuống tầng phần cứng để giải phẫu cách toàn bộ các khái niệm trừu tượng này ánh xạ thành bit, byte, thanh ghi và bộ thu gom rác đa lõi của OCaml 5.
