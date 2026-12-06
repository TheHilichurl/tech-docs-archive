# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu SQL của thập niên 1990 chỉ xoay quanh `SELECT-JOIN-GROUP BY` cho bài toán ghi sổ giao dịch cơ bản, thì ISO SQL hiện đại (từ SQL:1999, SQL:2011 đến cột mốc **ISO SQL:2023**) đã tiến hóa thành một ngôn ngữ biểu diễn luồng dữ liệu có năng lực Turing-complete. Năm cấu trúc trụ cột tạo nên bản sắc độc bản của SQL hiện đại gồm: Window Functions với ngữ nghĩa khung (frame) tinh vi, Recursive CTE duyệt đồ thị/cây bằng điểm bất động, phép nối tương quan `LATERAL`, câu lệnh đồng bộ nguyên tử `MERGE`, cùng bộ đôi `SQL/JSON` và **SQL/PGQ** (Property Graph Queries) cho dữ liệu bán cấu trúc và đồ thị đa bước.

## 1. ISO SQL:2023 Window Functions (`OVER`, `PARTITION BY` & Frame Semantics)

Khác với `GROUP BY` nén nhiều hàng thành một hàng duy nhất, Window Functions tính toán giá trị tổng hợp hoặc xếp hạng trên một "cửa sổ" các hàng liên quan trong khi vẫn bảo toàn nguyên vẹn từng hàng chi tiết. Đằng sau cú pháp `func() OVER (PARTITION BY ... ORDER BY ... frame_clause)` là một đường ống sắp xếp phân hoạch (partitioned sort) kết hợp con trỏ trượt hai đầu chạy trong độ phức tạp thời gian tuyến tính $O(N)$ sau khi sắp xếp $O(N \log N)$.

Điểm dễ nhầm lẫn nhưng quan trọng nhất của Window Functions nằm ở **ba đơn vị khung (frame units)**:
- `ROWS`: đếm chính xác theo số lượng hàng vật lý tính từ hàng hiện tại (ví dụ: `ROWS BETWEEN 2 PRECEDING AND CURRENT ROW` luôn lấy tối đa 3 hàng bất kể giá trị khóa sắp xếp có trùng nhau hay không).
- `RANGE`: xác định khung theo **khoảng giá trị logic** của cột `ORDER BY` (hỗ trợ cả khoảng thời gian `RANGE BETWEEN INTERVAL '7 days' PRECEDING AND CURRENT ROW` theo chuẩn SQL:2011+). Khi viết `OVER (ORDER BY ts)` mà không ghi rõ khung, chuẩn SQL mặc định là `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`, nghĩa là mọi hàng có cùng giá trị `ts` (peers) đều được gộp chung vào khung một lượt!
- `GROUPS`: đếm theo số lượng **nhóm giá trị ngang hàng (peer groups)** của cột `ORDER BY`, cực kỳ hữu ích khi tính trung bình động theo 3 ngày giao dịch gần nhất bất kể mỗi ngày có bao nhiêu bản ghi.

Chuẩn **ISO SQL:2023** bổ sung hai cải tiến lớn: mệnh đề `EXCLUDE CURRENT ROW | GROUP | TIES | NO OTHERS` để loại trừ hàng hiện tại khỏi cửa sổ so sánh, và tùy chọn `IGNORE NULLS` / `RESPECT NULLS` cho các hàm định vị (`LEAD`, `LAG`, `FIRST_VALUE`, `LAST_VALUE`, `NTH_VALUE`) nhằm giải quyết gọn bài toán điền khuyết dữ liệu chuỗi thời gian (forward-fill / LOCF) mà trước đây phải dùng mẹo đếm nhóm phức tạp.

:::concept Ngữ nghĩa Khung Cửa sổ (Frame Semantics) & Cạm bẫy Mặc định của RANGE
Khi sử dụng `LAST_VALUE(price) OVER (PARTITION BY symbol ORDER BY ts)`, hầu hết lập trình viên bất ngờ vì hàm luôn trả về chính `price` của hàng hiện tại thay vì giá cuối cùng của cả phân hoạch. Nguyên nhân là khung mặc định khi có `ORDER BY` dừng tại `CURRENT ROW` (theo chế độ `RANGE`), không phải `UNBOUNDED FOLLOWING`. Để lấy đúng giá cuối cùng toàn phân hoạch, bắt buộc phải khai báo tường minh `ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING`, hoặc sử dụng định nghĩa cửa sổ đặt tên (`WINDOW w AS (...)`) để tái sử dụng cùng một khóa sắp xếp, giúp Query Optimizer gộp thành một toán tử `Sort` duy nhất thay vì sắp xếp lại bảng nhiều lần.
:::

```sql
-- Phân tích chuỗi thời gian tài chính: Gaps-and-Islands, Sliding RANGE 24h,
-- Forward-Fill với IGNORE NULLS (ISO SQL:2023) và Named Window tái sử dụng Sort
WITH marked_sessions AS (
    SELECT
        account_id,
        event_ts,
        amount,
        -- Xác định điểm bắt đầu phiên mới khi khoảng nghỉ vượt quá 30 phút
        CASE
            WHEN event_ts - LAG(event_ts) OVER w_acct > INTERVAL '30 minutes'
              OR LAG(event_ts) OVER w_acct IS NULL
            THEN 1 ELSE 0
        END AS is_new_session,
        -- Trung bình trượt theo khoảng thời gian thực 24 giờ, loại trừ giao dịch hiện tại
        AVG(amount) OVER (
            PARTITION BY account_id
            ORDER BY event_ts
            RANGE BETWEEN INTERVAL '24 hours' PRECEDING AND CURRENT ROW
            EXCLUDE CURRENT ROW
        ) AS peer_24h_avg,
        -- Forward-fill (ISO SQL:2023): lấy tỷ giá hợp lệ gần nhất khác NULL
        LAST_VALUE(fx_rate) IGNORE NULLS OVER (
            PARTITION BY account_id
            ORDER BY event_ts
            ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) AS effective_fx
    FROM account_events
    WINDOW w_acct AS (PARTITION BY account_id ORDER BY event_ts)
)
SELECT
    account_id,
    SUM(is_new_session) OVER (
        PARTITION BY account_id ORDER BY event_ts
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS session_seq,
    event_ts,
    amount,
    peer_24h_avg,
    effective_fx
FROM marked_sessions;
```

## 2. Recursive CTEs & `LATERAL` Joins (Tương quan Hàng-Tập hợp)

**Common Table Expressions (`WITH`)** không chỉ làm sạch mã đọc mà còn mang hai cơ chế sức mạnh vượt trội: đệ quy điểm bất động (`WITH RECURSIVE`) và điều khiển rào cản tối ưu hóa (`MATERIALIZED` vs. `NOT MATERIALIZED`).

Một truy vấn `WITH RECURSIVE` hoạt động theo mô hình vòng lặp bán ngây thơ (semi-naive evaluation):
1. Đánh giá phần neo (anchor member) một lần, đưa kết quả vào cả *bảng kết quả tích lũy* lẫn *bảng làm việc tạm thời (working table)*.
2. Lặp: chạy nhánh đệ quy tham chiếu đến *working table*, tạo ra *bảng trung gian (intermediate table)*. Nếu dùng `UNION` (thay vì `UNION ALL`), loại bỏ các hàng đã từng xuất hiện.
3. Nếu bảng trung gian rỗng thì dừng; ngược lại ghép vào kết quả tích lũy, thay thế working table bằng bảng trung gian và lặp tiếp.

Trước đây, ngăn chặn vòng lặp vô hạn trên đồ thị có chu trình bằng Recursive CTE đòi hỏi tự duy trì mảng đường đi (`NOT id = ANY(path)`). Chuẩn SQL hiện đại (PostgreSQL 14+, Oracle, ISO SQL:2023) cung cấp cú pháp `SEARCH DEPTH FIRST BY ... SET ordercol` và `CYCLE col SET is_cycle USING path_col`, tự động sinh cột đánh dấu chu trình và thứ tự duyệt cây theo chiều sâu (DFS) hoặc chiều rộng (BFS).

Lưu ý kiến trúc quan trọng về **Optimization Fence**: Trước PostgreSQL 12, mọi CTE không đệ quy đều bị vật chất hóa cứng (materialized) thành bộ đệm tạm, ngăn optimizer đẩy vị từ `WHERE` từ truy vấn ngoài vào bên trong CTE. Hiện nay, optimizer tự động nội tuyến (inline) các CTE không có tác dụng phụ và chỉ được tham chiếu một lần; kỹ sư có thể ép hành vi tường minh bằng `AS MATERIALIZED` (hữu ích khi muốn tính trước một biểu thức tốn kém hoặc khóa thứ tự đánh giá) hoặc `AS NOT MATERIALIZED`.

Song hành với CTE là **`LATERAL` Join** — tương đương với toán tử `flatMap` trong lập trình hàm. Trong phép `JOIN` thông thường, biểu thức bảng bên phải không thể tham chiếu tới các cột của bảng bên trái. Khi thêm từ khóa `LATERAL`, truy vấn con bên phải được phép tương quan trực tiếp với từng hàng hiện hành của bảng bên trái. Idiom kinh điển nhất của `LATERAL` là giải bài toán **Top-N per Group** tốc độ cao: thay vì dùng `ROW_NUMBER()` quét và sắp xếp toàn bộ bảng hàng trăm triệu dòng, `CROSS JOIN LATERAL (... ORDER BY ts DESC FETCH FIRST 3 ROWS ONLY)` cho phép bộ lập kế hoạch tận dụng chỉ mục ghép `(tenant_id, ts DESC)` để nhảy trực tiếp lấy đúng 3 bản ghi mỗi khách hàng (nested-loop index probe) với chi phí $O(K \cdot (\log N + 3))$.

```sql
-- 1. Duyệt cây cấu thành sản phẩm (BOM) với phát hiện chu trình chuẩn ISO SQL
WITH RECURSIVE bom_tree AS (
    SELECT part_id, component_id, qty_per_unit::NUMERIC(18,4) AS total_qty, 1 AS depth
    FROM bill_of_materials
    WHERE part_id = 'ENGINE-V8'
    UNION ALL
    SELECT b.part_id, b.component_id, (t.total_qty * b.qty_per_unit)::NUMERIC(18,4), t.depth + 1
    FROM bom_tree AS t
    INNER JOIN bill_of_materials AS b
        ON b.part_id = t.component_id
    WHERE t.depth < 20
)
SEARCH DEPTH FIRST BY component_id SET traversal_order
CYCLE component_id SET is_cycle USING visited_path
SELECT component_id, total_qty, depth, is_cycle
FROM bom_tree
WHERE NOT is_cycle
ORDER BY traversal_order;

-- 2. Idiom LATERAL cho Top-3 giao dịch mới nhất mỗi tài khoản (tận dụng B+Tree index)
SELECT
    a.account_id,
    a.tier,
    recent.tx_id,
    recent.amount,
    recent.settled_at
FROM accounts AS a
LEFT JOIN LATERAL (
    SELECT t.tx_id, t.amount, t.settled_at
    FROM transactions AS t
    WHERE t.account_id = a.account_id
    ORDER BY t.settled_at DESC
    FETCH FIRST 3 ROWS ONLY
) AS recent ON TRUE
WHERE a.status = 'ACTIVE';
```

## 3. `MERGE`, `SQL/JSON` & Property Graph Queries (`SQL/PGQ`)

Ba tính năng đánh dấu bước nhảy vọt của **ISO SQL:2023** gồm chuẩn hóa hoàn chỉnh `MERGE`, cầu nối quan hệ–JSON bằng `JSON_TABLE`, và đặc biệt là phần 16 của chuẩn: **SQL/PGQ (Property Graph Queries)**.

Câu lệnh `MERGE` giải quyết bài toán đồng bộ hóa tập hợp (Change Data Capture, nạp kho dữ liệu, quản lý tồn kho) trong một lần quét nối duy nhất giữa nguồn (`USING`) và đích (`INTO`). Khác với `INSERT ... ON CONFLICT` chỉ xử lý xung đột khóa duy nhất bằng cách chèn hoặc cập nhật, `MERGE` cho phép phân nhánh linh hoạt nhiều điều kiện `WHEN MATCHED AND ... THEN UPDATE / DELETE`, `WHEN NOT MATCHED BY TARGET THEN INSERT`, và trong SQL:2023 (PostgreSQL 17+) còn có `WHEN NOT MATCHED BY SOURCE THEN DELETE / UPDATE` cùng mệnh đề `RETURNING merge_action(), ...` để theo dõi chính xác hành động thực thi trên từng hàng.

Với dữ liệu bán cấu trúc, thay vì phải trích xuất rời rạc bằng các toán tử riêng của từng hãng (`->`, `->>`, `#>>`), chuẩn ISO SQL:2023 định nghĩa **`JSON_TABLE`**: phép biến đổi khai báo chiếu một tài liệu JSON lồng nhiều tầng (có cả mảng `NESTED PATH`) trực tiếp thành bảng quan hệ định kiểu chặt với kiểm soát lỗi tường minh (`NULL ON EMPTY`, `ERROR ON ERROR`).

Đột phá kiến trúc lớn nhất của ISO SQL:2023 là **SQL/PGQ** (đã có mặt trên Oracle 23ai, DuckDB `duckpgq`, Google Spanner Graph và đang được phát triển tích hợp vào hệ sinh thái PostgreSQL). SQL/PGQ cho phép định nghĩa một *góc nhìn đồ thị thuộc tính* (`CREATE PROPERTY GRAPH`) phủ ngay lên các bảng quan hệ hiện có mà **không cần nhân bản dữ liệu** sang một Graph Database độc lập. Cú pháp khớp mẫu trực quan `GRAPH_TABLE (... MATCH (a)-[e]->{1,4}(b) ...)` mượn cảm hứng từ Cypher/GQL nhưng được biên dịch trực tiếp bởi cùng bộ tối ưu hóa quan hệ, đảm bảo tính nhất quán ACID và kế thừa toàn bộ hệ thống chỉ mục, phân quyền của RDBMS.

```sql
-- 1. MERGE chuẩn SQL:2023 đồng bộ từ payload JSON qua JSON_TABLE
MERGE INTO inventory_items AS dst
USING (
    SELECT jt.sku, jt.delta_qty, jt.discontinued
    FROM incoming_webhooks AS w,
    JSON_TABLE(
        w.payload, '$.items[*]'
        COLUMNS (
            sku          TEXT    PATH '$.sku' ERROR ON EMPTY,
            delta_qty    INTEGER PATH '$.delta' DEFAULT 0 ON EMPTY,
            discontinued BOOLEAN PATH '$.discontinued' DEFAULT FALSE ON EMPTY
        )
    ) AS jt
    WHERE w.batch_id = 9042
) AS src
ON dst.sku = src.sku
WHEN MATCHED AND src.discontinued THEN
    DELETE
WHEN MATCHED THEN
    UPDATE SET stock = dst.stock + src.delta_qty, updated_at = CURRENT_TIMESTAMP
WHEN NOT MATCHED BY TARGET AND NOT src.discontinued THEN
    INSERT (sku, stock) VALUES (src.sku, src.delta_qty)
WHEN NOT MATCHED BY SOURCE AND dst.stock = 0 THEN
    DELETE;

-- 2. ISO SQL:2023 Property Graph Query (SQL/PGQ) phát hiện vòng rửa tiền 2-4 bước
CREATE PROPERTY GRAPH financial_graph
    VERTEX TABLES (
        accounts KEY (account_id) LABEL Account PROPERTIES (account_id, risk_score)
    )
    EDGE TABLES (
        transfers KEY (transfer_id)
            SOURCE KEY (from_account) REFERENCES accounts (account_id)
            DESTINATION KEY (to_account) REFERENCES accounts (account_id)
            LABEL Transfers PROPERTIES (amount, transferred_at)
    );

SELECT origin_id, hops, total_flow
FROM GRAPH_TABLE (
    financial_graph
    MATCH (src IS Account) -[t IS Transfers]->{2,4} (src)
    WHERE ALL_DIFFERENT(t.transfer_id)
    COLUMNS (
        src.account_id AS origin_id,
        COUNT(t.transfer_id) AS hops,
        SUM(t.amount) AS total_flow
    )
)
WHERE total_flow > 50000;
```

Sự hội tụ của Window Functions, Recursive CTEs, `LATERAL`, `MERGE`, `JSON_TABLE` và `SQL/PGQ` biến SQL chuẩn hiện đại thành một lớp tính toán phổ quát: dữ liệu chỉ cần lưu ở một nơi duy nhất với tính toàn vẹn giao dịch chặt chẽ, nhưng có thể được truy vấn đồng thời dưới góc nhìn quan hệ, chuỗi thời gian, tài liệu JSON và đồ thị mạng lưới mà không phải trả giá cho kiến trúc đồng bộ đa cơ sở dữ liệu phức tạp.
