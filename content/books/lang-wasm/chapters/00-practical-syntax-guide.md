# Chương 0: Cẩm nang Cú pháp Thực tế WebAssembly (WAT) — Từ Số 0 đến Tự viết Chương trình

WebAssembly (**Wasm**) là định dạng mã nhị phân (`.wasm`) chạy trong trình duyệt, Node.js hoặc trên máy chủ qua runtime như `wasmtime`. Để con người đọc và tự viết trực tiếp mã WebAssembly, chuẩn W3C cung cấp **WAT (WebAssembly Text Format)** — ngôn ngữ văn bản ánh xạ 1-1 với tệp `.wasm`.

Khác với Python hay JavaScript, WebAssembly hoạt động như một **máy tính dùng ngăn xếp (stack machine)** và mọi lệnh đều bọc trong ngoặc tròn `(...)`. Chương này giúp bạn hiểu từng từ khóa, ký hiệu để tự viết và chạy ngay chương trình thật trước khi đi sâu vào cơ chế nội tại ở Chương 1–6.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Mỗi tệp WAT là một khối `(module ...)` chứa các hàm `(func ...)`, biến và bộ nhớ. Một module hoạt động như thư viện đóng gói: muốn gọi hàm từ bên ngoài, bạn phải gắn `(export "...")`.

```wat
;; Comment 1 dòng: bắt đầu bằng hai dấu chấm phẩy
(; Comment nhiều dòng: bọc trong (; ... ;) và (; lồng nhau được ;) ;)

(module
  ;; Hàm nội bộ $cong và tên công khai "add" để bên ngoài gọi được
  (func $cong (export "add") (param $a i32) (param $b i32) (result i32)
    ;; Đọc tham số $a, $b rồi cộng lại và trả về kết quả
    (i32.add (local.get $a) (local.get $b))
  )
)
```

Lưu thành `hello_math.wat` và chạy ngay bằng `wasmtime` và `wasm-tools`:

```bash
# Cách 1: Chạy trực tiếp file .wat với hàm "add" và hai tham số 15, 27
wasmtime run --invoke add hello_math.wat 15 27
# Kết quả: 42

# Cách 2: Biên dịch .wat -> .wasm, kiểm tra hợp lệ rồi chạy
wasm-tools parse hello_math.wat -o hello_math.wasm
wasm-tools validate hello_math.wasm
wasmtime run --invoke add hello_math.wasm 15 27
```

**Giải thích từng ký hiệu và dòng lệnh:**
- `(...)`: Cặp ngoặc tròn bọc mọi biểu thức (**S-expression**). Tên lệnh luôn đứng ngay sau dấu `(`.
- `(module ...)`: Khung chứa bắt buộc bao quanh toàn bộ chương trình.
- `(func $cong ...)`: Khai báo hàm. Tên nội bộ trong WAT luôn bắt đầu bằng `` `$` `` (như `` `$cong` ``, `` `$a` ``, `` `$b` ``).
- `(export "add")`: Công khai hàm ra ngoài với tên `"add"`. Thiếu từ khóa này, hàm mặc định là riêng tư (`private`).
- `(param $a i32) (param $b i32)`: Hai tham số kiểu số nguyên 32-bit (`i32`).
- `(result i32)`: Hàm trả về đúng một giá trị kiểu `i32`.
- `(local.get $a)`: Đọc giá trị tham số/biến cục bộ `` `$a` ``.
- `(i32.add ...)`: Cộng hai số `i32`. Ngoài kiểu lồng ngoặc (**folded**), WAT còn cho phép viết phẳng (**flat**): `local.get $a`, `local.get $b`, `i32.add` trên từng dòng — cả hai sinh ra mã hoàn toàn giống nhau.

### Nhập/Xuất (I/O) trong WebAssembly

Vì chạy trong hộp cát bảo mật (sandbox), WebAssembly **không có `print()` hay `input()` dựng sẵn**. Mọi I/O đều đi qua hàm từ môi trường ngoài (Host/WASI) đưa vào bằng `import`:
1. **Thử nghiệm nhanh:** Truyền input qua `--invoke` (hoặc từ JavaScript) và nhận output qua `(result ...)`.
2. **In văn bản ra màn hình (`stdout`) / đọc bàn phím (`stdin`):** Dùng chuẩn **WASI** với `fd_write` (`fd = 1`) hoặc `fd_read` (`fd = 0`) thông qua vùng nhớ `(memory ...)`:

```wat
(module
  ;; Nhập hàm fd_write từ WASI để ghi văn bản ra màn hình
  (import "wasi_snapshot_preview1" "fd_write"
    (func $fd_write (param i32 i32 i32 i32) (result i32)))
  (memory (export "memory") 1) ;; 1 trang nhớ (64 KiB), bắt buộc export để WASI đọc được
  (data (i32.const 8) "Hello, WebAssembly!\n") ;; Đặt chuỗi 20 byte từ ô nhớ 8

  ;; Hàm _start tự chạy khi gõ: wasmtime run hello_io.wat
  (func (export "_start")
    (i32.store (i32.const 0) (i32.const 8))  ;; Ô 0: vị trí chuỗi (8)
    (i32.store (i32.const 4) (i32.const 20)) ;; Ô 4: độ dài chuỗi (20)
    ;; Gọi fd_write(stdout=1, mô tả ở ô 0, 1 chuỗi, lưu số byte đã ghi tại ô 100)
    (drop (call $fd_write (i32.const 1) (i32.const 0) (i32.const 1) (i32.const 100)))
  )
)
```

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

WebAssembly **định kiểu tĩnh nghiêm ngặt** và không bao giờ tự ép kiểu ngầm giữa các loại số:
- `i32`: Số nguyên 32-bit (dùng cho chỉ số, bộ đếm, mã lỗi và **Boolean**: `0` = `false`, khác `0` = `true`).
- `i64`: Số nguyên 64-bit (dùng cho số lớn, ID, số tiền lớn).
- `f32` / `f64`: Số thực dấu phẩy động 32-bit và 64-bit (nên ưu tiên `f64`).
- **Giá trị rỗng / Tùy chọn (`null` / `option`):** Với số nguyên, thường dùng giá trị quy ước (như `-1`) hoặc trả về thêm cờ hợp lệ `(result i32 i32)`. Kiểu tham chiếu (`funcref`, `externref`) dùng `ref.null`; ở tầng giao diện đa ngôn ngữ **WIT** có kiểu `option<T>`.

Quy tắc khai báo biến và ép kiểu:
- **Biến cục bộ `(local $ten <kiểu>)`:** Phải khai báo ở **đầu thân hàm**, tự khởi tạo bằng `0` / `0.0`. Đọc bằng `local.get`, ghi bằng `local.set`, hoặc `local.tee` (vừa lưu vừa giữ giá trị cho lệnh ngoài dùng tiếp).
- **Hằng số & Biến toàn cục `(global ...)`:** Mặc định là **hằng số bất biến**; thêm `(mut <kiểu>)` nếu cần sửa bằng `global.set`.
- **Ép kiểu tường minh:** Dùng lệnh chuyển đổi rõ ràng như `i64.extend_i32_s`, `i32.wrap_i64`, `f64.convert_i64_s`, `i32.trunc_sat_f64_s`.

```wat
(module
  (global $THUE_VAT f64 (f64.const 0.10))       ;; Hằng số (không có mut)
  (global $tong_don (mut i32) (i32.const 0))     ;; Biến toàn cục (có mut)

  ;; Chạy thử: wasmtime run --invoke calc_bill types_and_vars.wat 500 3 -> 1600
  (func (export "calc_bill") (param $gia i32) (param $sl i32) (result i32)
    (local $tam_tinh i64)
    (local $sau_thue f64)
    (local $don_lon i32) ;; Boolean dạng i32

    (global.set $tong_don (i32.add (global.get $tong_don) (i32.const 1)))

    ;; Ép i32 -> i64 trước khi nhân, local.tee lưu $tam_tinh rồi truyền sang f64
    (local.set $sau_thue
      (f64.convert_i64_s
        (local.tee $tam_tinh
          (i64.mul (i64.extend_i32_s (local.get $gia))
                   (i64.extend_i32_s (local.get $sl))))))

    (local.set $sau_thue
      (f64.mul (local.get $sau_thue) (f64.add (f64.const 1.0) (global.get $THUE_VAT))))

    ;; Kiểm tra đơn >= 1000 (trả về 1 hoặc 0), giảm trừ 50 nếu đúng
    (local.set $don_lon (i64.ge_s (local.get $tam_tinh) (i64.const 1000)))
    (i32.sub (i32.trunc_sat_f64_s (local.get $sau_thue))
             (i32.mul (local.get $don_lon) (i32.const 50)))
  )

  (func (export "order_count") (result i32) (global.get $tong_don))
)
```

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

Vì `i32`/`i64` không gắn dấu vào tên kiểu, các phép toán phụ thuộc dấu sẽ có hậu tố **`_s`** (có dấu) hoặc **`_u`** (không dấu):
- **Số học:** `add`, `sub`, `mul`, `div_s`/`div_u`, `rem_s`/`rem_u` (chia lấy dư `%`). Số thực thêm `sqrt`, `abs`, `neg`.
- **So sánh (trả về `i32` `0` hoặc `1`):** `eq`, `ne`, `lt_s`, `gt_s`, `le_s`, `ge_s`, và `eqz` (`== 0`, dùng thay toán tử `!`).
- **Bitwise:** `and`, `or`, `xor`, `shl`, `shr_s`/`shr_u`. Với logic ngắt mạch (`&&`, `||`), dùng `if` lồng nhau.

WAT không có từ khóa `while` hay `for` mà dùng **`block`**, **`loop`** và lệnh nhảy **`br` / `br_if`**. Hãy nhớ hai quy tắc chọn cấu trúc sau:
- Nhảy tới nhãn **`block`** (hoặc `if`) là nhảy **THOÁT RA CUỐI KHỐI** (giống **`break`**).
- Nhảy tới nhãn **`loop`** là nhảy **QUAY LẠI ĐẦU VÒNG LẶP** (giống **`continue`**).
- Dùng `(if ... (then ...) (else ...))` cho 2–3 nhánh đơn giản; dùng **`br_table`** khi rẽ nhiều nhánh theo số nguyên `0, 1, 2...` (tương đương `switch`/`match`); dùng `(block $break (loop $continue ...))` cho mọi vòng lặp.

```wat
(module
  ;; 1. if/else trả về giá trị (thêm (result i32) ngay sau if)
  ;; Chạy thử: wasmtime run --invoke grade control_flow.wat 90 -> 1
  (func (export "grade") (param $s i32) (result i32)
    (if (result i32) (i32.ge_s (local.get $s) (i32.const 85))
      (then (i32.const 1))
      (else
        (if (result i32) (i32.ge_s (local.get $s) (i32.const 50))
          (then (i32.const 2))
          (else (i32.const 0))
        )
      )
    )
  )

  ;; 2. Switch/Match nhiều nhánh bằng br_table (0 -> +0, 1 -> +10, 2 -> +25, khác -> +50)
  ;; Chạy thử: wasmtime run --invoke apply_fee control_flow.wat 2 100 -> 125
  (func (export "apply_fee") (param $plan i32) (param $amt i32) (result i32)
    (block $default
      (block $c2
        (block $c1
          (block $c0 (local.get $plan) (br_table $c0 $c1 $c2 $default))
          (return (local.get $amt))
        )
        (return (i32.add (local.get $amt) (i32.const 10)))
      )
      (return (i32.add (local.get $amt) (i32.const 25)))
    )
    (i32.add (local.get $amt) (i32.const 50))
  )

  ;; 3. Vòng lặp tính tổng các số chẵn từ 1..$n (dùng cả break và continue)
  ;; Chạy thử: wasmtime run --invoke sum_even control_flow.wat 6 -> 12
  (func (export "sum_even") (param $n i32) (result i32)
    (local $i i32) (local $sum i32)
    (block $break
      (loop $continue
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br_if $break (i32.gt_s (local.get $i) (local.get $n)))      ;; Thoát (break)
        (if (i32.rem_s (local.get $i) (i32.const 2)) (then (br $continue))) ;; Lẻ -> bỏ qua
        (local.set $sum (i32.add (local.get $sum) (local.get $i)))
        (br $continue)
      )
    )
    (local.get $sum)
  )
)
```

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

- **Multi-value return:** Khác với C hay Java, một hàm WAT có thể trả về **nhiều giá trị cùng lúc**, ví dụ `(result i32 i32)` trả đồng thời cả thương và số dư.
- **Tham số mặc định:** WAT không có cú pháp `param = 10` hay nạp chồng tên hàm; thay vào đó, bạn viết một hàm bọc (wrapper) gọi sang hàm chính kèm giá trị mặc định.
- **Callback / Lambda:** WAT không cho viết hàm ẩn danh tại chỗ. Để truyền hàm làm tham số, bạn đặt danh sách hàm vào **`(table ... funcref)`** qua **`(elem ...)`** và gọi bằng **`call_indirect`** (hoặc dùng `call_ref` trong Wasm 3.0).

```wat
(module
  (type $unary (func (param i32) (result i32)))

  ;; 1. Trả về cùng lúc 2 giá trị (thương, số dư)
  ;; Chạy thử: wasmtime run --invoke divmod funcs.wat 17 5 -> 3 và 2
  (func (export "divmod") (param $a i32) (param $b i32) (result i32 i32)
    (i32.div_s (local.get $a) (local.get $b))
    (i32.rem_s (local.get $a) (local.get $b))
  )

  ;; 2. Hàm bọc mô phỏng tham số mặc định (factor = 10)
  (func $scale (export "scale") (param $x i32) (param $k i32) (result i32)
    (i32.mul (local.get $x) (local.get $k))
  )
  (func (export "scale_default") (param $x i32) (result i32)
    (call $scale (local.get $x) (i32.const 10))
  )

  ;; 3. Bảng callback: chỉ số 0 là $double, chỉ số 1 là $square
  (func $double (type $unary) (i32.mul (local.get 0) (i32.const 2)))
  (func $square (type $unary) (i32.mul (local.get 0) (local.get 0)))
  (table $cb 2 funcref)
  (elem (i32.const 0) $double $square)

  ;; Chạy thử: wasmtime run --invoke apply_twice funcs.wat 1 3 -> 81
  (func (export "apply_twice") (param $fn i32) (param $x i32) (result i32)
    (local $tmp i32)
    (local.set $tmp (call_indirect $cb (type $unary) (local.get $x) (local.get $fn)))
    (call_indirect $cb (type $unary) (local.get $tmp) (local.get $fn))
  )
)
```

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

WebAssembly lõi lưu dữ liệu phức hợp trong **Linear Memory** (vùng nhớ byte liên tiếp):
- **Array / List / Slice:** Mảng `i32` đặt liên tiếp tại địa chỉ `4 + index * 4` (mỗi `i32` chiếm 4 byte), đọc/ghi bằng `i32.load` và `i32.store`.
- **Set:** Với tập ID nhỏ (`0..31`), dùng **Bitmask trên 1 biến `i32`** (thêm bằng `i32.or`, kiểm tra bằng `i32.and`, xóa bằng `i32.xor` + `i32.and`).
- **Map / Record / Tuple:** Lưu struct bằng offset cố định trong `memory`, dùng mảng cặp `(key, val)` cho Map nhỏ, hoặc khai báo `record`, `list<T>`, `tuple<A, B>`, `flags` ở tầng giao diện **WIT** khi kết hợp Rust/Go/JS.
- **Chuỗi (String):** Biểu diễn bằng cặp **`(ptr, len)`**. Đọc từng byte bằng `i32.load8_u`; **search/split** bằng vòng quét ký tự phân tách; **trim** bằng dịch `ptr` và giảm `len`; **join/format** bằng `memory.copy` và `i32.store8`.

```wat
(module
  (memory (export "memory") 1)
  ;; Hàm nội bộ tính địa chỉ phần tử thứ $i trong mảng bắt đầu từ ô 4
  (func $addr (param $i i32) (result i32)
    (i32.add (i32.const 4) (i32.mul (local.get $i) (i32.const 4)))
  )

  ;; --- 1. CRUD Danh sách i32 (ô 0 lưu độ dài, tối đa 16 phần tử) ---
  (func (export "list_push") (param $v i32) (result i32) ;; Create
    (local $len i32)
    (local.set $len (i32.load (i32.const 0)))
    (if (i32.ge_u (local.get $len) (i32.const 16)) (then (return (i32.const -1))))
    (i32.store (call $addr (local.get $len)) (local.get $v))
    (i32.store (i32.const 0) (local.tee $len (i32.add (local.get $len) (i32.const 1))))
    (local.get $len)
  )
  (func (export "list_get") (param $i i32) (result i32) ;; Read
    (if (i32.ge_u (local.get $i) (i32.load (i32.const 0))) (then (return (i32.const -1))))
    (i32.load (call $addr (local.get $i)))
  )
  (func (export "list_set") (param $i i32) (param $v i32) (result i32) ;; Update
    (if (i32.ge_u (local.get $i) (i32.load (i32.const 0))) (then (return (i32.const 0))))
    (i32.store (call $addr (local.get $i)) (local.get $v))
    (i32.const 1)
  )
  (func (export "list_remove") (param $i i32) (result i32) ;; Delete (dồn phần tử cuối)
    (local $len i32)
    (local.set $len (i32.load (i32.const 0)))
    (if (i32.ge_u (local.get $i) (local.get $len)) (then (return (i32.const 0))))
    (local.set $len (i32.sub (local.get $len) (i32.const 1)))
    (i32.store (call $addr (local.get $i)) (i32.load (call $addr (local.get $len))))
    (i32.store (i32.const 0) (local.get $len))
    (i32.const 1)
  )

  ;; --- 2. Set ID 0..31 bằng Bitmask ---
  (global $tags (mut i32) (i32.const 0))
  (func (export "set_add") (param $id i32)
    (global.set $tags (i32.or (global.get $tags) (i32.shl (i32.const 1) (local.get $id))))
  )
  (func (export "set_has") (param $id i32) (result i32)
    (i32.and (i32.shr_u (global.get $tags) (local.get $id)) (i32.const 1))
  )

  ;; --- 3. Chuỗi: Trim, Search/Split & Join ---
  (data (i32.const 256) "  wasm,2026  ") ;; 13 byte tại ô 256

  ;; Trim khoảng trắng ' ' (ASCII 32) hai đầu -> trả về cặp (258, 9)
  (func (export "trim_demo") (result i32 i32)
    (local $p i32) (local $n i32)
    (local.set $p (i32.const 256)) (local.set $n (i32.const 13))
    (block $dl (loop $l
      (br_if $dl (i32.eqz (local.get $n)))
      (br_if $dl (i32.ne (i32.load8_u (local.get $p)) (i32.const 32)))
      (local.set $p (i32.add (local.get $p) (i32.const 1)))
      (local.set $n (i32.sub (local.get $n) (i32.const 1))) (br $l)))
    (block $dr (loop $r
      (br_if $dr (i32.eqz (local.get $n)))
      (br_if $dr (i32.ne (i32.load8_u (i32.add (local.get $p) (i32.sub (local.get $n) (i32.const 1)))) (i32.const 32)))
      (local.set $n (i32.sub (local.get $n) (i32.const 1))) (br $r)))
    (local.get $p) (local.get $n)
  )

  ;; Search/Split: tìm vị trí ký tự $ch (44 = ',') trong chuỗi (p, n) -> -1 nếu không thấy
  (func (export "find_char") (param $p i32) (param $n i32) (param $ch i32) (result i32)
    (local $i i32)
    (block $miss (loop $scan
      (br_if $miss (i32.ge_u (local.get $i) (local.get $n)))
      (if (i32.eq (i32.load8_u (i32.add (local.get $p) (local.get $i))) (local.get $ch))
        (then (return (local.get $i))))
      (local.set $i (i32.add (local.get $i) (i32.const 1))) (br $scan)))
    (i32.const -1)
  )

  ;; Join: ghép (p1, l1) + '-' + (p2, l2) tại địa chỉ 512, trả về tổng độ dài
  (func (export "join_dash") (param $p1 i32) (param $l1 i32) (param $p2 i32) (param $l2 i32) (result i32)
    (memory.copy (i32.const 512) (local.get $p1) (local.get $l1))
    (i32.store8 (i32.add (i32.const 512) (local.get $l1)) (i32.const 45)) ;; '-'
    (memory.copy (i32.add (i32.const 513) (local.get $l1)) (local.get $p2) (local.get $l2))
    (i32.add (local.get $l1) (i32.add (local.get $l2) (i32.const 1)))
  )
)
```

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

Mỗi tệp `.wat` là một `(module ...)` đóng gói kín: chỉ thành phần có `(export "...")` mới lộ ra ngoài, còn muốn dùng thư viện từ JS, WASI hay module khác thì khai báo `(import ...)` ở đầu file (với dự án đa ngôn ngữ lớn, chuẩn **WIT** `.wit` thay thế việc truyền con trỏ thủ công). Để xử lý lỗi cơ bản trong WAT, bạn dùng 3 mẫu: trả mã lỗi (`-1`), trả cặp `(result <giá_trị> <cờ_lỗi>)` kiểu `Result`, hoặc ngắt khẩn cấp bằng `(unreachable)` khi gặp lỗi logic bất khả kháng.

Chương trình hoàn chỉnh 43 dòng dưới đây kết hợp biến cục bộ, danh sách điểm trong bộ nhớ, vòng lặp, hàm định dạng số nguyên (`$print_str`, `$print_u32`), kiểm tra lỗi biên `[0..100]` và in báo cáo ra màn hình với `wasmtime run grade_report.wat`:

```wat
(module
  (import "wasi_snapshot_preview1" "fd_write" (func $fd_write (param i32 i32 i32 i32) (result i32)))
  (memory (export "memory") 1)
  (data (i32.const 64) "Sum: ") (data (i32.const 70) " | Avg: ")
  (data (i32.const 80) "ERR: bad\n") (data (i32.const 90) "\n")
  (func $print_str (param $ptr i32) (param $len i32)
    (i32.store (i32.const 0) (local.get $ptr)) (i32.store (i32.const 4) (local.get $len))
    (drop (call $fd_write (i32.const 1) (i32.const 0) (i32.const 1) (i32.const 12)))
  )
  (func $print_u32 (param $n i32)
    (local $pos i32)
    (local.set $pos (i32.const 120))
    (block $done
      (loop $digits
        (local.set $pos (i32.sub (local.get $pos) (i32.const 1)))
        (i32.store8 (local.get $pos) (i32.add (i32.rem_u (local.get $n) (i32.const 10)) (i32.const 48)))
        (local.set $n (i32.div_u (local.get $n) (i32.const 10)))
        (br_if $done (i32.eqz (local.get $n)))
        (br $digits)
      )
    )
    (call $print_str (local.get $pos) (i32.sub (i32.const 120) (local.get $pos)))
  )
  (func (export "_start")
    (local $i i32) (local $sum i32) (local $val i32)
    (i32.store (i32.const 16) (i32.const 85)) (i32.store (i32.const 20) (i32.const 92))
    (i32.store (i32.const 24) (i32.const 78)) (i32.store (i32.const 28) (i32.const 95))
    (block $end
      (loop $next
        (br_if $end (i32.ge_u (local.get $i) (i32.const 4)))
        (local.set $val (i32.load (i32.add (i32.const 16) (i32.mul (local.get $i) (i32.const 4)))))
        (if (i32.or (i32.lt_s (local.get $val) (i32.const 0)) (i32.gt_s (local.get $val) (i32.const 100)))
          (then (call $print_str (i32.const 80) (i32.const 9)) (return)))
        (local.set $sum (i32.add (local.get $sum) (local.get $val)))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $next)
      )
    )
    (call $print_str (i32.const 64) (i32.const 5)) (call $print_u32 (local.get $sum))
    (call $print_str (i32.const 70) (i32.const 8)) (call $print_u32 (i32.div_u (local.get $sum) (i32.const 4)))
    (call $print_str (i32.const 90) (i32.const 1))
  )
)
```

Chạy `wasmtime run grade_report.wat` sẽ in ra `Sum: 350 | Avg: 87`. Nếu sửa `95` thành `105`, nhánh kiểm tra lỗi sẽ in `ERR: bad` và thoát sớm an toàn.

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Đặt `(local ...)` giữa thân hàm:** Mọi khai báo `local` bắt buộc nằm ngay đầu hàm trước mọi lệnh thực thi.
2. **Nhầm `block` và `loop`:** Nhảy (`br`/`br_if`) tới `block` là **thoát ra cuối** (`break`), còn tới `loop` là **lặp lại từ đầu** (`continue`).
3. **Trộn `i32`, `i64`, `f64` không ép kiểu:** Phải gọi tường minh `i64.extend_i32_s`, `f64.convert_i32_s`, `i32.trunc_sat_f64_s`.
4. **Thừa giá trị trên stack:** Hàm trả về giá trị nhưng không dùng (như `fd_write`) phải bọc trong `(drop ...)`.
5. **Quên `export`:** Thiếu `(export "...")` trên `func` hoặc `memory` khiến `wasmtime` / JavaScript không gọi hoặc không đọc được dữ liệu.
:::

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Tra nhanh cú pháp chuẩn **WebAssembly Text Format (WAT)** cùng lệnh kiểm tra/chạy với `wasmtime` và `wasm-tools`, kèm quy tắc stack machine ở cột phải.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Chạy, kiểm tra & biên dịch (CLI) | `wasmtime run --invoke add app.wat 2 3` · `wasm-tools parse a.wat -o a.wasm && wasm-tools validate a.wasm` | Chạy trực tiếp tệp `.wat` bằng `wasmtime`, hoặc dịch sang nhị phân `.wasm` và xác thực kiểu qua `wasm-tools`. |
| Khung module & công khai (`export`) | `(module (func (export "_start") ... ) (memory (export "memory") 1))` | Mọi mã WAT nằm trong `(module ...)`; thiếu `(export "...")` thì hàm và vùng nhớ mặc định là riêng tư. |
| Chú thích mã nguồn (Comment) | `;; Comment 1 dòng` · `(; Comment nhiều (; lồng nhau ;) ;)` | `;;` bỏ qua phần còn lại của dòng; khối `(; ... ;)` hỗ trợ lồng nhiều tầng bên trong nhau. |
| Nhập hàm/tài nguyên (`import`) | `(import "wasi_snapshot_preview1" "fd_write" (func $fd_write (param i32 i32 i32 i32) (result i32)))` | Khai báo `import` phải đặt ở đầu module để xin hàm I/O hoặc tài nguyên từ Host / WASI. |
| Tạo biến cục bộ (`local`) & đọc/ghi | `(local $x i32)` · `(local.get $x)` · `(local.set $x ...)` · `(local.tee $x ...)` | Khai báo ngay đầu thân hàm, tự khởi tạo `0`; `local.tee` vừa lưu vào `$x` vừa giữ lại giá trị trên stack. |
| Hằng số & biến toàn cục (`global`) | `(global $VAT f64 (f64.const 0.1))` · `(global $cnt (mut i32) (i32.const 0))` | Mặc định bất biến (hằng số); thêm `(mut <kiểu>)` khi cần cập nhật bằng `(global.set $cnt ...)`. |
| Kiểu cơ bản & Ép kiểu tường minh | `(i64.extend_i32_s (local.get $x))` · `(f64.convert_i32_s ...)` · `(i32.trunc_sat_f64_s ...)` | Wasm chỉ có 4 kiểu số gốc (`i32`, `i64`, `f32`, `f64`) và **không tự ép kiểu ngầm** (`_s` có dấu, `_u` không dấu). |
| Số học, so sánh & Boolean (`i32`) | `(i32.add a b)` · `(i32.div_s a b)` · `(i32.lt_s a b)` · `(i32.eqz v)` | So sánh trả về `i32` (`1` = đúng, `0` = sai); `eqz` kiểm tra `== 0` (dùng thay toán tử phủ định `!`). |
| Nhập / Xuất (`WASI stdout` & `data`) | `(data (i32.const 8) "Hi\n")` · `(i32.store (i32.const 0) (i32.const 8))` · `(drop (call $fd_write ...))` | Wasm không có `print` sẵn; nạp chuỗi qua `(data ...)` rồi truyền `iovec` `(ptr, len)` cho `fd_write` (và `drop` kết quả thừa). |
| Rẽ nhánh có điều kiện (`if / else`) | `(if (result i32) cond (then (i32.const 1)) (else (i32.const 0)))` | Bắt buộc ghi `(result <kiểu>)` khi `if` trả giá trị về stack; bỏ `(result ...)` khi chỉ chạy lệnh phụ. |
| Rẽ nhánh nhiều nhánh (`br_table`) | `(block $d (block $1 (block $0 (local.get $k) (br_table $0 $1 $d)) (return ...)) (return ...))` | Nhảy theo chỉ số `0, 1, ...` tới nhãn tương ứng hoặc nhảy vào nhãn mặc định cuối cùng (`$d`) nếu vượt ngưỡng. |
| Vòng lặp (`block` + `loop` + `br_if`) | `(block $break (loop $next (br_if $break cond) ... (br $next)))` | Nhảy tới `block` (`$break`) là thoát khối (`break`); nhảy tới `loop` (`$next`) là quay lại đầu vòng lặp (`continue`). |
| Đệ quy & kết thúc hàm (`return`) | `(func $fact (param $n i32) (result i32) ... (call $fact (i32.sub ...)))` | Giá trị còn lại trên đỉnh stack cuối thân hàm tự động là giá trị trả về; dùng `(return ...)` để thoát sớm. |
| Định nghĩa hàm & Multi-value | `(func $divmod (param $a i32) (param $b i32) (result i32 i32) ...)` | Một hàm WAT có thể trả về **nhiều giá trị cùng lúc**; mô phỏng tham số mặc định bằng hàm bọc gọi `call`. |
| Callback / Hàm gián tiếp (`call_indirect`) | `(type $fn (func (param i32) (result i32)))` · `(table $t 2 funcref)` · `(call_indirect $t (type $fn) arg $idx)` | WAT lõi không có lambda nội dòng; đặt hàm vào `(table ...)` qua `(elem ...)` và gọi động theo chỉ số `$idx`. |
| Kiểu dữ liệu tự định nghĩa (Struct / WIT) | `(type $pt (struct (field $x i32) (field $y i32)))` · `WIT: record pt { x: s32, y: s32 }` | Lõi WAT tự quản lý offset trong `memory`; WasmGC có `(struct ...)`/`(array ...)`; Component Model dùng `.wit`. |
| Mảng / Danh sách trong `Linear Memory` | `(memory (export "memory") 1)` · `(i32.store addr val)` · `(i32.load addr)` | 1 trang nhớ = `64 KiB`; phần tử `i32` thứ `i` nằm tại `base + i * 4`; đọc/ghi 1 byte chuỗi bằng `i32.load8_u` / `i32.store8`. |
| Tập hợp Bitmask & Nối chuỗi (`memory.copy`) | `(i32.or $mask (i32.shl (i32.const 1) $id))` · `(memory.copy $dst $src $len)` | Lưu tập ID `0..31` gọn trong 1 biến `i32` bằng phép dịch bit; sao chép/ghép vùng byte nhanh bằng `memory.copy`. |
| Xử lý lỗi: Mã lỗi / Multi-value Result | `(func $parse (param i32) (result i32 i32) ...)` · `WIT: result<u32, string>` | Mẫu an toàn trong WAT là trả về giá trị kèm cờ hợp lệ `(result val ok)` (hoặc `-1`), không làm ngắt module. |
| Ngắt khẩn cấp & Ngoại lệ (`unreachable`) | `(unreachable)` · `(try_table (result i32) (catch $err $handler) ...)` | `(unreachable)` gây trap dừng module ngay khi vi phạm bất biến; Wasm 3.0 bổ sung `try_table`/`throw` cho ngoại lệ. |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã nắm vững cú pháp WAT thực tế ở Chương 0, bạn có thể chuyển thẳng sang các chương chuyên sâu tiếp theo:
- **Chương 1 (Cú pháp Cốt lõi Cô đọng):** Cấu trúc 13 section của file `.wasm` nhị phân, passive data segment và WasmGC.
- **Chương 2 (Cú pháp Đặc trưng & Idioms):** Cơ chế xác thực một lượt, căn chỉnh bộ nhớ, an toàn `call_indirect`, SIMD `v128` và Tail Calls.
- **Chương 3 (Xử lý Lỗi, Module & Toolchain 2026):** Ngoại lệ `try_table`, ngôn ngữ giao diện **WIT** cho Component Model WASI 0.2 và hệ công cụ `wasm-tools`, `wasm-opt`, `wac`, `jco`.
- **Chương 4–6 (Runtime Internals, Đồng thời/FFI & Phản biện 2026):** Kiến trúc trang canh ảo, JIT đa tầng, Atomics/JSPI, Canonical ABI và các đánh đổi hiệu năng thực tế.
:::
