# Chương 3: Bảng Băm Hiện đại — Robin Hood, SwissTable & Cấu trúc Xác suất

Bảng băm (Hash Table) là cấu trúc dữ liệu được gọi nhiều nhất trong mọi chương trình phần mềm hiện đại — từ từ điển đối tượng trong Python/JS, bảng ký hiệu của trình biên dịch đến bộ nhớ đệm kết nối mạng. Tuy nhiên, bức tranh bảng băm trong sách giáo khoa cũ (danh sách liên kết nối đuôi tại mỗi bucket) khác hoàn toàn so với kiến trúc đang chạy bên trong C++ Abseil, Rust `std::collections::HashMap` (`hashbrown`) và Go 1.24+ (`SwissMap`) năm 2026. Chương này đi thẳng từ toán học hàm băm và bẫy HashDoS tới bố cục từng byte của **Robin Hood Hashing**, **SIMD SwissTable** và **XOR / Ribbon Filter**.

---

## 1. Hàm Băm Thực chiến: Avalanche, `wyhash`/`rapidhash` & Phòng thủ HashDoS

### Lớp 1 — Bài toán & Trực giác thực tế

Một bảng băm nhanh hay chậm phụ thuộc vào hai việc: tính `hash(key)` tốn bao nhiêu chu kỳ CPU, và kết quả băm phân bố có đủ đều để không bị dồn cục (collision) hay không. Nếu bạn chọn `hash(x) = x` (identity hash) cho các khóa số nguyên là bội số của 16, toàn bộ các khóa sẽ đổ dồn vào các bucket chia hết cho 16 dù bảng băm vẫn còn trống tới 93%! Tệ hơn nữa, nếu hệ thống web cho phép người dùng gửi khóa JSON/HTTP Header và bạn dùng hàm băm tất định không khóa bí mật, kẻ tấn công có thể cố tình gửi 50,000 khóa có cùng giá trị `hash % capacity`, đánh sập server từ $O(1)$ thành $O(N^2)$ (**Hash-Flooding / HashDoS**).

### Lớp 2 — Giải phẫu Đặc tính Avalanche, Murmur/SplitMix/`rapidhash` & `SipHash`

Một hàm băm phi-mật mã tốt phải thỏa mãn **Strict Avalanche Criterion (Hiệu ứng Tuyết lở):** chỉ cần lật đúng **1 bit** của đầu vào (ví dụ từ `42` thành `43`), mỗi bit trong 64 bit đầu ra phải có xác suất lật xấp xỉ $50\%$.

1. **Hàm băm tốc độ cao cho khóa tin cậy (`SplitMix64`, `wyhash` / `rapidhash`):**
   - Để trộn nhanh một khóa số nguyên 64-bit (`uint64_t`), `SplitMix64` chỉ dùng 3 phép dịch bit `xor-shift` và 2 phép nhân hằng số lẻ 64-bit (~4–5 chu kỳ CPU, không có nhánh rẽ):
     ```c
     // splitmix64_hash: biến phân phối lệch thành đều hoàn hảo với chi phí ~4 cycles
     static inline uint64_t hash_u64(uint64_t x) {
         x += 0x9e3779b97f4a7c15ULL;
         x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9ULL;
         x = (x ^ (x >> 27)) * 0x94d049bb133111ebULL;
         return x ^ (x >> 31);
     }
     ```
   - Với chuỗi độ dài biến thiên, họ `wyhash` và bản kế nhiệm **`rapidhash`** (2024–2026) đọc từng khối 64-bit và dùng lệnh nhân mở rộng $64 \times 64 \to 128$-bit (`MULX` / `__uint128_t`), XOR hai nửa cao-thấp (`lo ^ hi`) để tạo trộn bit phi tuyến cực mạnh với tốc độ **> 20 GB/s** trên một lõi CPU!
   - **Ánh xạ chỉ số không dùng phép chia `%` chậm:** Thay vì `hash % capacity` (lệnh `DIV` tốn 12–40 chu kỳ nếu `capacity` không phải lũy thừa của 2), ta dùng hoặc `hash & (cap - 1)` khi `cap = 2^k` (lưu ý phải dùng hàm băm có chất lượng bit thấp cực tốt!), hoặc dùng **Lemire's FastRange**: `((uint128_t)(uint32_t)hash * (uint32_t)cap) >> 32` (chỉ tốn 1 lệnh nhân!).

2. **Hàm băm khóa bí mật chống HashDoS (`SipHash-1-3` / `SipHash-2-4`):**
   Khi bảng băm tiếp nhận khóa từ bên ngoài mạng (HTTP params, JSON keys, Go/Rust/Python `dict`), hệ thống sinh một **seed bí mật 128-bit (`k0, k1`)** lúc khởi động tiến trình. `SipHash` (Aumasson & Bernstein) trộn thông điệp qua các vòng ARX (`Add–Rotate–XOR`) trên 4 thanh ghi 64-bit sao cho kẻ tấn công không biết `k0, k1` không thể dự đoán được va chạm. Rust mặc định dùng `SipHash-1-3`; Go 1.24 dùng hàm băm phần cứng dựa trên AES-NI / wyhash có seed ngẫu nhiên.

### Lớp 3 — Đánh giá 2026 & Trade-offs

Trong sản xuất năm 2026, lỗi phổ biến nhất là lạm dụng `std::hash<uint64_t>` trên `libstdc++` / `libc++` vốn cài đặt **identity hash** (`return x;`!) trong các bảng băm có kích thước lũy thừa của 2: bất kỳ khóa ID nào tăng theo bước 8, 16 hay 64 byte (như địa chỉ con trỏ!) đều xung đột hàng loạt! Do đó trên C++20/23, luôn ghép `rapidhash` hoặc `ankerl::unordered_dense::hash` (dùng `wyhash`/`MULX`) cho khóa nội bộ tin cậy, và dùng `SipHash-1-3` hoặc `foldhash` có seed ngẫu nhiên cho dữ liệu từ người dùng ngoài.

---

## 2. Separate Chaining vs Open Addressing: Tại sao Con trỏ Rời rạc Thất bại?

### Lớp 1 — Bài toán & Trực giác thực tế

Khi hai khóa khác nhau cùng rơi vào một ô bảng, ta giải quyết thế nào? Sách giáo khoa giới thiệu hai hướng: **Separate Chaining** (mỗi ô là một con trỏ đầu tới danh sách liên kết chứa các phần tử trùng) và **Open Addressing** (tất cả phần tử nằm trực tiếp trong một mảng phẳng duy nhất; nếu ô gốc bận thì dò tìm ô trống tiếp theo). Trên phần cứng có Cache Line 64 byte, sự khác biệt giữa hai hướng không còn là hằng số nhỏ mà lên tới **3–6× tốc độ và 2–3× bộ nhớ**.

### Lớp 2 — Giải phẫu Bố cục RAM & Hiện tượng Primary/Secondary Clustering

```text
1. SEPARATE CHAINING (Mảng con trỏ -> các Node rời rạc trên Heap):
Buckets[]: [ ptr0 ] --> [ Node(K1, V1) | next ] --> [ Node(K9, V9) | NULL ]
           [ NULL ]      ^-- 1 lần malloc + 1 lần Cache Miss mỗi bước nhảy!
           [ ptr2 ] --> [ Node(K2, V2) | NULL ]

2. OPEN ADDRESSING (1 mảng phẳng duy nhất — Zero pointer chasing!):
Slots[]:   [ EMPTY | (K1,V1) | (K9,V9) | (K2,V2) | EMPTY | ... ]
             ^-- K9 đặt ngay cạnh K1 trong CÙNG 1 Cache Line 64 byte!
```

Trong **Open Addressing**, cách chọn dãy thăm dò $h(k, i)$ ($i = 0, 1, 2, \dots$) quyết định hiện tượng dồn cục:
- **Linear Probing:** $h(k, i) = (h_0(k) + i) \bmod M$. Thân thiện Cache nhất (quét tuần tự từng ô cạnh nhau!), nhưng mắc **Primary Clustering (Dồn cục Sơ cấp)**: một dãy các ô đầy liền kề có độ dài $L$ có xác suất được mở rộng thành $L+1$ tỷ lệ thuận với $L+1$ (lớn gấp đôi cụm nhỏ hơn!), khiến các cụm đầy kết dính thành khối khổng lồ làm thời gian tra cứu tăng vọt theo $\frac{1}{(1-\alpha)^2}$ khi hệ số tải $\alpha = N/M$ vượt $0.7$.
- **Quadratic Probing:** $h(k, i) = (h_0(k) + c_1 i + c_2 i^2) \bmod M$ (thường dùng bước tam giác $\frac{i(i+1)}{2} \bmod 2^k$ đảm bảo thăm đủ 100% mọi ô của bảng kích thước $2^k$!). Giải quyết được Primary Clustering nhưng vẫn còn **Secondary Clustering** nhẹ (hai khóa có cùng $h_0(k)$ đi chung một quỹ đạo).
- **Double Hashing:** $h(k, i) = (h_1(k) + i \cdot h_2(k)) \bmod M$ (với $\gcd(h_2(k), M) = 1$). Xóa bỏ cả Primary lẫn Secondary Clustering về mặt toán học, nhưng nhảy bước dài $h_2(k)$ làm hỏng Cache Locality so với bước nhảy ngắn cục bộ.

**Chi phí Tra cứu Kỳ vọng theo Hệ số tải $\alpha = N / M$:**

| Mô hình Bảng Băm | Tra cứu Thành công (Hit) | Tra cứu Thất bại (Miss) | Hệ số Tải tối ưu $\alpha_{\max}$ |
| :--- | :---: | :---: | :---: |
| **Separate Chaining** | $1 + \alpha / 2$ | $\alpha$ (nhưng tốn `1` cache miss/node) | $0.75$ – $1.0$ |
| **Linear Probing** | $\frac{1}{2}\left(1 + \frac{1}{1-\alpha}\right)$ | $\frac{1}{2}\left(1 + \frac{1}{(1-\alpha)^2}\right)$ | $0.50$ – $0.70$ |
| **Uniform / Double Hash** | $\frac{1}{\alpha}\ln\frac{1}{1-\alpha}$ | $\frac{1}{1-\alpha}$ | $0.75$ – $0.85$ |
| **Robin Hood / SwissTable** | $O(1)$ (phương sai PSL cực nhỏ!) | Chặn sớm bởi PSL hoặc 16-byte SIMD | **$0.85$ – $0.90$** |

### Lớp 3 — Đánh giá 2026 & Ràng buộc Ngôn ngữ

Chuẩn `std::unordered_map` trong C++ lại bắt buộc sử dụng **Separate Chaining** vì đặc tả ISO C++ đòi hỏi **Pointer/Reference Stability**: địa chỉ của cặp `(key, value)` bên trong map không được phép thay đổi kể cả khi bảng băm `rehash`! Chính ràng buộc lịch sử này khiến `std::unordered_map` chậm hơn `absl::flat_hash_map` hay `boost::unordered_flat_map` từ **3× đến 6×** trong benchmark năm 2026.

---

## 3. Robin Hood Hashing — Cân bằng PSL & Xóa Backward-Shift

### Lớp 1 — Bài toán & Trực giác thực tế

Trong Linear Probing chuẩn, nếu khóa `A` may mắn chiếm ngay ô gốc (`PSL = 0`), còn khóa `B` phải dò lết qua 8 ô đầy mới tìm được chỗ trống (`PSL = 8`), khóa `B` sẽ mãi mãi chịu cảnh tra cứu chậm 9 bước trong khi `A` ung dung ở bước 1. Pedro Celis (1985) đề xuất ý tưởng công bằng xã hội: **"Lấy của người giàu chia cho người nghèo" (Robin Hood Hashing)**! Độ dài chuỗi thăm dò trung bình không đổi, nhưng **phương sai (variance)** của PSL sụp đổ từ $O(N)$ xuống $O(\log \log N)$ — nghĩa là hầu như *không có khóa nào* bị trễ đuôi dài!

### Lớp 2 — Giải phẫu PSL, Quy tắc Hoán đổi & Backward-Shift Deletion

Định nghĩa **Probe Sequence Length (`PSL`)** của một phần tử đang nằm tại ô `idx` có gốc băm `home = h0(k) & (M - 1)`:
$$\text{PSL}(k) = (\text{idx} - \text{home} + M) \bmod M$$

1. **Chèn theo quy tắc "Nghèo cướp chỗ Giàu":**
   Bắt đầu từ `idx = home` với `cur_psl = 0`:
   - Nếu ô `idx` trống $\to$ đặt phần tử vào đây và kết thúc.
   - Nếu ô `idx` đã có khóa khớp $\to$ cập nhật giá trị và kết thúc.
   - Nếu `cur_psl > slot[idx].psl` (tức phần tử đang chèn đã đi xa nhà *nhiều hơn* phần tử đang ngồi trong ô!): **hoán đổi** phần tử đang giữ với phần tử đang ngồi (`swap(cur, slot[idx])`), rồi tiếp tục đi tìm chỗ mới cho phần tử "giàu hơn" vừa bị đẩy ra ở `idx + 1` với `cur_psl + 1`!

2. **Dừng sớm khi Tra cứu Thất bại (Early Termination):**
   Nhờ bất biến Robin Hood, tại mọi ô trên quỹ đạo, phần tử có `PSL` nhỏ hơn không thể bị đẩy xa hơn phần tử có `PSL` lớn hơn. Do đó khi tìm khóa `k`, ngay tại bước có **`cur_psl > slot[idx].psl`**, ta kết luận **chắc chắn 100% khóa `k` không tồn tại** và dừng lập tức (thay vì phải dò tới tận ô `EMPTY`, rút ngắn tra cứu thất bại gấp đôi ở $\alpha = 0.9$!).

3. **Xóa Không Tombstone bằng Backward-Shift Deletion:**
   Trong Linear Probing cổ điển, ta không thể đặt ô bị xóa thành `EMPTY` (vì sẽ cắt đứt chuỗi dò của các phần tử đứng sau nó!), nên phải để lại bia mộ (`TOMBSTONE`) làm bảng băm dần bị "nhiễm độc" và chậm đi sau nhiều lượt xóa/chèn. Robin Hood khắc phục hoàn toàn bằng **Backward-Shift**: khi xóa phần tử tại `idx`, ta nhìn sang ô kế tiếp `next = (idx + 1) & (M - 1)`:
   - Nếu `slot[next]` trống **HOẶC** `slot[next].psl == 0` (nó đang ở đúng nhà gốc của nó, không cần dời lùi!): đặt `slot[idx] = EMPTY` và **dừng**!
   - Ngược lại (`slot[next].psl > 0`): kéo lùi `slot[next]` về lấp vào `slot[idx]` với `psl` giảm đi 1 (`slot[idx].psl = slot[next].psl - 1`), rồi lặp lại cho vị trí `next`!

```cpp
// Robin Hood Hash Table tối giản (Open Addressing, Backward-Shift, không Tombstone)
#include <cstdint>
#include <vector>

struct RHSlot {
    uint64_t key = 0;
    uint64_t val = 0;
    uint16_t psl = 0;
    bool occupied = false;
};

class RobinHoodMap {
    std::vector<RHSlot> tbl_;
    size_t mask_ = 0;
    size_t count_ = 0;

    static uint64_t splitmix64(uint64_t x) {
        x += 0x9e3779b97f4a7c15ULL;
        x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9ULL;
        x = (x ^ (x >> 27)) * 0x94d049bb133111ebULL;
        return x ^ (x >> 31);
    }

public:
    explicit RobinHoodMap(size_t cap_pow2 = 16) : tbl_(cap_pow2), mask_(cap_pow2 - 1) {}

    void insert(uint64_t k, uint64_t v) {
        size_t idx = splitmix64(k) & mask_;
        RHSlot cur{k, v, 0, true};
        while (true) {
            if (!tbl_[idx].occupied) {
                tbl_[idx] = cur;
                ++count_;
                return;
            }
            if (tbl_[idx].key == cur.key) {
                tbl_[idx].val = cur.val;
                return;
            }
            if (cur.psl > tbl_[idx].psl) {
                std::swap(cur, tbl_[idx]); // Robin Hood swap: phần tử xa nhà cướp chỗ!
            }
            idx = (idx + 1) & mask_;
            ++cur.psl;
        }
    }

    bool erase(uint64_t k) {
        size_t idx = splitmix64(k) & mask_;
        uint16_t psl = 0;
        while (tbl_[idx].occupied && psl <= tbl_[idx].psl) {
            if (tbl_[idx].key == k) {
                // Backward-Shift Deletion: kéo lùi các phần tử có PSL > 0 về lấp chỗ trống
                while (true) {
                    size_t nxt = (idx + 1) & mask_;
                    if (!tbl_[nxt].occupied || tbl_[nxt].psl == 0) {
                        tbl_[idx].occupied = false;
                        --count_;
                        return true;
                    }
                    tbl_[idx] = tbl_[nxt];
                    tbl_[idx].psl -= 1;
                    idx = nxt;
                }
            }
            idx = (idx + 1) & mask_;
            ++psl;
        }
        return false;
    }
};
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Robin Hood Hashing cho phép đẩy Load Factor an toàn lên **85–90%** mà tra cứu vẫn cực kỳ ổn định và không sinh rác tombstone. Tuy nhiên trong trường hợp xóa/chèn xen kẽ với khóa có kích thước lớn (struct > 64 bytes), việc hoán đổi toàn bộ cặp `(key, val)` nhiều lần lúc `swap(cur, tbl_[idx])` và kéo lùi khi `Backward-Shift` tạo ra chi phí ghi bộ nhớ khá nặng so với thiết kế tách metadata của **SwissTable**.

---

## 4. SwissTable (`Abseil flat_hash_map` / Rust `hashbrown`) — Bảng Control Bytes SIMD 16 Byte

### Lớp 1 — Bài toán & Trực giác thực tế

Trong Open Addressing truyền thống, mỗi bước thăm dò ô `slots[idx]` phải đọc cả khóa (có thể dài 32–64 byte như `std::string`) từ RAM chỉ để so sánh... rồi phát hiện khóa không khớp! Nếu phần lớn các lần so sánh đều là trượt, làm sao ta có thể kiểm tra **16 ô liên tiếp cùng một lúc trong 1–2 chu kỳ CPU mà không hề chạm vào mảng chứa khóa/giá trị thật**? Đó chính là bước đột phá kiến trúc của **SwissTable** (Google Abseil, 2017 — hiện là chuẩn mặc định của Rust `HashMap` và Go 1.24+ `SwissMap`).

### Lớp 2 — Giải phẫu H1/H2, Nhóm 16 Byte Control Metadata & SIMD Probing

SwissTable tách bảng băm thành hai mảng song song:
1. **Mảng dữ liệu `slots[]`:** Chứa các cặp `(Key, Value)` thật.
2. **Mảng điều khiển `ctrl[]` (Control Bytes — đúng 1 byte cho mỗi slot):** Gom từng nhóm **16 slot** vào một **Group 16-byte** (vừa khớp kích thước một thanh ghi SSE2 `128-bit` trên x86-64 hoặc NEON `128-bit` trên ARM64!).

Mỗi **Control Byte** (`int8_t`) sử dụng bit cao nhất (`MSB`) làm cờ phân biệt trạng thái đặc biệt:
- **`0b1000_0000` (`0x80`, `-128`):** **`kEmpty`** — Ô hoàn toàn trống (kết thúc dò tìm!).
- **`0b1111_1110` (`0xFE`, `-2`):** **`kDeleted`** — Bia mộ (tombstone) để tiếp tục dò nhóm kế tiếp khi tra cứu.
- **`0b1111_1111` (`0xFF`, `-1`):** **`kSentinel`** — Đánh dấu biên cuối mảng `ctrl[]`.
- **`0b0xxxxxxx` (`0x00..0x7F`):** **`FULL`** — Ô đang có dữ liệu; **7 bit thấp** lưu chính xác mã băm phụ **`H2(hash)`**!

Cách chia 64-bit `hash(key)` thành **`H1` (57 bit)** và **`H2` (7 bit)**:
$$H_1(\text{hash}) = \text{hash} \gg 7 \quad (\text{chọn Group bắt đầu: } g = H_1 \bmod \text{num\_groups})$$
$$H_2(\text{hash}) = \text{hash} \mathbin{\&} \text{0x7F} \quad (\text{7-bit fingerprint trong } [\text{0x00}..\text{0x7F}])$$

```text
SWISSTABLE MEMORY LAYOUT (Mỗi Group = 16 Control Bytes khớp 16 Slots):
Hash 64-bit: [ 57 bits H1: chọn Group (hash >> 7) ] [ 7 bits H2: fingerprint (hash & 0x7F) ]

ctrl[] (16 bytes/group — nạp trọn vào 1 thanh ghi XMM 128-bit!):
+----+----+----+----+----+----+----+----+----+----+----+----+----+----+----+----+
| 80 | 3A | 80 | FE | 1F | 3A | 80 | 72 | 80 | 80 | 05 | 80 | 80 | 4C | 80 | 80 |
+----+----+----+----+----+----+----+----+----+----+----+----+----+----+----+----+
  ^-- 0x80: kEmpty   ^-- 0xFE: kDeleted   ^-- 0x3A: H2 khớp ứng viên tại slot 1 và 5!

Lệnh SIMD SSE2 so sánh song song toàn bộ 16 ô chỉ trong ~2 chu kỳ:
  __m128i grp   = _mm_loadu_si128((const __m128i*)&ctrl[group_offset]);
  __m128i match = _mm_cmpeq_epi8(grp, _mm_set1_epi8(h2));
  uint16_t mask = _mm_movemask_epi8(match); // Bit 1 tại vị trí 1 & 5 -> 0b0000000000100010!
```

**Quy trình Tra cứu (`find(key)`) từng bước:**
1. Nạp 16 byte của nhóm hiện tại vào thanh ghi SIMD `grp`.
2. Tính mặt nạ khớp 7-bit tag: `mask = Match(grp, H2)`. Tỷ lệ một ô FULL bất kỳ trùng ngẫu nhiên `H2` chỉ là $1/128 = 0.78\%$! Vì vậy hầu như **không bao giờ chạm nhầm vào `slots[]`** của các khóa khác!
3. Duyệt từng bit `1` trong `mask` bằng `ctz(mask)` (Count Trailing Zeros): kiểm tra `slots[base + bit].key == key` thật sự; nếu khớp trả về ngay!
4. Nếu không bit nào khớp khóa thật: kiểm tra xem trong nhóm có ô `kEmpty (0x80)` nào không (`MatchEmpty(grp)`).
   - Nếu **có** ít nhất 1 ô `kEmpty`: khóa chắc chắn **không tồn tại** trong bảng $\implies$ dừng ngay chỉ sau **1 lần đọc 16 byte**!
   - Nếu **nhóm đầy 100%** (toàn `FULL` hoặc `kDeleted`): nhảy sang nhóm tiếp theo theo bước tam giác **Triangular Probing** (`group_idx += step; step += 16`) để quét tiếp ở nhóm sau.

:::concept Tại sao SwissTable đạt Load Factor 87.5% (7/8) mà gần như 0 Cache Miss?
Trong một Group 16 slot, tối đa $87.5\% \times 16 = 14$ slot có thể ở trạng thái `FULL` (luôn chừa tối thiểu 2 ô `EMPTY` trong nhóm ở tải trung bình). Nhờ `H2` lọc sạch $99.2\%$ ứng viên sai ngay trên 16 byte `ctrl[]` (vốn chỉ tốn 1/4 dòng Cache 64B — tức cả 4 nhóm liền nhau nằm chung 1 Cache Line!), một phép `find()` thành công trung bình chỉ chạm đúng **1 dòng Cache ở `ctrl[]` và đúng 1 dòng Cache ở `slots[idx]`**! Hơn nữa khi bảng bị `kDeleted` nhiều mà chưa đầy, nếu một nhóm còn ô `kEmpty` khi chạy **rehash tại chỗ (`DropDeletesWithoutResize`)**, SwissTable biến toàn bộ `kDeleted` thành `kEmpty` hoặc dịch vị trí mà không cần cấp phát lại RAM mới!
:::

```cpp
// Mô phỏng cốt lõi bước dò Group 16-byte của SwissTable (tương thích portable & SSE2)
#include <cstdint>

inline uint16_t match_byte_portable(const uint8_t* ctrl16, uint8_t target) {
    uint16_t mask = 0;
    for (int i = 0; i < 16; ++i) {
        if (ctrl16[i] == target) mask |= static_cast<uint16_t>(1u << i);
    }
    return mask;
}
// Trên x86-64 thực tế (<emmintrin.h>):
// __m128i g = _mm_loadu_si128(reinterpret_cast<const __m128i*>(ctrl16));
// uint16_t mask = _mm_movemask_epi8(_mm_cmpeq_epi8(g, _mm_set1_epi8((char)target)));
```

### Lớp 3 — Đánh giá 2026 & Trade-offs

Đến năm 2026, SwissTable là chuẩn mực tối thượng cho bảng băm trong bộ nhớ RAM: Rust `std::collections::HashMap` dùng `hashbrown` (SwissTable), Go 1.24 chính thức thay thế bucket chaining cũ bằng `SwissMap` (cải thiện ~30–40% thông lượng map), và C++ dùng `absl::flat_hash_map` hoặc `boost::unordered_flat_map`. Lưu ý duy nhất khi dùng SwissTable là trên hệ thống **không hỗ trợ SIMD 128-bit** (như vi điều khiển nhúng 32-bit nhỏ), việc dùng SWAR 64-bit (quét 8 byte trong 1 thanh ghi `uint64_t`) cho phép mô phỏng nhóm 8-byte vẫn giữ nguyên tinh thần SwissTable mà không cần phần cứng SIMD riêng.

---

## 5. Cuckoo Hashing & Cấu trúc Lọc Xác suất (Bloom, XOR & Ribbon Filter)

### Lớp 1 — Bài toán & Trực giác thực tế

SwissTable đạt $O(1)$ kỳ vọng cực nhanh, nhưng trong bộ định tuyến phần cứng (switch/NIC) hoặc hệ thống lưu trữ phân tán RocksDB/LSM-Tree:
1. Bạn cần bảo đảm thời gian tra cứu **tuyệt đối $O(1)$ worst-case** (biết chính xác tối đa đọc 2 vị trí bộ nhớ)? $\implies$ Dùng **Cuckoo Hashing**.
2. Bạn chỉ cần kiểm tra nhanh xem một khóa **có khả năng tồn tại trong tệp SSTable trên đĩa SSD hay không**, nhằm bỏ qua 99% các tệp không liên quan chỉ bằng vài bit trong RAM? $\implies$ Dùng **Bloom / XOR / Ribbon Filter**.

### Lớp 2 — Giải phẫu Cuckoo Hashing & Kích thước Toán học Bloom / XOR Filter

#### 1. Cuckoo Hashing (Pagh & Rodler, 2001)
Duy trì hai bảng (hoặc hai vị trí trong một bảng) với hai hàm băm độc lập $h_1(x)$ và $h_2(x)$:
- **Tra cứu `lookup(x)`:** Chỉ kiểm tra đúng 2 ô `T1[h1(x)]` và `T2[h2(x)]` (hoặc 2 bucket $k$-slot). **Worst-case $O(1)$ tuyệt đối** (có thể thực hiện song song 2 lần đọc RAM cùng lúc!).
- **Chèn `insert(x)`:** Đặt $x$ vào `T1[h1(x)]`. Nếu ô này đang bận bởi $y$, đá $y$ sang vị trí thay thế của nó ở `T2[h2(y)]`; nếu `T2[h2(y)]` lại bận bởi $z$, tiếp tục đá $z$ về `T1[h1(z)]`... (như chim cu đẻ trứng đẩy trứng cũ khỏi tổ!). Nếu vòng đá vượt ngưỡng `MaxLoop` (phát hiện chu trình trong đồ thị Cuckoo), ta dùng 1 danh sách phụ nhỏ (**Stash** 4–8 ô) hoặc `rehash` bằng cặp hạt giống hash mới.
- **Mở rộng 4-slot Bucketed Cuckoo:** Với bản 1-slot 2-hash cổ điển, Load Factor tới hạn chỉ đạt **50%** trước khi phát sinh chu trình! Nhưng nếu mỗi bucket chứa **4 slot** (vừa 1 dòng Cache 64B!), ngưỡng lấp đầy an toàn vọt lên **91%–95%**!

#### 2. Toán học Sizing của Bloom Filter & Thế hệ XOR / Ribbon Filter
Một **Bloom Filter** chuẩn là mảng $m$ bit (khởi tạo bằng 0) cùng $k$ hàm băm độc lập ánh xạ khóa vào $[0, m-1]$:
- **Chèn:** Bật cả $k$ bit tại vị trí $h_1(x), \dots, h_k(x)$ lên `1`.
- **Tra cứu:** Kiểm tra tất cả $k$ bit: nếu có ít nhất một bit bằng `0` $\implies$ **Chắc chắn 100% không có mặt (0% âm tính giả)**; nếu cả $k$ bit đều bằng `1` $\implies$ **Có thể có mặt** (xác suất dương tính giả $\epsilon$).

Với $n$ phần tử và $m$ bit, xác suất một bit vẫn còn bằng `0` là $(1 - 1/m)^{kn} \approx e^{-kn/m}$. Tỷ lệ dương tính giả (False Positive Rate):
$$\epsilon \approx \left(1 - e^{-kn/m}\right)^k$$
Đạo hàm theo $k$ cho số hàm băm tối ưu và dung lượng bit cần thiết cho mỗi phần tử:
$$k_{\text{opt}} = \frac{m}{n} \ln 2 \approx 0.693 \frac{m}{n}, \qquad \frac{m}{n} = -\frac{\ln \epsilon}{(\ln 2)^2} \approx 1.4427 \log_2\left(\frac{1}{\epsilon}\right) \text{ bit/phần tử}$$

*Con số nhớ nhanh cho kỹ sư hệ thống:*
- Để đạt $\epsilon = 1\%$ ($0.01$): cần $\mathbf{9.58}$ **bit/phần tử** ($\sim 1.2$ byte) và $k = 7$ hàm băm.
- Để đạt $\epsilon = 0.1\%$ ($0.001$): cần $\mathbf{14.38}$ **bit/phần tử** và $k = 10$ hàm băm.
- **Tối ưu Cache-Friendly Blocked Bloom Filter:** Thay vì bắn $k=7$ vị trí ngẫu nhiên trên toàn mảng $m$ bit (gây tới 7 lần Cache Miss!), Blocked Bloom Filter dùng $h_0(x)$ chọn đúng **1 khối 64 byte (512 bit)** rồi bắn cả $k$ bit vào bên trong chính 1 dòng Cache đó $\implies$ chỉ **1 Cache Miss duy nhất** (đánh đổi tăng nhẹ bộ nhớ ~10–15%).

```python
# Công cụ tính toán nhanh thông số Bloom Filter & kiểm chứng tỷ lệ False Positive
import math

def bloom_params(n_items: int, fp_rate: float):
    m_bits = math.ceil(-(n_items * math.log(fp_rate)) / (math.log(2) ** 2))
    k_hashes = max(1, round((m_bits / n_items) * math.log(2)))
    actual_fp = (1 - math.exp(-k_hashes * n_items / m_bits)) ** k_hashes
    return {
        "bits_per_item": round(m_bits / n_items, 2),
        "total_bytes": (m_bits + 7) // 8,
        "k_hashes": k_hashes,
        "actual_fp_pct": round(actual_fp * 100, 4),
    }

for fp in (0.05, 0.01, 0.001):
    print(f"Target FP={fp*100:.1f}% ->", bloom_params(1_000_000, fp))
```

### Lớp 3 — Đánh giá 2026: Từ Bloom Filter sang XOR Filter & Ribbon Filter

| Bộ lọc Xác suất | Bit/phần tử ($\epsilon \approx 0.39\%$, $8$-bit tag) | Hỗ trợ Chèn Động | Số lần đọc RAM/truy vấn | Vị thế 2026 |
| :--- | :---: | :---: | :---: | :--- |
| **Standard Bloom Filter** | $\sim 11.5$ bits ($+44\%$ dư) | Có (không xóa được) | $k \approx 8$ ngẫu nhiên | Dữ liệu streaming chèn liên tục |
| **Blocked Bloom Filter** | $\sim 13.0$ bits | Có | **1 Cache Line** | Hash filter hiệu năng cao trong CPU |
| **XOR Filter (Graf & Lemire)** | **$\sim 9.84$ bits** ($1.23 \log_2(1/\epsilon)$) | Tĩnh (chỉ-đọc) | 3 vị trí cố định | Tệp SSTable bất biến, static sets |
| **Ribbon Filter (RocksDB)** | **$\sim 8.3$ – $8.8$ bits** | Tĩnh | **1 vùng hẹp (bộ giải ma trận dải)** | **Chuẩn mặc định RocksDB 2026** (tiết kiệm 30% RAM!) |

:::modern2026 Tại sao RocksDB và các CSDL 2026 chuyển sang Ribbon Filter? | status=evolved
Với tập khóa bất biến (như SSTable vừa được flush ra đĩa trong LSM-Tree), ta không cần chèn thêm khóa sau khi tạo bộ lọc. **XOR Filter** và đặc biệt **Ribbon Filter** (Rapid Incremental Boolean Banding on the Fly — giải hệ phương trình tuyến tính trên $\mathbb{F}_2$ trong dải hẹp chiều rộng $r=128$ bit) rút ngắn dung lượng xuống chỉ còn $\sim 1.04 \log_2(1/\epsilon)$ — **tiết kiệm 25–30% RAM so với Bloom Filter chuẩn** mà vẫn truy vấn gần như trong 1 dòng Cache! Trong khi đó, với tập động cần xóa khóa thường xuyên, **Counting Bloom Filter** hoặc **Cuckoo Filter** (lưu fingerprint trực tiếp trong 4-slot buckets) vẫn giữ vai trò chủ lực.
:::
