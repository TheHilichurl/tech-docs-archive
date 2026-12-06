# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Kiến trúc đơn luồng của trình thông dịch GNU R là hệ quả trực tiếp từ thiết kế bộ nhớ ở Chương 4: bảng chuỗi toàn cục `R_StringHash`, ngăn xếp bảo vệ GC `R_PPStack`, trạng thái bộ thu gom rác và các biến toàn cục của trình thông dịch đều **không có khóa (non-thread-safe) và không tái nhập (non-reentrant)**. Thay vì ép khóa mutex lên từng thao tác cấp phát `SEXP` (sẽ phá hủy hiệu năng đơn luồng), hệ sinh thái R giải quyết bài toán đồng thời và hiệu năng cao theo hai hướng bổ trợ hoàn hảo cho nhau: **song song hóa đa tiến trình bất đồng bộ (`future`, `mirai`)** ở tầng R và **FFI không chi phí sang C, C++ (`Rcpp`/`cpp11`) và Rust (`extendr`)** — nơi mã native có thể khai thác toàn bộ nhân CPU qua OpenMP hoặc `rayon`.

## 1. Mô hình Đồng thời R: Từ `future` đến Đột phá Bất đồng bộ `mirai` (2024–2026)

Trong base R, gói `parallel` cung cấp `mclapply()` (dùng `fork()` POSIX, tận dụng Copy-on-Write của kernel Linux/macOS nhưng **không hỗ trợ Windows** và không an toàn trong IDE đa luồng hay khi thư viện OpenMP/BLAS đã khởi tạo) và `parLapply()` (PSOCK cluster chạy đa nền tảng nhưng API thủ công, đòi hỏi tự `clusterExport()` biến và gói).

Hai framework hiện đại định hình tiêu chuẩn đồng thời trong R 2026 là **`future`** và **`mirai`**:

1. **`future` (+ `furrr`) — Tách biệt Logic và Hạ tầng Thực thi**: Người phát triển viết mã một lần bằng `future()` / `furrr::future_map()`, còn người vận hành chọn chiến lược thực thi bằng đúng một dòng `plan(...)`: `multisession` (tiến trình nền đa nền tảng), `multicore` (fork), `cluster` (máy chủ SSH/HPC), `batchtools` (Slurm/PBS) hoặc `future.mirai`. Điểm mạnh cốt lõi của `future` là **phân tích AST tĩnh tự động phát hiện biến toàn cục và gói cần gửi sang worker**, đồng thời tích hợp bộ sinh số ngẫu nhiên song song chuẩn **L'Ecuyer-CMRG** (`future.seed = TRUE`) bảo đảm kết quả thống kê tái lập tuyệt đối bất kể số lượng worker.
2. **`mirai` (xây trên thư viện C `nanonext` / NNG — Nanomsg Next Gen)**: Nổi lên mạnh mẽ trong giai đoạn 2024–2026 và được tích hợp làm backend song song chính thức cho **`purrr::in_parallel()`** (purrr 1.1+), **`shiny::ExtendedTask`** và **`plumber2`**. Khác với cơ chế RPC đồng bộ cũ dùng socket R truyền thống (tốn hàng chục mili-giây overhead mỗi tác vụ), `mirai` duy trì nhóm **daemon trường tồn (`daemons(n)`)** giao tiếp qua NNG event-driven C sockets (IPC cục bộ hoặc TCP/TLS phân tán), đạt độ trễ điều phối ở mức **micro-giây**, hỗ trợ hủy tác vụ (`stop_mirai()`), hoàn toàn **không chặn (non-blocking async)** và cho phép kết hợp trực tiếp với `promises` trong ứng dụng web thời gian thực.

```r
# So sánh hai chuẩn đồng thời R 2026: `mirai` async daemons & `future` + `furrr`
# --- 1. `mirai`: Non-blocking async + tích hợp purrr::in_parallel() ---
library(mirai)
library(purrr)

# Khởi chạy 4 daemon trường tồn qua NNG IPC socket (chi phí khởi tạo 1 lần duy nhất)
daemons(4L)
on.exit(daemons(0L), add = TRUE)

# Điều phối tác vụ bất đồng bộ không chặn tiến trình chính
job <- mirai(
  {
    fit <- stats::glm(am ~ wt + hp, data = df, family = stats::binomial())
    stats::coef(fit)
  },
  df = mtcars
)
# Tiến trình chính tiếp tục làm việc khác trong khi daemon tính toán...
while (unresolved(job)) Sys.sleep(0.005)
coefs <- job[]  # Thu kết quả (nếu lỗi trả về đối tượng `miraiError` không làm sập main)

# Song song hóa tập dữ liệu lớn sạch sẽ với purrr::in_parallel() (2025–2026)
boot_means <- map_dbl(
  1:200,
  in_parallel(\(i) mean(sample(x, replace = TRUE)), x = mtcars$mpg)
)

# --- 2. `future` + `furrr`: RNG song song tất định (L'Ecuyer-CMRG) ---
library(future)
library(furrr)

plan(multisession, workers = 4L)
sim_results <- future_map_dbl(
  1:100,
  \(iter) mean(rnorm(1e5)),
  .options = furrr_options(seed = 2026L)  # Tái lập bit-for-bit ở mọi số lượng worker
)
plan(sequential)
```

:::concept Quy tắc Vàng về Đa luồng Native (OpenMP / TBB / Rayon) bên trong R
Trình thông dịch R là đơn luồng, nhưng **mã C, C++ hoặc Rust gọi từ R hoàn toàn có thể mở nhiều OS thread** (OpenMP, Intel TBB qua `RcppParallel`, hay `rayon` của Rust) với một điều kiện bất khả xâm phạm: **bên trong vùng song song (worker threads), TUYỆT ĐỐI KHÔNG ĐƯỢC gọi bất kỳ hàm nào của R C API** — bao gồm cấp phát `allocVector`, `PROTECT`, `Rf_error`, `Rprintf`, tạo `CHARSXP`, hay thậm chí truy cập `DATAPTR` của ALTREP chưa materialize. Mọi dữ liệu phải được trích xuất sang con trỏ mảng thuần (`const double*`, `&[f64]`) trên luồng chính trước khi phân nhánh, và mọi lỗi phải được thu thập về luồng chính rồi mới báo lên R.
:::

## 2. Giao tiếp Native Cấp Thấp: `.Call()` ABI & Đăng ký Routine (`src/init.c`)

Base R cung cấp bốn giao diện gọi mã native, nhưng trong kỹ nghệ hiện đại **chỉ duy nhất `.Call()`** được khuyến nghị sử dụng trực tiếp:
- `.C()` và `.Fortran()` đã lỗi thời vì chúng tự động sao chép toàn bộ tham số đầu vào/ra sang mảng C thô và không hỗ trợ `NA` chuỗi, ALTREP hay thuộc tính R.
- **`.Call("c_symbol", arg1, arg2, PACKAGE = "pkg")`** truyền thẳng con trỏ `SEXP` từ R sang C với **zero-copy overhead** (chi phí gọi chỉ tương đương một lời gọi hàm C kèm kiểm tra nhỏ).

Mọi gói R biên dịch C/C++ hiện đại bắt buộc phải đăng ký bảng routine tĩnh trong `src/init.c` thông qua `R_registerRoutines()` và khóa tìm kiếm ký hiệu động bằng `R_useDynamicSymbols(dll, FALSE)`. Nhờ đó, R giải quyết con trỏ hàm C ngay khi nạp thư viện chia sẻ (`.so`/`.dll`), cho phép khai báo `useDynLib(mypkg, .registration = TRUE)` trong `NAMESPACE` và gọi trực tiếp `.Call(c_fast_ema, x, alpha)` mà không cần tra cứu chuỗi `dlsym` ở mỗi lần gọi.

```c
/* src/fast_ema.c — FFI chuẩn .Call() với OpenMP-safe separation và routine registration */
#include <R.h>
#include <Rinternals.h>
#include <R_ext/Rdynload.h>

SEXP c_fast_ema(SEXP s_x, SEXP s_alpha) {
  if (!isReal(s_x) || !isReal(s_alpha) || XLENGTH(s_alpha) != 1) {
    Rf_error("`x` phải là double vector và `alpha` phải là double scalar.");
  }
  const R_xlen_t n = XLENGTH(s_x);
  const double alpha = REAL_ELT(s_alpha, 0);
  if (ISNA(alpha) || alpha <= 0.0 || alpha > 1.0) {
    Rf_error("`alpha` phải nằm trong khoảng (0, 1].");
  }

  SEXP s_out = PROTECT(allocVector(REALSXP, n));
  const double *x = REAL_RO(s_x);
  double *out = REAL(s_out);

  if (n > 0) {
    double prev = x[0];
    out[0] = prev;
    const double one_m_a = 1.0 - alpha;
    for (R_xlen_t i = 1; i < n; ++i) {
      double xi = x[i];
      prev = ISNA(xi) ? prev : (alpha * xi + one_m_a * prev);
      out[i] = prev;
    }
  }
  UNPROTECT(1);
  return s_out;
}

static const R_CallMethodDef CallEntries[] = {
  {"c_fast_ema", (DL_FUNC) &c_fast_ema, 2},
  {NULL, NULL, 0}
};

void R_init_fastpkg(DllInfo *dll) {
  R_registerRoutines(dll, NULL, CallEntries, NULL, NULL);
  R_useDynamicSymbols(dll, FALSE);
  R_forceSymbols(dll, TRUE);
}
```

## 3. FFI C++ Hiện đại: `Rcpp` vs `cpp11` và Bài toán `longjmp` Unwind Safety

Viết mã C thuần với `PROTECT()`/`UNPROTECT()` dễ rò rỉ ngăn xếp bảo vệ khi hàm có nhiều nhánh thoát sớm. Hai thư viện C++ thống trị hệ sinh thái R giải quyết điều này theo hai hướng khác nhau:

- **`Rcpp`** (hơn 2.800 gói CRAN phụ thuộc): Cung cấp ánh xạ 1-1 cực giàu tính năng (`NumericVector`, `DataFrame`, `List`, `Rcpp::Sugar`, tích hợp đại số tuyến tính `RcppArmadillo` và `RcppEigen`) và sinh mã keo `.Call()` tự động qua attribute `// [[Rcpp::export]]`. Tuy nhiên, `Rcpp` mang một rủi ro tinh tế ở tầng ABI: cơ chế lỗi của R dùng C `longjmp()` (bỏ qua C++ stack unwinding!). Nếu một hàm R API phát lỗi bên trong hàm C++ có biến cục bộ như `std::vector` hay `std::mutex`, destructor C++ sẽ **không bao giờ chạy**, gây rò rỉ bộ nhớ hoặc deadlock.
- **`cpp11`** (Posit phát triển, thay thế `Rcpp` trong hầu hết gói Tidyverse/Arrow mới): Thiết kế **header-only**, phân biệt rõ kiểu chỉ đọc (`cpp11::doubles`, không bao giờ vô tình sửa `SEXP` đang chia sẻ!) với kiểu ghi (`cpp11::writable::doubles`), tích hợp trực tiếp hỗ trợ ALTREP, và quan trọng nhất là **bảo vệ mọi lời gọi R C API bằng `R_UnwindProtect`** — biến `longjmp` của R thành ngoại lệ C++ chuẩn để chạy đầy đủ mọi destructor trước khi trả điều khiển về R.

```cpp
// src/rolling_cpp11.cpp — An toàn bộ nhớ, unwind-safe và tôn trọng Copy-on-Modify
#include <cpp11.hpp>
#include <vector>
#include <cmath>
using namespace cpp11;

[[cpp11::register]]
writable::doubles rolling_rms_cpp11(doubles x, int window) {
  if (window <= 0) stop("`window` phải > 0");
  R_xlen_t n = x.size();
  writable::doubles out(n);

  // Destructor của std::vector được bảo đảm chạy ngay cả khi R ngắt bằng Ctrl+C / Rf_error
  std::vector<double> sq_prefix(static_cast<size_t>(n) + 1, 0.0);
  for (R_xlen_t i = 0; i < n; ++i) {
    double v = x[i];
    sq_prefix[i + 1] = sq_prefix[i] + (std::isnan(v) ? 0.0 : v * v);
  }

  for (R_xlen_t i = 0; i < n; ++i) {
    if (i + 1 < window) {
      out[i] = NA_REAL;
    } else {
      double sum_sq = sq_prefix[i + 1] - sq_prefix[i + 1 - window];
      out[i] = std::sqrt(sum_sq / static_cast<double>(window));
    }
  }
  return out;
}
```

## 4. Rust FFI thế hệ 2026: `extendr` & `savvy` với Song song hóa `rayon`

Trong giai đoạn 2024–2026, **Rust** đã trở thành ngôn ngữ mở rộng native tăng trưởng nhanh nhất trong hệ sinh thái R (tiêu biểu là `polars`/`tidypolars`, `hellorust`, `prqlr`, `b64`, `arcgisutils`). Framework dẫn đầu là **`extendr`** (cùng lựa chọn tối giản hơn là **`savvy`**), mang lại các đặc tính vượt trội so với C/C++ truyền thống:

- **Zero-copy slice borrowing & Memory Safety**: `extendr` ánh xạ trực tiếp buffer `REALSXP` của R thành Rust slice `&[f64]` (bất biến, đảm bảo quy tắc Copy-on-Modify ngay tại compile-time bởi borrow checker!) và tạo mã keo C/.Call tự động qua macro `#[extendr]`.
- **Fearless Data Parallelism với `rayon`**: Chỉ cần lấy slice thuần `&[f64]` trên luồng chính rồi chạy `.par_iter()`, lập trình viên tận dụng ngay toàn bộ số nhân CPU mà trình biên dịch Rust kiểm chứng tĩnh không có data race — không bao giờ vô tình gọi R API từ luồng con vì kiểu `Robj` không cài đặt trait `Send`/`Sync`!

```rust
// src/rust/src/lib.rs — Mở rộng R bằng Rust (extendr + rayon multi-core)
use extendr_api::prelude::*;
use rayon::prelude::*;

/// Tính tổng chuẩn L2 song song đa nhân trên ma trận cột lưu dạng vector phẳng
/// @export
#[extendr]
fn parallel_col_l2(mat_vals: &[f64], nrow: i32, ncol: i32) -> Result<Vec<f64>> {
    if nrow <= 0 || ncol <= 0 {
        return Err(Error::Other("nrow và ncol phải > 0".into()));
    }
    let nr = nrow as usize;
    let nc = ncol as usize;
    if mat_vals.len() != nr * nc {
        return Err(Error::Other("Kích thước buffer không khớp nrow * ncol".into()));
    }

    // Slice &[f64] là Sync thuần túy, hoàn toàn tách rời R runtime -> an toàn 100% với rayon
    let norms: Vec<f64> = (0..nc)
        .into_par_iter()
        .map(|col| {
            let start = col * nr;
            let slice = &mat_vals[start..start + nr];
            slice.iter()
                .filter(|v| !v.is_nan())
                .map(|v| v * v)
                .sum::<f64>()
                .sqrt()
        })
        .collect();

    Ok(norms)
}

extendr_module! {
    mod fastmath;
    fn parallel_col_l2;
}
```

Kiến trúc hai tầng này — **R cho biểu đạt thống kê, điều phối pipeline và song song hóa thô (`mirai`/`future`); C++/Rust (`cpp11`/`extendr`) cho thuật toán lõi CPU-bound và đa luồng mịn (`rayon`/OpenMP)** — chính là công thức chuẩn giúp các hệ thống R hiện đại đạt hiệu năng ngang ngửa mã native. Tuy nhiên, kiến trúc nào cũng đi kèm cái giá phải trả. Chương 6 sẽ phản biện thẳng thắn những đánh đổi cốt lõi, nợ lịch sử và ngưỡng gãy của R trong bức tranh công nghệ 2026.
