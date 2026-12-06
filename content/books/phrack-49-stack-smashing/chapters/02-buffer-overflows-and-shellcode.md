> **Phạm vi nội dung chương:** Phần này tiếp nối cơ chế ghi đè địa chỉ trả về từ Chương 1, đi sâu phân tích cách ghi đè `SFP`/`RET` để điều hướng thanh ghi `EIP`, sau đó dịch trọn vẹn phần **Shell Code** trong nguyên tác *Phrack 49, Article 14* (1996) — từ chương trình C gọi `execve("/bin/sh", ...)`, phân tích hợp ngữ lời gọi hệ thống `int $0x80`, kỹ thuật định địa chỉ tương đối `JMP`/`CALL`, đến phương pháp loại bỏ byte `0x00` (NULL bytes). Cuối chương là khối đối chiếu hiện đại giải thích vì sao thực thi mã trực tiếp trên ngăn xếp đã bị chấm dứt bởi phần cứng `NX`/`DEP` (`W^X`).

## Giải phẫu Ghi đè `SFP`, `RET` và Chiếm Quyền Điều khiển `EIP`

Ở cuối Chương 1, qua hai ví dụ `example2.c` và `example3.c`, chúng ta đã chứng kiến cơ chế cốt lõi của lỗ hổng tràn bộ đệm ngăn xếp: khi một hàm sao chép chuỗi không kiểm tra độ dài như `strcpy(buffer, str)` ghi vượt qua ranh giới cấp phát của mảng cục bộ `buffer[]`, luồng dữ liệu tiến dần về phía **địa chỉ cao hơn** trên ngăn xếp và lần lượt ghi đè:

1. **Các biến cục bộ khác** nằm ở địa chỉ cao hơn `buffer[]` (nếu có).
2. **`SFP` (Saved Frame Pointer — 4 byte):** Giá trị `EBP` cũ của hàm gọi. Nếu bị ghi đè, khi hàm kết thúc (`popl %ebp`), thanh ghi `EBP` sẽ mang giá trị mới do dữ liệu tràn đặt vào.
3. **`RET` (Return Address — 4 byte):** Địa chỉ lệnh tiếp theo của hàm gọi. Khi lệnh `ret` chạy ở cuối phần epilog, CPU sẽ `pop` đúng 4 byte này từ đỉnh ngăn xếp nạp thẳng vào thanh ghi con trỏ lệnh **`EIP` (Extended Instruction Pointer)**.

Trong `example2.c`, vì mảng nguồn chứa toàn ký tự `'A'` (`0x41`), giá trị nạp vào `EIP` là `0x41414141` — một địa chỉ không ánh xạ hợp lệ — dẫn tới lỗi `SIGSEGV`. Ngược lại, trong `example3.c`, chỉ cần cộng thêm một khoảng dịch nhỏ vào ô nhớ `RET`, luồng thực thi lập tức nhảy qua câu lệnh `x = 1;`. Câu hỏi tự nhiên tiếp theo của Aleph One là: *nếu ta kiểm soát được giá trị nạp vào `EIP`, ta sẽ điều hướng CPU tới đâu để chạy mã lệnh mà chương trình đích vốn không hề có sẵn?*

---

## Mã Shell (Shell Code)

Bây giờ, khi đã biết mình có thể sửa đổi địa chỉ trả về và thay đổi luồng thực thi, ta muốn chạy chương trình nào? Trong phần lớn các trường hợp nghiên cứu cổ điển, mục tiêu đơn giản nhất là khiến chương trình khởi tạo một **trình bao dòng lệnh (shell)**. Từ shell này, người dùng có thể thực thi các lệnh khác theo ý muốn. Nhưng điều gì xảy ra nếu trong chương trình ta đang phân tích vốn không hề có sẵn đoạn mã gọi shell nào? Làm thế nào để đưa các chỉ thị máy tùy ý vào trong không gian địa chỉ của tiến trình đó?

Câu trả lời (trong bối cảnh năm 1996 khi ngăn xếp vẫn có quyền thực thi) là **đặt chính đoạn mã ta muốn chạy vào bên trong bộ đệm đang bị tràn**, rồi **ghi đè địa chỉ trả về (`RET`) sao cho nó trỏ ngược về bên trong bộ đệm ấy**. Giả sử ngăn xếp bắt đầu ở địa chỉ `0xFF`, và ký hiệu `S` đại diện cho đoạn mã máy ta muốn thực thi; khi đó bố cục ngăn xếp sẽ trông như sau:

```text
bottom of  DDDDDDDDEEEEEEEEEEEE  EEEE  FFFF  FFFF  FFFF  FFFF     top of
memory     89ABCDEF0123456789AB  CDEF  0123  4567  89AB  CDEF     memory
           buffer                sfp   ret   a     b     c

<------   [SSSSSSSSSSSSSSSSSSSS][SSSS][0xD8][0x01][0x02][0x03]
           ^                            |
           |____________________________|
top of                                                            bottom of
stack                                                                 stack
```
*Sơ đồ gốc của Aleph One: Đoạn mã `S` được đặt ngay trong `buffer` (và tràn sang `sfp`), còn ô `ret` bị ghi đè bằng địa chỉ đầu bộ đệm `0xD8` để khi hàm trả về, `EIP` nhảy ngược về đầu `buffer`.*

### Bước 1: Viết chương trình C gọi `execve` và phân tích mã dịch ngược

Đoạn mã C dùng để khởi chạy một shell có dạng như sau:

```c
/* shellcode.c */
#include <stdio.h>

void main() {
   char *name[2];

   name[0] = "/bin/sh";
   name[1] = NULL;
   execve(name[0], name, NULL);
}
```

Để biết đoạn mã này trông như thế nào ở mức hợp ngữ, ta biên dịch nó rồi mở bằng `gdb`. Hãy nhớ sử dụng cờ **`-static`**. Nếu không có cờ này, mã thực sự của lời gọi hệ thống `execve` sẽ không được nhúng vào tệp thực thi; thay vào đó sẽ chỉ có một tham chiếu đến thư viện C động (*dynamic C library*) vốn được liên kết ở thời điểm nạp chương trình.

```text
[aleph1]$ gcc -o shellcode -ggdb -static shellcode.c
[aleph1]$ gdb shellcode
GDB is free software and you are welcome to distribute copies of it
 under certain conditions; type "show copying" to see the conditions.
There is absolutely no warranty for GDB; type "show warranty" for details.
GDB 4.15 (i586-unknown-linux), Copyright 1995 Free Software Foundation, Inc...
(gdb) disassemble main
Dump of assembler code for function main:
0x8000130 <main>:       pushl  %ebp
0x8000131 <main+1>:     movl   %esp,%ebp
0x8000133 <main+3>:     subl   $0x8,%esp
0x8000136 <main+6>:     movl   $0x80027b8,0xfffffff8(%ebp)
0x800013d <main+13>:    movl   $0x0,0xfffffffc(%ebp)
0x8000144 <main+20>:    pushl  $0x0
0x8000146 <main+22>:    leal   0xfffffff8(%ebp),%eax
0x8000149 <main+25>:    pushl  %eax
0x800014a <main+26>:    movl   0xfffffff8(%ebp),%eax
0x800014d <main+29>:    pushl  %eax
0x800014e <main+30>:    call   0x80002bc <__execve>
0x8000153 <main+35>:    addl   $0xc,%esp
0x8000156 <main+38>:    movl   %ebp,%esp
0x8000158 <main+40>:    popl   %ebp
0x8000159 <main+41>:    ret
End of assembler dump.
(gdb) disassemble __execve
Dump of assembler code for function __execve:
0x80002bc <__execve>:   pushl  %ebp
0x80002bd <__execve+1>: movl   %esp,%ebp
0x80002bf <__execve+3>: pushl  %ebx
0x80002c0 <__execve+4>: movl   $0xb,%eax
0x80002c5 <__execve+9>: movl   0x8(%ebp),%ebx
0x80002c8 <__execve+12>:        movl   0xc(%ebp),%ecx
0x80002cb <__execve+15>:        movl   0x10(%ebp),%edx
0x80002ce <__execve+18>:        int    $0x80
0x80002d0 <__execve+20>:        movl   %eax,%edx
0x80002d2 <__execve+22>:        testl  %edx,%edx
0x80002d4 <__execve+24>:        jnl    0x80002e6 <__execve+42>
0x80002d6 <__execve+26>:        negl   %edx
0x80002d8 <__execve+28>:        pushl  %edx
0x80002d9 <__execve+29>:        call   0x8001a34 <__normal_errno_location>
0x80002de <__execve+34>:        popl   %edx
0x80002df <__execve+35>:        movl   %edx,(%eax)
0x80002e1 <__execve+37>:        movl   $0xffffffff,%eax
0x80002e6 <__execve+42>:        popl   %ebx
0x80002e7 <__execve+43>:        movl   %ebp,%esp
0x80002e9 <__execve+45>:        popl   %ebp
0x80002ea <__execve+46>:        ret
0x80002eb <__execve+47>:        nop
End of assembler dump.
```

Hãy cùng phân tích xem chuyện gì đang diễn ra ở đây. Trước hết ta khảo sát từng dòng của hàm `main`:

```asm
0x8000130 <main>:       pushl  %ebp
0x8000131 <main+1>:     movl   %esp,%ebp
0x8000133 <main+3>:     subl   $0x8,%esp
```
Đây là phần mở đầu thủ tục (procedure prelude). Nó lưu con trỏ khung cũ, đặt con trỏ ngăn xếp hiện tại làm con trỏ khung mới và dành không gian cho biến cục bộ. Trong trường hợp này biến cục bộ là `char *name[2];` — tức 2 con trỏ kiểu `char`. Mỗi con trỏ dài một từ máy (4 byte), nên hàm dành chỗ cho hai từ máy (`8` byte).

```asm
0x8000136 <main+6>:     movl   $0x80027b8,0xfffffff8(%ebp)
```
Ta sao chép giá trị `0x80027b8` (địa chỉ của hằng chuỗi `"/bin/sh"`) vào phần tử con trỏ đầu tiên của mảng `name[]`. Lệnh này tương đương với: `name[0] = "/bin/sh";`.

```asm
0x800013d <main+13>:    movl   $0x0,0xfffffffc(%ebp)
```
Ta sao chép giá trị `0x0` (`NULL`) vào phần tử con trỏ thứ hai của mảng `name[]`. Lệnh này tương đương với: `name[1] = NULL;`.

Lời gọi thực tế tới `execve()` bắt đầu từ đây:

```asm
0x8000144 <main+20>:    pushl  $0x0
```
Ta đẩy các đối số của `execve()` lên ngăn xếp theo thứ tự đảo ngược, bắt đầu từ `NULL` (tham số `envp`).

```asm
0x8000146 <main+22>:    leal   0xfffffff8(%ebp),%eax
0x8000149 <main+25>:    pushl  %eax
```
Ta nạp địa chỉ của mảng `name[]` vào thanh ghi `EAX`, rồi đẩy địa chỉ của `name[]` (tham số `argv`) lên ngăn xếp.

```asm
0x800014a <main+26>:    movl   0xfffffff8(%ebp),%eax
0x800014d <main+29>:    pushl  %eax
```
Ta nạp địa chỉ của chuỗi `"/bin/sh"` (giá trị `name[0]`) vào `EAX`, rồi đẩy nó (tham số `filename`) lên ngăn xếp.

```asm
0x800014e <main+30>:    call   0x80002bc <__execve>
```
Gọi hàm thư viện `__execve()`. Chỉ thị `call` sẽ tự động đẩy con trỏ lệnh `IP` lên ngăn xếp.

---

### Bước 2: Phân tích lời gọi hệ thống `__execve` và `_exit`

Bây giờ hãy xem xét `__execve()`. Cần lưu ý rằng chúng ta đang sử dụng hệ thống Linux chạy trên vi xử lý Intel. Chi tiết của lời gọi hệ thống (*system call*) sẽ thay đổi tùy theo hệ điều hành và kiến trúc CPU. Một số hệ thống truyền tham số trên ngăn xếp, số khác truyền qua thanh ghi. Một số dùng ngắt mềm (*software interrupt*) để chuyển vào chế độ nhân (*kernel mode*), trong khi số khác dùng lời gọi xa (*far call*). **Linux truyền các tham số của lời gọi hệ thống qua thanh ghi và sử dụng một ngắt mềm (`int $0x80`) để chuyển vào chế độ nhân.**

```asm
0x80002bc <__execve>:   pushl  %ebp
0x80002bd <__execve+1>: movl   %esp,%ebp
0x80002bf <__execve+3>: pushl  %ebx
```
Phần mở đầu thủ tục của `__execve` (lưu `EBP` và bảo toàn thanh ghi callee-saved `EBX`).

```asm
0x80002c0 <__execve+4>: movl   $0xb,%eax
```
Sao chép giá trị `0xb` (`11` trong hệ thập phân) vào thanh ghi `EAX` *(trong nguyên văn Aleph One viết nhầm "onto the stack" thay vì "into EAX")*. Đây là chỉ số trong bảng lời gọi hệ thống (*syscall table*): số `11` tương ứng với `sys_execve`.

```asm
0x80002c5 <__execve+9>:  movl   0x8(%ebp),%ebx
0x80002c8 <__execve+12>: movl   0xc(%ebp),%ecx
0x80002cb <__execve+15>: movl   0x10(%ebp),%edx
0x80002ce <__execve+18>: int    $0x80
```
Lần lượt sao chép địa chỉ chuỗi `"/bin/sh"` vào `EBX`, địa chỉ mảng `name[]` vào `ECX`, địa chỉ con trỏ `NULL` vào `EDX`, rồi thực thi `int $0x80` để chuyển vào chế độ nhân (kernel mode).

Như vậy, cơ chế của lời gọi hệ thống `execve()` thực chất rất gọn nhẹ. Tất cả những gì chúng ta cần chuẩn bị là:
- **a)** Đặt chuỗi kết thúc bằng NULL `"/bin/sh"` ở đâu đó trong bộ nhớ.
- **b)** Đặt địa chỉ của chuỗi `"/bin/sh"` ở đâu đó trong bộ nhớ, theo sau bởi một từ dài 32-bit bằng 0 (*null long word*).
- **c)** Nạp `0xb` vào thanh ghi `EAX`.
- **d)** Nạp địa chỉ của chuỗi `"/bin/sh"` vào thanh ghi `EBX`. *(Lưu ý hiệu đính: trong danh sách gạch đầu dòng nguyên bản, Aleph One vô tình hoán đổi chữ "địa chỉ của chuỗi" và "địa chỉ của địa chỉ chuỗi" giữa mục d và e; đoạn mã hợp ngữ phía dưới của chính ông cài đặt hoàn toàn chính xác: `EBX = &"/bin/sh"`, `ECX = &name[0]`).*
- **e)** Nạp địa chỉ của mảng chứa địa chỉ chuỗi `"/bin/sh"` (tức `name[]`) vào thanh ghi `ECX`.
- **f)** Nạp địa chỉ của từ 32-bit NULL vào thanh ghi `EDX`.
- **g)** Thực thi chỉ thị `int $0x80`.

Nhưng điều gì xảy ra nếu lời gọi `execve()` thất bại vì lý do nào đó? Chương trình sẽ tiếp tục nạp và chạy các byte tiếp theo trên ngăn xếp — vốn có thể chứa dữ liệu ngẫu nhiên — và gần như chắc chắn sẽ bị lỗi sập tiến trình (*core dump*). Ta muốn chương trình thoát một cách sạch sẽ nếu `execve` thất bại. Để làm điều đó, ta phải bổ sung lời gọi hệ thống `exit` ngay sau `execve`. Lời gọi `exit` trông như thế nào?

```c
/* exit.c */
#include <stdlib.h>

void main() {
        exit(0);
}
```

```text
[aleph1]$ gcc -o exit -static exit.c
[aleph1]$ gdb exit
GDB 4.15 (i586-unknown-linux), Copyright 1995 Free Software Foundation, Inc...
(no debugging symbols found)...
(gdb) disassemble _exit
Dump of assembler code for function _exit:
0x800034c <_exit>:      pushl  %ebp
0x800034d <_exit+1>:    movl   %esp,%ebp
0x800034f <_exit+3>:    pushl  %ebx
0x8000350 <_exit+4>:    movl   $0x1,%eax
0x8000355 <_exit+9>:    movl   0x8(%ebp),%ebx
0x8000358 <_exit+12>:   int    $0x80
0x800035a <_exit+14>:   movl   0xfffffffc(%ebp),%ebx
0x800035d <_exit+17>:   movl   %ebp,%esp
0x800035f <_exit+19>:   popl   %ebp
0x8000360 <_exit+20>:   ret
0x8000361 <_exit+21>:   nop
0x8000362 <_exit+22>:   nop
0x8000363 <_exit+23>:   nop
End of assembler dump.
```

Lời gọi hệ thống `exit` chỉ đơn giản đặt `0x1` vào thanh ghi `EAX`, đặt mã thoát (*exit code*) vào thanh ghi `EBX`, rồi thực thi `int $0x80`. Chỉ có vậy. Hầu hết ứng dụng trả về `0` khi thoát để báo hiệu không có lỗi, nên ta sẽ nạp `0` vào `EBX`. Danh sách đầy đủ các bước của chúng ta lúc này gồm 10 bước từ **a)** đến **j)**: thêm bước **h)** nạp `0x1` vào `EAX`, **i)** nạp `0x0` vào `EBX`, và **j)** thực thi `int $0x80`.

:::concept System Call ABI trên Linux: x86 32-bit (`int 0x80`) vs x86-64 (`syscall`)
Trong kiến trúc hệ điều hành Linux, không gian người dùng (*Ring 3*) không được phép truy cập trực tiếp tài nguyên phần cứng hay tạo tiến trình mới; mọi yêu cầu đều phải chuyển giao cho nhân (*Ring 0*) thông qua **System Call ABI**. Sự chuyển dịch từ x86 (1996) sang x86-64 (2026) thay đổi hoàn toàn bộ thanh ghi, chỉ thị bẫy nhân và số hiệu syscall:

| Thành phần | Linux x86 32-bit (1996) | Linux x86-64 (2026) |
| :--- | :--- | :--- |
| **Chỉ thị chuyển chế độ nhân** | `int $0x80` (ngắt mềm, chậm hơn do tra bảng IDT) | `syscall` (chỉ thị chuyên dụng qua thanh ghi MSR `LSTAR`) |
| **Thanh ghi số hiệu Syscall** | `EAX` | `RAX` |
| **Số hiệu `execve`** | `11` (`0x0b`) | `59` (`0x3b`) |
| **Số hiệu `exit`** | `1` (`0x01`) | `60` (`0x3c`) |
| **Tham số 1 (`filename`)** | `EBX` | `RDI` |
| **Tham số 2 (`argv`)** | `ECX` | `RSI` |
| **Tham số 3 (`envp`)** | `EDX` | `RDX` |
| **Tham số 4, 5, 6** | `ESI`, `EDI`, `EBP` | `R10`, `R8`, `R9` |
| **Thanh ghi trả kết quả** | `EAX` (số âm `-errno` nếu lỗi) | `RAX` (đồng thời `syscall` ghi đè `RCX` và `R11`) |

Một chi tiết thú vị trong mã gốc của Aleph One: lời gọi `execve(filename, argv, envp)` trong chuẩn POSIX cho phép `envp` (`EDX`) là con trỏ `NULL` (`0`), nhưng Aleph One lại truyền **địa chỉ của một từ 32-bit mang giá trị `0`** (`leal 0xc(%esi), %edx`) — tức một mảng chuỗi rỗng `{ NULL }` hoàn toàn hợp lệ theo đặc tả `char *const envp[]` của hạt nhân Linux!
:::


---

## Định địa chỉ Độc lập Vị trí (`JMP`/`CALL`/`POP`) và Bài toán Loại bỏ Byte `0x00`

### Thách thức 1: Tìm địa chỉ chuỗi `"/bin/sh"` khi không biết địa chỉ tuyệt đối trong RAM

Trong bản hợp ngữ sinh ra từ trình biên dịch ở Bước 1, chuỗi `"/bin/sh"` nằm tại một địa chỉ cố định trong phân đoạn `.rodata` (ví dụ `0x80027b8`). Nhưng khi một đoạn mã máy được nạp vào một vùng nhớ bất kỳ trên ngăn xếp, ta **không thể biết trước địa chỉ tuyệt đối** của chuỗi đó. Trên kiến trúc **x86 32-bit** (khác với x86-64 vốn có chế độ `RIP-relative`), CPU không có chỉ thị đọc trực tiếp giá trị thanh ghi `EIP`.

Aleph One giải quyết bài toán định vị tương đối (position-independent addressing) bằng một cơ chế phần cứng kinh điển của lệnh **`CALL`**:
1. Lệnh đầu tiên là **`JMP` tương đối** nhảy thẳng tới vị trí đặt lệnh `CALL` ở gần cuối đoạn mã.
2. Ngay phía sau lệnh `CALL` là chuỗi ký tự `"/bin/sh"`.
3. Lệnh **`CALL` tương đối** nhảy ngược trở lại câu lệnh thứ hai (`POP %esi`). Theo đặc tả phần cứng x86, trước khi chuyển hướng `EIP`, lệnh `CALL` **tự động đẩy địa chỉ của byte ngay sau nó** lên đỉnh ngăn xếp để làm địa chỉ trả về — mà byte ngay sau `CALL` lúc này chính là **địa chỉ chính xác của chuỗi `"/bin/sh"` trong RAM**!
4. Lệnh `POPL %esi` lập tức rút địa chỉ đó từ đỉnh ngăn xếp vào thanh ghi `ESI`. Từ thời điểm này, mọi trường dữ liệu phụ trợ (ký tự kết thúc chuỗi, con trỏ mảng `argv[0]`, từ `NULL` kết thúc mảng) đều được tham chiếu tương đối thông qua độ lệch `[%esi + 7]`, `[%esi + 8]` và `[%esi + 12]`.

```text
Bố cục mã độc lập vị trí trên x86 (kỹ thuật JMP / CALL / POP):

  +------------------------------------------------------+
  | jmp  +offset  (nhảy tới lệnh CALL bên dưới)          | ---+
  | popl %esi     (<-- đích nhảy của CALL; lấy địa chỉ)  | <--|--+
  | ... thiết lập tham số tương đối theo %esi ...        |    |  |
  | int  $0x80    (execve)                               |    |  |
  | int  $0x80    (exit)                                 |    |  |
  | call -offset  (đẩy địa chỉ "/bin/sh" lên Stack)      | <--+  |
  |               (rồi nhảy ngược về popl %esi)          | ------+
  | "/bin/sh\0"   <-- địa chỉ được CALL đẩy lên Stack    |
  +------------------------------------------------------+
```

### Thách thức 2: Loại bỏ hoàn toàn byte `0x00` (NULL bytes)

Phần lớn các lỗ hổng tràn bộ đệm trong ngôn ngữ C xảy ra ở các hàm thao tác chuỗi kết thúc bằng ký tự rỗng (`NUL-terminated strings`) như `strcpy()`, `strcat()`, `sprintf()` hay `gets()`. Các hàm này dừng sao chép ngay khi gặp byte `0x00` đầu tiên. Nếu đoạn mã nhị phân chứa bất kỳ byte `0x00` nào (ví dụ từ hằng số 32-bit `movl $0x0, %ebx` hay `movl $0xb, %eax` vốn được mã hóa kèm ba byte `00 00 00` ở phần cao), chuỗi đầu vào sẽ bị cắt cụt giữa chừng.

Aleph One hệ thống hóa kỹ thuật thay thế lệnh tương đương về ngữ nghĩa nhưng không sinh ra byte `0x00` trong mã máy:

| Chỉ thị gốc chứa byte `0x00` | Chỉ thị thay thế tương đương (0 byte NULL) | Lý do kỹ thuật |
| :--- | :--- | :--- |
| `movl $0x0, 0xc(%esi)` | `xorl %eax, %eax` rồi `movl %eax, 0xc(%esi)` | Phép `XOR` một thanh ghi với chính nó luôn cho ra `0` chỉ bằng 2 byte opcode, không chứa hằng số `0` |
| `movb $0x0, 0x7(%esi)` | `movb %al, 0x7(%esi)` *(sau khi đã `xorl %eax, %eax`)* | Ghi byte thấp `AL` (= 0) vào cuối chuỗi `"/bin/sh"` để tự tạo ký tự kết thúc tại thời điểm chạy |
| `movl $0xb, %eax` | `movb $0xb, %al` | Chỉ ghi 1 byte vào thanh ghi 8-bit `AL` (vì 24 bit cao của `EAX` đã bằng `0` nhờ lệnh `xorl`) |
| `movl $0x1, %eax` và `movl $0x0, %ebx` | `xorl %ebx, %ebx`; `movl %ebx, %eax`; `inc %eax` | Tạo giá trị `0` trong `EBX` và `1` trong `EAX` hoàn toàn bằng toán tử thanh ghi |

:::concept Tại sao kỹ thuật tự sửa đổi mã (Self-Modifying Code) trong bài báo năm 1996 chạy được?
Đoạn hợp ngữ của Aleph One ghi trực tiếp ký tự `\0` và mảng con trỏ vào ngay vùng nhớ liền sau chuỗi `"/bin/sh"` bên trong cùng khối bộ đệm. Trên một phân đoạn mã chuẩn `.text` (quyền `R-X`, chỉ đọc), thao tác ghi này sẽ lập tức gây lỗi `SIGSEGV`. Aleph One đã chỉ rõ rằng lý do duy nhất kỹ thuật này hoạt động được là vì toàn bộ khối dữ liệu nằm trên **ngăn xếp (Stack)** hoặc **phân đoạn dữ liệu (Data)** — những vùng nhớ có đồng thời quyền **Ghi (`W`) và Thực thi (`X`)** trên Linux x86 năm 1996.
:::

:::modern2026 Phân tích 2026: Bit phần cứng NX/DEP và Nguyên tắc W^X chấm dứt thực thi mã trên Ngăn xếp | status=obsolete
Toàn bộ mô hình "đặt mã máy vào bộ đệm cục bộ trên Stack rồi trỏ `RET` ngược về đó" của năm 1996 đã **hoàn toàn vô hiệu** trên mọi hệ điều hành hiện đại (Linux, Windows, macOS, Android, iOS) từ giữa thập niên 2000 trở đi:

1. **Bit phần cứng NX / XD (No-Execute / Execute-Disable):** Kiến trúc x86-64 (AMD64/Intel 64) và ARM64 bổ sung bit `NX` (bit 63 trong Page Table Entry). Hệ điều hành đặt quyền mặc định của Stack và Heap là **`RW-`** (đọc/ghi, cấm thực thi). Ngay khoảnh khắc CPU cố tìm nạp lệnh (instruction fetch) tại một địa chỉ trên Stack, phần cứng MMU lập tức phát sinh ngoại lệ **Page Fault (`#PF`)** và nhân gửi tín hiệu `SIGSEGV` chấm dứt tiến trình.
2. **Nguyên tắc `W^X` (Write XOR Execute):** Một trang bộ nhớ chỉ được phép có quyền Ghi *hoặc* quyền Thực thi tại cùng một thời điểm, không đồng thời cả hai (ngoại trừ các vùng JIT được cấp phép đặc biệt như V8/JVM kèm bảo vệ khóa trang `pkey`/MAP_JIT). Trên Windows, cơ chế này là **DEP (Data Execution Prevention)** kết hợp **ACG (Arbitrary Code Guard)**.
3. **Trên x86-64 hiện đại:** Ngay cả trong các tình huống nghiên cứu mã độc lập vị trí hợp pháp (như bộ nạp động hoặc biên dịch JIT), kỹ thuật `JMP`/`CALL`/`POP` cổ điển cũng không còn cần thiết vì x86-64 hỗ trợ trực tiếp chế độ đánh địa chỉ tương đối theo con trỏ lệnh **`LEA RDI, [RIP + offset]`**.
:::
