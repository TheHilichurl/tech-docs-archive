# Chương 2: Debug Game bằng OllyDbg

Với Cheat Engine, bạn mới chỉ chạm tới bề nổi của những gì diễn ra khi một tựa game vận hành; nhưng với một trình gỡ lỗi (debugger) tốt, bạn có thể đào sâu hơn nữa cho đến khi nắm rõ cấu trúc và luồng thực thi của game. Điều đó khiến OllyDbg trở thành công cụ thiết yếu trong kho vũ khí game hacking của bạn. OllyDbg được trang bị hàng loạt công cụ mạnh mẽ như breakpoint có điều kiện (conditional breakpoint), tìm kiếm chuỗi được tham chiếu (referenced string search), tìm kiếm mẫu mã hợp ngữ (assembly pattern search) và truy vết thực thi (execution tracing), biến nó thành một trình gỡ lỗi cấp độ hợp ngữ (assembler-level debugger) cực kỳ vững chắc cho các ứng dụng Windows 32-bit.

Tôi sẽ đi sâu vào cấu trúc mã cấp thấp ở Chương 4, nhưng trong phạm vi chương này, tôi giả định rằng bạn ít nhất đã quen thuộc với các trình gỡ lỗi cấp độ mã nguồn hiện đại, chẳng hạn như trình gỡ lỗi đi kèm Microsoft Visual Studio. Về mặt chức năng, OllyDbg khá tương đồng với các công cụ đó, chỉ có một khác biệt lớn: nó làm việc trực tiếp với mã hợp ngữ (assembly) của ứng dụng, hoạt động trơn tru ngay cả khi không có mã nguồn và/hoặc ký hiệu gỡ lỗi (debug symbols) — điều này đặc biệt lý tưởng khi bạn cần mổ xẻ cơ chế bên trong của một tựa game. Suy cho cùng, các hãng game hiếm khi đủ "tốt bụng" (hay "ngây thơ") để phát hành game kèm theo debug symbols!

Trong chương này, tôi sẽ điểm qua giao diện người dùng của OllyDbg, hướng dẫn bạn sử dụng các tính năng gỡ lỗi phổ biến nhất, phân tích chi tiết bộ máy biểu thức (expression engine) của nó, và đưa ra một số ví dụ thực tế về cách áp dụng chúng vào công việc hack game. Cuối cùng, tôi sẽ giới thiệu một vài plug-in hữu ích và gửi bạn kèm một tựa game thử nghiệm được thiết kế để giúp bạn bắt đầu thực hành ngay trên OllyDbg.

:::note Ghi chú từ tác giả
Chương này tập trung vào phiên bản **OllyDbg 1.10** và có thể không hoàn toàn chính xác đối với các phiên bản mới hơn. Tôi sử dụng phiên bản này vì tại thời điểm viết sách, giao diện plug-in của OllyDbg 2 vẫn kém hoàn thiện hơn rất nhiều so với OllyDbg 1.

Khi bạn cảm thấy đã nắm vững giao diện và các tính năng của OllyDbg, bạn có thể tự tay thử nghiệm trên một tựa game thực tế ở mục *"Vá một câu lệnh `if()`"* ở cuối chương.
:::

:::modern2026 Đánh giá Công cụ 2026: OllyDbg (v1.10 / v2.01) đã hoàn toàn lỗi thời | status=obsolete
Tại thời điểm năm 2026, **OllyDbg (cả v1.10 lẫn v2.01) đã hoàn toàn lỗi thời** và không còn phù hợp cho hầu hết các dự án phân tích hoặc game hacking thực tế:
- **Giới hạn kiến trúc 32-bit (x86):** OllyDbg chỉ hỗ trợ các tiến trình 32-bit. Trong khi đó, gần như toàn bộ game PC hiện đại (DirectX 11/12, Vulkan, Unreal Engine 4/5, Unity IL2CPP x64) đều được biên dịch ở kiến trúc **64-bit (x64)** — OllyDbg thậm chí không thể mở hoặc attach vào các tiến trình này.
- **Ngừng phát triển lâu dài:** Phiên bản v1.10 ra mắt từ năm 2004 và v2.01 dừng cập nhật từ năm 2013. Công cụ thiếu hoàn toàn hỗ trợ cho tập lệnh hiện đại (AVX/AVX-512), thông tin ngoại lệ x64 (`.pdata` / SEH bảng tra), và các cơ chế bảo vệ như ASLR, Control Flow Guard (CFG) hay anti-debug hiện đại.

Tuy nhiên, việc hiểu luồng làm việc của OllyDbg vẫn có giá trị nền tảng cực lớn vì **toàn bộ mô hình giao diện và tư duy thao tác của nó đã được kế thừa trực tiếp bởi các trình gỡ lỗi hiện đại**.
:::

---

## Một cái nhìn sơ lược về giao diện người dùng của OllyDbg

Hãy truy cập trang chủ của OllyDbg (`http://www.ollydbg.de/`), tải xuống, cài đặt và khởi chạy chương trình. Bạn sẽ thấy thanh công cụ như minh họa ở **Hình 2-1** nằm phía trên vùng giao diện đa cửa sổ (multiple window interface).

![Hình 2-1: Cửa sổ chính của OllyDbg](./assets/figures/fig-2-1.png)

Thanh công cụ này bao gồm các nút điều khiển chương trình ①, các nút gỡ lỗi (debug buttons) ②, nút **Go to** ③, các nút mở cửa sổ điều khiển ④, và nút **Settings** ⑤.

Ba nút điều khiển chương trình ① lần lượt cho phép bạn mở một tệp thực thi và gắn trình gỡ lỗi (attach) vào tiến trình mà nó tạo ra, khởi động lại tiến trình hiện tại, hoặc kết thúc việc thực thi của tiến trình hiện tại. Bạn cũng có thể thực hiện các chức năng này bằng các phím tắt tương ứng là `F3`, `Ctrl-F2`, và `Alt-F2`. Để attach vào một tiến trình đang chạy sẵn, hãy nhấp vào **File → Attach**.

Các nút gỡ lỗi ② điều khiển các hành động của trình gỡ lỗi. **Bảng 2-1** mô tả chức năng của từng nút kèm phím tắt tương ứng. Bảng này cũng liệt kê thêm ba hành động gỡ lỗi hữu ích khác dù chúng không có nút bấm hiển thị trên thanh công cụ debug.

**Bảng 2-1: Các nút Debug và những chức năng trình gỡ lỗi khác**

| Nút bấm | Phím tắt | Chức năng |
| :--- | :--- | :--- |
| **Play** | `F9` | Tiếp tục quá trình thực thi bình thường của tiến trình. |
| **Pause** | `F12` | Tạm dừng mọi luồng (thread) trong tiến trình và mở cửa sổ CPU tại đúng lệnh đang được thực thi. |
| **Step into** | `F7` | Thực thi từng lệnh đơn (single-step) tới thao tác tiếp theo (sẽ đi sâu vào bên trong các lời gọi hàm). |
| **Step over** | `F8` | Bước tới thao tác tiếp theo trong phạm vi hiện tại (sẽ bỏ qua không đi vào bên trong các lời gọi hàm). |
| **Trace into** | `Ctrl-F11` | Chạy truy vết sâu (deep trace), ghi nhận lại mọi thao tác được thực thi. |
| **Trace over** | `Ctrl-F12` | Chạy truy vết thụ động (passive trace), chỉ ghi nhận các thao tác trong phạm vi hàm hiện tại. |
| **Execute until return** | `Ctrl-F9` | Thực thi liên tục cho đến khi chạm tới một lệnh trả về (`RET`) trong phạm vi hiện tại. |
| *(Không có nút)* | `Ctrl-F7` | Tự động thực thi từng bước trên mọi lệnh và bám theo luồng chạy trong cửa sổ disassembly. Chế độ này tạo hiệu ứng thực thi như hoạt ảnh (animated). |
| *(Không có nút)* | `Ctrl-F8` | Cũng chạy ở chế độ hoạt ảnh, nhưng bước qua (step over) các hàm thay vì bước vào trong (step into). |
| *(Không có nút)* | `Esc` | Dừng chế độ hoạt ảnh, tạm dừng thực thi tại thao tác hiện tại. |

Nút **Go to** ③ mở ra một hộp thoại yêu cầu nhập một địa chỉ ở hệ thập lục phân (hexadecimal). Sau khi bạn nhập địa chỉ, OllyDbg sẽ mở cửa sổ CPU và hiển thị mã disassembly tại đúng địa chỉ đó. Khi cửa sổ CPU đang được chọn (in focus), bạn cũng có thể gọi hộp thoại này bằng phím tắt `Ctrl-G`.

Các nút mở cửa sổ điều khiển ④ dùng để mở những cửa sổ điều khiển khác nhau, nơi hiển thị thông tin hữu ích về tiến trình bạn đang gỡ lỗi và cung cấp thêm các chức năng debug nâng cao, chẳng hạn như khả năng đặt breakpoint. OllyDbg có tổng cộng 13 cửa sổ điều khiển, và tất cả đều có thể mở đồng thời bên trong vùng giao diện đa cửa sổ. **Bảng 2-2** mô tả chi tiết các cửa sổ này theo đúng thứ tự xuất hiện trên thanh công cụ nút cửa sổ.

**Bảng 2-2: Các cửa sổ điều khiển của OllyDbg**

| Cửa sổ | Phím tắt | Chức năng |
| :--- | :--- | :--- |
| **Log** | `Alt-L` | Hiển thị danh sách các thông điệp nhật ký, bao gồm debug prints, sự kiện luồng (thread events), sự kiện trình gỡ lỗi, sự kiện nạp module, v.v. |
| **Modules** | `Alt-E` | Hiển thị danh sách tất cả các module thực thi (`.exe`, `.dll`) đã được nạp vào tiến trình. Nhấp đúp vào một module để mở nó trong cửa sổ CPU. |
| **Memory map** | `Alt-M` | Hiển thị danh sách toàn bộ các khối bộ nhớ đã được tiến trình cấp phát. Nhấp đúp vào một khối trong danh sách để mở cửa sổ dump xem nội dung vùng nhớ đó. |
| **Threads** | — | Hiển thị danh sách các luồng đang chạy trong tiến trình. Với mỗi luồng trong danh sách này, tiến trình có một cấu trúc gọi là *Thread Information Block (TIB)*. OllyDbg cho phép bạn xem TIB của từng luồng; chỉ cần nhấp chuột phải vào luồng đó và chọn **Dump thread data block**. |
| **Windows** | — | Hiển thị danh sách các window handle mà tiến trình đang nắm giữ. Nhấp chuột phải vào một cửa sổ trong danh sách để nhảy tới hoặc đặt breakpoint lên *class procedure* của nó (hàm được gọi khi có thông điệp Windows gửi tới cửa sổ đó). |
| **Handles** | — | Hiển thị danh sách các handle mà tiến trình đang giữ. *(Lưu ý rằng Process Explorer có danh sách handle tốt hơn nhiều so với OllyDbg, như tôi sẽ thảo luận ở Chương 3.)* |
| **CPU** | `Alt-C` | Hiển thị giao diện trình dịch ngược mã máy (disassembler) chính và điều khiển phần lớn các tính năng của trình gỡ lỗi. |
| **Patches** | `Ctrl-P` | Hiển thị danh sách mọi bản chỉnh sửa mã assembly mà bạn đã thực hiện lên các module bên trong tiến trình. |
| **Call stack** | `Alt-K` | Hiển thị ngăn xếp gọi hàm (call stack) của luồng đang hoạt động. Cửa sổ này tự cập nhật mỗi khi tiến trình dừng lại. |
| **Breakpoints** | `Alt-B` | Hiển thị danh sách các breakpoint đang hoạt động của trình gỡ lỗi và cho phép bạn bật/tắt chúng. |
| **References** | — | Hiển thị danh sách tham chiếu, thường chứa kết quả của nhiều kiểu tìm kiếm khác nhau. Cửa sổ này tự động bật lên khi bạn chạy lệnh tìm kiếm. |
| **Run trace** | — | Hiển thị danh sách các thao tác đã được ghi nhận bởi một phiên truy vết của trình gỡ lỗi. |
| **Source** | — | Hiển thị mã nguồn của module đang được dịch ngược nếu có sẵn tệp cơ sở dữ liệu gỡ lỗi (PDB — program debug database). |

Cuối cùng, nút **Settings** ⑤ dùng để mở cửa sổ cài đặt của OllyDbg. Hãy giữ nguyên các thiết lập mặc định ở thời điểm hiện tại.

Sau khi đã dạo một vòng qua cửa sổ chính của OllyDbg, hãy cùng đi sâu vào các cửa sổ **CPU**, **Patches** và **Run trace**. Đây là những cửa sổ bạn sẽ sử dụng thường xuyên nhất khi làm game hacker, nên việc thông thạo đường đi nước bước trong chúng là yếu tố then chốt.

:::modern2026 Hệ sinh thái Debugger & Dịch ngược Chuẩn mực 2026 | status=evolved
Khi chuyển từ môi trường 32-bit cũ sang thực chiến năm 2026, công việc của một game hacker hay kỹ sư dịch ngược được chia sẻ giữa các công cụ chuẩn mực sau:

1. **x64dbg (`x64dbg` & `x32dbg`):** Người kế nhiệm tinh thần mã nguồn mở trực tiếp của OllyDbg cho cả 64-bit và 32-bit. Giao diện, các khung CPU/Registers/Dump/Stack và gần như toàn bộ phím tắt (`F2`, `F7`, `F8`, `F9`, `Ctrl+G`, `Alt+B`, `Alt+E`) được giữ nguyên giống OllyDbg. Bên dưới là bộ disassembler hiện đại **Zydis**, tích hợp sẵn **Scylla** để khôi phục bảng nhập hàm (IAT), chế độ đồ thị (Graph View) thay thế hoàn toàn OllyFlow, cùng hệ sinh thái plug-in chống phát hiện debugger mạnh mẽ như **ScyllaHide** và **TitanHide**.
2. **WinDbg Preview:** Trình gỡ lỗi chính thức của Microsoft với giao diện hiện đại và tính năng đột phá **Time Travel Debugging (TTD)**. Thay vì chịu cảnh giật lag nặng nề khi chạy *Run Trace* thời gian thực như OllyDbg, TTD ghi lại toàn bộ phiên thực thi ra tệp trace để bạn có thể tua ngược (`g-`, `t-`, `p-`) và truy vấn trạng thái bộ nhớ/thanh ghi tại bất kỳ thời điểm quá khứ nào bằng ngôn ngữ truy vấn dữ liệu (LINQ / `dx`).
3. **Bộ công cụ Phân tích Tĩnh kết hợp Động (Ghidra, IDA Pro 9, Binary Ninja):** Kết hợp dịch ngược ra giả mã C (Decompiler), vẽ đồ thị luồng điều khiển (CFG) tương tác, đồng bộ kiểu dữ liệu và được hỗ trợ bởi các **plug-in AI / MCP** (như tích hợp LLM phân tích hàm, gợi ý đặt tên biến/struct tự động) giúp rút ngắn đáng kể thời gian đọc hiểu binary lớn.
:::

---

## Cửa sổ CPU của OllyDbg

Cửa sổ CPU trong **Hình 2-2** là nơi các game hacker dành phần lớn thời gian khi làm việc trên OllyDbg, bởi đây là cửa sổ điều khiển trung tâm cho mọi tính năng gỡ lỗi.

![Hình 2-2: Cửa sổ CPU của OllyDbg](./assets/figures/fig-2-2.png)

Cửa sổ này chứa bốn khung điều khiển tách biệt: khung trình dịch ngược mã máy (**disassembler pane**) ①, khung thanh ghi (**registers pane**) ②, khung trích xuất bộ nhớ (**dump pane**) ③, và khung ngăn xếp (**stack pane**) ④. Bốn khung này gói gọn các chức năng gỡ lỗi cốt lõi của OllyDbg, vì vậy bạn cần nắm thật chắc từng chi tiết của chúng.

### Xem và điều hướng mã Assembly của Game

Bạn sẽ điều hướng mã nguồn game và kiểm soát phần lớn các thao tác gỡ lỗi từ khung **disassembler** ① của OllyDbg. Khung này hiển thị mã hợp ngữ (assembly) của module hiện tại, và dữ liệu được trình bày gọn gàng thành một bảng gồm bốn cột riêng biệt: **Address**, **Hex dump**, **Disassembly**, và **Comment**.

- **Cột Address:** Hiển thị địa chỉ bộ nhớ của từng thao tác trong tiến trình game mà bạn đang attach. Bạn có thể nhấp đúp vào một địa chỉ ở cột này để bật/tắt chế độ đặt nó làm mốc hiển thị (*display base*). Khi một địa chỉ được chọn làm mốc hiển thị, cột Address sẽ hiển thị mọi địa chỉ khác dưới dạng độ lệch tương đối (offset) so với mốc đó.
- **Cột Hex dump:** Hiển thị mã byte (byte code) của từng lệnh, đồng thời nhóm các mã lệnh (opcode) và tham số tương ứng. Các dấu ngoặc vuông màu đen kéo dài qua nhiều dòng ở rìa trái của cột này đánh dấu ranh giới các hàm đã nhận diện được. Những thao tác có lệnh nhảy trỏ tới sẽ đi kèm một mũi tên hướng sang phải nằm bên trong cặp dấu ngoặc đó. Những thao tác thực hiện lệnh nhảy sẽ hiển thị mũi tên hướng lên hoặc hướng xuống tùy thuộc vào chiều nhảy, cũng nằm bên trong các dấu ngoặc này. Ví dụ, trong **Hình 2-2**, lệnh tại địa chỉ `0x779916B1` (được tô sáng màu xám) có một mũi tên hướng lên, cho thấy đây là một cú nhảy ngược lên trên. Bạn có thể hình dung lệnh nhảy (jump) tương tự như toán tử `goto`.
- **Cột Disassembly:** Hiển thị mã hợp ngữ của từng thao tác mà game thực hiện. Chẳng hạn, bạn có thể xác nhận lệnh tại `0x779916B1` trong **Hình 2-2** là một lệnh nhảy bằng cách nhìn vào phần hợp ngữ, nơi hiển thị lệnh `JNZ` (*jump if nonzero* — nhảy nếu khác không). Các dấu ngoặc màu đen trong cột này đánh dấu ranh giới của các vòng lặp (loop). Mũi tên hướng sang phải gắn trên các dấu ngoặc đó trỏ tới câu lệnh điều kiện quyết định vòng lặp tiếp tục hay thoát ra. Ba mũi tên hướng sang phải trong cột này ở **Hình 2-2** đang trỏ tới các lệnh `CMP` (*compare* — so sánh) và `TEST`, là những lệnh được mã hợp ngữ dùng để so sánh giá trị.
- **Cột Comment:** Hiển thị các chú thích dễ đọc cho con người về từng thao tác mà game thực hiện. Nếu OllyDbg bắt gặp tên hàm API quen thuộc, nó sẽ tự động chèn chú thích ghi tên hàm đó. Tương tự, nếu phát hiện được các đối số đang được truyền vào hàm, nó sẽ gắn nhãn cho chúng (ví dụ: `Arg1`, `Arg2`, . . . , `ArgN`). Bạn có thể nhấp đúp vào cột này để thêm chú thích tùy chỉnh của riêng mình. Các dấu ngoặc màu đen trong cột này đánh dấu phạm vi dự đoán của các tham số lời gọi hàm.

:::note Ghi chú từ tác giả
OllyDbg suy luận ranh giới hàm, hướng nhảy, cấu trúc vòng lặp và tham số hàm trong quá trình phân tích mã (code analysis). Vì vậy, nếu các cột này bị thiếu đường kẻ ranh giới hoặc mũi tên chỉ hướng nhảy, hãy nhấn **`Ctrl-A`** để chạy phân tích mã trên tệp nhị phân.
:::

Khi khung disassembler đang được chọn, có một số phím tắt giúp bạn điều hướng mã nhanh chóng và điều khiển trình gỡ lỗi:
- `F2`: Bật/tắt breakpoint (**Toggle breakpoint**).
- `Shift-F12`: Đặt breakpoint có điều kiện (**Place conditional breakpoint**).
- `-` (dấu gạch ngang): Quay lại vị trí trước (**Go back**), và `+` (dấu cộng): Tiến tới vị trí sau (**Go forward**) — hai phím này hoạt động y hệt nút Back/Forward trên trình duyệt web.
- `*` (dấu hoa thị): Nhảy tới thanh ghi `EIP` (**Go to EIP** — con trỏ thực thi trong kiến trúc x86).
- `Ctrl--` (dấu gạch ngang): Nhảy về hàm trước (**Go to previous function**).
- `Ctrl-+`: Nhảy tới hàm tiếp theo (**Go to next function**).

Khung disassembler cũng có thể điền kết quả vào cửa sổ **References** với nhiều kiểu tìm kiếm khác nhau. Khi muốn thay đổi nội dung cửa sổ References, hãy nhấp chuột phải vào khung disassembler, di chuột qua menu **Search for** để mở rộng và chọn một trong các tùy chọn sau:

- **All intermodular calls:** Tìm kiếm toàn bộ các lời gọi tới hàm nằm ở module bên ngoài. Chức năng này giúp bạn thấy mọi nơi trong game gọi tới `Sleep()`, `PeekMessage()`, hay bất kỳ hàm Windows API nào khác, từ đó cho phép bạn kiểm tra hoặc đặt breakpoint lên các lời gọi đó.
- **All commands:** Tìm kiếm mọi vị trí xuất hiện của một thao tác cụ thể viết bằng assembly, trong đó các toán tử bổ sung `CONST` và `R32` sẽ khớp lần lượt với một giá trị hằng số hoặc một thanh ghi bất kỳ. Một ứng dụng tiêu biểu là tìm kiếm các lệnh như `MOV [0xDEADBEEF], CONST`; `MOV [0xDEADBEEF], R32`; và `MOV [0xDEADBEEF], [R32+CONST]` để liệt kê toàn bộ thao tác ghi vào vùng nhớ tại địa chỉ `0xDEADBEEF` — nơi có thể chứa bất cứ thứ gì, kể cả địa chỉ máu (health) của nhân vật.
- **All sequences:** Tìm kiếm toàn bộ vị trí xuất hiện của một chuỗi lệnh liên tiếp. Tùy chọn này tương tự như tùy chọn trên nhưng cho phép bạn chỉ định nhiều lệnh cùng lúc.
- **All constants:** Tìm kiếm mọi vị trí xuất hiện của một hằng số hệ thập lục phân cho trước. Ví dụ, nếu bạn nhập địa chỉ biến máu của nhân vật, chức năng này sẽ liệt kê tất cả các lệnh truy cập trực tiếp vào nó.
- **All switches:** Tìm kiếm tất cả các khối rẽ nhánh `switch-case`.
- **All referenced text strings:** Tìm kiếm toàn bộ các chuỗi văn bản (string) được tham chiếu trong mã. Bạn có thể dùng tùy chọn này để rà soát mọi chuỗi được tham chiếu và xem đoạn mã nào đang truy cập tới chúng — rất hữu ích để đối chiếu dòng chữ hiển thị trong game với đoạn mã xử lý việc hiển thị đó. Tùy chọn này cũng đặc biệt hiệu quả để truy tìm các chuỗi thông báo lỗi debug assertion hoặc chuỗi ghi log, vốn là manh mối cực kỳ giá trị để xác định chức năng của từng phần mã.

Khung disassembler cũng có thể đổ danh sách nhãn vào cửa sổ **Names** cho toàn bộ các nhãn trong module hiện tại (`Ctrl-N`) hoặc toàn bộ các nhãn đã biết trên mọi module (**Search for → Name in all modules**). Các hàm API quen thuộc sẽ được gắn nhãn tên tự động, và bạn có thể tự gắn nhãn cho bất kỳ lệnh nào bằng cách tô sáng lệnh đó, nhấn `Shift-;` rồi nhập tên nhãn khi hộp thoại hiện ra. Khi một lệnh đã gắn nhãn được tham chiếu ở nơi khác trong mã, tên nhãn sẽ được hiển thị thay cho địa chỉ thô. Một cách tận dụng tính năng này là đặt tên cho các hàm bạn vừa phân tích xong (chỉ cần gắn nhãn vào lệnh đầu tiên của hàm) để bạn thấy ngay tên hàm đó khi các hàm khác gọi tới nó.

:::concept Giải nghĩa Kỹ thuật: Intermodular Calls và Nhập hàm Win32 (IAT)
Trong cấu trúc tệp thực thi PE (Portable Executable) trên Windows, một tựa game (`.exe`) không tự chứa mã nguồn của hệ điều hành hay các thư viện ngoài. Thay vào đó, nó gọi tới các hàm hệ thống nằm trong các thư viện liên kết động (`.dll`) như `USER32.dll` (xử lý cửa sổ, bàn phím, chuột), `KERNEL32.dll` (quản lý bộ nhớ, tệp, luồng) hay `WS2_32.dll` (mạng Winsock).

Quá trình liên kết này đi qua **Import Address Table (IAT)**. Khi chương trình biên dịch, mọi lời gọi API ngoài thường đi qua dạng `CALL DWORD PTR DS:[Địa_chỉ_trong_IAT]` hoặc nhảy qua một stub `JMP DWORD PTR DS:[IAT]`. Khi hệ điều hành nạp game lên RAM, trình nạp (Windows Loader) sẽ điền địa chỉ thật của hàm trong DLL vào bảng IAT.

Tính năng **All intermodular calls** của OllyDbg (và x64dbg) quét toàn bộ phân đoạn mã của module hiện tại để tìm tất cả các lệnh `CALL` mà đích đến trỏ ra ngoài ranh giới module (vào IAT hoặc trực tiếp sang DLL khác). Khi bạn sắp xếp kết quả theo cột **Destination**, toàn bộ các điểm gọi tới cùng một API (như `USER32.PeekMessageA`) sẽ gom lại cạnh nhau, giúp bạn tìm ra vòng lặp chính (main game loop) hay vòng lặp nhận gói tin mạng chỉ trong vài giây.
:::

### Xem và chỉnh sửa nội dung thanh ghi

Khung **registers pane** ② hiển thị nội dung của 8 thanh ghi đa dụng của bộ xử lý, toàn bộ 8 bit cờ trạng thái (flag bits), 6 thanh ghi phân đoạn (segment registers), mã lỗi Windows gần nhất (*last Windows error code*), và thanh ghi `EIP`. Bên dưới các giá trị này, khung có thể hiển thị thêm nhóm thanh ghi dấu phẩy động (**FPU registers**) hoặc các thanh ghi gỡ lỗi (**debug registers**); hãy nhấp vào tiêu đề của khung để chuyển đổi giữa hai nhóm thanh ghi này. Các giá trị trong khung chỉ được điền đầy đủ khi bạn cho tiến trình tạm dừng (freeze). Những giá trị hiển thị bằng **màu đỏ** là những giá trị đã thay đổi kể từ lần tạm dừng trước đó. Nhấp đúp vào bất kỳ giá trị nào trong khung này để chỉnh sửa trực tiếp.

### Xem và tìm kiếm bộ nhớ của Game

Khung **dump pane** ③ hiển thị bản kết xuất (dump) nội dung bộ nhớ tại một địa chỉ cụ thể. Để nhảy tới một địa chỉ và xem nội dung bộ nhớ tại đó, nhấn `Ctrl-G` rồi nhập địa chỉ vào hộp thoại hiện ra. Bạn cũng có thể nhảy tới địa chỉ của một mục nằm trong các khung khác của cửa sổ CPU bằng cách nhấp chuột phải vào cột Address của mục đó và chọn **Follow in dump**.

Dù khung dump luôn có ba cột, cột duy nhất luôn cố định là cột **Address**, hoạt động tương tự như cột cùng tên trong khung disassembler. Kiểu hiển thị dữ liệu bạn chọn sẽ quyết định hai cột còn lại hiển thị gì. Nhấp chuột phải vào khung dump để đổi kiểu hiển thị; đối với chế độ hiển thị như trong **Hình 2-2**, bạn nhấp chuột phải và chọn **Hex → Hex/ASCII (8 bytes)**.

Bạn có thể đặt một **memory breakpoint** lên một địa chỉ đang hiển thị trong khung dump bằng cách nhấp chuột phải vào địa chỉ đó và mở rộng menu con **Breakpoint**. Chọn **Memory → On access** để dừng lại khi có bất kỳ đoạn mã nào chạm tới địa chỉ đó (đọc hoặc ghi), hoặc chọn **Memory → On write** để chỉ dừng khi có đoạn mã ghi dữ liệu vào vùng nhớ đó. Để gỡ memory breakpoint, chọn **Remove memory breakpoint** trong cùng menu; tùy chọn này chỉ xuất hiện khi địa chỉ bạn nhấp chuột phải đang có breakpoint.

Khi đang chọn một hoặc nhiều giá trị trong khung dump, bạn có thể nhấn `Ctrl-R` để tìm kiếm trong mã của module hiện tại tất cả các tham chiếu tới địa chỉ của các giá trị đang chọn; kết quả sẽ hiện ra trong cửa sổ **References**. Bạn cũng có thể tìm kiếm giá trị ngay trong khung này bằng `Ctrl-B` (cho chuỗi nhị phân/hex) và `Ctrl-N` (cho nhãn). Sau khi bắt đầu một lệnh tìm kiếm, nhấn `Ctrl-L` để nhảy tới kết quả khớp tiếp theo. Phím tắt `Ctrl-E` cho phép bạn chỉnh sửa trực tiếp các giá trị đang được bôi đen.

:::note Ghi chú từ tác giả
Các cửa sổ dump mà bạn mở riêng từ cửa sổ Memory hoạt động theo cách hoàn toàn giống với khung dump trong cửa sổ CPU.
:::

:::concept Giải nghĩa Kỹ thuật: Cơ chế Breakpoint Phần mềm (`INT 3` / `0xCC`) vs Hardware Breakpoint (`DR0`–`DR3`) vs Memory Breakpoint
Trong gỡ lỗi x86/x64 có ba cơ chế đặt điểm dừng hoàn toàn khác nhau về bản chất phần cứng/hệ điều hành, mỗi loại có ưu nhược điểm riêng khi đối đầu với game:

1. **Software Breakpoint (`F2` — `INT 3` / `0xCC`):** Khi bạn đặt breakpoint tại địa chỉ `X`, debugger âm thầm lưu lại 1 byte gốc tại `X` và ghi đè byte `0xCC` (lệnh `INT 3`) lên đó. Khi CPU chạy tới `0xCC`, nó ném ra ngoại lệ `EXCEPTION_BREAKPOINT` cho debugger bắt lấy. Để chạy tiếp, debugger tạm khôi phục byte gốc, bật chế độ chạy 1 lệnh (single-step), rồi ghi lại `0xCC`.
   - *Ưu điểm:* Số lượng gần như vô hạn.
   - *Nhược điểm:* Làm thay đổi byte mã máy trong RAM nên dễ bị cơ chế kiểm tra toàn vẹn bộ nhớ (CRC / anti-cheat) của game phát hiện; chỉ đặt được trên mã thực thi, không bắt được truy cập dữ liệu thuần túy.
2. **Hardware Breakpoint (`DR0`–`DR3`):** CPU x86/x64 cung cấp sẵn 4 thanh ghi địa chỉ gỡ lỗi (`DR0`, `DR1`, `DR2`, `DR3`) cùng thanh ghi điều khiển `DR7` (quy định kích thước 1/2/4/8 byte và điều kiện kích hoạt: *On Execute*, *On Write*, hoặc *On Read/Write*). Khi địa chỉ khớp, CPU tự phát sinh `EXCEPTION_SINGLE_STEP` mà **không sửa đổi bất kỳ byte nào trong bộ nhớ**.
   - *Ưu điểm:* Tàng hình trước các phép kiểm tra CRC mã lệnh; bắt được đọc/ghi dữ liệu cực nhanh ở cấp phần cứng.
   - *Nhược điểm:* Giới hạn tối đa đúng **4 điểm dừng** tại cùng một thời điểm trên mỗi luồng.
3. **Memory Breakpoint (Page Guard / Page Protection):** Thực chất lợi dụng cơ chế phân trang bộ nhớ ảo của Windows (thay đổi thuộc tính trang 4 KB chứa địa chỉ mục tiêu thành `PAGE_GUARD` hoặc `PAGE_NOACCESS`). Bất kỳ lệnh nào chạm vào trang 4 KB đó đều gây lỗi trang (`STATUS_GUARD_PAGE_VIOLATION` / `ACCESS_VIOLATION`) để debugger kiểm tra xem địa chỉ truy cập có rơi đúng vào vùng bạn theo dõi hay không. Nếu không phải, debugger cho chạy qua và đặt lại cờ trang — do đó gây giảm hiệu năng mạnh nếu vùng nhớ nóng nằm chung trang 4 KB với nhiều biến khác.
:::

### Xem Ngăn xếp gọi hàm (Call Stack) của Game

Khung cuối cùng của cửa sổ CPU là **stack pane** ④, và đúng như tên gọi, nó hiển thị ngăn xếp gọi hàm (call stack). Giống như khung dump và khung disassembler, khung stack có một cột **Address**. Ngoài ra, nó có thêm cột **Value** — hiển thị ngăn xếp như một mảng các số nguyên 32-bit, và cột **Comment** — hiển thị địa chỉ trả về (return addresses), tên các hàm đã biết và các nhãn chú thích hữu ích khác. Khung stack hỗ trợ mọi phím tắt giống khung dump, ngoại trừ `Ctrl-N`.

:::concept Giải nghĩa Kỹ thuật: Ngăn xếp Gọi hàm (Call Stack) và Stack Unwinding
**Ngăn xếp (Stack)** là vùng nhớ LIFO (vào sau ra trước) mọc ngược từ địa chỉ cao xuống địa chỉ thấp trên x86/x64, với thanh ghi `ESP` (hoặc `RSP` trên x64) luôn trỏ tới đỉnh ngăn xếp. Mỗi khi một hàm `A` gọi hàm `B` bằng lệnh `CALL B`, CPU đẩy **địa chỉ trả về** (địa chỉ lệnh ngay sau lệnh `CALL` trong `A`) lên đỉnh stack rồi mới nhảy vào `B`. Khi vào đầu hàm `B`, trình biên dịch thường tạo một *stack frame* thông qua đoạn mở đầu (prologue):
```asm
PUSH EBP
MOV EBP, ESP
SUB ESP, <kích_thước_biến_cục_bộ>
```
Quá trình **Stack Unwinding** (giải ngược ngăn xếp để dựng lại Call Stack) hoạt động bằng cách:
- Trên **x86 (OllyDbg):** Debugger lần theo chuỗi con trỏ `[EBP]` (vì `[EBP]` lưu `EBP` của hàm gọi trước đó, còn `[EBP+4]` chính là địa chỉ trả về) hoặc quét các giá trị 32-bit trên stack để tìm những giá trị trỏ hợp lệ vào vùng mã thực thi ngay sau một lệnh `CALL` (điều này rất hữu ích khi chương trình biên dịch với cờ tối ưu hóa FPO — bỏ qua thanh ghi `EBP`).
- Nhờ Call Stack, khi game dừng tại một hàm chung như `DrawText` hay `send`, bạn nhìn ngược lên chuỗi hàm gọi để biết chính xác tính năng nào của game vừa kích hoạt nó.
:::

### Vá đa phiên bản (Multiclient Patching)

Một dạng hack phổ biến gọi là **multiclient patch** (bản vá mở nhiều cửa sổ game cùng lúc) hoạt động bằng cách ghi đè các lệnh `NOP` (no-operation — không làm gì cả) lên đoạn mã giới hạn chỉ cho chạy một tiến trình trong tệp nhị phân của game, giúp người chơi mở được nhiều client ngay cả khi game mặc định cấm điều đó. Vì đoạn mã kiểm tra giới hạn số lượng client thường chạy rất sớm ngay sau khi game vừa khởi động, một công cụ bot bên ngoài gần như không thể tiêm (inject) bản vá kịp thời. Cách giải quyết dễ dàng nhất là làm cho bản vá multiclient tồn tại vĩnh viễn bằng cách áp dụng bản vá ngay trong OllyDbg rồi lưu trực tiếp xuống tệp thực thi của game.

---

## Tạo các bản vá mã (Code Patches)

Tính năng vá mã của OllyDbg cho phép bạn chỉnh sửa trực tiếp mã assembly cho tựa game muốn hack mà không cần phải viết hẳn một công cụ riêng cho tựa game đó. Điều này giúp việc thử nghiệm nhanh (prototyping) các bản hack luồng điều khiển (*control flow hacks* — kỹ thuật thao túng hành vi game dựa trên sự kết hợp giữa lỗ hổng thiết kế game, quy ước hợp ngữ x86 và các cấu trúc nhị phân phổ biến) trở nên dễ dàng hơn nhiều.

Các game hacker thường đóng gói những bản vá đã hoàn thiện thành các tùy chọn bật/tắt trong bộ công cụ bot, nhưng trong một số trường hợp, việc lưu vĩnh viễn thay đổi đó lại tiện lợi hơn nhiều cho người dùng cuối. May mắn thay, hệ thống patch của OllyDbg cung cấp đầy đủ chức năng cần thiết để bạn thiết kế, kiểm thử và lưu vĩnh viễn các sửa đổi mã vào tệp nhị phân thực thi chỉ bằng duy nhất OllyDbg.

Để đặt một bản vá, hãy di chuyển tới dòng lệnh assembly bạn muốn sửa trong cửa sổ CPU, nhấp đúp vào dòng lệnh đó, nhập lệnh assembly mới vào hộp thoại hiện ra và nhấn **Assemble**, như minh họa ở **Hình 2-3**.

![Hình 2-3: Đặt một bản vá bằng OllyDbg](./assets/figures/fig-2-3.png)

Luôn luôn để ý tới **kích thước của bản vá** — bạn không thể tự ý co giãn hay dời chỗ mã đã hợp dịch theo ý muốn. Bản vá dài hơn lệnh gốc mà bạn định thay thế sẽ **tràn sang ghi đè lên các lệnh kế tiếp**, có nguy cơ phá hủy những chức năng quan trọng của game. Bản vá ngắn hơn lệnh gốc thì an toàn, miễn là bạn tích chọn **Fill with NOPs**. Tùy chọn này sẽ lấp đầy mọi byte dư thừa bị bỏ trống bằng các lệnh không thao tác (`NOP`, mã `0x90`), là lệnh dài 1 byte không thực hiện bất kỳ hành động nào khi chạy.

Mọi bản vá bạn đã tạo đều được liệt kê kèm theo địa chỉ, kích thước, trạng thái, mã cũ, mã mới và chú thích trong cửa sổ **Patches** (`Ctrl-P`). Khi chọn một bản vá trong danh sách này, bạn có thể dùng một bộ phím tắt nhỏ nhưng cực kỳ lợi hại được liệt kê trong **Bảng 2-3**.

**Bảng 2-3: Phím tắt trong cửa sổ Patches**

| Phím tắt | Chức năng |
| :--- | :--- |
| `Enter` | Nhảy tới vị trí bản vá trong cửa sổ disassembler. |
| `Spacebar` | Bật hoặc tắt bản vá (giữa mã mới và mã gốc). |
| `F2` | Đặt một breakpoint ngay tại vị trí bản vá. |
| `Shift-F2` | Đặt một conditional breakpoint ngay tại vị trí bản vá. |
| `Shift-F4` | Đặt một conditional log breakpoint ngay tại vị trí bản vá. |
| `Del` | Chỉ xóa mục bản vá khỏi danh sách quản lý (không hoàn tác mã trong bộ nhớ). |

Trong OllyDbg, bạn cũng có thể lưu các bản vá của mình trực tiếp ra tệp thực thi trên ổ đĩa. Trước hết, nhấp chuột phải vào khung disassembler và chọn **Copy to executable → All modifications**. Nếu bạn chỉ muốn lưu một vài bản vá cụ thể, hãy bôi đen chúng trong khung disassembler rồi chọn **Copy to executable → Selection** để thay thế. *(Sau khi cửa sổ mới chứa mã đã sửa bật ra, nhấp chuột phải vào đó và chọn **Save file** để ghi ra tệp `.exe`/`.dll` mới.)*

### Xác định kích thước bản vá (Determining Patch Size)

Có một vài cách để xác định xem bản vá của bạn có kích thước khác với mã gốc hay không. Chẳng hạn, trong **Hình 2-3**, bạn có thể thấy lệnh tại địa chỉ `0x7790ED2E` đang được đổi từ `SHR AL, 6` thành `SHR AL, 7`. Nếu nhìn vào các byte nằm bên trái câu lệnh đó, bạn sẽ thấy lệnh này chiếm 3 byte trong bộ nhớ. Điều này có nghĩa là lệnh thay thế của chúng ta hoặc phải dài đúng 3 byte, hoặc phải được đệm bằng lệnh `NOP` nếu ngắn hơn 3 byte. Hơn nữa, các byte này được sắp xếp thành hai nhóm cột: nhóm đầu tiên gồm `0xC0` và `0x08` đại diện cho lệnh `SHR` và toán hạng thứ nhất `AL`; nhóm thứ hai chứa `0x06` đại diện cho toán hạng gốc. Vì nhóm thứ hai chỉ hiển thị đúng 1 byte, mọi toán hạng thay thế cũng chỉ được phép dài tối đa 1 byte (từ `0x00` đến `0xFF`). Nếu cột này hiển thị `0x00000006` chẳng hạn, thì toán hạng thay thế có thể dài tới 4 byte.

Các bản vá mã điển hình thường hoặc dùng toàn bộ `NOP` để vô hiệu hóa hoàn toàn một lệnh (bằng cách xóa trắng ô nhập và để OllyDbg tự điền `NOP` kín lệnh đó), hoặc chỉ thay đổi một toán hạng đơn lẻ, nên phương pháp kiểm tra kích thước bản vá như trên gần như luôn hiệu quả.

---

## Truy vết qua mã Assembly (Tracing Through Assembly Code)

Khi bạn chạy một phiên truy vết (**trace**) trên bất kỳ chương trình nào, OllyDbg sẽ tự động chạy từng bước (single-step) qua mọi thao tác được thực thi và lưu lại dữ liệu về từng thao tác đó. Khi quá trình trace kết thúc, dữ liệu nhật ký sẽ được hiển thị trong cửa sổ **Run trace**, như ở **Hình 2-4**.

![Hình 2-4: Cửa sổ Run trace](./assets/figures/fig-2-4.png)

Cửa sổ **Run trace** được tổ chức thành 6 cột như sau:

- **Back:** Số lượng thao tác đã được ghi nhận nằm giữa thao tác đó và trạng thái thực thi hiện tại.
- **Thread:** Luồng (thread) đã thực thi thao tác đó.
- **Module:** Module chứa thao tác đó.
- **Address:** Địa chỉ bộ nhớ của thao tác.
- **Command:** Câu lệnh hợp ngữ đã được thực thi.
- **Modified registers:** Các thanh ghi bị thay đổi bởi câu lệnh đó kèm giá trị mới của chúng.

Khi hack game, tôi thấy tính năng trace của OllyDbg cực kỳ hiệu quả trong việc truy tìm **chuỗi con trỏ (pointer paths)** dẫn tới vùng nhớ động khi các lần quét bằng Cheat Engine không đem lại kết quả rõ ràng. Cách này hiệu quả bởi bạn có thể lần ngược nhật ký trong cửa sổ Run trace từ thời điểm vùng nhớ động được sử dụng đi ngược lại tới đúng thời điểm địa chỉ của nó được tính toán ra từ một địa chỉ tĩnh (static address).

Sức mạnh của tính năng lợi hại này chỉ bị giới hạn bởi sự sáng tạo của người hacker sử dụng nó. Dù tôi thường chỉ dùng nó để tìm pointer path, tôi cũng từng gặp không ít tình huống khác mà nó tỏ ra vô giá. Những câu chuyện thực chiến trong mục *"Biểu thức OllyDbg trong thực tế"* ở phần sau sẽ giúp làm sáng tỏ sức mạnh và công năng của việc truy vết.

:::concept Giải nghĩa Kỹ thuật: Run Trace và Conditional Breakpoint
Thoạt nhìn, **Conditional Breakpoint** và **Run Trace** đều có vẻ "chờ một điều kiện đúng rồi mới dừng", nhưng cơ chế bên dưới và chi phí hiệu năng của chúng rất khác nhau:

- **Conditional Breakpoint (Breakpoint có điều kiện):** Bạn đặt một `INT 3` (`0xCC`) cố định tại **một địa chỉ duy nhất**. Mỗi lần CPU chạy qua địa chỉ đó, game bị tạm dừng, hệ điều hành chuyển ngữ cảnh (context switch) sang debugger, debugger phân tích và định giá biểu thức điều kiện. Nếu điều kiện bằng `0` (sai), debugger âm thầm khôi phục byte gốc, chạy 1 bước, đặt lại `0xCC` rồi thả cho game chạy tiếp. Chi phí chỉ phát sinh mỗi lần đi qua điểm đặt breakpoint đó.
- **Run Trace (`Trace into` / `Trace over`):** Debugger bật cờ bẫy **Trap Flag (`TF = 1`)** trong thanh ghi cờ `EFLAGS` của CPU. Sau *mỗi một lệnh máy duy nhất* được thực thi, CPU tự động ném ngoại lệ `EXCEPTION_SINGLE_STEP` (`INT 1`) về debugger; debugger ghi lại địa chỉ, opcode, các thanh ghi thay đổi vào bộ đệm vòng (ring buffer) rồi kiểm tra điều kiện dừng (nếu có) trước khi bật lại `TF = 1` cho lệnh kế tiếp. Ở chế độ *Trace over*, khi gặp lệnh `CALL`, thay vì bật `TF` đi vào hàm con, debugger đặt tạm một `0xCC` ngay sau lệnh `CALL` để chạy hết hàm con ở tốc độ thật rồi mới tiếp tục single-step. Vì *Trace into* phải context-switch trên **từng lệnh đơn** (hàng triệu lệnh mỗi giây), tốc độ game sẽ tụt thê thảm xuống chỉ còn vài khung hình hoặc chậm hàng nghìn lần so với bình thường.
:::

---

## Bộ máy biểu thức của OllyDbg (OllyDbg’s Expression Engine)

OllyDbg sở hữu một bộ máy biểu thức (expression engine) tùy chỉnh có khả năng biên dịch và tính toán các biểu thức phức tạp chỉ bằng cú pháp đơn giản. Bộ máy biểu thức này mạnh mẽ đến bất ngờ và khi được tận dụng đúng cách, nó có thể tạo ra ranh giới khác biệt giữa một người dùng OllyDbg trung bình và một "phù thủy" OllyDbg thực thụ. Bạn có thể dùng bộ máy này để viết biểu thức cho nhiều tính năng như breakpoint có điều kiện, truy vết có điều kiện (conditional trace) và plug-in dòng lệnh (command line). Phần này sẽ giới thiệu bộ máy biểu thức cùng các tùy chọn mà nó cung cấp.

:::note Ghi chú từ tác giả
Một phần của mục này được dựa trên tài liệu biểu thức chính thức của OllyDbg (`http://www.ollydbg.de/Help/i_Expressions.htm`). Tuy nhiên, tôi phát hiện ra rằng một vài thành phần được mô tả trong tài liệu đó không thực sự hoạt động, ít nhất là trên OllyDbg v1.10. Hai ví dụ điển hình là kiểu dữ liệu `INT` và `ASCII`, vốn phải được thay thế bằng các tên bí danh `LONG` và `STRING`. Vì lý do đó, ở đây tôi chỉ đưa vào những thành phần mà tôi đã đích thân kiểm chứng và nắm rõ hoàn toàn.
:::

### Sử dụng biểu thức trong Breakpoint

Khi bật một conditional breakpoint, OllyDbg sẽ yêu cầu bạn nhập một biểu thức làm điều kiện; đây chính là nơi biểu thức được sử dụng nhiều nhất. Khi breakpoint đó được thực thi tới, OllyDbg âm thầm tạm dừng tiến trình và tính toán giá trị của biểu thức. Nếu kết quả tính toán **khác 0** (nonzero), tiến trình sẽ tiếp tục bị tạm dừng và bạn sẽ thấy breakpoint kích hoạt. Ngược lại, nếu kết quả bằng **`0`**, OllyDbg âm thầm cho tiến trình chạy tiếp như chưa hề có chuyện gì xảy ra.

Với hàng triệu thao tác thực thi diễn ra trong một tựa game mỗi giây, bạn sẽ thường xuyên gặp tình huống một đoạn mã chạy qua quá nhiều ngữ cảnh khác nhau khiến breakpoint thông thường trở nên vô dụng để bắt đúng dữ liệu bạn cần. Một conditional breakpoint kết hợp với sự hiểu biết vững vàng về đoạn mã xung quanh là cách chắc thắng để tránh tình trạng ngập lụt breakpoint như vậy.

### Sử dụng toán tử trong bộ máy biểu thức

Đối với các kiểu dữ liệu số, biểu thức của OllyDbg hỗ trợ đầy đủ các toán tử theo phong cách ngôn ngữ C, như liệt kê trong **Bảng 2-4**. Dù không có tài liệu chính thức nói rõ về thứ tự ưu tiên toán tử (operator precedence), OllyDbg dường như tuân theo thứ tự ưu tiên chuẩn của C và cho phép dùng dấu ngoặc đơn `()` để gom nhóm phạm vi tính toán.

**Bảng 2-4: Các toán tử số học và logic trong OllyDbg**

| Toán tử | Chức năng |
| :--- | :--- |
| `a == b` | Trả về `1` nếu `a` bằng `b`, ngược lại trả về `0`. |
| `a != b` | Trả về `1` nếu `a` khác `b`, ngược lại trả về `0`. |
| `a > b` | Trả về `1` nếu `a` lớn hơn `b`, ngược lại trả về `0`. |
| `a < b` | Trả về `1` nếu `a` nhỏ hơn `b`, ngược lại trả về `0`. |
| `a >= b` | Trả về `1` nếu `a` lớn hơn hoặc bằng `b`, ngược lại trả về `0`. |
| `a <= b` | Trả về `1` nếu `a` nhỏ hơn hoặc bằng `b`, ngược lại trả về `0`. |
| `a && b` | Trả về `1` nếu cả `a` và `b` đều khác `0`, ngược lại trả về `0`. |
| `a \|\| b` | Trả về `1` nếu `a` hoặc `b` (hoặc cả hai) khác `0`, ngược lại trả về `0`. |
| `a ^ b` | Trả về kết quả phép toán bit `XOR(a, b)`. |
| `a % b` | Trả về kết quả phép chia lấy dư `MODULUS(a, b)`. |
| `a & b` | Trả về kết quả phép toán bit `AND(a, b)`. |
| `a \| b` | Trả về kết quả phép toán bit `OR(a, b)`. |
| `a << b` | Trả về kết quả dịch bit `a` sang trái `b` bit. |
| `a >> b` | Trả về kết quả dịch bit `a` sang phải `b` bit. |
| `a + b` | Trả về tổng của `a` cộng `b`. |
| `a - b` | Trả về hiệu của `a` trừ `b`. |
| `a / b` | Trả về thương của `a` chia `b`. |
| `a * b` | Trả về tích của `a` nhân `b`. |
| `+a` | Trả về biểu diễn có dấu (signed) của `a`. |
| `-a` | Trả về giá trị `a * -1`. |
| `!a` | Trả về `1` nếu `a` bằng `0`, ngược lại trả về `0`. |

Ngược lại, đối với **chuỗi (strings)**, hai toán tử duy nhất được hỗ trợ là `==` và `!=`, và cả hai đều tuân theo bộ quy tắc sau:

- Phép so sánh chuỗi **không phân biệt chữ hoa chữ thường** (case insensitive).
- Nếu chỉ có một toán hạng là chuỗi hằng (string literal), phép so sánh sẽ dừng ngay khi kiểm tra hết độ dài của chuỗi hằng đó. Hệ quả là biểu thức `[STRING EAX]=="ABC123"`, với `EAX` trỏ tới chuỗi `ABC123XYZ`, sẽ trả về `1` thay vì `0`.
- Nếu không chỉ định kiểu dữ liệu cho toán hạng còn lại trong phép so sánh với một chuỗi hằng (ví dụ: `"MyString"!=EAX`), bộ máy sẽ thử giả định toán hạng không phải hằng số là chuỗi **ASCII** trước; nếu phép so sánh đó trả về `0`, nó sẽ thử so sánh lại lần thứ hai bằng cách giả định toán hạng đó là chuỗi **Unicode**.

Tất nhiên, toán tử chẳng có mấy tác dụng nếu thiếu toán hạng. Hãy xem qua những loại dữ liệu bạn có thể định giá bên trong biểu thức.

### Làm việc với các phần tử biểu thức cơ bản

Biểu thức OllyDbg có thể định giá nhiều loại phần tử khác nhau, bao gồm:

- **Thanh ghi CPU (CPU registers):** `EAX`, `EBX`, `ECX`, `EDX`, `ESP`, `EBP`, `ESI`, và `EDI`. Bạn cũng có thể dùng các thanh ghi 1-byte và 2-byte (ví dụ: `AL` cho byte thấp và `AX` cho word thấp của `EAX`). Thanh ghi `EIP` cũng dùng được.
- **Thanh ghi phân đoạn (Segment registers):** `CS`, `DS`, `ES`, `SS`, `FS`, và `GS`.
- **Thanh ghi FPU (FPU registers):** `ST0`, `ST1`, `ST2`, `ST3`, `ST4`, `ST5`, `ST6`, và `ST7`.
- **Nhãn đơn giản (Simple labels):** Có thể là tên các hàm API như `GetModuleHandle`, hoặc các nhãn do người dùng tự đặt.
- **Hằng số Windows (Windows constants):** Chẳng hạn như `ERROR_SUCCESS`.
- **Số nguyên (Integers):** Mặc định được viết ở định dạng thập lục phân (hex), hoặc ở định dạng thập phân nếu có dấu chấm ở cuối (ví dụ: `FFFF` hoặc `65535.`).
- **Số dấu phẩy động (Floating-point numbers):** Cho phép dùng ký hiệu số mũ ở dạng thập phân (ví dụ: `654.123e-5`).
- **Chuỗi hằng (String literals):** Được bọc trong cặp dấu ngoặc kép (ví dụ: `"my string"`).

Bộ máy biểu thức sẽ tìm kiếm và phân giải các phần tử theo **đúng thứ tự** được liệt kê ở trên. Chẳng hạn, nếu bạn đặt một nhãn trùng tên với một hằng số Windows, bộ máy sẽ dùng địa chỉ của nhãn thay vì giá trị hằng số. Nhưng nếu bạn đặt một nhãn trùng tên với một thanh ghi, chẳng hạn như `EAX`, bộ máy sẽ dùng giá trị của thanh ghi chứ không dùng giá trị của nhãn.

### Truy cập nội dung bộ nhớ bằng biểu thức

Biểu thức của OllyDbg còn đủ mạnh để đọc trực tiếp dữ liệu từ bộ nhớ bằng cách bọc một địa chỉ bộ nhớ (hoặc một biểu thức trả về địa chỉ) trong cặp dấu ngoặc vuông `[]`. Ví dụ, `[EAX+C]` và `[401000]` đại diện cho nội dung nằm tại các địa chỉ `EAX+C` và `401000`. Để đọc vùng nhớ theo một kiểu dữ liệu khác với mặc định `DWORD`, bạn có thể chỉ định kiểu mong muốn ở ngay trước dấu ngoặc vuông, như `BYTE [EAX]`, hoặc đặt làm từ khóa đầu tiên bên trong ngoặc vuông, như `[STRING ESP+C]`. Các kiểu dữ liệu được hỗ trợ được liệt kê trong **Bảng 2-5**.

**Bảng 2-5: Các kiểu dữ liệu trong OllyDbg**

| Kiểu dữ liệu | Ý nghĩa diễn giải |
| :--- | :--- |
| `BYTE` | Số nguyên 8-bit không dấu (unsigned) |
| `CHAR` | Số nguyên 8-bit có dấu (signed) |
| `WORD` | Số nguyên 16-bit không dấu (unsigned) |
| `SHORT` | Số nguyên 16-bit có dấu (signed) |
| `DWORD` | Số nguyên 32-bit không dấu (unsigned) |
| `LONG` | Số nguyên 32-bit có dấu (signed) |
| `FLOAT` | Số thực dấu phẩy động 32-bit |
| `DOUBLE` | Số thực dấu phẩy động 64-bit |
| `STRING` | Con trỏ tới một chuỗi ASCII (kết thúc bằng ký tự null) |
| `UNICODE` | Con trỏ tới một chuỗi Unicode (kết thúc bằng ký tự null) |

Việc nhúng trực tiếp nội dung bộ nhớ vào biểu thức OllyDbg cực kỳ hữu ích trong game hacking, phần lớn là vì bạn có thể ra lệnh cho trình gỡ lỗi kiểm tra lượng máu, tên nhân vật, lượng vàng, v.v. trong bộ nhớ trước khi quyết định tạm dừng. Bạn sẽ thấy một ví dụ cụ thể về điều này trong phần *"Tạm dừng thực thi khi tên của một người chơi cụ thể được in ra"* ngay sau đây.

---

## Biểu thức OllyDbg trong thực tế (OllyDbg Expressions in Action)

Biểu thức trong OllyDbg dùng cú pháp tương tự hầu hết các ngôn ngữ lập trình thông dụng; bạn thậm chí có thể kết hợp nhiều biểu thức và lồng biểu thức này vào trong biểu thức khác. Các game hacker (thực ra là mọi hacker) thường dùng chúng để tạo conditional breakpoint như tôi đã mô tả ở phần *"Sử dụng biểu thức trong Breakpoint"*, nhưng bạn còn có thể dùng chúng ở nhiều nơi khác trong OllyDbg. Chẳng hạn, plug-in Command Line của OllyDbg có thể tính giá trị biểu thức tại chỗ và hiển thị kết quả, giúp bạn dễ dàng đọc một vùng nhớ bất kỳ, kiểm tra các giá trị đang được mã assembly tính toán, hoặc tính nhanh các phép toán. Hơn thế nữa, hacker còn có thể tạo ra các điểm dừng thông minh, không phụ thuộc vị trí cố định (*position-agnostic breakpoints*) bằng cách kết hợp biểu thức với tính năng trace.

Trong mục này, tôi sẽ chia sẻ một số tình huống thực tế mà bộ máy biểu thức đã phát huy tác dụng lớn trong công việc của tôi. Tôi sẽ giải thích quy trình tư duy, dẫn dắt bạn xuyên suốt buổi gỡ lỗi và bóc tách từng thành phần của mỗi biểu thức để bạn thấy cách vận dụng biểu thức OllyDbg vào game hacking.

:::note Ghi chú từ tác giả
Các ví dụ dưới đây có chứa một ít mã assembly, nhưng nếu bạn chưa có nhiều kinh nghiệm với assembly thì đừng lo lắng. Cứ bỏ qua các chi tiết tiểu tiết và chỉ cần biết rằng những cái tên như `ECX`, `EAX` và `ESP` là các thanh ghi của bộ xử lý như đã bàn ở mục *"Xem và chỉnh sửa nội dung thanh ghi"*. Từ nền tảng đó, tôi sẽ giải thích rõ mọi thứ còn lại.

Nếu bạn bị rối về một toán tử, phần tử hay kiểu dữ liệu nào trong biểu thức khi đọc các câu chuyện dưới đây, hãy tra cứu lại ở mục *"Bộ máy biểu thức của OllyDbg"*.
:::

### Tạm dừng thực thi khi tên của một người chơi cụ thể được in ra

Trong một buổi debug nọ, tôi cần tìm hiểu chính xác điều gì xảy ra khi game vẽ tên của các người chơi lên màn hình. Cụ thể, tôi cần kích hoạt một breakpoint ngay trước khi game vẽ tên `"Player 1"`, đồng thời bỏ qua mọi cái tên khác được vẽ ra.

#### Tìm ra vị trí cần tạm dừng

Để bắt đầu, tôi dùng Cheat Engine tìm địa chỉ lưu tên của `"Player 1"` trong bộ nhớ. Khi đã có địa chỉ, tôi sang OllyDbg đặt một memory breakpoint lên byte đầu tiên của chuỗi đó. Mỗi lần breakpoint này nổ, tôi kiểm tra nhanh đoạn mã assembly để xem nó sử dụng tên của `"Player 1"` như thế nào. Cuối cùng, tôi phát hiện chuỗi tên được truy cập ngay phía trên một lời gọi tới hàm mà trước đó tôi đã đặt nhãn tên là `printText()`. Tôi đã tìm ra đoạn mã chịu trách nhiệm vẽ tên.

Tôi gỡ memory breakpoint đó đi và thay bằng một code breakpoint ngay tại lệnh gọi `printText()`. Tuy nhiên, một rắc rối nảy sinh: vì lệnh gọi `printText()` nằm bên trong một vòng lặp duyệt qua từng người chơi trong game, breakpoint mới của tôi liên tục bị kích hoạt mỗi khi bất kỳ cái tên nào được vẽ — tần suất quá dày đặc. Tôi cần chỉnh sửa nó để chỉ dừng lại đúng lúc gặp một người chơi cụ thể.

Kiểm tra lại đoạn mã assembly tại vị trí memory breakpoint trước đó cho tôi biết tên của mỗi người chơi được truy xuất bằng câu lệnh assembly sau:

```asm
PUSH DWORD PTR DS:[EAX+ECX*90+50]
```

Thanh ghi `EAX` chứa địa chỉ của một mảng cấu trúc dữ liệu người chơi; tôi gọi cấu trúc đó là `playerStruct`. Kích thước của mỗi `playerStruct` là `0x90` byte, thanh ghi `ECX` giữ chỉ số lặp (chính là biến `i` quen thuộc), và tên của mỗi người chơi nằm cách đầu `playerStruct` tương ứng một khoảng `0x50` byte. Điều này có nghĩa là lệnh `PUSH` trên về bản chất đẩy `EAX[ECX].name` (tên của người chơi ở chỉ số `i`) lên ngăn xếp để truyền làm đối số cho lời gọi hàm `printText()`. Vậy là vòng lặp đó tương đương với đoạn giả mã (pseudocode) như sau:

```c
playerStruct EAX[MAX_PLAYERS]; // dữ liệu mảng được nạp ở nơi khác
for (int ECX = 0; ECX < MAX_PLAYERS; ECX++) { // ①
    char* name = EAX[ECX].name;               // ②
    breakpoint(); // code breakpoint của tôi thực chất nằm ngay tại đây
    printText(name);
}
```

Hoàn toàn thông qua phân tích tĩnh/động, tôi xác định được cấu trúc `playerStruct` chứa dữ liệu cho toàn bộ người chơi, còn vòng lặp thì duyệt qua tổng số người chơi (đếm tăng dần bằng `ECX` ①), lấy ra tên nhân vật ② ứng với mỗi chỉ số và in cái tên đó ra.

#### Chế tạo Conditional Breakpoint

Khi đã biết điều đó, để chỉ tạm dừng thực thi đúng lúc đang in tên `"Player 1"`, việc duy nhất tôi cần làm là kiểm tra tên người chơi hiện tại trước khi kích hoạt breakpoint. Viết dưới dạng giả mã, breakpoint mới sẽ trông như thế này:

```c
if (EAX[ECX].name == "Player 1") breakpoint();
```

Một khi đã định hình được công thức cho breakpoint mới, tôi cần truy cập được tới `EAX[ECX].name` ngay từ bên trong vòng lặp. Đó là lúc bộ máy biểu thức của OllyDbg tỏa sáng: tôi có thể đạt được mục tiêu chỉ bằng cách biến đổi nhẹ biểu thức mà chính lệnh assembly đã sử dụng, cho ra biểu thức hoàn chỉnh sau:

```text
[STRING EAX + ECX*0x90 + 0x50] == "Player 1"
```

Tôi gỡ bỏ code breakpoint cũ trên `printText()` và thay bằng một conditional breakpoint sử dụng biểu thức này — ra lệnh cho OllyDbg chỉ dừng lại nếu giá trị chuỗi nằm tại địa chỉ `EAX + ECX*0x90 + 0x50` khớp với tên của `"Player 1"`. Breakpoint này chỉ nổ duy nhất khi `"Player 1"` đang chuẩn bị được vẽ ra, giúp tôi tiếp tục quá trình phân tích thuận lợi.

Khối lượng công việc để thiết kế ra một breakpoint như thế nghe có vẻ rườm rà, nhưng khi luyện tập quen tay, cả quy trình này trở nên tự nhiên y như việc viết code vậy. Những hacker giàu kinh nghiệm có thể làm xong việc này chỉ trong vài giây.

Trên thực tế, breakpoint này đã cho phép tôi soi được một số giá trị nhất định trong cấu trúc `playerStruct` của `"Player 1"` ngay khoảnh khắc nhân vật đó vừa xuất hiện trên màn hình. Làm theo cách này rất quan trọng, bởi trạng thái của các giá trị đó chỉ có ý nghĩa cho bài phân tích của tôi trong vài khung hình đầu tiên sau khi người chơi bước vào tầm nhìn màn hình. Việc vận dụng breakpoint một cách sáng tạo như thế có thể giúp bạn phân tích đủ mọi loại hành vi phức tạp bên trong game.

### Tạm dừng thực thi khi máu (Health) của nhân vật giảm

Trong một buổi debug khác, tôi cần tìm **hàm đầu tiên được gọi ngay sau khi máu của nhân vật tôi tụt xuống dưới mức tối đa**. Tôi biết hai cách để giải quyết bài toán này:

- Tìm mọi đoạn mã có truy cập tới giá trị máu và đặt một conditional breakpoint kiểm tra lượng máu lên từng đoạn mã đó. Sau đó, hễ một trong các breakpoint này nổ, tự tay bước từng lệnh (single-step) qua các dòng code cho đến khi gặp lệnh gọi hàm tiếp theo.
- Sử dụng tính năng **trace** của OllyDbg để tạo ra một điểm dừng động (dynamic breakpoint) có khả năng dừng chính xác tại nơi tôi cần.

Cách thứ nhất đòi hỏi thiết lập rườm rà và không dễ lặp lại nhiều lần, chủ yếu vì số lượng breakpoint cần đặt quá lớn và việc tôi phải tự tay single-step rất mất công. Ngược lại, cách thứ hai thiết lập nhanh gọn, và vì mọi thứ diễn ra hoàn toàn tự động nên cực kỳ dễ lặp lại. Dù việc dùng tính năng trace sẽ làm game chạy chậm đi đáng kể (do từng thao tác một đều bị trace ghi nhận lại), tôi vẫn chọn cách thứ hai.

#### Viết biểu thức kiểm tra máu

Một lần nữa, tôi bắt đầu bằng việc dùng Cheat Engine tìm địa chỉ lưu trữ máu của mình. Áp dụng phương pháp đã mô tả ở Chương 1 (*"Cheat Engine’s Memory Scanner"*), tôi xác định được địa chỉ đó là `0x40A000`.

Tiếp theo, tôi cần một biểu thức bảo OllyDbg trả về `1` khi máu của tôi xuống dưới mức tối đa và trả về `0` trong các trường hợp còn lại. Biết rằng máu lưu tại `0x40A000` và mức tối đa là `500`, ban đầu tôi nghĩ ra biểu thức này:

```text
[0x40A000] < 500.
```

Biểu thức này sẽ kích hoạt lệnh dừng ngay khi máu dưới `500` (nhớ rằng các số thập phân bắt buộc phải có dấu chấm ở cuối trong bộ máy biểu thức), nhưng thay vì đợi tới lúc một hàm được gọi, nó sẽ dừng ngay lập tức tại thời điểm máu vừa đổi. Để đảm bảo nó đợi tới đúng khoảnh khắc một hàm chuẩn bị được gọi, tôi nối thêm một vế biểu thức nữa bằng toán tử `&&`:

```text
[0x40A000] < 500. && [BYTE EIP] == 0xE8
```

*(Trong đó phần `[BYTE EIP]` ① kiểm tra byte tại con trỏ lệnh hiện tại).* Trên bộ xử lý x86, thanh ghi `EIP` lưu địa chỉ của lệnh đang được thực thi, nên tôi quyết định kiểm tra byte đầu tiên tại `EIP` ① xem có bằng `0xE8` hay không. Giá trị mã máy `0xE8` ra lệnh cho bộ xử lý thực thi một lời gọi hàm gần (**near function call**), vốn đúng là loại lệnh gọi hàm tôi đang tìm kiếm.

Trước khi bắt đầu chạy trace, tôi còn phải làm một bước cuối cùng. Vì tính năng trace liên tục chạy từng lệnh đơn (`Trace into` sử dụng *step into* và `Trace over` sử dụng *step over*, như đã mô tả trong mục *"Một cái nhìn sơ lược về giao diện người dùng của OllyDbg"*), tôi cần **khởi phát trace tại một vị trí có phạm vi nằm ở cấp ngang bằng hoặc cao hơn** bất kỳ đoạn mã nào có khả năng cập nhật giá trị máu.

#### Tìm vị trí bắt đầu Trace

Để tìm ra một điểm xuất phát tốt, tôi mở module chính của game trong cửa sổ CPU của OllyDbg, nhấp chuột phải vào khung disassembler và chọn **Search for → All intermodular calls**. Cửa sổ **References** bật lên, hiển thị danh sách các hàm API bên ngoài được game gọi tới. Hầu như mọi phần mềm game đều thăm dò (poll) các thông điệp cửa sổ mới thông qua hàm `USER32.PeekMessage()` của Windows, nên tôi sắp xếp danh sách theo cột **Destination** rồi gõ `PEEK` (bạn có thể tìm nhanh trong danh sách chỉ bằng cách gõ thẳng tên khi cửa sổ đang được chọn) để tìm vị trí đầu tiên gọi tới `USER32.PeekMessage()`. Nhờ cách sắp xếp theo cột Destination, toàn bộ các lệnh gọi tới hàm này đều xếp thành một cụm liền kề ngay bên dưới kết quả đầu tiên, như minh họa ở **Hình 2-5**. Tôi đặt một breakpoint lên từng lệnh gọi trong cụm đó bằng cách chọn dòng rồi nhấn `F2`.

![Hình 2-5: Cửa sổ Found intermodular calls của OllyDbg](./assets/figures/fig-2-5.png)

Dù có khoảng một tá lời gọi tới `USER32.PeekMessage()`, chỉ có hai chỗ trong số đó làm nổ breakpoint của tôi. Tuyệt vời hơn nữa, hai lệnh gọi đang hoạt động này lại nằm kề nhau bên trong một vòng lặp vô điều kiện. Ở phía đáy của vòng lặp này là hàng loạt lời gọi hàm nội bộ. Cấu trúc này trông đích thị là **vòng lặp chính của game (main game loop)**.

#### Kích hoạt Trace

Để cuối cùng thiết lập phiên trace, tôi xóa toàn bộ các breakpoint trước đó và chỉ đặt duy nhất một breakpoint ở đỉnh của vòng lặp chính vừa phát hiện. Ngay khi breakpoint đó bị chạm tới, tôi gỡ nó ra luôn. Sau đó, từ cửa sổ CPU, tôi nhấn `Ctrl-T`, thao tác này mở ra hộp thoại có tên **Condition to pause run trace** như ở **Hình 2-6**. Trong hộp thoại mới này, tôi tích chọn **Condition is TRUE**, điền biểu thức của mình vào ô nhập liệu bên cạnh rồi nhấn **OK**. Tiếp theo, tôi quay lại cửa sổ CPU và nhấn `Ctrl-F11` để bắt đầu phiên **Trace Into**.

![Hình 2-6: Hộp thoại Condition to pause run trace](./assets/figures/fig-2-6.png)

Ngay khi phiên trace bắt đầu, tựa game chạy chậm tới mức gần như không thể chơi nổi. Để làm giảm máu của nhân vật thử nghiệm, tôi mở thêm một cửa sổ game thứ hai, đăng nhập bằng một nhân vật khác và tấn công vào nhân vật thử nghiệm của mình. Khi luồng chạy của trace đuổi kịp thời gian thực, OllyDbg phát hiện máu tôi thay đổi và lập tức kích hoạt điểm dừng ngay tại lệnh gọi hàm kế tiếp — chính xác như kỳ vọng.

Trong tựa game này, các đoạn mã chính chịu trách nhiệm thay đổi giá trị máu được kích hoạt trực tiếp từ mã xử lý mạng (network code). Nhờ phiên trace này, tôi đã tìm ra được hàm mà module mạng gọi ngay sau khi một gói tin mạng báo cho game biết phải cập nhật máu người chơi. Đây là giả mã mô tả những gì game đã thực hiện:

```cpp
void network::check() {
    while (this->hasPacket()) {
        packet = this->getPacket();
        if (packet.type == UPDATE_HEALTH) {
            oldHealth = player->health;
            player->health = packet.getInteger();
            observe(HEALTH_CHANGE, oldHealth, player->health); // ①
        }
    }
}
```

Tôi biết rằng game có những đoạn mã chỉ cần chạy khi máu của người chơi thay đổi, và bản thân tôi cũng cần chèn thêm mã để phản ứng lại những thay đổi đó. Khi chưa nắm được cấu trúc tổng thể của mã nguồn, tôi đoán rằng đoạn mã phụ thuộc vào máu sẽ được thực thi từ một lời gọi hàm nào đó ngay sau khi biến máu được cập nhật. Breakpoint có điều kiện trong phiên trace đã xác nhận phán đoán của tôi hoàn toàn đúng, khi nó dừng lại ngay tại hàm `observe()` ①. Từ đó, tôi có thể gắn một **hook** lên hàm này (kỹ thuật *hooking* để chặn và chuyển hướng lời gọi hàm được trình bày ở Chương 6, mục *"Hooking to Redirect Game Execution"*) và thực thi mã của riêng tôi mỗi khi máu người chơi thay đổi.

---

## Các Plug-in OllyDbg dành cho Game Hacker

Hệ thống plug-in cực kỳ linh hoạt của OllyDbg có lẽ là một trong những tính năng mạnh mẽ nhất của nó. Các game hacker dày dạn kinh nghiệm thường cấu hình môi trường OllyDbg của mình với hàng tá plug-in hữu ích, bao gồm cả plug-in công khai trên mạng lẫn công cụ tự viết riêng.

Bạn có thể tải các plug-in phổ biến từ kho lưu trữ **OpenRCE** (`http://www.openrce.org/downloads/browse/OllyDbg_Plugins`) và **tuts4you** (`http://www.tuts4you.com/download.php?list.9/`). Việc cài đặt chúng rất đơn giản: chỉ cần giải nén các tệp plug-in và đặt vào bên trong thư mục cài đặt của OllyDbg.

Sau khi cài xong, một số plug-in có thể được truy cập trực tiếp từ mục menu **Plugins** của OllyDbg. Tuy nhiên, một số plug-in khác lại chỉ xuất hiện ở những vị trí ngữ cảnh cụ thể trên giao diện OllyDbg (chẳng hạn trong menu chuột phải).

Bạn có thể tìm thấy hàng trăm plug-in mạnh mẽ trên các kho trực tuyến này, nhưng hãy cẩn trọng khi xây dựng bộ công cụ cho mình. Làm việc trong một môi trường bị phình to bởi những plug-in thừa thãi chẳng bao giờ dùng tới thực ra có thể cản trở năng suất. Trong phần này, tôi đã tuyển chọn kỹ lưỡng bốn plug-in mà tôi tin rằng không chỉ là mảnh ghép thiết yếu trong bộ đồ nghề của game hacker mà còn rất gọn nhẹ, không gây rối giao diện làm việc.

### Sao chép mã Assembly với Asm2Clipboard

**Asm2Clipboard** là một plug-in tối giản từ kho OpenRCE cho phép bạn sao chép các đoạn mã assembly từ khung disassembler vào clipboard. Điều này rất hữu ích khi bạn cần cập nhật độ lệch địa chỉ (address offsets) và thiết kế *code caves* — hai kỹ thuật cốt lõi trong game hacking mà tôi sẽ trình bày sâu ở Chương 5 và Chương 7.

Khi đã cài Asm2Clipboard, bạn có thể tô đen một khối lệnh assembly trong khung disassembler, nhấp chuột phải vào vùng đang chọn, mở rộng menu con **Asm2Clipboard**, rồi chọn **Copy fixed Asm code to clipboard** hoặc **Copy Asm code to clipboard**. Tùy chọn thứ hai sẽ chèn thêm địa chỉ của từng lệnh ở đầu dòng dưới dạng chú thích, trong khi tùy chọn đầu chỉ sao chép thuần mã lệnh.

### Tích hợp Cheat Engine vào OllyDbg với Cheat Utility

Plug-in **Cheat Utility** từ tuts4you mang đến một phiên bản thu gọn tối đa của Cheat Engine ngay bên trong OllyDbg. Tuy Cheat Utility chỉ cho phép bạn thực hiện quét giá trị chính xác (*exact-value scans*) với một số lượng rất hạn chế kiểu dữ liệu, nó lại giúp các phép quét đơn giản trở nên tiện lợi hơn nhiều khi bạn không cần tới toàn bộ sức mạnh cồng kềnh của Cheat Engine. Sau khi cài đặt Cheat Utility, để mở giao diện của nó (như minh họa ở **Hình 2-7**), hãy chọn **Plugins → Cheat utility → Start**.

![Hình 2-7: Giao diện Cheat Utility](./assets/figures/fig-2-7.png)

Giao diện và cách vận hành của Cheat Utility mô phỏng rất sát Cheat Engine, vì vậy hãy xem lại Chương 1 nếu bạn cần ôn lại cách dùng.

:::note Ghi chú từ tác giả
**Games Invader**, một phiên bản nâng cấp của Cheat Utility cũng trên tuts4you, được tạo ra nhằm cung cấp nhiều tính năng hơn. Tuy nhiên, tôi thấy nó khá nhiều lỗi (buggy), nên tôi vẫn ưu tiên dùng Cheat Utility vì dù sao tôi luôn có thể mở hẳn Cheat Engine cho các phép quét nâng cao.
:::

### Điều khiển OllyDbg qua Dòng lệnh (Command Line)

Plug-in **Command line** cho phép bạn điều khiển OllyDbg thông qua một giao diện dòng lệnh nhỏ gọn. Để mở plug-in này, hãy nhấn `Alt-F1` hoặc chọn **Plugins → Command line → Command line**. Bạn sẽ thấy một cửa sổ hiện ra như ở **Hình 2-8**, đóng vai trò là giao diện dòng lệnh.

![Hình 2-8: Giao diện Command line](./assets/figures/fig-2-8.png)

Để thực thi một lệnh, hãy gõ lệnh đó vào ô nhập liệu ① rồi nhấn `Enter`. Bạn sẽ thấy lịch sử các lệnh đã dùng trong phiên làm việc nằm ở danh sách giữa ②, còn dòng nhãn ở dưới cùng hiển thị giá trị trả về của lệnh ③ (nếu có).

Dù có rất nhiều lệnh khả dụng, tôi thấy phần lớn trong số chúng không mấy hữu ích. Tôi chủ yếu dùng công cụ này để kiểm tra xem các biểu thức mình viết có được phân tích cú pháp đúng như mong đợi hay không, và dùng như một chiếc máy tính bỏ túi tiện lợi; tuy nhiên vẫn có một vài tình huống sử dụng khác đáng để nhắc tới. Tôi đã mô tả chúng trong **Bảng 2-6**.

**Bảng 2-6: Các lệnh của Plug-in Command Line**

| Lệnh | Chức năng |
| :--- | :--- |
| `BC identifier` | Xóa mọi breakpoint đang đặt trên `identifier` (có thể là một địa chỉ mã hoặc tên hàm API). |
| `BP identifier [,condition]` | Đặt một breakpoint của trình gỡ lỗi lên `identifier` (địa chỉ mã hoặc tên hàm API). Nếu `identifier` là tên hàm API, breakpoint sẽ được đặt tại điểm vào (entry point) của hàm đó. Tham số `condition` là một biểu thức tùy chọn; nếu có, nó sẽ được gán làm điều kiện của breakpoint. |
| `BPX label` | Đặt breakpoint lên mọi vị trí xuất hiện của `label` bên trong module đang được dịch ngược. Nhãn này thường là tên một hàm API. |
| `CALC expression`<br>`? expression` | Tính toán giá trị của `expression` và hiển thị kết quả. |
| `HD address` | Xóa bất kỳ hardware breakpoint nào đang đặt trên `address`. |
| `HE address` | Đặt một hardware breakpoint kích hoạt khi thực thi (*on-execute*) lên `address`. |
| `HR address` | Đặt một hardware breakpoint kích hoạt khi truy cập (*on-access*) lên `address`. Chỉ tối đa 4 hardware breakpoint có thể tồn tại cùng lúc. |
| `HW address` | Đặt một hardware breakpoint kích hoạt khi ghi (*on-write*) lên `address`. |
| `MD` | Xóa bất kỳ memory breakpoint nào đang tồn tại (nếu có). |
| `MR address1, address2` | Đặt một memory breakpoint kích hoạt khi truy cập (*on-access*) bắt đầu từ `address1` kéo dài tới `address2`. Sẽ thay thế bất kỳ memory breakpoint nào đang có trước đó. |
| `MW address1, address2` | Đặt một memory breakpoint kích hoạt khi ghi (*on-write*) bắt đầu từ `address1` kéo dài tới `address2`. Sẽ thay thế bất kỳ memory breakpoint nào đang có trước đó. |
| `WATCH expression`<br>`W expression` | Mở cửa sổ **Watches** và thêm `expression` vào danh sách theo dõi. Các biểu thức trong danh sách này sẽ được tính toán lại mỗi khi tiến trình nhận một thông điệp, và kết quả sẽ hiển thị ngay bên cạnh chúng. |

Plug-in Command line do chính tác giả của OllyDbg phát triển và thường đã được cài đặt sẵn đi kèm OllyDbg.

### Trực quan hóa luồng điều khiển với OllyFlow

**OllyFlow**, có thể tìm thấy trong thư mục plug-in của OpenRCE, là một plug-in thuần trực quan có khả năng tạo ra các đồ thị mã như ở **Hình 2-9** và hiển thị chúng thông qua công cụ `Wingraph32`.

![Hình 2-9: Lưu đồ hàm của OllyFlow](./assets/figures/fig-2-9.png)

:::note Ghi chú từ tác giả
`Wingraph32` không được đóng gói sẵn cùng OllyFlow, nhưng nó đi kèm miễn phí với phiên bản IDA Free tại `https://www.hex-rays.com/products/ida/`. Hãy tải về và chép tệp `.exe` đó vào thẳng thư mục cài đặt OllyDbg của bạn.
:::

Dù không có tính năng tương tác trực tiếp, những đồ thị này giúp bạn dễ dàng nhận diện các cấu trúc như vòng lặp và câu lệnh `if()` lồng nhau trong mã game — điều tối quan trọng trong phân tích luồng điều khiển (control flow analysis). Sau khi cài đặt OllyFlow, bạn có thể tạo đồ thị bằng cách vào **Plugins → OllyFlow** (hoặc nhấp chuột phải trong khung disassembler và mở rộng menu con **OllyFlow graph**) rồi chọn một trong các tùy chọn sau:

- **Generate function flowchart:** Tạo lưu đồ của hàm đang nằm trong phạm vi hiện tại, chia nhỏ các khối mã (code blocks) và vẽ các đường nhảy giữa chúng. **Hình 2-9** minh họa một function flowchart. Không còn nghi ngờ gì nữa, đây là tính năng hữu ích nhất của OllyFlow.
- **Generate xrefs from graph:** Tạo đồ thị liệt kê tất cả các hàm được gọi *bởi* hàm đang xem xét.
- **Generate xrefs to graph:** Tạo đồ thị liệt kê tất cả các hàm *gọi tới* hàm đang xem xét.
- **Generate call stack graph:** Tạo đồ thị biểu diễn đường dẫn gọi hàm dự đoán từ điểm nhập tiến trình (entry point) cho tới hàm đang xem xét.
- **Generate module graph:** Về lý thuyết sẽ tạo một đồ thị hoàn chỉnh cho mọi lời gọi hàm trong toàn bộ module, nhưng trên thực tế rất hiếm khi chạy thành công.

Để hình dung rõ sự hữu ích của OllyFlow, hãy quan sát đồ thị ở **Hình 2-9** và đối chiếu nó với đoạn mã assembly tương đối đơn giản đã sinh ra đồ thị đó:

```asm
76f86878:
    MOV EAX, DWORD PTR DS:[76FE7E54]    ; ①
    TEST AL, 1
    JE ntdll.76F8689B
76f86881:
    MOV EAX, DWORD PTR FS:[18]          ; ②
    MOV EAX, DWORD PTR DS:[EAX+30]
    OR DWORD PTR DS:[EAX+68], 2000000
    MOV EAX, DWORD PTR DS:[76FE66E0]
    OR DWORD PTR DS:[EAX], 1
    JMP ntdll.76F868B2
76f8689b:
    TEST EAX, 8000                      ; ③
    JE ntdll.76F868B2
76f868a2:
    MOV EAX, DWORD PTR FS:[18]          ; ④
    MOV EAX, DWORD PTR DS:[EAX+30]
    OR DWORD PTR DS:[EAX+68], 2000000
76f868b2:
    MOV AL, 1                           ; ⑤
    RETN
```

Có đúng năm khối hộp trong **Hình 2-9**, và chúng ánh xạ tương ứng với năm mảnh của hàm này. Hàm bắt đầu tại khối ①, và nó sẽ rơi thẳng xuống khối ② nếu phép rẽ nhánh không thỏa điều kiện, hoặc nhảy sang khối ③ nếu phép rẽ nhánh thành công. Sau khi khối ② thực thi xong, nó nhảy thẳng tới khối ⑤, nơi kết thúc và trả về khỏi hàm. Sau khi khối ③ chạy xong, nó hoặc rơi xuống khối ④ hoặc rẽ nhánh thẳng tới khối ⑤ để thoát hàm. Sau khi khối ④ thực thi, luồng chảy tự nhiên xuống thẳng khối ⑤. Hàm này thực sự làm nhiệm vụ gì không quan trọng để hiểu OllyFlow; lúc này, bạn chỉ cần tập trung quan sát cách mã hợp ngữ tuyến tính ánh xạ lên đồ thị trực quan.

:::concept Giải nghĩa Kỹ thuật: Đồ thị Luồng điều khiển (Control Flow Graph — CFG)
**Control Flow Graph (CFG)** là mô hình biểu diễn bằng đồ thị có hướng cho mọi con đường thực thi khả dĩ bên trong một hàm. Cấu trúc của CFG gồm hai thành phần:
- **Khối cơ bản (Basic Block — các nút hộp):** Một chuỗi lệnh liên tiếp chỉ có **một điểm vào duy nhất** ở lệnh đầu tiên và **một điểm ra duy nhất** ở lệnh cuối cùng (thường là lệnh rẽ nhánh `JE`/`JNZ`, nhảy vô điều kiện `JMP`, hoặc trả về `RET`). Một khi CPU đã bước vào lệnh đầu của khối cơ bản, chắc chắn mọi lệnh trong khối đó sẽ chạy tuần tự không đứt đoạn cho tới lệnh cuối.
- **Cạnh có hướng (Directed Edges — các mũi tên):** Biểu diễn luồng chuyển điều khiển giữa các khối cơ bản: nhánh đúng (mũi tên xanh), nhánh sai / rơi xuống kế tiếp — *fall-through* (mũi tên đỏ), và nhảy vô điều kiện (mũi tên xanh dương).

Nhờ CFG, cấu trúc lập trình bậc cao hiện ra tức thì về mặt hình học: một khối rẽ hai nhánh rồi hội tụ lại chính là `if / else`; một mũi tên vòng ngược từ khối dưới lên khối phía trên là vòng lặp `while / for`. Đây là nền tảng của mọi trình dịch ngược hiện đại (x64dbg Graph View, IDA Pro, Ghidra, Binary Ninja).
:::

---

## Vá một câu lệnh `if()`

Nếu bạn cảm thấy đã sẵn sàng xắn tay áo thực hành ngay với OllyDbg, hãy đọc tiếp. Truy cập `https://www.nostarch.com/gamehacking/`, tải bộ tệp tài nguyên của cuốn sách, lấy tệp `BasicDebugging.exe` và chạy nó lên. Thoạt nhìn, bạn sẽ thấy nó giống trò chơi *Pong* kinh điển. Trong phiên bản *Pong* này, quả bóng sẽ **tàng hình** đối với bạn mỗi khi nó bay sang phần màn hình của đối thủ. Nhiệm vụ của bạn là vô hiệu hóa tính năng này để lúc nào cũng nhìn thấy quả bóng. Để giúp bạn thực hành thuận tiện hơn, tôi đã thiết kế tựa game tự động chơi hoàn toàn (*autonomous*). Bạn không cần phải điều khiển chơi game — chỉ cần hack thôi.

---

## Lời kết (Closing Thoughts)

OllyDbg là một "con quái vật" phức tạp hơn Cheat Engine rất nhiều, nhưng cách học tốt nhất chính là bắt tay vào dùng thực tế, nên hãy lao vào và vọc vạch ngay đi! Bạn có thể bắt đầu bằng việc kết hợp các thao tác điều khiển đã học trong chương này với kỹ năng debug của mình để thử sức trên vài tựa game thực tế. Tuy nhiên, nếu chưa sẵn sàng thử thách với số phận ảo ngay, hãy thử giải quyết bài tập trong mục *"Vá một câu lệnh `if()`"* như một môi trường thực tập an toàn. Khi hoàn tất, hãy đọc tiếp sang Chương 3, nơi tôi sẽ giới thiệu **Process Monitor** và **Process Explorer** — hai công cụ vô giá trong giai đoạn trinh sát khi hack game.

Để bắt đầu bài thực hành, hãy attach OllyDbg vào game `BasicDebugging.exe`. Tiếp theo, đưa cửa sổ CPU vào module chính (tìm tệp `.exe` trong danh sách **Modules** rồi nhấp đúp vào nó) và dùng tính năng **Referenced text strings** để tìm chuỗi văn bản được hiển thị khi quả bóng bị ẩn. Sau đó, nhấp đúp vào chuỗi đó để nhảy tới đoạn mã gọi nó và phân tích vùng mã xung quanh cho đến khi bạn tìm ra câu lệnh `if()` quyết định việc có ẩn quả bóng hay không. Cuối cùng, sử dụng tính năng vá mã (code-patching), hãy sửa câu lệnh `if()` đó để quả bóng luôn luôn được vẽ lên màn hình. Như một phần thưởng thêm, bạn có thể thử dùng OllyFlow để vẽ đồ thị cho hàm này nhằm hiểu rõ hơn chính xác những gì nó đang làm. *(Gợi ý: Câu lệnh `if()` kiểm tra xem tọa độ x của quả bóng có nhỏ hơn `0x140` hay không. Nếu nhỏ hơn, nó nhảy tới đoạn mã vẽ quả bóng. Nếu không, nó vẽ khung cảnh mà không có quả bóng. Nếu bạn có thể sửa `0x140` thành, chẳng hạn, `0xFFFF`, quả bóng sẽ không bao giờ bị ẩn nữa.)*

:::modern2026 Giá trị Trường tồn của Tư duy Debug và Biểu thức Điều kiện | status=valid
Mặc dù công cụ OllyDbg đã lùi vào lịch sử, **100% kiến thức cốt lõi và phương pháp luận trong Chương 2 vẫn còn nguyên giá trị vào năm 2026** khi bạn thao tác trên **x64dbg** (hoặc các trình gỡ lỗi hiện đại khác):
- **Tư duy Breakpoint & Trace:** Cơ chế chọn giữa Software Breakpoint (`F2`), Hardware Breakpoint (4 thanh ghi `DR0`–`DR3`), Memory Breakpoint, Conditional Breakpoint và Conditional Trace hoàn toàn giống nhau. Trên x64dbg, các lệnh dòng lệnh (`bp`, `bc`, `bpx`, `Trace into/over`, `SetCondition`) kế thừa trực tiếp từ thiết kế của OllyDbg.
- **Biểu thức Điều kiện:** Cách viết biểu thức lọc ngữ cảnh (như đọc cấu trúc mảng `[RAX+RCX*0x90+0x50]` hoặc kiểm tra opcode tại con trỏ lệnh) vẫn là kỹ năng sống còn để không bị ngợp trong hàng triệu lệnh thực thi mỗi giây — chỉ khác ở chỗ bạn nâng cấp tên thanh ghi từ 32-bit (`EAX`, `ECX`, `EIP`) sang 64-bit (`RAX`, `RCX`, `RIP`) và con trỏ `QWORD` (8 byte).
- **Kỹ thuật Trinh sát Luồng thực thi:** Phương pháp dò `All intermodular calls` (như `PeekMessage`, `recv`, `WSARecv`) để tìm vòng lặp chính/vòng lặp mạng, kết hợp đọc **Call Stack**, **Patching** chú ý kích thước byte/`NOP` và đọc **CFG** là nền tảng bất biến cho mọi kỹ sư dịch ngược.
:::
