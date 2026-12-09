# Chương 0: Cẩm nang Cú pháp Thực tế Go — Từ Số 0 đến Tự viết Chương trình

Go (Golang, chuẩn 1.23–1.24+) được thiết kế để mã nguồn dễ đọc ngay từ cái nhìn đầu tiên, biên dịch cực nhanh ra một tệp thực thi duy nhất và loại bỏ các cơ chế ngầm định phức tạp. Với người mới bắt đầu, Go chỉ có 25 từ khóa cần nhớ. Với lập trình viên chuyển từ Python, JS, Java hay C++, chương này chỉ thẳng các điểm khác biệt thực hành — `:=`, vòng lặp duy nhất `for`, hàm trả về nhiều giá trị, `error` thay cho `try/catch` — trước khi đi vào phần nội tại ở Chương 1–6.

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Tạo thư mục dự án, khởi tạo mô-đun `go.mod`, viết mã vào `main.go`, rồi chạy thử bằng `go run` hoặc đóng gói thành tệp chạy độc lập bằng `go build`:

```bash
mkdir hello-go
cd hello-go
go mod init hello-go
go run main.go
go build -o app main.go
```

Dùng `go fmt ./...` để Go tự căn lề chuẩn trên mọi tệp. Dưới đây là chương trình tối thiểu có comment, nhập từ bàn phím và xuất có định dạng:

```go
// Tên gói "main" bắt buộc có để tạo chương trình chạy trực tiếp
package main

/*
Khối import nạp thư viện chuẩn:
- "bufio", "os", "strings": đọc trọn dòng từ bàn phím
- "fmt": nhập/xuất có định dạng
*/
import (
	"bufio"
	"fmt"
	"os"
	"strings"
)

func main() {
	fmt.Println("Xin chào Go! Nhập tên của bạn:") // Tự xuống dòng

	scanner := bufio.NewScanner(os.Stdin)
	var name string
	if scanner.Scan() {
		name = strings.TrimSpace(scanner.Text())
	}
	if name == "" {
		name = "Bạn mới"
	}

	lessons, hours := 7, 2.5
	fmt.Printf("Chào %s! Học %d mục trong %.1f giờ (hours: %T).\n",
		name, lessons, hours, hours)
}
```

Giải thích từng ký hiệu:
- `package main`: Mọi tệp `.go` đều thuộc một gói ở dòng đầu; tên `main` báo hiệu đây là chương trình thực thi (không phải thư viện).
- `import (...)`: Nạp thư viện chuẩn; thư viện không dùng sẽ báo lỗi biên dịch ngay.
- `func main() { ... }`: Điểm khởi chạy duy nhất. Dấu `{` **bắt buộc** đặt cùng dòng với `func main()` (do Go tự chèn dấu chấm phẩy ngầm ở cuối dòng).
- Comment: `//` cho một dòng; `/* ... */` cho nhiều dòng.
- Nhập/Xuất: `fmt.Println` (in + xuống dòng), `fmt.Printf` (`%s` chuỗi, `%d` số nguyên, `%.1f` số thực, `%v` mọi kiểu, `%T` tên kiểu, `\n` xuống dòng). `bufio.NewScanner(os.Stdin)` đọc cả dòng có dấu cách; cần đọc nhanh một từ/số thì dùng `fmt.Scanln(&bien)` (dấu `&` cho phép hàm ghi vào biến).

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Go kiểm tra kiểu tĩnh chặt chẽ và có hai cách khai báo biến cùng từ khóa hằng `const`:
- **`var ten Kieu = giaTri`**: Dùng được cả ngoài hàm lẫn trong hàm. Nếu không gán giá trị, Go tự gán **zero value** an toàn: `0` (số), `false` (`bool`), `""` (`string`), `nil` (con trỏ `*T`, slice, map). Các kiểu cơ bản không bao giờ là `nil`.
- **`ten := giaTri`**: Khai báo ngắn tự suy luận kiểu — **chỉ dùng trong hàm**. Go cấm biến cục bộ thừa (gán vào `_` nếu cố tình bỏ qua).
- **`const` & `iota`**: Hằng số cố định lúc biên dịch; `iota` tự tăng `0, 1, 2...` để làm enum.

Go **không ép kiểu ngầm định**: phải chuyển tường minh như `float64(age)`, và dùng gói `strconv` để đổi qua lại giữa số và chuỗi. Chuỗi nằm trong `"..."` (chuẩn) hoặc `` `...` `` (raw nhiều dòng); ký tự Unicode đơn đặt trong nháy đơn `'...'` thuộc kiểu `rune`.

```go
package main

import (
	"fmt"
	"strconv"
)

const AppName = "GoStarter"

const (
	StatusPending = iota // 0
	StatusRunning        // 1
	StatusDone           // 2
)

func main() {
	var zeroNum int        // 0
	var zeroFlag bool      // false
	var zeroText string    // ""
	var optScore *int      // nil

	userName := "Minh"     // string
	age := 24              // int
	gpa := 3.75            // float64
	isActive := true       // bool
	grade := 'Đ'           // rune (ký tự Unicode)
	bio := `Dòng 1: Học Go
Dòng 2: Chuỗi raw giữ nguyên xuống dòng`

	// Ép kiểu tường minh khi tính toán khác kiểu
	totalScore := float64(age) + gpa + 1.5

	// Đổi số <-> chuỗi qua strconv
	ageStr := strconv.Itoa(age)
	year, err := strconv.Atoi("2026")
	if err != nil {
		fmt.Println("Số không hợp lệ:", err)
	}

	fmt.Println(AppName, StatusRunning, zeroNum, zeroFlag, zeroText, optScore)
	fmt.Printf("%s | %s tuổi | %c | %.2f | Năm %d | Active: %t\n",
		userName, ageStr, grade, totalScore, year, isActive)
	fmt.Println(bio)
}
```

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

Quy tắc toán tử quan trọng trong Go:
- Số học `+ - * / %`: phép chia nguyên `7 / 2` cho `3`; muốn chia thực hãy ép `float64(7) / 2`.
- So sánh & logic `== != < <= > >= && || !`: biểu thức điều kiện **phải** trả về `bool` (không dùng số `0` thay `false`).
- Tăng/giảm `++`, `--`: là **câu lệnh độc lập**, không thể viết `x := i++` hay `++i`. Go cũng không có toán tử 3 ngôi `a ? b : c`.

Điều kiện và vòng lặp:
- **`if / else`**: Không bọc điều kiện trong `(...)`, bắt buộc có `{ ... }`. Hỗ trợ khởi tạo biến cục bộ trước `;` (`if rem := n % 2; rem == 0`).
- **`switch`**: Tự kết thúc sau mỗi `case` (**không cần `break`**); gom nhiều giá trị bằng dấu phẩy (`case "T7", "CN":`), hoặc viết `switch { case score >= 80: ... }` thay chuỗi `if/else if`.
- **Duy nhất từ khóa `for`** cho mọi vòng lặp: (1) `for i := 0; i < n; i++` khi đếm bước; (2) `for cond` thay `while`; (3) `for { ... }` lặp vô hạn thoát bằng `break`; (4) `for i, v := range s` duyệt tập hợp (hoặc `for i := range 3` từ Go 1.22+). Dùng `continue` để nhảy sang lượt sau.

```go
package main

import "fmt"

func main() {
	a, b := 7, 2
	fmt.Printf("Chia nguyên: %d | Chia thực: %.2f\n", a/b, float64(a)/float64(b))

	score := 82
	if bonus := 5; score+bonus >= 85 {
		fmt.Println("Giỏi (đã cộng thưởng)")
	} else if score >= 65 {
		fmt.Println("Khá")
	} else {
		fmt.Println("Cần cố gắng")
	}

	day := "T7"
	switch day {
	case "T2", "T3", "T4", "T5", "T6":
		fmt.Println("Ngày làm việc")
	case "T7", "CN":
		fmt.Println("Cuối tuần!")
	default:
		fmt.Println("Không rõ")
	}

	for i := 1; i <= 5; i++ {
		if i == 3 {
			continue
		}
		if i == 5 {
			break
		}
		fmt.Print(i, " ")
	}
	fmt.Println()

	n := 3
	for n > 0 { // Kiểu while
		n--
	}
	for step := range 3 { // Go 1.22+: 0, 1, 2
		fmt.Printf("Bước %d ", step)
	}
	fmt.Println()
}
```

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hàm khai báo với `func ten(a, b int) KieuTraVe { ... }` (kiểu đặt **sau** tên tham số, cùng kiểu viết gộp được).
- **Trả về nhiều giá trị**: Go hỗ trợ trả về `(ketQua, error)` hoặc đặt tên sẵn `(area, perimeter float64)`.
- **Không tham số mặc định, không nạp chồng tên**: Thay bằng tên hàm rõ nghĩa (`NewClientWithTimeout`), truyền `struct` cấu hình, hoặc tham số biến thiên `...T` (variadic — nhận số lượng đối số tùy ý).
- **Hàm ẩn danh & Closure**: Hàm có thể gán vào biến và hàm con giữ được trạng thái biến của hàm cha.

```go
package main

import (
	"errors"
	"fmt"
)

func rectangleStats(w, h float64) (area, perimeter float64) {
	return w * h, 2 * (w + h)
}

func safeDivide(a, b float64) (float64, error) {
	if b == 0 {
		return 0, errors.New("không thể chia cho 0")
	}
	return a / b, nil
}

func sumAll(nums ...int) int {
	total := 0
	for _, v := range nums {
		total += v
	}
	return total
}

func makeCounter(start int) func() int {
	count := start
	return func() int {
		count++
		return count
	}
}

func main() {
	area, peri := rectangleStats(4, 5)
	fmt.Printf("Diện tích: %.1f | Chu vi: %.1f\n", area, peri)

	if res, err := safeDivide(10, 4); err == nil {
		fmt.Printf("10 / 4 = %.2f\n", res)
	}
	fmt.Println("Tổng:", sumAll(10, 20, 30))

	double := func(x int) int { return x * 2 }
	nextID := makeCounter(100)
	fmt.Println("Nhân đôi:", double(7), "| ID:", nextID(), nextID())
}
```

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

- **Slice (`[]T`)**: Danh sách động (thay thế mảng cố định `[N]T` trong 99% trường hợp). Thêm bằng `s = append(s, x)` (bắt buộc gán lại), xóa vị trí `i` bằng `slices.Delete(s, i, i+1)` (Go 1.21+).
- **Map (`map[K]V`)**: Từ điển khóa-giá trị; luôn khởi tạo bằng `make(map[K]V)` hoặc `{}` trước khi gán (ghi vào map `nil` gây crash). Đọc an toàn bằng mẫu **comma-ok** `val, ok := m[k]`; xóa bằng `delete(m, k)`.
- **Set & Struct**: Go không có kiểu `set` hay `tuple` riêng — dùng `map[T]bool` (hoặc `map[T]struct{}`) làm tập hợp không trùng, và dùng `struct` để gom nhiều trường khác kiểu.
- **Chuỗi (`strings` & `unicode/utf8`)**: Dùng `TrimSpace`, `Split`, `Join`, `Contains`, `ReplaceAll`. Chú ý: `len("Phở")` đếm byte (`5`), còn `utf8.RuneCountInString("Phở")` mới đếm đúng ký tự tiếng Việt (`3`).

```go
package main

import (
	"fmt"
	"slices"
	"strings"
	"unicode/utf8"
)

type Product struct {
	Name  string
	Price int
}

func main() {
	// 1. Slice CRUD
	langs := []string{"Go", "Python", "Rust"}
	langs = append(langs, "TS")
	langs[1] = "Go 1.24"
	langs = slices.Delete(langs, 2, 3) // Xóa "Rust"
	fmt.Println("Slice:", langs, "| Số lượng:", len(langs))

	// 2. Map CRUD & comma-ok
	stock := map[string]int{"Phím": 12, "Chuột": 0}
	stock["Màn"] = 5
	if qty, ok := stock["Chuột"]; ok {
		fmt.Println("Chuột còn:", qty)
	}
	delete(stock, "Màn")

	// 3. Set & Struct
	tags := map[string]bool{"backend": true, "cli": true}
	item := Product{Name: "Tai nghe", Price: 850000}
	fmt.Printf("Tag backend=%t | %s: %d VND\n", tags["backend"], item.Name, item.Price)

	// 4. Chuỗi & Unicode
	parts := strings.Split(strings.TrimSpace("  Go, Rust, Zig  "), ", ")
	joined := strings.Join(parts, " | ")
	word := "Phở"
	fmt.Printf("%s | Có Rust=%t | %s: %d byte, %d ký tự\n",
		joined, strings.Contains(joined, "Rust"), word, len(word), utf8.RuneCountInString(word))
}
```

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

- **Struct & Method**: Gắn phương thức vào `struct` bằng receiver. Dùng **value receiver** `(w Wallet)` để đọc; dùng **pointer receiver** `(w *Wallet)` khi cần sửa dữ liệu thật bên trong struct.
- **Package & Export**: Không có `public`/`private` — tên **viết hoa** chữ cái đầu (`Owner`, `Balance`) dùng được ở package khác; **viết thường** (`balance`) chỉ dùng nội bộ cùng package.
- **Lỗi tường minh & `defer`**: Không có `try/catch`; hàm lỗi trả về `error` và kiểm tra ngay bằng `if err != nil`. Tạo lỗi bằng `errors.New` hoặc `fmt.Errorf`. Đặt `defer` ngay sau khi mở tài nguyên để đảm bảo dọn dẹp trước khi hàm kết thúc.

```go
package main

import (
	"errors"
	"fmt"
)

type Wallet struct {
	Owner   string // Exported
	balance int    // Unexported
}

func (w Wallet) Balance() int { return w.balance }

func (w *Wallet) Withdraw(amount int) error {
	if amount <= 0 || amount > w.balance {
		return errors.New("số tiền rút không hợp lệ hoặc vượt số dư")
	}
	w.balance -= amount
	return nil
}

func main() {
	w := Wallet{Owner: "An", balance: 100000}
	if err := w.Withdraw(150000); err != nil {
		fmt.Println("Thất bại:", err)
	}
	fmt.Printf("%s còn: %d VND\n", w.Owner, w.Balance())
}
```

### Bài tập Tổng hợp Hoàn chỉnh: Phân tích Nhật ký Chi tiêu

Chương trình 44 dòng dưới đây kết hợp biến, vòng lặp, hàm đa trị, `struct`, `slice`, `map`, xử lý chuỗi, kiểm tra lỗi và `defer`:

```go
package main

import (
	"fmt"
	"strconv"
	"strings"
)

type Expense struct {
	Category string
	Amount   int
}

func parseExpense(line string) (Expense, error) {
	parts := strings.Split(line, ":")
	if len(parts) != 2 {
		return Expense{}, fmt.Errorf("sai định dạng: %q", line)
	}
	cat := strings.TrimSpace(parts[0])
	amt, err := strconv.Atoi(strings.TrimSpace(parts[1]))
	if err != nil || amt <= 0 || cat == "" {
		return Expense{}, fmt.Errorf("dữ liệu không hợp lệ: %q", line)
	}
	return Expense{Category: cat, Amount: amt}, nil
}

func main() {
	defer fmt.Println("--- Hoàn tất báo cáo ---")
	logs := []string{"Ăn uống:45000", "Di chuyển:20000", "Ăn uống:30000", "SaiCúPháp"}
	totals, grandTotal := make(map[string]int), 0
	for i, raw := range logs {
		item, err := parseExpense(raw)
		if err != nil {
			fmt.Printf("[Cảnh báo dòng %d] %v\n", i+1, err)
			continue
		}
		totals[item.Category] += item.Amount
		grandTotal += item.Amount
	}
	for cat, sum := range totals {
		fmt.Printf("- %-12s: %d VND\n", cat, sum)
	}
	fmt.Printf("Tổng chi tiêu: %d VND\n", grandTotal)
}
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Quên gán lại `append`**: Phải viết `s = append(s, x)`; chỉ viết `append(s, x)` không làm thay đổi `s`.
2. **Ghi vào `nil` map**: `var m map[string]int` chưa cấp chỗ chứa; luôn dùng `make(map[string]int)` hoặc `{}` trước khi gán `m[k] = v`.
3. **Biến hoặc `import` thừa**: Go báo lỗi biên dịch ngay; hãy xóa hoặc gán tạm vào `_`.
4. **Đặt `{` ở dòng mới**: Luôn giữ `{` cùng dòng với `func`, `if`, `for` và chạy `go fmt`.
5. **Thiếu dấu `*` ở method sửa dữ liệu**: Quên pointer receiver `(w *Wallet)` khiến hàm chỉ sửa bản sao.
:::

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Bảng dưới đây tổng hợp nhanh cú pháp chuẩn **Go (1.23–1.24+)** theo 14 nhóm tác vụ cốt lõi để bạn tra cứu ngay khi lập trình.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi tạo & chạy / biên dịch (CLI) | `go mod init app && go run .` · `go build -o app` · `go fmt ./...` | `go.mod` quản lý mô-đun; `go build` đóng gói tệp chạy độc lập; `go fmt` căn lề chuẩn. |
| Chú thích mã nguồn (Comment) | `// Ghi chú 1 dòng` · `/* Ghi chú nhiều dòng */` | Đặt `// TenHam ...` ngay phía trên hàm hoặc kiểu để `go doc` sinh tài liệu tự động. |
| Khai báo gói & nhập thư viện | `package main` · `import ( "fmt"; "strings" )` · `go get pkg@latest` | Mọi tệp bắt đầu bằng `package`; thư viện nhập vào mà không dùng sẽ gây lỗi biên dịch. |
| Tạo biến, suy luận kiểu & Zero Value | `var n int` · `name, ok := "An", true` · `_, err := fn()` | `var` tự nhận zero value (`0`, `""`, `false`, `nil`); `:=` chỉ dùng trong hàm; `_` bỏ biến thừa. |
| Khai báo hằng số & nhóm `iota` | `const Max = 100` · `const ( Pending = iota; Running; Done )` | Hằng bất biến lúc biên dịch; `iota` tự tăng `0, 1, 2...` để tạo chuỗi hằng kiểu enum. |
| Kiểu cơ bản & ép kiểu tường minh | `int, float64, bool, string, rune` · `float64(a) / float64(b)` · `strconv.Atoi(s)` | Go không ép kiểu ngầm định; ký tự Unicode dùng `rune`; đổi số ↔ chuỗi qua gói `strconv`. |
| Chuỗi & xử lý UTF-8 (`strings`, `utf8`) | `s := "Phở"; strings.Split(strings.TrimSpace(s), ",")` · `utf8.RuneCountInString(s)` | Chuỗi raw nhiều dòng bọc trong `` `...` ``; `len(s)` đếm byte, `RuneCountInString` đếm ký tự. |
| Nhập / Xuất (`I/O`) & định dạng | `fmt.Printf("%s: %.2f (%T)\n", name, x, x)` · `sc := bufio.NewScanner(os.Stdin); sc.Scan()` | `%v` in mọi kiểu, `%+v` kèm tên trường struct, `%q` bọc ngoặc kép; `Scanner` đọc trọn dòng. |
| Rẽ nhánh `if` / `else` (kèm biến tạm) | `if v, err := parse(s); err == nil { ... } else { ... }` | Không có ngoặc `()` quanh điều kiện, không có `? :`; biến `v, err` chỉ sống trong khối `if/else`. |
| Rẽ nhánh nhiều giá trị (`switch`) | `switch x { case 1, 2: ... default: ... }` · `switch { case n < 0: ... }` | Tự ngắt sau mỗi `case` (không cần `break`); `switch` không biểu thức thay thế chuỗi `if / else if`. |
| Vòng lặp duy nhất (`for`) | `for i := 0; i < n; i++ { ... }` · `for n > 0 { ... }` · `for { ... }` | Go chỉ có từ khóa `for` cho cả vòng đếm, `while` lẫn vòng lặp vô tận (`break`/`continue`). |
| Duyệt bộ sưu tập (`for range`) | `for i, v := range slice { ... }` · `for k, v := range m { ... }` · `for i := range 5 { ... }` | Thay `i` bằng `_` nếu bỏ qua chỉ số; từ Go 1.22+ hỗ trợ `range` trực tiếp trên số nguyên `5`. |
| Định nghĩa hàm, đa trị & variadic | `func div(a, b int) (int, error)` · `func sum(nums ...int) int` | Kiểu đặt sau tên; chuẩn Go trả về `(ketQua, error)`; `...T` nhận số đối số tùy ý như slice. |
| Hàm ẩn danh & Closure | `dbl := func(x int) int { return x * 2 }` · `return func() int { count++; return count }` | Hàm là giá trị bậc nhất, có thể gán biến và hàm con giữ trạng thái biến bao ngoài (closure). |
| Kiểu tự định nghĩa (`struct` & receiver) | `type Wallet struct { Owner string; bal int }` · `func (w *Wallet) Add(n int) { w.bal += n }` | Tên viết Hoa được xuất ra ngoài package; dùng pointer receiver `(w *T)` khi cần sửa struct gốc. |
| Giao diện ngầm định (`interface`) | `type Reader interface { Read(p []byte) (int, error) }` | Kiểu cài đủ bộ hàm tự động thỏa `interface` (*duck typing* tĩnh, không cần `implements`). |
| Mảng cố định & Danh sách động (`Slice`) | `s := []int{1, 2}; s = append(s, 3); s = slices.Delete(s, i, i+1)` | Luôn gán lại kết quả `append`; cắt lát bằng `s[lo:hi]`; gói `slices` (1.21+) có sẵn xóa/tìm/sắp xếp. |
| Từ điển (`Map`) & Tập hợp (`Set`) | `m := make(map[string]int); m["a"] = 1; v, ok := m["a"]; delete(m, "a")` | Phải khởi tạo bằng `make`/`{}` trước khi ghi; `ok` phân biệt khóa thiếu với `0`; Set dùng `map[T]bool`. |
| Xử lý lỗi tường minh (`error`) | `if err != nil { return fmt.Errorf("đọc lỗi: %w", err) }` · `errors.Is(err, os.ErrNotExist)` | Go không có `try/catch`; bọc lỗi bằng `%w` để giữ chuỗi nguyên nhân cho `errors.Is` / `errors.As`. |
| Dọn dẹp & đồng thời (`defer` / `go`) | `defer file.Close()` · `go worker(ch)` | `defer` chạy ngược thứ tự LIFO trước khi thoát hàm; `go` khởi chạy goroutine chạy đồng thời. |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
- **Chương 1–2**: Hiểu sâu lý do đằng sau cú pháp vừa học (*Zero values*, *Value Semantics*, *Structural Interfaces*, *Generics*, *Range-over-Func*).
- **Chương 3**: Xử lý lỗi chuẩn công nghiệp (`errors.Is`, `errors.As`), quản lý `go.mod` và toolchain 2026.
- **Chương 4–6**: Giải phẫu nội tại runtime (bố cục Slice, SwissTable Map, Escape Analysis, Tricolor GC), lập lịch đồng thời Goroutine/Channel (GMP), `cgo` và phản biện kiến trúc Go.
:::
