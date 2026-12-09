# Chương 0: Cẩm nang Cú pháp Thực tế C# & F# (.NET) — Từ Số 0 đến Tự viết Chương trình

Hệ sinh thái .NET có hai ngôn ngữ bổ trợ nhau trên cùng bộ thư viện chuẩn: **C# 13/14** (đa mô hình, thiên về hướng đối tượng và mệnh lệnh — gần với Java, TypeScript, C++) và **F# 9** (lập trình hàm mặc định bất biến — gần với OCaml, Haskell). Chương này bỏ qua lý thuyết máy ảo hay bố cục bộ nhớ ở Chương 1–6 để giúp bạn hiểu từng ký hiệu, từ khóa và tự gõ, biên dịch, chạy được chương trình thực tế ngay từ số 0.

Trong suốt chương, **C#** đóng vai trò ngôn ngữ minh họa chính, kèm phần đối chiếu và ví dụ chạy được bằng **F#** ngay sau mỗi khái niệm trọng tâm.

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Bạn chỉ cần cài **.NET SDK** (`.NET 9` hoặc `.NET 10`), kiểm tra bằng `dotnet --version` trong terminal. Mỗi dự án tối thiểu gồm file cấu hình (`.csproj` cho C#, `.fsproj` cho F#) và file mã nguồn đầu vào:

- **Khởi tạo & chạy C#**:
  1. `dotnet new console -n HelloCSharp`
  2. `cd HelloCSharp`
  3. `dotnet run` (chạy file `Program.cs`)
- **Khởi tạo & chạy F#**:
  1. `dotnet new console -lang "F#" -n HelloFSharp`
  2. `cd HelloFSharp`
  3. `dotnet run` (chạy `Program.fs`), hoặc chạy nhanh file lẻ `demo.fsx` bằng `dotnet fsi demo.fsx`.

Từ C# 9 trở đi, `Program.cs` dùng **Top-level statements**: viết lệnh chạy thẳng từ dòng đầu tiên mà không cần `class Program` hay `Main`, và nhờ `<ImplicitUsings>enable</ImplicitUsings>`, các lớp cơ bản như `Console` có sẵn không cần gõ `using System;`.

```csharp
// Comment 1 dòng: trình biên dịch bỏ qua phần sau //
/* Comment nhiều dòng:
   giải thích đoạn dài hoặc tạm vô hiệu hóa code */

/// Comment tài liệu (XML Doc): hiện gợi ý khi rê chuột vào hàm trong IDE

// In KHÔNG xuống dòng để con trỏ chờ nhập ngay bên cạnh
Console.Write("Nhập tên của bạn: ");

// Đọc 1 dòng từ bàn phím; `string?` nghĩa là có thể nhận về null
string? name = Console.ReadLine();

// Rỗng hoặc toàn khoảng trắng -> lấy "Bạn mới"; ngược lại cắt khoảng trắng hai đầu
string displayName = string.IsNullOrWhiteSpace(name) ? "Bạn mới" : name.Trim();

// Xuất có xuống dòng; tiền tố $ cho phép nhúng biến trong cặp ngoặc {}
Console.WriteLine($"Xin chào, {displayName}! Chào mừng đến với .NET.");
```

Giải mã ký hiệu C# trên:
- **Dấu `;`**: Bắt buộc đặt cuối mỗi câu lệnh để báo kết thúc lệnh.
- **`Console.Write` / `WriteLine`**: Cùng in văn bản, nhưng `WriteLine` tự xuống dòng sau khi in.
- **Chuỗi nội suy (`$"..."`)**: Chữ `$` trước dấu ngoặc kép cho phép chèn biến hoặc biểu thức trực tiếp vào `{...}` thay vì ghép chuỗi bằng `+`.

Với **F#**, chương trình tối thiểu không dùng dấu `;` cuối dòng, dùng **thụt lề 4 dấu cách** (không dùng `{}`) để phân khối lệnh, và mở thư viện bằng `open`.

```fsharp
// Comment 1 dòng trong F#
(* Comment nhiều dòng trong F#:
   có thể lồng (* comment con *) bên trong *)

open System // Nạp namespace System để dùng Console và String

// printf in không xuống dòng; %s là chỗ giữ chỗ cho chuỗi
printf "Nhập tên của bạn: "

// `let` gắn tên bất biến cho giá trị vừa đọc
let rawName = Console.ReadLine()

// Khối lệnh phân biệt bằng thụt lề 4 dấu cách
let displayName =
    if String.IsNullOrWhiteSpace(rawName) then "Bạn mới"
    else rawName.Trim()

// printfn tự xuống dòng và kiểm tra đúng kiểu (%s = string, %d = int, %f = float)
printfn "Xin chào, %s! Chào mừng đến với F# 9." displayName
```

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

C# và F# đều là ngôn ngữ **kiểu tĩnh**: kiểu của biến được kiểm tra ngay lúc biên dịch để chặn lỗi sai kiểu trước khi chạy.

Trong **C#**:
- **Khai báo tường minh vs `var`**: `int age = 20;` ghi rõ kiểu; `var name = "An";` để trình biên dịch tự suy luận `string` từ vế phải (`var` không phải kiểu động, không thể gán lại số cho `name`).
- **Hằng số (`const`)**: Giá trị bất biến biết trước lúc biên dịch (`const decimal TaxRate = 0.08m;`).
- **Kiểu nền tảng**: `int` (số nguyên 32-bit), `long` (64-bit, hậu tố `L`), `double` (số thực khoa học), `decimal` (128-bit, hậu tố `m` — **luôn dùng cho tiền tệ** để tránh sai số kiểu `0.1 + 0.2`), `bool` (`true`/`false`), `char` (1 ký tự trong `'A'`), `string` (chuỗi bất biến trong `"..."`).
- **Nullable (`?` và `??`)**: Gắn `?` (`string?`, `int?`) khi biến được phép mang giá trị rỗng `null`; dùng `??` để lấy giá trị dự phòng khi biến bị `null`.

```csharp
// 1. Biến tường minh, `var` và dấu gạch dưới _ giúp dễ đọc số lớn
int quantity = 3;
long views = 1_500_000_000L;
var itemName = "Bàn phím cơ"; // Tự suy ra kiểu `string`

// 2. Hằng số & tính tiền chính xác bằng `decimal` (hậu tố m)
const decimal TaxRate = 0.08m;
decimal total = 1_250_000m * quantity * (1m + TaxRate);

// 3. Logic, ký tự đơn và giá trị rỗng an toàn (Nullable)
bool isVip = true;
char grade = 'A';
string? coupon = null;
string applied = coupon ?? "KHÔNG CÓ"; // Nếu coupon == null thì dùng "KHÔNG CÓ"

// 4. Ép kiểu tường minh (Cast) & chuyển chuỗi sang số an toàn (TryParse)
int truncated = (int)8.75; // Cắt phần thập phân -> 8
bool ok = int.TryParse("24", out int age); // An toàn: trả về true/false, không văng lỗi

Console.WriteLine($"{itemName} x{quantity} = {total:N0}đ | Hạng {grade} | Tuổi: {(ok ? age : 0)}");
Console.WriteLine($"VIP: {isVip} | Mã: {applied} | Điểm nguyên: {truncated} | Lượt xem: {views:N0}");
```

Tránh dùng `int.Parse(input)` trực tiếp với dữ liệu người dùng nhập vì nó sẽ làm sập chương trình nếu gặp chữ cái; luôn ưu tiên `TryParse(text, out var value)`.

**Đối chiếu F# 9**:
- `let count = 10` mặc định **bất biến**; muốn sửa tại chỗ phải viết `let mutable count = 10` và gán bằng `count <- 20`.
- `double` của C# tương ứng `float` trong F#; tiền tệ `decimal` dùng hậu tố `M` (`50_000M`).
- Thay cho `null`, F# dùng kiểu `option` gồm `Some 24` hoặc `None`.
- Ép kiểu bắt buộc gọi tường minh: `float 3` (`3.0`), `int 8.75` (`8`), `int "42"` (`42`).

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

- **Số học**: `+`, `-`, `*`, `/`, `%` (chia lấy dư). Lưu ý: `7 / 2` cho `3` (chia nguyên); muốn ra `3.5` phải viết `7.0 / 2` hoặc `(double)a / b`.
- **So sánh & Logic**: C# dùng `==`, `!=`, `&&`, `||`, `!`, `++`, `--`. F# dùng `=` (so sánh bằng), `<>` (khác), `not` (phủ định).
- **Rẽ nhánh**: `if / else if / else`, toán tử ba ngôi `cond ? a : b`, và biểu thức `switch` (`_` là nhánh mặc định).
- **Chọn vòng lặp**: Dùng `foreach` để duyệt tập hợp không cần chỉ số `i`; `for` khi cần chỉ số đếm hoặc bước nhảy; `while` khi lặp theo điều kiện chưa biết trước số lần (`break` để dừng hẳn, `continue` để nhảy sang vòng kế tiếp).

```csharp
// 1. Chia nguyên vs chia thực & chia lấy dư
int a = 7, b = 2;
Console.WriteLine($"7 / 2 = {a / b}, 7.0 / 2 = {(double)a / b}, dư = {a % b}");

// 2. Rẽ nhánh if / else if / else
int score = 82;
string rank;
if (score >= 85) rank = "Giỏi";
else if (score >= 70) rank = "Khá";
else rank = "Trung bình";

// 3. Biểu thức switch hiện đại
string reward = rank switch
{
    "Giỏi" => "Học bổng",
    "Khá"  => "Giấy khen",
    _      => "Cố gắng thêm" // `_` bắt mọi trường hợp còn lại
};
Console.WriteLine($"Điểm {score} -> {rank} ({reward})");

// 4. Vòng lặp for, break & continue
for (int i = 1; i <= 5; i++)
{
    if (i == 3) continue; // Bỏ qua 3
    if (i == 5) break;    // Dừng hẳn tại 5
    Console.Write($"{i} ");
}
Console.WriteLine();

// 5. foreach (duyệt phần tử) & while (chờ điều kiện)
string[] steps = ["Đọc đề", "Viết hàm", "Chạy test"];
foreach (string step in steps) Console.WriteLine($"Bước: {step}");

int retries = 0;
while (retries < 2)
{
    retries++;
    Console.WriteLine($"Thử lại lần {retries}");
}
```

**Đối chiếu F# 9**: `if ... then ... elif ... else ...` là biểu thức luôn trả về giá trị (nên thường bắt buộc có `else`). Thay cho `switch`, F# dùng `match x with | "Giỏi" -> ... | _ -> ...`. Vòng `for x in list do` và `while cond do` có sẵn nhưng **không có `break`/`continue`** — khi cần dừng sớm hay lọc dữ liệu, F# dùng hàm đệ quy `let rec` hoặc pipeline `List.filter` / `Seq.takeWhile`.

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Trong `Program.cs` C#, bạn viết hàm cục bộ theo mẫu `KiểuTrảVề TênHàm(Kiểu tên = mặcĐịnh)`. Dùng `void` nếu không trả giá trị, dùng `=>` nếu thân hàm chỉ có 1 biểu thức, truyền **Named Arguments** (`quantity: 3`) để tránh nhầm thứ tự, và dùng Lambda (`x => x * x`) với `Func<...>` (có trả về) hoặc `Action<...>` (`void`).

```csharp
// Hàm có giá trị trả về và tham số mặc định (discount = 0m)
decimal CalcTotal(decimal price, int quantity, decimal discount = 0m)
{
    decimal sub = price * quantity;
    return sub * (1m - discount / 100m);
}

// Hàm không trả về (`void`) viết gọn 1 dòng bằng `=>`
void PrintLine(string label, decimal amount) =>
    Console.WriteLine($"{label,-16}: {amount,10:N0} VND");

decimal coffee = CalcTotal(35_000m, 2);
decimal tea = CalcTotal(quantity: 3, price: 28_000m, discount: 10m); // Gọi theo tên tham số
PrintLine("Cà phê", coffee);
PrintLine("Trà sữa (-10%)", tea);

// Lambda: Func<vào, ra> và Action<vào>
Func<int, int> square = x => x * x;
Action<string> logInfo = msg => Console.WriteLine($"[INFO] {msg}");
Console.WriteLine($"6^2 = {square(6)}");
logInfo("Hoàn tất hóa đơn.");
```

Trong **F# 9**, hàm khai báo bằng `let`, tham số cách nhau bằng dấu cách, **không có từ khóa `return`** (dòng cuối tự trả về), hàm không trả giá trị trả về `unit` (`()`), hàm đệ quy bắt buộc viết `let rec`, lambda dùng `fun x -> ...`, và toán tử `|>` đẩy kết quả sang hàm tiếp theo theo chiều đọc từ trên xuống:

```fsharp
// Tham số phân tách bằng dấu cách; dòng cuối tự động trả về
let calcTotal price quantity discount =
    let sub = price * decimal quantity
    sub * (1M - discount / 100M)

// Hàm trả về `unit` () — tương đương `void`
let printLine label amount =
    printfn "%-16s: %10.0f VND" label (float amount)

// Hàm đệ quy bắt buộc có từ khóa `rec`
let rec factorial n =
    if n <= 1 then 1
    else n * factorial (n - 1)

let square = fun x -> x * x
printLine "Cà phê" (calcTotal 35_000M 2 0M)

// Pipeline `|>`: truyền kết quả sang hàm kế tiếp
let evenSquareSum =
    [ 1..6 ]
    |> List.filter (fun n -> n % 2 = 0)
    |> List.map square
    |> List.sum

printfn "5! = %d | Tổng bình phương chẵn = %d" (factorial 5) evenSquareSum
```

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Năm cấu trúc cốt lõi trong .NET:
1. **Array (`T[]` / F#: `[| 1; 2 |]`)**: Kích thước cố định, truy xuất `arr[0]` rất nhanh.
2. **List**: C# dùng `List<T>` (động: `Add`, `Remove`, `[i]`, khởi tạo `["A", "B"]`). F# dùng `[ "A"; "B" ]` (bất biến, nối đầu bằng `"C" :: list`) hoặc `ResizeArray<T>` nếu cần sửa tại chỗ.
3. **Dictionary / Map**: C# dùng `Dictionary<K, V>`, nên tra cứu bằng `TryGetValue(k, out var v)` để không bị lỗi khi thiếu khóa. F# dùng `Map.ofList [...]` và `Map.tryFind k map` (`Some`/`None`).
4. **Set (`HashSet<T>` / F#: `Set<T>`)**: Lưu phần tử không trùng lặp, kiểm tra tồn tại nhanh bằng `Contains`.
5. **Tuple & Record**: Tuple gom nhanh giá trị tạm `(string Code, int Year)` (F#: `("NET", 2026)`); `record` tạo kiểu dữ liệu bất biến gọn sạch (`record Book(string Title, decimal Price);` / F#: `type Book = { Title: string; Price: decimal }`).

Với **chuỗi (`string`)**: chuỗi luôn **bất biến**, các hàm `Trim()`, `Split()`, `Replace()`, `ToUpper()` đều trả về chuỗi mới; ghép mảng thành chuỗi bằng `string.Join(", ", arr)`; viết chuỗi nhiều dòng giữ nguyên định dạng bằng `"""..."""`.

```csharp
// 1. List<T>: CRUD trên danh sách động
List<string> cart = ["Sổ tay", "Bút bi"];
cart.Add("Thước kẻ");            // Thêm (Create)
cart[1] = "Bút gel";             // Sửa (Update)
cart.Remove("Sổ tay");           // Xóa (Delete)
Console.WriteLine($"Giỏ ({cart.Count}): {string.Join(", ", cart)}");

// 2. Dictionary<K, V>: Thêm, xóa và tra cứu an toàn
var stock = new Dictionary<string, int> { ["Bút gel"] = 25, ["Thước"] = 10 };
stock["Tẩy"] = 15;
stock.Remove("Thước");
if (stock.TryGetValue("Bút gel", out int qty))
    Console.WriteLine($"Tồn Bút gel: {qty}");

// 3. HashSet<T>: Tự loại bỏ trùng lặp
HashSet<string> tags = ["dotnet", "csharp", "dotnet"]; // Còn 2 phần tử
Console.WriteLine($"Có 'csharp'? {tags.Contains("csharp")} (Tổng: {tags.Count})");

// 4. Tuple & Thao tác chuỗi (Trim, Split, Replace, Join)
(string Code, int Year) env = (".NET", 2026);
string raw = "  C# , F# , Python  ";
string[] langs = raw.Trim().Split(',', StringSplitOptions.TrimEntries);
string text = string.Join(" | ", langs).Replace("Python", "Blazor");
Console.WriteLine($"{env.Code}-{env.Year}: {text} | Chứa F#? {text.Contains("F#")}");
```

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

- **Tổ chức mã**:
  - **C#**: Mọi file `.cs` cùng thư mục dự án tự biên dịch chung. Dùng `namespace MyApp.Billing;` ở đầu file và `using MyApp.Billing;` để nạp ở file khác. Chọn `record` cho dữ liệu bất biến, `class` cho đối tượng có trạng thái/hành vi, `struct` cho dữ liệu nhỏ gọn, `interface` cho hợp đồng phương thức.
  - **F#**: Nhóm hàm vào `module Billing` và nạp bằng `open Billing`. **Lưu ý sống còn**: các file `.fs` trong `.fsproj` biên dịch nghiêm ngặt **từ trên xuống dưới**, file phía trên không gọi được mã ở file nằm dưới nó.
- **Xử lý lỗi**:
  - **C#**: Dùng `TryParse` / `TryGetValue` cho lỗi đầu vào dự đoán được; dùng `try { ... } catch (Exception ex) { ... } finally { ... }` và `throw new FormatException(...)` cho lỗi bất ngờ hoặc vi phạm dữ liệu.
  - **F#**: Mô hình hóa lỗi bằng kiểu `Result<'Ok, 'Error>` (`Ok val` / `Error msg`) kết hợp `match`; dùng `try ... with | :? FormatException as ex -> ...` khi gọi thư viện .NET có thể ném ngoại lệ.

Dưới đây là **chương trình C# hoàn chỉnh (43 dòng)** phân tích và tổng hợp chi tiêu từ dữ liệu thô `"DanhMuc;SoTien"`. Dán thẳng vào `Program.cs` và chạy `dotnet run` (hoặc thay `rawInputs` bằng `Console.ReadLine()` để nhập tay):

```csharp
// Tổng hợp chi tiêu từ chuỗi "DanhMuc;SoTien" (chạy trực tiếp trong Program.cs)
string[] rawInputs = ["An uong;45000", "Di chuyen;30000", "An uong;65000", "Loi;abc", "Thieu"];
var expenses = new List<Expense>();
var byCategory = new Dictionary<string, decimal>(StringComparer.OrdinalIgnoreCase);

foreach (string line in rawInputs)
{
    try
    {
        Expense item = ParseExpense(line);
        expenses.Add(item);
        byCategory[item.Category] = byCategory.GetValueOrDefault(item.Category) + item.Amount;
    }
    catch (FormatException ex)
    {
        Console.WriteLine($"[BỎ QUA] '{line}': {ex.Message}");
    }
}
PrintReport(expenses, byCategory);

static Expense ParseExpense(string line)
{
    string[] parts = line.Split(';', StringSplitOptions.TrimEntries);
    if (parts.Length != 2 || string.IsNullOrWhiteSpace(parts[0]))
        throw new FormatException("Cần định dạng 'DanhMuc;SoTien'.");
    if (!decimal.TryParse(parts[1], out decimal amount) || amount <= 0)
        throw new FormatException("Số tiền phải là số dương.");
    return new Expense(parts[0], amount);
}

static void PrintReport(List<Expense> items, Dictionary<string, decimal> totals)
{
    decimal grandTotal = 0m;
    Console.WriteLine($"\n--- BÁO CÁO ({items.Count} khoản hợp lệ) ---");
    foreach (var (category, sum) in totals)
    {
        Console.WriteLine($"- {category,-12}: {sum,10:N0} VND");
        grandTotal += sum;
    }
    Console.WriteLine($"TỔNG CỘNG   : {grandTotal,10:N0} VND");
}

record Expense(string Category, decimal Amount);
```

:::tip
**Những lỗi người mới rất hay mắc & cách khắc phục**
1. **Lỗi `CS8803` trong `Program.cs` (C#)**: Đặt `record`/`class`/`struct` lên *trên* Top-level statements. **Khắc phục**: Đặt `using` trên cùng, mã chạy ở giữa, và khai báo kiểu (`record`, `class`) ở cuối file.
2. **Chia nguyên mất phần lẻ (`7 / 2 == 3`)**: Viết `7.0 / 2` hoặc `(double)a / b`; với tiền bạc luôn dùng `decimal` (`m` trong C#, `M` trong F#).
3. **Nhầm `=` và `==` giữa C# và F#**: C# so sánh bằng `==`; F# so sánh bằng `=` và so sánh khác bằng `<>`.
4. **Dùng phím `Tab` trong file `.fs` (F#)**: F# báo lỗi thụt lề (`FS1161`); luôn cấu hình editor dùng 4 dấu cách (Spaces).
5. **Sai thứ tự file trong `.fsproj` (F#)**: Sắp xếp thẻ `<Compile Include="..." />` từ file nền tảng ở trên đến `Program.fs` ở cuối cùng.
:::

:::note
**Cách đọc tiếp Chương 1–6 từ nền tảng này**
- **Chương 1–2**: Đào sâu hệ kiểu CTS (`Value Type` vs `Reference Type`), xử lý zero-allocation với `Span<T>` / `ref struct` (C#), cùng `Discriminated Unions` và `Computation Expressions` (F#).
- **Chương 3**: Xử lý lỗi nâng cao, module, quản lý gói tập trung (CPM), MSBuild và Source Generators chuẩn 2026.
- **Chương 4–5**: Khám phá bố cục bộ nhớ CLR, tối ưu JIT, bộ thu gom rác GC, lập trình đồng thời (`async`, `Channel<T>`) và gọi thư viện native (`LibraryImport`).
- **Chương 6**: Đánh giá ngưỡng hiệu năng và đánh đổi khi biên dịch NativeAOT.
:::

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Tra nhanh cú pháp song song cho **C# (13/14)** và **F# 9** ở cột giữa cùng quy tắc bất biến, kiểu tĩnh và lưu ý thực chiến ở cột phải.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi tạo & chạy dự án (CLI) | C#: `dotnet new console -n App && dotnet run`<br>F#: `dotnet new console -lang "F#" -n App && dotnet run` · `dotnet fsi a.fsx` | Tạo dự án console và chạy ngay qua .NET CLI; `dotnet fsi` chạy trực tiếp tệp kịch bản `.fsx` của F#. |
| Chú thích mã nguồn (Comment) | C#: `// 1 dòng` · `/* nhiều dòng */` · `/// XML Doc`<br>F#: `// 1 dòng` · `(* nhiều dòng *)` · `/// XML Doc` | C# dùng `/* ... */`; F# dùng `(* ... *)` và cho phép lồng nhiều comment khối bên trong nhau. |
| Không gian tên & Nhập thư viện | C#: `namespace MyApp;` · `using System.IO;`<br>F#: `module MyApp.Billing` · `open System.IO` | C# dùng `using` nạp namespace; F# dùng `open` (thứ tự tệp `.fs` trong `.fsproj` biên dịch nghiêm ngặt từ trên xuống). |
| Tạo biến (Bất biến vs Khả biến) | C#: `int x = 10;` · `var s = "hi";`<br>F#: `let x = 10` · `let mutable y = 0; y <- 1` | F# bất biến mặc định, muốn gán lại phải gắn `mutable` và dùng toán tử `<-`; C# `var` vẫn là kiểu tĩnh suy luận. |
| Khai báo hằng số | C#: `const decimal VAT = 0.08m;`<br>F#: `[<Literal>] let Max = 100` (hoặc `let vat = 0.08M`) | `const` (C#) và `[<Literal>]` (F#) được thay trực tiếp lúc biên dịch nên dùng được trong khớp mẫu `switch`/`match`. |
| Kiểu cơ bản, Tiền tệ & Ép kiểu | C#: `decimal p = 50_000m;` · `(int) 8.75` · `int.TryParse(s, out int n)`<br>F#: `let p = 50_000M` · `int 8.75` · `System.Int32.TryParse s` | Luôn dùng `decimal` (`m`/`M`) cho tiền tệ; ưu tiên `TryParse` thay `Parse` để không văng ngoại lệ khi sai định dạng. |
| Giá trị rỗng an toàn (`Nullable`/`Option`) | C#: `string? s = null; var v = s ?? "N/A";`<br>F#: `let o: int option = Some 5` · `Option.defaultValue 0 o` | C# dùng `?` và `??` chống `NullReferenceException`; F# dùng `Some x` hoặc `None` bắt buộc xử lý đủ hai nhánh. |
| Xuất dữ liệu & Định dạng chuỗi | C#: `Console.WriteLine($"Tổng: {total:N0}đ");`<br>F#: `printfn "Tổng: %.0fđ" (float total)` | C# dùng chuỗi nội suy `$"..."`; F# dùng `printfn` kiểm tra đúng kiểu `%s`, `%d`, `%f` ngay lúc biên dịch. |
| Đọc dữ liệu bàn phím (`stdin`) | C#: `Console.Write("Tên: "); string? s = Console.ReadLine();`<br>F#: `printf "Tên: "; let s = Console.ReadLine()` | `Console.Write` / `printf` giữ con trỏ cùng dòng; `ReadLine()` đọc 1 dòng văn bản cho tới phím Enter. |
| Rẽ nhánh điều kiện (`if / else`) | C#: `if (ok) { ... } else if (b) { ... } else { ... }`<br>F#: `if ok then ... elif b then ... else ...` | F# xem `if/then/else` là biểu thức trả về giá trị nên hai nhánh phải cùng kiểu (so sánh bằng `=` và khác `<>`). |
| Khớp mẫu nhiều nhánh (`switch`/`match`) | C#: `var r = x switch { >= 8 => "Giỏi", _ => "Khác" };`<br>F#: `match x with \| n when n >= 8 -> "Giỏi" \| _ -> "Khác"` | Cả hai không tự trôi nhánh và dùng `_` cho trường hợp mặc định; F# cảnh báo ngay nếu liệt kê thiếu nhánh. |
| Vòng lặp theo chỉ số & điều kiện | C#: `for (int i = 0; i < 5; i++) { }` · `while (ok) { }`<br>F#: `for i = 0 to 4 do ...` · `while ok do ...` | C# có `break`/`continue`; F# không có `break`/`continue` trong vòng lặp, ưu tiên `Seq.takeWhile` hoặc đệ quy `let rec`. |
| Duyệt bộ sưu tập & Đệ quy | C#: `foreach (var x in list) { ... }`<br>F#: `for x in list do ...` · `let rec loop xs = ...` | Duyệt trực tiếp phần tử không cần chỉ số; F# bắt buộc gắn `rec` cho hàm đệ quy hoặc dùng pipeline xử lý tập hợp. |
| Định nghĩa hàm, tham số & trả về | C#: `decimal Calc(decimal p, int q = 1) => p * q;`<br>F#: `let calc p q = p * decimal q` | C# hỗ trợ tham số mặc định và đặt tên (`q: 2`); F# không cần `return`, biểu thức cuối tự động trả về (`unit` = `void`). |
| Hàm ẩn danh (`Lambda`) & Pipeline | C#: `nums.Where(x => x > 0).Select(x => x * 2)`<br>F#: `nums \|> List.filter (fun x -> x > 0) \|> List.map (fun x -> x * 2)` | C# dùng `=>` với LINQ; F# dùng `fun x -> ...` và toán tử chuyển tiếp đẩy kết quả từ trái sang phải. |
| Kiểu dữ liệu gọn (`record` / `class`) | C#: `record User(string Name, int Age);` · `class Box { ... }`<br>F#: `type User = { Name: string; Age: int }` | `record` (C#) và Record (F#) mặc định bất biến, so sánh bằng theo giá trị và sao chép sửa trường bằng `with`. |
| Kiểu liệt kê (`enum`/DU) & `interface` | C#: `enum Role { Admin, User }` · `interface IRepo { void Save(); }`<br>F#: `type Res = \| Ok of int \| Err of string` | F# dùng Discriminated Union gắn kèm dữ liệu riêng từng nhánh; `match` kiểm tra đủ mọi nhánh lúc biên dịch. |
| Cấu trúc dữ liệu: Danh sách & Mảng | C#: `List<int> a = [1, 2]; a.Add(3);` · `int[] b = [1, 2];`<br>F#: `let a = [1; 2]` · `let a2 = 0 :: a` · `let b = [\|1; 2\|]` | C# `List<T>` sửa tại chỗ; F# `[1; 2]` là danh sách liên kết bất biến (`;` phân cách, `::` thêm đầu); mảng .NET dùng cặp ngoặc dọc. |
| Cấu trúc dữ liệu: Từ điển (`Dictionary`/`Map`) | C#: `var d = new Dictionary<string, int> { ["A"] = 1 }; d.TryGetValue("A", out int v);`<br>F#: `let m = Map [("A", 1)]` · `Map.tryFind "A" m` | Dùng `TryGetValue` (C#) và `Map.tryFind` (F#) để tra cứu khóa an toàn, không gây ngoại lệ nếu thiếu khóa. |
| Xử lý lỗi (`try/catch`, `Result`) | C#: `try { ... } catch (FormatException ex) { ... }`<br>F#: `match res with \| Ok v -> v \| Error e -> ...` · `try ... with ex -> ...` | C# ưu tiên `Try*` rồi mới `try/catch`; F# mô hình hóa lỗi bằng `Result<'T,'E>` và chỉ dùng `try ... with` khi gọi API .NET. |
