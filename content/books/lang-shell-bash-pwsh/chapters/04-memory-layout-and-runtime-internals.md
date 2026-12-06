# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Hai ngôn ngữ shell trong chuyên đề này đại diện cho hai kiến trúc thực thi hoàn toàn đối cực ở tầng hệ điều hành và bộ nhớ. GNU Bash là một **trình thông dịch duyệt cây AST viết bằng C thuần** điều phối trực tiếp lời gọi hệ thống POSIX (`fork`, `execve`, `pipe`, `dup2`) để chuyển dòng byte thô qua bộ đệm nhân hệ điều hành (kernel space). PowerShell 7.4/7.5 là một **ngôn ngữ động biên dịch sang biểu thức DLR và mã máy JIT trên .NET 9 CLR**, truyền các tham chiếu con trỏ đối tượng quản lý (managed heap references) trong cùng một không gian địa chỉ người dùng (user space). Hiểu rõ cách mỗi dòng cú pháp ánh xạ xuống RAM, CPU cache và kernel giải thích toàn bộ hồ sơ hiệu năng của hai nền tảng.

---

## 1. Kiến trúc Thực thi: Kernel Pipe `fork()`/`execve()` đối chiếu In-Process .NET CLR

Khi Bash thực thi một đường ống hai công đoạn `grep 'ERR' app.log | wc -l`, nhân hệ điều hành phải thực hiện một chuỗi vũ điệu chuyển đổi ngữ cảnh (context switch) tốn kém giữa user space và kernel space:

```text
[Bash Parent PID 1000]
  │
  ├─► pipe(fd[2]) ──► Kernel cấp phát Pipe Ring Buffer (mặc định 64 KiB trên Linux, 16 trang 4 KiB)
  │                   fd[0] = đầu đọc (read end), fd[1] = đầu ghi (write end)
  │
  ├─► fork() ──► [Child 1 PID 1001] (Copy-on-Write page tables từ PID 1000)
  │                 ├─ dup2(fd[1], STDOUT_FILENO) ; close(fd[0]); close(fd[1])
  │                 └─ execve("/usr/bin/grep", ...) ──► Thay toàn bộ địa chỉ ảo bằng ELF `grep`
  │                                                      write(1, bytes) ──► Kernel Pipe Buffer
  │
  ├─► fork() ──► [Child 2 PID 1002]
  │                 ├─ dup2(fd[0], STDIN_FILENO)  ; close(fd[0]); close(fd[1])
  │                 └─ execve("/usr/bin/wc", ...)   ──► Thay địa chỉ ảo bằng ELF `wc`
  │                                                      read(0, buf) ◄──── Kernel Pipe Buffer
  │
  └─► close(fd[0]); close(fd[1]); waitpid(-1, ...) ──► Thu mã thoát vào ${PIPESTATUS[@]}
```

Mọi dữ liệu chảy qua đường ống UNIX đều đi qua tối thiểu hai lần sao chép bộ nhớ qua ranh giới nhân (user buffer tiến trình A $\rightarrow$ kernel pipe page $\rightarrow$ user buffer tiến trình B, trừ khi chương trình dùng `splice(2)`), kèm chi phí khởi tạo bảng trang CoW, nạp trình liên kết động `ld-linux.so`, và phá hủy toàn bộ tiến trình khi hoàn tất. Tuy nhiên, đổi lại, mỗi công đoạn được cô lập bộ nhớ tuyệt đối ở mức phần cứng (MMU), tận dụng ngay đa nhân CPU song song tự nhiên, và nhân hệ điều hành tự động áp đặt cơ chế điều tiết luồng (**backpressure**): khi bộ đệm pipe 64 KiB đầy, lời gọi `write()` của tiến trình phát sẽ tự động ngủ (block) cho đến khi tiến trình nhận gọi `read()`.

Ngược lại, một đường ống PowerShell `Get-Content app.log | Where-Object { $_ -match 'ERR' } | Measure-Object` diễn ra **hoàn toàn bên trong một tiến trình `pwsh` duy nhất và trên cùng một luồng OS (single-threaded synchronous streaming)**:

```text
[Tiến trình pwsh duy nhất - .NET 9 CLR Managed Heap]
  │
  PipelineProcessor (một OS thread duy nhất)
  ├─ Stage 1: Get-Content
  │     BeginProcessing() ─► Mở FileStream
  │     ProcessRecord()   ─► Đọc 1 dòng ─► Cấp phát [PSObject -> System.String] trên Gen0 Heap
  │                          Đẩy con trỏ 8-byte vào Pipe nội bộ ──────┐
  │                                                                      ▼
  ├─ Stage 2: Where-Object                                   [Reference Pointer - Zero Copy]
  │     ProcessRecord()   ─► Nhận trực tiếp tham chiếu $_ (không copy byte, không syscall)
  │                          Khớp Regex qua DLR CallSite ─► Nếu đúng, đẩy tiếp con trỏ ──┐
  │                                                                                      ▼
  └─ Stage 3: Measure-Object                                            [Reference Pointer]
        ProcessRecord()   ─► Tăng bộ đếm nội bộ `Count++` (trên stack/struct)
        EndProcessing()   ─► Xuất 1 đối tượng [GenericMeasureInfo]
        Clean()           ─► Giải phóng FileStream kể cả khi pipeline bị ngắt sớm
```

Không có `fork()`, không có `execve()`, không có tuần tự hóa sang văn bản rồi phân tích ngược lại (serialize/parse). Đối tượng đi qua pipeline chỉ là truyền con trỏ 64-bit trên cùng một Managed Heap.

---

## 2. Bố cục Bộ nhớ (Memory Layout): `SHELL_VAR` C Struct đối chiếu .NET `PSObject`

### 2.1. Bên trong bộ nhớ của GNU Bash (C Runtime)
Bash phân tích mã nguồn bằng parser sinh từ GNU Bison (`parse.y`) thành cây cấu trúc C `COMMAND` (`cm_simple`, `cm_connection`, `cm_for`, `cm_if`, ...) và duyệt trực tiếp cây này không qua bytecode hay JIT. Mọi biến nằm trong chuỗi bảng băm liên kết `VAR_CONTEXT` (phục vụ dynamic scoping cho các lời gọi hàm lồng nhau). Mỗi mục biến là một struct C `SHELL_VAR` trên heap C (`malloc`):

```c
/* Minh họa rút gọn cấu trúc nội bộ của GNU Bash (variables.h & array.h) */
typedef struct variable {
    char *name;                /* Con trỏ tên biến trên heap (NUL-terminated) */
    char *value;               /* Con trỏ giá trị: char* (scalar), ARRAY* (-a), hoặc HASH_TABLE* (-A) */
    char *exportstr;           /* Bộ đệm cache dạng "NAME=VALUE" để truyền thẳng vào envp của execve() */
    sh_var_value_func_t *dynamic_value;   /* Hook tính động cho $SECONDS, $RANDOM, $LINENO */
    sh_var_assign_func_t *assign_func;
    int attributes;            /* Bitmask: att_readonly, att_integer, att_array, att_assoc, att_nameref */
    int context;               /* Độ sâu khung lời gọi hàm (call-frame depth) phục vụ `local` */
} SHELL_VAR;

/* Mảng đánh chỉ số (-a) KHÔNG phải mảng liên tục mà là danh sách liên kết hai chiều thưa! */
typedef struct array_element {
    arrayind_t ind;            /* Chỉ số 64-bit (intmax_t) */
    char *value;               /* Chuỗi giá trị C */
    struct array_element *next, *prev;
} ARRAY_ELEMENT;
```

Cấu trúc này phơi bày ngay một hệ quả hiệu năng ít người biết: truy cập chỉ số ngẫu nhiên `${arr[50000]}` trên mảng đánh chỉ số kích thước lớn trong Bash phải **duyệt tuyến tính $O(n)$** dọc theo danh sách liên kết hai chiều (dù Bash có lưu con trỏ `lastref` để tối ưu truy cập tuần tự $O(1)$). Trong khi đó, mảng kết hợp `declare -A` sử dụng `HASH_TABLE` với hàm băm FNV-1a nên tra cứu đạt $O(1)$ trung bình — thậm chí nhanh hơn mảng đánh chỉ số khi số phần tử lên hàng chục nghìn và truy cập ngẫu nhiên!

### 2.2. Bên trong bộ nhớ của PowerShell 7.5 (.NET 9 Managed Heap)
Mọi đối tượng tham chiếu trên .NET 64-bit (x86_64 / ARM64) đều mang phần đầu cố định **16 byte** gồm `ObjectHeader / SyncBlockIndex` (8 byte, dùng cho lock `Monitor`, mã băm mặc định và cờ GC mark) và `MethodTable*` (8 byte, trỏ tới bảng phương thức ảo vtable và siêu dữ liệu kiểu), theo sau là các trường dữ liệu căn chỉnh (alignment) theo ranh giới 8 byte.

Điểm mấu chốt tạo nên sự chênh lệch bộ nhớ của PowerShell nằm ở lớp vỏ **`PSObject`** và **Extended Type System (ETS)**:

```text
[Stack Frame của luồng pwsh]            [.NET 9 Managed Heap - 64-bit]
┌─────────────────────────┐             ┌──────────────────────────────────────────────────┐
│ $obj (8-byte ref) ──────┼────────────►│ PSObject (Header 16B + Fields ~48–64B)           │
└─────────────────────────┘             │  ├─ _immediateBaseObject ──► [PSCustomObject]    │
                                        │  ├─ _instanceMembers     ──► [MemberCollection]  │
                                        │  │     ├─ "Name"  ─► PSNoteProperty("api")       │
                                        │  │     └─ "Port"  ─► PSNoteProperty(8080 boxed!) │
                                        │  └─ _typeNames           ──► [ConsolidatedList]  │
                                        └──────────────────────────────────────────────────┘
  SO SÁNH VỚI PowerShell `class` (biên dịch IL thẳng thành .NET Type):
┌─────────────────────────┐             ┌──────────────────────────────────────────────────┐
│ $rec (8-byte ref) ──────┼────────────►│ ServiceMetric (Header 16B + Fields 24B = 40B)    │
└─────────────────────────┘             │  ├─ Service (8B ref -> System.String)            │
                                        │  ├─ StatusCode (4B Int32 + 4B padding, unboxed!) │
                                        │  └─ LatencyMs  (8B Double, unboxed!)             │
                                        └──────────────────────────────────────────────────┘
```

Một `[PSCustomObject]@{ Name = 'api'; Port = 8080 }` tiêu tốn tới vài trăm byte trên heap vì nó phải cấp phát đối tượng bọc `PSObject`, bộ sưu tập thành viên động, từng đối tượng `PSNoteProperty`, và đóng hộp (**boxing**) số nguyên `8080` thành đối tượng heap 24 byte. Trái lại, một thể hiện của `class ServiceMetric` do PowerShell biên dịch trực tiếp thành mã IL của .NET chỉ chiếm đúng 40 byte liên tục, không đóng hộp số nguyên hay số thực, và tận dụng tối ưu CPU L1/L2 cache.

---

## 3. Pipeline Biên dịch, DLR CallSite & Quản lý Bộ nhớ (GC vs OS Reclaim)

PowerShell 7.5 không chỉ là trình thông dịch cây AST ngây thơ. Bộ máy thực thi sử dụng kiến trúc biên dịch hai tầng kết hợp **Dynamic Language Runtime (DLR)**:
1. **Parse → AST (`System.Management.Automation.Language.Parser`)**: Phân tích kịch bản thành cây AST bất biến giàu thông tin (dùng chung cho thực thi, IntelliSense và `PSScriptAnalyzer`).
2. **AST → DLR Expression Trees (`Compiler.cs`)**: Chuyển đổi AST sang cây biểu thức `.NET`.
3. **Interpreter → Tiered RyuJIT**: Để giảm thời gian khởi động cho các đoạn mã chỉ chạy 1 lần, PowerShell chạy qua **Expression Interpreter** nhẹ ở những lượt đầu; khi một vòng lặp hoặc hàm vượt ngưỡng nóng (`CompileThreshold`, mặc định 16 lượt lặp), .NET biên dịch cây biểu thức đó thành `DynamicMethod` mã IL và **RyuJIT (.NET 9)** tối ưu hóa nó thành mã máy bản địa (native x64/ARM64 machine code).
4. **DLR Polymorphic Inline Cache (`CallSite<T>`)**: Vì kiểu dữ liệu của biến `$x` trong biểu thức `$x.Length` có thể thay đổi lúc chạy, PowerShell dùng `PSGetMemberBinder` gắn với bộ nhớ đệm 3 tầng (L0/L1/L2). Lần gọi đầu tiên thực hiện tra cứu reflection/ETS tốn kém rồi lưu quy tắc kiểm tra kiểu (`if (x.GetType() == typeof(string)) return ((string)x).Length`) vào cache; các lượt gọi kế tiếp trên cùng kiểu dữ liệu chỉ tốn một phép so sánh con trỏ `MethodTable*`.

```powershell
# Minh họa đo trực tiếp chênh lệch cấp phát GC & tốc độ giữa PSCustomObject vs PowerShell Class
class FastRow { [int]$Id; [double]$Score; FastRow([int]$i, [double]$s) { $this.Id = $i; $this.Score = $s } }

$n = 100000
[GC]::Collect(); $mem1 = [GC]::GetTotalMemory($true)
$sw1 = [System.Diagnostics.Stopwatch]::StartNew()
$list1 = [System.Collections.Generic.List[object]]::new($n)
for ($i = 0; $i -lt $n; $i++) { $list1.Add([PSCustomObject]@{ Id = $i; Score = $i * 1.5 }) }
$sw1.Stop(); $delta1 = ([GC]::GetTotalMemory($false) - $mem1) / 1MB

[GC]::Collect(); $mem2 = [GC]::GetTotalMemory($true)
$sw2 = [System.Diagnostics.Stopwatch]::StartNew()
$list2 = [System.Collections.Generic.List[FastRow]]::new($n)
for ($i = 0; $i -lt $n; $i++) { $list2.Add([FastRow]::new($i, $i * 1.5)) }
$sw2.Stop(); $delta2 = ([GC]::GetTotalMemory($false) - $mem2) / 1MB

"PSCustomObject : {0:N0} ms | Heap ~{1:N1} MB" -f $sw1.ElapsedMilliseconds, $delta1
"PowerShell class: {0:N0} ms | Heap ~{1:N1} MB" -f $sw2.ElapsedMilliseconds, $delta2
```

Về **quản lý bộ nhớ**:
- **Bash**: Không có Garbage Collector. Mọi biến toàn cục hay mảng cấp phát qua `malloc` sống đến khi gọi `unset` hoặc tiến trình kết thúc. Với các tiến trình con sinh từ `fork()`, OS thu hồi toàn bộ vùng nhớ tức thì khi tiến trình con thoát (exit), giúp kịch bản ngắn hạn gần như không bao giờ gặp áp lực phân mảnh dài hạn; nhưng một vòng lặp dài ngày (daemon) viết bằng Bash nếu tạo mảng/biến động liên tục rất dễ rò rỉ bộ nhớ tiến trình cha.
- **PowerShell (.NET 9 GC)**: Vận hành bộ thu gom rác phân thế hệ (Generational Mark-Sweep-Compact: **Gen0** cho đối tượng ngắn hạn trong pipeline, **Gen1**, **Gen2** cho dữ liệu sống lâu, và **LOH — Large Object Heap** cho mảng/chuỗi $\ge 85.000$ byte không bị nén mặc định). Nếu kịch bản viết `$result += $item` trong vòng lặp 50.000 lần, các mảng sao chép nhanh chóng vượt ngưỡng 85 KB, tràn vào LOH và kích hoạt liên tiếp các đợt **Full Gen2 GC Stop-the-World** làm đóng băng kịch bản.

:::concept Điểm mấu chốt về Tầng Bộ nhớ & ABI
- **Bash** trả chi phí ở **biên giới hệ điều hành**: mỗi lần `$(...)` hay đường ống là các lời gọi `fork()`/`pipe()`/`execve()` và bản sao trang bộ nhớ qua kernel, nhưng bản thân quá trình khởi động shell chỉ tốn ~2–5 ms và chiếm ~3–5 MB RSS.
- **PowerShell** trả chi phí **trả trước (upfront)** ở khởi động .NET 9 CLR + nạp assembly (~120–350 ms, ~45–80 MB RSS) và ở lớp bọc `PSObject`/DLR dispatch; nhưng một khi đã chạy bên trong cùng tiến trình, việc truyền hàng trăm nghìn đối tượng có cấu trúc qua pipeline hay gọi trực tiếp thư viện .NET lại nhanh hơn Bash hàng chục lần vì loại bỏ hoàn toàn `fork()` và parse văn bản lặp lại.
:::
