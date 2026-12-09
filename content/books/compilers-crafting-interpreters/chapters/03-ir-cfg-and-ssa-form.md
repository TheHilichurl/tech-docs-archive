# Chương 3: Biểu diễn Trung gian, Đồ thị CFG, Dominators & Dạng SSA (`Phi` Nodes)

Nếu Frontend là nơi trình biên dịch học cách *"hiểu ý định con người"*, thì **Mid-end** là nơi nó rũ bỏ hoàn toàn lớp vỏ cú pháp cầu kỳ để nói ngôn ngữ thuần túy của tối ưu hóa: **Biểu diễn Trung gian (Intermediate Representation — IR)** và **Dạng Gán Đơn Tĩnh (Static Single Assignment — SSA)**. Gần như mọi phép màu tăng tốc của GCC, LLVM, Cranelift, V8 hay Go compiler đều bắt nguồn từ một bất biến đơn giản nhưng uy lực tuyệt đối được xây dựng trong chương này.

---

## 1. Three-Address Code (TAC), Basic Blocks & Đồ thị Luồng Điều khiển (CFG)

### Lớp 1 — Bài toán & Trực giác Thực tế

Tại sao ta không chạy thẳng các bước tối ưu hóa (như xóa mã chết, gập hằng số, kéo phép tính ra khỏi vòng lặp) ngay trên cây AST? Có ba lý do kỹ thuật chí mạng:
1. **Cấu trúc lồng nhau che giấu thứ tự thực thi:** Biểu thức `(a + b) * (a + b)` nằm ở hai nhánh cây tách rời nhau, và phép gọi hàm hay toán tử ngắn mạch `a && b()` có thứ tự rẽ nhánh ngầm định bên trong nút AST.
2. **Không thể nhảy tự do (Arbitrary Jumps):** Vòng lặp `while`, `for`, `break`, `continue`, `try/catch` nằm trong các nút cây khác loại nhau khiến phân tích dòng dữ liệu (Dataflow) phải viết hàng chục trường hợp ngoại lệ.
3. **Nỗ lực $N \times M$:** Nếu bạn hỗ trợ 5 ngôn ngữ đầu vào và 4 kiến trúc CPU đầu ra mà tối ưu thẳng trên AST, bạn phải viết lại bộ tối ưu hóa riêng cho từng cặp! Một IR chung giảm độ phức tạp kiến trúc từ $O(N \times M)$ xuống $O(N + M)$.

### Lớp 2 — Giải phẫu Cơ chế: TAC, Leaders Algorithm & Critical Edge Splitting

Bước đầu tiên là làm phẳng cây AST thành chuỗi lệnh tuyến tính gọi là **Mã Ba Địa chỉ (Three-Address Code — TAC)**: mỗi lệnh chỉ chứa tối đa **một phép toán tử** và **tối đa ba toán hạng** (thường dạng `dst = src1 op src2`), biến mọi biểu thức lồng nhau thành các biến tạm tường minh (`t0, t1...`):

```text
  AST gốc:  if (x & 1) { x = x + 5; } else { x = x + 3; }

  Hạ bậc sang TAC tuyến tính (Flat Linear IR):
    0: c = x & 1
    1: br c, L_then, L_else
  L_then:
    2: t0 = x + 5
    3: x = t0
    4: jmp L_join
  L_else:
    5: t1 = x + 3
    6: x = t1
  L_join:
    7: y = x
    8: z = y + 1
```

Tiếp theo, ta nhóm các lệnh TAC thành các **Khối Cơ bản (Basic Blocks — BB)**. Một Basic Block là dãy lệnh liên tiếp cực đại thỏa mãn tính chất **Single-Entry, Single-Exit**: luồng điều khiển chỉ có thể đi vào ở lệnh đầu tiên và chỉ thoát ra ở lệnh cuối cùng (không có rẽ nhánh ở giữa, không có nhãn nhảy vào giữa). Thuật toán phân hoạch kinh điển gọi là **Leaders Algorithm** chỉ mất một lượt quét $O(N)$:
1. Lệnh đầu tiên của hàm là một *Leader* (bắt đầu khối mới).
2. Mọi lệnh là **đích đến (Target)** của một lệnh nhảy (`L_then`, `L_else`, `L_join`) là một *Leader*.
3. Mọi lệnh **ngay sau** một lệnh nhảy hoặc lệnh rẽ nhánh (`br`, `jmp`, `ret`) cũng là một *Leader*.

Nối các Basic Block bằng các cạnh có hướng theo lệnh nhảy kết thúc của mỗi khối, ta thu được **Đồ thị Luồng Điều khiển (Control Flow Graph — CFG)**.

Một chi tiết tối quan trọng mà người mới viết compiler thường bỏ sót là **Cạnh Tới hạn (Critical Edge)**: một cạnh `u -> v` trong CFG mà khối nguồn `u` có **từ 2 cạnh đi ra trở lên** (`out_degree(u) >= 2`) VÀ khối đích `v` có **từ 2 cạnh đi vào trở lên** (`in_degree(v) >= 2`). Tại sao Critical Edge lại nguy hiểm? Giả sử khi thoát khỏi SSA, ta cần chèn một lệnh sao chép bù đắp riêng cho đường đi từ `u` sang `v`:
- Không thể đặt lệnh đó ở cuối `u` vì sẽ làm hỏng các nhánh khác đi ra từ `u`.
- Không thể đặt ở đầu `v` vì sẽ làm hỏng các nhánh khác đi vào `v`.
Giải pháp triệt để là **Critical Edge Splitting**: chèn thêm một khối rỗng `BB_split` nằm chen giữa cạnh `u -> v` (`u -> BB_split -> v`) để có chỗ đặt lệnh riêng cho đúng luồng chuyển tiếp đó!

---

## 2. Cây Thống trị (Dominators) & Biên Thống trị (Dominance Frontiers)

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy xét một đồ thị CFG 5 khối kết hợp cả **rẽ nhánh `if-else` lẫn vòng lặp** (chính là mô hình chạy thực tế trong **Interactive Lab 2** của chương này):
- `BB0` (Entry): `x = 1` → nhảy sang `BB1`
- `BB1` (Loop Header): `c = x & 1`; nếu đúng sang `BB2`, sai sang `BB3`
- `BB2` (Then): `x = x + 5` → `BB4`
- `BB3` (Else): `x = x + 3` → `BB4`
- `BB4` (Join & Loop Latch): `y = x; z = y + 1`; nếu `z < 14` quay ngược về `BB1` (Back-edge `BB4 -> BB1`), ngược lại thoát hàm!

Khi nhìn bằng mắt, bạn thấy ngay có hai nơi giá trị `x` từ nhiều đường khác nhau va chạm nhau: tại `BB4` (nơi nhánh `BB2` và `BB3` gặp nhau) và tại `BB1` (nơi giá trị khởi đầu từ `BB0` gặp giá trị vòng lặp quay về từ `BB4`). Với đồ thị có 10.000 Basic Block, làm sao trình biên dịch tìm ra **chính xác tập tối thiểu các khối bắt buộc phải hòa trộn giá trị**, mà không phải đặt bừa ở mọi khối? Câu trả lời nằm ở hai khái niệm đồ thị xuất sắc: **Thống trị (Dominance)** và **Biên Thống trị (Dominance Frontier)**.

### Lớp 2 — Giải phẫu Cơ chế: `dom`, `idom` & Thuật toán Cooper–Harvey–Kennedy

1. **Quan hệ Thống trị (`d dom n`):** Nút `d` thống trị nút `n` nếu **MỌI đường đi** từ nút nhập hàm `Entry (BB0)` tới `n` bắt buộc phải đi qua `d`. Mọi nút đều tự thống trị chính nó (`n dom n`).
2. **Thống trị Chặt (`d sdom n`):** `d dom n` và `d != n`.
3. **Thống trị Trực tiếp (`idom(n)`):** Nút thống trị chặt duy nhất gần `n` nhất trên đường đi (cha trực tiếp của `n` trong **Cây Thống trị — Dominator Tree**).
4. **Biên Thống trị (`DF(X)`):** Là tập tất cả các nút `Y` trong CFG thỏa mãn: `X` thống trị một tiền bối `P` của `Y` (`X dom P` với `P -> Y`), nhưng `X` **KHÔNG thống trị chặt** chính `Y` (`not (X sdom Y)`).

Hãy dùng trực giác để hiểu `DF(X)`: hãy tưởng tượng quyền kiểm soát của khối `X` giống như vùng lãnh thổ mà bất kỳ ai bước vào đều phải đi qua cổng `X`. **Biên Thống trị `DF(X)` chính là đường biên giới đầu tiên bên ngoài lãnh thổ của `X` — nơi một đường đi từ `X` gặp mặt một đường đi khác KHÔNG hề đi qua `X`!**

Thay vì thuật toán Lengauer–Tarjan $O(E \alpha(E))$ phức tạp khó cài đặt đúng, hầu hết trình biên dịch hiện đại dùng thuật toán lặp cực kỳ gọn nhẹ của **Cooper, Harvey & Kennedy (2001)** theo thứ tự duyệt **Reverse Postorder (RPO)** (`BB0 -> BB1 -> BB2 -> BB3 -> BB4`):

```python
# cooper_harvey_kennedy.py — Tính idom và Dominance Frontier chỉ trong ~35 dòng Python!
NODES = ["BB0", "BB1", "BB2", "BB3", "BB4"]
SUCCS = {"BB0": ["BB1"], "BB1": ["BB2", "BB3"], "BB2": ["BB4"], "BB3": ["BB4"], "BB4": ["BB1"]}
PREDS = {n: [] for n in NODES}
for u, vs in SUCCS.items():
    for v in vs:
        PREDS[v].append(u)

RPO = ["BB0", "BB1", "BB2", "BB3", "BB4"]
POS = {b: i for i, b in enumerate(RPO)}
idom = {b: None for b in NODES}
idom["BB0"] = "BB0"

def intersect(b1, b2):
    while b1 != b2:
        while POS[b1] > POS[b2]: b1 = idom[b1]
        while POS[b2] > POS[b1]: b2 = idom[b2]
    return b1

changed = True
while changed:
    changed = False
    for b in RPO[1:]:
        preds_done = [p for p in PREDS[b] if idom[p] is not None]
        new_idom = preds_done[0]
        for p in preds_done[1:]:
            new_idom = intersect(p, new_idom)
        if idom[b] != new_idom:
            idom[b] = new_idom
            changed = True

df = {b: set() for b in NODES}
for b in NODES:
    if len(PREDS[b]) >= 2:  # Chỉ điểm hội tụ (join point) mới có thể nằm trong DF!
        for p in PREDS[b]:
            runner = p
            while runner != idom[b]:
                df[runner].add(b)
                runner = idom[runner]

print("idom:", idom)
print("DF  :", {k: sorted(v) for k, v in df.items()})
```

Chạy chính xác đoạn mã trên cho đồ thị 5 khối của chúng ta, ta thu được kết quả xác thực hoàn toàn:

| Basic Block | Tiền bối (`PREDS`) | `idom(B)` | Biên Thống trị `DF(B)` | Giải thích Hình học CFG |
| :--- | :--- | :--- | :--- | :--- |
| **`BB0`** | `[]` | `BB0` | `{}` | Thống trị toàn bộ đồ thị, không có nút nào thoát khỏi nó. |
| **`BB1`** | `[BB0, BB4]` | `BB0` | `{BB1}` | Qua cạnh ngược `BB4 -> BB1`: `BB1 dom BB4`, nhưng `BB1` không *strictly dom* chính `BB1`! |
| **`BB2`** | `[BB1]` | `BB1` | `{BB4}` | `BB2` thống trị chính nó (tiền bối của `BB4`), nhưng `idom(BB4) = BB1 != BB2`. |
| **`BB3`** | `[BB1]` | `BB1` | `{BB4}` | Tương tự `BB2`, nhánh Else chạm biên hội tụ tại `BB4`. |
| **`BB4`** | `[BB2, BB3]` | `BB1` | `{BB1}` | `BB4` đi tới `BB1` qua cạnh ngược vòng lặp, mà `idom(BB1) = BB0 != BB4`. |

---

## 3. Dạng SSA (`Phi` Nodes) — Thuật toán Cytron vs Braun On-the-Fly

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong mã TAC ban đầu ở mục 1, tên biến `x` bị gán đè ở tận 3 nơi (`BB0`, `BB2`, `BB3`). Điều đó tạo ra ba thảm họa cho trình tối ưu hóa:
1. Chuỗi phụ thuộc **Def-Use** bị mập mờ: muốn biết lệnh `y = x` ở `BB4` dùng giá trị nào, ta phải chạy phân tích dòng dữ liệu *Reaching Definitions* tốn $O(N \cdot V)$ trên toàn đồ thị — và cứ hễ một bước tối ưu hóa sửa đổi mã, ta lại phải chạy lại từ đầu!
2. Phát sinh **Phụ thuộc giả (False Dependencies)**: phép gán mới `x = x + 5` ghi đè vào cùng tên biến với vòng lặp trước (Anti/Output dependency — WAR/WAW), ngăn cản bộ tối ưu hóa hoán đổi thứ tự lệnh hay kéo phép tính ra ngoài.

**Dạng Gán Đơn Tĩnh (Static Single Assignment — SSA)** giải quyết dứt điểm bằng đúng **một bất biến sắt đá**: *Mỗi biến trong IR chỉ có DUY NHẤT MỘT định nghĩa tĩnh (`static definition`) trong toàn bộ hàm!* Mọi lệnh đọc một biến SSA `x4` biết ngay lập tức nguồn gốc của nó là dòng định nghĩa `x4` — bất kể nằm ở khối nào.

### Lớp 2 — Giải phẫu Cơ chế: Chèn `Phi (φ)` theo Cytron et al. (1991) & Đổi tên Biến

:::concept Giải phẫu Thuật toán Cytron SSA & Biên Thống trị Lặp ($DF^+$)
Để biến đổi một hàm từ TAC thường sang dạng SSA chuẩn tối thiểu (Minimal SSA), thuật toán kinh điển của Cytron et al. (1991) thực hiện hai pha riêng biệt:

**Pha 1 — Chèn nút `φ` bằng Iterated Dominance Frontier ($DF^+$):**
1. Với mỗi biến gốc $v$, gom tập các khối có gán giá trị cho $v$: `Worklist = Defs(v)`.
2. Khi rút khối $n$ từ `Worklist`, duyệt mọi khối $d \in DF(n)$:
   - Đặt lệnh `v = φ(v, v, ...)` ở đầu khối $d$ (số toán hạng bằng số cạnh đi vào $d$).
   - **Điểm tinh tế:** Bản thân nút `φ` tại $d$ CŨNG LÀ MỘT ĐỊNH NGHĨA MỚI của $v$! Vì vậy nếu $d$ chưa từng được xét, ta **đẩy tiếp $d$ vào `Worklist`** để lan truyền qua $DF(d)$!

**Pha 2 — Đổi tên Biến (Renaming) qua DFS trên Cây Thống trị:**
Duyệt đệ quy Cây Thống trị (`BB0 -> BB1 -> {BB2, BB3, BB4}`) và giữ một ngăn xếp số phiên bản `Stack[v]` cho mỗi biến gốc:
- Mỗi lần gặp định nghĩa mới (kể cả vế trái nút `φ`), sinh phiên bản mới `v_k` và push lên `Stack[v]`.
- Mỗi lần đọc `v` (không phải bên trong `φ` của chính khối đó), thay bằng phần tử đang nằm trên đỉnh `Stack[v]`.
- Với mỗi khối kế tiếp `succ` trong CFG (kể cả qua cạnh ngược vòng lặp!), điền phần tử đỉnh `Stack[v]` hiện tại vào đúng ô toán hạng tương ứng của nút `φ` tại `succ`.
- Khi DFS thoát khỏi một khối `B` trong Dominator Tree, **pop hết các phiên bản đã push trong `B`** để quay lui sạch sẽ!
:::

Hãy đối chiếu trực tiếp thuật toán 2 pha trên lên đồ thị 5 khối của chúng ta (khớp 100% với **Interactive Lab 2**):
1. **Pha 1 (`DF+`):** `Defs(x) = {BB0, BB2, BB3}`.
   - `DF(BB0) = {}`.
   - `DF(BB2) = {BB4}` và `DF(BB3) = {BB4}` → Chèn `φ` vào **`BB4`**.
   - Đẩy `BB4` vào worklist → `DF(BB4) = {BB1}` → Chèn `φ` vào **`BB1`**.
   - Đẩy `BB1` vào worklist → `DF(BB1) = {BB1}` (đã đặt `φ`, dừng!). Kết quả tối thiểu: chỉ đúng **2 nút `φ`** tại `{BB1, BB4}`!
2. **Pha 2 (Renaming):**
   - `BB0`: gán **`x0 = 1`**. Đẩy `x0` vào stack. Ghi cạnh `BB0 -> BB1` cho `φ@BB1` nhận `x0`.
   - `BB1`: nút `φ` gán **`x1 = φ(BB0: x0, BB4: ?)`**. Đẩy `x1`. Lệnh `c0 = x1 & 1`.
   - `BB2` (con trong DomTree của `BB1`): gán **`x2 = x1 + 5`**. Ghi nhánh `BB2` của `φ@BB4` nhận `x2`. Pop `x2`.
   - `BB3` (con của `BB1`): gán **`x3 = x1 + 3`**. Ghi nhánh `BB3` của `φ@BB4` nhận `x3`. Pop `x3`.
   - `BB4` (con của `BB1`): nút `φ` hoàn tất thành **`x4 = φ(BB2: x2, BB3: x3)`**. Đẩy `x4`. Lệnh `y0 = x4; z0 = y0 + 1`. Ghi cạnh ngược `BB4 -> BB1` hoàn thiện nốt toán hạng còn thiếu của `φ@BB1` thành **`x1 = φ(BB0: x0, BB4: x4)`**!

Và ngay sau bước chuyển sang SSA này, tối ưu **Copy Folding** xóa sạch `y0 = x4` thành `z0 = x4 + 1` chỉ trong $O(1)$ vì `x4` bất biến trên toàn vòng đời của nó!

#### Thuật toán Braun et al. (2013): Xây dựng SSA Trực tiếp từ AST Không cần Dominators

Cytron (1991) đòi hỏi phải dựng xong toàn bộ CFG trước rồi mới tính `idom` và `DF`. Trong trình biên dịch JIT hoặc frontend muốn xuất thẳng SSA từ AST (như WebKit B3 JIT, libFirm, Go compiler phần lớn giai đoạn), thuật toán của **Braun et al. (2013)** làm việc **on-the-fly** theo 3 quy tắc gọn gàng:
1. Duy trì bảng tra cục bộ `currentDef[var][block]`. Khi gán biến ở khối `B`, ghi `writeVariable(var, B, val)`.
2. Khi đọc biến `var` ở khối `B`: nếu có trong `currentDef[var][B]`, trả về ngay (**Local Value Numbering**). Nếu không, gọi đệ quy `readVariableRecursive(var, B)` nhìn ngược lên các tiền bối `PREDS[B]`:
   - Nếu `B` chỉ có **1 tiền bối `P`**: đọc thẳng từ `P` (nhanh gọn, không cần `φ`).
   - Nếu `B` có **nhiều tiền bối** (hoặc khối `B` chưa kín hết tiền bối vì vòng lặp chưa duyệt xong cạnh ngược — gọi là *unsealed block*): tạo ngay một nút `φ` rỗng tạm thời, ghi nó vào `currentDef[var][B]` trước (để cắt đứt đệ quy vòng lặp!), rồi mới đi tìm toán hạng từ từng tiền bối.
3. **Khử `φ` tầm thường (`tryRemoveTrivialPhi`):** Nếu tất cả toán hạng khác chính nó của một nút `φ` đều trỏ về đúng cùng 1 giá trị `v` (dạng `x = φ(x, v, v)`), xóa nút `φ` đó và thay mọi nơi dùng nó bằng `v`!

```python
# braun_ssa_sketch.py — Lõi On-the-Fly SSA của Braun et al. (2013)
class BraunSSA:
    def __init__(self, preds):
        self.preds = preds              # preds[block] -> list các khối tiền bối
        self.current_def = {}           # current_def[var][block] -> SSAValue
        self.sealed = set()             # Tập khối đã biết hết toàn bộ tiền bối
        self.incomplete_phis = {}       # block -> [(var, phi_node)]

    def write_var(self, var, block, val):
        self.current_def.setdefault(var, {})[block] = val

    def read_var(self, var, block):
        if block in self.current_def.get(var, {}):
            return self.current_def[var][block]
        return self.read_var_recursive(var, block)

    def read_var_recursive(self, var, block):
        if block not in self.sealed:
            val = {"op": "PHI", "args": [], "block": block}  # Unsealed loop header!
            self.incomplete_phis.setdefault(block, []).append((var, val))
        elif len(self.preds[block]) == 1:
            val = self.read_var(var, self.preds[block][0])
        else:
            val = {"op": "PHI", "args": [], "block": block}
            self.write_var(var, block, val)  # Ngắt đệ quy trước khi duyệt tiền bối
            val = self.add_phi_operands(var, val)
        self.write_var(var, block, val)
        return val

    def add_phi_operands(self, var, phi):
        for p in self.preds[phi["block"]]:
            phi["args"].append(self.read_var(var, p))
        return self.try_remove_trivial_phi(phi)

    def try_remove_trivial_phi(self, phi):
        same = None
        for op in phi["args"]:
            if op is same or op is phi:
                continue
            if same is not None:
                return phi  # Có >= 2 nguồn giá trị khác nhau -> giữ nguyên nút Phi!
            same = op
        return same  # Xóa bỏ Phi tầm thường, trả về nguồn duy nhất `same`!
```

### Lớp 3 — Đánh giá 2026 & Trade-offs: Cytron vs Braun

- **Cytron (Dominator + DF):** Chuẩn mực cho mọi ngôn ngữ cấp thấp có lệnh `goto` tùy ý (C/C++/LLVM `mem2reg` nâng các biến `alloca` trên Stack lên thanh ghi SSA), dễ kiểm chứng và tách biệt rạch ròi pha hạ bậc CFG với pha SSA.
- **Braun (2013):** Cực kỳ tinh gọn để sinh SSA trong một lượt trực tiếp từ AST ngôn ngữ có cấu trúc (`if`/`while`/`for`), loại bỏ hẳn bước hạ bậc TAC trung gian và mã tính `DF`. Ngày nay cả hai tồn tại song song tùy thuộc vào việc compiler xuất phát từ AST hay từ CFG có sẵn.

---

## 4. Block Arguments (MLIR / Cranelift) vs Nút `Phi (φ)` Cổ điển

### Lớp 1 — Bài toán & Trực giác Thực tế

Dù nút `φ` kinh điển là biểu tượng của SSA suốt 35 năm, bất kỳ ai từng viết một pass tối ưu hoặc viết codegen đều từng vấp phải "nỗi đau" của nó: **Nút `φ` phá vỡ ngữ nghĩa thứ tự thực thi thông thường của các lệnh trong một Basic Block!**

Xét một vòng lặp có hai nút `φ` đặt liên tiếp ở đầu khối `BB1`:
```llvm
BB1:
  %a1 = phi i64 [ 0, %BB0 ], [ %b1, %BB1 ]
  %b1 = phi i64 [ 1, %BB0 ], [ %a1, %BB1 ]   ; Hoán đổi a và b sau mỗi vòng!
```
Nếu bạn đọc tuần tự từ trên xuống dưới như lệnh máy bình thường, `%a1` gán đè bằng `%b1`, rồi dòng sau `%b1` lại đọc `%a1` mới tinh — kết quả sẽ sai bét! Bởi lẽ theo định nghĩa toán học, **tất cả các nút `φ` ở đầu một khối phải đánh giá ĐỒNG THỜI (parallel copy semantics)** tại đúng thời điểm *cạnh nhảy từ khối tiền bối vừa kết thúc, trước khi bước chân vào khối mới*.

Sự lệch pha giữa cú pháp (nằm ở đầu khối đích) và ngữ nghĩa (chọn giá trị theo cạnh đến từ khối nguồn) gây ra nhiều lỗi ngầm khi tách khối (Splitting), nội tuyến hàm (Inlining), hay khử SSA (Lost Copy Problem & Swap Problem).

### Lớp 2 — Giải phẫu Cơ chế: Basic Block Parameters (MLIR / Cranelift / Swift SIL)

Để xóa bỏ sự nhập nhằng đó, các hạ tầng IR hiện đại như **Swift SIL**, **Cranelift** và **MLIR** bỏ hẳn lệnh `φ` ảo và coi mỗi Basic Block giống hệt một **hàm nhận tham số (Block Arguments)**! Toàn bộ ví dụ 5 khối của chúng ta viết lại bằng Block Arguments trở nên trực quan tuyệt đối:

```text
  BB0():
    x0 = const 1
    jump BB1(x0)                  ; Truyền x0 vào tham số của BB1 ngay tại cạnh nhảy!

  BB1(x1: i64):                   ; Thay thế cho x1 = phi(BB0: x0, BB4: x4)!
    c0 = and x1, 1
    br_if c0, BB2(), BB3()

  BB2():
    x2 = add x1, 5
    jump BB4(x2)                  ; Nhánh Then truyền x2 vào BB4

  BB3():
    x3 = add x1, 3
    jump BB4(x3)                  ; Nhánh Else truyền x3 vào BB4

  BB4(x4: i64):                   ; Thay thế cho x4 = phi(BB2: x2, BB3: x3)!
    z0 = add x4, 1                ; (Đã gập copy y0 = x4)
    cond = lt z0, 14
    br_if cond, BB1(x4), EXIT(z0) ; Cạnh ngược truyền x4 làm giá trị kế tiếp cho x1!
```

Hãy quan sát sự ưu việt của Block Arguments:
1. **Không còn lệnh ngoại lệ đầu khối:** Mọi lệnh bên trong thân khối đều thực thi tuần tự từ trên xuống dưới 100%, không cần hàm kiểm tra `is_phi()` đặc biệt trong mọi pass tối ưu.
2. **Hoán đổi biến (`swap`) không cần ngoại lệ:** `jump BB1(b1, a1)` hiển nhiên đánh giá cả `b1` lẫn `a1` trước khi bước sang `BB1(a1_new, b1_new)`.
3. **Nối thẳng từ Định nghĩa tới Sử dụng:** Mỗi nơi truyền đối số nằm gọn trong lệnh kết thúc (Terminator) của khối nguồn, cực kỳ dễ dàng khi chuyển sang pha cấp phát thanh ghi hoặc hạ bậc rời khỏi SSA (chỉ cần giải bài toán Parallel Move tại lệnh `jump`).

### Lớp 3 — Đánh giá 2026 & Trade-offs

LLVM IR vẫn giữ `phi` truyền thống để bảo toàn tương thích ngược với hàng chục triệu dòng C++ công cụ sinh mã suốt 20 năm qua (chỉ dùng quy ước bắt buộc đặt toàn bộ `phi` ở đầu khối trước mọi lệnh thường). Nhưng với **tất cả các IR thiết kế mới giai đoạn 2018–2026** (MLIR, Cranelift, Swift SIL, Mojo, Lean 4 IR), **Block Arguments** là chuẩn mực thắng thế tuyệt đối.

---

## 5. Memory SSA, Aliasing & Cuộc Tranh luận Sea-of-Nodes vs CFG IR

### Lớp 1 — Bài toán & Trực giác Thực tế

SSA biến mọi thanh ghi/biến vô hướng (`x0, x1...`) thành bất biến tuyệt đối. Nhưng điều gì xảy ra với **bộ nhớ Heap và con trỏ (`*p = 10; y = *q;`)**? Ta không thể gán phiên bản `RAM_0, RAM_1` cho toàn bộ 16 GB bộ nhớ máy tính, cũng không biết tĩnh xem hai con trỏ `p` và `q` có trỏ trùng vào cùng một ô nhớ (**Aliasing**) hay không!

Ngoài ra, có một câu hỏi kiến trúc lớn chia rẽ giới biên dịch suốt hai thập kỷ: ta có nên trói chặt các phép toán vô hướng (như `a + b`) nằm cứng bên trong một Basic Block của CFG, hay thả tự do chúng thành một đồ thị phụ thuộc dữ liệu lơ lửng gọi là **Sea-of-Nodes**?

### Lớp 2 — Giải phẫu Cơ chế: MemorySSA & Sea-of-Nodes

#### 1. Giải quyết Con trỏ trên SSA bằng `MemorySSA` (LLVM / GCC)
Để tối ưu các lệnh đọc/ghi bộ nhớ (`Load` / `Store`) mà vẫn bảo toàn đúng thứ tự bộ nhớ khi có khả năng trùng con trỏ, LLVM dùng lớp phủ ảo **MemorySSA** mô hình hóa *toàn bộ trạng thái bộ nhớ* như một biến SSA ảo duy nhất (`M0, M1, M2...`):
- **`MemoryDef`:** Mọi lệnh có khả năng thay đổi bộ nhớ (`Store`, lời gọi hàm `call`) tạo ra một phiên bản bộ nhớ mới (`1 = MemoryDef(liveOnEntry)`).
- **`MemoryUse`:** Lệnh `Load` chỉ đọc mà không làm đổi bộ nhớ nên gắn với một `MemoryDef` gần nhất nó phụ thuộc (`MemoryUse(1)`). Nếu phân tích **Alias Analysis** chứng minh `Load(q)` hoàn toàn *no-alias* với `Store(p)` ở phiên bản `2`, trình tối ưu đẩy `MemoryUse` của `Load(q)` trỏ vượt qua `2` thẳng về `1` (`Clobber Walking`), cho phép di chuyển hoặc loại bỏ đọc thừa!
- **`MemoryPhi`:** Tại điểm hợp nhất CFG có thay đổi bộ nhớ ở một nhánh, đặt `MemoryPhi` tương tự nút `φ` thông thường.

```llvm
; MemorySSA minh họa tối ưu hóa Clobber Walking (No-Alias Store Elimination):
entry:
  ; 1 = MemoryDef(liveOnEntry)
  store i32 10, ptr %p
  ; 2 = MemoryDef(1)
  store i32 99, ptr %q        ; Nếu AliasAnalysis chứng minh %p != %q (NoAlias):
  ; MemoryUse(1)  <-- LLVM đẩy trực tiếp về `1` vượt qua `2`!
  %v = load i32, ptr %p       ; Suy luận tức thì %v == 10 (Store-to-Load Forwarding)!
```

#### 2. Sea-of-Nodes (Cliff Click) vs CFG-Based SSA (V8 Turboshaft / Cranelift)
Năm 1995, Cliff Click đề xuất kiến trúc **Sea-of-Nodes** (trụ cột của **Java HotSpot C2**, **V8 TurboFan** và **GraalVM**):
- Các phép toán thuần túy (`Add`, `Mul`, `Constant`) **không thuộc về Basic Block nào cả**! Chúng chỉ nối với toán hạng của mình qua cạnh dữ liệu (**Data Edges**), còn vòng lặp/rẽ nhánh chỉ kết nối các nút có hiệu ứng phụ (`Load`, `Store`, `Branch`, `Call`) qua cạnh điều khiển (**Control Edges**).
- *Ưu điểm lý thuyết:* GVN (tự động gộp nút giống nhau) và LICM (phép tính tự trôi lên trên vòng lặp nếu không bị cột vào khối trong vòng lặp) diễn ra gần như miễn phí mà không cần pass riêng lẻ!
- *Nhược điểm thực tế chết người:*
  1. Ở cuối đường ống, để sinh mã máy tuyến tính, compiler phải chạy bước **Instruction Scheduling (Sea-to-CFG)** đặt lại hàng nghìn nút lơ lửng vào Basic Block — cực kỳ phức tạp và dễ sinh bug.
  2. Mỗi nút đồ thị nằm rải rác trên Heap kết nối qua danh sách con trỏ dày đặc (**Pointer Soup**), gây trượt CPU Cache liên tục và kéo thời gian biên dịch JIT lên chậm gấp nhiều lần.

:::modern2026 Sự Chuyển dịch Lớn Năm 2024–2026: Rời bỏ Sea-of-Nodes quay về CFG SSA Phẳng | status=evolved
Từ năm 2023 đến 2026, một sự kiện kiến trúc nổi bật đã diễn ra ngay tại dự án V8 (Chrome/Node.js): sau gần một thập kỷ vận hành **TurboFan** (Sea-of-Nodes), đội ngũ kỹ sư V8 nhận ra chi phí bộ nhớ và thời gian biên dịch của Sea-of-Nodes quá đắt đỏ, đồng thời rất khó bảo trì. Kết quả: V8 đã xây dựng cả tầng **Maglev** (Mid-tier JIT dựa trên CFG phẳng) lẫn bộ tối ưu đỉnh mới **Turboshaft** (thay thế phần lớn đường ống Sea-of-Nodes của TurboFan bằng **CFG-based SSA IR đóng gói trong mảng phẳng `OpIndex`**!). Tương tự, **Cranelift** và **LLVM** kiên định trên CFG-based SSA kết hợp E-Graphs (chương 6) — chứng minh rằng trên phần cứng hiện đại, **mảng Basic Block thân thiện Cache L1 đánh bại đồ thị con trỏ tự do**.
:::

### Lớp 3 — Trade-offs

Khi tự thiết kế một Mid-end compiler năm 2026, lựa chọn sáng suốt nhất là **CFG-based SSA với Block Arguments lưu trong Arena phẳng (`Vec<Inst>`)**: bạn vừa có đầy đủ bất biến SSA sắc bén để chạy toàn bộ chuỗi tối ưu ở Chương 4, vừa tránh được cơn ác mộng lập lịch của Sea-of-Nodes.
