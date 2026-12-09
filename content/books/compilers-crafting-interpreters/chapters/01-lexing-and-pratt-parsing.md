# Chương 1: Phân tích Từ vựng (Lexer) & Phân tích Cú pháp Pratt (`lbp`/`rbp` → AST)

Chặng đầu tiên của mọi trình biên dịch hay trình thông dịch — gọi chung là **Frontend** — nhận đầu vào là một tệp văn bản UTF-8 tuyến tính và phải biến nó thành một cấu trúc cây phân cấp đại diện cho ngữ nghĩa cấu trúc của chương trình. Để làm việc đó sạch sẽ, nhanh gọn và không nổ bộ nhớ khi biên dịch hàng triệu dòng mã, Frontend chia thành hai pha cộng tác chặt chẽ: **Bộ tách Từ vựng (Lexer / Scanner)** và **Bộ phân tích Cú pháp (Parser)**.

---

## 1. Bộ tách Từ vựng (Lexer): Maximal Munch & String Interning

### Lớp 1 — Bài toán & Trực giác Thực tế

Khi đọc câu văn `"return x1 + 42;"`, mắt người tự động gom `return` thành một từ khóa, `x1` thành một tên biến (không phải biến `x` cộng số `1`), và `42` thành một con số nguyên vẹn. Nếu gộp công việc đọc từng ký tự (khoảng trắng, chú thích `// ...`, chuỗi escape `\"`) vào thẳng bộ phân tích cú pháp ngữ pháp, mã nguồn parser sẽ ngập trong hàng trăm điều kiện bỏ qua khoảng trắng và trở nên bất khả bảo trì.

**Lexer (Scanner)** sinh ra để gánh trọn công việc "dọn đường" đó: nó nuốt dòng ký tự thô, loại bỏ khoảng trắng/comment vô nghĩa và nhả ra một băng gồm các đơn vị từ có gắn nhãn gọi là **Token**. Nhưng ngay tại khâu tưởng chừng đơn giản này, hai câu hỏi kỹ nghệ xuất hiện ngay lập tức:
1. Gặp chuỗi `===` hoặc `x123`, dựa vào đâu để cắt thành `===` chứ không cắt thành `==` rồi `=` hay `x` rồi `123`?
2. Nếu một dự án có 50.000 lần nhắc tới biến `customer_id`, ta có phải cấp phát 50.000 chuỗi `String` trên Heap và gọi `strcmp()` hàng triệu lần khi kiểm tra kiểu hay không?

### Lớp 2 — Giải phẫu Cơ chế: Maximal Munch & String Interning

Hai cơ chế giải quyết triệt để hai bài toán trên là quy tắc **Maximal Munch (Longest Match)** và kỹ thuật **String Interning + Span Token**.

Đầu tiên, cấu trúc một `Token` trong trình biên dịch hiện đại **tuyệt đối không lưu bản sao chuỗi (heap string)** bên trong từng token. Thay vào đó, mỗi token chỉ là một struct giá trị kích thước 12–16 byte lưu vị trí cắt (*slice / span*) trực tiếp trên bộ đệm mã nguồn gốc đang nằm trong RAM:

```c
typedef enum {
    TOK_IDENT, TOK_INT, TOK_PLUS, TOK_MINUS, TOK_STAR,
    TOK_CARET, TOK_EQ, TOK_EQEQ, TOK_LET, TOK_EOF
} TokenKind;

typedef struct {
    TokenKind kind;
    uint32_t  start_offset;  // Offset byte từ đầu tệp nguồn (tiết kiệm hơn con trỏ 8B)
    uint32_t  length;        // Độ dài lexeme tính theo byte
    uint32_t  symbol_id;     // Chỉ số đã intern (dành riêng cho IDENT / STRING)
} Token; // Tổng cộng đúng 16 bytes — vừa khít 4 token trên 1 CPU Cache Line 64B!
```

Khi gặp một token mới, quy tắc **Maximal Munch (Nuốt Dài Nhất)** buộc Lexer luôn tiếp tục đọc ký tự kế tiếp chừng nào tiền tố đang gom vẫn có khả năng khớp một mẫu token hợp lệ; chỉ khi chạm ký tự làm mẫu gãy hoặc chạm `EOF`, Lexer mới chốt token dài nhất từng hợp lệ gần nhất. Vì thế `returnValue` trở thành một `TOK_IDENT` dài 11 ký tự chứ không bị cắt cụt ở `return` (`TOK_RETURN`) + `Value` (`TOK_IDENT`), và `>>=` thành toán tử dịch phải gán chứ không tách thành `>` và `>=`.

Tuy nhiên, Maximal Munch ẩn chứa một cái bẫy nổi tiếng trong lịch sử C++ trước chuẩn C++11:

```cpp
// Trước C++11, dòng code hoàn toàn hợp lệ này bị lỗi biên dịch!
std::vector<std::vector<int>> matrix;
//                         ^^ Lexer áp dụng Maximal Munch gom thành TOK_RSHIFT (>>),
//                            khiến Parser tìm hai dấu '>' đóng template không thấy!
```

Giải pháp hiện đại (áp dụng từ C++11, Rust, TypeScript, C#) là giữ Lexer **phi ngữ cảnh (context-free)**: Lexer vẫn có thể tách `>>` hoặc phát ra hai token `>` và để Parser tự ghép/tách theo ngữ cảnh (`parse_greater_or_shift`), tuyệt đối không cho Parser thọc tay vào sửa trạng thái Lexer (vi phạm nguyên tắc **Lexer Hack** như `typedef` trong C).

Để tránh cấp phát chuỗi và so sánh chuỗi tốn kém $O(L)$ ở các pha sau, mọi `TOK_IDENT` đi qua **String Interner**: một bộ cấp phát **Bump Arena** lưu các byte ký tự nối tiếp nhau kết hợp bảng băm mở (Open Addressing Hash Table — như SwissTable / Robin Hood) ánh xạ nội dung chuỗi sang một mã số nguyên tăng dần `uint32_t symbol_id`:

```text
  Source Buffer: "... let count = count + 1; ..."
                            |         |
                            v         v
  String Interner HashMap: "count" -> SymbolId(42)  [Hash FNV-1a / WyHash]
  String Arena Bytes     : [ ... | c o u n t \0 | ... ]  (chỉ lưu ĐÚNG 1 bản sao!)

  => Ở pha Scope/TypeCheck: so sánh tên biến == tên biến chỉ là (sym_a == sym_b) — 1 lệnh CMP!
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

- **Token Stream Eager vs On-Demand Pull:** Trình biên dịch đa pha cần quay lui hoặc song song hóa như `rustc` hoặc `zig` thích tạo trước một mảng phẳng `Vec<Token>` (hoặc SOA `kinds[]`, `starts[]`) một lần duy nhất giúp toàn bộ pha Parser làm việc trên mảng chỉ số không cần lo I/O; ngược lại trình biên dịch một lượt siêu gọn như `clox` (Crafting Interpreters) kéo token on-demand (`scanToken()`) để tiết kiệm RAM.
- **Lưu ý 2026 về Line/Column & UTF-8:** Không lưu `line` và `column` 8-byte vào từng `Token` (lãng phí gấp đôi RAM cho hàng triệu token). Thay vào đó, chỉ giữ một mảng chỉ số offset của các ký tự `\n` (`line_starts: Vec<u32>`) và dùng tìm kiếm nhị phân $O(\log L)$ chỉ khi thực sự phải in thông báo lỗi cho lập trình viên!

---

## 2. Scanner Automata (`NFA` → `DFA`) vs Hand-Written Scanner

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong giáo trình lý thuyết trình biên dịch, việc viết Lexer thường được giảng dạy thông qua công cụ sinh mã tự động như `lex` / `flex`: bạn khai báo các biểu thức chính quy (Regex), công cụ biến chúng thành **NFA** (Ô-tô-mát hữu hạn không tất định), dùng thuật toán tập con chuyển sang **DFA** (tất định), rồi xuất ra một bảng tra 2 chiều `transition[state][char]` khổng lồ bằng C. Nhưng nếu bạn mở mã nguồn của **GCC, Clang/LLVM, Go, Rust (`rustc_lexer`), Zig, V8** hay **TypeScript (`tsc`)**, 100% chúng đều dùng **Lexer viết tay hoàn toàn (Hand-Written Scanner)** với một vòng lặp `switch (*cursor++)`. Tại sao giới công nghiệp lại từ bỏ máy sinh bảng DFA tự động?

### Lớp 2 — Giải phẫu Cơ chế: Bảng Trạng thái DFA vs Vòng lặp `switch` Viết tay

*(Lưu ý: Phần chứng minh toán học đầy đủ về Thompson's Construction và Subset Construction NFA → DFA đã được trình bày chi tiết ở chuyên luận Toán rời rạc `discrete-math-crypto` Ch.04–05; tại đây chúng ta giải phẫu trực tiếp chi phí phần cứng khi triển khai hai mô hình trong trình biên dịch).*

Ở mô hình **Table-Driven DFA**, vòng lặp cốt lõi đọc từng byte đầu vào qua hai lần truy cập bộ nhớ phụ thuộc nhau:

```c
// Table-Driven DFA Scanner (mô phỏng kiểu Flex)
int state = START_STATE;
int last_accept_state = -1;
const char *last_accept_pos = cursor;

while (state != DEAD_STATE) {
    uint8_t ch = (uint8_t)*cursor++;
    uint8_t cls = char_class_table[ch];         // Tra bảng 1: nén 256 byte -> 32 lớp ký tự
    state = dfa_transition[state][cls];         // Tra bảng 2: phụ thuộc dữ liệu -> L1 Cache miss risk!
    if (accept_kind[state] != TOK_NONE) {
        last_accept_state = state;
        last_accept_pos = cursor;
    }
}
```

Ngược lại, **Hand-Written Scanner** dùng mã điều khiển rẽ nhánh trực tiếp kết hợp bảng tra bit 256 phần tử (`char_props[256]`) hoặc lệnh nhánh phạm vi:

```c
// Hand-Written Scanner (phong cách LLVM Clang / Zig / V8)
Token next_token(Lexer *L) {
    // Bước 1: Nhảy qua khoảng trắng thật nhanh (có thể dùng SIMD 16/32 bytes cùng lúc)
    while (*L->cur == ' ' || *L->cur == '\t' || *L->cur == '\n' || *L->cur == '\r') {
        L->cur++;
    }
    const char *start = L->cur;
    uint8_t c = (uint8_t)*L->cur++;
    switch (c) {
        case '\0': L->cur--; return make_tok(TOK_EOF, start, 0);
        case '+':  return make_tok(TOK_PLUS, start, 1);
        case '*':  return make_tok(TOK_STAR, start, 1);
        case '^':  return make_tok(TOK_CARET, start, 1);
        case '=':
            if (*L->cur == '=') { L->cur++; return make_tok(TOK_EQEQ, start, 2); }
            return make_tok(TOK_EQ, start, 1);
        case '0'...'9':
            while ((uint8_t)(*L->cur - '0') <= 9) L->cur++;
            return make_tok(TOK_INT, start, (uint32_t)(L->cur - start));
        default:
            if (is_ident_start(c)) {
                while (is_ident_continue((uint8_t)*L->cur)) L->cur++;
                uint32_t len = (uint32_t)(L->cur - start);
                return classify_ident_or_keyword(start, len);
            }
            return make_error_tok(start, 1);
    }
}
```

Tại sao vòng lặp `switch` viết tay này đánh bại Table-Driven DFA tới **2–4 lần** về thông lượng (MB/s) trên CPU hiện đại?

| Tiêu chí So sánh | Table-Driven DFA (Flex / Regex Compiler) | Hand-Written Scanner (`switch` + Fast-Path) |
| :--- | :--- | :--- |
| **Truy cập bộ nhớ mỗi byte** | 2–3 lần tra bảng `char_class`, `transition`, `accept` (dễ trượt L1d Cache khi bảng lớn vài trăm KB). | 0 lần tra bảng cho toán tử/số học (`+`, `*`, `0..9`); chỉ so sánh tức thời ngay trong thanh ghi CPU. |
| **Dự đoán nhánh & Out-of-Order** | Chạy mù từng byte một; vòng lặp chặt bị nghẽn bởi chuỗi phụ thuộc dữ liệu `state -> dfa[state][cls]`. | Tận dụng **SIMD (SSE2/AVX2/NEON)** quét 16–32 byte chuỗi ký tự hoặc comment/whitespace trong 1 chu kỳ. |
| **Xử lý Lỗi & Chú thích lồng nhau** | Khó in thông báo lỗi ngữ nghĩa thân thiện (như thiếu dấu `"` đóng chuỗi ở dòng 12) hoặc comment lồng nhau `/* /* */ */`. | Dễ dàng đếm `nesting_depth`, tự đồng bộ lại dấu ngoặc hoặc phát hiện lỗi Unicode UTF-8. |
| **Nhận diện Từ khóa (Keywords)** | Phải phình bảng trạng thái DFA gấp hàng chục lần cho 40–60 từ khóa. | Chỉ tách `IDENT` trước, rồi dùng **Perfect Hash (`gperf`)** hoặc switch theo độ dài (`len == 3 && memcmp == "let"`). |

:::modern2026 Tối ưu Scanner Năm 2026: SWAR, SIMD & Phục hồi Lỗi IDE | status=evolved
Trong các frontend siêu nhanh thập niên 2020–2026 như **Oxc (Rust)**, **Biome**, **Carbon** hay **Zig**, Scanner sử dụng kỹ thuật **SWAR (SIMD Within A Register)** đọc 8 byte hoặc **AVX2/NEON** đọc 16–32 byte một nhịp để bỏ qua khoảng trắng và đọc phần thân các chuỗi/comment dài với thông lượng vượt **2–5 GB/giây trên một lõi CPU**. Ngoài ra, thay vì dừng chết ở ký tự lỗi đầu tiên, Scanner 2026 phát ra `TOK_ERROR` chứa nguyên vị trí lỗi để Language Server (LSP) vẫn tô màu cú pháp và gợi ý code bình thường cho phần còn lại của tệp.
:::

---

## 3. Văn phạm Phi Ngữ cảnh (CFG), Mơ hồ (Ambiguity) & Dangling Else

### Lớp 1 — Bài toán & Trực giác Thực tế

Lexer giải quyết câu hỏi *"chuỗi ký tự nào tạo thành một từ?"*, còn Parser trả lời câu hỏi *"các từ xếp thành cấu trúc câu lồng nhau nào?"*. Để mô tả cấu trúc lồng nhau (biểu thức chứa biểu thức, vòng lặp chứa câu lệnh), ta dùng **Văn phạm Phi Ngữ cảnh (Context-Free Grammar — CFG)** dưới dạng ký pháp BNF/EBNF. Nhưng nếu viết luật văn phạm một cách tự nhiên ngây thơ, máy tính sẽ vướng ngay vào hai thảm họa: **Mơ hồ Cú pháp (Ambiguity)** và **Đệ quy Trái Vô tận (Left Recursion)**.

### Lớp 2 — Giải phẫu Cơ chế: Cây Suy dẫn Trùng lặp & Dangling Else

Xét một văn phạm biểu thức viết cực kỳ tự nhiên sau đây:

```text
E  ->  E + E  |  E * E  |  id
```

Khi gặp chuỗi `a + b * c`, tồn tại **hai cây suy dẫn (Parse Tree) khác hẳn nhau** hợp lệ theo cùng văn phạm trên:

```text
  Cây A (Sai toán học: (a + b) * c)          Cây B (Đúng toán học: a + (b * c))
               E                                          E
             / | \                                      / | \
            E  *  E                                    E  +  E
          / | \   |                                    |   / | \
         E  +  E  c                                    a  E  *  E
         |     |                                          |     |
         a     b                                          b     c
```

Một văn phạm cho phép từ 2 cây suy dẫn khác nhau trở lên cho cùng một chuỗi đầu vào gọi là **Văn phạm Mơ hồ (Ambiguous Grammar)**. Một kinh điển khác trong mọi ngôn ngữ họ C/Pascal là bài toán **Dangling Else (Else Lơ lửng)**:

```text
Stmt -> if ( Expr ) Stmt
      | if ( Expr ) Stmt else Stmt
      | other
```

Với câu lệnh `if (c1) if (c2) s1 else s2`, có hai cách hiểu:
1. `else s2` gắn với `if (c2)` bên trong: `if (c1) { if (c2) s1 else s2 }` (chuẩn của hầu hết mọi ngôn ngữ hiện đại).
2. `else s2` gắn với `if (c1)` bên ngoài: `if (c1) { if (c2) s1 } else s2`.

Để khử mơ hồ trong CFG cho bộ phân tích cú pháp từ trên xuống (Top-Down LL), ta phải biến đổi văn phạm thủ công bằng cách **phân tầng ưu tiên** (tạo ra `Expr`, `Term`, `Factor`) và **khử đệ quy trái (Left-Recursion Elimination)**:

```text
// Văn phạm đệ quy trái (Gây lặp vô tận khi gọi parse_E() -> parse_E()!):
E -> E + T | T

// Sau khi biến đổi khử đệ quy trái (LL(1) an toàn):
E  -> T E'
E' -> + T E' | ε

// Hoặc dùng lặp EBNF trực tiếp trong Recursive Descent:
E  -> T ( '+' T )*
```

Đồng thời, với câu lệnh `if-else`, Recursive Descent truyền thống giải quyết Dangling Else bằng một quy ước ngầm (greedy match): ngay sau khi phân tích xong nhánh `then`, hàm `parse_if()` chủ động kiểm tra ngay token kế tiếp (`if match(TOK_ELSE)`), ép `else` luôn gắn vào `if` gần nhất trong ngăn xếp đệ quy!

### Lớp 3 — Đánh giá 2026 & Trade-offs

Việc viết lại toàn bộ CFG thành dạng không mơ hồ và không đệ quy trái giúp bộ sinh parser LR/LL hoạt động trơn tru, nhưng phải trả giá đắt: ngữ pháp biểu thức C/C++ có tới **15 bậc ưu tiên**, biến bộ văn phạm thành hàng chục luật trung gian rối rắm (`LogicalOr -> LogicalAnd -> BitOr -> BitXor -> ... -> Primary`). Thực tế năm 2026 chứng minh: chúng ta dùng văn phạm EBNF sạch để đặc tả câu lệnh (`if`, `while`, `fn`, `struct`), còn riêng đối với biểu thức, kỹ thuật **Pratt Parsing** xóa sổ hoàn toàn sự cồng kềnh phân tầng đó.

---

## 4. Recursive Descent vs Pratt Parsing (`lbp`/`rbp`)

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy xem chi phí thực tế khi viết **Recursive Descent (Đệ quy Hạ xuống)** truyền thống cho một biểu thức có 5 phép toán (`+`, `*`, tiền tố `-`, `^` lũy thừa, atom): ngay cả khi gặp một biến đơn giản `a`, bộ phân tích vẫn phải gọi lồng qua 5–6 khung hàm (`parse_expr -> parse_add -> parse_mul -> parse_unary -> parse_pow -> parse_primary`) rồi mới quay ngược lại! Nếu ngôn ngữ có 15 mức ưu tiên, mỗi hằng số `42` trong mã nguồn đều tiêu tốn 15 stack frame vô ích!

Năm 1973, Vaughan Pratt công bố kỹ thuật **Top-Down Operator Precedence** (thường gọi là **Pratt Parsing**). Ý tưởng thiên tài của Pratt cực kỳ trực quan: thay vì nhốt độ ưu tiên vào 15 hàm lồng nhau cứng nhắc, ta gom toàn bộ việc phân tích biểu thức vào **duy nhất một hàm `parse_expr(min_bp)`** và gắn cho mỗi toán tử một cặp con số đại diện cho **"lực kéo" sang trái (`lbp` — Left Binding Power)** và **"lực kéo" sang phải (`rbp` — Right Binding Power)**.

### Lớp 2 — Giải phẫu Cơ chế: `nud`, `led` và Cặp Lực Gắn kết (`lbp` / `rbp`)

:::concept Giải phẫu Pratt Parsing — Cặp Hàm `nud`/`led` & Quy luật `lbp`/`rbp`
Mỗi loại token trong bảng Pratt có thể đóng tối đa hai vai trò:
- **`nud` (Null Denotation — Ý nghĩa khi đứng đầu):** Token xuất hiện khi *chưa* có biểu thức vế trái (`lhs`) nào trước nó. Ví dụ: số `2`, biến `a`, dấu ngoặc mở `(`, hoặc toán tử một ngôi tiền tố như `-c`, `!flag`.
- **`led` (Left Denotation — Ý nghĩa khi đứng sau `lhs`):** Token xuất hiện *sau* một biểu thức vế trái `lhs` đã phân tích xong. Ví dụ: toán tử hai ngôi `+`, `*`, `^`, phép gán `=`, hoặc hậu tố như `i++`, `arr[idx]`, `fn(args)`.

**Quy luật vàng điều khiển tính Kết hợp (Associativity) qua cặp `(lbp, rbp)`:**
- Vòng lặp cốt lõi chạy chừng nào `min_bp < lbp(next_token)`.
- **Kết hợp trái (`a + b + c = (a + b) + c`):** Đặt **`rbp = lbp + 1`** (chẵn-lẻ liên tiếp, ví dụ `+` có `(10, 11)`). Khi phân tích xong `a + b`, dấu `+` thứ hai có `lbp = 10 < min_bp = 11` nên vòng lặp dừng lại, gói `(a + b)` trả về trước rồi mới xét tiếp `+ c`.
- **Kết hợp phải (`c ^ 2 ^ 3 = c ^ (2 ^ 3)`):** Đặt **`rbp = lbp - 1`** (ví dụ `^` có `(40, 39)`). Khi gặp dấu `^` thứ hai, `lbp = 40 > min_bp = 39` nên vòng lặp tiếp tục nuốt `(2 ^ 3)` vào làm nhánh phải trước!
:::

Hãy kiểm chứng bằng một kịch bản chạy hoàn chỉnh bằng Python (trùng khớp 100% với **Interactive Lab 1** của chương này) trên biểu thức kinh điển **`a + b * -c ^ 2`**, đồng thời đo đạc chính xác số lời gọi hàm giữa **Pratt Parser** và **Recursive Descent**:

```python
# pratt_vs_rd_bench.py — Kiểm chứng trực tiếp biểu thức: a + b * -c ^ 2
# Bảng binding power:
#   EOF   : lbp=0
#   + , - : lbp=10, rbp=11 (kết hợp trái)
#   * , / : lbp=20, rbp=21 (kết hợp trái)
#   prefix - : rbp=30      (chặt hơn *, nhưng lỏng hơn ^ để -c^2 = -(c^2))
#   ^     : lbp=40, rbp=39 (kết hợp phải!)

PRECEDENCE = {
    "EOF": (0, 0),
    "+": (10, 11),
    "-": (10, 11),
    "*": (20, 21),
    "^": (40, 39),
}
PREFIX_RBP = {"-": 30}

def lex_simple(expr: str):
    return expr.split() + ["EOF"]

class Pratt:
    def __init__(self, toks):
        self.toks = toks
        self.pos = 0
        self.calls = 0
        self.depth = 0
        self.max_depth = 0

    def peek(self): return self.toks[self.pos]
    def take(self):
        t = self.toks[self.pos]
        self.pos += 1
        return t

    def parse_expr(self, min_bp: int = 0):
        self.calls += 1
        self.depth += 1
        self.max_depth = max(self.max_depth, self.depth)

        # 1. Pha nud(): bắt buộc lấy được biểu thức đầu tiên
        tok = self.take()
        if tok in PREFIX_RBP:
            lhs = (tok, self.parse_expr(PREFIX_RBP[tok]))
        else:
            lhs = tok  # IDENT hoặc NUM

        # 2. Pha led(): nuốt các toán tử trung tố có lbp > min_bp
        while min_bp < PRECEDENCE.get(self.peek(), (0, 0))[0]:
            op = self.take()
            _, rbp = PRECEDENCE[op]
            rhs = self.parse_expr(rbp)
            lhs = (op, lhs, rhs)

        self.depth -= 1
        return lhs

tokens = lex_simple("a + b * - c ^ 2")
# Lưu ý tách '- c' thành hai token '-' và 'c' trong ví dụ đơn giản hóa dấu cách
tokens = ["a", "+", "b", "*", "-", "c", "^", "2", "EOF"]
p = Pratt(tokens)
ast = p.parse_expr(0)
print("Pratt AST:", ast)
print(f"Pratt stats: {p.calls} calls, max stack depth = {p.max_depth}")
```

Khi chạy thực tế so sánh với bộ phân tích Recursive Descent 6 tầng (`expr -> add -> mul -> unary -> pow -> primary`) trên chính 8 token `"a + b * -c ^ 2"`, chúng ta thu được bảng đối chứng định lượng rõ nét:

| Bước thực thi trên `a + b * -c ^ 2` | Pratt Parser (`parse_expr(min_bp)`) | Recursive Descent (6 tầng hàm) |
| :--- | :--- | :--- |
| **Đọc `a` & khớp `+`** | `nud('a')`, thấy `lbp('+')=10 > 0`, vào `led('+')` gọi `expr(11)` (**1 call tích lũy**) | Đổ qua `expr->add->mul->unary->pow->primary('a')` (**6 calls, max depth 6**) |
| **Đọc `b` & khớp `*`** | `nud('b')`, thấy `lbp('*')=20 > 11`, vào `led('*')` gọi `expr(21)` (**2 calls**) | Lại đổ xuống 4 tầng tới `primary('b')`, khớp `*` tại `parse_mul` (**10 calls**) |
| **Xử lý tiền tố `-`** | Gặp `-` ở vị trí đầu -> gọi `nud('-')` với `rbp = 30` (**3 calls**) | `parse_unary()` khớp `-` và đệ quy lại `parse_unary()` (**11 calls**) |
| **Xử lý `c ^ 2`** | `nud('c')`, thấy `lbp('^')=40 > 30` -> vào `led('^')` với `rbp = 39` (**4 calls**) | `parse_unary->pow->primary('c')`, khớp `^` ở call **14**, gọi tiếp `unary->pow->primary('2')` |
| **Tổng kết tại `EOF`** | **5 calls · max depth = 5** · AST: `(+ a (* b (- (^ c 2))))` | **17 calls (gấp 3,4x!) · max depth = 9** · AST giống hệt |

Hãy chú ý chi tiết tinh tế ở bước 3 và 4: vì ta gán `prefix rbp('-') = 30` nhỏ hơn `lbp('^') = 40`, khi đang đứng ở trong `nud('-')` (`min_bp = 30`), vòng lặp nhìn thấy `^` (`40 > 30`) nên tiếp tục gom `c ^ 2` thành `(^ c 2)` *trước* khi phép `-` đóng gói bên ngoài thành `(- (^ c 2))`. Ngược lại, nếu một ngôn ngữ muốn `-2 ^ 2` hiểu là `(-2) ^ 2 = 4`, ta chỉ cần đổi một con số duy nhất trong bảng: nâng `prefix rbp('-') = 45` (`> 40`), không cần viết lại một dòng cấu trúc hàm nào!

Trong C (như kiến trúc `clox` của Robert Nystrom), kỹ thuật Pratt Parser được hiện thực thành một bảng con trỏ hàm `ParseRule rules[]` tĩnh cực kỳ nhỏ gọn:

```c
typedef void (*ParseFn)(bool can_assign);

typedef struct {
    ParseFn prefix;      // Con trỏ hàm nud (NULL nếu token không thể đứng đầu)
    ParseFn infix;       // Con trỏ hàm led (NULL nếu token không phải trung tố/hậu tố)
    Precedence prec;     // Giá trị lbp (số nguyên từ 0..10)
} ParseRule;

// Bảng tra O(1) theo TokenType: thêm toán tử mới chỉ mất 1 dòng khai báo!
static const ParseRule RULES[] = {
    [TOK_MINUS] = { unary_nud, binary_led, PREC_TERM   }, // Đảm nhận cả hai vai trò!
    [TOK_PLUS]  = { NULL,      binary_led, PREC_TERM   },
    [TOK_STAR]  = { NULL,      binary_led, PREC_FACTOR },
    [TOK_CARET] = { NULL,      right_led,  PREC_POWER  },
    [TOK_IDENT] = { var_nud,   NULL,       PREC_NONE   },
};
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Pratt Parsing (và biến thể anh em của nó là **Precedence Climbing**) gần như đã chiến thắng tuyệt đối trong việc phân tích biểu thức ở hầu hết trình biên dịch viết tay hiện đại năm 2026 (`rustc`, `clang`, `zig`, `matklad`'s `rust-analyzer`). Các bộ sinh bảng LR/LALR như Bison/Yacc vẫn xuất hiện trong công cụ phân tích cũ hoặc các DSL có văn phạm quá phức tạp cần kiểm tra xung đột Shift/Reduce tự động, nhưng đối với ngôn ngữ lập trình thực thụ cần tốc độ cao, gợi ý lỗi thân thiện (*"bạn thiếu dấu `)` ở biểu thức bắt đầu tại dòng 14"*), và chỉnh sửa AST tăng dần trong IDE, sự kết hợp **Recursive Descent cho Câu lệnh + Pratt Parsing cho Biểu thức** là chuẩn vàng không đối thủ.

---

## 5. Bố cục Bộ nhớ AST: Pointer Tree vs Flattened Arena AST

### Lớp 1 — Bài toán & Trực giác Thực tế

Khi mới học viết trình biên dịch bằng C++, Java hay Rust, cách tự nhiên nhất để biểu diễn cây AST là tạo một lớp trừu tượng `Expr` rồi cấp phát từng nút con trên Heap (`new BinaryExpr(new IdentExpr("a"), new BinaryExpr(...))` hoặc `Box<Expr>`). Với một chương trình 500 dòng, cách này chạy tốt. Nhưng khi đưa vào dự án 500.000 dòng, bộ nhớ AST phình lên hàng trăm MB, mỗi lần duyệt cây để kiểm tra kiểu hay sinh mã gây ra hàng triệu lần **Pointer Chasing** làm trượt bộ đệm L1/L2 Cache CPU, và việc giải phóng đệ quy hàng triệu nút lúc thoát gây trễ hàng chục mili-giây.

### Lớp 2 — Giải phẫu Cơ chế: Pointer Tree vs Index-Based Flattened Arena AST

Hãy tính toán chính xác từng byte cho cùng một nút nhị phân `a + b` giữa hai cách tổ chức bộ nhớ trên kiến trúc 64-bit:

**Cách 1 — Pointer-Based Heap AST (Truyền thống):**
```cpp
struct Expr {
    virtual ~Expr() = default; // 8B vptr (con trỏ vtable ẩn!)
    SourceSpan span;           // 8B (start u32, len u32)
};
struct BinaryExpr : Expr {
    TokenKind op;              // 4B (+ 4B padding căn chỉnh 8B!)
    Expr *lhs;                 // 8B con trỏ tới Heap khác
    Expr *rhs;                 // 8B con trỏ tới Heap khác
};
// Tổng kích thước riêng node BinaryExpr = 8 (vptr) + 8 (span) + 8 (op+pad) + 8 + 8 = 40 bytes!
// Cộng thêm ~16 bytes header của malloc() cho MỖI nút => thực tế tốn ~56–64 bytes/nút nằm rải rác!
```

**Cách 2 — Flattened Arena AST dùng Chỉ số 32-bit (`NodeIndex`) & Data-Oriented SoA (Phong cách Zig / Oxc / Rustc HIR):**
```c
typedef uint32_t NodeIndex; // 4 byte thay vì con trỏ 8 byte! (Quản lý tối đa 4 tỷ nút/tệp)
#define NULL_NODE 0xFFFFFFFFu

typedef enum : uint8_t {
    AST_IDENT, AST_INT, AST_NEG, AST_ADD, AST_MUL, AST_POW
} AstTag;

typedef struct {
    AstTag   tag;        // 1 byte
    uint8_t  flags;      // 1 byte
    uint16_t pad;        // 2 bytes
    uint32_t tok_idx;    // 4 bytes: trỏ về mảng Token (lấy lại span bất cứ lúc nào!)
    uint32_t lhs;        // 4 bytes: NodeIndex con trái (hoặc giá trị payload nếu là Ident/Int)
    uint32_t rhs;        // 4 bytes: NodeIndex con phải
} AstNode;               // ĐÚNG 16 BYTES CỐ ĐỊNH — Vừa khít 4 nút trong đúng 1 Cache Line 64B!
```

So sánh cấu trúc vật lý trên RAM cho biểu thức `a + b * -c ^ 2` (8 nút AST):

```text
  [1] Pointer Tree trên Heap (tổng ~448 bytes, 8 lần gọi malloc rải rác khắp RAM):
      malloc#1(Binary '+') --ptr--> malloc#2(Ident 'a')
                           \--ptr--> malloc#3(Binary '*') --ptr--> malloc#4(Ident 'b') ...

  [2] Flattened Arena AST (1 mảng liên tiếp duy nhất = 8 * 16B = 128 bytes — vừa trọn 2 Cache Line!):
      Index | Tag       | tok_idx | lhs (hoặc sym/val) | rhs
      ------+-----------+---------+--------------------+---------
       [0]  | AST_IDENT |    0    | sym("a")           | 0
       [1]  | AST_IDENT |    2    | sym("b")           | 0
       [2]  | AST_IDENT |    5    | sym("c")           | 0
       [3]  | AST_INT   |    7    | 2                  | 0
       [4]  | AST_POW   |    6    | idx(2) ['c']       | idx(3) ['2']
       [5]  | AST_NEG   |    4    | idx(4) ['^']       | NULL_NODE
       [6]  | AST_MUL   |    3    | idx(1) ['b']       | idx(5) ['-']
       [7]  | AST_ADD   |    1    | idx(0) ['a']       | idx(6) ['*']
```

Quan sát mảng chỉ số ở trên, ta phát hiện ra ba phép màu hiệu năng:
1. **Giảm 3,5x dung lượng bộ nhớ & 0 byte `malloc` overhead:** Mọi nút nằm khít nhau trong mảng `AstNode[]` cấp phát theo khối lớn (Bump Arena / `Vec<AstNode>`), giảm áp lực băng thông bộ nhớ và triệt tiêu hoàn toàn `vptr` + Heap fragmentation.
2. **Duyệt cây kiểu Post-order hoàn hảo thân thiện Hardware Prefetcher:** Vì con luôn được đẩy vào mảng *trước* cha (khi `nud`/`led` trả về chỉ số con rồi mới đẩy nút cha lên mảng), chỉ số `0 -> 7` chính là **thứ tự duyệt Post-order tự nhiên**! Để sinh mã hay gập hằng số, đôi khi bạn chỉ cần một vòng lặp `for (uint32_t i = 0; i < count; i++)` quét tuyến tính mảng mà không cần đệ quy!
3. **Side Tables linh hoạt & Giải phóng $O(1)$:** Cần gắn kiểu dữ liệu `TypeId` ở Chương 2? Không cần nhồi thêm field làm phình `AstNode` — chỉ cần cấp phát một mảng song song `TypeId node_types[count]`! Khi biên dịch xong một module, bạn giải phóng toàn bộ hàng trăm nghìn nút AST bằng **một phép gán `arena.len = 0` duy nhất** trong $O(1)$ nano-giây.

### Lớp 3 — Đánh giá 2026 & Trade-offs

Mô hình Flattened Arena AST có một nhược điểm rõ ràng: nếu bạn cần **biến đổi cấu trúc cây tại chỗ (AST Rewriting / Macro Expansion)** liên tục thêm/xóa nút ở giữa, mảng bất biến dạng chỉ số kém linh hoạt hơn cây con trỏ đôi chút (phải dùng chiến lược cấp phát nút mới thay vì sửa đè, tức giữ các nút cũ làm rác nhỏ trong Arena cho tới khi hạ xuống IR). Dù vậy, năm 2026 phần lớn trình biên dịch đa năng (Zig, Carbon, Oxc, Swift Syntax, `rustc` MIR) vẫn chọn **Arena / Index-Based AST** làm chuẩn mặc định cho Frontend, vì hầu hết các biến đổi cấu trúc phức tạp thực sự diễn ra ở tầng **SSA IR** (Chương 3 & 4) chứ không phải trên AST.
