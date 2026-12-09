# Chương 6: Biên dịch JIT Đa tầng (`OSR`/`Deopt`) & Hạ tầng LLVM, Cranelift, MLIR, Copy-and-Patch 2026

Máy ảo Bytecode ở Chương 5 đã rút ngắn khoảng cách hiệu năng xuống còn khoảng 5–15 lần so với mã C biên dịch tĩnh. Nhưng ngay cả khi dùng Register VM, NaN-Boxing và Tail-Call Dispatch, trình thông dịch vẫn phải trả "thuế giải mã lệnh" ở *mỗi* opcode và không thể giữ biến nóng liên tục trong thanh ghi CPU qua nhiều phép tính. Để đạt tốc độ ngang ngửa C/C++ mà vẫn giữ tính động và khả năng chạy đa nền tảng của Bytecode, hệ thống phải bước lên tầng cao nhất: **Biên dịch Lúc Chạy (Just-In-Time Compilation — JIT)** và hệ sinh thái hạ tầng **2026 (LLVM, Cranelift, MLIR, Copy-and-Patch)**.

---

## 1. Quang phổ Thực thi: Baseline JIT vs Tracing JIT vs Method JIT & Bảo vệ W^X

### Lớp 1 — Bài toán & Trực giác Thực tế

Thực chất một trình biên dịch JIT làm một việc rất đơn giản về mặt nguyên lý: **ghi các byte mã máy thô (ví dụ `0x89 0xF8 0x01 0xF0 0xC3`) vào một vùng RAM và ép CPU nhảy con trỏ lệnh `RIP`/`PC` tới vùng RAM đó để thực thi như một hàm C thật!** Tuy nhiên, hệ điều hành hiện đại cấm tuyệt đối việc thực thi mã từ vùng nhớ `malloc()` thông thường (bảo vệ chống tràn bộ đệm **NX/DEP** — Non-Executable Heap). Hơn thế nữa, chính sách bảo mật **W^X (Write XOR Execute)** cấm một trang nhớ vừa có quyền Ghi (`PROT_WRITE`) vừa có quyền Thực thi (`PROT_EXEC`) tại cùng một thời điểm!

Khi đã vượt qua lớp bảo vệ bộ nhớ của hệ điều hành, câu hỏi thiết kế tiếp theo là: **khi nào thì biên dịch JIT, và biên dịch theo đơn vị nào (1 lệnh bytecode, 1 vết vòng lặp hay cả 1 hàm)?**

### Lớp 2 — Giải phẫu Cơ chế: W^X OS Memory & Ba Trường phái JIT

Trước hết, hãy xem cách một trình biên dịch JIT tối giản cấp phát trang nhớ thực thi an toàn trên Linux x86-64 và macOS Apple Silicon (ARM64):

```c
// minimal_jit_wx.c — Tạo hàm mã máy `int add(int a, int b)` ngay lúc chạy
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <sys/mman.h>

#if defined(__APPLE__) && defined(__aarch64__)
#include <pthread.h>
#endif

int main(void) {
    size_t page_sz = 4096;
#if defined(__APPLE__) && defined(__aarch64__)
    // Apple Silicon dùng MAP_JIT + chuyển quyền theo từng thread (W^X per-thread toggle)
    void *mem = mmap(NULL, page_sz, PROT_READ | PROT_WRITE | PROT_EXEC,
                     MAP_PRIVATE | MAP_ANONYMOUS | MAP_JIT, -1, 0);
    pthread_jit_write_protect_np(0); // Tắt bảo vệ ghi (chỉ cho phép ghi, tạm khóa EXEC trên thread này)
    // ARM64: add w0, w0, w1 (0x0b010000); ret (0xd65f03c0)
    uint32_t code[] = { 0x0B010000u, 0xD65F03C0u };
    memcpy(mem, code, sizeof(code));
    __builtin___clear_cache((char *)mem, (char *)mem + sizeof(code)); // BẮT BUỘC trên ARM64!
    pthread_jit_write_protect_np(1); // Bật lại EXEC, khóa WRITE
#else
    // Linux x86-64: xin RW trước -> ghi mã máy -> chuyển sang RX (W^X nghiêm ngặt!)
    void *mem = mmap(NULL, page_sz, PROT_READ | PROT_WRITE,
                     MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    // x86-64 System V ABI: edi = a, esi = b => lea eax, [rdi + rsi]; ret
    uint8_t code[] = { 0x8D, 0x04, 0x37, 0xC3 };
    memcpy(mem, code, sizeof(code));
    mprotect(mem, page_sz, PROT_READ | PROT_EXEC);
#endif

    typedef int (*AddFn)(int, int);
    AddFn jit_add = (AddFn)mem;
    printf("JIT 17 + 25 = %d\n", jit_add(17, 25)); // In ra 42!
    munmap(mem, page_sz);
    return 0;
}
```

Lưu ý chi tiết tối quan trọng trên **ARM64 / Apple Silicon**: khác với x86-64 có bộ nhớ đệm lệnh/dữ liệu đồng bộ phần cứng (Self-Modifying Code Snoop), kiến trúc ARM64 tách rời Data Cache (D-Cache) và Instruction Cache (I-Cache). Nếu bạn quên gọi `__builtin___clear_cache()` (`sys_icache_invalidate`) sau khi `memcpy` mã máy, CPU sẽ đọc nhầm dữ liệu rác cũ trong I-Cache và văng `SIGILL`!

Khi mở rộng từ ví dụ 4 byte lên cả ngôn ngữ lập trình, các trình biên dịch JIT phân hóa thành ba trường phái kiến trúc:

| Trường phái JIT | Cách thức hoạt động | Ưu điểm nổi bật | Nhược điểm chí mạng | Đại diện thực tế |
| :--- | :--- | :--- | :--- | :--- |
| **Baseline / Template JIT** | Duyệt tuyến tính từng bytecode, xả thẳng 1:1 mẫu mã máy tương ứng (không dựng CFG/SSA). | Biên dịch siêu nhanh (~10–30 MB/s), xóa sạch vòng lặp dispatch & push/pop IP. | Không có tối ưu hóa liên lệnh, không xóa bỏ kiểm tra kiểu dư thừa. | **V8 Sparkplug**, SpiderMonkey Baseline, JSC Baseline. |
| **Tracing JIT** | Ghi lại **một chuỗi lệnh tuyến tính (Trace)** thực sự chạy qua các vòng lặp nóng (xuyên cả qua biên lời gọi hàm!). | Tự động nội tuyến hoàn toàn các lời gọi trong trace; tối ưu cực mạnh vòng lặp số học đồng nhất. | **Trace Explosion / Trace Abortion:** Vòng lặp chứa nhiều nhánh `if/else` ngẫu nhiên hoặc đa hình sinh hàng trăm nhánh phụ đứt đoạn, tốn chi phí biên dịch mà chẳng chạy được bao nhiêu. | **LuaJIT**, **PyPy** (Meta-Tracing). |
| **Method-Based Optimizing JIT** | Biên dịch toàn bộ **một hàm (CFG + SSA)** bằng dữ liệu hồ sơ kiểu (Type Feedback từ IC) thu thập lúc chạy thông dịch. | Xử lý tốt mã rẽ nhánh phức tạp, hàm lớn, đa hình vừa phải; kết hợp tự nhiên với GVN/LICM/RegAlloc. | Phải dựng đồ thị CFG/SSA đầy đủ nên thời gian biên dịch lâu hơn (~vài ms). | **HotSpot C2**, **V8 Maglev/TurboFan**, **JSC DFG/FTL**, **SpiderMonkey Warp**. |

### Lớp 3 — Đánh giá 2026 & Trade-offs

Sau giai đoạn hưng phấn của Tracing JIT thập niên 2008–2015, đến năm 2026 gần như toàn bộ các engine web và ngôn ngữ đa năng (**V8, SpiderMonkey, JavaScriptCore, HotSpot, .NET RyuJIT, Ruby YJIT**) đều quy tụ về **Method-Based Tiered JIT** (hoặc biến thể lai **Lazy Basic Block Versioning — LBBV** trong Ruby YJIT). Tracing JIT vẫn giữ vị thế huyền thoại ở các bài toán vòng lặp khít như LuaJIT cho xử lý gói tin (OpenResty/Nginx) và nhúng game, nhưng tính khó đoán (*performance cliff* khi trace bị hủy) khiến nó không phù hợp cho ứng dụng nghiệp vụ đa nhánh phức tạp.

---

## 2. Biên dịch Đa tầng (Tiered Compilation), `OSR` & `Deoptimization`

### Lớp 1 — Bài toán & Trực giác Thực tế

Bạn vừa mở một trang web hay chạy một script Python: 95% số hàm trong file khởi tạo chỉ chạy đúng **1 lần duy nhất** rồi bỏ, chỉ có 5% số hàm chạy hàng triệu lần bên trong vòng lặp. Nếu mang bộ tối ưu nặng ký (mất 50 ms để chạy SCCP, GVN, LICM, Graph Coloring) đi biên dịch mọi hàm ngay từ lần chạy đầu tiên, thời gian khởi động ứng dụng sẽ chậm thê thảm!

Ngược lại, có những hàm chỉ được gọi **đúng 1 lần duy nhất** (ví dụ `main()`), nhưng bên trong lại chứa một vòng lặp `for (i = 0; i < 100_000_000; i++)`! Nếu cứ đợi hàm `main()` được gọi lại lần thứ hai mới chịu biên dịch JIT, vòng lặp 100 triệu lần đó sẽ kẹt mãi ở trình thông dịch chậm chạp! Hai cơ chế **Tiered Compilation + OSR (On-Stack Replacement)** và **Deoptimization Bailouts** sinh ra để giải quyết trọn vẹn hai bài toán tưởng chừng bất khả thi này.

### Lớp 2 — Giải phẫu Cơ chế: Tháp Đa tầng, OSR Entry & Side-Exit Frame Reconstruction

#### 1. Tháp Biên dịch Đa tầng (Multi-Tiered Pipeline)
Mỗi hàm mang theo hai bộ đếm nhỏ (`invocation_count` và `loop_backedge_count`) cùng bộ đệm Inline Cache thu thập Type Feedback:

```text
  Tier 0: Bytecode Interpreter (0 ms compile, thu thập Type Feedback qua IC)
             |  (nếu invocation + backedge > ~1.000)
             v
  Tier 1: Baseline JIT / Copy-and-Patch (micro-giây compile, xóa dispatch loop)
             |  (nếu backedge > ~10.000 — đủ dữ liệu kiểu ổn định!)
             v
  Tier 2: Mid-Tier CFG JIT (như V8 Maglev / HotSpot C1 / Cranelift: tốc độ biên dịch ~10x peak)
             |  (nếu rất nóng > ~100.000)
             v
  Tier 3: Peak Optimizing SSA JIT (V8 Turboshaft / HotSpot C2 / JSC FTL: LICM, GVN, RegAlloc đỉnh)
```

#### 2. OSR Entry (Thay thế Trên Ngăn xếp ngay giữa Vòng lặp)
Khi vòng lặp `for (i = 0; i < 100_000_000; i++)` trong Tier 0 chạm ngưỡng `backedge == 10.000`:
1. Trình biên dịch JIT tạo ra một phiên bản mã máy đặc biệt của hàm có **điểm nhập OSR (OSR Entry Block)** đặt ngay đầu vòng lặp `i`.
2. Bộ thực thi trích toàn bộ giá trị biến cục bộ hiện hành từ khung Stack của Tier 0 (`i = 10000`, `sum = 49995000`, `arr = 0x55a0...`), đóng gói vào **OSR Buffer**, gỡ khung Tier 0, nạp lại vào đúng các thanh ghi vật lý (`rcx`, `rax`, `rdi`) theo bảng ánh xạ của OSR Entry, rồi `jmp` thẳng vào thân vòng lặp mã máy Tier 2/3! Chương trình chạy tiếp từ `i = 10001` với tốc độ native mà người dùng không hề hay biết!

#### 3. Speculative Guards & Deoptimization (OSR Exit / Bailout)
Để tối ưu hóa mạnh mẽ cho ngôn ngữ động (như biến phép cộng `a + b` trong JS/Python thành một lệnh `add rax, rbx` + `jo bailout` không kiểm tra tràn số, hoặc nội tuyến `obj.x` thành `[rdi + 16]` không tra bảng băm), Tier 2/3 JIT đặt các **Lính canh Suy đoán (Speculative Guards)** cực nhẹ (1–2 chu kỳ CPU) ở đầu đường nóng:

```asm
  ; Giả định suy đoán: `obj` luôn có Shape#2 (Point) và `sum` không tràn int32
  cmp dword ptr [rdi], SHAPE_POINT_ID   ; Guard 1: kiểm tra Hidden Class / Shape
  jne deopt_stub_42                     ; Rẽ vào đường thoát phụ (Side-Exit) nếu gặp Shape lạ!
  mov eax, dword ptr [rdi + 8]          ; Đọc thẳng offset +8 (p.x)
  add esi, eax                          ; Cộng int32 thuần túy!
  jo  deopt_stub_43                     ; Guard 2: cờ tràn Overflow Flag -> Deopt sang float64!
```

Chuyện gì xảy ra nếu ở lần lặp thứ `99.999.999`, đột nhiên có một đối tượng `Point3D` (Shape#7) lọt vào, hoặc phép cộng bị tràn `int32`? Nếu hàm bị hủy bỏ ngang xương, toàn bộ kết quả tính toán suốt 99 triệu lần lặp trước sẽ mất sạch! Đây chính là phép màu của **Deoptimization (Deopt)**:
- **Lúc biên dịch JIT:** Compiler lưu lại một bảng siêu dữ liệu gọn nhẹ ngoài luồng nóng gọi là **Deopt Metadata (Safepoint / FrameState Map)**. Bảng này ghi chính xác tại địa chỉ mã máy của `deopt_stub_42`: *"Bytecode IP tương ứng là `0x0044`; biến cục bộ bytecode `R0 (sum)` đang nằm trong thanh ghi CPU `rsi`, biến `R1 (obj)` nằm ở `rdi`, và nếu đây là hàm đã nội tuyến `Point.dist()` thì khung gọi cha là hàm `main()` tại IP `0x0018`!"*.
- **Lúc Guard thất bại (Bailout):** `deopt_stub_42` đọc bảng Deopt Metadata, **dựng ngược lại từ không khí (reconstruct)** một hoặc nhiều khung ngăn xếp Bytecode Interpreter hoàn chỉnh như chưa từng có JIT tồn tại, khôi phục toàn bộ giá trị từ thanh ghi CPU vào đúng khe `regs[]` trên Stack VM, rồi nhảy về Bytecode Interpreter tại đúng IP `0x0044` để xử lý trường hợp `Point3D` hoặc nâng cấp lên `float64` chuẩn xác 100%!

:::concept Tại sao Deoptimization là Phát minh Vĩ đại nhất của Lịch sử JIT
Nhờ Deoptimization Side-Exit, trình biên dịch JIT **không bao giờ cần sinh mã dự phòng cồng kềnh bên trong vòng lặp nóng** cho các trường hợp biên hiếm gặp (ngoại lệ, tràn số nguyên, thay đổi kiểu động, hàm `eval`). Trình tối ưu được quyền **giả định mọi thứ đều đẹp như C tĩnh trên đường chạy chính** — và đẩy toàn bộ trách nhiệm xử lý tính động về cho Interpreter thông qua cầu nối Deopt Metadata!
:::

### Lớp 3 — Đánh giá 2026 & Trade-offs

Thách thức lớn nhất của hệ thống Deopt là **Deoptimization Loops (Vòng xoáy Tối ưu → Deopt → Tối ưu lại)**: nếu một Guard liên tục thất bại tại cùng một chỗ, JIT cần đếm số lần deopt của hàm; sau khi deopt quá ngưỡng (ví dụ 5 lần), compiler tổng quát hóa dữ liệu feedback (chuyển sang `Polymorphic` hoặc kiểu `Any/Double`) hoặc đánh dấu `never_inline` trước khi biên dịch lại. Ngoài ra, kích thước bảng Deopt Metadata có thể chiếm tới 20–40% dung lượng bộ nhớ của mã máy JIT nếu lưu quá chi tiết, nên các engine 2026 như V8 và Java HotSpot nén Deopt Table bằng **LEB128 delta-encoding** cực kỳ chặt chẽ.

---

## 3. Hệ sinh thái Hạ tầng Biên dịch 2026: LLVM vs Cranelift vs MLIR

### Lớp 1 — Bài toán & Trực giác Thực tế

Ngày nay, gần như không nhóm phát triển ngôn ngữ mới nào (Rust, Swift, Zig, Julia, Mojo, Carbon) tự viết tay từ đầu bộ tối ưu hóa và sinh mã máy cho cả x86-64, ARM64, RISC-V, WebAssembly và GPU. Họ đứng trên vai các **Compiler Backend Infrastructure** dùng chung. Nhưng đến năm 2026, việc chọn bừa "cứ dùng LLVM cho mọi thứ" thường là sai lầm kiến trúc nghiêm trọng. Sự bùng nổ của WebAssembly serverless (cần khởi động dưới 1 ms), các ngôn ngữ lặp nhanh và cuộc cách mạng AI/Tensor Compiler đã chia thế giới Backend thành **ba thế lực rõ rệt: LLVM, Cranelift và MLIR**.

### Lớp 2 — Giải phẫu Cơ chế: Kiến trúc & Điểm ngọt của Ba Gã Khổng lồ

#### 1. LLVM (Phiên bản 19/20+ Năm 2026): Đỉnh cao Thông lượng AOT
- **Cơ chế lõi:** Dùng **LLVM IR** dạng SSA cổ điển (nút `phi` ở đầu Basic Block, `Opaque Pointers ptr` thống nhất mọi kiểu con trỏ từ LLVM 15+), kết hợp **New PassManager** (tối ưu hóa theo CGSCC và Function passes).
- **Hạ bậc mã máy:** Gồm hai đường ống chọn lệnh:
  - **SelectionDAG** (mặc định cho `O2`/`O3`): chuyển từng Basic Block thành đồ thị DAG rồi chọn lệnh cực kỳ tối ưu, nhưng cấp phát bộ nhớ đồ thị DAG rất nặng và chậm.
  - **GlobalISel** (phát triển dần thay FastISel cho `O0`/JIT/ARM64): hạ bậc trực tiếp toàn hàm bằng bảng quy tắc dùng chung không qua DAG, cải thiện tốc độ biên dịch gấp 2–4x.
- **Nhược điểm chí mạng cho JIT & Dev Build:** LLVM là một khối C++ khổng lồ (thư viện liên kết nặng 40–80+ MB), biên dịch hàm ở `-O2` mất vài mili-giây tới hàng giây — quá chậm cho *debug builds* hàng ngày (đó là lý do `rustc` chậm!) và không chấp nhận được cho **JIT Attack/Cold Start** trên trình duyệt hay Edge Serverless.

#### 2. Cranelift (Bytecode Alliance / Wasmtime / `rustc_codegen_cranelift`): JIT & Fast-Backend Thế hệ mới
Được viết hoàn toàn bằng **Rust** (an toàn bộ nhớ tuyệt đối, không lỗ hổng C++ UAF khi biên dịch mã không tin cậy trên Edge Cloud!):
- **IR Sạch sẽ:** CFG-based SSA dùng **Block Arguments** (thay cho `phi`), không có hành vi mơ hồ (Undefined Behavior) kiểu C++ gây bẫy như LLVM.
- **Tối ưu hóa Mid-end bằng E-Graphs (`egg` — Equality Saturation, 2023–2026):** Thay vì chạy hàng chục pass lặp qua lặp lại vướng *Phase Ordering Problem*, Cranelift sử dụng mô hình **Acyclic E-Graphs** kết hợp **GVN** ngay trong cùng một lượt biến đổi: đồ thị lưu trữ nhiều biểu thức tương đương (ví dụ `x * 2` và `x << 1`) cùng lúc trong cấu trúc Union-Find nhỏ gọn và trích xuất ra dạng rẻ nhất!
- **ISLE DSL & `regalloc2`:** Dùng ngôn ngữ đặc tả quy tắc **ISLE** biên dịch thành mã Rust khớp mẫu cực nhanh cho Instruction Selection, và bộ cấp phát **`regalloc2` (Ion)** chạy trên SSA.
- **Kết quả định lượng:** Cranelift biên dịch **nhanh hơn LLVM khoảng 10 lần**, kích thước binary nhỏ chỉ vài MB, và vẫn tạo ra mã máy đạt **~80–90% hiệu năng của `LLVM -O2`**!

#### 3. MLIR (Multi-Level Intermediate Representation): Hạ tầng Đa Phương ngữ cho AI & Ngôn ngữ Miền riêng
Khi biên dịch mô hình Transformer hay nhân ma trận GPU (`MatMul + Softmax`), việc hạ ngay xuống câu lệnh cộng trừ vô hướng `LLVM IR` làm **mất sạch thông tin cấu trúc cấp cao** (như hình dạng Tensor 4D, kích thước Tile, vòng lặp song song GPU). **MLIR** (Chris Lattner, LLVM umbrella) giải quyết bằng kiến trúc mở:
- **Extensible Dialects (Phương ngữ Mở rộng):** Cho phép nhiều tầng trừu tượng cùng chung sống trong **MỘT cây IR duy nhất**: tầng trên dùng phương ngữ `tensor` / `linalg` (phép nhân ma trận cấp cao), tầng giữa dùng `scf` (Structured Control Flow) + `affine` (tối ưu hóa vòng lặp Polyhedral & Tiling cho L1/Shared Memory), tầng dưới hạ dần xuống `gpu` / `nvvm` / `llvm` (**Progressive Lowering**).
- **Regions lồng nhau & Block Arguments:** Một phép toán MLIR (`scf.for`, `linalg.generic`) có thể chứa nguyên các **Regions** (đồ thị CFG lồng bên trong) mang chữ ký Block Arguments chuẩn mực. Năm 2026, MLIR là xương sống của **PyTorch 2 (`torch.compile` / Torch-MLIR)**, **OpenAI Triton**, **Mojo**, **Google IREE/XLA** và nhiều trình biên dịch NPU/TPU.

| Tiêu chí So sánh (2026) | LLVM (19/20+) | Cranelift (Wasmtime / Rust) | MLIR (AI & Domain Compilers) |
| :--- | :--- | :--- | :--- |
| **Ngôn ngữ viết & Kích thước** | C++ (~40–80+ MB lib). | Rust (~3–5 MB, Memory-Safe). | C++ (thuộc hệ sinh thái LLVM). |
| **Hình thái SSA** | Classic `phi` + `Opaque Ptr`. | Block Arguments + Acyclic **E-Graphs**. | Block Arguments + Nested Regions + Dialects. |
| **Tốc độ biên dịch** | Chậm (`SelectionDAG`), tốn RAM. | **Rất nhanh (~10x LLVM)**, ổn định thời gian. | Tùy Dialect hạ tầng (thường hạ xuống LLVM ở cuối). |
| **Chất lượng mã sinh ra** | **Đỉnh cao (100% chuẩn vàng AOT)**. | ~80–90% so với `LLVM -O2` (đủ xuất sắc cho JIT). | Tốt nhất cho **AI/Tensor/GPU Tiling** trước khi hạ về LLVM/PTX. |
| **Ứng dụng lý tưởng** | Release Builds AOT (`clang -O3`, `rustc --release`, `zig`). | Serverless Wasm JIT (`Wasmtime`), Debug Dev Builds, Mid-tier JIT. | Trình biên dịch Deep Learning (`Mojo`, `Triton`, `IREE`, `XLA`). |

---

## 4. Cuộc Cách mạng Copy-and-Patch JIT (CPython 3.13/3.14+ & Stencil Compilation)

### Lớp 1 — Bài toán & Trực giác Thực tế

Trong suốt nhiều năm, các trình thông dịch như **CPython** bị kẹt trong một thế tiến thoái lưỡng nan:
- Nhúng **LLVM** làm JIT thì quá nặng, khởi động chậm hàng trăm mili-giây (phá hỏng kịch bản chạy script Python ngắn hạn!) và phụ thuộc vào đống thư viện C++ khổng lồ.
- Tự viết **Baseline Template JIT** thủ công bằng mã hợp ngữ x86-64 và ARM64 (như V8 Sparkplug) thì đòi hỏi đội ngũ bảo trì hàng chục nghìn dòng code Assembly riêng biệt cho từng CPU (Windows x64 ABI khác System V Linux x64 ABI, khác ARM64 macOS!) — vượt quá khả năng bảo trì của một dự án mã nguồn mở thuần C!

Năm 2021, Haoran Xu và Fredrik Kjolstad công bố công trình đột phá **Copy-and-Patch Compilation** — và đến giai đoạn 2024–2026, kỹ thuật này chính thức trở thành bộ máy JIT thử nghiệm bên trong **CPython 3.13 / 3.14+** (`--enable-experimental-jit`) cũng như nghiên cứu **Deegen** (kế thừa LuaJIT)!

### Lớp 2 — Giải phẫu Cơ chế: Build-Time LLVM Stencils + Runtime `memcpy` & Bit-Patching

Ý tưởng thiên tài của **Copy-and-Patch** là tách đôi công việc biên dịch thành hai thời điểm hoàn toàn cách biệt:

```text
  =====================================================================
  PHA 1: LÚC BUILD TRÌNH BIÊN DỊCH (Build-Time — Chạy 1 lần trên CI!)
  =====================================================================
  1. Viết logic từng opcode (vd: OP_BINARY_ADD_INT) bằng C chuẩn sạch đẹp,
     gắn các biểu tượng giữ chỗ (extern placeholder):
        extern Value _JIT_CONST_LHS;
        extern void  _JIT_CONTINUE(...);
        __attribute__((preserve_none)) void stencil_add_int(...) { ... }
  2. Dùng CLANG/LLVM -O3 biên dịch sang file đối tượng ELF / Mach-O / COFF (.o)!
     -> LLVM làm HẾT công việc nặng: chọn lệnh tối ưu, gộp LEA, cấp phát thanh ghi!
  3. Tool Python trích xuất mảng byte mã máy (.text) và bảng Relocation Holes:
        Stencil_ADD_INT = {
           bytes: [0x48, 0x8B, 0x05, 00, 00, 00, 00,  0x48, 0x01, ..., 0xE9, 00, 00, 00, 00],
           holes: [ { offset: 3, size: 4, sym: "_JIT_CONST_LHS" },
                    { offset: 11, size: 4, sym: "_JIT_CONTINUE" } ]
        }
     -> Đóng gói mảng C hằng số này vào thẳng binary của VM! (HOÀN TOÀN KHÔNG CẦN LLVM LÚC CHẠY!)

  =====================================================================
  PHA 2: LÚC CHẠY CHƯƠNG TRÌNH (Runtime — Tốn vài Nano-giây / Micro-giây!)
  =====================================================================
  Khi một hàm Python nóng cần JIT:
  1. Với mỗi bytecode trong hàm, copy (memcpy) Stencil tương ứng nối tiếp nhau vào trang W^X!
  2. Duyệt danh sách `holes` của stencil đó, điền địa chỉ thật hoặc hằng số vào đúng 4 byte trống:
        *(int32_t *)(emit_buf + 3)  = runtime_lhs_offset;
        *(int32_t *)(emit_buf + 11) = rel32_to_next_stencil; // Hoặc 0 nếu tối ưu Fallthrough!
  3. Đổi W^X sang PROT_EXEC -> Chạy ngay với chất lượng mã cấp LLVM -O3 cục bộ!
```

Đoạn mã Python mô phỏng ngắn gọn dưới đây minh họa chính xác cơ chế nối và vá lỗ hổng (**Stencil Patching**) trên máy thật cho hai lệnh giả lập `LOAD_IMM_A(42)` + `ADD_IMM_A(8)` → nhảy về lệnh tiếp theo bằng bộ mã máy x86-64 thực:

```python
# copy_and_patch_sim.py — Mô phỏng trích xuất & vá Stencil x86-64 thực tế
# Giả sử Clang -O3 lúc build compiler tạo ra 2 stencil sau (x86-64):
#   Stencil 1: mov eax, <HOLE_IMM32>        => b8 [00 00 00 00]
#   Stencil 2: add eax, <HOLE_IMM32>; jmp <HOLE_REL32_NEXT> => 05 [00 00 00 00] e9 [00 00 00 00]
import struct

STENCILS = {
    "LOAD_IMM": {
        "bytes": bytearray([0xB8, 0x00, 0x00, 0x00, 0x00]),
        "holes": [{"offset": 1, "kind": "IMM32", "param": 0}],
    },
    "ADD_IMM_CONT": {
        "bytes": bytearray([0x05, 0x00, 0x00, 0x00, 0x00, 0xE9, 0x00, 0x00, 0x00, 0x00]),
        "holes": [
            {"offset": 1, "kind": "IMM32", "param": 0},
            {"offset": 6, "kind": "REL32_CONT"},  # Lỗ hổng nối tới stencil kế tiếp (hoặc ret!)
        ],
    },
    "RET": {
        "bytes": bytearray([0xC3]),
        "holes": [],
    },
}

def jit_compile_copy_and_patch(ops, base_addr=0x7F00_0000_0000):
    buf = bytearray()
    patches = []
    # Bước 1: Copy thuần túy (memcpy) tất cả các stencil liên tiếp
    for op_name, args in ops:
        st = STENCILS[op_name]
        start_off = len(buf)
        buf.extend(st["bytes"])
        end_off = len(buf)
        for h in st["holes"]:
            patches.append((start_off + h["offset"], end_off, h, args))

    # Bước 2: Vá lỗ hổng (Patching) bằng phép ghi số nguyên cực nhẹ!
    for patch_off, stencil_end, h, args in patches:
        if h["kind"] == "IMM32":
            val = args[h["param"]]
            struct.pack_into("<i", buf, patch_off, val)
        elif h["kind"] == "REL32_CONT":
            # Khi stencil kế tiếp nằm NGAY KẾ BÊN, rel32 = target - (patch_off + 4) = 0!
            # Engine thực tế (CPython/Deegen) thậm chí xóa luôn `jmp` thừa khi rel32 == 0!
            rel32 = stencil_end - (patch_off + 4)
            struct.pack_into("<i", buf, patch_off, rel32)
    return buf

emitted = jit_compile_copy_and_patch([("LOAD_IMM", [42]), ("ADD_IMM_CONT", [8]), ("RET", [])])
print("Emitted x86-64 machine bytes:", " ".join(f"{b:02x}" for b in emitted))
```

Kết quả phát ra đúng chuỗi byte mã máy x86-64 hợp lệ `b8 2a 00 00 00 05 08 00 00 00 e9 00 00 00 00 c3` (`mov eax, 42; add eax, 8; jmp +0; ret`) chỉ trong vài nano-giây mà không cần bất kỳ đồ thị SSA, PassManager hay trình cấp phát thanh ghi nào lúc chạy! Đặc biệt, từ Clang 18–20+, thuộc tính gọi hàm mới `__attribute__((preserve_none))` cho phép giữ tới ~12–14 thanh ghi nóng đi xuyên qua ranh giới giữa các stencil mà không bị ABI ép lưu ra Stack, giúp hiệu năng mã sinh ra của Copy-and-Patch tiến rất sát Tier-2 Baseline JIT!

:::modern2026 Bức tranh Toàn cảnh Ngành Biên dịch Năm 2026: Hợp nhất Tier-0 tới Tier-3 | status=evolved
Nhìn tổng thể từ Chương 0 đến Chương 6, kiến trúc tối ưu nhất cho một ngôn ngữ lập trình hiện đại năm 2026 không còn là sự lựa chọn cực đoan "thuần thông dịch" hay "thuần LLVM", mà là một dây chuyền tích hợp mượt mà:
1. **Frontend siêu tốc:** Hand-written SWAR/SIMD Scanner + Pratt Parser (`lbp`/`rbp`) + Index-based Flattened Arena AST + Bidirectional/Local Constraint Type Checker.
2. **Tier-0 / Tier-1 Khởi động tức thì:** Register Bytecode (hoặc Specialized Stack Bytecode) dùng Tail-Call Dispatch (`musttail`) + Pointer Tagging/NaN-Boxing + Inline Caching -> thăng cấp lên **Copy-and-Patch Stencil JIT** trong vài micro-giây mà không cần thư viện JIT nặng nề.
3. **Tier-2 / Tier-3 Đỉnh cao Thông lượng:** **CFG-based Block-Argument SSA** (như V8 Turboshaft hoặc **Cranelift E-Graphs** với `regalloc2`) kết hợp OSR & Deoptimization Bailouts; hoặc **MLIR → LLVM** cho biên dịch AOT và tăng tốc phần cứng AI/GPU chuyên dụng.
:::

### Lớp 3 — Trade-offs & Lời khuyên Thực hành Cuối sách

Copy-and-Patch không phải viên đạn bạc thay thế toàn bộ Optimizing JIT: vì mỗi Stencil được biên dịch tách rời nhau lúc build, nó **không thể tự chạy LICM hay GVN xuyên qua biên nhiều câu lệnh** (tối ưu chỉ nằm cục bộ bên trong từng opcode hoặc siêu lệnh *Superinstruction*). Tuy nhiên, với chi phí kỹ thuật chỉ bằng 1/10 so với viết Backend JIT truyền thống, tốc độ biên dịch nhanh hơn **10–100 lần LLVM** và tự động hỗ trợ đa kiến trúc (`x86_64`, `aarch64`, `riscv64`) ngay khi biên dịch CPython/VM qua Clang, **Copy-and-Patch** là bệ phóng lý tưởng nhất năm 2026 để biến một máy ảo Bytecode vừa gọn nhẹ vừa đạt hiệu năng thực tế ấn tượng.
