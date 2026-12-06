# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu S-expression là bộ xương cú pháp, thì hệ thống **Macro biến đổi AST tại compile-time**, quy trình phát triển tương tác **Image-based / REPL-driven**, hệ thống hướng đối tượng **CLOS Multiple Dispatch** của Common Lisp, và mô hình **Lazy Sequences / Transducers** của Clojure chính là những cấu trúc tạo nên bản sắc không thể trộn lẫn của họ Lisp. Chương này giải phẫu sâu cơ chế hoạt động và các sắc thái thiết kế của từng trụ cột.

## 1. Macro AST: `defmacro` (Un-hygienic) vs `syntax-rules` / `syntax-case` (Hygienic)

Khác với macro văn bản kiểu `#define` của C (thay thế chuỗi token mù quáng trước khi phân tích cú pháp), Lisp macro là những hàm thực thi đầy đủ toàn bộ sức mạnh ngôn ngữ ở pha **macroexpansion** — ngay sau pha Reader và ngay trước pha phát sinh mã của Compiler. Macro nhận nguyên bản cây S-expression chưa định giá của đối số và trả về một cây S-expression mới để trình biên dịch tiếp tục xử lý.

Sự phân kỳ triết học lớn nhất trong giới Lisp nằm ở vấn đề **Variable Capture** (chiếm dụng biến ngoài ý muốn) và giải pháp **Hygiene**:

### Common Lisp & Clojure: `defmacro`, Quasiquote và `gensym`
Trong Common Lisp, `defmacro` thao tác trực tiếp trên danh sách cons thô bằng bộ ba toán tử: backquote (`` ` `` — khuôn mẫu mã), comma (`,` — chèn giá trị biểu thức), và comma-at (`,@` — nối bung danh sách). Vì macro chỉ trả về các symbol trần, nếu thân macro tạo ra biến cục bộ trùng tên với một biến trong mã người gọi (caller), hiện tượng **accidental variable capture** sẽ xảy ra. Kỹ sư Common Lisp bắt buộc phải sinh symbol duy nhất không trùng lặp bằng `(gensym)` (hoặc dùng tiện ích `alexandria:with-gensyms`).

Clojure cải tiến đáng kể độ an toàn bằng **syntax-quote** (`` ` ``): mọi symbol bên trong syntax-quote tự động được phân giải đầy đủ kèm tên namespace (ví dụ `` `let `` trở thành `clojure.core/let`), ngăn chặn xung đột tên hàm toàn cục. Đối với biến cục bộ trong macro, hậu tố `#` (auto-gensym, như `res#`) tự động sinh tên duy nhất có hậu tố số thứ tự trong cùng một khối syntax-quote. Đồng thời, đôi khi lập trình viên **chủ ý** muốn capture biến — gọi là **Anaphoric Macro** (ví dụ `aif` gắn kết quả điều kiện vào biến `it` trong nhánh thân), điều mà `defmacro` thực hiện rất gọn gàng.

```lisp
;;; === Common Lisp: defmacro an toàn với gensym + đánh giá biểu thức đúng 1 lần ===
(defmacro with-timed-execution ((label &key (stream '*trace-output*)) &body body)
  (let ((start-sym (gensym "START-"))
        (res-sym   (gensym "RESULT-"))
        (label-sym (gensym "LABEL-")))
    `(let ((,label-sym ,label)
           (,start-sym (get-internal-real-time)))
       (let ((,res-sym (multiple-value-list (progn ,@body))))
         (format ,stream "[~A] elapsed: ~,3F ms~%"
                 ,label-sym
                 (* 1000.0d0
                    (/ (- (get-internal-real-time) ,start-sym)
                       internal-time-units-per-second)))
         (values-list ,res-sym)))))
```

### Scheme & Racket: Hygienic Macro với `syntax-rules` và `syntax-case`
Scheme (từ R5RS) và đặc biệt là Racket giải quyết triệt để variable capture bằng **Hygienic Macro System**. Thay vì truyền symbol trần, trình biên dịch bọc mỗi định danh trong một **Syntax Object** mang theo tập hợp **Scope Sets** (hoặc lexical mark/timestamp đánh dấu nguồn gốc pha mở rộng).

- **`syntax-rules`**: Ngôn ngữ mẫu khai báo (declarative pattern-matching), đảm bảo **referential transparency** 100% — biến định nghĩa trong macro không bao giờ va chạm với caller, và các tham chiếu tự do trong macro luôn trỏ về môi trường nơi macro được định nghĩa, không phải nơi nó được gọi. Tuy nhiên, `syntax-rules` bị giới hạn vì không cho phép chạy mã Scheme tùy ý lúc biên dịch để tổng hợp định danh mới.
- **`syntax-case` (R6RS / Chez Scheme / Racket)**: Kết hợp sự an toàn của Hygiene với toàn bộ sức mạnh lập trình tùy ý của `defmacro`. Lập trình viên có thể kiểm tra điều kiện compile-time, tính toán cấu trúc mới, và nếu thực sự cần tạo anaphoric macro có chủ đích, phải dùng `(datum->syntax stx 'it)` để mượn ngữ cảnh lexical của biểu thức gọi một cách tường minh. Racket nâng khái niệm này lên thành **Language-Oriented Programming** (`#lang`): cả một DSL có thể định nghĩa lại `#%app` (cách gọi hàm), `#%module-begin`, và kiểm tra kiểu tĩnh ở pha mở rộng macro (như Typed Racket).

```scheme
;;; === Scheme (R6RS/Chez/Racket): Hygienic syntax-case với anaphoric có kiểm soát ===
(define-syntax aif
  (lambda (stx)
    (syntax-case stx ()
      ((k test then else)
       (with-syntax ((it (datum->syntax #'k 'it)))
         #'(let ((it test))
             (if it then else)))))))

;; Biến `it` chỉ được đưa vào đúng lexical scope của biểu thức gọi `k`,
;; không làm rò rỉ hay ghi đè các binding `let`/`if` bên ngoài.
(define-syntax swap!
  (syntax-rules ()
    ((_ a b)
     (let ((tmp a))
       (set! a b)
       (set! b tmp)))))
;; Ngay cả khi caller gọi (let ((tmp 10) (x 20)) (swap! tmp x)),
;; `tmp` bên trong swap! mang scope mark riêng nên không bao giờ xung đột!
```

## 2. CLOS Multiple Dispatch & Metaobject Protocol (MOP)

Hệ thống hướng đối tượng của Common Lisp (**CLOS — Common Lisp Object System**) đi ngược hoàn toàn mô hình message-passing một đối tượng kiểu Java/C++/Smalltalk. Trong CLOS, phương thức **không thuộc về lớp**; chúng thuộc về **Generic Functions** và hỗ trợ **Multiple Dispatch** (chọn triển khai dựa trên kiểu runtime của *tất cả* tham số, thậm chí dựa trên giá trị cụ thể bằng `eql` specializer).

Đáng chú ý hơn cả là hệ thống **Method Combination** chuẩn với các bộ bổ ngữ `:before`, `:after`, `:around` và lệnh `(call-next-method)`: trình biên dịch tự động sắp xếp tất cả các phương thức phù hợp theo thứ tự kế thừa (Class Precedence List — thuật toán topo chuẩn hóa), lồng các hàm `:around` ở ngoài cùng, chạy `:before` từ lớp chuyên biệt đến lớp tổng quát, chạy primary method, rồi chạy `:after` theo chiều ngược lại. Hơn thế nữa, **MOP (Metaobject Protocol)** phơi bày chính cấu trúc của lớp (`standard-class`), slot và generic function dưới dạng đối tượng CLOS — cho phép lập trình viên định nghĩa lại hành vi cấp phát slot (ví dụ ánh xạ trực tiếp slot vào cơ sở dữ liệu hoặc hàng đợi bộ nhớ) mà không sửa trình biên dịch. Nếu định nghĩa lại một lớp ngay trên hệ thống đang chạy (live image), mọi thực thể (instance) đang tồn tại trên heap sẽ tự động được nâng cấp lười (lazy migration) qua hàm `update-instance-for-redefined-class`.

```lisp
;;; === Common Lisp (CLOS): Multiple Dispatch + :around Method Combination ===
(defclass shape () ())
(defclass circle (shape) ((radius :initarg :r :accessor radius)))
(defclass rect   (shape) ((w :initarg :w :accessor rect-w)
                          (h :initarg :h :accessor rect-h)))

(defgeneric collide? (a b))

(defmethod collide? ((a circle) (b circle))
  :circle-circle-distance-check)

(defmethod collide? ((a circle) (b rect))
  :circle-rect-clamp-check)

(defmethod collide? ((a rect) (b circle))
  (collide? b a)) ;; Tái sử dụng tính đối xứng

(defmethod collide? :around ((a shape) (b shape))
  (let ((res (call-next-method)))
    (values res :checked-by-broadphase)))
```

## 3. Clojure Idioms: Threading Macros, Lazy Sequences & Transducers

Nếu Common Lisp tối ưu cho khả năng tự mở rộng ngôn ngữ vô hạn, thì Clojure tối ưu cho **tính hợp thành dữ liệu (data composability)** trên các cấu trúc bất biến. Ba idiom đặc trưng định hình mã nguồn Clojure thực chiến gồm:

1. **Threading Macros (`->`, `->>`, `as->`, `some->`)**: Biến đổi lời gọi hàm lồng sâu từ trong ra ngoài thành đường ống (pipeline) đọc từ trên xuống dưới. Macro `->` (thread-first) chèn kết quả bước trước làm **tham số đầu tiên** của bước sau (chuẩn cho thao tác trên Map/Object như `assoc`, `update`, `dissoc`), trong khi `->>` (thread-last) chèn làm **tham số cuối cùng** (chuẩn cho chuỗi dữ liệu như `map`, `filter`, `reduce`). Vì chỉ là macro compile-time, chúng không phát sinh bất kỳ chi phí runtime nào.
2. **Chunked Lazy Sequences**: Các hàm `map`, `filter`, `take` trả về đối tượng `LazySeq` trì hoãn việc tính toán cho đến khi tiêu thụ. Để giảm chi phí duyệt từng phần tử và cấp phát đối tượng, Clojure thực thi **chunking** theo lô **32 phần tử** cùng lúc (khớp với hệ số phân nhánh 32 của Persistent Vector). Điều này giúp tăng tốc vòng lặp đáng kể, nhưng tạo ra bẫy kinh điển: tuyệt đối không đặt hiệu ứng phụ (side-effect như ghi DB/log) trong hàm `map` lười vì 32 phần tử đầu có thể bị thực thi ngay cả khi bạn chỉ gọi `(take 1 ...)`.
3. **Transducers (Composable Algorithmic Transformations)**: Ra mắt từ Clojure 1.7 để giải quyết điểm nghẽn lớn nhất của chuỗi biến đổi lười — mỗi bước `map`/`filter` tạo ra một chuỗi trung gian (intermediate allocation) và bị trói chặt vào giao diện `ISeq`. Khi gọi `(map f)` hoặc `(filter pred)` **không truyền collection**, Clojure trả về một **Transducer**: một hàm bậc cao biến đổi một *reducing function* `(rf acc input)` thành một *reducing function* mới. Khi ghép nhiều transducer bằng `comp`, dữ liệu chảy qua toàn bộ pipeline trong **một vòng lặp duy nhất không cấp phát bộ nhớ trung gian**, và cùng một pipeline transducer đó có thể tái sử dụng đồng nhất cho `transduce`, `into` (dùng transient nội bộ), `eduction`, lẫn kênh bất đồng bộ `core.async/chan`!

```clojure
;; === Clojure: So sánh Threading Lazy Seq vs Transducer (Zero intermediate seqs) ===
(def xform
  (comp
    (filter #(= :paid (:status %)))
    (map :amount-cents)
    (filter #(>= % 1000))
    (take 500)))

;; 1. Gom kết quả trực tiếp vào vector (dùng transient bên trong `into`)
(defn top-paid-amounts [orders]
  (into [] xform orders))

;; 2. Tính tổng trực tiếp không tạo bất kỳ collection trung gian nào trên heap
(defn sum-top-paid [orders]
  (transduce xform + 0 orders))

;; 3. Thread-first cho biến đổi bản ghi có kiểm tra nil an toàn (some->)
(defn normalize-user [raw-req]
  (some-> raw-req
          :body
          (select-keys [:id :email :roles])
          (update :email clojure.string/lower-case)
          (assoc :active? true)))
```

## 4. Quy trình Image-based & REPL-Driven Development

Một hiểu lầm phổ biến là đồng nhất Lisp REPL với vỏ tương tác (interactive shell) kiểu `python` hay `node`. Trong thực tế sản xuất, lập trình viên Common Lisp (qua SLIME/SLY kết nối tới SBCL) và Clojure (qua nREPL / CIDER / Calva) hầu như **không gõ lệnh vào cửa sổ REPL** mà biên dịch và nạp nóng trực tiếp từng biểu mẫu (top-level form) ngay từ trình soạn thảo vào tiến trình ứng dụng đang chạy.

Trong Common Lisp, toàn bộ trạng thái tiến trình — gồm mã máy đã biên dịch của hàng nghìn hàm, định nghĩa lớp CLOS, bảng symbol, và dữ liệu trên heap — cấu thành một **Lisp Image** thống nhất. Bạn có thể đóng băng toàn bộ image đó thành một tệp thực thi nhị phân (`sb-ext:save-lisp-and-die`) hoặc nối debugger trực tiếp vào tiến trình sản xuất, sửa thân một hàm đang gây lỗi trong khi giữ nguyên ngăn xếp cuộc gọi (live call stack), rồi chọn **restart** để tiếp tục thực thi frame đó mà không mất trạng thái. Trong Clojure, dù chạy trên JVM (không có image dump gốc), mô hình `Var` indirection cho phép nạp lại định nghĩa hàm `(defn ...)` ngay lập tức làm thay đổi hành vi của mọi luồng đang gọi nó, kết hợp với thư viện quản lý vòng đời thành phần (Integrant/Mount/Component) để reset chọn lọc chỉ những namespace vừa thay đổi trong vài mili-giây thay vì phải chịu độ trễ khởi động lại JVM.

:::concept Tại sao `comp` của Transducer chạy từ trái sang phải?
Trong toán học và lập trình hàm thông thường, `((comp f g) x)` áp dụng `g` trước rồi mới tới `f`. Nhưng với Transducer trong Clojure, `(comp (filter p) (map f))` lại lọc `p` **trước** rồi mới ánh xạ `f` lên từng phần tử!

Lý do nằm ở bản chất nghịch biến (contravariant) của hàm bọc reducing function:
- Giả sử `xf1 = (filter p)` và `xf2 = (map f)`, còn `rf` là hàm gộp cuối cùng (như `conj` hoặc `+`).
- Khi áp dụng `((comp xf1 xf2) rf)`, Clojure tính `rf1 = (xf2 rf)` trước — tạo ra hàm nhận phần tử `x`, tính `(f x)` rồi đẩy vào `rf`.
- Tiếp theo, `xf1` bọc quanh `rf1`: tạo ra hàm ngoài cùng nhận phần tử `x` thô từ nguồn dữ liệu, kiểm tra `(p x)` **trước tiên**; nếu đúng mới truyền `x` vào `rf1` (để tính `(f x)` rồi đẩy vào `rf`).
Nhờ sự đảo ngược pha bọc (wrapping order) so với pha dòng dữ liệu (data flow order), pipeline Transducer đọc hoàn toàn tự nhiên từ trên xuống dưới mà không tạo một nút danh sách trung gian nào.
:::
