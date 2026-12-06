# Chương 1: Kiến trúc x86-64, Tập thanh ghi, Đánh địa chỉ & Mã hóa lệnh

Chương này tổng hợp và mở rộng toàn bộ nội dung nền tảng từ Chương 1, 2 và 3 trong chuyên luận *Optimizing Subroutines in Assembly Language* của Agner Fog. Trước khi đụng vào từng chu kỳ xung nhịp (clock cycle) hay đường ống thực thi (pipeline), người lập trình tối ưu cần xác định rõ **khi nào nên và không nên viết hợp ngữ**, xây dựng **kỷ luật kiểm thử** để tránh các lỗi chí mạng ở tầng máy, chọn đúng **trình hợp dịch (assembler)**, và nắm vững đến từng bit **tập thanh ghi x86-64**, **các chế độ đánh địa chỉ 64-bit** cùng **cấu trúc mã hóa lệnh (instruction encoding)**.

---

## 1.1. Khi nào nên — và không nên — viết Assembly?

Trong bộ năm tài liệu kinh điển về tối ưu hóa của Agner Fog (gồm: *1. Optimizing software in C++*, *2. Optimizing subroutines in assembly language*, *3. Microarchitecture of Intel, AMD, and VIA CPUs*, *4. Instruction tables*, và *5. Calling conventions*), cuốn sách này giữ vai trò cầu nối giữa phần mềm bậc cao và phần cứng vi kiến trúc. Agner Fog mở đầu bằng một cảnh báo thẳng thắn: lập trình hợp ngữ khó hơn rất nhiều so với ngôn ngữ bậc cao — **tạo ra lỗi thì cực kỳ dễ, còn truy tìm lỗi lại vô cùng gian nan**.

### 12 lý do chính đáng để học và sử dụng Assembly

Dù tỷ trọng mã viết tay bằng hợp ngữ trong các dự án hiện đại đã giảm mạnh so với thập niên 1990, kỹ năng đọc hiểu và viết Assembly vẫn mang lại giá trị chiến lược trong 12 bối cảnh sau:

1. **Nền tảng giáo dục và tư duy hệ thống**: Hiểu cách vi xử lý và trình biên dịch vận hành ở cấp lệnh máy giúp bạn dự đoán chính xác kỹ thuật viết code C/C++ nào hiệu quả nhất, hiểu bản chất của mọi cấu trúc ngôn ngữ bậc cao và truy vết những lỗi khó lường.
2. **Gỡ lỗi và kiểm chứng trình biên dịch (Debugging & Verifying)**: Đọc mã hợp ngữ trình biên dịch sinh ra hoặc cửa sổ disassembly trong trình gỡ lỗi là cách duy nhất để xác minh xem trình biên dịch đã thực sự tối ưu hóa vòng lặp như kỳ vọng hay chưa.
3. **Phát triển trình biên dịch và công cụ hệ thống**: Không thể xây dựng trình biên dịch (compiler), trình gỡ lỗi (debugger), trình biên dịch động (JIT) hay công cụ phân tích hiệu năng (profiler) nếu thiếu hiểu biết sâu về hợp ngữ.
4. **Hệ thống nhúng (Embedded Systems)**: Các vi điều khiển hoặc hệ thống nhúng tài nguyên hạn chế đôi khi bắt buộc phải dùng hợp ngữ để ép chặt cả tốc độ lẫn kích thước mã.
5. **Trình điều khiển phần cứng và mã hệ thống (Drivers & System Code)**: Truy cập cổng phần cứng I/O, thanh ghi điều khiển hệ thống (`CR0–CR8`, `MSR`) truyền thống vốn cần hợp ngữ. Tuy nhiên, ngày nay đa số thao tác này đã có thể thực hiện từ C/C++ thông qua **hàm nội tại (compiler intrinsics)**.
6. **Mã tự biến đổi (Self-Modifying Code / Mini-JIT)**: Nhìn chung không được khuyến khích vì phá vỡ hiệu quả của bộ nhớ đệm lệnh (Instruction Cache) và gây phạt xả đường ống (pipeline flush). Tuy vậy, kỹ thuật này vẫn hữu ích trong các trình biên dịch JIT nhỏ (chẳng hạn phần mềm toán học biên dịch biểu thức do người dùng nhập để tính hàng triệu lần).
7. **Tối ưu hóa kích thước mã cho bộ nhớ đệm (Code Size for Cache)**: Dù RAM và ổ cứng rất rẻ, dung lượng **L1 Instruction Cache (I-cache)** và **bộ nhớ đệm vi thao tác (µop cache / DSB)** vẫn cực kỳ eo hẹp. Thu gọn một vòng lặp nóng (hot loop) để nó nằm gọn trong µop cache có thể tăng tốc đáng kể.
8. **Tối ưu tốc độ và gỡ rào cản cho trình biên dịch**: Các trình biên dịch C++ hàng đầu như GCC và Clang thường tối ưu tốt hơn cả lập trình viên hợp ngữ giàu kinh nghiệm. Dù vậy, trình biên dịch vẫn thường bị cản trở bởi **nhập nhằng con trỏ (pointer aliasing)**, **vấn đề căn chỉnh bộ nhớ (alignment)**, hoặc **cơ chế xử lý ngoại lệ (exception handling)** khiến nó không dám tự động vector hóa (auto-vectorize). Đọc mã Assembly sinh ra giúp bạn phát hiện đúng rào cản đó và tháo gỡ bằng các chỉ thị biên dịch (`__restrict`, `alignas`, `noexcept`).
9. **Khai thác thanh ghi và lệnh vector SIMD**: Hợp ngữ mở khóa toàn bộ sức mạnh xử lý song song dữ liệu (SSE, AVX2, AVX-512), dù trong phần lớn trường hợp dùng Intrinsics hoặc thư viện Vector Class (VCL) sẽ hiệu quả và bảo trì tốt hơn.
10. **Xây dựng thư viện hàm dùng chung (Function Libraries)**: Chi phí đầu tư thời gian tối ưu bằng hợp ngữ trở nên xứng đáng khi hàm đó nằm trong thư viện cốt lõi (`memcpy`, mật mã học, codec video/audio, đại số tuyến tính BLAS) được hàng nghìn chương trình gọi lặp lại.
11. **Giải quyết bài toán tương thích ABI**: Có thể viết các lớp chuyển tiếp (shim/thunk) hoặc hàm có nhiều điểm vào (multiple entry points) bằng hợp ngữ để kết nối các trình biên dịch hoặc quy ước gọi hàm khác nhau. (Lưu ý: hợp ngữ không thể hóa giải sự khác biệt về tập lệnh phần cứng hoặc lời gọi hệ thống của hệ điều hành).
12. **Dịch ngược (Reverse Engineering)**: Phân tích hành vi mã máy khi không có mã nguồn (lưu ý khía cạnh pháp lý về bản quyền và quyền dịch ngược vì mục đích tương thích liên thông — interoperability).

### 9 lý do KHÔNG nên viết Assembly

Trước khi mở trình hợp dịch, hãy cân nhắc 9 bất lợi nghiêm trọng sau:

1. **Thời gian phát triển quá cao**: Viết, kiểm thử và tinh chỉnh hợp ngữ tốn gấp nhiều lần thời gian so với C/C++.
2. **Độ tin cậy và an toàn thấp**: Trình hợp dịch **không kiểm tra** việc tuân thủ quy ước gọi hàm (ABI), không kiểm tra bạn đã lưu thanh ghi callee-saved chưa, cũng không kiểm tra số lượng lệnh `PUSH` và `POP` có khớp nhau trên mọi nhánh rẽ hay không.
3. **Khó gỡ lỗi và kiểm chứng**: Không có hệ thống kiểu dữ liệu chặt chẽ, một lỗi nhỏ về con trỏ hoặc thanh ghi có thể làm hỏng dữ liệu ở một vùng hoàn toàn khác của chương trình.
4. **Khó bảo trì**: Hợp ngữ dễ trượt thành "mã mì ống" (spaghetti code) đầy mẹo vặt khó hiểu nếu thiếu kỷ luật tài liệu hóa và chia module.
5. **Mã hệ thống đã có Intrinsics**: Truy cập `CPUID`, `RDTSC`, thanh ghi điều khiển hay thao tác nguyên tử (atomic) đều đã có intrinsic chuẩn trong C/C++.
6. **Mã SIMD ứng dụng đã có Intrinsics và Vector Class**: Không cần viết hợp ngữ thuần chỉ để tận dụng lệnh SIMD.
7. **Khả năng di chuyển đa nền tảng kém**: Hợp ngữ gắn chặt vào một kiến trúc ISA (x86-64) và thường phụ thuộc cả ABI hệ điều hành; trong khi mã C++ dùng intrinsics có thể biên dịch lại trên mọi nền tảng x86/x86-64 (Windows, Linux, macOS).
8. **Trình biên dịch hiện đại đã rất thông minh**: GCC, Clang, MSVC và Intel Compiler ngày nay có mô hình chi phí vi kiến trúc rất tinh vi cho lập lịch lệnh (instruction scheduling) và cấp phát thanh ghi.
9. **Mất khả năng tối ưu liên thủ tục và toàn chương trình (IPO / WPO)**: Đây là điểm thường bị bỏ qua nhất. Một hàm viết bằng hợp ngữ rời bắt buộc phải đóng gói thành giao diện gọi hàm chuẩn tuân theo ABI. Điều này **chặn đứng** hàng loạt phép tối ưu cực mạnh của trình biên dịch như: **nội tuyến hóa hàm (function inlining)**, **cấp phát thanh ghi xuyên hàm**, **lan truyền hằng số (constant propagation)**, **loại bỏ biểu thức con chung (CSE) xuyên hàm**, và **lập lịch lệnh xuyên ranh giới hàm**. Một hàm C++ nhỏ dùng intrinsics có thể được inline thẳng vào vòng lặp gọi nó và chạy nhanh hơn bản viết tay bằng Assembly thuần!

> **Phạm vi hệ điều hành**: Kiến trúc x86/x86-64 bao phủ DOS/Windows 3.x (16-bit), cùng các hệ điều hành 32-bit và 64-bit hiện đại gồm Windows, Linux, FreeBSD/OpenBSD/NetBSD và macOS trên nền Intel. Toàn bộ nhóm hệ điều hành giống UNIX (Linux, BSD, macOS) dùng chung **System V AMD64 ABI** với chỉ vài khác biệt rất nhỏ (như dấu gạch dưới `_` trước tên hàm trên macOS).

---

## 1.2. Chiến lược chuẩn bị, Kiểm thử & 20 bẫy lập trình Assembly

### Danh mục quyết định trước khi viết dòng lệnh đầu tiên

Agner Fog đề ra bộ nguyên tắc thực chiến nhằm tránh lãng phí công sức tối ưu sai chỗ:

- **Không bao giờ viết toàn bộ chương trình bằng Assembly**: Viết phần lớn bằng C/C++ (hai ngôn ngữ ghép nối mượt nhất với hợp ngữ), chỉ cô lập đúng điểm nóng tiêu tốn nhiều CPU nhất.
- **Đo đạc bằng Profiler trước**: Kiểm tra xem nút cổ chai nằm ở CPU, băng thông RAM, truy xuất tệp tin hay mạng. Tối ưu lệnh CPU hoàn toàn vô nghĩa nếu chương trình đang chờ đĩa cứng hoặc cache miss.
- **Viết và tối ưu tối đa bằng C++ trước**: Sau khi áp dụng đủ kỹ thuật tối ưu ở tầng C++, hãy xuất mã Assembly từ trình biên dịch (`-O3 -S` hoặc `/FA`) để khảo sát. Chỉ viết tay hợp ngữ khi bạn thấy rõ trình biên dịch sinh mã kém tối ưu và có dư địa cải thiện thực sự.
- **Xác định rõ mô hình đóng gói & đa luồng**: Quyết định làm thư viện tĩnh (`.lib`/`.a` — nhanh hơn) hay thư viện động (`.dll`/`.so` — gọi được từ ngôn ngữ khác); bảo đảm an toàn đa luồng (mọi trạng thái giữ qua các lần gọi phải lưu trong đối tượng lớp C++ hoặc bộ đệm riêng từng luồng do caller truyền vào); quyết định cơ chế **tự động phân phối theo CPU (CPU dispatching)** nếu cần hỗ trợ cả máy cũ lẫn tập lệnh mới như AVX2/AVX-512.
- **Lưu trữ bộ công cụ cùng mã nguồn**: Cất giữ phiên bản trình biên dịch, trình hợp dịch và kịch bản build kèm dự án để tránh đứt gãy bảo trì vài năm sau.

### Chiến lược Kiểm thử Hai mục đích (Test Harness)

Thay vì nhúng ngay đoạn mã hợp ngữ vào ứng dụng lớn để chạy thử, hãy cô lập nó thành một module có giao diện rõ ràng và viết một **chương trình kiểm thử độc lập (test harness)** phục vụ đồng thời hai mục tiêu:

1. **Kiểm chứng tính đúng đắn (Correctness Verification)**:
   - *Kiểm thử hộp trắng (White-box testing)*: Thiết kế các bộ dữ liệu đầu vào có chủ đích để đi qua **100% nhánh rẽ**, mọi trường hợp biên (mảng rỗng, độ dài lẻ/chẵn không chia hết cho kích thước vector, giá trị âm/0/`INT_MIN`) và cả dữ liệu bất hợp lệ để xác nhận xử lý lỗi.
   - *Kiểm thử hộp đen (Black-box / Fuzz testing)*: Đẩy một luồng cực dài dữ liệu sinh ngẫu nhiên (từ bộ sinh số ngẫu nhiên tốt) qua cả bản cài đặt C++ tham chiếu lẫn bản Assembly rồi đối chiếu từng bit kết quả. Phương pháp này cực kỳ hiệu quả để tóm các lỗi hiếm gặp.
2. **Đo lường hiệu năng cô lập (Reproducible Benchmarking)**:
   - Tách khỏi giao diện đồ họa, thao tác tệp và tác vụ nền để phép đo chu kỳ CPU có độ lặp lại cao.
   - **Lưu ý quan trọng về độ ngẫu nhiên của dữ liệu đo tốc độ**: Trong mã chứa nhiều lệnh rẽ nhánh (`if`/`switch`), phần lớn thời gian CPU có thể bị đốt vào **dự đoán sai nhánh (branch misprediction)**. Dữ liệu đầu vào quá đều đặn (toàn 0 hoặc đã sắp xếp) sẽ cho con số ảo lạc quan, còn dữ liệu ngẫu nhiên hoàn toàn có thể xấu hơn thực tế. Hãy tinh chỉnh độ ngẫu nhiên sao cho phản ánh đúng phân bố dữ liệu thật của ứng dụng.

### 20 bẫy lập trình Assembly kinh điển & Bẫy đặc thù trên x86-64

Dưới đây là danh sách tổng hợp đầy đủ 20 lỗi phổ biến nhất mà Agner Fog đúc kết, bổ sung phân tích chuyên sâu về các bẫy vi kiến trúc trên x86-64:

| # | Cạm bẫy thường gặp | Hậu quả & Cách phòng tránh |
| :-: | :--- | :--- |
| 1 | **Quên bảo toàn thanh ghi Callee-saved** | Phá hỏng dữ liệu của hàm gọi (như `RBX`, `RBP`, `R12–R15`, và trên Windows x64 còn cả `RDI`, `RSI`, `XMM6–XMM15`). Lưu ở phần đầu hàm (prolog) và khôi phục theo **thứ tự `POP` đảo ngược** ở cuối hàm (epilog). |
| 2 | **Lệch cặp `PUSH` / `POP` qua nhánh rẽ** | Nếu một nhánh nhảy thoát thẳng tới `RET` mà bỏ qua `POP`, lệnh `RET` sẽ bật nhầm giá trị thanh ghi cũ làm địa chỉ trả về và nhảy vào vùng nhớ rác (crash tức thì). |
| 3 | **Ghi đè thanh ghi trình biên dịch dành riêng** | Trong inline assembly, sửa `EBP`/`RBP` (frame pointer) hoặc `EBX` (PIC base ở 32-bit) có thể làm sập mã C++ bao quanh. |
| 4 | **Đánh địa chỉ tương đối theo `ESP`/`RSP` sai sau `PUSH`** | Mỗi lệnh `PUSH` làm giảm `RSP` đi 8 byte (4 byte trên 32-bit). Nếu bạn đã `mov [esp+4], edi` rồi `push ebp; push ebx`, thì `[esp+4]` lúc này trỏ tới `ebp` chứ không còn là `edi` nữa! |
| 5 | **Nhầm lẫn Giá trị và Địa chỉ giữa NASM và MASM** | Trong NASM, `mov eax, MyVar` lấy **địa chỉ**, còn `mov eax, [MyVar]` lấy **giá trị**. Ngược lại, trong MASM, `mov eax, MyVar` lấy **giá trị**, phải viết `mov eax, offset MyVar` hoặc `lea eax, MyVar` để lấy địa chỉ — thậm chí `mov ebx, [100]` trong MASM vẫn là hằng số `100`, phải viết `ds:[100]` mới là truy cập ô nhớ! |
| 6 | **Vi phạm quy ước gọi hàm (Calling Convention)** | Sai thứ tự tham số, nhầm thanh ghi truyền tham số, hoặc nhầm bên dọn stack (caller vs callee). |
| 7 | **Quên `extern "C"` và trang trí tên (Name Mangling)** | Linker báo lỗi `unresolved external symbol` vì trình biên dịch C++ mã hóa kiểu tham số vào tên hàm. Nhớ thêm dấu `_` đứng trước trên Windows 32-bit và macOS 32/64-bit. |
| 8 | **Quên lệnh `RET` trước `ENDP`** | Chỉ thị `ENDP` của MASM chỉ kết thúc khối khai báo cho assembler; thiếu `RET`, CPU sẽ chạy xuyên thẳng (fall-through) sang hàm kế tiếp trong bộ nhớ. |
| 9 | **Quên căn chỉnh Stack 16-byte trước `CALL`** | Mọi ABI 64-bit (và 32-bit Linux/macOS hiện đại) yêu cầu `RSP % 16 == 0` ngay trước lệnh `CALL`. Vi phạm sẽ gây ngoại lệ `#GP` / `SIGSEGV` khi hàm được gọi thực thi lệnh SSE căn chỉnh (`MOVAPS`/`MOVDQA`). |
| 10 | **Quên 32-byte Shadow Space trên Windows x64** | Trước **mọi** lệnh `CALL` trên Windows x64 (kể cả hàm 0 tham số), caller phải cấp phát sẵn 32 byte trống trên đỉnh stack để callee tự do ghi đè. |
| 11 | **Trộn lẫn ABI Windows x64 và Linux x64** | Hai hệ điều hành dùng khác hoàn toàn thanh ghi tham số, thanh ghi callee-saved, shadow space và red zone (chi tiết ở Chương 2). |
| 12 | **Quên dọn ngăn xếp dấu phẩy động x87** | Mọi thanh ghi `ST(0)–ST(7)` đã đẩy vào phải được rút sạch (ví dụ `FSTP ST(0)`) trước khi `RET` (trừ `ST(0)` nếu trả về kết quả), nếu không ngăn xếp x87 sẽ tràn sau nhiều lần gọi và nổ lỗi ở tận nơi khác. |
| 13 | **Quên lệnh `EMMS` sau khi dùng MMX** | Thanh ghi `MM0–MM7` dùng chung vật lý với `ST(0)–ST(7)`; quên `EMMS` trước `CALL`/`RET` khiến mọi phép tính x87 sau đó ra `NaN`. |
| 14 | **Quên lệnh `VZEROUPPER` sau khi dùng `YMM`/`ZMM`** | Chuyển từ mã AVX (VEX/EVEX) sang mã SSE cổ điển (non-VEX) mà nửa trên thanh ghi `YMM` vẫn còn "bẩn" (dirty upper state) sẽ gây phạt chuyển trạng thái (AVX-SSE transition penalty) rất nặng trên nhiều thế hệ CPU Intel. |
| 15 | **Quên xóa cờ hướng `DF` bằng `CLD`** | Nếu có dùng `STD` cho lệnh chuỗi chạy ngược, bắt buộc phải khôi phục `CLD` trước khi `CALL` hoặc `RET`. |
| 16 | **Nhầm phép so sánh có dấu và không dấu** | Số không dấu (unsigned) dùng `JB`/`JAE`/`JA`/`JBE` (*Below/Above*); số có dấu (signed) dùng `JL`/`JGE`/`JG`/`JLE` (*Less/Greater*). |
| 17 | **Quên nhân hệ số kích thước phần tử mảng (Scale)** | Phần tử `int` 4 byte tại chỉ số `rbx` phải là `[base + rbx*4]`, không phải `[base + rbx]`. |
| 18 | **Tràn biên mảng (Off-by-one)** | Mảng `n` phần tử có chỉ số từ `0` đến `n - 1`; ghi lố 1 phần tử có thể đè địa chỉ trả về trên stack hoặc metadata heap. |
| 19 | **Dùng lệnh `LOOP` khi `ECX`/`RCX = 0`** | Lệnh `LOOP` giảm bộ đếm trước rồi mới kiểm tra bằng 0; nếu đầu vào bằng 0 nó sẽ quay vòng tới $2^{32}$ (hoặc $2^{64}$) lần! (Ngoài ra `LOOP` cũng chậm trên CPU hiện đại — hãy dùng `dec`/`sub` + `jnz`). |
| 20 | **Đọc cờ nhớ `CF` sau lệnh `INC` hoặc `DEC`** | `INC` và `DEC` **không cập nhật cờ Carry (`CF`)**! Không bao giờ dùng `ADC`, `SBB`, `JC`, `JBE`, `SETA` ngay sau `INC`/`DEC`; hãy dùng `ADD r, 1` và `SUB r, 1` thay thế. |

Dưới đây là minh họa kinh điển cho **Bẫy #2 (Lệch `PUSH`/`POP`)** và **Bẫy #5 (Giá trị vs Địa chỉ giữa NASM và MASM)**:

```nasm
; Ví dụ 2.1: Lỗi lệch cặp PUSH / POP qua nhánh rẽ
push rbx
test ecx, ecx
jz   Finished          ; NGUY HIỂM: nhảy thẳng qua lệnh pop rbx!
; ... thân hàm ...
pop  rbx
Finished:              ; SAI! Nhãn Finished phải đặt TRƯỚC lệnh pop rbx
ret                    ; Khi ecx == 0, RET sẽ bật giá trị rbx cũ làm địa chỉ nhảy!
```

```nasm
; Ví dụ 2.3: So sánh cách hiểu Giá trị và Địa chỉ giữa NASM và MASM
section .data
MyVariable  dd  0          ; Khai báo biến 32-bit

section .text
; --- Cú pháp NASM (nhất quán: luôn có [] khi giải tham chiếu bộ nhớ) ---
mov eax, [MyVariable]      ; Đọc GIÁ TRỊ của MyVariable
mov eax, MyVariable        ; Lấy ĐỊA CHỈ của MyVariable (32-bit)
lea rax, [rel MyVariable]  ; Lấy ĐỊA CHỈ 64-bit RIP-relative của MyVariable
mov ebx, [rax]             ; Đọc giá trị thông qua con trỏ trong rax

; --- Cú pháp MASM (dễ gây nhầm lẫn vì bỏ qua [] cho nhãn biến) ---
; mov eax, MyVariable         ; Đọc GIÁ TRỊ của MyVariable (!)
; mov eax, offset MyVariable  ; Lấy ĐỊA CHỈ của MyVariable
; lea rax, MyVariable         ; Lấy ĐỊA CHỈ của MyVariable
; mov ebx, [100]              ; Nạp HẰNG SỐ 100 dù có dấu ngoặc vuông (!)
; mov ebx, ds:[100]           ; Phải ghi rõ segment mới đọc từ địa chỉ 100
```

Ngoài 20 bẫy trên, trên kiến trúc x86-64 hiện đại cần đặc biệt cảnh giác thêm **hai bẫy thanh ghi tinh vi**:

- **Bẫy mở rộng 0 từ 32-bit lên 64-bit (32-bit Zero-Extension Trap)**: Mọi lệnh ghi vào thanh ghi 32-bit (ví dụ `mov eax, 1`, `add ecx, 1`, `xor edx, edx`) sẽ **tự động xóa trắng 32 bit cao (bit 32–63) về 0**. Nếu bạn đang giữ một con trỏ 64-bit trong `RAX` hay một số âm 64-bit đã mở rộng dấu trong `RCX` mà lỡ chạy phép toán 32-bit lên `EAX`/`ECX`, nửa trên 32 bit sẽ lập tức bị xóa sạch thành 0 (gây hỏng con trỏ hoặc biến số âm `-1` thành `0x00000000FFFFFFFF` = +4,294,967,295).
- **Bẫy tắc nghẽn thanh ghi một phần (Partial Register Stall / False Dependency)**: Ngược lại, khi ghi vào thanh ghi **8-bit hoặc 16-bit** (`AL`, `AH`, `AX`, `R8B`, `R8W`), 48 hoặc 56 bit cao của thanh ghi 64-bit được giữ nguyên. CPU buộc phải duy trì một **phụ thuộc dữ liệu giả (false dependency)** vào giá trị cũ của thanh ghi đó — và trên một số vi kiến trúc cũ hơn của Intel, đọc lại toàn bộ thanh ghi `EAX`/`RAX` ngay sau khi ghi `AL`/`AX`/`AH` sẽ buộc CPU phải chèn thêm vi thao tác hợp nhất (merging µop) hoặc dừng đường ống (partial register stall). Giải pháp chuẩn mực là dùng lệnh nạp mở rộng 0 **`MOVZX`** (ví dụ `movzx eax, byte [rsi]`) hoặc xóa trắng trước bằng `xor eax, eax`.

---

## 1.3. So sánh các trình hợp dịch (Assemblers) & Tiêu chí lựa chọn

Một nỗi bất hạnh lịch sử của hệ sinh thái x86 là **không có một chuẩn cú pháp hợp ngữ duy nhất**. Mỗi trình hợp dịch phát triển một phương ngữ (dialect) khác nhau cho toán hạng, chỉ thị (directive) và hệ thống macro.

| Trình hợp dịch | Hệ điều hành & Định dạng tệp | Cú pháp | Đánh giá & Vị thế thực tế |
| :--- | :--- | :--- | :--- |
| **NASM** *(Netwide Assembler)* | Windows, Linux, BSD, macOS (`win32`, `win64`, `elf32`, `elf64`, `macho32`, `macho64`, `obj`) | Intel gọn gàng, nhất quán | **Lựa chọn đa nền tảng tốt nhất**. Mã nguồn mở, cập nhật nhanh các tập lệnh mới (AVX-512, AVX10, APX), macro mạnh mẽ. Agner Fog dùng NASM làm cú pháp chuẩn cho toàn bộ cuốn sách. |
| **YASM** | Tương tự NASM | Tương thích 100% NASM (và hỗ trợ thêm GAS) | Từng là bản viết lại dạng module của NASM, có thể dùng thay thế nhau ở tập lệnh cũ, nhưng **đã ngừng cập nhật từ năm 2014** — không hỗ trợ các mở rộng ISA hiện đại. |
| **GAS** *(GNU Assembler / `as`)* | Mọi nền tảng x86 (`ELF`, `Mach-O`, `COFF`/MinGW) | Mặc định **AT&T**; hỗ trợ `.intel_syntax noprefix` | Thuộc gói GNU Binutils, là backend mặc định cho GCC (và tương thích hoàn toàn với Clang). Cú pháp AT&T đảo ngược thứ tự toán hạng (`op src, dst`) và gắn tiền tố `%` cho thanh ghi, `$` cho hằng số — tiện cho máy sinh mã nhưng khó đọc với người. Khi bật `.intel_syntax noprefix`, chỉ phần lệnh theo kiểu Intel còn các chỉ thị (`.globl`, `.section`, `.p2align`) vẫn là GAS. |
| **MASM** *(Microsoft Macro Assembler / `ml`, `ml64`)* | Windows (`COFF`/`PE32`, `PE32+`, `OMF`) | Intel kiểu Microsoft | Tiêu chuẩn lịch sử trên Windows, đi kèm Visual Studio / WDK. Cú pháp lộn xộn do di sản từ thời 8086 (như bỏ `[]` khi đọc biến), bảo trì ở mức tối thiểu, không xuất được ELF/Mach-O, và `ml64` còn bỏ hỗ trợ nhiều lệnh bậc cao (`.if`, `invoke`). |
| **UASM** | Windows, Linux, macOS (`COFF`, `ELF`, `Mach-O`) | Tương thích MASM mở rộng | Hậu duệ nối tiếp từ Watcom WASM → JWASM → HJWASM → UASM. Giữ cú pháp MASM, bổ sung macro bậc cao mạnh mẽ cho cả 64-bit, tích hợp tốt như plugin cho Visual Studio IDE. |
| **FASM** *(Flat Assembler)* | Windows, Linux, đa nền tảng | Intel riêng biệt (không tương thích MASM/NASM) | Mã nguồn mở, đặc biệt ở chỗ được viết hoàn toàn bằng hợp ngữ, cực nhanh và gọn, cho phép tạo trực tiếp tệp thực thi PE/ELF không cần linker; tuy nhiên cú pháp riêng và việc tự viết bằng hợp ngữ làm tốc độ bảo trì chậm hơn. |

*(Hai công cụ cũ là **TASM** của Borland và **HLA** — High Level Assembler — đều đã lỗi thời và ngừng bảo trì; nhu cầu "hợp ngữ bậc cao" của HLA ngày nay được thay thế hoàn toàn bởi C++ kết hợp Intrinsics).*

### Đối chiếu nhanh cú pháp AT&T (GAS) và Intel (NASM)

Để đọc hiểu mã hợp ngữ từ cả tài liệu Intel/AMD, GDB lẫn trình biên dịch GCC/Clang, cần phân biệt rành mạch 4 điểm trái ngược sau:

```asm
; === Cú pháp Intel (NASM / MASM / tài liệu chính thức Intel & AMD) ===
; Thứ tự toán hạng:  LỆNH  ĐÍCH, NGUỒN
mov  eax, 0x20                  ; Đích là eax, hằng số không có tiền tố
add  rax, [rbx + rcx*4 + 0x10]  ; Địa chỉ bộ nhớ: [base + index*scale + disp]
mov  dword [rdi], 1             ; Chỉ rõ kích thước bằng từ khóa trước [...]

; === Cú pháp AT&T (GNU Assembler mặc định) ===
; Thứ tự toán hạng:  lệnh[hậu tố kích thước]  NGUỒN, ĐÍCH
movl $0x20, %eax                # Hằng số có tiền tố $, thanh ghi có tiền tố %
addq 0x10(%rbx, %rcx, 4), %rax  # Địa chỉ bộ nhớ: disp(base, index, scale)
movl $1, (%rdi)                 # Kích thước nằm ở hậu tố lệnh: b/w/l/q
```

### Tiêu chí lựa chọn thực chiến

1. **Ưu tiên số 1 — Không dùng Assembler rời nếu không bắt buộc**: Hãy bắt đầu bằng C++ cùng **Intrinsics** hoặc **Vector Class Library**. Trình biên dịch sẽ tự lo ABI, phân bổ thanh ghi và tối ưu xuyên hàm.
2. **Khi cần viết module Assembly độc lập đa nền tảng**: Chọn **NASM** vì cú pháp sạch sẽ, nhất quán, hỗ trợ mọi định dạng object file (Win64 COFF, Linux ELF64, macOS Mach-O64) và luôn theo sát các tập lệnh CPU mới nhất.
3. **Khi muốn tinh chỉnh trực tiếp mã do C++ compiler sinh ra**: Chọn trình hợp dịch đồng bộ với compiler đang dùng (GAS cho GCC/Clang, hoặc bật cờ `-masm=intel` khi xuất `.s`). Nếu cần chuyển đổi giữa các phương ngữ cú pháp hoặc giữa định dạng object file, công cụ `objconv` của Agner Fog có thể dịch ngược tệp đối tượng sang cú pháp NASM, MASM hoặc GAS tùy chọn.

---

## 1.4. Toàn cảnh Tập thanh ghi x86-64

Kiến trúc x86 đã tiến hóa qua ba kỷ nguyên: **16-bit** (8086 — 8 thanh ghi 16-bit `AX..SP`, bộ nhớ phân đoạn `CS/DS/ES/SS`), **32-bit** (IA-32 — mở rộng thành `EAX..ESP`, mô hình phẳng, bổ sung ngăn xếp x87 80-bit `ST(0)–ST(7)`, 8 thanh ghi `MM0–MM7` dùng chung vật lý với x87, và 8 thanh ghi vector 128-bit `XMM0–XMM7`), và đỉnh cao là **64-bit (x86-64 / AMD64 / Intel 64)**.

Bước nhảy sang 64-bit không chỉ mở rộng bề rộng dữ liệu và không gian địa chỉ lên 64 bit mà còn **nhân đôi số lượng thanh ghi đa dụng (từ 8 lên 16)** và **nhân đôi (rồi nhân bốn với AVX-512) số lượng thanh ghi vector**, giải phóng đáng kể áp lực tràn thanh ghi ra stack (register spilling) vốn kìm hãm hiệu năng suốt thời 32-bit.

### 16 Thanh ghi Đa dụng (General-Purpose Registers — GPRs)

| Thanh ghi 64-bit (bit 0–63) | Thanh ghi 32-bit (bit 0–31) | Thanh ghi 16-bit (bit 0–15) | Thanh ghi 8-bit cao (bit 8–15) | Thanh ghi 8-bit thấp (bit 0–7) | Ghi chú kiến trúc |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `RAX` | `EAX` | `AX` | `AH` | `AL` | Thanh ghi tích lũy (Accumulator), giá trị trả về |
| `RBX` | `EBX` | `BX` | `BH` | `BL` | Cơ sở (Base), callee-saved trên mọi ABI |
| `RCX` | `ECX` | `CX` | `CH` | `CL` | Bộ đếm dịch bit/chuỗi, tham số 1 (Win64) / 4 (SysV) |
| `RDX` | `EDX` | `DX` | `DH` | `DL` | Dữ liệu nhân/chia 128-bit (`RDX:RAX`), tham số |
| `RSI` | `ESI` | `SI` | *(không có)* | `SIL` | Chỉ số nguồn (Source Index); cần byte `REX` để dùng `SIL` |
| `RDI` | `EDI` | `DI` | *(không có)* | `DIL` | Chỉ số đích (Destination Index); cần byte `REX` để dùng `DIL` |
| `RBP` | `EBP` | `BP` | *(không có)* | `BPL` | Con trỏ khung (Frame Pointer, tùy chọn); cần `REX` cho `BPL` |
| `RSP` | `ESP` | `SP` | *(không có)* | `SPL` | Con trỏ ngăn xếp (Stack Pointer); cần `REX` cho `SPL` |
| `R8` | `R8D` | `R8W` | *(không có)* | `R8B` | Thanh ghi mở rộng 64-bit (cần `REX.R`/`REX.B`/`REX.X`) |
| `R9` | `R9D` | `R9W` | *(không có)* | `R9B` | Thanh ghi mở rộng 64-bit |
| `R10` | `R10D` | `R10W` | *(không có)* | `R10B` | Thanh ghi mở rộng 64-bit |
| `R11` | `R11D` | `R11W` | *(không có)* | `R11B` | Thanh ghi mở rộng 64-bit |
| `R12` | `R12D` | `R12W` | *(không có)* | `R12B` | Thanh ghi mở rộng 64-bit (lưu ý mã hóa trùng `RSP` ở `r/m=4`) |
| `R13` | `R13D` | `R13W` | *(không có)* | `R13B` | Thanh ghi mở rộng 64-bit (lưu ý mã hóa trùng `RBP` ở `r/m=5`) |
| `R14` | `R14D` | `R14W` | *(không có)* | `R14B` | Thanh ghi mở rộng 64-bit |
| `R15` | `R15D` | `R15W` | *(không có)* | `R15B` | Thanh ghi mở rộng 64-bit |

> **Ràng buộc phần cứng với `AH, BH, CH, DH`**: Bốn thanh ghi 8-bit cao này dùng chung mã 3-bit (`4, 5, 6, 7`) với `SPL, BPL, SIL, DIL` trong trường `ModR/M`. Do đó, **không thể sử dụng `AH/BH/CH/DH` trong bất kỳ lệnh nào có tiền tố `REX`** — ví dụ `mov ah, r8b` hoặc `add ah, sil` là bất hợp lệ ở cấp mã hóa và sẽ bị trình hợp dịch từ chối.

### Quy tắc Vàng về Ghi Thanh ghi Con (32-bit Zero-Extension vs 8/16-bit Preservation)

Một quy tắc bất đối xứng nhưng mang ý nghĩa sống còn trên x86-64:
- **Ghi vào thanh ghi 32-bit** luôn **xóa 32 bit cao (bit 32–63) về 0** (zero-extension ngầm định).
- **Ghi vào thanh ghi 16-bit hoặc 8-bit** giữ nguyên hoàn toàn các bit còn lại của thanh ghi 64-bit.

```nasm
; Ví dụ 3.1: Ảnh hưởng của lệnh ghi 64-bit, 32-bit, 16-bit và 8-bit lên RAX
mov  rax, 0x1111111111111111  ; rax = 0x1111111111111111
mov  eax, 0x22222222          ; rax = 0x0000000022222222  (32 bit cao BỊ XÓA VỀ 0!)
mov   ax, 0x3333              ; rax = 0x0000000022223333  (bit 16–63 giữ nguyên)
mov   al, 0x44                ; rax = 0x0000000022223344  (bit 8–63 giữ nguyên)
```

Tại sao kiến trúc sư AMD64 lại thiết kế bất nhất như vậy?
1. **Phá bỏ phụ thuộc giả (Breaking False Dependencies)**: Trên CPU thực thi ngoài thứ tự (Out-of-Order), nếu lệnh ghi 32-bit phải giữ lại 32 bit cao cũ, nó sẽ phải đọc giá trị cũ của thanh ghi 64-bit — tạo ra chuỗi phụ thuộc dữ liệu giả vào lệnh trước đó. Tự động xóa 32 bit cao về 0 giúp bộ đổi tên thanh ghi (register renamer) cấp hẳn một thanh ghi vật lý mới hoàn toàn độc lập! Chính vì vậy, để xóa 0 một thanh ghi 64-bit `RAX`, cách chuẩn và nhanh nhất luôn là **`xor eax, eax`** (chỉ tốn 2 byte mã máy, không cần byte `REX.W`, vẫn xóa sạch cả 64 bit của `RAX` và được nhận diện là *zeroing idiom* tốn 0 chu kỳ thực thi).
2. **Bảo toàn tương thích ngược**: Quy tắc này không thể áp dụng cho thanh ghi 8-bit và 16-bit vì sẽ phá vỡ hàng loạt phần mềm 16-bit và 32-bit cũ vốn dựa vào việc sửa `AL`/`AX` mà không làm mất phần cao của `EAX`.

### Toán hạng Tức thì (Immediate Operands) trên x86-64

Trên x86-64, **duy nhất lệnh `MOV`** (mã opcode `B8+rd` kèm `REX.W`, gọi là `MOVABS` trong GAS) có thể nạp một **hằng số tức thì đầy đủ 64-bit**. Mọi lệnh số học và logic khác (`ADD`, `SUB`, `AND`, `OR`, `XOR`, `CMP`, `IMUL`...) chỉ chấp nhận hằng số 8-bit hoặc 32-bit mở rộng dấu (sign-extended lên 64 bit), và hoàn toàn không hỗ trợ hằng số 16-bit mở rộng dấu:

```nasm
; Ví dụ 3.2: Toán hạng tức thì đầy đủ 64-bit và mở rộng dấu 32-bit
mov  rax, 0x1111111111111111  ; Hợp lệ: hằng số 64-bit đầy đủ (lệnh 10 byte)
mov  rax, -1                  ; Hằng số 32-bit sign-extended thành 0xFFFFFFFFFFFFFFFF (7 byte)
mov  eax, 0xFFFFFFFF          ; Hằng 32-bit zero-extended thành 0x00000000FFFFFFFF (5 byte!)
add  rax, 1                   ; Hằng 8-bit sign-extended (4 byte)
add  rax, 0x100               ; Hằng 32-bit sign-extended (7 byte)
add  eax, 0x100               ; Toán hạng 32-bit, kết quả tự zero-extend lên RAX (5 byte)
mov  rbx, 0x100000000         ; Cần hằng > 2^31 - 1 cho phép ADD? Phải nạp qua thanh ghi phụ!
add  rax, rbx                 ; Rồi cộng thanh ghi với thanh ghi
```

### Thanh ghi Vector SIMD (`XMM`, `YMM`, `ZMM`) và Thanh ghi Mặt nạ (`k0–k7`)

- **Ngăn xếp x87 & MMX (`ST(0)–ST(7)` / `MM0–MM7`)**: Vẫn tồn tại trên x86-64 (ngoại trừ trình điều khiển nhân Windows x64 cấm dùng x87/MMX), nhưng gần như đã bị thay thế hoàn toàn bởi SSE/AVX vì chậm và khó tối ưu.
- **Thanh ghi Vector 128/256/512-bit**:
  - **`XMM0–XMM15`** (128-bit): Bắt buộc có trên mọi CPU x86-64 (SSE2 là mức cơ sở của kiến trúc x86-64). Các lệnh số thực vô hướng (scalar `float`/`double` như `addss`, `mulsd`) chỉ dùng 32 hoặc 64 bit thấp nhất của thanh ghi `XMM`.
  - **`YMM0–YMM15`** (256-bit): Khả dụng khi cả CPU và hệ điều hành hỗ trợ AVX/AVX2. `XMMi` chính là 128 bit thấp của `YMMi`. Mọi lệnh AVX (mã hóa VEX) ghi vào `XMMi` đều **tự động xóa 128 bit cao của `YMMi` về 0** (và xóa lên tận 512 bit với `ZMMi`), còn lệnh SSE cũ (non-VEX) thì **giữ nguyên** các bit cao — đây chính là nguồn gốc gây phạt chuyển trạng thái AVX-SSE.
  - **`ZMM0–ZMM31`** (512-bit): Xuất hiện cùng tập lệnh **AVX-512**, tăng gấp đôi số thanh ghi vector lên 32 (`ZMM0–ZMM31`). Khi CPU hỗ trợ mở rộng **AVX-512VL** (*Vector Length Extensions*), các phần thấp 128-bit và 256-bit của nhóm mở rộng (`XMM16–XMM31` và `YMM16–YMM31`) cũng có thể sử dụng trực tiếp bằng mã hóa EVEX.
- **Thanh ghi Mặt nạ (`k0–k7` — Opmask Registers)**: AVX-512 bổ sung 8 thanh ghi mặt nạ chuyên dụng (`k0` đến `k7`, độ rộng 16-bit ở AVX-512F và mở rộng lên 64-bit ở AVX-512BW). Mỗi bit trong `k1–k7` điều khiển việc kích hoạt hoặc vô hiệu hóa từng làn (lane) phần tử trong phép toán vector theo hai chế độ: **hợp nhất (merge-masking: `{k1}`)** giữ nguyên giá trị cũ ở làn bị tắt, hoặc **xóa 0 (zero-masking: `{k1}{z}`)** điền 0 vào làn bị tắt. Riêng `k0` được mã hóa đặc biệt để biểu thị "không dùng mặt nạ" (tất cả làn đều hoạt động) nên không dùng làm mặt nạ ghi thực thụ.

### `RFLAGS`, `RIP` và Thanh ghi Đoạn (`FS`, `GS`)

- **`RFLAGS`** (64-bit, chỉ 32 bit thấp có ý nghĩa hiện tại): Chứa các cờ trạng thái số học (`CF` Carry, `PF` Parity, `AF` Adjust, `ZF` Zero, `SF` Sign, `OF` Overflow) mà mọi hàm có thể thay đổi tự do; cờ hướng chuỗi (`DF` — luôn phải trả về `0` bằng `CLD`); và các cờ hệ thống (`IF`, `IOPL`, `TF`...) không được sửa đổi ở không gian người dùng (Ring 3).
- **`RIP`** (64-bit Instruction Pointer): Con trỏ lệnh hiện hành. Không thể ghi trực tiếp bằng `MOV`, chỉ thay đổi qua lệnh rẽ nhánh/`CALL`/`RET`, nhưng ở chế độ 64-bit **có thể đọc gián tiếp thông qua chế độ đánh địa chỉ `RIP-relative`**.
- **Thanh ghi đoạn (Segment Registers)**: Mô hình phân đoạn bị vô hiệu hóa ở chế độ 64-bit (`CS`, `DS`, `ES`, `SS` có địa chỉ cơ sở buộc bằng 0). Duy nhất **`FS`** và **`GS`** còn giữ thanh ghi cơ sở 64-bit riêng (`MSR_FS_BASE`, `MSR_GS_BASE`) để hệ điều hành trỏ tới vùng nhớ cục bộ của luồng (Thread-Local Storage — `FS` trên Linux x86-64, `GS` trỏ tới TEB trên Windows x64 và TLS trên macOS). Tuyệt đối không tự ý thay đổi `FS`/`GS`.

---

## 1.5. Các Chế độ Đánh địa chỉ 64-bit & Mã Độc lập Vị trí (PIC)

Trong khi chế độ 16-bit bị trói bởi mô hình phân đoạn 64 KiB (`BX/BP + SI/DI`) và chế độ 32-bit tuy đã có mô hình phẳng nhưng lại thiếu khả năng đọc con trỏ lệnh `EIP` trực tiếp, thì chế độ 64-bit đã giải quyết triệt để bài toán đánh địa chỉ cho mã hiện đại.

> **Ghi chú lịch sử về PIC 32-bit (vì sao `CALL + POP` là kỹ thuật tồi)**: Để viết mã độc lập vị trí (PIC) cho thư viện `.so` ở 32-bit, cách duy nhất đọc `EIP` là dùng `CALL`. Tuy nhiên, mẹo cũ `call refpoint; refpoint: pop ecx` làm mất cân đối cặp `CALL`/`RET` khiến **Bộ đệm Ngăn xếp Trả về (Return Stack Buffer — RSB)** của CPU dự đoán sai hàng loạt lệnh `RET` phía sau! Cách đúng ở 32-bit (Ví dụ 3.5a) là gọi một hàm con nhỏ `get_thunk_ecx: mov ecx, [esp]; ret` để giữ cân bằng `CALL`/`RET`. Trên 64-bit, cơ chế `RIP-relative` đã loại bỏ hoàn toàn rắc rối này.

### 4 Chế độ Đánh địa chỉ trên x86-64

1. **Đánh địa chỉ tương đối theo `RIP` (`RIP-relative addressing`) — Ưu tiên số 1**:
   - Dùng độ lệch 32-bit có dấu (±2 GiB) cộng với địa chỉ lệnh kế tiếp (`RIP`).
   - Không thể kết hợp với thanh ghi cơ sở (base), thanh ghi chỉ số (index) hay thanh ghi đoạn khác.
   - **Lợi thế tuyệt đối**: Lệnh ngắn gọn hơn, hoàn toàn độc lập vị trí (PIC), không cần bộ nạp hệ điều hành vá lại địa chỉ (relocation) lúc tải chương trình, và an toàn 100% trên mọi hệ điều hành (Windows ASLR, Linux PIE, macOS).
   - *Lưu ý cú pháp*: MASM tự động sinh `RIP-relative` cho nhãn dữ liệu tĩnh; nhưng **NASM và GAS có thể mặc định sinh địa chỉ tuyệt đối 32-bit** nếu bạn không khai báo tường minh! Hãy luôn đặt `default rel` ở đầu tệp NASM hoặc viết `[mem + rip]` trong GAS Intel syntax.

```nasm
; Ví dụ 3.7: Đánh địa chỉ RIP-relative trên các trình hợp dịch khác nhau
; --- NASM ---
default rel
mov eax, [mem]          ; Tự động mã hóa thành [rip + disp32]

; --- MASM ---
; mov eax, [mem]        ; MASM mặc định sinh RIP-relative khi không có base/index

; --- GAS (Intel syntax) ---
; mov eax, [mem + rip]  ; Bắt buộc ghi rõ + rip
```

2. **Địa chỉ tuyệt đối 32-bit mở rộng dấu (`32-bit absolute addressing`)**:
   - Địa chỉ hằng 32-bit được mở rộng dấu thành 64-bit. Do đó chỉ hợp lệ nếu toàn bộ ảnh chương trình chắc chắn nằm dưới địa chỉ $2^{31}$ (`0x7FFFFFFF`, tức 2 GiB đầu tiên — hoặc trên `-2 GiB` cho mã nhân hệ điều hành).
   - Chỉ hoạt động trong tệp thực thi chính không bật PIE trên Linux/BSD; **không thể dùng trong thư viện động `.so`/`.dll`**, không an toàn trên Windows hiện đại (ASLR tải ảnh lên vùng địa chỉ cao), và **hoàn toàn thất bại trên macOS** (nơi vùng địa chỉ mặc định luôn vượt quá $2^{32}$).
   - Chỉ từng được tận dụng trong Linux non-PIE để đánh địa chỉ mảng tĩnh có chỉ số (`mov ebx, [abs intarray + rsi*4]`), ngoài ra không có lý do gì để dùng cho biến đơn.

3. **Địa chỉ tuyệt đối 64-bit (`64-bit absolute addressing` / `MOVABS`)**:
   - Chứa trọn vẹn địa chỉ ảo 64-bit (8 byte) ngay trong lệnh, không có base/index/segment.
   - Chỉ hỗ trợ duy nhất với lệnh `MOV` giữa ô nhớ trực tiếp và thanh ghi tích lũy `AL`/`AX`/`EAX`/`RAX` (ví dụ NASM: `mov eax, dword [qword a]`). MASM không hỗ trợ chế độ này.

4. **Đánh địa chỉ theo Thanh ghi Cơ sở + SIB (`[base + index*scale + disp]`)**:
   - Dùng cho biến trên Stack, thành viên `struct`/`class` và duyệt mảng động/tĩnh.
   - Gồm tối đa 4 thành phần:
     - **Base**: Bất kỳ thanh ghi đa dụng 64-bit nào (`RAX–R15`).
     - **Index**: Bất kỳ thanh ghi đa dụng 64-bit nào **ngoại trừ `RSP`** (vì mã 3-bit `100` trong `SIB.index` biểu thị "không có thanh ghi chỉ số").
     - **Scale**: Hệ số nhân của Index, chỉ nhận một trong 4 giá trị `1, 2, 4, 8`.
     - **Displacement**: Độ lệch hằng 8-bit hoặc 32-bit mở rộng dấu.
   - Ví dụ: `add eax, [rsp + rcx*4 + 8]`. (Luôn ưu tiên dùng thanh ghi 64-bit làm chỉ số/cơ sở thay vì thanh ghi 32-bit để tránh tiền tố đổi kích thước địa chỉ `67h`).

### Giải bài toán Đánh địa chỉ Mảng Tĩnh trên x86-64

Vì `RIP-relative` không thể kết hợp trực tiếp với thanh ghi chỉ số (`[rel A + rcx*4]` là bất hợp lệ ở cấp phần cứng!), Agner Fog đối chiếu 3 giải pháp cho vòng lặp C++ `for (int i = 0; i < 100; i++) b[i] = -a[i];`:

1. **Cách 1 (Chỉ Linux non-PIE < 2 GiB)**: Dùng `[abs A + rcx*4]` và `[abs B + rcx*4]`. Kém di động, hỏng với PIE/ASLR/macOS.
2. **Cách 2 (Chỉ Windows + MASM)**: Nạp địa chỉ gốc ảnh thực thi bằng `lea rbx, [__ImageBase]` (RIP-relative), rồi dùng độ lệch tương đối với ảnh `[(imagerel A) + rbx + rcx*4]`. Không tương thích với ELF trên Linux.
3. **Cách 3 (Chuẩn mực đa nền tảng — Khuyến nghị cho mọi hệ 64-bit)**: Dùng một lệnh `LEA` với `RIP-relative` để nạp địa chỉ đầu mảng `A` vào thanh ghi cơ sở `RBX`, sau đó truy cập `B` bằng hiệu địa chỉ hằng `(B - A)` ngay trong trường displacement 32-bit!

```nasm
; Ví dụ 3.11d: Đánh địa chỉ mảng tĩnh đa nền tảng, hoàn toàn PIC (NASM x86-64)
default rel                 ; Mặc định dùng RIP-relative bất cứ khi nào có thể

section .bss
A:  resd 100                ; Mảng tĩnh A[100] (int32)
B:  resd 100                ; Mảng tĩnh B[100] (int32)

section .text
    lea  rbx, [A]           ; Nạp địa chỉ 64-bit của A bằng RIP-relative (chỉ 1 lệnh ngoài vòng lặp)
    xor  ecx, ecx           ; i = 0 (zero-extend sạch toàn bộ RCX)

.loop:
    mov  eax, [rbx + rcx*4]         ; Đọc A[i]
    neg  eax                        ; -A[i]
    mov  [(B - A) + rbx + rcx*4], eax ; Ghi B[i] bằng offset hằng (B - A) cộng base RBX
    add  ecx, 1                     ; Tăng ECX 32-bit (tự zero-extend lên RCX vì 0 <= i < 2^32)
    cmp  ecx, 100
    jb   .loop
```

*(Nếu dữ liệu tĩnh nằm cách mã lệnh quá ±2 GiB theo mô hình bộ nhớ `large`, chỉ cần thay duy nhất dòng `lea rbx, [A]` bằng lệnh nạp tức thì 64-bit `mov rbx, qword A`).*

### Bảng nhảy tương đối (Relative Jump Table) cho `switch/case` chuẩn PIC 64-bit

Thay vì lưu mảng các con trỏ đích 64-bit (vừa tốn gấp đôi bộ nhớ vừa bắt buộc trình nạp phải thực hiện relocation khi dùng ASLR/PIC), ta đặt bảng các **độ lệch 32-bit có dấu so với chính nhãn đầu bảng `jumptable`** trong phân đoạn `.rodata`/`.data`:

```nasm
; Ví dụ 3.12: Câu lệnh switch hoàn toàn PIC với bảng nhảy tương đối 32-bit (NASM)
section .rodata
align 4
jumptable:
    dd case1 - jumptable    ; Độ lệch 32-bit có dấu từ jumptable tới từng nhánh
    dd case2 - jumptable
    dd case3 - jumptable

section .text
default rel
global funcb:function

funcb:
    ; Tham số đầu tiên nằm ở ECX (Windows x64) hoặc EDI (Linux/macOS x64)
    mov     eax, edi                ; (Thay bằng ecx trên Windows x64)
    cmp     eax, 3
    jnb     case_default            ; Kiểm tra không dấu: < 0 hoặc >= 3 nhảy về default
    lea     rdx, [jumptable]        ; Nạp địa chỉ cơ sở của bảng nhảy bằng RIP-relative
    movsxd  rax, dword [rdx + rax*4]; Đọc độ lệch 32-bit và mở rộng dấu lên 64-bit
    add     rax, rdx                ; Địa chỉ đích thực = jumptable + offset
    jmp     rax                     ; Nhảy gián tiếp đến đúng case

case1:
    ; ...
    ret
case2:
    ; ...
    ret
case3:
    ; ...
    ret
case_default:
    ; ...
    ret
```

Đặt bảng nhảy vào `.rodata`/`.data` thay vì nhúng lẫn trong `.text` (điều MASM không làm được với bảng tương đối) giúp **tách sạch luồng mã và luồng dữ liệu**, tối ưu khả năng nạp trước lệnh (instruction prefetching) và tránh làm bẩn I-cache.

---

## 1.6. Cấu trúc Mã hóa Lệnh x86-64 (Instruction Encoding)

Hiểu cấu trúc byte của lệnh máy x86-64 không chỉ dành cho người viết trình hợp dịch — nó trực tiếp giải thích vì sao cùng một phép toán nhưng cách chọn thanh ghi hay chế độ đánh địa chỉ lại tạo ra độ dài lệnh khác nhau, ảnh hưởng trực tiếp tới **băng thông bộ giải mã (decoder throughput)**, dung lượng **I-cache**, và số dòng chiếm dụng trong **µop cache**.

### 6 Thành phần của một Lệnh x86-64 (Tối đa 15 Byte)

Mọi lệnh x86-64 đều cấu tạo tuần tự theo thứ tự cố định sau và **tổng độ dài không bao giờ được vượt quá 15 byte** (vượt quá sẽ kích hoạt ngoại lệ `#UD` — Undefined Opcode):

```
+----------------+----------+---------+-------+--------------+------------+
| Prefixes       | Opcode   | ModR/M  | SIB   | Displacement | Immediate  |
| (0..4+ byte:   | (1..3 B) | (0..1 B)| (0..1)| (0,1,2,4,8 B)| (0,1,2,4,8)|
| Legacy+REX/VEX)|          |         |       |              |            |
+----------------+----------+---------+-------+--------------+------------+
```

1. **Tiền tố (Prefixes)**: Thay đổi kích thước toán hạng, kích thước địa chỉ, phân đoạn, chế độ nguyên tử (`LOCK`), lặp chuỗi (`REP`), hoặc mở rộng thanh ghi/tập lệnh (`REX`, `VEX`, `EVEX`).
2. **Mã thao tác (Opcode — 1 đến 3 byte)**:
   - 1 byte: `XX` (các lệnh phổ biến nhất như `MOV`, `ADD`, `PUSH`, `JMP`).
   - 2 byte: `0F XX` (nhảy có điều kiện xa, `CMOV`, `IMUL`, SSE/SSE2).
   - 3 byte: `0F 38 XX` (SSSE3/SSE4/AVX — luôn đi kèm `ModR/M`, không có immediate) hoặc `0F 3A XX` (luôn đi kèm `ModR/M` và 1 byte immediate).
3. **Byte `ModR/M` (0–1 byte)**: Gồm 3 trường `mod[7:6]` (2 bit chế độ địa chỉ: `11` là thanh ghi–thanh ghi; `00/01/10` là bộ nhớ không/có disp8/disp32), `reg[5:3]` (3 bit chọn thanh ghi đích hoặc mở rộng opcode cho lệnh 1 toán hạng), và `r/m[2:0]` (3 bit chọn thanh ghi hoặc ô nhớ).
4. **Byte `SIB` (Scale–Index–Base, 0–1 byte)**: Chỉ xuất hiện sau `ModR/M` (`mod != 11`, `r/m == 100`) trong đúng 4 trường hợp:
   - Toán hạng bộ nhớ có **2 thanh ghi** (`base + index`).
   - Toán hạng bộ nhớ có **thanh ghi chỉ số nhân hệ số** (`index * scale`).
   - Toán hạng bộ nhớ lấy **con trỏ ngăn xếp `RSP`/`ESP` làm `base`** (vì mã `100` của `RSP` bị trưng dụng làm cờ báo hiệu có byte `SIB` — đây cũng là lý do dùng `R12` làm base cũng tốn thêm 1 byte SIB!).
   - Toán hạng bộ nhớ ở chế độ 64-bit muốn dùng **địa chỉ tuyệt đối 32-bit mở rộng dấu** thay vì `RIP-relative` (vì mã `mod=00, r/m=101` đã bị gán cho `RIP-relative`).
5. **Độ lệch (Displacement — 0, 1, 2, 4 hoặc 8 byte)**: Cộng vào địa chỉ tính từ base/index (hoặc cộng vào `RIP` nếu `mod=00, r/m=101` và không có SIB). Dùng độ lệch 1 byte (`-128..+127`) giúp tiết kiệm tới 3 byte cho mỗi lệnh truy cập biến stack hoặc trường đầu `struct`!
6. **Toán hạng tức thì (Immediate — 0, 1, 2, 4 hoặc 8 byte)**: Hằng số dữ liệu nhúng thẳng vào lệnh (8-bit sign-extended là ngắn nhất cho các lệnh số học).

### Bảng tổng hợp các nhóm Tiền tố (Prefixes)

| Loại tiền tố | Mã Hex | Tác dụng trong chế độ 64-bit |
| :--- | :--- | :--- |
| **Operand-Size / SSE Mandatory** | `66h` | Đổi toán hạng nguyên sang 16-bit; với SSE: chỉ thị vector nguyên 128-bit hoặc `packed double` |
| **SSE Scalar / REP** | `F3h` / `F2h` | `REP`/`REPE` và `REPNE` cho lệnh chuỗi; với SSE: `F3h` = `scalar float`, `F2h` = `scalar double` |
| **Address-Size Override** | `67h` | Thu hẹp kích thước địa chỉ từ 64-bit xuống 32-bit (nên tránh để không mất hiệu năng giải mã) |
| **Lock / Segment** | `F0h` / `64h`, `65h` | `F0h`: khóa bus/cache cho lệnh đọc-sửa-ghi nguyên tử (`LOCK XADD`); `64h`: `FS`, `65h`: `GS` |
| **REX** *(64-bit only)* | `40h–4Fh` | Mở rộng toán hạng lên 64-bit (`W`), truy cập `R8–R15`/`XMM8–15` (`R`, `X`, `B`) hoặc `SIL/DIL/BPL/SPL` (`40h`). Tối đa 1 byte, phải đứng ngay trước opcode. |
| **VEX (2-byte / 3-byte)** | `C5h` / `C4h` | Mã hóa AVX/AVX2: gộp gọn `66h`/`F2h`/`F3h` + `REX` + escape `0F`/`0F38`/`0F3A` + độ dài `L` (128/256-bit) + toán hạng nguồn thứ 3 `vvvv` (không phá hủy). |
| **EVEX (4-byte)** | `62h` | Mã hóa AVX-512: mở rộng lên 32 thanh ghi `ZMM0–31`, độ dài 512-bit, thanh ghi mặt nạ `k0–k7` (`aaa`), zeroing (`z`), broadcast/rounding (`b`), nén độ lệch `disp8*N`. |

> **Quy tắc thứ tự & Hiệu năng giải mã**: Các tiền tố kế thừa (legacy prefixes) có thể xếp theo thứ tự bất kỳ, nhưng `REX`, `VEX` và `EVEX` **bắt buộc đứng ngay trước opcode** (trước `VEX`/`EVEX` chỉ được phép đặt tiền tố segment hoặc `67h`; không được phép đặt thêm bất kỳ tiền tố nào sau chúng). Dù x86 cho phép nhồi nhiều tiền tố thừa (miễn tổng chiều dài ≤ 15 byte), việc chồng chất tiền tố — đặc biệt là tiền tố đổi độ dài lệnh (**LCP — Length-Changing Prefix** như `66h` kèm hằng số 16-bit) — có thể làm nghẽn nghiêm trọng tầng giải mã (Pre-decode / Instruction Length Decoder) trên nhiều thế hệ CPU.

:::concept Giải phẫu Cấu trúc Bit của Byte REX và Cơ chế RIP-Relative tối ưu µop Cache
**1. Cấu trúc 8 bit của byte `REX` (`0x40` – `0x4F`)**

Ở chế độ 32-bit, 16 mã lệnh `0x40`–`0x4F` là lệnh `INC r32` và `DEC r32` 1 byte. Khi thiết kế x86-64, AMD đã thu hồi trọn dải 16 mã này làm byte tiền tố `REX` có cấu trúc cố định:

```
Bit:   7   6   5   4     3     2     1     0
     +---+---+---+---+-----+-----+-----+-----+
     | 0 | 1 | 0 | 0 |  W  |  R  |  X  |  B  |
     +---+---+---+---+-----+-----+-----+-----+
      \_____ 0x4 ____/   |     |     |     |
                         |     |     |     +-- Mở rộng bit thứ 4 cho ModR/M.r/m, SIB.base, hoặc opcode reg
                         |     |     +-------- Mở rộng bit thứ 4 cho SIB.index (R8–R15 làm index)
                         |     +-------------- Mở rộng bit thứ 4 cho ModR/M.reg (R8–R15, XMM8–XMM15)
                         +-------------------- 1 = kích thước toán hạng 64-bit; 0 = giữ mặc định 32-bit
```

- Vì mỗi trường thanh ghi trong `ModR/M` và `SIB` chỉ rộng 3 bit (biểu diễn 8 thanh ghi `0..7`), từng bit `R`, `X`, `B` đóng vai trò **bit trọng số cao thứ 4 (MSB)** ghép vào trước trường 3-bit tương ứng để nâng không gian định danh lên $2^4 = 16$ thanh ghi (`0..15`).
- Ví dụ: lệnh `add r12, r8` cần `W=1` (64-bit), `R=1` (vì `r8` nằm ở `reg`), `X=0`, `B=1` (vì `r12` nằm ở `r/m`) ⇒ `REX = 0100_1101b = 0x4D`.
- Đặc biệt, nếu chỉ muốn truy cập `SIL`, `DIL`, `BPL`, `SPL` mà không cần mở rộng 64-bit hay thanh ghi `R8–R15`, trình hợp dịch sẽ phát ra byte `REX = 0x40` (`W=R=X=B=0`) thuần túy để báo cho bộ giải mã diễn giải mã `4..7` thành `SPL..DIL` thay vì `AH..DH`.

**2. Tại sao `RIP-relative` giúp tránh tràn Bộ nhớ đệm Giải mã (µop Cache / DSB)?**

Trong `ModR/M`, tổ hợp `mod = 00` và `r/m = 101` (vốn biểu thị địa chỉ trực tiếp `disp32` ở chế độ 32-bit) được tái định nghĩa trong 64-bit thành **`[RIP + disp32]`** (không cần byte `SIB`!).
- Nhờ dùng độ lệch tương đối **32-bit (4 byte)** thay vì địa chỉ tuyệt đối **64-bit (8 byte)**, mỗi lệnh truy cập dữ liệu tĩnh tiết kiệm ngay lập tức 4–5 byte trong I-cache.
- Quan trọng hơn, trên các vi kiến trúc Intel (từ Sandy Bridge đến Golden Cove / Lion Cove) và AMD Zen, **µop Cache (Decoded Stream Buffer — DSB)** tổ chức theo từng đường (cache way) có giới hạn khắt khe về số lượng **hằng số / độ lệch 64-bit** được lưu trong mỗi dòng 32-byte hoặc 64-byte mã lệnh. Một lệnh mang hằng số hay địa chỉ 64-bit (như `MOVABS`) thường chiếm **2 khe µop** hoặc đẩy cả khối mã văng ra khỏi µop Cache về lại Legacy Decode Pipeline (chậm và tốn điện hơn nhiều). Dùng `RIP-relative` giữ toàn bộ độ lệch gọn trong 32-bit, giúp vòng lặp nóng bám trụ bền vững trong µop Cache!
:::

---

:::modern2026 Intel APX (Advanced Performance Extensions): Bước tiến lớn nhất của kiến trúc x86-64 sau 20 năm | status=evolved
Kiến trúc x86-64 do AMD công bố từ năm 2003 giữ nguyên trần 16 thanh ghi đa dụng suốt hơn hai thập kỷ. Công bố vào năm 2023 và bước vào giai đoạn phổ cập trên chuỗi công cụ (GCC 14/15+, Clang/LLVM 19+, NASM 2.16.03+, GNU Binutils 2.42+) cùng các thế hệ phần cứng Intel mới từ 2025–2026 (như dòng máy chủ thế hệ kế tiếp hỗ trợ đồng bộ APX + AVX10), **Intel APX** tái thiết kế sâu tầng mã hóa số nguyên của x86-64 mà vẫn tương thích ngược hoàn toàn:

1. **Nhân đôi lên 32 Thanh ghi Đa dụng (`R16–R31` — EGPRs)**:
   - Bổ sung 16 thanh ghi 64-bit mới `R16`–`R31` (cùng các thanh ghi con `R16D..R31D`, `R16W..R31W`, `R16B..R31B`), nâng tổng số GPR lên 32 — ngang bằng ARM64 và RISC-V!
   - Theo số liệu đo đạc của Intel, riêng việc mở rộng lên 32 GPR giúp giảm trung bình **~10% lệnh nạp (loads)** và **>20% lệnh lưu (stores)** do loại bỏ mạnh mẽ hiện tượng tràn thanh ghi ra stack (register spilling) trong các hàm phức tạp.
2. **Tiền tố 2-byte `REX2` (`0xD5`) và Mở rộng `EVEX` cho Lệnh Số nguyên**:
   - Byte `REX` 1-byte truyền thống đã cạn kiệt bit. APX đưa vào tiền tố 2-byte **`REX2`** (byte đầu `0xD5`, byte thứ hai chứa bit chọn bản đồ opcode `M0` cùng hai nhóm bit mở rộng `R4, X4, B4, W, R3, X3, B3`) cho phép đánh địa chỉ 5-bit (32 GPR) trong phần lớn lệnh legacy map 0 và map 1.
   - Với các tính năng cao cấp hơn (3 toán hạng, triệt tiêu cờ), APX tái sử dụng tiền tố 4-byte **`EVEX`** (`0x62`) vốn trước đây chỉ dùng cho AVX-512 để mã hóa lệnh số nguyên đa dụng.
3. **Định dạng 3 Toán hạng Không Phá hủy (`NDD` — New Data Destination)**:
   - Kinh điển trên x86, lệnh hai toán hạng `add rax, rbx` ghi đè trực tiếp kết quả vào `rax` — buộc trình biên dịch phải chèn thêm lệnh sao chép `mov rcx, rax; add rcx, rbx` mỗi khi cần giữ lại giá trị cũ.
   - Với APX NDD, lệnh số học/logic hỗ trợ thanh ghi đích thứ ba độc lập: `add rcx, rax, rbx` (không phá hủy `rax` hay `rbx`), giảm trực tiếp số lượng lệnh `MOV` thừa và giảm áp lực cho tầng phân bổ/đổi tên thanh ghi.
4. **Cặp lệnh Đẩy/Bật Thanh ghi `PUSH2` / `POP2` (và `PUSH2P` / `POP2P`)**:
   - Đẩy hoặc bật đồng thời **hai thanh ghi 64-bit (16 byte)** trong một lệnh duy nhất (đòi hỏi căn chỉnh 16-byte), cắt giảm gần một nửa số lệnh và áp lực bộ nhớ ở prolog/epilog của hàm — tương đương trực tiếp với cặp lệnh `STP`/`LDP` trứ danh trên ARM64.
5. **Triệt tiêu Cập nhật Cờ (`NF` — No Flags) & Nhảy/So sánh Có điều kiện mới**:
   - Nhiều lệnh số học trên x86 (`ADD`, `SUB`, `SHL`, `IMUL`...) mặc định ghi đè `RFLAGS`, tạo ra nút thắt phụ thuộc cờ ngầm cản trở lập lịch Out-of-Order và ngăn hợp nhất lệnh. Bit `NF` của APX (viết dạng `{nf} add rax, rbx`) tắt hoàn toàn việc cập nhật `RFLAGS`.
   - Kèm theo đó là lệnh so sánh có điều kiện **`CCMP`/`CTEST`** (giúp gộp chuỗi biểu thức `if (a && b && c)` không cần nhiều lệnh nhảy) và lệnh nhảy tuyệt đối 64-bit **`JMPABS`**.

*Tác động thực tiễn năm 2026*: Khi tối ưu phần mềm nhắm tới CPU máy chủ và máy trạm Intel thế hệ mới, bạn không còn bị bó buộc bởi trần 16 thanh ghi hay nhược điểm 2 toán hạng của x86-64 cổ điển — tuy nhiên cần lưu ý rằng APX hiện là đặc trưng phần cứng phía Intel (cần kiểm tra cờ `CPUID` và cơ chế CPU dispatch/IFUNC khi phân phối nhị phân chạy trên cả AMD lẫn phần cứng cũ).
:::
