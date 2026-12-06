# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để hiểu tại sao một vòng lặp `for` vô hướng trong R có thể chậm hơn 100 lần so với phép tính vector hóa tương đương, tại sao `1:1e9` chỉ tiêu tốn vài trăm byte RAM thay vì 4 GB, hoặc tại sao một phép sửa đổi nhỏ đôi khi làm tăng gấp đôi lượng bộ nhớ tiêu thụ của tiến trình, ta phải rời bỏ lớp cú pháp R và nhìn thẳng vào cấu trúc bộ nhớ C của trình thông dịch **GNU R**. Chương này giải phẫu bố cục cấp bit của `SEXPREC`, cơ chế đếm tham chiếu Copy-on-Modify, kiến trúc vector lười **ALTREP**, đường ống thực thi **Bytecode VM (`bcEval`)** và bộ thu gom rác phân thế hệ (Generational GC).

## 1. Cấu trúc C-level `SEXP` & Bố cục Header 64-bit (`SEXPREC` / `VECTOR_SEXPREC`)

Ở tầng C (`Rinternals.h`), mọi giá trị R — dù là số nguyên đơn `5L`, vector một tỷ phần tử, hàm closure, môi trường hay cây cú pháp biểu thức — đều được biểu diễn thống nhất bằng một con trỏ kiểu **`SEXP`** (`struct SEXPREC *`, viết tắt của *S-Expression Pointer*, kế thừa trực tiếp từ Lisp/Scheme).

Mọi đối tượng `SEXP` đều sống trên **heap** do R quản lý (không có value-type cấp phát trực tiếp trên C stack cho dữ liệu người dùng). Trên kiến trúc 64-bit hiện đại (R 4.x với `SWITCH_TO_REFCNT`), header chung `SEXPREC_HEADER` chiếm **32 byte**, bao gồm bitfield `sxpinfo_struct` (64-bit / 8 byte) và ba con trỏ 8 byte (`attrib`, `gengc_next_node`, `gengc_prev_node`).

Đối với các đối tượng **node** (không phải vector: `SYMSXP`, `LISTSXP`, `LANGSXP`, `CLOSXP`, `ENVSXP`, `PROMSXP`), phần payload là một `union` chứa 3 con trỏ (`car`, `cdr`, `tag` = 24 byte), nâng tổng kích thước một `SEXPREC` lên **56 byte**. Đối với **vector** (`INTSXP`, `REALSXP`, `LGLSXP`, `STRSXP`, `VECSXP`, `RAWSXP`), R sử dụng cấu trúc `VECTOR_SEXPREC` với 16 byte bổ sung cho `length` và `truelength` (kiểu `R_xlen_t` — số nguyên có dấu 64-bit hỗ trợ **Long Vectors** vượt ngưỡng $2^{31} - 1$ phần tử), nâng kích thước header lên **48 byte** ngay trước mảng dữ liệu liên tục:

```text
Bố cục VECTOR_SEXPREC trên kiến trúc 64-bit (R 4.4+, Header = 48 bytes)
+-----------------------------------------------------------------------+
| Offset 0..7   | sxpinfo_struct (64-bit bitfield):                     |
|               |  [type:5 | scalar:1 | obj:1 | alt:1 | gp:16 |         |
|               |   mark:1 | debug:1  | trace:1 | spare:1 |             |
|               |   gcgen:1 | gccls:3 | named/refcnt:16 | ...]          |
+---------------+-------------------------------------------------------+
| Offset 8..15  | SEXP attrib          -> Pairlist thuộc tính (class..) |
+---------------+-------------------------------------------------------+
| Offset 16..23 | SEXP gengc_next_node -> Liên kết đôi của Generational |
| Offset 24..31 | SEXP gengc_prev_node -> Garbage Collector (GC)        |
+---------------+-------------------------------------------------------+
| Offset 32..39 | R_xlen_t length      -> Độ dài thực tế (64-bit)       |
| Offset 40..47 | R_xlen_t truelength  -> Dung lượng cấp phát (cho :=)  |
+---------------+-------------------------------------------------------+
| Offset 48..   | Payload căn lề 8-byte (double[], int32_t[], SEXP[]..) |
+-----------------------------------------------------------------------+
```

Chi tiết bố cục payload của từng kiểu vector giải thích nhiều đặc tính hiệu năng quan trọng:
- **`LGLSXP` và `INTSXP`**: mỗi phần tử chiếm **4 byte (`int32_t`)**. Kiểu `logical` không dùng 1 bit hay 1 byte mà dùng nguyên 32-bit để chứa 3 trạng thái: `0` (`FALSE`), `1` (`TRUE`), và `INT_MIN = -2147483648` (`NA_LOGICAL`).
- **`REALSXP`**: mảng liên tục các số `double` IEEE 754 **8 byte**. Giá trị `NA_real_` được mã hóa bằng một mẫu bit quiet NaN đặc biệt có 32-bit thấp bằng `1954` (năm sinh Ross Ihaka).
- **`STRSXP` (Global String Pool)**: Vector chuỗi không nhúng trực tiếp ký tự vào mảng; payload là mảng các con trỏ 8-byte tới các đối tượng **`CHARSXP`**. Toàn bộ chuỗi trong tiến trình R được **intern hóa** trong một bảng băm toàn cục (`R_StringHash`). Do đó, một cột chứa 10 triệu chuỗi `"APAC"` lặp lại chỉ lưu một bản duy nhất của chuỗi `"APAC"` trong pool kèm $10^7 \times 8$ byte con trỏ (80 MB), và phép so sánh bằng chuỗi giảm xuống so sánh con trỏ 64-bit $O(1)$.
- **Phân tầng cấp phát bộ nhớ**: Các vector nhỏ ($\le 128$ byte) được lấy từ các node pool cố định (`R_NodesInUse` phân lớp kích thước 8, 16, 32, 48, 64, 128 byte) để giảm phân mảnh heap; các vector lớn hơn được cấp phát trực tiếp qua `malloc()` của hệ điều hành và giải phóng trả lại OS khi GC quét qua.

## 2. Copy-on-Modify Refcounting (`REFCNT`) & Khi nào Bộ nhớ Bị Nhân bản

Trước R 4.0, cơ chế Copy-on-Modify dựa vào trường `NAMED` chỉ rộng 2 bit với ba trạng thái (`0`: chưa gán tên, `1`: gắn 1 tên — sửa tại chỗ được, `2`: gắn $\ge 2$ tên — bắt buộc sao chép). Hạn chế chí mạng của `NAMED` là nó **chỉ tăng mà không bao giờ giảm**: một khi vector được truyền vào hàm khiến `NAMED` chạm mức `2`, ngay cả khi hàm kết thúc và chỉ còn đúng một biến giữ tham chiếu, mọi phép sửa đổi sau đó vẫn phải nhân bản toàn bộ vector.

Từ **R 4.0 trở đi**, R chuyển hẳn sang **Reference Counting thực sự (`REFCNT`)** với bộ đếm tham chiếu lưu trong `sxpinfo` (bão hòa ở `REFCNTMAX = 65535`). Bất cứ khi nào một binding bị xóa (`rm()`), ghi đè hoặc khung lời gọi hàm thoát ra, bộ đếm `REFCNT` tự động **giảm đi 1**. Khi thực hiện đột biến `x[i] <- val`, trình thông dịch kiểm tra macro `MAYBE_SHARED(x)` (`REFCNT(x) > 1`):
- Nếu `REFCNT(x) <= 1`: R **sửa đổi trực tiếp tại chỗ (in-place mutation)**, không cấp phát thêm bộ nhớ!
- Nếu `REFCNT(x) > 1`: R kích hoạt `shallow_duplicate()` hoặc `duplicate()` để tạo bản sao độc lập trước khi ghi.

Đáng chú ý đối với `list` và `data.frame`: khi sửa đổi một phần tử hoặc thêm một cột mới, R chỉ thực hiện **shallow copy** — sao chép mảng con trỏ 8-byte của danh sách chứ **không sao chép payload của các cột không thay đổi**. Tuy nhiên, sửa đổi **một dòng** của `data.frame` có $P$ cột sẽ chạm vào cả $P$ vector cột, buộc nhân bản toàn bộ $P$ cột nếu `REFCNT > 1`!

```r
# Quan sát trực tiếp địa chỉ bộ nhớ heap và sự kiện Copy-on-Modify
library(lobstr)

x <- runif(1e6)                # ~8 MB REALSXP, REFCNT = 1
addr_initial <- obj_addr(x)

# Khi REFCNT == 1 (chỉ chạy đúng ngoài môi trường có inspector giữ ref như RStudio Env pane):
x[1L] <- 42.0
identical(obj_addr(x), addr_initial)  # TRUE nếu không có tham chiếu ngoài!

# Tạo tham chiếu thứ hai -> REFCNT tăng lên 2
y <- x
tracemem(x)                    # Đăng ký hook in log mỗi khi R gọi duplicate()
y[1L] <- 99.0                  # In tracemem[0x... -> 0x...]: bản sao mới 8 MB được tạo
untracemem(x)

# Shallow copy trên list: chỉ đổi phần tử 1, phần tử 2 giữ nguyên địa chỉ bộ nhớ
lst1 <- list(a = 1:1000, b = runif(1000))
lst2 <- lst1
lst2[[1L]][1L] <- 999L
ref(lst1, lst2)                # Cho thấy lst1[[2]] và lst2[[2]] trỏ cùng 1 vùng nhớ!
```

## 3. ALTREP: Biểu diễn Vector Thay thế (Lazy, Compact & Memory-Mapped)

Ra mắt từ R 3.5 và mở rộng mạnh mẽ suốt R 4.x, **ALTREP (Alternative Representations)** là cuộc cách mạng lớn nhất về kiến trúc bộ nhớ của GNU R trong 20 năm qua. Khi bit `alt` trong `sxpinfo` được bật (`1`), phần payload của `VECTOR_SEXPREC` không chứa mảng dữ liệu thô mà chứa **hai con trỏ `SEXP` trạng thái nội bộ (`data1`, `data2`)** cùng một **con trỏ tới bảng phương thức ảo (vtable)** `R_altrep_class_t`.

Nhờ cơ chế dispatch qua vtable ở tầng C, một đối tượng ALTREP hành xử 100% giống một vector R tiêu chuẩn nhưng có thể cài đặt các chiến lược tối ưu hoàn toàn khác biệt:
- **Compact Sequences (`compact_intseq`, `compact_realseq`)**: Biểu thức `1:1e9` không cấp phát 4 GB RAM mà chỉ lưu bộ ba `(length = 1e9, start = 1, step = 1)` chiếm khoảng **680 byte**. Hàm `sum(1:1e9)` gọi trực tiếp phương thức `Altinteger_Sum` tính bằng công thức cấp số cộng $O(1)$ tức thì mà **không bao giờ hiện thực hóa (materialize)** mảng!
- **Wrapper Vectors (Metadata Cached)**: Gắn cờ `SORTED` hoặc `NO_NA` lên vector có sẵn để `anyNA(x)`, `is.unsorted(x)` hoặc tìm kiếm nhị phân chạy trong $O(1)$ thay vì quét $O(N)$.
- **Deferred String Conversion**: `as.character(1:1e7)` không tạo 10 triệu `CHARSXP` ngay lập tức mà chỉ chuyển đổi từng phần tử khi thực sự được truy xuất.
- **Memory-Mapped & Zero-Copy External Buffers**: Các gói như **`vroom`** (đọc CSV hàng GB trong 1 giây bằng cách chỉ lập chỉ mục byte offset trên tệp `mmap` rồi giải mã chuỗi lười qua ALTREP) hay **`arrow`** (ánh xạ trực tiếp buffer columnar của Apache Arrow sang vector R mà không copy dữ liệu).

:::concept Cạm bẫy "Materialization bất ngờ" khi dùng ALTREP
Điểm yếu duy nhất của ALTREP nằm ở lớp tương thích ngược với mã C cũ: nếu một hàm C (hoặc gói cũ chưa cập nhật) gọi trực tiếp macro `INTEGER(x)` hoặc `REAL(x)` để lấy con trỏ mảng C thô (`int*` / `double*`) thay vì dùng API mới `INTEGER_ELT(x, i)` hoặc `INTEGER_GET_REGION()`, runtime ALTREP buộc phải gọi `Dataptr()` — **hiện thực hóa toàn bộ vector vào RAM**. Một dòng lệnh vô hại gọi gói cũ trên vector `1:1e9` có thể ngay lập tức kích hoạt cấp phát 4 GB và làm OOM tiến trình.
:::

```r
# Kiểm chứng ALTREP compact sequence và sự kiện materialization
seq_big <- 1:1e9
lobstr::obj_size(seq_big)        # ~680 B (thay vì 4 GB!)
.Internal(inspect(seq_big))      # Hiển thị: compact_intseq (len=1000000000, ...)

# Phép toán có phương thức ALTREP chuyên biệt chạy O(1) không materialize
system.time(s <- sum(seq_big))   # ~0.000 giây (dùng công thức cấp số cộng trong C)

# Phép biến đổi tạo vector mới hoặc gọi hàm C đòi raw pointer sẽ materialize:
# x_mat <- seq_big + 0L          # CẢNH BÁO: cấp phát 4 GB RAM!
```

## 4. Pipeline Thực thi: AST (`LANGSXP`) → Bytecode Compiler (`bcEval`) & Generational GC

Trình thông dịch GNU R không chạy trực tiếp mã máy biên dịch trước (AOT) cũng không có trình biên dịch tracing JIT sinh mã x86-64/ARM64 (như V8 hay LuaJIT). Thay vào đó, đường ống thực thi gồm 3 tầng rõ rệt:

1. **Parser → AST dạng Pairlist (`LANGSXP`)**: Mã nguồn R được parser Bison phân tích thành danh sách liên kết đơn kiểu Lisp (`LANGSXP`), trong đó `CAR` là hàm cần gọi và `CDR` là danh sách đối số (mỗi nút có `TAG` chứa tên đối số nếu có).
2. **Bytecode Compiler (`compiler` package) & JIT Tier (`R_ENABLE_JIT = 3`)**: Mặc định từ R 3.4+, mọi hàm R (khi gọi lần thứ 2) và mọi vòng lặp cấp cao nhất đều được trình biên dịch bytecode biên dịch tự động sang tập lệnh bytecode dựa trên ngăn xếp (`BCODESXP`), rồi thực thi bởi vòng lặp **`bcEval()`** trong `src/main/eval.c` sử dụng kỹ thuật *threaded code* (computed `goto` trên GCC/Clang). Bytecode VM mang lại ba tối ưu hóa then chốt:
   - Giảm chi phí duyệt cây AST `LANGSXP` và giảm cấp phát `PROMSXP` cho các đối số hằng/biến đơn giản.
   - **Scalar Stack Fast-Path**: Chứa ngăn xếp kiểu tĩnh tạm thời (`R_bcstack_t`) lưu trực tiếp `double`/`int` chưa đóng hộp (unboxed) cho các phép toán scalar đơn giản như `i <- i + 1L` hoặc `a + b` bên trong vòng lặp, tránh cấp phát `SEXP` trung gian.
   - Tuy nhiên, mọi lời gọi hàm R không nguyên thủy, truy xuất phần tử phức tạp hoặc đối tượng có thuộc tính S3 vẫn phải quay lại đường dẫn tổng quát có boxing và tra cứu môi trường động — đó là lý do `bcEval` tăng tốc vòng lặp khoảng 2–5 lần so với tree-walking interpreter cũ nhưng vẫn cách xa mã máy C/Rust hàng chục lần.
3. **Generational Mark-and-Sweep Garbage Collector**: R sử dụng bộ thu gom rác **không di chuyển đối tượng (non-moving)** gồm **3 thế hệ (generation 0, 1, 2)** quản lý bằng danh sách liên kết đôi ngay trong `SEXPREC_HEADER` (`gengc_next_node`/`prev_node`). Các đối tượng mới sinh vào gen 0; sống sót sau 1 lần quét sẽ thăng cấp lên gen 1, rồi gen 2. Vì là non-moving GC (con trỏ C `SEXP` không bao giờ đổi địa chỉ), R không có bước nén bộ nhớ (compaction) nhưng đổi lại giữ được ABI cực đơn giản cho hàng chục nghìn gói C/C++. Một **write barrier** (`SET_VECTOR_ELT`, `SETCAR`) theo dõi mọi tham chiếu từ đối tượng thế hệ cũ trỏ sang thế hệ mới để bảo đảm quét minor GC ở gen 0 không bỏ sót đối tượng sống.

```c
/* Minh họa cách mã C tương tác an toàn với Generational GC và Protection Stack */
#include <R.h>
#include <Rinternals.h>

SEXP c_running_sum(SEXP x) {
  if (!isReal(x)) Rf_error("Đầu vào phải là vector double (REALSXP)");
  R_xlen_t n = XLENGTH(x);

  /* Mọi cấp phát R đều có thể kích hoạt GC -> BẮT BUỘC đưa vào R_PPStack bằng PROTECT */
  SEXP out = PROTECT(allocVector(REALSXP, n));
  const double *px = REAL_RO(x);   /* Truy cập chỉ đọc, thân thiện ALTREP hơn REAL() */
  double *pout = REAL(out);

  double acc = 0.0;
  for (R_xlen_t i = 0; i < n; ++i) {
    double v = px[i];
    if (ISNA(v)) {                 /* Kiểm tra bit-pattern NA_real_ chuẩn của R */
      pout[i] = NA_REAL;
    } else {
      acc += v;
      pout[i] = acc;
    }
  }
  UNPROTECT(1);                    /* Cân bằng ngăn xếp bảo vệ trước khi trả về */
  return out;
}
```

Cần lưu ý rằng các dự án thay thế runtime với JIT sinh mã máy như **FastR** (Oracle GraalVM/Truffle) hay **Renjin** (JVM) đều đã ngừng phát triển tích cực hoặc mất tương thích với hệ sinh thái C/C++ khổng lồ của CRAN. Trong thực tế 2026, chiến lược hiệu năng đúng đắn của R không phải chờ đợi một JIT mới, mà là tận dụng **ALTREP + Vectorization + FFI xuống C++/Rust** cùng mô hình song song đa tiến trình thế hệ mới — chủ đề trọng tâm của Chương 5.
