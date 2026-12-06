# Chương 10: Hack Phản Hồi Tức Thì (Responsive Hacks)

Một game thủ trung bình có thời gian phản xạ khoảng 250 mili-giây, tức một phần tư giây. Các tuyển thủ chuyên nghiệp đạt trung bình một phần năm giây, và một số người có thể phản ứng nhanh tới một phần sáu giây. Tuy nhiên, những con số này chỉ dựa trên các bài kiểm tra trực tuyến đo lường phản xạ của người chơi trước những sự kiện đơn lẻ và có thể dự đoán trước. Trong thực tế chiến đấu của một tựa game, người chơi phải phản ứng đồng thời trước hàng tá sự kiện khác nhau như tụt máu, kỹ năng định hướng (skill shot) đang bay tới, chiêu thức vừa hết thời gian hồi (cooldown), đòn đánh của kẻ địch và vô số tình huống khác. Chỉ những game thủ cực kỳ lão luyện mới duy trì được tốc độ phản xạ một phần tư hay một phần năm giây trong môi trường biến động liên tục như vậy; cách duy nhất để nhanh hơn nữa là trở thành một chiếc máy tính.

Trong chương này, bạn sẽ học cách chế tạo những con bot phản ứng nhanh hơn bất kỳ người chơi nào. Trước tiên, tôi sẽ giới thiệu một số mẫu mã (code pattern) mà bạn có thể tích hợp vào bot để phát hiện thời điểm các sự kiện nhất định xảy ra trong game. Tiếp theo, bạn sẽ học cách làm cho bot tự động di chuyển nhân vật, hồi máu hoặc tung phép thuật. Sau khi đã nắm vững các kỹ thuật nền tảng đó, tôi sẽ hướng dẫn bạn kết nối chúng lại với nhau để xây dựng nên một số kiểu hack phản hồi tức thì (responsive hack) phổ biến và mạnh mẽ nhất.

---

## Quan sát Sự kiện trong Game (Observing Game Events)

Chỉ trong vài giây chơi game, hầu hết mọi người đều có thể đưa ra các nhận định thiết yếu về môi trường xung quanh. Bạn dễ dàng nhìn thấy tên lửa hay đạn phép đang bay về phía nhân vật, biết khi nào máu tụt quá thấp và nhận ra khi nào kỹ năng đã sẵn sàng sử dụng lại. Thế nhưng đối với một con bot, những quan sát tưởng chừng rất trực quan này lại không hề đơn giản. Bot buộc phải phát hiện từng sự kiện bằng cách tìm kiếm sự thay đổi trong bộ nhớ, nhận diện các dấu hiệu thị giác (visual cues) hoặc chặn bắt lưu lượng mạng (intercepting network traffic).

### Theo dõi Bộ nhớ (Monitoring Memory)

Để phát hiện các sự kiện đơn giản, chẳng hạn như thanh máu của bạn giảm xuống mức thấp, bạn có thể lập trình cho bot đọc định kỳ giá trị máu từ bộ nhớ rồi so sánh với một ngưỡng tối thiểu chấp nhận được, như minh họa trong **Listing 10-1**.

```cpp
// thực hiện đoạn mã này mỗi 10 mili-giây (100 lần một giây)
auto health = readMemory<int>(HEALTH_ADDRESS);
if (health <= 500) {
    // mã xử lý để ra lệnh cho bot phản ứng
}
```
*Listing 10-1: Câu lệnh `if` kiểm tra lượng máu*

Khi đã có địa chỉ bộ nhớ lưu lượng máu của nhân vật, bạn có thể kiểm tra giá trị tại đó thường xuyên tùy ý; chu kỳ mỗi 10 mili-giây thường là một tần suất hợp lý. (Hãy lật lại Chương 1 nếu bạn cần ôn lại cách định vị các giá trị trong bộ nhớ.) Một khi lượng máu giảm xuống dưới ngưỡng định sẵn, bạn sẽ muốn kích hoạt đoạn mã phản ứng để tung phép hồi máu hoặc uống bình thuốc. Tôi sẽ bàn về cách thực hiện các hành động đó ở phần sau của chương.

Nếu bạn muốn bot thu thập được thông tin chi tiết hơn và có khả năng đưa ra nhiều kiểu phản ứng đa dạng hơn, bạn có thể lập trình cho nó phản ứng trước *bất kỳ* sự thay đổi nào của lượng máu, thay vì chỉ đợi tới khi tụt qua một ngưỡng cố định. Để làm điều đó, hãy sửa đổi đoạn mã ở **Listing 10-1** để so sánh lượng máu hiện tại với giá trị mà bạn có ở lần thực thi trước đó, như sau:

```cpp
// vẫn thực hiện mỗi 10 mili-giây
static int previousHealth = 0;
auto health = readMemory<int>(HEALTH_ADDRESS);
if (health != previousHealth) {
    if (health > previousHealth) {
        // phản ứng khi máu tăng
    } else {
        // phản ứng khi máu giảm
    }
    previousHealth = health;
}
```

Lúc này, đoạn mã sử dụng một biến tĩnh (`static`) tên là `previousHealth` để theo dõi giá trị của `health` ở vòng lặp trước. Nếu `previousHealth` và `health` khác nhau, bot không chỉ phản ứng trước sự biến động của lượng máu mà còn phân biệt được cách phản ứng riêng khi máu tăng hoặc máu giảm. Đây là kỹ thuật đơn giản nhất và cũng phổ biến nhất để phản ứng trước các thay đổi trạng thái trong game. Chỉ cần có đúng địa chỉ bộ nhớ, bạn có thể áp dụng mẫu mã này để quan sát sự biến đổi của máu, năng lượng (mana), thời gian hồi chiêu và hàng loạt thông tin sống còn khác.

:::concept Giải nghĩa Kỹ thuật: Polling Bộ nhớ vs Hook Sự kiện (Event-Driven)
Cách đọc lặp đi lặp lại mỗi 10 ms trong **Listing 10-1** thuộc mô hình **Polling (thăm dò định kỳ)**, đối lập hoàn toàn với mô hình **Event-Driven (hướng sự kiện)** sử dụng Hook:

1. **Cơ chế Polling (`while` + `Sleep(10)`)**:
   - **Nguyên lý**: Bot chủ động hỏi bộ nhớ theo chu kỳ cố định (`10 ms` $\approx 100\text{ Hz}$) để kiểm tra xem dữ liệu (`health`, `mana`, `cooldown`) có thay đổi so với lần đọc trước hay không.
   - **Ưu điểm**: Dễ triển khai từ tiến trình bên ngoài (external bot) thông qua `ReadProcessMemory` hoặc driver; không cần sửa đổi mã thực thi (`.text`) của game nên ít đụng chạm trực tiếp tới cơ chế kiểm tra toàn vẹn mã nguồn (code integrity).
   - **Nhược điểm**: Tồn tại **độ trễ lấy mẫu (sampling latency)** tối đa lên tới 1 chu kỳ polling (ví dụ 10 ms) hoặc bị bỏ lỡ các thay đổi chớp nhoáng diễn ra và hoàn nguyên giữa hai lần đọc. Ngoài ra, nếu polling quá dày (`1 ms` hoặc vòng lặp bận không ngủ), bot sẽ ngốn CPU/băng thông syscall không cần thiết và tạo mẫu truy cập bất thường.
2. **Cơ chế Event-Driven (Hook hàm / Breakpoint / Callback)**:
   - **Nguyên lý**: Bot gắn hook (Inline Hook, VTable Hook, hoặc VEH) trực tiếp vào hàm của game chịu trách nhiệm cập nhật giá trị hoặc xử lý gói tin (ví dụ `onHealthChange()`). Khi sự kiện thực sự xảy ra, luồng của game lập tức rẽ nhánh chạy vào hàm xử lý của bot rồi mới quay lại game.
   - **Ưu điểm**: **Độ trễ bằng 0 (zero-latency)** theo chu kỳ khung hình/mạng — phản ứng tức thì ngay tại thời điểm giá trị vừa thay đổi, đồng thời nắm được đầy đủ ngữ cảnh tham số (ai gây sát thương, loại kỹ năng gì, lượng `delta` chính xác) mà không tốn chu kỳ CPU chờ vô ích.
   - **Nhược điểm**: Yêu cầu tiêm DLL (internal) và tìm chính xác hàm đích qua dịch ngược; dễ bị phát hiện nếu Anti-Cheat kiểm tra chữ ký vùng nhớ `.text` hoặc VTable.
:::

### Phát hiện Dấu hiệu Thị giác (Detecting Visual Cues)

Máu là một đại lượng tương đối dễ kiểm tra đối với bot vì nó chỉ đơn thuần là một con số, nhưng một số yếu tố khác trong game lại phải được truyền đạt cho bot theo cách khác. Chẳng hạn, khi nhân vật bị dính hiệu ứng bất lợi (status ailment) hoặc bùa lợi (buff), cách dễ nhất để bạn nhận biết là nhìn thẳng vào biểu tượng trạng thái hiển thị trên màn hình, và điều tương tự cũng đúng với bot.

Khi việc đọc bộ nhớ là chưa đủ, bạn có thể phát hiện một số sự kiện bằng cách hook vào engine đồ họa của game và chờ game kết xuất (render) một mô hình (model) cụ thể. (Hãy tham khảo lại mục *"Applying Jump Hooks and VF Hooks to Direct3D"* ở trang 175 và *"Creating a Direct3D Wallhack"* ở trang 194 trong Chương 9 để ôn lại về hook Direct3D.) Khi mô hình đó được vẽ ra, bạn có thể xếp hàng đợi một phản ứng để thực thi ngay sau khi khung hình (frame) vẽ xong, như sau:

```cpp
// bên dưới là hook của hàm drawIndexedPrimitive
void onDrawIndexedPrimitive(...) {
    if (numVertices == EVENT_VERT && primCount == EVENT_PRIM) {
        // phản ứng, tốt nhất là sau khi việc vẽ khung hình đã hoàn tất
    }
}
```

Áp dụng đúng thủ thuật nhận dạng dấu vân tay mô hình (model-fingerprinting) như đoạn mã wallhack ở Chương 9, đoạn code này phát hiện thời điểm một mô hình cụ thể được vẽ lên màn hình và phản ứng tương ứng. Tuy nhiên, đoạn mã trên sẽ kích hoạt phản ứng ở *mọi khung hình*, điều này có thể khiến game giật lag hoặc không thể chơi được. Bạn chắc chắn sẽ cần một cơ chế thời gian chờ nội bộ (internal cooldown) để tránh spam phản ứng. Trong những trường hợp mô hình chỉ báo được vẽ liên tục (tức là không nhấp nháy), bạn thực sự có thể theo dõi nó qua từng khung hình để xác định chính xác lúc nó xuất hiện và lúc nó biến mất. Dưới đây là đoạn mã xử lý việc theo dõi đó:

```cpp
bool eventActive = false;
bool eventActiveLastFrame = false;

// bên dưới là hook của hàm drawIndexedPrimitive
void onDrawIndexedPrimitive(...) {
    if (numVertices == EVENT_VERT && primCount == EVENT_PRIM)
        eventActive = true;
}

// bên dưới là hook của hàm endScene
void onDrawFrame(...) {
    if (eventActive) {
        if (!eventActiveLastFrame) {
            // phản ứng khi mô hình sự kiện vừa xuất hiện
        }
        eventActiveLastFrame = true;
    } else {
        if (eventActiveLastFrame) {
            // phản ứng khi mô hình sự kiện vừa biến mất
        }
        eventActiveLastFrame = false;
    }
    eventActive = false;
}
```

Hàm `onDrawIndexedPrimitive()` vẫn kiểm tra xem một mô hình nhất định có được vẽ hay không, nhưng giờ đây có hai biến Boolean dùng để theo dõi việc mô hình đó có được vẽ trong khung hình hiện tại hay khung hình trước đó. Sau đó, khi khung hình đã được vẽ xong hoàn toàn, bot có thể kiểm tra hai biến này để phản ứng đúng vào thời điểm mô hình vừa xuất hiện hoặc vừa biến mất.

Phương pháp này hoạt động cực kỳ hiệu quả để phát hiện các dấu hiệu trạng thái trực quan vốn chỉ xuất hiện khi nhân vật của bạn bị choáng (stun), làm chậm (slow), trói chân (snare), trúng độc (poison), v.v. Bạn cũng có thể sử dụng nó để phát hiện khi nào kẻ địch xuất hiện và biến mất trong các tựa game MOBA và RTS, bởi những game này thường chỉ vẽ mô hình của kẻ địch khi chúng thực sự nằm trong tầm nhìn (sight range) của một đơn vị đồng minh hoặc của chính người chơi.

:::concept Giải nghĩa Kỹ thuật: Giới hạn của `GetPixel()` qua GDI/DWM
Ngoài cách hook Direct3D trong tiến trình như sách trình bày, nhiều người mới viết bot hướng thị giác từ bên ngoài (external pixel bot / triggerbot) thường thử dùng hàm Win32 GDI truyền thống là `GetPixel(hdc, x, y)` (hoặc `BitBlt` qua `GetDC(NULL)`) để đọc màu điểm ảnh trên màn hình:

```cpp
HDC hdcScreen = GetDC(NULL);
COLORREF color = GetPixel(hdcScreen, x, y);
ReleaseDC(NULL, hdcScreen);
```

Tuy nhiên, trên kiến trúc đồ họa Windows hiện đại (từ Windows Vista/7 có Aero cho tới Windows 10/11), `GetPixel()` gặp các giới hạn chí mạng:
1. **Chi phí chuyển ngữ cảnh & DWM Synchronization**: Desktop trên Windows không còn là một vùng đệm khung hình (framebuffer) GDI phẳng đơn giản mà được quản lý bởi **Desktop Window Manager (DWM)** qua Direct3D/DXGI. Mỗi lần gọi `GetPixel()`, Windows phải thực hiện lời gọi GDI (`win32k.sys`), buộc đồng bộ và sao chép bề mặt (surface) từ VRAM của GPU về RAM hệ thống chỉ để đọc đúng 4 byte màu. Một lời gọi `GetPixel()` đơn lẻ thường mất **vài mili-giây đến hàng chục mili-giây** (cực chậm: đọc một vùng $100 \times 100$ pixel bằng `GetPixel()` có thể mất hàng giây!).
2. **Xung đột với Fullscreen Exclusive & Flip Model**: Khi game chạy ở chế độ **Exclusive Fullscreen** (hoặc một số chế độ DirectX Flip Model tối ưu độ trễ), GDI `GetDC(NULL)` thường chỉ đọc thấy một màn hình đen, khung hình đóng băng cũ hoặc giá trị sai lệch.
3. **Dễ bị chặn bởi `SetWindowDisplayAffinity` / DRM**: Các cửa sổ bảo mật hoặc lớp phủ được đánh dấu chống chụp sẽ trả về màu đen hoàn toàn qua các API GDI cũ.
:::

:::modern2026 Thị giác Màn hình & Computer Vision Bots năm 2026 | status=evolved
Kỹ thuật hook `DrawIndexedPrimitive` / `EndScene` của DirectX 9 trong sách tuy vẫn đúng về mặt nguyên lý cho các game DX9 cũ, nhưng trong bối cảnh năm **2026**, hầu hết các game cạnh tranh đều đã chuyển sang **DirectX 11, DirectX 12, Vulkan** (nơi lệnh vẽ đi qua Command List đa luồng và không còn `DrawIndexedPrimitive` hay thông số `numVertices`/`primCount` cố định dễ nhận diện do GPU instancing/mesh shaders), đồng thời chịu sự giám sát nghiêm ngặt của Kernel Anti-Cheat đối với mọi hook DLL.

Do đó, nhánh phát triển **External Visual Bot / AI Bot** hiện đại không dùng `GetPixel()` cũng không hook D3D trực tiếp, mà đã tiến hóa theo hai hướng chính:
1. **API chụp màn hình tăng tốc phần cứng trên GPU (`DXGI Desktop Duplication` & `Windows.Graphics.Capture`)**:
   - **DXGI Desktop Duplication API (`IDXGIOutputDuplication`)** và **`Windows.Graphics.Capture` (WinRT WGC)** sao chép trực tiếp texture từ bộ đệm xuất hình của DWM ngay bên trong VRAM của GPU với tốc độ đạt **60–240+ FPS** và độ trễ dưới $1\text{–}3\text{ ms}$, hoàn toàn tương thích với game Borderless Windowed và Flip Model trên Windows 10/11. Dữ liệu khung hình sau đó có thể được đưa thẳng vào GPU Compute Shader hoặc CUDA/DirectML để xử lý mà không cần vòng qua GDI.
2. **Mô hình Hai Máy (Dual-PC) với Capture Card HDMI/DP + AI (YOLO / TensorRT)**:
   - Để đạt mức độ "tàng hình" tuyệt đối trước mọi Kernel Anti-Cheat trên máy chơi game (Gaming PC), hệ thống bot năm 2026 thường tách hẳn phần xử lý thị giác sang một **máy tính phụ (Radar/AI PC)**. Tín hiệu hình ảnh từ Gaming PC đi qua **Capture Card HDMI 2.1 / DisplayPort** (hoặc NDI/OBS) sang máy phụ. Máy phụ chạy các mô hình thị giác máy tính thời gian thực như **YOLOv8/v10/v11 tối ưu hóa qua TensorRT / ONNX Runtime** để nhận diện thanh máu, hiệu ứng khống chế, đầu/thân kẻ địch với độ trễ chỉ vài mili-giây mà **không chạy bất kỳ dòng code bot nào trên máy đang cài Anti-Cheat**.
:::

### Chặn bắt Lưu lượng Mạng (Intercepting Network Traffic)

Một trong những cách đáng tin cậy nhất để quan sát các sự kiện là làm y hệt như chính game client: chờ máy chủ game (game server) thông báo cho bạn biết rằng sự kiện đó đã xảy ra. Trong kiểu giao tiếp này, máy chủ game gửi các mảng byte gọi là **gói tin (packet)** qua mạng tới client thông qua socket. Các gói tin này thường được mã hóa và chứa những khối dữ liệu (blob) được tuần tự hóa (serialized) theo một định dạng độc quyền.

#### Một Hàm Phân tích Gói tin Điển hình (A Typical Packet-Parsing Function)

Để tiếp nhận và xử lý gói tin, một game client thường thực hiện quy trình tương tự như **Listing 10-2** trước khi vẽ một khung hình.

```cpp
void parseNextPacket() {
    if (!network->packetReady()) return;
    auto packet = network->getPacket();
    auto data = packet->decrypt();
    switch (data->getType()) {
        case PACKET_HEALTH_CHANGE:
            onHealthChange(data->getMessage());
            break;
        case PACKET_MANA_CHANGE:
            onManaChange(data->getMessage());
            break;
        // nhiều nhánh case khác cho các loại gói tin khác
    }
}
```
*Listing 10-2: Góc nhìn đơn giản hóa về cách một game phân tích gói tin*

Mã nguồn thực tế của từng game cụ thể có thể trông hơi khác, nhưng luồng điều khiển (control flow) luôn giống nhau: nhận gói tin, giải mã nó, xác định loại thông điệp mà nó chứa, rồi gọi tới một hàm biết cách xử lý loại thông điệp đó. Một số hacker game chọn cách chặn bắt các gói tin mạng thô (raw network packet) và tái tạo lại toàn bộ quy trình xử lý này ngay bên trong bot của họ. Kỹ thuật đó hoàn toàn khả thi, nhưng nó đòi hỏi kiến thức sâu rộng về mật mã học, sự am hiểu tường tận cách game đóng gói dữ liệu bên trong packet, khả năng thực hiện tấn công xen giữa (man-in-the-middle) trên kết nối mạng, cùng phương pháp tìm ra khóa giải mã mà game client đang sử dụng.

Hook trực tiếp vào các hàm chịu trách nhiệm xử lý gói tin *sau khi* chúng đã được giải mã và phân tích xong là một cách tiếp cận tối ưu hơn nhiều; trong **Listing 10-2**, các hàm đó chính là `onHealthChange()` và `onManaChange()`. Phương pháp này tận dụng sẵn khả năng xử lý gói tin vốn có của game, cho phép bot không cần bận tâm tới đủ loại cơ chế mạng phức tạp mà game sử dụng. Nó cũng cho phép bạn chủ động chọn lọc dữ liệu mạng cần chặn bắt, vì bạn chỉ cần hook đúng những hàm xử lý (handler) phục vụ cho mục đích của mình.

:::note Ghi chú từ tác giả
Việc chặn bắt toàn bộ gói tin đôi khi vẫn mang lại lợi thế — chẳng hạn như trong bất kỳ tựa game nào sử dụng Adobe AIR và giao tiếp qua giao thức RTMPS. Vì RTMPS được ghi chép tài liệu rất đầy đủ, bạn không cần phải dịch ngược định dạng gói tin hay cơ chế mã hóa của nó. Chương 8 giải thích rất chi tiết cách hook RTMPS.
:::

Có một vài thủ thuật giúp bạn dễ dàng tìm ra hàm phân tích (parser function) và sau cùng là câu lệnh `switch()` điều phối gói tin tới các hàm xử lý tương ứng. Phương pháp hữu ích nhất mà tôi từng áp dụng là đặt một breakpoint tại hàm mà game dùng để nhận dữ liệu từ mạng, sau đó phân tích luồng thực thi của ứng dụng mỗi khi breakpoint bị kích hoạt.

Hãy cùng đi qua cách thực hiện việc này khi gắn OllyDbg vào game mục tiêu. Trên Windows, `recv()` là hàm API dùng để nhận dữ liệu từ một socket. Từ dòng lệnh (command line) của OllyDbg, bạn có thể đặt breakpoint lên `recv()` bằng cách nhập lệnh `bp recv`. Khi breakpoint bị kích hoạt, bạn có thể leo ngược lên ngăn xếp cuộc gọi (call stack) bằng tổ hợp phím **CTRL-F9** — phím tắt của lệnh *execute until return* (thực thi cho tới khi gặp lệnh `RET`), và **F8** — phím tắt của *step over* (bước qua). Sự kết hợp này về cơ bản cho phép chương trình chạy tiếp cho tới khi hàm được gọi (`callee`) trả về cho hàm gọi nó (`caller`), giúp bạn leo từng nấc một trên call stack song hành cùng nhịp chạy của game. Ở mỗi tầng stack, bạn chỉ cần kiểm tra mã máy của từng hàm caller cho tới khi bắt gặp một hàm có cấu trúc `switch()` lớn; đó chính là hàm phân tích gói tin (packet parser).

#### Một Bộ phân tích Phức tạp hơn (A Trickier Parser)

Tuy nhiên, tùy thuộc vào kiến trúc của game, việc tìm hàm phân tích có thể không đơn giản như vậy. Hãy xem xét một game có hàm parser được viết như sau:

```cpp
packetHandlers[PACKET_HEALTH_CHANGE] = onHealthChange;
packetHandlers[PACKET_MANA_CHANGE] = onManaChange;

void parseNextPacket()
{
    if (!network->packetReady()) return;
    auto packet = network->getPacket();
    auto data = packet->decrypt();
    auto handler = packetHandlers[data->getType()];
    handler->invoke(data->getMessage());
}
```

Do hàm `parseNextPacket()` không hề có câu lệnh `switch()`, nên sẽ không có dấu hiệu rõ ràng nào để nhận diện nó trong bộ nhớ. Nếu không chú ý cực kỳ kỹ lưỡng, rất có thể bạn sẽ leo thẳng qua nó trên call stack mà không hay biết. Khi một game sử dụng kiểu hàm parser như thế này, việc cố gắng đoán xem hình dạng của hàm parser trông ra sao gần như là vô ích. Nếu không thấy bất kỳ câu lệnh `switch()` nào khi lần ngược call stack của `recv()`, bạn sẽ phải ghi chú lại mọi hàm trên call stack.

Thay vì thực thi leo ngược từng bước từ breakpoint, bạn hãy kiểm tra từng địa chỉ được đánh dấu là `RETURN` nằm bên dưới `ESP` trong khung Stack của OllyDbg. Đây là các địa chỉ trả về (return address) trỏ vào từng hàm caller của mỗi hàm callee. Tại mỗi địa chỉ trả về đó, bạn cần tìm lên phần đầu (prologue) của hàm caller trong khung Disassembly của OllyDbg và ghi lại địa chỉ của nó. Kết quả là bạn sẽ thu được danh sách toàn bộ chuỗi lời gọi hàm dẫn tới lời gọi `recv()`.

Tiếp theo, bạn lặp lại quy trình lập danh sách y hệt như vậy từ các breakpoint đặt trên một vài hàm handler của game. Bạn có thể tìm ra một hàm handler bằng cách theo dõi vùng nhớ mà hàm đó chắc chắn sẽ chạm tới. Chẳng hạn, hàm handler xử lý gói tin thay đổi máu chắc chắn sẽ cập nhật giá trị máu của bạn trong bộ nhớ. Trong OllyDbg, bạn có thể đặt một **memory breakpoint on write** (điểm dừng ghi bộ nhớ) vào địa chỉ lưu giá trị máu. Khi breakpoint này kích hoạt, điều đó có nghĩa là game vừa cập nhật giá trị máu từ bên trong một hàm handler. Cách này hiệu quả tương tự đối với hầu hết các giá trị do máy chủ kiểm soát. Máy chủ sẽ nắm quyền kiểm soát mọi giá trị tối quan trọng trong game như máu, mana, cấp độ, vật phẩm, v.v.

Một khi đã ghi lại được call stack từ `recv()` cùng với call stack từ một vài hàm handler, bạn có thể đối chiếu chéo chúng để định vị hàm parser. Ví dụ, hãy xem xét ba call stack giả định trong **Bảng 10-1**.

| Call stack của `recv()` | Call stack của `onHealthChange()` | Call stack của `onManaChange()` |
| :--- | :--- | :--- |
| `0x0BADF00D` | `0x101E1337` | `0x14141414` |
| `0x40404040` | `0x50505050` | `0x60606060` |
| **`0xDEADBEEF`** | **`0xDEADBEEF`** | **`0xDEADBEEF`** |
| **`0x30303030`** | **`0x30303030`** | **`0x30303030`** |
| **`0x20202020`** | **`0x20202020`** | **`0x20202020`** |
| **`0x10101010`** | **`0x10101010`** | **`0x10101010`** |

*Bảng 10-1: Call stack giả định cho ba hàm liên quan đến gói tin*

Các ngăn xếp này minh họa trạng thái bộ nhớ có thể trông như thế nào trong quá trình gọi tới `recv()`, cũng như tới hai hàm giả định `onHealthChange()` và `onManaChange()` của một game. Hãy để ý rằng cả ba hàm đều bắt nguồn từ một chuỗi gồm bốn lời gọi hàm chung (được in đậm). Địa chỉ chung nằm sâu nhất (gần đỉnh stack nhất), `0xDEADBEEF`, chính là địa chỉ của hàm parser. Để hình dung rõ hơn về cấu trúc này, hãy quan sát các call stack được trình bày dưới dạng sơ đồ cây như trong **Hình 10-1**.

![Hình 10-1: Sơ đồ cây của ba call stack](./assets/figures/fig-10-1.png)

Call stack của từng hàm đều phân nhánh ra từ hàm tại địa chỉ `0xDEADBEEF`, nghĩa là hàm đó đóng vai trò điểm xuất phát chung cho cả ba lời gọi. Hàm ví dụ `parseNextPacket()` chịu trách nhiệm gọi tới các hàm này, vì vậy nó bắt buộc phải là "tổ tiên chung gần nhất" (most recent common ancestor) nằm tại `0xDEADBEEF`.

:::note Ghi chú từ tác giả
Những call stack này chỉ mang tính giả định và đã được đơn giản hóa đi rất nhiều so với những gì bạn thường gặp ngoài thực tế. Call stack thực của game có thể sẽ chứa nhiều lời gọi hàm hơn thế đáng kể, và việc so sánh chúng cũng sẽ không dễ dàng như vậy.
:::

#### Hệ thống Phân tích Lai (A Hybrid Parsing System)

Biến thể thứ ba của vòng lặp phân tích gói tin có thể là sự kết hợp lai tạo giữa hai kiểu trước, tức là sử dụng câu lệnh `switch()` bên trong một hàm được gọi gián tiếp. Dưới đây là một hàm giả định khác:

```cpp
void processNextPacket()
{
    if (!network->packetReady()) return;
    auto packet = network->getPacket();
    auto data = packet->decrypt();
    dispatchPacket(data);
}

void dispatchPacket(data)
{
    switch (data->getType()) {
    case PACKET_HEALTH_CHANGE:
        processHealthChangePacket(data->getMessage());
        break;
    case PACKET_MANA_CHANGE:
        processManaChangePacket(data->getMessage());
        break;
        // nhiều nhánh case khác cho các loại dữ liệu khác
    }
}
```

Hàm `processNextPacket()` lấy một gói tin mới về rồi gọi `dispatchPacket()` để xử lý dữ liệu. Trong trường hợp này, hàm `dispatchPacket()` xuất hiện trong call stack của từng handler, nhưng lại *không* nằm trong call stack của hàm `recv()`. Hãy xem qua các ngăn xếp giả định trong **Bảng 10-2**.

| Call stack của `recv()` | Call stack của `onHealthChange()` | Call stack của `onManaChange()` |
| :--- | :--- | :--- |
| `0x0BADF00D` | `0x101E1337` | `0x14141414` |
| `0x40404040` | **`0x00ABCDEF`** | **`0x00ABCDEF`** |
| **`0xDEADBEEF`** | **`0xDEADBEEF`** | **`0xDEADBEEF`** |
| **`0x30303030`** | **`0x30303030`** | **`0x30303030`** |
| **`0x20202020`** | **`0x20202020`** | **`0x20202020`** |
| **`0x10101010`** | **`0x10101010`** | **`0x10101010`** |

*Bảng 10-2: Call stack giả định cho ba hàm liên quan đến gói tin*

Mặc dù cả ba hàm này đều có chung bốn địa chỉ đầu tiên (tính từ gốc) trong call stack của chúng, nhưng chỉ hai hàm handler mới chia sẻ thêm một địa chỉ chung nữa (một lần nữa được in đậm). Đó chính là `0x00ABCDEF`, địa chỉ của hàm `dispatchPacket()`. Một lần nữa, bạn có thể hình dung chúng dưới dạng sơ đồ cây như ở **Hình 10-2**.

![Hình 10-2: Sơ đồ cây của ba call stack trong mô hình lai](./assets/figures/fig-10-2.png)

#### Kỹ thuật Hack Bộ phân tích (A Parser Hack)

Một khi đã định vị được hàm chịu trách nhiệm điều phối (dispatch) các gói tin tới từng handler của chúng, bạn sẽ có thể phát hiện ra mọi hàm handler có thể được gọi. Bạn có thể suy luận ra chức năng của từng handler bằng cách đặt breakpoint lên nó và quan sát xem những giá trị nào thay đổi trong bộ nhớ khi nó thực thi. Sau đó, bạn chỉ việc hook vào bất kỳ handler nào mà bot cần phải phản ứng lại. (Hãy lật lại Chương 8 nếu bạn cần ôn lại cách hook các hàm này.)

Tất nhiên, có vô vàn cách thức để triển khai kiến trúc xử lý mạng trong game. Tôi không thể liệt kê hết tất cả, nhưng việc nắm được ba kỹ thuật phổ biến trên sẽ giúp bạn hiểu rõ phương pháp luận cốt lõi. Bất kể bạn đang đối mặt với tựa game nào, đặt một breakpoint tại `recv()` luôn là bước khởi đầu đúng đắn.

:::concept Giải nghĩa Kỹ thuật: Truy vết ngược Call Stack từ `recv()`/`WSARecv()` và `send()`/`WSASend()` để tìm Hàm xử lý Gói tin đã Giải mã
Trong thực tế dịch ngược game trên Windows (đặc biệt với các game dùng Winsock `ws2_32.dll` hoặc thư viện bất đồng bộ như Boost.Asio / ENet / RakNet), hàm mạng cấp thấp không chỉ có `recv()` và `send()`. Để truy vết hiệu quả từ tầng socket tới đúng tầng **plaintext (dữ liệu đã giải mã)** và **actor function**, bạn cần lưu ý:

1. **Đầy đủ các API Winsock cần kiểm tra**:
   - **Nhận dữ liệu**: Ngoài `recv()`, game hiện đại thường dùng **`WSARecv()`** (hỗ trợ Overlapped I/O / IOCP), hoặc **`recvfrom()`** / **`WSARecvFrom()`** nếu dùng giao thức UDP (rất phổ biến trong game FPS/MOBA). Nếu game chạy TLS/HTTPS, dữ liệu thô đi qua `recv()`, còn dữ liệu trước/sau giải mã đi qua `SSL_read` / `DecryptMessage` (Schannel).
   - **Gửi dữ liệu**: Tương ứng là `send()`, **`WSASend()`**, `sendto()`, **`WSASendTo()`**.
2. **Kỹ thuật Leo ngược Stack & Đối chiếu Địa chỉ Chung (LCA — Lowest Common Ancestor)**:
   - Khi breakpoint tại `WSARecv()` hoặc `WSASend()` dừng lại, thanh ghi/ngăn xếp sẽ trỏ tới buffer thô (thường đang ở dạng **encrypted + compressed**). Nếu cứ dùng **CTRL-F9 + F8** (hoặc trong **x64dbg** là **Execute till return** và **Step over**), bạn đi dần ra khỏi tầng socket (`ws2_32.dll` $\rightarrow$ `mswsock.dll` $\rightarrow$ tầng wrapper mạng của game).
   - Điểm mấu chốt khi đối chiếu call stack của `recv()` và call stack của **Memory Write Breakpoint** trên biến `Health`:
     - Nếu game nhận gói tin trên **cùng một luồng chính (single-threaded / polling loop)** như trong **Listing 10-2**, call stack của `recv()` và `onHealthChange()` sẽ giao nhau tại **hàm Parser/Dispatcher** (`0xDEADBEEF`).
     - Nếu game dùng **Network Thread riêng** để đọc socket đẩy vào hàng đợi (Thread-safe Queue), call stack của `recv()` và `onHealthChange()` sẽ **không cắt nhau** trực tiếp (một bên bắt đầu từ `CreateThread`, một bên từ `MainLoop`). Trong trường hợp đó, bạn đặt **Hardware Breakpoint on Read/Write** lên chính **bộ đệm (buffer)** nhận được từ `recv()` để bắt đúng thời điểm luồng giải mã đọc từ buffer đó, rồi tiếp tục truy vết từ hàm giải mã tới hàm `dispatchPacket()`.
   - Đối với chiều gửi (`send()` / `WSASend()`), vì hành động chơi game gần như luôn đi từ luồng logic chính hoặc bộ lập lịch gói tin gửi đi, việc đối chiếu 2–3 call stack của các hành động khác nhau (`step()`, `castSpell()`, `useItem()`) giúp tìm chính xác điểm rẽ nhánh **ngay trên lớp đóng gói/mã hóa chung** — đó chính là các **Actor Function** làm việc trực tiếp với tham số sạch (như `spellId`, `targetId`, tọa độ `x, y, z`).
:::

:::modern2026 Mạng & Gói tin 2026: Npcap, Mã hóa Luồng Hiện đại & Kiến trúc Server-Authoritative | status=evolved
Ở góc độ phân tích lưu lượng mạng và tấn công ở tầng gói tin, bối cảnh kỹ thuật năm **2026** đã thay đổi sâu sắc so với thời điểm cuốn sách được xuất bản:

1. **Thay thế `WinPcap` bằng `Npcap` (cùng Wireshark 4.x)**:
   - Bộ thư viện bắt gói tin `WinPcap` kinh điển (dựa trên NDIS 5) đã ngừng phát triển từ năm 2013 và gặp lỗi tương thích nghiêm trọng trên Windows 10/11. Từ nhiều năm nay và đến năm 2026, tiêu chuẩn bắt buộc cho mọi công cụ sniffer mạng trên Windows (bao gồm **Wireshark 4.x**, Scapy, Nmap) là **`Npcap`** — được xây dựng trên kiến trúc **NDIS 6 Light-Weight Filter (LWF)**, hỗ trợ loopback capture (`Npcap Loopback Adapter`), tăng tốc phần cứng và bảo mật phân quyền tốt hơn.
2. **Bảo mật Vận chuyển (TLS 1.3 / DTLS / Custom AEAD)**:
   - Các giao thức văn bản rõ hoặc XOR/RC4 đơn giản thời 2016 gần như biến mất. Game online năm 2026 bọc lưu lượng trong **TLS 1.3**, **DTLS / QUIC**, hoặc các bộ mã hóa xác thực **AEAD** (như ChaCha20-Poly1305, AES-GCM) kết hợp khóa phiên trao đổi động qua Diffie-Hellman (ECDHE) và chứng chỉ ghim sẵn (Certificate Pinning). Do đó, việc nghe lén từ ngoài mạng (MITM/Wireshark) mà không hook vào hàm plaintext trong tiến trình (`SSL_read`/`SSL_write` hoặc hàm sau `decrypt()`) gần như bất khả thi.
3. **Kiến trúc Server-Authoritative (Máy chủ Toàn quyền)**:
   - Trong các tựa game trực tuyến hiện đại, máy chủ giữ quyền quyết định tuyệt đối mọi trạng thái (`Server-Authoritative`):
     - Việc tự ý gửi gói tin giả mạo (packet spoofing) để buff máu, hồi chiêu, dịch chuyển hay gây sát thương không hợp lệ sẽ bị server bác bỏ ngay lập tức vì server tự tính cooldown, vị trí hợp lệ (server-side physics/line-of-sight), tốc độ thao tác tối đa (rate-limiting / sequence number / HMAC chống replay).
     - Thậm chí trong nhiều game FPS/MOBA, **Fog of War được tính trên server (Server-side Culling)**: server *không hề gửi* gói tin vị trí kẻ địch về client nếu kẻ địch chưa lọt vào tầm nhìn hợp lệ, làm vô hiệu hóa triệt để cả các bot đọc bộ nhớ lẫn bot nghe lén gói tin đối với mục tiêu ngoài tầm nhìn.
   - Tuy nhiên, việc **hook hàm xử lý gói tin sau giải mã** bên trong client (khi dữ liệu *đã được phép* gửi về) để làm responsive bot (tự né đòn ngay mili-giây gói tin vừa tới, tự giải khống chế) vẫn là kỹ thuật cực kỳ mạnh về mặt nguyên lý — miễn là bạn vượt qua được lớp bảo vệ toàn vẹn mã của Anti-Cheat.
:::

---

## Thực hiện Hành động trong Game (Performing In-Game Actions)

Trước khi một con bot có thể phản ứng lại các sự kiện, bạn phải dạy cho nó cách chơi game. Nó cần biết cách tung phép thuật, di chuyển xung quanh và kích hoạt vật phẩm. Ở khía cạnh này, bot không khác con người là mấy: bạn chỉ cần bảo cho nó biết phải nhấn những nút nào. Việc nhấn nút rất đơn giản và đủ dùng trong nhiều tình huống, nhưng ở những kịch bản tinh vi hơn, bot có thể phải giao tiếp trực tiếp trên tầng mạng và báo cho máy chủ biết hành động mà nó đang muốn thực hiện.

Để theo dõi các ví dụ trong phần này và tự mình khám phá thêm sau đó, bạn hãy mở các tệp nằm trong thư mục `GameHackingExamples/Chapter10_ResponsiveHacks/` thuộc bộ tệp tài nguyên đi kèm sách.

### Giả lập Bàn phím (Emulating the Keyboard)

Những nút bấm phổ biến nhất mà bạn thao tác trong game là các phím trên bàn phím, và có một vài cách để bạn dạy cho bot biết cách gõ phím.

#### Hàm `SendInput()`

Một phương pháp phổ biến để giả lập bàn phím là sử dụng hàm Windows API `SendInput()`. Hàm này gửi tín hiệu đầu vào bàn phím và chuột tới cửa sổ đang ở trên cùng (topmost window / foreground window), và có nguyên mẫu như sau:

```cpp
UINT SendInput(UINT inputCount, LPINPUT inputs, int size);
```

Tham số đầu tiên, `inputCount`, là số lượng sự kiện đầu vào được gửi đi. Đối với các ví dụ trong cuốn sách này, tôi sẽ luôn sử dụng giá trị `1`. Tham số thứ hai, `inputs`, là con trỏ trỏ tới một cấu trúc (hoặc một mảng các cấu trúc có độ dài khớp với `inputCount`) thuộc kiểu dữ liệu định nghĩa sẵn `INPUT`. Tham số cuối cùng là kích thước của `inputs` trong bộ nhớ, được tính theo công thức $\text{size} = \text{inputCount} \times \text{sizeof(INPUT)}$.

Cấu trúc `INPUT` cho hàm `SendInput()` biết loại đầu vào nào sắp được gửi đi, và đoạn mã dưới đây minh họa cách bạn khởi tạo một thực thể `INPUT` để nhấn phím `F1`:

```cpp
INPUT input = {0};
input.type = INPUT_KEYBOARD;
input.ki.wVk = VK_F1;
```

Để bot thực sự thực hiện thao tác *nhấn rồi nhả* phím `F1`, bạn cần gửi cấu trúc đầu vào này hai lần như sau:

```cpp
SendInput(1, &input, sizeof(input));
// đổi trạng thái đầu vào thành nhả phím (key up)
input.ki.dwFlags |= KEYEVENTF_KEYUP;
SendInput(1, &input, sizeof(input));
```

Lời gọi `SendInput()` đầu tiên nhấn phím `F1` xuống, còn lời gọi thứ hai nhả phím ra. Thao tác nhả phím xảy ra không phải vì đầu vào được gửi hai lần, mà là do lời gọi thứ hai có bật cờ `KEYEVENTF_KEYUP` trong trường cờ bàn phím của tham số `input`. Vì việc thiết lập cấu trúc `INPUT` cho dù chỉ một phím đơn cũng khá rườm rà, tốt nhất bạn nên bọc toàn bộ vào một hàm riêng. Kết quả sẽ trông tương tự như **Listing 10-3**.

```cpp
void sendKeyWithSendInput(WORD key, bool up)
{
    INPUT input = {0};
    input.type = INPUT_KEYBOARD;
    input.ki.wVk = key;
    input.ki.dwFlags = 0;
    if (up)
        input.ki.dwFlags |= KEYEVENTF_KEYUP;
    SendInput(1, &input, sizeof(input));
}

sendKeyWithSendInput(VK_F1, false); // nhấn phím
sendKeyWithSendInput(VK_F1, true);  // nhả phím
```
*Listing 10-3: Hàm bọc (wrapper) để giả lập thao tác gõ phím bằng `SendInput()`*

Hàm này khởi tạo `input` với phím được truyền vào, bật cờ `KEYEVENTF_KEYUP` nếu tham số `up` có giá trị `true`, rồi gọi hàm `SendInput()`. Điều này đồng nghĩa với việc `sendKeyWithSendInput()` bắt buộc phải được gọi lần thứ hai để gửi tín hiệu nhả phím, dù thao tác nhả phím luôn luôn cần thiết. Hàm được thiết kế tách rời như vậy là vì các tổ hợp phím có chứa phím bổ trợ (modifier key) như `Shift`, `Alt` hoặc `Ctrl` cần phải gửi theo một trình tự riêng: thao tác nhấn phím bổ trợ phải đi *trước* thao tác nhấn phím chính, nhưng thao tác nhả phím bổ trợ lại phải diễn ra *sau* thao tác nhả phím chính.

Đoạn mã sau minh họa cách bạn dùng hàm `sendKeyWithSendInput()` để ra lệnh cho bot nhấn tổ hợp phím `Shift-F1`:

```cpp
sendKeyWithSendInput(VK_LSHIFT, false); // nhấn Shift
sendKeyWithSendInput(VK_F1, false);     // nhấn F1
sendKeyWithSendInput(VK_F1, true);      // nhả F1
sendKeyWithSendInput(VK_LSHIFT, true);  // nhả Shift
```

Dù phải gọi `sendKeyWithSendInput()` tới bốn lần, cách này vẫn dễ quản lý hơn nhiều so với việc viết lại đoạn mã khởi tạo cấu trúc `INPUT` mà không có hàm bọc.

:::concept Giải nghĩa Kỹ thuật: Cách hoạt động của `SendInput()`, Virtual Key Code vs Scan Code (`KEYEVENTF_SCANCODE`)
Khi bạn gọi `SendInput()`, Windows không gửi thông điệp trực tiếp tới một cửa sổ cụ thể như `SendMessage()`. Thay vào đó, `SendInput()` đưa sự kiện vào **luồng đầu vào thô của hệ thống (Raw Input Thread — RIT)** trong phân hệ nhân `win32k.sys`, khiến hệ điều hành xử lý nó như thao tác từ thiết bị HID hướng tới cửa sổ đang giữ tiêu điểm (foreground focus).

Một điểm kỹ thuật cực kỳ quan trọng mà nhiều người mới viết bot gặp vướng mắc khi dùng **Listing 10-3** là sự khác biệt giữa **Virtual Key Code (`wVk`)** và **Hardware Scan Code (`wScan`)**:
1. **Virtual Key Code (`wVk`)**: Là mã phím trừu tượng của Windows (như `VK_F1`, `'W'`, `VK_LSHIFT`), phụ thuộc vào bố cục bàn phím (keyboard layout). Một số game sử dụng API cũ (`WM_KEYDOWN` hoặc `GetAsyncKeyState`) nhận diện tốt `wVk`, nhưng rất nhiều game 3D sử dụng **DirectInput** hoặc **Raw Input (`WM_INPUT`)** lại bỏ qua hoàn toàn `wVk` nếu thiếu **Scan Code** vật lý!
2. **Hardware Scan Code (`wScan` + `KEYEVENTF_SCANCODE`)**:
   - Scan Code là mã định danh phần cứng (ví dụ chuẩn PS/2 Set 1 / USB HID Usage) mà mạch bàn phím gửi lên cho mỗi vị trí phím vật lý (ví dụ phím `W` có scan code là `0x11`).
   - Để giả lập phím hoạt động đáng tin cậy trên các game dùng DirectInput/Raw Input, bạn phải tra Scan Code bằng hàm `MapVirtualKeyA(wVk, MAPVK_VK_TO_VSC)`, gán vào `input.ki.wScan`, và bật cờ **`KEYEVENTF_SCANCODE`** (kèm `KEYEVENTF_EXTENDEDKEY` cho các phím mở rộng như phím mũi tên, `Insert`, `Delete`, `RCtrl`):
   ```cpp
   INPUT input = {0};
   input.type = INPUT_KEYBOARD;
   input.ki.wScan = MapVirtualKeyA(VK_F1, MAPVK_VK_TO_VSC);
   input.ki.dwFlags = KEYEVENTF_SCANCODE | (up ? KEYEVENTF_KEYUP : 0);
   SendInput(1, &input, sizeof(INPUT));
   ```
3. **Lưu ý về độ trễ giữ phím**: Các game đọc trạng thái phím theo từng khung hình (polling `GetAsyncKeyState` hoặc DirectInput mỗi 16 ms) có thể bỏ sót phím nếu bạn gọi `press` và `release` liên tiếp không có khoảng nghỉ ở giữa; do đó bot thực tế luôn chèn một khoảng dừng nhỏ (ví dụ `Sleep(20)` – `50 ms` có ngẫu nhiên hóa) giữa lệnh nhấn và lệnh nhả.
:::

#### Hàm `SendMessage()`

Một phương pháp thay thế khác để gửi thao tác phím dựa vào hàm Windows API `SendMessage()`. Hàm này cho phép bạn gửi đầu vào tới *bất kỳ* cửa sổ nào — kể cả khi nó đang bị thu nhỏ (minimized) hoặc ẩn — bằng cách đẩy dữ liệu trực tiếp vào hàng đợi thông điệp (message queue) của cửa sổ đích. Lợi thế này khiến `SendMessage()` trở thành phương pháp ưa thích của nhiều hacker game, vì nó cho phép người dùng làm những công việc khác trên máy tính trong lúc bot vẫn âm thầm chơi game ở chế độ nền. Hàm `SendMessage()` có nguyên mẫu như sau:

```cpp
LRESULT SendMessage(
    HWND window,
    UINT message,
    WPARAM wparam,
    LPARAM lparam);
```

Tham số đầu tiên, `window`, là handle trỏ tới cửa sổ mà dữ liệu đầu vào sẽ được gửi đến. Tham số thứ hai, `message`, là loại thông điệp đầu vào; đối với bàn phím, tham số này nhận các giá trị `WM_KEYUP`, `WM_KEYDOWN` hoặc `WM_CHAR`. Tham số thứ ba, `wparam`, là mã phím (key code). Tham số cuối cùng, `lparam`, nên đặt là `0` khi thông điệp là `WM_KEYDOWN` và đặt là `1` cho các trường hợp còn lại. *(Lưu ý nhỏ từ bản dịch: trong đoạn ví dụ ngay dưới đây, tác giả truyền `0` cho `WM_KEYUP` ở ví dụ `F1` và truyền `1` ở ví dụ `'W'` và hàm bọc.)*

Trước khi sử dụng được hàm `SendMessage()`, bạn cần lấy được handle tới cửa sổ chính của tiến trình mục tiêu. Nếu biết trước tiêu đề của cửa sổ, bạn có thể lấy handle bằng hàm Windows API `FindWindow()` như sau:

```cpp
auto window = FindWindowA(NULL, "Title Of Game Window");
```

Khi đã có trong tay một window handle hợp lệ, lời gọi tới `SendMessage()` sẽ trông như sau:

```cpp
SendMessageA(window, WM_KEYDOWN, VK_F1, 0);
SendMessageA(window, WM_KEYUP, VK_F1, 0);
```

Lời gọi đầu tiên nhấn phím `F1`, và lời gọi thứ hai nhả phím đó ra. Tuy nhiên, hãy lưu ý rằng chuỗi lệnh này chỉ hiệu quả đối với những phím *không* nhập ký tự văn bản, chẳng hạn như `F1`, `Insert` hay `Tab`. Để ra lệnh cho bot nhấn các phím có nhập văn bản, bạn bắt buộc phải gửi thêm một thông điệp `WM_CHAR` xen vào giữa hai thông điệp nhấn và nhả. Chẳng hạn, để gõ ký tự `W`, bạn cần viết như sau:

```cpp
DWORD key = (DWORD)'W';
SendMessageA(window, WM_KEYDOWN, key, 0);
SendMessageA(window, WM_CHAR, key, 1);
SendMessageA(window, WM_KEYUP, key, 1);
```

Đoạn mã trên tạo ra một biến `key` để bạn có thể dễ dàng thay đổi phím chữ cái cần nhấn. Sau đó nó thực hiện đúng các bước tương tự ví dụ `F1`, chỉ bổ sung thêm thông điệp `WM_CHAR` ở chính giữa.

:::note Ghi chú từ tác giả
Thực chất bạn có thể chỉ gửi mỗi thông điệp `WM_CHAR` mà vẫn thu được kết quả tương tự, nhưng thông lệ tốt nhất là gửi đủ cả ba thông điệp. Nhà phát triển game có thể dễ dàng vô hiệu hóa bot bằng cách vá game để bỏ qua các thông điệp `WM_CHAR` không đi sau `WM_KEYDOWN`, thậm chí họ còn có thể dùng dấu hiệu bất thường đó để phát hiện bot và khóa tài khoản của bạn.
:::

Tương tự như kỹ thuật `SendInput()`, bạn có thể tạo một hàm bọc xung quanh cơ chế này để mã nguồn bot gọn gàng và dễ bảo trì hơn. Hàm bọc đó sẽ trông như sau:

```cpp
void sendKeyWithSendMessage(HWND window, WORD key, char letter)
{
    SendMessageA(window, WM_KEYDOWN, key, 0);
    if (letter != 0)
        SendMessageA(window, WM_CHAR, letter, 1);
    SendMessageA(window, WM_KEYUP, key, 1);
}
```

Khác với **Listing 10-3**, hàm bọc này gửi trọn vẹn cả thao tác nhấn lẫn thao tác nhả. Lý do là `SendMessage()` không thể dùng để gửi các tổ hợp phím kèm phím bổ trợ (modifier), nên sẽ không bao giờ phát sinh nhu cầu chèn thêm mã lệnh vào giữa hai lời gọi nhấn và nhả.

:::note Ghi chú từ tác giả
Tuy nhiên, vẫn có nhiều cách khác nhau để một tựa game kiểm tra xem phím bổ trợ có đang được nhấn hay không. Bạn vẫn có thể gửi phím bổ trợ tới một số game nhất định bằng cách gọi hàm `SendMessage()`, nhưng điều đó phụ thuộc hoàn toàn vào cách tựa game ấy nhận diện phím bổ trợ.
:::

Bạn có thể sử dụng hàm bọc này theo cách tương tự như hàm trong **Listing 10-3**. Chẳng hạn, đoạn mã sau gửi phím `F1` rồi tới phím `W`:

```cpp
sendKeyWithSendMessage(window, VK_F1, 0);
sendKeyWithSendMessage(window, 'W', 'W');
```

Ví dụ này, giống như toàn bộ mã `SendMessage()` tôi đã trình bày từ đầu tới giờ, chỉ đơn giản là làm cho chạy được việc. Nó có thể nhập văn bản, nhưng không thực sự gửi đi những thông điệp chuẩn chỉ hoàn toàn.

Có rất nhiều tiểu tiết bạn phải thiết lập cho đúng nếu muốn gửi những thông điệp hợp lệ 100% bằng hàm `SendMessage()`. Chẳng hạn, 16 bit đầu tiên của `lparam` phải lưu số lần phím được tự động lặp lại (repeat count) do bị giữ đè. 8 bit tiếp theo (bit 16–23) phải lưu **scan code** — mã định danh phím đặc thù theo từng nhà sản xuất bàn phím. Bit kế tiếp, bit thứ 24, chỉ được bật lên nếu phím đó nằm trên phần mở rộng của bàn phím, ví dụ cụm phím số (number pad). 4 bit tiếp theo không được tài liệu hóa (dành riêng nội bộ), và bit tiếp theo nữa (bit 29 — context code) chỉ được bật nếu phím `Alt` đang được giữ tại thời điểm phát sinh thông điệp. 2 bit cuối cùng (bit 30 và 31) là cờ trạng thái trước đó (previous state flag) và cờ trạng thái chuyển tiếp (transition state flag). Cờ trạng thái trước đó chỉ bật nếu phím đã ở trạng thái nhấn xuống từ trước, còn cờ trạng thái chuyển tiếp chỉ bật nếu phím trước đó ở trạng thái ngược lại với vị trí hiện tại của nó (tức là phím hiện đang nhả và trước đó đang nhấn, hoặc ngược lại).

Rất may là phần lớn các tựa game thông thường không hề bận tâm đến hầu hết các giá trị bit này. Thực tế là đa số phần mềm bình thường cũng chẳng kiểm tra chúng. Nếu bạn rơi vào cảnh phải điền chuẩn xác từng giá trị bit đó chỉ để bot chạy được, nghĩa là bạn đang đi sai hướng rồi. Có rất nhiều cách khác để thực hiện hành động trong game, mà phần lớn trong số đó đơn giản hơn nhiều so với việc cố gắng bắt chước chính xác hành vi của trình xử lý/điều phối bàn phím cấp nhân của hệ điều hành. Trên thực tế, đã có sẵn một hàm làm giúp bạn đúng việc đó, và tôi vừa nhắc tới nó ngay phía trên: chính là hàm `SendInput()`.

Bạn cũng có thể điều khiển chuột thông qua các hàm `SendInput()` và `SendMessage()`, nhưng tôi cực lực khuyên bạn nên tránh làm điều đó. Bất kỳ lệnh chuột nào bạn gửi đi đều sẽ tác động qua lại — và bị nhiễu loạn bởi — mọi thao tác di chuyển chuột, nhấp chuột hoặc gõ phím hợp lệ của chính người chơi. Điều tương tự cũng xảy ra với đầu vào bàn phím, nhưng rắc rối gây ra ít nghiêm trọng hơn nhiều.

:::modern2026 Giả lập Đầu vào năm 2026: Cờ `LLMHF_INJECTED`, Giả lập HID Phần cứng (KMBox / RP2040) & Phát hiện Hành vi AI | status=evolved
Việc sử dụng `SendInput()` hoặc `SendMessage()` trong các tựa game có hệ thống bảo vệ hiện đại (như Riot Vanguard, BattlEye, Easy Anti-Cheat, VAC Live) vào năm **2026** đối mặt với những rào cản triệt để:

1. **Cơ chế gắn cờ `LLMHF_INJECTED` / `LLKHF_INJECTED` của Windows**:
   - Mọi sự kiện chuột hoặc phím được tạo ra bởi hàm User-mode `SendInput()` (hoặc `mouse_event`/`keybd_event`) đều được nhân Windows tự động gắn bit cờ **`LLMHF_INJECTED`** (trong cấu trúc `MSLLHOOKSTRUCT`) hoặc **`LLKHF_INJECTED`** (trong `KBDLLHOOKSTRUCT`).
   - Game hoặc Anti-Cheat chỉ cần cài một Low-level Hook (`SetWindowsHookEx` với `WH_MOUSE_LL` / `WH_KEYBOARD_LL`) hoặc đọc trực tiếp từ Raw Input / Kernel HID Filter Driver là có thể phân biệt ngay lập tức đâu là tín hiệu vật lý từ cổng USB và đâu là tín hiệu giả lập bằng phần mềm — thậm chí **chặn bỏ (`return 1`) hoặc đánh dấu khóa tài khoản ngay lập tức**. Riêng `SendMessage()` còn dễ bị vô hiệu hóa hơn nữa vì game hiện đại đọc đầu vào trực tiếp qua Raw Input hoặc DirectInput thay vì vòng lặp thông điệp `WM_KEYDOWN`.
2. **Sự bùng nổ của Thiết bị Giả lập HID Phần cứng (KMBox, Arduino/RP2040)**:
   - Để vượt qua cờ `INJECTED` và kết hợp hoàn hảo với mô hình **Dual-PC + Capture Card**, cộng đồng phát triển bot chuyển sang dùng **vi điều khiển giả lập thiết bị USB HID vật lý** cắm trực tiếp vào cổng USB của Gaming PC:
     - **Arduino (ATmega32U4 như Leonardo/Pro Micro)**, **Raspberry Pi Pico (RP2040)** hoặc các board chuyên dụng như **KMBox B+ / KMBox Net / Makcu**: thiết bị nhận lệnh tọa độ $(dx, dy)$ hoặc mã phím qua UART/Ethernet từ bot (hoặc từ PC phụ), rồi phát ra tín hiệu **USB HID Report** y hệt một con chuột hoặc bàn phím thật. Với Windows và nhân hệ điều hành, đây 100% là phần cứng vật lý nên **không có cờ `INJECTED`**.
3. **Cuộc chạy đua Chống Giả lập HID năm 2026**:
   - Đáp trả lại làn sóng phần cứng HID, các Anti-Cheat cấp nhân hiện đại đã triển khai các lớp phòng thủ mới:
     - **Kiểm tra USB Descriptor & Đa thiết bị**: Quét `VID/PID` mặc định (ví dụ VID/PID của Arduino, RP2040, USB-Serial CH340/CP2102 đi kèm), phát hiện tình trạng có **hai con chuột cùng hoạt động đồng thời** (một chuột thật của người chơi + một thiết bị HID lạ), hoặc kiểm tra tần suất polling rate bất thường. (Một số nền tảng như Vanguard thậm chí yêu cầu ngắt kết nối hoặc chặn thiết bị thứ cấp).
     - **AI Sinh trắc học Hành vi (Server-side Behavioral Anti-Cheat)**: Cho dù tín hiệu đến từ phần cứng thật không thể phân biệt ở tầng USB, các hệ thống như **VAC Live** hay hệ thống phân tích của Riot/Activision vẫn phân tích chuỗi thời gian góc ngắm, gia tốc, đường cong Bezier, độ rung tay (micro-tremor) và thời gian phản xạ. Các bước nhảy tâm tức thì ($1\text{–}5\text{ ms}$) hay quỹ đạo tuyến tính hoàn hảo từ bot sẽ bị mô hình học máy phát hiện dù chạy trên KMBox.
:::

### Gửi Gói tin (Sending Packets)

Trước khi vẽ một khung hình, game sẽ kiểm tra đầu vào từ bàn phím và chuột. Khi nhận được đầu vào dẫn tới một hành động — chẳng hạn như di chuyển quanh bản đồ hay tung phép — game sẽ kiểm tra xem hành động đó có hợp lệ không và, nếu có, thông báo cho máy chủ game biết rằng hành động đã được thực hiện. Mã nguồn của game để kiểm tra sự kiện và báo cho máy chủ thường trông tương tự như sau:

```cpp
void processInput() {
    do {
        auto input = getNextInput();
        if (input.isKeyboard())
            processKeyboardInput(input);
        // xử lý các loại đầu vào khác (ví dụ: chuột)
    } while (!input.isEmpty());
}

void processKeyboardInput(input) {
    if (input.isKeyPress()) {
        if (input.getKey() == 'W')
            step(FORWARD);
        else if (input.getKey() == 'A')
            step(BACKWARD);
        // xử lý các phím khác (ví dụ: 'S' và 'D')
    }
}

void step(int direction) {
    if (!map->canWalkOn(player->position))
        return;
    playerMovePacket packet(direction);
    network->send(packet);
}
```
*(Lưu ý từ bản dịch: trong đoạn mã minh họa gốc ở trên, tác giả viết nhầm phím `'A'` thay cho `'S'` ứng với hướng `BACKWARD`, trong phần giải thích ngay bên dưới tác giả viết đúng là phím `W` hoặc `S`.)*

Hàm `processInput()` được gọi ở mỗi khung hình. Hàm này duyệt qua toàn bộ các đầu vào đang chờ xử lý và điều phối từng loại đầu vào tới các hàm handler tương ứng. Trong trường hợp này, khi nhận được tín hiệu bàn phím, nó được chuyển tới hàm `processKeyboardInput()`. Hàm handler này kiểm tra xem phím được nhấn là `W` hay `S`, và nếu đúng, sẽ gọi `step()` để di chuyển người chơi theo hướng tương ứng.

Vì `step()` được dùng để thực hiện một hành động, nó được gọi là một **hàm tác nhân (actor function)**. Hành vi gọi trực tiếp một actor function được gọi là **kích hoạt hành động (actuation)**. Bạn có thể gọi thẳng các actor function của game ngay từ trong bot của mình để thực thi hành động mà bỏ qua hoàn toàn tầng nhập liệu (input layer).

Tuy nhiên, trước khi có thể gọi một hàm actor, bạn cần tìm ra địa chỉ của nó. Để làm việc này, bạn có thể gắn OllyDbg vào game, mở dòng lệnh và nhập `bp send`. Lệnh này đặt một breakpoint lên hàm `send()` — hàm dùng để truyền dữ liệu qua mạng. Trong lúc chơi game, mỗi khi bạn bước đi một bước, tung phép, nhặt chiến lợi phẩm hay làm bất cứ việc gì khác, breakpoint của bạn sẽ kích hoạt và bạn có thể ghi lại từng hàm nằm trên call stack.

:::note Ghi chú từ tác giả
Game sẽ gọi tới `send()` mỗi khi bạn thực hiện bất kỳ thao tác nào trong lúc chơi. Hãy chú ý xem bạn vừa làm gì ngay trước mỗi lần breakpoint `send()` bị kích hoạt, vì điều đó sẽ cho bạn manh mối sơ bộ về hành động mà lời gọi đó đang truyền đạt tới máy chủ, và cuối cùng là biết được hàm actor bạn tìm ra đảm nhiệm chức năng gì.
:::

Một khi đã thu thập được vài call stack khác nhau, bạn có thể so sánh chúng để định vị các actor function. Để thấy cách nhận diện actor function, hãy so sánh hai call stack đã được chú thích trong **Hình 10-3**.

![Hình 10-3: Sơ đồ cây của hai call stack dẫn tới hai hàm actor](./assets/figures/fig-10-3.png)

Giống như hai ngăn xếp này, các call stack mà bạn tìm thấy thường sẽ giống hệt nhau ở phần ngọn (top), nơi chúng chia sẻ chung một vài hàm phụ trách việc truyền tải dữ liệu mạng tổng quát. Chúng cũng sẽ giống hệt nhau ở phần gốc (bottom), vì mọi lời gọi tới `send()` đều bắt nguồn từ hàm `processInput()`. Tuy nhiên, ở khoảng giữa hai vùng giống nhau đó, mỗi stack sẽ có một số hàm đặc thù riêng — và đó chính là các **actor function** mà bạn đang tìm kiếm. Thông thường, hàm cần tìm nằm ngay bên dưới cụm các hàm gọi mạng dùng chung. Trong ví dụ này, hai hàm actor chính là `step()` và `castSpell()`.

Sau một thời gian vọc vạch cùng một tựa game, bạn sẽ nắm được khoảng cách từ hàm `send()` leo ngược lên tới các actor function là bao nhiêu tầng trên stack. Chẳng hạn, ở **Hình 10-3**, các hàm actor nằm cách lời gọi `send()` ba bước gọi hàm. Biết được quy luật đó, mỗi khi breakpoint `send()` kích hoạt, bạn chỉ cần leo stack trong OllyDbg (`CTRL-F9` rồi `F8`) đúng ba lần là sẽ rơi ngay vào bên trong actor function đã gửi dữ liệu đi.

Khi đã tìm được một actor function, bạn có thể gọi nó từ bên trong một DLL được tiêm vào game. Dưới đây là cách bạn gọi hàm `step()` nếu tìm thấy nó tại địa chỉ `0xDEADBEEF`:

```cpp
typedef void _step(int direction);
auto stepActor = (_step*)0xDEADBEEF;
stepActor(FORWARD);
```

Vì bot không thể biết tên gốc của hàm này trong mã nguồn game, đoạn code gán vùng nhớ tại `0xDEADBEEF` vào một biến con trỏ hàm có tên dễ hiểu là `stepActor`. Sau đó, đoạn mã chỉ việc gọi `stepActor()` như bất kỳ hàm C++ thông thường nào khác.

Nếu bạn xác định đúng địa chỉ, nguyên mẫu hàm (prototype) và các tham số, cách này sẽ hoạt động trơn tru hoàn hảo; bạn có thể tự động hóa mọi hành động như thể đang nắm trong tay mã nguồn gốc của game vậy. Chỉ cần lưu ý một điều tối quan trọng: hãy đảm bảo bạn gọi các actor function từ **bên trong cùng luồng thực thi (thread) với game**, nếu không bạn rất dễ gặp lỗi xung đột luồng (threading issue / race condition / crash). Cách tốt nhất để đảm bảo an toàn luồng là gọi các actor function từ bên trong một hook đặt trên một hàm lớn của game như `EndScene()` của Direct3D hoặc `PeekMessage()` của Windows API, bởi những hàm này thông thường chỉ được gọi duy nhất từ luồng chính (main thread) của game.

#### Sử dụng `this` để Gọi `__thiscall` (Using `this` to Call `__thiscall`)

Nếu bạn muốn gọi một actor function vốn là hàm thành viên không tĩnh (nonstatic member function) của một lớp (class), hàm đó sẽ sử dụng quy ước gọi hàm `__thiscall`, nghĩa là bạn bắt buộc phải truyền con trỏ trỏ tới thực thể của lớp (con trỏ `this`) qua thanh ghi `ECX`. (Bạn có thể ôn lại kiến thức về quy ước gọi hàm trong mục *"Function Calls"* ở trang 94, Chương 4.) Việc truyền thực thể lớp khá thẳng thắn, nhưng trước hết bạn phải tìm ra chuỗi con trỏ (pointer chain) dẫn tới thực thể lớp đó.

Để tìm chuỗi con trỏ, bạn có thể đặt breakpoint tại actor function, chép lại giá trị thực thể lớp nằm trong thanh ghi `ECX` khi breakpoint kích hoạt, rồi ném giá trị đó vào công cụ **Pointer Scan** của Cheat Engine. Sau đó, để gọi hàm từ trong bot, bạn lần theo chuỗi con trỏ để lấy địa chỉ thực thể hiện tại trong phiên chơi, rồi dùng hợp ngữ nội tuyến (inline assembly) nạp địa chỉ đó vào `ECX` và thực hiện lệnh gọi hàm (`CALL`). Quy trình này hoạt động tương tự như cách các hàm callback của VF hook gọi ngược lại hàm gốc của chúng, đã được minh họa ở mục *"Writing a VF Table Hook"* tại trang 156 (Chương 8).

---

## Kết hợp Các mảnh ghép (Tying the Pieces Together)

Sau khi đã xây dựng xong bộ khung để quan sát sự kiện và bộ khung để thực hiện hành động, bạn có thể ghép chúng lại với nhau để tạo ra các responsive hack thực thụ. Responsive hack có rất nhiều biến thể, nhưng dưới đây là một vài ứng dụng kinh điển và phổ biến nhất.

### Tạo Bot Hồi máu Hoàn hảo (Making the Perfect Healer)

Một trong những loại bot được game thủ ưa chuộng nhất là **autohealing (tự động hồi máu)** — một dạng hack tự động thi triển phép hồi máu ngay khi lượng máu của người chơi tụt mạnh đột ngột hoặc rơi xuống dưới một ngưỡng quy định. Khi đã có cơ chế phát hiện biến động máu cùng một hàm actor dùng để tung phép, đoạn mã của một autohealer cơ bản sẽ trông như sau:

```cpp
void onHealthDecrease(int health, int delta) {
    if (health <= 500)     // máu xuống dưới 500
        castHealing();
    else if (delta >= 400) // lượng máu mất đi trong một lần quá lớn
        castHealing();
}
```

Hàm tự động hồi máu này tuy khá đơn giản nhưng hoạt động rất hiệu quả. Những hệ thống autohealer cao cấp hơn có thể chia nhiều cấp độ hồi máu khác nhau và thậm chí tự học hỏi điều chỉnh trong quá trình vận hành. Bạn sẽ được xem mã nguồn ví dụ chạy được hoàn chỉnh và lời giải thích chuyên sâu về các bộ autohealer nâng cao trong mục *"Control Theory and Game Hacking"* ở trang 222 (Chương 11).

### Kháng Các đòn Khống chế của Kẻ địch (Resisting Enemy Crowd-Control Attacks)

Các bản hack **chống khống chế (anti-crowd-control)** phát hiện những đòn tấn công khống chế đang bay tới và tự động tung ra kỹ năng làm giảm tác dụng hoặc vô hiệu hóa hoàn toàn chúng. Các đòn khống chế (crowd-control — CC) khiến người chơi bị mất quyền điều khiển theo một cách nào đó (choáng, câm lặng, trói chân...), nên việc bị kẻ địch tung chiêu này vào người luôn cực kỳ khó chịu.

Khi đã có cách phát hiện các hiệu ứng khống chế sắp tới hoặc đang tác động — chẳng hạn bằng cách nhận diện mô hình Direct3D hoặc chặn bắt gói tin đến — kết hợp với hàm actor để tung phép, bạn có thể lập trình cho bot phản ứng tức thì trước những đòn tấn công như vậy:

```cpp
void onIncomingCrowdControl() {
    // bật khiên phép để chặn đòn khống chế trước khi trúng
    castSpellShield();
}

void onReceiveCrowdControl() {
    // giải trừ hiệu ứng khống chế đã kịp có tác dụng
    castCleanse();
}
```

Hàm `onIncomingCrowdControl()` sẽ cố gắng ngăn chặn phép khống chế ngay từ đầu để nó không bao giờ chạm được vào bạn. Nếu không kịp ngăn chặn, bot có thể gọi tiếp kỹ năng trong `onReceiveCrowdControl()` để hóa giải hiệu ứng ngay lập tức.

### Tránh Lãng phí Mana (Avoiding Wasted Mana)

Các bot **luyện phép (spell trainer)** cũng rất phổ biến trong giới chơi bot. Spell trainer chờ cho tới khi thanh mana của người chơi đầy ắp rồi mới tự động tung phép nhằm cày cấp độ phép thuật hoặc chỉ số nhân vật. Điều này giúp người chơi tăng kỹ năng phép thuật cực nhanh vì họ không bao giờ bỏ phí lượng mana tự hồi phục chỉ vì bình mana đã đầy.

Khi đã có cách theo dõi sự gia tăng mana cùng hàm actor để thi triển phép, một bot luyện phép có thể dùng đoạn mã giả (pseudocode) như sau:

```cpp
void onManaIncrease(int mana, int delta) {
    if (delta >= 100) // người chơi đang uống bình mana,
        return;       // nghĩa là họ đang thực sự cần mana, hủy bỏ
    if (mana >= MAX_MANA - 10) // mana gần đầy, xả bớt một chiêu
        castManaWasteSpell();
}
```

Hàm này nhận vào lượng mana hiện tại của người chơi và phần mana vừa tăng thêm (`delta`) làm tham số. Nếu mức tăng mana vượt quá một ngưỡng lớn (ví dụ `>= 100`), bot suy đoán rằng người chơi vừa uống bình mana hoặc dùng vật phẩm hồi mana — đồng nghĩa họ đang thực sự cần giữ lại lượng mana đó để chiến đấu — nên nó sẽ không tung thêm phép thừa thãi nào. Ngược lại, nếu người chơi đang hồi phục tự nhiên tới gần đầy bình mana, hàm sẽ tung ra một phép thuật bất kỳ để nhân vật tích lũy điểm kinh nghiệm kỹ năng.

Ngoài ra còn rất nhiều responsive hack quen thuộc khác như **autoreload** để tự động nạp đạn ngay lập tức, **autododge** để tự động né đạn/kỹ năng đang lao tới, và **autocombo** để lập tức dồn sát thương vào đúng mục tiêu mà đồng minh gần đó vừa tấn công. Thực tế, giới hạn duy nhất cho số lượng responsive hack mà bạn có thể tích hợp vào một con bot chính là số lượng sự kiện mà bot có thể quan sát được trong game, nhân với số lượng phản ứng hợp lệ và hữu ích mà nó có thể gửi đi ứng với mỗi sự kiện đó.

---

## Lời kết (Closing Thoughts)

Bằng việc kết hợp kỹ thuật hook, thao túng bộ nhớ và giả lập bàn phím, bạn đã có thể bắt tay vào tạo ra những bản responsive hack đầu tiên của riêng mình. Các kỹ thuật này là cánh cửa mở đầu đưa bạn bước vào thế giới tự động hóa trong game, nhưng chúng mới chỉ là một lát cắt nhỏ của những gì bạn có thể làm được.

Chương 11 sẽ là đỉnh cao trong hành trình game hacking của bạn. Vận dụng mọi thứ bạn đã học từ đầu sách tới nay và xây dựng dựa trên nền tảng nguyên lý của responsive hack, bạn sẽ học cách tự động hóa những chuỗi hành động phức tạp và chế tạo ra một con **bot tự hành (autonomous bot)** thực thụ.

Nếu bạn cảm thấy chưa hoàn toàn sẵn sàng để tiến sâu hơn, tôi thành thật khuyên bạn nên xem lại các nội dung ở những chương trước rồi dành thời gian thực hành trong một môi trường cô lập ngay trên máy cá nhân của mình. Việc lập trình những con bot như thế này dễ hơn bạn tưởng rất nhiều, và cảm giác khi thấy nó vận hành cũng vô cùng phấn khích. Một khi đã thành thạo việc viết bot tự động hồi máu hay các responsive hack cơ bản khác, bạn sẽ sẵn sàng bước sang giai đoạn tự động hóa hoàn toàn quá trình chơi game.
