# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Đồng thời (concurrency) là bài kiểm tra khắc nghiệt nhất đối với triết lý thiết kế ngôn ngữ. Trong khi C/C++ phụ thuộc vào thư viện ngoài (`pthreads`, `MPI`, `OpenMP`), cả Fortran lẫn Ada đều tích hợp trực tiếp mô hình song song vào cú pháp cốt lõi — nhưng hướng tới hai bài toán khác nhau hoàn toàn: **Fortran giải bài toán mở rộng quy mô lên hàng trăm nghìn nhân/GPU trên cụm siêu máy tính**, còn **Ada giải bài toán lập lịch thời gian thực cứng tất định không bao giờ deadlock hay đảo ngược ưu tiên**. Cả hai đều giao tiếp trực tiếp với hệ sinh thái C/C++/Rust/Python thông qua cơ chế FFI ABI chuẩn hóa không tốn lớp chuyển đổi trung gian.

## 1. Song song Hóa trong Modern Fortran: Coarrays PGAS & GPU `do concurrent`

### Mô hình Coarrays PGAS (Partitioned Global Address Space)

Khác với luồng chia sẻ bộ nhớ (shared-memory threads), mô hình **SPMD (Single Program, Multiple Data)** của Fortran Coarrays vận hành chương trình dưới dạng tập hợp $P$ bản sao độc lập gọi là **images** (`this_image()` trả về `1 .. num_images()`). Mỗi image có không gian bộ nhớ riêng, nhưng các biến khai báo bằng cặp ngoặc vuông **codimension** `[*]` tạo thành vùng nhớ phân hoạch toàn cục có thể truy cập trực tiếp giữa các node mạng:

- **Truyền thông một chiều (One-Sided RDMA):** Phép gán `buf(:) = field(nx, :)[left_img]` cho phép image hiện tại đọc trực tiếp vùng nhớ của `left_img` qua mạng tốc độ cao (InfiniBand/Slingshot) mà không cần `left_img` gọi lệnh `MPI_Send` tương ứng. Trình biên dịch hạ cấp thao tác này xuống **OpenCoarrays (MPI-3 RMA / OpenSHMEM / UCX)** hoặc phần cứng Cray/Intel SHMEM.
- **Đồng bộ tinh gọn & Tập thể (Collectives):** Dùng `sync all` (rào chắn toàn cục), `sync images([left, right])` (rào chắn cục bộ chỉ giữa các hàng xóm halo — mở rộng tuyến tính trên hàng chục nghìn node), và các phép thu gọn nội tại `co_sum`, `co_min`, `co_max`, `co_broadcast` tận dụng trực tiếp cây phần cứng mạng.
- **Teams & Khả năng chịu lỗi (Fortran 2018/2023):** Khi chạy trên 100.000 lõi Exascale, lỗi phần cứng một node là chắc chắn xảy ra. Chuẩn Fortran 2018 bổ sung `team_type`, `form team` (phân nhóm image giải các miền vật lý khác nhau), `stat=stat_failed_image` và `failed_images()` để phát hiện và cô lập node chết mà không làm sụp đổ toàn bộ phiên mô phỏng.

### Tự động Đẩy xuống GPU bằng `do concurrent`

Trên một node tính toán đa nhân hoặc gắn GPU (NVIDIA H100/B200, Intel Ponte Vecchio, AMD MI300X), vòng lặp `do concurrent` với mệnh đề `local(...)` và `reduce(+:...)` cho phép cùng một tệp mã nguồn chuẩn ISO chạy tuần tự, đa luồng CPU, hoặc dịch thẳng thành CUDA/OpenMP GPU kernel chỉ bằng cờ biên dịch (`nvfortran -stdpar=gpu`, `ifx -fopenmp-target-do-concurrent`) — không cần viết lại thuật toán bằng CUDA C++ hay chèn hàng trăm dòng `#pragma`.

```fortran
! Fortran 2018/2023: Coarrays PGAS trao đổi biên Halo 1D + Thu gọn toàn cục co_sum
program pg_heat_1d
    use, intrinsic :: iso_fortran_env, only: dp => real64
    implicit none (type, external)

    integer, parameter :: N_LOCAL = 1024
    real(dp), allocatable :: u(:)[:]          ! Coarray phân hoạch theo image
    real(dp) :: local_energy
    integer  :: me, np, left_img, right_img, step, i
    real(dp), parameter :: ALPHA = 0.2_dp

    me = this_image()
    np = num_images()
    left_img  = merge(np, me - 1, me == 1)
    right_img = merge(1,  me + 1, me == np)

    ! Phân bổ bao gồm 2 ô biên ma (ghost cells) tại chỉ số 0 và N_LOCAL + 1
    allocate(u(0:N_LOCAL+1)[*])
    u = real(me, dp)

    do step = 1, 500
        ! Đồng bộ điểm-tới-điểm chỉ với 2 hàng xóm thay vì sync all
        sync images([left_img, right_img])

        ! Truy cập một chiều (One-sided PGAS / RDMA) vào dữ liệu của hàng xóm
        u(0)         = u(N_LOCAL)[left_img]
        u(N_LOCAL+1) = u(1)[right_img]

        sync images([left_img, right_img])

        ! Cập nhật nội vùng song song độc lập (có thể vector hóa / offload)
        do concurrent (i = 1:N_LOCAL)
            u(i) = u(i) + ALPHA * (u(i-1) - 2.0_dp * u(i) + u(i+1))
        end do
    end do

    local_energy = sum(u(1:N_LOCAL)**2)
    call co_sum(local_energy, result_image=1)
    if (me == 1) print "(A, ES14.6)", "Global L2 Energy = ", local_energy
end program pg_heat_1d
```

## 2. Đồng thời Thời gian thực Cứng trong Ada: Tasking, Protected Objects & Ravenscar

Khác hoàn toàn với mô hình luồng + khóa mutex thủ công dễ dính race condition trong C/C++, Ada cung cấp mô hình đồng thời ở hai tầng trừu tượng được trình biên dịch và runtime kiểm soát chặt chẽ:

### Tasks & Protected Objects (Đồng bộ Hướng Dữ liệu)

- **Tasks:** Đơn vị thực thi đồng thời hạng nhất (`task type Sensor_Poller;`), ánh xạ trực tiếp xuống luồng RTOS/OS hoặc bộ lập lịch ưu tiên cố định bare-metal của runtime GNAT.
- **Protected Objects:** Cấu trúc đồng bộ dữ liệu thay thế hoàn toàn mutex + condition variable + rwlock rời rạc. Mọi dữ liệu chia sẻ nằm trong phần `private` của đối tượng `protected` và chỉ được truy cập qua ba loại thao tác:
  1. `function`: chỉ đọc, nhiều task có thể chạy **đồng thời song song** (read-lock tự động).
  2. `procedure`: đọc-ghi, đảm bảo **độc quyền tuyệt đối** (write-lock tự động), không bao giờ bị chặn chờ (non-blocking).
  3. `entry`: đọc-ghi độc quyền **kèm điều kiện rào cản (barrier)** `when Count > 0` — task gọi sẽ tự động ngủ cho tới khi rào cản đúng mà không có lỗi "spurious wakeup" hay quên gọi `notify()`.

### Hồ sơ Ravenscar & Chứng minh Lập lịch Thời gian thực

Trong hệ thống hàng không (avionics) hay vệ tinh, tính năng Ada Tasking đầy đủ (như tạo task động, `select` phức tạp, `abort`) quá khó để tính cận trên thời gian đáp ứng. Vì vậy, chuẩn ISO Ada định nghĩa **`pragma Profile (Ravenscar);`** (và phiên bản mở rộng **`Jorvik`** trong Ada 2022) với các ràng buộc nghiêm ngặt:
- Tập task cố định tại thời điểm khởi động (không tạo/hủy task động).
- Lập lịch ưu tiên cố định cướp quyền (Fixed-Priority Preemptive Scheduling).
- Mọi Protected Object áp dụng bắt buộc **Giao thức Trần Ưu tiên Tức thời (Immediate Ceiling Priority Protocol — ICPP)**: khi một task mức thấp vào Protected Object, mức ưu tiên của nó lập tức được nâng lên mức trần (`Ceiling`) cao nhất trong số các task có quyền truy cập đối tượng đó.

:::concept Tại sao Ravenscar + ICPP Loại bỏ Đảo ngược Ưu tiên & Deadlock bằng Kiến trúc?
Trong sự cố tàu tự hành Mars Pathfinder năm 1997, lỗi đảo ngược ưu tiên (priority inversion) khiến hệ thống liên tục reset. Với **Ravenscar ICPP** trong Ada, một task khi giữ tài nguyên chia sẻ không bao giờ bị cướp quyền bởi task ưu tiên trung gian, nên thời gian chặn tối đa chỉ bằng đúng **một đoạn găng (critical section)** duy nhất. Quan trọng hơn, trên hệ đơn lõi, ICPP **không cần dùng bất kỳ lệnh khóa nguyên tử hay mutex hệ điều hành nào** — bản thân việc nâng mức ưu tiên đã ngăn mọi xung đột truy cập! Điều này cho phép kỹ sư áp dụng công thức **Response Time Analysis (RTA)** để chứng minh toán học 100% mọi task đều hoàn thành trước hạn chót (hard real-time deadline).
:::

```ada
-- Ada 2022 / SPARK Ravenscar: Protected Object với Ceiling Priority & Periodic Task
pragma Profile (Ravenscar);
pragma Partition_Elaboration_Policy (Sequential);

with Ada.Real_Time; use Ada.Real_Time;
with System;

package Avionics_Scheduler with SPARK_Mode => On is
   type Telemetry_Sample is record
      Altitude_M : Integer range -500 .. 50_000 := 0;
      Valid      : Boolean := False;
   end record;

   -- Protected Object dùng ICPP (mức trần ưu tiên 20) chống đảo ngược ưu tiên
   protected Telemetry_Mailbox
     with Priority => System.Priority'First + 20
   is
      procedure Write (Item : in Telemetry_Sample);
      entry Read (Item : out Telemetry_Sample);
   private
      Latest    : Telemetry_Sample;
      Has_Fresh : Boolean := False;
   end Telemetry_Mailbox;

   task Control_Loop_Task
     with Priority => System.Priority'First + 15;
end Avionics_Scheduler;

package body Avionics_Scheduler with SPARK_Mode => On is
   protected body Telemetry_Mailbox is
      procedure Write (Item : in Telemetry_Sample) is
      begin
         Latest    := Item;
         Has_Fresh := True;
      end Write;

      -- Chỉ 1 barrier boolean đơn giản (luật Ravenscar)
      entry Read (Item : out Telemetry_Sample) when Has_Fresh is
      begin
         Item      := Latest;
         Has_Fresh := False;
      end Read;
   end Telemetry_Mailbox;

   task body Control_Loop_Task is
      Period    : constant Time_Span := Milliseconds (10); -- 100 Hz cứng
      Next_Tick : Time := Clock + Period;
      Sample    : Telemetry_Sample;
   begin
      loop
         delay until Next_Tick; -- Tránh trôi chu kỳ (drift-free absolute delay)
         Telemetry_Mailbox.Read (Sample);
         -- Thực thi luật điều khiển bay ở đây
         Next_Tick := Next_Tick + Period;
      end loop;
   end Control_Loop_Task;
end Avionics_Scheduler;
```

## 3. Giao tiếp Native FFI: Chuẩn Hóa C ABI & Thư viện Chia sẻ (`.so`/`.dll`)

Cả Fortran và Ada đều xem giao tiếp C ABI là tính năng hạng nhất của chuẩn ISO (không cần công cụ sinh binding phức tạp để gọi hàm C cơ bản) để tích hợp vào các siêu thư viện (BLAS, LAPACK, HDF5, MPI, Rust/Python `ctypes`/`cffi`) hoặc xuất khẩu nhân đã chứng minh sang phần mềm C/C++.

### Fortran `iso_c_binding` & `ISO_Fortran_binding.h`

Từ Fortran 2003, module nội tại `iso_c_binding` cung cấp ánh xạ kiểu chính xác theo ABI C của nền tảng (`c_int`, `c_double`, `c_size_t`, `c_ptr`, `c_funptr`, `c_bool`, `c_null_char`). Thuộc tính `bind(C, name="...")` kiểm soát chính xác tên biểu tượng (symbol name) trong tệp `.so`/`.dll` mà **không bị biến đổi tên (name mangling) hay ép chữ thường cộng dấu gạch dưới (`_`)** như thời F77. Thuộc tính `value` cho phép truyền tham trị kiểu C thay vì truyền tham chiếu mặc định của Fortran. Từ Fortran 2018, các hàm C còn có thể nhận trực tiếp mảng assumed-shape Fortran thông qua con trỏ `CFI_cdesc_t*` định nghĩa trong `<ISO_Fortran_binding.h>`.

### Ada `Interfaces.C` & Aspects `Import` / `Export`

Trong Ada cổ điển, kỹ sư dùng `pragma Import (C, ...)` và `pragma Export (C, ...)`; trong Ada 2012/2022, chúng được thay thế gọn gàng bằng **aspects** (`with Import, Convention => C, External_Name => "..."`) kết hợp gói chuẩn `Interfaces.C` (`int`, `double`, `size_t`, `char_array`). Khi biên dịch thư viện Ada thành `.so`/`.dll` để gọi từ C/Python, dự án GPR tự động sinh hàm khởi tạo `adainit()` và kết thúc `adafinal()` (nếu có elaborations), hoặc có thể bỏ qua hoàn toàn với hồ sơ không trạng thái SPARK/ZFP.

```fortran
! Fortran 2018/2023 FFI: Gọi hàm thư viện C (.so/.dll) & xuất hàm Fortran chuẩn C ABI
module c_interop_bridge
    use, intrinsic :: iso_c_binding, only: c_int, c_double, c_ptr, c_f_pointer
    implicit none (type, external)
    private
    public :: call_c_daxpy, fortran_dot_export

    ! Nhập khẩu hàm C từ thư viện chia sẻ ngoài (ví dụ libblas.so / libkernel.dll)
    interface
        subroutine c_daxpy(n, alpha, x, y) bind(C, name="c_daxpy_kernel")
            import :: c_int, c_double
            integer(c_int), value, intent(in) :: n
            real(c_double), value, intent(in) :: alpha
            real(c_double), intent(in)        :: x(n)
            real(c_double), intent(inout)     :: y(n)
        end subroutine c_daxpy
    end interface
contains
    subroutine call_c_daxpy(alpha, x, y)
        real(c_double), intent(in)    :: alpha
        real(c_double), contiguous, intent(in)    :: x(:)
        real(c_double), contiguous, intent(inout) :: y(:)
        call c_daxpy(int(size(x), c_int), alpha, x, y)
    end subroutine call_c_daxpy

    ! Xuất khẩu hàm Fortran mang ký hiệu C sạch để Python/C/Rust gọi trực tiếp
    function fortran_dot_export(n, x_ptr, y_ptr) result(res) bind(C, name="ftn_dot_f64")
        integer(c_int), value, intent(in) :: n
        type(c_ptr),    value, intent(in) :: x_ptr, y_ptr
        real(c_double) :: res
        real(c_double), pointer :: x(:), y(:)

        call c_f_pointer(x_ptr, x, [int(n)])
        call c_f_pointer(y_ptr, y, [int(n)])
        res = dot_product(x, y)
    end function fortran_dot_export
end module c_interop_bridge
```

```ada
-- Ada 2022 FFI: Nhập hàm từ C/Fortran (.so/.dll) & Xuất hàm SPARK sang C ABI
with Interfaces.C; use Interfaces.C;

package Native_FFI_Bridge is
   type Double_Array is array (size_t range <>) of aliased double
     with Convention => C;

   -- Gọi trực tiếp hàm Fortran đã xuất ở trên qua chuẩn C ABI
   function Ftn_Dot_F64
     (N : int;
      X : access constant double;
      Y : access constant double) return double
     with Import        => True,
          Convention    => C,
          External_Name => "ftn_dot_f64";

   -- Xuất hàm Ada/SPARK đã kiểm chứng sang C/Python với tên symbol cố định
   function Safe_Clamp_Altitude (Alt : int) return int
     with Export        => True,
          Convention    => C,
          External_Name => "ada_safe_clamp_alt";
end Native_FFI_Bridge;

package body Native_FFI_Bridge is
   function Safe_Clamp_Altitude (Alt : int) return int is
   begin
      if Alt < -500 then
         return -500;
      elsif Alt > 50_000 then
         return 50_000;
      else
         return Alt;
      end if;
   end Safe_Clamp_Altitude;
end Native_FFI_Bridge;
```

Nhờ chuẩn hóa C ABI sâu vào đặc tả ngôn ngữ, một kiến trúc lai thực tế cực kỳ mạnh mẽ hoàn toàn khả thi: dùng **Fortran 2023** cho các nhân đại số mật độ cao trên cụm HPC, dùng **Ada/SPARK** cho bộ lõi điều phối an toàn hàng không, và phơi bày cả hai qua `.so`/`.dll` cho tầng giao diện hoặc điều phối bằng Python/Rust với chi phí gọi hàm gần như bằng không.
