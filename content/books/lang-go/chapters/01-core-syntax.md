# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Go được thiết kế tại Google với mục tiêu tối thượng là tốc độ biên dịch tuyến tính, khả năng đọc hiểu đồng nhất trên kho mã hàng trăm triệu dòng và mô hình thực thi gần sát phần cứng mà không gánh chi phí phức tạp của C++. Toàn bộ ngôn ngữ chỉ sở hữu đúng 25 từ khóa, loại bỏ hoàn toàn tiền xử lý macro, kế thừa lớp, nạp chồng toán tử và ép kiểu ngầm định. Sự tối giản cú pháp này không đồng nghĩa với nghèo nàn ngữ nghĩa; trái lại, nó buộc lập trình viên phải nhìn thấy rõ chi phí cấp phát, sao chép dữ liệu và cấu trúc bộ nhớ ngay tại điểm viết mã.

## 1. Khai báo, Zero Values và Hằng số không định kiểu

Mọi biến trong Go đều được khởi tạo tường minh hoặc mặc định nhận **zero value** (giá trị không) xác định tại thời điểm biên dịch: `0` cho kiểu số, `false` cho `bool`, `""` cho `string`, và `nil` cho con trỏ, slice, map, channel, function và interface. Không tồn tại khái niệm bộ nhớ rác chưa khởi tạo (uninitialized memory) như trong C/C++. Thiết kế này cho phép định nghĩa các kiểu dữ liệu hữu dụng ngay ở trạng thái zero value (như `sync.Mutex` hay `bytes.Buffer`) mà không cần hàm khởi tạo (`constructor`).

Go phân biệt rạch ròi giữa khai báo `var` (có thể dùng ở cấp package hoặc hàm) và khai báo ngắn `:=` (chỉ dùng trong thân hàm). Đặc biệt, Go không có từ khóa `immutable` hay `const` cho biến runtime như `const` của C++ hay `let` mặc định của Rust. Từ khóa `const` trong Go chỉ dành cho **hằng số thời điểm biên dịch** (compile-time constants) thuộc kiểu cơ sở (boolean, rune, số nguyên, số thực, số phức, chuỗi). Điểm tinh tế là hằng số không định kiểu (untyped constants) có độ chính xác tùy ý (arbitrary precision — tối thiểu 256 bit trong trình biên dịch `gc`), chỉ co về kiểu cụ thể khi tham gia biểu thức hoặc phép gán.

```go
package syntax

import "math"

// Hằng số không định kiểu có độ chính xác cao tại compile-time
const (
	BigShift   = 1 << 100              // Vượt xa uint64, vẫn hợp lệ nếu không gán vào int
	SmallShift = BigShift >> 99        // Rút gọn còn 2 tại compile-time
	PiApprox   = 3.141592653589793238462643383279
)

// Enum idiomatic dùng iota với bitmask
type Perm uint8

const (
	PermRead Perm = 1 << iota // 1 (001)
	PermWrite                 // 2 (010)
	PermExec                  // 4 (100)
	PermAll = PermRead | PermWrite | PermExec
)

func DemoDeclarations() (int, float64) {
	var zeroInt int             // Luôn bằng 0, trình biên dịch zero-fill vùng nhớ
	ratio := float64(SmallShift) / math.Pi
	_ = zeroInt                 // Biến không dùng là lỗi biên dịch, dùng _ để hủy tường minh
	return SmallShift, ratio
}
```

## 2. Hệ kiểu tĩnh, Con trỏ an toàn và Struct

Go sử dụng hệ kiểu tĩnh nghiêm ngặt (strict static typing) và hoàn toàn không cho phép chuyển đổi ngầm định giữa các kiểu số khác nhau (ngay cả giữa `int` và `int64` trên kiến trúc 64-bit, hoặc giữa kiểu cơ sở và kiểu định danh `type UserID int64`). Tuy nhiên, Go có hai cơ chế tạo tên kiểu khác biệt rõ rệt:

- **Type Definition** (`type Meter float64`): Tạo một kiểu hoàn toàn mới, có tập phương thức (method set) riêng và không thể gán trực tiếp từ `float64` mà không ép kiểu tường minh.
- **Type Alias** (`type Byte = uint8`): Chỉ là bí danh đồng nhất hoàn toàn với kiểu gốc; từ Go 1.24, ngôn ngữ hỗ trợ đầy đủ **Generic Type Aliases** (`type Set[T comparable] = map[T]struct{}`), giải quyết triệt để bài toán tái cấu trúc gói lớn giữa các module.

Go cung cấp con trỏ (`*T`, toán tử `&` lấy địa chỉ và `*` giải tham chiếu) nhưng **cấm tuyệt đối số học con trỏ** (pointer arithmetic) ngoài gói `unsafe`. Nhờ đó, bộ thu gom rác (GC) luôn theo dõi chính xác mọi tham chiếu sống, và việc trả về địa chỉ của biến cục bộ từ một hàm là hoàn toàn an toàn — trình biên dịch tự động phân tích thoát (Escape Analysis) để đẩy biến đó lên Heap thay vì để treo con trỏ (dangling pointer).

Mọi kiểu dữ liệu trong Go đều truyền theo **giá trị (pass-by-value)**. Ngay cả khi bạn truyền một struct lớn hay mảng cố định `[1024]byte` vào hàm, toàn bộ vùng nhớ đó sẽ bị sao chép theo từng byte trừ khi truyền con trỏ `*T`.

:::concept Ngữ nghĩa Giá trị (Value Semantics) và Ảo giác Kiểu Tham chiếu
Một hiểu lầm phổ biến cho rằng slice, map và channel là "kiểu tham chiếu" (reference types) theo nghĩa C++. Thực tế, Go **chỉ có truyền theo giá trị**. Slice là một struct header 24-byte (`Data uintptr`, `Len int`, `Cap int`); map và channel thực chất là con trỏ ngầm trỏ tới cấu trúc runtime (`*runtime.hmap` / `*maps.Map` và `*runtime.hchan`). Khi truyền slice vào hàm, header 24-byte được sao chép theo giá trị: sửa phần tử `s[i]` tác động lên mảng nền dùng chung, nhưng `append` làm thay đổi `Len` hoặc cấp phát lại mảng nền mới sẽ không phản ánh ra biến slice ở hàm gọi trừ khi trả về slice mới.
:::

## 3. Chuỗi UTF-8, Slice 24-byte và SwissTable Map (Go 1.24)

**Chuỗi (`string`)** trong Go là một descriptor 16-byte gồm con trỏ tới mảng byte bất biến và độ dài tính theo byte (`len(s)`). Mã nguồn Go bắt buộc mã hóa UTF-8, và chuỗi lưu trữ dãy byte tùy ý (thường là UTF-8). Truy cập chỉ số `s[i]` trả về `byte` (`uint8`) trong thời gian O(1), còn duyệt bằng `for idx, r := range s` sẽ tự động giải mã từng Unicode code point thành `rune` (`int32`).

**Slice (`[]T`)** là cấu trúc dữ liệu xương sống của Go, tách biệt kích thước logic (`len`) khỏi sức chứa vật lý (`cap`) của mảng nền (backing array). Hai cạm bẫy hiệu năng cốt lõi mà kỹ sư hệ thống phải kiểm soát khi làm việc với slice là:

1. **Cắt slice giữ lại mảng nền (Memory Retention Leak)**: Tạo sub-slice `small := huge[:10]` khiến toàn bộ mảng `huge` hàng chục MB không thể được GC thu hồi chừng nào `small` còn sống. Giải pháp chuẩn là sao chép bằng `slices.Clone(huge[:10])` hoặc cấp phát mới.
2. **Ghi đè chéo qua `append` (Aliasing Mutation)**: Nếu `sub := base[:3]` có `cap(sub) > 3`, lời gọi `append(sub, x)` sẽ ghi đè trực tiếp vào `base[3]`. Để khóa sức chứa, Go cung cấp cú pháp **full slice expression** ba chỉ số `base[low:high:max]`, ép `cap = max - low` để buộc `append` cấp phát mảng mới.

**Map (`map[K]V`)** yêu cầu khóa `K` thỏa mãn ràng buộc `comparable` (hỗ trợ `==` và `!=`). Bắt đầu từ **Go 1.24**, runtime thay thế hoàn toàn cấu trúc bucket dây chuyền cũ bằng kiến trúc **SwissTable** (`internal/runtime/maps`), sử dụng mảng nhóm 8 khe liên tiếp kèm thanh ghi điều khiển 8-byte cho phép dò tìm khóa song song kiểu SWAR/SIMD, cải thiện rõ rệt tính cục bộ cache (CPU cache locality) và tốc độ tra cứu. Ngoài ra, Go vẫn giữ quy tắc **ngẫu nhiên hóa thứ tự duyệt map** khi dùng `for k, v := range m` để ngăn mã nguồn phụ thuộc vào hàm băm nội bộ.

```go
package structures

import (
	"maps"
	"slices"
)

func SafeSliceAndMapOps(raw []byte, counts map[string]int) ([]byte, []string) {
	// 1. Dùng 3-index slicing để khóa capacity, ngăn append ghi đè mảng gốc
	header := raw[0:4:4]
	// Clone để cắt đứt tham chiếu tới mảng raw kích thước lớn
	detached := slices.Clone(header)

	// 2. Pre-allocate map với hint sức chứa để tránh rehash liên tục
	filtered := make(map[string]int, len(counts))
	for k, v := range counts {
		if v > 0 {
			filtered[k] = v
		}
	}

	// 3. Go 1.23+ kết hợp slices.Sorted và maps.Keys (trả về iter.Seq[string])
	sortedKeys := slices.Sorted(maps.Keys(filtered))
	return detached, sortedKeys
}
```

## 4. Luồng Điều khiển và Vòng lặp Hiện đại (Go 1.22+)

Go hợp nhất mọi cấu trúc lặp (`while`, `do-while`, `for-each`, C-style `for`) vào một từ khóa duy nhất là `for`. Các khối điều kiện `if` và `switch` hỗ trợ **khởi tạo cục bộ** (`if err := fn(); err != nil`), giới hạn phạm vi biến ngay trong nhánh điều kiện và nhánh `else`.

Khác với C/Java, câu lệnh `switch` trong Go **không tự động fall-through** (không cần viết `break` ở cuối mỗi nhánh); lập trình viên phải ghi tường minh từ khóa `fallthrough` nếu muốn rơi xuống nhánh kế tiếp. Ngoài `switch` theo giá trị và `switch` không biểu thức (thay thế chuỗi `if-else if` dài), Go còn có **Type Switch** (`switch v := x.(type)`) để rẽ nhánh an toàn theo kiểu động bên trong một interface.

Một thay đổi ngữ nghĩa mang tính lịch sử từ **Go 1.22** là sửa triệt để lỗi đóng gói biến vòng lặp (`loopvar`): mỗi lần lặp của vòng `for` nay tạo ra một bản sao biến lặp riêng biệt thay vì tái sử dụng cùng một địa chỉ bộ nhớ cho mọi vòng lặp — xóa sổ hàng loạt lỗi race condition tinh vi khi khởi chạy goroutine hoặc lưu closure trong vòng lặp. Đồng thời, Go 1.22 bổ sung cú pháp `for i := range N` để lặp số nguyên từ `0` đến `N-1`.

## 5. Hàm đa trị, Closure, Defer và Generics (Go 1.18 → 1.24)

Hàm trong Go là giá trị hạng nhất (first-class citizens), hỗ trợ trả về nhiều giá trị cùng lúc (nền tảng của idiom `(result, error)`) và biến trả về có tên (named return values). Từ khóa `defer` đẩy một lời gọi hàm vào ngăn xếp LIFO của frame hiện tại để thực thi ngay trước khi hàm trả về (kể cả khi xảy ra `panic`); lưu ý quan trọng là **các đối số của hàm `defer` được định giá ngay tại thời điểm lệnh `defer` chạy**, không phải lúc hàm kết thúc.

**Generics** (ra mắt từ Go 1.18 và hoàn thiện qua 1.23–1.24) sử dụng cơ chế **Type Parameters** kết hợp **Type Constraints** định nghĩa bằng interface (bao gồm union types `~int | ~float64`, trong đó toán tử `~` khớp với mọi kiểu định danh có kiểu nền là `int` hoặc `float64`). Điểm đáng chú ý về thiết kế là Go **không cho phép phương thức (method) có tham số kiểu riêng** tách rời khỏi receiver — hạn chế có chủ đích để giữ bảng phương thức (itab) của interface có thể quyết định tại runtime mà không cần JIT monomorphization động.

```go
package generics

import "cmp"

// Generic Type Alias chính thức hỗ trợ đầy đủ từ Go 1.24
type OrderedMap[K cmp.Ordered, V any] = map[K]V

// Constraint dùng toán tử ~ (underlying type) để chấp nhận cả type UserID int64
type Numeric interface {
	~int | ~int64 | ~float64
}

// Hàm generic kết hợp closure và hàm đa trị trả về
func Reduce[T any, R Numeric](items []T, init R, fn func(acc R, item T) R) (res R, count int) {
	res = init
	for _, it := range items {
		res = fn(res, it)
		count++
	}
	return res, count
}

// Type switch an toàn trên kiểu động interface (any == interface{})
func Classify(v any) string {
	switch x := v.(type) {
	case nil:
		return "untyped-nil"
	case int, int64:
		return "integer"
	case string:
		if len(x) == 0 {
			return "empty-string"
		}
		return "string"
	default:
		return "other"
	}
}
```

Tổng thể, cú pháp cốt lõi của Go phản ánh triết lý kỹ thuật hệ thống thực dụng: đánh đổi sự ngắn gọn biểu đạt ở mức cú pháp để đổi lấy khả năng dự đoán trực tiếp về chi phí máy tính, độ ổn định của đồ thị phụ thuộc và tốc độ biên dịch vượt trội trên các dự án quy mô công nghiệp.
