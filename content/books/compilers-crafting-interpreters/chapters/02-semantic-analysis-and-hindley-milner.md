# Chương 2: Phân tích Ngữ nghĩa, Upvalue Closure & Suy luận Kiểu Hindley–Milner

Sau Chương 1, Frontend đã nắm trong tay một cây AST sạch sẽ về mặt cú pháp. Nhưng cú pháp đúng không đồng nghĩa với chương trình hợp lệ. Đoạn mã `let y = x + "abc";` hoàn toàn đúng văn phạm biểu thức, nhưng lại vô nghĩa nếu `x` chưa từng được khai báo, hoặc phép `+` không áp dụng cho số nguyên và chuỗi. **Phân tích Ngữ nghĩa (Semantic Analysis)** biến cây AST vô tri thành đồ thị ngữ nghĩa đã chốt chặt hai nền móng: **từng tên biến trỏ về chính xác ô nhớ/khai báo nào (Name Resolution & Closure Capture)** và **mỗi biểu thức mang kiểu dữ liệu tĩnh nào (Type Checking & Type Inference)**.

---

## 1. Phạm vi Từ vựng, Bảng Ký hiệu & Phân giải Tên (Name Resolution)

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong phần lớn ngôn ngữ hiện đại (C, Rust, Python, JS, Lua), ý nghĩa của một biến được quyết định bởi **vị trí văn bản nơi hàm/khối được viết** (**Lexical / Static Scoping**), chứ không phải nơi hàm được gọi lúc chạy (**Dynamic Scoping**). Khi có nhiều khối lồng nhau cùng dùng lại một tên biến `x` (**Shadowing**), trình biên dịch phải tách biệt rạch ròi từng định nghĩa `x` và gắn mỗi lần tham chiếu vào đúng định danh duy nhất mà không nhầm lẫn.

### Lớp 2 — Giải phẫu Cơ chế: Scope Stack, Two-Pass Resolution & Tọa độ `(depth, slot)`

Ở cấp cài đặt trình biên dịch, **Bảng Ký hiệu (Symbol Table)** không phải một bảng băm đơn lẻ toàn cục, mà là một **Ngăn xếp Phạm vi (Scope Stack)** mọc lên khi bước vào `{ ... }` (`beginScope()`) và thu hồi khi thoát (`endScope()`).

Đối với ngôn ngữ biên dịch ra Bytecode hoặc Stack Frame như C hoặc `clox`, toàn bộ biến cục bộ trong một hàm có thể đánh số thành chỉ số khe trên ngăn xếp (`local slot: 0, 1, 2...`). Khi trình phân tích đi qua hai biến cùng tên trong hai khối nối tiếp hoặc lồng nhau, nó đẩy `Local { sym_id, depth, slot }` vào mảng phẳng:

```text
  Mã nguồn:                          Mảng Local Slots trong Compiler (quét ngược từ cuối lên!):
  fn outer() {                       idx | sym_id | depth | status
    let a = 10;     // depth 1       ----+--------+-------+-----------
    {                                 [0]|   "a"  |   1   | initialized
      let a = 20;   // depth 2        [1]|   "a"  |   2   | initialized  <-- quét ngược chạm [1] trước!
      print(a);     // -> slot [1]!   (Sau dấu '}' của block, pop mọi entry có depth == 2!)
    }
    print(a);       // -> slot [0]!
  }
```

Cơ chế tìm kiếm biến cục bộ chỉ đơn giản là **quét ngược từ đỉnh mảng `locals[]` về đáy**: phần tử đầu tiên khớp `sym_id` luôn là khai báo nằm ở phạm vi trong cùng gần nhất! Hơn nữa, ngay khi đánh dấu `let x = x + 1;`, bằng cách giữ biến `x` mới ở trạng thái `depth = -1 (uninitialized)` trong khi phân giải vế phải `x + 1`, trình biên dịch dễ dàng bắt lỗi kinh điển *"không thể đọc biến cục bộ trong chính bộ khởi tạo của nó"* hoặc giải quyết `let x = x_ngoài + 1;` bằng cách bỏ qua khe đang đánh dấu chưa khởi tạo.

Đối với hàm gọi đệ quy tương hỗ (*mutual recursion*: `fn even(n) { odd(n-1) }` và `fn odd(n) { even(n-1) }`) hoặc các trường `struct` tham chiếu chéo, trình phân giải một lượt (*single-pass*) sẽ báo lỗi chưa tìm thấy `odd`. Giải pháp chuẩn là **Two-Pass Resolution**:
- **Lượt 1 (Declaration Pass):** Thu thập toàn bộ chữ ký hàm, kiểu `struct`/`enum` ở cấp module vào bảng ký hiệu của phạm vi hiện tại trước.
- **Lượt 2 (Body Resolution Pass):** Đi vào phân giải thân từng hàm với đầy đủ bảng ký hiệu đã biết ở lượt 1.

:::concept Bẫy Khởi tạo Thẩm thấu & Temporal Dead Zone (TDZ)
Trong các ngôn ngữ có *Hoisting* như JavaScript (`let`/`const`) hoặc ngôn ngữ hàm có `let rec`, nếu hàm `f` bên trong khối gọi biến `x` khai báo phía dưới cùng khối (`let x = ...`), Name Resolver phải giữ ranh giới khởi tạo rõ ràng:
- **Lexical Binding trước khởi tạo (TDZ):** Biến `x` đã chiếm vị trí trong bảng ký hiệu của khối (che khuất `x` bên ngoài), nhưng mang cờ `UNINITIALIZED` cho tới dòng gán trị thực sự, ngăn ngừa đọc phải giá trị rác hoặc `undefined` âm thầm.
- **Dùng chỉ số khoảng cách `(depth, slot)` vs `SymbolDefId`:** Các máy ảo tối giản phân giải biến thành chỉ số khe tĩnh trong khung hàm hiện tại; các compiler tối ưu SSA gán thẳng cho mỗi khai báo một định danh toàn cục duy nhất `DefId(u32)` ngay ở pha này, triệt tiêu hoàn toàn bước tìm kiếm chuỗi ở các pha sau.
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong trình biên dịch quy mô lớn có **Biên dịch Tăng dần (Incremental Compilation)** cho IDE năm 2026 (`rust-analyzer`, `TypeScript`, `Swift`), một thay đổi nhỏ trong thân hàm `foo()` không được phép làm mất hiệu lực phân giải tên của cả dự án. Vì thế, thay vì dùng bảng ký hiệu toàn cục biến đổi tại chỗ (mutable scope stack duy nhất), các compiler hiện đại xây dựng **Immutable Scope Trees (Cây Phạm vi Bất biến)** riêng cho từng tệp/hàm: sửa nội dung bên trong hàm `foo()` chỉ tạo lại cây phạm vi cục bộ của `foo()`, giữ nguyên chữ ký public của module trong bộ nhớ đệm (memoization query engine như **Salsa**).

---

## 2. Bao đóng Từ vựng (Lexical Closures): Open/Closed Upvalues vs Flat Closures

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong ngôn ngữ có hàm hạng nhất (First-Class Functions), một hàm con có thể đọc hoặc thậm chí thay đổi biến cục bộ của hàm cha bao quanh nó — và hàm cha có thể `return` hàm con đó ra ngoài rồi thoát khỏi Call Stack:

```javascript
function makeCounter(start) {
    let count = start;
    return function inc() {
        count = count + 1;
        return count;
    };
}
const c = makeCounter(10);
print(c()); // 11 — khung ngăn xếp của makeCounter() ĐÃ BỊ XÓA TỪ LÂU!
print(c()); // 12
```

Đây chính là bài toán cốt lõi của **Lexical Closure (Bao đóng Từ vựng)**: biến `count` ban đầu nằm trên Call Stack của `makeCounter()`, nhưng vòng đời của nó lại sống lâu hơn khung ngăn xếp của `makeCounter()`. Nếu ta cấp phát `count` lên Heap ngay từ đầu cho mọi biến cục bộ (như Python hay các trình thông dịch cây ngây thơ), tốc độ mọi phép tính cộng trừ biến thường bị chậm đi đáng kể vì mất cục bộ bộ nhớ đệm Stack và tăng gánh nặng cho GC. Làm thế nào để các biến thường vẫn chạy ở tốc độ Stack 100%, trong khi chỉ những biến thực sự bị bắt giữ mới sống sót qua lệnh `return`?

### Lớp 2 — Giải phẫu Cơ chế: Upvalue (Lua / `clox`) vs Flat Closures

Hai kiến trúc sản xuất kinh điển giải quyết bài toán này là **Open/Closed Upvalues** (Lua, Crafting Interpreters `clox`) và **Flat Closure Environment** (Go, Rust, OCaml, V8 Contexts):

#### Kiến trúc A — Open & Closed Upvalues (Chia sẻ Tham chiếu Khả biến Tốc độ Stack)

Mỗi biến bị hàm con bắt giữ được đại diện bởi một đối tượng nhỏ gọi là **`ObjUpvalue`**:

```c
typedef struct ObjUpvalue {
    ObjHeader header;
    Value *location;           // Trỏ TỚI ĐÚNG khe stack (Open) HOẶC trỏ tới &closed (Closed)!
    Value  closed;             // Vùng đệm lưu giá trị khi biến thoát khỏi stack
    struct ObjUpvalue *next;   // Danh sách liên kết các Open Upvalue sắp xếp theo địa chỉ stack
} ObjUpvalue;
```

Hãy theo dõi vòng đời 2 pha tuyệt đẹp của một `ObjUpvalue`:

```text
  [Pha 1: Open Upvalue — Khi makeCounter() vẫn đang chạy trên Stack]
  VM Stack:  [ ... | start=10 | count=10 | ... ]
                                  ^
                                  |  location
  Open Upvalues List ----> [ObjUpvalue { location = &stack[count], closed = nil }]
                                  ^
  Closure inc() { upvalues[0] ---/ }
  => Mọi lệnh đọc/ghi OP_GET_UPVALUE / OP_SET_UPVALUE đều *location trực tiếp trên Stack!
     Nếu hai hàm con cùng bắt giữ 'count', chúng DÙNG CHUNG đúng 1 ObjUpvalue (nhờ tìm trong danh sách liên kết)!

  [Pha 2: Close Upvalue — Ngay khoảnh khắc makeCounter() sắp POP Stack Frame]
  1. VM gọi closeUpvalues(frame_base) duyệt phần đầu danh sách Open Upvalues có location >= frame_base.
  2. Chép giá trị từ stack vào nội tại ObjUpvalue:  uv->closed = *(uv->location);
  3. Đổi con trỏ về chính mình:                   uv->location = &uv->closed;
  4. Gỡ uv khỏi danh sách Open Upvalues -> Stack Frame của makeCounter() pop an toàn!
  => Sau khi đóng, *uv->location vẫn hoạt động y hệt không cần một lệnh if/else nào ở bytecode!
```

#### Kiến trúc B — Flat Closure Environments & Escape Analysis

Ở các ngôn ngữ biên dịch tĩnh ra mã máy hoặc tối ưu hóa bộ nhớ mạnh (Go, Rust, OCaml), một sai lầm chết người nếu dùng chuỗi môi trường liên kết (**Linked-Chain Environments** — nơi hàm con giữ nguyên con trỏ trỏ về toàn bộ khung Heap của hàm cha): **Space Leak**. Nếu hàm cha khai báo `let big_buf = malloc(100_MB); let x = 1;` và hàm con chỉ dùng mỗi `x`, chuỗi liên kết cha–con sẽ vô tình giữ `big_buf` sống mãi không thể thu gom rác!

Thay vào đó, **Flat Closure** phân tích chính xác tập biến tự do (Free Variables) của từng closure lúc biên dịch và chỉ đóng gói đúng những biến bị bắt giữ vào một `struct` phẳng:
- Trong **Rust**, trình biên dịch biến mỗi closure thành một **struct ẩn danh** duy nhất chỉ chứa đúng các trường bị bắt giữ (lựa chọn tự động giữa `Fn` mượn `&T`, `FnMut` mượn `&mut T`, hay `FnOnce` chuyển quyền sở hữu `T`) -> **0 lần cấp phát Heap** nếu closure không thoát khỏi hàm!
- Trong **Go / JavaScript V8**, pha **Escape Analysis** phát hiện `count` bị bắt giữ và có khả năng sửa đổi (hoặc thoát phạm vi), nên thay vì đẩy `count` lên Stack rồi đóng lúc thoát, trình biên dịch **cấp phát riêng một ô nhỏ (Heap Cell / Box)** cho `count` ngay từ đầu và truyền con trỏ ô đó cho cả hàm cha lẫn các hàm con.

| Tiêu chí | Open/Closed Upvalues (`clox`, Lua 5.x) | Heap-Cell / Escaped Box (Go, Python Cell) | Rust / C++ Lambda Flat Struct |
| :--- | :--- | :--- | :--- |
| **Chi phí nếu biến KHÔNG bị capture** | 0 (chạy thuần trên Stack). | 0 (Escape Analysis giữ trên Stack). | 0 (struct không chứa biến). |
| **Chi phí khi ĐÃ bị capture** | Dùng con trỏ trực tiếp Stack khi chưa return; copy 1 lần lúc `closeUpvalues`. | Cấp phát Heap Cell 1 lần; mọi truy cập đều giải tham chiếu con trỏ `cell->val`. | Đóng gói giá trị hoặc tham chiếu trực tiếp vào struct (Stack nếu không escape). |
| **Chia sẻ biến thay đổi (`count++`)** | Tự động đồng bộ nhờ 1 `ObjUpvalue` chung. | Tự động đồng bộ nhờ chung con trỏ Heap Cell. | Rust dùng `&mut` (chỉ 1 chủ sở hữu tại 1 thời điểm); Go/JS cho phép nhiều con trỏ cùng sửa. |

### Lớp 3 — Đánh giá 2026 & Trade-offs

Kỹ thuật **Open/Closed Upvalues** của Lua/Crafting Interpreters vẫn là đỉnh cao của sự thanh lịch đối với máy ảo bytecode nhỏ gọn vì nó giữ trọn hiệu năng Stack và hỗ trợ closure lồng nhiều tầng mà không cần bộ phân tích Escape Analysis phức tạp lúc biên dịch. Tuy nhiên, trong các trình biên dịch JIT/AOT hiện đại năm 2026, **Flat Closure kết hợp Escape Analysis (SROA)** vượt trội hơn ở chỗ: một closure ngắn hạn như `arr.map(x => x + bias)` thường được nội tuyến hoàn toàn và bóc tách biến `bias` thẳng vào thanh ghi CPU, không cần cấp phát bất kỳ đối tượng closure hay `Upvalue` nào.

---

## 3. Hệ thống Kiểu: Soundness, Variance & Đa hình

### Lớp 1 — Bài toán & Trực giác Thực tế

Trước khi để bộ suy luận kiểu chạy tự động, ta cần hiểu hệ thống kiểu đang cố chứng minh điều gì. Mục tiêu tối thượng của một hệ thống kiểu tĩnh đúng đắn (**Type Soundness**) được Robin Milner đúc kết thành một câu nổi tiếng: *"Well-typed programs cannot go wrong"* — một chương trình đã vượt qua bộ kiểm tra kiểu tuyệt đối không bao giờ gặp lỗi kẹt vô nghĩa lúc chạy (như gọi hàm lên một con số nguyên, hay đọc trường `.name` từ một giá trị `double` như con trỏ!).

Về mặt toán học, Type Soundness dựa trên hai định lý cặp bài trùng (**Wright–Felleisen Syntactic Soundness**):
1. **Progress (Tiến triển):** Một biểu thức đã gõ kiểu hợp lệ hoặc đã là giá trị cuối cùng (`42`, `true`), hoặc chắc chắn có thể thực hiện một bước đánh giá tiếp theo mà không bị kẹt.
2. **Preservation / Subject Reduction (Bảo toàn kiểu):** Nếu biểu thức $e$ có kiểu $T$ và bước đánh giá biến $e \to e'$, thì $e'$ vẫn giữ đúng kiểu $T$ (hoặc kiểu con của $T$).

### Lớp 2 — Giải phẫu Cơ chế: Subtyping vs Parametric Polymorphism & Variance

Hai cơ chế tái sử dụng mã phổ biến nhất trong các ngôn ngữ lập trình thuộc về hai họ khác hẳn nhau:
- **Subtyping (Đa hình Bao hàm / Kế thừa `S <: T`):** Cho phép truyền một giá trị kiểu con `Cat` vào nơi yêu cầu kiểu cha `Animal` (mở rộng ra kiểu cấu trúc Record Subtyping trong TypeScript/Go).
- **Parametric Polymorphism (Đa hình Tham số `∀α. α -> α`):** Hàm/cấu trúc tổng quát viết theo tham số kiểu ẩn `α` giữ nguyên hoàn toàn cấu trúc kiểu từ đầu vào tới đầu ra (như `fn identity<T>(x: T) -> T` trong Rust, OCaml, Haskell).

Khi kết hợp hai thế giới này — cho kiểu tổng quát `Container<T>` đi chung với quan hệ kiểu con `Cat <: Animal` — một cái bẫy tử thần xuất hiện mang tên **Variance (Phương sai)**:

1. **Covariant (Đồng biến — giữ nguyên chiều `Cat <: Animal => ReadList<Cat> <: ReadList<Animal>`):** An toàn **CHỈ KHI** cấu trúc chỉ đọc (Read-Only / Producer). Nếu bạn chỉ đọc từ `ReadList<Cat>`, mọi phần tử lấy ra đều là `Cat`, nên chắc chắn cũng là `Animal`.
2. **Invariant (Bất biến — cấm thay thế lẫn nhau `MutVec<Cat>` KHÔNG PHẢI kiểu con của `MutVec<Animal>`):** Bắt buộc đối với cấu trúc cho phép cả đọc lẫn ghi! Hãy xem điều gì xảy ra nếu Java/C# từng cho phép mảng `Cat[]` đồng biến thành `Animal[]`:
   ```java
   // Lỗ hổng Variance kinh điển ở mảng Java/C# cũ:
   Cat[] cats = new Cat[1];
   Animal[] animals = cats;     // Hợp lệ ở compile-time do mảng đồng biến!
   animals[0] = new Dog();      // Biên dịch qua, nhưng Runtime ném ArrayStoreException!
   Cat c = cats[0];             // Nếu không kiểm tra lúc chạy, biến Cat sẽ trỏ vào Dog -> Hỏng bộ nhớ!
   ```
   Do đó mọi `Vec<T>`, `RefCell<T>`, `&mut T` trong Rust hay `List<T>` trong Java/C# đều bắt buộc **Invariant**.
3. **Contravariant (Nghịch biến — đảo ngược chiều `Cat <: Animal => (Animal -> R) <: (Cat -> R)`):** Trực giác ban đầu dễ khiến người mới giật mình, nhưng cực kỳ hợp lý: giả sử hàm `feed` yêu cầu truyền vào một callback kiểu `Handler<Cat>` (hàm chỉ hứa sẽ nhận vào một con `Cat`). Nếu bạn đưa cho nó một bác sĩ thú y đa năng kiểu `Handler<Animal>` (xử lý được *mọi* loài `Animal`), bác sĩ đó dư sức khám cho một con `Cat`! Ngược lại, đưa `Handler<Cat>` vào nơi đòi `Handler<Animal>` sẽ làm nổ chương trình nếu nơi đó truyền vào một con `Dog`.

```text
  Quy tắc Variance của Hàm (Function Subtyping Rule):
    S1 <: T1  (Tham số NGHỊCH BIẾN!)     T2 <: S2  (Giá trị trả về ĐỒNG BIẾN!)
    ---------------------------------------------------------------------------
                      (T1 -> T2)   <:   (S1 -> S2)
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Thực tế thiết kế ngôn ngữ năm 2026 cho thấy rõ sự phân hóa: **Subtyping** giúp thiết kế hướng đối tượng và cấu trúc JSON/UI (TypeScript) linh hoạt tự nhiên, nhưng nó là "kẻ thù" của suy luận kiểu toàn cục (Global Type Inference) vì phép hợp nhất kiểu biến thành bất đẳng thức ràng buộc $\alpha \le \beta$ cực kỳ khó giải gọn. Ngược lại, các ngôn ngữ ưu tiên suy luận kiểu sạch sẽ và tối ưu hóa không hộp (Rust, OCaml, Haskell, Gleam) từ chối Subtyping dữ liệu (hoặc giới hạn chặt trong Lifetime Subtyping `'static <: 'a`) để giữ nguyên sức mạnh của **Hindley–Milner** và **Trait Bounds**.

---

## 4. Suy luận Kiểu Hindley–Milner (Algorithm W, Unification & Occurs Check)

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy tưởng tượng bạn viết hàm ánh xạ `map` hoặc hàm hợp `compose` trong OCaml hay Haskell mà **không gõ một chữ chú thích kiểu nào**:

```ocaml
let compose f g x = f (g x)
```

Làm sao trình biên dịch có thể tự động kết luận được chính xác 100% kiểu tổng quát nhất (Principal Type) của `compose` là:
`('b -> 'c) -> ('a -> 'b) -> 'a -> 'c` — và ngay lập tức báo lỗi compile-time nếu ai đó truyền nhầm `compose (+ 1) string_length`? Khoảnh khắc bạn gõ dấu ngoặc `g x`, trình biên dịch nhận ra *"g phải là một hàm nhận đầu vào cùng kiểu với x và trả về một kiểu chưa biết nào đó, tạm gọi là β"*. Hệ thống phương trình ràng buộc kiểu ra đời từ trực giác giải phương trình đại số đó — và bộ giải kinh điển mang tên **Hệ thống Kiểu Hindley–Milner (HM / Damas–Milner Algorithm W)**.

### Lớp 2 — Giải phẫu Cơ chế: Monotype, Polytype, Robinson Unification & Occurs Check

:::concept Giải phẫu Hệ thống Hindley–Milner (Algorithm W & Unification)
Ngôn ngữ kiểu của Hindley–Milner tách làm hai tầng nghiêm ngặt (để giữ tính quyết định $O(N)$ gần tuyến tính trong thực tế):
1. **Monotype ($\tau$ — Kiểu Đơn hình):** Kiểu cơ bản (`Int`, `Bool`), biến kiểu tự do ($\alpha, \beta$), hàm ($\tau_1 \to \tau_2$) hoặc kiểu áp dụng (`List<τ>`). Biến kiểu không mang lượng từ `∀` ở đây!
2. **Polytype / Type Scheme ($\sigma$ — Sơ đồ Kiểu Đa hình):** Chỉ cho phép lượng từ `∀` nằm **ngoài cùng** (Prenex Polymorphism): $\sigma ::= \tau \mid \forall \alpha.\,\sigma$. Ví dụ $\forall \alpha.\,\alpha \to \alpha$, **CẤM** lồng bên trong như $(\forall \alpha.\,\alpha \to \alpha) \to \text{Int}$ (đó là Rank-2 trở lên, không suy luận tự động hoàn toàn được).

**Ba thao tác cốt lõi của Algorithm W:**
- **Instantiation (`inst(σ)`):** Khi sử dụng một biến đa hình như `id : ∀α. α -> α`, thay thế mọi biến bị ràng buộc `α` bằng các **biến kiểu tươi mới hoàn toàn** (`fresh α1, α2...`) để mỗi lần gọi `id 1` và `id true` không dẫm chân lên nhau.
- **Generalization (`gen(Γ, τ)`):** Khi định nghĩa xong biểu thức trong `let x = e1 in e2`, tìm tất cả các biến kiểu tự do xuất hiện trong `τ` nhưng **không bị ràng buộc bởi ngữ cảnh môi trường `Γ` bên ngoài** (`FTV(τ) \ FTV(Γ)`), rồi bọc lượng từ `∀` lên chúng.
- **Robinson Unification (`unify(t1, t2)`):** Thuật toán giải phương trình $t_1 \equiv t_2$ bằng phép thế `Subst` (Union-Find):
  - `Int` khớp `Int` -> thành công.
  - `t1 -> t2` khớp `u1 -> u2` -> `unify(t1, u1)` rồi `unify(apply(t2), apply(u2))`.
  - Biến kiểu `α` khớp `t` -> kiểm tra **Occurs Check** (`α` có nằm trong `FTV(t)` không?); nếu không, gán phép thế `α ↦ t`!
:::

Tại sao **Occurs Check** (`α ∈ FTV(t)`) lại tối quan trọng? Xét biểu thức lambda tự áp dụng kinh điển: `\x -> x x`.
- Giả sử `x` có biến kiểu tươi `α`.
- Để gọi `x x`, vế trái `x` phải là hàm nhận đầu vào kiểu của vế phải `x` (tức `α`) và trả về một kiểu kết quả `β`: ta thu được phương trình **`α ≡ α -> β`**!
- Nếu thiếu Occurs Check, phép thế `α ↦ α -> β` tạo ra kiểu đệ quy vô hạn `((... -> β) -> β) -> β`, làm trình biên dịch treo vòng lặp vô hạn hoặc tràn stack khi in lỗi! Khi có Occurs Check, `unify` phát hiện `α` nằm bên trong `α -> β` và báo lỗi *"Infinite type detected"* ngay lập tức.

Hãy chạy đoạn mã Python đầy đủ cài đặt hoàn chỉnh **Hindley–Milner (Algorithm W + Robinson Unification + Occurs Check + Let-Polymorphism)** sau đây để chứng kiến từng phép suy luận kiểu chạy thật:

```python
# hm_algorithm_w.py — Suy luận kiểu Hindley-Milner hoàn chỉnh bằng Python
from dataclasses import dataclass

# --- Biểu diễn AST tối giản (Lambda Calculus + Let + Lit + App) ---
@dataclass(frozen=True)
class Var: name: str
@dataclass(frozen=True)
class Lit: val: object      # int hoặc bool
@dataclass(frozen=True)
class Lam: param: str; body: object
@dataclass(frozen=True)
class App: fn: object; arg: object
@dataclass(frozen=True)
class Let: name: str; val: object; body: object

# --- Biểu diễn Kiểu (Monotypes & Type Schemes) ---
@dataclass(frozen=True)
class TConst: name: str
@dataclass(frozen=True)
class TVar: id: str
@dataclass(frozen=True)
class TFun: arg: object; ret: object
@dataclass(frozen=True)
class Scheme: vars: frozenset; ty: object

T_INT  = TConst("Int")
T_BOOL = TConst("Bool")

class HMInfer:
    def __init__(self):
        self.counter = 0

    def fresh(self) -> TVar:
        self.counter += 1
        return TVar(f"t{self.counter}")

    def apply(self, subst: dict, ty):
        if isinstance(ty, TConst): return ty
        if isinstance(ty, TVar):
            return self.apply(subst, subst[ty.id]) if ty.id in subst else ty
        if isinstance(ty, TFun):
            return TFun(self.apply(subst, ty.arg), self.apply(subst, ty.ret))
        if isinstance(ty, Scheme):
            filtered = {k: v for k, v in subst.items() if k not in ty.vars}
            return Scheme(ty.vars, self.apply(filtered, ty.ty))
        raise TypeError(ty)

    def ftv(self, ty) -> set:
        if isinstance(ty, TConst): return set()
        if isinstance(ty, TVar): return {ty.id}
        if isinstance(ty, TFun): return self.ftv(ty.arg) | self.ftv(ty.ret)
        if isinstance(ty, Scheme): return self.ftv(ty.ty) - ty.vars
        return set()

    def ftv_env(self, env: dict) -> set:
        res = set()
        for sch in env.values():
            res |= self.ftv(sch)
        return res

    def compose(self, s2: dict, s1: dict) -> dict:
        out = {k: self.apply(s2, v) for k, v in s1.items()}
        out.update(s2)
        return out

    def unify(self, t1, t2) -> dict:
        if isinstance(t1, TConst) and isinstance(t2, TConst) and t1.name == t2.name:
            return {}
        if isinstance(t1, TVar):
            return self._bind(t1.id, t2)
        if isinstance(t2, TVar):
            return self._bind(t2.id, t1)
        if isinstance(t1, TFun) and isinstance(t2, TFun):
            s1 = self.unify(t1.arg, t2.arg)
            s2 = self.unify(self.apply(s1, t1.ret), self.apply(s1, t2.ret))
            return self.compose(s2, s1)
        raise TypeError(f"Type mismatch: không thể hợp nhất {fmt_ty(t1)} với {fmt_ty(t2)}")

    def _bind(self, var_id: str, ty) -> dict:
        if isinstance(ty, TVar) and ty.id == var_id:
            return {}
        if var_id in self.ftv(ty):  # OCCURS CHECK!
            raise TypeError(f"Occurs check failed: kiểu vô hạn {var_id} = {fmt_ty(ty)}")
        return {var_id: ty}

    def instantiate(self, scheme: Scheme):
        mapping = {v: self.fresh() for v in scheme.vars}
        return self._subst_vars(mapping, scheme.ty)

    def _subst_vars(self, mapping: dict, ty):
        if isinstance(ty, TVar): return mapping.get(ty.id, ty)
        if isinstance(ty, TFun): return TFun(self._subst_vars(mapping, ty.arg), self._subst_vars(mapping, ty.ret))
        return ty

    def generalize(self, env: dict, ty) -> Scheme:
        vars_to_quantify = frozenset(self.ftv(ty) - self.ftv_env(env))
        return Scheme(vars_to_quantify, ty)

    def infer(self, env: dict, expr):
        if isinstance(expr, Lit):
            return {}, (T_BOOL if isinstance(expr.val, bool) else T_INT)
        if isinstance(expr, Var):
            if expr.name not in env:
                raise NameError(f"Biến chưa khai báo: {expr.name}")
            return {}, self.instantiate(env[expr.name])
        if isinstance(expr, Lam):
            tv = self.fresh()
            new_env = dict(env)
            new_env[expr.param] = Scheme(frozenset(), tv)  # Lambda param là Monotype!
            s1, body_ty = self.infer(new_env, expr.body)
            return s1, TFun(self.apply(s1, tv), body_ty)
        if isinstance(expr, App):
            res_tv = self.fresh()
            s1, fn_ty = self.infer(env, expr.fn)
            s2, arg_ty = self.infer({k: self.apply(s1, v) for k, v in env.items()}, expr.arg)
            s3 = self.unify(self.apply(s2, fn_ty), TFun(arg_ty, res_tv))
            s_all = self.compose(s3, self.compose(s2, s1))
            return s_all, self.apply(s_all, res_tv)
        if isinstance(expr, Let):
            s1, val_ty = self.infer(env, expr.val)
            env1 = {k: self.apply(s1, v) for k, v in env.items()}
            val_scheme = self.generalize(env1, val_ty)  # Let cho phép đa hình!
            env1[expr.name] = val_scheme
            s2, body_ty = self.infer(env1, expr.body)
            return self.compose(s2, s1), body_ty
        raise TypeError(expr)

def fmt_ty(ty) -> str:
    if isinstance(ty, TConst): return ty.name
    if isinstance(ty, TVar): return ty.id
    if isinstance(ty, TFun):
        lhs = f"({fmt_ty(ty.arg)})" if isinstance(ty.arg, TFun) else fmt_ty(ty.arg)
        return f"{lhs} -> {fmt_ty(ty.ret)}"
    return str(ty)

# --- Kiểm thử các trường hợp kinh điển ---
base_env = {
    "pair": Scheme(frozenset({"a", "b"}), TFun(TVar("a"), TFun(TVar("b"), TConst("Pair")))),
}
hm = HMInfer()

# 1. Hàm compose: \f -> \g -> \x -> f (g x)
compose_ast = Lam("f", Lam("g", Lam("x", App(Var("f"), App(Var("g"), Var("x"))))))
s, ty = hm.infer(base_env, compose_ast)
print("1. compose      :", fmt_ty(ty))

# 2. Let-Polymorphism: let id = \x -> x in pair (id 1) (id true)  => HỢP LỆ!
let_poly = Let("id", Lam("x", Var("x")),
               App(App(Var("pair"), App(Var("id"), Lit(1))), App(Var("id"), Lit(True))))
_, ty2 = hm.infer(base_env, let_poly)
print("2. let-poly     :", fmt_ty(ty2))

# 3. Lambda param không có Let-Polymorphism: \id -> pair (id 1) (id true) => LỖI!
lam_mono = Lam("id", App(App(Var("pair"), App(Var("id"), Lit(1))), App(Var("id"), Lit(True))))
try:
    hm.infer(base_env, lam_mono)
except TypeError as e:
    print("3. lam-mono err :", e)

# 4. Self-application \x -> x x => LỖI OCCURS CHECK!
try:
    hm.infer(base_env, Lam("x", App(Var("x"), Var("x"))))
except TypeError as e:
    print("4. occurs check :", e)
```

Quan sát hai phép thử số 2 và số 3 trong đoạn mã trên:
- Ở phép thử 2 (`let id = \x -> x in pair (id 1) (id true)`), `let` chạy `generalize` gán cho `id` sơ đồ đa hình $\forall \alpha.\,\alpha \to \alpha$. Khi gọi `id 1`, `instantiate` sinh $\alpha_1 \mapsto \text{Int}$; khi gọi `id true`, `instantiate` sinh $\alpha_2 \mapsto \text{Bool}$. Cả hai hoàn toàn tương thích!
- Ở phép thử 3 (`\id -> pair (id 1) (id true)`), tham số của hàm `Lam` bắt buộc là Monotype `t` không có lượng từ `∀`, nên lần gọi `id 1` ép `t = Int -> t_res`, tới lần gọi `id true` lập tức đụng độ `Int` vs `Bool`! Nhờ giữ đa hình chỉ nằm ở `let`, Algorithm W tránh được bài toán bất khả giải của System F đầy đủ.

Một bẫy nổi tiếng khác khi đưa hiệu ứng phụ (ô nhớ khả biến `ref`) vào Hindley–Milner là lỗ hổng an toàn bộ nhớ:
```ocaml
(* Nếu cho phép tổng quát hóa let r = ref None : 'a option ref *)
let r = ref None in
r := Some 42;        (* Instantiation 1: 'a = int *)
let s : string = match !r with Some x -> x   (* Instantiation 2: 'a = string -> Đọc int như string! *)
```
ML/OCaml khắc phục bằng quy tắc **Value Restriction** (chỉ tổng quát hóa khi vế phải của `let` là một giá trị thuần không gây cấp phát như biến, hằng số, hàm `fun x -> ...`, không tổng quát hóa lời gọi hàm `ref None`!).

---

## 5. Bidirectional Type Checking & Thực tế Kiến trúc Kiểu Năm 2026

### Lớp 1 — Bài toán & Trực giác Thực tế

Hindley–Milner tỏa sáng rực rỡ trong ML/OCaml/Haskell lõi, nhưng khi ngôn ngữ hiện đại cần thêm:
- **Subtyping** (TypeScript, Java, Scala),
- **Overloading / Traits / Typeclasses** (`+` chạy cho cả `i32`, `f64`, `Matrix`),
- **Hàm bậc cao Rank-N** hoặc **Dependent/Const Generics**,
- Và đặc biệt là **chẩn đoán lỗi rõ ràng (Error Localization)**: khi `unify` thất bại ở tận dòng 45 vì hai nhánh suy luận kéo căng nhau ở dòng 12, lập trình viên rất khó biết lỗi thật nằm ở chỗ nào.

### Lớp 2 — Giải phẫu Cơ chế: Chế độ Synthesis (`⇑`) & Checking (`⇓`)

**Bidirectional Type Checking** (Pierce & Turner, 2000) chia việc kiểm tra kiểu thành hai hướng tương hỗ trực quan:
1. **Synthesis (`Γ ⊢ e ⇑ T` — Tổng hợp từ dưới lên):** Khi biểu thức chứa đủ thông tin (`42 ⇑ i32`, `(x: f64) ⇑ f64`, lời gọi hàm đã biết kiểu trả về `foo() ⇑ String`), bộ kiểm tra tự suy ra kiểu trả về.
2. **Checking (`Γ ⊢ e ⇓ T` — Đẩy kỳ vọng từ trên xuống):** Khi ngữ cảnh bên ngoài đã biết rõ kiểu đích (ví dụ chữ ký hàm `fn map<A, B>(xs: Vec<A>, f: fn(A) -> B)` hoặc chú thích biến `let xs: Vec<u8> = vec![];`), bộ kiểm tra đẩy kiểu kỳ vọng xuống biểu thức con. Nhờ vậy, hàm lambda `xs.map(|x| x.len())` không cần ghi kiểu cho `|x|` vì `A` đã chảy từ trên xuống!

```text
  Luồng Kiểm tra Hai chiều (Bidirectional Checking):
     let scores: Vec<u32> = items.map(|item| item.points + 10);
                                        ^                  ^
     [1. Synthesize ⇑]: items ⇑ Vec<Player>                |
     [2. Check ⇓]:      |item| nhận A = Player từ trên xuống!
     [3. Synthesize ⇑]: item.points ⇑ u32 => item.points + 10 ⇑ u32
     [4. Subsumption]:  kiểm tra kết quả ⇑ Vec<u32> khớp kỳ vọng ⇓ Vec<u32>!
```

:::modern2026 Suy luận Kiểu Năm 2026: Local Bidirectional + Constraint Solver | status=evolved
Gần như toàn bộ ngôn ngữ chính thống thập niên 2020–2026 (**Rust**, **Swift 6**, **TypeScript**, **Kotlin**, **Scala 3**, **Gleam**) từ bỏ việc suy luận toàn cục xuyên ranh giới hàm công khai (*Whole-Program HM*). Thay vào đó:
- **Ranh giới hàm công khai (`fn`, `def`)** bắt buộc ghi tường minh kiểu tham số và kiểu trả về — giúp biên dịch song song từng hàm độc lập, giữ ổn định API và làm tăng tốc độ phản hồi của IDE LSP gấp nhiều lần.
- **Bên trong thân hàm**, trình biên dịch kết hợp **Bidirectional Checking** (đẩy kiểu xuống lambda/literal) với một **Local Constraint Solver / Unification Engine** (giải các biến kiểu chưa biết `?_0`, `?_1` cùng ràng buộc Trait/Protocol bằng thuật toán Union-Find kèm Occurs Check). Riêng Swift giới hạn kích thước biểu thức ràng buộc lồng nhau để tránh bùng nổ hàm mũ khi nạp chồng toán tử (`+`) quá nhiều.
:::

### Lớp 3 — Trade-offs & Checklist Trước Khi Hạ xuống IR

Trước khi rời tầng **Frontend (Chương 1 & 2)** để bước vào **Mid-end SSA IR (Chương 3)**, một AST đã qua Semantic Analysis hoàn chỉnh phải bảo đảm 4 bất biến:
1. Mọi định danh đều đã gắn `DefId` hoặc tọa độ `(slot / upvalue)` duy nhất (không còn tìm theo tên chuỗi).
2. Mọi closure đã xác định rõ tập biến tự do bắt giữ (Upvalue hoặc Flat Struct).
3. Mọi biểu thức đều mang một `TypeId` cụ thể không mơ hồ (trừ hàm generic trước khi Monomorphization hoặc Boxing).
4. Các câu lệnh kiểm soát luồng trừu tượng (`for`, `match`, `short-circuit &&/||`) đã sẵn sàng hạ bậc thành đồ thị nhảy cơ bản.
