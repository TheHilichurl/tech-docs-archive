# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu cú pháp cơ bản cho thấy hai ngôn ngữ viết biến và vòng lặp khác nhau ra sao, thì các **idiom độc bản** mới thực sự định nghĩa tư duy lập trình của mỗi hệ sinh thái. Một kỹ sư Bash bậc thầy suy nghĩ theo **bảng mô tả tệp (file descriptors), đường ống không tên, và biến đổi chuỗi không sinh tiến trình (zero-fork parameter expansion)**. Ngược lại, một kỹ sư PowerShell chuyên sâu thiết kế các **Cmdlet hướng đối tượng theo chu kỳ sống `begin`/`process`/`end`/`clean`**, tận dụng **Extended Type System (ETS)** và **khai báo hợp đồng tham số (declarative parameter binding)** để tự động hóa việc phân tích cú pháp, kiểm định dữ liệu và liên kết đường ống.

---

## 1. Bash 5.2/5.3: Chuỗi Mở rộng 7 Giai đoạn, Parameter Transformations & Nameref

Để làm chủ Bash ở tầng sâu, cần nắm chính xác **thứ tự 7 giai đoạn mở rộng (Word Expansion Pipeline)** mà bộ thông dịch thực hiện trước khi gọi lệnh:
1. **Brace Expansion (`{a,b}`, `{01..10..2}`)**: Diễn ra đầu tiên, thuần túy sinh văn bản trước khi biến được định giá (đó là lý do `{$start..$end}` không hoạt động).
2. **Tilde Expansion (`~`, `~+`, `~-`)**.
3. **Parameter Expansion (`${...}`), Command Substitution (`$(...)`), Arithmetic Expansion (`$((...))`)**: Diễn ra song song từ trái sang phải.
4. **Process Substitution (`<(...)`, `>(...)`)**: Tạo đường ống ẩn danh gắn với `/dev/fd/N` (trên Linux/macOS) hoặc FIFO.
5. **Word Splitting**: Tách kết quả chưa trích dẫn dựa trên `IFS`.
6. **Pathname Expansion (Globbing)**: Mở rộng `*`, `?`, `[...]` thành tên tệp khớp trên hệ thống tệp.
7. **Quote Removal**: Loại bỏ các dấu trích dẫn cú pháp gốc.

Kể từ Bash 4.4 và hoàn thiện mạnh ở **Bash 5.2/5.3**, nhóm **toán tử biến đổi tham số (`${parameter@operator}`)** giải quyết triệt để nhiều bài toán từng đòi hỏi `printf` hoặc công cụ ngoài:
- `${var@Q}`: Sinh chuỗi đã trích dẫn an toàn để tái nạp thẳng làm đầu vào cho Bash (cực kỳ hữu ích khi truyền biến qua `ssh` mà không dính lỗ hổng injection).
- `${var@A}`: Sinh câu lệnh gán đầy đủ kèm `declare` tái tạo lại biến (cả mảng kết hợp lẫn thuộc tính).
- `${var@P}`: Mở rộng chuỗi như thể nó là chuỗi dấu nhắc `PS1`.
- `${var@K}` / `${assoc[@]@K}`: Xuất cặp khóa–giá trị của mảng kết hợp ở định dạng có trích dẫn an toàn (Bash 5.1+).
- **Bash 5.2 `patsub_replacement`** (bật mặc định): Ký tự `&` trong phần thay thế `${var//pattern/rep}` đại diện cho toàn bộ đoạn văn bản khớp — loại bỏ nhiều nhu cầu gọi `sed`.
- **Bash 5.3 `${ ...; }` (Current-shell Command Substitution)**: Hình thức thay thế lệnh không tạo subshell (`fork()`), ghi đầu ra vào biến `REPLY` hoặc đọc trực tiếp từ thân khối lệnh, cắt giảm mạnh độ trễ vòng lặp nóng.

Song song đó, **`local -n ref="$1"` (nameref)** cho phép hàm nhận tên mảng hoặc mảng kết hợp từ bên ngoài và ghi kết quả trực tiếp vào biến của caller mà không tốn một lần `fork()` nào cho `$(...)`. Khi kết hợp với `mapfile` (`readarray -t -d ''`) để đọc luồng phân cách bằng byte NUL từ `find -print0`, Bash có thể xử lý an toàn cả tên tệp chứa ký tự xuống dòng `\n`, khoảng trắng và dấu nháy.

```bash
#!/usr/bin/env bash
# Bash 5.2+: Process Substitution, Nameref, Parameter Transformations & Zero-Fork Idioms
set -euo pipefail
shopt -s nullglob extglob patsub_replacement

# Nhận tên mảng kết hợp qua nameref để trả về cấu trúc dữ liệu không cần fork subshell
parse_kv_stream() {
    local -n _out_map="$1"
    local line key val
    while IFS='=' read -r key val; do
        [[ -z "$key" || "$key" == \#* ]] && continue
        # Bash 5.2: & trong thay thế tham chiếu đoạn khớp (bọc giá trị vào ngoặc vuông)
        _out_map["$key"]="${val//[[:space:]]+/_}"
    done
}

declare -A config=()
# Process substitution <(...) cấp một đường ống /dev/fd/63 làm đầu vào chuẩn
# mà vòng lặp while vẫn chạy trong tiến trình cha (KHÔNG mất biến config như pipe!)
parse_kv_stream config < <(
    printf '%s\n' "env=prod-eu" "# comment" "region=eu west 1" "tier=critical"
)

# ${var@Q} và ${arr[@]@K}: đóng gói an toàn để thực thi lại hoặc truyền qua SSH
printf 'Serialized map: %s\n' "${config[@]@K}"
remote_arg="file with 'quotes' & spaces"
printf 'Safe SSH payload: rm -f -- %s\n' "${remote_arg@Q}"

# So sánh hai luồng đầu ra trực tiếp không cần tệp tạm bằng hai Process Substitution
diff -u <(printf '%s\n' "${!config[@]}" | sort) <(printf '%s\n' env region tier | sort)
```

---

## 2. Plumbing File Descriptor và Co-processes trong Bash

Sức mạnh đặc dị của POSIX/Bash nằm ở khả năng thao tác trực tiếp bảng mô tả tệp (File Descriptor table) của tiến trình mà gần như không có ngôn ngữ kịch bản cấp cao nào biểu đạt gọn hơn. Một tiến trình mặc định có FD `0` (`stdin`), `1` (`stdout`), `2` (`stderr`), nhưng Bash cho phép mở thêm FD tự do bằng `exec {fd}>file` (tự động cấp phát số FD $\ge 10$ tránh đụng độ). Kỹ thuật hoán đổi `stdout` và `stderr` (`3>&1 1>&2 2>&3 3>&-`) hay khóa tiến trình nguyên tử không điều kiện tranh chấp (race-free lock) bằng `flock` gắn với một FD là những idiom kinh điển trong hạ tầng Linux:

```bash
#!/usr/bin/env bash
# Idiom khóa độc quyền nguyên tử bằng FD động + flock & multiplexing qua tee + >(...)
set -euo pipefail

exec {lock_fd}>/tmp/deploy.lock
flock -n "$lock_fd" || { printf 'Tiến trình khác đang giữ khóa.\n' >&2; exit 1; }

# Ghi đồng thời stdout ra màn hình và lọc riêng dòng ERROR vào tệp log bằng >(...)
exec > >(tee >(grep --line-buffered '^ERROR:' >> /tmp/errors.log)) 2>&1

printf 'INFO: Khởi chạy triển khai phiên bản %s\n' "v2.4.1"
printf 'ERROR: Kết nối Redis quá hạn sau 3000ms\n'

# Đóng FD tường minh (kernel cũng tự đóng và nhả flock khi tiến trình thoát)
exec {lock_fd}>&-
```

---

## 3. PowerShell 7.4/7.5: `[CmdletBinding()]`, Hợp đồng Tham số & Vòng đời 4 Khối

Nếu Bash dựa trên ghép nối ký tự và FD, thì **Advanced Function** gắn `[CmdletBinding()]` là trái tim của PowerShell. Chỉ bằng một thuộc tính khai báo ở đầu hàm, PowerShell Engine tự động biến một hàm kịch bản thành công dân ngang hàng với Cmdlet viết bằng C#: tự sinh toàn bộ **Common Parameters** (`-Verbose`, `-Debug`, `-ErrorAction`, `-WarningAction`, `-OutVariable`, `-PipelineVariable`), hỗ trợ cơ chế mô phỏng an toàn `-WhatIf` và xác nhận `-Confirm` khi bật `SupportsShouldProcess`, đồng thời kích hoạt bộ kiểm định tham số chặt chẽ ngay trước khi một dòng logic nào của thân hàm được chạy.

Cơ chế **Parameter Binding** là phép màu thực sự của đường ống PowerShell. Khi đối tượng chảy từ lệnh trước sang lệnh sau qua toán tử `|`, runtime sẽ cố gắng ánh xạ đối tượng đó vào tham số của lệnh nhận theo hai chiến lược tuần tự:
1. **`ValueFromPipeline`**: Khớp theo **kiểu .NET** của cả đối tượng (trùng khớp kiểu chính xác trước, sau đó mới thử ép kiểu).
2. **`ValueFromPipelineByPropertyName`**: Khớp theo **tên thuộc tính** (hoặc `[Alias(...)]`) của đối tượng đầu vào với tên tham số của hàm nhận — cho phép các lệnh đến từ những module hoàn toàn độc lập nối ống với nhau mà không cần định dạng lại văn bản trung gian!

Vòng đời thực thi của một hàm hỗ trợ pipeline gồm **4 khối tách biệt**:
- `begin`: Chạy đúng 1 lần trước khi đối tượng đầu tiên tới (khởi tạo kết nối DB, HTTP client, bộ đệm).
- `process`: Chạy lặp lại **cho từng đối tượng một** khi nó đi qua ống (streaming, giữ bộ nhớ $O(1)$ thay vì nạp toàn bộ vào RAM).
- `end`: Chạy đúng 1 lần sau khi đối tượng cuối cùng hoàn tất (tổng hợp, phát ra tóm tắt).
- `clean` (**PowerShell 7.3+**): Luôn được bảo đảm thực thi để giải phóng tài nguyên (như `finally`), **ngay cả khi pipeline bị ngắt giữa chừng** bởi `Select-Object -First 5` (vốn ném tín hiệu nội bộ `StopUpstreamCommandsException`) hoặc lỗi nghiêm trọng.

```powershell
# PowerShell 7.4/7.5: Advanced Function chuẩn mực với 4-block lifecycle, Validation & Splatting
function Invoke-EndpointProbe {
    [CmdletBinding(SupportsShouldProcess, ConfirmImpact = 'Low', DefaultParameterSetName = 'ByUri')]
    [OutputType([PSCustomObject])]
    param(
        [Parameter(Mandatory, ValueFromPipeline, ValueFromPipelineByPropertyName, ParameterSetName = 'ByUri')]
        [Alias('Url', 'Target')]
        [ValidateScript({ $_ -match '^https?://' })]
        [string[]]$Uri,

        [Parameter()]
        [ValidateRange(1, 60)]
        [int]$TimeoutSec = 5,

        [Parameter()]
        [ValidateSet('GET', 'HEAD')]
        [string]$Method = 'HEAD'
    )

    begin {
        $client = [System.Net.Http.HttpClient]::new()
        $client.Timeout = [TimeSpan]::FromSeconds($TimeoutSec)
        Write-Verbose "Khởi tạo HttpClient với timeout ${TimeoutSec}s"
    }

    process {
        foreach ($target in $Uri) {
            if (-not $PSCmdlet.ShouldProcess($target, "HTTP $Method probe")) { continue }
            $sw = [System.Diagnostics.Stopwatch]::StartNew()
            try {
                $req  = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::$Method, $target)
                $resp = $client.Send($req)
                $sw.Stop()
                # Phát thẳng đối tượng có cấu trúc xuống đường ống (streaming)
                [PSCustomObject]@{
                    Uri        = $target
                    StatusCode = [int]$resp.StatusCode
                    LatencyMs  = $sw.ElapsedMilliseconds
                    Healthy    = $resp.IsSuccessStatusCode
                }
            }
            catch {
                $PSCmdlet.WriteError($_)
            }
        }
    }

    end {
        Write-Verbose 'Hoàn tất toàn bộ phiên kiểm tra.'
    }

    clean {
        # Bảo đảm giải phóng socket kể cả khi lệnh sau dùng Select-Object -First 1
        $client?.Dispose()
    }
}

# Splatting (@params) kết hợp Parameter Binding theo tên thuộc tính (Target -> Alias của Uri)
$probeArgs = @{ TimeoutSec = 3; Method = 'GET'; Verbose = $true }
@(
    [PSCustomObject]@{ Name = 'API'; Target = 'https://httpbin.org/status/200' }
    [PSCustomObject]@{ Name = 'Auth'; Target = 'https://httpbin.org/status/503' }
) | Invoke-EndpointProbe @probeArgs | Where-Object { -not $_.Healthy }
```

---

## 4. Extended Type System (ETS), Classes và Providers trong PowerShell

Một idiom tạo nên sự khác biệt căn bản của PowerShell so với C# thuần hay Python là **Extended Type System (ETS)**. Mọi đối tượng di chuyển trong PowerShell đều được bọc trong một lớp vỏ thích ứng `System.Management.Automation.PSObject`. Lớp vỏ này cho phép gắn thêm thuộc tính tổng hợp (`NoteProperty`, `ScriptProperty`, `AliasProperty`) hoặc phương thức mở rộng tại thời gian chạy qua `Add-Member`, `Update-TypeData` hoặc **Calculated Properties** ngay trong pipeline (`Select-Object Name, @{ Name = 'SizeMB'; Expression = { [math]::Round($_.Length / 1MB, 2) } }`). Nhờ ETS, các đối tượng không đồng nhất (JSON từ `ConvertFrom-Json`, XML, WMI/CIM, tiến trình hệ điều hành) đều có giao diện truy cập thuộc tính thống nhất.

Từ PowerShell 5.0 và ổn định hoàn toàn trên 7.4/7.5, từ khóa `class` cho phép định nghĩa kiểu .NET biên dịch sang IL ngay tại lúc nạp kịch bản (parse/compile time), mang lại hiệu năng truy cập thuộc tính cao hơn hẳn `[PSCustomObject]` trong vòng lặp lớn, kèm kiểm tra kiểu tĩnh ở constructor và method.

Bên cạnh đó, **PowerShell Providers** mở rộng khái niệm cây thư mục UNIX vượt khỏi hệ thống tệp sang mọi kho dữ liệu phân cấp: lệnh điều hướng chung (`Get-ChildItem`, `Get-Item`, `Set-Location`) hoạt động đồng nhất trên `C:\` (FileSystem), `Env:\` (biến môi trường), `Cert:\` (chứng chỉ X.509), `Function:\` (định nghĩa hàm đang nạp) và `HKLM:\` (Windows Registry).

```powershell
# PowerShell 7.5: Class biên dịch IL + Calculated Properties + Group-Object thống kê
class ServiceMetric {
    [string]$Service
    [int]$StatusCode
    [double]$LatencyMs

    ServiceMetric([string]$svc, [int]$code, [double]$ms) {
        $this.Service    = $svc
        $this.StatusCode = $code
        $this.LatencyMs  = $ms
    }

    [bool] IsError() { return $this.StatusCode -ge 500 }
}

$samples = @(
    [ServiceMetric]::new('orders', 200, 14.2)
    [ServiceMetric]::new('orders', 502, 412.8)
    [ServiceMetric]::new('billing', 200, 9.5)
)

# Đường ống phân tích hoàn toàn không parse chuỗi, không regex mong manh
$samples |
    Group-Object -Property Service |
    Select-Object @(
        @{ Name = 'Service'; Expression = { $_.Name } }
        @{ Name = 'Total';   Expression = { $_.Count } }
        @{ Name = 'Errors';  Expression = { ($_.Group | Where-Object { $_.IsError() }).Count } }
        @{ Name = 'AvgMs';   Expression = { [math]::Round(($_.Group | Measure-Object LatencyMs -Average).Average, 2) } }
    ) |
    Sort-Object -Property AvgMs -Descending
```

:::concept Tóm lược Bản sắc Idiom: Stream-Text Composition vs Object-Contract Composition
- **Bash/POSIX**: Tối ưu cho việc kết hợp công cụ bên ngoài qua hợp đồng văn bản/FD (`<(...)`, `flock`, `jq`, `awk`, `xargs -0`). Khi xử lý JSON hoặc dữ liệu có cấu trúc phức tạp, Bash bắt buộc phải gọi parser ngoài như `jq` tại mỗi ranh giới chuyển đổi.
- **PowerShell**: Tối ưu cho quản trị dữ liệu có cấu trúc sâu bên trong một không gian địa chỉ duy nhất. Nhờ `[CmdletBinding()]`, `ValueFromPipelineByPropertyName`, `clean` block và Splatting (`@params`), các hàm tự ghép nối thành đồ thị luồng dữ liệu có kiểm soát kiểu mà không bao giờ phải cắt cột bằng `awk '{print $3}'` hay lo lắng khoảng trắng trong tên tệp phá vỡ ranh giới cột.
:::
