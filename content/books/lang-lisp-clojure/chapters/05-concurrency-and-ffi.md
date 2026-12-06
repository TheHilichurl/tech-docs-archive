# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Cách tiếp cận lập trình đồng thời trong họ Lisp chia thành hai trường phái rõ rệt: **Common Lisp và Scheme** cung cấp nguyên thủy luồng hệ điều hành/luồng xanh sát với mô hình bộ nhớ chia sẻ cổ điển (mutex, condition variable, message-passing mailbox), trong khi **Clojure** được Rich Hickey thiết kế lại từ đầu như một phòng thí nghiệm thực chiến cho mô hình **Tách biệt Danh tính và Giá trị (Identity vs Value)** — loại bỏ gần như hoàn toàn nhu cầu khóa thủ công (manual locking) trong mã ứng dụng.

## 1. Mô hình Thời gian Kỷ nguyên (Epochal Time) & 4 Kiểu Tham chiếu của Clojure

Trong lập trình hướng đối tượng truyền thống, một đối tượng vừa là *danh tính* vừa là *giá trị* — việc thay đổi trường dữ liệu tại chỗ buộc mọi luồng đọc lẫn ghi phải giữ khóa để tránh thấy trạng thái nửa vời (torn read). Clojure tách rạch ròi hai khái niệm này:
- **Value (Giá trị)**: Một cấu trúc dữ liệu bất biến (Map, Vector, Set). Mọi luồng đọc tự do mà **không bao giờ cần khóa**.
- **Identity (Danh tính)**: Một vỏ tham chiếu có kiểm soát trỏ tới chuỗi các giá trị bất biến theo thời gian. Việc thay đổi trạng thái là áp dụng một hàm thuần `(f old-val args...)` để chuyển con trỏ sang giá trị bất biến mới một cách nguyên tử.

Clojure cung cấp đúng 4 kiểu tham chiếu cho 4 trục yêu cầu khác nhau (Đồng bộ vs Bất đồng bộ; Phối hợp nhiều ô vs Độc lập từng ô):

| Kiểu Tham chiếu | Phạm vi Phối hợp | Đồng bộ / Bất đồng bộ | Cơ chế Nội tại trên JVM | Ứng dụng Điển hình |
| :--- | :--- | :--- | :--- | :--- |
| **`Atom`** (`atom`, `swap!`) | Độc lập (1 ô) | Đồng bộ | Vòng lặp **Lock-free CAS** (`AtomicReference.compareAndSet`) | Bộ đếm, cache nội bộ, trạng thái UI/session đơn lẻ |
| **`Ref` + STM** (`ref`, `dosync`, `alter`) | Phối hợp (N ô) | Đồng bộ | **MVCC Software Transactional Memory** (ACID trong bộ nhớ, không có D) | Chuyển khoản đa tài khoản, bảng trạng thái nhiều thực thể ràng buộc |
| **`Agent`** (`agent`, `send`, `send-off`) | Độc lập (1 ô) | Bất đồng bộ | Hàng đợi FIFO gắn **Thread Pool** (tương tự Actor tuần tự hóa hành động) | Ghi log/telemetry bất đồng bộ, I/O không chặn luồng chính |
| **`Var`** (`def ^:dynamic`, `binding`) | Theo luồng | Cục bộ luồng | **Thread-local Stack** (`ThreadLocal<Frame>`) | Ngữ cảnh request, kết nối DB hiện hành, cấu hình test |

### Lưu ý kỹ thuật cốt lõi khi vận hành `Atom` và `Ref` (STM)
- **`swap!` có thể chạy lại nhiều lần**: Vì `Atom` sử dụng vòng lặp Compare-And-Swap không khóa, nếu luồng B cập nhật giá trị giữa lúc luồng A đang tính `(f old-val)`, lệnh `compareAndSet` của luồng A thất bại và tự động gọi lại `f` với giá trị mới nhất. Do đó, hàm truyền vào `swap!` **tuyệt đối phải thuần hàm (không có side-effect)** như ghi DB hay gọi HTTP!
- **MVCC STM trong `dosync`**: Các giao dịch `dosync` cung cấp mức cô lập **Snapshot Isolation** bằng lịch sử đa phiên bản (MVCC): các luồng đọc (`@ref`) không bao giờ bị chặn bởi luồng ghi. Nếu hai giao dịch ghi xung đột cùng một `Ref`, thuật toán *barging* của STM sẽ hủy bỏ (retry) giao dịch trẻ hơn. Dùng `commute` thay cho `alter` khi phép toán có tính giao hoán (như cộng dồn bộ đếm) để giảm tỷ lệ xung đột retry, và dùng `ensure` để ngăn lỗi *write skew* (đọc giá trị phụ thuộc mà không ghi).

```clojure
;; === Clojure: Atom CAS, STM MVCC (dosync) & Agent tích hợp trong cùng giao dịch ===
(def ledger-a (ref {:balance 1000 :tx-count 0}))
(def ledger-b (ref {:balance  500 :tx-count 0}))
(def audit-log (agent []))

(defn transfer! [from-ref to-ref amount]
  (dosync
    (let [src @from-ref]
      (when (< (:balance src) amount)
        (throw (ex-info "Insufficient funds" {:available (:balance src)})))
      ;; Cập nhật nguyên tử cả hai Ref trong cùng giao dịch MVCC:
      (alter from-ref #(-> % (update :balance - amount) (update :tx-count inc)))
      (alter to-ref   #(-> % (update :balance + amount) (update :tx-count inc)))
      ;; Hành động gửi tới Agent được STM giữ lại (buffered) và CHỈ thực thi
      ;; đúng 1 lần nếu toàn bộ giao dịch dosync commit thành công!
      (send-off audit-log conj {:ts (System/currentTimeMillis) :amount amount}))))
```

## 2. `core.async` (CSP State Machine) vs JDK 21/25 Virtual Threads

Trong thập kỷ qua, thư viện **`clojure.core.async`** (dựa trên mô hình CSP của Tony Hoare tương tự goroutine/channel của Go) là công cụ chủ lực để xử lý hàng chục nghìn tác vụ I/O đồng thời trên số ít luồng OS. Đằng sau cú pháp gọn gàng của khối `(go ...)`, macro `go` thực chất là một trình biên dịch nhỏ thực hiện **Inversion of Control (IOC)**: nó phân tích AST bên trong thân khối `go`, cắt mã tại mọi điểm giao tiếp kênh parking (`<!`, `>!`), và biến toàn bộ hàm thành một **máy trạng thái hữu hạn (finite state machine)** phân bổ trên heap được lịch biểu trên một fixed thread pool (mặc định 8 luồng).

Tuy nhiên, `core.async` có hai điểm yếu kiến trúc: (1) ranh giới biến đổi của macro `go` không xuyên qua lời gọi hàm thông thường (gọi hàm con bên trong `go` không thể dùng `<!` — bài toán "function coloring"), và (2) stack trace khi lỗi bị cắt đứt khỏi ngữ cảnh gọi ban đầu.

Sự ra mắt của **Virtual Threads (Project Loom — JEP 444)** trong JDK 21 và cải tiến tháo gỡ đồng bộ (JEP 491 trên JDK 24/25) đã thay đổi cục diện năm 2026: lập trình viên Clojure có thể chạy hàng trăm nghìn tác vụ I/O chặn trực tiếp bằng mã đồng bộ bình thường trên Virtual Threads mà không cần biến đổi state machine hay đổi màu hàm, trong khi vẫn giữ lại `core.async` cho các bài toán điều phối luồng dữ liệu phức tạp (backpressure, `alts!`, pipeline transducer trên kênh).

```clojure
;; === Clojure trên JDK 21/25: Virtual Threads + Structured Parallelism ===
(import '[java.util.concurrent Executors ExecutorService Callable])

(defn fetch-all-virtual
  "Thực thi song song hàng nghìn tác vụ I/O trên JVM Virtual Threads không tốn OS thread."
  [urls fetch-fn]
  (with-open [^ExecutorService exec (Executors/newVirtualThreadPerTaskExecutor)]
    (let [tasks (mapv (fn [u]
                        (.submit exec ^Callable #(fetch-fn u)))
                      urls)]
      (mapv #(.get ^java.util.concurrent.Future %) tasks))))
```

> **Lưu ý về Virtual Thread Pinning**: Trên JDK 21, lệnh `(locking obj ...)` của Clojure (biên dịch thành `monitorenter` / `synchronized` của JVM) sẽ ghim (pin) Virtual Thread vào Carrier OS Thread nếu bên trong thực hiện I/O chặn. Ở mã Clojure hiệu năng cao chạy JDK 21, cần thay `locking` bằng `java.util.concurrent.locks.ReentrantLock`; từ JDK 24/25 (JEP 491), hiện tượng pinning với `synchronized` đã được JVM khắc phục tận gốc ở tầng runtime.

Trong **Common Lisp** (SBCL), lập trình đa luồng sử dụng thư viện chuẩn thực tế **`bordeaux-threads`** (bọc luồng POSIX `pthread` / Win32 thread thực của OS với mutex và condition variable) kết hợp **`lparallel`** (work-stealing thread pool cung cấp `pmap`, `future`, `promise` và `channel`). Trong **Racket / Chez Scheme**, runtime hỗ trợ song song ở hai tầng: *Green Threads* (luồng nhẹ hợp tác trong một nhân OS) và **Places** (các thực thể VM cô lập có heap riêng giao tiếp qua kênh truyền thông điệp — khai thác đa nhân thực sự mà không bị nút cổ chai khóa GC toàn cục).

## 3. Giao tiếp Native (FFI) với Thư viện C (`.so` / `.dll`)

Khả năng gọi trực tiếp vào hệ sinh thái thư viện C/C++/Rust (BLAS, SQLite, OpenSSL, CUDA, Zstd) mà không tốn chi phí biên dịch tầng keo (glue code) là yêu cầu sống còn cho các hệ thống hiệu năng cao.

### Common Lisp: CFFI & SBCL `sb-alien`
Nhờ biên dịch thẳng ra mã máy gốc theo chuẩn C ABI (System V AMD64 / Windows x64), SBCL có tầng FFI trực tiếp cực nhẹ (`sb-alien`). Thư viện chuẩn cộng đồng **CFFI** cung cấp lớp trừu tượng khả chuyển qua mọi trình biên dịch CL (SBCL, CCL, ECL), cho phép nạp động `.so`/`.dll` lúc chạy và phát sinh lệnh `CALL` trực tiếp tới địa chỉ hàm C với chi phí gần như bằng không:

```lisp
;;; === Common Lisp (CFFI): Gọi trực tiếp thư viện C chuẩn (libm / libzstd) ===
(defpackage :native-demo
  (:use :cl :cffi))
(in-package :native-demo)

(define-foreign-library libm
  (:unix (:or "libm.so.6" "libm.dylib"))
  (:windows "msvcrt.dll")
  (t (:default "libm")))

(use-foreign-library libm)

;; Khai báo chữ ký C ABI: double hypot(double x, double y);
(defcfun ("hypot" c-hypot) :double
  (x :double)
  (y :double))

;; Quản lý vùng nhớ heap C an toàn với with-foreign-object (tự giải phóng kiểu RAII)
(defun compute-norm (x y)
  (with-foreign-object (buf :double 2)
    (setf (mem-aref buf :double 0) (coerce x 'double-float)
          (mem-aref buf :double 1) (coerce y 'double-float))
    (c-hypot (mem-aref buf :double 0) (mem-aref buf :double 1))))
```

### Clojure (2026): Java FFM API (Project Panama — JEP 454) thay thế JNI/JNA
Trước đây, gọi mã C từ Clojure buộc phải chọn giữa **JNI** (nhanh nhưng phải viết mã C cầu nối và biên dịch cho từng hệ điều hành) hoặc **JNA** (dễ viết nhưng chậm do cơ chế reflection và chuyển đổi kiểu trung gian). Từ **JDK 22+ (ổn định trong JDK 25 LTS 2026)**, **Foreign Function & Memory API (FFM)** tích hợp thẳng vào JVM và được HotSpot JIT nội tuyến hóa (intrinsics) trực tiếp: không cần tệp C, không rò rỉ bộ nhớ nhờ `Arena` có vòng đời xác định (deterministic off-heap deallocation), và đạt tốc độ tiệm cận mã native. Cộng đồng Clojure có thể gọi trực tiếp FFM API qua interop Clojure 1.12 hoặc qua wrapper khai báo **`coffi`**:

```clojure
;; === Clojure 1.12 + JDK 22/25 FFM API (Project Panama): Gọi thẳng C ABI không cần JNI ===
(import '[java.lang.foreign Arena FunctionDescriptor Linker MemorySegment ValueLayout])

(def ^:private native-linker (Linker/nativeLinker))
(def ^:private stdlib-lookup (.defaultLookup native-linker))

;; Tra cứu hàm C `strlen(const char *s) -> size_t` từ thư viện chuẩn hệ điều hành
(def ^:private strlen-handle
  (let [sym  (.orElseThrow (.find stdlib-lookup "strlen"))
        desc (FunctionDescriptor/of ValueLayout/JAVA_LONG
                                    (into-array java.lang.foreign.MemoryLayout
                                                [ValueLayout/ADDRESS]))]
    (.downcallHandle native-linker sym desc (make-array java.lang.foreign.Linker$Option 0))))

(defn native-strlen ^long [^String s]
  ;; Arena/ofConfined cấp phát off-heap và tự động giải phóng ngay khi thoát with-open
  (with-open [arena (Arena/ofConfined)]
    (let [^MemorySegment c-str (.allocateFrom arena s)]
      (long (.invokeExact strlen-handle c-str)))))
```

:::concept Tại sao Clojure STM không cho phép Side-effect (I/O) nhưng lại tích hợp được với `Agent`?
Trong cơ chế **Software Transactional Memory (`dosync`)**, nếu xảy ra tranh chấp ghi (write conflict) trên cùng một `Ref`, runtime sẽ hủy toàn bộ trạng thái bản nháp của giao dịch và **thực thi lại thân `dosync` từ đầu** (có thể nhiều lần). Nếu bên trong `dosync` chứa thao tác ghi tệp, gửi email hay gọi API thanh toán, thao tác đó sẽ bị lặp lại ngoài ý muốn gây sai lệch dữ liệu nghiêm trọng.

Giải pháp kiến trúc cực kỳ tinh tế của Clojure là biến **`Agent` thành thực thể nhận biết giao dịch (transaction-aware)**: mọi lệnh `(send agent f)` hoặc `(send-off agent f)` gọi bên trong khối `dosync` **không được đưa vào hàng đợi thực thi ngay lập tức**. Thay vào đó, STM giữ chúng trong một danh sách chờ gắn với giao dịch hiện tại (`LockingTransaction.actions`). Nếu giao dịch bị hủy và chạy lại, danh sách chờ bị vứt bỏ sạch sẽ; chỉ đúng tại khoảnh khắc giao dịch **commit thành công nguyên tử**, STM mới đồng loạt phát (dispatch) các hành động đó vào hàng đợi Agent để thực thi bất đồng bộ — đảm bảo ngữ nghĩa *chính xác một lần (exactly-once)* cho hiệu ứng phụ gắn liền với chuyển trạng thái bộ nhớ!
:::
