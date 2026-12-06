# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

## 1. Bốn Mô hình Đồng thời của Python 3.13/3.14

Hiểu sai mối quan hệ giữa đồng thời (concurrency), song song thật sự (parallelism) và **Global Interpreter Lock (GIL)** là nguyên nhân phổ biến nhất gây nghẽn cổ chai kiến trúc trong các hệ thống Python. Bước sang Python 3.13 và 3.14 (2026), lập trình viên có đúng bốn mô hình thực thi với hồ sơ chi phí, mức độ cách ly bộ nhớ và bối cảnh sử dụng tách bạch:

| Mô hình | Cơ chế thực thi | Song song đa lõi CPU? | Chi phí chuyển ngữ cảnh | Phạm vi ứng dụng chuẩn 2026 |
| :--- | :--- | :--- | :--- | :--- |
| `asyncio` (`async`/`await`) | Coroutine hợp tác trên 1 luồng + `epoll`/`kqueue`/`IOCP` | Không (1 lõi / loop) | ~100–300 ns (user-space) | Hàng chục nghìn kết nối I/O mạng đồng thời |
| `threading` (GIL chuẩn) | OS Threads luân phiên giữ GIL (switch mỗi 5 ms) | Không với bytecode; **Có** khi C/I/O nhả GIL | ~1–5 $\mu$s (kernel) | Blocking I/O, thư viện C/NumPy/OpenSSL nhả GIL |
| `concurrent.interpreters` (3.14) / `multiprocessing` | Nhiều Subinterpreter (Per-Interpreter GIL PEP 684) hoặc nhiều Process | **Có** | Cao hơn thread; thấp hơn process với subinterpreter | Tác vụ CPU độc lập, cách ly lỗi/state dạng CSP |
| `threading` (Free-Threaded `3.13t`/`3.14t`) | OS Threads chạy song song thật sự **không có GIL** (PEP 703/779) | **Có** (cả bytecode thuần) | ~1–5 $\mu$s + đồng bộ khóa mịn | Pipeline ML/ETL, đồ thị bộ nhớ chia sẻ lớn, đa lõi thuần |

### Đồng thời Có cấu trúc với `asyncio.TaskGroup`

Coroutine `async def` bản chất là một máy trạng thái (state machine) dựa trên khung generator trên heap: mỗi biểu thức `await` tự nguyện nhường quyền điều khiển (cooperative yield) về Event Loop khi I/O chưa sẵn sàng. Thay cho `asyncio.gather()` cũ (dễ rò rỉ task mồ côi khi một task ném lỗi), **`asyncio.TaskGroup`** (Python 3.11+) triển khai **Structured Concurrency**: toàn bộ task con sống gọn trong khối `async with`; nếu bất kỳ task nào lỗi, mọi task anh em lập tức bị hủy có trật tự bằng `CancelledError` và mọi ngoại lệ được gom vào `ExceptionGroup`.

```python
import asyncio
from collections.abc import Sequence

async def probe_endpoint(url: str, sem: asyncio.Semaphore) -> tuple[str, int]:
    async with sem:  # Giới hạn độ đồng thời (backpressure) chống quá tải socket/FD
        await asyncio.sleep(0.02)  # Giả lập I/O mạng bất đồng bộ
        return url, 200

async def probe_batch(urls: Sequence[str], max_inflight: int = 32) -> dict[str, int]:
    sem = asyncio.Semaphore(max_inflight)
    tasks: list[asyncio.Task[tuple[str, int]]] = []
    # Timeout có cấu trúc gắn trên cả nhóm tác vụ
    async with asyncio.timeout(2.0):
        async with asyncio.TaskGroup() as tg:
            for url in urls:
                tasks.append(tg.create_task(probe_endpoint(url, sem)))
    return dict(t.result() for t in tasks)
```

## 2. Song song Đa lõi Thật sự: Free-Threaded (PEP 703/779) & Subinterpreters (PEP 734)

Từ **Python 3.13t** (thử nghiệm theo PEP 703) và nâng lên trạng thái **hỗ trợ chính thức (Phase II, PEP 779) ở Python 3.14t**, bản dựng Free-Threaded cho phép nhiều OS thread thực thi bytecode Python đồng thời trên nhiều lõi CPU trong cùng một không gian địa chỉ mà không bị GIL tuần tự hóa. Bạn có thể kiểm tra trực tiếp trạng thái GIL tại runtime bằng `sys._is_gil_enabled()`.

Bên cạnh Free-Threaded, **Python 3.14** chuẩn hóa module **`concurrent.interpreters`** (PEP 734) dựa trên **Per-Interpreter GIL (PEP 684)**: mỗi subinterpreter bên trong cùng một tiến trình có GIL riêng, `sys.modules` riêng và heap độc lập; giao tiếp giữa chúng qua hàng đợi kênh (channels) hoặc truyền dữ liệu bất biến/buffer zero-copy. Mô hình này kết hợp khả năng tận dụng đa lõi mà tránh hoàn toàn bài toán data race trên biến toàn cục chia sẻ (tương tự Web Workers hoặc Actor/CSP). Đồng thời, đối với `multiprocessing`, Python 3.14 đổi phương thức khởi tạo tiến trình mặc định trên POSIX (Linux) từ `fork` sang **`forkserver`** nhằm triệt tiêu lỗi deadlock kinh điển khi `fork()` một tiến trình đa luồng đang giữ khóa thư viện C/malloc.

```python
import sys
import time
from concurrent.futures import ThreadPoolExecutor

def monte_carlo_pi_chunk(samples: int, seed: int) -> int:
    # Thuật toán LCG thuần Python (CPU-bound 100% bytecode)
    x = seed
    inside = 0
    for _ in range(samples):
        x = (1664525 * x + 1013904223) & 0xFFFFFFFF
        fx = x / 4294967296.0
        x = (1664525 * x + 1013904223) & 0xFFFFFFFF
        fy = x / 4294967296.0
        if fx * fx + fy * fy <= 1.0:
            inside += 1
    return inside

def benchmark_threads(workers: int = 4, n_per_worker: int = 500_000) -> None:
    gil_on = getattr(sys, "_is_gil_enabled", lambda: True)()
    t0 = time.perf_counter()
    with ThreadPoolExecutor(max_workers=workers) as pool:
        hits = sum(pool.map(monte_carlo_pi_chunk, [n_per_worker] * workers, range(1, workers + 1)))
    dt = time.perf_counter() - t0
    pi_est = 4.0 * hits / (workers * n_per_worker)
    print(f"GIL={gil_on} | workers={workers} | pi~{pi_est:.5f} | elapsed={dt:.3f}s")
```

:::concept Cơ chế An toàn Bộ nhớ Không GIL trong CPython 3.13t/3.14t (PEP 703)
Gỡ bỏ GIL không đơn giản là thay `ob_refcnt++` bằng `atomic_fetch_add`: nếu làm vậy, mọi thao tác trên đối tượng đơn luồng và các đối tượng chia sẻ phổ biến (`None`, hàm, kiểu lớp, module) sẽ gây bão tranh chấp cache-line (**cache-line bouncing** theo giao thức MESI giữa các lõi CPU), khiến hiệu năng sụp đổ. PEP 703 giải quyết bài toán này bằng tổ hợp 5 kỹ thuật runtime tinh vi:

1. **Biased Reference Counting**: Mỗi `PyObject` lưu `ob_tid` của luồng khởi tạo. Nếu luồng hiện tại chính là chủ sở hữu (`tid == ob_tid`), phép tăng/giảm cập nhật trực tiếp trường 32-bit `ob_ref_local` bằng lệnh CPU thường (non-atomic, không tốn `LOCK XADD`). Luồng khác phải dùng phép nguyên tử cập nhật `ob_ref_shared`. Khi đối tượng về 0 ở luồng sở hữu, nó kiểm tra cờ trong `ob_ref_shared` để hợp nhất an toàn hoặc chuyển giao quyền hủy.
2. **Immortalization (PEP 683) & Deferred Reference Counting**: Các đối tượng sống suốt chương trình (`None`, `True`, small ints, interned strings) được đánh dấu bất tử (bỏ qua mọi thao tác refcount). Các đối tượng hay bị đọc đa luồng như `PyFunctionObject`, `PyCodeObject`, `PyTypeObject` và `PyModuleObject` dùng **Deferred Reference Counting** — trình thông dịch không tăng/giảm refcount khi đẩy chúng lên stack thực thi; việc kiểm chứng chúng còn được tham chiếu hay không được hoãn tới chu kỳ GC quét stack các luồng.
3. **Per-Object Locking & Critical Sections**: Mỗi `PyObject` nhúng sẵn `PyMutex` 1 byte (`ob_mutex`). Các cấu trúc khả biến (`list`, `dict`, `set`) bảo vệ thao tác sửa đổi bằng cặp macro `Py_BEGIN_CRITICAL_SECTION(obj)` / `Py_END_CRITICAL_SECTION()`. Giao thức critical section tự động tạm nhả khóa nếu luồng hiện tại bị treo (ví dụ gọi lại mã Python hoặc chờ I/O) để chống deadlock vòng.
4. **Lock-Free Read với QSBR (Quiescent-State-Based Reclamation)**: Tương tự RCU trong nhân Linux, các luồng đọc bảng băm `dict` hoặc mảng `list` có thể đọc mà không khóa; khi `dict` mở rộng và thay mảng cũ, bộ nhớ cũ không bị `free` ngay mà đưa vào hàng đợi QSBR, chỉ giải phóng sau khi mọi luồng hoạt động đều đi qua một điểm tĩnh (quiescent state — ví dụ cuối vòng lặp eval).
5. **Stop-The-World (STW) cho Cyclic GC**: Khi cần quét vòng tham chiếu, GC dựng cờ dừng toàn bộ các luồng tại các điểm an toàn (`eval_breaker`), duyệt trực tiếp phân đoạn `mimalloc`, rồi thả tất cả luồng chạy tiếp.
:::

## 3. Giao tiếp Native (FFI): `ctypes`, C-API & Rust `PyO3`

Bí quyết giúp Python thống trị AI, khoa học dữ liệu và hạ tầng dù là ngôn ngữ thông dịch nằm ở ranh giới **FFI (Foreign Function Interface)**: Python đóng vai trò ngôn ngữ điều phối cấp cao, còn vòng lặp tính toán dày đặc chạy trong mã máy C/C++/Rust/CUDA. Năm 2026, ba tầng FFI chủ lực gồm:

1. **`ctypes` (Thư viện chuẩn, dựa trên `libffi`)**: Gọi trực tiếp hàm C ABI từ tệp `.so` (Linux), `.dylib` (macOS) hoặc `.dll` (Windows) mà **không cần trình biên dịch C**. `ctypes.CDLL` tự động **nhả GIL** trước khi gọi hàm C đích và lấy lại GIL sau khi trả về (trong khi `ctypes.PyDLL` giữ GIL để tương tác CPython C-API). Luôn phải khai báo tường minh `argtypes` và `restype` — nếu bỏ qua, `ctypes` mặc định coi mọi tham số và kết quả là `c_int` 32-bit, gây cắt cụt con trỏ 64-bit và **Segmentation Fault** tức thì.
2. **Python C-API & Cython**: Cho phép viết extension native thao tác trực tiếp `PyObject*`, nhận mảng NumPy/Arrow không sao chép qua **Buffer Protocol (`Py_buffer`)**, dùng `Py_BEGIN_ALLOW_THREADS` để nhả GIL khi tính toán thuần C, và nhắm tới **Limited API / Stable ABI (`Py_LIMITED_API` → wheel `abi3`)** để một tệp nhị phân chạy được trên nhiều phiên bản Python 3.x (lưu ý quan trọng: ABI của Free-Threaded `cp313t`/`cp314t` hiện tách biệt với `abi3` GIL, sẽ phân tích sâu ở Chương 6).
3. **Rust + `PyO3` + `maturin` (Chuẩn vàng 2026 cho Native Extension mới)**: Thay thế dần C/C++ thủ công nhờ an toàn bộ nhớ lúc biên dịch, loại bỏ rò rỉ `Py_INCREF`/`Py_DECREF` bằng kiểu sở hữu thông minh (`Py<T>`, `Bound<'py, T>`), tự động giải phóng GIL qua `py.detach(...)` (trước 0.23 là `py.allow_threads(...)`), và hỗ trợ nguyên bản Free-Threaded Python 3.13t/3.14t bằng thuộc tính `#[pymodule(gil_used = false)]`.

```python
# [FFI 1] Gọi thư viện chia sẻ C ABI (.so / .dll) trực tiếp bằng ctypes (zero-compile)
import ctypes
import sys
from ctypes import POINTER, c_double, c_size_t

# Nạp thư viện toán chuẩn libc/ucrtbase theo hệ điều hành
if sys.platform == "win32":
    libm = ctypes.CDLL("ucrtbase.dll")
else:
    libm = ctypes.CDLL("libm.so.6" if sys.platform.startswith("linux") else "libSystem.B.dylib")

# BẮT BUỘC khai báo argtypes & restype để libffi marshaling đúng thanh ghi XMM0/XMM1
libm.hypot.argtypes = (c_double, c_double)
libm.hypot.restype = c_double

# Gọi trực tiếp hàm C (ctypes.CDLL tự nhả GIL quanh lời gọi native)
distance: float = libm.hypot(3.0, 4.0)

# Truyền mảng contiguous double[] sang hàm C không copy qua ctypes array / buffer
buf = (c_double * 4)(1.0, 2.0, 3.0, 4.0)
ptr_type = POINTER(c_double)
raw_addr = ctypes.addressof(buf)
print(f"hypot(3,4)={distance}, buffer_addr={hex(raw_addr)}, elem[2]={buf[2]}")
```

```rust
// [FFI 2] Native Extension viết bằng Rust + PyO3 0.24+ (hỗ trợ cả GIL và Free-Threaded 3.14t)
use pyo3::prelude::*;
use pyo3::types::PyBytes;

/// Tính tổng FNV-1a 64-bit trên lát cắt bytes không sao chép (zero-copy) và không giữ GIL.
#[pyfunction]
fn fnv1a_64(py: Python<'_>, data: &Bound<'_, PyBytes>) -> u64 {
    let slice: &[u8] = data.as_bytes();
    // Tách khỏi GIL (no-op trên bản 3.14t) để luồng Python khác chạy song song
    py.detach(|| {
        let mut hash: u64 = 0xcbf29ce484222325;
        for &b in slice {
            hash ^= b as u64;
            hash = hash.wrapping_mul(0x100000001b3);
        }
        hash
    })
}

/// Khai báo gil_used = false xác nhận với CPython 3.13t/3.14t rằng module an toàn đa luồng No-GIL
#[pymodule(gil_used = false)]
fn fast_hash(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add_function(wrap_pyfunction!(fnv1a_64, m)?)?;
    Ok(())
}
```

Điểm chí tử cần lưu tâm khi triển khai Free-Threaded Python 3.13t/3.14t trong thực tế sản xuất: **chỉ cần một C-extension duy nhất trong đồ thị `import` không khai báo cờ `Py_MOD_GIL_NOT_USED` (tương ứng `gil_used = false` trong PyO3)**, CPython sẽ in cảnh báo `RuntimeWarning` và **tự động bật lại GIL toàn tiến trình** ngay lúc nạp module đó để bảo vệ toàn vẹn bộ nhớ cho mã C cũ!
