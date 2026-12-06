# Chương 12: Ẩn mình trước Anti-Cheat (Staying Hidden)

Hack game là một cuộc đấu trí không ngừng tiến hóa, một trò chơi mèo vờn chuột giữa hacker và nhà phát triển game, nơi mỗi bên đều nỗ lực vô hiệu hóa chiến thuật của bên kia. Chừng nào con người còn viết bot, các hãng game sẽ còn tìm cách kìm hãm sự phát triển của bot và khóa tài khoản những người chơi sử dụng chúng. Tuy nhiên, thay vì làm cho bản thân trò chơi trở nên khó bị hack hơn về mặt kiến trúc, các hãng game lại tập trung vào khả năng **phát hiện (detection)**.

Những công ty game lớn nhất sở hữu các bộ công cụ phát hiện vô cùng tinh vi gọi là **phần mềm chống gian lận (anti-cheat software)**. Ở phần đầu chương này, tôi sẽ phân tích năng lực của những hệ thống anti-cheat phổ biến nhất. Sau khi vén màn cách các bộ công cụ này phát hiện bot, tôi sẽ hướng dẫn bạn một số phương pháp mạnh mẽ để qua mặt chúng.

---

## Các Phần mềm Anti-Cheat Nổi bật (Prominent Anti-Cheat Software)

Những bộ anti-cheat nổi tiếng nhất sử dụng chính các phương pháp của phần mềm diệt virus (antivirus) để quét tìm bot và gắn cờ chúng là mối đe dọa. Một số hệ thống anti-cheat còn có tính chất **động (dynamic)**, nghĩa là cơ chế bên trong và năng lực của chúng có thể thay đổi tùy theo tựa game mà chúng đang bảo vệ. Các nhà phát triển phần mềm anti-cheat cũng liên tục truy tìm và vá lỗ hổng trước các phần mềm vượt rào (bypass software), vì vậy hãy luôn tự mình nghiên cứu chuyên sâu về bất kỳ hệ thống anti-cheat nào mà bạn sắp đối mặt.

Khi phát hiện ra một người chơi dùng bot (botter), các bộ công cụ này sẽ gắn cờ (flag) tài khoản đó để trừng phạt. Cứ vài tuần một lần, quản trị viên của hãng game sẽ khóa hàng loạt tài khoản bị gắn cờ trong một đợt gọi là **làn sóng khóa tài khoản (ban wave)**. Các hãng game sử dụng ban wave thay vì khóa ngay lập tức (instantaneous ban) vì khóa theo đợt mang lại lợi nhuận cao hơn: nếu người dùng bot bị khóa sau vài tuần trải nghiệm, sự gắn bó và quen thuộc với trò chơi sẽ khiến họ có xu hướng mua lại một tài khoản mới cao hơn nhiều so với việc bị khóa ngay khoảnh khắc vừa bật bot.

:::concept Giải nghĩa Kỹ thuật: Cơ chế Ban Wave (Làn sóng khóa tài khoản) & Telemetry
Trong kỹ thuật vận hành Anti-Cheat hiện đại, việc tách rời giữa **thời điểm phát hiện (Detection)** và **thời điểm thi hành án phạt (Enforcement)** không chỉ mang ý nghĩa kinh tế như tác giả đề cập ở góc độ giữ chân người mua lại game, mà còn là một chiến lược bảo mật thông tin (*OpSec — Operational Security*) cốt lõi:

1. **Chống suy luận ngược (Anti-Oracle Defense)**: Nếu một cheat bị khóa tài khoản ngay lập tức (instant ban) khi kích hoạt tính năng X hoặc vừa tiêm DLL bằng phương pháp Y, tác giả cheat sẽ biết chính xác *điều gì* đã kích hoạt hệ thống phát hiện và chỉ cần thử-sai (A/B testing) vài lần để vá lại. Bằng cách thu thập **Telemetry** (dữ liệu đo lường từ xa: log bất thường, chữ ký bộ nhớ, hành vi API, dữ liệu chuyển động) âm thầm trong nhiều tuần rồi mới khóa đồng loạt, hãng game làm mù hoàn toàn nhà phát triển cheat về nguyên nhân gốc rễ khiến họ bị phát hiện.
2. **Đánh trúng diện rộng**: Khi một đợt Ban Wave nổ ra, cả những người dùng đã chuyển sang bản cập nhật mới hoặc tạm ngưng dùng cheat vài ngày trước đó vẫn bị khóa dựa trên hồ sơ Telemetry đã lưu lại, gây thiệt hại tối đa cho uy tín của nhà cung cấp cheat thương mại.
3. **Độ trễ có chủ đích (Delayed Flagging & Shadow Pool)**: Một số hệ thống kết hợp gắn cờ ngầm để đẩy tài khoản bị nghi ngờ vào hàng chờ riêng (*shadowban / low-trust pool*) nhằm cô lập họ khỏi người chơi chân chính trong khi vẫn tiếp tục thu thập thêm mẫu dữ liệu huấn luyện cho bộ phân tích hành vi trước khi tung ra đợt Ban Wave chính thức.
:::

Có hàng tá bộ phần mềm anti-cheat trên thị trường, nhưng tôi sẽ tập trung vào năm gói phổ biến và được giới chuyên môn hiểu rõ nhất: **PunkBuster**, **ESEA Anti-Cheat**, **Valve Anti-Cheat (VAC)**, **GameGuard**, và **Warden**.

### Bộ công cụ PunkBuster (The PunkBuster Toolkit)

**PunkBuster**, do hãng Even Balance Inc. phát triển, là bộ công cụ anti-cheat nguyên thủy và lâu đời bậc nhất. Rất nhiều tựa game sử dụng PunkBuster, nhưng nó xuất hiện phổ biến nhất ở các game bắn súng góc nhìn thứ nhất (FPS) như *Medal of Honor*, *Far Cry 3*, và nhiều phiên bản trong loạt game *Battlefield*.

Bộ công cụ này sử dụng vô số phương pháp phát hiện, trong đó đáng gờm nhất là **phát hiện dựa trên chữ ký (signature-based detection — SBD)**, **chụp ảnh màn hình (screenshots)**, và **xác thực mã băm (hash validation)**. PunkBuster cũng khét tiếng với việc áp đặt **lệnh cấm phần cứng (hardware ban / HWID ban)** nhằm khóa vĩnh viễn máy tính của kẻ gian lận thay vì chỉ khóa tài khoản game, bằng cách lưu lại dấu vân tay từ số sê-ri phần cứng (hardware serial numbers) và chặn mọi lượt đăng nhập từ máy tính khớp với dấu vân tay đó.

#### Phát hiện dựa trên chữ ký (Signature-Based Detection)

PunkBuster quét bộ nhớ của tất cả các tiến trình đang chạy trên hệ thống có mở tựa game được nó bảo vệ, tìm kiếm các chuỗi byte đặc trưng cho những phần mềm gian lận đã biết — gọi là **chữ ký (signatures)**. Nếu PunkBuster phát hiện một chữ ký khớp, người chơi sẽ bị gắn cờ chờ khóa tài khoản. PunkBuster thực hiện các lượt quét bộ nhớ từ **chế độ người dùng (user mode)** thông qua hàm Windows API `NtQueryVirtualMemory()`, và đôi khi nó chạy các luồng quét từ nhiều tiến trình ẩn khác nhau.

Phát hiện dựa trên chữ ký về bản chất hoàn toàn mù ngữ cảnh (blind to context), và rốt cuộc nó phải hứng chịu một điểm yếu chí mạng: **dương tính giả (false positives)**. Vào ngày 23 tháng 3 năm 2008, một nhóm hacker đã cố tình chứng minh sự tồn tại của điểm yếu này bằng cách spam vào các phòng chat công cộng một chuỗi văn bản mà PunkBuster nhận diện là chữ ký của bot. Vì SBD quét mù bộ nhớ tiến trình để tìm mẫu byte trùng khớp, toàn bộ những người chơi chân chính đang ở trong các phòng chat công cộng đó đều bị gắn cờ là botter.

Hậu quả là hàng nghìn người chơi vô tội bị khóa tài khoản không lý do. Một tình huống tương tự tái diễn vào tháng 11 năm 2013: PunkBuster khóa nhầm hàng nghìn người chơi trên *Battlefield 4*. Lần đó chẳng ai cố chứng minh điều gì cả; đơn giản là hãng này vừa thêm nhầm một chữ ký tệ hại vào phần mềm của họ.

PunkBuster đã khắc phục cả hai sự cố trên bằng cách khôi phục tài khoản cho người chơi, nhưng những vụ việc này cho thấy cơ chế SBD của họ hung hãn (aggressive) đến mức nào. Tuy nhiên, kể từ sau những sự cố đó, SBD của PunkBuster đã giảm thiểu số ca dương tính giả bằng cách chỉ kiểm tra chữ ký tại các **độ dời nhị phân định sẵn (predefined binary offsets)**.

:::concept Giải nghĩa Kỹ thuật: Quét Chữ ký Bộ nhớ (Signature-Based Detection) & Lỗi Dương tính giả
**Quét chữ ký bộ nhớ (SBD / Pattern Scanning)** hoạt động tương tự tìm kiếm chuỗi byte (AOB — *Array of Bytes*) trong Cheat Engine, nhưng được thực thi liên tục theo lịch trình bởi mô-đun Anti-Cheat:

1. **Cách trích xuất chữ ký**: Khi đội ngũ phân tích thu thập được một tệp bot/cheat, họ dịch ngược để tìm một đoạn mã máy đặc trưng (ví dụ: chuỗi opcode giải mã tọa độ mục tiêu hoặc hàm hook duy nhất của bản cheat đó) kèm mặt nạ wildcard (`??`) cho các địa chỉ thay đổi theo phiên chạy.
2. **Cơ chế quét vùng nhớ**: Từ user-mode, trình quét gọi `NtQueryVirtualMemory` (hoặc `VirtualQueryEx`) để duyệt qua không gian địa chỉ ảo (`MEM_COMMIT`, các trang có quyền đọc/thực thi), rồi đọc từng trang nhớ nhằm đối chiếu với danh sách chữ ký được tải động từ máy chủ.
3. **Tại sao xảy ra Dương tính giả (False Positives)**:
   - Bộ nhớ tiến trình không chỉ chứa mã máy; nó còn chứa chuỗi văn bản giao diện, bộ đệm mạng, bộ đệm trình duyệt/chat, hoặc dữ liệu giải nén tạm thời. Nếu chữ ký quá ngắn (ví dụ 6–10 byte) hoặc trùng với chuỗi ASCII thông thường, nó có thể khớp ngay bên trong tiến trình vô hại (như ví dụ phòng chat năm 2008).
   - Các trình tối ưu hóa trình biên dịch, driver card đồ họa, hoặc phần mềm hợp pháp (overlay như Discord, OBS, GeForce Experience) đôi khi tạo ra các chuỗi lệnh đệm/hook giống hệt mẫu chữ ký kém chất lượng.
   - Do đó, các hệ thống hiện đại buộc phải kiểm tra **ngữ cảnh vùng nhớ** (thuộc module có chữ ký số hay vùng nhớ unbacked/private `MEM_PRIVATE`), kiểm tra **offset cố định**, hoặc yêu cầu **đa chữ ký (multi-signature)** trùng khớp đồng thời trước khi gắn cờ.
:::

#### Chụp ảnh màn hình (Screenshots)

Là một phương pháp phát hiện bot khác, PunkBuster định kỳ chụp ảnh màn hình của người chơi và gửi về máy chủ trung tâm của game. Hình thức phát hiện này khá phiền toái, nhưng yếu hơn nhiều so với SBD. Cộng đồng game hacking suy đoán rằng PunkBuster triển khai tính năng này chủ yếu để cung cấp cho quản trị viên game bằng chứng xác thực nhằm bác bỏ khiếu nại từ những botter cãi chày cãi cối rằng mình bị khóa oan.

#### Xác thực mã băm (Hash Validation)

Bên cạnh việc áp dụng SBD và chụp ảnh màn hình, PunkBuster còn phát hiện bot bằng cách tính toán **mã băm mật mã (cryptographic hashes)** của các tệp nhị phân thực thi thuộc game trên máy người chơi và đối chiếu chúng với mã băm lưu trên máy chủ trung tâm. Nếu các mã băm không khớp, người chơi bị gắn cờ chờ khóa tài khoản. Lưu ý rằng bước kiểm tra này chỉ được thực hiện trên các **tệp nhị phân nằm trên hệ thống tệp (filesystem)**, chứ không kiểm tra các tệp nhị phân đang nạp trong bộ nhớ (in-memory binaries).

### Bộ công cụ ESEA Anti-Cheat (The ESEA Anti-Cheat Toolkit)

Bộ công cụ **ESEA Anti-Cheat** được tổ chức E-Sports Entertainment Association (ESEA) sử dụng, chủ yếu cho giải đấu *Counter-Strike: Global Offensive* của họ. Khác với PunkBuster, bộ công cụ này nổi tiếng là tạo ra cực ít dương tính giả và đạt hiệu quả rất cao trong việc tóm gọn kẻ gian lận.

Năng lực phát hiện của ESEA Anti-Cheat khá giống với PunkBuster, nhưng có một điểm khác biệt đáng giá. Thuật toán SBD của ESEA Anti-Cheat được thực thi từ bên trong một **trình điều khiển chế độ nhân (kernel-mode driver)** thông qua ba hàm nhân Windows (Windows Kernel functions) khác nhau: `MmGetPhysicalMemoryRanges()`, `ZwOpenSection()`, và `ZwMapViewOfSection()`. Cách triển khai này giúp hệ thống anti-cheat gần như miễn nhiễm trước kỹ thuật giả mạo bộ nhớ (memory spoofing — một cách phổ biến để đánh bại SBD), bởi lẽ các hàm được dùng để quét sẽ khó bị hook hơn rất nhiều khi chúng được gọi trực tiếp từ trong một driver.

### Bộ công cụ VAC (The VAC Toolkit)

**VAC (Valve Anti-Cheat)** là bộ công cụ mà Valve Corporation áp dụng cho các tựa game của riêng hãng cũng như rất nhiều tựa game bên thứ ba phát hành trên nền tảng Steam. VAC sử dụng các phương pháp SBD và xác thực mã băm tương tự kỹ thuật của PunkBuster, đồng thời bổ sung thêm **quét bộ nhớ đệm DNS (DNS cache scans)** và **xác thực tệp nhị phân trong bộ nhớ (binary validation)**.

#### Quét bộ nhớ đệm DNS (DNS Cache Scans)

**DNS** là giao thức chuyển đổi mượt mà giữa tên miền và địa chỉ IP, và **bộ nhớ đệm DNS (DNS cache)** là nơi lưu trữ thông tin phân giải đó trên máy tính. Khi thuật toán SBD của VAC phát hiện phần mềm gian lận, VAC sẽ quét bộ nhớ đệm DNS của người chơi để tìm bất kỳ tên miền nào liên quan đến các trang web cung cấp công cụ gian lận. Hiện vẫn chưa rõ liệu kết quả quét DNS cache dương tính có phải là điều kiện bắt buộc để thuật toán SBD của VAC gắn cờ khóa tài khoản hay không, hay việc quét DNS cache chỉ đóng vai trò như "chiếc đinh đóng thêm vào quan tài" đối với những người chơi vốn đã bị SBD gắn cờ.

:::note Ghi chú từ tác giả
Để tự kiểm tra bộ nhớ đệm DNS của bạn, hãy nhập lệnh `ipconfig /displaydns` tại cửa sổ Command Prompt. Đúng vậy đấy, VAC dòm ngó toàn bộ những thứ đó.
:::

#### Xác thực tệp nhị phân (Binary Validation)

VAC cũng sử dụng kỹ thuật **xác thực tệp nhị phân (binary validation)** để ngăn chặn việc chỉnh sửa các tệp thực thi ngay trong bộ nhớ (in-memory tampering). Nó quét tìm các dấu hiệu can thiệp như **IAT hook**, **jump hook**, và **code hooking** bằng cách so sánh mã băm của đoạn mã nhị phân đang chạy trong bộ nhớ (in-memory binary code) với mã băm của chính đoạn mã đó trong tệp nhị phân nằm trên ổ đĩa (filesystem). Nếu phát hiện sự sai lệch, VAC lập tức gắn cờ người chơi để khóa tài khoản.

Phương pháp phát hiện này rất đáng gờm, nhưng phiên bản triển khai đầu tiên của thuật toán này từ Valve đã mắc lỗi nghiêm trọng. Vào tháng 7 năm 2010, cơ chế binary validation của VAC đã khóa nhầm 12.000 người chơi *Call of Duty*. Mô-đun xác thực tệp nhị phân đã không tính đến trường hợp một bản cập nhật của Steam vừa được tải về, khiến nó khóa tài khoản người chơi khi đoạn mã đang chạy trong bộ nhớ của họ không khớp với tệp nhị phân mới vừa được cập nhật trên ổ đĩa.

#### Các ca Dương tính giả (False Positives)

VAC còn vướng phải nhiều sự cố dương tính giả khác. Phiên bản phát hành đầu tiên của nó thường xuyên khóa nhầm các người chơi chân chính với lý do "lỗi bộ nhớ (faulty memory)". Cũng chính phiên bản sơ khai này từng khóa tài khoản những người chơi sử dụng Cedega — một nền tảng giả lập để chạy game Windows trên Linux. Vào ngày 1 tháng 4 năm 2004, Valve lại khóa nhầm vài nghìn người chơi do một trục trặc phía máy chủ. Trong hai sự kiện riêng biệt khác, một lần vào tháng 6 năm 2011 và một lần vào tháng 2 năm 2014, VAC tiếp tục khóa nhầm hàng nghìn người chơi *Team Fortress 2* và *Counter-Strike* vì những lỗi phần mềm mà công ty từ chối tiết lộ. Cũng như PunkBuster, những sự cố này chứng minh VAC cực kỳ quyết liệt và nhạy bén quá mức.

### Bộ công cụ GameGuard (The GameGuard Toolkit)

**GameGuard** là bộ công cụ anti-cheat do INCA Internet Co. Ltd. phát triển và được sử dụng rộng rãi trong nhiều game nhập vai trực tuyến nhiều người chơi (MMORPG), bao gồm *Lineage II*, *Cabal Online*, và *Ragnarok Online*. Bên cạnh cơ chế SBD có phần nhẹ tay hơn, GameGuard sử dụng **rootkit** để chủ động ngăn chặn không cho phần mềm gian lận có cơ hội chạy ngay từ đầu.

#### Rootkit Chế độ Người dùng (User-Mode Rootkit)

GameGuard triển khai một rootkit ở chế độ người dùng (user-mode rootkit) để tước quyền truy cập của bot vào các hàm Windows API mà bot cần để vận hành. Rootkit này hook các hàm ở điểm nhập thấp nhất (lowest-level entry point), thường nằm bên trong các hàm ít được công bố tài liệu trong `ntdll.dll`, `user32.dll`, và `kernel32.dll`. Dưới đây là những hàm API đáng chú ý nhất mà GameGuard tiến hành hook, cùng hành động mà GameGuard thực thi bên trong mỗi hàm bị hook:

- `NtOpenProcess()`: Chặn mọi nỗ lực gọi `OpenProcess()` nhắm vào tựa game đang được bảo vệ.
- `NtProtectVirtualMemory()`: Chặn mọi nỗ lực gọi `VirtualProtect()` hoặc `VirtualProtectEx()` tác động lên game.
- `NtReadVirtualMemory()` và `NtWriteVirtualMemory()`: Chặn mọi nỗ lực gọi `ReadProcessMemory()` và `WriteProcessMemory()` nhắm vào game.
- `NtSuspendProcess()` và `NtSuspendThread()`: Chặn mọi nỗ lực tạm dừng (suspend) tiến trình hoặc luồng của GameGuard.
- `NtTerminateProcess()` và `NtTerminateThread()`: Chặn mọi nỗ lực chấm dứt (terminate) tiến trình hoặc luồng của GameGuard.
- `PostMessage()`, `SendMessage()`, và `SendInput()`: Chặn mọi nỗ lực gửi thao tác nhập liệu lập trình tự động (programmatic input) vào game.
- `SetWindowsHookEx()`: Ngăn bot chặn bắt thao tác chuột và bàn phím trên phạm vi toàn hệ thống (globally).
- `CreateProcessInternal()`: Tự động phát hiện và tiêm hook vào các tiến trình mới được khởi tạo.
- `GetProcAddress()`, `LoadLibraryEx()`, và `MapViewOfFileEx()`: Ngăn chặn mọi nỗ lực tiêm thư viện (DLL injection) vào game hoặc vào chính GameGuard.

#### Rootkit Chế độ Nhân (Kernel-Mode Rootkit)

GameGuard cũng sử dụng một rootkit chạy dưới dạng trình điều khiển nhân (driver-based rootkit) để chặn đứng những con bot hoạt động ở tầng kernel. Rootkit tầng nhân này sở hữu sức mạnh tương đương phiên bản user-mode của nó, và vận hành bằng cách hook các hàm `ZwProtectVirtualMemory()`, `ZwReadVirtualMemory()`, `ZwWriteVirtualMemory()`, `SendInput()`, cùng các hàm tương tự ở tầng nhân.

:::concept Giải nghĩa Kỹ thuật: Rootkit User-mode (API Hooking trong `ntdll.dll`) vs Kernel-mode (`Zw*` / SSDT / Kernel Callbacks)
Mặc dù từ "rootkit" thường gắn với phần mềm độc hại, về mặt kỹ thuật, một bộ bảo vệ như GameGuard áp dụng chính xác các kỹ thuật chiếm quyền điều khiển (hooking) của rootkit để kiểm soát hệ điều hành:

1. **Tầng User-mode (Ring 3) — Hook `ntdll.dll`**:
   - Trên Windows, mọi hàm Win32 API công khai (như `ReadProcessMemory` trong `kernel32.dll` / `kernelbase.dll`) rốt cuộc đều chuyển tiếp lời gọi xuống các hàm `Nt*` tương ứng trong `ntdll.dll` (ví dụ `NtReadVirtualMemory`).
   - Một **User-mode Rootkit** tiêm DLL bảo vệ vào mọi tiến trình đang chạy (thường qua `AppInit_DLLs`, `CreateProcessInternal`, hoặc `SetWindowsHookEx`) và ghi đè vài byte đầu tiên (inline jump hook / trampoline) của các hàm `Nt*` trong `ntdll.dll` để chuyển hướng luồng thực thi về hàm kiểm duyệt của Anti-Cheat trước khi lệnh `syscall` kịp đưa yêu cầu xuống nhân.
   - **Điểm yếu chí mạng**: Vì hook nằm ngay trong không gian địa chỉ user-mode của chính tiến trình đang chạy bot, tiến trình bot toàn quyền gỡ hook, gọi trực tiếp `syscall`, hoặc nạp một bản sao sạch của `ntdll.dll`.
2. **Tầng Kernel-mode (Ring 0) — Hook `Zw*` / SSDT & Kernel Callbacks**:
   - Ở tầng nhân trên các hệ điều hành Windows x86 (32-bit) thời kỳ sách được viết, các hàm dịch vụ hệ thống (`Nt*` / `Zw*`) được tra cứu thông qua bảng **SSDT (System Service Descriptor Table)**. Rootkit tầng nhân có thể tráo con trỏ hàm trong SSDT hoặc gắn inline hook vào hàm nhân của `ntoskrnl.exe` để chặn mọi lời gọi từ bất kỳ tiến trình user-mode nào, kể cả khi tiến trình đó né được hook trong `ntdll.dll`.
   - Trên Windows x64 hiện đại, cơ chế **PatchGuard (Kernel Patch Protection — KPP)** nghiêm cấm việc sửa đổi SSDT hay vá trực tiếp mã lệnh của nhân (`ntoskrnl.exe`). Do đó, các driver Anti-Cheat hợp pháp ngày nay chuyển sang sử dụng các cơ chế callback được Microsoft hỗ trợ chính thức như `ObRegisterCallbacks` (lọc quyền mở handle tiến trình/luồng), `PsSetCreateProcessNotifyRoutine` / `PsSetLoadImageNotifyRoutine` (giám sát khởi tạo tiến trình và nạp DLL/driver), hoặc bộ lọc hệ thống tệp (`Minifilter`).
:::

### Bộ công cụ Warden (The Warden Toolkit)

**Warden**, được phát triển độc quyền cho các tựa game của Blizzard, cho đến nay là bộ công cụ chống bot tiên tiến nhất mà tôi từng đối mặt. Rất khó để khẳng định chính xác Warden làm những gì, bởi vì nó tải xuống **mã động tại thời điểm chạy (dynamic code at runtime)**. Đoạn mã này, được phân phối dưới dạng **shellcode đã biên dịch (compiled shellcode)**, thường đảm nhiệm hai trọng trách:

- Phát hiện bot.
- Định kỳ gửi tín hiệu nhịp tim (heartbeat signal) về máy chủ game. Giá trị gửi đi không phải là hằng số định sẵn mà được sinh ra trực tiếp bởi một tập hợp con nào đó trong chính đoạn mã phát hiện.

Nếu Warden không hoàn thành nhiệm vụ thứ hai hoặc gửi sai giá trị, máy chủ game sẽ lập tức biết rằng Warden đã bị vô hiệu hóa hoặc bị can thiệp. Hơn nữa, một con bot không thể chỉ vô hiệu hóa phần mã phát hiện mà vẫn giữ nguyên phần mã gửi heartbeat hoạt động bình thường.

Warden trở nên cực kỳ đáng sợ vì bạn không những không tài nào biết trước mình đang phải trốn tránh cơ chế quét nào, mà còn không thể tắt bộ công cụ này đi. Ngay cả khi hôm nay bạn xoay xở né được phát hiện, một phương thức phát hiện hoàn toàn mới có thể được đẩy xuống ngay ngày mai.

> #### Bài toán Dừng (The Halting Problem)
>
> Một con bot có khả năng vô hiệu hóa đoạn mã phát hiện của Warden trong khi vẫn duy trì việc gửi tín hiệu heartbeat hợp lệ thực chất sẽ giải quyết được **bài toán Dừng (the halting problem)** — bài toán mà Alan Turing đã chứng minh là bất khả thi vào năm 1936. Bài toán Dừng đặt ra câu hỏi liệu có thể viết một thuật toán tổng quát để xác định xem một chương trình bất kỳ sẽ chạy xong rồi dừng lại hay lặp vô tận hay không. Bởi vì Warden thực hiện cả hai tác vụ trong cùng một khối shellcode trộn lẫn nhau, việc viết một thuật toán tổng quát chỉ để vô hiệu hóa duy nhất một tác vụ là một biến thể của bài toán Dừng: thuật toán phân tích không thể biết chắc phần mã nào chắc chắn sẽ thực thi, phần nào không, và phần nào chịu trách nhiệm cho từng tác vụ riêng lẻ.

Nếu bạn có ý định phát hành bot ra công chúng, sớm muộn gì bạn cũng sẽ đụng độ một trong các giải pháp anti-cheat đã mô tả ở những phần trước — và bạn sẽ buộc phải đánh bại nó. Tùy thuộc vào dấu vết (footprint) của bot, loại cơ chế phát hiện trong tựa game bạn đang nhắm tới, và cách bạn lập trình triển khai, độ khó để qua mặt một trong các bộ công cụ này có thể trải dài từ mức tầm thường cho đến cực kỳ hóc búa.

---

## Quản lý Cẩn trọng Dấu vết của Bot (Carefully Managing a Bot's Footprint)

**Dấu vết (footprint)** của một con bot là số lượng các đặc điểm độc nhất, có thể bị phát hiện mà nó để lại trên hệ thống. Ví dụ, một con bot hook tới 100 hàm thông thường sẽ dễ bị phát hiện hơn hẳn một con bot chỉ hook 10 hàm, bởi vì con bot đầu tiên tạo ra số lượng thay đổi đối với mã nguồn game nhiều gấp mười lần so với con thứ hai. Do một hệ thống phát hiện nhắm mục tiêu chỉ cần tìm ra duy nhất một hook là đủ để kết tội, nhà phát triển của con bot đầu tiên sẽ phải tốn nhiều công sức hơn gấp bội để đảm bảo tất cả các hook của mình đều được che giấu kín kẽ nhất có thể.

Một đặc điểm dấu vết khác nằm ở mức độ chi tiết của giao diện người dùng (UI) trên bot. Nếu một con bot nổi tiếng sở hữu nhiều hộp thoại (dialog box) với các tiêu đề cửa sổ (title) cố định, hãng game chỉ cần lập trình cho phần mềm anti-cheat đi tìm những cửa sổ mang các tiêu đề đó là bắt gọn được bot. Lập luận cơ bản tương tự cũng áp dụng cho **tên tiến trình (process names)** và **tên tệp tin (filenames)**.

### Giảm thiểu Dấu vết của Bot (Minimizing a Bot's Footprint)

Tùy thuộc vào cách thức vận hành của bot, có rất nhiều cách để thu hẹp dấu vết của nó. Chẳng hạn, nếu bot của bạn phụ thuộc nặng vào hook, bạn có thể tránh việc hook trực tiếp vào mã của game mà thay vào đó tập trung hook các hàm Windows API. Việc hook Windows API diễn ra phổ biến một cách đáng ngạc nhiên (từ các phần mềm quay phim, overlay, bộ gõ, cho tới phần mềm diệt virus), nên các nhà phát triển anti-cheat không thể mặc định quy chụp một chương trình cứ hook Windows API là bot.

Nếu bot của bạn có một giao diện người dùng rõ ràng, bạn có thể ngụy trang giao diện đó bằng cách xóa bỏ toàn bộ chuỗi văn bản khỏi thanh tiêu đề cửa sổ, các nút bấm (button), v.v. Thay vào đó, hãy hiển thị chữ thông qua hình ảnh (images). Nếu bạn lo ngại việc tên tiến trình hoặc tên tệp tin cụ thể bị phần mềm anti-cheat đưa vào danh sách đen, hãy dùng các tên tệp chung chung vô hại và lập trình cho bot tự sao chép chính nó vào một thư mục có tên ngẫu nhiên mới sau mỗi lần khởi chạy.

### Che giấu Dấu vết (Masking Your Footprint)

Giảm thiểu dấu vết là phương pháp được ưu tiên để né tránh phát hiện, nhưng không phải lúc nào cũng là con đường bắt buộc duy nhất. Bạn cũng có thể **làm rối mã (obfuscate)** bot của mình, khiến bất kỳ ai cũng khó lòng phân tích được cách nó hoạt động. Làm rối mã vừa ngăn chặn đội ngũ phát triển anti-bot tìm ra quy luật để phát hiện bot, vừa ngăn các đối thủ viết bot khác dịch ngược để đánh cắp tính năng độc quyền của bạn. Nếu bạn kinh doanh bot, làm rối mã còn ngăn người dùng crack để vượt qua cơ chế xác thực bản quyền mua hàng.

Một kỹ thuật làm rối phổ biến được gọi là **đóng gói (packing)**. Việc đóng gói một tệp thực thi sẽ mã hóa nó và giấu nó bên trong một tệp thực thi vỏ bọc khác. Khi tệp thực thi vỏ bọc được khởi chạy, tệp thực thi bị đóng gói bên trong sẽ được giải mã và chạy trực tiếp trong bộ nhớ. Khi một con bot đã được pack, việc phân tích tĩnh tệp nhị phân trên đĩa để hiểu bot làm gì gần như bất khả thi, và việc gỡ lỗi (debug) tiến trình bot cũng trở nên gian nan hơn nhiều. Một số công cụ packer phổ biến thời kỳ này là **UPX**, **Armadillo**, **Themida**, và **ASPack**.

### Dạy Bot Cách Phát hiện Trình gỡ lỗi (Teaching a Bot to Detect Debuggers)

Khi các kỹ sư anti-bot (hoặc những tay viết bot đối thủ) có thể gắn trình gỡ lỗi vào con bot của bạn, họ có thể mổ xẻ cơ chế hoạt động của nó và qua đó biết cách chặn đứng nó. Nếu ai đó đang chủ động tháo rời từng mảnh bot của bạn, chỉ riêng việc pack tệp thực thi có thể không đủ để cản bước họ. Để phòng thủ trước kịch bản này, các con bot thường áp dụng những kỹ thuật **chống gỡ lỗi (anti-debugging)** nhằm làm rối luồng điều khiển (control flow) bằng cách thay đổi hành vi của bot ngay khi phát hiện có trình gỡ lỗi đang bám theo. Trong mục này, tôi sẽ điểm nhanh qua một số phương pháp kinh điển để phát hiện khi nào một trình gỡ lỗi (debugger) đang đính kèm vào bot, và ở mục kế tiếp, tôi sẽ chỉ cho bạn một vài chiêu trò làm rối luồng thực thi khi phát hiện ra nó.

#### Gọi hàm `CheckRemoteDebuggerPresent()`

`CheckRemoteDebuggerPresent()` là một hàm Windows API cho phép bạn biết liệu có trình gỡ lỗi nào đang đính kèm vào tiến trình hiện tại hay không. Đoạn mã kiểm tra trình gỡ lỗi trông như sau:

```cpp
bool IsRemoteDebuggerPresent() {
    BOOL dbg = false;
    CheckRemoteDebuggerPresent(GetCurrentProcess(), &dbg);
    return dbg;
}
```

Cách kiểm tra này khá trực diện — nó gọi `CheckRemoteDebuggerPresent()` với handle của tiến trình hiện tại và một con trỏ tới biến Boolean `dbg`. Gọi hàm này là cách dễ nhất để phát hiện debugger, nhưng đồng thời nó cũng cực kỳ dễ bị debugger qua mặt.

:::concept Giải nghĩa Kỹ thuật: Ngắt phần mềm (`INT 3` / `INT 0x2D` / IDT / VEH) & Anti-Debugging qua PEB (`BeingDebugged`)
Để hiểu tại sao các hàm như `IsDebuggerPresent()`, `CheckRemoteDebuggerPresent()` lại dễ bị qua mặt, và tại sao kiểm tra bằng ngắt phần mềm (`INT 3` / `INT 0x2D`) trong **Listing 12-1** lại hoạt động, cần nắm rõ cách Windows và CPU x86/x64 phối hợp xử lý gỡ lỗi:

1. **Anti-Debugging qua PEB (`BeingDebugged` & `NtGlobalFlag`)**:
   - Mỗi tiến trình Windows sở hữu một cấu trúc dữ liệu user-mode gọi là **PEB (Process Environment Block)**, được trỏ tới từ thanh ghi phân đoạn `FS:[0x30]` (trên x86) hoặc `GS:[0x60]` (trên x64).
   - Hàm `IsDebuggerPresent()` thực chất chỉ đọc một byte duy nhất ở offset `PEB + 0x02` (`PEB.BeingDebugged`). Trong khi đó, `CheckRemoteDebuggerPresent()` gọi xuống nhân qua `NtQueryInformationProcess()` với lớp thông tin `ProcessDebugPort` (`0x07`).
   - Vì PEB nằm ngay trong không gian nhớ user-mode của tiến trình, bất kỳ plugin chống anti-debug nào (như ScyllaHide trên x64dbg hoặc OllyAdvanced trên OllyDbg) đều có thể dễ dàng gán `PEB.BeingDebugged = 0` và hook `NtQueryInformationProcess` để trả về `DebugPort = 0`, khiến các hàm kiểm tra API chuẩn bị đánh lừa hoàn toàn.
2. **Cơ chế Ngắt phần mềm (`INT 3` / `INT 0x2D`), IDT & Chuỗi Xử lý Ngoại lệ (SEH / VEH)**:
   - Khi CPU thực thi lệnh ngắt phần mềm như `INT 3` (opcode `0xCC`, dùng cho Software Breakpoint) hoặc `INT 0x2D` (vốn là ngắt dịch vụ kernel dùng cho trình gỡ lỗi nhân trên Windows), CPU lập tức tra cứu **IDT (Interrupt Descriptor Table)** để chuyển quyền kiểm soát vào trình xử lý ngoại lệ trong nhân Windows (`KiTrap03` / `KiDebugService`).
   - Nhân Windows đóng gói sự kiện thành một ngoại lệ (ví dụ `EXCEPTION_BREAKPOINT` — `0x80000003`) và chuyển qua cổng gỡ lỗi (Debug Port) cho **Debugger** *trước tiên* (First-Chance Exception).
   - Nếu **không có debugger** (hoặc debugger chuyển tiếp ngoại lệ lại cho tiến trình), ngoại lệ đi vào chuỗi xử lý ngoại lệ của tiến trình: đầu tiên là **VEH (Vectored Exception Handling)** (nếu có đăng ký qua `AddVectoredExceptionHandler`), sau đó đến **SEH (Structured Exception Handling — khối `__try / __except`)**.
   - Ngược lại, một số debugger cũ (như OllyDbg) khi bắt gặp `INT 0x2D` hoặc `INT 3` bất thường lại tự xử lý và "nuốt" mất ngoại lệ rồi cho chương trình chạy tiếp mà không đẩy xuống khối `__except` của ứng dụng — biến chính hành vi bất thường đó thành dấu hiệu tố cáo sự hiện diện của debugger.
:::

#### Kiểm tra các Trình xử lý Ngắt (Checking for Interrupt Handlers)

**Ngắt (Interrupts)** là những tín hiệu mà bộ vi xử lý gửi đi để kích hoạt một trình xử lý (handler) tương ứng bên trong nhân Windows. Ngắt thường được phát sinh bởi các sự kiện phần cứng, nhưng chúng cũng có thể được tạo ra bằng phần mềm thông qua lệnh hợp ngữ `INT`. Nhân hệ điều hành cho phép một số ngắt nhất định — cụ thể là ngắt `0x2D` và `0x03` — kích hoạt các trình xử lý ngắt ở chế độ người dùng dưới dạng trình xử lý ngoại lệ (exception handlers). Bạn có thể lợi dụng các ngắt này để phát hiện trình gỡ lỗi.

Khi một trình gỡ lỗi đặt điểm dừng (breakpoint) tại một câu lệnh, nó thay thế câu lệnh đó bằng một lệnh breakpoint, chẳng hạn như `INT 0x03`. Khi ngắt này được thực thi, debugger được thông báo thông qua một exception handler; tại đó nó xử lý breakpoint, khôi phục lại đoạn mã gốc, và cho phép ứng dụng tiếp tục thực thi một cách trơn tru. Khi đối mặt với một ngắt lạ không nằm trong danh sách breakpoint của mình, một số debugger thậm chí còn âm thầm bước qua (step over) ngắt đó và cho phép chương trình chạy tiếp bình thường mà không kích hoạt bất kỳ exception handler nào khác của ứng dụng.

Bạn có thể phát hiện hành vi này bằng cách cố tình tạo ra các ngắt bên trong các khối xử lý ngoại lệ ngay trong mã nguồn của mình, như minh họa ở **Listing 12-1**.

```cpp
inline bool Has2DBreakpointHandler() {
    __try { __asm INT 0x2D }
    __except (EXCEPTION_EXECUTE_HANDLER){ return false; }
    return true;
}
inline bool Has03BreakpointHandler() {
    __try { __asm INT 0x03 }
    __except (EXCEPTION_EXECUTE_HANDLER){ return false; }
    return true;
}
```
*Listing 12-1: Phát hiện các trình xử lý ngắt (Detecting interrupt handlers)*

Trong quá trình thực thi bình thường, các lệnh ngắt này sẽ kích hoạt khối exception handler (`__except`) bao quanh chúng trong mã nguồn. Trong một phiên gỡ lỗi, một số debugger có thể chặn lấy ngoại lệ do các ngắt này sinh ra và âm thầm bỏ qua chúng, khiến khối exception handler bao quanh không bao giờ được thực thi. Do đó, nếu các ngắt không kích hoạt trình xử lý ngoại lệ của bạn (và hàm đi thẳng tới `return true;`), thì chắc chắn có một trình gỡ lỗi đang hiện diện.

#### Kiểm tra Điểm dừng Phần cứng (Checking for Hardware Breakpoints)

Trình gỡ lỗi cũng có thể thiết lập các điểm dừng bằng cách sử dụng các thanh ghi gỡ lỗi của bộ vi xử lý; chúng được gọi là **điểm dừng phần cứng (hardware breakpoints)**. Một debugger có thể đặt hardware breakpoint lên một lệnh bằng cách ghi địa chỉ của lệnh đó vào một trong bốn thanh ghi gỡ lỗi (`Dr0` đến `Dr3`).

Khi một địa chỉ đang nằm trong thanh ghi gỡ lỗi được thực thi, debugger sẽ nhận được thông báo. Để phát hiện các hardware breakpoint (và qua đó phát hiện sự hiện diện của debugger), bạn có thể kiểm tra xem có bất kỳ giá trị khác 0 nào nằm trong bốn thanh ghi gỡ lỗi hay không theo cách sau:

```cpp
bool HasHardwareBreakpoints() {
    CONTEXT ctx = {0};
    ctx.ContextFlags = CONTEXT_DEBUG_REGISTERS;
    auto hThread = GetCurrentThread();
    if(GetThreadContext(hThread, &ctx) == 0)
        return false;
    return (ctx.Dr0 != 0 || ctx.Dr1 != 0 || ctx.Dr2 != 0 || ctx.Dr3 != 0);
}
```

#### In Chuỗi Gỡ lỗi (Printing Debug Strings)

`OutputDebugString()` là một hàm Windows API dùng để in các thông điệp nhật ký (log messages) ra cửa sổ console của trình gỡ lỗi. Nếu không có debugger nào hiện diện, hàm sẽ trả về kèm theo một mã lỗi (error code). Tuy nhiên, nếu có một debugger đang đính kèm, hàm sẽ thực thi thành công và không thiết lập mã lỗi. Dưới đây là cách bạn có thể tận dụng hàm này như một phép kiểm tra debugger đơn giản:

```cpp
inline bool CanCallOutputDebugString() {
    SetLastError(0);
    OutputDebugStringA("test");
    return (GetLastError() == 0);
}
```

Tương tự như phương pháp `CheckRemoteDebuggerPresent()`, cách này rất dễ hiểu nhưng cũng rất dễ bị trình gỡ lỗi vô hiệu hóa.

#### Kiểm tra Trình xử lý `DBG_RIPEXCEPTION` (Checking for `DBG_RIPEXCEPTION` Handlers)

Các trình gỡ lỗi thường cài sẵn trình xử lý ngoại lệ để bắt mù toàn bộ những ngoại lệ mang mã `DBG_RIPEXCEPTION` của Windows, biến mã ngoại lệ này thành một dấu hiệu rõ ràng để vạch mặt debugger. Bạn có thể phát hiện các exception handler này theo cách gần giống với **Listing 12-1** dùng để phát hiện trình xử lý ngắt:

```cpp
#define DBG_RIPEXCEPTION 0x40010007
inline bool hasRIPExceptionHandler() {
    __try { RaiseException(DBG_RIPEXCEPTION, 0, 0, 0); }
    __except(EXCEPTION_EXECUTE_HANDLER){ return false; }
    return true;
}
```

#### Đo Thời gian Thực thi các Tác vụ Quan trọng (Timing Control-Critical Routines)

Nếu một kỹ sư anti-bot đang gỡ lỗi con bot của bạn, người đó rất có thể sẽ đặt breakpoint và chạy từng bước (single-step) qua những đoạn mã đóng vai trò sống còn đối với hành vi của bot. Bạn có thể phát hiện hoạt động này bằng cách đo thời gian thực thi mã lệnh; khi có người từng bước dò lệnh (stepping through code), quá trình thực thi sẽ kéo dài hơn bình thường rất nhiều.

Ví dụ, nếu một hàm chỉ thực hiện công việc gắn một vài hook, bạn có thể chắc chắn rằng đoạn mã thay đổi quyền bảo vệ bộ nhớ không thể nào tốn quá một phần mười giây. Bạn có thể kiểm tra thời gian thực thi thao tác bảo vệ bộ nhớ nhờ hàm Windows API `GetTickCount()` như sau:

```cpp
// --snip--
auto startTime = GetTickCount();
protectMemory<>(...);
if (GetTickCount() - startTime >= 100)
    debuggerDetectedGoConfuseIt();
// --snip--
```

#### Kiểm tra Driver Gỡ lỗi (Checking for Debug Drivers)

Một số trình gỡ lỗi nạp các trình điều khiển chế độ nhân (kernel-mode drivers) để hỗ trợ hoạt động của chúng. Bạn có thể phát hiện loại debugger này bằng cách thử mở một handle trỏ tới driver chế độ nhân của chúng, như sau:

```cpp
bool DebuggerDriversPresent() {
    // mảng chứa tên thiết bị của các driver debugger phổ biến
    const char drivers[9][20] = {
        "\\\\.\\EXTREM", "\\\\.\\ICEEXT",
        "\\\\.\\NDBGMSG.VXD", "\\\\.\\RING0",
        "\\\\.\\SIWVID", "\\\\.\\SYSER",
        "\\\\.\\TRW", "\\\\.\\SYSERBOOT",
        "\0"
    };
    for (int i = 0; drivers[i][0] != '\0'; i++) {
        auto h = CreateFileA(drivers[i], 0, 0, 0, OPEN_EXISTING, 0, 0);
        if (h != INVALID_HANDLE_VALUE) {
            CloseHandle(h);
            return true;
        }
    }
    return false;
}
```

Có một số tên thiết bị của driver chế độ nhân phổ biến cần kiểm tra, như `\\\\.\\EXTREM` và những cái tên khác hiển thị trong mảng `drivers`. Nếu đoạn mã lấy handle này thành công, chứng tỏ có một trình gỡ lỗi đang chạy trên hệ thống. Tuy nhiên, khác với các phương pháp trước, việc mở được handle tới một trong những driver đó không phải lúc nào cũng đồng nghĩa với việc debugger đang trực tiếp đính kèm vào tiến trình bot của bạn.

### Các Kỹ thuật Chống Gỡ lỗi (Anti-Debugging Techniques)

Một khi đã phát hiện ra trình gỡ lỗi, bạn có nhiều cách để làm rối luồng điều khiển (obfuscate control flow) nhằm đánh lạc hướng hoặc cản trở người phân tích. Chẳng hạn, bạn có thể thử làm sập (crash) chính trình gỡ lỗi. Đoạn mã sau sẽ làm sập OllyDbg v1.10:

```cpp
OutputDebugString("%s%s%s%s");
```

Chuỗi `"%s%s%s%s"` chứa các ký tự định dạng (format specifiers), và OllyDbg lại truyền thẳng chuỗi đó vào hàm `printf()` mà không có tham số bổ sung nào đi kèm — đó là lý do trình gỡ lỗi bị văng sập vì lỗi đọc bộ nhớ không hợp lệ. Bạn có thể đặt đoạn mã này trong một hàm được gọi để phản ứng khi phát hiện debugger, nhưng lựa chọn này chỉ phát huy tác dụng đối với OllyDbg.

#### Gây ra Vòng lặp Vô tận Không thể Thoát (Causing an Unavoidable Infinite Loop)

Một phương pháp làm rối khác đáng thử là làm quá tải tài nguyên hệ thống cho đến khi người đang gỡ lỗi bot của bạn buộc phải đóng cả bot lẫn debugger. Hàm dưới đây thực hiện đúng mục tiêu đó:

```cpp
void SelfDestruct() {
    std::vector<char*> explosion;
    while (true)
        explosion.push_back(new char[10000]);
}
```

Vòng lặp `while` vô tận cứ thế nhồi thêm các khối nhớ mới vào `explosion` cho đến khi tiến trình cạn kiệt bộ nhớ hoặc có người phải rút phích cắm tắt máy.

#### Làm Tràn Ngăn xếp (Overflowing the Stack)

Nếu muốn thực sự khiến nhà phân tích rối trí, bạn có thể tạo ra một chuỗi các hàm rốt cuộc gây ra lỗi tràn ngăn xếp (stack overflow), nhưng theo một cách gián tiếp đầy hỗn loạn:

```cpp
#include <random>
typedef void (* _recurse)();
void recurse1(); void recurse2();
void recurse3(); void recurse4();
void recurse5();
_recurse recfuncs[5] = {
    &recurse1, &recurse2, &recurse3,
    &recurse4, &recurse5
};
void recurse1() { recfuncs[rand() % 5](); }
void recurse2() { recfuncs[(rand() % 3) + 2](); }
void recurse3() {
    if (rand() % 100 < 50) recurse1();
    else recfuncs[(rand() % 3) + 1]();
}
void recurse4() { recfuncs[rand() % 2](); }
void recurse5() {
    for (int i = 0; i < 100; i++)
        if (rand() % 50 == 1)
            recfuncs[i % 5]();
    recurse5();
}
// gọi bất kỳ hàm nào ở trên để kích hoạt lỗi tràn ngăn xếp
```

Nói ngắn gọn, các hàm này tự đệ quy chéo một cách ngẫu nhiên và vô tận cho đến khi không còn chỗ trống trên call stack. Việc gây tràn ngăn xếp một cách gián tiếp khiến nhà phân tích cực kỳ khó tạm dừng chương trình và lần ngược các lời gọi hàm trước đó trước khi kịp nhận ra chuyện gì vừa xảy ra.

#### Gây ra Màn hình Xanh BSOD (Causing a BSOD)

Nếu bạn thực sự nghiêm túc về việc làm rối và phản công, bạn thậm chí có thể kích hoạt **Màn hình Xanh Chết chóc (Blue Screen of Death — BSOD)** ngay khi phát hiện debugger. Một cách để làm điều đó là đánh dấu tiến trình bot của bạn là **tiến trình tối quan trọng (critical process)** bằng hàm API `RtlSetProcessIsCritical` (tác giả gọi tắt là `SetProcessIsCritical()`) rồi gọi `exit()`, vì Windows sẽ lập tức kích hoạt BSOD nếu một tiến trình hệ thống tối quan trọng bị chấm dứt. Dưới đây là cách thực hiện:

```cpp
void BSODBaby() {
    typedef long (WINAPI *RtlSetProcessIsCritical)
        (BOOLEAN New, BOOLEAN *Old, BOOLEAN NeedScb);
    auto ntdll = LoadLibraryA("ntdll.dll");
    if (ntdll) {
        auto SetProcessIsCritical = (RtlSetProcessIsCritical)
            GetProcAddress(ntdll, "RtlSetProcessIsCritical");
        if (SetProcessIsCritical)
            SetProcessIsCritical(1, 0, 0);
    }
}
BSODBaby();
exit(1);
```

Hoặc nếu bạn muốn "ác" hơn nữa, bạn có thể kết hợp toàn bộ như sau:

```cpp
BSODBaby();
OutputDebugString("%s%s%s%s");
recurse1();
exit(1);
```

Giả sử bạn đã triển khai tất cả các kỹ thuật vừa mô tả trong mục này (và tiến trình có đủ đặc quyền hệ thống như `SeDebugPrivilege` để gọi `RtlSetProcessIsCritical`), đoạn mã trên sẽ kích hoạt BSOD, làm sập debugger (nếu đó là OllyDbg v1.10), làm tràn ngăn xếp và thoát chương trình đang chạy. Nếu một phương pháp nào đó thất bại hoặc bị nhà phân tích vá (patch) bỏ qua, họ vẫn phải vật lộn xử lý nốt những cạm bẫy còn lại trước khi có thể tiếp tục gỡ lỗi.

---

## Đánh bại Phát hiện Dựa trên Chữ ký (Defeating Signature-Based Detection)

Ngay cả với những kỹ thuật làm rối mã tuyệt vời nhất, bạn cũng không dễ dàng đánh bại cơ chế phát hiện dựa trên chữ ký (SBD). Các kỹ sư chuyên phân tích bot và viết chữ ký là những chuyên gia cực kỳ lành nghề; làm rối mã, ở mức tốt nhất, cũng chỉ là một sự phiền toái làm chậm công việc của họ đôi chút mà thôi.

Để qua mặt SBD một cách triệt để, bạn cần **làm sai lệch chính đoạn mã phát hiện (subvert the detection code)**. Điều này đòi hỏi bạn phải nắm rõ chính xác cơ chế SBD đó vận hành ra sao. Chẳng hạn, PunkBuster sử dụng `NtQueryVirtualMemory()` để quét bộ nhớ của mọi tiến trình đang chạy nhằm tìm kiếm chữ ký. Nếu muốn vượt qua cơ chế này, bạn có thể tiêm mã (inject code) vào toàn bộ các tiến trình của PunkBuster kèm theo một hook đặt trên hàm `NtQueryVirtualMemory()`.

Khi hàm này cố truy vấn bộ nhớ từ tiến trình bot của bạn, bạn có thể trả về cho nó bất kỳ dữ liệu giả nào bạn muốn, như đoạn mã sau:

```cpp
NTSTATUS onNtQueryVirtualMemory(
    HANDLE process, PVOID baseAddress,
    MEMORY_INFORMATION_CLASS memoryInformationClass,
    PVOID buffer, ULONG numberOfBytes, PULONG numberOfBytesRead) {
    // nếu lượt quét nhắm vào chính tiến trình này, ẩn không cho thấy hook DLL
    if ((process == INVALID_HANDLE_VALUE ||
        process == GetCurrentProcess()) &&
        baseAddress >= MY_HOOK_DLL_BASE &&
        baseAddress <= MY_HOOK_DLL_BASE_PLUS_SIZE)
        return STATUS_ACCESS_DENIED; // ❶
    // nếu lượt quét nhắm vào tiến trình bot, xóa trắng vùng nhớ trả về
    auto ret = origNtQueryVirtualMemory(
        process, baseAddress,
        memoryInformationClass,
        buffer, numberOfBytes, numberOfBytesRead);
    if(GetProcessId(process) == MY_BOT_PROCESS)
        ZeroMemory(buffer, numberOfBytesRead); // ❷
    return ret;
}
```

Hàm hook `onNtQueryVirtualMemory()` này trả về `STATUS_ACCESS_DENIED` ❶ khi `NtQueryVirtualMemory()` cố truy vấn vùng nhớ của chính hook DLL, nhưng lại trả về vùng nhớ toàn số 0 (`ZeroMemory`) ❷ khi `NtQueryVirtualMemory()` cố truy vấn bộ nhớ của tiến trình bot. Sự khác biệt giữa hai cách xử lý không vì một lý do đặc biệt nào; tôi chỉ đang minh họa hai cách giúp bạn ẩn mình khỏi lời gọi hàm `NtQueryVirtualMemory()`. Nếu bạn thực sự cẩn trọng, bạn thậm chí có thể thay thế toàn bộ vùng đệm `buffer` bằng một chuỗi byte ngẫu nhiên.

Tất nhiên, phương pháp này chỉ có hiệu lực đối với cơ chế SBD diễn ra từ chế độ người dùng (user mode), như SBD trong PunkBuster hoặc VAC. Các cơ chế SBD thực thi từ trình điều khiển nhân (driver), như của ESEA, hoặc không thể đoán trước, như của Warden, không dễ gì bị qua mặt theo cách này.

Trong những trường hợp đó, bạn có thể áp dụng các biện pháp phòng ngừa nhằm triệt tiêu các chữ ký độc nhất trong bot của mình. Tuy nhiên, nếu bạn phát hành bot cho hơn một tá người dùng trở lên, việc xóa bỏ mọi đặc tính nhận dạng trở nên cực kỳ nan giải. Để đánh lạc hướng các nhà phân tích, mỗi lần phát hành một bản bot cho ai đó, bạn có thể thử kết hợp một số phương pháp sau:

- Biên dịch bot bằng một trình biên dịch (compiler) khác nhau.
- Thay đổi các thiết lập tối ưu hóa của trình biên dịch (compiler optimization settings).
- Chuyển đổi qua lại giữa quy ước gọi hàm `__fastcall` và `__cdecl`.
- Đóng gói (pack) các tệp nhị phân bằng những packer khác nhau.
- Chuyển đổi giữa liên kết tĩnh (static linking) và liên kết động (dynamic linking) đối với các thư viện thời gian chạy (runtime libraries).

Việc thay đổi các yếu tố này tạo ra mã máy assembly khác nhau cho từng người dùng, nhưng số lượng phiên bản độc nhất mà bạn có thể sản sinh theo cách đó vẫn có giới hạn. Vượt qua một ngưỡng nào đó, phương pháp này không thể mở rộng kịp theo quy mô người dùng, và rốt cuộc các hãng game sẽ thu thập đủ chữ ký cho mọi biến thể của con bot.

Ngoài làm rối mã (obfuscation) và biến đổi mã (code mutation), không có nhiều cách để đánh bại các cơ chế SBD tiên tiến. Bạn có thể tự triển khai con bot của mình bên trong một kernel driver hoặc viết một kernel-mode rootkit để ẩn giấu bot, nhưng ngay cả những phương pháp đó cũng không phải là bất khả xâm phạm.

:::note Ghi chú từ tác giả
Cuốn sách này không đi sâu vào việc lập trình bot bên trong một driver hay tự tạo một rootkit để ẩn giấu bot, vì cả hai chủ đề đều cực kỳ phức tạp. Chỉ riêng việc phát triển rootkit đã là đề tài của hàng chục cuốn sách chuyên khảo khác. Tôi khuyên bạn nên tìm đọc cuốn *The Rootkit Arsenal: Escape and Evasion in The Dark Corners of The System* của tác giả Bill Blunden (nhà xuất bản Jones & Bartlett Learning, 2009).
:::

Một số hacker game đã thử rào kín mọi ngả, hook từng hàm đọc bộ nhớ và toàn bộ API hệ thống tệp, nhưng vẫn bị tóm gọn bởi những hệ thống kiên quyết như Warden. Thực lòng mà nói, tôi khuyên bạn nên tránh xa Warden và các tựa game của Blizzard bằng mọi giá.

---

## Đánh bại Chụp Ảnh màn hình (Defeating Screenshots)

Nếu bạn chạm trán một cơ chế phát hiện sử dụng ảnh chụp màn hình làm bằng chứng bổ sung để kết tội người dùng bot, xem như bạn gặp may rồi đấy. Việc qua mặt cơ chế chụp ảnh màn hình rất đơn giản: **đừng để con bot của bạn bị nhìn thấy**.

Bạn có thể vô hiệu hóa kiểu phát hiện này bằng cách giữ cho giao diện người dùng (UI) tối giản và không tạo ra bất kỳ thay đổi hình ảnh dễ nhận biết nào lên client của game. Tuy nhiên, nếu bot của bạn bắt buộc phải có HUD hoặc các khung hiển thị UI đặc thù, cũng đừng lo — bạn hoàn toàn có thể "vừa giữ được bánh, vừa ăn được bánh". Chỉ cần bạn có thể chặn bắt được đoạn mã chụp ảnh màn hình, bạn có thể giấu nhẹm dấu vết của mình đúng lúc ảnh đang được chụp.

Chẳng hạn, trong một số phiên bản của PunkBuster, hàm Windows API `GetSystemTimeAsFileTime()` được gọi ngay trước thời điểm ảnh chụp màn hình được thực hiện. Bạn có thể gắn một hook lên hàm này để nhanh chóng ẩn giao diện UI của bot trong vài giây nhằm đảm bảo nó không lọt vào khung hình:

```cpp
void onGetSystemTimeAsFileTime(LPFILETIME systemTimeAsFileTime) {
    myBot->hideUI(2000); // ẩn giao diện UI trong 2 giây
    origGetSystemTimeAsFileTime(systemTimeAsFileTime);
}
```

Bạn chỉ cần hook hàm `GetSystemTimeAsFileTime()` bằng các kỹ thuật đã trình bày trong mục *"Hooking to Redirect Game Execution"* (Chương 8, trang 153 bản gốc), viết một hàm `hideUI()`, và gọi hàm `hideUI()` đó trước khi trả luồng thực thi về lại hàm gốc.

---

## Đánh bại Xác thực Tệp Nhị phân (Defeating Binary Validation)

Đánh bại cơ chế xác thực tệp nhị phân (binary validation) đơn giản chỉ là **không đặt hook bên trong các tệp nhị phân đặc thù của game**. Các hook dạng jump hook và IAT hook trên các hàm Windows API cực kỳ phổ biến, vì vậy bất cứ khi nào có thể, hãy cố gắng dùng những phương pháp đó thay vì đặt jump hook hoặc near-call hook trực tiếp vào tệp nhị phân của game. Trong trường hợp bạn bắt buộc phải hook trực tiếp vào mã của game, bạn vẫn có thể đánh lừa các tiến trình xác thực tệp nhị phân của anti-cheat bằng cách chặn bắt lượt quét bộ nhớ và **giả mạo dữ liệu trả về (spoof)** sao cho khớp hoàn toàn với những gì phần mềm anti-cheat kỳ vọng nhìn thấy.

Giống như SBD, cơ chế binary validation thường sử dụng `NtQueryVirtualMemory()` để quét bộ nhớ. Để đánh lừa đoạn mã xác thực, hãy bắt đầu bằng việc đặt một hook lên hàm đó. Tiếp theo, viết một hàm tương tự như sau để giả mạo dữ liệu mỗi khi `NtQueryVirtualMemory()` được gọi:

```cpp
NTSTATUS onNtQueryVirtualMemory(
    HANDLE process, PVOID baseAddress,
    MEMORY_INFORMATION_CLASS memoryInformationClass,
    PVOID buffer, ULONG numberOfBytes, PULONG numberOfBytesRead) {
    auto ret = origNtQueryVirtualMemory(
        process, baseAddress,
        memoryInformationClass,
        buffer, numberOfBytes, numberOfBytesRead);
    // đặt đoạn mã đánh lừa ở một vị trí nào đó tại đây
    return ret;
}
```

Bên trong hàm hook này, bạn sẽ cần theo dõi mọi lượt quét bộ nhớ đi ngang qua vùng nhớ đã bị một trong các hook của bạn chỉnh sửa.

:::note Ghi chú từ tác giả
Ví dụ này giả định con bot chỉ có duy nhất một hook và các biến mang tiền tố `HOOK_` đã được định nghĩa sẵn để mô tả vùng mã bị hook ghi đè.
:::

**Listing 12-2** trình bày đoạn mã giám sát lượt quét bộ nhớ đó.

```cpp
// lượt quét có đang nhắm vào tiến trình hiện tại không?
bool currentProcess =
    process == INVALID_HANDLE_VALUE ||
    process == GetCurrentProcess();
// hook có nằm trong dải địa chỉ bộ nhớ đang bị quét không?
auto endAddress = baseAddress + numberOfBytesRead - 1;
bool containsHook =
    (HOOK_START_ADDRESS >= baseAddress &&
     HOOK_START_ADDRESS <= endAddress) ||
    (HOOK_END_ADDRESS >= baseAddress &&
     HOOK_END_ADDRESS <= endAddress);
if (currentProcess && containsHook) { // ❶
    // che giấu hook
}
```
*Listing 12-2: Kiểm tra xem vùng nhớ bị hook có đang bị quét hay không (Checking whether hooked memory is being scanned)*

Khi một lượt quét bộ nhớ quét qua đoạn mã đã bị hook (làm cho cả `currentProcess` và `containsHook` cùng mang giá trị `true`), đoạn mã bên trong câu lệnh `if()` ❶ sẽ cập nhật lại vùng đệm đầu ra (`buffer`) để phản ánh đúng các byte mã gốc ban đầu. Điều này đòi hỏi bạn phải biết chính xác vị trí đoạn mã bị hook nằm ở đâu bên trong khối nhớ đang bị quét, có tính đến cả tình huống khối quét chỉ bao phủ một phần (subset) của vùng mã bị hook.

Vì vậy, nếu `baseAddress` đánh dấu địa chỉ nơi lượt quét bắt đầu, `HOOK_START_ADDRESS` đánh dấu điểm bắt đầu của đoạn mã bị sửa, `endAddress` đánh dấu địa chỉ kết thúc lượt quét, và `HOOK_END_ADDRESS` đánh dấu điểm kết thúc của đoạn mã bị sửa, bạn có thể dùng một phép toán đơn giản để tính xem phần nào của đoạn mã bị sửa đang nằm ở vị trí nào trong vùng đệm. Bạn thực hiện điều này như sau, sử dụng `writeStart` để lưu độ dời (offset) của vùng mã bị sửa trong vùng đệm quét và `readStart` để lưu độ dời của vùng đệm quét tính tương đối từ vùng mã bị sửa (đề phòng trường hợp lượt quét bắt đầu ngay giữa đoạn mã bị hook):

```cpp
int readStart, writeStart;
if (HOOK_START_ADDRESS >= baseAddress) {
    readStart = 0;
    writeStart = HOOK_START_ADDRESS - baseAddress;
} else {
    readStart = baseAddress - HOOK_START_ADDRESS;
    writeStart = baseAddress;
}

int readEnd;
if (HOOK_END_ADDRESS <= endAddress)
    readEnd = HOOK_LENGTH - readStart - 1;
else
    readEnd = endAddress - HOOK_START_ADDRESS;
```

Một khi đã tính được cần phải thay thế bao nhiêu byte, đặt chúng vào đâu và lấy từ đâu, bạn có thể hoàn tất việc giả mạo chỉ với ba dòng mã:

```cpp
char* replaceBuffer = (char*)buffer;
for ( ; readStart <= readEnd; readStart++, writeStart++)
    replaceBuffer[writeStart] = HOOK_ORIG_DATA[readStart];
```

Khi lắp ghép hoàn chỉnh lại, toàn bộ hàm hook trông như sau:

```cpp
NTSTATUS onNtQueryVirtualMemory(
    HANDLE process, PVOID baseAddress,
    MEMORY_INFORMATION_CLASS memoryInformationClass,
    PVOID buffer, ULONG numberOfBytes, PULONG numberOfBytesRead) {
    auto ret = origNtQueryVirtualMemory(
        process, baseAddress,
        memoryInformationClass,
        buffer, numberOfBytes, numberOfBytesRead);
    bool currentProcess =
        process == INVALID_HANDLE_VALUE ||
        process == GetCurrentProcess();
    auto endAddress = baseAddress + numberOfBytesRead - 1;
    bool containsHook =
        (HOOK_START_ADDRESS >= baseAddress &&
         HOOK_START_ADDRESS <= endAddress) ||
        (HOOK_END_ADDRESS >= baseAddress &&
         HOOK_END_ADDRESS <= endAddress);
    if (currentProcess && containsHook) {
        int readStart, writeStart;
        if (HOOK_START_ADDRESS >= baseAddress) {
            readStart = 0;
            writeStart = HOOK_START_ADDRESS - baseAddress;
        } else {
            readStart = baseAddress - HOOK_START_ADDRESS;
            writeStart = baseAddress;
        }

        int readEnd;
        if (HOOK_END_ADDRESS <= endAddress)
            readEnd = HOOK_LENGTH - readStart - 1;
        else
            readEnd = endAddress - HOOK_START_ADDRESS;
        char* replaceBuffer = (char*)buffer;
        for ( ; readStart <= readEnd; readStart++, writeStart++)
            replaceBuffer[writeStart] = HOOK_ORIG_DATA[readStart];
    }
    return ret;
}
```

Dĩ nhiên, nếu bạn có nhiều hook cần che giấu trước các lượt quét xác thực tệp nhị phân, bạn sẽ phải triển khai chức năng này một cách bài bản hơn để theo dõi và khôi phục dữ liệu gốc cho tất cả các vùng mã đã chỉnh sửa một cách tương ứng.

---

## Đánh bại Rootkit Anti-Cheat (Defeating an Anti-Cheat Rootkit)

GameGuard và một số bộ công cụ anti-cheat khác đi kèm các **user-mode rootkit** không chỉ phát hiện bot mà còn chủ động ngăn không cho chúng vận hành. Để đánh bại kiểu bảo vệ này, thay vì cố suy nghĩ vượt ra ngoài cái hộp ("think outside the box"), bạn có thể **sao chép nguyên cả cái hộp và làm việc bên trong bản sao đó**.

Ví dụ, nếu bạn muốn ghi dữ liệu vào bộ nhớ của một tựa game, bạn phải gọi hàm `WriteProcessMemory()`, được xuất (export) bởi `kernel32.dll`. Khi bạn gọi hàm này, nó sẽ gọi thẳng xuống `NtWriteVirtualMemory()` bên trong `ntdll.dll`. GameGuard đặt hook vào `ntdll.NtWriteVirtualMemory()` để chặn đứng thao tác ghi bộ nhớ của bạn. Thế nhưng, nếu `NtWriteVirtualMemory()` được xuất ra từ một tệp khác, chẳng hạn `ntdll_copy.dll`, thì GameGuard sẽ không hook hàm nằm trong tệp bản sao đó.

Điều đó có nghĩa là bạn có thể sao chép `ntdll.dll` và nạp động (dynamically import) tất cả các hàm bạn cần, như sau:

```cpp
// sao chép và nạp ntdll
copyFile("ntdll.dll", "ntdll_copy.dll");
auto module = LoadLibrary("ntdll_copy.dll");
// nạp động hàm NtWriteVirtualMemory
typedef NTSTATUS (WINAPI* _NtWriteVirtualMemory)
    (HANDLE, PVOID, PVOID, ULONG, PULONG);
auto myWriteVirtualMemory = (_NtWriteVirtualMemory)
    GetProcAddress(module, "NtWriteVirtualMemory");
// gọi NtWriteVirtualMemory từ bản sao sạch
myWriteVirtualMemory(process, address, data, length, &writtenlength);
```

Sau khi sao chép `ntdll.dll`, đoạn mã trên nạp `NtWriteVirtualMemory()` từ bản sao dưới tên hàm `myWriteVirtualMemory()`. Từ đó trở đi, con bot có thể dùng hàm này để thay thế cho hàm `NtWriteVirtualMemory()` gốc. Về bản chất, chúng là cùng một đoạn mã máy bên trong cùng một thư viện, chỉ khác là được nạp vào bộ nhớ dưới những cái tên khác nhau.

Tuy nhiên, việc sao chép một hàm bị phần mềm anti-cheat hook chỉ phát huy tác dụng nếu bạn gọi hàm đó tại **điểm nhập thấp nhất (lowest-level entry point)** của nó. Nếu đoạn mã trên sao chép `kernel32.dll` và nạp động hàm `WriteProcessMemory()`, rootkit của anti-cheat vẫn sẽ chặn đứng được con bot, bởi vì `kernel32_copy.dll` (thông qua Bảng Địa chỉ Nhập — IAT của nó) vẫn sẽ trỏ ngược về `ntdll.NtWriteVirtualMemory()` đã bị hook khi thực thi lời gọi `WriteProcessMemory()`.

:::concept Giải nghĩa Kỹ thuật: Tại sao sao chép `ntdll_copy.dll` lại bỏ qua được Hook ở User-mode?
Kỹ thuật nạp bản sao `ntdll_copy.dll` (trong giới bảo mật gọi là *DLL Unhooking / Dual-mapped ntdll*) hoạt động dựa trên kiến trúc phân tầng của hệ thống gọi hệ thống (System Call) trên Windows:

1. **Cấu trúc của Syscall Stub trong `ntdll.dll`**: Bên trong `ntdll.dll`, một hàm `Nt*` (như `NtWriteVirtualMemory`) không chứa logic xử lý bộ nhớ phức tạp; nó chỉ là một **stub** hợp ngữ dài khoảng vài chục byte làm nhiệm vụ nạp **System Service Number (SSN)** vào thanh ghi `EAX` rồi thực thi lệnh `syscall` (trên x64) hoặc `sysenter` / `INT 0x2E` (trên x86) để chuyển CPU từ Ring 3 sang Ring 0 (`ntoskrnl.exe`).
2. **Cách `LoadLibrary` cô lập bản sao**: Trình nạp PE của Windows (`LdrLoadDll`) dùng tên tệp/đường dẫn chuẩn để kiểm tra xem module đã được nạp trong danh sách `InLoadOrderModuleList` của PEB hay chưa. Khi bạn gọi `LoadLibrary("ntdll_copy.dll")`, Windows thấy đây là một tệp DLL mới trên đĩa và ánh xạ một vùng nhớ hoàn toàn riêng biệt cho nó (với các trang `.text` sạch nguyên bản chưa hề bị inline-hook).
3. **Tại sao `kernel32_copy.dll` thất bại**: Bảng Import Address Table (IAT) của `kernel32.dll` (và `kernel32_copy.dll`) chứa chuỗi tên DLL phụ thuộc cứng là `"ntdll.dll"` / `"api-ms-win-core-..."`. Khi Windows phân giải IAT cho `kernel32_copy.dll`, nó vẫn trỏ tới `ntdll.dll` đang nằm sẵn trong tiến trình — tức là bản đã bị GameGuard gắn hook. Chỉ khi gọi thẳng tới stub trong `ntdll_copy.dll`, lệnh `syscall` mới đi thẳng xuống nhân Windows mà không đi qua đoạn nhảy trampoline của rootkit user-mode.
:::

### Thực tế Bảo mật Kỷ nguyên Ring 0, Phần cứng DMA & Hệ điều hành (2024–2026)

Các kỹ thuật né tránh ở tầng user-mode như hook `NtQueryVirtualMemory()` hay nhân bản `ntdll_copy.dll` từng hiệu quả với các anti-cheat thế hệ 2010–2016, nhưng đã hoàn toàn lỗi thời trước kiến trúc phòng thủ đa lớp của năm 2026.

:::modern2026 Thất bại Hoàn toàn của Thủ thuật Né tránh 2016 trong Kỷ nguyên Ring 0 (2026) | status=obsolete
Toàn bộ các kỹ thuật trong mục *Defeating SBD*, *Defeating Binary Validation* (hook `NtQueryVirtualMemory`) và *Defeating an Anti-Cheat Rootkit* (nhân bản `ntdll_copy.dll` / Direct Syscalls) đều **hoàn toàn vô tác dụng** trước các hệ thống Anti-Cheat chủ lực năm **2026** như **Riot Vanguard**, **Easy Anti-Cheat (EOS)**, **BattlEye**, **Call of Duty RICOCHET**, **FACEIT Anti-Cheat**, và **EA Javelin**:

1. **Quét trực tiếp từ Nhân Windows (Ring 0) & Hypervisor**:
   - Các bộ Anti-Cheat hiện đại không bao giờ gọi `NtQueryVirtualMemory` từ user-mode để rồi bị hook đánh lừa. Driver Ring 0 của chúng đọc trực tiếp bộ nhớ tiến trình qua API nhân (`MmCopyVirtualMemory`), tự chuyển đổi ngữ cảnh bảng trang (`KeStackAttachProcess` / thao tác trực tiếp thanh ghi `CR3`), hoặc thậm chí quét bộ nhớ vật lý (Physical Memory Walk) và dùng cơ chế ảo hóa **EPT (Extended Page Tables)** từ Hypervisor. Mọi hook đặt trong user-mode hoàn toàn vô hình và vô nghĩa đối với luồng quét từ Ring 0.
2. **Khóa chặt Truy cập Bộ nhớ với `ObRegisterCallbacks`**:
   - Ngay khi một tiến trình ngoài (kể cả khi dùng `ntdll_copy.dll`) gọi `NtOpenProcess` hoặc `NtWriteVirtualMemory` nhắm vào game, driver Anti-Cheat chặn yêu cầu ở tầng nhân thông qua `ObRegisterCallbacks` và tước sạch quyền `PROCESS_VM_READ` / `PROCESS_VM_WRITE` trên handle trước khi lệnh `syscall` kịp trả về kết quả thành công.
3. **Phát hiện `ntdll` Nhân bản & Direct Syscalls**:
   - Việc nạp `ntdll_copy.dll` (hoặc ánh xạ `KnownDlls\ntdll.dll` thứ hai) bị phát hiện tức thì thông qua callback `PsSetLoadImageNotifyRoutine` trong nhân và kiểm tra cây **VAD (Virtual Address Descriptor)** để tìm các vùng ánh xạ `SEC_IMAGE` bất thường mang chữ ký của `ntdll`.
   - Ngay cả khi hacker tự viết **Direct Syscalls** (tự nhúng lệnh `syscall` vào mã bot để bỏ qua cả `ntdll_copy.dll`), nhân Windows và driver Anti-Cheat vẫn bắt gọn bằng hai cơ chế: **`ProcessInstrumentationCallback`** (kiểm tra địa chỉ trả về `RIP` sau mỗi lần `syscall` xem có nằm trong dải địa chỉ hợp lệ của `ntdll.dll` / `win32u.dll` đã đăng ký hay không) và **NMI (Non-Maskable Interrupt) Stack Walk** (đóng băng luồng bất chợt để kiểm tra Call Stack xem luồng có đang chạy trên vùng nhớ unbacked / không thuộc module hợp lệ hay không).
4. **Làm rối & Ảo hóa Mã lệnh Cấp cao (Byfron Hyperion)**:
   - Ngay cả ở tầng user-mode bên trong tiến trình game, các nền tảng hiện đại như **Byfron Hyperion** (Roblox) sử dụng kỹ thuật làm rối mã lệnh động, biến đổi luồng điều khiển (control-flow flattening), mã hóa con trỏ và máy ảo hóa (code virtualization) liên tục kiểm tra tính toàn vẹn của chính trình bảo vệ, khiến việc phân tích tĩnh hay đặt hook vào routine kiểm tra gần như bất khả thi.
:::

:::modern2026 Cuộc chiến Phần cứng PCIe DMA & Đòn Phản công UEFI / IOMMU (2025–2026) | status=obsolete
Khi cánh cửa phần mềm (Ring 3 và Ring 0) bị siết chặt bởi KPP/PatchGuard và driver Anti-Cheat, cộng đồng phát triển cheat cao cấp chuyển sang sử dụng **phần cứng PCIe DMA (Direct Memory Access)**:

- **Cơ chế tấn công 2-PC DMA**: Kẻ gian lận cắm một bo mạch **FPGA** (như Screamer, CaptainDMA, LambdaConcept) vào khe **PCIe** trên máy chơi game (Gaming PC) và nối dây sang một máy tính thứ hai (Radar/Cheat PC). Thông qua giao thức DMA trên bus PCIe, thẻ FPGA đọc thẳng bộ nhớ RAM vật lý mà **không cần chạy bất kỳ tiến trình, driver hay handle nào trên Windows**, khiến các phương pháp quét tiến trình hoặc `ObRegisterCallbacks` truyền thống gần như "mù" hoàn toàn; cheat chạy trên PC thứ hai rồi vẽ ESP lên màn hình Gaming PC qua thiết bị trộn HDMI (fuser) và giả lập chuột qua bộ điều khiển phần cứng (như KMBox).
- **Đòn phản công Phần cứng/Firmware (2025–2026)**: Để dập tắt làn sóng DMA, các hệ thống như **Riot Vanguard**, **FACEIT AC**, **RICOCHET** và **EA Javelin** vào giai đoạn 2025–2026 đã áp dụng các yêu cầu bảo mật nền tảng bắt buộc ở mức BIOS/UEFI:
  - **Bắt buộc bật UEFI Secure Boot & TPM 2.0**: Đảm bảo chuỗi khởi động không bị chèn Bootkit/DXE driver giả mạo trước khi hệ điều hành và driver Anti-Cheat nạp lên.
  - **Bắt buộc bật VBS / HVCI (Memory Integrity)**: Ngăn chặn việc nạp driver chưa ký hoặc driver lỗ hổng (BYOVD — *Bring Your Own Vulnerable Driver*) để tắt bảo vệ nhân.
  - **Kích hoạt IOMMU (Intel VT-d / AMD-Vi — Kernel DMA Protection)**: Đây là đòn chí mạng đánh thẳng vào phần cứng DMA. Khi **IOMMU (DMA Remapping)** được kích hoạt ở mức phần cứng, mọi thiết bị PCIe chỉ được phép truy cập vào dải địa chỉ vật lý đã được hệ điều hành cấp phép riêng cho driver của thiết bị đó — thẻ FPGA giả mạo (thường spoof VID/PID thành card mạng Wi-Fi hoặc card âm thanh) sẽ bị bộ điều khiển IOMMU phần cứng chặn đứng mọi lệnh đọc trái phép vào vùng RAM chứa tiến trình game. Đồng thời, driver Anti-Cheat chủ động quét PCIe Configuration Space, thanh ghi BAR, cấu hình bất thường của firmware FPGA và các lỗi thiết bị giả danh để gắn cờ khóa vĩnh viễn.
:::

:::modern2026 Bối cảnh Hệ điều hành Hậu Sự cố CrowdStrike (Tháng 7/2024 – 2026) | status=obsolete
Sự cố kỹ thuật toàn cầu vào **tháng 7/2024** do bản cập nhật lỗi của driver nhân `CSagent.sys` thuộc **CrowdStrike Falcon** đã làm sập khoảng 8,5 triệu máy Windows (BSOD hàng loạt tại sân bay, bệnh viện, ngân hàng). Biến cố này trở thành bước ngoặt định hình lại toàn bộ cuộc tranh luận về quyền truy cập **Ring 0** trên Windows:

- **Windows Resiliency Initiative (WRI) của Microsoft**: Từ cuối năm 2024 sang 2025–2026, Microsoft phối hợp với các hãng bảo mật doanh nghiệp triển khai sáng kiến **Windows Resiliency Initiative** nhằm cung cấp các API an toàn ở tầng **User-mode** (tách bộ xử lý của phần mềm diệt virus / EDR ra khỏi nhân Windows để một lỗi phần mềm bảo mật không thể gây BSOD toàn hệ thống).
- **Cuộc tranh luận về Kernel Anti-Cheat & Xu hướng Pre-Check / On-Demand**: Việc các hãng bảo mật doanh nghiệp bắt đầu rời bỏ Ring 0 đã làm dấy lên làn sóng chỉ trích mạnh mẽ đối với các hãng game vẫn yêu cầu cài driver Anti-Cheat chạy thường trực từ khi khởi động máy (boot-time kernel driver như Riot Vanguard). Đáp lại áp lực về tính ổn định và bảo mật hệ điều hành, từ năm 2025–2026, Riot Games cùng các đội ngũ kỹ thuật Anti-Cheat bắt đầu thử nghiệm và định hướng chuyển dịch kiến trúc (như mô hình *Vanguard Pre-Check / on-demand* trên các bản **Windows 11 25H2+** được cấu hình đầy đủ bảo mật phần cứng Secure Boot, TPM 2.0, HVCI/VBS và IOMMU) — khi phần cứng và hệ điều hành đã tự đảm bảo tính toàn vẹn nền tảng, Anti-Cheat có thể giảm thời gian tồn tại trong nhân hoặc chỉ kích hoạt xác thực theo phiên thay vì buộc phải chạy driver boot-time 24/7. Tuy vậy, với đa số cấu hình Windows chưa chuẩn hóa đồng bộ, Ring 0 Anti-Cheat vẫn là tuyến phòng thủ mặc định tại thời điểm 2026.
:::

---

## Đánh bại Phân tích Hành vi Heuristic (Defeating Heuristics)

Bên cạnh tất cả các cơ chế phát hiện tinh vi phía client mà chúng ta vừa thảo luận, các công ty game còn triển khai **phân tích hành vi heuristic phía máy chủ (server-side heuristics)** có khả năng phát hiện bot đơn thuần bằng cách giám sát hành vi của người chơi. Những hệ thống này học cách phân biệt giữa hành vi của con người và hành vi của chương trình tự động thông qua các **thuật toán học máy (machine-learning algorithms)**. Quy trình ra quyết định của chúng thường nằm ẩn bên trong hệ thống và khó mà diễn giải rạch ròi theo logic thông thường của con người, nên rất khó chỉ đích danh những đặc trưng lối chơi nào sẽ dẫn đến việc bị phát hiện.

Tuy nhiên, bạn không cần phải biết thuật toán đó vận hành chi tiết ra sao để đánh lừa nó; con bot của bạn chỉ cần **hành xử giống một con người**. Dưới đây là một số hành vi phổ biến tạo ra sự khác biệt rõ rệt giữa người thật và bot:

- **Khoảng nghỉ giữa các hành động (Intervals between actions)**: Nhiều con bot thực hiện hành động nhanh đến mức phi lý hoặc theo những khoảng thời gian đều tăm tắp. Bot sẽ trông giống người thật hơn nếu nó có một khoảng thời gian nghỉ (cooldown) hợp lý giữa các thao tác. Chúng cũng cần có một dạng ngẫu nhiên hóa (randomization) nào đó để tránh lặp đi lặp lại một hành động ở tốc độ không đổi.
- **Lặp lại đường đi (Path repetition)**: Những con bot chuyên farm quái tự động thường đi theo một danh sách tọa độ (waypoint) được lập trình sẵn để tiêu diệt sinh vật. Các danh sách waypoint này thường chính xác một cách thái quá, chỉ định từng vị trí chuẩn tới từng pixel. Ngược lại, con người di chuyển theo cách khó đoán hơn và bước qua nhiều điểm tọa độ khác nhau trên đường tới một khu vực quen thuộc. Để mô phỏng hành vi này, bot có thể đi tới một điểm ngẫu nhiên nằm trong một bán kính nhất định xung quanh tọa độ mục tiêu, thay vì bước đúng vào chính tọa độ mục tiêu đó. Ngoài ra, nếu bot xáo trộn ngẫu nhiên thứ tự ghé thăm các điểm mục tiêu, sự đa dạng trong lộ trình di chuyển của nó sẽ tăng lên đáng kể.
- **Thời lượng chơi phi thực tế (Unrealistic play)**: Một số người dùng bot treo máy cày cuốc tại cùng một địa điểm suốt hàng trăm giờ liên tục, nhưng con người không thể nào chơi game lâu đến vậy. Hãy khuyến cáo người dùng của bạn không nên chạy bot quá tám tiếng mỗi phiên, và cảnh báo họ rằng việc lặp đi lặp lại cùng một thao tác trong suốt bảy ngày liền chắc chắn sẽ kích hoạt còi báo động của hệ thống heuristic.
- **Độ chính xác hoàn hảo (Perfect accuracy)**: Bot có thể bắn trúng hàng nghìn phát headshot liên tiếp mà không phí một viên đạn thừa nào, hoặc tung chuẩn xác mọi kỹ năng định hướng (skill shot) với độ ổn định tuyệt đối. Nhưng con người gần như bất khả thi để làm được điều tương tự, vì vậy một con bot thông minh nên cố tình bắn trượt hoặc thao tác lệch lạc vào những thời điểm nhất định.

Đây chỉ là vài ví dụ điển hình, nhưng nhìn chung, bạn có thể lách qua các bước kiểm tra heuristic chỉ bằng tư duy thông thường hợp lý (common sense). Đừng để bot làm những điều mà một người chơi bình thường không thể làm, và đừng để bot lặp đi lặp lại duy nhất một công việc trong thời gian quá dài.

:::modern2026 Trí tuệ Nhân tạo Phân tích Hành vi phía Máy chủ (Behavioral ML — VACNet 3.0 / VAC Live / Anybrain) | status=obsolete
Lời khuyên năm 2016 rằng *"chỉ cần thêm độ trễ ngẫu nhiên, đường đi ngẫu nhiên và cố tình bắn trượt là qua mặt được heuristic"* đã trở nên **quá ngây thơ trước thế hệ AI Học sâu (Deep Learning) phân tích hành vi năm 2026**:

1. **Từ thống kê đơn giản sang Chuỗi thời gian (Time-Series Deep Learning)**:
   - Các hệ thống như **VACNet 3.0** và **VAC Live** của Valve trên *Counter-Strike 2* (cùng với giải pháp chuyên biệt như **Anybrain** — phân tích dấu vân tay hành vi vi mô từ dữ liệu chuột/bàn phím) không kiểm tra các ngưỡng tĩnh như *"tỷ lệ headshot > 90%"* hay *"chơi > 8 tiếng"*. Thay vào đó, mạng nơ-ron học sâu phía máy chủ tiếp nhận dữ liệu chuỗi thời gian theo từng tick (góc nhìn pitch/yaw, gia tốc góc, vi chỉnh tâm ngắm vài chục mili-giây trước và sau khi bóp cò, độ trễ phản xạ trước kích thích thị giác) và tính toán các chỉ số xác suất như **`hitChance`** (xác suất bắn trúng hợp lý) hay **`suspicionChance`** (xác suất bất thường).
   - Một con bot aimbot dù có cài thêm đường cong Bezier làm mượt (smoothing) hay cố tình bắn trượt 30% số phát vẫn bộc lộ sự bất nhất ở cấp độ vi mô (ví dụ: phổ tần số rung tay của cơ học cổ tay người thật, phản ứng dừng tâm đột ngột khi mục tiêu vừa xuất hiện ở khung hình kế tiếp, hoặc phân phối sai số không tuân theo quy luật Fitts's Law của con người).
2. **Bắt gọn cả Bot AI Vision không chạm vào RAM**:
   - Đáng chú ý nhất, làn sóng cheat mới dùng **AI Vision (YOLO/TensorRT)** chạy trên PC thứ hai qua **Capture Card** kết hợp bộ giả lập chuột phần cứng (**KMBox / Arduino**) hoàn toàn không đọc hay ghi một byte RAM nào trên máy chơi game. Trước kịch bản "không chạm bộ nhớ" này, chính **Behavioral ML phía máy chủ** (như VACNet 3.0 / Anybrain / RICOCHET behavioral engine) là vũ khí chủ lực để phát hiện những chuyển động tâm ngắm phi nhân tính, phản ứng khóa mục tiêu xuyên khói/tường, hoặc sự đồng nhất nhân tạo trong chuỗi dữ liệu đầu vào — chứng minh rằng ngay cả khi ẩn mình tuyệt đối ở tầng bộ nhớ lẫn phần cứng, hành vi bất thường trên máy chủ vẫn có thể tự tố cáo chính nó.
:::

---

## Lời kết (Closing Thoughts)

Hacker game và các nhà phát triển game luôn bị cuốn vào một cuộc đấu trí không hồi kết. Giới hacker sẽ tiếp tục tìm ra những cách thức mới để qua mặt hệ thống phát hiện, và các nhà phát triển cũng sẽ liên tục tìm ra những phương pháp tối tân hơn để phát hiện họ. Tuy nhiên, nếu bạn đủ quyết tâm, những kiến thức nền tảng trong chương này sẽ giúp bạn hiểu rõ cách hoạt động và tư duy đối đầu với bất kỳ phần mềm anti-cheat nào mà bạn chạm trán.
