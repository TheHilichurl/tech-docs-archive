# Chương 6: Tự dựng Container Runtime từ Số 0, Chuẩn OCI (`runc`/`crun`) & An ninh 2026

Sau năm chương mổ xẻ từng bánh răng bên trong Git và nhân Linux, chúng ta đã có đủ mọi nguyên thủy cần thiết trong tay: VFS, `clone()`/`clone3()`, `pivot_root`, Capabilities, `seccomp-bpf`, 8 Namespaces, `cgroups v2`, `OverlayFS` và mạng `veth`/`bridge`/NAT. Ở chương cuối cùng này, toàn bộ các mảnh ghép đó sẽ được lắp ráp thành **một Container Runtime tự chạy hoàn chỉnh từ số 0**, đối chiếu trực tiếp với kiến trúc sản xuất **OCI (`containerd` → `shim` → `runc`/`crun`)**, và mở rộng sang bức tranh an ninh & tối ưu hệ thống năm 2026.

---

## 6.1. Dựng Minimal Container Runtime từ Số 0 (Bash & C Tích hợp 6 Lớp Nguyên thủy)

### Lớp 1 — Bài toán & Trực giác Thực tế

Khi bạn hiểu từng lệnh rời rạc như `unshare` hay `mount -t overlay`, thách thức thực sự khi ghép chúng thành một trình chạy container tự động nằm ở **thứ tự thực thi và đồng bộ hóa (Synchronization)**:
- Nếu tiến trình con chưa `clone` xong mà tiến trình cha đã ghi PID vào `cgroup.procs`, hoặc tiến trình con `execve("/bin/sh")` trước khi cha thiết lập xong `uid_map`, `cgroups v2` và đầu dây `veth` mạng, container sẽ khởi động trong trạng thái thiếu cô lập hoặc rò rỉ tài nguyên!
- Ngược lại, tiến trình con bên trong User/Mount Namespace mới cần **đợi** cha cấu hình xong phía host rồi mới thực hiện `OverlayFS` + `pivot_root` + hạ Capabilities + `execve` vào ứng dụng đích.

### Lớp 2 — Giải phẫu Luồng Khởi tạo Đồng bộ bằng Pipe & Cài đặt Thực chiến

Để giải quyết bài toán đồng bộ giữa tiến trình cha (phía Host) và tiến trình con (bên trong Namespaces), hầu hết mọi container runtime thật (bao gồm `runc`, `crun` và runtime C tối giản bên dưới) đều sử dụng **một đường ống đồng bộ (`pipe(2)`)**:

```text
  Tiến trình Cha (Host)                      Tiến trình Con (Inside New Namespaces)
  ─────────────────────                      ───────────────────────────────────────
  1. Dựng cgroups v2 & OverlayFS (l1:upper)
  2. Tạo sync_pipe[2], gọi clone(NEWNS|PID|NET|IPC|UTS|USER|CGROUP)
     ├── Đóng đầu ghi của pipe               ├── Đóng đầu ghi? Không, đọc sync_pipe[0]
     ├── Ghi child_pid vào cgroup.procs      │   ==> CHẶN (BLOCK) CHỜ CHA XỬ LÝ XONG!
     ├── Ghi /proc/<pid>/uid_map & gid_map   │
     ├── Gắn veth-c vào netns của child_pid  │
     ├── Đóng sync_pipe[1] (gửi EOF báo hiệu)│
     ▼                                       ▼ (Nhận EOF -> Mở khóa!)
  3. waitpid(child_pid)                      4. Thiết lập hostname, ip link set lo/eth0 up
                                             5. mount("MS_PRIVATE"), bind-mount merged,
                                                pivot_root(merged, .old), umount2(MNT_DETACH)
                                             6. mount("/proc"), Drop CapBnd + PR_SET_NO_NEW_PRIVS
                                             7. Nạp seccomp-bpf & execve("/bin/sh") -> PID 1!
```

#### Phiên bản 1: Kịch bản Bash Thực chiến (~45 dòng) — Kiểm chứng Trực tiếp Không Cần Biên dịch
Nếu muốn tự dựng một container hoàn chỉnh dùng ngay từ một thư mục ảnh tối giản (ví dụ `alpine-minirootfs` đặt ở `/tmp/box/lower`), hãy theo dõi quy trình từng bước:

```bash
#!/usr/bin/env bash
set -euo pipefail
ROOT="/tmp/box"
mkdir -p "$ROOT"/{lower,upper,work,merged}

# 1. Thiết lập cgroups v2 (chạy với quyền root để chỉnh /sys/fs/cgroup & OverlayFS/veth)
CG="/sys/fs/cgroup/minibox_$$"
mkdir -p "$CG"
echo "50000 100000"        > "$CG/cpu.max"       # Tối đa 0.5 vCPU
echo "$((128*1024*1024))"  > "$CG/memory.max"    # Trần cứng 128 MiB RAM
echo "32"                  > "$CG/pids.max"      # Chặn fork bomb > 32 PIDs

# 2. Hợp nhất OverlayFS (giả sử $ROOT/lower đã giải nén rootfs tối giản)
mount -t overlay overlay \
  -o "lowerdir=$ROOT/lower,upperdir=$ROOT/upper,workdir=$ROOT/work" "$ROOT/merged"

# 3. Gắn PID hiện tại vào cgroup trước khi clone để con kế thừa tự động (hoặc dùng clone3)
echo $$ > "$CG/cgroup.procs"

# 4. Cô lập toàn bộ 6 namespace chính + mount private + pivot_root + exec /bin/sh
unshare --mount --pid --fork --ipc --uts --net --cgroup bash -c "
  set -euo pipefail
  mount --make-rprivate /
  hostname minibox
  mkdir -p '$ROOT/merged/.pivot_old'
  pivot_root '$ROOT/merged' '$ROOT/merged/.pivot_old'
  cd /
  mount -t proc proc /proc
  umount -l /.pivot_old && rmdir /.pivot_old
  ip link set lo up
  exec env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin TERM=xterm /bin/sh
"

# 5. Dọn dẹp sau khi container thoát
umount "$ROOT/merged" && rmdir "$CG"
```

#### Phiên bản 2: Mini Container Runtime bằng Ngôn ngữ C (~95 dòng) với `clone(2)` & `pipe(2)` Đồng bộ
Để thấy rõ tường tận cách `runc` và `crun` tương tác trực tiếp với nhân Linux mà không mượn qua `unshare(1)`, đoạn mã C hoàn chỉnh dưới đây hiện thực cơ chế **pipe synchronization**, `clone()`, `cgroups v2`, `OverlayFS`, `pivot_root`, tắt `PR_SET_NO_NEW_PRIVS` và thả toàn bộ quyền thừa trước khi `execve`:

```c
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <sched.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mount.h>
#include <sys/prctl.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/wait.h>
#include <unistd.h>

#define STACK_SZ (1024 * 1024)

struct ctr_cfg {
    int sync_fd[2];
    const char *merged_dir;
    const char *hostname;
    char *const *argv;
};

static int write_file(const char *path, const char *val) {
    int fd = open(path, O_WRONLY | O_CLOEXEC);
    if (fd < 0) return -1;
    ssize_t n = write(fd, val, strlen(val));
    close(fd);
    return (n == (ssize_t)strlen(val)) ? 0 : -1;
}

static int child_fn(void *arg) {
    struct ctr_cfg *cfg = (struct ctr_cfg *)arg;
    close(cfg->sync_fd[1]); // Đóng đầu ghi phía con

    // Chờ cha ghi xong cgroup.procs và uid_map/veth (chờ EOF trên pipe)
    char ch;
    while (read(cfg->sync_fd[0], &ch, 1) > 0) {}
    close(cfg->sync_fd[0]);

    // 1. Cô lập cây mount & đặt hostname mới trong UTS namespace
    if (mount(NULL, "/", NULL, MS_REC | MS_PRIVATE, NULL) < 0) return 1;
    if (sethostname(cfg->hostname, strlen(cfg->hostname)) < 0) return 1;

    // 2. Đảm bảo merged_dir là mount point rồi chuyển gốc bằng pivot_root
    if (mount(cfg->merged_dir, cfg->merged_dir, NULL, MS_BIND | MS_REC, NULL) < 0) return 1;
    char old_dir[512];
    snprintf(old_dir, sizeof(old_dir), "%s/.pivot_old", cfg->merged_dir);
    mkdir(old_dir, 0755);

    if (syscall(SYS_pivot_root, cfg->merged_dir, old_dir) < 0) return 1;
    if (chdir("/") < 0) return 1;

    // 3. Mount /proc mới cho PID namespace & tháo bỏ hoàn toàn rootfs host
    mkdir("/proc", 0555);
    if (mount("proc", "/proc", "proc", MS_NOSUID | MS_NOEXEC | MS_NODEV, NULL) < 0) return 1;
    if (umount2("/.pivot_old", MNT_DETACH) < 0) return 1;
    rmdir("/.pivot_old");

    // 4. Khóa leo thang đặc quyền & thả CAP_SYS_ADMIN (bit 21) khỏi Bounding Set
    prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0);
    prctl(PR_CAPBSET_DROP, 21 /* CAP_SYS_ADMIN */, 0, 0, 0);

    // 5. Thay thế ảnh tiến trình thành PID 1 đích
    char *const clean_env[] = {"PATH=/usr/sbin:/usr/bin:/sbin:/bin", "TERM=xterm", NULL};
    execve(cfg->argv[0], cfg->argv, clean_env);
    perror("execve");
    return 127;
}

int main(int argc, char **argv) {
    if (argc < 3) {
        fprintf(stderr, "Usage: %s <merged_rootfs> <cmd> [args...]\n", argv[0]);
        return 1;
    }
    struct ctr_cfg cfg = { .merged_dir = argv[1], .hostname = "minibox", .argv = &argv[2] };
    if (pipe2(cfg.sync_fd, O_CLOEXEC) < 0) { perror("pipe2"); return 1; }

    char *stack = malloc(STACK_SZ);
    int flags = CLONE_NEWNS | CLONE_NEWPID | CLONE_NEWNET |
                CLONE_NEWIPC | CLONE_NEWUTS | CLONE_NEWCGROUP | SIGCHLD;

    pid_t pid = clone(child_fn, stack + STACK_SZ, flags, &cfg);
    if (pid < 0) { perror("clone"); return 1; }
    close(cfg.sync_fd[0]); // Đóng đầu đọc phía cha

    // Gắn child PID vào cgroups v2 (giả sử thư mục đã tạo sẵn)
    char pid_str[32];
    snprintf(pid_str, sizeof(pid_str), "%d", pid);
    write_file("/sys/fs/cgroup/minibox/cgroup.procs", pid_str);

    // Đóng sync_fd[1] -> báo hiệu cho child thoát khỏi read() và pivot_root!
    close(cfg.sync_fd[1]);

    int status = 0;
    waitpid(pid, &status, 0);
    free(stack);
    return WIFEXITED(status) ? WEXITSTATUS(status) : 1;
}
```

### Lớp 3 — Cảnh báo Lỗi Đồng bộ & Bài học CVE-2019-5736

Viết một container runtime an toàn không chỉ dừng ở việc gọi đúng syscall mà còn nằm ở **vệ sinh File Descriptor và ranh giới thực thi**. Một lỗ hổng chấn động lịch sử ngành container — **CVE-2019-5736** ảnh hưởng tới `runc`/Docker/Kubernetes — bắt nguồn từ một chi tiết tinh tế ngay ở giai đoạn `docker exec`:
- Khi `runc` dùng `setns()` nhảy vào container đang chạy, tệp nhị phân `/proc/self/exe` trên host vẫn còn tham chiếu. Kẻ tấn công bên trong container (khi có quyền chạy binary tùy ý với `exec`) lừa mở chính file descriptor tới `/proc/<runc_pid>/exe` rồi ghi đè tệp nhị phân `/usr/bin/runc` ngoài máy chủ host ngay sau khi tiến trình `runc` thoát!
- **Cách `runc` vá triệt để:** Trước khi bước vào không gian của container, runtime tạo một bản sao sạch tạm thời của chính binary mình trên **`memfd_create()`** nằm thuần túy trong RAM (hoặc đóng dấu chỉ-đọc không thể ghi ngược), tuyệt đối không bao giờ giữ bất kỳ file descriptor nào trỏ ra tệp nhị phân thực thi ngoài đĩa của host! Tương tự, mọi file descriptor phụ trợ phải luôn bật cờ **`O_CLOEXEC`** để nhân tự động đóng sạch khi `execve` chạy ứng dụng đích.

---

## 6.2. Đặc tả OCI Runtime Spec (`config.json`), Kiến trúc Shim (`containerd` → `runc`/`crun`)

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong thực tế sản xuất, người ta không chạy trực tiếp đoạn mã C ở trên bằng tay. Giữa câu lệnh cấp cao (`docker run` hay `kubectl apply`) và các lời gọi nhân Linux tồn tại một kiến trúc tách lớp chuẩn hóa của **Open Container Initiative (OCI)**:
- Tại sao **Docker Engine** hay **Kubernetes** phải đẻ ra thêm tiến trình trung gian **`containerd-shim`** cho mỗi container thay vì để `containerd` tự gọi thẳng `clone()`?
- Điều gì xảy ra nếu ta cần nâng cấp hoặc khởi động lại daemon `containerd` mà **không làm sập** hàng chục container đang phục vụ khách hàng trên node?

### Lớp 2 — Vòng đời `containerd → shim → runc/crun` & Giải phẫu `config.json`

Chuỗi phân tách trách nhiệm theo chuẩn **CRI / OCI Runtime Spec** vận hành theo 4 mắt xích rõ ràng:

```text
  [1] Docker CLI / Kubelet (CRI Client)
         │ gRPC (Container Runtime Interface)
         ▼
  [2] containerd (Quản lý tải OCI Image, bung OverlayFS snapshot, điều phối mạng CNI)
         │ Khởi chạy 1 tiến trình shim cho mỗi Pod/Container rồi tách rời
         ▼
  [3] containerd-shim-runc-v2 (Trình canh gác Daemonless)
         │ - Làm PR_SET_CHILD_SUBREAPER nhận nuôi PID 1 container
         │ - Giữ FIFO pipes stdin/stdout/stderr & lưu exit code khi container chết
         │ - Sinh runc/crun khởi tạo container, xong việc runc TỰ THOÁT!
         ▼
  [4] runc / crun / youki (OCI Low-Level Runtime — Tồn tại < 50ms)
         │ Đọc bundle/config.json -> gọi clone() -> cgroups -> pivot_root -> seccomp -> execve()
         ▼
  [5] Tiến trình Ứng dụng Đích (PID 1 bên trong Container!)
```

Nhờ có **`containerd-shim`** đứng làm người giám hộ (và giữ các ống nối I/O của container), chính bản thân **`runc`/`crun` thoát ngay lập tức** sau khi `execve` trao quyền cho ứng dụng đích! Hậu quả tuyệt vời: bạn có thể nâng cấp hoặc khởi động lại toàn bộ dịch vụ `dockerd` hoặc `containerd` ngoài host mà **mọi container đang chạy vẫn sống bình thường không hề hay biết**!

Toàn bộ "hợp đồng giao tiếp" giữa tầng trên (`containerd`) và tầng dưới (`runc`/`crun`) là một tệp văn bản JSON duy nhất mang tên **`config.json`** nằm cạnh thư mục `rootfs/` (gọi chung là **OCI Bundle**). Dưới đây là giải phẫu cấu trúc cốt lõi của một tệp `config.json` chuẩn OCI v1.2+:

```json
{
  "ociVersion": "1.2.0",
  "process": {
    "terminal": false,
    "user": { "uid": 1000, "gid": 1000 },
    "args": ["/usr/bin/python3", "app.py"],
    "env": ["PATH=/usr/local/bin:/usr/bin:/bin", "APP_ENV=prod"],
    "cwd": "/app",
    "noNewPrivileges": true,
    "capabilities": {
      "bounding":    ["CAP_NET_BIND_SERVICE"],
      "effective":   ["CAP_NET_BIND_SERVICE"],
      "inheritable": [],
      "permitted":   ["CAP_NET_BIND_SERVICE"],
      "ambient":     []
    },
    "rlimits": [{ "type": "RLIMIT_NOFILE", "hard": 65536, "soft": 65536 }]
  },
  "root": { "path": "rootfs", "readonly": true },
  "hostname": "api-container-01",
  "mounts": [
    { "destination": "/proc", "type": "proc", "source": "proc" },
    { "destination": "/tmp", "type": "tmpfs", "source": "tmpfs",
      "options": ["nosuid", "noexec", "nodev", "size=64m"] }
  ],
  "linux": {
    "uidMappings": [{ "containerID": 0, "hostID": 100000, "size": 65536 }],
    "gidMappings": [{ "containerID": 0, "hostID": 100000, "size": 65536 }],
    "namespaces": [
      { "type": "pid" }, { "type": "network" }, { "type": "ipc" },
      { "type": "uts" }, { "type": "mount" },   { "type": "user" },
      { "type": "cgroup" }
    ],
    "resources": {
      "memory": { "limit": 536870912, "reservation": 419430400 },
      "cpu":    { "quota": 50000, "period": 100000, "shares": 1024 },
      "pids":   { "limit": 128 }
    },
    "maskedPaths":   ["/proc/kcore", "/proc/keys", "/sys/firmware"],
    "readonlyPaths": ["/proc/bus", "/proc/irq", "/proc/sys", "/proc/sysrq-trigger"],
    "seccomp": {
      "defaultAction": "SCMP_ACT_ERRNO",
      "architectures": ["SCMP_ARCH_X86_64"],
      "syscalls": [
        { "names": ["read", "write", "openat", "close", "futex", "exit_group"], "action": "SCMP_ACT_ALLOW" }
      ]
    }
  }
}
```

Hãy quan sát cách mọi phần trong `config.json` ánh xạ 1-1 tới các nguyên thủy Linux ta đã giải phẫu ở Ch.03–Ch.05:
- `root.readonly: true` → `mount(..., MS_RDONLY | MS_REMOUNT)` sau `pivot_root`.
- `process.noNewPrivileges: true` → `prctl(PR_SET_NO_NEW_PRIVS, 1)`.
- `process.capabilities` → 5 tập mặt nạ Capabilities (`CapBnd`, `CapEff`, `CapInh`, `CapPrm`, `CapAmb`).
- `linux.resources` → ghi thẳng xuống `/sys/fs/cgroup/.../memory.max`, `memory.high`, `cpu.max`, `pids.max`!
- `linux.seccomp` → biên dịch thành mảng lệnh cBPF `sock_fprog` nạp qua syscall `seccomp(SECCOMP_SET_MODE_FILTER, ...)`.

### Lớp 3 — So sánh Thực chiến `runc` (Go) vs `crun` (C) vs `youki` (Rust) Năm 2026

| Tiêu chí Kỹ thuật | `runc` (Go + CGO `nsenter`) | `crun` (C thuần) | `youki` (Rust) |
| :--- | :--- | :--- | :--- |
| **Đặc điểm Runtime** | Runtime OCI tham chiếu đầu tiên của Docker/OCI; buộc phải nhúng thư viện C `nsenter` chạy qua `__attribute__((constructor))` trước khi Go runtime đẻ thread để gọi được `setns(CLONE_NEWUSER)`! | Viết hoàn toàn bằng C nhẹ nhàng, không GC, không cần khởi tạo thread pool ẩn, liên kết trực tiếp `libseccomp` & `yajl`. | Viết bằng Rust với an toàn bộ nhớ lúc biên dịch, tránh các lỗi tràn bộ đệm / UAF truyền thống của C. |
| **Tốc độ Khởi chạy (100 containers tuần tự)** | ~2,2–3,0 giây (nặng phần nạp Go runtime mỗi lần gọi). | **~0,9–1,2 giây** (nhanh hơn ~2×–2,5×, mặc định trên Fedora, Podman, CRI-O). | ~1,1–1,5 giây (tiệm cận `crun`). |
| **Tiêu thụ Bộ nhớ** | Cao hơn rõ rệt trong khoảnh khắc khởi tạo. | Rất thấp (phù hợp Edge, IoT, serverless mật độ cao). | Thấp và ổn định. |
| **Mở rộng Wasm / Rust 2026** | Hỗ trợ qua shim tách riêng (`containerd-shim-wasmtime`). | Tích hợp trực tiếp plugin WasmEdge / Wasmtime ngay trong `crun`. | Dùng cùng hệ sinh thái Rust (`youki` + `runwasi`). |

*(Lưu ý xu hướng WASI 2026: Với **`runwasi`** / **`spin-kube`**, các hàm serverless siêu nhỏ chạy thẳng WebAssembly Component Model dưới danh nghĩa một Pod Kubernetes tiêu chuẩn thông qua `RuntimeClass` mà không cần bung cả hệ điều hành Alpine/Debian vào `OverlayFS`!)*

---

## 6.3. An ninh Container Sản xuất, MicroVM (`Firecracker`/`Kata`) & Toàn cảnh 2026

### Lớp 1 — Bài toán & Trực giác Thực tế

Quay lại Ngộ nhận #2 ở Chương 0: **mọi container chuẩn (`runc`/`crun`) đều chia sẻ chung một nhân Linux duy nhất**. Dù bạn đã khóa kín Capabilities, bật `UserNS`, đặt `seccomp-bpf` và `readOnlyRootFilesystem`, tiến trình ứng dụng vẫn giao tiếp qua hơn 300 syscall xuống cùng một vùng nhớ Ring 0.

Vậy đặt ra bài toán sống còn cho các nền tảng đám mây, CI/CD runner, hay nền tảng thực thi mã nguồn AI (*Code Interpreter / Agent Sandboxes*) năm 2026: **Nếu bạn phải chạy mã nguồn hoàn toàn không tin cậy do người dùng lạ gửi lên trên cùng một máy chủ vật lý, liệu `Namespaces + cgroups + seccomp` có đủ an toàn không?**

### Lớp 2 — So sánh Định lượng 3 Ranh giới Cô lập (Namespaces vs gVisor vs MicroVM)

```text
  [1. Standard Hardened Container]    [2. User-Space Kernel Sandbox]    [3. Hardware MicroVM]
     (runc / crun + UserNS)                (gVisor — runsc)               (Firecracker / Kata)
  ┌──────────────────────────────┐    ┌──────────────────────────────┐    ┌────────────────────────┐
  │ App (PID 1, Cap Drop, RO FS) │    │ App (bên trong Sandbox)      │    │ App + Thư viện         │
  ├──────────────────────────────┤    ├──────────────────────────────┤    ├────────────────────────┤
  │ seccomp-bpf + Namespaces     │    │ Sentry (Nhân giả lập viết Go │    │ Guest Linux Kernel     │
  │ + cgroups v2                 │    │ chặn 100% syscall ở UserMode)│    │ (Nhân riêng biệt!)     │
  ├──────────────────────────────┤    ├──────────────────────────────┤    ├────────────────────────┤
  │  CHIA SẺ CHUNG HOST KERNEL   │    │  Chỉ dùng ~20 syscall ra Host│    │  KVM / VMM Hardware    │
  │  (~300+ syscalls surface)    │    │  Host Linux Kernel           │    │  Host Linux Kernel     │
  └──────────────────────────────┘    └──────────────────────────────┘    └────────────────────────┘
```

| Tiêu chí Đánh giá | Hardened OCI Container (`crun`/`runc`) | `gVisor` (`runsc` — User-Space Kernel) | `Firecracker` / `Kata Containers` (MicroVM) |
| :--- | :--- | :--- | :--- |
| **Ranh giới Cô lập** | Phần mềm nhân Linux (Namespaces + Seccomp + LSM). | Nhóm nhân giả lập bằng Go (**Sentry**): chặn 100% syscall qua `systrap` hoặc KVM, chỉ gọi ~20 syscall an toàn xuống host. | **Phần cứng CPU (Intel VT-x / AMD-V / ARM Virtualization)** qua KVM; mỗi sandbox có **Guest Kernel riêng biệt**. |
| **Thời gian Khởi động** | **~15–50 ms** | ~50–120 ms | **~100–150 ms** (Firecracker ~125 ms với nhân tối giản bỏ PCI/BIOS cổ điển). |
| **Chi phí Bộ nhớ Nền** | **< 2–5 MB** (chia sẻ Page Cache trực tiếp qua OverlayFS!). | ~15–25 MB cho tiến trình Sentry/Gofer. | **~5–30 MB** (không chia sẻ tự nhiên Page Cache giữa các MicroVM nếu thiếu Virtio-FS/DAX). |
| **Chi phí Hiệu năng Syscall/I/O** | **~0%** (thực thi trực tiếp tốc độ gốc). | Đáng kể trên tải nặng I/O tệp nhỏ hoặc gọi nhiều syscall liên tục do phải dịch qua Sentry/Gofer. | Rất thấp cho CPU/Memory (~1–3%), tốn nhẹ qua thiết bị ảo `virtio-net`/`virtio-blk`. |
| **Trường hợp Dùng Tối ưu 2026** | Microservices tin cậy trong nội bộ doanh nghiệp, workloads cần GPU/hiệu năng cực đại. | Kubernetes đa thuê bao vừa, sandbox CI build không tin cậy. | Serverless FaaS (AWS Lambda/Fargate), AI Code Execution Sandbox, nền tảng chạy code người dùng lạ. |

:::concept 5 Lớp Phòng thủ Chiều sâu (Defense-in-Depth) cho Container Năm 2026
Ngay cả khi chạy ứng dụng tin cậy nội bộ bằng container chuẩn, bộ quy tắc vàng năm 2026 yêu cầu đóng kín đủ 5 chốt chặn sau:
1. **Không chạy quyền Root thật (`UserNS` / `hostUsers: false`):** Dùng User Namespace ánh xạ `UID 0` container sang `UID >= 100000`, hoặc chạy thẳng tài khoản `non-root` (`USER 65532:65532` như ảnh *Distroless*).
2. **Triệt tiêu leo thang quyền (`allowPrivilegeEscalation: false` + `capabilities.drop: ["ALL"]`):** Bật `NoNewPrivs`, xóa sạch `CapBnd`, chỉ bổ sung lại đúng 1 capability nếu thật sự cần (như `CAP_NET_BIND_SERVICE`).
3. **Hệ thống tệp Bất biến (`readOnlyRootFilesystem: true`):** Cấm tiến trình ghi bất kỳ mã độc hay tệp nhị phân mới nào vào rootfs; chỉ cấp `emptyDir` / `tmpfs` (`noexec,nosuid`) cho `/tmp`.
4. **Lọc Syscall & Chính sách eBPF Thời gian thực (`seccomp` + `Tetragon`/`Falco`):** Giữ profile `RuntimeDefault` của seccomp và dùng **eBPF LSM (Linux Security Modules — `Tetragon` / `Cilium`)** trực tiếp trong nhân để chặn ngay tại chỗ các hành vi bất thường như tiến trình web bỗng nhiên gọi `execve("/bin/sh")` hoặc mở kết nối tới IP Metadata Cloud (`169.254.169.254`)!
5. **Toàn vẹn Chuỗi cung ứng (`SBOM` + `SLSA` + `Sigstore Cosign` + `Composefs`):** Mọi OCI Image được ký mật mã không cần khóa tĩnh dài hạn (OIDC keyless signing với Cosign) kèm bảng thành phần SBOM; cụm Kubernetes chỉ cho phép kéo ảnh đã xác minh chữ ký và đối chiếu digest `sha256:...` bất biến.
:::

### Lớp 3 — Tổng kết Hợp nhất 2026: Sợi chỉ Đỏ Giữa Git và Container

Hãy dừng lại một phút và nhìn lại toàn bộ hành trình 7 chương bạn vừa đi qua — từ byte `"blob 25\0"` đầu tiên ở Chương 1 cho tới `Firecracker` và `eBPF` ở Chương 6:

:::modern2026 Bức tranh Toàn cảnh 2026: Sự Hội tụ Kiến trúc Git & Cloud-Native Containers | status=valid
Đến năm 2026, cả hai hệ sinh thái **Git** và **Linux Container** đều chứng minh sự thắng lợi tuyệt đối của cùng một mô hình thiết kế gốc:
1. **Định danh Bất biến theo Nội dung (Cryptographic CAS):**
   - Trong **Git**, mã hóa chuyển dịch sang **SHA-256** (`objectFormat=sha256`), kết hợp **MIDX + Bitmap**, **Commit-Graph**, **Reftable** và **Partial Clone + Sparse-Checkout + Scalar** để giữ trọn vẹn tính toàn vẹn Merkle ngay trên kho mã nguồn hàng chục gigabyte.
   - Trong **Container**, mọi tầng ảnh OCI và manifest dùng chung chuẩn **SHA-256 Digest**, tiến hóa lên **Composefs (`fs-verity`)** kiểm chứng từng trang bộ nhớ đọc từ đĩa và **Lazy Pulling (`eStargz`/`Nydus`/`SOCI`)** chỉ kéo phần dữ liệu thực dùng.
2. **Biến đổi Tầng trên Nhẹ nhàng (Copy-on-Write) + Ranh giới Thực thi Minh bạch:**
   - Git dùng **`.git/index` + Merge-ORT + Reflog** để sửa mã an toàn không mất dấu vết.
   - Linux Container dùng **`OverlayFS` (`metacopy`) + 8 Namespaces (`UserNS` mặc định) + `cgroups v2` (PSI) + `crun`/`youki` + `eBPF Cilium/Tetragon`** — hoặc nâng lên ranh giới phần cứng **Kata/Firecracker MicroVMs** khi cần cô lập tuyệt đối.

Khi đã nắm vững những cấu trúc dữ liệu và lời gọi hệ thống gốc này, mọi công cụ mới xuất hiện trong tương lai — dù mang tên Docker, Podman, Kubernetes, Nix hay AI Sandbox — đều chỉ là những cách tổ chức lại chính những viên gạch bất biến mà bạn đã tự tay giải phẫu từ Chương 0 đến Chương 6.
:::
