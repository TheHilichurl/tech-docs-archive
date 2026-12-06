# Chương 4: Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)

Để hiểu tại sao PHP vừa có thể đạt độ cô lập lỗi tuyệt đối trong môi trường web quy mô lớn, vừa tiêu tốn bộ nhớ khác biệt so với C/Go/Rust, kỹ sư hệ thống phải nhìn thẳng vào cấu trúc dữ liệu C bên dưới **Zend Engine 4** (nhân thực thi của PHP 8.x). Chương này giải phẫu toàn bộ đường đi từ một biểu thức PHP trên mã nguồn xuống cấu trúc `zval` 16 byte trên thanh ghi/ngăn xếp, cơ chế Copy-on-Write, Zend Memory Manager, vòng đời cô lập request và đường ống OPcache + Tracing JIT dựa trên IR Framework của PHP 8.4.

## 1. Cấu trúc `zval` 16-Byte: Nền tảng Đa hình Không Cấp phát Heap cho Scalar

Trong PHP 5, mỗi giá trị biến (`zval`) tốn 24 byte và thường xuyên được cấp phát riêng lẻ trên heap kèm bộ đếm tham chiếu nội tại — gây phân mảnh bộ nhớ và tỷ lệ trượt CPU cache (cache miss) nặng nề. Từ bước đại phẫu kiến trúc PHP 7 và tiếp tục tinh chỉnh trong Zend Engine 4 (PHP 8.x), **`zval` được nén cố định xuống đúng 16 byte** (căn chỉnh 8-byte alignment trên kiến trúc 64-bit) và **truyền/nhúng trực tiếp theo giá trị (inline)** ngay trên khung ngăn xếp của VM (`zend_execute_data`) hoặc bên trong các khe của mảng/đối tượng.

```text
+-------------------------------------------------------------------+
|                      struct _zval_struct (16 bytes)               |
+-------------------------------------------------------------------+
| Offset 0..7 (8 bytes): zend_value value (union)                   |
|   - int64_t lval              (IS_LONG)                           |
|   - double  dval              (IS_DOUBLE)                         |
|   - zend_refcounted *counted  (header refcount cho kiểu phức hợp) |
|   - zend_string     *str      (IS_STRING)                         |
|   - zend_array      *arr      (IS_ARRAY)                          |
|   - zend_object     *obj      (IS_OBJECT)                         |
|   - zend_reference  *ref      (IS_REFERENCE — toán tử &)          |
+-------------------------------------------------------------------+
| Offset 8..11 (4 bytes): union u1                                  |
|   - uint8_t  type             (IS_UNDEF, IS_NULL, IS_LONG, ...)   |
|   - uint8_t  type_flags       (IS_TYPE_REFCOUNTED, COLLECTABLE)   |
|   - uint16_t extra            (cờ phụ trợ theo ngữ cảnh)          |
+-------------------------------------------------------------------+
| Offset 12..15 (4 bytes): union u2                                 |
|   - uint32_t next             (chuỗi va chạm trong HashTable)     |
|   - uint32_t cache_slot       (cache tra cứu lớp/hàm/thuộc tính)  |
|   - uint32_t opline_num       (vị trí lệnh khi ném ngoại lệ)      |
+-------------------------------------------------------------------+
```

Hệ quả hiệu năng của bố cục này rất sâu sắc:
- **Các kiểu vô hướng (`int`, `float`, `bool`, `null`) không bao giờ cấp phát heap và không có `refcount`**: Giá trị 64-bit nằm gọn trong `value.lval` hoặc `value.dval`; cờ `IS_TYPE_REFCOUNTED` bằng 0. Gán `$b = $a` chỉ là một phép sao chép 16 byte (2 thanh ghi 64-bit hoặc 1 lệnh XMM 128-bit).
- **Trường `u2` đa dụng (Space Reuse)**: Thay vì phình to cấu trúc `Bucket` của mảng băm hay các bảng phụ trợ khác, Zend Engine tận dụng 4 byte đệm (padding) tự nhiên của căn chỉnh 8-byte để nhét `u2.next` (con trỏ danh sách liên kết va chạm băm) ngay bên trong chính `zval`.

## 2. Copy-on-Write (CoW), Refcounting & Cyclic Garbage Collector

Mọi kiểu dữ liệu phức hợp nằm trên heap (`zend_string`, `zend_array`, `zend_object`, `zend_resource`, `zend_reference`) đều bắt đầu bằng một header 8 byte đồng nhất: `zend_refcounted_h`, gồm `uint32_t refcount` và `uint32_t type_info` (lưu loại dữ liệu, cờ bất biến và 2 bit màu của bộ thu gom rác).

Khi bạn viết `$b = $a;` với `$a` là một mảng 50.000 phần tử:
1. Zend Engine sao chép 16 byte `zval` của `$a` sang `$b`, khiến cả hai cùng trỏ tới cùng một `zend_array*` trên heap.
2. Bộ đếm `gc.refcount` của `zend_array` tăng từ `1` lên `2`. Không có byte dữ liệu mảng nào bị sao chép.
3. Chỉ khi thực hiện thao tác ghi, ví dụ `$b[] = 99;`, Engine kiểm tra `GC_REFCOUNT(arr) > 1` và gọi macro `SEPARATE_ARRAY` để nhân bản mảng sang vùng nhớ mới, giảm `refcount` của mảng cũ xuống `1`, rồi mới chèn `99` vào bản sao.

Lưu ý sự khác biệt căn bản giữa `array` và `object`: **`zend_object` không áp dụng Copy-on-Write**. Mọi biến cùng trỏ tới một đối tượng sẽ dùng chung thực thể đó (handle semantics); thay đổi `$b->name = 'X'` lập tức phản ánh lên `$a->name`. Muốn tạo bản sao đối tượng phải dùng từ khóa tường minh `clone $a`.

Với các đối tượng hoặc mảng bất biến nằm trong bộ nhớ dùng chung của OPcache (như hằng mảng hoặc **Interned Strings**), cờ `IS_STR_INTERNED` / `IS_ARRAY_IMMUTABLE` được bật: Engine **bỏ qua hoàn toàn thao tác tăng/giảm `refcount`**, tránh được lỗi cache-line bouncing và race condition khi nhiều tiến trình PHP-FPM đọc chung vùng nhớ chỉ đọc (read-only SHM).

### Bộ thu gom rác vòng (Cyclic GC)
Refcounting giải phóng bộ nhớ ngay lập tức (deterministic destruction) khi `refcount` chạm `0`, nhưng bó tay trước **tham chiếu vòng** (ví dụ `$nodeA->next = $nodeB; $nodeB->prev = $nodeA;`, rồi `unset($nodeA, $nodeB)` khiến `refcount` dừng ở `1`). Để xử lý, Zend Engine triển khai thuật toán thu gom rác đồng bộ dạng đánh dấu-quét cục bộ (lấy cảm hứng từ Bacon & Rajan):
- Mỗi khi `refcount` của một đối tượng/mảng có cờ `IS_TYPE_COLLECTABLE` giảm xuống nhưng vẫn `> 0`, Engine đẩy con trỏ đó vào **GC Root Buffer** (khởi đầu 10.000 mục và tự mở rộng động nếu tỷ lệ thu hồi thấp).
- Khi Root Buffer đầy, thuật toán **Stop-the-World (STW)** chạy 3 pha: đánh dấu tím (ứng viên) → giảm thử `refcount` nội bộ thành xám → nếu `refcount` thử nghiệm về 0 thì tô trắng (rác thực sự), ngược lại tô đen (còn sống) và phục hồi `refcount` → giải phóng toàn bộ nút trắng.

## 3. Bố cục `zend_string`, `zend_array` (Packed vs Hash) & `zend_object`

Bốn cấu trúc heap quyết định 90% mức tiêu thụ RAM của ứng dụng PHP:

```text
1) zend_string (Variable size, 24+ bytes header):
   [ gc (8B) | h: cached hash (8B) | len (8B) | val[0..len] + '\0' ]
   -> Hash DJBX33A được tính lười 1 lần và cache ngay trong trường `h`.

2) zend_array (struct 56 bytes + vùng dữ liệu arData):
   - Chế độ Hash Array (mảng kết hợp):
     [ arHash: int32_t[-nTableMask..0] ] [ Bucket 0 (32B) | Bucket 1 (32B) | ... ]
     Mỗi Bucket = { zval val (16B), zend_ulong h (8B), zend_string *key (8B) }
   - Chế độ Packed Array (danh sách liên tiếp 0..n-1, PHP 8.2+):
     KHÔNG có arHash! arPacked là mảng phẳng [ zval 0 (16B) | zval 1 (16B) | ... ]
     -> Giảm 50% dung lượng mỗi phần tử và truy cập O(1) trực tiếp bằng chỉ mục!

3) zend_object (40 bytes header + bảng thuộc tính phẳng):
   [ gc (8B) | handle (4B) | ce* (8B) | handlers* (8B) | properties* (8B, lazy NULL) ]
   [ zval properties_table[0] (16B) | zval properties_table[1] (16B) | ... ]
   -> Thuộc tính khai báo sẵn nằm liền kề trên mảng phẳng properties_table[],
      truy cập qua offset nguyên đã tính sẵn lúc biên dịch (O(1), không tra bảng băm).
```

Từ PHP 8.2, thuộc tính động (dynamic properties — gán thuộc tính không khai báo trước lên đối tượng) đã bị đánh dấu deprecated. Lý do không chỉ vì sạch mã nguồn mà còn vì **hiệu năng bộ nhớ**: chỉ cần một thuộc tính động xuất hiện, trường `HashTable *properties` (vốn luôn là `NULL` để tiết kiệm RAM) buộc phải cấp phát một bảng băm đầy đủ cho thực thể đối tượng đó, phá vỡ bố cục phẳng gọn nhẹ của `properties_table[]`.

## 4. Zend Memory Manager (ZendMM) & Vòng đời Cô lập Request

PHP không gọi trực tiếp `malloc()` / `free()` của hệ điều hành cho từng biến. Mọi cấp phát động của mã người dùng đi qua **Zend Memory Manager (ZendMM)** — một bộ cấp phát theo vùng nhớ (arena/slab allocator) thiết kế riêng cho vòng đời request ngắn hạn:
- **Chunk 2 MiB & Page 4 KiB**: ZendMM xin hệ điều hành từng khối lớn 2 MiB (căn chỉnh biên 2 MiB để truy ngược địa chỉ header chunk trong $O(1)$ bằng phép toán bitmask), sau đó cắt thành các trang 4 KiB.
- **3 phân lớp kích thước**: Yêu cầu *Small* ($\le 3072$ byte) được phân vào 30 danh sách tự do (free lists) kích thước cố định; yêu cầu *Large* ($\le 2$ MiB - 4 KiB) cấp theo bội số trang 4 KiB; yêu cầu *Huge* ($> 2$ MiB) ủy quyền thẳng cho `mmap()` của OS.

Sức mạnh đặc trưng nhất của PHP là **Shared-Nothing Request-Isolation Lifecycle**, vận hành qua 4 pha nghiêm ngặt trong mỗi tiến trình worker (PHP-FPM):
1. **`MINIT` (Module Initialization)**: Chạy duy nhất một lần khi tiến trình worker khởi động. Nạp extensions, đăng ký lớp/hàm lõi và gắn kết bộ nhớ chia sẻ OPcache.
2. **`RINIT` (Request Initialization)**: Chạy đầu mỗi HTTP request. Khởi tạo bảng ký hiệu sạch (`EG(symbol_table)`), siêu biến (`$_GET`, `$_POST`, `$_SERVER`) và thiết lập không gian ZendMM rỗng.
3. **Execute**: Thực thi bytecode từ OPcache, cấp phát biến/đối tượng vào arena ZendMM của riêng request hiện tại.
4. **`RSHUTDOWN` (Request Shutdown)**: Chạy cuối mỗi HTTP request. Gọi destructor đối tượng, flush output buffer, đóng các tài nguyên mở và **xả sạch toàn bộ các chunk bộ nhớ request của ZendMM về trạng thái trống trong thời gian $O(1)$**.

:::concept Tại sao PHP-FPM đạt "Zero Leak Across Requests"?
Ngay cả khi mã ứng dụng vô tình quên giải phóng tài nguyên, tạo đồ thị tham chiếu vòng phức tạp hay chứa lỗi rò rỉ logic ở tầng PHP userland, bước `RSHUTDOWN` vẫn đặt lại toàn bộ con trỏ trang của ZendMM và trả các trang dư thừa về hệ điều hành. Một lỗi bộ nhớ hoặc ngoại lệ chưa bắt ở request A tuyệt đối không thể làm nhiễm bẩn trạng thái hay rò rỉ dữ liệu sang request B — đây chính là nền tảng giúp PHP vận hành cực kỳ ổn định suốt nhiều thập kỷ dù chạy trên hàng trăm nghìn codebase đa dạng.
:::

## 5. Đường ống VM, OPcache Shared Memory, Preloading & Tracing JIT (PHP 8.4 IR)

Mỗi tệp PHP đi qua đường ống biên dịch-thực thi 5 tầng trước khi chạm phần cứng CPU:

```text
Source (.php)
   │  [Lexer (re2c) + Parser (Bison)]
   ▼
Abstract Syntax Tree (AST)
   │  [Zend Compiler + SSA/DCE/SCCP Optimizer Passes]
   ▼
zend_op_array (32-byte zend_op instructions, CV/TMP_VAR slots)
   │  [Lưu vào OPcache Shared Memory (SHM) — dùng chung mọi worker]
   ▼
Zend VM Dispatch Loop (Hybrid Call-Threaded / Computed Goto)
   │  [Hot Trace Detector: đếm vòng lặp & lời gọi hàm nóng]
   ▼
Tracing JIT (PHP 8.4 IR Framework -> Register Allocator -> x86_64/ARM64 Native Code)
```

Ba công nghệ tối ưu hóa quyết định tốc độ PHP 8.3/8.4 ở môi trường sản xuất:
- **OPcache Shared Memory**: Bỏ qua hoàn toàn pha Lexer → Parser → Compiler trên các request kế tiếp bằng cách ánh xạ `zend_op_array` và chuỗi bất biến vào một vùng nhớ chia sẻ duy nhất giữa tất cả các tiến trình PHP-FPM. Khi cấu hình `opcache.validate_timestamps=0` trên production, Engine thậm chí không gọi `stat()` kiểm tra tệp nguồn trên đĩa.
- **OPcache Preloading (`opcache.preload`)**: Nạp trước toàn bộ lớp cốt lõi của framework (ví dụ Symfony/Laravel container & routing classes) ngay trong pha khởi động master process. Các liên kết kế thừa, interface và trait được giải quyết vĩnh viễn thành bất biến trong SHM, loại bỏ chi phí nạp lớp và tối ưu hóa lời gọi đa hình trên mọi request.
- **Tracing JIT & IR Framework mới trong PHP 8.4**: PHP hỗ trợ hai chế độ JIT chính cấu hình qua mã số 4 chữ số `opcache.jit` (`CRTO` — CPU flags, Register allocation, Trigger, Optimization): **Function JIT** (`1205`) và **Tracing JIT** (`1255`, mặc định khuyến nghị). Thay vì biên dịch cả một hàm có đầy kiểu động đa hình, Tracing JIT ghi lại chính xác **đường dẫn thực thi nóng (hot trace)** xuyên qua nhiều lời gọi hàm, chuyên biệt hóa kiểu dữ liệu thực tế gặp phải (ví dụ biết chắc `$i` luôn là `IS_LONG`), chèn các điểm kiểm tra bảo vệ (type guards) và biên dịch thẳng sang mã máy. Từ **PHP 8.4**, toàn bộ hạ tầng sinh mã JIT được viết lại trên **IR Framework** độc lập (hỗ trợ biểu diễn trung gian SSA chuẩn mực, tối ưu hóa vòng lặp và cấp phát thanh ghi tối ưu hơn hẳn bộ sinh mã DynASM trực tiếp của PHP 8.0–8.3), đồng thời cấu hình được đơn giản hóa thành `opcache.jit=tracing`.

```ini
; Cấu hình OPcache + Tracing JIT chuẩn sản xuất cho PHP 8.4
[opcache]
opcache.enable=1
opcache.enable_cli=0
opcache.memory_consumption=256
opcache.interned_strings_buffer=32
opcache.max_accelerated_files=20000
opcache.validate_timestamps=0
opcache.preload=/var/www/app/config/preload.php
opcache.preload_user=www-data

; PHP 8.4 Tracing JIT (bật khi dịch vụ có workload CPU-bound hoặc template/serialization nặng)
opcache.jit=tracing
opcache.jit_buffer_size=128M
```

Hiểu rõ `zval` 16 byte, cách ZendMM xả bộ nhớ theo chu kỳ request và vai trò của OPcache SHM là chìa khóa để làm chủ bước chuyển đổi lớn nhất của PHP đương đại ở Chương 5: thoát khỏi giới hạn đồng thời đơn luồng bằng Persistent Workers, Fibers và giao tiếp trực tiếp với mã C qua FFI.
