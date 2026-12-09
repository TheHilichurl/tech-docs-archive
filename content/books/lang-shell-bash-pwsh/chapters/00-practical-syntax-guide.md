# Chương 0: Cẩm nang Cú pháp Thực tế Bash & PowerShell — Từ Số 0 đến Tự viết Chương trình

Nếu bạn từng mở terminal và tự hỏi *"những dòng có dấu `$`, cặp ngoặc `[[ ... ]]` hay từ khóa `param(...)` dùng để làm gì?"*, chương này dành cho bạn. Thay vì đi ngay vào nhân hệ điều hành hay bộ nhớ (nội dung Chương 1–6), ta tập trung vào thực hành: **hiểu từng ký tự làm gì, phân biệt hai shell phổ biến nhất và tự viết chạy được chương trình hoàn chỉnh ngay**.

Tài liệu bao phủ song song hai shell chuẩn 2026:
- **Bash (POSIX / GNU Bash 5.2–5.3)**: mặc định trên Linux, macOS (script), WSL và Git Bash. Bash coi dữ liệu là **văn bản thuần** và cực kỳ chặt chẽ về dấu cách.
- **PowerShell (7.4–7.5, lệnh `pwsh`)**: shell đa nền tảng (Windows, Linux, macOS), cú pháp gần C#/Python, dùng `$` cho biến và truyền **đối tượng có kiểu**.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Cả Bash và PowerShell đều là **ngôn ngữ thông dịch**: lưu mã vào tệp văn bản rồi chạy trực tiếp, không cần biên dịch.

**Chạy tệp Bash (`.sh`):** Lưu mã vào `hello.sh` (kiểu xuống dòng **LF**), chạy `bash hello.sh` (hoặc truyền đối số: `bash hello.sh "DevOps"`). Muốn chạy trực tiếp `./hello.sh`, cấp quyền một lần bằng `chmod +x hello.sh`.

```bash
#!/usr/bin/env bash
# Chương trình Bash đầu tiên: lời chào & nhập xuất

: '
  Mẹo comment nhiều dòng trong Bash (dấu ":" là lệnh rỗng).
  Thực tế nên đặt dấu # đầu mỗi dòng cho dễ đọc.
'

echo "=== Chào mừng đến với Bash ==="
read -r -p "Nhập tên của bạn: " user_name   # -r giữ \, -p hiện lời nhắc
user_name="${user_name:-Bạn}"               # Rỗng thì gán mặc định "Bạn"
role="${1:-Học viên}"                       # $1 là đối số đầu tiên khi chạy lệnh
printf 'Xin chào %s! Vai trò: %s.\n' "$user_name" "$role"
```

**Giải thích từng ký hiệu:**
- `#!/usr/bin/env bash` (**shebang**): đặt ở dòng 1 để hệ điều hành biết chạy tệp bằng `bash`.
- `#`: comment 1 dòng — trình thông dịch bỏ qua phần sau `#`.
- `echo` & `printf`: cùng in ra màn hình, nhưng `printf` chèn biến (`%s` chuỗi, `%d` số nguyên) và xuống dòng (`\n`) chính xác hơn.
- `"$user_name"`: thêm `$` để lấy giá trị biến và **luôn bọc `""`** để tên có dấu cách không bị tách từ.

**Chạy tệp PowerShell (`.ps1`):** Lưu vào `hello.ps1` rồi chạy `pwsh ./hello.ps1` (nếu Windows chặn script lần đầu, chạy `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`).

```powershell
# Chương trình PowerShell đầu tiên: lời chào & nhập xuất

<#
  Comment nhiều dòng chuẩn PowerShell.
  Mọi văn bản giữa <# và #> đều bị bỏ qua.
#>

Write-Host "=== Chào mừng đến với PowerShell 7 ===" -ForegroundColor Cyan
$userName = Read-Host "Nhập tên của bạn"
if ([string]::IsNullOrWhiteSpace($userName)) { $userName = "Bạn" }

$yearInput = Read-Host "Bạn sinh năm nào (ví dụ 2000)?"
$birthYear = if ($yearInput) { [int]$yearInput } else { 2000 }
$age = (Get-Date).Year - $birthYear

Write-Output "Xin chào $userName! Bạn khoảng $age tuổi."
Write-Output ("Tóm tắt: Tên={0}, Tuổi={1}" -f $userName, $age)
```

**Điểm khác ở PowerShell:** Comment khối dùng `<# ... #>`; biến luôn bắt đầu bằng `$` và thoải mái đặt dấu cách quanh `=`. `Write-Host` in màu ra màn hình, `Write-Output` đẩy dữ liệu ra luồng kết quả; `$()` trong `""` hoặc `-f` giúp định dạng chuỗi gọn gàng.

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Quy tắc vàng trong Bash: **tuyệt đối không đặt khoảng trắng quanh dấu `=`** khi gán biến (`name="An"` đúng; `name = "An"` sai vì Bash tưởng `name` là tên lệnh). PowerShell thì đặt dấu cách tự do (`$name = "An"`).

Mặc định biến Bash là chuỗi; muốn tính số nguyên dùng `$(( ... ))` hoặc `declare -i`, số thập phân nhờ `awk`. PowerShell có sẵn kiểu thực sự (`[int]`, `[double]`, `[bool]`, `[string]`, `$null`).

```bash
#!/usr/bin/env bash
# Biến, hằng số, kiểu dữ liệu và chuyển đổi kiểu trong Bash

app_name="LogWatcher"
greeting="Xin chào $app_name"     # "" cho phép thay thế biến bên trong
literal='Biến là $app_name'        # '' giữ nguyên văn tự, không thay thế

readonly MAX_RETRY=3               # Hằng số: gán lại sẽ báo lỗi
declare -i count=10                # Đánh dấu số nguyên
count+=5                           # Cộng số học -> 15 (không thành "105")
next_retry=$(( MAX_RETRY + 1 ))    # $(( ... )) tính số nguyên -> 4

is_debug=true                      # Bash quy ước chuỗi "true"/"false" làm bool
env_mode="${APP_ENV:-development}" # Rỗng hoặc chưa đặt -> lấy "development"

total_kb=1536
size_mb=$(awk -v kb="$total_kb" 'BEGIN { printf "%.2f", kb / 1024 }') # Số thực

printf 'App=%s | Max=%d | Next=%d | Count=%d\n' "$app_name" "$MAX_RETRY" "$next_retry" "$count"
printf 'Debug=%s | Env=%s | Size=%s MB\n' "$is_debug" "$env_mode" "$size_mb"
```

**Bảng đối chiếu sang PowerShell 7:**

| Khái niệm | Bash | PowerShell 7 |
| :--- | :--- | :--- |
| Gán biến chuỗi | `name="An"` (cấm dấu cách) | `$name = "An"` |
| Hằng số | `readonly PI=3.14` | `Set-Variable -Name PI -Value 3.14 -Option Constant` |
| Số nguyên & Thực | `n=$(( 10 + 5 ))` / dùng `awk` | `[int]$n = 10 + 5` / `[double]$r = 7 / 2` |
| Đúng/Sai & Null | Chuỗi `"true"`/`"false"` / `""` | Kiểu thật `$true`/`$false` / `$null` |
| Ép kiểu & Mặc định | `$(( s + 1 ))` / `${x:-def}` | `[int]"42"` / `$x ?? "def"` (PS 7+) |

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

Vì `>` và `<` dùng để **ghi tệp** (`echo hi > log.txt`), Bash và PowerShell đều dùng từ khóa so sánh riêng:
- **Bash:** `[[ ... ]]` dùng `-eq`, `-ne`, `-lt`, `-le`, `-gt`, `-ge` cho số; `==`, `!=` cho chuỗi; `&&`, `||`, `!` cho logic. Muốn dùng `>`, `<`, `==` cho số, bọc vào `(( ... ))`.
- **PowerShell:** Dùng `-eq`, `-ne`, `-lt`, `-le`, `-gt`, `-ge` cho cả số và chuỗi; `-and`, `-or`, `-not` cho logic.

**Chọn cấu trúc phù hợp:** `if/elif/else` cho điều kiện phức tạp hoặc kiểm tra tệp; `case` (PS: `switch`) khi so khớp một biến với nhiều giá trị rời rạc; `for` khi biết trước số bước hoặc danh sách; `while` khi lặp theo trạng thái động hoặc đọc dòng tệp.

```bash
#!/usr/bin/env bash
# So sánh, rẽ nhánh và vòng lặp trong Bash

score=82
target_file="/etc/hosts"
cmd="start"

if [[ "$score" -ge 80 && "$score" -le 100 ]]; then
    grade="Xuất sắc"
elif [[ "$score" -ge 50 ]]; then
    grade="Đạt"
else
    grade="Cần cố gắng"
fi
printf 'Điểm %d -> %s\n' "$score" "$grade"

# Kiểm tra tệp (-f: tệp thường, -d: thư mục, -e: tồn tại)
if [[ -f "$target_file" ]]; then printf 'Có tệp: %s\n' "$target_file"; fi

# Rẽ nhánh nhiều giá trị (kết thúc mỗi nhánh bằng ;;)
case "$cmd" in
    start|restart) echo "Khởi động dịch vụ..." ;;
    stop)          echo "Dừng dịch vụ..." ;;
    *)             echo "Lệnh lạ: $cmd" ;;
esac

for (( i = 1; i <= 6; i++ )); do
    if (( i == 2 )); then continue; fi  # Bỏ qua vòng 2
    if (( i == 5 )); then break; fi     # Thoát hẳn ở vòng 5
    printf 'Bước #%d\n' "$i"
done

retries=3
while (( retries > 0 )); do
    printf 'Thử lại còn: %d\n' "$retries"
    retries=$(( retries - 1 ))
done
```

**Tương đương trong PowerShell 7:**
- Điều kiện: `if ($score -ge 80 -and $score -le 100) { "Xuất sắc" } elseif ($score -ge 50) { "Đạt" } else { "Cần cố gắng" }` (hoặc 3 ngôi `$g = ($score -ge 50) ? "Đạt" : "Trượt"`). Kiểm tra tệp: `Test-Path $targetFile -PathType Leaf`.
- `switch`: `switch ($cmd) { { $_ -in "start","restart" } { "Khởi động..."; break } default { "Lệnh lạ" } }` (thêm `break` để dừng sau nhánh khớp).
- Vòng lặp: `foreach ($x in $list) { ... }`, `for ($i = 1; $i -le 6; $i++) { ... }`, `while ($retries -gt 0) { ... }`; dùng `continue`/`break` tương tự.

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hàm trong **Bash** có 3 đặc thù quan trọng:
1. **Ngoặc tròn `()` luôn rỗng**: viết `fn() { ... }`, đọc tham số qua `$1`, `$2`, đếm qua `$#`, lấy tất cả qua `"$@"`.
2. **Luôn dùng `local`**: tránh làm biến trong hàm tràn ra toàn cục.
3. **`return` chỉ trả mã thoát (`0..255`)**: `0` = thành công, khác `0` = lỗi. Muốn trả chuỗi/dữ liệu, in bằng `printf` và hứng bằng `kq=$(ten_ham ...)`.

Ngược lại, **PowerShell** khai báo tham số có kiểu và mặc định trong `param(...)`, gọi theo tên (`-Port 8080`) và hỗ trợ hàm ẩn danh **ScriptBlock** (`{ param($x) $x * 2 }`).

```bash
#!/usr/bin/env bash
# Hàm, biến cục bộ và trả kết quả trong Bash

validate_port() {
    local port="$1"
    if [[ ! "$port" =~ ^[0-9]+$ ]] || (( port < 1 || port > 65535 )); then
        return 1                   # Mã lỗi (khác 0)
    fi
    return 0                       # Thành công
}

format_endpoint() {
    local host="${1:-localhost}"   # Mặc định nếu thiếu tham số 1
    local port="${2:-8080}"        # Mặc định nếu thiếu tham số 2
    printf 'http://%s:%s/health\n' "$host" "$port"
}

log_events() {
    local level="$1"
    shift                          # Bỏ $1 để "$@" chỉ còn các tin nhắn sau
    for msg in "$@"; do printf '[%s] %s\n' "$level" "$msg"; done
}

my_port=8080
if validate_port "$my_port"; then
    endpoint=$(format_endpoint "api.internal" "$my_port")
    printf 'Endpoint: %s\n' "$endpoint"
fi
log_events "INFO" "Nạp cấu hình" "Mở cổng $my_port"
```

**Tương đương trong PowerShell 7:**
- Khai báo hàm: `function Format-Endpoint { param([string]$HostName = "localhost", [int]$Port = 8080) return "http://${HostName}:${Port}/health" }`, gọi `$url = Format-Endpoint -HostName "api.internal" -Port 8080`.
- Bẫy đầu ra ngầm: mọi kết quả lệnh không gán biến trong hàm tự lọt vào đầu ra; hãy gán `$null = ...` hoặc nối `| Out-Null` cho lệnh phụ.
- Lambda / Closure: `$double = { param([int]$x) $x * 2 }`, gọi `& $double 21` (ra `42`). Thêm `.GetNewClosure()` nếu cần nhớ biến bên ngoài.

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Bash 4.0+ có mảng chỉ số `(...)` và từ điển `declare -A` (không có sẵn `Set`/`Tuple`; thường lọc trùng bằng khóa `declare -A` hoặc `sort -u`). PowerShell dùng trọn bộ sưu tập .NET: `@(...)`, `List[T]`, `@{...}` (Hashtable), `HashSet[T]` và `[PSCustomObject]@{...}`.

```bash
#!/usr/bin/env bash
# Mảng, Từ điển (Map) và Thao tác Chuỗi trong Bash

# --- Mảng chỉ số (CRUD) ---
services=("nginx" "postgres" "redis")
services+=("worker")               # Thêm cuối
services[1]="postgresql"           # Cập nhật vị trí 1
unset 'services[2]'                # Xóa "redis"
services=("${services[@]}")        # Đánh lại chỉ số liên tục
printf 'Có %d dịch vụ: %s\n' "${#services[@]}" "${services[*]}"

# --- Từ điển Khóa-Giá trị (Map) ---
declare -A ports=([nginx]=80 [postgresql]=5432)
ports[worker]=9000                 # Thêm mới
ports[nginx]=443                   # Sửa giá trị
[[ -v ports[postgresql] ]] && printf 'Cổng DB: %s\n' "${ports[postgresql]}"
unset 'ports[worker]'              # Xóa khóa
for svc in "${!ports[@]}"; do printf '  * %s -> %s\n' "$svc" "${ports[$svc]}"; done

# --- Xử lý chuỗi (Trim, Replace, Split, Join, Search) ---
raw="   api-01, api-02, api-03   "
trimmed="${raw#"${raw%%[![:space:]]*}"}"         # Cắt khoảng trắng đầu
trimmed="${trimmed%"${trimmed##*[![:space:]]}"}" # Cắt khoảng trắng cuối
replaced="${trimmed//api-/svc-}"                 # Đổi "api-" -> "svc-"

IFS=',' read -ra nodes <<< "$replaced"           # Tách chuỗi theo ','
for i in "${!nodes[@]}"; do nodes[$i]="${nodes[$i]// /}"; done

joined=$(IFS=';'; printf '%s' "${nodes[*]}")     # Nối mảng bằng ';'
printf 'Kết quả: %s\n' "$joined"
[[ "$joined" == *"svc-02"* ]] && echo "Tìm thấy svc-02!"
```

**Tương đương trong PowerShell 7:**
- **Mảng & Danh sách:** `@("nginx", "postgres")` (cố định) hoặc `$list = [System.Collections.Generic.List[string]]::new(@("nginx", "postgres"))` để dùng `.Add("worker")`, `$list[1] = "postgresql"`, `.Remove("nginx")`.
- **Map, Set & Record:** Map `$ports = @{ nginx = 80; postgres = 5432 }` (`$ports.ContainsKey("nginx")`, `$ports.Remove("nginx")`); Set `$tags = [System.Collections.Generic.HashSet[string]]@("prod", "api", "prod")`; Record `$node = [PSCustomObject]@{ Name = "api-01"; Port = 8080 }`.
- **Chuỗi:** `$raw.Trim()`, `$raw.Replace("api-", "svc-")`, `$raw.Contains("svc-02")`, `$nodes = $trimmed.Split(",") | ForEach-Object { $_.Trim() }`, nối mảng `$nodes -join "; "`.

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

**Tách tệp & Nạp module:**
- **Bash:** Lưu hàm chung vào `utils.sh`, lấy thư mục gốc bằng `SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"` rồi nạp bằng `source "$SCRIPT_DIR/utils.sh"`.
- **PowerShell:** Lưu vào `utils.ps1` rồi dot-source bằng `. "$PSScriptRoot/utils.ps1"`, hoặc đóng gói `.psm1` và gọi `Import-Module`.

**Bắt lỗi cơ bản:**
- **Bash:** Đặt `set -euo pipefail` đầu tệp (dừng khi lỗi `-e`, cấm biến chưa khai báo `-u`, bắt lỗi trong pipe `-o pipefail`). Dùng `if ! lenh; then ... fi` để tự xử lý lỗi.
- **PowerShell:** Đặt `Set-StrictMode -Version Latest` và `$ErrorActionPreference = 'Stop'`, rồi bọc mã nhạy cảm trong `try { ... } catch { Write-Warning $_.Exception.Message } finally { ... }`.

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Khoảng trắng quanh `=` trong Bash**: `count = 0` báo lỗi `command not found`. *Sửa:* Viết dính `count=0`.
2. **Quên ngoặc kép quanh biến Bash**: `cat $path` hỏng nếu đường dẫn có dấu cách. *Sửa:* Luôn bọc `"$path"`.
3. **Dùng `>` để so sánh trong PowerShell**: `$x > 10` sẽ **ghi đè ra tệp tên `10`**! *Sửa:* Dùng `-gt` (`$x -gt 10`) trong PS hoặc `[[ "$x" -gt 10 ]]` / `(( x > 10 ))` trong Bash.
4. **Dùng `return "ok"` trong hàm Bash**: Bash chỉ cho `return` số `0..255`. *Sửa:* In bằng `printf '%s\n' "ok"` và hứng `res=$(fn)`.
5. **`try/catch` PowerShell bỏ qua lỗi cmdlet**: Nhiều cmdlet mặc định không ngắt luồng. *Sửa:* Đặt `$ErrorActionPreference = 'Stop'` hoặc thêm `-ErrorAction Stop`.
6. **Xuống dòng CRLF trên Windows cho `.sh`**: Chạy ở Linux/WSL bị lỗi `bash\r: No such file or directory`. *Sửa:* Luôn chọn **LF** khi lưu tệp `.sh`.
:::

### Bài tập Tổng hợp Hoàn chỉnh: Bộ Phân tích Log & Cảnh báo Độ trễ

Cả hai chương trình dưới đây xử lý log CSV (`ngày,dịch_vụ,trạng_thái,độ_trễ_ms`), tự bỏ qua dòng lỗi mà không sập script, đếm theo trạng thái, lọc dịch vụ chậm (`>= 200ms`) và xuất báo cáo.

**Phiên bản Bash (`analyze_logs.sh`, chạy `bash analyze_logs.sh`):**

```bash
#!/usr/bin/env bash
# Phân tích log dịch vụ & xuất báo cáo cảnh báo
set -euo pipefail
readonly SLOW_MS=200

logs=(
    "2026-12-08,auth-api,OK,45"
    "2026-12-08,payment-db,ERR,540"
    "2026-12-08,dong-bi-hong-thieu-truong"
    "2026-12-08,cache-redis,WARN,210"
    "2026-12-08,search-api,OK,120"
)
declare -A counts=([OK]=0 [WARN]=0 [ERR]=0)
slow_services=()
skipped=0

process_entry() {
    local line="$1"
    local -a fields
    IFS=',' read -ra fields <<< "$line"
    if (( ${#fields[@]} != 4 )) || [[ ! "${fields[2]}" =~ ^(OK|WARN|ERR)$ ]] || [[ ! "${fields[3]}" =~ ^[0-9]+$ ]]; then
        printf '[CẢNH BÁO] Bỏ qua dòng lỗi: "%s"\n' "$line" >&2
        return 1
    fi
    local svc="${fields[1]}" status="${fields[2]}" ms="${fields[3]}"
    counts["$status"]=$(( ${counts["$status"]:-0} + 1 ))
    if (( ms >= SLOW_MS )); then
        slow_services+=("${svc}(${ms}ms)")
    fi
    return 0
}

for entry in "${logs[@]}"; do
    if ! process_entry "$entry"; then
        skipped=$(( skipped + 1 ))
    fi
done

printf '\n=== BÁO CÁO HỆ THỐNG ===\n'
for key in OK WARN ERR; do printf '  %-5s : %d\n' "$key" "${counts[$key]}"; done
printf '  Bỏ qua: %d dòng lỗi\n' "$skipped"
printf 'Chậm (>= %dms): %s\n' "$SLOW_MS" "${slow_services[*]:-Không có}"
```

**Phiên bản PowerShell 7 (`analyze_logs.ps1`, chạy `pwsh ./analyze_logs.ps1`):**

```powershell
# Phân tích log dịch vụ & xuất báo cáo cảnh báo (PowerShell 7)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$SlowMs = 200
$logs = @(
    "2026-12-08,auth-api,OK,45"
    "2026-12-08,payment-db,ERR,540"
    "2026-12-08,dong-bi-hong-thieu-truong"
    "2026-12-08,cache-redis,WARN,210"
    "2026-12-08,search-api,OK,120"
)
function Invoke-LogAnalysis {
    param([string[]]$Lines, [int]$ThresholdMs = 200)
    $counts = @{ OK = 0; WARN = 0; ERR = 0 }
    $slow = [System.Collections.Generic.List[string]]::new()
    $skipped = 0
    foreach ($line in $Lines) {
        try {
            $parts = $line.Split(',')
            if ($parts.Count -ne 4) { throw "Sai số cột" }
            $ms = [int]$parts[3]
            $status = $parts[2].Trim()
            if (-not $counts.ContainsKey($status)) { throw "Trạng thái lạ: $status" }
            $counts[$status]++
            if ($ms -ge $ThresholdMs) { $slow.Add("$($parts[1])(${ms}ms)") }
        } catch {
            Write-Warning "Bỏ qua dòng lỗi '$line': $($_.Exception.Message)"
            $skipped++
        }
    }
    return [PSCustomObject]@{ Counts = $counts; Slow = $slow; Skipped = $skipped }
}
$report = Invoke-LogAnalysis -Lines $logs -ThresholdMs $SlowMs
Write-Host "`n=== BÁO CÁO HỆ THỐNG ===" -ForegroundColor Green
foreach ($k in @('OK', 'WARN', 'ERR')) { Write-Host ("  {0,-5} : {1}" -f $k, $report.Counts[$k]) }
Write-Host "  Bỏ qua: $($report.Skipped) dòng lỗi"
$slowText = if ($report.Slow.Count -gt 0) { $report.Slow -join ', ' } else { 'Không có' }
Write-Host "Chậm (>= ${SlowMs}ms): $slowText"
```

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Tra cứu nhanh song song giữa **Bash (5.2–5.3)** và **PowerShell (`pwsh` 7.4–7.5)** — chú ý tuyệt đối dấu cách quanh `=`, ngoặc kép `"$var"` trong Bash và toán tử `-gt`/`-eq` thay cho `>`/`==`.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Kiểm tra tĩnh & cấp quyền (`CLI`) | `Bash: chmod +x app.sh && shellcheck app.sh` / `PS: Invoke-ScriptAnalyzer app.ps1` | Cấp quyền chạy cho `.sh` (xuống dòng **LF**) và kiểm tra bẫy cú pháp trước khi chạy |
| Chạy script & shebang (`CLI`) | `Bash: #!/usr/bin/env bash` + `bash app.sh` / `PS: pwsh ./app.ps1` | Thực thi trực tiếp không cần biên dịch; gõ `bash` hoặc `pwsh` để mở shell tương tác |
| Chú thích mã nguồn (`Comment`) | `Bash: # 1 dòng` / `PS: # 1 dòng` & `<# Nhiều dòng #>` | Cả hai dùng `#` cho 1 dòng; Bash nhiều dòng nên đặt `#` đầu từng dòng (hoặc `: ' ... '`) |
| Nhập thư viện / tệp dùng chung | `Bash: source "$SCRIPT_DIR/utils.sh"` / `PS: . "$PSScriptRoot/utils.ps1"` hoặc `Import-Module` | Nạp hàm dùng chung từ tệp khác vào phiên chạy hiện tại (dot-sourcing trong PS) |
| Tạo biến & quy tắc khoảng trắng | `Bash: name="An"` / `PS: $name = "An"; [int]$n = 5` | Bash **cấm dấu cách** quanh `=` và mặc định coi là chuỗi; PS luôn có `$` và hỗ trợ ép kiểu |
| Khai báo hằng số | `Bash: readonly MAX=5` / `PS: Set-Variable MAX 5 -Option Constant` | Ngăn ghi đè giá trị; trong PS dùng `-Option ReadOnly` nếu muốn cho phép xóa biến về sau |
| Kiểu dữ liệu & giá trị mặc định | `Bash: ${v:-def}` / `PS: [string], [int], $null; $v ?? "def"` | Bash mở rộng tham số trả `"def"` nếu rỗng; PowerShell truyền **đối tượng có kiểu** qua pipeline |
| Ép kiểu & xử lý chuỗi | `Bash: $((a + b)); "${s//old/new}"` / `PS: [int]"42"; $s.Trim().Split(",")` | Bash tính số nguyên trong `$(( ... ))`; PowerShell gọi trực tiếp các phương thức .NET |
| Xuất dữ liệu & định dạng chuỗi | `Bash: printf '%s: %d\n' "$s" "$n"` / `PS: "{0}: {1}" -f $s, $n` | `printf` trong Bash an toàn hơn `echo` khi có `-` hoặc `\`; PS hỗ trợ cả nội suy `"$s: $n"` |
| Đọc nhập liệu bàn phím (`I/O`) | `Bash: read -r -p "Tên: " name` / `PS: $name = Read-Host "Tên"` | Cờ `-r` trong Bash giữ nguyên `\`; `Read-Host` luôn đọc vào dưới dạng chuỗi |
| Rẽ nhánh điều kiện (`if`/`elif`) | `Bash: if [[ $a -gt 5 && -f "$p" ]]; then ... elif ... fi` / `PS: if ($a -gt 5 -and (Test-Path $p)) { ... } elseif ...` | Không dùng `>` để so sánh vì sẽ **ghi đè ra tệp**; luôn bọc `"$p"` trong Bash và dùng `-gt`, `-eq` |
| Rẽ nhánh nhiều nhánh (`case`/`switch`) | `Bash: case "$c" in a\|b) ... ;; esac` / `PS: switch ($c) { "a" { ...; break } }` | Bash kết thúc nhánh bằng `;;` và gộp mẫu bằng `\|`; PS cần `break` để không rơi nhánh dưới |
| Vòng lặp duyệt danh sách | `Bash: for x in "${arr[@]}"; do ...; done` / `PS: foreach ($x in $arr) { ... }` | `"${arr[@]}"` trong Bash giữ nguyên phần tử có khoảng trắng; PS có thêm `$arr \| ForEach-Object` |
| Vòng lặp điều kiện & đọc tệp | `Bash: while IFS= read -r l; do ...; done < f` / `PS: foreach ($l in Get-Content f) { ... }` | `IFS= read -r` đọc tệp từng dòng không mất khoảng trắng đầu/cuối; hỗ trợ `break`, `continue` |
| Định nghĩa hàm & trả kết quả | `Bash: fn() { local a="$1"; printf '%s' "$a"; }` / `PS: function Fn { param([string]$a) return $a }` | Bash `return` chỉ trả mã `0..255`, muốn trả chuỗi phải in ra và hứng bằng `res=$(fn)` |
| Khối lệnh / Pipeline (`Closure`) | `Bash: cmd \| awk '{print $1}'` / `PS: $fn = { param($x) $x * 2 }; & $fn 5` | Bash truyền luồng dữ liệu qua ống `\|`; PowerShell đóng gói khối lệnh ScriptBlock `{ ... }` gọi qua `&` |
| Kiểu tự định nghĩa (`Object`/`class`) | `Bash: dùng hàm + declare -A` / `PS: [PSCustomObject]@{ Id = 1; Name = "An" }` | Bash thuần không có struct/class; PS dùng `PSCustomObject` hoặc `class` để lọc, xuất JSON/CSV |
| Mảng động (`Array`) | `Bash: a=(x y); a+=(z); echo "${#a[@]}"` / `PS: $a = [System.Collections.Generic.List[string]]::new(); $a.Add("z")` | Mảng `@(...)` trong PS kích thước cố định (`+=` chậm khi lặp lớn); nên dùng `List[T]` |
| Từ điển (`Map` / `Hashtable`) | `Bash: declare -A m=([k]="v"); echo "${m[k]:-}"` / `PS: $m = @{ k = "v" }; $m["k"]` | `declare -A` yêu cầu Bash 4.0+; PowerShell có `@{}` hoặc `[ordered]@{}` giữ nguyên thứ tự khóa |
| Xử lý lỗi & bẫy pipeline | `Bash: set -euo pipefail; trap cleanup EXIT` / `PS: $ErrorActionPreference = 'Stop'; try { ... } catch { ... }` | `set -euo pipefail` dừng khi lỗi, cấm biến rỗng và bắt lỗi giữa `\|`; PS cần `-ErrorAction Stop` |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã nắm vững cú pháp thực hành ở Chương 0, bạn có thể đi tiếp vào góc nhìn kỹ sư của Chương 1–6:
- **Chương 1 (`01-core-syntax.md`)**: Tầm vực biến động (`local` vs `$script:`/`$global:`), ghép mẫu Regex trong `[[ ... ]]` và luồng đối tượng trong pipeline.
- **Chương 2 (`02-idioms-and-signature-features.md`)**: Parameter Expansion nâng cao, Process Substitution (`<(cmd)`) trong Bash và khối `begin/process/end/clean` + `[CmdletBinding()]` trong PowerShell.
- **Chương 3 (`03-errors-modules-and-toolchain-2026.md`)**: Các bẫy tinh vi của `set -euo pipefail`, bắt lỗi lệnh ngoài trên PowerShell 7.4+ và bộ công cụ chuẩn (`shellcheck`, `shfmt`, `bats`, `PSScriptAnalyzer`, `Pester`).
- **Chương 4–6**: Cơ chế bộ nhớ/tiến trình bên dưới shell, xử lý song song và tiêu chuẩn di trú sang Python, Go hoặc Rust.
:::
