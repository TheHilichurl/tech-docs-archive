# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Trong lịch sử ngôn ngữ biên dịch native hiệu năng cao, **Fortran (ISO/IEC 1539-1:2023)** và **Ada/SPARK (ISO/IEC 8652:2023)** đại diện cho hai thái cực thiết kế đối lập nhưng bổ trợ nhau một cách kỳ lạ: Fortran tối ưu tuyệt đối cho đại số mảng nhiều chiều và tính toán số dấu phẩy động trên siêu máy tính (HPC), còn Ada tối ưu tuyệt đối cho tính đúng đắn hình thức (formal correctness), kiểm soát miền giá trị tĩnh và tính tất định thời gian thực trong hàng không vũ trụ (avionics/DO-178C). Cả hai đều ra đời trước kỷ nguyên C++, đều loại bỏ bộ thu gom rác (garbage collector), và đều sở hữu hệ cú pháp tường minh giúp trình biên dịch thu thập lượng siêu dữ liệu tĩnh vượt xa C.

## 1. Biến, Bất biến & Kỷ luật Khai báo

### Modern Fortran 2018/2023: `implicit none`, `parameter` và Bẫy `save` ngầm

Một di sản nguy hiểm từ FORTRAN 66/77 là quy tắc định kiểu ngầm (implicit typing): mọi biến bắt đầu bằng các chữ cái `I–N` mặc định là `integer`, các chữ cái còn lại là `real`. Do đó, mọi đơn vị chương trình Fortran hiện đại **bắt buộc** bắt đầu bằng `implicit none` — chuẩn Fortran 2018 mở rộng thành `implicit none (type, external)` để ép trình biên dịch kiểm tra cả chữ ký của thủ tục ngoại lai.

Khác với C/Rust, Fortran **không phân biệt chữ hoa/thường** (`Velocity` và `velocity` là cùng một định danh). Hằng số thời điểm biên dịch dùng thuộc tính `parameter`, còn hướng truyền dữ liệu của tham số hình thức dùng `intent(in)`, `intent(out)`, hoặc `intent(inout)`. Khai báo `intent(in)` vừa bảo vệ tính bất biến tại biên dịch, vừa là tín hiệu trực tiếp cho tối ưu hóa thanh ghi và vector hóa.

Một cạm bẫy kinh điển ở tầng ngữ nghĩa: **khởi tạo giá trị ngay trong dòng khai báo biến cục bộ (`real :: x = 0.0`) tự động gắn thuộc tính `save`**, biến `x` thành biến tĩnh (`static` trong C) tồn tại xuyên suốt mọi lần gọi hàm và phá hỏng hoàn toàn tính tái nhập (reentrancy) trong môi trường đa luồng! Vì vậy, trong thủ tục Fortran, ta luôn tách rời khai báo và gán khởi tạo trừ khi cố ý giữ trạng thái tĩnh hoặc dùng `parameter`.

### Ada 2022: Danh định mạnh, `constant` và Chế độ Tham số

Ada áp dụng kiểm tra kiểu danh định cực mạnh (strong nominal typing) và phân biệt rạch ròi giữa đối tượng khả biến (`X : Integer := 0;`) với hằng số (`Max_RPM : constant := 12_000;` — hằng số phi kiểu hoặc có kiểu). Giống Fortran, Ada không phân biệt chữ hoa/thường và dùng chế độ truyền tham số `in` (mặc định, chỉ đọc), `out` (chỉ ghi), `in out` (đọc-ghi). Tuy nhiên, Ada tiến xa hơn một bước: trình biên dịch tự quyết định truyền theo giá trị (copy) hay theo tham chiếu (reference) đối với kiểu phức hợp, trừ khi kiểu là `tagged` hoặc `limited` (bắt buộc truyền theo tham chiếu).

```fortran
! Modern Fortran 2018/2023: Khai báo chặt chẽ, kiểu chuẩn IEEE & hằng số
module numerics_core
    use, intrinsic :: iso_fortran_env, only: dp => real64, i64 => int64
    implicit none (type, external)
    private
    public :: compute_kinetic_energy, state_vec_t

    real(dp), parameter :: GRAVITY_STD = 9.80665_dp
    integer(i64), parameter :: MAX_STEPS = 1_000_000_i64

    type :: state_vec_t
        real(dp) :: pos(3) = 0.0_dp
        real(dp) :: vel(3) = 0.0_dp
        real(dp) :: mass   = 1.0_dp
    end type state_vec_t
contains
    pure function compute_kinetic_energy(s) result(ke)
        type(state_vec_t), intent(in) :: s
        real(dp) :: ke
        ! Tách khai báo và gán khởi tạo để tránh thuộc tính SAVE ngầm
        ke = 0.5_dp * s%mass * dot_product(s%vel, s%vel)
    end function compute_kinetic_energy
end module numerics_core
```

## 2. Hệ Kiểu Dữ liệu: Độ chính xác Tham số hóa vs Ràng buộc Miền giá trị

### Fortran `kind` Parameterization

Thay vì phụ thuộc vào kích thước byte mơ hồ của nền tảng như `long` trong C, Modern Fortran tham số hóa kiểu nguyên thủy thông qua `kind`. Từ Fortran 2008, module nội tại `iso_fortran_env` cung cấp sẵn các hằng chuẩn `int8`, `int16`, `int32`, `int64`, `real32`, `real64`, `real128`. Với mã khoa học đòi hỏi tính khả chuyển tuyệt đối, kỹ sư cũng có thể truy vấn `selected_real_kind(p=15, r=307)` để yêu cầu trình biên dịch chọn kiểu phần cứng thỏa mãn ít nhất 15 chữ số thập phân và số mũ đến $10^{307}$. Kiểu `complex(dp)` là kiểu hạng nhất (first-class intrinsic) hỗ trợ trực tiếp mọi phép toán số học và siêu việt (`exp`, `sin`, `matmul`), cho phép tối ưu hóa thanh ghi SIMD trực tiếp trên cặp thực-ảo mà không qua trừu tượng lớp như `std::complex`.

### Ada Strong Range-Constrained, Modular & Fixed-Point Types

Đây là nơi hệ kiểu Ada vượt xa hầu hết ngôn ngữ hệ thống hiện đại. Trong C hay Rust, `Altitude` và `Airspeed` cùng bọc `f64` hoặc `i32` sẽ dễ dàng cộng nhầm với nhau trừ khi viết boilerplate newtype. Trong Ada, khai báo `type` tạo ra một kiểu **tách biệt hoàn toàn** về mặt ngữ nghĩa cùng với giới hạn miền giá trị được kiểm tra tại thời điểm biên dịch và/hoặc chứng minh hình thức:

- **Kiểu số nguyên ràng buộc miền (Range-Constrained Signed Integer):** `type Altitude_Meters is range -500 .. 50_000;` — trình biên dịch tự chọn kích thước thanh ghi phù hợp (ví dụ 32-bit) và chèn kiểm tra biên (hoặc giao cho GNATprove chứng minh không bao giờ vượt miền).
- **Kiểu mô-đun (Modular Unsigned Type):** `type Register_32 is mod 2**32;` — phép toán tràn vòng (wrap-around modulo $2^{32}$) và phép toán bitwise chỉ được phép thực hiện trên kiểu `mod`, triệt tiêu hoàn toàn hành vi bất định (Undefined Behavior) do tràn số nguyên có dấu.
- **Kiểu dấu phẩy tĩnh (Ordinary & Decimal Fixed-Point):** `type Angle_Rad is delta 2.0**(-16) range -3.14159 .. 3.14159;` — biểu diễn số thực bằng số nguyên dịch bit với sai số tuyệt đối tất định, tối quan trọng cho bộ điều khiển bay (flight control) không có FPU hoặc cần tránh trôi sai số IEEE 754.
- **Bản ghi có phân biệt (Discriminated Record):** tương đương algebraic sum type (tagged union) an toàn bộ nhớ, nơi trường phân biệt (discriminant) xác định cấu trúc trường con hợp lệ ở thời điểm chạy và được kiểm tra nghiêm ngặt.

```ada
-- Ada 2022: Hệ kiểu danh định mạnh, ràng buộc miền, modular & discriminated record
package Flight_Types is
   type Altitude_Meters is range -500 .. 50_000;
   type Airspeed_Knots  is digits 6 range 0.0 .. 1_200.0;
   type Bitmask_32      is mod 2**32;
   type Pitch_Rad       is delta 2.0**(-15) range -1.5708 .. 1.5708;

   -- Subtype chia sẻ kiểu gốc nhưng siết chặt ràng buộc miền
   subtype Cruise_Altitude is Altitude_Meters range 8_000 .. 13_500;

   type Sensor_Kind is (Barometric, Inertial, GPS);

   type Sensor_Frame (Kind : Sensor_Kind := Barometric) is record
      Timestamp_Ms : Bitmask_32 := 0;
      case Kind is
         when Barometric =>
            Pressure_Pa : Natural := 101_325;
         when Inertial =>
            Pitch       : Pitch_Rad := 0.0;
         when GPS =>
            Alt         : Altitude_Meters := 0;
            Speed       : Airspeed_Knots  := 0.0;
      end case;
   end record;
end Flight_Types;
```

## 3. Mảng, Chuỗi & Cắt lát (Arrays, Strings & Slicing)

### Mảng Hạng nhất & Assumed-Shape Slicing trong Fortran

Mảng trong Fortran là cấu trúc hạng nhất đa chiều (tối đa 15 chiều từ Fortran 2008), lưu trữ theo thứ tự **ưu tiên cột (column-major)** — tức chỉ số đầu tiên biến thiên nhanh nhất trong bộ nhớ liên tục. Chỉ số mặc định bắt đầu từ `1`, nhưng có thể định nghĩa biên tùy ý như `real(dp) :: grid(-1:nx+1, -1:ny+1)` để biểu diễn vùng biên ma (ghost cells / halo) cực kỳ tự nhiên trong giải phương trình vi phân riêng phần (PDE).

Đặc sản cú pháp quan trọng nhất là **mảng giả định hình dạng (assumed-shape array)** `real(dp), intent(inout) :: a(:,:)` cùng phép cắt lát (slicing) hỗ trợ bước nhảy `a(2:n-1:2, :)`. Mọi phép toán số học và hàm nội tại đều áp dụng trực tiếp lên toàn mảng (whole-array operations) hoặc có điều kiện qua khối `where / elsewhere`. Chuỗi ký tự có độ dài cố định `character(len=32)` hoặc tự động cấp phát lại độ dài khi gán (deferred-length) `character(len=:), allocatable`, nối chuỗi bằng toán tử `//`.

### Mảng Không ràng buộc & Biểu thức Tập hợp trong Ada

Ada cũng coi mảng là kiểu hạng nhất mang theo siêu dữ liệu biên (`'First`, `'Last`, `'Length`, `'Range`), hỗ trợ chỉ số bằng bất kỳ kiểu rời rạc nào — kể cả kiểu liệt kê (`type Axis is (X, Y, Z); type Vec3 is array (Axis) of Long_Float;`). Khác với Fortran, Ada dùng thứ tự **ưu tiên hàng (row-major)** cho mảng đa chiều (trừ khi chỉ định `Convention => Fortran`), và chuỗi `String` thực chất chỉ là một mảng `array (Positive range <>) of Character`. Cắt lát mảng một chiều `S (First .. First + 7)` luôn được kiểm tra biên an toàn; Ada 2022 bổ sung thêm **delta aggregates** và biểu thức container cho phép tạo bản sao chỉnh sửa bất biến gọn gàng.

:::concept Tại sao Chỉ số Mảng Tùy biên Triệt tiêu Lỗi Off-by-One?
Cả Fortran (`grid(-1:nx+1)`) và Ada (`array (Month_Type) of Float`) đều từ chối ép lập trình viên ánh xạ mọi miền bài toán về `0 .. N-1`. Khi mô phỏng lưới sai phân hữu hạn 5 điểm (stencil) có 1 lớp biên ma ở hai đầu, chỉ số nội tại `1:nx` và biên `0`, `nx+1` khớp 1-1 với công thức toán học. Trong Ada, việc duyệt `for I in Arr'Range loop` loại bỏ hoàn toàn khả năng truy cập ngoài biên vì chính thuộc tính `'Range` của đối tượng điều khiển vòng lặp.
:::

## 4. Luồng Điều khiển, Đối sánh & Hàm Tổng quát

### Luồng điều khiển và `select` đa hình

Fortran cung cấp `if / else if / else / end if`, vòng lặp có tên `outer: do i = 1, n` (cho phép `exit outer` hoặc `cycle outer`), `select case` cho kiểu rời rạc/chuỗi, `select type` cho đa hình động trên kiểu dẫn xuất `class(*)`, và `select rank` (Fortran 2018) để phân nhánh theo số chiều của mảng giả định bậc (`dimension(..)`). Đáng chú ý, **Fortran 2023** bổ sung biểu thức điều kiện ba ngôi `(cond ? expr_true : expr_false)` và thủ tục `simple` (còn chặt hơn `pure`: cấm tuyệt đối mọi tham chiếu biến ngoài phạm vi qua `use` hay host association).

Ada yêu cầu cấu trúc điều khiển phải **đầy đủ tuyệt đối (exhaustive)** trong khối `case ... is`: nếu thiếu bất kỳ giá trị nào trong miền của kiểu phân nhánh (và không có `when others =>`), trình biên dịch từ chối biên dịch. Ada 2022 hỗ trợ mạnh mẽ **biểu thức định lượng (quantified expressions)** như `for all I in A'Range => A (I) >= 0` và `for some X of Arr => X = Target`, vừa dùng trực tiếp trong logic nghiệp vụ vừa làm tiền/hậu điều kiện cho bộ chứng minh hình thức SPARK.

### Generics & Overloading: `interface` vs `generic` Monomorphization

Fortran đạt được tính đa hình tĩnh thông qua khối `interface` ánh xạ nhiều thủ tục cụ thể (theo `kind` hoặc `rank`) về cùng một tên chung, và hỗ trợ kiểu tham số hóa (Parameterized Derived Types — PDT). Ngược lại, Ada sở hữu hệ thống `generic` bậc nhất đã truyền cảm hứng cho C++ templates và Rust generics, nhưng **kiểm tra kiểu ngay tại định nghĩa generic** (definition-time type checking) thông qua các tham số hình thức ràng buộc (`with function "<"` hoặc `type Element_T is private;`), không phát sinh lỗi giải mã template khổng lồ lúc khởi tạo như C++.

```ada
-- Ada 2022: Generic package có kiểm tra kiểu tại định nghĩa & expression function
generic
   type Index_T is range <>;
   type Elem_T  is digits <>;
   type Vec_T   is array (Index_T range <>) of Elem_T;
package Vector_Ops is
   function Is_Non_Negative (V : Vec_T) return Boolean is
      (for all E of V => E >= 0.0);

   function L1_Norm (V : Vec_T) return Elem_T;
end Vector_Ops;

package body Vector_Ops is
   function L1_Norm (V : Vec_T) return Elem_T is
      Acc : Elem_T := 0.0;
   begin
      for I in V'Range loop
         Acc := Acc + abs (V (I));
      end loop;
      return Acc;
   end L1_Norm;
end Vector_Ops;
```

```fortran
! Fortran 2023: Assumed-shape slicing, WHERE, conditional expression & generic interface
module field_ops
    use, intrinsic :: iso_fortran_env, only: sp => real32, dp => real64
    implicit none (type, external)
    private
    public :: clamp_field

    interface clamp_field
        module procedure :: clamp_sp, clamp_dp
    end interface clamp_field
contains
    pure subroutine clamp_dp(grid, lo, hi, n_clamped)
        real(dp), intent(inout) :: grid(:,:)
        real(dp), intent(in)    :: lo, hi
        integer,  intent(out)   :: n_clamped
        real(dp) :: effective_hi

        ! Biểu thức điều kiện chuẩn Fortran 2023
        effective_hi = (hi >= lo ? hi : lo)
        n_clamped = count(grid < lo .or. grid > effective_hi)

        where (grid < lo)
            grid = lo
        elsewhere (grid > effective_hi)
            grid = effective_hi
        end where
    end subroutine clamp_dp

    pure subroutine clamp_sp(grid, lo, hi, n_clamped)
        real(sp), intent(inout) :: grid(:,:)
        real(sp), intent(in)    :: lo, hi
        integer,  intent(out)   :: n_clamped
        n_clamped = count(grid < lo .or. grid > hi)
        grid = min(max(grid, lo), hi)
    end subroutine clamp_sp
end module field_ops
```

Tóm lại, cú pháp cốt lõi của Fortran và Ada không đánh đổi độ rõ ràng để lấy sự ngắn gọn bề mặt. Mỗi từ khóa — từ `implicit none`, `intent(in)`, `pure` trong Fortran đến `range`, `mod`, `in out`, `generic` trong Ada — đều đóng vai trò là **hợp đồng trực tiếp với bộ tối ưu hóa và bộ kiểm chứng tĩnh**, đặt nền móng cho toàn bộ năng lực siêu máy tính và chứng minh toán học ở các chương sau.
