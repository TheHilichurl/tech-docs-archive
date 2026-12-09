# Chương 3: Tiến trình Linux, VFS, `pivot_root`, Capabilities & Lọc Syscall `seccomp-bpf`

Từ góc nhìn của nhân hệ điều hành Linux, không hề tồn tại một khái niệm nguyên khối nào mang tên "Container". Khi một kỹ sư chạy `docker run` hay `podman run`, nhân Linux chỉ thực hiện đúng một công việc truyền thống: tạo một tiến trình (`task_struct`), gắn cho nó một góc nhìn cây thư mục riêng, siết lại quyền lực của tài khoản chạy, và đóng bớt các cổng gọi hệ thống (`syscall`) nguy hiểm.

*(Lưu ý phạm vi: Cơ chế căn bản của Tiến trình, Ngăn xếp Bẫy LDE `fork`/`exec`/`wait` và Hệ thống tệp đĩa VSFS/Inode/Page Cache đã được giải phẫu chi tiết trong **OSTEP (`ostep`, Ch.01 & Ch.08)**; chương này tóm lược nhanh tầng VFS để tập trung sâu vào **các nguyên thủy nhân trực tiếp dựng nên Container**: `clone(2)`/`clone3(2)`, `pivot_root` so với `chroot`, làm cứng `/proc`, mặt nạ 5 lớp Capabilities và bộ lọc `seccomp-bpf`.)*

---

## 3.1. Kiến trúc VFS (`inode` · `dentry` · `struct file`) & Tiến trình `clone(2)` / `clone3(2)`

### Lớp 1 — Bài toán & Trực giác Thực tế

Một container chạy trên máy chủ Linux thường kết hợp ít nhất **4–5 hệ thống tệp khác nhau cùng lúc**: tầng ảnh nền là `OverlayFS` (nằm trên `ext4` hoặc `xfs`), thư mục `/proc` là `procfs` ảo từ nhân, `/dev/shm` là `tmpfs` nằm trên RAM, và cổng kết nối socket hay đường ống pipe đều được mở qua các lệnh thống nhất `open()`, `read()`, `write()`, `close()`.

Làm thế nào một lời gọi hệ thống duy nhất của tiến trình lại làm việc mượt mà trên hàng chục kiểu lưu trữ khác nhau, và làm sao nhân Linux biến một lời gọi sinh tiến trình thành thao tác tách biệt không gian?

### Lớp 2 — Bốn Cấu trúc VFS & Cờ Tạo Tiến trình `clone(2)` / `clone3(2)`

#### A. Lớp Trừu tượng Virtual File System (VFS)
Trong nhân Linux, **VFS** định nghĩa bộ 4 đối tượng chuẩn (mỗi đối tượng mang bảng con trỏ hàm `*_operations` để từng driver như `ext4`, `overlayfs`, `procfs` tự cài đặt):

```text
  Tiến trình (task_struct)
     ├── files_struct (Mảng File Descriptor per-process: fd 0, 1, 2, 3...)
     │      └── fd[3] ──▶ struct file (Open File Description — Kernel toàn cục)
     │                        ├── f_pos   (vị trí con trỏ đọc/ghi hiện tại)
     │                        ├── f_flags (O_RDONLY, O_NONBLOCK, O_APPEND...)
     │                        └── f_path ──▶ struct vfsmount + struct dentry
     │                                               │
     │                                        d_inode ──▶ struct inode
     │                                                      └── i_sb ──▶ struct super_block
     └── fs_struct (Thư mục gốc & hiện hành: fs->root, fs->pwd)
```

Cần phân biệt rạch ròi ba cấu trúc dễ bị đánh đồng vì đây là gốc rễ của cả cơ chế `OverlayFS`, `Mount Namespace` lẫn bẫy thoát `chroot`:
1. **`struct super_block`:** Đại diện cho một **thể hiện hệ thống tệp đã được mount** (ví dụ một phân vùng `ext4` hay một cụm `OverlayFS`), lưu kích thước khối, cờ chỉ-đọc `SB_RDONLY` và con trỏ gốc.
2. **`struct inode`:** Đại diện cho **một thực thể tệp/thư mục vật lý hoặc ảo duy nhất** (siêu dữ liệu `uid`, `gid`, `mode`, `i_ino`, kích thước và vị trí dữ liệu). Một `inode` không chứa tên tệp — nhiều tên tệp (*hard link*) có thể trỏ tới cùng một `inode`.
3. **`struct dentry` (*Directory Entry*):** Là cầu nối ánh xạ từ **tên đường dẫn (ví dụ `"app.py"`) → `struct inode`** và nối ghép thành cây phân cấp trong **Dentry Cache (`dcache`)**. Các thao tác tra cứu đường dẫn `/usr/bin/python3` đi qua `dentry` và `vfsmount` (điểm gắn mount) — đây chính là lý do **Mount Namespace** và **`pivot_root`** có thể thay đổi toàn bộ cây thư mục mà container nhìn thấy trong khi vẫn dùng chung dữ liệu `inode`/`page cache` bên dưới!
4. **`struct file` & File Descriptor (`fd`):** `fd` chỉ là một chỉ số nguyên (`0, 1, 2, 3...`) nằm trong mảng `files_struct` của riêng tiến trình, trỏ tới một **`struct file`** (lưu `f_pos` offset và quyền mở tại thời điểm `open()`). Khi `fork()` hoặc `clone(..., CLONE_FILES)`, hai tiến trình có thể dùng chung `struct file` hoặc `files_struct` — một chi tiết sống còn khi bảo mật container (rò rỉ `fd` ra ngoài sandbox).

#### B. Từ `fork()` đến `clone(2)` & `clone3(2)`
Trong Linux kernel, cả `fork()`, `vfork()`, `pthread_create()` và lệnh tạo container đều quy về cùng một cơ chế cốt lõi trong nhân (`kernel_clone()`): tạo bản sao `task_struct` và chọn lọc **tài nguyên nào được chia sẻ, tài nguyên nào bị tách riêng** qua mặt nạ bit cờ `CLONE_*`:

| Cờ `clone` | Ý nghĩa Chia sẻ / Cô lập | Ai sử dụng? |
| :--- | :--- | :--- |
| `CLONE_VM | CLONE_FILES | CLONE_FS | CLONE_SIGHAND | CLONE_THREAD` | Chia sẻ chung không gian địa chỉ, bảng FD, thư mục gốc/pwd, signal handler và cùng Thread Group (`TGID`). | **OS Thread (`pthread_create`)** |
| `0` (cùng `SIGCHLD`, Copy-on-Write VM) | Tách riêng VM, FD table, `fs_struct`, nhưng giữ nguyên toàn bộ Namespaces. | **Process truyền thống (`fork`)** |
| `CLONE_NEWNS | CLONE_NEWPID | CLONE_NEWNET | CLONE_NEWIPC | CLONE_NEWUTS | CLONE_NEWUSER | CLONE_NEWCGROUP | CLONE_NEWTIME` | Tách tiến trình con sang bộ **Namespaces mới hoàn toàn** ngay tại khoảnh khắc ra đời. | **Container Runtime (`runc`, `crun`, `unshare`)** |

Tuy nhiên, `clone(2)` cổ điển vấp phải giới hạn **cờ 32-bit đã gần chật kín** (hết chỗ cho namespace mới như `CLONE_NEWTIME` vốn phải nhét vào `unshare` / `clone3`) và bắt buộc nhồi PID mới tạo vào `cgroup` sau khi con đã chạy (tạo ra *race condition* khiến tiến trình con có thể đẻ thêm nhánh trước khi bị giới hạn cgroup!).

### Lớp 3 — Đánh giá 2026: `clone3(2)` & `pidfd`

Từ Linux 5.3+ và phổ cập toàn diện trên hệ thống năm 2026, syscall **`clone3(struct clone_args *uargs, size_t size)`** khắc phục triệt để các điểm yếu của `clone(2)`:
1. **Mở rộng cờ lên `uint64_t`:** Thoải mái bổ sung các cờ tương lai mà không đụng trần 32-bit.
2. **`CLONE_INTO_CGROUP` (Linux 5.7+):** Cho phép đặt tiến trình con vào đúng thư mục `cgroup v2` đích (qua file descriptor `cgroup_fd`) **ngay một nhịp nguyên tử trong nhân lúc khởi tạo** — triệt tiêu hoàn toàn khoảng hở thời gian giữa `fork()` và ghi `cgroup.procs`!
3. **`CLONE_PIDFD`:** Trả về một **Process File Descriptor (`pidfd`)** bất biến thay vì chỉ dùng số nguyên `PID` vốn có thể bị quay vòng tái sử dụng (*PID wrap-around race*) khi gửi tín hiệu hay `setns()`.

*(Lưu ý khi viết bộ lọc `seccomp-bpf`: nhiều hình ảnh Docker cũ chỉ cho phép `clone` mà quên cho phép `clone3`, khiến `glibc 2.34+` trên các bản distro mới bị lỗi `EPERM` nếu profile seccomp không trả về `ENOSYS` để `glibc` lùi về `clone`!)*

---

## 3.2. Cô lập Cây Thư mục: Bẫy Thoát `chroot` vs `pivot_root` Chuẩn OCI

### Lớp 1 — Bài toán & Trực giác Thực tế

Khi dựng một container Alpine hoặc Ubuntu trên máy chủ chủ nhà, bạn muốn tiến trình bên trong nhìn thấy `/bin`, `/etc`, `/lib` của container chứ không phải của máy chủ host. Công cụ lâu đời nhất của UNIX từ năm 1979 là **`chroot(new_root)`**.

Nhiều bài hướng dẫn sơ sài trên mạng viết: *"Dựng container chỉ cần `chroot ./rootfs /bin/sh`"*. Nếu triển khai theo cách đó trên môi trường thực tế, một kẻ tấn công có quyền `CAP_SYS_CHROOT` (hoặc chạy dưới `root` trong container) có thể **thoát ngược ra hệ thống tệp của máy chủ host chỉ với 5 dòng mã C**!

### Lớp 2 — Giải phẫu Vector Thoát `chroot` & Quy trình `pivot_root` An toàn

Tại sao `chroot(2)` lại mong manh đến vậy? Bởi vì về mặt kỹ thuật, **`chroot()` chỉ sửa duy nhất con trỏ `task_struct->fs->root`**, mà:
1. **Không** thay đổi thư mục làm việc hiện tại (`fs->pwd`), không tự động `chdir("/")`.
2. **Không** đóng các File Descriptor thư mục đang mở trỏ ra bên ngoài.
3. **Không** kiểm tra ranh giới khi gọi `chroot()` lần thứ hai lồng vào trong — khi tiến trình đang giữ một đường dẫn `pwd` hoặc một `dir_fd` nằm **bên ngoài** gốc `chroot` mới, phép duyệt chuỗi `".."` kiểm tra `current_dentry == fs->root` sẽ **không bao giờ khớp**, cho phép leo ngược từng nấc lên tới `/` thật của nhân Linux!

Hãy xem đoạn mã C kinh điển minh họa lỗ hổng thoát `chroot` (bạn tuyệt đối không dùng `chroot` đơn lẻ làm ranh giới bảo mật):

```c
// Minh họa nguyên lý thoát chroot (khi có quyền CAP_SYS_CHROOT):
int old_root_fd = open("/", O_RDONLY | O_DIRECTORY); // 1. Giữ FD trỏ tới '/' hiện tại
mkdir("jail_sub", 0755);
chroot("jail_sub");          // 2. Đặt fs->root vào 'jail_sub', NHƯNG old_root_fd nằm NGOÀI!
fchdir(old_root_fd);         // 3. Đặt fs->pwd quay lại thư mục cha nằm ngoài fs->root!
for (int i = 0; i < 64; i++) {
    chdir("..");              // 4. Không bao giờ chạm fs->root -> leo tới real root của Kernel!
}
chroot(".");                 // 5. Đặt lại fs->root = real root -> Thoát hoàn toàn!
execve("/bin/sh", ...);
```

Để cô lập hệ thống tệp gốc một cách thực sự an toàn, chuẩn container OCI bắt buộc sử dụng **`pivot_root(new_root, put_old)`** kết hợp với **Mount Namespace riêng**. Khác với `chroot`, `pivot_root` không chỉ đổi con trỏ `fs->root` của một tiến trình, mà **hoán đổi vị trí gắn kết (mount points) trong toàn bộ Mount Namespace**:

```text
  Quy trình 5 bước Chuẩn OCI chuyển Rootfs bằng pivot_root:
  [Bước 1] unshare(CLONE_NEWNS) + mount(NULL, "/", NULL, MS_REC | MS_PRIVATE, NULL)
           (Cắt đứt lan truyền mount để sự kiện mount/umount không lọt ra Host!)
  [Bước 2] mount(new_root, new_root, NULL, MS_BIND | MS_REC, NULL)
           (Ép new_root trở thành một Mount Point hợp lệ — điều kiện bắt buộc của pivot_root)
  [Bước 3] mkdir(new_root + "/.pivot_old")
           syscall(SYS_pivot_root, new_root, new_root + "/.pivot_old")
           (Đưa Rootfs mới lên vị trí '/', đẩy Rootfs Host cũ vào '/.pivot_old')
  [Bước 4] chdir("/")
           (Đưa fs->pwd và fs->root về cùng '/' mới)
  [Bước 5] umount2("/.pivot_old", MNT_DETACH) + rmdir("/.pivot_old")
           (Tháo rời hoàn toàn Host rootfs ra khỏi Mount Namespace -> Đường thoát = 0!)
```

:::concept Tại sao `pivot_root` Cần `bind mount` & `MS_PRIVATE`?
- **Điều kiện tiên quyết của `pivot_root(new_root, put_old)` trong nhân Linux:** Cả `new_root` lẫn thư mục gốc hiện tại đều phải là **mount point** và thuộc cùng một mount namespace, `put_old` phải nằm bên dưới `new_root`, và `new_root` không được phép nằm trên hệ thống tệp gốc khởi động ban đầu `rootfs`/`initramfs` (vốn không có mount cha để gỡ). Vì vậy, nếu bạn giải nén một thư mục `./my_rootfs` bình thường trên `ext4`, phải tự `mount --bind ./my_rootfs ./my_rootfs` để biến nó thành một mount point trước khi gọi `pivot_root`.
- **Cạm bẫy Mount Propagation (`MS_SHARED` vs `MS_PRIVATE`):** Hầu hết các bản phân phối Linux dùng `systemd` đều mặc định gắn `/` ở chế độ **`MS_SHARED`**. Nếu bạn tạo Mount Namespace mới mà quên gọi `mount(NULL, "/", NULL, MS_REC | MS_PRIVATE, NULL)`, lệnh `umount2("/.pivot_old", MNT_DETACH)` hay bất kỳ lệnh `mount` nào bên trong container có nguy cơ **lan truyền ngược ra làm sập luôn điểm gắn trên máy chủ Host**! Do đó, đặt toàn bộ cây là `MS_PRIVATE` (hoặc `MS_SLAVE` khi cần nhận mount từ host một chiều) luôn là bước đầu tiên bắt buộc của mọi container runtime.
:::

### Lớp 3 — Đánh giá 2026: API Mount Mới & Bảo vệ Rootfs Chỉ-Đọc

Bên cạnh cặp `mount(2)`/`pivot_root(2)` truyền thống, nhân Linux 5.2+ đến năm 2026 đã hoàn thiện bộ **New Mount API** (`fsopen`, `fsconfig`, `fsmount`, `open_tree`, `move_mount`) tách cấu hình hệ thống tệp thành chuỗi syscall có kiểm soát qua File Descriptor, giúp các runtime hiện đại như `crun` và `youki` thao tác gắn tệp an toàn hơn, hỗ trợ **ID-mapped mounts** (`mount_setattr`) để đổi quyền sở hữu UID/GID của thư mục bind-mount giữa host và rootless container **không cần `chown -R` hàng gigabyte dữ liệu trên đĩa**!

Ngoài ra, trong thực tiễn bảo mật 2026, sau khi `pivot_root`, các dịch vụ sản xuất thường gắn gốc `/` ở chế độ **`readOnlyRootFilesystem: true`** (`MS_RDONLY`), chỉ cấp một số thư mục tạm ghi giới hạn như `/tmp` dạng `tmpfs` (kèm cờ `noexec,nosuid,nodev`) để triệt tiêu khả năng ghi mã độc lên đĩa.

---

## 3.3. Làm cứng `/proc`, Linux Capabilities & Bộ lọc Syscall `seccomp-bpf`

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy giả sử container của bạn đã `pivot_root` sạch sẽ, nhưng tiến trình bên trong vẫn mang **`UID 0 (root)`** và có thể gọi mọi syscall của nhân Linux. Kẻ tấn công trong container lúc này dù không nhìn thấy tệp của host vẫn có thể:
1. Mở `/proc/kcore` đọc RAM vật lý toàn máy chủ, hoặc ghi vào `/proc/sysrq-trigger` để làm máy chủ tắt ngang!
2. Gọi `mount()` gắn thẳng ổ đĩa `/dev/sda1` của máy chủ vào container hoặc gọi `init_module()` nạp mã độc trực tiếp vào nhân Linux!
3. Dùng các syscall hiếm hoặc có lỗ hổng (như `keyctl`, `kexec_load`, `perf_event_open`, `bpf`) để leo thang đặc quyền từ container ra Ring 0!

Để bịt kín ba lỗ hổng này theo nguyên tắc **Đặc quyền Tối thiểu (Least Privilege)**, nhân Linux cung cấp bộ ba lớp phòng vệ: **Làm cứng `/proc`**, **Linux Capabilities** và **`seccomp-bpf`**.

### Lớp 2 — Giải phẫu Làm cứng `/proc`, 5 Tập Mặt nạ Capabilities & cBPF Filter

#### A. Làm cứng `/proc` & `/sys` (Masked & Readonly Paths)
Một container cần có `/proc` riêng (gắn bởi `mount -t proc proc /proc` *sau khi* tạo PID Namespace mới) thì các lệnh như `ps` hay runtime đọc `/proc/self/exe` mới hoạt động. Tuy nhiên, `procfs` vẫn phơi bày nhiều thông số toàn cục của nhân. Do đó, đặc tả OCI Runtime Spec quy định hai danh sách chốt chặn mặc định:
- **Masked Paths** (gắn đè bằng `/dev/null` đối với tệp hoặc `tmpfs` rỗng đối với thư mục): `/proc/kcore`, `/proc/keys`, `/proc/timer_list`, `/proc/sched_debug`, `/sys/firmware`, `/proc/acpi`.
- **Readonly Paths** (bind-mount lại chính nó kèm cờ `MS_RDONLY | MS_REMOUNT | MS_BIND`): `/proc/bus`, `/proc/fs`, `/proc/irq`, `/proc/sys`, `/proc/sysrq-trigger`.

#### B. Linux Capabilities: Chia nhỏ Quyền `UID 0` thành 5 Tập Mặt nạ 64-bit
Từ Linux 2.2, nhân chia quyền lực toàn năng của `root` thành **41 bit quyền độc lập** (từ bit 0 đến bit 40 trên nhân 6.x, lưu trong `/usr/include/linux/capability.h`). Một số bit quan trọng nhất với container:
- `CAP_NET_BIND_SERVICE` (bit 10): Mở cổng TCP/UDP dưới 1024 (như cổng 80/443) mà không cần full root.
- `CAP_NET_ADMIN` (bit 12): Cấu hình card mạng, `veth`, định tuyến, firewall bên trong netns.
- `CAP_SYS_CHROOT` (bit 18): Gọi `chroot()`.
- `CAP_SYS_PTRACE` (bit 19): Debug/đính kèm tiến trình khác (`strace`, `gdb`).
- **`CAP_SYS_ADMIN` (bit 21):** Được ví là **"the new root"** vì ôm hàng trăm thao tác đặc quyền nhân (gắn hệ thống tệp `mount`, thao tác `bpf`, gọi `setns`, điều chỉnh `quotactl`...) — container thường bị cấm tuyệt đối bit này!

Mỗi tiến trình trong nhân Linux không chỉ giữ 1 mà giữ **đồng thời 5 tập mặt nạ 64-bit** (xem trực tiếp ở `/proc/<pid>/status`):

| Tập Mặt nạ | Viết tắt | Vai trò quyết định trong Vòng đời `execve()` |
| :--- | :--- | :--- |
| **Permitted** | `CapPrm` | Trần quyền tối đa hiện có mà luồng được phép kích hoạt vào `Effective`. |
| **Effective** | `CapEff` | Tập quyền **thực sự được nhân kiểm tra** ngay tại thời điểm thực thi syscall. |
| **Inheritable** | `CapInh` | Tập quyền có thể truyền qua `execve()` nếu tệp nhị phân đích có gắn *file capability*. |
| **Bounding** | `CapBnd` | **Trần giới hạn vĩnh viễn** mà tiến trình và mọi con cháu không bao giờ vượt qua được (chỉ có thể bỏ bớt qua `PR_CAPBSET_DROP`, **không thể nâng lại** kể cả sau `execve` một tệp SUID root!). |
| **Ambient** | `CapAmb` | Cho phép giữ lại capability cho tiến trình **non-root thông thường** sau `execve()` mà không cần gắn bit SUID hay `setcap` lên tệp nhị phân! |

Công thức chuyển đổi chuẩn của nhân Linux khi tiến trình gọi `execve()` lên tệp thực thi là quy tắc bạn phải thuộc lòng khi xây dựng container an toàn:

```text
  Quy tắc Biến đổi Capabilities qua execve():
  P'(ambient)     = (file có SUID/SGID hoặc file caps?) ? 0 : P(ambient)
  P'(permitted)   = (P(inheritable) & F(inheritable))
                    | (F(permitted) & P(bounding))
                    | P'(ambient)
  P'(effective)   = F(effective) ? P'(permitted) : P'(ambient)
  P'(inheritable) = P(inheritable)   |   P'(bounding) = P(bounding)
```

Cũng từ công thức này mà một trình chạy container chuẩn mực thực hiện hai việc ngay trước `execve()`:
1. Bật cờ **`prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)`** (khóa chết mọi khả năng leo thang quyền qua bit `setuid`/`setgid` như `/usr/bin/sudo` hay `passwd` bên trong container!).
2. Thả toàn bộ bit nguy hiểm khỏi **`CapBnd`** (bằng `PR_CAPBSET_DROP`), sau đó đặt sạch `CapEff`, `CapPrm`, `CapInh`, `CapAmb` về đúng danh sách tối thiểu (nhiều container sản xuất thả 100% — `ALL` — rồi chỉ giữ lại đúng `CAP_NET_BIND_SERVICE` nếu cần!).

#### C. Lọc Syscall bằng `seccomp-bpf`
Ngay cả khi tiến trình chỉ là một user không có capability nào, nó vẫn nhìn thấy bề mặt hơn **350 lời gọi hệ thống** của nhân Linux. Chỉ một lỗi *use-after-free* hay *integer overflow* nằm trong một syscall ít dùng như `keyctl()`, `io_uring_setup()`, `userfaultfd()`, hoặc `kexec_load()` cũng đủ giúp kẻ tấn công thoát ra Ring 0!

**`seccomp-bpf`** (Secure Computing mode with Berkeley Packet Filter) gắn một chương trình **cBPF** (tối đa 4.096 lệnh, chỉ đọc, không vòng lặp, được nhân kiểm chứng tính kết thúc trước khi nạp) ngay tại cổng vào bảng `sys_call_table`. Bộ lọc chỉ được phép đọc duy nhất cấu trúc cố định `struct seccomp_data`:

```c
struct seccomp_data {
    int   nr;                   // Số hiệu syscall (ví dụ __NR_read = 0 trên x86-64)
    __u32 arch;                 // Kiến trúc CPU (ví dụ AUDIT_ARCH_X86_64 = 0xC000003E)
    __u64 instruction_pointer;  // Địa chỉ RIP tại thời điểm gọi syscall
    __u64 args[6];              // Giá trị 6 thanh ghi tham số (RDI, RSI, RDX, R10, R8, R9)
};
```

> **Cạm bẫy Bảo mật Kinh điển của `seccomp-bpf`:**
> 1. **Quên kiểm tra `seccomp_data.arch`:** Trên CPU x86-64, một tiến trình 64-bit vẫn có thể chuyển sang gọi syscall theo chuẩn ABI 32-bit (`int 0x80` hoặc `x32` ABI) nơi các số hiệu `__NR_*` hoàn toàn khác (ví dụ `nr = 11` là `execve` ở 32-bit, còn ở 64-bit `11` là `munmap` vô hại!). Nếu bộ lọc chỉ kiểm tra `nr` mà quên kiểm tra `arch == AUDIT_ARCH_X86_64`, kẻ tấn công vượt mặt bộ lọc trong nháy mắt!
> 2. **Tại sao `seccomp` KHÔNG được phép đọc nội dung chuỗi con trỏ (như tên file của `openat`)?** Nếu cBPF giải tham chiếu con trỏ từ `args[1]` trên bộ nhớ user-space để kiểm tra đường dẫn, một luồng tấn công khác trong cùng tiến trình có thể sửa đổi chuỗi ở địa chỉ đó ngay sau khi kiểm tra vừa xong nhưng trước khi kernel đọc (**lỗi TOCTOU — Time-of-Check to Time-of-Use**). Vì vậy `seccomp-bpf` cố ý chỉ đọc giá trị thanh ghi!

Các hành động trả về của bộ lọc sắp xếp theo mức độ từ nghiêm ngặt đến linh hoạt:
- **`SECCOMP_RET_KILL_PROCESS`**: Tiêu diệt ngay lập tức toàn bộ nhóm luồng (`SIGSYS`).
- **`SECCOMP_RET_ERRNO | (EPERM & 0x0000ffff)`**: Từ chối thực thi syscall và trả về mã lỗi `EPERM` (rất hay dùng trong Docker default profile thay vì giết app, giúp các thư viện biết tự fallback!).
- **`SECCOMP_RET_USER_NOTIF`**: Tạm dừng syscall và chuyển thông điệp qua File Descriptor sang một tiến trình giám sát ở user-space xử lý thay.
- **`SECCOMP_RET_ALLOW`**: Cho phép nhân thực thi syscall bình thường.

### Lớp 3 — Đánh giá 2026: Profile Mặc định, Landlock LSM & Rootless

:::modern2026 Tiến hóa Cô lập Tiến trình & Sandbox Nhân Linux Năm 2026 | status=valid
Các cơ chế `VFS`, `pivot_root` và `Capabilities` giữ nguyên giá trị nền tảng, đồng thời được bổ sung thêm ba lớp tăng cường bảo mật thực chiến trong nhân Linux 5.13–6.x:
- **Profile `seccomp-bpf` hiện đại:** Mặc định trên Docker/containerd/Podman chặn ~44+ syscall rủi ro cao (`kexec_load`, `init_module`, `finit_module`, `bpf`, `perf_event_open`, `userfaultfd`, `keyctl` và tùy cấu hình chặn cả `io_uring_setup`), trả về `EPERM`/`ENOSYS` an toàn để thư viện chuẩn (`glibc`) tự lùi về đường chạy tương thích.
- **`Landlock LSM`:** Khắc phục giới hạn không kiểm tra con trỏ đường dẫn tệp của `seccomp-bpf`, cho phép tiến trình không cần quyền root tự đóng khung chỉ được truy cập một danh sách thư mục và cổng mạng được cấp phép.
- **Rootless & New Mount API:** Sự kết hợp giữa **Capabilities tối giản (`CapBnd` drop ALL) + `NoNewPrivs` + `seccomp-bpf` + `User Namespace`** cùng **New Mount API (`fsopen`/`fsmount` + ID-mapped mounts)** giúp container không đặc quyền vận hành gọn nhẹ mà không cần `chown -R` hàng gigabyte dữ liệu trên đĩa.
:::

---

Ở Chương 3, ta đã nắm trong tay bộ công cụ khóa cửa và thu hẹp quyền lực cho một tiến trình đơn lẻ. Nhưng làm thế nào để tiến trình đó thấy mình là `PID 1` trên một máy tính riêng biệt có card mạng và hostname riêng, đồng thời không thể ăn hết 100% RAM hay CPU của hàng xóm? Đó chính là nội dung của **Chương 4: 8 Linux Namespaces & `cgroups v2` Unified Hierarchy**.
