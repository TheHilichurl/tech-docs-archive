# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để làm chủ hiệu năng và hiểu rõ lý do WebAssembly đạt tốc độ gần sát mã máy gốc (near-native) nhưng vẫn duy trì cách ly bộ nhớ cứng ở cấp phần cứng, ta phải mổ xẻ cách các cấu trúc trừu tượng trong WAT (`local`, `memory`, `table`, `struct`, `func`) được hạ thấp xuống không gian địa chỉ ảo 64-bit, thanh ghi vật lý, cấu trúc `VMContext` và đường ống biên dịch đa tầng (tiered JIT/AOT) bên trong các runtime hàng đầu như V8, SpiderMonkey và Wasmtime (Cranelift/Winch).

## 1. Bốn Vùng Bộ nhớ Biệt lập & Mô hình Trang Canh Ảo 4 GiB

Khác với tiến trình C/C++ nơi stack, heap, bảng vtable và mã máy cùng nằm chung một không gian địa chỉ phẳng (flat virtual address space), một thực thể (instance) WebAssembly vận hành trên **bốn miền bộ nhớ cách ly hoàn toàn**:

1. **Native Call Stack (Ngăn xếp Thực thi Máy ảo):** Do CPU và runtime quản lý trực tiếp. Chứa địa chỉ trả về (return address), thanh ghi đã lưu và các biến `local` không bị lấy địa chỉ (non-address-taken locals). Mã Wasm không có bất kỳ chỉ thị nào có thể đọc hay tính con trỏ vào vùng này — triệt tiêu hoàn toàn tấn công tràn bộ đệm ghi đè return address.
2. **Shadow Stack (Ngăn xếp Ảo trong Linear Memory):** Khi mã C/Rust lấy địa chỉ của một biến cục bộ (`&x`), trình biên dịch LLVM buộc phải cấp phát một ngăn xếp phụ ngay bên trong Linear Memory, theo dõi bằng một biến toàn cục khả biến ẩn là `__stack_pointer` (thường là `global 0`). Đáng chú ý, LLVM mặc định đặt Shadow Stack ở đầu vùng nhớ (tăng ngược về địa chỉ `0`) trước vùng dữ liệu tĩnh và Heap, để nếu Shadow Stack bị tràn (stack overflow), nó sẽ đâm vào địa chỉ âm/ngoài biên và **trap ngay lập tức** thay vì âm thầm ghi đè sang Heap.
3. **Linear Memory (Heap & Static Data của Guest):** Mảng byte liên tiếp mở rộng theo page 64 KiB, được quản lý bởi trình cấp phát do chính ngôn ngữ khách mang theo (`dlmalloc`, `talc`, `wee_alloc`, hoặc `mimalloc` biên dịch sang Wasm).
4. **Host GC Heap (cho WasmGC & `externref`):** Nằm hoàn toàn ngoài Linear Memory, thuộc quyền quản lý trực tiếp của bộ thu gom rác máy chủ (như V8 Oilpan/Orinoco hoặc Wasmtime Deferred Reference Counting / Null/DRC collector).

Trên kiến trúc 64-bit (x86-64, AArch64), bí quyết giúp WebAssembly loại bỏ nhánh rẽ kiểm tra biên bộ nhớ nằm ở cách đặt trước không gian địa chỉ ảo (**Virtual Memory Reservation**):

```text
+-------------------------------------------------------------------------------+
|  KHÔNG GIAN ĐỊA CHỈ ẢO 8 GiB DÀNH RIÊNG CHO MỘT LINEAR MEMORY (Memory32)      |
+-------------------------------------------------------------------------------+
| [Base + 0x0000_0000]  Committed Pages (RW)                                    |
|   ├── 0x0000_0000 .. __heap_base : Shadow Stack (<-- tăng ngược) + .data/.bss |
|   └── __heap_base .. current_size: Guest Heap (dlmalloc / talc, bội 64 KiB)   |
+-------------------------------------------------------------------------------+
| [Base + current_size .. Base + 4 GiB] : Unmapped / PROT_NONE (Trap on access) |
+-------------------------------------------------------------------------------+
| [Base + 4 GiB .. Base + 8 GiB]        : Guard Region PROT_NONE (Cho offset=)  |
|   -> Vì base là u32 [0..4GiB) và hằng offset= là u32 [0..4GiB),               |
|      tổng (zero_ext(base) + offset) LUÔN nằm trong [0, 8 GiB).                |
|   -> Mọi truy cập vượt current_size kích hoạt SIGSEGV -> Runtime bắt -> Trap! |
+-------------------------------------------------------------------------------+
```

Nhờ phép đặt trước 8 GiB địa chỉ ảo này (lưu ý: trang `PROT_NONE` chưa ánh xạ không tiêu tốn bất kỳ byte RAM vật lý nào trên hệ điều hành 64-bit, chỉ chiếm vài mục nhỏ trong bảng trang mức cao), một lệnh WAT như `(i32.load offset=16 (local.get $ptr))` được biên dịch xuống đúng **một chỉ thị x86-64 duy nhất**:

```text
;; Giả sử r14 là thanh ghi cố định trỏ tới Base của Linear Memory (hoặc lấy từ VMContext)
;; eax chứa $ptr (32-bit); phép tính 32-bit trên x86-64 tự động zero-extend sang rax 64-bit!
mov eax, dword ptr [r14 + rax + 16]   ;; Không cần cmp, không cần jae, 0 nhánh rẽ!
```

Khi địa chỉ rơi vào vùng `PROT_NONE`, phần cứng MMU bắn ngắt page fault; trình xử lý tín hiệu của runtime tra cứu bảng PC (program counter lookup table) để xác nhận lệnh lỗi thuộc mã Wasm JIT, kiểm tra nó là truy cập ngoài biên hợp lệ, rồi nhảy tới trampoline tạo Wasm Trap. Đổi lại, nếu một hệ thống chạy hàng nghìn sandbox Wasm đồng thời trên Linux với giới hạn `vm.max_map_count` thấp, runtime phải sử dụng kỹ thuật **Pooling Allocator** để tái sử dụng các khe địa chỉ ảo 8 GiB đã đặt trước nhằm tránh cạn kiệt bảng VMA của kernel.

## 2. Cấu trúc `VMContext`, ABI Nội bộ & Cơ chế `call_indirect`

Một module WebAssembly có thể được biên dịch thành mã máy một lần duy nhất rồi chia sẻ cho hàng nghìn **instance** chạy song song (ví dụ trong kiến trúc serverless edge như Cloudflare Workers hay Fastly Compute). Để mã máy không phụ thuộc vào địa chỉ cố định của từng instance, mọi hàm Wasm đều nhận một tham số ẩn đầu tiên là con trỏ **`VMContext`** (ghim vào một thanh ghi callee-saved như `rdi` hoặc `rsi`/`r12` tùy quy ước gọi nội bộ của runtime).

```text
+------------------------------------------------------------------+
|  VMContext (Instance State Struct - mỗi Instance có 1 bản riêng) |
+------------------------------------------------------------------+
| +0x00 : *mut u8        memory0_base    (Con trỏ đầu Linear Mem)  |
| +0x08 : usize          memory0_len     (Kích thước hiện tại)     |
| +0x10 : *mut TableElem table0_base     (Mảng khe funcref)        |
| +0x18 : u32            table0_len      (Số phần tử bảng)         |
| +0x20 : *mut u64       epoch_deadline  (Con trỏ cờ ngắt mềm)     |
| +0x28 : i64            fuel_remaining  (Bộ đếm nhiên liệu CPU)   |
| +0x30 : [VMGlobal; N]  globals         (Các biến global nội bộ)  |
+------------------------------------------------------------------+
                    |
                    v  Mỗi khe trong Table (Funcref Entry):
        +--------------------------------------------------+
        | func_ptr: *const fn  (Địa chỉ mã máy hàm đích)   |
        | type_id : u32        (Chỉ số chữ ký đã chuẩn hóa)|
        | vmctx   : *mut VMCtx (Context của instance sở hữu)|
        +--------------------------------------------------+
```

Khi thực thi `call_indirect (type $sig)`, mã máy sinh ra thực hiện chính xác bốn bước bảo vệ CFI:
1. Kiểm tra `index < table0_len` (bắt buộc kiểm tra biên tường minh, vì bảng hàm không dùng guard page).
2. Tải khe `TableElem` tại `table0_base + index * sizeof(TableElem)`.
3. So sánh `elem.type_id == canonical_type_id($sig)` (nếu khác hoặc `func_ptr == null`, nhảy tới trap `indirect call type mismatch` / `uninitialized element`).
4. Nạp `elem.vmctx` vào thanh ghi `VMContext` và thực hiện lệnh `call elem.func_ptr`.

Đáng chú ý, với **Typed Function References** (`call_ref`) trong Wasm 3.0, kiểu hàm đã được xác thực tĩnh ngay lúc biên dịch; nếu tham chiếu là non-null `(ref $sig)`, runtime bỏ qua cả kiểm tra biên bảng lẫn kiểm tra `type_id`, giảm chi phí gọi hàm động xuống ngang bằng một lệnh `call reg` gián tiếp trong C++.

Với đối tượng **WasmGC** (`struct` và `array`), mỗi đối tượng cấp phát trên Host GC Heap đều mang một **Object Header** (thường 8 byte hoặc 4 byte nén con trỏ trong V8 Pointer Compression) trỏ tới **RTT / Map / Type Descriptor**. Descriptor này chứa bảng siêu kiểu (supertype array) mã hóa theo chiều sâu kế thừa để lệnh `br_on_cast` / `ref.cast` kiểm tra quan hệ kế thừa danh nghĩa trong thời gian hằng số $O(1)$ mà không cần duyệt cây lớp đệ quy.

## 3. Đường ống Biên dịch Đa tầng (Tiered JIT/AOT) & Cắt Ngang Tất định

WebAssembly là một trong số ít đích biên dịch cho phép cân bằng hoàn hảo giữa thời gian khởi động (cold start) tính bằng micro-giây và thông lượng tính toán sát C/C++. Các runtime hiện đại áp dụng kiến trúc biên dịch đa tầng kết hợp:

```text
  [.wasm Bytecode Stream]
            │
            ▼  (Streaming Decode + Single-Pass Type Validation: O(n))
            ├──► [Tier 1: Baseline Compiler] (V8 Liftoff / Wasmtime Winch)
            │      • Dịch trực tiếp 1-pass từ bytecode -> mã máy, KHÔNG dựng SSA IR
            │      • Tốc độ biên dịch: ~50–100 MB/s, độ trễ khởi động < 1 ms
            │      • Hiệu năng chạy: ~50–70% mã tối ưu
            │
            └──► [Tier 2: Optimizing JIT / AOT] (V8 Turboshaft / Cranelift / LLVM)
                   • Xây dựng SSA CFG, GVN, LICM, register allocation (regalloc2)
                   • Tối ưu hóa SIMD, loại bỏ bounds check dư thừa, inlining
                   • Trong server/edge: biên dịch trước (AOT) thành tệp .cwasm
                     rồi mmap trực tiếp vào bộ nhớ với cold start ~5–50 micro-giây!
```

Điểm khác biệt sống còn giữa Wasm chạy trên máy chủ đa người thuê (multi-tenant serverless) và mã native là khả năng **ngắt mềm tất định (deterministic preemption)** để một plugin độc hại rơi vào vòng lặp vô hạn `loop (br 0)` không thể treo chết luồng CPU của máy chủ:

- **Fuel Metering (Đo nhiên liệu):** Trình biên dịch tự động chèn mã giảm biến `VMContext.fuel_remaining` tại mỗi đầu hàm và cạnh ngược (back-edge) của vòng lặp `loop`. Khi nhiên liệu chạm `0`, runtime lập tức tạm dừng (yield) hoặc trap. Chi phí khoảng 5%–10% hiệu năng nhưng đảm bảo tính công bằng tất định tuyệt đối theo số chỉ thị thực thi (rất phổ biến trong blockchain/smart contract).
- **Epoch Interruption (Ngắt theo Kỷ nguyên):** Thay vì đếm từng lệnh, một luồng nền tăng biến nguyên tử toàn cục `global_epoch` sau mỗi 10 ms. Ở mỗi cạnh ngược vòng lặp, mã Wasm chỉ thực hiện một phép nạp L1 cache và so sánh duy nhất (`cmp [epoch_ptr], deadline; jae yield`). Chi phí trên đường chạy nóng dưới **1%–2%**, trở thành chuẩn mặc định của Wasmtime và Cloudflare Workers để quản lý hàng nghìn tenant trên một lõi CPU.

## 4. Quản lý Bộ nhớ: Điểm Mù của `memory.grow` & Rào cản Ghi WasmGC

Trên miền Linear Memory, trình cấp phát của ngôn ngữ khách quản lý các khối nhớ tự do nội bộ. Khi hết chỗ, nó phát lệnh `memory.grow (delta_pages)`. Tại tầng runtime, `memory.grow` thực hiện lời gọi hệ thống `mprotect` (đổi các trang từ `PROT_NONE` sang `PROT_READ | PROT_WRITE`) bên trong vùng 8 GiB đã đặt trước mà **không cần di chuyển con trỏ nền** (nhờ đó giữ nguyên địa chỉ trong thanh ghi `r14`).

Tuy nhiên, có hai đặc tính nội tại bắt buộc kỹ sư hệ thống phải khắc cốt ghi tâm:
1. **Linear Memory chỉ tăng, không bao giờ tự thu nhỏ (`memory.shrink` không tồn tại):** Khi một đợt tải cao đột biến đẩy Linear Memory của ứng dụng Rust lên 512 MiB rồi giải phóng hết object bằng `free()`, trình cấp phát khách chỉ đánh dấu các trang đó là trống bên trong mảng 512 MiB chứ không thể trả kích thước logic về cho runtime (trừ khi runtime hoặc ứng dụng chủ động tái tạo instance mới, hoặc gọi cơ chế `madvise(MADV_DONTNEED)` ở tầng host).
2. **Tách rời `ArrayBuffer` trên Trình duyệt:** Do chuẩn JavaScript không cho phép thay đổi kích thước tại chỗ của `ArrayBuffer` (trừ loại `ResizableArrayBuffer` mới), mỗi lần `memory.grow` thành công trên trình duyệt sẽ **vô hiệu hóa (detach)** mọi view `Uint8Array` / `Float64Array` cũ đang trỏ vào `wasm.memory.buffer`, buộc mã JS phải tạo lại view mới sau mỗi lời gọi Wasm có khả năng cấp phát bộ nhớ.

Ở miền **WasmGC**, bộ thu gom rác của máy chủ phải duy trì **Write Barrier** trên mỗi lệnh `struct.set` và `array.set` chứa kiểu tham chiếu để theo dõi con trỏ từ thế hệ cũ sang thế hệ trẻ (remembered set), đồng thời trình biên dịch JIT phải phát sinh **Exact Stack Maps (Safepoints)** tại mọi điểm gọi hàm và điểm cấp phát để GC quét chính xác thanh ghi/stack slot nào đang giữ tham chiếu WasmGC mà không nhầm lẫn với số nguyên `i32`/`i64`.

:::concept Tại sao `VMContext` + Guard Pages tạo nên Cold Start tính bằng Micro-giây?
Một container Linux (Docker) cần khởi tạo namespace kernel, cgroups, overlay filesystem và tiến trình OS mới — mất hàng trăm mili-giây và hàng chục MB RAM. Một **Wasm Instance** được biên dịch AOT sẵn chỉ cần mượn một khe nhớ ảo 8 GiB từ Pooling Allocator, ghi vài chục byte vào struct `VMContext`, chép các phân đoạn `active data` nhỏ vào trang đầu tiên (copy-on-write), và nhảy thẳng vào hàm đích. Toàn bộ quá trình khởi tạo sandbox cách ly hoàn toàn ở tầng phần cứng tốn chưa tới **50 micro-giây** và vài chục KiB RAM thực.
:::
