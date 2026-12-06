# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Sức mạnh thực thi của Prolog không đến từ một trình thông dịch cây cú pháp ngây thơ mà từ một trong những thiết kế máy ảo có ảnh hưởng sâu rộng nhất lịch sử khoa học máy tính: **Warren Abstract Machine (WAM)** do David H. D. Warren thiết kế năm 1983. Hầu hết các bộ máy Prolog hiệu năng cao hiện đại — từ SICStus, YAP, Scryer Prolog, GNU Prolog đến kiến trúc lai ZIP/VMI của SWI-Prolog — đều kế thừa trực tiếp mô hình bộ nhớ đa ngăn xếp, cơ chế hợp nhất biên dịch hóa và tối ưu gọi cuối của WAM. Ở chiều ngược lại, các động cơ Datalog hiện đại như **Soufflé** hay **CodeQL** vứt bỏ hoàn toàn máy ảo WAM lẫn cơ chế quay lui, biên dịch luật logic thẳng xuống **Relational Algebra Machine (RAM)** rồi sinh mã C++ chạy trên cấu trúc **B-Tree / Brie khóa phẳng** tối ưu tuyệt đối cho bộ nhớ đệm CPU (CPU cache locality).

---

## 1. Bố cục Bộ nhớ WAM: 4 Vùng Ngăn xếp & Tagged Pointer Cells

Khác với C/Rust chỉ có một Call Stack và một Heap cấp phát ngẫu nhiên, **WAM phân chia bộ nhớ động thành 4 vùng tuyến tính tăng trưởng liên tục (bump-allocated regions)**:

1. **Heap (Global Stack)**: lưu trữ mọi hạng tử phức hợp (compound terms), danh sách cons-cell và biến toàn cục có vòng đời vượt quá một khung lời gọi. Cấp phát trên Heap trong WAM nhanh tương đương `H++` ($O(1)$, một phép tăng con trỏ thanh ghi `H`), và **mọi cấp phát trên nhánh thất bại được thu hồi tức thì trong $O(1)$ khi quay lui** đơn giản bằng cách khôi phục thanh ghi `H` về giá trị lưu trong Choice Point!
2. **Local Stack (Environment & Choice Point Stack)**: xen kẽ hai loại khung dữ liệu (frames):
   - **Environment Frame (AND-node)**: lưu biến cục bộ dài hạn (*permanent variables* $Y_1..Y_n$ tồn tại qua nhiều lời gọi con trong thân mệnh đề), con trỏ môi trường cha `CE`, và địa chỉ trở về `CP` (Continuation Pointer).
   - **Choice Point Frame (OR-node)**: lưu ảnh chụp (snapshot) đầy đủ trạng thái máy ảo tại điểm rẽ nhánh — bao gồm các thanh ghi đối số $A_1..A_n$, con trỏ môi trường `CE`, `CP`, con trỏ Choice Point trước `B`, địa chỉ mệnh đề kế tiếp cần thử `BP` (Alternative Clause), đỉnh Trail `TR`, và đỉnh Heap `H`.
3. **Trail Stack (Undo Log)**: lưu địa chỉ của các biến logic vốn nằm **thấp hơn đỉnh Choice Point gần nhất** (tức già hơn điểm rẽ nhánh) nhưng vừa bị gán giá trị. Khi quay lui xảy ra, máy ảo chỉ cần duyệt ngược Trail từ đỉnh `TR` về `B->TR` và đặt lại các ô nhớ đó về trạng thái biến tự do (`REF` tự trỏ vào chính nó). Nhờ kiểm tra điều kiện tuổi (*conditional binding check* `Addr < HB` hoặc `Addr < B`), các biến sinh ra *sau* Choice Point không cần ghi vào Trail vì toàn bộ vùng nhớ chứa chúng sẽ bị cắt bỏ hoàn toàn khi hạ thanh ghi `H`!
4. **Push-Down List (PDL)**: ngăn xếp phụ cực nhỏ dùng làm bộ đệm đệ quy khi thực thi hàm `unify(a1, a2)` trên các hạng tử phức hợp lồng sâu, giúp tránh đệ quy ngăn xếp C của chính runtime.

```text
+------------------------------------------------------------------------------+
|                   KIẾN TRÚC BỘ NHỚ WARREN ABSTRACT MACHINE (WAM)             |
+------------------------------------------------------------------------------+
|  [CODE AREA]  : Bytecode lệnh WAM (get_structure, unify_variable, try_me...) |
|                                                                              |
|  [HEAP / GLOBAL STACK]  (Con trỏ đỉnh: H | Mốc an toàn Choice Point: HB)     |
|  +-------+-------+-------+-------+-------+-------+                           |
|  |STR->1 | f/2   |REF->2 |CON 'a'|STR->4 | g/1   | ... -> Tăng lên (Bump O(1)|
|  +-------+-------+-------+-------+-------+-------+                           |
|     ^0      ^1      ^2      ^3      ^4      ^5     (H)                       |
|                     |                                                        |
|  [TRAIL STACK]      | (Ghi lại địa chỉ ô nhớ bị gán nếu Addr < HB)           |
|  +----------+-------*--+                                                     |
|  | &Heap[2] | &Local[k]| ... -> Khi fail: reset *Addr = REF(Addr) rồi hạ TR  |
|  +----------+----------+ (TR)                                                |
|                                                                              |
|  [LOCAL STACK] (Xen kẽ Environment Frames & Choice Points | Thanh ghi E, B)  |
|  +--------------------------+------------------------------+                 |
|  | ENV Frame (CE, CP, Y1,Y2)| CHOICE POINT (A1..An,CE,CP,  | ... -> Tăng lên |
|  |                          |  prevB, NextClause, TR, H)   |                 |
|  +--------------------------+------------------------------+                 |
+------------------------------------------------------------------------------+
```

Trên kiến trúc 64-bit, mỗi ô nhớ (word / cell) của WAM là một **Tagged Pointer 64-bit** (thường tận dụng 2–3 bit thấp nhất nhờ căn chỉnh 8-byte alignment, hoặc NaN-boxing trong một số VM hiện đại) để biểu diễn kiểu động mà không tốn thêm header riêng cho từng giá trị nguyên thủy:

```text
64-bit WAM Cell Layout (Low-bit Tagging, 8-byte aligned pointers):
 63                                                              3 2  0
+-----------------------------------------------------------------+----+
|                Payload (61-bit Pointer / Int / Atom ID)         |Tag |
+-----------------------------------------------------------------+----+
  Tag = 000 (REF) : Biến logic. Nếu Payload == Địa chỉ chính ô này -> UNBOUND!
                    Nếu khác -> Con trỏ tới ô biến/hạng tử khác (deref chain).
  Tag = 001 (STR) : Con trỏ tới ô Functor Header (Name/Arity) trên Heap;
                    N ô kế tiếp liền kề trên Heap chính là N đối số Arg1..ArgN.
  Tag = 010 (LIS) : Tối ưu riêng cho List cons-cell: trỏ thẳng tới 2 ô [Head|Tail]
                    mà KHÔNG tốn 1 word cho Functor Header '.'/2 (tiết kiệm 33% RAM!).
  Tag = 011 (CON) : Hằng số nguyên tử (Atom ID trong bảng toàn cục) hoặc Small Int.
```

Điểm thiết kế cực kỳ tinh tế ở đây là thẻ `LIS`: vì danh sách xuất hiện tràn ngập trong mọi chương trình Prolog, WAM loại bỏ hoàn toàn ô functor `'.'/2` và chỉ cần **2 word (16 byte trên 64-bit)** cho mỗi nút danh sách thay vì 3 word như hạng tử phức hợp thông thường. Trong khi đó, phép đọc giá trị một biến bất kỳ luôn bắt đầu bằng vòng lặp **dereferencing (`deref`)** đi theo chuỗi con trỏ `REF` cho đến khi gặp ô không phải `REF` hoặc một ô `REF` tự trỏ vào chính mình (biến tự do).

---

## 2. Biên dịch Hợp nhất, Chỉ mục Tham số Đầu & Last Call Optimization

Một lầm tưởng phổ biến là Prolog gọi một hàm `unify()` tổng quát cực nặng cho mọi lời gọi vị từ. Thực tế, WAM **chuyên biệt hóa (specialize)** thuật toán hợp nhất ngay tại thời điểm biên dịch dựa trên cấu trúc tĩnh của đầu mệnh đề:

- **Chế độ Read vs Write Mode**: Khi thực thi lệnh `get_structure f/2, A1`, nếu thanh ghi `A1` đã chứa cấu trúc `f/2`, máy ảo bật cờ `READ` và đọc đối chiếu trực tiếp từng trường; ngược lại nếu `A1` là biến tự do, máy ảo bật cờ `WRITE`, cấp phát khung `f/2` mới lên Heap và gán `A1` trỏ vào đó. Chuỗi lệnh `unify_variable` / `unify_value` kế tiếp rẽ nhánh nội bộ theo cờ `READ/WRITE`, triệt tiêu hoàn toàn việc dựng hạng tử rác trung gian chỉ để hợp nhất rồi vứt đi.
- **Chỉ mục Tham số Đầu (First-Argument Indexing)**: Nếu một vị từ có 10.000 sự kiện `user(id_1, ...) .. user(id_10000, ...)`, dò tuần tự là thảm họa $O(N)$ và tạo Choice Point dư thừa. WAM sinh lệnh `switch_on_term` phân nhánh $O(1)$ theo thẻ của tham số thứ nhất (`VAR`, `CON`, `LIS`, `STR`), tiếp nối bởi bảng băm `switch_on_constant` hoặc `switch_on_structure`. SWI-Prolog và YAP còn tiến xa hơn với **Just-In-Time Multi-Argument Indexing (JITI)**: tự động lập chỉ mục băm động trên bất kỳ đối số nào (hoặc tổ hợp đối số) được truyền vào ở trạng thái định trị tại runtime!
- **Tối ưu Gọi Cuối (Last Call Optimization — LCO) & Environment Trimming**: Đây là phiên bản tổng quát hóa của Tail Call Optimization (TCO) cho ngôn ngữ không tất định. Trước khi thực thi mục tiêu cuối cùng trong thân mệnh đề, nếu **không còn Choice Point nào nằm trên đỉnh Environment Frame hiện tại** (tức lời gọi hiện tại đã tất định — nhờ First-Argument Indexing hoặc Cut), WAM giải phóng (deallocate) Environment Frame ngay trước lệnh `execute` nhảy tới vị từ kế tiếp! Nhờ LCO, một vòng lặp đệ quy đuôi chạy 100 triệu bước chỉ tiêu thụ **đúng $O(1)$ bộ nhớ Local Stack**. Hơn nữa, WAM sắp xếp các biến cục bộ $Y_1..Y_n$ theo thứ tự chết dần để **cắt ngắn dần Environment Frame (Environment Trimming)** ngay trong lúc mệnh đề vẫn đang chạy dở.

```text
=== So sánh Mã WAM sinh ra cho append/3 (minh họa Indexing + LCO) ===
append([], Ys, Ys).
append([X|Xs], Ys, [X|Zs]) :- append(Xs, Ys, Zs).

label append/3:
    switch_on_term C_var, C_const, C_list, fail  ; Nhảy O(1) theo Tag của A1!

C_var:                                           ; A1 là biến tự do -> phải tạo Choice Point
    try_me_else C_list_try                       ; Đẩy Choice Point trỏ sang nhánh 2
C_const:                                         ; A1 là hằng '[]' -> KHÔNG TẠO CHOICE POINT!
    get_nil A1                                   ; Khớp A1 == []
    get_value A2, A3                             ; Hợp nhất A2 = A3
    proceed                                      ; Trở về ngay (không cần Environment)

C_list_try:
    trust_me                                     ; Nhánh cuối -> Xóa Choice Point ngay!
C_list:                                          ; A1 là [X|Xs] -> TẤT ĐỊNH, LCO ĐƯỢC KÍCH HOẠT
    get_list A1                                  ; Mở cons-cell A1 (Read/Write mode)
    unify_variable X4                            ; X4 = Head (X)
    unify_variable A1                            ; A1 = Tail (Xs) - ghi đè thẳng thanh ghi đối số!
    get_list A3                                  ; Mở hoặc cấp phát cons-cell A3
    unify_value X4                               ; Ghi/khớp X vào đầu A3
    unify_variable A3                            ; A3 = Tail (Zs)
    execute append/3                             ; Nhảy trực tiếp (JMP), 0 byte Local Stack!
```

:::concept Tại sao một Choice Point "bỏ quên" lại phá hỏng LCO và gây OOM?
Nếu vì thiếu chỉ mục hoặc thiếu Cut mà một vị từ đệ quy đuôi để lại dù chỉ **một Choice Point vô dụng** nằm phía trên Environment Frame `E` (tức `B > E`), máy ảo **bị cấm tuyệt đối** giải phóng hay tái sử dụng khung `E` — bởi nếu nhánh sau thất bại, quay lui sẽ quay lại Choice Point `B` và tiếp tục đọc các biến nằm trong `E`! Kết quả là toàn bộ Local Stack phình to $O(N)$ thay vì $O(1)$, đồng thời Garbage Collector cũng không thể thu hồi các hạng tử trên Heap nằm dưới mốc `B->H`. Đó là lý do các kỹ sư Prolog luôn kiểm tra độ tất định (`det/1` hoặc công cụ trace Choice Point) trên mọi vòng lặp đệ quy lớn.
:::

---

## 3. Garbage Collection & Shiftable Stacks trong Prolog vs RAM Engine của Datalog

Vì quay lui tự giải phóng Heap tức thì, nhiều chương trình tìm kiếm ngắn thậm chí chạy xong mà chưa cần kích hoạt GC. Nhưng với các dịch vụ chạy dài ngày (server HTTP bằng SWI-Prolog, bộ suy diễn đệ quy đuôi sâu không bao giờ fail), Heap sẽ đầy dần bởi các cons-cell chết (rác sinh ra trước điểm tất định). Các runtime Prolog hiện đại (SWI-Prolog, SICStus, Scryer) dùng **Mark-and-Sweep Sliding Compactor (Morris's Algorithm)**:
- Duyệt đánh dấu (Mark) ngược từ các Choice Point và Environment còn sống (thực hiện *early reset* cho biến trên Trail chỉ còn tồn tại trên các nhánh chết).
- Nén trượt (Sliding Compaction) giữ nguyên **thứ tự địa chỉ tương đối** giữa mọi ô nhớ trên Heap! Bảo toàn thứ tự địa chỉ là **điều kiện sống còn của WAM**, vì phép kiểm tra tuổi Trail (`Addr < HB`) phụ thuộc chặt vào tính đơn điệu của địa chỉ bộ nhớ trên Heap!
- Ngoài ra, **Atom Garbage Collection (AGC)** định kỳ quét thu hồi các nguyên tử tạo động (ví dụ phân tích chuỗi JSON/HTTP thành atom) để chống rò rỉ bảng nguyên tử toàn cục.

Trái ngược hoàn toàn với WAM, kiến trúc thực thi của **Soufflé Datalog** đi theo pipeline của một trình biên dịch cơ sở dữ liệu quan hệ trong bộ nhớ:

```text
Soufflé Compilation & Execution Pipeline:
[File .dl] --> [AST & Stratified SCC Analysis] --> [Semi-naive AST Transform]
       --> [RAM: Relational Algebra Machine (Vòng lặp lồng nhau + Search Indexes)]
       --> [Automatic Index Selection (Minimum Chain Cover trên poset truy vấn)]
       --> [C++ Code Generation (Template B-Tree / Brie / Union-Find + OpenMP)]
       --> [g++ / clang++ -O3] --> [Native Machine Code Binary]
```

Điểm đột phá của Soufflé nằm ở **Automatic Index Selection** và cấu trúc dữ liệu không con trỏ rời rạc:
- Mọi chuỗi `symbol` được intern thành số nguyên 32/64-bit (`RamDomain`), biến mọi tuple `(Src, Dst, Field)` thành một mảng số nguyên phẳng kích thước cố định `ram::Tuple<RamDomain, 3>`.
- Thay vì chỉ có một khóa chính, bộ tối ưu giải bài toán đồ thị *Minimum Chain Cover* (định lý Dilworth) để chọn số lượng **chỉ mục thứ tự từ điển (lexicographical B-Tree hoặc Trie nén gọi là Brie)** ít nhất đủ phục vụ mọi phép join xuất hiện trong các luật với độ phức tạp truy cập $O(\log N)$ thân thiện tuyệt đối với L1/L2 CPU cache.
- Nhờ không có Choice Point, không có Trail, không có deref pointer chasing và không có Garbage Collector, Soufflé đạt thông lượng hàng chục triệu phép suy diễn bộ dữ liệu mỗi giây — nhanh hơn máy ảo Prolog thông dịch từ **50 đến 500 lần** trên bài toán đồ thị dày đặc.
