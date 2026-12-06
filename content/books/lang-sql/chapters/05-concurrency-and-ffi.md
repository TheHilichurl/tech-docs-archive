# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Khác với các ngôn ngữ lập trình hệ thống giải quyết đồng thời bằng luồng (thread), kênh truyền (channel) hay khóa mutex cấp bộ nhớ, SQL trừu tượng hóa toàn bộ bài toán tranh chấp đa tiến trình thành khái niệm **Giao dịch nguyên tử (ACID Transactions)** vận hành trên **MVCC (Multi-Version Concurrency Control)** và **WAL (Write-Ahead Logging)**. Đồng thời, để vượt qua giới hạn của ngôn ngữ khai báo khi cần tính toán mật độ cao hoặc tích hợp nguồn dữ liệu ngoài, hệ sinh thái RDBMS cung cấp tầng **FFI native C/Rust ABI**, **SQL/MED Foreign Data Wrappers** và giao thức nhị phân tốc độ cao.

## 1. MVCC, WAL (ARIES) & Bất thường Write Skew dưới Snapshot Isolation

Động cơ giúp cơ sở dữ liệu hiện đại phục vụ hàng chục nghìn phiên đọc/ghi đồng thời mà không khóa cứng toàn bảng là **MVCC**: thay vì ghi đè dữ liệu tại chỗ và buộc người đọc phải chờ khóa (Two-Phase Locking thuần túy), mỗi thao tác `UPDATE` hoặc `DELETE` tạo ra một phiên bản dữ liệu mới gắn thẻ Transaction ID (`xmin` — giao dịch sinh ra nó, `xmax` — giao dịch kết liễu nó). Mỗi giao dịch đọc nhận một **Snapshot** chụp danh sách các giao dịch đang chạy tại thời điểm bắt đầu và chỉ nhìn thấy các phiên bản đã `COMMIT` hợp lệ với snapshot đó. Do đó, **đọc không bao giờ chặn ghi, và ghi không bao giờ chặn đọc**.

Để bảo đảm tính bền vững (Durability — chữ D trong ACID) khi mất điện đột ngột mà không phải ghi ngẫu nhiên từng trang 8 KB xuống đĩa trên mỗi lần `COMMIT`, engine áp dụng nguyên lý **WAL (Write-Ahead Logging)** theo thuật toán **ARIES**: mọi biến đổi trên trang bộ đệm RAM đều phải được ghi bản ghi nhật ký tuần tự và ép `fsync()` xuống đĩa trước khi giao dịch báo thành công. Kèm theo đó là cơ chế **Full-Page Writes** (ghi trọn ảnh trang 8 KB vào WAL ở lần sửa đầu tiên sau mỗi checkpoint) nhằm phòng chống hiện tượng *torn page* (trang bị xé nửa do kích thước trang 8 KB của DB lớn hơn sector 4 KB của phần cứng lưu trữ).

Tuy nhiên, MVCC với mức cô lập **Snapshot Isolation** (được ánh xạ vào `REPEATABLE READ` trong PostgreSQL, Oracle và MySQL InnoDB) vẫn tồn tại một lỗ hổng đồng thời tinh vi và nguy hiểm bậc nhất: **Write Skew (Lệch ghi)**.

:::concept Snapshot Isolation vs. Serializable Snapshot Isolation (SSI) & Write Skew
Giả sử quy tắc bệnh viện bắt buộc luôn có ít nhất 1 bác sĩ trực ca. Hiện có hai bác sĩ A và B cùng đang trực (`on_call = true`). Hai giao dịch T1 (bác sĩ A xin nghỉ) và T2 (bác sĩ B xin nghỉ) bắt đầu đồng thời dưới mức `REPEATABLE READ`: cả hai cùng đọc snapshot thấy `COUNT(*) = 2 >= 2`, nên T1 cập nhật hàng của A thành `false` và T2 cập nhật hàng của B thành `false`. Vì hai giao dịch sửa đổi *hai hàng hoàn toàn khác nhau*, bộ kiểm tra xung đột ghi–ghi (First-Committer-Wins) của Snapshot Isolation không phát hiện tranh chấp và cho phép cả hai `COMMIT` thành công! Kết quả: số bác sĩ trực tụt về `0`, vi phạm bất biến toàn hệ thống. Để triệt tiêu Write Skew mà không quay về khóa bi quan chặn đọc, PostgreSQL triển khai **SSI (Serializable Snapshot Isolation)** ở mức `SERIALIZABLE`: theo dõi đồ thị cạnh phụ thuộc đọc–ghi (*rw-antidependency*) qua khóa nhẹ `SIREAD` không chặn, và chủ động hủy một giao dịch với mã `SQLSTATE 40001` khi phát hiện cấu trúc hai cạnh liên tiếp nguy hiểm (*dangerous structure*).
:::

Trong thực chiến sản xuất, kỹ sư lựa chọn giữa hai mô hình kiểm soát đồng thời rõ ràng:
- **Mô hình Lạc quan chuẩn hóa (`ISOLATION LEVEL SERIALIZABLE`)**: Đảm bảo mọi lịch trình đồng thời tương đương với một thứ tự tuần tự tuyệt đối; tầng ứng dụng bắt buộc bọc giao dịch trong vòng lặp retry khi gặp `SQLSTATE 40001`.
- **Mô hình Khóa Bi quan Mức Hàng & Hàng đợi (`SELECT ... FOR UPDATE SKIP LOCKED`)**: Chủ động khóa các bản ghi nguồn hoặc khóa tư vấn (`pg_advisory_xact_lock`) để tuần tự hóa tranh chấp trên cùng nhóm nghiệp vụ. Đặc biệt, mệnh đề **`FOR UPDATE SKIP LOCKED`** (chuẩn PostgreSQL 9.5+, MySQL 8+, Oracle) cho phép xây dựng hệ thống hàng đợi tác vụ (transactional job queue / outbox pattern) trực tiếp trên SQL với hàng trăm worker cạnh tranh mà không hề bị nghẽn khóa hàng đầu.

```sql
-- Kịch bản 1: Triệt tiêu Write Skew bằng mức cô lập SERIALIZABLE (SSI)
BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE;

-- Kiểm tra bất biến trên toàn tập bác sĩ trực ca
SELECT COUNT(*) FROM on_call_doctors WHERE shift_id = 42 AND is_on_call = TRUE;
-- Nếu kết quả >= 2, thực hiện cập nhật; giao dịch đồng thời thứ hai sẽ bị hủy với SQLSTATE 40001
UPDATE on_call_doctors
SET is_on_call = FALSE
WHERE shift_id = 42 AND doctor_id = 101;

COMMIT;

-- Kịch bản 2: Hàng đợi tác vụ đa worker không tranh chấp với FOR UPDATE SKIP LOCKED
WITH next_batch AS (
    SELECT job_id
    FROM outbox_jobs
    WHERE status = 'PENDING'
      AND scheduled_at <= CURRENT_TIMESTAMP
    ORDER BY priority DESC, scheduled_at ASC
    FOR UPDATE SKIP LOCKED
    FETCH FIRST 50 ROWS ONLY
)
UPDATE outbox_jobs AS j
SET status = 'PROCESSING',
    locked_at = CURRENT_TIMESTAMP,
    worker_id = 'worker-node-07'
FROM next_batch AS nb
WHERE j.job_id = nb.job_id
RETURNING j.job_id, j.payload, j.attempts;
```

## 2. Biên giới Native (FFI): C/Rust Extensions & `MemoryContext`

Khi truy vấn SQL cần thực thi các thuật toán mật độ CPU cao (như băm CRC32C bằng tập lệnh phần cứng SSE4.2, tìm kiếm vector HNSW trong `pgvector`, hay xử lý hình học không gian PostGIS), việc kéo hàng triệu dòng qua TCP socket sang ứng dụng để tính rồi ghi ngược lại là thảm họa băng thông. PostgreSQL và nhiều RDBMS hỗ trợ nạp trực tiếp thư viện động native (`.so` trên Linux, `.dll` trên Windows) vào không gian địa chỉ của tiến trình backend thông qua **V1 Calling Convention ABI**.

Điểm thiết kế xuất sắc của FFI tầng database là hệ thống quản lý bộ nhớ **`MemoryContext`** (mô hình Arena Allocator phân cấp): mã C hoặc Rust (thông qua framework an toàn **pgrx**) không dùng `malloc`/`free` trần mà cấp phát bằng `palloc()` trên ngữ cảnh hiện hành (`PerTupleContext`, `TransactionContext`). Khi xử lý xong một tuple hoặc khi xảy ra ngoại lệ `ereport(ERROR, ...)` (nhảy stack bằng `siglongjmp`), toàn bộ vùng nhớ tạm tự động được thu hồi trong $O(1)$ mà không thể gây rò rỉ bộ nhớ.

```c
/* Tệp: fast_hash.c — Biên dịch thành thư viện động native (.so) cho PostgreSQL V1 ABI */
#include "postgres.h"
#include "fmgr.h"
#include "utils/builtins.h"
#include "port/pg_crc32c.h"

PG_MODULE_MAGIC; /* Xác thực tương thích ABI phiên bản PostgreSQL khi dlopen() */

PG_FUNCTION_INFO_V1(pg_fast_crc32c);

Datum
pg_fast_crc32c(PG_FUNCTION_ARGS)
{
    /* Truy xuất đối số dạng varlena (BYTEA) mà không copy không cần thiết */
    bytea *input = PG_GETARG_BYTEA_PP(0);
    const char *data = VARDATA_ANY(input);
    size_t len = VARSIZE_ANY_EXHDR(input);

    pg_crc32c crc;
    INIT_CRC32C(crc);
    COMP_CRC32C(crc, data, len); /* Tự động hạ bậc sang lệnh CPU SSE4.2/ARM CRC32 */
    FIN_CRC32C(crc);

    /* Giải phóng bản sao detoasted nếu có; bộ nhớ khác tự dọn bởi PerTupleContext */
    PG_FREE_IF_COPY(input, 0);
    PG_RETURN_INT64((int64) crc);
}
```

Sau khi biên dịch thư viện động và đặt vào thư mục thư viện của server, hàm native được gắn vào hệ kiểu SQL với đầy đủ hợp đồng tối ưu hóa (`STRICT` cho phép bỏ qua gọi hàm C khi đầu vào `NULL`, `IMMUTABLE` và `PARALLEL SAFE` cho phép chạy trên expression index và parallel workers):

```sql
-- Đăng ký hàm native FFI vào không gian tên SQL
CREATE OR REPLACE FUNCTION crypto.fast_crc32c(payload BYTEA)
RETURNS BIGINT
AS '/usr/lib/postgresql/17/lib/fast_hash.so', 'pg_fast_crc32c'
LANGUAGE C
IMMUTABLE
STRICT
PARALLEL SAFE;

-- Liên thông nguồn dữ liệu ngoài chuẩn ISO SQL/MED (Foreign Data Wrapper)
CREATE EXTENSION IF NOT EXISTS postgres_fdw;

CREATE SERVER analytics_shard
    FOREIGN DATA WRAPPER postgres_fdw
    OPTIONS (host '10.20.0.15', port '5432', dbname 'warehouse', fetch_size '5000');

CREATE FOREIGN TABLE ext_daily_metrics (
    metric_date DATE NOT NULL,
    tenant_id   UUID NOT NULL,
    revenue_usd NUMERIC(18, 2)
) SERVER analytics_shard
  OPTIONS (schema_name 'public', table_name 'daily_metrics');
```

## 3. Giao thức Mạng Nhị phân, Streaming `COPY` & ADBC Zero-Copy

Ở chiều ngược lại — giao tiếp giữa tiến trình ứng dụng và máy chủ SQL — hiệu năng biên giới phụ thuộc vào giao thức dây dẫn (Wire Protocol):
- **Extended Query Protocol (Binary Bind)**: Giao thức PostgreSQL v3 tách biệt rõ thông điệp `Parse` (gửi khung SQL có tham số hóa), `Bind` (truyền dữ liệu nhị phân thuần không chuyển đổi sang chuỗi văn bản) và `Execute`. Cách làm này vừa loại bỏ hoàn toàn nguy cơ SQL Injection ở tầng cấu trúc ngữ pháp, vừa tiết kiệm CPU chuyển đổi chuỗi cho kiểu `UUID`, `TIMESTAMPTZ`, `BYTEA` và vector `float32[]`.
- **Bulk Ingestion qua `COPY ... FROM STDIN (FORMAT binary)`**: Thay vì phát hàng trăm nghìn câu `INSERT` riêng lẻ chịu độ trễ khứ hồi mạng (RTT) và phân tích cú pháp lặp lại, giao thức streaming `COPY` đẩy thẳng luồng nhị phân vào bộ nạp trang Heap, đạt thông lượng hàng trăm nghìn tới hơn một triệu bản ghi mỗi giây trên một kết nối duy nhất.
- **ADBC (Arrow Database Connectivity)**: Chuẩn kết nối thế hệ mới năm 2025–2026 thay thế ODBC/JDBC cho tải phân tích. Thay vì tuần tự hóa dữ liệu cột thành từng hàng rồi ứng dụng Python/Rust phải chuyển ngược lại thành mảng cột (tốn 70–80% thời gian CPU cho việc chuyển đổi định dạng), ADBC truyền trực tiếp các vùng đệm bộ nhớ cột **Apache Arrow** (IPC/Flight SQL) theo chuẩn C Data Interface zero-copy xuyên suốt giữa DuckDB, PostgreSQL, Snowflake và tầng khoa học dữ liệu.
