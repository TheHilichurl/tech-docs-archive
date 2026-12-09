# Chương 0: Bức tranh Đầu–Cuối & Lộ trình Từ Git DAG đến Linux Container

Hầu hết lập trình viên bắt đầu sự nghiệp bằng cách gõ những câu lệnh quen thuộc hàng ngày: `git commit`, `git rebase`, `docker build`, `docker run`. Cả hai bộ công cụ này thường bị dạy như hai mảnh ghép rời rạc: một bên là "công cụ lưu lịch sử mã nguồn", bên kia là "hộp đen đóng gói ứng dụng". Thế nhưng, khi bóc tách xuống tầng byte trên đĩa và cấu trúc dữ liệu bên trong nhân Linux, bạn sẽ phát hiện ra một sự thật đầy bất ngờ: **Git và Container được xây trên cùng một triết lý kiến trúc cốt lõi**.

Cả hai đều là sự kết hợp giữa **Kho lưu trữ Định địa chỉ Theo Nội dung bất biến (Content-Addressable Storage — CAS)** và cơ chế **Sao chép khi Ghi (Copy-on-Write — CoW)**, chỉ khác nhau ở **ranh giới thực thi**:
- **Git** chụp lại ảnh tĩnh của cây thư mục mã nguồn thành một đồ thị có hướng không chu trình (**Merkle DAG**), tách biệt kho dữ liệu bất biến (`.git/objects`) khỏi các con trỏ biến đổi linh hoạt (`index`, `HEAD`, `refs`).
- **Linux Container** sử dụng chính mô hình phân lớp bất biến băm SHA-256 (**OCI Image Layers** + **OverlayFS**) để cấp phát hệ thống tệp gốc, rồi dùng các nguyên thủy nhân Linux (`clone`, **8 Namespaces**, **`cgroups v2`**, **`pivot_root`**, **Capabilities**, **`seccomp-bpf`**, **`veth`/`bridge`**) để giam một tiến trình Linux bình thường vào một "vũ trụ thu nhỏ" có ranh giới tài nguyên và bảo mật rõ ràng.

---

## 1. Hành trình Đầu–Cuối: Từ Một Tệp Mã Nguồn đến Tiến Trình Container Đang Chạy

Để hình dung toàn bộ sợi dây liên kết xuyên suốt cuốn sách, hãy theo dấu một vòng đời hoàn chỉnh: một kỹ sư viết tệp `app.py` (25 byte: `print('hello container')\n`), lưu vào Git, đóng gói thành OCI Image và khởi chạy thành một tiến trình cô lập trên máy chủ Linux.

```text
  [1. MÃ NGUỒN & GIT DAG]                        [2. ẢNH ĐÓNG GÓI OCI]
  app.py (25 bytes)                              rootfs.tar (layer 1..N)
     │                                              │ sha256(tar) = diff_id
     ▼ zlib("blob 25\0" + data)                     ▼ tar.gz + JSON Manifest
  blob: 22418d9d074b... (bất biến)               OCI Image Registry (CAS)
     │                                              │
     ▼ tree entry + commit parent                   ▼ pull & unpack read-only
  tree: 2f207b2b... ──▶ commit: cf25d9da...      lowerdir = l3:l2:l1 (RO)
     │                                              │ + upperdir (RW) + workdir
     │ .git/index + HEAD + reflog                   ▼ OverlayFS Union Mount
  Working Tree (nơi bạn sửa code)                merged/ (new_root cho container)
                                                    │
  ┌─────────────────────────────────────────────────┘
  ▼
  [3. KHỞI TẠO TIẾN TRÌNH CONTAINER TRONG NHÂN LINUX]
  clone3(CLONE_NEWNS | CLONE_NEWPID | CLONE_NEWNET | CLONE_NEWUSER | ...)
     ├──▶ Gắn PID vào /sys/fs/cgroup/mybox/cgroup.procs (cpu.max, memory.max, pids.max)
     ├──▶ Thiết lập mạng: veth0 (netns container) <──> veth-h (bridge cni0) ──▶ NAT
     ├──▶ Chuyển gốc cây thư mục: pivot_root(merged, put_old) + umount2(MNT_DETACH)
     ├──▶ Khóa quyền hạn: Drop CapBnd + nạp seccomp-bpf + remount /proc
     └──▶ execve("/usr/bin/python3", ["app.py"])  ==>  PID 1 bên trong, PID 18423 trên Host!
```

Nhìn vào sơ đồ trên, bạn có thể rút ra **Mô hình Tư duy (Mental Model) 4 Tầng** giúp không bao giờ bị lạc trong mê cung công cụ DevOps hiện đại:

1. **Tầng Bất biến & Kiểm chứng Toàn vẹn (Immutable Content Layer):** Mọi dữ liệu gốc — từ một tệp mã nguồn trong `.git/objects/` đến một tầng hệ điều hành (`ubuntu:24.04`) trong OCI Image — đều **không bao giờ bị sửa trực tiếp tại chỗ**. Thay vào đó, chúng được băm mật mã (SHA-1/SHA-256). Nếu một bit thay đổi, mã băm thay đổi, tạo thành một đối tượng mới hoàn toàn.
2. **Tầng Hợp nhất & Chỉ mục Biến đổi (Mutable Overlay / Staging Layer):** Vì không ai làm việc nổi nếu mỗi lần sửa một chữ phải sao chép toàn bộ thư mục hàng gigabyte, cả Git và Container đều dùng một lớp trung gian mỏng nhẹ:
   - Git dùng **`.git/index`** (bảng chỉ mục nhị phân) kết hợp cây thư mục làm việc để theo dõi thay đổi trước khi đóng thành `tree`/`commit` mới.
   - Container dùng **`OverlayFS`** ghép các tầng `lowerdir` chỉ-đọc với một tầng `upperdir` đọc-ghi; mọi thay đổi chỉ sao chép tệp cần sửa lên `upperdir` (**Copy-Up**) hoặc đặt ký hiệu che khuất (**Whiteout**).
3. **Tầng Ảo hóa Góc nhìn Nhân (Visibility & Boundary Layer):** Nhân Linux giữ các bảng toàn cục (bảng tiến trình, bảng định tuyến mạng, cây mount, bảng UID/GID). Thay vì chạy một kernel thứ hai nặng nề, cơ chế **`Namespaces`** gắn thêm bộ lọc lên `task_struct` để tiến trình chỉ nhìn thấy phần thế giới thuộc về nó, còn **`pivot_root`** cắt đứt đường nhìn ngược ra cây thư mục máy chủ.
4. **Tầng Định mức Tài nguyên & Chốt chặn An ninh (Accounting & Enforcement Layer):** Nhìn thấy riêng thôi chưa đủ; tiến trình cô lập vẫn chia sẻ chung CPU, RAM, I/O và lời gọi hệ thống (`syscall`) của nhân máy chủ. **`cgroups v2`** bóp chặt hạn mức phần cứng, trong khi **Capabilities** và **`seccomp-bpf`** cắt gọt quyền lực của `root` xuống mức tối thiểu.

> **Gợi ý liên kết kiến thức:** Nếu bạn chưa quen cú pháp pipeline, biến môi trường hay chuyển hướng dòng nhập/xuất trên terminal Linux, hãy đọc qua chương nhập môn của tài liệu **Shell Scripting (`lang-shell-bash-pwsh`, Ch.00)** trước khi gõ các kịch bản tự động hóa phức tạp. Tài liệu này sẽ không lặp lại cú pháp Bash cơ bản mà đi thẳng vào cơ chế nội tại của Git và nhân Linux.

---

## 2. Bản đồ Kiến thức Toàn Sách (`Ch.01` → `Ch.06`)

Mỗi chương trong tài liệu này giải quyết dứt điểm một mảnh ghép trong bức tranh tổng thể trên, theo đúng trình tự từ cấu trúc tĩnh trên đĩa tới tiến trình đang chạy trong RAM và hạ tầng sản xuất năm 2026:

| Chương | Trụ cột Kiến thức | Câu hỏi Thực tế được Giải mã | Kỹ năng Thực chiến Thu được |
| :--- | :--- | :--- | :--- |
| **Ch.01** | **Kho đối tượng `.git/objects` & Packfile** | Git nén và băm tệp ra sao? Tại sao entry trong `tree` dài 20 byte nhị phân? Packfile `.pack`/`.idx` giải quyết phình dung lượng bằng nén delta như thế nào? | Tự tính hash Git bằng Python/zlib, đọc cấu trúc raw của `blob`/`tree`/`commit`/`tag`, giải mã `OFS_DELTA` & `.bitmap`. |
| **Ch.02** | **`.git/index`, Refs, Merge/Rebase & Reflog/GC** | Tại sao `git status` chạy nhanh như chớp? `reset --soft/--mixed/--hard` dịch con trỏ nào? Rebase khác Merge ra sao ở tầng OID và cứu code bằng `reflog` thế nào? | Đọc tệp nhị phân `.git/index` (`DIRC`, stage `0..3`), xử lý `Detached HEAD`, phục hồi commit treo trước khi `git gc` quét dọn. |
| **Ch.03** | **Tiến trình Linux, VFS, `pivot_root`, Capabilities & `seccomp`** | Vì sao `chroot` dễ bị vượt rào còn `pivot_root` thì không? `UID 0` trong container bị tước quyền ra sao bởi 5 mặt nạ Capabilities và bộ lọc syscall cBPF? | Hiểu `inode`/`dentry`/`struct file`, viết gọi `clone`/`clone3`, thiết lập `pivot_root` sạch, kiểm tra `/proc/<pid>/status` & profile `seccomp`. |
| **Ch.04** | **8 Linux Namespaces & `cgroups v2`** | Tiến trình container làm sao mang `PID 1` giả mà vẫn là `PID 18423` trên host? `cgroups v2` siết CPU/RAM và đo độ ngạt PSI ra sao? | Dùng `unshare`/`setns`, ánh xạ `uid_map`/`gid_map` cho rootless container, cấu hình `memory.high`, `memory.max`, `cpu.max`, `pids.max`. |
| **Ch.05** | **`OverlayFS`, OCI Image & Mạng Container** | Cơ chế Copy-Up và Whiteout `0/0` của `OverlayFS` hoạt động ra sao? Hai container nói chuyện với nhau và ra Internet qua `veth` + `bridge` + NAT thế nào? | Dựng mount `OverlayFS` bằng tay, đọc JSON OCI Manifest/Config, nối `veth` pair vào Linux `bridge` kèm quy tắc `nftables` MASQUERADE. |
| **Ch.06** | **Container Runtime từ số 0 & Thực tế 2026** | `docker run` thực chất làm gì phía sau? `config.json` của OCI Spec chứa gì? Khi nào phải chuyển từ container sang Firecracker MicroVM hoặc eBPF? | Tự viết mini container runtime bằng Bash/C hoàn chỉnh, so sánh `runc` vs `crun`/`youki`, nắm chuẩn rootless, Kata/Firecracker, Tetragon & Git SHA-256. |

---

## 3. Năm Phép Thử Thực Chiến Tự Kiểm Chứng Ngay Trên Terminal

Thay vì tin vào sơ đồ lý thuyết, bạn hãy mở một terminal Linux (hoặc WSL2 / VM Linux) và chạy ngay **5 lệnh soi chiếu nội tại (inspection)** dưới đây. Đây chính là những "ống kính hiển vi" sẽ đồng hành cùng bạn xuyên suốt Chương 1 đến Chương 6.

### Lệnh 1: Giải phẫu một đối tượng Git trực tiếp từ `.git/objects`

Không cần công cụ giải mã đặc biệt — một đối tượng Git chỉ là chuỗi byte thô nén bằng **zlib**. Lệnh dưới đây khởi tạo một repo tạm, ghi một `blob` vào kho đối tượng và đối chiếu trực tiếp kết quả giữa lệnh nội tại `git cat-file` với đoạn Python giải nén 3 dòng:

```bash
mkdir -p /tmp/git-probe && cd /tmp/git-probe && git init -q
OID=$(printf "print('hello container')\n" | git hash-object -w --stdin)
echo "Object ID (SHA-1): $OID"
git cat-file -t "$OID"
git cat-file -p "$OID"
ls -lh ".git/objects/${OID:0:2}/${OID:2}"

python3 -c "
import zlib, sys
raw = zlib.decompress(open('.git/objects/${OID:0:2}/${OID:2}', 'rb').read())
print('Raw bytes inside .git/objects:', repr(raw))
"
```

Kết quả mẫu bạn sẽ nhìn thấy trên terminal:

```text
Object ID (SHA-1): 22418d9d074b007cc40c2922a2ea0171d5ebd7c3
blob
print('hello container')
-r--r--r-- 1 user user 41 ... .git/objects/22/418d9d074b007cc40c2922a2ea0171d5ebd7c3
Raw bytes inside .git/objects: b"blob 25\x00print('hello container')\n"
```

Chỉ với 6 dòng lệnh, hộp đen `.git/objects` biến mất hoàn toàn: hai ký tự đầu của SHA-1 (`22`) là tên thư mục con, 38 ký tự còn lại (`418d9d...`) là tên tệp chỉ-đọc (`0444`), và toàn bộ nội dung bên trong đúng y hệt chuỗi `b"blob 25\x00print('hello container')\n"` được nén xuống còn 41 byte!

### Lệnh 2: Soi danh sách 8 Namespaces của chính Shell hiện tại (`lsns` & `/proc/self/ns`)

Mọi tiến trình trên Linux — kể cả shell bạn đang gõ lệnh lúc chưa hề bật Docker — đều đang nằm trong một bộ **8 Namespaces mặc định** của hệ điều hành. Hãy kiểm tra số hiệu inode định danh của chúng:

```bash
ls -la /proc/self/ns/
lsns -p $$
```

Đầu ra thực tế cho thấy mỗi loại namespace là một liên kết tượng trưng ảo trỏ tới cặp `<loại>:[<inode_number>]`:

```text
lrwxrwxrwx 1 user user 0 ... cgroup -> 'cgroup:[4026531835]'
lrwxrwxrwx 1 user user 0 ... ipc    -> 'ipc:[4026531839]'
lrwxrwxrwx 1 user user 0 ... mnt    -> 'mnt:[4026531841]'
lrwxrwxrwx 1 user user 0 ... net    -> 'net:[4026531840]'
lrwxrwxrwx 1 user user 0 ... pid    -> 'pid:[4026531836]'
lrwxrwxrwx 1 user user 0 ... time   -> 'time:[4026531834]'
lrwxrwxrwx 1 user user 0 ... user   -> 'user:[4026531837]'
lrwxrwxrwx 1 user user 0 ... uts    -> 'uts:[4026531838]'
```

Nếu hai tiến trình có cùng số inode `net:[4026531840]`, chúng dùng chung card mạng, bảng IP và cổng TCP/UDP. Khi chạy một container mới, runtime chỉ đơn giản tạo ra các số inode namespace mới cho tiến trình con đó!

### Lệnh 3: Tự tạo Container PID + Mount + User siêu tối giản bằng `unshare` (Không cần Docker)

Lệnh `unshare(1)` gọi trực tiếp syscall `unshare(2)` của nhân Linux để tách một shell mới ra khỏi các namespace của máy chủ. Thậm chí **không cần quyền `root`** nhờ kết hợp `--user --map-root-user`:

```bash
unshare --user --map-root-user --pid --fork --mount-proc bash -c '
  echo "PID ben trong container: $$"
  echo "UID ben trong container: $(id -u)"
  readlink /proc/self/ns/pid /proc/self/ns/user
  ps -ef
'
```

Hãy quan sát kết quả:

```text
PID ben trong container: 1
UID ben trong container: 0
pid:[4026532891]
user:[4026532889]
UID          PID    PPID  C STIME TTY          TIME CMD
root           1       0  0 10:15 pts/0    00:00:00 bash -c ...
root           9       1  0 10:15 pts/0    00:00:00 ps -ef
```

Shell con nhìn thấy mình là **`PID 1`** và **`UID 0 (root)`** chỉ có duy nhất 2 tiến trình trong toàn hệ thống, với các inode namespace hoàn toàn mới (`4026532891`, `4026532889`). Nhưng ở cửa sổ terminal host bên ngoài, nhân Linux vẫn quản lý tiến trình đó dưới một PID bình thường thuộc user không đặc quyền của bạn!

### Lệnh 4: Kiểm tra cây `cgroups v2` và mức tiêu thụ bộ nhớ của tiến trình hiện tại

Đặt cạnh cơ chế tách góc nhìn của namespaces là hệ thống đo đếm và giới hạn phần cứng **`cgroups v2`**. Bạn có thể đọc đường dẫn cgroup gắn với chính shell mình đang dùng và kiểm tra bộ đếm tài nguyên trong `/sys/fs/cgroup`:

```bash
CG_REL=$(cut -d: -f3 /proc/self/cgroup)
echo "Cgroup path: $CG_REL"
ls "/sys/fs/cgroup${CG_REL}" | head -n 15
cat "/sys/fs/cgroup${CG_REL}/memory.current"
cat "/sys/fs/cgroup${CG_REL}/cpu.stat"
```

Chú ý định dạng file `/proc/self/cgroup` trên Linux hiện đại dùng **cgroups v2**:

```text
Cgroup path: /user.slice/user-1000.slice/session-3.scope
cgroup.controllers
cgroup.events
cgroup.procs
cpu.max
cpu.pressure
memory.current
memory.high
memory.max
pids.max
...
```

Dòng `0::/user.slice/...` với ID phân cấp **`0`** duy nhất là dấu hiệu nhận biết hệ thống đang vận hành trên **Unified Hierarchy (`cgroups v2`)** chứ không còn nhiều hàng rời rạc như `cgroups v1` cũ kỹ.

### Lệnh 5: Quan sát bảng Mount (`mount` / `findmnt`) và mặt nạ Capabilities (`/proc/self/status`)

Cuối cùng, hãy xem cách nhân Linux quản lý các điểm gắn hệ thống tệp (nền tảng cho `OverlayFS` và `pivot_root`) cùng mặt nạ quyền hạt mịn của tiến trình:

```bash
mount | grep -E "cgroup2|proc|overlay" | head -n 6
grep -E "^(Uid|Gid|Cap|NoNewPrivs|Seccomp)" /proc/self/status
```

Đầu ra cho bạn thấy ngay 5 tập mặt nạ 64-bit (`CapInh`, `CapPrm`, `CapEff`, `CapBnd`, `CapAmb`) và trạng thái bộ lọc syscall (`Seccomp: 0` là tắt, `2` là đang lọc theo `seccomp-bpf`):

```text
Uid:    1000    1000    1000    1000
Gid:    1000    1000    1000    1000
CapInh: 0000000000000000
CapPrm: 0000000000000000
CapEff: 0000000000000000
CapBnd: 000001ffffffffff
CapAmb: 0000000000000000
NoNewPrivs:     0
Seccomp:        0
```

Chỉ sau 5 lệnh kiểm chứng ngắn ngủi trên, mọi khái niệm vốn nghe có vẻ trừu tượng — `blob`, `inode namespace`, `PID 1`, `cgroups v2`, `Capabilities`, `Seccomp` — đã hiện nguyên hình thành những tệp và cấu trúc cụ thể ngay trên máy của bạn.

---

## 4. Phá vỡ Ngộ nhận Kinh điển & Lộ trình Học Hiệu quả

Trước khi lặn sâu vào từng byte định dạng ở Chương 1, hãy dọn sạch những mô hình tư duy sai lệch khiến người học thường hiểu nhầm bản chất của Git và Container suốt nhiều năm.

:::tip 5 Ngộ nhận Kinh điển Phải Loại bỏ Ngay từ Đầu
1. **Ngộ nhận 1 — *"Git lưu danh sách chênh lệch (file diffs) giữa các commit"*:**
   **Sự thật:** Về mặt mô hình dữ liệu logic, **Git lưu toàn bộ ảnh chụp (full snapshot)** của cây thư mục tại mỗi commit! Nếu tệp không thay đổi giữa hai commit, commit mới chỉ trỏ lại chính `blob` OID cũ. Nén chênh lệch (*delta compression*) chỉ là tối ưu lưu trữ vật lý diễn ra bên dưới tầng **Packfile** (Ch.01), thậm chí lưu delta theo chiều ngược từ bản mới về bản cũ để giữ tốc độ `checkout` tức thì.
2. **Ngộ nhận 2 — *"Container là một Máy ảo (VM) thu nhỏ có hệ điều hành riêng"*:**
   **Sự thật:** Container **không chạy Hypervisor và không có nhân OS riêng**. Khi chạy container Ubuntu trên máy chủ Debian, tiến trình Python bên trong container gọi thẳng syscall xuống **cùng một nhân Linux** của máy chủ Debian! Ảnh `ubuntu:24.04` chỉ mang theo thư viện user-space (`glibc`, `bash`, `apt`), còn mọi thao tác đọc đĩa, cấp phát bộ nhớ, mở socket đều đi qua một kernel duy nhất.
3. **Ngộ nhận 3 — *"Dùng `chroot` là đủ để nhốt ứng dụng an toàn"*:**
   **Sự thật:** `chroot` chỉ thay đổi gốc đường dẫn `/` ở góc nhìn tra cứu tên tệp mà không cô lập bảng mount, không đóng các file descriptor thư mục đang mở và không ngăn tiến trình thoát ngược ra ngoài bằng thủ thuật `fchdir()` + `chroot("../../..")` (Ch.03). Container thật bắt buộc kết hợp Mount Namespace (`MS_PRIVATE`) với **`pivot_root`** và tháo rời gốc cũ bằng **`umount2(MNT_DETACH)`**.
4. **Ngộ nhận 4 — *"`git reset --hard` hay `git rebase` là mất vĩnh viễn không bao giờ cứu được"*:**
   **Sự thật:** Vì các đối tượng trong `.git/objects` là **bất biến**, lệnh `reset --hard` hay `rebase` chỉ di chuyển con trỏ nhánh hoặc tạo commit mới mà **không hề xóa ngay commit cũ**. Miễn là bạn đã từng `git commit` (hoặc ít nhất `git add` tạo `blob`), các đối tượng đó vẫn nằm trong kho và được **`reflog`** ghi tọa độ trong 30–90 ngày trước khi `git gc` cắt tỉa (Ch.02). *(Thứ duy nhất mất thật khi `reset --hard` là thay đổi chưa từng qua `git add` trong Working Tree).*
5. **Ngộ nhận 5 — *"Giới hạn RAM/CPU của Docker tự động làm app thấy đúng số đó qua `free -m` hay `/proc/cpuinfo`"*:**
   **Sự thật:** `/proc/meminfo` và `/proc/cpuinfo` phản ánh tài nguyên vật lý của **máy chủ host** (trừ khi dùng lớp giả lập như LXCFS), trong khi giới hạn thật do **`cgroups v2`** cưỡng chế âm thầm. Các runtime cũ không đọc `/sys/fs/cgroup` thường tạo quá nhiều thread hoặc để heap phình vượt `memory.max`, dẫn tới bị **OOM Killer** tiêu diệt đột ngột (Exit Code `137`) dù ứng dụng tưởng rằng máy chủ vẫn còn trống hàng chục GB RAM!
:::

Cuốn sách được thiết kế phân tầng theo **3 lớp Độ sâu Tiến tiến (Progressive Disclosure)** trong từng mục lớn: mỗi khái niệm luôn đi từ *Bài toán & Trực giác thực tế (Lớp 1)* → *Giải phẫu Byte/Cấu trúc nhân (Lớp 2)* → *Đánh giá Thực tế 2026 & Trade-offs (Lớp 3)*. Dù bạn đang ở vai trò nào, hãy chọn lộ trình phù hợp bên dưới để tối ưu thời gian đọc:

:::note Lộ trình Đọc & Thực hành Theo Cấp độ (2026 Roadmap)
- **Người mới làm quen Hệ thống (Beginner):**
  1. Đọc kỹ **Ch.00** và tự tay chạy lại 5 lệnh kiểm chứng trên máy Linux/WSL2.
  2. Học tuần tự **Ch.01 → Ch.02** để làm chủ hoàn toàn cơ chế lưu trữ, trạng thái `HEAD`/`Index`, `reset`/`rebase` và cứu dữ liệu Git không còn sợ hãi.
  3. Chuyển sang **Ch.03 (mục VFS, `pivot_root`) → Ch.04 → Ch.05** để hiểu cách một container ghép 8 lớp cô lập, `OverlayFS` và mạng `veth`/`bridge` lại với nhau; tạm lướt qua các đoạn code C hệ thống sâu ở Ch.06 trong lần đọc đầu.
- **Lập trình viên Backend / Fullstack muốn làm chủ Hạ tầng:**
  1. Đọc nhanh **Ch.01–Ch.02** tập trung vào phần *Giải phẫu `Packfile`*, *3-Tree `reset`/`restore`*, *3-Way Merge* và *Monorepo Sparse Index*.
  2. Đi sâu **Ch.04 (`cgroups v2` & `cpu.max`/`memory.high`)** và **Ch.05 (`OverlayFS Copy-Up` & `veth` NAT)** — đây là nguồn gốc của 80% sự cố production (OOM `137`, CPU throttling, phình disk layer, đứt kết nối Pod).
  3. Đọc **Ch.06** để hiểu tường tận cấu trúc `config.json`, `containerd-shim`, sự khác biệt giữa `runc`/`crun` và bài toán an ninh container 2026.
- **Kỹ sư Hệ thống / Platform / DevOps / Bảo mật:**
  1. Đọc trọn vẹn lớp *Giải phẫu Cơ chế (Lớp 2)* và *Đối chiếu 2026 (Lớp 3)* từ **Ch.01 đến Ch.06**.
  2. Thực hành dựng lại từng phần của **Minimal Container Runtime bằng C & Bash** ở Ch.06, đối chiếu quy tắc cấp phát UID/GID trong UserNS, kiểm tra bộ lọc `AUDIT_ARCH` trong `seccomp-bpf`, và đánh giá khi nào cần chuyển tải từ namespace container sang **gVisor** hoặc **Kata/Firecracker MicroVMs**.
  3. Đọc bổ sung **OSTEP (`ostep`, Ch.01 & Ch.08)** nếu muốn đào sâu cơ chế Trap/LDE và hệ thống tệp đĩa vật lý bên dưới tầng VFS, hoặc **Twelve-Factor App (`twelve-factor-app`, Ch.05)** để nối nguyên thủy runtime này lên kiến trúc Cloud-Native/Kubernetes.
:::

Mọi mảnh ghép đã sẵn sàng. Hãy bắt đầu hành trình từ cấu trúc bất biến đầu tiên: một tệp `.git/objects` vỏn vẹn vài chục byte nhưng định hình cách toàn bộ thế giới phần mềm lưu trữ lịch sử mã nguồn!
