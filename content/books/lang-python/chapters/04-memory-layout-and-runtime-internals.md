# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

## 1. Mô hình Bộ nhớ Heap-First & Bố cục Header `PyObject`

Trong CPython, **không tồn tại khái niệm giá trị nguyên thủy nằm trực tiếp trên ngăn xếp (unboxed stack value)** ở tầng ngôn ngữ Python. Ngay cả một số nguyên nhỏ `x = 42` hay giá trị `True` cũng là một đối tượng cấp phát trên heap được tham chiếu qua con trỏ 8 byte `PyObject*` (trên kiến trúc 64-bit). Khung ngăn xếp thực thi (`_PyInterpreterFrame`) chỉ chứa mảng các con trỏ 64-bit trỏ tới những đối tượng trên heap này.

Mọi đối tượng CPython đều bắt đầu bằng cấu trúc tiền tố **`PyObject`** (đối với kiểu kích thước cố định như `float`, `None`) hoặc **`PyVarObject`** (đối với kiểu kích thước khả biến như `int`, `tuple`, `str`, `bytes`, bổ sung thêm trường `ob_size` 8 byte). Tuy nhiên, bước sang kỷ nguyên **Python 3.13/3.14 Free-Threaded (PEP 703)**, bố cục header của `PyObject` đã phân nhánh thành hai dạng vật lý khác nhau rõ rệt:

- **Bản dựng GIL tiêu chuẩn (`cp313`/`cp314`, 64-bit)**: `PyObject` chiếm đúng **16 byte**, gồm `ob_refcnt` (8 byte — trong đó PEP 683 định nghĩa giá trị đặc biệt `_Py_IMMORTAL_REFCNT` cho các đối tượng bất tử như `None`, `True`, `False`, small ints và interned strings để bỏ qua thao tác ghi refcount) và `ob_type` (8 byte trỏ tới `PyTypeObject` đóng vai trò tương đương bảng phương thức ảo / vtable).
- **Bản dựng Free-Threaded No-GIL (`cp313t`/`cp314t`, 64-bit)**: `PyObject` phình lên **32 byte** để phục vụ **Biased Reference Counting** và khóa mịn cấp đối tượng mà không cần dùng lệnh nguyên tử (atomic RMW) trên mọi thao tác đơn luồng:
  - `ob_tid` (8 byte): ID của luồng sở hữu (owning thread ID) đã cấp phát đối tượng.
  - `ob_flags` (2 byte) + `ob_mutex` (1 byte khóa `PyMutex` không tốn syscall trên fast-path) + `ob_gc_bits` (1 byte đánh dấu GC).
  - `ob_ref_local` (4 byte): Bộ đếm tham chiếu cục bộ không nguyên tử (non-atomic!), chỉ luồng sở hữu `ob_tid` được phép cộng/trừ trực tiếp.
  - `ob_ref_shared` (8 byte): Bộ đếm tham chiếu chia sẻ cập nhật nguyên tử khi luồng *khác* tạo/hủy tham chiếu, đồng thời mã hóa trạng thái hợp nhất (merged/queued) ở 2 bit thấp.
  - `ob_type` (8 byte): Con trỏ kiểu `PyTypeObject*`.

Với các đối tượng chứa (container objects như `list`, `dict`, `tuple`, instance lớp người dùng) có khả năng tạo vòng tham chiếu, bản dựng GIL đặt thêm một tiền tố **`PyGC_Head`** (16 byte chứa hai con trỏ danh sách liên kết đôi `_gc_next` và `_gc_prev`) ngay *trước* địa chỉ `PyObject*` (tổng 32 byte overhead trước khi tới dữ liệu thật). Riêng bản dựng Free-Threaded loại bỏ `PyGC_Head` khỏi từng đối tượng vì **mimalloc** cho phép GC duyệt thẳng các trang bộ nhớ (mimalloc heap walk) để tìm đối tượng đang sống!

:::concept Sơ đồ Byte Layout: `PyObject` (GIL vs Free-Threaded) & Đường ống Thực thi Tier-1 / Tier-2 JIT
```text
[A] Bố cục PyObject trên 64-bit (GIL Build: 16B vs Free-Threaded 3.13t/3.14t: 32B)

=== Standard GIL Build (16 bytes) ===      === Free-Threaded Build (32 bytes) ===
Offset  Size  Field                        Offset  Size  Field
+0x00   8B    ob_refcnt (or IMMORTAL)      +0x00   8B    ob_tid (Owning Thread ID)
+0x08   8B    ob_type   (PyTypeObject*)    +0x08   2B    ob_flags
[+0x10  8B    ob_size   (if PyVarObject)]  +0x0A   1B    ob_mutex (Per-object Lock)
                                           +0x0B   1B    ob_gc_bits
* Container objects prepend 16B PyGC_Head  +0x0C   4B    ob_ref_local  (non-atomic!)
  at [-0x10..-0x01] in GIL build.          +0x10   8B    ob_ref_shared (atomic + flags)
                                           +0x18   8B    ob_type       (PyTypeObject*)

[B] Đường ống Biên dịch & Thực thi CPython 3.13 / 3.14

  Source (.py)
       │
       ▼  PEG Parser (PEP 617) ──► AST ──► CFG & Peephole Optimizer
       │
       ▼  Bytecode (.pyc, 2-byte code units + inline cache entries)
       │
       ├──► Tier 1: Adaptive Specializing Interpreter (PEP 659)
       │      • Phát hiện lệnh nóng (warmup counter) → Quickening in-place:
       │        BINARY_OP ──► BINARY_OP_ADD_INT / BINARY_OP_MULTIPLY_FLOAT
       │        LOAD_ATTR ──► LOAD_ATTR_INSTANCE_VALUE (truy cập thẳng offset!)
       │      • Python 3.14: Tail-Call Interpreter (Clang/MSVC) giảm mispredict
       │
       └──► Tier 2: Micro-op (uop) Optimizer + Experimental Copy-and-Patch JIT (PEP 744)
              • Chiếu vết (trace projection) bytecode nóng thành chuỗi uops tuyến tính
              • Loại bỏ kiểm tra kiểu dư thừa (guard elimination) & constant propagation
              • Sao chép & vá (patch) mã máy stencil biên dịch sẵn bằng LLVM lúc build CPython
              • Deoptimization (side-exit) về lại Tier 1 ngay khi một guard bị vi phạm
```
:::

## 2. Kích thước Thực tế của Các Kiểu Cốt lõi & Tối ưu Bố cục Đối tượng

Mọi lập trình viên hệ thống cần nắm chính xác cái giá bộ nhớ của từng kiểu dữ liệu Python trên nền tảng 64-bit (bản GIL 3.13/3.14) để hiểu tại sao một danh sách 10 triệu số nguyên chiếm hàng trăm MB RAM:

- **`PyFloatObject`**: 16B header + 8B `double ob_fval` = **24 byte**.
- **`PyLongObject` (3.12+ PEP 703/compact layout)**: 16B header + 8B `lv_tag` (mã hóa dấu và số lượng chữ số) + mảng `uint32_t ob_digit[]` (30-bit/digit) = **28 byte** cho số nguyên khác 0 nằm trong khoảng $[-2^{30}+1, 2^{30}-1]$ (số `0` chiếm 24 byte vì 0 digit; số $2^{100}$ tốn thêm nhiều digit).
- **`PyListObject`**: 16B `PyGC_Head` + 24B `PyVarObject` + 8B `PyObject** ob_item` + 8B `allocated` = **56 byte** cho vỏ rỗng (không kể `PyGC_Head` khi gọi `sys.getsizeof`, `getsizeof([]) == 56`), cộng thêm **8 byte cho mỗi con trỏ phần tử** trong mảng `ob_item`, chưa tính kích thước bản thân các đối tượng mà con trỏ trỏ tới!
- **`PyDictObject` & Key-Sharing (PEP 412) + Inline Values (3.11+)**: Bảng băm nén tách thành mảng chỉ số thưa `dk_indices` (1, 2, 4 hoặc 8 byte tùy dung lượng) và mảng mục dày đặc `dk_entries` (giữ nguyên thứ tự chèn). Đặc biệt, với thực thể lớp người dùng (`class Point: ...`), CPython 3.11–3.14 lưu mảng giá trị thuộc tính **nội tuyến ngay sau `PyObject` header (`PyDictValues`)** và dùng chung bảng khóa `PyDictKeysObject` gắn trên lớp — chỉ tạo đối tượng `dict` đầy đủ khi người dùng thực sự truy cập `obj.__dict__`. Dù vậy, dùng `__slots__` vẫn tiết kiệm thêm đáng kể vì bỏ luôn mảng `PyDictValues` động và đặt con trỏ trực tiếp tại offset cố định biên dịch sẵn.

```python
import sys
from dataclasses import dataclass

class RegularPoint:
    def __init__(self, x: float, y: float) -> None:
        self.x = x
        self.y = y

@dataclass(slots=True)
class SlottedPoint:
    x: float
    y: float

# Kiểm chứng dấu chân bộ nhớ (chưa tính 16B PyGC_Head ở bản GIL và bản thân 2 float 24B)
rp = RegularPoint(1.0, 2.0)
sp = SlottedPoint(1.0, 2.0)
print(f"int(0)={sys.getsizeof(0)}B, int(42)={sys.getsizeof(42)}B, float={sys.getsizeof(1.0)}B")
print(f"empty list={sys.getsizeof([])}B, list[1000 ints]={sys.getsizeof([0]*1000)}B (chỉ mảng ptr)")
print(f"RegularPoint shell={sys.getsizeof(rp)}B, SlottedPoint={sys.getsizeof(sp)}B")
```

## 3. Bộ Cấp phát Bộ nhớ (`pymalloc` / `mimalloc`) & Thu gom Rác Tăng dần (3.14)

Do Python tạo và hủy hàng triệu đối tượng nhỏ ($\le 512$ byte) mỗi giây, gọi thẳng `malloc`/`free` của libc sẽ gây phân mảnh heap và tốn khóa toàn cục nặng nề. CPython sử dụng kiến trúc cấp phát phân tầng:
- **Bản GIL (`pymalloc`)**: Tổ chức thành 3 tầng — **Arena** (256 KB xin từ OS bằng `mmap`/`VirtualAlloc`) → **Pool** (4 KB, mỗi pool phục vụ đúng một lớp kích thước — size class — bội số của 16 byte trên 64-bit, từ 16B đến 512B) → **Block** (kích thước cố định trong pool, cấp phát $O(1)$ từ free-list nội bộ). Yêu cầu $> 512$ byte rơi thẳng xuống `malloc` hệ thống.
- **Bản Free-Threaded (`mimalloc`)**: Do `pymalloc` hoàn toàn phụ thuộc GIL để bảo vệ cấu trúc arena/pool, PEP 703 thay toàn bộ tầng cấp phát đối tượng bằng **Microsoft `mimalloc`** — bộ cấp phát đa luồng không khóa theo thread-local heap, có hỗ trợ phân đoạn tự nhiên giúp GC quét đối tượng an toàn trong môi trường không GIL. Từ Python 3.13+, `mimalloc` cũng được tích hợp sẵn làm tùy chọn hiệu năng cao trên cả bản dựng tiêu chuẩn.

Quản lý bộ nhớ tự động của CPython là cơ chế **lai 2 tầng**:
1. **Đếm tham chiếu (Reference Counting — RC)**: Chịu trách nhiệm thu hồi tức thì (~95%+ đối tượng) ngay khi `ob_refcnt` chạm 0, mang lại độ trễ giải phóng xác định (deterministic destruction) cho tệp/socket/tensor GPU. Nhược điểm cố hữu là không thể tự giải phóng **vòng tham chiếu (reference cycles)** như `a.child = b; b.parent = a`.
2. **Bộ thu gom rác vòng theo thế hệ (Generational Cyclic GC)**: Chỉ theo dõi các đối tượng container có thể chứa tham chiếu tới đối tượng khác. Trước Python 3.14, GC chia 3 thế hệ (Gen 0 / 1 / 2) — khi Gen 2 đầy trên heap hàng GB, chu kỳ quét toàn cục gây dừng thế giới (**Stop-The-World pause**) hàng trăm mili-giây. **Python 3.14 triển khai Incremental Cyclic GC**: gom Gen 1 và Gen 2 thành không gian cũ quét từng phần (incremental collection) gắn với các chu kỳ nhỏ, cắt giảm biên độ tạm dừng dài xuống hơn $10\times$ trên dịch vụ máy chủ có hàng triệu đối tượng sống lâu.

## 4. Pipeline Thực thi: Khung Ngăn xếp Liền khối, PEP 659 & Copy-and-Patch JIT (PEP 744)

Bắt đầu từ sáng kiến *Faster CPython* (3.11–3.14), lõi máy ảo `ceval.c` đã thay đổi tận gốc so với CPython truyền thống:

1. **Khung thực thi không cấp phát heap (`_PyInterpreterFrame`)**: Trước 3.11, mỗi lời gọi hàm Python phải cấp phát một `PyFrameObject` đầy đủ trên heap. Hiện tại, CPython duy trì một vùng nhớ ngăn xếp khung liên tục riêng cho mỗi luồng (`_PyThreadState_PushFrame`), cấp phát frame chỉ bằng phép dịch con trỏ như call stack của C, và chỉ vật hóa `PyFrameObject` khi có debugger/exception traceback yêu cầu.
2. **Trình thông dịch Chuyên biệt hóa Thích nghi (Adaptive Specializing Interpreter — PEP 659)**: Mỗi lệnh bytecode đa hình (như `BINARY_OP`, `LOAD_ATTR`, `LOAD_GLOBAL`, `CALL`) được kèm theo các khe **Inline Cache** ngay trong luồng bytecode. Khi một lệnh chạy đủ số lần (warmup), CPython **tự ghi đè (quicken)** opcode đó ngay tại chỗ thành phiên bản chuyên biệt hóa — ví dụ `LOAD_ATTR` → `LOAD_ATTR_INSTANCE_VALUE` (đọc thẳng mảng giá trị nội tuyến bằng 1 phép kiểm tra version tag `tp_version_tag` + 1 chỉ số offset cố định thay vì tra từ điển!). Nếu kiểu dữ liệu thay đổi ở lần gọi sau (cache miss), lệnh tự thoái lui an toàn về dạng đa hình.
3. **Trình thông dịch Gọi Đuôi (Tail-Call Interpreter — Python 3.14)**: Khi biên dịch CPython bằng Clang 19+ hoặc MSVC mới, vòng lặp `switch` khổng lồ (hoặc computed goto) trong `ceval.c` được tách thành các hàm C nhỏ nối nhau bằng lệnh nhảy đuôi bắt buộc (`musttail`), giúp bộ dự đoán nhánh (branch predictor) của CPU hiện đại đạt độ chính xác cao hơn rõ rệt và tránh tràn thanh ghi (register spilling), mang lại mức tăng tốc miễn phí ~3–15% tùy workload.
4. **Tier-2 uops Optimizer & Experimental Copy-and-Patch JIT (PEP 744)**: Khi một vòng lặp vẫn đủ nóng sau khi đã chuyên biệt hóa ở Tier-1, CPython chiếu vết (project) chuỗi bytecode nóng thành biểu diễn trung gian cấp thấp gọi là **micro-ops (`uops`)**, thực hiện tối ưu hóa cục bộ (gộp kiểm tra kiểu lặp lại, hằng số hóa), rồi biên dịch sang mã máy bản địa bằng kỹ thuật **Copy-and-Patch**. Khác với V8 TurboFan hay JVM C2 cần nhúng cả trình biên dịch động nặng hàng chục MB vào runtime, CPython dùng **LLVM tại thời điểm build CPython** để biên dịch sẵn từng micro-op thành mẫu mã máy nhị phân (**stencil**) có lỗ trống tham số; lúc chạy thực tế, JIT chỉ việc `memcpy` các stencil nối tiếp nhau và vá (patch) hằng số/địa chỉ nhảy trực tiếp vào mã máy trong vài micro-giây!

```python
import dis

def saxpy_step(a: float, x: float, y: float) -> float:
    return a * x + y

# Kích hoạt warmup để PEP 659 thực hiện Adaptive Specialization tại runtime
for _ in range(200):
    saxpy_step(2.5, 3.0, 1.0)

# adaptive=True hiển thị opcode đã chuyên biệt hóa (BINARY_OP_MULTIPLY_FLOAT, BINARY_OP_ADD_FLOAT)
dis.dis(saxpy_step, adaptive=True, show_caches=True)
```

Dù Copy-and-Patch JIT trong Python 3.13/3.14 (bật bằng cờ build `--enable-experimental-jit` hoặc biến môi trường `PYTHON_JIT=1`) mới mang lại mức tăng tốc khiêm tốn (~5–15% trên benchmark tổng hợp) do chưa thực hiện unboxing toàn diện các đối tượng số và vẫn phải bảo toàn ngữ nghĩa đầy đủ của C-API tại mỗi điểm thoát (side-exit), nó thiết lập một nền tảng kiến trúc cực kỳ sạch, dễ bảo trì và không phụ thuộc LLVM lúc chạy cho lộ trình tối ưu hóa của các bản Python 3.15+ kế tiếp.
