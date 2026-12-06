# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Prolog và Datalog đại diện cho nhánh **lập trình logic (logic programming)** dựa trên tập con **mệnh đề Horn (Horn clauses)** của logic vị từ bậc nhất (First-Order Logic — FOL). Khác hoàn toàn với mô hình mệnh lệnh (imperative) vốn mô tả luồng biến đổi trạng thái theo chuỗi lệnh, hay mô hình hàm (functional) vốn mô tả ánh xạ đầu vào–đầu ra xác định, chương trình Prolog/Datalog khai báo một tập **quan hệ (relations)** dưới dạng sự kiện (facts) và luật suy diễn (rules), sau đó ủy quyền cho bộ suy diễn tìm phép gán thỏa mãn mục tiêu truy vấn (goal). Điểm khác biệt mang tính phân nhánh giữa hai ngôn ngữ nằm ở sức mạnh biểu đạt cú pháp và chiến lược lượng giá: Prolog cho phép **hạng tử phức hợp lồng nhau vô hạn (compound terms / functors)** và chạy **SLD Resolution từ trên xuống (top-down, depth-first)** với quay lui (backtracking), trong khi Datalog thuần cấm hàm tạo đệ quy (function symbols) trên cột dữ liệu cơ sở để bảo đảm miền Herbrand hữu hạn và đánh đổi tính Turing-complete lấy **bảo đảm dừng tuyệt đối (guaranteed termination)** thông qua lượng giá từ dưới lên (bottom-up fixpoint).

---

## 1. Hạng tử, Biến Logic Đơn Gán & Hệ Kiểu Động / Tĩnh

Trong ISO Prolog, toàn bộ dữ liệu và chính mã nguồn chương trình đều đồng nhất về một cấu trúc duy nhất: **hạng tử (term)** — một đặc trưng homoiconic sánh ngang S-expression của Lisp. Không tồn tại kiểu dữ liệu tĩnh ở thời điểm biên dịch trong ISO Prolog cổ điển (ngoại trừ các biến thể có kiểu như Mercury hay hệ thống chú thích `pldoc`/Gradual Typing); thay vào đó, kiểu được nhận diện động tại runtime qua thẻ bit (tag bits) của ô nhớ hạng tử.

Phân cấp cú pháp hạng tử trong Prolog gồm 4 nhóm nguyên thủy:

1. **Nguyên tử (Atoms)**: hằng ký hiệu bất biến, bắt đầu bằng chữ thường (`alice`, `node_1`), nằm trong nháy đơn (`'HTTP/1.1'`, `'foo-bar'`), hoặc là chuỗi ký hiệu toán tử (`:-`, `-->`, `=..`, `[]`). Atom được intern vào bảng nguyên tử toàn cục (atom table) nên phép so sánh bằng đạt độ phức tạp $O(1)$ theo địa chỉ/handle.
2. **Số (Numbers)**: số nguyên độ chính xác tùy ý (arbitrary-precision integers / bignum trong SWI-Prolog, Scryer Prolog, ECLiPSe) và số thực dấu phẩy động IEEE 754 `double` 64-bit. Biểu thức số học như `3 + 2` **không tự động ước lượng** — nó chỉ là hạng tử phức hợp `+(3, 2)`.
3. **Biến Logic (Logic Variables)**: bắt đầu bằng chữ hoa (`X`, `Parent`) hoặc dấu gạch dưới (`_Acc`, `_`). Biến `_` là biến ẩn danh (anonymous variable), mỗi lần xuất hiện tạo ra một biến độc lập riêng biệt. Khác với biến khả biến trong C/Python, biến Prolog là **đơn gán (single-assignment / write-once)** trên mỗi nhánh chứng minh: nó khởi đầu ở trạng thái tự do (unbound/free), có thể được đồng nhất (unified) với một hạng tử đúng một lần và chỉ trở lại trạng thái tự do khi bộ máy quay lui hoàn tác nhánh đó.
4. **Hạng tử phức hợp (Compound Terms)**: có dạng `functor(Arg1, ..., ArgN)` với định danh `Name/Arity` (ký hiệu chỉ báo vị từ — predicate indicator, ví dụ `edge/2`, `tree/3`). `Arg1..ArgN` có thể là bất kỳ hạng tử nào kể cả biến tự do, cho phép tạo **cấu trúc dữ liệu chứa lỗ hổng (partially instantiated structures)** — nền tảng của difference lists và hàng đợi $O(1)$.

Ngược lại, các biến thể **Datalog hiện đại** (Soufflé, CodeQL, Datomic) áp dụng **hệ kiểu tĩnh (static typing)** trên từng cột của quan hệ (relation) để tối ưu hóa bố cục bộ nhớ thành cột phẳng (flat tuple arrays) và B-Tree khóa số nguyên 32-bit/64-bit. Trong Soufflé Datalog, mọi chuỗi (`symbol`) được ánh xạ sang chỉ mục số nguyên trong bảng ký hiệu ngay lúc nạp dữ liệu, còn các kiểu số (`number`, `unsigned`, `float`) hoặc kiểu đại số (ADT — Algebraic Data Types trong Soufflé bản mới) được kiểm tra chặt ở bước biên dịch.

```prolog
% === ISO Prolog: Hạng tử, Biến đơn gán & Phân biệt Unification vs Arithmetic ===
% Sự kiện (facts) định nghĩa quan hệ có hướng trong đồ thị phụ thuộc
edge(parser, ast).
edge(ast, typecheck).
edge(typecheck, ir_gen).
edge(ir_gen, regalloc).

% Hạng tử phức hợp lồng nhau & biến đơn gán
ast_node(binop('+', var(x), lit(42))).

% Phép toán =/2 là hợp nhất cấu trúc (structural unification), KHÔNG tính số học
test_unification :-
    Expr = 3 + 2,               % Expr hợp nhất với compound term +(3, 2)
    Expr = +(A, B),             % Trích xuất A = 3, B = 2 qua pattern matching
    Sum is A + B,               % is/2 bắt buộc vế phải đã định trị (ground) -> Sum = 5
    Sum =:= 5,                  % =:=/2 so sánh giá trị số học (5 =:= 5.0 là đúng)
    \+ (5 == 5.0),              % ==/2 so sánh đồng nhất cú pháp chặt (int khác float)
    functor(Expr, F, Arity),    % F = (+), Arity = 2
    Expr =.. [Op | Args],       % Univ operator: Op = (+), Args = [3, 2]
    format('Op=~w Args=~w Sum=~d~n', [Op, Args, Sum]).
```

Điểm chí tử với kỹ sư chuyển từ ngôn ngữ mệnh lệnh sang Prolog là phân biệt bốn họ toán tử so sánh:
- `=/2` (unification): cố gắng tìm phép thế (substitution) làm hai vế đồng nhất cấu trúc; có thể gán biến tự do ở cả hai phía.
- `==/2` và `\==/2` (term equivalence): kiểm tra hai hạng tử đã y hệt nhau về mặt cú pháp tại thời điểm hiện tại mà **tuyệt đối không gán thêm biến**.
- `=:=/2` và `=\=/2` (arithmetic equality): ước lượng biểu thức số học ở hai vế rồi so sánh giá trị toán học (yêu cầu mọi biến đã được gán số, nếu không sẽ ném `instantiation_error`).
- `is/2`: đánh giá số học vế phải rồi hợp nhất kết quả với vế trái; vế phải không thể đảo ngược để giải phương trình (`5 is X + 2` gây lỗi runtime). Muốn lập trình số học hai chiều thuần túy, kỹ sư Prolog hiện đại thay `is/2` bằng ràng buộc miền hữu hạn `library(clpfd)` (`#=/2`, `#</2`).

---

## 2. Danh sách, Chuỗi & Cấu trúc Dữ liệu Đệ quy

Trong ISO Prolog, **danh sách (list)** không phải là một mảng liên tục (contiguous array) mà là syntactic sugar cho hạng tử phức hợp nhị phân dạng cons-cell `'.'(Head, Tail)` (hoặc `'[|]'(Head, Tail)` trong SWI-Prolog 7+ để giải phóng toán tử dấu chấm cho Dicts), kết thúc bằng nguyên tử rỗng `[]`. Cú pháp `[H|T]` và `[A, B | Rest]` cho phép vừa kiến tạo vừa tách đầu–đuôi danh sách ngay tại phần đầu mệnh đề (clause head).

Về **chuỗi ký tự (strings)**, lịch sử ISO Prolog tạo ra một sự phân mảnh đáng kể mà kỹ sư cần nắm rõ qua cờ chuẩn `double_quotes`:
- `chars` (khuyến nghị bởi Scryer Prolog và cộng đồng Prolog hiện đại): `"abc"` là danh sách các nguyên tử 1 ký tự `[a, b, c]`, cực kỳ tự nhiên khi viết DCG (Definite Clause Grammars) và tối ưu bộ nhớ trong Scryer nhờ biểu diễn packed UTF-8 slice bên dưới.
- `codes` (truyền thống ISO 1995): `"abc"` là danh sách mã điểm Unicode `[97, 98, 99]`.
- `string` (mặc định của SWI-Prolog 7+): `"abc"` là kiểu nguyên thủy bất biến packed byte/UTF-8 riêng biệt, giảm 8–16 lần bộ nhớ so với cons-cell trên Heap nhưng phá vỡ tính tương thích trực tiếp với DCG chuẩn nếu không chuyển đổi.

```prolog
% === Xử lý Danh sách, Đệ quy Đuôi & Tránh O(N^2) với Bộ tích lũy ===
% Nối danh sách chuẩn: quan hệ đa chiều (có thể nối, tách tiền tố, liệt kê mọi cách tách)
my_append([], Ys, Ys).
my_append([X|Xs], Ys, [X|Zs]) :-
    my_append(Xs, Ys, Zs).

% Đảo danh sách O(N) dùng accumulator + tận dụng Last Call Optimization (LCO)
rev_linear(Xs, Rev) :-
    rev_acc(Xs, [], Rev).

rev_acc([], Acc, Acc).
rev_acc([X|Xs], Acc, Rev) :-
    rev_acc(Xs, [X|Acc], Rev).

% Cắt lát (slice) danh sách hoàn toàn khai báo bằng append/3
% Truy vấn: ?- list_slice([a,b,c,d,e], 1, 3, Sub). -> Sub = [b,c,d].
list_slice(List, Offset, Len, Slice) :-
    length(Prefix, Offset),
    length(Slice, Len),
    append(Prefix, Rest, List),
    append(Slice, _, Rest).
```

Quan sát `list_slice/4` cho thấy sức mạnh độc bản của lập trình quan hệ: không có vòng lặp `for`, không chỉ số mảng, không kiểm tra biên thủ công. Quan hệ `length/2` dựng khung danh sách chứa các biến tự do `[_, _, _]`, sau đó `append/3` hợp nhất khung đó với danh sách gốc; nếu `Offset + Len` vượt độ dài danh sách, mục tiêu tự động **thất bại sạch (fail cleanly)** thay vì đọc tràn bộ nhớ hay ném ngoại lệ chỉ mục.

---

## 3. Mệnh đề Horn, Luồng Điều khiển Không Tất định & Pattern Matching

Mọi định nghĩa vị từ trong Prolog/Datalog đều là tập hợp các **mệnh đề xác định (definite Horn clauses)** có dạng:

$$H \leftarrow B_1 \land B_2 \land \dots \land B_k \quad (k \ge 0)$$

Trong cú pháp Prolog, ký hiệu `:-` đọc là "nếu (if)", dấu phẩy `,` là phép hội ($\land$ — thực thi tuần tự từ trái sang phải), dấu chấm phẩy `;` là phép tuyển ($\lor$ — tạo nhánh lựa chọn / choice point), và dấu chấm `.` kết thúc mệnh đề. Khi $k = 0$, ta có **sự kiện (fact)** `H.` tương đương $H \leftarrow \top$. Một truy vấn `?- G1, G2.` thực chất là một **mệnh đề mục tiêu (goal clause)** phủ định $\leftarrow G_1 \land G_2$, và chứng minh thành công nghĩa là dẫn xuất ra mệnh đề rỗng $\square$ (mâu thuẫn logic — proof by refutation).

Luồng điều khiển trong Prolog không dùng `if/else` hay `switch/case` như lõi ngôn ngữ mà thực hiện qua **khớp mẫu nhiều mệnh đề (multi-clause head unification)** kết hợp với **tìm kiếm quay lui theo chiều sâu (DFS backtracking)**:

1. Khi gọi mục tiêu `p(Arg1, ..., ArgN)`, máy ảo dò lần lượt các mệnh đề của `p/N` từ trên xuống dưới (nhưng tối ưu nhảy thẳng nhóm ứng viên bằng chỉ mục tham số đầu tiên — First-Argument Indexing).
2. Nếu nhiều mệnh đề có khả năng khớp, máy ảo đẩy một **Choice Point** lên ngăn xếp để ghi nhớ mệnh đề tiếp theo cần thử nếu nhánh hiện tại thất bại.
3. Khi thân mệnh đề thất bại, bộ thực thi hoàn tác mọi phép gán biến phát sinh kể từ Choice Point gần nhất (thông qua Trail Stack) và chuyển sang mệnh đề kế tiếp.

:::concept Luồng Điều khiển SLD Resolution & Sự khác biệt của Datalog
**Prolog (Top-Down SLD Resolution)** bắt đầu từ mục tiêu truy vấn `?- Q` và mở rộng ngược về các sự kiện gốc. Thứ tự viết mệnh đề và thứ tự các mục tiêu con trong thân mệnh đề **quyết định trực tiếp tính dừng và độ phức tạp thời gian** — đảo hai dòng trong một vị từ đệ quy có thể biến thuật toán $O(N)$ thành vòng lặp vô hạn (đặc biệt với đệ quy trái — left recursion).

**Datalog (Bottom-Up Fixpoint Evaluation)** đảo ngược hoàn toàn hướng thực thi: xuất phát từ tập sự kiện cơ sở (**EDB — Extensional Database**), bộ máy áp dụng đồng loạt mọi luật suy diễn theo từng vòng lặp để sinh tập sự kiện dẫn xuất (**IDB — Intensional Database**) cho đến khi không còn bộ dữ liệu mới nào được sinh ra (đạt điểm bất động tối thiểu — least fixpoint). Nhờ tính đơn điệu trên miền hữu hạn, thứ tự viết luật và đệ quy trái hoàn toàn vô hại trong Datalog.
:::

Dưới đây là so sánh trực tiếp cùng bài toán **bao đóng bắc cầu đồ thị (transitive closure / reachability)** trên đồ thị có chu trình giữa Prolog và Soufflé Datalog:

```datalog
// === Soufflé Datalog: Kiểu tĩnh, Quan hệ cơ sở (EDB) & Đệ quy Trái An toàn ===
.decl edge(src: symbol, dst: symbol)
.input edge

.decl reachable(src: symbol, dst: symbol)
.output reachable

// Luật cơ sở & luật đệ quy trái (HOÀN TOÀN AN TOÀN và luôn dừng trên đồ thị có chu trình)
reachable(X, Y) :- edge(X, Y).
reachable(X, Z) :- reachable(X, Y), edge(Y, Z).

// Phát hiện mọi nút nằm trên ít nhất một chu trình (cycle detection)
.decl in_cycle(node: symbol)
.output in_cycle
in_cycle(X) :- reachable(X, X).
```

Nếu viết y hệt hai dòng `reachable(X, Z) :- reachable(X, Y), edge(Y, Z).` vào ISO Prolog không dùng Tabling, truy vấn trên bất kỳ đồ thị nào (kể cả không có chu trình!) cũng sẽ **rơi vào đệ quy vô hạn (stack overflow)** ngay lập tức khi quay lui, vì SLD luôn chọn mệnh đề đầu tiên của nhánh đệ quy trái trước khi thu hẹp không gian tìm kiếm. Trong Prolog thuần, lập trình viên buộc phải truyền thêm danh sách các nút đã thăm `Visited` để chặn chu trình.

---

## 4. Vị từ Bậc cao, Closure & Meta-programming

Dù Prolog không có kiểu hàm hạng nhất như Haskell hay OCaml, ISO Prolog và đặc biệt là `library(apply)` / `library(yall)` (Yet Another Lambda Library trong SWI-Prolog và Logtalk) cung cấp cơ chế **vị từ bậc cao (higher-order predicates)** thông qua `call/1..N`. Thay vì closure khép kín môi trường từ vựng (lexical environment capture), `call(Closure, Arg1, Arg2)` thực hiện **áp dụng từng phần theo vị trí (partial application / currying)** bằng cách nối thêm các đối số mới vào cuối hạng tử phức hợp `Closure` rồi gọi vị từ tương ứng.

```prolog
% === Vị từ bậc cao (call/N), Lambda (yall) & Tổng hợp nghiệm (findall/bagof/setof) ===
:- use_module(library(apply)).
:- use_module(library(yall)).

scale_add(Factor, Offset, X, Y) :-
    Y is X * Factor + Offset.

demo_higher_order(DoubledPlusOne, Evens, UniqueTargets) :-
    % Áp dụng từng phần: call(scale_add(2, 1), X, Y) -> scale_add(2, 1, X, Y)
    maplist(scale_add(2, 1), [1, 2, 3, 4], DoubledPlusOne),

    % Lambda trong SWI-Prolog (yall): [Args]>>Goal (biến tự do bên ngoài ghi trong {Vars})
    Threshold = 2,
    include({Threshold}/[X]>>(X > Threshold, 0 =:= X mod 2), [1, 2, 3, 4, 6], Evens),

    % All-solutions predicates: thu thập mọi nghiệm qua backtracking có kiểm soát
    % setof/3 tự động sắp xếp và khử trùng lặp; toán tử ^ đánh dấu biến lượng từ tồn tại
    setof(Dst, Src^edge(Src, Dst), UniqueTargets).
```

Lưu ý sắc bén về bộ ba vị từ thu thập toàn bộ nghiệm (`findall/3`, `bagof/3`, `setof/3`):
- `findall(Template, Goal, Bag)` luôn thành công (trả về `[]` nếu `Goal` không có nghiệm), không gom nhóm theo biến tự do và sao chép nghiệm sang vùng nhớ độc lập rồi chủ động ép quay lui (`fail`-driven loop) để vét cạn mọi Choice Point.
- `bagof/3` và `setof/3` phân nhóm nghiệm theo các biến tự do xuất hiện trong `Goal` nhưng không nằm trong `Template`; nếu lập trình viên quên khai báo biến tồn tại bằng toán tử `Var^Goal`, vị từ sẽ sinh nhiều nhóm nghiệm rời rạc qua quay lui — một cái bẫy kinh điển khi tổng hợp đồ thị trong Prolog.
- Bên cạnh đó, nhờ tính homoiconic, Prolog hỗ trợ lập trình meta cực mạnh với `clause/2`, `copy_term/2`, `term_variables/2`, `assertz/1`, `retract/1`, và mở rộng cú pháp thời điểm biên dịch qua `term_expansion/2` và `goal_expansion/2` — chính là cơ chế được dùng để biên dịch trực tiếp DCG sang mã Prolog chuẩn mà không cần sửa đổi trình thông dịch lõi.
