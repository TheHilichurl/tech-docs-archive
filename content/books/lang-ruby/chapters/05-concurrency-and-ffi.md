# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Kiến trúc đồng thời của CRuby 3.3/3.4 là kết quả của sự cân bằng tinh tế giữa bảo vệ tương thích cho hàng chục nghìn C extension lịch sử và khai thác phần cứng hiện đại. Thay vì áp đặt một cơ chế duy nhất, Ruby cung cấp **ba tầng thực thi đồng thời tách biệt** — **`Thread` (bị ràng buộc bởi GVL)**, **`Fiber` + `Fiber::Scheduler` (I/O phi chặn hợp tác)**, và **`Ractor` (song song đa nhân không chia sẻ bộ nhớ)** — đi kèm hai cầu nối giao tiếp native xuống C/Rust là **C Extensions (`ruby.h`)** và **Dynamic FFI (`Fiddle`/`ruby-ffi`)**.

---

## 1. Global VM Lock (GVL) & Mô hình Đa luồng `Thread`

Mỗi đối tượng `Thread.new` trong CRuby ánh xạ **1-1 với một luồng hệ điều hành thực thụ** (`pthread` trên Linux/macOS, Win32 thread trên Windows) và được nhân hệ điều hành lập lịch chiếm quyền (preemptive scheduling). Tuy nhiên, để bảo vệ cấu trúc nội bộ của VM (cây Object Shapes, bảng phương thức, hàng đợi GC và hàng nghìn C extension không an toàn đa luồng), CRuby áp đặt **GVL (Global VM Lock)** — chỉ cho phép **duy nhất một OS thread trong một Ractor thực thi YARV bytecode hoặc mã YJIT tại cùng một thời điểm**.

Điểm mấu chốt thường bị hiểu nhầm về GVL: **GVL KHÔNG chặn hoàn toàn đồng thời I/O**. Trước khi thực hiện bất kỳ lời gọi hệ thống chặn nào (đọc/ghi socket mạng, chờ truy vấn PostgreSQL/Redis, đọc tệp, `sleep`), CRuby (và các C extension viết chuẩn) **nhả GVL** thông qua API `rb_thread_call_without_gvl`, cho phép luồng Ruby khác lập tức giành lấy GVL để xử lý yêu cầu kế tiếp. Vì lý do này, mô hình đa luồng của máy chủ ứng dụng **Puma** phục vụ rất hiệu quả các workload web giàu I/O, nhưng hoàn toàn không thể tăng tốc mã Ruby thuần nặng CPU trên máy nhiều nhân.

Lưu ý rằng dù có GVL, mã Ruby đa luồng **vẫn có thể gặp race condition ở tầng logic nghiệp vụ**! Bởi vì bộ lập lịch GVL có thể chuyển ngữ cảnh giữa hai lệnh bytecode bất kỳ (ví dụ đọc `@counter`, cộng 1, rồi ghi lại không phải thao tác nguyên tử). Do đó, mọi trạng thái chia sẻ giữa các `Thread` bắt buộc phải được bảo vệ bằng `Thread::Mutex`, `Thread::ConditionVariable`, `Thread::Queue`, hoặc `Thread::SizedQueue`.

---

## 2. Non-Blocking `Fiber` & `Fiber::Scheduler` (Đồng thời I/O Không "Nhuộm Màu Hàm")

`Fiber` là coroutine có ngăn xếp riêng (stackful coroutine) cực nhẹ (mỗi Fiber chỉ chiếm vài chục KB bộ nhớ ảo ngăn xếp, không tốn syscall tạo luồng OS và không tốn chuyển ngữ cảnh tầng nhân). Khác với `Thread` bị ngắt bất ngờ (preemptive), Fiber lập lịch **hợp tác (cooperative)**: một Fiber chỉ nhường quyền điều khiển khi chủ động gọi `Fiber.yield` hoặc chạm vào một điểm chờ I/O. Nhờ đó, giữa hai điểm chờ I/O, mã Ruby chạy tuần tự tuyệt đối trên luồng hiện tại — loại bỏ gần như toàn bộ nhu cầu khóa `Mutex` phức tạp.

Đột phá từ Ruby 3.0 đến 3.4 là giao diện **`Fiber::Scheduler`** (`Fiber.set_scheduler(scheduler)`). Khi một scheduler (như gem **`async`** sử dụng `io-event` trên nền `io_uring` / `epoll` / `kqueue`, đứng sau máy chủ web **Falcon**) được gắn vào luồng hiện tại, **toàn bộ các hàm I/O chặn chuẩn của thư viện lõi Ruby** (`TCPSocket#read`, `Net::HTTP.get`, `IO.select`, `sleep`, `Process.wait`, `Resolv`, trình điều khiển `pg`/`redis`) tự động chuyển sang chế độ phi chặn:

1. Fiber A gọi `socket.read` khi dữ liệu chưa sẵn sàng.
2. Thay vì khóa chết luồng OS, CRuby gọi hook `scheduler.io_wait(io, events, timeout)` và tạm treo Fiber A.
3. Scheduler đăng ký file descriptor vào `epoll`/`io_uring` và lập tức chuyển sang chạy Fiber B.
4. Khi nhân hệ điều hành báo socket có dữ liệu, scheduler đánh thức (`Fiber#resume`) Fiber A chạy tiếp ngay đúng dòng lệnh cũ.

Ưu điểm thiết kế vượt trội của kiến trúc này so với JavaScript/Python/Rust `async/await` là **không có bài toán "nhuộm màu hàm" (function coloring)**: bạn không cần viết từ khóa `async`/`await` xuyên suốt mọi tầng gọi hàm, và mã đồng bộ cũ tự động hưởng lợi I/O phi chặn với hàng chục nghìn kết nối đồng thời trên cùng một tiến trình.

```ruby
# frozen_string_literal: true

require "socket"

# Minh họa tối giản cơ chế Fiber::Scheduler dựa trên IO.select (thực tế dùng gem `async` với epoll/io_uring)
class MiniScheduler
  def initialize
    @readable = {}
    @writable = {}
    @timers = []
  end

  def io_wait(io, events, duration)
    fiber = Fiber.current
    @readable[io] = fiber if (events & IO::READABLE) != 0
    @writable[io] = fiber if (events & IO::WRITABLE) != 0
    Fiber.yield
  end

  def kernel_sleep(duration = nil)
    @timers << [Process.clock_gettime(Process::CLOCK_MONOTONIC) + (duration || 0), Fiber.current]
    Fiber.yield
  end

  def block(_blocker, _timeout = nil) = Fiber.yield
  def unblock(_blocker, fiber) = fiber.resume

  def close
    until @readable.empty? && @writable.empty? && @timers.empty?
      now = Process.clock_gettime(Process::CLOCK_MONOTONIC)
      ready_timers, @timers = @timers.partition { |deadline, _| deadline <= now }
      ready_timers.each { |_, f| f.resume }

      next_tick = @timers.map(&:first).min
      timeout = next_tick ? [next_tick - now, 0].max : nil
      if !@readable.empty? || !@writable.empty?
        r, w = IO.select(@readable.keys, @writable.keys, nil, timeout)
        Array(r).each { |io| @readable.delete(io)&.resume(IO::READABLE) }
        Array(w).each { |io| @writable.delete(io)&.resume(IO::WRITABLE) }
      elsif timeout && timeout > 0
        sleep(timeout)
      end
    end
  end
end

# Khi gắn scheduler, lệnh `sleep` thông thường tự động chạy đồng thời mà KHÔNG cần cú pháp async/await!
Fiber.set_scheduler(MiniScheduler.new)
t0 = Process.clock_gettime(Process::CLOCK_MONOTONIC)
3.times do |i|
  Fiber.schedule do
    sleep 0.1 # Hook vào MiniScheduler#kernel_sleep -> nhường quyền ngay lập tức
    puts "Fiber #{i} done at #{((Process.clock_gettime(Process::CLOCK_MONOTONIC) - t0) * 1000).round}ms"
  end
end
Fiber.set_scheduler(nil) # Gọi scheduler.close và chờ toàn bộ Fiber hoàn tất (~100ms thay vì 300ms)
```

---

## 3. Song song Đa nhân Không chia sẻ với `Ractor` (Ruby 3.0–3.4)

Để phá vỡ trần GVL cho tác vụ **CPU-bound thuần Ruby** bên trong một tiến trình duy nhất, Ruby 3 giới thiệu **`Ractor` (Ruby Actor)**. Mỗi Ractor là một đơn vị thực thi độc lập sở hữu **GVL riêng biệt**, cho phép nhiều Ractor chạy mã Ruby (và YJIT) song song thực sự trên nhiều nhân CPU cùng lúc.

Để triệt tiêu hoàn toàn data race mà không phải gắn khóa mịn vào mọi đối tượng (vốn sẽ phá hủy hiệu năng đơn luồng), `Ractor` áp đặt mô hình **Share-Nothing (không chia sẻ trạng thái khả biến)**:
- Các đối tượng **chia sẻ trực tiếp được (shareable)**: Immediate values (`Integer`, `Symbol`, `true`, `false`, `nil`), đối tượng đã được đóng băng đệ quy sâu (`Ractor.make_shareable(obj)`), đối tượng `Class`/`Module`, và chính các `Ractor`.
- Các đối tượng **khả biến (unshareable)** như `String` thường, `Array`, `Hash`: không thể đọc/ghi đồng thời từ hai Ractor. Khi gửi qua kênh thông điệp `ractor.send(obj)` (push) hoặc `Ractor.yield(obj)` (pull), CRuby mặc định thực hiện **deep copy** toàn bộ đồ thị đối tượng.
- **Chuyển quyền sở hữu zero-copy (`move: true`)**: Gọi `r.send(buffer, move: true)` chuyển con trỏ đối tượng sang Ractor đích ở độ phức tạp $O(1)$ mà không sao chép; tham chiếu cũ bên phía người gửi bị biến thành đối tượng `Ractor::MovedObject` (cố tình truy cập sẽ ném `Ractor::MovedError`).

Dù thiết kế của Ractor rất chặt chẽ về mặt lý thuyết, ở Ruby 3.3/3.4 tính năng này vẫn mang nhãn **thử nghiệm (`experimental`)**: toàn bộ các Ractor vẫn phải chia sẻ chung một Garbage Collector Stop-The-World, vẫn tranh chấp khóa toàn cục trên cây Object Shapes, bảng hằng số và cache phương thức; đồng thời đa số C extension và gem cũ chưa đánh dấu `rb_ext_ractor_safe(true)`. Do đó, Ractor hiện phù hợp cho các worker tính toán cô lập thuần Ruby, chưa thể thay thế kiến trúc multi-process cho ứng dụng Rails đầy đủ.

```ruby
# frozen_string_literal: true

# Worker pool song song đa nhân thuần Ruby dùng Ractor
def parallel_prime_counts(ranges)
  workers = ranges.map do |range|
    # Range của Integer là shareable; không tốn chi phí deep-copy
    Ractor.new(range) do |r|
      r.count do |n|
        next false if n < 2
        (2..Integer.sqrt(n)).none? { |d| (n % d).zero? }
      end
    end
  end

  # Thu kết quả theo thứ tự hoàn thành bằng Ractor.select
  total = 0
  pending = workers.dup
  until pending.empty?
    finished, count = Ractor.select(*pending)
    pending.delete(finished)
    total += count
  end
  total
end

# Minh họa move semantics zero-copy cho buffer lớn
consumer = Ractor.new do
  buf = Ractor.receive
  buf.bytesize
end

raw_chunk = +"x" * 1024
consumer.send(raw_chunk, move: true)
puts "Moved bytesize: #{consumer.take}"
# raw_chunk.bytesize ở đây sẽ ném Ractor::MovedError!
```

:::concept So sánh Ba Tầng Đồng thời trong CRuby: `Thread` vs `Fiber::Scheduler` vs `Ractor`
Mỗi cơ chế giải quyết một miền bài toán hoàn toàn khác nhau:
- **`Thread` (OS preemptive + GVL)**: Tốt cho ứng dụng web hỗn hợp I/O có thư viện cũ (như Puma) hoặc gọi C extension biết nhả GVL; chịu chi phí chuyển ngữ cảnh OS và cần `Mutex` cho trạng thái chia sẻ.
- **`Fiber::Scheduler` (Cooperative non-blocking I/O)**: Tối ưu cho hàng chục nghìn kết nối mạng/WebSocket/SSE đồng thời với bộ nhớ cực thấp và không cần cú pháp `async`/`await`; vẫn chạy trên 1 nhân CPU mỗi tiến trình.
- **`Ractor` (Multi-core Share-Nothing)**: Mục tiêu tận dụng đa nhân CPU trong cùng tiến trình không cần `fork()`; tránh data race nhờ cô lập bộ nhớ, nhưng đến 2026 vẫn bị giới hạn bởi tranh chấp khóa VM/GC nội bộ và mức độ tương thích của hệ sinh thái gem.
:::

---

## 4. Giao tiếp Native (FFI): C/Rust Extensions vs `Fiddle` & `ruby-ffi`

Khi cần tăng tốc thuật toán nặng CPU, tích hợp thư viện hệ thống C/C++/Rust, hoặc làm việc với con trỏ bộ nhớ thô, Ruby cung cấp hai kiến trúc xuyên biên giới ABI với đánh đổi trái ngược nhau:

1. **Compiled Native Extensions (`ruby.h` với C, hoặc `magnus` / `rb_sys` với Rust)**:
   - Biên dịch trực tiếp thành thư viện động (`.so` / `.bundle`) liên kết với C-API của CRuby.
   - **Ưu điểm**: Truy cập trực tiếp `VALUE`, bọc struct C an toàn bằng `TypedData_Wrap_Struct` (kèm các callback `dmark`, `dfree`, `dcompact` để tích hợp trọn vẹn với RGenGC và Auto-Compaction), và đặc biệt có thể gọi **`rb_thread_call_without_gvl`** để **nhả GVL** trong lúc chạy vòng lặp C/Rust nặng — giúp đa nhân CPU hoạt động song song ngay cả trong môi trường `Thread` thông thường!
   - **Nhược điểm**: Phụ thuộc chặt vào ABI từng phiên bản CRuby (nâng cấp Ruby phải biên dịch lại), không chạy trực tiếp trên JRuby/TruffleRuby, và lỗi con trỏ hay quên ghim đối tượng GC sẽ làm sập toàn bộ VM bằng `SIGSEGV`.

2. **Dynamic FFI (`Fiddle` trong stdlib và gem `ffi`)**:
   - Dựa trên `libffi` để nạp động thư viện `.so` / `.dylib` / `.dll` và gọi hàm theo C ABI ngay từ mã Ruby thuần — **không cần trình biên dịch C khi cài đặt**.
   - Khả chuyển cao giữa CRuby, JRuby và TruffleRuby. Lưu ý hiệu năng và đồng thời: mỗi lần gọi FFI tốn overhead chuyển đổi kiểu (marshalling); gem `ffi` cho phép khai báo `blocking: true` để tự động nhả GVL khi gọi hàm C chạy lâu, điều rất cần thiết để tránh treo các luồng Ruby khác.

```ruby
# frozen_string_literal: true

require "fiddle"
require "fiddle/import"

# 1. Giao tiếp trực tiếp C ABI (.so / .dylib / .dll) từ Ruby thuần bằng stdlib Fiddle
module LibC
  extend Fiddle::Importer
  dlload(
    case RUBY_PLATFORM
    when /darwin/ then "libSystem.B.dylib"
    when /mingw|mswin/ then "msvcrt.dll"
    else "libc.so.6"
    end
  )

  # Khai báo struct C ABI và chữ ký hàm native
  TimeSpec = struct ["long tv_sec", "long tv_nsec"]
  extern "unsigned long strlen(const char *)"
  extern "double hypot(double, double)"
end

puts "C strlen: #{LibC.strlen('Ruby 3.4 FFI')}" # => 12
puts "C hypot(3,4): #{LibC.hypot(3.0, 4.0)}"    # => 5.0

# 2. Khung C Extension chuẩn hiện đại (ext/fast_hash/fast_hash.c) minh họa nhả GVL & Ractor-safe:
#   #include "ruby.h"
#   #include "ruby/thread.h"
#   static void *heavy_compute_nogvl(void *arg) { /* chạy song song không giữ GVL */ return arg; }
#   static VALUE rb_fast_run(VALUE self, VALUE data) {
#       rb_thread_call_without_gvl(heavy_compute_nogvl, &ctx, RUBY_UBF_IO, NULL);
#       return Qnil;
#   }
#   void Init_fast_hash(void) {
#       rb_ext_ractor_safe(true); // Khai báo extension an toàn với Ractor
#       rb_define_singleton_method(mFastHash, "run", rb_fast_run, 1);
#   }
```

Cân đối hợp lý giữa `Fiber::Scheduler` cho I/O lớn, Rust/C extension nhả GVL cho tác vụ tính toán lõi, và `Fiddle`/`ffi` cho tích hợp thư viện hệ thống giúp kỹ sư vượt qua phần lớn giới hạn của trình thông dịch. Chương cuối cùng sẽ đặt toàn bộ kiến trúc này dưới lăng kính phản biện kỹ thuật thẳng thắn: đâu là cái giá phải trả, đâu là ngưỡng gãy không thể tránh, và khi nào tuyệt đối không nên chọn Ruby vào năm 2026.
