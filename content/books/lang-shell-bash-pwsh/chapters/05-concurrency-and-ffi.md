# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Khả năng điều phối tác vụ song song và vượt qua biên giới ngôn ngữ để gọi thẳng mã máy bản địa (C ABI, thư viện `.so`/`.dll`, hoặc tiện ích hệ thống) là thước đo cuối cùng quyết định giới hạn ứng dụng của một shell. Bash và PowerShell đi theo hai triết lý đồng thời và FFI tương phản sâu sắc: Bash xem **tiến trình hệ điều hành độc lập** là đơn vị đồng thời duy nhất và mở rộng native qua **Loadable Builtins (`enable -f`)** biên dịch bằng C; PowerShell tận dụng trực tiếp **ThreadPool & RunspacePool của .NET CLR** cho đồng thời chia sẻ bộ nhớ, đồng thời kết nối xuống tầng C ABI của cả Windows lẫn Linux thông qua cơ chế **P/Invoke (`[DllImport]`)** của .NET.

---

## 1. Mô hình Đồng thời trong Bash: Multi-Process Worker Pool, `wait -n` & `coproc`

Bash hoàn toàn không có khái niệm luồng (OS thread), goroutine hay async/await trong cùng tiến trình. Mọi tính đồng thời đều dựa trên **đa tiến trình (multi-processing)** sinh bởi `fork()` qua toán tử nền `&`, giao tiếp bằng đường ống (pipe/FIFO), tín hiệu POSIX (`SIGCHLD`, `SIGTERM`) và tệp khóa.

Một sai lầm phổ biến là khởi chạy hàng trăm tác vụ `&` không kiểm soát gây cạn kiệt PID hoặc làm nghẽn I/O. Kể từ **Bash 4.3 (`wait -n`)** và **Bash 5.1 (`wait -n -p finished_pid`)**, Bash hỗ trợ xây dựng **Bounded Worker Pool (bể tiến trình giới hạn độ song song)** cực kỳ gọn nhẹ ngay trong shell thuần mà không cần phụ thuộc công cụ ngoài như `GNU parallel`: mỗi khi số tiến trình con đang chạy chạm ngưỡng `MAX_JOBS`, shell gọi `wait -n -p done_pid` để ngủ thụ động ở kernel cho đến khi *bất kỳ* worker nào hoàn thành và thu thập ngay cả PID lẫn mã thoát của nó.

Bên cạnh đó, từ khóa `coproc` tạo một tiến trình nền gắn sẵn hai đường ống ẩn danh hai chiều (`${COPROC[0]}` để đọc đầu ra và `${COPROC[1]}` để ghi đầu vào), rất thích hợp giữ một tiến trình dịch vụ nặng (như `bc -l`, `jq --unbuffered`, hoặc `sqlite3`) sống xuyên suốt kịch bản thay vì `fork/exec` hàng nghìn lần trong vòng lặp.

```bash
#!/usr/bin/env bash
# Bash 5.1+: Bounded Multi-Process Worker Pool dùng `wait -n -p` & thu thập mã thoát
set -euo pipefail

readonly MAX_WORKERS=4
targets=(api-01 api-02 api-03 auth-01 auth-02 db-01 cache-01 worker-01)
declare -A pid_to_target=()
failures=0

check_node() {
    local host=$1
    # Mô phỏng tác vụ I/O mạng độc lập trong tiến trình con
    sleep "0.$(( RANDOM % 4 + 1 ))"
    [[ "$host" != "db-01" ]]
}

reap_one() {
    local done_pid="" rc=0
    wait -n -p done_pid || rc=$?
    local target="${pid_to_target[$done_pid]}"
    unset 'pid_to_target[$done_pid]'
    if (( rc != 0 )); then
        printf '[FAIL] %s (pid=%s, exit=%d)\n' "$target" "$done_pid" "$rc" >&2
        (( ++failures ))
    else
        printf '[OK]   %s (pid=%s)\n' "$target" "$done_pid"
    fi
}

for host in "${targets[@]}"; do
    while (( ${#pid_to_target[@]} >= MAX_WORKERS )); do
        reap_one
    done
    check_node "$host" &
    pid_to_target[$!]="$host"
done

while (( ${#pid_to_target[@]} > 0 )); do
    reap_one
done

printf 'Hoàn tất: %d nút lỗi.\n' "$failures"
exit $(( failures > 0 ? 1 : 0 ))
```

---

## 2. Mô hình Đồng thời 3 Tầng trong PowerShell 7.4/7.5

PowerShell kế thừa sức mạnh đa luồng thực thụ của .NET 9 CLR, nhưng vì trạng thái phiên làm việc (`Runspace` chứa biến, hàm, module, thư mục hiện hành) **không an toàn luồng (not thread-safe)** nếu nhiều luồng cùng ghi đồng thời vào một Runspace, kiến trúc đồng thời của PowerShell xoay quanh khái niệm **Runspace cô lập** với 3 tầng lựa chọn rõ ràng:

1. **Background Jobs (`Start-Job`)**: Khởi chạy hẳn một tiến trình `pwsh` con mới cho mỗi job, trao đổi đối tượng qua giao thức tuần tự hóa **CLIXML** trên stdin/stdout. Độ cô lập cao nhất nhưng chi phí khởi động (hàng trăm ms) và RAM (vài chục MB mỗi job) cực lớn — chỉ phù hợp tác vụ chạy dài cần cô lập tiến trình.
2. **ThreadJobs (`Start-ThreadJob`) & `ForEach-Object -Parallel` (PowerShell 7+)**: Sử dụng **RunspacePool** chạy trên cùng tiến trình `pwsh` thông qua .NET `ThreadPool`. Mỗi luồng công nhân mượn một Runspace nhẹ riêng biệt, chia sẻ được các tham chiếu đối tượng .NET **thread-safe** từ luồng cha qua phạm vi `$using:` (như `ConcurrentDictionary`, `ConcurrentBag`, `HttpClient`) mà **không tốn chi phí tuần tự hóa CLIXML**!
3. **Lập trình trực tiếp .NET `RunspaceFactory` & `Task<T>`**: Khi cần kiểm soát tinh vi `InitialSessionState` (chỉ nạp trước đúng 1 module cần thiết thay vì toàn bộ môi trường) hoặc chạy song song hàng nghìn tác vụ I/O bất đồng bộ thực sự (non-blocking async I/O) qua `System.Threading.Tasks.Task::WhenAll()`.

```powershell
# PowerShell 7.5: Chạy song song bằng RunspacePool + ConcurrentDictionary (Zero CLIXML)
$targets = @('api-01', 'api-02', 'auth-01', 'db-01', 'cache-01', 'worker-01')

# Cấu trúc thread-safe .NET chia sẻ trực tiếp giữa các luồng qua biến $using:
$summary = [System.Collections.Concurrent.ConcurrentDictionary[string, hashtable]]::new()

$targets | ForEach-Object -ThrottleLimit 4 -Parallel {
    $hostName = $_
    $dict     = $using:summary
    $sw       = [System.Diagnostics.Stopwatch]::StartNew()

    # Mỗi luồng có Runspace độc lập, nhưng dùng chung vùng nhớ Heap của tiến trình
    Start-Sleep -Milliseconds (Get-Random -Minimum 50 -Maximum 250)
    $ok = ($hostName -ne 'db-01')
    $sw.Stop()

    $dict[$hostName] = @{
        Healthy   = $ok
        ElapsedMs = $sw.ElapsedMilliseconds
        ThreadId  = [System.Environment]::CurrentManagedThreadId
    }
}

$summary.GetEnumerator() | Sort-Object Key | ForEach-Object {
    [PSCustomObject]@{
        Host      = $_.Key
        Healthy   = $_.Value.Healthy
        ElapsedMs = $_.Value.ElapsedMs
        ThreadId  = $_.Value.ThreadId
    }
}
```

---

## 3. Giao tiếp Native (FFI) & Biên giới C ABI

### 3.1. Bash Loadable Builtins (`enable -f`): Mở rộng trực tiếp qua Thư viện `.so`
Rất ít lập trình viên biết rằng GNU Bash hỗ trợ một **C ABI chính thức** để nạp thư viện chia sẻ (`.so` trên Linux, `.dylib` trên macOS) trực tiếp vào không gian địa chỉ của shell thông qua lệnh `enable -f ./mybuiltin.so mycmd`. Khác với việc gọi chương trình ngoài (phải `fork()` + `execve()`), một Loadable Builtin chạy **ngay bên trong tiến trình Bash**, có thể đọc và ghi thẳng biến shell qua hàm C `bind_variable()` mà không tốn một lần chuyển đổi tiến trình nào. Bản thân gói nguồn GNU Bash cũng đi kèm hàng loạt ví dụ thực chiến trong `examples/loadables/` (như `sleep`, `realpath`, `csv`, `stat`, `mktemp`).

```c
/* fast_fnv.c — Bash Loadable Builtin (.so) tính băm FNV-1a 64-bit không fork()
 * Biên dịch trên Linux (cần gói bash-builtins / headers):
 *   gcc -shared -fPIC -O2 -I/usr/include/bash -I/usr/include/bash/include \
 *       fast_fnv.c -o libfast_fnv.so
 * Nạp & dùng trong Bash:
 *   enable -f ./libfast_fnv.so fast_fnv
 *   fast_fnv "payload-data" OUT_HASH ; echo "$OUT_HASH"
 */
#include <stdint.h>
#include <stdio.h>
#include "builtins.h"
#include "shell.h"

static int fast_fnv_builtin(WORD_LIST *list) {
    if (!list || !list->word) return EXECUTION_FAILURE;

    const unsigned char *p = (const unsigned char *)list->word->word;
    uint64_t hash = 14695981039346656037ULL;
    while (*p) {
        hash ^= (uint64_t)(*p++);
        hash *= 1099511628211ULL;
    }

    char hex[17];
    snprintf(hex, sizeof(hex), "%016llx", (unsigned long long)hash);

    /* Nếu có đối số thứ 2, gán thẳng vào biến Bash (zero-stdout, zero-subshell) */
    if (list->next && list->next->word) {
        bind_variable(list->next->word->word, hex, 0);
    } else {
        printf("%s\n", hex);
    }
    return EXECUTION_SUCCESS;
}

static char *fast_fnv_doc[] = { "Tính băm FNV-1a 64-bit in-process.", (char *)NULL };

struct builtin fast_fnv_struct = {
    "fast_fnv",          /* Tên lệnh đăng ký trong Bash */
    fast_fnv_builtin,    /* Con trỏ hàm C thực thi */
    BUILTIN_ENABLED,     /* Cờ kích hoạt mặc định */
    fast_fnv_doc,        /* Chuỗi trợ giúp `help fast_fnv` */
    "fast_fnv <string> [out_var]",
    0
};
```

### 3.2. PowerShell P/Invoke (`Add-Type` + `[DllImport]`) & Biên giới Native CLI 7.4+
Nhờ chạy trên .NET 9 CLR, PowerShell sở hữu khả năng FFI hạng nhất tới bất kỳ thư viện C động nào (`.dll` trên Windows, `.so` trên Linux, `.dylib` trên macOS) mà không cần cài trình biên dịch C ngoài: cmdlet `Add-Type` triệu hồi trực tiếp trình biên dịch Roslyn C# tích hợp sẵn trong bộ nhớ để sinh ra lớp wrapper `[DllImport(...)]` với đầy đủ kiểm soát marshaling C ABI (`StructLayout`, `MarshalAs`, `SetLastError`).

```powershell
# PowerShell 7.5: Gọi trực tiếp hàm C ABI trên cả Linux (libc.so.6) lẫn Windows (kernel32.dll)
if ($IsLinux) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class NativeLinux {
    [StructLayout(LayoutKind.Sequential)]
    public struct Timespec {
        public long tv_sec;
        public long tv_nsec;
    }

    [DllImport("libc.so.6", SetLastError = true)]
    public static extern int clock_gettime(int clk_id, out Timespec tp);
}
'@
    $ts = [NativeLinux+Timespec]::new()
    $rc = [NativeLinux]::clock_gettime(1, [ref]$ts) # CLOCK_MONOTONIC = 1
    if ($rc -ne 0) { throw "clock_gettime thất bại, errno=$([System.Runtime.InteropServices.Marshal]::GetLastPInvokeError())" }
    "Linux Monotonic Clock: $($ts.tv_sec)s + $($ts.tv_nsec)ns"
}
elseif ($IsWindows) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class NativeWin32 {
    [DllImport("kernel32.dll")]
    public static extern ulong GetTickCount64();
}
'@
    "Windows Uptime: $([NativeWin32]::GetTickCount64()) ms"
}
```

Bên cạnh C ABI trực tiếp, PowerShell 7.3–7.5 cũng đã vá triệt để hai lỗ hổng lịch sử tại biên giới gọi tiến trình native CLI bên ngoài:
1. **`$PSNativeCommandArgumentPassing = 'Standard'` (mặc định từ 7.3)**: Sửa dứt điểm lỗi cắt hỏng dấu ngoặc kép và chuỗi rỗng khi truyền đối số sang chương trình native Windows (như `curl.exe -d '{"k":"v"}'`).
2. **Bảo toàn luồng byte thô (Raw Byte Stream Preservation, từ 7.4)**: Trước đây, lệnh `cat image.png | gzip > out.gz` trong PowerShell từng làm hỏng toàn bộ dữ liệu nhị phân vì engine cố giải mã `stdout` thành chuỗi UTF-8 rồi mã hóa lại. Kể từ PowerShell 7.4, khi cả hai vế của toán tử `|` hoặc `>` đều là lệnh native/tệp, PowerShell nối trực tiếp luồng byte nhị phân mà không đụng tới bộ mã hóa chuỗi.

:::concept So sánh Ranh giới Đồng thời & FFI
- **Đồng thời**: Bash mạnh ở cô lập cấp tiến trình (crash một worker không kéo sập shell cha) và chi phí `fork()` rất thấp trên Linux, nhưng mọi dữ liệu trao đổi phải đi qua serialization/pipe/file. PowerShell `ForEach-Object -Parallel` + RunspacePool vượt trội khi cần chia sẻ cấu trúc dữ liệu phức tạp trong bộ nhớ (`ConcurrentDictionary`) và tái sử dụng kết nối mạng (`HttpClient`) giữa nhiều luồng.
- **FFI**: Bash Loadable Builtins (`enable -f`) cực nhanh nhưng phụ thuộc vào bộ header chính xác của phiên bản Bash đích và trình biên dịch C trên máy đích (tính di động kém). PowerShell `Add-Type` + P/Invoke tự biên dịch C# trong bộ nhớ, định nghĩa struct C ABI rõ ràng và hoạt động đồng nhất trên Windows/Linux/macOS, chỉ trả chi phí biên dịch Roslyn một lần (~150–300 ms) khi nạp kịch bản.
:::
