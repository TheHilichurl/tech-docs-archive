## Lập trình Vector SIMD (Chương 13)

Khi giới hạn vật lý về nhiệt lượng và điện năng chặn đứng đà tăng xung nhịp đơn nhân của CPU, con đường chủ lực để nhân nhiều lần thông lượng tính toán là **SIMD (*Single Instruction, Multiple Data*)**: đóng gói nhiều phần tử dữ liệu cùng kiểu vào một thanh ghi rộng (128, 256 hoặc 512 bit) và thực thi cùng một phép toán song song trên tất cả các làn (*lanes*) trong duy nhất một lệnh.

### Lộ trình Tiến hóa Tập lệnh SIMD trên x86-64

| Tập lệnh | Độ rộng thanh ghi | Số thanh ghi (x64) | Kiểu dữ liệu đóng gói điển hình | Đặc điểm nổi bật |
| :--- | :---: | :---: | :--- | :--- |
| `MMX` *(lỗi thời)* | 64-bit (`MM0–7`) | 8 | 8×`i8`, 4×`i16`, 2×`i32` | Dùng chung mạch với ngăn xếp x87, cần `EMMS` |
| `SSE` / `SSE2` | 128-bit (`XMM0–15`) | 16 | 16×`i8`, 8×`i16`, 4×`i32`/`f32`, 2×`i64`/`f64` | Chuẩn nền bắt buộc trên mọi CPU x86-64; 2 toán hạng |
| `AVX` / `AVX2` | 256-bit (`YMM0–15`) | 16 | 32×`i8`, 16×`i16`, 8×`i32`/`f32`, 4×`i64`/`f64` | Tiền tố `VEX`, **3 toán hạng không phá hủy nguồn** (`vaddps`) |
| `FMA3` | 128/256/512-bit | 16 / 32 | `f32`, `f64` | Hợp nhất $d = a \times b + c$ trong 1 lệnh, 1 lần làm tròn |
| `AVX-512` (`F/VL/BW/DQ`) | 512-bit (`ZMM0–31`) | **32** + `k0–k7` | 64×`i8`, 32×`i16`/`f16`, 16×`i32`/`f32`, 8×`i64`/`f64` | Tiền tố `EVEX`, **8 thanh ghi mặt nạ `k0–k7`**, broadcast bộ nhớ nội tuyến |

**Nguyên tắc cốt lõi khi viết SIMD:**
* **Chọn kiểu dữ liệu nhỏ nhất đủ độ chính xác:** Dùng `int16` thay vì `int32` (hoặc `float` / `FP16` thay vì `double`) giúp **nhân đôi ngay lập tức** số phần tử xử lý trên mỗi chu kỳ — miễn là các phép tính trung gian không bị tràn hoặc mất độ chính xác.
* **Lợi thế 3 toán hạng không phá hủy của VEX/EVEX (`Example 13.5`):** Với SSE cũ (`addsd xmm0, xmm2`), bạn thường phải tốn thêm một lệnh `movsd xmm0, xmm1` để không ghi đè mất `xmm1`. Với AVX (`vaddsd xmm0, xmm1, xmm2`), nguồn được bảo toàn nguyên vẹn và độ dài mã lệnh gần như tương đương.
* **Bộ mở rộng cốt lõi của AVX-512:** Ngoài `AVX512F` (nền tảng 32/64-bit trên 512-bit), các phần mở rộng quan trọng nhất trong thực chiến là **`AVX512VL`** (đem 32 thanh ghi và mặt nạ `k` xuống vector 128/256-bit), **`AVX512BW`** (số nguyên 8/16-bit), **`AVX512DQ`** (chuyển đổi & nhân 64-bit), **`AVX512VBMI` / `VBMI2`** (hoán vị, nén/giãn từng byte), **`AVX512IFMA`** (nhân cộng 52-bit cho mật mã) và **`AVX512-FP16`**.

### Hình phạt Trộn mã VEX và SSE cũ (*SSE–AVX Transition Penalty*) & Quy tắc `VZEROUPPER`

Mọi lệnh trên thanh ghi `XMM` đều có **hai dạng mã hóa**:
1. **Dạng SSE cũ (không tiền tố VEX, ví dụ `addps xmm1, xmm2`):** Giữ nguyên các bit cao (`128..511`) của thanh ghi `YMM`/`ZMM` đích.
2. **Dạng VEX/EVEX mới (có tiền tố `v`, ví dụ `vaddps xmm1, xmm2, xmm3`):** Tự động **xóa 0 toàn bộ các bit cao (`128..511`)**, loại bỏ mọi phụ thuộc vào phần cao cũ.

Nếu bạn trộn lẫn lệnh SSE cũ với lệnh AVX/AVX-512 dùng `YMM`/`ZMM` mà không dọn sạch phần cao, CPU sẽ gánh hình phạt hiệu năng thảm khốc:

* **Trên Intel Sandy Bridge, Ivy Bridge, Haswell, Broadwell (mô hình 3 trạng thái A/B/C — Bảng 13.2):**
  * **State A (Clean):** Toàn bộ bit cao `128..255` đều sạch (bằng 0).
  * **State B (Modified):** Ít nhất một thanh ghi `YMM` đang chứa dữ liệu ở bit cao.
  * **State C (Saved):** Gặp lệnh SSE không-VEX khi đang ở State B $\Rightarrow$ CPU buộc phải dừng pipeline, chờ mọi thanh ghi hoàn tất (*retire*) rồi tách và cất toàn bộ phần cao của các `YMM` vào vùng đệm riêng! Mỗi lần chuyển `B → C`, `C → B` hoặc `C → A` tốn tới **~70 chu kỳ**!
* **Trên Intel Skylake trở về sau và AMD Zen 5 (không còn State C, nhưng dính Phụ thuộc Giả toàn cục — `Example 13.4`):** Khi CPU đang ở State B (nửa trên `YMM`/`ZMM` đang bẩn), CPU đánh dấu *tất cả* các thanh ghi là có nửa trên bẩn. Bất kỳ lệnh SSE không-VEX nào ghi vào `xmm3` đều phải **chờ lệnh trước trên `xmm3` hoàn tất** để ghép lại phần cao cũ — phá hỏng thực thi loạn thứ tự (OoO)!

```nasm
; Ví dụ 13.3c: Cách gọi an toàn từ mã AVX/AVX-512 sang hàm thư viện dùng SSE cũ
vaddps      ymm0, ymm1, ymm2     ; Đang ở State B (dùng nửa trên YMM)
vmovaps     [rsp], ymm0          ; Lưu giá trị YMM cần giữ lại
vzeroupper                       ; Chuyển sạch về State A (chỉ tốn 0–1 chu kỳ!)
call        Legacy_SSE_Function  ; Hàm thư viện cũ chạy ở State A -> KHÔNG bị phạt!
vmovaps     ymm0, [rsp]          ; Khôi phục ymm0
vmulps      ymm0, ymm0, ymm5     ; Trở lại State B
vzeroupper                       ; BẮT BUỘC gọi trước khi trả về hàm gọi không rõ VEX status!
ret
```

**4 Quy tắc Bắt buộc về `VZEROUPPER`:**
1. Luôn gọi **`VZEROUPPER`** trước `RET` và trước `CALL` tới bất kỳ hàm nào có khả năng được biên dịch bằng SSE cũ (trừ khi truyền tham số hoặc trả kết quả trực tiếp bằng thanh ghi `YMM`/`ZMM`).
2. **Tuyệt đối không dùng `VZEROALL` trên Windows x86-64**, vì Windows x64 ABI quy định `XMM6–XMM15` (128 bit thấp) là **callee-saved**; `VZEROALL` sẽ xóa sạch chúng và phá hỏng trạng thái của hàm gọi! `VZEROUPPER` chỉ xóa các bit `128..511` của `ZMM0–ZMM15` nên an toàn tuyệt đối với cả Windows x64 lẫn SysV ABI, lại chạy nhanh hơn `VZEROALL`.
3. **Mẹo AVX-512 né `VZEROUPPER`:** Các thanh ghi mở rộng **`ZMM16–ZMM31`** không tồn tại trong kiến trúc SSE nên không làm bẩn trạng thái SSE/AVX (và `VZEROUPPER` cũng không đụng tới chúng).
4. **Thời gian khởi động (*Warm-up time*) & Mã nhân (`XSAVE`):** Phần mạch 256/512-bit thường bị ngắt nguồn khi nhàn rỗi trên ~1 ms và mất **10–20 µs** để bật lại (trong thời gian đó chạy ở nửa tốc độ). Trong mã nhân hệ điều hành/driver xử lý ngắt, **bắt buộc dùng `XSAVE` / `XRESTOR`** để bảo toàn trọn vẹn các phần mở rộng thanh ghi tương lai.

### Phép Chọn có Điều kiện trong Vector (Blending & AVX-512 Masking)

Vì 1 thanh ghi SIMD chứa 4–64 phần tử khác nhau, ta không thể dùng nhánh `Jcc` cho từng phần tử riêng lẻ. Ta dùng các lệnh chọn không nhánh ở cấp phần tử:

1. **Cách SSE2 thuần (`AND` / `ANDN` / `OR` — `Example 13.7b`):** Dùng lệnh so sánh tạo mặt nạ toàn bit 1 (`0xFFFFFFFF`) hoặc toàn bit 0 (`0x00000000`). **Lưu ý bẫy kinh điển:** Lệnh `ANDNPS dst, src` (hay `VPANDN`) đảo ngược **toán hạng đích**, nên trong SSE2 phải chạy `andps` trước `andnps` để không làm mất mặt nạ!
2. **Cách SSE4.1 / AVX / AVX2 (`VBLENDVPS`, `VPBLENDVB` — `Example 13.7c`):** Lệnh trộn chỉ nhìn **bit dấu (MSB)** của từng phần tử trong thanh ghi mặt nạ — rất gọn khi kết hợp dịch bit trái (`pslld xmm0, 31`) hoặc so sánh:
   ```nasm
   ; Chọn c[i] = (x[i] > y[i]) ? a[i] : b[i] trên 8 số float (AVX)
   vmovups   ymm0, [rsi]              ; y
   vcmpps    ymm0, ymm0, [rdi], 1     ; ymm0 = mask (y < x) -> bit 31 = 1 nếu đúng
   vmovups   ymm1, [rdx]              ; b (giá trị khi sai)
   vblendvps ymm1, ymm1, [rcx], ymm0  ; Nếu bit 31 == 1 lấy từ [rcx] (a), ngược lại giữ b
   vmovups   [r8], ymm1
   ```
3. **Hoán đổi có điều kiện bằng 3 lệnh `XOR` (`Example 13.8b`):** Khi cần đổi chỗ `a[i]` và `b[i]` theo cùng một mặt nạ `m`, tính `diff = (a ^ b) & m`, sau đó `a' = a ^ diff` và `b' = b ^ diff` — tiết kiệm hẳn một nửa số lệnh trộn!
4. **Cách AVX-512 (`{k1}` Merging & `{k1}{z}` Zeroing — `Example 13.10–13.14c`):** Gắn thẳng thanh ghi mặt nạ `k1..k7` vào gần như mọi lệnh tính toán và đọc/ghi bộ nhớ với chi phí 0 chu kỳ:
   ```nasm
   ; Ví dụ 13.14c: Tận dụng mặt nạ lồng nhau (De Morgan: a > 0 || b > 0  <=>  !(a <= 0 && b <= 0))
   vmovups  zmm1, [rel a]
   vmovups  zmm2, [rel b]
   vpxord   zmm0, zmm0, zmm0          ; 0.0
   vcmpps   k1, zmm1, zmm0, 2         ; k1 = (a <= 0)
   vcmpps   k2{k1}, zmm2, zmm0, 2     ; Lệnh so sánh có mặt nạ TỰ ĐỘNG zeroing -> k2 = (a <= 0 && b <= 0)!
   vaddps   zmm0, zmm1, zmm2          ; Nhánh else: a + b
   vsubps   zmm0{k2}, zmm1, zmm2      ; Nhánh if (merging): chỉ ghi đè làn có bit k2 == 1
   vmovups  [rel c], zmm0
   ```
   * **Mẹo tối ưu AVX-512:** Luôn thêm cờ **`{z}`** (zeroing masking, ví dụ `vmovups zmm2{k1}{z}, [b]`) bất cứ khi nào bạn không cần giữ lại dữ liệu cũ trong làn bị tắt, để cắt đứt phụ thuộc giả lên `zmm2`. Với phép tính siêu nặng như `vsqrtps`, có thể kiểm tra `kortestw k1, k1; jz Skip` để nhảy qua nếu cả 16 làn đều tắt (`Example 13.13b`).

### Các Lệnh Hoán vị Dữ liệu (Permute / Shuffle) và Bảng tra Song song

Tổ chức lại dữ liệu giữa các làn vector thường là phần tốn lệnh nhất của mã SIMD. Agner Fog phân biệt rõ hai nhóm chi phí hoàn toàn khác nhau:

* **Hoán vị nội bộ trong từng làn 128-bit (rất nhanh, thường 1 chu kỳ):** `PSHUFD`, `SHUFPS`, `SHUFPD`, `PALIGNR` (dịch ghép 2 thanh ghi theo hằng số byte), và ngôi sao sáng nhất: **`VPSHUFB` / `PSHUFB`** (SSSE3/AVX2).
  * **Siêu năng lực của `VPSHUFB` làm bảng tra (LUT) 16 phần tử song song:** Với `vpshufb dst, table, idx`, CPU dùng 4 bit thấp của mỗi byte trong `idx` (giá trị `0..15`) làm chỉ số tra cứu 1 trong 16 byte trong `table` (nếu bit 7 của `idx` là 1 thì kết quả làn đó tự động về `0`)! Chỉ trong **1 chu kỳ duy nhất**, `vpshufb` trên thanh ghi `ymm` thực hiện đồng thời **32 phép tra bảng độc lập** — bí quyết cốt lõi phía sau `simdjson`, giải mã Base64 tốc độ GB/s, đếm bit `popcnt` bằng AVX2 và tăng tốc bộ lọc chuỗi!
* **Hoán vị xuyên ranh giới 128-bit (thường 3 chu kỳ độ trễ trên cổng Shuffle):** `VPERMD` / `VPERMQ` (AVX2 — chọn bất kỳ phần tử 32/64-bit nào từ toàn bộ 256/512 bit theo chỉ số động), `VPERM2I128`, và mạnh mẽ nhất là **`VPERMI2B` / `VPERMT2B`** (AVX-512 VBMI) cho phép tra bảng **128 byte tùy ý từ hai thanh ghi ZMM cùng lúc** chỉ bằng một lệnh duy nhất!
* **Phát sóng (*Broadcast*), Gom từ RAM (*Gather*) & Cộng ngang (*Horizontal Add*):**
  * Dùng `VPBROADCASTB/W/D/Q`, `VBROADCASTSS/SD` (hoặc broadcast trực tiếp từ toán hạng bộ nhớ `{1to16}` của AVX-512) để nhân bản hằng số ra mọi làn.
  * `VGATHERDPS` / `VPGATHERDD` (AVX2/AVX-512) nạp dữ liệu từ nhiều địa chỉ rời rạc trong RAM, nhưng tốn nhiều µops và bị giới hạn bởi băng thông Load port — nếu bảng tra đủ nhỏ (16–128 byte), luôn ưu tiên tra trong thanh ghi bằng `VPSHUFB`/`VPERMI2B`!
  * **Tránh `VHADDPS`/`PHADDW` chậm chạp** khi rút gọn tổng các làn; hãy dùng `vextractf128` + `vaddps` + `vmovhlps` + `vshufps` như `Example 13.15e` (hoặc `psadbw` với 0 để cộng nhanh 16 byte không dấu ở `Example 13.15a`).
  * **Lưu ý Domain Bypass Delay (Bảng 13.3):** Chuyển dữ liệu giữa miền thực thi số nguyên (`VPADD`/`VPAND`) và dấu phẩy động (`VADDPS`/`VANDPS`) có thể tốn thêm 1–2 chu kỳ trên nhiều CPU. Tuy nhiên, nếu dùng `VPXOR` để xóa 0 thì luôn được đảm bảo là zeroing idiom trên mọi đời CPU.

### Sinh Hằng số Vector không cần Tải RAM (Bảng 13.9 & 13.10)

Khi L1d Cache đang căng thẳng, bạn có thể tạo ngay các hằng số vector phổ biến bằng chính ALU vector mà không cần chiếm 1 byte bộ nhớ `.rodata`:

```nasm
; Sinh hằng số nguyên & dấu phẩy động trực tiếp trong thanh ghi (0 lần đọc RAM!)
vpxor    ymm0, ymm0, ymm0         ; Toàn 0 (0 chu kỳ - zeroing idiom)
vpcmpeqd ymm1, ymm1, ymm1         ; Toàn bit 1 (0xFFFFFFFF -> -1; cắt phụ thuộc trên CPU mới!)
vpsrld   ymm2, ymm1, 31           ; Vector toàn số nguyên 32-bit = 1
vpslld   ymm3, ymm1, 31           ; Bit dấu IEEE-754 float (0x80000000) -> dùng với VXORPS để ĐỔI DẤU!
vpsrld   ymm4, ymm1, 1            ; Đảo bit dấu float (0x7FFFFFFF)      -> dùng với VANDPS để TRỊ TUYỆT ĐỐI!
; Sinh hằng 1.0f (0x3F800000) cho mọi làn 32-bit float:
vpcmpeqd ymm5, ymm5, ymm5         ; 0xFFFFFFFF
vpslld   ymm5, ymm5, 25           ; 0xFE000000
vpsrld   ymm5, ymm5, 2            ; 0x3F800000 == 1.0f!
```

### Truy xuất Unaligned, Xử lý Phần tử Lẻ & Kỹ thuật SWAR trên Thanh ghi Đa dụng

* **Truy xuất Unaligned hiện đại (`Example 13.19–13.25`):** Trên mọi CPU từ Intel Nehalem và AMD K10 trở về sau, `MOVDQU`/`VMOVDQU`/`VMOVUPS` **không có phạt hiệu năng** khi dữ liệu tình cờ căn chỉnh, và chỉ tốn nhẹ khi cắt ngang dòng cache 64 byte. Mọi lệnh VEX/EVEX (trừ lệnh tường minh có chữ `A` như `VMOVAPS`) đều chấp nhận toán hạng bộ nhớ không căn chỉnh mà không văng lỗi `#GP`.
* **Đọc lùi về ranh giới căn chỉnh an toàn (`Example 13.22`):** Nếu làm tròn xuống địa chỉ về bội số 16/32 byte (`and rsi, -16`), ta có thể đọc lố vài byte trước đầu mảng hoặc sau cuối mảng (rồi dùng mặt nạ bỏ phần rác) mà **không bao giờ dính lỗi phân trang (`#PF` / Segfault)**, vì ranh giới trang nhớ OS luôn là bội số **4096 byte** (chia hết cho 16, 32 và 64)! *(Lưu ý thực tế: các công cụ phát hiện lỗi bộ nhớ như AddressSanitizer/Valgrind có thể cảnh báo đọc vượt biên trừ khi tắt kiểm tra cho hàm assembly đó).*
* **Đọc/Ghi chồng lấn (*Overlapping Reads/Writes* — `Example 13.21 & 13.25`):** Với các thuật toán lũy đẳng như `memcpy`/`memset` trên mảng độ dài $L \ge 32$ byte, thay vì viết vòng lặp đuôi phức tạp, chỉ cần xử lý 1 vector đầu (tại `ptr`) và 1 vector cuối chồng lấn một phần (tại `ptr + L - 32`)!
* **SWAR (*SIMD Within A Register* — Chương 13.10):** Khi không muốn dùng thanh ghi vector (ví dụ chuỗi rất ngắn hoặc trong môi trường hạn chế), bạn vẫn xử lý song song 4 hoặc 8 byte ngay trong thanh ghi `EAX`/`RAX`:
  * **Cộng song song 4/8 byte chặn tràn bit nhớ (*carry* — `Example 13.26`):** Tách 7 bit thấp bằng `and eax, 0x7F7F7F7F`, cộng hằng số, rồi khôi phục bit cao bằng `XOR` (không sinh carry sang byte bên cạnh!).
  * **Tìm byte `0x00` siêu tốc cho `strlen` / `strchr` (Thuật toán Mycroft / Agner Fog — `Example 13.27–13.29`):**
    ```c
    // Kiểm tra 4 byte (hoặc mở rộng 0x0101010101010101ULL cho 8 byte trên 64-bit) trong 4 lệnh ALU!
    inline uint32_t dword_has_nullbyte(uint32_t w) {
        return (w - 0x01010101u) & ~w & 0x80808080u;
    }
    // Tìm bất kỳ byte b nào: chỉ cần XOR trước với (b * 0x01010101u) rồi gọi công thức trên!
    ```
    Chỉ một byte bằng `0` mới có bit 7 bằng `0` (`~w` có bit 7 = `1`) đồng thời mượn bit khi trừ `1` khiến bit 7 của `(w - 0x01010101)` trở thành `1`. Sau khi tìm thấy khác 0, chỉ cần dùng `bsf` (hoặc `tzcnt`) chia 8 (`shr ecx, 3`) là ra ngay chỉ số byte đầu tiên!

---

## Đa luồng (SMT / Hyper-Threading) và CPU Dispatching Động (Chương 14–15)

### Đa luồng và Bản chất của SMT / Hyper-Threading

Đa luồng chỉ hiệu quả cho **song song hóa hạt thô (*coarse-grained parallelism*)** ở vòng lặp ngoài cùng, vì chi phí tạo, đồng bộ khóa (*mutex/barrier*) và giao tiếp dữ liệu giữa các lõi rất lớn. Hãy lưu biến cục bộ của từng luồng ngay trên **Stack** thay vì dùng bộ nhớ tĩnh `thread_local` (TLS) vốn tốn thêm bước tra bảng phân đoạn `FS:`/`GS:`.

Với **SMT (*Simultaneous Multithreading*, Intel gọi là *Hyper-Threading*)** — chạy 2 luồng phần cứng trên cùng 1 lõi vật lý:
* Hai luồng **tranh chấp trực tiếp** L1d/L1i Cache, bộ giải mã, ROB và các Execution Port.
* **Khi nào SMT có lợi (tăng tổng thông lượng ~15%–35%):** Khi mỗi luồng đơn bị kẹt nhiều bởi **cache misses**, **branch mispredictions**, hoặc **chuỗi phụ thuộc dài** khiến nhiều cổng thực thi bị bỏ trống — luồng còn lại sẽ lấp vào các khe trống đó.
* **Khi nào SMT phản tác dụng (chậm hơn chạy 1 luồng/lõi):** Khi mã SIMD/HPC đã được tối ưu bão hòa 100% các cổng thực thi và toàn bộ L1/L2 Cache — chạy 2 luồng cùng lõi sẽ gây xung đột cache (*thrashing*), kéo mỗi luồng xuống dưới 50% tốc độ đơn luồng! Vì vậy luôn cần đo thực nghiệm trước khi quyết định số luồng bằng số lõi vật lý hay số lõi logic.

### CPU Dispatching Động với `CPUID` và `XGETBV` (Chương 15)

Để một tệp thực thi duy nhất chạy tối ưu trên cả máy cũ lẫn máy mới hỗ trợ AVX2/AVX-512 mà không gặp lỗi `SIGILL` (Invalid Opcode), ta dùng kỹ thuật **CPU Dispatching động** bằng con trỏ hàm tự cập nhật ở lần gọi đầu tiên (`Example 15.1` — sau lần gọi đầu tiên, mọi lần gọi sau nhảy thẳng qua `jmp [MyFunctionPoint]` với chi phí gần như bằng 0).

**Cạm bẫy sống còn khi phát hiện AVX / AVX-512 (Chương 15.1):** Kiểm tra cờ `CPUID` là **KHÔNG ĐỦ**! CPU có thể hỗ trợ phần cứng `YMM`/`ZMM`, nhưng nếu hệ điều hành (hoặc Hypervisor/VM) không bật hỗ trợ lưu/khôi phục các thanh ghi đó khi chuyển ngữ cảnh, chương trình của bạn sẽ lập tức crash! Quy trình kiểm tra chuẩn bắt buộc gồm **2 bước liên tiếp**:

```nasm
; Quy trình kiểm tra chuẩn phần cứng + Hệ điều hành cho AVX2 và AVX-512 (x86-64)
; 1. Kiểm tra CPUID leaf 1: bit 27 (OSXSAVE) và bit 28 (AVX) trong ECX phải cùng bằng 1
    mov   eax, 1
    cpuid
    and   ecx, 0x18000000          ; Bit 27 (OSXSAVE) | Bit 28 (AVX)
    cmp   ecx, 0x18000000
    jne   NoAVX                    ; Không hỗ trợ AVX hoặc OS chưa bật XSAVE

; 2. BẮT BUỘC gọi XGETBV với ECX = 0 để đọc thanh ghi XCR0 (XFEATURE_ENABLED_MASK) của OS!
    xor   ecx, ecx
    xgetbv                         ; Kết quả trả về trong EDX:EAX
    and   eax, 0x06                ; Bit 1 (XMM state) & Bit 2 (YMM state)
    cmp   eax, 0x06
    jne   NoAVX                    ; OS không lưu trạng thái YMM!
    ; => Đến đây an toàn để kiểm tra AVX2 qua CPUID(eax=7, ecx=0) -> EBX bit 5

; 3. Để dùng AVX-512 (ZMM0-31 & k0-k7), XCR0 PHẢI bật thêm bit 5 (opmask), 6 (ZMM_Hi256), 7 (Hi16_ZMM):
    xor   ecx, ecx
    xgetbv
    and   eax, 0xE6                ; 0xE6 = bits 1, 2, 5, 6, 7
    cmp   eax, 0xE6
    jne   NoAVX512                 ; OS không lưu trạng thái ZMM/opmask!
    ; => Sau đó kiểm tra CPUID(eax=7, ecx=0): EBX bit 16 (AVX512F), 17 (DQ), 30 (BW), 31 (VL)
```

---

## Các Lệnh Cần Dè Chừng và Chủ đề Đặc biệt (Chương 16–17)

Ngay cả lập trình viên có kinh nghiệm cũng dễ sập bẫy trước những lệnh x86 trông vô hại nhưng mang theo cái giá vi kiến trúc bất ngờ:

### 1. `LEA` 3 Toán hạng Chậm (*Slow LEA*)

`LEA` rất tuyệt vời để cộng 2 thanh ghi không làm hỏng cờ (`lea eax, [rbx+rcx]`), hoặc thay phép nhân hằng số nhỏ (`lea eax, [rax+4*rax]` = nhân 5). Tuy nhiên, Agner Fog lưu ý rằng trên nhiều vi kiến trúc Intel (Sandy Bridge → Ice Lake) và một số đời AMD, các dạng **`LEA` 3 thành phần** (`base + index*scale + disp`, ví dụ `lea rax, [rbx+8*rcx-1000]`) hoặc dùng `RBP`/`R13` làm base kết hợp index là **Slow LEA**: bị đẩy sang chỉ 1 cổng duy nhất với **độ trễ 3 chu kỳ** thay vì 1 chu kỳ như Fast LEA hay `ADD`! Ngoài ra tránh `lea rax, [rbx*4]` vì tốn tới 8 byte mã lệnh do bắt buộc kèm `disp32 = 0` (`Example 16.2`).

### 2. `INC` / `DEC`, `XCHG` với Bộ nhớ và các Lệnh Chậm Kinh điển

* **`INC` và `DEC` (Chương 16.2):** Không sửa cờ Carry `CF` nhưng sửa các cờ còn lại $\Rightarrow$ tạo **phụ thuộc giả lên `CF`** từ lệnh trước hoặc phạt cờ bộ phận (*partial flags stall*). Luôn ưu tiên `add reg, 1` / `sub reg, 1` khi tối ưu tốc độ.
* **`XCHG reg, [mem]` (Chương 16.3 — Cực kỳ nguy hiểm!):** Luôn mang **tiền tố `LOCK` ngầm định**, khóa đồng bộ bộ nhớ đa nhân và rút cạn Store Buffer — tiêu tốn **15–30+ chu kỳ**! Chỉ dùng khi bạn thực sự muốn phép hoán đổi nguyên tử (*atomic exchange*), tuyệt đối không dùng để đổi biến thông thường.
* **Các lệnh cần tránh khác:** `RCR`/`RCL` với `CL` hoặc số lần xoay > 1 (siêu chậm); `BT`/`BTC`/`BTR`/`BTS` với toán hạng bộ nhớ (tạo nhiều µops và có thể đọc vượt biên); `MASKMOVQ`/`MASKMOVDQU` (ghi thẳng RAM không qua cache, cực chậm); `FLDCW` (không đổi tên được trên FPU x87, làm đứng pipeline); và **`RDRAND` / `RDSEED`** (lấy mẫu nhiễu phần cứng tốn **hàng trăm đến hàng nghìn chu kỳ** — chỉ gọi một lần để lấy hạt giống *seed* cho bộ sinh số giả ngẫu nhiên PRNG tốc độ cao như Xoshiro256++ hay PCG!).

### 3. Loại bỏ Phép Chia `DIV` / `IDIV` Siêu chậm (Chương 16.8)

Phép chia số nguyên (`DIV`/`IDIV`, 12–80 chu kỳ) và chia số thực (`DIVSS`/`DIVSD`, 10–45 chu kỳ) là những phép toán số học chậm nhất và không được phân ống đầy đủ (*non-pipelined* hoặc *partially pipelined*). Hơn nữa, chia số nguyên và chia dấu phẩy động thường dùng chung một đơn vị chia nên không thể chạy song song!

1. **Chia cho lũy thừa của 2 ($2^N$):**
   * Không dấu: `shr eax, N` (1 chu kỳ).
   * Có dấu (`Example 16.4` — sửa lỗi làm tròn về 0 khi âm):
     ```nasm
     cdq                       ; edx = (eax < 0) ? -1 : 0
     and  edx, (1 << N) - 1    ; Cộng thêm (2^N - 1) nếu số bị chia âm
     add  eax, edx
     sar  eax, N               ; Dịch phải số học
     ```
2. **Thay phép chia hằng số bất kỳ bằng Nhân Nghịch đảo + Dịch bit (Thuật toán Terje Mathisen / Granlund–Montgomery):**
   Với số chia hằng số $d$ (ví dụ chia 32-bit không dấu cho $d = 5$), ta tính trước hằng số ma thuật $f = \lceil 2^{w+b} / d \rceil$ với $w = 32$, $b = \lfloor \log_2 d \rfloor = 2 \Rightarrow r = 34$, $f = \lceil 2^{34} / 5 \rceil = \text{0xCCCCCCCD}$:
   ```nasm
   ; Ví dụ 16.5a: Chia EAX không dấu cho 5 -> kết quả ở EDX (4 chu kỳ thay vì 20–40 chu kỳ!)
   mov  edx, 0xCCCCCCCD
   mul  edx                  ; EDX:EAX = EAX * f (EDX đã tự động dịch phải 32 bit!)
   shr  edx, 2               ; Dịch thêm 2 bit (tổng 34 bit) => EDX = EAX / 5 chính xác 100%!

   ; Ví dụ 16.5f: Chia song song 8 số uint16 cho 10 bằng SIMD (không hề có lệnh VDIV số nguyên!)
   ; RECIPDIV chứa 8 giá trị 0xCCCD
   pmulhuw xmm0, [rel RECIPDIV]  ; Lấy 16 bit cao của (x * 0xCCCD)
   psrlw   xmm0, 3               ; Dịch phải thêm 3 bit => x / 10 cho cả 8 phần tử cùng lúc!
   ```
   Nếu chia lặp lại nhiều lần cho cùng một số $d$ chỉ biết tại runtime, tính trước `(f, shift)` đúng 1 lần ngoài vòng lặp rồi nhân + dịch bên trong vòng (như thư viện `libdivide`).
3. **Chia số thực & Căn bậc hai siêu tốc với Newton-Raphson (`Example 16.6` & Chương 16.17):**
   Dùng lệnh nghịch đảo xấp xỉ `RCPPS`/`RSQRTPS` (độ chính xác 12-bit) hoặc `VRCP14PS`/`VRSQRT14PS` (14-bit trên AVX-512), rồi chạy **1 bước lặp Newton-Raphson** nâng độ chính xác lên ~23-bit (đủ chuẩn `float` 32-bit):
   * Nghịch đảo $1/d$: $x_1 = x_0 \cdot (2 - d \cdot x_0) = 2x_0 - d \cdot x_0^2$
   * Nghịch đảo căn bậc hai $1/\sqrt{a}$: $x_1 = 0.5 \cdot x_0 \cdot (3 - a \cdot x_0^2)$, sau đó $\sqrt{a} \approx a \cdot x_1$.

### 4. Lệnh Chuỗi (`REP MOVSB` — ERMS/FSRM), Sao chép Khối Dữ liệu & Thao tác Bit Float

* **Lệnh chuỗi & Chiến lược `memcpy` tối ưu (Chương 16.9 & 17.8):**
  * Tránh `REPNE SCASB`, `LODS`, `CMPS` — chậm hơn nhiều so với vòng lặp SWAR hoặc SIMD.
  * **`REP MOVSB` / `REP STOSB`:** Trên CPU hiện đại hỗ trợ **ERMS (*Enhanced REP MOVSB*)** và **FSRM (*Fast Short REP MOVSB*, từ Ice Lake / Zen 3)**, vi mã (*microcode*) bên trong tự động dùng thanh ghi nội bộ rộng nhất (256/512-bit) thậm chí chuyển cả Cache Line. Tuy nhiên, `REP MOVSB` vẫn có chi phí khởi động (*startup overhead*) cao hơn các lệnh copy vector nội tuyến cho kích thước nhỏ/trung bình và nhạy cảm với một số trường hợp lệch căn chỉnh.
  * **6 Chiến lược `memcpy` theo kích thước & căn chỉnh:** (1) `REP MOVSB` cho khối lớn căn chỉnh tốt (và có lợi thế tương lai khi thanh ghi rộng hơn); (2) Đọc & ghi căn chỉnh bằng thanh ghi lớn nhất; (3) Nội tuyến (*inline*) hoàn toàn khi kích thước nhỏ cố định; (4) **Đọc unaligned + Ghi aligned** bằng `VMOVDQU`/`VMOVDQA` (nhanh nhất trên hầu hết CPU hiện đại); (5) Đọc aligned + `PALIGNR` dịch (chỉ còn ý nghĩa cho CPU cũ); (6) **Non-Temporal Stores (`VMOVNTDQ`)** khi khối lớn hơn **50% L3 Cache**.
  * **Bẫy 4K Aliasing trong `memcpy`:** Khi `(src - dst)` gần một bội số của 4096 byte, hiện tượng phụ thuộc bộ nhớ giả 12-bit thấp có thể làm chậm `memcpy` tới **3–4 lần** — khắc phục bằng cách sao chép **ngược từ cuối về đầu** (khi hai vùng không chồng lấn)!
* **Chuyển đổi Float ↔ Int & Thủ thuật Bit IEEE 754 (Chương 17.6–17.7):**
  * Trên x86-64 luôn dùng lệnh SSE/AVX (`CVTTSS2SI`, `CVTTSD2SI`, `VCVTTPS2DQ`) để cắt phần thập phân (*truncation*) thẳng giữa thanh ghi XMM và GPR mà **không cần biến tạm RAM** và **không cần đổi `FLDCW`** như thời x87.
  * Tận dụng cấu trúc bit IEEE 754 bằng lệnh số nguyên/bit: kiểm tra `float == ±0.0` bằng `mov eax, [ebx]; add eax, eax; jz IsZero` (dịch bỏ bit dấu!), nhân vector với $2^n$ bằng cộng `n << 23` trực tiếp vào trường mũ (`Example 17.8`), và sinh số thực ngẫu nhiên trong $[0, 1)$ siêu nhanh bằng ghép bit vào phần định trị của `1.0` rồi trừ `1.0` (`Example 17.9`).

---

## Đo lường Hiệu năng Chính xác (Chương 18)

Tối ưu hóa mà không đo lường chính xác chỉ là đoán mò. Nhưng đo ở cấp độ vài chục chu kỳ trên CPU siêu vô hướng hiện đại chứa đầy cạm bẫy.

### 1. Đo bằng `RDTSC` / `RDTSCP` kết hợp Hàng rào Tuần tự hóa (`CPUID` / `LFENCE`)

Lệnh **`RDTSC`** (*Read Time-Stamp Counter*) đọc bộ đếm 64-bit vào `EDX:EAX`. Vì CPU thực thi loạn thứ tự (OoO), nếu bạn chỉ đặt `RDTSC` trần ở đầu và cuối, CPU có thể đẩy lệnh `RDTSC` chạy **trước khi mã mục tiêu kịp kết thúc** hoặc chạy **sau khi mã mục tiêu đã bắt đầu**!

Theo quy chuẩn của Intel và Agner Fog, ta phải kẹp chặt bằng các **lệnh tuần tự hóa (*serializing instructions*)** (`CPUID` hoặc `LFENCE` + `RDTSCP`):

```nasm
; Mẫu đo vi chuẩn (Micro-benchmarking) đúng chuẩn tuần tự hóa (Intel SDM / Agner Fog)
; --- BẮT ĐẦU ĐO ---
    xor    eax, eax
    cpuid                      ; Hàng rào tuần tự hóa đầy đủ: xả sạch mọi lệnh trước đó!
    rdtsc                      ; Đọc TSC bắt đầu vào EDX:EAX
    shl    rdx, 32
    or     rax, rdx
    mov    r12, rax            ; Lưu 64-bit TSC vào r12 (tránh eax/ebx/ecx/edx bị cpuid ghi đè)
    ; (Hoặc gọn nhẹ hơn trên CPU mới: lfence / rdtsc / lfence)

    ; >>> ĐOẠN MÃ CẦN ĐO HIỆU NĂNG NẰM Ở ĐÂY <<<

; --- KẾT THÚC ĐO ---
    rdtscp                     ; Chờ MỌI lệnh trước kết thúc xong mới đọc TSC (đồng thời trả Core ID vào ECX!)
    shl    rdx, 32
    or     rax, rdx
    mov    r13, rax            ; Lưu TSC kết thúc
    xor    eax, eax
    cpuid                      ; Ngăn mọi lệnh phía sau vượt ngược lên trước RDTSCP!
    sub    r13, r12            ; r13 = số chu kỳ TSC đã trôi qua (trừ đi overhead đo rỗng)
```

### 2. Bẫy Turbo Boost, Invariant TSC và Bộ đếm Hiệu năng Phần cứng (PMC)

* **Bẫy Invariant TSC & Tần số Biến thiên (Turbo Boost / DVFS):** Trên mọi CPU hiện đại, `RDTSC` đếm theo xung nhịp **cố định chuẩn (*Invariant TSC / Nominal Base Frequency*)** chứ **không** đếm theo chu kỳ xung thực của lõi đang tăng/giảm liên tục theo Turbo Boost hay chế độ tiết kiệm điện!
  * Nếu đo thời gian thực (*wall-clock time*), `RDTSC` rất tuyệt; nhưng nếu muốn đếm **chính xác số chu kỳ lõi (Core Clock Cycles)** để kiểm chứng mô hình µop/Port, bạn phải đo bằng **Performance Monitoring Counters (PMC)** (sự kiện `CPU_CLK_UNHALTED.THREAD` / `cycles` qua `perf`, Intel VTune, AMD uProf hoặc trình điều khiển `testp` của Agner Fog), hoặc khóa tần số CPU cố định khi benchmark.
* **4 Biện pháp khử nhiễu bắt buộc khi đo:**
  1. **Khóa tiến trình vào một lõi vật lý cố định (*CPU Affinity*):** Dùng `SetThreadAffinityMask` (Windows) hoặc `sched_setaffinity` (Linux) và kiểm tra `ECX` từ `RDTSCP` để đảm bảo luồng không bị hệ điều hành di chuyển sang lõi khác.
  2. **Làm nóng (*Warm-up*) trước khi ghi nhận:** Lần chạy đầu tiên luôn chịu cache miss lạnh, TLB miss, làm nóng mạch AVX và huấn luyện bộ dự đoán rẽ nhánh. Hãy chạy lặp vài nghìn lần làm nóng trước, rồi lấy **giá trị nhỏ nhất (*minimum*)** hoặc **trung vị (*median / p10*)** để loại bỏ các gai đột biến do ngắt hệ điều hành (interrupts).
  3. **Chú ý nhiễu Căn chỉnh Mã (*Code Alignment Jitter*):** Đôi khi sửa một dòng lệnh nhỏ làm dịch chuyển địa chỉ các vòng lặp phía dưới qua ranh giới 32/64 byte, làm tốc độ nhảy vọt hoặc tụt dốc 10–20% không liên quan đến logic mới! Luôn căn chỉnh cố định (`ALIGN 32`/`ALIGN 64`) điểm bắt đầu vòng lặp khi so sánh A/B.
  4. **Cạm bẫy Unit-Testing cô lập (Chương 18.2):** Một hàm trải vòng lặp to đùng có thể thắng rực rỡ khi benchmark đơn lẻ trong vòng `for` 1 triệu lần (nằm trọn trong L1i/µop Cache/BTB), nhưng lại **làm chậm ứng dụng thật** vì đẩy mã của các mô-đun xung quanh ra khỏi cache! Luôn đánh giá kết hợp cả dấu chân (*footprint*) trong L1i, L1d, µop Cache và BTB trên khối lượng công việc tích hợp thực tế.

---

:::concept Toán học Phép chia Nhân Nghịch đảo (Reciprocal Multiplication) & Máy trạng thái Upper-YMM trong Phần cứng
Hai cơ chế vi kiến trúc quan trọng nhất quyết định hiệu năng Chương 13 & Chương 16 ở tầng cổng logic CPU là:

1. **Chứng minh công thức thay thế phép chia không dấu `x / d` bằng phép nhân 64-bit:**
   * Bộ chia phần cứng `DIV`/`IDIV` không thể pipeline hoàn toàn vì mỗi bit thương phụ thuộc tuần tự vào số dư của bước trước (tốn 12–40+ chu kỳ). Ngược lại, bộ nhân `MUL` được pipeline đầy đủ với độ trễ chỉ 3–4 chu kỳ và thông lượng 1 lệnh/chu kỳ.
   * Với hằng số nguyên dương $d$ cố định (không phải lũy thừa của 2), trình biên dịch chọn số mũ dịch $k = \lfloor \log_2 d \rfloor$ và hệ số nhân nghịch đảo điểm tĩnh 32-bit:
     $$M = \left\lceil \frac{2^{32 + k}}{d} \right\rceil$$
   * Khi đó, với mọi $x \in [0, 2^{32}-1]$, sai số làm tròn của $M \cdot x$ thỏa mãn $0 \le M \cdot x - \frac{2^{32+k} x}{d} < 2^{32}$, đủ nhỏ để phép dịch phải $(M \cdot x) \gg (32 + k)$ trả về **chính xác tuyệt đối** $\lfloor x / d \rfloor$ mà không bao giờ lệch dù chỉ 1 đơn vị.
2. **Tại sao quên `VZEROUPPER` làm chậm các lệnh `SSE` nối tiếp?**
   * Mọi lệnh mã hóa `VEX` (AVX/AVX2) khi ghi vào `XMM0` đều tự động xóa `YMM0[255:128]` về `0` (trạng thái sạch). Ngược lại, các lệnh `SSE` legacy cũ không biết đến sự tồn tại của nửa trên `YMM[255:128]` nên phần cứng bắt buộc phải **giữ nguyên (preserve)** 128 bit cao cũ.
   * Trên Intel Haswell/Skylake/Golden Cove, nếu nửa trên `YMM` đang mang trạng thái "bẩn" (*dirty upper state*) từ hàm AVX trước đó, mỗi lệnh `SSE` ghi vào `XMM` buộc bộ đổi tên thanh ghi phải chèn phụ thuộc ghép (*merge micro-op* / *false dependency*) nối với giá trị cũ của `YMM`, thắt cổ chai toàn bộ vòng lặp SSE phía sau cho đến khi gặp lệnh `VZEROUPPER`.
:::

:::modern2026 Thực tế SIMD năm 2026: AMD Zen 5 512-bit Nguyên khối, Chuẩn Hợp nhất Intel AVX10 và Đối chiếu ARM64 SVE2 / SME | status=evolved
Giai đoạn 2023–2026 chứng kiến bước ngoặt lịch sử xóa bỏ những định kiến lớn nhất của thập kỷ trước về lập trình vector hiệu năng cao:

1. **Chấm dứt Định kiến "AVX-512 gây giảm xung nặng (*Downclocking*)" nhờ AMD Zen 4 & Zen 5:**
   * Trên các đời Intel Skylake-X / Cascade Lake trước đây, thực thi lệnh 512-bit nặng buộc CPU phải hạ sâu mức xung nhịp (*AVX-512 License Level 2 downclocking*), khiến nhiều dự án lớn (như nhân Linux hay một số thư viện web) từng e dè bật AVX-512.
   * **AMD Zen 4 (2022–2023)** thay đổi cuộc chơi khi hỗ trợ trọn vẹn tập lệnh AVX-512 (gồm `F`, `VL`, `BW`, `DQ`, `VBMI`, `VBMI2`, `VNNI`, `BF16`, `IFMA`) theo cơ chế *double-pumped* 256-bit mà **không hề hạ xung đột ngột**, cho hiệu năng tăng rõ rệt nhờ 32 thanh ghi `ZMM` và mặt nạ `k0–k7`.
   * **AMD Zen 5 (Ryzen 9000 / EPYC Turin — 2024–2026)** tiến thêm một bước vượt bậc: trang bị **đường dẫn dữ liệu 512-bit nguyên khối (*full native 512-bit FPU/SIMD datapath*)** cùng băng thông L1d tải/ghi 512-bit đầy đủ mà **không chịu hình phạt giảm xung kiểu cũ** — biến AVX-512 thành vũ khí tăng tốc thực sự trong suy luận AI CPU (llama.cpp / GGML), giải mã video AV1/VVC, nén dữ liệu và tính toán khoa học!

2. **Chuẩn Hợp nhất Intel AVX10 (`AVX10.1` / `AVX10.2`) — Lời giải cho Kiến trúc Lai (P-core + E-core):**
   * Trên các dòng CPU tiêu dùng kiến trúc lai của Intel (Alder Lake, Raptor Lake, Arrow Lake), P-core có mạch AVX-512 nhưng E-core không có, buộc Intel phải vô hiệu hóa AVX-512 để giữ tính nhất quán tập lệnh giữa các lõi.
   * Để chấm dứt sự phân mảnh của hàng chục cờ con AVX-512 (`F`, `CD`, `VL`, `BW`, `DQ`, `VBMI`...), Intel công bố chuẩn **AVX10** kế thừa toàn bộ sức mạnh hiện đại của AVX-512 (32 thanh ghi vector, 8 thanh ghi mặt nạ `k0–k7`, mã hóa EVEX, nhúng làm tròn) nhưng **được phiên bản hóa theo số nguyên duy nhất (`AVX10.1`, `AVX10.2`)** và hỗ trợ đồng nhất ở độ rộng tối đa 256-bit (hoặc 512-bit tùy dòng) trên **cả P-core lẫn E-core** (bắt đầu từ Granite Rapids với AVX10.1 và mở rộng sâu sang AVX10.2 với các lệnh FP16/BF16/INT8 AI mới). Nhờ đó, lập trình viên chỉ cần kiểm tra phiên bản AVX10 và độ rộng vector tối đa thay vì ma trận cờ `CPUID` phức tạp.

3. **Đối chiếu Nhanh với Hệ sinh thái ARM64 (AArch64) năm 2026:**
   * **NEON (AdvSIMD):** 32 thanh ghi 128-bit (`V0–V31`), tương đương SSE4/AVX 128-bit, có mặt mặc định trên 100% CPU ARM64 (Apple Silicon, Snapdragon X, AWS Graviton).
   * **SVE / SVE2 (*Scalable Vector Extension*):** Bước tiến kiến trúc khác biệt hoàn toàn với x86 — thay vì cố định 128/256/512-bit, mã máy SVE2 viết theo mô hình **VLA (*Vector-Length Agnostic*)** tự thích nghi với độ rộng phần cứng từ 128 đến 2048 bit (ví dụ 128-bit trên AWS Graviton4 / Neoverse V2, 256-bit trên Neoverse V1/V3) kèm 16 thanh ghi mặt nạ dự đoán (`P0–P15`) cực mạnh cho xử lý phần tử lẻ cuối mảng tương tự `k0–k7` của AVX-512.
   * **SME / SME2 (*Scalable Matrix Extension*):** Bổ sung đơn vị nhân ma trận ngoài (*outer-product matrix tile array* `ZA`), đã xuất hiện thực tế trên **Apple M4** (và các dòng ARMv9.2+ mới), đối trọng trực tiếp với **Intel AMX** (*Advanced Matrix Extensions*) trên Xeon cho tác vụ ma trận AI/ML cường độ cao.
:::
