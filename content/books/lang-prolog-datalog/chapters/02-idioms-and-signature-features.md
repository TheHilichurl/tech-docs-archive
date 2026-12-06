# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu cú pháp bề mặt của Prolog trông tối giản đến mức khắc kỷ, thì chiều sâu thực sự của lập trình logic lại nằm ở năm cơ chế kiến trúc tạo nên bản sắc không thể thay thế của họ ngôn ngữ này: **Hợp nhất Robinson & Occur Check**, **Cut (`!`) & Phủ định như Thất bại (Negation-as-Failure)**, **Danh sách Hiệu (Difference Lists) & Văn phạm Mệnh đề Xác định (DCG)**, **Lập trình Ràng buộc Miền Hữu hạn (CLP(FD))** và **Đánh giá Điểm Bất động Bán-ngây thơ (Semi-naive Fixpoint) cùng Phủ định Phân tầng (Stratified Negation)** của Datalog. Hiểu thấu các cơ chế này là ranh giới giữa việc viết mã Prolog "chạy tạm được theo kiểu mệnh lệnh" với việc khai thác đúng sức mạnh suy diễn biểu tượng và phân tích tĩnh đồ thị quy mô lớn.

---

## 1. Hợp nhất Robinson, Phép thế Tổng quát Nhất (MGU) & Lỗ hổng Occur Check

Phép toán nền tảng nhất của Prolog là **thuật toán hợp nhất Robinson (1965)**: cho hai hạng tử $t_1$ và $t_2$, tìm phép thế tổng quát nhất (**MGU — Most General Unifier**) $\sigma$ sao cho $t_1\sigma \equiv t_2\sigma$, và mọi phép hợp nhất khác $\theta$ đều có thể phân tách qua $\sigma$ ($\theta = \sigma \circ \tau$). Ví dụ, hợp nhất `f(X, g(b))` và `f(a, Y)` sinh ra $\sigma = \{X \mapsto a, Y \mapsto g(b)\}$.

Trong lý thuyết logic thuần túy, trước khi gán biến tự do $X$ với hạng tử phức hợp $t$, thuật toán hợp nhất **bắt buộc phải thực hiện Occur Check**: kiểm tra xem $X$ có xuất hiện bên trong $t$ hay không. Nếu $X \in \text{vars}(t)$ (như phương trình $X = f(X)$), phép hợp nhất phải thất bại vì không tồn tại cây hữu hạn nào thỏa mãn phương trình đó.

Tuy nhiên, phần lớn máy ảo Prolog tiêu chuẩn (kể cả ISO Prolog mặc định với `=/2`) **tắt Occur Check theo mặc định**! Lý do hoàn toàn mang tính thuật toán: kiểm tra Occur Check trong quá trình hợp nhất đẩy độ phức tạp của thao tác cơ sở `X = Tail` từ $O(1)$ lên $O(|t|)$ — biến thao tác nối đầu danh sách tuyến tính $O(N)$ thành $O(N^2)$ nếu không dùng thuật toán hợp nhất đồ thị phức tạp kiểu Martelli–Montanari hay Paterson–Wegman. Hệ quả của việc tắt Occur Check là:
- Phép hợp nhất `X = f(X)` thành công và tạo ra **cây vô hạn / hạng tử hữu tỷ (rational tree / cyclic term)** trong bộ nhớ Heap (một con trỏ tự trỏ ngược vào cấu trúc chứa nó).
- Nếu một vị từ đệ quy duyệt cấu trúc vô tình đi vào hạng tử vòng này mà không kiểm tra `acyclic_term/1`, chương trình sẽ lặp vô hạn.
- Khi cần tính đúng đắn logic tuyệt đối (ví dụ bộ kiểm tra kiểu Hindley–Milner type inference, nơi quy tắc `T = fn(T, int)` bắt buộc phải báo lỗi kiểu đệ quy vô hạn), lập trình viên phải gọi tường minh `unify_with_occurs_check/2` hoặc bật cờ `set_prolog_flag(occurs_check, true)`.

```prolog
% === Minh họa Type Inference (Hindley-Milner thu gọn) dùng Unification & Occur Check ===
% Kiểm tra kiểu ứng dụng hàm: nếu Func có kiểu arrow(ArgT, RetT), thống nhất ArgT với kiểu đối số
infer(Env, var(X), Type) :-
    member(X:Type, Env), !.
infer(_, int(_), t_int).
infer(Env, lam(X, Body), arrow(ArgT, RetT)) :-
    infer([X:ArgT | Env], Body, RetT).
infer(Env, app(Fn, Arg), RetT) :-
    infer(Env, Fn, FnT),
    infer(Env, Arg, ArgT),
    % BẮT BUỘC dùng occur check: chặn biểu thức tự áp dụng (lam x. x x) gây kiểu vô hạn!
    unify_with_occurs_check(FnT, arrow(ArgT, RetT)).

% ?- infer([], lam(x, app(var(x), var(x))), T).
% -> false. (Nhờ occur check phát hiện ArgT xuất hiện trong arrow(ArgT, RetT))
% Nếu dùng =/2 thường: T = arrow(T, _G1) (cyclic term -> PHÁ VỠ TÍNH ĐÚNG ĐẮN HỆ KIỂU!)
```

---

## 2. Cut (`!`), Green Cut vs Red Cut & Negation-as-Failure (`\+`)

Toán tử **Cut (`!`)** là cơ chế cắt tỉa cây tìm kiếm SLD mạnh mẽ nhất nhưng cũng nguy hiểm nhất của Prolog. Về mặt vận hành (operational semantics), khi thực thi đi qua `!` trong một mệnh đề của vị từ `p/N`, máy ảo **đóng băng mọi lựa chọn** đã phát sinh kể từ khi bước vào lời gọi `p/N` đó:
1. Hủy bỏ toàn bộ Choice Point được tạo bởi các mục tiêu đứng **bên trái** `!` trong cùng mệnh đề.
2. Hủy bỏ các mệnh đề thay thế đứng **bên dưới** mệnh đề hiện tại trong định nghĩa `p/N`.

Giới kỹ sư Prolog phân loại nghiêm ngặt thành hai loại Cut:
- **Green Cut (Cut xanh)**: chỉ xóa các nhánh chắc chắn thất bại nhằm tiết kiệm bộ nhớ Choice Point và kích hoạt Last Call Optimization mà **không thay đổi tập nghiệm khai báo** của vị từ.
- **Red Cut (Cut đỏ)**: làm thay đổi nghĩa logic của chương trình bằng cách dựa vào hiệu ứng chặn quay lui để lược bỏ điều kiện phủ định ở các mệnh đề phía dưới. Red Cut phá vỡ tính đối xứng đa chiều của vị từ — truy vấn ở chế độ kiểm chứng (`max(3, 5, 3)`) cho kết quả **sai logic** hoàn toàn nếu viết cẩu thả!

```prolog
% === Bẫy Red Cut chết người vs Chuẩn mực Green Cut / if-then-else ===

% SAI NGHIÊM TRỌNG (Red Cut cổ điển):
max_broken(X, Y, X) :- X >= Y, !.
max_broken(_, Y, Y).
% Kiểm tra: ?- max_broken(10, 2, 2). -> TRUE!!
% Lý do: đầu mệnh đề 1 không khớp (X=10 không hợp nhất được với tham số thứ 3 là 2),
% nên Cut KHÔNG bao giờ chạy -> Prolog rơi xuống mệnh đề 2 và trả về TRUE cho max(10,2)=2!

% ĐÚNG (Tách phép hợp nhất kết quả ra SAU Cut — Steady-state Green Cut):
max_safe(X, Y, Max) :-
    X >= Y, !,
    Max = X.
max_safe(X, Y, Max) :-
    X < Y,
    Max = Y.

% CHUẨN HIỆN ĐẠI (Thuần khai báo, đa chiều, không cần Cut bằng CLP(FD)):
:- use_module(library(clpfd)).
max_pure(X, Y, Max) :-
    Max #= max(X, Y).
% ?- max_pure(10, 2, 2). -> false.
% ?- max_pure(X, 2, 10). -> X = 10. (Giải ngược được cả đầu vào!)
```

Từ Cut và vị từ luôn thất bại `fail/0`, Prolog xây dựng phép **Phủ định như Thất bại (Negation-as-Failure — NAF)** ký hiệu `\+ Goal`:

```prolog
not_goal(Goal) :- call(Goal), !, fail.
not_goal(_).
```

NAF vận hành dưới **Giả định Thế giới Đóng (Closed World Assumption — CWA)**: mọi điều không chứng minh được là đúng thì coi như sai. NAF mang theo một rủi ro kinh điển gọi là **Floundering** khi áp dụng lên mục tiêu chứa biến tự do: `\+ member(X, [1, 2])` không hề sinh ra mọi giá trị `X` khác 1 và 2, mà trước tiên chứng minh `member(X, [1, 2])` thành công (với `X = 1`), sau đó cắt và trả về `false`! Vì vậy, trong Prolog chuẩn, `\+ Goal` chỉ an toàn ngữ nghĩa khi `Goal` đã định trị hoàn toàn (ground), hoặc phải thay bằng bất đẳng thức hoãn thực thi `dif/2` (constraint coroutining) vốn duy trì tính đúng đắn bất kể thứ tự gán biến.

---

## 3. Difference Lists & Definite Clause Grammars (DCG)

Một idiom độc bản chỉ tỏa sáng nhờ biến logic đơn gán của Prolog là **Danh sách Hiệu (Difference List)**. Thay vì biểu diễn danh sách `[1, 2, 3]` kết thúc bởi `[]`, ta biểu diễn nó bằng cặp hạng tử `L - Tail` sao cho `L = [1, 2, 3 | Tail]`, trong đó `Tail` là một **biến tự do đóng vai trò con trỏ cuối danh sách**. Nhờ lỗ hổng biến tự do ở cuối, phép nối hai danh sách hiệu `A - B` và `B - C` trở thành `A - C` chỉ bằng **một phép hợp nhất $O(1)$ duy nhất**, không sao chép bất kỳ cons-cell nào!

Cơ chế **Definite Clause Grammars (DCG)** — sử dụng mũi tên `-->` — chính là đường cú pháp hạng nhất do trình biên dịch tự động dịch sang cặp tham số difference list ẩn `(S0, S)` nối đuôi nhau. DCG biến Prolog thành một công cụ viết **Recursive Descent Parser, Lexer, Serializer hai chiều và State Threading (giống State Monad của Haskell)** mà không cần công cụ sinh parser ngoài như Yacc/ANTLR.

```prolog
% === DCG Thực chiến: Parser & Serializer Hai Chiều cho Biểu thức S-Expression ===
:- set_prolog_flag(double_quotes, chars).

% Mệnh đề DCG: tự động biên dịch thành sexpr(Ast, S0, S)
sexpr(atom(A))  --> ws, ident(Cs), { Cs \= [], atom_chars(A, Cs) }, ws.
sexpr(list(Es)) --> ws, "(", sexpr_list(Es), ")", ws.

sexpr_list([])     --> ws.
sexpr_list([E|Es]) --> sexpr(E), sexpr_list(Es).

ident([C|Cs]) --> [C], { char_type(C, alnum) ; C = '_' ; C = '-' }, ident(Cs).
ident([])     --> [].

ws --> [C], { char_type(C, space) }, !, ws.
ws --> [].

% Chạy xuôi (Parse):
% ?- phrase(sexpr(AST), "(add x (mul y z))").
% AST = list([atom(add), atom(x), list([atom(mul), atom(y), atom(z)])]).
%
% Chạy ngược (Generate / Unparse từ AST ra chuỗi):
% ?- phrase(sexpr(list([atom(ok), atom(a)])), Chars).
```

Bản chất biên dịch của quy tắc `sexpr(list(Es)) --> "(", sexpr_list(Es), ")".` là biến đổi cú pháp tại thời điểm nạp tệp thành:
```prolog
sexpr(list(Es), S0, S) :-
    S0 = ['(' | S1],
    sexpr_list(Es, S1, S2),
    S2 = [')' | S].
```
Khối `{ Goal }` nằm trong luật DCG thoát khỏi chuỗi difference list để thực thi một vị từ Prolog tùy ý (ví dụ kiểm tra kiểu ký tự hoặc tính toán số học). Trong các dự án lớn, kỹ sư thậm chí mở rộng ý tưởng DCG bằng **Extended DCG (EDCG)** hoặc cặp trạng thái `State0, State` (semicontext notation `Rule, [PushBack] --> Body`) để luồn nhiều luồng trạng thái (symbol table, lỗi, bộ đếm dòng) xuyên qua bộ biên dịch mà không cần biến toàn cục khả biến.

---

## 4. Datalog: Semi-naive Fixpoint, Stratified Negation & Phân tích Tĩnh Đồ thị

Trong khi Prolog đánh đổi bảo đảm dừng để đạt tính tổng quát Turing-complete, **Datalog** trở thành vũ khí hạt nhân của ngành phân tích chương trình tĩnh (Static Program Analysis), bảo mật ứng dụng và động cơ chính sách (Policy Engines) nhờ ba thuộc tính toán học chặt chẽ:

1. **Tính an toàn miền (Range Restriction / Safety)**: Mọi biến xuất hiện ở phần đầu luật (head) hoặc trong một vị từ phủ định (`!p(X)`) đều phải xuất hiện trong ít nhất một vị từ dương (positive body literal). Kết hợp với việc cấm hàm tạo đệ quy không chặn, tập tất cả các bộ dữ liệu khả dĩ (Herbrand Base) là **hữu hạn**, bảo đảm vòng lặp điểm bất động luôn hội tụ sau hữu hạn bước.
2. **Đánh giá Bán-ngây thơ (Semi-naive Fixpoint Evaluation)**: Thuật toán ngây thơ (naive evaluation) tính lại toàn bộ quan hệ ở mọi vòng lặp, dẫn đến công việc dư thừa cấp số nhân. Semi-naive chỉ duy trì tập sự kiện **mới phát sinh ở vòng trước** $\Delta R^{(k)} = R^{(k)} \setminus R^{(k-1)}$ và ở vòng $k+1$ chỉ thực hiện phép kết nối (join) giữa ít nhất một bảng $\Delta$ với các bảng đầy đủ đã biết. Với luật tuyến tính như `reach(X,Z) :- reach(X,Y), edge(Y,Z)`, mỗi cạnh mới chỉ được duyệt **đúng một lần** trong toàn bộ quá trình hội tụ.
3. **Phủ định Phân tầng (Stratified Negation)**: Nếu cho phép phủ định tự do bên trong chu trình đệ quy (ví dụ `p(X) :- node(X), !p(X)`), chương trình không còn tính đơn điệu theo định lý Knaster–Tarski và có thể không có điểm bất động duy nhất. Trình biên dịch Datalog xây dựng **Đồ thị Phụ thuộc Vị từ (Predicate Dependency Graph)**, gán nhãn âm cho cạnh đi qua phép phủ định `!`, và tách các vị từ thành các tầng $S_0 < S_1 < \dots < S_m$ (Connected Components theo thứ tự topo) sao cho không tồn tại chu trình nào chứa cạnh âm. Bộ máy đánh giá xong hoàn toàn tầng $S_i$ đến điểm bất động rồi mới dùng kết quả đóng băng đó để tính các phép phủ định ở tầng $S_{i+1}$.

:::concept Semi-naive Evaluation vs SLD Backtracking trên Phân tích Tĩnh (Points-to Analysis)
Hãy xem xét bài toán phân tích con trỏ **Andersen-style Points-to Analysis** trên mã nguồn hàng triệu dòng: ta có 4 quan hệ cơ sở trích xuất từ AST/IR (`alloc`, `assign`, `load`, `store`) và muốn suy diễn mọi cặp `(Var, HeapObj)` mà biến có thể trỏ tới.
- Với **Prolog SLD**: đồ thị gán con trỏ trong mã nguồn thực tế đầy rẫy chu trình (ví dụ danh sách liên kết, con trỏ hàm đệ quy). SLD sẽ hoặc lặp vô hạn, hoặc tốn chi phí khổng lồ để truyền danh sách `Visited` và lặp lại các truy vấn con giống hệt nhau.
- Với **Soufflé Datalog / CodeQL**: bài toán được viết gọn trong 6 dòng luật khai báo, biên dịch thẳng xuống vòng lặp lồng nhau C++ trên cấu trúc B-Tree/Brie song song đa luồng (OpenMP), chạy hội tụ trên hàng triệu dòng mã chỉ trong vài giây và bảo đảm toán học luôn dừng với kết quả đầy đủ 100%.
:::

```datalog
// === Soufflé Datalog: Andersen Points-to Analysis & Stratified Taint Detection ===
.decl alloc(var: symbol, obj: symbol)          // var = new obj()
.decl assign(dst: symbol, src: symbol)         // dst = src
.decl store(base: symbol, fld: symbol, src: symbol)  // base.fld = src
.decl load(dst: symbol, base: symbol, fld: symbol)   // dst = base.fld
.decl sanitized(var: symbol)                   // biến đã qua bộ lọc an toàn
.decl tainted_source(obj: symbol)              // nguồn dữ liệu bẩn (HTTP input)
.decl sql_sink(var: symbol)                    // điểm thực thi SQL nhạy cảm

.decl pts(var: symbol, obj: symbol)
.decl heap_pts(base_obj: symbol, fld: symbol, target_obj: symbol)

// Tầng 0 (Stratum 0): Hội tụ điểm bất động toàn bộ quan hệ trỏ (Semi-naive)
pts(V, O) :- alloc(V, O).
pts(Dst, O) :- assign(Dst, Src), pts(Src, O).
heap_pts(BaseO, F, TargetO) :-
    store(Base, F, Src), pts(Base, BaseO), pts(Src, TargetO).
pts(Dst, TargetO) :-
    load(Dst, Base, F), pts(Base, BaseO), heap_pts(BaseO, F, TargetO).

// Tầng 1 (Stratum 1): Phủ định phân tầng (!sanitized) chỉ chạy SAU KHI tầng 0 hội tụ
.decl sql_injection_vuln(var: symbol, obj: symbol)
.output sql_injection_vuln

sql_injection_vuln(V, O) :-
    sql_sink(V),
    pts(V, O),
    tainted_source(O),
    !sanitized(V).
```

Đây chính là kiến trúc lõi vận hành **GitHub CodeQL** (ngôn ngữ QL thực chất là lớp cú pháp hướng đối tượng biên dịch xuống Datalog tối ưu với thực thi bottom-up), **OPA (Open Policy Agent — Rego)** và **Oso (Polar)** cho kiểm soát truy cập dạng đồ thị (ReBAC — Relationship-Based Access Control), cũng như các hệ thống **Declarative Networking (Overlog/NDlog)** mô hình hóa giao thức định tuyến BGP/Chord chỉ trong vài chục dòng luật Datalog phân tán.
