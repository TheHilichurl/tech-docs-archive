# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Họ ngôn ngữ Lisp — tiêu biểu qua ba nhánh chính **Common Lisp (ANSI CL)**, **Scheme (R6RS/R7RS, Chez Scheme, Racket)** và **Clojure (JVM/JS)** — chia sẻ một quyết định thiết kế triệt để từ năm 1958: loại bỏ gần như hoàn toàn ngữ pháp bề mặt (surface syntax) để lập trình trực tiếp trên cây cú pháp trừu tượng (AST) biểu diễn bằng **S-expression** (Symbolic Expression). Toàn bộ chương trình chỉ cấu thành từ hai thực thể: **Atom** (số, ký tự, chuỗi, ký hiệu/symbol, từ khóa/keyword) và **List** dạng tiền tố `(operator arg1 arg2 ...)`. Không tồn tại bảng độ ưu tiên toán tử, không có sự tách biệt giữa câu lệnh (statement) và biểu thức (expression): mọi biểu mẫu (form) hợp lệ đều trả về giá trị (hoặc đa giá trị trong Common Lisp/Scheme).

## 1. Biến, Bất biến & Hai mô hình Namespace (Lisp-1 vs Lisp-2)

Điểm phân nhánh sâu sắc đầu tiên trong họ Lisp nằm ở cách ánh xạ định danh (symbol) sang ô lưu trữ (binding) và mức độ bất biến mặc định:

- **Lisp-2 (Common Lisp)**: Một symbol sở hữu đồng thời nhiều khe (slot) độc lập: `symbol-value` (giá trị biến), `symbol-function` (hàm/macro), và `symbol-plist` (property list). Do đó, ta có thể đặt tên tham số là `list` mà không che khuất hàm `(list 1 2)`, nhưng khi truyền hàm bậc cao phải trích dẫn rõ ô hàm bằng `#'fn` (viết tắt của `(function fn)`) và gọi qua `(funcall fn ...)` hoặc `(apply fn ...)`. Biến cục bộ `let`/`let*` mang lexical scope, còn biến toàn cục khai báo bằng `defvar` / `defparameter` (quy ước earmuffs `*var*`) mặc định mang **dynamic scope** (special variable) — khi rebind trong một hàm gọi lồng nhau, mọi hàm con trong call stack động đều thấy giá trị mới cho đến khi thoát khỏi scope.
- **Lisp-1 (Scheme & Clojure)**: Hàm và biến chia sẻ duy nhất một namespace. Tên hàm ở vị trí đầu tiên của list được định giá y hệt mọi biểu thức khác: `((if add? + -) 10 3)` hoàn toàn hợp lệ. Scheme cho phép đột biến ô biến cục bộ qua `set!` và cặp cons qua `set-car!`/`set-cdr!`, nhưng cộng đồng khuyến khích phong cách thuần hàm.
- **Immutability-by-default (Clojure)**: Clojure loại bỏ hoàn toàn phép gán lại biến cục bộ kiểu `set!`. `def` tạo một `Var` gốc trong namespace (có thể rebind động theo thread nếu gắn metadata `^:dynamic`), còn `let` chỉ tạo binding lexical bất biến (biên dịch trực tiếp thành local variable slot trên khung stack JVM). Trạng thái thay đổi theo thời gian được tách biệt hoàn toàn khỏi giá trị bằng các kiểu tham chiếu chuyên biệt (`atom`, `ref`, `agent`) sẽ phân tích ở Chương 5.

```clojure
;; === Clojure (Lisp-1, bất biến mặc định, destructuring tích hợp) ===
(def ^:dynamic *tax-rate* 0.08)

(defn compute-invoice
  [{:keys [subtotal discount] :or {discount 0.0}} & extra-fees]
  (let [net      (- subtotal discount)
        fee-sum  (reduce + 0.0 extra-fees)
        total    (* (+ net fee-sum) (+ 1.0 *tax-rate*))]
    {:net net :fees fee-sum :total total}))

;; Dynamic binding theo phạm vi thực thi (thread-local trên JVM)
(binding [*tax-rate* 0.10]
  (compute-invoice {:subtotal 250.0 :discount 25.0} 5.0 12.5))
;; => {:net 225.0, :fees 17.5, :total 266.75}
```

## 2. Hệ kiểu Động, Tháp Số học & Type Hints

Cả ba nhánh đều có hệ kiểu **động và mạnh** (dynamically & strongly typed): giá trị mang thông tin kiểu tại runtime, không tự động ép kiểu ngầm giữa chuỗi và số. Tuy nhiên, kiến trúc hệ kiểu và tháp số học (Numeric Tower) có sự phân hóa rõ rệt về hiệu năng biên dịch:

- **Tháp số học đầy đủ (Common Lisp & Scheme)**: Hỗ trợ liền mạch từ `fixnum` (số nguyên gắn tag trong word máy), tự động nâng cấp lên `bignum` độ chính xác tùy ý khi tràn số, `ratio` chính xác (`(/ 1 3)` trả về `1/3` không mất mát dấu phẩy động), `single-float`/`double-float`, và số phức `#C(1 2)` (CL) hoặc `1+2i` (Scheme). Common Lisp bổ sung hệ khai báo kiểu tùy chọn `(declare (type (simple-array double-float (*)) vec) (optimize (speed 3) (safety 0)))` cho phép trình biên dịch như **SBCL** suy diễn kiểu tĩnh cục bộ, unbox giá trị vào thanh ghi CPU và phát sinh mã máy AVX/SSE trực tiếp mà không cấp phát heap.
- **Hệ kiểu gắn chặt JVM (Clojure)**: Tận dụng nguyên bản kiểu nguyên thủy 64-bit (`long`, `double`) của JVM cho tham số và giá trị trả về của hàm (`^long`, `^double`), đồng thời hỗ trợ `BigInt` (`100N`), `BigDecimal` (`1.25M`) và `Ratio` (`1/3`). Khi tương tác với lớp Java, nếu thiếu **type hint** (metadata như `^String s`), trình biên dịch Clojure không xác định được chữ ký phương thức tại compile-time và buộc phải phát sinh mã phản xạ (reflection) qua `clojure.lang.Reflector`, làm tốc độ gọi hàm chậm đi hàng chục lần. Bật `(set! *warn-on-reflection* true)` là kỷ luật bắt buộc trong mã sản xuất.

```lisp
;;; === Common Lisp (SBCL): Khai báo kiểu tĩnh & đa giá trị (multiple values) ===
(declaim (ftype (function ((simple-array double-float (*))
                           (simple-array double-float (*)))
                          (values double-float fixnum))
                dot-product-with-count))

(defun dot-product-with-count (a b)
  (declare (optimize (speed 3) (safety 1) (debug 0))
           (type (simple-array double-float (*)) a b))
  (let* ((n (min (length a) (length b)))
         (acc 0.0d0))
    (declare (type fixnum n)
             (type double-float acc))
    (dotimes (i n (values acc n))
      (incf acc (* (aref a i) (aref b i))))))

;; Nhận đa giá trị không cần cấp phát tuple/struct trung gian trên heap:
(multiple-value-bind (dot len)
    (dot-product-with-count (make-array 3 :element-type 'double-float :initial-contents '(1.0d0 2.0d0 3.0d0))
                            (make-array 3 :element-type 'double-float :initial-contents '(4.0d0 5.0d0 6.0d0)))
  (format t "dot=~,2F len=~D~%" dot len))
```

## 3. Chuỗi, Bộ sưu tập & Cấu trúc Dữ liệu Cốt lõi

Trong khi Lisp cổ điển đặt trung tâm vào **cons cell** (danh sách liên kết đơn), Clojure thiết kế lại toàn bộ cú pháp chữ (reader literals) xung quanh bốn cấu trúc bất biến cốt lõi:

| Cấu trúc | Common Lisp | Scheme (R7RS) | Clojure | Đặc tính Truy cập & Đột biến |
| :--- | :--- | :--- | :--- | :--- |
| Danh sách (List) | `'(1 2 3)` | `'(1 2 3)` | `'(1 2 3)` | $O(1)$ đầu danh sách, $O(n)$ truy cập ngẫu nhiên; bất biến trong Clojure |
| Mảng / Vector | `#(1 2 3)` / `make-array` | `#(1 2 3)` | `[1 2 3]` | CL/Scheme: mảng phẳng mutable $O(1)$; Clojure: Persistent Vector cây 32 nhánh $O(\log_{32} n)$ |
| Bảng băm / Map | `(make-hash-table :test #'equal)` | SRFI-69 / R6RS hashtable | `{:a 1 :b 2}` | CL/Scheme: mutable; Clojure: Persistent HAMT bất biến, hỗ trợ keyword làm hàm `(:a m)` |
| Tập hợp (Set) | Danh sách / hash-table | SRFI-113 | `#{:x :y}` | Clojure tích hợp reader literal và toán tử tập hợp (`clojure.set`) |
| Chuỗi & Slice | `"abc"` (mutable vector ký tự), `subseq` / displaced array | `"abc"` (`substring`) | `"abc"` (`java.lang.String`, `subs`) | CL hỗ trợ displaced array chia sẻ vùng nhớ không sao chép; Clojure dùng `String` bất biến của JVM |

Một điểm tinh tế về **Truthiness** thường gây bẫy cho kỹ sư chuyển đổi giữa ba nhánh:
- Trong **Common Lisp**, duy nhất `nil` (đồng thời là danh sách rỗng `'()`) mang giá trị sai; mọi giá trị khác kể cả `0`, `""` đều đúng.
- Trong **Scheme**, duy nhất `#f` là sai; danh sách rỗng `'()` là **đúng** (khác hẳn CL).
- Trong **Clojure**, chỉ `nil` và `false` là sai; `[]`, `{}`, `'()` và `0` đều đúng. Hàm `(seq coll)` được dùng làm cầu nối: trả về `nil` nếu tập hợp rỗng, ngược lại trả về một `ISeq` không rỗng — đây là nền tảng của mẫu `(when (seq items) ...)`.

## 4. Luồng điều khiển, Đệ quy Đuôi (TCO) & Destructuring

Vì không có câu lệnh vòng lặp cố định ở tầng ngữ pháp lõi, họ Lisp tổ chức luồng điều khiển bằng biểu thức điều kiện (`if`, `cond`, `case`, `when`/`unless`) và đệ quy. Tuy nhiên, cơ chế tối ưu hóa đệ quy đuôi (**Tail-Call Optimization — TCO**) đánh dấu đường ranh giới kỹ thuật quan trọng giữa ba kiến trúc runtime:

- **Scheme**: Chuẩn R5RS/R7RS **bắt buộc** mọi triển khai phải thực thi **Proper Tail Calls** ở cấp đặc tả ngôn ngữ (không chỉ đệ quy tự thân mà cả đệ quy tương hỗ giữa hai hàm `even?`/`odd?` ở vị trí đuôi). Do đó, vòng lặp `named let` được biên dịch thành lệnh nhảy `jmp` không tăng khung stack.
- **Common Lisp**: Chuẩn ANSI CL không bắt buộc TCO, nhưng các trình biên dịch sản xuất như SBCL và CCL thực thi TCO ở mức tối ưu hóa `(speed >= debug)` cho hầu hết lệnh gọi đuôi trừ khi đang bao bọc bởi dynamic binding hoặc `unwind-protect`. Thực tế trong CL, kỹ sư thường dùng macro `loop` (một DSL lặp mệnh lệnh rất giàu biểu đạt) hoặc `dotimes`/`dolist`.
- **Clojure**: Do JVM không có lệnh bytecode `tailcall` tổng quát (tránh phá vỡ cơ chế kiểm tra stack frame lịch sử của JVM), Clojure không cung cấp TCO ngầm định. Thay vào đó, ngôn ngữ cung cấp hai cơ chế tường minh:
  1. `loop` / `recur`: trình biên dịch kiểm tra tĩnh vị trí đuôi tại compile-time và phát sinh lệnh nhảy bytecode `goto` tái sử dụng biến cục bộ trong cùng một phương thức JVM.
  2. `trampoline`: biến đệ quy tương hỗ thành vòng lặp `while` gọi lần lượt các closure trả về (thunk) trên heap để tránh `StackOverflowError`.

```scheme
;;; === Scheme (R7RS): Proper Tail Recursion & Higher-Order Closures ===
(define (partition-by pred xs)
  (let loop ((rest xs) (yes '()) (no '()))
    (cond
      ((null? rest)
       (values (reverse yes) (reverse no)))
      ((pred (car rest))
       (loop (cdr rest) (cons (car rest) yes) no))
      (else
       (loop (cdr rest) yes (cons (car rest) no))))))

;; Đệ quy tương hỗ không tốn khung stack nhờ Proper Tail Calls
(define (my-even? n) (if (= n 0) #t (my-odd? (- n 1))))
(define (my-odd? n)  (if (= n 0) #f (my-even? (- n 1))))
```

```clojure
;; === Clojure: Vòng lặp loop/recur không tràn stack & Đa hình qua arity ===
(defn binary-search
  ([v target] (binary-search v target 0 (dec (count v))))
  ([^clojure.lang.Indexed v ^long target ^long lo ^long hi]
   (loop [low lo, high hi]
     (if (> low high)
       -1
       (let [mid (unsigned-bit-shift-right (+ low high) 1)
             val (long (.nth v mid))]
         (cond
           (< val target) (recur (inc mid) high)
           (> val target) (recur low (dec mid))
           :else mid))))))
```

## 5. Hàm, Closure, Đa hình & Đóng gói Tham số

Cả ba nhánh đều coi hàm là giá trị hạng nhất (first-class closure) đóng gói môi trường lexical tại thời điểm định nghĩa. Điểm khác biệt nằm ở cách xử lý tham số linh hoạt và đa hình:

- **Lambda Lists (Common Lisp)**: Cho phép kết hợp tham số vị trí, tùy chọn `&optional`, danh sách phần dư `&rest`, và tham số từ khóa `&key` có giá trị mặc định kèm cờ kiểm tra có được truyền hay không (`supplied-p`). Đa hình thực hiện qua **CLOS Generic Functions** (phân phối động trên nhiều tham số cùng lúc — multiple dispatch).
- **Multi-arity & Protocols (Clojure)**: Hàm `defn` định nghĩa trực tiếp nhiều nhánh số lượng tham số (`([x] ...) ([x y] ...) ([x y & more] ...)`) dịch thẳng thành các overload phương thức `invoke` trên lớp kế thừa `AFn` của JVM. Đa hình tốc độ cao dựa trên **Protocols** (dịch thành Java Interface với single dispatch trên kiểu tham số đầu tiên qua `invokeinterface`) và đa hình tổng quát qua **Multimethods** (`defmulti`/`defmethod`, cho phép phân phối dựa trên kết quả của một hàm tính toán tùy ý trên mọi tham số).

:::concept Homoiconicity: Tại sao "Code is Data" không chỉ là triết lý thẩm mỹ
Một ngôn ngữ được gọi là **homoiconic** khi biểu diễn văn bản của mã nguồn trùng khớp trực tiếp với cấu trúc dữ liệu nội tại mà chính ngôn ngữ đó thao tác được. Trong họ Lisp, Reader (bộ phân tích cú pháp tầng một) chuyển đổi dòng ký tự thành các đối tượng dữ liệu sống trong bộ nhớ — cons list, symbol, vector, map — **trước khi** Evaluator hay Compiler chạy.

Nhờ ranh giới giữa AST và dữ liệu bị xóa bỏ:
1. **Không cần parser AST rời rạc**: Các chương trình biến đổi mã (macro) chỉ là hàm Lisp thông thường nhận đầu vào là cấu trúc dữ liệu (list/vector/map) và trả về cấu trúc dữ liệu mới đại diện cho mã đã biến đổi.
2. **Định giá đồng nhất (Uniform Evaluation Rule)**: Ngoài một tập hợp rất nhỏ các **Special Forms** (khoảng 25 trong Common Lisp như `if`, `let`, `quote`, `progn`, `tagbody`; khoảng 15 trong Clojure như `if`, `def`, `fn*`, `loop*`, `recur`, `try`, `monitor-enter`), toàn bộ cấu trúc bậc cao như `defn`, `cond`, `when`, `->`, `loop`, `with-open` đều được xây dựng bằng chính ngôn ngữ thông qua macro.
3. **Tính cấu trúc cao trong Clojure**: Clojure mở rộng homoiconicity cổ điển (chỉ dựa trên danh sách liên kết) sang vector `[]`, map `{}` và set `#{}` — giúp cú pháp binding `(let [a 1 b 2] ...)` và destructuring giảm thiểu đáng kể số lượng dấu ngoặc lồng nhau trong khi vẫn bảo toàn trọn vẹn tính chất AST-as-data.
:::
