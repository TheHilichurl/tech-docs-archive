# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu Chương 1 mô tả tập hợp chỉ thị tối giản của WebAssembly, thì bản sắc thực sự tạo nên vị thế đặc thù của Wasm trong thế giới ngôn ngữ và runtime lại nằm ở các cơ chế bảo toàn an toàn ở cấp bytecode: thuật toán xác thực một lượt cho luồng điều khiển có cấu trúc, kiến trúc Linear Memory dùng trang canh ảo 4 GiB, tính toàn vẹn luồng điều khiển (CFI) qua `call_indirect`, cùng bộ tứ tính năng mở rộng hiện đại của WebAssembly 2.0/3.0 gồm **WasmGC**, **Tail Calls**, **128-bit SIMD** và **Memory64**.

## 1. Xác thực Một lượt (Single-Pass Validation) & Stack Polymorphism

Trước khi một hàm WebAssembly được phép biên dịch hoặc thực thi, bộ xác thực (validator) chạy một thuật toán định kiểu một lượt duy nhất trên luồng bytecode mà không cần quay lui (backtracking). Bộ xác thực duy trì đúng hai ngăn xếp trừu tượng: **Operand Type Stack (`opds`)** lưu kiểu của các giá trị đang nằm trên ngăn xếp thực thi, và **Control Frame Stack (`ctrls`)** lưu thông tin của các khối lồng nhau (`opcode`, `start_types`, `end_types`, chiều cao ngăn xếp `height` lúc mở khối, và cờ `unreachable`).

Idiom quan trọng nhất và thường khiến kỹ sư viết trình biên dịch (compiler backend) gặp lỗi xác thực là **tính đa hình ngăn xếp (stack-polymorphic typing)** sau các lệnh chuyển luồng vô điều kiện như `unreachable`, `br`, `br_table`, `return`, hoặc `return_call`. Ngay khi gặp một chỉ thị kết thúc luồng không điều kiện, bộ xác thực đánh dấu khung điều khiển hiện tại là `unreachable = true` và đặt chiều cao ngăn xếp về mốc đầu khung. Từ thời điểm đó cho tới hết khối `end`, mọi lệnh đọc ngăn xếp (pop) đều chấp nhận kiểu `Unknown` (khớp với mọi kiểu cụ thể) để cho phép mã chết (dead code) vẫn hợp lệ về mặt hình thức mà trình biên dịch nguồn không cần phải thực hiện dead-code elimination hoàn hảo trước khi xuất Wasm.

```wat
;; Minh họa stack polymorphism và kiểm soát kiểu chặt qua typed block
;; trong một hàm tính toán có nhánh thoát sớm (early return / panic).
(module
  (func $safe_reciprocal (export "safe_reciprocal") (param $x f64) (result f64)
    (block $nonzero (result f64)
      (if (f64.eq (local.get $x) (f64.const 0.0))
        (then
          ;; Lệnh return làm khung hiện tại trở thành stack-polymorphic.
          ;; Phần dư phía sau dù là dead code vẫn phải vượt qua validator
          ;; miễn là từng chỉ thị tự khớp kiểu cục bộ.
          (return (f64.const nan))
          ;; Stack hiện tại là polymorphic: i32.add vẫn pop được 2 giá trị Unknown
          ;; rồi đẩy i32, nhưng phải drop để khớp kiểu rỗng của nhánh (then).
          (drop (i32.add))
        )
      )
      ;; Rời khỏi $nonzero với đúng 1 giá trị f64 trên đỉnh ngăn xếp
      (br $nonzero (f64.div (f64.const 1.0) (local.get $x)))
    )
  )
)
```

Nhờ cấu trúc chặt chẽ này, trình xác thực không bao giờ cần suy luận bất biến vòng lặp hay giải hệ phương trình luồng dữ liệu phức tạp. Chi phí xác thực hoàn toàn tuyến tính theo kích thước bytecode, trở thành lá chắn đầu tiên chống lại các payload độc hại nhắm vào trình biên dịch JIT trên trình duyệt.

## 2. Linear Memory, Gợi ý Căn chỉnh (Alignment) & Memory64

Trong WebAssembly, mọi phép đọc/ghi bộ nhớ (`i32.load`, `f64.store`, `v128.load`) đều tính địa chỉ hiệu dụng (effective address) theo công thức số học không dấu có độ rộng lớn hơn kích thước con trỏ để triệt tiêu tràn số học vòng (wrap-around):

$$\text{ea} = \text{u64}(\text{base}) + \text{u64}(\text{offset})$$

Ở đây `base` là toán hạng động trên ngăn xếp (`i32` cho Memory32, hoặc `i64` cho **Memory64**), còn `offset=` là hằng số tĩnh 32-bit (hoặc 64-bit) mã hóa trực tiếp trong chỉ thị. Nếu $\text{ea} + \text{width} > \text{memory.size} \times 65536$, chỉ thị lập tức kích hoạt **trap** thay vì đọc tràn sang vùng nhớ host.

Điểm đặc sắc ở tầng phần cứng 64-bit (x86-64, AArch64) là các runtime như V8, SpiderMonkey và Wasmtime loại bỏ gần như 100% nhánh rẽ kiểm tra biên tường minh (`cmp` + `jae trap`) bằng kỹ thuật **4 GiB Virtual Guard Pages**: runtime dùng `mmap`/`VirtualAlloc` đặt trước vùng địa chỉ ảo lên tới 8 GiB (4 GiB cho không gian địa chỉ `i32` cộng thêm 4 GiB trang canh được bảo vệ `PROT_NONE` cho hằng số `offset=`). Nhờ phép mở rộng không dấu `base` từ 32-bit lên 64-bit cộng với `offset=` luôn nằm gọn trong `[0, 8 GiB)`, bất kỳ truy cập vượt kích thước thực tế nào đều chạm vào trang `PROT_NONE`, phát sinh tín hiệu `SIGSEGV` / Windows SEH, và bộ xử lý tín hiệu của runtime lập tức chuyển nó thành Wasm trap hợp lệ. Chi phí kiểm tra biên trong trường hợp đúng (fast path) bằng **0 chu kỳ CPU**.

Ngoài ra, chỉ thị bộ nhớ cho phép gắn gợi ý `align=N` (lũy thừa của 2, không vượt quá kích thước tự nhiên của kiểu). `align=` không làm thay đổi ngữ nghĩa kết quả — Wasm luôn hỗ trợ đọc/ghi lệch biên (unaligned) an toàn — nhưng đóng vai trò gợi ý tối ưu để backend chọn chỉ thị tải căn chỉnh nhanh hơn trên kiến trúc nhạy cảm như ARM. Với **Memory64** (chuẩn hóa trong WebAssembly 3.0), khai báo `(memory i64 1 131072)` mở khóa không gian bộ nhớ vượt ngưỡng 4 GiB cho các tác vụ AI inference, cơ sở dữ liệu trong bộ nhớ và xử lý video 4K — đổi lại là mất cơ chế guard page 4 GiB miễn phí, buộc runtime quay về chèn lệnh kiểm tra biên tường minh (bounds-check branches) và đánh đổi khoảng 10%–30% hiệu năng ở các vòng lặp nặng bộ nhớ.

## 3. CFI Indirect Calls (`table` & `call_indirect`) và Tail Calls

Trong C/C++, một lỗ hổng ghi tràn buffer có thể ghi đè con trỏ hàm trên heap hoặc địa chỉ trả về (return address) trên stack để chiếm quyền điều khiển (ROP/JOP). WebAssembly vô hiệu hóa hoàn toàn lớp tấn công này bằng hai bất biến cấu trúc:

1. **Tách biệt Call Stack khỏi Linear Memory:** Ngăn xếp gọi hàm chứa địa chỉ trả về và biến `local` nằm hoàn toàn trong vùng riêng của máy ảo, không thể đánh địa chỉ bằng bất kỳ lệnh `load`/`store` nào.
2. **Control-Flow Integrity (CFI) mặc định:** Không có con trỏ hàm thô; mọi lời gọi hàm động phải đi qua `table` chứa `funcref` bằng lệnh `call_indirect (type $sig)`. Khi thực thi, runtime kiểm tra hai điều kiện trước khi nhảy: chỉ số nằm trong biên bảng (không null) và chữ ký kiểu runtime của hàm tại khe đó khớp chính xác với `$sig`.

Kết hợp cùng đề xuất **Tail Calls** (chuẩn hóa trong WebAssembly 2.0/3.0) gồm `return_call`, `return_call_indirect`, và `return_call_ref`, WebAssembly hỗ trợ tái sử dụng trực tiếp khung ngăn xếp hiện tại trước khi nhảy sang hàm đích. Idiom này mang tính sống còn đối với các ngôn ngữ hàm (OCaml, Scheme, Elixir), bộ máy trạng thái hữu hạn (FSM), và vòng lặp dispatch của trình thông dịch bytecode biên dịch sang Wasm mà không bị giới hạn độ sâu ngăn xếp (stack overflow).

```wat
;; Idiom kết hợp Tail Calls (return_call_indirect) & Table CFI
;; để hiện thực máy trạng thái không tốn thêm stack frame theo số bước chuyển.
(module
  (type $state_fn (func (param i32 i32) (result i32)))

  ;; Bảng hàm chứa 2 trạng thái: 0 = đếm bước chẵn, 1 = đếm bước lẻ
  (table $fsm 2 funcref)
  (elem (i32.const 0) $state_even $state_odd)

  ;; Trạng thái chẵn: nếu n == 0 trả về acc, ngược lại tail-call sang trạng thái lẻ
  (func $state_even (type $state_fn)
    (if (result i32) (i32.eqz (local.get 0))
      (then (local.get 1))
      (else
        ;; return_call_indirect kiểm tra CFI chữ ký $state_fn rồi tái sử dụng stack frame
        (return_call_indirect $fsm (type $state_fn)
          (i32.sub (local.get 0) (i32.const 1))
          (i32.add (local.get 1) (i32.const 2))
          (i32.const 1) ;; chỉ số bảng của $state_odd
        )
      )
    )
  )

  ;; Trạng thái lẻ: tail-call quay lại trạng thái chẵn
  (func $state_odd (type $state_fn)
    (if (result i32) (i32.eqz (local.get 0))
      (then (local.get 1))
      (else
        (return_call_indirect $fsm (type $state_fn)
          (i32.sub (local.get 0) (i32.const 1))
          (i32.add (local.get 1) (i32.const 1))
          (i32.const 0) ;; chỉ số bảng của $state_even
        )
      )
    )
  )

  ;; Có thể gọi với n = 10_000_000 mà không bao giờ tràn call stack
  (func (export "run_fsm") (param $steps i32) (result i32)
    (return_call $state_even (local.get $steps) (i32.const 0))
  )
)
```

## 4. WasmGC & 128-bit SIMD: Mở rộng Biên độ Biểu đạt

Trước năm 2024, mọi ngôn ngữ có bộ thu gom rác (Kotlin, Dart, Java, OCaml) khi biên dịch sang Wasm đều buộc phải đóng gói toàn bộ runtime GC riêng của mình vào bên trong Linear Memory — làm phình tệp `.wasm` thêm hàng megabyte và gây rò rỉ vòng tham chiếu qua biên giới JS/Wasm. **WasmGC** (một trụ cột của WebAssembly 3.0) giải quyết tận gốc bằng cách đưa kiểu dữ liệu cấu trúc cấp phát trên GC heap của host (`struct`, `array`, `i31`, nhóm đệ quy đẳng cấu `rec` và quan hệ kế thừa danh nghĩa `sub` / `sub final`) trực tiếp vào hệ kiểu lõi. Các trường (field) trong `struct` và phần tử trong `array` được truy cập theo chỉ số tĩnh đã xác thực, không qua Linear Memory, cho phép máy ảo như V8 tái sử dụng chính bộ thu gom rác phân thế hệ (generational/concurrent GC) và inline caching sẵn có của nó.

Song song đó, **Fixed-width 128-bit SIMD** (`v128`) cùng **Relaxed SIMD** cung cấp hơn 230 chỉ thị vector ánh xạ gần 1:1 xuống SSE4.1/AVX (x86-64) và NEON (ARM64). Thay vì vòng lặp vô hướng xử lý từng `f32`, lập trình viên hoặc auto-vectorizer của LLVM có thể xử lý 4 phần tử `f32` (hoặc 16 byte `i8` qua `i8x16.swizzle` cho parser JSON/UTF-8 siêu tốc) trong một chu kỳ vector duy nhất.

```wat
;; Kết hợp hai đặc sản hiện đại:
;; (A) WasmGC với struct kế thừa (subtyping) + ép kiểu an toàn br_on_cast
;; (B) SIMD 128-bit tính tích vô hướng (dot product) 4 float32 mỗi vòng lặp
(module
  ;; --- Phần A: WasmGC Nominal Subtyping trong rec group ---
  (rec
    (type $shape (sub (struct (field $tag i32))))
    (type $circle (sub final $shape (struct (field $tag i32) (field $r f64))))
    (type $rect (sub final $shape (struct (field $tag i32) (field $w f64) (field $h f64))))
  )

  (func $area (export "area") (param $s (ref $shape)) (result f64)
    (local $c (ref $circle))
    (local $r (ref $rect))

    (block $not_circle (result (ref $shape))
      ;; Thử ép kiểu sang $circle; nếu thành công rẽ nhánh vào $is_circle
      (block $is_circle (result (ref $circle))
        (br_on_cast $is_circle (ref $shape) (ref $circle) (local.get $s))
        (br $not_circle)
      )
      (local.set $c)
      (return (f64.mul (f64.const 3.141592653589793)
        (f64.mul (struct.get $circle $r (local.get $c))
                 (struct.get $circle $r (local.get $c)))))
    )
    ;; Nhánh còn lại: ép sang $rect (trap nếu sai kiểu)
    (local.set $r (ref.cast (ref $rect)))
    (f64.mul (struct.get $rect $w (local.get $r))
             (struct.get $rect $h (local.get $r)))
  )

  ;; --- Phần B: SIMD 128-bit f32x4 dot product ---
  (memory (export "memory") 1)

  (func $dot_f32_simd (export "dot_f32_simd")
    (param $pa i32) (param $pb i32) (param $n_quads i32) (result f32)
    (local $acc v128)
    (local $i i32)
    (local $off i32)

    ;; Khởi tạo thanh ghi tích lũy 4 lane f32 = 0.0
    (local.set $acc (v128.const f32x4 0.0 0.0 0.0 0.0))

    (block $done
      (loop $loop
        (br_if $done (i32.ge_u (local.get $i) (local.get $n_quads)))
        (local.set $off (i32.shl (local.get $i) (i32.const 4))) ;; i * 16 bytes
        ;; Tải 16 byte (4 x f32) từ hai mảng, nhân lane-wise và cộng dồn
        (local.set $acc
          (f32x4.add (local.get $acc)
            (f32x4.mul
              (v128.load align=16 (i32.add (local.get $pa) (local.get $off)))
              (v128.load align=16 (i32.add (local.get $pb) (local.get $off))))))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $loop)
      )
    )

    ;; Horizontal sum 4 lane của v128 thành 1 kết quả f32
    (f32.add
      (f32.add (f32x4.extract_lane 0 (local.get $acc))
               (f32x4.extract_lane 1 (local.get $acc)))
      (f32.add (f32x4.extract_lane 2 (local.get $acc))
               (f32x4.extract_lane 3 (local.get $acc))))
  )
)
```

:::concept Tại sao `br_on_cast` là Idiom Then chốt của WasmGC?
Thay vì tách đôi thành kiểm tra kiểu (`ref.test`) rồi ép kiểu lại (`ref.cast`) — vốn buộc runtime phải đọc metadata đối tượng hai lần và tốn thêm nhánh trap — `br_on_cast` gộp cả kiểm tra kiểu con lẫn thu hẹp kiểu tĩnh (type narrowing) vào một chỉ thị duy nhất. Trên các nhánh khớp kiểu, bộ xác thực lập tức cập nhật kiểu trên ngăn xếp thành `(ref $circle)`, giúp mọi lệnh `struct.get` phía sau loại bỏ hoàn toàn kiểm tra kiểu động và kiểm tra null.
:::
