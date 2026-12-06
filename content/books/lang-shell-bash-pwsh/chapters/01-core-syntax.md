# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Mọi ngôn ngữ shell đều đứng tại giao điểm bất ổn giữa hai vai trò đối nghịch: một giao diện tương tác tối ưu cho số lần gõ phím tối thiểu (REPL) và một ngôn ngữ lập trình điều phối hệ điều hành (orchestration language). Sự phân nhánh lịch sử giữa họ **POSIX/GNU Bash (5.2/5.3)** và **PowerShell (7.4/7.5)** không nằm ở thẩm mỹ cú pháp bề mặt, mà bắt nguồn từ một quyết định thiết kế nền tảng về dữ liệu: Bash coi mọi giá trị là **chuỗi byte kết thúc bằng ký tự NUL (`char *`)** được truyền qua đường ống văn bản thô, trong khi PowerShell coi mọi biểu thức là một **đối tượng .NET CLR có kiểu thực thụ (`System.Object` bọc trong `PSObject`)** chảy trong cùng một tiến trình quản lý bộ nhớ. Chương này giải phẫu trực diện hệ thống cú pháp cốt lõi của hai thế giới đó dưới lăng kính của kỹ sư compiler và runtime.

---

## 1. Biến, Bất biến và Cơ chế Tầm vực (Variables, Mutability & Scoping)

Trong POSIX Shell và Bash, cú pháp gán biến chịu sự chi phối chặt chẽ của bộ tách từ (lexer): biểu thức `name=value` **tuyệt đối không được có khoảng trắng** quanh dấu `=`. Nếu viết `name = value`, lexer sẽ phân tích `name` là tên lệnh cần thực thi và `=`, `value` là các đối số dòng lệnh. Ngược lại, `name= value` lại là cú pháp hợp lệ mang ngữ nghĩa hoàn toàn khác: đặt biến môi trường `name` bằng chuỗi rỗng *chỉ trong môi trường tiến trình con* khi thực thi lệnh `value`.

Bash không có từ khóa `const` theo nghĩa biên dịch, nhưng cung cấp thuộc tính bất biến thời gian chạy thông qua lệnh nội tại `readonly` hoặc `declare -r`. Một khi thuộc tính `att_readonly` được bật trên cấu trúc `SHELL_VAR` nội bộ, mọi thao tác gán lại hay `unset` đều thất bại cho đến khi shell (hoặc subshell) kết thúc. Đáng chú ý, Bash sử dụng **tầm vực động (dynamic scoping)** thay vì tầm vực từ vựng (lexical scoping): một biến khai báo bằng `local` trong hàm `A` vẫn hoàn toàn nhìn thấy và có thể bị ghi đè bởi hàm `B` khi `A` gọi `B`.

PowerShell tách biệt rõ ràng cú pháp tham chiếu biến bằng tiền tố `$` ở cả vế trái lẫn vế phải (`$name = "value"`), giúp bộ phân tích cú pháp (parser) tự do chấp nhận khoảng trắng và biểu thức phức tạp. PowerShell hỗ trợ hai cấp độ bất biến qua `Set-Variable`: `-Option ReadOnly` (có thể ghi đè hoặc xóa nếu truyền cờ `-Force`) và `-Option Constant` (bất biến tuyệt đối trong suốt vòng đời phiên làm việc, kể cả `-Force` cũng bị từ chối). Mặc dù tầm vực mặc định của PowerShell cũng kế thừa tính chất dynamic scoping theo chuỗi lời gọi (call stack), ngôn ngữ cung cấp các bộ định danh tầm vực tường minh (`$local:`, `$script:`, `$global:`, `$private:`) và ngữ cảnh đóng gói chặt chẽ trong module.

```bash
#!/usr/bin/env bash
# Bash 5.2+: Thuộc tính biến và bẫy dynamic scoping
declare -r MAX_RETRIES=3            # Bất biến: gán lại gây lỗi runtime
declare -i counter=10               # Thuộc tính integer: vế phải được định giá số học
counter+=5                          # Kết quả: 15 (không phải chuỗi "105")

outer_fn() {
    local secret="outer-scope"
    inner_fn
    printf 'Sau inner_fn: secret=%s\n' "$secret"
}

inner_fn() {
    # Dynamic scoping: ghi đè thẳng vào biến local của caller!
    secret="mutated-by-callee"
}
outer_fn
```

```powershell
# PowerShell 7.4/7.5: Tầm vực tường minh, bất biến hai cấp & StrictMode
Set-StrictMode -Version Latest

Set-Variable -Name MaxRetries -Value 3 -Option Constant
Set-Variable -Name DefaultEnv -Value 'prod' -Option ReadOnly

function Invoke-Outer {
    $private:secret = 'isolated-from-child'  # Chặn kế thừa dynamic scope
    $local:visible  = 'readable-in-child'
    Invoke-Inner
    "Outer sau lời gọi: secret=$secret, visible=$visible"
}

function Invoke-Inner {
    # $secret không tồn tại ở đây (gây lỗi dưới StrictMode); $visible chỉ đọc (copy-on-write)
    $visible = 'shadowed-locally'            # Tạo bản sao cục bộ, không sửa biến của caller
}
Invoke-Outer
```

---

## 2. Hệ Kiểu: String-First đối chiếu .NET Runtime Type System

Bash là ngôn ngữ **phi kiểu theo định hướng chuỗi (untyped string-first)**. Về mặt biểu diễn, mọi giá trị vô hướng đều là chuỗi ký tự kết thúc bằng byte `\0` (do đó Bash không thể lưu byte NUL trong biến một cách nguyên bản — điều mà `zsh` làm được nhưng Bash 5.2 vẫn giữ giới hạn lịch sử của C string). Các cờ của `declare` như `-i` (số nguyên 64-bit có dấu `intmax_t`), `-l` (tự động chuyển chữ thường khi gán), `-u` (chữ hoa) hay `-n` (nameref — tham chiếu gián tiếp tới tên biến khác) không tạo ra hệ kiểu tĩnh mà chỉ gắn **cờ thuộc tính chuyển đổi tại thời điểm gán**. Phép toán số học thực sự chỉ diễn ra bên trong ngữ cảnh số học `(( ... ))` hoặc `$(( ... ))` với số nguyên 64-bit, hoàn toàn không hỗ trợ dấu phẩy động (floating-point) mà phải ủy thác cho `bc` hoặc `awk`.

PowerShell vận hành trên nền tảng **kiểu động mạnh dựa trên .NET Common Type System (CTS)**. Biến không mang kiểu cố định trừ khi lập trình viên gắn **ràng buộc kiểu (type constraint)** ở vế trái như `[int]$port = 8080`. Khi ràng buộc kiểu tồn tại, runtime tự động ép kiểu (coerce) qua bộ chuyển đổi `LanguagePrimitives.ConvertTo` tại mỗi lần gán lại, và ném ngoại lệ `PSInvalidCastException` nếu dữ liệu không tương thích. Đặc biệt, mọi literal số học đều là đối tượng .NET đầy đủ (`[int]`, `[long]`, `[double]`, `[decimal]`), kèm hậu tố đơn vị nhị phân cực kỳ thực dụng trong vận hành hệ thống như `64KB`, `512MB`, `2GB`, `1TB`.

:::concept So sánh Hệ Kiểu & Toán tử Định giá
Sự khác biệt về hệ kiểu dẫn trực tiếp tới cú pháp toán tử so sánh của cả hai ngôn ngữ:
- **Bash**: Vì mọi giá trị đều là chuỗi, cùng một giá trị `"010"` và `"10"` đòi hỏi hai tập toán tử tách biệt — so sánh chuỗi theo thứ tự từ điển (`==`, `!=`, `<`, `>`) và so sánh số học (`-eq`, `-ne`, `-lt`, `-gt` trong `[[ ... ]]` hoặc `==`, `<` trong `(( ... ))`).
- **PowerShell**: Vì ký tự `>` và `<` đã bị chiếm dụng cho chuyển hướng luồng I/O (redirection) theo truyền thống shell, PowerShell sử dụng toán tử chữ cái (`-eq`, `-ne`, `-lt`, `-gt`, `-match`, `-like`, `-is`, `-as`). Mặc định mọi phép so sánh chuỗi đều **không phân biệt hoa thường (case-insensitive)**; muốn so sánh chính xác từng ký tự phải thêm tiền tố `c` (`-ceq`, `-cmatch`) hoặc tường minh không phân biệt với `i` (`-ieq`).
:::

---

## 3. Chuỗi, Trích dẫn và Slicing (Strings, Quoting & Slices)

Cơ chế trích dẫn (quoting) là ranh giới sống còn giữa mã an toàn và lỗ hổng thực thi lệnh. Bash cung cấp bốn chế độ chuỗi riêng biệt:
1. **Single quotes `'...'`**: Nguyên văn tuyệt đối (verbatim), không tồn tại bất kỳ ký tự thoát nào bên trong (ngay cả `\'` cũng không hợp lệ).
2. **Double quotes `"..."`**: Cho phép nội suy biến (`$var`), thay thế lệnh (`$(...)`) và định giá số học (`$((...))`), đồng thời **vô hiệu hóa word-splitting và pathname globbing**.
3. **ANSI-C quoting `$'...'`**: Chuẩn hóa chính thức trong POSIX.1-2024, diễn giải chuỗi thoát kiểu C như `\n`, `\t`, `\x1b`, `\u2713`.
4. **Locale translation `$"..."`**: Tra cứu bản dịch qua GNU `gettext` theo biến `TEXTDOMAIN`.

Thao tác cắt chuỗi (slicing) trong Bash không gọi tiến trình ngoài `cut`/`sed` mà tận dụng **Parameter Expansion** nội tại: `${str:offset:length}` cắt theo chỉ số ký tự (hỗ trợ chỉ số âm với khoảng trắng bắt buộc `${str: -4}` để phân biệt với toán tử giá trị mặc định `${str:-default}`), `${#str}` lấy độ dài, `${str#prefix}` / `${str##prefix}` bóc tiền tố ngắn nhất/dài nhất theo glob pattern, `${str%suffix}` / `${str%%suffix}` bóc hậu tố, và `${str//old/new}` thay thế toàn bộ.

PowerShell đối xứng với hai chế độ chuỗi chính: `'...'` (verbatim, thoát dấu nháy đơn bằng cặp `''`) và `"..."` (expandable, dùng backtick `` ` `` làm ký tự thoát — ví dụ `` `n ``, `` `t ``, `` `$ `` — thay vì `\` vốn là dấu phân cách đường dẫn Windows). Để nội suy thuộc tính hoặc biểu thức phức tạp trong chuỗi kép, bắt buộc dùng biểu thức con `$($obj.Property)`. Chuỗi đa dòng sử dụng **Here-String** (`@'...'@` hoặc `@"..."@` với dấu đóng bắt buộc đứng ở cột 0). Vì mỗi chuỗi PowerShell là thực thể `System.String` bất biến của .NET, lập trình viên có quyền truy cập trực tiếp toàn bộ phương thức `.NET` (`.Trim()`, `.Substring()`, `.Split()`) cùng cú pháp slice mảng ký tự `$str[0..4]` và các toán tử regex `-split`, `-join`, `-replace`.

---

## 4. Tập hợp: Mảng thưa, Mảng kết hợp và Pipeline Unrolling

Bash hỗ trợ hai cấu trúc tập hợp kể từ phiên bản 4.0: **mảng đánh chỉ số (indexed array)** `declare -a` và **mảng kết hợp (associative array / hash table)** `declare -A`. Điểm đặc thù thường gây bất ngờ cho kỹ sư đến từ C/Python là mảng đánh chỉ số của Bash thực chất là **mảng thưa (sparse array)** được cài đặt bằng danh sách liên kết hai chiều (`ARRAY_ELEMENT`) chứ không phải vùng nhớ liên tục: bạn có thể gán `arr[0]=a; arr[10000]=b` mà không cấp phát 9.999 phần tử trung gian, nhưng đồng nghĩa với việc `${#arr[@]}` trả về `2` thay vì `10001`, và lặp theo chỉ số bắt buộc phải duyệt tập khóa `${!arr[@]}`. Quan trọng nhất: luôn trích dẫn `"${arr[@]}"` để bảo toàn từng phần tử nguyên vẹn chứa khoảng trắng; viết `"${arr[*]}"` sẽ nối toàn bộ phần tử thành một chuỗi duy nhất phân cách bởi ký tự đầu tiên của `IFS`.

PowerShell cung cấp hệ sinh thái cấu trúc dữ liệu .NET phong phú:
- **Mảng cố định kích thước (`@(...)`, `System.Object[]`)**: Khởi tạo nhanh nhưng phép nối `$arr += $item` mang độ phức tạp $O(n)$ cho mỗi lần nối vì phải cấp phát lại toàn bộ mảng mới và sao chép phần tử — dẫn tới độ phức tạp toàn cục $O(n^2)$ trong vòng lặp.
- **Danh sách động (`[System.Collections.Generic.List[T]]::new()`)**: Lựa chọn chuẩn mực trong code hiệu năng cao với `.Add()` đạt $O(1)$ khấu hao.
- **Bảng băm (`@{}` — `System.Collections.Hashtable`)** và **`[ordered]@{}` (`OrderedDictionary`)**: Lưu trữ cặp khóa–giá trị, mặc định so sánh khóa không phân biệt hoa thường.

Một hành vi đặc thù sống còn của PowerShell là **Collection Enumeration (Pipeline Unrolling)**: khi một hàm trả về mảng hoặc danh sách, engine pipeline sẽ tự động "mở gói" (unroll) từng phần tử một đưa xuống luồng kế tiếp. Nếu cần trả về nguyên vẹn một mảng như một đối tượng duy nhất (đặc biệt mảng rỗng hoặc mảng 1 phần tử), lập trình viên phải dùng toán tử dấu phẩy đơn ngôi `, $collection` hoặc `Write-Output -NoEnumerate`.

```bash
#!/usr/bin/env bash
# Bash 5.2: Mảng thưa, mảng kết hợp và Parameter Expansion cắt chuỗi
declare -A svc_ports=(
    [api]=8080
    [metrics]=9090
    [grpc]=50051
)

raw_uri="https://registry.internal:8443/v2/app/manifests/latest"
no_proto="${raw_uri#*://}"            # registry.internal:8443/v2/...
host_port="${no_proto%%/*}"            # registry.internal:8443
host_only="${host_port%:*}"            # registry.internal
port_only="${host_port##*:}"           # 8443

for svc in "${!svc_ports[@]}"; do
    printf '%-10s -> %s:%s\n' "$svc" "$host_only" "${svc_ports[$svc]}"
done
```

```powershell
# PowerShell 7.5: Generic List hiệu năng cao, Ordered Hashtable & Unrolling trap
$ports = [ordered]@{
    api     = 8080
    metrics = 9090
    grpc    = 50051
}

$uri = [System.Uri]'https://registry.internal:8443/v2/app/manifests/latest'
$records = [System.Collections.Generic.List[PSCustomObject]]::new()

foreach ($entry in $ports.GetEnumerator()) {
    $records.Add([PSCustomObject]@{
        Service = $entry.Key
        Host    = $uri.Host
        Port    = $entry.Value
    })
}

# Toán tử dấu phẩy đơn ngôi ngăn pipeline unrolling khi trả về tập hợp
function Get-SingleArray {
    $items = @('only-one')
    return ,$items
}
(Get-SingleArray).GetType().FullName   # System.Object[] thay vì System.String
```

---

## 5. Luồng Điều khiển, Pattern Matching và Hàm/Closure

Trong POSIX Shell, lệnh điều kiện `if` không kiểm tra giá trị boolean mà **kiểm tra mã thoát (`exit status == 0`) của lệnh bất kỳ đứng sau nó**. Lệnh `[` (tức `test`) thực chất là một lệnh thông thường (thường là builtin nhưng vẫn tuân theo quy tắc mở rộng tham số của shell — dẫn đến mọi biến không bọc ngoặc kép đều bị tách từ). Bash bổ sung từ khóa ghép `[[ ... ]]` được xử lý ngay ở tầng parser: bên trong `[[ ... ]]`, word-splitting và pathname expansion bị tắt tự động, hỗ trợ toán tử logic `&&`/`||`, khớp glob mẫu `==`, và khớp biểu thức chính quy POSIX ERE qua `=~` với các nhóm bắt giữ (capture groups) lưu vào mảng toàn cục `${BASH_REMATCH[@]}`. Đối với rẽ nhánh đa chiều, `case "$word" in ... esac` cung cấp pattern matching theo glob (cộng thêm `extglob` như `@(a|b)`, `+(pat)`) cực nhanh mà không sinh tiến trình con.

PowerShell hỗ trợ đầy đủ cấu trúc điều khiển hiện đại từ các ngôn ngữ dòng C, cộng thêm nhiều bổ sung thực chiến từ PowerShell 7.0+: toán tử ba ngôi (`$cond ? $a : $b`), toán tử gán/kết hợp null (`$a ?? $b`, `$a ??= $b`), và chuỗi pipeline điều kiện (`&&`, `||`) hoạt động dựa trên `$?`. Đặc biệt, câu lệnh `switch` của PowerShell vượt xa C/Java: nó có thể hoạt động như bộ lặp duyệt qua mảng hoặc đọc từng dòng tệp (`switch -Regex -File app.log`), hỗ trợ nhánh là biểu thức ScriptBlock `{ $_ -gt 100 }`, và mặc định **kiểm tra mọi nhánh khớp** trừ khi có `break` rõ ràng.

Sự tương phản về **hàm (functions) và closure** bộc lộ rõ khoảng cách thế hệ:
- **Bash**: Hàm không có tham số hình thức trong chữ ký (`fn() { ... }`), mọi đối số đi qua biến vị trí `$1`, `$2`, `"$@"`. Lệnh `return N` chỉ trả về số nguyên 8-bit (`0..255`) biểu thị thành công/thất bại; mọi dữ liệu trả về thực sự phải ghi ra `stdout` (hoặc gán vào biến nameref `local -n out=$1` để tránh chi phí fork subshell `$(...)`). Bash hoàn toàn không có hàm ẩn danh hay closure.
- **PowerShell**: Hàm hỗ trợ chữ ký định kiểu mạnh qua khối `param(...)` và thuộc tính `[CmdletBinding()]`, cho phép trả về luồng đối tượng .NET trực tiếp qua pipeline (mọi biểu thức không bị gán hoặc ép kiểu `[void]` / `| Out-Null` đều tự động lọt vào **Success Output Stream** — một cái bẫy kinh điển của người mới). PowerShell có công dân hạng nhất là **ScriptBlock (`{ param($x) $x * 2 }`)** và hỗ trợ đóng gói lexical closure thực sự qua phương thức `.GetNewClosure()`, đồng thời cho phép viết lớp hướng đối tượng (`class`) và gọi trực tiếp phương thức generic .NET (`[System.Linq.Enumerable]::Where[string](...)`).

```powershell
# PowerShell 7.5: Switch đa năng trên tệp/regex, ScriptBlock Closure & Null-coalescing
function New-ThresholdFilter {
    param([int]$Limit)
    # GetNewClosure() chụp lại giá trị $Limit tại thời điểm khởi tạo
    return { param([int]$Value) $Value -ge $Limit }.GetNewClosure()
}

$isHighLatency = New-ThresholdFilter -Limit 250
$metrics = @(120, 340, $null, 85, 510)

foreach ($m in $metrics) {
    $val = $m ?? 0
    switch ($val) {
        { & $isHighLatency $_ } { "ALERT: ${val}ms"; break }
        0                       { 'MISSING_SAMPLE'; break }
        default                 { "OK: ${val}ms" }
    }
}
```

Như vậy, ngay ở lớp cú pháp cốt lõi, sự đánh đổi đã hiện hình rõ nét: Bash tối ưu tuyệt đối cho việc nối ghép các công cụ hệ thống nhỏ gọn bằng cú pháp ngắn và chi phí biên dịch bằng không, còn PowerShell trao cho lập trình viên toàn bộ sức mạnh kiểu dữ liệu, tập hợp và trừu tượng hóa của .NET CLR ngay bên trong shell.
