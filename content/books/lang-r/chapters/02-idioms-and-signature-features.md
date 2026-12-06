# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Điều khiến R tồn tại bền bỉ suốt hơn ba thập kỷ trong thống kê, tin sinh học và khoa học dữ liệu không nằm ở cú pháp vòng lặp hay câu lệnh điều kiện — vốn khá khiêm tốn — mà ở bốn hệ thống kiến trúc độc bản ít ngôn ngữ nào kết hợp đồng thời: **tính toán vector hóa cột bậc nhất**, **bốn hệ thống OOP cùng tồn tại (S3, S4, R6 và S7)**, **đánh giá phi tiêu chuẩn (Non-Standard Evaluation — NSE)** dựa trên lazy promise, và **ngữ nghĩa tham chiếu tại chỗ (in-place reference semantics)** của `data.table`. Chương này mổ xẻ sâu từng idiom và sự đối lập triết lý giữa chúng.

## 1. Vectorized Columnar Algebra & Hàm Bậc Cao (Functional Idioms)

Trong R, idiom hiệu năng số một là **đẩy vòng lặp xuống tầng C/Fortran** thông qua các hàm nguyên thủy đã vector hóa thay vì lặp trên từng phần tử ở tầng R. Mọi phép toán số học (`+`, `*`, `log`, `pmax`), đại số tuyến tính (`%*%`, `crossprod`, `solve`), hàm tích lũy (`cumsum`, `rowSums`, `colMeans`) và chỉ số mảng đa chiều đều thực thi trên các buffer liên tục trong C.

Khi cần duyệt qua cấu trúc dị kiểu như `list`, R chuẩn hóa họ hàm bậc cao (`lapply`, `vapply`, `Map`, `Reduce`, `Filter`). Một quy tắc kỹ thuật bắt buộc trong mã production là **luôn ưu tiên `vapply()` thay cho `sapply()`**: `sapply()` tự suy đoán kiểu trả về và có thể bất ngờ trả về `list` thay vì vector nguyên tử khi đầu vào rỗng hoặc không đồng nhất độ dài, trong khi `vapply(x, fun, FUN.VALUE = numeric(1))` ép hợp đồng kiểu tĩnh lúc runtime và ném lỗi ngay khi sai lệch.

```r
# Vectorized matrix/columnar algebra vs họ hàm bậc cao an toàn kiểu
X <- matrix(rnorm(1000L * 5L), nrow = 1000L, ncol = 5L)
w <- c(0.1, 0.2, 0.3, 0.25, 0.15)

# Tích vô hướng theo dòng bằng BLAS thay vì apply(X, 1, ...)
scores <- as.vector(X %*% w)

# Chuẩn hóa từng cột bằng ma trận hóa và vector recycling theo chiều cột
col_mu <- colMeans(X)
col_sd <- sqrt(colSums((X - rep(col_mu, each = nrow(X)))^2) / (nrow(X) - 1L))
Z <- sweep(X, MARGIN = 2L, STATS = col_mu, FUN = "-") |>
  sweep(MARGIN = 2L, STATS = col_sd, FUN = "/")

# Dùng vapply() khóa cứng kiểu trả về thay vì sapply()
models <- list(m1 = c(1.2, 2.5, 3.1), m2 = c(0.8, 0.9), m3 = numeric(0))
means <- vapply(models, \(v) if (length(v)) mean(v) else NA_real_, FUN.VALUE = numeric(1))
```

## 2. Hệ thống OOP Đa tầng: S3, S4, R6 và Chuẩn kế nhiệm S7

Khác với Java hay C++ khóa chặt một mô hình lớp-đối tượng duy nhất, R sở hữu tới bốn hệ thống lập trình hướng đối tượng phục vụ hai triết lý trái ngược: **Functional OOP** (phương thức thuộc về hàm tổng quát *generic*, dữ liệu bất biến theo Copy-on-Modify) và **Encapsulated OOP** (phương thức đóng gói bên trong đối tượng, đột biến tại chỗ).

1. **S3 (Simple/Informal Functional OOP)**: Xương sống của `base`, `stats` và toàn bộ `tidyverse`. Một đối tượng S3 chỉ là bất kỳ cấu trúc R nào được gắn thuộc tính `class = c("subclass", "baseclass")`. Hàm generic gọi `UseMethod("generic")`, runtime tra cứu hàm tên `generic.subclass`, kế tiếp `generic.baseclass`, cuối cùng `generic.default`. `NextMethod()` ủy quyền lên lớp cha. S3 cực nhẹ và linh hoạt nhưng **không có kiểm chứng lược đồ (schema validation)** và chỉ hỗ trợ **single dispatch** (điều phối theo đối số đầu tiên).
2. **S4 (Formal Functional OOP)**: Trụ cột của hệ sinh thái tin sinh học **Bioconductor** (như `SummarizedExperiment`, `GRanges`). Định nghĩa hình thức qua `setClass()` với các **slot** kiểm kiểu nghiêm ngặt (truy xuất qua `@`), hàm `validity`, `setGeneric()` và `setMethod()`. Điểm mạnh chí mạng của S4 là **multiple dispatch** — chọn phương thức dựa trên tổ hợp kiểu của nhiều đối số cùng lúc (ví dụ phép nhân giữa `dgCMatrix` thưa và `dgeMatrix` đặc). Nhược điểm là cú pháp rườm rà và chi phí tra cứu dispatch cao hơn S3.
3. **R6 (Encapsulated Mutable OOP)**: Xây dựng trên `environment` thay vì `list`, mang lại **reference semantics** thực sự (`obj$mutate()` sửa trực tiếp trạng thái không sao chép), phân quyền `public`/`private`, kế thừa đơn và finalizer dọn dẹp tài nguyên (như kết nối CSDL, socket, handle file). Dùng rộng rãi trong `shiny`, `torch`, `mlr3`, `arrow`.
4. **S7 (R Consortium 2023–2026)**: Dự án chính thức của R Consortium (hợp tác giữa R Core, Posit, Bioconductor) nhằm **hợp nhất ưu điểm của S3 và S4**. S7 cung cấp định nghĩa lớp hình thức với `new_class()`, thuộc tính kiểm kiểu kèm getter/setter động (`new_property()`), validator tự động, tương thích ngược hoàn toàn với S3 (`inherits()`, `UseMethod()`), và hỗ trợ **multiple dispatch** qua `new_generic()` + `method(gen, list(ClassA, ClassB)) <- ...` mà không mang gánh nặng phức tạp của S4.

```r
# So sánh S3 chuẩn với S7 (chuẩn OOP hợp nhất 2024–2026) và R6 mutable
# --- 1. S3 tối giản với constructor + validator ---
new_portfolio <- function(weights, symbols) {
  structure(list(weights = weights, symbols = symbols), class = "portfolio")
}
validate_portfolio <- function(x) {
  stopifnot(is.numeric(x$weights), abs(sum(x$weights) - 1) < 1e-8,
            length(x$weights) == length(x$symbols))
  x
}
rebalance <- function(x, ...) UseMethod("rebalance")
rebalance.portfolio <- function(x, target, ...) {
  validate_portfolio(new_portfolio(target, x$symbols))
}

# --- 2. S7: Formal properties, validator và multiple dispatch ---
library(S7)
Range <- new_class("Range",
  properties = list(
    start = class_double,
    end   = class_double,
    width = new_property(getter = \(self) self@end - self@start)
  ),
  validator = \(self) {
    if (length(self@start) != 1L || length(self@end) != 1L) "start/end phải là scalar"
    else if (self@end < self@start) "end phải >= start"
  }
)
overlap <- new_generic("overlap", c("x", "y"))
method(overlap, list(Range, Range)) <- function(x, y) {
  max(0, min(x@end, y@end) - max(x@start, y@start))
}

# --- 3. R6: Reference semantics cho stateful resource ---
library(R6)
RingBuffer <- R6Class("RingBuffer",
  private = list(.buf = NULL, .cap = 0L, .idx = 0L),
  public = list(
    initialize = function(cap) { private$.cap <- as.integer(cap); private$.buf <- numeric(cap) },
    push = function(val) {
      private$.idx <- (private$.idx %% private$.cap) + 1L
      private$.buf[private$.idx] <- val
      invisible(self)
    },
    snapshot = function() private$.buf
  )
)
```

## 3. Non-Standard Evaluation (NSE): Promises, Quosures & Tidy Evaluation

Không có tính năng nào định hình trải nghiệm viết DSL phân tích dữ liệu trong R mạnh mẽ bằng **Non-Standard Evaluation (NSE)** — khả năng hàm **bắt lấy cây cú pháp trừu tượng (AST)** của biểu thức truyền vào thay vì chỉ nhận giá trị đã tính. Chính nhờ NSE mà người dùng viết được `lm(mpg ~ wt + hp, data = mtcars)` hay `subset(df, score > 90)` mà không phải bọc tên cột trong chuỗi.

Cơ chế kỹ thuật phía sau nằm ở cấu trúc **Lazy Promise (`PROMSXP`)**: khi bạn gọi `f(a + b)`, trình thông dịch chưa tính `a + b`; nó tạo một promise chứa `(expr = quote(a + b), env = caller_env, value = R_UnboundValue)`. Trong base R, hàm `substitute(x)` đọc thẳng trường `expr` của promise trước khi nó bị đánh giá, rồi dùng `eval(expr, envir = data, enclos = parent.frame())` để định giá biểu thức bên trong không gian tên của một `data.frame` trước khi rơi về môi trường gọi.

Tuy nhiên, `substitute()` của base R gặp **bẫy vệ sinh từ vựng (hygiene / scoping bug)** nghiêm trọng khi lồng nhiều lớp hàm wrapper: `substitute()` chỉ lưu mỗi biểu thức mà đánh mất môi trường gốc nơi biểu thức được viết. Hệ sinh thái **Tidyverse (`rlang`)** giải quyết triệt để vấn đề này bằng **Quosure** — một cấu trúc kết hợp `(expression + lexical environment)` tương tự một closure không tham số — cùng bộ quy ước **Tidy Evaluation**:

- **Data-masking**: đưa các cột của `data.frame` lên che phủ môi trường từ vựng. Để tránh nhập nhằng giữa tên cột và biến ngoài, `rlang` cung cấp hai đại từ tường minh `.data[[col]]` và `.env[[var]]`.
- **Embrace operator `{{ var }}` (tunneling)**: cú pháp rút gọn của `!!enquo(var)` giúp truyền biểu thức cột xuyên qua nhiều tầng hàm wrapper mà vẫn giữ nguyên ngữ cảnh lexical ban đầu.
- **Name injection (`"{col}_mean" := ...`)**: toán tử `:=` trong `dplyr`/`rlang` cho phép đặt tên cột động bằng chuỗi glue bên vế trái.

:::concept Tại sao NSE của R khác Macro biên dịch (Rust/Lisp)?
Macro trong Rust (`macro_rules!`, proc-macro) hay Common Lisp mở rộng AST hoàn toàn tại **thời điểm biên dịch (compile-time)** và biến mất khỏi mã máy. Ngược lại, NSE của R diễn ra hoàn toàn tại **thời điểm chạy (runtime)** dựa trên cơ chế lazy promise: mọi lời gọi hàm R bình thường đều có thể trở thành một "fexpr" bắt AST của đối số mà không cần cú pháp đánh dấu macro ở phía người gọi. Đánh đổi của quyền năng này là trình biên dịch bytecode và công cụ phân tích tĩnh gần như mù tịt trước biểu thức truyền vào hàm NSE — tên biến chưa khai báo trong `dplyr::filter(df, price > threshold)` không thể kiểm tra tĩnh chắc chắn là lỗi hay là tên cột của `df` tại runtime.
:::

```r
# NSE từ Base R (substitute/eval) đến Tidy Evaluation (rlang embrace & pronouns)
# --- 1. Base R NSE tối giản (dễ gãy khi lồng wrapper nếu không quản lý env) ---
filter_base <- function(df, cond_expr) {
  expr <- substitute(cond_expr)
  mask <- eval(expr, envir = df, enclos = parent.frame())
  df[!is.na(mask) & mask, , drop = FALSE]
}

# --- 2. Production Tidy Evaluation với {{ }}, .data/.env pronouns và := ---
library(dplyr)
library(rlang)

summarize_metric <- function(df, group_col, value_col, cutoff = 0) {
  # `cutoff` nằm ở .env, còn `value_col` được tunnel qua {{ }} giữ nguyên quosure
  df |>
    filter({{ value_col }} > .env$cutoff) |>
    group_by({{ group_col }}) |>
    summarise(
      "{{value_col}}_mean" := mean({{ value_col }}, na.rm = TRUE),
      "{{value_col}}_p95"  := quantile({{ value_col }}, 0.95, na.rm = TRUE),
      n_obs = n(),
      .groups = "drop"
    )
}

# Truyền tên cột động dạng chuỗi an toàn qua .data[[name]]
select_by_name <- function(df, col_name, threshold) {
  df |> filter(.data[[col_name]] >= .env$threshold)
}
```

## 4. `data.table` In-Place Reference Semantics (`:=`) vs Copy-on-Modify

Nếu `tidyverse` tối ưu cho tính biểu đạt hàm thuần khiết và an toàn bất biến, thì **`data.table`** là thái cực đối lập được thiết kế cho **thông lượng dữ liệu lớn (10–100+ GB trong RAM)** bằng cách **phá vỡ có kiểm soát mô hình Copy-on-Modify** của R ngay ở tầng C.

Toàn bộ API `data.table` xoay quanh cú pháp truy vấn nhất quán `DT[i, j, by]` (tương đương SQL `WHERE i`, `SELECT/UPDATE j`, `GROUP BY by`), nhưng điểm đột phá kiến trúc nằm ở ba cơ chế nội bộ:

1. **Cấp phát dư con trỏ cột (Over-allocation of column pointer slots)**: Khi tạo một `data.table`, thay vì cấp phát vừa khít $k$ khe con trỏ trong `VECSXP`, `data.table` cấp phát sẵn `truelength` lớn hơn (mặc định 1024 khe). Nhờ vậy, toán tử cập nhật tại chỗ **`DT[, new_col := expr]`** chèn hoặc ghi đè trực tiếp cột mới vào bảng mà **không sao chép toàn bộ các cột hiện có** — chi phí bộ nhớ chỉ bằng đúng cột mới tạo, giảm từ $O(N \cdot P)$ xuống $O(N)$ hoặc $O(1)$ cho sửa đổi lát cắt.
2. **Sắp xếp Radix & Binary Search Index (`setkey`, `setindex`)**: `setkey(DT, id, ts)` sắp xếp toàn bộ bảng tại chỗ bằng thuật toán radix sort $O(N)$ đa luồng OpenMP trong C, cho phép phép join `DT1[DT2, on = ...]` và lọc theo khóa chạy ở độ phức tạp $O(\log N)$ thay vì quét tuyến tính $O(N)$.
3. **Tối ưu hóa GForce**: Trước khi thực thi biểu thức `j` theo từng nhóm `by`, bộ phân tích nội bộ của `data.table` nhận diện các hàm phổ biến (`sum`, `mean`, `sd`, `min`, `max`, `.N`) và chuyển hướng sang vòng lặp C đa luồng (GForce), bỏ qua hoàn toàn chi phí triệu hồi trình thông dịch R cho từng nhóm — nhanh hơn 20–100 lần khi số lượng nhóm lên tới hàng triệu.

```r
library(data.table)

# Tạo data.table 5 triệu dòng và thao tác in-place không sao chép bảng
n <- 5e6L
DT <- data.table(
  acct_id = sample.int(200000L, n, replace = TRUE),
  ts      = sample.int(86400L, n, replace = TRUE),
  amount  = rgamma(n, shape = 2, scale = 50),
  region  = sample(c("APAC", "EMEA", "NA"), n, replace = TRUE)
)

# 1. Cập nhật cột tại chỗ bằng `:=` (không nhân bản các cột còn lại)
DT[, `:=`(
  log_amt = log1p(amount),
  is_high = amount > 250
)]

# 2. Cập nhật con lát cắt tại chỗ (sub-assignment in-place, zero full-column copy)
DT[region == "APAC" & is_high == TRUE, amount := amount * 1.05]

# 3. GForce C-level aggregation + chaining cực cô đọng
agg <- DT[amount > 10, .(
  total_amt = sum(amount),
  avg_log   = mean(log_amt),
  tx_count  = .N
), by = .(region, acct_id)][order(-total_amt)]

# 4. Vòng lặp đột biến nhiều cột zero-overhead bằng set()
for (col in c("amount", "log_amt")) {
  set(DT, i = which(is.na(DT[[col]])), j = col, value = 0.0)
}
```

Cần lưu ý hệ quả của ngữ nghĩa tham chiếu: viết `DT2 <- DT` không tạo bản sao; gọi `DT2[, x := 1]` sẽ sửa đổi cả `DT`! Lập trình viên phải tường minh gọi `DT2 <- copy(DT)` bất cứ khi nào cần cách ly dữ liệu. Trong hệ sinh thái R 2026, sự tồn tại song song giữa **`dplyr` + `dtplyr` / `duckplyr` / `arrow`** (viết cú pháp Tidyverse nhưng biên dịch sang `data.table` hoặc DuckDB C++ engine) và **`data.table` thuần** cho phép kỹ sư lựa chọn chính xác giữa an toàn bất biến và hiệu năng sát kim loại tùy theo quy mô bài toán.
