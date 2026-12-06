# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu cú pháp cốt lõi chỉ cho thấy cách khai báo biến và vòng lặp, thì các idioms độc bản mới là lý do Fortran vẫn thống trị các siêu máy tính Exascale (Frontier, Aurora, El Capitan) còn Ada/SPARK là lựa chọn hàng đầu trong phần mềm điều khiển bay (Boeing 787, Airbus A350, hệ thống không lưu iFACTS, vệ tinh ESA). Chương này giải phẫu hai trụ cột bản sắc: **tính thuần toán học hướng vector hóa của Modern Fortran 2018/2023** và **lập trình theo hợp đồng kết hợp chứng minh hình thức SMT của Ada 2022/SPARK**.

## 1. Modern Fortran 2018/2023: Idioms Giải phóng Bộ tối ưu hóa SIMD & GPU

Trong C/C++, một vòng lặp xử lý mảng trông đơn giản nhưng lại trói tay trình biên dịch vì khả năng chồng lấn con trỏ (pointer aliasing), hiệu ứng phụ toàn cục và thứ tự thực thi tuần tự bắt buộc. Modern Fortran giải quyết bài toán này ngay ở tầng cú pháp bằng ba idiom cốt lõi:

### Assumed-Shape Slicing kết hợp `contiguous`

Khi truyền một lát cắt mảng như `u(2:nx-1, 2:ny-1)` vào thủ tục nhận `real(dp), intent(inout) :: u(:,:)`, Fortran không sao chép dữ liệu mà truyền một **bộ mô tả mảng (dope vector)** chứa địa chỉ gốc, biên và bước nhảy (stride). Tuy nhiên, lát cắt trên chiều không liên tục có thể mang bước nhảy khác `1`, buộc vòng lặp vector phải dùng lệnh `vgatherpd` tốn kém. Bằng cách gắn thuộc tính `contiguous` (`real(dp), contiguous, intent(in) :: x(:)`), lập trình viên cam kết với trình biên dịch rằng các phần tử nằm sát nhau theo đơn vị phần tử (unit-stride), cho phép sinh lệnh nạp SIMD liên tục (`vmovupd`/`vmovapd`) ở tốc độ đỉnh phần cứng. Nếu người gọi truyền lát cắt không liên tục vào tham số `contiguous`, trình biên dịch tự động tạo bản sao liên tục tạm thời (copy-in/copy-out) tại điểm gọi thay vì phá vỡ tối ưu hóa bên trong hàm.

### `pure`, `elemental` và `simple` (Fortran 2023)

- **`pure`**: cấm thủ tục thay đổi biến toàn cục, thực hiện I/O ngoại tại hoặc giữ trạng thái `save`. Đây là điều kiện bắt buộc để một hàm được gọi bên trong `do concurrent` hoặc biểu thức đặc tả mảng.
- **`elemental`**: một dạng đặc biệt của `pure` viết trên **tham số vô hướng (scalar)**, nhưng trình biên dịch tự động nâng cấp (lift) để áp dụng lên mọi mảng có hình dạng tương thích (1D, 2D, 3D...) theo từng phần tử. Quan trọng hơn, trình biên dịch có thể hợp nhất vòng lặp (loop fusion) và vector hóa trực tiếp thân hàm `elemental` mà không tạo mảng trung gian!
- **`simple`** (mới trong Fortran 2023): siết chặt hơn `pure` bằng cách cấm mọi truy cập biến không truyền qua danh sách tham số (kể cả biến chỉ đọc từ module hay scope bao ngoài), bảo đảm tính thuần hàm tuyệt đối (referential transparency) phục vụ chạy song song không đồng bộ và suy luận biên dịch.

### `do concurrent` với Đặc tả Cục bộ & `reduce` (Fortran 2023)

Khác với vòng lặp `do` truyền thống mang ngữ nghĩa tuần tự, `do concurrent` khẳng định với trình biên dịch rằng các vòng lặp **độc lập hoàn toàn về thứ tự thực thi** — có thể đảo thứ tự, chạy song song đa luồng CPU hoặc đẩy thẳng xuống GPU (CUDA/OpenMP offload). Chuẩn Fortran 2018 bổ sung mệnh đề chỉ định phạm vi biến `local(...)`, `local_init(...)`, `shared(...)`, `default(none)` để ngăn race condition vô tình; chuẩn **Fortran 2023** bổ sung mệnh đề `reduce(+:sum_val)` (và `min`, `max`, `*`) giúp tích lũy song song chuẩn hóa mà không cần viết pragma OpenMP phụ thuộc nhà cung cấp.

```fortran
! Modern Fortran 2023: ELEMENTAL, CONTIGUOUS & DO CONCURRENT với REDUCE
module cfd_stencil_2023
    use, intrinsic :: iso_fortran_env, only: dp => real64
    implicit none (type, external)
    private
    public :: flux_limiter, laplacian_energy_step

contains
    ! Thủ tục SIMPLE (F2023) + ELEMENTAL: tự động áp dụng lên scalar hoặc mọi rank mảng
    simple elemental function flux_limiter(r) result(phi)
        real(dp), intent(in) :: r
        real(dp) :: phi
        ! Van Leer flux limiter — không truy cập biến ngoài, vector hóa trực tiếp
        phi = (r > 0.0_dp ? (2.0_dp * r) / (1.0_dp + r) : 0.0_dp)
    end function flux_limiter

    subroutine laplacian_energy_step(u_old, u_new, alpha, total_energy)
        real(dp), contiguous, intent(in)  :: u_old(:,:)
        real(dp), contiguous, intent(out) :: u_new(:,:)
        real(dp), intent(in)  :: alpha
        real(dp), intent(out) :: total_energy

        integer :: i, j, nx, ny
        real(dp) :: lap

        nx = size(u_old, 1)
        ny = size(u_old, 2)
        total_energy = 0.0_dp

        ! Thứ tự j ngoài, i trong khớp Column-Major để đạt unit-stride SIMD
        do concurrent (j = 2:ny-1, i = 2:nx-1) default(none) &
            shared(u_old, u_new, alpha) local(lap) reduce(+:total_energy)

            lap = u_old(i-1, j) + u_old(i+1, j) + u_old(i, j-1) + u_old(i, j+1) &
                - 4.0_dp * u_old(i, j)
            u_new(i, j) = u_old(i, j) + alpha * lap
            total_energy = total_energy + u_new(i, j)**2
        end do
    end subroutine laplacian_energy_step
end module cfd_stencil_2023
```

### Coarrays PGAS: Song song Phân tán Ngay trong Ngữ pháp

Thay vì ép lập trình viên gọi hàng chục hàm C của MPI với buffer đóng gói thủ công, Fortran tích hợp mô hình **PGAS (Partitioned Global Address Space)** trực tiếp vào cú pháp qua **Coarrays** (`dimension(N)[*]`). Cặp ngoặc vuông `[p]` biểu diễn chỉ số tiến trình (image) từ xa; phép gán `halo_left(:) = field(1,:)[neighbor]` dịch thẳng thành thao tác RDMA một chiều (one-sided RMA) hoặc truy cập bộ nhớ chia sẻ, còn phép thu gọn tập thể dùng thủ tục nội tại `co_sum`, `co_max`, `co_broadcast`.

## 2. Ada 2022 / SPARK: Hợp đồng Thực thi & Chứng minh Hình thức AoRTE

Trong khi Fortran dùng cú pháp để giải phóng tốc độ phần cứng, Ada 2022 và tập con **SPARK** dùng cú pháp để **loại bỏ lớp lỗi thời điểm chạy bằng chứng minh toán học trước khi biên dịch ra mã máy**.

### Design by Contract (DbC) Hạng nhất trong Ngôn ngữ

Từ Ada 2012 và hoàn thiện ở Ada 2022, hợp đồng không phải comment hay thư viện macro ngoài mà là các **aspects** hạng nhất gắn trực tiếp trên đặc tả kiểu và thủ tục:

- `Pre` / `Post`: tiền điều kiện và hậu điều kiện, hỗ trợ thuộc tính `'Old` (giá trị trước khi gọi hàm) và `'Result` (giá trị trả về).
- `Contract_Cases`: phân hoạch miền đầu vào thành các nhánh rời nhau và phủ kín hoàn toàn; công cụ chứng minh tự động kiểm tra tính rời nhau (disjointness) và tính đầy đủ (completeness) của chính đặc tả.
- `Static_Predicate` / `Dynamic_Predicate` và `Type_Invariant`: ràng buộc bất biến gắn chặt với kiểu dữ liệu (ví dụ: một hàng đợi vòng luôn thỏa mãn `Count <= Capacity` và `Head in Buffer'Range`).
- `Global` và `Depends` (đặc thù SPARK): khai báo tường minh toàn bộ biến toàn cục được đọc/ghi và đồ thị phụ thuộc luồng thông tin (information flow) — biến đầu ra nào phụ thuộc biến đầu vào nào. Điều này ngăn chặn hoàn toàn rò rỉ dữ liệu ẩn hoặc trạng thái toàn cục vô ý trong hệ thống bảo mật/hàng không.

### Quy trình Chứng minh Hình thức SPARK qua GNATprove & SMT Z3

**SPARK** là tập con được định nghĩa chặt chẽ của Ada (loại bỏ con trỏ alias tùy ý, ngoại lệ không kiểm soát và một số tính năng động không thể quyết định toán học) để biến mã nguồn thành đối tượng có thể kiểm chứng hình thức. Công cụ `GNATprove` thực hiện quy trình hai tầng:

1. **Phân tích luồng dữ liệu (Flow Analysis):** chứng minh mọi biến đều được khởi tạo trước khi đọc, không có biến dư thừa, và luồng dữ liệu khớp 100% với khế ước `Global` / `Depends`.
2. **Chứng minh định lý tự động (Deductive Verification):** `gnat2why` dịch mã SPARK và hợp đồng thành ngôn ngữ trung gian **Why3**, phát sinh hàng trăm đến hàng trăm nghìn **Điều kiện Kiểm chứng (Verification Conditions — VCs)** cho mọi phép tính có khả năng lỗi. Các VCs này được đẩy song song sang cụm bộ giải SMT (**Z3**, **CVC5**, **Alt-Ergo**).

Kết quả đạt được là chứng nhận **AoRTE (Absence of Runtime Errors)** — chứng minh toán học rằng với **mọi giá trị đầu vào hợp lệ có thể có**, chương trình **không bao giờ** gặp tràn số nguyên, chia cho 0, truy cập mảng ngoài biên, vi phạm ràng buộc kiểu/discriminant, hay giải tham chiếu con trỏ null. Ở mức cao hơn (Gold/Platinum level trong SPARK), `GNATprove` còn chứng minh cả tính đúng đắn chức năng (functional correctness) dựa trên `Post` và `Loop_Invariant`.

:::concept Tại sao Kiểm thử Đơn vị Không thể Thay thế SPARK AoRTE trong Avionics?
Một hàm điều khiển bay nhận 4 tham số 32-bit có $2^{128}$ tổ hợp đầu vào — kiểm thử đơn vị hay fuzzing chỉ chạm tới một hạt bụi không gian trạng thái. Trong chuẩn hàng không **DO-178C** kết hợp phụ lục **DO-333 (Formal Methods Supplement)**, chứng minh AoRTE bằng GNATprove/Z3 thay thế trực tiếp hàng loạt ca kiểm thử độ bao phủ biên, đồng thời cho phép **tắt hoàn toàn các câu lệnh kiểm tra biên lúc chạy (`-gnatp`)** để đạt hiệu năng native tối đa mà vẫn bảo toàn 100% an toàn toán học!
:::

```ada
-- Ada 2022 / SPARK: Hợp đồng Pre/Post, Contract_Cases, Global & Loop_Invariant
package Altitude_Filter with SPARK_Mode => On is
   type Meter_T is range -500 .. 50_000;
   type Sample_Index is range 1 .. 64;
   type Sample_Array is array (Sample_Index range <>) of Meter_T;

   -- Hợp đồng chứng minh AoRTE (không tràn, không chia 0, không lỗi biên)
   -- và tính đúng đắn hậu điều kiện bằng GNATprove + Z3/CVC5
   function Clamped_Average (Samples : Sample_Array) return Meter_T
     with
       Global => null,
       Pre    => Samples'Length > 0,
       Post   => Clamped_Average'Result in Meter_T'First .. Meter_T'Last;

   procedure Saturate_Add
     (Current : in out Meter_T;
      Delta_M : in     Integer)
     with
       Global         => null,
       Depends        => (Current => (Current, Delta_M)),
       Contract_Cases =>
         (Integer (Current) + Delta_M > Integer (Meter_T'Last)  =>
            Current = Meter_T'Last,
          Integer (Current) + Delta_M < Integer (Meter_T'First) =>
            Current = Meter_T'First,
          others =>
            Integer (Current) = Integer (Current'Old) + Delta_M);
end Altitude_Filter;

package body Altitude_Filter with SPARK_Mode => On is
   function Clamped_Average (Samples : Sample_Array) return Meter_T is
      -- Dùng kiểu rộng hơn đủ chứa tối đa 64 * 50_000 = 3_200_000 không bao giờ tràn
      type Acc_T is range -3_200_000 .. 3_200_000;
      Sum   : Acc_T := 0;
      Count : Natural := 0;
   begin
      for I in Samples'Range loop
         Sum   := Sum + Acc_T (Samples (I));
         Count := Count + 1;
         pragma Loop_Invariant (Count = Natural (I - Samples'First) + 1);
         pragma Loop_Invariant
           (Sum in Acc_T (Count) * Acc_T (Meter_T'First)
                .. Acc_T (Count) * Acc_T (Meter_T'Last));
      end loop;
      return Meter_T (Sum / Acc_T (Count));
   end Clamped_Average;

   procedure Saturate_Add (Current : in out Meter_T; Delta_M : in Integer) is
      Wide_Sum : Long_Long_Integer :=
        Long_Long_Integer (Current) + Long_Long_Integer (Delta_M);
   begin
      if Wide_Sum > Long_Long_Integer (Meter_T'Last) then
         Current := Meter_T'Last;
      elsif Wide_Sum < Long_Long_Integer (Meter_T'First) then
         Current := Meter_T'First;
      else
         Current := Meter_T (Wide_Sum);
      end if;
   end Saturate_Add;
end Altitude_Filter;
```

## 3. Ghost Code & Kiểm soát Quyền sở hữu trong SPARK 2022

Một idiom cực kỳ tinh tế của SPARK là **Ghost Code** (`with Ghost`): lập trình viên có thể viết các hàm bổ trợ, bổ đề quy nạp (lemmas) và biến trạng thái toán học chỉ tồn tại để hỗ trợ bộ giải SMT suy luận bất biến vòng lặp. Khi biên dịch phát hành (release build), toàn bộ mã `Ghost` bị trình biên dịch xóa sổ hoàn toàn (**zero runtime overhead**). Song song đó, SPARK 2022 áp dụng mô hình **mượn và quyền sở hữu (Ownership & Borrowing)** lấy cảm hứng trực tiếp từ Rust lên kiểu con trỏ (`access` types): tại mọi thời điểm chỉ tồn tại một chủ sở hữu duy nhất (move semantics) hoặc các tham chiếu mượn có kiểm soát, giúp GNATprove chứng minh an toàn bộ nhớ không alias ngay cả trên cấu trúc dữ liệu động như danh sách liên kết và cây mà không cần GC.

```ada
-- SPARK 2022: Ownership (Move Semantics) & Ghost Lemma bị xóa sạch khi phát hành
package Waypoint_Chain with SPARK_Mode => On is
   type Node;
   type Node_Acc is access Node; -- Sở hữu duy nhất (owning pointer)
   type Node is record
      Alt_M : Integer range -500 .. 50_000;
      Next  : Node_Acc;
   end record;

   -- Hàm Ghost: chỉ dùng cho bộ giải SMT Z3 suy luận, 0 byte trong binary đích
   function Chain_Len (Head : access constant Node) return Natural is
     (if Head = null then 0 else 1 + Chain_Len (Head.Next))
     with Ghost, Subprogram_Variant => (Structural => Head);

   -- Mượn khả biến (Mutable Borrow): tạm mượn quyền ghi, trả lại chủ sở hữu khi thoát
   procedure Raise_First (Head : not null access Node; Delta_M : Positive)
     with Pre  => Head.Alt_M <= 50_000 - Delta_M,
          Post => Head.Alt_M = Head.Alt_M'Old + Delta_M;
end Waypoint_Chain;
```

## 4. Tổng kết Đối chiếu Idioms

| Trục thiết kế | Modern Fortran 2018/2023 | Ada 2022 / SPARK |
| :--- | :--- | :--- |
| **Mục tiêu tối thượng** | Thông lượng FLOPS/s & băng thông SIMD/GPU tối đa | Chứng minh AoRTE & tất định thời gian thực cứng |
| **Cơ chế chống Alias** | Quy tắc ngôn ngữ cấm alias tham số mặc định | Hệ kiểu SPARK Ownership/Borrowing + cấm alias tham số |
| **Đặc tả hành vi hàm** | `pure`, `elemental`, `simple`, `intent(in/out)` | `Pre`, `Post`, `Contract_Cases`, `Global`, `Depends` |
| **Đa chiều & Bộ nhớ** | Assumed-shape `(:,:)`, `contiguous`, Column-major | Unconstrained arrays, `'Range`, Representation Clauses |
| **Song song tích hợp** | `do concurrent` + `reduce`, Coarrays PGAS `[*]` | Tasking, Protected Objects, Ravenscar, `parallel` blocks |

Bản sắc của hai ngôn ngữ nằm ở chỗ cả hai đều **biến ý định của kỹ sư thành cấu trúc cú pháp có thể kiểm chứng máy móc**: Fortran cho phép trình biên dịch chứng minh tính độc lập để phát lệnh vector 512-bit, còn Ada/SPARK cho phép bộ giải SMT chứng minh chương trình không bao giờ rơi vào trạng thái lỗi.
