# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

R không phải ngôn ngữ mệnh lệnh đa dụng có thêm thư viện toán học; nó là một ngôn ngữ hàm (functional language) dẫn xuất từ Scheme và S, nơi **mọi giá trị đều là vector**, **mọi thao tác đều là lời gọi hàm**, và ngữ nghĩa **sao chép khi sửa đổi (Copy-on-Modify)** định hình toàn bộ tư duy lập trình. Khác với C, Rust hay Go phân biệt rạch ròi giữa giá trị vô hướng (scalar) và mảng (array), trình thông dịch R hoàn toàn không có kiểu scalar nguyên thủy: hằng số `5L` là một vector số nguyên độ dài 1, chuỗi `"hello"` là một vector ký tự độ dài 1. Chương này giải phẫu trực tiếp hệ cú pháp cốt lõi của R 4.4+ ở mật độ kỹ thuật cao, tập trung vào ngữ nghĩa binding, hệ kiểu nguyên tử, đánh chỉ số vector hóa, cấu trúc dữ liệu, luồng điều khiển và bao đóng hàm (closure).

## 1. Biến, Binding & Ngữ nghĩa Bất biến Giá trị (Value Semantics)

Trong R, phép gán không "đổ dữ liệu vào ô nhớ của biến" mà tạo ra một **liên kết (binding)** từ tên biểu tượng (`SYMSXP`) trong một môi trường (`ENVSXP`) tới một đối tượng giá trị trên heap (`SEXP`). Sự khác biệt giữa ba toán tử gán `<-`, `=` và `<<-` mang ý nghĩa thực thi cụ thể:

- `<-` là toán tử gán chuẩn trong môi trường hiện tại (current evaluation frame), có độ ưu tiên cao hơn `=` và hoạt động nhất quán ở mọi vị trí biểu thức.
- `=` đóng hai vai trò: truyền tham số có tên trong lời gọi hàm (`mean(x, na.rm = TRUE)`) và gán cấp cao nhất (top-level assignment). Viết `f(x = 1)` truyền đối số `x`, trong khi `f(x <- 1)` vừa tạo biến `x` trong môi trường gọi vừa truyền giá trị `1` vào tham số vị trí đầu tiên.
- `<<-` (super-assignment) không bao giờ gán trực tiếp vào khung hiện tại mà duyệt ngược chuỗi môi trường cha (lexical parent environments) để cập nhật binding đầu tiên khớp tên; nếu không tìm thấy, nó tạo biến toàn cục trong `.GlobalEnv`. Đây là nền tảng cho mutable state trong closure nhưng dễ gây rò rỉ trạng thái nếu dùng sai.

R duy trì ảo giác bất biến thông qua **Copy-on-Modify**: khi hai tên `a` và `b` cùng trỏ vào một vector, bộ nhớ được chia sẻ cho đến khi một trong hai bị sửa đổi — lúc đó runtime mới nhân bản (duplicate) buffer. Ngoại lệ duy nhất ở tầng ngôn ngữ là kiểu `environment` (và các hệ thống xây trên nó như `R6` hay `externalptr`), vốn mang ngữ nghĩa tham chiếu (modify-in-place). Ngoài ra, R hỗ trợ **locked bindings** (`lockBinding()`) để tạo hằng số thực sự và **active bindings** (`makeActiveBinding()`) hoạt động như computed property.

```r
# Binding, Copy-on-Modify, Active Binding và Super-assignment
x <- c(10, 20, 30)
y <- x              # Chia sẻ cùng vùng nhớ heap; chưa có bản sao vật lý
y[2] <- 99          # Kích hoạt Copy-on-Modify: y nhận bản sao mới, x vẫn là c(10, 20, 30)

# Hằng số bất biến thực sự bằng lockBinding()
cfg <- new.env(parent = emptyenv())
cfg$MAX_RETRY <- 5L
lockBinding("MAX_RETRY", cfg)
# cfg$MAX_RETRY <- 10L  # Lỗi runtime: cannot change value of locked binding

# Active binding: tính toán động mỗi lần truy xuất tên biến
makeActiveBinding("utc_epoch", function(v) {
  if (!missing(v)) stop("utc_epoch là thuộc tính chỉ đọc")
  as.numeric(Sys.time())
}, environment())

# Closure giữ trạng thái cục bộ bằng super-assignment (<<-)
make_counter <- function(start = 0L) {
  n <- start
  function(step = 1L) {
    n <<- n + step  # Cập nhật binding `n` trong enclosing environment của closure
    n
  }
}
inc <- make_counter(10L)
inc(2L)             # 12L
```

## 2. Hệ Kiểu Nguyên tử, Hệ thống `NA` Định kiểu & Chuỗi Ép kiểu Ngầm

R là ngôn ngữ định kiểu động (dynamically typed) với **6 kiểu vector nguyên tử (atomic vector types)** đồng nhất: `logical` (32-bit int), `integer` (32-bit signed int với hậu tố `L`), `double` (IEEE 754 64-bit float, thường gọi là `numeric`), `character` (vector con trỏ tới bảng chuỗi toàn cục `CHARSXP`), `complex` (hai 64-bit double), và `raw` (mảng byte không dấu 8-bit). Đáng chú ý, R gốc **không có kiểu số nguyên 64-bit nguyên thủy** — số nguyên lớn hơn $2^{31} - 1$ tràn sang `NA_integer_` hoặc phải lưu trong `double` (chính xác tới $2^{53}$) hoặc dùng gói `bit64::integer64` (mã hóa `int64_t` vào payload 64-bit của `REALSXP`).

Một đặc trưng nền tảng của ngôn ngữ thống kê là **dữ liệu khuyết thiếu (`NA`) được định kiểu ở tầng bit**, tách biệt hoàn toàn với `NULL` (vật thể rỗng độ dài 0) và `NaN` (lỗi toán học dấu phẩy động IEEE 754):

- `NA` mặc định có kiểu `logical` (giá trị sentinel `INT_MIN = -2147483648` trong C).
- Các biến thể định kiểu gồm `NA_integer_`, `NA_real_` (payload NaN đặc biệt với từ thấp `1954`), `NA_character_` (con trỏ `R_NaString`), và `NA_complex_`.
- Mọi phép toán với `NA` đều lan truyền `NA` theo logic ba trị (three-valued Kleene logic): `TRUE | NA` trả về `TRUE`, `FALSE & NA` trả về `FALSE`, nhưng `NA == NA` trả về `NA` (buộc dùng `is.na()`).

Vì mọi phần tử trong atomic vector phải cùng kiểu, hàm ghép `c()` thực thi **ép kiểu ngầm một chiều (implicit coercion)** theo thứ bậc cố định:

`raw < logical < integer < double < complex < character < list`

:::concept Phân biệt `typeof()`, `mode()` và `class()` trong R
Nhiều lập trình viên nhầm lẫn ba hàm truy vấn kiểu của R. `typeof(x)` phản ánh chính xác kiểu bộ nhớ C nội bộ (`SEXPTYPE`, ví dụ `"double"`, `"integer"`, `"closure"`, `"list"`). `mode(x)` là tàn dư tương thích ngôn ngữ S, gom cả `"integer"` lẫn `"double"` thành `"numeric"`. Trong khi đó, `class(x)` trả về thuộc tính hướng đối tượng (`attr(x, "class")`) dùng cho cơ chế điều phối phương thức S3/S4; nếu đối tượng không có thuộc tính `class`, R trả về lớp ngầm định (implicit class). Ví dụ: một `data.frame` có `typeof()` là `"list"` nhưng `class()` là `"data.frame"`; một `factor` có `typeof()` là `"integer"` nhưng `class()` là `"factor"`.
:::

## 3. Chuỗi, Đánh chỉ số Vector hóa 1-based & Quy tắc Tái chế (Recycling)

Từ R 4.0+, cú pháp **raw string** `r"(...)"` hoặc `r"{...}"` cho phép viết biểu thức chính quy, đường dẫn Windows hoặc SQL mà không cần escape kép `\\`. Tuy nhiên, chuỗi trong R (`character`) **không phải mảng ký tự có thể slice trực tiếp bằng `s[1:3]`** — biểu thức đó trích xuất 3 chuỗi đầu tiên của vector chuỗi; để cắt chuỗi con phải dùng `substr()` hoặc `substring()`.

Hệ thống đánh chỉ số (subsetting) của R đánh số từ **1 (1-based)** và chấp nhận 6 loại bộ lọc khác nhau trên toán tử `[`: số nguyên dương (chọn vị trí, cho phép lặp), số nguyên âm (loại trừ — cấm trộn lẫn âm và dương), vector `logical` (lọc theo mặt nạ boolean), vector `character` (chọn theo tên `names(x)`), chỉ số rỗng `x[]` (giữ nguyên cấu trúc và thuộc tính), và số `0` (trả về vector rỗng cùng kiểu).

Sự phân biệt giữa ba toán tử trích xuất `[`, `[[` và `$` mang tính sống còn:
- `x[i]` là **preserving subsetting**: luôn trả về đối tượng cùng kiểu chứa với `x` (cắt `list` trả về `list` con; cắt `matrix` tự động thu gọn chiều thành vector trừ khi truyền `drop = FALSE`).
- `x[[i]]` là **simplifying extraction**: bóc tách đúng một phần tử đơn lẻ theo tên động hoặc vị trí nguyên.
- `x$name` là cú pháp rút gọn cho `x[["name", exact = FALSE]]` trên danh sách/môi trường — lưu ý mặc định bật **partial matching** (có thể tắt cảnh báo qua `options(warnPartialMatchDollar = TRUE)`).

Khi thực hiện phép toán nhị phân giữa hai vector khác độ dài, R tự động áp dụng **vector recycling**: lặp lại vector ngắn hơn cho khớp độ dài vector dài hơn. Nếu độ dài lớn là bội số nguyên của độ dài nhỏ (ví dụ `4` và `2`), phép toán chạy **im lặng không cảnh báo**; nếu không chia hết (ví dụ `5` và `2`), R vẫn thực thi nhưng phát ra `warning`.

```r
# Đánh chỉ số vector hóa, raw string và bẫy recycling / drop
pattern <- r"(\b[A-Z]{2,4}-\d{4}\b)"
codes <- c("US-2026", "bad", "VN-1024", NA_character_)
valid <- grepl(pattern, codes)         # c(TRUE, FALSE, TRUE, FALSE) — NA thành FALSE trong grepl
codes[valid]                           # c("US-2026", "VN-1024")

# Ma trận 2D lưu theo thứ tự ưu tiên cột (column-major / Fortran order)
m <- matrix(1:6, nrow = 2, ncol = 3, dimnames = list(c("r1", "r2"), c("c1", "c2", "c3")))
m["r1", ]                              # Trả về vector 1D (drop = TRUE mặc định)
m["r1", , drop = FALSE]                # Giữ nguyên ma trận 1x3

# Tái chế vector (Vector Recycling)
c(10, 20, 30, 40) + c(1, 2)            # Im lặng -> c(11, 22, 31, 42)
# c(10, 20, 30) + c(1, 2)              # Cảnh báo -> c(11, 22, 31)

# Phân biệt [, [[ và $ trên list
rec <- list(id = 42L, metrics = c(0.91, 0.87), label = "prod")
rec["metrics"]                         # List độ dài 1 chứa vector
rec[["metrics"]]                       # Vector double c(0.91, 0.87)
rec$met                                # Partial match khớp `metrics`! Nguy hiểm trong production
```

## 4. Tập hợp Dữ liệu: `matrix`, `list`, `data.frame`, `factor` và `environment`

Khác với nhiều ngôn ngữ thiết kế cấu trúc dữ liệu dưới dạng các kiểu lớp độc lập, R xây dựng hầu hết cấu trúc phức hợp bằng cách **gắn thuộc tính (`attributes`)** lên 2 nền tảng cốt lõi là atomic vector và generic vector (`list`):

| Cấu trúc | Kiểu C nền (`typeof`) | Thuộc tính quyết định | Bố cục & Ghi chú kỹ thuật |
| :--- | :--- | :--- | :--- |
| `matrix` / `array` | Atomic vector bất kỳ | `dim`, `dimnames` | Mảng liên tục 1 chiều theo thứ tự **column-major** |
| `factor` | `integer` | `levels`, `class = "factor"` | Mã hóa từ điển (dictionary encoding) cho biến phân loại |
| `list` | `list` (`VECSXP`) | `names` (tùy chọn) | Mảng con trỏ dị kiểu (`SEXP*`), hỗ trợ đệ quy lồng nhau |
| `data.frame` | `list` (`VECSXP`) | `names`, `row.names`, `class = "data.frame"` | Danh sách các cột cùng độ dài (columnar storage gốc) |
| `environment` | `environment` (`ENVSXP`) | `parent.env` | Bảng băm mutable, truyền theo tham chiếu, không đánh chỉ số số học |

Do `data.frame` thực chất là một `list` các vector cột cùng độ dài, thao tác đọc/biến đổi theo cột (`df[["col"]]`) đạt độ phức tạp $O(1)$ truy xuất con trỏ và tận dụng bộ nhớ đệm CPU (cache locality) rất tốt, trong khi duyệt theo từng dòng lại cực kỳ tốn kém vì phải giải tham chiếu từng cột ở mỗi bước lặp. Từ R 4.0+, `data.frame(..., stringsAsFactors = FALSE)` đã trở thành mặc định toàn cục, chấm dứt nguồn lỗi lịch sử tự động ép cột chuỗi thành `factor`.

## 5. Luồng Điều khiển, Native Pipe `|>` & Biểu thức Giá trị

Mọi cấu trúc điều khiển trong R đều là **biểu thức trả về giá trị** (expression-oriented), không phải câu lệnh (statement). Khối `if (cond) a else b` chỉ nhận điều kiện scalar độ dài 1 — từ **R 4.2/4.3+**, việc truyền vector độ dài `> 1` vào `if()` gây **lỗi cứng (`Error: the condition has length > 1`)** thay vì cảnh báo và lấy phần tử đầu như trước kia. Với nhánh vector hóa trên từng phần tử, lập trình viên dùng `ifelse()` (base R, có nhược điểm đánh mất thuộc tính như `Date`/`factor`) hoặc `dplyr::if_else()` / `data.table::fifelse()` (kiểm kiểu chặt chẽ).

Các bổ sung cú pháp hiện đại từ R 4.1 đến R 4.4 đã hiện đại hóa đáng kể cách viết mã cô đọng:
- **Native pipe `|>` (R 4.1+)** với **placeholder `_` (R 4.2+)** và hỗ trợ trích xuất `_$col` / `_[[i]]` (R 4.3+): khác với `%>%` của `magrittr` (chạy bằng NSE lúc runtime), `|>` được **biến đổi ngay tại tầng parser (AST transformation)** thành lời gọi hàm lồng nhau, chi phí runtime bằng 0.
- **Cú pháp lambda rút gọn `\(x, y) expr` (R 4.1+)**: tương đương hoàn toàn `function(x, y) expr` ngay ở tầng parser.
- **Toán tử hợp nhất null `%||%` (R 4.4+)**: `a %||% b` trả về `b` nếu `is.null(a)`, ngược lại trả về `a` (được đưa thẳng vào gói `base` từ hệ sinh thái `rlang`).

```r
# Điều khiển biểu thức, switch(), native pipe |> và toán tử %||% (R 4.4+)
normalize_metric <- function(x, method = c("zscore", "minmax", "robust"), fallback = NULL) {
  method <- match.arg(method)
  x <- x %||% fallback %||% stop("Dữ liệu đầu vào rỗng")
  if (length(x) == 0L || all(is.na(x))) return(numeric(0))

  switch(method,
    zscore = (x - mean(x, na.rm = TRUE)) / sd(x, na.rm = TRUE),
    minmax = (x - min(x, na.rm = TRUE)) / diff(range(x, na.rm = TRUE)),
    robust = (x - median(x, na.rm = TRUE)) / mad(x, na.rm = TRUE)
  )
}

# Native pipe |> biến đổi tại parser, kết hợp placeholder `_` và lambda `\(...)`
summary_stats <- mtcars |>
  subset(cyl >= 6) |>
  (\(df) transform(df, kpl = mpg * 0.425144))() |>
  aggregate(kpl ~ cyl, data = _, FUN = \(v) c(mu = mean(v), sd = sd(v)))
```

## 6. Hàm, Closure, Đánh giá Lười & Toán tử Tự định nghĩa

Trong R, hàm là đối tượng hạng nhất (`closure`) cấu thành bởi đúng 3 thành phần có thể kiểm tra và sửa đổi trực tiếp lúc runtime: `formals(f)` (danh sách tham số hình thức và biểu thức mặc định), `body(f)` (cây cú pháp thân hàm), và `environment(f)` (môi trường định nghĩa — xác định **lexical scoping**).

Khác với Python hay C đánh giá đối số trước khi vào thân hàm (eager / call-by-value), R áp dụng **đánh giá lười (lazy evaluation / call-by-need)**: mọi đối số truyền vào được gói trong một cấu trúc **promise** và chỉ được tính toán ở lần đầu tiên tên tham số được truy xuất. Cơ chế này cho phép tham số mặc định tham chiếu tới các tham số khác hoặc biến cục bộ định nghĩa bên trong thân hàm, đồng thời buộc lập trình viên phải gọi `force(x)` khi tạo closure trong vòng lặp để tránh bẫy capture biến lặp bị đột biến ở các vòng sau.

R còn hỗ trợ hai dạng hàm cú pháp đặc biệt làm nền tảng cho tính biểu đạt của toàn ngôn ngữ:
- **Toán tử trung tố (Infix functions)**: mọi hàm có tên đặt trong cặp dấu phần trăm `` `%name%` `` đều gọi được ở dạng `a %name% b`. Thực chất ngay cả `+`, `[` hay `<-` đều là hàm (`"+"(1, 2)` hợp lệ).
- **Hàm thay thế (Replacement functions)**: các hàm kết thúc bằng `<-` (như `names<-`, `diag<-`) cho phép cú pháp gán vế trái `names(x) <- c("a", "b")`, được trình thông dịch viết lại thành `x <- "names<-"(x, value = c("a", "b"))`.
- **Chuyển tiếp tham số biến thiên `...` (dots)**: truyền nguyên vẹn cả tên và promise sang hàm con, hoặc thu gom thành list bằng `list(...)` và đếm độ dài không kích hoạt đánh giá bằng `...length()`.

```r
# Lexical scoping, force() tránh lazy-capture bug, infix và replacement function
make_adders <- function(offsets) {
  lapply(offsets, function(k) {
    force(k)  # Bắt buộc đánh giá promise `k` ngay lập tức trước khi closure trả về
    \(x) x + k
  })
}

# Toán tử trung tố (infix) không thuộc nhóm chuẩn
`%notin%` <- function(lhs, rhs) !(lhs %in% rhs)
c("a", "b", "c") %notin% c("b", "d")   # TRUE FALSE TRUE

# Replacement function tự định nghĩa với tham số cuối bắt buộc tên `value`
`second<-` <- function(x, value) {
  x[2L] <- value
  x
}
v <- c(10L, 20L, 30L)
second(v) <- 999L                      # v trở thành c(10L, 999L, 30L)
```

Nắm vững 6 trụ cột trên — đặc biệt là bản chất vector hóa tuyệt đối, ngữ nghĩa Copy-on-Modify và cơ chế đánh giá lười qua promise — là điều kiện tiên quyết trước khi bước vào các cấu trúc làm nên bản sắc không thể trộn lẫn của R: đa hình S3/S4/R6/S7, Non-Standard Evaluation và ngữ nghĩa tham chiếu tại chỗ của `data.table`.
