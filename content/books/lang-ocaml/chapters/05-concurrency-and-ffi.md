# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

OCaml 5 đánh dấu một cột mốc hiếm có trong lịch sử thiết kế ngôn ngữ lập trình: bổ sung đồng thời cả **song song thực sự đa lõi chia sẻ bộ nhớ (Shared-Memory Parallelism qua Domains)** lẫn **bộ xử lý hiệu ứng đại số bậc nhất (Native Algebraic Effect Handlers)** ngay trong tầng runtime, biến những khái niệm vốn chỉ xuất hiện trong các bài báo nghiên cứu lý thuyết thành công cụ hệ thống sản xuất chi phí cực thấp. Song song với đó, cơ chế **C FFI** gắn chặt với kiến trúc GC của OCaml đòi hỏi kỷ luật đăng ký con trỏ gốc (GC root registration) tuyệt đối chính xác.

## 1. Song song Đa lõi với `Domain`, `Atomic` & Mô hình Bộ nhớ OCaml 5

Trước OCaml 5, thư viện `Thread` của OCaml bị trói bởi một khóa toàn cục duy nhất (tương tự GIL của CPython): tại mỗi thời điểm chỉ có đúng một luồng được thực thi mã OCaml. OCaml 5 giải phóng hoàn toàn nút thắt này bằng khái niệm **Domain** (`Stdlib.Domain`):

- Mỗi `Domain.spawn (fun () -> ...)` khởi tạo một đơn vị thực thi song song thực thụ (ánh xạ tới OS thread với Minor Heap riêng), thu kết quả qua `Domain.join`. Số lượng Domain nên giữ ở mức xấp xỉ số lõi CPU vật lý (`Domain.recommended_domain_count ()`), vì bản thân Domain nặng hơn rất nhiều so với fiber nhẹ và không được thiết kế để tạo hàng chục nghìn cái cùng lúc.
- **Domain-Local Storage (`Domain.DLS`)**: cung cấp trạng thái tách biệt trên từng lõi (như bộ sinh số ngẫu nhiên PRNG, bộ đệm băm tạm thời, hoặc kết nối pool cục bộ) mà không cần khóa mutex.
- **Nguyên thủy nguyên tử (`Stdlib.Atomic`)**: cung cấp `Atomic.make`, `Atomic.get`, `Atomic.set`, `Atomic.compare_and_set`, và `Atomic.fetch_and_add` với ngữ nghĩa **Sequential Consistency** trên biến nguyên tử, cho phép xây dựng cấu trúc dữ liệu lock-free (như Treiber stack, Michael-Scott queue trong thư viện `Saturn` / `Domainslib`).

Điểm xuất sắc ở tầng lý thuyết của **OCaml 5 Memory Model (Local Data-Race Freedom — LDRF)** là cam kết: chương trình không có data race hành xử tuần tự nhất quán, nhưng **ngay cả khi lập trình viên vô tình tạo ra data race trên một biến `ref` hay mảng thông thường, OCaml 5 KHÔNG BAO GIỜ gây Undefined Behavior (UB) hay hỏng bộ nhớ (memory corruption)**! Bộ nhớ luôn an toàn kiểu (type-safe & memory-safe); một lệnh đọc bị race chỉ có thể nhìn thấy giá trị hợp lệ trước hoặc sau phép ghi (tối đa gặp out-of-thin-air bị chặn hoàn toàn nhờ nguyên lý phát hành con trỏ và khởi tạo đối tượng an toàn), khác biệt căn bản với C/C++ nơi một data race đơn lẻ đủ phá hủy toàn bộ chương trình.

```ocaml
(* Song song hóa đa lõi thuần Stdlib: Domain + Atomic work-stealing counter *)
let parallel_sum_chunks (data : int array) ~(num_domains : int) : int =
  let len = Array.length data in
  let chunk_size = 65_536 in
  let next_idx = Atomic.make 0 in

  let worker () =
    let local_sum = ref 0 in
    let rec loop () =
      let start = Atomic.fetch_and_add next_idx chunk_size in
      if start < len then begin
        let stop = min len (start + chunk_size) in
        for i = start to stop - 1 do
          local_sum := !local_sum + Array.unsafe_get data i
        done;
        loop ()
      end
    in
    loop ();
    !local_sum
  in

  (* Spawn (num_domains - 1) domain phụ; domain hiện tại tham gia tính cùng *)
  let domains =
    Array.init (max 0 (num_domains - 1)) (fun _ -> Domain.spawn worker)
  in
  let main_total = worker () in
  Array.fold_left (fun acc d -> acc + Domain.join d) main_total domains
```

## 2. Algebraic Effect Handlers & Direct-Style I/O với Eio

Nếu `Domain` giải quyết bài toán **parallelism** (tận dụng đa lõi CPU), thì **Algebraic Effect Handlers** giải quyết bài toán **concurrency** (hàng trăm nghìn tác vụ I/O đồng thời, cooperative scheduling, generators, backtracking) mà **không cần tô màu hàm (function coloring)** như `async/await` của Rust/JS/Python hay monad `Lwt.t`/`Deferred.t` của OCaml 4.

Cơ chế lõi hoạt động như ngoại lệ có thể tiếp tục (**resumable exceptions**):
1. Khai báo hiệu ứng bằng mở rộng kiểu GADT `Effect.t`: `type _ Effect.t += Yield : unit Effect.t | Read_fd : Unix.file_descr -> string Effect.t`.
2. Hàm bên trong gọi `Effect.perform (Read_fd fd)` để tạm dừng ngay tại điểm gọi và đẩy hiệu ứng lên bộ xử lý bao ngoài gần nhất.
3. Bộ xử lý (**Effect Handler**, viết qua `Effect.Deep.match_with` trên OCaml 5.0–5.2 hoặc cú pháp native mới `match ... with effect Read_fd fd, k -> ...` từ **OCaml 5.3+**) nhận được hiệu ứng cùng với **one-shot delimited continuation `k`**. Handler có thể cất `k` vào hàng đợi chờ epoll/io_uring, chuyển sang chạy fiber khác, rồi gọi `Effect.Deep.continue k result` khi I/O hoàn tất (hoặc `Effect.Deep.discontinue k exn` để hủy).

:::concept Cách Runtime OCaml 5 thực thi Effect Handlers với chi phí O(1)
Tại sao các ngôn ngữ khác hiếm khi có delimited continuations gốc? Vì sao chép ngăn xếp hệ điều hành rất đắt. OCaml 5 giải quyết bằng cách chạy mọi mã OCaml trên **các ngăn xếp fiber động được cấp phát trên heap (heap-allocated resizable fiber stacks)** có kích thước ban đầu cực nhỏ (chỉ khoảng vài chục words — vài trăm bytes), tách biệt hoàn toàn với C system stack lớn của OS thread (chỉ chuyển sang C stack khi gọi hàm C qua FFI). Khi `Effect.perform` xảy ra, runtime **không hề sao chép bất kỳ byte stack nào**: nó chỉ trỏ một con trỏ `continuation` tới đỉnh của ngăn xếp fiber hiện tại rồi chuyển con trỏ ngăn xếp sang fiber của handler trong khoảng ~10–20 chu kỳ CPU! Bởi continuation của OCaml 5 là **one-shot** (chỉ được tiếp tục tối đa một lần, ném `Continuation_already_resumed` nếu gọi lại), bộ thu gom rác có thể tái sử dụng trực tiếp ngăn xếp đó mà không cần sao chép phòng thủ.
:::

Trên nền tảng Effect Handlers và Domains, **Eio** đã trở thành thư viện đồng thời chuẩn mực của kỷ nguyên OCaml 5. Eio kết hợp ba nguyên lý hiện đại:
- **Direct-style concurrency**: viết mã mạng tuần tự bình thường không có `>>=` hay `let*` dày đặc; mọi lỗi stack trace giữ nguyên mạch tự nhiên.
- **Structured Concurrency (`Eio.Switch.run`)**: mọi fiber hoặc tài nguyên (socket, file) tạo trong một `Switch` đều gắn chặt vòng đời với switch đó; khi một fiber lỗi, switch tự hủy sạch các fiber anh em và đóng mọi file descriptor trước khi thoát.
- **Object-Capability Security**: hàm không thể tự tiện truy cập mạng hay đĩa cứng từ trạng thái toàn cục; nó bắt buộc phải nhận capability tường minh như `env#net`, `env#fs`, `env#clock` (giúp mock test hệ thống mạng hoàn toàn xác định không cần Docker hay socket thật).

```ocaml
(* 1. Tự viết Cooperative Fiber Scheduler bằng OCaml 5.3 Native Effect Syntax *)
type _ Effect.t +=
  | Fork : (unit -> unit) -> unit Effect.t
  | Yield : unit Effect.t

let run_scheduler (main : unit -> unit) =
  let ready_queue : (unit -> unit) Queue.t = Queue.create () in
  let enqueue task = Queue.push task ready_queue in
  let dequeue () =
    if Queue.is_empty ready_queue then () else (Queue.pop ready_queue) ()
  in
  let rec spawn f =
    match f () with
    | () -> dequeue ()
    | effect Yield, k ->
        enqueue (fun () -> Effect.Deep.continue k ());
        dequeue ()
    | effect (Fork child), k ->
        enqueue (fun () -> Effect.Deep.continue k ());
        spawn child
  in
  spawn main

(* 2. Direct-style Structured Concurrency thực chiến với Eio (io_uring / kqueue / epoll) *)
let fetch_both ~net ~clock addr1 addr2 =
  Eio.Switch.run @@ fun sw ->
  let fetch addr =
    Eio.Time.with_timeout_exn clock 2.0 (fun () ->
      let flow = Eio.Net.connect ~sw net addr in
      Eio.Flow.copy_string "PING\n" flow;
      Eio.Buf_read.(parse_exn take_all) flow ~max_size:4096)
  in
  Eio.Fiber.both (fun () -> fetch addr1) (fun () -> fetch addr2)
```

## 3. Giao tiếp Native (C FFI): GC Root Macros, Write Barrier & Blocking Sections

OCaml tương tác trực tiếp với mã C và thư viện động `.so`/`.dll`/`.dylib` thông qua khai báo `external`:

```ocaml
(* Khai báo liên kết trực tiếp tới hàm C stub trong mã OCaml *)
external fast_crc32 : bytes -> int -> int -> int32 = "caml_fast_crc32" [@@noalloc]
external compress_block : bytes -> bytes = "caml_compress_block"
```

Thuộc tính `[@@noalloc]` là một tối ưu cực mạnh cho các hàm C ngắn **cam kết tuyệt đối không gọi ngược lại vào runtime OCaml để cấp phát bộ nhớ heap** (và không ném ngoại lệ OCaml): trình biên dịch bỏ qua toàn bộ khung lưu trạng thái GC và chuyển đổi stack, giúp lời gọi C từ OCaml chỉ tốn đúng chi phí một lệnh `call` C thuần túy (~2–3 ns).

Ngược lại, bất kỳ hàm C stub nào **có cấp phát giá trị OCaml** (`caml_alloc`, `caml_alloc_string`, `caml_copy_int32`) hoặc gọi callback OCaml đều có thể kích hoạt Minor GC (di chuyển đối tượng trên Minor Heap và thay đổi địa chỉ con trỏ!). Do đó, lập trình viên **bắt buộc** tuân thủ 5 luật thép của OCaml C API:

1. **Đăng ký mọi tham số OCaml (`CAMLparamN`)**: dòng đầu tiên của hàm C phải gọi `CAMLparam1(v1)` .. `CAMLparam5(...)` để đăng ký các tham số kiểu `value` làm GC roots. Nếu bỏ sót, Minor GC sẽ di chuyển khối dữ liệu mà không cập nhật biến C cục bộ, gây **use-after-move / segfault** cực kỳ khó dò.
2. **Đăng ký mọi biến C cục bộ kiểu `value` (`CAMLlocalN`)**: mọi biến tạm giữ kết quả cấp phát trung gian đều phải khai báo qua `CAMLlocal1(res)` .. `CAMLlocal5(...)`.
3. **Thoát hàm qua `CAMLreturn(res)` (hoặc `CAMLreturn0`)**: tuyệt đối không dùng `return` của C trần, vì `CAMLreturn` có trách nhiệm gỡ khung GC root khỏi danh sách liên kết của Domain hiện tại; dùng `return` thường sẽ để lại dangling pointer trên stack gây crash khi GC chạy ở hàm kế tiếp!
4. **Dùng `Store_field(block, i, val)` thay vì gán trực tiếp `Field(block, i) = val`**: trên một khối đã tồn tại có thể nằm trên Major Heap, gán trực tiếp sẽ bỏ qua SatB write barrier và remembered set của OCaml 5 GC, làm mất dữ liệu hoặc hỏng đồ thị đối tượng. (Chỉ được dùng `Field(block, i) = val` để khởi tạo ngay lập tức các khối vừa cấp phát trên Minor Heap bằng `caml_alloc_small` trước khi có bất kỳ lệnh cấp phát nào khác).
5. **Nhả Domain Lock khi thực hiện I/O chặn hoặc tính toán C dài (`caml_enter_blocking_section` / `caml_leave_blocking_section`)**: trong OCaml 5, một Minor GC stop-the-world phải đợi *tất cả* các Domain đi vào điểm đồng bộ (safepoint). Nếu một Domain chui vào hàm C chạy vòng lặp nén dữ liệu 500 ms hoặc gọi `read()` chặn mà không gọi `caml_enter_blocking_section()`, nó sẽ **đóng băng toàn bộ GC của mọi Domain khác**! Sau khi gọi `caml_enter_blocking_section()`, mã C không được chạm tới bất kỳ giá trị OCaml nào (phải sao chép dữ liệu ra buffer C thuần trước đó) cho tới khi quay lại qua `caml_leave_blocking_section()`.

```c
/* C stub chuẩn OCaml 5: đầy đủ GC roots, blocking section và Store_field */
#define CAML_NAME_SPACE
#include <caml/mlvalues.h>
#include <caml/memory.h>
#include <caml/alloc.h>
#include <caml/threads.h>
#include <stdlib.h>
#include <string.h>

CAMLprim value caml_compress_block(value v_input) {
  CAMLparam1(v_input);
  CAMLlocal1(v_output);

  mlsize_t in_len = caml_string_length(v_input);
  /* Phải copy dữ liệu sang C heap trước khi nhả domain lock cho GC! */
  unsigned char *tmp_in = (unsigned char *)malloc(in_len);
  unsigned char *tmp_out = (unsigned char *)malloc(in_len);
  memcpy(tmp_in, Bytes_val(v_input), in_len);

  caml_enter_blocking_section();
  /* Tính toán nặng hoặc gọi thư viện C bên thứ ba mà KHÔNG chặn GC các domain khác */
  size_t out_len = in_len;
  for (size_t i = 0; i < in_len; i++) {
    tmp_out[i] = tmp_in[i] ^ 0xA5; /* minh họa xử lý thuần C */
  }
  caml_leave_blocking_section();

  /* Sau khi lấy lại domain lock mới được phép cấp phát trên OCaml heap */
  v_output = caml_alloc_string(out_len);
  memcpy(Bytes_val(v_output), tmp_out, out_len);

  free(tmp_in);
  free(tmp_out);
  CAMLreturn(v_output);
}
```

Để giảm thiểu rủi ro viết C stub thủ công cho các thư viện `.so`/`.dll` thông thường (như SQLite, OpenSSL, libcurl), hệ sinh thái OCaml cung cấp thư viện **`ocaml-ctypes`**: cho phép mô tả chữ ký C struct, con trỏ hàm và hàm ngoại lai hoàn toàn bằng combinator có kiểm kiểu tĩnh trong OCaml, sau đó hoặc gọi động qua `libffi` hoặc tự động sinh mã C stub (`Cstubs`) ở thời điểm biên dịch với đúng toàn bộ macro `CAMLparam`/`CAMLreturn` và khóa blocking section mà không cần lập trình viên tự viết một dòng C nào. Đối với các tài nguyên C cần hàm hủy (như `sqlite3*`), OCaml cung cấp **Custom Blocks (`Custom_tag = 255`)** cho phép gắn con trỏ hàm `finalize`, `compare`, `hash`, `serialize` trực tiếp để GC tự động dọn dẹp tài nguyên C khi không còn tham chiếu OCaml nào.
