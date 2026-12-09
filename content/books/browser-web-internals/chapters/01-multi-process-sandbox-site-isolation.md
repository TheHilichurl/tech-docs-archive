# Chương 1: Kiến trúc Đa tiến trình, Hộp cát Hệ điều hành & Site Isolation

Nếu bạn mở Trình quản lý Tác vụ tích hợp sẵn của trình duyệt (nhấn `Shift + Esc` trên Chrome/Edge hoặc mở `about:processes` trên Firefox), bạn sẽ thấy một điều từng gây ngạc nhiên cho rất nhiều người: chỉ mở 5 tab web nhưng hệ điều hành lại hiển thị tới **15–25 tiến trình (OS Processes)** mang tên trình duyệt đó! Tại sao một phần mềm xem trang web lại không chạy gọn trong một tiến trình duy nhất có nhiều luồng (*threads*) cho nhẹ bộ nhớ?

Câu trả lời nằm ở giao điểm giữa **độ tin cậy hệ thống** và **bảo mật phần cứng/hệ điều hành**. Một trình duyệt hiện đại buộc phải xem mỗi trang web bạn ghé thăm như một đoạn mã nhị phân không đáng tin cậy đang cố gắng khai thác bộ phân tích HTML, bộ giải mã ảnh, bộ tăng tốc WebGL/WebGPU hay trình biên dịch JIT JavaScript để thoát ra chiếm quyền kiểm soát máy tính. Chương này giải phẫu lý do kiến trúc đơn tiến trình sụp đổ, bản đồ các tiến trình chuyên biệt và kênh **Mojo IPC**, cơ chế khóa chặt **Renderer Sandbox** ở tầng nhân Linux/Windows/macOS, và bước ngoặt **Site Isolation / OOPIF** ra đời để chặn đứng tấn công kênh kề phần cứng **Spectre**.

---

## 1.1. Từ Đơn tiến trình đến Kiến trúc Đa tiến trình: Browser, Network, GPU & Renderer

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong thập niên đầu tiên của kỷ nguyên Web (Netscape Navigator, Internet Explorer đời đầu), toàn bộ trình duyệt chạy bên trong **một tiến trình hệ điều hành duy nhất**. Mô hình đó chịu đựng ba căn bệnh nan y không thể vá bằng lập trình ứng dụng thông thường:

1. **Sụp đổ dây chuyền (*Single Point of Failure*):** Trình duyệt sử dụng hàng triệu dòng mã C/C++ để phân tích HTML, giải mã ảnh PNG/JPEG/WebP, dựng chữ và biên dịch JIT JavaScript. Chỉ cần một lỗi đọc ngoài biên (*out-of-bounds read*) hay con trỏ treo (*Use-After-Free*) ở **một** tab quảng cáo là toàn bộ tiến trình trình duyệt bị hệ điều hành bắn tín hiệu `SIGSEGV`, làm sập sạch 30 tab công việc đang mở dở.
2. **Đóng băng toàn cục (*Lack of Responsiveness*):** Khi một trang web rơi vào vòng lặp vô tận hoặc một đoạn JavaScript ngốn trọn CPU, toàn bộ giao diện nút đóng tab, thanh cuộn và các trang web khác cùng bị treo cứng theo.
3. **Chia sẻ chung không gian địa chỉ ảo (*Shared Virtual Address Space*):** Trong một tiến trình đơn, bộ nhớ của tab ngân hàng nằm chung vùng địa chỉ ảo với tab chứa mã khai thác. Nếu kẻ tấn công có lỗ hổng đọc tùy ý (*arbitrary memory read*) qua bộ giải mã JavaScript, hắn có thể quét thẳng vào vùng RAM lưu token phiên đăng nhập hay mật khẩu đang gõ ở tab bên cạnh!

Bước ngoặt đến vào năm 2008 khi **Chromium** phổ biến mô hình **Multi-Process Architecture** (sau đó được Firefox *Electrolysis / Fission* và Safari *WebKit2* áp dụng với triết lý tương đồng): **chia trình duyệt thành một tiến trình điều phối đặc quyền duy nhất và nhiều tiến trình công nhân bị tước quyền**, liên kết với nhau bằng đường ống truyền thông điệp liên tiến trình (**IPC**).

### Lớp 2 — Giải phẫu Các Tiến trình & Giao tiếp Mojo IPC

Trong kiến trúc Chromium năm 2026 (cũng tương ứng với *UI Process / Network Process / GPU Process / WebContent Process* trên WebKit và *Parent / Socket / GPU / Web Isolated Content* trên Gecko), công việc được phân rã rõ ràng theo sơ đồ sau:

```text
  ┌─────────────────────────────────────────────────────────────────────────┐
  │ BROWSER PROCESS (Đặc quyền cao — Quản lý cửa sổ, Tab, History, Quyền)    │
  │  ├── UI Thread: Vẽ thanh địa chỉ, nút Back/Forward, Omnibox             │
  │  ├── IO/IPC Thread: Điều phối thông điệp Mojo tới mọi tiến trình con    │
  │  └── Storage / Permission Gatekeeper: Duyệt quyền Disk, Camera, Mic     │
  └────────┬───────────────────────┬────────────────────────┬───────────────┘
           │ Mojo IPC              │ Mojo IPC               │ Mojo IPC
           ▼                       ▼                        ▼
  ┌──────────────────┐    ┌──────────────────┐     ┌────────────────────────┐
  │ NETWORK PROCESS  │    │   GPU PROCESS    │     │   STORAGE / UTILITY    │
  │ (Hộp cát nhẹ)    │    │ (Driver OpenGL / │     │   PROCESSES            │
  │ • DNS, TCP/QUIC  │    │  Vulkan / Metal /│     │ • SQLite / IndexedDB / │
  │ • TLS 1.3 & HTTP │    │  Direct3D / Skia │     │   LevelDB / OPFS       │
  │ • Cookies & HSTS │    │  Graphite)       │     │ • Audio / Video Decode │
  │ • CORB / ORB     │    │ • Shared VRAM    │     │   (FFmpeg, Dav1d)      │
  └────────┬─────────┘    └────────▲─────────┘     └────────▲───────────────┘
           │ Mojo Data Pipe        │ CompositorFrame /      │ IPC Shared Mem
           │ (Luồng HTML/JS)       │ SharedImage (Zero-Copy)│ (IDB / Cache)
           ▼                       │                        │
  ┌────────────────────────────────┴────────────────────────┴───────────────┐
  │ RENDERER PROCESSES (Bị khóa Sandbox Cực đoan — 0 quyền Disk/Network!)   │
  │  ┌──────────────────────────────────┐  ┌──────────────────────────────┐ │
  │  │ Renderer A: https://bank.example │  │ Renderer B: https://ad.net   │ │
  │  │ • Blink (DOM/CSSOM/Layout/Paint) │  │ • Tách tiến trình qua OOPIF  │ │
  │  │ • V8 Isolate + WebAssembly       │  │ • Không thấy RAM của Bank!   │ │
  │  │ • Main Thread + Compositor Thread│  │                              │ │
  │  └──────────────────────────────────┘  └──────────────────────────────┘ │
  └─────────────────────────────────────────────────────────────────────────┘
```

Hãy quan sát bốn vai trò then chốt trong sơ đồ trên:

1. **Browser Process (Tiến trình Cha Đặc quyền):** Chạy với quyền người dùng bình thường để mở tệp cấu hình, cơ sở dữ liệu lịch sử, cửa sổ hệ điều hành. Tuy nhiên, nó **tuyệt đối không tự phân tích HTML, CSS, JavaScript hay giải mã ảnh không tin cậy** (*Rule of 2* nổi tiếng của đội bảo mật Chromium: không bao giờ đồng thời vừa phân tích dữ liệu không tin cậy bằng ngôn ngữ không an toàn bộ nhớ vừa chạy ngoài hộp cát).
2. **Network Process & Storage/Utility Processes:** Tách ngăn xếp mạng (DNS, TLS, HTTP/2–3, Cookies) và giải mã đa phương tiện ra khỏi cả Browser Process lẫn Renderer Process. Nhờ vậy, nếu bộ giải mã video `AV1` hay định dạng ảnh bị lỗi tràn bộ đệm, tiến trình *Utility* bị giết chết và khởi động lại ngay mà tab vẫn sống; hơn nữa bản thân Network Process cũng chạy trong một hộp cát giới hạn chỉ có quyền mở socket mạng chứ không có quyền đọc thư mục cá nhân người dùng.
3. **GPU Process:** Giao tiếp với driver card đồ họa vốn rất phức tạp và hay lỗi ở tầng kernel (`Direct3D`, `Metal`, `Vulkan`). Tách GPU ra một tiến trình riêng giúp khôi phục ngay lập tức nếu driver GPU bị treo (*GPU reset*), đồng thời gộp các khung hình (*CompositorFrame*) từ nhiều tab và OOPIF khác nhau về một chỗ để vẽ lên màn hình mà không cho phép tab này đọc điểm ảnh của tab khác.
4. **Renderer Process (Blink/V8/WebKit/Gecko Content):** Mỗi đơn vị cô lập chạy một **Renderer Process** riêng. Để truyền hàng chục megabyte HTML, kết cấu ảnh hay gói tin phản hồi giữa các tiến trình mà không tốn chi phí sao chép chậm chạp, Chromium dùng hệ thống **Mojo IPC**:
   - Thông điệp điều khiển nhỏ đi qua **Message Pipe** (dựa trên Unix Domain Socket / Windows Named Pipe / Mach Port) với giao diện định nghĩa tường minh (`.mojom`).
   - Dữ liệu lớn (luồng byte HTTP, buffer WebGL/WebGPU, pixel khung hình) được đẩy qua **Shared Memory** hoặc **Data Pipe** vòng tròn — nhờ vậy tốc độ giao tiếp gần tương đương bộ nhớ dùng chung nhưng vẫn giữ được ranh giới bảo mật khi Network Process chỉ ghi vào vùng nhớ mà đúng Renderer đích được cấp quyền đọc.

```cpp
// Minh họa khái niệm giao diện Mojo (.mojom) ràng buộc quyền giữa Renderer và Network Process
// Renderer KHÔNG có hàm socket() hay open(); mọi yêu cầu mạng phải qua giao diện URLLoaderFactory
module network.mojom;

interface URLLoaderFactory {
  // Browser Process chỉ cấp URLLoaderFactory đã gắn cứng 'request_initiator_origin_lock'
  // Nếu Renderer bị hack cố giả mạo header Origin khác trang hiện tại, Network Process từ chối!
  CreateLoaderAndStart(
      pending_receiver<URLLoader> loader,
      int32 request_id,
      uint32 options,
      URLRequest request,
      pending_remote<URLLoaderClient> client
  );
};
```

Điểm đắt giá trong đoạn giao diện trên là **`request_initiator_origin_lock`**: Browser Process tạo sẵn một thực thể `URLLoaderFactory` trong Network Process **đã khóa cứng tên Origin** dành riêng cho Renderer đó trước khi trao đầu nối Mojo cho Renderer. Nếu kẻ tấn công chiếm được quyền điều khiển Renderer của `https://evil.com` rồi giả mạo thông điệp IPC đòi gửi yêu cầu với `Origin: https://bank.com`, chính Network Process sẽ phát hiện sai lệch khóa Origin và hủy tiến trình Renderer ngay lập tức!

### Lớp 3 — Đánh giá 2026 & Trade-offs

Tách nhiều tiến trình không miễn phí. Mỗi Renderer Process mới mang theo một bản sao cấu trúc nội tại của Blink và V8, tiêu tốn khoảng **$20\text{–}45\text{ MB}$ RAM nền** (tùy hệ điều hành và mức độ chia sẻ trang chỉ đọc `CoW` của thư viện dùng chung). Trên máy tính để bàn $16\text{–}64\text{ GB}$ RAM, đánh đổi vài trăm MB lấy độ ổn định và bảo mật tuyệt đối là hoàn toàn xứng đáng. Ngược lại, trên các thiết bị di động Android $4\text{–}6\text{ GB}$ RAM, trình duyệt năm 2026 áp dụng cơ chế tái sử dụng tiến trình thông minh (**Process Reuse** cho các tab cùng site, **Back/Forward Cache** nén trạng thái, hoặc đóng băng/xả bộ nhớ Renderer nền bằng **Memory Saver / Tab Freezing**) để tránh kích hoạt tiến trình sát thủ bộ nhớ `OOM Killer` của nhân Linux/Android.

---

## 1.2. Hộp cát Hệ điều hành (Renderer Sandbox): Khóa Tiến trình Từ Tầng Nhân

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy giả sử kịch bản tồi tệ nhất: một trang web độc hại khai thác thành công lỗi *Type Confusion* trong trình biên dịch JIT của V8, giành quyền chạy shellcode tùy ý bên trong Renderer Process. Nếu Renderer chỉ là một tiến trình người dùng thông thường, kẻ tấn công chỉ cần gọi `open("~/.ssh/id_rsa")` hoặc `connect("attacker.tld")` là đánh cắp xong toàn bộ khóa SSH, ví tiền điện tử và tài liệu cá nhân của nạn nhân.

**Renderer Sandbox** là bức tường thép ngăn kịch bản đó xảy ra: ngay trước khi Renderer được phép giải mã dù chỉ **1 byte HTML/JS** từ mạng, chính tiến trình Renderer tự nguyện nhờ nhân hệ điều hành **cắt đứt tay chân của chính mình** — xóa sạch quyền truy cập hệ thống tệp, tắt quyền mở socket mạng, thu hẹp mọi system call không cần thiết — biến tiến trình đó thành một "bộ não tính toán nằm trong bình thủy tinh kín".

### Lớp 2 — Giải phẫu Cơ chế Sandbox trên Linux, Windows & macOS

Mỗi hệ điều hành cung cấp các cơ chế nhân khác nhau, nhưng toàn bộ các trình duyệt lớn đều tuân theo cùng một mô hình **Two-Stage Sandboxing (Khởi tạo Trước — Khóa Chặt Sau)**:

1. **Giai đoạn 1 (Pre-warm / Zygote):** Tiến trình khởi động nạp các thư viện dùng chung cần thiết (`libc`, thư viện phông chữ hệ thống, ICU) vì sau khi đóng hộp cát sẽ không còn mở tệp từ đĩa được nữa.
2. **Giai đoạn 2 (Seal / Lockdown):** Gọi các API nhân hệ điều hành để hạ đặc quyền vĩnh viễn không thể đảo ngược (*one-way ratchet*).

Hãy đối chiếu chi tiết kỹ thuật trên ba hệ điều hành phổ biến năm 2026:

| Hệ điều hành | Cơ chế Nhân / Kernel API Cốt lõi | Chặn Lệnh Gọi Hệ thống & Tài nguyên | Bảo vệ Bổ sung Tầng Nhân |
| :--- | :--- | :--- | :--- |
| **Linux / ChromeOS / Android** | **`seccomp-bpf`** + **`User/PID/Network/Mount Namespaces`** + `chroot()` | Bộ lọc eBPF kinh điển (`SECCOMP_SET_MODE_FILTER`) kiểm tra từng số hiệu `syscall` (`rax`) và đối số trên bảng cho phép (*allowlist*): cho phép `read`/`write` trên file descriptor đã mở sẵn, `mmap`/`mprotect` (giới hạn), `futex`, `clock_gettime`; **chặn đứng `openat`, `socket`, `execve`, `ptrace`, `clone` tạo tiến trình con**. | `User Namespace` thu hồi toàn bộ capabilities (`CAP_SYS_ADMIN = 0`); `Network Namespace` rỗng chỉ có loopback bị cô lập nên Renderer hoàn toàn "mù" mạng vật lý. |
| **Windows 10 / 11** | **`AppContainer`** + **Restricted Token** + **Job Objects** + **Win32k Lockdown** | Hạ Access Token xuống **Untrusted / Low Integrity** (không thể ghi vào tệp hay registry có mức Medium trở lên). **Job Object** giới hạn `ActiveProcessLimit = 1` (cấm `CreateProcess`), chặn truy cập clipboard/desktop toàn cục. | **`ProcessMitigationPolicy`**: bật **Win32k Lockdown** (cắt quyền gọi hàng trăm API đồ họa nhân `win32k.sys` vốn là mỏ vàng lỗ hổng leo thang đặc quyền lịch sử!), kèm CET Shadow Stack / ACG. |
| **macOS** | **Seatbelt Sandbox (`sandbox_init` / Mach Bootstrap)** | Áp dụng hồ sơ quy tắc `.sb` (ngôn ngữ LISP-like của Apple) chỉ định rõ `(deny default)` và chỉ mở đúng các dịch vụ Mach tối thiểu (như kết nối tới Browser/GPU Process). | Tắt hoàn toàn quyền mở file hệ thống (`file-read*`), quyền mạng (`network*`), và chặn truy vấn thông tin phần cứng không cần thiết (*sysctl filtering*). |

Dưới đây là minh họa cấu trúc một bộ lọc **`seccomp-bpf`** thu gọn trên Linux (như cách nhân sandbox của Chromium/Gecko khóa tầng syscall) để thấy rõ mức độ khắc nghiệt mà Renderer phải chịu:

```c
// Minh họa nguyên lý seccomp-bpf Allowlist bên trong Renderer Sandbox trên Linux (x86-64)
#include <linux/seccomp.h>
#include <linux/filter.h>
#include <linux/audit.h>
#include <sys/prctl.h>
#include <sys/syscall.h>
#include <stddef.h>

// Macro kiểm tra từng syscall: chỉ cho phép các syscall tính toán & IPC đã mở sẵn FD
// Cấm tuyệt đối __NR_openat, __NR_socket, __NR_connect, __NR_execve, __NR_clone (tạo proc mới)
struct sock_filter renderer_seccomp_policy[] = {
    // 1. Nạp kiến trúc (arch) kiểm tra phải là x86-64 để chống tấn công đổi ABI 32-bit
    BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, arch)),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, AUDIT_ARCH_X86_64, 1, 0),
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS),

    // 2. Nạp số hiệu syscall (nr)
    BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr)),

    // 3. Cho phép các syscall tối thiểu cho bộ nhớ, đồng bộ futex và I/O qua pipe/fd sẵn có
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_read,          5, 0),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_write,         4, 0),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_futex,         3, 0),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_brk,           2, 0),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_exit_group,    1, 0),

    // 4. Mọi syscall nguy hiểm khác (openat, socket, execve...) -> bắn SIGSYS hoặc KILL!
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_TRAP),
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
};
```

> **Vì sao phải kiểm tra `AUDIT_ARCH_X86_64` ngay đầu bộ lọc BPF?** Trên Linux x86-64, một tiến trình 64-bit có thể gọi `int 0x80` hoặc chuyển sang chế độ 32-bit để dùng bảng số hiệu syscall x86 32-bit hoàn toàn khác (ví dụ số hiệu `__NR_execve` ở 32-bit là `11` trong khi ở 64-bit là `59`!). Nếu bộ lọc `seccomp` quên kiểm tra trường `arch`, kẻ tấn công có thể lén chạy syscall 32-bit để đi vòng qua toàn bộ danh sách cấm!

### Lớp 3 — Đánh giá 2026 & Trade-offs

Hộp cát Renderer biến việc chiếm quyền điều khiển máy từ một lỗ hổng đơn lẻ (1-bug RCE) thành một bài toán **chuỗi khai thác kép (*Sandbox Escape Chain*)**: kẻ tấn công buộc phải tìm ra *ít nhất hai lỗ hổng độc lập* — một lỗi chiếm Renderer, và một lỗi khác trong nhân OS hoặc trong mã phân tích thông điệp IPC ở Browser/GPU Process để thoát hộp cát.

Tuy nhiên, chính **JIT JavaScript (V8 TurboFan/Maglev, SpiderMonkey Ion)** lại tạo ra một nghịch lý khó chịu trên ranh giới Sandbox: trình biên dịch JIT cần quyền cấp phát vùng nhớ vừa ghi được vừa thực thi được (**RWX** hoặc luân chuyển **RW <-> RX** bằng `mprotect`), điều mà các chính sách bảo mật nhân hiện đại (như **ACG — Arbitrary Code Guard** trên Windows hay `W^X`) muốn cấm tiệt. Đến năm 2026, Chromium triển khai **V8 Sandbox (In-Process Heap Sandbox)** để cách ly luôn vùng heap con trỏ V8 bằng chỉ số nén 32-bit trước khi bộ nhớ chạm tới các con trỏ C++ của Blink, kết hợp với **V8 Pointer Compression** và tắt hoàn toàn JIT trên các trang web không tin cậy ở chế độ bảo mật cao (*Edge Super Duper Secure Mode* / *Chrome V8 Optimizer Disable*).

---

## 1.3. Site Isolation, Out-of-Process Iframes (OOPIF) & Chống Kênh kề Spectre

### Lớp 1 — Bài toán & Trực giác Thực tế

Suốt gần một thập kỷ (2008–2017), các trình duyệt áp dụng chiến lược **Tab-per-Process**: mỗi tab mở một Renderer Process, và mọi `<iframe>` nhúng bên trong trang đó (như khung thanh toán Stripe, nút Like mạng xã hội, hoặc khung quảng cáo từ bên thứ ba) đều **chạy chung trong cùng một Renderer Process** với trang cha! Trình duyệt tin rằng vì mã JavaScript bị giới hạn bởi **Same-Origin Policy (SOP)** nên `<script>` trong `iframe` quảng cáo không thể gọi hàm đọc biến của trang cha.

Niềm tin đó sụp đổ hoàn toàn vào tháng 1/2018 khi hai lỗ hổng vi kiến trúc CPU **Meltdown** và **Spectre (CVE-2017-5753 / CVE-2017-5715)** được công bố. Spectre chứng minh rằng: nếu dữ liệu nhạy cảm của `bank.com` và mã JavaScript độc hại của `ads.evil` cùng nằm trong **cùng một không gian địa chỉ ảo (Virtual Address Space)** của một Renderer Process, mã JS có thể đánh lừa bộ dự đoán nhánh (*Branch Predictor*) của CPU thực thi suy đoán (*speculative execution*) một lệnh đọc trái phép vào địa chỉ bộ nhớ chứa mật khẩu của `bank.com`, làm thay đổi trạng thái **CPU Cache L1/L3**, rồi đo thời gian truy cập bộ đệm (*Flush+Reload / Evict+Time*) để khôi phục từng bit bí mật — bất chấp mọi kiểm tra SOP của JavaScript!

:::concept Cơ chế Site Isolation, OOPIF & Hàng rào Chống Spectre
Để vô hiệu hóa Spectre ngay từ gốc phần cứng, **không được phép để dữ liệu bí mật của trang này nằm trong cùng không gian địa chỉ ảo của tiến trình chạy mã trang khác**. Từ nguyên tắc bất biến đó, trình duyệt hiện đại áp đặt ba lớp cô lập liên hoàn:
1. **Site Isolation (Process-per-Site):** Mỗi Renderer Process bị khóa cứng cho đúng một **Site** `(scheme + eTLD+1)` (hoặc chi tiết hơn tới từng **Origin** khi bật `Origin-Agent-Cluster`).
2. **Out-of-Process Iframes (OOPIF):** Nếu trang `https://news.example` nhúng `<iframe src="https://ads.thirdparty.net">`, khung iframe đó **không** chạy trong tiến trình của `news.example`, mà chạy trong một Renderer Process riêng biệt của `ads.thirdparty.net`, sau đó GPU Process ghép hình ảnh của hai tiến trình lại vào đúng tọa độ khung chữ nhật trên màn hình.
3. **CORB / ORB (Cross-Origin Read Blocking → Opaque Response Blocking):** Ngay cả khi không dùng `<iframe>`, trang độc hại vẫn có thể viết `<img src="https://bank.com/api/account.json">` khiến trình duyệt tải JSON bí mật về. **Network Process** phải phát hiện và **chặn xóa phản hồi này trước khi gửi qua đường ống Mojo IPC**, tuyệt đối không để byte JSON lọt vào RAM của Renderer độc hại!
:::

### Lớp 2 — Giải phẫu Luồng Vẽ OOPIF & Chống Dò Dữ liệu Network (CORB/ORB)

Hãy theo dõi cách **OOPIF** và **ORB** phối hợp với nhau trong thực tế:

```text
  Trang chính: https://portal.bank.com (Renderer Process #101 - PID 4120)
  ┌─────────────────────────────────────────────────────────────────────┐
  │ <h1>Số dư tài khoản</h1>                                            │
  │ <iframe src="https://widget.analytics.net/chart">                   │
  │   [Browser giữ một RemoteFrameProxy tại đây: rộng 400x220 @ (20,80)]│
  │   (Renderer #101 KHÔNG CÓ DOM hay bộ nhớ JS của widget bên trong!)   │
  └───────────────────────────────┬─────────────────────────────────────┘
                                  │ Gửi SurfaceId + Transform Matrix qua Mojo
                                  ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │ GPU PROCESS (Display Compositor — Viz)                              │
  │  • Nhận CompositorFrame từ Renderer #101 (khung nền portal.bank)    │
  │  • Nhận CompositorFrame từ Renderer #102 (PID 4185: analytics.net)  │
  │  • Thực hiện Hit-Testing khi người dùng click: nếu tọa độ rơi vào   │
  │    hộp (20,80,400,220), Browser định tuyến Input Event thẳng vào    │
  │    Renderer #102 chứ không đi qua JS trang cha!                     │
  └─────────────────────────────────────────────────────────────────────┘
```

Có **ba hệ quả kỹ thuật sâu sắc** phát sinh từ kiến trúc **OOPIF**:

1. **RemoteFrameProxy & Hit-Testing Phối hợp:** Trong cây DOM của `portal.bank.com`, phần tử `<iframe>` trỏ tới một **`RemoteFrame`** (không có cây DOM con bên trong tiến trình `#101`). Mỗi khi người dùng nhấp chuột hoặc cuộn bên trong vùng của iframe, Browser Process phải hỏi bộ điều phối khung hình (**Viz** trong GPU Process) xem tọa độ `(x, y)` thực tế đang nằm trên `Surface` của tiến trình nào (*Input Event Hit-Testing*) để chuyển thẳng sự kiện bàn phím/chuột vào Renderer `#102` — nhờ đó trang cha không bao giờ nghe trộm được thao tác gõ mật khẩu trong một iframe ngân hàng nhúng chéo nguồn.
2. **Giao tiếp Liên khung hình qua `postMessage` & Giao thức `window.opener`:** Khi hai khung hình khác site nằm ở hai tiến trình OS khác nhau, ngay cả việc gọi `iframe.contentWindow.postMessage(...)` cũng không còn là lời gọi hàm JS trong bộ nhớ nữa: dữ liệu được tuần tự hóa bằng *Structured Clone*, gửi qua **Mojo IPC** từ Renderer `#101` → Browser Process → Renderer `#102`, rồi mới đặt vào Task Queue của `analytics.net`! Và cũng vì sự chia tách tiến trình này, các trang web cũ dùng `document.domain = "example.com"` để sáp nhập quyền truy cập DOM giữa `a.example.com` và `b.example.com` gặp xung đột nặng nề với mô hình Site Isolation — dẫn đến việc các trình duyệt 2026 mặc định **vô hiệu hóa khả năng thay đổi `document.domain`** trừ khi máy chủ gửi rõ header `Origin-Agent-Cluster: ?0`.
3. **Opaque Response Blocking (ORB — Tiến hóa từ CORB):** Giả sử `evil.com` nhúng `<script src="https://bank.com/api/balances.json"></script>` hoặc `<img src="https://bank.com/private/profile.html">`. Về mặt cú pháp HTML, thẻ `<img>` và `<script>` được phép tải tài nguyên chéo nguồn (xem Chương 4). Nếu Network Process chuyển nguyên 50 KB dữ liệu JSON hay HTML của ngân hàng vào bộ nhớ Renderer của `evil.com` rồi mới để bộ giải mã ảnh báo lỗi "không phải ảnh", thì 50 KB bí mật đó đã nằm sẵn trong RAM của tiến trình `evil.com` và sẵn sàng bị Spectre đọc trộm! **ORB** hoạt động ngay tại **Network Process**: nếu một yêu cầu không bật CORS trả về `Content-Type` nhạy cảm (`text/html`, `application/json`, `text/xml`) kèm `X-Content-Type-Options: nosniff` hoặc bộ dò MIME phát hiện nó không phải ảnh/audio/JS hợp lệ, Network Process lập tức **cắt bỏ thân phản hồi (trả về 0 byte rỗng)** trước khi gửi thông điệp qua Mojo IPC sang Renderer.

Bạn có thể trực tiếp yêu cầu trình duyệt siết chặt ranh giới cô lập tiến trình xuống **mức Origin** (tách riêng cả hai tên miền phụ `a.example.com` và `b.example.com` vào hai Renderer Process khác nhau) bằng HTTP Response Header chuẩn năm 2026:

```http
HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8
Origin-Agent-Cluster: ?1
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Bạn cũng có thể kiểm tra ngay trong mã JavaScript xem trang hiện tại có đang được cấp tiến trình cách ly ở cấp độ Origin (`originAgentCluster`) và cách ly toàn diện (`crossOriginIsolated`) để mở khóa `SharedArrayBuffer` cùng bộ đếm thời gian độ phân giải cao hay không:

```javascript
// Kiểm tra trạng thái cô lập tiến trình & bộ nhớ ngay trong DevTools Console
console.log({
  origin: window.location.origin,
  originAgentCluster: window.originAgentCluster,     // true nếu được tách theo Origin thay vì Site
  crossOriginIsolated: window.crossOriginIsolated,   // true khi bật COOP + COEP hợp lệ
  hasSharedArrayBuffer: typeof SharedArrayBuffer !== "undefined",
  timerPrecisionMs: (() => {
    const samples = new Set();
    const start = performance.now();
    while (performance.now() - start < 2) samples.add(performance.now());
    return samples.size > 20 ? "~5µs (High-Res)" : "~100µs (Coarsened chống Spectre)";
  })()
});
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

:::modern2026 Site Isolation, ORB & V8 Heap Sandbox Năm 2026 | status=evolved
So với thời kỳ đầu chỉ áp dụng Site Isolation trên máy tính để bàn vì lo ngại tốn RAM, đến năm **2026**:
- **Desktop (Chrome, Edge, Firefox Fission, Safari WebKit):** Site Isolation đầy đủ kèm OOPIF được bật **mặc định cho 100% trang web**. Ngoài ranh giới Site, từ Chrome 115+, thuộc tính `Origin-Agent-Cluster: ?1` mặc định được kích hoạt giúp ngăn các miền phụ dùng `document.domain` sáp nhập trái phép.
- **Mobile (Android RAM hạn chế):** Vì bộ nhớ $3\text{–}4\text{ GB}$ không đủ gánh hàng chục tiến trình Renderer cho mọi iframe quảng cáo nhỏ, Chrome trên Android áp dụng **Site Isolation chọn lọc (Partial / Origin-Keyed Isolation)**: luôn tách tiến trình riêng cho các trang web có dấu hiệu đăng nhập (nhập mật khẩu, nhận `Set-Cookie`, OAuth) và các nguồn bật **COOP/COEP** hoặc **Origin-Agent-Cluster**.
- **Chi phí đo lường thực tế:** Bật Site Isolation toàn phần tăng tổng bộ nhớ tiêu thụ thêm **$10\text{–}15\%$** và làm số lượng tiến trình Renderer tăng lên đáng kể, nhưng bù lại giảm tỷ lệ khai thác dữ liệu chéo trang qua Spectre gần như về $0$. Đồng thời, bản thân **V8 Sandbox** (ra mắt giai đoạn 2023–2026) đóng tiếp một lớp tường lửa bộ nhớ bên trong tiến trình Renderer để phòng cả kịch bản lỗ hổng JIT phá hỏng các cấu trúc C++ của Blink trước khi cần dựa tới Sandbox của hệ điều hành.
:::

---

## Tóm tắt Chương 1

1. Trình duyệt hiện đại tách biệt hoàn toàn **Browser Process** (đặc quyền), **Network / Storage / GPU Processes** (chuyên biệt) và **Renderer Processes** (bị khóa chặt trong hộp cát), liên lạc qua **Mojo IPC** và vùng nhớ dùng chung.
2. **Renderer Sandbox** sử dụng cơ chế tầng nhân OS (`seccomp-bpf` + namespaces trên Linux, `AppContainer` + `Win32k lockdown` trên Windows, `Seatbelt` trên macOS) để biến mọi mã khai thác trong JS/HTML thành vô dụng nếu không có lỗ hổng thoát hộp cát thứ hai.
3. **Site Isolation + OOPIF + ORB** đóng khe hở vật lý của **Spectre**: tách các trang và `<iframe>` khác nguồn vào các không gian địa chỉ ảo hoàn toàn riêng biệt và chặn đứng phản hồi nhạy cảm ngay tại Network Process trước khi chạm tới RAM của Renderer.

Ở **Chương 2**, chúng ta sẽ đi sâu vào bên trong chính một Renderer Process an toàn đó để mổ xẻ cỗ máy biến những byte HTML/CSS vô hồn thành từng khung hình chuyển động mượt mà ở $60\text{–}120\text{ Hz}$: **Critical Rendering Path & Compositor Thread**.
