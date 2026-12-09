# Chương 0: Cẩm nang Cú pháp Thực tế Prolog & Datalog — Từ Số 0 đến Tự viết Chương trình

Nếu bạn quen với Python, JavaScript, C hay Java — nơi bạn ra lệnh từng bước cho máy ("gán biến, lặp `for`, rồi `return`") — thì **Prolog** và **Datalog** giống **SQL kết hợp suy luận logic**. Thay vì mô tả *cách lặp*, bạn khai báo **sự kiện (facts)** và **luật suy diễn (rules)**, rồi đặt câu hỏi để máy tự tìm đáp án.

- **Prolog** (dùng chuẩn **ISO Prolog** với trình chạy **SWI-Prolog 9.x**, kèm ghi chú cho **Scryer Prolog**) là ngôn ngữ đa năng: làm I/O dòng lệnh, xử lý chuỗi, tìm đường, lập lịch, viết parser, xây hệ thống luật.
- **Datalog** (dùng **Soufflé Datalog 2.4+**) là nhánh tối giản có kiểu tĩnh, chuyên phân tích đồ thị lớn, kiểm tra bảo mật mã nguồn (CodeQL) và phân quyền (OPA). Ưu điểm lớn nhất của Datalog là gần như không bao giờ rơi vào vòng lặp vô hạn.

Chương 0 giúp bạn nắm ngay **cú pháp thực chiến để gõ và chạy chương trình lập tức**, trước khi bước vào lý thuyết và tối ưu nội tại ở Chương 1–6.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Khi chạy tương tác trong REPL (giao diện hỏi–đáp), Prolog không cần hàm `main`. Khi viết tệp chạy từ terminal, ta đặt luật `main` làm điểm vào:

```prolog
% Lưu tệp: hello.pl
% Dấu phần trăm (%) bắt đầu comment một dòng trong Prolog
:- use_module(library(readutil)).   % Nạp thư viện đọc cả dòng văn bản

/* Comment nhiều dòng
   nằm giữa gạch-sao và sao-gạch. */
main :-
    write('Nhap ten cua ban: '),    % In chữ không tự xuống dòng
    flush_output,                   % Đẩy ra màn hình ngay trước khi đợi nhập
    read_line_to_string(user_input, Name),
    format('Xin chao, ~w! Chao mung den voi Prolog.~n', [Name]).
```

Giải thích từng ký hiệu cơ bản:
- **`%` và `/* ... */`**: comment bị trình chạy bỏ qua. (Trong **Soufflé Datalog**, comment một dòng dùng `//` như C/JS, còn `/* ... */` giữ nguyên).
- **`:-`**: ở đầu dòng (`:- use_module(...)`) là chỉ thị nạp thư viện; sau tên luật (`main :- ...`) đọc là **"thực hiện bằng cách"** hoặc **"nếu"**.
- **`,` (dấu phẩy)** và **`.` (dấu chấm)**: `,` nối các bước thực hiện tuần tự (**VÀ**); `.` **BẮT BUỘC** kết thúc mọi sự kiện, luật và câu truy vấn.
- **`format('... ~w ... ~n', [Bien])`**: in định dạng (`~w` in giá trị bất kỳ, `~d` số nguyên, `~2f` số thực 2 chữ số lẻ, `~n` xuống dòng).
- **`read_line_to_string(user_input, Name)`**: đọc một dòng từ bàn phím (`user_input`). Trên **Scryer Prolog** hoặc ISO thuần, bạn dùng `read(Term)` (nhập xong gõ dấu `.`) hoặc `library(charsio)` (`get_line_to_chars/3`).

Lệnh chạy từ terminal cho cả Prolog và Soufflé Datalog:

```bash
# 1. Chạy file Prolog rồi thoát ngay (SWI-Prolog 9.x)
swipl -q -s hello.pl -g main -t halt

# 2. Mở giao diện hỏi-đáp tương tác (REPL)
swipl
# Tại dấu nhắc `?- `, nạp tệp và chạy thử:
# ?- [hello].
# ?- main.
# ?- halt.

# 3. Chạy file chuẩn ISO trên Scryer Prolog
scryer-prolog -g main -g halt hello_iso.pl

# 4. Chạy Soufflé Datalog (thông dịch trực tiếp hoặc biên dịch C++)
souffle access.dl
souffle -c -o access_bin access.dl && ./access_bin
```

> Trên Windows PowerShell, thay `&&` bằng `;` khi nối hai lệnh trên một dòng.

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Quy tắc sống còn khi gõ dòng code đầu tiên là **phân biệt chữ HOA và chữ thường**:
1. **Biến (Variables)** BẮT BUỘC bắt đầu bằng **chữ IN HOA** (`Name`, `Total`, `X1`) hoặc **gạch dưới** (`_Temp`). Riêng `_` đứng một mình là biến ẩn danh (bỏ qua giá trị).
2. **Hằng ký hiệu / Nguyên tử (Atoms)** bắt đầu bằng **chữ thường** (`alice`, `admin`, `ok`, `none`), hoặc bọc trong nháy đơn nếu có khoảng trắng/ký tự đặc biệt (`'Ha Noi'`, `'user-01'`).
3. **Đơn gán (Single-assignment)**: Trên một nhánh chạy, biến Prolog chỉ nhận giá trị **đúng một lần**. Nếu `X = 5` đã chạy, viết tiếp `X = 6` sẽ trả về **`false`** chứ không ghi đè! Muốn có giá trị mới, dùng biến mới như `X1 is X + 1`.

Các kiểu dữ liệu hay dùng nhất trong Prolog:
- **Số**: số nguyên `42`, `-10` và số thực `3.14`.
- **Boolean**: dùng mục tiêu `true` / `false` trong điều kiện, hoặc atom `true` / `false` khi lưu dữ liệu.
- **Chuỗi vs Atom**: Trong SWI-Prolog, nháy kép `"xin chao"` là **String** (xử lý văn bản), nháy đơn `'admin'` hay chữ thường `admin` là **Atom** (nhãn định danh, khóa từ điển). (Trên Scryer Prolog, `"abc"` là danh sách ký tự `[a, b, c]`).
- **Không có `null`**: Giá trị có thể vắng mặt biểu diễn an toàn bằng atom `none` hoặc cấu trúc bọc `some(Value)` (như `Option` trong Rust/Swift).
- **Hằng số**: Khai báo bằng sự kiện ở đầu tệp, ví dụ `tax_rate(0.1).`.

```prolog
% Lưu tệp: types_demo.pl | Chạy: swipl -q -s types_demo.pl -g demo_types -t halt
tax_rate(0.1).

demo_types :-
    Name = "An",                  % String (nháy kép trong SWI-Prolog)
    Role = admin,                 % Atom (chữ thường)
    Age = 28,                     % Integer
    Score = 9.5,                  % Float
    IsActive = true,              % Atom dùng làm cờ boolean
    MiddleName = none,            % Thay cho null khi vắng giá trị
    NickName = some("AnPro"),     % Kiểu Option tự định nghĩa

    tax_rate(Rate),               % Đọc hằng số -> Rate = 0.1
    Price = 200,
    Total is Price * (1 + Rate),  % PHẢI dùng `is` để tính số học

    number_string(Age, AgeStr),   % Số -> String: "28"
    number_string(Parsed, "125"), % String -> Số: 125
    atom_string(Role, RoleStr),   % Atom -> String: "admin"
    Rounded is round(Total),      % Float -> Integer: 220

    format('Ten=~w, Diem=~1f, Role=~w, AgeStr=~w, Parsed=~d, Rounded=~d, Nick=~w, Mid=~w, Active=~w~n',
           [Name, Score, RoleStr, AgeStr, Parsed, Rounded, NickName, MiddleName, IsActive]).
```

**Sang Soufflé Datalog**: Mỗi cột bảng bắt buộc có **kiểu tĩnh** trong `.decl`: `symbol` (chuỗi/nhãn), `number` (số nguyên có dấu), `unsigned` (không dấu), `float` (số thực). Ép kiểu dùng `to_number("42")`, `to_string(42)`, `to_float(5)`.

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

### Bốn nhóm toán tử dễ nhầm nhất trong Prolog
1. **Khớp mẫu (`=`, `\=`)**: `A = 10` gán hoặc so khớp cấu trúc. Lưu ý `X = 2 + 3` chỉ lưu biểu thức `2 + 3`, **không tính ra 5**!
2. **Tính số học (`is`)**: `X is 2 + 3 * 4` mới thực sự tính toán (hỗ trợ `+`, `-`, `*`, `/`, `//` chia nguyên, `mod`, `**` lũy thừa).
3. **So sánh số (`=:=`, `=\=`, `<`, `>`, `=<`, `>=`)**: Dấu nhỏ hơn hoặc bằng viết là **`=<`** (không phải `<=` như C/Python/Datalog!). `=:=` so sánh bằng về giá trị số, `=\=` là khác nhau.
4. **Logic**: `,` là **VÀ**, `;` là **HOẶC**, và **`\+ MụcTiêu`** là **PHỦ ĐỊNH (NOT)**.

### Chọn cách rẽ nhánh & lặp phù hợp
- **Kiểu `switch / match`**: Viết nhiều mệnh đề cùng tên theo thứ tự điều kiện, thêm **`!` (Cut)** để chốt nhánh đã chọn.
- **Kiểu `if / else` nội dòng**: Bọc trong ngoặc tròn `( Dieu_kien -> Dung ; Sai )`.
- **Thay thế vòng lặp `for / while`**:
  - Lặp qua dải số `1..N` để in hoặc kiểm tra (không gộp giá trị): dùng `between(Low, High, I)` bên trong `forall(Dieu_kien, Hanh_dong)`.
  - Tính tổng, đếm, tích lũy trạng thái qua danh sách: dùng **đệ quy với biến tích lũy `Acc`** (`Acc1 is Acc + H`). Dừng sớm (`break`) đặt ở mệnh đề cơ sở; bỏ qua phần tử (`continue`) bằng cách giữ `Acc1 = Acc` và gọi tiếp cho phần đuôi.

```prolog
% Lưu tệp: control_demo.pl | Chạy: swipl -q -s control_demo.pl -g demo_control -t halt
classify_temp(T, Label) :- T < 0, !, Label = freezing.
classify_temp(T, Label) :- T =< 15, !, Label = cold.   % Chú ý =<, KHÔNG phải <=
classify_temp(T, Label) :- T =< 30, !, Label = warm.
classify_temp(_, hot).

discount_rate(Total, Rate) :-
    (   Total >= 500 -> Rate = 0.15
    ;   Total >= 200 -> Rate = 0.05
    ;   Rate = 0.0
    ).

sum_positives(List, Sum) :-
    sum_positives_acc(List, 0, Sum).

sum_positives_acc([], Acc, Acc).
sum_positives_acc([H|T], Acc, Sum) :-
    (   H > 0 -> Acc1 is Acc + H
    ;   Acc1 = Acc                % Bỏ qua số <= 0 (giống `continue`)
    ),
    sum_positives_acc(T, Acc1, Sum).

demo_control :-
    classify_temp(12, Label),
    discount_rate(300, Rate),
    sum_positives([10, -4, 25, 0, 5], Total),
    format('Nhiet do: ~w | Giam gia: ~2f | Tong duong: ~d~n', [Label, Rate, Total]),
    forall(between(1, 3, I), format('  Buoc lap thu ~d~n', [I])).
```

Trong **Soufflé Datalog**, bạn không viết vòng lặp thủ công: động cơ tự lặp luật đệ quy cho đến khi không sinh thêm dữ liệu mới nào nữa:

```datalog
// Lưu tệp: access.dl | Chạy: souffle access.dl
.decl role_inherits(child: symbol, parent: symbol)
.decl user_role(user: symbol, role: symbol)
.decl blocked(user: symbol)

role_inherits("tech_lead", "engineer").
role_inherits("engineer", "viewer").
user_role("alice", "tech_lead").
user_role("eve", "engineer").
blocked("eve").

.decl has_role(user: symbol, role: symbol)
.output has_role(IO=stdout)     // Xuất thẳng kết quả ra terminal

// Dấu `!` trong Soufflé là PHỦ ĐỊNH (NOT), khác với Cut trong Prolog!
has_role(User, Role) :- user_role(User, Role), !blocked(User).
has_role(User, Parent) :- has_role(User, Child), role_inherits(Child, Parent).
```

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Prolog không có từ khóa `def` hay `return`. Đơn vị tái sử dụng là **vị từ (predicate)** phân biệt bằng **`Ten/SoThamSo`** (`format_price/2` và `format_price/3` là hai vị từ độc lập).

- **Tham số vào & ra**: Đầu ra đặt thêm vào danh sách tham số (quy ước ghi `+Vao`, `-Ra`, `?CaHai`), nhờ đó một vị từ trả về nhiều giá trị cùng lúc cực kỳ gọn.
- **Giá trị mặc định**: Viết một luật ít tham số tự điền giá trị mặc định rồi gọi sang luật đầy đủ tham số.
- **Vị từ bậc cao & Lambda**: Dùng `library(apply)` (`maplist`, `include`, `foldl`) và `library(yall)` (`[Args]>>Goal`). Nếu lambda cần dùng biến bên ngoài (closure), khai báo biến đó trong `{Var}/[Args]>>Goal`.
- **Soufflé Datalog**: Các luật tương đương bảng `VIEW` của SQL; khi cần logic tái sử dụng theo tham số hoặc hàm C++ ngoài, dùng `.comp` và `.functor`.

```prolog
% Lưu tệp: pred_demo.pl | Chạy: swipl -q -s pred_demo.pl -g demo_predicates -t halt
:- use_module(library(lists)).
:- use_module(library(apply)).
:- use_module(library(yall)).

% Giá trị mặc định qua hai arity: format_price/2 gọi format_price/3
format_price(Amount, Text) :-
    format_price(Amount, 'VND', Text).

format_price(Amount, Currency, Text) :-
    format(string(Text), '~d ~w', [Amount, Currency]).

% Trả về 3 giá trị cùng lúc: -Count, -Sum, -Avg
list_stats(List, Count, Sum, Avg) :-
    length(List, Count),
    sum_list(List, Sum),
    (   Count > 0 -> Avg is Sum / Count
    ;   Avg = 0.0
    ).

demo_predicates :-
    format_price(50000, P1),
    format_price(25, 'USD', P2),
    list_stats([10, 20, 30, 40], N, S, Avg),

    Tax = 0.1,
    Prices = [100, 250, 80, 400],
    maplist({Tax}/[P, Final]>>(Final is round(P * (1 + Tax))), Prices, AfterTax),
    include([X]>>(X >= 200), AfterTax, HighPrices),

    format('P1=~w | P2=~w | Count=~d Sum=~d Avg=~1f~n', [P1, P2, N, S, Avg]),
    format('Sau thue=~w | Gia cao=~w~n', [AfterTax, HighPrices]).
```

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Dữ liệu trong Prolog là **bất biến (immutable)**: mọi thao tác cập nhật đều trả về một bản sao mới ở biến mới mà không phá bản cũ.

1. **List (thay Array/Vector)**: Khai báo `[a, b, c]`, rỗng là `[]`. Tách đầu–đuôi bằng `[Dau | Duoi]`, thêm đầu bằng `[Moi | Cu]`. Đọc theo chỉ số 0-based: `nth0(Idx, List, Elem)`. Tìm: `member/2`. Cập nhật: `select(Cu, List, Moi, ListMoi)`. Xóa: `select(Xoa, List, ListMoi)`.
2. **Record, Pair & Dict (Map/Object)**: Record dùng `user("An", dev, 3)`; Pair dùng `key-val`. Trên SWI-Prolog, **Dict** viết `user{name: "Minh", role: intern}`: đọc `D.name`, cập nhật `D.put(_{role: dev})`, xóa `del_dict(Key, D, Old, D2)`. (Trên Scryer/ISO thuần, dùng list cặp `[k-v]` hoặc `library(assoc)`).
3. **Set**: `sort(Raw, UniqueSorted)` tự động sắp xếp và **khử trùng lặp**; giao/hợp/hiệu dùng `library(ordsets)` (`ord_intersection/3`, `ord_union/3`). Trong Datalog, mọi quan hệ mặc định là một **Set**.
4. **Chuỗi phổ biến**: `split_string(Str, Sep, Pad, Parts)` vừa tách chuỗi vừa trim hai đầu; `atomics_to_string(Parts, Sep, Out)` để join; `sub_string(Str, Pos, Len, After, Sub)` để tìm chuỗi con; `string_upper/2`, `string_lower/2`, `format(string(Out), ...)`.

```prolog
% Lưu tệp: data_demo.pl | Chạy: swipl -q -s data_demo.pl -g demo_data_and_strings -t halt
:- use_module(library(lists)).
:- use_module(library(ordsets)).

demo_data_and_strings :-
    % 1. List CRUD
    Tasks0 = [init, build, test],
    nth0(1, Tasks0, Second),                    % Đọc index 1 -> build
    Tasks1 = [lint | Tasks0],                   % Thêm đầu -> [lint, init, build, test]
    select(build, Tasks1, compile, Tasks2),     % Cập nhật -> [lint, init, compile, test]
    select(init, Tasks2, Tasks3),               % Xóa -> [lint, compile, test]

    % 2. Dict (Map/Object) CRUD trong SWI-Prolog
    User0 = user{name: "Minh", role: intern, score: 70},
    Name = User0.name,                          % Đọc khóa name
    User1 = User0.put(_{role: dev, score: 90}), % Tạo bản sao cập nhật
    del_dict(score, User1, OldScore, User2),    % Xóa khóa score

    % 3. Set: sort/2 khử trùng + ord_intersection/3 lấy giao
    sort([go, rust, go, prolog], SetA),         % [go, prolog, rust]
    sort([prolog, datalog], SetB),              % [datalog, prolog]
    ord_intersection(SetA, SetB, Common),       % [prolog]

    % 4. Chuỗi: Split + Trim, Join, Hoa/Thường, Tìm chuỗi con
    Raw = "  prolog, datalog, logic  ",
    split_string(Raw, ",", " \t\n", Parts),     % ["prolog", "datalog", "logic"]
    atomics_to_string(Parts, " | ", Joined),    % "prolog | datalog | logic"
    string_upper(Joined, Upper),
    (   sub_string(Joined, Pos, _, _, "datalog") -> FoundPos = Pos
    ;   FoundPos = -1
    ),

    format('2nd=~w | Tasks=~w~n', [Second, Tasks3]),
    format('User=~w (old score=~d) | User2=~w~n', [Name, OldScore, User2]),
    format('Common=~w | Joined=~w | Upper=~w | Pos=~d~n', [Common, Joined, Upper, FoundPos]).
```

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

Để tổ chức dự án nhiều tệp, khai báo module ở đầu tệp `:- module(ten_module, [ten_luat/arity]).` và nhập vào tệp khác bằng `:- use_module(ten_module).` (Soufflé Datalog dùng `.include "file.dl"`).

Về xử lý lỗi, dùng **`false`** cho tình huống không tìm thấy bình thường, và dùng **`throw/1` + `catch/3`** (giống `try/catch`) cho dữ liệu sai định dạng hoặc lỗi I/O. Khi cần mở và đảm bảo đóng tệp/luồng kể cả lúc có lỗi, dùng `setup_call_cleanup(Mo, XuLy, Dong)`.

Chương trình tổng hợp tự chạy dưới đây kết hợp module, xử lý chuỗi, danh sách, đệ quy tính tổng, `maplist`, `catch/throw` và xuất báo cáo đơn hàng hoàn chỉnh:

```prolog
% Lưu tệp: order_report.pl | Chạy: swipl -q -s order_report.pl -g main -t halt
:- module(order_report, [main/0]).
:- use_module(library(lists)).
:- use_module(library(apply)).

parse_order(Line, order(User, Item, Price)) :-
    (   split_string(Line, ":", " ", [User, Item, PriceStr]),
        catch(number_string(Price, PriceStr), _, fail),
        Price > 0
    ->  true
    ;   throw(error(invalid_order(Line), context(parse_order/2, 'Invalid order')))
    ).

safe_parse(Line, Result) :-
    catch((parse_order(Line, Order), Result = ok(Order)),
          error(Reason, _), Result = err(Reason)).

split_results([], [], []).
split_results([ok(O)|T], [O|Os], Es) :- split_results(T, Os, Es).
split_results([err(E)|T], Os, [E|Es]) :- split_results(T, Os, Es).

sum_orders([], Acc, Acc).
sum_orders([order(_, _, Price)|Rest], Acc, Total) :-
    Acc1 is Acc + Price,
    sum_orders(Rest, Acc1, Total).

main :-
    Raw = ["alice:ban_phim:120", "bob:chuot:25", "sai_cu_phap", "carol:man_hinh:350", "dave:cap:-10"],
    maplist(safe_parse, Raw, Results),
    split_results(Results, ValidOrders, Errors),
    sum_orders(ValidOrders, 0, GrandTotal),
    length(ValidOrders, ValidCount),
    format('=== BAO CAO DON HANG ===~n', []),
    forall(member(order(U, I, P), ValidOrders),
           format('  - Khach: ~w | Mon: ~w | Gia: ~w USD~n', [U, I, P])),
    format('Hop le: ~d don | Tong tien: ~w USD~n', [ValidCount, GrandTotal]),
    forall(member(E, Errors), format('[CANH BAO] Bo qua: ~w~n', [E])).
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Quên dấu chấm `.` cuối câu**: Nếu REPL nhảy sang dấu nhắc `|    ` và đứng chờ, hãy gõ `.` rồi Enter.
2. **Nhầm chữ HOA / chữ thường**: `user(Alice)` khác `User(alice)` — chữ HOA luôn là biến, chữ thường là atom hoặc tên vị từ.
3. **Dùng `=` thay `is` khi tính số**: `X = 10 + 5` chỉ lưu biểu thức; luôn viết `X is 10 + 5`.
4. **Viết `<=` trong Prolog**: Prolog dùng **`=<`**, còn Soufflé Datalog mới dùng `<=`.
5. **Cảnh báo `Singleton variables`**: Biến viết hoa chỉ xuất hiện 1 lần (thường do gõ sai tên); nếu cố ý bỏ qua giá trị, hãy thay bằng `_`.
6. **Nhầm dấu `!` giữa Prolog và Datalog**: Trong Prolog `!` là **Cut** (phủ định viết `\+`); trong Soufflé Datalog `!` chính là **NOT**.
:::

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
- **Chương 1 (`01-core-syntax.md`)**: Phân biệt sâu 4 phép so sánh (`=`, `==`, `=:=`, `is`), mệnh đề Horn và cơ chế Top-Down (Prolog) vs Bottom-Up (Datalog).
- **Chương 2 (`02-idioms-and-signature-features.md`)**: Hợp nhất & Occur Check, Green/Red Cut, văn phạm DCG, ràng buộc CLP(FD) và Semi-naive Fixpoint.
- **Chương 3 (`03-errors-modules-and-toolchain-2026.md`)**: Kiểm tra kiểu đầu vào `must_be/2`, `setup_call_cleanup/3`, unit test `plunit`, Logtalk và CI/CD 2026.
- **Chương 4–6**: Nội tại máy ảo **WAM** vs **Soufflé**, đa luồng, giao tiếp C/C++ FFI và các đánh đổi hiệu năng thực tế.
:::

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Bảng dưới đây đối chiếu nhanh cú pháp **Prolog (SWI-Prolog 9.x / ISO)** và **Soufflé Datalog (2.4+)** cho 14 tác vụ lập trình logic và truy vấn hàng ngày:

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Chạy file, REPL & biên dịch | `Prolog:` `swipl -q -s app.pl -g main -t halt` / `swipl` · `Datalog:` `souffle app.dl` / `souffle -c -o bin app.dl` | `swipl` chạy trực tiếp hoặc mở REPL `?- `; `souffle -c` biên dịch luật Datalog ra nhị phân C++ |
| Chú thích mã nguồn (Comment) | `Prolog:` `% 1 dòng` / `/* nhiều dòng */` · `Datalog:` `// 1 dòng` / `/* nhiều dòng */` | Prolog dùng `%` ở đầu comment 1 dòng; Soufflé Datalog dùng `//`; cả hai đều hỗ trợ `/* ... */` |
| Khai báo module & nạp thư viện | `Prolog:` `:- module(m, [p/1]).` / `:- use_module(library(lists)).` · `Datalog:` `.include "rules.dl"` | Prolog xuất khẩu vị từ theo `Ten/Arity` (`p/1`); Soufflé nạp tệp ngoài qua `.include` hoặc dùng `.comp` |
| Biến, Atom & Đơn gán (Unification) | `Prolog:` `X = 10, User = alice, _ = skip` · `Datalog:` `path(X, Y) :- edge(X, Y).` | Chữ **HOA** hoặc `_` là **biến**; chữ **thường** là **atom/hằng**. Biến Prolog chỉ gán 1 lần mỗi nhánh |
| Khai báo hằng số / Bảng dữ liệu | `Prolog:` `tax_rate(0.1).` · `Datalog:` `.decl cfg(k: symbol, v: float)` / `.input cfg` | Prolog lưu hằng bằng fact; Soufflé Datalog bắt buộc khai báo lược đồ `.decl` tĩnh trước khi dùng |
| Kiểu cơ bản & ép kiểu tường minh | `Prolog:` `number_string(N, S)`, `atom_string(A, S)` · `Datalog:` `symbol`, `number`, `unsigned`, `float`, `to_number("42")` | SWI-Prolog phân biệt `"..."` (String) và `'...'` (Atom); Datalog kiểm tra kiểu tĩnh nghiêm ngặt |
| Tính số học & so sánh giá trị | `Prolog:` `Sum is A + B * 2`, `A =:= B`, `A =\= B`, `A =< B` · `Datalog:` `Sum = A + B * 2, A <= B, A != B` | Prolog bắt buộc dùng `is` để tính toán (không dùng `=`) và viết nhỏ hơn bằng là **`=<`** (không phải `<=`) |
| Nhập / Xuất (`I/O`) & định dạng | `Prolog:` `read_line_to_string(user_input, S)` / `format('~w: ~d~n', [S, N])` · `Datalog:` `.output res(IO=stdout)` | `format` dùng `~w` (giá trị), `~d` (nguyên), `~2f` (thực), `~n` (xuống dòng); Datalog xuất cả quan hệ |
| Rẽ nhánh `if / else` nội dòng | `Prolog:` `( X > 0 -> R = ok ; R = err )` · `Datalog:` `r(X, "ok") :- X > 0. r(X, "err") :- X <= 0.` | Trong Prolog luôn bọc ngoặc `( ... )`; `->` là "thì", `;` là "ngược lại" (HOẶC) |
| Nhiều nhánh, Cut (`!`) & Phủ định | `Prolog:` `f(X, a) :- X < 0, !.` / `\+ member(X, L)` · `Datalog:` `ok(U) :- user(U), !blocked(U).` | **Chú ý:** trong Prolog `!` là **Cut** (chốt nhánh) và `\+` là **NOT**; trong Soufflé Datalog `!` chính là **NOT** |
| Lặp dải số & gom nghiệm | `Prolog:` `forall(between(1, 5, I), writeln(I))` / `findall(X, p(X), Xs)` | `forall` duyệt mọi nghiệm để in/kiểm tra (không cần `i++`); `findall` gom tất cả nghiệm vào List `Xs` |
| Đệ quy tích lũy & Fixpoint | `Prolog:` `sum([], A, A). sum([H\|T], A, S) :- A1 is A+H, sum(T, A1, S).` · `Datalog:` `p(X, Z) :- p(X, Y), e(Y, Z).` | Prolog dùng biến tích lũy `Acc` (dừng sớm ở mệnh đề cơ sở); Datalog tự lặp tới điểm cố định an toàn |
| Định nghĩa Sự kiện & Luật (Predicate) | `Prolog:` `edge(a, b).` / `path(X, Y) :- edge(X, Y).` · `Datalog:` `path(X, Y) :- edge(X, Y).` | Mọi câu kết thúc bằng `.`; `:-` đọc là "nếu", `,` là **VÀ**; trả nhiều đầu ra qua tham số `-Out` |
| Tham số mặc định theo arity | `Prolog:` `greet(N) :- greet(N, 'Chao'). greet(N, P) :- ...` | Vị từ phân biệt theo `Ten/SoThamSo` (`greet/1` ≠ `greet/2`), nên viết luật ít tham số gọi sang bản đầy đủ |
| Hàm ẩn danh (`Lambda`) & Higher-order | `Prolog:` `maplist({K}/[X, Y]>>(Y is X + K), Xs, Ys)` / `include([X]>>(X > 0), Xs, Pos)` | Dùng `library(apply)` + `library(yall)` (SWI-Prolog); `{K}/` bắt biến ngoài kiểu Closure |
| Cấu trúc dữ liệu & Kiểu tùy chỉnh | `Prolog:` `user("An", dev, 3)` / `some(V)` / `none` · `Datalog:` `.type User <: symbol` / `.decl e(a: Node, b: Node)` | Prolog dùng compound term (functor) hoặc `some(V)`/`none` thay `null`; Soufflé tạo kiểu con bằng `.type` |
| Danh sách (`List`) & tách đầu–đuôi | `Prolog:` `[H\|T] = [1, 2, 3]`, `nth0(0, L, E)`, `select(Old, L, New, L2)` | Dữ liệu bất biến; `[H\|T]` tách/thêm phần tử đầu trong `O(1)`; `member(X, L)` kiểm tra tồn tại |
| `Dict` (Map) & `Set` | `Prolog:` `D = u{a: 1}, V = D.a, D2 = D.put(b, 2)`, `sort(Raw, Set)` · `Datalog:` mọi quan hệ là Set | `u{...}` là Dict của SWI-Prolog (ISO/Scryer dùng `library(assoc)`); `sort/2` tự sắp xếp và khử trùng |
| Xử lý chuỗi (`SWI-Prolog`) | `Prolog:` `split_string(S, ",", " ", L)` / `atomics_to_string(L, " \| ", R)` | `split_string` vừa tách vừa cắt khoảng trắng hai đầu; `atomics_to_string` nối List thành chuỗi |
| Xử lý lỗi & dọn tài nguyên | `Prolog:` `catch(Goal, error(E, _), Handle)` / `throw(error(bad, _))` / `setup_call_cleanup(O, G, C)` | Phân biệt `false` (không khớp logic) với `throw/catch` (ngoại lệ định dạng/`I/O`); `setup_call_cleanup` luôn đóng file |
