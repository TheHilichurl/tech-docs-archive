# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Trong các ngôn ngữ lập trình hệ thống, quản lý lỗi, đóng gói module và dây chuyền build–test là nền tảng bảo đảm độ tin cậy phần mềm. Với SQL, ba yếu tố này từng bị xem nhẹ trong nhiều thập kỷ: mã nguồn SQL nằm rải rác dưới dạng chuỗi ký tự thô trong mã ứng dụng, không được kiểm kiểu lúc biên dịch và triển khai lược đồ bằng tay đầy rủi ro. Tuy nhiên, kiến trúc chuẩn của RDBMS cùng hệ sinh thái công cụ SQL-first giai đoạn 2024–2026 đã giải quyết triệt để lỗ hổng kỹ nghệ này.

## 1. Xử lý Lỗi, Mã `SQLSTATE` & Cơ chế Hủy Giao dịch Nguyên tử

ISO SQL chuẩn hóa hoàn toàn hệ thống phân loại lỗi bằng mã **`SQLSTATE` gồm 5 ký tự ASCII**: 2 ký tự đầu xác định lớp lỗi (class), 3 ký tự sau xác định mã chi tiết (subclass). Các kỹ sư hệ thống không bao giờ được khớp chuỗi thông báo lỗi (vì có thể thay đổi theo bản địa hóa hoặc phiên bản DBMS) mà phải phân nhánh chính xác theo mã `SQLSTATE`:

- Lớp `00` / `01` / `02`: Thành công, cảnh báo, hoặc không có dữ liệu (`02000`).
- Lớp `22`: Data Exception — lỗi dữ liệu đầu vào (`22012` chia cho không, `22P02` sai cú pháp kiểu).
- Lớp `23`: Integrity Constraint Violation — vi phạm ràng buộc (`23505` trùng khóa duy nhất, `23503` vi phạm khóa ngoại, `23514` vi phạm `CHECK`).
- Lớp `40`: Transaction Rollback — lỗi xung đột đồng thời **bắt buộc phải thử lại (retry)** ở tầng ứng dụng: `40001` (`serialization_failure` trong chế độ `SERIALIZABLE` hoặc `REPEATABLE READ`) và `40P01` (`deadlock_detected`).
- Lớp `53` / `55` / `57`: Cạn kiệt tài nguyên (`53300` hết kết nối), khóa đối tượng không sẵn sàng (`55P03` `lock_not_available` khi dùng `NOWAIT`), hoặc hủy câu lệnh do vượt ngưỡng `statement_timeout` (`57014`).

Một đặc trưng kiến trúc sống còn (đặc biệt trong PostgreSQL) là **Transaction Abort State**: ngay khi bất kỳ câu lệnh nào bên trong khối `BEGIN ... COMMIT` phát sinh lỗi chưa được bắt, toàn bộ giao dịch lập tức chuyển sang trạng thái lỗi (`25P02`: *current transaction is aborted, commands ignored until end of transaction block*). Cơ chế này ngăn ngừa tình trạng ứng dụng bỏ qua một lỗi ngầm rồi vẫn `COMMIT` một nửa dữ liệu sai lệch.

Để phục hồi cục bộ bên trong giao dịch, SQL cung cấp **`SAVEPOINT`** (tạo subtransaction — giao dịch con). Trong PL/pgSQL, mỗi khối `BEGIN ... EXCEPTION WHEN ... END` thực chất tự động mở một `SAVEPOINT` ẩn ở tầng engine. Tuy nhiên, lạm dụng `SAVEPOINT` trong vòng lặp hàng nghìn lần sẽ gây ra suy giảm hiệu năng nghiêm trọng trên PostgreSQL do tràn bộ đệm `Subtrans` SLRU (chỉ chứa tối đa 64 subtransaction XID trực tiếp trong mảng `PGPROC` trước khi tràn ra bộ nhớ dùng chung và gây tranh chấp khóa `SubtransSLRULock`). Do đó, idiom chuẩn năm 2026 là phòng ngừa xung đột bằng biểu thức khai báo (`INSERT ... ON CONFLICT DO NOTHING`, `MERGE`) thay vì dùng `EXCEPTION WHEN unique_violation` để điều khiển luồng nghiệp vụ.

```sql
-- Thủ tục xử lý ngoại lệ có cấu trúc bằng GET STACKED DIAGNOSTICS
-- kết hợp rào cản bảo mật SECURITY DEFINER và Row-Level Security (RLS)
CREATE SCHEMA IF NOT EXISTS billing;

ALTER TABLE billing.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing.invoices FORCE ROW LEVEL SECURITY;

-- Chính sách cô lập đa khách hàng (Multi-tenant) ở tầng engine
CREATE POLICY tenant_isolation_policy ON billing.invoices
    USING (tenant_id = current_setting('app.current_tenant', TRUE)::UUID)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', TRUE)::UUID);

CREATE OR REPLACE PROCEDURE billing.record_invoice_safe(
    p_tenant_id  UUID,
    p_ext_ref    TEXT,
    p_amount     NUMERIC(18, 4),
    OUT o_status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, billing
AS '
DECLARE
    v_sqlstate TEXT;
    v_constraint TEXT;
BEGIN
    PERFORM set_config(''app.current_tenant'', p_tenant_id::TEXT, TRUE);

    INSERT INTO billing.invoices (tenant_id, ext_ref, amount)
    VALUES (p_tenant_id, p_ext_ref, p_amount);

    o_status := ''CREATED'';
EXCEPTION
    WHEN unique_violation THEN
        GET STACKED DIAGNOSTICS
            v_sqlstate = RETURNED_SQLSTATE,
            v_constraint = CONSTRAINT_NAME;
        -- Chỉ coi là idempotent nếu đúng ràng buộc khóa ngoại bộ
        IF v_constraint = ''invoices_tenant_ext_ref_key'' THEN
            o_status := ''ALREADY_EXISTS'';
        ELSE
            RAISE;
        END IF;
    WHEN serialization_failure OR deadlock_detected THEN
        -- Đẩy nguyên mã SQLSTATE 40001/40P01 ra tầng ứng dụng để thực hiện exponential backoff
        RAISE;
END;
';
```

## 2. Hệ thống Module, Không gian tên & Biên giới Bảo mật

Khác với hệ thống module theo tệp của Rust hay Go, SQL tổ chức không gian tên theo cây phân cấp lưu trữ trong **System Catalog**: `Cluster (Instance) → Catalog (Database) → Schema (Namespace) → Objects (Table, View, Materialized View, Type, Function, Index)`.

- **Độ phân giải tên & Lỗ hổng `search_path`**: Khi truy vấn không ghi rõ tiền tố schema, engine tra cứu tuần tự danh sách `search_path`. Nếu một thủ tục chạy với đặc quyền người định nghĩa (`SECURITY DEFINER`) mà không khóa cứng `SET search_path = pg_catalog, <target_schema>` (luôn đặt `pg_catalog` trước hoặc gọi tên đầy đủ `schema.object`), kẻ tấn công có quyền tạo đối tượng trong schema `public` hoặc `pg_temp` có thể cài hàm/toán tử giả mạo để leo thang đặc quyền (lớp lỗ hổng kinh điển CVE-2018-1058). Kể từ PostgreSQL 15+, quyền `CREATE` trên schema `public` đã bị thu hồi mặc định đối với vai trò `PUBLIC`.
- **Views, Materialized Views & Extensions**: `VIEW` (đặc biệt với `WITH (security_invoker = true)` trong PostgreSQL 15+ để đánh giá chính sách RLS theo quyền người gọi thay vì chủ sở hữu view) đóng vai trò như giao diện (interface) ẩn lược đồ vật lý. `MATERIALIZED VIEW` lưu kết quả tính toán ra đĩa và có thể cập nhật không khóa đọc bằng `REFRESH MATERIALIZED VIEW CONCURRENTLY` (yêu cầu có ít nhất một `UNIQUE INDEX`). Ở tầng đóng gói tái sử dụng, cơ chế **Extension** (`CREATE EXTENSION pg_stat_statements`, `pgvector`, `postgis`) gom nhóm các kiểu dữ liệu, hàm C, toán tử và lược đồ phiên bản hóa vào một đơn vị quản trị duy nhất.

## 3. Build Toolchain, Migration Không Gián đoạn & Kiểm thử (2026)

Hệ sinh thái kỹ nghệ SQL đã trải qua cuộc cách mạng căn bản: SQL được đối xử như mã nguồn hạng nhất (first-class source code) có phân tích tĩnh AST, kiểm kiểu biên dịch chéo, triển khai lược đồ không downtime và kiểm thử tự động trong CI/CD.

:::modern2026 Kỷ nguyên SQL-First Type-Safe Toolchains & Zero-Downtime Migrations | status=evolved
Trọng tâm công cụ năm 2026 đã đảo chiều rõ rệt từ việc sinh SQL tự động qua ORM sang mô hình **SQL-First Compiled Queries**. Các công cụ như **sqlc** (sinh mã Go/Rust/TypeScript an toàn kiểu tĩnh trực tiếp từ tệp `.sql` chuẩn bằng trình phân tích `libpg_query` của chính PostgreSQL) và **SQLx** (Rust kiểm kiểu truy vấn ngay lúc biên dịch `cargo check` bằng macro đối chiếu catalog hoặc cache `.sqlx` ngoại tuyến) loại bỏ hoàn toàn lỗi sai tên cột hay lệch kiểu lúc runtime mà vẫn giữ quyền kiểm soát tuyệt đối trên từng dòng SQL và kế hoạch thực thi. Đồng thời, kiểm thử cơ sở dữ liệu cục bộ được tăng tốc nhờ **PGlite** (PostgreSQL biên dịch sang WebAssembly chạy ngay trong tiến trình Node/Vitest) và **Testcontainers**.
:::

### Quản trị Migration An toàn Không Gián đoạn (Zero-Downtime)
Thay đổi lược đồ trên bảng sản xuất hàng trăm triệu dòng là nguyên nhân hàng đầu gây sập hệ thống do hàng đợi khóa (`Lock Queue Starvation`): chỉ cần một lệnh `ALTER TABLE` chờ lấy khóa `ACCESS EXCLUSIVE` trong vài giây là mọi câu lệnh `SELECT` đứng sau nó đều bị chặn tắc nghẽn. Chuẩn thực hành 2026 kết hợp công cụ kiểm tra tĩnh **Squawk** / **Atlas** / **pgroll** để ép tuân thủ mẫu *Expand-and-Contract*:

```sql
-- Migration không khóa đọc/ghi: luôn đặt lock_timeout ngắn và chia hai pha
SET lock_timeout = '2s';
SET statement_timeout = '0';

-- Pha 1: Tạo chỉ mục bất đồng bộ (không giữ khóa SHARE chặn INSERT/UPDATE/DELETE)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_invoices_tenant_status
    ON billing.invoices (tenant_id, status)
    WHERE status IN ('OPEN', 'PAST_DUE');

-- Pha 2: Thêm ràng buộc NOT NULL/CHECK không quét khóa toàn bảng
ALTER TABLE billing.invoices
    ADD CONSTRAINT chk_invoices_positive_amount
    CHECK (amount > 0) NOT VALID;

-- Pha 3: Xác thực dữ liệu cũ chỉ giữ khóa SHARE UPDATE EXCLUSIVE (cho phép đọc/ghi bình thường)
ALTER TABLE billing.invoices
    VALIDATE CONSTRAINT chk_invoices_positive_amount;
```

### Quy trình Kiểm kiểu Biên dịch (`sqlc`) & Unit Test Lược đồ (`pgTAP`)
Trong cấu trúc dự án hiện đại, các truy vấn ứng dụng được đặt trong thư mục `db/queries/`, định dạng và kiểm tra phong cách tự động bằng **SQLFluff**, phân tích cú pháp bằng **libpg_query**, sau đó biên dịch sang mã đích bằng `sqlc` và xác minh hành vi RLS/Trigger bằng **pgTAP**:

```sql
-- Tệp: db/queries/invoices.sql (được sqlc biên dịch thành hàm định kiểu tĩnh)
-- name: ListOpenInvoicesByTenant :many
SELECT
    invoice_id,
    ext_ref,
    amount,
    due_at
FROM billing.invoices
WHERE tenant_id = sqlc.arg(tenant_id)
  AND status = 'OPEN'
  AND due_at <= sqlc.arg(cutoff_ts)
ORDER BY due_at ASC
FETCH FIRST sqlc.arg(page_limit) ROWS ONLY;

-- Tệp: db/tests/rls_isolation_test.sql (chạy qua pg_prove / pgTAP trong CI)
BEGIN;
SELECT plan(2);

SELECT set_config('app.current_tenant', '11111111-1111-1111-1111-111111111111', TRUE);
SELECT is(
    (SELECT COUNT(*)::INT FROM billing.invoices),
    2,
    'Tenant A chỉ nhìn thấy đúng 2 hóa đơn thuộc sở hữu của mình'
);

SELECT set_config('app.current_tenant', '22222222-2222-2222-2222-222222222222', TRUE);
SELECT throws_ok(
    'INSERT INTO billing.invoices (tenant_id, ext_ref, amount) VALUES (''11111111-1111-1111-1111-111111111111'', ''INV-X'', 10)',
    '42501',
    NULL,
    'RLS chặn ghi chéo sang tenant khác với mã lỗi SQLSTATE 42501 (insufficient_privilege)'
);

SELECT * FROM finish();
ROLLBACK;
```

Với chuỗi công cụ hợp nhất gồm **Atlas/pgroll** (quản lý trạng thái lược đồ khai báo), **Squawk** (chặn lệnh gây khóa bảng trước khi merge PR), **SQLFluff** (lint cú pháp và quy ước đặt tên), **sqlc/SQLx** (kiểm kiểu tĩnh không chi phí runtime), và **pgTAP + PGlite/Testcontainers** (kiểm thử hồi quy tự động), SQL đã hoàn toàn bước ra khỏi vùng tối "chuỗi văn bản dễ vỡ" để đạt chuẩn kỷ luật kỹ nghệ tương đương các ngôn ngữ biên dịch hiện đại.
