# Chương 7: Tiêm Mã (Code Injection)

Hãy thử tưởng tượng bạn có thể bước thẳng vào văn phòng của một hãng phát triển game, ngồi xuống bàn làm việc và bắt đầu viết thêm mã nguồn vào chính game client của họ. Hãy tưởng tượng bạn có thể làm điều đó với bất kỳ tựa game nào bạn muốn, bất cứ khi nào bạn muốn và cho bất kỳ tính năng nào bạn nghĩ ra. Hầu như bất kỳ game thủ nào khi trò chuyện cùng bạn đều có những ý tưởng để cải thiện trò chơi, nhưng đối với họ, đó mãi chỉ là giấc mơ viển vông. Còn với bạn, bạn biết rằng ước mơ sinh ra là để hiện thực hóa; và giờ đây, khi đã nắm vững phần nào cách bộ nhớ vận hành, bạn đã sẵn sàng vứt bỏ mọi quy tắc thông thường sang một bên. Bằng kỹ thuật **tiêm mã (code injection)**, xét trên mọi phương diện thực tế, bạn có thể sở hữu quyền lực ngang ngửa với chính các nhà phát triển của tựa game đó.

Code injection là phương pháp ép buộc một tiến trình bất kỳ phải thực thi mã ngoại lai (foreign code) ngay bên trong không gian bộ nhớ (memory space) và ngữ cảnh thực thi (execution context) của chính nó. Tôi đã từng chạm nhẹ tới chủ đề này ở mục *"Vượt qua ASLR trong Môi trường Thực tế (Production)"* trong Chương 6, nơi tôi chỉ cho bạn cách vô hiệu hóa ASLR từ xa bằng `CreateRemoteThread()`, nhưng ví dụ đó mới chỉ là bề nổi của tảng băng chìm. Trong phần đầu tiên của chương này, bạn sẽ học cách tạo **hang mã lệnh (code cave)**, tiêm luồng mới (**thread injection**) và chiếm quyền điều khiển luồng (**thread hijacking**) để ép game thực thi những đoạn mã hợp ngữ nhỏ. Trong phần thứ hai, bạn sẽ học cách tiêm trực tiếp các tệp nhị phân ngoại lai (foreign binaries) vào game, buộc trò chơi phải chạy cả một chương trình hoàn chỉnh do chính bạn tạo ra.

---

## Tiêm Code Cave bằng Kỹ thuật Tiêm Luồng (Thread Injection)

Bước đầu tiên để tiêm mã vào một tiến trình khác là viết mã hợp ngữ (assembly) **độc lập vị trí (position-agnostic)** — thường được gọi là **shellcode** — dưới dạng một mảng byte (byte array). Bạn có thể ghi shellcode này vào tiến trình đích để tạo thành các **code cave**, đóng vai trò là điểm nhập (entry point) cho một luồng mới mà bạn muốn game thực thi. Một khi code cave đã được tạo xong trong bộ nhớ game, bạn có thể kích hoạt nó bằng kỹ thuật **thread injection** hoặc **thread hijacking**. Tôi sẽ trình bày ví dụ về thread injection ngay trong phần này, và minh họa thread hijacking ở phần *"Chiếm quyền Luồng Chính của Game để Thực thi Code Cave"* ngay sau đó.

Bạn có thể tìm thấy mã nguồn ví dụ cho chương này trong bộ tệp tài nguyên đi kèm sách tại thư mục `GameHackingExamples/Chapter7_CodeInjection`. Hãy mở tệp `main-codeInjection.cpp` để theo dõi song song khi tôi giải thích cách xây dựng một phiên bản rút gọn của hàm `injectCodeUsingThreadInjection()` trong tệp đó.

### Tạo Hang Mã lệnh Hợp ngữ (Assembly Code Cave)

Ở mục *"Vượt qua ASLR trong Môi trường Thực tế (Production)"* trong Chương 6, tôi đã dùng thread injection để gọi hàm `GetModuleHandle()` thông qua `CreateRemoteThread()` nhằm lấy handle của tiến trình. Trong trường hợp đó, bản thân hàm `GetModuleHandle()` đóng vai trò như một code cave; nó đã có sẵn cấu trúc mã phù hợp để làm điểm nhập cho một luồng mới. Tuy nhiên, việc tiêm luồng không phải lúc nào cũng đơn giản như vậy.

Chẳng hạn, giả sử bạn muốn bot bên ngoài của mình gọi từ xa một hàm nằm bên trong game, và hàm đó có nguyên mẫu (prototype) như sau:

```cpp
DWORD __cdecl someFunction(int times, const char* string);
```

Có một vài yếu tố khiến việc gọi hàm này từ xa trở nên phức tạp. Thứ nhất, nó nhận vào **hai tham số**, đồng nghĩa với việc bạn cần xây dựng một code cave vừa thiết lập ngăn xếp (stack) vừa thực hiện lời gọi hàm đúng chuẩn. Hàm `CreateRemoteThread()` cho phép bạn truyền **một đối số** vào code cave, và bạn có thể truy xuất đối số đó thông qua vị trí tương đối với thanh ghi `ESP`, nhưng đối số còn lại vẫn cần phải được nhúng cứng (hardcode) trực tiếp vào code cave. Việc nhúng cứng tham số thứ nhất, `times`, là cách dễ dàng nhất. Ngoài ra, bạn cũng phải đảm bảo code cave tự dọn dẹp ngăn xếp đúng cách sau khi gọi (vì `someFunction` dùng quy ước gọi `__cdecl`, bên gọi phải tự dọn stack).

:::note Ghi chú từ tác giả
Hãy nhớ lại rằng khi vượt qua ASLR ở Chương 6, tôi đã dùng `CreateRemoteThread()` để khởi tạo các luồng mới bằng cách thực thi một đoạn mã tùy ý tại một địa chỉ xác định và truyền cho đoạn mã đó một tham số duy nhất. Đó là lý do các ví dụ dưới đây có thể truyền một tham số thông qua ngăn xếp (stack).
:::

Cuối cùng, code cave dùng để tiêm lời gọi hàm `someFunction` vào tiến trình game đang chạy sẽ trông giống như đoạn mã giả (pseudocode) dưới đây:

```nasm
PUSH DWORD PTR:[ESP+0x4] // lấy đối số thứ hai từ stack
PUSH times
CALL someFunction
ADD ESP, 0x8
RETN
```

Code cave này gần như đã hoàn hảo, nhưng nó vẫn có thể được làm cho bớt rườm rà hơn. Lệnh `CALL` kỳ vọng một trong hai loại toán hạng (operand): một là thanh ghi chứa **địa chỉ tuyệt đối (absolute address)** của hàm, hai là một số nguyên tức thời (immediate integer) chứa **khoảng lệch (offset)** tới hàm, tính tương đối so với địa chỉ trả về (return address). Nếu dùng offset tương đối, bạn sẽ phải thực hiện hàng loạt phép tính toán bù trừ địa chỉ theo vị trí của code cave, việc này rất dễ nhầm lẫn và tốn công.

Để giữ cho code cave hoàn toàn độc lập với vị trí trong bộ nhớ (position-agnostic), hãy sửa nó để dùng thanh ghi thay thế, như trong **Listing 7-1**.

```nasm
PUSH DWORD PTR:[ESP+0x4] // lấy đối số thứ hai từ stack
PUSH times
MOV EAX, someFunction
CALL EAX
ADD ESP, 0x8
RETN
```
*Listing 7-1: Một code cave dùng để gọi `someFunction`*

Vì bên gọi (caller) biết chắc rằng hàm được gọi sẽ ghi đè giá trị trả về của nó vào thanh ghi `EAX`, nên bên gọi luôn đảm bảo `EAX` không chứa bất kỳ dữ liệu quan trọng nào trước khi gọi hàm. Nắm được quy ước này, bạn có thể yên tâm sử dụng `EAX` để lưu giữ địa chỉ tuyệt đối của `someFunction`.

**Giải thích từng lệnh trong Listing 7-1:**
1. `PUSH DWORD PTR:[ESP+0x4]`: Khi `CreateRemoteThread()` bắt đầu thực thi code cave như một `LPTHREAD_START_ROUTINE`, đỉnh stack `[ESP]` chứa địa chỉ trả về (return address), còn `[ESP+0x4]` chứa tham số `LPVOID lpParameter` (ở đây là con trỏ chuỗi `string`). Lệnh này đọc con trỏ chuỗi đó và đẩy lên đỉnh stack để làm tham số thứ hai của `someFunction` (theo quy ước `__cdecl`, tham số được đẩy từ phải sang trái).
2. `PUSH times`: Đẩy tham số thứ nhất (`int times`) lên đỉnh stack. Lúc này `[ESP]` là `times`, `[ESP+0x4]` là `string`.
3. `MOV EAX, someFunction`: Nạp địa chỉ ảo tuyệt đối 32-bit của `someFunction` vào thanh ghi `EAX`.
4. `CALL EAX`: Đẩy địa chỉ lệnh kế tiếp (`ADD ESP, 0x8`) lên stack làm địa chỉ trả về và nhảy vào thực thi `someFunction`.
5. `ADD ESP, 0x8`: Vì `someFunction` sử dụng quy ước gọi `__cdecl`, hàm được gọi không tự dọn stack; bên gọi phải cộng `ESP` thêm `8` byte (`2 tham số × 4 byte`) để khôi phục đỉnh stack về đúng vị trí chứa địa chỉ trả về ban đầu của luồng.
6. `RETN`: Rút địa chỉ trả về ban đầu của luồng ra khỏi stack và kết thúc hàm điểm vào của luồng (trả quyền điều khiển về hàm khởi tạo luồng của hệ thống để kết thúc luồng sạch sẽ).

### Biên dịch Hợp ngữ sang Shellcode (Translating the Assembly to Shellcode)

Vì các code cave cần được ghi trực tiếp vào bộ nhớ của một tiến trình khác, chúng không thể được viết thẳng dưới dạng văn bản hợp ngữ (assembly). Thay vào đó, bạn phải ghi chúng dưới dạng từng byte mã máy (byte by byte). Không có một công thức cố định nào để tự nhớ xem chuỗi byte nào tương ứng với lệnh hợp ngữ nào, nhưng có một vài mẹo thực tế rất hiệu quả. Cách yêu thích của cá nhân tôi là biên dịch một ứng dụng C++ trống có nhúng đoạn mã hợp ngữ vào một hàm rồi dùng OllyDbg để soi các byte mã máy của hàm đó. Một cách khác là mở OllyDbg gắn vào bất kỳ tiến trình nào rồi rà soát vùng disassembly cho tới khi bắt gặp đúng các opcode bạn cần. Phương pháp này thực sự rất tốt, vì các code cave của bạn nên được viết càng đơn giản càng tốt, nghĩa là mọi lệnh bên trong đều thuộc nhóm cực kỳ phổ biến. Bạn cũng có thể tìm các bảng tra cứu opcode hợp ngữ trên mạng, nhưng tôi thấy chúng khá khó đọc; hai cách vừa nêu nhìn chung dễ áp dụng hơn nhiều.

Một khi đã biết chính xác các byte mình cần, bạn có thể dùng C++ để tạo ra mảng shellcode tương ứng một cách dễ dàng. **Listing 7-2** trình bày bộ khung shellcode (shellcode skeleton) hoàn chỉnh cho đoạn hợp ngữ ở **Listing 7-1**.

```cpp
BYTE codeCave[20] = {
    0xFF, 0x74, 0x24, 0x04,       // PUSH DWORD PTR:[ESP+0x4]
    0x68, 0x00, 0x00, 0x00, 0x00, // PUSH 0
    0xB8, 0x00, 0x00, 0x00, 0x00, // MOV EAX, 0x0
    0xFF, 0xD0,                   // CALL EAX
    0x83, 0xC4, 0x08,             // ADD ESP, 0x08
    0xC3                          // RETN
};
```
*Listing 7-2: Bộ khung shellcode (Shellcode skeleton)*

Ví dụ này tạo ra một mảng `BYTE` chứa đúng 20 byte mã máy cần thiết cho shellcode. Tuy nhiên, giá trị của đối số `times` cần được truyền động, và không thể biết trước địa chỉ của `someFunction` tại thời điểm biên dịch (compile time) — đó là lý do shellcode này được viết dưới dạng một **bộ khung (skeleton)**. Hai cụm 4 byte `0x00` liên tiếp chính là các ô giữ chỗ (placeholder) cho `times` và địa chỉ của `someFunction`; bạn có thể chèn giá trị thực tế vào code cave tại thời điểm chạy (runtime) bằng cách gọi hàm `memcpy()`, như đoạn mã trong **Listing 7-3**.

```cpp
memcpy(&codeCave[5], &times, 4);
memcpy(&codeCave[10], &addressOfSomeFunc, 4);
```
*Listing 7-3: Chèn giá trị `times` và địa chỉ của `someFunction` vào code cave*

Cả `times` và địa chỉ của `someFunction` đều chiếm 4 byte (hãy nhớ rằng `times` là kiểu `int` và các địa chỉ bộ nhớ trên kiến trúc 32-bit cũng có kích thước 32-bit), và chúng lần lượt nằm tại các vị trí `codeCave[5..8]` và `codeCave[10..13]`. Hai lời gọi `memcpy()` sẽ sao chép trực tiếp các byte dữ liệu này (theo thứ tự little-endian trên x86) để lấp đầy hai khoảng trống trong mảng `codeCave`.

### Ghi Code Cave vào Bộ nhớ (Writing the Code Cave to Memory)

Khi đã hoàn thiện bộ shellcode, bạn có thể đặt nó vào bên trong không gian bộ nhớ của tiến trình đích bằng `VirtualAllocEx()` và `WriteProcessMemory()`. **Listing 7-4** minh họa một cách thực hiện việc này.

```cpp
int stringlen = strlen(string) + 1; // +1 để tính cả ký tự kết thúc chuỗi null
int cavelen = sizeof(codeCave);
/* [1] */ int fulllen = stringlen + cavelen;
auto remoteString = // cấp phát vùng nhớ với quyền EXECUTE
/* [2] */     VirtualAllocEx(process, 0, fulllen, MEM_COMMIT, PAGE_EXECUTE);
auto remoteCave = // ghi nhớ vị trí mà code cave sẽ được đặt vào
/* [3] */     (LPVOID)((DWORD)remoteString + stringlen);
// ghi chuỗi ký tự vào trước
/* [4] */ WriteProcessMemory(process, remoteString, string, stringlen, NULL);
// ghi code cave vào ngay sau chuỗi
/* [5] */ WriteProcessMemory(process, remoteCave, codeCave, cavelen, NULL);
```
*Listing 7-4: Ghi shellcode hoàn chỉnh vào vùng nhớ của code cave*

**Giải thích từng bước trong Listing 7-4:**
1. Đầu tiên, đoạn mã tính toán chính xác tổng số byte bộ nhớ cần thiết để chứa cả đối số chuỗi lẫn code cave trong bộ nhớ game, rồi lưu tổng đó vào `fulllen` (`[1]`).
2. Tiếp theo, nó gọi hàm API `VirtualAllocEx()` để cấp phát `fulllen` byte bên trong `process` với quyền bảo vệ `PAGE_EXECUTE` (`[2]`) — bạn luôn có thể truyền `0` cho tham số thứ hai (`lpAddress` để hệ điều hành tự chọn địa chỉ trống) và `MEM_COMMIT` cho tham số thứ tư (`flAllocationType`) — rồi lưu địa chỉ vùng nhớ vừa cấp phát vào `remoteString`. *(Lưu ý kỹ thuật: Trên thực tế, để tối ưu và tương thích hoàn toàn, thông thường người ta truyền `MEM_COMMIT | MEM_RESERVE` và `PAGE_EXECUTE_READWRITE`; dù `WriteProcessMemory` trên Windows có cơ chế tự ghi đè quyền bảo vệ tạm thời từ kernel để ghi được vào trang `PAGE_EXECUTE`, việc dùng `MEM_COMMIT` đơn lẻ khi `lpAddress = NULL` thực chất được Windows tự hiểu ngầm thành `MEM_COMMIT | MEM_RESERVE`).*
3. Đoạn mã cộng thêm `stringlen` byte vào `remoteString` và lưu kết quả vào `remoteCave` (`[3]`), vì shellcode sẽ được ghi nối tiếp ngay phía sau vùng đệm chứa chuỗi đối số.
4. Cuối cùng, nó sử dụng `WriteProcessMemory()` hai lần để nạp chuỗi `string` (`[4]`) và các byte hợp ngữ trong `codeCave` (`[5]`) vào vùng nhớ vừa cấp phát.

**Bảng 7-1** minh họa kết xuất bộ nhớ (memory dump) của code cave này trông sẽ như thế nào nếu giả sử vùng nhớ được cấp phát tại `0x030000`, `someFunction` nằm tại `0xDEADBEEF`, `times` được đặt bằng `5`, và `string` trỏ tới văn bản `"injected!\n"`.

| Địa chỉ (Address) | Biểu diễn mã nguồn (Code representation) | Dữ liệu thô (Raw data) | Ý nghĩa dữ liệu (Data meaning) |
| :--- | :--- | :--- | :--- |
| `0x030000` | `remoteString[0-4]` | `0x69 0x6E 0x6A 0x65 0x63` | `injec` |
| `0x030005` | `remoteString[5-9]` | `0x74 0x65 0x64 0x0A 0x00` | `ted!\n\0` *(trong bảng gốc in là `ted!\0` ứng với `0x0A` là `\n`)* |
| `0x03000A` | `remoteCave[0-3]` | `0xFF 0x74 0x24 0x04` | `PUSH DWORD PTR[ESP+0x4]` |
| `0x03000E` | `remoteCave[4-8]` | `0x68 0x05 0x00 0x00 0x00` | `PUSH 0x05` |
| `0x030013` | `remoteCave[9-13]` | `0xB8 0xEF 0xBE 0xAD 0xDE` | `MOV EAX, 0xDEADBEEF` |
| `0x030018` | `remoteCave[14-15]` | `0xFF 0xD0` | `CALL EAX` |
| `0x03001A` | `remoteCave[16-18]` | `0x83 0xC4 0x08` | `ADD ESP, 0x08` |
| `0x03001D` | `remoteCave[19]` | `0xC3` | `RETN` |

*Table 7-1 (Bảng 7-1): Kết xuất Bộ nhớ Code Cave (Code Cave Memory Dump)*

Cột **Địa chỉ** cho biết từng thành phần của hang mã lệnh nằm ở đâu trong bộ nhớ; cột **Biểu diễn mã nguồn** chỉ ra các chỉ số mảng của `remoteString` và `remoteCave` tương ứng với các byte ở cột **Dữ liệu thô**; và cột **Ý nghĩa dữ liệu** diễn giải các byte đó thành dạng đọc hiểu được cho con người. Bạn có thể thấy chuỗi `injected!` bắt đầu tại `0x030000`, giá trị của `times` (`0x00000005` theo thứ tự little-endian) nằm tại `0x03000E` (tức byte tham số của lệnh `PUSH` tại `0x03000F..0x030012`), và địa chỉ của `someFunction` (`0xDEADBEEF` lưu ngược thành `EF BE AD DE`) nằm tại vùng `0x030014..0x030017`.

### Sử dụng Tiêm Luồng để Thực thi Code Cave (Using Thread Injection to Execute the Code Cave)

Một khi code cave hoàn chỉnh đã được ghi vào bộ nhớ, việc duy nhất còn lại là kích hoạt cho nó chạy. Trong ví dụ này, bạn có thể thực thi code cave bằng đoạn mã sau:

```cpp
HANDLE thread = CreateRemoteThread(process, NULL, NULL,
                    (LPTHREAD_START_ROUTINE)remoteCave,
                    remoteString, NULL, NULL);
WaitForSingleObject(thread, INFINITE);
CloseHandle(thread);
VirtualFreeEx(process, remoteString, fulllen, MEM_RELEASE);
```

*(Lưu ý hiệu đính nhỏ theo tài liệu Microsoft Win32 API: Khi giải phóng vùng nhớ bằng cờ `MEM_RELEASE`, tham số `dwSize` bắt buộc phải truyền là `0` thay vì `fulllen`, nếu không `VirtualFreeEx()` sẽ trả về lỗi `ERROR_INVALID_PARAMETER` và không giải phóng bộ nhớ!)*

Các lời gọi `CreateRemoteThread()`, `WaitForSingleObject()`, và `CloseHandle()` phối hợp với nhau để tiêm và thực thi code cave, còn `VirtualFreeEx()` giúp xóa dấu vết của bot bằng cách giải phóng vùng nhớ đã được cấp phát trước đó trong **Listing 7-4**. Ở dạng tối giản nhất, toàn bộ quy trình thực thi một code cave được tiêm vào game chỉ có vậy. Tuy nhiên, trong thực tế lập trình, bạn luôn phải kiểm tra giá trị trả về sau khi gọi `VirtualAllocEx()`, `WriteProcessMemory()`, và `CreateRemoteThread()` để chắc chắn rằng mọi bước đều thành công.

Ví dụ, nếu `VirtualAllocEx()` trả về `0x00000000` (`NULL`), điều đó có nghĩa là việc cấp phát bộ nhớ đã thất bại. Nếu bạn không xử lý lỗi này, `WriteProcessMemory()` cũng sẽ thất bại theo, và `CreateRemoteThread()` sẽ bắt đầu thực thi luồng mới tại điểm nhập `0x00000000` — dẫn đến việc làm crash game ngay lập tức. Điều tương tự cũng xảy ra với giá trị trả về của `WriteProcessMemory()` và `CreateRemoteThread()`. Thông thường, các hàm API này chỉ thất bại khi handle của tiến trình đích được mở mà thiếu các cờ quyền truy cập (access flags) bắt buộc (như `PROCESS_VM_OPERATION`, `PROCESS_VM_WRITE`, `PROCESS_CREATE_THREAD`).

:::concept Giải nghĩa Kỹ thuật: Hang mã lệnh (Code Cave) & Shellcode Độc lập Vị trí
Trong kỹ thuật phân tích nhị phân và tiêm mã, hai khái niệm nền tảng quyết định sự ổn định của đoạn mã được tiêm vào tiến trình khác là **Code Cave** và **Position-Independent Code (PIC / Shellcode)**:

1. **Code Cave (Hang mã lệnh)**: Ban đầu, thuật ngữ *code cave* dùng để chỉ một vùng trống chứa toàn byte đệm (`0x00` hoặc `0xCC`/`INT 3`) có sẵn trong các section thực thi (như `.text`) của tệp PE do cơ chế căn chỉnh trang (section alignment). Ngày nay, khi dùng `VirtualAllocEx`, thuật ngữ này được mở rộng để chỉ **bất kỳ vùng nhớ có quyền thực thi (`PAGE_EXECUTE*`) nào được cấp phát hoặc tái sử dụng trong tiến trình đích nhằm chứa mã máy tiêm vào**.
2. **Tại sao phải Độc lập Vị trí (Position-Independent)?**: Khi gọi `VirtualAllocEx(process, NULL, ...)`, hệ điều hành cấp phát một địa chỉ ngẫu nhiên tùy theo không gian ảo còn trống của tiến trình đích tại thời điểm chạy. Bạn không thể biết địa chỉ này lúc biên dịch. Nếu mã hợp ngữ bên trong code cave sử dụng lệnh nhảy/gọi tương đối trực tiếp (ví dụ `CALL rel32` với offset cố định tới hàm mục tiêu, hoặc tham chiếu chuỗi bằng địa chỉ tĩnh tuyệt đối), code cave sẽ nhảy sai đích và gây lỗi `ACCESS_VIOLATION` ngay khi nạp ở một địa chỉ khác.
3. **Cách Shellcode giữ tính PIC**:
   - Đẩy dữ liệu (như chuỗi `remoteString`) vào vùng đệm riêng biệt ngay bên cạnh code cave và truyền địa chỉ của nó qua tham số luồng (`lpParameter` -> `[ESP+0x4]`) hoặc vá (patch) trực tiếp địa chỉ thực tế vào skeleton trước khi ghi.
   - Dùng thanh ghi làm bước đệm cho lời gọi gián tiếp (`MOV EAX, <địa chỉ tuyệt đối>; CALL EAX`) thay vì phải tính toán `rel32 = target_addr - (cave_addr + instr_offset + 5)`.
:::

:::concept Giải nghĩa Kỹ thuật: CreateRemoteThread & Luồng Thực thi Từ xa (`NtCreateThreadEx`)
Khi bạn gọi `CreateRemoteThread()` từ một tiến trình bên ngoài (injector), Windows thực hiện một chuỗi chuyển giao từ User-mode xuống Kernel-mode để khởi tạo một đơn vị thực thi độc lập bên trong tiến trình đích:

1. **Đường đi xuống Nhân (`CreateRemoteThread` → `NtCreateThreadEx`)**: Trên Windows hiện đại (từ Vista trở đi), `kernel32!CreateRemoteThread` gọi xuống `kernelbase!CreateRemoteThreadEx`, rồi đi qua hàm syscall `ntdll!NtCreateThreadEx` để chuyển sang Kernel-mode (`nt!NtCreateThreadEx`). Nhân hệ điều hành sẽ tạo một đối tượng `ETHREAD` mới gắn vào `EPROCESS` của tiến trình đích, cấp phát một **User-mode Stack** mới (mặc định thường là 1 MB dự trữ) và một cấu trúc **TEB (Thread Environment Block)** mới cho luồng đó.
2. **Chuẩn bị Ngăn xếp & Điểm Bắt đầu (`BaseThreadInitThunk`)**: Nhân không cho luồng nhảy thẳng vào `remoteCave` ngay từ lệnh đầu tiên. Thay vào đó, hệ điều hành khởi tạo ngữ cảnh ban đầu cho luồng trỏ vào `ntdll!RtlUserThreadStart` → `kernel32!BaseThreadInitThunk`. Hàm bọc của Windows này mới gọi tới `StartAddress` (`remoteCave`) với duy nhất 1 tham số (`lpParameter` = `remoteString`), và lấy giá trị trả về từ `EAX`/`RAX` của `remoteCave` để truyền cho `RtlExitUserThread()` khi code cave thực thi lệnh `RETN`.
3. **Quy ước gọi `__stdcall` 1 tham số trên x86**: Hàm chuẩn `DWORD WINAPI ThreadProc(LPVOID lpParameter)` trên x86 dùng quy ước `__stdcall`, nhận 1 tham số 4 byte tại `[ESP+0x4]` (sau địa chỉ trả về tại `[ESP]`). Đó là lý do các hàm Win32 API chỉ nhận 1 tham số 4 byte và dùng `__stdcall` (như `GetModuleHandleA`, `LoadLibraryW`) có thể được truyền thẳng làm `StartAddress` mà không cần bất kỳ lớp vỏ shellcode bọc ngoài nào!
4. **Dọn dẹp An toàn (`WaitForSingleObject` + `VirtualFreeEx`)**: Không bao giờ gọi `VirtualFreeEx(..., MEM_RELEASE)` trước khi luồng kết thúc (`WaitForSingleObject(thread, INFINITE)`). Nếu giải phóng vùng nhớ trong khi luồng từ xa vẫn đang chạy bên trong `remoteCave`, lệnh tiếp theo của luồng sẽ đọc phải trang nhớ đã thu hồi và làm sập tiến trình game ngay lập tức.
:::

---

## Chiếm quyền Luồng Chính của Game để Thực thi Code Cave (Thread Hijacking)

Trong một số trường hợp, các code cave được tiêm vào bắt buộc phải chạy **đồng bộ (in sync)** với luồng chính (main thread) của tiến trình game. Việc giải quyết bài toán này có thể rất hóc búa vì nó đòi hỏi bạn phải kiểm soát được các luồng đang tồn tại sẵn bên trong một tiến trình bên ngoài.

Bạn có thể thử tạm dừng (suspend) luồng chính cho đến khi code cave chạy xong (trên một luồng riêng), cách này có thể hoạt động nhưng sẽ cực kỳ chậm chạp. Chi phí xử lý (overhead) để chờ đợi một code cave thực thi xong rồi mới đánh thức lại luồng là rất nặng nề. Một giải pháp thay thế nhanh hơn nhiều là **ép chính luồng đó thực thi đoạn mã giúp bạn** — một kỹ thuật được gọi là **chiếm quyền luồng (thread hijacking)**.

:::note Ghi chú từ tác giả
Hãy mở tệp `main-codeInjection.cpp` trong bộ mã nguồn đi kèm sách để theo dõi song song quá trình xây dựng ví dụ thread hijacking dưới đây, vốn là phiên bản rút gọn của hàm `injectCodeUsingThreadHijacking()`.
:::

### Xây dựng Code Cave Hợp ngữ (Building the Assembly Code Cave)

Tương tự như kỹ thuật tiêm luồng, bước đầu tiên của thread hijacking là xác định rõ những gì bạn muốn code cave thực hiện. Tuy nhiên, lần này bạn không hề biết luồng mục tiêu đang thực thi dở lệnh gì vào đúng khoảnh khắc bạn chiếm quyền nó; do đó, bạn **bắt buộc phải lưu lại toàn bộ trạng thái (state) của luồng** khi code cave bắt đầu, và **khôi phục nguyên trạng** khi quá trình chiếm quyền kết thúc. Điều này có nghĩa là shellcode của bạn cần được bọc trong một bộ khung hợp ngữ bảo toàn ngữ cảnh như ở **Listing 7-5**.

```nasm
PUSHAD // đẩy tất cả thanh ghi đa dụng (general registers) lên stack
PUSHFD // đẩy thanh ghi cờ EFLAGS lên stack
// đặt shellcode thực thi công việc tại đây
POPFD  // lấy lại EFLAGS từ stack
POPAD  // lấy lại các thanh ghi đa dụng từ stack
// tiếp tục luồng ban đầu mà không làm thay đổi bất kỳ thanh ghi nào ở bước này
```
*Listing 7-5: Bộ khung (framework) cho code cave chiếm quyền luồng*

Nếu bạn muốn gọi lại chính hàm `someFunction` giống như ở phần thread injection trước đó, bạn có thể sử dụng shellcode tương tự như trong **Listing 7-2**. Điểm khác biệt duy nhất là lần này bạn không thể truyền tham số thứ hai từ bot thông qua stack của luồng mới tạo, vì bạn không hề sử dụng `CreateRemoteThread()`. Nhưng điều đó chẳng thành vấn đề; bạn chỉ cần đẩy (`PUSH`) tham số thứ hai lên stack theo đúng cách bạn đẩy tham số thứ nhất. Phần code cave chịu trách nhiệm thực thi hàm mục tiêu cần trông như **Listing 7-6**.

```nasm
PUSH string
PUSH times
MOV EAX, someFunction
CALL EAX
ADD ESP, 0x8
```
*Listing 7-6: Bộ khung hợp ngữ để gọi `someFunction`*

Tất cả những gì thay đổi ở đây so với **Listing 7-1** là ví dụ này `PUSH` trực tiếp địa chỉ `string` và **không có lệnh `RETN`** ở cuối khối gọi hàm. Bạn không gọi `RETN` tại đây vì bạn muốn luồng của game tiếp tục quay trở về làm công việc mà nó đang thực hiện dở trước khi bị bạn chiếm quyền (chứ không phải thoát luồng).

Để đưa luồng quay lại luồng thực thi bình thường, code cave cần nhảy về địa chỉ thanh ghi con trỏ lệnh `EIP` gốc của luồng đó **mà không được sử dụng bất kỳ thanh ghi nào** (vì `POPFD` và `POPAD` vừa khôi phục xong mọi thanh ghi của luồng gốc — nếu bạn đụng vào `EAX` hay bất kỳ thanh ghi nào lúc này để `JMP EAX`, giá trị gốc của thanh ghi đó sẽ bị hỏng). May mắn thay, bạn có thể gọi hàm `GetThreadContext()` để lấy giá trị `EIP` gốc rồi điền sẵn vào bộ khung shellcode ngay từ mã C++. Sau đó, ở cuối code cave, bạn đẩy địa chỉ đó lên stack rồi thực hiện một lệnh `RETN`, như minh họa trong **Listing 7-7**.

```nasm
PUSH originalEIP
RETN
```
*Listing 7-7: Nhảy gián tiếp về địa chỉ `EIP` gốc*

Lệnh `RETN` sẽ lấy giá trị đang nằm trên đỉnh stack và nhảy thẳng tới địa chỉ đó, nên việc gọi `RETN` ngay sau khi đẩy `originalEIP` lên stack sẽ hoàn thành nhiệm vụ chuyển hướng một cách hoàn hảo (và cũng tự động dọn sạch 4 byte vừa `PUSH`, trả `ESP` về đúng vị trí cũ!). Bạn nên dùng kỹ thuật này thay vì dùng lệnh nhảy `JMP`, bởi vì lệnh `JMP` tương đối đòi hỏi phải tính toán khoảng lệch địa chỉ (offset calculation) theo vị trí cấp phát của code cave, làm việc sinh shellcode trở nên phức tạp hơn. Khi ghép các đoạn mã từ **Listing 7-5** đến **Listing 7-7** lại với nhau, bạn sẽ thu được code cave hoàn chỉnh như sau:

```nasm
// lưu trạng thái (save state)
PUSHAD           // đẩy các thanh ghi đa dụng lên stack
PUSHFD           // đẩy EFLAGS lên stack

// thực thi công việc với shellcode (do work with shellcode)
PUSH string
PUSH times
MOV EAX, someFunction
CALL EAX
ADD ESP, 0x8

// khôi phục trạng thái (restore state)
POPFD            // khôi phục EFLAGS từ stack
POPAD            // khôi phục các thanh ghi đa dụng từ stack

// giải phóng quyền chiếm giữ: tiếp tục luồng mà không dùng thanh ghi
PUSH originalEIP
RETN
```

Tiếp theo, hãy làm theo hướng dẫn ở mục *"Biên dịch Hợp ngữ sang Shellcode"* để chuyển các lệnh trên thành mảng byte mã máy đại diện cho code cave của bạn.

### Tạo Bộ khung Shellcode và Cấp phát Bộ nhớ (Generating Skeleton Shellcode and Allocating Memory)

Áp dụng đúng phương pháp như trong **Listing 7-2**, bạn có thể tạo ra mảng shellcode hoàn chỉnh cho code cave chiếm quyền luồng như trình bày ở **Listing 7-8**.

```cpp
BYTE codeCave[31] = {
    0x60,                         // PUSHAD
    0x9C,                         // PUSHFD
    0x68, 0x00, 0x00, 0x00, 0x00, // PUSH 0 (placeholder cho remoteString)
    0x68, 0x00, 0x00, 0x00, 0x00, // PUSH 0 (placeholder cho times)
    0xB8, 0x00, 0x00, 0x00, 0x00, // MOV EAX, 0x0 (placeholder cho func)
    0xFF, 0xD0,                   // CALL EAX
    0x83, 0xC4, 0x08,             // ADD ESP, 0x08
    0x9D,                         // POPFD
    0x61,                         // POPAD
    0x68, 0x00, 0x00, 0x00, 0x00, // PUSH 0 (placeholder cho originalEIP)
    0xC3                          // RETN
};
// chúng ta sẽ cần thêm code ở trước bước này để lấy
// giá trị EIP của luồng đưa vào threadContext.Eip
memcpy(&codeCave[3], &remoteString, 4);
memcpy(&codeCave[8], &times, 4);
memcpy(&codeCave[13], &func, 4);
memcpy(&codeCave[25], &threadContext.Eip, 4);
```
*Listing 7-8: Tạo mảng shellcode cho kỹ thuật thread hijacking*

Giống như trong **Listing 7-3**, hàm `memcpy()` được dùng để điền các biến động vào trong bộ khung. Tuy nhiên, khác với **Listing 7-3**, ở đây có hai biến không thể sao chép ngay từ đầu: `times` và `func` đã biết trước, nhưng `remoteString` là kết quả trả về từ bước cấp phát bộ nhớ trên tiến trình đích, còn `threadContext.Eip` chỉ có thể biết được sau khi bạn đã đóng băng luồng chính. Ngoài ra, việc cấp phát bộ nhớ **trước khi** đóng băng luồng là hoàn toàn hợp lý, vì bạn không muốn luồng chính của game bị đóng băng lâu hơn mức cần thiết (đóng băng quá lâu có thể khiến game giật lag, mất kết nối máy chủ hoặc kích hoạt cơ chế watchdog). Đoạn mã cấp phát vùng nhớ trông như sau:

```cpp
int stringlen = strlen(string) + 1;
int cavelen = sizeof(codeCave);
int fulllen = stringlen + cavelen;
auto remoteString =
    VirtualAllocEx(process, 0, fulllen, MEM_COMMIT, PAGE_EXECUTE);
auto remoteCave =
    (LPVOID)((DWORD)remoteString + stringlen);
```

Đoạn mã cấp phát bộ nhớ này giống hệt như ở kỹ thuật thread injection, nên bạn có thể tái sử dụng trực tiếp mà không cần thay đổi gì.

### Tìm kiếm và Đóng băng Luồng Chính (Finding and Freezing the Main Thread)

Đoạn mã dùng để đóng băng luồng chính phức tạp hơn một chút. Đầu tiên, bạn cần lấy **định danh duy nhất của luồng (thread identifier — TID)**. Quy trình này gần giống hệt việc tìm PID, và bạn có thể thực hiện nó bằng `CreateToolhelp32Snapshot()`, `Thread32First()`, và `Thread32Next()` từ thư viện `<TlHelp32.h>`. Như đã thảo luận ở mục *"Lấy Process Identifier (PID) của Game"* trong Chương 6, các hàm này về bản chất dùng để duyệt qua một danh sách ảnh chụp nhanh hệ thống. Một tiến trình có thể có nhiều luồng, nhưng ví dụ dưới đây giả định rằng luồng đầu tiên được tiến trình game tạo ra chính là luồng chính cần chiếm quyền:

```cpp
DWORD GetProcessThreadID(HANDLE Process) {
    THREADENTRY32 entry;
    entry.dwSize = sizeof(THREADENTRY32);
    HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
    if (Thread32First(snapshot, &entry) == TRUE) {
        DWORD PID = GetProcessId(Process);
        while (Thread32Next(snapshot, &entry) == TRUE) {
            if (entry.th32OwnerProcessID == PID) {
                CloseHandle(snapshot);
                return entry.th32ThreadID;
            }
        }
    }
    CloseHandle(snapshot);
    return NULL;
}
```

*(Lưu ý kỹ thuật nhỏ: Tương tự lưu ý ở Chương 6, vòng lặp `while (Thread32Next(...))` trong code gốc bỏ qua phần tử đầu tiên lấy từ `Thread32First` — thường không sao vì luồng đầu tiên của snapshot hệ thống thuộc tiến trình System/Idle, nhưng dùng vòng lặp `do { ... } while (Thread32Next(...));` sẽ chặt chẽ hơn. Ngoài ra, không có gì đảm bảo tuyệt đối luồng đầu tiên trong danh sách snapshot luôn là luồng chính; cách chuẩn xác hơn là lấy `GetWindowThreadProcessId(gameWindow, NULL)` nếu game có cửa sổ).*

Đoạn mã trên đơn giản chỉ là duyệt qua danh sách toàn bộ luồng trên hệ thống và tìm luồng đầu tiên có trường `th32OwnerProcessID` khớp với PID của game. Sau đó nó trả về mã định danh luồng `th32ThreadID` từ mục snapshot đó. Khi đã có được ID của luồng, bạn lấy handle và đọc trạng thái thanh ghi hiện tại của luồng như sau:

```cpp
HANDLE thread = OpenThread(
    (THREAD_GET_CONTEXT | THREAD_SUSPEND_RESUME | THREAD_SET_CONTEXT),
    false, threadID);
SuspendThread(thread);
CONTEXT threadContext;
threadContext.ContextFlags = CONTEXT_CONTROL;
GetThreadContext(thread, &threadContext);
```

Đoạn mã này gọi `OpenThread()` để xin một thread handle với đúng 3 quyền cần thiết: đọc ngữ cảnh (`THREAD_GET_CONTEXT`), tạm dừng/tiếp tục (`THREAD_SUSPEND_RESUME`), và ghi lại ngữ cảnh (`THREAD_SET_CONTEXT`). Tiếp theo, nó đóng băng luồng bằng `SuspendThread()` và đọc giá trị các thanh ghi điều khiển (bao gồm `EIP`) thông qua `GetThreadContext()`. Sau bước này, các lệnh `memcpy()` trong **Listing 7-8** đã có đầy đủ mọi biến cần thiết để hoàn thiện mảng shellcode.

Khi shellcode đã được điền đầy đủ thông số, code cave được ghi vào vùng nhớ đã cấp phát theo đúng cách thức như ở **Listing 7-4**:

```cpp
WriteProcessMemory(process, remoteString, string, stringlen, NULL);
WriteProcessMemory(process, remoteCave, codeCave, cavelen, NULL);
```

Một khi code cave đã nằm gọn và sẵn sàng trong bộ nhớ đích, tất cả những gì bạn cần làm là sửa thanh ghi `EIP` của luồng đó trỏ sang địa chỉ của code cave và cho phép luồng chạy tiếp:

```cpp
threadContext.Eip = (DWORD)remoteCave;
threadContext.ContextFlags = CONTEXT_CONTROL;
SetThreadContext(thread, &threadContext);
ResumeThread(thread);
```

Đoạn mã này khiến luồng của game tiếp tục thực thi ngay tại địa chỉ của `remoteCave`. Nhờ cách thiết kế bảo toàn trạng thái của code cave, luồng mục tiêu hoàn toàn không hề hay biết rằng luồng chảy lệnh của nó vừa bị bẻ lái: code cave tự động lưu lại trạng thái gốc của luồng, thực thi payload, khôi phục lại toàn bộ trạng thái gốc rồi trả luồng về đúng câu lệnh kế tiếp như chưa có chuyện gì xảy ra.

Khi sử dụng bất kỳ hình thức tiêm mã nào, bạn cũng cần hiểu rõ **những dữ liệu nào mà code cave của mình chạm tới**. Ví dụ, nếu bạn viết một code cave gọi các hàm nội bộ của game để khởi tạo và gửi một gói tin mạng (network packet), bạn phải chắc chắn rằng mọi biến toàn cục (global variables) mà các hàm đó sử dụng (chẳng hạn như vùng đệm gói tin, con trỏ vị trí gói tin, v.v.) đều được khôi phục an toàn sau khi chạy xong — hoặc không xung đột dữ liệu. Bạn không bao giờ biết trước game đang làm gì vào đúng thời điểm code cave bị kích hoạt — hoàn toàn có khả năng luồng game lúc đó đang thực thi dở chính hàm mà bạn sắp gọi!

:::concept Giải nghĩa Kỹ thuật: Cơ chế Thread Hijacking (`SuspendThread`, `GetThreadContext`, `EIP`/`RIP`, `SetThreadContext`, `ResumeThread`)
Kỹ thuật **Thread Hijacking** không tạo luồng mới (tránh để lại dấu vết khởi tạo luồng mới qua `CreateRemoteThread`), mà "mượn tạm" chu kỳ CPU của một luồng sẵn có thông qua chuỗi thao tác lên đối tượng `KTHREAD`/`ETHREAD` trong nhân Windows:

1. **`SuspendThread(thread)`**: Nhân tăng bộ đếm tạm dừng (`SuspendCount`) của luồng đích và gửi một **APC (Asynchronous Procedure Call)** nội bộ để ngắt luồng khỏi lịch biểu CPU. Kể từ lúc này, luồng dừng hẳn tại một trạng thái đóng băng ổn định ở chế độ người dùng (hoặc chờ thoát khỏi syscall ở ranh giới nhân). Lưu ý: Không gọi `GetThreadContext()` trên luồng chưa bị suspend, vì ngữ cảnh thanh ghi của luồng đang chạy sẽ thay đổi liên tục và không hợp lệ.
2. **`GetThreadContext(thread, &ctx)`**: Với cờ `CONTEXT_CONTROL`, nhân sao chép các thanh ghi điều khiển đang được lưu trong Trap Frame của luồng (gồm `EIP`/`RIP`, `ESP`/`RSP`, `EBP`/`RBP`, `EFLAGS`, và thanh ghi phân đoạn `SegCs`, `SegSs`) vào cấu trúc `CONTEXT` của bạn. Lúc này `ctx.Eip` (trên x86) hoặc `ctx.Rip` (trên x64) chính là địa chỉ lệnh tiếp theo mà luồng đáng lẽ sẽ thực thi.
3. **Sửa `EIP`/`RIP` & `SetThreadContext(thread, &ctx)`**: Bạn ghi đè `ctx.Eip = (DWORD)remoteCave` (hoặc `ctx.Rip = (DWORD64)remoteCave`) rồi gọi `SetThreadContext()`. Nhân cập nhật lại Trap Frame của luồng đó.
4. **`ResumeThread(thread)`**: Nhân giảm `SuspendCount` về `0` và đưa luồng trở lại hàng đợi thực thi (Ready queue). Khi được CPU cấp phát lượt chạy (quantum), luồng không chạy lệnh cũ nữa mà bắt đầu chạy ngay tại `remoteCave`.
5. **Nguyên tắc Sống còn — Bảo toàn Ngữ cảnh & Stack**: Luồng bị chiếm quyền có thể đang giữ kết quả phép tính trong `ECX`, các cờ so sánh (`ZF`, `CF`) trong `EFLAGS` cho một lệnh `JE`/`JNE` kế tiếp, hoặc dữ liệu tạm ngay trên stack. Nếu shellcode làm sai lệch dù chỉ 1 bit cờ `EFLAGS` hoặc lệch 4 byte trên `ESP`, luồng game sẽ rẽ nhánh sai hoặc crash ngay khi `RETN` quay về `originalEIP`.
:::

:::modern2026 Lưu ý Kỹ thuật Chuyển đổi sang x64: Mất `PUSHAD`/`POPAD`, Shadow Space 32-byte & Căn chỉnh Stack 16-byte | status=obsolete
Toàn bộ mã hợp ngữ và shellcode trong Chương 7 (từ **Listing 7-1** đến **Listing 7-8**) được viết riêng cho kiến trúc **x86 (32-bit)**. Nếu bạn áp dụng nguyên xi các byte shellcode này sang game **x64 (64-bit)** — vốn là tiêu chuẩn mặc định của hầu hết mọi tựa game năm 2026 — tiến trình game sẽ crash ngay lập tức với ngoại lệ `STATUS_ILLEGAL_INSTRUCTION` (`0xC000001D`) hoặc `STATUS_ACCESS_VIOLATION`. Khi chuyển sang x64, bạn bắt buộc phải xử lý các thay đổi kiến trúc sau:

1. **Lệnh `PUSHAD` (`0x60`) và `POPAD` (`0x61`) KHÔNG CÒN TỒN TẠI trên x86-64**:
   - Tập lệnh x64 đã loại bỏ hoàn toàn các opcode `0x60` (`PUSHAD`) và `0x61` (`POPAD`)! (Thực tế `0x60`/`0x61` không còn hợp lệ trong Long Mode 64-bit). Tương tự, `PUSHFD`/`POPFD` phải đổi thành `PUSHFQ` (`0x9C`) và `POPFQ` (`0x9D`) để đẩy/lấy đủ thanh ghi cờ `RFLAGS` 64-bit.
   - Để lưu ngữ cảnh trong thread hijacking x64, bạn phải đẩy thủ công từng thanh ghi đa dụng 64-bit (`PUSH RAX`, `PUSH RCX`, `PUSH RDX`, `PUSH RBX`, `PUSH RBP`, `PUSH RSI`, `PUSH RDI`, `PUSH R8`..`PUSH R15`) và khôi phục theo thứ tự ngược lại (`POP R15`..`POP RAX`). Nếu hàm bạn gọi có thể làm hỏng các thanh ghi vector `XMM0`–`XMM5` (thanh ghi volatile theo ABI x64), bạn cũng cần lưu chúng trên stack (`SUB RSP, ...` + `MOVDQU`).
2. **Quy ước gọi Microsoft x64 Calling Convention (Fastcall thống nhất)**:
   - Trên x64 không còn `__cdecl` đẩy tham số qua stack cho các tham số đầu tiên. **4 tham số đầu tiên** bắt buộc phải truyền qua thanh ghi: `RCX` (tham số 1), `RDX` (tham số 2), `R8` (tham số 3), `R9` (tham số 4) — hoặc `XMM0`–`XMM3` nếu là số thực dấu phẩy động. Ví dụ gọi `someFunction(times, string)` trên x64 phải nạp `MOV ECX, times` và `MOV RDX, remoteString`.
3. **Bắt buộc có 32-byte Shadow Space (Home Space) & Căn chỉnh Stack 16-byte**:
   - Theo Microsoft x64 ABI, trước bất kỳ lệnh `CALL` nào, bên gọi (caller) **bắt buộc phải cấp phát tối thiểu 32 byte** (`SUB RSP, 0x20`) ngay trên stack để làm **Shadow Space** cho hàm được gọi (hàm đích có quyền tự do ghi 4 thanh ghi tham số `RCX..R9` vào 32 byte vùng trống này!).
   - Quan trọng hơn, ngay tại thời điểm thực thi lệnh `CALL` (trước khi `CALL` đẩy địa chỉ trả về 8 byte), thanh ghi `RSP` **bắt buộc phải chia hết cho 16** (`RSP % 16 == 0`). Nếu bỏ qua bước căn chỉnh stack 16-byte (ví dụ dùng `AND RSP, -16` trên một bản sao `RSP` được lưu trước đó hoặc tính chính xác số lượng `PUSH` chẵn/lẻ), các lệnh SSE như `MOVAPS` bên trong hàm game hoặc hàm Windows API sẽ nổ ngoại lệ `ACCESS_VIOLATION` ngay lập tức!
4. **Cấu trúc `CONTEXT` & Khôi phục `RIP` trên x64**:
   - Địa chỉ hàm và địa chỉ trả về có kích thước **8 byte (64-bit)**, do đó phải dùng `MOV RAX, <64-bit addr>; CALL RAX` (`48 B8 <8 bytes> FF D0`), và trường trong `CONTEXT` là `threadContext.Rip` (`DWORD64`). Để nhảy về `originalRIP` mà không làm hỏng thanh ghi khi kết thúc thread hijacking x64, có thể dùng `JMP QWORD PTR [RIP+0]` theo sau bởi 8 byte địa chỉ `originalRIP`, hoặc `SUB RSP, 8; MOV DWORD PTR [RSP], low32; MOV DWORD PTR [RSP+4], high32; RET` (vì x64 không có lệnh `PUSH imm64` trực tiếp).
:::

---

## Tiêm DLL để Nắm Toàn quyền Kiểm soát (Injecting DLLs for Full Control)

Các code cave rất mạnh mẽ (bạn có thể khiến game làm bất cứ điều gì bằng shellcode hợp ngữ), nhưng việc viết tay từng byte shellcode rõ ràng là không hề thực tế cho những logic phức tạp. Chẳng phải sẽ tiện lợi hơn nhiều nếu bạn có thể tiêm thẳng mã **C++** vào game hay sao? Điều đó hoàn toàn khả thi, nhưng quá trình thực hiện phức tạp hơn nhiều: mã nguồn phải được biên dịch thành hợp ngữ, đóng gói ở một định dạng độc lập vị trí, nhận biết được mọi thư viện phụ thuộc bên ngoài, ánh xạ trọn vẹn vào bộ nhớ và cuối cùng được kích hoạt tại một điểm nhập (entry point) nhất định.

May mắn thay, toàn bộ những công việc nặng nhọc này đều đã được Windows giải quyết sẵn cho bạn. Chỉ cần chuyển cấu hình một dự án C++ sang biên dịch thành thư viện động, bạn sẽ tạo ra được một tệp nhị phân tự chứa (self-contained), độc lập vị trí gọi là **thư viện liên kết động — dynamic link library (DLL)**. Sau đó, bạn có thể kết hợp kỹ thuật thread injection hoặc thread hijacking cùng với hàm API `LoadLibrary()` để ánh xạ tệp DLL của mình trực tiếp vào bộ nhớ của game.

Hãy mở tệp `main-codeInjection.cpp` trong thư mục `GameHackingExamples/Chapter7_CodeInjection` và tệp `dllmain.cpp` trong thư mục `GameHackingExamples/Chapter7_CodeInjection_DLL` để theo dõi song song với mã nguồn ví dụ khi đọc phần này. Trong `main-codeInjection.cpp`, hãy xem cụ thể hàm `LoadDLL()`.

### Đánh lừa Tiến trình Nạp DLL của Bạn (Tricking a Process into Loading Your DLL)

Bằng một code cave tối giản, bạn có thể đánh lừa một tiến trình từ xa gọi hàm `LoadLibrary()` nhắm vào tệp DLL của bạn, qua đó nạp mã ngoại lai vào ngay trong không gian bộ nhớ của nó. Vì `LoadLibrary()` chỉ nhận **một tham số duy nhất** (đường dẫn tới tệp DLL), bạn có thể tạo một "code cave" (dùng chính thân hàm `LoadLibraryW` làm điểm nhập luồng) như sau:

```cpp
// ghi đường dẫn tệp dll vào bộ nhớ tiến trình đích
wchar_t* dllName = "c:\\something.dll";
int namelen = wcslen(dllName) + 1;
LPVOID remoteString =
    VirtualAllocEx(process, NULL, namelen * 2, MEM_COMMIT, PAGE_EXECUTE);
WriteProcessMemory(process, remoteString, dllName, namelen * 2, NULL);

// lấy địa chỉ của hàm LoadLibraryW()
HMODULE k32 = GetModuleHandleA("kernel32.dll");
LPVOID funcAdr = GetProcAddress(k32, "LoadLibraryW");

// tạo một luồng mới trong game để gọi LoadLibraryW(dllName)
HANDLE thread =
    CreateRemoteThread(process, NULL, NULL,
        (LPTHREAD_START_ROUTINE)funcAdr,
        remoteString, NULL, NULL);

// chờ luồng hoàn tất việc nạp DLL và dọn dẹp
WaitForSingleObject(thread, INFINITE);
CloseHandle(thread);
```

*(Lưu ý hiệu đính C++: Trong đoạn mã in trên sách gốc ở dòng đầu tiên, chuỗi `wchar_t* dllName = "c:\\something.dll";` bị thiếu tiền tố `L` cho chuỗi ký tự rộng Unicode (`const wchar_t* dllName = L"c:\\something.dll";`), và vùng nhớ chứa chuỗi đường dẫn chỉ cần cấp phát quyền `PAGE_READWRITE` thay vì `PAGE_EXECUTE`, đồng thời nên giải phóng `remoteString` bằng `VirtualFreeEx(process, remoteString, 0, MEM_RELEASE)` sau khi `WaitForSingleObject()` kết thúc).*

Đoạn mã này là sự pha trộn giữa kỹ thuật tiêm luồng ở mục *"Vượt qua ASLR trong Môi trường Thực tế (Production)"* trong Chương 6 và code cave dùng để gọi `someFunction` trong **Listing 7-2** và **Listing 7-3**. Giống như cách thứ nhất, ví dụ này tận dụng ngay phần thân của một hàm API chỉ nhận một tham số — cụ thể là `LoadLibrary` — để làm điểm nhập thực thi cho luồng. Tuy nhiên, giống như cách thứ hai, nó vẫn phải tiêm một chuỗi ký tự vào bộ nhớ tiến trình đích, bởi `LoadLibrary` kỳ vọng một con trỏ chuỗi làm đối số đầu tiên. Ngay khi luồng được tiêm vào chạy, nó ép `LoadLibrary` nạp tệp DLL có tên đã ghi trong bộ nhớ vào game, chính thức đưa mã C++ bên ngoài vào vận hành bên trong trò chơi.

:::note Ghi chú từ tác giả
Hãy đặt cho bất kỳ tệp DLL nào bạn định tiêm một cái tên thật độc nhất, chẳng hạn như `MySuperBotV2Hook.dll`. Những cái tên quá đơn giản, chung chung như `Hook.dll` hoặc `Injected.dll` rất dễ gây xung đột nguy hiểm. Nếu tên tệp trùng với một DLL đã được nạp sẵn trong tiến trình, `LoadLibrary()` sẽ mặc định coi đó là cùng một DLL và **từ chối nạp lại** tệp DLL của bạn!
:::

Một khi "code cave" `LoadLibrary()` nạp thành công DLL của bạn vào game, hàm điểm nhập của DLL — gọi là **`DllMain()`** — sẽ tự động được Windows gọi thực thi với lý do (`ul_reason_for_call`) là `DLL_PROCESS_ATTACH`. Khi tiến trình kết thúc hoặc khi hàm `FreeLibrary()` được gọi lên DLL đó, điểm nhập `DllMain()` sẽ lại được gọi với lý do `DLL_PROCESS_DETACH`. Việc xử lý các sự kiện này trong hàm điểm nhập trông sẽ như sau:

```cpp
BOOL APIENTRY DllMain(HMODULE hModule,
                      DWORD  ul_reason_for_call,
                      LPVOID lpReserved) {
    switch (ul_reason_for_call) {
        case DLL_PROCESS_ATTACH:
            printf("DLL attached!\n");
            break;
        case DLL_PROCESS_DETACH:
            printf("DLL detached!\n");
            break;
    }
    return TRUE;
}
```

Hàm ví dụ này bắt đầu bằng cách kiểm tra xem tại sao `DllMain()` lại được gọi. Sau đó nó in ra dòng chữ cho biết DLL vừa được gắn vào (`attached`) hay gỡ ra (`detached`), và trong cả hai trường hợp đều trả về `TRUE` (nếu trả về `FALSE` ở `DLL_PROCESS_ATTACH`, Windows sẽ coi như nạp DLL thất bại và hủy bỏ việc ánh xạ DLL).

Hãy luôn ghi nhớ một quy tắc sống còn: **hàm điểm nhập `DllMain()` được thực thi bên trong một loader lock**, vốn là một khóa đồng bộ hóa toàn cục (global synchronization lock) được dùng bởi mọi hàm đọc hoặc chỉnh sửa danh sách các module đang nạp trong một tiến trình. Khóa loader lock này bị chiếm giữ hoặc yêu cầu bởi các hàm như `GetModuleHandle()`, `GetModuleFileName()`, `Module32First()`, và `Module32Next()`; điều đó có nghĩa là việc chạy các đoạn mã phức tạp trực tiếp từ bên trong `DllMain()` rất dễ dẫn đến **treo cứng (deadlock)** tiến trình và bắt buộc phải tránh.

Nếu bạn cần chạy mã bot ngay khi DLL vừa được tiêm vào, hãy khởi chạy nó từ một **luồng mới**, như đoạn mã dưới đây:

```cpp
DWORD WINAPI runBot(LPVOID lpParam) {
    // chạy logic bot của bạn tại đây
    return 1;
}

// thực hiện đoạn này bên trong DllMain() ở nhánh case DLL_PROCESS_ATTACH:
auto thread = CreateThread(NULL, 0, &runBot, NULL, 0, NULL);
CloseHandle(thread);
```

Từ bên trong `DllMain()`, đoạn mã này tạo một luồng mới bắt đầu chạy tại hàm `runBot()`. Sau đó nó đóng ngay handle của luồng vừa tạo (để không rò rỉ handle; luồng vẫn tiếp tục chạy bình thường), bởi việc thực hiện bất kỳ thao tác nặng nề nào khác trực tiếp trong `DllMain()` đều có thể gây ra sự cố nghiêm trọng. Từ bên trong `runBot()`, bạn có thể thoải mái bắt đầu chạy mã bot của mình. Toàn bộ mã này chạy trực tiếp trong không gian của game, nghĩa là bạn có thể thao túng bộ nhớ trực tiếp bằng các phương pháp ép kiểu con trỏ (typecasting). Bạn còn có thể làm được nhiều thứ bá đạo hơn nữa, như sẽ được khám phá ở Chương 8.

Khi tiêm DLL, hãy đảm bảo bạn không gặp rắc rối về **thư viện phụ thuộc (dependency issues)**. Chẳng hạn, nếu DLL của bạn phụ thuộc vào một vài DLL không chuẩn (như thư viện bên thứ ba hoặc runtime C++ đặc thù không có sẵn trên máy đích), bạn sẽ phải tiêm các DLL phụ thuộc đó vào game trước, hoặc đặt chúng vào một thư mục mà `LoadLibrary()` sẽ tìm kiếm (như thư mục chứa `.exe` của game hoặc bất kỳ thư mục nào trong biến môi trường `PATH`). Cách đầu tiên chỉ hiệu quả nếu các DLL phụ thuộc đó không lại phụ thuộc vào DLL khác nữa, trong khi cách thứ hai khá rườm rà khi triển khai và dễ gặp xung đột tên tệp. **Lựa chọn tốt nhất là liên kết tĩnh (statically link) toàn bộ thư viện bên ngoài** (ví dụ bật tùy chọn `/MT` cho C++ Runtime trong MSVC) để mọi thứ được biên dịch gộp thẳng vào bên trong tệp DLL duy nhất của bạn.

:::concept Giải nghĩa Kỹ thuật: Vòng đời `DllMain` & Cơ chế Loader Lock (`LdrpLoaderLock`) trong Windows
Khi `LoadLibraryW()` được gọi, trình nạp DLL của Windows trong `ntdll.dll` (`LdrLoadDll` → `LdrpLoadDll`) phải thực hiện hàng loạt thao tác nhạy cảm trên cấu trúc dữ liệu dùng chung của toàn bộ tiến trình: ánh xạ tệp PE, giải quyết Import Address Table (IAT), chạy bộ tái định vị `.reloc`, cập nhật danh sách liên kết đôi các module (`InLoadOrderModuleList`, `InMemoryOrderModuleList`) trong `PEB_LDR_DATA`, và gọi khởi tạo TLS (Thread Local Storage).

1. **Bản chất của Loader Lock (`LdrpLoaderLock`)**: Để ngăn chặn tình trạng Race Condition khi hai luồng cùng lúc nạp hoặc gỡ DLL, `ntdll.dll` dùng một `RTL_CRITICAL_SECTION` toàn cục tên là **`LdrpLoaderLock`**. Trình nạp **giữ chặt khóa này** trong suốt quá trình nạp DLL — bao gồm cả khoảng thời gian thực thi hàm `DllMain()` của bạn!
2. **Tại sao code phức tạp trong `DllMain` gây Deadlock?**:
   - Nếu trong `DllMain` bạn gọi `LoadLibrary()`, khởi tạo COM, dùng các hàm Win32 tạo cửa sổ/GUI (`MessageBox`), gọi thư viện C++ chuẩn dùng khóa nội bộ (`std::mutex`, một số lời gọi khởi tạo của CRT), hoặc gọi `WaitForSingleObject` chờ một luồng khác xong việc (trong khi luồng kia lại cần gọi `GetModuleHandle()` hay `LoadLibrary()` — hoặc thậm chí chỉ cần luồng kia kết thúc, vì khi một luồng mới tạo/kết thúc, Windows cũng gọi `DllMain` với `DLL_THREAD_ATTACH`/`DLL_THREAD_DETACH` vốn **cũng phải xin `LdrpLoaderLock`**!), thì cả hai luồng sẽ khóa chéo lẫn nhau vĩnh viễn (**Deadlock**).
   - Quy tắc vàng của Microsoft: Trong `DllMain()`, chỉ thực hiện các phép gán đơn giản, `DisableThreadLibraryCalls(hModule)` (tắt thông báo `DLL_THREAD_ATTACH`/`DETACH` để giảm tải), và gọi `CreateThread()` để đẩy toàn bộ logic khởi tạo sang một luồng riêng — luồng mới này sẽ tự động tạm dừng ở `LdrpInitializeThread` chờ `DllMain` thoát ra và nhả `LdrpLoaderLock` rồi mới thực sự bắt đầu chạy `runBot()`.
3. **Vòng đời đầy đủ của `DllMain`**: Ngoài `DLL_PROCESS_ATTACH` (`1`) khi DLL được nạp lần đầu (reference count từ 0 lên 1) và `DLL_PROCESS_DETACH` (`0`) khi reference count về 0 hoặc tiến trình thoát, `DllMain` còn nhận `DLL_THREAD_ATTACH` (`2`) và `DLL_THREAD_DETACH` (`3`) mỗi khi bất kỳ luồng nào trong tiến trình được sinh ra hoặc kết thúc (trừ khi đã gọi `DisableThreadLibraryCalls()`).
:::

:::modern2026 Phát hiện Tiêm Luồng & Nạp DLL Cổ điển năm 2026: `VirtualAllocEx` + `CreateRemoteThread` + `LoadLibrary` | status=obsolete
Chuỗi API kinh điển được trình bày trong Chương 7 — `OpenProcess()` → `VirtualAllocEx(PAGE_EXECUTE_READWRITE / PAGE_EXECUTE)` → `WriteProcessMemory()` → `CreateRemoteThread(LoadLibraryW)` — ngày nay là **chữ ký nhận diện (signature) sơ đẳng nhất**, bị cả **Kernel Anti-Cheat** (Vanguard, EAC, BattlEye, Ricochet) lẫn **EDR / Windows Defender** phát hiện và chặn đứng ngay lập tức ở tầng Kernel:

1. **Chặn Handle ngay từ `ObRegisterCallbacks`**: Trước khi `VirtualAllocEx` hay `CreateRemoteThread` kịp chạy, driver Anti-Cheat đăng ký `ObRegisterCallbacks` trên đối tượng `PsProcessType` để tước bỏ các quyền nguy hiểm (`PROCESS_VM_WRITE`, `PROCESS_VM_OPERATION`, `PROCESS_CREATE_THREAD`) khỏi bất kỳ handle nào xin mở tới tiến trình game.
2. **Giám sát Nạp Ảnh qua `PsSetLoadImageNotifyRoutine`**: Mỗi khi `LoadLibraryW` ánh xạ một DLL từ đĩa vào bộ nhớ, nhân Windows phát sự kiện tới mọi driver đã đăng ký `PsSetLoadImageNotifyRoutine`. Anti-Cheat và EDR ngay lập tức biết chính xác đường dẫn tệp DLL vừa nạp, kiểm tra chữ ký số (Authenticode) và chặn nạp hoặc gắn cờ tài khoản ngay tức thì.
3. **Giám sát Khởi tạo Luồng qua `PsSetCreateThreadNotifyRoutine`**: Khi `CreateRemoteThread` tạo một luồng mới từ một tiến trình khác (cross-process thread creation), callback `PsSetCreateThreadNotifyRoutine` (và kênh đo từ xa **ETW-TI** `Microsoft-Windows-Threat-Intelligence`) nhận được thông báo kèm PID tiến trình tạo luồng và địa chỉ khởi đầu (`Win32StartAddress`). Một luồng mới có tiến trình cha khác với tiến trình chủ, hoặc có `StartAddress` trỏ thẳng vào `LoadLibraryA/W` hay vùng nhớ `MEM_PRIVATE` mới cấp phát, là dấu hiệu tiêm mã 100% chắc chắn.
4. **Kiểm tra Luồng từ User-Mode qua `InstrumentationCallback` (`NtSetInformationProcess`)**: Ngay cả khi luồng vượt qua một số rào cản ở mức thấp, cơ chế `InstrumentationCallback` (ProcessInstrumentationCallback) cho phép game/EDR đánh chặn mỗi lần một luồng quay trở về User-mode từ syscall hoặc kết thúc APC/thread start, xác minh xem địa chỉ thực thi và ngăn xếp cuộc gọi (call stack) có xuất phát từ vùng mã hợp pháp hay không.
:::

:::modern2026 Tại sao ngay cả Manual Mapping vẫn bị Anti-Cheat 2026 phát hiện: Quét Cây VAD & NMI Stack Walking | status=obsolete
Để né `PsSetLoadImageNotifyRoutine` và giấu DLL khỏi danh sách module của PEB (`InLoadOrderModuleList`), giới phát triển công cụ đã chuyển sang kỹ thuật **Manual Mapping** (tự đọc tệp DLL từ bộ nhớ, tự ánh xạ các section, tự giải quyết bảng IAT và bảng `.reloc`, rồi nhảy thẳng vào entry point bằng shellcode/hijack mà không hề gọi `LoadLibrary`). Tuy nhiên, trên các hệ thống Anti-Cheat năm 2026, ngay cả Manual Mapping thuần túy vẫn bị phát hiện triệt để thông qua hai kỹ thuật phân tích nhân chuyên sâu:

1. **Quét cây VAD (Virtual Address Descriptor Tree Scanning)**:
   - Trong nhân Windows, mọi vùng nhớ ảo được cấp phát trong một tiến trình (`EPROCESS->VadRoot`) đều được quản lý bởi cấu trúc cây nhị phân cân bằng **VAD (`MMVAD`)**.
   - Một DLL được nạp hợp pháp từ đĩa luôn là vùng nhớ `MEM_IMAGE` (`VadType == VadImageMap`) và có con trỏ `Subsection` → `ControlArea` → `FileObject` trỏ tới đúng tệp `.dll` tương ứng trên ổ đĩa.
   - Ngược lại, một vùng nhớ do `VirtualAllocEx` cấp phát để chứa shellcode hay DLL được Manual Map lại có kiểu `MEM_PRIVATE` (`VadPrivateMemory`), mang quyền thực thi (`PAGE_EXECUTE_READ` / `PAGE_EXECUTE_READWRITE`), và **không gắn với bất kỳ tệp nào trên đĩa (*unbacked executable memory*)**. Driver Anti-Cheat chỉ cần duyệt cây VAD của tiến trình game định kỳ là tóm gọn toàn bộ vùng nhớ thực thi "vô chủ" này — thậm chí có thể phát hiện cả header PE (`MZ` / `PE`) hoặc các chuỗi đặc trưng bên trong dù bạn đã xóa PE header.
2. **NMI (Non-Maskable Interrupts) Stack Walking**:
   - Kể cả khi bạn cố giấu luồng (ví dụ dùng Thread Hijacking thay vì `CreateRemoteThread` để né `PsSetCreateThreadNotifyRoutine`), mã DLL được Manual Map của bạn **vẫn phải chạy trên CPU** tại một thời điểm nào đó (qua game loop hook hoặc luồng riêng).
   - Kernel Anti-Cheat phát ra **NMI (Ngắt không che chắn được)** tới tất cả các nhân CPU. Vì NMI chạy ở mức ưu tiên phần cứng cao nhất, mã User-mode không thể giả mạo, né tránh hay chặn trước. Trong trình xử lý NMI (`HalpNmiHandler` / callback `KeRegisterNmiCallback`), Anti-Cheat chụp nhanh thanh ghi `RIP` và lần ngược toàn bộ ngăn xếp cuộc gọi (**Stack Walk**) của luồng đang chạy trên nhân CPU đó.
   - Nếu `RIP` hiện tại hoặc bất kỳ **địa chỉ trả về (return address)** nào trên stack nằm trong vùng *unbacked executable memory* (vùng `MEM_PRIVATE` có quyền thực thi mà không thuộc bất kỳ module `MEM_IMAGE` hợp lệ nào đã ký số), Anti-Cheat lập tức xác nhận có mã ngoại lai đang thực thi bên trong tiến trình game.
:::

### Truy cập Bộ nhớ bên trong DLL được Tiêm (Accessing Memory in an Injected DLL)

Khi bạn muốn truy cập bộ nhớ của một game từ bên trong một DLL đã được tiêm, các process handle và hàm API (như `ReadProcessMemory`/`WriteProcessMemory`) trở thành rào cản thừa thãi. Bởi vì game dùng chung hoàn toàn không gian bộ nhớ ảo với mọi mã được tiêm vào bên trong nó, bạn có thể truy cập trực tiếp bộ nhớ của game ngay từ mã nguồn DLL. Chẳng hạn, để đọc hoặc ghi một giá trị `DWORD` từ mã được tiêm, bạn có thể viết như sau:

```cpp
DWORD value = *((DWORD*)adr); // đọc một giá trị DWORD từ địa chỉ adr
*((DWORD*)adr) = 1234;        // ghi giá trị 1234 vào địa chỉ DWORD adr
```

Đoạn mã này đơn giản chỉ ép kiểu địa chỉ bộ nhớ `adr` thành con trỏ `DWORD*` rồi giải tham chiếu (dereference) con trỏ đó sang kiểu `DWORD`. Việc ép kiểu trực tiếp tại chỗ như vậy vẫn hoạt động tốt, nhưng mã truy cập bộ nhớ của bạn sẽ sạch sẽ và dễ bảo trì hơn nhiều nếu các hàm được trừu tượng hóa và tổng quát hóa (generic), giống như các hàm bọc Windows API ở Chương 6.

Các hàm tổng quát để truy cập bộ nhớ từ bên trong mã đã tiêm trông sẽ như sau:

```cpp
template<typename T>
T readMemory(LPVOID adr) {
    return *((T*)adr);
}

template<typename T>
void writeMemory(LPVOID adr, T val) {
    *((T*)adr) = val;
}
```

Cách sử dụng các template này giống hệt như các hàm trong mục *"Viết các Hàm Truy cập Bộ nhớ dạng Template"* ở Chương 6. Dưới đây là một ví dụ:

```cpp
DWORD value = readMemory<DWORD>(adr); // đọc giá trị
writeMemory<DWORD>(adr, value++);     // tăng lên 1 và ghi lại
```

*(Lưu ý bug nhỏ tương tự Chương 6: Toán tử hậu tố `value++` trả về giá trị cũ cho `writeMemory`, nên để ghi giá trị đã tăng cần viết `++value` hoặc `value + 1`).*

Những lời gọi này gần như giống hệt các lời gọi ở **Listing 6-6**; điểm khác biệt duy nhất là chúng không cần nhận vào `process handle` làm đối số, bởi vì chúng đang được gọi từ ngay bên trong chính tiến trình đó. Bạn có thể làm cho phương pháp này linh hoạt hơn nữa bằng cách tạo một hàm template thứ ba đặt tên là `pointMemory()`, như sau:

```cpp
template<typename T>
T* pointMemory(LPVOID adr) {
    return ((T*)adr);
}
```

Hàm này bỏ qua bước giải tham chiếu của thao tác đọc bộ nhớ và trả về thẳng cho bạn một con trỏ đúng kiểu trỏ tới dữ liệu đó. Từ đây, bạn có thể tự do vừa đọc vừa ghi trực tiếp vào vùng nhớ bằng cách giải tham chiếu chính con trỏ đó, như sau:

```cpp
DWORD* pValue = pointMemory<DWORD>(adr); // trỏ tới vùng nhớ
DWORD value = *pValue;                   // "đọc" giá trị
(*pValue)++;                             // tăng và "ghi" trực tiếp
```

Khi đã có một hàm như `pointMemory()`, bạn có thể loại bỏ hoàn toàn các lời gọi tới `readMemory()` và `writeMemory()`. Bạn vẫn cần tìm ra địa chỉ `adr` từ trước, nhưng kể từ đó trở đi, mã nguồn để đọc một giá trị, chỉnh sửa nó rồi ghi ngược lại sẽ dễ theo dõi hơn nhiều. *(Lưu ý trong thực tế: Truy cập con trỏ trực tiếp chỉ an toàn khi bạn chắc chắn địa chỉ `adr` hợp lệ và trang nhớ có quyền đọc/ghi tương ứng; nếu trỏ vào con trỏ `NULL` hoặc vùng nhớ đã bị giải phóng bởi game, DLL sẽ gây lỗi `ACCESS_VIOLATION` làm sập cả game lẫn bot).*

### Vượt qua ASLR bên trong DLL được Tiêm (Bypassing ASLR in an Injected DLL)

Tương tự như vậy, vì mã của bạn đã được tiêm vào bên trong tiến trình, bạn không cần phải tiêm thêm một luồng nào khác vào game chỉ để lấy địa chỉ nền (base address) nữa. Thay vào đó, bạn chỉ cần gọi trực tiếp `GetModuleHandle()`, như sau:

```cpp
DWORD newBase = (DWORD)GetModuleHandle(NULL);
```

Một cách nhanh hơn nữa để lấy địa chỉ nền là tận dụng **phân đoạn bộ nhớ `FS`** của game — đây là một "siêu năng lực" khác mà bạn có được khi chạy mã ở dạng tiêm vào trong tiến trình. Phân đoạn bộ nhớ này trỏ tới một cấu trúc hệ thống gọi là **Thread Environment Block (TEB)**, và nằm ở độ lệch `0x30` byte tính từ đầu TEB là một con trỏ trỏ tới cấu trúc **Process Environment Block (PEB)**. Các cấu trúc này do hệ điều hành duy trì và chứa hàng tấn dữ liệu về luồng hiện tại cũng như tiến trình hiện tại, nhưng chúng ta chỉ quan tâm duy nhất tới địa chỉ nền của module chính (`ImageBaseAddress`), được lưu tại độ lệch `0x8` byte tính từ đầu PEB (trên x86). Bằng cách sử dụng hợp ngữ nội tuyến (**inline assembly**), bạn có thể lần theo các cấu trúc này để lấy `newBase` như sau:

```cpp
DWORD newBase;
__asm {
    MOV EAX, DWORD PTR FS:[0x30]
    MOV EAX, DWORD PTR DS:[EAX+0x8]
    MOV newBase, EAX
}
```

Lệnh đầu tiên nạp địa chỉ của cấu trúc PEB vào thanh ghi `EAX`; lệnh thứ hai đọc địa chỉ nền của module chính (tại offset `0x8` trong PEB) và lưu vào `EAX`; và lệnh cuối cùng sao chép giá trị từ `EAX` vào biến `newBase`.

*(Lưu ý kỹ thuật cho x64 / MSVC: Trình biên dịch MSVC x64 không hỗ trợ từ khóa `__asm` nội tuyến; đồng thời trên kiến trúc 64-bit, thanh ghi phân đoạn trỏ tới TEB là **`GS`** chứ không phải `FS`, con trỏ PEB nằm ở **`GS:[0x60]`**, và trường `ImageBaseAddress` trong PEB 64-bit nằm ở offset **`0x10`**. Trên x64 với MSVC, bạn dùng intrinsic `__readgsqword(0x60)` hoặc gọi trực tiếp `(uintptr_t)GetModuleHandleW(NULL)`).*

---

## Lời kết (Closing Thoughts)

Trong Chương 6, tôi đã hướng dẫn bạn cách đọc bộ nhớ từ xa, và trong chương này bạn đã thấy cách một DLL được tiêm vào có thể truy cập trực tiếp bộ nhớ của game thông qua con trỏ. Chương này cũng đã trình bày cách tiêm mọi loại mã, từ những chuỗi byte hợp ngữ thuần túy cho đến cả các tệp nhị phân C++ hoàn chỉnh. Ở chương tiếp theo, bạn sẽ khám phá xem việc đứng hẳn bên trong không gian bộ nhớ của game thực sự mang lại cho bạn quyền năng to lớn đến nhường nào. Nếu bạn thấy việc tiêm mã hợp ngữ đã đủ thú vị, chắc chắn bạn sẽ còn thích thú hơn nữa với những gì mình có thể làm được khi kết hợp C++ đã tiêm vào với kỹ thuật **thao túng luồng điều khiển (control flow manipulation)**.

Mã nguồn ví dụ của chương này chứa đầy đủ các bản chạy thử nghiệm (proofs of concept) cho mọi kỹ thuật chúng ta vừa thảo luận. Nếu bạn vẫn còn điểm nào chưa rõ ở bất kỳ chủ đề nào, hãy tự do vọc vạch trực tiếp vào mã nguồn để hiểu chính xác cơ chế vận hành bên dưới và chứng kiến toàn bộ các thủ thuật này hoạt động trong thực tế.
