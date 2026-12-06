# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Xử lý lỗi và kiến trúc đóng gói trong họ Lisp phản ánh sự tiến hóa kéo dài bốn thập kỷ: từ mô hình **Condition/Restart** không phá hủy ngăn xếp của Common Lisp (vốn mạnh hơn ngoại lệ truyền thống về mặt khôi phục tại chỗ), qua cơ chế **Continuations & Guards** chuẩn mực của Scheme, cho đến việc dung hòa ngoại lệ JVM với dữ liệu thuần túy (`ex-info`) và hệ sinh thái `deps.edn` tối giản trong Clojure hiện đại.

## 1. Hệ thống Condition & Restart (Common Lisp) vs Exceptions & Data Errors (Clojure/Scheme)

Trong phần lớn ngôn ngữ hiện đại (Java, C++, Python, Rust `panic`), ngay khi một lỗi được ném ra, runtime lập tức **tháo gỡ ngăn xếp (stack unwinding)** ngược lên tới khối `catch` gần nhất — hủy bỏ hoàn toàn ngữ cảnh cục bộ tại nơi xảy ra sự cố. Common Lisp tách rời hoàn toàn hành vi phát tín hiệu lỗi khỏi quyết định tháo gỡ stack bằng **Condition System** ba tầng:

1. **Signaling (`signal`, `error`, `cerror`, `warn`)**: Tín hiệu sự cố được phát đi nhưng **ngăn xếp cuộc gọi chưa hề bị tháo gỡ**, toàn bộ khung cục bộ và biến động vẫn còn nguyên vẹn trên bộ nhớ.
2. **Restarts (`restart-case`)**: Hàm cấp thấp (nơi hiểu rõ cấu trúc dữ liệu và trạng thái nội bộ chi tiết nhất) đăng ký các chiến lược khắc phục khả thi tại chỗ (ví dụ: `skip-record`, `use-value`, `reparse-with-utf8`) mà không tự ý áp đặt chính sách nghiệp vụ.
3. **Handlers (`handler-bind` vs `handler-case`)**: Hàm cấp cao (nơi nắm chính sách của ứng dụng) cài đặt `handler-bind` để lắng nghe tín hiệu ngay trên đỉnh stack lỗi và ra lệnh `(invoke-restart 'use-value 0)` — luồng điều khiển nhảy thẳng về hàm cấp thấp và tiếp tục thực thi mượt mà như chưa hề gián đoạn. Chỉ khi dùng `handler-case` (tương đương `try/catch`), ngăn xếp mới thực sự bị tháo gỡ.

```lisp
;;; === Common Lisp: Condition & Restart không tháo gỡ stack ===
(define-condition malformed-log-entry (error)
  ((line :initarg :line :reader entry-line)
   (text :initarg :text :reader entry-text)))

(defun parse-log-line (line-no text)
  (restart-case
      (let ((pos (position #\: text)))
        (unless pos
          (error 'malformed-log-entry :line line-no :text text))
        (cons (subseq text 0 pos) (subseq text (1+ pos))))
    ;; Các chiến lược khôi phục do tầng thấp cung cấp:
    (skip-line ()
      :report "Bo qua dong log khong hop le"
      nil)
    (use-default (fallback-pair)
      :report "Su dung cap khoa-gia-tri thay the"
      fallback-pair)))

(defun ingest-logs (lines)
  ;; Tầng cao quyết định chính sách mà không phải sửa hàm parse-log-line:
  (handler-bind ((malformed-log-entry
                   (lambda (c)
                     (declare (ignore c))
                     (invoke-restart 'skip-line))))
    (loop :for text :in lines
          :for idx :from 1
          :for parsed := (parse-log-line idx text)
          :when parsed :collect parsed)))
```

Trong **Scheme (R7RS)**, xử lý lỗi dựa trên `guard` (tương đương `try/catch` có đối khớp điều kiện `cond`), `raise` (báo lỗi không hồi phục) và `raise-continuable` (cho phép handler trả về giá trị tiếp tục tính toán tại chỗ nhờ nền tảng `call/cc` và `dynamic-wind` bảo vệ tài nguyên khi đi vào/ra khỏi continuation).

Trong **Clojure**, ngoại lệ kế thừa trực tiếp từ `java.lang.Throwable` trên JVM (`try`/`catch`/`finally`/`throw`). Tuy nhiên, thay vì định nghĩa hàng chục phân cấp lớp ngoại lệ hướng đối tượng rườm rà, idiom chuẩn mực của Clojure là dùng **`ex-info`** — tạo một ngoại lệ `clojure.lang.ExceptionInfo` mang theo một bản đồ dữ liệu bất biến thuần túy (EDN map), và trích xuất thông tin cấu trúc bằng `ex-data`. Trong các đường dẫn nghiệp vụ nóng (hot path) mà lỗi là trạng thái dự kiến, cộng đồng Clojure 2026 ưa chuộng trả về bản đồ kết quả có từ khóa định danh không gian tên (ví dụ `{:error/type :insufficient-funds :required 500}` theo quy ước Cognitect Anomalies) nhằm loại bỏ hoàn toàn chi phí chụp stack trace (`fillInStackTrace`) đắt đỏ của JVM.

```clojure
;; === Clojure: Ngoại lệ mang dữ liệu cấu trúc (ex-info) & quản lý tài nguyên ===
(defn parse-port [^String raw]
  (try
    (let [p (Long/parseLong raw)]
      (when-not (<= 1 p 65535)
        (throw (ex-info "Port out of TCP range"
                        {:error/category :validation
                         :input raw
                         :parsed p})))
      p)
    (catch NumberFormatException e
      (throw (ex-info "Invalid numeric port"
                      {:error/category :parse-failure :input raw}
                      e)))))

;; Tự động đóng tài nguyên java.io.Closeable bằng macro with-open
(defn read-first-line [^String path]
  (with-open [rdr (clojure.java.io/reader path)]
    (.readLine rdr)))
```

## 2. Hệ thống Module, Package & Phạm vi Hiển thị (Visibility)

Một nguồn nhầm lẫn kinh điển khi chuyển giữa các nhánh Lisp là đánh đồng không gian tên ký hiệu (symbol namespace) với đơn vị biên dịch và quản lý phụ thuộc:

- **Common Lisp (Packages vs ASDF Systems)**: Một `package` (`defpackage`) hoàn toàn **không phải** là module file hay thư viện; nó chỉ là một bảng băm (symbol table) ánh xạ tên chuỗi sang đối tượng `symbol`, kiểm soát danh sách ký hiệu `:export` ra ngoài và `:use`/`:import-from` từ package khác. Truy cập ký hiệu công khai dùng một dấu hai chấm (`pkg:fn`), còn ký hiệu nội bộ vẫn có thể truy cập cưỡng bức qua hai dấu hai chấm (`pkg::internal-fn`) nhằm phục vụ kiểm tra và gỡ lỗi trong REPL sống. Đơn vị build và phụ thuộc thực sự là **ASDF System** (tệp `.asd`) mô tả đồ thị phụ thuộc biên dịch giữa các tệp `.lisp`. Kiến trúc hiện đại dùng `package-inferred-system` của ASDF 3 giúp tự động suy diễn phụ thuộc theo mô hình một tệp — một package tương tự Go hay Clojure.
- **Scheme (R7RS `define-library` & Racket Modules)**: Scheme R7RS chuẩn hóa hệ thống module thực thụ bằng `define-library` với cơ chế kiểm soát biên giới nghiêm ngặt: `(export ...)`, `(import (only ...) (except ...) (rename ...) (prefix ...))`. Racket mở rộng mô hình này bằng **Phase Separation** (phân tách pha biên dịch): mọi tệp là một module độc lập phân biệt rạch ròi `require` cho pha thực thi (phase 0) và `(require (for-syntax ...))` cho pha mở rộng macro (phase 1), loại bỏ triệt để tình trạng rò rỉ trạng thái compile-time sang runtime vốn là nguồn lỗi tinh vi trong Common Lisp cổ điển.
- **Clojure (Namespaces & JVM Classpath)**: Khai báo `(ns my.app.core (:require [clojure.string :as str] [my.app.db :as db]) (:import [java.time Instant]))` ánh xạ trực tiếp tên namespace sang đường dẫn tệp trên JVM classpath (`my/app/core.clj`, tự động chuyển dấu gạch ngang `-` trong định danh Lisp thành gạch dưới `_` trên hệ thống tệp để hợp lệ làm tên lớp JVM). Quyền hiển thị nội bộ dùng `defn-` hoặc metadata `^:private` (mặc dù mã kiểm thử hoặc REPL vẫn có thể gọi xuyên qua bằng deref trực tiếp Var `#'my.ns/private-fn`).

## 3. Build Toolchain, Quản lý Gói, Linting & Testing Chuẩn 2026

Hệ sinh thái công cụ của họ Lisp đã có bước nhảy vọt về tính tái lập (reproducibility), tốc độ phản hồi CI và khả năng phân tích tĩnh mà không cần khởi động runtime:

| Hạng mục | Common Lisp (2026) | Scheme / Racket (2026) | Clojure (2026) |
| :--- | :--- | :--- | :--- |
| Trình biên dịch / Runtime chuẩn | **SBCL 2.5+** (native x86-64/ARM64), CCL, ECL | **Chez Scheme 10+** (nền tảng Racket CS), Guile 3 | **Clojure 1.12+** trên **JDK 21 / 25 LTS** (Virtual Threads) |
| Build & Dependency Manager | **ASDF 3.3+**, **ocicl** (OCI registry) & **Qlot** (lockfile) bổ khuyết Quicklisp | `raco pkg` (Racket), Akku.scm / Snow-fort (R7RS) | **Clojure CLI (`deps.edn`)** + `tools.build`; **Babashka (`bb`)** cho scripting tức thì |
| Static Analysis & Schema | Ghi chú biên dịch SBCL cực chi tiết, `sblint`, **Coalton** (kiểu tĩnh ML nhúng trong CL) | Typed Racket, `raco check-syntax` | **clj-kondo** (native GraalVM linter), **clojure-lsp**, **Malli** (data schema) |
| Kiểm thử (Testing) | FiveAM, Rove, Parachute | RackUnit, SRFI-64 | `clojure.test`, **Kaocha** test runner, `test.check` (property-based) |
| Trình soạn thảo & Giao thức REPL | Emacs SLY/SLIME, Alive (VS Code) qua Slynk/Swank | Racket Mode, Magic Racket | CIDER (Emacs), Calva (VS Code), Conjure (Neovim) qua **nREPL** |

```clojure
;; === deps.edn chuẩn Clojure 1.12+ (2026): Phụ thuộc Maven, Git & tools.build ===
{:paths ["src" "resources"]
 :deps  {org.clojure/clojure          {:mvn/version "1.12.0"}
         metosin/malli                {:mvn/version "0.16.4"}
         io.github.tonsky/datascript  {:git/sha "8a4f2d1b..."}}
 :aliases
 {:dev   {:extra-paths ["dev" "test"]
          :extra-deps  {lambdaisland/kaocha {:mvn/version "1.91.1392"}
                        com.bhauman/rebel-readline {:mvn/version "0.1.4"}}}
  :build {:deps {io.github.clojure/tools.build {:mvn/version "0.10.5"}}
          :ns-default build}
  :test  {:main-opts ["-m" "kaocha.runner"]}}}
```

Ở tầng xác thực dữ liệu và hợp đồng API giai đoạn 2024–2026, hệ sinh thái Clojure chứng kiến sự dịch chuyển rõ nét từ `clojure.spec` (vốn nặng về cú pháp macro và phụ thuộc vào registry toàn cục khó tách biệt) sang **Malli** — thư viện mô tả schema thuần dữ liệu vector/map (EDN). Nhờ biểu diễn bằng dữ liệu thuần, schema Malli có thể tự động biên dịch thành bộ xác thực bytecode nhanh gần ngang mã viết tay, xuất trực tiếp sang JSON Schema / OpenAPI 3.1, và tạo dữ liệu kiểm thử ngẫu nhiên (generative property-based testing) ngay trong bộ test Kaocha.

:::modern2026 Chuyển dịch Toolchain Họ Lisp 2024–2026: `deps.edn`, `ocicl`, `clj-kondo` và Clojure 1.12 | status=evolved
So với giai đoạn 2015–2020 (khi Clojure phụ thuộc mạnh vào Leiningen và Common Lisp dựa vào Quicklisp snapshot toàn cục không có lockfile), bộ công cụ năm 2026 đã trưởng thành theo ba trụ cột kỹ thuật then chốt:
1. **Clojure 1.12 & JDK 21/25 LTS**: Bổ sung cú pháp **Qualified Methods** (`String/.toUpperCase`, `Long/parseLong`, `ArrayList/new`) cho phép truyền trực tiếp phương thức Java như hàm bậc nhất mà không cần hàm bọc ẩn danh `#(...)` và loại bỏ cảnh báo reflection khi ghi rõ kiểu tham số (`^[String] String/.indexOf`); bổ sung cú pháp kiểu mảng nguyên thủy (`long/1`, `byte/2`) và `clojure.repl.deps/add-libs` để nạp động thư viện Maven vào REPL sống mà không phải khởi động lại JVM.
2. **Phân tích tĩnh tốc độ native (`clj-kondo` + `clojure-lsp`)**: Trước đây, lập trình viên Lisp phải nạp mã vào tiến trình REPL sống mới phát hiện lỗi sai arity, biến chưa khai báo hay dùng sai cú pháp macro. Nay `clj-kondo` (biên dịch thành binary native bằng GraalVM) quét toàn bộ kho mã nguồn trong vài trăm mili-giây, cung cấp cảnh báo ngữ nghĩa chính xác cả trong IDE lẫn pipeline CI.
3. **Đóng gói tái lập trong Common Lisp (`Qlot` & `ocicl`)**: Để khắc phục hạn chế thiếu lockfile phiên bản của Quicklisp truyền thống trong môi trường CI/CD, cộng đồng SBCL năm 2025–2026 chuẩn hóa **Qlot** (cô lập cây phụ thuộc theo tệp `qlfile.lock`) và **ocicl** (phân phối gói Common Lisp trực tiếp qua OCI Container Registry), đưa trải nghiệm khóa phiên bản của Common Lisp tiệm cận chuẩn mực của Cargo và Go Modules.
:::
