# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

WebAssembly (Wasm) không phải là ngôn ngữ lập trình bậc cao hướng tới việc viết ứng dụng hằng ngày bằng tay, mà là một **đích biên dịch (compilation target)** chuẩn hóa dạng máy ảo ngăn xếp có định kiểu tĩnh (statically typed stack machine), đi kèm định dạng văn bản đẳng cấu gọi là **WAT (WebAssembly Text Format)** và định dạng nhị phân nén chặt `.wasm`. Khác với hợp ngữ x86-64 hay ARM64 vốn phơi bày thanh ghi vật lý, con trỏ ngăn xếp trần và địa chỉ nhảy tùy ý, WebAssembly thiết kế cú pháp lõi xoay quanh ba bất biến kiến trúc: xác thực một lượt trong thời gian tuyến tính $O(n)$, cô lập bộ nhớ tuyệt đối (sandboxing), và tính tất định phần cứng gần như hoàn toàn giữa các kiến trúc CPU.

## 1. Cấu trúc Module, Định dạng Nhị phân & Cú pháp S-Expression

Mọi đơn vị mã thực thi hợp lệ trong WebAssembly đều nằm gọn trong một `(module ...)` khép kín. Ở tầng nhị phân, tệp `.wasm` bắt đầu bằng 8 byte tiêu đề cố định: chuỗi magic `\0asm` (`0x00 0x61 0x73 0x6d`) theo sau là số phiên bản `0x01 0x00 0x00 0x00` (phiên bản nhị phân 1 vẫn được duy trì qua WebAssembly 2.0 và 3.0 nhờ cơ chế mở rộng tương thích ngược bằng opcode mới và section mới). Ngay sau tiêu đề là tối đa 13 **section** chuẩn phải xuất hiện theo đúng thứ tự chỉ số ID tăng dần (trừ Custom Section mang ID `0` có thể xen kẽ ở bất kỳ vị trí nào để chứa debug info DWARF, bảng tên hàm `name`, hoặc siêu dữ liệu Component Model).

Thứ tự bắt buộc của các section nhị phân — Type (`1`) → Import (`2`) → Function (`3`) → Table (`4`) → Memory (`5`) → Global (`6`) → Export (`7`) → Start (`8`) → Element (`9`) → DataCount (`12`) → Code (`10`) → Data (`11`) — không phải là lựa chọn ngẫu nhiên. Nó cho phép trình duyệt và runtime thực hiện **streaming compilation**: ngay khi gói tin HTTP chứa section `Code` (`10`) vừa tới socket, trình biên dịch đã nắm đầy đủ chữ ký kiểu, bảng import, bộ nhớ và biến toàn cục ở các section trước đó để biên dịch thẳng từng thân hàm sang mã máy mà không cần đợi tải hết toàn bộ tệp `.wasm`.

Ở tầng văn bản WAT, lập trình viên có thể viết theo hai phong cách tương đương về mặt ngữ nghĩa: **cú pháp ngăn xếp phẳng (flat instruction list)** phản ánh trực tiếp luồng bytecode, hoặc **cú pháp S-expression lồng nhau (folded form)** giúp dễ đọc và tương thích với biểu diễn trung gian IR của Binaryen. Trình lắp ráp `wasm-tools parse` sẽ "trải phẳng" (unfold) mọi S-expression từ trong ra ngoài trước khi mã hóa thành byte LEB128.

```wat
;; Định nghĩa một module hoàn chỉnh minh họa hệ kiểu Wasm 2.0/3.0,
;; biến local/global, multi-value return và hai dạng cú pháp phẳng vs folded.
(module
  ;; 1. Khai báo kiểu hàm (Type Section - ID 1)
  (type $binop_i64 (func (param i64 i64) (result i64 i32)))

  ;; 2. Biến toàn cục bất biến và khả biến (Global Section - ID 6)
  (global $magic_seed i64 (i64.const 0x9e3779b97f4a7c15))
  (global $call_counter (mut i32) (i32.const 0))

  ;; 3. Hàm dùng cú pháp S-expression lồng nhau (folded form)
  ;; Trả về cùng lúc 2 giá trị (Multi-Value): (tổng i64, cờ tràn i32)
  (func $checked_add (export "checked_add") (type $binop_i64)
    (local $sum i64)
    (local $overflow i32)

    ;; Tăng bộ đếm toàn cục: đọc -> cộng 1 -> ghi lại
    (global.set $call_counter
      (i32.add (global.get $call_counter) (i32.const 1)))

    ;; Phép cộng không dấu 64-bit và kiểm tra tràn số (wrap-around)
    (local.set $sum (i64.add (local.get 0) (local.get 1)))
    (local.set $overflow (i64.lt_u (local.get $sum) (local.get 0)))

    ;; Đẩy hai kết quả lên operand stack theo đúng thứ tự khai báo (result i64 i32)
    (local.get $sum)
    (local.get $overflow)
  )

  ;; 4. Cú pháp ngăn xếp phẳng (flat stack-machine) tương đương tuyệt đối
  (func $mix_hash (export "mix_hash") (param $x i64) (result i64)
    local.get $x
    global.get $magic_seed
    i64.xor
    i64.const 33
    i64.rotr            ;; xoay bit phải 64-bit
    ;; Giá trị còn lại duy nhất trên đỉnh ngăn xếp là giá trị trả về
  )
)
```

## 2. Hệ Kiểu Dữ liệu, Biến Cục bộ và Tính Bất biến

WebAssembly 1.0 khởi đầu chỉ với bốn kiểu số học cơ bản là `i32`, `i64`, `f32` và `f64` (trong đó số nguyên không mang dấu ở cấp kiểu mà phân biệt có dấu/không dấu ở từng chỉ thị như `i32.div_s` vs `i32.div_u`, `i32.shr_s` vs `i32.shr_u`). Nhiều tài liệu nhập môn cũ từng ghi chú sai lệch rằng `i64` không thể giao tiếp với JavaScript và biến `local` không được khởi tạo. Trên thực tế, chuẩn WebAssembly 2.0 và 3.0 đã mở rộng hệ kiểu mạnh mẽ đồng thời siết chặt ngữ nghĩa an toàn:

- **Kiểu số học (Number Types):** `i32`, `i64`, `f32`, `f64`. Số thực tuân thủ nghiêm ngặt IEEE 754-2019; giá trị `i64` hiện ánh xạ trực tiếp sang `BigInt` trong JavaScript qua chuẩn JS-BigInt-Integration.
- **Kiểu vector (Vector Type):** `v128` (128-bit SIMD), thao tác đồng thời 16 lane `i8`, 8 lane `i16`, 4 lane `i32`/`f32`, hoặc 2 lane `i64`/`f64`.
- **Kiểu tham chiếu (Reference Types & WasmGC):** `funcref` (tham chiếu hàm có thể null), `externref` (tay cầm mờ đục tới đối tượng phía host như DOM node mà Wasm không thể đọc byte bên trong), `exnref` (tham chiếu ngoại lệ), và họ kiểu quản lý bộ nhớ của WasmGC gồm `anyref`, `eqref`, `i31ref`, `structref`, `arrayref` cùng tham chiếu định kiểu chính xác `(ref $t)` (không cho phép null) và `(ref null $t)`.

Về **biến cục bộ (`local`)**, toàn bộ danh sách `local` phải được khai báo ở đầu thân hàm trước chỉ thị thực thi đầu tiên. Khác với biến stack chưa khởi tạo trong C/C++ dễ rò rỉ dữ liệu cũ trên ngăn xếp, đặc tả WebAssembly **bắt buộc khởi tạo về 0** (`0`, `0.0`, `v128.zero`, hoặc `ref.null`) cho mọi `local` có kiểu mặc định. Với kiểu tham chiếu không null `(ref $t)` trong WasmGC, trình xác thực áp dụng kiểm tra **definite initialization** (phải có lệnh `local.set` trên mọi nhánh đường đi trước khi `local.get`). Biến cục bộ luôn khả biến (`local.set`, `local.tee` vừa ghi vừa giữ lại giá trị trên đỉnh ngăn xếp); ngược lại, biến toàn cục (`global`) mặc định **bất biến** trừ khi bọc rõ bằng `(mut <valtype>)`.

## 3. Chuỗi, Slice & Tập hợp trên Linear Memory

WebAssembly cốt lõi **không có kiểu chuỗi (string), slice hay mảng động tích hợp** ở tầng chỉ thị cơ sở (trừ mảng được quản lý GC trong WasmGC). Thay vào đó, dữ liệu phức hợp nằm trong **Linear Memory** — một mảng byte liên tiếp đánh địa chỉ từ `0`, cấp phát theo bội số của **page 64 KiB** (`65.536` byte), lưu trữ theo thứ tự byte **little-endian**.

Để biểu diễn chuỗi UTF-8 hoặc slice nhị phân, các ngôn ngữ biên dịch sang Wasm như Rust, C, Zig dùng quy ước **con trỏ + độ dài (`ptr: i32, len: i32`)** (hoặc `i64` trên Memory64). Khởi tạo dữ liệu hằng vào Linear Memory được thực hiện qua **Data Section**: phân đoạn *active* tự động chép byte vào địa chỉ chỉ định lúc khởi tạo module, trong khi phân đoạn *passive* giữ byte ngoài bộ nhớ chính cho tới khi chương trình gọi lệnh khối `memory.init` rồi giải phóng bằng `data.drop`.

```wat
;; Minh họa xử lý chuỗi/slice byte trên Linear Memory,
;; passive data segment, bulk memory ops và vòng lặp có cấu trúc.
(module
  ;; Khai báo 1 page (64 KiB) tối thiểu, tối đa 16 pages (1 MiB)
  (memory $mem (export "memory") 1 16)

  ;; Active data segment: nạp sẵn chuỗi hằng tại offset 0 khi instantiate
  (data (i32.const 0) "WASM_CORE_2026")

  ;; Passive data segment: chỉ chép vào linear memory khi cần
  (data $template "PREFIX:")

  ;; Chuyển toàn bộ ký tự ASCII thường [a-z] thành hoa [A-Z] tại chỗ (in-place)
  ;; Đầu vào: fat pointer dạng cặp (ptr, len)
  (func $ascii_to_upper (export "ascii_to_upper") (param $ptr i32) (param $len i32) (result i32)
    (local $end i32)
    (local $cur i32)
    (local $ch i32)
    (local $changed i32)

    (local.set $cur (local.get $ptr))
    (local.set $end (i32.add (local.get $ptr) (local.get $len)))

    ;; Pattern chuẩn của vòng lặp while trong Wasm:
    ;; block bên ngoài để thoát (break), loop bên trong để lặp lại (continue)
    (block $break
      (loop $continue
        ;; Nếu cur >= end (so sánh không dấu) thì nhảy thoát ra cuối $break
        (br_if $break (i32.ge_u (local.get $cur) (local.get $end)))

        ;; Nạp 1 byte không dấu (zero-extend thành i32)
        (local.set $ch (i32.load8_u (local.get $cur)))

        ;; Kiểm tra 'a' (97) <= ch <= 'z' (122) bằng mẹo trừ không dấu: (ch - 97) < 26
        (if (i32.lt_u (i32.sub (local.get $ch) (i32.const 97)) (i32.const 26))
          (then
            (i32.store8 (local.get $cur) (i32.sub (local.get $ch) (i32.const 32)))
            (local.set $changed (i32.add (local.get $changed) (i32.const 1)))
          )
        )

        (local.set $cur (i32.add (local.get $cur) (i32.const 1)))
        (br $continue)
      )
    )
    (local.get $changed)
  )

  ;; Nạp passive data segment vào vùng đích bằng bulk-memory instruction
  (func $write_prefix (export "write_prefix") (param $dst i32)
    ;; memory.init $data_idx (dst_offset, src_offset, byte_len)
    (memory.init $template (local.get $dst) (i32.const 0) (i32.const 7))
  )
)
```

## 4. Luồng Điều khiển Có cấu trúc, Bảng Nhảy & Hàm

Một điểm khác biệt nền tảng giữa WebAssembly và mọi tập lệnh máy thật (ISA) hay JVM bytecode là **sự vắng mặt hoàn toàn của lệnh nhảy tùy ý (`goto` / `jmp` tới nhãn bất kỳ)**. Mọi luồng điều khiển đều phải lồng nhau theo cấu trúc cây hợp lệ với ba khối cơ bản: `block`, `loop`, và `if ... then ... else`.

Các chỉ thị nhánh (`br $label`, `br_if $label`, `br_table ...`) không mang địa chỉ byte mà mang **độ sâu lồng nhau tương đối (relative lexical depth)** tính từ khối trong cùng ra ngoài (`0` là khối hiện tại, `1` là khối cha trực tiếp). Điểm dễ gây nhầm lẫn nhất với người mới đọc WAT là hướng nhảy phụ thuộc vào loại khối đích:

- Nhảy tới `block` hoặc `if` luôn chuyển điều khiển tới **điểm kết thúc** của khối đó (tương đương `break`), đồng thời mang theo các giá trị kết quả khớp với chữ ký `(result ...)` của khối.
- Nhảy tới `loop` luôn chuyển điều khiển ngược về **đầu** khối đó (tương đương `continue`), mang theo các tham số đầu vào `(param ...)` của vòng lặp nếu có.

Để triển khai `switch` / `match` tốc độ cao mà không cần chuỗi `if-else` tuyến tính, WebAssembly cung cấp chỉ thị `br_table` ánh xạ một giá trị `i32` trên đỉnh ngăn xếp sang danh sách nhãn đích trong thời gian $O(1)$ (được JIT biên dịch thành bảng nhảy phần cứng trên mã máy), kèm nhãn mặc định cuối cùng cho các trường hợp ngoài phạm vi.

```wat
;; Minh họa br_table (pattern matching / state machine dispatch),
;; hàm gọi gián tiếp qua table và block có kiểu trả về (typed block).
(module
  (type $op_sig (func (param i32 i32) (result i32)))

  (func $add (type $op_sig) (i32.add (local.get 0) (local.get 1)))
  (func $sub (type $op_sig) (i32.sub (local.get 0) (local.get 1)))
  (func $mul (type $op_sig) (i32.mul (local.get 0) (local.get 1)))

  ;; Bảng con trỏ hàm dùng cho indirect dispatch (CFI-safe)
  (table $ops 3 funcref)
  (elem (i32.const 0) $add $sub $mul)

  ;; Dispatch bằng br_table với typed block trả về kết quả trực tiếp
  (func $eval_opcode (export "eval_opcode")
    (param $op i32) (param $a i32) (param $b i32) (result i32)
    (block $default (result i32)
      (block $case_mul
        (block $case_sub
          (block $case_add
            ;; Nếu $op == 0 -> $case_add, 1 -> $case_sub, 2 -> $case_mul, còn lại -> $default
            (local.get $op)
            (br_table $case_add $case_sub $case_mul $default)
          )
          ;; Rơi vào đây khi nhảy thoát khỏi $case_add
          (br $default (call $add (local.get $a) (local.get $b)))
        )
        ;; Nhánh $case_sub
        (br $default (call $sub (local.get $a) (local.get $b)))
      )
      ;; Nhánh $case_mul
      (call $mul (local.get $a) (local.get $b))
    )
  )

  ;; Gọi hàm gián tiếp qua chỉ số bảng: kiểm tra cả biên bảng lẫn khớp chữ ký kiểu
  (func $eval_indirect (export "eval_indirect")
    (param $fn_idx i32) (param $a i32) (param $b i32) (result i32)
    (call_indirect $ops (type $op_sig) (local.get $a) (local.get $b) (local.get $fn_idx))
  )
)
```

WebAssembly lõi không có khái niệm closure hay generics ở tầng cú pháp gốc: các ngôn ngữ nguồn phải tự hạ thấp (lower) generics bằng **monomorphization** (như Rust/C++) hoặc **type erasure + WasmGC boxed struct** (như Kotlin/Dart), và hạ thấp closure thành một struct môi trường (capture environment) đi kèm chỉ số bảng hàm hoặc `(ref $func_type)` (typed function reference).

:::concept Quy tắc Vàng của Máy Ảo Ngăn Xếp Có Cấu Trúc
Toàn bộ thiết kế cú pháp WebAssembly đánh đổi sự linh hoạt của lệnh nhảy tùy ý (`goto`) để lấy **đồ thị luồng điều khiển quy giảm được (reducible CFG)**. Vì mọi điểm nhập vòng lặp đều tường minh ở đầu khối `loop` và mọi nhánh rẽ đều mang kiểu tĩnh, trình biên dịch JIT có thể vừa xác thực an toàn kiểu, vừa xây dựng biểu diễn SSA (Static Single Assignment) và cấp phát thanh ghi chỉ trong một lượt quét duy nhất mà không cần giải thuật tìm dominator tree phức tạp.
:::
