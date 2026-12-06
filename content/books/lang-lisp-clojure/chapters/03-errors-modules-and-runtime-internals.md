# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Xử lý lỗi và kiến trúc đóng gói trong họ Lisp phản ánh sự tiến hóa kéo dài bốn thập kỷ: từ mô hình **Condition/Restart** không phá hủy ngăn xếp của Common Lisp (vốn mạnh hơn ngoại lệ truyền thống về mặt khôi phục lỗi), qua cơ chế **Continuations & Guards** chuẩn mực của Scheme, cho đến việc dung hòa ngoại lệ JVM với dữ liệu thuần túy (`ex-info`) và hệ sinh thái `deps.edn` tối giản trong Clojure hiện đại.

## 1. Hệ thống Condition & Restart (Common Lisp) vs Exceptions & Data Errors (Clojure/Scheme)

Trong phần lớn ngôn ngữ hiện đại (Java, C++, Python, Rust `panic`), ngay khi một lỗi được ném ra, runtime lập tức **tháo gỡ ngăn xếp (stack unwinding)** ngược lên tới khối `catch` gần nhất — hủy bỏ hoàn toàn ngữ cảnh cục bộ tại nơi xảy ra sự cố. Common Lisp tách rời hai khái niệm này bằng **Condition System**:

1. **Signaling (`signal`, `error`, `warn`)**: Tín hiệu sự cố được phát đi nhưng **ngăn xếp cuộc gọi chưa bị tháo gỡ**.
2. **Restarts (`restart-case`)**: Hàm cấp thấp (nơi hiểu rõ ngữ cảnh chi tiết nhất) đăng ký các chiến lược khắc phục có thể thực hiện tại chỗ (ví dụ: `skip-record`, `use-value`, `retry-with-backoff`) mà không tự quyết định nên chọn cái nào.
3. **Handlers (`handler-bind` vs `handler-case`)**: Hàm cấp cao (nơi nắm chính sách nghiệp vụ) cài đặt `handler-bind` để lắng nghe tín hiệu ngay trên đỉnh stack lỗi và ra lệnh `(invoke-restart 'use-value 0)` — điều khiển nhảy thẳng về hàm cấp thấp và tiếp tục thực thi mượt mà. Chỉ khi dùng `handler-case` (tương đương `try/catch`), ngăn xếp mới thực sự bị tháo gỡ.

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
    ;; Các điểm khôi phục do tầng thấp cung cấp:
    (skip-line ()
      :report "Bo qua dong log loi"
      nil)
    (use-default (fallback-pair)
      :report "Dung cap gia tri thay the"
      fallback-pair)))

(defun ingest-logs (lines)
  ;; Tầng cao quyết định chính sách mà không cần sửa hàm parse-log-line:
  (handler-bind ((malformed-log-entry
                   (lambda (c)
                     (declare (ignore c))
                     (invoke-restart 'skip-line))))
    (loop :for text :in lines
          :for idx :from 1
          :for parsed := (parse-log-line idx text)
          :when parsed :collect parsed)))
```

Trong **Scheme (R7RS)**, ngoại lệ dựa trên `guard` (tương đương `try/catch`), `raise` (không hồi phục) và `raise-continuable` (cho phép handler trả về giá trị tiếp tục tính toán tại chỗ nhờ sức mạnh nền tảng của `call/cc` và `dynamic-wind`).

Trong **Clojure**, ngoại lệ kế thừa trực tiếp từ `java.lang.Throwable` trên JVM (`try`/`catch`/`finally`/`throw`). Tuy nhiên, thay vì định nghĩa hàng chục phân cấp lớp ngoại lệ hướng đối tượng, idiom chuẩn mực của Clojure là dùng **`ex-info`** — tạo một ngoại lệ `ExceptionInfo` mang theo một bản đồ dữ liệu bất biến thuần túy (EDN map), và trích xuất nó bằng `ex-data`. Trong các luồng xử lý nghiệp vụ không mang tính ngoại lệ hệ thống, cộng đồng Clojure 2026 ưa chuộng trả về bản đồ kết quả có khóa phân biệt tên miền (ví dụ `{:error/type :insufficient-funds :required 500}` hoặc mô hình `anomaly` từ Cognitect) để tránh chi phí tạo stack trace của JVM.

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

;; Xử lý an toàn tài nguyên (Closable) bằng macro with-open (tương đương try-with-resources)
(defn read-first-line [path]
  (with-open [rdr (clojure.java.io/reader path)]
    (.readLine rdr)))
```

## 2. Hệ thống Module, Package & Phạm vi Hiển thị (Visibility)

Cần phân biệt rạch ròi giữa **đơn vị không gian tên ký hiệu (symbol namespace)** và **đơn vị tổ chức mã nguồn/biên dịch (system/library)** trong ba nhánh Lisp:

- **Common Lisp (Packages vs ASDF Systems)**: Một `package` (`defpackage`) hoàn toàn **không phải** là module file hay thư viện; nó chỉ là một bảng ánh xạ chuỗi sang đối tượng `symbol` (symbol table) quản lý các ký hiệu nội bộ và ký hiệu `:export` ra ngoài. Truy cập ký hiệu export dùng một dấu hai chấm (`pkg:fn`), còn ký hiệu nội bộ vẫn có thể truy cập cưỡng bức qua hai dấu hai chấm (`pkg::internal-fn`) để phục vụ gỡ lỗi REPL. Đơn vị xây dựng thực sự là **ASDF System** (tệp `.asd`) khai báo thứ tự phụ thuộc biên dịch giữa các tệp `.lisp`. Hệ sinh thái hiện đại (như UIOP và `package-inferred-system`) cho phép ánh xạ 1-1 giữa mỗi tệp nguồn và một package giống như các ngôn ngữ hiện đại.
- **Scheme (R7RS `define-library` & Racket Modules)**: Scheme R7RS chuẩn hóa hệ thống module thực thụ bằng `define-library` với khai báo tường minh `(export ...)`, `(import (only ...) (rename ...) (prefix ...))`. Racket đi xa hơn nữa: mọi tệp là một module độc lập với khả năng kiểm soát pha biên dịch (**Phase Separation** — tách biệt `require` cho pha runtime và `for-syntax` cho pha biên dịch macro), ngăn chặn hoàn toàn tình trạng rò rỉ trạng thái macro sang runtime vốn hay gặp ở Common Lisp cổ điển.
- **Clojure (Namespaces & JVM Classpath)**: Khai báo `(ns my.app.core (:require [clojure.string :as str] [my.app.db :as db]) (:import [java.time Instant]))` gắn trực tiếp tên namespace với đường dẫn tệp trên classpath (`my/app/core.clj`, dấu gạch ngang `-` trong namespace chuyển thành gạch dưới `_` trên hệ thống tệp để tương thích định danh lớp JVM). Quyền hiển thị cục bộ trong namespace sử dụng `defn-` hoặc metadata `^:private` (tuy nhiên vẫn có thể vượt rào trong kiểm thử REPL thông qua `#'my.ns/private-fn`).

## 3. Build Toolchain, Quản lý Gói, Linting & Testing Chuẩn 2026

Hệ sinh thái công cụ của họ Lisp đã trải qua bước chuyển mình mạnh mẽ về tính tái lập (reproducibility), tốc độ khởi chạy và phân tích tĩnh không cần chạy mã:

| Hạng mục | Common Lisp (2026) | Scheme / Racket (2026) | Clojure (2026) |
| :--- | :--- | :--- | :--- |
| Trình biên dịch / Runtime chuẩn | **SBCL 2.5+** (x86-64/ARM64 native), CCL, ECL | **Chez Scheme 10+** (nền tảng của Racket CS), Guile 3 | **Clojure 1.12+** trên **JDK 21 / 25 LTS** (Virtual Threads) |
| Build & Dependency Manager | **ASDF 3.3+**, **ocicl** (OCI registry) & **Qlot** (lockfile) dần thay thế Quicklisp đơn lẻ | `raco pkg` (Racket), Akku.scm / Snow-fort (R7RS) | **Clojure CLI (`deps.edn`)** + `tools.build` (thay dần Leiningen cũ); Babashka (`bb`) cho scripting |
| Static Analysis & Linting | SBCL compiler notes (`-Wall` cực khắt khe), `sblint`, `coalton` (tùy chọn kiểu tĩnh) | Typed Racket, DrRacket / `raco check-syntax` | **clj-kondo** (phân tích tĩnh tốc độ native GraalVM), **clojure-lsp**, **Malli** (data schema) |
| Kiểm thử (Testing) | FiveAM, Rove, Parachute | RackUnit, SRFI-64 | `clojure.test`, **Kaocha** test runner, `test.check` (property-based testing) |
| Trình soạn thảo & Giao thức REPL | Emacs SLY/SLIME, Alive (VS Code) qua Swank/Slynk | Racket Mode, Magic Racket | CIDER (Emacs), Calva (VS Code), Conjure (Neovim) qua **nREPL** |

```clojure
;; === deps.edn chuẩn Clojure 1.12+ (2026): Phụ thuộc Git, Maven & Alias ===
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

Điểm nhấn đáng chú ý trong quản lý dữ liệu và xác thực kiểu của Clojure giai đoạn 2024–2026 là sự chuyển dịch từ `clojure.spec` (vốn nặng về cú pháp macro và registry toàn cục) sang **Malli** — thư viện schema thuần dữ liệu (data-driven schema) cho phép tuần tự hóa quy tắc kiểm tra thành JSON Schema/OpenAPI, sinh dữ liệu kiểm thử ngẫu nhiên (generative testing) và biên dịch trình xác thực thành mã bytecode nhanh tương đương viết tay.

:::modern2026 Chuyển dịch Toolchain Họ Lisp 2024–2026: Từ `deps.edn`, `ocicl` đến `clj-kondo` và Clojure 1.12 | status=evolved
So với giai đoạn 2015–2020 (vốn thống trị bởi Leiningen ở Clojure và Quicklisp không có lockfile phiên bản ở Common Lisp), hệ sinh thái build 2026 đã thay đổi căn bản theo ba hướng:
1. **Clojure 1.12 (phát hành cuối 2024) & JDK 21/25**: Bổ sung cú pháp tương tác Java không phản xạ (Qualified Methods như `String/.toUpperCase` và `Long/parseLong` dùng trực tiếp làm giá trị hàm bậc nhất mà không cần bọc `#(...)`), cú pháp mảng nguyên thủy `long/1`, `byte/2`, và `add-libs` cho phép tải thư viện Maven trực tiếp vào REPL đang chạy mà không cần khởi động lại JVM.
2. **Phân tích tĩnh không cần REPL (`clj-kondo` + `clojure-lsp`)**: Trước đây, cộng đồng Lisp gần như chỉ kiểm tra lỗi cú pháp/arity khi nạp mã vào REPL sống. Hiện nay, `clj-kondo` (biên dịch native bằng GraalVM) phân tích toàn bộ dự án trong vài trăm mili-giây, bắt lỗi arity, biến thừa, dùng sai macro và cả reflection ngay trong CI lẫn IDE.
3. **Chuẩn hóa phụ thuộc cục bộ trong Common Lisp**: Quicklisp truyền thống sử dụng mô hình phân phối snapshot hàng tháng toàn cục, gây khó khăn cho CI tái lập. Năm 2025–2026, sự kết hợp giữa **Qlot** (môi trường cô lập có tệp `qlfile.lock`) và **ocicl** (phân phối thư viện Common Lisp qua OCI Container Registry với quản lý phụ thuộc theo từng dự án) đã giải quyết căn bản bài toán build tái lập cho SBCL.
:::
