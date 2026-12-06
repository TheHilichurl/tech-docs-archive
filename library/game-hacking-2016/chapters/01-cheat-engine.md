# Chương 1: Quét bộ nhớ bằng Cheat Engine (Scanning Memory Using Cheat Engine)

Những hacker game giỏi nhất thế giới dành nhiều năm để cá nhân hóa kho vũ khí đồ sộ của mình bằng các công cụ tự xây dựng. Những bộ công cụ mạnh mẽ như vậy giúp họ phân tích game một cách mượt mà, nhanh chóng dựng bản mẫu (prototype) cho các bản hack và phát triển bot hiệu quả. Tuy nhiên, ở phần cốt lõi, mỗi bộ công cụ riêng biệt đó đều được xây dựng từ cùng một "bộ tứ quyền lực" (four-piece powerhouse): một **trình quét bộ nhớ (memory scanner)**, một **trình gỡ lỗi cấp hợp ngữ (assembler-level debugger)**, một **trình giám sát tiến trình (process monitor)** và một **trình chỉnh sửa hệ thập lục phân (hex editor)**.

Quét bộ nhớ chính là cánh cửa bước vào thế giới game hacking, và chương này sẽ hướng dẫn bạn sử dụng **Cheat Engine** — một trình quét bộ nhớ mạnh mẽ chuyên tìm kiếm trong vùng nhớ đang hoạt động của game (vốn nằm trên RAM) các giá trị như cấp độ nhân vật, lượng máu (health) hoặc tiền trong game. Trước tiên, tôi sẽ tập trung vào kỹ thuật quét bộ nhớ cơ bản, chỉnh sửa bộ nhớ và quét con trỏ (pointer scanning). Tiếp theo đó, chúng ta sẽ đi sâu vào môi trường kịch bản Lua nhúng đầy sức mạnh của Cheat Engine.

:::note Ghi chú từ tác giả
Bạn có thể tải Cheat Engine từ trang chủ <http://www.cheatengine.org/>. Hãy chú ý kỹ khi chạy trình cài đặt vì nó có thể đề nghị cài thêm một số thanh công cụ (toolbar) hoặc phần mềm đi kèm không mong muốn (bloatware). Bạn có thể bỏ chọn các tùy chọn đó nếu muốn.
:::

## Tại sao Trình quét bộ nhớ lại Quan trọng (Why Memory Scanners Are Important)

Việc nắm bắt trạng thái của game là điều tối quan trọng để tương tác với game một cách thông minh, nhưng khác với con người, phần mềm không thể xác định trạng thái của một trò chơi chỉ bằng cách nhìn vào những gì hiển thị trên màn hình. May mắn thay, ẩn sau mọi tín hiệu hình ảnh và âm thanh mà trò chơi tạo ra, bộ nhớ của máy tính luôn chứa một biểu diễn thuần túy bằng số học của trạng thái game đó — và các chương trình máy tính có thể hiểu các con số một cách dễ dàng. Hacker sử dụng trình quét bộ nhớ để tìm ra những giá trị này trong bộ nhớ, rồi trong chương trình của mình, họ đọc dữ liệu tại các vị trí đó để nắm bắt trạng thái của game.

Ví dụ, một chương trình tự động hồi máu cho người chơi khi máu tụt xuống dưới 500 cần biết cách làm hai việc: theo dõi lượng máu hiện tại của người chơi và thi triển phép hồi máu. Việc đầu tiên đòi hỏi quyền truy cập vào trạng thái của game, trong khi việc thứ hai có thể chỉ cần giả lập thao tác nhấn một phím bấm. Nếu đã biết vị trí lưu trữ lượng máu của người chơi và cách đọc bộ nhớ của game, chương trình đó sẽ trông giống như đoạn mã giả (pseudocode) dưới đây:

```cpp
// Thực hiện trong một vòng lặp nào đó
health = readMemory(game, HEALTH_LOCATION)
if (health < 500)
    pressButton(HEAL_BUTTON)
```

Trình quét bộ nhớ cho phép bạn tìm ra `HEALTH_LOCATION` để phần mềm của bạn có thể truy vấn vị trí này về sau.

## Quét bộ nhớ cơ bản (Basic Memory Scanning)

Trình quét bộ nhớ là công cụ cơ bản nhất, nhưng đồng thời cũng quan trọng nhất đối với bất kỳ ai đang theo đuổi lĩnh vực game hacking. Cũng như trong mọi chương trình khác, toàn bộ dữ liệu trong bộ nhớ của một trò chơi đều nằm tại một vị trí tuyệt đối gọi là **địa chỉ bộ nhớ (memory address)**. Nếu bạn hình dung bộ nhớ như một mảng byte cực lớn, thì một địa chỉ bộ nhớ chính là chỉ số (index) trỏ tới một giá trị trong mảng đó. Khi trình quét bộ nhớ được yêu cầu tìm một giá trị $x$ nào đó (gọi là **giá trị quét — scan value**, vì đó là giá trị bạn đang quét tìm) trong bộ nhớ của game, trình quét sẽ duyệt qua mảng byte đó để tìm bất kỳ giá trị nào bằng với $x$. Mỗi khi tìm thấy một giá trị khớp, nó sẽ thêm chỉ số (địa chỉ) của kết quả khớp đó vào danh sách kết quả.

Tuy nhiên, do kích thước khổng lồ của bộ nhớ game, giá trị $x$ có thể xuất hiện ở hàng trăm vị trí khác nhau. Hãy tưởng tượng $x$ là lượng máu của người chơi, hiện đang là 500. Biến $x$ của chúng ta lưu giữ giá trị 500, nhưng bản thân giá trị 500 không chỉ thuộc về riêng $x$, vì vậy một lần quét giá trị $x$ sẽ trả về tất cả các biến đang mang giá trị 500. Mọi địa chỉ không liên quan đến $x$ rốt cuộc chỉ là nhiễu (clutter); chúng trùng giá trị 500 với $x$ hoàn toàn do ngẫu nhiên. Để lọc bỏ những giá trị không mong muốn này, trình quét bộ nhớ cho phép bạn **quét lại (rescan)** danh sách kết quả, loại bỏ những địa chỉ không còn giữ giá trị giống với $x$ nữa — bất kể $x$ vẫn đang là 500 hay đã thay đổi.

Để các lần quét lại này đạt hiệu quả, trạng thái tổng thể của trò chơi phải có **entropy** (độ hỗn loạn / mức độ biến động) đủ lớn. Bạn làm tăng entropy bằng cách thay đổi môi trường trong game, thường bằng cách di chuyển xung quanh, tiêu diệt quái vật hoặc chuyển đổi nhân vật. Khi entropy tăng lên, các địa chỉ không liên quan sẽ ít có khả năng tiếp tục giữ cùng một giá trị một cách ngẫu nhiên, và với mức entropy đủ lớn, chỉ sau vài lần quét lại, bạn sẽ lọc sạch toàn bộ các kết quả dương tính giả (false positives) để chỉ còn lại địa chỉ thực sự của $x$.

:::concept Giải nghĩa Kỹ thuật: Bộ nhớ ảo tiến trình (Virtual Memory) & Địa chỉ động (DMA)
Trên hệ điều hành hiện đại (Windows, Linux), mỗi tiến trình game chạy trong một **không gian địa chỉ ảo (Virtual Address Space)** tách biệt hoàn toàn, được quản lý bởi **MMU (Memory Management Unit)** và bảng trang (page table) của CPU/OS. Khi trình quét bộ nhớ nói đến "địa chỉ bộ nhớ" (ví dụ `0x00F4A210`), đó là địa chỉ ảo của tiến trình đó chứ không phải địa chỉ vật lý trực tiếp trên thanh RAM. Trên Windows 32-bit, không gian user-mode thường trải từ `0x00000000` đến `0x7FFFFFFF` (2 GB, hoặc 3–4 GB với cờ LAA/WoW64); trên 64-bit, phạm vi user-mode lên tới `0x7FFFFFFFFFFF`.

Trong bộ nhớ tiến trình, dữ liệu được chia làm các vùng chính:
- **Địa chỉ tĩnh (Static Address — hiển thị màu xanh lá trong Cheat Engine):** Thường nằm trong các section dữ liệu toàn cục (`.data`, `.bss`) của chính tệp thực thi (`Game.exe`) hoặc các thư viện nạp kèm (`.dll`). Chúng được ánh xạ cố định so với địa chỉ nền của module (ví dụ `"Game.exe"+0x1A2B40`).
- **Địa chỉ động (Dynamic Memory Allocation — DMA, hiển thị màu đen):** Phần lớn đối tượng trong game (nhân vật, quái vật, vật phẩm, túi đồ) được cấp phát linh hoạt lúc chạy (runtime) trên **Heap** thông qua `malloc`, `new`, `HeapAlloc` hoặc bộ cấp phát tùy biến của game engine. Mỗi lần khởi động lại game, chuyển màn chơi hoặc hồi sinh đối tượng, hệ điều hành/allocator có thể cấp phát vùng nhớ tại một địa chỉ hoàn toàn khác. Đây là lý do bạn cần **Pointer Scanning** (sẽ học ở phần sau của chương) thay vì ghi nhớ cứng một địa chỉ màu đen.
:::

## Trình quét bộ nhớ của Cheat Engine (Cheat Engine's Memory Scanner)

Phần này sẽ đưa bạn đi tham quan các tùy chọn quét bộ nhớ của Cheat Engine, giúp bạn lần theo địa chỉ của các giá trị trạng thái game trong bộ nhớ. Tôi sẽ để bạn tự tay thử nghiệm trình quét trong bài thực hành *"Chỉnh sửa bộ nhớ cơ bản (Basic Memory Editing)"* ở phần sau; còn bây giờ, hãy mở Cheat Engine lên và quan sát xung quanh. Toàn bộ trình quét bộ nhớ được gói gọn trong cửa sổ chính của phần mềm, như minh họa trong Hình 1-1.

![Hình 1-1: Màn hình chính của Cheat Engine (Figure 1-1: Cheat Engine main screen)](./assets/figures/fig-1-1.png)

Để bắt đầu quét bộ nhớ của một trò chơi, hãy nhấp vào biểu tượng **Attach** (`①` — biểu tượng màn hình có kính lúp ở góc trên bên trái) để gắn vào một tiến trình, sau đó nhập giá trị cần quét (tức giá trị $x$ trong mô hình trình quét khái niệm ở trên) mà bạn muốn định vị vào ô giá trị (`③`). Bằng thao tác gắn vào tiến trình (attaching to a process), chúng ta đang yêu cầu Cheat Engine chuẩn bị thao tác trên tiến trình đó; trong trường hợp này, thao tác đó là quét bộ nhớ. Ngoài ra, việc chỉ định cho Cheat Engine biết kiểu quét nào cần chạy cũng rất hữu ích, như tôi sẽ trình bày ngay sau đây.

### Các kiểu quét (Scan Types)

Cheat Engine cho phép bạn chọn hai chỉ thị quét khác nhau, gọi là **Scan Type** (Kiểu quét) và **Value Type** (Kiểu giá trị) (`④`). **Scan Type** cho trình quét biết cách so sánh giá trị quét của bạn với dữ liệu trong bộ nhớ đang quét bằng một trong các kiểu quét sau:

- **Exact Value (Giá trị chính xác):** Trả về các địa chỉ trỏ tới giá trị bằng đúng với giá trị quét. Hãy chọn tùy chọn này nếu giá trị bạn đang tìm không thay đổi trong suốt quá trình quét; máu (health), năng lượng (mana) và cấp độ (level) thường rơi vào nhóm này.
- **Bigger Than (Lớn hơn):** Trả về các địa chỉ trỏ tới giá trị lớn hơn giá trị quét. Tùy chọn này hữu ích khi giá trị bạn tìm kiếm đang tăng đều đặn, điều thường gặp ở các bộ đếm thời gian tăng dần.
- **Smaller Than (Nhỏ hơn):** Trả về các địa chỉ trỏ tới giá trị nhỏ hơn giá trị quét. Tương tự như *Bigger Than*, tùy chọn này hữu ích để tìm các bộ đếm thời gian (trong trường hợp này là những bộ đếm ngược xuống thay vì đếm lên).
- **Value Between (Giá trị trong khoảng):** Trả về các địa chỉ trỏ tới giá trị nằm trong một khoảng giá trị quét. Tùy chọn này kết hợp cả *Bigger Than* và *Smaller Than*, đồng thời hiển thị thêm một ô nhập giá trị quét thứ hai để bạn nhập vào một khoảng giá trị thu hẹp hơn nhiều.
- **Unknown Initial Value (Giá trị ban đầu chưa biết):** Trả về toàn bộ các địa chỉ trong bộ nhớ của chương trình, cho phép các lần quét lại kiểm tra toàn bộ dải địa chỉ dựa trên sự thay đổi tương đối so với giá trị ban đầu của chúng. Tùy chọn này rất hữu ích khi tìm loại vật phẩm (item type) hoặc loại sinh vật (creature type), vì không phải lúc nào bạn cũng biết các nhà phát triển game đã dùng giá trị nội bộ nào để biểu diễn các đối tượng đó.

Chỉ thị **Value Type** cho trình quét của Cheat Engine biết loại biến mà nó đang tìm kiếm.

:::concept Giải nghĩa Kỹ thuật: Kiểu dữ liệu (4-byte, Float, Double) & Bộ nhớ chưa biết giá trị
Trong RAM, bộ nhớ chỉ là một chuỗi các byte `0x00`–`0xFF` thuần túy và không mang theo siêu dữ liệu (metadata) cho biết nó là số nguyên hay số thực. Do đó, việc chọn đúng **Value Type** quyết định trình quét diễn giải chuỗi byte đó như thế nào:
- **4 Bytes (32-bit Integer):** Kiểu phổ biến nhất trong C/C++ (`int`, `uint32_t`), biểu diễn số nguyên từ $-2{,}147{,}483{,}648$ đến $2{,}147{,}483{,}647$ (có dấu) hoặc $0$ đến $4{,}294{,}967{,}295$ (không dấu). Các kiến trúc x86/x64 lưu trữ theo thứ tự **Little-Endian** (byte thấp nhất nằm ở địa chỉ nhỏ nhất; ví dụ số `500` = `0x000001F4` nằm trong RAM thành `F4 01 00 00`).
- **Float (32-bit IEEE 754) & Double (64-bit IEEE 754):** Thường dùng cho tọa độ nhân vật (`x, y, z`), góc quay, vận tốc, hoặc thanh máu/năng lượng dạng phần trăm/số thập phân (ví dụ máu hiển thị `100` trên giao diện nhưng thực chất được lưu là `100.0f` hoặc `99.87f`). Nếu quét `4 Bytes` cho một biến `Float`, bạn sẽ không bao giờ tìm thấy giá trị mong muốn vì biểu diễn nhị phân chuẩn IEEE 754 (`100.0f` = `0x42C80000`) hoàn toàn khác với số nguyên `100` (`0x00000064`).
- **Cơ chế Unknown Initial Value:** Khi chọn chế độ này ở lần quét đầu tiên, Cheat Engine chụp lại bản sao (snapshot) toàn bộ các trang nhớ hợp lệ có quyền đọc/ghi của tiến trình (thường ghi ra tệp tạm trên đĩa hoặc vùng đệm nén). Ở các lần *Next Scan*, nó không so với một hằng số cố định mà so sánh từng địa chỉ hiện tại với bản sao trước đó để lọc theo xu hướng tăng, giảm, giữ nguyên hay thay đổi — cực kỳ hiệu quả cho thanh máu không hiển thị số hoặc trạng thái boolean/enum ẩn.
:::

### Chạy lần quét đầu tiên (Running Your First Scan)

Khi đã thiết lập xong cả hai chỉ thị quét, hãy nhấp vào nút **First Scan** (`②`) để chạy lần quét ban đầu tìm kiếm các giá trị, và trình quét sẽ điền kết quả vào danh sách kết quả (`⑤`). Mọi địa chỉ có **màu xanh lá** trong danh sách này đều là địa chỉ tĩnh (static), nghĩa là chúng sẽ giữ nguyên cố định qua các lần khởi động lại chương trình. Những địa chỉ hiển thị **màu đen** nằm trong vùng nhớ được cấp phát động (dynamically allocated memory) — tức vùng nhớ chỉ được cấp phát tại thời điểm chạy (runtime).

Khi danh sách kết quả được điền lần đầu, nó hiển thị địa chỉ và giá trị thời gian thực của từng kết quả. Mỗi lần quét lại sau đó cũng sẽ hiển thị thêm giá trị của từng kết quả tại lần quét trước đó. (Mọi giá trị thời gian thực được hiển thị sẽ được cập nhật theo một chu kỳ thời gian mà bạn có thể cấu hình tại **Edit → Settings → General Settings → Update interval**.)

### Các lần quét tiếp theo (Next Scans)

Khi danh sách kết quả đã có dữ liệu, trình quét sẽ kích hoạt nút **Next Scan** (`②`), cung cấp sáu kiểu quét mới. Những kiểu quét bổ sung này cho phép bạn so sánh các địa chỉ đang có trong danh sách kết quả với giá trị của chính chúng ở lần quét trước đó, giúp bạn thu hẹp dần phạm vi để xác định chính xác địa chỉ nào đang lưu giữ giá trị trạng thái game mà bạn cần tìm. Các kiểu đó gồm:

- **Increased Value (Giá trị đã tăng):** Trả về các địa chỉ trỏ tới giá trị đã tăng lên. Tùy chọn này bổ trợ cho kiểu quét *Bigger Than* bằng cách giữ nguyên ngưỡng giá trị nhỏ nhất và loại bỏ mọi địa chỉ có giá trị bị giảm đi.
- **Increased Value By (Giá trị đã tăng thêm một lượng):** Trả về các địa chỉ trỏ tới giá trị đã tăng lên đúng một lượng xác định. Kiểu quét này thường trả về ít kết quả dương tính giả hơn rất nhiều, nhưng bạn chỉ dùng được khi biết chính xác giá trị đó đã tăng thêm bao nhiêu.
- **Decreased Value (Giá trị đã giảm):** Tùy chọn này đối nghịch với *Increased Value*.
- **Decreased Value By (Giá trị đã giảm đi một lượng):** Tùy chọn này đối nghịch với *Increased Value By*.
- **Changed Value (Giá trị đã thay đổi):** Trả về các địa chỉ trỏ tới giá trị có sự biến đổi. Kiểu này hữu ích khi bạn biết giá trị chắc chắn sẽ thay đổi, nhưng không rõ nó thay đổi theo chiều hướng hay cách thức nào.
- **Unchanged Value (Giá trị không đổi):** Trả về các địa chỉ trỏ tới giá trị vẫn giữ nguyên. Tùy chọn này giúp loại bỏ các kết quả dương tính giả, vì bạn có thể dễ dàng tạo ra một lượng entropy lớn trong game trong khi vẫn đảm bảo giá trị mong muốn đứng yên.

Thông thường, bạn sẽ cần phối hợp nhiều kiểu quét khác nhau để thu hẹp một danh sách kết quả khổng lồ và tìm ra địa chỉ chính xác. Việc loại bỏ các kết quả dương tính giả phần lớn là nghệ thuật tạo ra entropy đúng cách (như đã mô tả trong mục *"Quét bộ nhớ cơ bản"*), linh hoạt thay đổi chỉ thị quét một cách có chiến thuật, mạnh dạn nhấn **Next Scan**, và lặp lại quy trình đó cho đến khi bạn chỉ còn lại một địa chỉ duy nhất.

### Khi không thể thu hẹp xuống một kết quả duy nhất (When You Can't Get a Single Result)

Đôi khi bạn không thể nào thu gọn kết quả trong Cheat Engine xuống còn một dòng duy nhất, và trong trường hợp đó bạn phải xác định đúng địa chỉ thông qua thử nghiệm thực tế. Ví dụ, nếu bạn đang tìm lượng máu của nhân vật và không thể thu hẹp xuống ít hơn năm địa chỉ, bạn có thể thử chỉnh sửa giá trị của từng địa chỉ một (như hướng dẫn trong mục *"Chỉnh sửa thủ công với Cheat Engine"*) cho tới khi bạn thấy hiển thị máu trong game thay đổi theo, hoặc các giá trị khác tự động nhảy về con số bạn vừa thiết lập.

### Bảng Cheat (Cheat Tables)

Một khi đã tìm thấy địa chỉ chính xác, bạn có thể nhấp đúp (double-click) vào nó để thêm vào khung **cheat table** (`⑥`); các địa chỉ nằm trong khung cheat table có thể được chỉnh sửa, theo dõi và lưu lại thành tệp cheat table để sử dụng về sau.

Đối với mỗi địa chỉ trong khung cheat table, bạn có thể thêm mô tả bằng cách nhấp đúp vào cột **Description**, và có thể đổi màu hiển thị bằng cách nhấp chuột phải rồi chọn **Change Color**. Bạn cũng có thể hiển thị giá trị của từng địa chỉ ở định dạng thập lục phân (hexadecimal) hoặc thập phân (decimal) bằng cách nhấp chuột phải và chọn **Show as hexadecimal** hoặc **Show as decimal** tương ứng. Cuối cùng, bạn có thể thay đổi kiểu dữ liệu của từng giá trị bằng cách nhấp đúp vào cột **Type**, hoặc thay đổi chính giá trị đó bằng cách nhấp đúp vào cột **Value**.

Vì mục đích chính của khung cheat table là giúp hacker game theo dõi các địa chỉ một cách gọn gàng, nó có thể được lưu và nạp lại một cách linh hoạt. Hãy vào **File → Save** hoặc **File → Save As** để lưu khung cheat table hiện tại thành một tệp tài liệu `.ct` chứa từng địa chỉ cùng với kiểu giá trị, mô tả, màu hiển thị và định dạng hiển thị của nó. Để nạp các tệp `.ct` đã lưu, hãy vào **File → Load**. (Bạn cũng có thể tìm thấy rất nhiều bảng cheat dựng sẵn cho các tựa game phổ biến tại <http://cheatengine.org/tables.php>.)

Bây giờ, sau khi đã trình bày cách quét tìm một giá trị trạng thái game, tôi sẽ hướng dẫn cách bạn có thể thay đổi giá trị đó khi đã biết vị trí của nó trong bộ nhớ.

## Chỉnh sửa bộ nhớ trong Game (Memory Modification in Games)

Bot gian lận hệ thống game bằng cách chỉnh sửa các giá trị bộ nhớ trong trạng thái của trò chơi để mang lại cho bạn thật nhiều tiền trong game, thay đổi lượng máu của nhân vật, dịch chuyển vị trí nhân vật, v.v. Trong hầu hết các game trực tuyến (online games), các chỉ số sinh tồn của nhân vật (như máu, năng lượng, kỹ năng và tọa độ vị trí) vẫn được lưu trong bộ nhớ máy khách, nhưng chúng do **máy chủ game (game server)** kiểm soát và truyền về máy khách của bạn qua Internet; vì vậy, việc chỉnh sửa các giá trị đó khi chơi trực tuyến chỉ mang tính "trang trí" bề ngoài (cosmetic) và không ảnh hưởng tới giá trị thực tế trên máy chủ. (Bất kỳ thao tác chỉnh sửa bộ nhớ hữu ích nào trong một game online đều đòi hỏi kỹ thuật hack phức tạp hơn nhiều, vượt ngoài khả năng của Cheat Engine.) Tuy nhiên, đối với các game chơi cục bộ (local games) không có máy chủ từ xa, bạn có thể thao túng tất cả các giá trị này theo ý muốn.

### Chỉnh sửa thủ công với Cheat Engine (Manual Modification with Cheat Engine)

Chúng ta sẽ dùng Cheat Engine để hiểu cơ chế "ma thuật" của việc chỉnh sửa bộ nhớ hoạt động như thế nào.

Để chỉnh sửa bộ nhớ thủ công, hãy thực hiện các bước sau:

1. Gắn (attach) Cheat Engine vào một game.
2. Quét tìm địa chỉ bạn muốn chỉnh sửa hoặc nạp một bảng cheat table đã chứa sẵn địa chỉ đó.
3. Nhấp đúp vào cột **Value** của địa chỉ đó để mở hộp thoại nhập liệu, nơi bạn có thể gõ vào một giá trị mới.
4. Nếu bạn muốn đảm bảo giá trị mới không thể bị ghi đè lại bởi game, hãy đánh dấu vào ô tích dưới cột **Active** để **đóng băng (freeze)** địa chỉ đó — thao tác này sẽ khiến Cheat Engine liên tục ghi đè lại đúng giá trị đó vào địa chỉ bộ nhớ mỗi khi giá trị bị thay đổi.

Phương pháp này cực kỳ hiệu quả cho các bản hack nhanh gọn (quick-and-dirty hacks), nhưng việc liên tục phải đổi giá trị bằng tay rất bất tiện; một giải pháp tự động hóa sẽ hấp dẫn hơn nhiều.

### Trình tạo Trainer (Trainer Generator)

Trình tạo trainer (trainer generator) của Cheat Engine cho phép bạn tự động hóa toàn bộ quy trình chỉnh sửa bộ nhớ mà không cần viết bất kỳ dòng mã nào.

Để tạo một **trainer** (một bot đơn giản gắn các hành động chỉnh sửa bộ nhớ với phím nóng trên bàn phím), hãy vào **File → Create generic trainer Lua script from table**. Thao tác này sẽ mở ra hộp thoại **Trainer generator** tương tự như Hình 1-2.

![Hình 1-2: Hộp thoại Trainer generator của Cheat Engine (Figure 1-2: Cheat Engine Trainer generator dialog)](./assets/figures/fig-1-2.png)

Có một số trường cần chỉnh sửa tại đây:

- **Processname:** Tên tệp thực thi mà trainer cần gắn vào. Đây là tên hiển thị trong danh sách tiến trình khi bạn attach bằng Cheat Engine, và trường này thường được tự động điền sẵn tên của tiến trình mà Cheat Engine đang gắn vào.
- **Popup trainer on keypress:** Tùy chọn kích hoạt một phím nóng — do bạn thiết lập bằng cách nhập tổ hợp phím vào ô ngay bên dưới hộp kiểm — để bật hiển thị cửa sổ chính của trainer.
- **Title:** Tên của trainer, sẽ được hiển thị trên giao diện của nó. Trường này là tùy chọn.
- **About text:** Đoạn mô tả về trainer của bạn để hiển thị trên giao diện; trường này cũng là tùy chọn.
- **Freeze interval (in milliseconds):** Khoảng thời gian chu kỳ (tính bằng mili-giây) mà thao tác đóng băng sẽ thực hiện ghi đè giá trị. Thông thường bạn nên giữ nguyên mức `250`, vì khoảng thời gian quá ngắn có thể tiêu tốn nhiều tài nguyên CPU, còn giá trị quá cao lại có thể phản ứng quá chậm.

Khi đã cấu hình xong các giá trị này, hãy nhấp vào **Add Hotkey** để thiết lập một tổ hợp phím kích hoạt trainer của bạn. Bạn sẽ được yêu cầu chọn một giá trị từ bảng cheat table của mình. Hãy chọn một giá trị, và bạn sẽ được đưa tới màn hình **Set/Change hotkey** tương tự như Hình 1-3.

![Hình 1-3: Màn hình thiết lập/thay đổi phím nóng trong Cheat Engine (Figure 1-3: Cheat Engine Set/Change hotkey screen)](./assets/figures/fig-1-3.png)

Trên màn hình này, hãy đặt con trỏ vào ô có nhãn **Type the keys you want to set the hotkey to** (`①`) và nhấn tổ hợp phím mong muốn. Tiếp theo, chọn hành động tương ứng từ trình đơn thả xuống (`②`); các tùy chọn của bạn sẽ xuất hiện theo đúng thứ tự sau:

- **Toggle freeze:** Bật/tắt trạng thái đóng băng của địa chỉ.
- **Toggle freeze and allow increase:** Bật/tắt trạng thái đóng băng của địa chỉ nhưng cho phép giá trị tăng lên. Bất cứ khi nào giá trị bị giảm đi, trainer sẽ ghi đè lại bằng giá trị trước đó của nó. Các giá trị tăng lên sẽ không bị ghi đè.
- **Toggle freeze and allow decrease:** Làm ngược lại với *Toggle freeze and allow increase*.
- **Freeze:** Đặt địa chỉ vào trạng thái đóng băng nếu nó chưa được đóng băng.
- **Unfreeze:** Hủy đóng băng địa chỉ nếu nó đang bị đóng băng.
- **Set value to:** Thiết lập giá trị thành bất kỳ con số nào bạn chỉ định trong ô nhập giá trị (`③`).
- **Decrease value with:** Giảm giá trị đi một lượng đúng bằng con số bạn chỉ định trong ô nhập giá trị (`③`).
- **Increase value with:** Làm ngược lại với *Decrease value with*.

Cuối cùng, bạn có thể đặt mô tả cho hành động đó (`④`). Nhấp **Apply**, rồi **OK**, và hành động của bạn sẽ xuất hiện trong danh sách trên màn hình Trainer generator. Tại thời điểm này, Cheat Engine sẽ chạy trainer ở chế độ nền, và bạn chỉ việc nhấn các phím nóng đã cấu hình để thực thi các thao tác lên bộ nhớ.

Để lưu trainer của bạn thành một tệp thực thi độc lập (portable executable), hãy nhấp vào **Generate trainer**. Việc chạy tệp thực thi này sau khi game đã khởi động sẽ tự động gắn trainer vào game để bạn sử dụng mà không cần mở Cheat Engine.

Bây giờ bạn đã quen thuộc với trình quét bộ nhớ và trình tạo trainer của Cheat Engine, hãy tự tay thử chỉnh sửa một ít bộ nhớ xem sao.

:::note Thực hành: Chỉnh sửa bộ nhớ cơ bản (Basic Memory Editing)
Hãy tải bộ tệp thực hành của cuốn sách từ <https://www.nostarch.com/gamehacking/> và chạy tệp `BasicMemory.exe`. Tiếp theo, khởi động Cheat Engine và gắn (attach) vào tiến trình nhị phân này. Sau đó, chỉ sử dụng Cheat Engine, hãy tìm địa chỉ lưu trữ tọa độ `x` và `y` của quả bóng màu xám. *(Gợi ý: Sử dụng kiểu giá trị `4 Bytes`.)*

Khi đã tìm thấy các giá trị này, hãy chỉnh sửa chúng để đặt quả bóng nằm đè lên hình vuông màu đen. Trò chơi sẽ báo cho bạn biết khi bạn thành công bằng cách hiển thị dòng chữ `"Good job!"`. *(Gợi ý: Mỗi lần quả bóng di chuyển, tọa độ của nó — được lưu dưới dạng số nguyên 4-byte — trên trục tương ứng sẽ thay đổi đi 1. Ngoài ra, hãy thử chỉ tìm các kết quả tĩnh có màu xanh lá.)*
:::

## Quét con trỏ (Pointer Scanning)

Như tôi đã đề cập, các game trực tuyến thường lưu trữ giá trị trong vùng nhớ được cấp phát động (dynamically allocated memory). Mặc dù bản thân các địa chỉ trỏ trực tiếp tới vùng nhớ động không dùng lại được cho các lần chạy sau, nhưng luôn có một **địa chỉ tĩnh (static address)** nào đó trỏ tới một địa chỉ khác, địa chỉ đó lại trỏ tiếp tới một địa chỉ khác, cứ thế cho đến khi phần đuôi của chuỗi này trỏ đúng vào vùng nhớ động mà chúng ta quan tâm. Cheat Engine có thể lần ra các chuỗi này bằng một kỹ thuật gọi là **quét con trỏ (pointer scanning)**.

Trong phần này, tôi sẽ giới thiệu khái niệm **chuỗi con trỏ (pointer chains)** và sau đó mô tả cách kỹ thuật pointer scanning hoạt động trong Cheat Engine. Khi đã nắm vững giao diện người dùng, bạn có thể thực hành trực tiếp trong bài tập *"Quét con trỏ (Pointer Scanning)"* ở cuối mục này.

### Chuỗi con trỏ (Pointer Chains)

Chuỗi các độ lệch (offsets) mà tôi vừa mô tả được gọi là một **chuỗi con trỏ (pointer chain)** và có dạng như sau:

```cpp
list<int> chain = {start, offset1, offset2[, ...]}
```

Giá trị đầu tiên trong chuỗi con trỏ này (`start`) được gọi là **con trỏ bộ nhớ (memory pointer)**. Đó là một địa chỉ khởi đầu cho cả chuỗi. Các giá trị còn lại (`offset1`, `offset2`, v.v.) tạo thành lộ trình dẫn tới giá trị mong muốn, được gọi là **đường dẫn con trỏ (pointer path)**.

Đoạn mã giả sau đây minh họa cách một chuỗi con trỏ được đọc như thế nào:

```cpp
int readPointerChain(chain) {
    ret = read(chain[0]) // ①
    for i = 1, chain.len - 1, 1 {
        offset = chain[i]
        ret = read(ret + offset)
    }
    return ret
}
```

Đoạn mã này định nghĩa hàm `readPointerChain()` (còn gọi là `readPointerPath()`), nhận vào một chuỗi con trỏ tên là `chain` làm tham số. Hàm `readPointerPath()` coi đường dẫn con trỏ trong `chain` là một danh sách các độ lệch bộ nhớ (memory offsets) tính từ địa chỉ `ret`, vốn được khởi tạo ban đầu bằng con trỏ bộ nhớ tại `①`. Sau đó, nó duyệt qua các độ lệch này, cập nhật giá trị của `ret` bằng kết quả của `read(ret + offset)` ở mỗi vòng lặp, và trả về `ret` sau khi hoàn tất. Đoạn mã giả dưới đây cho thấy `readPointerPath()` trông như thế nào khi vòng lặp được trải phẳng (unrolled):

```cpp
list<int> chain = {0xDEADBEEF, 0xAB, 0x10, 0xCC}
value = readPointerPath(chain)
// lời gọi hàm được trải phẳng thành như sau:
ret = read(0xDEADBEEF) // chain[0]
ret = read(ret + 0xAB)
ret = read(ret + 0x10)
ret = read(ret + 0xCC)
int value = ret
```

Cuối cùng, hàm thực hiện lời gọi `read` bốn lần, trên bốn địa chỉ khác nhau — tương ứng mỗi phần tử trong `chain` một lần.

:::note Ghi chú từ tác giả
Nhiều hacker game thích viết mã đọc chuỗi con trỏ trực tiếp tại chỗ (in place), thay vì đóng gói chúng thành các hàm như `readPointerPath()`.
:::

:::concept Giải nghĩa Kỹ thuật: Cơ chế Pointer Chain & Con trỏ đa cấp (Multi-level Pointers: `base + offset`)
Tại sao trong game lại tồn tại các chuỗi con trỏ nhiều cấp? Điều này xuất phát trực tiếp từ kiến trúc lập trình hướng đối tượng (OOP) của C/C++ trong các game engine. Hãy xét một cấu trúc phân cấp điển hình:

`GameWorld (biến toàn cục tĩnh)` $\rightarrow$ `LocalPlayer*` (tại offset `+0x18`) $\rightarrow$ `AttributeComponent*` (tại offset `+0x40`) $\rightarrow$ `health` (tại offset `+0x0C`).

Mỗi lần tạo đối tượng bằng toán tử `new`, cấp phát động đặt đối tượng đó tại một địa chỉ bất kỳ trên Heap, nhưng cấu trúc bên trong đối tượng (`struct`/`class`) luôn giữ **offset cố định** do trình biên dịch quyết định lúc compile. Để đọc giá trị cuối cùng tại thời điểm chạy, chương trình phải thực hiện phép giải tham chiếu (dereference) từng cấp:

$$\text{value} = \text{read}\Big(\text{read}\big(\text{read}(\text{BaseAddress} + \text{static\_offset}) + \text{off}_1\big) + \text{off}_2\Big)$$

Ngoài ra, trên hệ điều hành hiện đại bật **ASLR (Address Space Layout Randomization)**, ngay cả địa chỉ tĩnh của `Game.exe` cũng thay đổi mỗi lần khởi động lại Windows hoặc tiến trình. Vì thế Cheat Engine luôn biểu diễn `start` dưới dạng tương đối theo tên module, ví dụ `"Game.exe"+0x014A3B20`. Trên kiến trúc **32-bit (x86)** mỗi con trỏ chiếm **4 byte**, còn trên **64-bit (x64)** mỗi con trỏ chiếm **8 byte**.
:::

### Nguyên lý cơ bản của Pointer Scanning (Pointer Scanning Basics)

Các chuỗi con trỏ tồn tại bởi vì mọi khối bộ nhớ được cấp phát động bắt buộc phải có một địa chỉ tĩnh tương ứng để mã lệnh của game có thể tham chiếu tới nó. Hacker game có thể truy cập các khối bộ nhớ này bằng cách tìm ra những chuỗi con trỏ dẫn tới chúng. Tuy nhiên, do cấu trúc phân tầng nhiều cấp của chúng, chuỗi con trỏ không thể được tìm thấy theo cách tiếp cận tuyến tính như các trình quét bộ nhớ thông thường, vì vậy giới hacker game đã nghĩ ra các phương pháp mới để truy tìm chúng.

Dưới góc độ kỹ nghệ dịch ngược (reverse engineering), bạn có thể định vị và phân tích mã hợp ngữ (assembly code) để suy luận ra đường dẫn con trỏ mà chương trình đã dùng để truy cập vào giá trị đó, nhưng việc này rất tốn thời gian và đòi hỏi các công cụ chuyên sâu. Trình quét con trỏ giải quyết bài toán này bằng phương pháp **vét cạn (brute-force)**: đệ quy duyệt qua mọi chuỗi con trỏ khả dĩ cho tới khi tìm được chuỗi giải tham chiếu đúng về địa chỉ bộ nhớ mục tiêu.

Đoạn mã giả trong **Listing 1-1** sẽ mang lại cho bạn cái nhìn tổng quát về cách một trình quét con trỏ hoạt động.

```cpp
list<int> pointerScan(target, maxAdd, maxDepth) {
    for address = BASE, 0x7FFFFFF, 4 { // ①
        ret = rScan(address, target, maxAdd, maxDepth, 1)
        if (ret.len > 0) {
            ret.pushFront(address)
            return ret
        }
    }
    return {}
}

list<int> rScan(address, target, maxAdd, maxDepth, curDepth) {
    for offset = 0, maxAdd, 4 { // ②
        value = read(address + offset)
        if (value == target) // ③
            return list<int>(offset)
    }
    if (curDepth < maxDepth) { // ④
        curDepth++
        for offset = 0, maxAdd, 4 { // ⑤
            ret = rScan(address + offset, target, maxAdd, maxDepth, curDepth)
            if (ret.len > 0) { // ⑥
                ret.pushFront(offset)
                return ret // ⑦
            }
        }
    }
    return {}
}
```
*Listing 1-1: Mã giả minh họa cho một trình quét con trỏ (Pseudocode for a pointer scanner)*

Đoạn mã này tạo ra hai hàm `pointerScan()` và `rScan()`.

#### `pointerScan()`

Hàm `pointerScan()` là điểm khởi đầu (entry point) của quá trình quét. Nó nhận các tham số gồm `target` (địa chỉ bộ nhớ động cần tìm), `maxAdd` (giá trị tối đa của bất kỳ độ lệch nào) và `maxDepth` (độ dài tối đa của đường dẫn con trỏ). Sau đó, nó lặp qua mọi địa chỉ được căn chỉnh theo bội số 4 byte (4-byte aligned) trong game (`①`), gọi hàm `rScan()` với các tham số `address` (địa chỉ ở vòng lặp hiện tại), `target`, `maxAdd`, `maxDepth` và `curDepth` (độ sâu hiện tại của đường dẫn, trong trường hợp này luôn là `1`).

#### `rScan()`

Hàm `rScan()` đọc bộ nhớ từ mọi offset căn chỉnh 4 byte nằm giữa `0` và `maxAdd` (`②`), và trả về kết quả nếu giá trị đọc được bằng với `target` (`③`). Nếu `rScan()` không trả về ở vòng lặp đầu tiên và độ sâu đệ quy vẫn chưa vượt giới hạn (`④`), nó tăng `curDepth` lên 1 rồi lại duyệt qua từng offset (`⑤`), gọi đệ quy chính nó ở mỗi bước lặp.

Nếu một lời gọi đệ quy trả về được một đường dẫn con trỏ bộ phận (`⑥`), `rScan()` sẽ chèn offset hiện tại vào đầu đường dẫn và trả ngược lên chuỗi đệ quy (`⑦`) cho tới khi quay về `pointerScan()`. Khi một lời gọi `rScan()` từ `pointerScan()` trả về được một đường dẫn con trỏ, `pointerScan()` đẩy địa chỉ hiện tại vào đầu đường dẫn đó và trả về một chuỗi con trỏ hoàn chỉnh.

### Quét con trỏ với Cheat Engine (Pointer Scanning with Cheat Engine)

Ví dụ trước đã minh họa quy trình cơ bản của pointer scanning, nhưng cách cài đặt ở trên còn khá thô sơ. Bên cạnh việc thực thi chậm kinh khủng, nó còn sinh ra vô số kết quả dương tính giả. Trình quét con trỏ của Cheat Engine sử dụng hàng loạt thuật toán tối ưu và nội suy nâng cao để tăng tốc độ quét cũng như nâng cao độ chính xác, và trong phần này, tôi sẽ giới thiệu cho bạn "đại tiệc" các tùy chọn quét sẵn có.

Để khởi chạy một lần quét con trỏ trong Cheat Engine, hãy nhấp chuột phải vào một địa chỉ bộ nhớ động trong bảng cheat table của bạn và chọn **Pointer scan for this address**. Khi bạn bắt đầu quá trình quét con trỏ, Cheat Engine sẽ hỏi nơi lưu kết quả quét dưới dạng tệp `.ptr`. Sau khi bạn chọn vị trí lưu, hộp thoại **Pointerscanner scanoptions** tương tự như Hình 1-4 sẽ xuất hiện.

![Hình 1-4: Hộp thoại tùy chọn Pointerscanner scanoptions của Cheat Engine (Figure 1-4: Cheat Engine Pointerscanner scanoptions dialog)](./assets/figures/fig-1-4.png)

Trường nhập liệu **Address to find** ở trên cùng hiển thị địa chỉ bộ nhớ động của bạn. Bây giờ hãy cân nhắc lựa chọn cẩn thận trong số rất nhiều tùy chọn quét của Cheat Engine.

#### Các tùy chọn chính (Key Options)

Một số tùy chọn quét của Cheat Engine thường được giữ nguyên theo giá trị mặc định. Những tùy chọn đó bao gồm:

- **Addresses must be 32-bits aligned:** Yêu cầu Cheat Engine chỉ quét các địa chỉ là bội số của 4, giúp tăng tốc độ quét lên rất nhiều. Như bạn sẽ học ở Chương 4, trình biên dịch thường tự động căn chỉnh dữ liệu (data alignment) sao cho phần lớn địa chỉ đều là bội số của 4 theo mặc định. Bạn hiếm khi cần tắt tùy chọn này.
- **Only find paths with a static address:** Tăng tốc quá trình quét bằng cách ngăn Cheat Engine tìm kiếm các đường dẫn có con trỏ khởi đầu là địa chỉ động. Tùy chọn này hầu như luôn nên được bật vì việc tìm kiếm một đường dẫn bắt đầu từ một địa chỉ động khác thường phản tác dụng.
- **Don’t include pointers with read-only nodes:** Cũng luôn nên được bật. Vùng nhớ cấp phát động dùng để lưu dữ liệu biến thiên (volatile data) không bao giờ nên là vùng chỉ đọc (read-only).
- **Stop traversing a path when a static has been found:** Kết thúc nhánh quét ngay khi tìm thấy một đường dẫn con trỏ có địa chỉ khởi đầu là tĩnh. Nên bật tùy chọn này để giảm kết quả dương tính giả và tăng tốc độ quét.
- **Pointer path may only be inside this region:** Thông thường có thể giữ nguyên như mặc định. Các tùy chọn khác sẵn có đã đủ bù đắp cho dải địa chỉ rộng lớn này bằng cách thu hẹp phạm vi quét một cách thông minh.
- **First element of pointerstruct must point to module:** Yêu cầu Cheat Engine bỏ qua không tìm kiếm trong các khối Heap nếu không thấy bảng hàm ảo (virtual function tables — vtable), dựa trên giả định rằng game được viết theo lập trình hướng đối tượng. Mặc dù thiết lập này có thể tăng tốc quét vượt bậc, nhưng nó rất thiếu ổn định và hầu như bạn luôn nên tắt nó đi.
- **No looping pointers:** Loại bỏ mọi đường dẫn tự trỏ ngược lại chính mình, giúp lọc bớt các đường dẫn kém hiệu quả nhưng làm chậm tốc độ quét đi một chút. Tùy chọn này thường nên được bật.
- **Max level:** Xác định độ dài (số cấp) tối đa của đường dẫn con trỏ. *(Bạn còn nhớ biến `maxDepth` trong đoạn mã ví dụ ở Listing 1-1 chứ?)* Giá trị này nên được giữ quanh mức `6` hoặc `7`.

Tất nhiên, sẽ có những lúc bạn cần thay đổi các tùy chọn này so với cấu hình mô tả ở trên. Chẳng hạn, việc không thu được kết quả đáng tin cậy với thiết lập *No looping pointers* hoặc *Max level* thường có nghĩa là giá trị bạn đang tìm nằm trong một cấu trúc dữ liệu động như danh sách liên kết (linked list), cây nhị phân (binary tree) hoặc vector. Một ví dụ khác là tùy chọn *Stop traversing a path when a static has been found*, trong một số trường hợp hiếm gặp có thể ngăn bạn thu được các kết quả ổn định.

#### Các tùy chọn theo tình huống (Situational Options)

Khác với các tùy chọn ở trên, cách bạn thiết lập những tùy chọn còn lại sẽ phụ thuộc vào từng tình huống cụ thể. Dưới đây là cách xác định cấu hình tối ưu cho từng mục:

- **Improve pointerscan with gathered heap data:** Cho phép Cheat Engine sử dụng dữ liệu cấp phát heap đã thu thập được để xác định giới hạn offset, qua đó tăng tốc quét hiệu quả bằng cách loại bỏ nhiều kết quả dương tính giả. Tuy nhiên, nếu bạn gặp một trò chơi sử dụng **bộ cấp phát bộ nhớ tùy biến (custom memory allocator)** — điều ngày càng trở nên phổ biến — tùy chọn này thực tế có thể gây tác dụng ngược hoàn toàn so với mục đích ban đầu. Bạn có thể bật thiết lập này trong các lần quét đầu tiên, nhưng đây phải là tùy chọn đầu tiên bạn tắt đi khi không tìm được đường dẫn đáng tin cậy.
- **Only allow static and heap addresses in the path:** Loại bỏ toàn bộ các đường dẫn không thể tối ưu bằng dữ liệu heap, khiến cách tiếp cận này trở nên khắt khe hơn nữa.
- **Max different offsets per node:** Giới hạn số lượng con trỏ có cùng giá trị mà trình quét sẽ kiểm tra. Tức là nếu có $n$ địa chỉ khác nhau cùng trỏ tới `0x0BADF00D`, tùy chọn này bảo Cheat Engine chỉ xét $m$ địa chỉ đầu tiên. Điều này cực kỳ hữu ích khi bạn không thể thu hẹp tập kết quả. Trong các trường hợp khác, bạn có thể muốn tắt nó đi vì nó có thể bỏ sót nhiều đường dẫn hợp lệ.
- **Allow stack addresses of the first thread(s) to be handled as static:** Quét ngăn xếp gọi hàm (call stacks) của $m$ luồng (threads) lâu đời nhất trong game, xét $n$ byte đầu tiên trên mỗi luồng. Điều này cho phép Cheat Engine quét qua các tham số và biến cục bộ của những hàm nằm trong chuỗi gọi của game (mục tiêu là tìm các biến được dùng bởi vòng lặp chính của game). Các đường dẫn tìm được bằng tùy chọn này có thể vừa rất dễ biến động vừa cực kỳ hữu dụng; tôi chỉ dùng nó khi thất bại trong việc tìm địa chỉ trên heap.
- **Stack addresses as only static address:** Đẩy tùy chọn trước đi xa hơn nữa bằng cách chỉ cho phép địa chỉ stack đóng vai trò địa chỉ khởi đầu tĩnh trong các đường dẫn con trỏ.
- **Pointers must end with specific offsets:** Hữu ích khi bạn đã biết trước các offset ở phần cuối của một đường dẫn hợp lệ. Tùy chọn này cho phép bạn chỉ định những offset đó (bắt đầu từ offset cuối cùng ở trên cùng), giúp thu hẹp đáng kể phạm vi quét.
- **Nr of threads scanning:** Xác định số lượng luồng (threads) mà trình quét sẽ sử dụng. Số luồng bằng với số nhân (cores) CPU của bạn thường cho hiệu năng tốt nhất. Một trình đơn thả xuống kèm theo cho phép bạn chỉ định mức độ ưu tiên (priority) cho từng luồng: *Idle* phù hợp nếu bạn muốn quét thật chậm rãi, *Normal* là mức bạn nên dùng cho hầu hết các lần quét, còn *Time critical* hữu ích cho những lần quét kéo dài nhưng sẽ khiến máy tính của bạn gần như không thể sử dụng được trong suốt thời gian quét.
- **Maximum offset value:** Xác định giá trị tối đa của mỗi offset trong đường dẫn. *(Bạn còn nhớ biến `maxAdd` trong Listing 1-1 chứ?)* Tôi thường bắt đầu với một giá trị nhỏ và chỉ tăng lên nếu lần quét thất bại; `128` là một giá trị khởi đầu hợp lý. Hãy lưu ý rằng giá trị này phần lớn sẽ bị bỏ qua nếu bạn đang bật các tùy chọn tối ưu theo heap.

:::note Ghi chú từ tác giả
Điều gì sẽ xảy ra nếu cả *Only allow static and heap addresses in the path* lẫn *Stack addresses as only static address* đều được bật cùng lúc? Liệu kết quả quét có ra rỗng không? Nghe có vẻ là một thí nghiệm thú vị, dù chẳng để làm gì.
:::

Khi đã thiết lập xong các tùy chọn quét, hãy nhấn **OK** để bắt đầu quét con trỏ. Sau khi quá trình quét hoàn tất, một cửa sổ kết quả sẽ hiện ra với danh sách các chuỗi con trỏ tìm được. Danh sách này thường chứa hàng nghìn kết quả, bao gồm cả chuỗi thật lẫn các kết quả dương tính giả.

### Quét lại danh sách con trỏ (Pointer Rescanning)

Trình quét con trỏ có tính năng quét lại (rescan) giúp bạn loại bỏ các kết quả dương tính giả. Để bắt đầu, hãy nhấn tổ hợp phím **Ctrl+R** từ cửa sổ kết quả để mở hộp thoại **Rescan pointerlist**, như minh họa trong Hình 1-5.

![Hình 1-5: Hộp thoại Rescan pointerlist của Cheat Engine (Figure 1-5: Cheat Engine Rescan pointerlist dialog)](./assets/figures/fig-1-5.png)

Có hai tùy chọn chính cần cân nhắc khi bạn yêu cầu Cheat Engine quét lại:

- **Only filter out invalid pointers:** Nếu bạn đánh dấu ô này (`①`), quá trình quét lại sẽ chỉ loại bỏ những chuỗi con trỏ trỏ tới vùng nhớ không hợp lệ (invalid memory), điều này rất hữu ích khi tập kết quả ban đầu quá lớn. Hãy bỏ chọn ô này để lọc bỏ các đường dẫn không giải tham chiếu về đúng một địa chỉ hoặc giá trị cụ thể (như minh họa trong hình).
- **Repeat rescan until stopped:** Nếu bạn đánh dấu ô này (`②`), quá trình quét lại sẽ chạy liên tục trong một vòng lặp. Lý tưởng nhất là bạn nên bật thiết lập này và để bộ quét chạy trong lúc bạn tạo ra thật nhiều entropy cho bộ nhớ.

Đối với lần quét lại đầu tiên, hãy bật cả **Only filter out invalid pointers** và **Repeat rescan until stopped**, sau đó nhấn **OK** để khởi chạy quá trình quét lại. Cửa sổ rescan sẽ đóng lại và một nút **Stop rescan loop** sẽ xuất hiện trong cửa sổ kết quả. Danh sách kết quả sẽ được quét lại liên tục cho đến khi bạn nhấp **Stop rescan loop**, nhưng hãy dành vài phút tạo ra entropy trong bộ nhớ trước khi bấm dừng.

Trong một số trường hợp hiếm gặp, việc quét lại bằng vòng lặp rescan vẫn có thể để lại cho bạn một danh sách lớn các đường dẫn khả dĩ. Khi điều đó xảy ra, bạn có thể cần khởi động lại game, quét tìm lại địa chỉ đang lưu giữ giá trị của mình (địa chỉ này có thể đã thay đổi!), rồi dùng tính năng rescan trên địa chỉ mới đó để tiếp tục thu hẹp kết quả. Trong lần quét này, hãy bỏ chọn **Only filter out invalid pointers** và nhập địa chỉ mới vào trường **Address to find**.

:::note Ghi chú từ tác giả
Nếu lỡ tay đóng mất cửa sổ kết quả, bạn có thể mở lại và nạp lại danh sách kết quả bằng cách vào cửa sổ chính của Cheat Engine và nhấn nút **Memory View** ở bên dưới khung kết quả. Thao tác này sẽ mở ra cửa sổ xem bộ nhớ (memory dump). Khi cửa sổ hiện lên, hãy nhấn **Ctrl+P** để mở danh sách kết quả quét con trỏ. Sau đó nhấn **Ctrl+O** để mở lại tệp `.ptr` nơi bạn đã lưu kết quả quét con trỏ trước đó.
:::

Nếu kết quả vẫn chưa đủ hẹp, hãy thử chạy cùng một lần quét lại đó qua nhiều lần khởi động lại hệ điều hành hoặc thậm chí trên các máy tính khác nhau. Nếu làm vậy mà vẫn thu được một tập kết quả lớn, mỗi kết quả còn sót lại đều có thể được coi là tĩnh một cách an toàn, bởi vì có nhiều hơn một chuỗi con trỏ hợp lệ có thể cùng trỏ về một địa chỉ.

Khi đã thu hẹp được tập kết quả, hãy nhấp đúp vào một chuỗi con trỏ dùng được để thêm nó vào bảng cheat table của bạn. Nếu bạn có một vài chuỗi trông đều dùng được như nhau, hãy chọn chuỗi có ít offset nhất. Nếu bạn thấy nhiều chuỗi có các offset giống hệt nhau, bắt đầu từ cùng một con trỏ gốc nhưng phân nhánh (diverge) kể từ một điểm nào đó trở đi, nhiều khả năng dữ liệu của bạn đang được lưu trong một cấu trúc dữ liệu động.

Đó là tất cả những gì cần biết về pointer scanning trong Cheat Engine. Hãy tự mình thử sức!

:::note Thực hành: Quét con trỏ (Pointer Scanning)
Hãy truy cập <https://www.nostarch.com/gamehacking/> và tải tệp `MemoryPointers.exe`. Khác với bài tập trước vốn chỉ yêu cầu bạn thắng một lần, bài tập này đòi hỏi bạn phải thắng **50 lần trong vòng 10 giây**. Sau mỗi lần thắng, địa chỉ bộ nhớ lưu tọa độ `x` và `y` sẽ thay đổi, đồng nghĩa với việc bạn chỉ có thể đóng băng giá trị đó nếu bạn đã tìm ra được một đường dẫn con trỏ (pointer path) chính xác. Hãy bắt đầu bài tập theo cách tương tự bài trước, nhưng khi đã tìm được hai địa chỉ tọa độ, hãy sử dụng tính năng **Pointer scan** để định vị chuỗi con trỏ dẫn tới chúng. Sau đó, đặt quả bóng đè lên hình vuông màu đen, đóng băng giá trị tại chỗ và nhấn phím **Tab** để bắt đầu bài kiểm tra. Cũng như trước, trò chơi sẽ thông báo khi bạn giành chiến thắng. *(Gợi ý: Thử đặt mức tối đa `Max level` là `5` và giá trị offset tối đa `Maximum offset value` là `512`. Ngoài ra, hãy thử nghiệm kết hợp các tùy chọn cho phép địa chỉ stack, dừng quét khi gặp địa chỉ tĩnh và cải thiện quét con trỏ bằng dữ liệu heap. Xem tổ hợp tùy chọn nào mang lại kết quả tốt nhất.)*
:::

:::modern2026 Pointer Scanning trên Game 64-bit & Custom Allocator hiện đại | status=evolved
Kỹ thuật vét cạn Pointer Scan cổ điển trong chương này hoạt động hiệu quả trên game 32-bit nhỏ, nhưng trên các tựa game **64-bit** dùng engine hiện đại (Unreal Engine 4/5 với `FMallocBinned2`, Unity IL2CPP với Boehm GC hoặc Mimalloc), không gian địa chỉ ảo cực lớn kết hợp với bộ cấp phát tùy biến khiến số lượng con trỏ giả tăng theo cấp số nhân và tùy chọn *heap data* mặc định thường mất tác dụng.

Để giải quyết bài toán này vào năm 2026, kỹ sư dịch ngược thường kết hợp:
1. **So sánh Pointer Map (`.scandata`):** Sinh bản đồ con trỏ cho hai lần chạy khác nhau (hoặc hai máy khác nhau) rồi đối chiếu chéo thay vì quét lại tuần tự trên một phiên duy nhất.
2. **Truy vết ngược bằng Breakpoint (What accesses/writes to this address):** Thay vì đoán con trỏ theo kiểu brute-force, đặt hardware breakpoint hoặc dùng DBVM để xem trực tiếp câu lệnh hợp ngữ truy cập vào địa chỉ động (ví dụ `mov eax, [rbx+0x48]`), từ đó lần ngược lên thanh ghi gốc chỉ trong vài phút.
:::

## Môi trường kịch bản Lua (Lua Scripting Environment)

Trong lịch sử, các nhà phát triển bot hiếm khi dùng Cheat Engine để cập nhật lại bộ địa chỉ mỗi khi game tung ra bản vá (patch), bởi vì làm việc đó trong **OllyDbg** dễ dàng hơn nhiều. Điều này từng khiến Cheat Engine trở nên ít hữu dụng đối với hacker game ngoài giai đoạn nghiên cứu và phát triển ban đầu — cho đến khi một trình kịch bản nhúng mạnh mẽ dựa trên ngôn ngữ **Lua** được tích hợp xoay quanh môi trường quét vững chắc của Cheat Engine. Dù công cụ này ban đầu được tạo ra để cho phép viết các bot đơn giản ngay bên trong Cheat Engine, các hacker game chuyên nghiệp nhanh chóng nhận ra rằng họ cũng có thể tận dụng nó để dễ dàng viết các kịch bản phức tạp nhằm **tự động định vị lại địa chỉ qua nhiều phiên bản tệp nhị phân khác nhau của game** — một công việc mà nếu làm thủ công có thể mất hàng giờ liền.

:::note Ghi chú từ tác giả
Bạn có thể tìm thấy thông tin chi tiết hơn về trình kịch bản Lua của Cheat Engine trên trang wiki tại <http://wiki.cheatengine.org/>.
:::

Để bắt đầu sử dụng Lua engine, hãy nhấn **Ctrl+Alt+L** từ cửa sổ chính của Cheat Engine. Khi cửa sổ soạn thảo mở ra, hãy viết kịch bản của bạn vào vùng văn bản và nhấp **Execute script** để chạy. Lưu kịch bản bằng **Ctrl+S** và mở kịch bản đã lưu bằng **Ctrl+O**.

Trình kịch bản này có hàng trăm hàm dựng sẵn và vô số kịch bản ứng dụng, vì vậy tôi sẽ chỉ mang đến cho bạn một góc nhìn sơ lược về sức mạnh của nó bằng cách mổ xẻ hai đoạn kịch bản mẫu. Mỗi trò chơi đều khác nhau và mỗi hacker game viết kịch bản để phục vụ những mục tiêu riêng biệt, nên hai đoạn mã này chủ yếu đóng vai trò minh họa khái niệm.

:::concept Giải nghĩa Kỹ thuật: Lua Engine trong Cheat Engine
Cheat Engine không chỉ chạy một bộ thông dịch Lua độc lập mà gắn chặt **Lua VM** vào toàn bộ API thao tác tiến trình và trình gỡ lỗi của chính nó. Từ bên trong một script Lua (hoặc nhúng trực tiếp vào thẻ `<LuaScript>` của tệp `.ct`), bạn có quyền truy cập vào:
- **API đọc/ghi bộ nhớ & phân giải biểu tượng:** `getAddress()`, `readBytes()`, `readInteger()`, `readFloat()`, `writeBytes()`, `getNameFromAddress()`.
- **Quét mẫu byte gốc (Native AoB Scanner):** `AOBScan()` và `AOBScanModule()` chạy bằng mã máy được tối ưu đa luồng ở tầng dưới, nhanh hơn rất nhiều so với việc viết vòng lặp `for` đọc từng byte bằng Lua thuần.
- **Auto Assembler & Hooking:** Hàm `autoAssemble()` cho phép tiêm mã hợp ngữ (code injection / detours) trực tiếp từ Lua khi bật script.
- **Thiết kế giao diện & Vòng lặp:** Hỗ trợ `createTimer()` và bộ dựng Form GUI (`UDF`) để biến một bảng cheat `.ct` thành một công cụ tự động hóa hoàn chỉnh hoặc trainer độc lập.
:::

### Tìm kiếm mẫu mã Assembly (Searching for Assembly Patterns)

Đoạn kịch bản đầu tiên này định vị các hàm thực hiện việc đóng gói các gói tin gửi đi (outgoing packets) tới máy chủ game. Nó hoạt động bằng cách tìm kiếm trong mã hợp ngữ của game những hàm chứa một chuỗi chỉ thị mã máy nhất định.

```lua
BASEADDRESS = getAddress("Game.exe") -- ①

function LocatePacketCreation(packetType) -- ②
    for address = BASEADDRESS, (BASEADDRESS + 0x2ffffff) do -- ③
        local push = readBytes(address, 1, false)
        local type = readInteger(address + 1)
        local call = readInteger(address + 5)
        if (push == 0x68 and type == packetType and call == 0xE8) then -- ④
            return address
        end
    end
    return 0
end

FUNCTIONHEADER = { 0xCC, 0x55, 0x8B, 0xEC, 0x6A }

function LocateFunctionHead(checkAddress) -- ⑤
    if (checkAddress == 0) then return 0 end
    for address = checkAddress, (checkAddress - 0x1fff), -1 do -- ⑥
        local match = true
        local checkheader = readBytes(address, #FUNCTIONHEADER, true)
        for i, v in ipairs(FUNCTIONHEADER) do -- ⑦
            if (v ~= checkheader[i]) then
                match = false
                break
            end
        end
        if (match) then return address + 1 end -- ⑧
    end
    return 0
end

local funcAddress = LocateFunctionHead(LocatePacketCreation(0x64)) -- ⑨
if (funcAddress ~= 0) then
    print(string.format("0x%x", funcAddress))
else
    print("Not found!")
end
```

Đoạn mã bắt đầu bằng việc lấy địa chỉ nền (base address) của module mà Cheat Engine đang gắn vào (`①`). Khi đã có địa chỉ nền, hàm `LocatePacketCreation()` được định nghĩa (`②`). Hàm này duyệt qua `0x2FFFFFF` byte đầu tiên trong bộ nhớ của game (`③`), tìm kiếm một chuỗi byte biểu diễn cho đoạn mã hợp ngữ x86 sau:

```asm
PUSH type   ; Mã máy là: 0x68 [4-byte type]
CALL offset ; Mã máy là: 0xE8 [4-byte offset]
```

Hàm kiểm tra xem giá trị `type` có bằng với `packetType` hay không, nhưng nó không quan tâm đến giá trị `offset` của lệnh `CALL` là gì (`④`). Khi chuỗi này được tìm thấy, hàm trả về địa chỉ đó. *(Lưu ý kỹ thuật nhỏ trong mã gốc của sách: dòng kiểm tra `call` ở trên dùng `readInteger(address + 5)` nên sẽ khớp nếu byte tại `address + 5` là `0xE8` và 3 byte tiếp theo bằng `0`, trong thực tế nên dùng `readBytes(address + 5, 1, false)` để chỉ kiểm tra đúng 1 byte opcode `0xE8`.)*

Tiếp theo, hàm `LocateFunctionHead()` được định nghĩa (`⑤`). Hàm này dò ngược (backtrack) tối đa `0x1FFF` byte tính từ một địa chỉ cho trước (`⑥`), và tại mỗi địa chỉ, nó kiểm tra sự xuất hiện của một đoạn mã mồi (stub) hợp ngữ (`⑦`) trông giống như sau:

```asm
INT3          ; 0xCC
PUSH EBP      ; 0x55
MOV EBP, ESP  ; 0x8B 0xEC
PUSH [-1]     ; 0x6A 0xFF
```

Đoạn mã mồi này xuất hiện ở phần đầu của mỗi hàm, bởi vì nó là một phần của **phần mở đầu hàm (function prologue)** có nhiệm vụ thiết lập khung ngăn xếp (stack frame) cho hàm. Khi tìm thấy đoạn mã này, hàm sẽ trả về địa chỉ của đoạn mã mồi cộng thêm `1` (`⑧`) (byte đầu tiên `0xCC` là byte đệm padding giữa các hàm).

Để kết nối các bước này lại với nhau, hàm `LocatePacketCreation()` được gọi với tham số `packetType` mà ta đang tìm (chọn tùy ý là `0x64`) và địa chỉ kết quả trả về được truyền thẳng vào hàm `LocateFunctionHead()` (`⑨`). Cách làm này giúp định vị hiệu quả hàm đầu tiên đẩy `packetType` vào một lời gọi hàm, rồi lưu địa chỉ đầu hàm đó vào biến `funcAddress`. Đoạn mã minh họa dưới đây cho thấy kết quả dò tìm được:

```asm
INT3          ; LocateFunctionHead đã dò ngược về tới đây
PUSH EBP      ;   và trả về địa chỉ này
MOV EBP, ESP
PUSH [-1]
--snip--
PUSH [0x64]   ; LocatePacketCreation đã trả về địa chỉ này
CALL [something]
```

Đoạn kịch bản vỏn vẹn 35 dòng này có thể tự động định vị 15 hàm khác nhau chỉ trong chưa đầy một phút.

:::concept Giải nghĩa Kỹ thuật: Pattern Scanning (AoB - Array of Bytes) & Masking
Khi game phát hành bản vá mới (patch) hoặc được nạp lại với ASLR, địa chỉ tuyệt đối của các hàm thường bị dịch chuyển, nhưng chuỗi mã máy (opcodes) của phần lớn hàm xử lý logic lại ít thay đổi. **Pattern Scanning** (thường gọi là **AoB — Array of Bytes Scanning**) khắc phục sự thay đổi địa chỉ bằng cách tìm kiếm chữ ký (signature) của chính các chỉ thị hợp ngữ thay vì địa chỉ cố định.

Trong thực tế, một chuỗi lệnh hợp ngữ như `MOV EAX, [0x01234567]` hay `CALL 0x00451230` sẽ có opcode cố định nhưng phần toán hạng địa chỉ/offset phía sau lại thay đổi theo bản build. Để không bị gãy chữ ký, kỹ thuật **Masking (đặt mặt nạ ký tự đại diện)** dùng ký hiệu `??` (hoặc mặt nạ `x` và `?`):
- **Pattern:** `55 8B EC 68 ?? ?? ?? ?? E8 ?? ?? ?? ??`
- **Mask:** `xxxx????x????` (trong đó `x` là bắt buộc khớp chính xác, `?` là bỏ qua mọi giá trị byte).

Lưu ý quan trọng khi chuyển sang kiến trúc **x64 hiện đại**: trình biên dịch MSVC/Clang trên 64-bit hầu như không còn dùng khung stack `PUSH EBP; MOV EBP, ESP` (`55 8B EC`) nữa, mà thay bằng các prologue như `MOV [RSP+8], RBX; PUSH RDI; SUB RSP, 0x20` (`48 89 5C 24 08 57 48 83 EC 20`) và dùng địa chỉ tương đối theo con trỏ lệnh (`RIP-relative addressing`). Do đó, trong Cheat Engine, người ta ưu tiên dùng hàm `AOBScanModule()` kèm wildcard `??` để tìm nhanh và ổn định trên cả x86 lẫn x64.
:::

### Tìm kiếm chuỗi ký tự (Searching for Strings)

Kịch bản Lua tiếp theo này quét bộ nhớ của game để tìm các chuỗi văn bản (text strings). Cách hoạt động của nó rất giống với trình quét bộ nhớ của Cheat Engine khi bạn chọn kiểu giá trị là **String**.

```lua
BASEADDRESS = getAddress("Game.exe")

function findString(str) -- ①
    local len = string.len(str)
    local chunkSize = 4096 -- ②
    local chunkStep = chunkSize - len -- ③
    print("Found '" .. str .. "' at:")
    for address = BASEADDRESS, (BASEADDRESS + 0x2ffffff), chunkStep do -- ④
        local chunk = readBytes(address, chunkSize, true)
        if (not chunk) then break end
        for c = 0, chunkSize - len do -- ⑤
            checkForString(address, chunk, c, str, len) -- ⑥
        end
    end
end

function checkForString(address, chunk, start, str, len)
    for i = 1, len do
        if (chunk[start + i] ~= string.byte(str, i)) then
            return false
        end
    end
    print(string.format("\t0x%x", address + start)) -- ⑦
end

findString("hello") -- ⑧
findString("world") -- ⑨
```

Sau khi lấy được địa chỉ nền, hàm `findString()` được định nghĩa (`①`), nhận vào một chuỗi `str` làm tham số. Hàm này duyệt qua bộ nhớ của game (`④`) theo từng khối (chunk) có kích thước `4,096` byte (`②`). Các khối được quét tuần tự, trong đó mỗi khối mới bắt đầu lùi lại `len` (độ dài của `str`) byte trước điểm kết thúc của khối trước đó (`③`) để tránh bỏ sót trường hợp một chuỗi bắt đầu ở cuối khối này và kết thúc ở đầu khối kế tiếp.

Khi `findString()` đọc từng khối, nó duyệt qua mọi byte cho đến điểm chồng lấn (overlap point) trong khối (`⑤`), truyền từng đoạn con vào hàm `checkForString()` (`⑥`). Nếu `checkForString()` đối khớp thành công đoạn con đó với `str`, nó sẽ in địa chỉ của đoạn con đó ra cửa sổ console (`⑦`).

Cuối cùng, để tìm tất cả các địa chỉ đang lưu giữ chuỗi `"hello"` và `"world"`, hai lời gọi `findString("hello")` (`⑧`) và `findString("world")` (`⑨`) được thực thi. Bằng cách sử dụng đoạn mã này để tìm kiếm các chuỗi gỡ lỗi (debug strings) nhúng sẵn trong tệp nhị phân và kết hợp nó với đoạn mã tìm phần đầu hàm ở mục trước, tôi có thể định vị hàng loạt hàm nội bộ bên trong một trò chơi chỉ trong vài giây.

## Lời kết (Closing Thoughts)

Đến đây, bạn đã có được hiểu biết nền tảng về Cheat Engine và cách công cụ này vận hành. Cheat Engine là một công cụ vô cùng quan trọng trong bộ đồ nghề của bạn, và tôi khuyến khích bạn tự mình trải nghiệm thực tế bằng cách làm theo hai bài thực hành *"Chỉnh sửa bộ nhớ cơ bản"* và *"Quét con trỏ (Pointer Scanning)"* ở trên cũng như tự mày mò thử nghiệm thêm.

### Tối ưu hóa mã đọc bộ nhớ (Optimizing Memory Code)

Do chi phí hệ thống (overhead) của thao tác đọc bộ nhớ rất cao, việc tối ưu hóa là cực kỳ quan trọng khi bạn viết mã có thực hiện các tác vụ đọc bộ nhớ. Trong đoạn mã trước đó, hãy chú ý rằng hàm `findString()` không sử dụng hàm `readString()` tích hợp sẵn của Lua engine. Thay vào đó, nó đọc từng khối bộ nhớ lớn rồi tự quét chuỗi mong muốn trên vùng đệm cục bộ. Hãy cùng phân tích các con số cụ thể.

Một phép quét dùng `readString()` sẽ cố gắng đọc một chuỗi dài `len` byte tại *mọi* địa chỉ bộ nhớ khả dĩ. Điều này đồng nghĩa nó sẽ phải đọc tối đa $(0\text{x}2\text{FFFFFF} \times len + len)$ byte. Trong khi đó, `findString()` đọc theo từng khối `4,096` byte và tự quét tìm chuỗi khớp ở cục bộ. Tổng lượng dữ liệu nó phải đọc tối đa chỉ là $\big(0\text{x}2\text{FFFFFF} + 4096 + (0\text{x}2\text{FFFFFF} / (4096 - 10)) \times len\big)$ byte. Khi tìm kiếm một chuỗi có độ dài `10` ký tự, số byte mà mỗi phương pháp phải đọc lần lượt là **`503,316,480` byte** và **`50,458,923` byte**.

Không chỉ đọc ít dữ liệu hơn hẳn một bậc độ lớn, `findString()` còn phát sinh số lần gọi đọc bộ nhớ ít hơn rất nhiều. Việc đọc theo từng khối `4,096` byte chỉ đòi hỏi tổng cộng $\big(0\text{x}2\text{FFFFFF} / (4096 - len)\big)$ lần gọi đọc. Hãy so sánh con số đó với phép quét dùng `readString()`, vốn cần tới `0x2FFFFFF` (hơn 50 triệu) lần gọi đọc. Phép quét bằng `findString()` là một cải tiến khổng lồ bởi vì chi phí phát sinh cho mỗi lần *triệu gọi thao tác đọc* (tức lời gọi hệ thống `ReadProcessMemory` qua ranh giới User/Kernel) đắt đỏ hơn rất nhiều so với việc tăng kích thước khối dữ liệu đọc trong một lần. *(Lưu ý rằng tôi chọn con số `4,096` một cách khá tùy ý — tương ứng kích thước một trang nhớ chuẩn 4 KB trên Windows. Tôi giữ kích thước khối tương đối nhỏ vì việc đọc bộ nhớ tốn thời gian, và sẽ khá lãng phí nếu đọc liền bốn trang nhớ cùng lúc chỉ để tìm một chuỗi nằm ngay ở trang đầu tiên.)*

---

:::modern2026 Tiến hóa của Cheat Engine: Từ v6.3/6.5 (2016) đến Cheat Engine 7.5 / 7.6 (2026) | status=evolved
Kể từ thời điểm cuốn sách được xuất bản (khoảng Cheat Engine 6.3–6.5), Cheat Engine đã phát triển thành một nền tảng dịch ngược đa năng ở bản **7.5 / 7.6 (2026)** với nhiều năng lực vượt xa một trình quét RAM đơn thuần:
- **DBVM (Dark Byte Virtual Machine):** Chế độ **hypervisor (Ring -1)** cho phép đọc/ghi bộ nhớ và đặt breakpoint ở tầng ảo hóa phần cứng (EPT/NPT) mà không cần chạm vào các thanh ghi gỡ lỗi (`DR0`–`DR7`) hay sửa đổi trang nhớ (`PAGE_GUARD`) trên Windows, giúp qua mặt nhiều cơ chế kiểm tra debugger ở user-mode.
- **Ultimap2 (dựa trên Intel Processor Trace):** Tận dụng tính năng phần cứng **Intel PT** của CPU để ghi lại luồng thực thi nhánh lệnh (branch trace) với chi phí hiệu năng cực thấp, giúp lọc chính xác hàm nào vừa được gọi khi thực hiện một hành động trong game mà không gây giật lag như phương pháp DBVM truyền thống.
- **Mono & Unity IL2CPP Dissector / Unreal Engine Structure Dissector:** Tích hợp sẵn trình phân tích metadata cho `.NET`/Mono và Unity IL2CPP (liệt kê trực tiếp tên class, trường dữ liệu, method offset và giải mã chuỗi/symbol), giúp việc xác định cấu trúc nhân vật trên các game Unity/Unreal trở nên trực quan thay vì mò từng offset thủ công.
- **CEServer (Cross-Platform Remote Scanning):** Một daemon gọn nhẹ chạy trên **Android (ARM/ARM64)**, **Linux** hoặc **macOS**, cho phép giao diện Cheat Engine trên Windows kết nối qua mạng/ADB để quét bộ nhớ và gỡ lỗi tiến trình từ xa.
:::

:::modern2026 Thực tế Game Online & Anti-Cheat năm 2026: Phòng thủ Ring 0 & ObRegisterCallbacks | status=obsolete
Trong bối cảnh **game online thương mại năm 2026**, việc gắn trực tiếp Cheat Engine vào tiến trình game để quét bộ nhớ, tạo trainer `.exe` hay chạy script Lua là **bất khả thi theo cách thông thường**:
- **Tước quyền truy cập Handle từ Kernel (Ring 0):** Tất cả các hệ thống Anti-Cheat phổ biến hiện nay (**Riot Vanguard**, **Easy Anti-Cheat / EAC**, **BattlEye**, **RICOCHET**) đều chạy trình điều khiển nhân (kernel-mode driver) và đăng ký callback hệ thống **`ObRegisterCallbacks`** của Windows. Ngay khi Cheat Engine gọi `OpenProcess()`, driver Anti-Cheat sẽ chặn và tước bỏ các quyền `PROCESS_VM_READ`, `PROCESS_VM_WRITE` và `PROCESS_VM_OPERATION` khỏi handle trả về, khiến mọi thao tác đọc/quét bộ nhớ thất bại tức thì.
- **Quét chữ ký & Phát hiện driver/hypervisor:** Anti-Cheat chủ động quét tiêu đề cửa sổ, chuỗi đặc trưng, chữ ký tệp nhị phân của Cheat Engine, phát hiện driver `dbk64.sys` hoặc đo sai lệch thời gian bằng lệnh `RDTSC` để nhận diện môi trường hypervisor như DBVM.

Tuy vậy, toàn bộ kiến thức nền tảng trong chương này — từ tư duy thu hẹp kết quả bằng entropy, nhận diện kiểu dữ liệu, cơ chế Pointer Chain, AoB Pattern Scanning cho tới nguyên lý tối ưu hóa I/O theo trang nhớ `4,096` byte — **vẫn hoàn toàn giữ nguyên giá trị** khi học tập trên game offline/single-player, kiểm thử QA hoặc thực hành trong môi trường lab không có Anti-Cheat nhân hệ điều hành.
:::
