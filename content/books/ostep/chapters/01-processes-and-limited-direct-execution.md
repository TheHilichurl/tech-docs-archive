# Chương 1: Trừu tượng Tiến trình, Process API & Cơ chế Thực thi Trực tiếp Có Giới hạn (LDE)

Khi một chương trình máy tính thực thi trên phần cứng trần trụi, công việc của nó về mặt nguyên lý cực kỳ đơn giản: bộ xử lý lặp đi lặp lại chu kỳ **nạp–giải mã–thực thi (fetch–decode–execute)** hàng tỷ lần mỗi giây theo mô hình Von Neumann. CPU nạp một lệnh máy từ bộ nhớ, giải mã xem đó là phép toán gì (cộng hai thanh ghi, đọc/ghi bộ nhớ, kiểm tra điều kiện rẽ nhánh, hay nhảy tới một thủ tục con), thực thi lệnh đó, rồi chuyển sang lệnh kế tiếp cho đến khi chương trình chấm dứt. Dù các vi kiến trúc hiện đại thực hiện vô số kỹ thuật phức tạp ở tầng dưới như thực thi siêu vô hướng (superscalar) hay thực thi ngoài thứ tự (out-of-order execution), mô hình trừu tượng mà mọi chương trình ứng dụng tin tưởng vẫn là một luồng lệnh tuần tự, ngăn nắp.

Thế nhưng giữa mô hình phần cứng đơn giản ấy và trải nghiệm sử dụng máy tính hằng ngày tồn tại một lớp phần mềm đồ sộ, chịu trách nhiệm biến một vài lõi CPU, một dải RAM hữu hạn và các ổ đĩa vật lý khô khan thành một môi trường thuận tiện, an toàn và có thể chạy hàng trăm ứng dụng cùng lúc. Lớp phần mềm đó chính là **Hệ điều hành (Operating System — OS)**.

Xuyên suốt bộ giáo trình kinh điển *Operating Systems: Three Easy Pieces (OSTEP)* của Remzi và Andrea Arpaci-Dusseau, toàn bộ khoa học về hệ điều hành được cô đọng thành **ba mảnh ghép lớn**: **Ảo hóa (Virtualization)**, **Đồng thời (Concurrency)** và **Bền vững (Persistence)**. Chương đầu tiên này mở màn trụ cột thứ nhất — Ảo hóa CPU — bằng việc đi từ bức tranh tổng thể về vai trò của hệ điều hành, giải phẫu trừu tượng nền tảng nhất mang tên **tiến trình (process)**, mổ xẻ giao diện lập trình tiến trình kinh điển của Unix (`fork`, `exec`, `wait`), và cuối cùng đi sâu vào cơ chế phần cứng–phần mềm tinh vi cho phép HĐH chạy chương trình người dùng ở tốc độ tối đa mà vẫn nắm trọn quyền kiểm soát: **Thực thi Trực tiếp Có Giới hạn (Limited Direct Execution — LDE)**.

---

## 1.1. Bức tranh Tổng thể về Hệ điều hành và Ba Trụ cột của OSTEP

Hệ điều hành thực thi sứ mệnh của mình dưới ba góc nhìn bổ trợ lẫn nhau:

1. **Máy ảo (Virtual Machine — Ảo hóa tài nguyên)**: HĐH lấy một tài nguyên vật lý hữu hạn (CPU, bộ nhớ DRAM, đĩa) và biến đổi nó thành một dạng trừu tượng tổng quát hơn, mạnh mẽ hơn và dễ sử dụng hơn. Mỗi ứng dụng có cảm giác như đang độc chiếm máy tính cho riêng mình.
2. **Thư viện chuẩn (Standard Library — Giao diện API)**: Để ứng dụng có thể giao tiếp với "máy ảo" này (tạo tiến trình, cấp phát thêm bộ nhớ, mở tệp tin), HĐH xuất khẩu hàng trăm **lời gọi hệ thống (system calls)**.
3. **Nhà quản lý tài nguyên (Resource Manager)**: Khi hàng chục chương trình cùng chia sẻ CPU, RAM và thiết bị I/O, HĐH đóng vai trò trọng tài điều phối tài nguyên sao cho đạt được hiệu năng cao, sự công bằng, và khả năng bảo vệ lẫn nhau.

Để cảm nhận trực tiếp ba trụ cột của hệ điều hành, OSTEP trình bày bốn chương trình C nhỏ gọn nhưng lột tả trọn vẹn những "phép màu" lẫn cạm bẫy sâu sắc của hệ thống máy tính.

### Ảo hóa CPU (`cpu.c`)

Xét chương trình `cpu.c` dưới đây, vốn chỉ lặp vô hạn: chờ đúng 1 giây bằng hàm `Spin(1)` (vòng lặp kiểm tra đồng hồ liên tục) rồi in chuỗi tham số dòng lệnh ra màn hình:

```c
#include <stdio.h>
#include <stdlib.h>
#include <sys/time.h>
#include <assert.h>
#include "common.h"

int main(int argc, char *argv[]) {
    if (argc != 2) {
        fprintf(stderr, "usage: cpu <string>\n");
        exit(1);
    }
    char *str = argv[1];
    while (1) {
        Spin(1);
        printf("%s\n", str);
    }
    return 0;
}
```

Nếu chạy đơn lẻ trên một máy chỉ có **duy nhất một CPU vật lý**, lệnh `./cpu "A"` sẽ in chữ `A` đều đặn mỗi giây cho đến khi người dùng nhấn `Ctrl-C`. Tuy nhiên, khi ta khởi chạy đồng thời bốn phiên bản ở chế độ nền bằng toán tử `&` của shell:

```text
prompt> ./cpu A & ./cpu B & ./cpu C & ./cpu D &
[1] 7353
[2] 7354
[3] 7355
[4] 7356
A
B
D
C
A
B
D
C
...
```

Dù phần cứng chỉ có đúng một bộ xử lý, cả bốn chương trình đều xuất ra kết quả gần như đồng thời. HĐH — với sự trợ giúp của phần cứng — đã tạo ra **ảo giác về vô số CPU ảo (virtual CPUs)** bằng kỹ thuật **chia sẻ thời gian (time sharing)**: chạy một tiến trình trong một lát cắt thời gian ngắn, dừng nó lại, rồi chuyển sang chạy tiến trình khác. Ngay lập tức, bài toán chính sách xuất hiện: nếu bốn chương trình cùng sẵn sàng chạy, chương trình nào được ưu tiên? Câu trả lời thuộc về **chính sách lập lịch (scheduling policy)** mà Chương 2 sẽ phân tích chi tiết.

### Ảo hóa Bộ nhớ (`mem.c`)

Ở tầng vật lý, bộ nhớ chỉ là một mảng byte khổng lồ được đánh địa chỉ tuần tự; mọi lệnh nạp (load), ghi (store) và thậm chí chính thao tác nạp lệnh máy (instruction fetch) đều phải truy cập mảng này. Hãy xét chương trình `mem.c` cấp phát một vùng nhớ cho số nguyên bằng `malloc()`, in ra địa chỉ mà con trỏ `p` trỏ tới cùng mã định danh tiến trình (PID), rồi tăng dần `*p` sau mỗi giây:

```c
#include <unistd.h>
#include <stdio.h>
#include <stdlib.h>
#include "common.h"

int main(int argc, char *argv[]) {
    int *p = malloc(sizeof(int));                 // a1
    assert(p != NULL);
    printf("(%d) address pointed to by p: %p\n",
           getpid(), p);                          // a2
    *p = 0;                                       // a3
    while (1) {
        Spin(1);
        *p = *p + 1;
        printf("(%d) p: %d\n", getpid(), *p);     // a4
    }
    return 0;
}
```

Khi tắt tính năng ngẫu nhiên hóa bố cục không gian địa chỉ (ASLR — một cơ chế bảo mật chống khai thác tràn bộ đệm) và chạy đồng thời hai phiên bản của `mem`, ta quan sát được kết quả đáng kinh ngạc:

```text
prompt> ./mem & ./mem &
[1] 24113
[2] 24114
(24113) address pointed to by p: 0x200000
(24114) address pointed to by p: 0x200000
(24113) p: 1
(24114) p: 1
(24114) p: 2
(24113) p: 2
(24113) p: 3
(24114) p: 3
```

Cả tiến trình `24113` lẫn `24114` đều nhận được **cùng một địa chỉ `0x200000`**, nhưng giá trị tại `0x200000` của mỗi tiến trình lại tăng hoàn toàn độc lập mà không hề ghi đè lên nhau! Điều đó chứng minh mỗi tiến trình đang làm việc trong một **không gian địa chỉ ảo (virtual address space)** riêng biệt. HĐH cùng phần cứng quản lý bộ nhớ (MMU) ánh xạ các địa chỉ ảo giống hệt nhau này tới những vùng RAM vật lý khác nhau. Ta sẽ giải phẫu cơ chế này trong Chương 3 và Chương 4.

### Đồng thời (`threads.c`) và Bền vững (`io.c`)

Hai trụ cột còn lại của OSTEP cũng bộc lộ bản chất cốt lõi ngay từ chương mở đầu:

- **Đồng thời (Concurrency)**: Khi HĐH tung hứng nhiều tiến trình cùng lúc — hoặc khi một chương trình đa luồng (`threads.c`) tạo ra hai luồng cùng thực thi vòng lặp `counter++` với $N = 100{,}000$ lần lặp mỗi luồng — ta kỳ vọng kết quả cuối cùng là $2N = 200{,}000$. Nhưng thực tế chạy `./threads 100000` lại cho ra `143012`, chạy lại lần nữa ra `137298`! Nguyên nhân nằm ở chỗ câu lệnh C đơn giản `counter++` thực chất biên dịch thành **ba lệnh máy riêng lẻ**: (1) nạp `counter` từ bộ nhớ vào thanh ghi, (2) cộng thêm 1 trong thanh ghi, (3) ghi ngược lại vào bộ nhớ. Vì bộ ba lệnh này không thực thi **nguyên tử (atomically)**, ngắt đồng hồ có thể chen ngang giữa chừng khiến hai luồng đọc cùng một giá trị cũ và ghi đè kết quả của nhau (race condition).
- **Bền vững (Persistence)**: Bộ nhớ DRAM mang tính khả biến (volatile) — mất điện là mất toàn bộ dữ liệu. Để lưu trữ lâu dài, hệ thống cần thiết bị phần cứng (HDD/SSD) và phần mềm quản lý trong HĐH gọi là **hệ thống tệp (file system)**. Khác với CPU và RAM (được ảo hóa riêng cho từng tiến trình), đĩa cứng thường **không** được ảo hóa riêng tư cho mỗi ứng dụng vì người dùng cần chia sẻ tệp tin giữa các tiến trình (ví dụ: trình soạn thảo tạo tệp `main.c`, trình biên dịch `gcc` đọc `main.c` để xuất ra tệp thực thi `main`). Đoạn mã `io.c` gọi bộ ba `open("/tmp/file", O_WRONLY|O_CREAT|O_TRUNC, S_IRWXU)`, `write(fd, "hello world\n", 12)` và `close(fd)` trông vô cùng đơn giản, nhưng ẩn sau đó là cả một hệ thống phức tạp gồm trình điều khiển thiết bị (device driver), kỹ thuật trì hoãn ghi (delayed writes) để gom lô tăng hiệu năng, và các giao thức chống hỏng dữ liệu khi mất điện đột ngột như ghi nhật ký (journaling) hay sao chép khi ghi (copy-on-write).

### Mục tiêu Thiết kế và Tiến hóa Lịch sử của Hệ điều hành

Xây dựng một HĐH luôn là nghệ thuật cân bằng các đánh đổi (trade-offs) xoay quanh năm mục tiêu lớn:

1. **Trừu tượng hóa (Abstraction)**: Che giấu sự phức tạp hỗn độn của phần cứng dưới những mô hình khái niệm sạch sẽ (tiến trình, không gian địa chỉ, tệp tin).
2. **Hiệu năng cao (High Performance)**: Tối thiểu hóa **chi phí phụ trội (overhead)** của bản thân HĐH cả về mặt thời gian (số lệnh CPU bổ sung) lẫn không gian (bộ nhớ RAM và dung lượng đĩa bị chiếm cho cấu trúc quản trị).
3. **Bảo vệ và Cách ly (Protection & Isolation)**: Bảo đảm lỗi hoặc hành vi ác ý của một tiến trình không thể làm sụp đổ tiến trình khác hay xâm phạm nhân HĐH.
4. **Độ tin cậy (Reliability)**: HĐH phải chạy liên tục không ngừng nghỉ; nếu nhân sụp đổ (kernel panic), mọi ứng dụng phía trên đều chết theo.
5. **Các mục tiêu mở rộng**: Tiết kiệm năng lượng (energy-efficiency), bảo mật mạng (security), và khả năng di động (mobility) trên thiết bị nhúng/di động.

Nhìn lại lịch sử phát triển, những bài học thiết kế HĐH được đúc kết qua bốn kỷ nguyên lớn:

| Kỷ nguyên | Đặc điểm phần cứng & vận hành | Bước ngoặt kiến trúc HĐH |
| :--- | :--- | :--- |
| **1. Thư viện & Xử lý lô (Batch Processing)** | Mainframe đắt đỏ hàng trăm nghìn USD/giờ; chạy từng chương trình một dưới sự điều phối của nhân viên vận hành (human operator). | HĐH chỉ là tập thư viện I/O gọi qua lời gọi thủ tục thông thường; không có tương tác trực tiếp vì sợ lãng phí thời gian máy. |
| **2. Vượt khỏi thư viện: Bảo vệ (Protection)** | Hệ thống tiên phong **Atlas** (Manchester, đầu thập niên 1960). | Phát minh **System Call**, chế độ **User Mode / Kernel Mode**, lệnh `trap` và `return-from-trap` để ngăn ứng dụng đọc/ghi đĩa bừa bãi. |
| **3. Đa chương trình & Unix (Minicomputer)** | Máy PDP của DEC làm giảm giá thành phần cứng; nhiều người cùng dùng chung một máy. | **Multiprogramming** chuyển nhanh giữa các tiến trình khi gặp I/O chậm; **Multics** khai sinh nhiều khái niệm nhưng dính "hiệu ứng hệ thống thứ hai" (over-designed); Ken Thompson & Dennis Ritchie tạo ra **Unix** tại Bell Labs với triết lý công cụ nhỏ ghép nối bằng pipe, viết bằng C; tiếp nối bởi **BSD** và **Linux** (Linus Torvalds kết hợp công cụ GNU). |
| **4. Kỷ nguyên Máy tính Cá nhân & Hiện đại** | Apple II, IBM PC phổ cập máy tính tới từng bàn làm việc; sau này là smartphone và đám mây. | Ban đầu là **bước lùi lớn**: MS-DOS bỏ qua bảo vệ bộ nhớ, Mac OS 9 dùng lập lịch hợp tác (một vòng lặp vô hạn làm treo cả máy). Về sau các tư tưởng chuẩn mực thời minicomputer hồi sinh hoàn toàn trên **Windows NT**, **macOS** (gốc Unix/NeXTStep) và **Linux/Android**. |

---

## 1.2. Trừu tượng Tiến trình (`cpu-intro`)

Về mặt trực giác, **tiến trình (process)** là một **chương trình đang chạy (a running program)**. Bản thân một chương trình nằm trên đĩa chỉ là một thực thể "vô tri" — một tập hợp byte lệnh máy và dữ liệu tĩnh nằm im lìm chờ được đánh thức. Chính hệ điều hành thổi sự sống vào các byte đó để biến chương trình thành tiến trình.

> **Điểm mấu chốt (The Crux of the Problem)**: Dù phần cứng chỉ có một hoặc một vài CPU vật lý, làm thế nào HĐH tạo ra ảo giác về nguồn cung CPU gần như vô tận?

Câu trả lời nằm ở **chia sẻ thời gian (time sharing)** — tương phản với **chia sẻ không gian (space sharing)**, nơi tài nguyên như dung lượng đĩa được chia tách vật lý theo khối cố định cho từng tệp. Để hiện thực hóa ảo hóa CPU một cách linh hoạt, các nhà thiết kế HĐH tuân thủ một nguyên lý kiến trúc tối quan trọng kế thừa từ hệ thống Hydra (Levin et al., 1975): **Tách biệt Chính sách và Cơ chế (Separate Policy and Mechanism)**.

- **Cơ chế (Mechanism)** trả lời câu hỏi *"Làm như thế nào?" (how)* — ví dụ: quy trình lưu thanh ghi và đổi ngăn xếp để thực hiện một lần chuyển đổi ngữ cảnh (context switch).
- **Chính sách (Policy)** trả lời câu hỏi *"Chọn cái nào?" (which)* — ví dụ: thuật toán lập lịch quyết định xem tiến trình nào trong hàng đợi sẵn sàng sẽ được chạy tiếp theo dựa trên lịch sử tiêu thụ CPU hay mục tiêu tối ưu độ trễ.

Sự tách biệt này tạo ra tính mô-đun (modularity): ta có thể thay thế hoàn toàn thuật toán lập lịch (từ O(1) sang CFS rồi sang EEVDF trong Linux) mà không phải viết lại cơ chế chuyển ngữ cảnh tầng thấp.

### Trạng thái Máy (Machine State) của một Tiến trình

Tại bất kỳ thời điểm nào, toàn bộ bản chất của một tiến trình được định nghĩa trọn vẹn bởi **trạng thái máy (machine state)** — tức mọi thành phần của hệ thống mà tiến trình có thể đọc hoặc cập nhật trong khi thực thi:

1. **Bộ nhớ — Không gian địa chỉ (Address Space)**: Toàn bộ mã lệnh (instructions), dữ liệu tĩnh (static data), vùng cấp phát động (heap) và ngăn xếp thực thi (stack) mà tiến trình được phép truy cập.
2. **Tập thanh ghi CPU (Registers)**: Nhiều lệnh đọc/ghi trực tiếp thanh ghi đa dụng. Đặc biệt quan trọng là các thanh ghi điều khiển chuyên dụng:
   - **Bộ đếm chương trình (Program Counter — PC / Instruction Pointer — IP)**: Chứa địa chỉ của lệnh máy tiếp theo sẽ được thực thi.
   - **Con trỏ ngăn xếp (Stack Pointer — SP)** và **Con trỏ khung (Frame Pointer — FP)**: Quản lý ngăn xếp lời gọi hàm chứa tham số, biến cục bộ và địa chỉ trả về.
3. **Thông tin I/O (Persistent Storage & I/O State)**: Danh sách các tệp tin mà tiến trình hiện đang mở (bảng bộ mô tả tệp — file descriptor table), con trỏ vị trí đọc/ghi hiện tại trong từng tệp, và thư mục làm việc hiện hành.

### Giao diện Tiến trình Tổng quát (Process API)

Mọi HĐH hiện đại đều phải cung cấp năm nhóm thao tác cơ bản lên tiến trình:

- **Tạo mới (Create)**: Khởi sinh một tiến trình mới khi người dùng gõ lệnh trên shell hoặc nhấp đúp biểu tượng ứng dụng.
- **Hủy bỏ (Destroy)**: Chấm dứt cưỡng bức một tiến trình đang chạy mất kiểm soát (runaway process) không chịu tự thoát.
- **Chờ đợi (Wait)**: Tạm dừng cho đến khi một tiến trình khác hoàn tất thực thi.
- **Điều khiển khác (Miscellaneous Control)**: Tạm đình chỉ (suspend) tiến trình một thời gian rồi tiếp tục (resume).
- **Trạng thái (Status)**: Truy vấn thông tin vận hành như thời gian CPU đã tiêu thụ hay trạng thái hiện tại của tiến trình.

### Quá trình Tạo Tiến trình: Từ Tệp trên Đĩa thành Thực thể trong RAM

Khi HĐH biến một tệp thực thi trên đĩa thành tiến trình sẵn sàng chạy, nó trải qua chuỗi bốn bước khởi tạo chuẩn xác:

```text
   ĐĨA (Disk)                           BỘ NHỚ (Memory)
+---------------+                   +-----------------------+
|    Program    |                   |        Process        |
| +-----------+ |   Loading (Nạp)   | +-------------------+ |
| |   code    | | ----------------> | |       code        | |
| +-----------+ |                   | +-------------------+ |
| |static data| | ----------------> | |    static data    | |
| +-----------+ |                   | +-------------------+ |
+---------------+                   | |       heap        | | (cấp phát động: malloc/free)
                                    | |         |         | |
                                    | |         v         | |
                                    | |                   | |
                                    | |         ^         | |
                                    | |         |         | |
                                    | |       stack       | | (khởi tạo sẵn argc, argv)
                                    | +-------------------+ |
                                    +-----------------------+
```

*Hình 1.1 (Hình 4.1 OSTEP): Nạp chương trình từ đĩa vào không gian địa chỉ của tiến trình trong bộ nhớ.*

1. **Nạp mã lệnh và dữ liệu tĩnh vào bộ nhớ**: HĐH đọc các đoạn mã (text) và dữ liệu đã khởi tạo (static data) từ tệp thực thi trên đĩa/SSD vào không gian địa chỉ của tiến trình. Trong các HĐH sơ khai, việc nạp được thực hiện **tức thì (eagerly)** — đọc toàn bộ tệp vào RAM trước khi chạy. Ngược lại, mọi HĐH hiện đại đều nạp **lười (lazily)** thông qua cơ chế phân trang theo nhu cầu (demand paging): chỉ nạp từng trang mã/dữ liệu khi tiến trình thực sự chạm tới địa chỉ đó (sẽ giải phẫu ở Chương 4).
2. **Cấp phát và khởi tạo ngăn xếp (Run-time Stack)**: HĐH dành một vùng nhớ cho stack của tiến trình để phục vụ biến cục bộ, tham số hàm và địa chỉ trả về. Quan trọng hơn, HĐH **điền sẵn các tham số dòng lệnh** cho hàm `main(int argc, char *argv[])` lên đỉnh ngăn xếp này.
3. **Cấp phát vùng nhớ Heap ban đầu**: Dành không gian khởi đầu (nhỏ) cho bộ nhớ cấp phát động (`malloc`/`free` cho danh sách liên kết, cây, bảng băm...). Khi chương trình xin thêm nhiều bộ nhớ hơn, thư viện chuẩn sẽ gọi HĐH mở rộng heap.
4. **Thiết lập trạng thái I/O mặc định**: Trên Unix, mỗi tiến trình mới sinh ra được gắn sẵn ba bộ mô tả tệp mặc định: đầu vào chuẩn (`0` — `stdin`), đầu ra chuẩn (`1` — `stdout`), và đầu ra lỗi chuẩn (`2` — `stderr`), giúp ứng dụng lập tức đọc bàn phím và xuất màn hình.

Sau khi hoàn tất sân khấu, HĐH thực hiện bước cuối cùng: chuyển quyền điều khiển CPU vào điểm khởi đầu (`main()`) của tiến trình mới (thông qua cơ chế chuyển chế độ an toàn sẽ phân tích ở Mục 1.4).

### Vòng đời và Chuyển đổi Trạng thái Tiến trình

Ở mức mô hình hóa kinh điển (khởi nguồn từ Dennis & Van Horn, 1966 và Multics, 1965), một tiến trình luân chuyển giữa **ba trạng thái cơ bản**:

- **Đang chạy (`Running`)**: Tiến trình đang trực tiếp chiếm giữ một CPU vật lý và thực thi lệnh máy.
- **Sẵn sàng (`Ready`)**: Tiến trình đã sẵn sàng chạy nhưng tạm thời chưa được HĐH chọn cấp CPU ở khoảnh khắc này.
- **Bị chặn (`Blocked`)**: Tiến trình tự khởi phát một thao tác khiến nó không thể tiếp tục chạy cho tới khi một sự kiện bên ngoài hoàn tất (ví dụ: yêu cầu đọc khối dữ liệu từ ổ đĩa hoặc chờ gói tin mạng).

```text
                   Scheduled (Được lập lịch)
             +------------------------------------+
             |                                    v
        +---------+                          +---------+
        |  Ready  | <----------------------- | Running |
        +---------+  Descheduled (Bị thu hồi)+----+----+
             ^                                    |
             |                                    |
   I/O: done |                                    | I/O: initiate
 (Sự kiện    |              +---------+           | (Khởi phát I/O)
  hoàn tất)  +--------------| Blocked | <---------+
                            +---------+
```

*Hình 1.2 (Hình 4.2 OSTEP): Đồ thị chuyển đổi ba trạng thái tiến trình cơ bản.*

Sự khác biệt về hiệu suất khi kết hợp I/O thể hiện rõ qua hai bảng vết thực thi (execution trace) sau đây cho hai tiến trình `Process0` và `Process1` trên một CPU:

**Trường hợp 1 — Thuần CPU (không có I/O)**: `Process0` chạy trọn từ nhịp 1 đến nhịp 4 rồi kết thúc; trong suốt thời gian đó `Process1` ở trạng thái `Ready`, sau đó mới chạy từ nhịp 5 đến nhịp 8. Tổng thời gian hoàn thành cả hai là 8 nhịp.

**Trường hợp 2 — Kết hợp CPU và I/O**: Giả sử `Process0` chạy 3 nhịp đầu rồi phát ra một lệnh đọc đĩa kéo dài 3 nhịp (nhịp 4–6), sau đó cần thêm 2 nhịp CPU để xử lý dữ liệu; còn `Process1` cần 4 nhịp thuần CPU:

| Thời gian (Tick) | `Process0` | `Process1` | Ghi chú của Hệ điều hành |
| :---: | :---: | :---: | :--- |
| 1 | Running | Ready | `Process0` đang thực thi trên CPU |
| 2 | Running | Ready | `Process0` tiếp tục thực thi |
| 3 | Running | Ready | `Process0` khởi phát yêu cầu I/O đĩa |
| 4 | **Blocked** | **Running** | `Process0` bị chặn; HĐH lập tức chạy `Process1` để tận dụng CPU |
| 5 | **Blocked** | **Running** | I/O đĩa của `Process0` chạy song song với CPU của `Process1` |
| 6 | **Blocked** | **Running** | Độ chồng lấp CPU–I/O tối đa hóa mức sử dụng phần cứng |
| 7 | **Ready** | Running | Ngắt hoàn tất I/O đưa `Process0` về `Ready`; HĐH chọn cho `Process1` chạy tiếp |
| 8 | Ready | Running | `Process1` hoàn thành và thoát |
| 9 | Running | — | HĐH lập lịch lại `Process0` |
| 10 | Running | — | `Process0` hoàn thành |

Ngay trong ví dụ nhỏ bé này đã ẩn chứa hai quyết định lập lịch trọng yếu: (1) chuyển ngay sang `Process1` khi `Process0` bị chặn để không bỏ phí CPU; và (2) tại nhịp 7 khi I/O của `Process0` xong, nên để `Process1` chạy nốt (`IO_RUN_LATER`) hay ngắt ngang để chạy ngay `Process0` (`IO_RUN_IMMEDIATE`)? Việc chạy ngay tiến trình vừa xong I/O thường rất có lợi nếu tiến trình đó sắp phát tiếp một yêu cầu I/O mới để giữ cho đĩa tiếp tục quay song song với CPU!

### Cấu trúc Dữ liệu Nhân: Process List và PCB

Để quản trị mọi tiến trình, nhân duy trì một **danh sách tiến trình (process list / task list)**, trong đó mỗi phần tử là một cấu trúc dữ liệu C chứa toàn bộ siêu dữ liệu về một tiến trình, gọi là **Khối kiểm soát tiến trình (Process Control Block — PCB)** hay *process descriptor*. Dưới đây là nguyên mẫu PCB kinh điển của nhân xv6 (phiên bản x86 trong OSTEP Hình 4.5):

```c
// Các thanh ghi xv6 lưu và khôi phục khi dừng/tiếp tục một tiến trình
struct context {
    int eip;
    int esp;
    int ebx;
    int ecx;
    int edx;
    int esi;
    int edi;
    int ebp;
};

// Tập trạng thái đầy đủ hơn của tiến trình trong nhân thực tế
enum proc_state { UNUSED, EMBRYO, SLEEPING, RUNNABLE, RUNNING, ZOMBIE };

// Cấu trúc PCB theo dõi mọi thông tin của một tiến trình trong xv6
struct proc {
    char *mem;                  // Địa chỉ bắt đầu bộ nhớ tiến trình
    uint sz;                    // Kích thước bộ nhớ tiến trình (byte)
    char *kstack;               // Đáy ngăn xếp nhân riêng cho tiến trình này
    enum proc_state state;      // Trạng thái hiện tại của tiến trình
    int pid;                    // Mã định danh tiến trình (Process ID)
    struct proc *parent;        // Con trỏ tới tiến trình cha
    void *chan;                 // Nếu != 0, tiến trình đang ngủ chờ sự kiện chan
    int killed;                 // Nếu != 0, tiến trình đã bị đánh dấu hủy
    struct file *ofile[NOFILE]; // Bảng các tệp đang mở (File Descriptors)
    struct inode *cwd;          // Thư mục làm việc hiện hành (Current Working Dir)
    struct context context;     // Ngữ cảnh thanh ghi nhân để swtch() nhảy vào
    struct trapframe *tf;       // Khung bẫy (Trap frame) chứa thanh ghi người dùng
};
```

Hãy chú ý hai trạng thái mở rộng xuất hiện trong `enum proc_state` ngoài bộ ba `RUNNING` / `RUNNABLE` / `SLEEPING`:
- **`EMBRYO` (Phôi thai)**: Trạng thái trung gian khi tiến trình đang trong quá trình khởi tạo (đã cấp khe trong bảng tiến trình nhưng chưa nạp xong bộ nhớ/ngăn xếp).
- **`ZOMBIE` (Xác sống)**: Trạng thái cuối cùng khi tiến trình đã gọi `exit()` nhưng ô PCB của nó chưa bị xóa sổ hoàn toàn. Mục đích của trạng thái Zombie cực kỳ thực dụng: giữ lại **mã trạng thái thoát (return code)** (quy ước Unix: `0` là thành công, khác `0` là lỗi) để tiến trình cha có thể thu thập qua lời gọi `wait()`. Chỉ sau khi tiến trình cha gọi `wait()`, HĐH mới chính thức giải phóng PCB của tiến trình con.

---

## 1.3. Giao diện Tiến trình Unix: `fork()`, `wait()` và `exec()` (`cpu-api`)

> **Điểm mấu chốt**: HĐH nên cung cấp giao diện nào để tạo và điều khiển tiến trình sao cho vừa biểu đạt mạnh mẽ, dễ sử dụng, lại đạt hiệu năng cao?

Unix đưa ra một câu trả lời thoạt nhìn cực kỳ kỳ dị nhưng lại là một trong những thiết kế thiên tài nhất lịch sử khoa học máy tính: tách thao tác khởi chạy một chương trình mới thành **hai lời gọi hệ thống riêng biệt** là `fork()` và `exec()`, kết hợp với lời gọi đồng bộ `wait()`.

### Lời gọi `fork()`: Gọi Một lần, Trả về Hai lần

Khái niệm `fork()` xuất hiện sớm từ bài báo về đa xử lý của Melvin Conway năm 1963. Khi một tiến trình (gọi là **tiến trình cha — parent**) gọi `fork()`, nhân HĐH tạo ra một tiến trình mới (**tiến trình con — child**) là một bản sao gần như y hệt tiến trình cha: có không gian địa chỉ riêng chứa bản sao toàn bộ mã lệnh, dữ liệu, heap, stack, có tập thanh ghi riêng, con trỏ lệnh `PC` riêng và sao chép bảng bộ mô tả tệp.

Điểm kỳ lạ nằm ở chỗ: tiến trình con **không** bắt đầu chạy lại từ đầu hàm `main()`. Thay vào đó, nó sống dậy ngay tại điểm trả về của lệnh `fork()`, hệt như chính nó vừa gọi `fork()` vậy! Để chương trình phân biệt được đâu là cha, đâu là con, giá trị trả về của `fork()` khác nhau ở hai nhánh:

- Trong **tiến trình cha**: `fork()` trả về **PID của tiến trình con** (một số nguyên dương $> 0$).
- Trong **tiến trình con**: `fork()` trả về **`0`**.
- Nếu thất bại (hết bộ nhớ hoặc chạm giới hạn bảng tiến trình): `fork()` trả về giá trị âm (`-1`) ở cha và không có con nào được tạo ra.

Xét chương trình minh họa `p1.c` (Hình 5.1 OSTEP):

```c
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

int main(int argc, char *argv[]) {
    printf("hello (pid:%d)\n", (int) getpid());
    int rc = fork();
    if (rc < 0) {
        // fork thất bại
        fprintf(stderr, "fork failed\n");
        exit(1);
    } else if (rc == 0) {
        // tiến trình con (mới tạo)
        printf("child (pid:%d)\n", (int) getpid());
    } else {
        // tiến trình cha đi theo nhánh này
        printf("parent of %d (pid:%d)\n", rc, (int) getpid());
    }
    return 0;
}
```

Khi chạy `./p1`, thông điệp `hello` chỉ in ra **một lần duy nhất** (trước khi `fork()` được gọi), nhưng hai dòng còn lại mang tính **bất định (non-deterministic)** — tùy vào quyết định của bộ lập lịch CPU tại thời điểm đó mà cha hoặc con có thể chạy trước:

```text
# Lần chạy 1: Cha chạy trước          # Lần chạy 2: Con chạy trước
hello (pid:29146)                     hello (pid:29146)
parent of 29147 (pid:29146)           child (pid:29147)
child (pid:29147)                     parent of 29147 (pid:29146)
```

### Lời gọi `wait()`: Khôi phục Tính Xác định và Thu dọn Zombie

Khi tiến trình cha cần chờ con hoàn tất công việc trước khi tiếp tục, nó gọi `wait()` (hoặc phiên bản linh hoạt hơn `waitpid()`, cho phép chờ một PID cụ thể hoặc không chặn với cờ `WNOHANG`). Trong `p2.c` (Hình 5.2 OSTEP), nhánh của cha bổ sung đúng một dòng:

```c
} else {
    // tiến trình cha chờ con hoàn tất
    int rc_wait = wait(NULL);
    printf("parent of %d (rc_wait:%d) (pid:%d)\n",
           rc, rc_wait, (int) getpid());
}
```

Lời gọi `wait()` khiến kết quả đầu ra trở nên hoàn toàn **xác định (deterministic)** trong kịch bản thông thường: dòng `child (pid:29267)` sẽ luôn in ra trước dòng `parent of 29267 (rc_wait:29267) (pid:29266)`. Lý do rất mạch lạc: nếu con được lập lịch trước, con in ra và thoát; nếu cha được lập lịch trước, cha lập tức gọi `wait()` và bị chuyển sang trạng thái `Blocked` cho đến khi con chạy xong và gọi `exit()`, lúc đó nhân đánh thức cha, thu hồi PCB trạng thái Zombie của con và trả PID của con về cho `rc_wait`.

### Lời gọi `exec()`: Biến hình Thành Chương trình Hoàn toàn Mới

Nếu chỉ có `fork()`, ta chỉ nhân bản được bản thân chương trình hiện tại. Để chạy một tệp thực thi hoàn toàn khác (ví dụ tiện ích đếm dòng/từ/byte `wc`), tiến trình con gọi một biến thể thuộc họ `exec()` (trên Linux có 6 hàm bọc thư viện quanh lời gọi hệ thống `execve`: `execl`, `execlp`, `execle`, `execv`, `execvp`, `execvpe` — khác nhau ở cách truyền tham số dạng danh sách `l` hay mảng vector `v`, có tự tra cứu biến môi trường `PATH` hay không `p`, và có truyền mảng biến môi trường riêng hay không `e`).

Xem chương trình `p3.c` (Hình 5.3 OSTEP):

```c
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
#include <string.h>
#include <sys/wait.h>

int main(int argc, char *argv[]) {
    printf("hello (pid:%d)\n", (int) getpid());
    int rc = fork();
    if (rc < 0) {
        fprintf(stderr, "fork failed\n");
        exit(1);
    } else if (rc == 0) {
        printf("child (pid:%d)\n", (int) getpid());
        char *myargs[3];
        myargs[0] = strdup("wc");    // tên chương trình cần chạy
        myargs[1] = strdup("p3.c");  // tham số: tệp cần đếm
        myargs[2] = NULL;            // phần tử NULL kết thúc mảng argv
        execvp(myargs[0], myargs);   // thay thế ảnh tiến trình bằng wc
        printf("this shouldn't print out\n");
    } else {
        int rc_wait = wait(NULL);
        printf("parent of %d (rc_wait:%d) (pid:%d)\n",
               rc, rc_wait, (int) getpid());
    }
    return 0;
}
```

Bản chất cốt lõi cần ghi nhớ: **`exec()` KHÔNG tạo ra tiến trình mới**. Nó giữ nguyên PID, mối quan hệ cha–con và bảng các tệp đang mở, nhưng **ghi đè toàn bộ đoạn mã và dữ liệu tĩnh** của tiến trình hiện tại bằng tệp thực thi mới (`wc`), tái khởi tạo sạch sẽ vùng heap và stack kèm mảng `argv` mới, rồi cho CPU nhảy thẳng vào điểm khởi đầu của `wc`. Vì vậy, nếu `execvp()` thành công, nó **không bao giờ trả về** — dòng `printf("this shouldn't print out")` sẽ chỉ thực thi nếu `execvp()` gặp lỗi (như không tìm thấy tệp `wc`).

### Tại sao Unix Tách rời `fork()` và `exec()`? Chuyển hướng I/O và Pipe

Thoạt nhìn, việc nhân bản cả một tiến trình rồi ngay lập tức vứt bỏ toàn bộ bộ nhớ của nó bằng `exec()` có vẻ rườm rà. Nhưng chính khoảng trống giữa `fork()` và `exec()` lại là chìa khóa giúp **Unix Shell** — một chương trình không gian người dùng hoàn toàn bình thường — triển khai chuyển hướng I/O (I/O redirection) và đường ống (pipes) mà **không cần sửa một dòng mã nào trong các tiện ích như `wc` hay `grep`**.

Khi người dùng gõ vào shell:

```text
prompt> wc p3.c > newfile.txt
```

Shell gọi `fork()` để tạo tiến trình con. Trong thân tiến trình con, **sau khi `fork()` trả về `0` nhưng trước khi gọi `execvp("wc", ...)`**, shell thực hiện hai thao tác lên bảng bộ mô tả tệp của riêng tiến trình con (`p4.c`, Hình 5.4 OSTEP):

```c
} else if (rc == 0) {
    // Tiến trình con: đóng đầu ra chuẩn (FD 1) và mở tệp đích
    close(STDOUT_FILENO);
    open("./p4.output", O_CREAT | O_WRONLY | O_TRUNC, S_IRWXU);

    // Sau đó mới gọi exec chạy "wc"
    char *myargs[3];
    myargs[0] = strdup("wc");
    myargs[1] = strdup("p4.c");
    myargs[2] = NULL;
    execvp(myargs[0], myargs);
}
```

Cơ chế này vận hành trơn tru nhờ hai quy tắc bất biến của nhân Unix:
1. **Quy tắc cấp phát FD nhỏ nhất (Lowest-Available FD Allocation)**: Khi `open()` cấp một bộ mô tả tệp mới, nhân luôn quét từ chỉ số `0` trở lên và chọn chỉ số nhỏ nhất đang trống. Vì `stdin` (`0`) đang mở và `STDOUT_FILENO` (`1`) vừa bị `close()`, lệnh `open("./p4.output", ...)` chắc chắn nhận đúng chỉ số **`1`**.
2. **Bảo toàn FD qua `exec()`**: Các bộ mô tả tệp đang mở (nếu không gắn cờ `O_CLOEXEC`) được giữ nguyên sau `exec()`. Do đó, khi `wc` chạy và gọi `printf()` (ghi vào FD `1`), mọi byte đầu ra tự động chảy vào tệp `p4.output` thay vì màn hình terminal — trong khi bản thân `wc` hoàn toàn mù tịt về việc đầu ra của nó đã bị chuyển hướng!

Cơ chế **đường ống Unix (pipe)** hoạt động theo nguyên lý tương tự. Với lệnh `grep -o foo file | wc -l`, shell tạo một bộ đệm hàng đợi trong nhân bằng `pipe(int p[2])` (với `p[0]` là đầu đọc, `p[1]` là đầu ghi), rồi `fork()` hai tiến trình con:
- Con 1 đóng `STDOUT_FILENO`, nhân bản `p[1]` vào vị trí `1` (bằng `dup2(p[1], STDOUT_FILENO)`), đóng các đầu thừa và `exec("grep", ...)`.
- Con 2 đóng `STDIN_FILENO`, nhân bản `p[0]` vào vị trí `0` (`dup2(p[0], STDIN_FILENO)`), đóng các đầu thừa và `exec("wc", ...)`.

Nhờ đó, đầu ra của `grep` chảy thẳng qua hàng đợi nhân vào đầu vào của `wc` mà không cần tạo tệp trung gian trên đĩa.

:::concept Triết lý Tách biệt `fork()` + `exec()` và Luật Lampson ("Get It Right")
Trong bài luận nổi tiếng *Hints for Computer Systems Design* (1983), nhà khoa học máy tính đoạt giải Turing Butler Lampson đúc kết một nguyên tắc mà OSTEP gọi là **Luật Lampson**: *"Hãy làm cho đúng bản chất. Cả sự trừu tượng lẫn sự đơn giản đều không thể thay thế cho việc làm đúng."*

Việc tách `fork()` và `exec()` là minh chứng mẫu mực cho Luật Lampson về mặt **khả năng kết hợp (composability)**:
- **Tính trực giao tuyệt đối**: Thay vì nhồi nhét hàng trăm tham số vào một lời gọi `create_process()` khổng lồ (phải quy định chuyển hướng stdin/stdout/stderr, đổi thư mục làm việc `chdir`, hạ quyền người dùng `setuid`, thiết lập giới hạn tài nguyên `setrlimit`, gắn mặt nạ tín hiệu `sigprocmask`, thay đổi nhóm tiến trình `setpgid`...), Unix cho phép tiến trình con chạy **mã C tùy ý** ngay giữa `fork()` và `exec()` để tùy biến bất kỳ thuộc tính môi trường nào bằng chính các lời gọi hệ thống chuẩn sẵn có.
- **Đánh đổi lịch sử & cuộc tranh luận hiện đại**: Sự thanh lịch của `fork()` được thiết kế vào thập niên 1970 khi tiến trình là đơn luồng và kích thước RAM chỉ tính bằng kilobyte. Trong bài báo gây chấn động *A fork() in the road* (Baumann et al., HotOS 2019), các nhà nghiên cứu từ Microsoft, Boston University và ETH Zurich đã chỉ ra năm nhược điểm lớn của `fork()` trên hệ thống hiện đại: (1) **Không còn đơn giản** vì nhân phải hỗ trợ hàng chục cờ kế thừa phức tạp (vùng nhớ khóa `mlock`, ánh xạ `mmap`, `epoll` FD...); (2) **Chậm ở quy mô lớn** ngay cả khi dùng Copy-on-Write (CoW), vì việc sao chép bảng trang của một tiến trình chiếm 100 GB RAM vẫn tốn hàng chục mili-giây và gây bão lỗi trang (page fault) khi cha ghi vào bộ nhớ; (3) **Nguy hiểm với đa luồng** — `fork()` chỉ nhân bản luồng gọi nó, nên nếu một luồng khác đang giữ khóa `mutex` bên trong `malloc()` tại khoảnh khắc `fork()`, khóa đó sẽ bị đóng băng vĩnh viễn trong tiến trình con gây deadlock; (4) **Rò rỉ trạng thái ngầm** (mọi FD quên gắn `O_CLOEXEC` đều lọt sang con); và (5) **Không tương thích với phần cứng tăng tốc** (GPU context, RDMA). Dù vậy, hiểu sâu `fork()+exec()` vẫn là nền tảng bắt buộc trước khi tiếp cận các API hiện đại như `posix_spawn()` hay `clone3()`.
:::

### Điều khiển Tiến trình, Tín hiệu và Mô hình Người dùng

Ngoài bộ ba `fork`/`exec`/`wait`, Unix còn cung cấp hạ tầng **tín hiệu (signals)** để gửi sự kiện bất đồng bộ tới tiến trình hoặc nhóm tiến trình:
- Lời gọi hệ thống `kill(pid, sig)` gửi tín hiệu `sig` tới `pid`. Các phím tắt shell quen thuộc thực chất là cầu nối phát tín hiệu: `Ctrl-C` gửi **`SIGINT`** (ngắt và thường chấm dứt tiến trình), còn `Ctrl-Z` gửi **`SIGTSTP`** (tạm dừng tiến trình giữa chừng, có thể tiếp tục lại bằng lệnh `fg` hoặc `bg` phát tín hiệu `SIGCONT`).
- Tiến trình có thể đăng ký hàm xử lý tùy biến qua `signal()` hoặc `sigaction()` để "bắt" (catch) tín hiệu (trừ `SIGKILL` và `SIGSTOP` vốn không thể bị chặn hay bỏ qua nhằm đảm bảo nhân và quản trị viên luôn giữ quyền sinh sát).

Để kiểm soát ai được phép gửi tín hiệu hủy tiến trình của ai trên hệ thống đa người dùng, HĐH xây dựng khái niệm **người dùng (user)** xác thực qua thông tin đăng nhập. Người dùng thông thường chỉ được điều khiển tiến trình thuộc sở hữu của chính mình. Riêng **siêu người dùng (superuser / `root`)** sở hữu toàn quyền quản trị (hủy bất kỳ tiến trình nào, tắt máy `shutdown`, nạp mô-đun nhân) — và đi kèm nguyên tắc đặc quyền tối thiểu (*"với quyền lực lớn đi kèm trách nhiệm lớn"*). Trong vận hành hằng ngày, quản trị viên sử dụng bộ công cụ dòng lệnh kinh điển như `ps` (liệt kê bảng tiến trình), `top` (theo dõi mức tiêu thụ CPU/RAM thời gian thực), `kill` và `killall` để quan sát và can thiệp trực tiếp.

---

## 1.4. Cơ chế Thực thi Trực tiếp Có Giới hạn (Limited Direct Execution — LDE)

Sau khi đã nắm rõ trừu tượng tiến trình và giao diện API, ta đi vào câu hỏi kỹ thuật hóc búa nhất của chương này: **Làm thế nào phần cứng và nhân HĐH phối hợp để ảo hóa CPU ở tốc độ gần như nguyên bản mà không đánh mất quyền kiểm soát hệ thống?**

> **Điểm mấu chốt**: HĐH phải giải quyết song song hai thách thức xung khắc nhau:
> 1. **Hiệu năng (Performance)**: Không thêm chi phí phụ trội quá lớn (nếu HĐH thông dịch từng lệnh của ứng dụng bằng phần mềm, chương trình sẽ chậm đi hàng chục lần).
> 2. **Kiểm soát (Control)**: Không bao giờ để ứng dụng tự ý truy cập phần cứng trái phép hoặc độc chiếm CPU mãi mãi.

### Giao thức Thực thi Trực tiếp Không Giới hạn và Hai Lỗ hổng Chí mạng

Ý tưởng **Thực thi trực tiếp (Direct Execution)** vô cùng tự nhiên: thay vì mô phỏng, cứ cho mã máy của tiến trình chạy trực tiếp trên CPU vật lý! Khi chạy không giới hạn (Hình 6.1 OSTEP):

```text
  HỆ ĐIỀU HÀNH (OS)                              CHƯƠNG TRÌNH (Program)
  --------------------------------------------   -----------------------------
  Tạo mục mới trong bảng tiến trình
  Cấp phát bộ nhớ cho chương trình
  Nạp mã lệnh chương trình từ đĩa vào bộ nhớ
  Thiết lập ngăn xếp với argc / argv
  Xóa sạch các thanh ghi
  Thực thi lệnh call main() ------------------->
                                                 Chạy mã trong main()
                                                 Thực thi lệnh return từ main()
  <---------------------------------------------
  Giải phóng bộ nhớ của tiến trình
  Xóa khỏi bảng tiến trình
```

Cách làm này nhanh tối đa nhưng phá sản ngay lập tức trước **hai bài toán sống còn**:
1. **Bài toán #1 — Thao tác hạn chế (Restricted Operations)**: Nếu tiến trình cần đọc đĩa hoặc xin thêm bộ nhớ, làm sao cho phép nó thực hiện mà không trao toàn quyền phần cứng cho nó?
2. **Bài toán #2 — Chuyển đổi tiến trình (Switching Between Processes)**: Khi tiến trình đang trực tiếp chiếm CPU, tức là **HĐH không hề chạy trên CPU**. Nếu HĐH không chạy, làm sao HĐH dừng tiến trình đó lại để chuyển sang tiến trình khác?

Chính giải pháp cho hai bài toán này tạo nên chữ **"Có Giới hạn" (Limited)** trong thuật ngữ **Limited Direct Execution (LDE)** — giống như việc cha mẹ "chống nguy hiểm cho căn phòng" (*baby-proofing*: khóa tủ hóa chất, bịt ổ điện) trước khi để em bé tự do chạy chơi khắp phòng.

---

### Bài toán #1: Thao tác Hạn chế — Chế độ Đặc quyền, `trap` và Bảng Bẫy

Để ngăn ứng dụng tùy tiện đọc/ghi toàn bộ ổ đĩa hay phá hoại cấu trúc nhân, phần cứng CPU cung cấp tối thiểu **hai chế độ thực thi (execution modes)**:

- **Chế độ người dùng (User Mode)**: Mã ứng dụng chạy ở đây bị phần cứng kìm kẹp. Mọi nỗ lực thực thi lệnh đặc quyền (khởi phát I/O, sửa bảng trang, tắt ngắt, ghi vào thanh ghi điều khiển hệ thống) sẽ lập tức khiến CPU phát ra một **ngoại lệ phần cứng (hardware exception)**, trao quyền về nhân — và phản ứng chuẩn mực của nhân là kết liễu ngay tiến trình vi phạm (*"one strike and you're out"*).
- **Chế độ nhân (Kernel Mode)**: Mã HĐH chạy ở đây có toàn quyền truy cập mọi tài nguyên phần cứng và lệnh đặc quyền.

Khi một tiến trình ở User Mode muốn nhờ nhân làm việc hộ (ví dụ `open()`, `read()`, `fork()`), nó phải thực hiện một **lời gọi hệ thống (system call)**.

#### Tại sao lời gọi hệ thống trong C trông giống hệt lời gọi hàm bình thường?

Khi lập trình viên viết `open("file.txt", O_RDONLY)`, thực chất họ đang gọi một **hàm bọc (wrapper function)** trong thư viện chuẩn C (`libc`). Bên trong hàm bọc được viết tay bằng hợp ngữ này, `libc` làm bốn việc theo đúng quy ước gọi (ABI calling convention) với nhân:
1. Đặt các đối số của `open` vào các thanh ghi (hoặc vị trí trên stack) đã quy ước.
2. Đặt **số hiệu lời gọi hệ thống (system-call number)** tương ứng với `open` vào một thanh ghi chỉ định (ví dụ `%rax` trên x86-64).
3. Thực thi một lệnh phần cứng đặc biệt gọi là **lệnh bẫy (`trap`)** (như `int 0x80` trên x86 cũ, `syscall` trên x86-64, `svc #0` trên ARM64, hay `ecall` trên RISC-V).
4. Sau khi nhân trả về, giải nén mã trả về (cập nhật biến `errno` nếu có lỗi) và trả quyền cho mã người dùng.

#### Chuyển giao Điều khiển Có Bảo vệ và Bảng Bẫy (Trap Table)

Khi lệnh `trap` được thực thi, phần cứng CPU làm đồng thời ba thao tác nguyên tử:
1. **Lưu ngữ cảnh tối thiểu của người dùng**: Trên x86, phần cứng đẩy thanh ghi `PC` (`%eip`/`%rip`), thanh ghi cờ trạng thái (`EFLAGS`/`RFLAGS`), con trỏ ngăn xếp người dùng (`%esp`/`%rsp`) và các thanh ghi đoạn lên **ngăn xếp nhân riêng của tiến trình đó (per-process kernel stack)**.
2. **Nâng mức đặc quyền**: Chuyển trạng thái CPU từ User Mode sang Kernel Mode.
3. **Nhảy vào trình xử lý bẫy đã định sẵn**: Một câu hỏi an ninh tối quan trọng: *Lệnh `trap` biết nhảy vào địa chỉ nào bên trong nhân?* Tuyệt đối **không được** cho mã người dùng tự truyền địa chỉ đích — nếu không kẻ tấn công có thể nhảy vào giữa hàm kiểm tra quyền truy cập tệp (ngay sau dòng `if (!has_permission) return -EACCES;`) để chiếm quyền điều khiển nhân (tương tự tinh thần tấn công Return-into-libc / ROP của Hovav Shacham, 2007).

Để bịt lỗ hổng đó, lúc **khởi động máy (boot time)** — khi CPU đang ở Kernel Mode — HĐH sử dụng một lệnh đặc quyền (như `lidt` nạp Interrupt Descriptor Table trên x86) để cài đặt **Bảng bẫy (Trap Table)**, thông báo cho phần cứng biết chính xác địa chỉ hàm xử lý tương ứng với từng loại sự kiện (system call, ngắt đĩa, ngắt bàn phím, ngắt đồng hồ, lỗi chia cho 0...). Phần cứng ghi nhớ bảng này suốt phiên hoạt động. Việc sửa đổi Trap Table là lệnh đặc quyền nên mã User Mode không thể chạm tới.

Cơ chế tra cứu **số hiệu lời gọi hệ thống** trong trình xử lý trap tạo thêm một tầng gián tiếp an toàn: mã người dùng chỉ được nêu tên dịch vụ bằng một con số nguyên; nhân kiểm tra số hiệu đó có nằm trong phạm vi hợp lệ hay không trước khi tra bảng con trỏ hàm nội bộ để thực thi. Đồng thời, nhân phải luôn **nghi ngờ mọi tham số từ người dùng**: ví dụ với `write(fd, buf, len)`, nhân bắt buộc kiểm tra địa chỉ `buf` có thực sự nằm trong không gian địa chỉ người dùng hợp lệ không — nếu để lọt một địa chỉ thuộc vùng nhớ nhân (nơi thường ánh xạ toàn bộ RAM vật lý), kẻ tấn công có thể ép `write()` đổ toàn bộ mật khẩu và bộ nhớ của tiến trình khác ra tệp tin!

Khi xử lý xong dịch vụ, nhân thực thi lệnh đặc quyền **`return-from-trap`** (`iret`/`sysret` trên x86, `eret` trên ARM64, `sret` trên RISC-V): phần cứng đồng thời khôi phục thanh ghi từ ngăn xếp nhân, hạ đặc quyền về User Mode và nhảy về câu lệnh ngay sau lệnh `trap` trong chương trình người dùng.

```text
  HỆ ĐIỀU HÀNH (Kernel Mode)        PHẦN CỨNG (Hardware)           TIẾN TRÌNH (User Mode)
  =============================     =============================  ===========================
  [GIAI ĐOẠN 1: KHỞI ĐỘNG - BOOT]
  Khởi tạo Bảng bẫy (Trap Table)
  (lệnh đặc quyền) ---------------> Ghi nhớ địa chỉ trình xử lý
                                    syscall, ngoại lệ...

  [GIAI ĐOẠN 2: THỰC THI - RUN]
  Tạo mục trong bảng tiến trình
  Cấp phát bộ nhớ, nạp chương trình
  Dựng user stack (argc/argv)
  Điền sẵn regs/PC vào kernel stack
  Thực thi return-from-trap ------> Khôi phục regs từ kernel stack
                                    Chuyển sang User Mode
                                    Nhảy tới địa chỉ main() -----> Chạy main()
                                                                   ...
                                                                   Gọi system call
                                    <----------------------------- Thực thi lệnh trap
                                    Lưu regs người dùng -> k-stack
                                    Chuyển sang Kernel Mode
  Xử lý bẫy (Trap Handler) <------- Nhảy vào trap handler theo bảng
  Kiểm tra số hiệu & tham số
  Thực thi dịch vụ syscall
  Thực thi return-from-trap ------> Khôi phục regs từ kernel stack
                                    Chuyển sang User Mode
                                    Nhảy về PC sau lệnh trap ----> Tiếp tục chạy ứng dụng
                                                                   ...
                                                                   return từ main()
                                    <----------------------------- trap (qua stub gọi exit())
  Giải phóng bộ nhớ tiến trình
  Xóa khỏi bảng tiến trình
```

*Hình 1.3 (Hình 6.2 OSTEP): Giao thức Thực thi Trực tiếp Có Giới hạn (LDE) cho quá trình khởi chạy và thực thi System Call.*

---

### Bài toán #2: Đòi lại Quyền Kiểm soát CPU — Hợp tác vs Ngắt Đồng hồ

Ngay cả khi đã khóa chặt mọi thao tác đặc quyền, câu hỏi hóc búa thứ hai vẫn còn đó: **Làm sao HĐH lấy lại CPU từ một tiến trình đang chạy để thực hiện chia sẻ thời gian?**

#### Cách tiếp cận 1: Hợp tác (Cooperative Approach)

Các hệ thống thời kỳ đầu như Xerox Alto hay Mac OS 9 (và các phiên bản sớm của Windows 3.x) tin tưởng rằng tiến trình sẽ cư xử "lịch sự": tiến trình tự nhường quyền điều khiển định kỳ khi gọi lời gọi hệ thống (I/O, mở tệp, gửi mạng) hoặc gọi trực tiếp lời gọi `yield()`. Ngoài ra, nếu tiến trình thực hiện thao tác bất hợp pháp (chia cho 0, truy cập bộ nhớ trái phép), ngoại lệ phần cứng cũng trả quyền về HĐH.

Điểm yếu chí tử của mô hình hợp tác là quá rõ ràng: nếu một tiến trình (do lỗi lập trình hay ác ý) rơi vào một **vòng lặp vô hạn** kiểu `while (1) { /* không gọi syscall */ }` thì HĐH hoàn toàn bất lực vì không bao giờ được chạy lại. Lối thoát duy nhất lúc đó là **khởi động lại máy (reboot)** — dù thú vị thay, như OSTEP ghi chú theo công trình *Microreboot* (Candea et al., OSDI 2004), khởi động lại có kiểm soát lại là một kỹ thuật phục hồi rất hiệu quả trong các cụm máy chủ lớn vì nó đưa phần mềm về trạng thái sạch đã kiểm thử và thu hồi tài nguyên bị rò rỉ.

#### Cách tiếp cận 2: Phi hợp tác — Ngắt Đồng hồ (Timer Interrupt)

Để HĐH nắm quyền chủ động tuyệt đối bất kể ứng dụng hợp tác hay không, phần cứng cung cấp một thiết bị **bộ định thời (timer device)** có thể lập trình để phát ra **ngắt đồng hồ (timer interrupt)** đều đặn sau mỗi $X$ mili-giây (ví dụ mỗi 1 ms đến 10 ms).

Tại thời điểm boot, nhân làm hai thao tác đặc quyền:
1. Đăng ký địa chỉ của **trình xử lý ngắt đồng hồ (timer interrupt handler)** vào Trap Table.
2. **Khởi động bộ định thời (start timer)** (và tương tự, lệnh tắt ngắt cũng là lệnh đặc quyền).

Khi bộ định thời đếm hết chu kỳ, phần cứng cưỡng bức dừng tiến trình đang chạy, lưu trạng thái thanh ghi người dùng của tiến trình đó lên ngăn xếp nhân của nó, nâng lên Kernel Mode và nhảy thẳng vào trình xử lý ngắt đồng hồ. Ngay lập tức, HĐH đã đòi lại được CPU!

---

### Chuyển đổi Ngữ cảnh (Context Switch): Giải phẫu Hai Tầng Lưu Thanh ghi

Khi đã nắm lại CPU (dù qua ngắt đồng hồ hay lời gọi hệ thống bị chặn), **bộ lập lịch (scheduler)** sẽ quyết định: tiếp tục chạy tiến trình hiện tại hay chuyển sang một tiến trình khác (ví dụ từ Tiến trình A sang Tiến trình B). Nếu chọn chuyển đổi, nhân thực thi đoạn mã hợp ngữ tầng thấp mang tên **chuyển đổi ngữ cảnh (context switch)**.

```text
  HỆ ĐIỀU HÀNH (Kernel Mode)        PHẦN CỨNG (Hardware)           TIẾN TRÌNH (User Mode)
  =============================     =============================  ===========================
  [BOOT]
  Khởi tạo Trap Table ------------> Nhớ địa chỉ syscall & timer handler
  Khởi động Timer ----------------> Bắt đầu đếm, ngắt mỗi X ms

  [RUN]                                                            Tiến trình A đang chạy...
                                    <--- [Timer Interrupt nổ!] ---
                                    (TẦNG 1: Phần cứng lưu ngầm)
                                    Lưu user regs(A) -> k-stack(A)
                                    Chuyển sang Kernel Mode
  Timer Interrupt Handler <-------- Nhảy vào trình xử lý ngắt
  Bộ lập lịch chọn chuyển A -> B
  Gọi hàm swtch(&A->ctx, &B->ctx):
    (TẦNG 2: Phần mềm lưu tường minh)
    Lưu kernel regs(A) -> PCB(A)
    Nạp kernel regs(B) <- PCB(B)
    Đổi con trỏ %esp -> k-stack(B)
  Trả về từ swtch() trong ngữ cảnh B
  Thực thi return-from-trap ------> (TẦNG 1: Phần cứng khôi phục)
                                    Nạp user regs(B) <- k-stack(B)
                                    Chuyển sang User Mode
                                    Nhảy tới PC của B -----------> Tiến trình B tiếp tục chạy!
```

*Hình 1.4 (Hình 6.3 OSTEP): Giao thức LDE đầy đủ với Ngắt đồng hồ và Chuyển đổi ngữ cảnh từ Tiến trình A sang Tiến trình B.*

Để thấu hiểu cơ chế chuyển ngăn xếp nhân kỳ diệu này, hãy giải phẫu trực tiếp từng dòng hợp ngữ x86 của hàm `swtch(struct context *old, struct context *new)` trong nhân xv6 (Hình 6.4 OSTEP):

```text
# void swtch(struct context *old, struct context *new);
# Lưu ngữ cảnh thanh ghi nhân hiện tại vào old, sau đó nạp từ new.
.globl swtch
swtch:
    # --- PHẦN 1: Lưu các thanh ghi nhân của tiến trình cũ (old) ---
    movl 4(%esp), %eax      # Lấy con trỏ 'old' (tham số 1) vào %eax
    popl 0(%eax)            # Lấy địa chỉ trả về (old EIP) khỏi đỉnh stack lưu vào old->eip
                            # (lưu ý: popl tự động cộng %esp thêm 4 byte!)
    movl %esp, 4(%eax)      # Lưu con trỏ ngăn xếp nhân cũ (old->esp)
    movl %ebx, 8(%eax)      # Lưu các thanh ghi nhân còn lại
    movl %ecx, 12(%eax)
    movl %edx, 16(%eax)
    movl %esi, 20(%eax)
    movl %edi, 24(%eax)
    movl %ebp, 28(%eax)

    # --- PHẦN 2: Nạp các thanh ghi nhân của tiến trình mới (new) ---
    movl 4(%esp), %eax      # Vì popl đã đẩy %esp lên 4 byte, tham số 2 ('new') nay ở 4(%esp)!
    movl 28(%eax), %ebp     # Khôi phục các thanh ghi từ new->...
    movl 24(%eax), %edi
    movl 20(%eax), %esi
    movl 16(%eax), %edx
    movl 12(%eax), %ecx
    movl 8(%eax), %ebx
    movl 4(%eax), %esp      # <<< KHOẢNH KHẮC ĐỔI NGĂN XẾP NHÂN: chuyển sang k-stack(B)!
    pushl 0(%eax)           # Đẩy địa chỉ trả về (new->eip) lên đỉnh k-stack(B)
    ret                     # Bật new->eip vào %eip -> thoát hàm trong ngữ cảnh Tiến trình B!
```

Quan sát kỹ sự tinh tế trong dòng lệnh thứ 19 (`movl 4(%esp), %eax`): trước khi `popl 0(%eax)` chạy, bố cục trên ngăn xếp là `[0(%esp): return addr]`, `[4(%esp): old]`, `[8(%esp): new]`. Sau lệnh `popl 0(%eax)`, đỉnh `%esp` dịch lên 4 byte, nên `old` nằm ở `0(%esp)` còn **`new` dịch xuống đúng vị trí `4(%esp)`**! Và tại dòng `movl 4(%eax), %esp`, CPU lập tức rời khỏi ngăn xếp nhân của Tiến trình A để chuyển sang ngăn xếp nhân của Tiến trình B — nơi mà ở lần bị ngắt trước đó, Tiến trình B đã dừng ngay trong lời gọi `swtch()`. Lệnh `ret` cuối cùng hoàn tất phép biến hình: lời gọi `swtch()` bắt đầu dưới danh nghĩa Tiến trình A nhưng lại kết thúc trả về dưới danh nghĩa Tiến trình B, để ngay sau đó lệnh `return-from-trap` bung khung `trapframe` trên `k-stack(B)` và đưa B trở lại User Mode!

:::concept Giải phẫu Hai Tầng Lưu/Khôi phục Ngữ cảnh trong LDE
Một trong những nhầm lẫn phổ biến nhất của người học hệ điều hành là đánh đồng hai cấu trúc lưu thanh ghi xảy ra trong một lần chuyển đổi ngữ cảnh. Trên thực tế, LDE luôn thực hiện **hai lần lưu và hai lần khôi phục ở hai tầng hoàn toàn tách biệt**:

| Đặc điểm | Tầng 1: Chuyển chế độ User $\leftrightarrow$ Kernel | Tầng 2: Chuyển đổi ngữ cảnh Nhân A $\leftrightarrow$ Nhân B |
| :--- | :--- | :--- |
| **Tác nhân thực hiện** | **Phần cứng CPU** (tự động, ngầm định khi xảy ra `trap`/ngắt và `return-from-trap`). | **Phần mềm HĐH** (tường minh qua mã hợp ngữ `swtch()`). |
| **Thanh ghi được lưu** | Toàn bộ **thanh ghi người dùng** (PC người dùng, SP người dùng, flags, thanh ghi đa dụng ứng dụng). | Tập **thanh ghi nhân** (callee-saved registers, con trỏ stack nhân `esp`, điểm tiếp tục `eip` trong nhân). |
| **Nơi lưu trữ** | Trên **ngăn xếp nhân riêng** (`k-stack`) của tiến trình dưới dạng cấu trúc `struct trapframe`. | Trong **Khối kiểm soát tiến trình (PCB)** (`struct context` của `struct proc`). |
| **Ý nghĩa kiến trúc** | Đóng băng trạng thái ứng dụng đang chạy ở User Mode để nhân mượn CPU an toàn mà không làm hỏng dữ liệu ứng dụng. | Đóng băng trạng thái thực thi *bên trong nhân* của Tiến trình A (như thể vừa trap từ A) và hoán đổi sang trạng thái *bên trong nhân* của Tiến trình B (như thể vừa trap từ B). |

Chính thiết kế tách đôi này giải quyết triệt để một trường hợp biên tinh tế: **khi tiến trình B được tạo mới hoàn toàn và chưa từng chạy bao giờ**, HĐH chỉ cần dựng sẵn một khung `trapframe` giả trên `k-stack(B)` (chứa địa chỉ `main()` và cờ User Mode) và một `struct context` giả trỏ `eip` tới đoạn mã `return-from-trap`. Khi bộ lập lịch `swtch()` sang B lần đầu tiên, B tự nhiên đi thẳng qua `return-from-trap` và khởi chạy mượt mà hệt như mọi tiến trình từng bị tạm dừng khác!
:::

### Đồng thời trong Nhân và Đo lường Chi phí LDE

Một câu hỏi tự nhiên lập tức nảy sinh: *Điều gì xảy ra nếu trong lúc nhân đang xử lý một lời gọi hệ thống (hoặc đang xử lý một ngắt), một ngắt đồng hồ hay ngắt đĩa khác lại ập tới?* Đây là cửa ngõ dẫn vào trụ cột Đồng thời (Concurrency). Ở mức cơ bản, nhân sử dụng hai chiến lược:
1. **Vô hiệu hóa ngắt (Disable Interrupts)** trong các đoạn găng ngắn của trình xử lý ngắt để ngăn chồng chéo — nhưng tuyệt đối không được tắt ngắt quá lâu kẻo gây **mất ngắt (lost interrupts)** (ví dụ mất gói tin mạng hoặc trễ đồng hồ).
2. **Cơ chế khóa (Locking)** tinh vi để bảo vệ cấu trúc dữ liệu nội bộ (bảng tiến trình, hàng đợi lập lịch, bộ nhớ đệm) nhằm cho phép nhiều lõi CPU cùng thực thi song song bên trong nhân trên hệ thống đa bộ xử lý.

Về mặt hiệu năng, bộ công cụ đo chuẩn nổi tiếng **`lmbench`** (McVoy & Staelin, USENIX 1996) đã lượng hóa trực tiếp chi phí LDE: năm 1996 trên CPU Pentium Pro (P6) 200 MHz chạy Linux 1.3.37, một lời gọi hệ thống tốn khoảng **$4\ \mu\text{s}$** và một lần chuyển đổi ngữ cảnh tốn khoảng **$6\ \mu\text{s}$**. Trên các bộ xử lý 2–3 GHz hiện đại, các con số này giảm xuống dưới mức micro-giây (hàng trăm nano-giây cho syscall và vài micro-giây cho context switch). Tuy nhiên, như John Ousterhout đã cảnh báo trong bài báo kinh điển năm 1990 (*"Why Aren't Operating Systems Getting Faster as Fast as Hardware?"*), nhiều thao tác HĐH bị giới hạn bởi **độ trễ và băng thông bộ nhớ (memory-bound)** — ví dụ chi phí gián tiếp khi chuyển ngữ cảnh làm "nguội" toàn bộ bộ nhớ đệm L1/L2/L3 và TLB của tiến trình cũ — nên tốc độ HĐH không tăng tuyến tính theo xung nhịp CPU.

Để tự tay đo đạc chi phí thực tế trên máy Linux (bài tập đo lường kinh điển cuối Chương 6 OSTEP):
- **Đo chi phí System Call**: Gọi lặp lại hàng triệu lần một "null syscall" như `read(0, NULL, 0)` hoặc `getpid()` (tránh cache của `glibc`), đo tổng thời gian bằng `clock_gettime(CLOCK_MONOTONIC)` hoặc lệnh đếm chu kỳ phần cứng `rdtsc`, rồi chia cho số lần lặp (nhớ hiệu chuẩn độ phân giải của chính hàm đo thời gian trước).
- **Đo chi phí Context Switch (phương pháp `lmbench`)**: Tạo hai tiến trình gắn chặt vào **cùng một lõi CPU** bằng `sched_setaffinity()`, nối chúng bằng **hai đường ống (pipes)** hai chiều. Tiến trình 1 ghi 1 byte vào pipe A rồi chặn đọc trên pipe B; nhân buộc phải chuyển ngữ cảnh sang Tiến trình 2 để đọc pipe A, ghi phản hồi 1 byte vào pipe B rồi chặn đọc lại pipe A. Đo tổng thời gian $N$ vòng đi–về rồi chia cho $2N$ sẽ cho ra chi phí thực của một lần chuyển ngữ cảnh (trừ đi chi phí đọc/ghi pipe).

:::modern2026 Từ `fork/exec` và LDE Cổ điển đến `clone3`, `posix_spawn`, KPTI/Spectre và Container Namespaces | status=evolved
Sau hơn nửa thế kỷ kể từ Unix V6, nền tảng LDE và trừu tượng tiến trình vẫn là xương sống của Linux 6.x và mọi HĐH hiện đại năm 2026, nhưng đã tiến hóa sâu sắc trước áp lực của phần cứng đa lõi, bảo mật vi kiến trúc và điện toán đám mây:

1. **`clone3()` và `posix_spawn()` — Vượt qua giới hạn của `fork()`**:
   - Bên trong nhân Linux, `fork()`, `vfork()` và tạo luồng `pthread_create()` từ lâu đều quy về lời gọi hệ thống tổng quát `clone()`, và nay được nâng cấp lên **`clone3(struct clone_args *cl_args, size_t size)`** (từ Linux 5.3+ và hoàn thiện rộng rãi tới 6.x). `clone3()` khắc phục giới hạn 32-bit cờ của `clone()` cũ, hỗ trợ cấp **PID file descriptor (`CLONE_PIDFD`)** để tránh lỗi tái sử dụng PID (PID reuse race) khi gửi tín hiệu hay chờ tiến trình, cho phép sinh tiến trình trực tiếp vào một nhóm tài nguyên cụ thể (`CLONE_INTO_CGROUP`) một cách nguyên tử, và mở rộng tương thích tiến (extensible struct ABI).
   - Trước thực trạng các ứng dụng lớn (JVM, cơ sở dữ liệu, dịch vụ AI chiếm hàng chục đến hàng trăm GB RAM) gặp nút thắt lớn về sao chép bảng trang và nguy cơ deadlock đa luồng khi gọi `fork()+exec()`, các thư viện chuẩn (`glibc`, `musl`, Rust `std::process`, Go `os/exec`) ngày nay mặc định ưu tiên **`posix_spawn()`** (triển khai dưới tầng thấp bằng `clone(CLONE_VM | CLONE_VFORK)` kèm ngăn xếp riêng tạm thời). Con mượn tạm bảng trang của cha mà không cần nhân bản trang nhớ, thực hiện nhanh các thao tác thiết lập FD/tín hiệu rồi `execve()` ngay lập tức, loại bỏ gần như toàn bộ chi phí mà bài báo *"A fork() in the road"* phê phán.

2. **Chi phí An ninh Vi kiến trúc trên Đường dẫn Syscall (KPTI, Spectre/Meltdown, `vDSO`, `io_uring`)**:
   - LDE truyền thống giả định ranh giới User/Kernel Mode là bức tường sắt với chi phí chuyển chế độ cực rẻ (~50–70 ns nhờ lệnh `syscall`/`sysret` nhanh trên x86-64). Năm 2018, các lỗ hổng thực thi suy đoán **Meltdown** và **Spectre** làm rung chuyển giả định này: kẻ tấn công ở User Mode có thể đọc lén dữ liệu vùng nhân thông qua kênh phụ bộ đệm (cache side-channel) ngay cả khi CPU sau đó hủy lệnh trái phép!
   - Để vá Meltdown, Linux triển khai **KPTI (Kernel Page Table Isolation)**: tách rời hoàn toàn bảng trang User và bảng trang Kernel, buộc mỗi lần `syscall` và `sysret` phải chuyển thanh ghi `CR3` (xả TLB nếu không có hỗ trợ PCID), kết hợp các rào cản phòng thủ Spectre v2 (Retpoline, IBRS/eIBRS, IBPB, BHB clearing) khiến chi phí một lời gọi hệ thống từng vọt lên gấp 3–6 lần (từ ~60 ns lên 200–500+ ns trên các CPU thế hệ cũ).
   - Dù các thế hệ CPU mới (Intel/AMD/ARMv9) đã tích hợp sửa lỗi phần cứng giúp giảm đáng kể gánh nặng KPTI, xu hướng kiến trúc HĐH giai đoạn 2020–2026 vẫn là **tránh hoàn toàn `trap` trên đường dẫn nóng (hot path)**: các syscall chỉ đọc như `gettimeofday()`/`clock_gettime()` được đẩy thẳng xuống không gian người dùng qua **`vDSO` (virtual Dynamic Shared Object)** tốn chỉ ~15–20 ns; còn I/O tốc độ cao chuyển sang **`io_uring`** — cơ chế dùng cặp bộ đệm vòng chia sẻ (submission/completion rings) cho phép gửi hàng nghìn yêu cầu I/O mà chỉ cần rất ít hoặc thậm chí **0 lời gọi hệ thống** (ở chế độ `SQPOLL`).

3. **Container Namespaces & Cgroups v2 — Ảo hóa LDE ở Cấp Hệ thống**:
   - Nếu LDE cổ điển ảo hóa CPU và bộ nhớ cho *từng tiến trình*, thì Linux hiện đại mở rộng cơ chế cách ly ấy thành **container** bằng cách ghép ba thành phần nhân trực giao: **Namespaces** (cô lập góc nhìn của tiến trình về `pid`, cây thư mục `mnt`, ngăn xếp mạng `net`, `ipc`, tên máy `uts`, ánh xạ quyền `user`, `cgroup` và đồng hồ `time`), **Control Groups v2 (`cgroups v2`)** (áp hạn mức cứng và công bằng lên CPU, RAM, I/O đĩa), và **`seccomp-bpf`** (bộ lọc chương trình eBPF ngay tại cửa ngõ bảng bẫy để chặn các số hiệu syscall nguy hiểm). Một container Kubernetes thực chất không phải máy ảo phần cứng mà chỉ là một nhóm tiến trình Linux thông thường chạy trực tiếp trên cùng một nhân thông qua LDE có gia cố!
:::

---

## Tóm tắt Trọng tâm Chương 1

1. **Ba trụ cột của OSTEP**: Ảo hóa (biến tài nguyên vật lý thành tài nguyên ảo dễ dùng), Đồng thời (kiểm soát xen kẽ lệnh không nguyên tử) và Bền vững (lưu trữ an toàn trên đĩa bất chấp mất điện).
2. **Tiến trình & Tách biệt Policy/Mechanism**: Tiến trình được xác định bởi trạng thái máy (không gian địa chỉ, thanh ghi PC/SP/FP, bảng FD mở), lưu trữ trong PCB (`struct proc`), luân chuyển giữa `Running`, `Ready`, `Blocked` (cùng `EMBRYO`, `ZOMBIE`).
3. **Sức mạnh của `fork()` + `exec()` + `wait()`**: Tách việc nhân bản tiến trình khỏi việc nạp ảnh thực thi mới cho phép shell tùy biến môi trường (đóng/mở FD chuyển hướng I/O, nối `pipe()`) mà không phải sửa ứng dụng đích.
4. **Thực thi Trực tiếp Có Giới hạn (LDE)**: Đạt tốc độ thực thi gốc nhưng vẫn giữ toàn quyền kiểm soát bằng hai trụ đỡ phần cứng: (a) **User/Kernel Mode + Trap Table + `trap`/`return-from-trap`** để kiểm soát thao tác đặc quyền, và (b) **Timer Interrupt + Context Switch 2 tầng** (phần cứng lưu `trapframe` lên `k-stack`, phần mềm `swtch()` lưu `context` vào PCB và đổi con trỏ ngăn xếp nhân) để giành lại CPU phi hợp tác.
