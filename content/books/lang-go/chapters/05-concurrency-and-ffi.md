# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Đồng thời (concurrency) không phải là thư viện gắn thêm vào Go mà là trục thiết kế cốt lõi quyết định toàn bộ kiến trúc runtime, hệ thống I/O và thậm chí cách Go giao tiếp với thế giới C/C++ bên ngoài. Hiểu rõ ranh giới giữa bộ lập lịch M:N nội tại (`GMP`) và chi phí vượt biên giới ABI sang mã native (`cgo`) giúp kỹ sư xây dựng dịch vụ chịu tải hàng trăm nghìn kết nối đồng thời mà không rơi vào các bẫy nghẽn luồng OS thảm khốc.

## 1. Bộ lập lịch M:N GMP Work-Stealing & Growable Stacks

Một OS thread truyền thống trên Linux thường đòi hỏi vùng nhớ stack ảo mặc định 2–8 MB và tốn hàng micro giây để kernel thực hiện chuyển ngữ cảnh (context switch), khiến mô hình 1-thread-per-connection nhanh chóng vỡ trận ở ngưỡng vài nghìn kết nối. Go giải quyết bài toán này bằng mô hình lập lịch không gian người dùng **M:N (GMP Scheduler)**: ánh xạ hàng trăm nghìn goroutine nhẹ (`G`) lên một số ít OS thread (`M`) thông qua các bộ xử lý logic (`P`).

```text
                +------------------+
                | Global Run Queue |  (Kiểm tra mỗi 61 tick để tránh đói)
                +--------+---------+
                         |
       +-----------------+-----------------+
       v                                   v
+--------------+                    +--------------+
|  P0 (Local)  | <-- Work-Steal --- |  P1 (Local)  |  (Số lượng P = GOMAXPROCS)
| runnext: [G] |    (trộm 50% Q)    | runnext: [G] |
| runq[256]    |                    | runq[256]    |
+------+-------+                    +------+-------+
       |                                   |
   +---+---+                           +---+---+
   |  M0   | (OS Thread)               |  M1   | (OS Thread)
   +---+---+                           +---+---+
       |                                   |
  Running G_a                         Running G_b
 (Stack 2KB..MB)                     (Stack 2KB..MB)
       |
       +---> Nếu G_a gọi blocking syscall / cgo:
             M0 tách khỏi P0 (handoff) -> M2 tiếp quản P0 để chạy tiếp runq!
```

Bốn trụ cột vận hành của GMP mà mọi kỹ sư hiệu năng cần nắm:
- **Contiguous Growable Stacks**: Mỗi goroutine `G` khởi tạo với ngăn xếp liền mạch chỉ **2 KB** (so với 8 MB của pthread). Phần đầu mỗi hàm Go có đoạn kiểm tra cực nhẹ (`SP <= g.stackguard0`). Khi sắp tràn stack, runtime gọi `runtime.morestack`, cấp phát một vùng nhớ stack liền mạch mới **lớn gấp đôi**, sao chép toàn bộ khung ngăn xếp cũ sang vùng mới và cập nhật mọi con trỏ nội bộ trỏ vào chính stack đó (điều khả thi vì Go không cho phép con trỏ từ ngoài stack trỏ vào bên trong stack — bất kỳ biến nào bị lấy địa chỉ thoát ra ngoài đều đã bị Escape Analysis đẩy lên Heap). Khi GC quét thấy goroutine chỉ dùng dưới 1/4 stack, nó tự động thu nhỏ stack lại một nửa.
- **Work-Stealing & Locality**: Mỗi `P` giữ một khe ưu tiên đơn `runnext` (tối ưu cho giao tiếp ping-pong giữa hai goroutine nóng trên cùng lõi CPU) và hàng đợi vòng `runq` cố định 256 slot không khóa. Khi `P` hết việc, nó tìm việc theo thứ tự: `runnext` → `runq` cục bộ → Global Run Queue → **Netpoller** → đánh cắp 50% hàng đợi từ một `P` ngẫu nhiên khác.
- **Netpoller tích hợp**: Mọi thao tác đọc/ghi socket mạng và timer trong thư viện chuẩn Go đều là non-blocking I/O ở tầng OS (`epoll` trên Linux, `kqueue` trên macOS/BSD, `IOCP` trên Windows). Khi `G` đợi dữ liệu mạng, `G` được đỗ (park) vào Netpoller, còn `M` và `P` lập tức chuyển sang chạy goroutine khác mà **không hề chặn OS thread**.
- **Asynchronous Signal-Based Preemption & `sysmon`**: Trước Go 1.14, việc chiếm quyền (preemption) chỉ xảy ra ở phần đầu lời gọi hàm, nên một vòng lặp chặt `for {}` có thể làm đóng băng cả một `P` và kéo dài pha STW của GC. Từ Go 1.14, luồng giám sát nền **`sysmon`** (chạy không cần `P`) phát hiện bất kỳ goroutine nào chạy liên tục quá **10 ms** và gửi tín hiệu OS (`SIGURG` trên Unix, suspend thread trên Windows) để ngắt ngang tại điểm an toàn, đảm bảo tính công bằng và ngăn chặn đói tài nguyên.

## 2. CSP Channels (`runtime.hchan`), `select` và Phối hợp Đồng thời

Khẩu hiệu kinh điển của Go — *"Do not communicate by sharing memory; instead, share memory by communicating"* — được hiện thực hóa qua `chan T` theo mô hình CSP (Communicating Sequential Processes). Tuy nhiên, ở tầng nội tại runtime, `chan T` không hề "lock-free": cấu trúc `runtime.hchan` thực chất là một bộ đệm vòng (ring buffer) được bảo vệ bởi **một khóa `runtime.mutex` nội bộ**, kèm hai hàng đợi danh sách liên kết `sendq` và `recvq` chứa các nút `sudog` đại diện cho các goroutine đang bị đỗ chờ gửi/nhận.

Điểm tối ưu sắc sảo của `hchan` là **Direct Copy**: nếu `G1` gửi dữ liệu vào một channel đang có `G2` nằm chờ sẵn trong `recvq`, runtime không cần sao chép dữ liệu vào ring buffer rồi sao chép ra lại — `G1` sao chép thẳng từ stack của `G1` sang vùng nhớ đích trên stack của `G2` (có chạy write barrier nếu cần) rồi đánh thức `G2` bằng `goready`.

Câu lệnh `select` cho phép một goroutine đợi đồng thời nhiều thao tác channel, khóa các `hchan` liên quan theo thứ tự địa chỉ bộ nhớ cố định (để tránh deadlock) và **chọn ngẫu nhiên đều** nếu có nhiều nhánh cùng sẵn sàng. Về ranh giới kỹ thuật thực chiến: hãy dùng `channel` khi cần truyền quyền sở hữu dữ liệu, xây dựng pipeline/worker pool hoặc phát tín hiệu hủy/đồng bộ; ngược lại, khi bảo vệ trạng thái chia sẻ tần suất cao (như bộ đếm, bảng cache trong bộ nhớ), `sync.Mutex`, `sync.RWMutex` hoặc `sync/atomic` luôn nhanh hơn và ít áp lực bộ nhớ hơn channel đáng kể.

```go
package concurrency

import (
	"context"
	"fmt"
	"sync"
)

// Worker pool có giới hạn song song, hỗ trợ hủy lan truyền qua context
// và đảm bảo không rò rỉ goroutine (goroutine leak) khi dừng sớm
func ProcessBatch[T, R any](
	ctx context.Context,
	inputs []T,
	workers int,
	fn func(context.Context, T) (R, error),
) ([]R, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	type job struct {
		idx int
		val T
	}
	jobs := make(chan job)
	results := make([]R, len(inputs))

	var (
		wg       sync.WaitGroup
		errOnce  sync.Once
		firstErr error
	)

	for range workers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := range jobs {
				res, err := fn(ctx, j.val)
				if err != nil {
					errOnce.Do(func() {
						firstErr = fmt.Errorf("item %d: %w", j.idx, err)
						cancel() // Ngắt toàn bộ các worker còn lại
					})
					return
				}
				results[j.idx] = res
			}
		}()
	}

	// Bơm công việc kèm nhánh thoát theo ctx.Done() để không bao giờ treo gửi
	for i, in := range inputs {
		select {
		case <-ctx.Done():
			close(jobs)
			wg.Wait()
			return nil, firstErr
		case jobs <- job{idx: i, val: in}:
		}
	}
	close(jobs)
	wg.Wait()
	if firstErr != nil {
		return nil, firstErr
	}
	return results, nil
}
```

## 3. Giao tiếp Native (FFI) qua `cgo`: Chi phí Stack-Switch & Thread Overhead

Go hỗ trợ gọi trực tiếp thư viện C/C++ (`.so`, `.dll`, `.dylib`, `.a`) thông qua công cụ **`cgo`** (kích hoạt bằng câu lệnh giả `import "C"` đứng ngay sau khối comment mã C). Tuy nhiên, chính kiến trúc growable stack 2KB và bộ lập lịch M:N của Go lại khiến ranh giới FFI giữa Go và C trở nên đắt đỏ hơn rất nhiều so với Rust ↔ C hay C++ ↔ C.

:::concept Cơ chế Stack-Switch và Handoff OS Thread bên trong `runtime.cgocall`
Mã C biên dịch bằng GCC/Clang giả định một ngăn xếp OS cố định lớn (nhiều MB), không có hàm kiểm tra `stackguard0` và sử dụng quy ước gọi C ABI (System V AMD64 / Win64) thay vì `ABIInternal` của Go. Do đó, mỗi một lời gọi hàm C từ Go phải đi qua cầu nối `runtime.cgocall` với 5 bước bắt buộc:
1. Gọi `entersyscall()`: Đánh dấu goroutine rời khỏi tầm kiểm soát trực tiếp của Go runtime và sẵn sàng tách bộ xử lý logic `P` cho `M` khác dùng nếu hàm C chạy lâu.
2. **Chuyển ngăn xếp (Stack Switch)**: Chuyển con trỏ `SP` từ goroutine stack 2KB sang **ngăn xếp hệ thống `g0`** của OS thread `M` (thường 8 MB) để mã C thực thi an toàn không bị tràn bộ nhớ.
3. Chuyển đổi thanh ghi sang C ABI và nhảy vào hàm C.
4. Khi hàm C kết thúc, chuyển ngược từ `g0` về lại goroutine stack và gọi `exitsyscall()` để xin lại một `P` rảnh rỗi (nếu tất cả `P` đều bận, goroutine bị đẩy vào Global Run Queue chờ lập lịch lại).
5. Hệ quả hiệu năng: Một lời gọi `cgo` rỗng tốn khoảng **40–100 ns** (gấp ~20–40 lần lời gọi hàm Go thường) và không thể được trình biên dịch Go inline. Nghiêm trọng hơn, mỗi lời gọi C blocking đều **chiếm cứng một OS thread `M` thực thụ**; nếu 5.000 goroutine đồng thời gọi một hàm C chờ I/O hoặc khóa C mutex, runtime buộc phải sinh ra 5.000 OS thread mới, đánh mất hoàn toàn lợi thế M:N.
:::

Ngoài chi phí hiệu năng, kỹ sư bắt buộc phải tuân thủ **Quy tắc truyền con trỏ cgo (cgo pointer passing rules)** do GC của Go có thể dọn dẹp hoặc di chuyển stack:
- Mã Go có thể truyền một con trỏ Go xuống C, nhưng vùng nhớ mà con trỏ đó trỏ tới **không được chứa bất kỳ con trỏ Go nào khác** bên trong (vi phạm sẽ gây `panic` khi kiểm tra `GODEBUG=cgocheck=1`).
- Nếu mã C cần lưu giữ một con trỏ trỏ vào bộ nhớ Go vượt qua một thao tác phức tạp hoặc cấu trúc lồng nhau, từ **Go 1.21+** hãy dùng **`runtime.Pinner`** để ghim đối tượng trong phạm vi gọi hàm, hoặc cấp phát trực tiếp bằng `C.malloc` (nhớ giải phóng bằng `C.free`) và truyền chỉ số nguyên `cgo.Handle` thay vì con trỏ thô.

```go
package nativebridge

/*
#cgo LDFLAGS: -lm
#include <math.h>
#include <stdlib.h>

// Hàm C nhận buffer số thực để xử lý hàng loạt (batching để khấu hao chi phí cgo)
static void batch_hypot(const double* xs, const double* ys, double* out, size_t n) {
    for (size_t i = 0; i < n; i++) {
        out[i] = hypot(xs[i], ys[i]);
    }
}
*/
import "C"

import (
	"runtime"
	"unsafe"
)

// Kỹ thuật Batching + runtime.Pinner (Go 1.21+) để giảm thuế stack-switch cgo
func BatchHypot(xs, ys []float64) []float64 {
	n := min(len(xs), len(ys))
	if n == 0 {
		return nil
	}
	out := make([]float64, n)

	var pinner runtime.Pinner
	defer pinner.Unpin()
	pinner.Pin(&xs[0])
	pinner.Pin(&ys[0])
	pinner.Pin(&out[0])

	// 1 lần chuyển stack cgo cho cả mảng N phần tử thay vì N lần gọi C.hypot!
	C.batch_hypot(
		(*C.double)(unsafe.Pointer(&xs[0])),
		(*C.double)(unsafe.Pointer(&ys[0])),
		(*C.double)(unsafe.Pointer(&out[0])),
		C.size_t(n),
	)
	return out
}
```

## 4. Thay thế cgo năm 2026: Batching, `purego` và WebAssembly

Trong các dự án hiện đại, quy tắc vàng khi cần giao tiếp thư viện C/C++ hoặc `.so`/`.dll` từ Go gồm ba chiến lược thực dụng:
1. **Batching qua ranh giới FFI**: Tuyệt đối không gọi `C.func()` trong vòng lặp hàng triệu lần (như ví dụ `BatchHypot` ở trên — chuyển vòng lặp vào phía C để trả thuế `cgocall` đúng 1 lần cho toàn bộ lô dữ liệu).
2. **Dùng `purego` (Zero-cgo dynamic FFI)**: Với các thư viện động hệ thống (`.so`/`.dylib`/`.dll`), thư viện `github.com/ebitengine/purego` sử dụng `dlopen`/`LoadLibrary` và trampoline assembly chuẩn ABI để gọi thẳng hàm C mà **không cần `CGO_ENABLED=1` hay trình biên dịch C (GCC/Clang)**, bảo toàn nguyên vẹn khả năng biên dịch chéo siêu nhanh của Go.
3. **Nhúng qua WebAssembly (`wazero`) hoặc IPC**: Khi cần chạy mô-đun Rust/C độc lập với yêu cầu cô lập bộ nhớ an toàn (sandboxing) khỏi không gian địa chỉ Go, trình thực thi Wasm thuần Go không cgo như `wazero` đang trở thành lựa chọn chuẩn mực cho hệ thống plugin mở rộng.
