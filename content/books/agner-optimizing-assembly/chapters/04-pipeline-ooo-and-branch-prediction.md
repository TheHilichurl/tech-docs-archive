## Tối ưu hóa Tốc độ: Xác định Nút thắt Cổ chai trước khi Viết Hợp ngữ

Tối ưu hóa phần mềm không bao giờ chỉ đơn giản là thay đổi vài câu lệnh hợp ngữ rời rạc. Nhiều ứng dụng hiện đại tiêu tốn phần lớn thời gian vào việc nạp mô-đun, đọc tệp tài nguyên, truy vấn cơ sở dữ liệu, dựng giao diện người dùng (UI framework) hay cấp phát bộ nhớ động, thay vì thực sự thực hiện các phép tính cốt lõi. Nếu một chương trình dành 99.9% thời gian cho I/O hoặc chờ mạng, việc tối ưu hóa phần tính toán xuống nhanh gấp 10 lần cũng hầu như không mang lại khác biệt nào cho người dùng cuối.

Do đó, nguyên tắc bất di bất dịch trước khi chạm vào hợp ngữ là **đo đạc và định vị nút thắt cổ chai (profiling)**:

1. **Tối ưu ở tầng kiến trúc trước tầng lệnh:** Đôi khi giải pháp hiệu quả nhất là chuyển phần lõi từ ngôn ngữ quản lý bộ nhớ (Java, C#, Python) sang C++/Rust, tổ chức lại cách đọc/ghi tệp theo khối, dùng bộ nhớ đệm (cache) cho dữ liệu mạng, hoặc loại bỏ cấp phát động (`malloc`/`new`) trong đường nóng (*hot path*).
2. **Chỉ dùng hợp ngữ cho các tác vụ siêu nặng về CPU (*CPU-bound*):** Hợp ngữ phát huy uy lực lớn nhất trong xử lý âm thanh/hình ảnh/video, mật mã học, nén dữ liệu, sắp xếp, tìm kiếm, mô phỏng vật lý và đại số tuyến tính / AI inference.
3. **Quy luật 99% ở vòng lặp trong cùng (*innermost loop*):** Trong các chương trình nặng về tính toán, hơn 99% thời gian CPU thường tập trung trong một vài vòng lặp lõi nhỏ hẹp. Tối ưu các vùng mã ít được chạy không những lãng phí công sức mà còn làm mã nguồn khó đọc, khó gỡ lỗi và khó bảo trì.
4. **Dùng Profiler và Bộ đếm chu kỳ:** Hầu hết bộ trình biên dịch đều đi kèm profiler để chỉ ra hàm và dòng lệnh ngốn thời gian nhất. Nếu không có profiler, hãy chèn các biến đếm số lần thực thi hoặc sử dụng kỹ thuật đo chu kỳ CPU bằng `RDTSC`/`PMC` (trình bày chi tiết ở Chương 6).
5. **Thuật toán luôn thắng vi tối ưu hóa:** Luôn kiểm tra xem thuật toán ở điểm nóng đã tối ưu về độ phức tạp thời gian và tính cục bộ dữ liệu chưa trước khi viết tay từng dòng assembly.

---

## Thực thi Loạn thứ tự (Out-of-Order Execution — OoO)

Mọi bộ vi xử lý x86-64 hiện đại đều là máy **siêu vô hướng thực thi loạn thứ tự** (*superscalar out-of-order*). Thay vì chạy từng lệnh một cách tuần tự cứng nhắc theo thứ tự xuất hiện trong mã máy, CPU giải mã một cửa sổ lớn các lệnh phía trước, phân tích đồ thị phụ thuộc dữ liệu giữa chúng, rồi thực thi song song bất kỳ lệnh nào đã có đủ dữ liệu đầu vào — ngay cả khi các lệnh đứng trước nó đang bị kẹt chờ RAM.

Hãy xét đoạn mã sau:

```nasm
; Ví dụ 9.1a: Thực thi loạn thứ tự (Out-of-order execution)
mov  eax, [mem1]
imul eax, 6
mov  [mem2], eax
mov  ebx, [mem3]
add  ebx, 2
mov  [mem4], ebx
```

Đoạn mã này làm hai việc hoàn toàn độc lập: nhân `[mem1]` với 6 và cộng 2 vào `[mem3]`. Giả sử `[mem1]` bị trượt cache (*cache miss*), khiến CPU phải chờ hàng trăm chu kỳ để nạp từ RAM chính. Lệnh thứ hai (`imul eax, 6`) phụ thuộc kết quả của lệnh thứ nhất nên buộc phải chờ. Tuy nhiên, CPU phát hiện lệnh thứ tư (`mov ebx, [mem3]`) và thứ năm (`add ebx, 2`) không hề phụ thuộc vào nhóm lệnh đầu tiên, vì vậy nó lập tức thực thi xong cả ba lệnh sau trong lúc vẫn đang chờ `[mem1]` từ bộ nhớ.

### Đổi tên Thanh ghi (Register Renaming)

Điều gì xảy ra nếu chúng ta cạn thanh ghi và buộc phải tái sử dụng chính `eax` cho cả hai phép tính?

```nasm
; Ví dụ 9.1b: Thực thi loạn thứ tự nhờ Đổi tên Thanh ghi (Register Renaming)
mov  eax, [mem1]
imul eax, 6
mov  [mem2], eax
mov  eax, [mem3]
add  eax, 2
mov  [mem4], eax
```

Đáng kinh ngạc là **Ví dụ 9.1b chạy nhanh hệt như Ví dụ 9.1a**! Nguyên nhân là phần cứng CPU có cơ chế **Đổi tên Thanh ghi (*Register Renaming*)**: bên trong lõi xử lý tồn tại một tập thanh ghi vật lý (*Physical Register File — PRF*) rất lớn (từ vài chục đến vài trăm thanh ghi, tách biệt hoàn toàn với 16 thanh ghi kiến trúc `RAX..R15`). Mỗi khi một lệnh ghi đè toàn bộ giá trị mới vào thanh ghi logic `eax`, bộ đổi tên (*Register Alias Table — RAT*) lập tức cấp phát một thanh ghi vật lý mới tinh cho `eax`:

* `mov eax, [mem1]` → ghi vào thanh ghi vật lý `P1`
* `imul eax, 6` → đọc `P1`, ghi vào `P2`
* `mov [mem2], eax` → đọc `P2`
* `mov eax, [mem3]` → ghi vào thanh ghi vật lý mới `P3` (xóa bỏ hoàn toàn phụ thuộc giả *Write-After-Write* và *Write-After-Read*!)
* `add eax, 2` → đọc `P3`, ghi vào `P4`
* `mov [mem4], eax` → đọc `P4`

Nhờ bốn thanh ghi vật lý `P1..P4` độc lập, ba lệnh sau vẫn chạy song song hoàn toàn với ba lệnh đầu mà không phải đợi `imul`.

### Thanh ghi Bộ phận (Partial Registers) và Phụ thuộc Giả (False Dependence)

Cơ chế đổi tên thanh ghi hoạt động trơn tru khi bạn ghi vào **toàn bộ thanh ghi**, nhưng sẽ vấp phải cái bẫy nghiêm trọng nếu bạn chỉ ghi vào **một phần thanh ghi** (8-bit hoặc 16-bit):

```nasm
; Ví dụ 9.1c: Phụ thuộc giả do ghi thanh ghi bộ phận (Partial register false dependence)
mov  eax, [mem1]       ; toán hạng bộ nhớ 32-bit
imul eax, 6
mov  [mem2], eax
mov  ax, [mem3]        ; toán hạng bộ nhớ 16-bit -> CHỈ ghi 16 bit thấp của EAX!
add  ax, 2
mov  [mem4], ax
```

Lệnh `mov ax, [mem3]` chỉ sửa 16 bit thấp của `eax`, còn 16 bit cao vẫn phải giữ nguyên giá trị cũ từ phép `imul`. Tùy vi kiến trúc CPU mà xảy ra một trong hai hình phạt:

1. **Phụ thuộc giả (AMD, Intel mới, VIA):** CPU không tách lẻ thanh ghi vật lý, nên `mov ax, [mem3]` bắt buộc phải **chờ `imul eax, 6` chạy xong** chỉ để ghép 16 bit cao cũ với 16 bit thấp mới. Chuỗi OoO bị tắc nghẽn vô ích.
2. **Phạt ghép thanh ghi (một số đời Intel cũ hơn):** CPU tách riêng phần thấp và phần cao để né phụ thuộc giả, nhưng khi gặp lệnh đọc toàn bộ thanh ghi ngay sau đó (ví dụ `push eax`), CPU phải tốn thêm 1 µop ghép (*merging µop*) hoặc dừng pipeline 5–6 chu kỳ để chờ cả hai mảnh hoàn tất (*retire*) rồi mới hợp nhất.

**Cách khắc phục chuẩn mực:** Thay `mov ax, [mem3]` bằng **`movzx eax, word [mem3]`**. Lệnh `movzx` nạp 16 bit và điền 0 vào toàn bộ các bit cao, phá vỡ triệt để mọi phụ thuộc vào giá trị cũ của `eax`. Đặc biệt ở chế độ **x86-64**, mọi thao tác ghi vào thanh ghi 32-bit (như `movzx eax, word [mem3]`) đều tự động **xóa 0 toàn bộ 32 bit cao của thanh ghi 64-bit `RAX`** — do đó `movzx eax, word [mem3]` làm đúng y hệt `movzx rax, word [mem3]` nhưng mã lệnh lại ngắn hơn 1 byte (không cần tiền tố `REX.W`).

> **Quy tắc vàng:** Tuyệt đối tránh dùng các thanh ghi 8-bit cao (`AH`, `BH`, `CH`, `DH`), vì chúng không thể đổi tên sạch sẽ và rất dễ tạo phụ thuộc giả hoặc µop ghép tốn kém. Tương tự, thanh ghi cờ `RFLAGS` cũng gặp lỗi cập nhật bộ phận khi dùng `INC`/`DEC` (không đụng cờ Carry `CF` nhưng sửa `ZF`, `SF`, `OF`), dễ kéo theo phụ thuộc giả vào lệnh trước nếu lệnh sau đọc cờ.

### Tách lệnh thành Vi thao tác (µops), Cổng Thực thi và Hợp nhất (Fusion)

Các lệnh x86 phức tạp (*CISC*) không đi thẳng vào bộ thực thi mà được bộ giải mã bẻ nhỏ thành các **vi thao tác (*micro-operations*, viết tắt `µops` hoặc `uops`)** có dạng đơn giản giống RISC. Xét ví dụ sau:

```nasm
; Ví dụ 9.2: Tách lệnh thành µops giúp tăng song song
push  eax
call  SomeFunction
```

Lệnh `push eax` làm hai việc: giảm con trỏ ngăn xếp (`sub esp, 4`) và ghi `eax` vào `[esp]`. Giả sử `eax` đang chờ kết quả của một phép tính dài. Lệnh `call SomeFunction` chỉ cần giá trị mới của `esp` chứ không cần `eax`. Nếu không tách µops, `call` sẽ bị treo chờ `eax`. Nhờ CPU tách `push eax` thành hai µops `sub esp, 4` (thậm chí được xử lý trực tiếp bởi **Stack Engine** chuyên dụng với độ trễ 0) và `mov [esp], eax`, lệnh `call` có thể chạy ngay mà không cần đợi `eax` sẵn sàng.

Ở chiều ngược lại, các vi kiến trúc hiện đại còn áp dụng hai kỹ thuật **hợp nhất (Fusion)** quan trọng để tiết kiệm băng thông Frontend và khe chứa trong Reorder Buffer (ROB):

* **Micro-op Fusion:** Một lệnh đọc-tính toán (như `add eax, [mem]`) hoặc ghi bộ nhớ (`mov [mem], eax`) gồm 2 thao tác (load/store address + ALU/store data) được giữ chung trong **một khe duy nhất** tại giai đoạn Decode, Rename và Retire trong ROB, rồi mới tách ra gửi tới hai cổng thực thi khác nhau ở Scheduler.
* **Macro-op Fusion:** Hai lệnh x86 rời rạc đứng kề nhau — điển hình là cặp so sánh/tính toán + nhảy có điều kiện (`CMP`/`TEST`/`ADD`/`SUB`/`AND` đi ngay trước `Jcc`, và `INC`/`DEC` trước một số `Jcc` trừ kiểm tra `CF`) — được bộ giải mã gộp thành **một µop hợp nhất duy nhất**, tiết kiệm cả băng thông giải mã lẫn 1 chu kỳ ở cổng nhánh.

Về mặt thực thi song song, mỗi lõi CPU có nhiều **Cổng Thực thi (*Execution Ports*)** nối tới các đơn vị chức năng riêng biệt: từ 2–6 ALU số nguyên, 2–3 đơn vị dấu phẩy động/vector SIMD, 2–3 đơn vị đọc địa chỉ/bộ nhớ (Load AGU) và 1–2 đơn vị ghi bộ nhớ (Store AGU/Data). Hơn nữa, các phép toán nhiều chu kỳ (như cộng/nhân dấu phẩy động) được **phân ống (*pipelined*)**: một phép nhân mới có thể khởi chạy ở mỗi chu kỳ mà không cần đợi phép nhân trước kết thúc.

:::concept Giải nghĩa Kỹ thuật: Giải phẫu Đường ống x86-64 Hiện đại & Cơ chế Zero-Latency Idioms
Một lõi CPU x86-64 siêu vô hướng điển hình (như Intel Golden Cove/Lion Cove hay AMD Zen 4/Zen 5) vận hành theo đường ống 4 phân khu lớn:

```text
[ 1. FRONTEND ]                   [ 2. ALLOCATION / RENAME ]         [ 3. OUT-OF-ORDER BACKEND ]           [ 4. RETIREMENT ]
┌──────────────────────────┐      ┌──────────────────────────┐       ┌─────────────────────────────┐       ┌──────────────────┐
│ Branch Predictor (TAGE,  │      │ Register Alias Table     │       │ Reservation Station /       │       │ Reorder Buffer   │
│ BTB, RSB)                │      │ (RAT) & Physical Regs    │       │ Unified/Split Scheduler     │       │ (ROB: 320–600+   │
│         ↓                │      │                          │       │  ├── Port 0: ALU/Vec/Branch │       │  entries)        │
│ L1 I-Cache (32-64 KB)    │─┬───▶│ • Register Renaming      │──────▶│  ├── Port 1: ALU/Vec/Mul    │──────▶│                  │
│   ↓ Predecode & Decode   │ │    │ • Zeroing Idiom (0 lat!) │       │  ├── Port 2,3: Load AGU     │       │ Cam kết kết quả  │
│   (4–8 wide decoders)    │ │    │ • Move Elimination (0!)  │       │  ├── Port 4,9: Store Data   │       │ ĐÚNG THỨ TỰ gốc  │
│         hoặc             │ │    │ • Micro-op Fusion        │       │  ├── Port 5,6: ALU/Shuffle  │       │ & xử lý ngoại lệ │
│ µop Cache (DSB / OpCache)│─┘    │ • Stack Engine           │       │  └── Port 7,8: Store AGU    │       │                  │
└──────────────────────────┘      └──────────────────────────┘       └─────────────────────────────┘       └──────────────────┘
```

**Điều kỳ diệu ngay tại tầng Rename (Zero-Latency Execution — độ trễ = 0 chu kỳ, không tốn Execution Port!):**
1. **Zeroing Idioms (`XOR eax, eax`, `SUB eax, eax`, `VPXOR xmm0, xmm0, xmm0`):** Thay vì gửi lệnh xuống ALU để lấy `eax ^ eax`, tầng Rename nhận diện ngay mẫu bit hai toán hạng giống hệt nhau. Nó đơn giản trỏ mục nhập của `eax` trong bảng RAT sang một **thanh ghi vật lý hằng số `0` cứng sẵn** trong phần cứng. Hệ quả: **độ trễ = 0 chu kỳ**, **không chiếm cổng ALU nào**, và **cắt đứt hoàn toàn mọi chuỗi phụ thuộc** vào giá trị cũ của `eax`!
2. **Move Elimination (`MOV eax, ebx`, `VMOVDQA ymm0, ymm1`):** Tầng Rename không sao chép dữ liệu qua ALU mà chỉ sửa con trỏ trong RAT để cả `eax` và `ebx` tạm thời cùng trỏ tới chung một thanh ghi vật lý (cơ chế *reference counting*). Khi một trong hai bị ghi đè sau này, nó mới được cấp thanh ghi vật lý mới. Phép chuyển thanh ghi vì thế đạt độ trễ 0 chu kỳ và không tiêu tốn tài nguyên ALU (lưu ý: một số đời CPU giới hạn số lượng move elimination liên tiếp hoặc gặp trường hợp hiếm khi bảng RAT cạn bộ đếm tham chiếu).
:::

### Tóm tắt 9 Nguyên tắc Vàng để Khai thác Tối đa Out-of-Order

1. **Thanh ghi được đổi tên:** Mọi thanh ghi đa dụng (`RAX–R15`), con trỏ ngăn xếp (`RSP`), thanh ghi cờ (`RFLAGS`), thanh ghi dấu phẩy động và thanh ghi vector (`XMM/YMM/ZMM`, `k0–k7`) đều được đổi tên độc lập.
2. **Luôn ghi toàn thanh ghi:** Tránh phụ thuộc giả bằng cách ghi vào thanh ghi 32-bit/64-bit (`movzx eax, ...`) thay vì ghi bộ phận 8/16-bit.
3. **Thay `INC`/`DEC` bằng `ADD`/`SUB`:** Tránh phụ thuộc cờ bộ phận trên thanh ghi `RFLAGS`, nhất là khi lệnh kế tiếp đọc cờ (như `ADC` hoặc `CMOV`).
4. **Cắt ngắn chuỗi phụ thuộc dữ liệu:** Chuỗi lệnh phụ thuộc nối tiếp nhau hoàn toàn vô hiệu hóa sức mạnh OoO.
5. **Ô nhớ RAM không thể đổi tên:** Tránh dùng biến tạm trong bộ nhớ; ưu tiên giữ biến trung gian trong thanh ghi.
6. **Tính địa chỉ con trỏ càng sớm càng tốt:** Lệnh đọc bộ nhớ (*Load*) có thể vượt mặt lệnh ghi bộ nhớ (*Store*) đứng trước nếu CPU xác nhận được hai địa chỉ khác nhau (*Memory Disambiguation*). Tính sớm địa chỉ giúp phần cứng kiểm chứng xung đột sớm.
7. **Bộ đệm ghi (*Store Buffer*):** Các lệnh ghi vào RAM thường phải hoàn tất theo thứ tự, nhưng Store Buffer chứa được hàng chục lệnh ghi đang chờ (từ 40 đến hơn 100 mục trên CPU hiện đại) nên lệnh ghi hiếm khi làm kẹt luồng tính toán trừ khi ghi liên tục vượt băng thông cache.
8. **Đọc bộ nhớ song song:** Nhiều lệnh đọc độc lập có thể chạy đồng thời (2–3 Load mỗi chu kỳ từ L1d).
9. **Trộn đều các loại lệnh:** Mã máy có sự kết hợp cân đối giữa số nguyên ALU, vector/FP, đọc bộ nhớ và ghi bộ nhớ sẽ lấp đầy toàn bộ các cổng thực thi đồng thời.

---

## Nạp lệnh, Giải mã và Hoàn tất (Fetch, Decode & Retirement)

Ngay cả khi Backend đủ cổng thực thi, hiệu năng vẫn có thể bị bóp nghẹt ở phần đầu (**Frontend**) nếu tốc độ cung cấp lệnh không kịp:

* **Băng thông Fetch:** Nhiều vi kiến trúc chỉ nạp được tối đa 16 hoặc 32 byte mã máy mỗi chu kỳ từ L1 I-Cache theo từng khối căn chỉnh 16/32 byte. Nếu các lệnh quá dài (nhiều hằng số lớn hoặc địa chỉ tĩnh), hãy rút gọn bằng con trỏ hoặc đưa hằng số ra thanh ghi ngoài vòng lặp (xem phần Tối ưu kích thước bên dưới).
* **Trễ Fetch do lệnh nhảy:** Lệnh nhảy không điều kiện hoặc nhánh rẽ có điều kiện *được nhảy* (*taken branch*) làm gián đoạn luồng nạp liên tiếp (tốn 1–3 chu kỳ), nặng nhất khi đích nhảy nằm sát cuối một khối 16/32 byte. Do đó hãy căn chỉnh đầu vòng lặp nóng ở bội số 16 hoặc 32 byte, và sắp xếp nhánh phổ biến nhất là nhánh **không nhảy** (*fall-through / not-taken*).
* **Nút thắt Giải mã (Decode):** Tránh các lệnh có quá nhiều tiền tố (*prefixes*), tránh tiền tố đổi kích thước địa chỉ (`0x67` — *address-size prefix*), và đặc biệt tránh tiền tố đổi kích thước toán hạng 16-bit (`0x66`) đi kèm hằng số trực tiếp (*Length-Changing Prefix — LCP*, ví dụ thay `mov ax, 2` bằng `mov eax, 2`), vì LCP từng gây phạt giải mã nặng trên nhiều đời CPU Intel.
* **Bộ đệm vi thao tác (µop Cache / Decoded Stream Buffer) & Loop Stream Detector (LSD):** Các CPU hiện đại lưu sẵn kết quả đã giải mã trong một **µop Cache** riêng. Khi vòng lặp nhỏ gọn nằm trọn trong µop Cache (hoặc bộ đệm vòng lặp LSD), toàn bộ khâu Fetch + Decode phức tạp của x86 được bỏ qua hoàn toàn, đẩy băng thông cấp lệnh lên 6–8 µops/chu kỳ. Vì thế, **giữ vòng lặp nhỏ gọn và tránh trải vòng lặp (loop unrolling) quá đà** là yếu tố sống còn.

---

## Độ trễ (Latency) và Thông lượng Nghịch đảo (Reciprocal Throughput)

Để phân tích tốc độ ở cấp độ từng chu kỳ, bạn phải phân biệt tuyệt đối hai đại lượng vật lý cốt lõi:

* **Độ trễ (*Latency*):** Số chu kỳ đồng hồ tính từ lúc một lệnh bắt đầu thực thi cho đến khi kết quả của nó sẵn sàng để một lệnh phụ thuộc phía sau sử dụng. Thời gian thực thi của một **chuỗi phụ thuộc** bằng **tổng độ trễ** của mọi lệnh trong chuỗi đó.
* **Thông lượng nghịch đảo (*Reciprocal Throughput* — hay *CPI tối thiểu*):** Số chu kỳ trung bình phải chờ trước khi một lệnh *độc lập* khác cùng loại có thể khởi chạy (bằng $1 / \text{Throughput}$). Nếu phép cộng số thực `ADDSD` có độ trễ 4 chu kỳ và thông lượng nghịch đảo 0.5 chu kỳ (tức 2 cổng chạy song song), thì 100 phép cộng phụ thuộc nhau tốn **400 chu kỳ**, trong khi 100 phép cộng độc lập chỉ tốn **50 chu kỳ** — nhanh gấp **8 lần**!

**Bảng 9.1: Giá trị điển hình về Độ trễ và Thông lượng nghịch đảo trên CPU x86-64 (Agner Fog)**

| Loại lệnh | Độ trễ điển hình (chu kỳ) | Thông lượng nghịch đảo điển hình (chu kỳ/lệnh) |
| :--- | :---: | :---: |
| Di chuyển số nguyên (`MOV`) | 0–1 | 0.17–0.5 |
| Cộng / Trừ số nguyên (`ADD`/`SUB`) | 1 | 0.17–0.5 |
| Phép toán logic bit (`AND`/`OR`/`XOR`) | 1 | 0.17–0.5 |
| Dịch bit số nguyên (`SHL`/`SHR`/`SAR`) | 1 | 0.33–1 |
| Nhân số nguyên (`IMUL`) | 3–10 (thường 3–4) | 1 |
| Chia số nguyên (`DIV`/`IDIV`) | 12–80 | 4–40 |
| Cộng dấu phẩy động (`ADDSS`/`ADDSD`) | 2–6 (thường 3–4) | 0.5–1 |
| Nhân dấu phẩy động (`MULSS`/`MULSD`) | 3–8 (thường 3–5) | 0.5–2 |
| Chia dấu phẩy động (`DIVSS`/`DIVSD`) | 10–45 | 3–45 |
| Cộng vector số nguyên (`VPADDD`) | 1–2 | 0.25–2 |
| Nhân vector số nguyên (`VPMULLD`) | 3–7 | 0.5–2 |
| Cộng vector dấu phẩy động (`VADDPS`/`VADDPD`) | 2–5 | 0.5–2 |
| Nhân vector dấu phẩy động (`VMULPS`/`VMULPD`) | 3–7 | 0.5–2 |
| Chia vector dấu phẩy động (`VDIVPS`/`VDIVPD`) | 10–60 | 4–60 |
| Đọc bộ nhớ (trúng L1 Cache) | 3–5 | 0.25–1 |
| Ghi bộ nhớ (trúng L1 Cache) | 3–4 | 0.5–1 |
| Nhảy hoặc Gọi hàm (đoán đúng) | 0 | 0.5–2 |

---

## Phá vỡ Chuỗi Phụ thuộc Dữ liệu (Breaking Dependency Chains)

Một **chuỗi phụ thuộc (*dependency chain*)** hình thành khi đầu ra của lệnh này là đầu vào của lệnh kế tiếp. Nguy hiểm nhất là **chuỗi phụ thuộc xuyên vòng lặp (*loop-carried dependency chain*)**, trong đó kết quả ở lần lặp $i$ quyết định đầu vào của lần lặp $i+1$.

Xét ví dụ tính tổng mảng 100 số thực `double`:

```cpp
// Ví dụ 9.3a: Chuỗi phụ thuộc xuyên vòng lặp (Loop-carried dependency chain)
double list[100], sum = 0.0;
for (int i = 0; i < 100; i++) {
    sum += list[i];
}
```

Mỗi phép `sum += list[i]` đều phải đợi kết quả `sum` của bước trước hoàn tất. Nếu `ADDSD` có độ trễ $L = 4$ chu kỳ và thông lượng nghịch đảo $R = 0.5$ chu kỳ (2 cổng cộng song song), bộ thực thi chỉ sử dụng được $1 / (L / R) = 1/8$ công suất thực tế!

Để bão hòa toàn bộ các tầng đường ống (pipeline) của bộ cộng dấu phẩy động, ta **tách thành nhiều thanh ghi cộng dồn độc lập (*multiple accumulators*)**:

```cpp
// Ví dụ 9.3b: Phá vỡ chuỗi phụ thuộc bằng 4 biến cộng dồn song song
double list[100], sum1 = 0.0, sum2 = 0.0, sum3 = 0.0, sum4 = 0.0;
for (int i = 0; i < 100; i += 4) {
    sum1 += list[i];
    sum2 += list[i + 1];
    sum3 += list[i + 2];
    sum4 += list[i + 3];
}
sum1 = (sum1 + sum2) + (sum3 + sum4);
```

Số lượng thanh ghi cộng dồn tối ưu về mặt lý thuyết được xác định bởi công thức định luật Little cho vi kiến trúc CPU:

$$N_{\text{acc}} = \left\lceil \frac{\text{Latency}}{\text{Reciprocal Throughput}} \right\rceil$$

Chẳng hạn với phép FMA (`VFMADD231PS`) trên CPU Intel có $L = 4$ chu kỳ và $R = 0.5$ chu kỳ (2 cổng FMA), bạn cần tới **$4 / 0.5 = 8$ thanh ghi cộng dồn vector độc lập (`ymm0..ymm7`)** để đạt thông lượng cực đại 100%! (Lưu ý thực tế: với dấu phẩy động IEEE 754, phép cộng không hoàn toàn có tính kết hợp tuyệt đối nên thứ tự làm tròn có thể lệch ở bit cuối — điều mà trình biên dịch chỉ tự động làm khi bật `-ffast-math` hoặc bạn phải chủ động viết tay).

Ngay cả trong mã tuyến tính không có vòng lặp, ta cũng áp dụng cách nhóm cây nhị phân: đổi `y = a + b + c + d` (độ sâu phụ thuộc 3 tầng) thành `y = (a + b) + (c + d)` (độ sâu chỉ còn 2 tầng vì `a + b` và `c + d` chạy song song).

### Phá vỡ Phụ thuộc Giả trên Thanh ghi và Cờ Trạng thái

* **Đặt thanh ghi về 0 bằng `XOR reg, reg` / `SUB reg, reg`:** Trên mọi CPU hiện đại, các lệnh `xor eax, eax`, `sub eax, eax`, `pxor xmm0, xmm0` hay `vpxor xmm0, xmm0, xmm0` được nhận diện là **idiom xóa phụ thuộc**. Lưu ý không dùng phiên bản 8-bit hoặc 16-bit (`xor ax, ax`) vì nhiều CPU không phá phụ thuộc cho thanh ghi bộ phận; trong chế độ 64-bit, chỉ cần `xor eax, eax` là đủ xóa sạch và cắt phụ thuộc cho toàn bộ `rax` (tiết kiệm 1 byte REX so với `xor rax, rax`). Riêng `sbb eax, eax` tuy không phụ thuộc `eax` nhưng **vẫn phụ thuộc cờ Carry `CF`**.
* **Phá vỡ phụ thuộc cờ bộ phận:** Một số lệnh (như lệnh xoay bit `ROR`/`ROL` hay `INC`/`DEC`) chỉ sửa một phần thanh ghi cờ nên có thể tạo phụ thuộc giả trên `RFLAGS` ở một số vi kiến trúc Intel. Ta có thể chèn một lệnh ghi toàn bộ cờ (như `xor edx, edx` vào một thanh ghi nháp) để cắt đứt dây phụ thuộc cờ:

```nasm
; Ví dụ 9.4: Phá vỡ phụ thuộc giả trên thanh ghi cờ (flags)
ror  eax, 1
xor  edx, edx    ; Ghi mới toàn bộ cờ, cắt phụ thuộc cờ giữa hai lệnh ror
ror  ebx, 1
```

Cần lưu ý rằng lệnh `CLC` (xóa cờ Carry) **không** có tác dụng phá vỡ phụ thuộc trên cờ `CF`.

---

## Dự đoán Rẽ nhánh (Branch Prediction) và Lập trình Không nhánh (Branchless)

### Tại sao Lệnh nhảy lại Tốn kém dù Độ trễ Lý thuyết bằng 0?

Các lệnh nhảy (`JMP`, `Jcc`), gọi hàm (`CALL`) và trả về (`RET`) có thể chạy song song trên cổng nhánh với chi phí 0 chu kỳ trong điều kiện lý tưởng. Tuy nhiên, trong mã hiệu năng cao bạn vẫn phải tối giản chúng vì 8 lý do vi kiến trúc:

1. **Độ trễ Fetch sau nhánh được nhảy (*taken branch*):** Đường ống nạp lệnh thường bị trễ 1–3 chu kỳ mỗi khi chuyển hướng sang địa chỉ mới, đặc biệt xấu nếu đích nhảy nằm sát cuối khối 16/32 byte.
2. **Phân mảnh L1 I-Cache:** Nhảy qua lại giữa nhiều hàm rời rạc làm lãng phí các dòng cache lệnh.
3. **Nhân bản trong µop Cache:** Quá nhiều nhánh làm một đoạn mã có thể bị lưu lặp hoặc chiếm dụng nhiều đường (*ways*) trong µop Cache.
4. **Giới hạn của BTB (*Branch Target Buffer*):** BTB chỉ lưu được một số lượng hữu hạn địa chỉ đích nhảy. Trượt BTB (*BTB miss*) khiến Frontend mất nhiều chu kỳ chờ bộ giải mã tính lại địa chỉ đích.
5. **Can nhiễu lịch sử toàn cục:** Các nhánh chia sẻ thanh ghi lịch sử nhánh toàn cục (*Global Branch History Register — GHR*) và bảng lịch sử mẫu (*Pattern History Table* / bộ dự đoán **TAGE**). Nhồi nhét nhiều nhánh vô ích vào vòng lặp có thể đẩy lịch sử của nhánh quan trọng ra ngoài, làm tụt tỷ lệ đoán đúng.
6. **Chi phí đoán sai rẽ nhánh (*Branch Misprediction Penalty*):** Đường ống CPU hiện đại dài từ 12 đến 22 tầng. Khi gặp lệnh `Jcc`, CPU phải mất từng ấy chu kỳ mới biết chắc điều kiện đúng hay sai. Để không bị đứng hình, **Bộ dự đoán rẽ nhánh (*Branch Predictor*)** sẽ đoán trước hướng đi và **thực thi suy đoán (*speculative execution*)** các lệnh phía sau. Nếu đoán sai, toàn bộ công sức suy đoán trong ROB phải bị hủy bỏ (*pipeline flush*) và nạp lại từ đầu — cái giá phải trả là **14–20 chu kỳ** (và có thể lên tới >50 chu kỳ nếu nhánh phụ thuộc vào phép đọc RAM bị trượt cache!).
7. **Nhảy gián tiếp (`JMP reg` / `CALL [mem]`):** Rất khó đoán trên các CPU cũ (chỉ đoán trùng đích lần trước); các CPU hiện đại dùng bộ dự đoán nhánh gián tiếp (IBP/TAGE) nhận diện được mẫu lặp, nhưng bảng nhảy phân tán ngẫu nhiên vẫn có tỷ lệ đoán sai rất cao.
8. **Giới hạn của Return Stack Buffer (RSB):** Bộ đệm dự đoán lệnh `RET` chỉ chứa một số lượng ngăn xếp giới hạn (thường 16–32 mục).

### Return Stack Buffer (RSB) và Nguyên tắc Ghép cặp `CALL`/`RET`

CPU dự đoán địa chỉ trả về của lệnh `RET` bằng một ngăn xếp phần cứng LIFO chuyên dụng gọi là **Return Stack Buffer (RSB)**: mỗi lệnh `CALL` đẩy địa chỉ lệnh kế tiếp lên RSB, và mỗi lệnh `RET` rút đỉnh RSB ra làm địa chỉ dự đoán. Nếu độ sâu gọi lồng nhau vượt quá kích thước RSB (ví dụ đệ quy quá sâu), các mức bên ngoài sẽ bị đoán sai — nhưng các vòng gọi sâu bên trong vẫn được bảo toàn.

**Điều tối kỵ làm sụp đổ RSB:** Bất kỳ lệnh `CALL` nào không có `RET` tương ứng, hoặc dùng `PUSH addr; RET` như một mẹo nhảy gián tiếp, sẽ làm **lệch pha toàn bộ ngăn xếp RSB**, khiến *mọi* lệnh `RET` phía sau chuỗi gọi đều đoán sai liên hoàn! Ngoại lệ hợp lệ duy nhất là **Tail Call Optimization** (gọi đuôi):

```nasm
; Ví dụ 9.7a: Chuỗi CALL + RET thông thường trên x86-64 (căn chỉnh stack 16-byte)
Func1:
    sub   rsp, 8           ; Căn chỉnh RSP chia hết cho 16 trước CALL
    ; ... xử lý ...
    call  Func2            ; Có thể tối ưu thành JMP
    add   rsp, 8
    ret

; Ví dụ 9.7b: Tối ưu Tail Call — thay CALL + RET bằng JMP sau khi khôi phục RSP
Func1:
    sub   rsp, 8
    ; ... xử lý ...
    add   rsp, 8           ; Bắt buộc khôi phục ngăn xếp trước khi nhảy!
    jmp   Func2            ; CALL tới Func1 giờ khớp hoàn hảo với RET của Func2 trong RSB
```

### Tối ưu Cấu trúc Nhánh: Not-Taken ưu tiên & Nhân bản Epilog

Vì nhánh **không nhảy (*not-taken*)** có thông lượng tốt hơn và không làm gián đoạn luồng Fetch, hãy luôn đặt trường hợp phổ biến nhất ngay bên dưới lệnh `Jcc`:

```nasm
; Ví dụ 9.5: Đặt nhánh xảy ra thường xuyên nhất ở đường fall-through (not-taken)
Func1:
    cmp eax, 567
    je  L1                 ; Chỉ nhảy trong trường hợp hiếm gặp
    ; ... nhánh phổ biến (chạy thẳng liên tục) ...
    ret
L1: ; ... nhánh hiếm gặp ...
    ret
```

Trong các vòng lặp có `if-else`, bạn có thể xóa bỏ lệnh `JMP` vô điều kiện cuối nhánh `if` bằng cách **nhân bản phần kết vòng lặp (*loop epilog*)** (và thậm chí cả phần kết hàm nếu cần):

```nasm
; Ví dụ 9.8a (chưa tối ưu): nhánh if tốn thêm lệnh jmp End_If mỗi vòng lặp
Loop1:
    cmp  [edx+eax*4], eax
    je   ElseBranch
    ; ... Nhánh 1 (phổ biến) ...
    jmp  End_If            ; <--- Lệnh nhảy vô điều kiện thừa thãi
ElseBranch:
    ; ... Nhánh 2 ...
End_If:
    add  eax, 1
    jnz  Loop1
    ret

; Ví dụ 9.8b (đã loại bỏ JMP): nhân bản loop epilog cho cả hai nhánh
Loop1:
    cmp  [edx+eax*4], eax
    je   ElseBranch
    ; ... Nhánh 1 (phổ biến) ...
    add  eax, 1            ; Loop epilog 1
    jnz  Loop1
    ret                    ; Function epilog 1
ElseBranch:
    ; ... Nhánh 2 ...
    add  eax, 1            ; Loop epilog 2
    jnz  Loop1
    ret                    ; Function epilog 2
```

### Lập trình Không nhánh (Branchless): `CMOVcc`, `SETcc` và Phép toán Bitmask

Một nhánh được dự đoán cực tốt nếu nó gần như luôn đi một hướng, theo chu kỳ đơn giản, tương quan với nhánh trước, hoặc là vòng lặp có số lần lặp nhỏ cố định. **Cơn ác mộng thực sự** là nhánh rẽ ngẫu nhiên xấp xỉ **50% đúng / 50% sai** không có quy luật (ví dụ lọc dữ liệu ngẫu nhiên hoặc tìm kiếm nhị phân trên khóa ngẫu nhiên) — lúc này CPU đoán sai tới 50% số lần, tiêu tốn trung bình 7–10 chu kỳ lãng phí mỗi phần tử!

Giải pháp là thay nhánh bằng **mã không nhánh (*branchless code*)**:

#### 1. Di chuyển có điều kiện (`CMOVcc`) — và Cái bẫy Chuỗi Phụ thuộc!

Xét biểu thức C++ `a = (b > c) ? d : e;`:

```nasm
; Ví dụ 9.9b: Cài đặt dùng nhánh có điều kiện (Conditional Jump)
    mov     eax, [b]
    cmp     eax, [c]
    jng     L1
    mov     eax, [d]
    jmp     L2
L1: mov     eax, [e]
L2: mov     [a], eax

; Ví dụ 9.9c: Cài đặt không nhánh dùng CMOVcc
    mov     eax, [b]
    cmp     eax, [c]
    mov     eax, [d]
    cmovng  eax, [e]       ; Nếu b <= c thì ghi đè eax = [e]
    mov     [a], eax
```

**Phân tích đánh đổi cực kỳ quan trọng của Agner Fog (`CMOV` không phải lúc nào cũng thắng!):**
* **Ưu điểm của `CMOVcc`:** Loại bỏ hoàn toàn rủi ro branch misprediction (chi phí luôn ổn định 1–2 chu kỳ).
* **Nhược điểm chí mạng của `CMOVcc`:** Nó **kéo dài chuỗi phụ thuộc dữ liệu**, vì `cmov` buộc phải chờ **tất cả** các toán hạng (`b`, `c`, `d` và `e`) sẵn sàng đồng thời — và nếu `d`, `e` là các biểu thức nặng thì cả hai đều phải tính dù một cái bị vứt bỏ!
* Ngược lại, **một nhánh được dự đoán đúng lại có tác dụng PHÁ VỠ chuỗi phụ thuộc**: CPU suy đoán hướng đi trước khi `b` và `c` tính xong, nên kết quả chỉ phải đợi duy nhất `d` (hoặc `e`).

**Quy tắc kinh nghiệm:**
* Nếu đoạn mã nằm trên một chuỗi phụ thuộc dài (đặc biệt là chuỗi phụ thuộc xuyên vòng lặp) và **tỷ lệ đoán đúng > 75%**, **nhánh `Jcc` thường nhanh hơn `CMOVcc`**.
* Ví dụ kinh điển là **Tìm kiếm nhị phân (*Binary Search*)**: nếu các khóa tìm kiếm phân bố ngẫu nhiên đều trên mảng lớn (đoán đúng ~50%), `CMOVcc` nhanh hơn rõ rệt; nhưng nếu các truy vấn lặp lại gần cùng một vùng dữ liệu (đoán đúng cao), `Jcc` lại nhanh hơn nhờ phá vỡ chuỗi phụ thuộc ở mỗi bước chia đôi.
* Với số thực hoặc tìm `min`/`max`, các lệnh vector SIMD (`MINSS`/`MAXSS`/`VBLENDVPS`) thường nhanh và sạch hơn nhiều so với nhánh hay `CMOV`.

#### 2. Gán giá trị Boolean không nhánh (`SETcc`)

Khi cần gán biến `bool` (`a = b > c`), dùng họ lệnh `SETcc` (`setg`, `sete`, `setl`,...):

```nasm
; Ví dụ 9.10c: SETcc tạo kết quả 32-bit KHÔNG dính phụ thuộc thanh ghi bộ phận
mov    eax, [b]
xor    ebx, ebx    ; Phải xóa 0 trước CMP để không làm hỏng cờ RFLAGS!
cmp    eax, [c]
setg   bl          ; Chỉ ghi 8 bit thấp (nhưng ebx đã sạch, không còn phụ thuộc cũ)
mov    [a], ebx

; Ví dụ 9.10d: Khi không còn thanh ghi dư — dùng MOVZX để mở rộng sạch
mov    eax, [b]
cmp    eax, [c]
setg   al
movzx  eax, al     ; Mở rộng 0 lên 32/64 bit
mov    [a], eax
```

Nếu cần mặt nạ toàn bit 1 (`0xFFFFFFFF`) cho trường hợp `true` và `0` cho `false`, chỉ cần thêm một lệnh `neg eax` ngay sau `movzx`.

#### 3. Thủ thuật Bitmask không nhánh (`SBB`, `ADC`, `CDQ`, `SAR` + `AND`/`OR`/`XOR`)

Khi kết hợp cờ Carry `CF` hoặc dấu của số nguyên với phép toán bit, ta có thể loại bỏ hoàn toàn nhánh rẽ mà không cần tới cả `CMOV`:

```nasm
; Ví dụ 9.11–9.15: Khai thác cờ Carry (CF) không nhánh
cmp  eax, 1        ; Bật CF = 1 nếu eax == 0, ngược lại CF = 0
neg  eax           ; Bật CF = 1 nếu eax != 0, ngược lại CF = 0
adc  eax, 0        ; Tăng eax thêm 1 nếu CF == 1
sbb  eax, eax      ; Nhân bản CF ra mọi bit: (CF == 1) ? 0xFFFFFFFF : 0
rcl  eax, 1        ; Đẩy từng bit từ CF vào thanh ghi bit vector

; Ví dụ 9.16: Tính trị tuyệt đối |eax| không nhánh (3 chu kỳ, không phụ thuộc dữ liệu)
cdq                ; Nhân bản bit dấu của eax ra toàn bộ edx (tương đương sar edx, 31)
xor  eax, edx      ; Đảo toàn bộ bit nếu âm (eax ^ -1)
sub  eax, edx      ; Cộng 1 nếu âm (trừ đi -1) => bù 2 hoàn chỉnh!

; Ví dụ 9.17a: Tìm min(eax, ebx) cho số nguyên KHÔNG DẤU (unsigned), kết quả ở ebx
sub  eax, ebx      ; eax = a - b; nếu b > a thì CF = 1
sbb  edx, edx      ; edx = (b > a) ? 0xFFFFFFFF : 0
and  edx, eax      ; edx = (b > a) ? (a - b) : 0
add  ebx, edx      ; ebx = b + (a - b) = a nếu b > a, ngược lại giữ nguyên b

; Ví dụ 9.17b: Tìm min(eax, ebx) cho số nguyên CÓ DẤU (lưu ý không bị tràn hiệu a - b)
sub  eax, ebx
cdq                ; edx = (a - b < 0) ? 0xFFFFFFFF : 0 (tương đương sar edx, 31)
and  edx, eax
add  ebx, edx

; Ví dụ 9.18b: Chọn d = (a < 0) ? b : c không dùng CMOV (dùng SAR/CDQ + AND/XOR)
; Giả sử a ở eax, b ở ebx, c ở ecx -> kết quả ở edx (làm thay đổi ebx)
cdq                ; Hoặc: mov edx, eax / sar edx, 31  => mặt nạ 0xFFFFFFFF hoặc 0
xor  ebx, ecx      ; Các bit khác nhau giữa b và c
and  edx, ebx      ; Nếu a < 0 giữ (b ^ c), ngược lại thành 0
xor  edx, ecx      ; Nếu a < 0: (b ^ c) ^ c = b; nếu a >= 0: 0 ^ c = c
```

Ngoài cách dùng `XOR` ở Ví dụ 9.18b, bạn cũng có thể dùng trực tiếp `AND` + `ANDN` (hoặc `NOT` + `AND`) + `OR`: `(mask & b) | (~mask & c)` — đặc biệt ngắn gọn khi CPU hỗ trợ tập lệnh BMI1 có lệnh `ANDN` (chỉ 1 chu kỳ) và dễ chuyển thẳng sang lập trình vector SIMD (`VPAND` + `VPANDN` + `VPOR`).

---

## Tối ưu hóa Kích thước Mã lệnh (Chương 10)

Giảm kích thước mã máy không chỉ hữu ích cho hệ thống nhúng hay firmware giới hạn ROM, mà còn mang lại **lợi ích tốc độ trực tiếp** trên CPU hiệu năng cao: bộ nhớ đệm mã lệnh (L1 I-Cache) chỉ rộng 32–64 KB, còn µop Cache và Loop Stream Detector còn nhỏ hơn nhiều. Mã lệnh càng gọn thì càng ít trượt I-Cache, ít tốn chu kỳ Fetch/Decode và giữ trọn vòng lặp nóng trong µop Cache.

Nhiều người lầm tưởng mã 64-bit luôn phình to hơn 32-bit. Thực tế nhờ chế độ đánh địa chỉ **RIP-relative 32-bit** (không cần nhúng địa chỉ tuyệt đối 64-bit vào từng lệnh) và việc có tới **16 thanh ghi** (giảm mạnh các lệnh đẩy/đọc biến tạm trên stack), mã x86-64 được viết tốt thường gọn tương đương — thậm chí nhỏ hơn — mã x86 32-bit.

### 1. Chọn Dạng Lệnh Ngắn (Instruction Encoding Efficiency)

Kiến trúc x86 có nhiều quy tắc mã hóa bất đối xứng mà lập trình viên tối ưu cần thuộc lòng:

* **Dạng ngắn 1 byte:** `PUSH reg` và `POP reg` chỉ tốn 1 byte (2 byte với `R8–R15`). `XCHG EAX, reg32` chỉ tốn 1 byte nhưng chậm hơn `MOV`. Dạng 1 byte của `INC`/`DEC` chỉ tồn tại ở chế độ 32-bit (ở 64-bit, các mã byte `0x40–0x4F` đã được tái sử dụng làm tiền tố `REX`).
* **Ưu ái thanh ghi tích lũy (`AL`/`AX`/`EAX`/`RAX`):** Các lệnh `ADD`, `ADC`, `SUB`, `SBB`, `AND`, `OR`, `XOR`, `CMP`, `TEST` với hằng số lớn (không phải sign-extended 8-bit) ngắn hơn 1 byte khi đích là `EAX`:
  ```nasm
  ; Ví dụ 10.1
  add eax, 1000     ; 5 bytes  (ngắn hơn)
  add ebx, 1000     ; 6 bytes
  ```
* **Chi phí ẩn của byte SIB và thanh ghi đặc biệt:**
  * Dùng duy nhất thanh ghi nền + độ lệch ngắn hơn 1 byte so với dùng thanh ghi chỉ số có hệ số nhân (*scaled index*), hoặc dùng `ESP`/`RSP`/`R12` làm thanh ghi nền (vì mã hóa `RSP`/`R12` luôn bắt buộc kèm thêm byte SIB):
    ```nasm
    ; Ví dụ 10.2
    mov eax, [ebp+12]      ; 3 bytes (không cần SIB)
    mov eax, [esp+12]      ; 4 bytes (bắt buộc có byte SIB)
    ```
  * Dùng `EBP`/`RBP`/`R13` làm con trỏ nền **không có độ lệch** tốn thêm 1 byte so với các thanh ghi khác (phải mã hóa `[rbp+0]`):
    ```nasm
    ; Ví dụ 10.3
    mov eax, [ebx]         ; 2 bytes
    mov eax, [ebp]         ; 3 bytes (mã hóa thành [ebp+0])
    mov eax, [ebp+4]       ; 3 bytes (bằng đúng mov eax, [ebx+4])
    ```
  * Chỉ số nhân không có thanh ghi nền luôn buộc phải gắn độ lệch 4 byte dù bằng 0:
    ```nasm
    ; Ví dụ 10.4
    lea eax, [ebx+ebx]     ; 3 bytes (ngắn hơn hẳn!)
    lea eax, [ebx*2]       ; 7 bytes (bắt buộc kèm disp32 = 0)
    ```
* **Tiền tố REX cho `R8–R15` và `XMM8–XMM15`:** Trong chế độ 64-bit, dùng bất kỳ thanh ghi mở rộng nào từ `R8–R15` hoặc `XMM8–XMM15` sẽ cộng thêm 1 byte tiền tố `REX` — trừ khi lệnh đó vốn đã cần `REX.W` cho toán hạng 64-bit:
  ```nasm
  ; Ví dụ 10.5a & 10.5b
  mov eax, [rbx]    ; 2 bytes (không cần REX)
  mov eax, [r8]     ; 3 bytes (thêm REX.B)
  mov rax, [rbx]    ; 3 bytes (cần REX.W)
  mov rax, [r8]     ; 3 bytes (cùng 1 byte REX.WB -> bằng nhau!)
  ```
* **Dấu phẩy động & SIMD (`x87` vs `SSE` vs `VEX` vs `EVEX`):** Lệnh `x87` cũ ngắn hơn `SSE` (`fadd st0, st1` chỉ 2 byte so với `addsd xmm0, xmm1` 4 byte), nhưng `x87` đã lỗi thời trên x86-64. Với `AVX-512`, tuy tiền tố `EVEX` dài 4 byte (dài hơn `VEX` 1–2 byte), nó lại hỗ trợ cơ chế nén độ lệch **compressed disp8\*N** (1 byte độ lệch nhân với kích thước vector), giúp nhiều lệnh truy cập mảng thực tế lại ngắn hơn bản AVX2 dùng độ lệch 4 byte!

### 2. Rút gọn Hằng số, Địa chỉ và Cách Xử lý Hằng số 64-bit

Mọi hằng số, độ lệch địa chỉ và khoảng cách nhảy nằm trong đoạn có dấu **$[-128, +127]$** đều có dạng mã hóa rút gọn 1 byte (*sign-extended imm8/disp8*):

* **Nhảy ngắn (*short jump*):** Chỉ 2 byte (trong phạm vi $\pm 127$ byte), so với 5 byte (`JMP near`) hoặc 6 byte (`Jcc near`).
* **Thay nhiều địa chỉ tĩnh bằng 1 con trỏ nền (`Example 10.7`):** Nếu nhiều biến tĩnh nằm cách nhau dưới 128 byte, nạp địa chỉ nền bằng `lea rax, [mem1]` rồi truy xuất `[rax + (mem2 - mem1)]` chỉ tốn 3 byte mỗi lệnh thay vì 6–7 byte.
* **Mẹo biên giới `-128` và thay thế `TEST` (`Example 10.8–10.10`):**
  ```nasm
  ; Ví dụ 10.8: Tận dụng hằng số 8-bit có dấu [-128..+127]
  add ebx, 128            ; 6 bytes (vượt +127 -> phải dùng imm32)
  sub ebx, -128           ; 3 bytes (tương đương, dùng imm8 = 0x80!)

  ; Ví dụ 10.9: TEST không có dạng imm8 mở rộng dấu -> thay bằng lệnh ngắn hơn
  test ebx, 8             ; 6 bytes
  test bl,  8             ; 3 bytes (chỉ kiểm tra byte thấp)
  bt   ebx, 3             ; 4 bytes (kiểm tra bit 3 qua cờ CF)

  ; Ví dụ 10.10: Nạp hằng số nhỏ vào thanh ghi 32-bit
  mov eax, 0              ; 5 bytes  -->  xor eax, eax  ; 2 bytes
  mov eax, -1             ; 5 bytes  -->  or  eax, -1   ; 3 bytes
  ```
* **Hằng số 64-bit trong chế độ x86-64 (`Example 10.12`):** Có tới 3 dạng nạp hằng vào thanh ghi 64-bit với kích thước chênh lệch gấp đôi:
  ```nasm
  ; Ví dụ 10.12: Ba dạng mã hóa hằng số 64-bit
  mov rax, 0x123456789ABCDEF0  ; 10 bytes (imm64 đầy đủ)
  mov rax, -100                ;  7 bytes (imm32 mở rộng dấu -> 64 bit)
  mov eax, 100                 ;  5 bytes (imm32 mở rộng 0 -> tự xóa 32 bit cao của RAX!)
  ```
  Hãy luôn viết đích là thanh ghi 32-bit (`mov eax, 100`) bất cứ khi nào hằng số nằm trong $[0, 2^{32}-1]$ để ép trình hợp dịch chọn dạng 5 byte tối ưu nhất.
* **Quy tắc kích thước thanh ghi địa chỉ 64-bit (`Example 10.13–10.14`):** Bên trong dấu ngoặc vuông `[...]` (cả trong `MOV` lẫn `LEA`), **luôn dùng thanh ghi 64-bit** để tránh tiền tố đổi kích thước địa chỉ `0x67`; còn bên ngoài ngoặc vuông, dùng thanh ghi 32-bit bất cứ khi nào giá trị chắc chắn nhỏ hơn $2^{32}$:
  ```nasm
  ; Ví dụ 10.14: LEA trong chế độ 64-bit
  lea eax, [ebx + ecx]    ; 4 bytes (dính tiền tố 0x67 — TUYỆT ĐỐI TRÁNH!)
  lea eax, [rbx + rcx]    ; 3 bytes (TỐI ƯU NHẤT khi kết quả < 2^32)
  lea rax, [rbx + rcx]    ; 4 bytes (cần REX.W, dùng khi cần địa chỉ 64-bit)
  ```

### 3. Tối ưu Bảng nhảy (Jump Tables) trong Chế độ 64-bit

Bảng nhảy cho câu lệnh `switch` cỡ lớn chứa con trỏ 64-bit sẽ tốn 8 byte/mục và bắt buộc trình nạp hệ điều hành phải thực hiện tái định vị (*relocation*) — vi phạm tính mã độc lập vị trí (*PIC*) của thư viện chia sẻ (`.so`/`.dll`). Agner Fog trình bày 5 kỹ thuật cài đặt Jump Table tối ưu hơn:

```nasm
; Ví dụ 10.15a: Bảng con trỏ 64-bit tuyệt đối (8 bytes/mục, cần relocation)
section .data
JumpTable dq Label1, Label2, Label3
section .text
    mov eax, [n]
    lea rdx, [rel JumpTable]
    jmp qword [rdx + rax*8]

; Ví dụ 10.15c: Bảng độ lệch tự tương đối 32-bit (Self-relative — chuẩn PIC trên Linux/macOS, 4 bytes/mục)
section .rodata
JumpTable: dd Label1 - JumpTable, Label2 - JumpTable, Label3 - JumpTable
section .text
    default rel
    mov   eax, [n]
    lea   rdx, [JumpTable]
    movsxd rax, dword [rdx + rax*4]   ; Mở rộng dấu độ lệch 32-bit
    add   rax, rdx                    ; Địa chỉ đích = JumpTable + offset
    jmp   rax

; Ví dụ 10.15d: Siêu gọn bằng độ lệch 16-bit (2 bytes/mục, dùng khi mọi nhãn trong phạm vi ±32 KB)
section .rodata
JumpTable16: dw 0, Label2 - Label1, Label3 - Label1
section .text
    default rel
    mov   eax, [n]
    lea   rdx, [JumpTable16]
    movsx rax, word [rdx + rax*2]     ; Mở rộng dấu độ lệch 16-bit
    lea   rdx, [Label1]
    add   rax, rdx
    jmp   rax
```

Trên Windows 64-bit (MASM), ta còn có dạng **Image-Relative** dùng toán tử `imagerel(Label)` (4 byte/mục) cộng với `lea rdx, [__ImageBase]`, cũng hoàn toàn không cần relocation và tương thích trọn vẹn với ASLR.

### 4. Căn chỉnh Vòng lặp: Kéo dài Lệnh & Sử dụng Multi-byte NOP (`0F 1F ...`)

Để căn chỉnh nhãn đầu vòng lặp (thường là bội số 16 hoặc 32 byte), giải pháp ngây thơ nhất là chèn một chuỗi nhiều lệnh `NOP` 1 byte (`90 90 90 90 90 ...`). Điều này cực kỳ lãng phí vì mỗi byte `0x90` bị giải mã thành một lệnh riêng, chiếm sạch băng thông Decode/Retire (4–8 lệnh/chu kỳ)!

Có hai kỹ thuật căn chỉnh chuẩn mực trong kỹ nghệ hợp ngữ:

1. **Kéo dài các lệnh đứng trước vòng lặp (Chương 10.6):** Thay vì chèn NOP, ta dùng dạng mã hóa dài hơn của các lệnh có sẵn ngay trước nhãn vòng lặp (ví dụ thêm `disp8 = 0` như `[ebx+0]`, dùng hằng `imm32` thay vì `imm8`, thêm byte SIB, hoặc dùng 1 tiền tố `REX` rỗng `0x40` ở chế độ 64-bit). Lưu ý **tuyệt đối không** đặt tiền tố giả ngay trước một nhãn đích nhảy (`Example 10.23`), vì cùng một lệnh sẽ bắt đầu ở hai địa chỉ khác nhau khi đi thẳng xuống so với khi nhảy vào nhãn, gây rối loạn bộ đánh dấu ranh giới lệnh (*predecode boundary cache*)!
2. **Dùng Multi-byte NOP chính thức (`0F 1F ...` — Chương 10.7):** Họ lệnh NOP dài chuẩn hóa bởi Intel/AMD dùng opcode `0F 1F` kèm một toán hạng bộ nhớ giả (ModRM + SIB + disp8/disp32) và tùy chọn tiền tố `66H`. Toàn bộ chuỗi lên tới 9–15 byte này chỉ được CPU giải mã thành **một lệnh duy nhất (0 hoặc 1 µop không tốn tài nguyên thực thi)** — nhanh và sạch hơn nhiều so với các pseudo-NOP cũ như `mov eax, eax` hay `lea rax, [rax+0]` (vốn có thể tạo phụ thuộc dữ liệu giả).

**Bảng mã Multi-byte NOP chuẩn khuyến nghị của Intel/AMD (1 đến 9 byte):**

| Độ dài | Chuỗi byte mã máy (Hex) | Biểu diễn hợp ngữ tương đương |
| :---: | :--- | :--- |
| 1 byte | `90` | `nop` |
| 2 byte | `66 90` | `66 nop` |
| 3 byte | `0F 1F 00` | `nop dword ptr [rax]` |
| 4 byte | `0F 1F 40 00` | `nop dword ptr [rax + 0]` |
| 5 byte | `0F 1F 44 00 00` | `nop dword ptr [rax + rax*1 + 0]` |
| 6 byte | `66 0F 1F 44 00 00` | `nop word ptr [rax + rax*1 + 0]` |
| 7 byte | `0F 1F 80 00 00 00 00` | `nop dword ptr [rax + 00000000h]` |
| 8 byte | `0F 1F 84 00 00 00 00 00` | `nop dword ptr [rax + rax*1 + 00000000h]` |
| 9 byte | `66 0F 1F 84 00 00 00 00 00` | `nop word ptr [rax + rax*1 + 00000000h]` |

Trong NASM/GAS/MASM hiện đại, bạn chỉ cần dùng chỉ thị `ALIGN 16` hoặc `ALIGN 32` (với tùy chọn `.p2align 5` trên GAS) và trình hợp dịch sẽ tự động sinh chuỗi Multi-byte NOP tối ưu nhất.

---

:::modern2026 Vi kiến trúc Siêu rộng 2026 (Lion Cove & Zen 5) và Cái giá Hiệu năng của Bảo mật Thực thi Suy đoán | status=evolved
Các nguyên lý cốt lõi của Agner Fog về Out-of-Order, Register Renaming, Breaking Dependency Chains và Branchless vẫn là nền tảng bất biến, nhưng quy mô phần cứng năm 2026 đã mở rộng vượt bậc đồng thời xuất hiện một yếu tố chi phí mới: **các cơ chế vá lỗ hổng kênh kề thực thi suy đoán (*Transient Execution Attacks*)**.

1. **Độ rộng Đường ống & Cửa sổ OoO khổng lồ (2024–2026):**
   * **Intel Golden Cove → Raptor Cove → Lion Cove (Core Ultra 200 / Arrow Lake & Lunar Lake):** Mở rộng từ 6-wide lên **8-wide Decode / 8-wide Allocation**, bộ đệm sắp xếp lại **ROB đạt 512–576 mục**, µop Cache lớn (~5.25K µops) và lên tới **12–18 cổng thực thi** (gồm 6 ALU số nguyên độc lập). Nhờ cửa sổ OoO cực lớn, CPU có thể "nhìn xuyên" hàng trăm lệnh để che giấu độ trễ L2/L3 tốt hơn nhiều — nhưng điều đó cũng khiến **chuỗi phụ thuộc dữ liệu dài** trở nên lãng phí hơn bao giờ hết (tới 6–8 đơn vị thực thi bị bỏ đói cùng lúc!).
   * **AMD Zen 4 → Zen 5 (Ryzen 9000 / EPYC Turin):** Zen 5 đột phá với **Dual 4-wide Decoders** (tổng cộng 8-wide decode song song trên hai luồng hoặc hai nhánh dự đoán trước), **8-wide Dispatch**, **ROB 448 mục**, 6 cổng ALU số nguyên, 3 Load AGU + 2 Store AGU, cùng khả năng dự đoán **2 nhánh được nhảy (*2 taken branches*) mỗi chu kỳ** nhờ BTB dung lượng hàng chục nghìn mục kết hợp thuật toán **TAGE-SC-L**.
   * **Hệ quả cho lập trình viên:** Quy tắc tách nhiều thanh ghi cộng dồn (`N = Latency / Reciprocal Throughput`) nay càng quan trọng — trên Zen 5/Lion Cove, nhiều vòng lặp số nguyên/vector cần 6–8 biến cộng dồn độc lập mới chạm trần phần cứng.

2. **Tác động Hiệu năng của các Cơ chế Chống Tấn công Thực thi Suy đoán (Spectre v2, BHI, Retbleed):**
   * Từ sau năm 2018 đến 2026, hàng loạt lỗ hổng khai thác chính bộ dự đoán rẽ nhánh (BTB/RSB/IBP) như **Spectre v2**, **Branch History Injection (BHI)** và **Retbleed** đã buộc hệ điều hành và CPU phải dựng các hàng rào cách ly đắt đỏ:
     * **`Retpoline`:** Thay lệnh nhảy/gọi gián tiếp (`JMP rax` / `CALL rax`) bằng một "bẫy suy đoán vô hạn" dùng `CALL` + `PAUSE` + `LFENCE` + sửa địa chỉ trả về trên stack rồi `RET`. Nó cố tình ép RSB quay vòng trong bẫy vô hại để chặn Spectre v2, nhưng đánh đổi bằng việc **mất hoàn toàn khả năng dự đoán nhánh gián tiếp** và làm chậm lời gọi hàm ảo / bảng nhảy (vì vậy trên CPU mới đã nhường chỗ cho `eIBRS` + **Intel CET / FineIBT**).
     * **`IBPB` (*Indirect Branch Prediction Barrier*):** Lệnh MSR xóa sạch trạng thái bộ dự đoán nhánh gián tiếp khi chuyển ngữ cảnh giữa các tiến trình/VM khác mức tin cậy — gây sụt giảm tỷ lệ đoán nhánh tức thời sau mỗi context switch.
     * **`BHI` Mitigations & `BHB` Clearing:** Trên các CPU bị ảnh hưởng bởi BHI (Native BHI / Spectre-BHI), nhân Linux/Windows phải chèn chuỗi vòng lặp ngắn xóa lịch sử nhánh (*Branch History Buffer clearing*) tại ranh giới syscall/interrupt, cộng thêm hàng chục chu kỳ overhead cho mỗi syscall.
     * **`FineIBT` (Indirect Branch Tracking tinh chỉnh):** Kết hợp chỉ thị phần cứng Intel CET `ENDBR64` với kiểm tra băm chữ ký hàm ngay đầu hàm đích — bảo vệ các lời gọi gián tiếp hiệu quả hơn Retpoline nhưng yêu cầu mã hợp ngữ viết tay cho hệ thống bật CET **bắt buộc phải đặt lệnh `endbr64`** tại mọi điểm vào hàm có thể được gọi gián tiếp qua con trỏ hàm hay bảng nhảy!
:::
