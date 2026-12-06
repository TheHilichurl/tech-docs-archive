# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để tối ưu hóa hiệu năng và tránh các ngưỡng gãy bộ nhớ của Ruby trong môi trường sản xuất, kỹ sư cần nhìn xuyên qua lớp cú pháp thanh lịch để thấy cách **CRuby (MRI) 3.3/3.4** ánh xạ từng biểu thức xuống **con trỏ gắn thẻ 64-bit (`VALUE`)**, **ô nhớ `RValue` 40-byte kết hợp cấp phát biến chiều rộng (VWA)**, **Object Shapes**, **máy ảo bytecode YARV**, **trình thu gom rác RGenGC** và **trình biên dịch JIT viết bằng Rust (YJIT)**.

---

## 1. Con trỏ Gắn thẻ (`VALUE`), Giá trị Trực tiếp & Ô nhớ `RValue` 40-byte

Trên kiến trúc 64-bit, mọi tham chiếu tới đối tượng Ruby đều được biểu diễn bằng một kiểu nguyên không dấu 64-bit duy nhất mang tên `VALUE`. Thay vì cấp phát mọi số nguyên hay giá trị luận lý trên Heap (như cách Java box `Integer`), CRuby tận dụng thực tế rằng con trỏ tới vùng nhớ căn chỉnh 8-byte luôn có 3 bit thấp bằng `000`. Nhờ đó, những giá trị phổ biến nhất được mã hóa thành **Immediate Values** (giá trị trực tiếp — **0 byte cấp phát trên Heap**, không tạo áp lực GC):

- **Fixnum (`Integer` có dấu 63-bit)**: Bit thấp nhất bằng `1` (`(n << 1) | 1`). Chỉ khi vượt quá phạm vi 63-bit, số nguyên mới tự động nâng cấp lên `Bignum` cấp phát trên Heap.
- **Flonum (`Float` 64-bit)**: Hai bit thấp bằng `10`. CRuby nén biểu diễn IEEE-754 double bằng cách xoay bit và giới hạn phần mũ trong dải thường gặp; các số dấu phẩy động nằm ngoài dải này rơi về `RFloat` trên Heap.
- **Static `Symbol`**: Gắn thẻ `0x0c` (`RUBY_SYMBOL_FLAG`) kết hợp ID nội bộ 32-bit.
- **Hằng số đơn trị (Singletons)**: `false` (`0x00`), `nil` (`0x08`), `true` (`0x14`), và `Qundef` nội bộ (`0x34`).

Mọi `VALUE` còn lại (có 3 bit thấp bằng `000`) là con trỏ thực trỏ tới một ô **`RValue`** trên CRuby GC Heap. Ô cơ sở `RValue` có kích thước **đúng 40 byte** trên hệ thống 64-bit:

- **16 byte Header (`struct RBasic`)**: gồm `VALUE flags` (8 byte chứa thẻ kiểu `T_OBJECT`/`T_STRING`/`T_ARRAY`/`T_HASH`, cờ đóng băng `FL_FREEZE`, cờ nhúng `EMBED`, và **Shape ID** 32-bit ở Ruby 3.2+) cùng `VALUE klass` (8 byte trỏ tới `Class` hoặc Eigenclass của đối tượng).
- **24 byte Payload nội tuyến (Inline Payload)**: được tái sử dụng thông minh theo từng kiểu đối tượng để tránh gọi `malloc()` phụ:
  - `RString` nhúng được chuỗi dài tối đa **23 byte + ký tự NUL** ngay bên trong ô 40 byte.
  - `RArray` nhúng được tối đa **3 phần tử `VALUE`** ngay trong ô 40 byte.
  - `RObject` ở ô 40 byte nhúng được tối đa **3 biến thực thể (`@ivars`)** liên tiếp.

```text
+-------------------------------------------------------------------+
| 64-bit VALUE Tagging (CRuby 3.3/3.4, x86-64 / ARM64)              |
+-------------------------------------------------------------------+
| ...xxxxxxx1  -> Fixnum (63-bit signed Integer, 0 Heap bytes)      |
| ...xxxxxx10  -> Flonum (Compressed IEEE-754 Float, 0 Heap bytes)  |
| ...00001100  -> Static Symbol (ID << 8 | 0x0c)                    |
| 0x00/08/14   -> false (0x00), nil (0x08), true (0x14)             |
| ...xxxxx000  -> Pointer to Heap RValue slot (8-byte aligned)      |
+-------------------------------------------------------------------+

+--------------------- RValue Base Slot (40 Bytes) -----------------+
| [0..7]   flags (8B): type tag | FL_FREEZE | EMBED | shape_id(32b) |
| [8..15]  klass (8B): pointer to Class or Eigenclass               |
| [16..39] payload (24B):                                           |
|   - RString (embed): up to 23 bytes + '\0'                        |
|   - RArray  (embed): up to 3 inline VALUE elements                |
|   - RObject (embed): up to 3 inline @ivar VALUEs                  |
+-------------------------------------------------------------------+
```

---

## 2. Variable Width Allocation (VWA) & Object Shapes (Ruby 3.2–3.4)

Trước Ruby 3.2, mọi đối tượng vượt quá 24 byte payload (như chuỗi 50 byte hay đối tượng có 5 `@ivars`) đều phải giữ phần header trong ô 40 byte rồi gọi `malloc()` của hệ điều hành để cấp phát thêm một bộ đệm nằm rải rác trên Heap hệ thống. Kiến trúc đó gây ra hai hệ lụy nặng nề: **pointer chasing** (mỗi lần đọc chuỗi hoặc `@ivar` phải nhảy qua hai vùng nhớ khác nhau, gây CPU L1/L2 cache miss) và **phân mảnh bộ nhớ ngoài tầm kiểm soát của GC**.

**Variable Width Allocation (VWA)** trong Ruby 3.2–3.4 giải quyết tận gốc bài toán này bằng cách chia GC Heap thành nhiều **Size Pools** có kích thước ô theo lũy thừa của 2 nhân 40 byte: **`40B`, `80B`, `160B`, `320B`, và `640B`**. Mỗi Size Pool chứa các trang Heap (heap pages) riêng biệt. Khi cấp phát một `String` 60 byte, một `Array` 8 phần tử, một `RObject` có 6 `@ivars`, hay thậm chí `Class` và `MatchData`, CRuby đặt thẳng phần header `RBasic` và payload liền kề nhau trong một ô 80B hoặc 160B duy nhất — vừa nằm gọn trên cùng cache line của CPU, vừa cho phép GC trực tiếp quản lý và nén (compact) vùng nhớ đó.

Song hành với VWA là **Object Shapes** (lấy cảm hứng từ Hidden Classes của V8 và Shapes của SpiderMonkey). Trước đây, CRuby lưu bảng băm `iv_index_tbl` trên mỗi `Class` để ánh xạ tên `@ivar` sang vị trí chỉ số, nhưng bảng đó không phản ánh sự thay đổi trạng thái của từng đối tượng đơn lẻ (chẳng hạn khi thêm `@ivar` ở lớp con hay trong singleton class). Với Object Shapes, CRuby duy trì một **cây Shape toàn cục**:

- Mọi đối tượng mới khởi tạo bắt đầu ở `ROOT_SHAPE`.
- Khi gán `@x = 1`, đối tượng chuyển sang `shape_id = S1` (ghi nhận `@x` ở offset `0`).
- Khi tiếp tục gán `@y = 2`, đối tượng chuyển sang `shape_id = S2` (cha là `S1`, ghi nhận `@y` ở offset `1`).
- Hai đối tượng cùng gán `@x` rồi `@y` theo đúng thứ tự sẽ mang **cùng một `shape_id` 32-bit** lưu trực tiếp trong trường `RBasic.flags`.

Nhờ đó, cả Inline Cache của YARV lẫn mã máy do YJIT sinh ra chỉ cần kiểm tra đúng một phép so sánh nguyên `obj->flags.shape_id == S2` rồi tải `@y` tại **độ lệch hằng số (constant offset)** chỉ bằng một lệnh tải bộ nhớ duy nhất (`mov rax, [rdi + 24]`). Tuy nhiên, nếu mã nguồn gán `@ivars` theo thứ tự hỗn loạn trên nhiều nhánh khác nhau hoặc tạo hàng nghìn tên `@ivar` động (dùng `instance_variable_set` như một Hash), cây Shape bị bùng nổ và CRuby buộc phải đánh dấu đối tượng bằng **`OBJ_TOO_COMPLEX_SHAPE_ID`**, rơi ngược về tra cứu bảng băm `st_table` chậm hơn nhiều lần.

:::concept Size Pools (VWA) + Object Shapes: Triệt tiêu Pointer Chasing và Hash Lookup trên Heap Động
Sự kết hợp giữa VWA và Object Shapes biến bố cục bộ nhớ của một ngôn ngữ siêu động như Ruby tiệm cận cấu trúc `struct` tĩnh của C ở đường nóng: VWA đảm bảo mọi `@ivar` nằm liên tiếp ngay sau 16 byte header trong cùng một ô nhớ (không nhảy con trỏ `ivptr`), còn Object Shapes đảm bảo chỉ số của từng `@ivar` được chứng minh tĩnh tại thời điểm chạy bằng đúng một mã `shape_id` 32-bit. Quy tắc thực chiến quan trọng nhất rút ra cho lập trình viên Ruby 3.3/3.4: **luôn khởi tạo đầy đủ mọi `@ivar` theo cùng một thứ tự cố định bên trong `initialize`** (kể cả khi giá trị ban đầu là `nil`).
:::

---

## 3. Pipeline YARV Bytecode VM & Bộ thu gom Rác (RGenGC, Compaction, Modular GC)

Luồng thực thi mã nguồn của CRuby 3.4 đi qua pipeline 4 chặng:
**Source Code → Prism Parser (mặc định từ 3.4) → AST → YARV Bytecode (`RubyVM::InstructionSequence`) → YARV Interpreter / YJIT Native Machine Code**.

**YARV (Yet Another Ruby VM)** là một máy ảo dựa trên ngăn xếp (stack-based VM). Mỗi ngữ cảnh thực thi (`rb_execution_context_t`) sở hữu một vùng đệm VM Stack liên tục nhưng phát triển từ **hai đầu hướng vào nhau**:
- **Value Stack** tăng từ đáy lên trên, lưu tham số, biến cục bộ và kết quả trung gian của toán hạng bytecode.
- **Control Frame Stack (`rb_control_frame_t` — CFP)** tăng từ đỉnh xuống dưới; mỗi khung chứa `pc` (program counter), `sp` (stack pointer), `iseq` (con trỏ chuỗi lệnh bytecode), `self`, và `ep` (Environment Pointer trỏ tới biến cục bộ và block handler phục vụ `yield` không cấp phát Heap).

Khi một phương thức gọi `a + b`, YARV phát sinh lệnh chuyên biệt `opt_plus` kèm Call Cache (`struct rb_callcache`). Nếu lớp của `a` là `Integer` và cờ **BOP (Basic Operation Redefinition)** chưa bị vô hiệu hóa bởi monkey-patching, YARV cộng trực tiếp hai Fixnum mà không phải đẩy Control Frame mới.

Về quản lý bộ nhớ, CRuby vận hành **RGenGC (Restricted Generational GC)** kết hợp **Incremental Tri-color Mark-and-Sweep** và **Compaction**:
- **Thế hệ (Generational)**: Đối tượng mới nằm ở *young generation* (thường chết sớm theo giả thuyết thế hệ). **Minor GC** chỉ quét đối tượng non cộng với danh sách *remembered set* (các đối tượng già có tham chiếu trỏ tới đối tượng non, được phát hiện tự động qua **Write Barriers**). Chỉ khi bộ nhớ chạm ngưỡng mới kích hoạt **Major GC** quét toàn Heap theo từng lát nhỏ (incremental) để giảm độ trễ đóng băng.
- **Auto-Compaction (`GC.auto_compact = true`)**: Sử dụng thuật toán *two-finger compaction* di chuyển các ô `RValue` còn sống về đầu các trang Heap để trả trang trống lại cho hệ điều hành và tối ưu khả năng chia sẻ trang bộ nhớ **Copy-on-Write (CoW)** sau `fork()`. Các đối tượng được C extension cũ ghim chặt (`rb_gc_mark` thay vì `rb_gc_mark_movable`) được đánh dấu *pinned* và giữ nguyên địa chỉ để không làm hỏng con trỏ C.
- **Modular GC (Ruby 3.4)**: CRuby 3.4 tách biệt giao diện GC khỏi lõi VM thông qua kiến trúc Modular GC (cho phép biên dịch thử nghiệm với **MMTk** — Memory Management Toolkit viết bằng Rust), mở đường thay thế hoặc nâng cấp thuật toán thu gom rác song song trong tương lai mà không phá vỡ VM.

```ruby
# frozen_string_literal: true

require "objspace"

# 1. Quan sát YARV Bytecode (chú ý opt_plus và getinstancevariable có inline cache)
iseq = RubyVM::InstructionSequence.compile(<<~RUBY)
  class Point
    def initialize(x, y) = (@x = x; @y = y)
    def sum = @x + @y
  end
RUBY
puts iseq.disasm.lines.first(25).join

# 2. Quan sát phân bổ Size Pools (VWA: 40B, 80B, 160B, 320B, 640B)
GC.stat_heap.each do |pool_id, stats|
  puts "Pool #{pool_id}: slot_size=#{stats[:slot_size]}B, live=#{stats[:heap_live_slots]}"
end

# 3. Kiểm chứng Immediate vs Embedded vs VWA slot size
p ObjectSpace.memsize_of(42)         # => 0 (Fixnum immediate, không nằm trên Heap)
p ObjectSpace.memsize_of("short")    # => 40 (Embedded RString trong ô 40B)
p ObjectSpace.memsize_of("a" * 60)   # => 80 hoặc 101+ tùy pool VWA
```

---

## 4. Trình biên dịch Rust-Written YJIT (LBBV) & RJIT

Bước nhảy vọt hiệu năng lớn nhất của Ruby hiện đại đến từ **YJIT (Yet Another Ruby JIT)** — được đội ngũ của Maxime Chevalier-Boisvert tại Shopify phát triển, viết lại hoàn toàn từ C sang **Rust** từ Ruby 3.2 và đạt độ chín vượt trội ở Ruby 3.3/3.4 (nhanh hơn 30% đến trên 100% ở các ứng dụng Rails và thuật toán thực chiến).

Khác với các trình biên dịch method-based JIT truyền thống (biên dịch toàn bộ hàm dựa trên hồ sơ kiểu thu thập trước) hay tracing JIT (chỉ biên dịch vòng lặp tuyến tính), YJIT sử dụng kiến trúc **Lazy Basic Block Versioning (LBBV)**:

1. Khi một phương thức đạt ngưỡng nóng (`--yjit-call-threshold`, mặc định 30 lời gọi ở Ruby 3.3/3.4), YJIT **không** biên dịch cả thân phương thức ngay lập tức.
2. Thay vào đó, nó chỉ biên dịch **khối cơ bản (basic block) đầu tiên** với chính xác các kiểu dữ liệu runtime đang có trên stack (ví dụ biết chắc `self` có `shape_id == S2` và tham số là `Fixnum`), phát sinh mã máy x86-64 hoặc ARM64 trực tiếp (không cần tầng trung gian nặng nề như LLVM).
3. Tại điểm rẽ nhánh cuối khối cơ bản, YJIT chèn một **stub biên dịch lười (deferred compilation stub)**. Chỉ khi luồng thực thi thực sự rẽ sang nhánh đó, stub mới kích hoạt YJIT biên dịch tiếp khối đích — đồng thời **truyền tiếp ngữ cảnh kiểu đã chứng minh** từ khối trước sang khối sau để triệt tiêu các phép kiểm tra kiểu lặp lại.
4. Nếu một giả định bị phá vỡ ở runtime (chẳng hạn monkey-patch định nghĩa lại phương thức hoặc BOP bị vô hiệu hóa), hệ thống **invalidation** của YJIT lập tức vá lệnh nhảy tại chỗ để thoát an toàn (side-exit) về YARV interpreter mà không làm sai lệch ngữ nghĩa Ruby.

Ở Ruby 3.3 và 3.4, YJIT giảm hơn 3 lần lượng siêu dữ liệu bộ nhớ trên mỗi khối biên dịch, bổ sung phân bổ thanh ghi (register allocation) thông minh hơn, inline trực tiếp nhiều phương thức C lõi (`String#getbyte`, `Array#each`, `Integer#times`, `Object#nil?`) và biên dịch hiệu quả cả chuỗi gọi khối (`yield`). Song song đó, Ruby 3.3 loại bỏ MJIT cũ (từng phải gọi trình biên dịch C ngoài như `gcc`/`clang` tạo file `.so` nặng nề) và thay bằng **RJIT** — một trình biên dịch JIT viết thuần bằng Ruby nhằm phục vụ nghiên cứu, thử nghiệm ý tưởng mới ngay trong cộng đồng thay vì cạnh tranh hiệu năng sản xuất với YJIT.

```text
+----------------------------------------------------------------------+
| Pipeline thực thi & YJIT Lazy Basic Block Versioning (CRuby 3.4)     |
+----------------------------------------------------------------------+
  Ruby Source
      │
      ▼  (Prism C Parser)
  YARV Bytecode (ISeq) ──▶ Interpreter (calls < 30)
      │
      │ (hot method: calls >= 30, --yjit enabled)
      ▼
  [Block B0: guard shape_id==S2, Fixnum] ──(side-exit)──▶ YARV Interp.
      │ (propagate exact types: @x:Fixnum, arg:Fixnum)
      ├── true branch  ──▶ [Stub] ──(lazily compiled on 1st hit)──▶ [B1]
      └── false branch ──▶ [Stub] (never compiled if cold -> saves RAM!)
```

```ruby
# frozen_string_literal: true

# Kích hoạt bằng: ruby --yjit --yjit-stats script.rb
if defined?(RubyVM::YJIT) && RubyVM::YJIT.enabled?
  stats = RubyVM::YJIT.runtime_stats
  puts "YJIT compiled ISeqs: #{stats[:compiled_iseq_count]}"
  puts "Inline code size: #{(stats[:inline_code_size] / 1024.0).round(1)} KB"
  puts "Ratio in YJIT: #{stats[:ratio_in_yjit]}%" if stats.key?(:ratio_in_yjit)
end
```

Hiểu rõ cách YARV, VWA, Object Shapes và YJIT phối hợp ở tầng đơn luồng là tiền đề bắt buộc trước khi bước sang chương 5: mổ xẻ cơ chế khóa **GVL**, lập lịch phi chặn bằng **`Fiber::Scheduler`**, song song hóa đa nhân không chia sẻ bằng **`Ractor`**, và cầu nối nhị phân **C Extension / FFI**.
