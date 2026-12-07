# Chương 0: Cẩm nang Cú pháp Thực tế Họ Lisp (Clojure, Common Lisp & Scheme) — Từ Số 0 đến Tự viết Chương trình

Mở một tệp mã nguồn Lisp lần đầu và thấy dày đặc dấu ngoặc tròn `(...)` dễ khiến người mới e ngại. Thực tế, **họ Lisp có cú pháp đơn giản nhất trong các ngôn ngữ lập trình**: không dấu `;` cuối câu lệnh, không `{ ... }` phân khối lệnh như C/Java, và không bảng độ ưu tiên toán tử rắc rối.

Tài liệu này bao quát ba nhánh tiêu biểu:
- **Clojure (JVM / Babashka)**: Nhánh Lisp hiện đại nhất, dùng `[...]` cho mảng và `{...}` cho từ điển nên rất quen mắt với người chuyển từ Python, JS hay Java.
- **Common Lisp (SBCL)**: Nhánh công nghiệp kinh điển, biên dịch thẳng ra mã máy tốc độ cao.
- **Scheme / Racket**: Nhánh tối giản, chuẩn mực cho tư duy lập trình hàm.

Để bạn dễ theo dõi từ số 0, Chương 0 dùng **Clojure** làm mạch chính, đặt song song ví dụ **Common Lisp** chạy được ngay và ghi chú ngắn chỗ khác biệt của **Scheme/Racket**.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

### Quy tắc Vàng của Lisp: Ký pháp Tiền tố `(...)`

Ở Python hay JS, bạn đặt tên hàm ngoài ngoặc (`print("Hi")`) hoặc đặt phép tính ở giữa (`1 + 2 * 3`). Trong mọi ngôn ngữ Lisp, **hành động (hàm/toán tử) luôn đứng đầu tiên bên trong cặp ngoặc tròn**:

`(hành-động đối-số-1 đối-số-2 ...)`

- `1 + 2` viết thành `(+ 1 2)`
- `1 + 2 * 3` viết thành `(+ 1 (* 2 3))` — ngoặc trong cùng tính trước, không bao giờ nhầm thứ tự ưu tiên.
- `print("Xin chào")` viết thành `(println "Xin chào")`

Chương trình Clojure hoàn chỉnh dưới đây minh họa comment, xuất văn bản và đọc nhập liệu từ bàn phím:

```clojure
;; Comment 1 dòng: mọi chữ sau dấu chấm phẩy (;) đến hết dòng bị bỏ qua
(ns hello-world
  (:require [clojure.string :as str]))

(comment
  "Khối (comment ...) là comment nhiều dòng chuẩn Clojure.")

(defn -main []
  (println "=== Xin chào họ ngôn ngữ Lisp! ===") ; In kèm xuống dòng
  (print "Nhập tên của bạn: ")                  ; In KHÔNG xuống dòng
  (flush)                                       ; Đẩy chữ ra màn hình ngay trước khi đợi nhập
  (let [raw-name (read-line)                    ; Đọc 1 dòng từ bàn phím
        name (if (str/blank? raw-name) "Bạn mới" (str/trim raw-name))]
    (println (str "Chào " name ", chúc mừng bạn đã chạy code Lisp đầu tiên!"))))

(-main) ; Gọi hàm để chạy ngay khi thực thi file
```

- `(ns hello-world ...)`: Khai báo tên tệp (*namespace*) và nạp thư viện chuỗi `clojure.string` với tên tắt `str`.
- `(println ...)`, `(print ...)`, `(flush)`, `(read-line)`: Các hàm nhập/xuất cơ bản. Dùng `str/blank?` để tránh lỗi khi người dùng bấm Enter bỏ trống.
- **Chạy file `hello.clj`**: dùng **Babashka** (`bb hello.clj`) hoặc **Clojure CLI** (`clojure -M hello.clj`).

### Tương đương trong Common Lisp & Scheme

Common Lisp dùng ngoặc tròn `()` cho mọi thứ, hàm `format` để in định dạng, và `#| ... |#` cho comment nhiều dòng:

```lisp
;;; Ba dấu ;;; thường dùng cho tiêu đề file trong Common Lisp
#| Comment nhiều dòng chuẩn Common Lisp (Scheme/Racket cũng hỗ trợ). |#

(defun main ()
  (format t "=== Xin chào Common Lisp (SBCL)! ===~%") ; t = stdout, ~% = xuống dòng
  (format t "Nhập tên của bạn: ")
  (finish-output) ; Tương đương (flush) trong Clojure
  (let* ((raw-name (read-line *standard-input* nil ""))
         (trimmed  (string-trim '(#\Space #\Tab #\Return) raw-name))
         (name     (if (string= trimmed "") "Bạn mới" trimmed)))
    (format t "Chào ~a, mừng bạn đến với Lisp!~%" name))) ; ~a = in giá trị sạch

(main)
```

- **Chạy `hello.lisp`** bằng SBCL: `sbcl --script hello.lisp`.
- **Scheme / Racket**: Đầu file ghi `#lang racket`, in bằng `(displayln "Xin chào!")`, đọc bằng `(read-line)` và chạy qua `racket hello.rkt`.

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Khác với Python hay C, **biến trong Clojure mặc định là bất biến (immutable)** — bạn gán tên cho giá trị mới chứ không tự ý ghi đè giá trị cũ.

- **Clojure**:
  - `(def ten-hang giá-trị)`: Đặt tên ở cấp file (quy ước dùng dấu gạch ngang `kebab-case`, ví dụ `tax-rate`).
  - `(let [a 10 b 20] ...)`: Tạo biến cục bộ chỉ sống trong phạm vi `let` (dấu phẩy `,` được xem như khoảng trắng nên có thể lược bỏ).
  - Nếu thật sự cần trạng thái thay đổi được (như bộ đếm), tạo "hộp chứa" qua `(def cnt (atom 0))`, đọc bằng `@cnt`, đổi giá trị bằng `(reset! cnt 5)` hoặc `(swap! cnt inc)`.
- **Common Lisp**: `(defparameter *x* 10)` cho biến toàn cục, `(defconstant +pi+ 3.14159)` cho hằng số, `(let ((x 10)) ...)` (hoặc `let*` khi biến sau dùng biến trước) và `(setf x 20)` để gán lại.
- **Scheme**: `(define x 10)` cho mọi cấp, `(let ((x 10)) ...)` và `(set! x 20)`.

```clojure
(ns data-types-demo)

(def app-name "Lisp Calculator") ; Hằng số cấp file

(let [age         25               ; Số nguyên (Long)
      price       19.99            ; Số thực (Double)
      exact-third 1/3              ; Phân số chính xác (Ratio - không bị sai số 0.3333!)
      letter      \A               ; Ký tự đơn (bắt đầu bằng \)
      greeting    "Xin chào"       ; Chuỗi (String)
      active?     true             ; Boolean: true / false (tên có ? chỉ đúng/sai)
      nothing     nil              ; Rỗng (tương đương null / None)
      status-key  :pending         ; Keyword: bắt đầu bằng :, dùng làm nhãn/khóa rất nhanh

      ;; Ép kiểu tường minh (Lisp KHÔNG tự cộng chuỗi với số như JS)
      qty         (parse-long "4")        ; "4" -> 4 (Clojure 1.11+)
      unit-price  (parse-double "12.5")   ; "12.5" -> 12.5
      summary     (str app-name ": " qty " món = " (* qty unit-price) " USD")]

  (println "Phân số 1/3 * 3 =" (* exact-third 3))
  (println "Ký tự:" letter "| Nhãn:" status-key "| Rỗng:" nothing)
  (println "active? =" active? "| Số 0 ép sang boolean:" (boolean 0))
  (println summary))
```

**Hai lưu ý sống còn:**
1. **Không tự ép kiểu ngầm**: `(+ "4" 1)` luôn báo lỗi. Ép chuỗi sang số bằng `parse-long`/`parse-double` (Clojure), `parse-integer` (CL), `string->number` (Scheme); sang chuỗi bằng `str` (Clojure), `write-to-string` (CL), `number->string` (Scheme).
2. **Truthiness (Đúng/Sai)**:
   - **Clojure**: Chỉ `false` và `nil` là **SAI**; `0`, `""`, `[]` đều là **ĐÚNG**.
   - **Common Lisp**: Chỉ `nil` (cũng là `'()`) là **SAI**; `t`, `0`, `""` đều là **ĐÚNG**.
   - **Scheme**: Chỉ `#f` là **SAI**; `#t` và cả `'()` đều là **ĐÚNG**.

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

### Toán tử Số học, So sánh & Logic

Toán tử nhận được nhiều đối số cùng lúc: `(+ 1 2 3)` ra `6`, `(* 2 3 4)` ra `24`. Phép chia `(/ 10 4)` trả về phân số `5/2`; muốn ra số thực hãy viết `(/ 10.0 4)` (`2.5`), chia nguyên dùng `(quot 10 3)` (`3`) và chia dư dùng `(mod 10 3)` (`1`).

- **So sánh**: Dùng **một dấu bằng** `(= a b)` (không phải `==`!). Khác nhau là `(not= a b)` (Clojure) hoặc `(/= a b)` (CL cho số). Đặc biệt, có thể nối chuỗi `(< 1 x 10)` để kiểm tra `1 < x < 10`.
- **Logic**: `(and đk1 đk2)`, `(or đk1 đk2)`, `(not đk)`.

### Rẽ nhánh & Vòng lặp: Chọn công cụ nào?

- **`(if điều-kiện đúng sai)`**: Mỗi nhánh chỉ chứa **1 biểu thức**. Nếu cần chạy nhiều dòng trong một nhánh, bọc bằng `(do ...)` (Clojure), `(progn ...)` (CL) hoặc `(begin ...)` (Scheme).
- **`(when điều-kiện ...)`** / **`(unless ...)`**: Khi chỉ xử lý một nhánh và cần viết nhiều dòng không cần `do`.
- **`(cond ...)`** (nhiều tầng `else if`) và **`(case ...)`** (`switch/match` theo hằng số).
- **Vòng lặp theo tình huống**:
  1. **Biến đổi / lọc / gộp dữ liệu**: Dùng `map`, `filter`, `reduce` (Clojure) hoặc `mapcar`, `remove-if-not`, `reduce` (CL).
  2. **Duyệt để in hoặc ghi log**: Dùng `doseq` / `dotimes` (Clojure) hoặc `dolist` / `dotimes` (CL).
  3. **Vòng lặp có bộ đếm / trạng thái (thay `while`)**: Clojure dùng `loop` + `recur` (dừng sớm như `break` bằng cách không gọi `recur`, hoặc dùng `(reduced kq)` trong `reduce`); CL dùng macro `loop` (dừng sớm bằng `return`); Scheme dùng *named `let`* `(let loop ((i 0)) ...)`.

```clojure
(ns control-flow-demo)

(defn classify-score [score]
  (cond
    (< score 0)   "Không hợp lệ"
    (< score 5)   "Cần cố gắng"
    (< score 8)   "Khá"
    (<= score 10) "Xuất sắc"
    :else         "Vượt thang điểm")) ; :else làm nhánh mặc định

(defn role-permission [role]
  (case role
    :admin  "Toàn quyền"
    :editor "Sửa nội dung"
    :viewer "Chỉ xem"
    "Khách")) ; Giá trị cuối không có nhãn = mặc định

(let [x 7]
  (when (and (< 1 x 10) (odd? x))
    (println x "là số lẻ nằm giữa 1 và 10"))
  (println "Xếp loại 8.5:" (classify-score 8.5))
  (println "Quyền :editor ->" (role-permission :editor)))

;; Pipeline ->> đẩy kết quả bước trước làm đối số cuối của bước sau
(let [prices [100 250 80 400]
      total  (->> prices
                  (filter #(>= % 100))   ; Giữ >= 100
                  (map #(* % 0.9))       ; Giảm 10%
                  (reduce + 0))]         ; Cộng dồn
  (println "Tổng sau giảm 10%:" total))

(doseq [item ["Cà phê" "Bánh mì"]]
  (println "Chuẩn bị:" item))

;; Vòng lặp loop/recur tính tổng 5..1
(println "Tổng 1..5 ="
  (loop [n 5, acc 0]
    (if (zero? n) acc (recur (dec n) (+ acc n)))))
```

Phiên bản **Common Lisp** cho `cond`, vòng lặp `loop` và tham số tùy chọn (`cond` trong CL bọc thêm ngoặc quanh từng cặp `((đk) kq)`):

```lisp
;;; Common Lisp: &optional, &key, cond và vòng lặp loop
(defun greet-user (name &optional (greeting "Xin chào"))
  (format nil "~a, ~a!" greeting name))

(defun format-badge (&key (name "Ẩn danh") (role "Thành viên") (vip nil))
  (format nil "[~a] ~a~a" role name (if vip " ★" "")))

(defun evaluate-grade (score)
  (cond ((< score 5) "Chưa đạt")
        ((< score 8) "Khá")
        (t           "Giỏi"))) ; t là nhánh mặc định

(defun sum-even-squares (limit)
  (loop for i from 1 to limit when (evenp i) sum (* i i)))

;; Truyền tên hàm ở Common Lisp cần tiền tố #'
(let* ((nums '(1 2 3 4 5 6))
       (evens (remove-if-not #'evenp nums))
       (doubled (mapcar (lambda (x) (* x 2)) evens)))
  (format t "~a | ~a~%" (greet-user "Minh" "Chào") (format-badge :name "Minh" :vip t))
  (format t "Điểm 8.5 -> ~a | Tổng bình phương chẵn: ~a~%" (evaluate-grade 8.5) (sum-even-squares 6))
  (format t "Nhân đôi: ~a~%" doubled))
```

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Mọi hàm Lisp **tự động trả về giá trị của biểu thức cuối cùng** — không cần từ khóa `return`.

- **Định nghĩa hàm**:
  - **Clojure**: `(defn ten-ham [p1 p2] ...)` (tham số trong `[...]`).
  - **Common Lisp**: `(defun ten-ham (p1 p2) ...)` (tham số trong `(...)`).
  - **Scheme**: `(define (ten-ham p1 p2) ...)`.
- **Tham số mặc định & nhiều tham số**:
  - **Clojure**: Dùng **multi-arity** (viết nhiều nhánh `([x] ...) ([x y] ...)`) hoặc nhận Map với `{:keys [role] :or {role "user"}}`; tham số tùy ý dùng `&` (`[first & rest]`).
  - **Common Lisp**: Dùng `&optional`, `&key` (như ví dụ trên) và `&rest` (`(first &rest others)`).
  - **Scheme**: Tham số tùy ý dùng dấu chấm `(define (f first . others) ...)`.
- **Lambda & Closure**:
  - Clojure: `(fn [x] (* x 2))` hoặc viết tắt `#(* % 2)` (`%1`, `%2` khi có nhiều tham số).
  - CL / Scheme: `(lambda (x) (* x 2))`.
  - **Closure**: Hàm trả về hàm con vẫn nhớ được biến cục bộ của hàm cha.

```clojure
(ns functions-demo)

(defn calc-area
  "Tính diện tích hình chữ nhật."
  [width height]
  (* width height))

;; Multi-arity giả lập tham số mặc định
(defn greet
  ([name] (greet name "Xin chào"))
  ([name prefix] (str prefix ", " name "!")))

;; Tham số tùy ý (&)
(defn sum-all [first-num & other-nums]
  (apply + first-num other-nums))

;; Closure: hàm tạo ra hàm tính thuế nhớ biến rate
(defn make-tax-calculator [rate]
  (fn [amount] (* amount (+ 1.0 rate))))

(let [vat-10   (make-tax-calculator 0.10)
      nums     [1 2 3 4 5]
      squares  (map (fn [x] (* x x)) nums)
      plus-ten (map #(+ % 10) nums)]
  (println "Diện tích 4x5:" (calc-area 4 5))
  (println (greet "An") "|" (greet "An" "Chào buổi tối"))
  (println "Tổng tùy ý:" (sum-all 10 20 30 40))
  (println "Giá 200 sau VAT 10%:" (format "%.2f" (vat-10 200)))
  (println "Bình phương:" (vec squares) "| Cộng 10:" (vec plus-ten)))
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Đặt tên hàm ngoài ngoặc (`println("hi")` thay vì `(println "hi")`)**: Dấu ngoặc mở `(` luôn đứng đầu, sau đó mới tới tên hàm.
2. **Quên dấu nháy đơn `'` trước List (`(1 2 3)` thay vì `'(1 2 3)`)**: Không có `'`, Lisp hiểu là gọi hàm tên `1`! Dùng `'(1 2 3)` để đánh dấu dữ liệu, hoặc dùng Vector `[1 2 3]` trong Clojure.
3. **Nhầm vị trí thêm của `conj` trong Clojure**: `(conj [1 2] 3)` thêm vào **cuối** Vector -> `[1 2 3]`, còn `(conj '(1 2) 3)` thêm vào **đầu** List -> `(3 1 2)`.
4. **Quên lưu kết quả biến đổi**: `(assoc m :a 1)` trả về Map mới và **không sửa `m`**. Hãy giữ lại bằng `(let [m2 (assoc m :a 1)] ...)` hoặc `def`.
5. **Thiếu `#'` ở Common Lisp**: Clojure viết `(map inc [1 2])`, nhưng CL bắt buộc `(mapcar #'1+ '(1 2))`.
6. **Hiểu nhầm `0` hay `""` là sai**: Cả `0` và `""` đều là ĐÚNG trong `if`. Hãy kiểm tra rỗng bằng `(str/blank? s)` / `(empty? v)` (Clojure) hoặc `(string= s "")` / `(null xs)` (CL).
:::

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Clojure cung cấp 4 bộ sưu tập bất biến (mọi thao tác đều trả về bản sao mới):
- **Vector `[10 20 30]`**: Đọc `(nth v 0)` hoặc `(get v 0)`, thêm cuối `(conj v 40)`, sửa theo chỉ mục `(assoc v 0 99)`.
- **List `'(10 20 30)`**: Lấy đầu `(first xs)`, phần đuôi `(rest xs)`, thêm đầu `(conj xs 5)`.
- **Map `{:id 1 :name "Linh"}`**: Đọc `(:name m)` hoặc `(get m :name "Mặc định")`, đọc lồng nhau `(get-in m [:a :b])`, thêm/sửa `(assoc m :k v)` / `(update m :k + 1)`, xóa `(dissoc m :id)`.
- **Set `#{"a" "b"}`**: Kiểm tra `(contains? s "a")`, thêm `(conj s "c")`, xóa `(disj s "a")`.
- **Record / Struct**: `(defrecord Product [sku price])` (Clojure) và `(defstruct product sku price)` (CL).

**Trong Common Lisp & Scheme**: List dùng `first`/`car`, `rest`/`cdr`, `cons`; Vector viết `#(1 2 3)` đọc qua `aref` (CL) hoặc `vector-ref` (Scheme); Map trong CL dùng `(make-hash-table :test 'equal)` với `gethash`/`setf`, hoặc alist `'((:a . 1))` đọc bằng `assoc`.

**Xử lý chuỗi**: Clojure dùng `clojure.string` (`str/trim`, `str/split`, `str/join`, `str/includes?`, `str/replace`) cùng `str` và `format`; Common Lisp dùng `concatenate`, `string-trim`, `search` và `format`.

```clojure
(ns data-and-strings
  (:require [clojure.string :as str]))

;; 1. Vector & List
(def scores [8 9 7])
(println "Vector thêm cuối:" (conj scores 10) "| Sửa index 0:" (assoc scores 0 9))
(println "List thêm đầu:" (conj '("Code" "Test") "Đọc"))

;; 2. Map: đọc, thêm, sửa lồng nhau, xóa bằng macro -> (truyền làm đối số đầu)
(def user {:id 101 :name "Linh" :role :member :profile {:city "Hà Nội"}})
(println "Tên:" (:name user) "| Thành phố:" (get-in user [:profile :city]))
(def user-updated (-> user
                      (assoc :role :admin)
                      (assoc-in [:profile :city] "Đà Nẵng")
                      (dissoc :id)))
(println "Map mới:" user-updated)

;; 3. Set & Xử lý chuỗi
(println "Set:" (disj (conj #{"clojure" "lisp"} "functional") "lisp"))
(let [raw    "  clojure, common-lisp , scheme  "
      parts  (->> (str/split (str/trim raw) #",")
                  (map str/trim)
                  (map str/upper-case))
      joined (str/join " | " parts)]
  (println "Chuỗi chuẩn hóa:" joined "| Có 'LISP'?" (str/includes? joined "LISP"))
  (println (format "Tổng %d nhánh: %s" (count parts) joined)))
```

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

- **Tổ chức mã nguồn**:
  - **Clojure**: Khai báo `{:paths ["src"]}` trong `deps.edn`. Nhớ đổi `-` trong tên namespace thành `_` ở tên file: `(ns my-app.utils)` nằm tại `src/my_app/utils.clj`, nạp bằng `(:require [my-app.utils :as u])`.
  - **Common Lisp**: Dùng `(load "utils.lisp")` hoặc tách module qua `(defpackage ...)` / `(in-package ...)`. **Racket**: dùng `(require "utils.rkt")`.
- **Xử lý lỗi cơ bản**:
  - **Clojure**: Dùng `(try ... (catch Exception e (.getMessage e)) (finally ...))` và ném lỗi kèm map dữ liệu bằng `(throw (ex-info "Thông báo" {:input x}))` (đọc lại bằng `ex-data`).
  - **Common Lisp**: Dùng `(handler-case (risky) (error (e) ...))` và `(error "Lỗi: ~a" x)`.

### Bài tập Tổng hợp Hoàn chỉnh: Trình Thống kê Chi tiêu (`expense_tracker.clj`)

Lưu thành `expense_tracker.clj` và chạy bằng `bb expense_tracker.clj` hoặc `clojure -M expense_tracker.clj`:

```clojure
(ns expense-tracker
  (:require [clojure.string :as str]))

(def raw-entries
  ["  Ăn uống : 45000 "
   "Di chuyển : 30000"
   "Ăn uống : 65000"
   "Dòng-thiếu-dấu-hai-chấm"
   "Học tập : 120000"
   "Di chuyển : abc"])

(defn parse-entry [line]
  (try
    (let [parts (str/split (str/trim line) #":")]
      (when (not= (count parts) 2)
        (throw (ex-info "Sai định dạng (cần 'Danh mục : Số tiền')" {:raw line})))
      (let [cat (str/trim (first parts))
            amt (Double/parseDouble (str/trim (second parts)))]
        (when (<= amt 0) (throw (ex-info "Số tiền phải > 0" {:amount amt})))
        {:ok true :category cat :amount amt}))
    (catch Exception e
      {:ok false :raw line :reason (.getMessage e)})))

(defn summarize-expenses [lines]
  (loop [remaining lines, totals {}, errors []]
    (if (empty? remaining)
      {:totals totals :errors errors}
      (let [res (parse-entry (first remaining))]
        (if (:ok res)
          (recur (rest remaining) (update totals (:category res) (fnil + 0.0) (:amount res)) errors)
          (recur (rest remaining) totals (conj errors res)))))))

(defn print-report [{:keys [totals errors]}]
  (println "=== BÁO CÁO CHI TIÊU ===")
  (doseq [[cat amt] (sort-by val > totals)]
    (println (format "- %-10s : %9.0f VND" cat amt)))
  (println (format "Tổng cộng    : %9.0f VND" (reduce + 0.0 (vals totals))))
  (when (seq errors)
    (println "Dòng bỏ qua:")
    (doseq [{:keys [raw reason]} errors]
      (println (str "  * \"" raw "\" -> " reason)))))

(-> raw-entries summarize-expenses print-report)
```

Giải thích nhanh 3 điểm hay trong bài tập: `(fnil + 0.0)` tự thay `nil` bằng `0.0` khi một danh mục xuất hiện lần đầu trong `totals`; `{:keys [totals errors]}` tự động bóc hai khóa của Map thành biến cùng tên; và `(sort-by val > totals)` sắp xếp báo cáo từ lớn đến nhỏ theo số tiền.

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Cheat Sheet Hàng ngày)

| Mục đích thực tế | Cú pháp mẫu | Giải thích ngắn gọn |
| :--- | :--- | :--- |
| Comment 1 dòng & nhiều dòng | `; ghi chú` / `(comment ...)` / `#\| ... \|#` | `;` cho 1 dòng; `(comment ...)` ở Clojure, `#\| ... \|#` ở CL/Scheme |
| In & đọc nhập liệu | `(println "Hi")` / `(read-line)` / `(format t "~a~%" x)` | `println` + `read-line` (Clojure); `format` + `read-line` (CL) |
| Hằng / biến toàn cục | `(def tax 0.1)` / `(defparameter *tax* 0.1)` | `def` (Clojure), `defparameter`/`defconstant` (CL), `define` (Scheme) |
| Biến cục bộ tạm thời | `(let [x 1 y 2] (+ x y))` / `(let* ((x 1) (y 2)) ...)` | Clojure dùng `[...]`; CL & Scheme dùng `((x 1) (y 2))` |
| Toán tử & so sánh nối | `(+ 1 2 3)` / `(< 1 x 10)` / `(= a b)` | Toán tử đứng đầu ngoặc; `=` dùng 1 dấu bằng; nối nhiều so sánh |
| Ép kiểu chuỗi & số | `(parse-long "42")` / `(parse-integer "42")` | Không tự ép kiểu ngầm; dùng `str` để chuyển ngược sang chuỗi |
| Rẽ nhánh `if` và `when` | `(if ok? a b)` / `(when ok? (f1) (f2))` | `if` nhận 1 biểu thức mỗi nhánh; `when` chứa được nhiều dòng |
| Rẽ nhánh nhiều nhánh | `(cond (< n 0) "âm" :else "dương")` | Clojure bỏ ngoặc phụ; CL bọc từng cặp `((< n 0) "âm")` |
| Hàm & giá trị mặc định | `(defn f ([x] (f x 1)) ([x y] (+ x y)))` | Biểu thức cuối tự trả về; CL dùng `(defun f (x &optional (y 1)) ...)` |
| Hàm ẩn danh (Lambda) | `(fn [x] (* x 2))` / `#(* % 2)` / `(lambda (x) ...)` | `#(...)` là viết tắt ở Clojure; CL truyền tên hàm qua `#'ten-ham` |
| Biến đổi & lọc dữ liệu | `(map #(* % 2) xs)` / `(filter pos? xs)` / `(reduce + 0 xs)` | Không sửa danh sách gốc; CL dùng `mapcar`, `remove-if-not` |
| Vòng lặp trạng thái / duyệt | `(loop [i 0] ... (recur (inc i)))` / `(doseq [x xs] ...)` | `loop`/`recur` thay `while` ở Clojure; CL dùng `(loop for x in xs ...)` |
| Vector & List | `[1 2 3]` / `(conj v 4)` / `'(1 2 3)` / `(first xs)` | `conj` thêm cuối Vector `[...]` nhưng thêm đầu List `'(...)` |
| Map (Từ điển) CRUD | `{:a 1}` / `(:a m)` / `(assoc m :b 2)` / `(dissoc m :a)` | Keyword `:a` gọi được như hàm; CL dùng `make-hash-table` / alist |
| Tổ chức file & bắt lỗi | `(ns app (:require ...))` / `(try ... (catch Exception e ...))` | Tên file Clojure đổi `-` thành `_`; CL dùng `defpackage` & `handler-case` |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã nắm vững cú pháp thực hành ở Chương 0, bạn đã sẵn sàng đi vào phần kiến trúc sâu hơn:
- **Chương 1 (Cú pháp Cốt lõi)**: Lý giải sự khác biệt Lisp-1 vs Lisp-2 (vì sao CL cần `#'`), mô hình đánh giá *Homoiconicity* và cơ chế `recur`.
- **Chương 2 (Cú pháp Đặc trưng)**: Làm chủ **Macro AST** (viết code sinh code), đa hình CLOS và **Transducers**.
- **Chương 3 (Lỗi, Module & Toolchain 2026)**: Đi sâu vào **Condition/Restart** của Common Lisp, `ex-info`, `deps.edn`, `ocicl`/`Qlot` và `clj-kondo`.
- **Chương 4–6 (Nội tại Bộ nhớ, Đồng thời & Phản biện)**: Khám phá cách JVM và SBCL tổ chức dữ liệu bất biến, chạy đa luồng với STM/Atom/Virtual Threads và giao tiếp C/C++.
:::
