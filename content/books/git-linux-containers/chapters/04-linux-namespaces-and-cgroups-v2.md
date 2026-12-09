# Chương 4: 8 Linux Namespaces & Kiến trúc Phân cấp Thống nhất `cgroups v2`

Ở Chương 3, ta đã học cách chuyển gốc cây thư mục bằng `pivot_root` và thu hẹp đặc quyền của một tiến trình bằng Capabilities và `seccomp-bpf`. Tuy nhiên, nếu mới dừng ở đó, tiến trình bên trong vẫn nhìn thấy toàn bộ danh sách tiến trình của máy chủ trong `ps`, vẫn thấy chung card mạng `eth0` và cổng TCP `80/443`, và vẫn có thể tiêu thụ sạch 100% RAM và CPU làm sập toàn bộ máy chủ.

Chương 4 giải phẫu **cặp song sinh kiến trúc** hoàn thiện khả năng cô lập của Linux Container:
1. **8 Linux Namespaces:** Ảo hóa *góc nhìn* của tiến trình đối với tài nguyên toàn cục của nhân (bạn *nhìn thấy gì*).
2. **`cgroups v2` Unified Hierarchy:** Kế toán và cưỡng chế *hạn mức phần cứng* thực tế (bạn *được phép tiêu thụ bao nhiêu*).

---

## 4.1. Kiến trúc Nội tại của 8 Linux Namespaces (`nsproxy`, `unshare` & `setns`)

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy tưởng tượng một tòa chung cư lớn sử dụng chung một hệ thống điện, nước và kết cấu móng (nhân Linux duy nhất). Thay vì đập đi xây 10 căn nhà biệt lập tốn kém (10 máy ảo VM), chủ đầu tư lắp đặt 10 bộ đồng hồ đo riêng và vách ngăn cách âm thông minh: mỗi hộ dân mở cửa chỉ thấy hành lang căn hộ của mình, chỉ nghe chuông cửa nhà mình, và danh bạ điện thoại nội bộ của nhà nào cũng đánh số từ phòng `1` trở đi.

Trong nhân Linux, cơ chế vách ngăn góc nhìn đó chính là **Linux Namespaces**. Mọi tiến trình (`struct task_struct`) đều mang một con trỏ tới cấu trúc **`struct nsproxy`** (cộng thêm trường `cred->user_ns` nằm trong thông tin chứng thực của tiến trình). Mỗi khi tiến trình gọi syscall tra cứu một tài nguyên toàn cục — như đọc `getpid()`, mở socket mạng, kiểm tra `gethostname()` hoặc duyệt bảng tiến trình `/proc` — nhân Linux **không đọc bảng toàn cục duy nhất nữa mà định tuyến truy vấn qua namespace đang gắn trên tiến trình đó**.

### Lớp 2 — Giải phẫu Đầy đủ 8 Loại Namespaces, `/proc/<pid>/ns/*` & Cơ chế `unshare`/`setns`

Tính đến nhân Linux 6.x năm 2026, Linux hỗ trợ chính xác **8 loại Namespace**. Toàn bộ thông tin namespace hiện hành của một tiến trình nằm tại các liên kết ảo trong `/proc/<pid>/ns/`:

```text
  task_struct (Tiến trình)
     ├── cred->user_ns  ──────────────────────▶ user:[4026532889]
     └── nsproxy ──▶ ┌── mnt_ns   ───────────▶ mnt:[4026532890]
                     ├── pid_ns_for_children ─▶ pid:[4026532891]
                     ├── net_ns   ───────────▶ net:[4026532892]
                     ├── ipc_ns   ───────────▶ ipc:[4026532893]
                     ├── uts_ns   ───────────▶ uts:[4026532894]
                     ├── cgroup_ns ──────────▶ cgroup:[4026532895]
                     └── time_ns  ───────────▶ time:[4026532896]
```

Bảng chi tiết dưới đây phân tích chính xác cờ nhân, hành vi cô lập và những **đặc thù sống còn** của từng loại trong 8 namespaces:

| Loại NS | Cờ `clone` / `unshare` | Tài nguyên Cô lập | Đặc thù Kỹ thuật & Bẫy Thực tế Cần Tránh |
| :--- | :--- | :--- | :--- |
| **`mnt`** | `CLONE_NEWNS` *(ra đời 2002)* | Bảng điểm gắn hệ thống tệp (`mount table`). | Cờ mang tên `NEWNS` vì năm 2002 chỉ có duy nhất mount namespace! Phải đặt `MS_PRIVATE` ngay lập tức để ngăn sự kiện mount/umount rò rỉ ra host. |
| **`pid`** | `CLONE_NEWPID` | Bảng số hiệu tiến trình (`PID 1..N`). | **Có tính phân cấp lồng nhau (nested):** Host vẫn thấy tiến trình con ở một PID thật khác; tiến trình con đầu tiên trở thành **`PID 1`** trong container! |
| **`net`** | `CLONE_NEWNET` | Giao diện mạng (`lo`, `eth0`), bảng IP/routing, cổng TCP/UDP, bảng `nftables`/`iptables`, socket UNIX trừu tượng. | Khi mới tạo chỉ có duy nhất giao diện `lo` ở trạng thái **`DOWN`** — bắt buộc kích hoạt `lo` và cắm `veth` pair (Ch.05) mới có kết nối ra ngoài. |
| **`ipc`** | `CLONE_NEWIPC` | Hàng đợi thông điệp POSIX/SysV, Semaphore arrays và Shared Memory (`/dev/shm` hoặc `shmget`). | Ngăn container A đọc trộm vùng nhớ dùng chung SysV `shm_id` của container B hoặc của máy chủ host. |
| **`uts`** | `CLONE_NEWUTS` | `hostname` và NIS `domainname` (`uname -n`). | Cho phép container đặt tên máy riêng (ví dụ `web-pod-01`) thông qua `sethostname()` mà không sửa hostname thật của máy chủ. |
| **`user`** | `CLONE_NEWUSER` | Bảng ánh xạ `UID`/`GID` và phạm vi **Capabilities**. | Cho phép **user không đặc quyền** tạo namespace mới và nắm toàn bộ Capabilities *chỉ bên trong namespace đó*, ánh xạ `UID 0` ảo sang `UID 100000+` ngoài host. |
| **`cgroup`** | `CLONE_NEWCGROUP` | Góc nhìn đường dẫn gốc trong `/proc/self/cgroup` và `/sys/fs/cgroup`. | Ẩn đường dẫn thật (ví dụ `/kubepods/burstable/pod123`) thành `/` bên trong container, chống rò rỉ thông tin cấu trúc hạ tầng host. |
| **`time`** | `CLONE_NEWTIME` *(Linux 5.6+)* | Độ lệch đồng hồ `CLOCK_MONOTONIC` và `CLOCK_BOOTTIME`. | Cho phép chỉnh thời gian uptime giả lập (hữu ích khi khôi phục container checkpoint CRIU hoặc kiểm thử hết hạn phiên). |

:::concept 3 Cơ chế Phải Hiểu Thấu: PID 1 Semantics, UserNS UID Mapping & `unshare` vs `setns`
1. **Nghịch lý `PID 1` và Bẫy `unshare --pid`:**
   - Một tiến trình đang chạy **không bao giờ tự đổi PID của chính nó** được (vì mọi cấu trúc theo dõi cha/con trong nhân đã gắn chết với PID hiện tại). Do đó `unshare(CLONE_NEWPID)` chỉ thay đổi trường `pid_ns_for_children`: **chính shell gọi `unshare` vẫn ở PID namespace cũ**, chỉ có **tiến trình con sinh ra sau `fork()`** mới bước vào PID namespace mới và mang **`PID 1`** (đó là lý do lệnh CLI bắt buộc phải truyền kèm cờ `--fork`!).
   - Tại sao container hay bị treo khi bạn bấm `Ctrl+C` (`SIGINT`) hoặc `docker stop` (`SIGTERM`), và tại sao tiến trình con kết thúc lại biến thành hàng loạt **`<defunct>` (Zombie)**? Vì trong nhân Linux, **`PID 1` được bảo vệ đặc biệt: nhân từ chối giao các tín hiệu mặc định gây chết tiến trình (`SIGTERM`, `SIGINT`) nếu PID 1 không tự đăng ký hàm bắt signal (signal handler)**! Hơn nữa, mọi tiến trình mồ côi khi cha mất đều được chuyển giao về `PID 1` — nếu bạn chạy thẳng ứng dụng Node.js/Python làm `PID 1` mà nó không gọi `waitpid(-1, ..., WNOHANG)`, các tiến trình con chết đi sẽ biến thành Zombie vĩnh viễn. Giải pháp chuẩn: dùng trình khởi tạo siêu nhẹ như **`tini`** hoặc **`catatonit`** (`docker run --init`) làm `PID 1`!
2. **Toán học Ánh xạ trong `User Namespace` (`uid_map` / `gid_map`):**
   Khi tạo một User Namespace mới, tiến trình con ban đầu nhìn thấy mọi tệp thuộc về `nobody` (`65534`) vì chưa có bảng ánh xạ. Tiến trình cha (hoặc chính nó với một dòng hợp lệ duy nhất của user hiện tại) ghi vào tệp `/proc/<pid>/uid_map` và `gid_map` định dạng `<ID_trong_NS> <ID_ngoai_Host> <So_luong>`:
   ```text
   # Bên trong /proc/18423/uid_map:
   0   100000   65536
   ```
   Dòng cấu hình trên thiết lập một phép tịnh tiến tuyến tính: `UID 0` (`root`) trong container tương ứng chính xác với **`UID 100000`** ngoài host, `UID 1` là `100001`, cho đến `UID 65535` là `165535` (tổng 65.536 ID!). Nhờ vậy, nếu container bị kẻ tấn công chiếm quyền `root` và bằng cách nào đó viết ra tệp trên hệ thống tệp host, tệp đó chỉ mang chủ sở hữu `100000` — hoàn toàn bất lực trước mọi tệp hệ thống thuộc `UID 0` thật của máy chủ! *(Lưu ý: để ánh xạ hơn 1 UID mà không phải root thật, hệ điều hành dùng bộ công cụ setuid `newuidmap`/`newgidmap` đọc từ `/etc/subuid` và `/etc/subgid`.)*
3. **Phân biệt `unshare(2)` và `setns(2)`:**
   - **`unshare(flags)`:** Tách tiến trình đang chạy ra khỏi namespace chung của cha để tạo **một (hoặc nhiều) namespace mới** (dùng khi khởi tạo container).
   - **`setns(fd, nstype)`:** Mở file descriptor tới `/proc/<target_pid>/ns/<type>` (hoặc nhận `pidfd` từ `pidfd_open(target_pid, 0)`) và **bước vào đúng namespace đang sống của container đó**! Đây chính xác là cơ chế bên dưới lệnh **`docker exec -it <container> bash`**: tiến trình `bash` mới không tạo container mới, mà gọi `setns()` lần lượt cho `ipc`, `uts`, `net`, `pid`, `mnt`, `cgroup`, `user` để nhảy vào cùng không gian với `PID 1` của container đang chạy! *(Lưu ý: một tiến trình đã tạo nhiều OS threads — như Go runtime bình thường — sẽ bị nhân **từ chối `setns(CLONE_NEWUSER)` với lỗi `EINVAL`**; đó là lý do `runc` viết bằng Go phải nhúng đoạn code C `nsenter` chạy ở giai đoạn khởi động trình liên kết động trước khi Go runtime bật goroutine threads!)*
:::

Hãy tự tay kiểm chứng `setns` bằng công cụ dòng lệnh `nsenter(1)` ngay trên Linux:

```bash
# Terminal 1: Khởi chạy 1 container giả lập ngầm giữ nguyên sleep 300 trong User+PID+UTS namespace mới
unshare --user --map-root-user --pid --fork --uts -- sleep 300 &
TARGET_PID=$!

# Kiểm tra PID thật của tiến trình con bên trong namespace (nằm dưới tiến trình unshare)
CHILD_PID=$(pgrep -P "$TARGET_PID")
echo "Host PID of container init = $CHILD_PID"

# Terminal / dòng kế tiếp: Nhảy vào đúng namespace của tiến trình đang chạy bằng nsenter (gọi setns)
nsenter --target "$CHILD_PID" --user --pid --uts -- bash -c '
  hostname my-mini-box
  echo "Inside container: hostname=$(hostname), PID=$$, UID=$(id -u)"
'
kill "$TARGET_PID"
```

### Lớp 3 — Đánh giá 2026: Ranh giới Bảo mật `User Namespace` & Pod Isolation

Trong giai đoạn 2022–2026, cộng đồng bảo mật nhân Linux ghi nhận một nghịch lý quan trọng liên quan đến **Unprivileged User Namespaces**:
- Khi một user bình thường (`UID 1000`) tạo `CLONE_NEWUSER`, nhân Linux cấp cho họ **`CAP_SYS_ADMIN` ảo bên trong namespace mới**. Mặc dù quyền này bị chặn trước tài nguyên host, nó lại mở khóa quyền gọi hàng loạt syscall cấu hình mạng (`netfilter`/`nf_tables`), hệ thống tệp (`overlayfs`, `io_uring`) vốn trước đây chỉ dành cho root — biến `user_namespaces` trở thành con đường phổ biến nhất để khai thác lỗi leo thang đặc quyền nhân (LPE CVEs)!
- Vì vậy, từ Ubuntu 24.04 LTS trở đi tới năm 2026, các bản phân phối mặc định bật chính sách **`kernel.apparmor_restrict_unprivileged_userns = 1`**: tiến trình không đặc quyền vẫn dùng được `userns` cho Podman/Docker rootless hoặc trình duyệt (Firefox/Chrome sandbox), nhưng các binary lạ chưa nằm trong profile AppArmor tin cậy sẽ bị chặn cấp phát full capabilities trong userns.
- Ngược lại, trong **Kubernetes 1.33+ (2025–2026)**, tính năng **User Namespaces cho Pod (`hostUsers: false`)** đã chính thức đạt trạng thái **GA (Generally Available)** — giúp hàng nghìn Pod trên cùng một node chia tách dải UID/GID hoàn toàn độc lập, khắc phục triệt để các CVE thoát container kinh điển như ghi đè binary hệ thống hay lạm dụng quyền `CAP_NET_RAW`.

---

## 4.2. `cgroups v2` Unified Hierarchy: Kiểm soát CPU, RAM, PIDs & Áp lực PSI

### Lớp 1 — Bài toán & Trực giác Thực tế

8 Namespaces chỉ che mắt tiến trình khỏi hàng xóm, chứ **không hề giới hạn lượng tài nguyên vật lý** mà tiến trình đó tiêu thụ. Nếu một container chạy `while(1) malloc(100MB)` hoặc `while(1) fork()`, nó sẽ nhanh chóng nuốt trọn RAM vật lý, cạn bảng tiến trình toàn máy chủ (`PID max`) và đánh sập toàn bộ các container khác trên cùng node (*Noisy Neighbor Problem*).

Nhiệm vụ chia phần, bóp băng thông và đo lường tài nguyên phần cứng thuộc về **`cgroups` (Control Groups)** — hệ thống phân cấp cây thư mục ảo do nhân Linux cung cấp tại `/sys/fs/cgroup`.

### Lớp 2 — Giải phẫu Kiến trúc `cgroups v2`: Cây Hợp nhất, Các Bộ điều khiển & PSI

#### A. Tại sao `cgroups v1` Chết yểu và `cgroups v2` Lên ngôi?
Trong thiết kế **`cgroups v1`** cũ kỹ (2007), mỗi bộ điều khiển tài nguyên (`cpu`, `memory`, `blkio`, `pids`) tự tạo **một cây thư mục tách rời nhau** (`/sys/fs/cgroup/cpu/...`, `/sys/fs/cgroup/memory/...`). Điều này gây ra thảm họa kiến trúc: cùng một tiến trình có thể nằm ở nhánh `/A` trong cây `memory` nhưng lại nằm ở nhánh `/B` trong cây `blkio`! Khi nhân Linux ghi đệm bộ nhớ (*Buffered I/O / Page Cache Writeback*) từ RAM xuống ổ đĩa, tầng I/O **không thể biết** trang RAM bẩn đó thuộc cgroup `memory` nào để trừ đúng định mức băng thông đĩa!

**`cgroups v2`** (ổn định từ Linux 4.5, bắt buộc rộng rãi từ 2022–2026) giải quyết triệt để bằng **Cây Phân cấp Thống nhất Duy nhất (Unified Hierarchy)**: chỉ có **một cây thư mục duy nhất** tại `/sys/fs/cgroup`, một tiến trình tại một thời điểm chỉ thuộc về **đúng một nút cgroup duy nhất**, và mọi bộ điều khiển (`cpu`, `memory`, `io`, `pids`, `cpuset`) đều bám vào cùng một nút đó!

Ngoài ra, `cgroups v2` áp đặt một bất biến cốt lõi: **Quy tắc Không Tiến trình Nội bộ (No Internal Process Constraint)** — một thư mục cgroup *không thể đồng thời chứa tiến trình trực tiếp trong `cgroup.procs` và phân phối tài nguyên xuống các thư mục con* (trừ nút gốc `/`). Các tiến trình luôn phải nằm ở các **nút lá (leaf nodes)**, còn các nút cha chỉ bật quyền truyền bộ điều khiển xuống dưới qua tệp **`cgroup.subtree_control`**:

```text
  Cây Unified Hierarchy (/sys/fs/cgroup) tuân thủ No Internal Process Constraint:
  /sys/fs/cgroup/
  ├── cgroup.controllers         (chứa: cpuset cpu io memory hugetlb pids rdma misc)
  ├── cgroup.subtree_control     (+cpu +memory +io +pids -> truyền xuống lớp con)
  └── mycontainers.slice/        (Nút trung gian: cgroup.procs BẮT BUỘC RỖNG!)
      ├── cgroup.subtree_control (+cpu +memory +io +pids)
      ├── api-pod/               (Nút lá: chứa PIDs thực tế)
      │   ├── cgroup.procs       (ghi PID vào đây để gắn tiến trình vào cgroup)
      │   ├── cpu.max            ("50000 100000" -> giới hạn 0.5 vCPU)
      │   ├── cpu.weight         ("100" -> trọng số 1..10000)
      │   ├── memory.high        ("419430400" -> 400 MiB mềm: throttle & reclaim)
      │   ├── memory.max         ("536870912" -> 512 MiB cứng: OOM Killer)
      │   ├── pids.max           ("128" -> tối đa 128 tiến trình/luồng)
      │   └── memory.pressure    (PSI: some avg10=... full avg10=...)
      └── worker-pod/            (Nút lá khác)
```

Hãy giải phẫu chính xác 4 bộ điều khiển trọng yếu nhất trong thực chiến sản xuất:

1. **Bộ nhớ (`memory` controller — `memory.high`, `memory.max`, `memory.oom.group`):**
   - **`memory.high` (Ngưỡng mềm / Điều tiết thông minh):** Khi mức RAM sử dụng chạm `memory.high`, nhân Linux **chưa giết tiến trình ngay** mà kích hoạt **throttling** (làm chậm cấp phát trang) và ép tiến trình tự chạy thu hồi trang cache/swap (*direct reclaim*). Đây là tín hiệu vàng giúp ứng dụng giảm tốc thay vì chết đột ngột.
   - **`memory.max` (Ngưỡng cứng / OOM Kill):** Khi mức RAM (bao gồm cả bộ nhớ ẩn *Anon/RSS* lẫn *Page Cache* do cgroup đó tạo ra!) chạm `memory.max` và không thể thu hồi thêm (hoặc `memory.swap.max = 0`), nhân kích hoạt **cgroup OOM Killer** (tín hiệu `SIGKILL` — Exit Code `137`). Nếu bật **`memory.oom.group = 1`**, nhân giết sạch **toàn bộ tiến trình** trong cgroup đó cùng lúc thay vì chỉ giết một worker con làm hệ thống rơi vào trạng thái sống dở chết dở!
   - *(Cạm bẫy kinh điển: Trong cgroups, dung lượng tệp bạn đọc từ đĩa vào Page Cache cũng tính vào `memory.current`! Tuy nhiên khi sắp chạm `memory.max`, page cache sạch sẽ tự động bị đẩy ra trước khi tính tới OOM).*
2. **CPU (`cpu` controller — `cpu.max` vs `cpu.weight` & Bẫy CPU Throttling):**
   - **`cpu.weight` (1..10000, mặc định `100`):** Chỉ có tác dụng **khi CPU máy chủ đang tranh chấp (contention)** — chia tỷ lệ thời gian CPU tương đối (ví dụ container A có `weight=200` và B có `weight=100` cùng chạy hết ga trên 1 lõi thì A nhận 66,7%, B nhận 33,3%; nếu B nhàn rỗi, A được dùng 100%!).
   - **`cpu.max` (`"<quota> <period>"` tính bằng micro-giây µs, period mặc định `100000` µs = 100 ms):** Giới hạn **trần tuyệt đối** bất kể máy chủ có rảnh hay không! Ví dụ `50000 100000` nghĩa là trong mỗi chu kỳ **100 ms**, tổng thời gian CPU của mọi luồng cộng lại tối đa là **50 ms** (tức 0.5 vCPU).
   - **Bẫy CPU Throttling trên Ứng dụng Đa luồng:** Giả sử server có 8 lõi CPU và bạn đặt `cpu.max = "100000 100000"` (= 1 vCPU). Nếu một ứng dụng Java/Go chạy **8 luồng song song cùng lúc**, cả 8 luồng chỉ mất **12,5 ms thời gian thực** để đốt sạch toàn bộ $8 \times 12{,}5\text{ ms} = 100\text{ ms}$ hạn mức của cả chu kỳ! Ngay tại mili-giây thứ `12,5`, nhân Linux **đóng băng toàn bộ cả 8 luồng suốt 87,5 ms còn lại** cho tới kỳ 100 ms tiếp theo — làm độ trễ đuôi $p99$ của API tăng vọt lên hàng trăm mili-giây dù biểu đồ CPU trung bình báo chỉ dùng 100% của 1 core! Đó là lý do nhiều hệ thống nhạy độ trễ giảm `period` xuống `10000` µs (10 ms) hoặc bỏ `cpu.max` mà chỉ dùng `cpu.weight`.
3. **Số lượng Tiến trình/Luồng (`pids` controller — `pids.max`):**
   - Trong Linux, mỗi thread (`pthread_create`) cũng tiêu tốn một `task_struct` và một slot PID trong bảng nhân. Đặt `pids.max = 256` sẽ chặn đứng tức thì một vụ **fork bomb** (`:(){ :|:& };:`) ngay trong kernel: lời gọi `fork()`/`clone()` thứ 257 lập tức nhận lỗi **`EAGAIN`** (*Resource temporarily unavailable*), không để ảnh hưởng tới bất kỳ dịch vụ nào khác trên máy chủ!
4. **PSI — Pressure Stall Information (`cpu.pressure`, `memory.pressure`, `io.pressure`):**
   - Một bước nhảy vọt của `cgroups v2` so với v1 là tích hợp thẳng bộ đo **PSI** (do nhóm Facebook/Meta phát triển và đưa vào nhân từ Linux 4.20). Thay vì đoán mò *"RAM đầy 85% có sao không?"*, PSI đo **chính xác phần trăm thời gian trong 10s, 60s và 300s vừa qua mà các tiến trình bị chặn không chạy được vì thiếu tài nguyên**:

```text
  $ cat /sys/fs/cgroup/mycontainers.slice/api-pod/memory.pressure
  some avg10=12.40 avg60=5.12 avg300=1.05 total=48192011
  full avg10=2.35 avg60=0.80 avg300=0.12 total=9210443
```

   - **`some`**: Tỷ lệ thời gian có **ít nhất một** luồng trong cgroup bị đình trệ vì chờ memory reclaim/swap/CPU/IO (ứng dụng vẫn chạy nhưng chậm dần).
   - **`full`**: Tỷ lệ thời gian **TOÀN BỘ** các luồng trong cgroup đều bị đóng băng không thể làm gì khác vì chờ tài nguyên (dấu hiệu sắp treo cứng — **thrashing** nghiêm trọng!).

Thực hành dựng một nhánh `cgroups v2` trực tiếp bằng lệnh vỏ (yêu cầu quyền root trên Linux host hỗ trợ cgroup v2):

```bash
# Tạo nhóm cgroup v2 cho một sandbox container và thiết lập định mức
CG_DIR="/sys/fs/cgroup/sandbox_demo"
sudo mkdir -p "$CG_DIR"

# Bật các controller cần thiết ở thư mục cha (/sys/fs/cgroup) nếu chưa bật
echo "+cpu +memory +pids" | sudo tee /sys/fs/cgroup/cgroup.subtree_control >/dev/null

# Giới hạn: 0.5 vCPU (50ms / 100ms), 128 MiB cứng (100 MiB mềm), tối đa 32 tiến trình
echo "50000 100000"        | sudo tee "$CG_DIR/cpu.max" >/dev/null
echo "$((100 * 1024*1024))" | sudo tee "$CG_DIR/memory.high" >/dev/null
echo "$((128 * 1024*1024))" | sudo tee "$CG_DIR/memory.max" >/dev/null
echo "32"                  | sudo tee "$CG_DIR/pids.max" >/dev/null

# Gắn chính tiến trình con vào cgroup và chạy thử
sudo bash -c "echo \$\$ > '$CG_DIR/cgroup.procs'; exec python3 -c 'import time; print(\"Running inside cgroup v2!\"); time.sleep(1)'"

# Đọc thống kê throttling và áp lực PSI
grep -E "nr_throttled|throttled_usec" "$CG_DIR/cpu.stat"
cat "$CG_DIR/memory.pressure"
sudo rmdir "$CG_DIR"
```

### Lớp 3 — Đánh giá 2026: Khai tử `cgroups v1`, `systemd-oomd` & Runtime Tự Nhận thức

:::modern2026 Chuẩn Hóa `cgroups v2`, PSI & Pod User Namespaces Năm 2026 | status=evolved
Đến năm 2026, hệ sinh thái hạ tầng Linux đã hoàn tất cuộc chuyển dịch sang kiến trúc hợp nhất:
1. **Khai tử hoàn toàn `cgroups v1`:** Các bản phân phối Linux lớn (Ubuntu 24.04+, Debian 13, RHEL 9–10) và **Kubernetes 1.31–1.35+** vận hành thuần `cgroups v2` (`/sys/fs/cgroup`), giải quyết triệt để lỗi sai lệch kế toán page cache writeback giữa bộ điều khiển bộ nhớ và I/O.
2. **Phòng thủ chủ động với `systemd-oomd` & PSI:** Thay vì đợi bộ nhớ cạn kiệt mới kích hoạt OOM Killer gây treo node, `systemd-oomd` đọc trực tiếp **`memory.pressure` (`some`/`full`)** để thu hồi sớm ngay khi áp lực đình trệ vượt ngưỡng.
3. **Runtime Ngôn ngữ Tự Nhận thức & K8s Pod UserNS:** JVM 21/25, .NET 8–10, Go 1.25+ (`GOMEMLIMIT` và `GOMAXPROCS` tự đọc quota) và Node.js đọc thẳng `cpu.max`/`memory.max` thay cho `/proc/meminfo` host; song hành với **Kubernetes Pod User Namespaces (`hostUsers: false` GA ở K8s 1.33+)** giúp cô lập dải UID/GID giữa mọi Pod trên cùng một node.
:::

---

Với bộ 8 Namespaces (cô lập góc nhìn) và `cgroups v2` (giới hạn tài nguyên), ta đã tạo được một "vỏ bọc tiến trình hoàn hảo". Nhưng ứng dụng bên trong cần một hệ thống tệp phân lớp gọn nhẹ (`ubuntu` + `python` + `app`) và kết nối mạng ra ngoài thế giới. Hãy tiến tới **Chương 5: Hệ thống Tệp Lớp `OverlayFS`, Ảnh OCI & Mạng Container (`veth` · `bridge` · NAT)**.
