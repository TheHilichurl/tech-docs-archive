# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để làm chủ hiệu năng và bộ nhớ trong Haskell, lập trình viên không thể chỉ suy nghĩ ở tầng cú pháp bề mặt. Vì Haskell là ngôn ngữ đánh giá lười (non-strict), thứ tự viết mã không đồng nhất với thứ tự thực thi trên CPU, và một biến kiểu `Int` đơn giản chưa chắc đã là một số nguyên 64-bit nằm trên thanh ghi. Chương này giải phẫu toàn bộ đường ống biên dịch của **GHC (Glasgow Haskell Compiler)**, bố cục bộ nhớ của **STG Machine**, cơ chế cập nhật Thunk/Blackhole và kiến trúc bộ thu gom rác (GC) thế hệ của GHC RTS.

## 1. Đường ống Biên dịch GHC: Từ Haskell tới Mã Máy

GHC không dịch trực tiếp Haskell sang LLVM hay Assembly. Nó đi qua nhiều ngôn ngữ trung gian (IR) được thiết kế chuyên biệt cho tối ưu hóa hàm thuần khiết và đánh giá lười:

```text
  Haskell Source (.hs)
         │  [Parser + Renamer + OutsideIn(X) Typechecker]
         ▼
  HsSyn (Typed AST + Evidence / Typeclass Constraints)
         │  [Desugarer]
         ▼
  Core (System FC: ~10 constructors, explicit types & coercions)
         │  [Core-to-Core Simplifier: Inlining, Float-out, Rewrite Rules,
         │   Demand/Strictness Analyzer, Worker/Wrapper, SpecConstr]
         ▼
  STG (Spineless Tagless G-Machine: explicit closures, arity, live vars)
         │  [CodeGen: layout closures, update frames, stack checks, heap checks]
         ▼
  Cmm (C--: low-level portable assembly + GC safe points + tail calls)
         │
         ├──► Native Code Generator (NCG: x86_64, AArch64, LoongArch, RISC-V)
         ├──► LLVM Backend (-fllvm: SIMD, vòng lặp số học nặng)
         └──► JavaScript / WebAssembly Backends (tích hợp chính thức từ GHC 9.6–9.12)
```

Hai bước biến đổi mang tính sống còn đối với tốc độ chương trình diễn ra ở pha **Core-to-Core**:
- **Demand Analysis (Phân tích độ chặt)**: GHC tự động chứng minh một hàm chắc chắn sẽ đánh giá đối số `x` trong mọi nhánh thực thi (strict in `x`), từ đó đánh dấu đối số là chặt mà không cần lập trình viên phải viết `!` thủ công.
- **Worker/Wrapper Transformation**: Nếu hàm `sumTo :: Int -> Int` chặt theo đối số và trả về `Int`, GHC tách nó thành một hàm vỏ `sumTo` (mở hộp `I# n#`, gọi hàm lõi, đóng hộp kết quả) và một hàm lõi nội bộ `$wsumTo :: Int# -> Int#` chạy hoàn toàn trên thanh ghi CPU với vòng lặp đệ quy đuôi (tail call) không cấp phát một byte heap nào!

## 2. Bố cục Heap Closure, Info Table & Pointer Tagging

Trong **Spineless Tagless G-machine (STG)**, mọi đối tượng đóng hộp (boxed) sống trên Heap — dù là giá trị dữ liệu (`CONSTR`), hàm (`FUN`), hàm áp dụng từng phần (`PAP`), hay biểu thức chưa tính (`THUNK`) — đều tuân theo một bố cục thống nhất gọi là **Heap Closure**:

```text
               ┌──────────────────────────────────────────────────┐
               │  Entry Code (mã máy thực thi khi eval closure)   │
  InfoPtr ───► ├──────────────────────────────────────────────────┤ ◄── TABLES_NEXT_TO_CODE
               │  Info Table (nằm NGAY TRƯỚC Entry Code ở RAM):   │
               │   - Layout bitmap (số pointer vs non-pointer)    │
               │   - Closure Type (CONSTR, THUNK, FUN, PAP, IND)  │
               │   - SRT / Arity / Debug IPE metadata             │
               └──────────────────────────────────────────────────┘
                         ▲
                         │ (con trỏ 64-bit, 8-byte aligned)
  Heap Object: ┌─────────┴──────────┬──────────────┬──────────────┐
               │ Info Table Pointer │ Payload Ptrs │ Non-Ptr Data │
               │     (1 word)       │ (GC quét)    │ (GC bỏ qua)  │
               └────────────────────┴──────────────┴──────────────┘
               └────── Header ──────┴───────── Payload ───────────┘

  Tagged Pointer (64-bit):
  [ 61-bit địa chỉ 8-byte aligned ][ 3-bit Tag ]
    Tag == 000 : Chưa biết (có thể là THUNK chưa đánh giá → phải nhảy vào Entry Code)
    Tag == 001..111 : ĐÃ LÀ WHNF (Constructor thứ 1..7) → Đọc thẳng Payload, KHÔNG nhảy!
```

Hai tối ưu hóa kiến trúc nền tảng nằm ngay trong sơ đồ trên:
1. **Tables Next To Code (TNTC)**: Thay vì lưu hai con trỏ riêng (một trỏ tới descriptor cho GC, một trỏ tới hàm entry code), GHC đặt cấu trúc `Info Table` nằm liền kề ngay phía dưới địa chỉ bắt đầu của `Entry Code`. Nhờ đó header của mọi đối tượng trên Heap chỉ tốn đúng **1 word (8 byte)** thay vì 2 word, tiết kiệm hàng chục phần trăm bộ nhớ.
2. **Dynamic Pointer Tagging**: Vì mọi closure trên kiến trúc 64-bit đều căn chỉnh theo bội số 8 byte, 3 bit thấp nhất của con trỏ luôn bằng `0`. STG tận dụng 3 bit này để mã hóa trực tiếp chỉ số constructor (từ 1 đến 7) hoặc arity của hàm. Khi một biểu thức `case xs of [] -> ...; (y:ys) -> ...` kiểm tra con trỏ `xs`, CPU chỉ cần kiểm tra 3 bit thấp (`and rax, 7`): nếu là `1` (`[]`) hoặc `2` (`(:)`), nó rẽ nhánh thẳng và đọc payload mà **không phải nhảy gián tiếp (indirect jump) vào entry code** — tránh hoàn toàn lỗi dự đoán nhánh (branch misprediction) trên CPU hiện đại.

Lưu ý về **Payload Ordering**: GHC luôn sắp xếp tất cả các trường con trỏ (pointer fields) lên trước, và tất cả các trường nguyên thủy không con trỏ (non-pointer fields như `Int#`, `Double#`) ra sau cùng. Nhờ quy ước này, bộ thu gom rác chỉ cần đọc hai số nguyên `ptrs` và `nptrs` trong `Info Table` để biết chính xác bao nhiêu word đầu tiên phải quét, không cần duyệt bitmap phức tạp cho các closure thông thường.

## 3. Cơ chế Đánh giá Thunk, Update Frames & Blackholing

Khi chương trình tạo một biểu thức lười `let z = expensive x y`, STG **không tính `expensive`**; nó cấp phát một closure kiểu `THUNK` trên Heap chứa con trỏ info-table của biểu thức đó cùng các biến tự do (`x`, `y`).

Khi một nơi nào đó thực sự cần giá trị của `z` (chẳng hạn chạm lệnh `case z of ...`), tiến trình diễn ra qua 4 bước nghiêm ngặt:
1. **Enter Thunk & Push Update Frame**: Mã entry của `THUNK` đẩy một **Update Frame** (chứa địa chỉ gốc của thunk `z`) lên **STG Stack**.
2. **Blackholing (Ghi đè `BLACKHOLE`)**: RTS ghi đè `Info Pointer` của thunk `z` thành `stg_BLACKHOLE_info` (lười hoặc tức thời tùy cờ `-feager-blackholing`). Thao tác này phục vụ hai mục đích sống còn:
   - Ngăn rò rỉ bộ nhớ từ các biến tự do `x`, `y` không còn cần thiết sau khi bước vào tính toán.
   - Chặn vòng lặp phụ thuộc tuần hoàn (ví dụ `let x = x + 1 in x`): nếu cùng luồng quay lại đánh giá `z` và thấy `BLACKHOLE`, RTS phát hiện ngay lỗi `<<loop>>`. Nếu một **luồng khác** trên nhân CPU khác chạm phải `BLACKHOLE`, nó sẽ tự động treo mình vào hàng đợi chờ luồng đầu tính xong thay vì tốn CPU tính trùng lặp công việc!
3. **Evaluate Body**: Thân biểu thức được tính ra kết quả ở dạng WHNF (ví dụ một đối tượng `I# 42`).
4. **Update & Indirection (`IND`)**: Khi gặp `Update Frame` trên stack, RTS ghi đè lên ô nhớ cũ của `z` một closure loại **`IND` (Indirection)** trỏ tới `I# 42`. Mọi lần truy cập `z` về sau chỉ việc theo con trỏ tới giá trị đã tính (tính chất chia sẻ — *call-by-need*). Trong chu kỳ GC kế tiếp, bộ thu gom rác sẽ "bẻ thẳng" mọi tham chiếu trỏ qua `IND` trực tiếp vào `I# 42` và giải phóng hoàn toàn ô nhớ `IND`.

```haskell
{-# LANGUAGE GHC2024 #-}
{-# LANGUAGE MagicHash #-}
{-# LANGUAGE UnboxedTuples #-}

module RuntimeLayoutDemo where

import GHC.Exts (Int(..), Int#, (+#), (-#))

-- Phiên bản Boxed lười: nếu không tối ưu, mỗi lần cộng cấp phát thunk trên Heap
-- Ở mức -O2, Demand Analyzer biến đổi thành Worker/Wrapper như hàm dưới
sumBoxed :: Int -> Int -> Int
sumBoxed !acc 0 = acc
sumBoxed !acc n = sumBoxed (acc + n) (n - 1)

-- Biểu diễn tương đương sau pha Worker/Wrapper ở tầng STG:
-- Trả về Unboxed Tuple (# Int#, Int# #) trực tiếp qua thanh ghi (RAX, RBX), 0 byte Heap!
sumAndCountWorker :: Int# -> Int# -> Int# -> (# Int#, Int# #)
sumAndCountWorker acc cnt 0# = (# acc, cnt #)
sumAndCountWorker acc cnt n  =
  sumAndCountWorker (acc +# n) (cnt +# 1#) (n -# 1#)

sumAndCount :: Int -> (Int, Int)
sumAndCount (I# n) =
  case sumAndCountWorker 0# 0# n of
    (# s, c #) -> (I# s, I# c)
```

## 4. STG Stack trên Heap, Nursery Allocation & Bộ thu gom rác (GC)

Khác hoàn toàn với C, C++ hay Rust — nơi mỗi luồng hệ điều hành cố định một vùng Call Stack 1–8 MB trong không gian địa chỉ tuyến tính — **GHC không dùng C call stack để chạy mã Haskell**. Thay vào đó, mỗi luồng nhẹ Haskell (`TSO` — Thread State Object) sở hữu một **STG Stack nằm ngay trên Heap**, bắt đầu chỉ khoảng **1 KB** (128 word) và tự động mở rộng theo từng khối (stack chunks) khi đệ quy sâu, rồi thu hẹp lại khi thoát đệ quy. Nhờ vậy, một ứng dụng Haskell có thể tạo hàng triệu luồng đồng thời mà không cạn không gian địa chỉ ảo, còn C stack chỉ dùng khi gọi sang RTS hoặc hàm C FFI.

Do mô hình thuần hàm bất biến tạo ra lượng đối tượng tồn tại cực ngắn khổng lồ (allocation rate dễ dàng đạt 1–5 GB/giây trên mỗi lõi CPU), bộ cấp phát và GC của GHC được tối ưu cực đoan cho kịch bản này:
- **Bump-Pointer Allocation trong Nursery (Gen 0)**: Mỗi nhân xử lý (`Capability`) sở hữu riêng một vùng nhớ **Nursery** cục bộ (mặc định 1 MB hoặc tinh chỉnh qua `+RTS -A16m` để khớp L3 cache). Cấp phát một closure mới chỉ tốn **tăng thanh ghi `Hp` (Heap Pointer)** và kiểm tra vượt trần `HpLim` — không cần lock, không cần duyệt free-list, chỉ mất 3–5 lệnh máy!
- **Generational Copying GC**: Khi Nursery đầy, Minor GC chỉ sao chép những đối tượng *còn sống* (thường chỉ 1–5% tổng số đối tượng vừa sinh) sang thế hệ kế tiếp rồi reset `Hp` về đầu Nursery. Chi phí Minor GC tỷ lệ thuận với lượng dữ liệu *còn sống*, **không phụ thuộc lượng rác đã tạo**.
- **Non-Moving Concurrent GC (`+RTS --nonmoving-gc`)**: Với các máy chủ có bộ nhớ sống (live heap) nhiều gigabyte, Major GC kiểu copying truyền thống có thể gây độ trễ dừng thế giới (Stop-the-World pause) hàng trăm mili-giây. Từ GHC 8.10 và trưởng thành mạnh mẽ ở **GHC 9.10/9.12**, cờ `--nonmoving-gc` chuyển thế hệ cũ (Old Gen) sang thuật toán **Concurrent Mark-Sweep** (dựa trên thuật toán Ueno-Ohori kết hợp Snapshot-at-the-Beginning write barrier), cắt giảm mạnh đuôi độ trễ p99 với đánh đổi tăng nhẹ tiêu thụ RAM và chi phí barrier.
- **Compact Regions (`ghc-compact`)**: Với dữ liệu đọc nhiều, bất biến và sống lâu (như từ điển, cây chỉ mục hàng gigabyte), lập trình viên có thể đóng gói chúng vào một `Compact a` liền kề; GC đánh dấu toàn bộ vùng nhớ này trong thời gian $O(1)$ mà không bao giờ phải quét từng con trỏ bên trong.

```text
  GHC RTS Memory Topology (với +RTS -N4 -A4m --nonmoving-gc):
  ┌──────────────────┐  ┌──────────────────┐   ┌───────────────────────────────┐
  │ Capability 0     │  │ Capability 1..3  │   │ Old Generation (Shared Heap)  │
  │ [Nursery: 4 MB]  │  │ [Nursery: 4 MB]  │   │  - Mark-Sweep Segments (32KB) │
  │  Hp ──► bump O(1)│  │  Hp ──► bump O(1)│   │  - Pinned Blocks (4KB chunks) │
  │  [Local RunQueue]│  │  [Local RunQueue]│   │  - Compact Regions (No Scan!) │
  └────────┬─────────┘  └────────┬─────────┘   └───────────────▲───────────────┘
           └────────── Minor Copying GC (promote live) ────────┘
```

:::concept Spineless Tagless G-Machine (STG), Pointer Tagging và Blackholing
Tên gọi **"Spineless Tagless G-Machine"** phản ánh trực tiếp ba quyết định kiến trúc kinh điển từ luận án của Simon Peyton Jones:
1. **Spineless (Không xương sống)**: Các máy đánh giá đồ thị (Graph Reduction) đời đầu dựng "xương sống" của cây ứng dụng hàm ngay trên Heap rồi sửa đổi nó. STG giữ các đối số hàm ngay trên **STG Stack** và thanh ghi CPU, chỉ tạo closure trên Heap khi thực sự cần trì hoãn đánh giá (Thunk) hoặc trả về dữ liệu (Constr/PAP).
2. **Tagless (Không tag kiểu phân nhánh ngoài)**: Về nguyên lý thiết kế, mọi đối tượng tự biết cách tự đánh giá bằng con trỏ `Entry Code` của chính nó (`enter` trực tiếp thay vì kiểm tra tag switch-case bên ngoài). Sau này, kỹ thuật **Dynamic Pointer Tagging** được bổ sung ở 3 bit thấp của con trỏ để tối ưu hóa kiến trúc dự đoán nhánh của CPU hiện đại, kết hợp lợi thế của cả hai thế giới.
3. **Blackholing & Space Safety**: Nếu không ghi đè thunk thành `BLACKHOLE` khi bắt đầu đánh giá, thunk cũ vẫn giữ chặt con trỏ tới các biến tự do ban đầu (như toàn bộ danh sách đầu vào), ngăn GC thu hồi chúng ngay cả khi hàm đang đi tới cuối danh sách. Blackholing vừa đảm bảo an toàn không gian, vừa biến cơ chế đánh giá lười thành một giao thức đồng bộ hóa ngầm không cần lock tường minh khi nhiều luồng cùng chia sẻ một cấu trúc dữ liệu thuần hàm.
:::

Hiểu rõ vòng đời của Closure, Pointer Tagging, Worker/Wrapper và Nursery GC là chìa khóa giải thích tại sao mã Haskell viết chuẩn có thể chạy sát tốc độ C/Rust, nhưng chỉ cần vô tình phá vỡ độ chặt hoặc để lọt một dây thunk không mong muốn thì mức dùng RAM sẽ bùng nổ theo cấp số nhân.
