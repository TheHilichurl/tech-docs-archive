# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Nhiều người tiếp cận R qua các notebook phân tích rời rạc thường đánh giá thấp năng lực kỹ nghệ phần mềm của ngôn ngữ này. Thực tế, R sở hữu một trong những hệ thống **điều kiện và khôi phục (Condition & Restart System)** mạnh mẽ nhất ngoài Common Lisp, một kiến trúc **Namespace hai tầng** giải quyết triệt để xung đột phụ thuộc giữa các gói, và một **bộ công cụ phát triển (Toolchain) thế hệ 2025–2026** được viết lại bằng Rust (`Air`, `jarl`, `rig`) cùng trình quản lý gói song song (`pak`, `renv`) và IDE thế hệ mới (`Positron`). Chương này trình bày toàn bộ cơ chế xử lý lỗi, đóng gói module và quy trình build/lint/test chuẩn công nghiệp 2026.

## 1. Hệ thống Condition & Restarts: `tryCatch()` vs `withCallingHandlers()`

Khác với cơ chế `try/catch` đơn tuyến của Java, Python hay C++ vốn chỉ hỗ trợ cắt ngăn xếp (stack unwinding) khi ném ngoại lệ, hệ thống **Condition** của R phân tách rõ ràng ba giai đoạn: **phát tín hiệu (signaling)** (`stop()`, `warning()`, `message()`, `signalCondition()`), **xử lý (handling)** và **khôi phục (restarting)**. Mọi điều kiện đều là đối tượng S3 kế thừa từ lớp `"condition"` (gồm `"error"`, `"warning"`, `"message"` và các lớp con tùy biến).

Sự khác biệt kiến trúc cốt lõi nằm giữa hai trình bắt điều kiện:
- **`tryCatch()` (Exiting Handlers)**: Khi điều kiện khớp lớp, R **cắt bỏ ngay lập tức (unwind)** toàn bộ call stack từ điểm phát lỗi trở về khung của `tryCatch()`, thực thi handler và trả kết quả của handler làm giá trị biểu thức. Đây là lựa chọn chuẩn cho xử lý `error` không thể tiếp tục.
- **`withCallingHandlers()` (Calling Handlers)**: Handler được gọi **ngay tại khung ngăn xếp nơi điều kiện phát sinh** (không unwind stack). Sau khi handler chạy xong, nếu không gọi một restart như `invokeRestart("muffleWarning")`, điều kiện tiếp tục nổi lên các handler bên ngoài rồi quay lại thực thi dòng lệnh kế tiếp! Cơ chế này cực kỳ giá trị để ghi log stack trace đầy đủ trước khi crash, hoặc chặn/nâng cấp chọn lọc các cảnh báo cụ thể mà không hủy phép tính đang chạy.

Trong thực hành hiện đại, gói `rlang` bổ sung **structured errors** (`rlang::abort()`), gắn metadata kiểu máy đọc được (`class`, payload fields), nối chuỗi nguyên nhân (`parent = cnd`) giúp lần vết lỗi xuyên tầng abstraction, và hiển thị thông điệp rõ ràng kèm gợi ý khắc phục qua `cli`.

```r
# Structured conditions, tryCatch() vs withCallingHandlers() và invokeRestart()
library(rlang)

# 1. Tạo lỗi phân tầng có cấu trúc + xâu chuỗi nguyên nhân (error chaining)
parse_config_field <- function(cfg, key, call = caller_env()) {
  if (!key %in% names(cfg)) {
    abort(
      message = c(
        paste0("Thiếu trường cấu hình bắt buộc: `", key, "`"),
        i = paste0("Các khóa hiện có: ", paste(names(cfg), collapse = ", "))
      ),
      class = c("app_config_missing_key", "app_config_error"),
      missing_key = key,
      call = call
    )
  }
  cfg[[key]]
}

load_pipeline_cfg <- function(raw_cfg) {
  tryCatch(
    parse_config_field(raw_cfg, "db_uri"),
    app_config_error = function(cnd) {
      # Bọc lỗi tầng dưới thành lỗi nghiệp vụ, giữ nguyên `parent` trace
      abort("Khởi tạo pipeline thất bại.", class = "pipeline_init_error", parent = cnd)
    }
  )
}

# 2. withCallingHandlers() bắt và triệt tiêu chọn lọc warning mà không làm gián đoạn hàm
safe_compute <- function(expr) {
  warnings_log <- character()
  val <- withCallingHandlers(
    expr,
    warning = function(w) {
      warnings_log <<- c(warnings_log, conditionMessage(w))
      if (grepl("NaNs produced", conditionMessage(w))) {
        invokeRestart("muffleWarning")  # Tiếp tục thực thi, chỉ nuốt đúng warning này
      }
    }
  )
  list(value = val, warnings = warnings_log)
}

safe_compute(sqrt(c(4, -1, 9)))
```

Ngoài ra, R cung cấp `on.exit(expr, add = TRUE, after = FALSE)` (tương tự `defer` trong Go) để bảo đảm giải phóng file handle, kết nối socket hoặc khôi phục `options()`/`par()` ngay cả khi hàm thoát bất thường qua lỗi. Các thư viện hiện đại thường dùng `withr::defer()` cho phép gắn tác vụ dọn dẹp vào cả môi trường cha (`envir = parent.frame()`), phục vụ xây dựng test fixture sạch sẽ.

## 2. Hệ thống Package, Namespace & Chuỗi Tìm kiếm Hai tầng

R không có khái niệm `import` theo từng tệp như Python hay Rust ở cấp ngôn ngữ lõi; đơn vị đóng gói và kiểm soát tầm nhìn (visibility) chuẩn của R là **Package** kèm tệp khai báo **`NAMESPACE`**. Kiến trúc Namespace của R tinh vi hơn nhiều người tưởng vì nó tách biệt **không gian xuất khẩu cho người dùng** khỏi **không gian định giải bên trong gói**:

Khi một hàm thuộc gói `pkgA` tìm kiếm một biểu tượng (ví dụ hàm `sd()`), R **không đi qua `search()` của người dùng** (nơi các gói khác tải sau có thể ghi đè `sd` bằng hàm khác). Thay vào đó, môi trường đóng (enclosing environment) của mọi hàm trong `pkgA` tuân theo chuỗi cố định:

`namespace:pkgA` (cả hàm nội bộ lẫn hàm export) $\rightarrow$ `imports:pkgA` (chỉ các hàm khai báo trong `NAMESPACE`) $\rightarrow$ `namespace:base` $\rightarrow$ `.GlobalEnv` $\rightarrow$ các gói trên `search()`

Cơ chế hai tầng này loại bỏ hoàn toàn lỗi "shadowing ngẫu nhiên": dù người dùng có định nghĩa lại hàm `mean <- function(x) 0` trong `.GlobalEnv`, các thuật toán thống kê bên trong `stats` vẫn gọi đúng `base::mean`.

Về kiểm soát truy cập:
- `pkg::fn` truy xuất biểu tượng được `export()` công khai từ namespace của `pkg` mà không cần gắn (`attach`) cả gói vào đường tìm kiếm.
- `pkg:::fn` xuyên thủng rào cản đóng gói để gọi hàm nội bộ không export — bị `R CMD check --as-cran` gắn `NOTE`/`WARNING` và cấm sử dụng cho gói bên thứ ba vì không có cam kết ổn định ABI/API.
- Với các dự án script phân tích hoặc microservice không muốn đóng gói thành full R package, gói **`box`** đã trở thành chuẩn cộng đồng cho **modular file-level imports**: cho phép viết `box::use(mod/metrics[compute_auc, ...])`, áp dụng cô lập môi trường theo từng tệp `.R` giống ES Modules hay Python modules.

```r
# Định nghĩa visibility chuẩn Package (Roxygen2 sinh NAMESPACE tự động)
#' Tính điểm rủi ro chuẩn hóa
#' @param x Numeric vector đầu vào.
#' @return Numeric vector đã chuẩn hóa.
#' @importFrom stats median mad
#' @export
score_risk <- function(x) {
  .validate_numeric(x)
  (x - median(x, na.rm = TRUE)) / mad(x, na.rm = TRUE)
}

# Hàm nội bộ không có @export -> chỉ nhìn thấy bên trong namespace gói
.validate_numeric <- function(x) {
  if (!is.numeric(x)) rlang::abort("`x` phải là vector số.")
}

# --- Hoặc dùng `box` cho kiến trúc module theo tệp (script/API backend) ---
# File: app/main.R
box::use(
  dplyr[filter, mutate],
  ./lib/scoring[score_risk]   # Chỉ nhập đúng hàm score_risk, không làm bẩn .GlobalEnv
)
```

## 3. Build, Dependency Management, Testing & Toolchain Chuẩn 2026

Hệ sinh thái kỹ nghệ phần mềm của R đã trải qua cuộc lột xác mạnh mẽ trong giai đoạn 2024–2026, khắc phục hầu hết các điểm nghẽn lịch sử về tốc độ cài đặt gói, định dạng mã chậm và tái lập môi trường.

:::modern2026 Chuẩn hóa Toolchain R 2026: Từ `install.packages` & `styler` sang `pak`, `Air`, `Positron` & `R-universe` | status=evolved
Nếu quy trình R truyền thống xoay quanh `install.packages()` (tải tuần tự, biên dịch nguồn chậm trên Linux), `styler`/`lintr` viết bằng R thuần (mất hàng chục giây trên repo lớn) và IDE RStudio đơn ngôn ngữ, thì ngăn xếp kỹ nghệ R chuẩn 2026 đã chuyển dịch dứt khoát sang công cụ biên dịch native (Rust/C++) và phân phối binary đa nền tảng:

- **Quản lý phiên bản & phụ thuộc**: **`rig`** (viết bằng Rust) quản lý đa phiên bản R song song trên Linux/macOS/Windows; **`pak`** thay thế `install.packages()` với bộ giải phụ thuộc SAT song song, tự động lấy binary biên dịch sẵn từ **Posit Package Manager (P3M)** và **R-universe**, cài đặt nhanh gấp 5–15 lần; **`renv`** khóa chặt cây phụ thuộc vào `renv.lock` kèm global package cache và tương thích trực tiếp với `pak` (`options(renv.config.pak.enabled = TRUE)`).
- **Formatting & Linting siêu tốc bằng Rust**: **`Air`** (do Posit phát triển bằng Rust, ra mắt 2025 và phổ cập 2026) định dạng hàng nghìn tệp R trong vài mili-giây kèm LSP tích hợp sẵn; **`jarl`** (Rust-based R linter) bắt đầu thay thế một phần `lintr` trong CI cho các quy tắc AST tĩnh tốc độ cao.
- **IDE & Thực thi trình duyệt**: **`Positron`** (IDE đa ngôn ngữ R + Python xây trên Code OSS, hỗ trợ native `Air`, data explorer triệu dòng và debugger tích hợp) trở thành lựa chọn song hành/kế nhiệm RStudio trong các đội dữ liệu đa ngôn ngữ; **`WebR`** đưa toàn bộ runtime R + gói biên dịch C/Fortran lên WebAssembly chạy trực tiếp không cần server trong trình duyệt và tài liệu Quarto.
:::

Quy trình phát triển gói R chuẩn 2026 dựa trên bộ tứ **`DESCRIPTION` + `roxygen2` + `testthat` (Edition 3) + `R CMD check`**:

- **`DESCRIPTION`** đóng vai trò tương đương `Cargo.toml` / `pyproject.toml`: khai báo `Imports` (bắt buộc lúc chạy), `Suggests` (tùy chọn cho test/vignette), `LinkingTo` (truy cập C/C++ headers của gói khác như `Rcpp`, `cpp11`), và `Config/testthat/edition: 3` + `Config/testthat/parallel: true`.
- **`testthat` 3e** thực thi kiểm thử song song đa tiến trình, cung cấp **snapshot testing** (`expect_snapshot()`) để kiểm soát thông điệp lỗi/đầu ra phức tạp, mocking (`local_mocked_bindings()`) và cô lập side-effect qua `withr`.
- **`R CMD check --as-cran`** thực hiện hàng chục bước kiểm toán tĩnh và động nghiêm ngặt: kiểm tra ký hiệu không khai báo trong namespace (`codetools`), xác minh mọi ví dụ tài liệu đều chạy sạch, kiểm tra khớp chữ ký hàm với documentation, quét cảnh báo biên dịch C/C++/Rust (`-Wall -pedantic`) và phát hiện rò rỉ bộ nhớ dưới Valgrind/ASAN/UBSAN.

```r
# Ví dụ cấu trúc kiểm thử testthat 3e chuẩn 2026 (tests/testthat/test-scoring.R)
test_that("score_risk chuẩn hóa đúng và giữ nguyên vị trí NA", {
  x <- c(10, 20, NA_real_, 30, 40)
  out <- score_risk(x)

  expect_type(out, "double")
  expect_length(out, length(x))
  expect_true(is.na(out[3L]))
  expect_equal(out[c(1L, 5L)], c(-1.34898, 1.34898), tolerance = 1e-4)
})

test_that("score_risk phát structured error đúng lớp khi sai kiểu", {
  expect_error(
    score_risk(c("a", "b")),
    class = "rlang_error"
  )
  # Snapshot testing khóa chặt định dạng thông báo lỗi hướng người dùng
  expect_snapshot(error = TRUE, score_risk("invalid"))
})

# Kiểm thử với mocking và dọn dẹp tự động bằng withr
test_that("đọc biến môi trường cô lập không rò rỉ giữa các test", {
  withr::local_envvar(APP_MODE = "staging")
  expect_identical(Sys.getenv("APP_MODE"), "staging")
})
```

Để hoàn thiện một dự án R sẵn sàng cho production trong năm 2026, tệp `air.toml` định chuẩn phong cách mã, `renv.lock` đóng băng toàn bộ phiên bản gói, và pipeline GitHub Actions từ `r-lib/actions` chạy song song `R CMD check` trên 3 hệ điều hành cùng lớp kiểm tra `air format --check` và `covr` coverage. Với lớp vỏ ngôn ngữ và công cụ đã tường minh, phần tiếp theo sẽ mổ xẻ sâu xuống tầng C của trình thông dịch GNU R: cấu trúc `SEXP`, refcounting, ALTREP, bytecode VM và bộ thu gom rác phân thế hệ.
