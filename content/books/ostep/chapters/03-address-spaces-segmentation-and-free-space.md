# Chương 3: Không gian Địa chỉ Ảo, Phân đoạn (Segmentation) & Quản lý Bộ nhớ Trống

Nếu hai chương đầu tiên đã giải mã cách hệ điều hành biến một vài lõi CPU vật lý thành vô số CPU ảo, thì Chương 3 và Chương 4 bước vào nửa còn lại của trụ cột Ảo hóa: **Ảo hóa Bộ nhớ (Memory Virtualization)**. Tại sao hai tiến trình chạy đồng thời lại có thể cùng lưu biến ở địa chỉ `0x200000` mà không hề giẫm đạp lên dữ liệu của nhau? Làm thế nào phần cứng dịch hàng tỷ địa chỉ mỗi giây với chi phí gần bằng không? Và bên trong một tiến trình, thư viện `malloc()`/`free()` xoay xở ra sao với hàng triệu khối nhớ đủ mọi kích cỡ mà không làm bộ nhớ bị băm nát?

Chương này bám sát năm chương nền tảng của phần Bộ nhớ Ảo trong OSTEP (`vm-intro`, `vm-api`, `vm-mechanism`, `vm-segmentation`, `vm-freespace`): khởi đầu từ trừu tượng **Không gian Địa chỉ (Address Space)**, đi qua giao diện lập trình bộ nhớ C cùng các lỗi kinh điển, giải phẫu cơ chế dịch địa chỉ phần cứng đầu tiên (**Base & Bounds**), nâng cấp lên **Phân đoạn (Segmentation)** để hỗ trợ không gian thưa và chia sẻ mã, rồi dừng chân mổ xẻ bài toán cốt lõi mang tính phổ quát của mọi bộ cấp phát bộ nhớ: **Quản lý Bộ nhớ Trống (Free-Space Management)**.

---

## 3.1. Trừu tượng Không gian Địa chỉ (`vm-intro`)

Trong buổi bình minh của ngành máy tính, xây dựng hệ thống quản lý bộ nhớ cực kỳ nhàn hạ vì người dùng chưa đòi hỏi nhiều. Ở các máy tính sơ khai, RAM vật lý chỉ chứa đúng hai thực thể: hệ điều hành (thực chất là một tập thư viện nằm cố định từ địa chỉ vật lý `0 KB` đến `64 KB`) và **duy nhất một chương trình đang chạy** chiếm trọn phần RAM còn lại từ `64 KB` trở lên. Không có ảo giác, không có ranh giới phức tạp.

### Từ Đa chương trình (Multiprogramming) đến Chia sẻ Thời gian (Time Sharing)

Vì những cỗ máy mainframe thời đó đắt hàng trăm nghìn đến hàng triệu USD, người ta nhanh chóng chuyển sang **đa chương trình (multiprogramming)** (Dennis & Van Horn, 1966) để giữ nhiều tiến trình sẵn sàng và đổi ngay khi một tiến trình chờ I/O, rồi tiến lên **chia sẻ thời gian (time sharing)** (Strachey 1959; McCarthy 1962; Corbató & Vyssotsky 1965) nhằm phục vụ nhiều lập trình viên tương tác đồng thời.

Một cách sơ khai để chia sẻ bộ nhớ (như máy PDP-1 thời kỳ đầu của McCarthy năm 1963) là cho một tiến trình dùng toàn bộ RAM, rồi khi chuyển lượt thì **chép toàn bộ RAM của tiến trình đó xuống trống từ/đĩa cứng** và nạp toàn bộ RAM của tiến trình kế tiếp lên. Nhưng giải pháp này **quá chậm đến mức không thể chấp nhận được**: lưu/nạp vài chục thanh ghi chỉ mất vài nano-giây, còn đẩy hàng megabyte hay gigabyte RAM ra đĩa tốn hàng trăm mili-giây đến hàng giây!

Giải pháp tất yếu là **giữ đồng thời nhiều tiến trình cư trú trong RAM vật lý** (Hình 13.2 OSTEP: trong 512 KB RAM vật lý, HĐH chiếm `0–64 KB`, Tiến trình A ở `320–384 KB`, Tiến trình B ở `128–192 KB`, Tiến trình C ở `448–512 KB`). Ngay khi nhiều tiến trình sống chung dưới một mái nhà RAM vật lý, bài toán **bảo vệ (protection)** lập tức trở thành yêu cầu sống còn: Tiến trình A tuyệt đối không được phép đọc trộm hay ghi đè vào vùng nhớ của Tiến trình B hoặc của HĐH.

### Cấu trúc của Không gian Địa chỉ (Address Space)

Để lập trình viên không bao giờ phải đau đầu tính xem chương trình mình đang bị đặt ở địa chỉ vật lý nào, HĐH kiến tạo nên một trừu tượng thống nhất gọi là **Không gian địa chỉ (Address Space)** — góc nhìn riêng tư, liên tục và dễ sử dụng của một tiến trình về bộ nhớ. Xét một không gian địa chỉ mẫu nhỏ gọn cỡ `16 KB` (Hình 13.3 OSTEP):

```text
  0 KB  +------------------------+
        |     Program Code       |  Đoạn mã (Text): chứa lệnh máy (kích thước tĩnh)
  1 KB  +------------------------+
        |         Heap           |  Đoạn đống: dữ liệu cấp phát động (malloc/new)
  2 KB  + - - - - - - - - - - - -+
        |           |            |  (Phát triển theo chiều dương -> hướng xuống)
        |           v            |
        |                        |
        |         (free)         |  Vùng không gian ảo chưa sử dụng
        |                        |
        |           ^            |
        |           |            |  (Phát triển theo chiều âm -> hướng lên)
 15 KB  + - - - - - - - - - - - -+
        |         Stack          |  Đoạn ngăn xếp: biến cục bộ, tham số, địa chỉ trả về
 16 KB  +------------------------+
```

*Hình 3.1 (Hình 13.3 OSTEP): Bố cục kinh điển của một Không gian Địa chỉ Ảo 16 KB.*

Ba thành phần cốt lõi trong không gian địa chỉ bao gồm:
1. **Đoạn mã (Code / Text)**: Nơi chứa các lệnh máy thực thi. Vì kích thước mã lệnh cố định (tĩnh) suốt vòng đời tiến trình, nó thường đặt ở đầu không gian địa chỉ (cùng vùng dữ liệu toàn cục/tĩnh).
2. **Đoạn đống (Heap)**: Vùng nhớ cấp phát động (`malloc` trong C, `new` trong C++/Java), đặt ngay sau đoạn mã và **phát triển theo chiều địa chỉ tăng dần (positively)**.
3. **Đoạn ngăn xếp (Stack)**: Lưu khung lời gọi hàm, tham số, biến cục bộ và địa chỉ trả về, đặt ở cực đối diện (`16 KB`) và **phát triển ngược chiều địa chỉ giảm dần (negatively)**. Việc đặt Heap và Stack ở hai đầu ngược chiều nhau giúp cả hai tự do mở rộng tối đa vào vùng trống ở giữa mà không sớm va chạm (dù lưu ý rằng khi một tiến trình có **nhiều luồng — multithreading**, bố cục đơn giản này không còn đủ vì mỗi luồng cần một ngăn xếp riêng).

> **Điểm mấu chốt**: Làm thế nào HĐH tạo ra ảo giác về một không gian địa chỉ riêng tư, khổng lồ (32-bit hoặc 64-bit) bắt đầu từ địa chỉ `0` cho nhiều tiến trình cùng chia sẻ một thanh RAM vật lý duy nhất?

### Sự thật Tối quan trọng: Mọi Địa chỉ Bạn Nhìn thấy Đều là Địa chỉ Ảo!

Hãy chạy chương trình nhỏ `va.c` trong OSTEP để tận mắt thấy bố cục không gian địa chỉ trên máy 64-bit thực tế:

```c
#include <stdio.h>
#include <stdlib.h>

int main(int argc, char *argv[]) {
    printf("location of code : %p\n", main);
    printf("location of heap : %p\n", malloc(100e6));
    int x = 3;
    printf("location of stack: %p\n", &x);
    return x;
}
```

Kết quả đầu ra trên máy 64-bit:

```text
location of code : 0x1095afe50
location of heap : 0x1096008c0
location of stack: 0x7fff691aea64
```

Con số bạn in ra bằng `%p` cho hàm `main`, con trỏ `malloc`, hay biến cục bộ `&x` **100% đều là địa chỉ ảo (virtual addresses)** — một ảo giác được dàn dựng công phu! Chỉ có HĐH và phần cứng MMU mới biết chính xác từng byte đó thực sự đang nằm ở địa chỉ vật lý (physical address) nào trên thanh DRAM. Trên Linux, bạn có thể trực tiếp soi chiếu toàn bộ bản đồ vùng nhớ ảo phức tạp của bất kỳ tiến trình nào (gồm mã, heap, stack, hàng chục thư viện chia sẻ `.so`, vùng `vDSO`...) bằng lệnh `pmap -X <pid>` và theo dõi tổng RAM hệ thống bằng lệnh `free -m`.

### Ba Mục tiêu Vàng của Hệ thống Bộ nhớ Ảo (VM)

1. **Tính trong suốt (Transparency)**: Ảo hóa phải **vô hình** đối với ứng dụng. Chương trình không cần hay biết bộ nhớ đang bị chia sẻ hay dịch địa chỉ — nó cứ viết và chạy như thể mình sở hữu trọn vẹn RAM vật lý.
2. **Hiệu năng (Efficiency)**: Tối thiểu hóa cả **chi phí thời gian** (nhờ hỗ trợ phần cứng như thanh ghi dịch địa chỉ và bộ đệm TLB để không làm chậm mỗi lần đọc/ghi RAM) lẫn **chi phí không gian** (không để bảng quản trị bộ nhớ ảo chiếm quá nhiều RAM).
3. **Bảo vệ và Cách ly (Protection & Isolation)**: Không tiến trình nào có thể đọc, ghi hay làm hỏng bộ nhớ của tiến trình khác hoặc của HĐH. Nguyên lý **Cách ly (Isolation)** đảm bảo lỗi ở một thực thể bị cô lập hoàn toàn không lây lan sang phần còn lại — thậm chí các kiến trúc **vi nhân (microkernel)** như Mach (nền tảng của macOS) hay Nucleus của Brinch Hansen còn đẩy cách ly vào sâu bên trong từng phân hệ của chính HĐH để nâng cao độ tin cậy.

---

## 3.2. Giao diện Bộ nhớ C: `malloc()`, `free()` và Những Cạm bẫy Kinh điển (`vm-api`)

> **Điểm mấu chốt**: Lập trình viên hệ thống cấp phát và quản lý bộ nhớ trong C/Unix qua những giao diện nào? Những sai lầm chết người nào thường xảy ra dù chương trình vẫn biên dịch và thậm chí chạy qua được nhiều lần thử?

### Bộ nhớ Ngăn xếp (Stack) vs Bộ nhớ Đống (Heap)

Trong một chương trình C tồn tại hai loại vùng nhớ có vòng đời hoàn toàn khác nhau:
- **Bộ nhớ ngăn xếp (Stack / Automatic Memory)**: Khi viết `int x;` bên trong hàm `func()`, trình biên dịch tự động chèn mã máy hạ con trỏ ngăn xếp để dành chỗ cho `x` lúc vào hàm và thu hồi ngay khi hàm kết thúc (`return`). Dữ liệu trên stack tuyệt đối không thể sống lâu hơn lời gọi hàm tạo ra nó.
- **Bộ nhớ đống (Heap Memory)**: Dành cho dữ liệu có vòng đời dài hơn lời gọi hàm hoặc kích thước chỉ biết lúc chạy. Lập trình viên phải cấp phát tường minh qua `malloc()` và giải phóng tường minh qua `free()`. Hãy chú ý dòng mã quen thuộc:

```c
void func() {
    int *x = (int *) malloc(sizeof(int));
    ...
}
```

Dòng lệnh đơn giản này thực chất thao tác trên **cả hai vùng nhớ**: bản thân biến con trỏ `x` (4 hoặc 8 byte) nằm trên **Stack**, còn vùng 4 byte chứa số nguyên mà `x` trỏ tới nằm trên **Heap**!

### Tinh tế của `malloc()`, `sizeof()` và `free()`

Khai báo chuẩn của `malloc` nằm trong `<stdlib.h>`: `void *malloc(size_t size);` — trả về con trỏ `void *` trỏ tới vùng nhớ ít nhất `size` byte (hoặc `NULL` tức `(void *)0` nếu hết bộ nhớ). Lập trình viên chuyên nghiệp không bao giờ viết số cứng (như `malloc(8)`) mà dùng toán tử **`sizeof()`**:

- **`sizeof()` là toán tử thời điểm biên dịch (compile-time operator)**, không phải lời gọi hàm lúc chạy.
- **Cạm bẫy kinh điển của `sizeof()` trên con trỏ vs mảng tĩnh**:
  ```c
  int *x = malloc(10 * sizeof(int));
  printf("%zu\n", sizeof(x));   // In ra 4 (32-bit) hoặc 8 (64-bit) — kích thước CON TRỎ!

  int y[10];
  printf("%zu\n", sizeof(y));   // In ra 40 — trình biên dịch biết rõ kích thước mảng tĩnh!
  ```
- **Cấp phát chuỗi ký tự**: Luôn phải dùng **`malloc(strlen(s) + 1)`** (cộng thêm 1 byte cho ký tự kết thúc chuỗi `'\0'`), tuyệt đối không dùng `sizeof(s)` khi `s` là `char *`.
- **Lệnh `free(void *ptr)`**: Điểm thiết kế cực kỳ đáng chú ý là `free()` **chỉ nhận con trỏ `ptr` mà không nhận tham số kích thước**! Điều này buộc thư viện cấp phát bộ nhớ phải tự lưu giữ siêu dữ liệu về kích thước của từng khối đã cấp phát (ta sẽ mổ xẻ cơ chế Header ở Mục 3.5).

### Bảy Lỗi Quản lý Bộ nhớ Kinh điển trong C

Mọi lỗi dưới đây đều có điểm chung đáng sợ: **trình biên dịch C thường không báo lỗi**, và nhiều khi chương trình vẫn chạy có vẻ trơn tru rồi đột ngột phát nổ ở môi trường sản xuất (*"Biên dịch được hay chạy được $\neq$ Chương trình đúng"*):

| # | Tên lỗi | Đoạn mã gây lỗi tiêu biểu | Hậu quả & Cơ chế phát sinh |
| :-: | :--- | :--- | :--- |
| **1** | **Quên cấp phát bộ nhớ** | `char *dst; strcpy(dst, "hello");` | `dst` chứa địa chỉ rác chưa khởi tạo $\to$ ghi vào vùng nhớ bất hợp lệ $\to$ **Segmentation Fault**. Phải `malloc(strlen(src)+1)` hoặc dùng `strdup()`. |
| **2** | **Cấp phát thiếu (Buffer Overflow)** | `char *dst = malloc(strlen(src)); strcpy(dst, src);` | Thiếu 1 byte cho `'\0'`, ghi tràn ra ngoài biên khối nhớ. Đôi khi chạy không lỗi vì vùng đệm thừa/biến không dùng, nhưng là **nguyên nhân hàng đầu của các lỗ hổng bảo mật** (ghi đè metadata heap hoặc địa chỉ trả về). |
| **3** | **Quên khởi tạo (Uninitialized Read)** | `int *p = malloc(sizeof(int)); printf("%d", *p);` | `malloc()` không xóa sạch bộ nhớ; chương trình đọc phải dữ liệu rác cũ còn sót lại trên heap gây hành vi bất định. |
| **4** | **Quên giải phóng (Memory Leak)** | Gọi `malloc()` trong vòng lặp mà không `free()` | Tiến trình dần ăn cạn RAM rồi bị hệ thống giết (OOM). Lưu ý: cả ngôn ngữ có Garbage Collector vẫn bị leak nếu lập trình viên giữ tham chiếu tới đối tượng không còn dùng. |
| **5** | **Giải phóng quá sớm (Dangling Pointer / Use-After-Free)** | `free(p); ... *p = 42;` | Truy cập vùng nhớ đã trả về hệ thống; có thể làm crash hoặc âm thầm ghi đè dữ liệu của một đối tượng mới vừa được `malloc()` tái sử dụng đúng vị trí đó! |
| **6** | **Giải phóng lặp (Double Free)** | `free(p); free(p);` | Hành vi bất định (Undefined Behavior): làm hỏng cấu trúc danh sách trống nội bộ của thư viện `malloc`, gây crash hoặc lỗ hổng thực thi mã. |
| **7** | **Gọi `free()` sai con trỏ (Invalid Free)** | `free(p + 1);` hoặc `int x; free(&x);` | Truyền địa chỉ không phải giá trị trả về nguyên bản của `malloc()` khiến thư viện đọc nhầm Header rác và phá hủy heap. |

Một chi tiết kiến trúc thú vị mà OSTEP giải thích rõ trong phần *Aside*: **Tại sao một chương trình chạy ngắn quên gọi `free()` lại không làm rò rỉ vĩnh viễn RAM của máy tính sau khi thoát?** Bởi vì trong hệ thống tồn tại **hai tầng quản lý bộ nhớ**:
1. **Tầng 1 (Hệ điều hành)**: Cấp phát các trang RAM vật lý cho tiến trình khi chạy và **thu hồi sạch sẽ 100% mọi trang** (Code, Stack, Heap) ngay khi tiến trình kết thúc.
2. **Tầng 2 (Thư viện Heap nội bộ trong tiến trình)**: Quản lý `malloc`/`free` bên trong vùng nhớ đã được HĐH cấp.
Do đó, rò rỉ bộ nhớ chỉ vô hại với tiến trình chạy vài mili-giây rồi thoát, nhưng lại là thảm họa chết người đối với máy chủ dài hạn (web server, database chạy suốt nhiều tháng) và đặc biệt là bên trong **chính nhân HĐH** (vốn không bao giờ thoát!).

### Tầng Hệ điều hành Bên dưới `malloc()` / `free()` và Công cụ Gỡ lỗi

Cần khắc ghi một sự thật cơ bản: **`malloc()` và `free()` KHÔNG phải lời gọi hệ thống (system calls)** — chúng là các hàm thư viện người dùng nằm trong `libc`. Khi vùng heap nội bộ hết chỗ, thư viện `malloc` mới gọi xuống nhân qua hai nhóm lời gọi hệ thống:
- **`brk()` / `sbrk()`**: Thay đổi vị trí mốc kết thúc heap (*program break*) để mở rộng hoặc thu hẹp vùng heap liền kề. Lập trình viên ứng dụng **tuyệt đối không nên gọi trực tiếp `brk`/`sbrk`** vì sẽ phá hỏng trạng thái theo dõi nội bộ của thư viện `malloc`.
- **`mmap()`**: Xin nhân ánh xạ một **vùng nhớ ẩn danh (anonymous memory region)** không gắn với tệp đĩa nào (gắn với không gian swap) — thường được `malloc` dùng cho các yêu cầu cấp phát lớn (ví dụ $\ge 128\text{ KB}$) để dễ trả nguyên trang về HĐH bằng `munmap()` ngay khi `free()`.

Ngoài `malloc`, thư viện chuẩn còn cung cấp **`calloc(nmemb, size)`** (cấp phát và xóa sạch mọi byte về `0`, loại trừ lỗi *uninitialized read*) và **`realloc(ptr, new_size)`** (mở rộng hoặc cấp vùng lớn hơn, sao chép dữ liệu cũ sang rồi trả về con trỏ mới). Để săn tìm bảy lỗi bộ nhớ trên trong thực chiến, bộ đôi công cụ kinh điển là trình gỡ lỗi **`gdb`** (biên dịch kèm `-g`) và công cụ phân tích nhị phân động **`Valgrind` (`memcheck`)** (Nethercote & Seward, PLDI 2007) hoặc Purify (Hastings & Joyce, 1992) — cùng các công cụ trình biên dịch hiện đại như **AddressSanitizer (ASan)** giúp bắt tận tay từng byte tràn đệm hay use-after-free.

---

## 3.3. Cơ chế Dịch Địa chỉ: Tái định vị Động Base & Bounds (`vm-mechanism`)

Tương tự cách LDE ảo hóa CPU bằng việc cho chương trình chạy trực tiếp trên phần cứng và chỉ nhờ phần cứng kiểm soát tại các điểm trọng yếu, HĐH ảo hóa bộ nhớ bằng kỹ thuật **Chèn giữa (Interposition)** ở tầng phần cứng: **Dịch địa chỉ dựa trên phần cứng (Hardware-based Address Translation)**.

Trên **từng truy cập bộ nhớ một** (mỗi lần nạp lệnh máy, mỗi lệnh `load` hay `store`), bộ phận **MMU (Memory Management Unit)** trong CPU tự động chặn lấy địa chỉ ảo (virtual address) do tiến trình phát ra, kiểm tra tính hợp lệ, rồi biến đổi nó thành địa chỉ vật lý (physical address) gửi tới thanh DRAM — hoàn toàn trong suốt đối với phần mềm ứng dụng.

### Giải phẫu một Ví dụ Thực thi cụ thể

Để khởi đầu đơn giản, ta tạm đặt ba giả định (sẽ lần lượt dỡ bỏ ở các mục và chương sau): (1) toàn bộ không gian địa chỉ của tiến trình nằm **liên tục** trong RAM vật lý, (2) kích thước không gian địa chỉ nhỏ hơn RAM vật lý, và (3) mọi không gian địa chỉ có kích thước bằng nhau (ví dụ `16 KB`).

Xét câu lệnh C `x = x + 3;` với `x = 3000` nằm tại địa chỉ ảo `15 KB` (trong Stack), được biên dịch thành 3 lệnh x86 đặt tại địa chỉ ảo `128` (trong Code):

```text
128: movl 0x0(%ebx), %eax    ; Đọc giá trị từ địa chỉ trong %ebx (15 KB) vào %eax
132: addl $0x03, %eax        ; Cộng 3 vào thanh ghi %eax
135: movl %eax, 0x0(%ebx)    ; Ghi giá trị mới từ %eax trở lại địa chỉ 15 KB
```

Khi 3 lệnh này thực thi, tổng cộng có **6 thao tác truy cập bộ nhớ** diễn ra dưới góc nhìn tiến trình:
1. Nạp lệnh tại địa chỉ ảo `128`.
2. Thực thi lệnh `movl`: đọc dữ liệu từ địa chỉ ảo `15 KB` (`15360`).
3. Nạp lệnh tại địa chỉ ảo `132`.
4. Thực thi lệnh `addl`: chỉ dùng thanh ghi, **không** truy cập bộ nhớ.
5. Nạp lệnh tại địa chỉ ảo `135`.
6. Thực thi lệnh `movl`: ghi dữ liệu `3003` vào địa chỉ ảo `15 KB`.

Bây giờ giả sử HĐH không đặt tiến trình ở địa chỉ vật lý `0` (vì vùng `0–16 KB` dành cho HĐH), mà đặt toàn bộ không gian `16 KB` của tiến trình vào khe RAM vật lý **`32 KB – 48 KB`** (Hình 15.2 OSTEP).

### Tái định vị Tĩnh (Software) vs Tái định vị Động (Hardware Base & Bounds)

Trước khi có hỗ trợ phần cứng, một số hệ thống sơ khai dùng **tái định vị tĩnh (static relocation)**: trình nạp (loader) sửa thẳng mọi địa chỉ trong tệp thực thi trước khi chạy (ví dụ sửa `movl 1000, %eax` thành `movl 4000, %eax` nếu nạp ở mốc 3000). Cách này có hai lỗ hổng chí mạng: **không có bảo vệ** (tiến trình dễ dàng tự tính ra địa chỉ ngoài vùng của mình để đọc/ghi bộ nhớ HĐH) và **không thể di chuyển tiến trình** sang vùng RAM khác sau khi đã bắt đầu chạy.

Cuối thập niên 1950 (độc lập xuất hiện tại MIT của McCarthy, IBM Stretch 7030 và Burroughs B5000), ngành máy tính phát minh ra **Tái định vị Động bằng phần cứng (Dynamic Relocation)** với hai thanh ghi chuyên dụng trong MMU cho mỗi CPU: thanh ghi **Cơ sở (`Base`)** và thanh ghi **Giới hạn (`Bounds` / `Limit`)**.

Mọi địa chỉ ảo $VA$ do tiến trình sinh ra đều trải qua hai phép toán phần cứng cực nhanh:
1. **Kiểm tra biên bảo vệ**: Đảm bảo $0 \le VA < \text{Bounds}$. Nếu vi phạm, CPU lập tức ngưng lệnh và phát ra **ngoại lệ truy cập bộ nhớ bất hợp lệ (out-of-bounds exception)** nhảy vào trình xử lý của HĐH.
2. **Dịch địa chỉ vật lý**:
   $$\text{Physical Address} = \text{Virtual Address} + \text{Base}$$

*(Ghi chú thiết kế: Thanh ghi `Bounds` có thể lưu **kích thước** không gian địa chỉ — kiểm tra trước khi cộng `Base` như trên — hoặc lưu **địa chỉ vật lý cuối cùng** — cộng `Base` rồi mới kiểm tra; hai cách hoàn toàn tương đương về logic.)*

Quay lại ví dụ ở trên với `Base = 32 KB` (`32768`) và `Bounds = 16 KB` (`16384`):
- Nạp lệnh ở $VA = 128$: $128 < 16384$ (hợp lệ) $\implies PA = 32768 + 128 = 32896$.
- Đọc biến `x` ở $VA = 15\text{ KB}$: $15\text{ KB} < 16\text{ KB}$ (hợp lệ) $\implies PA = 32\text{ KB} + 15\text{ KB} = 47\text{ KB}$.

Với một ví dụ khác có không gian địa chỉ `4 KB` đặt tại `Base = 16 KB` (`16384`):
- $VA = 0 \to PA = 16384$ (`16 KB`)
- $VA = 1\text{ KB} \to PA = 17408$ (`17 KB`)
- $VA = 3000 \to PA = 19384$
- $VA = 4400 \ge 4096 \implies$ **Fault (Out of Bounds)**!

### Phân công Trách nhiệm giữa Phần cứng và Hệ điều hành

Giống như giao thức LDE ở Chương 1, Dynamic Relocation đòi hỏi sự phối hợp nhịp nhàng giữa phần cứng (Hình 15.3 OSTEP) và nhân HĐH (Hình 15.4 OSTEP):

- **Yêu cầu Phần cứng**:
  1. Hai chế độ đặc quyền (**User Mode / Kernel Mode**).
  2. Cặp thanh ghi **`Base` / `Bounds`** tích hợp trong MMU của mỗi CPU.
  3. Mạch phần cứng thực hiện kiểm tra biên và cộng dịch địa chỉ trên mỗi truy cập.
  4. **Lệnh đặc quyền** để HĐH cập nhật `Base`/`Bounds` và đăng ký trình xử lý ngoại lệ vào Trap Table (tuyệt đối cấm User Mode sửa `Base`/`Bounds`!).
  5. Khả năng phát ngoại lệ khi truy cập ngoài biên hoặc chạy lệnh đặc quyền trái phép.

- **Bốn thời điểm Hệ điều hành phải can thiệp**:
  1. **Khi tạo tiến trình**: Tra cứu **Danh sách trống (Free List)** quản lý các khe RAM vật lý chưa dùng, cấp một khe cho tiến trình mới và đánh dấu đã sử dụng.
  2. **Khi kết thúc tiến trình**: Thu hồi toàn bộ vùng RAM của tiến trình trả lại vào Free List.
  3. **Khi chuyển đổi ngữ cảnh (Context Switch)**: Vì mỗi CPU chỉ có một cặp `Base`/`Bounds`, nhân phải **lưu cặp `Base`/`Bounds` của tiến trình cũ vào PCB** và **nạp cặp `Base`/`Bounds` của tiến trình mới lên MMU**. (Đặc biệt, khi một tiến trình đang dừng, HĐH còn có thể dễ dàng di chuyển nó sang vị trí RAM vật lý mới chỉ bằng cách sao chép bộ nhớ rồi cập nhật giá trị `Base` trong PCB!)
  4. **Khi xảy ra ngoại lệ**: Cài đặt sẵn trình xử lý bẫy lỗi truy cập bộ nhớ lúc boot — khi Tiến trình B thực thi một lệnh `load` vượt biên (`bad load`), phần cứng chuyển sang Kernel Mode nhảy vào handler, và HĐH sẽ kết liễu B, thu hồi RAM và xóa mục PCB của B.

### Điểm yếu Chí mạng của Base & Bounds Đơn: Phân mảnh Trong (Internal Fragmentation)

Dù siêu nhanh và đơn giản, Base & Bounds đơn mắc phải một lãng phí khổng lồ: nhìn lại Hình 15.2 OSTEP, tiến trình được cấp trọn vẹn khe `32 KB – 48 KB`, nhưng vì Stack và Heap mới chỉ dùng vài KB ở hai đầu, **toàn bộ vùng trống mênh mông ở giữa vẫn bị chiếm dụng thực sự trên thanh RAM vật lý**! Hiện tượng lãng phí không gian nằm *bên trong* một đơn vị đã cấp phát này gọi là **Phân mảnh Trong (Internal Fragmentation)**. Với không gian địa chỉ 32-bit (4 GB) mà chương trình chỉ dùng vài MB, cách làm này hoàn toàn bất khả thi. Ta buộc phải tiến lên một bước tổng quát hóa thông minh hơn: **Phân đoạn (Segmentation)**.

---

## 3.4. Phân đoạn (Segmentation) (`vm-segmentation`)

> **Điểm mấu chốt**: Làm thế nào hỗ trợ một không gian địa chỉ lớn và thưa (sparse address space) với khoảng trống khổng lồ giữa Stack và Heap mà không lãng phí RAM vật lý?

### Tổng quát hóa Base & Bounds theo Từng Phân đoạn Logic

Xuất hiện từ đầu thập niên 1960 (Holt 1961; Greenfield 1962), ý tưởng của **Phân đoạn (Segmentation)** vô cùng sắc sảo: thay vì chỉ có **một** cặp thanh ghi `Base`/`Bounds` cho cả không gian địa chỉ, ta trang bị trong MMU **một cặp `Base`/`Bounds` riêng cho từng phân đoạn logic** (`Code`, `Heap`, `Stack`)!

Nhờ đó, HĐH đặt từng phân đoạn ở bất kỳ chỗ trống nào trong RAM vật lý một cách độc lập, và **khoảng trống chưa sử dụng giữa Heap và Stack không hề tiêu tốn một byte RAM vật lý nào**:

```text
  KHÔNG GIAN ĐỊA CHỈ ẢO (16 KB)                 BỘ NHỚ VẬT LÝ (64 KB)
  0 KB  +------------------+               0 KB +----------------------+
        | Code (2 KB)      |----+               |   Operating System   |
  2 KB  +------------------+    |         16 KB +----------------------+
        | (trống)          |    |               |     (chưa dùng)      |
  4 KB  +------------------+    |         26 KB +----------------------+
        | Heap (3 KB)      |--+ |               |  Stack (2 KB, âm)    | <- Base=28K, Size=2K
  7 KB  +------------------+  | |         28 KB +----------------------+
        |                  |  | |               |     (chưa dùng)      |
        |   (KHÔNG CẤP     |  | +-------------> +----------------------+ 32 KB
        |    RAM VẬT LÝ!)  |  |                 |  Code  (2 KB, dương) | <- Base=32K, Size=2K
        |                  |  +---------------> +----------------------+ 34 KB
 14 KB  +------------------+                    |  Heap  (3 KB, dương) | <- Base=34K, Size=3K
        | Stack (2 KB)     |----(tới 26K..28K)  +----------------------+ 37 KB
 16 KB  +------------------+                    |     (chưa dùng)      |
                                          64 KB +----------------------+
```

*Hình 3.2 (Hình 16.1–16.3 OSTEP): Ánh xạ độc lập ba phân đoạn Code, Heap, Stack vào RAM vật lý 64 KB.*

Hãy thử dịch hai địa chỉ ảo trên ví dụ này:
- **Địa chỉ ảo `100` (thuộc Code)**: Đoạn Code bắt đầu ở VA `0`, nên độ dời (offset) là `100 < 2 KB` (hợp lệ) $\implies PA = 32\text{ KB} + 100 = 32868$.
- **Địa chỉ ảo `4200` (thuộc Heap)**: Cẩn thận! Ta **không được** cộng thẳng `4200 + 34 KB` (ra `39016` là sai!). Ta phải trích xuất **độ dời (offset)** tính từ mốc bắt đầu của đoạn Heap (`4 KB = 4096`): $\text{Offset} = 4200 - 4096 = 104 < 3\text{ KB} \implies PA = 34\text{ KB} + 104 = 34920$.
- **Địa chỉ ảo `7 KB` (`7168`) trở lên (vượt biên Heap)**: $\text{Offset} = 3072 \ge \text{Size}(3\text{ KB})$ $\implies$ Phần cứng bắn ngoại lệ **Segmentation Violation / Segmentation Fault**! Đó chính là nguồn gốc lịch sử của thông báo lỗi *Segmentation Fault* ám ảnh mọi lập trình viên C — thuật ngữ vẫn tồn tại tới ngày nay ngay cả trên những máy tính hoàn toàn không còn dùng phân đoạn!

### Phần cứng Xác định Phân đoạn Bằng cách nào?

Có hai phương pháp kinh điển để MMU biết một địa chỉ ảo thuộc về phân đoạn nào:

1. **Cách Tường minh (Explicit — kiến trúc VAX/VMS, Levy & Lipman 1982)**: Cắt các **bit cao nhất** của địa chỉ ảo làm mã chọn đoạn. Với không gian 16 KB (địa chỉ 14-bit) và 3 phân đoạn, ta dùng **2 bit cao nhất** (bit 13..12) chọn đoạn (`00` = Code, `01` = Heap, `11` = Stack; mã `10` để trống), và **12 bit thấp** (bit 11..0) làm Offset (nên mỗi đoạn có kích thước tối đa $2^{12} = 4\text{ KB}$).
   - Xét lại VA `4200` dạng nhị phân 14-bit: `01 0000 0110 1000` $\implies$ 2 bit đầu là `01` (Heap), 12 bit sau là `0x068 = 104` (Offset).
   - Thuật toán dịch địa chỉ phần cứng trở nên cực kỳ gọn:
     ```c
     // SEG_MASK = 0x3000, SEG_SHIFT = 12, OFFSET_MASK = 0xFFF
     Segment = (VirtualAddress & SEG_MASK) >> SEG_SHIFT;
     Offset  = VirtualAddress & OFFSET_MASK;
     if (Offset >= Bounds[Segment])
         RaiseException(PROTECTION_FAULT);
     else {
         PhysAddr = Base[Segment] + Offset;
         Register = AccessMemory(PhysAddr);
     }
     ```
   - Nhược điểm của cách tường minh: (a) với 3 đoạn dùng 2 bit sẽ phí 1/4 không gian ảo (một số hệ thống gộp Code và Heap chung 1 đoạn để chỉ tốn 1 bit), và (b) giới hạn cứng kích thước tối đa của mỗi phân đoạn (ví dụ tối đa 4 KB trong ví dụ trên).
2. **Cách Ngầm định (Implicit)**: Phần cứng suy luận phân đoạn từ nguồn gốc hình thành địa chỉ: địa chỉ lấy từ `PC` (nạp lệnh) chắc chắn là Code; địa chỉ tính theo `SP`/`BP` là Stack; mọi địa chỉ dữ liệu khác là Heap.

### Xử lý Chiều Phát triển Ngược của Stack

Riêng phân đoạn **Stack** đặt ra một bài toán toán học đặc biệt vì nó **phát triển ngược về phía địa chỉ thấp hơn**: trong RAM vật lý ở Hình 3.2, Stack "bắt đầu" ở mốc `28 KB` (chính xác hơn là byte hợp lệ đầu tiên nằm tại `28 KB - 1`) và mọc ngược xuống tới `26 KB`, tương ứng với dải địa chỉ ảo `16 KB` lùi về `14 KB`.

Để phần cứng dịch đúng, bảng thanh ghi phân đoạn phải bổ sung **1 bit hướng phát triển (`Grows Positive?`)**: `1` cho Code/Heap và `0` cho Stack.

| Phân đoạn | Mã bit | Base (Vật lý) | Size (tối đa 4 KB) | Grows Positive? | Quyền bảo vệ (Protection) |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Code** | `00` | `32 KB` | `2 KB` | `1` (Dương) | Read – Execute |
| **Heap** | `01` | `34 KB` | `3 KB` | `1` (Dương) | Read – Write |
| **Stack** | `11` | `28 KB` | `2 KB` | `0` (Âm) | Read – Write |

*Bảng 3.1 (Hình 16.4 & 16.5 OSTEP): Bảng thanh ghi phân đoạn đầy đủ kèm bit chiều phát triển và bit quyền bảo vệ.*

**Quy trình dịch địa chỉ cho đoạn phát triển âm (`Grows Positive == 0`)**:
Giả sử tiến trình truy cập VA `15 KB` (nhị phân `11 1100 0000 0000`, hex `0x3C00`), vốn phải ánh xạ tới PA `27 KB`:
1. 2 bit cao là `11` $\implies$ chọn đoạn **Stack** (`Base = 28 KB`, `Size = 2 KB`, `MaxSegSize = 4 KB`).
2. 12 bit thấp cho độ dời dương `Offset = 3 KB`.
3. Chuyển sang **độ dời âm** bằng cách trừ kích thước đoạn tối đa:
   $$\text{NegativeOffset} = \text{Offset} - \text{MaxSegSize} = 3\text{ KB} - 4\text{ KB} = -1\text{ KB}$$
4. Kiểm tra biên: $|\text{NegativeOffset}| = 1\text{ KB} \le \text{Size}(2\text{ KB})$ (hợp lệ!).
5. Tính địa chỉ vật lý:
   $$PA = \text{Base} + \text{NegativeOffset} = 28\text{ KB} + (-1\text{ KB}) = 27\text{ KB}$$

### Chia sẻ Mã (Code Sharing), Bit Bảo vệ và Phân đoạn Hạt mịn

Một lợi ích phụ tuyệt vời của phân đoạn là khả năng **chia sẻ bộ nhớ an toàn giữa nhiều tiến trình** (ví dụ chạy 10 cửa sổ shell cùng dùng chung một bản sao đoạn mã vật lý duy nhất). Để đảm bảo không tiến trình nào lén sửa đổi đoạn mã dùng chung phá hỏng các tiến trình khác, MMU bổ sung các **bit bảo vệ (protection bits)** cho mỗi phân đoạn (`Read`, `Write`, `Execute` — Bảng 3.1). Đoạn Code được đánh dấu **Read–Execute** (cấm ghi); mọi lệnh ghi vào Code hay thực thi lệnh từ vùng Stack/Heap không có quyền Execute sẽ lập tức kích hoạt ngoại lệ bảo vệ.

Bên cạnh **phân đoạn hạt thô (coarse-grained)** chỉ có 3–4 đoạn lớn như trên, các hệ thống lịch sử như **Multics** và **Burroughs B5000** còn hỗ trợ **phân đoạn hạt mịn (fine-grained segmentation)** với hàng nghìn đoạn nhỏ lưu trong một **bảng đoạn (segment table)** đặt trong RAM, cho phép trình biên dịch chia nhỏ từng mô-đun mã/dữ liệu thành đoạn riêng.

### Vấn đề của HĐH và Gót chân Achilles của Phân đoạn: Phân mảnh Ngoài

Khi hỗ trợ phân đoạn, HĐH phải lưu/khôi phục toàn bộ thanh ghi phân đoạn khi context switch và xử lý yêu cầu mở rộng phân đoạn (như `sbrk()` tăng `Size` của Heap). Nhưng thách thức lớn nhất, làm lung lay toàn bộ kiến trúc phân đoạn, lại nằm ở **quản lý không gian vật lý trống**.

Vì mỗi tiến trình có nhiều phân đoạn với **kích thước hoàn toàn khác nhau**, sau nhiều lượt tạo/hủy tiến trình, RAM vật lý nhanh chóng bị băm nát thành vô số lỗ trống nhỏ nằm rải rác — hiện tượng **Phân mảnh Ngoài (External Fragmentation)** (Randell, 1969). Xét Hình 16.6 OSTEP: trong 64 KB RAM vật lý còn tổng cộng **24 KB trống**, nhưng nằm rải rác thành ba lỗ rời rạc (8 KB + 8 KB + 8 KB). Nếu có yêu cầu cấp một phân đoạn liên tục **20 KB**, HĐH buộc phải báo thất bại dù tổng RAM trống thừa sức đáp ứng!

- **Giải pháp Nén bộ nhớ (Compaction)**: HĐH tạm dừng các tiến trình đang chạy, sao chép dồn tất cả các phân đoạn đang dùng về sát nhau thành một khối đặc, cập nhật lại các thanh ghi `Base` của chúng để gộp các lỗ trống thành một vùng liên tục 24 KB. Tuy nhiên, Compaction **cực kỳ đắt đỏ** (ngốn băng thông RAM và thời gian CPU để chép hàng gigabyte), và trớ trêu thay lại xếp các phân đoạn dính chặt vào nhau khiến việc mở rộng một phân đoạn hiện có về sau càng khó hơn!
- **Hạn chế thứ hai của Phân đoạn**: Ngay cả khi không có phân mảnh ngoài, phân đoạn vẫn **kém linh hoạt với không gian thưa bên trong một phân đoạn**: nếu ứng dụng cấp một Heap khổng lồ nhưng chỉ dùng rải rác vài điểm ở hai đầu, toàn bộ đoạn Heap liên tục đó vẫn phải cư trú nguyên khối trong RAM vật lý.

:::concept Phân mảnh Trong vs Phân mảnh Ngoài — và Định luật "1000 Lời giải" của OSTEP
Hai dạng phân mảnh bộ nhớ luôn là hai mặt của một đồng xu trong thiết kế hệ thống lưu trữ và bộ nhớ ảo:

| Tiêu chí | Phân mảnh Trong (Internal Fragmentation) | Phân mảnh Ngoài (External Fragmentation) |
| :--- | :--- | :--- |
| **Vị trí lãng phí** | Nằm **bên trong** khối nhớ đã cấp cho người dùng (cấp dư hơn mức dùng). | Nằm **bên ngoài** các khối đã cấp (các lỗ trống nhỏ xen kẽ nhau không đủ liền kề). |
| **Nguyên nhân cốt lõi** | Cấp phát theo **đơn vị kích thước cố định** hoặc làm tròn kích thước (như Base & Bounds cố định, Buddy Allocator lũy thừa 2, hay trang nhớ cố định). | Cấp phát theo **đơn vị kích thước biến đổi tùy ý** (như Segmentation, hay `malloc`/`free` trên Heap). |
| **Khả năng khắc phục** | Không thể tái sử dụng phần dư cho tiến trình khác, nhưng có thể kiểm soát cận trên chặt chẽ bằng cách chọn đơn vị nhỏ hợp lý. | Dù dùng thuật toán tìm kiếm thông minh hay nén bộ nhớ (Compaction), **không thể triệt tiêu hoàn toàn** với dòng yêu cầu tùy ý. |

OSTEP đúc kết một nguyên lý thiết kế sâu sắc ngay tại Chương 16: ***"Nếu có tới 1000 lời giải cho một bài toán, nghĩa là chẳng có lời giải nào thật sự tuyệt vời cả."*** Hàng trăm biến thể thuật toán quản lý free-list ra đời chỉ để *giảm nhẹ* phân mảnh ngoài; giải pháp triệt để duy nhất ở tầng HĐH là **tránh né hoàn toàn bài toán cấp phát khối biến đổi** bằng cách chia RAM thành các trang cố định bằng nhau (**Phân trang — Paging**, trọng tâm của Chương 4). Tuy nhiên, ở tầng thư viện ứng dụng (`malloc`/`free`), ta vẫn buộc phải cấp khối kích thước bất kỳ — đó là lý do ta cần giải phẫu kỹ **Quản lý Bộ nhớ Trống** ngay sau đây.
:::

---

## 3.5. Quản lý Bộ nhớ Trống (Free-Space Management) (`vm-freespace`)

> **Điểm mấu chốt**: Khi buộc phải phục vụ các yêu cầu cấp phát và giải phóng có kích thước biến đổi tùy ý (như trong thư viện `malloc`/`free` hoặc HĐH dùng phân đoạn), bộ cấp phát nên tổ chức cấu trúc dữ liệu và chiến lược tìm kiếm thế nào để vừa nhanh vừa hạn chế tối đa phân mảnh ngoài?

Xuyên suốt mục này (dựa trên tổng quan kinh điển dài 80 trang của Wilson et al., 1995), ta xét một bộ cấp phát quản lý vùng Heap liên tục thông qua giao diện `void *malloc(size_t size)` và `void free(void *ptr)`, với một ràng buộc thực tế cực kỳ quan trọng của C: **một khi đã trả con trỏ cho chương trình C, bộ cấp phát KHÔNG được phép di chuyển/nén khối đó sang chỗ khác** (vì thư viện không thể biết mọi biến hay thanh ghi đang giữ bản sao con trỏ đó — khác với ngôn ngữ có Garbage Collector di chuyển như JVM/Go).

### 1. Bốn Cơ chế Tầng thấp Cốt lõi

#### (a) Tách khối (Splitting) và Gộp khối (Coalescing)

Xét một vùng heap mini dài `30 byte`: `[0..9 trống] [10..19 đang dùng] [20..29 trống]`. Danh sách trống (free list) hiện có hai phần tử: `(addr:0, len:10) -> (addr:20, len:10) -> NULL`.

- **Tách khối (Splitting)**: Nếu ứng dụng gọi `malloc(1)`, bộ cấp phát chọn khối trống thứ hai (địa chỉ 20, dài 10), **chẻ đôi** thành 1 byte trả về cho người dùng (địa chỉ 20) và 9 byte còn thừa giữ lại trên danh sách trống: `(addr:0, len:10) -> (addr:21, len:9) -> NULL`.
- **Gộp khối (Coalescing)**: Quay lại trạng thái ban đầu `[0..9 trống] [10..19 dùng] [20..29 trống]` và ứng dụng gọi `free(10)`. Nếu chỉ nhét ngây thơ `(addr:10, len:10)` lên đầu danh sách, ta sẽ có ba mảnh rời 10 byte — khiến một yêu cầu `malloc(20)` ngay sau đó thất bại vô lý dù toàn bộ 30 byte đều đang trống! Vì vậy, khi giải phóng, bộ cấp phát phải kiểm tra xem khối vừa trả có **nằm liền kề địa chỉ** với khối trống nào bên trái/bên phải hay không để **gộp chúng thành một khối lớn duy nhất**: `(addr:0, len:30) -> NULL`.

#### (b) Nhúng Tiêu đề (Header) ngay Trước Khối Cấp phát

Để `free(void *ptr)` biết phải thu hồi bao nhiêu byte mà không cần người dùng truyền tham số kích thước, hầu hết bộ cấp phát đều **nhúng một khối Tiêu đề (`header_t`) ngay phía trước địa chỉ trả về cho người dùng** (Hình 17.1 & 17.2 OSTEP):

```c
typedef struct {
    int size;    // Kích thước phần dữ liệu cấp cho người dùng (ví dụ: 20)
    int magic;   // Số ma thuật kiểm tra toàn vẹn (ví dụ: 1234567)
} header_t;

void free(void *ptr) {
    header_t *hptr = (header_t *) ptr - 1;  // Lùi con trỏ đúng sizeof(header_t) byte!
    assert(hptr->magic == 1234567);         // Kiểm tra tính hợp lệ sơ bộ
    int total_freed = hptr->size + sizeof(header_t);
    // Đưa vùng bắt đầu từ hptr với kích thước total_freed vào danh sách trống...
}
```

```text
           hptr                         ptr (trả về cho người dùng)
            |                            |
            v                            v
  +---------+------------+---------------+-------------------------------+
  | size:20 | magic:...  |               20 byte dữ liệu của ứng dụng    |
  +---------+------------+---------------+-------------------------------+
  |<-- sizeof(header_t)->|<------------------- 20 byte ----------------->|
```

*Hình 3.3 (Hình 17.2 OSTEP): Tiêu đề `header_t` nằm ngay sát phía trước con trỏ `ptr` trả về từ `malloc(20)`.*

Chi tiết nhỏ nhưng cực kỳ hay bị quên: khi người dùng yêu cầu $N$ byte, thư viện không đi tìm khối trống kích thước $N$, mà phải tìm khối trống kích thước **$N + \text{sizeof}(\text{header\_t})$**!

#### (c) Nhúng Danh sách Trống ngay Bên trong Chính Bộ nhớ Trống (Embedded Free List)

Một câu hỏi thú vị: *Thư viện `malloc` lưu các nút của danh sách trống ở đâu? Nó đâu thể gọi chính `malloc()` để xin bộ nhớ cho danh sách trống!* Câu trả lời đầy sáng tạo: **nhúng trực tiếp các nút liên kết ngay vào những byte đầu tiên của chính các vùng nhớ đang trống!**

```c
typedef struct __node_t {
    int size;
    struct __node_t *next;
} node_t;

// Xin HĐH một trang trống 4 KB bằng mmap() và khởi tạo nút trống đầu tiên
node_t *head = mmap(NULL, 4096, PROT_READ | PROT_WRITE,
                    MAP_ANON | MAP_PRIVATE, -1, 0);
head->size = 4096 - sizeof(node_t);   // Giả sử sizeof(node_t) = 8 -> còn 4088 byte
head->next = NULL;
```

Hãy theo dõi sát sao diễn biến từng địa chỉ trên vùng heap 4 KB bắt đầu tại địa chỉ ảo **`16384` (`16 KB`)** (Hình 17.3 – 17.7 OSTEP, giả sử cả `header_t` và `node_t` đều dài 8 byte):

1. **Khởi tạo**: `head = 16384`, tại đó ghi `[size: 4088 | next: 0]` (tổng 4096 byte).
2. **Gọi `malloc(100)` lần 1**: Thư viện cắt lấy $100 + 8 = 108\text{ byte}$ đầu tiên (`16384..16491`), ghi header `[size: 100 | magic: 1234567]` tại `16384`, trả về `ptr1 = 16392`. Nút trống còn lại dịch sang `head = 16492` với `[size: 3980 | next: 0]` ($4088 - 108 = 3980$).
3. **Gọi tiếp `malloc(100)` lần 2 và lần 3**: Ba khối đầu tiên chiếm tổng cộng $3 \times 108 = 324\text{ byte}$:
   - Khối 1: header `16384`, `ptr1 = 16392`.
   - Khối 2: header `16492`, `ptr2 (sptr) = 16500`.
   - Khối 3: header `16600`, `ptr3 = 16608`.
   - Nút trống duy nhất còn lại: `head = 16708`, `[size: 3764 | next: 0]`.
4. **Gọi `free(16500)` (giải phóng khối giữa)**: Thư viện lùi 8 byte về `16492`, đọc `size = 100`, ghi đè trường `magic` thành con trỏ `next = 16708` (trỏ tới `head` cũ), và cập nhật `head = 16492`! Giờ danh sách trống có 2 nút: `(16492, len=100) -> (16708, len=3764) -> NULL`.
5. **Gọi tiếp `free(ptr1)` và `free(ptr3)` nhưng QUÊN gộp khối**: Danh sách trống trở thành chuỗi 4 nút nát vụn `(16600, 100) -> (16384, 100) -> (16492, 100) -> (16708, 3764) -> NULL` — toàn bộ 4 KB đều trống nhưng lại bị cắt khúc vô nghĩa! Đó là lý do Coalescing (kết hợp giữ danh sách sắp theo địa chỉ hoặc dùng thẻ biên *boundary tags* ở cuối mỗi khối) là bắt buộc.

#### (d) Mở rộng Heap

Khi danh sách trống không còn khối nào đủ lớn, bộ cấp phát đơn giản có thể trả về `NULL`, hoặc (phổ biến hơn) gọi lời gọi hệ thống `sbrk()` / `mmap()` để xin thêm trang vật lý từ HĐH rồi nối vùng mới vào danh sách trống.

---

### 2. Bốn Chiến lược Tìm kiếm Cơ bản (Basic Strategies)

Giả sử danh sách trống hiện có 3 khối kích thước `head -> [10] -> [30] -> [20] -> NULL` và có yêu cầu cấp phát **`15 byte`** (bỏ qua header để dễ nhìn):

| Chiến lược | Khối được chọn | Danh sách trống sau khi tách | Độ phức tạp tìm | Ưu & Nhược điểm thực tế |
| :--- | :---: | :--- | :---: | :--- |
| **Best Fit** | **`20`** (nhỏ nhất đủ chứa) | `[10] -> [30] -> [5]` | $O(n)$ (duyệt hết) | Tốn chi phí duyệt toàn danh sách; hay để lại **vô số mẩu vụn nhỏ li ti** (`5`) rất khó tái sử dụng. |
| **Worst Fit** | **`30`** (lớn nhất) | `[10] -> [15] -> [20]` | $O(n)$ (duyệt hết) | Ý định giữ lại phần thừa lớn, nhưng thực nghiệm cho thấy **tệ cả về tốc độ lẫn mức độ phân mảnh**. |
| **First Fit** | **`30`** (đầu tiên đủ chứa) | `[10] -> [15] -> [20]` | Nhanh (dừng sớm) | Nhanh vì không cần duyệt hết; nhược điểm làm phần đầu danh sách dày đặc mẩu nhỏ $\to$ cải thiện mạnh khi **sắp xếp theo địa chỉ (Address-Ordered)** giúp gộp khối dễ hơn. |
| **Next Fit** | Từ vị trí con trỏ cuối | Tương tự First Fit nhưng rải đều | Nhanh (dừng sớm) | Duy trì con trỏ vị trí dừng lần trước để trải đều thao tác tách khắp danh sách, tránh băm nát phần đầu. |

---

### 3. Các Kiến trúc Cấp phát Chuyên sâu: Segregated Lists, Slab & Buddy Allocator

Để vượt qua giới hạn tốc độ duyệt tuyến tính $O(n)$ và giảm mạnh phân mảnh, các hệ thống thực chiến áp dụng ba kiến trúc đột phá sau:

#### (a) Danh sách Phân tách (Segregated Lists) & Bộ cấp phát Slab (Slab Allocator)

Ý tưởng **Segregated Lists** cực kỳ thực dụng: nếu ứng dụng hoặc nhân thường xuyên cấp phát một vài kích thước phổ biến, hãy dành hẳn một **danh sách trống riêng chỉ chứa các khối có đúng kích thước đó**; mọi kích thước lẻ khác chuyển sang bộ cấp phát tổng quát. Nhờ đó, cấp phát và giải phóng kích thước phổ biến đạt tốc độ **$O(1)$** và **không hề có phân mảnh ngoài**!

Đỉnh cao của trường phái này là **Bộ cấp phát Slab (Slab Allocator)** do kỹ sư huyền thoại Jeff Bonwick thiết kế cho nhân Solaris (USENIX 1994 — về sau ông cũng là kiến trúc sư trưởng của hệ thống tệp ZFS):
1. Lúc khởi động, nhân tạo các **bộ đệm đối tượng (object caches)** riêng biệt cho từng loại cấu trúc dữ liệu nhân được cấp/hủy liên tục (khóa `mutex`, `inode`, `task_struct`, bộ mô tả tệp...).
2. Khi một cache cạn đối tượng trống, nó xin thêm nguyên một hoặc vài trang liên tục (**slab**) từ bộ cấp phát trang tổng quát và chia đều thành các ô đối tượng. Ngược lại, khi toàn bộ đối tượng trong một slab đều rảnh (bộ đếm tham chiếu về 0) và hệ thống thiếu RAM, bộ cấp phát tổng quát có thể thu hồi nguyên slab đó về dùng việc khác — giải quyết gọn bài toán chia tỷ lệ bộ nhớ giữa các danh sách chuyên biệt và kho chung!
3. **Tối ưu "Tiền khởi tạo" (Pre-initialized Object Caching)**: Bonwick chứng minh chi phí khởi tạo (`constructor`) và hủy (`destructor`) các trường nội bộ của một cấu trúc nhân (như khởi tạo khóa spinlock, danh sách liên kết bên trong inode) rất tốn kém. Slab giữ nguyên các đối tượng sau khi `free()` ở **trạng thái đã khởi tạo sạch sẽ**, nên lần cấp phát kế tiếp chỉ việc móc ra dùng ngay mà không phải khởi tạo lại!

#### (b) Bộ cấp phát Bạn đồng hành Nhị phân (Binary Buddy Allocator)

Được Kenneth Knowlton (1965) mô tả (và Donald Knuth ghi nhận nguồn gốc ý tưởng từ nhà kinh tế học đoạt giải Nobel Harry Markowitz), **Binary Buddy Allocator** được sinh ra để biến thao tác **gộp khối (coalescing)** trở nên cực kỳ đơn giản và nhanh chóng.

Toàn bộ vùng nhớ trống được xem là một khối lớn kích thước lũy thừa của 2, cỡ $2^N$ (ví dụ `64 KB`). Khi có yêu cầu `7 KB`, bộ cấp phát **chia đôi đệ quy** cho tới khi đạt khối nhỏ nhất đủ chứa mà không thể chia đôi tiếp được nữa (`64 KB -> 32 KB -> 16 KB -> 8 KB`):

```text
[                           64 KB                           ]
[           32 KB           ] [           32 KB             ]
[   16 KB   ] [   16 KB     ]
[8 KB*][8 KB]  (* khối 8 KB đầu tiên được cấp cho yêu cầu 7 KB -> phí 1 KB nội bộ)
```

*Hình 3.4 (Hình 17.8 OSTEP): Cây chia nhị phân của Binary Buddy Allocator cho yêu cầu 7 KB.*

- **Đánh đổi**: Chịu **phân mảnh trong (internal fragmentation)** vì luôn làm tròn lên lũy thừa của 2 (xin 7 KB cấp 8 KB; xin 9 KB phải cấp hẳn 16 KB — tệ nhất có thể phí tới gần 50%).
- **Vẻ đẹp toán học khi gộp khối**: Khi khối `8 KB` ở địa chỉ $A$ được giải phóng, làm sao tìm tức thì khối "bạn đồng hành" (buddy) của nó? Bởi vì địa chỉ bắt đầu của mọi cặp buddy kích thước $2^k$ **chỉ khác nhau đúng duy nhất 1 bit ở vị trí thứ $k$**! Chỉ cần đúng một phép toán XOR bit ở tầng phần cứng:
  $$\text{BuddyAddr} = \text{Addr} \oplus 2^k$$
  Nếu khối bạn đó cũng đang trống, hai khối lập tức gộp thành khối `16 KB`, rồi tiếp tục kiểm tra đệ quy lên tầng `32 KB`, `64 KB` cho tới khi gặp khối bạn đang bận hoặc khôi phục trọn vẹn khối gốc! (Chính nhân Linux tới tận hôm nay vẫn dùng **Buddy Allocator** làm bộ cấp phát khung trang vật lý liên tiếp tầng thấp!)

:::concept An ninh Heap: Khi Tiêu đề Nhúng và Danh sách Trống trở thành Vũ khí Tấn công
Thiết kế "nhúng `header_t` ngay trước dữ liệu và nhúng con trỏ `next` ngay trong khối trống" là một kiệt tác tiết kiệm bộ nhớ, nhưng đồng thời cũng là **cội nguồn của lớp lỗ hổng khai thác Heap (Heap Exploitation)** nguy hiểm bậc nhất trong an ninh phần mềm:

1. **Ghi đè Tiêu đề (Heap Metadata Corruption)**: Nếu khối 1 bị lỗi *Buffer Overflow* tràn ra ngoài chỉ 8 byte, nó sẽ ghi đè thẳng lên trường `size` (và cờ trạng thái) của khối 2 nằm ngay kề sau! Khi khối 2 bị `free()`, bộ cấp phát tin vào kích thước giả mạo đó và tạo ra hai khối nhớ chồng lấn nhau (overlapping chunks).
2. **Đầu độc Danh sách Trống (Free-List Poisoning via Use-After-Free / Double Free)**: Vì con trỏ `next` của `node_t` nằm ngay trong vùng dữ liệu người dùng của một khối vừa được `free()`, nếu kẻ tấn công có lỗi *Use-After-Free* cho phép ghi đè 8 byte đầu của khối đã giải phóng, chúng có thể **bẻ lái con trỏ `next` trỏ tới bất kỳ địa chỉ nào trong bộ nhớ** (ví dụ biến toàn cục chứa quyền admin hoặc khung ngăn xếp). Ở lần gọi `malloc()` kế tiếp, chính bộ cấp phát sẽ ngoan ngoãn trả về địa chỉ đích đó cho kẻ tấn công ghi dữ liệu tùy ý (*Arbitrary Write*)!
3. **Các lớp phòng vệ hiện đại**: Để khắc phục, các bộ cấp phát hiện đại đã tách siêu dữ liệu ra khỏi vùng dữ liệu người dùng (**out-of-band metadata** như trong `jemalloc`/`mimalloc`), mã hóa XOR con trỏ `next` bằng chính địa chỉ của nó (**Safe-Linking** trong `glibc 2.32+`), chèn **Guard Pages** (trang không có quyền đọc/ghi) chặn tràn bộ đệm, và triển khai các bộ cấp phát hardened như `Scudo` (Android) hay `PartitionAlloc` (Chrome).
:::

:::modern2026 Từ Free-List Đơn giản đến ASLR/MTE và Bộ cấp phát Đa lõi Hiện đại (`jemalloc`, `tcmalloc`, `mimalloc`, Linux `SLUB`) | status=evolved
Từ mô hình không gian địa chỉ cố định và một danh sách trống đơn lẻ trong OSTEP, hạ tầng quản lý bộ nhớ ảo và cấp phát Heap năm 2026 đã lột xác hoàn toàn để đáp ứng phần cứng trăm lõi và yêu cầu an ninh khắt khe:

1. **ASLR (Address Space Layout Randomization), W^X và Phần cứng ARM MTE**:
   - Như ta thấy ở Chương 1 (`mem.c`), trên hệ thống hiện đại bạn không còn thấy hai tiến trình nhận cùng địa chỉ `0x200000` nữa vì **ASLR** (và **KASLR** trong nhân) ngẫu nhiên hóa địa chỉ nền của đoạn mã (PIE — Position-Independent Executable), Heap, Stack và mọi thư viện dùng chung `.so` tại mỗi lần `execve()`, khiến kẻ tấn công không thể đoán trước địa chỉ hàm hệ thống hay gadget ROP.
   - Kết hợp với quy tắc **W^X (Write XOR Execute — NX/XD bit)** cấm một trang nhớ vừa ghi vừa thực thi được, các CPU mới (ARMv8.5+ **MTE — Memory Tagging Extension**, triển khai rộng rãi trên smartphone Android flagship và máy chủ ARM64 năm 2025–2026) còn gắn thẳng **thẻ 4-bit (tag)** vào 4 bit cao của con trỏ và vào từng khối 16 byte RAM vật lý: mỗi lệnh đọc/ghi phần cứng tự động so khớp thẻ, bắt tức thì lỗi **Buffer Overflow** và **Use-After-Free** ngay trong phần cứng với chi phí phụ trội chỉ vài phần trăm!

2. **Bộ cấp phát Đa lõi Hiện đại (`jemalloc`, `tcmalloc`, `mimalloc`) — Tạm biệt Khóa Toàn cục**:
   - Trong bài báo tiên phong **Hoard** (Berger et al., ASPLOS 2000) và **`jemalloc`** (Jason Evans, 2006 — mặc định trên FreeBSD, dùng rộng rãi ở Meta, Redis, Rust), giới hệ thống nhận ra rằng một danh sách trống chung bảo vệ bằng 1 khóa `mutex` sẽ sụp đổ hoàn toàn trên máy đa lõi vì hai nguyên nhân: **tranh chấp khóa (lock contention)** và **chia sẻ giả dòng cache (false sharing)** khi hai luồng trên hai lõi CPU cùng nhận hai khối nhỏ nằm chung một dòng cache 64 byte!
   - Ba bộ cấp phát thống trị thế giới năm 2026 giải quyết triệt để vấn đề này theo cùng một triết lý phân cấp tinh vi:
     - **Phân lớp kích thước mịn (Fine-grained Size Classes)**: Thay vì chỉ có lũy thừa 2 như Buddy Allocator (phí tới 50% phân mảnh trong), chúng chia hàng chục lớp kích thước giãn cách đều (ví dụ 8, 16, 32, 48, 64, 80, 96, 112, 128... byte) giúp giữ **phân mảnh trong dưới ~10–12%** đồng thời triệt tiêu phân mảnh ngoài cho đối tượng nhỏ.
     - **Bộ đệm cục bộ không khóa theo Luồng / theo CPU (Per-Thread & Per-CPU Caches)**: `jemalloc` chia heap thành nhiều **arenas** độc lập kết hợp `tcache` riêng từng luồng; **`tcmalloc`** của Google khai thác trực tiếp lời gọi hệ thống **`rseq` (Restartable Sequences)** của Linux để vận hành **per-CPU caches hoàn toàn không cần khóa (lock-free)** — giảm mạnh bộ nhớ lãng phí so với per-thread cache khi máy chủ chạy hàng nghìn luồng; còn **`mimalloc`** của Microsoft Research dùng kỹ thuật *free-list sharding* chia danh sách trống nhỏ tới từng trang nhớ 64 KB cục bộ theo luồng, cho độ cục bộ cache cực cao và tốc độ vượt trội.
     - **Trong nhân Linux 6.x**: Toàn bộ ba bộ cấp phát nhân lịch sử (`SLAB`, `SLOB`, `SLUB`) nay đã được hợp nhất chỉ giữ lại duy nhất **`SLUB`** (Unqueued Slab Allocator) — tinh gọn siêu dữ liệu bằng cách tận dụng chính cấu trúc `struct folio`/`struct page`, hỗ trợ per-CPU partial slabs không khóa trên đường dẫn nhanh và kết hợp chặt chẽ với Buddy Allocator tầng dưới để phục vụ các siêu máy chủ hàng trăm lõi.
:::

---

## Tóm tắt Trọng tâm Chương 3

1. **Không gian Địa chỉ Ảo**: Tạo ảo giác mỗi tiến trình sở hữu toàn bộ bộ nhớ liên tục từ `0` với ba vùng kinh điển (Code, Heap mọc dương, Stack mọc âm), đáp ứng ba mục tiêu **Trong suốt — Hiệu năng — Bảo vệ/Cách ly**. Mọi con trỏ trong chương trình người dùng đều là địa chỉ ảo.
2. **Memory API (`malloc`/`free`)**: Phân biệt Stack (tự động) vs Heap (tường minh), lưu ý toán tử biên dịch `sizeof()`, nắm vững **7 lỗi bộ nhớ kinh điển** (quên cấp, tràn đệm, chưa khởi tạo, leak, use-after-free, double free, invalid free) và tầng hệ thống `brk`/`sbrk`/`mmap` bên dưới thư viện `libc`.
3. **Tái định vị Động & Phân đoạn**: **Base & Bounds** dịch địa chỉ cực nhanh bằng phần cứng MMU ($PA = VA + \text{Base}$) nhưng gây **Phân mảnh Trong** nặng nề. **Segmentation** tách riêng cặp `Base`/`Bounds` + bit hướng phát triển + bit quyền bảo vệ cho Code/Heap/Stack để hỗ trợ không gian thưa và chia sẻ mã, nhưng lại vấp phải **Phân mảnh Ngoài** (khiến nén bộ nhớ quá đắt đỏ).
4. **Quản lý Bộ nhớ Trống**: Nắm vững 4 cơ chế nền tảng (**Splitting, Coalescing, Embedded Header, Embedded Free List**), ưu/nhược điểm của **Best/Worst/First/Next Fit**, cùng các kiến trúc tối ưu như **Segregated Lists / Slab Allocator** (tiền khởi tạo đối tượng) và **Binary Buddy Allocator** (gộp khối XOR 1-bit) — tiền đề dẫn sang kỷ nguyên `jemalloc`/`tcmalloc`/`mimalloc` với per-CPU caches không khóa ngày nay.
