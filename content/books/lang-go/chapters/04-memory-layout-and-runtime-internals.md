# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để tối ưu hiệu năng Go ở mức kỹ sư hệ thống, việc đọc cú pháp bề mặt là không đủ: mọi cấu trúc ngôn ngữ — từ khai báo biến, truyền tham số, đóng gói interface, tới thao tác slice/map — đều ánh xạ trực tiếp vào bố cục byte trong bộ nhớ và hành vi của bộ cấp phát cùng bộ thu gom rác (GC). Khác với các ngôn ngữ VM như JVM hay CLR, Go biên dịch tĩnh trước khi chạy (AOT) thành mã máy native, nhúng trực tiếp một runtime gọn nhẹ (scheduler, allocator, tricolor GC, netpoller) vào từng tệp nhị phân.

## 1. Stack vs Heap & Escape Analysis (Phân tích Thoát)

Trong C/C++, vị trí cấp phát bộ nhớ do lập trình viên quyết định tường minh (biến cục bộ trên Stack, `malloc`/`new` trên Heap). Ngược lại, đặc tả ngôn ngữ Go hoàn toàn không quy định biến nằm ở đâu; quyết định đó thuộc về pha **Escape Analysis** (Phân tích Thoát) ở bước biên dịch tĩnh. Nếu trình biên dịch chứng minh được vòng đời của một biến không bao giờ vượt ra ngoài stack frame của hàm hiện tại và kích thước đủ nhỏ, biến đó được cấp phát trên **Stack** với chi phí gần như bằng 0 (chỉ dịch chuyển con trỏ `SP` và không tạo gánh nặng cho GC). Ngược lại, biến "thoát" (**escapes to heap**) và được cấp phát qua `runtime.newobject`.

Năm nguyên nhân hàng đầu đẩy dữ liệu lên Heap trong thực chiến:
1. **Trả về con trỏ tới biến cục bộ** (`return &user`): biến cần sống lâu hơn stack frame của hàm tạo ra nó.
2. **Đóng gói vào Interface (`any`, `io.Reader`, `error`)**: Khi truyền giá trị vào một hàm nhận interface (điển hình như `fmt.Println(x)`), trừ khi trình biên dịch nội tuyến hóa (inline) được hoàn toàn hàm đích, giá trị `x` phải thoát lên Heap để có địa chỉ ổn định lưu vào trường `data` của cấu trúc interface.
3. **Closure bắt giữ biến (Closure Capture)**: Biến cục bộ bị tham chiếu bởi một closure thoát khỏi hàm hoặc chạy trên goroutine khác.
4. **Slice có kích thước không xác định tại compile-time hoặc vượt ngưỡng**: `make([]byte, n)` với `n` là biến runtime (không phải hằng số nhỏ hơn ngưỡng 64KB của trình biên dịch) sẽ cấp phát mảng nền trên Heap.
5. **Lưu con trỏ vào cấu trúc đã nằm trên Heap**: Gán con trỏ cục bộ vào trường của một struct, slice hoặc map đã thoát (ví dụ `sliceOfPtrs[0] = &local`).

Kỹ sư Go kiểm chứng trực tiếp quyết định của trình biên dịch bằng cờ `go build -gcflags='-m -m'`:

```go
package memlab

type Payload struct {
	ID   uint64
	Data [64]byte
}

// Không thoát: trả về giá trị (sao chép 72 byte qua stack/register), 0 heap alloc
func NewPayloadValue(id uint64) Payload {
	return Payload{ID: id}
}

// Thoát lên Heap: "moved to heap: p" vì con trỏ sống vượt stack frame
func NewPayloadPtr(id uint64) *Payload {
	p := Payload{ID: id}
	return &p
}

// Bẫy interface boxing: biến x thoát lên heap nếu hàm Print không inline được
func SinkInterface(v any) uintptr {
	// Giả lập ranh giới không thể inline (go:noinline)
	return 0
}
```

## 2. Bố cục Bộ nhớ: Alignment, Slice 24-byte, Interface và SwissTable Map

Trên kiến trúc 64-bit (`amd64`/`arm64`), trình biên dịch căn chỉnh (align) từng trường struct theo bội số kích thước của nó (tối đa 8 byte) để CPU đọc trong một chu kỳ bộ nhớ duy nhất. Việc sắp xếp thứ tự trường tùy tiện có thể làm phình kích thước struct lên 30–50% do các byte đệm (padding). Lưu ý một trường hợp đặc biệt của Go: kiểu rỗng `struct{}` có kích thước 0 byte (mọi con trỏ tới `struct{}` trên heap trỏ về cùng địa chỉ `runtime.zerobase`), nhưng nếu đặt `struct{}` làm **trường cuối cùng** của một struct không rỗng, trình biên dịch sẽ tự động chèn thêm 1 byte padding (làm tròn theo alignment) để tránh con trỏ trỏ tới trường cuối đó bị trôi sang địa chỉ của đối tượng kế tiếp trong Heap (gây lỗi giữ sống bộ nhớ cho GC).

Các kiểu tổng hợp cốt lõi của Go có bố cục vật lý cố định trên 64-bit như sau:

```text
+-------------------------------------------------------------------+
| 1. string (16 bytes)                                              |
|    [ Data *byte (8B) | Len int (8B) ]                             |
+-------------------------------------------------------------------+
| 2. slice []T (24 bytes)                                           |
|    [ Data *T (8B)    | Len int (8B) | Cap int (8B) ]              |
+-------------------------------------------------------------------+
| 3. iface — non-empty interface (16 bytes)                         |
|    [ tab *runtime.itab (8B) | data unsafe.Pointer (8B) ]          |
|      └─> itab: { inter *interfacetype, _type *_type,              |
|                  hash uint32, fun [1]uintptr (vtable phương thức) }|
+-------------------------------------------------------------------+
| 4. eface — empty interface `any` (16 bytes)                       |
|    [ _type *_type (8B) | data unsafe.Pointer (8B) ]               |
+-------------------------------------------------------------------+
```

Sự tách biệt giữa `tab` và `data` trong `iface` giải thích tận gốc tại sao dispatch phương thức qua interface chỉ tốn một lần giải tham chiếu bảng `itab.fun[idx]` (tương đương vtable của C++, nhưng được tính toán và cache lười tại runtime cho từng cặp `(Interface, ConcreteType)` thay vì gắn cố định vào từng đối tượng), và cũng là gốc rễ vật lý của bẫy **typed-nil interface** khi `tab != nil` nhưng `data == nil`.

Bước nhảy vọt kiến trúc lớn nhất về cấu trúc dữ liệu trong **Go 1.24** là thay thế hoàn toàn bộ bảng băm `hmap`/`bmap` truyền thống (dùng các bucket 8 phần tử nối đuôi bằng con trỏ overflow) bằng kiến trúc **SwissTable** (`internal/runtime/maps`):

```text
Go 1.24 SwissTable Map Layout (Extendible Hashing + Open Addressing):
  Map Header
    └─> directory []*table  (chia bảng lớn thành các sub-table <= 1024 phần tử)
          └─> table: mảng phẳng các group liên tiếp trong bộ nhớ
                ┌────────────────────────────────────────────────────┐
                │ Group (8 slots)                                    │
                │  ctrlGroup (8 bytes): [c0|c1|c2|c3|c4|c5|c6|c7]    │
                │    • 0x80 = Empty, 0xFE = Deleted,                 │
                │    • 0b0xxxxxxx = 7-bit H2 hash của khóa           │
                │  slots [8]struct{ key K; elem V }                  │
                └────────────────────────────────────────────────────┘
```

Thay vì so sánh từng khóa đầy đủ gây cache miss dày đặc như thiết kế cũ, SwissTable băm khóa thành 64-bit: 57 bit cao (H1) định vị nhóm khởi đầu, 7 bit thấp (H2) lưu vào thanh ghi điều khiển 8-byte `ctrlGroup`. Khi tra cứu, runtime nạp cả 8 byte `ctrlGroup` vào một thanh ghi 64-bit duy nhất và dùng phép toán bit song song (SWAR — SIMD Within A Register) để đối chiếu cùng lúc 8 khe chỉ trong vài lệnh máy. Chỉ khi trùng khớp H2 (xác suất dương tính giả dưới 1/128), CPU mới thực sự so sánh khóa `K`. Thêm vào đó, cơ chế **Extendible Hashing** chia map lớn thành các `table` độc lập tối đa 1024 phần tử giúp loại bỏ tình trạng tăng đột biến độ trễ khi rehash toàn cục và giảm phân mảnh bộ nhớ rõ rệt.

## 3. Pipeline Biên dịch AOT, ABI và GCShape Stenciling cho Generics

Trình biên dịch chuẩn `gc` đi qua 4 giai đoạn chính: Phân tích cú pháp & kiểm tra kiểu (Frontend AST) → Biến đổi IR (Escape Analysis, Inlining, Devirtualization) → Sinh biểu diễn **SSA** (Static Single Assignment với hơn 40 pha tối ưu như loại bỏ kiểm tra biên mảng BCE, loại bỏ mã chết, phân bổ thanh ghi) → Sinh mã máy native (kế thừa cú pháp Plan 9 assembler). Từ Go 1.17, Go chuyển từ truyền tham số qua stack sang quy ước gọi dựa trên thanh ghi (**`ABIInternal`** — dùng tới 9 thanh ghi nguyên và 15 thanh ghi dấu phẩy động trên `amd64`), giúp tăng tốc trung bình ~5–10% trên toàn hệ sinh thái.

Đối với **Generics**, Go không dùng hoàn toàn Type Erasure kiểu Java (vốn ép đóng gói mọi kiểu nguyên thủy lên Heap) cũng không dùng Full Monomorphization kiểu C++/Rust (vốn nhân bản mã máy cho mọi kiểu cụ thể làm chậm thời gian biên dịch và phình tệp nhị phân). Go chọn giải pháp lai độc đáo là **GCShape Stenciling + Dictionaries**:
- Hai kiểu có cùng "hình dạng GC" (GCShape — tức cùng kích thước, căn chỉnh và sơ đồ vị trí con trỏ; ví dụ mọi kiểu con trỏ `*User`, `*Order`, `*http.Request` đều chung một GCShape `go.shape.*uint8`) sẽ dùng chung **một bản mã máy duy nhất**.
- Các thông tin đặc thù của từng kiểu (như địa chỉ phương thức cụ thể, hàm băm, con trỏ `_type`) được truyền ngầm vào hàm generic thông qua một tham số ẩn là **Dictionary** (bảng tra cứu hằng số sinh tại compile-time).
- Đánh đổi: tốc độ biên dịch vẫn cực nhanh và binary nhỏ gọn, nhưng các lời gọi phương thức bên trong hàm generic trên kiểu con trỏ có thể phải đi qua tra cứu gián tiếp trong dictionary và khó được inline triệt để như Rust/C++.

```go
package layout

import (
	"fmt"
	"unsafe"
)

// Tốn 24 byte vì padding xen kẽ giữa bool (1B) -> 7B pad -> int64 (8B) -> bool (1B) -> 7B pad
type BadOrder struct {
	FlagA bool
	Count int64
	FlagB bool
}

// Chỉ tốn 16 byte nhờ gom trường lớn trước, trường nhỏ sau (tiết kiệm 33% RAM)
type GoodOrder struct {
	Count int64
	FlagA bool
	FlagB bool
}

func InspectSizes() {
	fmt.Printf("Bad=%dB, Good=%dB\n", unsafe.Sizeof(BadOrder{}), unsafe.Sizeof(GoodOrder{}))
}
```

## 4. Bộ cấp phát TCMalloc-Style, Concurrent Tricolor GC và `GOMEMLIMIT`

Hệ thống quản lý bộ nhớ của Go được xây dựng có chủ đích cho máy chủ độ trễ thấp (low-latency network servers), ưu tiên giữ thời gian tạm dừng **Stop-The-World (STW) dưới 100 micro giây** thay vì tối đa hóa thông lượng (throughput) thuần túy như các bộ GC phân thế hệ (generational compacting GC) của JVM.

**Bộ cấp phát (Allocator)** mô phỏng thiết kế phân tầng của TCMalloc:
- Đối tượng nhỏ (≤ 32KB) được phân vào ~67 lớp kích thước (**size classes**) cố định (8B, 16B, 24B, ..., 32KB) để tránh phân mảnh ngoài quá mức.
- Mỗi bộ xử lý logic `P` sở hữu một bộ đệm cục bộ **`mcache`** hoàn toàn **không khóa (lock-free)** cho từng size class, chia riêng làm hai loại span: **`scan`** (chứa con trỏ, GC phải quét) và **`noscan`** (chỉ chứa dữ liệu thuần như `[]byte`, `[]int64` — GC bỏ qua hoàn toàn không bao giờ mở ra quét!).
- Khi `mcache` cạn, nó lấy thêm `mspan` (các khối trang 8KB) từ **`mcentral`** (khóa theo từng size class), và cuối cùng mới xin bộ nhớ lớn từ **`mheap`** / hệ điều hành qua `mmap`.

**Bộ thu gom rác (GC)** của Go là **Concurrent, Tricolor, Mark-and-Sweep, Non-Compacting (Không di chuyển đối tượng)**:

:::concept Hybrid Write Barrier và Pacing + Mark Assist trong Go GC
Chu kỳ GC của Go gồm 4 pha, trong đó chỉ hai mốc chuyển pha cần STW cực ngắn (thường 10–50 µs):
1. **Sweep Termination (STW)**: Hoàn tất dọn dẹp chu kỳ cũ và bật **Hybrid Write Barrier** (kết hợp Dijkstra insertion barrier + Yuasa deletion barrier). Nhờ barrier lai này, mọi con trỏ mới ghi vào heap và mọi con trỏ bị ghi đè đều được tô màu Xám (Gray), giúp GC **không bao giờ phải dừng STW lần hai để quét lại stack của hàng chục nghìn goroutine**.
2. **Concurrent Mark**: Các worker GC chạy song song với ứng dụng (chiếm mặc định ~25% CPU) để tô màu đồ thị đối tượng (Trắng = chưa thăm, Xám = chờ quét con, Đen = đã quét xong). Nếu một goroutine ứng dụng cấp phát bộ nhớ nhanh hơn tốc độ đánh dấu của GC, bộ điều phối **Pacer** sẽ kích hoạt **Mark Assist**: ép chính goroutine đó tạm dừng cấp phát để thực hiện một phần công việc đánh dấu "trả nợ" trước khi được cấp phát tiếp — đây là nguyên nhân chính gây gai độ trễ p99 chứ không phải STW!
3. **Mark Termination (STW)**: Tắt Write Barrier, tính toán mục tiêu heap cho chu kỳ kế tiếp.
4. **Concurrent Sweep**: Thu hồi lười các đối tượng màu Trắng ngay trên nền hoặc lúc có yêu cầu cấp phát mới. Vì Go **không nén/di chuyển (non-compacting)** đối tượng, con trỏ trên stack/heap không bao giờ đổi địa chỉ trong suốt vòng đời đối tượng (trừ lúc tăng trưởng stack goroutine).
:::

Về kiểm soát bộ nhớ trong môi trường container (Kubernetes/Docker), trước Go 1.19 kỹ sư chỉ có tham số `GOGC` (mặc định 100 — chạy GC khi heap tăng gấp đôi so với lượng dữ liệu sống chu kỳ trước), rất dễ gây lỗi OOMKilled khi có đột biến lưu lượng. Từ Go 1.19+, **`GOMEMLIMIT`** (ví dụ đặt bằng 85–90% cgroup memory limit, kết hợp `GOGC=100` hoặc thậm chí `GOGC=off`) thiết lập một giới hạn mềm cho tổng bộ nhớ Go runtime quản lý: khi tiến sát ngưỡng, GC tự động tăng tần suất thu gom để ngăn OOM. Để chống vòng xoáy tử thần (GC thrashing — đốt 100% CPU chạy GC liên tục khi live heap chạm trần), runtime tích hợp một van an toàn giới hạn CPU dành cho GC tối đa ở mức 50% trong cửa sổ thời gian trượt, chấp nhận vượt mềm `GOMEMLIMIT` thay vì làm treo chết tiến trình.
