# Chương 0: Cẩm nang Cú pháp Thực tế R — Từ Số 0 đến Tự viết Chương trình

R (phiên bản hiện đại 4.4+) là ngôn ngữ chuyên dụng cho thống kê, phân tích dữ liệu và tính toán khoa học, đồng thời đủ gọn để viết script tự động hóa. Nếu bạn chưa từng viết code hoặc chuyển từ Python/JS/Java/C sang, hãy nhớ hai quy tắc nền tảng của R ngay từ đầu:

1. **Mọi giá trị đều là vector**: Một con số đơn lẻ như `5` thực chất là vector độ dài 1. Nhờ đó bạn có thể cộng, nhân, so sánh cả dãy nghìn phần tử chỉ bằng một biểu thức mà không cần vòng lặp.
2. **Chỉ số đếm từ `1`**: Phần tử đầu tiên của vector hay bảng dữ liệu luôn nằm ở vị trí `1` (không phải `0`).

Chương này giúp bạn hiểu **từng ký hiệu làm gì** qua ví dụ chạy được ngay, trước khi tìm hiểu cơ chế bộ nhớ và runtime ở Chương 1–6.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Script R chạy tuần tự từ trên xuống dưới: **không cần hàm `main()`**, không cần class bọc ngoài và **không cần dấu `;`** cuối dòng.

- **Cách chạy**: Lưu code thành file `.R` rồi chạy `Rscript app.R` trong terminal (có thể truyền tham số `Rscript app.R An 25`), hoặc chạy tương tác từng dòng trong REPL `R` / **Positron** / **RStudio** (`Ctrl+Enter`).
- **Comment**: Dùng `#` cho chú thích một dòng (mọi chữ sau `#` bị bỏ qua). R **không có** `/* ... */`; muốn ghi chú nhiều dòng, đặt `#` ở đầu mỗi dòng.
- **Xuất dữ liệu**: `print(x)` in giá trị kèm chỉ số `[1]` (hợp để debug); `cat(..., "\n")` in văn bản sạch cho người dùng (tự thêm `"\n"` để xuống dòng); `sprintf()` định dạng chuỗi theo mẫu (`%s` chuỗi, `%d` số nguyên, `%.2f` số thực 2 chữ số thập phân).
- **Nhập dữ liệu**: `commandArgs(trailingOnly = TRUE)` đọc tham số dòng lệnh; `readline(prompt = "...")` hỏi người dùng khi chạy tương tác.

```r
# Lưu thành chao_hoi.R và chạy: Rscript chao_hoi.R An 25

args <- commandArgs(trailingOnly = TRUE)  # Lấy các đối số sau tên file script

# Ưu tiên lấy tên từ tham số CLI; nếu chạy tương tác thì hỏi, ngược lại dùng mặc định
ten <- if (length(args) >= 1L) {
  args[1L]
} else if (interactive()) {
  readline(prompt = "Nhập tên của bạn: ")
} else {
  "Bạn mới"
}

tuoi <- if (length(args) >= 2L) as.integer(args[2L]) else 20L

print(ten)  # In dạng đối tượng R: [1] "An"
cat(sprintf("Xin chào %s! Năm sau bạn sẽ %d tuổi.\n", ten, tuoi + 1L))
```

Trong đoạn mã trên, `<-` là phép gán vào biến, `length(args)` đếm số phần tử và `1L` biểu thị số nguyên `1`.

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

R định kiểu động nên không cần khai báo kiểu trước. Quy ước chuẩn dùng **`<-`** để gán biến (`x <- 10`), còn dấu **`=`** dành cho truyền tham số theo tên trong hàm (`round(3.1415, digits = 2)`). Tên biến gồm chữ, số, `_` và `.` (không bắt đầu bằng số); dấu `.` trong tên như `max.retry` chỉ là ký tự thường, không phải truy cập thuộc tính. R không có từ khóa `const`: ta quy ước viết hoa tên hằng (`THUE_VAT <- 0.08`) và có thể khóa cứng bằng `lockBinding("THUE_VAT", environment())`.

| Kiểu dữ liệu | Ví dụ | Ý nghĩa thực tế |
| :--- | :--- | :--- |
| `double` (`numeric`) | `3.14`, `100` | Số thực (mặc định của mọi số thường) |
| `integer` | `42L`, `-7L` | Số nguyên (thêm hậu tố `L`) |
| `logical` | `TRUE`, `FALSE` | Đúng/sai (tránh viết tắt `T`/`F`) |
| `character` | `"Hà Nội"`, `r"(C:\Data)"` | Chuỗi; `r"(...)"` không cần thoát `\` |
| `NA` | `NA`, `NA_real_` | Dữ liệu thiếu (kiểm tra bằng `is.na()`) |
| `NULL` | `NULL` | Đối tượng rỗng độ dài 0 (`is.null()`) |
| `NaN` / `Inf` | `0 / 0`, `1 / 0` | Vô định (`NaN`) hoặc vô cực (`Inf`) |

Mọi phép tính với `NA` đều cho ra `NA`. Để chuyển đổi kiểu tường minh, dùng `as.integer()`, `as.numeric()`, `as.character()` và `as.logical()`.

```r
# Biến, hằng số, kiểu dữ liệu, giá trị thiếu NA/NULL và ép kiểu
ten_sp   <- "Bàn phím cơ"                # character
so_luong <- 3L                           # integer (nhờ hậu tố L)
don_gia  <- 1250000                      # double (mặc định)
con_hang <- TRUE                         # logical
duong_dan <- r"(C:\Users\Giang\log.csv)" # Raw string (R 4.0+)

THUE_VAT <- 0.08
lockBinding("THUE_VAT", environment())   # Khóa biến: sửa lại sẽ báo lỗi runtime

cat("Kiểu:", typeof(don_gia), "và", typeof(so_luong), "\n")
so_thuc  <- as.numeric("45.5")           # "45.5" -> 45.5
so_nguyen <- as.integer(so_thuc)         # 45.5 -> 45L

diem_thi <- c(8.5, NA, 9.0)
cat("Có NA?", any(is.na(diem_thi)), "| Tổng:", sum(diem_thi, na.rm = TRUE), "\n")
if (is.null(NULL)) cat("NULL biểu thị đối tượng không tồn tại.\n")
```

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

- **Số học**: `+`, `-`, `*`, `/`, `^` (lũy thừa, `2^3 = 8`), `%%` (chia dư, `10 %% 3 = 1`), `%/%` (chia nguyên, `10 %/% 3 = 3`). Tất cả tự động chạy trên từng phần tử của vector.
- **So sánh**: `==`, `!=`, `<`, `<=`, `>`, `>=`, và **`%in%`** (kiểm tra thuộc tập: `"vn" %in% c("vn", "jp")` -> `TRUE`).
- **Logic**: **`&&`** và **`||`** kiểm tra một điều kiện đơn và dừng sớm — **luôn dùng trong `if (...)`**. Ngược lại, **`&`** và **`|`** đối chiếu từng phần tử giữa hai vector (dùng để lọc dữ liệu; R 4.2+ báo lỗi nếu đưa vector dài > 1 vào `if`). **`!`** là phủ định.
- **Rẽ nhánh**: `if (...) { ... } else if (...) { ... } else { ... }` (lưu ý `else` phải nằm **cùng dòng** với dấu `}` ngay trước nó). Dùng `ifelse(cond, yes, no)` cho vector, và `switch(key, ...)` khi chọn nhiều nhánh theo tên.
- **Vòng lặp**: `for (i in seq_along(v))` (dùng `seq_along(v)` thay cho `1:length(v)` để tránh lặp sai khi `v` rỗng), `while (cond)`, `repeat { ... if (...) break }`. Dùng `break` để thoát vòng lặp và `next` để sang lượt tiếp theo (như `continue`).

**Khi nào chọn cách nào?** Ưu tiên phép toán vector hóa hoặc `sapply()`/`lapply()` khi biến đổi độc lập từng phần tử vì gọn và nhanh; dùng `for`/`while` khi bước sau phụ thuộc bước trước hoặc cần `break`.

```r
# Toán tử, if/else, ifelse, switch, for/while và next/break
muc_tieu <- c(100, 250, 80, 310)
dat_chuan <- muc_tieu >= 100 & muc_tieu <= 300
cat("Số mục đạt chuẩn:", sum(dat_chuan), "\n")

diem <- 8.2
xep_loai <- if (diem >= 8.5 && !is.na(diem)) {
  "Xuất sắc"
} else if (diem >= 6.5) {
  "Khá"
} else {
  "Cần cố gắng"
}

nhan <- ifelse(muc_tieu >= 200, "Cao", "Thấp")
quyen <- switch("editor", admin = "Toàn quyền", editor = "Chỉnh sửa", "Chỉ xem")
cat(xep_loai, "|", quyen, "| Nhãn:", nhan, "\n")

tong <- 0
for (i in seq_along(muc_tieu)) {
  if (muc_tieu[i] < 100) next        # Bỏ qua lượt hiện tại (giống continue)
  tong <- tong + muc_tieu[i]
  if (tong >= 400) {
    cat("Chạm ngưỡng 400 tại vị trí", i, "\n")
    break
  }
}

lan <- 1L
while (lan <= 2L) { cat("Thử lần", lan, "\n"); lan <- lan + 1L }
```

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hàm được tạo bằng `function(...) { ... }` và gán tên qua `<-`. R tự động trả về **biểu thức cuối cùng** trong thân hàm; chỉ dùng `return(...)` khi cần thoát sớm (early return).

- **Tham số mặc định & đặt tên**: `f <- function(gia, vat = 0.08)` cho phép truyền theo vị trí hoặc đảo thứ tự kèm tên `f(vat = 0.1, gia = 100)`.
- **Tham số biến thiên `...`**: Gom các đối số phụ để chuyển tiếp vào hàm bên trong (như `na.rm = TRUE`).
- **Lambda `\(x) ...` & Native Pipe `|>`** (R 4.1+): `\(x)` viết gọn hàm ẩn danh; `|>` chuyền kết quả bên trái làm đối số đầu cho hàm bên phải (dùng `_` từ R 4.2+ nếu cần chuyền vào tham số khác).
- **Closure đơn giản**: Hàm có thể trả về một hàm con ghi nhớ cấu hình đã truyền.

```r
# Hàm, tham số mặc định, `...`, lambda `\(x)`, pipe `|>` và closure
tinh_gia <- function(gia_goc, giam_pct = 0, vat = 0.08) {
  if (gia_goc < 0) return(NA_real_)      # Thoát sớm nếu dữ liệu không hợp lệ
  gia_goc * (1 - giam_pct / 100) * (1 + vat)
}
cat("Giá bán:", tinh_gia(200000, giam_pct = 15), "\n")

thong_ke <- function(x, ...) c(tb = mean(x, ...), lech = sd(x, ...))
print(thong_ke(c(10, 20, NA, 30), na.rm = TRUE))

# Chuỗi xử lý trái -> phải với native pipe `|>` và lambda `\(x)`
ket_qua <- c(-5, 12.345, 8.912, 24.678) |>
  (\(v) v[v > 0])() |>
  sapply(\(x) round(x * 1.1, 2)) |>
  sort(decreasing = TRUE)
cat("Qua pipe:", ket_qua, "\n")

# Dùng placeholder `_` cho tham số đặt tên không nằm ở vị trí đầu (R 4.2+)
ten_moi <- c("file_1.R", "file_2.R") |> gsub("\\.R$", ".txt", x = _)
cat("Đổi đuôi:", ten_moi, "\n")

# Closure tạo bộ chuyển tiền theo tỷ giá cố định
tao_bo_doi <- function(ty_gia) \(usd) round(usd * ty_gia, 0)
usd_to_vnd <- tao_bo_doi(25400)
cat("15 USD =", usd_to_vnd(15), "VND\n")
```

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

R gói gọn hầu hết cấu trúc dữ liệu thường nhật vào **4 nhóm chính**:

1. **Vector (`c(...)`)**: Mảng 1 chiều cùng kiểu. Đọc từ `1` (`v[1]`), cắt đoạn (`v[2:4]`), lọc điều kiện (`v[v > 10]`), và **xóa bằng chỉ số âm** (`v[-1]`).
2. **Named List (`list(...)`)**: Đóng vai trò Dictionary / Map / Record chứa nhiều kiểu khác nhau. Quy tắc bắt buộc: `u["ten"]` trả về *hộp `list`*, còn **`u[["ten"]]`** hoặc **`u$ten`** mới lấy **giá trị thật bên trong**; gán `u$khoa <- NULL` để xóa khóa.
3. **Thao tác Tập hợp (Set)**: Dùng trực tiếp trên vector với `unique()`, `union()`, `intersect()`, `setdiff()`.
4. **`data.frame(...)`**: Bảng 2 chiều gồm các cột vector cùng độ dài. Đọc cột qua `df$cot` hoặc `df[["cot"]]`; lọc dòng qua `df[df$diem >= 8, ]`.

```r
# CRUD trên Vector, Set, Named List và Data Frame
diem <- c(7.5, 8.0, 9.5, 6.0)
diem[4L] <- 7.0                # Sửa vị trí 4
diem <- c(diem, 8.5)[-2L]      # Thêm 8.5 vào cuối rồi xóa vị trí 2
cat("Vector:", diem, "\n")

nhom_a <- c("sql", "r", "python", "r"); nhom_b <- c("r", "rust", "go")
cat("Giao:", intersect(nhom_a, nhom_b), "| Hiệu:", setdiff(nhom_a, nhom_b), "\n")

user <- list(ten = "Minh", tuoi = 28L, ky_nang = c("R", "SQL"))
user$tuoi <- 29L; user$email <- "minh@example.com"  # Cập nhật và thêm khóa
user$email <- NULL                                   # Xóa khóa `email`
cat("Khóa còn lại:", names(user), "| Kỹ năng 1:", user[["ky_nang"]][1L], "\n")

sv <- data.frame(ten = c("An", "Bình", "Chi"), diem = c(8.8, 6.9, 9.2))
sv$dat <- sv$diem >= 8.0                             # Thêm cột mới
print(sv[sv$dat, c("ten", "diem")])                  # Lọc các dòng đạt chuẩn
sv$dat <- NULL                                       # Xóa cột tạm
```

### Xử lý chuỗi (String Manipulation) cơ bản

Lưu ý `s[1:3]` lấy 3 *chuỗi* đầu của vector, không cắt ký tự bên trong chuỗi! Để cắt ký tự phải dùng `substr(s, start, stop)`.

```r
# Làm sạch, đếm ký tự, cắt, tách, ghép và thay thế chuỗi bằng Base R
tho <- "   Lập trình R: Gọn gàng, Hiệu quả!   "
sach <- trimws(tho)                          # Xóa khoảng trắng hai đầu
cat("Số ký tự:", nchar(sach), "| Tiền tố:", substr(sach, 1L, 11L), "\n")

cac_o <- trimws(strsplit("An, 25, Hà Nội", ",", fixed = TRUE)[[1L]])
cat("Ghép lại:", paste(cac_o, collapse = " | "), "\n")

ma_don <- c("ORD-2026-01", "ERR-99", "ORD-2026-02")
hop_le <- grepl("^ORD-\\d{4}-", ma_don)      # Tìm mẫu regex -> TRUE FALSE TRUE
cat("Đổi mã:", gsub("ORD-", "INV-", ma_don[hop_le]), "\n")
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Dùng `1:length(v)` trong vòng lặp `for`**: Nếu `v` rỗng, `1:0` lặp ngược 2 lần gây lỗi. **Sửa**: Luôn dùng `seq_along(v)` hoặc `seq_len(n)`.
2. **Đặt `else` ở đầu dòng mới**: Viết `if (ok) "A"` rồi xuống dòng `else "B"` ngoài `{}` gây lỗi cú pháp. **Sửa**: Luôn bọc `{ ... }` và viết `} else {` cùng một dòng.
3. **So sánh `x == NA`**: Luôn trả về `NA` khiến `if` bị sập. **Sửa**: Dùng `is.na(x)`.
4. **Nhầm `length(s)` với `nchar(s)`**: `length("abc")` là `1` (1 chuỗi), còn `nchar("abc")` là `3` (3 ký tự).
5. **Viết tắt `T` / `F`**: Có thể bị gán đè thành số. **Sửa**: Luôn viết đủ `TRUE` / `FALSE`.
6. **Nhầm `df["cot"]` với `df[["cot"]]` / `df$cot`**: `[` luôn giữ nguyên vỏ bảng/list, còn `[[` và `$` mới lấy thẳng vector bên trong.
:::

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

- **Tách file & Dùng Package**: Gọi `source("utils.R")` để nạp hàm từ file khác. Với gói ngoài, cài bằng `install.packages("pkg")` (hoặc `pak::pkg_install("pkg")`), nạp bằng `library(pkg)`, hoặc gọi trực tiếp qua `pkg::fn()` (ví dụ `stats::median(x)`) để tránh trùng tên. Đọc/ghi CSV nhanh bằng `read.csv()` và `write.csv(..., row.names = FALSE)`.
- **Xử lý lỗi**: Chủ động dừng bằng `stop("...")`, phát cảnh báo bằng `warning("...")`, bắt lỗi và trả về giá trị dự phòng bằng `tryCatch(..., error = function(e) ..., finally = ...)`, và dọn tài nguyên khi thoát hàm bằng `on.exit(...)`.

```r
# Namespace `pkg::fn`, dọn dẹp `on.exit()` và bắt lỗi `tryCatch()`
cat("Trung vị:", stats::median(c(12, 15, 19, 22, 100)), "\n")

chia_an_toan <- function(a, b) {
  on.exit(cat("[Log] Kết thúc hàm chia.\n"), add = TRUE)
  if (!is.numeric(a) || !is.numeric(b)) stop("Phải truyền vào số.")
  if (b == 0) stop("Không thể chia cho 0.")
  a / b
}

kq <- tryCatch(chia_an_toan(10, 0), error = function(e) {
  cat("Đã bắt lỗi:", conditionMessage(e), "\n")
  NA_real_
})
cat("Giá trị trả về:", kq, "\n")
```

### Bài tập tổng hợp hoàn chỉnh: Phân tích Nhật ký Chi tiêu

Chương trình tự chạy dưới đây (thuần Base R) kết hợp tách chuỗi, kiểm tra lỗi từng dòng bằng `tryCatch()`, gom bản ghi vào `list`/`data.frame`, tổng hợp theo nhóm và in báo cáo chuẩn:

```r
# Mini-program: Phân tích & tổng hợp nhật ký chi tiêu từ dữ liệu thô
parse_row <- function(line) {
  parts <- trimws(strsplit(trimws(line), "|", fixed = TRUE)[[1L]])
  if (length(parts) != 3L) stop("Thiếu cột (cần DanhMuc|SoTien|GhiChu)")
  amt <- suppressWarnings(as.numeric(parts[2L]))
  if (is.na(amt) || amt <= 0) stop("Số tiền không hợp lệ: ", parts[2L])
  list(cat = tolower(parts[1L]), amt = amt, note = parts[3L])
}

summarize_expenses <- function(lines) {
  rows <- list()
  errors <- 0L
  for (i in seq_along(lines)) {
    txt <- trimws(lines[i])
    if (nchar(txt) == 0L || startsWith(txt, "#")) next
    res <- tryCatch(list(ok = TRUE, val = parse_row(txt)), error = function(e) {
      list(ok = FALSE, msg = conditionMessage(e))
    })
    if (res$ok) { rows[[length(rows) + 1L]] <- res$val } else {
      errors <- errors + 1L
      cat(sprintf("[Cảnh báo dòng %d] %s\n", i, res$msg))
    }
  }
  if (length(rows) == 0L) stop("Không có dữ liệu hợp lệ.")
  df <- data.frame(
    category = sapply(rows, \(r) r$cat),
    amount   = sapply(rows, \(r) r$amt)
  )
  totals <- aggregate(amount ~ category, data = df, FUN = sum)
  totals <- totals[order(-totals$amount), ]
  cat("\n=== TỔNG HỢP CHI TIÊU ===\n")
  for (k in seq_len(nrow(totals))) {
    cat(sprintf("- %-10s : %10.0f VND\n", totals$category[k], totals$amount[k]))
  }
  cat(sprintf("Tổng: %.0f VND (%d hợp lệ, %d lỗi)\n", sum(df$amount), nrow(df), errors))
}

logs <- c("# Tháng 12", "An_Uong | 85000 | Cơm trưa", "Di_Chuyen|45000|Xe buýt",
          "An_Uong | sai_so | Lỗi nhập", "An_Uong | 35000 | Cà phê", "Hoa_Don | 320000 | Internet")
summarize_expenses(logs)
```

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Bảng dưới đây tổng hợp các mẫu cú pháp R hiện đại (4.1–4.4+) kèm giải nghĩa ngắn gọn để bạn tra cứu và viết mã ngay mà không cần quay lại các mục trên.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi chạy & quản lý gói (`CLI`) | `Rscript app.R arg1` / `R` / `install.packages("pkg")` | Chạy script `.R` từ terminal, mở REPL hoặc cài gói (có thể dùng `pak::pkg_install`) |
| Chú thích mã nguồn (*Comment*) | `# Ghi chú một dòng` | Trình thông dịch bỏ qua phần sau `#`; R không có cú pháp `/* ... */` nhiều dòng |
| Nhập tệp & gọi gói/mô-đun | `source("utils.R")` / `library(pkg)` / `pkg::fn(x)` | Nạp script khác, nạp toàn bộ gói hoặc gọi đích danh `pkg::fn` để tránh trùng tên |
| Tạo biến & gán giá trị | `x <- 42` / `ten <- "An"` | Kiểu động không cần khai báo trước; quy ước dùng `<-` (chỉ dùng `=` cho đối số hàm) |
| Khai báo hằng số | `VAT <- 0.08; lockBinding("VAT", environment())` | R không có `const`; quy ước đặt tên HOA và khóa biến bằng `lockBinding()` |
| Kiểu cơ bản & kiểm tra rỗng | `3.14` (`double`), `42L` (`integer`), `TRUE`, `"text"`, `NA`, `NULL` | Số thường mặc định là `double` (thêm `L` thành nguyên); kiểm tra thiếu bằng `is.na(x)` / `is.null(x)` |
| Ép kiểu dữ liệu tường minh | `as.integer("42")` / `as.numeric(x)` / `as.character(x)` | Chuyển đổi kiểu tường minh giữa chuỗi, số nguyên, số thực và logic |
| Nhập / Xuất & định dạng chuỗi (`I/O`) | `readline("Nhập: ")` / `cat(sprintf("%s: %.1f\n", s, v))` | Đọc chuỗi từ bàn phím; `cat(sprintf(...))` in sạch không kèm `[1]`, còn `print(x)` để debug |
| Xử lý chuỗi phổ biến | `trimws(s)` / `substr(s, 1L, 3L)` / `strsplit(s, ",")[[1L]]` / `paste(v, collapse = ", ")` | Làm sạch khoảng trắng, lấy đoạn con (đếm từ `1`), tách thành vector và nối chuỗi |
| Rẽ nhánh `if / else` & `switch` | `if (a > 0 && b > 0) { ... } else { ... }` / `switch(k, a = 1, b = 2, 0)` | Dùng `&&`/`\|\|` cho điều kiện đơn trong `if`; giữ `} else {` cùng dòng; `switch` chọn theo khóa |
| Rẽ nhánh vector hóa | `ifelse(v >= 5, "Đạt", "Trượt")` / `v[v > 10 & !is.na(v)]` | Dùng `&`/`\|` đối chiếu từng phần tử vector và `ifelse` biến đổi hàng loạt |
| Vòng lặp (`for` & `while`) | `for (i in seq_along(v)) { ... }` / `while (cond) { ... }` | Dùng `seq_along(v)` thay `1:length(v)` tránh lỗi vector rỗng; hỗ trợ `next` và `break` |
| Định nghĩa hàm & thoát sớm | `f <- function(a, vat = 0.08, ...) { if (a < 0) return(NA); a * (1 + vat) }` | Tự trả về biểu thức cuối cùng; dùng `return()` khi thoát sớm; `...` chuyển tiếp đối số phụ |
| Hàm ẩn danh (`Lambda`) & Pipe | `\(x) x * 2` / `v \|> sapply(\(x) round(x, 1))` | Cú pháp lambda `\(x)` (R 4.1+) kết hợp `\|>` chuyền kết quả sang trái hàm kế (dùng `_` nếu khác vị trí 1) |
| Vector & Tập hợp (`Set`) | `v <- c(10, 20, 30); v[1]; v[-1]` / `intersect(a, b)` | Chỉ mục bắt đầu từ `1`; `v[-1]` bỏ phần tử đầu; `unique`, `union`, `intersect`, `setdiff` xử lý tập hợp |
| Từ điển / Bản ghi (`Named List`) | `u <- list(ten = "An", tuoi = 25L); u[["ten"]]; u$k <- NULL` | Chứa đa kiểu; dùng `[[...]]` hoặc `$` lấy thẳng giá trị; gán `NULL` để xóa khóa |
| Bảng dữ liệu (`Data Frame`) | `df <- data.frame(ten = c("An", "Bình"), diem = c(8, 9)); df[df$diem >= 8, ]` | Bảng 2 chiều gồm các cột vector cùng độ dài; truy xuất cột qua `df$cot` hoặc `df[["cot"]]` |
| Kiểu tự định nghĩa (`S3` Record) | `u <- structure(list(ten = "An", diem = 9), class = "Student")` | Tạo đối tượng S3 gọn nhẹ bằng cách gắn thuộc tính `class` cho `list` (S4/R6/S7 học sâu ở Chương 2) |
| Xử lý lỗi & dọn tài nguyên | `tryCatch(fn(), error = \(e) NULL, finally = ...)` / `stop("Lỗi")` / `on.exit(...)` | Bắt ngoại lệ trả giá trị dự phòng, phát lỗi chủ động bằng `stop()` và dọn tài nguyên khi thoát hàm |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã nắm vững cú pháp nền tảng ở Chương 0:
- **Chương 1** đào sâu bản chất ngôn ngữ: cơ chế *Copy-on-Modify*, bảng ép kiểu ngầm của `c()`, và cách R đánh giá đối số lười (*lazy evaluation*).
- **Chương 2** khám phá các tính năng đặc trưng của R: 4 mô hình OOP (`S3`, `S4`, `R6`, `S7`), *Non-Standard Evaluation* và xử lý bảng triệu dòng bằng `data.table`.
- **Chương 3** hướng dẫn quy trình kỹ nghệ chuẩn 2026: hệ thống điều kiện `rlang`, đóng gói Package + `NAMESPACE`, quản lý phụ thuộc bằng `pak`/`renv`, định dạng với `Air` và kiểm thử `testthat`.
- **Chương 4–6** phân tích tầng hệ thống bên dưới: bố cục bộ nhớ C, đồng thời hóa (`mirai`/`future`), giao tiếp C++/Rust (`cpp11`/`extendr`) và các đánh đổi hiệu năng thực tế.
:::
