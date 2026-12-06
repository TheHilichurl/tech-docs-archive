# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Trong lịch sử phát triển hơn năm thập kỷ, điểm khiến kỹ sư phần mềm hệ thống e ngại nhất khi đưa Prolog vào môi trường production không nằm ở thuật toán suy diễn mà ở sự phân mảnh hệ sinh thái: mỗi trình biên dịch (SWI-Prolog, SICStus, GNU Prolog, YAP, XSB, Scryer Prolog) từng sở hữu cơ chế module, gói thư viện và báo lỗi hơi khác nhau. Ngược lại, các hệ thống Datalog hiện đại (Soufflé, CodeQL CLI, OPA) lại sinh ra ngay trong kỷ nguyên CI/CD nên sở hữu quy trình biên dịch, kiểm thử và đóng gói tách bạch rõ ràng. Chương này phân tích ranh giới giữa **thất bại logic (failure)** và **ngoại lệ runtime (exceptions)**, cơ chế cô lập không gian tên trong hệ thống module ISO/Logtalk, và bức tranh build–lint–test chuẩn mực năm 2026.

---

## 1. Thất bại Logic (Failure) vs Ngoại lệ ISO (`catch/3` & `throw/1`)

Một nguyên tắc thiết kế cốt lõi của lập trình logic là tách bạch rạch ròi hai khái niệm mà các ngôn ngữ mệnh lệnh thường trộn lẫn:

- **Thất bại (Failure — `false`)**: là một kết quả **hoàn toàn bình thường về mặt ngữ nghĩa**, biểu thị rằng không tồn tại phép chứng minh hoặc phép gán nào thỏa mãn vị từ với đầu vào hiện tại (ví dụ phần tử không nằm trong danh sách, đỉnh B không đi tới được từ đỉnh A). Thất bại kích hoạt **quay lui (backtracking)** để thử Choice Point tiếp theo và **tự động hoàn tác toàn bộ biến logic đã gán**.
- **Ngoại lệ (Exception — `throw/1`)**: biểu thị một điều kiện **bất thường phá vỡ hợp đồng tính toán** không nên giải quyết bằng quay lui — ví dụ biến chưa được định trị khi tính số học (`instantiation_error`), sai kiểu tham số (`type_error`), chia cho 0 (`evaluation_error(zero_divisor)`), tràn ngăn xếp (`resource_error(stack)`), hay lỗi I/O tập tin/mạng (`existence_error`, `permission_error`).

Chuẩn ISO Prolog định nghĩa cấu trúc ngoại lệ chính tắc dạng `error(FormalError, ImplementationContext)` cùng bộ đôi `throw(Ball)` và `catch(Goal, Catcher, Recovery)`. Khi `throw(Ball)` được thực thi:
1. Runtime **sao chép** hạng tử `Ball` ra khỏi vùng ngăn xếp sắp bị thu hồi (vì mọi biến trên Heap/Stack thuộc khung bên trong `Goal` sẽ bị hủy khi unwind).
2. Ngăn xếp thực thi và mọi Choice Point bên trong `Goal` bị tháo dỡ (unwind) ngay lập tức cho đến khung `catch/3` gần nhất mà `Catcher` hợp nhất được với bản sao của `Ball`.
3. Toàn bộ biến logic gán bên trong `Goal` bị hoàn tác qua Trail Stack, sau đó `Recovery` được thực thi như một mục tiêu bình thường.

Để quản lý tài nguyên ngoài (file descriptor, socket, mutex, khóa C FFI) an toàn trước cả **ba kịch bản thoát** — thành công tất định, thất bại qua quay lui, và ném ngoại lệ — SWI-Prolog và Scryer Prolog cung cấp vị từ chuẩn `setup_call_cleanup/3` (tương đương `try/finally` kết hợp RAII nhưng nhận thức được tính không tất định của Prolog: `Cleanup` chỉ chạy khi `Goal` đã kết thúc hoàn toàn mọi Choice Point hoặc bị cắt/ném lỗi!).

```prolog
% === Xử lý lỗi chuẩn ISO, Kiểm tra kiểu tiền điều kiện & RAII không tất định ===
:- use_module(library(error)). % must_be/2 trong SWI-Prolog / Scryer

read_config_term(FilePath, ConfigTerm) :-
    % Kiểm tra kiểu rõ ràng thay vì để thất bại im lặng (silent failure)
    must_be(atom, FilePath),
    setup_call_cleanup(
        open(FilePath, read, Stream, [encoding(utf8)]),
        read_and_validate(Stream, ConfigTerm),
        close(Stream)
    ).

read_and_validate(Stream, Term) :-
    read_term(Stream, Term, [syntax_errors(error)]),
    (   Term == end_of_file
    ->  throw(error(domain_error(non_empty_config, Stream), context(read_config_term/2, 'Empty file')))
    ;   true
    ).

safe_load_config(FilePath, Result) :-
    catch(
        ( read_config_term(FilePath, Term), Result = ok(Term) ),
        error(Formal, _Context),
        Result = err(Formal)
    ).
```

Một quy tắc vàng của kỹ thuật phần mềm trong Prolog (được hệ thống hóa mạnh mẽ bởi Ulrich Neumerkel và cộng đồng Scryer Prolog): **một vị từ không bao giờ được thất bại im lặng do lỗi kiểu đầu vào (silent failure on ill-typed input)**. Nếu `len(42, N)` trả về `false` thay vì ném `type_error(list, 42)`, lỗi lập trình sẽ biến thành nhánh quay lui ẩn và làm sai lệch kết quả ở cách xa vị trí phát sinh lỗi hàng trăm bước suy diễn. Thư viện `library(error)` với `must_be/2` hay `can_be/2` giúp ngăn chặn triệt để bẫy này.

---

## 2. Hệ thống Module: ISO Predicate-based vs Atom-based & Logtalk

Hệ thống module trong Prolog nổi tiếng là vùng đất phức tạp do tính chất **meta-call**: khi module `A` truyền tên một vị từ `my_filter` vào vị từ bậc cao `maplist/3` định nghĩa trong module `apply`, làm thế nào `apply` biết phải tìm `my_filter/2` trong không gian tên của `A` chứ không phải trong `apply`?

ISO Prolog (SWI-Prolog, SICStus, YAP, Scryer) giải quyết vấn đề này bằng **hệ thống module dựa trên vị từ (predicate-based module system)** kết hợp khai báo `:- meta_predicate`:
- Mỗi tệp nguồn bắt đầu bằng chỉ thị `:- module(ModuleName, ExportList).`, công khai chính xác các vị từ theo `Name/Arity` (và toán tử `op/3`). Mọi vị từ khác mặc định là private (dù trong SWI-Prolog vẫn có thể xuyên thủng bằng cú pháp `Module:PrivatePred` cho mục đích debug, trừ khi áp dụng chính sách nghiêm ngặt hơn).
- Chỉ thị `:- meta_predicate my_map(2, ?, ?).` thông báo cho trình biên dịch rằng tham số thứ nhất sẽ nhận thêm 2 đối số khi gọi qua `call/3`, và trình biên dịch sẽ tự động bọc tham số đó thành `CallerModule:Goal` tại điểm gọi (compile-time module qualification).
- Ngược lại, **atom** (như `foo`) vẫn mang tính **toàn cục xuyên suốt tiến trình**, nghĩa là mọi module chia sẻ cùng một bảng nguyên tử. Chỉ vị từ mới gắn với không gian tên module.

Khi hệ thống logic phát triển lên hàng chục nghìn dòng mã và cần đa hình, giao thức (protocols/interfaces), đóng gói thực sự (encapsulation không thể xuyên thủng tùy tiện) hoặc chạy di động trên nhiều backend Prolog cùng lúc, chuẩn công nghiệp năm 2026 là sử dụng **Logtalk** — một lớp ngôn ngữ hướng đối tượng/giao thức biên dịch tĩnh xuống hơn 15 bộ máy ISO Prolog (SWI, Scryer, SICStus, GNU, Trealla, XSB).

Trong thế giới **Datalog**, **Soufflé** cung cấp hệ thống **Component (`.comp`)** hỗ trợ kế thừa, tham số hóa kiểu (generic components) và khởi tạo `.init` giống như functor của OCaml/SML, còn **CodeQL** sử dụng module + lớp (classes) có độ chính xác phân giải không gian tên ở thời điểm biên dịch.

```prolog
% === Module ISO Prolog với meta_predicate & re-export kiểm soát chặt ===
:- module(graph_algo, [
    bfs_shortest/4,
    filter_edges/3
]).

:- use_module(library(lists), [member/2, reverse/2]).
:- meta_predicate filter_edges(2, +, -).

% Nhờ khai báo meta_predicate(2, +, -), trình biên dịch tự gắn Module:Pred cho Pred
filter_edges(Pred, Edges, Matched) :-
    filter_edges_loop(Edges, Pred, Matched).

filter_edges_loop([], _, []).
filter_edges_loop([edge(U, V) | Rest], Pred, Matched) :-
    (   call(Pred, U, V)
    ->  Matched = [edge(U, V) | Tail]
    ;   Matched = Tail
    ),
    filter_edges_loop(Rest, Pred, Tail).

% Vị từ nội bộ không nằm trong ExportList
bfs_shortest(Start, Goal, Edges, Path) :-
    bfs_queue([[Start]], Goal, Edges, RevPath),
    reverse(RevPath, Path).

bfs_queue([[Goal|Rest]|_], Goal, _, [Goal|Rest]) :- !.
bfs_queue([[Curr|Rest]|OtherPaths], Goal, Edges, Solution) :-
    findall([Next, Curr | Rest],
            ( member(edge(Curr, Next), Edges), \+ member(Next, [Curr|Rest]) ),
            NewPaths),
    append(OtherPaths, NewPaths, UpdatedQueue),
    bfs_queue(UpdatedQueue, Goal, Edges, Solution).
```

---

## 3. Build, Đóng gói, Lint & Kiểm thử Chuẩn 2026

Bức tranh công cụ phát triển (developer tooling) của hệ sinh thái Prolog & Datalog vào năm 2026 đã thoát khỏi thời kỳ chỉ dùng REPL thủ công (`?- [file].`) và phân cực rõ ràng thành ba trục công cụ hiện đại:

1. **SWI-Prolog 9.x (Hệ sinh thái công nghiệp toàn diện)**:
   - Quản lý gói: `pack_install/1` kéo gói từ kho chính thức hoặc Git URL; đóng gói thành tệp thực thi độc lập qua `qsave_program/2` (nhúng trạng thái VM + bytecode thành 1 binary) hoặc biên dịch xuống WebAssembly (`swipl-wasm`).
   - Kiểm thử đơn vị: `library(plunit)` hỗ trợ đánh dấu kiểm thử tất định (`nondet`, `fail`, `throws(Error)`), fixture `setup`/`cleanup` và chạy tích hợp CI bằng `swipl -g run_tests -t halt`.
   - Phân tích tĩnh & Lint: `check/0` (kiểm tra vị từ chưa định nghĩa, lỗi tham số meta, biến đơn lẻ singleton), `gxref/0` (đồ thị tham chiếu chéo), kết hợp máy chủ ngôn ngữ **SWI-Prolog LSP (`lsp_server`)** cho VS Code/Neovim.
2. **Scryer Prolog (Thế hệ Rust-based ISO-strict)**:
   - Viết bằng Rust với máy ảo WAM sạch, tuân thủ cực chặt chuẩn ISO Prolog, bật sẵn `double_quotes=chars` tối ưu UTF-8, hỗ trợ `library(clpz)` (phiên bản CLP(FD) tổng quát cho số nguyên tùy ý của Markus Triska), `library(dif)`, và trình quản lý gói **Bakage** khai báo phụ thuộc trong `scryer-manifest.pl` (lấy cảm hứng trực tiếp từ Cargo).
3. **Hệ sinh thái Datalog Production (Soufflé 2.4+ & CodeQL CLI & OPA)**:
   - **Soufflé**: biên dịch `.dl` trực tiếp thành mã nguồn C++ tối ưu (`souffle -o analyzer -j8 analysis.dl`) dùng OpenMP, hỗ trợ **Soufflé Profiler** phân tích thời gian từng luật/từng phép join và kích thước bộ dữ liệu ở mỗi tầng, kiểm thử bằng bộ test snapshot đầu vào/đầu ra TSV/CSV hoặc SQLite.
   - **CodeQL CLI**: quản lý gói truy vấn qua `qlpack.yml` và `codeql pack install`, chạy unit test tự động theo từng thư mục truy vấn bằng `codeql test run`, định dạng mã tự động qua `codeql query format`.
   - **Logtalk Tools (`lgtunit`, `dead_code_scanner`, `code_metrics`)**: cung cấp đo độ phủ nhánh mệnh đề (clause coverage), property-based testing (QuickCheck cho Prolog!) và phân tích mã chết trên nhiều engine Prolog cùng lúc.

```prolog
% === Unit Test chuẩn 2026 với SWI-Prolog plunit (Kiểm tra Determinism & Exceptions) ===
:- begin_tests(graph_algo).
:- use_module(graph_algo).

% Kiểm tra nghiệm duy nhất, không để sót Choice Point (cờ det / nondet)
test(shortest_path_det, [true(Path == [a, b, d])]) :-
    Edges = [edge(a, b), edge(b, c), edge(b, d), edge(c, d)],
    bfs_shortest(a, d, Edges, Path).

% Kiểm tra trường hợp thất bại hợp lệ (unreachable)
test(unreachable_fails, [fail]) :-
    bfs_shortest(a, z, [edge(a, b)], _).

% Kiểm tra hợp đồng ném ngoại lệ ISO khi sai kiểu đầu vào
test(invalid_path_throws, [throws(error(type_error(atom, 123), _))]) :-
    safe_require_atom(123).

safe_require_atom(X) :- must_be(atom, X).

:- end_tests(graph_algo).
```

```bash
# === Quy trình CI/CD chuẩn 2026 cho dự án lai Prolog + Soufflé Datalog ===
# 1. Lint & chạy bộ unit test Prolog với cảnh báo nghiêm ngặt thành lỗi
swipl --on-error=status --on-warning=status -g "use_module(library(plunit)), load_files('tests/test_graph.pl'), check, run_tests" -t halt

# 2. Biên dịch chương trình Soufflé Datalog thành binary C++ song song đa luồng (-j auto) & profile
souffle -c -o build/points_to_engine -j auto --profile=build/prof.log analysis/points_to.dl
./build/points_to_engine -F data/facts_dir -D build/out_dir
souffleprof build/prof.log -c "top"
```

:::modern2026 Sự chuyển dịch Hệ sinh thái Logic Programming (2024–2026) | status=evolved
Hai xu hướng lớn định hình giai đoạn 2024–2026:
1. **Phân tách rõ rệt vai trò Prolog vs Datalog**: Prolog hiện đại (Scryer Prolog, Trealla Prolog nhúng được vào Go/Rust/WASM, SWI-Prolog 9.x) tập trung vào **Pure Prolog + Constraints (`clpz`, `dif`, `reif`) + Tabling** thay vì lạm dụng Cut/Assert/Retract kiểu thập niên 1980; trong khi các bài toán phân tích tĩnh quy mô triệu dòng mã, chính sách phân quyền đám mây (OPA/Oso) và cơ sở dữ liệu suy diễn (CozoDB, Flix, Rel/RelationalAI) chuyển hẳn sang **Datalog biên dịch (Compiled Datalog) hoặc Differential Dataflow**.
2. **Determinism Checking & Property Testing**: SWI-Prolog 9.x đưa vào chỉ thị `det/1` (khai báo và kiểm chứng runtime rằng vị từ phải thành công đúng 1 lần không để lại Choice Point), còn Logtalk tích hợp sẵn QuickCheck để sinh hạng tử ngẫu nhiên kiểm chứng bất biến quan hệ — lấp đầy khoảng trống lớn nhất của các ngôn ngữ không có hệ kiểu tĩnh truyền thống.
:::
