# Chương 3: Trinh sát bằng Process Monitor và Process Explorer

Cheat Engine và OllyDbg có thể giúp bạn phân tách bộ nhớ và mã lệnh của một trò chơi, nhưng bạn cũng cần hiểu cách trò chơi đó tương tác với tệp tin, giá trị Registry, kết nối mạng và các tiến trình khác. Để tìm hiểu cơ chế hoạt động của những tương tác đó, bạn phải sử dụng hai công cụ xuất sắc trong việc giám sát hành vi bên ngoài của tiến trình: **Process Monitor** và **Process Explorer**. Với hai công cụ này, bạn có thể lần theo toàn bộ bản đồ dữ liệu của trò chơi, xác định vị trí các tệp lưu trạng thái (save files), nhận diện các khóa Registry dùng để lưu cấu hình, và liệt kê địa chỉ Internet Protocol (IP) của các máy chủ trò chơi từ xa.

Trong chương này, tôi sẽ hướng dẫn bạn cách sử dụng cả Process Monitor lẫn Process Explorer để ghi nhật ký (log) các sự kiện hệ thống và kiểm tra chúng nhằm xem xét cách trò chơi can dự vào hệ thống. Chủ yếu hữu ích cho giai đoạn trinh sát ban đầu (initial reconnaissance), hai công cụ này mang lại một bức tranh rõ ràng và chi tiết đến kinh ngạc về cách một trò chơi tương tác với hệ thống của bạn. Bạn có thể tải xuống cả hai chương trình từ trang web Windows Sysinternals (`https://technet.microsoft.com/en-us/sysinternals/`).

---

## Process Monitor

Bạn có thể tìm hiểu rất nhiều về một trò chơi chỉ bằng cách khám phá cách nó tương tác với Registry, hệ thống tệp (filesystem) và mạng. **Process Monitor** là một công cụ giám sát hệ thống mạnh mẽ giúp ghi lại các sự kiện đó theo thời gian thực và cho phép bạn tích hợp liền mạch dữ liệu thu được vào một phiên gỡ lỗi (debugging session). Công cụ này cung cấp lượng dữ liệu hữu ích khổng lồ về sự tương tác của trò chơi với môi trường bên ngoài. Bằng việc rà soát có tính toán (và đôi khi là trực giác nhạy bén) từ phía bạn, dữ liệu này có thể hé lộ những chi tiết về tệp dữ liệu, kết nối mạng và sự kiện Registry giúp ích trực tiếp cho khả năng quan sát và thao túng cách trò chơi vận hành.

Trong phần này, tôi sẽ chỉ cho bạn cách dùng Process Monitor để ghi nhật ký dữ liệu, điều hướng trong nhật ký và đưa ra những suy đoán có cơ sở về các tệp mà trò chơi tương tác. Sau phần dạo quanh giao diện này, bạn sẽ có cơ hội tự tay thực hành với Process Monitor trong bài thực hành **“Tìm tệp lưu điểm cao (Finding a High Score File)”**.

### Ghi nhật ký sự kiện trong game (Logging In-Game Events)

Nhật ký của Process Monitor có thể chứa đủ loại thông tin tiềm năng, nhưng công dụng thực tế nhất của nó là giúp bạn xác định vị trí lưu trữ các tệp dữ liệu, chẳng hạn như tệp định nghĩa vật phẩm trong game. Khi khởi động Process Monitor, hộp thoại đầu tiên bạn nhìn thấy là **Process Monitor Filter**, như minh họa trong Hình 3-1.

![Hình 3-1: Hộp thoại Process Monitor Filter](./assets/figures/fig-3-1.png)

Hộp thoại này cho phép bạn hiển thị hoặc ẩn các sự kiện dựa trên một loạt thuộc tính động của chúng. Để bắt đầu giám sát tiến trình, hãy chọn **Process Name → is → YourGameFilename.exe → Include**, sau đó nhấn **Add**, **Apply** và **OK**. Thao tác này chỉ thị cho Process Monitor chỉ hiển thị các sự kiện do `YourGameFilename.exe` tạo ra. Khi đã thiết lập đúng bộ lọc, bạn sẽ được đưa đến cửa sổ chính như trong Hình 3-2.

![Hình 3-2: Cửa sổ chính của Process Monitor](./assets/figures/fig-3-2.png)

Để cấu hình các cột hiển thị trong vùng nhật ký của Process Monitor, hãy nhấp chuột phải vào thanh tiêu đề cột và chọn **Select Columns**. Có một số lượng tùy chọn ấn tượng, nhưng tôi khuyên bạn chỉ nên giữ bảy cột sau:

- **Time of Day** — Cho phép bạn xem thời điểm các hành động diễn ra.
- **Process Name** — Hữu ích khi bạn giám sát nhiều tiến trình cùng lúc, nhưng với bộ lọc đơn tiến trình thường dùng cho game, việc tắt tùy chọn này giúp tiết kiệm không gian hiển thị quý giá.
- **Process ID** — Tương tự như Process Name, nhưng hiển thị mã định danh PID thay vì tên tiến trình.
- **Operation** — Hiển thị hành động nào đã được thực hiện; do đó, đây là cột bắt buộc phải có.
- **Path** — Hiển thị đường dẫn tới đối tượng đích của hành động; cũng là cột bắt buộc.
- **Detail** — Chỉ hữu ích trong một số trường hợp, nhưng bật lên cũng không gây hại gì.
- **Result** — Cho biết khi nào các hành động, chẳng hạn như nạp tệp, bị thất bại.

Càng bật nhiều cột thì nhật ký càng trở nên rối rắm, vì vậy việc bám sát các tùy chọn trên sẽ giúp đầu ra gọn gàng và súc tích.

Khi trình giám sát đang chạy và bạn đã xác định xong các cột cần xem, có năm bộ lọc lớp sự kiện (event class filters), được khoanh khung màu đen trong Hình 3-2, mà bạn có thể bật/tắt để làm sạch nhật ký hơn nữa. Các bộ lọc lớp sự kiện cho phép bạn chọn loại sự kiện nào sẽ hiển thị dựa trên phân loại của chúng. Từ trái sang phải, năm bộ lọc này bao gồm:

1. **Registry** — Hiển thị toàn bộ hoạt động Registry. Sẽ có rất nhiều nhiễu (white noise) trong Registry lúc khởi tạo tiến trình, vì game hiếm khi dùng Registry nhiều trong khi các thư viện của Windows lại luôn truy cập nó. Tắt bộ lọc này có thể tiết kiệm rất nhiều không gian trong nhật ký.
2. **Filesystem** — Hiển thị toàn bộ hoạt động trên hệ thống tệp. Đây là bộ lọc lớp sự kiện quan trọng nhất, vì biết được nơi lưu trữ tệp dữ liệu và cách chúng được truy cập là yếu tố then chốt để viết một bot hiệu quả.
3. **Network** — Hiển thị toàn bộ hoạt động mạng. Ngăn xếp lời gọi (call stack) của các sự kiện mạng rất hữu ích để tìm đoạn mã xử lý mạng bên trong trò chơi.
4. **Process and thread activity** — Hiển thị toàn bộ hành động liên quan đến tiến trình và luồng (thread). Call stack của những sự kiện này cho bạn cái nhìn sâu sắc về cách mã nguồn game quản lý các luồng.
5. **Process profiling** — Định kỳ hiển thị thông tin về mức sử dụng bộ nhớ và CPU của từng tiến trình đang chạy; người làm game hacking hiếm khi dùng đến bộ lọc này.

Nếu việc lọc ở cấp độ lớp sự kiện vẫn chưa đủ chi tiết để loại bỏ các thông tin nhiễu không mong muốn trong nhật ký, hãy nhấp chuột phải vào các sự kiện cụ thể để sử dụng các tùy chọn lọc ở cấp độ sự kiện (event-level filtering). Khi đã cấu hình bộ lọc chỉ ghi lại đúng những gì cần thiết, bạn có thể bắt đầu điều hướng trong nhật ký. Bảng 3-1 liệt kê một số phím tắt hữu ích để điều khiển hành vi của nhật ký.

| Phím tắt | Hành động |
| :--- | :--- |
| `Ctrl+E` | Bật/tắt việc ghi nhật ký (Capture Events). |
| `Ctrl+A` | Bật/tắt tự động cuộn nhật ký (Autoscroll). |
| `Ctrl+X` | Xóa sạch nhật ký hiện tại. |
| `Ctrl+L` | Hiển thị hộp thoại Filter. |
| `Ctrl+H` | Hiển thị hộp thoại Highlight. Hộp thoại này trông rất giống hộp thoại Filter, nhưng được dùng để chỉ định các sự kiện cần tô sáng nổi bật. |
| `Ctrl+F` | Hiển thị hộp thoại tìm kiếm (Search). |
| `Ctrl+P` | Hiển thị hộp thoại Event Properties cho sự kiện đang chọn. |

*Bảng 3-1: Các phím tắt của Process Monitor*

Khi điều hướng qua nhật ký, bạn có thể kiểm tra các thao tác được ghi nhận để xem chi tiết ở mức độ tinh vi của từng sự kiện.

### Kiểm tra sự kiện trong nhật ký Process Monitor (Inspecting Events in the Process Monitor Log)

Process Monitor ghi lại mọi điểm dữ liệu có thể thu thập được về một sự kiện, cho phép bạn biết nhiều hơn không chỉ tên tệp mà sự kiện tác động. Việc kiểm tra cẩn thận các cột giàu dữ liệu như **Result** và **Detail** có thể mang lại những thông tin cực kỳ thú vị.

Ví dụ, tôi từng phát hiện ra rằng một số trò chơi đọc các cấu trúc dữ liệu (data structures) trực tiếp từ tệp, từng phần tử một. Hành vi này thể hiện rất rõ khi nhật ký chứa hàng loạt thao tác đọc trên cùng một tệp, trong đó mỗi lần đọc có độ lệch (offset) nối tiếp nhau nhưng độ dài lại khác nhau. Hãy xem xét nhật ký sự kiện giả định trong Bảng 3-2.

| Operation | Path | Detail |
| :--- | :--- | :--- |
| Create File | `C:\file.dat` | `Desired Access: Read` |
| Read File | `C:\file.dat` | `Offset: 0 Size: 4` |
| Read File | `C:\file.dat` | `Offset: 4 Size: 2` |
| Read File | `C:\file.dat` | `Offset: 6 Size: 2` |
| Read File | `C:\file.dat` | `Offset: 8 Size: 4` |
| Read File | `C:\file.dat` | `Offset: 12 Size: 4` |
| ... | ... | ...Tiếp tục đọc từng khối 4 byte một lúc |

*Bảng 3-2: Ví dụ về nhật ký sự kiện (Example Event Log)*

Nhật ký này tiết lộ rằng trò chơi đang đọc một cấu trúc từ tệp theo từng mảnh nhỏ, qua đó hé lộ gợi ý về hình dáng của cấu trúc đó. Chẳng hạn, giả sử các thao tác đọc này phản ánh cấu trúc tệp dữ liệu sau:

```c
struct myDataFile
{
    int header;        // 4 bytes (offset 0)
    short effectCount; // 2 bytes (offset 4)
    short itemCount;   // 2 bytes (offset 6)
    int* effects;
    int* items;
};
```

Hãy đối chiếu nhật ký trong Bảng 3-2 với cấu trúc trên. Đầu tiên, trò chơi đọc 4 byte phần đầu (`header`). Sau đó, nó đọc hai giá trị 2 byte: `effectCount` và `itemCount`. Tiếp theo, nó cấp phát hai mảng số nguyên `effects` và `items` với độ dài tương ứng là `effectCount` và `itemCount`. Cuối cùng, trò chơi lấp đầy các mảng này bằng dữ liệu từ tệp, thực hiện đọc 4 byte lặp lại `effectCount + itemCount` lần.

:::note Ghi chú từ tác giả
Các nhà phát triển chắc chắn không nên dùng quy trình như thế này để đọc dữ liệu từ tệp, nhưng bạn sẽ ngạc nhiên khi thấy nó xảy ra thường xuyên đến mức nào. May mắn cho bạn, sự ngây ngô như vậy lại khiến công việc phân tích của bạn trở nên dễ dàng hơn.
:::

Trong trường hợp này, nhật ký sự kiện có thể giúp xác định những mảnh thông tin nhỏ bên trong một tệp. Tuy nhiên, hãy nhớ rằng dù việc đối chiếu các lần đọc với một cấu trúc đã biết là khá dễ dàng, việc dịch ngược một cấu trúc hoàn toàn chưa biết chỉ dựa vào nhật ký sự kiện lại khó hơn nhiều. Thông thường, các hacker game sẽ dùng trình gỡ lỗi (debugger) để lấy thêm ngữ cảnh cho từng sự kiện đáng chú ý, và dữ liệu từ Process Monitor có thể được tích hợp mượt mà vào phiên gỡ lỗi, kết nối hiệu quả hai phương pháp dịch ngược mạnh mẽ này lại với nhau.

:::concept Giải nghĩa Khái niệm Kỹ thuật: Cơ chế bắt sự kiện I/O, Registry & File System trong nhân Windows (Minifilter Driver)
Process Monitor không sử dụng phương pháp móc hàm API ở tầng người dùng (*user-mode hooking*) dễ bị phần mềm né tránh hoặc bỏ sót; thay vào đó, khi khởi chạy, nó tự động giải nén và nạp một trình điều khiển nhân (kernel driver) có tên `PROCMON24.SYS` (hoặc tương đương theo phiên bản). Driver này đăng ký hoạt động thông qua các giao diện chính thống của nhân Windows:
1. **File System Minifilter (`FltRegisterFilter`)**: Gắn trực tiếp vào *Filter Manager* (`fltmgr.sys`) để chặn các gói yêu cầu I/O (**IRP — I/O Request Packets**) và *Fast I/O* ở cả hai chiều tiền xử lý (*pre-operation*) và hậu xử lý (*post-operation*), ghi lại chính xác đường dẫn, offset, kích thước đọc/ghi và mã trạng thái `NTSTATUS`.
2. **Registry Callback (`CmRegisterCallbackEx`)**: Đăng ký với *Configuration Manager* trong nhân để giám sát mọi thao tác mở, đọc, ghi, xóa khóa và giá trị Registry theo thời gian thực.
3. **Process/Thread & Image Load Callbacks**: Sử dụng `PsSetCreateProcessNotifyRoutine`, `PsSetCreateThreadNotifyRoutine`, và `PsSetLoadImageNotifyRoutine` để theo dõi việc tạo tiến trình, luồng và nạp mô-đun DLL/EXE.
4. **Network Telemetry**: Thu thập sự kiện kết nối TCP/UDP thông qua cơ chế **ETW (Event Tracing for Windows)** hoặc tầng TDI/WFP.

Nhờ vận hành ở Ring 0 (Kernel Mode), Process Monitor có thể ghi nhận đầy đủ ngăn xếp lời gọi (từ user-mode xuyên qua `ntdll.dll` vào tới `ntoskrnl.exe` và các driver thiết bị) ngay cả khi ứng dụng không gọi trực tiếp Win32 API chuẩn mà gọi thẳng *syscall*.
:::

### Gỡ lỗi game để thu thập thêm dữ liệu (Debugging a Game to Collect More Data)

Hãy tạm rời khỏi ví dụ đọc tệp giả định ở trên để xem cách Process Monitor cho phép bạn chuyển tiếp từ ghi nhật ký sự kiện sang gỡ lỗi. Process Monitor lưu trữ một **ngăn xếp lời gọi (stack trace)** đầy đủ cho mỗi sự kiện, cho thấy toàn bộ chuỗi thực thi đã dẫn đến việc sự kiện đó được kích hoạt. Bạn có thể xem các stack trace này trong thẻ **Stack** của cửa sổ **Event Properties** (nhấp đúp vào sự kiện hoặc nhấn `Ctrl+P`), như minh họa trong Hình 3-3.

![Hình 3-3: Ngăn xếp lời gọi (call stack) của một sự kiện trong Process Monitor](./assets/figures/fig-3-3.png)

Stack trace được hiển thị dưới dạng bảng, bắt đầu bằng cột **Frame** ❶, cho biết chế độ thực thi (execution mode) và chỉ số khung ngăn xếp (stack frame index). Chữ **K** màu hồng trong cột này có nghĩa là lời gọi diễn ra ở chế độ nhân (*kernel mode*), trong khi chữ **U** màu xanh lam có nghĩa là lời gọi diễn ra ở chế độ người dùng (*user mode*). Vì người phân tích game thường làm việc ở user mode, các thao tác trong kernel mode thường không mang nhiều ý nghĩa trực tiếp.

Cột **Module** ❷ hiển thị mô-đun thực thi nơi chứa đoạn mã đã thực hiện lời gọi. Mỗi mô-đun chính là tên của tệp nhị phân tạo ra lời gọi đó; điều này giúp dễ dàng nhận diện lời gọi nào thực sự xuất phát từ bên trong tệp nhị phân của game.

Cột **Location** ❸ hiển thị tên của hàm đã thực hiện từng lời gọi, kèm theo độ lệch lời gọi (call offset). Tên hàm được suy ra từ bảng xuất (export table) của mô-đun và thông thường sẽ không có sẵn đối với các hàm nội bộ bên trong tệp nhị phân của game. Khi không có tên hàm, cột Location sẽ thay thế bằng tên mô-đun và độ lệch (khoảng cách tính bằng byte từ địa chỉ gốc của mô-đun đến vị trí lời gọi trong bộ nhớ) tính từ địa chỉ nền (base address) của mô-đun.

:::note Ghi chú từ tác giả
Trong ngữ cảnh mã lệnh, **offset (độ lệch)** là số byte mã hợp ngữ nằm giữa một mục tiêu cụ thể và điểm gốc của nó.
:::

Cột **Address** ❹ hiển thị địa chỉ mã lệnh của lời gọi, thông tin này cực kỳ hữu ích vì bạn có thể nhảy thẳng đến địa chỉ đó trong trình dịch ngược mã (disassembler) của OllyDbg. Cuối cùng, cột **Path** ❺ hiển thị đường dẫn tới mô-đun đã thực hiện lời gọi.

Theo quan điểm của tôi, stack trace là tính năng mạnh mẽ nhất trong Process Monitor. Nó phơi bày toàn bộ ngữ cảnh dẫn tới một sự kiện, mang lại giá trị to lớn khi bạn đang gỡ lỗi một trò chơi. Bạn có thể dùng nó để tìm chính xác đoạn mã đã kích hoạt sự kiện, lần ngược lên chuỗi lời gọi để xem bằng cách nào luồng thực thi đi tới đó, và thậm chí xác định chính xác những thư viện nào đã được sử dụng để hoàn tất từng hành động.

:::tip Bài thực hành: Tìm tệp lưu điểm cao (Finding a High Score File)
Nếu bạn đã sẵn sàng kiểm tra kỹ năng dùng Process Monitor của mình, bạn đã đến đúng nơi rồi đấy. Hãy mở thư mục `GameHackingExamples/Chapter3_FindingFiles` và chạy tệp `FindingFiles.exe`. Bạn sẽ thấy đây là một trò chơi Pong giống như trò chơi trong mục *“Patching an if() Statement”* ở Chương 2. Tuy nhiên, khác với Chương 2, giờ đây trò chơi thực sự có thể chơi được. Nó cũng hiển thị điểm số hiện tại và điểm cao nhất mọi thời đại của bạn.

Bây giờ hãy khởi động lại trò chơi, nhưng nhớ bật Process Monitor trước khi chạy trò chơi lần thứ hai. Lọc các hoạt động hệ thống tệp (**Filesystem**) và tạo thêm bất kỳ bộ lọc nào bạn thấy phù hợp để thử xác định xem trò chơi lưu tệp điểm cao ở đâu. Để ghi điểm thưởng, hãy thử chỉnh sửa tệp đó sao cho trò chơi hiển thị mức điểm cao nhất có thể.
:::

Ứng dụng chị em của Process Monitor là **Process Explorer** không có quá nhiều năng lực vượt trội hơn hẳn những gì Process Monitor hay OllyDbg làm được. Tuy vậy, nó lại phơi bày một số khả năng đó theo cách trực quan và hiệu quả hơn nhiều, biến nó thành lựa chọn lý tưởng trong một số tình huống nhất định.

:::modern2026 Phân tích Khách quan & Cập nhật 2026: Hệ sinh thái Công cụ Giám sát Hệ thống Windows | status=evolved
Tính đến năm 2026, bộ công cụ **Windows Sysinternals** (bao gồm Process Monitor và Process Explorer) vẫn được Microsoft chính thức duy trì, ký số và cập nhật liên tục cho Windows 11/Server hiện đại. Chúng tiếp tục là chuẩn mực vàng cho giai đoạn trinh sát nhanh và xử lý sự cố (troubleshooting). Tuy nhiên, trong thực tiễn nghiên cứu phần mềm và dịch ngược hiện nay, giới kỹ thuật thường kết hợp thêm ba mảnh ghép bổ trợ quan trọng:
- **System Informer** (tiền thân là *Process Hacker 3*): Công cụ mã nguồn mở thay thế nâng cao cho Task Manager/Process Explorer, cho phép đào sâu vào cấu trúc luồng, token bảo mật, memory regions, handle, và hỗ trợ plug-in phân tích rất linh hoạt.
- **API Monitor** (hoặc các công cụ hook dựa trên *Frida*): Khi cần biết chính xác tham số đầu vào/đầu ra và giá trị trả về của từng lời gọi Win32/COM API ở user-mode (như `CryptDecrypt`, `WSASend`, `ReadProcessMemory`) — điều mà Process Monitor không ghi chi tiết ở mức tham số hàm.
- **ETW (Event Tracing for Windows)**: Hạ tầng ghi vết tích hợp sẵn trong nhân Windows với chi phí hiệu năng cực thấp (low overhead). Các công cụ dựa trên ETW như *Windows Performance Analyzer (WPA)*, *SilkETW*, hay *KrabsETW* cho phép thu thập sự kiện mạng, cấp phát bộ nhớ, biên dịch .NET/JIT, và vòng đời tiến trình trên quy mô lớn hoặc trong kịch bản tự động hóa mà không gặp nút thắt I/O như log giao diện GUI.
:::

---

## Process Explorer

**Process Explorer** là một trình quản lý tác vụ (task manager) nâng cao — nó thậm chí có một nút cho phép bạn đặt nó làm trình quản lý tác vụ mặc định — và rất đắc lực khi bạn bắt đầu tìm hiểu cách một trò chơi vận hành. Nó cung cấp dữ liệu phức tạp về các tiến trình đang chạy, chẳng hạn như tiến trình cha và tiến trình con, mức sử dụng CPU, mức sử dụng bộ nhớ, các mô-đun đã nạp (loaded modules), các handle đang mở, và tham số dòng lệnh (command line arguments), đồng thời cho phép bạn thao túng các tiến trình đó. Công cụ này đặc biệt xuất sắc trong việc hiển thị thông tin tổng quan ở mức cao như cây tiến trình (process trees), mức tiêu thụ bộ nhớ, truy cập tệp và mã định danh tiến trình (PID) — tất cả đều rất hữu ích.

Tất nhiên, không có dữ liệu nào trong số này thực sự hữu dụng nếu đứng riêng lẻ. Nhưng với một con mắt tinh tường, bạn có thể tạo ra các mối tương quan và rút ra những kết luận giá trị về các đối tượng toàn cục (global objects) — bao gồm tệp tin, mutex và các phân đoạn bộ nhớ dùng chung (shared memory segments) — mà trò chơi có quyền truy cập. Ngoài ra, dữ liệu hiển thị trong Process Explorer còn trở nên giá trị hơn nữa khi được đối chiếu chéo với dữ liệu thu thập trong một phiên gỡ lỗi.

Phần này giới thiệu giao diện của Process Explorer, thảo luận các thuộc tính mà nó hiển thị và mô tả cách bạn có thể dùng công cụ này để thao tác với các **handle** (tham chiếu tới tài nguyên hệ thống). Sau phần giới thiệu này, hãy làm bài thực hành **“Tìm và đóng một Mutex (Finding and Closing a Mutex)”** để mài giũa kỹ năng của bạn.

### Giao diện người dùng và các nút điều khiển của Process Explorer (Process Explorer’s User Interface and Controls)

Khi mở Process Explorer, bạn sẽ thấy một cửa sổ được chia thành ba khu vực riêng biệt, như trong Hình 3-4.

![Hình 3-4: Cửa sổ chính của Process Explorer](./assets/figures/fig-3-4.png)

Ba khu vực đó là **thanh công cụ (toolbar)** ❶, **khung trên (upper pane)** ❷ và **khung dưới (lower pane)** ❸. Khung trên hiển thị danh sách các tiến trình, sử dụng cấu trúc cây để thể hiện mối quan hệ cha/con giữa chúng. Các tiến trình khác nhau được tô sáng bằng các màu sắc khác nhau; nếu bạn không thích bảng màu hiện tại, hãy nhấp **Options → Configure Colors** để mở hộp thoại cho phép xem và thay đổi màu sắc.

Giống như trong Process Monitor, cách hiển thị của bảng này cực kỳ linh hoạt và bạn có thể tùy chỉnh bằng cách nhấp chuột phải vào tiêu đề bảng rồi chọn **Select Columns**. Có lẽ có hơn 100 tùy chọn tùy biến, nhưng tôi thấy giữ nguyên các cột mặc định và bổ sung thêm cột **ASLR Enabled** là đã đủ dùng rất tốt.

:::note Ghi chú từ tác giả
**Address Space Layout Randomization (ASLR — Ngẫu nhiên hóa Bố cục Không gian Địa chỉ)** là một tính năng bảo mật của Windows nhằm cấp phát các ảnh thực thi (executable images) tại những vị trí không thể đoán trước trong bộ nhớ, và việc biết tính năng này có đang bật hay không là vô cùng quý giá khi bạn cố gắng thay đổi các giá trị trạng thái game trong bộ nhớ.
:::

Khung dưới có ba trạng thái hiển thị khả dụng: **Hidden** (Ẩn), **DLLs** và **Handles**. Tùy chọn *Hidden* ẩn khung dưới khỏi tầm nhìn, *DLLs* hiển thị danh sách các Thư viện Liên kết Động (Dynamic Link Libraries) được nạp bên trong tiến trình đang chọn, và *Handles* hiển thị danh sách các handle mà tiến trình đó đang nắm giữ (như thấy trong Hình 3-4). Bạn có thể ẩn hoặc hiện toàn bộ khung dưới bằng cách bật/tắt **View → Show Lower Pane**. Khi khung dưới đang hiển thị, bạn có thể chuyển đổi chế độ thông tin bằng cách chọn **View → Lower Pane View → DLLs** hoặc **View → Lower Pane View → Handles**.

Bạn cũng có thể dùng các phím tắt để chuyển đổi nhanh giữa các chế độ ở khung dưới mà không làm ảnh hưởng đến danh sách tiến trình ở khung trên. Các phím tắt này được liệt kê trong Bảng 3-3.

| Phím tắt | Hành động |
| :--- | :--- |
| `Ctrl+F` | Tìm kiếm một giá trị trong tập dữ liệu của khung dưới (hoặc tìm handle/DLL trên toàn hệ thống). |
| `Ctrl+L` | Bật/tắt ẩn hoặc hiện khung dưới. |
| `Ctrl+D` | Chuyển khung dưới sang chế độ hiển thị **DLLs**. |
| `Ctrl+H` | Chuyển khung dưới sang chế độ hiển thị **Handles**. |
| `Spacebar` | Tạm dừng hoặc tiếp tục tự động làm mới danh sách tiến trình. |
| `Enter` | Mở hộp thoại **Properties** cho tiến trình đang chọn. |
| `Del` | Chấm dứt (Kill) tiến trình đang chọn. |
| `Shift+Del` | Chấm dứt tiến trình đang chọn và toàn bộ các tiến trình con của nó. |

*Bảng 3-3: Các phím tắt của Process Explorer*

Hãy dùng giao diện đồ họa hoặc phím tắt để thực hành chuyển đổi qua lại các chế độ. Khi bạn đã làm quen với cửa sổ chính, chúng ta sẽ xem xét một hộp thoại quan trọng khác của Process Explorer, gọi là **Properties**.

:::concept Giải nghĩa Khái niệm Kỹ thuật: DLLs & Memory-mapped Modules
Trong Windows, mỗi tiến trình sở hữu một không gian địa chỉ ảo riêng biệt. Ngoài tệp `.exe` chính, tiến trình phải nạp hàng loạt **DLL (Dynamic Link Library)** và các tệp ánh xạ bộ nhớ (**Memory-mapped Modules**) — chẳng hạn các thư viện hệ thống (`kernel32.dll`, `ntdll.dll`, `user32.dll`), engine đồ họa (`d3d11.dll`, `opengl32.dll`), thư viện mạng (`ws2_32.dll`), hay thậm chí module anti-cheat và DLL được inject từ bên ngoài.

Khi Windows Loader (`LdrLoadDll`) nạp một DLL, hệ điều hành tạo một đối tượng **Section** và ánh xạ các trang bộ nhớ của tệp PE đó vào không gian địa chỉ của tiến trình (thông qua `NtMapViewOfSection`). Nếu DLL hỗ trợ **ASLR** (`IMAGE_DLLCHARACTERISTICS_DYNAMIC_BASE`), địa chỉ nền (*Base Address*) của nó sẽ được ngẫu nhiên hóa mỗi lần khởi động hệ thống hoặc mỗi lần chạy tiến trình. Chế độ xem **DLLs** trong Process Explorer đọc danh sách `InLoadOrderModuleList` bên trong cấu trúc **PEB (Process Environment Block)** của tiến trình đích, giúp bạn kiểm tra nhanh:
- Tiến trình đang sử dụng thư viện mạng, đồ họa hay bảo mật nào.
- Địa chỉ nền (Base Address) và kích thước của từng module trong bộ nhớ.
- Tệp DLL lạ nào vừa được tiêm (inject) vào tiến trình, chữ ký số (Digital Signature) và đường dẫn thực tế của nó trên đĩa.
:::

### Kiểm tra thuộc tính tiến trình (Examining Process Properties)

Cũng giống như Process Monitor, Process Explorer có cách tiếp cận thu thập dữ liệu rất năng động; kết quả mang lại là một phổ thông tin rộng lớn và chi tiết. Thực tế, nếu bạn mở hộp thoại **Properties** (minh họa trong Hình 3-5) cho một tiến trình, bạn sẽ thấy một thanh thẻ đồ sộ gồm 10 thẻ (tab).

Thẻ **Image**, được chọn mặc định và hiển thị trong Hình 3-5, cung cấp tên tệp thực thi, phiên bản, thời điểm biên dịch (build date) và đường dẫn đầy đủ. Nó cũng hiển thị thư mục làm việc hiện tại (current working directory) và trạng thái **Address Space Layout Randomization (ASLR)** của tệp thực thi. Trạng thái ASLR là thông tin quan trọng nhất tại đây, bởi nó ảnh hưởng trực tiếp đến cách một bot có thể đọc bộ nhớ từ trò chơi. Tôi sẽ nói kỹ hơn về vấn đề này ở Chương 6.

![Hình 3-5: Hộp thoại Properties của Process Explorer](./assets/figures/fig-3-5.png)

Các thẻ **Performance**, **Performance Graph**, **Disk and Network** và **GPU Graph** hiển thị vô số chỉ số về mức độ sử dụng CPU, bộ nhớ, ổ đĩa, mạng và GPU của tiến trình. Nếu bạn tạo một bot tiêm mã trực tiếp vào game (DLL injection), thông tin này rất hữu ích để đánh giá xem bot của bạn gây ra bao nhiêu tác động hiệu năng lên trò chơi.

Thẻ **TCP/IP** liệt kê danh sách các kết nối TCP đang hoạt động, giúp bạn tìm ra địa chỉ IP của máy chủ game mà trò chơi đang kết nối tới. Nếu bạn đang muốn kiểm tra tốc độ kết nối, ngắt kết nối hoặc nghiên cứu giao thức mạng của trò chơi, thông tin này mang tính sống còn.

Thẻ **Strings** hiển thị danh sách các chuỗi ký tự tìm thấy trong tệp nhị phân trên đĩa (**Image**) hoặc trong bộ nhớ đang chạy (**Memory**) của tiến trình. Không giống danh sách chuỗi trong OllyDbg vốn chỉ hiển thị những chuỗi được mã hợp ngữ tham chiếu tới, danh sách này bao gồm mọi cụm gồm từ ba ký tự đọc được liên tiếp trở lên, kết thúc bằng ký tự null (`\0`). Khi tệp nhị phân của game được cập nhật bản vá mới, bạn có thể dùng công cụ so sánh khác biệt (diffing tool) trên danh sách chuỗi giữa hai phiên bản để xác định xem có chuỗi mới nào đáng để điều tra hay không.

Thẻ **Threads** cho bạn thấy danh sách các luồng đang chạy bên trong tiến trình và cho phép tạm dừng (suspend), tiếp tục (resume) hoặc chấm dứt (kill) từng luồng; thẻ **Security** hiển thị các đặc quyền bảo mật (security privileges) của tiến trình; và thẻ **Environment** hiển thị mọi biến môi trường (environment variables) mà tiến trình biết hoặc tự thiết lập.

:::note Ghi chú từ tác giả
Nếu bạn mở hộp thoại Properties cho một tiến trình .NET, bạn sẽ thấy thêm hai thẻ bổ sung: **.NET Assemblies** và **.NET Performance**. Dữ liệu trong hai thẻ này khá dễ hiểu và tự giải thích. Xin lưu ý rằng phần lớn các kỹ thuật trong cuốn sách này sẽ không áp dụng được cho các trò chơi viết bằng .NET.
:::

### Tùy chọn thao tác với Handle (Handle Manipulation Options)

Như bạn đã thấy, Process Explorer có thể cung cấp một kho tàng thông tin về tiến trình. Nhưng công dụng của nó không dừng lại ở việc quan sát: nó còn có thể thao túng trực tiếp một số thành phần của tiến trình. Chẳng hạn, bạn có thể xem và thao tác với các **handle** đang mở ngay từ khung dưới của Process Explorer (xem Hình 3-4). Chỉ riêng tính năng này thôi đã là lý do quá đủ thuyết phục để bổ sung Process Explorer vào hộp công cụ của bạn. Việc đóng một handle đơn giản chỉ là nhấp chuột phải vào nó và chọn **Close Handle**. Thao tác này cực kỳ hữu ích khi bạn muốn, ví dụ, đóng các **mutex** — một kỹ thuật thiết yếu cho một số dạng hack nhất định.

:::note Ghi chú từ tác giả
Bạn có thể nhấp chuột phải vào thanh tiêu đề của khung dưới và nhấn **Select Columns** để tùy chỉnh hiển thị. Một cột bạn có thể thấy đặc biệt hữu ích là **Handle Value**, cột này giúp ích rất nhiều khi bạn thấy một giá trị handle được truyền qua lại trong OllyDbg và muốn biết nó đại diện cho đối tượng nào.
:::

:::concept Giải nghĩa Khái niệm Kỹ thuật: Kernel Object Handles (Mutex, File, Section, Thread)
Trong kiến trúc Windows NT, các tiến trình ở user-mode không được phép truy cập trực tiếp vào cấu trúc dữ liệu nội bộ của nhân (Kernel Objects) vì lý do an toàn và cô lập bộ nhớ. Thay vào đó, mỗi tiến trình sở hữu một bảng riêng gọi là **Handle Table** (nằm trong nhân). Khi tiến trình gọi API tạo hoặc mở một tài nguyên (như `CreateFile`, `CreateMutex`, `CreateFileMapping`, `OpenThread`), *Object Manager* cấp phát đối tượng trong bộ nhớ nhân và trả về cho tiến trình một con số nguyên định danh (ví dụ `0x000001A4`) làm chỉ mục trỏ vào bảng handle của tiến trình đó — đó chính là **Handle**.

Một số loại Kernel Object Handle phổ biến mà bạn thường gặp trong Process Explorer:
- **Mutant (Mutex)**: Đối tượng đồng bộ hóa dùng để khóa truy cập độc quyền hoặc kiểm tra giới hạn đơn phiên bản (single-instance).
- **File**: Tham chiếu tới tệp trên đĩa, thư mục, hoặc kênh giao tiếp liên tiến trình (*Named Pipe* như `\Device\NamedPipe\...`).
- **Section**: Vùng bộ nhớ ánh xạ tệp hoặc bộ nhớ dùng chung (*Shared Memory*) giữa nhiều tiến trình — rất hay dùng để trao đổi dữ liệu giữa launcher, anti-cheat và game client.
- **Thread / Process**: Tham chiếu tới một luồng hoặc tiến trình khác (ví dụ một tiến trình bảo vệ giữ handle mở tới tiến trình game).
- **Event / Semaphore / Key**: Các đối tượng báo hiệu đồng bộ, đếm tài nguyên, hoặc tham chiếu tới khóa Registry (`Key`).

Mỗi Kernel Object có một bộ đếm tham chiếu (**Reference Count / Handle Count**). Chỉ khi tất cả các handle trỏ tới đối tượng đó đều bị đóng, Object Manager mới giải phóng đối tượng khỏi nhân (trừ khi đối tượng có cờ *Permanent*).
:::

#### Đóng Mutex (Closing Mutexes)

Các trò chơi thường chỉ cho phép một client chạy tại một thời điểm; cơ chế này gọi là **giới hạn đơn phiên bản (single-instance limitation)**. Bạn có thể triển khai giới hạn đơn phiên bản theo nhiều cách, nhưng dùng một **system mutex** là cách phổ biến nhất vì mutex có phạm vi toàn phiên đăng nhập (sessionwide) và có thể truy cập bằng một cái tên đơn giản. Việc giới hạn số lượng phiên bản bằng mutex rất tầm thường, và nhờ có Process Explorer, việc gỡ bỏ giới hạn đó cũng dễ dàng tương tự, cho phép bạn chạy nhiều phiên bản trò chơi cùng một lúc.

Trước tiên, đây là cách một trò chơi có thể xử lý giới hạn đơn phiên bản bằng mutex:

```c
int main(int argc, char *argv[]) {
    // tạo mutex
    HANDLE mutex = CreateMutex(NULL, FALSE, "onlyoneplease");
    if (GetLastError() == ERROR_ALREADY_EXISTS) {
        // mutex đã tồn tại, nên thoát chương trình
        ErrorBox("An instance is already running.");
        return 0;
    }
    // mutex chưa tồn tại; nó vừa mới được tạo, vì vậy
    // cho phép trò chơi chạy tiếp
    RunGame();
    // trò chơi kết thúc; đóng mutex để giải phóng
    // cho các phiên bản sau này
    if (mutex)
        CloseHandle(mutex);
    return 0;
}
```

Đoạn mã ví dụ này tạo ra một mutex có tên là `onlyoneplease`. Tiếp theo, hàm kiểm tra `GetLastError()` để xem liệu mutex đó đã được tạo từ trước hay chưa, và nếu đúng như vậy, nó sẽ đóng trò chơi lại. Nếu mutex chưa tồn tại, trò chơi sẽ khởi tạo phiên bản đầu tiên, qua đó chặn mọi client game mở sau đó. Trong ví dụ này, trò chơi vận hành bình thường, và một khi kết thúc, hàm `CloseHandle()` được gọi để đóng mutex và cho phép các phiên bản game tiếp theo khởi chạy.

Bạn có thể sử dụng Process Explorer để đóng các mutex giới hạn phiên bản này và chạy nhiều phiên bản game đồng thời. Để làm vậy, hãy chọn chế độ xem **Handles** ở khung dưới, tìm tất cả các handle có kiểu (Type) là **Mutant**, xác định xem handle nào đang giới hạn phiên bản của trò chơi, và đóng mutex đó lại.

:::warning Cảnh báo từ tác giả
Mutex cũng được dùng để đồng bộ hóa dữ liệu giữa các luồng và tiến trình. Chỉ đóng một mutex khi bạn chắc chắn rằng mục đích duy nhất của nó chính là cơ chế giới hạn mà bạn đang muốn vượt qua!
:::

Các bản hack đa tài khoản (multiclient hacks) nhìn chung có nhu cầu rất cao, vì vậy khả năng phát triển nhanh chóng chúng cho các tựa game mới nổi đóng vai trò then chốt đối với thành công chung của bạn với tư cách là một nhà phát triển bot trong thị trường đó. Vì mutex là một trong những cách phổ biến nhất để thực thi giới hạn đơn phiên bản, Process Explorer trở thành công cụ không thể thiếu để tạo mẫu thử (prototype) cho loại hack này.

:::concept Giải nghĩa Khái niệm Kỹ thuật: Kỹ thuật đóng Mutex đa tài khoản (Multi-client Handle Closing)
Khi game đầu tiên gọi `CreateMutexA/W(..., "onlyoneplease")`, Windows Object Manager tạo một đối tượng **Mutant** có tên trong không gian đối tượng của phiên làm việc hiện tại: `\Sessions\<SessionID>\BaseNamedObjects\onlyoneplease` (hoặc `\BaseNamedObjects\onlyoneplease` nếu có tiền tố `Global\`). Lúc này, bộ đếm handle của đối tượng là `1`, và bảng handle của tiến trình game thứ nhất nắm giữ handle duy nhất đó.

Khi bạn dùng Process Explorer chọn **Close Handle** trên handle `Mutant` này:
1. Driver nhân của Process Explorer thực hiện gọi hàm nhân (với cờ `DUPLICATE_CLOSE_SOURCE` thông qua `ZwDuplicateObject` hoặc thao tác đóng handle trực tiếp trong ngữ cảnh tiến trình đích) để đóng handle tương ứng trong bảng handle của game thứ nhất.
2. Vì không còn bất kỳ tiến trình nào khác giữ handle mở tới đối tượng `onlyoneplease`, **Handle Count** giảm về `0`, khiến *Object Manager* hủy bỏ hoàn toàn đối tượng Mutant có tên này khỏi bộ nhớ nhân.
3. Khi bạn mở phiên bản game thứ hai, lời gọi `CreateMutex` tìm kiếm cái tên `"onlyoneplease"` trong `BaseNamedObjects`, không thấy nó tồn tại nữa, nên tạo mới đối tượng thành công với `GetLastError() != ERROR_ALREADY_EXISTS` — giúp client thứ hai khởi chạy trơn tru mà không cần vá mã nhị phân của tệp `.exe`.
:::

:::modern2026 Phân tích Khách quan & Cập nhật 2026: Rào cản Anti-Cheat & Giới hạn của Mẹo Đóng Mutex | status=evolved
Trong bối cảnh bảo mật và game online năm 2026, kỹ thuật trinh sát và thao tác handle cổ điển bằng Process Explorer gặp phải hai rào cản lớn mà người nghiên cứu cần nắm rõ:
1. **Chặn Driver Nhân & Bảo vệ Handle (Driver Blacklist & Anti-Tamper)**: Để đọc thông tin chi tiết và đóng handle của tiến trình khác, Process Explorer sử dụng driver nhân `PROCEXP152.SYS` (và System Informer sử dụng `KSystemInformer` / tiền thân `kprocesshacker.sys`). Hiện nay, nhiều hệ thống Anti-Cheat cấp nhân (như *Riot Vanguard*, *Easy Anti-Cheat*, *BattlEye*, *Ricochet*) đã đưa các driver này (cùng nhiều driver ký số cũ có khả năng mở/đóng handle tùy ý) vào danh sách chặn (**blacklisted / vulnerable driver list** hoặc chính sách chống BYOVD — *Bring Your Own Vulnerable Driver*). Đồng thời, Anti-Cheat đăng ký **`ObRegisterCallbacks`** trong nhân Windows để tước quyền truy cập trên mọi handle mở tới tiến trình game hoặc chặn thao tác can thiệp handle từ bên ngoài, khiến việc xem cấu trúc sâu hoặc bấm *Close Handle* trên tiến trình được bảo vệ bị từ chối quyền (`Access Denied`) hoặc kích hoạt cảnh báo gian lận.
2. **Mẹo đóng Mutex không còn đủ cho Multi-client hiện đại**: Phần lớn game online ngày nay khởi chạy thông qua **Launcher tập trung** (Steam, Riot Client, Battle.net, HoYoPlay...), sử dụng **Session Token** xác thực một lần (OAuth/JWT), khóa độc quyền tệp dữ liệu/cache bằng `FILE_SHARE_NONE`, giao tiếp qua **Named Pipe** hoặc **Local RPC/Socket**, thậm chí kiểm tra **Hardware ID (HWID)** và giới hạn kết nối đồng thời từ phía máy chủ hoặc dịch vụ nền chống gian lận. Do đó, đóng một `Mutant` duy nhất thường chỉ vượt qua được các ứng dụng đơn giản hoặc game offline/cũ; với game hiện đại, việc chạy đa client đòi hỏi phải cô lập môi trường (Sandboxie-Plus, máy ảo có GPU passthrough, hoặc xử lý cả cơ chế khóa tệp/IPC và phiên xác thực).
:::

#### Kiểm tra truy cập tệp (Inspecting File Accesses)

Không giống Process Monitor, Process Explorer không thể hiển thị danh sách các lời gọi tới hệ thống tệp theo dòng thời gian. Ngược lại, chế độ xem **Handles** ở khung dưới của Process Explorer có thể hiển thị toàn bộ **file handle** mà một trò chơi đang mở tại thời điểm hiện tại, cho thấy chính xác những tệp nào đang được sử dụng liên tục mà không cần phải thiết lập các tiêu chí lọc phức tạp trong Process Monitor. Bạn chỉ cần tìm các handle có kiểu (Type) là **File** để thấy tất cả các tệp mà trò chơi đang dùng.

Chức năng này rất tiện lợi nếu bạn đang cố tìm các tệp nhật ký (logfiles) hoặc tệp lưu trạng thái (save files). Hơn thế nữa, bạn còn có thể phát hiện các **named pipe** (đường ống có tên) được dùng cho giao tiếp liên tiến trình (IPC — interprocess communication); đây là những đối tượng kiểu File có tiền tố đường dẫn là `\Device\NamedPipe\`. Việc nhìn thấy một đường ống như vậy thường là dấu hiệu cho thấy trò chơi đang trao đổi dữ liệu với một tiến trình khác (ví dụ như launcher, bộ cập nhật hoặc tiến trình anti-cheat).

:::tip Bài thực hành: Tìm và đóng một Mutex (Finding and Closing a Mutex)
Để áp dụng kỹ năng Process Explorer của bạn vào thực tế, hãy mở thư mục `GameHackingExamples/Chapter3_CloseMutex` và chạy tệp `CloseMutex.exe`. Trò chơi này có cách chơi giống hệt trò chơi trong bài thực hành **“Tìm tệp lưu điểm cao (Finding a High Score File)”**, nhưng nó ngăn không cho bạn chạy nhiều phiên bản cùng một lúc. Như bạn có thể đã đoán ra, nó làm điều này bằng một mutex giới hạn đơn phiên bản. Sử dụng chế độ xem **Handles** ở khung dưới của Process Explorer, hãy tìm mutex chịu trách nhiệm cho giới hạn này và đóng nó lại. Nếu thành công, bạn sẽ có thể mở thêm phiên bản thứ hai của trò chơi.
:::

---

## Lời kết (Closing Thoughts)

Để đạt hiệu quả cao khi sử dụng Process Monitor và Process Explorer, điều quan trọng hơn cả là bạn phải nắm vững sâu sắc các dữ liệu mà hai ứng dụng này hiển thị cũng như giao diện mà chúng dùng để trình bày dữ liệu đó. Dù phần tổng quan trong chương này là một nền tảng tốt, những ngóc ngách tinh tế của hai công cụ này chỉ có thể học được thông qua trải nghiệm thực tế, vì vậy tôi khuyến khích bạn hãy tự do vọc vạch chúng trên hệ thống của mình.

Bạn sẽ không dùng hai công cụ này thường xuyên mọi lúc, nhưng đến một thời điểm nào đó, chúng sẽ cứu nguy cho bạn: khi đang vật lộn để hiểu cách một đoạn mã nào đó hoạt động, bạn sẽ chợt nhớ ra một mẩu thông tin ít người để ý từng lọt vào mắt mình trong một phiên chạy Process Explorer hoặc Process Monitor trước đó. Đó là lý do tôi coi chúng là những công cụ trinh sát vô cùng hữu ích.
