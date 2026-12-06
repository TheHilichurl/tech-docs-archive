# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

C và C++ không có máy ảo (VM), không có bộ thu gom rác (Tracing GC) và không chèn object header ẩn vào mọi đối tượng. Mỗi khai báo biến, struct hay lớp đa hình ánh xạ trực tiếp thành một dải byte cụ thể tuân theo **Chuẩn Giao diện Nhị phân (ABI — Application Binary Interface)** của nền tảng. Nắm vững tầng ánh xạ này quyết định ranh giới giữa mã hệ thống tối ưu cache và những lỗi hỏng bộ nhớ hoặc sụt hiệu năng bí ẩn.

## 1. Bố cục Stack vs Heap, Quản lý Bộ nhớ & Tối ưu hóa Bộ đệm Nhỏ (SSO/SBO)

Khi thực thi một chương trình C/C++ biên dịch AOT (Ahead-of-Time) sang mã máy native:
- **Stack Frame**: Biến cục bộ được cấp phát chỉ bằng một lệnh trừ con trỏ ngăn xếp (`sub rsp, N`), tốn đúng 1 chu kỳ CPU và giải phóng tức thì khi hàm trả về. Trên Linux/macOS x86-64 (**System V AMD64 ABI**), hàm lá (leaf function) được quyền dùng 128 byte **Red Zone** bên dưới `RSP` mà không cần di chuyển con trỏ stack; ngược lại trên Windows x64, caller bắt buộc cấp sẵn 32 byte **Shadow Space** và luôn duy trì `RSP` căn chỉnh bội số 16 byte trước lệnh `CALL`.
- **Heap Allocator**: Lời gọi `malloc`/`free` (C) hoặc `operator new`/`delete` (C++) đi vào bộ cấp phát không gian người dùng (`ptmalloc2` của glibc, `jemalloc`, `mimalloc`, `tcmalloc`), vốn chia nhỏ các trang nhớ nhận từ hệ điều hành (`mmap`/`VirtualAlloc`) thành các kích thước lớp (size classes) và danh sách tự do cục bộ theo luồng (thread-local caches) để tránh khóa mutex toàn cục.
- **Chi phí thực tế của Smart Pointers**:
  - `std::unique_ptr<T>` (với deleter mặc định không trạng thái) chiếm **đúng 8 byte** (bằng con trỏ thô `T*`), không có bất kỳ chi phí bộ nhớ hay thực thi nào thêm.
  - `std::shared_ptr<T>` chiếm **16 byte** (hai con trỏ: `T* ptr` trỏ đến đối tượng và `ControlBlock* cb` trỏ đến khối điều khiển chứa hai bộ đếm nguyên tử `strong_count` và `weak_count`). Nếu tạo bằng `std::shared_ptr<T>(new T)`, chương trình phải thực hiện **hai lần cấp phát heap rời rạc**; dùng `std::make_shared<T>(...)` gộp đối tượng `T` và Control Block vào chung một khối heap duy nhất, cải thiện tính cục bộ cache (nhưng lưu ý: vùng nhớ của `T` chỉ được trả về hệ điều hành khi cả `strong_count` lẫn `weak_count` đều bằng 0).
- **SSO & SBO**: `std::string` (24 byte trên `libc++` / 32 byte trên `libstdc++` và MSVC) sử dụng union nội bộ để chứa trực tiếp chuỗi ngắn (15–22 byte) ngay trên stack mà không chạm vào heap. Tương tự, `std::function` áp dụng **SBO (Small Buffer Optimization)** lưu các lambda nhỏ (thường $\le 16$–$32$ byte) nội tuyến, chỉ gọi `new` khi capture vượt ngưỡng.

## 2. Padding, Alignment, EBO & Thuộc tính `[[no_unique_address]]`

CPU hiện đại truy cập bộ nhớ theo từ máy (word) và dòng cache 64 byte; đọc một `uint64_t` tại địa chỉ không chia hết cho 8 có thể tách qua hai dòng cache (split-line load) hoặc gây ngoại lệ phần cứng trên một số kiến trúc RISC. Vì thế, trình biên dịch tự động chèn các byte đệm (**internal padding** giữa các trường và **tail padding** ở cuối struct) sao cho:
1. Độ lệch (offset) của mỗi trường phải chia hết cho `alignof(field)`.
2. Tổng kích thước `sizeof(S)` phải chia hết cho căn chỉnh lớn nhất của các trường (`alignof(S)`), nhằm đảm bảo mảng `S arr[N]` có mọi phần tử đều căn chỉnh đúng.

```cpp
// Minh họa tác động của thứ tự trường và [[no_unique_address]] lên sizeof()
#include <cstdint>
#include <cstddef>

struct BadLayout {
    uint8_t  tag;     // offset 0 (1B) + 7B padding!
    uint64_t id;      // offset 8 (8B)
    uint8_t  flags;   // offset 16 (1B) + 3B padding!
    uint32_t seq;     // offset 20 (4B)
};                    // sizeof = 24, alignof = 8 (lãng phí 10 byte đệm!)

struct GoodLayout {
    uint64_t id;      // offset 0 (8B)
    uint32_t seq;     // offset 8 (4B)
    uint8_t  tag;     // offset 12 (1B)
    uint8_t  flags;   // offset 13 (1B) + 2B tail padding
};                    // sizeof = 16, alignof = 8 (giảm 33% băng thông RAM/Cache)

struct EmptyAllocator {}; // sizeof(EmptyAllocator) == 1 (mọi đối tượng độc lập phải có địa chỉ riêng)

struct ContainerWithAttr {
    // Lưu ý ABI MSVC: MSVC bỏ qua [[no_unique_address]] chuẩn để giữ ABI cũ,
    // phải dùng [[msvc::no_unique_address]] trên Windows cl.exe!
#if defined(_MSC_VER)
    [[msvc::no_unique_address]] EmptyAllocator alloc;
#else
    [[no_unique_address]] EmptyAllocator alloc;
#endif
    uint64_t* data;   // Chia sẻ offset 0 nhờ tối ưu không địa chỉ duy nhất -> sizeof == 8
};
```

Để ngăn tình trạng chia sẻ sai dòng cache (**False Sharing**) giữa hai luồng ghi vào hai biến nguyên tử nằm cạnh nhau, C++17 cung cấp hằng số phần cứng `alignas(std::hardware_destructive_interference_size) std::atomic<uint64_t> counter;` (thường là 64 byte trên x86-64 và 128 byte trên Apple Silicon).

## 3. Vtable, Đa kế thừa & Đối chiếu Itanium C++ ABI vs MSVC C++ ABI

Khi một lớp C++ chứa ít nhất một hàm ảo (`virtual`), trình biên dịch tự động chèn một con trỏ ẩn **vptr** (thường tại offset 0 của đối tượng, kích thước 8 byte trên 64-bit) trỏ tới bảng hàm ảo **vtable** nằm trong vùng nhớ chỉ đọc (`.rodata` / `.data.rel.ro`). Lời gọi `base_ptr->draw()` biên dịch thành hai lần tải bộ nhớ gián tiếp: `mov rax, [rdi]` (nạp vptr) → `call [rax + slot_offset]` (nhảy qua con trỏ hàm).

Hai chuẩn ABI thống trị thế giới C++ — **Itanium C++ ABI** (dùng bởi GCC và Clang trên Linux, macOS, Android, FreeBSD, kể cả trên x86-64 và ARM64) và **MSVC C++ ABI** (dùng bởi `cl.exe` và `clang-cl` trên Windows) — triển khai bố cục vtable và đa kế thừa theo hai kiến trúc hoàn toàn không tương thích nhau:

- **Itanium C++ ABI**:
  - `vptr` trỏ thẳng tới **mục hàm ảo đầu tiên** trong vtable (offset `0`). Siêu dữ liệu nằm ở các **độ lệch âm**: `vptr[-1]` (offset `-8`) chứa con trỏ `std::type_info*` phục vụ RTTI; `vptr[-2]` (offset `-16`) chứa `offset-to-top` (khoảng cách từ subobject hiện tại ngược về địa chỉ đầu của đối tượng hoàn chỉnh, dùng cho `dynamic_cast<void*>`).
  - Trong đa kế thừa `class Derived : public BaseA, public BaseB`, đối tượng `Derived` chứa **hai vptr**: `vptr_A` tại offset 0 (trỏ vào primary vtable) và `vptr_B` tại phần `BaseB` (trỏ vào secondary vtable). Khi gọi phương thức ghi đè qua con trỏ `BaseB*`, mục trong secondary vtable trỏ tới một hàm cầu nối nhỏ gọi là **adjustor thunk** (chỉ 2 lệnh: `sub rdi, sizeof(BaseA)` rồi `jmp Derived::foo`) để chỉnh lại con trỏ `this` trước khi vào thân hàm.
  - Với kế thừa ảo (`virtual public`), Itanium lưu độ lệch lớp cơ sở ảo (`vbase offset`) ở vùng âm sâu hơn trong chính vtable (`vptr[-3]`, ...) và sinh thêm bảng **VTT (Virtual Table Table)** dùng trong quá trình chạy constructor/destructor. Ngoài ra, destructor ảo sinh tới 2–3 ký hiệu riêng biệt: `D2` (base object dtor), `D1` (complete object dtor), `D0` (deleting dtor gọi thêm `operator delete`).
- **MSVC C++ ABI**:
  - Tách biệt hoàn toàn bảng hàm ảo (**vftable**) và bảng độ lệch lớp cơ sở ảo (**vbtable**). Do đó một đối tượng dùng kế thừa ảo có thể mang cả `vfptr` lẫn `vbptr` (tốn thêm 8 byte mỗi đối tượng so với Itanium).
  - Tại `vftable[-1]` lưu con trỏ tới cấu trúc `RTTI CompleteObjectLocator` (chứa trực tiếp cả `offset` và mô tả phân cấp lớp) thay vì chia làm hai ô âm rời như Itanium.
  - Chỉ sinh một hàm **vector/scalar deleting destructor** nhận cờ ẩn để quyết định có gọi `operator delete` hay không, giúp thu gọn kích thước vtable.
  - Lược đồ mã hóa tên (**Name Mangling**) hoàn toàn khác: `void ns::foo(int)` trở thành `_ZN2ns3fooEi` trên Itanium, nhưng là `?foo@ns@@YAXH@Z` trên MSVC.

:::concept Sơ đồ Ánh xạ Bộ nhớ (Memory Layout): Struct Padding & Đa kế thừa Itanium ABI
```text
1. SO SÁNH STRUCT PADDING (64-bit, mỗi ô = 1 byte)
BadLayout (sizeof = 24B, lãng phí 10B đệm):
Offset: 0   1..7        8..15          16  17..19    20..23
       +---+-----------+--------------+---+---------+----------+
       |tag|  PADDING  |      id      |flg| PADDING |   seq    |
       +---+-----------+--------------+---+---------+----------+

GoodLayout (sizeof = 16B, chỉ 2B tail padding):
Offset: 0..7            8..11       12  13  14..15
       +---------------+-----------+---+---+-------+
       |      id       |    seq    |tag|flg|  PAD  |
       +---------------+-----------+---+---+-------+

2. ĐA KẾ THỪA TRÊN ITANIUM C++ ABI: class D : public A, public B
Đối tượng D trên Stack/Heap:                 Vtable của D trong .data.rel.ro:
+---------------------------+                +------------------------------+
| +0x00: vptr_primary (A/D) |------+         | -16: offset_to_top = 0       |
| +0x08: int A::a (+4B pad) |      |         | -08: &typeinfo(D)            |
+---------------------------+      +-------->| +00: &D::f_a   (slot 0)      |
| +0x10: vptr_secondary (B) |---+            | +08: &D::f_b   (slot 1)      |
+---------------------------+   |            +------------------------------+
| +0x18: int B::b           |   |            | -16: offset_to_top = -16     |
| +0x1C: int D::d           |   |            | -08: &typeinfo(D)            |
+---------------------------+   +----------->| +00: &thunk_for_D::f_b       |
                                             +------------------------------+
                                                    |
                                                    v
                                             thunk_for_D::f_b:
                                               sub rdi, 0x10   ; chỉnh this từ B* -> D*
                                               jmp D::f_b      ; nhảy thẳng vào D::f_b
```
Khi `B* pb = &d;` được gán, trình biên dịch tự động cộng `+0x10` vào địa chỉ của `d` (nếu `d != nullptr`). Khi gọi `pb->f_b()`, CPU đọc `vptr_secondary`, nhảy vào `thunk_for_D::f_b` để trừ lại `0x10` rồi thực thi `D::f_b` với con trỏ `this` đúng địa chỉ gốc của `D`.
:::

## 4. Strict Aliasing (TBAA), Vòng đời Đối tượng & Bẫy Trình tối ưu hóa (UB Traps)

Pipeline biên dịch của GCC (C/C++ → AST → GIMPLE → RTL → ASM) và Clang/LLVM (C/C++ → Clang AST → LLVM IR dạng SSA → MachineIR → ASM, kết hợp **ThinLTO**, **PGO** và **BOLT**) dựa mạnh vào giả định rằng chương trình hợp lệ **không bao giờ kích hoạt Hành vi Không xác định (Undefined Behavior — UB)**. Hai cơ chế dễ tạo ra lỗi biên dịch "biến mất mã" nhất là **Strict Aliasing** và **Signed Integer Overflow**:

- **Strict Aliasing & TBAA (Type-Based Alias Analysis)**: Chuẩn C/C++ quy định hai con trỏ trỏ tới hai kiểu không tương thích (ví dụ `float*` và `uint32_t*`) **được giả định không bao giờ trỏ vào cùng một địa chỉ nhớ** (trừ ngoại lệ `char*`, `unsigned char*`, `std::byte*`). Nhờ TBAA, bộ tối ưu hóa có thể giữ giá trị `float` trong thanh ghi XMM thay vì đọc lại từ RAM sau khi ghi qua `uint32_t*`. Việc ép kiểu con trỏ kiểu cũ `*(uint32_t*)&my_float` vi phạm strict aliasing và thường bị GCC/Clang `-O2/-O3` tối ưu hóa sai lệch nghiêm trọng.
- **Cách diễn giải bit đúng chuẩn (Type Punning an toàn)**: Trong C dùng `memcpy` (GCC/Clang tự động hạ thành 1 lệnh `movd` không hề gọi hàm thư viện); trong C++20/23 dùng **`std::bit_cast<uint32_t>(my_float)`** (hỗ trợ cả `constexpr`). Khi giải tuần tự hóa (deserialize) một `struct` trực tiếp từ bộ đệm mạng thô mà không sao chép, **C++23** cung cấp **`std::start_lifetime_as<T>(raw_ptr)`** để khởi tạo hợp pháp vòng đời đối tượng cho các kiểu implicit-lifetime mà không vi phạm Object Lifetime Model.
- **Pointer Provenance & UB Elimination**: Trình biên dịch theo dõi nguồn gốc cấp phát (provenance) của con trỏ chứ không chỉ giá trị số nguyên của địa chỉ; suy luận một con trỏ từ mảng `a` nhảy sang mảng `b` nằm kề nhau là UB kể cả khi địa chỉ khớp về mặt số học. Tương tự, vì tràn số nguyên có dấu (`int`) là UB, điều kiện `if (x + 1 < x)` bị trình tối ưu hóa xóa sổ thành hằng `false`; và kiểm tra `if (ptr == nullptr)` đặt *sau* khi đã dereference `*ptr` cũng bị xóa bỏ vì trình biên dịch suy luận `ptr` chắc chắn khác null nếu chương trình đã chạy tới dòng đó.

```cpp
// Cách type punning an toàn tuyệt đối (0 lệnh gọi hàm) & khử bẫy UB
#include <bit>
#include <cstdint>
#include <cstring>

// AN TOÀN (C++20/23): biên dịch thành đúng 1 lệnh `vmovd eax, xmm0` trên x86-64
constexpr uint32_t float_to_bits_safe(float f) noexcept {
    return std::bit_cast<uint32_t>(f);
}

// BẪY UB KINH ĐIỂN: Vi phạm Strict Aliasing -> TBAA có thể đọc giá trị cũ trong thanh ghi!
// uint32_t bad_pun(float f) { return *reinterpret_cast<uint32_t*>(&f); }

// Kiểm tra tràn số có dấu AN TOÀN (tránh `x + y < x` bị optimizer xóa)
constexpr bool will_add_overflow(int32_t a, int32_t b) noexcept {
    return (b > 0 && a > INT32_MAX - b) || (b < 0 && a < INT32_MIN - b);
}
```
