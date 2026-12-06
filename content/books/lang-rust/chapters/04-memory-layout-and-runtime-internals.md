# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để làm chủ hiệu năng và an toàn bộ nhớ của Rust, kỹ sư phải nhìn xuyên qua lớp trừu tượng cú pháp để thấy chính xác từng byte trên Stack, Heap, vtable và mã trung gian MIR/LLVM. Khác với JVM, Go hay Python (nơi đối tượng mặc định đi kèm object header, con trỏ gián tiếp và Garbage Collector), mọi giá trị trong Rust đều được cấp phát **nội tuyến trên Stack hoặc nhúng trực tiếp vào struct cha**, không có bất kỳ header ẩn nào ngoài đúng các trường dữ liệu mà lập trình viên khai báo (cộng thêm padding căn chỉnh nếu cần).

## 1. Bố cục Stack vs Heap & Các Con trỏ Thông minh Cốt lõi

Trên kiến trúc 64-bit (`usize = 8 byte`), các cấu trúc dữ liệu nền tảng của thư viện chuẩn có ánh xạ bộ nhớ hoàn toàn xác định:
- **Giá trị thuần (Values & Arrays)**: `struct`, `enum`, `[T; N]` nằm trực tiếp trên Stack frame của hàm sở hữu. Không có cơ chế boxing ngầm.
- **`Box<T>`**: Với `T: Sized`, `Box<T>` trên Stack chỉ là một **con trỏ mỏng duy nhất (8 byte)** trỏ trực tiếp tới vùng nhớ cấp phát bởi `GlobalAlloc` trên Heap — kích thước và ABI tương đương `T*` của C (nhưng mang bất biến không rỗng `NonNull` và sở hữu độc quyền). Khi `T` là kiểu không có kích thước tĩnh (DST như `Box<[u8]>` hoặc `Box<dyn Trait>`), `Box<T>` trở thành con trỏ béo 16 byte.
- **`Vec<T>` & `String`**: Đều chiếm đúng **24 byte trên Stack** gồm bộ ba `(ptr: NonNull<T>, cap: usize, len: usize)` (thứ tự thực tế của các trường không được đảm bảo do `#[repr(Rust)]`). Khi khởi tạo `Vec::new()`, `ptr` giữ giá trị *dangling aligned non-null* (`align_of::<T>()`) và `cap = 0`, tuyệt đối không gọi bộ cấp phát Heap.
- **`Rc<T>` & `Arc<T>`**: Trên Stack chỉ chiếm 8 byte (`NonNull<RcInner<T>>` / `NonNull<ArcInner<T>>`). Trên Heap, bộ đếm tham chiếu được cấp phát **cùng khối liên tục (intrusive block)** với dữ liệu payload `T` để tiết kiệm một lần cấp phát và tối ưu định vị bộ đệm (cache locality): `[strong: usize | weak: usize | value: T]` (với `Arc`, hai bộ đếm là `AtomicUsize`).
- **Zero-Sized Types (ZST)**: Các kiểu như `()`, `struct Marker;`, `[u8; 0]`, hay `PhantomData<T>` có `size_of::<Z>() == 0`. Khi tạo `Box::new(())` hoặc `Vec::<()>::with_capacity(1000)`, trình biên dịch loại bỏ hoàn toàn lệnh gọi `malloc`/`free`; bộ sưu tập `HashSet<K>` thực chất được cài đặt trực tiếp bằng `HashMap<K, ()>` với 0 byte lãng phí cho trường giá trị.

## 2. Struct Layout, Alignment, Padding & Thuộc tính `#[repr(...)]`

Mọi kiểu dữ liệu trong Rust có hai thuộc tính vật lý là kích thước (`size_of::<T>()`) và độ căn chỉnh (`align_of::<T>()`), luôn thỏa mãn điều kiện kích thước là bội số của độ căn chỉnh. Điểm khác biệt cốt lõi so với C/C++ là thuộc tính mặc định **`#[repr(Rust)]`**:
- Trình biên dịch `rustc` được toàn quyền **sắp xếp lại thứ tự các trường (field reordering)** bên trong `struct` nhằm tối thiểu hóa số byte đệm (padding). Ví dụ, một struct khai báo `(a: u8, b: u64, c: u8)` trong C tốn 24 byte (1 + 7 pad + 8 + 1 + 7 pad), nhưng dưới `#[repr(Rust)]`, trình biên dịch tự động xếp lại thành `(b: u64, a: u8, c: u8)` chỉ còn **16 byte** (8 + 1 + 1 + 6 pad).
- Khi cần tương tác FFI hoặc ánh xạ trực tiếp thanh ghi phần cứng / gói tin mạng, lập trình viên kiểm soát chính xác bố cục bằng các thuộc tính `#[repr]`:
  - `#[repr(C)]`: Giữ nguyên thứ tự khai báo trường và quy tắc padding theo ABI ngôn ngữ C của nền tảng đích.
  - `#[repr(transparent)]`: Áp dụng cho struct chỉ có đúng một trường khác 0 byte (cùng các trường ZST như `PhantomData`), đảm bảo ABI truyền thanh ghi và bố cục bộ nhớ đồng nhất 100% với trường lõi — cực kỳ quan trọng cho Newtype qua ranh giới FFI.
  - `#[repr(packed)]` / `#[repr(packed(N))]`: Hạ độ căn chỉnh xuống 1 (hoặc $N$), loại bỏ padding nhưng khiến việc tạo tham chiếu `&s.field` trở thành lỗi biên dịch (vì tham chiếu căn chỉnh sai trong Rust là Undefined Behavior); phải đọc/ghi bằng `ptr::read_unaligned`.
  - `#[repr(align(64))]`: Nâng độ căn chỉnh lên ranh giới cache line 64 byte để triệt tiêu hiện tượng **False Sharing** giữa các lõi CPU trong lập trình đa luồng.

## 3. Enum Discriminant & Tối ưu Hóa Khoảng trống Bit (Niche Value Optimization)

Trong C++, `std::optional<T*>` thường chiếm 16 byte (8 byte con trỏ + 1 byte cờ `bool` + 7 byte padding) vì hệ kiểu không mang bất biến về các mẫu bit cấm (invalid bit patterns). Trái lại, hệ kiểu của Rust ghi nhận rõ **Niche Values** — những mẫu bit bất hợp lệ đối với một kiểu dữ liệu — và tái sử dụng chúng làm thẻ phân biệt (discriminant / tag) cho `enum` bọc ngoài:
- Tham chiếu `&T`, `&mut T`, `Box<T>`, `NonNull<T>`, và `fn(...)` đều bị cấm mang giá trị `0x0` (null). Do đó, `Option<&T>` mã hóa `None` bằng đúng mẫu bit `0x0`, đạt kích thước **chỉ 8 byte** (tiết kiệm 50% bộ nhớ và giữ gọn trong 1 thanh ghi CPU).
- Kiểu `NonZeroUsize` / `NonZeroU32` khai báo `0` là niche, nên `size_of::<Option<NonZeroUsize>>() == 8` và `size_of::<Result<(), NonZeroU32>>() == 4`.
- Kiểu `bool` chỉ dùng hai giá trị `0x00` (`false`) và `0x01` (`true`), để trống tới **254 giá trị niche** (`0x02..=0xFF`). Nhờ vậy, không chỉ `Option<bool>` chiếm đúng **1 byte** (`0x02` = `None`), mà thậm chí `Option<Option<bool>>` cũng vẫn chỉ tốn **1 byte** (`0x03` = `Some(None)`)!
- Tối ưu này lan truyền xuyên cấu trúc lồng nhau: nếu một `struct` chứa một trường `&T` hoặc `NonZeroU32`, toàn bộ `Option<MyStruct>` sẽ mượn niche của chính trường đó để mã hóa biến thể `None` mà không tăng thêm một byte discriminant nào.

```rust
use core::mem::{align_of, size_of};
use core::num::{NonZeroU32, NonZeroUsize};

struct RustReordered {
    tag: u8,
    payload: u64,
    flags: u8,
}

#[repr(C)]
struct CLikeLayout {
    tag: u8,
    payload: u64,
    flags: u8,
}

#[repr(align(64))]
struct CachePaddedCounter {
    value: core::sync::atomic::AtomicU64,
}

fn verify_memory_layouts() {
    // Field reordering giảm kích thước từ 24B (C ABI) xuống 16B (repr(Rust))
    assert_eq!(size_of::<CLikeLayout>(), 24);
    assert_eq!(size_of::<RustReordered>(), 16);

    // Niche Value Optimization: 0 byte phụ trội cho Option & Result
    assert_eq!(size_of::<Option<&u64>>(), 8);
    assert_eq!(size_of::<Option<NonZeroUsize>>(), 8);
    assert_eq!(size_of::<Result<(), NonZeroU32>>(), 4);
    assert_eq!(size_of::<Option<Option<bool>>>(), 1);

    // Thin pointer (8B) vs Wide/Fat pointers (16B) trên x86-64 / ARM64
    assert_eq!(size_of::<&u64>(), 8);
    assert_eq!(size_of::<&[u8]>(), 16);
    assert_eq!(size_of::<&dyn core::fmt::Display>(), 16);

    // Chống False Sharing trên cache line 64-byte
    assert_eq!(align_of::<CachePaddedCounter>(), 64);
    assert_eq!(size_of::<CachePaddedCounter>(), 64);
}
```

## 4. Fat Pointers (`&dyn Trait`), Vtable & Đánh đổi với Monomorphization

Rust không đặt con trỏ vtable bên trong từng thực thể đối tượng (khác với vptr nằm ở offset 0 của mọi đối tượng lớp ảo trong C++). Thay vào đó, **con trỏ vtable đi theo tham chiếu đa hình** — tạo nên **Fat Pointer (Wide Pointer)** rộng 16 byte trên kiến trúc 64-bit:
- Với slice `&[T]` hoặc `&str`: `(data_ptr: *const T, len: usize)`.
- Với Trait Object `&dyn Trait` hoặc `Box<dyn Trait>`: `(data_ptr: *const (), vtable_ptr: *const VTable)`.

Kiến trúc này đem lại hai ưu điểm kỹ thuật rõ rệt so với C++:
1. Các kiểu nguyên thủy như `u32` hay `struct Point` hoàn toàn không phải mang vptr khi dùng tĩnh, nhưng vẫn có thể ép động sang `&dyn Display` mà không thay đổi bố cục dữ liệu gốc.
2. Một kiểu dữ liệu duy nhất có thể cài đặt nhiều trait khác nhau mà không xảy ra tình trạng phình nhiều vptr nội tại (multiple inheritance diamond bloat); mỗi lần ép sang `&dyn TraitA` hay `&dyn TraitB` đơn giản là ghép `data_ptr` với địa chỉ tĩnh của bảng `VTable` tương ứng nằm trong phân đoạn `.rodata`.

Đổi lại, so sánh giữa **Monomorphization** (`fn f<T: Trait>(x: &T)`) và **Trait Objects** (`fn f(x: &dyn Trait)`) là bài toán cân bằng trực tiếp ở tầng CPU:
- Monomorphization sinh ra một hàm máy riêng cho mỗi kiểu `T`: lời gọi phương thức là lời gọi trực tiếp (direct call) hoặc nội tuyến hoàn toàn (zero overhead, mở đường cho vector hóa và tối ưu hóa hằng số), nhưng nếu lạm dụng với hàng chục kiểu trong chuỗi generic sâu (`Iterator`, `Future`, `Tower Service`) sẽ gây **code bloat** (tăng áp lực lên L1 Instruction Cache và kéo dài thời gian biên dịch LLVM).
- Trait Objects chỉ biên dịch **một bản sao duy nhất** của hàm `f`, nhưng mỗi lời gọi phương thức tốn thêm một thao tác nạp gián tiếp qua `vtable_ptr` (`call [rax + offset]`), cản trở inlining và tăng rủi ro đoán sai nhánh (indirect branch misprediction) trên vòng lặp nóng. Thực hành chuyên sâu của Rust là kỹ thuật **Momo (Monomorphization Thin Wrapper)**: hàm public nhận generic `P: AsRef<Path>` nhưng chỉ chứa đúng 1 dòng gọi vào hàm nội bộ phi-generic `fn inner(p: &Path)`.

:::concept Sơ đồ Bố cục Byte: Struct Reordering, Niche Optimization & Fat Pointer Vtable (64-bit)
```text
[1] Struct Reordering: #[repr(Rust)] (16B) vs #[repr(C)] (24B)
    #[repr(C)]    : | tag(1B) |   pad(7B)   |   payload(8B)   | flags(1B) |   pad(7B)   |
    #[repr(Rust)] : |   payload(8B)   | tag(1B) | flags(1B) |        pad(6B)            |

[2] Niche Value Optimization cho Option<&T> & Option<NonZeroUsize> (8 bytes)
    Some(&x)            : | 0x0000_7fff_a810_2040 (Non-null valid ptr) |
    None                : | 0x0000_0000_0000_0000 (Null niche bit)     |

    Option<Option<bool>> (1 byte):
    Some(Some(false)) = 0x00 | Some(Some(true)) = 0x01 | Some(None) = 0x02 | None = 0x03

[3] Fat Pointer `&dyn Storage` (16 bytes trên Stack) & VTable tĩnh trong `.rodata`
    STACK (&dyn Storage)                HEAP / STACK (Concrete Struct)
    +----------------------+            +---------------------------+
    | data_ptr   (8 bytes) | ---------> | DiskEngine { fd: 3, ... } |
    +----------------------+            +---------------------------+
    | vtable_ptr (8 bytes) | --+
    +----------------------+   |        .RODATA (Static VTable cho <DiskEngine as Storage>)
                               +------> +-----------------------------------------------+
                                        | [0x00] drop_in_place::<DiskEngine> (fn ptr)   |
                                        | [0x08] size_of::<DiskEngine>()     (usize)    |
                                        | [0x10] align_of::<DiskEngine>()    (usize)    |
                                        | [0x18] <DiskEngine as Storage>::read  (fn ptr)|
                                        | [0x20] <DiskEngine as Storage>::write (fn ptr)|
                                        | [0x28] supertrait_vtable_ptr (cho upcasting)  |
                                        +-----------------------------------------------+
```
Lưu ý: Trên `Box<dyn Storage>`, khi đối tượng bị `drop`, trình biên dịch đọc hàm hủy ở offset `[0x00]` để chạy destructor của `DiskEngine`, sau đó đọc `size` (`[0x08]`) và `align` (`[0x10]`) từ chính vtable đó để truyền `Layout` chính xác cho hàm `GlobalAlloc::dealloc`. Không cần lưu metadata kích thước bên trong vùng nhớ Heap của đối tượng!
:::

## 5. Đường ống Biên dịch (`rustc` → MIR → LLVM/Cranelift) & Runtime Tối giản

Khác với kiến trúc VM hay JIT (JVM/V8), Rust vận hành một đường ống biên dịch AOT đa tầng giàu ngữ nghĩa:

```text
Source (.rs)
  │
  ▼ [1. Lexer, Parser & Macro Expansion (proc_macro / macro_rules!)]
AST (Abstract Syntax Tree)
  │
  ▼ [2. Name Resolution & Desugaring (`for`, `async`, `?`, `if let`)]
HIR (High-level IR) ──► Type Checking (Hindley-Milner) & Trait Solving
  │
  ▼ [3. Pattern Exhaustiveness & Method Resolution]
THIR (Typed HIR)
  │
  ▼ [4. Control-Flow Graph Lowering]
MIR (Mid-level IR) ───► Borrow Checker (NLL/Polonius)
                   ───► Drop Elaboration (chèn lời gọi Drop chính xác)
                   ───► CTFE / Miri Constant Evaluation & MIR Optimizations
  │
  ▼ [5. Monomorphization & Partition thành Codegen Units (CGUs)]
Backend IR: LLVM IR (mặc định, gắn metadata `noalias`, `noundef`, `dereferenceable`)
         hoặc Cranelift IR (`rustc_codegen_cranelift` cho build `dev` nhanh)
         hoặc GCC libgccjit (`rustc_codegen_gcc` cho kiến trúc ngoại lệ)
  │
  ▼ [6. Target Machine Codegen + Linker (`lld` / `mold` / `link.exe`)]
Native Binary (ELF / Mach-O / PE / Wasm)
```

Một lợi thế tối ưu hóa cực kỳ quan trọng của đường ống MIR → LLVM đến từ chính quy tắc aliasing của Rust: vì trình biên dịch đã chứng minh tĩnh rằng hai tham chiếu `&mut T` không bao giờ trỏ chồng lấn cùng vùng nhớ, `rustc` gắn trực tiếp thuộc tính **`noalias`** của LLVM IR lên mọi tham số `&mut T` (tương đương từ khóa `restrict` của C99 nhưng được kiểm chứng tự động và an toàn tuyệt đối), cùng với `noundef` và `dereferenceable(N)`. Điều này cho phép các pha tối ưu hóa của LLVM (GVN, LICM, Loop Vectorizer) giữ giá trị trong thanh ghi và tái sắp xếp lệnh nạp/lưu bộ nhớ mạnh tay hơn nhiều so với mã C++ thông thường.

### Runtime Tối giản (Zero-GC Minimal Runtime)
Rust tuyên bố "không có runtime" theo nghĩa **không có GC thread, không có bộ lập lịch green-thread tích hợp, không có stop-the-world pause**. Trong thực tế, một tệp thực thi liên kết `std` chỉ chứa một lớp khởi động cực nhỏ (`crt0` → `std::rt::lang_start` → `main()`): thiết lập trang bảo vệ tràn ngăn xếp (stack guard page), đăng ký panic hook mặc định, chuyển đổi tham số `argc/argv` từ OS và gọi `main()`. Với các mục tiêu nhúng hoặc nhân hệ điều hành (`#![no_std]` + `#![no_main]`), ngay cả lớp khởi động này cũng biến mất hoàn toàn — lập trình viên chỉ liên kết với thư viện thuần toán học `core` (và tùy chọn `alloc` nếu tự cung cấp một `#[global_allocator]` cài đặt trait `GlobalAlloc`, ví dụ `tikv-jemallocator` hoặc `mimalloc` trong các máy chủ Rust sản xuất nhằm thay thế bộ cấp phát `glibc malloc` chậm hơn trên tải đa luồng nặng).
