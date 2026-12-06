## Dẫn nhập: Tư duy như một cỗ máy

Ở tầng thấp nhất, mã lệnh, dữ liệu, đầu vào và đầu ra của một trò chơi đều là những lớp trừu tượng phức tạp của các byte thay đổi liên tục một cách khó lường. Nhiều byte trong số đó đại diện cho các biến hoặc mã máy được trình biên dịch tạo ra từ mã nguồn của trò chơi. Số khác đại diện cho hình ảnh, mô hình 3D và âm thanh. Lại có những byte chỉ tồn tại trong khoảnh khắc — được phần cứng máy tính đẩy vào làm dữ liệu đầu vào rồi bị hủy ngay khi trò chơi xử lý xong. Những byte còn lại ở trong bộ nhớ sẽ truyền đạt cho người chơi biết trạng thái nội tại của trò chơi. Tuy nhiên, con người không thể suy nghĩ bằng các dãy byte thô, vì vậy máy tính phải chuyển dịch chúng thành hình thức mà chúng ta có thể hiểu được.

Ở chiều ngược lại cũng tồn tại một khoảng cách khổng lồ. Máy tính thực chất không hiểu mã nguồn bậc cao hay nội dung đồ họa – âm thanh sống động, nên mọi thứ phải được biên dịch từ tầng trừu tượng xuống thành các byte. Một số nội dung — chẳng hạn như hình ảnh, âm thanh và văn bản — được lưu trữ bảo toàn nguyên vẹn (lossless), sẵn sàng hiển thị tới người chơi chỉ trong tích tắc vài micro-giây. Trái lại, mã chương trình, logic xử lý và các biến của trò chơi lại bị tước bỏ hoàn toàn khả năng đọc hiểu đối với con người và được biên dịch xuống thành dữ liệu máy (machine data).

Bằng cách thao túng dữ liệu của trò chơi, những người làm game hack giành được những lợi thế mà con người bình thường khó có thể đạt tới trong game. Tuy nhiên, để làm được điều đó, họ bắt buộc phải hiểu mã nguồn của nhà phát triển biểu hiện ra sao sau khi đã được biên dịch và thực thi. Về bản chất, họ phải **tư duy như một chiếc máy tính**.

Để giúp bạn rèn luyện tư duy như máy tính, chương này sẽ bắt đầu bằng việc hướng dẫn cách các con số, văn bản, cấu trúc đơn giản (`struct`) và hợp thể (`union`) được biểu diễn trong bộ nhớ ở cấp độ từng byte. Sau đó, bạn sẽ đi sâu khám phá cách các thực thể lớp (`class instance`) được lưu trữ trong RAM và cách những đối tượng trừu tượng biết được cần gọi hàm ảo (`virtual function`) nào tại thời điểm chạy (runtime). Ở nửa sau của chương, bạn sẽ tham gia một khóa học cấp tốc về hợp ngữ x86 bao gồm cú pháp lệnh, thanh ghi, toán hạng, ngăn xếp gọi hàm (call stack), các phép toán số học, lệnh rẽ nhánh, lời gọi hàm và quy ước gọi hàm (calling conventions).

Chương này tập trung rất nặng vào các chi tiết kỹ thuật nền tảng. Sẽ chưa có nhiều thông tin “ăn ngay” liên quan trực tiếp đến việc hack game, nhưng kiến thức bạn thu được ở đây sẽ là xương sống cho các chương tiếp theo, khi chúng ta bàn về những chủ đề như đọc ghi bộ nhớ bằng lập trình, tiêm mã lệnh (code injection) và thao túng luồng điều khiển.

Vì C++ là chuẩn mực mặc nhiên (de facto standard) cho cả việc phát triển game lẫn phát triển bot, chương này giải thích mối liên hệ giữa mã C++ và vùng bộ nhớ biểu diễn nó. Tuy nhiên, hầu hết các ngôn ngữ biên dịch ra mã gốc (native languages) đều có cấu trúc và hành vi tầng thấp rất giống nhau (đôi khi giống hệt), nên bạn hoàn toàn có thể áp dụng những gì học được ở đây cho gần như bất kỳ phần mềm nào.

Toàn bộ mã nguồn ví dụ trong chương này nằm trong thư mục `GameHackingExamples/Chapter4_CodeToMemory` thuộc bộ tệp nguồn của sách. Các dự án đi kèm có thể biên dịch bằng Visual Studio 2010 nhưng cũng hoạt động tốt với bất kỳ trình biên dịch C++ nào khác; bạn có thể tải về từ `https://www.nostarch.com/gamehacking/` để biên dịch và thực hành song song.

## Biến và Dữ liệu Biểu diễn trong Bộ nhớ như thế nào (How Variables and Other Data Manifest in Memory)

Việc thao túng chính xác trạng thái của một trò chơi có thể rất khó khăn, và việc tìm ra dữ liệu điều khiển trạng thái đó không phải lúc nào cũng đơn giản như nhấn *Next Scan* rồi hy vọng Cheat Engine không làm bạn thất vọng. Trên thực tế, nhiều bản hack phải thao túng hàng chục giá trị liên quan đến nhau cùng một lúc. Để tìm ra các giá trị này và mối quan hệ giữa chúng, bạn thường phải phân tích để nhận diện các cấu trúc (structure) và mẫu dữ liệu (pattern). Hơn nữa, việc phát triển game hack thường đòi hỏi bạn phải tái tạo lại chính xác các cấu trúc gốc đó ngay bên trong mã nguồn bot của mình.

Để làm được những điều này, bạn cần hiểu sâu sắc về cách các biến và dữ liệu được sắp xếp (layout) trong bộ nhớ của trò chơi. Thông qua mã nguồn ví dụ, các ảnh chụp kết xuất bộ nhớ (memory dump) từ OllyDbg và các bảng đối chiếu liên kết mọi thứ lại với nhau, phần này sẽ hướng dẫn bạn tất cả những gì cần biết về cách các kiểu dữ liệu khác nhau biểu hiện trong bộ nhớ.

### Dữ liệu Số (Numeric Data)

Hầu hết các giá trị mà người làm game hack cần (như máu, mana, tọa độ và cấp độ của nhân vật) đều được biểu diễn bằng các kiểu dữ liệu số. Bởi vì kiểu dữ liệu số cũng là khối xây dựng nền tảng cho mọi kiểu dữ liệu khác, việc nắm vững chúng là cực kỳ quan trọng. May mắn thay, chúng có cách biểu diễn tương đối trực quan trong bộ nhớ: chúng được căn chỉnh (aligned) một cách có thể dự đoán trước và có độ rộng bit cố định. Bảng 4-1 liệt kê năm kiểu dữ liệu số chính mà bạn sẽ bắt gặp trong các trò chơi trên Windows, kèm theo kích thước và dải giá trị của chúng.

**Bảng 4-1: Các kiểu dữ liệu số (Numeric Data Types)**

| Tên kiểu (Type name(s)) | Kích thước (Size) | Dải có dấu (Signed range) | Dải không dấu (Unsigned range) |
| :--- | :--- | :--- | :--- |
| `char`, `BYTE` | 8 bit | −128 đến 127 | 0 đến 255 |
| `short`, `WORD`, `wchar_t` | 16 bit | −32,768 đến 32,767 *(lưu ý: bản gốc in nhầm là −32,767)* | 0 đến 65,535 |
| `int`, `long`, `DWORD` | 32 bit | −2,147,483,648 đến 2,147,483,647 | 0 đến 4,294,967,295 |
| `long long` | 64 bit | −9,223,372,036,854,775,808 đến 9,223,372,036,854,775,807 | 0 đến 18,446,744,073,709,551,615 |
| `float` | 32 bit | ±1.17549×10⁻³⁸ đến ±3.40282×10³⁸ | Không áp dụng (N/A) |

Kích thước của các kiểu dữ liệu số có thể khác nhau giữa các kiến trúc phần cứng và thậm chí giữa các trình biên dịch. Vì cuốn sách này tập trung vào việc hack các trò chơi x86 trên Windows, tôi sử dụng tên kiểu và kích thước chuẩn hóa bởi Microsoft. Ngoại trừ `float`, các kiểu dữ liệu trong Bảng 4-1 đều được lưu trữ theo thứ tự **little-endian**, nghĩa là các byte có trọng số thấp nhất (least significant bytes) của một số nguyên được lưu tại các địa chỉ bộ nhớ thấp nhất mà số nguyên đó chiếm giữ. Chẳng hạn, Hình 4-1 minh họa rằng giá trị `DWORD` `0x0A0B0C0D` được biểu diễn trong bộ nhớ bởi chuỗi byte `0x0D 0x0C 0x0B 0x0A`.

![Hình 4-1: Sơ đồ thứ tự byte Little-Endian](./assets/figures/fig-4-1.png)

:::concept Giải nghĩa Kỹ thuật: Thứ tự Byte Little-Endian trên kiến trúc x86/x64
Trên các bộ vi xử lý họ x86 và x64 (Intel, AMD), dữ liệu nhiều byte (multi-byte integers, địa chỉ con trỏ) trong RAM được lưu theo chuẩn **Little-Endian** ("đầu nhỏ đứng trước"):
- **Byte có trọng số thấp nhất (LSB)** nằm ở **địa chỉ thấp nhất** (`a`), còn **byte có trọng số cao nhất (MSB)** nằm ở **địa chỉ cao nhất** (`a + 3` đối với số 32-bit).
- Khi CPU nạp giá trị 32-bit từ `[a..a+3]` vào thanh ghi (ví dụ `EAX`), phần cứng tự động đảo ngược thứ tự các byte để tái tạo lại giá trị logic `0x0A0B0C0D`.
- Trong công tác dịch ngược và đọc memory dump (OllyDbg, x64dbg, Cheat Engine), bạn luôn phải đọc từng cụm 2/4/8 byte theo chiều **từ phải sang trái** khi ghép thành số thập lục phân (hex). Ví dụ: chuỗi byte `EF BE AD DE` trong RAM tương ứng với giá trị `0xDEADBEEF`, hay con trỏ `F8 20 24 01` chính là địa chỉ `0x012420F8`.
:::

Kiểu dữ liệu `float` có thể chứa phần thập phân (mixed numbers), nên cách biểu diễn của nó trong bộ nhớ không đơn giản như các kiểu số nguyên khác. Ví dụ, nếu bạn thấy `0x0D 0x0C 0x0B 0x0A` trong bộ nhớ và giá trị đó là một `float`, bạn không thể đơn thuần chuyển nó thành `0x0A0B0C0D` để đọc ra con số thực tế. Thay vào đó, giá trị `float` gồm ba thành phần: bit dấu (`sign` — bit 0 theo thứ tự bit từ trái sang phải), phần mũ (`exponent` — các bit 1–8) và phần định trị (`mantissa` — các bit 9–31).

Bit dấu quyết định số là âm hay dương, phần mũ quyết định cần dịch dấu phẩy động đi bao nhiêu vị trí (tính từ trước phần định trị), còn phần định trị lưu trữ giá trị xấp xỉ của con số. Theo mô hình khái niệm đơn giản hóa, bạn có thể hình dung giá trị lưu trữ được tính bằng biểu thức $mantissa \times 10^n$ (trong đó $n$ là số mũ) rồi nhân kết quả với $-1$ nếu bit dấu được bật.

:::concept Giải nghĩa Kỹ thuật: Chuẩn Số thực Dấu phẩy động IEEE 754 (Dấu, Mũ, Phần định trị)
Tác giả dùng phép ví von cơ số 10 ($mantissa \times 10^n$) để giúp người đọc dễ hình dung trực quan; trên thực tế phần cứng x86/x64 lưu kiểu `float` (32-bit single-precision) theo chuẩn **IEEE 754 binary32** ở cơ số 2:
- **Bit 31 (1 bit dấu $S$):** `0` là số dương, `1` là số âm.
- **Bit 30–23 (8 bit mũ $E$):** Lưu số mũ lệch (biased exponent) với độ lệch `bias = 127`, nên số mũ thực tế là $E - 127$.
- **Bit 22–0 (23 bit phần định trị $M$):** Lưu phần lẻ nhị phân đứng sau số `1.` ngầm định (implicit leading 1), tức giá trị chuẩn hóa là $(1 + M / 2^{23})$.
- **Công thức đầy đủ:**
  $$V = (-1)^S \times \left(1 + \frac{M}{2^{23}}\right) \times 2^{E - 127}$$
- **Kiểm chứng với `floatValue = 1337.7331` trong Listing 4-1:** Trong bộ nhớ, 4 byte little-endian là `76 37 A7 44`, tức giá trị 32-bit `0x44A73776` (`0 10001001 01001110011011101110110`₂). Ở đây $S = 0$, $E = 137 \Rightarrow 2^{137-127} = 2^{10} = 1024$, và phần định trị $1 + 2{,}570{,}102 / 2^{23} \approx 1.30638003$, cho kết quả $1.30638003 \times 1024 \approx 1337.73315$. Lưu ý rằng các byte của `float` khi nằm trong RAM cũng tuân theo thứ tự little-endian (byte thấp `0x76` nằm ở địa chỉ thấp nhất).
:::

Bây giờ hãy cùng quan sát một số kiểu dữ liệu số trong bộ nhớ. Listing 4-1 khởi tạo chín biến khác nhau.

```cpp
unsigned char ubyteValue = 0xFF;
char byteValue = 0xFE;
unsigned short uwordValue = 0x4142;
short wordValue = 0x4344;
unsigned int udwordValue = 0xDEADBEEF;
int dwordValue = 0xDEADBEEF;
unsigned long long ulongLongValue = 0xEFCDAB8967452301;
long long longLongValue = 0xEFCDAB8967452301;
float floatValue = 1337.7331;
```
*Listing 4-1: Khởi tạo các biến thuộc những kiểu dữ liệu số trong C++*

Tính từ trên xuống dưới, ví dụ này bao gồm các biến thuộc kiểu `char`, `short`, `int`, `long long` và `float`. Bốn biến trong số đó là không dấu (`unsigned`), và năm biến là có dấu (`signed` — trong C++, kiểu `float` không thể khai báo là `unsigned`). Vận dụng những gì bạn vừa học, hãy quan sát kỹ mối quan hệ giữa đoạn mã trong Listing 4-1 và ảnh chụp bộ nhớ (memory dump) trong Hình 4-2. Giả sử tất cả các biến này đều được khai báo ở phạm vi toàn cục (global scope).

**Phân tích từng dòng trong Listing 4-1:**
- `unsigned char ubyteValue = 0xFF;` và `char byteValue = 0xFE;`: Hai biến 1 byte, mỗi biến chiếm đúng 1 ô nhớ (`0xFF` và `0xFE`), không cần đảo thứ tự byte.
- `unsigned short uwordValue = 0x4142;` và `short wordValue = 0x4344;`: Hai biến 2 byte (`WORD`); khi lưu theo little-endian, byte thấp đứng trước (`0x42 0x41` và `0x44 0x43`).
- `unsigned int udwordValue = 0xDEADBEEF;` và `int dwordValue = 0xDEADBEEF;`: Hai biến 4 byte (`DWORD`); mẫu bit trong bộ nhớ hoàn toàn giống nhau (`0xEF 0xBE 0xAD 0xDE`), sự khác biệt giữa có dấu (`-559038737`) và không dấu (`3735928559`) chỉ nằm ở cách chương trình diễn giải bit dấu.
- `unsigned long long ulongLongValue` và `long long longLongValue`: Hai biến 8 byte (64-bit) mang giá trị `0xEFCDAB8967452301`, được lưu đảo ngược thành chuỗi 8 byte `01 23 45 67 89 AB CD EF`.
- `float floatValue = 1337.7331;`: Biến 4 byte dấu phẩy động IEEE 754, biểu diễn trong bộ nhớ là `0x76 0x37 0xA7 0x44`.

![Hình 4-2: Kết xuất bộ nhớ OllyDbg của dữ liệu số](./assets/figures/fig-4-2.png)

Bạn có thể nhận thấy một số giá trị dường như bị đặt cách quãng một cách tùy ý. Vì bộ vi xử lý truy xuất các giá trị nằm tại những địa chỉ là bội số của kích thước địa chỉ (32-bit tức 4 byte trên x86) nhanh hơn rất nhiều, nên trình biên dịch thường chèn thêm các byte đệm toàn số 0 (padding) để căn chỉnh (align) dữ liệu vào những địa chỉ như vậy — do đó, việc đệm byte (padding) còn được gọi là căn chỉnh (alignment). Các giá trị 1 byte đơn lẻ không bị chèn đệm, vì các lệnh truy xuất 1 byte đạt hiệu năng như nhau bất kể có được căn chỉnh hay không.

Ghi nhớ điều đó, hãy xem Bảng 4-2; bảng này cung cấp bản đối chiếu giữa bộ nhớ và mã nguồn (memory-to-code crosswalk) cho vùng nhớ trong Hình 4-2 và các biến được khai báo ở Listing 4-1.

**Bảng 4-2: Bảng đối chiếu Bộ nhớ – Mã nguồn cho Listing 4-1 và Hình 4-2**

| Địa chỉ (Address) | Kích thước (Size) | Dữ liệu (Data) | Đối tượng (Object) |
| :--- | :--- | :--- | :--- |
| `0x00BB3018` | 1 byte | `0xFF` | `ubyteValue` |
| `0x00BB3019` | 1 byte | `0xFE` | `byteValue` |
| `0x00BB301A` | 2 byte | `0x00 0x00` | Byte đệm (padding) trước `uwordValue` |
| `0x00BB301C` | 2 byte | `0x42 0x41` | `uwordValue` |
| `0x00BB301E` | 2 byte | `0x00 0x00` | Byte đệm (padding) trước `wordValue` |
| `0x00BB3020` | 2 byte | `0x44 0x43` | `wordValue` |
| `0x00BB3022` | 2 byte | `0x00 0x00` | Byte đệm (padding) trước `udwordValue` |
| `0x00BB3024` | 4 byte | `0xEF 0xBE 0xAD 0xDE` | `udwordValue` |
| `0x00BB3028` | 4 byte | `0xEF 0xBE 0xAD 0xDE` | `dwordValue` |
| `0x00BB302C` | 4 byte | `0x76 0x37 0xA7 0x44` | `floatValue` |
| `0x00BB3030` | 8 byte | `0x01 0x23 0x45 0x67 0x89 0xAB 0xCD 0xEF` | `ulongLongValue` |
| `0x00BB3038` | 8 byte | `0x01 0x23 0x45 0x67 0x89 0xAB 0xCD 0xEF` | `longLongValue` |

Cột **Địa chỉ** liệt kê vị trí trong bộ nhớ, còn cột **Dữ liệu** cho biết chính xác những byte nào đang được lưu tại đó. Cột **Đối tượng** chỉ rõ mỗi vùng dữ liệu tương ứng với biến nào trong Listing 4-1. Hãy chú ý rằng `floatValue` được đặt trước `ulongLongValue` trong bộ nhớ, mặc dù nó là biến được khai báo cuối cùng trong Listing 4-1. Bởi vì các biến này được khai báo ở phạm vi toàn cục, trình biên dịch có toàn quyền đặt chúng ở bất cứ đâu nó muốn. Sự sắp xếp lại cụ thể này rất có thể là kết quả của quá trình căn chỉnh (alignment) — giúp lấp vào ô `0x00BB302C` trước khi bắt đầu cặp biến 8 byte tại ranh giới chia hết cho 8 (`0x00BB3030`) — hoặc do tối ưu hóa của trình biên dịch.

### Dữ liệu Chuỗi (String Data)

Hầu hết lập trình viên sử dụng thuật ngữ *chuỗi* (string) như thể nó đồng nghĩa với văn bản (text), nhưng văn bản chỉ là ứng dụng phổ biến nhất của chuỗi. Ở tầng thấp, chuỗi đơn thuần là một mảng các đối tượng số tùy ý nằm nối tiếp nhau (linear) và không bị căn chỉnh đệm giữa các phần tử trong bộ nhớ. Listing 4-2 trình bày bốn khai báo chuỗi văn bản.

```cpp
// char will be 1 byte per character
char* thinStringP = "my_thin_terminated_value_pointer";
char thinStringA[40] = "my_thin_terminated_value_array";
// wchar_t will be 2 bytes per character
wchar_t* wideStringP = L"my_wide_terminated_value_pointer";
wchar_t wideStringA[40] = L"my_wide_terminated_value_array";
```
*Listing 4-2: Khai báo một số chuỗi trong C++*

**Phân tích từng dòng trong Listing 4-2:**
- `char* thinStringP = "my_thin_terminated_value_pointer";`: Khai báo một con trỏ (`4 byte` trên x86) trỏ tới chuỗi ký tự hẹp (`char` 1 byte/ký tự theo bảng mã ASCII/ANSI), dài 32 ký tự cộng 1 byte kết thúc null (`0x00`).
- `char thinStringA[40] = "my_thin_terminated_value_array";`: Khai báo một mảng tĩnh kích thước cố định 40 phần tử `char` (`40 byte`), chứa chuỗi 30 ký tự đầu tiên và được điền đầy `0x00` cho 10 byte còn lại.
- `wchar_t* wideStringP = L"my_wide_terminated_value_pointer";`: Tiền tố `L` tạo chuỗi ký tự rộng (*wide string*), trên Windows sử dụng mã hóa **UTF-16LE** (Unicode 16-bit little-endian, `wchar_t` chiếm `2 byte` cho mỗi ký tự). Vì các ký tự tiếng Anh nằm trong dải ASCII (`0x0000–0x007F`), mỗi ký tự trong RAM gồm byte mã ASCII đi kèm một byte `0x00` kế tiếp (ví dụ chữ `'m'` là `0x6D 0x00`). Biến `wideStringP` bản thân nó chỉ là một con trỏ `4 byte` trỏ đến vùng dữ liệu chuỗi dài 64 byte (32 ký tự × 2 byte) + ký tự kết thúc `0x00 0x00`.
- `wchar_t wideStringA[40] = L"my_wide_terminated_value_array";`: Mảng tĩnh 40 phần tử `wchar_t` (tổng cộng `80 byte`), lưu 30 ký tự rộng (`60 byte`) rồi lấp đầy `20 byte` (`10` ký tự null `0x0000`) còn lại.

Trong ngữ cảnh văn bản, chuỗi lưu giữ các đối tượng ký tự (`char` cho mã hóa 8-bit ASCII hoặc `wchar_t` cho mã hóa 16-bit UTF-16LE trên Windows), và điểm kết thúc của mỗi chuỗi được đánh dấu bằng một **ký tự kết thúc null (null terminator)** có giá trị bằng `0x0` (`0x00` với `char` và `0x00 0x00` với `wchar_t`). Hãy quan sát vùng bộ nhớ nơi các biến này được lưu trữ trong hai khung kết xuất bộ nhớ của Hình 4-3.

![Hình 4-3: Trong kết xuất bộ nhớ OllyDbg của dữ liệu chuỗi này, văn bản đọc được ở cột ASCII chính là văn bản đã lưu trong Listing 4-2](./assets/figures/fig-4-3.png)

Nếu bạn chưa quen đọc bộ nhớ thô, ảnh dump từ OllyDbg lúc này có thể hơi khó theo dõi. Bảng 4-3 sẽ đối chiếu chi tiết hơn giữa mã nguồn trong Listing 4-2 và vùng nhớ ở Hình 4-3.

**Bảng 4-3: Bảng đối chiếu Bộ nhớ – Mã nguồn cho Listing 4-2 và Hình 4-3**

| Địa chỉ (Address) | Kích thước (Size) | Dữ liệu (Data) | Đối tượng (Object) |
| :--- | :--- | :--- | :--- |
| **Khung 1 (Pane 1)** | | | |
| `0x012420F8` | 32 byte | `0x6D 0x79 0x5F {…} 0x74 0x65 0x72` | Các ký tự của `thinStringP` |
| `0x01242118` | 4 byte | `0x00 0x00 0x00 0x00` | Ký tự kết thúc null và padding của `thinStringP` |
| `0x0124211C` | 4 byte | `0x00 0x00 0x00 0x00` | Dữ liệu không liên quan (Unrelated data) |
| `0x01242120` | 64 byte | `0x6D 0x00 0x79 {…} 0x00 0x72 0x00` | Các ký tự của `wideStringP` |
| `0x01242160` | 4 byte | `0x00 0x00 0x00 0x00` | Ký tự kết thúc null và padding của `wideStringP` |
| `{...}` | — | — | Dữ liệu không liên quan |
| **Khung 2 (Pane 2)** | | | |
| `0x01243040` | 4 byte | `0xF8 0x20 0x24 0x01` | Con trỏ trỏ tới `thinStringP` tại `0x012420F8` |
| `0x01243044` | 30 byte | `0x6D 0x79 0x5F {…} 0x72 0x61 0x79` | Các ký tự của `thinStringA` |
| `0x01243062` | 10 byte | `0x00` lặp lại 10 lần | Ký tự kết thúc null và phần điền đầy mảng `thinStringA` |
| `0x0124306C` | 4 byte | `0x20 0x21 0x24 0x01` | Con trỏ trỏ tới `wideStringP` tại `0x01242120` |
| `0x01243070` | 60 byte | `0x6D 0x00 0x79 {…} 0x00 0x79 0x00` | Các ký tự của `wideStringA` |
| `0x012430AC` | 20 byte | `0x00` lặp lại 10 lần *(tức 10 `wchar_t` = 20 byte `0x00`)* | Ký tự kết thúc null và phần điền đầy mảng `wideStringA` |

Trong Hình 4-3, các giá trị được lưu tại vị trí của `thinStringP` (địa chỉ `0x01243040`) và `wideStringP` (địa chỉ `0x0124306C`) chỉ dài `4 byte` và không trực tiếp chứa dữ liệu văn bản *(lưu ý kỹ thuật: trong nguyên bản sách, tác giả gọi nhầm vị trí hai khung — thực tế theo đúng đánh số trong Hình 4-3 và Bảng 4-3, các con trỏ và mảng tại `0x01243040` nằm ở Khung 2 `❷`, còn nội dung chuỗi đích tại `0x012420F8` nằm ở Khung 1 `❶`)*. Lý do là bởi các biến này thực chất là **con trỏ (pointer)** trỏ đến ký tự đầu tiên của mảng chuỗi tương ứng. Chẳng hạn, `thinStringP` chứa giá trị `0x012420F8` (biểu diễn little-endian là `F8 20 24 01`), và tại địa chỉ `0x012420F8` ở Khung 1, bạn có thể thấy ngay chuỗi `"my_thin_terminated_value_pointer"`.

Hãy nhìn vào vùng dữ liệu nằm giữa hai con trỏ đó ở Khung 2 (`0x01243044` và `0x01243070`): bạn sẽ thấy văn bản được lưu trực tiếp (inline) bởi `thinStringA` và `wideStringA`. Hơn nữa, hãy chú ý rằng `thinStringA` và `wideStringA` được đệm thêm các byte `0x00` vượt qua ký tự kết thúc null; đó là vì các biến này được khai báo dưới dạng mảng có độ dài 40 phần tử, nên bộ nhớ của chúng được cấp phát và điền đầy đủ cho 40 ký tự.

### Cấu trúc Dữ liệu (Data Structures)

Khác với các kiểu dữ liệu chúng ta đã thảo luận ở trên, cấu trúc (`struct`) là các vùng chứa (container) lưu giữ nhiều mảnh dữ liệu đơn giản có liên quan với nhau. Người làm game hack biết cách nhận diện cấu trúc trong bộ nhớ có thể mô phỏng lại đúng các cấu trúc đó trong mã nguồn của mình. Điều này giúp giảm đáng kể số lượng địa chỉ bộ nhớ phải tìm kiếm, bởi họ chỉ cần tìm duy nhất địa chỉ bắt đầu của cấu trúc thay vì phải dò từng địa chỉ của mọi biến thành viên riêng lẻ.

:::note Ghi chú từ tác giả
Phần này chỉ đề cập đến cấu trúc (`struct`) như những vùng chứa đơn giản không có hàm thành viên (member functions) và chỉ chứa các dữ liệu cơ bản. Những đối tượng vượt quá giới hạn này sẽ được thảo luận trong mục *"Lớp và Bảng Hàm Ảo (Classes and VF Tables)"* ở phần sau của chương.
:::

#### Thứ tự Phần tử và Căn chỉnh Cấu trúc (Structure Element Order and Alignment)

Vì cấu trúc đơn thuần đại diện cho một tập hợp các đối tượng được gộp lại, bản thân "vỏ bọc" cấu trúc không hiện hữu hữu hình trong các bản dump bộ nhớ. Thay vào đó, memory dump của một cấu trúc chỉ hiển thị nối tiếp các đối tượng thành viên bên trong nó. Vùng dump này trông rất giống những ví dụ khác tôi đã trình bày trong chương này, nhưng có hai điểm khác biệt quan trọng về **thứ tự (order)** và **căn chỉnh (alignment)**.

Để thấy rõ những khác biệt này, hãy bắt đầu bằng việc xem xét Listing 4-3.

```cpp
struct MyStruct {
    unsigned char ubyteValue;
    char byteValue;
    unsigned short uwordValue;
    short wordValue;
    unsigned int udwordValue;
    int dwordValue;
    unsigned long long ulongLongValue;
    long long longLongValue;
    float floatValue;
};
MyStruct& m = 0;
printf("Offsets: %d,%d,%d,%d,%d,%d,%d,%d,%d\n",
        &m->ubyteValue, &m->byteValue,
        &m->uwordValue, &m->wordValue,
        &m->udwordValue, &m->dwordValue,
        &m->ulongLongValue, &m->longLongValue,
        &m->floatValue);
```
*Listing 4-3: Một cấu trúc trong C++ và đoạn mã sử dụng nó*

*(Lưu ý cú pháp: Trong bản in gốc của Listing 4-3, tác giả viết `MyStruct& m = 0;` kết hợp toán tử `->` tại `&m->ubyteValue`; trong C++ chuẩn để biên dịch không lỗi, biểu thức đúng phải là con trỏ `MyStruct* m = 0;` hoặc dùng macro chuẩn `offsetof(MyStruct, member)`.)*

**Phân tích từng phần trong Listing 4-3:**
- `struct MyStruct { ... };`: Định nghĩa một cấu trúc gồm 9 thành viên có kích thước tăng dần từ 1 byte, 2 byte, 4 byte đến 8 byte, và cuối cùng là `float` (4 byte).
- `MyStruct& m = 0;` (ý đồ là con trỏ nền tại địa chỉ `0x00000000`): Tạo một biến trỏ giả định một thể hiện của cấu trúc nằm tại địa chỉ `0`. Thực chất không có đối tượng cấu trúc nào tồn tại tại địa chỉ `0`, nhưng thủ thuật này cho phép tác giả dùng toán tử lấy địa chỉ (`&`) trong lời gọi `printf()` để thu được địa chỉ của từng thành viên. Vì cấu trúc giả định đặt tại địa chỉ `0`, địa chỉ được in ra cho mỗi thành viên chính xác là **độ lệch (offset)** của nó tính từ đầu cấu trúc.

Mục đích cuối cùng của ví dụ này là quan sát chính xác cách từng thành viên được bố trí trong bộ nhớ tương đối so với điểm bắt đầu của cấu trúc. Nếu chạy đoạn mã trên, bạn sẽ nhận được kết quả sau:

```text
Offsets: 0,1,2,4,8,12,16,24,32
```

Như bạn thấy, các biến trong `MyStruct` được sắp xếp **đúng theo thứ tự chúng được định nghĩa trong mã nguồn**. Bố cục thành viên tuần tự (sequential member layout) này là một tính chất bắt buộc của cấu trúc trong C++. Hãy so sánh điều này với ví dụ ở Listing 4-1 khi chúng ta khai báo một tập biến y hệt ở phạm vi toàn cục: trong memory dump ở Hình 4-2, trình biên dịch rõ ràng đã đảo vị trí một số biến (`floatValue` được dời lên trước `ulongLongValue`) trong bộ nhớ.

Hơn nữa, bạn hẳn đã nhận ra rằng các thành viên ở đây không bị chèn đệm rộng như các biến toàn cục trong Listing 4-1; nếu bị căn chỉnh kiểu đó, chẳng hạn, phải có 2 byte padding nằm trước `uwordValue` (tại offset 2 thay vì offset 2 nằm ngay sau `byteValue` 1+1=2 — thực chất `uwordValue` nằm ở offset 2 nên vừa khít, không cần padding, trong khi `Listing 4-1` lại bị chèn 2 byte đệm trước `uwordValue` tại `0x00BB301A` vì biến toàn cục bị căn 4-byte!). Sở dĩ như vậy là vì các thành viên trong `struct` được căn chỉnh tại các địa chỉ chia hết cho **giá trị nhỏ hơn** giữa *tùy chọn căn chỉnh thành viên cấu trúc* (`struct member alignment` — tùy chọn trình biên dịch nhận các giá trị `1`, `2`, `4`, `8`, hoặc `16` byte; trong ví dụ này được đặt là `4`) và *kích thước của chính thành viên đó*. Tôi đã chủ ý sắp xếp các thành viên của `MyStruct` theo kích thước tăng dần để trình biên dịch không cần phải chèn thêm byte đệm nào.

Tuy nhiên, nếu chúng ta chèn một biến `char` ngay sau `ulongLongValue`, lệnh `printf()` sẽ cho ra kết quả như sau:

```text
Offsets: 0,1,2,4,8,12,16,28,36
```

Bây giờ hãy đặt kết quả gốc và kết quả sau khi chỉnh sửa cạnh nhau để đối chiếu:

```text
Original: Offsets: 0,1,2,4,8,12,16,24,32
Modified: Offsets: 0,1,2,4,8,12,16,28,36
```

Ở phiên bản đã chỉnh sửa, hai giá trị cuối cùng — tức offset của `longLongValue` và `floatValue` tính từ đầu cấu trúc — đã thay đổi. Nhờ quy tắc căn chỉnh thành viên cấu trúc (với mức căn chỉnh là 4 byte), biến `longLongValue` bị dịch đi `4 byte` (gồm `1 byte` cho biến `char` vừa chèn và `3 byte` padding theo sau nó) để đảm bảo `longLongValue` được đặt tại một địa chỉ chia hết cho `4`.

:::concept Giải nghĩa Kỹ thuật: Căn chỉnh và Đệm Cấu trúc Dữ liệu (Data Structure Alignment & Padding) trên trình biên dịch MSVC
Trên trình biên dịch Microsoft Visual C++ (MSVC), việc tính toán vị trí từng thành viên trong `struct` tuân theo ba quy tắc cốt lõi được điều khiển bởi cờ `/Zp[n]` (hoặc `#pragma pack(push, n)`):
1. **Hệ số căn chỉnh hiệu dụng của thành viên:** Với mỗi thành viên $M$, mức căn chỉnh của nó là $\text{align}(M) = \min(\text{pack\_size}, \text{natural\_align}(M))$. Trong Listing 4-3, `pack_size = 4` nên `longLongValue` (8 byte) chỉ cần căn theo bội số của $\min(4, 8) = 4$ (vì vậy khi chèn 1 `char` tại offset 24, offset tiếp theo là 25, được đệm 3 byte lên thành **28** thay vì 32). Với thiết lập mặc định của MSVC trên x86/x64 (`pack_size = 8` hoặc `16`), `longLongValue` sẽ căn theo bội số của **8**, nên offset khi đó sẽ nhảy từ 25 lên **32**!
2. **Đệm nội bộ (Internal Padding):** Trước một thành viên có yêu cầu căn chỉnh $A$, trình biên dịch tự động chèn từ $0$ đến $A-1$ byte đệm chưa khởi tạo (hoặc `0x00`/`0xCC`) để offset bắt đầu của thành viên đó chia hết cho $A$.
3. **Đệm cuối cấu trúc (Tail Padding):** Tổng kích thước `sizeof(Struct)` luôn được làm tròn lên bội số của hệ số căn chỉnh lớn nhất trong các thành viên, nhằm đảm bảo khi khai báo một mảng `Struct arr[10]`, mọi phần tử kế tiếp trong mảng đều giữ được đúng chuẩn căn chỉnh của chúng.
:::

#### Cách Cấu trúc Hoạt động (How Structures Work)

Việc hiểu rõ cấu trúc — cách chúng được căn chỉnh và cách tái tạo lại chúng — mang lại giá trị thực tiễn cực kỳ lớn. Chẳng hạn, nếu bạn tái lập lại được các cấu trúc của trò chơi trong mã nguồn của mình, bạn có thể đọc hoặc ghi toàn bộ cấu trúc đó từ bộ nhớ chỉ trong **một thao tác duy nhất**. Hãy xét một trò chơi khai báo lượng máu hiện tại và máu tối đa của người chơi như sau:

```cpp
struct {
    int current;
    int max;
} vital;

vital health;
```

Nếu một game hacker thiếu kinh nghiệm muốn đọc thông tin này từ bộ nhớ, họ có thể viết đoạn mã như sau để lấy hai giá trị máu:

```cpp
int currentHealth = readIntegerFromMemory(currentHealthAddress);
int maxHealth = readIntegerFromMemory(maxHealthAddress);
```

Người hacker này không nhận ra rằng việc hai giá trị nằm ngay cạnh nhau trong bộ nhớ không chỉ là một sự trùng hợp may mắn, nên họ đã tách thành hai biến rời rạc. Nhưng nếu bạn bước vào với kiến thức về cấu trúc, bạn có thể suy luận rằng vì hai giá trị này có liên quan mật thiết và nằm liền kề nhau trong RAM, lập trình viên của game có thể đã dùng một `struct` — và bạn có thể tái tạo nó như sau:

```cpp
struct {
    int current;
    int max;
} _vital;

_vital health = readTypeFromMemory<_vital>(healthStructureAddress); // ❶
```

Vì đoạn mã này giả định trò chơi đang sử dụng một cấu trúc và mô phỏng lại chính xác cấu trúc đó, nó có thể đọc cả máu hiện tại lẫn máu tối đa chỉ trong **một dòng lệnh duy nhất** (`❶`). Chúng ta sẽ đi sâu hơn vào cách tự viết mã đọc bộ nhớ trong Chương 6.

### Kiểu Union (Unions)

Khác với cấu trúc (`struct`) vốn đóng gói nhiều mảnh dữ liệu liên quan thành một khối, kiểu hợp nhất (`union`) chứa **một mảnh dữ liệu duy nhất** nhưng được phơi bày (truy cập) thông qua nhiều tên biến và kiểu dữ liệu khác nhau. Kiểu `union` tuân theo ba quy tắc:

* Kích thước của một `union` trong bộ nhớ bằng kích thước của thành viên lớn nhất bên trong nó.
* Tất cả các thành viên của một `union` đều tham chiếu tới cùng một vùng nhớ bắt đầu tại cùng một địa chỉ.
* Một `union` kế thừa quy tắc căn chỉnh (alignment) của thành viên lớn nhất bên trong nó.

Lời gọi `printf()` trong đoạn mã sau giúp minh họa hai quy tắc đầu tiên:

```cpp
union {
    BYTE byteValue;
    struct {
        WORD first;
        WORD second;
    } words;
    DWORD value;
} dwValue;

dwValue.value = 0xDEADBEEF;
printf("Size %d\nAddresses 0x%x,0x%x\nValues 0x%x,0x%x\n",
    sizeof(dwValue), &dwValue.value, &dwValue.words,
    dwValue.words.first, dwValue.words.second);
```

Lời gọi `printf()` này xuất ra kết quả sau:

```text
Size 4
Addresses 0x2efda8,0x2efda8
Values 0xbeef,0xdead
```

**Giải thích từng phần kết quả:**
- **Quy tắc thứ nhất** được minh họa qua giá trị `Size` in ra ở dòng đầu tiên: mặc dù `dwValue` có ba thành viên với tổng kích thước cộng lại là `9 byte` (`1` byte cho `BYTE` + `4` byte cho `struct words` + `4` byte cho `DWORD`), toàn bộ `union` chỉ có kích thước `4 byte` — đúng bằng kích thước thành viên lớn nhất (`words` và `value` đều `4 byte`).
- **Quy tắc thứ hai** cũng được kiểm chứng thông qua kích thước đó và dòng `Addresses`: cả `dwValue.value` và `dwValue.words` đều trỏ đến cùng một địa chỉ bộ nhớ `0x2efda8`. Hơn thế nữa, quy tắc thứ hai còn được khẳng định rõ rệt qua việc `dwValue.words.first` và `dwValue.words.second` lần lượt mang giá trị `0xbeef` và `0xdead` ở dòng `Values`. Điều này hoàn toàn hợp lý khi xét `dwValue.value` bằng `0xdeadbeef` và được lưu theo thứ tự little-endian: 2 byte thấp (`0xEF 0xBE`, tức `WORD` `0xBEEF`) nằm ở địa chỉ thấp hơn tương ứng với `first`, còn 2 byte cao (`0xAD 0xDE`, tức `WORD` `0xDEAD`) nằm ngay sau đó ứng với `second`.
- **Quy tắc thứ ba** chưa được thể hiện trực tiếp trong ví dụ này vì chúng ta không có ngữ cảnh bộ nhớ bao quanh nó; nhưng nếu bạn đặt `union` này vào bên trong một `struct` và bao quanh nó bởi bất kỳ kiểu dữ liệu nào khác, toàn bộ `union` sẽ luôn được căn chỉnh giống hệt một `DWORD` (căn chỉnh 4-byte).

### Lớp và Bảng Hàm Ảo (Classes and VF Tables)

Tương tự như cấu trúc (`struct`), lớp (`class`) là các vùng chứa dùng để lưu giữ và cô lập nhiều mảnh dữ liệu, nhưng lớp còn có thể chứa thêm các định nghĩa hàm (function definitions).

#### Một Lớp Đơn giản (A Simple Class)

Các lớp chỉ có các hàm thành viên thông thường (không phải hàm ảo), chẳng hạn như lớp `bar` trong Listing 4-4, tuân theo bố cục bộ nhớ giống hệt như `struct`.

```cpp
class bar {
public:
    bar() : bar1(0x898989), bar2(0x10203040) {}
    void myfunction() { bar1++; }
    int bar1, bar2;
};

bar _bar = bar();
printf("Size %d; Address 0x%x : _bar\n", sizeof(_bar), &_bar);
```
*Listing 4-4: Một lớp (class) đơn giản trong C++*

**Phân tích từng phần trong Listing 4-4:**
- `bar() : bar1(0x898989), bar2(0x10203040) {}`: Hàm tạo (constructor) gán giá trị khởi đầu cho hai trường dữ liệu `bar1` và `bar2`; bản thân mã máy của constructor nằm ở phân đoạn mã (`.text`), không chiếm chỗ trong thể hiện dữ liệu của đối tượng.
- `void myfunction() { bar1++; }`: Hàm thành viên thông thường; khi biên dịch, trình biên dịch biết chính xác địa chỉ hàm này tại thời điểm biên dịch (static dispatch) và truyền ngầm con trỏ `this` (trỏ tới `_bar`) vào hàm.
- `int bar1, bar2;`: Hai biến thành viên 4 byte (`int`), đây là những thành phần thực sự chiếm bộ nhớ bên trong mỗi thể hiện `_bar`.

Lời gọi `printf()` trong Listing 4-4 sẽ xuất ra kết quả sau:

```text
Size 8; Address 0x2efd80 : _bar
```

Mặc dù `bar` có tới hai hàm thành viên (constructor `bar()` và `myfunction()`), kết quả cho thấy nó chỉ chiếm đúng `8 byte` cần thiết để chứa `bar1` và `bar2`. Lý do là vì lớp `bar` không chứa các hàm trừu tượng (abstract/virtual functions), nên chương trình có thể gọi trực tiếp các hàm thành viên đó thông qua địa chỉ cố định mà không cần tra cứu bảng trung gian trong bộ nhớ đối tượng.

:::note Ghi chú từ tác giả
Các mức độ truy cập (access levels) như `public`, `private` và `protected` hoàn toàn **không biểu hiện trong bộ nhớ**. Bất kể các từ khóa bổ trợ quyền truy cập này được đặt như thế nào, các thành viên dữ liệu của lớp vẫn được sắp xếp theo đúng thứ tự chúng được định nghĩa trong mã nguồn (trong cùng một nhánh hoặc cùng khối khai báo).
:::

#### Lớp có Hàm Ảo (A Class with Virtual Functions)

Trong các lớp có chứa hàm trừu tượng — thường được gọi là **hàm ảo (virtual functions)** — chương trình tại thời điểm chạy (runtime) phải biết chính xác phiên bản hàm của lớp nào cần được gọi. Hãy xem xét các định nghĩa lớp trong Listing 4-5:

```cpp
class foo {
public:
    foo() : myValue1(0xDEADBEEF), myValue2(0xBABABABA) {}
    int myValue1;
    static int myStaticValue;
    virtual void bar() { printf("call foo::bar()\n"); }
    virtual void baz() { printf("call foo::baz()\n"); }
    virtual void barbaz() {}
    int myValue2;
};

int foo::myStaticValue = 0x12121212;

class fooa : public foo {
public:
    fooa() : foo() {}
    virtual void bar() { printf("call fooa::bar()\n"); }
    virtual void baz() { printf("call fooa::baz()\n"); }
};

class foob : public foo {
public:
    foob() : foo() {}
    virtual void bar() { printf("call foob::bar()\n"); }
    virtual void baz() { printf("call foob::baz()\n"); }
};
```
*Listing 4-5: Các lớp `foo`, `fooa` và `foob`*

**Phân tích từng phần trong Listing 4-5:**
- `class foo`: Lớp cơ sở (base class) có hai biến thành viên thực thể (`myValue1`, `myValue2`), một biến tĩnh (`static int myStaticValue`), và ba hàm ảo (`bar`, `baz`, `barbaz`).
- `int foo::myStaticValue = 0x12121212;`: Biến tĩnh dùng chung cho toàn bộ lớp `foo` và các lớp con; biến này được cấp phát như một biến toàn cục riêng biệt, không nằm trong kích thước từng đối tượng.
- `class fooa : public foo` và `class foob : public foo`: Hai lớp con kế thừa công khai từ `foo`, đều gọi constructor lớp cha `foo()` để khởi tạo `myValue1`, `myValue2`, đồng thời **nạp chồng / ghi đè (override)** hai hàm ảo `bar()` và `baz()`, nhưng giữ nguyên hàm `barbaz()` của lớp cha `foo`.

Lớp `foo` có ba hàm ảo: `bar`, `baz` và `barbaz`. Các lớp `fooa` và `foob` kế thừa từ `foo` và ghi đè cả `bar` lẫn `baz`. Bởi vì `fooa` và `foob` có lớp cơ sở công khai là `foo`, một con trỏ kiểu `foo*` hoàn toàn có thể trỏ tới các thể hiện của chúng, nhưng chương trình vẫn phải gọi đúng phiên bản `bar` và `baz` tương ứng với kiểu thực tế của đối tượng. Bạn có thể thấy điều này khi thực thi đoạn mã sau:

```cpp
foo* _testfoo = (foo*)new fooa();
_testfoo->bar(); // calls fooa::bar()
```

Và đây là kết quả in ra màn hình:

```text
call fooa::bar()
```

Kết quả cho thấy `_testfoo->bar()` đã gọi tới `fooa::bar()` mặc dù `_testfoo` được khai báo là một con trỏ kiểu `foo*`. Chương trình biết được phiên bản hàm nào cần gọi là nhờ trình biên dịch đã nhúng một con trỏ tới **bảng hàm ảo (VF table — virtual function table)** vào bên trong vùng nhớ của `_testfoo`. VF table thực chất là một mảng các địa chỉ hàm mà các thể hiện lớp đa hình sử dụng để chỉ dẫn cho chương trình biết những hàm được ghi đè của chúng đang nằm ở đâu trong bộ nhớ.

:::concept Giải nghĩa Kỹ thuật: Cơ chế Đa hình (Polymorphism) qua Con trỏ `vptr`, Bảng `vtable` và Con trỏ `this`
Cơ chế điều phối động (dynamic dispatch) trong C++ trên kiến trúc x86/x64 hoạt động dựa trên ba mảnh ghép liên kết chặt chẽ:
1. **Con trỏ bảng hàm ảo (`vptr`):** Khi một lớp có ít nhất một hàm `virtual` (hoặc kế thừa từ lớp có hàm `virtual`), trình biên dịch tự động chèn một trường ẩn gọi là `vptr` (kích thước `4 byte` trên x86, `8 byte` trên x64) vào **offset `0x00`** ngay đầu mỗi thể hiện đối tượng trong RAM.
2. **Bảng hàm ảo (`vtable` / VF table):** Là một mảng tĩnh chỉ-đọc (thường nằm trong phân đoạn `.rdata` của file thực thi) chứa danh sách các con trỏ hàm theo thứ tự khai báo các hàm `virtual`. Mỗi lớp (`foo`, `fooa`, `foob`) có **một `vtable` riêng** dùng chung cho mọi đối tượng thuộc lớp đó. Nếu lớp con không ghi đè một hàm (như `barbaz()`), ô tương ứng trong `vtable` của lớp con vẫn trỏ về địa chỉ hàm của lớp cha (`foo::barbaz`).
3. **Truyền con trỏ `this` và gọi hàm gián tiếp:** Theo quy ước gọi `__thiscall` trên MSVC x86, địa chỉ của chính đối tượng (con trỏ `this`) được nạp vào thanh ghi `ECX` (hoặc `RCX` trên Windows x64). Khi thực thi `_testfoo->bar()`, CPU thực hiện 3 bước:
   - Nạp địa chỉ đối tượng vào `ECX` (`this = _testfoo`).
   - Đọc `vptr` tại `[ECX + 0x0]` để lấy địa chỉ đầu `vtable`.
   - Đọc con trỏ hàm tại khe tương ứng `[vtable + 0x0]` (`bar()` nằm ở chỉ số 0) và gọi gián tiếp (`CALL EAX`).
:::

#### Thể hiện Lớp và Bảng Hàm Ảo (Class Instances and Virtual Function Tables)

Để hiểu rõ mối quan hệ giữa các thể hiện lớp và bảng hàm ảo, hãy cùng kiểm tra một ảnh chụp kết xuất bộ nhớ của ba đối tượng được khai báo sau đây:

```cpp
foo _foo = foo();
fooa _fooa = fooa();
foob _foob = foob();
```

Các đối tượng này thuộc những kiểu lớp đã định nghĩa trong Listing 4-5. Bạn có thể quan sát chúng trong bộ nhớ ở Hình 4-4.

![Hình 4-4: Kết xuất bộ nhớ OllyDbg của dữ liệu lớp và bảng hàm ảo](./assets/figures/fig-4-4.png)

Khung 1 (`❶`) cho thấy mỗi thể hiện lớp lưu giữ các biến thành viên của nó giống hệt như một `struct`, nhưng đặt trước chúng một giá trị `DWORD` trỏ tới bảng hàm ảo (VF table) của lớp đó. Khung 2 (`❷`) hiển thị các bảng hàm ảo tương ứng cho từng thể hiện trong ba lớp của chúng ta. Bảng đối chiếu Bộ nhớ – Mã nguồn trong Bảng 4-4 sẽ kết nối hai khung hình này với mã nguồn.

**Bảng 4-4: Bảng đối chiếu Bộ nhớ – Mã nguồn cho Listing 4-5 và Hình 4-4**

| Địa chỉ (Address) | Kích thước (Size) | Dữ liệu (Data) | Đối tượng (Object) |
| :--- | :--- | :--- | :--- |
| **Khung 1 (Pane 1)** | | | |
| `0x0018FF20` | 4 byte | `0x004022B0` | Điểm bắt đầu của `_foo` và con trỏ tới VF table của `foo` |
| `0x0018FF24` | 8 byte | `0xDEADBEEF` `0xBABABABA` | `_foo.myValue1` và `_foo.myValue2` |
| `0x0018FF2C` | 4 byte | `0x004022C0` | Điểm bắt đầu của `_fooa` và con trỏ tới VF table của `fooa` |
| `0x0018FF30` | 8 byte | `0xDEADBEEF` `0xBABABABA` | `_fooa.myValue1` và `_fooa.myValue2` |
| `0x0018FF38` | 4 byte | `0x004022D0` | Điểm bắt đầu của `_foob` và con trỏ tới VF table của `foob` |
| `0x0018FF3C` | 8 byte | `0xDEADBEEF` `0xBABABABA` | `_foob.myValue1` và `_foob.myValue2` |
| `{...}` | — | — | Dữ liệu không liên quan |
| **Khung 2 (Pane 2)** | | | |
| `0x004022B0` | 4 byte | `0x00401060` | Điểm bắt đầu VF table của `foo`; địa chỉ của `foo::bar` |
| `0x004022B4` | 4 byte | `0x00401080` | Địa chỉ của `foo::baz` |
| `0x004022B8` | 4 byte | `0x004010A0` | Địa chỉ của `foo::barbaz` |
| `0x004022BC` | 4 byte | `0x0040243C` | Dữ liệu không liên quan *(thực tế thường là con trỏ RTTI của VF table kế tiếp)* |
| `0x004022C0` | 4 byte | `0x004010D0` | Điểm bắt đầu VF table của `fooa`; địa chỉ của `fooa::bar` |
| `0x004022C4` | 4 byte | `0x004010F0` | Địa chỉ của `fooa::baz` |
| `0x004022C8` | 4 byte | `0x004010A0` | Địa chỉ của `foo::barbaz` |
| `0x004022CC` | 4 byte | `0x004023F0` | Dữ liệu không liên quan *(con trỏ RTTI của VF table kế tiếp)* |
| `0x004022D0` | 4 byte | `0x00401130` | Điểm bắt đầu VF table của `foob`; địa chỉ của `foob::bar` |
| `0x004022D4` | 4 byte | `0x00401150` | Địa chỉ của `foob::baz` |
| `0x004022D8` | 4 byte | `0x004010A0` | Địa chỉ của `foo::barbaz` |

Bảng đối chiếu này cho thấy cách các VF table của mã nguồn trong Listing 4-5 được bố trí trong bộ nhớ. Mỗi VF table được trình biên dịch tạo ra ngay khi biên dịch file nhị phân (binary), và các bảng này giữ nguyên không đổi suốt quá trình chạy. Để tiết kiệm bộ nhớ, mọi thể hiện (instance) của cùng một lớp đều trỏ về **chung một VF table**, đó là lý do vì sao các VF table không được nhúng trực tiếp (inline) vào bên trong từng đối tượng lớp.

Vì chúng ta có tới ba VF table khác nhau, có thể bạn sẽ thắc mắc làm sao một thể hiện lớp biết được mình phải dùng VF table nào. Trình biên dịch chèn một đoạn mã hợp ngữ tương tự như sau vào bên trong hàm tạo (constructor) của mỗi lớp có hàm ảo:

```asm
MOV DWORD PTR DS:[EAX], VFADDR
```

Lệnh này lấy địa chỉ tĩnh của một bảng hàm ảo (`VFADDR`) và ghi nó vào bộ nhớ tại vị trí thành viên đầu tiên của đối tượng lớp (với giả định `EAX` lúc đó đang giữ con trỏ `this` trỏ tới đầu đối tượng). Trong quá trình khởi tạo lớp con (ví dụ `fooa`), constructor của lớp cha `foo()` chạy trước và ghi `0x004022B0` vào `[this]`, sau đó thân constructor của `fooa()` chạy và ghi đè `0x004022C0` lên chính vị trí đó.

Bây giờ hãy quan sát các địa chỉ `0x004022B0`, `0x004022C0` và `0x004022D0` trong Bảng 4-4. Những địa chỉ này chứa điểm bắt đầu của các VF table cho `foo`, `fooa` và `foob`. Hãy chú ý rằng `foo::barbaz` (`0x004010A0`) xuất hiện trong cả ba VF table; đó là vì hàm này không bị lớp con nào ghi đè, nghĩa là các thể hiện của mỗi lớp con sẽ gọi thẳng tới phần cài đặt gốc của lớp cha.

Hãy chú ý thêm rằng `foo::myStaticValue` hoàn toàn không xuất hiện trong bảng đối chiếu này. Vì giá trị này được khai báo là `static`, nó không thực sự cần tồn tại như một phần bộ nhớ của từng thể hiện lớp `foo`; nó chỉ được đặt bên trong định nghĩa lớp để tổ chức mã nguồn gọn gàng hơn. Trên thực tế, nó được trình biên dịch xử lý giống như một biến toàn cục và được lưu ở một vùng nhớ khác.

Chuyến tham quan bộ nhớ đến đây là kết thúc, nhưng sau này nếu bạn gặp khó khăn khi nhận diện một khối dữ liệu nào đó trong RAM, hãy quay lại phần này để tra cứu.

:::note Ghi chú từ tác giả: Bảng Hàm Ảo và Cheat Engine (VF Tables and Cheat Engine)
Bạn còn nhớ tùy chọn *First element of pointerstruct must point to module* (Phần tử đầu tiên của cấu trúc con trỏ phải trỏ vào một module) khi quét con trỏ trong Cheat Engine ở Hình 1-4 (trang 14) không? Bây giờ khi bạn đã đọc qua về bảng hàm ảo, kiến thức đó sẽ giúp bạn hiểu cơ chế hoạt động của tùy chọn này: nó khiến Cheat Engine bỏ qua toàn bộ các khối bộ nhớ heap mà phần tử đầu tiên (offset `0x0`) không phải là một con trỏ trỏ vào địa chỉ thuộc phân đoạn dữ liệu của một module hợp lệ (tức một VF table hợp lệ). Cách này giúp tăng tốc độ quét con trỏ lên rất nhiều, nhưng nó chỉ phát huy tác dụng nếu mọi bước trong chuỗi con trỏ (pointer path) đều trỏ tới một thể hiện của lớp có hàm ảo.
:::

:::modern2026 Phân tích Khách quan & Cập nhật 2026: Nền tảng Biểu diễn Bộ nhớ C++ vẫn Nguyên vẹn | status=valid
Toàn bộ các nguyên lý cốt lõi được trình bày trong phần này — từ thứ tự byte **Little-Endian** trên x86/x64, cấu trúc số thực **IEEE 754**, quy tắc giữ nguyên thứ tự khai báo và chèn **alignment/padding** trong `struct`, mô hình chia sẻ vùng nhớ của `union`, cho đến bố cục **`vptr` tại offset `0x00` trỏ tới `vtable` dùng chung trong `.rdata`** của lớp đa hình C++ — vẫn **còn nguyên giá trị 100% ở năm 2026** trên hệ sinh thái Windows cũng như các trình biên dịch hiện đại (MSVC v143/v144, Clang/LLVM, GCC). Các công cụ phân tích hiện đại như **x64dbg**, **Cheat Engine 7.5+**, **IDA Pro / Ghidra** và **ReClass.NET** đều tiếp tục dựa trực tiếp vào chính những quy luật bộ nhớ này để tái dựng lại `struct` và `class` từ tiến trình đang chạy.
:::

:::modern2026 Phân tích Khách quan & Cập nhật 2026: Chuyển dịch x86 → x64, Chuỗi UTF-8 và Bảo vệ VTable (CFG / XFG) | status=evolved
So với thời điểm cuốn sách ra mắt (tập trung vào Windows x86 32-bit với Visual Studio 2010 và OllyDbg), môi trường game và phần mềm bản địa năm 2026 có ba thay đổi kỹ thuật quan trọng cần lưu ý khi áp dụng kiến thức từ code xuống bộ nhớ:
1. **Chuyển dịch 32-bit sang 64-bit (x64):** Gần như toàn bộ game PC hiện đại đã chuyển sang kiến trúc **x64**. Kích thước mọi con trỏ (`char*`, `wchar_t*`, con trỏ đối tượng, **`vptr`** và từng phần tử bên trong **`vtable`**) tăng gấp đôi từ **4 byte lên 8 byte** (`QWORD`). Đồng thời, mức căn chỉnh mặc định của trình biên dịch MSVC trên x64 hướng tới **8-byte** (và 16-byte cho vector SIMD), làm kích thước tổng và các offset của `struct`/`class` lớn hơn đáng kể so với ví dụ 32-bit trong chương (chẳng hạn lớp `foo` trong Listing 4-5 sẽ có `vptr` 8 byte ở `0x00`, theo sau là `myValue1` ở `0x08`, `myValue2` ở `0x0C`, tổng kích thước 16 byte).
2. **Sự phổ biến của UTF-8 bên cạnh UTF-16LE:** Trên Windows API tầng thấp, kiểu `wchar_t` (`UTF-16LE`, 2 byte/ký tự) vẫn là chuẩn mặc định. Tuy nhiên, ở tầng engine game và ứng dụng đa nền tảng năm 2026 (như Unreal Engine, Unity/IL2CPP, hay các chuẩn C++20 `char8_t` / `u8"..."`), **UTF-8** (mã hóa độ dài biến đổi 1–4 byte/ký tự) được dùng rộng rãi song song với UTF-16LE để tối ưu bộ nhớ và đồng bộ dữ liệu mạng.
3. **Cơ chế bảo vệ VTable trên MSVC hiện đại (CFG & VTable Guard / XFG):** Trước đây kỹ thuật tấn công/hooking thường ghi đè `vptr` hoặc sửa trực tiếp ô địa chỉ trong `vtable` để điều hướng luồng thực thi. Trên MSVC và Windows hiện đại (Windows 10/11), các binary thương mại thường bật **Control Flow Guard (CFG)** (`/guard:cf`) — chèn kiểm tra qua bitmap hợp lệ trước mọi lệnh nhảy/gọi gián tiếp qua `vtable` — và nâng cấp lên **eXtended Flow Guard (XFG)** hoặc cơ chế **VTable Guard / CFI (Control Flow Integrity)** để xác thực cả chữ ký kiểu (type hash) của hàm đích, khiến việc thay thế tùy tiện con trỏ hàm ảo trở nên khó khăn hơn nhiều nếu không xử lý đúng cơ chế kiểm tra luồng điều khiển.
:::

## Khóa học Cấp tốc về Hợp ngữ x86 (x86 Assembly Crash Course)

Khi mã nguồn của một chương trình được biên dịch thành tệp nhị phân (*binary*), nó sẽ bị lược bỏ toàn bộ các thành phần dư thừa và được dịch thành **mã máy** (*machine code*). Đoạn mã máy này — vốn chỉ bao gồm các byte (những byte lệnh được gọi là *opcode*, bên cạnh đó còn có các byte biểu diễn *toán hạng* — *operand*) — được đưa thẳng vào bộ xử lý và chỉ thị chính xác cách CPU phải vận hành. Những bit `1` và `0` ấy đóng mở hàng triệu bóng bán dẫn để điều khiển quá trình tính toán, nhưng lại cực kỳ khó đọc hiểu đối với con người. Để giúp việc giao tiếp với máy tính trở nên dễ dàng hơn phần nào, các kỹ sư làm việc ở tầng thấp sử dụng **hợp ngữ** (*assembly language*) — một dạng ký hiệu viết tắt biểu diễn các opcode máy thô bằng những tên gọi rút gọn (được gọi là *mnemonic* — từ gợi nhớ) cùng một cú pháp tối giản.

Kiến thức về hợp ngữ rất quan trọng đối với người nghiên cứu bảo mật và hack game (*game hacker*), bởi nhiều kỹ thuật can thiệp mạnh mẽ nhất chỉ có thể thực hiện được bằng cách thao tác trực tiếp lên mã hợp ngữ của trò chơi, thông qua các phương pháp như **NOPing** (vô hiệu hóa lệnh bằng `NOP`) hay **hooking** (chiếm luồng thực thi). Trong phần này, bạn sẽ nắm được những kiến thức nền tảng về hợp ngữ **x86** — một nhánh hợp ngữ đặc thù dùng để giao tiếp với các bộ xử lý 32-bit. Hợp ngữ vốn rất đồ sộ, nên để giữ nội dung cô đọng, phần này chỉ tập trung vào tập hợp nhỏ các khái niệm hợp ngữ hữu ích nhất cho việc phân tích và hack game.[^1]

[^1]: Cuốn *The Art of Assembly Language*, ấn bản lần thứ 2 của Randall Hyde (NXB No Starch Press, 2010) là một tài liệu tuyệt vời có thể dạy bạn mọi thứ cần biết về hợp ngữ.

:::note Ghi chú từ tác giả
Xuyên suốt phần này, nhiều đoạn mã hợp ngữ ngắn sẽ có các dòng chú thích bắt đầu bằng dấu chấm phẩy (`;`) nhằm giải thích chi tiết hơn chức năng của từng lệnh.
:::

### Cú pháp Lệnh (Command Syntax)

Vì hợp ngữ được dùng để mô tả trực tiếp mã máy, cú pháp của nó khá đơn giản. Tuy nhiên, dù cú pháp này giúp bạn rất dễ hiểu từng câu lệnh riêng lẻ (còn gọi là *operation* — thao tác), nó lại khiến việc đọc hiểu các khối mã phức tạp trở nên rất khó khăn. Ngay cả những thuật toán vốn cực kỳ dễ đọc trong mã nguồn bậc cao cũng trở nên rối rắm như bị làm mờ (*obfuscated*) khi viết bằng hợp ngữ. Ví dụ, đoạn mã giả (*pseudocode*) đơn giản sau đây:

```cpp
if (EBX > EAX)
    ECX = EDX
else
    ECX = 0
```

khi chuyển sang hợp ngữ x86 sẽ trông giống như **Listing 4-6**:

```nasm
    CMP EBX, EAX
    JG label1
    MOV ECX, 0
    JMP label2
label1:
    MOV ECX, EDX
label2:
```
*Listing 4-6: Một số câu lệnh hợp ngữ x86*

Do đó, cần rất nhiều thời gian thực hành mới có thể đọc hiểu trôi chảy ngay cả những hàm đơn giản nhất trong hợp ngữ. Tuy nhiên, việc hiểu từng câu lệnh riêng lẻ lại rất dễ, và đến cuối phần này, bạn sẽ biết cách phân tích chính xác những câu lệnh vừa thấy ở trên.

#### Chỉ thị lệnh (Instructions)

Thành phần đầu tiên của một câu lệnh hợp ngữ được gọi là **chỉ thị lệnh** (*instruction*). Nếu ví một câu lệnh hợp ngữ như một lệnh gõ trong terminal, thì *instruction* chính là tên chương trình cần chạy. Ở cấp độ mã máy, các chỉ thị lệnh thường nằm ở byte đầu tiên của một câu lệnh[^2]; ngoài ra cũng có một số lệnh dài 2 byte với byte đầu tiên là `0x0F`. Dù thế nào đi nữa, chỉ thị lệnh cho bộ xử lý biết chính xác nó phải làm gì. Trong **Listing 4-6**, `CMP`, `JG`, `MOV` và `JMP` đều là các chỉ thị lệnh.

[^2]: Mỗi câu lệnh x86 phải nằm gọn trong tối đa 15 byte. Phần lớn các lệnh chỉ dài từ 6 byte trở xuống.

#### Cú pháp Toán hạng (Operand Syntax)

Dù một số chỉ thị lệnh tự thân đã là một câu lệnh hoàn chỉnh, phần lớn các lệnh khác sẽ chưa đầy đủ nếu thiếu các **toán hạng** (*operand*), hay còn gọi là tham số của lệnh. Mọi câu lệnh trong **Listing 4-6** đều có ít nhất một toán hạng, chẳng hạn như `EBX`, `EAX` và `label1`.

Toán hạng trong hợp ngữ có ba dạng chính:

* **Giá trị tức thời (Immediate value):** Một hằng số nguyên được khai báo trực tiếp ngay trong câu lệnh (các giá trị hệ thập lục phân — *hexadecimal* — có chữ `h` ở cuối, ví dụ `10h` hoặc `BADF00Dh`).
* **Thanh ghi (Register):** Tên gọi trỏ tới một thanh ghi bên trong bộ xử lý.
* **Địa chỉ bộ nhớ / Độ lệch bộ nhớ (Memory offset):** Một biểu thức nằm trong cặp dấu ngoặc vuông `[...]`, đại diện cho vị trí ô nhớ chứa giá trị cần truy xuất. Biểu thức bên trong có thể là một giá trị tức thời hoặc một thanh ghi; ngoài ra cũng có thể là tổng hoặc hiệu giữa một thanh ghi và một giá trị tức thời (ví dụ `[REG+Ah]` hoặc `[REG-10h]`).

Mỗi câu lệnh trong hợp ngữ x86 có thể nhận từ 0 đến 3 toán hạng, và dấu phẩy được dùng để ngăn cách nhiều toán hạng. Trong đa số trường hợp, các lệnh cần hai toán hạng sẽ có một **toán hạng nguồn** (*source operand*) và một **toán hạng đích** (*destination operand*). Thứ tự xuất hiện của chúng phụ thuộc vào quy ước cú pháp hợp ngữ được sử dụng. Ví dụ, **Listing 4-7** trình bày một nhóm câu lệnh viết theo **cú pháp Intel** (*Intel syntax*), vốn là chuẩn mặc định trên Windows (và do đó cũng là chuẩn mà giới game hacker trên Windows sử dụng):

```nasm
    MOV R1, 1           ; gán R1 (thanh ghi) bằng 1 (giá trị tức thời)
(1) MOV R1, [BADF00Dh]  ; gán R1 bằng giá trị tại địa chỉ [BADF00Dh] (memory offset)
    MOV R1, [R2+10h]    ; gán R1 bằng giá trị tại địa chỉ [R2+10h] (memory offset)
    MOV R1, [R2-20h]    ; gán R1 bằng giá trị tại địa chỉ [R2-20h] (memory offset)
```
*Listing 4-7: Minh họa cú pháp Intel* *(Lưu ý: Trong bản in gốc của sách, dòng chú thích cuối ghi nhầm thành `[R2+20h]` dù toán hạng là `[R2-20h]`.)*

Trong cú pháp Intel, **toán hạng đích đứng trước, theo sau là toán hạng nguồn**; vì vậy tại vị trí `(1)`, `R1` là đích còn `[BADF00Dh]` là nguồn. Trái lại, các trình biên dịch như GCC (cũng có thể được dùng để viết bot trên Windows) thường dùng một cú pháp khác gọi là **cú pháp AT&T** (hay cú pháp UNIX). Cú pháp này thể hiện mọi thứ hơi khác một chút, như bạn thấy trong ví dụ dưới đây:

```asm
MOV $1, %R1          ; gán R1 (thanh ghi) bằng 1 (giá trị tức thời)
MOV 0xBADF00D, %R1   ; gán R1 bằng giá trị tại 0xBADF00D (memory offset)
MOV 0x10(%R2), %R1   ; gán R1 bằng giá trị tại 0x10(%R2) (memory offset)
MOV -0x20(%R2), %R1  ; gán R1 bằng giá trị tại -0x20(%R2) (memory offset)
```

Đoạn mã trên chính là phiên bản AT&T tương ứng của **Listing 4-7**. Cú pháp AT&T không chỉ đảo ngược thứ tự toán hạng (nguồn trước, đích sau) mà còn bắt buộc thêm tiền tố cho toán hạng (`$` cho hằng số, `%` cho thanh ghi) và dùng định dạng khác cho biểu thức truy xuất bộ nhớ.

#### Các Câu lệnh Hợp ngữ (Assembly Commands)

Một khi đã nắm được chỉ thị lệnh và cách viết toán hạng, bạn có thể bắt đầu đọc và viết các câu lệnh hoàn chỉnh. Đoạn mã sau minh họa một hàm hợp ngữ gồm vài lệnh rất cơ bản, về bản chất là một hàm "không làm gì cả" (trả về `0`):

```nasm
PUSH EBP      ; đẩy giá trị EBP (thanh ghi) lên ngăn xếp (stack)
MOV EBP, ESP  ; gán EBP bằng giá trị của ESP (thanh ghi trỏ đỉnh stack)
PUSH -1       ; đẩy -1 (giá trị tức thời) lên stack
ADD ESP, 4    ; hoàn tác lệnh 'PUSH -1' để đưa ESP về vị trí cũ (lệnh PUSH
              ; trừ 4 khỏi ESP vì stack phát triển về phía địa chỉ thấp)
MOV ESP, EBP  ; gán ESP bằng giá trị của EBP (thực chất chúng đã bằng nhau
              ; vì ta vừa khôi phục ESP về đúng chỗ cũ)
POP EBP       ; lấy giá trị trên đỉnh stack gán lại cho EBP (đây chính là giá trị
              ; ban đầu của EBP đã được lưu bởi lệnh PUSH EBP)
XOR EAX, EAX  ; thực hiện phép XOR giữa EAX với chính nó (tác dụng tương đương
              ; 'MOV EAX, 0' nhưng thực thi nhanh hơn và tốn ít byte opcode hơn)
RETN          ; thoát khỏi hàm với giá trị trả về là 0 (EAX thường giữ
              ; giá trị trả về của hàm)
```

Hai dòng đầu tiên (`PUSH` và `MOV`) thiết lập một **khung ngăn xếp** (*stack frame*). Dòng tiếp theo đẩy `-1` lên stack, rồi ngay sau đó thao tác này được hoàn tác bằng lệnh `ADD ESP, 4` để đưa đỉnh stack về vị trí ban đầu. Tiếp theo, khung ngăn xếp được dỡ bỏ, giá trị trả về (nằm trong `EAX`) được đặt về `0` bằng lệnh `XOR`, và hàm kết thúc với `RETN`.

Bạn sẽ tìm hiểu sâu hơn về stack frame và lời gọi hàm trong các mục **"Ngăn xếp Gọi hàm (The Call Stack)"** và **"Lời gọi Hàm (Function Calls)"** ngay sau đây. Trước mắt, hãy chú ý đến những tên gọi đặc biệt xuất hiện dày đặc làm toán hạng trong đoạn mã trên — cụ thể là `EBP`, `ESP` và `EAX`. Những thực thể này (cùng nhiều cái tên khác) được gọi là **thanh ghi bộ xử lý** (*processor registers*), và việc nắm vững chúng là chìa khóa để hiểu cách vận hành của stack, lời gọi hàm cũng như mọi khía cạnh tầng thấp khác của mã hợp ngữ.

### Các Thanh ghi Bộ xử lý (Processor Registers)

Khác với ngôn ngữ lập trình bậc cao, hợp ngữ không có khái niệm tên biến do người dùng tự đặt; thay vào đó, nó truy xuất dữ liệu bằng cách tham chiếu địa chỉ bộ nhớ. Tuy nhiên, trong quá trình tính toán cường độ cao, việc bắt CPU liên tục đọc/ghi dữ liệu ra RAM sẽ gây ra chi phí hiệu năng (*overhead*) rất lớn. Để giảm thiểu gánh nặng này, bộ xử lý x86 cung cấp một tập hợp nhỏ các "biến tạm tốc độ cực cao" gọi là **thanh ghi bộ xử lý** (*processor registers*), thực chất là các vùng lưu trữ nhỏ nằm ngay bên trong lõi CPU. Vì việc truy cập thanh ghi tiêu tốn chi phí thấp hơn RAM gấp nhiều lần, hợp ngữ dùng chúng để lưu trạng thái nội bộ, truyền dữ liệu tạm thời và giữ các biến ngữ cảnh nhạy cảm về tốc độ.

#### Thanh ghi Đa dụng (General Registers)

Khi mã hợp ngữ cần lưu trữ hoặc tính toán trên dữ liệu tùy ý, nó sử dụng một nhóm thanh ghi gọi là **thanh ghi đa dụng** (*general registers* / *general-purpose registers*). Các thanh ghi này chuyên dùng để lưu dữ liệu cục bộ của tiến trình, chẳng hạn như các biến cục bộ của hàm. Mỗi thanh ghi đa dụng có kích thước 32 bit, nên có thể xem như một biến kiểu `DWORD`. Ngoài tính đa dụng, mỗi thanh ghi còn được tối ưu cho một vai trò lịch sử riêng:

* **`EAX` — Thanh ghi tích lũy (Accumulator):** Được tối ưu cho các phép toán số học. Một số phép toán đặc biệt như nhân (`MUL`/`IMUL`) và chia (`DIV`/`IDIV`) mặc định gắn liền với `EAX`.
* **`EBX` — Thanh ghi cơ sở (Base register):** Thường được dùng tự do làm nơi lưu trữ bổ sung. Trước đây, phiên bản 16-bit tiền nhiệm của nó là `BX` từng là thanh ghi duy nhất dùng để tham chiếu địa chỉ bộ nhớ, nên `EBX` mang vai trò con trỏ tới RAM. Tuy nhiên, trong hợp ngữ x86 hiện đại, mọi thanh ghi đều có thể tham chiếu địa chỉ bộ nhớ, khiến `EBX` không còn bị bó hẹp vào một mục đích duy nhất.
* **`ECX` — Thanh ghi đếm (Counter):** Được tối ưu để làm biến đếm (thường đặt tên là `i` trong mã bậc cao) trong các vòng lặp.
* **`EDX` — Thanh ghi dữ liệu (Data register):** Được tối ưu để đóng vai trò trợ thủ cho `EAX`. Chẳng hạn, trong các phép tính 64-bit trên kiến trúc 32-bit, `EAX` giữ 32 bit thấp (bit 0–31) còn `EDX` giữ 32 bit cao (bit 32–63).

Các thanh ghi này còn có các **thanh ghi con** (*subregisters*) kích thước 8-bit và 16-bit cho phép bạn truy cập từng phần dữ liệu bên trong. Hãy hình dung mỗi thanh ghi đa dụng như một cấu trúc `union` trong C/C++, trong đó tên thanh ghi 32-bit đại diện cho toàn bộ vùng nhớ, còn các thanh ghi con là các thành viên thay thế để đọc/ghi vào những phần nhỏ hơn. Đoạn mã C minh họa dưới đây mô tả cấu trúc `union` này đối với `EAX`:

```cpp
union {
    DWORD EAX;
    WORD AX;
    struct {
        BYTE L;
        BYTE H;
    } A;
} EAX;
```

Trong ví dụ này, `AX` cho phép truy cập 16 bit thấp (`WORD` thấp) của `EAX`, trong khi `AL` truy cập byte thấp (`BYTE` thấp) của `AX` và `AH` truy cập byte cao (`BYTE` cao) của `AX`. Cả bốn thanh ghi đa dụng đều tuân theo cấu trúc phân chia giống hệt nhau, như được minh họa trong **Hình 4-5**.

![Hình 4-5: Các thanh ghi và thanh ghi con trong x86](./assets/figures/fig-4-5.png)

Các thanh ghi `EAX`, `EBX`, `ECX` và `EDX` dĩ nhiên cũng có 16 bit cao (*high word*), nhưng trình biên dịch hầu như không bao giờ truy cập trực tiếp phần đó riêng lẻ, bởi khi chỉ cần lưu trữ 16 bit (`WORD`), nó có thể dùng thẳng thanh ghi con 16 bit thấp (`AX`, `BX`, `CX`, `DX`).

#### Thanh ghi Chỉ mục (Index Registers)

Hợp ngữ x86 còn có bốn **thanh ghi chỉ mục** (*index registers*), dùng để truy cập luồng dữ liệu, tham chiếu ngăn xếp gọi hàm và theo dõi thông tin cục bộ. Tương tự thanh ghi đa dụng, các thanh ghi chỉ mục đều có kích thước 32 bit, nhưng vai trò của chúng được quy định chặt chẽ hơn:

* **`EDI` — Chỉ mục đích (Destination index):** Dùng để đánh dấu địa chỉ vùng nhớ đích trong các thao tác ghi dữ liệu (như sao chép chuỗi/bộ nhớ). Nếu đoạn mã không có thao tác ghi khối nhớ, trình biên dịch có thể trưng dụng `EDI` làm biến lưu trữ tùy ý.
* **`ESI` — Chỉ mục nguồn (Source index):** Dùng để đánh dấu địa chỉ vùng nhớ nguồn trong các thao tác đọc dữ liệu; cũng có thể dùng tự do khi không xử lý luồng dữ liệu.
* **`ESP` — Con trỏ ngăn xếp (Stack pointer):** Luôn trỏ tới **đỉnh của ngăn xếp gọi hàm** (*top of the call stack*). Mọi thao tác trên stack đều trực tiếp làm thay đổi thanh ghi này. Bạn chỉ được dùng `ESP` cho mục đích quản lý stack, và nó luôn phải trỏ đúng vào đỉnh stack hiện tại.
* **`EBP` — Con trỏ đáy khung ngăn xếp (Stack base pointer):** Đánh dấu đáy của khung ngăn xếp hiện tại (*stack frame*). Các hàm sử dụng `EBP` làm mốc cố định để tham chiếu tới tham số truyền vào và biến cục bộ. Một số chương trình có thể được biên dịch với tùy chọn lược bỏ hành vi này (*Frame Pointer Omission*), khi đó `EBP` được giải phóng để dùng như thanh ghi đa dụng.

Giống với thanh ghi đa dụng, mỗi thanh ghi chỉ mục cũng có phiên bản 16-bit tương ứng là `DI`, `SI`, `SP` và `BP`. Tuy nhiên, **thanh ghi chỉ mục không có thanh ghi con 8-bit**.

#### Thanh ghi Con trỏ Thực thi (The Execution Index Register — EIP)

Thanh ghi **Con trỏ Thực thi** (thường gọi là **Instruction Pointer**, ký hiệu là `EIP`) có một nhiệm vụ tối quan trọng và cực kỳ rạch ròi: **nó trỏ tới địa chỉ của câu lệnh mà bộ xử lý sắp thực thi tiếp theo**. Bởi vì `EIP` trực tiếp điều khiển luồng chạy của chương trình, nó được CPU tự động tăng lên sau mỗi lệnh và **bị cấm truy cập/ghi trực tiếp** bằng các lệnh gán thông thường (như `MOV EIP, ...`). Để thay đổi `EIP`, mã hợp ngữ phải tác động gián tiếp thông qua các lệnh chuyển luồng như `CALL`, `JMP` và `RETN`.

:::note Tại sao một số thanh ghi x86 lại có thanh ghi con?
Có một lý do lịch sử giải thích vì sao cả thanh ghi đa dụng lẫn thanh ghi chỉ mục đều mang theo các phiên bản 16-bit. Kiến trúc x86 được mở rộng từ kiến trúc 16-bit tiền nhiệm (8086), nâng cấp các thanh ghi `AX`, `BX`, `CX`, `DX`, `DI`, `SI`, `SP` và `BP` lên 32 bit. Các phiên bản mở rộng giữ nguyên tên gốc nhưng thêm tiền tố `E` (viết tắt của *Extended* — mở rộng). Các thanh ghi con 16-bit được giữ lại để bảo đảm khả năng tương thích ngược (*backward compatibility*). Điều này cũng lý giải vì sao nhóm thanh ghi chỉ mục không có dạng 8-bit: bản chất chúng được sinh ra để lưu *offset* địa chỉ bộ nhớ, và trong thực tế chẳng có nhu cầu nào cần đọc riêng lẻ từng byte của một địa chỉ bộ nhớ cả.
:::

#### Thanh ghi Cờ `EFLAGS` (The EFLAGS Register)

Khác với ngôn ngữ bậc cao, hợp ngữ không có các toán tử so sánh nhị phân kiểu `==`, `>` hay `<`. Thay vào đó, nó dùng lệnh `CMP` (hoặc `TEST`) để so sánh hai giá trị, ghi kết quả trạng thái vào thanh ghi **`EFLAGS`**, rồi sau đó rẽ nhánh luồng thực thi bằng các lệnh nhảy có điều kiện dựa trên giá trị các bit cờ trong `EFLAGS`.

Dù các lệnh so sánh ở chế độ người dùng (*user-mode*) sử dụng `EFLAGS`, chúng chỉ quan tâm tới các bit trạng thái (*status bits*) ở vị trí `0, 2, 4, 6, 7` và `11`. Các bit `8–10` đóng vai trò cờ điều khiển (*control flags*), các bit `12–14` và `16–21` là cờ hệ thống (*system flags*), còn các bit khác được dành riêng cho bộ xử lý. **Bảng 4-5** liệt kê vị trí, loại, tên gọi và ý nghĩa của từng bit trong `EFLAGS`.

| Bit | Loại | Tên cờ | Mô tả |
| :--- | :--- | :--- | :--- |
| `0` | Status | **Carry** (`CF`) | Được bật lên `1` nếu có nhớ (*carry*) hoặc mượn (*borrow*) phát sinh ở bit có trọng số cao nhất (MSB) trong phép toán trước đó. |
| `2` | Status | **Parity** (`PF`) | Được bật lên `1` nếu byte thấp nhất của kết quả phép toán trước đó có tổng số bit `1` là số chẵn. |
| `4` | Status | **Adjust** (`AF`) | Tương tự cờ Carry, nhưng chỉ xét trên 4 bit thấp nhất (*nibble* thấp, phục vụ số học BCD). |
| `6` | Status | **Zero** (`ZF`) | Được bật lên `1` nếu kết quả của phép toán trước đó bằng `0`. |
| `7` | Status | **Sign** (`SF`) | Được bật lên `1` nếu kết quả của phép toán trước đó có bit dấu (MSB) bằng `1` (tức số âm theo biểu diễn có dấu). |
| `8` | Control | **Trap** (`TF`) | Khi được bật, bộ xử lý phát sinh ngắt (*single-step interrupt*) gửi tới nhân hệ điều hành sau mỗi lệnh thực thi (nền tảng cho debug từng bước). |
| `9` | Control | **Interrupt** (`IF`) | Khi bằng `0`, hệ thống bỏ qua các ngắt phần cứng có thể che được (*maskable interrupts*). |
| `10` | Control | **Direction** (`DF`) | Khi bằng `1`, `ESI` và `EDI` tự động giảm trong các lệnh thao tác chuỗi; khi bằng `0`, chúng tự động tăng. |
| `11` | Status | **Overflow** (`OF`) | Được bật lên `1` khi kết quả bị tràn số có dấu (*signed overflow*), ví dụ cộng hai số dương nhưng kết quả lại cho ra số âm. |

*Bảng 4-5: Các bit của thanh ghi EFLAGS*

Thanh ghi `EFLAGS` còn chứa thêm các bit hệ thống và bit dự trữ khác, nhưng chúng không liên quan đến hợp ngữ ở *user-mode* hay kỹ thuật game hacking nên đã được lược bỏ khỏi bảng trên. Hãy luôn để mắt tới `EFLAGS` khi bạn đang debug mã game để suy luận logic của nó. Ví dụ, nếu bạn đặt breakpoint tại một lệnh `JE` (*Jump if Equal* — nhảy nếu bằng), bạn có thể kiểm tra ngay bit cờ tương ứng trong `EFLAGS` để biết cú nhảy có được thực hiện hay không. *(Lưu ý kỹ thuật: Trong bản gốc tiếng Anh tác giả ghi nhầm là kiểm tra bit 0 của `EFLAGS`; thực tế lệnh `JE`/`JZ` kiểm tra **bit số 6 — Zero Flag (`ZF`)**, còn bit 0 là Carry Flag (`CF`).)*

#### Thanh ghi Đoạn (Segment Registers)

Cuối cùng, hợp ngữ x86 có một nhóm thanh ghi 16-bit gọi là **thanh ghi đoạn** (*segment registers*). Khác với các thanh ghi khác dùng để *lưu trữ* dữ liệu, thanh ghi đoạn được dùng để *định vị* dữ liệu. Về mặt lý thuyết, chúng trỏ tới các phân đoạn bộ nhớ tách biệt, cho phép lưu trữ những loại dữ liệu khác nhau trong các vùng nhớ hoàn toàn cô lập, còn việc triển khai phân đoạn cụ thể ra sao là do hệ điều hành quyết định. Dưới đây là các thanh ghi đoạn trong x86 và mục đích thiết kế ban đầu của chúng:

* **`CS` — Code Segment (Đoạn mã):** Trỏ tới vùng nhớ chứa mã lệnh thực thi của ứng dụng.
* **`DS` — Data Segment (Đoạn dữ liệu):** Trỏ tới vùng nhớ chứa dữ liệu của ứng dụng.
* **`ES`, `FS` và `GS` — Extra Segments (Đoạn phụ):** Trỏ tới các vùng nhớ đặc biệt do hệ điều hành quản lý riêng.
* **`SS` — Stack Segment (Đoạn ngăn xếp):** Trỏ tới vùng nhớ đóng vai trò ngăn xếp gọi hàm chuyên biệt.

Trong mã hợp ngữ, thanh ghi đoạn được viết dưới dạng tiền tố đứng trước toán hạng địa chỉ bộ nhớ. Khi không chỉ định rõ thanh ghi đoạn, `DS` được dùng làm mặc định. Điều này có nghĩa là lệnh `PUSH [EBP]` thực chất tương đương với `PUSH DS:[EBP]` (hoặc `SS` khi ngữ cảnh dùng `EBP`/`ESP` trên stack, nhưng xét về tiền tố tường minh thì `DS` là mặc định cho các thanh ghi tổng quát). Ngược lại, lệnh `PUSH FS:[EBP]` lại hoàn toàn khác: nó đọc bộ nhớ từ phân đoạn `FS` chứ không phải `DS`.

Nếu quan sát kỹ cách Windows 32-bit triển khai cơ chế phân đoạn bộ nhớ, bạn sẽ nhận ra các thanh ghi đoạn này không hề được sử dụng đúng như thiết kế lý thuyết ban đầu. Để chứng minh, bạn có thể chạy các lệnh kiểm tra sau trên plug-in dòng lệnh của **OllyDbg** khi đang gắn (*attach*) vào một tiến trình đang tạm dừng:

```text
? CALC (DS==SS && SS==GS && GS==ES)
? 1
? CALC DS-CS
? 8
? CALC FS-DS
; trả về giá trị khác 0 (và thay đổi giữa các luồng/thread khác nhau)
```

Kết quả trên hé lộ ba sự thật quan trọng:
1. Windows thực chất chỉ dùng ba phân đoạn: `FS`, `CS` và "tất cả phần còn lại" — thể hiện ở việc `DS`, `SS`, `GS` và `ES` đều có giá trị bằng nhau (trỏ chung về cùng một không gian địa chỉ nền).
2. Vì `DS`, `SS`, `GS` và `ES` bằng nhau, chúng có thể hoán đổi cho nhau khi trỏ tới cùng vùng nhớ tiến trình.
3. Vì giá trị `FS` thay đổi tùy theo từng *thread* (luồng thực thi), `FS` phụ thuộc vào luồng hiện hành. Trên Windows 32-bit, `FS` là thanh ghi đoạn cực kỳ thú vị vì nó trỏ thẳng tới cấu trúc dữ liệu riêng của từng luồng (**TEB** — *Thread Environment Block*). Trong mục **"Vượt qua ASLR trong thực tế (Bypassing ASLR in Production)"** ở Chương 6, chúng ta sẽ khám phá cách khai thác dữ liệu từ `FS` để vượt qua cơ chế bảo vệ ASLR — kỹ năng thiết yếu đối với hầu hết mọi bot game.

Thực tế, trong mã hợp ngữ Windows do trình biên dịch tạo ra, bạn hầu như chỉ bắt gặp ba thanh ghi đoạn: `DS`, `FS` và `SS`. Thú vị hơn nữa, dù `CS` có giá trị *selector* lệch đi một khoảng cố định so với `DS` (`DS - CS = 8`), địa chỉ nền (*base address*) của chúng vẫn trỏ về `0x00000000`, và `CS` gần như không có tác dụng đặc biệt nào trong mã *user-mode* thông thường. Do vậy, về mặt địa chỉ bộ nhớ thực tế, Windows chỉ dùng hai vùng tham chiếu: `FS` và phần còn lại. Windows hoàn toàn không dùng mô hình phân đoạn truyền thống mà áp dụng **mô hình bộ nhớ phẳng** (*flat memory model*), khiến các thanh ghi đoạn gần như mất đi vai trò phân tách vùng nhớ như thời 16-bit.

Tóm lại, khi làm việc với hợp ngữ x86 trên Windows, bạn chỉ cần ghi nhớ ba điều về thanh ghi đoạn:
1. `DS`, `SS`, `GS` và `ES` đều trỏ về cùng một không gian phẳng, nhưng để mã rõ nghĩa thì quy ước dùng `DS` khi truy cập dữ liệu và `SS` khi truy cập stack.
2. Bạn có thể yên tâm bỏ qua `CS` khi phân tích user-mode.
3. `FS` là thanh ghi đoạn duy nhất có mục đích đặc biệt (trỏ tới cấu trúc dữ liệu nội bộ của thread/process), tạm thời hãy giữ nguyên nó cho đến khi học sâu hơn ở các chương sau.

:::modern2026 Từ Kiến trúc x86 (32-bit) sang x86-64 (64-bit) trong Game Hiện đại (2026) | status=evolved
Vào năm 2026, hầu hết mọi tựa game PC thương mại, anti-cheat kernel-mode và engine hiện đại (Unreal Engine 5, Unity IL2CPP, Frostbite, Source 2) đều đã chuyển hoàn toàn sang **x86-64 (AMD64 / x64)**. Dù tư duy nền tảng từ chương này vẫn giữ nguyên giá trị, người phân tích cần nắm 4 thay đổi cốt lõi trên kiến trúc 64-bit:

1. **Mở rộng & Bổ sung Thanh ghi Đa dụng:** Các thanh ghi 32-bit `EAX..EBP`, `ESP`, `EIP`, `EFLAGS` được mở rộng thành 64-bit với tiền tố **`R`**: `RAX`, `RBX`, `RCX`, `RDX`, `RSI`, `RDI`, `RBP`, `RSP`, `RIP` và `RFLAGS`. Đồng thời CPU bổ sung thêm **8 thanh ghi đa dụng mới** là **`R8` đến `R15`** (với các phần con `R8D`/`R8W`/`R8B`, v.v.), cùng sự mở rộng quyền truy cập 8-bit thấp (`SIL`, `DIL`, `BPL`, `SPL`) cho cả các thanh ghi chỉ mục.
2. **Quy tắc Zero-Extension ngầm định cực kỳ quan trọng:** Trên x64, khi một lệnh ghi vào thanh ghi con 32-bit (ví dụ `MOV EAX, 1` hoặc `XOR EAX, EAX`), **32 bit cao của `RAX` tự động bị xóa về `0`**, trong khi ghi vào 16-bit (`AX`) hay 8-bit (`AL`) lại giữ nguyên các bit cao. Đây là lý do trình biên dịch 64-bit vẫn viết `XOR EAX, EAX` để xóa sạch toàn bộ `RAX` (64-bit) nhằm tiết kiệm 1 byte tiền tố `REX`!
3. **Định địa chỉ tương đối theo con trỏ lệnh (`RIP-relative addressing`):** Trên x86 32-bit, lệnh thường mã hóa cứng địa chỉ tuyệt đối như `MOV EAX, [0xDEADBEEF]`. Trên x64, để hỗ trợ **ASLR** và nạp DLL ở bất kỳ vùng nhớ 64-bit nào (vốn vượt quá 4 GB), mã máy dùng `[RIP + offset_32bit]`, tính toán địa chỉ biến toàn cục/hàm dựa trên vị trí tương đối so với lệnh hiện tại. Khi *hooking* hoặc *di dời opcode* (*code relocation*) trên game 64-bit, bạn **bắt buộc** phải tính toán lại offset `RIP-relative` nếu sao chép lệnh sang vùng nhớ khác!
4. **Thay đổi thanh ghi đoạn luồng (`FS` → `GS`):** Trên Windows x64, thanh ghi trỏ tới **TEB** (*Thread Environment Block*) không còn là `FS` nữa mà chuyển sang **`GS`** (ví dụ `MOV RAX, GS:[60h]` để lấy địa chỉ **PEB** — *Process Environment Block*, thay cho `FS:[30h]` ở 32-bit).
:::

### Ngăn xếp Gọi hàm (The Call Stack)

Thanh ghi rất mạnh mẽ và nhanh, nhưng đáng tiếc là số lượng của chúng cực kỳ hạn chế. Để mã hợp ngữ có thể lưu trữ đầy đủ toàn bộ dữ liệu cục bộ, nó bắt buộc phải sử dụng thêm **ngăn xếp gọi hàm** (*call stack*). Ngăn xếp này dùng để lưu nhiều loại giá trị khác nhau, bao gồm tham số truyền vào hàm, địa chỉ trả về (*return address*) và một phần các biến cục bộ.

Việc hiểu tường tận mọi ngóc ngách của call stack sẽ cực kỳ hữu ích khi bạn dịch ngược (*reverse engineer*) một tựa game. Hơn thế nữa, bạn sẽ phải dựa rất nhiều vào kiến thức này khi bước sang kỹ thuật điều khiển luồng thực thi ở Chương 8.

#### Cấu trúc (Structure)

Bạn có thể hình dung call stack như một danh sách kiểu **FILO** (*First-In, Last-Out* — vào trước, ra sau) chứa các giá trị `DWORD` (4 byte trên x86 32-bit) mà mã hợp ngữ có thể trực tiếp truy xuất và thao tác. Tên gọi *stack* (ngăn xếp) bắt nguồn từ việc cấu trúc này giống hệt một chồng giấy: dữ liệu mới chỉ được đặt vào đỉnh chồng và dữ liệu lấy ra cũng chỉ rút từ đỉnh chồng. Dữ liệu được đẩy vào ngăn xếp thông qua lệnh `PUSH operand`, và được rút ra (đồng thời gán vào một thanh ghi) thông qua lệnh `POP register`. **Hình 4-6** minh họa quá trình này.

![Hình 4-6: Cấu trúc của ngăn xếp (stack)](./assets/figures/fig-4-6.png)

Trên hệ điều hành Windows, **ngăn xếp phát triển từ vùng địa chỉ bộ nhớ cao xuống vùng địa chỉ bộ nhớ thấp**. Nó chiếm một khối nhớ hữu hạn, chất chồng dần lên hướng `0x00000000` (đỉnh tuyệt đối — *absolute top*) tính từ một địa chỉ `n` nào đó (đáy tuyệt đối — *absolute bottom*). Điều này có nghĩa là **`ESP` (con trỏ trỏ tới đỉnh hiện tại của stack) sẽ GIẢM đi khi thêm phần tử (`PUSH`) và TĂNG lên khi lấy phần tử ra (`POP`)**.

#### Khung Ngăn xếp (The Stack Frame)

Khi một hàm hợp ngữ cần dùng stack để lưu trữ dữ liệu riêng, nó tham chiếu vùng nhớ đó bằng cách tạo ra một **khung ngăn xếp** (*stack frame*). Hàm thực hiện việc này bằng cách lưu giá trị `ESP` hiện tại vào `EBP`, sau đó trừ đi `n` byte từ `ESP` — về bản chất là mở ra một khoảng trống rộng `n` byte được đóng khung giữa hai thanh ghi `EBP` (đáy khung) và `ESP` (đỉnh khung). Để dễ hình dung hơn, hãy giả sử ngăn xếp trong **Hình 4-7** vừa được truyền cho một hàm cần `0x0C` byte (12 byte) không gian lưu trữ cục bộ.

![Hình 4-7: Ngăn xếp ví dụ ban đầu (đọc từ dưới lên trên)](./assets/figures/fig-4-7.png)

Trong ví dụ này, địa chỉ `0x0000` là đỉnh tuyệt đối của stack. Chúng ta có vùng nhớ chưa sử dụng trải dài từ `0x0000` đến `0xFF00 - 4`, và tại thời điểm hàm được gọi, `0xFF00` đang là đỉnh hiện tại của stack — thanh ghi `ESP` trỏ đúng vào địa chỉ này. Phần bộ nhớ stack nằm phía sau `0xFF00` (từ `0xFF04` đến `0xFFFF`) đang thuộc quyền sử dụng của các hàm gọi trước đó trong chuỗi gọi hàm (*call chain*). Khi hàm mới được gọi, việc đầu tiên nó làm là thực thi đoạn mã hợp ngữ sau để dựng lên một stack frame kích thước `0x0C` (12 theo hệ thập phân) byte:

```nasm
PUSH EBP      ; lưu lại đáy của stack frame thuộc hàm gọi trước đó
MOV EBP, ESP  ; đặt EBP làm đáy của stack frame hiện tại
              ; (nằm cao hơn đỉnh stack của hàm trước đúng 4 byte)
SUB ESP, 0x0C ; trừ 0x0C byte khỏi ESP, đẩy ESP tiến lên phía địa chỉ thấp
              ; để đánh dấu đỉnh mới của stack frame hiện tại
```

Sau khi đoạn mã này chạy xong, ngăn xếp sẽ có diện mạo như **Hình 4-8**. Khi stack đã ở trạng thái này, hàm mới có thể thoải mái làm việc với `0x0C` byte vùng nhớ cục bộ vừa được cấp phát.

![Hình 4-8: Ngăn xếp ví dụ sau khi thiết lập stack frame (đọc từ dưới lên trên)](./assets/figures/fig-4-8.png)

Lúc này, `0x0000` vẫn là đỉnh tuyệt đối của stack. Vùng nhớ trống chưa dùng giờ chỉ còn từ `0x0000` đến `0xFF00 - 20`. Ô nhớ tại `0xFF00 - 16` chứa 4 byte cuối cùng của vùng lưu trữ cục bộ (được tham chiếu bằng `[EBP-Ch]`); đây cũng chính là đỉnh của stack frame hiện tại nên `ESP` trỏ tại đây. Địa chỉ `0xFF00 - 12` chứa 4 byte giữa (tham chiếu bằng `[EBP-8h]`), và `0xFF00 - 8` chứa 4 byte đầu tiên của dữ liệu cục bộ (tham chiếu bằng `[EBP-4h]`). Thanh ghi `EBP` trỏ tới `0xFF00 - 4`, đóng vai trò đáy của stack frame hiện tại — chính tại ô nhớ này đang lưu giá trị `EBP` gốc của hàm gọi trước. Địa chỉ `0xFF00` là đỉnh của stack frame phía dưới (nơi `ESP` ban đầu trong **Hình 4-7** từng trỏ tới). Cuối cùng, bạn vẫn thấy nguyên vẹn vùng nhớ stack của các hàm đi trước trong chuỗi gọi từ `0xFF04` đến `0xFFFF`.

Khi stack đã sẵn sàng như vậy, hàm có thể tùy ý đọc ghi dữ liệu cục bộ của mình. Nếu hàm này tiếp tục gọi thêm một hàm khác, hàm mới lại tự dựng stack frame riêng theo đúng kỹ thuật trên (đúng nghĩa các "khung ngăn xếp" xếp chồng lên nhau). Tuy nhiên, một khi hàm dùng xong stack frame của nó, nó **bắt buộc phải khôi phục ngăn xếp về trạng thái trước đó**. Trong ví dụ của chúng ta, nghĩa là đưa stack quay trở lại hình dạng ở **Hình 4-7**. Khi hàm kết thúc công việc, nó dọn dẹp stack bằng hai lệnh sau:

```nasm
MOV ESP, EBP  ; phá bỏ stack frame hiện tại, đưa ESP về vị trí cao hơn
              ; giá trị gốc ban đầu 4 byte (tại 0xFF00 - 4)
POP EBP       ; khôi phục đáy stack frame cũ vốn được lưu bởi 'PUSH EBP',
              ; đồng thời cộng thêm 4 byte vào ESP để trả nó về đúng vị trí ban đầu
```

Tuy nhiên, nếu bạn muốn thay đổi **tham số** truyền vào một hàm trong game, đừng tìm chúng bên trong stack frame của chính hàm đó. Tham số của một hàm thực chất nằm trong stack frame của hàm đã gọi nó (*caller*), và chúng được tham chiếu thông qua `[EBP+8h]`, `[EBP+Ch]`... Lý do chúng bắt đầu từ `[EBP+8h]` là vì `[EBP+4h]` đang lưu **địa chỉ trả về** (*return address*) của hàm, còn `[EBP]` lưu `EBP` cũ. (Mục **"Lời gọi Hàm"** ở phần cuối chương sẽ giải thích kỹ hơn cơ chế này.)

:::note Ghi chú từ tác giả
Mã chương trình có thể được biên dịch với tùy chọn vô hiệu hóa stack frame (*Frame Pointer Omission — FPO*). Khi gặp trường hợp này, bạn sẽ thấy các hàm không mở đầu bằng `PUSH EBP` mà tham chiếu mọi biến cục bộ và tham số tương đối trực tiếp theo `ESP`. Dù vậy, trong mã game đã biên dịch thông thường, đa số hàm vẫn bật stack frame.
:::

:::concept Giải nghĩa Kỹ thuật: Vòng đời Stack Frame (`Prologue` & `Epilogue`)
Trong hợp ngữ x86, cặp thao tác dựng và dỡ bỏ khung ngăn xếp được gọi là **Function Prologue** (khúc dạo đầu) và **Function Epilogue** (khúc kết thúc). Nắm vững bản đồ bộ nhớ quanh `EBP` giúp bạn đọc ngược ngay lập tức vai trò của mọi toán hạng khi dịch ngược trong x64dbg hay IDA Pro:

1. **Prologue (Thiết lập):**
   ```nasm
   PUSH EBP        ; [EBP] = Saved EBP của caller
   MOV  EBP, ESP   ; Neo mốc EBP cố định suốt thời gian hàm chạy
   SUB  ESP, N     ; Cấp phát N byte cho biến cục bộ
   ```
   Nhờ `EBP` đứng yên trong khi `ESP` có thể lên xuống liên tục (khi `PUSH` tham số cho hàm con), mọi địa chỉ đều bất biến:
   * **`[EBP - offset]` (offset âm):** Biến cục bộ của hàm hiện tại (ví dụ `[EBP-4h]`, `[EBP-8h]`).
   * **`[EBP + 0h]`:** Giá trị `EBP` cũ của hàm gọi (*Saved Frame Pointer*).
   * **`[EBP + 4h]`:** Địa chỉ trả về (*Return Address*) — nơi `RET` sẽ nhảy về.
   * **`[EBP + 8h]`, `[EBP + Ch]`... (offset dương $\ge 8$):** Các tham số được truyền vào từ hàm gọi (`arg1`, `arg2`...).

2. **Epilogue (Thu dọn):**
   ```nasm
   MOV ESP, EBP    ; Giải phóng toàn bộ biến cục bộ trong 1 nốt nhạc
   POP EBP         ; Khôi phục EBP của caller
   RET             ; Pop Return Address vào EIP để quay về caller
   ```
   Trình biên dịch thường rút gọn cặp `MOV ESP, EBP` + `POP EBP` thành duy nhất một lệnh **`LEAVE`** (opcode `0xC9`). Khi viết shellcode hoặc *inline hook*, nếu bạn làm lệch `ESP` dù chỉ 4 byte trước khi chạy `RET`, CPU sẽ nhảy vào một địa chỉ rác thay vì Return Address và khiến game văng ngay lập tức (*crash*).
:::

Bây giờ bạn đã nắm được nền tảng của mã hợp ngữ; hãy cùng đi sâu vào từng nhóm lệnh cụ thể cực kỳ hữu dụng khi hack game.

---

### Các Lệnh x86 Quan trọng cho Game Hacking (Important x86 Instructions for Game Hacking)

Mặc dù tập lệnh hợp ngữ có hàng trăm chỉ thị khác nhau, phần lớn các game hacker dày dạn kinh nghiệm chỉ cần thông thạo một tập con nhỏ trong số đó — những lệnh được trình bày chi tiết dưới đây. Nhóm lệnh này bao quát toàn bộ các thao tác chỉnh sửa dữ liệu, tính toán, so sánh giá trị, rẽ nhánh và gọi hàm trong mã game.

#### Chỉnh sửa Dữ liệu (Data Modification)

Việc chỉnh sửa dữ liệu thường diễn ra qua nhiều phép toán hợp ngữ nối tiếp nhau, nhưng kết quả cuối cùng luôn phải được ghi vào bộ nhớ hoặc thanh ghi — phổ biến nhất là bằng lệnh **`MOV`**. Lệnh `MOV` nhận hai toán hạng: đích (*destination*) và nguồn (*source*). **Bảng 4-6** liệt kê tất cả các dạng kết hợp toán hạng hợp lệ của lệnh `MOV` cùng kết quả tương ứng.

| Cú pháp lệnh | Kết quả thực thi |
| :--- | :--- |
| `MOV R1, R2` | Sao chép giá trị của thanh ghi `R2` vào thanh ghi `R1`. |
| `MOV R1, [R2]` | Sao chép giá trị từ ô nhớ có địa chỉ nằm trong `R2` vào `R1`. |
| `MOV R1, [R2+Ah]` | Sao chép giá trị từ ô nhớ tại địa chỉ `R2 + 0xA` vào `R1`. |
| `MOV R1, [DEADBEEFh]` | Sao chép giá trị từ ô nhớ tại địa chỉ `0xDEADBEEF` vào `R1`. |
| `MOV R1, BADF00Dh` | Gán hằng số `0xBADF00D` vào thanh ghi `R1`. |
| `MOV [R1], R2` | Sao chép giá trị trong `R2` ghi vào ô nhớ tại địa chỉ `R1`. |
| `MOV [R1], BADF00Dh` | Ghi hằng số `0xBADF00D` vào ô nhớ tại địa chỉ `R1`. |
| `MOV [R1+4h], R2` | Sao chép giá trị trong `R2` ghi vào ô nhớ tại địa chỉ `R1 + 0x4`. |
| `MOV [R1+4h], BADF00Dh` | Ghi hằng số `0xBADF00D` vào ô nhớ tại địa chỉ `R1 + 0x4`. |
| `MOV [DEADBEEFh], R1` | Sao chép giá trị trong `R1` ghi vào ô nhớ tại địa chỉ `0xDEADBEEF`. |
| `MOV [DEADBEEFh], BADF00Dh` | Ghi hằng số `0xBADF00D` vào ô nhớ tại địa chỉ `0xDEADBEEF`. |

*Bảng 4-6: Các dạng toán hạng của lệnh MOV*

Lệnh `MOV` hỗ trợ rất nhiều tổ hợp toán hạng, nhưng vẫn có một số trường hợp bị cấm:
1. **Toán hạng đích không bao giờ được là giá trị tức thời** (*immediate value*); nó bắt buộc phải là thanh ghi hoặc địa chỉ bộ nhớ, vì hằng số thì không thể bị ghi đè.
2. **Không thể sao chép trực tiếp giá trị từ một địa chỉ bộ nhớ này sang một địa chỉ bộ nhớ khác** trong cùng một lệnh `MOV` (*memory-to-memory* là bất hợp pháp). Để chép dữ liệu giữa hai ô nhớ, CPU bắt buộc phải đi qua một thanh ghi trung gian qua hai bước như sau:

```nasm
MOV EAX, [EBP+10h]    ; đọc giá trị từ ô nhớ EBP+0x10 nạp vào thanh ghi EAX
MOV [DEADBEEFh], EAX  ; ghi giá trị từ EAX ra ô nhớ tại 0xDEADBEEF
```

Hai câu lệnh trên sao chép bất kỳ giá trị nào đang nằm tại `EBP + 0x10` sang vùng nhớ tại địa chỉ `0xDEADBEEF`.

:::concept Giải nghĩa Kỹ thuật: Sự khác biệt sống còn giữa `MOV` và `LEA`
Khi phân tích mã game được biên dịch, bạn sẽ liên tục thấy lệnh **`LEA`** (*Load Effective Address*) xuất hiện bên cạnh **`MOV`**, trông gần như giống hệt nhau về cú pháp nhưng lại mang bản chất hoàn toàn trái ngược:

* **`MOV reg, [EBX + 8h]` (Dereference — Giải tham chiếu con trỏ):**
  Lệnh `MOV` tính địa chỉ `EBX + 8`, **truy cập vào RAM** tại địa chỉ đó để đọc giá trị chứa bên trong, rồi gán giá trị đó vào `reg`. Trong C++, đây tương đương với `reg = *(int*)(EBX + 0x8);` (lấy giá trị trường dữ liệu, ví dụ `player->hp`).
* **`LEA reg, [EBX + 8h]` (Address Calculation — Chỉ tính toán địa chỉ):**
  Lệnh `LEA` **KHÔNG hề đụng tới RAM**! Nó chỉ mượn mạch tính toán địa chỉ (*AGU — Address Generation Unit*) của CPU để tính giá trị của biểu thức `EBX + 8`, rồi gán thẳng **con số địa chỉ đó** vào `reg`. Trong C++, đây tương đương với `reg = &player->hp;` (lấy con trỏ trỏ tới trường dữ liệu, hoặc `reg = EBX + 8`).

**Mẹo nhận diện khi hack game:**
1. Nếu thấy `LEA EAX, [EBP-10h]` rồi `PUSH EAX` trước lệnh `CALL`: hàm đang truyền **con trỏ / tham chiếu** (`&localVar`) cho hàm con điền kết quả ra ngoài.
2. Trình biên dịch rất hay "lạm dụng" `LEA` để làm phép nhân và cộng nhanh không làm thay đổi cờ `EFLAGS`! Ví dụ: `LEA EAX, [ECX + ECX*4]` thực chất chỉ là phép tính số học `EAX = ECX * 5`, hoàn toàn không liên quan gì đến truy xuất bộ nhớ.
:::

#### Số học (Arithmetic)

Giống như nhiều ngôn ngữ bậc cao, hợp ngữ chia các phép toán số học thành hai loại: **một ngôi** (*unary*) và **hai ngôi** (*binary*).

Các lệnh **một ngôi** chỉ nhận một toán hạng duy nhất đóng vai trò vừa là nguồn vừa là đích. Toán hạng này có thể là thanh ghi hoặc địa chỉ bộ nhớ. **Bảng 4-7** tổng hợp các lệnh số học một ngôi thông dụng trong x86.

| Cú pháp lệnh | Kết quả |
| :--- | :--- |
| `INC operand` | Cộng thêm `1` vào giá trị của `operand`. |
| `DEC operand` | Trừ đi `1` khỏi giá trị của `operand`. |
| `NOT operand` | Phủ định logic từng bit của `operand` (đảo toàn bộ bit `0 ↔ 1`, phép bù 1). |
| `NEG operand` | Lấy số đối theo chuẩn bù 2 (*two's-complement negation*: đảo toàn bộ bit rồi cộng `1`, tương đương nhân với `-1`). |

*Bảng 4-7: Các lệnh số học một ngôi (Unary Arithmetic Instructions)*

Ngược lại, các lệnh **hai ngôi** (vốn chiếm đại đa số các phép tính số học trong x86) có cú pháp tương tự lệnh `MOV`. Chúng yêu cầu hai toán hạng và cũng chịu các giới hạn toán hạng tương tự (như không cho phép cả hai đều là địa chỉ bộ nhớ). Tuy nhiên, khác với `MOV`, toán hạng đích của lệnh hai ngôi còn kiêm luôn vai trò vế trái trong phép tính. Chẳng hạn, lệnh `ADD EAX, EBX` tương đương với `EAX = EAX + EBX` hoặc `EAX += EBX` trong C++. **Bảng 4-8** liệt kê các lệnh số học hai ngôi phổ biến.

| Cú pháp lệnh | Tác dụng | Ghi chú toán hạng |
| :--- | :--- | :--- |
| `ADD destination, source` | `destination += source` | — |
| `SUB destination, source` | `destination -= source` | — |
| `AND destination, source` | `destination &= source` | Phép AND từng bit. |
| `OR destination, source` | `destination \|= source` | Phép OR từng bit. |
| `XOR destination, source` | `destination ^= source` | Phép XOR từng bit. |
| `SHL destination, source` | `destination = destination << source` | `source` bắt buộc phải là `CL` hoặc hằng số tức thời 8-bit. |
| `SHR destination, source` | `destination = destination >> source` | `source` bắt buộc phải là `CL` hoặc hằng số tức thời 8-bit. |
| `IMUL destination, source` | `destination *= source` | `destination` phải là thanh ghi; `source` không được là hằng số tức thời ở dạng 2 toán hạng này (trừ khi viết dạng 3 toán hạng). |

*Bảng 4-8: Các lệnh số học hai ngôi (Binary Arithmetic Instructions)*

Trong nhóm các lệnh số học trên, **`IMUL`** (nhân số có dấu) khá đặc biệt vì nó còn hỗ trợ **dạng 3 toán hạng**, trong đó toán hạng thứ ba là một giá trị tức thời. Khi dùng dạng 3 toán hạng này, toán hạng đích (`destination`) không còn tham gia vào phép tính đầu vào nữa, mà phép nhân diễn ra giữa hai toán hạng còn lại. Ví dụ, câu lệnh `IMUL EAX, EBX, 4h` tương đương với `EAX = EBX * 0x4` trong C++.

Bạn cũng có thể truyền **duy nhất 1 toán hạng** cho `IMUL`[^3]. Trong trường hợp này, toán hạng đó đóng vai trò nguồn (*source*) và có thể là địa chỉ bộ nhớ hoặc thanh ghi. Tùy vào kích thước của toán hạng nguồn, lệnh sẽ tự động sử dụng các phần khác nhau của thanh ghi `EAX` và `EDX` cho đầu vào và đầu ra, như trình bày trong **Bảng 4-9**.

[^3]: Ngoài ra còn có lệnh nhân số không dấu `MUL`, lệnh này chỉ hoạt động ở dạng một toán hạng duy nhất.

| Kích thước nguồn | Đầu vào ngầm định | Đầu ra (Kết quả) |
| :--- | :--- | :--- |
| **8 bit** | `AL` | 16 bit, lưu trong `AH:AL` (chính là `AX`). |
| **16 bit** | `AX` | 32 bit, lưu trong `DX:AX` (bit `0–15` ở `AX`, bit `16–31` ở `DX`). |
| **32 bit** | `EAX` | 64 bit, lưu trong `EDX:EAX` (bit `0–31` ở `EAX`, bit `32–63` ở `EDX`). |

*Bảng 4-9: Các thanh ghi toán hạng của lệnh IMUL một toán hạng* *(Lưu ý: Bản in gốc ghi nhầm thành "bits 32–64 in EDX"; chuẩn xác là bit 32–63).*

Hãy để ý rằng dù đầu vào chỉ dùng 1 thanh ghi, kết quả đầu ra luôn chiếm dung lượng gấp đôi (2 phần/2 thanh ghi), bởi tích của phép nhân nói chung có thể lớn hơn giới hạn lưu trữ của từng thừa số đầu vào.

Hãy xem xét một ví dụ tính `IMUL` với toán hạng 32-bit:

```nasm
IMUL [BADF00Dh]  ; toán hạng 32-bit nằm tại địa chỉ 0xBADF00D
```

Lệnh này hoạt động giống như đoạn mã giả sau:

```cpp
EDX:EAX = EAX * [BADF00Dh]
```

Tương tự, đây là lệnh `IMUL` với toán hạng 16-bit:

```nasm
IMUL CX  ; toán hạng 16-bit được lưu trong CX
```

Và mã giả tương ứng:

```cpp
DX:AX = AX * CX
```

Cuối cùng, đây là lệnh `IMUL` với toán hạng 8-bit:

```nasm
IMUL CL  ; toán hạng 8-bit được lưu trong CL
```

Và mã giả tương ứng:

```cpp
AX = AL * CL
```

Hợp ngữ x86 cũng có phép chia số có dấu thông qua lệnh **`IDIV`**[^4]. Lệnh `IDIV` chỉ nhận một toán hạng nguồn duy nhất và tuân theo quy tắc thanh ghi tương tự như `IMUL` dạng 1 toán hạng. Như **Bảng 4-10** chỉ ra, phép chia `IDIV` yêu cầu **2 thanh ghi đầu vào** (hợp thành số bị chia kích thước gấp đôi) và trả về **2 đầu ra** (thương và số dư).

[^4]: Tương tự như `MUL` đi cặp với `IMUL`, lệnh `DIV` là phiên bản chia số không dấu tương ứng của `IDIV`.

| Kích thước số chia (Source) | Số bị chia đầu vào | Đầu ra (Thương & Số dư) |
| :--- | :--- | :--- |
| **8 bit** | 16 bit, lưu trong `AH:AL` (chính là `AX`) | Số dư trong `AH`; thương trong `AL`. |
| **16 bit** | 32 bit, lưu trong `DX:AX` | Số dư trong `DX`; thương trong `AX`. |
| **32 bit** | 64 bit, lưu trong `EDX:EAX` | Số dư trong `EDX`; thương trong `EAX`. |

*Bảng 4-10: Các thanh ghi toán hạng của lệnh IDIV*

Trong phép chia, số bị chia đầu vào thường có kích thước lớn hơn thương đầu ra, nên đầu vào cần hai thanh ghi ghép lại. Hơn nữa, phép chia số nguyên luôn cần chỗ lưu phần dư (*remainder*), và phần dư đó được ghi đè vào thanh ghi chứa nửa cao của đầu vào (`AH`, `DX` hoặc `EDX`). Ví dụ, một phép chia `IDIV` 32-bit thông thường sẽ trông như sau:

```nasm
MOV EDX, 0           ; không có DWORD cao trong số bị chia (số dương), nên xóa EDX về 0
                     ; (với số có dấu thực thụ, trình biên dịch thường dùng lệnh CDQ để mở rộng dấu EAX sang EDX)
MOV EAX, inputValue  ; giá trị số bị chia 32-bit
IDIV ECX             ; chia EDX:EAX cho ECX
```

Và đây là đoạn mã giả diễn tả những gì xảy ra bên dưới:

```cpp
EAX = EDX:EAX / ECX ; thương (quotient)
EDX = EDX:EAX % ECX ; số dư (remainder)
```

Những quy ước ngầm định này của `IDIV` và `IMUL` rất đáng nhớ, vì nếu không biết trước, hành vi tự động đọc/ghi đè vào `EDX` và `EAX` của chúng sẽ khiến bạn vô cùng bối rối khi đọc lướt qua mã hợp ngữ của game.

#### Rẽ nhánh (Branching)

Sau khi đánh giá một biểu thức, chương trình cần quyết định sẽ thực thi đoạn mã nào tiếp theo dựa trên kết quả vừa tính — trong ngôn ngữ bậc cao ta thường dùng cấu trúc `if()` hoặc `switch()`. Tuy nhiên, ở cấp độ hợp ngữ, những câu lệnh điều khiển luồng đó hoàn toàn không tồn tại. Thay vào đó, mã hợp ngữ sử dụng thanh ghi `EFLAGS` để ghi nhận kết quả so sánh và dùng các lệnh nhảy (*jump operations*) để chuyển sang thực thi những khối mã khác nhau; quá trình này gọi là **rẽ nhánh** (*branching*).

Để nạp trạng thái thích hợp vào thanh ghi `EFLAGS`, mã hợp ngữ thường dùng một trong hai lệnh: **`TEST`** hoặc **`CMP`**. Cả hai lệnh đều so sánh hai toán hạng, cập nhật các bit trạng thái trong `EFLAGS`, rồi **hủy bỏ kết quả tính toán** (không làm thay đổi giá trị của hai toán hạng ban đầu). Cụ thể:
* **`TEST`** so sánh hai toán hạng bằng phép **`AND` logic** (`op1 & op2`).
* **`CMP`** so sánh hai toán hạng bằng phép **trừ** (`op1 - op2`).

:::concept Giải nghĩa Kỹ thuật: Cơ chế Thanh ghi cờ `EFLAGS` (`ZF`, `CF`, `SF`, `OF`) sau `CMP`, `SUB` và `TEST`
Nhiều người mới học hợp ngữ thường bối rối không hiểu vì sao `CMP EAX, EBX` lại có thể phục vụ cả so sánh có dấu (`JG`/`JL`) lẫn không dấu (`JA`/`JB`). Bí mật nằm ở cách CPU cập nhật đồng thời **4 lá cờ trạng thái** trong `EFLAGS` khi thực hiện phép trừ tạm `dest - src` (bản chất của `CMP` y hệt `SUB`, chỉ khác là `CMP` không lưu kết quả về `dest`):

1. **Zero Flag (`ZF` — bit 6):** Bật lên `1` nếu kết quả bằng `0` (tức `dest == src` với `CMP`, hoặc kết quả `dest & src == 0` với `TEST`). Đây là lý do lệnh **`TEST EAX, EAX`** theo sau bởi **`JZ`** là mẫu kinh điển để kiểm tra `if (EAX == 0)` hoặc `if (ptr == NULL)` (vừa nhanh hơn vừa ngắn hơn `CMP EAX, 0`).
2. **Carry Flag (`CF` — bit 0):** Bật lên `1` khi phép trừ **có mượn** (tức `dest < src` nếu coi cả hai là **số nguyên không dấu — unsigned**). Ví dụ: `0 - 1` gây mượn nên `CF = 1`.
3. **Sign Flag (`SF` — bit 7):** Chép nguyên bit dấu (MSB) của kết quả. Nếu kết quả âm (ở dạng bù 2), `SF = 1`; nếu dương hoặc `0`, `SF = 0`.
4. **Overflow Flag (`OF` — bit 11):** Bật lên `1` nếu kết quả vượt ngưỡng biểu diễn của **số nguyên có dấu (signed)**. Ví dụ: lấy số dương lớn nhất `0x7FFFFFFF` trừ đi `-1` sẽ tràn sang vùng âm (`0x80000000`), khiến `SF = 1` dù thực chất số bị trừ lớn hơn số trừ! Khi đó `OF = 1` đóng vai trò "sửa sai" cho `SF`: phép so sánh có dấu luôn xét xem **`SF == OF`** hay **`SF != OF`** thay vì chỉ nhìn riêng `SF`.

*Mẹo nhớ nhanh tên lệnh nhảy:*
* **Nhóm có dấu (Signed):** Dùng chữ **G** (*Greater* — lớn hơn) và **L** (*Less* — nhỏ hơn), như `JG`, `JGE`, `JL`, `JLE`.
* **Nhóm không dấu (Unsigned):** Dùng chữ **A** (*Above* — trên) và **B** (*Below* — dưới), như `JA`, `JAE`, `JB`, `JBE`.
* **Nhóm bằng / bằng 0:** `JE`/`JZ` (bằng / bằng 0) và `JNE`/`JNZ` (khác / khác 0) dùng chung cho cả có dấu lẫn không dấu vì chỉ cần kiểm tra `ZF`.
:::

Để thực hiện rẽ nhánh đúng ý đồ, ngay phía sau lệnh so sánh luôn là một lệnh nhảy. Mỗi lệnh nhảy nhận một toán hạng duy nhất chỉ định địa chỉ đích cần nhảy tới. Việc cú nhảy có được kích hoạt hay không phụ thuộc vào các bit trạng thái trong `EFLAGS`. **Bảng 4-11** mô tả các lệnh nhảy phổ biến nhất trong x86.

| Lệnh | Tên gọi | Hành vi thực thi |
| :--- | :--- | :--- |
| `JMP dest` | Nhảy không điều kiện (*Unconditional jump*) | Luôn nhảy tới `dest` (gán `EIP = dest`). |
| `JE dest` | Nhảy nếu bằng (*Jump if equal*) | Nhảy nếu `ZF == 1`. |
| `JNE dest` | Nhảy nếu không bằng (*Jump if not equal*) | Nhảy nếu `ZF == 0`. |
| `JG dest` | Nhảy nếu lớn hơn (*Jump if greater*, có dấu) | Nhảy nếu `ZF == 0` và `SF == OF`. |
| `JGE dest` | Nhảy nếu lớn hơn hoặc bằng (*Jump if greater or equal*, có dấu) | Nhảy nếu `SF == OF`. |
| `JA dest` | `JG` cho số không dấu (*Unsigned JG / Above*) | Nhảy nếu `CF == 0` và `ZF == 0`. |
| `JAE dest` | `JGE` cho số không dấu (*Unsigned JGE / Above or Equal*) | Nhảy nếu `CF == 0`. |
| `JL dest` | Nhảy nếu nhỏ hơn (*Jump if less*, có dấu) | Nhảy nếu `SF != OF`. |
| `JLE dest` | Nhảy nếu nhỏ hơn hoặc bằng (*Jump if less or equal*, có dấu) | Nhảy nếu `ZF == 1` hoặc `SF != OF`. |
| `JB dest` | `JL` cho số không dấu (*Unsigned JL / Below*) | Nhảy nếu `CF == 1`. |
| `JBE dest` | `JLE` cho số không dấu (*Unsigned JLE / Below or Equal*) | Nhảy nếu `CF == 1` hoặc `ZF == 1`. |
| `JO dest` | Nhảy nếu tràn số (*Jump if overflow*) | Nhảy nếu `OF == 1`. |
| `JNO dest` | Nhảy nếu không tràn số (*Jump if not overflow*) | Nhảy nếu `OF == 0`. |
| `JZ dest` | Nhảy nếu bằng 0 (*Jump if zero*) | Nhảy nếu `ZF == 1` (hoàn toàn giống `JE`). |
| `JNZ dest` | Nhảy nếu khác 0 (*Jump if not zero*) | Nhảy nếu `ZF == 0` (hoàn toàn giống `JNE`). |

*Bảng 4-11: Các lệnh nhảy x86 thông dụng*

Việc nhớ thuộc lòng từng tổ hợp cờ điều khiển từng lệnh nhảy có thể hơi nhức đầu, nhưng may mắn là tên gọi của chúng đã nói lên tất cả. Một quy tắc ngón tay cái rất dễ nhớ là: một lệnh nhảy đứng ngay sau `CMP A, B` sẽ tương ứng trực tiếp với toán tử so sánh `A <toán tử> B`. Chẳng hạn, **Bảng 4-11** ghi `JE` là *"Jump if equal"*, nên khi `JE` theo sau `CMP`, nó tương đương với toán tử `==`. Tương tự, `JGE` tương đương `>=`, `JLE` tương đương `<=` *(lưu ý: bản in gốc ghi nhầm thành `>=` ở chỗ này)*, v.v.

Hãy xem xét một ví dụ minh họa với đoạn mã bậc cao ở **Listing 4-8**:

```cpp
// --snip--
if (EBX > EAX)
    ECX = EDX;
else
    ECX = 0;
// --snip--
```
*Listing 4-8: Một câu lệnh điều kiện đơn giản*

Câu lệnh `if()` này chỉ kiểm tra xem `EBX` có lớn hơn `EAX` hay không và gán giá trị tương ứng cho `ECX`. Khi chuyển sang hợp ngữ, logic tương tự sẽ trông như sau:

```nasm
    ; --snip--
    CMP EBX, EAX   ; so sánh EBX và EAX cho điều kiện if (EBX > EAX)
    JG label1      ; nhảy tới label1 nếu EBX > EAX
    MOV ECX, 0     ; ECX = 0 (khối lệnh else)
    JMP label2     ; nhảy vượt qua khối lệnh if
label1:
(1) MOV ECX, EDX   ; ECX = EDX (khối lệnh if)
label2:
    ; --snip--
```

Đoạn mã hợp ngữ cho câu lệnh `if()` ở **Listing 4-8** mở đầu bằng lệnh `CMP` và rẽ nhánh nếu `EBX > EAX`. Nếu nhánh được kích hoạt (*branch is taken*), thanh ghi `EIP` sẽ nhảy thẳng tới khối `if` tại vị trí `(1)` (`label1`) nhờ lệnh `JG`. Nếu nhánh không được kích hoạt, CPU tiếp tục chạy tuần tự xuống dòng kế tiếp ngay sau `JG` và thực thi khối `else` (`MOV ECX, 0`). Khi khối `else` chạy xong, lệnh nhảy vô điều kiện `JMP label2` sẽ đưa `EIP` nhảy thẳng tới `label2` (vị trí lệnh kế tiếp sau cấu trúc rẽ nhánh), bỏ qua không thực thi khối `if`.

#### Lời gọi Hàm (Function Calls)

Trong hợp ngữ, các hàm là những khối lệnh tách biệt được triệu gọi thông qua lệnh **`CALL`**. Lệnh `CALL` chỉ nhận một toán hạng duy nhất là địa chỉ của hàm cần gọi; khi chạy, nó đẩy **địa chỉ trả về** (*return address* — địa chỉ của lệnh nằm ngay sau lệnh `CALL`) lên stack, rồi gán `EIP` bằng địa chỉ hàm mục tiêu. Đoạn mã giả dưới đây mô tả hoạt động của lệnh `CALL`, với các địa chỉ bộ nhớ dạng hex ở cột bên trái:

```nasm
0x1: CALL EAX
0x2: ...
```

Khi `CALL EAX` được thực thi, địa chỉ lệnh kế tiếp được đẩy lên stack và `EIP` được gán bằng giá trị của `EAX`. Điều này cho thấy bản chất `CALL` tương đương với cặp lệnh **`PUSH` + `JMP`**. Đoạn mã giả sau làm rõ cơ chế đó (giả sử lệnh kế tiếp nằm tại `0x3`):

```nasm
0x1: PUSH 3h
0x2: JMP EAX
0x3: ...
```

Dù trong minh họa trên có thêm một bước địa chỉ trung gian giữa lệnh `PUSH` và đoạn mã cần chạy, kết quả cuối cùng hoàn toàn y hệt: trước khi khối lệnh tại `EAX` bắt đầu thực thi, địa chỉ của dòng mã nối tiếp ngay sau lời gọi hàm đã được cất lên đỉnh stack. Nhờ vậy, **hàm được gọi** (*callee*) biết chính xác cần quay trở về vị trí nào trong **hàm gọi** (*caller*) khi nó kết thúc.

Nếu gọi một hàm không có tham số, chỉ một lệnh `CALL` là đủ. Tuy nhiên, nếu *callee* có nhận tham số, các tham số đó phải được đẩy lên stack **theo thứ tự ngược lại** (từ phải sang trái) trước khi gọi. Đoạn mã sau minh họa một lời gọi hàm truyền 3 tham số:

```nasm
PUSH 300h   ; arg3 (tham số thứ 3)
PUSH 200h   ; arg2 (tham số thứ 2)
PUSH 100h   ; arg1 (tham số thứ 1)
CALL ECX    ; gọi hàm tại địa chỉ trong ECX
```

Ngay khi *callee* bắt đầu chạy, đỉnh của ngăn xếp chứa **địa chỉ trả về** trỏ về dòng code ngay sau lệnh `CALL ECX`. Nằm ngay dưới địa chỉ trả về trên stack là tham số thứ nhất (`0x100`), bên dưới nữa là tham số thứ hai (`0x200`), và cuối cùng là tham số thứ ba (`0x300`). Lúc này *callee* dựng stack frame của riêng nó (`PUSH EBP; MOV EBP, ESP`), rồi dùng các độ lệch dương tính từ `EBP` (`[EBP+8h]`, `[EBP+Ch]`, `[EBP+10h]`) để đọc lần lượt từng tham số. Khi *callee* thực thi xong, nó khôi phục lại stack frame của *caller* (`MOV ESP, EBP; POP EBP`) và chạy lệnh **`RET`** (hoặc `RETN`), lệnh này rút địa chỉ trả về từ đỉnh stack ra và nhảy `EIP` về đó.

Vì các tham số được đẩy lên stack *trước* khi *callee* dựng stack frame, nên sau khi lệnh `RET` chạy xong, 3 tham số đó vẫn còn nằm nguyên trên stack! Nếu *caller* chịu trách nhiệm dọn stack, nó phải tự cộng thêm `12` (3 tham số $\times$ 4 byte/tham số) vào `ESP` ngay sau lệnh `CALL ECX` (`ADD ESP, 12`). Ngược lại, nếu *callee* chịu trách nhiệm dọn stack, bản thân *callee* sẽ kết thúc bằng lệnh **`RET 12`** thay vì `RET` đơn thuần (lệnh `RET 12` vừa rút địa chỉ trả về 4 byte, vừa cộng thêm 12 byte vào `ESP`). Ai là người dọn stack do **quy ước gọi hàm** (*calling convention*) của *callee* quyết định.

**Quy ước gọi hàm** (*calling convention*) chỉ định cho trình biên dịch biết cách mã hợp ngữ phải truyền tham số, truyền con trỏ đối tượng (`this`), trả về kết quả và dọn dẹp ngăn xếp. Các trình biên dịch khác nhau có thể hỗ trợ nhiều quy ước gọi hàm khác nhau, nhưng **Bảng 4-12** liệt kê 4 quy ước duy nhất mà bạn hầu như sẽ gặp khi hack game trên x86 Windows.

| Chỉ thị (Directive) | Bên dọn Stack (Cleaner) | Ghi chú đặc trưng |
| :--- | :--- | :--- |
| `__cdecl` | **Caller** (Hàm gọi) | Quy ước mặc định trong Visual Studio cho hàm C/C++ tự do. Hỗ trợ hàm nhận số lượng tham số biến đổi (*variadic functions* như `printf`). |
| `__stdcall` | **Callee** (Hàm được gọi) | Quy ước chuẩn được toàn bộ **Win32 API** sử dụng. |
| `__fastcall` | **Callee** (Hàm được gọi) | Hai tham số kiểu `DWORD` (hoặc nhỏ hơn) đầu tiên được truyền trực tiếp qua thanh ghi `ECX` và `EDX` thay vì đẩy lên stack; các tham số còn lại đẩy lên stack từ phải sang trái. |
| `__thiscall` | **Callee** (Hàm được gọi) | Dùng cho các **hàm thành viên của lớp C++** (*member functions*). Con trỏ trỏ tới đối tượng hiện tại (`this`) được truyền qua thanh ghi `ECX`; các tham số còn lại đẩy lên stack. |

*Bảng 4-12: Các quy ước gọi hàm cần biết cho Game Hacking*

Trong **Bảng 4-12**, cột **Chỉ thị** (*Directive*) cho biết tên quy ước gọi hàm, còn cột **Bên dọn Stack** (*Cleaner*) xác định *caller* hay *callee* phải chịu trách nhiệm dọn các tham số trên stack. Ở cả 4 quy ước này trên x86, các tham số đẩy lên stack luôn theo thứ tự **từ phải sang trái**, và giá trị trả về luôn được đặt trong **`EAX`**. Đây là chuẩn chung rất phổ biến (dù không phải quy tắc bất biến đối với các kiến trúc hay quy ước đặc thù khác ngoài 4 loại trên).

:::concept Giải nghĩa Kỹ thuật: Quy ước gọi hàm ảnh hưởng thế nào đến việc dọn Stack khi Hook?
Trong kỹ thuật *Game Hacking* (đặc biệt khi viết **Detour / Hook** bằng C++ để chặn các hàm của game như `SendPacket`, `TakeDamage` hay `EndScene`), khai báo sai **Calling Convention** là nguyên nhân số 1 gây sập game ngay lập tức (*Stack Corruption*):

* **Kịch bản lỗi 1 — Hàm game là `__thiscall` hoặc `__stdcall`, nhưng hàm hook của bạn lại khai báo mặc định (`__cdecl`):**
  Hàm gốc của game (`callee`) kết thúc bằng `RET N` (tự động cộng `ESP` thêm `N` byte để dọn tham số). Nếu *caller* bên ngoài game cũng kỳ vọng hàm hook của bạn tự dọn `N` byte, nhưng hàm hook C++ của bạn lại dùng `__cdecl` (chỉ chạy `RET` không có `N`), thì `ESP` sẽ bị lệch thiếu `N` byte khi quay về hàm game. Chỉ vài nhịp frame sau, con trỏ stack hỏng bét và game văng tức thì!
* **Mẹo "lách" kinh điển với `__thiscall` trên x86:**
  Visual Studio không cho phép bạn tự do gắn từ khóa `__thiscall` cho một hàm C++ đứng tự do (*free function*) ngoài class. Để hook một hàm thành viên `__thiscall` (vốn truyền con trỏ `this` qua `ECX`), hacker thường khai báo hàm hook là **`__fastcall`** với **hai** tham số đầu tiên là `(void* pThis, void* edxUnused, ...)`! Tại sao? Vì trên x86:
  1. Cả `__thiscall` và `__fastcall` đều do **Callee dọn stack** (`RET N`), nên kích thước dọn stack khớp 100%.
  2. Tham số đầu của `__fastcall` nằm ở `ECX` (hứng trọn con trỏ `this`), còn `EDX` đóng vai trò tham số giả (*dummy*) để khớp với phần tham số còn lại đẩy trên stack!
:::

:::modern2026 Hợp nhất x64 Calling Convention & Cơ chế Bảo vệ Stack Phần cứng (Intel CET) | status=evolved
Bước sang kỷ nguyên **Windows x86-64 (x64 ABI)** năm 2026, bức tranh gọi hàm và bảo mật stack đã thay đổi tận gốc so với thế giới x86 trong sách:

1. **Xóa sổ "ma trận" Calling Convention — Hợp nhất thành một chuẩn duy nhất (`Microsoft x64 Calling Convention`):**
   Trên Windows x64, các chỉ thị `__cdecl`, `__stdcall`, `__fastcall` và `__thiscall` đều bị trình biên dịch bỏ qua và **hợp nhất thành một quy ước duy nhất**:
   * **Truyền tham số bằng thanh ghi:** **4 tham số đầu tiên** không còn đẩy lên stack nữa mà truyền thẳng qua thanh ghi:
     * Số nguyên / Con trỏ (bao gồm cả con trỏ `this` ở vị trí tham số ẩn đầu tiên của hàm thành viên C++): **`RCX`, `RDX`, `R8`, `R9`** (theo đúng thứ tự từ trái sang phải).
     * Số thực dấu phẩy động (`float` / `double` — rất phổ biến cho tọa độ `X, Y, Z` trong game 3D): **`XMM0`, `XMM1`, `XMM2`, `XMM3`**.
     * Tham số từ thứ 5 trở đi mới đẩy lên stack (từ phải sang trái).
   * **Vùng đệm 32-byte *Shadow Space* (Home Space):** Ngay cả khi một hàm chỉ nhận 1 tham số (hoặc 0 tham số), *caller* vẫn bắt buộc phải cấp phát sẵn **32 byte trống** (`SUB RSP, 20h`) ngay phía trên địa chỉ trả về trên stack để *callee* có chỗ sao lưu 4 thanh ghi `RCX, RDX, R8, R9` khi cần (ví dụ trong build debug hoặc hàm *variadic*).
   * **Caller luôn dọn stack & Căn chỉnh 16-byte:** *Caller* chịu trách nhiệm thu dọn toàn bộ vùng tham số và *Shadow Space* (`ADD RSP, ...`). Ngoài ra, trước khi thực thi lệnh `CALL`, thanh ghi `RSP` **bắt buộc phải chia hết cho 16** (16-byte aligned); vi phạm quy tắc này sẽ khiến các lệnh vector `SSE`/`AVX` (như `MOVAPS`) ném ngoại lệ `STATUS_ACCESS_VIOLATION` và làm crash game.
   * Vì chỉ có một quy ước thống nhất, việc viết hook trên x64 trở nên nhàn hơn hẳn: bạn không còn phải đau đầu dùng mẹo `__fastcall` giả lập `__thiscall` như thời 32-bit nữa!

2. **Bảo vệ Stack bằng phần cứng — Intel CET (Control-flow Enforcement Technology / Shadow Stack):**
   Trong thời x86 truyền thống, ai cũng có thể sửa đổi *Return Address* nằm trên stack để bẻ lái luồng thực thi (kỹ thuật *Return-Oriented Programming — ROP* hoặc ghi đè return address trong game/anti-cheat). Đến năm 2026, các CPU hiện đại (Intel Gen 11+ / AMD Zen 3+) kết hợp với Windows 11 **Hardware-enforced Stack Protection** và các hệ thống anti-cheat tiên tiến đã kích hoạt **Intel CET Shadow Stack**:
   * Mỗi khi CPU chạy lệnh `CALL`, địa chỉ trả về được lưu **song song** vào hai nơi: **Data Stack** thông thường (có thể đọc/ghi bởi tiến trình) và một **Shadow Stack** bí mật được phần cứng cô lập (người dùng hoàn toàn **không thể ghi đè** bằng `MOV`).
   * Khi chạy lệnh `RET`, CPU so sánh địa chỉ trả về trên Data Stack với bản sao trong Shadow Stack. Nếu phát hiện bất kỳ sai lệch nào (dù chỉ 1 bit do hook/ROP cố tình sửa đổi), CPU lập tức ném lỗi phần cứng **`#CP` (Control Protection Exception)** và chấm dứt tiến trình ngay lập tức.
   * Hệ quả cho kỹ thuật reverse engineering hiện đại: mọi thủ thuật *Return Address Spoofing* hay sửa return address trực tiếp trên stack đều bị vô hiệu hóa hoàn toàn trên các tiến trình bật CET, buộc kỹ sư phân tích phải chuyển hướng sang các kỹ thuật hợp lệ hơn hoặc phân tích ở lớp trừu tượng phù hợp.
:::

---

## Lời kết (Closing Thoughts)

Mục tiêu của tôi khi viết chương này là giúp bạn hiểu về bộ nhớ và hợp ngữ ở mức độ nền tảng, trước khi chúng ta đi sâu vào các kỹ thuật đặc thù của *game hacking*. Với khả năng "tư duy như một chiếc máy tính" vừa trang bị được, bạn đã có đủ hành trang để bắt đầu giải quyết những bài toán phân tích pháp chứng bộ nhớ (*memory forensics*) phức tạp hơn. Nếu bạn đang nóng lòng muốn xem tất cả kiến thức này được áp dụng vào thực tế ra sao, có thể lật nhanh tới mục **"Áp dụng Call Hook vào Adobe AIR"** ở trang 169 hoặc **"Áp dụng Jump Hook và VF Hook vào Direct3D"** ở trang 175 (thuộc Chương 8).

Nếu muốn tự tay thực hành ngay với bộ nhớ, hãy biên dịch các đoạn mã ví dụ trong chương này, rồi dùng **Cheat Engine** hoặc **OllyDbg** để quan sát, tinh chỉnh và "chọc ngoáy" trực tiếp vào các vùng nhớ cho đến khi thực sự nhuần nhuyễn. Đây là bước đệm cực kỳ quan trọng, bởi chương tiếp theo sẽ xây dựng trực tiếp trên nền tảng kỹ năng này để dạy bạn các kỹ thuật phân tích bộ nhớ nâng cao.

