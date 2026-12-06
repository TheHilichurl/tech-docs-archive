# Chương 1: Giao diện Hệ điều hành, Tiến trình, I/O & Đường ống (Pipes)

Nhiệm vụ cốt lõi của một hệ điều hành (Operating System — OS) là chia sẻ phần cứng máy tính giữa nhiều chương trình chạy đồng thời và cung cấp một tập dịch vụ hữu ích hơn, an toàn hơn so với những gì phần cứng trần trụi hỗ trợ. Hệ điều hành quản lý và trừu tượng hóa phần cứng tầng thấp — nhờ đó, một trình soạn thảo văn bản hay trình biên dịch không cần quan tâm nó đang ghi dữ liệu lên ổ cứng NVMe, ổ đĩa ảo VirtIO hay đĩa từ truyền thống. Hệ điều hành phân chia tài nguyên phần cứng (CPU, RAM, thiết bị I/O) sao cho nhiều chương trình chạy song song (hoặc tạo ảo giác chạy song song trên một lõi CPU). Cuối cùng, hệ điều hành thiết lập những cơ chế tương tác có kiểm soát để các chương trình có thể chia sẻ dữ liệu hoặc phối hợp giải quyết bài toán lớn.

Hệ điều hành cung cấp các dịch vụ này cho chương trình người dùng thông qua một **giao diện (interface)**. Thiết kế một giao diện hệ điều hành xuất sắc là bài toán kiến trúc cực kỳ khó vì sự giằng co giữa hai thái cực: một mặt, ta muốn giao diện **đơn giản và hẹp (simple and narrow)** để dễ cài đặt đúng đắn, dễ kiểm chứng an ninh và ít lỗi nhân; mặt khác, lập trình viên ứng dụng luôn muốn có nhiều tính năng tinh vi. Bí quyết giải quyết nghịch lý này nằm ở triết lý **khả năng kết hợp (composability)**: xây dựng một số ít cơ chế nguyên thủy sắc gọn, trực giao (orthogonal) nhưng có thể ghép nối với nhau để tạo ra sức mạnh biểu đạt gần như vô hạn.

Cuốn sách sử dụng **xv6** — một hệ điều hành giáo dục chuẩn mực của MIT được viết lại theo tinh thần Unix V6 trên kiến trúc RISC-V 64-bit — làm đối tượng giải phẫu cụ thể. xv6 cung cấp các giao diện nền tảng do Ken Thompson và Dennis Ritchie khởi xướng trong Unix cùng kiến trúc nhân tương ứng. Giao diện hẹp nhưng cực kỳ tổng quát của Unix đã thành công đến mức mọi hệ điều hành hiện đại — Linux, họ BSD, macOS, Solaris và thậm chí ở một mức độ nhất định cả Windows (qua WSL và POSIX subsystem) — đều kế thừa trực tiếp tư tưởng này. Hiểu thấu đáo từng dòng mã và cơ chế của xv6 chính là chìa khóa để giải mã mọi hệ điều hành sản xuất quy mô lớn.

---

## 1.1. Kiến trúc Nhân (Kernel), Tiến trình và Lời gọi Hệ thống

Theo mô hình truyền thống minh họa ở Hình 1.1, xv6 được tổ chức xoay quanh một **nhân (kernel)** — một chương trình đặc biệt luôn thường trú trong bộ nhớ, đóng vai trò cung cấp dịch vụ và điều phối tài nguyên cho các chương trình đang chạy. Mỗi chương trình đang thực thi được gọi là một **tiến trình (process)**, sở hữu không gian bộ nhớ riêng chứa ba thành phần cơ bản:

- **Lệnh máy (instructions / text)**: Triển khai logic tính toán của chương trình.
- **Dữ liệu (data)**: Các biến toàn cục, biến tĩnh và vùng heap mà thuật toán thao tác lên đó.
- **Ngăn xếp (stack)**: Tổ chức các khung lời gọi thủ tục (procedure call frames), biến cục bộ và địa chỉ trả về.

Một máy tính tại một thời điểm thường chạy hàng chục đến hàng nghìn tiến trình, nhưng chỉ có **duy nhất một nhân** điều hành toàn bộ hệ thống.

```text
           +------------------+          +------------------+
           |      shell       |          |       cat        |
           |  (tiến trình 1)  |          |  (tiến trình 2)  |
           +--------+---------+          +--------+---------+
  Không gian        |                             |
  người dùng        | Lời gọi hệ thống            | Lời gọi hệ thống
  (User Space)      | (ecall: fork, exec...)      | (ecall: read, write...)
====================|=============================|====================== Ranh giới đặc quyền
  Không gian        v                             v                       (Hardware Privilege Boundary)
  nhân     +------------------------------------------------+
  (Kernel  |                   Nhân xv6                     |
  Space)   |  (Quản lý tiến trình, Bộ nhớ ảo, FS, Drivers)  |
           +------------------------------------------------+
```

*Hình 1.1: Một nhân hệ điều hành phục vụ đồng thời nhiều tiến trình người dùng qua ranh giới lời gọi hệ thống.*

Khi một tiến trình cần nhờ nhân thực hiện tác vụ đặc quyền (đọc tệp, tạo tiến trình mới, cấp phát bộ nhớ...), nó phát động một **lời gọi hệ thống (system call)** nằm trong giao diện của hệ điều hành. Lời gọi hệ thống đưa luồng điều khiển tiến vào nhân; nhân thực thi dịch vụ rồi trả kết quả về. Do đó, vòng đời thực thi của một tiến trình luôn **luân phiên giữa không gian người dùng (user space) và không gian nhân (kernel space)**.

Như các chương sau sẽ giải phẫu ở cấp độ thanh ghi và bảng trang, nhân khai thác cơ chế bảo vệ phần cứng của CPU (trong tài liệu RISC-V còn gọi là *processor*, *core* hay *hart* — hardware thread) để cưỡng chế quy tắc: mọi tiến trình chạy ở không gian người dùng chỉ được phép truy cập vùng nhớ của riêng mình. Nhân thực thi ở mức đặc quyền phần cứng cao hơn (Supervisor mode) đủ để cấu hình các cơ chế bảo vệ này, còn chương trình người dùng chạy ở chế độ không đặc quyền (User mode). Khi chương trình người dùng gọi lời gọi hệ thống, phần cứng CPU tự động nâng mức đặc quyền và chuyển quyền điều khiển sang một **điểm vào được nhân định sẵn (pre-arranged entry point)** bên trong nhân.

### Bảng toàn bộ 20 lời gọi hệ thống của xv6

Tập hợp các lời gọi hệ thống do nhân cung cấp chính là giao diện duy nhất mà chương trình người dùng nhìn thấy. xv6 chọn lọc một tập con tinh gọn nhưng đầy đủ gồm **20 lời gọi hệ thống** cốt lõi của Unix (trừ khi có chú thích khác, quy ước chung là trả về `0` khi thành công và `-1` khi xảy ra lỗi):

| Nhóm chức năng | Khai báo lời gọi hệ thống | Mô tả kỹ thuật chi tiết |
| :--- | :--- | :--- |
| **Quản lý tiến trình** | `int fork()` | Nhân bản tiến trình hiện tại; trả về PID của tiến trình con ở tiến trình cha, trả về `0` ở tiến trình con. |
| | `int exit(int status)` | Kết thúc tiến trình hiện tại, giải phóng tài nguyên và truyền mã trạng thái `status` cho `wait()`. Không bao giờ trả về. |
| | `int wait(int *status)` | Chờ một tiến trình con kết thúc; ghi mã thoát vào `*status` (nếu khác 0) và trả về PID con. Trả `-1` nếu không có con. |
| | `int kill(int pid)` | Đánh dấu hủy tiến trình có mã định danh `pid`. Trả `0` nếu thành công, `-1` nếu lỗi. |
| | `int getpid()` | Trả về mã định danh tiến trình (PID) của tiến trình đang gọi. |
| | `int sleep(int n)` | Tạm dừng tiến trình trong $n$ nhịp đồng hồ hệ thống (clock ticks). |
| **Ảnh thực thi & Bộ nhớ** | `int exec(char *file, char *argv[])` | Nạp tệp thực thi ELF `file` cùng mảng tham số `argv`, thay thế toàn bộ bộ nhớ tiến trình hiện tại; chỉ trả về (`-1`) nếu lỗi. |
| | `char *sbrk(int n)` | Mở rộng (hoặc thu hẹp nếu $n < 0$) vùng bộ nhớ dữ liệu của tiến trình thêm $n$ byte khởi tạo bằng 0; trả về địa chỉ đầu vùng mới. |
| **I/O & Bộ mô tả tệp** | `int open(char *file, int flags)` | Mở (hoặc tạo) tệp theo cờ bit `flags` (đọc/ghi/tạo/cắt); trả về một bộ mô tả tệp (`fd`). |
| | `int write(int fd, char *buf, int n)` | Ghi tối đa $n$ byte từ vùng đệm `buf` vào `fd`; trả về số byte thực ghi. |
| | `int read(int fd, char *buf, int n)` | Đọc tối đa $n$ byte từ `fd` vào `buf`; trả về số byte thực đọc, hoặc `0` nếu chạm cuối tệp (EOF). |
| | `int close(int fd)` | Giải phóng bộ mô tả tệp `fd` đang mở, cho phép tái sử dụng chỉ số `fd` này. |
| | `int dup(int fd)` | Tạo một bộ mô tả tệp mới nhỏ nhất chưa dùng, cùng trỏ tới đối tượng tệp nền tảng với `fd`. |
| **Giao tiếp liên tiến trình** | `int pipe(int p[])` | Tạo đường ống (pipe) trong nhân; đặt `fd` đầu đọc vào `p[0]` và `fd` đầu ghi vào `p[1]`. |
| **Hệ thống tệp & Inode** | `int chdir(char *dir)` | Thay đổi thư mục làm việc hiện hành (current working directory) của tiến trình gọi sang `dir`. |
| | `int mkdir(char *dir)` | Tạo một thư mục mới tại đường dẫn `dir`. |
| | `int mknod(char *file, int major, int minor)` | Tạo tệp thiết bị đặc biệt gắn với cặp số thiết bị chính/phụ `(major, minor)`. |
| | `int fstat(int fd, struct stat *st)` | Truy xuất siêu dữ liệu từ inode gắn với `fd` và điền vào cấu trúc `*st`. |
| | `int link(char *file1, char *file2)` | Tạo thêm một tên liên kết cứng (`file2`) trỏ tới cùng inode với `file1`. |
| | `int unlink(char *file)` | Xóa tên tệp `file` khỏi thư mục; inode và khối đĩa chỉ được thu hồi khi bộ đếm liên kết và số `fd` đang mở đều về 0. |

*Bảng 1.1 (Hình 1.2 gốc): Toàn bộ giao diện lời gọi hệ thống của nhân xv6.*

### Shell là chương trình người dùng bình thường

Để minh họa vẻ đẹp kiến trúc của tập 20 lời gọi hệ thống trên, xuyên suốt chương này ta phân tích cách **shell** (`user/sh.c`) — trình thông dịch dòng lệnh theo phong cách Unix Bourne shell — kết hợp chúng. Một nguyên lý cách mạng của Unix là **shell không hề nằm trong nhân**, mà chỉ là một chương trình không gian người dùng hoàn toàn bình thường sử dụng đúng các lời gọi hệ thống công khai mà mọi ứng dụng khác đều có thể gọi.

Thiết kế này chứng minh sức mạnh biểu đạt của giao diện lời gọi hệ thống, đồng thời mang lại lợi ích thực tiễn to lớn: người dùng có thể dễ dàng thay thế shell (như chuyển từ `sh` sang `bash`, `zsh`, `fish` hay `nushell`) mà không cần sửa dù chỉ một dòng mã nhân.

---

## 1.2. Tiến trình và Bộ nhớ: `fork`, `exit`, `wait`, `exec` và `sbrk`

Một tiến trình trong xv6 gồm hai phần tách biệt: **bộ nhớ không gian người dùng** (lệnh máy, dữ liệu, ngăn xếp) và **trạng thái riêng theo từng tiến trình nằm trong nhân** (bảng trang, bảng bộ mô tả tệp, trạng thái lập lịch, ngăn xếp nhân). xv6 thực hiện **chia sẻ thời gian (time-sharing)** CPU một cách trong suốt giữa tập các tiến trình đang chờ chạy. Khi tiến trình bị tạm dừng để nhường CPU, nhân lưu toàn bộ tập thanh ghi CPU của nó vào bộ nhớ và khôi phục nguyên vẹn khi đến lượt tiến trình đó chạy lại. Mỗi tiến trình được nhân gán một số nguyên định danh duy nhất gọi là **PID (Process Identifier)**.

### Cơ chế nhân bản tiến trình `fork()`, kết thúc `exit()` và đồng bộ `wait()`

Một tiến trình tạo ra tiến trình mới bằng lời gọi `fork()`. Lời gọi này tạo ra bản sao chính xác toàn bộ bộ nhớ không gian người dùng của tiến trình gọi (bao gồm toàn bộ mã lệnh, dữ liệu toàn cục, heap và ngăn xếp). Điểm độc đáo kinh điển của `fork()` là nó **gọi một lần nhưng trả về hai lần** — ở cả tiến trình gốc (**tiến trình cha — parent**) lẫn tiến trình mới tạo (**tiến trình con — child**):

- Trong **tiến trình cha**: `fork()` trả về **PID của tiến trình con** (một số nguyên dương $> 0$).
- Trong **tiến trình con**: `fork()` trả về **`0`**.
- Nếu không thể tạo tiến trình mới (hết bảng tiến trình hoặc hết RAM): `fork()` trả về **`-1`** trong tiến trình cha và không có tiến trình con nào được sinh ra.

Xét đoạn mã C chuẩn mực minh họa bộ ba `fork`–`wait`–`exit`:

```c
int pid = fork();
if(pid > 0){
  printf("parent: child=%d\n", pid);
  pid = wait((int *) 0);
  printf("child %d is done\n", pid);
} else if(pid == 0){
  printf("child: exiting\n");
  exit(0);
} else {
  printf("fork error\n");
}
```

Cơ chế phối hợp giữa ba lời gọi hệ thống hoạt động như sau:

1. **`exit(int status)`**: Chấm dứt thực thi tiến trình gọi và thu hồi tài nguyên (bộ nhớ người dùng, các bộ mô tả tệp đang mở). Tham số `status` theo quy ước Unix nhận `0` biểu thị thành công và giá trị khác `0` (thường là `1`) biểu thị thất bại. Lưu ý rằng sau khi `exit()`, tiến trình con vẫn còn giữ lại một mục nhỏ trong bảng tiến trình ở trạng thái "xác sống" (zombie) cho đến khi cha đọc được mã thoát của nó.
2. **`wait(int *status)`**: Tìm một tiến trình con đã kết thúc (do gọi `exit` hoặc bị `kill`), sao chép mã thoát vào địa chỉ `*status` (nếu con trỏ truyền vào khác `0`), dọn dẹp hoàn toàn mục bảng tiến trình của con và trả về PID của con đó. Nếu tiến trình gọi có con nhưng chưa đứa nào thoát, `wait()` sẽ **chặn (block)** cho đến khi một tiến trình con kết thúc. Nếu tiến trình gọi không có bất kỳ tiến trình con nào, `wait()` trả về ngay lập tức `-1`. Trong đoạn mã trên, tiến trình cha không quan tâm tới mã thoát nên truyền địa chỉ con trỏ null `(int *) 0`.

Một chi tiết tối quan trọng về tính song song (concurrency): hai dòng đầu ra:

```text
parent: child=1234
child: exiting
```

có thể xuất hiện theo **bất kỳ thứ tự nào**, thậm chí các ký tự có thể xen kẽ nhau trên hệ thống đa lõi, tùy thuộc bộ lập lịch cho tiến trình cha hay tiến trình con chạy tới lệnh `printf` trước. Chỉ sau khi tiến trình con gọi `exit(0)`, lệnh `wait()` trong cha mới được đánh thức và trả về, đảm bảo dòng `parent: child 1234 is done` luôn in ra sau cùng.

Ngoài ra, dù bộ nhớ của cha và con ban đầu có nội dung giống hệt nhau từng byte, **chúng nằm ở hai vùng bộ nhớ vật lý và hai bộ thanh ghi hoàn toàn tách biệt**. Việc thay đổi biến trong tiến trình này không hề tác động sang tiến trình kia. Ví dụ, khi tiến trình cha gán giá trị trả về của `wait()` vào biến `pid`, biến `pid` bên trong không gian nhớ của tiến trình con vẫn giữ nguyên giá trị `0`.

### Thay thế ảnh chương trình với `exec()`

Lời gọi `exec(char *file, char *argv[])` nạp một tệp thực thi mới từ hệ thống tệp và **thay thế toàn bộ bộ nhớ không gian người dùng** của tiến trình đang gọi bằng ảnh bộ nhớ của chương trình mới. Tệp nhị phân phải tuân theo định dạng cấu trúc **ELF (Executable and Linkable Format)** — quy định rõ phần nào là đoạn mã lệnh (`.text`), phần nào là dữ liệu (`.data`/`.bss`), địa chỉ điểm vào (`entry point`) bắt đầu chạy (sẽ phân tích chi tiết ở Chương 3).

Khi `exec()` thành công, nó **không bao giờ quay lại chương trình cũ**, vì toàn bộ mã lệnh và ngăn xếp cũ đã bị ghi đè; thay vào đó CPU bắt đầu thực thi ngay tại điểm vào được khai báo trong tiêu đề ELF của chương trình mới. `exec()` chỉ trả về (`-1`) khi có lỗi (chẳng hạn tệp không tồn tại, không đúng định dạng ELF hoặc hết bộ nhớ).

```c
char *argv[3];
argv[0] = "echo";
argv[1] = "hello";
argv[2] = 0;            // Kết thúc mảng tham số bằng con trỏ NULL
exec("/bin/echo", argv);
printf("exec error\n"); // Dòng này CHỈ chạy nếu exec() thất bại!
```

Đoạn mã trên thay thế tiến trình hiện tại bằng thực thể của chương trình `/bin/echo` với danh sách tham số `echo hello`. Theo quy ước chuẩn của C/Unix, phần tử đầu tiên `argv[0]` mang tên của chính chương trình (được hầu hết tiện ích bỏ qua khi xử lý đối số, nhưng một số chương trình đa chức năng như `busybox` dựa vào `argv[0]` để quyết định hành vi).

### Vòng lặp thực thi lệnh trong Shell xv6 (`user/sh.c`)

Shell xv6 ghép nối `fork`, `exec` và `wait` theo một khuôn mẫu kinh điển trong hàm `main` (`user/sh.c:146`):

1. Đọc một dòng lệnh từ người dùng qua `getcmd()`.
2. Gọi `fork()` để nhân bản tiến trình shell.
3. **Tiến trình cha (shell chính)** lập tức gọi `wait(0)` để chờ lệnh thực thi xong.
4. **Tiến trình con (shell phụ)** gọi `runcmd()` (`user/sh.c:55`) để phân tích cú pháp và thực thi câu lệnh. Với lệnh đơn giản như `echo hello`, `runcmd()` gọi `exec()` (`user/sh.c:79`).
5. Nếu `exec` thành công, tiến trình con biến thành chương trình `echo`, chạy xong rồi gọi `exit(0)`. Sự kiện thoát này đánh thức `wait()` trong shell cha để quay lại in dấu nhắc `$ ` cho dòng lệnh tiếp theo.

Tại sao Unix tách rời `fork()` và `exec()` thay vì gộp chung thành một lời gọi duy nhất kiểu `forkexec()`? Câu trả lời sâu sắc nằm ở **chuyển hướng I/O (I/O redirection)** và **đường ống (pipes)** mà ta sẽ thấy ngay ở phần sau: khoảng trống giữa `fork()` và `exec()` cho phép tiến trình con tùy biến hoàn toàn bảng bộ mô tả tệp, thư mục làm việc hay thuộc tính môi trường của riêng nó mà không làm vấy bẩn trạng thái của shell cha. Còn về nỗi lo hiệu năng khi `fork()` sao chép toàn bộ RAM của cha chỉ để `exec()` vứt bỏ ngay lập tức sau vài micro giây, các hệ điều hành thực tế triệt tiêu lãng phí này bằng kỹ thuật bộ nhớ ảo **Sao chép khi ghi (Copy-on-Write — COW)** sẽ được phân tích kỹ ở Chương 4.

### Cấp phát bộ nhớ động bằng `sbrk()`

Trong xv6, phần lớn bộ nhớ người dùng được cấp phát **ngầm định (implicitly)**: `fork()` tự cấp phát bộ nhớ chứa bản sao không gian nhớ của cha, còn `exec()` tự cấp phát đủ trang nhớ chứa các đoạn ELF và ngăn xếp cho chương trình mới. Tuy nhiên, khi một tiến trình cần mở rộng vùng nhớ lúc đang chạy (ví dụ hàm thư viện `malloc()` trong `user/umalloc.c` cần thêm bộ nhớ cho heap), nó gọi `sbrk(n)` để nới rộng vùng dữ liệu thêm $n$ byte đã xóa trắng về `0`. `sbrk(n)` trả về địa chỉ đầu của vùng nhớ vừa nới rộng (tức đỉnh cũ của vùng nhớ tiến trình trước khi tăng).

---

## 1.3. Nhập/Xuất (I/O) và Bộ mô tả Tệp (File Descriptors)

**Bộ mô tả tệp (file descriptor — viết tắt `fd`)** là một số nguyên nhỏ không âm đại diện cho một đối tượng I/O do nhân quản lý mà tiến trình có thể đọc hoặc ghi. Một tiến trình thu được `fd` bằng cách mở tệp/thư mục/thiết bị (`open`), tạo đường ống (`pipe`) hoặc nhân bản một `fd` sẵn có (`dup`). Sức mạnh trừu tượng hóa cốt lõi của giao diện `fd` là nó **san phẳng sự khác biệt giữa tệp trên đĩa, đường ống trong RAM và thiết bị phần cứng (như bàn phím/màn hình console)**: mọi đối tượng đều hiện ra trước chương trình người dùng dưới dạng một **luồng byte tuần tự (stream of bytes)**.

Bên trong nhân xv6, mỗi tiến trình sở hữu một bảng mảng riêng (`p->ofile[NOFILE]`), và giá trị `fd` chính là **chỉ số (index)** vào bảng này. Do đó mỗi tiến trình có một không gian `fd` độc lập đánh số từ `0`. Theo quy ước bất thành văn của toàn hệ sinh thái Unix:

- **`fd = 0`**: Đầu vào chuẩn (**standard input — `stdin`**).
- **`fd = 1`**: Đầu ra chuẩn (**standard output — `stdout`**).
- **`fd = 2`**: Đầu ra lỗi chuẩn (**standard error — `stderr`**).

Shell xv6 chủ động đảm bảo khi khởi động nó luôn có sẵn ba bộ mô tả tệp `0`, `1`, `2` đang mở (`user/sh.c:152`), mặc định đều gắn với thiết bị giao tiếp console.

### Ngữ nghĩa của `read()`, `write()` và con trỏ vị trí tệp (File Offset)

Hai lời gọi I/O nền tảng là:

- `int read(int fd, char *buf, int n)`: Đọc **tối đa** $n$ byte từ đối tượng gắn với `fd` tại vị trí con trỏ tệp hiện tại, chép vào vùng đệm `buf`, tiến con trỏ tệp thêm đúng số byte vừa đọc, và trả về số byte thực sự đọc được. Khi không còn dữ liệu nào nữa, `read()` trả về **`0`** báo hiệu kết thúc tệp (**End-of-File — EOF**); nếu có lỗi nó trả về `-1`. Lưu ý rằng `read()` có thể trả về ít hơn $n$ byte (short read) ngay cả khi chưa gặp lỗi — chẳng hạn khi đọc từ bàn phím hay đường ống chỉ mới có sẵn vài byte.
- `int write(int fd, char *buf, int n)`: Ghi $n$ byte từ `buf` vào `fd` tại vị trí hiện tại, tiến con trỏ tệp thêm số byte đã ghi và trả về số byte thực ghi. Trong xv6, `write()` chỉ trả về ít hơn $n$ byte khi xảy ra lỗi.

Đoạn mã lõi của tiện ích `cat` dưới đây thể hiện triết lý trừu tượng hóa tuyệt đối của `fd`:

```c
char buf[512];
int n;

for(;;){
  n = read(0, buf, sizeof buf);
  if(n == 0)
    break;
  if(n < 0){
    fprintf(2, "read error\n");
    exit(1);
  }
  if(write(1, buf, n) != n){
    fprintf(2, "write error\n");
    exit(1);
  }
}
```

Điểm xuất sắc của đoạn mã trên nằm ở sự **mù ngữ cảnh có chủ ý (obliviousness)**: `cat` hoàn toàn không biết và không cần biết `fd 0` là tệp văn bản, luồng bàn phím console hay đầu ra của một chương trình khác qua pipe; tương tự, nó không biết `fd 1` sẽ đổ ra màn hình, ghi xuống đĩa hay chảy tiếp sang một tiến trình kế tiếp. Nhờ tuân thủ tuyệt đối quy ước `0/1/2`, phần thân của `cat` chỉ vỏn vẹn 15 dòng C nhưng hoạt động trơn tru trong mọi kịch bản chuyển hướng và ghép nối đường ống.

### Quy tắc cấp phát `fd` thấp nhất và cơ chế Chuyển hướng I/O

Lời gọi `close(fd)` giải phóng bộ mô tả tệp `fd`, đưa ô tương ứng trong bảng `p->ofile[]` về trạng thái trống. Một quy tắc bất biến cực kỳ quan trọng của nhân Unix/xv6 (và chuẩn POSIX) là:

> **Quy tắc số nhỏ nhất (Lowest-numbered unused FD)**: Bất kỳ lời gọi nào cấp phát bộ mô tả tệp mới (`open`, `pipe`, `dup`) **luôn luôn chọn số nguyên nhỏ nhất chưa được sử dụng** trong bảng `fd` của tiến trình hiện tại.

Hãy kết hợp quy tắc này với hai đặc tính của `fork` và `exec`:
- `fork()` **sao chép** bảng bộ mô tả tệp của cha sang con (con khởi đầu với đúng những tệp đang mở như cha).
- `exec()` **thay thế toàn bộ bộ nhớ** nhưng **giữ nguyên bảng bộ mô tả tệp**.

Sự kết hợp ba nguyên lý trên tạo ra cơ chế **chuyển hướng I/O (I/O redirection)** cực kỳ thanh lịch trong shell. Khi người dùng gõ `cat < input.txt`, shell thực hiện chuỗi thao tác sau (xem `user/sh.c:83`):

```c
char *argv[2];
argv[0] = "cat";
argv[1] = 0;

if(fork() == 0) {
  close(0);                        // Giải phóng ô 0 (stdin cũ là console)
  open("input.txt", O_RDONLY);     // Chắc chắn cấp phát lại ô nhỏ nhất là fd = 0!
  exec("cat", argv);               // Nạp cat; bảng fd vẫn giữ fd 0 -> input.txt
}
```

Hãy quan sát từng bước:
1. Sau `fork()`, tiến trình con vẫn đang giữ `fd 0, 1, 2` trỏ tới console giống hệt shell cha.
2. Trong con, `close(0)` làm trống chỉ số `0`.
3. Ngay sau đó `open("input.txt", O_RDONLY)` chắc chắn được nhân cấp phát `fd = 0` vì `0` là khe trống nhỏ nhất.
4. `exec("cat", argv)` xóa sạch mã shell trong tiến trình con và nạp mã `cat`, nhưng bảng `fd` được bảo toàn nguyên vẹn. Do đó, khi `cat` gọi `read(0, ...)`, nó tự động đọc từ `input.txt` mà bản thân mã nguồn `cat` không hề chứa một dòng xử lý chuyển hướng nào. Trong khi đó, bảng `fd` của shell cha hoàn toàn không bị xáo trộn.

Tham số thứ hai `flags` của `open()` là tổ hợp mặt nạ bit (bitwise OR) khai báo trong `kernel/fcntl.h:1-5`:
- `O_RDONLY` (`0x000`): Chỉ mở để đọc.
- `O_WRONLY` (`0x001`): Chỉ mở để ghi.
- `O_RDWR` (`0x002`): Mở cho cả đọc và ghi.
- `O_CREATE` (`0x200`): Tạo tệp mới nếu chưa tồn tại.
- `O_TRUNC` (`0x400`): Cắt độ dài tệp về 0 byte nếu tệp đã tồn tại.

Đến đây, lý do Unix **tách rời `fork()` và `exec()`** trở nên hiển nhiên: khoảng giữa `fork()` và `exec()` là "vùng đệm vàng" để shell cài đặt lại `fd` cho tiến trình con. Nếu giả sử ta chỉ có một lời gọi gộp `forkexec()`, thiết kế chuyển hướng I/O sẽ trở nên gượng gạo theo một trong ba cách tồi: (1) shell tự sửa bảng `fd` của chính mình trước khi gọi `forkexec` rồi phải cố khôi phục lại (rất nguy hiểm trong môi trường đa luồng); (2) nhồi nhét một cấu trúc mô tả danh sách hành động chuyển hướng phức tạp vào tham số của `forkexec`; hoặc (3) tệ nhất là bắt mọi chương trình như `cat` tự phân tích cú pháp `<` và `>`.

### Chia sẻ con trỏ tệp (Shared File Offset) và lời gọi `dup()`

Một chi tiết tinh vi bên trong nhân mà lập trình viên hệ thống bắt buộc phải nắm vững: **mặc dù `fork()` sao chép bảng bộ mô tả tệp của tiến trình, cả bảng cha và bảng con đều trỏ về cùng một cấu trúc tệp mở (`struct file`) bên trong nhân — do đó chúng chia sẻ chung con trỏ vị trí tệp (file offset)!**

Xét đoạn mã sau:

```c
if(fork() == 0) {
  write(1, "hello ", 6);
  exit(0);
} else {
  wait(0);
  write(1, "world\n", 6);
}
```

Khi kết thúc, tệp gắn với `fd 1` sẽ chứa chính xác chuỗi `"hello world\n"` chứ không bị `"world\n"` ghi đè lên `"hello "` tại vị trí 0. Vì tiến trình cha chạy `write()` sau khi `wait(0)` kết thúc, con trỏ vị trí tệp của `struct file` dùng chung đã được tiến trình con đẩy lên vị trí `6`, nên cha ghi nối tiếp ngay từ byte thứ `6`. Đây chính là cơ chế nền tảng giúp các chuỗi lệnh nhóm trong shell như `(echo hello; echo world) > output.txt` ghi dữ liệu tuần tự không bị đè lên nhau.

Lời gọi **`dup(int fd)`** tạo ra hiệu ứng chia sẻ hoàn toàn tương tự bên trong cùng một tiến trình: nó cấp phát `fd` nhỏ nhất chưa dùng và gán ô đó trỏ tới **cùng đối tượng `struct file` nền tảng** với `fd` gốc (đồng thời tăng bộ đếm tham chiếu `f->ref`). Do đó:

```c
int fd = dup(1);
write(1, "hello ", 6);
write(fd, "world\n", 6);  // Ghi nối tiếp thành "hello world\n"
```

Nguyên tắc tổng quát về chia sẻ offset:
- **Hai `fd` chia sẻ chung một offset** nếu và chỉ nếu chúng bắt nguồn từ cùng một lần `open()` gốc và được nhân bản qua một chuỗi các lời gọi `fork()` và/hoặc `dup()`.
- **Hai `fd` KHÔNG chia sẻ offset** nếu chúng được sinh ra từ hai lời gọi `open()` độc lập, ngay cả khi hai lần `open()` đó cùng mở đúng một tệp trên đĩa (khi đó nhân tạo ra hai cấu trúc `struct file` riêng biệt với hai trường `off` độc lập, dù cùng trỏ tới một `struct inode`).

Ứng dụng thực tế kinh điển của `dup()` là lệnh chuyển hướng gộp cả `stdout` và `stderr` vào chung một tệp:

```text
ls existing-file non-existing-file > tmp1 2>&1
```

Cú pháp `2>&1` yêu cầu shell đóng `fd 2` rồi gọi `dup(1)` để `fd 2` trỏ cùng vào tệp `tmp1` giống `fd 1` (chia sẻ chung offset nên cả danh sách tệp lẫn thông báo lỗi ghi xen kẽ mà không đè lên nhau). Shell xv6 tối giản chưa cài sẵn cú pháp `2>&1`, nhưng với `close(2); dup(1);` ta hoàn toàn có thể bổ sung tính năng này chỉ trong vài dòng mã.

:::concept Giải phẫu Kiến trúc 3 tầng quản lý Tệp Mở trong Nhân Unix/xv6
Để hiểu tuyệt đối chính xác tại sao `fork()`/`dup()` chia sẻ file offset trong khi hai lần `open()` cùng một tệp lại có offset độc lập, cần hình dung cấu trúc dữ liệu **ba tầng con trỏ (three-level indirection)** trong nhân:

```text
Tiến trình Cha (p1)            Bảng Open File toàn cục         Bảng Inode toàn cục
p1->ofile[]                    (ftable.file[])                 (itable.inode[])
+-----+                        +-----------------------+       +--------------------+
| 0   | --> console            | struct file #A        |       | struct inode #42   |
| 1   | ---------------------> |  type = FD_INODE      | ----> |  dev=1, inum=42    |
| 2   | --> console            |  ref = 3 (cha+con+dup)|       |  type=T_FILE       |
| 3   | --------(dup)--------> |  off = 6   <-- CHUNG! |       |  nlink=2 (a, b)    |
+-----+                 ^      |  readable, writable   |       |  size=12           |
                        |      +-----------------------+       |  addrs[13] (disk)  |
Tiến trình Con (p2)     |                                      +--------------------+
p2->ofile[]             |      +-----------------------+                 ^
+-----+                 |      | struct file #B        |                 |
| 1   | ----------------+      |  (từ lần open() khác) | ----------------+
| 4   | ---------------------> |  ref = 1, off = 0     |
+-----+                        +-----------------------+
```

1. **Tầng 1 — Bảng bộ mô tả tệp theo tiến trình (`p->ofile[NOFILE]`)**: Thuộc sở hữu riêng của từng tiến trình (`struct proc`). Ánh xạ số nguyên nhỏ `fd` sang con trỏ `struct file *`. Khi `fork()`, nhân duyệt mảng này, sao chép con trỏ và gọi `filedup()` tăng `f->ref++`. Khi `close(fd)`, nhân xóa con trỏ tại `p->ofile[fd]` và giảm `f->ref--`.
2. **Tầng 2 — Bảng tệp mở toàn hệ thống (`struct file`)**: Lưu trạng thái của một **phiên mở tệp**: quyền đọc/ghi (`readable`, `writable`), **vị trí con trỏ đọc/ghi (`off`)**, bộ đếm tham chiếu (`ref`), và con trỏ tới đối tượng nền (`ip` nếu là inode/device, hoặc `pipe` nếu là đường ống). Chính vì `off` nằm ở Tầng 2 nên mọi `fd` sinh từ `fork`/`dup` đều nhìn thấy cùng một `off`, còn hai lần `open()` tạo ra hai `struct file` khác nhau (#A và #B) nên có `off` hoàn toàn độc lập.
3. **Tầng 3 — Bảng Inode hoạt động trong bộ nhớ (`struct inode`)**: Đại diện cho bản thân tệp vật lý trên đĩa (kèm khóa đồng bộ, kích thước tệp, danh sách khối dữ liệu). Cả `file #A` và `file #B` đều hội tụ về duy nhất một `inode #42` trong RAM, đảm bảo tính nhất quán nội dung và kích thước tệp khi nhiều tiến trình đồng thời đọc/ghi cùng một tệp.
:::

---

## 1.4. Đường ống (Pipes) và Cây Tiến trình Pipeline trong `sh.c`

**Đường ống (pipe)** là một bộ đệm vòng kích thước nhỏ nằm trong bộ nhớ nhân (`PIPESIZE = 512` byte trong xv6), được phơi bày cho các tiến trình người dùng dưới dạng một **cặp bộ mô tả tệp**: một đầu chỉ để đọc (`p[0]`) và một đầu chỉ để ghi (`p[1]`). Dữ liệu ghi vào đầu `p[1]` chảy theo nguyên tắc vào-trước-ra-trước (FIFO) vào bộ đệm nhân và có thể được đọc ra từ đầu `p[0]`. Pipes là cơ chế giao tiếp liên tiến trình (IPC) đặc trưng nhất của Unix.

### Giải phẫu đoạn mã tạo Pipe và bẫy treo vô hạn (EOF Deadlock)

Đoạn mã dưới đây minh họa cách tạo đường ống, nhân bản tiến trình, nối đầu đọc của đường ống vào `stdin` (`fd 0`) của chương trình `wc` rồi bơm dữ liệu `"hello world\n"` từ tiến trình cha:

```c
int p[2];
char *argv[2];
argv[0] = "wc";
argv[1] = 0;

pipe(p);
if(fork() == 0) {
  close(0);
  dup(p[0]);
  close(p[0]);
  close(p[1]);     // BẮT BUỘC: Đóng đầu ghi thừa trong tiến trình con!
  exec("/bin/wc", argv);
} else {
  close(p[0]);     // Đóng đầu đọc thừa trong tiến trình cha
  write(p[1], "hello world\n", 12);
  close(p[1]);     // Đóng đầu ghi cuối cùng -> kích hoạt EOF cho wc
}
```

Hãy theo dõi sát sao vòng đời của từng bộ mô tả tệp qua từng dòng mã:

1. **`pipe(p)`**: Nhân tạo một cấu trúc `struct pipe` cùng hai `struct file` (một đọc, một ghi) và gán vào `p[0]` (ví dụ `fd 3`) và `p[1]` (ví dụ `fd 4`).
2. **`fork()`**: Bảng `fd` được nhân bản sang con. Lúc này **có tới 2 `fd` trỏ tới đầu đọc** (ở cha và con) và **2 `fd` trỏ tới đầu ghi** (ở cha và con).
3. **Trong tiến trình con**:
   - `close(0)` giải phóng `stdin`.
   - `dup(p[0])` cấp phát khe nhỏ nhất là `0`, khiến `fd 0` trỏ tới đầu đọc của pipe.
   - `close(p[0])` đóng bản sao `p[0]` dư thừa (nhưng `fd 0` vẫn giữ kết nối đầu đọc).
   - `close(p[1])` **cực kỳ quan trọng**: đóng đầu ghi của pipe trong tiến trình con.
   - `exec("/bin/wc", argv)` chạy `wc`, chương trình này đọc từ `fd 0` tức là đọc từ pipe.
4. **Trong tiến trình cha**:
   - `close(p[0])` đóng đầu đọc không cần thiết.
   - `write(p[1], "hello world\n", 12)` đẩy 12 byte vào bộ đệm pipe trong nhân.
   - `close(p[1])` đóng đầu ghi duy nhất còn sót lại trong toàn hệ thống.

Tại sao dòng `close(p[1])` trong tiến trình con lại có tính sống còn? Hãy xem ngữ nghĩa chặn (blocking semantics) của `read()` trên pipe:

> Khi bộ đệm pipe đang rỗng, lời gọi `read()` sẽ **ngủ (block)** chờ một trong hai điều kiện xảy ra: (1) có tiến trình nào đó ghi thêm dữ liệu mới vào pipe, HOẶC (2) **tất cả các bộ mô tả tệp tham chiếu tới đầu ghi của pipe trên toàn hệ thống đều đã bị đóng** — khi đó `read()` lập tức trả về `0` (EOF).

Nếu tiến trình con quên gọi `close(p[1])` trước khi `exec("/bin/wc", argv)`, thì `wc` sẽ thừa kế chính `fd` đầu ghi `p[1]` trong bảng tệp của mình! Sau khi tiến trình cha ghi xong `"hello world\n"` và đóng `p[1]` của cha, số tham chiếu đến đầu ghi pipe vẫn bằng `1` (do chính `wc` đang giữ!). Khi `wc` đọc hết 12 byte và gọi `read(0, ...)` lần tiếp theo để chờ EOF, nhân thấy vẫn còn một tiến trình nắm giữ đầu ghi nên bắt `wc` ngủ mãi mãi — một vụ **tự khóa chết (self-deadlock)** kinh điển!

Tương tự ở chiều ngược lại: tiến trình cha cũng nên gọi `close(p[0])`. Nếu `wc` đột ngột chết trước khi đọc hết dữ liệu và cha vẫn đang giữ `p[0]` mở, nhân sẽ lầm tưởng vẫn còn người đọc và cho cha ghi đầy bộ đệm 512 byte rồi treo vĩnh viễn ở `write()`, thay vì báo lỗi broken pipe ngay lập tức.

### Cây tiến trình Pipeline trong `user/sh.c`

Shell xv6 cài đặt chuỗi đường ống kiểu `grep fork sh.c | wc -l` bằng kỹ thuật đệ quy thanh lịch trong `runcmd()` (`user/sh.c:101`). Khi gặp nút cây cú pháp dạng `PIPE` (gồm lệnh con bên trái `pcmd->left` và lệnh con bên phải `pcmd->right`):

1. Tiến trình điều phối pipeline gọi `pipe(p)`.
2. Gọi `fork()` lần 1 cho **nhánh trái**: đóng `fd 1` (`stdout`), `dup(p[1])`, đóng `p[0]` và `p[1]`, rồi gọi đệ quy `runcmd(pcmd->left)`.
3. Gọi `fork()` lần 2 cho **nhánh phải**: đóng `fd 0` (`stdin`), `dup(p[0])`, đóng `p[0]` và `p[1]`, rồi gọi đệ quy `runcmd(pcmd->right)`.
4. Chính tiến trình điều phối **đóng cả `p[0]` và `p[1]`** (nếu không đóng `p[1]`, nhánh phải cũng sẽ treo chờ EOF mãi mãi!), sau đó gọi `wait(0)` hai lần để đợi cả hai nhánh hoàn thành.

Với pipeline nhiều tầng như `a | b | c`, trình phân tích cú pháp ghép phải tạo thành cấu trúc `a | (b | c)`, sinh ra một **cây tiến trình (process tree)**:

```text
                 [Shell chính (main)]
                          | (wait)
                          v
                 [Tiến trình PIPE #1]  <-- nút trung gian: đóng p1, chờ 2 con
                    /            \
         (stdout->p1[1])      (stdin<-p1[0])
                  /                \
        [Lệnh a (lá)]        [Tiến trình PIPE #2]  <-- nút trung gian: đóng p2, chờ 2 con
                                /            \
                     (stdout->p2[1])      (stdin<-p2[0])
                              /                \
                    [Lệnh b (lá)]        [Lệnh c (lá)]
```

Trong cây này, các **nút lá** thực sự gọi `exec` để chạy các lệnh `a`, `b`, `c`, còn các **nút trong (interior nodes)** là các bản sao shell trung gian đóng vai trò nối dây đường ống và `wait` cho tới khi hai nhánh con hoàn tất.

### Ba ưu thế vượt trội của Pipes so với Tệp tạm (Temporary Files)

Thoạt nhìn, đường ống `echo hello world | wc` có thể mô phỏng bằng tệp tạm:

```text
echo hello world > /tmp/xyz; wc < /tmp/xyz
```

Tuy nhiên, pipes đánh bại giải pháp tệp tạm ở **ba phương diện kiến trúc cốt lõi**:

1. **Tự động dọn dẹp tài nguyên**: Pipe hoàn toàn nằm trong RAM nhân và tự hủy ngay khi mọi `fd` gắn với nó đóng lại (kể cả khi chương trình sập giữa chừng). Cách dùng tệp tạm buộc shell phải lo thu dọn `/tmp/xyz` và dễ để lại rác trên đĩa khi tiến trình bị ngắt đột ngột.
2. **Truyền tải luồng dữ liệu dài vô hạn**: Pipe chỉ cần một bộ đệm vòng vài kilobyte trong RAM nhưng có thể bơm luồng dữ liệu lớn hàng trăm gigabyte hay thậm chí luồng vô hạn (như truyền video trực tiếp, nén luồng sao lưu `tar | gzip | ssh`), bởi cơ chế điều khiển luồng tự động (backpressure): khi bộ đệm đầy, bên ghi tự ngủ; khi bên đọc rút bớt dữ liệu, bên ghi thức dậy bơm tiếp. Ngược lại, cách tệp tạm đòi hỏi đĩa cứng phải có đủ dung lượng trống chứa trọn toàn bộ dữ liệu trung gian.
3. **Thực thi song song theo kiểu đường ống (Pipeline Parallelism)**: Với pipes, các giai đoạn `a`, `b`, `c` chạy **đồng thời trên nhiều lõi CPU** — ngay khi `a` xuất ra những byte đầu tiên, `b` đã có thể xử lý ngay lập tức. Với tệp tạm kết nối bằng dấu `;`, tiến trình thứ nhất bắt buộc phải chạy xong hoàn toàn 100% thì tiến trình thứ hai mới được phép khởi chạy.

---

## 1.5. Hệ thống Tệp (File System), Thiết bị, Inode và Liên kết (Links)

Hệ thống tệp xv6 cung cấp hai thực thể cấu trúc cơ bản:
- **Tệp dữ liệu (data files)**: Mảng byte không có cấu trúc diễn giải sẵn (uninterpreted byte arrays) — nhân không áp đặt định dạng bản ghi hay dòng; mọi diễn giải đều do ứng dụng quyết định.
- **Thư mục (directories)**: Chứa danh sách các tham chiếu có tên trỏ tới tệp dữ liệu hoặc thư mục con khác.

Các thư mục tổ chức thành một **cây phân cấp** bắt đầu từ thư mục đặc biệt gọi là **gốc (root)** ký hiệu là `/`. Một đường dẫn tuyệt đối như `/a/b/c` trỏ tới mục tên `c` bên trong thư mục `b` nằm trong thư mục `a` của gốc `/`. Mọi đường dẫn **không** bắt đầu bằng `/` được phân giải tương đối theo **thư mục làm việc hiện hành (current working directory — `p->cwd`)** của tiến trình gọi, vốn có thể thay đổi bằng lời gọi `chdir()`.

Hai đoạn mã dưới đây cùng mở một tệp duy nhất (giả sử các thư mục đã tồn tại), nhưng có tác dụng phụ khác nhau lên trạng thái tiến trình:

```c
// Đoạn 1: Thay đổi thư mục làm việc hiện hành của tiến trình sang /a/b
chdir("/a");
chdir("b");
open("c", O_RDONLY);

// Đoạn 2: Không tham chiếu và không làm thay đổi thư mục làm việc hiện hành
open("/a/b/c", O_RDONLY);
```

### Khởi tạo Thư mục, Tệp Dữ liệu và Tệp Thiết bị (`mknod`)

xv6 cung cấp ba lời gọi để tạo ba loại đối tượng khác nhau trong không gian tên hệ thống tệp:

```c
mkdir("/dir");                              // Tạo thư mục mới
int fd = open("/dir/file", O_CREATE|O_WRONLY); // Tạo tệp dữ liệu mới
close(fd);
mknod("/console", 1, 1);                    // Tạo tệp thiết bị (major=1, minor=1)
```

Lời gọi `mknod(path, major, minor)` tạo một **tệp thiết bị đặc biệt (device file)**. Gắn liền với tệp thiết bị là cặp số nguyên **major** (xác định loại trình điều khiển thiết bị trong bảng `devsw[]`, ví dụ `CONSOLE = 1`) và **minor** (phân biệt thực thể cụ thể do trình điều khiển đó quản lý, ví dụ cổng serial 0 hay 1). Khi một tiến trình mở `/console` và gọi `read()`/`write()`, nhân nhận diện loại `T_DEVICE` từ inode và **chuyển hướng trực tiếp** yêu cầu I/O sang hàm trình điều khiển (`consoleread`/`consolewrite`) thay vì đọc ghi khối dữ liệu trên hệ thống tệp đĩa.

### Tách biệt Tên tệp (Link) khỏi Bản thân Tệp (Inode)

Một trong những thiết kế thanh thoát nhất của hệ thống tệp Unix là **tên tệp hoàn toàn tách biệt với bản thân dữ liệu tệp**:

- **Inode (index node)**: Là bản thể thực sự của tệp, lưu giữ toàn bộ siêu dữ liệu (metadata): loại tệp (`T_DIR`, `T_FILE`, `T_DEVICE`), kích thước theo byte, địa chỉ các khối dữ liệu trên đĩa, và **số lượng liên kết cứng (`nlink`)** đang trỏ tới nó. Mỗi inode trên một phân vùng đĩa được định danh duy nhất bởi **số hiệu inode (`ino`)**.
- **Liên kết (hard link)**: Chỉ là một mục lục (directory entry — `struct dirent`) nằm trong một thư mục, ghép cặp một chuỗi tên tệp với số hiệu `ino` của một inode. Một inode duy nhất có thể có **nhiều tên khác nhau** nằm ở cùng một thư mục hoặc rải rác ở nhiều thư mục khác nhau!

Lời gọi `fstat(int fd, struct stat *st)` trích xuất siêu dữ liệu từ inode mà `fd` đang trỏ tới và điền vào cấu trúc khai báo tại `kernel/stat.h`:

```c
#define T_DIR     1   // Thư mục (Directory)
#define T_FILE    2   // Tệp dữ liệu thường (File)
#define T_DEVICE  3   // Tệp thiết bị đặc biệt (Device)

struct stat {
  int dev;     // Thiết bị đĩa chứa hệ thống tệp
  uint ino;    // Số hiệu định danh duy nhất của Inode
  short type;  // Loại tệp (T_DIR, T_FILE, T_DEVICE)
  short nlink; // Số lượng liên kết cứng (tên) đang trỏ tới tệp
  uint64 size; // Kích thước tệp tính bằng byte
};
```

### Ngữ nghĩa của `link()` và `unlink()` — Tệp tạm ẩn danh an toàn

Lời gọi `link("a", "b")` tạo thêm tên `b` trỏ tới đúng inode của `a`:

```c
open("a", O_CREATE|O_WRONLY);
link("a", "b");
```

Sau hai lệnh này, đọc hay ghi qua `"a"` hay `"b"` đều tác động lên cùng một inode và cùng các khối dữ liệu đĩa. Nếu dùng `fstat()` kiểm tra cả `"a"` và `"b"`, cả hai đều trả về **cùng một `ino`** và trường **`nlink == 2`**.

Ngược lại, `unlink("a")` **không xóa thẳng dữ liệu trên đĩa** mà chỉ gỡ bỏ mục tên `"a"` khỏi thư mục và giảm `nlink` đi 1. Nhân chỉ thực sự giải phóng inode và các khối dữ liệu trên đĩa khi **đồng thời thỏa mãn hai điều kiện**:

1. Bộ đếm liên kết cứng trên đĩa về không: `nlink == 0`.
2. Bộ đếm tham chiếu trong bộ nhớ về không (không còn bất kỳ bộ mô tả tệp `fd` nào trên toàn hệ thống đang mở inode đó).

Vì vậy, nếu tiếp tục gọi `unlink("a")` ở ví dụ trên, dữ liệu tệp vẫn sống nguyên vẹn và truy cập được qua tên `"b"` (`nlink` giảm từ 2 xuống 1). Quan trọng hơn, quy tắc thu hồi hai điều kiện này tạo nên một **khuôn mẫu lập trình (idiom) cực kỳ an toàn cho tệp tạm thời**:

```c
int fd = open("/tmp/xyz", O_CREATE|O_RDWR);
unlink("/tmp/xyz");
// Từ lúc này, không tiến trình nào khác thấy /tmp/xyz trong thư mục,
// nhưng tiến trình hiện tại vẫn đọc/ghi bình thường qua fd!
// Khi tiến trình gọi close(fd) hoặc bị crash/exit(), nhân TỰ ĐỘNG thu hồi toàn bộ đĩa!
```

Ngay cả khi tiến trình gặp lỗi phân đoạn (crash) hay bị giết bằng `kill()` mà không kịp chạy mã dọn dẹp, nhân đóng mọi `fd` của tiến trình đã chết, thấy `nlink == 0` và số `fd == 0`, lập tức giải phóng toàn bộ không gian đĩa không để lại tệp rác.

### Tại sao `mkdir`, `ln`, `rm` là chương trình ngoài, còn `cd` BẮT BUỘC tích hợp trong Shell?

Trên Unix, các lệnh thao tác tệp như `mkdir`, `ln`, `rm`, `ls`, `cat` đều là các chương trình người dùng thông thường nằm trong hệ thống tệp, hoàn toàn tách khỏi shell (khác với nhiều hệ điều hành tiền nhiệm nhúng cứng mọi lệnh vào shell và nhúng luôn shell vào nhân). Điều này cho phép bất kỳ lập trình viên nào mở rộng bộ công cụ dòng lệnh bằng cách biên dịch thêm một tệp thực thi mới.

Tuy nhiên, có một ngoại lệ nổi tiếng: lệnh **`cd` (change directory) bắt buộc phải được cài đặt trực tiếp bên trong mã nguồn của shell (`user/sh.c:161`)** như một lệnh nội tại (built-in command). Lý do nằm trực tiếp ở tính cô lập tiến trình của `fork()`:

- Nếu `cd` là một chương trình ngoài, khi người dùng gõ `cd /dir`, shell sẽ phải gọi `fork()` sinh ra tiến trình con, tiến trình con gọi `exec("cd", ...)` rồi gọi `chdir("/dir")`.
- Lời gọi `chdir()` chỉ thay đổi trường `p->cwd` của **tiến trình con**. Ngay khi tiến trình con `exit()`, nó biến mất — còn **thư mục làm việc hiện hành của shell cha hoàn toàn không hề thay đổi!**
- Do đó, shell `user/sh.c` phải kiểm tra chuỗi đầu vào ngay trước vòng `fork()`: nếu bắt đầu bằng `"cd "`, chính tiến trình shell cha trực tiếp gọi `chdir()` cho bản thân mình.

:::concept Tại sao Tách biệt `fork()` + `exec()` và Quy ước FD lại tạo nên Văn hóa "Công cụ Phần mềm" Unix?
Sự kết hợp giữa năm nguyên lý nhỏ trong Chương 1 — (1) không gian bộ mô tả tệp bắt đầu từ `0/1/2`, (2) quy tắc cấp phát `fd` nhỏ nhất chưa dùng, (3) `fork()` chia sẻ `struct file` nhưng tách biệt bảng `fd`, (4) `exec()` giữ nguyên bảng `fd`, và (5) bộ đệm `pipe` tự đồng bộ EOF/backpressure — tạo ra một hệ đại số tiến trình cực kỳ chặt chẽ:

- **Không có mã đặc biệt trong ứng dụng**: `cat`, `wc`, `grep`, `sort` chỉ cần biết đọc `fd 0` và ghi `fd 1`. Độ phức tạp tổ hợp giảm từ $O(N \times M)$ (mỗi chương trình phải hỗ trợ mọi nguồn I/O) xuống $O(N + M)$.
- **Shell đóng vai trò "bảng nối dây" (patchbay)**: Nhờ khoảng trống giữa `fork()` và `exec()`, shell thực hiện toàn bộ việc nối dây (`close` + `open`/`dup`) trong không gian riêng của tiến trình con mà không chạm tới trạng thái tiến trình cha và không cần phần nhân hiểu bất kỳ cú pháp shell nào (`<`, `>`, `|`, `2>&1`).
- **Tính chịu lỗi lan truyền tự nhiên**: Nếu một mắt xích giữa đường ống bị sập và thoát, nhân tự động đóng mọi `fd` của nó; mắt xích đứng sau lập tức nhận được EOF sạch sẽ khi đọc hết dữ liệu còn lại trong pipe, còn mắt xích đứng trước nhận lỗi ghi khi không còn đầu đọc — toàn bộ pipeline tự tháo gỡ gọn gàng không treo hệ thống.
:::

---

## 1.6. Đối chiếu Thế giới Thực (Real World) & Tiến hóa Giao diện OS

Sự kết hợp giữa bộ mô tả tệp chuẩn, đường ống và cú pháp shell của Unix đã châm ngòi cho văn hóa **"công cụ phần mềm" (software tools)** — viết những chương trình nhỏ làm thật tốt một việc rồi ghép nối chúng thành giải pháp phức tạp — đồng thời biến shell thành "ngôn ngữ kịch bản" (scripting language) đầu tiên trong lịch sử tin học.

Giao diện lời gọi hệ thống Unix sau này được chuẩn hóa qua bộ tiêu chuẩn **POSIX (Portable Operating System Interface)**. Cần lưu ý rằng **xv6 không tuân thủ đầy đủ POSIX**: nó lược bỏ nhiều lời gọi cơ bản (như `lseek`, `fcntl`, `ioctl`, `signal`, `mmap`, socket mạng) và đơn giản hóa chữ ký của một số lời gọi sẵn có (như `exec` hay `wait`) để đặt ưu tiên tuyệt đối cho tính rõ ràng sư phạm. Các nhân sản xuất hiện đại (Linux có hơn 450 lời gọi hệ thống) bổ sung mạng lưới dịch vụ khổng lồ: ngăn xếp mạng TCP/IP, hệ thống cửa sổ, luồng người dùng, hàng nghìn trình điều khiển phần cứng và mở rộng vượt xa POSIX.

Cũng đáng nhìn lại các mô hình giao diện hệ điều hành khác trong lịch sử:
- **Plan 9** (do chính nhóm tác giả Unix tại Bell Labs phát triển sau này): Đẩy triết lý *"mọi tài nguyên đều là tệp"* đi xa hơn nữa — biến cả kết nối mạng TCP, đồ họa cửa sổ, tiến trình và hệ thống phân tán thành các tệp truy cập qua `open/read/write` (Linux kế thừa một phần ý tưởng này qua `/proc` và `/sys`).
- **Multics** (tiền thân trực tiếp của Unix): Ánh xạ trực tiếp toàn bộ lưu trữ tệp vào không gian địa chỉ bộ nhớ (single-level store), khiến mọi tệp trông giống như mảng trong RAM. Chính sự đồ sộ và phức tạp của Multics đã thúc đẩy Ken Thompson và Dennis Ritchie thiết kế giao diện tệp/FD gọn gàng hơn nhiều cho Unix.
- **Quyền người dùng**: xv6 không có khái niệm phân quyền người dùng (UID/GID) hay bảo vệ người dùng này khỏi người dùng khác — theo thuật ngữ Unix, mọi tiến trình trong xv6 đều chạy với đặc quyền `root`.

:::modern2026 Từ `fork/exec` và `read/write` năm 1974 đến `posix_spawn`, `clone3`, `io_uring` và Container Linux năm 2026 | status=evolved
Giao diện Unix trong Chương 1 xv6 vẫn là xương sống của Linux, BSD và macOS năm 2026, nhưng áp lực từ máy chủ trăm lõi, bộ nhớ terabyte, SSD NVMe triệu IOPS và điện toán đám mây đa người thuê (multi-tenant cloud) đã thúc đẩy bốn bước tiến hóa lớn vượt qua mô hình cổ điển:

1. **Giới hạn của `fork()` trong ứng dụng đa luồng quy mô lớn → `posix_spawn()` & `clone3()`**:
   - Như công trình nổi tiếng *A fork() in the road* (Microsoft Research, HotOS 2019) chỉ ra, `fork()` bộc lộ nhiều vấn đề nghiêm trọng trên phần cứng hiện đại: (a) với tiến trình dùng hàng chục GB RAM, chỉ riêng việc nhân bản bảng trang (page tables) ngay cả khi dùng Copy-on-Write đã tốn hàng chục mili-giây và gây bão lỗi trang + TLB shootdown trên CPU nhiều lõi; (b) trong ứng dụng đa luồng (multithreaded), `fork()` chỉ nhân bản **duy nhất luồng đang gọi**, còn mọi luồng khác biến mất đột ngột — nếu một luồng khác đang giữ khóa `mutex` bên trong `malloc`, tiến trình con sẽ bị deadlock tức thì nếu gọi bất kỳ hàm không thuộc danh sách *async-signal-safe* nào trước `exec()`.
   - Năm 2026, chuẩn thư viện C hiện đại (`glibc`, `musl`, macOS `libSystem`), Go, Rust và Python (`subprocess`) đều ưu tiên **`posix_spawn()`** (trên Linux cài đặt bên dưới bằng **`vfork()`/`clone(CLONE_VM | CLONE_VFORK)`** hoặc lời gọi hệ thống mới **`clone3()`** có từ Linux 5.3). `clone3()` nhận cấu trúc `struct clone_args` mở rộng được, cho phép tinh chỉnh chính xác tài nguyên nào chia sẻ hay cô lập (bộ nhớ, bảng tệp, namespace, cgroup đích `cgroup` đặt nguyên tử ngay lúc sinh tiến trình) mà không phải nhân bản thừa toàn bộ không gian địa chỉ.

2. **Vượt qua chi phí chuyển ngữ cảnh của `read()`/`write()` đồng bộ → `io_uring`**:
   - Mô hình I/O đồng bộ trong xv6 buộc tiến trình chịu hai lần chuyển chế độ đặc quyền User ↔ Kernel cho **mỗi** lệnh đọc/ghi nhỏ. Với ổ NVMe Gen5 đạt hàng triệu IOPS và card mạng 400 Gbps, chi phí `ecall`/`syscall` (đặc biệt sau khi bật các biện pháp chống Spectre/Meltdown) trở thành nút thắt lớn hơn cả bản thân phần cứng I/O.
   - Ra mắt từ Linux 5.1 và trở thành chuẩn mực I/O hiệu năng cao vào năm 2026, **`io_uring`** sử dụng **hai hàng đợi vòng chia sẻ trực tiếp trong bộ nhớ (Submission Queue — SQ và Completion Queue — CQ)** giữa user space và kernel space. Ứng dụng đẩy hàng trăm yêu cầu đọc/ghi/mở tệp/socket vào SQ rồi chỉ cần **một** lời gọi `io_uring_enter()` (thậm chí **0 lời gọi hệ thống** ở chế độ `SQPOLL` khi luồng nhân tự dò hàng đợi), đồng thời hỗ trợ **registered buffers** và **fixed files** loại bỏ hoàn toàn chi phí tra bảng `fd` và tăng giảm đếm tham chiếu lặp lại.

3. **Mở rộng tính cô lập tiến trình vượt xa PID/Bộ nhớ → Linux Namespaces & cgroups v2**:
   - Tiến trình xv6 chỉ cô lập bộ nhớ ảo và bảng `fd`, còn mọi tiến trình vẫn chia sẻ chung cây thư mục `/`, bảng PID và toàn bộ tài nguyên CPU/RAM/đĩa (nên một tiến trình có thể dễ dàng gây cạn kiệt tài nguyên — DoS — cả máy).
   - Hệ sinh thái container hiện đại (Docker, containerd, Kubernetes, Firecracker) xây dựng mô hình hộp cát (sandbox) trực tiếp bằng cách nâng cấp tiến trình Linux với hai trụ cột nhân:
     - **Namespaces** (`pid`, `mnt`, `net`, `uts`, `ipc`, `user`, `cgroup`, `time`): Ảo hóa *những gì tiến trình nhìn thấy* — mỗi container có cây thư mục gốc riêng, không gian PID riêng (bắt đầu lại từ PID 1), card mạng và địa chỉ IP riêng.
     - **cgroups v2 (Control Groups)**: Giới hạn và định lượng *những gì tiến trình được phép tiêu thụ* — trần CPU, hạn mức RAM/swap, băng thông I/O đĩa, số lượng tiến trình tối đa (`pids.max`) để ngăn chặn bài toán "hàng xóm ồn ào" (noisy neighbor).

4. **File Descriptor tiến hóa thành tay cầm đa năng (`pidfd`, `memfd`, `eventfd`, `epoll`)**:
   - Triết lý "bộ mô tả tệp" của Unix vẫn sống cực khỏe năm 2026 nhưng đã tiến hóa để khắc phục các lỗi tranh chấp cổ điển. Ví dụ, PID dạng số nguyên có thể bị nhân tái sử dụng sau khi tiến trình chết (gây lỗi gửi `kill(pid)` nhầm sang tiến trình mới); Linux khắc phục bằng **`pidfd_open()`** và cờ `CLONE_PIDFD` trong `clone3()` — biến chính định danh tiến trình thành một `fd` bất biến có thể chờ đợi thống nhất qua `poll`/`epoll`/`io_uring` cùng lúc với socket và pipe!
:::

---

## 1.7. Bài tập Thực hành Chương 1 (Phân tích Kỹ thuật)

Cuối Chương 1, sách xv6 đặt ra bài tập kinh điển:

> **Bài tập 1.1 (Ping-Pong qua cặp Pipe)**: Viết chương trình sử dụng lời gọi hệ thống Unix để "đánh bóng bàn" (ping-pong) một byte dữ liệu qua lại giữa hai tiến trình thông qua một cặp đường ống (một pipe cho mỗi chiều). Đo hiệu năng chương trình theo số lượt trao đổi mỗi giây (exchanges per second).

**Phân tích thiết kế và lưu ý kỹ thuật**:
- **Cần hai pipe riêng biệt** (`p2c[2]` chiều cha → con, và `c2p[2]` chiều con → cha): Nếu cố dùng chung một pipe duy nhất cho cả hai chiều, tiến trình cha sau khi ghi 1 byte vào `p[1]` mà lập tức gọi `read(p[0], ...)` có thể **tự đọc lại đúng byte mình vừa ghi** trước khi tiến trình con kịp chạy!
- **Đóng đầy đủ các đầu thừa**: Cha đóng `p2c[0]` và `c2p[1]`; con đóng `p2c[1]` và `c2p[0]`.
- **Ý nghĩa đo đạc**: Mỗi vòng ping-pong 1 byte (cha ghi → con đọc → con ghi → cha đọc) thực thi ít nhất **4 lời gọi hệ thống** (`write`/`read`) và **2 lần chuyển ngữ cảnh (context switch)** giữa hai không gian địa chỉ khác nhau (kèm xả TLB trên xv6). Do đó, thông số *exchanges/second* là phép đo chuẩn trực tiếp chi phí đường dẫn trap + chuyển mạch bảng trang + khóa spinlock bộ đệm pipe trong nhân!

```c
// Phác thảo khung cài đặt Ping-Pong trên xv6 (user/pingpong.c)
#include "kernel/types.h"
#include "user/user.h"

int main(void) {
  int p2c[2], c2p[2];
  char buf = 'X';
  pipe(p2c);
  pipe(c2p);

  if(fork() == 0) {
    // Tiến trình con: đọc từ p2c[0], phản hồi vào c2p[1]
    close(p2c[1]);
    close(c2p[0]);
    for(int i = 0; i < 10000; i++) {
      if(read(p2c[0], &buf, 1) != 1) break;
      if(write(c2p[1], &buf, 1) != 1) break;
    }
    close(p2c[0]);
    close(c2p[1]);
    exit(0);
  } else {
    // Tiến trình cha: gửi vào p2c[1], đọc phản hồi từ c2p[0]
    close(p2c[0]);
    close(c2p[1]);
    int t0 = uptime(); // Đo theo đơn vị clock tick của xv6
    for(int i = 0; i < 10000; i++) {
      write(p2c[1], &buf, 1);
      read(c2p[0], &buf, 1);
    }
    int t1 = uptime();
    close(p2c[1]);
    close(c2p[0]);
    wait(0);
    printf("10000 exchanges in %d ticks\n", t1 - t0);
    exit(0);
  }
}
```
