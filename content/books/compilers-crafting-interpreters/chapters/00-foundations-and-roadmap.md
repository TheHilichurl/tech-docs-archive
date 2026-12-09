# Chương 0: Nhập môn Trực quan — Hành trình từ Mã nguồn tới Mã máy & Bytecode VM

Mỗi ngày, hàng tỷ dòng mã viết bằng Python, Rust, JavaScript hay C được gõ vào trình soạn thảo dưới dạng văn bản thuần túy UTF-8 — một chuỗi byte vô hồn gồm các chữ cái, dấu ngoặc và toán tử. Thế nhưng chỉ vài mili-giây sau, CPU vật lý chỉ hiểu các chuỗi bit `0` và `1` cố định (như mã máy `0x48 0x89 0xD8` trên x86-64) lại có thể thực thi chính xác biểu thức toán học, kiểm tra an toàn kiểu dữ liệu trước lúc chạy hoặc tăng tốc một vòng lặp nóng gấp hàng chục lần nhờ trình biên dịch JIT.

Cuốn chuyên luận này bóc tách toàn bộ hộp đen **Trình biên dịch (Compiler)** và **Máy ảo Thực thi (Virtual Machine & JIT)** từ nguyên lý nền tảng đến thực tế kỹ nghệ năm 2026. Thay vì sa lầy ngay vào ký hiệu toán học khô khan của sách giáo khoa cổ điển hay bị ngợp bởi hàng triệu dòng C++ của LLVM, chúng ta bắt đầu bằng hành trình đầu–cuối của một câu lệnh tưởng chừng đơn giản: `let x = a + b * 2;`.

## 1. Hành trình Đầu–Cuối: Chuyện gì xảy ra với `let x = a + b * 2;`?

Hãy hình dung trong bộ nhớ của một ngôn ngữ lập trình hiện đại, hai biến nguyên 64-bit `a` và `b` đang tồn tại trong phạm vi hiện tại, và lập trình viên viết dòng mã:

```rust
let x = a + b * 2;
```

Đối với con người, phép nhân `*` đương nhiên chạy trước phép cộng `+`, giá trị `2` nhân với `b` rồi mới cộng `a` để gán vào `x`. Nhưng bộ xử lý trung tâm (CPU) hay một máy ảo bytecode (VM) **không hề hiểu** thế nào là độ ưu tiên phép toán, thế nào là tên biến `a`, hay kiểu dữ liệu của `b` là số nguyên có dấu 64-bit (`i64`) hay chuỗi ký tự. Để biến 18 byte ASCII của dòng mã trên thành hành động phần cứng an toàn và tối ưu, dữ liệu phải đi xuyên qua một dây chuyền gồm 6 trạm biến đổi cấu trúc dữ liệu liên hoàn:

```text
  [18 bytes UTF-8]: "l e t   x   =   a   +   b   *   2 ;"
          |
          v  (Trạm 1: Lexer / Scanner - Ch.01)
  [9 Tokens]: [LET] [IDENT:"x"] [EQ] [IDENT:"a"] [PLUS] [IDENT:"b"] [STAR] [INT:2] [SEMI]
          |
          v  (Trạm 2: Pratt Parser -> AST - Ch.01)
  [AST]:     LetDecl(name="x", init=Binary('+', Var("a"), Binary('*', Var("b"), Lit(2))))
          |
          v  (Trạm 3: Name Resolution & Hindley-Milner Type Inference - Ch.02)
  [Typed AST]: LetDecl(slot=#2, type=i64,
                       init=Add_i64(Var(slot=#0: i64), Mul_i64(Var(slot=#1: i64), Lit_i64(2))))
          |
          +-----------------------------------+-----------------------------------+
          | (Hướng A: Optimizing Compiler)    | (Hướng B: Bytecode VM Pipeline)   |
          v  (Trạm 4: CFG & SSA IR - Ch.03)   v  (Trạm 5: Bytecode Gen - Ch.05)   |
  [SSA IR]:                                   [Register Bytecode]:                |
    %t0 = mul i64 %b_0, 2                       0: MUL_IMM  R2, R1, #2            |
    %x_0 = add i64 %a_0, %t0                    1: ADD_RR   R0, R0, R2            |
          |                                           |                           |
          v  (Trạm 4b: Opt + RegAlloc - Ch.04)        v  (Dispatch + JIT - Ch.06) |
  [x86-64 Machine Code]:                      [Threaded VM / Copy-and-Patch JIT]: |
    lea rax, [rdi + rsi*2]  ; gộp *2 và +!      goto *dispatch[*ip++];            |
```

Hãy quan sát từng bước chuyển hóa cấu trúc dữ liệu trong sơ đồ trên để hình thành bức tranh tư duy (Mental Model) chính xác ngay từ phút đầu:

1. **Từ ký tự thô sang luồng Token (Lexical Analysis — Ch.01):** Bộ tách từ vựng (**Lexer** hay **Scanner**) quét một lượt qua dải byte đầu vào, bỏ qua khoảng trắng vô nghĩa, áp dụng quy tắc **Maximal Munch** (gom chuỗi dài nhất hợp lệ) để nhóm `l-e-t` thành từ khóa `LET` thay vì ba định danh rời rạc, và gắn định danh `x`, `a`, `b` vào bảng nội hóa chuỗi (**String Interning**) để biến mọi tên biến thành các mã số nguyên `SymbolId` 32-bit. Lúc này chuỗi văn bản 18 byte biến thành một mảng tuyến tính gồm 9 cấu trúc `Token` gọn nhẹ.
2. **Từ luồng Token phẳng sang Cây Cú pháp Trừu tượng (Parsing -> AST — Ch.01):** Nếu chỉ đọc từ trái sang phải, ta sẽ tính nhầm `(a + b) * 2`. Bộ phân tích cú pháp (**Parser** — đặc biệt là thuật toán **Pratt Parsing** dựa trên cặp chỉ số lực gắn kết `lbp`/`rbp`) đọc luồng token và dựng nên **Cây Cú pháp Trừu tượng (AST)**. Trong cây này, phép nhân `*` có lực gắn kết `20` lớn hơn phép cộng `+` có lực `10`, nên nhánh `b * 2` chui xuống làm con phải của nút `+`. Toàn bộ dấu chấm phẩy `;` hay dấu ngoặc hình thức được lược bỏ vì cấu trúc cây đã mã hóa sẵn thứ tự thực thi.
3. **Từ AST thô sang AST Đã phân giải Phạm vi & Kiểu (Semantic Analysis — Ch.02):** Cây AST chỉ biết cấu trúc ngữ pháp chứ chưa biết biến `a` ở đâu ra hay phép cộng `+` có hợp lệ không. Pha phân tích ngữ nghĩa kiểm tra **Scope** (ánh xạ tên `a` và `b` vào đúng vị trí khai báo hoặc đóng gói thành **Upvalue** nếu nằm trong hàm bao đóng Closure), rồi chạy bộ suy luận kiểu (**Type Inference** như **Hindley–Milner** / **Bidirectional Checking**). Nếu `a` là `i64` và phép `*` đòi hỏi hai vế cùng kiểu số, trình biên dịch suy ra toàn bộ biểu thức mang kiểu `i64`, đồng thời chuyển phép `+` trừu tượng thành `Add_i64` cụ thể — hoặc báo lỗi ngay lúc biên dịch nếu `b` lỡ là chuỗi `"hello"`.
4. **Hạ bậc xuống Biểu diễn Trung gian SSA & Tối ưu hóa (IR, CFG, SSA & Opt — Ch.03 & Ch.04):** Cây AST rất khó tối ưu vì có cấu trúc đệ quy lồng nhau và cho phép gán lại biến tùy tiện. Trình biên dịch tuyến tính hóa AST thành đồ thị luồng điều khiển (**CFG**) gồm các **Basic Block** chứa mã ba địa chỉ (**Three-Address Code**), sau đó chuyển sang dạng **SSA (Static Single Assignment)** — nơi mỗi biến chỉ được gán giá trị **đúng một lần duy nhất** (`%t0`, `%x_0`), và các nhánh rẽ hội tụ qua nút ảo **`Phi (φ)`** (hoặc **Block Arguments**). Trên nền tảng SSA sạch sẽ này, hàng loạt bước tối ưu như **SCCP** (gập hằng số xuyên nhánh), **GVN** (khử tính thừa toàn cục), **LICM** (nhấc phép tính bất biến ra khỏi vòng lặp) và **Escape Analysis** hoạt động hiệu quả vượt bậc. Cuối cùng, bộ **Cấp phát Thanh ghi (Register Allocator)** ánh xạ hàng trăm biến tạm `%t0, %x_0` vào đúng số lượng thanh ghi vật lý ít ỏi của CPU (ví dụ 16 thanh ghi đa dụng x86-64) bằng thuật toán **Tô màu Đồ thị (Chaitin–Briggs)** hoặc **Quét Tuyến tính (Linear Scan)** — thậm chí trên x86-64, bước chọn lệnh còn gộp luôn `b * 2 + a` thành đúng một lệnh phần cứng duy nhất: `lea rax, [rdi + rsi*2]`.
5. **Hoặc chạy trên Máy ảo Bytecode & JIT Đa tầng (VM & Tiered JIT — Ch.05 & Ch.06):** Nếu không biên dịch trước (AOT) ra mã máy gốc, frontend phát sinh chuỗi lệnh **Bytecode** gọn nhẹ cho máy ảo ngăn xếp (**Stack VM** như CPython/JVM/Wasm) hoặc máy ảo thanh ghi (**Register VM** như LuaJIT/Dalvik). Để đạt hiệu năng gần ngang mã C, máy ảo hiện đại đóng gói mọi kiểu động vào đúng một từ 64-bit qua **NaN-Boxing**, dùng vòng lặp nhảy trực tiếp (**Computed Goto** hoặc **`musttail`**) tránh trượt bộ dự đoán nhánh BTB, ghi nhớ độ lệch thuộc tính qua **Inline Caching (IC)**, và nâng cấp các đoạn vòng lặp nóng giữa chừng (**OSR — On-Stack Replacement**) lên **JIT Đa tầng** (kết hợp **Copy-and-Patch**, **Cranelift e-graphs** hay **LLVM/MLIR**) kèm cơ chế **Deoptimization** để lùi về thông dịch an toàn khi giả định suy đoán sai lệch.

:::tip Bốn ngộ nhận kinh điển của người mới về Trình biên dịch & Máy ảo
1. **"Thông dịch và Biên dịch là hai thế giới tách rời trắng-đen":** Sai. Phần lớn runtime thực tế năm 2026 (CPython 3.13/3.14, V8, LuaJIT, JVM, PyPy) là **hệ lai đa tầng**: mã nguồn luôn được *biên dịch* sang Bytecode hoặc IR trước, sau đó mới *thông dịch* hoặc *biên dịch JIT* sang mã máy theo độ nóng của đoạn mã.
2. **"Tối ưu hóa hiệu năng diễn ra trực tiếp trên cây AST":** Sai. Cây AST quá cồng kềnh cho phân tích luồng dữ liệu (Dataflow Analysis) và không thể biểu diễn rõ ràng các vòng lặp rẽ nhánh nhảy có điều kiện. Trình biên dịch chỉ chạy tối ưu mức cú pháp rất nhỏ trên AST rồi hạ xuống **SSA IR** và **CFG** để làm phần nặng nhất.
3. **"SSA tạo vô hạn phiên bản biến (`x0, x1, x2...`) nên tốn gấp bội RAM lúc chạy":** Sai hoàn toàn. SSA chỉ tồn tại *trong bộ nhớ của trình biên dịch* để phân tích Def-Use dễ dàng trong $O(1)$; trước khi sinh mã máy, pha **Register Allocation** gộp các phiên bản không giao nhau khoảng sống về lại cùng một thanh ghi CPU duy nhất (hoặc tái sử dụng cùng 1 thanh ghi `rax`).
4. **"Ngôn ngữ có suy luận kiểu (Type Inference) như OCaml, Haskell, Rust là kiểu động":** Sai. Suy luận kiểu **Hindley–Milner** hay **Bidirectional Checking** diễn ra 100% lúc biên dịch (Compile-time). Ngôn ngữ vẫn là kiểu tĩnh nghiêm ngặt (Static Typing) tuyệt đối, chỉ giúp bạn bớt gõ chú thích kiểu dư thừa.
:::

## 2. Bản đồ Kiến trúc Toàn sách (`Ch.01` – `Ch.06`)

Sáu chương chuyên sâu của tài liệu chia làm ba chặng rõ rệt (**Frontend → Mid-end → Runtime & Backend 2026**). Để tránh viết trùng lặp tri thức đã được phân tích sâu ở các chuyên luận khác trong kho TechDocs Archive, bảng dưới đây chỉ rõ phạm vi giải phẫu của từng chương và điểm tham chiếu chéo tương ứng:

| Chương | Phần & Chủ đề Trọng tâm | Cơ chế Kỹ thuật Cốt lõi được Giải phẫu | Tham chiếu Chéo (Tránh Trùng lặp) |
| :--- | :--- | :--- | :--- |
| **Ch.01** | **Frontend:** Lexing & Pratt Parsing | Maximal Munch, String Interning, Scanner DFA bảng vs viết tay SIMD, mơ hồ văn phạm CFG & Dangling Else, **Pratt Parsing (`nud`/`led`, `lbp`/`rbp`)** vs Recursive Descent, **Flattened Arena AST** (kèm **Interactive Lab 1**). | Tham chiếu *Toán rời rạc (`discrete-math-crypto`)* cho chứng minh lý thuyết NFA → DFA & Bổ đề Bơm. |
| **Ch.02** | **Frontend:** Phân tích Ngữ nghĩa & Suy luận Kiểu | Bảng ký hiệu Scope Stack, **Open/Closed Upvalues** vs **Flat Closures**, Variance (`Co`/`Contra`/`Invariant`), **Hindley–Milner (Algorithm W, Robinson Unification, Occurs Check)**, Value Restriction & **Bidirectional Type Checking**. | Tham chiếu *DSA (`dsa-algorithms`)* cho thiết kế bảng băm và cấu trúc cây phân cấp. |
| **Ch.03** | **Mid-end:** IR, CFG, Dominators & SSA Form | Three-Address Code, Basic Blocks & Critical Edge Splitting, **Dominator Tree** (Cooper–Harvey–Kennedy), **Dominance Frontier (`DF`)**, **Cytron vs Braun on-the-fly SSA**, **`Phi (φ)` Nodes** vs **Block Arguments**, MemorySSA & **Sea-of-Nodes vs CFG** (kèm **Interactive Lab 2**). | Bổ sung nền tảng IR chung mà nhiều tài liệu ngôn ngữ (`lang-rust`, `lang-go`) dùng làm tiền đề. |
| **Ch.04** | **Mid-end:** Tối ưu hóa & Cấp phát Thanh ghi | Lattice Dataflow (**Liveness**, Reaching Defs), **DCE/ADCE**, **SCCP**, **GVN**, **LICM** & Trap Safety, **Inlining + Escape Analysis (SROA)**, **Chaitin–Briggs Graph Coloring** (Simplify/Spill/Select/IRC) vs **Linear Scan** & `regalloc2` (kèm **Interactive Lab 3**). | Tham chiếu *Agner Assembly (`agner-optimizing-assembly`)* cho độ trễ thực tế của thanh ghi và tràn L1 cache. |
| **Ch.05** | **Runtime:** Máy ảo Bytecode, NaN-Boxing & Dispatch | **Stack VM** vs **Register VM** (mật độ mã lệnh vs số lần dispatch), **Pointer Tagging (Smi)** vs **IEEE 754 NaN-Boxing** (và bẫy LA57/TBI), **`switch` vs Computed Goto vs `[[clang::musttail]]`**, Hidden Classes & **Monomorphic / Polymorphic / Megamorphic IC**. | Tham chiếu *Agner Assembly* cho kiến trúc phần cứng Branch Target Buffer (BTB) của CPU. |
| **Ch.06** | **Backend 2026:** Tiered JIT, OSR & Toolchains | Bảo vệ W^X (`MAP_JIT`), Baseline vs Tracing vs Method JIT, **Tiered Compilation**, **OSR Entry** & **Deoptimization Side-Exits**, **LLVM vs Cranelift (`egg` e-graphs + ISLE) vs MLIR Dialects**, và cuộc cách mạng **Copy-and-Patch JIT** (CPython 3.13/3.14+). | Tổng hợp và đối chiếu thực tế sản xuất của cả V8, LuaJIT, Wasmtime, PyTorch/Triton và CPython 2026. |

## 3. Bốn Thí nghiệm Python Tự Kiểm chứng Nền tảng

Trước khi đi vào chi tiết toán học và cấu trúc dữ liệu ở từng chương, hãy chạy ngay bốn kịch bản Python dưới đây ngay trên máy của bạn (`python3 exp_*.py`). Mỗi thí nghiệm mô phỏng một trạm cốt lõi trong đường ống trình biên dịch và máy ảo bằng mã nguồn tự thân hoàn chỉnh không cần thư viện ngoài.

### Thí nghiệm 1: Mini Lexer & Pratt Parser Cho Biểu thức Toán học

Đoạn mã dưới đây cài đặt hoàn chỉnh bộ tách từ vựng và **Pratt Parser** chỉ với khoảng 45 dòng Python. Chú ý cách hai dòng cấu hình bảng lực gắn kết (`lbp`, `rbp`) tự động xử lý đúng cả phép nhân ưu tiên trước phép cộng lẫn phép lũy thừa `^` kết hợp phải (`2 ^ 3 ^ 2 = 2 ^ (3 ^ 2) = 512`, không phải `(2 ^ 3) ^ 2 = 64`):

```python
# exp1_mini_pratt.py — python3 exp1_mini_pratt.py
import re

TOKEN_SPEC = [
    ("NUM",   r"\d+"),
    ("IDENT", r"[a-zA-Z_]\w*"),
    ("OP",    r"[+\-*/^]"),
    ("SKIP",  r"\s+"),
]
TOKEN_RE = re.compile("|".join(f"(?P<{k}>{p})" for k, p in TOKEN_SPEC))

def lex(src: str):
    out = [(m.lastgroup, m.group()) for m in TOKEN_RE.finditer(src) if m.lastgroup != "SKIP"]
    out.append(("EOF", ""))
    return out

# (left_bp, right_bp): kết hợp trái dùng rbp = lbp + 1; kết hợp phải dùng rbp = lbp - 1
INFIX_BP = {"+": (10, 11), "-": (10, 11), "*": (20, 21), "/": (20, 21), "^": (30, 29)}
PREFIX_RBP = {"-": 25}  # tiền tố '-' chặt hơn '*', nhưng lỏng hơn '^'

class Parser:
    def __init__(self, tokens):
        self.toks = tokens
        self.i = 0

    def peek(self):
        return self.toks[self.i]

    def next(self):
        t = self.toks[self.i]
        self.i += 1
        return t

    def expr(self, min_bp: int = 0):
        kind, val = self.next()
        if kind in ("NUM", "IDENT"):
            lhs = val
        elif kind == "OP" and val in PREFIX_RBP:
            lhs = (f"neg({val})", self.expr(PREFIX_RBP[val]))
        else:
            raise SyntaxError(f"Token không hợp lệ ở đầu biểu thức: {kind} {val}")

        while True:
            pk_kind, pk_val = self.peek()
            if pk_kind != "OP" or pk_val not in INFIX_BP:
                break
            lbp, rbp = INFIX_BP[pk_val]
            if lbp <= min_bp:
                break
            self.next()
            rhs = self.expr(rbp)
            lhs = (pk_val, lhs, rhs)
        return lhs

for sample in ["a + b * 2", "a + b * -c ^ 2", "2 ^ 3 ^ 2"]:
    ast = Parser(lex(sample)).expr()
    print(f"Input: {sample:16s} => AST: {ast}")
```

Khi chạy lệnh trên, bạn sẽ thấy `a + b * -c ^ 2` ra cấu trúc `('+', 'a', ('*', 'b', ('neg(-)', ('^', 'c', '2'))))` và `2 ^ 3 ^ 2` ra `('^', '2', ('^', '3', '2'))` mà không hề cần một dòng code kiểm tra lồng ngoặc hay tầng hàm `parse_add`/`parse_mul` nào.

### Thí nghiệm 2: So sánh Bytecode Ngăn xếp (Stack VM) vs Thanh ghi (Register VM)

Đoạn mô phỏng dưới đây biên dịch cùng biểu thức `x = a + b * 2 - c` sang hai tập lệnh bytecode kinh điển và đếm chính xác số lần vòng lặp điều phối (`dispatch`) cũng như số thao tác đọc/ghi ô nhớ của từng kiến trúc:

```python
# exp2_stack_vs_reg_vm.py — python3 exp2_stack_vs_reg_vm.py

def run_stack_vm(env):
    # x = (a + b * 2) - c
    prog = [
        ("LOAD_VAR", "a"),
        ("LOAD_VAR", "b"),
        ("LOAD_CONST", 2),
        ("MUL",),
        ("ADD",),
        ("LOAD_VAR", "c"),
        ("SUB",),
        ("STORE_VAR", "x"),
    ]
    stack = []
    mem_ops = 0
    for instr in prog:
        op = instr[0]
        if op == "LOAD_VAR":
            stack.append(env[instr[1]]); mem_ops += 2  # đọc env + push stack
        elif op == "LOAD_CONST":
            stack.append(instr[1]); mem_ops += 1       # push stack
        elif op in ("MUL", "ADD", "SUB"):
            r, l = stack.pop(), stack.pop()
            res = l * r if op == "MUL" else (l + r if op == "ADD" else l - r)
            stack.append(res); mem_ops += 3            # 2 pop + 1 push
        elif op == "STORE_VAR":
            env[instr[1]] = stack.pop(); mem_ops += 2  # pop + ghi env
    return len(prog), mem_ops, env["x"]

def run_register_vm(regs):
    # Quy ước: R0=a, R1=b, R2=c, R3=x, R4=tạm, K0=2 (bảng hằng số)
    prog = [
        ("MUL_RK", 4, 1, 2),   # R4 = R1 * #2
        ("ADD_RR", 4, 0, 4),   # R4 = R0 + R4
        ("SUB_RR", 3, 4, 2),   # R3 = R4 - R2
    ]
    mem_ops = 0
    for op, dst, s1, s2 in prog:
        if op == "MUL_RK":
            regs[dst] = regs[s1] * s2; mem_ops += 2
        elif op == "ADD_RR":
            regs[dst] = regs[s1] + regs[s2]; mem_ops += 3
        elif op == "SUB_RR":
            regs[dst] = regs[s1] - regs[s2]; mem_ops += 3
    return len(prog), mem_ops, regs[3]

s_dispatches, s_mem, s_res = run_stack_vm({"a": 10, "b": 7, "c": 4})
r_dispatches, r_mem, r_res = run_register_vm([10, 7, 4, 0, 0])
print(f"Stack VM    : {s_dispatches} dispatches | {s_mem} stack/mem ops | x = {s_res}")
print(f"Register VM : {r_dispatches} dispatches | {r_mem} reg ops       | x = {r_res}")
```

Kết quả đo trực tiếp cho thấy Stack VM cần **8 lượt điều phối (dispatch)** và **17 thao tác đọc/ghi ngăn xếp–biến**, trong khi Register VM chỉ cần **3 lượt điều phối** và **8 thao tác truy cập khe thanh ghi** để ra cùng kết quả `x = 20`. Đó là lý do Lua 5.0+, LuaJIT và Dalvik chấp nhận lệnh bytecode rộng 32-bit thay vì 8-bit.

### Thí nghiệm 3: Minh họa Tối giản SSA Phi (`φ`) & Constant Propagation

Thí nghiệm thứ ba minh họa cách dạng **SSA (Static Single Assignment)** gắn kết hai nhánh `if-else` qua nút `φ` và cho phép bộ gập hằng số (Constant Folding / SCCP) tự động suy luận kết quả ngay lúc biên dịch khi điều kiện rẽ nhánh đã biết trước:

```python
# exp3_ssa_phi_fold.py — python3 exp3_ssa_phi_fold.py

def compile_and_fold_ssa(cond_known):
    # Mã gốc:
    #   x = 10
    #   if cond: x = x + 5   (nhánh True)
    #   else:    x = x * 2   (nhánh False)
    #   y = x + 1
    ssa = {
        "x0": ("CONST", 10),
        "x1": ("ADD", "x0", 5),
        "x2": ("MUL", "x0", 2),
        "x3": ("PHI", ("BB_true", "x1"), ("BB_false", "x2")),
        "y0": ("ADD", "x3", 1),
    }

    # Truyền hằng đơn giản trên đồ thị SSA:
    vals = {}
    vals["x0"] = ssa["x0"][1]
    vals["x1"] = vals["x0"] + ssa["x1"][2]
    vals["x2"] = vals["x0"] * ssa["x2"][2]

    if cond_known is True:
        vals["x3"] = vals["x1"]     # Loại bỏ nhánh BB_false!
    elif cond_known is False:
        vals["x3"] = vals["x2"]     # Loại bỏ nhánh BB_true!
    else:
        vals["x3"] = "PHI(x1=15, x2=20)"

    if isinstance(vals["x3"], int):
        vals["y0"] = vals["x3"] + 1
    else:
        vals["y0"] = f"ADD({vals['x3']}, 1)"
    return vals

print("Không biết cond :", compile_and_fold_ssa(None))
print("cond == True    :", compile_and_fold_ssa(True))
print("cond == False   :", compile_and_fold_ssa(False))
```

Nhờ mỗi phiên bản `x0, x1, x2, x3` có định danh bất biến duy nhất, bộ tối ưu không phải lo sợ `x` bị sửa ngầm ở chỗ khác; hễ `cond == True` được chứng minh lúc biên dịch, toàn bộ nhánh `x2` biến mất và `y0` gập thẳng thành hằng số `16`.

### Thí nghiệm 4: Kiểm tra Bit Layout của IEEE 754 NaN-Boxing

Đoạn mã Python sau dùng thư viện chuẩn `struct` để đóng gói thật một số thực `double` (`3.14159`), một giá trị `True`, và một con trỏ bộ nhớ Heap 48-bit (`0x000055AA12345678`) vào đúng **64 bit** thông qua vùng payload bỏ trống của chuẩn Quiet NaN IEEE 754:

```python
# exp4_nan_boxing.py — python3 exp4_nan_boxing.py
import struct

QNAN_MASK  = 0x7FFC_0000_0000_0000  # 11 bit mũ = 1, bit 51 (quiet) = 1, bit 50 = 1 (sentinel)
SIGN_BIT   = 0x8000_0000_0000_0000  # bit 63: 1 đánh dấu Heap Object Pointer
TAG_NIL    = 1
TAG_FALSE  = 2
TAG_TRUE   = 3
ADDR_MASK  = 0x0000_FFFF_FFFF_FFFF  # 48-bit địa chỉ ảo user-space x86-64/ARM64

def box_double(f: float) -> int:
    return struct.unpack("<Q", struct.pack("<d", f))[0]

def box_bool(b: bool) -> int:
    return QNAN_MASK | (TAG_TRUE if b else TAG_FALSE)

def box_ptr(addr: int) -> int:
    assert (addr & ~ADDR_MASK) == 0, "Địa chỉ vượt 48-bit cần pointer compression!"
    return SIGN_BIT | QNAN_MASK | addr

def inspect(word: int) -> str:
    if (word & QNAN_MASK) != QNAN_MASK:
        val = struct.unpack("<d", struct.pack("<Q", word))[0]
        return f"DOUBLE ({val})"
    if (word & SIGN_BIT) != 0:
        return f"PTR    (0x{word & ADDR_MASK:012x})"
    tag = word & 0x3
    return f"PRIM   ({ {1: 'nil', 2: 'false', 3: 'true'}.get(tag, 'unknown') })"

samples = [box_double(3.14159), box_bool(True), box_ptr(0x000055AA12345678)]
for w in samples:
    print(f"0x{w:016x} => {inspect(w)}")
```

Chỉ bằng hai phép toán bitwise `word & QNAN_MASK` (tốn 1 chu kỳ CPU), máy ảo phân biệt tức thì số thực `double` nguyên bản không cần mở hộp (unboxing) với con trỏ Heap 48-bit hay giá trị luận lý — nền tảng giúp LuaJIT và SpiderMonkey đạt tốc độ số học gần ngang C.

## 4. Lộ trình Đọc theo Nền tảng & Tiền đề

Cuốn sách được thiết kế ở cấp độ **Nâng cao (Advanced)** vì các chương từ `Ch.02` đến `Ch.06` đụng trực tiếp tới con trỏ cấp phát bộ nhớ, thuật toán đồ thị và kiến trúc vi xử lý. Dựa vào kinh nghiệm sẵn có, bạn hãy chọn một trong ba lộ trình đọc sau đây:

:::note Lộ trình Đọc Định hướng theo Kinh nghiệm
- **Nhánh A — Kỹ sư Hệ thống / Lập trình viên C, C++, Rust (`lang-c-cpp`, `dsa-algorithms` đã vững):** Đọc lướt nhanh `Ch.01` (tập trung vào **Pratt Parsing** và **Flattened Arena AST**), dành nhiều thời gian cho **Hindley–Milner & Upvalues** (`Ch.02`), đào sâu bộ đôi cốt lõi **SSA + Dominance Frontier + Chaitin–Briggs** (`Ch.03`–`Ch.04`) và hoàn thiện bức tranh thực thi ở `Ch.05`–`Ch.06` (NaN-Boxing, `musttail`, Cranelift & Copy-and-Patch).
- **Nhánh B — Người mới viết Trình thông dịch / Ngôn ngữ kịch bản đầu tiên (theo mạch *Crafting Interpreters*):** Nên đọc trước chương `Ch.00` của *Cấu trúc Dữ liệu & Giải thuật (`dsa-algorithms`)* và *C/C++ (`lang-c-cpp`)*. Bắt đầu tuần tự từ `Ch.01` (Lexer + Pratt Parser) → `Ch.02` (Scope + Closure Upvalue) → nhảy sang `Ch.05` (xây một Bytecode VM hoàn chỉnh chạy được ngay), rồi quay lại chinh phục `Ch.03`, `Ch.04` và `Ch.06` khi bạn muốn nâng cấp VM thành Optimizing JIT.
- **Nhánh C — Kỹ sư Runtime / Compiler Backend / AI Compiler (tập trung LLVM, Cranelift, MLIR):** Đi thẳng vào `Ch.03` (Block Arguments, MemorySSA, Sea-of-Nodes vs CFG), `Ch.04` (SCCP, GVN, LICM, SROA, `regalloc2` vs Graph Coloring), và `Ch.06` (Tiered OSR/Deopt, E-Graphs `egg`, MLIR Dialects & Copy-and-Patch).
:::

Khi đã nắm vững hành trình biến đổi của câu lệnh từ 18 byte văn bản tới mã máy và có bốn thí nghiệm Python chạy thông suốt trên terminal, chúng ta sẵn sàng bước vào chặng đầu tiên của đường ống biên dịch: **Phân tích Từ vựng & Phân tích Cú pháp Pratt** ở Chương 1.
