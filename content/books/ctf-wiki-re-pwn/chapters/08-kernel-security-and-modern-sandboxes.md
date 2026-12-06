# Chương 8: Bảo mật Nhân Hệ điều hành (Linux Kernel) & Kiến trúc Sandbox Hiện đại

Xuyên suốt bảy chương trước, toàn bộ không gian phân tích nằm trong **không gian người dùng (User Space — Ring 3)**, nơi mỗi tiến trình chỉ hoạt động trong không gian địa chỉ ảo bị cô lập riêng và chịu sự giám sát tuyệt đối của hệ điều hành. Tuy nhiên, trong kiến trúc máy tính hiện đại, mọi hàng rào phòng thủ ở tầng người dùng rốt cuộc đều dựa trên một nền móng niềm tin chung: **nhân hệ điều hành (Kernel Space — Ring 0)** và **kiến trúc cô lập đa tiến trình (Sandboxing)** của các phần mềm phức tạp như container và trình duyệt web.

Khác với ứng dụng người dùng, nhân Linux vận hành toàn bộ trình điều khiển thiết bị, hệ thống tệp, ngăn xếp mạng và bộ lập lịch trong **một không gian địa chỉ đặc quyền duy nhất**. Một khiếm khuyết an toàn bộ nhớ đơn lẻ ở tầng nhân không còn chỉ ảnh hưởng đến một tiến trình riêng lẻ mà có thể phá vỡ hoàn toàn ranh giới cách ly giữa mọi người dùng và container trên cùng một máy chủ. Tương tự, với các phần mềm tiếp xúc liên tục với mã và dữ liệu không tin cậy ở tốc độ cao như trình duyệt web, thực tiễn kỹ thuật đã chứng minh rằng không thể kỳ vọng tuyệt đối vào việc loại bỏ 100% lỗi bộ nhớ trong hàng chục triệu dòng mã C++; thay vào đó, hệ thống phải được kiến tạo quanh nguyên lý **Phòng thủ theo Chiều sâu (Defense-in-Depth)** và **Cô lập Tác động (Containment / Sandboxing)**.

Chương cuối cùng này tổng hợp và mở rộng có hệ thống tri thức nền từ các chuyên mục `pwn/linux/kernel-mode/` và `pwn/browser/` của *CTF Wiki* theo góc độ giải phẫu hệ thống và kỹ thuật phòng thủ hiện đại. Ta sẽ lần lượt đi qua năm trụ cột cốt lõi: **(1) mô hình đặc quyền `struct cred` và ranh giới User/Kernel**; **(2) kiến trúc cấp phát SLUB/kmalloc cùng các cơ chế cô lập cache**; **(3) hệ thống phòng thủ phần cứng — nhân (SMEP, SMAP, KPTI, KASLR, KCFI, FineIBT)**; **(4) trình xác minh eBPF và bộ nguyên thủy cô lập tiến trình Linux (Namespaces, cgroups v2, Seccomp-BPF, Landlock LSM)**; và **(5) kiến trúc đa tiến trình, giao tiếp Mojo IPC cùng V8 Sandbox / Ubercage của trình duyệt Chromium**.

---

## 8.1. Mô hình Đặc quyền `struct cred` & Ranh giới Cách ly User/Kernel

### Vòng Bảo vệ Phần cứng & Đường chuyển Ngữ cảnh `entry_SYSCALL_64`

Trên kiến trúc x86-64, bộ xử lý cưỡng chế phân tách đặc quyền thông qua các vòng bảo vệ phần cứng (**Protection Rings**): mã ứng dụng chạy ở **Ring 3 (CPL = 3)** không có quyền truy cập trực tiếp thanh ghi điều khiển (`CR0`, `CR3`, `CR4`), bảng mô tả ngắt (`IDT`) hay các lệnh I/O đặc quyền, trong khi nhân Linux vận hành tại **Ring 0 (CPL = 0)** với toàn quyền phần cứng. (Trên ARM64, hai mức tương ứng là `EL0` và `EL1`; trên RISC-V là `U-mode` và `S-mode`.)

Mọi tương tác hợp lệ giữa tiến trình người dùng và nhân đều đi qua cổng hẹp được kiểm soát chặt chẽ là **lời gọi hệ thống (`syscall`)**, **ngoại lệ CPU (exceptions)** hoặc **ngắt phần cứng (interrupts)**. Khi ứng dụng thực thi lệnh `syscall` trên x86-64, CPU tự động nâng đặc quyền lên Ring 0, lưu địa chỉ trả về `RIP` vào `RCX`, lưu `RFLAGS` vào `R11` và nhảy tới điểm vào `entry_SYSCALL_64` được đăng ký trong thanh ghi mô hình `MSR_LSTAR`:

```text
User Space (Ring 3, User PGD, User RSP, User GS)
   │  syscall (CPU: CPL 3 -> 0, RIP -> RCX, RFLAGS -> R11, jump MSR_LSTAR)
   ▼
entry_SYSCALL_64 (Trampoline Entry Stack)
   ├── 1. swapgs                 : Hoán đổi GS sang vùng per-CPU của nhân
   ├── 2. SWITCH_TO_KERNEL_CR3   : Chuyển bảng trang từ User PGD sang Kernel PGD (KPTI)
   ├── 3. Chuyển RSP             : Đổi sang ngăn xếp nhân riêng của luồng (thread stack)
   ├── 4. Dựng struct pt_regs    : Lưu toàn bộ thanh ghi người dùng lên đỉnh kernel stack
   └── 5. do_syscall_64()        : Kiểm tra Seccomp, tra cứu sys_call_table & thực thi
   │
   ▼  Hoàn tất dịch vụ nhân
entry_SYSCALL_64_after_hwframe
   ├── Khôi phục thanh ghi từ struct pt_regs (xóa sạch thanh ghi dư tránh rò rỉ)
   ├── SWITCH_TO_USER_CR3        : Trả bảng trang về User PGD (KPTI)
   ├── swapgs                    : Trả GS về giá trị người dùng
   └── sysretq / iretq           : Hạ đặc quyền về Ring 3 một cách nguyên tử
```

Ranh giới trao đổi dữ liệu giữa hai vùng không bao giờ cho phép mã nhân giải tham chiếu trực tiếp một con trỏ từ không gian người dùng. Thay vào đó, mọi phép đọc/ghi bắt buộc đi qua cặp hàm **`copy_from_user()`** và **`copy_to_user()`** cùng cơ chế **`CONFIG_HARDENED_USERCOPY`**. Bộ kiểm tra này xác minh rằng: (a) vùng địa chỉ người dùng nằm hoàn toàn dưới ngưỡng `TASK_SIZE` (chặn truyền địa chỉ nhân giả mạo), (b) vùng đích bên trong nhân không vượt ranh giới khung ngăn xếp hiện tại hay ranh giới đối tượng SLUB, và (c) chỉ những trường dữ liệu được đánh dấu tường minh (*usercopy whitelist*) bên trong `kmem_cache` mới được phép sao chép qua biên User/Kernel.

### Giải phẫu Bất biến Đặc quyền: `task_struct` & `struct cred`

Trong nhân Linux, mỗi luồng thực thi được đại diện bởi cấu trúc **`struct task_struct`**. Tuy nhiên, thay vì lưu trực tiếp các định danh người dùng (`uid`, `gid`) ngay trong `task_struct`, Linux tách toàn bộ thông tin ủy quyền sang một đối tượng độc lập là **`struct cred`** (định nghĩa trong `include/linux/cred.h`), và gắn vào `task_struct` qua hai con trỏ được bảo vệ bằng RCU: `const struct cred __rcu *real_cred` (chứng chỉ khách quan thực tế của tiến trình) và `const struct cred __rcu *cred` (chứng chỉ chủ quan đang áp dụng cho lời gọi hệ thống hiện thời).

```c
/* Lược trích các trường cốt lõi của struct cred (include/linux/cred.h) */
struct cred {
    atomic_long_t   usage;          /* Bộ đếm tham chiếu vòng đời đối tượng */
    kuid_t          uid;            /* Real UID của tiến trình */
    kgid_t          gid;            /* Real GID của tiến trình */
    kuid_t          suid;           /* Saved set-user-ID */
    kgid_t          sgid;           /* Saved set-group-ID */
    kuid_t          euid;           /* Effective UID (dùng kiểm tra quyền truy cập tệp) */
    kgid_t          egid;           /* Effective GID */
    kuid_t          fsuid;          /* UID dùng riêng cho tầng VFS */
    kgid_t          fsgid;          /* GID dùng riêng cho tầng VFS */
    unsigned        securebits;     /* Cờ kiểm soát giữ/hủy capabilities khi execve */
    kernel_cap_t    cap_inheritable;/* Tập năng lực (POSIX Capabilities) kế thừa */
    kernel_cap_t    cap_permitted;  /* Tập năng lực tối đa được phép kích hoạt */
    kernel_cap_t    cap_effective;  /* Tập năng lực đang có hiệu lực thực tế */
    kernel_cap_t    cap_bset;       /* Bounding set — trần năng lực không thể vượt */
    kernel_cap_t    cap_ambient;    /* Ambient capabilities truyền qua execve */
    struct user_namespace *user_ns; /* Không gian tên người dùng quản lý ánh xạ UID */
    void            *security;      /* Ngữ cảnh mở rộng cho LSM (SELinux/AppArmor/Landlock) */
};
```

:::concept Bất biến Copy-on-Write (COW) & RCU của `struct cred`
Một nguyên tắc thiết kế bảo mật cốt lõi trong Linux là **đối tượng `struct cred` sau khi đã được gắn cho tiến trình là hoàn toàn bất biến (immutable)**, nhờ đó nhiều luồng hoặc tiến trình con sau `fork()` có thể chia sẻ an toàn cùng một bản thể `cred` mà không cần khóa đọc (chỉ đọc không khóa qua RCU). Mọi thay đổi đặc quyền hợp lệ (như `setuid()`, chuyển đổi `execve()` trên tệp SUID) đều phải tuân theo giao thức 3 bước:
1. Gọi `prepare_creds()` để cấp phát một bản sao `struct cred` mới độc lập từ bộ nhớ đệm chuyên biệt **`cred_jar`**.
2. Cập nhật các trường `uid`/`cap_*` trên bản sao mới chưa ai nhìn thấy.
3. Gọi `commit_creds(new)` để xác thực tính hợp lệ, hoán đổi con trỏ `current->cred` nguyên tử bằng `rcu_assign_pointer()` và giảm bộ đếm tham chiếu của bản cũ để giải phóng sau chu kỳ ân hạn RCU.

Về mặt phòng thủ, chính vì `struct cred` tập trung toàn bộ quyền lực hệ thống (từ `uid`/`euid` đến tập `capabilities` và con trỏ ngữ cảnh LSM `security`), việc tách riêng `cred_jar` khỏi các phân vùng bộ nhớ động đa dụng là yêu cầu sống còn để ngăn lỗi hỏng bộ nhớ từ các cấu trúc dữ liệu khác lan sang đối tượng chứng chỉ.
:::

---

## 8.2. Kiến trúc Cấp phát SLUB/`kmalloc` & Cô lập Cache trong Nhân

### Cấu trúc Phân tầng của Bộ cấp phát SLUB

Khác với `ptmalloc2` ở không gian người dùng quản lý từng khối kích thước biến thiên trên vùng nhớ liền kề, nhân Linux quản lý hàng triệu đối tượng cấu trúc nhỏ (như `inode`, `dentry`, `sk_buff`, `cred`, `msg_msg`) thông qua **bộ cấp phát SLUB** (*Unqueued Slab Allocator*, nay là bộ cấp phát slab duy nhất còn lại sau khi `SLAB` và `SLOB` chính thức bị loại bỏ khỏi Linux 6.8).

SLUB tổ chức bộ nhớ theo mô hình đối tượng đồng kích thước (**object caches**) quản lý bởi `struct kmem_cache`, vận hành theo kiến trúc hai tầng tối ưu cho hệ thống đa lõi:

1. **Đường nhanh cục bộ mỗi lõi CPU (`struct kmem_cache_cpu`)**: Mỗi lõi CPU sở hữu riêng một trang slab đang hoạt động (`page`/`slab`) kèm con trỏ `freelist` trỏ tới đối tượng rỗi đầu tiên. Trong trạng thái bình thường, cả cấp phát (`kmem_cache_alloc`) lẫn giải phóng (`kmem_cache_free`) trên cùng lõi CPU chỉ tốn vài chu kỳ lệnh bằng thao tác nguyên tử cục bộ (không cần khóa spinlock toàn cục).
2. **Tầng nút NUMA chia sẻ (`struct kmem_cache_node`)**: Khi slab cục bộ của một lõi cạn sạch hoặc đầy, lõi đó mới chạm tới khóa `list_lock` của nút NUMA tương ứng để rút hoặc trả lại các slab bán phần (*partial slabs*). Khi toàn bộ nút cạn slab, SLUB gọi bộ cấp phát trang nền (**Buddy Allocator**) để xin thêm các khối trang vật lý liên tiếp ($2^{\text{order}} \times 4\text{ KB}$).

Các cấu trúc dữ liệu thường xuyên cấp phát có bộ đệm riêng (ví dụ `cred_jar`, `filp`, `task_struct`), trong khi các lời gọi cấp phát đa dụng `kmalloc(size, gfp_flags)` được định tuyến vào các lớp kích thước lũy thừa bậc hai và kích thước trung gian: `kmalloc-8`, `16`, `32`, `64`, `96`, `128`, `192`, `256`, `512`, `1024`, `2048`, `4096`, `8192`.

### Rủi ro Chia sẻ Cache (Cross-Cache / Aliasing) & 5 Trụ cột Gia cố SLUB Hiện đại

Trong thiết kế nguyên thủy tối ưu RAM, SLUB đặt con trỏ `freelist` trực tiếp bên trong vùng dữ liệu của đối tượng vừa giải phóng (tương tự siêu dữ liệu nội băng của `ptmalloc2`) và áp dụng kỹ thuật **hợp nhất bộ đệm (Slab Merging / Aliasing)**: nếu hai `kmem_cache` có cùng kích thước đối tượng và cùng cờ cấu hình, SLUB gộp chúng dùng chung một nhóm slab vật lý. Hệ quả bảo mật nghiêm trọng là hiện tượng **xung đột kiểu nội bộ nhân (in-kernel type confusion)**: một lỗi Use-After-Free hoặc tràn biên trên đối tượng dữ liệu ít nhạy cảm nằm chung slab có thể làm hỏng cấu trúc điều khiển (chứa con trỏ hàm hoặc dữ liệu đặc quyền) thuộc một phân hệ khác.

Để triệt tiêu tận gốc bề mặt rủi ro này, nhân Linux giai đoạn 5.14–6.12 đã xây dựng năm lớp gia cố SLUB sâu rộng:

| Cơ chế Gia cố SLUB | Tùy chọn Cấu hình / Tham số Khởi động | Cơ chế Kỹ thuật & Bất biến Bảo vệ |
| :--- | :--- | :--- |
| **Cô lập Accounting (`kmalloc-cg-*`)** | `CONFIG_MEMCG_KMEM` + `SLAB_ACCOUNT` | Tạo tập cache tách biệt hoàn toàn (`kmalloc-cg-*`) cho đối tượng cấp phát với cờ `GFP_KERNEL_ACCOUNT` (thường do tiến trình người dùng kích hoạt); các cấu trúc nhạy cảm như `cred_jar`, `task_struct`, `mm_struct` mang cờ `SLAB_ACCOUNT` không bao giờ trộn lẫn với `kmalloc-*` thường. |
| **Tắt Hợp nhất Slab** | `slab_nomerge` (`CONFIG_SLAB_MERGE_DEFAULT=n`) | Cấm tuyệt đối hành vi gộp các `kmem_cache` khác kiểu nhưng đồng kích thước; đảm bảo mỗi cấu trúc nhân chuyên biệt cư trú trên tập trang vật lý riêng biệt. |
| **Mã hóa Con trỏ Freelist** | `CONFIG_SLAB_FREELIST_HARDENED` | Thay vì lưu con trỏ `next` thô, SLUB lưu giá trị đã làm rối: $\text{encoded} = \text{ptr} \oplus \text{s->random} \oplus \text{swab}(\text{ptr\_addr})$, trong đó `s->random` là khóa ngẫu nhiên 64-bit sinh riêng cho từng cache lúc khởi tạo và `swab()` đảo thứ tự byte địa chỉ ô lưu trữ. Đồng thời phát hiện giải phóng kép (double-free) khi `object == freelist`. |
| **Ngẫu nhiên hóa Vị trí & Cache** | `CONFIG_SLAB_FREELIST_RANDOM` & `CONFIG_RANDOM_KMALLOC_CACHES` | `FREELIST_RANDOM` xáo trộn thứ tự các slot ngay khi khởi tạo trang slab mới (phá vỡ tính liền kề tất định). Đặc biệt từ Linux 6.6, **`CONFIG_RANDOM_KMALLOC_CACHES`** nhân bản mỗi lớp `kmalloc-*` thành **16 phân vùng độc lập** (`kmalloc-rnd-01-*` đến `kmalloc-rnd-16-*`) và định tuyến mỗi vị trí gọi `kmalloc()` vào một phân vùng dựa trên hàm băm địa chỉ lệnh gọi (`_RET_IP_`) kết hợp khóa bí mật mỗi lần khởi động — giảm xác suất hai đối tượng khác vị trí gọi nằm chung cache xuống còn $1/16$. |
| **Cô lập Xô Cấp phát & Xóa Sạch** | `CONFIG_SLAB_BUCKETS` (Linux 6.11+) & `init_on_alloc=1` / `init_on_free=1` | `SLAB_BUCKETS` tách các bộ đệm có kích thước do người dùng điều khiển (như `msg_msg`, `memdup_user`) sang các "xô" cấp phát riêng biệt hoàn toàn tách khỏi `kmalloc-*` hệ thống; `init_on_alloc`/`init_on_free` ghi 0 toàn bộ đối tượng lúc cấp phát/giải phóng nhằm triệt tiêu lỗi rò rỉ bộ nhớ chưa khởi tạo (*uninitialized memory disclosure*). |

---

## 8.3. Phòng thủ Phần cứng & Nhân: SMEP, SMAP, KPTI, KASLR, KCFI & FineIBT

Nếu các cơ chế gia cố SLUB bảo vệ cấu trúc dữ liệu bộ nhớ động, thì lớp phòng thủ kiến trúc phần cứng — trình biên dịch dưới đây tạo nên tường thành bảo vệ toàn vẹn thực thi của chính mã nhân.

### 1. Chặn Thực thi và Truy cập Không gian Người dùng: SMEP, SMAP & CR4 Pinning

Trong thế hệ phần cứng cũ, bảng trang khi CPU đang chạy ở Ring 0 vẫn ánh xạ đồng thời không gian địa chỉ người dùng; nếu luồng điều khiển nhân bị lệch sang một địa chỉ ở vùng thấp (User Space), CPU vẫn thản nhiên nạp lệnh hoặc đọc dữ liệu từ vùng người dùng dưới đặc quyền Ring 0. Hai tính năng phần cứng Intel/AMD (và đối ứng trên ARM64) đã đóng chặt lỗ hổng kiến trúc này:

- **SMEP (*Supervisor Mode Execution Prevention*, bit 20 của `CR4` — tương đương ARM64 `PXN`)**: Khi bật, mọi nỗ lực nạp lệnh thực thi tại một trang có cờ bảng trang `U/S = 1` (User page) trong lúc CPU đang ở Ring 0 đều lập tức phát sinh lỗi trang phần cứng (`#PF` — Kernel Panic/Oops), triệt tiêu hoàn toàn kỹ thuật nhảy về mã ở không gian người dùng (*ret2usr*).
- **SMAP (*Supervisor Mode Access Prevention*, bit 21 của `CR4` — tương đương ARM64 `PAN`)**: Mở rộng rào cản sang cả **dữ liệu**: khi CPU ở Ring 0, mọi phép đọc/ghi vào trang người dùng đều bị phần cứng chặn đứng (chặn chuyển ngăn xếp nhân về vùng người dùng hoặc đọc cấu trúc dữ liệu giả mạo ở User Space). Để các hàm hợp lệ như `copy_from_user()` vẫn làm việc được, phần cứng cung cấp cờ **`EFLAGS.AC` (*Alignment Check*)**: nhân chỉ mở cửa sổ truy cập tạm thời trong vài chỉ thị bằng cặp lệnh **`STAC`** (*Set AC*) ngay trước thao tác sao chép và lập tức khóa lại bằng **`CLAC`** (*Clear AC*) ngay sau đó.
- **Ghim Bit Điều khiển (`CR4 Pinning`)**: Trước đây, một chiến lược lý thuyết nhằm vô hiệu hóa SMEP/SMAP là tái sử dụng đoạn mã `native_write_cr4()` của nhân để xóa bit 20 và 21 của `CR4`. Từ Linux 5.3+, hàm `native_write_cr4()` thực thi cơ chế **CR4 Pinning**: luôn thực hiện phép `OR` bắt buộc với mặt nạ bất biến `cr4_pinned_bits` (chứa các bit `SMEP`, `SMAP`, `UMIP`, `FSGSBASE`) ngay trước lệnh `mov cr4, reg`, khiến việc tắt SMEP/SMAP lúc chạy bằng mã nhân trở nên bất khả thi.

### 2. Cách ly Bảng trang Nhân: KPTI (*Kernel Page Table Isolation*)

Ra đời từ Linux 4.15 nhằm hóa giải lỗ hổng kênh kề vi kiến trúc **Meltdown (CVE-2017-5754)** và chặn các kỹ thuật dò địa chỉ nhân qua độ trễ bộ đệm TLB/prefetch (chống vượt qua KASLR), **KPTI** phá bỏ truyền thống ánh xạ chung toàn bộ nhân trong bảng trang của tiến trình người dùng.

Mỗi tiến trình nay duy trì **hai cây bảng trang `PGD` song song** (đặt liền kề nhau trên hai trang vật lý liên tiếp để chuyển đổi nhanh bằng một phép `OR`/`AND` trên thanh ghi `CR3`):

- **User PGD (khi CPU chạy ở Ring 3)**: Chứa đầy đủ ánh xạ không gian người dùng, nhưng phía không gian nhân **chỉ giữ lại một tập tối thiểu tuyệt đối** gọi là vùng *entry area* (mã trampoline `entry_SYSCALL_64`, bảng `IDT`, `GDT`, `TSS` và khung đẩy thanh ghi tối thiểu). Toàn bộ mã nhân, dữ liệu nhân và ánh xạ vật lý (`physmap`) đều **vắng mặt hoàn toàn** khỏi bảng trang người dùng, khiến các lệnh thực thi suy đoán ở Ring 3 không có bất kỳ mục PTE hợp lệ nào để đọc trộm RAM nhân.
- **Kernel PGD (khi CPU chạy ở Ring 0)**: Ánh xạ đầy đủ không gian nhân và ánh xạ không gian người dùng nhưng đánh dấu toàn bộ trang người dùng là **cấm thực thi (`NX = 1`)**.
- **Tối ưu bằng PCID (*Process-Context Identifier*)**: Để tránh việc mỗi lần đổi `CR3` giữa User PGD và Kernel PGD lại phải xả sạch toàn bộ bộ đệm TLB gây suy giảm hiệu năng nghiêm trọng, Linux gán hai mã định danh ASID/PCID 12-bit khác nhau cho User và Kernel, đặt cờ `CR3_NOFLUSH` khi chuyển ngữ cảnh nhằm bảo toàn các mục TLB vẫn còn hợp lệ.

### 3. Ngẫu nhiên hóa Không gian Nhân: KASLR & FG-KASLR

**KASLR** (*Kernel Address Space Layout Randomization*) dịch chuyển ngẫu nhiên địa chỉ nền của phân đoạn mã nhân (`_text`), vùng ánh xạ tuyến tính RAM vật lý (`physmap`), vùng `vmalloc` và vùng mô tả trang `vmemmap` tại mỗi lần khởi động máy. Tuy nhiên, KASLR cổ điển mang hai giới hạn học thuật quan trọng: entropy trên không gian địa chỉ nhân bị giới hạn bởi yêu cầu căn chỉnh kích thước lớn (ví dụ căn chỉnh 2 MB cho trang lớn cho ~9–10 bit entropy trên phân đoạn mã), và vì toàn bộ hàm nhân cùng dịch chuyển theo một độ lệch hằng số duy nhất, chỉ cần rò rỉ một con trỏ mã nhân đơn lẻ là toàn bộ bố cục mã bị lộ.

Để giảm thiểu bề mặt rò rỉ thông tin, Linux áp dụng song song khóa thông tin hệ thống (`kernel.kptr_restrict=2`, `kernel.dmesg_restrict=1`, chặn `perf_event_paranoid`) và nghiên cứu hướng **FG-KASLR** (*Function Granular KASLR*) — sắp xếp lại ngẫu nhiên vị trí từng phân đoạn hàm (`.text.*`) độc lập nhau lúc khởi động thay vì chỉ dịch chuyển một khối tuyến tính duy nhất.

### 4. Toàn vẹn Luồng Điều khiển Tầng Nhân: KCFI & FineIBT

Ngay cả khi SMEP, SMAP và KPTI hoạt động hoàn hảo, một lỗi hỏng bộ nhớ trong nhân vẫn có thể nhắm tới việc ghi đè các **con trỏ hàm hợp lệ** (như bảng thao tác tệp `file_operations`, `seq_operations`, `tty_operations`) để chuyển hướng lệnh gọi gián tiếp `call rax` sang một hàm khác không đúng mục đích. Lớp phòng thủ **Toàn vẹn Luồng Điều khiển (CFI)** trên Linux 6.1–6.12 giải quyết trực diện bài toán này qua hai cấp độ bổ trợ lẫn nhau:

- **KCFI (*Kernel CFI*, Linux 6.1+, biên dịch bằng Clang `-fsanitize=kcfi`)**: Thay vì sử dụng bảng nhảy trung gian (*jump tables*) phức tạp và gây đứt gãy địa chỉ hàm của CFI thế hệ cũ, KCFI tính một **mã băm 32-bit đại diện cho chữ ký kiểu hàm** (tên kiểu trả về và kiểu các tham số) rồi đặt mã băm này vào một chỉ thị vô hại nằm **ngay trước điểm vào (`-4` byte)** của mọi hàm được lấy địa chỉ. Tại mỗi điểm gọi hàm gián tiếp (`call reg`), trình biên dịch chèn 3 lệnh kiểm tra đọc giá trị 32-bit tại `[reg - 4]` và so sánh với mã băm mong đợi; nếu sai lệch, CPU lập tức dừng bằng ngoại lệ `ud2` (trên x86-64) hoặc `brk` (trên ARM64). Nhờ đó, một lời gọi có chữ ký `int (*)(struct file *, ...)` chỉ có thể nhảy tới các hàm mang đúng chữ ký đó, thu hẹp tới >95% tập đích hợp lệ.
- **FineIBT (Linux 6.2+ trên CPU hỗ trợ Intel CET IBT)**: Bản thân phần cứng **Intel CET IBT** (*Indirect Branch Tracking*) chỉ đảm bảo rằng mọi lệnh `call/jmp` gián tiếp phải hạ cánh đúng vào một chỉ thị **`ENDBR64`** (cơ chế thô — *coarse-grained*, cho phép nhảy vào đầu bất kỳ hàm nào trong nhân). **FineIBT** kết hợp sức mạnh của phần cứng IBT với độ mịn chữ ký của KCFI: trình biên dịch đặt lệnh `ENDBR64` tại điểm vào phụ (`__cfi_<func>`) nằm trước hàm thật; tại đây, lệnh `ENDBR64` chặn nhảy vào giữa thân hàm, còn mã kiểm tra hash kế tiếp (so sánh mã băm kỳ vọng truyền trong thanh ghi `R10D` với hằng số băm của hàm) chặn nhảy sang hàm sai kiểu dữ liệu. Sự kết hợp này vừa đạt tốc độ gần như nguyên bản, vừa ngăn chặn đồng thời việc nhảy giữa thân hàm (JOP) lẫn gọi nhầm chữ ký hàm.

:::modern2026 Đánh giá năm 2026: Tường thành Phòng thủ Nhân Linux 6.12+ & Bước ngoặt Rust-for-Linux | status=evolved
So với bối cảnh nhân Linux 4.x–5.x từng được trình bày trong *CTF Wiki*, bức tranh bảo mật nhân Linux năm 2026 đã thay đổi về chất. Sự hội tụ của **`CONFIG_RANDOM_KMALLOC_CACHES`**, **`CONFIG_SLAB_BUCKETS`**, **`CONFIG_SLAB_FREELIST_HARDENED`**, **`CR4 Pinning`**, **KPTI**, **FineIBT/KCFI** và **ARM64 PAC + Shadow Call Stack (SCS)** đã triệt tiêu phần lớn các chuỗi xâm phạm truyền thống dựa trên tái sử dụng slab tất định và chuyển hướng lời gọi gián tiếp.

Song song với gia cố phản ứng, hai chuyển dịch cấu trúc đang định hình tương lai nhân Linux năm 2026:
1. **Rust-for-Linux trong Các Phân hệ Biên (Drivers & Filesystems)**: Thống kê dài hạn của Linux Kernel CVE cho thấy hơn 60–70% lỗi nghiêm trọng nằm ở tầng trình điều khiển và hệ thống tệp — nơi quản lý vòng đời con trỏ cực kỳ phức tạp. Việc đưa ngôn ngữ **Rust** vào nhân Linux (ổn định dần từ Linux 6.1 đến 6.12+ với các trình điều khiển mạng PHY, block, DRM và hệ thống tệp thử nghiệm) sử dụng *Borrow Checker* để đảm bảo an toàn bộ nhớ và an toàn đồng thời ngay tại thời điểm biên dịch, loại bỏ UAF và data race trước khi mã được nạp vào Ring 0.
2. **Kiểm toán Tự động Liên tục với Syzkaller & KASAN/KCSAN**: Hệ sinh thái kiểm thử mờ có định hướng theo độ phủ mã (**Syzkaller** chạy 24/7 trên nền hạ tầng *syzbot*) kết hợp với bộ phát hiện lỗi thời gian chạy trong nhân (**KASAN** cho lỗi bộ nhớ, **KCSAN** cho lỗi tranh chấp đa lõi, **KMSAN** cho bộ nhớ chưa khởi tạo) liên tục phát hiện và vá hàng nghìn lỗi tinh vi trước khi chúng kịp tồn tại trong các bản phát hành dài hạn (LTS).
:::

---

## 8.4. Trình Xác minh eBPF & Bộ Nguyên thủy Cô lập Tiến trình Linux

### Kiến trúc Trình Xác minh eBPF (eBPF Verifier)

**eBPF** (*extended Berkeley Packet Filter*) là bước tiến đột phá cho phép người dùng nạp các chương trình tùy chỉnh chạy trực tiếp bên trong nhân Linux (phục vụ lọc gói mạng XDP, giám sát quan sát hệ thống, thực thi chính sách LSM và cả lập lịch `sched_ext`) mà không cần biên dịch mô-đun nhân `.ko`. Để đảm bảo một chương trình không tin cậy không thể làm treo máy, đọc trộm bộ nhớ nhân hay phá vỡ an toàn kiểu dữ liệu khi chạy ở Ring 0, mọi bytecode eBPF trước khi được biên dịch JIT sang mã máy đều phải vượt qua cổng kiểm định nghiêm ngặt nhất trong nhân Linux: **eBPF Verifier** (`kernel/bpf/verifier.c`).

eBPF Verifier thực hiện phân tích tĩnh dựa trên lý thuyết **Diễn giải Trừu tượng (Abstract Interpretation)** qua hai pha liên tiếp:

1. **Pha 1 — Kiểm tra Cấu trúc Đồ thị Luồng Điều khiển (CFG & Tính Dừng)**: Verifier duyệt đồ thị lệnh theo chiều sâu (DFS) để xác nhận chương trình là một **đồ thị có hướng không chu trình (DAG)** — hoặc mọi vòng lặp đều có cận trên số lần lặp chứng minh được tĩnh (qua cơ chế *bounded loops* và iterator an toàn) — đồng thời bảo đảm tổng số lệnh phân tích nằm dưới ngưỡng tối đa, không có lệnh nhảy vượt biên, không có mã chết không hợp lệ. Điều này chứng minh toán học rằng chương trình chắc chắn dừng trong thời gian hữu hạn.
2. **Pha 2 — Mô phỏng Trạng thái & Theo dõi Miền Giá trị (`bpf_reg_state`)**: Verifier duyệt mọi đường thực thi khả dĩ và duy trì cho từng thanh ghi (`R0–R10`) lẫn ô ngăn xếp:
   - **Kiểu giá trị (`bpf_reg_type`)**: Phân biệt rạch ròi giữa số vô hướng (`SCALAR_VALUE`), con trỏ ngữ cảnh (`PTR_TO_CTX`), con trỏ ngăn xếp (`PTR_TO_STACK`), con trỏ bản đồ (`PTR_TO_MAP_VALUE`), và con trỏ có thể rỗng (`*_OR_NULL` — bắt buộc kiểm tra khác `NULL` trước khi giải tham chiếu).
   - **Miền giá trị & Số theo dõi từng bit (`tnum` — *Tracked Numbers*)**: Mỗi số vô hướng được theo dõi đồng thời bằng 4 cận nguyên (`smin_value`, `smax_value`, `umin_value`, `umax_value`) cùng cấu trúc bit mặt nạ `(value, mask)` của `tnum`. Nhờ theo dõi chính xác miền giá trị qua từng phép toán số học và dịch bit, Verifier chứng minh được mọi phép cộng chỉ số vào con trỏ bản đồ hay gói tin đều nằm gọn trong ranh giới bộ đệm hợp lệ.
   - **An toàn Vòng đời Tài nguyên & Thực thi Suy đoán**: Mọi tham chiếu tài nguyên nhận từ hàm trợ giúp (như `bpf_ringbuf_reserve`, khóa `bpf_spin_lock`) đều bị gán định danh tham chiếu và bắt buộc phải được giải phóng trên **mọi nhánh thoát**. Ngoài ra, Verifier còn chèn thêm các đường mô phỏng thực thi suy đoán (bảo vệ chống Spectre v1 bằng mặt nạ chỉ số) và bộ biên dịch JIT áp dụng **Constant Blinding** (mã hóa các hằng số tức thời trong lệnh JIT bằng phép XOR với số ngẫu nhiên để ngăn việc nhúng chuỗi byte lệnh máy giả mạo vào trang mã thực thi).

Chính vì độ phức tạp toán học rất cao trong việc đồng bộ giữa phép toán bit (`tnum`) và cận số học có dấu/không dấu, eBPF Verifier cũng là một trong những vùng mã được cộng đồng nghiên cứu phương pháp hình thức (formal verification) kiểm định chặt chẽ nhất; do đó trên các hệ thống sản xuất, cờ `kernel.unprivileged_bpf_disabled=1` được bật mặc định để giới hạn quyền nạp eBPF chỉ cho quản trị viên (`CAP_BPF`).

### Bốn Trụ cột Cô lập Tiến trình & Container: Namespaces, cgroups v2, Seccomp-BPF & Landlock LSM

Kiến trúc cô lập tiến trình hiện đại trên Linux (nền tảng của Docker, Kubernetes, gVisor, Firecracker và sandbox ứng dụng) không tồn tại như một tính năng nguyên khối duy nhất mà được hợp thành từ bốn cơ chế nhân độc lập, bổ trợ nhau theo từng chiều bảo vệ:

1. **Linux Namespaces — Ảo hóa Tầm nhìn Tài nguyên**:
   Nhân Linux cung cấp 8 loại namespace (`mnt`, `pid`, `net`, `ipc`, `uts`, `user`, `cgroup`, `time`) giúp mỗi nhóm tiến trình chỉ nhìn thấy một "thế giới" riêng biệt (cây tiến trình riêng bắt đầu từ PID 1, bảng định tuyến và giao diện mạng riêng, cây gắn kết hệ thống tệp riêng). Trong đó, **User Namespace (`user_ns`)** đóng vai trò đặc biệt quan trọng: nó ánh xạ một người dùng thường ngoài máy chủ (ví dụ UID 1000) thành UID 0 có đầy đủ *capabilities* **chỉ bên trong phạm vi namespace của chính nó**, cho phép chạy container không cần quyền root (*rootless containers*). Tuy nhiên, dưới góc nhìn kỹ thuật phòng thủ, `user_ns` mở rộng đáng kể **bề mặt tấn công nhân (kernel attack surface)** vì cho phép người dùng không đặc quyền tiếp cận các phân hệ mạng (`netfilter`/`nf_tables`), hệ thống tệp (`overlayfs`) vốn trước đây chỉ mở cho root thật. Các bản phân phối hiện đại khắc phục bằng kiểm soát hạn mức (`user.max_user_namespaces`) và chính sách AppArmor hạn chế tạo `user_ns` không đặc quyền.

2. **cgroups v2 (*Control Groups v2*) — Kiểm soát Hạn mức Tài nguyên**:
   Nếu Namespaces trả lời câu hỏi *"tiến trình nhìn thấy những gì?"*, thì **cgroups v2** trả lời câu hỏi *"tiến trình được tiêu thụ tối đa bao nhiêu?"*. Khác với v1 phân mảnh nhiều cây riêng lẻ, cgroups v2 tổ chức toàn bộ tiến trình theo một **cây phân cấp thống nhất (Unified Hierarchy)**, áp đặt trần cứng cho CPU (`cpu.max`), RAM người dùng và bộ nhớ nhân SLUB (`memory.max` kết hợp `CONFIG_MEMCG_KMEM`), số lượng tiến trình con (`pids.max` chống fork bomb) và băng thông I/O — ngăn chặn tiến trình bị cô lập gây từ chối dịch vụ (DoS) lên toàn hệ thống máy chủ.

3. **Seccomp-BPF (*Secure Computing Mode*) — Bộ lọc Lời gọi Hệ thống**:
   Nhân Linux có hơn 450 lời gọi hệ thống, nhưng một tiến trình dịch vụ hoặc trình giải mã điển hình chỉ cần chưa tới 30–50 syscall để vận hành. **Seccomp-BPF** cho phép tiến trình nạp một chương trình lọc cBPF chỉ đọc, không thể gỡ bỏ (và tự động kế thừa sang mọi tiến trình con) vào điểm chặn ngay đầu đường đi `syscall`. Trước khi nhân điều phối vào hàm xử lý syscall, bộ lọc kiểm tra cấu trúc `struct seccomp_data` (chứa số hiệu syscall `nr`, kiến trúc `arch` — **bắt buộc phải kiểm tra `arch` để chặn tráo đổi bảng syscall tương thích 32-bit/x32** — và 6 thanh ghi tham số thô `args[0..5]`), rồi ra quyết định: `SECCOMP_RET_ALLOW`, `SECCOMP_RET_ERRNO` (trả mã lỗi giả lập), `SECCOMP_RET_KILL_PROCESS` (chấm dứt toàn bộ nhóm luồng ngay lập tức) hoặc `SECCOMP_RET_USER_NOTIF` (chuyển giao kiểm duyệt cho tiến trình giám sát).

   *Hạn chế kiến trúc cố hữu của Seccomp-BPF*: Bộ lọc cBPF **chỉ đọc được giá trị số nguyên trong thanh ghi**, tuyệt đối **không được phép giải tham chiếu con trỏ** trỏ tới bộ nhớ người dùng (như chuỗi đường dẫn tệp của `openat()`). Lý do là an toàn chống lỗi **TOCTOU (*Time-of-Check to Time-of-Use*)**: một luồng thứ hai trong cùng tiến trình có thể tráo đổi nội dung chuỗi tại con trỏ đó đúng vào khoảnh khắc giữa lúc Seccomp kiểm tra và lúc nhân thực sự đọc chuỗi.

4. **Landlock LSM (Linux 5.13+) — Kiểm soát Truy cập Đối tượng Nhân Không cần Root**:
   Để lấp đầy chính khoảng trống ngữ nghĩa mà Seccomp-BPF để lại, **Landlock** (*Linux Security Module* xếp chồng không đặc quyền) cho phép bất kỳ tiến trình thông thường nào tự dựng một **bộ quy tắc kiểm soát truy cập đối tượng nhân** (quyền đọc/ghi/thực thi theo cây thư mục gắn kết trực tiếp vào đối tượng `inode`/`dentry` đã phân giải, và từ Linux 6.7+ bổ sung kiểm soát cổng TCP `bind`/`connect`, Linux 6.12+ bổ sung kiểm soát `ioctl` thiết bị và phạm vi IPC trừu tượng). Vì Landlock móc trực tiếp vào tầng đối tượng nội bộ của nhân (sau khi đường dẫn đã được phân giải thành `inode`), nó **miễn nhiễm hoàn toàn với lỗi TOCTOU chuỗi đường dẫn**, có tính đơn điệu (chỉ có thể tự siết chặt thêm quy tắc chứ không bao giờ nới lỏng được) và không đòi hỏi quyền `CAP_SYS_ADMIN` như SELinux hay AppArmor.

:::concept Ma trận Phân tầng Bốn Nguyên thủy Cô lập Linux
| Cơ chế | Tầng thực thi trong Nhân | Đối tượng Kiểm soát | Miễn nhiễm TOCTOU Đường dẫn? | Yêu cầu Quyền Root? |
| :--- | :--- | :--- | :---: | :---: |
| **Namespaces** | Bảng định danh tiến trình / VFS / Network stack | Cô lập tầm nhìn tài nguyên hệ thống | Có | Không (khi bật `user_ns`) |
| **cgroups v2** | Bộ lập lịch, MM/SLUB Accounting, Block I/O | Hạn mức định lượng (CPU, RAM, PIDs, I/O) | Có | Cần ủy quyền thư mục cgroup |
| **Seccomp-BPF** | Điểm vào `do_syscall_64()` (trước dispatch) | Danh sách trắng syscall & tham số thanh ghi | Không (không đọc con trỏ) | Không (`PR_SET_NO_NEW_PRIVS`) |
| **Landlock LSM** | Các điểm móc LSM trên `inode`, socket, IPC | Chính sách truy cập mịn theo hệ thống tệp/mạng | **Có** (kiểm tra trên đối tượng nhân) | **Không** (`PR_SET_NO_NEW_PRIVS`) |
:::

---

## 8.5. Kiến trúc Đa tiến trình & Sandbox của Trình duyệt (Chromium, Mojo IPC & V8 Sandbox)

Trình duyệt web hiện đại (đại diện tiêu biểu là **Chromium**) thực chất là một hệ điều hành thu nhỏ chạy trên máy người dùng, mỗi ngày tải và biên dịch JIT hàng triệu dòng JavaScript, WebAssembly, HTML/CSS và luồng đa phương tiện từ các nguồn hoàn toàn không tin cậy trên Internet. Kiến trúc bảo mật của Chromium là hình mẫu chuẩn mực nhất về **tách biệt đặc quyền đa tầng** kết hợp giữa sandbox cấp hệ điều hành và sandbox cấp động cơ thực thi.

### 1. Kiến trúc Đa tiến trình & Cô lập Nguồn gốc (Site Isolation)

Thay vì đặt bộ phân tích HTML, động cơ JavaScript, ngăn xếp mạng và quản lý tệp trong cùng một tiến trình duy nhất, Chromium chia nhỏ hệ thống theo nguyên tắc **Đặc quyền Tối thiểu (Principle of Least Privilege)**:

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                 BROWSER PROCESS (Đặc quyền hệ điều hành đầy đủ)              │
│   UI, Quản lý Tab, Lưu trữ Đĩa, Cấp phát Quyền, Điều phối Mojo IPC Broker    │
└───────────┬──────────────────────────┬───────────────────────────┬───────────┘
            │ Mojo IPC                 │ Mojo IPC                  │ Mojo IPC
            ▼                          ▼                           ▼
┌───────────────────────┐  ┌───────────────────────┐  ┌────────────────────────┐
│   NETWORK / UTILITY   │  │      GPU PROCESS      │  │   RENDERER PROCESSES   │
│   (Sandbox trung bình)│  │   (Sandbox đồ họa)    │  │  (Sandbox CỰC CHẶT)    │
│   TLS, HTTP/3, Audio, │  │   WebGL / WebGPU /    │  │  Site Isolation: 1 tiến│
│   Giải mã Video       │  │   Compositor          │  │  trình / 1 Origin      │
│                       │  │                       │  │  [Blink + PartitionAlloc│
│                       │  │                       │  │   + V8 Sandbox 4GB]    │
└───────────────────────┘  └───────────────────────┘  └────────────────────────┘
```

- **Browser Process (Trung tâm Tín nhiệm — TCB)**: Là tiến trình duy nhất nắm giữ quyền truy cập hệ thống tệp, bộ nhớ tạm, camera/micro và cấu hình người dùng. Tuy nhiên, nó tuyệt đối không trực tiếp phân tích cú pháp HTML, CSS, hình ảnh hay thực thi mã JavaScript không tin cậy.
- **Renderer Processes (Vùng Cách ly Không Tin cậy)**: Chạy nhân bố cục **Blink** và động cơ **V8**. Mỗi tiến trình Renderer bị nhốt trong **OS Sandbox ở mức chặt nhất**: trên Linux sử dụng `User/PID/Network Namespaces` rỗng kết hợp bộ lọc `Seccomp-BPF` cực hẹp (chặn mở tệp mới, chặn tạo socket, chặn `execve`) và `chroot`/`pivot_root` vào thư mục rỗng; trên Windows sử dụng *Restricted Token*, *Job Object* không có UI và *AppContainer*; trên macOS sử dụng *Seatbelt*.
- **Cô lập Trang (Site Isolation)**: Nhằm chống lại cả lỗi hỏng bộ nhớ trong Renderer lẫn các kênh kề phần cứng Spectre giữa hai trang web khác nhau (ví dụ một trang độc hại nhúng `<iframe>` của ngân hàng), Chromium khóa mỗi tiến trình Renderer chỉ phục vụ đúng **một nguồn gốc (*site/origin*) duy nhất**. Đồng thời, **CORB/ORB (*Opaque Response Blocking*)** lọc bỏ dữ liệu nhạy cảm (JSON, HTML, XML) ngay từ tiến trình Network trước khi nó kịp đi vào bộ nhớ RAM của tiến trình Renderer khác nguồn gốc.

### 2. Ranh giới Giao tiếp Liên tiến trình: Chromium Mojo IPC

Vì tiến trình Renderer hoàn toàn không thể trực tiếp gọi syscall mở tệp hay truy cập mạng, mọi nhu cầu tương tác với thế giới bên ngoài đều phải gửi thông điệp qua khung giao tiếp **Mojo IPC** tới tiến trình Browser hoặc Network.

Kiến trúc bảo mật của Mojo được thiết kế xoay quanh hai nguyên lý:
1. **Giao diện Khai báo Kiểu tĩnh (`Mojom` & Typemapping)**: Mọi kênh giao tiếp được định nghĩa chặt chẽ bằng ngôn ngữ IDL `.mojom`. Trình biên dịch sinh sẵn mã tuần tự hóa và giải tuần tự hóa (*serialization/deserialization*) kèm các lớp `StructTraits` kiểm tra hợp lệ dữ liệu (độ dài mảng, giới hạn enum, tính toàn vẹn chuỗi) trước khi chuyển đổi thành kiểu C++ nội bộ — giúp loại bỏ lớp lỗi phân tích gói tin nhị phân thủ công.
2. **Mô hình Năng lực (*Capability-Based Routing*) & Xác thực phía Browser**: Mỗi kết nối là một cặp đường ống thông điệp (`MessagePipe`) kết nối giữa `mojo::Remote<T>` (phía gửi) và `mojo::Receiver<T>` (phía nhận) được cấp phát qua `BrowserInterfaceBroker`. Quy tắc sắt của quy trình kiểm duyệt mã nguồn Chromium (*Rule of 2* và *Mojo Security Guidelines*) khẳng định: **Browser Process phải luôn giả định tiến trình Renderer đã bị chiếm quyền hoàn toàn**. Do đó, phía Browser không bao giờ tin vào tham số `origin`, `frame_id` hay đường dẫn tệp do Renderer tự khai báo trong thông điệp Mojo, mà phải tự suy xuất nguồn gốc hợp lệ từ trạng thái `RenderFrameHost` do chính Browser nắm giữ; đồng thời mọi thông điệp sai định dạng hoặc vi phạm chính sách đều kích hoạt `mojo::ReportBadMessage()`, buộc Browser lập tức chấm dứt tiến trình Renderer đó.

### 3. V8 Sandbox (4GB Pointer Compression & Ubercage): Cô lập Lỗi Bộ nhớ Ngay trong Tiến trình

Trong suốt thập kỷ qua, một nghịch lý đã xuất hiện trong bảo mật trình duyệt: dù nhân trình duyệt có hàng rào OS Sandbox rất mạnh, động cơ JavaScript **V8** (với bộ thông dịch Ignition và chuỗi trình biên dịch tối ưu hóa đa tầng Sparkplug, Maglev, TurboFan) vẫn là thành phần có mật độ lỗi an toàn bộ nhớ cao nhất vì phải cân bằng giữa tốc độ gần bằng C++ với bản chất động hoàn toàn của JavaScript. Hơn nữa, ngay cả khi bị nhốt trong OS Sandbox, một lỗi hỏng bộ nhớ bên trong V8 nếu có thể ghi đè tùy ý toàn bộ không gian địa chỉ 64-bit của tiến trình Renderer vẫn có thể giả mạo trạng thái của Blink, phá hỏng các khung trang cùng tiến trình hoặc tạo bệ phóng tấn công thẳng vào các điểm cuối Mojo IPC.

Để khắc phục tận gốc, đội ngũ V8 đã triển khai **V8 Sandbox** (mở rộng toàn diện thành kiến trúc **Ubercage** trong giai đoạn 2024–2026) — một bước chuyển mô hình mang tính cách mạng: **chấp nhận thực tế rằng động cơ JIT cực lớn có thể còn tồn tại lỗi bộ nhớ, nhưng thiết kế kiến trúc sao cho mọi lỗi hỏng bộ nhớ trong V8 không thể vượt ra ngoài một vùng không gian địa chỉ bị giam cầm và không thể giành được quyền thực thi mã tùy ý (arbitrary code execution)**.

V8 Sandbox vận hành trên bốn cơ chế kỹ thuật then chốt:

1. **Không gian Địa chỉ Đóng hộp & Nén Con trỏ (Pointer Compression)**:
   Toàn bộ Heap đối tượng JavaScript và các bộ đệm dữ liệu thô (`ArrayBuffer` backing stores) được đặt gọn bên trong một vùng địa chỉ ảo liên tiếp được cấp phát trước có kích thước lớn (vùng **Sandbox Reservation** thường có quy mô tới `1 TB`, trong đó chính Heap nén của V8 chiếm một lồng **4 GB** được định vị bằng thanh ghi nền cố định như `R14` trên x86-64). Thay vì lưu con trỏ 64-bit đầy đủ có thể trỏ tới bất kỳ đâu trong tiến trình, mọi tham chiếu bên trong Sandbox chỉ là **độ lệch 32-bit hoặc 40-bit tương đối (sandboxed offsets)** cộng với địa chỉ nền của Sandbox. Nhờ vậy, ngay cả khi một lỗi bộ nhớ trong V8 ghi đè tùy ý giá trị tham chiếu, phép tính địa chỉ $\text{base} + \text{offset}$ **chỉ có thể trỏ tới các ô nhớ nằm bên trong Sandbox** — hoàn toàn bất lực trong việc chạm tới ngăn xếp C++, vùng nhớ PartitionAlloc của Blink, hay các thư viện hệ thống ngoài Sandbox.

2. **Tách biệt Con trỏ Ngoại lai qua Các Bảng Chuyển tiếp (Out-of-Sandbox Pointer Tables)**:
   Vì các đối tượng JavaScript vẫn cần tương tác với thế giới C++ bên ngoài (đối tượng DOM, bộ đệm ngoài, mã máy do JIT sinh ra), V8 **cấm tuyệt đối việc lưu con trỏ 64-bit thô bên trong Sandbox**. Thay vào đó, mọi cầu nối ra ngoài đều đi qua các bảng tra cứu đặt ở **bên ngoài vùng địa chỉ Sandbox**:
   - **External Pointer Table (EPT)**: Lưu con trỏ tới các đối tượng C++/Blink ngoài V8. Bên trong Sandbox chỉ lưu một **chỉ số 32-bit (*ExternalPointerHandle*)**. Khi giải tham chiếu, V8 dùng chỉ số tra bảng EPT và giải mã con trỏ bằng phép `AND`/`XOR` với một **thẻ kiểu (*Type Tag*) cố định theo loại đối tượng**; nếu đối tượng trong Sandbox bị ghi đè chỉ số sang một mục thuộc kiểu khác, thẻ kiểu không khớp sẽ biến con trỏ thành địa chỉ bất hợp lệ (non-canonical) gây dừng an toàn tức thì, chặn hoàn toàn xung đột kiểu (*type confusion*) xuyên biên Sandbox.
   - **Trusted Pointer Table (TPT) & Trusted Space**: Các cấu trúc nhạy cảm nội bộ của V8 (như siêu dữ liệu bytecode, đối tượng mô tả hàm, bảng chuyển tiếp WebAssembly) được di dời hoàn toàn sang vùng **Trusted Space** nằm ngoài Sandbox và chỉ được trỏ tới từ bên trong qua chỉ số trong TPT.
   - **Code Pointer Table (CPT) & JSDispatchTable**: Mọi điểm vào mã máy được biên dịch JIT đều đặt ngoài Sandbox và đi qua bảng điều phối có kiểm tra tham số (như số lượng đối số `parameter_count`), chặn tuyệt đối việc làm lệch luồng thực thi hoặc phá vỡ khung ngăn xếp gọi hàm JavaScript.

3. **Vùng Bảo vệ Phần cứng (Guard Regions) & Kiểm tra Biên Bất khả Vượt**:
   Vùng không gian ảo bao quanh Sandbox (và mỗi bộ đệm `TypedArray` / bộ nhớ WebAssembly 4 GB) được đặt kèm các vùng trang ảo không có quyền truy cập (`PROT_NONE` Guard Regions), buộc mọi phép đọc/ghi lệch chỉ số vượt biên phải va ngay vào lỗi trang phần cứng thay vì rò rỉ sang các vùng nhớ khác của tiến trình.

4. **Cách ly Phần cứng Nội tiến trình với Intel PKU / MPK (*Memory Protection Keys*)**:
   Trong kiến trúc **Ubercage**, V8 kết hợp phần mềm với tính năng phần cứng **Intel MPK / PKU** (*Protection Keys for Userspace*, thanh ghi `PKRU`) trên x86-64 (và các cơ chế tương đương trên ARM64). Các trang bộ nhớ chứa **mã máy JIT** và vùng **Trusted Space** được gán một khóa bảo vệ phần cứng riêng biệt. Trong suốt quá trình mã JavaScript thực thi bình thường, thanh ghi `PKRU` ở chế độ **cấm ghi (và thậm chí cấm truy cập dữ liệu)** đối với các trang khóa này. Chỉ khi trình biên dịch JIT cần ghi mã mới, nhân runtime mới chuyển đổi `PKRU` bằng lệnh người dùng cực nhanh `WRPKRU` (~20 chu kỳ CPU, không cần gọi syscall `mprotect()`), ghi mã rồi lập tức khóa lại. Điều này ngăn chặn một lỗi ghi bộ nhớ ở luồng này sửa đổi trang mã JIT đang chạy ở luồng khác.

:::modern2026 Đánh giá năm 2026: Phòng thủ Đa tầng từ Silicon đến Sandbox Phần mềm | status=evolved
Kiến trúc phòng thủ năm 2026 đã vượt xa khái niệm "vá từng lỗ hổng riêng lẻ" để tiến tới mô hình **Cách ly theo Bốn Vòng Đồng tâm**:
1. **Vòng 1 — An toàn Ngôn ngữ & Trình cấp phát**: Chuyển dịch mã phân tích định dạng (hình ảnh, phông chữ, bộ giải mã mạng, trình điều khiển) sang **Rust** (Chromium đã tích hợp chính thức Rust vào bộ phân tích phông chữ Skrifa/Fontations, giải mã PNG/JSON và QR code; nhân Linux mở rộng Rust-for-Linux), đồng thời áp dụng `PartitionAlloc` + `MiraclePtr` (chặn >50% UAF trên nền mã C++ hiện hữu) và **ARM MTE**.
2. **Vòng 2 — Sandbox Nội tiến trình (In-Process Sandboxing)**: Kiến trúc **V8 Sandbox / Ubercage** (EPT, TPT, CPT, JSDispatchTable + Intel PKU/MPK) cùng **RLBox** (biên dịch các thư viện C phân tích định dạng sang WebAssembly trong Firefox) cô lập hậu quả của lỗi hỏng bộ nhớ ngay bên trong ranh giới thành phần, không cho leo thang thành thực thi mã tùy ý trong chính tiến trình đó.
3. **Vòng 3 — Sandbox Hệ điều hành & Phân tách Đặc quyền**: Mô hình đa tiến trình kết hợp **Site Isolation**, **Mojo IPC** xác thực năng lực, **Linux Namespaces**, **cgroups v2**, **Seccomp-BPF** và **Landlock LSM** đảm bảo ngay cả khi một tiến trình biên bị kiểm soát toàn phần, tác động vẫn bị khóa chặt trong lồng không có đặc quyền.
4. **Vòng 4 — Tường thành Nhân & Phần cứng (Hardware-Enforced Kernel Isolation)**: **SLUB Isolation** (`CONFIG_RANDOM_KMALLOC_CACHES`, `CONFIG_SLAB_BUCKETS`), **SMEP/SMAP/CR4 Pinning**, **KPTI**, **FineIBT/KCFI** và xu hướng ảo hóa nhẹ (**MicroVMs** như Firecracker/Kata Containers, máy ảo bí mật Intel TDX / AMD SEV-SNP) tạo thành lớp chặn cuối cùng bảo vệ hạt nhân hệ thống và đa người dùng trên hạ tầng đám mây hiện đại.
:::

---

## 8.6. Tổng kết Chương 8 & Khép lại Chuyên khảo

Chương 8 đã khép lại hành trình chuyên khảo từ cấu trúc byte của tệp ELF/PE ở Chương 1, qua nghệ thuật dịch ngược và thực thi tượng trưng ở Chương 2–3, các bất biến bộ nhớ ngăn xếp, chuỗi định dạng, số học số nguyên và Heap `ptmalloc2` ở Chương 4–7, cho đến tầng cao nhất của bảo mật hệ thống: **nhân Linux và kiến trúc Sandbox hiện đại**.

Bài học xuyên suốt toàn bộ cuốn sách có thể cô đọng thành một nguyên lý kiến trúc duy nhất: **mọi lỗ hổng bảo mật nhị phân nghiêm trọng đều bắt nguồn từ sự pha trộn thiếu ranh giới giữa dữ liệu không tin cậy và siêu dữ liệu điều khiển** — dù đó là địa chỉ trả về nằm cạnh bộ đệm trên ngăn xếp, siêu dữ liệu `malloc_chunk` nằm nội băng trên Heap, con trỏ hàm nằm chung slab với đối tượng người dùng trong nhân, hay con trỏ C++ 64-bit thô nằm bên trong vùng nhớ của động cơ JavaScript. Ngược lại, mọi đột phá phòng thủ bền vững của kỷ nguyên 2026 — từ Full RELRO, CET/PAC, Safe-Linking, MiraclePtr, SLUB Randomization, FineIBT, Landlock LSM cho đến V8 Ubercage và ngôn ngữ Rust — đều là những hiện thân ở các tầng trừu tượng khác nhau của cùng một triết lý kỹ thuật: **tách biệt rạch ròi dữ liệu và quyền điều khiển, kiểm chứng bất biến tĩnh tối đa tại thời điểm biên dịch, và luôn thiết kế ranh giới cách ly nhiều tầng để giới hạn bán kính tác động khi một lớp phòng thủ đơn lẻ bị xuyên thủng**.
