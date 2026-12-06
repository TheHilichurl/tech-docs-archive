# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Lập trình logic từng được ca ngợi vào thập niên 1980 (dự án Thế hệ Thứ Năm của Nhật Bản — Fifth Generation Computer Systems) như mô hình lý tưởng cho tính toán song song tự động nhờ hai nguồn song song nội tại trong cây tìm kiếm SLD: **OR-parallelism** (thử đồng thời nhiều mệnh đề thay thế cho cùng một mục tiêu) và **AND-parallelism** (thực thi song song các mục tiêu con độc lập trong thân mệnh đề). Thực tế kỹ thuật đã chứng minh song song hóa ngầm trên máy ảo WAM chịu chi phí đồng bộ hóa biến chia sẻ (binding array / Muse copying) cực đắt đỏ. Do đó, vào năm 2026, đồng thời thực chiến trong Prolog và Datalog tách thành hai mô hình rõ ràng: **đa luồng POSIX cô lập ngăn xếp + truyền thông điệp** (SWI-Prolog) và **song song dữ liệu không khóa trên B-Tree / OpenMP** (Soufflé Datalog). Song song với đó, khả năng giao tiếp FFI hai chiều với C/Rust/WebAssembly là cầu nối quyết định để nhúng bộ suy diễn logic vào hạ tầng sản phẩm hiện đại.

---

## 1. Mô hình Đồng thời trong Prolog: Isolated WAM Threads, Message Queues & Engines

Trong **SWI-Prolog** (chuẩn thực tế cho hệ thống Prolog đồng thời và máy chủ web/tri thức), mỗi luồng (`thread_create/3`) sở hữu **một bản sao độc lập hoàn toàn các ngăn xếp WAM của riêng nó** (Local Stack, Global/Heap Stack, Trail Stack) nhưng **chia sẻ chung** vùng mã bytecode, bảng nguyên tử (Atom Table) và cơ sở dữ liệu vị từ tĩnh/động (Dynamic Predicates — bảo vệ bằng cơ chế khóa đọc-ghi và giao dịch *Logical Update View*).

Thiết kế này đem lại hai hệ quả kiến trúc then chốt:
- Không tồn tại bài toán chia sẻ biến logic tự do trực tiếp giữa hai luồng (tránh hoàn toàn cuộc đua dữ liệu khi gán `REF` và hoàn tác Trail chéo luồng). Mọi hạng tử gửi qua `thread_send_message/2` đều được **sao chép sâu (deep-copied)** sang vùng Heap của hàng đợi thông điệp, biến mô hình đồng thời của SWI-Prolog thành **Actor / Message-Passing** an toàn tương tự Erlang.
- Bên cạnh luồng hệ điều hành nặng (`pthread`), SWI-Prolog cung cấp **Interactors / Engines (`engine_create/3`, `engine_next/2`, `engine_post/3`)**: các máy ảo WAM siêu nhẹ tách rời khỏi OS thread, hoạt động giống **Generator / Coroutine** có khả năng tạm dừng giữa chừng sau mỗi nghiệm, nhường quyền điều khiển cho luồng gọi và sinh nghiệm tiếp theo theo yêu cầu mà không cần giữ một OS thread riêng.

```prolog
% === SWI-Prolog: Song song hóa Tìm kiếm Đa luồng (First-Solution Race & Worker Pool) ===
:- use_module(library(thread)).

% Chạy nhiều chiến lược suy diễn song song trên nhiều lõi CPU;
% luồng nào tìm thấy nghiệm đầu tiên lập tức hủy (abort) các luồng còn lại!
parallel_first_solution(Goals, WinnerGoal, Solution) :-
    message_queue_create(ResultQ),
    maplist(spawn_solver(ResultQ), Goals, ThreadIds),
    thread_get_message(ResultQ, found(WinnerGoal, Solution)),
    % Gửi tín hiệu hủy bỏ sạch sẽ tới các luồng chậm hơn
    maplist(cancel_if_alive, ThreadIds),
    message_queue_destroy(ResultQ).

spawn_solver(Queue, Goal-Var, Tid) :-
    thread_create(
        (   catch(call(Goal), aborted, fail)
        ->  thread_send_message(Queue, found(Goal, Var))
        ;   true
        ),
        Tid,
        [detached(true)]
    ).

cancel_if_alive(Tid) :-
    catch(thread_signal(Tid, throw(aborted)), _, true).

% Ví dụ: Concurrent Map-Reduce chia đều danh sách tác vụ lên số lõi CPU thực tế
parallel_map_tasks(Pred, Inputs, Outputs) :-
    concurrent_maplist(Pred, Inputs, Outputs).
```

Với cơ sở dữ liệu động chia sẻ (`:- dynamic cache_entry/2.`), SWI-Prolog áp dụng ngữ nghĩa **Logical Update View** (khác với Immediate Update View cũ): một truy vấn đang chạy duyệt qua các mệnh đề động luôn thấy một **ảnh chụp thế hệ nhất quán (generation-stamped snapshot)** tại thời điểm nó bắt đầu, ngay cả khi luồng khác đồng thời gọi `assertz/1` hay `retract/1` — tương đương MVCC thu gọn ở tầng bảng mệnh đề, và hỗ trợ giao dịch cô lập `transaction/1` (ACID trong bộ nhớ).

---

## 2. Song song hóa Dữ liệu trong Datalog: Parallel Semi-naive & Lock-Free B-Tree

Nếu Prolog phải cẩn trọng cô lập luồng vì quay lui và biến logic khả biến theo nhánh, thì **Datalog là thiên đường của tính toán song song dữ liệu (data parallelism)**. Do tính chất đơn điệu và giao hoán của tập hợp trong mỗi vòng lặp điểm bất động Semi-naive:
1. Toàn bộ quan hệ cũ $R^{(k)}$ và tập tăng trưởng $\Delta R^{(k)}$ của vòng trước đều ở trạng thái **chỉ đọc (read-only)** trong suốt vòng $k+1$.
2. Các vòng lặp duyệt phạm vi khóa (index range scans) của bảng ngoài cùng trong phép join được **chia đoạn tự động (parallel range partitioning)** cho các luồng OpenMP (`#pragma omp parallel for schedule(dynamic)`).
3. Mỗi luồng ghi các bộ dữ liệu mới sinh ra vào bộ đệm cục bộ hoặc chèn song song trực tiếp vào cấu trúc **Optimistic Lock-Free B-Tree** (thiết kế bởi Herbert Jordan & Bernhard Scholz cho Soufflé), chỉ đồng bộ nhẹ ở mức lá cây khi xảy ra tách nút (node split) và hợp nhất ở rào chắn (barrier) cuối mỗi vòng lặp Semi-naive.

:::concept Tại sao Datalog mở rộng tốt trên 64 lõi CPU trong khi OR-Parallel Prolog gặp trần?
Trong OR-parallel Prolog, các nhánh tìm kiếm chia sẻ tiền tố cây chứng minh chứa đầy biến tự do chưa gán; để nhánh 1 gán `X = 1` còn nhánh 2 gán `X = 2` đồng thời trên cùng không gian địa chỉ, runtime phải duy trì bảng ánh xạ biến riêng cho từng luồng (Binding Arrays / Stack Copying) làm tăng chi phí cho mọi lần `deref`. Ngược lại, trong Datalog mọi bộ dữ liệu đều **hoàn toàn định trị (ground)** và bất biến; không có biến logic tự do nào tồn tại lúc thực thi! Toàn bộ bài toán suy diễn quy về các phép **parallel hash/merge/index join** trên mảng số nguyên phẳng, cho khả năng tăng tốc gần tuyến tính trên máy chủ đa nhân hiện đại.
:::

---

## 3. Giao tiếp Native (FFI): C ABI của SWI-Prolog & Functor Ngoại sinh của Soufflé

Trong thực tế sản xuất, Prolog/Datalog hiếm khi đảm nhiệm tính toán ma trận dày đặc, giải mã mật mã học hay giao tiếp phần cứng trực tiếp; thay vào đó chúng đóng vai trò **bộ não suy diễn/điều phối (reasoning core)** gọi sang thư viện C/C++/Rust hiệu năng cao hoặc được nhúng ngược vào ứng dụng chủ (host application).

**Giao diện C ABI chuẩn của SWI-Prolog (`SWI-Prolog.h`)** cung cấp cơ chế `PL_register_foreign` không chỉ cho vị từ tất định mà còn hỗ trợ **vị từ ngoại sinh không tất định (non-deterministic foreign predicates)** — cho phép một hàm viết bằng C/Rust sinh ra nhiều nghiệm liên tiếp qua quay lui bằng cách lưu trạng thái con trỏ (context handle) giữa các lần gọi `PL_FIRST_CALL`, `PL_REDO`, và dọn dẹp bộ nhớ khi nhận `PL_PRUNED` (khi mã Prolog gọi Cut `!` cắt ngang giữa chừng!).

```c
/* === C FFI cho SWI-Prolog: Vị từ ngoại sinh không tất định (Non-deterministic C Generator) ===
 * Biên dịch: swipl-ld -shared -o range_ext.so range_ext.c
 * Sử dụng trong Prolog: ?- use_foreign_library(foreign(range_ext)), c_range(1, 3, X).
 */
#include <SWI-Prolog.h>
#include <stdlib.h>

typedef struct {
    int64_t current;
    int64_t high;
} range_ctx_t;

static foreign_t pl_c_range(term_t t_low, term_t t_high, term_t t_out, control_t handle) {
    range_ctx_t *ctx;

    switch (PL_foreign_control(handle)) {
        case PL_FIRST_CALL: {
            int64_t low, high;
            if (!PL_get_int64_ex(t_low, &low) || !PL_get_int64_ex(t_high, &high))
                return FALSE; // Đã tự ném ISO type_error qua hậu tố _ex
            if (low > high)
                return FALSE;

            ctx = malloc(sizeof(range_ctx_t));
            if (!ctx) return PL_resource_error("memory");
            ctx->current = low;
            ctx->high = high;
            break;
        }
        case PL_REDO:
            ctx = PL_foreign_context_address(handle);
            break;

        case PL_PRUNED:
            /* CỰC KỲ QUAN TRỌNG: Prolog gọi Cut (!) hoặc ném ngoại lệ -> giải phóng ctx ngay để tránh leak! */
            ctx = PL_foreign_context_address(handle);
            free(ctx);
            return TRUE;

        default:
            return FALSE;
    }

    int64_t val = ctx->current++;
    int unified = PL_unify_int64(t_out, val);

    if (ctx->current > ctx->high) {
        free(ctx);
        return unified; // Nghiệm cuối cùng -> đóng Choice Point, trả về tất định
    }
    if (!unified) {
        /* Thất bại ở giá trị hiện tại? Vòng lặp hoặc giao lại cho Prolog redo tiếp */
        PL_retry_address(ctx);
    }
    PL_retry_address(ctx); // Giữ Choice Point sống với con trỏ ngữ cảnh ctx
}

install_t install_range_ext(void) {
    PL_register_foreign("c_range", 3, pl_c_range, PL_FA_NONDETERMINISTIC);
}
```

Đoạn mã C trên phơi bày toàn bộ tinh hoa của biên giới FFI Prolog–C:
- **An toàn kiểu qua `PL_get_*_ex`**: thay vì trả về `FALSE` im lặng khi nhận sai kiểu, nhóm hàm `_ex` tự động dựng ngoại lệ ISO `type_error` lên máy ảo.
- **Kỷ luật quản lý vòng đời qua `PL_PRUNED`**: đây là lỗi rò rỉ bộ nhớ phổ biến nhất khi viết C FFI cho Prolog — nếu lập trình viên quên xử lý nhánh `PL_PRUNED`, mọi lời gọi dạng `once(c_range(1, 1000000, X))` hoặc Cut sẽ rò rỉ trọn vẹn vùng nhớ `ctx` trên heap C!
- **Chiến lược GC-safe `term_t`**: mọi `term_t` trong C ABI đều là **handle gián tiếp (slot index)** chứ không phải con trỏ raw trỏ thẳng vào Heap WAM, cho phép Garbage Collector của Prolog nén trượt (compact) Heap thoải mái trong lúc hàm C đang thực thi mà không làm hỏng tham chiếu.

Ở phía **Soufflé Datalog**, biên giới FFI với C/C++ cực kỳ gọn nhẹ nhờ **User-Defined Functors (`.functor`)** biên dịch liên kết động qua `libfunctors.so` (C ABI `extern "C"`), cho phép các luật Datalog gọi trực tiếp hàm băm mật mã, biểu thức chính quy PCRE2 hoặc bộ giải SMT (như Z3) ngay trong thân luật mà không phá vỡ tính dừng (miễn là functor thuần túy và không đệ quy tạo giá trị mới vô hạn):

```cpp
// === Soufflé Datalog C++ FFI: Stateful/Stateless External Functor ===
// Biên dịch: g++ -O3 -shared -fPIC functors.cpp -o libfunctors.so
#include <cstdint>
#include <cstring>
#include "souffle/SouffleInterface.h"

extern "C" {
    // Khai báo trong file .dl: .functor has_sql_pattern(s: symbol): number stateful
    souffle::RamDomain has_sql_pattern(
        souffle::SymbolTable *symbolTable,
        souffle::RecordTable *recordTable,
        souffle::RamDomain arg
    ) {
        const std::string &text = symbolTable->decode(arg);
        return (text.find("SELECT ") != std::string::npos ||
                text.find("UNION ") != std::string::npos) ? 1 : 0;
    }
}
```

Ngoài C/C++, năm 2026 chứng kiến sự trưởng thành của biên giới **Rust & WebAssembly**: thư viện `swipl` crate cho phép viết phần mở rộng SWI-Prolog hoàn toàn bằng Rust an toàn bộ nhớ; **Trealla Prolog** và **Scryer Prolog** có thể biên dịch xuống WASM để nhúng thẳng công cụ suy diễn luật vào trình duyệt hoặc edge worker; còn **OPA (Rego)** cung cấp tính năng biên dịch chính sách Datalog trực tiếp thành **WebAssembly module (`opa build -t wasm`)** để thực thi kiểm tra phân quyền trong vài micro-giây ngay bên trong proxy Envoy/Rust/Go mà không cần qua HTTP loopback.
