# Chương 4: Tối ưu hóa Dataflow (`SCCP`, `GVN`, `LICM`) & Cấp phát Thanh ghi

Ở Chương 3, chúng ta đã đưa mã nguồn về dạng đồ thị khối cơ bản **CFG** và **SSA** — nơi mọi biến chỉ có đúng một nguồn gốc tĩnh. Nhưng IR ở trạng thái mới hạ bậc còn chứa rất nhiều tính toán dư thừa: biến tạm không ai dùng, biểu thức lặp lại giống hệt nhau trong nhiều nhánh, tính toán bất biến bị nhét nhầm vào giữa vòng lặp, và hàng nghìn biến ảo `%v0..%v999` chưa biết đặt vào đâu trên CPU thật. Chương 4 giải phẫu cách **Mid-end** tinh lọc đồ thị SSA qua lý thuyết **Dataflow**, các pass tối ưu hóa kinh điển và bước quyết định cuối cùng trước mã máy: **Cấp phát Thanh ghi (Register Allocation)**.

---

## 1. Khung Phân tích Luồng Dữ liệu (Dataflow Analysis & Liveness)

### Lớp 1 — Bài toán & Trực giác Thực tế

Một trình tối ưu hóa tuyệt đối không được phép đoán mò: muốn xóa một biến hay gộp hai biểu thức, nó phải **chứng minh chắc chắn 100%** điều đó đúng trên *mọi đường chạy có thể xảy ra* (kể cả khi có vòng lặp rẽ nhánh). **Phân tích Luồng Dữ liệu (Dataflow Analysis)** mô hình hóa việc thu thập tri thức tĩnh qua các khối cơ bản (Basic Blocks) thành một bài toán tìm **Điểm Bất động (Fixed-Point)** trên một mạng thứ tự hữu hạn (**Lattice**).

### Lớp 2 — Giải phẫu Cơ chế: Forward vs Backward & Liveness Analysis

Mọi phân tích Dataflow đều xác định hai tập trạng thái ở ranh giới vào (`IN[B]`) và ra (`OUT[B]`) của mỗi khối `B`, cập nhật lặp qua hàm chuyển (**Transfer Function**) và phép hợp nhất (**Meet Operator `⊓`**, thường là phép hợp `∪` cho phân tích *May* hoặc phép giao `∩` cho phân tích *Must*):

| Thuộc tính | Phân tích Thuận (Forward Analysis) | Phân tích Ngược (Backward Analysis) |
| :--- | :--- | :--- |
| **Chiều lan truyền** | Từ `Entry` xuôi xuống `Exit` (duyệt theo thứ tự **RPO**). | Từ `Exit` ngược lên `Entry` (duyệt theo thứ tự **Postorder**). |
| **Phương trình cơ bản** | `IN[B] = ⊓_{P ∈ pred(B)} OUT[P]`<br>`OUT[B] = GEN[B] ∪ (IN[B] - KILL[B])` | `OUT[B] = ⊓_{S ∈ succ(B)} IN[S]`<br>`IN[B] = USE[B] ∪ (OUT[B] - DEF[B])` |
| **Ví dụ điển hình** | Reaching Definitions, Available Expressions, Constant Propagation. | **Liveness Analysis (Phân tích Biến Sống)**, Very Busy Expressions. |

Trong đó, **Liveness Analysis** là nền tảng trực tiếp của cả xóa mã chết lẫn cấp phát thanh ghi. Một biến `v` được gọi là **sống (Live)** tại điểm chương trình `p` nếu tồn tại ít nhất một đường đi từ `p` tới một lệnh đọc `v` mà không đi qua lệnh ghi đè nào lên `v` ở giữa. Trên từng khối `B`:
- `USE[B]`: Tập các biến được *đọc trước khi bị gán lại* bên trong `B`.
- `DEF[B]`: Tập các biến được *gán giá trị* bên trong `B`.
- Phương trình hội tụ:
  $$\text{live\_out}[B] = \bigcup_{S \in \text{succ}(B)} \text{live\_in}[S], \qquad \text{live\_in}[B] = \text{USE}[B] \cup (\text{live\_out}[B] \setminus \text{DEF}[B])$$

*(Lưu ý tinh tế trên SSA với nút `φ`)*: Khi `succ` chứa lệnh `x1 = φ(BB0: x0, BB4: x4)`, giá trị `x0` chỉ được coi là `USE` tại **cuối cạnh ra của `BB0`**, còn `x4` chỉ được coi là `USE` tại **cuối cạnh ra của `BB4`** — không phải đầu khối `succ`! Nếu nhầm đặt cả `x0` và `x4` sống tại đầu khối `succ`, đồ thị giao thoa thanh ghi sẽ gán nhầm xung đột giữa chúng!

```python
# liveness_worklist.py — Tính fixed-point Liveness Analysis ngược trên CFG
def compute_liveness(blocks, succs, preds, use_sets, def_sets):
    live_in  = {b: set() for b in blocks}
    live_out = {b: set() for b in blocks}
    worklist = list(reversed(blocks))  # Duyệt ngược Postorder để hội tụ nhanh!

    while worklist:
        b = worklist.pop(0)
        new_out = set()
        for s in succs[b]:
            new_out |= live_in[s]
        new_in = use_sets[b] | (new_out - def_sets[b])

        if new_in != live_in[b] or new_out != live_out[b]:
            live_out[b] = new_out
            live_in[b] = new_in
            for p in preds[b]:
                if p not in worklist:
                    worklist.append(p)
    return live_in, live_out
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Thay vì cập nhật toàn bộ khối trong mỗi vòng lặp cho tới khi hội tụ ($O(N^2)$), trình biên dịch sản xuất dùng **Worklist Algorithm** kết hợp hàng đợi ưu tiên theo thứ tự RPO (cho Forward) hoặc Postorder (cho Backward) và nén tập biến bằng **Sparse BitVectors**. Hơn nữa, ngay khi dữ liệu đã ở dạng SSA, nhiều phân tích Forward như Reaching Definitions trở thành tầm thường $O(1)$ vì mỗi biến chỉ có đúng 1 định nghĩa duy nhất; các tối ưu hóa hiện đại chuyển từ "Dense Dataflow" sang **Sparse SSA Algorithms** chỉ duyệt theo các cạnh Def-Use thực sự tồn tại.

---

## 2. Bộ Tứ Tối ưu hóa SSA Cốt lõi (`DCE`, `SCCP`, `GVN`, `LICM`)

### Lớp 1 — Bài toán & Trực giác Thực tế

Sức mạnh thật sự của SSA bộc lộ khi chạy chuỗi tối ưu hóa lặp qua nhau: loại bỏ nhánh thừa làm lộ ra hằng số mới, hằng số mới lại biến một biểu thức trong vòng lặp thành bất biến, và nhấc phép tính ra khỏi vòng lặp lại để lại mã chết phía sau. Bốn thuật toán kinh điển dưới đây là xương sống của mọi Mid-end hiện đại.

### Lớp 2 — Giải phẫu Cơ chế: Bốn Đường kiếm Trên SSA

#### 1. DCE & ADCE (Dead Code Elimination / Aggressive DCE)
- **Trivial SSA DCE:** Trên SSA, mỗi giá trị giữ bộ đếm hoặc danh sách người dùng (`uses_count`). Nếu một lệnh thuần túy (không có hiệu ứng phụ như I/O, Store bộ nhớ, Call chưa chứng minh thuần, Return) có `uses == 0`, ta xóa ngay lệnh đó — rồi giảm `uses` của các toán hạng đầu vào nó; nếu một toán hạng tụt về `0`, đẩy tiếp vào worklist xóa dây chuyền!
- **Aggressive DCE (ADCE):** Tuy nhiên, Trivial DCE bất lực trước một vòng lặp vô dụng tự cộng biến `i = i + 1` vì `i` vẫn dùng chính `i` (`uses > 0`). **ADCE** đảo ngược tư duy: mặc định coi *tất cả các lệnh đều CHẾT*, chỉ đánh dấu **SỐNG** các lệnh gốc có hiệu ứng thực (`ret`, `store`, `call` có side-effect), rồi lan ngược từ các lệnh sống theo cạnh **Def-Use** và **Control Dependence** (lệnh nhảy `br` nào quyết định khối chứa lệnh sống có chạy hay không). Mọi khối/lệnh không được đánh dấu bị xóa sạch, kể cả cả một vòng lặp tính toán thừa!

#### 2. SCCP (Sparse Conditional Constant Propagation — Wegman & Zadeck 1991)
Nếu chạy Gập Hằng số (Constant Propagation) và Xóa Nhánh Chết (Dead Branch Elimination) tách rời nhau, chúng sẽ bỏ lỡ nhiều cơ hội tối ưu. **SCCP** giải quyết cả hai **đồng thời** trên một Lattice 3 tầng cực kỳ thanh lịch cho mỗi biến SSA:
- `⊤` (**Top / Undefined**): Chưa được thăm hoặc chưa biết bất kỳ giá trị nào (trạng thái lạc quan ban đầu).
- `Const(c)`: Đã thấy đúng một hằng số cụ thể `c` duy nhất trên mọi đường đi khả đạt tới đây.
- `⊥` (**Bottom / Overdefined**): Có thể nhận từ 2 giá trị khác nhau trở lên (hoặc đến từ tham số ngoài/đọc bộ nhớ).

Quy tắc gặp nhau: `⊤ ⊓ c = c`, `c1 ⊓ c2 = ⊥` (nếu `c1 != c2`), và `⊥ ⊓ x = ⊥`. Nhờ giữ **hai hàng đợi song song** (`CFGWorklist` các cạnh khối khả đạt và `SSAWorklist` các cạnh Def-Use), SCCP chỉ kích hoạt các cạnh thực sự khả đạt: nếu `x0 = 1` và nhánh `if (x0 == 1)` luôn đúng, cạnh nhánh `else` không bao giờ được đẩy vào `CFGWorklist` — nên tại nút `φ(then: 42, else: y_runtime)` ở điểm hội tụ, toán hạng từ nhánh `else` vẫn ở trạng thái `⊤`, khiến `42 ⊓ ⊤ = 42`! Cả nút `φ` gập thẳng thành hằng số `42` mà phân tích thường không bao giờ làm được!

#### 3. GVN (Global Value Numbering)
Local Value Numbering chỉ phát hiện hai biểu thức giống nhau (`a + b`) trong cùng một Basic Block. **GVN** mở rộng ra toàn bộ hàm bằng cách duyệt theo thứ tự từ trên xuống dưới của **Cây Thống trị (Dominator Tree)** với một bảng băm phân cấp phạm vi (**Scoped Hash Table**):
- Mỗi giá trị nhận một mã định danh tương đương gọi là **Value Number (VN)**.
- Với phép toán thuần như `%t = add %x, %y` (với phép giao hoán, chuẩn hóa thứ tự `vn(%x) <= vn(%y)` để `a + b` khớp `b + a`), GVN tính khóa băm `("add", vn(%x), vn(%y))`.
- Nếu khóa đã tồn tại ở một khối thống trị phía trên (`dominator`), `%t` được thay thẳng bằng kết quả đã tính trước đó! Khi thoát khỏi nhánh con của Dominator Tree, bảng băm tự động hoàn tác các mục cục bộ của nhánh đó.

#### 4. LICM (Loop-Invariant Code Motion) & Bẫy An toàn Bẫy (Trap Safety)
Trước hết, làm sao tìm vòng lặp trong một CFG bất kỳ? Dùng định nghĩa **Vòng lặp Tự nhiên (Natural Loop)** từ Chương 3: một cạnh `u -> h` là **Back-edge** khi đầu đích `h` thống trị `u` (`h dom u`). Tập các nút của vòng lặp tự nhiên gồm `h` và tất cả các nút có thể đi ngược tới `u` mà không đi qua `h`. Để có chỗ đặt mã nhấc ra, compiler chèn một khối đệm **Preheader** nằm ngay trước đầu vòng lặp `h`.

Một lệnh `x = a op b` trong vòng lặp là **Bất biến Vòng lặp (Loop-Invariant)** nếu mọi toán hạng `a, b` đều là hằng số, được định nghĩa *bên ngoài* vòng lặp, hoặc bản thân chúng cũng đã được đánh dấu bất biến. Tuy nhiên, **CẤM nhấc lệnh ra Preheader một cách mù quáng** nếu vi phạm hai điều kiện an toàn:
1. **Trap Safety:** Giả sử vòng lặp có lệnh `t = 100 / k`, nhưng thực tế với `n == 0` vòng lặp *không chạy lần nào*, và nếu `k == 0` thì lệnh chia đó đáng lẽ không bao giờ xảy ra. Nếu nhấc `100 / k` lên Preheader, chương trình sẽ **văng lỗi chia cho 0 (SIGFPE)** hoặc lỗi đọc con trỏ NULL dù lẽ ra không lỗi! Chỉ được phép suy đoán nhấc lệnh (Speculative Hoist) nếu lệnh *không thể gây bẫy (trapping)*, HOẶC khối chứa lệnh đó **thống trị mọi cổng thoát (Exits)** của vòng lặp và vòng lặp chắc chắn chạy `>= 1` lần.
2. **Dominance của định nghĩa:** Trong SSA, khối chứa lệnh nhấc lên Preheader luôn thống trị mọi nơi dùng nó bên trong vòng lặp, nên điều kiện này tự động thỏa mãn dễ dàng!

:::concept Tổng kết Sức mạnh Kết hợp trên SSA
Một vòng lặp `for (i = 0; i < n; i++) { a[i] = (x + 1) * (2 + 3); }` sau 1 lượt chạy bộ tứ trên SSA:
1. **SCCP** gập `2 + 3` thành hằng `5`.
2. **GVN** phát hiện `(x + 1) * 5` lặp lại nếu có biểu thức đồng dạng ở nhánh khác.
3. **LICM** chứng minh `x + 1` và `* 5` bất biến và không thể gây bẫy -> nhấc `%inv = mul (add x, 1), 5` ra khối **Preheader** chỉ tính 1 lần duy nhất trước vòng lặp!
4. **ADCE** xóa sạch phần mã dư trong thân vòng lặp, chỉ giữ lại lệnh ghi bộ nhớ `a[i] = %inv`.

```text
  [TRƯỚC TỐI ƯU]                         [SAU SCCP + LICM (Preheader) + ADCE]
  entry:                                 preheader:
    br loop                                %c5  = add 2, 3         ; (SCCP -> 5)
  loop:                                    %t0  = add %x, 1        ; (LICM hoisted!)
    %i = phi [0, entry], [%inext, loop]    %inv = mul %t0, 5       ; (LICM hoisted!)
    %c5  = add 2, 3                        br loop
    %t0  = add %x, 1                     loop:
    %val = mul %t0, %c5                    %i = phi [0, preheader], [%inext, loop]
    store %val, a[%i]                      store %inv, a[%i]       ; Vòng lặp giảm 3 phép tính/vòng!
    %inext = add %i, 1                     %inext = add %i, 1
    br (%inext < %n), loop, exit           br (%inext < %n), loop, exit
```
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs

Không tồn tại một "thứ tự pass tối ưu toàn năng" (**Phase Ordering Problem**): chạy LICM trước GVN hay GVN trước Inlining có thể cho mã máy khác nhau tùy hàm. Vì vậy LLVM PassManager (`O2`/`O3`) chạy các pass theo cụm lặp lại nhiều vòng; trong khi đó, xu hướng năm 2026 như **E-Graphs (`egg`)** trong Cranelift thử giải quyết Phase Ordering bằng cách lưu đồng thời nhiều biểu thức tương đương vào một đồ thị hợp nhất trước khi trích xuất phương án rẻ nhất.

---

## 3. Function Inlining & Escape Analysis (SROA)

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong lập trình sạch, lập trình viên tách hàm nhỏ liên tục (`point.distance_sq()`, `vec.push()`, `Option::map(...)`). Nhưng mỗi lời gọi hàm xuyên qua biên hàm là một "bức tường mù" đối với các tối ưu hóa nội hàm: SCCP, GVN hay LICM đều dừng lại trước lệnh `call` vì không biết bên trong làm gì. Hơn thế nữa, các hàm nhỏ thường trả về `struct` hoặc cấp phát đối tượng trung gian trên Heap, tạo áp lực khổng lồ cho `malloc` và bộ thu gom rác (GC).

### Lớp 2 — Giải phẫu Cơ chế: Inlining Cost Model & Escape Analysis -> SROA

1. **Function Inlining ("Mẹ của mọi Tối ưu hóa"):** Chép thân hàm được gọi (`callee`) thay thế trực tiếp vào vị trí lời gọi ở hàm gọi (`caller`). Ngay lập tức, tham số hằng `foo(true, 0)` chảy thẳng vào thân hàm -> kích hoạt SCCP xóa sạch các nhánh `if` thừa, bỏ luôn chi phí `call`/`ret` và lưu/khôi phục thanh ghi ABI!
   - *Ranh giới Cost Model:* Nếu nội tuyến vô tội vạ mọi hàm, kích thước mã nhị phân phình to khổng lồ (**Code Bloat**), làm tràn **L1 Instruction Cache (32 KB)** khiến tốc độ còn chậm hơn lúc chưa nội tuyến! Do đó bộ quyết định Inliner chấm điểm theo: kích thước IR của `callee`, số lời gọi duy nhất (One-Call-Site luôn nội tuyến miễn phí vì tổng kích thước giảm!), hằng số truyền vào tham số, và dữ liệu thực tế từ **PGO (Profile-Guided Optimization)** — ưu tiên nội tuyến ở các điểm gọi nóng nhất và tuyệt đối *không* nội tuyến vào các nhánh xử lý lỗi lạnh (Cold Paths).

2. **Escape Analysis & SROA (Scalar Replacement of Aggregates):**
   Sau khi nội tuyến một đoạn mã kiểu:
   ```rust
   let p = Box::new(Point { x: a + 1, y: b * 2 }); // hoặc new Point(a+1, b*2) trong Java/Go
   return p.x + p.y;
   ```
   Bộ **Phân tích Thoát Phạm vi (Escape Analysis)** dựng đồ thị điểm trỏ (**Connection Graph**) kiểm tra xem con trỏ `p` có bao giờ bị trả về ngoài hàm, gán vào biến toàn cục, lưu vào cấu trúc Heap khác hay truyền sang luồng khác không. Nếu chứng minh `p` **không thoát khỏi hàm (`NoEscape`)**:
   - Pha **SROA (Scalar Replacement of Aggregates)** xé bỏ hoàn toàn cấu trúc hộp `Point`! Hai trường `p.x` và `p.y` biến thành hai biến vô hướng SSA độc lập `%px = add %a, 1` và `%py = mul %b, 2` nằm thẳng trên thanh ghi CPU.
   - Kết quả: **0 byte cấp phát Heap, 0 byte chạm Stack, 0 công việc cho GC!**

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong Go, JVM HotSpot C2, V8 và LLVM năm 2026, bộ đôi **Inlining + SROA/Escape Analysis** quyết định phần lớn khoảng cách hiệu năng giữa mã trừu tượng cao cấp (Iterator, Optional, Result, Lambda) và mã C viết tay. Tuy nhiên, Escape Analysis rất nhạy cảm với bất kỳ cạnh gọi ảo (virtual call) hoặc nhánh lạnh (`log_error(obj)`) nào chưa được nội tuyến: chỉ một nhánh `if (unlikely_err) throw_with(p);` đủ làm `p` bị đánh dấu *MayEscape* và ép cấp phát lên Heap. Vì thế các trình biên dịch hiện đại hỗ trợ **Partial Escape Analysis (GraalVM / Go / V8)** chỉ cấp phát `p` lùi lại vào đúng bên trong nhánh `unlikely_err` nếu nhánh đó thực sự chạy!

---

## 4. Cấp phát Thanh ghi: Tô màu Đồ thị (Chaitin–Briggs)

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong IR SSA, ta giả vờ CPU có **vô hạn thanh ghi ảo (`v0, v1, ..., v500`)**. Nhưng khi sinh mã máy thật, x86-64 chỉ có ~14–16 thanh ghi đa dụng (RISC-V / ARM64 có ~28–31 thanh ghi, hoặc bài toán thực tế có `K = 3` thanh ghi rảnh `R0, R1, R2` sau khi trừ các thanh ghi cố định). Làm thế nào ánh xạ `N` biến ảo vào `K` thanh ghi vật lý sao cho:
1. Hai biến cùng đang giữ giá trị sống đồng thời **tuyệt đối không dùng chung thanh ghi**, và
2. Nếu bắt buộc phải đẩy bớt biến ra bộ nhớ Stack (**Spilling**), ta chỉ đẩy biến ít dùng nhất ngoài vòng lặp để không giết chết hiệu năng?

### Lớp 2 — Giải phẫu Cơ chế: Đồ thị Giao thoa & 4 Pha Chaitin–Briggs

:::concept Giải phẫu Cấp phát Thanh ghi Chaitin–Briggs (`K` màu)
Từ bảng **Liveness Analysis**, mỗi biến ảo `v` sở hữu một tập điểm chương trình nơi nó còn sống (**Live Range**).
1. **Dựng Đồ thị Giao thoa (Interference Graph):** Mỗi biến ảo là một đỉnh. Hai đỉnh `u` và `v` nối với nhau bằng một cạnh vô hướng nếu khoảng sống của `u` và `v` giao nhau ($\max(\text{start}_u, \text{start}_v) < \min(\text{end}_u, \text{end}_v)$ — với nửa khoảng `[start, end)`).
2. **Định lý K-Tô màu:** Nếu một đỉnh `v` có số hàng xóm $\text{deg}(v) < K$, bất kể các hàng xóm của `v` chọn màu gì trong $K$ màu, ta **LUÔN CHẮC CHẮN** còn ít nhất 1 màu dư cho `v`!

**Quy trình 4 pha lặp Chaitin (1981) + Briggs Optimistic Coloring (1989):**
- **Build:** Dựng Đồ thị Giao thoa và tính **Spill Cost** cho từng biến (tổng trọng số sử dụng $10^{\text{loop\_depth}}$ cho mỗi lần đọc/ghi).
- **Simplify:** Lần lượt tìm và gỡ các đỉnh có $\text{deg}(v) < K$ ra khỏi đồ thị, đẩy chúng vào **Select Stack**. (Khi gỡ `v`, bậc các đỉnh kề `v` tự động giảm theo, kích hoạt hiệu ứng domino!).
- **Potential Spill (khi mọi đỉnh còn lại đều có $\text{deg} \ge K$):** Không bỏ cuộc ngay như Chaitin nguyên thủy! Briggs chọn đỉnh có tỉ lệ **`cost(v) / deg(v)` nhỏ nhất**, đánh dấu là *Potential Spill*, gỡ nó ra đẩy lên Stack như bình thường với hy vọng lạc quan rằng các hàng xóm của nó về sau có thể trùng màu nhau!
- **Select (Tô màu ngược từ đỉnh Stack):** Pop từng đỉnh `v` từ Stack đưa trở lại đồ thị và chọn màu đầu tiên trong `{R0, ..., R_{K-1}}` chưa bị hàng xóm nào đã tô sử dụng. Nếu tới một đỉnh *Potential Spill* mà hàng xóm đã chiếm hết cả $K$ màu, đỉnh đó mới chính thức trở thành **Actual Spill** -> sinh lệnh `SPILL [sp+offset]`, viết lại code chèn nạp/lưu ngắn ngủi quanh điểm dùng và lặp lại!
:::

Hãy kiểm chứng từng bước thuật toán trên chính bộ dữ liệu thực của **Interactive Lab 3** (6 biến ảo `v0..v5` trên đoạn lệnh `1..10`, với `K = 3` thanh ghi vật lý `R0, R1, R2`), tính toán xác thực trực tiếp bằng Python:

```python
# chaitin_vs_linear_scan.py — Đối chứng Graph Coloring vs Linear Scan (K = 3)
INTERVALS = {
    "v0": (1, 10, 30),  # (start, end, spill_cost): biến nóng cộng dồn vòng ngoài & trong
    "v1": (2,  8, 20),  # loop_stride
    "v2": (3,  6, 16),  # arr_base
    "v3": (4,  6,  2),  # cold_tmp: chỉ đọc 2 lần, cost rất thấp = 2!
    "v4": (6,  9, 14),  # tail_mul
    "v5": (8, 10, 10),  # ret_acc
}
K, REGS = 3, ["R0", "R1", "R2"]
VARS = sorted(INTERVALS)

# 1. Dựng Đồ thị Giao thoa (10 cạnh)
adj = {v: set() for v in VARS}
for i, u in enumerate(VARS):
    for v in VARS[i + 1:]:
        if max(INTERVALS[u][0], INTERVALS[v][0]) < min(INTERVALS[u][1], INTERVALS[v][1]):
            adj[u].add(v); adj[v].add(u)

print("Bậc ban đầu:", {v: len(adj[v]) for v in VARS})

# 2. Simplify & Potential Spill (Chaitin-Briggs)
rem = {v: set(adj[v]) for v in VARS}
stack = []
while rem:
    low = sorted(v for v, ns in rem.items() if len(ns) < K)
    if low:
        pick, kind = low[0], "SIMPLIFY"
    else:
        pick = min(sorted(rem), key=lambda v: INTERVALS[v][2] / len(rem[v]))
        kind = "POTENTIAL_SPILL"
    stack.append((pick, kind, len(rem[pick])))
    del rem[pick]
    for u in rem: rem[u].discard(pick)

print("Ngăn xếp Simplify/Spill:", stack)

# 3. Select (Pop ngược & Tô màu)
colors = {}
for node, _, _ in reversed(stack):
    used = {colors[n] for n in adj[node] if n in colors}
    avail = [r for r in REGS if r not in used]
    colors[node] = avail[0] if avail else "SPILL[sp+0]"

cb_cost = sum(INTERVALS[v][2] for v, c in colors.items() if c.startswith("SPILL"))
print("Chaitin-Briggs Colors  :", colors, "| Spill cost =", cb_cost)
```

Kết quả chạy chính xác từng phép tính trên 10 cạnh giao thoa:
- **Bậc ban đầu:** `v0:5, v1:4, v2:3, v3:3, v4:3, v5:2`.
- **Pha Simplify & Potential Spill:**
  1. Gỡ `v5` (`deg=2 < 3`) → bậc của `v4` giảm từ `3` xuống `2`.
  2. Gỡ `v4` (`deg=2 < 3`) → lúc này chỉ còn đúng **4-clique `{v0, v1, v2, v3}`** mà cả 4 đỉnh đều có `deg = 3 >= K`!
  3. Tính chỉ số `cost / deg`: `v3` (`2 / 3 = 0.67`), `v2` (`16 / 3 = 5.33`), `v1` (`20 / 3 = 6.67`), `v0` (`30 / 3 = 10.0`). Chọn **`v3` làm Potential Spill**!
  4. Ngay khi gỡ `v3`, bậc của `v0, v1, v2` đồng loạt hạ xuống `2 < 3` → gỡ sạch `v0`, `v1`, `v2`!
- **Pha Select (pop từ đỉnh xuống đáy):** `v2 -> R0`, `v1 -> R1`, `v0 -> R2`, tới `v3*` thấy 3 hàng xóm đã chiếm đủ `{R0, R1, R2}` nên `v3 -> SPILL[sp+0]`, rồi `v4 -> R0`, `v5 -> R1`.
- **Kết quả:** Toàn bộ 10 cạnh không có xung đột nào, biến nóng `v0` (`cost = 30`) nằm yên trong `R2`, và **tổng chi phí spill chỉ đúng `2`**!

Trong trình biên dịch sản xuất AOT (như **Iterated Register Coalescing — George & Appel**), giữa pha Simplify và Spill còn có pha **Coalesce** hợp nhất hai đỉnh của lệnh sao chép `MOVE dst, src` thành một đỉnh duy nhất nếu sự hợp nhất đó bảo đảm an toàn không làm tăng spill (tiêu chuẩn Briggs hoặc George conservative coalescing), xóa bỏ hàng nghìn lệnh `mov` dư thừa.

---

## 5. Linear Scan vs Graph Coloring & Thực tế Năm 2026

### Lớp 1 — Bài toán & Trực giác Thực tế

Chaitin–Briggs cho mã máy tuyệt đẹp nhưng lại quá chậm đối với **JIT Compiler**: việc dựng ma trận/tập kề của Đồ thị Giao thoa tốn thời gian và bộ nhớ $O(N^2)$ trong trường hợp xấu nhất (một hàm tự động sinh có 5.000 biến sống dài có thể tạo ra 12 triệu cạnh giao thoa!). Trong khi đó, trình biên dịch JIT chỉ có vài trăm micro-giây để biên dịch một hàm ngay trong lúc người dùng đang cuộn trang web.

### Lớp 2 — Giải phẫu Cơ chế: Poletto–Sarkar Linear Scan ($O(N \log K)$)

Thuật toán **Linear Scan (Poletto & Sarkar, 1999)** bỏ qua hoàn toàn Đồ thị Giao thoa, làm việc trực tiếp trên các khoảng sống tuyến tính `[start, end)` đã sắp xếp theo điểm bắt đầu `start`:

```text
  Các biến sắp xếp theo start: v0[1,10), v1[2,8), v2[3,6), v3[4,6), v4[6,9), v5[8,10)
  (K = 3 thanh ghi: R0, R1, R2)

  p=1..3: v0->R0, v1->R1, v2->R2. Tập active (xếp theo end): [v2(6), v1(8), v0(10)]
  p=4   : Gặp v3[4,6). Chưa ai hết hạn, active đủ K=3!
          Quy tắc Poletto-Sarkar: đuổi biến có `end` xa nhất trong active -> chọn v0 (end=10 > 6)!
          => SPILL v0 ra [sp+0] (tốn cost = 30!), gán R0 cho v3!
  p=6   : v2(end=6) & v3(end=6) hết hạn trả R2, R0 -> cấp R0 cho v4[6,9).
  p=8   : v1(end=8) hết hạn trả R1 -> cấp R1 cho v5[8,10).
```

```python
# linear_scan_sim.py — Thuật toán Poletto-Sarkar Linear Scan O(N log K)
def linear_scan(intervals, K=3):
    regs = [f"R{i}" for i in range(K)]
    active, alloc = [], {}
    for var, start, end in sorted(intervals, key=lambda x: (x[1], x[2])):
        # 1. Giải phóng các khoảng đã hết hạn trước `start`
        still = []
        for a_var, a_end in active:
            if a_end <= start:
                if alloc[a_var] in regs:
                    pass
            else:
                still.append((a_var, a_end))
        active = sorted(still, key=lambda x: x[1])
        used = {alloc[a] for a, _ in active}
        free = [r for r in regs if r not in used]

        # 2. Nếu hết thanh ghi: đuổi biến có `end` xa nhất (spill_at_interval)
        if not free:
            furthest_var, furthest_end = active[-1]
            if furthest_end > end:
                alloc[var] = alloc[furthest_var]
                alloc[furthest_var] = "SPILL[sp+0]"
                active[-1] = (var, end)
                active.sort(key=lambda x: x[1])
            else:
                alloc[var] = "SPILL[sp+0]"
        else:
            alloc[var] = free[0]
            active.append((var, end))
            active.sort(key=lambda x: x[1])
    return alloc
```

So sánh trực tiếp kết quả giữa hai thuật toán trên cùng 6 khoảng sống ở trên:

| Tiêu chí Đối chiếu | Chaitin–Briggs Graph Coloring | Poletto–Sarkar Linear Scan |
| :--- | :--- | :--- |
| **Độ phức tạp biên dịch** | $O(N^2)$ dựng và rút gọn đồ thị giao thoa. | **$O(N \log K)$** quét một lượt qua mảng khoảng sống (nhanh hơn 5–20x). |
| **Biến bị Spill (trong ví dụ)** | **`v3` (`cost = 2`)** — chọn thông minh theo `cost / deg`. | **`v0` (`cost = 30`)** — đuổi mù theo `end` xa nhất (đắt gấp **15x**!). |
| **Khoảng trống sống (Lifetime Holes)** | Tự nhiên không tạo cạnh giao thoa ở khoảng chết. | Bản 1999 xem `[start, end)` đặc kín nên cấp phát thừa; cần bản mở rộng Wimmer–Franz (2010). |
| **Vị trí ứng dụng thực tế** | AOT (`GCC IRA`, peak JIT tối ưu cao). | Tier-1 / Mid-tier JIT (`HotSpot C1`, `LuaJIT`, `V8 Maglev`). |

*(Tham chiếu phần cứng: Chi phí thực tế của một lệnh Spill `mov [rsp+offset], rax` vs giữ thanh ghi — cũng như áp lực Rename Register File trong CPU Out-of-Order — được giải phẫu chi tiết trong chuyên luận `agner-optimizing-assembly`).*

:::modern2026 Thực tế Bộ Cấp phát Thanh ghi Năm 2026: Live-Range Splitting, LLVM Greedy & Cranelift `regalloc2` | status=evolved
Đến năm 2026, ranh giới cứng giữa "Graph Coloring chậm mà tốt" và "Linear Scan nhanh mà kém" đã được xóa nhòa bởi thế hệ bộ cấp phát **Hybrid Live-Range Splitting**:
- **LLVM `RegAllocGreedy`:** Không còn dùng thuần Chaitin–Briggs cho AOT mặc định! `RegAllocGreedy` xếp hạng các khoảng sống theo **Spill Weight** (tính mật độ sử dụng theo vòng lặp), cấp phát biến nóng nhất trước, và khi đụng độ thanh ghi thì dùng **Live-Range Splitting** — cắt đôi một khoảng dài (giữ `v0` trong thanh ghi ở bên trong vòng lặp nóng, chỉ spill ở đoạn code lạnh bên ngoài) thay vì đẩy cả biến ra Stack!
- **Cranelift `regalloc2` (Ion / Backtracking Allocator):** Thiết kế bằng Rust cho Wasmtime và `rustc_codegen_cranelift`, áp dụng thuật toán Ion kết hợp biểu diễn **SSA + Bundled Live Ranges** với phân tách nhánh (*spill-bundle splitting*), đạt tốc độ biên dịch phù hợp JIT nhưng chất lượng mã tiệm cận LLVM.
- **SSA Linear Scan (Wimmer & Franz):** Tối ưu riêng cho dạng SSA bằng cách kết hợp thẳng khoảng sống có lỗ hổng (**Lifetime Holes**), cho phép đặt biến ngắn ngủi chen vào giữa khoảng trống khi một biến dài tạm thời không hoạt động ở nhánh khác.
:::

### Lớp 3 — Trade-offs Tổng kết Mid-end

Nếu bạn đang xây dựng một trình biên dịch AOT hoặc một Backend chạy ngoại tuyến, hãy đầu tư vào **Live-Range Splitting** hoặc **Chaitin–Briggs + Iterated Coalescing** vì người dùng sẵn sàng đợi thêm vài trăm mili-giây lúc build để đổi lấy 15–30% tốc độ vòng lặp nóng suốt nhiều năm. Ngược lại, nếu bạn xây dựng một trình biên dịch JIT chạy ngay khi mở ứng dụng, **Linear Scan (hoặc Fast-Mode của `regalloc2`)** kết hợp lưu ý trọng số vòng lặp đơn giản là điểm cân bằng vàng giữa thời gian biên dịch và hiệu năng mã máy.
