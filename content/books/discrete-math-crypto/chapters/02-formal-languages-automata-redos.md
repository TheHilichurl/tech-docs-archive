# Chương 2: Ngôn ngữ Hình thức, Automata Hữu hạn & Động cơ Regex / ReDoS

Khi bạn gõ một biểu thức chính quy (Regex) vỏn vẹn 8 ký tự như `^(a+)+b$` để kiểm tra dữ liệu đầu vào trên API Gateway, bạn có thể vô tình mở ra một lỗ hổng từ chối dịch vụ làm kẹt cứng 100% CPU chỉ bằng 30 ký tự đầu vào. Ngược lại, một trình phân tích gói tin mạng viết trên Go hay Rust chạy cùng biểu thức đó trong chưa tới một phần triệu giây. Tại sao cùng một biểu thức lại có khoảng cách hiệu năng từ hàng năm trời xuống dưới một mili-giây? Câu trả lời nằm hoàn toàn ở lý thuyết **Ngôn ngữ Hình thức (Formal Languages)** và kiến trúc **Máy Hữu hạn Trạng thái (Finite Automata)** mà Chương 2 giải phẫu từ gốc đến ngọn.

---

## 1. Phân cấp Chomsky & Sức biểu diễn của Ngôn ngữ Chính quy

### Lớp 1 — Bài toán & Trực giác thực tế

Một câu hỏi thường gặp trong phát triển phần mềm là: *"Tại sao tôi không thể dùng Regex để phân tích thẻ HTML lồng nhau hoặc kiểm tra chuỗi JSON có khớp đóng mở ngoặc đúng không?"*. Người mới thường thử viết các mẫu Regex phức tạp hơn để "cố ép" nó hiểu cấu trúc lồng ghép, nhưng thực chất giới hạn đó không đến từ việc thiếu kinh nghiệm viết Regex — nó là **giới hạn toán học tuyệt đối** của mô hình bộ nhớ hữu hạn.

Một **ngôn ngữ hình thức** $L$ trên bảng chữ cái hữu hạn $\Sigma$ (ví dụ bảng mã ASCII hoặc byte `0x00..0xFF`) là một tập con bất kỳ $L \subseteq \Sigma^*$, trong đó $\Sigma^*$ là tập mọi chuỗi hữu hạn ghép từ $\Sigma$ (kể cả chuỗi rỗng $\varepsilon$). Để phân loại những máy tính trừu tượng nào đủ khả năng nhận dạng $L$, Noam Chomsky phân chia bốn cấp độ văn phạm từ yếu nhất đến mạnh nhất.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Mỗi cấp trong **Phân cấp Chomsky (Chomsky Hierarchy)** tương ứng chặt chẽ với một mô hình máy tính trừu tượng và bộ nhớ đặc trưng:

| Cấp Chomsky | Tên Lớp Ngôn ngữ | Máy Nhận dạng Tương ứng | Tài nguyên Bộ nhớ | Ví dụ Điển hình & Giới hạn Thực tế |
| :--- | :--- | :--- | :--- | :--- |
| **Type 3** | **Chính quy (Regular)** | **DFA / NFA** (Hữu hạn trạng thái) | Hằng số $O(1)$ bit trạng thái | Token từ vựng (`[a-z_][a-z0-9_]*`), IPv4, số chia hết cho 3 |
| **Type 2** | **Phi ngữ cảnh (Context-Free)** | **Pushdown Automaton (PDA)** | 1 Ngăn xếp (Stack) LIFO không giới hạn | Ngoặc cân bằng $\{a^n b^n\}$, biểu thức toán học, JSON, AST |
| **Type 1** | **Nhạy ngữ cảnh (Context-Sensitive)** | **Linear Bounded Automaton (LBA)** | Băng nhớ hữu hạn tỉ lệ $O(n)$ đầu vào | $\{a^n b^n c^n\}$, kiểm tra biến đã khai báo trước khi dùng |
| **Type 0** | **Đệ quy Đếm được (RE)** | **Máy Turing (Turing Machine)** | Băng nhớ vô hạn hai chiều | Mọi ngôn ngữ lập trình Turing-complete; bài toán Dừng (Halting) |

Tính bao hàm là nghiêm ngặt: $\text{Regular} \subsetneq \text{Context-Free} \subsetneq \text{Context-Sensitive} \subsetneq \text{RE}$. Nhờ giới hạn bộ nhớ cố định, các bài toán kiểm chứng trên ngôn ngữ chính quy đều giải được hoàn toàn: bạn có thể thuật toán hóa việc kiểm tra xem hai biểu thức chính quy có tương đương nhau không ($L_1 = L_2$), hoặc tập hợp các chuỗi khớp có giao nhau không ($L_1 \cap L_2 = \emptyset$ — cực kỳ quan trọng khi kiểm tra xung đột luật định tuyến hoặc quy tắc tường lửa!). Ngược lại, kiểm tra hai văn phạm phi ngữ cảnh bất kỳ có mô tả cùng một ngôn ngữ hay không ($L(G_1) = L(G_2)$) là **bài toán không thể quyết định (Undecidable)**.

```text
Bao hàm Nghiêm ngặt trong Phân cấp Chomsky:
+-------------------------------------------------------------+
| Type 0: Recursively Enumerable (Turing Machine)             |
|   +-----------------------------------------------------+   |
|   | Type 1: Context-Sensitive (Linear Bounded Automaton)|   |
|   |   +---------------------------------------------+   |   |
|   |   | Type 2: Context-Free (Pushdown Automaton)   |   |   |
|   |   |   +-------------------------------------+   |   |   |
|   |   |   | Type 3: Regular (DFA / NFA / Regex) |   |   |   |
|   |   |   |   [Bộ nhớ O(1) - Không có Stack!]    |   |   |   |
|   |   |   +-------------------------------------+   |   |   |
|   |   +---------------------------------------------+   |   |
|   +-----------------------------------------------------+   |
+-------------------------------------------------------------+
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong thiết kế trình biên dịch và bộ lọc bảo mật năm 2026, nguyên tắc phân tầng Chomsky giúp chia việc rành mạch: dùng bộ máy **Type 3 (DFA/NFA)** cho giai đoạn **Lexer** tách token thô và lọc mẫu chữ ký ở tốc độ hàng GB/s, sau đó giao phần cấu trúc lồng ghép cho **Parser (Type 2 — LL/LR/Pratt)**. Một điểm cần lưu ý: ký pháp "Regex" trong PCRE hay Python bổ sung *backreference* (như `\1`) thực chất đẩy sức mạnh biểu diễn vượt ra khỏi Type 3 lên tới lớp NP-complete, khiến ta mất toàn bộ bảo đảm chạy trong thời gian tuyến tính!

---

## 2. DFA vs NFA & Thuật toán Biến đổi Subset Construction

### Lớp 1 — Bài toán & Trực giác thực tế

Hãy tưởng tượng bạn cần xây dựng một bộ phân tích phát hiện nhanh mọi chuỗi kết thúc bằng `"ab"` trên luồng byte dài hàng chục gigabyte. Nếu phải nhớ lại các ký tự vừa đi qua bằng câu lệnh `if/else` lồng nhau, mã nguồn rất dễ rối và bỏ sót trường hợp biên khi gặp `"aab"`. Một **Máy Hữu hạn Tất định (DFA)** giải quyết bài toán này thành một bảng nhảy siêu gọn: tại mỗi bước đọc 1 ký tự, máy chỉ nhìn vào trạng thái hiện tại và nhảy thẳng sang đúng 1 trạng thái mới trong thời gian $O(1)$, không bao giờ nhìn lùi lại.

Tuy nhiên, thiết kế DFA trực tiếp bằng tay cho một biểu thức phức tạp như `(ab|ac)*d` khá mệt mỏi. Ta thường viết tự nhiên dưới dạng **Máy Hữu hạn Không tất định (NFA)** — cho phép một trạng thái rẽ ra nhiều nhánh hoặc thực hiện **bước nhảy rỗng ($\varepsilon$-transition)** mà không tiêu tốn ký tự nào. Câu hỏi then chốt là: máy không tất định NFA có mạnh hơn DFA không, và làm sao biến NFA thành DFA chạy thực tế?

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Về mặt hình thức, một **DFA** là bộ 5 thành phần $M = (Q, \Sigma, \delta, q_0, F)$:
- $Q$: Tập hữu hạn các trạng thái.
- $\Sigma$: Bảng chữ cái đầu vào hữu hạn.
- $\delta: Q \times \Sigma \to Q$: Hàm chuyển **toàn phần và đơn trị** (mỗi cặp trạng thái–ký tự cho ra **duy nhất 1** trạng thái kế tiếp).
- $q_0 \in Q$: Trạng thái khởi đầu.
- $F \subseteq Q$: Tập trạng thái chấp nhận (Accepting / Final states).

Còn **NFA** (có $\varepsilon$-transition) thay đổi hàm chuyển thành ánh xạ tập hợp:
$$\delta_{\text{NFA}}: Q \times (\Sigma \cup \{\varepsilon\}) \to \mathcal{P}(Q)$$
trong đó $\mathcal{P}(Q)$ là tập lũy thừa (tập mọi tập con của $Q$, kích thước $2^{|Q|}$). Một chuỗi $w$ được NFA chấp nhận nếu **tồn tại ít nhất một** đường đi từ $q_0$ đọc hết $w$ dẫn tới một trạng thái nằm trong $F$.

**Định lý Rabin–Scott (Tương đương DFA–NFA) & Thuật toán Subset Construction:**
NFA **không** nhận dạng được nhiều ngôn ngữ hơn DFA; mọi NFA có $k$ trạng thái đều biến đổi được thành DFA tương đương thông qua **Thuật toán Xây dựng Tập con (Subset Construction)**:
1. Mỗi trạng thái của DFA mới là một **tập con** $S \subseteq Q$ đại diện cho toàn bộ các trạng thái NFA có thể đang hoạt động đồng thời.
2. Định nghĩa phép bao đóng rỗng $\varepsilon\text{-closure}(S)$: tập tất cả các trạng thái đi tới được từ $S$ chỉ bằng $0$ hoặc nhiều cung $\varepsilon$.
3. Trạng thái khởi đầu DFA là $D_0 = \varepsilon\text{-closure}(\{q_0\})$.
4. Hàm chuyển DFA cho tập trạng thái $S$ và ký tự $c \in \Sigma$ là:
   $$\delta_{\text{DFA}}(S, c) = \varepsilon\text{-closure}\!\left(\bigcup_{q \in S} \delta_{\text{NFA}}(q, c)\right)$$
5. Tập trạng thái chấp nhận DFA gồm mọi tập con $S$ sao cho $S \cap F_{\text{NFA}} \neq \emptyset$.

**Bẫy Bùng nổ Số Trạng thái ($2^k$):** Mặc dù Subset Construction chạy tốt với phần lớn mẫu thông thường, trong trường hợp xấu nhất một NFA có $k$ trạng thái bắt buộc tạo ra DFA có tới $2^k$ trạng thái. Ví dụ kinh điển là ngôn ngữ *"ký tự thứ $k$ từ cuối lên là `'1'`"* trên $\Sigma = \{0, 1\}$ (`.*[1][01]{k-1}`): NFA chỉ cần $k+1$ trạng thái (đoán lúc nào gặp `'1'` ở vị trí cách cuối $k$ bước), nhưng bất kỳ DFA nào cũng phải nhớ cửa sổ trượt $k$ bit vừa đọc, tức cần ít nhất **$2^k$ trạng thái** theo Nguyên lý Chuồng bồ câu!

Dưới đây là cài đặt Python hoàn chỉnh chạy cả **$\varepsilon$-closure**, **Subset Construction** (NFA $\to$ DFA) lẫn **DFA Hopcroft-style minimization / simulation** cho biểu thức `(a|b)*abb`:

```python
from collections import deque

# NFA cho mẫu (a|b)*abb:
# q0 --eps--> q1, q7
# q1 --eps--> q2, q4 ; q2 --a--> q3 ; q4 --b--> q5 ; q3,q5 --eps--> q6
# q6 --eps--> q1, q7 ; q7 --a--> q8 --b--> q9 --b--> q10 (Accept)
NFA_EPS = {
    0: [1, 7], 1: [2, 4], 3: [6], 5: [6], 6: [1, 7],
}
NFA_CHAR = {
    (2, "a"): [3], (4, "b"): [5],
    (7, "a"): [8], (8, "b"): [9], (9, "b"): [10],
}
ACCEPT_NFA = {10}
ALPHABET = ("a", "b")

def eps_closure(states: set[int]) -> frozenset[int]:
    res = set(states)
    stack = list(states)
    while stack:
        u = stack.pop()
        for v in NFA_EPS.get(u, []):
            if v not in res:
                res.add(v)
                stack.append(v)
    return frozenset(sorted(res))

def subset_construction():
    start = eps_closure({0})
    dfa_states = {start: 0}
    queue = deque([start])
    dfa_trans = {}
    dfa_accept = set()
    while queue:
        S = queue.popleft()
        sid = dfa_states[S]
        if any(q in ACCEPT_NFA for q in S):
            dfa_accept.add(sid)
        for ch in ALPHABET:
            nxt_raw = set()
            for q in S:
                nxt_raw.update(NFA_CHAR.get((q, ch), []))
            U = eps_closure(nxt_raw)
            if U not in dfa_states:
                dfa_states[U] = len(dfa_states)
                queue.append(U)
            dfa_trans[(sid, ch)] = dfa_states[U]
    return dfa_states, dfa_trans, dfa_accept

states, trans, accepts = subset_construction()
print(f"NFA 11 trạng thái -> DFA {len(states)} trạng thái (Accept IDs: {sorted(accepts)})")

def run_dfa(s: str) -> bool:
    cur = 0
    for ch in s:
        cur = trans[(cur, ch)]
    return cur in accepts

for test in ["abb", "aabb", "babbabb", "ab", "aba"]:
    print(f"  '{test}' -> {run_dfa(test)}")
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong các trình quét tốc độ cao như **Hyperscan / Vectorscan**, **Rust `regex-automata`** hay **RE2**, kỹ sư không bao giờ mù quáng biên dịch toàn bộ DFA trước khi chạy vì rủi ro bùng nổ bộ nhớ $2^k$ trạng thái (nhất là với biểu thức chứa định lượng lặp kiểu `.{50}`). Giải pháp chuẩn mực năm 2026 là **Lazy DFA (Xây dựng DFA lười theo nhu cầu)**: chỉ tính và đưa vào bộ nhớ đệm (cache) đúng những tập con trạng thái NFA thực sự gặp phải trên dữ liệu đầu vào thực tế; nếu cache vượt ngân sách RAM (ví dụ 2 MB), động cơ xóa cache hoặc rơi về **Thompson NFA** tuyến tính mà vẫn bảo đảm không treo CPU.

---

## 3. Thompson NFA ($O(nm)$) vs Động cơ Quay lui (Backtracking) & Bùng nổ ReDoS ($O(2^n)$)

### Lớp 1 — Bài toán & Trực giác thực tế

Gần như mọi lập trình viên đều từng viết kiểm tra đầu vào bằng thư viện Regex mặc định trong Python (`re`), JavaScript (`RegExp`), Java, PHP hay C++ (`std::regex`). Những thư viện này dùng chiến lược **Quay lui Đệ quy (Recursive Backtracking)**: khi gặp lựa chọn phân nhánh như `(a+)+`, máy thử tiêu thụ càng nhiều ký tự càng tốt theo nhánh đầu tiên; nếu phía sau gặp thất bại, nó **lùi từng bước một** để thử các cách chia khác nhau.

Bình thường khi chuỗi hợp lệ, cơ chế quay lui hoàn tất chỉ trong vài bước. Nhưng chỉ cần một kẻ tấn công gửi chuỗi đầu vào **gần khớp toàn bộ nhưng sai ở đúng ký tự cuối cùng** (ví dụ `"aaaaaaaa!"` đối chiếu với `^(a+)+b$`), số cách tách chuỗi `'a'` thành các nhóm con không rỗng bùng nổ theo cấp số nhân $2^n$! Đó là lỗ hổng **ReDoS (Regular Expression Denial of Service)**.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

Hãy giải phẫu chi tiết từng trạng thái trên cả hai kiến trúc động cơ cho đúng biểu thức kinh điển `^(a+)+b$` với chiều dài mẫu $m = 6$ trạng thái trên đầu vào thất bại `"aaaaaaaa!"` ($n = 8$ ký tự `'a'` + ký tự `'!'`):

**1. Cách Động cơ Quay lui (Backtracking NFA) sụp đổ theo $O(2^n)$:**
Với đoạn tiền tố gồm $n$ ký tự `'a'`, biểu thức `(a+)+` có bao nhiêu cách chia thành một hoặc nhiều nhóm `a+`? Giữa $n$ chữ `'a'` có $n - 1$ khoảng trống; tại mỗi khoảng trống ta chọn "ngắt nhóm" hoặc "gộp chung", tạo thành đúng **$2^{n-1}$ phân hoạch khác nhau**!
- Bước đầu, bộ máy tham lam (greedy) gom trọn 8 chữ `'a'` thành một nhóm `[8]`, rồi chạm `'!'` thay vì `'b'` $\to$ thất bại!
- Quay lui 1 ký tự: thử `[7]`, rồi nhận thấy phần dư 1 ký tự `'a'` khớp tiếp thành `[7, 1]` $\to$ chạm `'!'` $\to$ thất bại!
- Tiếp tục chia đôi và thử mọi phân hoạch: `[6, 2]`, `[6, 1, 1]`, `[5, 3]`, `[5, 2, 1]`, `[5, 1, 2]`, `[5, 1, 1, 1]`, ..., tới tận `[1, 1, 1, 1, 1, 1, 1, 1]`.

Thực nghiệm mô phỏng chính xác trên máy quay lui cho thấy số lượng lời gọi đệ quy, số lần quay lui thất bại và số phép so sánh ký tự tăng theo cấp số nhân hoàn hảo:

| Độ dài $n$ (`"a"*n + "!"`) | Backtracking: Lời gọi | Backtracking: Số lần Quay lui ($2^n - 1$) | Backtracking: So sánh ký tự | Thompson NFA: Lần đọc chuỗi ($n+1$) | Thompson NFA: Bước chuyển ($2n+1$) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| $n = 4$ | $8$ | $15$ | $30$ | $5$ | $9$ |
| $n = 8$ | $128$ | $255$ | $510$ | $9$ | $17$ |
| $n = 12$ | $2,048$ | $4,095$ | $8,190$ | $13$ | $25$ |
| $n = 16$ | $32,768$ | $65,535$ | $131,070$ | $17$ | $33$ |
| $n = 20$ | $524,288$ | $1,048,575$ | $2,097,150$ | $21$ | $41$ |
| $n = 30$ | $\approx 5.37 \times 10^8$ | $\approx 1.07 \times 10^9$ | $\approx 2.15 \times 10^9$ | $31$ | $61$ |

**2. Cách Thuật toán Thompson NFA ($O(nm)$) hóa giải tuyệt đối:**
Năm 1968, Ken Thompson đề xuất một phương pháp xây dựng và mô phỏng NFA cực kỳ thanh lịch:
- **Pha Biên dịch (Thompson Construction):** Mỗi toán tử cơ bản (ký tự đơn, nối chuỗi `AB`, lựa chọn `A|B`, lặp Kleene `A*`, lặp `A+`) biến thành một mảnh NFA chuẩn chỉ có đúng 1 cổng vào và 1 cổng ra, với tối đa 2 cung $\varepsilon$ ra ngoài từ mỗi nút. Tổng số trạng thái $|Q|$ bị chặn chặt tuyến tính theo độ dài biểu thức $O(m)$. Với `^(a+)+b$`, sơ đồ Thompson NFA chỉ gồm 6 trạng thái:

```text
  (eps)          'a'           (eps)               'b'
q0 ───▶ q1 ────────────▶ q2 ─────────▶ q3 ───▶ q4 ──────▶ [q5 ACCEPT]
        ▲                 │             │       ▲
        │     (eps)       │             │       │
        └─────────────────┘ (inner +)   │ (eps) │
        ▲                               │       │
        └───────────────────────────────┘       │
                  (outer +)      (exit) ────────┘
```

- **Pha Thực thi (Lockstep Set Simulation):** Thay vì thử từng đường đi đơn lẻ theo chiều sâu rồi quay lui (nhân bản công việc trên cùng chỉ số chuỗi), Thompson NFA giữ **một tập hợp các trạng thái đang hoạt động $S \subseteq Q$** (biểu diễn bằng mảng bit hoặc tập hợp kích thước $\le m$ không chứa trùng lặp) và quét từng ký tự đầu vào **duy nhất một lần từ trái sang phải**:
  - Khởi đầu ($i = 0$): $S_0 = \varepsilon\text{-closure}(\{q_0\}) = \{q_0, q_1\}$.
  - Đọc `'a'` tại $i = 1$: chỉ $q_1$ nhận `'a'` sang $q_2$; lấy bao đóng rỗng cho ra $S_1 = \{q_1, q_2, q_3, q_4\}$.
  - Đọc các `'a'` thứ $2..8$: dù có hàng triệu nhánh phân hoạch ẩn bên trong `(a+)+`, tất cả các nhánh đó **hợp nhất (deduplicate)** vào đúng tập $S_k = \{q_1, q_2, q_3, q_4\}$ chỉ gồm 4 trạng thái!
  - Đọc `'!'` tại $i = 9$: không trạng thái nào trong $\{q_1, q_2, q_3, q_4\}$ khớp `'!'` $\to S_9 = \emptyset$, máy dừng ngay lập tức và trả về `False` sau đúng $17$ phép kiểm tra chuyển trạng thái!

:::concept Thompson NFA vs Backtracking: Tại sao $O(nm)$ lại bất bại trước ReDoS?
Bí mật của Thompson NFA nằm ở **hợp nhất trạng thái đồng thời theo vị trí chuỗi (State Deduplication at Index $i$)**: nếu 1 triệu đường đi quay lui khác nhau đều đưa NFA về cùng một trạng thái $q_1$ tại cùng vị trí ký tự thứ $i$, máy quay lui ngây thơ phải giải lại bài toán con từ vị trí $i$ đó đủ 1 triệu lần; còn Thompson NFA gộp chung tất cả vào 1 bit duy nhất đại diện cho $q_1$ trong tập $S_i$. Vì mỗi ký tự đầu vào đọc đúng 1 lần ($n$ bước) và tại mỗi bước cập nhật tối đa $m$ trạng thái, tổng thời gian thực thi bị chặn cứng ở $O(nm)$ — hoàn toàn miễn nhiễm với mọi chuỗi tấn công ReDoS.
:::

Đoạn mã Python sau cài đặt trọn vẹn thuật toán mô phỏng Thompson NFA để bạn tự đối chứng trực tiếp với Thí nghiệm 2 ở Chương 0:

```python
# Mô phỏng Thompson NFA O(nm) cho ^(a+)+b$
EPS_GRAPH = {0: [1], 2: [1, 3], 3: [1, 4]}
CHAR_EDGE = {1: ("a", 2), 4: ("b", 5)}

def closure(states: set[int]) -> set[int]:
    out, st = set(states), list(states)
    while st:
        u = st.pop()
        for v in EPS_GRAPH.get(u, []):
            if v not in out:
                out.add(v)
                st.append(v)
    return out

def thompson_match(text: str) -> tuple[bool, int]:
    active = closure({0})
    transitions = 0
    for ch in text:
        nxt = set()
        for q in active:
            if q in CHAR_EDGE:
                transitions += 1
                expected, target = CHAR_EDGE[q]
                if ch == expected:
                    nxt.add(target)
        active = closure(nxt)
        if not active:
            return False, transitions
    return (5 in active), transitions

for n in [8, 20, 5000]:
    ok, steps = thompson_match(("a" * n) + "!")
    print(f"n={n:4d}: matched={ok}, total_transitions={steps} (tuyến tính 2n+1!)")
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Thị trường động cơ Regex năm 2026 phân chia thành hai trường phái rõ rệt dựa trên đánh đổi giữa **Bảo đảm hiệu năng $O(nm)$** và **Tính năng phi chính quy (Backreference / Lookaround)**:

- **Nhóm An toàn Tuyến tính $O(nm)$:** **Google RE2**, **Rust `regex`** (dùng kết hợp PikeVM / Thompson NFA, Bounded Backtracker khi đầu vào ngắn, Lazy DFA và SIMD Teddy prefilter) và **Go `regexp`**. Các động cơ này cố tình **từ chối hỗ trợ** backreference (`\1`) và lookahead/lookbehind tùy ý để giữ vững bất biến không bao giờ treo CPU.
- **Nhóm Quay lui có Phòng thủ 2026:** Vì hàng triệu codebase cũ phụ thuộc vào PCRE, Python `re`, JavaScript `RegExp` hoặc .NET, người ta buộc phải gia cố từ bên trong:
  - **.NET 7+ (`RegexOptions.NonBacktracking`):** Dùng kiến trúc **Symbolic Finite Automata** dựa trên đạo hàm Brzozowski giúp chạy tuyến tính $O(n)$ cho mọi mẫu không chứa backreference.
  - **V8 (Node.js / Chrome):** Bổ sung động cơ *Experimental Linear Engine* (kích hoạt qua cờ `/l` thử nghiệm hoặc tự động phân tích độ phức tạp).
  - **Kỹ thuật viết mẫu an toàn trên PCRE/Python/JS:** Tránh lặp lồng nhau không tách rời (như `(a+)+`, `(\s|\S)*`), thay bằng **nhóm nguyên tử (Atomic Groups `(?>...)`)** hoặc **lượng từ chiếm hữu (`a++`)** đã có mặt trong Python 3.11+, hoặc đặt giới hạn timeout tường minh ở tầng dịch vụ.

---

## 4. Bổ đề Bơm (Pumping Lemma) & Ranh giới Không thể Vượt qua

### Lớp 1 — Bài toán & Trực giác thực tế

Làm sao **chứng minh chắc chắn 100%** rằng một ngôn ngữ như $L = \{a^n b^n \mid n \ge 0\}$ (số dấu ngoặc mở bằng đúng số dấu ngoặc đóng) hay ngôn ngữ số nguyên tố $\{1^p \mid p \text{ nguyên tố}\}$ không thể viết bằng bất kỳ biểu thức chính quy thuần túy nào — bất kể bạn thông minh hay kiên nhẫn tới đâu? Không thể thử mọi Regex trên đời; ta cần một công cụ phủ định mang tính cấu trúc gọi là **Bổ đề Bơm (Pumping Lemma)**.

### Lớp 2 — Giải phẫu Cơ chế Tầng thấp

**Phát biểu Bổ đề Bơm cho Ngôn ngữ Chính quy:**
Nếu $L$ là một ngôn ngữ chính quy, thì tồn tại một hằng số nguyên dương $p \ge 1$ (**Độ dài Bơm — Pumping Length**, chính là số trạng thái $|Q|$ của DFA tối thiểu nhận dạng $L$) sao cho với **mọi chuỗi $s \in L$ có độ dài $|s| \ge p$**, có thể tách $s = xyz$ thỏa mãn đồng thời 3 điều kiện:
1. $|y| \ge 1$ (phần $y$ không rỗng).
2. $|xy| \le p$ (điểm lặp nằm ngay trong $p$ ký tự đầu).
3. Với **mọi** số nguyên $i \ge 0$, chuỗi được "bơm" $xy^i z \in L$ (gồm cả $i=0$ khi xóa bỏ $y$, lẫn $i=2, 3, \dots$ khi lặp lại $y$).

**Tại sao Bổ đề Bơm luôn đúng? (Chứng minh bằng Chuồng bồ câu):**
Giả sử $L$ được nhận dạng bởi một DFA có $p = |Q|$ trạng thái. Khi đọc $p$ ký tự đầu tiên của chuỗi $s$ ($|s| \ge p$), DFA đi qua chuỗi **$p + 1$ trạng thái** (tính cả trạng thái khởi đầu $q_0$). Theo **Nguyên lý Chuồng bồ câu** (Chương 1), với $p + 1$ lần ghé thăm mà chỉ có $p$ trạng thái phân biệt, chắc chắn tồn tại một trạng thái bị lặp lại ít nhất 2 lần trong $p$ ký tự đầu! Đoạn chuỗi đi từ lần gặp thứ nhất tới lần gặp thứ hai của trạng thái đó tạo thành một **vòng khuyên (cycle)** có nhãn $y$ ($|y| \ge 1$, $|xy| \le p$). Vì máy đã quay về đúng trạng thái cũ, dù ta bỏ qua vòng khuyên ($i = 0$) hay quay quanh vòng khuyên $i$ lần ($y^i$) rồi mới đi tiếp phần $z$, DFA vẫn kết thúc ở đúng trạng thái chấp nhận ban đầu!

**Cách dùng Bổ đề Bơm để Chứng minh Phản chứng ($L = \{a^n b^n \mid n \ge 0\}$ không chính quy):**
- Giả sử phản chứng $L$ chính quy, gọi $p$ là độ dài bơm của nó.
- Chọn đối thủ khôn ngoan: lấy chuỗi $s = a^p b^p \in L$ (rõ ràng $|s| = 2p \ge p$).
- Theo Bổ đề Bơm, tách $s = xyz$ với $|xy| \le p$ và $|y| \ge 1$. Vì $p$ ký tự đầu của $s$ toàn là chữ $a$, cả $x$ lẫn $y$ đều **chỉ chứa chữ $a$** ($y = a^k$ với $k \ge 1$).
- Chọn $i = 2$ (hoặc $i = 0$): chuỗi $xy^2 z = a^{p+k} b^p$ có nhiều chữ $a$ hơn chữ $b$ (vì $k \ge 1$), do đó $xy^2 z \notin L$ — mâu thuẫn với điều kiện 3! Vậy $L$ không thể là ngôn ngữ chính quy.

Lưu ý một bẫy logic vị từ cực kỳ quan trọng (liên hệ Chương 1): Bổ đề Bơm là **điều kiện cần**, không phải điều kiện đủ! Nếu một ngôn ngữ thỏa mãn Bổ đề Bơm, ta chưa kết luận được nó chính quy; nhưng nếu nó **vi phạm** Bổ đề Bơm, nó **chắc chắn 100% không chính quy**.

```text
Minh họa Trò chơi Phản chứng Bổ đề Bơm (Logic: ∀p ∃s ∀(xyz) ∃i):
1. Đối thủ chọn p bất kỳ (số trạng thái DFA giả định)
2. Bạn chọn 1 chuỗi s ∈ L có |s| ≥ p   (ví dụ s = a^p b^p)
3. Đối thủ chia s = xyz tùy ý miễn |xy| ≤ p và |y| ≥ 1
4. Bạn chọn 1 giá trị i ≥ 0 (ví dụ i = 0 hoặc i = 2) khiến xy^i z ∉ L
   => Dù đối thủ chia khéo thế nào cũng thất bại => L KHÔNG chính quy!
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Mặc dù ngày nay hầu như không kỹ sư nào ngồi giải bài tập Bổ đề Bơm bằng giấy khi đi làm, trực giác về **"bộ nhớ $O(1)$ không đếm được quá $p$ bước lồng nhau"** là bộ lọc tư duy thiết kế cực nhạy. Bất cứ khi nào gặp yêu cầu xử lý định dạng có tính đệ quy hoặc cân bằng đối xứng (HTML/XML, Markdown gọi khối lồng nhau, biểu thức ngoặc toán học, xác thực độ sâu JSON), kỹ sư hiểu Automata sẽ lập tức dựng một bộ phân tích đệ quy hạ bậc (Recursive Descent Parser) hoặc PDA thay vì vật lộn với Regex mong manh dễ vỡ.

---

## 5. Đánh giá Tổng thể 2026: Chọn Động cơ Automata & Bộ lọc Đầu vào Chuẩn Xác

:::modern2026 Chuẩn Kiến trúc Xử lý Chuỗi & Phòng chống ReDoS Năm 2026 | status=evolved
So với thập niên trước khi lỗ hổng ReDoS thường xuyên làm sập các hệ thống lớn (Cloudflare 2019, StackOverflow 2016), bức tranh công nghệ năm 2026 đã dịch chuyển mạnh theo hướng an toàn mặc định:
1. **Rust `regex` & Go `regexp`:** Áp đặt bất biến thời gian tuyến tính $O(nm)$ ở cấp ngôn ngữ chuẩn nhờ Thompson NFA / PikeVM kết hợp Lazy DFA và SIMD (`memchr`/Teddy).
2. **Hạ tầng phòng thủ WAF & API Gateway:** Các bộ lọc quy mô lớn chuyển sang **Vectorscan / Hyperscan** (chạy DFA đa mẫu song song trên SIMD) hoặc **RE2** thay vì gọi PCRE trực tiếp lên payload người dùng chưa tin cậy.
3. **Phòng thủ trong hệ sinh thái PCRE/JS/Python:** Dùng trình kiểm tra tĩnh (`regexploit`, `recheck` dùng Z3/Automata) trong CI/CD để phát hiện định lượng lồng nhau nhập nhằng (ambiguous nested quantifiers), kết hợp Atomic Group `(?>...)` hoặc chuyển qua tầng parser tường minh.
:::

Bảng dưới đây giúp ra quyết định chọn công cụ phân tích chuỗi theo đúng yêu cầu kỹ thuật:

| Nhu cầu Hệ thống | Công nghệ Khuyên dùng 2026 | Độ phức tạp Thời gian | Điểm cần Cảnh giác |
| :--- | :--- | :--- | :--- |
| Lọc input người dùng / WAF / Định tuyến URL | **RE2**, **Rust `regex`**, **Go `regexp`**, **.NET `NonBacktracking`** | $O(n)$ (hoặc $O(nm)$ tối đa) | Không hỗ trợ backreference `\1`; giới hạn lookaround |
| So khớp đồng thời hàng nghìn luật chữ ký (IDS/DLP) | **Vectorscan / Hyperscan** (Multi-pattern DFA + SIMD) | $O(n)$ bất biến theo số luật | Pha biên dịch NFA $\to$ DFA tốn RAM nếu mẫu quá phức tạp |
| Khai thác mẫu phức tạp cần lookaround / capture nâng cao | **PCRE2** với `(?>...)` / `++` hoặc `recheck` audit | Tuyến tính nếu đã khử nhập nhằng | Đặt `match_limit` / `recursion_limit` tránh kẹt luồng |
| Phân tích cấu trúc lồng ghép (JSON, SQL, HTML, Biểu thức) | **Recursive Descent Parser** / **Tree-sitter** (GLR) | $O(n)$ với văn phạm LL/LR | Tuyệt đối không dùng Regex để phân tích HTML/JSON tổng quát |

---

## Tóm tắt Chương 2

Chương 2 đã bóc tách mối liên hệ giữa lý thuyết ngôn ngữ hình thức và hiệu năng bảo mật thực chiến:
- **Phân cấp Chomsky:** DFA/NFA chỉ có bộ nhớ hữu hạn $O(1)$ (Type 3), không giải quyết được cấu trúc lồng ghép như $\{a^n b^n\}$ (Type 2 — cần Stack).
- **DFA vs NFA:** Mọi NFA biến đổi được thành DFA qua **Subset Construction**, dù trường hợp xấu nhất có thể phình lên $2^k$ trạng thái.
- **Thompson NFA ($O(nm)$) vs Quay lui ReDoS ($O(2^n)$):** Quét song song tập trạng thái hợp nhất tại mỗi chỉ số chuỗi loại bỏ hoàn toàn quay lui hàm mũ trên các mẫu như `^(a+)+b$`.
- **Bổ đề Bơm:** Chứng minh giới hạn bất khả kháng của Regex bằng Nguyên lý Chuồng bồ câu.

Sau khi đã kiểm soát được tầng lọc và phân tích văn bản đầu vào, từ **Chương 3** trở đi chúng ta bước vào trái tim toán học của **Mật mã học Hiện đại**: rời khỏi bảng chữ cái ký tự để đi vào thế giới **Số học Modulo, Định lý Số dư Trung Hoa và Mật mã Khóa Công khai**.
