# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Trong các hệ thống tự động hóa hạ tầng và CI/CD hiện đại, phần lớn sự cố sản xuất nghiêm trọng đến từ kịch bản shell không bắt nguồn từ thuật toán phức tạp, mà từ **lỗi bị nuốt âm thầm (silent failure)**, xung đột không gian tên khi `source` chéo tệp, hoặc thiếu kiểm thử tự động trước khi triển khai. Chương này phân tích cơ chế lan truyền lỗi thực sự của Bash và PowerShell — bao gồm những cái bẫy tinh vi ngay cả trong "strict mode" — cùng kiến trúc module và hệ sinh thái toolchain chuẩn năm 2026.

---

## 1. Xử lý Lỗi trong Bash: Sự thật đằng sau `set -euo pipefail`

Cơ chế báo lỗi nguyên thủy của UNIX cực kỳ tối giản: mọi lệnh sau khi kết thúc trả về một mã thoát nguyên 8-bit nằm trong `$?` (`0` là thành công, `1..255` là mã lỗi). Đối với một đường ống `cmd1 | cmd2 | cmd3`, mặc định POSIX cổ điển chỉ lấy mã thoát của lệnh cuối cùng `cmd3`, khiến lỗi từ `cmd1` biến mất hoàn toàn nếu không đọc mảng `${PIPESTATUS[@]}` (đặc trưng của Bash) hoặc bật `set -o pipefail` (đã chính thức được chuẩn hóa vào **POSIX.1-2024 Issue 8**).

Cụm khởi đầu kinh điển `set -euo pipefail` (cùng `IFS=$'\n\t'`) thường được ca ngợi là "Unofficial Bash Strict Mode". Tuy nhiên, dưới góc nhìn kỹ sư runtime, **`set -e` (`errexit`) là một trong những tính năng có ngữ nghĩa ngoại lệ rối rắm nhất trong lịch sử ngôn ngữ lập trình** và tạo ra cảm giác an toàn giả tạo nếu không hiểu 4 cái bẫy cốt lõi:

1. **Bẫy vô hiệu hóa đệ quy trong ngữ cảnh điều kiện**: Nếu một hàm `deploy_app` được gọi bên trong `if deploy_app; then ...` hoặc `deploy_app || handle_err`, thì **`set -e` bị tắt hoàn toàn trên toàn bộ thân hàm `deploy_app` và mọi hàm con nó gọi** — ngay cả những dòng lệnh ở giữa hàm thất bại cũng không làm dừng hàm!
2. **Bẫy khai báo `local` kết hợp thay thế lệnh**: Viết `local result=$(failing_cmd)` sẽ **không bao giờ kích hoạt `set -e`** vì lệnh `local` thực thi sau cùng và tự nó trả về mã `0`, che lấp mã thoát khác 0 của `failing_cmd`. Giải pháp bắt buộc là tách làm hai câu lệnh: `local result; result=$(failing_cmd)`.
3. **Bẫy Command Substitution và Subshell**: Trước Bash 4.4, `set -e` không tự động kế thừa vào `$(...)` trừ khi bật `shopt -s inherit_errexit`. Ngoài ra, một lệnh thất bại nằm trong chuỗi số học `(( count++ ))` khi `count` đang bằng `0` trả về exit code `1` (vì biểu thức định giá về `0`), lập tức giết chết kịch bản một cách oan uổng!
4. **Bẫy `trap '...' ERR` không lan vào hàm**: Mặc định `ERR` trap chỉ áp dụng ở mức đỉnh (top-level); bắt buộc phải bật thêm `set -E` (`errtrace`) để trap kích hoạt trong hàm, subshell và command substitution.

```bash
#!/usr/bin/env bash
# Bash 5.2+: Mẫu xử lý lỗi phòng thủ chuẩn sản xuất (tránh các bẫy errexit)
set -Eeuo pipefail
shopt -s inherit_errexit

on_error() {
    local exit_code=$?
    local line_no=$1
    local cmd=$2
    printf 'FATAL [exit=%d] tại %s:%d -> %s\n' \
        "$exit_code" "${BASH_SOURCE[1]:-main}" "$line_no" "$cmd" >&2
}
trap 'on_error "$LINENO" "$BASH_COMMAND"' ERR

fetch_token() {
    # ĐÚNG: Tách khai báo local khỏi $(...) để giữ nguyên mã thoát lỗi
    local token
    token=$(curl --fail --silent --show-error https://auth.internal/token)

    # ĐÚNG: Dùng (( ++count )) hoặc count=$(( count + 1 )) tránh trả về 0 khi hậu tố từ 0
    local -i attempts=0
    (( ++attempts ))

    printf '%s\n' "$token"
}
```

---

## 2. Xử lý Lỗi Hai Tầng của PowerShell 7.4/7.5 & Cầu nối Native CLI

PowerShell sở hữu một mô hình lỗi phức tạp hơn các ngôn ngữ lập trình thông thường vì nó phải phục vụ đồng thời cả thao tác tương tác hàng loạt (batch operations) lẫn lập trình hệ thống chặt chẽ. Mọi lỗi trong PowerShell được phân thành hai loại với đường đi khác nhau:

- **Non-Terminating Error (Lỗi không ngắt luồng)**: Được phát ra qua `Write-Error` hoặc `$PSCmdlet.WriteError()`. Nó đẩy một bản ghi `ErrorRecord` vào luồng lỗi (Stream 2) và mảng vòng `$Error`, đặt `$?` thành `$false`, **nhưng pipeline vẫn tiếp tục chạy cho đối tượng kế tiếp** (ví dụ: xóa 100 tệp, 1 tệp bị khóa thì 99 tệp còn lại vẫn được xóa). **Cạm bẫy chết người**: khối `try { ... } catch { ... }` **KHÔNG BẮT được Non-Terminating Error** trừ khi bạn chuyển hóa nó thành lỗi ngắt luồng bằng `-ErrorAction Stop` hoặc đặt `$ErrorActionPreference = 'Stop'`.
- **Terminating Error (Lỗi ngắt luồng)**: Sinh ra từ `throw`, `$PSCmdlet.ThrowTerminatingError()`, ngoại lệ .NET chưa được bắt, hoặc lỗi non-terminating bị thăng cấp qua `ErrorAction Stop`. Nó đi thẳng vào khối `catch [LoạiNgoạiLệ]` gần nhất và thực thi `finally` (cùng khối `clean` của pipeline).

Một nỗi đau kéo dài suốt 15 năm đầu của PowerShell là các **lệnh native bên ngoài** (như `git`, `docker`, `kubectl`) chỉ trả về mã thoát trong `$LASTEXITCODE` mà hoàn toàn không kích hoạt `ErrorActionPreference` hay `try/catch`. **Kể từ PowerShell 7.4**, biến cấu hình **`$PSNativeCommandUseErrorActionPreference = $true`** chính thức ổn định (GA): mỗi khi một chương trình native thoát với mã khác 0, PowerShell tự động sinh ra một `ErrorRecord` hợp lệ và tuân thủ `$ErrorActionPreference` — biến `try/catch` thành cơ chế kiểm soát lỗi thống nhất xuyên suốt giữa mã .NET và công cụ CLI native!

```powershell
# PowerShell 7.4/7.5: Kiểm soát lỗi nhất quán giữa Cmdlet .NET và Native CLI
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

try {
    # Native CLI: nếu git trả về exit code != 0, PowerShell 7.4+ ném lỗi vào khối catch!
    $commitSha = git rev-parse --verify HEAD

    # Cmdlet .NET: lỗi không tồn tại tệp bị ép thành Terminating Error nhờ ErrorActionPreference
    $manifest = Get-Content -Path './deploy.json' -Raw | ConvertFrom-Json -AsHashtable

    if (-not $manifest.ContainsKey('imageTag')) {
        throw [System.InvalidOperationException]::new('Thiếu trường imageTag trong deploy.json')
    }
    Write-Information "Sẵn sàng triển khai $commitSha -> $($manifest.imageTag)" -InformationAction Continue
}
catch [System.IO.FileNotFoundException], [System.Management.Automation.ItemNotFoundException] {
    Write-Error "Không tìm thấy tệp cấu hình: $($_.Exception.Message)" -ErrorAction Continue
    exit 2
}
catch [System.Management.Automation.NativeCommandExitException] {
    Write-Error "Lệnh native thất bại (ExitCode=$($_.ExitCode)): $($_.Exception.Message)" -ErrorAction Continue
    exit 3
}
finally {
    Write-Verbose 'Hoàn tất dọn dẹp ngữ cảnh triển khai.'
}
```

---

## 3. Hệ thống Module, Đóng gói & Khả năng Hiển thị (Visibility)

**Bash/POSIX không có hệ thống module hay cơ chế ẩn giấu (encapsulation) ở tầng ngôn ngữ.** Lệnh `source` (hoặc `.` chuẩn POSIX) đơn thuần đọc và thực thi mã nguồn của tệp đích ngay trong cùng không gian tên toàn cục của shell hiện tại. Để xây dựng thư viện Bash bảo trì được, kỹ sư phải tự áp dụng kỷ luật thủ công:
- Xác định đường dẫn tuyệt đối dựa trên `${BASH_SOURCE[0]}` (thay vì `$0` vốn thay đổi khi bị `source` hoặc gọi qua symlink).
- Cài đặt **include guard** (`[[ -n "${_MYLIB_LOADED:-}" ]] && return 0; readonly _MYLIB_LOADED=1`).
- Giả lập không gian tên bằng quy ước đặt tên (`log::info`, `_log::format_ts` cho hàm nội bộ — tuy nhiên dấu `_` chỉ là quy ước thị giác, không có rào chắn runtime).

**PowerShell sở hữu hệ thống module hoàn chỉnh** tích hợp sâu vào runtime và `$env:PSModulePath`:
- **Script Module (`.psm1`) + Module Manifest (`.psd1`)**: Manifest khai báo metadata, phiên bản SemVer, `RootModule`, `RequiredModules`, phiên bản PowerShell tối thiểu (`PowerShellVersion = '7.4'`), và đặc biệt là danh sách trắng `FunctionsToExport` / `CmdletsToExport` / `AliasesToExport` (giúp tăng tốc cơ chế tự động nạp module theo yêu cầu — Module Auto-Loading — mà không cần parse toàn bộ mã nguồn).
- **Encapsulation thực thụ**: Mỗi module sở hữu một **Module SessionState** riêng biệt. Hàm đặt trong thư mục `Private/` chỉ khả kiến bên trong các hàm của module đó; chỉ những hàm được liệt kê trong `Export-ModuleMember` và `FunctionsToExport` của `.psd1` mới lộ ra bên ngoài.
- **Khác biệt `Import-Module` vs `using module`**: `Import-Module` chạy tại thời điểm thực thi (runtime) và **không xuất khẩu các định nghĩa `class` PowerShell** ra tầm vực gọi. Muốn sử dụng `class` từ một module khác, bắt buộc phải khai báo `using module MyModule` ở dòng đầu tệp để parser nạp định nghĩa kiểu .NET tại thời điểm phân tích cú pháp (parse time).
- **Binary Module (`.dll`)**: Cho phép viết các Cmdlet phức tạp hoặc yêu cầu hiệu năng CPU cao bằng C#/.NET 9, biên dịch ra thư viện `.dll` và phân phối chung trong cùng cấu trúc gói module như `.psm1`.

```powershell
# Cấu trúc tệp Manifest chuẩn: MyOpsToolkit.psd1 (rút gọn các trường trọng yếu)
@{
    RootModule        = 'MyOpsToolkit.psm1'
    ModuleVersion     = '2.3.0'
    GUID              = '9f3c7d1a-4b2e-4c8f-8e1a-2d5b7c9e0a12'
    PowerShellVersion = '7.4'
    CompatiblePSEditions = @('Core')
    RequiredModules   = @(
        @{ ModuleName = 'Microsoft.PowerShell.SecretManagement'; ModuleVersion = '1.1.2' }
    )
    FunctionsToExport = @('Invoke-EndpointProbe', 'Sync-ClusterConfig')
    CmdletsToExport   = @()
    VariablesToExport = @()
    AliasesToExport   = @()
}
```

---

## 4. Hệ sinh thái Build, Lint, Package & Test Toolchain Chuẩn 2026

Sự trưởng thành của kỹ thuật hạ tầng dạng mã (Infrastructure-as-Code) và GitOps đã định hình một bộ công cụ kiểm định chất lượng nghiêm ngặt cho cả hai ngôn ngữ vào năm 2026.

| Hạng mục Toolchain | Hệ sinh thái POSIX / Bash (2026) | Hệ sinh thái PowerShell 7.5 (2026) |
| :--- | :--- | :--- |
| **Static Analyzer / Linter** | **ShellCheck** (phân tích AST viết bằng Haskell, tích hợp LSP `bash-language-server`) | **PSScriptAnalyzer** (phân tích PowerShell AST, tích hợp `PowerShellEditorServices`) |
| **Code Formatter** | **shfmt** (`mvdan/sh`, định dạng chuẩn hóa Google/POSIX/Bash style) | **Invoke-Formatter** (thuộc PSScriptAnalyzer, chuẩn OTBS/Stroustrup) |
| **Test Framework** | **bats-core** (TAP-compliant) & **ShellSpec** (BDD, mocking mạnh) | **Pester v5** (BDD `Describe`/`Context`/`It`, `Mock`, Code Coverage chuẩn JaCoCo/Cobertura) |
| **Package Manager** | Không có trung tâm chính thức (chủ yếu quản trị qua OS package / `Nix` / `Homebrew` / `bpkg`) | **PSResourceGet** (`Microsoft.PowerShell.PSResourceGet` v1.1+, hỗ trợ PSGallery & NuGet v3) |
| **Build Orchestrator** | `Makefile` / `just` / `Taskfile` | **InvokeBuild** / **ModuleBuilder** (gộp `Public`/`Private` thành 1 `.psm1` tối ưu tốc độ nạp) |

:::modern2026 Chuyển dịch Tiêu chuẩn & Toolchain Giai đoạn 2024–2026 | status=evolved
Hai cột mốc lớn đã thay đổi căn bản tiêu chuẩn thực hành sản xuất cho shell scripting tính đến năm 2026:
1. **POSIX.1-2024 (IEEE Std 1003.1-2024 / Issue 8)** chính thức bổ sung `set -o pipefail`, chuỗi thoát ANSI-C `$'...'`, và `read -d` vào chuẩn `sh` di động, thu hẹp khoảng cách giữa kịch bản POSIX thuần chạy trên `dash`/`ash` (Alpine containers) với Bash. Kết hợp cùng **Bash 5.3** (bổ sung `${ ...; }` in-process command substitution), bài toán tối ưu độ trễ và tương thích POSIX đã rõ ràng hơn nhiều.
2. **PowerShell 7.5 (chạy trên .NET 9 LTS/STS)** cùng **`Microsoft.PowerShell.PSResourceGet`** đã thay thế hoàn toàn mô-đun `PowerShellGet` v2 cũ kỹ (vốn phụ thuộc `PackageManagement`/OneGet chậm chạp). Đồng thời, **`$PSNativeCommandUseErrorActionPreference = $true`** (từ 7.4) và **Pester v5** (tách pha `Discovery` và `Run` rõ ràng) biến PowerShell trở thành ngôn ngữ tự động hóa đa nền tảng (Linux/macOS/Windows) có trải nghiệm CI/CD ngang ngửa các ngôn ngữ biên dịch.
:::

Bất kỳ kho mã nguồn shell nào ở cấp độ sản xuất năm 2026 đều nên ép buộc cổng kiểm định CI hai tầng: chạy `shellcheck --severity=style` + `shfmt -d` + `bats test/` cho Bash, và `Invoke-ScriptAnalyzer -EnableExit` + `Invoke-Pester -CI` cho PowerShell trước khi cho phép hợp nhất mã.
