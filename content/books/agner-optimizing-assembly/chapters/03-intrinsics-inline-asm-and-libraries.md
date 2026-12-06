# Chương 3: Compiler Intrinsics, Inline Assembly & Xây dựng Thư viện Hợp ngữ

Khi quyết định đưa tối ưu hóa cấp máy vào một dự án C/C++, bạn không nhất thiết phải lập tức mở trình hợp dịch NASM để viết nguyên một tệp `.asm` độc lập. Trong Chương 5, 6 và 7 của *Optimizing Subroutines in Assembly Language*, Agner Fog phân tích sâu **ba phương pháp kết hợp mã cấp thấp với C/C++** theo mức độ trừu tượng giảm dần: **(1) Compiler Intrinsics**, **(2) Inline Assembly**, và **(3) Module & Thư viện Hợp ngữ độc lập**. Chương này trình bày đầy đủ từng phương pháp, cơ chế hoạt động nội tại của trình biên dịch, cách viết phương thức lớp C++ an toàn đa luồng bằng Assembly, tổ chức hệ thống build, và bức tranh công cụ tối ưu hóa hiện đại năm 2026.

---

## 3.1. Compiler Intrinsics trong C/C++ — Khuyến nghị số 1 của Agner Fog

**Compiler Intrinsics (Hàm nội tại của trình biên dịch)** là các hàm C/C++ đặc biệt ánh xạ gần như **1-đối-1 xuống từng lệnh máy cụ thể** (ví dụ `_mm256_add_ps` ánh xạ xuống lệnh `VADDPS` trên thanh ghi `YMM`). Thay vì gọi một hàm thư viện thực sự, trình biên dịch nhận diện trực tiếp lời gọi intrinsic và phát sinh đúng mã máy tương ứng ngay tại chỗ. Agner Fog gọi đây là **"hợp ngữ bậc cao" (high-level assembly)** — và khuyến nghị luôn ưu tiên Intrinsics (hoặc thư viện bọc chúng như *Vector Class Library — VCL*) trước khi đụng tay viết Assembly thuần.

### Tại sao Agner Fog khuyến nghị Intrinsics trước Assembly thuần?

So sánh trực tiếp với hợp ngữ viết tay, Compiler Intrinsics mang lại 10 lợi thế áp đảo (Chương 5):

1. **Không cần học cú pháp hợp ngữ phân mảnh**: Viết hoàn toàn bằng cú pháp C/C++ chuẩn, tương thích trên cả bốn trình biên dịch lớn (MSVC, GCC, Clang và Intel C++).
2. **Tích hợp liền mạch với cấu trúc C/C++**: Dùng trực tiếp `if/else`, vòng lặp `for`, `template`, `class` và nạp chồng toán tử (`operator+`, `operator*`).
3. **Trình biên dịch tự xử lý toàn bộ ABI**: Không lo sai thanh ghi tham số giữa Windows x64 và Linux x64, không lo căn chỉnh stack 16-byte, Shadow Space hay lưu/khôi phục thanh ghi callee-saved (`RBX`, `XMM6–15`).
4. **Tính di động cao trên toàn hệ sinh thái x86/x86-64**: Một đoạn mã C++ dùng `<immintrin.h>` biên dịch sạch cho cả Windows, Linux và macOS ở cả 32-bit lẫn 64-bit.
5. **Tự động cấp phát và tràn thanh ghi (Register Allocation & Spilling)**: Lập trình viên làm việc với biến có tên thay vì tự ghi nhớ thanh ghi `YMM0–YMM15` nào đang bận.
6. **Xóa bỏ lệnh `MOV` thừa khi nội tuyến hóa (Inlining)**: Khi một hàm hoặc toán tử dùng intrinsics được inline vào nhiều vị trí khác nhau, mỗi vị trí được cấp phát bộ thanh ghi phù hợp nhất với ngữ cảnh xung quanh — trong khi hàm Assembly rời luôn ép tham số vào một tập thanh ghi cố định (`RCX`/`RDI`, `XMM0`).
7. **Kế thừa toàn bộ bộ tối ưu hóa của trình biên dịch**: GCC và Clang vẫn áp dụng tối ưu hóa biểu thức con chung (CSE), đưa mã bất biến ra khỏi vòng lặp (LICM), lan truyền hằng số và lập lịch lệnh (instruction scheduling) xung quanh các lệnh intrinsic.
8. **Dễ nâng cấp thành lớp Vector trực quan**: Thay vì viết `_mm_add_ps(a, _mm_mul_ps(b, c))`, ta có thể bọc trong một lớp C++ (`Vec4f`) để viết tự nhiên như `a + b * c` mà mã máy sinh ra hoàn toàn giống hệt.

### Những giới hạn & Cạm bẫy cần cảnh giác với Intrinsics

- **Không phải 100% lệnh máy đều có intrinsic**: Một số thao tác điều khiển luồng đặc thù hoặc đọc trực tiếp cờ `CF`/`OF` trong phép toán đa độ chính xác (multi-precision arithmetic) đôi khi khó diễn đạt tối ưu bằng intrinsic (dù hiện đã có `_addcarry_u64` / `_subborrow_u64`).
- **Cú pháp dài dòng, khó đọc** nếu không bọc lớp: Các tên kiểu `_mm512_maskz_fmaddsub_pd` rất khó nhớ nếu không tra cứu *Intel Intrinsics Guide*.
- **Trình biên dịch có thể sinh mã kém hơn ý đồ**: Đôi khi trình biên dịch không lan truyền được hằng số qua intrinsic hoặc sinh thêm lệnh `MOV`/spill thừa. Quy tắc vàng là **luôn kiểm tra mã Assembly sinh ra** bằng disassembly để chắc chắn trình biên dịch thực thi đúng chiến lược của bạn.
- **Bẫy trộn lẫn `__m128` và `__m256` (AVX-SSE Transition Penalty)**: Khi một module biên dịch với cờ AVX (`/arch:AVX2` hoặc `-mavx2`) chuyển quyền điều khiển sang mã không biên dịch bằng AVX (lệnh SSE cũ không có tiền tố VEX), nửa cao của thanh ghi `YMM` chưa được dọn sẽ gây độ trễ phạt rất lớn trên nhiều đời CPU Intel. Hãy gọi **`_mm256_zeroupper()`** trước ranh giới chuyển đổi nếu trình biên dịch không tự chèn.

### Ba nhóm Compiler Intrinsics trọng yếu

Để sử dụng hầu hết intrinsics trên x86-64, chỉ cần nạp tệp tiêu đề tổng hợp **`<immintrin.h>`** (trên MSVC bổ sung `<intrin.h>` cho một số lệnh hệ thống; trên GCC/Clang có thêm `<x86intrin.h>`).

#### 1. Nhóm Lệnh Hệ thống & Điều khiển Phần cứng (Chương 5.1)
Loại bỏ gần như hoàn toàn nhu cầu viết hợp ngữ thuần trong trình điều khiển thiết bị (device drivers) và nhân hệ điều hành:
- **Đọc/ghi thanh ghi hệ thống & bộ đếm hiệu năng**: `__rdtsc()`, `__rdtscp()`, `__readpmc()`, `__readmsr()` / `__writemsr()`, `__readcr0()`..`__readcr8()`, `__writecr0()`..`__writecr8()`, `_mm_getcsr()` / `_mm_setcsr()` (thanh ghi `MXCSR`), `__getcallerseflags()`.
- **Cổng I/O phần cứng**: `__inbyte`, `__inword`, `__indword`, `__outbyte`, `__outword`, `__outdword`.
- **Thao tác nguyên tử (Atomic)**: `_InterlockedExchange`, `_InterlockedCompareExchange` (ngày nay ưu tiên `std::atomic` chuẩn C++11+).
- **Truy cập đoạn `FS` / `GS` (TLS/TEB)**: `__readfsbyte`, `__readgsqword`, `__writegsqword`...
- **Điều khiển Cache & Rào cản Bộ nhớ**: `_mm_prefetch` (nạp trước dòng cache), `_mm_stream_si32` / `_mm_stream_si128` / `_mm_stream_si256` (ghi non-temporal đi thẳng ra RAM tránh làm ô nhiễm cache), `_mm_sfence()`, `_mm_lfence()`, `_mm_mfence()`, `_ReadBarrier` / `_WriteBarrier` / `_ReadWriteBarrier`.
- **Khác**: `__cpuid` / `__cpuidex` (kiểm tra tính năng CPU lúc chạy), `__debugbreak`, `_disable` / `_enable` (tắt/bật ngắt `CLI`/`STI` trong Ring 0).

#### 2. Nhóm Lệnh Đặc biệt Không có trong C/C++ Chuẩn (Chương 5.2)
Rất nhiều lệnh phần cứng một chu kỳ không có toán tử tương ứng trong C/C++ cổ điển, nhưng lại cực kỳ quan trọng trong nén dữ liệu, bảng băm, xử lý bit và mật mã học:

| Lệnh máy x86-64 | Intrinsic (`<immintrin.h>` / `<intrin.h>`) | Công dụng chính |
| :--- | :--- | :--- |
| `ROL` / `ROR` | `_rotl`, `_rotr`, `_rotl64`, `_rotr64` | Xoay vòng bit (hàm băm, mật mã khối) |
| `BSF` / `BSR` | `_BitScanForward`, `_BitScanReverse` | Tìm vị trí bit 1 thấp nhất / cao nhất (lưu ý undefined nếu đầu vào = 0) |
| `LZCNT` / `TZCNT` | `_lzcnt_u64`, `_tzcnt_u64` *(BMI1/ABM)* | Đếm số bit 0 ở đầu / cuối — an toàn ngay cả khi đầu vào bằng 0 (trả về 64) |
| `POPCNT` | `_mm_popcnt_u64` *(hoặc `__builtin_popcountll`)* | Đếm tổng số bit 1 trong từ 64-bit (Hamming weight) trong 1 lệnh phần cứng |
| `PEXT` / `PDEP` | `_pext_u64`, `_pdep_u64` *(BMI2)* | Trích xuất / rải bit song song theo mặt nạ (cờ vua bitboard, mã hóa Morton/Z-order) |
| `AESENC` / `AESDEC` | `_mm_aesenc_si128`, `_mm_aeskeygenassist_si128` | Tăng tốc phần cứng một vòng mã hóa **AES-NI** (nhanh hơn hàng chục lần so với bảng tra phần mềm và chống tấn công kênh kề cache-timing!) |
| `PCLMULQDQ` | `_mm_clmulepi64_si128` | Nhân đa thức không nhớ (carry-less multiply) cho **AES-GCM (GHASH)** và **CRC32** |

#### 3. Nhóm Lệnh Vector SIMD (`__m128`, `__m256`, `__m512` — Chương 5.3)
Minh họa kết hợp AVX2 + FMA và minh họa cách bọc thành lớp Vector gọn gàng trong C++:

```cpp
// Ví dụ thực chiến: Tính tích vô hướng 2 mảng float bằng AVX2 + FMA (<immintrin.h>)
// và kiểm đếm bit bằng POPCNT/LZCNT
#include <immintrin.h>
#include <cstddef>
#include <cstdint>

float dot_product_avx2(const float* __restrict a, const float* __restrict b, size_t n) {
    __m256 acc0 = _mm256_setzero_ps();  // Hai bộ tích lũy độc lập để che độ trễ FMA (4-5 chu kỳ)
    __m256 acc1 = _mm256_setzero_ps();
    size_t i = 0;

    // Xử lý 16 float (2 thanh ghi YMM) mỗi vòng lặp
    for (; i + 16 <= n; i += 16) {
        __m256 va0 = _mm256_loadu_ps(a + i);
        __m256 vb0 = _mm256_loadu_ps(b + i);
        __m256 va1 = _mm256_loadu_ps(a + i + 8);
        __m256 vb1 = _mm256_loadu_ps(b + i + 8);
        acc0 = _mm256_fmadd_ps(va0, vb0, acc0); // VFMADD231PS ymm, ymm, ymm
        acc1 = _mm256_fmadd_ps(va1, vb1, acc1);
    }

    acc0 = _mm256_add_ps(acc0, acc1);
    // Cộng ngang 8 làn float trong YMM -> XMM -> scalar:
    __m128 hi  = _mm256_extractf128_ps(acc0, 1);
    __m128 lo  = _mm256_castps256_ps128(acc0);
    __m128 sum = _mm_add_ps(lo, hi);
    sum = _mm_add_ps(sum, _mm_movehl_ps(sum, sum));
    sum = _mm_add_ss(sum, _mm_shuffle_ps(sum, sum, 1));

    float result = _mm_cvtss_f32(sum);
    for (; i < n; ++i) {
        result += a[i] * b[i];          // Xử lý phần đuôi còn dư (< 16 phần tử)
    }
    return result;                      // Trình biên dịch tự phát VZEROUPPER nếu cần
}

// Bọc thành Vector Class đơn giản kiểu VCL của Agner Fog:
struct Vec8f {
    __m256 v;
    Vec8f(__m256 x) : v(x) {}
    friend Vec8f operator+(Vec8f a, Vec8f b) { return _mm256_add_ps(a.v, b.v); }
    friend Vec8f operator*(Vec8f a, Vec8f b) { return _mm256_mul_ps(a.v, b.v); }
};
```

---

## 3.2. Hợp ngữ Nội tuyến (Inline Assembly): MASM Style vs GNU Extended Assembly

**Inline Assembly** nhúng trực tiếp các câu lệnh hợp ngữ vào giữa thân hàm C/C++ bằng từ khóa `asm`, `_asm`, `__asm` hoặc `__asm__`.

- **Ưu điểm**: Toàn quyền dùng mọi lệnh máy (kể cả lệnh chưa có intrinsic), mã sinh ra chính xác từng lệnh bạn viết, truy cập được biến/biểu tượng C++, trình biên dịch vẫn lo phần gọi hàm, trang trí tên, lưu thanh ghi callee-saved và có thể **inline** cả hàm chứa khối asm.
- **Nhược điểm**: Cú pháp phân mảnh hoàn toàn giữa các trình biên dịch; trình biên dịch coi khối inline asm như một **"hộp đen" (black box)** nên không thể tối ưu hóa xuyên qua nó (không CSE, không lập lịch lại lệnh bên trong); khó kiểm soát prolog/epilog; không định nghĩa được dữ liệu hay macro phức tạp; nguy cơ trộn lệnh VEX và non-VEX gây phạt hiệu năng; và đặc biệt **trình biên dịch Microsoft Visual C++ (MSVC) 64-bit hoàn toàn KHÔNG hỗ trợ inline assembly!**

### Đối chiếu Inline Assembly Kiểu MASM (MSVC 32-bit / Intel C++) và Kiểu GNU (GCC / Clang)

| Tiêu chí | MASM-Style Inline Assembly (`__asm { ... }`) | GNU Extended Inline Assembly (`asm volatile (...)`) |
| :--- | :--- | :--- |
| **Trình biên dịch hỗ trợ** | MSVC **16/32-bit ONLY** *(bị loại bỏ hoàn toàn trên MSVC x64!)*; Intel C++ Compiler (kèm cờ `-use-msasm` trên Linux) | **GCC**, **Clang** (kể cả Clang trên Windows), Intel ICX/ICC — hỗ trợ đầy đủ cả **32-bit và 64-bit** |
| **Cơ chế xử lý** | Trình biên dịch tự phân tích (parse) một tập con cú pháp MASM mà không gọi trình hợp dịch ngoài | Truyền chuỗi văn bản thẳng qua backend tới **GNU Assembler (`as`)** — hỗ trợ mọi lệnh, tiền tố và chỉ thị assembler |
| **Cú pháp mặc định** | Intel (`op dst, src`) | AT&T (`op src, dst`, `%%reg`, `$imm`), có thể chuyển sang Intel bằng `.intel_syntax noprefix` |
| **Truy cập biến C++** | Gõ thẳng tên biến (`mov eax, n`), nhưng **ép biến đang ở thanh ghi bị spill ra bộ nhớ RAM!** | Qua danh sách ràng buộc toán hạng (`: outputs : inputs : clobbers`) — cho phép giữ biến ngay trong thanh ghi mà **không spill**! |
| **Bảo toàn thanh ghi** | Trình biên dịch tự quét khối `__asm` để biết thanh ghi nào bị sửa | Lập trình viên **bắt buộc khai báo tường minh** mọi thanh ghi bị sửa trong danh sách *clobbers* (quên khai báo = lỗi hỏng dữ liệu âm thầm!) |

### Inline Assembly Kiểu MASM (Chương 6.1)

Để minh họa cú pháp, Agner Fog xét thuật toán lũy thừa nhị phân `double ipow(double x, int n)` (Ví dụ 6.1a–d) và phương thức tính tổng mảng trong lớp `MyList::Sum()` (Ví dụ 6.2a–b):

```cpp
// Ví dụ 6.1c: Inline Assembly kiểu MASM (32-bit MSVC / Intel C++)
// Độc lập với quy ước trả về nhờ lưu vào biến tạm 'result'
double ipow(double x, int n) {
    double result;
    __asm {
        mov  eax, n             // Truy cập trực tiếp tham số C++ (ép đọc từ stack)
        cdq                     // Nhân bản bit dấu của eax sang toàn bộ edx (0 hoặc -1)
        xor  eax, edx           // Đảo bit nếu n < 0
        sub  eax, edx           // Cộng 1 nếu n < 0 => eax = abs(n) không cần nhánh nhảy!
        fld1                    // st(0) = 1.0
        jz   L9                 // Nếu n == 0, xong ngay
        fld  qword ptr x        // st(0) = x, st(1) = 1.0
        jmp  L2
    L1: fmul st(0), st(0)       // x = x * x
    L2: shr  eax, 1             // Dịch bit thấp nhất vào cờ Carry (CF)
        jnc  L1                 // Nếu bit == 0, bỏ qua phép nhân
        fmul st(1), st(0)       // Nhân dồn vào st(1)
        jnz  L1                 // Tiếp tục cho tới khi abs(n) == 0
        fstp st(0)              // Bỏ x trên đỉnh ngăn xếp x87
        test edx, edx           // Kiểm tra dấu ban đầu của n
        jns  L9                 // Nếu n >= 0, xong
        fld1                    // st(0) = 1.0, st(1) = x^|n|
        fdivr                   // st(0) = 1.0 / st(1)
    L9: fstp qword ptr result   // Ghi kết quả ra biến C++ (compiler tự xử lý lệnh return)
    }
    return result;
}
```

> **Các lưu ý quan trọng với MASM-style inline asm**:
> - **Vì sao MSVC x64 khai tử `__asm`?** Trên Windows x64, mọi thay đổi trên stack và thanh ghi non-volatile phải khớp tuyệt đối với bảng unwind ngoại lệ `.pdata`/`.xdata` mà trình biên dịch sinh ra; cho phép chèn khối `__asm` tự do sẽ phá vỡ khả năng phân tích stack frame và cản trở trình tối ưu hóa toàn cục. Microsoft yêu cầu chuyển sang dùng Intrinsics (`<intrin.h>`, `<immintrin.h>`) hoặc tách ra tệp `.asm` biên dịch bằng `ml64`/NASM.
> - **Truy cập thành viên `class`/`struct` (Ví dụ 6.2b)**: Trong 32-bit MSVC, nạp con trỏ `this` (`mov ecx, this`) rồi dùng toán tử dấu chấm `[ecx].length` hoặc `[ecx].buffer[edx*4]`. Không có kiểm tra `private`/`protected`, và nếu hai lớp có cùng tên thành viên thì inline asm không có chỉ thị `assume` để phân giải nhập nhằng.
> - **`__declspec(naked)`**: Bỏ hoàn toàn prolog/epilog tự sinh của trình biên dịch; lập trình viên tự chịu trách nhiệm lưu thanh ghi và viết lệnh `ret`, nhưng hàm `naked` sẽ không thể inline.
> - **Chèn opcode thô & lời gọi hàm**: Dùng `_emit 0x90` thay cho `DB`; Agner Fog khuyên **thoát khỏi khối `__asm`** rồi dùng cú pháp C++ để gọi hàm khác thay vì `call` thủ công bên trong `__asm`.

### GNU Extended Inline Assembly trên GCC & Clang (Chương 6.2)

Trên GCC và Clang, cú pháp mở rộng (Extended Inline Assembly) có cấu trúc 4 phần ngăn cách bởi dấu hai chấm `:`:

```c
__asm__ __volatile__ (
    "mẫu lệnh hợp ngữ (assembly template)"
    : /* 1. Danh sách toán hạng ĐẦU RA (Output operands)  */
    : /* 2. Danh sách toán hạng ĐẦU VÀO (Input operands)  */
    : /* 3. Danh sách bị ghi đè (Clobbered registers/mem) */
);
```

Hãy quan sát hàm `ipow` được dịch sang GNU Extended Inline Assembly ở cả hai chế độ **AT&T syntax (Ví dụ 6.1e)** và **Intel syntax (Ví dụ 6.1f)**, lưu ý kỹ cách dùng **nhãn cục bộ số học (`1:`, `2:`, `9:`)**:

```cpp
// Ví dụ 6.1e: GNU Extended Inline Assembly — Cú pháp AT&T (GCC / Clang)
double ipow_att(double x, int n) {
    double y;
    __asm__ (
        "cltd                  \n" // Tương đương CDQ trong cú pháp Intel
        "xorl %%edx, %%eax     \n" // AT&T: nguồn trước, đích sau; thanh ghi dùng %%
        "subl %%edx, %%eax     \n"
        "fld1                  \n"
        "jz   9f               \n" // 9f = nhảy TỚI (forward) nhãn cục bộ 9: gần nhất
        "fldl %[xx]            \n" // Thay thế bằng toán hạng đặt tên [xx]
        "jmp  2f               \n"
        "1:                    \n" // Nhãn cục bộ số học: an toàn khi hàm bị inline nhiều lần!
        "fmul %%st(0), %%st(0) \n"
        "2:                    \n"
        "shrl $1, %%eax        \n" // Hằng số có tiền tố $
        "jnc  1b               \n" // 1b = nhảy LÙI (backward) nhãn cục bộ 1: gần nhất
        "fmul %%st(0), %%st(1) \n"
        "jnz  1b               \n"
        "fstp %%st(0)          \n"
        "testl %%edx, %%edx    \n"
        "jns  9f               \n"
        "fld1                  \n"
        "fdivp %%st(0), %%st(1)\n"
        "9:                    \n"
        : "=t" (y)                 // Output: đỉnh ngăn xếp x87 st(0) -> biến y
        : [xx] "m" (x), "a" (n)    // Input:  x ở bộ nhớ (%[xx]), n nạp sẵn vào EAX ("a")
        : "edx", "st(1)", "cc"     // Clobbers: edx, st(1) và cờ điều kiện (cc) bị ghi đè
    );
    return y;
}
```

> **Tại sao PHẢI dùng nhãn cục bộ số học (`1:`, `1b`, `9f`) thay vì `L1:`?**
> Nếu trình biên dịch **inline** hàm `ipow_att` vào 3 chỗ khác nhau trong cùng tệp `.cpp`, nhãn toàn cục `L1:` sẽ xuất hiện 3 lần trong tệp hợp ngữ trung gian và GNU Assembler sẽ lập tức báo lỗi trùng nhãn (*symbol already defined*)! Ngược lại, nhãn số học (`1:`..`9:`) cùng hậu tố nhảy `b` (backward) / `f` (forward) cho phép trùng số thoải mái trong cùng tệp (hoặc dùng `%=` để trình biên dịch chèn số định danh duy nhất cho mỗi bản sao inline).

Nếu muốn viết bằng cú pháp Intel bên trong GCC/Clang, có thể dùng cặp chỉ thị `.intel_syntax noprefix` ... `.att_syntax prefix` như Ví dụ 6.1f của Agner Fog (nhớ chuyển tạm về `.att_syntax prefix` cho những dòng có tham chiếu bộ nhớ `%[xx]` nếu không biên dịch toàn tệp với cờ `-masm=intel`, và luôn khôi phục `.att_syntax prefix` trước khi kết thúc chuỗi asm để không làm hỏng phần mã GCC sinh phía sau!).

### Bảng Tra cứu Ràng buộc Toán hạng (Operand Constraints) & Clobbers trong GCC/Clang

| Ký hiệu ràng buộc / Clobber | Ý nghĩa trên x86-64 |
| :--- | :--- |
| **`"r"`** | Bất kỳ thanh ghi đa dụng (GPR) nào mà trình biên dịch chọn |
| **`"m"`** | Toán hạng nằm trực tiếp trong bộ nhớ RAM (địa chỉ tùy chọn) |
| **`"i"` / `"n"`** | Hằng số nguyên tức thì biết lúc biên dịch |
| **`"x"`** | Thanh ghi vector SSE/AVX (`XMM0–15` / `YMM0–15`; dùng `"v"` cho cả `ZMM16–31` trên AVX-512) |
| **`"a"`, `"b"`, `"c"`, `"d"`, `"S"`, `"D"`** | Ép vào đúng thanh ghi cố định: `RAX`, `RBX`, `RCX`, `RDX`, `RSI`, `RDI` |
| **`"t"` / `"u"`** | Thanh ghi đỉnh x87 `ST(0)` / thanh ghi thứ hai `ST(1)` |
| **`"="`** *(modifier)* | Toán hạng **chỉ ghi** (write-only output — giá trị cũ trước khối asm bị hủy) |
| **`"+"`** *(modifier)* | Toán hạng **đọc và ghi** (read-write — vừa là đầu vào vừa là đầu ra) |
| **`"&"`** *(earlyclobber)* | Đánh dấu thanh ghi output **bị ghi đè trước khi toàn bộ input được đọc xong** (viết `"=&r"`) |
| **`"memory"`** *(clobber)* | **Rào cản bộ nhớ (Compiler Memory Barrier)**: báo rằng khối asm đọc/ghi bộ nhớ ngoài các toán hạng đã liệt kê |
| **`"cc"`** *(clobber)* | Thông báo thanh ghi cờ `RFLAGS` bị thay đổi (mặc định ngầm hiểu trên x86 GCC, nhưng nên ghi rõ) |
| **`volatile`** *(qualifier)* | Cấm trình biên dịch xóa bỏ khối asm (ngay cả khi không có output) hoặc di chuyển nó ra khỏi vòng lặp |

:::concept Giải phẫu Bẫy Earlyclobber ("=&r") và Rào cản Bộ nhớ ("memory") trong GNU Inline Assembly
Hai lỗi tinh vi và khó gỡ nhất khi viết GNU Extended Inline Assembly đều xuất phát từ việc hiểu sai **giả định của trình biên dịch về vòng đời toán hạng**:

**1. Bẫy thiếu Earlyclobber (`"=&r"` vs `"=r"`)**

Theo mặc định, GCC/Clang giả định rằng khối inline asm sẽ **đọc hết toàn bộ toán hạng input trước**, rồi sau đó mới **ghi vào toán hạng output**. Nhờ giả định này, để tiết kiệm thanh ghi, trình biên dịch được phép **cấp chung cùng một thanh ghi vật lý cho cả một biến input lẫn một biến output**!

Xét đoạn mã sai kinh điển muốn tính `out = a * 2 + b`:
```c
// SAI: Thiếu dấu '&' (earlyclobber) trên toán hạng output 'out'!
uint64_t out;
asm (
    "lea (%[a], %[a], 1), %[out] \n"  // Bước 1: GHI đè vào %[out]
    "add %[b], %[out]            \n"  // Bước 2: ĐỌC %[b] — NHƯNG nếu compiler gán %[out] == %[b] (cùng RAX)
                                      // thì Bước 1 ĐÃ PHÁ HỦY giá trị gốc của b trước khi Bước 2 chạy!
    : [out] "=r" (out)                // <-- LỖI! Phải sửa thành "=&r" (out)
    : [a] "r" (a), [b] "r" (b)
    : "cc"
);
```
Ở mức tối ưu `-O0`, lỗi này thường ẩn mình; lên `-O2`/`-O3`, bộ cấp phát thanh ghi thấy `b` không còn dùng sau khối asm nên vui vẻ gán `out` và `b` chung vào `RAX` — kết quả trả về thành `4 * a` thay vì `2 * a + b`! Thêm dấu **`&`** thành **`[out] "=&r" (out)`** cấm tuyệt đối trình biên dịch gán chung thanh ghi output với bất kỳ thanh ghi input nào.

**2. Cơ chế của Rào cản Bộ nhớ `"memory"`**

Giả sử bạn truyền một con trỏ `int* ptr` vào khối asm qua ràng buộc `"r" (ptr)` và bên trong asm bạn ghi dữ liệu vào `[ptr]` (ví dụ lệnh `mov dword ptr [rdi], 42`). Trình biên dịch **chỉ thấy bạn đọc giá trị con trỏ `ptr`**, chứ không hề biết bạn đã thay đổi nội dung bộ nhớ tại địa chỉ mà `ptr` trỏ tới! Do đó, trình biên dịch hoàn toàn có quyền giữ bản sao cũ của `*ptr` trong một thanh ghi trước khối asm và tiếp tục dùng bản sao cũ đó sau khối asm (gây lỗi đọc dữ liệu cũ — stale read).

Khai báo **`"memory"`** trong danh sách clobber ép trình biên dịch thực hiện hai hành động:
1. **Đẩy (flush)** mọi biến nằm trong bộ nhớ đang cache tạm ở thanh ghi xuống RAM **trước** khối asm.
2. **Vô hiệu hóa (reload)** mọi bản sao thanh ghi của biến bộ nhớ **sau** khối asm, đồng thời cấm đảo thứ tự lệnh đọc/ghi bộ nhớ vượt qua ranh giới khối asm. *(Lưu ý: `"memory"` chỉ là rào cản ở tầng trình biên dịch — compiler barrier — không phát sinh lệnh phần cứng `MFENCE` cho CPU!)*
:::

---

## 3.3. Xây dựng và Liên kết Thư viện Hợp ngữ Độc lập (Chương 7)

Khi cần quyền kiểm soát tuyệt đối — tùy biến prolog/epilog, kiểm soát căn chỉnh dữ liệu từng byte, tạo hàm nhiều điểm vào, dùng hệ thống macro sinh mã (metaprogramming), hoặc viết mã tương thích nhiều trình biên dịch — ta chuyển sang dùng **trình hợp dịch độc lập (standalone assembler)** như NASM.

### Quy trình Vàng của Agner Fog khi tạo Module Assembly

Đừng bao giờ viết tay từ trang giấy trắng:
1. Viết toàn bộ thuật toán bằng C/C++ và tối ưu tối đa ở tầng C++.
2. Cô lập đúng hàm nóng ra một tệp nguồn riêng.
3. Yêu cầu trình biên dịch C++ dịch tệp đó ra hợp ngữ với mức tối ưu cao nhất (`g++ -O3 -S -masm=intel hot.cpp` hoặc `clang++ -O3 -S -mllvm --x86-asm-syntax=intel hot.cpp` hoặc `cl /O2 /FAs hot.cpp`).
4. **Dùng chính mã Assembly trình biên dịch sinh ra làm bộ khung chuẩn ABI**, đọc phân tích từng vòng lặp: nếu trình biên dịch đã sinh mã tối ưu thì dừng lại; chỉ viết tay/chỉnh sửa hợp ngữ ở những đoạn trình biên dịch xử lý vụng về.

### Thư viện Liên kết Tĩnh (`.lib` / `.a`) vs Thư viện Liên kết Động (`.dll` / `.so`)

Thay vì để rải rác nhiều tệp `.obj`/`.o`, Agner Fog khuyến nghị đóng gói các module hợp ngữ tái sử dụng thành **thư viện hàm** kèm tệp tiêu đề `.h` (chứa các nguyên mẫu `extern "C"`):

| Tiêu chí | Thư viện Tĩnh — Static Library (`.lib` / `.a`) | Thư viện Động — Dynamic Library (`.dll` / `.so`) |
| :--- | :--- | :--- |
| **Công cụ đóng gói** | Windows: `lib.exe /out:mylib.lib f1.obj f2.obj`<br>Linux/macOS: `ar rcs libmylib.a f1.o f2.o` | Windows: `link.exe /DLL` (cần hàm `DllMain`/`DllEntry` trả về 1 + tệp `.def`)<br>Linux/macOS: `ld -shared` / `gcc -shared -fPIC` |
| **Cơ chế nạp & kích thước** | Linker chỉ nhặt **đúng những tệp `.obj`/`.o` thực sự được gọi** chép thẳng vào tệp thực thi | Nạp **toàn bộ** thư viện vào bộ nhớ lúc chạy; một bản sao mã dùng chung cho nhiều tiến trình |
| **Hiệu năng lời gọi** | **Nhanh nhất**: gọi trực tiếp `CALL rel32`, tính cục bộ I-cache tối ưu | **Chậm hơn**: tốn chi phí nạp lúc khởi động + nhảy gián tiếp qua `IAT` (Windows) hoặc `PLT`/`GOT` (ELF `.so` do *symbol interposition*) |
| **Khả năng gọi đa ngôn ngữ** | Chủ yếu C/C++/Rust cùng hệ sinh thái linker | Gọi được từ hầu hết ngôn ngữ (C#/.NET, Python, Java JNI/JNA, Delphi...) |
| **Phân phối & Cập nhật** | Khép kín trong 1 tệp thực thi duy nhất, không lo xung đột phiên bản | Cập nhật độc lập không cần biên dịch lại ứng dụng, nhưng phải phân phối kèm tệp và dễ gặp "DLL Hell" |

> **Thư viện dạng mã nguồn (Header-only) & Chiến lược "Vectorize cả Vòng lặp" (Chương 7.4)**: Vì thư viện nhị phân rời chặn mất cơ hội inlining và tối ưu liên thủ tục (LTO/WPO), nếu các hàm của bạn nhỏ (chỉ vài chục chu kỳ), hãy cung cấp ở dạng tệp tiêu đề C++ (`static inline` + intrinsics). Ngược lại, nếu phải đóng gói nhị phân bằng Assembly thuần, hãy áp dụng chiến lược của **Intel MKL**: **đưa toàn bộ vòng lặp trong cùng vào hàm thư viện** (nhận mảng `N` phần tử `v_log(const double* in, double* out, size_t n)` thay vì gọi hàm `log(x)` đơn lẻ `N` lần từ vòng lặp C++), nhờ đó chi phí `CALL`/`RET` được khấu hao trên hàng nghìn phần tử.

### Viết Phương thức Lớp C++ bằng Assembly (Chương 7.5)

Ở tầng mã máy, một lớp (`class`) C++ chẳng qua là một cấu trúc (`struct`) trong bộ nhớ, còn phương thức thành viên không tĩnh (non-static member function) chỉ là một hàm bình thường nhận thêm **con trỏ ẩn `this` làm tham số đầu tiên**:
- Trên **Windows x64**: `this` nằm trong **`RCX`** *(trên Windows 32-bit MSVC `__thiscall`: `ECX`)*.
- Trên **System V AMD64 (Linux/BSD/macOS)**: `this` nằm trong **`RDI`**.

Vì C++ không cho phép viết `extern "C"` trực tiếp lên phương thức lớp, ta có hai cách triển khai:
1. **Cách 1 — Dùng tên đã trang trí (Mangled Name — Ví dụ 7.1a)**: Đặt nhãn hàm Assembly khớp chính xác tên mangled (như `?Sum@MyList@@QEAAHXZ` cho MSVC x64 hoặc `_ZN6MyList3SumEv` cho GCC/Clang). Nhược điểm: khóa chết vào một trình biên dịch duy nhất.
2. **Cách 2 — Dùng hàm `friend` khai báo `extern "C"` + Wrapper `inline` (Khuyến nghị của Agner Fog — Ví dụ 7.1b)**: Hoàn toàn di động, zero-overhead vì trình biên dịch inline thẳng lời gọi `MyList::Sum()` thành lời gọi trực tiếp `MyList_Sum(this)`!

```cpp
// Ví dụ 7.1b (mở rộng 64-bit): Giao diện C++ sạch, không phụ thuộc Name Mangling
#pragma once

class MyList;                                   // Khai báo trước (forward declaration)
extern "C" int MyList_Sum(const MyList* self);  // Nguyên mẫu hàm Assembly không mangling

class MyList {
protected:
    int length;          // Offset 0  (4 byte)
    int buffer[100];     // Offset 4  (400 byte)
public:
    MyList() : length(0) {}
    void AddItem(int item) {
        if (length < 100) buffer[length++] = item;
    }

    friend int MyList_Sum(const MyList* self);  // Cấp quyền truy cập thành viên protected/private
    inline int Sum() const {                    // Trình biên dịch thay thế tại chỗ => 0 overhead!
        return MyList_Sum(this);
    }
};
```

```nasm
; Cài đặt Assembly x86-64 cho MyList_Sum (tương thích cả Windows x64 và Linux x64)
default rel

; Ánh xạ bố cục lớp MyList bằng chỉ thị struc của NASM (khớp tuyệt đối offset C++):
struc MyList
    .length: resd 1         ; Offset 0: int length
    .buffer: resd 100       ; Offset 4: int buffer[100]
endstruc

%ifidn __OUTPUT_FORMAT__, win64
    %define THIS_REG rcx
    global MyList_Sum
%elifidn __OUTPUT_FORMAT__, macho64
    %define THIS_REG rdi
    global _MyList_Sum
%else
    %define THIS_REG rdi
    global MyList_Sum:function
%endif

section .text
align 16

%ifidn __OUTPUT_FORMAT__, macho64
_MyList_Sum:
%else
MyList_Sum:
%endif
    ; Đầu vào: THIS_REG (RCX trên Win64, RDI trên SysV) = con trỏ 'this'
    ; Đầu ra:  EAX = tổng các phần tử trong buffer[0 .. length-1]
    xor  eax, eax                               ; sum = 0
    mov  edx, dword [THIS_REG + MyList.length]  ; edx = this->length
    test edx, edx
    jle  .done                                  ; Nếu length <= 0, trả về 0 ngay

    xor  r8d, r8d                               ; i = 0 (32-bit zero-extend sạch toàn bộ R8)
align 16
.loop:
    add  eax, dword [THIS_REG + MyList.buffer + r8*4] ; sum += this->buffer[i]
    add  r8d, 1                                       ; i++
    cmp  r8d, edx                                     ; i < length?
    jb   .loop
.done:
    ret
```

### Đảm bảo An toàn Đa luồng — Thread-Safety (Chương 7.6)

Mọi thư viện tối ưu hóa hiệu năng cao bắt buộc phải **an toàn đa luồng (thread-safe / reentrant)** để khai thác trọn vẹn các CPU đa nhân:

- **Dữ liệu An toàn tự nhiên**:
  - **Hằng số chỉ đọc** (bảng tra, hệ số đa thức đặt trong `.rodata`): Nhiều luồng đọc đồng thời không hề gây tranh chấp (và chia sẻ cực tốt trong L1/L2 cache).
  - **Biến cục bộ trên Stack**: Mỗi luồng sở hữu một vùng ngăn xếp (`RSP`) hoàn toàn riêng biệt.
- **Kẻ thù số 1 — Biến tĩnh có thể ghi (`.data` / `.bss`)**: Nếu một hàm Assembly lưu trạng thái trung gian (như hạt giống bộ sinh số ngẫu nhiên PRNG, bộ đệm vòng...) vào biến tĩnh toàn cục, hai luồng chạy song song sẽ lập tức gây tranh đoạt dữ liệu (*data race*) và hiện tượng **chia sẻ giả dòng cache (false sharing)** làm hiệu năng sụp đổ.
- **Tại sao hạn chế dùng Biến cục bộ Luồng (TLS — Thread-Local Storage)?** Agner Fog lưu ý rằng mặc dù truy cập TLS qua thanh ghi đoạn `FS:`/`GS:` an toàn đa luồng, cơ chế này **kém hiệu quả hơn** (tốn thêm bước gián tiếp hoặc lời gọi `__tls_get_addr` trong `.so`) và phụ thuộc rất mạnh vào mô hình TLS của từng hệ điều hành.
- **Giải pháp Chuẩn mực**: Đẩy quyền cấp phát trạng thái cho phía gọi:
  - *Trong C++*: Đóng gói dữ liệu trạng thái thành thành viên của một **lớp (`class`)** (như `MyList` ở trên); mỗi luồng tạo đối tượng riêng của mình và truyền `this`.
  - *Trong C / thư viện đa ngôn ngữ*: Yêu cầu caller cấp phát một vùng cấu trúc ngữ cảnh (`struct MyState* ctx`) trên stack hoặc heap riêng của mỗi luồng rồi truyền con trỏ `ctx` vào làm tham số đầu tiên của mọi hàm thư viện.

### Tổ chức Hệ thống Build: Makefile (Chương 7.7) & CMake Hiện đại

Công cụ `make` / `nmake` theo dõi dấu thời gian (timestamp) của tệp nguồn để chỉ lắp ráp lại các tệp `.asm` đã thay đổi. Dưới đây là bảng các biến tự động (automatic variables) cốt lõi (Bảng 7.1 của Agner Fog):

| Ý nghĩa | GNU `make` | Microsoft `nmake` |
| :--- | :---: | :---: |
| Tên đầy đủ của tệp đích hiện tại (target) | `$@` | `$@` |
| Tên tệp phụ thuộc đầu tiên (first prerequisite) | `$<` | `$<` |
| Tên gốc tệp đích không có phần mở rộng | `$*` | `$*` |
| Toàn bộ các tệp phụ thuộc, cách nhau bằng dấu cách | `$^` / `$+` | `$**` |
| Các tệp phụ thuộc mới hơn tệp đích | `$?` | `$?` |

```makefile
# Ví dụ 7.2 (chuyển đổi sang GNU Make hỗ trợ Linux x64 với NASM)
NASM     = nasm
NASMFLAG = -f elf64 -g -F dwarf
OBJS     = func1.o func2.o func3.o

libmylibrary.a: $(OBJS)
	ar rcs $@ $^

%.o: %.asm
	$(NASM) $(NASMFLAG) $< -o $@

clean:
	rm -f $(OBJS) libmylibrary.a
```

Trong các dự án C++ đa nền tảng hiện đại, **CMake** hỗ trợ trực tiếp ngôn ngữ `ASM_NASM` — tự động chọn cờ `-f win64`, `-f elf64` hoặc `-f macho64` tùy hệ điều hành đích và tích hợp trơn tru với Visual Studio, Ninja lẫn Makefiles:

```cmake
# CMakeLists.txt hiện đại tích hợp C++20 và NASM x86-64 đa nền tảng
cmake_minimum_required(VERSION 3.20)
project(FastMathLib LANGUAGES CXX ASM_NASM)

# Đảm bảo xuất đúng định dạng đối tượng trên từng hệ điều hành
if(WIN32)
    set(CMAKE_ASM_NASM_OBJECT_FORMAT win64)
elseif(APPLE)
    set(CMAKE_ASM_NASM_OBJECT_FORMAT macho64)
else()
    set(CMAKE_ASM_NASM_OBJECT_FORMAT elf64)
endif()

# Đóng gói thư viện tĩnh kết hợp mã C++ và các tệp .asm
add_library(fastmath STATIC
    src/wrapper.cpp
    asm/dot_scaled.asm
    asm/mylist_sum.asm
)
target_include_directories(fastmath PUBLIC include)
target_compile_features(fastmath PUBLIC cxx_std_20)

# Chương trình kiểm thử (test harness) liên kết trực tiếp với thư viện
add_executable(test_fastmath tests/test_harness.cpp)
target_link_libraries(test_fastmath PRIVATE fastmath)
```

---

:::modern2026 Hệ sinh thái Tối ưu hóa Cấp thấp năm 2026: C++26 `std::simd`, Google Highway, Rust `asm!` & Mô phỏng Vi kiến trúc thời gian thực | status=evolved
Từ khi Agner Fog đúc kết khuyến nghị "dùng Intrinsics/VCL trước, Assembly sau", toàn bộ ngành phần mềm hiệu năng cao đến năm 2026 đã tiến hóa thêm một tầng trừu tượng **không tốn chi phí (zero-overhead)**, giải quyết triệt để bài toán di chuyển giữa x86-64 (SSE/AVX2/AVX-512/AVX10), ARM64 (NEON/SVE2) và RISC-V (RVV):

1. **Chuẩn ISO C++26 `std::simd` (`<simd>`)**:
   - Tiến hóa từ bản thử nghiệm `std::experimental::simd` (Parallelism TS v2) và chính thức được chuẩn hóa vào **C++26** (thư viện chuẩn `std::datapar::simd` / `std::simd`), mang kiểu vector toán học (`simd<float>`, `simd_mask<float>`, toán tử nạp chồng, phép rút gọn `reduce`, chọn có mặt nạ `select`) vào ngay lõi ngôn ngữ C++ mà không cần phụ thuộc vào `<immintrin.h>` hay khóa chết vào kiến trúc x86.
2. **Google Highway (`google/highway`)**:
   - Trở thành chuẩn mực công nghiệp cho lập trình SIMD di động bằng C++ hiện nay (được triển khai rộng rãi trong Chromium, JPEG XL, V8, Gemma.cpp và nhiều engine AI/đồ họa). Khác với intrinsics x86 cổ điển vốn cố định bề rộng thanh ghi (`__m256`), Highway sử dụng mô hình **vector không phụ thuộc độ dài (length-agnostic)** kết hợp cơ chế **dynamic dispatch đa mục tiêu tự động (`HWY_DYNAMIC_DISPATCH`)**: viết thuật toán một lần, trình biên dịch tự sinh đồng thời các bản chuyên biệt cho SSE4, AVX2, AVX-512, AVX10, ARM NEON, SVE và RISC-V RVV rồi tự chọn phiên bản nhanh nhất tại thời điểm chạy qua `CPUID`.
3. **Hệ sinh thái Rust: `core::arch::x86_64` & Macro `core::arch::asm!`**:
   - Rust cung cấp toàn bộ tập intrinsic x86-64 chuẩn hóa trong `core::arch::x86_64` kèm kiểm soát tính năng mục tiêu rõ ràng qua `#[target_feature(enable = "avx2,fma")]`.
   - Đặc biệt, macro **`core::arch::asm!`** (ổn định từ Rust 1.59 và ngày càng hoàn thiện) khắc phục hầu hết nhược điểm lịch sử của cả MSVC lẫn GCC inline asm: mặc định dùng **cú pháp Intel sạch sẽ**, hỗ trợ đầy đủ **cả Windows x64 MSVC target** (nhờ LLVM backend), tự động định kiểu thanh ghi/ràng buộc tường minh (`in(reg)`, `out(ymm_reg)`, `lateout` vs `out` — trong đó **`out` của Rust mặc định là earlyclobber**, loại bỏ tận gốc bẫy quên `&` kinh điển của GCC!), và tích hợp chặt với hệ thống an toàn bộ nhớ (`unsafe`).
4. **Kiểm chứng & Phân tích Vi kiến trúc tức thời: Compiler Explorer (Godbolt), `llvm-mca` & `uiCA`**:
   - **Compiler Explorer ([godbolt.org](https://godbolt.org))**: Cho phép dán trực tiếp hàm C++/Rust dùng intrinsics, so sánh song song từng dòng Assembly sinh ra bởi GCC, Clang, MSVC và ICX với màu ánh xạ 1-1 theo từng dòng mã nguồn.
   - **`llvm-mca` (LLVM Machine Code Analyzer)** và **`uiCA` (uops.info Code Analyzer)**: Tích hợp sẵn ngay trên Godbolt và dòng lệnh cục bộ, mô phỏng chính xác từng chu kỳ đường ống (pipeline timeline), áp lực phân bổ cổng thực thi (**execution port pressure**), độ trễ vòng lặp (**critical path latency**) và điểm nghẽn µop cache cho từng đời vi kiến trúc cụ thể (Zen 4/5, Golden Cove, Lion Cove...) — biến quy trình "viết → kiểm chứng mã sinh ra → tinh chỉnh nút cổ chai" của Agner Fog từ hàng giờ thử nghiệm thủ công xuống còn vài giây.
:::
