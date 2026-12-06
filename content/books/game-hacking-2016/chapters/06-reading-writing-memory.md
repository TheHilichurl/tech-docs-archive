# Chương 6: Đọc và Ghi Bộ nhớ Game

Các chương trước đã thảo luận về cấu trúc của bộ nhớ cũng như cách quét (scan) và chỉnh sửa bộ nhớ bằng Cheat Engine và OllyDbg. Việc thao tác với bộ nhớ sẽ là kỹ năng thiết yếu khi bạn bắt đầu viết bot, và mã nguồn của bạn sẽ cần biết cách thực hiện điều đó.

Chương này đi sâu vào các chi tiết ở cấp độ mã nguồn (code-level) của việc thao túng bộ nhớ. Đầu tiên, bạn sẽ học cách dùng code để định vị và lấy handle tới tiến trình (process) của game. Tiếp theo, bạn sẽ học cách sử dụng các handle đó để đọc từ và ghi vào bộ nhớ, cả từ tiến trình bên ngoài (remote process) lẫn từ mã được tiêm vào (injected code). Cuối cùng, bạn sẽ tìm hiểu cách vượt qua một kỹ thuật bảo vệ bộ nhớ nhất định, kèm theo một ví dụ nhỏ về tiêm mã (code injection). Bạn có thể tìm thấy mã nguồn ví dụ cho chương này trong thư mục `GameHackingExamples/Chapter6_AccessingMemory` thuộc bộ tệp mã nguồn đi kèm sách.

:::note Ghi chú từ tác giả
Khi tôi nhắc đến các hàm API trong chương này (và trong các chương sau), tôi đang đề cập đến Windows API trừ khi có chỉ định khác. Nếu tôi không nêu tên tệp tiêu đề (header file) của thư viện, bạn có thể mặc định đó là `<Windows.h>`.
:::

---

## Lấy Process Identifier (PID) của Game

Để đọc từ hoặc ghi vào bộ nhớ của một game, bạn cần biết **process identifier (PID)** của nó — một con số định danh duy nhất một tiến trình đang hoạt động. Nếu game có cửa sổ hiển thị (visible window), bạn có thể lấy PID của tiến trình đã tạo ra cửa sổ đó bằng cách gọi hàm `GetWindowThreadProcessId()`. Hàm này nhận handle của cửa sổ làm tham số thứ nhất và xuất PID ra tham số thứ hai. Bạn có thể tìm handle của cửa sổ bằng cách truyền tiêu đề của nó (dòng chữ hiển thị trên thanh tác vụ / thanh tiêu đề) làm tham số thứ hai cho hàm `FindWindow()`, như minh họa trong **Listing 6-1**.

```cpp
HWND myWindow =
    FindWindow(NULL, "Title of the game window here");
DWORD PID;
GetWindowThreadProcessId(myWindow, &PID);
```
*Listing 6-1: Lấy handle của cửa sổ để thu thập PID*

Khi đã có được window handle, tất cả những gì bạn cần làm là tạo một biến để lưu PID và gọi `GetWindowThreadProcessId()`, như trong ví dụ trên.

**Giải thích các hàm Win32 API trong Listing 6-1:**
- `FindWindow(lpClassName, lpWindowName)`: Tìm kiếm cửa sổ cấp cao nhất (top-level window) khớp với tên lớp cửa sổ (`lpClassName`) và tên cửa sổ (`lpWindowName`). Truyền `NULL` cho `lpClassName` để tìm theo tiêu đề cửa sổ bất kể lớp nào; hàm trả về `HWND` (handle tới cửa sổ) hoặc `NULL` nếu không tìm thấy.
- `GetWindowThreadProcessId(hWnd, lpdwProcessId)`: Truy xuất định danh của luồng (thread) đã tạo ra cửa sổ `hWnd` (giá trị trả về) và ghi định danh tiến trình (PID) vào con trỏ `DWORD` được truyền qua `lpdwProcessId`.

Nếu game không chạy ở chế độ cửa sổ hoặc tên cửa sổ không thể dự đoán trước, bạn có thể tìm PID của game bằng cách liệt kê (enumerate) tất cả các tiến trình đang chạy và tìm tên tệp nhị phân (binary) của game. **Listing 6-2** thực hiện việc này bằng cách sử dụng các hàm API `CreateToolhelp32Snapshot()`, `Process32First()`, và `Process32Next()` từ thư viện `<tlhelp32.h>`.

```cpp
#include <tlhelp32.h>
PROCESSENTRY32 entry;
entry.dwSize = sizeof(PROCESSENTRY32);
HANDLE snapshot =
    CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, NULL);
if (Process32First(snapshot, &entry) == TRUE) {
    while (Process32Next(snapshot, &entry) == TRUE) {
        wstring binPath = entry.szExeFile;
        if (binPath.find(L"game.exe") != wstring::npos) {
            printf("game pid is %d\n", entry.th32ProcessID);
            break;
        }
    }
}
CloseHandle(snapshot);
```
*Listing 6-2: Lấy PID của game mà không cần tên cửa sổ*

**Listing 6-2** trông có vẻ phức tạp hơn một chút so với **Listing 6-1**, nhưng bên dưới toàn bộ đoạn mã đó, cơ chế hoạt động thực chất giống như một vòng lặp chuẩn `for (iterator; comparator; increment)`. Hàm `CreateToolhelp32Snapshot()` lấy một danh sách ảnh chụp nhanh các tiến trình mang tên `snapshot`, còn `entry` đóng vai trò là biến lặp (iterator) duyệt qua danh sách đó. Giá trị trả về từ `Process32First()` khởi tạo biến lặp, trong khi `Process32Next()` tăng bước lặp sang phần tử kế tiếp. Cuối cùng, giá trị Boolean trả về của `Process32Next()` chính là bộ so sánh điều kiện dừng (comparator). Đoạn mã này chỉ đơn giản là duyệt qua ảnh chụp nhanh của mọi tiến trình đang chạy, tìm tiến trình có đường dẫn/tên tệp thực thi chứa chuỗi `game.exe`, rồi in ra PID của nó.

**Giải thích các hàm Win32 API trong Listing 6-2:**
- `CreateToolhelp32Snapshot(dwFlags, th32ProcessID)`: Tạo một ảnh chụp nhanh (snapshot) của các tiến trình được chỉ định cùng với heap, module và thread của chúng. Cờ `TH32CS_SNAPPROCESS` yêu cầu chụp toàn bộ tiến trình đang hoạt động trên hệ thống (khi dùng cờ này, `th32ProcessID` bị bỏ qua và có thể truyền `0` hoặc `NULL`).
- `Process32First(hSnapshot, lppe)` / `Process32Next(hSnapshot, lppe)`: Lần lượt lấy thông tin của tiến trình đầu tiên và các tiến trình tiếp theo trong snapshot vào cấu trúc `PROCESSENTRY32` (lưu ý: bắt buộc phải gán `entry.dwSize = sizeof(PROCESSENTRY32)` trước khi gọi, nếu không hàm sẽ thất bại; ngoài ra cần kiểm tra tiến trình đầu tiên trả về từ `Process32First` vì vòng lặp `while (Process32Next(...))` sẽ bỏ qua phần tử đầu tiên — thường là `[System Process]` có PID 0).
- `CloseHandle(hObject)`: Đóng handle của snapshot để giải phóng tài nguyên nhân (kernel object) tránh rò rỉ handle.

---

## Lấy Process Handle

Một khi đã biết PID của game, bạn có thể lấy một handle trỏ tới chính tiến trình đó bằng hàm API `OpenProcess()`. Hàm này cho phép bạn lấy các handle với những mức quyền truy cập (access level) cần thiết để đọc từ và ghi vào bộ nhớ. Đây là bước tối quan trọng trong game hacking, vì mọi hàm thao tác trên một tiến trình đều yêu cầu một handle có quyền truy cập phù hợp.

Hãy xem nguyên mẫu (prototype) của `OpenProcess()`:

```cpp
HANDLE OpenProcess(DWORD DesiredAccess, BOOL InheritHandle, DWORD ProcessId);
```

Tham số đầu tiên, `DesiredAccess`, nhận một cờ hoặc tổ hợp các cờ quyền truy cập tiến trình (process access flags) để gán cho handle mà `OpenProcess()` trả về. Có rất nhiều cờ bạn có thể dùng, nhưng dưới đây là những cờ phổ biến nhất trong game hacking:

- `PROCESS_VM_OPERATION`: Handle trả về có thể được dùng với `VirtualAllocEx()`, `VirtualFreeEx()`, và `VirtualProtectEx()` để lần lượt cấp phát, giải phóng và thay đổi quyền bảo vệ các vùng nhớ.
- `PROCESS_VM_READ`: Handle trả về có thể được dùng với `ReadProcessMemory()`.
- `PROCESS_VM_WRITE`: Handle trả về có thể được dùng với `WriteProcessMemory()`, nhưng nó cũng bắt buộc phải có quyền `PROCESS_VM_OPERATION`. Bạn có thể thiết lập cả hai cờ bằng cách truyền `PROCESS_VM_OPERATION | PROCESS_VM_WRITE` vào tham số `DesiredAccess`.
- `PROCESS_CREATE_THREAD`: Handle trả về có thể được dùng với `CreateRemoteThread()`.
- `PROCESS_ALL_ACCESS`: Handle trả về có thể dùng để làm bất cứ điều gì. Hãy tránh dùng cờ này, vì nó chỉ có thể được sử dụng bởi các tiến trình đã bật quyền debug (debug privileges) và gặp các vấn đề tương thích với các phiên bản Windows cũ hơn.

Khi lấy handle tới một game, bạn thường chỉ cần đặt tham số thứ hai của `OpenProcess()`, `InheritHandle`, thành `FALSE` (không cho phép tiến trình con kế thừa handle này). Tham số thứ ba, `ProcessId`, nhận giá trị PID của tiến trình cần mở.

### Làm việc với OpenProcess()

Bây giờ hãy cùng đi qua một ví dụ gọi `OpenProcess()` sử dụng một handle có quyền đọc và ghi bộ nhớ:

```cpp
DWORD PID = getGamePID();
HANDLE process = OpenProcess(
    PROCESS_VM_OPERATION |
        PROCESS_VM_READ |
        PROCESS_VM_WRITE,
    FALSE,
    PID
);
if (process == INVALID_HANDLE_VALUE) {
    printf("Failed to open PID %d, error code %d",
           PID, GetLastError());
}
```

Đầu tiên, lời gọi `getGamePID()` sẽ lấy PID mà bạn đang tìm kiếm. (Hàm này là thứ bạn sẽ phải tự viết, dù nó hoàn toàn có thể chỉ là một trong các đoạn mã tôi đã trình bày ở **Listing 6-1** và **Listing 6-2** được hoàn thiện thành một hàm đầy đủ). Sau đó, mã gọi `OpenProcess()` với ba cờ: cờ `PROCESS_VM_OPERATION` cấp quyền thao tác vùng nhớ cho handle này, còn hai cờ còn lại kết hợp với nhau để cấp quyền đọc và ghi. Ví dụ này cũng chứa một nhánh xử lý lỗi (`if (process == INVALID_HANDLE_VALUE)`), nhưng miễn là bạn có đúng PID, cờ truy cập hợp lệ và chương trình của bạn đang chạy với mức quyền ngang bằng hoặc cao hơn game (ví dụ: bạn khởi chạy bot bằng **Run As Admin**), lời gọi này sẽ không bao giờ thất bại.

*(Lưu ý kỹ thuật nhỏ về đoạn kiểm tra lỗi trong sách gốc: Theo tài liệu chính thức của Microsoft Win32 API, khi thất bại, `OpenProcess()` trả về `NULL` (`0`), không phải `INVALID_HANDLE_VALUE` (`(HANDLE)-1`), do đó trong code thực tế bạn nên kiểm tra `if (process == NULL)` hoặc `if (!process)`).*

Một khi đã sử dụng xong handle, hãy dọn dẹp nó bằng `CloseHandle()` như sau:

```cpp
CloseHandle(process);
```

Bạn có thể tái sử dụng handle bao nhiêu lần tùy thích, vì vậy bạn có thể giữ nó mở cho đến khi hoàn toàn dùng xong hoặc cho đến khi bot của bạn thoát.

Bây giờ khi đã thấy cách mở một process handle để chuẩn bị cho việc thao túng bộ nhớ game, hãy đi sâu vào cách thực sự truy cập bộ nhớ của tiến trình đó.

:::concept Giải nghĩa Kỹ thuật: Process Handle, Bảng Handle & Quyền Truy cập (Access Rights)
Trong kiến trúc nhân Windows (Windows Kernel), các tiến trình ở chế độ người dùng (User-mode) không bao giờ được phép trỏ trực tiếp tới cấu trúc dữ liệu nội bộ trong nhân (như cấu trúc `EPROCESS` đại diện cho một tiến trình). Thay vào đó, Windows sử dụng cơ chế trừu tượng hóa gọi là **Handle**.

1. **Bảng Handle của Tiến trình (`HANDLE_TABLE`)**: Mỗi tiến trình có một bảng handle riêng do nhân quản lý (trỏ tới từ trường `ObjectTable` trong `EPROCESS`). Giá trị `HANDLE` thực chất là một chỉ mục (index — thường là bội số của 4) trỏ vào một mục (`HANDLE_TABLE_ENTRY`) trong bảng này.
2. **Con trỏ Đối tượng & Mặt nạ Quyền (`GrantedAccess`)**: Mỗi mục trong bảng handle chứa hai thông tin cốt lõi:
   - Con trỏ trỏ tới đối tượng nhân thực sự (`EPROCESS` của game đích), đồng thời tăng bộ đếm tham chiếu (`PointerCount` / `HandleCount`) để đảm bảo đối tượng không bị giải phóng khi vẫn còn handle trỏ tới.
   - Trường `GrantedAccess` (bitmask 32-bit) lưu trữ các quyền cụ thể đã được Security Reference Monitor (SRM) phê duyệt tại thời điểm gọi `OpenProcess()`.
3. **Kiểm tra Quyền khi Gọi API**: Khi bot gọi `ReadProcessMemory(hProcess, ...)`, nhân Windows (qua syscall `NtReadVirtualMemory`) tra cứu `hProcess` trong bảng handle của bot, kiểm tra bitmask `GrantedAccess` xem có chứa bit `PROCESS_VM_READ` (`0x0010`) hay không. Tương tự, `NtWriteVirtualMemory` kiểm tra `PROCESS_VM_WRITE` (`0x0020`), và `NtProtectVirtualMemory` kiểm tra `PROCESS_VM_OPERATION` (`0x0008`). Nếu thiếu bit tương ứng, syscall lập tức thất bại với mã lỗi `STATUS_ACCESS_DENIED` (`ERROR_ACCESS_DENIED`).
:::

:::modern2026 Thực tế Bảo mật 2026: Kernel Anti-Cheat & `ObRegisterCallbacks` | status=obsolete
Trong giai đoạn phát triển game từ năm 2016 trở về trước, việc gọi `OpenProcess()` với cờ `PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION` dưới quyền Administrator hầu như luôn thành công. Tuy nhiên, ở bối cảnh bảo mật **năm 2026**, mô hình đọc/ghi bộ nhớ trực tiếp từ User-mode này đã bị chặn đứng trước mọi tựa game có **Kernel-mode Anti-Cheat** (như **Easy Anti-Cheat**, **BattlEye**, **Riot Vanguard**, **RICOCHET**):

- **Cơ chế `ObRegisterCallbacks`**: Mọi Anti-Cheat cấp nhân đều đăng ký callback thông qua hàm `ObRegisterCallbacks()` của Windows Object Manager cho sự kiện `OB_OPERATION_HANDLE_CREATE` và `OB_OPERATION_HANDLE_DUPLICATE` trên loại đối tượng `PsProcessType`.
- **Tước quyền truy cập (Handle Stripping)**: Ngay khoảnh khắc một tiến trình bên ngoài gọi `OpenProcess()` (hoặc `DuplicateHandle()`) nhắm vào PID của game, hàm callback của driver Anti-Cheat sẽ được nhân kích hoạt *trước khi* handle được trả về cho người gọi. Driver sẽ lọc và xóa sạch các bit `PROCESS_VM_READ`, `PROCESS_VM_WRITE`, `PROCESS_VM_OPERATION`, và `PROCESS_CREATE_THREAD` khỏi `DesiredAccess` / `GrantedAccess` (chỉ để lại quyền tối thiểu như `PROCESS_QUERY_LIMITED_INFORMATION`).
- **Hệ quả**: Lời gọi `OpenProcess()` vẫn có thể trả về một handle hợp lệ (không bị lỗi `NULL`), nhưng ngay khi bạn truyền handle đó vào `ReadProcessMemory()` hoặc `WriteProcessMemory()`, hàm sẽ thất bại với `GetLastError() == 5` (`ERROR_ACCESS_DENIED`). Ngoài ra, hành vi yêu cầu các cờ quyền nhạy cảm tới tiến trình game còn bị hệ thống telemetry của Anti-Cheat ghi nhận lại để đánh dấu hành vi đáng ngờ.
:::

---

## Truy cập Bộ nhớ

Windows API cung cấp hai hàm đóng vai trò then chốt đối với việc truy cập bộ nhớ: `ReadProcessMemory()` và `WriteProcessMemory()`. Bạn có thể sử dụng các hàm này để thao túng bộ nhớ của game từ bên ngoài tiến trình (externally).

### Làm việc với ReadProcessMemory() và WriteProcessMemory()

Nguyên mẫu của hai hàm này (được trình bày trong **Listing 6-3**) rất giống nhau, và bạn sẽ thực hiện gần như y hệt các bước tương tự nhau để sử dụng chúng.

```cpp
BOOL ReadProcessMemory(
    HANDLE Process, LPVOID Address,
    LPVOID Buffer, DWORD Size,
    DWORD *NumberOfBytesRead
);
BOOL WriteProcessMemory(
    HANDLE Process, LPVOID Address,
    LPCVOID Buffer, DWORD Size,
    DWORD *NumberOfBytesWritten
);
```
*Listing 6-3: Nguyên mẫu hàm `ReadProcessMemory()` và `WriteProcessMemory()`*

*(Lưu ý kiểu dữ liệu trong SDK hiện đại/64-bit: `Size` thực chất là `SIZE_T` và tham số cuối là `SIZE_T *`, giúp tương thích trên cả kiến trúc x86 và x64).*

Cả hai hàm đều yêu cầu `Process` là một process handle và `Address` là địa chỉ bộ nhớ đích (trong không gian địa chỉ ảo của tiến trình mục tiêu). Khi đọc từ bộ nhớ, `Buffer` phải trỏ tới một vùng nhớ/đối tượng (trong tiến trình của bot) sẽ chứa dữ liệu đọc được. Khi ghi vào bộ nhớ, `Buffer` phải trỏ tới dữ liệu nguồn cần ghi sang game. Trong cả hai trường hợp, `Size` xác định kích thước của `Buffer` tính theo byte. Tham số cuối cùng của cả hai hàm dùng để tùy chọn trả về số byte thực tế đã được truy cập; bạn có thể an toàn truyền `NULL` (hoặc `0`) vào đó. Trừ khi hàm thất bại, giá trị được trả về qua tham số cuối này phải bằng với `Size`.

**Giải thích cơ chế Win32 API của `ReadProcessMemory()` & `WriteProcessMemory()`:**
- Cả hai hàm đều thực hiện sao chép bộ nhớ xuyên tiến trình (cross-process memory copy) thông qua lớp nhân (`NtReadVirtualMemory` / `NtWriteVirtualMemory` -> `MmCopyVirtualMemory`).
- `ReadProcessMemory()` yêu cầu handle `Process` có quyền `PROCESS_VM_READ`, và vùng địa chỉ đích `[Address, Address + Size)` trong tiến trình mục tiêu phải ở trạng thái đã cam kết (committed) và có quyền đọc.
- `WriteProcessMemory()` yêu cầu handle `Process` có quyền `PROCESS_VM_WRITE | PROCESS_VM_OPERATION`. Điểm đặc biệt ít người biết là nếu trang nhớ đích đang ở chế độ chỉ đọc hoặc execute-read (chẳng hạn vùng `.text` của mã máy), bản thân `WriteProcessMemory()` bên trong tầng user-mode (`kernelbase.dll`) sẽ tự động thử gọi `NtProtectVirtualMemory` để tạm chuyển sang quyền ghi được rồi khôi phục lại — miễn là handle có quyền `PROCESS_VM_OPERATION` và trang nhớ cho phép đổi bảo vệ (tuy nhiên với các trang thực thi hoặc bảo vệ đặc biệt, việc tự quản lý `VirtualProtectEx` tường minh vẫn an toàn và kiểm soát tốt hơn).

### Truy cập một Giá trị trong Bộ nhớ bằng ReadProcessMemory() và WriteProcessMemory()

Đoạn mã trong **Listing 6-4** minh họa cách bạn có thể sử dụng các hàm này để truy cập một giá trị trong bộ nhớ.

```cpp
DWORD val;
ReadProcessMemory(proc, adr, &val, sizeof(DWORD), 0);
printf("Current mem value is %d\n", val);
val++;
WriteProcessMemory(proc, adr, &val, sizeof(DWORD), 0);
ReadProcessMemory(proc, adr, &val, sizeof(DWORD), 0);
printf("New mem value is confirmed as %d\n", val);
```
*Listing 6-4: Đọc từ và ghi vào bộ nhớ tiến trình bằng Windows API*

Trước khi đoạn mã như thế này xuất hiện trong chương trình, bạn cần tìm được handle tiến trình (`proc` — sau khi đã lấy PID như mô tả ở phần *"Lấy Process Identifier (PID) của Game"*), cũng như địa chỉ bộ nhớ (`adr`) mà bạn muốn đọc hoặc ghi. Khi đã có đủ các giá trị này, hàm `ReadProcessMemory()` sẽ lưu giá trị lấy được từ bộ nhớ vào biến `val`. Sau đó, đoạn mã tăng giá trị của `val` lên 1 và thay thế giá trị gốc trong game bằng cách gọi `WriteProcessMemory()`. Sau khi quá trình ghi hoàn tất, `ReadProcessMemory()` được gọi lại trên cùng địa chỉ đó để xác nhận giá trị mới trong bộ nhớ. Hãy chú ý rằng `val` thực chất không phải là một mảng buffer. Việc truyền `&val` làm tham số `Buffer` vẫn hoạt động bình thường vì `Buffer` có thể là con trỏ trỏ tới bất kỳ cấu trúc bộ nhớ tĩnh nào, miễn là `Size` khớp với kích thước của nó.

### Viết các Hàm Truy cập Bộ nhớ dùng Template

Tất nhiên, ví dụ trong **Listing 6-4** giả định rằng bạn đã biết trước loại dữ liệu bộ nhớ đang xử lý và gán cứng (hardcode) kiểu dữ liệu là `DWORD`. Để trở thành một game hacker linh hoạt, tốt hơn hết là bạn nên có sẵn một số đoạn mã tổng quát (generic) trong bộ công cụ của mình nhằm tránh lặp lại code cho các kiểu dữ liệu khác nhau. Các hàm đọc và ghi bộ nhớ tổng quát hỗ trợ nhiều kiểu dữ liệu khác nhau có thể trông giống như **Listing 6-5**.

```cpp
template<typename T>
T readMemory(HANDLE proc, LPVOID adr) {
    T val;
    ReadProcessMemory(proc, adr, &val, sizeof(T), NULL);
    return val;
}

template<typename T>
void writeMemory(HANDLE proc, LPVOID adr, T val) {
    WriteProcessMemory(proc, adr, &val, sizeof(T), NULL);
}
```
*Listing 6-5: Các hàm thao tác bộ nhớ tổng quát (Generic memory functions)*

Các hàm này sử dụng **C++ template** để chấp nhận các kiểu dữ liệu tùy ý làm đối số. Chúng cho phép bạn truy cập bộ nhớ với bất kỳ kiểu dữ liệu nào bạn muốn theo một cách cực kỳ gọn gàng. Ví dụ, với các hàm template `readMemory()` và `writeMemory()` vừa trình bày, bạn có thể thực hiện các lời gọi như trong **Listing 6-6**.

```cpp
DWORD value = readMemory<DWORD>(proc, adr); // read
writeMemory<DWORD>(proc, adr, value++);     // increment and write
```
*Listing 6-6: Gọi các hàm truy cập bộ nhớ dạng template*

Hãy so sánh đoạn này với các lời gọi `WriteProcessMemory()` và `ReadProcessMemory()` trong **Listing 6-4**. Đoạn mã này vẫn đọc một giá trị, tăng nó lên và ghi giá trị mới vào bộ nhớ. Nhưng vì các hàm template cho phép bạn chỉ định kiểu dữ liệu ngay lúc gọi, bạn không cần phải viết một hàm `readMemory()` và `writeMemory()` mới cho mỗi kiểu dữ liệu mà bạn có thể cần làm việc. Điều đó sạch sẽ hơn rất nhiều, bởi bạn sẽ thường xuyên phải thao tác với đủ loại dữ liệu khác nhau.

*(Cảnh báo bug nhỏ trong sách gốc ở dòng 2 của Listing 6-6: Toán tử hậu tố `value++` (post-increment) trả về giá trị **trước khi tăng** để truyền vào `writeMemory`, rồi mới tăng biến cục bộ `value`! Do đó đoạn code trên thực chất đang ghi lại đúng giá trị cũ vào bộ nhớ. Để tăng rồi mới ghi đúng như chú thích, phải viết `++value` hoặc `value + 1`).*

:::concept Giải nghĩa Kỹ thuật: C++ Templates cho Đọc/Ghi Bộ nhớ An toàn Kiểu
C++ Templates cho phép viết các hàm độc lập với kiểu dữ liệu nhưng vẫn giữ được tính an toàn kiểu (type safety) tại thời điểm biên dịch (compile-time):

1. **Sinh mã tại Compile-Time (Monomorphization)**: Khi bạn gọi `readMemory<float>(proc, adr)` và `readMemory<DWORD>(proc, adr)`, trình biên dịch C++ tự động sinh ra hai hàm riêng biệt với kích thước `sizeof(T)` chính xác (4 byte cho `float` hay `DWORD`, 8 byte cho `double` hay `uintptr_t`, hoặc kích thước của cả một `struct PlayerData`), loại bỏ hoàn toàn chi phí lúc chạy (zero runtime overhead).
2. **Rủi ro & Lưu ý Thiết kế Khi Dùng Thực tế**:
   - **Chỉ dùng với kiểu POD / Trivially Copyable**: `ReadProcessMemory` chép từng byte thô (raw bytes). Nếu `T` là một lớp C++ phức tạp chứa con trỏ ảo (`vtable`), `std::string` hay `std::vector`, việc chép byte trực tiếp từ tiến trình khác sẽ tạo ra các con trỏ không hợp lệ trong không gian địa chỉ của bot và gây crash (Undefined Behavior). Trong C++ hiện đại, nên dùng `static_assert(std::is_trivially_copyable_v<T>)`.
   - **Khởi tạo & Xử lý Lỗi**: Trong **Listing 6-5**, biến `T val;` chưa được khởi tạo (`T val{};`) và giá trị `BOOL` trả về từ `ReadProcessMemory()` bị bỏ qua. Nếu `ReadProcessMemory()` thất bại, hàm sẽ trả về dữ liệu rác trên stack (uninitialized memory). Một bản cài đặt an toàn nên khởi tạo `T val{};` và kiểm tra giá trị trả về hoặc trả về `std::optional<T>`.
:::

---

## Bảo vệ Bộ nhớ (Memory Protection)

Khi bộ nhớ được cấp phát bởi một game (hoặc bất kỳ chương trình nào), nó được đặt vào trong một **trang nhớ (page)**. Trên Windows x86, các trang nhớ là những khối có kích thước **4.096 byte** (4 KB) dùng để lưu trữ dữ liệu. Vì mọi vùng nhớ đều phải nằm bên trong một trang, đơn vị cấp phát tối thiểu là 4.096 byte. Hệ điều hành có thể đặt các khối dữ liệu nhỏ hơn 4.096 byte vào một phần của trang hiện có còn đủ dung lượng chưa cam kết (uncommitted space), vào một trang mới được cấp phát, hoặc trải ngang qua hai trang liền kề có cùng thuộc tính.

Các khối bộ nhớ có kích thước từ 4.096 byte trở lên sẽ trải dài qua $n$ trang, trong đó:

$$n = \frac{\text{memory size}}{4096}$$

Hệ điều hành thường tìm kiếm khoảng trống trong các trang hiện có khi cấp phát bộ nhớ, nhưng sẽ cấp phát các trang mới theo nhu cầu nếu cần thiết.

:::note Ghi chú từ tác giả
Các khối lớn cũng có thể trải dài qua $n + 1$ trang, vì không có gì đảm bảo rằng một khối dữ liệu bắt đầu ngay tại ranh giới đầu của một trang.
:::

Điều quan trọng cần hiểu về các trang bộ nhớ là mỗi trang đều sở hữu một tập các thuộc tính cụ thể. Hầu hết các thuộc tính này đều ẩn đi (transparent) ở chế độ người dùng (user mode), nhưng có một thuộc tính bạn phải đặc biệt lưu tâm khi làm việc với bộ nhớ: **quyền bảo vệ (protection)**.

### Phân biệt các Thuộc tính Bảo vệ Bộ nhớ trên Windows x86

Các kỹ thuật đọc bộ nhớ bạn đã học cho đến lúc này rất cơ bản. Chúng giả định rằng vùng nhớ bạn đang truy cập được bảo vệ bởi thuộc tính `PAGE_READWRITE`. Dù giả định này đúng với dữ liệu biến (variable data), các loại dữ liệu khác lại nằm trên những trang có kiểu bảo vệ khác nhau. **Bảng 6-1** mô tả các loại bảo vệ bộ nhớ khác nhau trong Windows x86.

| Loại bảo vệ (Protection type) | Giá trị (Value) | Quyền Đọc? (Read?) | Quyền Ghi? (Write?) | Quyền Thực thi? (Execute?) | Quyền Đặc biệt? (Special?) |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `PAGE_NOACCESS` | `0x01` | No | No | No | — |
| `PAGE_READONLY` | `0x02` | Yes | No | No | — |
| `PAGE_READWRITE` | `0x04` | Yes | No *(lỗi in ấn bản gốc; thực tế là **Yes**)* | No | — |
| `PAGE_WRITECOPY` | `0x08` | Yes | Yes | No | Yes, copy on write |
| `PAGE_EXECUTE` | `0x10` | No | No | Yes | — |
| `PAGE_EXECUTE_READ` | `0x20` | Yes | No | Yes | — |
| `PAGE_EXECUTE_READWRITE` | `0x40` | Yes | Yes | Yes | — |
| `PAGE_EXECUTE_WRITECOPY` | `0x80` | Yes | Yes | Yes | Yes, copy on write |
| `PAGE_GUARD` | `0x100` | No | No | No | Yes, guard page |

*Table 6-1 (Bảng 6-1): Các Loại Bảo vệ Bộ nhớ (Memory Protection Types)*

*(Lưu ý hiệu đính: Trong bản in gốc của sách, cột Write permission của `PAGE_READWRITE` bị in nhầm thành `No`; theo chuẩn Windows API (`winnt.h`), `PAGE_READWRITE` (`0x04`) cho phép cả **Đọc (Yes)** và **Ghi (Yes)**, không cho Thực thi (`No`)).*

Nếu một loại bảo vệ trong **Bảng 6-1** có chữ **Yes** ở bất kỳ cột quyền nào, điều đó có nghĩa là hành động tương ứng có thể được thực hiện trên trang nhớ đó. Ví dụ, nếu một trang là `PAGE_READONLY`, chương trình có thể đọc bộ nhớ trên trang đó, nhưng không thể ghi vào nó.

Chẳng hạn, các chuỗi hằng số (constant strings) thường được lưu với quyền bảo vệ `PAGE_READONLY`. Các dữ liệu hằng khác, như bảng hàm ảo (virtual function tables - vtable) và toàn bộ phần tiêu đề Portable Executable (PE) của một module (nơi chứa thông tin về chương trình, như loại ứng dụng, các hàm thư viện mà nó sử dụng, kích thước, v.v.), cũng được lưu trên các trang chỉ đọc (`PAGE_READONLY`). Ngược lại, mã hợp ngữ (assembly code) được lưu trên các trang được bảo vệ bằng `PAGE_EXECUTE_READ`.

Hầu hết các loại bảo vệ chỉ xoay quanh một sự kết hợp nào đó giữa quyền đọc, ghi và thực thi. Tạm thời, bạn có thể bỏ qua các loại bảo vệ đặc biệt; tôi sẽ đề cập đến chúng trong mục *"Các Loại Bảo vệ Đặc biệt"* ngay sau đây nếu bạn tò mò, nhưng chỉ những bản hack rất nâng cao mới cần kiến thức về chúng. Tuy nhiên, các loại bảo vệ cơ bản sẽ xuất hiện xuyên suốt hành trình game hacking của bạn.

### Thay đổi Quyền Bảo vệ Bộ nhớ

Khi muốn hack một game, đôi khi bạn sẽ cần truy cập bộ nhớ theo cách bị cấm bởi quyền bảo vệ hiện tại của trang nhớ, vì vậy việc có thể thay đổi quyền bảo vệ bộ nhớ theo ý muốn là rất quan trọng. May mắn thay, Windows API cung cấp hàm `VirtualProtectEx()` cho mục đích này. Đây là nguyên mẫu của hàm:

```cpp
BOOL VirtualProtectEx(
    HANDLE Process, LPVOID Address,
    DWORD Size, DWORD NewProtect,
    PDWORD OldProtect
);
```

*(Lưu ý trên SDK 64-bit: kiểu của `Size` là `SIZE_T`).*

Các tham số `Process`, `Address`, và `Size` nhận cùng loại đầu vào như trong các hàm `ReadProcessMemory()` và `WriteProcessMemory()`. `NewProtect` cần chỉ định các cờ bảo vệ mới cho vùng nhớ, và `OldProtect` có thể tùy chọn trỏ tới một biến `DWORD` để lưu lại các cờ bảo vệ cũ (trước khi thay đổi).

**Giải thích cơ chế Win32 API của `VirtualProtectEx()`:**
- Yêu cầu handle `Process` phải có quyền `PROCESS_VM_OPERATION`.
- Bên dưới tầng nhân, `VirtualProtectEx()` gọi syscall `NtProtectVirtualMemory`. Nếu vùng nhớ đích hợp lệ và việc chuyển quyền thành công, hàm trả về khác 0 (`TRUE`) và ghi mã quyền bảo vệ cũ của trang đầu tiên trong dải vào `*OldProtect` (lưu ý: `OldProtect` không được phép là `NULL` trên hầu hết các phiên bản Windows, nếu truyền `NULL` hàm có thể thất bại với `ERROR_INVALID_PARAMETER`).

#### Các Loại Bảo vệ Đặc biệt (Special Protection Types)

Hai loại bảo vệ trong **Bảng 6-1** bao gồm cơ chế **copy-on-write** (sao chép khi ghi). Khi nhiều tiến trình có các trang bộ nhớ giống hệt nhau (chẳng hạn như các trang chứa các DLL hệ thống được ánh xạ vào bộ nhớ), cơ chế copy-on-write được sử dụng để tiết kiệm RAM. Dữ liệu thực tế chỉ được lưu ở một vị trí vật lý duy nhất, và hệ điều hành ánh xạ ảo (virtually maps) tất cả các trang nhớ chứa dữ liệu đó về cùng vị trí vật lý ấy. Nếu một tiến trình đang dùng chung vùng nhớ thực hiện thay đổi lên nó, một bản sao của dữ liệu sẽ được tạo ra trong bộ nhớ vật lý, thay đổi sẽ được áp dụng lên bản sao, và (các) trang nhớ của riêng tiến trình đó sẽ được ánh xạ lại sang vùng bộ nhớ vật lý mới. Khi quá trình copy-on-write xảy ra, quyền bảo vệ của mọi trang bị ảnh hưởng sẽ thay đổi tương ứng: `PAGE_WRITECOPY` sẽ trở thành `PAGE_READWRITE`, và `PAGE_EXECUTE_WRITECOPY` sẽ trở thành `PAGE_EXECUTE_READWRITE`. Tôi chưa thấy ứng dụng cụ thể nào cho game hacking từ các trang copy-on-write, nhưng hiểu về chúng vẫn rất hữu ích.

Các trang nhớ cũng có thể được tạo với quyền bảo vệ canh gác (**guard protection**). Các trang canh gác (guarded pages) bắt buộc phải đi kèm một quyền bảo vệ thứ cấp, được định nghĩa kiểu như `PAGE_GUARD | PAGE_READONLY`. Khi chương trình cố gắng truy cập một trang canh gác, hệ điều hành sẽ ném ra ngoại lệ `STATUS_GUARD_PAGE_VIOLATION`. Một khi ngoại lệ đã được xử lý, cờ bảo vệ `PAGE_GUARD` tự động bị gỡ bỏ khỏi trang, chỉ để lại quyền bảo vệ thứ cấp ban đầu. Một trong những cách hệ điều hành dùng loại bảo vệ này là để tự động mở rộng ngăn xếp lời gọi (call stack) bằng cách đặt một guard page ở đỉnh stack và cấp phát thêm bộ nhớ khi trang đó bị chạm tới. Một số công cụ phân tích bộ nhớ đặt các guard page ngay sau bộ nhớ heap để phát hiện lỗi tràn/hỏng heap (heap corruption). Trong bối cảnh game hacking, một guard page có thể được dùng như một "bẫy dây" (trip wire) giúp báo cho bạn biết khi nào game có thể đang cố gắng quét phát hiện mã của bạn bên trong bộ nhớ của nó.

Mức độ chi tiết nhỏ nhất cho việc bảo vệ bộ nhớ là **theo từng trang (per page)**, nghĩa là `VirtualProtectEx()` sẽ áp dụng quyền bảo vệ mới cho mọi trang nằm trên hoặc nằm giữa `Address` và `Address + Size - 1`.

:::note Ghi chú từ tác giả
Hàm `VirtualProtectEx()` có một hàm "chị em" tên là `VirtualProtect()`. Chúng hoạt động giống hệt nhau, nhưng `VirtualProtect()` chỉ thao tác trên chính tiến trình gọi nó và do đó không có tham số process handle.
:::

Khi tự viết code để thay đổi quyền bảo vệ bộ nhớ, tôi khuyên bạn nên tạo sự linh hoạt bằng cách viết một template. Một hàm bọc (wrapper) tổng quát cho `VirtualProtectEx()` sẽ trông giống như **Listing 6-7**.

```cpp
template<typename T>
DWORD protectMemory(HANDLE proc, LPVOID adr, DWORD prot) {
    DWORD oldProt;
    VirtualProtectEx(proc, adr, sizeof(T), prot, &oldProt);
    return oldProt;
}
```
*Listing 6-7: Một hàm tổng quát để thay đổi quyền bảo vệ bộ nhớ*

Với template này, nếu bạn muốn ghi một giá trị `DWORD` vào một trang nhớ không có quyền ghi, bạn có thể làm như sau:

```cpp
protectMemory<DWORD>(process, address, PAGE_READWRITE);
writeMemory<DWORD>(process, address, newValue);
```

Đầu tiên, đoạn mã thiết lập quyền bảo vệ cho vùng nhớ cần sửa thành `PAGE_READWRITE`. Khi đã có quyền ghi, cánh cửa đã mở để gọi `writeMemory()` và thay đổi dữ liệu tại `address`.

Khi thay đổi quyền bảo vệ bộ nhớ, thực hành tốt nhất (best practice) là chỉ giữ thay đổi đó tồn tại lâu vừa đủ để thao tác và **khôi phục lại quyền bảo vệ ban đầu càng sớm càng tốt**. Cách này kém hiệu năng hơn một chút, nhưng đảm bảo rằng game không phát hiện ra bot của bạn (ví dụ, bằng cách nhận thấy một số trang chứa mã assembly của nó bỗng dưng có quyền ghi).

Một thao tác ghi chuẩn lên vùng nhớ chỉ đọc sẽ trông như thế này:

```cpp
DWORD oldProt =
    protectMemory<DWORD>(process, address, PAGE_READWRITE);
writeMemory<DWORD>(process, address, newValue);
protectMemory<DWORD>(process, address, oldProt);
```

Đoạn mã này gọi hàm `protectMemory()` từ **Listing 6-7** để đổi quyền bảo vệ sang `PAGE_READWRITE`. Sau đó nó ghi `newValue` vào bộ nhớ trước khi đổi ngược quyền bảo vệ về `oldProt` — giá trị đã được lưu lại từ lần gọi `protectMemory()` đầu tiên. Hàm `writeMemory()` dùng ở đây chính là hàm đã định nghĩa trong **Listing 6-5**.

Một điểm quan trọng cuối cùng là khi bạn đang thao túng bộ nhớ của game, hoàn toàn có khả năng game sẽ truy cập đúng vùng nhớ đó cùng thời điểm với bạn. Nếu quyền bảo vệ mới mà bạn đặt không tương thích với quyền bảo vệ gốc, tiến trình game sẽ gặp ngoại lệ `ACCESS_VIOLATION` và bị crash. Ví dụ, nếu bạn đổi quyền bảo vệ từ `PAGE_EXECUTE` sang `PAGE_READWRITE`, game có thể cố gắng thực thi mã trên (các) trang đó đúng lúc vùng nhớ không còn được đánh dấu là có thể thực thi (executable). Trong trường hợp này, thay vì dùng `PAGE_READWRITE`, bạn cần đặt quyền bảo vệ thành `PAGE_EXECUTE_READWRITE` để đảm bảo mình vừa thao tác được trên bộ nhớ, vừa vẫn cho phép game thực thi mã trên trang đó bình thường.

:::concept Giải nghĩa Kỹ thuật: Quyền Bảo vệ Trang nhớ trong MMU, Page Table & Copy-on-Write
Quyền bảo vệ bộ nhớ không phải là một lớp kiểm tra bằng phần mềm chậm chạp của Windows, mà được **phần cứng CPU (MMU — Memory Management Unit)** thực thi trực tiếp trên từng chu kỳ truy cập bộ nhớ:

1. **Page Table Entry (PTE) & Virtual Address Descriptor (VAD)**:
   - Ở cấp hệ điều hành, Windows theo dõi từng dải vùng nhớ ảo của tiến trình thông qua cây **VAD** (trong `EPROCESS->VadRoot`). Khi `VirtualProtectEx` được gọi, nhân Windows cập nhật cấu trúc VAD và các mục tương ứng trong bảng trang (**PTE**).
   - Trong mỗi PTE phần cứng trên x86/x64 có các bit điều khiển trực tiếp: bit **R/W** (Read/Write — cho phép ghi hay chỉ đọc), bit **NX / XD** (No-Execute / Execute Disable, bit số 63 trong PTE PAE/x64 — chặn CPU nạp lệnh từ trang dữ liệu để chống tràn bộ đệm, chính là nền tảng của DEP).
2. **Xử lý Ngoại lệ Phần cứng**: Nếu một luồng cố ghi vào trang có bit `R/W = 0` (`PAGE_READONLY` / `PAGE_EXECUTE_READ`), hoặc cố thực thi lệnh trên trang có bit `NX = 1` (`PAGE_READWRITE`), MMU lập tức kích hoạt ngắt phần cứng **Page Fault (`#PF`, Interrupt 14)**. Bộ xử lý Page Fault của nhân Windows (`MmAccessFault`) kiểm tra lỗi này: nếu vi phạm quyền hợp lệ, nó chuyển thành ngoại lệ User-mode `STATUS_ACCESS_VIOLATION` (`0xC0000005`).
3. **Cơ chế Copy-on-Write (CoW) trong PTE**: Ban đầu, hai tiến trình cùng ánh xạ một DLL hệ thống có PTE trỏ về cùng một khung trang vật lý (Physical Page Frame), với bit phần cứng `R/W = 0` nhưng một bit phần mềm do Windows quy ước là **Copy-on-Write = 1**. Khi tiến trình A thực hiện lệnh ghi vào trang đó, MMU bắn ra `#PF` do `R/W = 0`. Nhân Windows thấy bit CoW được bật nên không báo lỗi `ACCESS_VIOLATION`, mà âm thầm cấp phát một khung trang vật lý mới, sao chép 4.096 byte sang đó, cập nhật PTE của riêng tiến trình A trỏ sang khung mới với `R/W = 1` (`PAGE_READWRITE` hoặc `PAGE_EXECUTE_READWRITE`), rồi cho lệnh ghi tiếp tục mà tiến trình B không hề bị ảnh hưởng.
:::

:::modern2026 Bảo vệ Bộ nhớ 2026: VBS/HVCI, Thực thi W^X & Kiểm tra Toàn vẹn Trang nhớ | status=evolved
Kỹ thuật gọi `VirtualProtectEx` để chuyển trang mã `.text` sang `PAGE_EXECUTE_READWRITE` (`RWX`) rồi vá byte như sách mô tả đã trở thành một trong những tín hiệu bị giám sát gắt gao nhất trên Windows 11 và các hệ thống Anti-Cheat năm 2026:

- **VBS / HVCI (Memory Integrity)**: Khi **Virtualization-Based Security** và **Hypervisor-Protected Code Integrity** được bật (mặc định trên hầu hết máy Windows 11 mới và bắt buộc với một số giải đấu/Anti-Cheat), Hypervisor sử dụng **SLAT / EPT (Extended Page Tables)** ở lớp phần cứng ảo hóa (Ring -1) để cưỡng chế nguyên tắc **W^X (Write XOR Execute)**. Các trang mã đã được xác thực chữ ký hoặc vùng nhớ cấp phát trái phép sẽ bị chặn chuyển đổi sang `RWX`, và mọi nỗ lực sửa mã trong không gian được bảo vệ đều bị chặn ngay tại EPT bất kể quyền User-mode hay thậm chí Kernel-mode thông thường.
- **Phát hiện thay đổi quyền & Hash Integrity**: Các Anti-Cheat hiện đại định kỳ băm (hash) toàn bộ phân đoạn `.text` và `.rdata`. Ngay cả khi bạn tạm thời bật `PAGE_EXECUTE_READWRITE`, ghi vài byte rồi khôi phục lại `PAGE_EXECUTE_READ` ngay lập tức, hàm kiểm tra băm sẽ phát hiện mã máy bị sai lệch. Hơn nữa, việc thay đổi quyền trang bằng `VirtualProtectEx` trên trang dùng chung của module (vốn là trang CoW được chia sẻ giữa các tiến trình) sẽ kích hoạt **Copy-on-Write**, khiến trang đó biến thành trang riêng tư (private page) trong **Working Set** của tiến trình — dấu vết này có thể bị phát hiện vĩnh viễn thông qua API `QueryWorkingSetEx()` (kiểm tra cờ `Shared == 0`).
:::

---

## Address Space Layout Randomization (ASLR)

Cho đến nay, tôi đã mô tả các địa chỉ bộ nhớ như những số nguyên tĩnh chỉ thay đổi khi tệp nhị phân của game bị biên dịch lại. Mô hình này đúng trên Windows XP và các phiên bản cũ hơn. Tuy nhiên, trên các hệ thống Windows đời sau, các địa chỉ bộ nhớ chỉ mang tính tĩnh **tương đối so với địa chỉ nền (base address)** của tệp nhị phân game, bởi vì các hệ điều hành này bật một tính năng gọi là **Address Space Layout Randomization (ASLR)** cho các tệp nhị phân có hỗ trợ. Khi một tệp nhị phân được biên dịch với hỗ trợ ASLR (được bật mặc định trên MSVC++ 2010 và nhiều trình biên dịch khác), địa chỉ nền của nó có thể khác nhau trong mỗi lần chạy. Ngược lại, các tệp nhị phân không bật ASLR sẽ luôn có địa chỉ nền là `0x400000`.

:::note Ghi chú từ tác giả
Vì ASLR không hoạt động trên Windows XP, tôi sẽ gọi `0x400000` là **XP-base** (địa chỉ nền kiểu XP).
:::

### Tắt ASLR để Đơn giản hóa việc Phát triển Bot

Để giữ cho quá trình phát triển đơn giản, bạn có thể tắt ASLR và sử dụng các địa chỉ gắn với XP-base cố định. Để làm điều đó, hãy nhập một dòng lệnh duy nhất trong **Visual Studio Command Prompt**:

```powershell
editbin /DYNAMICBASE:NO "C:\path\to\game.exe"
```

Để bật lại nó, hãy nhập:

```powershell
editbin /DYNAMICBASE "C:\path\to\game.exe"
```

### Vượt qua ASLR trong Môi trường Thực tế (Production)

Việc tắt ASLR phù hợp khi đang phát triển bot, nhưng là điều tối kỵ cho bản phát hành thực tế (production); bạn không thể mong đợi người dùng cuối tự đi tắt ASLR trên máy họ. Thay vào đó, bạn có thể viết một hàm để **tái định vị địa chỉ động (dynamically rebase addresses)** ngay tại thời điểm chạy (runtime). Nếu bạn sử dụng các địa chỉ tính theo XP-base, đoạn mã thực hiện rebase sẽ trông như sau:

```cpp
DWORD rebase(DWORD address, DWORD newBase) {
    DWORD diff = address - 0x400000;
    return diff + newBase;
}
```

Khi đã biết địa chỉ nền hiện tại của game (`newBase`), hàm này cho phép bạn về cơ bản là bỏ qua ASLR bằng cách tính lại `address`.

Tuy nhiên, để tìm được `newBase`, bạn cần sử dụng hàm `GetModuleHandle()`. Khi tham số truyền vào `GetModuleHandle()` là `NULL`, nó luôn trả về handle của tệp nhị phân chính (main binary `.exe`) trong tiến trình đó. Kiểu trả về của hàm là `HMODULE`, nhưng giá trị thực chất của nó chính là địa chỉ nơi tệp nhị phân được ánh xạ vào bộ nhớ. Đây chính là địa chỉ nền, vì vậy bạn có thể ép kiểu trực tiếp nó sang `DWORD` để thu được `newBase`. Tuy nhiên, vì bạn đang tìm địa chỉ nền nằm trong một **tiến trình khác**, bạn cần có cách để thực thi hàm này trong ngữ cảnh (context) của chính tiến trình đó.

Để làm điều này, hãy gọi `GetModuleHandle()` thông qua hàm API `CreateRemoteThread()`, hàm dùng để tạo luồng mới và thực thi mã bên trong một tiến trình từ xa (remote process). Nguyên mẫu của nó được trình bày trong **Listing 6-8**.

```cpp
HANDLE CreateRemoteThread(
    HANDLE Process,
    LPSECURITY_ATTRIBUTES ThreadAttributes,
    DWORD StackSize,
    LPTHREAD_START_ROUTINE StartAddress,
    LPVOID Param,
    DWORD CreationFlags,
    LPDWORD ThreadId
);
```
*Listing 6-8: Hàm dùng để khởi tạo một luồng (thread) trong tiến trình khác*

*(Lưu ý trên SDK 64-bit: kiểu của `StackSize` là `SIZE_T`).*

Luồng được tạo ra sẽ bắt đầu thực thi tại `StartAddress`, coi nó như một hàm nhận một tham số duy nhất với `Param` làm đầu vào, và gán giá trị trả về của hàm đó làm **mã thoát của luồng (thread exit code)**. Điều này cực kỳ lý tưởng, vì luồng có thể được khởi chạy với `StartAddress` trỏ tới địa chỉ của `GetModuleHandle()` và `Param` được đặt là `NULL`. Sau đó, bạn có thể dùng hàm API `WaitForSingleObject()` để chờ cho đến khi luồng thực thi xong và lấy địa chỉ nền trả về bằng hàm API `GetExitCodeThread()`.

Khi kết nối tất cả các bước đó lại với nhau, đoạn mã để lấy `newBase` từ một bot chạy bên ngoài sẽ trông như **Listing 6-9**.

```cpp
DWORD newBase;
// get the address of kernel32.dll
HMODULE k32 = GetModuleHandle("kernel32.dll");
// get the address of GetModuleHandle()
LPVOID funcAdr = GetProcAddress(k32, "GetModuleHandleA");
if (!funcAdr)
    funcAdr = GetProcAddress(k32, "GetModuleHandleW");
// create the thread
HANDLE thread =
    CreateRemoteThread(process, NULL, NULL,
        (LPTHREAD_START_ROUTINE)funcAdr,
        NULL, NULL, NULL);

// let the thread finish
WaitForSingleObject(thread, INFINITE);
// get the exit code
GetExitCodeThread(thread, &newBase);
// clean up the thread handle
CloseHandle(thread);
```
*Listing 6-9: Tìm địa chỉ nền của game bằng các hàm API*

Hàm `GetModuleHandle()` là một phần của thư viện `kernel32.dll` — thư viện vốn có cùng địa chỉ nền trong mọi tiến trình, nên trước tiên đoạn mã này lấy địa chỉ của `kernel32.dll`. Vì địa chỉ nền của `kernel32.dll` giống nhau ở mọi tiến trình, địa chỉ của hàm `GetModuleHandle()` trong tiến trình game cũng sẽ giống hệt như trong tiến trình bot bên ngoài. Khi đã có địa chỉ nền của `kernel32.dll`, đoạn mã dễ dàng tìm ra địa chỉ của `GetModuleHandle()` bằng hàm API `GetProcAddress()`. Từ đó, nó gọi hàm `CreateRemoteThread()` từ **Listing 6-8**, đợi luồng hoàn thành công việc và lấy mã thoát (exit code) để thu về `newBase`.

**Giải thích từng hàm Win32 API trong Listing 6-8 & Listing 6-9:**
- `GetModuleHandle(lpModuleName)`: Trả về `HMODULE` (chính là địa chỉ nền trong bộ nhớ ảo) của một module đã được nạp sẵn vào tiến trình gọi hàm; nếu truyền `NULL`, hàm trả về base address của tệp `.exe` chính.
- `GetProcAddress(hModule, lpProcName)`: Tra cứu bảng Export Address Table (EAT) của module `hModule` để lấy địa chỉ hàm được xuất khẩu theo tên (ở đây là `"GetModuleHandleA"` hoặc `"GetModuleHandleW"`).
- `CreateRemoteThread(hProcess, lpThreadAttributes, dwStackSize, lpStartAddress, lpParameter, dwCreationFlags, lpThreadId)`: Yêu cầu nhân Windows tạo một luồng mới chạy trong không gian địa chỉ ảo của `hProcess` (yêu cầu handle có quyền `PROCESS_CREATE_THREAD | PROCESS_VM_OPERATION | PROCESS_VM_WRITE | PROCESS_VM_READ` hoặc tối thiểu `PROCESS_CREATE_THREAD | PROCESS_QUERY_INFORMATION | PROCESS_VM_OPERATION | PROCESS_VM_WRITE | PROCESS_VM_READ` trên một số bản Windows). Luồng mới có chữ ký `DWORD WINAPI ThreadProc(LPVOID lpParameter)` — tình cờ khớp hoàn toàn với quy ước gọi `__stdcall` 1 tham số của `GetModuleHandleA(LPCSTR)` trên x86!
- `WaitForSingleObject(hHandle, dwMilliseconds)`: Chờ đối tượng đồng bộ (ở đây là `thread`) chuyển sang trạng thái signaled (khi luồng kết thúc). Tham số `INFINITE` chờ vô thời hạn cho tới khi luồng chạy xong.
- `GetExitCodeThread(hThread, lpExitCode)`: Lấy giá trị trả về 32-bit (`DWORD`) mà hàm điểm vào của luồng đã trả về thông qua `ExitThread` và lưu vào `*lpExitCode`.

:::concept Giải nghĩa Kỹ thuật: Cơ chế ASLR & Bảng Relocation (.reloc) của Định dạng PE
Để một tệp thực thi `.exe` hay `.dll` có thể được nạp tại một địa chỉ nền ngẫu nhiên khác với `ImageBase` mặc định (`0x400000` cho `.exe` 32-bit, `0x140000000` cho `.exe` 64-bit), hệ điều hành và tệp nhị phân phải phối hợp thông qua cấu trúc định dạng PE:

1. **Cờ `IMAGE_DLLCHARACTERISTICS_DYNAMIC_BASE` (`0x0040`)**: Nằm trong trường `DllCharacteristics` của `IMAGE_OPTIONAL_HEADER`. Lệnh `editbin /DYNAMICBASE:NO` thực chất chỉ làm một việc là xóa bit `0x0040` này (và cập nhật lại PE Checksum) để trình nạp ảnh của Windows (Windows Image Loader) bỏ qua bước ngẫu nhiên hóa địa chỉ cho tệp `.exe` đó.
2. **RVA vs VA (Relative Virtual Address vs Virtual Address)**: Mọi offset nội bộ trong định dạng PE được lưu dưới dạng **RVA** — khoảng cách tính từ đầu module (`newBase + RVA = VA`). Trong hàm `rebase()`, phép tính `address - 0x400000` chính là bước khôi phục lại **RVA**, sau đó cộng với `newBase` để ra địa chỉ ảo (**VA**) thực tế ở lần chạy hiện tại.
3. **Bảng Base Relocation (`.reloc`)**: Trong mã máy x86, nhiều lệnh (như tham chiếu biến toàn cục `mov eax, [0x00451234]`) chứa trực tiếp địa chỉ tuyệt đối 32-bit được biên dịch cứng giả định `ImageBase = 0x400000`. Khi Windows nạp tệp PE vào một địa chỉ nền mới (ví dụ `0x00E10000`), độ lệch là $\Delta = \text{0x00E10000} - \text{0x00400000} = \text{0x00A10000}$. Windows Loader sẽ duyệt qua bảng **Base Relocation Table** (Data Directory thứ 5, thường nằm ở section `.reloc`) — danh sách mọi vị trí trong code/data có chứa địa chỉ tuyệt đối — và cộng thêm $\Delta$ vào từng vị trí đó trước khi cho chương trình chạy. (Trên x64, trình biên dịch ưu tiên dùng định địa chỉ tương đối theo con trỏ lệnh `RIP-relative addressing` nên bảng `.reloc` nhỏ hơn nhiều).
:::

:::modern2026 Đánh giá Listing 6-8 / 6-9 & Tắt ASLR trên Hệ thống 2026 (x64 HEASLR & Anti-Cheat) | status=obsolete
Trong phát triển công cụ và bảo mật Windows năm 2026, cả hai kỹ thuật xử lý ASLR trong Chương 6 (**tắt ASLR bằng `editbin`** và **tạo Remote Thread gọi `GetModuleHandle` ở Listing 6-9**) đều đã lỗi thời hoặc hỏng hoàn toàn trên game hiện đại:

1. **Tại sao tắt ASLR bằng `editbin /DYNAMICBASE:NO` không còn dùng được**:
   - Việc sửa cờ `IMAGE_DLLCHARACTERISTICS_DYNAMIC_BASE` trực tiếp ghi đè lên tệp nhị phân `.exe` trên đĩa. Thao tác này **làm hỏng chữ ký số (Authenticode Digital Signature)** của nhà phát hành game ngay lập tức.
   - Mọi tựa game online và Anti-Cheat hiện đại đều kiểm tra chữ ký số hoặc đối chiếu mã băm SHA-256 của tệp `.exe` trước khi khởi động hoặc kết nối máy chủ, khiến game từ chối chạy hoặc khóa tài khoản ngay lập tức. Hơn nữa, ngay cả khi tắt cờ này trên `.exe`, các DLL hệ thống và DLL của game vẫn bị ASLR, và nhân Windows có thể ép bật ASLR bắt buộc qua chính sách **Exploit Protection (Mandatory ASLR)**.
2. **Tại sao Listing 6-9 (`CreateRemoteThread` + `GetExitCodeThread`) HỎNG trên game 64-bit (x64) và High-Entropy ASLR**:
   - **High-Entropy 64-bit ASLR (HEASLR / `/HIGHENTROPYVA`)**: Các tệp thực thi 64-bit hiện đại dùng không gian địa chỉ 48-bit / 64-bit (ví dụ địa chỉ nền như `0x7FF6` `A1B20000` — vượt xa ngưỡng 32-bit `0xFFFFFFFF`).
   - **Cắt cụt địa chỉ (Address Truncation)**: Hàm `GetExitCodeThread(thread, &newBase)` chỉ trả về một giá trị `DWORD` **32-bit**! Trên game 64-bit, `GetModuleHandleW(NULL)` trả về một con trỏ `HMODULE` 64-bit, nhưng giá trị thoát của luồng sẽ bị cắt cụt mất 32 bit cao, trả về một `newBase` hoàn toàn sai lệch.
   - **Lệch địa chỉ `kernel32.dll` giữa x86 và x64**: Nếu bot của bạn là 32-bit (WOW64) còn game là 64-bit (hoặc ngược lại), địa chỉ `kernel32.dll` trong hai tiến trình là khác nhau hoàn toàn, khiến `CreateRemoteThread` nhảy vào địa chỉ không hợp lệ và làm crash game ngay lập tức.
3. **Phương pháp chuẩn xác và an toàn hơn để lấy Module Base Address**:
   - Nếu không bị Anti-Cheat chặn handle, cách chính thống, không cần tiêm luồng từ xa (không gây kích hoạt `PsSetCreateThreadNotifyRoutine` của nhân/EDR/Anti-Cheat) là dùng `CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, pid)` kết hợp `Module32First()` / `Module32Next()` (đọc trường `modBaseAddr` kiểu `BYTE*` đủ 64-bit trong `MODULEENTRY32`), hoặc gọi `EnumProcessModulesEx()` (`<psapi.h>`) với cờ `LIST_MODULES_ALL` khi đã có quyền `PROCESS_QUERY_INFORMATION | PROCESS_VM_READ`.
   - Trong bối cảnh bị Kernel Anti-Cheat chặn toàn bộ handle User-mode, `CreateRemoteThread()` cũng bị chặn từ `ObRegisterCallbacks` (tước quyền `PROCESS_CREATE_THREAD`) và bị giám sát chặt chẽ bởi `PsSetCreateThreadNotifyRoutine`.
:::

---

## Lời kết

Bây giờ khi bạn đã thấy cách thao túng bộ nhớ từ chính mã nguồn của mình, tôi sẽ hướng dẫn bạn cách áp dụng các kỹ năng từ Phần I và Phần II vào thực tế các tựa game. Những kỹ năng này đóng vai trò tối quan trọng đối với các khái niệm bạn sẽ khám phá trong các chương sắp tới, vì vậy hãy đảm bảo bạn đã nắm vững những gì đang diễn ra bên dưới. Nếu gặp khó khăn, hãy thử nghiệm với mã nguồn ví dụ trong khi ôn lại các khái niệm, vì nó cung cấp một môi trường thử nghiệm (sandbox) an toàn để kiểm tra và tinh chỉnh cách các phương pháp trong chương này và các chương trước hoạt động.

Cách mà **Listing 6-9** "đánh lừa" game thực thi hàm `GetModuleHandle()` thực chất là một dạng **tiêm mã (code injection)**. Nhưng đó mới chỉ là một cái nhìn thoáng qua về những gì tiêm mã có thể làm được. Nếu bạn háo hức muốn tìm hiểu sâu hơn về kỹ thuật này, hãy bước sang **Chương 7**, nơi khám phá chủ đề này một cách chi tiết.
