# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để tối ưu hóa mã GPU vượt qua mức trung bình, kỹ sư phải nhìn xuyên qua cú pháp CUDA, Triton hay WGSL để thấy chính xác **những gì xảy ra trên silicon của Streaming Multiprocessor (SM)** và **đường ống biên dịch trung gian**. Một thay đổi nhỏ ở tầng cú pháp — thêm một biến cục bộ, đổi chiều duyệt mảng 2D, hay chọn kích thước khối không chia hết cho 32 — có thể kích hoạt những bước nhảy gãy hiệu năng từ 4 lần đến 32 lần do cấu trúc vật lý của bộ lập lịch Warp, bộ nhớ SRAM phân ngân (banked SRAM) và đường ống cấp phát thanh ghi.

## 1. Kiến trúc SIMT trên SM: Warp, Lập lịch Ẩn Độ trễ & Phân kỳ

CPU hiện đại (x86-64/ARM64) dành tới hơn 60% diện tích transistor cho các cơ chế giảm độ trễ của một luồng đơn: bộ dự đoán nhánh (branch predictor), bộ thực thi ngoài thứ tự (Out-of-Order Execution), bộ đệm đổi tên thanh ghi (ROB) và hàng chục megabyte L2/L3 Cache. GPU đi theo triết lý ngược lại hoàn toàn (**Throughput-Oriented Architecture**): loại bỏ phần lớn logic điều khiển phức tạp để nhường diện tích cho hàng nghìn đơn vị tính toán (ALU, Tensor Cores) và một **Register File khổng lồ** nhằm **ẩn độ trễ (latency hiding)** bằng chuyển đổi ngữ cảnh không chi phí (zero-overhead context switching).

```text
+=============================================================================+
|             STREAMING MULTIPROCESSOR (SM - NVIDIA Ampere/Hopper)            |
+=============================================================================+
|  [ Sub-Partition 0 ]  [ Sub-Partition 1 ]  [ Sub-Partition 2 ]  [ Sub-P 3 ] |
|  - Warp Scheduler     - Warp Scheduler     - Warp Scheduler     - Warp Sch. |
|  - Dispatch Unit      - Dispatch Unit      - Dispatch Unit      - Dispatch  |
|  - 64 KB Reg File     - 64 KB Reg File     - 64 KB Reg File     - 64 KB RF  |
|  - FP32 / INT32 ALU   - FP32 / INT32 ALU   - FP32 / INT32 ALU   - ALU       |
|  - Tensor Core        - Tensor Core        - Tensor Core        - Tensor C. |
+-----------------------------------------------------------------------------+
|            Load/Store Units (LD/ST)  |  Special Function Units (SFU)        |
+-----------------------------------------------------------------------------+
|  Unified L1 Data Cache / Shared Memory SRAM (128 KB - 228 KB, 32 Banks)     |
|  [Bank 0][Bank 1][Bank 2] ... [Bank 31]  (4 bytes/bank/cycle -> 128 B/cyc)  |
+=============================================================================+
                                      |
                                      v  (Crossbar Interconnect)
+=============================================================================+
|       Shared L2 Cache (40 MB - 96 MB)  <--->  HBM3 / HBM3e (3.35 - 8 TB/s)  |
+=============================================================================+
```

Đơn vị lập lịch phần cứng nhỏ nhất trên GPU NVIDIA là **Warp gồm 32 luồng** (trên AMD RDNA là Wave32/64, CDNA là Wave64, Intel Xe là Subgroup 8/16/32). Toàn bộ 32 luồng của một Warp được giữ sẵn trạng thái thanh ghi trên Register File vật lý suốt vòng đời của Thread Block. Tại mỗi chu kỳ xung nhịp, **Warp Scheduler** chọn một warp đang sẵn sàng (eligible) để phát lệnh; nếu warp đó vừa phát lệnh `LDG` đọc HBM và phải đợi ~450 chu kỳ (`Long Scoreboard Stall`), bộ lập lịch ngay lập tức chuyển sang phát lệnh cho warp khác trong **đúng 0 chu kỳ chuyển đổi** (không cần lưu/khôi phục thanh ghi vào RAM như context switch của hệ điều hành).

### Warp Divergence & Independent Thread Scheduling

Khi một lệnh rẽ nhánh `if (cond)` khiến một phần trong 32 luồng đi nhánh `A` và phần còn lại đi nhánh `B`, GPU không thể chạy song song hai luồng lệnh khác nhau trên cùng một Warp Scheduler. Trước kiến trúc Volta (SM 7.0), cả warp dùng chung một bộ đếm chương trình (PC) và một ngăn xếp hội tụ (SIMT stack). Từ Volta trở đi, NVIDIA áp dụng **Independent Thread Scheduling**: mỗi luồng trong warp có PC và trạng thái ngăn xếp riêng, cho phép các luồng phân kỳ đan xen thực thi tinh vi hơn (thậm chí tránh deadlock khi dùng khóa spinlock giữa hai luồng cùng warp). Tuy nhiên, **chi phí tuần tự hóa phần cứng vẫn giữ nguyên**: ở mỗi chu kỳ, Warp Scheduler chỉ phát được một lệnh cho nhóm luồng đang có chung PC, làm thông lượng hiệu dụng giảm xuống `1 / số_nhánh_phân_kỳ`. Vì vậy, việc gom dữ liệu theo nhóm đồng nhất hoặc dùng lệnh predication (`SEL`, `tl.where`, `select`) vẫn là quy tắc sống còn.

## 2. Global HBM Coalescing vs Shared Memory 32-Bank Conflicts

Sự khác biệt giữa một kernel đạt 3 TB/s và một kernel lê lết ở 150 GB/s gần như luôn quy về hai cơ chế vật lý: **Coalescing trên HBM** và **Bank Conflicts trên SRAM**.

### 2.1. Global Memory Coalescing (Gom Giao dịch 32-byte Sector)

Hệ thống bộ nhớ toàn cục của GPU NVIDIA không đọc từng byte riêng lẻ mà truyền dữ liệu theo đơn vị **Sector 32 byte** (4 sector tạo thành 1 L1/L2 Cache Line 128 byte). Khi 32 luồng trong cùng một warp đồng thời thực thi lệnh đọc `float val = arr[idx]`:
- **Truy cập liên tiếp (Coalesced, stride = 1)**: 32 luồng đọc 32 số `float` (128 byte) liên tiếp, căn chỉnh 128-byte. Bộ điều khiển bộ nhớ gom toàn bộ 32 yêu cầu thành **đúng 4 sector (1 cache line)** — hiệu suất băng thông đạt **100%**.
- **Truy cập nhảy cóc (Strided, stride = 32)**: Mỗi luồng đọc cách nhau 128 byte. Cả 32 luồng rơi vào **32 sector hoàn toàn khác nhau**; GPU buộc phải kéo `32 × 32 = 1.024 byte` từ HBM chỉ để dùng 128 byte, lãng phí **87.5%** băng thông (và lên tới **96.8%** nếu mỗi luồng chỉ đọc 1 byte `int8`/`fp8` rời rạc).

### 2.2. Shared Memory 32-Bank Conflicts & Kỹ thuật XOR Swizzling

Shared Memory (SRAM trên SM) được chia thành **32 ngân hàng bộ nhớ độc lập (32 Banks)** có độ rộng mỗi bank là **4 byte (32-bit)**, ánh xạ xoay vòng theo địa chỉ:

$$\text{bank\_id} = \left\lfloor \frac{\text{byte\_address}}{4} \right\rfloor \bmod 32$$

Nếu 32 luồng trong cùng một warp đọc 32 địa chỉ rơi vào 32 bank khác nhau (hoặc đọc cùng **một** địa chỉ duy nhất — cơ chế phần cứng **Broadcast**), toàn bộ truy cập hoàn tất trong **1 chu kỳ** (128 byte/chu kỳ). Ngược lại, nếu $k$ luồng truy cập vào $k$ địa chỉ **khác nhau** nhưng có chung `bank_id`, bộ điều khiển SRAM buộc phải phát tuần tự $k$ giao dịch (**$k$-way Bank Conflict**). Trường hợp kinh điển là đọc theo cột của mảng `__shared__ float tile[32][32]`: phần tử `tile[t][0]` có độ lệch `t * 32` float, tất cả 32 luồng cùng rơi vào **Bank 0**, gây ra **32-way Bank Conflict** làm chậm truy cập SRAM đi đúng 32 lần!

Để triệt tiêu xung đột này mà vẫn giữ khả năng vector hóa 128-bit (`LDS.128` / `TMA`), hai kỹ thuật kinh điển được áp dụng trong CUDA và tự động sinh ra bởi trình biên dịch Triton/CUTLASS:
1. **Padding cổ điển**: Khai báo `__shared__ float tile[32][33]`. Mỗi hàng lệch thêm 1 bank nên cột `tile[t][c]` nằm rải đều trên 32 bank khác nhau. Nhược điểm: lãng phí ~3% SRAM và **phá vỡ độ căn chỉnh 16-byte** của các hàng lẻ, làm hỏng lệnh tải vector `float4` hoặc `ldmatrix` của Tensor Core.
2. **XOR Swizzling (Chuẩn CUTLASS / Triton)**: Giữ nguyên kích thước lũy thừa của 2 `[32][32]` (bảo toàn 100% căn chỉnh 16-byte cho Tensor Core), nhưng hoán vị chỉ số cột bằng phép XOR với chỉ số hàng: `swizzled_col = col ^ row`. Vì phép XOR là song ánh (bijection) trên tập `[0..31]`, mỗi hàng vẫn chứa đủ 32 phần tử ở 32 bank khác nhau, đồng thời mỗi cột cũng ánh xạ sang 32 bank phân biệt hoàn toàn!

```cpp
// CUDA C++: So sánh Truy cập gây 32-way Bank Conflict vs XOR Swizzling (0 conflict, giữ align 16B)
__global__ void transpose_swizzled_32x32(
    const float* __restrict__ in,
    float* __restrict__ out,
    int width
) {
    // Không cần padding [32][33]: giữ nguyên kích thước 32x32 giúp căn chỉnh hoàn hảo 128-byte
    __shared__ float smem[32][32];

    int x = blockIdx.x * 32 + threadIdx.x;
    int y = blockIdx.y * 32 + threadIdx.y;

    // Ghi vào Shared Memory với XOR Swizzling: hàng y, cột (threadIdx.x ^ threadIdx.y)
    // Khi threadIdx.y cố định và threadIdx.x chạy 0..31 -> vẫn truy cập đủ 32 bank (0 conflict)
    int swizzled_col_w = threadIdx.x ^ threadIdx.y;
    smem[threadIdx.y][swizzled_col_w] = in[y * width + x];
    __syncthreads();

    // Đọc chuyển vị (theo cột logic cũ): đảo vai trò threadIdx.x và threadIdx.y
    // Nhờ XOR: với threadIdx.x chạy 0..31, bank = (threadIdx.x * 32 + (threadIdx.y ^ threadIdx.x)) % 32
    // = (threadIdx.y ^ threadIdx.x) -> 32 giá trị phân biệt -> 0 Bank Conflict!
    int out_x = blockIdx.y * 32 + threadIdx.x;
    int out_y = blockIdx.x * 32 + threadIdx.y;
    int swizzled_col_r = threadIdx.y ^ threadIdx.x;
    out[out_y * width + out_x] = smem[threadIdx.x][swizzled_col_r];
}
```

## 3. Register File, Register Spill & Nghịch lý SM Occupancy

Mỗi SM có ba tài nguyên phần cứng hữu hạn quyết định số lượng luồng tối đa có thể cư trú đồng thời (**SM Occupancy**):
- **Register File**: 65.536 thanh ghi 32-bit (256 KB) trên mỗi SM (Ampere/Hopper/Blackwell), tối đa 255 thanh ghi/luồng.
- **Shared Memory**: tối đa 164 KB (A100) đến 228 KB (H100/B200) trên mỗi SM.
- **Giới hạn phần cứng cố định**: tối đa 2048 luồng (64 warps) và 32 Thread Blocks trên mỗi SM (H100).

**Cạm bẫy lượng tử hóa thanh ghi (Register Allocation Granularity)**: Nếu một kernel dùng 32 thanh ghi/luồng, SM có thể chứa đủ `65.536 / 32 = 2048` luồng (100% Occupancy). Nhưng chỉ cần thêm 1 biến tạm khiến `ptxas` nâng lên **33 thanh ghi/luồng** (làm tròn theo bội số cấp phát phần cứng), số luồng tối đa trên SM lập tức rơi thẳng xuống còn ~1536 hoặc 1024 luồng (50–75% Occupancy) — tạo ra một **vách đá occupancy (occupancy cliff)**.

Nếu lập trình viên ép giảm số thanh ghi bằng `__launch_bounds__(256, 4)` hoặc cờ `--maxrregcount=32` quá gắt, `ptxas` buộc phải thực hiện **Register Spill**: đẩy các biến tràn ra **Local Memory** (bộ nhớ riêng từng luồng thực chất nằm trên HBM và chỉ đi qua L1/L2 Cache), biến phép đọc 1 chu kỳ thành lệnh `LDL`/`STL` tốn hàng chục đến hàng trăm chu kỳ.

:::concept Nghịch lý Occupancy (Volkov's Law): Tại sao 50% Occupancy thường nhanh hơn 100%?
Một sai lầm kinh điển của kỹ sư mới tối ưu GPU là coi 100% SM Occupancy như đích đến tối thượng. Theo nguyên lý định luật Little ứng dụng cho vi kiến trúc GPU (được Vasily Volkov chứng minh kinh điển), độ đồng thời cần thiết để che giấu độ trễ bằng `Độ_trễ × Thông_lượng`, và có thể đến từ **hai nguồn**: **TLP** (Thread-Level Parallelism — nhiều warp luân phiên, tức Occupancy cao) hoặc **ILP** (Instruction-Level Parallelism — mỗi luồng tự phát nhiều lệnh độc lập và giữ nhiều phần tử trong thanh ghi để tái sử dụng, tức Register Tiling). Trong các kernel GEMM hoặc FlashAttention tối ưu nhất (CUTLASS/Triton), mỗi luồng thường dùng 128–255 thanh ghi để giữ toàn bộ mảnh tích lũy `acc` trong Register File; Occupancy lúc này chỉ còn 25–50%, nhưng lưu lượng đọc Shared Memory và HBM giảm mạnh tới 4–8 lần, giúp đạt >90% đỉnh TFLOPS mà kernel 100% Occupancy không bao giờ chạm tới được.
:::

## 4. Đường ống Biên dịch: CUDA PTX→SASS, Triton MLIR→LLVM & WGSL→SPIR-V

Hiểu đường ống hạ mã (lowering pipeline) giúp kỹ sư chẩn đoán chính xác vì sao mã nguồn sạch lại sinh ra mã máy chậm:

```text
[1] CUDA C++ Pipeline:
  kernel.cu ──(nvcc/clang)──> NVVM IR (LLVM) ──> PTX (Virtual ISA, ∞ regs)
                                                    │
                                         (ptxas / Driver JIT)
                                                    v
                                         SASS (Native GPU ISA, 255 regs,
                                               stall control codes, dual-issue)

[2] OpenAI Triton Pipeline:
  @triton.jit Python AST ──> TTIR (Triton MLIR, Tensor-level, layout-agnostic)
                                │  (ConvertTritonToTritonGPU pass)
                                v
                             TTGIR (TritonGPU MLIR: Blocked/Swizzled/MMA layouts,
                                    Software Pipelining, Shared Mem allocation)
                                │  (Lower to LLVM Dialect)
                                v
                             LLVM IR ──> PTX (NVIDIA) / AMDGCN (AMD) / SPIR-V (Intel)
                                │
                                v
                             SASS (.cubin) / HSACO (.hsaco)

[3] WebGPU WGSL Pipeline:
  shader.wgsl ──(Tint / Naga)──> Validation (Uniformity + Type + Bounds Clamp)
                                    │
                   ┌────────────────┼────────────────┐
                   v                v                v
            SPIR-V (Vulkan)   MSL (Apple Metal)  DXIL (Direct3D 12)
                   │                │                │
                   v                v                v
          Vendor Driver Compiler (NVIDIA / AMD / Apple / Qualcomm Native ISA)
```

Ba điểm mấu chốt cần khắc sâu trong chuỗi biên dịch này:
1. **PTX không phải mã máy thật**: PTX (Parallel Thread Execution) là một hợp ngữ ảo có số lượng thanh ghi vô hạn dạng SSA (`%f1`, `%f2`...) để đảm bảo tính tương thích xuôi qua các thế hệ GPU. Mọi quyết định sinh tử về **Register Allocation**, **Register Spilling**, **Instruction Scheduling** và chèn mã chờ đồng bộ (**Wait Barriers / Stall Counts** trong từng word lệnh 128-bit) chỉ thực sự diễn ra ở bước **`ptxas` → SASS**. Vì vậy, khi kiểm toán hiệu năng ở mức vi mô, kỹ sư phải đọc `cuobjdump -sass` (hoặc mục Source/SASS trong Nsight Compute) chứ không chỉ dừng ở PTX.
2. **Ma thuật của Triton nằm ở tầng TTGIR (TritonGPU MLIR)**: Ở tầng TTIR, `tl.dot` chỉ là một phép nhân ma trận trừu tượng. Khi bước sang **TTGIR**, các pass MLIR gán thuộc tính `#triton_gpu.blocked`, `#triton_gpu.shared` (kèm các tham số `vec`, `perPhase`, `maxPhase` tạo XOR swizzling tự động) và `#triton_gpu.nvidia_mma` (cho Tensor Core). Nếu muốn biết tại sao một kernel Triton bị tràn thanh ghi hay không kích hoạt được `cp.async`, hãy đặt `MLIR_ENABLE_DUMP=1` hoặc đọc tệp `.ttgir` trong `~/.triton/cache/` thay vì đoán mò ở tầng Python.
3. **WGSL chịu hai tầng dịch thuật (Double Compilation)**: Mã WGSL được Tint (Chrome/Dawn) hoặc Naga (Firefox/wgpu) dịch thành SPIR-V/MSL/DXIL kèm các lệnh kẹp biên (`clamp(idx, 0u, len - 1u)`) để bảo đảm an toàn sandbox, rồi mới được trình biên dịch của driver GPU dịch lần hai xuống ISA phần cứng. Bước kẹp biên này thường được driver loại bỏ (hoist/eliminate) khi vòng lặp có cận rõ ràng, nhưng với truy cập gián tiếp (`arr[indices[i]]`), chi phí lệnh kiểm tra biên vẫn tồn tại trong vòng lặp nóng.

```bash
# Kiểm tra trực tiếp số thanh ghi, local memory spill và mã máy SASS sinh ra từ CUDA & Triton
nvcc -O3 -arch=sm_90a --ptxas-options=-v kernel.cu -o kernel.out
# Mẫu output ptxas cần đọc kỹ:
# ptxas info : Used 64 registers, 49152 bytes smem, 0 bytes stack frame, 0 bytes spill stores, 0 bytes spill loads

# Giải mã mã máy SASS thực tế (tìm lệnh LDL/STL báo hiệu spill, hoặc HMMA/WGMMA xác nhận Tensor Core)
cuobjdump --dump-sass kernel.out | Select-String -Pattern "WGMMA|HMMA|LDG\.E\.128|LDL|STL"

# Xuất toàn bộ đường ống IR của Triton (.ttir, .ttgir, .llir, .ptx) để kiểm toán layout và swizzling
$env:TRITON_KERNEL_DUMP="1"; $env:TRITON_DUMP_DIR="./triton_ir_dump"; python bench_gemm.py
```

Với bức tranh nội tại về phần cứng SM, bộ nhớ HBM/SRAM và đường ống hạ mã đã hoàn toàn minh bạch, Chương 5 sẽ tiến lên biên giới tiếp theo: **mô hình đồng thời đa tầng (Memory Model, Async Pipelines, Streams)** và **giao tiếp FFI / Zero-Copy xuyên ranh giới Host–Device và đa ngôn ngữ**.
