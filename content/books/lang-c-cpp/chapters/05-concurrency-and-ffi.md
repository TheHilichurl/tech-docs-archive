# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

C và C++ xử lý đồng thời theo cách tiếp cận tận đáy phần cứng: chuẩn hóa trực tiếp **Mô hình Bộ nhớ C/C++ (C11/C++11 Memory Model)** để điều khiển hàng rào bộ nhớ (memory barrier) của CPU, cung cấp luồng hệ điều hành tự hủy an toàn (`std::jthread`), xây dựng **Stackless Coroutines** (C++20/23) và tiến tới khung thực thi bất đồng bộ có cấu trúc **`std::execution` (P2300 — C++26)**. Đồng thời, **C ABI** đóng vai trò ngôn ngữ chung (lingua franca) cho toàn bộ biên giới FFI của ngành phần mềm.

## 1. Mô hình Bộ nhớ Nguyên tử (Atomics) & Vòng đệm Lock-Free SPSC

Một lỗi truy cập đồng thời không đồng bộ trên cùng địa chỉ nhớ trong đó có ít nhất một thao tác ghi (**Data Race**) là Undefined Behavior trong cả C23 lẫn C++23/26. Để lập trình không khóa (lock-free), chuẩn cung cấp `<stdatomic.h>` (C) và `<atomic>` (C++) với 4 mức thứ tự bộ nhớ chính:

- `memory_order_relaxed`: chỉ đảm bảo tính nguyên tử và thứ tự sửa đổi trên cùng một biến; không tạo ràng buộc thứ tự với các biến khác (dùng cho bộ đếm thống kê).
- `memory_order_release` (ghi) ghép cặp `memory_order_acquire` (đọc): thiết lập quan hệ **happens-before** giữa hai luồng. Mọi thao tác đọc/ghi trước lệnh `store(release)` trên luồng sản xuất được đảm bảo nhìn thấy đầy đủ sau lệnh `load(acquire)` đọc được giá trị đó trên luồng tiêu thụ.
- `memory_order_acq_rel`: kết hợp cả hai cho thao tác đọc-sửa-ghi (`fetch_add`, `compare_exchange_weak`).
- `memory_order_seq_cst`: thứ tự nhất quán tuần tự toàn cục (mặc định, nhưng tốn lệnh `MFENCE` / `LOCK XCHG` trên x86-64 hoặc `DMB ISH` trên ARM64).

```cpp
// C++20/23: Lock-free SPSC Ring Buffer dùng Acquire-Release & chống False Sharing
#include <array>
#include <atomic>
#include <cstddef>
#include <new>
#include <optional>

template<typename T, std::size_t Pow2Cap>
requires ((Pow2Cap & (Pow2Cap - 1)) == 0 && Pow2Cap >= 2)
class SpscRingBuffer {
    static constexpr std::size_t kMask = Pow2Cap - 1;
    static constexpr std::size_t kCacheLine = 64;

    alignas(kCacheLine) std::atomic<std::size_t> head_{0}; // Chỉ consumer ghi
    alignas(kCacheLine) std::atomic<std::size_t> tail_{0}; // Chỉ producer ghi
    alignas(kCacheLine) std::array<T, Pow2Cap>   slots_{};

public:
    bool try_push(const T& item) noexcept {
        const auto t = tail_.load(std::memory_order_relaxed);
        const auto next = (t + 1) & kMask;
        // Acquire: đồng bộ trạng thái giải phóng ô nhớ từ consumer
        if (next == head_.load(std::memory_order_acquire)) return false;
        slots_[t] = item;
        // Release: công bố slots_[t] trước khi tăng tail_
        tail_.store(next, std::memory_order_release);
        return true;
    }

    std::optional<T> try_pop() noexcept {
        const auto h = head_.load(std::memory_order_relaxed);
        // Acquire: đảm bảo đọc thấy dữ liệu slots_[h] đã được producer ghi
        if (h == tail_.load(std::memory_order_acquire)) return std::nullopt;
        T item = std::move(slots_[h]);
        head_.store((h + 1) & kMask, std::memory_order_release);
        return item;
    }
};
```

Đối với đa luồng mức cao hơn, C++20 khắc phục hai điểm yếu chí mạng của `std::thread` bằng **`std::jthread`** (tự động `join()` trong destructor theo RAII, không bao giờ gọi `std::terminate()` do quên join) kết hợp **`std::stop_token`** (cơ chế hủy hợp tác — cooperative cancellation tích hợp sẵn với `std::condition_variable_any`), cùng các nguyên thủy đồng bộ `std::latch`, `std::barrier`, `std::counting_semaphore` và `std::atomic::wait`/`notify_one` (ánh xạ thẳng xuống `futex` trên Linux và `WaitOnAddress` trên Windows).

## 2. Stackless Coroutines (C++20/23) & `std::execution` (C++26)

Khác với goroutine của Go (stackful coroutine cấp phát ngăn xếp động vài KB và chuyển ngữ cảnh thanh ghi), C++20 chọn **Stackless Coroutines**: trình biên dịch biến đổi hàm chứa `co_await`, `co_yield` hoặc `co_return` thành một **máy trạng thái hữu hạn (finite state machine)** lưu các biến sống qua điểm tạm dừng vào một **Coroutine Frame** nhỏ gọn.

- **C++23 `std::generator<T>`**: là kiểu coroutine chuẩn đầu tiên trong thư viện chuẩn, cho phép viết trình sinh lười (lazy synchronous generator) tích hợp trực tiếp vào hệ sinh thái Ranges.
- **Tối ưu hóa HALO (*Heap Allocation eLision Optimization*)**: Dù về mặt ngữ nghĩa Coroutine Frame được cấp phát động qua `operator new`, nếu trình biên dịch (đặc biệt là Clang/LLVM) chứng minh được vòng đời coroutine nằm trọn trong hàm gọi nó, toàn bộ Coroutine Frame sẽ bị khử cấp phát heap và đặt trực tiếp lên stack của caller!
- **C++26 `std::execution` (P2300 — Senders & Receivers)**: Bổ sung tầng trừu tượng thực thi bất đồng bộ có cấu trúc, tách biệt hoàn toàn *công việc cần làm* (**Sender**), *nơi nhận kết quả/lỗi/hủy* (**Receiver**) và *bộ lập lịch thực thi* (**Scheduler** — thread pool, GPU stream, io_uring event loop). Chuỗi tác vụ `schedule(pool) | then(f) | bulk(N, g) | let_value(h)` kết hợp hoàn toàn tĩnh ở compile-time với **zero heap allocation**.

```cpp
// C++20/23: Stackless Coroutine thủ công (Task<T>) & std::jthread với stop_token
#include <coroutine>
#include <stop_token>
#include <thread>
#include <utility>

template<typename T>
struct SyncTask {
    struct promise_type {
        T value{};
        SyncTask get_return_object() noexcept {
            return SyncTask{std::coroutine_handle<promise_type>::from_promise(*this)};
        }
        std::suspend_always initial_suspend() noexcept { return {}; }
        std::suspend_always final_suspend() noexcept { return {}; }
        void return_value(T v) noexcept { value = std::move(v); }
        void unhandled_exception() noexcept { std::terminate(); }
    };

    std::coroutine_handle<promise_type> h;
    ~SyncTask() { if (h) h.destroy(); }
    SyncTask(SyncTask&& o) noexcept : h(std::exchange(o.h, nullptr)) {}
    SyncTask(const SyncTask&) = delete;

    T run_to_completion() {
        h.resume();
        return std::move(h.promise().value);
    }
};

SyncTask<int> compute_pipeline(int seed) {
    co_return seed * 2 + 1;
}

void spawn_worker(std::stop_token st, SpscRingBuffer<int, 1024>& q) {
    std::jthread worker([&q](std::stop_token token) {
        while (!token.stop_requested()) {
            if (auto item = q.try_pop()) {
                auto task = compute_pipeline(*item);
                (void)task.run_to_completion();
            } else {
                std::this_thread::yield();
            }
        }
    });
    (void)st; // worker tự động request_stop() + join() khi rời khỏi scope
}
```

## 3. Biên giới FFI Native: C ABI, Tường lửa Ngoại lệ & Thư viện Động (`.so` / `.dll`)

C++ không có chuẩn ABI ổn định thống nhất giữa các trình biên dịch hay phiên bản thư viện chuẩn (như đã giải phẫu ở Chương 4). Vì vậy, khi đóng gói một lõi tính toán C++ thành thư viện chia sẻ (`.so` trên Linux, `.dylib` trên macOS, `.dll` trên Windows) cho Rust, Python (`ctypes`/`cffi`), Go (`cgo`), C#, hoặc thậm chí cho một binary C++ biên dịch bằng trình biên dịch khác gọi vào, **quy tắc bất di bất dịch là phơi bày giao diện thuần C ABI qua `extern "C"`**.

Bốn quy tắc sống còn tại biên giới FFI C/C++:
1. **Chặn Name Mangling & Khai báo Visibility**: Dùng `extern "C"` để giữ nguyên tên ký hiệu phẳng (không mã hóa kiểu tham số), kết hợp cờ biên dịch `-fvisibility=hidden` trên GCC/Clang và chỉ đánh dấu tường minh các hàm công khai bằng `__attribute__((visibility("default")))` (ELF/Mach-O) hoặc `__declspec(dllexport)` / `__declspec(dllimport)` (Windows PE).
2. **Mẫu Con trỏ Mờ (Opaque Handle Pattern)**: Không bao giờ truyền `std::string`, `std::vector` hay đối tượng C++ trực tiếp qua biên giới DLL/FFI (vì bố cục bộ nhớ và allocator khác nhau giữa MSVC `/MD`, `/MT`, `libstdc++`, `libc++`). Thay vào đó, chỉ truyền con trỏ tới một `struct` khai báo trước (`typedef struct EngineCtx EngineCtx;`) cùng hàm `engine_create` / `engine_destroy` để việc cấp phát và giải phóng luôn diễn ra trên cùng một heap nội bộ của thư viện.
3. **Tường lửa Ngoại lệ (Exception Firewall)**: Để một ngoại lệ C++ lan qua khung hàm `extern "C"` (hoặc sang mã Rust/Python/C) là **Undefined Behavior** (thường gây crash ngay lập tức bằng `std::terminate` hoặc hỏng stack). Mọi hàm FFI C++ **bắt buộc** bọc thân hàm trong `try { ... } catch (...)` và chuyển mọi lỗi về mã lỗi số nguyên `int32_t`.
4. **Nạp Thư viện Động lúc Chạy (Runtime Dynamic Loading)**: Hệ thống plugin dùng `dlopen`/`dlsym`/`dlclose` (POSIX) hoặc `LoadLibraryW`/`GetProcAddress`/`FreeLibrary` (Win32) để phân giải địa chỉ hàm theo tên ký hiệu C ABI.

```cpp
// Biên giới FFI chuẩn công nghiệp: Opaque Handle + Exception Firewall + Cross-platform Export
#include <cstdint>
#include <exception>
#include <memory>
#include <vector>

#if defined(_WIN32)
  #define ENGINE_API __declspec(dllexport)
#else
  #define ENGINE_API __attribute__((visibility("default")))
#endif

struct EngineImpl {
    std::vector<double> weights;
    double dot(const double* x, std::size_t n) const {
        if (n != weights.size()) throw std::length_error("dimension mismatch");
        double acc = 0.0;
        for (std::size_t i = 0; i < n; ++i) acc += weights[i] * x[i];
        return acc;
    }
};

extern "C" {
    struct EngineHandle; // Opaque struct lộ ra cho C / Rust / Python

    ENGINE_API EngineHandle* engine_create(const double* init_w, std::size_t len) noexcept {
        try {
            auto ctx = std::make_unique<EngineImpl>();
            ctx->weights.assign(init_w, init_w + len);
            return reinterpret_cast<EngineHandle*>(ctx.release());
        } catch (...) {
            return nullptr;
        }
    }

    ENGINE_API int32_t engine_dot(const EngineHandle* h, const double* x,
                                  std::size_t len, double* out_val) noexcept {
        if (!h || !x || !out_val) return -1; // EINVAL
        try {
            *out_val = reinterpret_cast<const EngineImpl*>(h)->dot(x, len);
            return 0;
        } catch (const std::length_error&) {
            return -2;
        } catch (...) {
            return -99; // Không bao giờ để C++ exception thoát ra biên giới C ABI
        }
    }

    ENGINE_API void engine_destroy(EngineHandle* h) noexcept {
        delete reinterpret_cast<EngineImpl*>(h); // Giải phóng trên đúng heap của DLL/.so
    }
}
```

:::concept Tầng Phần cứng của Acquire-Release & Cơ chế Hạ bậc Stackless Coroutine
1. **Biên dịch Acquire-Release xuống x86-64 vs ARM64**:
   - Trên **x86-64** (mô hình bộ nhớ mạnh **TSO — Total Store Order**), phần cứng vốn đã đảm bảo mọi lệnh `MOV` load đều có ngữ nghĩa acquire và mọi `MOV` store đều có ngữ nghĩa release (CPU chỉ tự tái sắp xếp *Store-Load*). Do đó, `load(acquire)` và `store(release)` trên x86-64 biên dịch thành đúng **1 lệnh `MOV` thuần**, chi phí phần cứng bằng 0 (chỉ cản trở compiler tái sắp xếp lệnh ở compile-time); chỉ `seq_cst` store mới cần `XCHG`/`MFENCE` đắt đỏ.
   - Trên **ARM64 / Apple Silicon** (mô hình bộ nhớ yếu — Weakly Ordered), CPU có thể đảo cả Load-Load và Store-Store. Trình biên dịch hạ `load(acquire)` xuống lệnh **`LDAR`** (Load-Acquire Register) và `store(release)` xuống **`STLR`** (Store-Release Register), đảm bảo đồng bộ hóa đúng giữa các lõi mà không cần hàng rào toàn cục `DMB ISH`. Đây là lý do lỗi quên `acquire`/`release` thường chạy "ngon" trên laptop x86-64 nhưng sập ngẫu nhiên khi triển khai lên server AWS Graviton (ARM64).
2. **Bố cục Coroutine Frame của C++20/23**:
   Trình biên dịch tách hàm coroutine thành một struct ẩn trên heap (hoặc stack nếu HALO kích hoạt) gồm: `{ void (*resume_fn)(frame*); void (*destroy_fn)(frame*); promise_type promise; uint16_t suspend_index; <biến cục bộ sống qua co_await>; }`. Khi gọi `handle.resume()`, CPU chỉ thực hiện một bước nhảy `switch (frame->suspend_index)` để quay lại đúng điểm tạm dừng mà không tốn chi phí đổi con trỏ stack hay lưu/khôi phục toàn bộ thanh ghi như context switch của OS thread.
:::
