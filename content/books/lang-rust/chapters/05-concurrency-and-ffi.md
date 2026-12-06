# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Khác với Go (tích hợp goroutine + runtime scheduler) hay Erlang (VM cô lập actor), Rust không gắn chặt vào một mô hình đồng thời duy nhất mà xây dựng **các nguyên lý an toàn đa luồng trực tiếp trong hệ kiểu** (`Send`/`Sync`), phục vụ đồng thời ba tầng: đa luồng hệ điều hành 1:1 (OS threads), lập trình bất đồng bộ không ngăn xếp (stackless `async/await` với `Pin`/`Unpin`), và tầng `unsafe`/FFI giao tiếp trực tiếp với C ABI hoặc phần cứng.

## 1. Đồng thời Không Sợ hãi: `Send`, `Sync`, Scoped Threads & Atomics

Tính năng chống Data Race tại thời điểm biên dịch của Rust không phải ma thuật trong bộ biên dịch mà được mã hóa hoàn toàn qua hai **auto-trait đánh dấu `unsafe`**:
- **`Send`**: Một kiểu `T` là `Send` nếu quyền sở hữu của giá trị kiểu `T` có thể được chuyển giao an toàn sang một luồng OS khác. Ví dụ: `Rc<T>` là `!Send` vì bộ đếm tham chiếu của nó dùng phép cộng không nguyên tử; `MutexGuard<'a, T>` là `!Send` vì trên POSIX `pthread_mutex_unlock` phải được gọi từ đúng luồng đã khóa.
- **`Sync`**: Một kiểu `T` là `Sync` nếu và chỉ nếu `&T` là `Send` — tức là nhiều luồng có thể giữ đồng thời tham chiếu bất biến `&T` mà không gây Data Race. Do đó, `Cell<T>` và `RefCell<T>` là `Send` (có thể chuyển sở hữu sang luồng khác) nhưng là `!Sync` (không thể chia sẻ `&RefCell<T>` giữa hai luồng vì phép kiểm tra mượn động không nguyên tử). Con trỏ thô `*const T` và `*mut T` mặc định là `!Send + !Sync` nhằm buộc lập trình viên phải tự viết `unsafe impl Send/Sync` khi chứng minh bất biến an toàn.

Trên nền `Send`/`Sync`, thư viện chuẩn cung cấp:
- **Scoped Threads (`std::thread::scope`)**: Cho phép các luồng con mượn trực tiếp biến trên Stack của luồng cha (lifetime không cần `'static`) nhờ rào cản `join` tự động trước khi khối `scope` kết thúc.
- **Độ nguyên tử phần cứng (`core::sync::atomic`)**: Rust áp dụng nguyên vẹn mô hình bộ nhớ C++20/LLVM (`Relaxed`, `Acquire`, `Release`, `AcqRel`, `SeqCst`). Quy tắc thực chiến là dùng cặp `Release` (khi xuất bản dữ liệu) khớp với `Acquire` (khi đọc dữ liệu đã xuất bản) thay vì lạm dụng `SeqCst` gây phát sinh lệnh hàng rào tốn kém (`mfence` / `dmb ish`) trên ARM64 và RISC-V.

```rust
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;

// Scoped threads: mượn trực tiếp slice trên Stack không cần Arc hay 'static
fn parallel_chunk_checksum(data: &[u8], workers: usize) -> usize {
    let total = AtomicUsize::new(0);
    let chunk_size = (data.len() / workers.max(1)).max(1);

    thread::scope(|s| {
        for chunk in data.chunks(chunk_size) {
            let total_ref = &total;
            s.spawn(move || {
                let local: usize = chunk.iter().map(|&b| b as usize).sum();
                // Relaxed đủ cho phép cộng giao hoán; rào cản đồng bộ nằm ở `scope` join
                total_ref.fetch_add(local, Ordering::Relaxed);
            });
        }
    }); // Mọi luồng con chắc chắn kết thúc (happens-before) trước dòng dưới

    total.load(Ordering::Acquire)
}

// Kết hợp Arc<Mutex<T>> khi chia sẻ sở hữu xuyên vòng đời luồng độc lập
fn append_shared_log(log: Arc<Mutex<Vec<String>>>, msg: String) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        let mut guard = log.lock().expect("mutex poisoned");
        guard.push(msg);
    })
}
```

## 2. Stackless `async/await`, `Pin<P>`/`Unpin` & State Machine Lowering

Rust chọn mô hình **Stackless Coroutines theo cơ chế kéo (poll-based)**: một hàm `async fn` không tự chạy ngay khi gọi, không cấp phát ngăn xếp riêng (khác với stack 2 KB động của goroutine trong Go), mà trả về một giá trị ẩn danh cài đặt trait `core::future::Future`:

```rust
pub trait Future {
    type Output;
    fn poll(self: core::pin::Pin<&mut Self>, cx: &mut core::task::Context<'_>) -> core::task::Poll<Self::Output>;
}
```

### Tại sao `Pin<P>` và `Unpin` bắt buộc phải tồn tại?
Khi trình biên dịch `rustc` hạ bậc (lower) một `async fn`, mọi biến cục bộ sống xuyên qua điểm `.await` đều được gom vào các biến thể của một máy trạng thái `enum`. Nếu một biến cục bộ `buf: [u8; 256]` được mượn bởi một tham chiếu `slice: &[u8] = &buf[..16]` sống qua điểm `.await`, thì cấu trúc `Future` sinh ra trở thành **cấu trúc tự tham chiếu (self-referential struct)** — một trường bên trong struct đang lưu con trỏ trỏ tới địa chỉ của một trường khác trong *chính struct đó*.

Trong Rust an toàn, mọi giá trị mặc định có thể bị di chuyển (`mem::swap`, `mem::replace`, hoặc move sang Stack khác). Nếu `Future` tự tham chiếu bị di chuyển sau lần `poll()` đầu tiên, con trỏ nội bộ sẽ trỏ về địa chỉ cũ đã chết (dangling pointer → UB ngay lập tức). Giải pháp của hệ kiểu Rust là **`Pin<P>`**:
- `Pin<&mut T>` hoặc `Pin<Box<T>>` là một hợp đồng ở tầng kiểu đảm bảo địa chỉ bộ nhớ của `T` sẽ **không bao giờ thay đổi** cho tới khi `Drop::drop` chạy xong (không cấp phát quyền lấy `&mut T` trần để gọi `mem::swap`).
- **`Unpin`** là một auto-trait an toàn đánh dấu những kiểu *không quan tâm* việc bị di chuyển (hầu hết mọi kiểu Rust thông thường như `i32`, `String`, `Vec<T>` đều là `Unpin`). Chỉ các `async fn` future tự tham chiếu và các kiểu chứa `PhantomPinned` mới là `!Unpin`, nơi `Pin` thực sự khóa chặt vị trí bộ nhớ.

Trên thực tế năm 2026, tầng thực thi bất đồng bộ (executor) được tách khỏi `std` để giữ tính tối giản (phổ biến nhất là **Tokio** với bộ lập lịch work-stealing đa luồng dựa trên `epoll`/`kqueue`/IOCP và nhánh `tokio-uring` dùng `io_uring`, hoặc **Embassy** cho vi điều khiển `#![no_std]`). Một bẫy kỹ thuật cần kiểm soát chặt là **Cancellation Safety**: vì hủy một `Future` chỉ đơn giản là `drop` nó (ngừng gọi `poll`), mọi thao tác đọc một phần hoặc thay đổi trạng thái giữa chừng bên trong `tokio::select!` có thể bị bỏ dở nếu future không được thiết kế an toàn hủy.

## 3. Unsafe Rust & Rustonomicon: `MaybeUninit`, Stacked Borrows vs Tree Borrows

Từ khóa `unsafe` không tắt Borrow Checker hay hệ kiểu của Rust; nó chỉ mở khóa đúng **5 năng lực đặc quyền (Unsafe Superpowers)** mà trình biên dịch không thể tự chứng minh tĩnh: (1) giải tham chiếu con trỏ thô (`*const T` / `*mut T`), (2) gọi hàm hoặc khối `unsafe fn` / `extern`, (3) truy cập/thay đổi `static mut`, (4) cài đặt `unsafe trait` (`Send`, `Sync`, `GlobalAlloc`), và (5) truy cập trường của `union`.

Ba trụ cột quan trọng nhất của **Rustonomicon** khi viết mã hệ thống cấp thấp chuẩn 2026:
1. **`MaybeUninit<T>`**: Trong Rust, việc tạo ra một giá trị `bool` hoặc `&T` chứa bit rác chưa khởi tạo là **Undefined Behavior tức thì** ngay cả khi chưa đọc nó (vì vi phạm tính hợp lệ giá trị — validity invariant). Mọi bộ đệm chưa khởi tạo (như mảng Stack lớn hoặc cấp phát cho `Vec`) bắt buộc phải dùng `MaybeUninit<T>` và chỉ gọi `.assume_init()` sau khi đã ghi đủ từng byte hợp lệ.
2. **`UnsafeCell<T>` & `NonNull<T>`**: Mọi phép biến đổi nội tại sau tham chiếu chia sẻ `&T` *bắt buộc* phải đi qua `UnsafeCell<T>` (trình biên dịch tắt thuộc tính `noalias`/`readonly` của LLVM bên trong vùng này). Việc ép `&T` sang `*mut T` rồi ghi đè mà không có `UnsafeCell` là UB nghiêm trọng. `NonNull<T>` cung cấp con trỏ không rỗng có phương sai covariant và hỗ trợ Niche Optimization.
3. **Mô hình Aliasing: Stacked Borrows vs Tree Borrows**: Để định nghĩa chính xác khi nào con trỏ thô và tham chiếu vi phạm `noalias` của LLVM, cộng đồng nghiên cứu Rust phát triển hai mô hình ngữ nghĩa vận hành (kiểm định bằng Miri):
   - **Stacked Borrows (2019)**: Gắn cho mỗi vị trí bộ nhớ một ngăn xếp thẻ quyền (*borrow stack*: `Unique`, `SharedReadWrite`, `SharedReadOnly`, `Disabled`). Mọi thao tác đọc/ghi bằng một thẻ phía dưới sẽ lập tức *pop* (vô hiệu hóa) các thẻ phía trên. Điểm yếu là quá khắt khe với các mẫu mã C-style hợp lệ (như tạo `&mut` nhưng chưa ghi, hoặc thực hiện two-phase borrow phức tạp).
   - **Tree Borrows (2023–2026, chuẩn kiểm định mới trong Miri `-Zmiri-tree-borrows`)**: Thay ngăn xếp tuyến tính bằng **cây phân cấp quyền** với các trạng thái `Reserved` → `Active` → `Frozen` → `Disabled`. Khi tạo một `&mut T`, thẻ mới ở trạng thái `Reserved` (chưa kích hoạt ghi độc quyền cho tới lần ghi thực sự đầu tiên), cho phép nhiều mẫu thao tác con trỏ thô tinh vi (như `addr_of_mut!` và cấu trúc danh sách liên kết xâm lấn — intrusive linked lists) vượt qua kiểm định mà vẫn giữ trọn khả năng tối ưu `noalias` của LLVM.

```rust
use core::mem::MaybeUninit;
use core::pin::Pin;
use core::marker::PhantomPinned;
use core::ptr::NonNull;

// 1. Khởi tạo mảng an toàn không tốn zero-fill thừa bằng MaybeUninit<T>
fn init_lookup_table<const N: usize>() -> [u32; N] {
    let mut table: [MaybeUninit<u32>; N] = [const { MaybeUninit::uninit() }; N];
    for (idx, slot) in table.iter_mut().enumerate() {
        slot.write((idx as u32).wrapping_mul(2654435761));
    }
    // SAFETY: Toàn bộ N phần tử trong `table` đã được ghi khởi tạo đầy đủ ở vòng lặp trên.
    // Sử dụng `ptr::read` thay cho `transmute` vì const generic `[T; N]` không cho transmute trực tiếp.
    unsafe { (&table as *const [MaybeUninit<u32>; N] as *const [u32; N]).read() }
}

// 2. Cấu trúc tự tham chiếu bắt buộc Pin (mô phỏng cơ chế hạ bậc của async state machine)
struct SelfRefBuffer {
    data: [u8; 64],
    head: Option<NonNull<u8>>, // Trỏ trực tiếp vào `self.data[0]`
    _pin: PhantomPinned,       // Hủy auto-trait `Unpin`
}

impl SelfRefBuffer {
    fn new_pinned() -> Pin<Box<Self>> {
        let mut boxed = Box::pin(Self {
            data: [0; 64],
            head: None,
            _pin: PhantomPinned,
        });
        // SAFETY: Chỉ ghi trường `head`, tuyệt đối không di chuyển vùng nhớ của `SelfRefBuffer`
        unsafe {
            let mut_ref: &mut Self = Pin::get_unchecked_mut(boxed.as_mut());
            mut_ref.head = NonNull::new(mut_ref.data.as_mut_ptr());
        }
        boxed
    }
}
```

## 4. Giao tiếp Native (FFI) qua C ABI & Ranh giới Thư viện `.so`/`.dll`

Vì Rust không có ABI ổn định riêng giữa các phiên bản `rustc`, **C ABI (`extern "C"`)** là giao diện chuẩn để Rust gọi thư viện C/C++ (`.so`, `.dylib`, `.dll`, `.a`) và ngược lại, xuất khẩu thư viện Rust làm drop-in replacement cho C, Python (`PyO3`), Node.js (`napi-rs`) hay nhân Linux.

Theo chuẩn **Rust Edition 2024**, mọi khối nhập hàm ngoại lai phải khai báo rõ **`unsafe extern "C"`** (phản ánh sự thật rằng chính chữ ký liên kết có thể sai lệch ABI dẫn tới UB), trong khi từng hàm bên trong có thể gắn `safe fn` nếu chắc chắn không có tiền điều kiện an toàn nào bị vi phạm. Các thuộc tính xuất biểu tượng bắt buộc dùng dạng **`#[unsafe(no_mangle)]`** để tránh va chạm tên ký hiệu toàn cục. Đặc biệt, tuyệt đối không để `panic!` giải phóng ngăn xếp (unwind) vượt qua ranh giới `extern "C"` (gây UB tức thì); phải bọc bằng `std::panic::catch_unwind` hoặc sử dụng ABI **`extern "C-unwind"`** (ổn định từ Rust 1.71+) khi cả hai phía Rust và C++ đều hỗ trợ cơ chế unwinding tương thích.

```rust
use core::ffi::{c_char, c_int, CStr};
use std::panic::{catch_unwind, AssertUnwindSafe};

// Khai báo nhập hàm từ thư viện C (ví dụ libc / libz.so / native.dll) chuẩn Edition 2024
unsafe extern "C" {
    fn strlen(s: *const c_char) -> usize;
}

// Kiểu dữ liệu ABI tương thích C
#[repr(C)]
pub struct NativeMetrics {
    pub bytes_processed: u64,
    pub status_code: c_int,
}

// Xuất hàm Rust sang C/.so/.dll: bắt buộc #[unsafe(no_mangle)] trong Edition 2024
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rust_inspect_cstr(
    input: *const c_char,
    out: *mut NativeMetrics,
) -> c_int {
    if input.is_null() || out.is_null() {
        return -1;
    }

    // Chặn tuyệt đối mọi panic không cho unwind xuyên qua ranh giới extern "C"
    let result = catch_unwind(AssertUnwindSafe(|| {
        // SAFETY: Caller C đảm bảo `input` trỏ tới chuỗi NUL-terminated hợp lệ trong suốt lời gọi
        let raw_len = unsafe { strlen(input) };
        let c_str = unsafe { CStr::from_ptr(input) };
        let valid_utf8 = c_str.to_str().is_ok();
        NativeMetrics {
            bytes_processed: raw_len as u64,
            status_code: if valid_utf8 { 0 } else { 1 },
        }
    }));

    match result {
        Ok(metrics) => {
            // SAFETY: Đã kiểm tra `out` != null; caller đảm bảo căn chỉnh và quyền ghi hợp lệ
            unsafe { out.write(metrics) };
            0
        }
        Err(_) => -2, // Báo mã lỗi cho phía C thay vì kích hoạt UB cross-FFI unwind
    }
}
```

:::concept Giải phẫu Hạ bậc `async fn` thành Máy Trạng thái & Mô hình Aliasing Tree Borrows
Khi `rustc` biên dịch một hàm bất đồng bộ:
```rust
async fn fetch_and_hash(sock: &mut TcpStream) -> usize {
    let mut buf = [0u8; 512];
    let slice = &mut buf[..128];
    let n = sock.read(slice).await; // Điểm treo (Suspension Point #1)
    n
}
```
Ở pha HIR → MIR, trình biên dịch biến đổi hàm trên thành một `enum` máy trạng thái ẩn danh gần giống:
```text
enum FetchAndHashFuture<'s> {
    Unresumed { sock: &'s mut TcpStream },
    Suspend0 {
        sock: &'s mut TcpStream,
        buf: [u8; 512],              // Đóng khung trực tiếp trong Future!
        slice_ptr: *mut [u8],        // Tự tham chiếu vào địa chỉ của `self.buf`!
        read_fut: ReadFuture<'self>, // Sub-future đang giữ tham chiếu tới `buf`
    },
    Returned,
    Poisoned,
}
```
1. **Ràng buộc `Pin`**: Ngay khi chuyển từ `Unresumed` sang `Suspend0`, `slice_ptr` mang địa chỉ vật lý của `buf`. Mọi thao tác di chuyển `FetchAndHashFuture` trong bộ nhớ sẽ làm `slice_ptr` trỏ sai địa chỉ. Do đó `Future::poll` yêu cầu `Pin<&mut Self>`, biến lời hứa "bất biến địa chỉ" thành kiểm chứng tĩnh.
2. **Quan hệ với Stacked Borrows vs Tree Borrows**: Trong giai đoạn kiểm định bằng Miri, cấu trúc tự tham chiếu và mã `unsafe` thường phải tạo con trỏ thô dẫn xuất từ `&mut` rồi tiếp tục dùng song song với các trường anh em. Dưới **Stacked Borrows**, chỉ cần đọc lại tham chiếu cha sẽ xóa sổ toàn bộ quyền của các con trỏ con trên đỉnh ngăn xếp. Dưới **Tree Borrows**, con trỏ mới sinh nằm trên một nhánh con ở trạng thái `Reserved` (chỉ chuyển sang `Active` khi thực sự ghi), giúp mô hình hóa chính xác hơn cả hai-phase borrows lẫn các thao tác pin projection nội bộ mà vẫn bảo toàn tính hợp lệ của cờ LLVM `noalias` cho bộ tối ưu hóa.
:::
