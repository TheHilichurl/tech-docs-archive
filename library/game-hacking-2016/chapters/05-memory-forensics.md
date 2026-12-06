# Chương 5: Pháp y Bộ nhớ Nâng cao (Advanced Memory Forensics)

Dù bạn hack game như một sở thích hay một công việc kinh doanh, sớm muộn gì bạn cũng sẽ rơi vào thế tiến thoái lưỡng nan: một bên là tảng đá, bên kia là... một bản kết xuất bộ nhớ (memory dump) rối rắm không thể hiểu nổi. Cho dù đó là cuộc chạy đua với một nhà phát triển bot đối thủ để tung ra tính năng được nhiều người mong đợi, cuộc chiến chống lại chuỗi bản cập nhật liên tục từ hãng game, hay vật lộn để định vị một cấu trúc dữ liệu phức tạp nào đó trong bộ nhớ, bạn đều cần đến kỹ năng pháp y bộ nhớ (memory forensics) thượng thừa để giành phần thắng.

Việc phát triển bot thành công luôn giữ thế cân bằng mong manh trên đỉnh cao của tốc độ và kỹ năng. Những hacker kiên trì phải vượt qua thử thách bằng cách nhanh chóng tung ra các tính năng khéo léo, phản ứng tức thì trước các bản cập nhật game, và sẵn sàng truy tìm ngay cả những mảnh dữ liệu khó nắm bắt nhất. Tuy nhiên, để làm được điều đó, bạn cần có sự am hiểu sâu sắc về các mẫu bộ nhớ phổ biến (common memory patterns), các cấu trúc dữ liệu nâng cao, và mục đích của từng loại dữ liệu khác nhau.

Ba khía cạnh đó của pháp y bộ nhớ có lẽ là những vũ khí lợi hại nhất trong kho đồ nghề của bạn, và chương này sẽ hướng dẫn bạn cách sử dụng chúng. Trước hết, tôi sẽ bàn về các kỹ thuật quét bộ nhớ nâng cao (advanced memory-scanning), tập trung vào việc tìm kiếm dữ liệu thông qua việc thấu hiểu mục đích và cách sử dụng của nó. Tiếp theo, tôi sẽ chỉ cho bạn cách dùng các mẫu bộ nhớ (memory patterns) để đối phó với các bản cập nhật game và tinh chỉnh lại bot của mình mà không cần phải dò lại toàn bộ địa chỉ từ con số không. Cuối cùng, tôi sẽ giải phẫu bốn cấu trúc dữ liệu phức tạp phổ biến nhất trong thư viện chuẩn C++ (`std::string`, `std::vector`, `std::list`, và `std::map`) để bạn có thể nhận diện chúng trong bộ nhớ và liệt kê toàn bộ nội dung bên trong. Đến cuối chương, tôi hy vọng bạn sẽ nắm vững kỹ năng pháp y bộ nhớ ở mức độ sâu sắc và tự tin chinh phục bất kỳ thử thách nào liên quan đến việc quét bộ nhớ.

---

## Quét bộ nhớ nâng cao (Advanced Memory Scanning)

Trong mã nguồn của một trò chơi, mỗi mảnh dữ liệu đều mang một định nghĩa lạnh lùng và có tính toán chặt chẽ. Thế nhưng khi trò chơi đang vận hành, toàn bộ dữ liệu ấy hòa quyện lại để tạo nên một thứ hoàn toàn mới. Người chơi chỉ trải nghiệm khung cảnh tuyệt đẹp, âm thanh sống động và những cuộc phiêu lưu kịch tính; dữ liệu vận hành phía sau những trải nghiệm đó hoàn toàn vô hình với họ.

Hãy hình dung bối cảnh sau: Hacker A vừa bắt đầu mày mò tựa game yêu thích, muốn tự động hóa vài thao tác nhàm chán bằng một con bot. Cậu ta chưa có cái nhìn toàn diện về bộ nhớ; với cậu ta, dữ liệu chỉ là những giả định. Cậu ta nghĩ: *"Mình đang có 500 máu, vậy mình có thể tìm ra địa chỉ của máu bằng cách bảo Cheat Engine quét một số nguyên 4-byte có giá trị 500."* Hacker A có một cách hiểu đúng về dữ liệu: nó chỉ là thông tin (giá trị) được lưu tại các vị trí cụ thể (địa chỉ) theo các cấu trúc đã định nghĩa (kiểu dữ liệu).

Giờ hãy hình dung Hacker B, người đã hiểu rõ tựa game từ trong ra ngoài; cô ấy biết việc chơi game làm thay đổi trạng thái của nó trong bộ nhớ như thế nào, và dữ liệu không còn giữ được bí mật gì trước mắt cô. Cô ấy biết rằng mọi thuộc tính được định nghĩa của dữ liệu đều có thể được suy ra dựa trên *mục đích* của nó. Khác với Hacker A, Hacker B sở hữu tư duy về dữ liệu vượt ra khỏi giới hạn của một khai báo biến đơn lẻ: cô ấy xem xét **mục đích (purpose)** và **cách sử dụng (usage)** của dữ liệu. Trong phần này, chúng ta sẽ đi sâu vào cả hai yếu tố đó.

Mỗi mảnh dữ liệu trong game đều có một mục đích riêng, và tại một thời điểm nào đó, mã assembly của game bắt buộc phải tham chiếu đến dữ liệu ấy để thực hiện mục đích đó. Việc tìm ra đoạn mã độc nhất sử dụng một mảnh dữ liệu đồng nghĩa với việc bạn tìm thấy một "dấu mốc" không phụ thuộc phiên bản (version-agnostic marker) — nó sẽ tồn tại bền bỉ qua các bản cập nhật game cho đến khi dữ liệu bị xóa bỏ hoặc mục đích của nó thay đổi. Hãy để tôi cho bạn thấy tại sao điều này lại quan trọng đến vậy.

### Suy luận mục đích của dữ liệu (Deducing Purpose)

Cho đến lúc này, tôi mới chỉ chỉ cho bạn cách quét mù (blindly search) bộ nhớ để tìm một mảnh dữ liệu cụ thể mà không xét đến cách nó được sử dụng. Phương pháp này có thể hiệu quả, nhưng không phải lúc nào cũng tối ưu. Trong nhiều trường hợp, sẽ nhanh hơn rất nhiều nếu bạn suy luận mục đích của dữ liệu, xác định đoạn mã nào có khả năng dùng đến dữ liệu đó, rồi định vị đoạn mã ấy để cuối cùng tìm ra địa chỉ của dữ liệu.

Nghe có vẻ không dễ dàng, nhưng việc *"quét bộ nhớ game tìm một giá trị thuộc một kiểu dữ liệu cụ thể, rồi liên tục lọc danh sách kết quả dựa trên các tiêu chí thay đổi"* — điều bạn đã học từ trước đến nay — cũng đâu có nhẹ nhàng gì. Vậy hãy cùng xem cách chúng ta có thể định vị địa chỉ của chỉ số máu (health) dựa trên mục đích của nó. Hãy xét đoạn mã trong Listing 5-1.

```cpp
struct PlayerVital {
    int current, maximum;
};
PlayerVital health;
// --snip--
printString("Health: %d of %d\n", health.current, health.maximum);
```

*Listing 5-1: Một cấu trúc chứa các chỉ số sinh tồn của người chơi và hàm hiển thị chúng*

Nếu bạn giả định rằng `printString()` là một hàm cầu kỳ dùng để vẽ chữ lên giao diện trong game (in-game interface), thì đoạn mã trên khá sát với những gì bạn sẽ bắt gặp trong một tựa game thực tế. Cấu trúc `PlayerVital` có hai thuộc tính: giá trị hiện tại (`current`) và giá trị tối đa (`maximum`). Biến `health` có kiểu `PlayerVital`, nên nó cũng mang hai thuộc tính này. Chỉ riêng từ cái tên, bạn đã có thể suy luận rằng `health` tồn tại để hiển thị thông tin về máu của người chơi, và bạn thấy mục đích này được thực thi khi `printString()` sử dụng dữ liệu đó.

Ngay cả khi không có mã nguồn, bạn vẫn có thể rút ra những kết luận tương tự một cách trực giác chỉ bằng cách nhìn vào dòng chữ hiển thị máu trên giao diện game — suy cho cùng, máy tính chẳng thể làm gì nếu thiếu mã lệnh. Bên cạnh bản thân biến `health`, chắc chắn phải tồn tại một vài thành phần mã lệnh để hiển thị dòng chữ này cho người chơi. Thứ nhất, phải có một hàm nào đó để hiển thị văn bản. Thứ hai, các chuỗi `"Health"` và `"of"` phải nằm đâu đó gần đấy.

:::note Ghi chú từ tác giả
Tại sao tôi lại giả định đoạn văn bản được tách thành hai chuỗi riêng biệt thay vì một chuỗi duy nhất? Giao diện game cho thấy giá trị máu hiện tại nằm giữa hai từ này, nhưng có rất nhiều cách để làm điều đó, bao gồm chuỗi định dạng (format strings), hàm `strcat()`, hoặc căn chỉnh văn bản bằng nhiều lời gọi hàm hiển thị chữ khác nhau. Khi phân tích dữ liệu, tốt nhất bạn nên giữ các giả định ở mức rộng để bao quát mọi khả năng.
:::

Để tìm ra `health` mà không cần dùng trình quét bộ nhớ (memory scanner), chúng ta có thể tận dụng hai chuỗi phân biệt này. Tuy nhiên, có lẽ chúng ta chẳng hề biết hàm hiển thị chữ trông ra sao, nằm ở đâu, hay được gọi bao nhiêu lần. Thực tế mà nói, những chuỗi ký tự này là tất cả manh mối chúng ta có để tìm kiếm, và thế là quá đủ. Hãy cùng thực hành từng bước.

### Tìm máu của người chơi bằng OllyDbg (Finding the Player's Health with OllyDbg)

Trong phần này, tôi sẽ hướng dẫn bạn từng bước cách lần theo dấu vết cấu trúc `health`, đồng thời tôi cũng đã đính kèm tệp thực thi mẫu trong bộ tài nguyên của sách. Để thực hành trực tiếp, bạn có thể dùng tệp `Chapter5_AdvancedMemoryForensics_Scanning.exe`.

Đầu tiên, hãy mở OllyDbg và đính kèm (attach) vào tệp thực thi. Sau đó, mở cửa sổ **Executable modules** của OllyDbg và nhấp đúp vào module chính; trong ví dụ của tôi, module chính là tệp `.exe` duy nhất trong danh sách module.

Cửa sổ **CPU** sẽ hiện ra. Lúc này, nhấp chuột phải vào khung **Disassembler** và chọn **Search for ▸ All referenced text strings**. Thao tác này sẽ mở ra cửa sổ **References**, như minh họa ở Hình 5-1.

![Hình 5-1: Cửa sổ References của OllyDbg chỉ hiển thị một danh sách các chuỗi ký tự. Trong một tựa game thực tế, số lượng chuỗi sẽ nhiều hơn bốn rất nhiều.](./assets/figures/fig-5-1.png)

Từ cửa sổ này, nhấp chuột phải và chọn **Search for text**. Một hộp thoại tìm kiếm sẽ xuất hiện. Nhập chuỗi bạn đang tìm như minh họa ở Hình 5-2, và mở rộng phạm vi tìm kiếm hết mức có thể bằng cách bỏ chọn **Case sensitive** và bật **Entire scope**.

![Hình 5-2: Tìm kiếm chuỗi ký tự trong OllyDbg](./assets/figures/fig-5-2.png)

Nhấn **OK** để thực thi tìm kiếm. Cửa sổ **References** sẽ được đưa trở lại tiêu điểm với kết quả khớp đầu tiên được tô sáng. Nhấp đúp vào kết quả đó để xem đoạn mã assembly sử dụng chuỗi này bên trong cửa sổ **CPU**. Khung Disassembler sẽ tập trung vào dòng lệnh tại địa chỉ `0x401030`, nơi đẩy tham số chuỗi định dạng (format string) cho hàm `printString()`. Bạn có thể thấy dòng lệnh này ở Hình 5-3, nơi tôi đã tô sáng toàn bộ khối lời gọi hàm.

![Hình 5-3: Xem lời gọi hàm printString() trong khung Disassembler của cửa sổ CPU](./assets/figures/fig-5-3.png)

Bằng cách đọc mã assembly, bạn có thể hiểu cực kỳ chính xác tựa game đang làm gì. Dấu ngoặc vuông màu đen bên trái cho thấy chuỗi `"Health"` nằm trong một lời gọi hàm. Hãy để ý các đối số truyền vào hàm đó. Theo đúng thứ tự, chúng là `EAX` ❶, `ECX` ❷, và chuỗi định dạng tại `0x4020D0` ❸. `EAX` mang giá trị tại `0x40301C`, `ECX` mang giá trị tại `0x403018`, và chuỗi định dạng chứa từ `Health`. Vì chuỗi này có hai vị trí chèn định dạng (format placeholders — `%d`), bạn có thể suy ra rằng hai tham số còn lại chính là đối số cho hai vị trí đó.

Khi đã biết các đối số là gì và biết chúng được đẩy lên ngăn xếp (push) theo thứ tự đảo ngược, bạn có thể suy ngược lại và kết luận rằng mã nguồn gốc trông tương tự như Listing 5-2.

```cpp
int currentHealth; // giá trị tại 0x403018
int maxHealth;     // giá trị tại 0x40301C
// --snip--
someFunction("Health: %d of %d\n",
    currentHealth, maxHealth);
```

*Listing 5-2: Cách một game hacker diễn giải đoạn mã assembly được biên dịch từ Hình 5-3*

Các giá trị nạp vào `EAX` và `ECX` nằm liền kề nhau trong bộ nhớ, điều này có nghĩa là chúng rất có thể thuộc cùng một cấu trúc (`struct`). Tuy nhiên, để đơn giản hóa, ví dụ trên chỉ thể hiện chúng dưới dạng các định nghĩa biến rời rạc. Dù theo cách nào, đây chính là hai con số được dùng để hiển thị máu của người chơi. Vì cả hai giá trị quan trọng này đều được hiển thị trên giao diện người dùng của game, ta rất dễ đưa ra suy luận về đoạn mã nền tảng dùng để hiển thị chúng. Khi bạn biết mục đích của một mảnh dữ liệu, bạn có thể nhanh chóng tìm ra đoạn mã chịu trách nhiệm thực thi mục đích đó; trong trường hợp này, hiểu biết ấy đã giúp ta tìm nhanh ra cả hai địa chỉ.

Trong nhiều trường hợp, việc tìm địa chỉ có thể dễ dàng như thế, nhưng một số dữ liệu mang mục đích phức tạp đến mức rất khó đoán xem phải tìm cái gì. Chẳng hạn, tìm cách tra cứu dữ liệu bản đồ hay tọa độ nhân vật trong OllyDbg có thể khá hóc búa.

Chuỗi ký tự không phải là những dấu mốc duy nhất bạn có thể dùng để tìm dữ liệu mình muốn thay đổi trong game, nhưng chúng chắc chắn là thứ dễ giảng giải nhất mà không cần đưa ra những ví dụ gượng ép. Hơn nữa, một số tựa game có nhúng các chuỗi ghi nhật ký (logging) hoặc thông báo lỗi ngay trong mã nguồn, và việc dạo quanh cửa sổ *Referenced text strings* của OllyDbg có thể là cách nhanh chóng để kiểm tra xem những chuỗi đó có tồn tại hay không. Nếu bạn làm quen được với thói quen ghi log của tựa game, bạn sẽ tìm ra các giá trị còn dễ dàng hơn nữa.

### Xác định địa chỉ mới sau khi game cập nhật (Determining New Addresses After Game Updates)

Khi mã nguồn ứng dụng được chỉnh sửa và biên dịch lại, một tệp nhị phân (binary) hoàn toàn mới phản ánh các thay đổi sẽ được tạo ra. Tệp nhị phân mới này có thể rất giống phiên bản trước, hoặc cũng có thể khác biệt một trời một vực; mức độ chênh lệch giữa hai phiên bản tỷ lệ thuận với độ phức tạp của các thay đổi ở tầng cao. Những thay đổi nhỏ, như sửa nội dung chuỗi ký tự hoặc cập nhật hằng số, thường giữ cho hai tệp nhị phân gần như y hệt nhau và ít khi ảnh hưởng đến địa chỉ của mã lệnh hay dữ liệu. Thế nhưng những thay đổi lớn hơn — như thêm tính năng mới, thiết kế lại giao diện người dùng, tái cấu trúc (refactor) hệ thống bên trong, hay bổ sung nội dung mới cho game — thường khiến vị trí của các vùng nhớ quan trọng bị dịch chuyển.

Do liên tục vá lỗi, cải thiện nội dung và bổ sung tính năng, game trực tuyến nằm trong nhóm những loại phần mềm biến đổi nhanh bậc nhất. Một số tựa game phát hành bản cập nhật đều đặn mỗi tuần một lần, và giới hacker game thường phải dành phần lớn thời gian để dịch ngược các tệp nhị phân mới nhằm cập nhật bot của mình cho tương thích.

Nếu bạn xây dựng những con bot phức tạp, chúng sẽ ngày càng phụ thuộc vào một nền móng gồm rất nhiều địa chỉ bộ nhớ. Khi bản cập nhật ập đến, việc xác định địa chỉ mới cho hàng loạt giá trị và hàm là công việc tốn nhiều thời gian nhất mà bạn không thể tránh khỏi. Dựa vào các *"Mẹo giành chiến thắng trong cuộc đua cập nhật"* (bên dưới) sẽ mang lại rất nhiều lợi thế, nhưng bản thân các mẹo ấy không tự tìm giúp bạn những địa chỉ mới. Bạn có thể tự động tìm một số địa chỉ bằng các kịch bản (script) Cheat Engine, nhưng cách đó cũng không phải lúc nào cũng trơn tru. Đôi khi, bạn vẫn phải xắn tay áo lên làm thủ công.

Nếu bạn cố "phát minh lại bánh xe" và đi tìm lại những địa chỉ đó theo đúng quy trình mò mẫm ban đầu, bạn đang lãng phí thời gian của chính mình. Thực tế, bạn đang nắm trong tay một lợi thế cực lớn: tệp nhị phân cũ và chính các địa chỉ cũ. Chỉ cần kết hợp hai thứ này, bạn có thể tìm lại từng địa chỉ cần cập nhật chỉ trong một phần nhỏ thời gian so với trước đây.

Hình 5-4 cho thấy hai bản dịch mã (disassembly) khác nhau: bên trái là tệp nhị phân mới của game và bên phải là phiên bản trước đó. Tôi trích xuất hình ảnh này từ một tựa game có thật (xin phép giấu tên) để mang đến cho bạn một ví dụ thực tế.

> #### Tự động tìm `currentHealth` và `maxHealth`
>
> Trong mục *"Searching for Assembly Patterns"* ở trang 19 và *"Searching for Strings"* ở trang 21 (Chương 1), tôi đã giới thiệu một vài script Lua của Cheat Engine và giải thích cách chúng hoạt động. Bằng cách sử dụng hàm `findString()` trong các ví dụ đó, bạn có thể khiến Cheat Engine tự động định vị địa chỉ của chuỗi định dạng mà chúng ta vừa tìm thủ công trong OllyDbg. Tiếp theo, bạn có thể viết một hàm nhỏ để quét địa chỉ này nằm ngay sau byte `0x68` (mã máy của lệnh `PUSH`, như bạn có thể thấy bên cạnh nó tại `0x401030` trong Hình 5-3) nhằm định vị địa chỉ của đoạn mã đẩy chuỗi lên ngăn xếp. Sau đó, bạn chỉ cần đọc 4 byte tại `pushAddress - 5` và `pushAddress - 12` để lần lượt lấy được `currentHealth` và `maxHealth`.
>
> Điều này có vẻ không mấy hữu ích vì chúng ta đã tìm sẵn các địa chỉ rồi, nhưng nếu đây là một tựa game thực tế, những địa chỉ này sẽ thay đổi ngay khi có bản cập nhật mới. Việc tận dụng kiến thức này để tự động hóa quá trình tìm kiếm lại cực kỳ giá trị. Nếu bạn sẵn sàng đón nhận thử thách, hãy thử viết script đó xem sao!

![Hình 5-4: So sánh song song hai bản dịch mã (disassembly) của hai phiên bản thuộc cùng một tựa game](./assets/figures/fig-5-4.png)

Con bot của tôi đã sửa đổi đoạn mã tại địa chỉ `0x047B542` (bên phải), và tôi cần tìm đoạn mã tương ứng trong phiên bản mới — thứ mà sau đó tôi phát hiện nằm ở `0x047B672` (bên trái). Lệnh `CALL` này gọi một hàm phân tích gói tin (packet-parsing function) mỗi khi có gói tin được gửi về. Để tìm ra địa chỉ này vào lần đầu tiên (và chữ "lần đầu" ở đây là cách đó khoảng 100 bản cập nhật), tôi đã phải tự giải mã giao thức mạng của game, đặt breakpoint trên hàng loạt lời gọi API mạng, chạy từng bước qua quá trình thực thi (step through), và kiểm tra dữ liệu trên ngăn xếp cho đến khi bắt gặp thứ gì đó khớp với kỳ vọng dựa trên hiểu biết của tôi về giao thức.

> #### Mẹo giành chiến thắng trong cuộc đua cập nhật (Tips for Winning the Update Race)
>
> Trên những thị trường đã bão hòa, việc trở thành nhà phát triển bot đầu tiên tung ra bản cập nhật ổn định là yếu tố sống còn quyết định thành công. Cuộc đua bắt đầu ngay khoảnh khắc tựa game vừa cập nhật, và những hacker quyết tâm đạt tốc độ nhanh nhất sẵn sàng bỏ ra hàng trăm giờ chuẩn bị trước. Dưới đây là những phương pháp phổ biến nhất để luôn dẫn đầu:
>
> - **Tạo cảnh báo cập nhật (Create update alarms):** Bằng cách viết phần mềm tự động báo động cho bạn ngay khi game có bản vá (patch), bạn có thể bắt tay vào cập nhật bot sớm nhất có thể.
> - **Tự động hóa việc cài đặt bot (Automate bot installs):** Các game thường lên lịch cập nhật định kỳ vào những khung giờ ít người chơi online nhất. Người dùng bot (botter) rất ghét việc phải thức dậy giữa đêm để tải phần mềm mới trước khi treo bot tiếp, nhưng họ cực kỳ thích thú khi thức dậy và thấy bot đã âm thầm tự cài đặt bản mới xong xuôi trong lúc game đang patch.
> - **Sử dụng ít địa chỉ hơn (Use fewer addresses):** Càng ít thứ phải cập nhật thì càng tốt. Gom nhóm các dữ liệu liên quan vào chung các cấu trúc (`struct`) và loại bỏ việc phụ thuộc vào những địa chỉ bộ nhớ không cần thiết sẽ giúp bạn tiết kiệm khối thời gian.
> - **Có bộ kiểm thử tốt (Have great test cases):** Dữ liệu thay đổi, và hacker cũng có thể mắc sai lầm. Sở hữu phương pháp kiểm thử nhanh từng tính năng chính là ranh giới giữa một con bot chạy ổn định với một con bot văng game (crash) ngẫu nhiên, khiến nhân vật của người dùng chết oan, hoặc thậm chí dẫn đến việc tài khoản của họ bị khóa (ban) vĩnh viễn.
>
> Tấn công các bản cập nhật bằng những thói quen này sẽ mang lại cho bạn lợi thế xuất phát cực lớn, nhưng bấy nhiêu đó chưa chắc đã đủ đưa bạn tới chiến thắng. Trên hết, hãy nỗ lực thấu hiểu kỹ thuật dịch ngược (reverse engineering) càng sâu sắc càng tốt và biến sự am hiểu đó thành lợi thế của riêng bạn.

Tôi hoàn toàn có thể lặp lại quy trình vất vả ban đầu cho cả hơn 100 bản cập nhật kể từ đó, nhưng điều ấy là không cần thiết. Đoạn mã lệnh hầu như không đổi suốt nhiều năm, cho phép tôi dùng các mẫu (pattern) từ mã cũ để tìm ra địa chỉ của lời gọi hàm ấy trong mã mới.

Giờ hãy xem xét khối mã assembly dưới đây:

```asm
PUSH EDI
PUSH EAX
LEA EAX,DWORD PTR SS:[EBP-C]
MOV DWORD PTR FS:[0],EAX
MOV DWORD PTR SS:[EBP-10],ESP
MOV DWORD PTR SS:[EBP-220],-1
MOV DWORD PTR SS:[EBP-4],0
```

Trông quen mắt chứ? Hãy đối chiếu nó với Hình 5-4, và bạn sẽ thấy chính xác đoạn mã này nằm ngay phía trên lời gọi hàm được tô sáng trong cả hai phiên bản của game. Bất kể nó thực hiện chức năng gì, tổ hợp các thao tác này trông khá đặc trưng; bởi số lượng các offset khác nhau mà đoạn mã sử dụng tương đối theo thanh ghi `EBP`, rất khó có khả năng một khối lệnh giống hệt như vậy lại xuất hiện ở bất kỳ chỗ nào khác trong tệp nhị phân.

Mỗi khi cần cập nhật địa chỉ này, tôi chỉ việc mở tệp nhị phân cũ trong OllyDbg, tô đen khối lệnh này, nhấp chuột phải và chọn **Asm2Clipboard ▸ Copy fixed asm to clipboard**. Sau đó, tôi mở tệp nhị phân mới trong OllyDbg, chuyển đến cửa sổ **CPU**, nhấn **CTRL-S**, dán đoạn mã assembly vào và nhấn **Find**. Trong 9,5 trên 10 trường hợp, thao tác này đưa tôi đến ngay phía trên lời gọi hàm tôi cần tìm ở phiên bản mới.

Khi một bản cập nhật xuất hiện, bạn có thể áp dụng cùng phương pháp này để tìm lại gần như toàn bộ các địa chỉ đã biết. Nó sẽ hiệu quả với mọi địa chỉ mà bạn dễ dàng nhận diện trong mã assembly. Tuy nhiên, có một vài lưu ý nhỏ cần ghi nhớ:

- OllyDbg giới hạn tìm kiếm tối đa tám lệnh (operations), nên bạn phải tìm các khối mã đánh dấu có kích thước từ tám lệnh trở xuống.
- Các lệnh bạn dùng không được chứa các địa chỉ tuyệt đối khác, vì những địa chỉ đó nhiều khả năng cũng đã bị thay đổi.
- Nếu phần mã nguồn của game có sử dụng địa chỉ bạn đang tìm bị sửa đổi, cấu trúc mã máy ở khu vực đó có thể sẽ khác đi.
- Nếu tựa game đổi trình biên dịch (compiler) hoặc thay đổi thiết lập tối ưu hóa (optimization settings), gần như toàn bộ mã máy sinh ra sẽ hoàn toàn khác biệt.

Như đã thảo luận trong mục *"Tự động tìm `currentHealth` và `maxHealth`"*, bạn sẽ hưởng lợi rất lớn nếu viết script thực hiện tự động những tác vụ này thay mình. Những game hacker chuyên nghiệp đầu tư rất nhiều công sức để tự động hóa việc định vị càng nhiều địa chỉ càng tốt, và một số con bot xuất sắc nhất được thiết kế để tự dò ra toàn bộ địa chỉ ngay tại thời điểm chạy (runtime), ở mọi lần khởi động. Ban đầu việc này có thể tốn kha khá công sức, nhưng đây chắc chắn là khoản đầu tư sinh lời xứng đáng.

:::concept Giải nghĩa Kỹ thuật: Signature / AoB Scanning chống gãy offset sau khi game cập nhật
**Signature Scanning** (hay còn gọi là **Array of Bytes — AoB Scanning**) là kỹ thuật định vị một đoạn mã hoặc vùng dữ liệu dựa trên **chuỗi byte mã máy đặc trưng** thay vì dựa vào một địa chỉ bộ nhớ cố định (hardcoded address).

1. **Vấn đề của địa chỉ tĩnh:** Khi game được biên dịch lại sau mỗi bản vá (hoặc bị ASLR — *Address Space Layout Randomization* dịch chuyển base address mỗi lần khởi chạy), địa chỉ hàm và biến toàn cục sẽ bị xê dịch.
2. **Cơ chế Wildcard (`??`):** Khác với cách tìm chuỗi lệnh cố định trong OllyDbg (dễ gãy nếu chỉ một offset biến cục bộ hoặc địa chỉ hàm gọi thay đổi), AoB Scan biểu diễn chữ ký dưới dạng chuỗi hex có ký tự đại diện (wildcard):
   - Ví dụ: `57 50 8D 45 F4 64 A3 00 00 00 00 89 65 F0 C7 85 ?? ?? ?? ?? FF FF FF FF E8 ?? ?? ?? ??`
   - Các byte opcode cố định (`57` = `PUSH EDI`, `50` = `PUSH EAX`, `E8` = `CALL rel32`) được giữ nguyên, còn các byte chứa địa chỉ tương đối hoặc offset lớn có nguy cơ thay đổi giữa các bản build được thay bằng `??`.
3. **Trích xuất địa chỉ đích (RIP-Relative / Offset Extraction):** Trên kiến trúc x64 hiện đại, lệnh truy cập biến toàn cục thường dùng định địa chỉ tương đối theo thanh ghi `RIP` (ví dụ `48 8B 05 ?? ?? ?? ??` cho `MOV RAX, [RIP + rel32]`). Sau khi tìm được vị trí khớp mẫu AoB, bot chỉ cần đọc 4 byte `int32_t` tại vị trí `??` rồi tính `target = instruction_end + rel32` để lấy chính xác địa chỉ dữ liệu mà không cần cập nhật thủ công qua hàng chục bản vá nhỏ.
:::

---

## Nhận diện các cấu trúc phức tạp trong dữ liệu game (Identifying Complex Structures in Game Data)

Chương 4 đã mô tả cách một tựa game lưu trữ dữ liệu trong các cấu trúc tĩnh (static structures). Kiến thức đó là đủ khi bạn tìm kiếm các dữ liệu đơn giản, nhưng nó sẽ bất lực trước những dữ liệu được lưu thông qua các cấu trúc động (dynamic structures). Lý do là các cấu trúc động có thể nằm rải rác ở nhiều vùng nhớ khác nhau, đi theo những chuỗi con trỏ (pointer chains) dài ngoằng, hoặc đòi hỏi những thuật toán phức tạp để trích xuất dữ liệu bên trong.

Phần này sẽ khám phá các cấu trúc động phổ biến thường gặp trong mã nguồn game, và cách đọc dữ liệu từ chúng một khi bạn đã tìm thấy. Để bắt đầu, tôi sẽ phân tích thành phần cấu tạo nền tảng của từng cấu trúc động. Tiếp theo, tôi sẽ phác thảo các thuật toán cần thiết để đọc dữ liệu từ những cấu trúc đó. (Để đơn giản, mọi phần thảo luận thuật toán đều giả định bạn đã có một con trỏ trỏ tới một thể hiện của cấu trúc cũng như phương thức để đọc bộ nhớ.) Cuối cùng, tôi sẽ chia sẻ các mẹo và thủ thuật giúp bạn nhận biết khi nào một giá trị bạn đang tìm trong bộ nhớ thực chất đang được bọc bên trong một trong các cấu trúc này, nhờ đó bạn biết lúc nào cần áp dụng kiến thức tương ứng. Tôi sẽ tập trung vào C++, vì bản chất hướng đối tượng cùng thư viện chuẩn được sử dụng rộng rãi của ngôn ngữ này thường là tác nhân tạo nên các cấu trúc đó.

:::note Ghi chú từ tác giả
Một số cấu trúc này có thể khác biệt đôi chút giữa các máy tính tùy thuộc vào trình biên dịch, thiết lập tối ưu hóa, hoặc bản triển khai thư viện chuẩn, nhưng các khái niệm cốt lõi vẫn giữ nguyên. Ngoài ra, để giữ bài viết súc tích, tôi sẽ lược bỏ những phần không liên quan của cấu trúc, chẳng hạn như bộ cấp phát tùy chỉnh (custom allocators) hay các hàm so sánh. Mã nguồn ví dụ chạy được có thể tìm thấy tại `https://www.nostarch.com/gamehacking/` trong gói tài nguyên của Chương 5.
:::

:::modern2026 Trực quan hóa và Dựng lại Struct trong RAM bằng ReClass.NET | status=evolved
Trong thực tế kỹ thuật dịch ngược hiện đại (2026), hiếm có kỹ sư nào phải tính toán từng offset và phỏng đoán cấu trúc `class`/`struct` hoàn toàn thủ công bằng sổ tay hay cửa sổ dump thô của OllyDbg như thập niên trước. Thay vào đó, **ReClass.NET** (cùng các nhánh hỗ trợ plugin đọc bộ nhớ kernel/DMA như PCILeech hoặc driver tùy biến) đã trở thành công cụ tiêu chuẩn để dựng lại (reconstruct) cấu trúc dữ liệu trực tiếp theo thời gian thực:

- **Hiển thị đa kiểu đồng thời:** Tại mỗi offset 4-byte hoặc 8-byte, ReClass.NET tự động giải mã và hiển thị song song giá trị dưới dạng số nguyên (`int32`/`int64`), số thực (`float`/`double`), chuỗi ASCII/UTF-16, bảng hàm ảo (`vtable`), hoặc nhận diện nhanh xem giá trị đó có phải một **con trỏ hợp lệ (valid heap/module pointer)** hay không.
- **Mở rộng chuỗi con trỏ bằng một cú nhấp chuột:** Nếu phát hiện một con trỏ nghi ngờ là `std::vector`, `std::list` hay con trỏ `std::string` dài hơn 15 ký tự, kỹ sư chỉ cần gán kiểu node là `Pointer` và bung (expand) nhánh con ngay trên giao diện đồ họa để quan sát dữ liệu đích cập nhật trực tiếp theo từng khung hình (frame) của game.
- **Tự động phát hiện STL & Xuất mã nguồn C++:** ReClass.NET nhận diện trực quan mẫu bộ nhớ của `std::string` (SSO), `std::vector` (3 con trỏ liên tiếp trỏ vào heap), hay `vtable` trỏ về module `.rdata`. Khi đã định danh xong toàn bộ các trường (`currentHealth`, `name`, `inventoryVec`,...), công cụ cho phép xuất thẳng thành tệp header C++ (`.h`) chuẩn xác từng byte padding (`pad_0000`, `pad_0018`) để nhúng ngay vào bot nội bộ (internal DLL) hoặc trình đọc bộ nhớ ngoài (external tool).
:::

### Lớp `std::string` (The `std::string` Class)

Các thể hiện (instance) của `std::string` nằm trong số những "thủ phạm" phổ biến nhất của cơ chế lưu trữ động. Lớp này thuộc Thư viện Tiêu bản Chuẩn C++ (Standard Template Library — STL), giúp trừu tượng hóa các thao tác chuỗi khỏi lập trình viên trong khi vẫn duy trì hiệu năng cao, khiến nó được dùng rộng rãi ở mọi loại phần mềm. Một tựa game có thể sử dụng cấu trúc `std::string` cho bất kỳ dữ liệu văn bản nào, chẳng hạn như tên quái vật.

#### Khảo sát cấu trúc của một `std::string` (Examining the Structure of a `std::string`)

Khi bạn tước bỏ các hàm thành viên và các thành phần phi dữ liệu khác của lớp `std::string`, đây là cấu trúc còn lại:

```cpp
class string {
    union {
        char* dataP;
        char dataA[16];
    };
    int length;
};
// trỏ tới một chuỗi trong bộ nhớ
string* _str = (string*)stringAddress;
```

Lớp này dành riêng 16 ký tự được giả định dùng để lưu chuỗi trực tiếp tại chỗ (in place). Tuy nhiên, nó cũng khai báo rằng 4 byte đầu tiên có thể đóng vai trò là một con trỏ trỏ tới ký tự (`char*`). Điều này thoạt nghe có vẻ kỳ lạ, nhưng đó là kết quả của việc tối ưu hóa. Tại một thời điểm nào đó, các nhà phát triển lớp này nhận định rằng 15 ký tự (cộng thêm một ký tự kết thúc chuỗi null `\0`) là độ dài phù hợp cho phần lớn các chuỗi thông thường, nên họ chọn tiết kiệm chi phí cấp phát và giải phóng bộ nhớ (memory allocations/de-allocations) bằng cách đặt trước 16 byte bộ nhớ ngay bên trong đối tượng. Để chứa được các chuỗi dài hơn, họ cho phép 4 byte đầu của vùng nhớ dự trữ này được sử dụng như một con trỏ trỏ đến mảng ký tự của những chuỗi dài đó (nằm trên heap).

:::note Ghi chú từ tác giả
Nếu mã nguồn được biên dịch cho kiến trúc 64-bit, thì thực chất sẽ là 8 byte đầu tiên (chứ không phải 4 byte) đóng vai trò làm con trỏ trỏ tới ký tự. Tuy nhiên, xuyên suốt ví dụ này, bạn có thể giả định sử dụng địa chỉ 32-bit và kích thước của `int` bằng kích thước của một địa chỉ bộ nhớ.
:::

Việc truy cập dữ liệu chuỗi theo cách này đòi hỏi một chút xử lý phụ trợ. Hàm định vị đúng vùng đệm (buffer) chứa chuỗi trông đại khái như sau:

```cpp
const char* c_str() {
    if (_str->length <= 15)
        return (const char*)&_str->dataA[0];
    else
        return (const char*)_str->dataP;
}
```

Việc một `std::string` có thể vừa là một chuỗi hoàn chỉnh nằm tại chỗ, vừa có thể là một con trỏ trỏ tới chuỗi dài hơn khiến cấu trúc này trở nên cực kỳ rắc rối dưới góc độ hack game. Một số tựa game dùng `std::string` để lưu các chuỗi hiếm khi vượt quá 15 ký tự. Trong trường hợp đó, bạn có thể viết những con bot phụ thuộc vào các chuỗi này mà hoàn toàn không hay biết rằng cấu trúc bên dưới thực chất phức tạp hơn một mảng ký tự đơn thuần rất nhiều.

:::concept Giải nghĩa Kỹ thuật: Small String Optimization (SSO) trong `std::string` của MSVC
**Small String Optimization (SSO)** là kỹ thuật tối ưu hóa bộ nhớ được triển khai trong `std::basic_string` (đặc biệt điển hình ở bản cài đặt Dinkumware/MSVC STL trên Windows) nhằm tránh cấp phát động (`malloc`/`new`) trên heap cho các chuỗi ngắn.

1. **Bố cục `union` trong MSVC x86 (32-bit):**
   - Trong MSVC STL thực tế, bên cạnh phần đệm cục bộ (`_Buf[16]`) và con trỏ heap (`_Ptr`), còn có hai trường `size_t` nằm ngay phía sau là `_Mysize` (độ dài chuỗi hiện tại) và `_Myres` (dung lượng tối đa hiện tại — capacity, mặc định bằng `15` đối với chuỗi `char` khi dùng buffer nội bộ).
   - Tổng kích thước một đối tượng `std::string` (bản Release x86) thường là **24 byte** (hoặc **28 byte** nếu có proxy trong Debug/một số phiên bản cũ): `16 byte union (_Buf / _Ptr) + 4 byte _Mysize + 4 byte _Myres`.
2. **Quy tắc phân nhánh đọc chuỗi trong bộ nhớ:**
   - Khi `_Myres < 16` (tức `<= 15` ký tự, hoặc kiểm tra `_Mysize < 16` như cách đơn giản hóa trong sách): chuỗi nằm **trực tiếp tại offset `+0x00`** bên trong cấu trúc.
   - Khi `_Myres >= 16`: 4 byte đầu tiên tại offset `+0x00` (hoặc 8 byte trên x64) là **con trỏ `char*`** trỏ sang vùng nhớ heap chứa chuỗi thực sự.
3. **Bẫy chết người khi Reverse Engineering:** Một chuỗi ban đầu có độ dài 10 ký tự (dùng SSO nội bộ), nhưng nếu sau đó bị gán giá trị mới dài 20 ký tự rồi cắt ngắn xuống còn 5 ký tự, `_Myres` vẫn có thể giữ nguyên mức `>= 16` (tức vẫn dùng buffer trên heap chứ không quay lại buffer nội bộ!). Vì vậy trong trình đọc bộ nhớ chuẩn xác, kiểm tra `_Myres >= 16` an toàn hơn kiểm tra `_Mysize > 15`.
:::

#### Bỏ qua `std::string` có thể phá hỏng cuộc vui của bạn (Overlooking a `std::string` Can Ruin Your Fun)

Việc không nhận ra bản chất thực sự của cấu trúc chứa dữ liệu bạn cần có thể khiến bạn viết ra một con bot lúc chạy lúc không và sụp đổ đúng vào thời khắc quan trọng nhất. Hãy tưởng tượng bạn đang tìm hiểu cách một tựa game lưu dữ liệu quái vật (creature). Trong quá trình tìm kiếm giả định, bạn phát hiện toàn bộ quái vật trong game được lưu trong một mảng các cấu trúc trông giống như Listing 5-3.

```cpp
struct creatureInfo {
    int uniqueID;
    char name[16];
    int nameLength;
    int healthPercent;
    int xPosition;
    int yPosition;
    int modelID;
    int creatureType;
};
```

*Listing 5-3: Cách bạn có thể diễn giải dữ liệu quái vật tìm thấy trong bộ nhớ*

Sau khi quét dữ liệu quái vật trong bộ nhớ, giả sử bạn nhận thấy 4 byte đầu tiên của mỗi cấu trúc là duy nhất cho từng con quái, nên bạn gọi 4 byte đó là `uniqueID` và coi chúng như một thuộc tính kiểu `int`. Nhìn sâu hơn vào bộ nhớ, bạn thấy tên của con quái nằm ngay sau `uniqueID`, và sau vài bước suy luận, bạn kết luận trường tên này dài 16 byte. Giá trị kế tiếp bạn thấy trong bộ nhớ hóa ra lại là `nameLength`; hơi kỳ lạ khi một chuỗi kết thúc bằng null lại có thêm một biến độ dài đi kèm, nhưng bạn tặc lưỡi bỏ qua chi tiết bất thường đó và tiếp tục phân tích phần bộ nhớ còn lại. Sau khi phân tích xong xuôi, bạn xác định công dụng các trường còn lại, định nghĩa cấu trúc như Listing 5-3, rồi viết một con bot tự động tấn công các quái vật có tên chỉ định.

Sau nhiều tuần thử nghiệm bot khi đi săn những con quái mang tên như *Dragon*, *Cyclops*, *Giant*, và *Hound*, bạn quyết định đã đến lúc chia sẻ con bot cho nhóm bạn của mình. Trong lần ra mắt đầu tiên, cả đội tập hợp nhau lại để hạ gục một con trùm (boss) tên là *Super Bossman Supreme*. Cả đội cấu hình cho bot ưu tiên tấn công con boss trước, và chỉ nhắm vào lũ quái nhỏ như *Demon* hay *Grim Reaper* khi con boss di chuyển ra ngoài tầm đánh.

Ngay khi cả đội tiến vào hầm ngục của con boss... tất cả các bạn bị quét sạch một cách thảm hại.

Chuyện gì đã xảy ra trong tình huống này? Tựa game của bạn chắc chắn đã lưu tên quái vật bằng `std::string`, chứ không phải một mảng ký tự đơn thuần. Các trường `name` và `nameLength` trong `creatureInfo` thực chất là các thành phần của một biến `std::string`, và mảng ký tự `name` chính là `union` của hai thành viên `dataA` và `dataP`. Tên *Super Bossman Supreme* dài hơn 15 ký tự, và vì con bot không hiểu cách triển khai của `std::string`, nó đã không đọc ra được tên con boss (chỉ đọc được 4 byte địa chỉ con trỏ như những ký tự rác!). Hệ quả là nó liên tục chuyển mục tiêu sang lũ *Demon* được triệu hồi, giam chân cả đội không thể đánh boss trong khi con boss từ từ rút cạn máu và tài nguyên của các bạn.

#### Xác định dữ liệu có được lưu trong `std::string` hay không (Determining Whether Data Is Stored in a `std::string`)

Nếu không hiểu cấu trúc của lớp `std::string`, bạn sẽ rất chật vật để truy tìm nguyên nhân của những lỗi oái oăm như kịch bản giả định tôi vừa kể. Nhưng hãy kết hợp những gì bạn vừa học với kinh nghiệm thực chiến, và bạn có thể né tránh hoàn toàn dạng lỗi này. Khi tìm thấy một chuỗi như `name` trong bộ nhớ, đừng vội mặc định rằng nó được lưu trong một mảng đơn giản. Để kiểm chứng xem một chuỗi có thực chất là `std::string` hay không, hãy tự đặt cho mình những câu hỏi sau:

- **Tại sao biến độ dài chuỗi lại xuất hiện cạnh một chuỗi kết thúc bằng ký tự null?** Nếu bạn không nghĩ ra lý do hợp lý nào khác, rất có thể bạn đang chạm trán một `std::string`.
- **Có con quái nào (hoặc thành phần game khác, tùy đối tượng bạn đang dò) sở hữu tên dài hơn 16 ký tự, trong khi bạn chỉ thấy chỗ trống vừa đủ cho 16 ký tự trong bộ nhớ không?** Nếu có, gần như chắc chắn dữ liệu đó được lưu trong `std::string`.
- **Tên có được lưu tại chỗ khiến lập trình viên phải gọi `strcpy()` mỗi khi sửa đổi không?** Khả năng cao đó là `std::string`, bởi việc thao tác trực tiếp với chuỗi C thô (raw C strings) theo kiểu đó bị coi là thói quen lập trình tồi trong C++ hiện đại.

Cuối cùng, hãy nhớ rằng còn có một lớp gọi là `std::wstring` được dùng để lưu trữ chuỗi ký tự rộng (wide strings). Cách triển khai của nó rất tương đồng, chỉ khác là `wchar_t` (2 byte trên Windows) được sử dụng thay cho mỗi `char` (1 byte) — đồng nghĩa kích thước bộ đệm nội bộ 16 byte lúc này chỉ chứa được tối đa 7 ký tự `wchar_t` (cộng ký tự kết thúc null 2 byte).

### Lớp `std::vector` (The `std::vector` Class)

Các tựa game phải quản lý rất nhiều mảng dữ liệu động, nhưng việc tự xoay xở với các mảng có kích thước biến thiên lại vô cùng phức tạp. Để đảm bảo tốc độ và sự linh hoạt, các lập trình viên game thường lưu trữ những dữ liệu như vậy bằng một lớp STL dạng template gọi là `std::vector` thay vì mảng thông thường.

#### Khảo sát cấu trúc của một `std::vector` (Examining the Structure of a `std::vector`)

Khai báo của lớp này trông đại khái giống như Listing 5-4.

```cpp
template<typename T>
class vector {
    T* begin;
    T* end;
    T* reservationEnd;
};
```

*Listing 5-4: Một đối tượng `std::vector` dạng trừu tượng*

Phần template này tạo thêm một lớp trừu tượng, nên tôi sẽ tiếp tục phần giải thích bằng một `std::vector` được khai báo với kiểu cụ thể là `DWORD`. Đây là cách một tựa game có thể khai báo vector đó:

```cpp
std::vector<DWORD> _vec;
```

Giờ hãy giải phẫu xem một `std::vector` chứa các phần tử `DWORD` trông như thế nào trong bộ nhớ. Nếu bạn có địa chỉ của `_vec` và nằm trong cùng không gian bộ nhớ (shared memory space), bạn có thể tái tạo lại cấu trúc nền tảng của lớp và truy cập `_vec` như trong Listing 5-5.

```cpp
class vector {
    DWORD* begin;
    DWORD* end;
    DWORD* tail;
};
// trỏ tới một vector trong bộ nhớ
vector* _vec = (vector*)vectorAddress;
```

*Listing 5-5: Một đối tượng `std::vector` kiểu `DWORD`*

Bạn có thể đối xử với thành viên `begin` giống hệt một mảng thô (raw array), vì nó trỏ trực tiếp tới phần tử đầu tiên trong đối tượng `std::vector`. Tuy nhiên, không hề có một biến thành viên lưu độ dài mảng (`length`), nên bạn phải tự tính chiều dài vector dựa vào `begin` và `end` — trong đó `end` là con trỏ trỏ tới vị trí trống ngay sau phần tử cuối cùng của mảng. Đoạn mã tính độ dài trông như sau:

```cpp
int length() {
    return ((DWORD)_vec->end - (DWORD)_vec->begin) / sizeof(DWORD);
}
```

Hàm này đơn giản là lấy địa chỉ lưu trong `end` trừ đi địa chỉ lưu trong `begin` để tìm ra số byte nằm giữa hai mốc. Sau đó, để tính số lượng phần tử, nó chia tổng số byte này cho số byte của mỗi phần tử (`sizeof(DWORD)`).

Bằng cách kết hợp `begin` và hàm `length()` này, bạn có thể truy cập an toàn các phần tử trong `_vec`. Đoạn mã truy cập phần tử sẽ trông như sau:

```cpp
DWORD at(int index) {
    if (index >= _vec->length())
        throw new std::out_of_range();
    return _vec->begin[index];
}
```

Khi nhận vào một chỉ số `index`, đoạn mã này sẽ lấy ra một mục từ vector. Nhưng nếu `index` lớn hơn hoặc bằng độ dài của vector, một ngoại lệ `std::out_of_range` sẽ được ném ra. Việc thêm các giá trị mới vào `std::vector` sẽ cực kỳ tốn kém chi phí nếu lớp này không biết dự trữ hoặc tái sử dụng bộ nhớ. Để khắc phục điều đó, lớp cung cấp một hàm tên là `reserve()` cho phép báo trước cho vector biết cần chừa sẵn chỗ cho bao nhiêu phần tử.

Kích thước tuyệt đối của một `std::vector` (tức sức chứa — `capacity`) được xác định thông qua con trỏ thứ ba, được gọi là `tail` trong lớp vector mà chúng ta vừa tái tạo. Phép tính sức chứa trông rất giống phép tính độ dài:

```cpp
int capacity() {
    return ((DWORD)_vec->tail - (DWORD)_vec->begin) / sizeof(DWORD);
}
```

Để tìm sức chứa của một `std::vector`, thay vì lấy `end` trừ `begin` như khi tính độ dài, hàm này lấy `tail` trừ `begin`. Ngoài ra, bạn có thể tận dụng phép tính tương tự lần thứ ba để xác định số phần tử còn trống trong vector bằng cách sử dụng `tail` và `end`:

```cpp
int freeSpace() {
    return ((DWORD)_vec->tail - (DWORD)_vec->end) / sizeof(DWORD);
}
```

Nếu có sẵn các hàm đọc và ghi bộ nhớ chuẩn xác, bạn có thể dùng khai báo ở Listing 5-4 cùng các phép tính vừa rồi để truy cập và thao túng các vector trong bộ nhớ của game. Chương 6 sẽ bàn chi tiết về kỹ thuật đọc bộ nhớ, nhưng trước mắt, hãy xem làm sao để nhận biết liệu dữ liệu bạn đang quan tâm có nằm trong một `std::vector` hay không.

:::concept Giải nghĩa Kỹ thuật: Cấu trúc bộ nhớ 3 con trỏ (`first`, `last`, `end`) của `std::vector`
Trong hầu hết các bản cài đặt C++ STL chuẩn (MSVC gọi là `_Myfirst`, `_Mylast`, `_Myend`; libstdc++/GCC gọi là `_M_start`, `_M_finish`, `_M_end_of_storage`), một đối tượng `std::vector<T>` trên bộ nhớ thực chất chỉ gói gọn trong **3 con trỏ liên tiếp nhau** (12 byte trên x86 hoặc 24 byte trên x64):

1. **`_Myfirst` (`begin`):** Con trỏ trỏ tới phần tử đầu tiên `data[0]` của vùng đệm liên tục được cấp phát trên heap (hoặc `nullptr` nếu vector chưa từng cấp phát).
2. **`_Mylast` (`end`):** Con trỏ trỏ tới vị trí **ngay sau phần tử hợp lệ cuối cùng** (`data + size`). Do đó:
   $$\text{size} = \frac{\text{\_Mylast} - \text{\_Myfirst}}{\text{sizeof}(T)}$$
3. **`_Myend` (`tail` / `reservationEnd`):** Con trỏ trỏ tới điểm kết thúc của toàn bộ khối bộ nhớ đã cấp phát trên heap (`data + capacity`). Do đó:
   $$\text{capacity} = \frac{\text{\_Myend} - \text{\_Myfirst}}{\text{sizeof}(T)}$$

**Dấu hiệu nhận diện vàng khi soi RAM:** Nếu bạn nhìn thấy **3 con trỏ heap hợp lệ nằm sát nhau** trong một struct, thỏa mãn bất đẳng thức địa chỉ `ptr1 <= ptr2 <= ptr3` và `(ptr2 - ptr1)` chia hết cho kích thước phần tử `sizeof(T)`, thì gần như 100% đó là một `std::vector<T>`. Lưu ý nhỏ: một số struct phần tử có padding khiến `sizeof(T)` luôn là bội số của 4 hoặc 8 byte.
:::

#### Xác định dữ liệu có được lưu trong `std::vector` hay không (Determining Whether Data Is Stored in a `std::vector`)

Một khi bạn đã tìm thấy một mảng dữ liệu trong bộ nhớ của game, có một vài bước bạn có thể làm theo để kiểm tra xem nó có được lưu trong `std::vector` hay không. Trước hết, bạn có thể chắc chắn mảng đó *không* phải `std::vector` nếu nó nằm tại một địa chỉ tĩnh (static address), bởi các đối tượng `std::vector` bắt buộc phải đi qua chuỗi con trỏ (pointer paths) mới chạm tới được mảng dữ liệu nằm trên heap. Nếu mảng đó quả thực cần đến chuỗi con trỏ, và phần offset cuối cùng (final offset) bằng `0`, đó có thể là dấu hiệu của `std::vector`. Để xác nhận, bạn hãy đổi offset cuối cùng thành `4` (trên 32-bit, hoặc `8` trên 64-bit) và kiểm tra xem nó có trỏ tới ngay sau phần tử cuối cùng trong mảng thay vì phần tử đầu tiên hay không. Nếu đúng như vậy, gần như chắc chắn bạn đang nhìn thấy một vector, vì bạn vừa kiểm chứng thành công hai con trỏ `begin` và `end`.

### Lớp `std::list` (The `std::list` Class)

Tương tự như `std::vector`, `std::list` là một lớp mà bạn có thể dùng để lưu trữ một tập hợp các phần tử dưới dạng danh sách liên kết (linked list). Điểm khác biệt chính là `std::list` không yêu cầu vùng nhớ liên tiếp cho các phần tử, không thể truy cập trực tiếp phần tử qua chỉ số (index), và có thể tăng kích thước mà không làm ảnh hưởng đến địa chỉ của bất kỳ phần tử nào đã tồn tại trước đó. Do chi phí truy cập phần tử khá cao, lớp này ít khi xuất hiện đại trà trong game, nhưng nó vẫn góp mặt ở một số trường hợp đặc biệt mà tôi sẽ thảo luận ngay trong phần này.

#### Khảo sát cấu trúc của một `std::list` (Examining the Structure of a `std::list`)

Lớp `std::list` trông đại khái như Listing 5-6.

```cpp
template<typename T>
class listItem {
    listItem<T>* next;
    listItem<T>* prev;
    T value;
};

template<typename T>
class list {
    listItem<T>* root;
    int size;
};
```

*Listing 5-6: Một đối tượng `std::list` dạng trừu tượng*

Có hai lớp ở đây: `listItem` và `list`. Để tránh thêm sự rườm rà trừu tượng khi giải thích cách `std::list` vận hành, tôi sẽ mô tả đối tượng này khi kiểu dữ liệu là `DWORD`. Đây là cách một tựa game khai báo một `std::list` kiểu `DWORD`:

```cpp
std::list<DWORD> _lst;
```

Với khai báo đó, cấu trúc của `std::list` sẽ tương ứng với đoạn mã trong Listing 5-7.

```cpp
class listItem {
    listItem* next;
    listItem* prev;
    DWORD value;
};

class list {
    listItem* root;
    int size;
};

// trỏ tới một danh sách
list* _lst = (list*)listAddress;
```

*Listing 5-7: Một đối tượng `std::list` kiểu `DWORD`*

Lớp `list` đại diện cho phần đầu danh sách (list header), còn `listItem` đại diện cho một giá trị (nút — node) được lưu trong danh sách. Thay vì nằm liền kề nhau, các phần tử trong danh sách được cấp phát độc lập ở nhiều nơi trong bộ nhớ. Mỗi phần tử chứa một con trỏ trỏ tới phần tử đứng sau nó (`next`) và một con trỏ trỏ tới phần tử đứng trước nó (`prev`); các con trỏ này được dùng để định vị từng phần tử trong danh sách. Phần tử gốc (`root`) đóng vai trò là điểm đánh dấu kết thúc danh sách (sentinel/end marker): con trỏ `next` của phần tử cuối cùng trỏ ngược về `root`, và con trỏ `prev` của phần tử đầu tiên cũng trỏ về `root`. Ngược lại, con trỏ `next` và `prev` của `root` lần lượt trỏ tới phần tử đầu tiên và phần tử cuối cùng. Hình 5-5 minh họa cấu trúc vòng khép kín này.

![Hình 5-5: Sơ đồ luồng liên kết của một std::list](./assets/figures/fig-5-5.png)

Với cấu trúc này, bạn có thể dùng đoạn mã sau để duyệt qua một đối tượng `std::list`:

```cpp
// duyệt xuôi (iterate forward)
listItem* it = _lst->root->next;
for (; it != _lst->root; it = it->next)
    printf("Value is %d\n", it->value);

// duyệt ngược (iterate backward)
listItem* it = _lst->root->prev;
for (; it != _lst->root; it = it->prev)
    printf("Value is %d\n", it->value);
```

Vòng lặp đầu tiên bắt đầu từ phần tử đầu tiên (`root->next`) và tiến về phía trước (`it = it->next`) cho tới khi chạm điểm đánh dấu kết thúc (`root`). Vòng lặp thứ hai bắt đầu từ phần tử cuối cùng (`root->prev`) và lùi về phía sau (`it = it->prev`) cho tới khi chạm `root`. Phép duyệt này phụ thuộc hoàn toàn vào `next` và `prev`, bởi khác với phần tử trong mảng, các phần tử của `std::list` không nằm liền kề nhau. Cũng vì vùng nhớ của từng phần tử trong `std::list` không liên tiếp, không có cách tính nhanh nào bằng phép trừ địa chỉ để suy ra số lượng phần tử. Thay vào đó, lớp này định nghĩa sẵn một biến thành viên `size`. Bên cạnh đó, khái niệm đặt chỗ trước bộ nhớ cho phần tử mới hoàn toàn vô nghĩa với danh sách liên kết, nên không hề có biến hay công thức nào để xác định `capacity` của một `std::list`.

:::concept Giải nghĩa Kỹ thuật: Danh sách liên kết đôi vòng tròn có Sentinel/Head node của `std::list`
Trong STL của MSVC, `std::list<T>` được cài đặt dưới dạng **danh sách liên kết đôi vòng tròn (circular doubly linked list)** sử dụng một **nút canh (sentinel node / head node)** mang tên `_Myhead`:

1. **Cấu trúc của phần tử quản lý (`std::list` header):** Chỉ gồm 2 trường chính là `_Myhead` (con trỏ tới nút sentinel) và `_Mysize` (`size_t` lưu số lượng phần tử thực tế). Khi danh sách rỗng (`_Mysize == 0`), cả `_Myhead->_Next` và `_Myhead->_Prev` đều trỏ về chính `_Myhead`.
2. **Cấu trúc mỗi nút (`_List_node<T>`):**
   - Offset `+0x00`: `_Next` (con trỏ sang nút kế tiếp)
   - Offset `+0x04` (x86) / `+0x08` (x64): `_Prev` (con trỏ quay về nút liền trước)
   - Offset `+0x08` (x86) / `+0x10` (x64): `_Myval` (dữ liệu kiểu `T` thực tế; riêng ở nút sentinel `_Myhead`, trường `_Myval` **không được khởi tạo** và thường mang rác bộ nhớ hoặc mẫu byte debug như `0xBAADF00D` / `0xCDCDCDCD`).
3. **Tính bất biến vòng tròn (Circular Invariant):** Với mọi nút hợp lệ `node` trong danh sách (kể cả nút sentinel), ta luôn có:
   `node->_Next->_Prev == node` và `node->_Prev->_Next == node`.
   Chính tính chất toán học khép kín này là cơ sở để script quét bộ nhớ nhận diện danh sách liên kết một cách cực kỳ chính xác mà không cần biết trước địa chỉ gốc.
:::

#### Xác định dữ liệu game có được lưu trong `std::list` hay không (Determining Whether Game Data Is Stored in a `std::list`)

Nhận diện các đối tượng nằm trong lớp `std::list` có thể khá hóc búa, nhưng có một vài manh mối bạn nên để mắt tới. Thứ nhất, các phần tử trong `std::list` không bao giờ có địa chỉ tĩnh, nên nếu dữ liệu bạn tìm nằm ở địa chỉ tĩnh thì bạn có thể loại ngay khả năng này. Ngược lại, những đối tượng rõ ràng thuộc về một tập hợp nhưng lại không nằm liền kề nhau trong bộ nhớ rất có thể là thành viên của một `std::list`.

Ngoài ra, hãy lưu ý rằng các đối tượng trong `std::list` có thể tạo ra những chuỗi con trỏ dài vô tận (hãy nghĩ tới chuỗi `it->prev->next->prev->next->prev...`), và khi dùng chức năng quét con trỏ (pointer scan) trong Cheat Engine, bạn sẽ thu được nhiều kết quả hơn hẳn nếu tắt tùy chọn **No Looping Pointers**.

Bạn cũng có thể viết script để phát hiện khi nào một giá trị đang nằm trong danh sách liên kết. Listing 5-8 trình bày một đoạn script Lua cho Cheat Engine làm chính xác việc này.

```lua
function _verifyLinkedList(address)
    local nextItem = readInteger(address) or 0
    local previousItem = readInteger(address + 4) or 0
    local nextItemBack = readInteger(nextItem + 4)
    local previousItemForward = readInteger(previousItem)
    return (address == nextItemBack
            and address == previousItemForward)
end

function isValueInLinkedList(valueAddress)
    for address = valueAddress - 8, valueAddress - 48, -4 do
        if (_verifyLinkedList(address)) then
            return address
        end
    end
    return 0
end

local node = isValueInLinkedList(addressOfSomeValue)
if (node > 0) then
    print(string.format("Value in LL, top of node at 0x0%x", node))
end
```

*Listing 5-8: Xác định xem dữ liệu có nằm trong một `std::list` hay không bằng script Lua của Cheat Engine*

Đoạn mã trên trông khá dài, nhưng cơ chế hoạt động của nó lại rất đơn giản. Hàm `isValueInLinkedList()` nhận vào địa chỉ của một giá trị nào đó (`valueAddress`) rồi lùi ngược lại tối đa 40 byte (tương đương 10 biến `int`, phòng trường hợp giá trị đó nằm lọt bên trong một cấu trúc lớn hơn), bắt đầu từ vị trí cách phía trên địa chỉ đó 8 byte (vì phải có hai con trỏ `next` và `prev`, mỗi con trỏ 4 byte trên 32-bit). Nhờ căn chỉnh bộ nhớ (memory alignment), vòng lặp này bước lùi từng nấc 4 byte.

Ở mỗi bước lặp, địa chỉ thử nghiệm được truyền vào hàm `_verifyLinkedList()` — nơi phép màu thực sự diễn ra. Nếu diễn đạt lại theo đúng cấu trúc danh sách liên kết đã định nghĩa trong chương này, hàm đó đơn giản chỉ kiểm tra điều kiện:

```cpp
return (node->next->prev == node && node->prev->next == node);
```

Nói cách khác, hàm giả định địa chỉ truyền vào là đầu một nút của danh sách liên kết, rồi kiểm tra xem nút giả định đó có trỏ tới các nút `next` và `prev` hợp lệ hay không. Nếu hai nút lân cận đều trỏ ngược lại đúng vị trí ban đầu, giả định đã đúng và địa chỉ đó đích thực là một nút danh sách liên kết. Nếu các nút hàng xóm không tồn tại hoặc không trỏ ngược về đúng chỗ, giả định sai và địa chỉ này không thuộc danh sách liên kết.

Hãy nhớ rằng script này không trả về cho bạn địa chỉ của nút gốc (`root` node), mà chỉ trả về địa chỉ của nút đang chứa giá trị bạn đưa vào. Để duyệt toàn bộ danh sách một cách chuẩn xác, bạn vẫn cần quét tìm đường dẫn con trỏ hợp lệ dẫn về phần đầu danh sách, nên bạn buộc phải biết địa chỉ của nút `root`.

Việc tìm kiếm địa chỉ `root` có thể đòi hỏi chút công sức lục lọi các bản dump bộ nhớ, thử và sai nhiều lần, cùng kha khá thời gian vò đầu bứt tai, nhưng hoàn toàn khả thi. Cách khởi đầu tốt nhất là đi lần theo chuỗi `prev` và `next` cho đến khi bạn đụng một nút có phần dữ liệu trống rỗng, vô nghĩa, hoặc được điền giá trị `0xBAADF00D` (một số bản cài đặt thư viện chuẩn — dù không phải tất cả — dùng giá trị này để đánh dấu vùng nhớ chưa khởi tạo ở nút gốc).

Cuộc điều tra này cũng dễ thở hơn nhiều nếu bạn biết chính xác danh sách hiện có bao nhiêu phần tử. Ngay cả khi chưa tìm thấy phần đầu danh sách (`list` header), bạn vẫn có thể đếm số nút bằng cách đi theo con trỏ `next` liên tục cho tới khi quay trở lại đúng nút xuất phát, như trong Listing 5-9.

```lua
function countLinkedListNodes(nodeAddress)
    local counter = 0
    local next = readInteger(nodeAddress)
    while (next ~= nodeAddress) do
        counter = counter + 1
        next = readInteger(next)
    end
    return counter
end
```

*Listing 5-9: Xác định kích thước của một `std::list` bất kỳ bằng script Lua của Cheat Engine*

Đầu tiên, hàm này tạo một biến đếm `counter` để lưu số lượng nút và một biến `next` lưu địa chỉ nút kế tiếp. Vòng lặp `while` sau đó đi qua từng nút cho tới khi quay lại đúng `nodeAddress` ban đầu. Cuối cùng, nó trả về biến `counter` đã được tăng thêm 1 sau mỗi lần lặp (lưu ý: giá trị trả về sẽ là số phần tử dữ liệu thực tế nếu ta không tính nút gốc — hoặc chính là tổng số liên kết trừ đi 1 nút xuất phát, giúp bạn đối chiếu với số lượng phần tử nhìn thấy trong game để nhận ra nút `root`).

> #### Tìm nút gốc bằng Script (Find the Root Node with a Script)
>
> Thực tế bạn hoàn toàn có thể viết một script tự động tìm nút gốc của danh sách liên kết, nhưng tôi sẽ để phần này như một bài tập tùy chọn cho bạn tự thử sức. Nguyên lý hoạt động ra sao? Nút `root` bắt buộc phải nằm trên chuỗi vòng tròn của các nút; phần đầu danh sách (`list` header) trỏ tới `root`, và biến `size` của danh sách nằm ngay sau con trỏ `root` trong bộ nhớ. Dựa vào thông tin đó, bạn có thể viết một script quét toàn bộ vùng nhớ nào chứa con trỏ trỏ tới một trong các nút của danh sách, đi liền ngay sau đó là giá trị `size` khớp với số lượng nút bạn đếm được. Trong đa số trường hợp, vùng nhớ đó chính là `list` header, và nút mà nó trỏ tới chính là nút gốc `root`.

### Lớp `std::map` (The `std::map` Class)

Giống như `std::list`, `std::map` cũng sử dụng các liên kết giữa những phần tử rời rạc để hình thành cấu trúc của nó. Tuy nhiên, điểm độc đáo của `std::map` nằm ở chỗ mỗi phần tử lưu trữ hai mảnh dữ liệu (một khóa — `key` và một giá trị — `value`), đồng thời việc sắp xếp thứ tự các phần tử là thuộc tính cố hữu của cấu trúc dữ liệu nền tảng bên dưới: **cây đỏ–đen (red-black tree)**. Đoạn mã dưới đây cho thấy các cấu trúc tạo nên một `std::map`.

```cpp
template<typename keyT, typename valT>
struct mapItem {
    mapItem<keyT, valT>* left;
    mapItem<keyT, valT>* parent;
    mapItem<keyT, valT>* right;
    keyT key;
    valT value;
};

template<typename keyT, typename valT>
struct map {
    DWORD irrelevant;
    mapItem<keyT, valT>* rootNode;
    int size;
};
```

Cây đỏ–đen là một cây tìm kiếm nhị phân tự cân bằng (self-balancing binary search tree), nên `std::map` cũng mang đặc tính đó. Trong bản triển khai `std::map` của STL, mỗi phần tử (hay nút) trong cây sở hữu ba con trỏ: `left`, `parent`, và `right`. Ngoài các con trỏ, mỗi nút còn chứa một cặp `key` và `value`. Các nút được sắp xếp trong cây dựa trên phép so sánh giữa các khóa (`key`) của chúng. Con trỏ `left` của một nút trỏ tới nút có khóa nhỏ hơn, còn con trỏ `right` trỏ tới nút có khóa lớn hơn. Con trỏ `parent` trỏ ngược lên nút cha phía trên. Nút đầu mối quản lý đầu cây (sentinel) được gọi là `rootNode`, và các nút lá không có nhánh con đều trỏ về nó.

:::concept Giải nghĩa Kỹ thuật: Cây Đỏ–Đen (Red-Black Tree) của `std::map` (`_Myhead`, `_Parent`, `_Left`, `_Right`, `_Isnil`)
Trong MSVC STL (`_Tree`), `std::map<K, V>` được hiện thực bằng cây tìm kiếm nhị phân tự cân bằng Đỏ–Đen có nút canh sentinel `_Myhead`:

1. **Cấu trúc một nút (`_Tree_node<pair<const K, V>>`):**
   - `_Left`: Con trỏ tới cây con bên trái (các phần tử có khóa nhỏ hơn).
   - `_Parent`: Con trỏ tới nút cha trực tiếp.
   - `_Right`: Con trỏ tới cây con bên phải (các phần tử có khóa lớn hơn).
   - `_Color` (1 byte): Màu của nút (`0 = Red`, `1 = Black`).
   - `_Isnil` (1 byte): Cờ đánh dấu nút rỗng/sentinel (`1` nếu là nút sentinel `_Myhead`, `0` nếu là nút dữ liệu bình thường). Sau `_Isnil` có thể có 2 byte (x86) hoặc 6 byte (x64) padding trước khi tới cặp dữ liệu `std::pair<const K, V>`.
   - `_Myval`: Cặp `key` và `value` nằm liền kề nhau.
2. **Vai trò đặc biệt của nút Sentinel (`_Myhead` — được tác giả gọi là `rootNode`):**
   - `_Myhead->_Parent` trỏ tới **nút gốc thực sự** của cây (nút có giá trị trung vị, ví dụ nút `13` trong Hình 5-6), và nút gốc đó lại có `_Parent` trỏ ngược về `_Myhead`!
   - `_Myhead->_Left` trỏ tới nút có khóa **nhỏ nhất** trong map (`begin()`).
   - `_Myhead->_Right` trỏ tới nút có khóa **lớn nhất** trong map (`--end()`).
   - Mọi nhánh con khuyết của các nút lá trong cây đều trỏ về `_Myhead` thay vì `NULL` (kiểm tra bằng `node == _Myhead` hoặc `node->_Isnil == 1`).
:::

#### Trực quan hóa một `std::map` (Visualizing a `std::map`)

Hình 5-6 minh họa một `std::map` chứa các khóa `1, 6, 8, 11, 13, 15, 17, 22, 25,` và `27`.

![Hình 5-6: Một cây đỏ–đen (red-black tree)](./assets/figures/fig-5-6.png)

Nút trên cùng (giữ giá trị khóa `13`) được trỏ tới bởi con trỏ `parent` của `rootNode`. Mọi nút nằm bên trái nó đều có khóa nhỏ hơn, và mọi nút nằm bên phải đều có khóa lớn hơn. Quy luật này đúng với mọi nút bất kỳ trong cây, và tính chất đó giúp việc tìm kiếm theo khóa đạt hiệu năng cực cao (O(log N)). Dù không thể hiện chi tiết hết trên hình, con trỏ `left` của `rootNode` sẽ trỏ tới nút cực trái (`1`), và con trỏ `right` của nó sẽ trỏ tới nút cực phải (`27`).

#### Truy cập dữ liệu trong một `std::map` (Accessing Data in a `std::map`)

Một lần nữa, tôi sẽ dùng một định nghĩa `std::map` tĩnh để thảo luận cách trích xuất dữ liệu từ cấu trúc này. Vì template của map nhận hai kiểu dữ liệu, tôi cũng sẽ đặt vài kiểu giả (pseudotypes) cho thật rõ ràng. Đây là khai báo đối tượng `std::map` mà tôi sẽ tham chiếu trong phần còn lại của mục này:

```cpp
typedef int keyInt;
typedef int valInt;
std::map<keyInt, valInt> myMap;
```

Với khai báo này, cấu trúc của `myMap` trở thành:

```cpp
struct mapItem {
    mapItem* left;
    mapItem* parent;
    mapItem* right;
    keyInt key;
    valInt value;
};

struct map {
    DWORD irrelevant;
    mapItem* rootNode;
    int size;
};

map* _map = (map*)mapAddress;
```

Có một số thuật toán quan trọng bạn sẽ cần để truy xuất dữ liệu từ cấu trúc `std::map` trong game. Đầu tiên, việc duyệt mù toàn bộ mọi phần tử trong map rất hữu ích nếu bạn chỉ muốn xem tất cả dữ liệu đang có. Để làm điều đó theo thứ tự khóa tăng dần (in-order traversal), bạn có thể viết một hàm duyệt đệ quy như sau:

```cpp
void iterateMap(mapItem* node) {
    if (node == _map->rootNode) return;
    iterateMap(node->left);
    printNode(node);
    iterateMap(node->right);
}
```

Hàm duyệt toàn bộ map này trước tiên đọc nút hiện tại và kiểm tra xem nó có phải là `rootNode` (nút sentinel) hay không. Nếu không phải, nó sẽ đệ quy sang nhánh trái, in nút hiện tại, rồi đệ quy sang nhánh phải.

Để gọi hàm này, bạn cần truyền vào con trỏ tới nút đỉnh thực sự (tức `parent` của `rootNode`) như sau:

```cpp
iterateMap(_map->rootNode->parent);
```

Tuy nhiên, mục đích chính của `std::map` là lưu trữ dữ liệu gắn khóa (keyed data) sao cho có thể tìm kiếm cực nhanh. Khi bạn cần định vị một nút dựa trên một khóa cụ thể, việc mô phỏng lại thuật toán tìm kiếm nhị phân nội bộ sẽ tốt hơn nhiều so với việc quét cả cây. Mã nguồn để tìm kiếm trong một `std::map` trông như sau:

```cpp
mapItem* findItem(keyInt key, mapItem* node) {
    if (node != _map->rootNode) {
        if (key == node->key)
            return node;
        else if (key < node->key)
            return findItem(key, node->left);
        else
            return findItem(key, node->right);
    } else return NULL;
}
```

Bắt đầu từ đỉnh cây, bạn đơn giản là đệ quy sang trái nếu khóa hiện tại lớn hơn khóa cần tìm, và đệ quy sang phải nếu khóa hiện tại nhỏ hơn. Nếu hai khóa bằng nhau, bạn trả về chính nút hiện tại. Nếu đi tới tận đáy cây (chạm `rootNode`) mà vẫn không thấy khóa, bạn trả về `NULL` vì khóa đó không được lưu trong map.

Đây là một cách bạn có thể sử dụng hàm `findItem()` này:

```cpp
mapItem* ret = findItem(someKey, _map->rootNode->parent);
if (ret)
    printNode(ret);
```

Chừng nào `findItem()` không trả về `NULL`, đoạn mã trên sẽ in ra thông tin nút tìm được từ `_map`.

#### Xác định dữ liệu game có được lưu trong `std::map` hay không (Determining Whether Game Data Is Stored in a `std::map`)

Thông thường, tôi thậm chí không thèm cân nhắc khả năng dữ liệu nằm trong `std::map` cho tới khi tôi biết chắc tập hợp đó không phải mảng tĩnh, không phải `std::vector`, và cũng không phải `std::list`. Nếu bạn đã loại trừ cả ba phương án trên, thì tương tự như với `std::list`, bạn có thể nhìn vào ba giá trị số nguyên (ba con trỏ) đứng trước trường giá trị của mình và kiểm tra xem chúng có trỏ tới những vùng nhớ mang dáng dấp các nút map khác hay không.

Một lần nữa, việc này có thể thực hiện bằng một script Lua trong Cheat Engine. Đoạn script có cấu trúc tương tự script dành cho danh sách liên kết ở trên: lặp lùi ngược lại trong bộ nhớ để xem có tìm thấy một cấu trúc nút hợp lệ đứng trước giá trị hay không. Tuy nhiên, khác với mã kiểm tra danh sách, hàm xác minh nút map phức tạp hơn nhiều. Hãy xem đoạn mã trong Listing 5-10, sau đó tôi sẽ mổ xẻ chi tiết từng dòng.

```lua
function _verifyMap(address)
    local parentItem = readInteger(address + 4) or 0
    local parentLeftItem = readInteger(parentItem + 0) or 0
    local parentRightItem = readInteger(parentItem + 8) or 0
    local validParent = -- ❶
        parentLeftItem == address
        or parentRightItem == address
    if (not validParent) then return false end
    local tries = 0
    local lastChecked = parentItem
    local parentsParent = readInteger(parentItem + 4) or 0
    while (readInteger(parentsParent + 4) ~= lastChecked and tries < 200) do -- ❷
        tries = tries + 1
        lastChecked = parentsParent
        parentsParent = readInteger(parentsParent + 4) or 0
    end
    return readInteger(parentsParent + 4) == lastChecked
end
```

*Listing 5-10: Xác định xem dữ liệu có nằm trong `std::map` hay không bằng script Lua của Cheat Engine*

Khi nhận vào `address`, hàm này kiểm tra xem `address` có nằm trong một cấu trúc `std::map` hay không. Đầu tiên, nó kiểm tra xem có nút cha (`parentItem`) hợp lệ hay không, và nếu có, kiểm tra xem nút cha đó có trỏ tới `address` ở một trong hai nhánh `left` hoặc `right` của nó hay không ❶. Nhưng chừng đó kiểm tra vẫn chưa đủ. Nếu vượt qua được bước đầu, hàm sẽ tiếp tục leo ngược lên theo chuỗi nút cha (`parent`) cho đến khi chạm tới một nút **là cha của chính cha nó** ❷, thử tối đa 200 bước trước khi bỏ cuộc. Nếu quá trình leo cây thành công trong việc tìm ra một nút là "ông nội của chính mình", thì `address` chắc chắn trỏ tới một nút của `std::map`. Điều này hoạt động là vì, như tôi đã mô tả trong mục *"Trực quan hóa một `std::map`"*, ở đỉnh mọi map luôn có một nút gốc (`rootNode` sentinel) mà con trỏ `parent` của nó trỏ tới nút đầu tiên (đỉnh thực sự) trong cây, và con trỏ `parent` của nút đầu tiên ấy lại trỏ ngược về `rootNode`.

:::note Ghi chú từ tác giả
Tôi cá là bạn chẳng ngờ mình lại đụng phải "nghịch lý ông nội" (grandfather paradox) của thuyết du hành thời gian khi đang đọc một cuốn sách về hack game đâu nhỉ!
:::

Bằng cách sử dụng hàm này kết hợp với vòng lặp truy ngược chỉnh sửa nhẹ từ Listing 5-8, bạn có thể tự động phát hiện khi nào một giá trị đang nằm bên trong một `std::map`:

```lua
function isValueInMap(valueAddress)
    for address = valueAddress - 12, valueAddress - 52, -4 do
        if (_verifyMap(address)) then
            return address
        end
    end
    return 0
end

local node = isValueInMap(addressOfSomeValue)
if (node > 0) then
    print(string.format("Value in map, top of node at 0x0%x", node))
end
```

Ngoài tên hàm, thay đổi duy nhất trong đoạn mã này so với Listing 5-8 là vòng lặp bắt đầu lùi từ vị trí trước giá trị 12 byte thay vì 8 byte, bởi một nút map có ba con trỏ (`left`, `parent`, `right`) thay vì hai con trỏ như trong danh sách liên kết. Một hệ quả cực kỳ tiện lợi từ cấu trúc của `std::map` là bạn có thể dễ dàng tóm gọn luôn nút gốc sentinel (`rootNode`). Khi hàm `_verifyMap` trả về `true`, biến `parentsParent` lúc này chứa chính xác địa chỉ của nút `rootNode`. Chỉ cần sửa đổi đôi chút để trả biến đó về hàm gọi chính, bạn sẽ có ngay mọi thứ mình cần để đọc toàn bộ dữ liệu từ một `std::map` tại cùng một chỗ.

:::modern2026 Sự thống trị của các Game Engine thương mại thay cho engine tự viết | status=evolved
Vào năm 2016 khi cuốn sách này ra mắt, nhiều game online (đặc biệt MMORPG dùng engine tự viết bằng C++) sử dụng trực tiếp các container `std::string`, `std::vector`, `std::list`, `std::map` của MSVC STL. Đến năm 2026, bối cảnh phát triển game đã chuyển dịch áp đảo sang các **Game Engine thương mại** có hệ thống reflection (phản xạ kiểu) và cấu trúc container riêng biệt:

1. **Unreal Engine 4 / Unreal Engine 5:**
   - Thay vì `std::string`, `std::vector`, `std::map`, Unreal Engine sử dụng bộ kiểu lõi tối ưu riêng là `FString`, `TArray`, `TMap` và `FName` (lưu chỉ số vào bảng chuỗi toàn cục thay vì lưu trực tiếp chuỗi trong từng object).
   - Nhờ hệ thống `UObject` reflection tích hợp sẵn, các kỹ sư dịch ngược không cần dò từng offset thủ công mà định vị ba bảng toàn cục cốt lõi là **`GObjects` (`TUObjectArray`)**, **`GNames` (`FNamePool`)**, và **`GWorld` (`UWorld*`)**. Các công cụ tự động như **Dumper-7** hoặc **UE4SS** sẽ đọc trực tiếp metadata từ RAM để sinh ra toàn bộ bộ **C++ SDK** hoàn chỉnh (đầy đủ tên lớp, hàm, offset từng thuộc tính) chỉ trong vài giây.
2. **Unity (IL2CPP):**
   - Các game Unity hiện đại biên dịch mã C# sang mã máy C++ native thông qua **IL2CPP** (`GameAssembly.dll` đi kèm tệp siêu dữ liệu `global-metadata.dat`).
   - Những công cụ như **Il2CppDumper** hoặc **Cpp2IL** phân tích `global-metadata.dat` và bảng đăng ký trong `GameAssembly.dll` để khôi phục nguyên vẹn toàn bộ cấu trúc class, field offset, chữ ký hàm (method signatures) và RVA ngay cả khi mã đã bị biên dịch sang native.
3. **Source 2 (Valve):**
   - Các tựa game như CS2 hay Dota 2 tích hợp sẵn hệ thống **`SchemaSystem` (`schemasystem.dll`)**, cho phép truy vấn trực tiếp toàn bộ định nghĩa `struct`/`class` và offset của các entity ngay tại runtime hoặc trích xuất tự động thành SDK.
:::

:::modern2026 Khác biệt ABI của MSVC hiện đại (v143/v144 64-bit) & Kỹ thuật Pointer Encryption / Guarded Regions | status=evolved
Ngay cả khi đối tượng mục tiêu vẫn dùng C++ STL thuần túy trên Windows, việc áp dụng nguyên văn các offset trong chương này vào game năm 2026 sẽ gặp hai rào cản lớn:

1. **Thay đổi kích thước và ABI trên MSVC v143 / v144 (64-bit):**
   - Toàn bộ con trỏ đều dài **8 byte** (thay vì 4 byte như ví dụ x86 trong sách), và `size_t` là 8 byte.
   - Với `std::string` (MSVC x64 Release): kích thước chuẩn là **32 byte** (`16 byte SSO union` + `8 byte _Mysize` + `8 byte _Myres`). Lưu ý rằng trong bản **Debug** (nếu game lỡ build với `_ITERATOR_DEBUG_LEVEL > 0`), MSVC chèn thêm một con trỏ `_Myproxy` (8 byte) ở ngay đầu mỗi container (`std::string`, `std::vector`, `std::list`, `std::map`), làm dịch chuyển toàn bộ offset thêm `+0x08`!
   - Với `std::map` trong MSVC hiện đại: ngoài 3 con trỏ `_Left` (`+0x00`), `_Parent` (`+0x08`), `_Right` (`+0x10`), luôn có 2 byte `_Color` (`+0x18`) và `_Isnil` (`+0x19`) kèm padding trước trường `key` (thường ở `+0x20`), không phải nằm ngay sau 3 con trỏ như lược đồ giản lược trong sách.
2. **Mã hóa con trỏ (Pointer Encryption) và Guarded Regions:**
   - Ở các tựa game cạnh tranh có anti-cheat cấp cao (như **Riot Vanguard** của *Valorant*, hay cơ chế bảo vệ bộ nhớ của *Overwatch*), con trỏ không còn được lưu dưới dạng địa chỉ rõ (plaintext) trong RAM.
   - **Pointer Encryption / XOR Obfuscation:** Con trỏ trỏ tới các mảng thực thể hoặc `UWorld` bị XOR, xoay bit (rotate), hoặc biến đổi bằng khóa động theo từng phiên/từng đối tượng trước khi ghi xuống RAM, khiến mọi thuật toán quét chuỗi con trỏ truyền thống của Cheat Engine hay ReClass.NET bị vô hiệu hóa nếu không dịch ngược được hàm giải mã con trỏ.
   - **Guarded Regions:** Anti-cheat cấp kernel (Ring 0) có thể đặt toàn bộ vùng nhớ chứa danh sách thực thể vào trạng thái trang bảo vệ (`PAGE_GUARD` / non-present PTE) và chỉ bắt lỗi ngoại lệ (exception handler) để cấp phát/giải mã tạm thời khi chính luồng hợp lệ của game truy cập, khiến việc đọc trực tiếp từ tiến trình ngoài trả về lỗi hoặc dữ liệu giả.
:::

---

## Lời kết (Closing Thoughts)

Pháp y bộ nhớ là công đoạn tiêu tốn nhiều thời gian nhất trong quá trình hack game, và những trở ngại của nó có thể xuất hiện dưới muôn hình vạn trạng. Tuy vậy, bằng cách vận dụng tư duy theo mục đích dữ liệu, các mẫu nhận diện mã máy và sự am hiểu sâu sắc về các cấu trúc dữ liệu phức tạp, bạn có thể nhanh chóng vượt qua những chướng ngại này. Nếu bạn vẫn còn đôi chỗ băn khoăn về những gì đang diễn ra, hãy nhớ tải về và vọc thử bộ mã nguồn ví dụ đi kèm sách, vì nó chứa đầy đủ các bản chạy thử (proofs of concept) cho mọi thuật toán được trình bày trong chương này.

Ở Chương 6, chúng ta sẽ bắt đầu đi sâu vào cách viết mã lệnh để tự chương trình của bạn có thể trực tiếp đọc từ bộ nhớ game và ghi vào đó — bước đi đầu tiên để đưa toàn bộ kiến thức về cấu trúc bộ nhớ, địa chỉ và dữ liệu này vào thực chiến.
