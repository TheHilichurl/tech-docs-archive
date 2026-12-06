# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để hiểu tại sao mã Fortran thường đạt tốc độ tính toán ma trận vượt trội C viết tự nhiên mà không cần thủ thuật `restrict` hay intrinsics AVX thủ công, và tại sao mã Ada/SPARK có thể trả về mảng động mà không cần dùng đến trình cấp phát `malloc` trên heap, ta phải bóc tách thẳng xuống bố cục bộ nhớ (memory layout), bộ mô tả mảng (dope vector), metadata không alias trong LLVM/GCC IR, và kiến trúc runtime tối giản của hai ngôn ngữ.

## 1. Stack, Heap, Secondary Stack & Vòng đời Cấp phát

### Fortran: Tự động Giải phóng `allocatable` vs Vùng Nhớ Tĩnh `save`

Modern Fortran phân biệt rõ bốn vùng lưu trữ:
1. **Stack (Automatic arrays & local scalars):** Biến cục bộ kích thước cố định hoặc mảng tự động `real(dp) :: work(n)` được đặt trên stack (hoặc tự chuyển lên heap khi vượt ngưỡng `-fmax-stack-var-size` của `gfortran` để tránh tràn stack).
2. **Heap với RAII tích hợp (`allocatable`):** Khác với con trỏ thô trong C, biến `allocatable` sở hữu độc quyền vùng nhớ heap (không thể bị trỏ chồng bởi `allocatable` khác) và **tự động gọi `free` khi ra khỏi phạm vi** (kể cả mọi thành phần `allocatable` lồng sâu bên trong kiểu dẫn xuất). Ngoài ra, Fortran hỗ trợ gán tự động cấp phát lại (reallocation on assignment): `y = x` tự động `free` và `malloc` lại `y` nếu kích thước khác nhau.
3. **Heap không sở hữu (`pointer`):** Con trỏ Fortran có thể trỏ vào đối tượng mang thuộc tính `target` hoặc vùng nhớ tự cấp phát, dễ rò rỉ nếu không `deallocate` thủ công — và nghiêm trọng hơn, nó **vô hiệu hóa giả định không alias** cho mọi đối tượng `target` cùng kiểu.
4. **Static/BSS (`save` và biến module):** Nằm cố định trong phân đoạn `.data`/`.bss` của tiến trình.

### Ada: Stack Chính, Secondary Stack & Storage Pools Tất định

Một điểm tinh tế bậc thầy trong kiến trúc runtime GNAT của Ada là cách trả về kiểu có kích thước không xác định tại biên dịch (unconstrained types như `String` hay `Matrix`) **mà không đụng tới heap toàn cục (`malloc`/`free`)**:

- **Primary Stack:** Chứa khung hàm và mọi đối tượng có kích thước biết trước (bao gồm cả kiểu `private` vì phần đặc tả đã lộ kích thước trong `.ads`).
- **Secondary Stack (Ngăn xếp Phụ):** Mỗi task Ada sở hữu một vùng đệm vòng tuyến tính (bump-allocator stack) riêng biệt. Khi hàm `function Read_Line return String` trả về chuỗi dài bất kỳ, kết quả được ghi lên Secondary Stack; ngay khi lời gọi kết thúc ở caller và giá trị được sao chép hoặc hết phạm vi khối `declare`, con trỏ đỉnh Secondary Stack chỉ việc **lùi lại bằng 1 lệnh cộng/trừ con trỏ $O(1)$**, không bao giờ gây phân mảnh heap (heap fragmentation) trong hệ thống nhúng chạy liên tục nhiều năm!
- **Deterministic Storage Pools (`System.Storage_Pools`):** Khi bắt buộc dùng cấp phát động (`new Node_T`), Ada cho phép gắn bất kỳ kiểu `access` nào vào một pool cố định kích thước (fixed-block pool hoặc arena) do lập trình viên định nghĩa, bảo đảm thời gian cấp phát $O(1)$ và không bao giờ gọi `malloc` của hệ điều hành.

## 2. Bố cục Bộ nhớ Column-Major, Dope Vector & Bẫy C Raw Pointer

### Cấu trúc Dope Vector (`CFI_cdesc_t`) của Fortran

Khi truyền một mảng giả định hình dạng `real(dp) :: a(:,:)` trong Fortran, tham số thực sự đặt vào thanh ghi/stack không phải con trỏ trần `double*`, mà là con trỏ trỏ tới một **Array Descriptor (Dope Vector)** được chuẩn hóa hoàn toàn từ Fortran 2018 qua tệp tiêu đề C `ISO_Fortran_binding.h` (`CFI_cdesc_t`):

```text
+=======================================================================+
|         FORTRAN ARRAY DESCRIPTOR / DOPE VECTOR (CFI_cdesc_t)          |
+-----------------------------------------------------------------------+
|  +0x00  base_addr   : void*      (Địa chỉ phần tử đầu tiên)           |
|  +0x08  elem_len    : size_t     (Kích thước 1 phần tử, vd 8 bytes)   |
|  +0x10  version     : int        (Phiên bản ABI descriptor)           |
|  +0x14  rank        : uint8_t    (Số chiều: 0 .. 15)                  |
|  +0x15  type        : int8_t     (Mã kiểu: CFI_type_double, ...)      |
|  +0x16  attribute   : uint8_t    (allocatable / pointer / other)      |
|  +0x17  extra       : uint8_t    (padding / cờ nội bộ compiler)       |
+-----------------------------------------------------------------------+
|  dim[0] (Chiều 1 - Liên tục trong bộ nhớ Column-Major):               |
|    lower_bound : ptrdiff_t  (vd: -1 cho ghost cell)                   |
|    extent      : ptrdiff_t  (số phần tử chiều 1: nx)                  |
|    sm          : ptrdiff_t  (byte stride: 8 bytes nếu contiguous)     |
+-----------------------------------------------------------------------+
|  dim[1] (Chiều 2 - Bước nhảy cột):                                    |
|    lower_bound : ptrdiff_t  (vd: 1)                                   |
|    extent      : ptrdiff_t  (số phần tử chiều 2: ny)                  |
|    sm          : ptrdiff_t  (byte stride: nx * 8 bytes)               |
+=======================================================================+

Bố cục Column-Major cho A(3, 2) (chỉ số 1 biến thiên nhanh nhất):
Địa chỉ tăng dần ->  [ A(1,1) | A(2,1) | A(3,1) | A(1,2) | A(2,2) | A(3,2) ]
                     <----- Cột 1 (contiguous) ----><----- Cột 2 ------>
```

### Tại sao Quy tắc Không Alias + Column-Major Dope Vector Đánh bại Con trỏ C trong SIMD Auto-Vectorization?

Hãy xét phép tính lõi tuyến tính `DAXPY` viết bằng C so với Fortran:
```c
// C: Trình biên dịch BẮT BUỘC giả định y và x có thể chồng lấn bộ nhớ!
void daxpy_c(int n, double a, const double *x, double *y) {
    for (int i = 0; i < n; ++i) {
        y[i] = a * x[i] + y[i];
    }
}
```

Trong C, nếu người gọi truyền `daxpy_c(n, a, buf, buf + 1)`, ghi vào `y[i]` sẽ thay đổi `x[i+1]` của vòng lặp kế tiếp (loop-carried true dependency). Do không có đảm bảo tĩnh, trình biên dịch LLVM/GCC buộc phải chọn một trong hai phương án tốn kém:
1. Tắt hoàn toàn vector hóa SIMD và chạy từng phần tử một (scalar fallback).
2. Phát sinh mã **Runtime Alias Versioning** — chèn nhánh kiểm tra `(y + n <= x) || (x + n <= y)` lúc chạy và nhân đôi kích thước mã máy (1 bản vector AVX-512, 1 bản scalar), làm phình I-cache và hỏng dự đoán nhánh khi `n` nhỏ hoặc nhiều mảng đầu vào (với $k$ mảng, số cặp kiểm tra tăng theo $O(k^2)$!).

Ngược lại, **chuẩn ISO Fortran quy định luật Không Alias Nghiêm ngặt (Strict Non-Aliasing Rule)**: *nếu một tham số hình thức bị sửa đổi bên trong thủ tục, nó không bao giờ được phép chồng lấn vùng nhớ với bất kỳ tham số hình thức nào khác hoặc biến toàn cục nào được truy cập trong cùng thủ tục đó* (trừ khi mang thuộc tính `pointer`/`target` tường minh). Nhờ luật ngôn ngữ này:

- Frontend `flang-new` / `ifx` tự động gắn thuộc tính **`noalias`** trực tiếp lên toàn bộ tham số mảng trong LLVM IR (tương đương việc mọi con trỏ C đều tự động có `__restrict__`, nhưng được chuẩn hóa và an toàn nhờ hệ kiểm tra biên).
- Kết hợp với dope vector mang sẵn `extent` và cờ `contiguous` (biết chắc `dim[0].sm == sizeof(double)`), bộ tối ưu hóa LLVM Loop Vectorizer / Intel Vectorizer thực hiện thẳng **strip-mining**, **unroll-and-jam**, **loop interchange** (đưa chỉ số đầu tiên vào vòng trong cùng khớp Column-Major), và sinh thẳng chuỗi lệnh **AVX-512 FMA (`vfmadd213pd zmm0, zmm1, [rsi + rax*8]`)** không một nhánh kiểm tra alias nào!

:::concept Khác biệt LLVM IR giữa C Raw Pointer và Fortran `contiguous` Array
Trong LLVM IR sinh ra bởi `clang -O3`, chữ ký hàm C là `define void @daxpy_c(i32 %n, double %a, ptr %x, ptr %y)` — thiếu `noalias` và thiếu biên không tràn. Trong LLVM IR sinh ra bởi `flang-new -O3` hoặc `ifx -O3` từ thủ tục Fortran `contiguous`, tham số được hạ cấp thành `ptr noalias readonly %x, ptr noalias %y` kèm `!alias.scope` và độ dài bất biến vòng lặp. Với các nhân vật lý có 8–12 trường mảng (vận tốc, áp suất, mật độ, năng lượng...), C phải sinh tổ hợp kiểm tra chồng lấn $C^2_{12} = 66$ cặp địa chỉ hoặc từ bỏ vector hóa, trong khi Fortran phát sinh mã SIMD sạch tuyệt đối ngay từ biên dịch.
:::

## 3. Ánh xạ Bộ nhớ Cấp Bit, Fat Pointer & Vtable của Ada

Ada được sinh ra để lập trình trực tiếp trên thanh ghi phần cứng máy bay và giao thức truyền tin nhị phân (MIL-STD-1553, ARINC 429) **mà không bao giờ phải dịch bit thủ công bằng phép `&`, `|`, `<<` dễ lỗi endianness như C**:

### Representation Clauses & `Scalar_Storage_Order`

Lập trình viên mô tả chính xác từng bit của bản ghi bằng mệnh đề biểu diễn (Representation Clause); trình biên dịch tự tính toán mọi mặt nạ dịch bit và chuyển đổi Big-Endian/Little-Endian tự động theo `Scalar_Storage_Order`:

```ada
-- Ada 2022: Ánh xạ chính xác từng bit thanh ghi ARINC 429 (32-bit, Big-Endian an toàn)
with System;
package Avionics_Bus is
   type Label_8   is mod 2**8;
   type SDI_2     is mod 2**2;
   type Data_19   is mod 2**19;
   type SSM_2     is mod 2**2;
   type Parity_1  is mod 2**1;

   type ARINC_429_Word is record
      Label  : Label_8;
      SDI    : SDI_2;
      Data   : Data_19;
      SSM    : SSM_2;
      Parity : Parity_1;
   end record
     with Size => 32,
          Bit_Order => System.Low_Order_First,
          Scalar_Storage_Order => System.Low_Order_First;

   for ARINC_429_Word use record
      Label  at 0 range  0 ..  7;
      SDI    at 0 range  8 ..  9;
      Data   at 0 range 10 .. 28;
      SSM    at 0 range 29 .. 30;
      Parity at 0 range 31 .. 31;
   end record;
end Avionics_Bus;
```

### Fat Pointer cho Unconstrained Array & Vtable cho Tagged Type

Khi Ada truyền một mảng không ràng buộc (`String` hoặc `Sample_Array`) hoặc giữ con trỏ `access all String`, nó dùng **Fat Pointer** 16 byte trên kiến trúc 64-bit: 8 byte trỏ tới vùng dữ liệu (`P_ARRAY`) và 8 byte trỏ tới khối biên (`P_BOUNDS` chứa `{LB0, UB0}`). Điều này khiến mọi truy cập `A(I)` đều biết chính xác biên dưới và biên trên mà không cần truyền thêm tham số `size_t len` rời rạc.

Với lập trình hướng đối tượng (`type Sensor is tagged record ...`), Ada nhúng con trỏ ẩn `_Tag` (tương đương `vptr` của C++) ở offset `+0x00` trỏ tới **Dispatch Table (vtable)** tĩnh đặt trong `.rodata`. Tuy nhiên, khác với Java hay C++ khi dùng con trỏ ảo, trong Ada **lời gọi điều phối tĩnh là mặc định**; điều phối động (dynamic dispatch qua vtable) chỉ xảy ra khi đối tượng có kiểu class-wide (`Sensor'Class`), giúp phân tích WCET và loại bỏ vtable hoàn toàn trong mã SPARK/Ravenscar.

## 4. Pipeline Biên dịch AOT & Runtime Siêu nhẹ

Cả Fortran và Ada đều là ngôn ngữ biên dịch **AOT (Ahead-Of-Time)** thuần mã máy, không máy ảo, không JIT, không Garbage Collector. Điểm thú vị ở năm 2026 là sự phân nhánh hai kiến trúc compiler hiện đại:

```text
[1] PIPELINE FORTRAN HIỆN ĐẠI (LLVM Flang / Intel ifx)
Fortran 2023 Source (.f90)
   │
   ▼  Frontend Parser & Semantic Analysis (No-Alias, Rank, Pure/Elemental)
HLFIR / FIR (High-Level Fortran IR trên nền tảng MLIR)
   │  ├── Array Expression Fusion (triệt tiêu mảng tạm)
   │  ├── Loop Interchange & Contiguous Specialization
   │  └── Do Concurrent -> OpenMP / GPU MLIR Lowering
   ▼
LLVM IR (gắn metadata `noalias`, `tbaa`, `llvm.loop.vectorize`)
   │
   ▼  LLVM Backend (AVX-512 / ARM SVE2 / NVIDIA PTX / AMD AMDGPU)
Native Binary + libFortranRuntime (không GC, chỉ hỗ trợ I/O & Coarray)

[2] PIPELINE ADA / SPARK HAI NHÁNH SONG SONG (GNAT + GNATprove)
Ada 2022 / SPARK Source (.ads / .adb)
   │
   ├──► [Nhánh Biên dịch Native]
   │      GNAT Frontend ──► Gigi (Tree Translator) ──► GCC GIMPLE/RTL
   │         ──► Native Binary + Zero-Footprint (ZFP) / Light-Tasking Runtime
   │             (Có thể tắt runtime check `-gnatp` nếu nhánh SPARK đã chứng minh!)
   │
   └──► [Nhánh Chứng minh Hình thức]
          gnat2why ──► Flow Analysis (Init/Global/Depends)
                   ──► Why3 VC Generator ──► SMT Solvers (Z3, CVC5, Alt-Ergo)
                   ──► Chứng nhận AoRTE & Functional Correctness (0 byte runtime!)
```

Kiến trúc MLIR (`HLFIR`/`FIR`) của Flang/ifx giữ lại toàn bộ ngữ nghĩa đại số mảng bậc cao lâu hơn rất nhiều so với việc hạ cấp sớm về con trỏ phẳng như C/Clang, nhờ đó tối ưu hóa hợp nhất biểu thức mảng trước khi xuống LLVM IR. Trong khi đó, nhánh đôi của GNAT/SPARK tách bạch hoàn toàn chi phí kiểm chứng toán học sang thời điểm biên dịch: toàn bộ hợp đồng `Pre`/`Post`, `Loop_Invariant`, và mã `Ghost` biến mất hoàn toàn khỏi tệp nhị phân đích, để lại một mã máy gọn nhẹ có thể chạy trên vi điều khiển Cortex-M hay bộ xử lý không gian LEON3 chỉ với vài chục kilobyte RAM.
