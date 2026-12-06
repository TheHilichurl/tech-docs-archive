# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để hiểu tại sao Lua 5.4 và Luau có thể khởi động một VM hoàn chỉnh chỉ tốn vài chục kilobyte RAM, chạy nhanh hơn đáng kể các máy ảo ngăn xếp thông dịch thuần túy (như CPython trước 3.11), nhưng đôi khi lại vấp phải những ngưỡng gãy hiệu năng đột ngột, ta phải mở nắp máy xem từng byte cấu trúc dữ liệu trong C/C++: biểu diễn giá trị **`TValue`**, cấu trúc lai **`Table` (Array + Hash)**, tập lệnh **Register VM**, đường ống **Luau Native Codegen** và thuật toán **Thu gom rác (GC)**.

## 1. Biểu diễn Giá trị `TValue`: Tagged Union vs NaN-Boxing

Mọi giá trị nằm trong thanh ghi ảo (trên Lua stack), trong phần tử mảng hoặc trong slot bảng băm đều được biểu diễn bằng một struct cố định gọi là **`TValue`** — sự đánh đổi trực tiếp giữa kích thước bộ nhớ (ảnh hưởng mật độ cache L1/L2) và tốc độ giải mã thẻ kiểu:

- **Lua 5.4 (`TValue` = 16 byte trên kiến trúc 64-bit)**: Dùng **tagged union** tường minh gồm trường `Value value_` (union 8 byte chứa `lua_Integer` 64-bit, `lua_Number` double 64-bit, con trỏ `GCObject*`, hoặc `void*` light userdata) và trường thẻ `lu_byte tt_` (1 byte chứa 4 bit kiểu cơ bản, 2 bit biến thể subtype như `LUA_VNUMINT` vs `LUA_VNUMFLT`, và bit `BIT_ISCOLLECTABLE` báo GC có cần quét đối tượng này hay không) cộng 7 byte padding căn chỉnh 8-byte. Kiến trúc này hoàn toàn khả chuyển theo chuẩn ANSI C, không phụ thuộc bit không gian địa chỉ CPU (như giới hạn 47-bit của x86-64).
- **Luau (`TValue` = 16 byte trên kiến trúc 64-bit)**: Cũng giữ kích thước 16 byte nhưng khai thác triệt để 7 byte trống còn lại: `TValue` có trường `Value value` (8 byte), `int extra[1]` (4 byte bổ sung) và `int tt` (4 byte thẻ kiểu). Điểm thiên tài ở đây là kiểu **`vector` (3 × `float32` = 12 byte)** ghép khít hoàn hảo vào `value` (8 byte: `x, y`) + `extra` (4 byte: `z`), nằm **trực tiếp trên stack/bảng** mà không cần cấp phát heap hay gọi GC!
- **LuaJIT (`TValue` = 8 byte — NaN-Boxing)**: Để cắt một nửa băng thông bộ nhớ, LuaJIT nhét toàn bộ thẻ kiểu và con trỏ 47-bit (chế độ GC64) hoặc 32-bit vào vùng bit trống của các giá trị `NaN` chuẩn IEEE 754 `double`. Đổi lại, LuaJIT phải giải mã bitmask mỗi khi đọc con trỏ, không có `int64` gốc trong `TValue` (phải box thành `cdata`), và gặp rào cản phần cứng khi kiến trúc CPU mở rộng không gian địa chỉ (như Intel LA57 57-bit hay ARM64 TBI/PAC).

## 2. Giải phẫu `Table`: Hybrid Array + Coalesced Hash Part

Lua 5.4 và Luau chỉ có duy nhất `Table`, nhưng bên dưới struct C `Table` được tách thành **hai vùng bộ nhớ độc lập** để mảng số chạy với tốc độ ngang mảng C còn từ điển chạy trong thời gian trung bình $O(1)$:

1. **Phần mảng (`array`)**: Một mảng liên tục gồm các `TValue` lưu khóa nguyên dương từ `1` đến `alimit` (Lua 5.4) / `sizearray` (Luau). Khi truy cập `t[i]` với $1 \le i \le \text{alimit}$, VM kiểm tra biên bằng một phép so sánh không dấu duy nhất (`(unsigned)(i - 1) < alimit`) rồi đọc thẳng `t->array[i - 1]` — không tính hàm băm, không nhảy con trỏ.
2. **Phần băm (`node`)**: Một mảng liên tục có kích thước luôn là lũy thừa của 2 ($2^{\text{lsizenode}}$) chứa các phần tử `Node` (mỗi `Node` gồm cặp `TKey` + `TValue` + độ lệch `next`). Thay vì dùng danh sách liên kết ngoài (`malloc` từng node gây phân mảnh heap và cache miss), Lua/Luau dùng biến thể **Brent's variation of coalesced hashing**: mọi khóa va chạm được đặt vào các slot trống **ngay trong cùng mảng `node`** và nối nhau bằng trường `next` (khoảng cách chỉ số nguyên, không phải con trỏ 8-byte). Khi chèn khóa mới $K$ có vị trí chính `mp = mainposition(K)` đang bị chiếm bởi một khóa lạ $O$ vốn không thuộc `mp` (tức `mainposition(O) ~= mp`), VM **di dời $O$ sang slot trống** và đặt $K$ vào đúng `mp` của nó. Nhờ bất biến này, mọi khóa thực sự tồn tại ở vị trí chính hoặc nằm trong chuỗi ngắn bắt đầu đúng từ `mp`, đảm bảo tra cứu chuỗi cực nhanh và tối ưu cho bộ nhớ đệm CPU.

3. **Chiến lược phân bổ lại (`rehash`)**: Khi phần băm đầy, VM đếm số lượng khóa nguyên dương nằm trong từng lũy thừa của 2 ($2^0, 2^1, \dots, 2^k$) và chọn kích thước mảng mới là lũy thừa của 2 lớn nhất sao cho **trên 50% số slot trong mảng mới có dữ liệu khác `nil`**. Nhờ vậy, mảng thưa cực đoan như `t[1000000] = 1` sẽ không cấp phát mảng 16 MB vô ích mà tự động chuyển khóa `1000000` vào phần băm! Tuy nhiên, trong Lua 5.4 mỗi `Node` tốn **24 byte** (nhờ gom `key_tt` và `next` vào khoảng padding của `TValue` — giảm từ 40 byte ở Lua 5.3!), còn trong Luau mỗi `LuaNode` tốn **32 byte** (vì `TValue` kèm trường `extra` cho `vector`).

:::concept Sơ đồ Byte Layout: `TValue`, `Table` Lai & Bộ lệnh Register VM (64-bit)
```text
[1] TValue Layout (16 bytes) — So sánh Lua 5.4 vs Luau (64-bit little-endian)
Lua 5.4 (16B):
+-------------------------------+------+-----------------------+
| Value value_ (8B: i64/f64/ptr)| tt_1B|      padding (7B)     |
+-------------------------------+------+-----------------------+
 0                               8      9                    16

Luau (16B — nhúng trực tiếp vector 3x float32 không cần cấp phát heap):
+---------------+---------------+---------------+--------------+
| val.v[0] (4B) | val.v[1] (4B) | extra[0] (4B) |   tt (4B)    |  <-- khi tt == LUA_TVECTOR
|   value (8B: double / GCObject*)  | unused(4B)|   tt (4B)    |  <-- khi tt == NUMBER/TABLE...
+---------------+---------------+---------------+--------------+
 0               4               8              12           16

[2] Unified Table Object trên Heap (Lua 5.4)
+--------------------------------------------------------------+
| GCObject Header (next*, tt=TABLE, marked)             [10B+] |
| flags (1B negative TM cache) | lsizenode (1B) | alimit (4B)  |
| array* (8B) ---> [ TValue[0] | TValue[1] | ... | TValue[n-1]]| <-- 1-based: t[i] == array[i-1]
| node*  (8B) ---> [ Node[0]   | Node[1]   | ... | Node[2^k-1]]| <-- 24B/Node (coalesced hash)
| lastfree* (8B) | metatable* (8B) | gclist* (8B)              |
+--------------------------------------------------------------+
  * Ghi chú: Khi bảng rỗng, node* trỏ về một dummynode tĩnh duy nhất (0 byte cấp phát phụ).

[3] Mã hóa Lệnh 32-bit Register VM — Lua 5.4 (iABC format)
 31       24 23       16 15  14       7 6       0
+-----------+-----------+---+----------+---------+
|  C (8-bit)|  B (8-bit)| k | A (8-bit)| Op (7b) |
+-----------+-----------+---+----------+---------+
Ví dụ: `local c = a + b`  -->  OP_ADD  R(A), R(B), R(C)
  (1 lệnh duy nhất, 0 lệnh PUSH/POP so với 4 lệnh ở Stack VM)
```
:::

## 3. Register-Based VM Bytecode vs Stack VM

Năm 2005, Lua 5.0 trở thành một trong những ngôn ngữ kịch bản phổ biến đầu tiên chuyển từ **Stack VM** sang **Register-Based VM** — quyết định được chính nhóm thiết kế (Ierusalimschy, de Figueiredo, Celes) chứng minh giúp giảm số lệnh VM phải thực thi tới 30–50% so với Stack VM tương đương.

Trong Stack VM (như JVM, CPython truyền thống, WebAssembly), phép toán `c = a + b` cần 4 lệnh riêng biệt (`LOAD a`, `LOAD b`, `ADD`, `STORE c`), kéo theo 4 lần giải mã opcode và 4 nhánh nhảy gián tiếp (indirect branch misprediction trong vòng lặp dispatch). Ngược lại, trong **Register VM** của Lua 5.4 và Luau, tập thanh ghi ảo `R(0)..R(255)` thực chất là cửa sổ trượt trên mảng `TValue` của Lua stack (`base` pointer trong `CallInfo`). Lệnh `ADD R(2), R(0), R(1)` chỉ tốn **1 lần dispatch** để đọc trực tiếp `base[0]` và `base[1]` rồi ghi vào `base[2]`. Nhờ đó, bộ đếm chương trình `pc` tăng ít hơn và áp lực nhánh đoán sai trên CPU giảm mạnh.

Sự khác biệt giữa bytecode Lua 5.4 và Luau thể hiện rõ triết lý tối ưu hóa:
- **Lua 5.4**: Trình biên dịch **1 lượt (one-pass)** sinh bytecode trực tiếp từ parser mà không tạo AST hay IR trung gian, giúp thời gian biên dịch cực nhanh và kích thước nhị phân C dưới 300 KB. Các lệnh đều đúng 32 bit (`OP_ADD`, `OP_ADDI` cộng hằng số nguyên nhỏ ngay trong lệnh, `OP_GETFIELD` cho khóa chuỗi hằng).
- **Luau**: Trình biên dịch đầy đủ nhiều pha (AST → tối ưu `-O2`: constant folding, local function inlining, loop unrolling → sinh bytecode 32-bit kèm **từ phụ `aux` 32-bit** cho các lệnh cần slot inline cache như `GETTABLEKS`, `SETTABLEKS`, `NAMECALL`, `GETIMPORT`). Vòng lặp thực thi của Luau dùng bảng nhảy tính toán (**computed goto / direct threading** và gần đây là trình thông dịch sinh bằng C++ tail-call `[[clang::musttail]]`) để tối đa hóa tỷ lệ đoán nhánh đúng của CPU.

```text
-- So sánh Bytecode cho hàm: local function dot(ax, ay, bx, by) return ax*bx + ay*by end

[Lua 5.4 luac -l] (4 lệnh, không cần inline cache vì biến cục bộ nằm trên thanh ghi)
  1  MUL     R4  R0  R2    ; R4 = ax * bx
  2  MUL     R5  R1  R3    ; R5 = ay * by
  3  ADD     R4  R4  R5    ; R4 = R4 + R5
  4  RETURN1 R4            ; return R4

[Luau --compile=text -O2] (với chú thích --!native và kiểu number, hạ thấp xuống x86-64/ARM64)
  ; VM Bytecode tương đương 4 lệnh MUL/MUL/ADD/RETURN
  ; Nhưng với --!native, Luau Codegen sinh trực tiếp mã máy x86-64:
  ;   check_tag_number(R0..R3) -> fallback_to_vm nếu sai kiểu
  ;   vmovsd  xmm0, [base + 0]
  ;   vmulsd  xmm0, xmm0, [base + 32]
  ;   vmovsd  xmm1, [base + 16]
  ;   vfmadd231sd xmm0, xmm1, [base + 48]   ; FMA đơn chu kỳ CPU!
```

## 4. Pipeline Biên dịch: Lua 5.4 Interpreter vs Luau Native Codegen vs LuaJIT

Vào năm 2026, ba nhánh thực thi phổ biến nhất của họ Lua đại diện cho ba chiến lược biên dịch hoàn toàn khác biệt:

1. **PUC-Rio Lua 5.4 (Pure Register Interpreter)**: Không JIT, không đòi hỏi vùng bộ nhớ có quyền thực thi `RWX` (chạy được trên mọi nền tảng khóa W^X như iOS, console PlayStation/Nintendo Switch, vi điều khiển). Đạt hiệu năng ổn định, khởi động tức thì, nhưng nút thắt là vòng lặp dispatch và kiểm tra thẻ kiểu mỗi phép toán.
2. **Luau Native Codegen (`--!native`)**: Thay vì viết một Tracing JIT phức tạp khó kiểm soát bảo mật và tốn RAM biên dịch động cho hàng nghìn script sandbox, Luau xây dựng một **method-based AOT/JIT compiler** biên dịch từng hàm có chú thích `--!native` từ Luau Bytecode → **Luau IR** (SSA trung gian có tối ưu loại bỏ kiểm tra kiểu dư thừa, loại bỏ kiểm tra biên mảng, cấp phát thanh ghi phần cứng) → mã máy **x86-64** và **ARM64**. Điểm mạnh vượt trội là thời gian biên dịch cực thấp (mili-giây), bộ nhớ mã máy gọn, hỗ trợ trực tiếp toán tử SIMD cho `vector` và thao tác không-box trên `buffer`. Khi gặp thao tác động chưa hỗ trợ (như gọi metamethod phức tạp), mã máy gọi thẳng hàm trợ giúp C++ của VM rồi quay lại luồng native.
3. **LuaJIT 2.1 (Tracing JIT + DynASM Interpreter)**: Đứng đầu tuyệt đối về tốc độ vòng lặp thuần túy nhờ trình thông dịch viết tay bằng hợp ngữ kết hợp **Trace Compiler** ghi lại đường nóng (hot loop) thành IR SSA rồi biên dịch sang mã máy loại bỏ gần hết chi phí kiểm tra kiểu. Điểm yếu là tính mong manh của Tracing JIT khi gặp nhánh rẽ hỗn loạn hoặc hàm **NYI** (gây trace abort), sẽ được phân tích sâu ở Chương 6.

## 5. Quản lý Bộ nhớ & Garbage Collector Internals

Cả Lua 5.4 và Luau đều dùng **Tracing Garbage Collector không di chuyển đối tượng (non-moving)** để con trỏ `GCObject*` không bao giờ thay đổi địa chỉ (giữ đơn giản tối đa cho C API). Tuy nhiên, kiến trúc thu gom đã tiến hóa mạnh:

- **Lua 5.4 Dual-Mode GC (`collectgarbage("incremental")` & `collectgarbage("generational")`)**:
  - *Chế độ Incremental (Tri-Color Mark-and-Sweep)*: Chia chu kỳ đánh dấu thành các bước nhỏ xen kẽ với phép cấp phát để giới hạn độ trễ dừng (pause time). Duy trì bất biến ba màu (Trắng = chưa thăm, Xám = đã thăm nhưng con chưa xong, Đen = đã thăm xong) thông qua hai loại **write barrier**: *forward barrier* (`luaC_barrier`, chuyển con trắng sang xám) cho các đối tượng chung và *backward barrier* (`luaC_barrierback`, lùi bảng đen về xám đưa vào `grayagain`) riêng cho `Table` — vì bảng thường bị đột biến nhiều lần liên tiếp nên lùi bảng tránh kích hoạt barrier lặp lại.
  - *Chế độ Generational (mới hoàn thiện từ Lua 5.4)*: Phân tuổi đối tượng qua các trạng thái `G_NEW` → `G_SURVIVAL` → `G_OLD` và giữ danh sách `allgc`/`old1`/`reallyold`. Chu kỳ **Minor Collection** chỉ quét các đối tượng mới sinh và tập nhớ (remembered set) các bảng cũ bị ghi trỏ vào đối tượng mới, giảm đột biến thời gian thu gom cho kịch bản tạo nhiều bảng ngắn hạn (tạm). Khi dung lượng vùng cũ vượt ngưỡng `majormul`, GC chuyển sang **Major Collection** toàn phần.
- **Luau Incremental GC + Page-Based Arena Allocator**:
  Luau loại bỏ chế độ Generational (vì đánh đổi độ phức tạp write barrier và bộ nhớ phụ khi chạy đa sandbox) và tập trung tối ưu cực độ cho **Incremental Mark-and-Sweep** kết hợp **bộ cấp phát phân trang theo lớp kích thước (segregated page allocator)**:
  - Thay vì gọi `malloc()` của hệ điều hành cho từng `Table` hay `TString` rời rạc, Luau cấp phát theo trang bộ nhớ (page, ví dụ 16 KB) chia sẵn các block cùng kích thước.
  - Pha **Sweep** duyệt tuyến tính từng trang bộ nhớ liên tục theo địa chỉ vật lý thay vì nhảy cóc theo danh sách liên kết `GCObject->next` (pointer chasing), tăng tốc độ dọn rác lên nhiều lần nhờ tận dụng **hardware prefetcher** và giảm mạnh cache miss.
  - Đồng thời, mỗi trang gắn chỉ số `memcat` (memory category) giúp hệ thống kế toán chính xác lượng RAM từng script/sandbox tiêu thụ với chi phí $O(1)$ để áp hạn mức (memory quota) và ngăn tấn công cạn bộ nhớ (OOM DoS).

```c
// Minh họa quy tắc Write Barrier trong Lua 5.4 C Internals (lgc.h)
// Khi ghi một giá trị v (có thể là Trắng) vào bảng t (đang là Đen):
#define luaC_barrierback(L, p, v) \
  { if (iscollectable(v) && isblack(p) && iswhite(gcvalue(v))) \
      luaC_barrierback_(L, p); }
// -> Lùi bảng p về Xám (đưa vào danh sách grayagain để quét lại ở pha atomic),
//    đảm bảo không bao giờ tồn tại cạnh Đen -> Trắng làm mất đối tượng sống.
```
