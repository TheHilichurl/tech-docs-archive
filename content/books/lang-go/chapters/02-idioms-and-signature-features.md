# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu cú pháp cơ bản của Go mang dáng dấp tối giản của họ ngôn ngữ C, thì bản sắc thật sự của Go nằm ở tập hợp các cơ chế trừu tượng hóa phi truyền thống: interface ngầm định (structural typing), nhúng cấu trúc thay thế kế thừa, giao thức iterator kiểu push/pull (Go 1.23), gói canonicalization `unique` kết hợp con trỏ yếu `weak.Pointer` (Go 1.23–1.24) và các mẫu thiết kế xoay quanh hành vi rõ ràng của giá trị zero. Nắm vững các idiom này — cùng những bẫy tinh vi đi kèm như typed-nil interface — là ranh giới giữa việc "viết C/Java bằng cú pháp Go" và viết Go đúng bản chất runtime.

## 1. Implicit Interfaces & Structural Typing

Trong Java, C# hay Rust (`impl Trait for Type`), một kiểu dữ liệu phải khai báo tường minh mối quan hệ thỏa mãn với giao diện ngay tại nơi định nghĩa kiểu. Go đảo ngược hoàn toàn đồ thị phụ thuộc này bằng **Satisfiability ngầm định (Implicit Interface Satisfaction)**: bất kỳ kiểu `T` nào sở hữu đủ các phương thức khớp chữ ký của interface `I` thì tự động thỏa mãn `I`, không cần từ khóa `implements`.

Thiết kế này sinh ra hai hệ quả kiến trúc mạnh mẽ:
- **Decoupling phía người tiêu thụ (Consumer-side Interfaces)**: Bạn có thể định nghĩa một interface 1–2 phương thức ngay trong package sử dụng để mock hoặc trừu tượng hóa một kiểu cụ thể từ thư viện bên thứ ba mà không cần chạm vào mã nguồn thư viện đó. Nguyên tắc vàng của cộng đồng Go là *"Accept interfaces, return structs"* và *"The bigger the interface, the weaker the abstraction"* (điển hình như `io.Reader` chỉ có duy nhất một phương thức `Read([]byte) (int, error)`).
- **Kiểm tra thỏa mãn tại thời điểm biên dịch**: Vì không có từ khóa `implements`, nếu bạn đổi chữ ký một phương thức khiến struct không còn khớp interface mong muốn, lỗi chỉ lộ ra tại nơi truyền giá trị. Idiom chuẩn để khóa hợp đồng tại compile-time với chi phí 0 byte runtime là:

```go
var _ io.ReadCloser = (*RingBuffer)(nil)
```

Cần phân biệt kỹ **Method Set** của value receiver (`func (t T) M()`) và pointer receiver (`func (t *T) M()`):
- Tập phương thức của kiểu giá trị `T` chỉ gồm các phương thức có value receiver.
- Tập phương thức của kiểu con trỏ `*T` gồm cả value receiver lẫn pointer receiver.
Do đó, nếu `T` có một phương thức gắn với `*T`, chỉ `*T` mới thỏa mãn interface chứ bản thân `T` thì không — bởi trình biên dịch không thể lấy địa chỉ an toàn của một giá trị không định địa chỉ (unaddressable value) nằm bên trong hộp interface.

## 2. Struct Embedding và Composition over Inheritance

Go không có lớp (class), không có phân cấp kế thừa (subtyping) và không có ghi đè đa hình theo kiểu `virtual`/`override` trên kiểu cha. Thay vào đó, Go cung cấp **Struct Embedding** (nhúng trường ẩn danh): một struct có thể nhúng trực tiếp một struct hoặc một interface khác, khiến toàn bộ các trường và phương thức của kiểu được nhúng được **thăng hạng (promoted)** lên struct bao ngoài.

Điều tối quan trọng cần nhớ là embedding là **ủy quyền tĩnh (static delegation)**, tuyệt đối không phải kế thừa hướng đối tượng: khi phương thức promoted `Inner.Foo()` chạy, receiver bên trong `Foo` luôn là `Inner`, không bao giờ là `Outer`. Do đó, nếu `Inner.Foo()` gọi `Inner.Bar()`, nó sẽ gọi bản `Bar` của `Inner` ngay cả khi `Outer` định nghĩa lại một phương thức trùng tên `Outer.Bar()`. Điều này loại bỏ hoàn toàn vấn đề lớp cơ sở mong manh (fragile base class problem) nhưng đòi hỏi lập trình viên phải thiết kế đa hình thông qua trường interface tường minh thay vì hy vọng vào dynamic dispatch qua embedding.

```go
package idioms

import (
	"io"
	"sync"
)

// Nhúng sync.Mutex (cẩn thận không export Lock/Unlock nếu là kiểu công khai)
// và nhúng interface io.Reader để thừa hưởng trực tiếp Read()
type CountingReader struct {
	io.Reader
	mu    sync.Mutex
	bytes int64
}

func (c *CountingReader) Read(p []byte) (int, error) {
	n, err := c.Reader.Read(p) // Ủy quyền tường minh tới field nhúng
	c.mu.Lock()
	c.bytes += int64(n)
	c.mu.Unlock()
	return n, err
}

func (c *CountingReader) TotalBytes() int64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.bytes
}
```

## 3. Range-over-Func Iterators (Go 1.23): Push và Pull Coroutines

Trước Go 1.23, hệ sinh thái Go thiếu một giao thức lặp chuẩn hóa cho các cấu trúc dữ liệu tùy chỉnh (như cây B-Tree, phân trang API, hoặc luồng bản ghi): thư viện buộc phải chọn giữa mẫu `Next() bool` (như `bufio.Scanner`, `sql.Rows`), callback `Walk(fn)` (khó hỗ trợ `break`/`return`), hoặc channel (đắt đỏ do cấp phát goroutine và nguy cơ rò rỉ nếu người dùng thoát sớm).

Go 1.23 đưa tính năng **Range-over-Func** vào lõi ngôn ngữ cùng gói chuẩn `iter`, định nghĩa hai kiểu hàm iterator chuẩn:

```go
type Seq[V any] func(yield func(V) bool)
type Seq2[K, V any] func(yield func(K, V) bool)
```

Một iterator chuẩn Go là một **push iterator**: hàm lặp nhận vào callback `yield`. Mỗi khi sinh ra một phần tử, nó gọi `yield(v)`. Nếu người dùng thực hiện `break`, `return` hoặc `goto` ra khỏi vòng `for v := range seq`, hàm `yield` (do trình biên dịch tự sinh) sẽ trả về `false` để iterator dọn dẹp tài nguyên (`defer`) và dừng lại ngay lập tức. Khi cần duyệt đồng thời hai chuỗi (ví dụ hàm `Zip` hai iterator), gói `iter` cung cấp `iter.Pull(seq)` để chuyển đổi push iterator thành pull iterator (`next, stop := iter.Pull(seq)`).

:::concept Trình biên dịch hạ bậc `for-range` và Coroutine nội bộ `iter.Pull`
Khi biên dịch `for k, v := range seq`, trình biên dịch Go không tạo goroutine mới mà biến đổi thân vòng lặp thành một closure `yield` truyền trực tiếp vào `seq`, theo dõi trạng thái thoát (`break`, `continue`, `return`, `defer` của hàm ngoài) bằng một máy trạng thái (state machine) nhẹ. Nếu thân hàm đủ nhỏ, trình biên dịch có thể inline cả `seq` lẫn `yield` để đạt hiệu năng tiệm cận vòng lặp mảng thuần. Ngược lại, `iter.Pull` sử dụng cơ chế **stackful coroutine** nội bộ mới (`runtime.newcoro` / `runtime.coroswitch`) — dùng chung stack nhỏ như goroutine nhưng chuyển ngữ cảnh trực tiếp 1-1 trên cùng OS thread `M` mà không đi qua hàng đợi của bộ lập lịch GMP, giảm mạnh độ trễ so với dùng channel.
:::

```go
package iterators

import "iter"

// Push iterator sinh dãy Fibonacci với hỗ trợ dừng sớm an toàn
func Fib(limit int) iter.Seq[int] {
	return func(yield func(int) bool) {
		a, b := 0, 1
		for a <= limit {
			if !yield(a) {
				return // Người gọi đã break hoặc return
			}
			a, b = b, a+b
		}
	}
}

// Dùng iter.Pull để ghép cặp (Zip) hai push iterator bất kỳ
func Zip[A, B any](seqA iter.Seq[A], seqB iter.Seq[B]) iter.Seq2[A, B] {
	return func(yield func(A, B) bool) {
		nextA, stopA := iter.Pull(seqA)
		defer stopA() // Bắt buộc gọi stop để giải phóng coroutine nếu dừng sớm
		nextB, stopB := iter.Pull(seqB)
		defer stopB()

		for {
			a, okA := nextA()
			b, okB := nextB()
			if !okA || !okB || !yield(a, b) {
				return
			}
		}
	}
}
```

## 4. Gói `unique` (Go 1.23) và `weak.Pointer` (Go 1.24)

Một bài toán kinh điển trong các ứng dụng mạng và biên dịch (như lưu hàng triệu địa chỉ IP `netip.Addr`, tên miền, hoặc nhãn Prometheus) là trùng lặp dữ liệu (string/value interning). Trước đây, xây dựng bảng interning bằng `sync.Map` rất dễ gây rò rỉ bộ nhớ vĩnh viễn vì map giữ tham chiếu mạnh (strong reference) khiến GC không bao giờ thu hồi được các giá trị đã hết sử dụng.

Go 1.23 giới thiệu gói **`unique`** với kiểu `unique.Handle[T comparable]`, và Go 1.24 công khai nền tảng bên dưới nó là gói **`weak`** (`weak.Pointer[T]`):
- `h := unique.Make(val)` chuẩn hóa (canonicalize) mọi giá trị `comparable` thành một handle duy nhất có kích thước đúng 1 con trỏ (8 byte trên 64-bit).
- So sánh `h1 == h2` giảm từ so sánh sâu O(N) xuống so sánh hai con trỏ O(1).
- Quan trọng hơn, bảng toàn cục nội bộ của `unique` lưu giữ giá trị thông qua **weak pointer** kết hợp `runtime.AddCleanup` (thay thế an toàn hơn cho `runtime.SetFinalizer` từ Go 1.24). Khi không còn `Handle[T]` nào trỏ tới giá trị đó, GC tự động thu hồi cả đối tượng gốc lẫn mục tương ứng trong bảng interning mà không gây rò rỉ bộ nhớ hay chu kỳ tham chiếu chết.

```go
package interning

import (
	"unique"
	"weak"
)

type MetricLabel struct {
	Service string
	Region  string
}

// Hai struct giống hệt nhau trỏ về cùng một địa chỉ canonical
func SameLabel(a, b MetricLabel) bool {
	ha := unique.Make(a)
	hb := unique.Make(b)
	return ha == hb // So sánh con trỏ O(1), không so sánh từng byte chuỗi
}

// Cache không cản trở GC thu hồi bằng weak.Pointer (Go 1.24)
type WeakCache[T any] struct {
	entry weak.Pointer[T]
}

func (c *WeakCache[T]) Store(v *T) {
	c.entry = weak.Make(v)
}

func (c *WeakCache[T]) Load() *T {
	return c.entry.Value() // Trả về nil nếu GC đã thu hồi đối tượng
}
```

## 5. Bẫy Thiết kế Kinh điển: Typed-Nil Interface và Functional Options

Trong thực tế sản xuất, bẫy tinh vi nhất gắn liền với hệ thống interface của Go là **Typed-Nil Interface Footgun**. Một giá trị interface trong runtime được biểu diễn bởi cặp 2 word `(type_descriptor, data_pointer)`. Interface chỉ bằng `nil` khi **cả hai trường đều bằng nil**. Nếu một hàm trả về kiểu giao diện `error`, nhưng bên trong lại trả về một biến con trỏ cụ thể mang giá trị `nil` (ví dụ `var err *ValidationError = nil; return err`), trình biên dịch sẽ đóng gói nó thành interface `(*ValidationError, nil)`. Khi hàm gọi kiểm tra `if err != nil`, biểu thức này trả về **`true`** — kích hoạt luồng xử lý lỗi dù không hề có lỗi nào xảy ra, và thường kéo theo `panic: nil pointer dereference` khi gọi `err.Error()`.

Quy tắc bất di bất dịch trong Go là: khi hàm có kiểu trả về là `error` (hoặc bất kỳ interface nào), **luôn trả về `nil` tường minh**, không bao giờ trả về một biến kiểu con trỏ cụ thể đang mang giá trị `nil`.

Cuối cùng, do Go cố tình không hỗ trợ tham số mặc định (default arguments) và nạp chồng hàm (function overloading), cộng đồng Go chuẩn hóa hai idiom khởi tạo cấu trúc phức tạp:
1. **Config Struct với Zero-Value hợp lệ**: Đơn giản, không cấp phát closure, phù hợp khi các tùy chọn là dữ liệu thuần (`http.Server{Addr: ":8080"}`).
2. **Functional Options (`type Option func(*Config)`)**: Cung cấp API mở rộng được theo thời gian mà không phá vỡ tương thích ngược, giấu kín cấu trúc cấu hình nội bộ và cho phép kiểm tra hợp lệ từng tùy chọn trước khi khởi tạo tài nguyên.

Sự kết hợp giữa structural interfaces, composition, push/pull iterators và canonical handles tạo nên một phong cách lập trình nhất quán: ưu tiên tính tường minh của luồng điều khiển và vòng đời dữ liệu hơn là phép màu trừu tượng ẩn sau cú pháp.
