# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

SQL (Structured Query Language — chuẩn ISO/IEC 9075, phiên bản hiện hành ISO SQL:2023) không phải là ngôn ngữ mệnh lệnh mô tả *cách* duyệt mảng hay cấp phát bộ nhớ, mà là ngôn ngữ khai báo (declarative) dựa trên Đại số Quan hệ (Relational Algebra) và Phép tính Quan hệ (Relational Calculus) của Edgar F. Codd. Lập trình viên hệ thống khi viết SQL thực chất đang khai báo một biểu thức ràng buộc tập hợp bậc cao; trình biên dịch truy vấn (Query Compiler & Cost-Based Optimizer) bên trong DBMS chịu trách nhiệm hạ bậc (lowering) biểu thức đó thành cây toán tử vật lý (physical plan) tối ưu theo chi phí I/O và CPU.

## 1. Thứ tự Từ vựng vs. Thứ tự Đánh giá Logic

Sai lầm phổ biến nhất của kỹ sư chuyển từ ngôn ngữ mệnh lệnh sang SQL là đọc câu truy vấn từ trên xuống dưới theo thứ tự cú pháp. Trên thực tế, chuẩn SQL định nghĩa một đường ống đánh giá logic (logical query evaluation order) hoàn toàn khác với thứ tự viết:

1. `FROM` và các phép `JOIN` (`ON` / `USING`): hình thành tập quan hệ tích Đề-các và lọc theo vị từ nối.
2. `WHERE`: loại bỏ các bộ dữ liệu (tuples) không thỏa điều kiện trước khi phân nhóm. Không được phép tham chiếu bí danh (alias) định nghĩa trong `SELECT` hay hàm tổng hợp.
3. `GROUP BY` (bao gồm `GROUPING SETS`, `ROLLUP`, `CUBE`): phân hoạch tập hàng thành các nhóm khóa.
4. `HAVING`: lọc ở mức nhóm sau khi các hàm tổng hợp (`SUM`, `COUNT`, `AVG`) đã được tính.
5. `WINDOW`: đánh giá các hàm cửa sổ (`OVER (...)`) trên tập hàng còn lại mà không làm sụp đổ số lượng hàng.
6. `SELECT`: chiếu (projection) các biểu thức cột và gán bí danh đầu ra.
7. `DISTINCT` / `DISTINCT ON`: khử trùng lặp trên kết quả đã chiếu.
8. Các toán tử tập hợp (`UNION`, `INTERSECT`, `EXCEPT`): kết hợp nhiều nhánh truy vấn.
9. `ORDER BY`: sắp xếp kết quả đầu ra (có thể tham chiếu bí danh của `SELECT`).
10. `OFFSET ... FETCH NEXT ... ROWS ONLY` (chuẩn ISO thay cho `LIMIT`): cắt lát phân trang.

Hiểu chính xác thứ tự này lý giải tại sao một biểu thức lọc trên kết quả hàm cửa sổ không thể viết trực tiếp trong `WHERE` hay `HAVING` (trừ các hệ quản trị hỗ trợ mệnh đề mở rộng `QUALIFY` như DuckDB, Snowflake hay BigQuery), buộc phải bọc trong một CTE hoặc truy vấn con (subquery).

## 2. Hệ kiểu Mạnh, Bất biến Lược đồ & Ràng buộc Miền

SQL chuẩn hiện đại sở hữu hệ kiểu tĩnh và mạnh (statically and strongly typed) vượt xa vài kiểu cơ bản như `INT` hay `VARCHAR`. Thay vì ép kiểu lỏng lẻo ở tầng ứng dụng, thiết kế SQL chuyên sâu đẩy các bất biến (invariants) nghiệp vụ thẳng xuống tầng lược đồ (schema) bằng `DOMAIN`, kiểu sinh tự động (`GENERATED ALWAYS AS`), kiểu khoảng (`RANGE`/`MULTIRANGE`), và ràng buộc loại trừ (`EXCLUDE`).

- **Số học chính xác vs. Dấu phẩy động**: Luôn dùng `NUMERIC(p, s)` (hoặc `DECIMAL`) cho tiền tệ, tỷ giá và sổ cái kế toán (lưu trữ dạng cơ số 10000 chính xác tuyệt đối, không sai số làm tròn nhị phân). Chỉ dùng `REAL` (IEEE 754 32-bit) và `DOUBLE PRECISION` (64-bit) cho dữ liệu khoa học, tọa độ hoặc vector nhúng.
- **Thời gian & Múi giờ**: `TIMESTAMPTZ` (`TIMESTAMP WITH TIME ZONE`) lưu trữ tức thời tuyệt đối (epoch UTC 64-bit microsecond trong PostgreSQL), chuyển đổi theo múi giờ phiên làm việc khi hiển thị. Ngược lại, `TIMESTAMP` (không múi giờ) chỉ là lịch dân dụng thuần túy, dễ gây sai lệch khi xảy ra quy ước giờ mùa hè (DST).
- **Chuỗi, Collation & Dữ liệu Bán cấu trúc**: Trong PostgreSQL và nhiều engine hiện đại, `VARCHAR(n)` và `TEXT` chia sẻ cùng cấu trúc lưu trữ `varlena`; chỉ khác ràng buộc kiểm tra độ dài. Thuộc tính `COLLATE` (như `C`, `en-US-x-icu` hay collation không xác định) quyết định trực tiếp thứ tự sắp xếp của chỉ mục B+Tree. Bên cạnh đó, `JSONB` (nhị phân đã phân tích cú pháp, hỗ trợ đánh chỉ mục GIN) và mảng đồng nhất (`TEXT[]`, `BIGINT[]`) cho phép lưu cấu trúc lồng nhau mà vẫn giữ tính nguyên tử ACID.

```sql
-- Định nghĩa miền giá trị bất biến (Domain) & kiểu liệt kê
CREATE DOMAIN iso_currency AS CHAR(3)
    CHECK (VALUE ~ '^[A-Z]{3}$');

CREATE DOMAIN positive_amount AS NUMERIC(18, 4)
    CHECK (VALUE > 0);

-- Bảng sổ cái với cột sinh tự động, khoảng thời gian không chồng lấn & JSONB
CREATE TABLE ledger_reservations (
    reservation_id  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id      UUID NOT NULL,
    currency        iso_currency NOT NULL,
    unit_price      positive_amount NOT NULL,
    quantity        INTEGER NOT NULL CHECK (quantity > 0),
    -- Cột sinh bất biến được lưu vật lý (ISO SQL:2023 hỗ trợ STORED & VIRTUAL)
    gross_amount    NUMERIC(20, 4) GENERATED ALWAYS AS (unit_price * quantity) STORED,
    valid_during    TSTZRANGE NOT NULL,
    metadata        JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    -- Ràng buộc loại trừ ở tầng index GiST: cấm đặt chỗ chồng lấn thời gian trên cùng tài khoản
    CONSTRAINT no_overlapping_window
        EXCLUDE USING gist (
            account_id WITH =,
            valid_during WITH &&
        ),
    -- Ràng buộc kiểm tra cấu trúc JSONB tối thiểu
    CONSTRAINT metadata_is_object
        CHECK (jsonb_typeof(metadata) = 'object')
);
```

Ràng buộc `DEFERRABLE INITIALLY DEFERRED` cho phép hoãn kiểm tra tính duy nhất (`UNIQUE`) hoặc khóa ngoại (`FOREIGN KEY`) tới thời điểm `COMMIT`, giải quyết bài toán hoán đổi khóa (swap) hoặc chèn chu trình hai chiều trong cùng một giao dịch mà không cần tắt ràng buộc toàn cục.

## 3. Logic Ba Giá trị (3VL), Toán tử Tập hợp & Phép nối

Trong đại số quan hệ lý thuyết, mọi vị từ đều trả về `TRUE` hoặc `FALSE`. Tuy nhiên, SQL đưa khái niệm `NULL` vào mọi kiểu dữ liệu để biểu thị "giá trị chưa biết hoặc không tồn tại", dẫn đến **Logic Ba Giá trị (Three-Valued Logic — 3VL)** gồm `TRUE`, `FALSE` và `UNKNOWN`.

:::concept Đại số Quan hệ Khai báo & Logic Ba Giá trị (3VL)
Trong 3VL của SQL, mọi phép so sánh trực tiếp với `NULL` (`NULL = NULL`, `NULL <> 5`, `NULL > 0`) đều trả về `UNKNOWN`, không phải `TRUE` hay `FALSE`. Mệnh đề `WHERE` và `HAVING` chỉ giữ lại các hàng đánh giá ra `TRUE` (loại bỏ cả `FALSE` lẫn `UNKNOWN`), trong khi ràng buộc `CHECK` của bảng lại chỉ từ chối hàng đánh giá ra `FALSE` (nghĩa là `UNKNOWN` được phép đi qua `CHECK`). Sự bất đối xứng này cùng bảng chân trị `FALSE AND UNKNOWN = FALSE`, `TRUE OR UNKNOWN = TRUE`, `NOT UNKNOWN = UNKNOWN` là nguồn gốc của hàng loạt lỗi logic thầm lặng khi dùng `NOT IN (SELECT ...)` với tập con có thể chứa `NULL`.
:::

Để viết truy vấn an toàn tuyệt đối trước `NULL`, chuẩn SQL cung cấp vị từ `IS DISTINCT FROM` và `IS NOT DISTINCT FROM` (xem hai giá trị `NULL` là bằng nhau và trả về kết quả nhị phân `TRUE`/`FALSE`), cùng `COALESCE(a, b, ...)` (trả về giá trị đầu tiên khác `NULL`) và `NULLIF(a, b)` (trả về `NULL` nếu `a = b`, đặc biệt hữu ích để chống lỗi chia cho 0: `total / NULLIF(cnt, 0)`).

Về ngữ nghĩa tập hợp (Set vs. Bag semantics), SQL trên thực tế vận hành trên **đa tập (multiset/bag)** chứ không phải tập hợp thuần túy: bảng có thể chứa hàng trùng lặp nếu thiếu khóa chính. Các toán tử `UNION`, `INTERSECT`, `EXCEPT` mặc định thực hiện bước khử trùng lặp (tốn một phép `HashAggregate` hoặc `Sort + Unique`), còn biến thể `UNION ALL`, `INTERSECT ALL`, `EXCEPT ALL` bảo toàn bội số và tránh hoàn toàn chi phí khử trùng.

```sql
-- 1. Anti-join an toàn trước NULL: dùng NOT EXISTS thay vì NOT IN
-- 2. Phân nhóm đa chiều bằng GROUPING SETS và lọc cục bộ bằng FILTER (WHERE ...)
SELECT
    COALESCE(d.region, 'ALL_REGIONS')                     AS region,
    COALESCE(d.tier, 'ALL_TIERS')                         AS tier,
    GROUPING(d.region, d.tier)                            AS grouping_bitmask,
    COUNT(*)                                              AS total_orders,
    COUNT(*) FILTER (WHERE o.status = 'settled')          AS settled_orders,
    SUM(o.amount) FILTER (WHERE o.status = 'settled')     AS settled_volume,
    SUM(o.amount) / NULLIF(COUNT(*), 0)                   AS avg_ticket
FROM orders AS o
INNER JOIN departments AS d
    ON d.dept_id = o.dept_id
WHERE o.region_override IS NOT DISTINCT FROM d.region
  AND NOT EXISTS (
      SELECT 1
      FROM fraud_blocklist AS fb
      WHERE fb.account_id = o.account_id
  )
GROUP BY GROUPING SETS (
    (d.region, d.tier),
    (d.region),
    ()
)
HAVING COUNT(*) >= 10
ORDER BY grouping_bitmask ASC, settled_volume DESC NULLS LAST;
```

Lưu ý mệnh đề `FILTER (WHERE ...)` chuẩn ISO SQL:2003 (được PostgreSQL, SQLite, DuckDB hỗ trợ đầy đủ) vừa ngắn gọn vừa nhanh hơn biểu thức cũ `SUM(CASE WHEN ... THEN ... ELSE 0 END)` vì bộ thực thi có thể bỏ qua bước cập nhật trạng thái tích lũy (aggregate transition function) hoàn toàn đối với hàng không thỏa điều kiện. Mệnh đề `NULLS LAST` / `NULLS FIRST` trong `ORDER BY` đảm bảo tính xác định xuyên suốt các hệ quản trị (PostgreSQL mặc định `NULLS LAST` khi `ASC`, ngược với MySQL và SQL Server).

## 4. Biểu thức Điều khiển, DML Nguyên tử & Hàm Chuẩn ISO SQL:2023

SQL không có câu lệnh rẽ nhánh `if/else` bên trong biểu thức truy vấn; thay vào đó, `CASE` là một biểu thức thuần túy trả về một giá trị kiểu chung (common supertype) có đánh giá đoản mạch (short-circuit evaluation — tuy nhiên không tuyệt đối khi optimizer viết lại hoặc đẩy biểu thức hằng số trước bước lọc, ví dụ phép chia cho `0` ở biểu thức hằng).

Đối với hàm tái sử dụng (Routines), chuẩn ISO SQL:2023 định nghĩa cú pháp thân hàm chuẩn `BEGIN ATOMIC ... END` (PostgreSQL 14+ hỗ trợ hoàn toàn). Khác với hàm dùng chuỗi văn bản trước đây, thân hàm `BEGIN ATOMIC` được phân tích cú pháp (parse) và theo dõi phụ thuộc ngay tại thời điểm `CREATE FUNCTION`: hệ quản trị ngăn chặn việc xóa cột hay đổi tên bảng đang được hàm tham chiếu. Đồng thời, phân loại tính biến động (`IMMUTABLE`, `STABLE`, `VOLATILE`) là hợp đồng sống còn với Query Optimizer: chỉ hàm `IMMUTABLE` mới được phép gấp hằng số (constant folding) hoặc dùng trong chỉ mục biểu thức (expression index), và hàm SQL thuần túy đơn giản còn có thể được **inline** trực tiếp vào cây đại số truy vấn của người gọi để tận dụng chỉ mục bảng gốc.

```sql
-- Hàm bảng (Table-Valued Function) theo cú pháp ISO SQL:2023 BEGIN ATOMIC
-- Trình tối ưu có thể theo dõi phụ thuộc lược đồ tĩnh và tối ưu hóa kế hoạch nội tuyến
CREATE OR REPLACE FUNCTION active_account_exposure(
    p_currency iso_currency,
    p_as_of    TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
)
RETURNS TABLE (
    account_id    UUID,
    open_count    BIGINT,
    total_gross   NUMERIC(20, 4),
    risk_band     TEXT
)
LANGUAGE sql
STABLE
PARALLEL SAFE
BEGIN ATOMIC
    SELECT
        r.account_id,
        COUNT(*) AS open_count,
        SUM(r.gross_amount) AS total_gross,
        CASE
            WHEN SUM(r.gross_amount) >= 1000000 THEN 'CRITICAL'
            WHEN SUM(r.gross_amount) >= 100000  THEN 'ELEVATED'
            ELSE 'NORMAL'
        END AS risk_band
    FROM ledger_reservations AS r
    WHERE r.currency = p_currency
      AND r.valid_during @> p_as_of
    GROUP BY r.account_id;
END;

-- DML nguyên tử kết hợp RETURNING để loại bỏ round-trip đọc lại dữ liệu
INSERT INTO ledger_reservations (account_id, currency, unit_price, quantity, valid_during)
VALUES (
    '550e8400-e29b-41d4-a716-446655440000',
    'USD',
    250.0000,
    4,
    tstzrange(CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '7 days', '[)')
)
RETURNING reservation_id, gross_amount, created_at;
```

Nhãn `PARALLEL SAFE` báo cho bộ lập kế hoạch rằng hàm không sửa đổi trạng thái phiên và không truy cập dữ liệu cục bộ không an toàn đa tiến trình, cho phép thực thi song song trên nhiều worker mà không bị rơi về kế hoạch tuần tự đơn luồng. Đây chính là ranh giới giữa việc "viết SQL cho chạy được" và viết SQL cộng tác trực tiếp với trình biên dịch cơ sở dữ liệu.
