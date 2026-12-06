> **Nguồn nguyên tác:** *Phrack Magazine*, Tập 7, Số 49 (*Volume Seven, Issue Forty-Nine*), Bài số 14 trên 16 (*File 14 of 16*), ngày 8 tháng 11 năm 1996.
> **Tác giả:** Aleph One (Elias Levy) — BugTraq, r00t, và Underground.Org.
> **Tiêu đề gốc:** *Smashing The Stack For Fun And Profit* (Phá vỡ Ngăn xếp vì Niềm vui và Lợi ích).

> **`smash the stack`** [lập trình C] *động từ/danh từ*. Trên nhiều bản cài đặt ngôn ngữ C, có thể làm hỏng ngăn xếp thực thi (execution stack) bằng cách ghi vượt quá ranh giới cuối của một mảng được khai báo tự động (`auto`) trong một thủ tục (routine). Đoạn mã làm điều này được gọi là *phá vỡ ngăn xếp* (smash the stack), và có thể khiến lệnh trả về (return) từ thủ tục đó nhảy tới một địa chỉ ngẫu nhiên. Điều này tạo ra một trong những lỗi phụ thuộc dữ liệu (data-dependent bugs) xảo quyệt nhất từng được nhân loại biết đến. Các biến thể thuật ngữ bao gồm *trash the stack* (làm rác ngăn xếp), *scribble the stack* (viết bậy lên ngăn xếp), *mangle the stack* (làm méo mó ngăn xếp); thuật ngữ *mung the stack* không được sử dụng vì hành động này vốn không bao giờ được thực hiện một cách cố ý. Xem thêm: *spam*, *alias bug*, *fandango on core*, *memory leak*, *precedence lossage*, *overrun screw*.
> *(Trích The Jargon File — lời đề từ gốc của Aleph One)*

## Mở đầu (Introduction)

Trong vài tháng gần đây, số lượng các lỗ hổng tràn bộ đệm (buffer overflow vulnerabilities) được phát hiện và khai thác đã gia tăng đột biến. Một số ví dụ điển hình bao gồm `syslog`, `splitvt`, `sendmail 8.7.5`, tiện ích `mount` trên Linux/FreeBSD, thư viện `Xt` (X Toolkit Intrinsics), lệnh `at`, v.v. Bài viết này nhằm giải thích bản chất của tràn bộ đệm là gì, và cách thức hoạt động của các mã khai thác (exploits) nhắm vào chúng.

Người đọc cần có kiến thức cơ bản về hợp ngữ (assembly). Việc hiểu các khái niệm về bộ nhớ ảo (virtual memory) và có kinh nghiệm sử dụng trình gỡ lỗi `gdb` sẽ rất hữu ích nhưng không bắt buộc. Trong suốt bài viết, chúng ta cũng giả định rằng mình đang làm việc trên bộ vi xử lý **Intel x86** và hệ điều hành là **Linux**.

Trước khi bắt đầu, hãy thống nhất một vài định nghĩa cơ bản: **Bộ đệm (buffer)** đơn giản là một khối bộ nhớ máy tính liên tiếp (contiguous block of computer memory) lưu giữ nhiều phần tử có cùng kiểu dữ liệu. Các lập trình viên C thường gắn khái niệm bộ đệm với *mảng* (arrays) — phổ biến nhất là mảng ký tự (character arrays). Giống như mọi biến khác trong C, mảng có thể được khai báo ở dạng *tĩnh* (static) hoặc *động* (dynamic). Các biến tĩnh được cấp phát tại thời điểm nạp chương trình (load time) trên **phân đoạn dữ liệu (data segment)**. Các biến động được cấp phát tại thời điểm chạy (run time) trên **ngăn xếp (stack)**. *Tràn* (overflow) có nghĩa là chảy tràn hoặc đổ vượt quá đỉnh, miệng hay ranh giới cho phép. Trong bài viết này, chúng ta sẽ chỉ tập trung vào hiện tượng tràn các bộ đệm động, hay còn gọi là **lỗi tràn bộ đệm trên ngăn xếp (stack-based buffer overflows)**.

:::note Ghi chú về thuật ngữ "biến động" của năm 1996
Trong ngôn ngữ C chuẩn (ISO C), biến cục bộ khai báo bên trong hàm thực chất có thời gian lưu trữ tự động (*automatic storage duration* — từ khóa `auto`), được cấp phát trên Stack khi vào hàm. Aleph One gọi chúng là "biến động" (*dynamic variables*) để đối lập với biến tĩnh (*static variables*) trên phân đoạn dữ liệu, và phân biệt với bộ nhớ cấp phát động trên **Heap** qua `malloc()`/`free()` (vốn là mục tiêu của lớp lỗ hổng *Heap-based Buffer Overflow* được khai thác rộng rãi vài năm sau đó).
:::

---

## Tổ chức Bộ nhớ Tiến trình (Process Memory Organization)

Để hiểu bộ đệm ngăn xếp là gì, trước tiên chúng ta phải hiểu cách một tiến trình (process) được tổ chức trong bộ nhớ. Mỗi tiến trình được chia thành ba vùng chính: **Text** (Mã lệnh), **Data** (Dữ liệu) và **Stack** (Ngăn xếp). Chúng ta sẽ tập trung vào vùng ngăn xếp, nhưng trước hết cần điểm qua tổng quan về các vùng còn lại.

**Vùng Text (Text region)** được chương trình ấn định cố định và bao gồm mã thực thi (các chỉ thị máy — instructions) cùng dữ liệu chỉ đọc (read-only data). Vùng này tương ứng với phân đoạn `.text` trong tệp thực thi (executable file). Thông thường, vùng Text được đánh dấu là **chỉ đọc (read-only)** và bất kỳ nỗ lực ghi nào vào vùng này sẽ dẫn đến lỗi vi phạm phân đoạn (*segmentation violation* — `SIGSEGV`).

**Vùng Data (Data region)** chứa dữ liệu đã khởi tạo (initialized data) và dữ liệu chưa khởi tạo (uninitialized data). Các biến tĩnh (static variables) và biến toàn cục được lưu trữ trong vùng này. Vùng Data tương ứng với hai phân đoạn `.data` và `.bss` của tệp thực thi. Kích thước của vùng này có thể được thay đổi bằng lời gọi hệ thống `brk(2)`. Nếu việc mở rộng dữ liệu `.bss` (vùng Heap) hoặc mở rộng ngăn xếp người dùng (user stack) làm cạn kiệt bộ nhớ khả dụng, tiến trình sẽ bị chặn tạm thời (blocked) và được lập lịch chạy lại với một không gian bộ nhớ lớn hơn. Bộ nhớ mới được bổ sung vào khoảng trống nằm giữa phân đoạn dữ liệu và phân đoạn ngăn xếp.

```text
                             /------------------\  lower
                             |                  |  memory
                             |       Text       |  addresses
                             |                  |
                             |------------------|
                             |   (Initialized)  |
                             |        Data      |
                             |  (Uninitialized) |
                             |------------------|
                             |                  |
                             |       Stack      |  higher
                             |                  |  memory
                             \------------------/  addresses

                         Fig. 1 Process Memory Regions
```
*Hình 1 (Nguyên tác): Các vùng bộ nhớ của một tiến trình — từ địa chỉ bộ nhớ thấp (lower memory addresses) ở trên đến địa chỉ bộ nhớ cao (higher memory addresses) ở dưới.*

:::concept Giải phẫu Phân đoạn Bộ nhớ ELF (.text, .data, .bss, Heap và Stack)
Khi nhân Linux nạp một tệp thực thi định dạng ELF vào không gian địa chỉ ảo của tiến trình, ba vùng lớn mà Aleph One mô tả được ánh xạ chi tiết theo thứ tự từ địa chỉ thấp lên địa chỉ cao như sau:

| Vùng / Phân đoạn | Quyền trang nhớ (1996) | Quyền trang nhớ (2026) | Nội dung lưu trữ | Chiều mở rộng |
| :--- | :--- | :--- | :--- | :--- |
| **`.text`** | `R-X` (Đọc, Thực thi) | `R-X` | Mã máy đã biên dịch của chương trình | Cố định |
| **`.rodata`** | `R--` (Chỉ đọc) | `R--` | Hằng chuỗi (như `"/bin/sh"`), bảng nhảy | Cố định |
| **`.data`** | `RW-` (Đọc, Ghi) | `RW-` | Biến toàn cục / `static` **đã khởi tạo** khác 0 | Cố định |
| **`.bss`** | `RW-` | `RW-` | Biến toàn cục / `static` **chưa khởi tạo** (mặc định bằng 0) | Cố định |
| **Heap** | `RWX` / `RW-` | `RW-` (Không thực thi) | Bộ nhớ cấp phát động qua `malloc()`/`brk(2)`/`mmap()` | Tăng dần về địa chỉ cao |
| **Stack** | `RWX` (**Đọc, Ghi, Thực thi**) | `RW-` (Không thực thi — `NX`) | Khung ngăn xếp hàm, biến cục bộ, `SFP`, `RET`, `argv`/`envp` | Giảm dần về địa chỉ thấp |

Lưu ý điểm mấu chốt khiến bài báo năm 1996 có thể thực thi shellcode: trên Linux x86 năm 1996, CPU 32-bit chưa có bit phần cứng **NX (No-Execute)** trên trang nhớ (page table entry), nên mọi trang có quyền Đọc (`R`) đều mặc nhiên có quyền Thực thi (`X`). Do đó, vùng **Stack** và **Data/Heap** đều có quyền `RWX` — cho phép CPU nhảy thẳng vào dữ liệu do người dùng nhập và chạy chúng như mã lệnh hợp lệ!
:::

---

## Ngăn xếp là gì? (What Is A Stack?)

**Ngăn xếp (stack)** là một kiểu dữ liệu trừu tượng (abstract data type) được sử dụng rất phổ biến trong khoa học máy tính. Một ngăn xếp các đối tượng có đặc tính rằng đối tượng cuối cùng được đặt vào ngăn xếp sẽ là đối tượng đầu tiên được lấy ra. Đặc tính này thường được gọi là hàng đợi *vào sau, ra trước* — **LIFO (Last In, First Out)**.

Nhiều thao tác được định nghĩa trên ngăn xếp, trong đó hai thao tác quan trọng nhất là **`PUSH`** và **`POP`**:
- **`PUSH`**: Thêm một phần tử mới vào đỉnh của ngăn xếp (top of the stack).
- **`POP`**: Ngược lại, làm giảm kích thước ngăn xếp đi một phần tử bằng cách gỡ bỏ phần tử cuối cùng đang nằm ở đỉnh ngăn xếp.

---

## Tại sao chúng ta sử dụng Ngăn xếp? (Why Do We Use A Stack?)

Các máy tính hiện đại được thiết kế hướng đến nhu cầu của những ngôn ngữ lập trình bậc cao. Kỹ thuật quan trọng nhất để cấu trúc hóa chương trình do các ngôn ngữ bậc cao đưa ra chính là **thủ tục (procedure)** hay **hàm (function)**. Xét ở một khía cạnh, một lời gọi thủ tục làm thay đổi luồng điều khiển (flow of control) hệt như một lệnh nhảy (jump); nhưng khác với lệnh nhảy, sau khi hoàn tất công việc của mình, một hàm sẽ **trả quyền điều khiển (return control)** về câu lệnh hoặc chỉ thị ngay sau vị trí lời gọi. Lớp trừu tượng bậc cao này được hiện thực hóa nhờ sự trợ giúp của ngăn xếp.

Ngăn xếp cũng được dùng để cấp phát động các **biến cục bộ (local variables)** sử dụng trong hàm, để **truyền tham số (pass parameters)** cho hàm, và để **trả về giá trị (return values)** từ hàm.

---

## Vùng Ngăn xếp (The Stack Region)

Ngăn xếp là một khối bộ nhớ liên tiếp chứa dữ liệu. Một thanh ghi gọi là **con trỏ ngăn xếp (Stack Pointer — `SP`)** luôn trỏ tới đỉnh của ngăn xếp (top of the stack). Đáy của ngăn xếp (bottom of the stack) nằm ở một địa chỉ cố định. Kích thước của ngăn xếp được nhân hệ điều hành (kernel) tự động điều chỉnh động tại thời điểm chạy. CPU cung cấp sẵn các chỉ thị phần cứng để thực hiện thao tác `PUSH` đẩy dữ liệu vào và `POP` lấy dữ liệu ra khỏi ngăn xếp.

Ngăn xếp bao gồm các **khung ngăn xếp logic (logical stack frames)** được đẩy vào khi gọi một hàm và lấy ra khi hàm trả về. Một khung ngăn xếp chứa:
- Các tham số truyền vào hàm (parameters),
- Các biến cục bộ của hàm (local variables), và
- Dữ liệu cần thiết để khôi phục lại khung ngăn xếp trước đó — bao gồm cả giá trị của **con trỏ lệnh (Instruction Pointer — `IP`/`EIP`)** tại thời điểm thực hiện lời gọi hàm.

Tùy thuộc vào kiến trúc cài đặt, ngăn xếp sẽ phát triển **đi xuống (grow down — hướng về phía các địa chỉ bộ nhớ thấp hơn)** hoặc **đi lên (grow up)**. Trong các ví dụ của bài viết, chúng ta sẽ sử dụng ngăn xếp phát triển đi xuống. Đây là chiều phát triển của ngăn xếp trên rất nhiều dòng máy tính, bao gồm các bộ vi xử lý **Intel, Motorola, SPARC và MIPS**. Cách hoạt động của con trỏ ngăn xếp (`SP`) cũng phụ thuộc vào cài đặt cụ thể: nó có thể trỏ tới địa chỉ cuối cùng đang chứa dữ liệu trên ngăn xếp, hoặc trỏ tới địa chỉ trống khả dụng tiếp theo ngay sau ngăn xếp. Trong phần thảo luận của chúng ta, ta giả định `SP` trỏ tới địa chỉ cuối cùng đang được sử dụng trên ngăn xếp.

Ngoài con trỏ ngăn xếp (`SP`) luôn trỏ tới đỉnh ngăn xếp (địa chỉ số thấp nhất), việc có thêm một **con trỏ khung (Frame Pointer — `FP`)** trỏ tới một vị trí cố định bên trong khung ngăn xếp tỏ ra rất thuận tiện. Một số tài liệu còn gọi nó là *con trỏ cơ sở cục bộ* (Local Base Pointer — `LB`). Về mặt nguyên tắc, các biến cục bộ hoàn toàn có thể được tham chiếu bằng khoảng cách lệch (offset) tính từ `SP`. Tuy nhiên, mỗi khi các từ dữ liệu (words) được `PUSH` vào hoặc `POP` ra khỏi ngăn xếp, các độ lệch này lại thay đổi liên tục. Mặc dù trong một số trường hợp trình biên dịch có thể theo dõi số từ hiện có trên ngăn xếp để hiệu chỉnh offset, nhưng ở nhiều trường hợp khác nó không thể làm vậy, và trong mọi tình huống việc đó đòi hỏi công tác quản trị phức tạp. Hơn nữa, trên một số dòng máy như các bộ xử lý nền tảng Intel, việc truy xuất một biến ở khoảng cách xác định từ `SP` đòi hỏi nhiều chỉ thị lệnh hơn.

Hệ quả là nhiều trình biên dịch sử dụng một thanh ghi thứ hai — `FP` — để tham chiếu cả biến cục bộ lẫn tham số, bởi vì khoảng cách từ chúng tới `FP` **không hề thay đổi** trước các lệnh `PUSH` và `POP`. Trên CPU Intel, thanh ghi **`BP` (`EBP`)** được dùng cho mục đích này. Trên CPU Motorola (68k), bất kỳ thanh ghi địa chỉ nào ngoại trừ `A7` (con trỏ ngăn xếp) đều có thể đảm nhiệm vai trò đó. Vì chiều phát triển đi xuống của ngăn xếp, các **tham số thực tế (actual parameters)** có **offset dương** (`+8(%ebp)`, `+12(%ebp)`, ...) còn các **biến cục bộ (local variables)** có **offset âm** (`-4(%ebp)`, `-8(%ebp)`, ...) tính từ `FP`.

Việc đầu tiên một thủ tục phải làm khi được gọi là lưu lại giá trị `FP` cũ của hàm gọi (để có thể khôi phục khi thoát thủ tục). Tiếp theo, nó sao chép `SP` vào `FP` nhằm thiết lập `FP` mới cho khung hiện tại, rồi dịch chuyển `SP` để dành chỗ cho các biến cục bộ. Đoạn mã này được gọi là **phần mở đầu thủ tục (procedure prolog / prologue)**. Khi thoát khỏi thủ tục, ngăn xếp phải được dọn dẹp trở lại — thao tác này gọi là **phần kết thúc thủ tục (procedure epilog / epilogue)**. Các chỉ thị `ENTER` và `LEAVE` của Intel, cũng như `LINK` và `UNLINK` của Motorola, đã được cung cấp sẵn để thực hiện phần lớn công việc prolog và epilog một cách hiệu quả.

Hãy cùng xem hình dạng của ngăn xếp trong một ví dụ đơn giản sau đây:

```c
/* example1.c */
void function(int a, int b, int c) {
   char buffer1[5];
   char buffer2[10];
}

void main() {
  function(1,2,3);
}
```

Để hiểu chương trình làm gì khi gọi `function()`, ta biên dịch nó bằng `gcc` kèm cờ `-S` để xuất ra mã hợp ngữ:

```bash
$ gcc -S -o example1.s example1.c
```

Quan sát mã hợp ngữ đầu ra, ta thấy lời gọi `function()` được dịch thành:

```asm
        pushl $3
        pushl $2
        pushl $1
        call function
```

Đoạn mã trên đẩy 3 đối số của `function` theo thứ tự **ngược lại** (từ phải sang trái: `3`, `2`, `1`) lên ngăn xếp, rồi gọi `function()`. Chỉ thị `call` sẽ tự động đẩy con trỏ lệnh (`IP` / `EIP`) lên ngăn xếp. Chúng ta sẽ gọi giá trị `IP` được lưu này là **địa chỉ trả về (`RET` — Return Address)**. Việc đầu tiên được thực hiện bên trong `function` là phần mở đầu thủ tục (procedure prolog):

```asm
        pushl %ebp
        movl %esp,%ebp
        subl $20,%esp
```

Đoạn prolog này đẩy `EBP` (con trỏ khung cũ) lên ngăn xếp. Sau đó nó sao chép `SP` (`%esp`) hiện tại vào `EBP`, biến giá trị đó thành con trỏ khung `FP` mới. Chúng ta sẽ gọi con trỏ khung cũ vừa được lưu trên ngăn xếp là **`SFP` (Saved Frame Pointer)**. Cuối cùng, nó cấp phát không gian cho các biến cục bộ bằng cách trừ kích thước của chúng khỏi `SP` (`subl $20, %esp`).

Chúng ta phải nhớ rằng bộ nhớ chỉ có thể được định địa chỉ hiệu quả theo **bội số của kích thước từ máy (word size)**. Một từ máy (*word*) trong trường hợp này (x86 32-bit) dài **4 byte**, tức **32 bit**. Vì vậy, bộ đệm 5 byte `buffer1[5]` thực chất sẽ chiếm **8 byte** (2 từ máy) bộ nhớ, còn bộ đệm 10 byte `buffer2[10]` sẽ chiếm **12 byte** (3 từ máy) bộ nhớ. Đó chính là lý do thanh ghi `SP` bị trừ đi `8 + 12 = 20` byte. Với bố cục đó, ngăn xếp của chúng ta khi `function()` được gọi có dạng như sau (mỗi dấu cách đại diện cho 1 byte):

```text
bottom of                                                            top of
memory                                                               memory
           buffer2       buffer1   sfp   ret   a     b     c
<------   [            ][        ][    ][    ][    ][    ][    ]

top of                                                            bottom of
stack                                                                 stack
```
*Sơ đồ ngăn xếp gốc của `example1.c`: Địa chỉ thấp nằm bên trái (`bottom of memory` / `top of stack`), địa chỉ cao nằm bên phải (`top of memory` / `bottom of stack`). Chiều phát triển ngăn xếp hướng sang trái (`<------`).*

:::concept Cơ chế Tầng thấp của CALL / Prolog / LEAVE / RET và Đối chiếu Cú pháp AT&T vs Intel
Để đọc mượt mọi kết xuất GDB trong bài báo của Aleph One (vốn dùng **cú pháp AT&T** mặc định của GNU Assembler / GDB) và đối chiếu với tài liệu hiện đại (thường dùng **cú pháp Intel**), cần nắm vững quy tắc đảo chiều toán hạng và chuyển động chính xác của `ESP`/`EBP`:

**1. Đối chiếu Cú pháp AT&T (GDB/GCC gốc) vs Intel (NASM/IDA/x64dbg):**
| Cú pháp AT&T (`nguồn, đích`) | Cú pháp Intel (`đích, nguồn`) | Ý nghĩa tác động lên CPU x86 |
| :--- | :--- | :--- |
| `pushl $3` | `push 3` | `ESP = ESP - 4`; ghi hằng số 32-bit `0x00000003` vào `[ESP]` |
| `movl %esp, %ebp` | `mov ebp, esp` | Sao chép giá trị từ `ESP` sang `EBP` (cú pháp AT&T ghi `nguồn` trước, `đích` sau!) |
| `subl $20, %esp` | `sub esp, 20` | `ESP = ESP - 20` (dành 20 byte trên Stack) |
| `movl $0x0, 0xfffffffc(%ebp)` | `mov dword ptr [ebp - 4], 0` | Ghi `0` vào 4 byte tại địa chỉ `EBP - 4` (vì `0xfffffffc` là số bù 2 của `-4` ở hệ 32-bit) |
| `leal 0x8(%esi), %ecx` | `lea ecx, [esi + 8]` | Tính địa chỉ hiệu dụng `ESI + 8` và nạp vào `ECX` (không đọc RAM) |

**2. Chu trình dịch chuyển `ESP`, `EBP`, `EIP` qua một lời gọi hàm:**
- **`call function`**: Tương đương cặp thao tác nguyên tử `push eip_next` (`ESP -= 4; [ESP] = địa chỉ lệnh ngay sau call`) rồi `jmp function` (`EIP = địa chỉ function`).
- **Prolog (`push ebp; mov ebp, esp; sub esp, 20`)**:
  1. `push ebp`: `ESP -= 4; [ESP] = old_EBP` (lưu `SFP`).
  2. `mov ebp, esp`: Neo cố định `EBP = ESP`. Từ đây:
     - `[EBP + 0]` = `SFP` (Saved EBP)
     - `[EBP + 4]` = `RET` (Saved EIP)
     - `[EBP + 8]` = tham số `a`, `[EBP + 12]` = `b`, `[EBP + 16]` = `c`
     - `[EBP - 8]` = `buffer1` (8 byte), `[EBP - 20]` = `buffer2` (12 byte)
- **Epilog (`leave; ret` hoặc `mov esp, ebp; pop ebp; ret`)**:
  1. `leave` chính là lệnh rút gọn phần cứng của hai lệnh `mov esp, ebp` (thu hồi toàn bộ biến cục bộ) và `pop ebp` (khôi phục `old_EBP` từ `SFP`, tăng `ESP += 4`).
  2. `ret` tương đương `pop eip`: đọc 4 byte tại `[ESP]` (ô `RET`), tăng `ESP += 4`, rồi **nạp trực tiếp giá trị đó vào thanh ghi `EIP`**. CPU ngay lập tức nạp và thực thi lệnh tiếp theo tại địa chỉ vừa lấy ra từ Stack!

**3. Thứ tự byte Little-Endian & Khoảng cách Word (x86 vs x86-64):**
- Trên kiến trúc x86/x86-64, mọi số nguyên và địa chỉ con trỏ lưu trên Stack đều theo chuẩn **Little-Endian**: byte có trọng số thấp nhất (LSB) nằm ở địa chỉ thấp nhất. Ví dụ địa chỉ trả về `0x080004a8` khi nằm trong 4 ô nhớ liên tiếp của `RET` sẽ có thứ tự byte từ trái sang phải (địa chỉ thấp → cao) là `a8 04 00 08`.
- Trên **x86 32-bit**, kích thước từ máy (*word* theo ngữ cảnh con trỏ/stack slot) là **4 byte** (`SFP` = 4 byte, `RET` = 4 byte). Trên **x86-64 (64-bit)**, kích thước con trỏ và mỗi ô ngăn xếp là **8 byte** (`Saved RBP` = 8 byte, `Saved RIP` = 8 byte), và chuẩn System V AMD64 ABI còn yêu cầu `RSP` phải được căn chỉnh bội số **16 byte** trước mọi lệnh `call` (để các lệnh SIMD SSE/AVX như `movaps` không gây ngoại lệ `#GP`).
:::

---

## Tràn Bộ đệm: Từ Lỗi Ghi Đè đến Chiếm Quyền Điều khiển (Buffer Overflows)

**Tràn bộ đệm (buffer overflow)** là hậu quả của việc nhồi nhét nhiều dữ liệu hơn vào một bộ đệm so với sức chứa của nó. Làm thế nào một lỗi lập trình thường gặp như thế này lại có thể bị lợi dụng để thực thi mã tùy ý (arbitrary code)? Hãy cùng xem xét một ví dụ khác:

```c
/* example2.c */
void function(char *str) {
   char buffer[16];

   strcpy(buffer,str);
}

void main() {
  char large_string[256];
  int i;

  for( i = 0; i < 255; i++)
    large_string[i] = 'A';

  function(large_string);
}
```

Chương trình này chứa một hàm mắc lỗi lập trình tràn bộ đệm kinh điển. Hàm `function()` sao chép chuỗi được truyền vào mà không hề kiểm tra giới hạn (bounds checking) do sử dụng `strcpy()` thay vì `strncpy()`. Nếu bạn chạy chương trình này, bạn sẽ nhận ngay một lỗi vi phạm phân đoạn (*segmentation violation*). Hãy xem ngăn xếp của nó trông ra sao khi chúng ta gọi `function`:

```text
bottom of                                                            top of
memory                                                               memory
                  buffer            sfp   ret   *str
<------          [                ][    ][    ][    ]

top of                                                            bottom of
stack                                                                 stack
```
*Sơ đồ ngăn xếp của `example2.c`: `buffer` (16 byte) nằm ngay liền kề trước `sfp` (4 byte), `ret` (4 byte) và con trỏ tham số `*str` (4 byte).*

Chuyện gì đang xảy ra ở đây? Tại sao chúng ta lại gặp lỗi vi phạm phân đoạn? Rất đơn giản. Hàm `strcpy()` sao chép lần lượt từng byte nội dung của `*str` (tức `large_string[]`) vào `buffer[]` theo chiều **từ địa chỉ thấp lên địa chỉ cao** cho đến khi gặp một ký tự kết thúc chuỗi `NULL` (`\0`). Như ta thấy, `buffer[]` nhỏ hơn rất nhiều so với `*str`: `buffer[]` chỉ dài 16 byte, trong khi chúng ta đang cố nhồi vào nó 256 byte. Điều này có nghĩa là toàn bộ 250 byte phía sau `buffer` trên ngăn xếp *(lưu ý toán học: chính xác là `256 - 16 = 240` byte, Aleph One viết nhầm con số 250 trong bản gốc)* đều bị ghi đè. Việc ghi đè này bao gồm cả **`SFP`**, **`RET`**, và thậm chí cả con trỏ tham số **`*str`**! Trước đó, chúng ta đã điền đầy mảng `large_string` bằng ký tự `'A'`, có mã ASCII hệ thập lục phân là `0x41`. Điều đó đồng nghĩa với việc địa chỉ trả về (`RET`) lúc này đã bị biến thành **`0x41414141`**. Địa chỉ này nằm hoàn toàn bên ngoài không gian địa chỉ hợp lệ của tiến trình. Đó chính là lý do khi `function()` thực thi lệnh `ret` để trả về và CPU cố đọc chỉ thị tiếp theo từ địa chỉ `0x41414141`, hệ điều hành lập tức báo lỗi vi phạm phân đoạn (*segmentation violation*).

Như vậy, một lỗi tràn bộ đệm cho phép chúng ta **thay đổi địa chỉ trả về (`RET`) của một hàm**. Bằng cách đó, ta có thể **thay đổi luồng thực thi (flow of execution)** của chương trình. Hãy quay lại ví dụ đầu tiên (`example1.c`) và nhớ lại hình dạng ngăn xếp của nó:

```text
bottom of                                                            top of
memory                                                               memory
           buffer2       buffer1   sfp   ret   a     b     c
<------   [            ][        ][    ][    ][    ][    ][    ]

top of                                                            bottom of
stack                                                                 stack
```

Bây giờ, hãy thử chỉnh sửa ví dụ đầu tiên sao cho nó trực tiếp ghi đè địa chỉ trả về và chứng minh cách ta có thể điều khiển luồng chạy của chương trình. Ngay phía sau `buffer1[]` (theo chiều tăng địa chỉ trên ngăn xếp — trong nguyên tác tác giả diễn đạt theo chiều đẩy vào stack là "ngay trước `buffer1[]`") là `SFP`, và kế tiếp nó là địa chỉ trả về `RET`. Khoảng cách đó là 4 byte vượt qua phần cuối của `buffer1[]`. Nhưng hãy nhớ rằng `buffer1[]` thực chất chiếm 2 từ máy, tức dài 8 byte. Do đó, địa chỉ trả về nằm cách điểm bắt đầu của `buffer1[]` đúng **`8 + 4 = 12` byte**. Ta sẽ sửa đổi giá trị địa chỉ trả về sao cho câu lệnh gán `x = 1;` nằm ngay sau lời gọi hàm sẽ bị **nhảy qua** (không được thực thi). Để làm điều đó, ta cộng thêm `8` byte vào giá trị địa chỉ trả về. Mã nguồn của chúng ta lúc này trở thành `example3.c`:

```c
/* example3.c */
void function(int a, int b, int c) {
   char buffer1[5];
   char buffer2[10];
   int *ret;

   ret = buffer1 + 12;
   (*ret) += 8;
}

void main() {
  int x;

  x = 0;
  function(1,2,3);
  x = 1;
  printf("%d\n",x);
}
```

Những gì chúng ta vừa làm là cộng thêm `12` vào địa chỉ của `buffer1[]`. Địa chỉ mới này chính là nơi lưu giữ địa chỉ trả về (`RET`) trên ngăn xếp. Ta muốn nhảy qua phép gán `x = 1;` để đi thẳng tới lời gọi `printf`. Làm sao ta biết cần cộng thêm `8` vào địa chỉ trả về? Trước tiên, chúng ta dùng một giá trị thử nghiệm (chẳng hạn `1`), biên dịch chương trình, rồi khởi chạy `gdb` để dịch ngược hàm `main`:

```text
[aleph1]$ gdb example3
GDB is free software and you are welcome to distribute copies of it
 under certain conditions; type "show copying" to see the conditions.
There is absolutely no warranty for GDB; type "show warranty" for details.
GDB 4.15 (i586-unknown-linux), Copyright 1995 Free Software Foundation, Inc...
(no debugging symbols found)...
(gdb) disassemble main
Dump of assembler code for function main:
0x8000490 <main>:       pushl  %ebp
0x8000491 <main+1>:     movl   %esp,%ebp
0x8000493 <main+3>:     subl   $0x4,%esp
0x8000496 <main+6>:     movl   $0x0,0xfffffffc(%ebp)
0x800049d <main+13>:    pushl  $0x3
0x800049f <main+15>:    pushl  $0x2
0x80004a1 <main+17>:    pushl  $0x1
0x80004a3 <main+19>:    call   0x8000470 <function>
0x80004a8 <main+24>:    addl   $0xc,%esp
0x80004ab <main+27>:    movl   $0x1,0xfffffffc(%ebp)
0x80004b2 <main+34>:    movl   0xfffffffc(%ebp),%eax
0x80004b5 <main+37>:    pushl  %eax
0x80004b6 <main+38>:    pushl  $0x80004f8
0x80004bb <main+43>:    call   0x8000378 <printf>
0x80004c0 <main+48>:    addl   $0x8,%esp
0x80004c3 <main+51>:    movl   %ebp,%esp
0x80004c5 <main+53>:    popl   %ebp
0x80004c6 <main+54>:    ret
0x80004c7 <main+55>:    nop
```

Quan sát kết quả dịch ngược, ta có thể thấy rằng khi gọi `function()`, địa chỉ trả về `RET` sẽ là `0x80004a8` *(trong nguyên văn Aleph One gõ thiếu một số 0 thành `0x8004a8`)*, và ta muốn nhảy vượt qua câu lệnh gán `x = 1;` tại địa chỉ `0x80004ab`. Chỉ thị tiếp theo mà ta muốn CPU thực thi nằm ở `0x80004b2`. Một phép tính đơn giản cho chúng ta biết khoảng cách cần cộng thêm là 8 byte *(xem ghi chú phân tích chi tiết bên dưới)*.

:::concept Giải mã chi tiết GDB Disassembly của `example3.c` và lưu ý lịch sử về phép trừ `0x80004b2 - 0x80004a8`
Nếu bạn kiểm tra kỹ kết quả `disassemble main` ở trên, từng lệnh thực hiện chính xác như sau:
1. `0x8000496`: `movl $0x0, -4(%ebp)` → gán `x = 0;` (biến `x` nằm ở `EBP - 4`, vì `0xfffffffc` = `-4`).
2. `0x800049d`..`0x80004a3`: đẩy `3, 2, 1` và gọi `function()`. Lệnh `call` đẩy địa chỉ lệnh kế tiếp là **`0x80004a8`** vào ô `RET` trên Stack.
3. `0x80004a8`: `addl $0xc, %esp` (3 byte) → theo quy ước gọi hàm `cdecl`, hàm gọi (`main`) tự dọn `3 × 4 = 12` (`0xc`) byte tham số khỏi Stack.
4. `0x80004ab`: `movl $0x1, -4(%ebp)` (7 byte) → gán `x = 1;`.
5. `0x80004b2`: `movl -4(%ebp), %eax` → nạp giá trị `x` chuẩn bị đẩy làm đối số cho `printf("%d\n", x)`.

**Điểm tinh tế lịch sử nổi tiếng trong `example3.c`:**
- Về mặt số học chính xác từ bản dump trên: `0x80004b2 - 0x80004a8 = 0x0a` = **10 byte** (gồm 3 byte của `addl $0xc, %esp` và 7 byte của `movl $0x1, -4(%ebp)`), chứ không phải 8 byte!
- Nếu thực sự cộng `8` vào `0x80004a8`, `RET` sẽ trở thành `0x80004b0` — rơi vào *giữa* lệnh `movl $0x1, -4(%ebp)` (vốn kéo dài từ `0x80004ab` đến `0x80004b1`)! Lý do Aleph One ghi `8` trong bài gốc là vì ở lần biên dịch thử nghiệm khác (hoặc có cờ tối ưu/GCC khác) kích thước lệnh gán chênh 2 byte, hoặc tác giả nhầm lẫn hệ 16 (`0x0a` bị nhìn nhầm/tính nhầm thành `8`). Ngoài ra, nhảy thẳng sang `0x80004b2` cũng bỏ qua lệnh `addl $0xc, %esp`, khiến `ESP` lệch 12 byte — nhưng chương trình vẫn không crash nhờ cuối hàm `main` dùng `movl %ebp, %esp` để phục hồi `ESP` từ `EBP`!
- Khi tự biên dịch `example3.c` trên GCC hiện đại (kể cả với `-m32 -fno-stack-protector`), khoảng cách từ `buffer1` tới `RET` cũng không còn cố định là `12` byte do trình biên dịch tự sắp xếp lại thứ tự biến cục bộ và chèn đệm căn chỉnh 16-byte. Luôn dùng `objdump -d` hoặc `gdb` để đo khoảng cách thực tế trên tệp nhị phân của bạn.
:::

:::modern2026 Bố cục Bộ nhớ Ảo & Stack Frame Linux: 1996 vs 2026 | status=evolved
Nguyên lý nền tảng về phân vùng `.text`/`.data`/`.bss`/Heap/Stack và cơ chế khung ngăn xếp `CALL`/`RET` vẫn là trụ cột của mọi hệ điều hành hiện đại. Tuy nhiên, kiến trúc Linux trên **x86-64 (năm 2026)** đã tiến hóa sâu sắc so với Linux i586 năm 1996 ở 5 khía cạnh cốt lõi:

1. **Không gian Địa chỉ Ảo 64-bit Chính tắc (Canonical Address Space):**
   - Năm 1996 (x86 32-bit): Không gian địa chỉ 4 GB (`0x00000000`–`0xFFFFFFFF`), trong đó User-space chiếm 3 GB dưới (Stack thường bắt đầu cố định ở `0xBFFFFFFF`), Kernel chiếm 1 GB trên (`0xC0000000`–`0xFFFFFFFF`).
   - Năm 2026 (x86-64 với 4-level/5-level paging): Địa chỉ 64-bit thực dụng 48-bit (256 TB) hoặc 57-bit (128 PB). User-space nằm trong dải `0x0000000000000000`–`0x00007FFFFFFFFFFF`, còn Kernel nằm ở dải cao `0xFFFF800000000000`–`0xFFFFFFFFFFFFFFFF`. Một hệ quả chí mạng đối với shellcode: **mọi địa chỉ User-space 64-bit đều bắt đầu bằng ít nhất 2 byte `0x0000` ở đầu cao** — khiến kỹ thuật ghi đè liên tiếp nhiều địa chỉ trả về bằng `strcpy()` khó hơn rất nhiều!

2. **ASLR (Address Space Layout Randomization) & PIE (Position-Independent Executable):**
   - Năm 1996: Địa chỉ `.text` luôn cố định quanh `0x08048000` (hoặc `0x08000000`), và đỉnh Stack gần như bất biến (`0xbffffxxx`).
   - Năm 2026: Mọi bản phân phối Linux chuẩn đều bật `randomize_va_space = 2` (Full ASLR) và biên dịch trình thực thi mặc định bằng `-fPIE -pie`. Vị trí của Stack, Heap, các thư viện chia sẻ (`libc.so.6`) và cả chính phân đoạn `.text` đều bị xáo trộn ngẫu nhiên với hàng chục bit entropy ở mỗi lần chạy.

3. **Truyền Tham số qua Thanh ghi (System V AMD64 ABI) & Căn chỉnh 16-Byte:**
   - Năm 1996 (x86 `cdecl`): Mọi tham số hàm được đẩy lên Stack (`pushl $3; pushl $2; pushl $1`).
   - Năm 2026 (Linux x86-64): 6 tham số nguyên/con trỏ đầu tiên được truyền trực tiếp qua 6 thanh ghi **`RDI`, `RSI`, `RDX`, `RCX`, `R8`, `R9`** (8 tham số số thực qua `XMM0`–`XMM7`); chỉ từ tham số thứ 7 trở đi mới đặt lên Stack. Ngoài ra, ABI bắt buộc `RSP` phải chia hết cho **16 byte** trước khi thực thi `call`, và cung cấp vùng **Red Zone** 128 byte dưới `RSP` cho các hàm lá (leaf functions).

4. **Lược bỏ Con trỏ Khung (`-fomit-frame-pointer`):**
   - Từ GCC 4.6 trở đi trên x86-64 với mức tối ưu `-O1`/`-O2`, trình biên dịch mặc định bỏ qua `push rbp; mov rbp, rsp` để giải phóng `RBP` làm thanh ghi đa dụng thứ 15, tham chiếu biến cục bộ trực tiếp theo `RSP` và dùng bảng siêu dữ liệu `.eh_frame` (DWARF CFI) cho việc truy vết gọi hàm (*stack unwinding*). *(Lưu ý: gần đây từ 2023–2026, Fedora/Ubuntu đang cân nhắc bật lại `-fno-omit-frame-pointer` nhằm tối ưu hóa profiling với `perf`/eBPF trên hệ thống production).*

5. **Stack Canary, NX Stack và Hardware Shadow Stack (Intel CET):**
   - Mọi trình biên dịch GCC/Clang hiện đại mặc định chèn giá trị **Stack Canary** ngay trước `Saved RBP` và `Saved RIP`, đồng thời đánh dấu phân đoạn Stack là **không thể thực thi (`NX`)** trong phần header `PT_GNU_STACK`. Chỉ riêng việc ghi đè `RET` như `example2.c` sẽ bị `__stack_chk_fail` ngắt ngay trước khi `ret` kịp thực thi.
:::
