# Chương 5: Dịch ngược C++ — Lớp, Đa kế thừa, VFTable, RTTI, Ngoại lệ & STL

Trong *Reverse Engineering for Beginners (RE4B)*, Dennis Yurichev nhấn mạnh một sự thật giải tỏa tâm lý cho người mới bước vào dịch ngược mã máy C++: **CPU và hệ điều hành hoàn toàn không có khái niệm về Lập trình Hướng đối tượng (OOP)**. Bộ xử lý không biết thế nào là `class`, kế thừa, đóng gói hay mẫu (template). Toàn bộ hệ sinh thái cú pháp phức tạp của C++ đều bị trình biên dịch hạ tầng (lowering) xuống những khối cấu trúc C thuần túy (`struct`), các con trỏ hàm, các bảng tra cứu chỉ đọc nằm trong phân đoạn `.rdata`/`.rodata`, và một con trỏ ẩn mang tên `this` được truyền ngầm vào mọi phương thức thành viên. Tuy vậy, chính sự trừu tượng hóa nhiều tầng — từ đa kế thừa, bảng hàm ảo (`vftable`/`vtable`), thông tin kiểu thời chạy (`RTTI`), cơ chế giải phóng ngăn xếp ngoại lệ không chi phí (zero-cost exception unwinding), đến các lớp mẫu STL bị nội tuyến hóa (inlined) dày đặc — lại biến nhị phân C++ trở thành thử thách lớn nhất đối với kỹ sư dịch ngược. Chương này giải phẫu trọn vẹn toàn bộ chuẩn nhị phân **MSVC C++ ABI** và **Itanium C++ ABI** (dùng bởi GCC/Clang trên Linux, macOS, BSD và Android) để bạn có thể đọc mã máy C++ tự tin như mã C.

---

## 5.1. Bố cục Đối tượng C++ trong RAM, Con trỏ `this` & Name Mangling

### Đối tượng C++ ở tầng máy chỉ là một `struct`

Hãy bắt đầu từ ví dụ kinh điển trong RE4B: một lớp `c` chứa hai trường dữ liệu kiểu `int` (4 byte mỗi trường), hai hàm khởi tạo (constructor) và một phương thức `dump()`:

```cpp
#include <cstdio>

class c {
private:
    int v1;
    int v2;
public:
    c() : v1(667), v2(999) {}
    c(int a, int b) : v1(a), v2(b) {}
    void dump() const {
        printf("%d; %d\n", v1, v2);
    }
};

int main() {
    c c1;
    c c2(5, 6);
    c1.dump();
    c2.dump();
    return 0;
}
```

Khi biên dịch sang mã máy, mỗi thực thể (`c1`, `c2`) chỉ chiếm đúng $4 + 4 = 8$ byte trên ngăn xếp (stack) hoặc vùng nhớ động (heap). **Các từ khóa phạm vi truy cập (`private`, `protected`, `public`) biến mất hoàn toàn sau pha kiểm tra ngữ nghĩa của trình biên dịch** — chúng không tạo ra bất kỳ mã bảo vệ thời chạy (runtime guard) hay byte siêu dữ liệu nào trong nhị phân. Tương tự, các phương thức thành viên không hề nằm bên trong đối tượng; mã máy của `c::dump()` chỉ tồn tại một bản duy nhất trong phân đoạn `.text`. Điều duy nhất liên kết mã của phương thức với dữ liệu của từng thực thể là **con trỏ ẩn `this`**.

Quy ước truyền con trỏ `this` khác nhau tùy kiến trúc và chuẩn ABI:

| Nền tảng / ABI | Thanh ghi hoặc vị trí truyền `this` | Tham số tường minh đầu tiên | Dọn ngăn xếp (Stack cleanup) |
| :--- | :--- | :--- | :--- |
| **MSVC x86 (`__thiscall`)** | `ECX` | `[ESP+4]` (trên stack) | Callee dọn (`RET N`) trừ hàm variadic |
| **GCC/Clang x86 (`cdecl`)** | Tham số ngầm đầu tiên `[ESP+4]` | `[ESP+8]` | Caller dọn (`ADD ESP, N`) |
| **MSVC x86-64 (Windows x64)** | `RCX` (tham số 1) | `RDX` (tham số 2) | Caller dọn + 32-byte Shadow Space |
| **GCC/Clang x86-64 (System V AMD64)** | `RDI` (tham số 1) | `RSI` (tham số 2) | Caller dọn |
| **ARM64 (AAPCS64 / Windows ARM64)** | `X0` (tham số 1) | `X1` (tham số 2) | Caller dọn |

Quan sát mã hợp ngữ x86-64 tối ưu do **MSVC** và **GCC** sinh ra cho constructor `c::c(int, int)` và phương thức `c::dump()`:

```nasm
; --- MSVC x64 (/O2): ??0c@@QEAA@HH@Z (c::c(int, int)) ---
; RCX = this, EDX = a, R8D = b
??0c@@QEAA@HH@Z proc near
    mov     dword ptr [rcx], edx        ; this->v1 = a
    mov     dword ptr [rcx+4], r8d      ; this->v2 = b
    mov     rax, rcx                    ; MSVC constructor ngầm trả về `this` trong RAX!
    ret
??0c@@QEAA@HH@Z endp

; --- MSVC x64 (/O2): ?dump@c@@QEBAXXZ (c::dump() const) ---
; RCX = this
?dump@c@@QEBAXXZ proc near
    mov     r8d, dword ptr [rcx+4]      ; tham số 3 của printf: this->v2
    mov     edx, dword ptr [rcx]        ; tham số 2 của printf: this->v1
    lea     rcx, aDD                    ; tham số 1: "%d; %d\n"
    jmp     printf                      ; Tối ưu Tail Call (JMP thay cho CALL + RET)
?dump@c@@QEBAXXZ endp
```

```nasm
; --- GCC x64 (-O2, System V AMD64): _ZN1cC1Eii (c::c(int, int)) ---
; RDI = this, ESI = a, EDX = b
_ZN1cC1Eii:
    mov     dword ptr [rdi], esi        ; this->v1 = a
    mov     dword ptr [rdi+4], edx      ; this->v2 = b
    ret                                 ; Itanium ABI trên x86-64 không bắt buộc trả về `this`
                                        ; (nhưng ARM EABI có trả về `this` trong R0/X0)

; --- GCC x64 (-O2): _ZNK1c4dumpEv (c::dump() const) ---
_ZNK1c4dumpEv:
    mov     edx, dword ptr [rdi+4]      ; tham số 3 (RDX): this->v2
    mov     esi, dword ptr [rdi]        ; tham số 2 (RSI): this->v1
    lea     rdi, [rip + .LC0]           ; tham số 1 (RDI): "%d; %d\n"
    xor     eax, eax                    ; Số thanh ghi XMM truyền cho hàm variadic = 0
    jmp     printf@PLT                  ; Tail Call sang PLT
```

Một chi tiết cực kỳ đắt giá khi phân tích hàm khởi tạo trên MSVC: mặc dù chuẩn C++ quy định constructor không có kiểu trả về, ở tầng mã máy MSVC luôn thực hiện `mov rax, rcx` (hoặc `mov eax, ecx` trên x86) trước `ret` để trả về chính con trỏ `this`. Khi thấy một hàm nhận con trỏ cấu trúc qua `RCX`/`ECX`, ghi các hằng số khởi tạo hoặc con trỏ bảng `.rdata` vào `[RCX+0]`, `[RCX+4]` rồi kết thúc bằng `mov rax, rcx; ret`, xác suất trên 95% đó là một **C++ constructor**.

### Name Mangling (Trang trí Tên) — Mỏ vàng Ngữ nghĩa

Vì trình liên kết (linker) và trình nạp thư viện động (`.dll`/`.so`) chỉ phân giải ký hiệu theo chuỗi ASCII phẳng mà không hỗ trợ nạp chồng hàm (function overloading), trình biên dịch phải mã hóa không gian tên (namespace), tên lớp, tên hàm, tính chất `const`, kiểu tham số và quy ước gọi hàm vào một chuỗi định danh duy nhất gọi là **Name Mangling** (hay *Decoration* theo thuật ngữ Microsoft).

Hai hệ thống mangling thống trị thế giới C++:

1. **Itanium C++ ABI Mangling (GCC, Clang, ICC)**: Luôn bắt đầu bằng tiền tố `_Z`.
   - `_ZN1c4dumpEv`: `N`...`E` biểu thị tên lồng nhau (nested name), `1c` là tên lớp dài 1 ký tự (`c`), `4dump` là phương thức dài 4 ký tự, `v` là danh sách tham số `void`.
   - `_ZNK1c4dumpEv`: chữ `K` sau `N` biểu thị phương thức `const`.
   - Biến thể Constructor/Destructor đặc thù của Itanium ABI:
     - `C1`: **Complete Object Constructor** (khởi tạo đối tượng hoàn chỉnh, thiết lập đầy đủ vptr và virtual base).
     - `C2`: **Base Object Constructor** (khởi tạo phần lớp cơ sở bên trong một lớp con, không khởi tạo virtual base).
     - `D1`: **Complete Object Destructor** (hủy đối tượng trên stack hoặc thành viên nhúng, không gọi `operator delete`).
     - `D2`: **Base Object Destructor** (hủy phần lớp cơ sở).
     - `D0`: **Deleting Destructor** (gọi `D1` rồi gọi luôn `operator delete(this)` để giải phóng heap — đây là mục thường nằm trong vtable khi có `virtual ~Base()`).
   - Công cụ giải mã dòng lệnh: `c++filt _ZNK1c4dumpEv` → `c::dump() const`.

2. **MSVC C++ Mangling**: Luôn bắt đầu bằng dấu chấm hỏi `?`.
   - `??0c@@QEAA@HH@Z`: `??0` là constructor (`??1` là destructor, `??_G` là *scalar deleting destructor*, `??_E` là *vector deleting destructor*, `??_7` là *vftable*), `c@@` là tên lớp `c`, `QEAA` mã hóa `public` (`Q`), 64-bit (`E`), `__cdecl` (`A`), không `const` (`A`), `HH` là hai tham số `int, int`, `@Z` kết thúc.
   - Công cụ giải mã: `undname.exe` trong Visual Studio hoặc `llvm-undname`.

### Kế thừa Đơn & Quy tắc Neo Trường dữ liệu (Field Pinning)

Khi lớp `Box` và lớp `Sphere` cùng kế thừa từ lớp cơ sở `Object` (chứa trường `int color`), trình biên dịch luôn xếp toàn bộ trường dữ liệu của lớp cơ sở ở phần đầu đối tượng, rồi mới nối tiếp các trường riêng của lớp dẫn xuất phía sau:

```text
Object (4 byte)       Box : Object (16 byte)      Sphere : Object (8 byte)
+0x00: int color      +0x00: int color            +0x00: int color
                      +0x04: int width            +0x04: int radius
                      +0x08: int height
                      +0x0C: int depth
```

Cơ chế **neo trường (field pinning)** này giải thích tại sao một phương thức của lớp cơ sở như `Object::print_color()` hoàn toàn không cần biết đối tượng thực sự là `Object`, `Box` hay `Sphere`: trường `color` luôn nằm cố định tại `[this + 0x0]`. Đáng chú ý là ngoại lệ **Tối ưu hóa Lớp cơ sở Rỗng (EBO — Empty Base Optimization)**: theo chuẩn C++, một đối tượng rỗng độc lập (`struct Empty {};`) phải có `sizeof(Empty) == 1` để hai đối tượng liên tiếp có địa chỉ phân biệt, nhưng khi một lớp con kế thừa từ `Empty` (rất phổ biến với `std::allocator` hay functor so sánh trong STL), trình biên dịch được phép ép phần lớp cơ sở rỗng chiếm **0 byte** — nghĩa là trường đầu tiên của lớp dẫn xuất nằm ngay tại offset `+0x0`. Từ C++20, thuộc tính `[[no_unique_address]]` mở rộng tối ưu 0-byte này cho cả biến thành viên không phải lớp cơ sở.

---

## 5.2. Đa hình, VTable (`vftable`) & Đa kế thừa (Multiple / Virtual Inheritance)

### Giải phẫu Bảng hàm ảo trong Đơn kế thừa

Ngay khi một lớp khai báo ít nhất một phương thức `virtual` (hoặc kế thừa từ lớp có phương thức `virtual`), trình biên dịch chèn một con trỏ ẩn gọi là **`vptr`** (Virtual Pointer, kích thước 4 byte trên 32-bit hoặc 8 byte trên 64-bit) vào **offset `+0x0`** của đối tượng. `vptr` trỏ tới một mảng hằng chỉ đọc các con trỏ hàm gọi là **`vtable`** (Itanium ABI) hay **`vftable`** (MSVC) nằm trong phân đoạn `.rodata` / `.rdata`.

Xét ví dụ đa hình kinh điển:

```cpp
class Object {
public:
    int color;
    virtual ~Object() = default;
    virtual void dump() const = 0;
    virtual double area() const { return 0.0; }
};

class Box : public Object {
public:
    int width, height, depth;
    void dump() const override;
    double area() const override;
};

void render(Object* obj) {
    obj->dump();   // Lời gọi đa hình (dynamic dispatch)
}
```

Bố cục đối tượng `Box` trên x86-64 (có padding 4 byte sau `color` nếu cần căn chỉnh, ở đây `vptr` là 8 byte nên `color` ở `+0x08`, `width` ở `+0x0C`, `height` ở `+0x10`, `depth` ở `+0x14`, tổng 24 byte):

```text
Đối tượng Box trên Heap / Stack:          Bảng vftable trong .rdata (MSVC x64):
+0x00: vptr  ──────────────────────────►  [-0x08]: &Box::RTTI Complete Object Locator
+0x08: int color                          [+0x00]: &Box::`scalar deleting destructor'
+0x0C: int width                          [+0x08]: &Box::dump
+0x10: int height                         [+0x10]: &Box::area
+0x14: int depth
```

Ở mức hợp ngữ, lệnh gọi đa hình `obj->dump()` trong `render(Object* obj)` luôn mang dấu hiệu **giải tham chiếu hai tầng (double dereference)** cực kỳ dễ nhận diện trong IDA Pro hoặc Ghidra:

```nasm
; MSVC x64: render(Object* obj) -> obj->dump()
; RCX = obj (con trỏ `this`)
render proc near
    mov     rax, [rcx]          ; Tầng 1: nạp vptr từ offset +0x0 của đối tượng
    jmp     qword ptr [rax+8]   ; Tầng 2: gọi hàm tại slot thứ 2 (offset +0x08 = dump)
                                ; (hoặc `call qword ptr [rax+8]` nếu không tail-call)
render endp
```

Cần lưu ý sự khác biệt tinh tế về thứ tự và số lượng mục trong `vtable` giữa **Itanium ABI** và **MSVC ABI**:
- Trong **Itanium ABI (GCC/Clang)**: Con trỏ `vptr` **không trỏ vào đầu khối vtable**, mà trỏ vào *address point* (vị trí của hàm ảo đầu tiên). Ngay phía trước nó tại `vptr - 8` là con trỏ tới đối tượng `type_info` (RTTI), và tại `vptr - 16` là `offset-to-top` (giá trị `0` với vtable chính). Ngoài ra, nếu lớp có `virtual ~Base()`, Itanium ABI đặt **HAI** mục destructor liên tiếp trong vtable: slot 0 là `D1` (complete destructor) và slot 1 là `D0` (deleting destructor). Do đó `dump()` sẽ nằm ở `vptr + 0x10` (slot 2) thay vì `+0x08`!
- Trong **MSVC ABI**: Chỉ có **MỘT** mục destructor ảo trong vftable là `scalar deleting destructor(unsigned int flags)`. Nếu `flags & 1` bằng 1, hàm gọi `operator delete(this)` sau khi hủy; nếu `flags & 2` bằng 1, đó là `vector deleting destructor` hủy cả mảng đối tượng (`delete[]`). Mục siêu dữ liệu RTTI (`CompleteObjectLocator*`) nằm tại `vptr - 8` (trên x64) hoặc `vptr - 4` (trên x86).

Một dấu vết cực kỳ quan trọng khác khi dịch ngược hàm khởi tạo và hàm hủy: **chuỗi ghi đè `vptr` theo thứ tự phân cấp**. Khi khởi tạo `Box` kế thừa từ `Object`:
1. Constructor của `Box` gọi constructor của `Object`, lệnh đầu tiên của `Object::Object()` ghi `this->vptr = &Object::vftable`.
2. Sau khi `Object::Object()` trả về, `Box::Box()` **ghi đè** `this->vptr = &Box::vftable`, rồi mới khởi tạo `width`, `height`, `depth`.
3. Khi hủy (`~Box()`), thứ tự đảo ngược: `~Box()` ghi lại `vptr = &Box::vftable` (để bảo đảm lời gọi hàm ảo trong destructor không gọi vào lớp con đã bị hủy), dọn dẹp tài nguyên của `Box`, rồi gọi `~Object()` — nơi `vptr` bị ghi đè lại thành `&Object::vftable`.

Kỹ thuật dịch ngược kinh điển: khi gặp một chuỗi các lệnh `mov qword ptr [rcx], offset vtable_A` sau đó là `mov qword ptr [rcx], offset vtable_B` trong cùng một hàm (hoặc qua chuỗi `call` lồng nhau), bạn có thể **khẳng định ngay `B` kế thừa từ `A`** (nếu là constructor) hoặc **`A` kế thừa từ `B`** (nếu là destructor)!

### Đa kế thừa (Multiple Inheritance) & Non-Virtual Thunk

Khi lớp `SolidBox` kế thừa đồng thời từ hai lớp có hàm ảo là `Box` và `SolidObject`:

```cpp
class Box {
public:
    int width, height, depth;
    virtual int get_volume() const { return width * height * depth; }
};

class SolidObject {
public:
    int density;
    virtual int get_density() const { return density; }
    virtual int get_weight() const = 0;
};

class SolidBox : public Box, public SolidObject {
public:
    int extra_id;
    int get_weight() const override {
        return get_volume() * get_density();
    }
};
```

Để một con trỏ `SolidBox*` có thể ép kiểu tĩnh (upcast) thành cả `Box*` lẫn `SolidObject*`, trình biên dịch hợp nhất hai đối tượng con (subobjects) nối tiếp nhau trong bộ nhớ. Kết quả là `SolidBox` chứa tới **hai con trỏ `vptr`**:

```text
Đối tượng SolidBox trên x86-64 (40 byte):
+0x00: vptr_primary      ──► SolidBox vtable chính (dành cho góc nhìn SolidBox* và Box*)
+0x08: int width
+0x0C: int height
+0x10: int depth
+0x14: [padding 4 byte]
+0x18: vptr_secondary    ──► SolidBox vtable phụ (dành cho góc nhìn SolidObject*)
+0x20: int density
+0x24: int extra_id
```

Khi ép kiểu `SolidObject* p = static_cast<SolidObject*>(sb);`, trình biên dịch **cộng thêm độ lệch `0x18`** vào con trỏ (kèm kiểm tra `if (sb != nullptr)` để giữ `nullptr` vẫn là `nullptr`!). Bây giờ điều gì xảy ra khi mã gọi `p->get_weight()` thông qua con trỏ `SolidObject* p`?

Con trỏ `this` đang nằm trong `RDI` (Linux) hoặc `RCX` (Windows) trỏ tới **`SolidBox + 0x18`** (chỗ bắt đầu của subobject `SolidObject`). Thế nhưng hàm thực sự `SolidBox::get_weight()` lại được biên dịch với giả định `this` trỏ tới **đầu của `SolidBox` (`+0x00`)** để nó có thể đọc `width` ở `+0x08` và gọi `get_volume()`. Nếu vtable phụ trỏ thẳng vào `SolidBox::get_weight()`, hàm sẽ đọc sai lệch toàn bộ trường dữ liệu 24 byte và làm hỏng bộ nhớ!

Giải pháp của mọi trình biên dịch C++ là đặt địa chỉ của một hàm cầu nối siêu nhỏ mang tên **Non-Virtual Thunk** vào trong vtable phụ của `SolidBox`:

```nasm
; --- Itanium ABI (GCC/Clang x64): _ZThn24_NK8SolidBox10get_weightEv ---
; Tiền tố _ZThn24_ nghĩa là: Non-virtual thunk, điều chỉnh `this` lùi -24 (0x18) byte
_ZThn24_NK8SolidBox10get_weightEv:
    sub     rdi, 24                         ; Điều chỉnh `this` từ SolidObject* về SolidBox*
    jmp     _ZNK8SolidBox10get_weightEv     ; Nhảy thẳng vào hàm chính (không tạo stack frame)

; --- MSVC x64: [thunk]: SolidBox::get_weight`adjustor{24}' ---
?get_weight@SolidBox@@WBI@EBAHXZ:
    sub     rcx, 18h                        ; 0x18 = 24 byte
    jmp     ?get_weight@SolidBox@@UEBAHXZ
```

:::concept Kiến trúc VTable Hai Chiều & Non-Virtual Thunk trong Đa kế thừa
Trong đa kế thừa C++, vtable của lớp dẫn xuất bị phân tách thành **vtable chính (primary vtable)** dùng chung với lớp cơ sở đa hình đầu tiên và các **vtable phụ (secondary vtables)** cho từng lớp cơ sở đa hình tiếp theo. Hai dấu hiệu không thể nhầm lẫn của đa kế thừa khi dịch ngược nhị phân bị strip ký hiệu là:
1. **Nhiều lệnh ghi `vptr` ở các offset khác nhau trong cùng một constructor**: Ví dụ `mov [rcx+0x0], offset vtbl_1` và `mov [rcx+0x18], offset vtbl_2`.
2. **Các hàm 2 dòng dạng `sub rcx, K; jmp func` (hoặc `add rdi, -K; jmp func`) xuất hiện trong bảng con trỏ `.rdata`**: Đó chính là **non-virtual thunk**. Độ lệch âm `-K` cho bạn biết **chính xác offset của lớp cơ sở thứ hai** nằm bên trong đối tượng lớp con, còn giá trị `offset-to-top` (tại `vptr_secondary - 16` trên Itanium ABI) cũng sẽ mang đúng giá trị âm `-K` (ví dụ `-24` = `0xFFFFFFFFFFFFFFE8`) để toán tử `dynamic_cast<void*>(p)` tìm ngược về địa chỉ đầu của đối tượng hoàn chỉnh (most-derived object).
:::

### Kế thừa Kim cương (Virtual Inheritance): `vbtable` vs `vbase_offset` & VTT

Khi hai lớp `B` và `C` cùng kế thừa `virtual public A`, rồi `D` kế thừa từ cả `B` và `C` (mô hình kim cương — Diamond Inheritance), chỉ duy nhất **một bản sao** của `A` tồn tại trong `D`. Vì vị trí tương đối của `A` so với `B` và `C` thay đổi tùy theo việc đối tượng đang là `B` độc lập hay là một phần trong `D`, trình biên dịch không thể dùng độ lệch tĩnh (constant offset) nữa mà phải tra cứu độ lệch động tại thời điểm chạy:

- **Trên MSVC**: Chèn thêm một con trỏ bảng riêng gọi là **`vbptr`** (Virtual Base Table Pointer) trỏ tới **`vbtable`** — mảng các số nguyên 32-bit lưu độ lệch từ vị trí của `vbptr` tới từng lớp cơ sở ảo. Để truy cập trường `A::x` từ phương thức của `B`, mã máy đọc `eax = *(this->vbptr + 4)` rồi truy cập `[this + vbptr_offset + eax + offsetof(A, x)]`.
- **Trên Itanium ABI (GCC/Clang)**: Không dùng `vbptr` riêng mà nhét các **`vbase_offset`** vào phần âm của `vtable` (trước `offset-to-top`, tại `vptr - 24`, `vptr - 32`...). Trong quá trình khởi tạo `D`, vì `vtable` của `B` khi đứng trong `D` cần các `vbase_offset` khác với khi `B` đứng độc lập, trình biên dịch tạo ra **VTT (Virtual Table Table)** và truyền thêm con trỏ VTT làm tham số ẩn thứ hai cho các base constructor (`C2`). Khi thấy constructor nhận một mảng các địa chỉ vtable phụ làm tham số thứ hai (`RSI`/`RDX`), bạn đang đối diện trực tiếp với kế thừa ảo chuẩn Itanium.

---

## 5.3. Giải phẫu RTTI (`type_info`) & Kỹ thuật Tái dựng Cây Lớp

**RTTI (Run-Time Type Information)** là siêu dữ liệu do trình biên dịch phát sinh (mặc định bật, trừ khi biên dịch với `-fno-rtti` trên GCC/Clang hoặc `/GR-` trên MSVC) nhằm phục vụ hai toán tử thời chạy: `dynamic_cast` và `typeid`. Với người dịch ngược, RTTI là "bản đồ kho báu" quý giá nhất trong các tệp nhị phân bị xóa sạch ký hiệu (stripped binaries) vì nó **lưu nguyên tên lớp mangled dưới dạng chuỗi ASCII rõ ràng** cùng toàn bộ quan hệ kế thừa!

### Cấu trúc RTTI của MSVC (x86 vs x64)

Trên MSVC, tại vị trí `vftable[-1]` (ngay trước con trỏ hàm ảo đầu tiên) là con trỏ tới cấu trúc `RTTICompleteObjectLocator`. Một bẫy kỹ thuật cực quan trọng mà nhiều tài liệu cũ bỏ sót: trên **x86 (32-bit)** các trường trong cấu trúc RTTI là **con trỏ tuyệt đối (VA)**, nhưng trên **x86-64 (64-bit, `signature == 1`)** Microsoft chuyển toàn bộ chúng sang **địa chỉ tương đối RVA 32-bit** (tính từ `ImageBase` của module PE) để tiết kiệm bộ nhớ và giảm số lượng mục relocation!

```c
// Cấu trúc RTTI của MSVC x64 (signature == 1: mọi địa chỉ là RVA 32-bit từ ImageBase)
struct RTTICompleteObjectLocator {
    uint32_t signature;          // 0 trên x86, 1 trên x64
    uint32_t offset;             // Offset của vtable này trong lớp hoàn chỉnh (0 nếu primary)
    uint32_t cdOffset;           // Constructor displacement offset
    int32_t  pTypeDescriptor;    // RVA -> RTTITypeDescriptor của lớp này
    int32_t  pClassDescriptor;   // RVA -> RTTIClassHierarchyDescriptor
    int32_t  pSelf;              // RVA -> chính cấu trúc RTTICompleteObjectLocator này (để tính ImageBase!)
};

struct RTTITypeDescriptor {
    void*    pVFTable;           // Trỏ tới type_info::`vftable'
    void*    spare;              // Thường bằng 0 (cache tên chưa mangled)
    char     name[];             // Chuỗi mangled bắt đầu bằng ".?AVBox@@" (class) hoặc ".?AUStruct@@"
};

struct RTTIClassHierarchyDescriptor {
    uint32_t signature;          // Luôn bằng 0
    uint32_t attributes;         // Bit 0: đa kế thừa (MI), Bit 1: kế thừa ảo (VI), Bit 2: mơ hồ
    uint32_t numBaseClasses;     // Tổng số lớp trong cây (bao gồm chính nó)
    int32_t  pBaseClassArray;    // RVA -> mảng các RVA trỏ tới RTTIBaseClassDescriptor
};

struct RTTIBaseClassDescriptor {
    int32_t  pTypeDescriptor;    // RVA -> RTTITypeDescriptor của lớp cơ sở
    uint32_t numContainedBases;  // Số lớp cơ sở nằm trong cây con của lớp này (duyệt tiền tự DFS)
    struct {
        int32_t mdisp;           // Độ lệch thành viên (member displacement)
        int32_t pdisp;           // Độ lệch vbtable (-1 nếu không kế thừa ảo)
        int32_t vdisp;           // Độ lệch trong vbtable
    } where;
    uint32_t attributes;
    int32_t  pClassDescriptor;   // RVA -> RTTIClassHierarchyDescriptor của lớp cơ sở
};
```

Lưu ý trường `pSelf` tinh tế trong bản x64: khi hàm runtime `__RTDynamicCast` nhận địa chỉ ảo thực tế của `CompleteObjectLocator`, nó chỉ cần lấy `ImageBase = (uintptr_t)pLocator - pLocator->pSelf` là giải mã được tức thì toàn bộ các RVA còn lại mà không cần truy vấn PE header!

### Cấu trúc RTTI của Itanium C++ ABI (GCC / Clang)

Itanium ABI tổ chức RTTI thành chính các đối tượng C++ kế thừa từ `std::type_info`, nằm ở địa chỉ `vptr[-1]`:

```c
// 1. Lớp không có lớp cơ sở: __cxxabiv1::__class_type_info
struct __class_type_info {
    void*       vptr;            // Trỏ tới vtable của __class_type_info
    const char* __type_name;     // Chuỗi mangled, ví dụ "6Object" hoặc "N3App3BoxE"
};

// 2. Đơn kế thừa công khai không ảo: __cxxabiv1::__si_class_type_info
struct __si_class_type_info : __class_type_info {
    const __class_type_info* __base_type;  // Con trỏ thẳng tới type_info của lớp cha!
};

// 3. Đa kế thừa hoặc kế thừa ảo/private: __cxxabiv1::__vmi_class_type_info
struct __vmi_class_type_info : __class_type_info {
    unsigned int __flags;                  // 0x1 = non-diamond repeat, 0x2 = diamond shaped
    unsigned int __base_count;             // Số lượng lớp cơ sở trực tiếp
    struct __base_class_type_info {
        const __class_type_info* __base_type;
        long __offset_flags;               // Bit 0: virtual, Bit 1: public, Bit 8..63: offset (>> 8)
    } __base_info[];
};
```

### Quy trình Thực chiến Phục hồi Kiến trúc Lớp từ RTTI

Khi mở một nhị phân C++ lớn không có PDB/DWARF trong IDA Pro hoặc Ghidra:
1. Tìm kiếm chuỗi `.?AV` / `.?AU` (PE/MSVC) hoặc tìm các ký hiệu nhập `__ZTVN10__cxxabiv120__si_class_type_infoE` / `__ZTVN10__cxxabiv121__vmi_class_type_infoE` (ELF/Mach-O).
2. Lần theo tham chiếu chéo (XREF) từ từng `TypeDescriptor` / `type_info` ngược về `CompleteObjectLocator` và bảng `vtable`.
3. Lần theo XREF từ địa chỉ đầu `vtable` vào phân đoạn `.text`: mọi hàm ghi địa chỉ `vtable` vào `[reg + offset]` chính là **constructor** hoặc **destructor** của lớp đó. Nhìn vào kích thước tham số truyền cho `operator new(size)` ngay trước lời gọi constructor sẽ tiết lộ **chính xác `sizeof(Class)`**.
4. Sử dụng các plugin tự động hóa kinh điển như **ClassInformer** / **HexRaysPyTools** (IDA) hoặc **RecoverClassesFromRTTI** (Ghidra) để dựng lại toàn bộ cây kế thừa và tạo cấu trúc vtable chỉ trong vài giây.

---

## 5.4. Cơ chế Xử lý Ngoại lệ C++ (Zero-Cost Table-Based Unwinding)

Xử lý ngoại lệ (`try` / `catch` / `throw`) trong C++ đòi hỏi hai nhiệm vụ phức tạp: (1) tìm khối `catch` khớp kiểu đối tượng được ném ra dọc theo chuỗi lời gọi hàm, và (2) gọi đúng thứ tự toàn bộ hàm hủy (destructor) của các đối tượng cục bộ đã khởi tạo trên từng khung ngăn xếp (stack frame) bị thoát ra — gọi là **stack unwinding**.

### Bước ngoặt từ Frame-Based (x86) sang Zero-Cost Table-Based (x64 / ARM64)

Trên Windows x86 32-bit cổ điển (như RE4B minh họa ở phần SEH), mỗi hàm có khối `try` hoặc đối tượng cần hủy đều phải chèn mã ở phần đầu (prolog) để cấp phát một nút `_EXCEPTION_REGISTRATION_RECORD` trên stack và móc nó vào danh sách liên kết tại thanh ghi phân đoạn `FS:[0]`, rồi cập nhật biến trạng thái `tryLevel` liên tục trong suốt thân hàm. Cách làm **frame-based** này tốn chu kỳ CPU và phình kích thước mã **ngay cả khi không bao giờ có ngoại lệ xảy ra**.

Kiến trúc 64-bit hiện đại (cả Itanium ABI trên Linux/macOS lẫn Windows x64) chuyển hoàn toàn sang mô hình **Zero-Cost Table-Based Exception Handling**: trên đường thực thi bình thường (*happy path*), chương trình tốn **0 lệnh** để đăng ký trình xử lý ngoại lệ. Mọi thông tin giải phóng ngăn xếp được trình biên dịch đóng gói sẵn thành các bảng tĩnh nén chặt nằm ngoài đường dẫn mã nóng.

### Itanium C++ ABI: DWARF `.eh_frame` & `.gcc_except_table` (LSDA)

Khi lệnh `throw MyException()` thực thi trên Linux/macOS x86-64:
1. Mã máy gọi `__cxa_allocate_exception(sizeof(MyException))` để cấp phát vùng nhớ cho đối tượng ngoại lệ (kèm header `_Unwind_Exception`).
2. Gọi constructor của `MyException` trên vùng nhớ đó.
3. Gọi `__cxa_throw(thrown_object, &typeinfo_MyException, &destructor_MyException)`.
4. `__cxa_throw` gọi hàm `_Unwind_RaiseException` trong `libgcc_s` / `libunwind`, kích hoạt quy trình **giải phóng 2 pha (Two-Phase Unwinding)**:
   - **Pha 1 — Tìm kiếm (Search Phase)**: Bộ unwind tra cứu bảng **`.eh_frame`** (chứa các bản ghi CIE — *Common Information Entry* và FDE — *Frame Description Entry* mô tả cách khôi phục `RIP`, `RSP` và các thanh ghi callee-saved tại mọi giá trị `PC` bằng bytecode DWARF CFI). Với mỗi stack frame, nếu FDE có gắn **Personality Routine** (`__gxx_personality_v0`) và con trỏ **LSDA** (*Language Specific Data Area* trong phân đoạn `.gcc_except_table`), bộ unwind gọi hàm nhân cách với cờ `_UA_SEARCH_PHASE`. Hàm nhân cách tra **Call-Site Table** trong LSDA theo địa chỉ `RIP` hiện tại, lấy **Action Record** và đối chiếu `type_info` trong **Type Table** xem có khối `catch` nào khớp không. Pha 1 **không hề sửa đổi stack hay chạy destructor** — nếu không tìm thấy `catch` nào tới tận `main`, chương trình gọi `std::terminate()` mà vẫn giữ nguyên vẹn trạng thái stack gốc để tạo core dump gỡ lỗi!
   - **Pha 2 — Dọn dẹp (Cleanup Phase)**: Sau khi Pha 1 xác định được frame đích chứa `catch`, bộ unwind đi lại từ đầu, gọi `__gxx_personality_v0` với cờ `_UA_CLEANUP_PHASE`. Tại mỗi frame trung gian có đối tượng cần hủy, hàm nhân cách nạp con trỏ ngoại lệ vào `RAX` (hoặc `X0` trên ARM64), nạp chỉ số `switch` (selector) vào `RDX` (`X1`), rồi chuyển điều khiển sang **Landing Pad** — khối mã lạnh nằm cuối hàm để chạy các destructor rồi gọi `_Unwind_Resume` tiếp tục lên frame cha. Khi chạm đúng frame đích, Landing Pad nhảy vào thân khối `catch`, gọi `__cxa_begin_catch` và kết thúc bằng `__cxa_end_catch`.

```nasm
; Minh họa khối mã thực thi bình thường vs Landing Pad (GCC x64)
_Z4testv:
    ; ... Happy path: 0 lệnh thiết lập ngoại lệ! ...
    call    _Z11may_throw_1v       ; Địa chỉ RIP nằm trong vùng Call-Site #1 của LSDA
    ; ... khởi tạo đối tượng local_obj ...
    call    _Z11may_throw_2v       ; Địa chỉ RIP nằm trong vùng Call-Site #2 của LSDA
    ; ... hủy local_obj bình thường ...
    ret

; --- Landing Pad (chỉ chạy khi may_throw_2 ném ngoại lệ) ---
.L_landing_pad:
    mov     rbx, rax               ; Lưu con trỏ _Unwind_Exception từ RAX
    lea     rdi, [rbp - 32]        ; this = &local_obj
    call    _ZN9LocalTypeD1Ev      ; Gọi destructor của local_obj
    mov     rdi, rbx
    call    _Unwind_Resume@PLT     ; Tiếp tục quá trình unwinding lên caller
```

### Windows x64: `.pdata`, `.xdata` và MSVC `FH3` / `FH4`

Trên Windows x64, hệ điều hành định nghĩa chuẩn bảng unwind ngay trong đặc tả PE32+:
- Phân đoạn **`.pdata`** (Data Directory `IMAGE_DIRECTORY_ENTRY_EXCEPTION`) là một mảng sắp xếp theo địa chỉ gồm các cấu trúc `RUNTIME_FUNCTION` (12 byte mỗi hàm không phải hàm lá):
  ```c
  typedef struct _RUNTIME_FUNCTION {
      uint32_t BeginAddress;       // RVA bắt đầu hàm
      uint32_t EndAddress;         // RVA kết thúc hàm
      uint32_t UnwindInfoAddress;  // RVA trỏ sang .xdata (UNWIND_INFO)
  } RUNTIME_FUNCTION;
  ```
- Phân đoạn **`.xdata`** chứa cấu trúc `UNWIND_INFO`: gồm kích thước prolog, danh sách các `UNWIND_CODE` (mô tả chính xác từng lệnh `PUSH`, `SUB RSP`, `MOV [RSP+off], XMM` trong prolog để hệ điều hành đảo ngược stack frame bằng thuật toán tĩnh), và nếu bật cờ `UNW_FLAG_EHANDLER` / `UNW_FLAG_UHANDLER`, theo sau là RVA của **Language-Specific Handler** (`__CxxFrameHandler3` hoặc bản nén hiện đại **`__CxxFrameHandler4`** từ MSVC 2019 trở đi — giúp giảm ~60% kích thước siêu dữ liệu ngoại lệ bằng mã hóa số nguyên độ dài biến đổi).
- Khi lệnh `throw` chạy trên Windows, mã gọi `_CxxThrowException(pExceptionObject, pThrowInfo)` — hàm này thực chất kích hoạt một SEH nội bộ với mã đặc biệt **`0xE06D7363`** (3 byte cuối chính là chuỗi ASCII **`"msc"`** — *Microsoft C++*!). `RtlDispatchException` dùng tìm kiếm nhị phân trên `.pdata` để tìm `RUNTIME_FUNCTION` chứa `RIP`, tra `FuncInfo` (gồm `UnwindMap` ánh xạ trạng thái sang hàm hủy `funclet`, và `TryBlockMap` ánh xạ khoảng trạng thái sang khối `catch` funclet). Một khác biệt kiến trúc lớn: MSVC biên dịch mỗi khối `catch` và khối dọn dẹp thành một **funclet** tách biệt truy cập biến cục bộ của hàm cha qua thanh ghi `RBP`/`RDX` (*establisher frame*), trong khi GCC/Clang giữ Landing Pad ngay bên trong cùng thân hàm.

:::concept Hai Pha Unwinding & Lợi ích Dịch ngược Không ngờ của `.pdata` / `.eh_frame`
Mô hình Zero-Cost Table-Based Unwinding mang lại hai hệ quả cực lớn cho kỹ sư dịch ngược:
1. **Bản đồ ranh giới hàm miễn phí trong nhị phân bị strip**: Ngay cả khi toàn bộ bảng ký hiệu (`.symtab` hoặc PDB) bị xóa sạch, hệ điều hành vẫn *bắt buộc* giữ lại `.pdata` (Windows x64) và `.eh_frame` (Linux/macOS x64) để phục vụ ngoại lệ và gỡ lỗi. Chỉ cần quét mảng `RUNTIME_FUNCTION` trong `.pdata` hoặc danh sách FDE trong `.eh_frame`, các công cụ như IDA Pro, Ghidra và Binary Ninja xác định được chính xác **điểm đầu và điểm cuối của gần 100% các hàm** trong tệp nhị phân!
2. **Đọc cấu trúc `try/catch` ngược từ LSDA / `FuncInfo`**: Nếu một hàm bị làm rối nhẹ hoặc tối ưu mạnh, việc kiểm tra `TryBlockMap` (MSVC) hay `Action Table` (Itanium) sẽ chỉ đích danh mã lỗi và `type_info` của lớp ngoại lệ đang được bắt, giúp tái dựng chính xác logic xử lý lỗi của chương trình.
:::

---

## 5.5. Nhận diện Các Cấu trúc Dữ liệu STL Kinh điển trong Mã máy

Trong các chương trình C++ thực tế, hơn một nửa khối lượng mã máy bạn đọc sẽ là các đoạn mã nội tuyến hóa (inlined) từ **Standard Template Library (STL)**. Nhận ra tức thì bố cục bộ nhớ của 5 container phổ biến nhất sẽ tăng tốc quá trình dịch ngược lên gấp nhiều lần.

### 1. `std::string` & Tối ưu Chuỗi Ngắn (SSO — Small String Optimization)

Không có tiêu chuẩn bắt buộc nào về bố cục nhị phân của `std::string`, nhưng vì đa số chuỗi trong thực tế đều ngắn (tên khóa, tên trường, thông điệp ngắn), cả ba thư viện chuẩn lớn hiện nay đều áp dụng **SSO (Small String Optimization)**: lưu trực tiếp các ký tự chuỗi ngắn ngay bên trong thân đối tượng (trên stack) để tránh hoàn toàn chi phí `malloc`/`new` trên heap.

Bảng đối chiếu bố cục `std::string` trên **64-bit** của ba trình biên dịch thống trị:

| Đặc tính | **MSVC STL** (Visual Studio) | **GCC `libstdc++`** (C++11 ABI mới) | **Clang `libc++`** (macOS / Android / LLVM) |
| :--- | :--- | :--- | :--- |
| **Tổng kích thước (`sizeof`)** | **32 byte** | **32 byte** | **24 byte** (nhỏ gọn nhất!) |
| **Bố cục bộ nhớ (64-bit)** | `+0x00`: `union { char _Buf[16]; char* _Ptr; }`<br>`+0x10`: `size_t _Mysize`<br>`+0x18`: `size_t _Myres` (capacity) | `+0x00`: `char* _M_p` (luôn trỏ tới dữ liệu!)<br>`+0x08`: `size_t _M_string_length`<br>`+0x10`: `union { char _M_local_buf[16]; size_t _M_allocated_capacity; }` | **Chế độ ngắn** (bit 0 của byte cuối/đầu = 0):<br>23 byte buffer + 1 byte độ dài dịch trái 1 bit.<br>**Chế độ dài** (bit cờ = 1):<br>`{ size_t cap, size_t size, char* data }` (hoặc đảo thứ tự theo endianness) |
| **Ngưỡng SSO tối đa** | **15 ký tự** (+1 byte NUL) | **15 ký tự** (+1 byte NUL) | **22 ký tự** (+1 byte NUL) |
| **Cách phân biệt Ngắn vs Dài trong mã máy** | Kiểm tra `cmp qword ptr [reg+0x18], 10h` (`_Myres >= 16` → chuỗi nằm trên heap tại `[reg+0x00]`; `< 16` → chuỗi nằm tại chính `reg`) | Kiểm tra `lea rax, [reg+0x10]; cmp [reg+0x00], rax` (`_M_p == &_M_local_buf[0]` → chuỗi ngắn; ngược lại → heap) | Kiểm tra bit LSB của byte cờ: `test byte ptr [reg], 1` (ABI v1 little-endian) hoặc `test byte ptr [reg+0x17], 80h` (bố cục alternate/MSB) |

*Lưu ý lịch sử từ RE4B*: Các nhị phân biên dịch bằng **GCC 4.x cũ** (trước chuẩn `_GLIBCXX_USE_CXX11_ABI=1` năm 2015) dùng mô hình **Copy-on-Write (COW)** chứ không dùng SSO: đối tượng `std::string` chỉ dài đúng **8 byte** (một con trỏ `_M_p` trỏ thẳng tới mảng ký tự trên heap), còn siêu dữ liệu `{ length, capacity, refcount }` nằm ở **phía trước** con trỏ đó tại `_M_p - 24` (trên 64-bit) hoặc `_M_p - 12` (trên 32-bit)! Nếu bạn thấy mã máy trừ `0x18` (hoặc `0x0C`) từ một con trỏ chuỗi trước khi thực hiện lệnh nguyên tử giảm bộ đếm tham chiếu (`lock xadd`), đó chính là dấu vân tay chắc chắn của `libstdc++` COW cũ.

Một dấu hiệu cực kỳ đặc trưng của `std::string::c_str()` trên MSVC x64 khi bị inline vào `printf` hay API hệ thống:

```nasm
; Dấu vân tay MSVC x64 std::string::c_str() bị inline (RBX = &my_string)
    mov     rax, rbx                ; Giả sử là chuỗi ngắn (dữ liệu nằm ngay tại RBX)
    cmp     qword ptr [rbx+18h], 10h; So sánh _Myres với 16 (0x10)
    jb      short .is_short         ; Nếu _Myres < 16 -> dùng thẳng RBX
    mov     rax, [rbx]              ; Nếu _Myres >= 16 -> giải tham chiếu con trỏ heap _Ptr
.is_short:
    ; Lúc này RAX chắc chắn là const char* hợp lệ!
```

Ngoài ra, như Dennis Yurichev chỉ ra trong RE4B, các biến **toàn cục `std::string`** không thể khởi tạo tĩnh hoàn toàn nếu cần cấp phát heap. Trình biên dịch sinh ra một hàm khởi tạo động (`_GLOBAL__sub_I_...` trên GCC/Clang đặt trong phân đoạn `.init_array`, hoặc `dynamic initializer for '...'` trên MSVC đặt trong phân đoạn `.CRT$XCU`) chạy **trước cả `main()`**, đồng thời gọi `atexit()` / `__cxa_atexit()` để đăng ký hàm hủy tương ứng chạy khi tiến trình kết thúc.

:::concept Giải mã Nhanh Ba Biến thể SSO của `std::string` Khi Đọc Mã máy
Chỉ cần ghi nhớ ba phép kiểm tra đặc trưng sau là bạn định danh được ngay lập tức cả trình biên dịch lẫn kiểu biến `std::string` dù nhị phân đã strip hoàn toàn:
- **`cmp [reg+18h], 10h` + giải tham chiếu `[reg]` khi `>= 16`**: Chắc chắn là **MSVC STL x64** (`sizeof == 32`).
- **`lea rdx, [reg+10h]; cmp [reg], rdx`** (so sánh con trỏ đầu với địa chỉ cách đó 16 byte): Chắc chắn là **GCC `libstdc++` C++11 ABI x64** (`sizeof == 32`). Điểm tuyệt vời của `libstdc++` là đọc dữ liệu `c_str()` **không hề cần rẽ nhánh** — nó chỉ cần lấy thẳng `[reg]`, nhánh so sánh chỉ xuất hiện trong destructor (để biết có cần gọi `operator delete` hay không) và move constructor!
- **`test byte ptr [reg], 1` (hoặc bit dấu `js` ở `[reg+17h]`) trên cấu trúc 24 byte**: Chắc chắn là **Clang `libc++` x64** (`sizeof == 24`), thiết kế tối ưu bộ nhớ nhất nhưng phức tạp hơn một chút khi giải mã độ dài vì phải dịch phải 1 bit (`shr al, 1`) ở chế độ chuỗi ngắn.
:::

### 2. `std::vector<T>`

Cả ba thư viện STL lớn (MSVC, `libstdc++`, `libc++`) đều triển khai `std::vector<T>` gần như giống hệt nhau bằng **bộ ba con trỏ** (24 byte trên 64-bit, 12 byte trên 32-bit):

```c
// Bố cục std::vector<T> trên 64-bit (24 byte)
struct StdVector {
    T* begin;      // +0x00: Con trỏ tới phần tử đầu tiên (_Myfirst / _M_start)
    T* end;        // +0x08: Con trỏ ngay sau phần tử cuối đang dùng (_Mylast / _M_finish)
    T* capacity;   // +0x10: Con trỏ ngay sau vùng nhớ đã cấp phát (_Myend / _M_end_of_storage)
};
```

Các công thức toán học đặc trưng trong mã máy giúp nhận diện ngay `std::vector<T>`:
- **Tính `size()`**: `sub rax, [rdi]; sar rax, k` (với $2^k = \text{sizeof}(T)$, ví dụ `sar rax, 2` cho `int`, `sar rax, 3` cho con trỏ/`int64_t`; nếu `sizeof(T)` không phải lũy thừa 2 như 12 hoặc 24 byte, trình biên dịch dùng phép nhân với số nghịch đảo modulo $2^{64}$ — ví dụ `imul rax, rdx, 0xAAAAAAAAAAAAAAAB` để chia cho 3!).
- **Kiểm tra đầy khi `push_back()`**: `mov rax, [rdi+8]; cmp rax, [rdi+10h]; je .reallocate`. Nếu chưa đầy, ghi trực tiếp giá trị mới vào `[rax]` rồi tăng `[rdi+8]` thêm `sizeof(T)`.
- **Hệ số tăng trưởng bộ đệm (Growth Factor)** khi cấp phát lại: như RE4B chỉ ra qua thực nghiệm, **MSVC tăng trưởng $1.5\times$** (`old_cap + (old_cap >> 1)`) để tái sử dụng lại các khối nhớ heap đã giải phóng trước đó tốt hơn, trong khi **GCC `libstdc++` và Clang `libc++` tăng gấp đôi $2\times$** (`old_cap << 1`).
- **`operator[]` vs `.at()`**: `v[i]` biên dịch thành duy nhất một lệnh truy cập `[rax + rcx*sizeof(T)]` không kiểm tra biên, trong khi `v.at(i)` luôn có phép so sánh không dấu `cmp rcx, size; jae .throw_out_of_range`.

### 3. `std::list<T>` và `std::forward_list<T>`

`std::list<T>` là danh sách liên kết đôi vòng (circular doubly-linked list) sử dụng một **nút canh (sentinel / dummy node)** đại diện cho iterator `.end()`. Khi danh sách rỗng, cả hai con trỏ `next` và `prev` của nút canh đều **trỏ vào chính nó**.

```text
Nút dữ liệu std::list<T> trên 64-bit:
+0x00: Node* next  (MSVC: _Next ở +0x00, _Prev ở +0x08; GCC: _M_next ở +0x00, _M_prev ở +0x08)
+0x08: Node* prev
+0x10: T value     (dữ liệu người dùng bắt đầu ngay tại offset +0x10)
```

Khác biệt nhỏ giữa hai trình biên dịch khi dịch ngược:
- **MSVC** cấp phát nút canh trên **heap** bằng hàm nội bộ `_Buynode0`, nên thân đối tượng `std::list` trên stack dài 16 byte gồm `{ Node* _Myhead, size_t _Mysize }`.
- **GCC `libstdc++` (C++11 ABI)** nhúng thẳng nút canh (chỉ phần `{ _M_next, _M_prev }`, không chứa `T`) cùng biến `_M_size` ngay bên trong thân đối tượng `std::list` (24 byte). Trong các bản GCC 4.x cũ hơn chuẩn C++11, `std::list` không lưu `_M_size` nên `list.size()` phải duyệt vòng lặp `while (cur != end) { cur = cur->next; cnt++; }` tốn $O(n)$!
- **Dấu hiệu vòng lặp duyệt `std::list`**: Thanh ghi con trỏ liên tục tự cập nhật qua lệnh `mov rbx, [rbx]` (đọc con trỏ `next` tại offset `+0x0`), truy cập payload tại `[rbx + 0x10]`, và dừng khi `cmp rbx, r12` (so sánh với địa chỉ nút sentinel, **không phải `NULL`**!).
- Với `std::forward_list<T>`, mỗi nút chỉ có 1 con trỏ `next` (payload bắt đầu tại `+0x08`), duyệt bằng `mov rbx, [rbx]; test rbx, rbx; jnz .loop` (dừng tại `NULL`).

### 4. `std::map` / `std::set` (Cây Đỏ-Đen) và `std::unordered_map` (Bảng băm)

Cả MSVC, GCC và Clang đều cài đặt `std::map<K, V>` và `std::set<K>` bằng **Cây Đỏ-Đen (Red-Black Tree)** tự cân bằng ($O(\log n)$ tìm kiếm). Bố cục nút cây trên 64-bit rất dễ nhận biết bởi bộ 3 con trỏ liên tiếp (`left`, `parent`, `right`) kèm cờ màu:

```c
// MSVC x64: _Tree_node<pair<const K, V>> (header 32 byte)
struct MsvcRbNode {
    MsvcRbNode* _Left;     // +0x00 (nhỏ hơn)
    MsvcRbNode* _Parent;   // +0x08 (nút cha; với sentinel trỏ tới root)
    MsvcRbNode* _Right;    // +0x10 (lớn hơn)
    char        _Color;    // +0x18 (0 = Red, 1 = Black)
    char        _Isnil;    // +0x19 (1 = nút sentinel _Myhead / .end(), 0 = nút thường)
    // padding 6 byte
    std::pair<const K, V> _Myval; // +0x20
};

// GCC libstdc++ x64: _Rb_tree_node<pair<const K, V>> (header 32 byte)
struct GccRbNode {
    int        _M_color;   // +0x00 (0 = Red, 1 = Black) + 4 byte padding
    GccRbNode* _M_parent;  // +0x08
    GccRbNode* _M_left;    // +0x10
    GccRbNode* _M_right;   // +0x18
    std::pair<const K, V> _M_value_field; // +0x20
};
```

**Dấu vân tay mã máy của `std::map::find(key)`**: một vòng lặp nhị phân cực kỳ đặc trưng — tại mỗi bước, mã so sánh `key` với `[node + 0x20]`, nếu nhỏ hơn thì đi theo nhánh trái (`mov rbx, [rbx + left_off]`), ngược lại lưu lại ứng viên `lower_bound` và đi theo nhánh phải (`mov rbx, [rbx + right_off]`). Trên MSVC, điều kiện dừng vòng lặp là kiểm tra byte **`cmp byte ptr [rbx + 19h], 0`** (`_Isnil != 0`), còn trên GCC/Clang là **`test rbx, rbx`** (`node == nullptr`). Còn khi thấy lời gọi tới `_Rb_tree_increment` (GCC) hoặc vòng lặp tìm nút nhỏ nhất của cây con phải rồi leo ngược theo `_Parent`, đó là thao tác tăng iterator (`++it`) duyệt cây theo thứ tự tăng dần.

**Ngược lại, `std::unordered_map<K, V>`** (từ C++11) được chuẩn C++ ràng buộc về ổn định con trỏ tham chiếu (pointer stability) nên tất cả các thư viện chuẩn đều cài đặt theo mô hình **bảng băm tách chuỗi (separate chaining)** thay vì open addressing:
- Thân đối tượng chứa con trỏ tới mảng bucket (`Node** buckets`), số lượng bucket (`bucket_count`), nút đầu danh sách liên kết đơn nối xuyên suốt mọi phần tử (để duyệt `begin()..end()` đạt $O(1)$ mỗi bước), số phần tử (`size`) và ngưỡng tải (`max_load_factor`, thường là hằng số float `1.0f` = `0x3F800000`).
- Các hàm băm mặc định dễ nhận diện: **FNV-1a 64-bit** trên MSVC (hằng số offset basis **`0xCBF29CE484222325`** và số nguyên tố **`0x100000001B3`**) hoặc **MurmurHash2** (`0xC6A4A7935BD1E995`) trên `libstdc++` cho `std::string`. Sau khi tính hash, MSVC thường dùng bucket là lũy thừa của 2 nên lấy chỉ số bằng `and hash, mask`, còn `libstdc++` dùng mảng kích thước số nguyên tố và phép chia modulo `div bucket_count`!

### 5. `std::shared_ptr<T>` và `std::weak_ptr<T>`

Một đối tượng `std::shared_ptr<T>` chiếm đúng **16 byte** trên 64-bit (gấp đôi con trỏ thô), gồm hai trường:
- `+0x00`: `T* ptr` — con trỏ trực tiếp tới đối tượng được quản lý (dùng để giải tham chiếu nhanh với `operator*`/`operator->` mà không phải đi qua khối điều khiển; đồng thời hỗ trợ *aliasing constructor*).
- `+0x08`: `ControlBlock* ctrl` — con trỏ tới khối điều khiển cấp phát trên heap chứa **bảng hàm ảo** (để xóa đúng kiểu gốc và hỗ trợ custom deleter), **`use_count`** (số `shared_ptr` đang sở hữu) và **`weak_count`** (số `weak_ptr` + 1 nếu `use_count > 0`).

```text
std::shared_ptr<T> (16 byte)          ControlBlock trên Heap (24+ byte):
+0x00: T* ptr   ──────────────────►   [Đối tượng T]
+0x08: ctrl     ──────────────────►   +0x00: vptr (slot 0: _Destroy / _M_dispose -> hủy T
                                                   slot 1: _Delete_this / _M_destroy -> giải phóng ControlBlock)
                                      +0x08: atomic<int32_t> use_count
                                      +0x0C: atomic<int32_t> weak_count
                                      [+0x10: Đối tượng T nhúng liền kề nếu tạo bằng std::make_shared<T>!]
```

**Dấu vân tay mã máy không thể nhầm lẫn của `std::shared_ptr`**:
- Khi sao chép (copy): kiểm tra `ctrl != nullptr`, sau đó thực hiện tăng nguyên tử **`lock add dword ptr [rax+8], 1`** (hoặc `lock inc` trên x86-64; `ldaddal` / `ldaxr+stlxr` trên ARM64).
- Khi hủy (destroy): thực hiện giảm nguyên tử **`mov eax, -1; lock xadd dword ptr [rcx+8], eax; cmp eax, 1; jne .done`**. Nếu giá trị trước khi trừ bằng `1` (tức `use_count` vừa tụt về `0`), mã gọi hàm ảo thứ nhất trong vtable của ControlBlock (`call qword ptr [rax]`) để hủy đối tượng `T`, rồi tiếp tục `lock xadd` giảm `weak_count` tại `[rcx+0Ch]` — nếu `weak_count` cũng tụt từ `1` về `0`, gọi hàm ảo thứ hai (`call qword ptr [rax+8]`) để giải phóng chính ControlBlock.
- Khi phân biệt `std::make_shared<T>()` với `std::shared_ptr<T>(new T())`: bản `make_shared` chỉ gọi `operator new` **một lần duy nhất** với kích thước `sizeof(ControlBlock) + sizeof(T)` (ví dụ `0x10 + sizeof(T)`), thiết lập `ptr = raw_mem + 0x10` và `ctrl = raw_mem`.

---

:::modern2026 Dịch ngược Nhị phân Rust, Go, Swift & Công cụ Phục hồi Kiểu Tự động (2026) | status=evolved
Nếu thời kỳ RE4B (2013–2020) xoay quanh C và C++ (MSVC/GCC), thì đến năm **2026** một tỷ lệ ngày càng lớn phần mềm hệ thống, hạ tầng đám mây, công cụ bảo mật và cả mã độc đa nền tảng được biên dịch từ **Rust**, **Go** và **Swift** — đòi hỏi kỹ sư dịch ngược mở rộng tư duy vượt khỏi mô hình `vptr`/`RTTI` truyền thống của C++:

1. **Dịch ngược Nhị phân Rust (`rustc` / LLVM)**:
   - Rust **không dùng kế thừa lớp hay `vptr` nhúng trong dữ liệu**. Đa hình động (`dyn Trait`) sử dụng **Con trỏ Béo (Fat Pointer)** dài 16 byte gồm `{ data_ptr, vtable_ptr }` — do đó đối tượng dữ liệu giữ nguyên bố cục phẳng không chứa `vptr`, còn vtable của Rust mở đầu bằng `{ drop_in_place, size, align, method_0, ... }`.
   - Chuỗi `String`/`&str` và slice `&[T]` **không kết thúc bằng byte NUL (`\0`)** mà đi kèm độ dài tường minh (`{ ptr, len }` hoặc `{ ptr, cap, len }`), khiến công cụ `strings` truyền thống ghép dính nhiều chuỗi lại thành khối khổng lồ!
   - `Option<T>` và `Result<T, E>` tận dụng **Tối ưu hóa Niche (Niche Optimization)** (ví dụ `Option<&T>` chiếm đúng 8 byte dùng giá trị `0` đại diện cho `None`) và `enum` có dữ liệu được bố trí lại trường tự do bởi `rustc` (không đảm bảo thứ tự như `#[repr(C)]`). Chuẩn mangling mới **v0 (`_R...`)** cùng chuỗi panic chứa đường dẫn tệp `.rs` và số dòng là manh mối vàng để định vị logic.

2. **Dịch ngược Nhị phân Go (Golang)**:
   - Go sử dụng **quy ước gọi hàm riêng** (từ Go 1.17+ chuyển sang Register-based ABI: truyền tham số qua `RAX, RBX, RCX, RDI, RSI, R8–R11` trên x86-64 — khác hoàn toàn Windows x64 và System V!), ngăn xếp goroutine có thể co giãn động (kiểm tra `g.stackguard0` ở đầu mỗi hàm qua `TLS` và gọi `runtime.morestack_noctxt`), cùng cơ chế Garbage Collector chèn Write Barrier.
   - Điểm thuận lợi lớn: ngay cả khi strip bảng ký hiệu ELF/PE, nhị phân Go vẫn buộc phải giữ bảng **`.gopclntab`** (PC-Line Table) và siêu dữ liệu reflection (`runtime._type` / `itab`) cho runtime quản lý stack trace và interface — giúp các công cụ như **GoReSym**, **IDAGolangHelper** và bộ nạp Go gốc trong IDA 9 / Ghidra 11 phục hồi lại gần như 100% tên hàm và cấu trúc kiểu!

3. **Dịch ngược Nhị phân Swift**:
   - Swift sử dụng bộ đếm tham chiếu tự động (**ARC**: `swift_retain`/`swift_release`), bảng nhân chứng giao thức (**Protocol Witness Tables**), siêu dữ liệu kiểu cực giàu trong các phân đoạn `__TEXT,__swift5_types`, `__swift5_fieldmd`, `__swift5_reflstr` và quy ước gọi hàm **`swiftcc`** (dành riêng thanh ghi `R13`/`X20` làm `self` và `R12`/`X21` cho `swifterror`).

4. **Phục hồi Kiểu và Cấu trúc Tự động năm 2026**:
   - Thay vì phải dựng tay từng trường `struct`/`class` qua hàng trăm hàm, các nền tảng hiện đại (**IDA Pro 9** với Lumina + Type Library mở rộng, **Binary Ninja** với HLIL/Type Propagation, **Ghidra 11+** với RTTI/Rust/Go analyzer tích hợp) kết hợp phân tích luồng dữ liệu liên thủ tục (interprocedural dataflow) với các hệ thống suy luận kiểu thế hệ mới (**DIRTY**, **VarBERT**, **ReSym** và mô hình LLM chuyên biệt cho mã giả decompiler) để tự động dự đoán tên biến, kiểu `struct`, ranh giới `std::string`/`std::vector` và chữ ký hàm với độ chính xác rất cao, giúp kỹ sư tập trung vào ngữ nghĩa nghiệp vụ thay vì thao tác thủ công lặp lại.
:::
