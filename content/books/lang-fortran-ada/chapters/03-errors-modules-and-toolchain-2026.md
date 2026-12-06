# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Xây dựng hệ thống lớn bằng Fortran hay Ada đòi hỏi sự hiểu biết thấu đáo về cách hai ngôn ngữ xử lý lỗi trong môi trường không có runtime nặng, cách tổ chức ranh giới biên dịch để tránh sụp đổ thời gian build, và bộ công cụ (toolchain) đã lột xác mạnh mẽ ra sao tính đến năm 2026.

## 1. Chiến lược Xử lý Lỗi: Mã Trạng thái Tường minh vs Ngoại lệ Được Chứng minh Vô hiệu

### Fortran: Không có Ngoại lệ (No Exceptions) — Chỉ có `stat`, `errmsg` & Cờ IEEE

Fortran **hoàn toàn không có cơ chế `try / catch` hay stack unwinding**. Quyết định kiến trúc này giúp mã sinh ra giữ luồng điều khiển phẳng tuyệt đối, không chèn bảng unwinding (`.eh_frame`) vào vòng lặp nóng và tương thích tự nhiên với thực thi vector/GPU. Lỗi trong Modern Fortran được xử lý theo ba kênh tường minh:

1. **Mã trạng thái nội tại (`stat=`, `errmsg=`, `iostat=`):** Mọi thao tác cấp phát (`allocate`), I/O (`open`/`read`/`write`), hay đồng bộ Coarray (`sync all`, `change team`) đều nhận hai tham số tùy chọn `stat` (mã số nguyên, `0` là thành công) và `errmsg` (chuỗi mô tả lỗi). Nếu bỏ qua `stat=` mà lỗi xảy ra, runtime sẽ chấm dứt chương trình lập tức (`error stop`).
2. **Ngoại lệ Dấu phẩy động IEEE 754 (`ieee_exceptions`):** Chuẩn Fortran cung cấp module nội tại `ieee_exceptions` và `ieee_arithmetic` cho phép đọc/ghi trực tiếp thanh ghi trạng thái FPU phần cứng (`ieee_overflow`, `ieee_divide_by_zero`, `ieee_invalid`, `ieee_is_nan`, `ieee_is_finite`) và kiểm soát chế độ làm tròn (`ieee_set_rounding_mode`) mà không cần inline assembly.
3. **Kiểu kết quả tường minh (Result Idiom) trong thư viện hiện đại:** Cộng đồng Fortran hiện đại (như `stdlib` và `fpm`) truyền một biến `type(error_t), allocatable, intent(out) :: err` hoặc kiểu trả về chứa mã lỗi để lan truyền lỗi sạch sẽ xuyên suốt các tầng module mà không gọi `error stop` bên trong thư viện.

```fortran
! Modern Fortran: Xử lý lỗi tường minh qua stat/errmsg, IEEE FPU flags & error_t
module io_safe_loader
    use, intrinsic :: iso_fortran_env, only: dp => real64, iostat_end
    use, intrinsic :: ieee_exceptions, only: ieee_get_flag, ieee_set_flag, &
                                             ieee_invalid, ieee_overflow
    implicit none (type, external)
    private
    public :: error_t, load_matrix_checked

    type :: error_t
        integer :: code = 0
        character(len=:), allocatable :: message
    end type error_t
contains
    subroutine load_matrix_checked(path, n, mat, err)
        character(len=*), intent(in) :: path
        integer, intent(in) :: n
        real(dp), allocatable, intent(out) :: mat(:,:)
        type(error_t), allocatable, intent(out) :: err

        integer :: u, ios, alloc_stat
        character(len=256) :: msg
        logical :: had_invalid, had_overflow

        call ieee_set_flag([ieee_invalid, ieee_overflow], .false.)

        allocate(mat(n, n), stat=alloc_stat, errmsg=msg)
        if (alloc_stat /= 0) then
            err = error_t(code=alloc_stat, message="Allocation failed: " // trim(msg))
            return
        end if

        open(newunit=u, file=path, status="old", action="read", &
             form="unformatted", access="stream", iostat=ios, iomsg=msg)
        if (ios /= 0) then
            err = error_t(code=ios, message="Open failed: " // trim(msg))
            return
        end if

        read(u, iostat=ios, iomsg=msg) mat
        close(u)
        if (ios /= 0 .and. ios /= iostat_end) then
            err = error_t(code=ios, message="Read error: " // trim(msg))
            return
        end if

        call ieee_get_flag(ieee_invalid, had_invalid)
        call ieee_get_flag(ieee_overflow, had_overflow)
        if (had_invalid .or. had_overflow) then
            err = error_t(code=-2, message="IEEE 754 NaN/Overflow flag raised during load")
        end if
    end subroutine load_matrix_checked
end module io_safe_loader
```

### Ada / SPARK: Ngoại lệ Cấu trúc vs Chứng minh Vô hiệu ở Bare-Metal

Ada chuẩn hỗ trợ ngoại lệ có cấu trúc (`Constraint_Error`, `Program_Error`, `Storage_Error`, `Tasking_Error` và ngoại lệ tự định nghĩa) với cú pháp `raise My_Error with "context";` và khối `exception when E : Constraint_Error => ...`. Trên hệ điều hành thông thường (Linux/Windows/VxWorks), GNAT dùng bảng Zero-Cost Exception (ZCX) dựa trên DWARF unwinding — không tốn chi phí CPU trên đường chạy bình thường (happy path).

Tuy nhiên, trong hệ thống nhúng tối mật (avionics/vệ tinh dùng hồ sơ **Ravenscar** hoặc **Zero Footprint — ZFP**), lan truyền ngoại lệ động gây ra thời gian thực thi tồi tệ nhất (WCET) không tất định. Kỹ sư Ada giải quyết bằng chỉ thị `pragma Restrictions (No_Exception_Propagation);`: mọi `raise` cục bộ không có handler tại chỗ lập tức nhảy về bộ xử lý cuối cùng `__gnat_last_chance_handler` (ghi hộp đen và reset an toàn). Khi kết hợp **SPARK**, mục tiêu còn triệt để hơn: `GNATprove` **chứng minh tĩnh rằng không có câu lệnh `raise` ngầm nào có thể chạm tới được**, biến ngoại lệ từ cơ chế runtime thành nghĩa vụ kiểm chứng tại biên dịch.

## 2. Hệ thống Module, Đóng gói & Triệt tiêu Biên dịch Dây chuyền

### Fortran `module` và `submodule` (Giải quyết Compilation Cascade)

Hệ thống `module` ra mắt từ Fortran 90 cung cấp không gian tên, kiểm tra giao diện tường minh (explicit interface) và đóng gói (`private` mặc định, chỉ xuất khẩu những gì cần thiết bằng `public`). Tuy nhiên, một nhược điểm khét tiếng của `module` truyền thống là tệp nhị phân giao diện `.mod` được sinh lại mỗi khi thân thủ tục thay đổi, kích hoạt **hiệu ứng domino biên dịch lại (compilation cascade)** toàn bộ đồ thị phụ thuộc trong các mã mô phỏng khí hậu hay CFD hàng triệu dòng.

Chuẩn Fortran 2008/2018 giải quyết triệt để vấn đề này bằng **`submodule`**:
- Tệp `module` cha chỉ chứa kiểu dữ liệu và chữ ký `module subroutine / module function` bên trong khối `interface`.
- Tệp `submodule (parent_mod) impl_submod` chứa phần cài đặt chi tiết. Sửa mã bên trong `submodule` **không bao giờ làm thay đổi tệp `.mod` của module cha**, chỉ cần biên dịch lại duy nhất tệp con và liên kết lại (relink) — tương đương hoàn hảo mô hình `.ads`/`.adb` của Ada.

### Ada `package` (`.ads` / `.adb`), Child Packages & `SPARK_Mode`

Ada thiết kế sự tách biệt giao diện–cài đặt ngay từ ngày đầu (1983):
- **Package Specification (`.ads`)**: khai báo giao diện công khai (`public`) và phần `private` (ẩn cấu trúc bên trong đối với người dùng nhưng vẫn cho phép trình biên dịch biết kích thước byte để cấp phát trực tiếp trên stack — không cần con trỏ `pImpl` trên heap như C++!).
- **Package Body (`.adb`)**: chứa mã cài đặt thực sự. Thay đổi `.adb` không buộc biên dịch lại bất kỳ khách hàng nào sử dụng `.ads`.
- **Hierarchical Child Packages**: `Avionics.Nav.Kalman` tự động nhìn thấy phần `private` của gói cha `Avionics.Nav` mà không làm lộ nó ra bên ngoài, giúp phân rã hệ thống lớn cực kỳ gọn gàng. Với những bài toán phức tạp, `limited with` giải quyết triệt để phụ thuộc vòng (circular dependencies) giữa các đặc tả kiểu.
- **Ranh giới `SPARK_Mode`**: cho phép trộn lẫn mã SPARK đã chứng minh (`SPARK_Mode => On`) với mã Ada tương tác phần cứng cấp thấp (`SPARK_Mode => Off`) trong cùng một package: phần spec `.ads` bật `SPARK_Mode => On` để cung cấp hợp đồng cho bên ngoài, còn phần body `.adb` tương tác thanh ghi/DMA tắt `SPARK_Mode => Off` và kiểm chứng bằng kiểm thử phần cứng.

```ada
-- Ada 2022 / SPARK: Tách biệt .ads/.adb, phần private stack-allocatable & SPARK_Mode
-- File: avionics-watchdog.ads
package Avionics.Watchdog with SPARK_Mode => On is
   type Watchdog_Timer is limited private;

   function Is_Armed (W : Watchdog_Timer) return Boolean;

   procedure Arm (W : in out Watchdog_Timer; Timeout_Ms : Positive)
     with
       Pre  => not Is_Armed (W) and then Timeout_Ms <= 10_000,
       Post => Is_Armed (W);

   procedure Kick (W : in out Watchdog_Timer)
     with Pre => Is_Armed (W);
private
   -- Khách hàng không đọc được trường bên trong, nhưng compiler vẫn biết kích thước trên Stack
   type Watchdog_Timer is limited record
      Armed      : Boolean := False;
      Deadline   : Natural := 0;
      Hw_Reg_Idx : Natural range 0 .. 7 := 0;
   end record;

   function Is_Armed (W : Watchdog_Timer) return Boolean is (W.Armed);
end Avionics.Watchdog;
```

## 3. Hệ sinh thái Build, Package, Lint & Test chuẩn 2026

Trước năm 2020, cả Fortran lẫn Ada đều mang tiếng là phải tự viết hàng trăm dòng `Makefile`/`CMakeLists.txt` thủ công và sao chép thư viện bằng tay. Đến năm 2026, cả hai hệ sinh thái đã sở hữu trình quản lý gói hiện đại lấy cảm hứng trực tiếp từ Cargo của Rust:

:::modern2026 Hệ sinh thái Toolchain Fortran 2023 & Ada 2022 năm 2026 | status=evolved
- **Fortran 2026 (`fpm` + `LLVM Flang` + `Intel ifx`):** Trình quản lý gói `fpm` (Fortran Package Manager, khai báo qua `fpm.toml`) cùng thư viện chuẩn cộng đồng `stdlib` đã trở thành chuẩn mực cho dự án mới, tự động phân giải phụ thuộc module/submodule và tích hợp chạy test (`test-drive`, `pFUnit`). Về trình biên dịch, Intel đã **khai tử hoàn toàn `ifort` cổ điển**, thay bằng **`ifx` dựa trên LLVM** hỗ trợ đầy đủ Fortran 2023 và GPU OpenMP offload; **`flang-new` (LLVM Flang)** đã đạt độ trưởng thành sản xuất cho HPC CPU; **`gfortran 14/15`** tiếp tục là xương sống mã nguồn mở; còn **`LFortran`** mở ra biên dịch tương tác/JIT. Về trải nghiệm lập trình, `fortls` (LSP) kết hợp linter viết bằng Rust cực nhanh **`fortitude`** và formatter `fprettify` giúp kiểm tra tự động quy tắc `implicit none`, `intent`, và bẫy `save` ngầm.
- **Ada/SPARK 2026 (`Alire` + `GNATprove` + `ALS`):** Trình quản lý gói **`alr` (Alire, khai báo qua `alire.toml`)** quản lý đồng thời cả crate thư viện lẫn phiên bản toolchain (`gnat_native`, `gnat_arm_elf`, `gnat_riscv64_elf`, `gprbuild`, `gnatprove`) trong môi trường cô lập tái lập 100%. Hệ thống build **`gprbuild`** (tệp `.gpr`) vẫn là tiêu chuẩn vàng cho dự án đa ngôn ngữ (Ada + C + Fortran + Assembly) và biên dịch chéo nhúng. IDE hiện đại dùng **Ada Language Server (`ALS`)**, định dạng chuẩn qua **`gnatformat`**, kiểm thử đơn vị bằng **`AUnit`**, và chứng minh hình thức liên tục trong CI/CD bằng `alr exec -- gnatprove -P project.gpr --level=2`.
:::

```toml
# Ví dụ fpm.toml (Fortran Package Manager 2026)
name = "aero-cfd-kernel"
version = "0.4.0"
license = "MIT"
[build]
auto-executables = true
auto-tests = true
[fortran]
implicit-typing = false
implicit-external = false
source-form = "free"
[dependencies]
stdlib = { git = "https://github.com/fortran-lang/stdlib", tag = "v0.7.0" }
[dev-dependencies]
test-drive = { git = "https://github.com/fortran-lang/test-drive" }
```

```toml
# Ví dụ alire.toml (Ada/SPARK Package Manager 2026)
name = "flight_control_core"
version = "1.2.0"
licenses = "Apache-2.0"
[[depends-on]]
gnat = ">=14.0"
gnatprove = "^14.1"
aunit = "^24.0"
[build-switches."*"]
Compile_Checks = "none"
[build-switches.validation]
Style_Checks = ["-gnaty3abcefhiklmnprstx"]
Contracts = "Yes"
```

Dù quy mô kho gói (`fpm-registry` và `Alire index`) vẫn nhỏ hơn nhiều so với crates.io hay PyPI, chất lượng và tính tự động hóa của chuỗi công cụ năm 2026 đã thu hẹp đáng kể rào cản kỹ thuật: một kỹ sư có thể khởi tạo dự án Fortran HPC hay dự án SPARK chứng minh hình thức có CI/CD chỉ bằng vài dòng lệnh `fpm new` hoặc `alr init`.
