# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Trong các hệ thống .NET quy mô lớn, độ tin cậy không chỉ đến từ thuật toán cốt lõi mà phụ thuộc trực tiếp vào cách mã nguồn phân định ranh giới giữa lỗi nghiệp vụ và ngoại lệ hệ thống, cách đóng gói biên giới assembly để hỗ trợ trimming, cũng như kỷ luật cấu hình MSBuild/NuGet/Source Generators. Năm 2026 (thời điểm .NET 10 LTS và .NET 9 STS vận hành song hành trong sản xuất), chuỗi công cụ .NET đã dịch chuyển mạnh từ "cấu hình lỏng + reflection lúc chạy" sang "phân tích tĩnh tại thời điểm biên dịch + build có thể tái lập (deterministic & AOT-ready)".

## 1. Chiến lược Xử lý Lỗi: Exceptions vs `Result<T, E>` và Quy chuẩn Hiệu năng

Nền tảng CLR hỗ trợ cơ chế **Structured Exception Handling (SEH)** ở mức hệ điều hành/runtime: đường chạy bình thường (happy path) gần như **zero-cost** nhờ bảng tra cứu metadata ngoại lệ ngoài luồng (zero-cost exception tables), nhưng khi một `Exception` thực sự bị ném ra (`throw`), runtime phải thực hiện stack unwinding, đối chiếu filter và khởi tạo `StackTrace` — tiêu tốn hàng nghìn đến hàng chục nghìn chu kỳ CPU.

Do đó, quy chuẩn kỹ thuật .NET hiện đại tách bạch hai loại lỗi rõ rệt:
1. **Lỗi dị thường & vi phạm hợp đồng** (`ArgumentNullException`, `IOException`, `OutOfMemoryException`, mất kết nối hạ tầng đột ngột): sử dụng `Exception` kèm `try / catch (...) when (filter) / finally`. Đặc biệt, **Exception Filters** (`when`) thực thi *trước* khi stack bị unwind, bảo toàn nguyên vẹn khung ngăn xếp gốc cho crash dump và debugger.
2. **Lỗi nghiệp vụ có thể dự đoán & đường nóng (hot paths)**: tránh `throw` để điều khiển luồng. Trong C#, BCL sử dụng mẫu **`TryParse` / `TryGetValue`** (trả về `bool` + `out` parameter) hoặc kiểu **`Result<T, TError>`** tự định nghĩa (`readonly record struct`) để không cấp phát trên heap. Trong F#, `Result<'T, 'TError>` là kiểu chuẩn nằm sẵn trong `FSharp.Core`, kết hợp tự nhiên với `Result.bind` và `result {}`.

```csharp
// C# 13/14: Zero-allocation Result struct & Exception Filter bảo toàn stack
public readonly record struct ParseResult<T>(bool IsSuccess, T Value, string? Error)
{
    public static ParseResult<T> Ok(T value) => new(true, value, null);
    public static ParseResult<T> Fail(string error) => new(false, default!, error);
}

public static class ConfigLoader
{
    public static ParseResult<int> ParsePort(ReadOnlySpan<char> raw)
    {
        if (!int.TryParse(raw, out int port))
            return ParseResult<int>.Fail("Invalid integer format");
        return port is >= 1 and <= 65535
            ? ParseResult<int>.Ok(port)
            : ParseResult<int>.Fail("Port out of valid TCP range");
    }

    public static async Task<string> ReadWithFilterAsync(string path, CancellationToken ct)
    {
        try
        {
            return await File.ReadAllTextAsync(path, ct);
        }
        // Exception filter kiểm tra trước khi stack unwind
        catch (IOException ex) when ((ex.HResult & 0xFFFF) == 32) // ERROR_SHARING_VIOLATION
        {
            await Task.Delay(50, ct);
            return await File.ReadAllTextAsync(path, ct);
        }
    }
}
```

## 2. Hệ thống Module, Assembly & Kiểm soát Phạm vi Truy cập (Visibility)

Khác với Rust (crate/module đồng nhất với cây thư mục) hay Go (package theo thư mục), .NET tách biệt hai khái niệm:
- **Namespace** (`namespace Billing.Core;`): chỉ là không gian tên logic để tránh đụng độ định danh, không tạo ranh giới đóng gói hay đóng băng ABI.
- **Assembly** (`.dll`): đơn vị biên dịch, triển khai, cấp phiên bản và kiểm soát phạm vi thực sự của CLR. Mỗi tệp `.csproj` / `.fsproj` biên dịch thành một assembly.

Bộ bổ ngữ truy cập trong C# cung cấp độ mịn cao để bảo vệ ranh giới kiến trúc:
- `public`: phơi bày ra mọi assembly bên ngoài.
- `internal`: chỉ nhìn thấy trong cùng assembly (hoặc assembly kiểm thử được cấp quyền tường minh qua `<InternalsVisibleTo>`).
- `protected internal` (OR logic) và `private protected` (AND logic: chỉ lớp con nằm trong cùng assembly).
- **`file`** (từ C# 11): giới hạn tầm nhìn của kiểu **chỉ trong đúng một tệp `.cs`**, cực kỳ hữu ích để ẩn các lớp trợ giúp sinh ra bởi Roslyn Source Generators mà không gây xung đột tên với mã người dùng.

Trong F#, **thứ tự khai báo tệp** trong `.fsproj` có ý nghĩa biên dịch bắt buộc: tệp đứng sau chỉ nhìn thấy mã ở tệp đứng trước (từ trên xuống dưới), loại trừ hoàn toàn phụ thuộc vòng (circular dependencies) ở tầng kiến trúc. F# đồng thời hỗ trợ **Signature Files (`.fsi`)** tương tự OCaml: tệp `.fsi` khai báo chính xác giao diện công khai của module, giúp tách bạch hợp đồng API và tăng tốc kiểm tra kiểu song song (parallel type-checking) trên giải pháp lớn.

## 3. Build Toolchain Chuẩn 2026: SDK-style MSBuild, CPM, Source Generators & Roslyn Analyzers

Toolchain .NET năm 2026 xoay quanh CLI thống nhất `dotnet` kết hợp định dạng dự án **SDK-style** tối giản và quản lý tập trung toàn kho mã (monorepo-friendly). Bốn trụ cột không thể thiếu trong một repository .NET chuyên nghiệp hiện nay gồm:

1. **`Directory.Build.props` & `Directory.Packages.props` (Central Package Management — CPM)**: Thay vì lặp lại phiên bản NuGet và cờ biên dịch ở hàng chục tệp `.csproj`, mọi phiên bản thư viện được ghim tập trung tại `Directory.Packages.props`, còn chuẩn ngôn ngữ, NRT, cảnh báo thành lỗi (`TreatWarningsAsErrors`), và cấp độ phân tích tĩnh (`AnalysisLevel=latest-recommended`) áp đặt đồng bộ qua `Directory.Build.props`.
2. **File-based / Deterministic Build & Lock File (`packages.lock.json`)**: Đảm bảo bản dựng CI/CD hoàn toàn lặp lại, chống tấn công chuỗi cung ứng (NuGet package source mapping & transitive pinning). Từ .NET 10, `dotnet run app.cs` thậm chí cho phép chạy trực tiếp script C# đơn tệp không cần `.csproj` cho tác vụ tự động hóa nhanh.
3. **Roslyn Incremental Source Generators (`IIncrementalGenerator`)**: Thay thế gần như toàn bộ reflection lúc chạy cho JSON serialization (`System.Text.Json`), Regex (`[GeneratedRegex]`), Logging (`[LoggerMessage]`), DI và P/Invoke (`[LibraryImport]`). Do chạy theo đồ thị gia tăng trong tiến trình biên dịch, IDE và build vẫn giữ phản hồi nhanh.
4. **Microsoft.Testing.Platform (MTP) & Testing Ecosystem**: Bên cạnh `xUnit v3`, `NUnit` và `TUnit` (framework kiểm thử source-generated hỗ trợ NativeAOT gốc), nền tảng chạy kiểm thử mới **Microsoft.Testing.Platform** dần thay thế kiến trúc `VSTest` cũ kỹ, rút ngắn đáng kể thời gian khởi động test runner và cho phép biên dịch bộ test thành thực thi NativeAOT độc lập.

```xml
<!-- Directory.Build.props: Chuẩn cấu hình .NET 10 / 2026 cho toàn bộ solution -->
<Project>
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <LangVersion>14</LangVersion>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
    <AnalysisLevel>latest-recommended</AnalysisLevel>
    <EnforceCodeStyleInBuild>true</EnforceCodeStyleInBuild>
    <Deterministic>true</Deterministic>
    <ContinuousIntegrationBuild Condition="'$(CI)' == 'true'">true</ContinuousIntegrationBuild>

    <!-- Kích hoạt cảnh báo sớm về tương thích Trimming và NativeAOT -->
    <EnableTrimAnalyzer>true</EnableTrimAnalyzer>
    <EnableAotAnalyzer>true</EnableAotAnalyzer>
    <EnableSingleFileAnalyzer>true</EnableSingleFileAnalyzer>
  </PropertyGroup>
</Project>
```

```xml
<!-- Directory.Packages.props: Central Package Management + Transitive Pinning -->
<Project>
  <PropertyGroup>
    <ManagePackageVersionsCentrally>true</ManagePackageVersionsCentrally>
    <CentralPackageTransitivePinningEnabled>true</CentralPackageTransitivePinningEnabled>
  </PropertyGroup>
  <ItemGroup>
    <PackageVersion Include="BenchmarkDotNet" Version="0.14.0" />
    <PackageVersion Include="TUnit" Version="0.19.0" />
    <PackageVersion Include="System.IO.Hashing" Version="10.0.0" />
  </ItemGroup>
</Project>
```

## 4. Quy trình Kiểm chứng, Format, Benchmark và Đóng gói NativeAOT

Khác với nhiều hệ sinh thái phải ghép nối rời rạc linter, formatter và profiler bên thứ ba, .NET tích hợp sâu công cụ chất lượng vào cùng SDK và Roslyn compiler:

```bash
# Định dạng mã theo .editorconfig và kiểm tra Roslyn analyzers
dotnet format --verify-no-changes

# Kiểm tra lỗ hổng bảo mật & gói lỗi thời trong đồ thị phụ thuộc
dotnet list package --vulnerable --include-transitive

# Chạy test trên Microsoft.Testing.Platform và đo coverage
dotnet test --configuration Release

# Biên dịch NativeAOT (tạo binary native đơn tệp, không cần cài .NET Runtime)
dotnet publish src/EdgeWorker/EdgeWorker.csproj \
  -c Release -r linux-x64 -p:PublishAot=true -p:StripSymbols=true
```

Đối với việc đo đạc hiệu năng ở mức nano-giây và phân bổ bộ nhớ từng byte (Gen0/1/2 allocations), **BenchmarkDotNet** (`[MemoryDiagnoser]`, `[DisassemblyDiagnoser]`) vẫn là tiêu chuẩn vàng không thể thay thế trong .NET, cho phép đối chiếu trực tiếp mã máy x64/ARM64 do RyuJIT sinh ra cho hai đoạn mã C#/F# tương đương.

:::modern2026 Chuỗi công cụ .NET 2026: Dịch chuyển từ Runtime Reflection sang Compile-Time Generation | status=evolved
Từ .NET 8 đến .NET 10 (2025–2026), quy chuẩn sản xuất đã thay đổi căn bản so với thời .NET Core 3.1 / .NET 6:
- **Trình phân tích AOT/Trim bật ngay từ lúc phát triển**: `EnableAotAnalyzer` và `EnableTrimAnalyzer` giúp phát hiện mã gọi reflection không an toàn (`IL2026`, `IL3050`) ngay ở bước biên dịch thay vì sập ứng dụng sau khi publish.
- **Tệp giải pháp `.slnx` (XML-based Solution)**: Định dạng `.slnx` gọn nhẹ và thân thiện với Git merge dần thay thế định dạng `.sln` cũ chứa hàng loạt GUID dễ xung đột.
- **Source Generators là đường mặc định**: Từ JSON (`JsonSerializerContext`), cấu hình (`ConfigurationBinder`), Regex đến P/Invoke (`LibraryImport`), mọi đường nóng đều ưu tiên sinh mã tĩnh thay cho `System.Reflection.Emit`.
:::

Khi đã nắm chắc cú pháp, mô hình xử lý lỗi và chuỗi công cụ biên dịch, bước tiếp theo là bóc tách lớp vỏ ngôn ngữ để nhìn thẳng vào **nội tại CLR**: cách một đối tượng hay `struct` được xếp byte trên stack/heap, cách RyuJIT tối ưu hóa mã máy qua Tiered Compilation + Dynamic PGO, và cách Generational GC vận hành vùng nhớ Gen0/1/2, LOH và POH.
