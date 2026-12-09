# Chương 0: Cẩm nang Cú pháp Thực tế SQL — Từ Số 0 đến Tự viết Chương trình

Nếu quen Python, JavaScript hay C, bạn thường viết lệnh theo kiểu: "lặp qua danh sách, kiểm tra điều kiện rồi in ra". **SQL (Structured Query Language)** dùng tư duy ngược lại: bạn chỉ khai báo **muốn lấy dữ liệu gì** từ các bảng; bộ tối ưu của hệ quản trị cơ sở dữ liệu (DBMS) sẽ tự chọn đường chạy.

Tài liệu này theo chuẩn **ISO SQL:2023**, chạy ngay trên **PostgreSQL**, **SQLite** và **DuckDB**. Học xong chương này, bạn sẽ hiểu từng ký hiệu và tự viết được truy vấn thực tế trước khi đọc nội tại ở Chương 1–6.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

File `.sql` **không cần hàm `main()`** hay import thư viện. Bạn viết các câu lệnh nối tiếp nhau, kết thúc mỗi lệnh bằng dấu chấm phẩy `;`. Lưu mã thành `hello.sql` rồi chạy bằng một trong ba lệnh sau:

```bash
sqlite3 demo.db ".read hello.sql"                    # SQLite (nhẹ, không cần server)
duckdb -c "SELECT 'Xin chào SQL!' AS loi_chao;"     # DuckDB (phân tích nhanh, đọc CSV)
psql -d mydb -f hello.sql                            # PostgreSQL (chạy trên DB mydb)
```

Chương trình SQL tối thiểu minh họa chú thích, nhập dữ liệu vào bảng và xuất kết quả:

```sql
-- Chú thích một dòng: trình thực thi bỏ qua phần sau dấu --
/* Chú thích nhiều dòng: dùng cho giải thích dài hoặc tạm khóa lệnh */

-- 1. Xuất trực tiếp một dòng kết quả (tương đương print)
SELECT 'Xin chào SQL!' AS loi_chao, 2026 AS nam_hien_tai;

-- 2. Tạo bảng để lưu dữ liệu đầu vào
CREATE TABLE guests (
    id INTEGER PRIMARY KEY,
    full_name TEXT NOT NULL
);

-- 3. Nhập dữ liệu vào bảng (Input)
INSERT INTO guests (id, full_name)
VALUES (1, 'Nguyễn Minh Anh'), (2, 'Trần Quốc Bảo');

-- 4. Truy vấn và xuất dữ liệu (Output)
SELECT id, full_name FROM guests;
```

**Giải thích ký hiệu và từ khóa:**
- `--` và `/* ... */`: **Chú thích** (MySQL đòi khoảng trắng sau `--`).
- `;`: **Kết thúc câu lệnh**; thiếu `;` trong `psql`/`sqlite3` khiến shell chờ bạn gõ tiếp.
- `'...'` vs `"..."`: Chuỗi SQL dùng **nháy đơn `'...'`**; nháy kép `"..."` bọc tên bảng/cột đặc biệt.
- `SELECT ... AS ...`: Hiển thị dữ liệu và đặt **bí danh (alias)** cho cột kết quả.
- **Nhập/Xuất (I/O)**: "Nhập" bằng `CREATE TABLE` + `INSERT INTO` (hoặc nạp CSV qua `\copy` ở `psql`, `.import` ở `sqlite3`, `SELECT * FROM 'data.csv'` ở DuckDB); "xuất" bằng `SELECT`.
- **Hoa/thường**: Từ khóa không phân biệt hoa/thường, nhưng nên viết **HOA** cho từ khóa và **thường** cho tên bảng/cột.

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Dữ liệu SQL nằm trong **cột của bảng** với **kiểu tĩnh bắt buộc**. Khi cần "hằng số" hoặc "biến tạm" trong truy vấn, hãy dùng **CTE (`WITH ...`)** hoặc tham số truy vấn (`` `$1` `` ở PostgreSQL, `?` ở SQLite/DuckDB khi gọi từ app).

**Các kiểu dữ liệu nền tảng:**
1. **`INTEGER` / `INT`, `BIGINT`**: Số nguyên (`BIGINT` cho ID lớn vượt 2,1 tỷ).
2. **`NUMERIC(p, s)` / `DECIMAL(p, s)`**: Số chính xác tuyệt đối với `p` tổng chữ số, `s` số lẻ. **Luôn dùng cho tiền tệ** để tránh sai số nhị phân (`0.1 + 0.2`).
3. **`REAL`, `DOUBLE PRECISION`**: Số thực dấu phẩy động cho tọa độ, đo đạc khoa học.
4. **`TEXT`, `VARCHAR(n)`, `CHAR(n)`**: Chuỗi dài tùy ý (`TEXT`), tối đa `n` ký tự (`VARCHAR`), hoặc cố định đúng `n` ký tự (`CHAR`, như `'KH001'`).
5. **`BOOLEAN`**: Giá trị `TRUE` / `FALSE` (SQLite lưu ngầm `1`/`0` nhưng hiểu cả `TRUE`/`FALSE`).
6. **`DATE`, `TIMESTAMP`, `TIMESTAMPTZ`**: Ngày chuẩn ISO `'YYYY-MM-DD'`; ưu tiên `TIMESTAMPTZ` (kèm múi giờ) cho thời điểm giao dịch.
7. **`NULL`**: Nghĩa là **"chưa biết / không có giá trị"**, khác hoàn toàn `0` hay `''`.

**Ép kiểu tường minh**: Dùng chuẩn ISO `CAST(x AS kieu)` hoặc viết tắt `x::kieu` (PostgreSQL, DuckDB).

```sql
CREATE TABLE invoices (
    id INTEGER PRIMARY KEY,
    sku CHAR(5) NOT NULL,                   -- Mã cố định 5 ký tự, cấm NULL
    title VARCHAR(100) NOT NULL,            -- Chuỗi tối đa 100 ký tự
    unit_price NUMERIC(12, 2) NOT NULL,     -- Tiền tệ chính xác tuyệt đối
    qty INTEGER NOT NULL DEFAULT 1,         -- Mặc định 1 nếu bỏ trống
    discount_rate REAL,                     -- Cho phép NULL nếu chưa giảm giá
    is_paid BOOLEAN NOT NULL DEFAULT FALSE,
    issued_date DATE NOT NULL               -- Định dạng 'YYYY-MM-DD'
);

INSERT INTO invoices VALUES
    (1, 'KB001', 'Bàn phím cơ', 1250000.00, 2, 0.10, TRUE, '2026-12-08'),
    (2, 'MS002', 'Chuột không dây', 450000.50, 1, NULL, FALSE, '2026-12-08');

WITH config AS (SELECT 0.08 AS vat_rate)   -- Hằng số VAT dùng chung cho truy vấn
SELECT
    i.id, i.title,
    CAST(i.qty AS NUMERIC) * i.unit_price AS subtotal,
    COALESCE(i.discount_rate, 0) AS applied_discount,
    ROUND(CAST(i.qty * i.unit_price * (1 - COALESCE(i.discount_rate, 0)) * (1 + c.vat_rate) AS NUMERIC), 2) AS total_vat
FROM invoices AS i
CROSS JOIN config AS c
WHERE i.discount_rate IS NULL OR i.is_paid = TRUE;
```

Kiểm tra rỗng bắt buộc viết **`IS NULL`** hoặc **`IS NOT NULL`**, không dùng `= NULL`.

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

- **Số học**: `+`, `-`, `*`, `/`, `%`. Lưu ý `5 / 2` trong Postgres/SQLite chia nguyên ra `2`; muốn ra `2.5` viết `5.0 / 2` hoặc `CAST(5 AS NUMERIC) / 2`.
- **So sánh**: `=`, `<>` (`!=`), `<`, `<=`, `>`, `>=`, `BETWEEN a AND b` (gồm cả 2 đầu), `IN ('A', 'B')`, `LIKE 'Ng%'` (`%` nhiều ký tự, `_` 1 ký tự).
- **Logic & Chuỗi**: `NOT` > `AND` > `OR` (luôn bọc `(...)` khi trộn `AND`/`OR`). Nối chuỗi dùng `||` (ISO, Postgres, SQLite, DuckDB) hoặc `CONCAT(a, b)` (MySQL).
- **Rẽ nhánh `CASE WHEN ... THEN ... ELSE ... END`**: Thay thế `if/elif/else` và `switch/match`. Bộ đôi xử lý rỗng: `COALESCE(a, b, 0)` lấy giá trị khác `NULL` đầu tiên; `NULLIF(a, b)` trả `NULL` nếu `a = b` (chặn lỗi chia `0`).
- **Vòng lặp**: SQL chạy **theo tập hợp (set-based)** nên `SELECT`/`UPDATE`/`DELETE` tự xử lý mọi hàng thỏa `WHERE` không cần `for`/`while`. Khi cần sinh dãy hoặc duyệt cây, dùng **`WITH RECURSIVE`** hoặc `generate_series(1, 5)` (Postgres/DuckDB); vòng lặp `FOR`/`WHILE` chỉ dùng trong PL/pgSQL (`DO $$ ... END $$;`).

```sql
-- 1. Vòng lặp tạo bảng cửu chương 5 bằng CTE đệ quy (PostgreSQL / SQLite / DuckDB)
WITH RECURSIVE counter(i) AS (
    SELECT 1                    -- Khởi tạo i = 1
    UNION ALL
    SELECT i + 1 FROM counter   -- Bước lặp i = i + 1
    WHERE i < 5                 -- Điều kiện dừng khi i = 5
)
SELECT i, i * 5 AS times_five FROM counter;

-- 2. Rẽ nhánh CASE WHEN và chống chia cho 0 bằng NULLIF
WITH scores(student, score, attempts) AS (
    VALUES ('Lan', 92, 2), ('Hùng', 74, 1), ('Mai', 48, 0), ('Đức', NULL, 1)
)
SELECT
    student, score,
    CASE
        WHEN score IS NULL THEN 'Chưa thi'
        WHEN score >= 85 THEN 'Giỏi'
        WHEN score >= 65 THEN 'Khá'
        ELSE 'Cần cố gắng'
    END AS rank_label,
    ROUND(CAST(COALESCE(score, 0) * 1.0 / NULLIF(attempts, 0) AS NUMERIC), 1) AS avg_per_attempt
FROM scores
WHERE (score BETWEEN 40 AND 100) OR score IS NULL;
```

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

- **PostgreSQL**: Dùng `CREATE OR REPLACE FUNCTION` (`LANGUAGE SQL` hoặc `plpgsql`), hỗ trợ kiểu tham số, **giá trị mặc định (`DEFAULT`)**, trả về giá trị đơn hoặc bảng (`RETURNS TABLE`). Tác vụ có transaction riêng dùng `CREATE PROCEDURE` và gọi qua `CALL`.
- **DuckDB**: Dùng `CREATE MACRO ham(a, b := 0.1) AS ...;` rất gọn như inline function.
- **SQLite**: Không tạo hàm bằng SQL thuần (phải đăng ký từ Python/C/Go); thay vào đó dùng **`CREATE VIEW`** hoặc **CTE (`WITH`)** để tái sử dụng logic.

Tương đương **lambda / closure** trong SQL là truy vấn con tương quan, **`LATERAL` join** (đọc được cột của bảng trái) và **Window Functions** (`SUM(x) OVER (PARTITION BY dept)`).

```sql
-- [PostgreSQL] Hàm có kiểu tham số rõ ràng và giá trị mặc định
CREATE OR REPLACE FUNCTION calc_final_price(
    base_price NUMERIC,
    discount_rate NUMERIC DEFAULT 0.10
) RETURNS NUMERIC LANGUAGE SQL AS $$
    SELECT ROUND(base_price * (1 - discount_rate), 2);
$$;

SELECT calc_final_price(500000, 0.25) AS sale_price, calc_final_price(500000) AS default_price;

-- [Chuẩn SQL / chạy cả SQLite, DuckDB, PostgreSQL] Đóng gói logic bằng VIEW
CREATE VIEW v_discounted_items AS
SELECT title, unit_price, ROUND(CAST(unit_price * 0.90 AS NUMERIC), 2) AS member_price
FROM invoices;
```

*(Cặp dấu `` `$$ ... $$` `` trong PostgreSQL bọc thân hàm để viết `'...'` bên trong không bị lỗi cú pháp.)*

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Cấu trúc trung tâm của SQL là **Bảng (`TABLE`)** cùng 4 thao tác **CRUD**:
- **Create (`INSERT INTO ... VALUES`)**: Chèn nhiều dòng cùng lúc; hỗ trợ `RETURNING *` (Postgres, SQLite 3.35+, DuckDB).
- **Read (`SELECT ... JOIN ... GROUP BY ... HAVING ... ORDER BY ... LIMIT`)**: `INNER JOIN` lấy phần giao; `LEFT JOIN` giữ nguyên bảng trái; `GROUP BY` gom nhóm; `HAVING` lọc nhóm; `ORDER BY` sắp xếp; `LIMIT` (ISO: `FETCH FIRST n ROWS ONLY`) giới hạn dòng.
- **Update (`UPDATE ... SET ... WHERE`)** & **Delete (`DELETE FROM ... WHERE`)**: Luôn gắn `WHERE` để không sửa/xóa cả bảng.

**Tập hợp, Mảng & JSON:**
- **Set**: `SELECT DISTINCT` bỏ trùng; `UNION` (gộp khử trùng), `UNION ALL` (nhanh, giữ hết), `INTERSECT` (giao), `EXCEPT` (hiệu).
- **Array & JSON**: Postgres/DuckDB hỗ trợ `TEXT[]` (`ARRAY_AGG`, `UNNEST`). Postgres (`JSONB`), DuckDB và SQLite 3.38+ đều dùng `->>` đọc giá trị chuỗi từ JSON.

**Xử lý chuỗi phổ biến**: `TRIM(s)`, `UPPER(s)`, `LOWER(s)`, `REPLACE(s, 'a', 'b')`, `SUBSTR(s, start, len)` (**vị trí đếm từ 1**), `LENGTH(s)` và `STRING_AGG(col, '; ')` (SQLite `< 3.44` dùng `GROUP_CONCAT`).

```sql
CREATE TABLE departments (dept_id INTEGER PRIMARY KEY, dept_name TEXT NOT NULL);
CREATE TABLE employees (
    emp_id INTEGER PRIMARY KEY, full_name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
    salary NUMERIC(12, 2) NOT NULL, dept_id INTEGER REFERENCES departments(dept_id)
);

INSERT INTO departments VALUES (1, 'Kỹ thuật'), (2, 'Dữ liệu');
INSERT INTO employees VALUES
    (101, '  nguyễn văn an ', 'AN.NGUYEN@congty.vn', 25000000, 1),
    (102, 'lê thu hà', 'ha.le@congty.vn', 28000000, 1),
    (103, 'phạm minh tâm', 'tam.pham@congty.vn', 22000000, 2);

UPDATE employees SET salary = salary * 1.10 WHERE emp_id = 101;
DELETE FROM employees WHERE emp_id = 999;

SELECT
    d.dept_name,
    COUNT(e.emp_id) AS headcount,
    ROUND(CAST(AVG(e.salary) AS NUMERIC), 0) AS avg_salary,
    STRING_AGG(UPPER(TRIM(e.full_name)) || ' <' || LOWER(e.email) || '>', '; ') AS members
FROM departments AS d
LEFT JOIN employees AS e ON e.dept_id = d.dept_id
GROUP BY d.dept_id, d.dept_name
HAVING COUNT(e.emp_id) >= 1
ORDER BY avg_salary DESC;
```

Phép toán tập hợp `EXCEPT` và đọc trường JSON:

```sql
WITH old_tags(tag) AS (VALUES ('sql'), ('python')), new_tags(tag) AS (VALUES ('sql'), ('rust'))
SELECT tag FROM new_tags EXCEPT SELECT tag FROM old_tags;

-- Postgres / DuckDB (SQLite 3.38+ bỏ CAST và dùng trực tiếp '{"user":"linh"}' ->> 'user')
SELECT CAST('{"user": "linh", "plan": "pro"}' AS JSON) ->> 'user' AS username;
```

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

- **Tổ chức mã**: Nhóm bảng theo `CREATE SCHEMA sales;` (Postgres/DuckDB; SQLite dùng `ATTACH DATABASE`), tách logic thành **CTE (`WITH s1 AS (...), s2 AS (...)`)** và đánh số file migration (`001_schema.sql`, `002_seed.sql`).
- **Xử lý lỗi & An toàn**: Thay cho `try/catch`, SQL dùng ràng buộc bảng (`NOT NULL`, `UNIQUE`, `CHECK`, `FOREIGN KEY`), giao dịch nguyên tử **`BEGIN; ... COMMIT;` / `ROLLBACK;`** và **`ON CONFLICT ... DO UPDATE`** (Upsert); Postgres còn hỗ trợ `BEGIN ... EXCEPTION WHEN ... END;` trong block thủ tục.

Đoạn mã 42 dòng sau kết hợp bảng quan hệ, giao dịch, Upsert, vòng lặp `WITH RECURSIVE`, xử lý chuỗi, `CASE WHEN`, `COALESCE` và `NULLIF` (chạy trên PostgreSQL, DuckDB, SQLite 3.44+):

```sql
-- Mini-program: Quản lý Kho & Báo cáo Doanh thu 3 ngày (PostgreSQL / DuckDB / SQLite 3.44+)
CREATE TABLE products (
    sku TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
    stock INTEGER NOT NULL CHECK (stock >= 0)
);
CREATE TABLE sales_orders (
    order_id INTEGER PRIMARY KEY,
    sku TEXT NOT NULL REFERENCES products(sku),
    qty INTEGER NOT NULL CHECK (qty > 0),
    discount NUMERIC(12, 2),          -- NULL nếu đơn không có mã giảm giá
    order_day INTEGER NOT NULL        -- Ngày báo cáo (1..3)
);

BEGIN;
INSERT INTO products (sku, title, price, stock) VALUES
    ('KB-01', '  bàn phím cơ ', 1200000, 10),
    ('MS-02', 'chuột không dây', 450000, 15)
ON CONFLICT (sku) DO UPDATE SET stock = products.stock + EXCLUDED.stock;
INSERT INTO sales_orders VALUES (1, 'KB-01', 2, 100000, 1), (2, 'MS-02', 3, NULL, 1), (3, 'KB-01', 1, NULL, 3);
UPDATE products SET stock = stock - 3 WHERE sku = 'KB-01' AND stock >= 3;
COMMIT;

WITH RECURSIVE
    config(kpi_min) AS (SELECT 2000000),
    report_days(day_num) AS (SELECT 1 UNION ALL SELECT day_num + 1 FROM report_days WHERE day_num < 3),
    clean_orders AS (
        SELECT o.order_day, UPPER(TRIM(p.title)) AS item, o.qty,
               (o.qty * p.price - COALESCE(o.discount, 0)) AS net_amount
        FROM sales_orders AS o JOIN products AS p ON p.sku = o.sku
    )
SELECT
    'Ngày ' || CAST(d.day_num AS TEXT) AS ngay,
    COUNT(c.item) AS so_don,
    COALESCE(SUM(c.net_amount), 0) AS doanh_thu,
    ROUND(CAST(1.0 * COALESCE(SUM(c.net_amount), 0) / NULLIF(COUNT(c.item), 0) AS NUMERIC), 0) AS tb_don,
    CASE WHEN COALESCE(SUM(c.net_amount), 0) >= cfg.kpi_min THEN 'Đạt KPI' ELSE 'Chưa đạt' END AS danh_gia
FROM report_days AS d
CROSS JOIN config AS cfg
LEFT JOIN clean_orders AS c ON c.order_day = d.day_num
GROUP BY d.day_num, cfg.kpi_min
ORDER BY d.day_num;
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Viết `= NULL` hoặc `!= NULL`**: Phép `=` với `NULL` không trả về Đúng; phải dùng `IS NULL` / `IS NOT NULL`.
2. **Quên `WHERE` khi `UPDATE` / `DELETE`**: Dễ sửa/xóa sạch bảng. Hãy chạy `SELECT * FROM bang WHERE ...` để kiểm tra trước.
3. **Dùng `"..."` cho chuỗi**: Chuỗi văn bản luôn dùng nháy đơn `'...'`; nháy kép dành cho tên bảng/cột.
4. **Dùng alias của `SELECT` trong `WHERE`**: `WHERE` chạy trước `SELECT`, nên hãy lặp lại biểu thức hoặc bọc trong `WITH`.
5. **Chia 2 số nguyên bị mất lẻ (`5 / 2 = 2`)**: Nhân `1.0` hoặc dùng `CAST(... AS NUMERIC)` trước khi chia.
6. **Thiếu cột trong `GROUP BY`**: Mọi cột ở `SELECT` không nằm trong `COUNT`/`SUM`/`AVG` đều phải có ở `GROUP BY`.
:::

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Bảng dưới đây tổng hợp các mẫu cú pháp SQL chuẩn ISO:2023 (tương thích PostgreSQL, SQLite và DuckDB) kèm giải nghĩa ngắn để bạn tra cứu và viết truy vấn ngay.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi chạy & thực thi tệp (`CLI`) | `psql -d mydb -f app.sql` / `sqlite3 app.db ".read app.sql"` / `duckdb -c "SELECT 1;"` | Chạy kịch bản `.sql` trên PostgreSQL, SQLite hoặc chạy nhanh một lệnh trên DuckDB |
| Chú thích mã nguồn (*Comment*) | `-- Ghi chú 1 dòng` / `/* Ghi chú nhiều dòng */` | Phần mô tả được DBMS bỏ qua (MySQL yêu cầu có dấu cách sau `--`) |
| Tổ chức schema & nạp tệp | `CREATE SCHEMA sales;` / `ATTACH 'sub.db' AS s;` / `\i helper.sql` | Phân nhóm bảng theo schema (Postgres/DuckDB), gắn DB phụ (SQLite) hoặc nạp tệp trong `psql` |
| Biến tạm (`CTE`) & tham số | `WITH cfg AS (SELECT 0.1 AS rate)` / `$1` (Postgres) / `?` (SQLite) | Dùng CTE tạo bảng/biến tạm dùng trong câu lệnh; `$1` hoặc `?` nhận tham số từ ứng dụng |
| Hằng số & giá trị mặc định | `tax NUMERIC DEFAULT 0.08` / `WITH k(vat) AS (VALUES (0.08))` | Gán giá trị mặc định khi chèn thiếu cột hoặc định nghĩa hằng dùng chung qua CTE |
| Kiểu cơ bản & kiểm tra `NULL` | `INT`, `BIGINT`, `NUMERIC(12,2)`, `TEXT`, `BOOLEAN`, `TIMESTAMPTZ` | Dùng `NUMERIC` cho tiền tệ chính xác; kiểm tra rỗng bắt buộc viết `IS NULL` / `IS NOT NULL` |
| Ép kiểu dữ liệu tường minh | `CAST(qty AS NUMERIC)` / `qty::NUMERIC` | Chuyển đổi kiểu chuẩn ISO (`::` là cú pháp viết tắt ở PostgreSQL và DuckDB) |
| Nhập, xuất & định dạng chuỗi (`I/O`) | `INSERT INTO t(a, b) VALUES (1, 'An') RETURNING *;` / `SELECT a \|\| ' - ' \|\| b;` | Chèn dữ liệu (trả lại dòng vừa ghi bằng `RETURNING *`) và xuất/nối chuỗi bằng `\|\|` |
| Lọc, bỏ trùng & giới hạn kết quả | `SELECT DISTINCT col FROM t WHERE st IN ('A','B') ORDER BY col DESC LIMIT 10;` | Khử dòng trùng, lọc theo danh sách, sắp xếp giảm dần và giới hạn 10 dòng đầu |
| Ghép bảng & gom nhóm thống kê | `FROM a LEFT JOIN b ON b.id = a.b_id GROUP BY a.grp HAVING COUNT(*) >= 2` | Giữ toàn bộ bảng trái `a`, nối thêm cột từ `b`, gom nhóm và lọc các nhóm đạt ngưỡng |
| Rẽ nhánh điều kiện & xử lý `NULL` | `CASE WHEN x >= 8 THEN 'Tốt' ELSE 'Thường' END` / `COALESCE(x, 0)` / `NULLIF(d, 0)` | Thay `if/else`; `COALESCE` lấy giá trị khác `NULL` đầu tiên; `NULLIF` chặn lỗi chia `0` |
| Vòng lặp & sinh dãy bằng đệ quy | `WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM r WHERE n < 5)` | Tạo dãy số hoặc duyệt cấu trúc cây; SQL xử lý tập hợp nên hiếm khi cần `FOR`/`WHILE` |
| Định nghĩa hàm, Macro & View | `CREATE FUNCTION f(x NUMERIC DEFAULT 1) RETURNS NUMERIC LANGUAGE SQL AS $$ SELECT x*2; $$;` | Tạo hàm tái sử dụng ở Postgres (`CREATE MACRO` ở DuckDB; dùng `CREATE VIEW` ở SQLite) |
| Hàm cửa sổ & `LATERAL` (Lambda) | `SUM(x) OVER (PARTITION BY dept ORDER BY id)` / `CROSS JOIN LATERAL (SELECT ...)` | Tính toán trên từng nhóm dòng mà không gộp hàng; `LATERAL` đọc được cột của bảng trái |
| Kiểu tự định nghĩa (`CREATE TABLE`) | `CREATE TABLE u (id INT PRIMARY KEY, age INT CHECK (age >= 0), d_id INT REFERENCES d(id));` | Định nghĩa cấu trúc bảng, khóa chính, ràng buộc kiểm tra và khóa ngoại tham chiếu |
| Sửa, xóa & Upsert khi trùng khóa | `INSERT INTO t VALUES (...) ON CONFLICT (id) DO UPDATE SET v = EXCLUDED.v;` | Tự cập nhật nếu trùng khóa; khi `UPDATE`/`DELETE` luôn gắn `WHERE` để khoanh vùng dòng |
| Mảng, tập hợp & trích xuất JSON | `ARRAY[1, 2]` / `SELECT ... EXCEPT SELECT ...` / `payload ->> 'user'` | Thao tác mảng (Postgres/DuckDB), phép tập hợp (`UNION`/`INTERSECT`/`EXCEPT`) và đọc JSON |
| Xử lý chuỗi văn bản | `UPPER(TRIM(s))` / `SUBSTR(s, 1, 3)` / `REPLACE(s, 'a', 'b')` | Xóa khoảng trắng, đổi chữ hoa, cắt chuỗi (chỉ mục đếm từ `1`) và thay thế chuỗi con |
| Xử lý lỗi & giao dịch nguyên tử | `BEGIN; UPDATE ...; COMMIT;` / `ROLLBACK;` | Bọc chuỗi lệnh thành khối nguyên tử; nếu phát sinh lỗi thì `ROLLBACK` hủy sạch thay đổi |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
- **Chương 1 (Cú pháp Cốt lõi)**: Thứ tự thực thi logic (`FROM` → `WHERE` → `GROUP BY` → `SELECT` → `ORDER BY`), Logic 3 giá trị (3VL) với `NULL`, `DOMAIN` và `RANGE`.
- **Chương 2 (Idioms Độc bản)**: **Window Functions**, **Recursive CTE** duyệt đồ thị, **`LATERAL`**, **`MERGE`** và **SQL/PGQ**.
- **Chương 3 (Lỗi, Module & Toolchain 2026)**: Bảo mật dòng (RLS), mã lỗi `SQLSTATE` và công cụ sinh mã tĩnh (`sqlc`, `pgtyped`).
- **Chương 4–6 (Runtime, Đồng thời & Đánh đổi)**: Query Optimizer, B+Tree/LSM, đồng thời MVCC/SSI và ngưỡng hiệu năng thực tế năm 2026.
:::
