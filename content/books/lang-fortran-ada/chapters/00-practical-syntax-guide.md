# Chương 0: Cẩm nang Cú pháp Thực tế Fortran & Ada — Từ Số 0 đến Tự viết Chương trình

Nếu bạn mới học lập trình hoặc chuyển từ Python, JavaScript, C hay Java sang **Modern Fortran (2018/2023)** và **Ada (2012/2022)**, điểm dễ chịu đầu tiên là cả hai đều **không phân biệt chữ hoa/chữ thường** (`Total` và `total` là một), dùng **từ khóa tiếng Anh rõ nghĩa** thay cho ngoặc nhọn `{ ... }`, và biên dịch thẳng ra file thực thi native. Chương 0 cung cấp cú pháp thực chiến để bạn gõ, biên dịch và chạy chương trình ngay trước khi đi sâu vào kiến trúc bộ nhớ và kiểm chứng hình thức ở Chương 1–6.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Cả Fortran và Ada đều chỉ hỗ trợ **comment một dòng** (không có block comment `/* ... */`); muốn ghi chú nhiều dòng, đặt ký tự comment ở đầu mỗi dòng.

### Ví dụ chạy được ngay bằng Fortran (`hello_io.f90`)

```fortran
! Dấu (!) bắt đầu comment 1 dòng trong Fortran.
program hello_io
    implicit none

    character(len=50) :: user_name
    integer           :: user_age

    print *, "Xin chao! Hay nhap ten cua ban:"
    read(*, '(A)') user_name        ! '(A)' đọc cả dòng chữ có dấu cách

    print *, "Nhap tuoi cua ban:"
    read(*, *) user_age             ! Đọc số nguyên tự động theo kiểu biến

    ! Xuất có định dạng: A là chuỗi, I0 là số nguyên không khoảng trắng thừa
    write(*, '(A, A, A, I0, A)') "Chao ", trim(user_name), ", ban ", user_age, " tuoi!"
end program hello_io
```

- `program ... end program`: bao bọc điểm khởi chạy chương trình (như `main()`).
- `implicit none`: bắt buộc đặt đầu chương trình để trình biên dịch bắt lỗi biến chưa khai báo (tránh lỗi Fortran tự đoán kiểu theo chữ cái đầu tên biến).
- `::` ngăn cách **kiểu** (trái) và **tên biến** (phải); `trim(...)` cắt khoảng trắng đệm ở cuối chuỗi cố định 50 ký tự; `print *` tự định dạng và xuống dòng.
- **Biên dịch & chạy:** ``gfortran -Wall hello_io.f90 -o hello_io`` rồi chạy ``./hello_io`` (Windows: ``.\hello_io.exe``; hoặc ``fpm run`` với dự án `fpm`).

### Ví dụ chạy được ngay bằng Ada (`hello_io.adb`)

```ada
-- Dấu (--) bắt đầu comment 1 dòng trong Ada.
-- Tên file (.adb) phải trùng tên procedure chính viết thường!
with Ada.Text_IO;         -- Gói nhập/xuất văn bản chuẩn
with Ada.Integer_Text_IO; -- Gói nhập/xuất số nguyên chuẩn

procedure Hello_IO is
   use Ada.Text_IO;         -- Gọi thẳng Put_Line thay vì Ada.Text_IO.Put_Line
   use Ada.Integer_Text_IO; -- Gọi thẳng Get, Put cho Integer

   User_Name : String (1 .. 50); -- Chuỗi 50 ký tự (chỉ số từ 1 đến 50)
   Name_Len  : Natural;          -- Độ dài thực tế người dùng đã nhập
   User_Age  : Integer;
begin
   Put_Line ("Xin chao! Hay nhap ten cua ban:");
   Get_Line (User_Name, Name_Len);

   Put_Line ("Nhap tuoi cua ban:");
   Get (User_Age);

   Put ("Chao " & User_Name (1 .. Name_Len) & ", ban ");
   Put (User_Age, Width => 0); -- Width => 0 in số gọn không chêm dấu cách
   Put_Line (" tuoi!");
end Hello_IO;
```

- `with` nạp thư viện; `use` mở không gian tên; giữa `is` và `begin` là vùng khai báo biến; giữa `begin` và `end Hello_IO;` là phần lệnh (mỗi lệnh kết thúc bằng `;`).
- `Put_Line` in xong tự xuống dòng; `Put` in trên cùng dòng; `&` nối chuỗi.
- **Biên dịch & chạy:** ``gnatmake hello_io.adb`` rồi chạy ``./hello_io`` (Windows: ``.\hello_io.exe``; hoặc ``alr run`` với Alire).

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Cả hai ngôn ngữ đều kiểm tra kiểu tĩnh (static typing) và **không có `null`/`None` mặc định** trên biến thường.

**Quy tắc vàng trong Fortran:** bên trong hàm/thủ tục, hãy **tách riêng dòng khai báo và dòng gán giá trị** (viết `integer :: x` rồi dòng dưới mới gán `x = 0`), trừ hằng số `parameter`. Vì viết `integer :: x = 0` trong hàm Fortran khiến `x` giữ lại giá trị cũ ở các lần gọi sau.

```fortran
program types_demo
    use, intrinsic :: iso_fortran_env, only: dp => real64, i64 => int64
    implicit none

    ! Hằng số (parameter): bất biến tại thời điểm biên dịch
    real(dp), parameter :: PI = 3.141592653589793_dp
    integer,  parameter :: MAX_USERS = 100

    ! Biến nền tảng: nguyên, thực 32/64-bit, logic, chuỗi và biến tùy chọn
    integer              :: count
    integer(i64)         :: population
    real                 :: ratio_32
    real(dp)             :: distance_64
    logical              :: is_active       ! .true. hoặc .false.
    character(len=20)    :: status_msg
    integer, allocatable :: opt_score       ! Dùng allocatable thay cho khái niệm nullable

    count       = 7
    population  = 8100000000_i64   ! Fortran cấm dùng _ ngăn cách chữ số (chỉ dùng trước _i64)
    ratio_32    = 2.5
    distance_64 = 12.75_dp * PI
    is_active   = .true.
    status_msg  = "San sang"

    ! Ép kiểu tường minh: tránh chia nguyên (7 / 2 = 3)
    ratio_32 = real(count) / 2.0
    count    = int(distance_64)    ! Cắt bỏ phần thập phân
    count    = nint(distance_64)   ! Làm tròn gần nhất

    ! Kiểm tra biến có giá trị hay chưa bằng allocated()
    if (.not. allocated(opt_score)) then
        opt_score = 95
    end if

    print *, MAX_USERS, ratio_32, count, population, is_active
    print *, "status = [", trim(status_msg), "], opt_score =", opt_score
end program types_demo
```

### Tương đương trong Ada 2022

- **Biến & hằng số:** `Count : Integer := 7;` dùng `:` trước kiểu và `:=` để gán (Ada không bị lỗi giữ trạng thái cũ như Fortran). Hằng số viết `Max_Users : constant Integer := 100;` hoặc `Pi : constant := 3.14159_26535;`. Ada **cho phép dấu `_` ngăn cách chữ số** (`8_100_000_000`).
- **Kiểu nền tảng:** `Integer`, `Long_Long_Integer`, `Float`, `Long_Float`, `Boolean` (`True`/`False`), `Character` (`'A'` nháy đơn), `String (1 .. 20)` (`"..."` nháy kép). Thay cho `null`, Ada ưu tiên `record` có cờ `Valid : Boolean` hoặc con trỏ `access`.
- **Ép kiểu & đổi chuỗi:** `Float (Count) / 2.0`, `Integer (Val)` (làm tròn tự động; cắt phần lẻ dùng `Integer (Float'Truncation (Val))`), đổi số thành chuỗi dùng `Integer'Image (42)`, đổi chuỗi thành số dùng `Integer'Value ("42")`.

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

Cả hai ngôn ngữ đều dùng `**` cho lũy thừa (`2 ** 3 = 8`) và `/=` cho **"khác nhau"** (thay `!=`). Chia lấy dư trong Fortran dùng hàm `mod(a, b)`, còn Ada dùng toán tử `a mod b`.

```fortran
program control_flow
    implicit none

    integer :: score, i, total, retry
    character(len=1) :: grade
    logical :: passed

    score = 84
    passed = (score >= 50) .and. (score <= 100) ! Toán tử logic: .and., .or., .not.

    ! 1. Rẽ nhánh if / else if / else
    if (.not. passed) then
        grade = "F"
    else if (score >= 85) then
        grade = "A"
    else if (score >= 70) then
        grade = "B"
    else
        grade = "C"
    end if

    ! 2. select case (không tự trôi xuống nhánh dưới như switch của C)
    select case (grade)
    case ("A")
        print *, "Xuat sac!"
    case ("B", "C")
        print *, "Dat yeu cau."
    case default
        print *, "Can thi lai."
    end select

    ! 3. Vòng lặp đếm cố định: do bien = dau, cuoi [, buoc]
    total = 0
    do i = 1, 10
        if (mod(i, 2) /= 0) cycle   ! cycle = continue (bỏ qua số lẻ)
        total = total + i
    end do
    print *, "Tong chan (1..10) =", total

    ! 4. Vòng lặp điều kiện (do while) và thoát sớm (exit)
    retry = 1
    do while (retry <= 5)
        print *, "Thu lan:", retry
        if (retry == 3) exit        ! exit = break
        retry = retry + 1
    end do
end program control_flow
```

**Chọn vòng lặp nào?** Dùng `do i = dau, cuoi, buoc` (hoặc `for I in 1 .. 10 loop` trong Ada) khi biết số bước lặp hoặc duyệt mảng (đếm lùi dùng bước `-1`). Dùng `do while` / `while ... loop` khi điều kiện dừng phụ thuộc trạng thái tính toán bên trong vòng lặp.

### Khác biệt Cú pháp Quan trọng trong Ada 2022

| Cấu trúc / Toán tử | Fortran | Ada (Lưu ý dễ nhầm) |
| :--- | :--- | :--- |
| Gán vs So sánh bằng | `x = 5` (gán) · `x == 5` (so sánh) | `X := 5;` (gán) · `X = 5` (so sánh!) |
| Chuỗi & Logic | `//` · `.and.`, `.or.`, `.not.` | `&` · `and`, `or`, `not` |
| Đánh giá ngắn mạch | `.and.`/`.or.` không đảm bảo ngắn mạch | `and then`, `or else` (an toàn khi check biên) |
| Rẽ nhánh `else if` | `if (...) then ... else if (...) then ... end if` | `if ... then ... elsif ... else ... end if;` (viết `elsif`) |
| Nhiều nhánh `case` | `select case (x) ... case default end select` | `case X is when 'A' => ... when others => ... end case;` |
| Vòng lặp & Đếm lùi | `do i = 1, 10` · `do i = 10, 1, -1` | `for I in 1 .. 10 loop` · `for I in reverse 1 .. 10 loop` |
| Dừng / Bỏ qua lượt | `exit` (break) · `cycle` (continue) | `exit when ĐK;` (không có `continue`, dùng `if` bọc thân) |

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Cả Fortran và Ada đều tách biệt **`function`** (trả về 1 giá trị dùng trong biểu thức) và **`subroutine` / `procedure`** (thực hiện hành động hoặc trả nhiều kết quả qua tham số đầu ra).

```fortran
program functions_demo
    implicit none

    real :: avg, total
    integer :: doubled

    avg = calc_average(8.0, 9.0)
    print *, "Trung binh mac dinh   =", avg
    print *, "Trung binh trong so 2 =", calc_average(8.0, 9.0, weight=2.0)

    ! Gọi subroutine bằng từ khóa call; kết quả xuất ra biến total
    call scale_and_sum(3.0, 4.0, factor=10.0, scaled_sum=total)
    print *, "Tong sau nhan he so   =", total

    ! Truyền hàm double_val như một callback
    doubled = apply_int_op(5, double_val)
    print *, "Ket qua ap dung ham   =", doubled

contains
    function calc_average(a, b, weight) result(res)
        real, intent(in) :: a, b             ! intent(in): chỉ đọc
        real, intent(in), optional :: weight ! optional: có thể bỏ qua khi gọi
        real :: res, w

        w = 1.0
        if (present(weight)) w = weight      ! present() kiểm tra có truyền weight không
        res = (a + b * w) / (1.0 + w)
    end function calc_average

    subroutine scale_and_sum(x, y, factor, scaled_sum)
        real, intent(in)  :: x, y, factor
        real, intent(out) :: scaled_sum      ! intent(out): ghi kết quả trả ra
        scaled_sum = (x + y) * factor
    end subroutine scale_and_sum

    function apply_int_op(n, op) result(res)
        integer, intent(in) :: n
        interface                            ! Mô tả chữ ký hàm được truyền vào
            function op(v) result(r)
                implicit none
                integer, intent(in) :: v
                integer :: r
            end function op
        end interface
        integer :: res
        res = op(n)
    end function apply_int_op

    function double_val(v) result(r)
        integer, intent(in) :: v
        integer :: r
        r = v * 2
    end function double_val
end program functions_demo
```

**Tương đương trong Ada 2022:**
- **Chế độ tham số:** `intent(in)`, `intent(out)`, `intent(inout)` tương ứng `in` (mặc định), `out`, `in out` — ví dụ `procedure Scale_And_Sum (X, Y, Factor : in Float; Scaled_Sum : out Float)`. Khi gọi dùng `Scale_And_Sum (3.0, 4.0, Factor => 10.0, Scaled_Sum => Total);` (không có từ khóa `call`, truyền theo tên dùng `=>`).
- **Giá trị mặc định & Expression function:** Ada hỗ trợ giá trị mặc định ngay trên tham số (`Weight : Float := 1.0`) và hàm biểu thức một dòng thay thế lambda gọn nhẹ: `function Double_Val (V : Integer) return Integer is (V * 2);`, truyền qua tham số `access function (V : Integer) return Integer`.

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Mảng Fortran và mảng/`String` mặc định của Ada đều đánh chỉ số từ **`1`**. Ngoài ra, Fortran tập trung vào mảng đa chiều và bản ghi (`type`), không tích hợp sẵn `Map`/`Set` trong lõi ngôn ngữ; ngược lại, Ada cung cấp sẵn `Vectors`, `Ordered_Maps` và `Ordered_Sets` trong `Ada.Containers`.

### Mảng động, Bản ghi & Chuỗi trong Fortran (`collections_strings.f90`)

```fortran
program collections_strings
    implicit none

    type :: task_t
        integer :: id
        character(len=30) :: title
        logical :: done
    end type task_t

    integer, allocatable :: nums(:)
    integer :: fixed_arr(4) = [10, 20, 30, 40]
    type(task_t) :: tasks(2)
    character(len=:), allocatable :: raw_line, formatted
    character(len=64) :: buffer
    integer :: comma_pos, i

    ! CRUD trên mảng động & phép toán toàn mảng
    nums = [5, 10, 15, 20, 25]
    nums(3) = 99
    nums = [nums, 30]                          ! Nối thêm phần tử vào cuối
    print *, "Cat lat (2:4):", nums(2:4), "| Tong =", sum(nums), "| Size =", size(nums)
    print *, "Fixed * 2:", fixed_arr * 2

    ! Truy cập trường của derived type dùng dấu %
    tasks(1) = task_t(id=1, title="Doc tai lieu", done=.true.)
    tasks(2) = task_t(id=2, title="Viet ma nguon", done=.false.)
    do i = 1, size(tasks)
        print *, tasks(i)%id, trim(tasks(i)%title), tasks(i)%done
    end do

    ! Chuỗi: xóa khoảng trắng 2 đầu, tìm kiếm, cắt & format
    raw_line = "  Fortran,Ada  "
    raw_line = trim(adjustl(raw_line))
    comma_pos = index(raw_line, ",")
    if (comma_pos > 0) then
        print *, "Phan 1:", raw_line(1 : comma_pos - 1)
        print *, "Phan 2:", raw_line(comma_pos + 1 : len_trim(raw_line))
    end if

    write(buffer, '(A, I0, A)') "Tong cong ", size(nums), " so."
    formatted = trim(buffer)
    print *, formatted
end program collections_strings
```

### Vector, Map, Set, Record & Chuỗi trong Ada (`collections_ada.adb`)

```ada
with Ada.Text_IO;
with Ada.Strings;
with Ada.Strings.Unbounded;
with Ada.Containers.Vectors;
with Ada.Containers.Indefinite_Ordered_Maps;
with Ada.Containers.Indefinite_Ordered_Sets;

procedure Collections_Ada is
   use Ada.Text_IO;
   use Ada.Strings.Unbounded;

   package Int_Vecs is new Ada.Containers.Vectors
     (Index_Type => Positive, Element_Type => Integer);
   package Score_Maps is new Ada.Containers.Indefinite_Ordered_Maps
     (Key_Type => String, Element_Type => Integer);
   package Tag_Sets is new Ada.Containers.Indefinite_Ordered_Sets
     (Element_Type => String);

   type Task_T is record
      ID    : Positive;
      Title : Unbounded_String;
      Done  : Boolean;
   end record;

   Nums   : Int_Vecs.Vector;
   Scores : Score_Maps.Map;
   Tags   : Tag_Sets.Set;
   T      : Task_T;
   Line   : Unbounded_String;
   Pos    : Natural;
begin
   -- Vector: Thêm, sửa, xóa phần tử cuối & duyệt trực tiếp
   Nums.Append (10);
   Nums.Append (20);
   Nums.Append (30);
   Nums.Replace_Element (2, 99);
   Nums.Delete_Last;
   for N of Nums loop
      Put (Integer'Image (N));
   end loop;
   New_Line;

   -- Map (Key -> Value) & Set (không trùng lặp)
   Scores.Include ("An", 85);
   Scores.Include ("Binh", 92);
   Scores.Include ("An", 90); -- Cập nhật giá trị của "An"
   if Scores.Contains ("An") then
      Put_Line ("Diem An:" & Integer'Image (Scores.Element ("An")));
   end if;
   Scores.Delete ("Binh");

   Tags.Include ("HPC");
   Tags.Include ("Safety");
   Tags.Include ("HPC");
   Put_Line ("So tag:" & Ada.Containers.Count_Type'Image (Tags.Length));

   -- Record (dùng dấu chấm .) & Chuỗi động Unbounded_String
   T := (ID => 1, Title => To_Unbounded_String ("Kiem tra cam bien"), Done => False);
   Put_Line ("Task:" & Integer'Image (T.ID) & " - " & To_String (T.Title));

   Line := Trim (To_Unbounded_String ("  Fortran,Ada  "), Ada.Strings.Both);
   Pos  := Index (Line, ",");
   if Pos > 0 then
      Put_Line ("1: " & Slice (Line, 1, Pos - 1) & " | 2: " & Slice (Line, Pos + 1, Length (Line)));
   end if;
end Collections_Ada;
```

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

- **Tổ chức mã:** Fortran đặt kiểu và hàm dùng chung vào `module ten_mod ... contains ... end module ten_mod`, file khác nạp bằng `use ten_mod, only: ...`. Ada tách thành file đặc tả `.ads` (`package Pkg is ...`) và file cài đặt `.adb` (`package body Pkg is ...`), file khác nạp bằng `with Pkg;`.
- **Xử lý lỗi:** Fortran không có `try/catch`; các lệnh I/O, phân tích chuỗi hay cấp phát nhận `iostat=ios` / `stat=st` (`0` = thành công) và dừng khẩn cấp bằng `error stop "Thong bao"`. Ada dùng khối `begin ... exception when Constraint_Error => ... end;` và ném lỗi qua `raise`.

### Bài tập Tổng hợp: Bộ Lọc & Thống kê Nhiệt độ Cảm biến (`sensor_report.f90`)

Lưu file và chạy ``gfortran -Wall sensor_report.f90 -o sensor_report && ./sensor_report``:

```fortran
module stats_mod
    implicit none
    type :: reading_t
        integer :: sensor_id
        real    :: temp_c
    end type reading_t
contains
    function average_temp(items) result(avg)
        type(reading_t), intent(in) :: items(:)
        real :: avg
        avg = 0.0
        if (size(items) > 0) avg = sum(items%temp_c) / real(size(items))
    end function average_temp
end module stats_mod

program sensor_report
    use stats_mod, only: reading_t, average_temp
    implicit none
    real, parameter :: MIN_C = -40.0, MAX_C = 85.0
    character(len=8) :: raw_inputs(5) = ["24.5", "BAD!", "31.2", "99.9", "28.3"]
    type(reading_t), allocatable :: valid_list(:)
    integer :: i, ios, skipped
    real :: val
    allocate(valid_list(0))
    skipped = 0
    do i = 1, size(raw_inputs)
        read(raw_inputs(i), *, iostat=ios) val
        if (ios /= 0) then
            skipped = skipped + 1
            write(*, '(A, I0, A, A)') "Bo qua loi doc #", i, ": ", trim(raw_inputs(i))
            cycle
        else if (val < MIN_C .or. val > MAX_C) then
            skipped = skipped + 1
            write(*, '(A, I0, A, F6.2)') "Bo qua ngoai nguong #", i, ": ", val
            cycle
        end if
        valid_list = [valid_list, reading_t(i, val)]
    end do
    print *, "--- BAO CAO CAM BIEN ---"
    do i = 1, size(valid_list)
        write(*, '(A, I0, A, F6.2, A)') "Cam bien #", valid_list(i)%sensor_id, ": ", valid_list(i)%temp_c, " C"
    end do
    write(*, '(A, I0, A, I0, A, F6.2, A)') "Hop le: ", size(valid_list), " | Loi: ", skipped, " | TB: ", average_temp(valid_list), " C"
end program sensor_report
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Quên `implicit none` trong Fortran:** Biến gõ sai tên không báo lỗi mà âm thầm thành `integer` (`i..n`) hoặc `real`. Luôn đặt `implicit none` đầu mọi `program` và `module`.
2. **Khởi tạo biến cục bộ ngay dòng khai báo trong hàm Fortran:** Viết `integer :: s = 0` khiến `s` giữ giá trị cũ sang lần gọi sau. Hãy tách `integer :: s` rồi gán `s = 0` ở dòng riêng.
3. **Nhầm `=` với `:=` và gõ `!=`:** Cả hai dùng `/=` cho "khác". Trong Ada, `:=` là gán còn `=` là so sánh bằng — ngược với Fortran (`=` gán, `==` so sánh).
4. **Dùng `.or.`/`.and.` kiểm tra lỗi và đọc giá trị cùng lúc trong Fortran:** Vì không đảm bảo ngắn mạch, `if (ios /= 0 .or. val > 85.0)` vẫn có thể đọc biến `val` lỗi. Hãy tách `if ... else if ...` hoặc dùng `and then`/`or else` trong Ada.
5. **Tên file Ada lệch tên `procedure` hoặc nhầm nháy đơn/kép:** `Hello_IO` phải đặt tên file `hello_io.adb`; trong Ada, `'A'` là `Character` (1 ký tự), còn `"ABC"` là `String`.
:::

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Bảng dưới đây đối chiếu trực tiếp cú pháp **Modern Fortran (2018/2023)** và **Ada (2012/2022)** theo 14 nhóm tác vụ cốt lõi để bạn tra cứu song song ngay khi viết mã.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi tạo & chạy / biên dịch (CLI) | `F: gfortran -Wall app.f90 -o app && ./app` (`fpm run`) · `Ada: gnatmake app.adb && ./app` (`alr run`) | Biên dịch ra tệp thực thi native; `fpm` (Fortran) và `alr` (Alire, Ada) quản lý dự án hiện đại. |
| Chú thích mã nguồn (Comment) | `F: ! Ghi chú 1 dòng` · `Ada: -- Ghi chú 1 dòng` | Cả hai đều không có block comment `/* ... */`; muốn ghi chú nhiều dòng đặt ký tự đầu mỗi dòng. |
| Nạp thư viện & Mô-đun / Gói | `F: use my_mod, only: f` · `Ada: with Ada.Text_IO; use Ada.Text_IO;` | Fortran dùng `use` (thêm `only:` tránh trùng tên); Ada dùng `with` nạp gói và `use` mở phạm vi. |
| Chương trình chính & kiểm kiểu | `F: program app / implicit none / ... / end program` · `Ada: procedure App is ... begin ... end App;` | Luôn đặt `implicit none` ở Fortran để cấm đoán kiểu ngầm; tên file Ada `.adb` trùng procedure viết thường. |
| Tạo biến (khai báo & khởi tạo) | `F: integer :: x` rồi `x = 10` · `Ada: X : Integer := 10;` | Không phân biệt hoa/thường; trong hàm Fortran tách dòng gán để tránh giữ trạng thái `save` ngầm. |
| Khai báo hằng số bất biến | `F: real(dp), parameter :: PI = 3.14159_dp` · `Ada: Max_N : constant Integer := 100;` | Hằng biên dịch cấm gán đè; `dp => real64` từ `iso_fortran_env` chuẩn hóa độ chính xác 64-bit. |
| Kiểu cơ bản & ép kiểu tường minh | `F: integer, real(dp), logical, character(len=20)` + `real(n)` · `Ada: Integer, Long_Float, Boolean, String` + `Float(N)` | Dùng `/=` cho "khác nhau" thay `!=`; không tự ép kiểu làm hẹp số; `nint(x)` làm tròn gần nhất. |
| Chuỗi ký tự & đổi số ↔ chuỗi | `F: trim(s)`, `adjustl(s)`, `write(buf, '(I0)') n` · `Ada: Unbounded_String`, `Integer'Image(N)`, `Integer'Value("42")` | Fortran `character(len=N)` đệm dấu cách cuối (`trim` để cắt); Ada nối chuỗi bằng `&`. |
| Nhập / Xuất (`I/O`) & định dạng | `F: read(*, *) x; write(*, '(A, I0)') "N=", x` · `Ada: Get(X); Put_Line("N=" & Integer'Image(X));` | Fortran dùng `print *,` cho xuất nhanh hoặc chuỗi format `(A, I0, F6.2)`; Ada tách `Put` và `Put_Line`. |
| Rẽ nhánh `if` / `else` & logic ngắn mạch | `F: if (c) then ... else if (c2) then ... end if` · `Ada: if C then ... elsif C2 then ... end if;` | Ada viết liền `elsif`; logic Fortran dùng `.and.`, `.or.`, `.not.`; Ada có `and then`/`or else` ngắn mạch. |
| Rẽ nhánh nhiều giá trị (`case`) | `F: select case (x) / case (1, 2) / ... / case default / end select` · `Ada: case X is when 1 \| 2 => ... when others => ... end case;` | Không tự trôi giữa các nhánh; trình biên dịch Ada bắt buộc phải phủ kín mọi giá trị có thể của `X`. |
| Vòng lặp đếm & lặp điều kiện | `F: do i = 1, 10, 2 ... end do` / `do while (c)` · `Ada: for I in reverse 1 .. 10 loop ... end loop;` / `while C loop` | Lệnh thoát vòng là `exit` (Fortran `cycle` = continue; Ada hỗ trợ `exit when ĐK;` rất gọn). |
| Định nghĩa hàm (`function` trả 1 giá trị) | `F: function f(x) result(r)` · `Ada: function F (X : Integer; W : Float := 1.0) return Float` | Gọi trực tiếp trong biểu thức; Ada hỗ trợ tham số mặc định và hàm biểu thức một dòng `is (...)`. |
| Thủ tục (`subroutine` / `procedure`) | `F: subroutine s(x, y)` (`intent(in)`/`out`) · `Ada: procedure S (X : in Float; Y : out Float)` | Trả nhiều đầu ra qua `out`/`inout`; Fortran gọi bằng `call s(...)`, Ada gọi thẳng không cần `call`. |
| Callback & hàm biểu thức thay Lambda | `F: interface / function op(v) ... end interface` · `Ada: function Dbl (V : Int) return Int is (V * 2);` (`access function`) | Truyền hành vi qua tham số hàm có chữ ký tường minh; Ada 2012+ có expression function thay lambda. |
| Kiểu tự định nghĩa (`type` record & `enum`) | `F: type :: task_t / integer :: id / end type` (`t%id`) · `Ada: type Role is (Admin, User); type Task is record ID : Int; end record;` (`T.ID`) | Fortran truy cập trường bản ghi bằng dấu `%`; Ada dùng dấu `.` và định nghĩa kiểu liệt kê chặt chẽ. |
| Đóng gói Mô-đun & Đặc tả/Cài đặt | `F: module stats_mod ... contains ... end module` · `Ada: package Pkg is ...` (`.ads`) + `package body Pkg is ...` (`.adb`) | Fortran gom kiểu/hàm vào `module`; Ada tách biệt giao diện công khai (`.ads`) khỏi cài đặt (`.adb`). |
| Mảng cố định, mảng động & cắt lát | `F: integer, allocatable :: a(:); a = [1, 2]; a(1:2)` · `Ada: package Vec is new Ada.Containers.Vectors(...);` | Chỉ số mặc định bắt đầu từ `1`; Fortran mạnh về phép toán toàn mảng và cắt lát `a(2:4)` đa chiều. |
| Từ điển (`Map`) & Tập hợp (`Set`) | `F: (không có sẵn trong lõi ngôn ngữ)` · `Ada: Ada.Containers.Indefinite_Ordered_Maps` / `Ordered_Sets` (`Include`, `Contains`, `Delete`) | Fortran tập trung vào mảng số học hiệu năng cao; Ada tích hợp sẵn `Vectors`, `Maps` và `Sets`. |
| Xử lý lỗi (`iostat` / `exception`) | `F: read(s, *, iostat=ios) x; if (ios /= 0) error stop "err"` · `Ada: begin ... exception when Constraint_Error => ... end;` | Fortran kiểm tra mã trạng thái `iostat`/`stat`; Ada ném (`raise`) và bắt ngoại lệ trong khối `exception`. |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
- **Chương 1–2:** Hệ kiểu tham số hóa `kind`, cắt lát đa chiều `assumed-shape`, `pure`/`elemental`, `do concurrent` của Fortran cùng hệ kiểu `range`/`mod`/`fixed-point`, `discriminated record` và hợp đồng `Pre`/`Post` (SPARK) của Ada.
- **Chương 3:** Kiến trúc `submodule`, cặp file `.ads`/`.adb`, chiến lược xử lý lỗi chi tiết và toolchain (`fpm`, `ifx`, `flang`, `Alire`, `GNATprove`).
- **Chương 4–6:** Ánh xạ bộ nhớ (`dope vector`, SIMD `noalias`, Secondary Stack), lập trình song song Coarrays PGAS vs Ravenscar thời gian thực, FFI chuẩn C ABI và đánh giá vị thế hai ngôn ngữ năm 2026.
:::
