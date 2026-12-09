# Chương 5: Tái cấu trúc An toàn, Quản lý Phụ thuộc & Đường ống CI/CD

Mọi hệ thống đang chạy ngoài thực tế giống như một chiếc máy bay phải thay động cơ giữa trời đang bay. Bạn không thể tắt toàn bộ lưu lượng người dùng trong 4 tiếng để viết lại một phân hệ kế thừa từ con số 0, càng không thể gõ lệnh `ALTER TABLE RENAME COLUMN` trong khi 10 container phiên bản cũ đang phục vụ 1,000 yêu cầu mỗi giây. Đồng thời, ở quy mô hàng chục kỹ sư và hàng trăm thư viện bên thứ ba, chỉ cần một xung đột phiên bản bắc cầu hoặc hai Pull Request tưởng như vô hại khi hợp nhất đồng thời cũng đủ làm tê liệt cả dây chuyền phát hành.

Chương này giải phẫu kỹ nghệ **tiến hóa hệ thống liên tục không gián đoạn**: ba mẫu tái cấu trúc gia tăng an toàn (**Strangler Fig**, **Branch by Abstraction**, **Expand-and-Contract** 4 pha cho cơ sở dữ liệu), giải thuật quản lý phụ thuộc hiện đại (**Diamond Dependency**, **SAT/PubGrub**, **Monorepo Bazel/Buck2**, **SBOM/SLSA**), và kiến trúc đường ống CI/CD trưởng thành (**Trunk-Based Development**, **Feature Flags**, **Merge Queues**, **Canary & Blue-Green**).

---

## 1. Tái cấu trúc Gia tăng An toàn: `Strangler Fig` & `Branch by Abstraction`

### Lớp 1 — Bài toán & Trực giác thực tế

Trong lịch sử phần mềm, chiến dịch tốn kém và dễ thất bại nhất mang tên **"Đập đi xây lại toàn bộ" (Big Bang Rewrite)**. Lịch sử từ Netscape Navigator tới hàng trăm dự án doanh nghiệp cho thấy cùng một kịch bản: đội ngũ đóng băng hoặc cắt giảm bảo trì hệ thống cũ để âm thầm xây hệ thống "v2 hoàn hảo" trong 12–18 tháng; trong thời gian đó thị trường đổi khác, hệ thống cũ vẫn phải vá thêm tính năng mà hệ thống mới chưa có, và ngày cắt chuyển (cutover) trở thành thảm họa vì những ca biên ẩn mà hệ thống cũ từng xử lý âm thầm suốt 5 năm qua.

Thay vì đánh cược vào một lần cắt chuyển khổng lồ, kỹ nghệ phần mềm hiện đại chia mọi cuộc đại phẫu lớn thành hàng chục bước nhỏ luôn giữ nhánh `main` ở trạng thái **có thể phát hành bất kỳ lúc nào**.

### Lớp 2 — Giải phẫu Hai Mẫu Tái cấu trúc Lớn Không Gián đoạn

#### A. Mẫu Cây Đa Bóp Nghẹt (`Strangler Fig Pattern` — Ở Ranh giới Dịch vụ / Đường dẫn)
Lấy cảm hứng từ loài cây đa bám rễ trên cây chủ cổ thụ ở rừng nhiệt đới, **Strangler Fig** dùng một lớp định tuyến trung gian (API Gateway, Reverse Proxy hoặc Router nội bộ) để chuyển dần **từng lát cắt tính năng** từ hệ thống cũ (*Legacy*) sang mô-đun/dịch vụ mới (*Modern*):

```text
  [Client Requests] ──▶ [Strangler Router / Proxy]
                           ├── /api/checkout/* ──(100% Mới)──────▶ [New Checkout Module]
                           ├── /api/pricing/*  ──(Shadow Mirror)─┬▶ [Legacy Monolith] (Trả client)
                           │                                     └▶ [New Pricing]     (So khớp diff!)
                           └── /api/invoices/* ──(Chưa di trú)───▶ [Legacy Monolith]
```

Bốn nhịp an toàn khi chạy Strangler Fig cho một lát cắt trọng yếu (như tính giá hoặc thanh toán):
1. **Nhịp 1 — Chặn tại Biên & Đọc Đối chứng (Shadow Traffic / Dark Launch):** Router vẫn trả kết quả từ Legacy cho khách hàng, nhưng sao chép bất đồng bộ yêu cầu sang New Module rồi so sánh từng trường JSON đầu ra (*Differential Parity Logger*). Khi tỷ lệ sai khác giữa Mới và Cũ về `0.00%` trên hàng triệu request thực tế, bạn mới có bằng chứng thực nghiệm thay cho phỏng đoán.
2. **Nhịp 2 — Bật Cắt chuyển Từng phần (Canary Cutover via Feature Flag):** Chuyển 1% $\to$ 10% $\to$ 50% $\to$ 100% lưu lượng sang hệ thống mới dưới sự giám sát tự động của SLO độ trễ và mã lỗi.
3. **Nhịp 3 — Di trú Quyền Ghi Dữ liệu (Write Authority Switch):** Áp dụng kỹ thuật *Dual-Write* hoặc *CDC* (Mục 2) cho tới khi New Module làm chủ hoàn toàn cơ sở dữ liệu riêng.
4. **Nhịp 4 — Nhổ bỏ Cây Chủ (Decommission):** Bước hay bị bỏ quên nhất! Phải lên lịch xóa bỏ hẳn đường dẫn và mã nguồn Legacy ngay sau khi 100% lưu lượng đã chuyển qua ổn định — nếu không, bạn sẽ phải nuôi **cả hai hệ thống song song** vĩnh viễn.

#### B. Phân nhánh bằng Trừu tượng hóa (`Branch by Abstraction` — Trong Lõi Mã nguồn)
Nếu Strangler Fig đứng ở biên HTTP/Gateway, thì **Branch by Abstraction** giải quyết việc thay thế một thư viện lõi hoặc cơ chế lưu trữ **ngay bên trong cùng một kho mã** (ví dụ chuyển từ bộ đệm Memcached cũ sang Redis Cluster hoặc thay đổi công cụ tìm kiếm Elasticsearch) mà **không cần tạo nhánh Git dài hạn**:
1. Giới thiệu một giao diện Port trừu tượng (`SearchIndexPort`) bao bọc toàn bộ các điểm gọi hiện tại đang gọi thẳng thư viện cũ.
2. Cho cài đặt cũ (`LegacySearchAdapter`) triển khai Port đó — kiểm thử xanh, merge vào `main`.
3. Viết cài đặt mới (`VectorSearchAdapter`) cùng triển khai `SearchIndexPort`, mở đường chuyển đổi bằng Feature Flag hoặc chạy đối chiếu kết quả song song ngay trong production.
4. Khi 100% luồng đã chuyển sang bản mới, xóa `LegacySearchAdapter` và (nếu không còn nhu cầu đa cài đặt) có thể giữ hoặc đơn giản hóa lớp trừu tượng.

### Lớp 3 — Trade-offs Chi phí Tái cấu trúc Lớn

Cả Strangler Fig và Branch by Abstraction đều đòi hỏi kỷ luật ngân sách dọn dẹp: trong giai đoạn chuyển tiếp, kho mã chắc chắn **phức tạp hơn tạm thời** vì cả hai đường đi cùng tồn tại. Vì thế, đừng bao giờ mở 5 cuộc di trú Strangler Fig dang dở cùng lúc trên cùng một miền nghiệp vụ; hãy hoàn tất gọn từng lát cắt tới tận bước xóa bỏ mã cũ trước khi mở lát cắt tiếp theo.

---

## 2. Di trú Lược đồ Cơ sở Dữ liệu Zero-Downtime (`Expand and Contract`)

### Lớp 1 — Bài toán & Trực giác thực tế

Đây là một trong những nguồn gây sập hệ thống sản xuất phổ biến nhất của lập trình viên backend: bạn đổi tên cột `total_usd` thành `amount_cents` (hoặc đổi kiểu cột từ `INT` sang `BIGINT`), gộp tệp migration SQL `ALTER TABLE orders RENAME COLUMN total_usd TO amount_cents;` cùng với mã ứng dụng `v2` mới và bấm deploy.

Tại sao hệ thống lập tức bùng phát hàng loạt lỗi **HTTP 500**? Có **hai thảm họa đồng thời**:
1. **Khoảng trống Tương thích Lăn (Rolling Deploy Mismatch):** Trong triển khai Kubernetes/ECS không gián đoạn, cơ sở dữ liệu chạy lệnh migration *trước* khi mọi container `v1` tắt hết (hoặc chạy *sau* khi một vài container `v2` đã bật). Nếu đổi tên cột ngay, toàn bộ container `v1` đang sống lập tức chết với lỗi `column "total_usd" does not exist`!
2. **Khóa Bảng Cứng (`ACCESS EXCLUSIVE LOCK`):** Một số lệnh DDL (như `ALTER TABLE ... ADD COLUMN ... NOT NULL DEFAULT` trên phiên bản cũ, hay đổi kiểu dữ liệu ép viết lại toàn bảng trên PostgreSQL/MySQL) giữ khóa độc quyền toàn bảng — chặn đứng mọi lệnh `SELECT`, `INSERT`, `UPDATE` kéo dài hàng chục giây hoặc hàng phút trên bảng trăm triệu dòng, làm sập toàn bộ connection pool của ứng dụng!

### Lớp 2 — Giải phẫu Chu trình 4 Pha `Expand & Contract` (Parallel Change)

Giải pháp triệt để mang tên **Mở rộng rồi Thu hẹp (Expand and Contract)** — biến một thay đổi phá vỡ thành một chuỗi **4 bước tương thích ngược/tiến hoàn chỉnh**, bảo đảm bất kỳ thời điểm nào cũng có **0% lỗi HTTP 500** ở mức lưu lượng 1,000+ req/s:

```text
  Pha 0 (Baseline):   [Pods v1 x10] ──R/W(total_usd)──────────────────▶ DB(total_usd)
                                                                          │
  Pha 1 (EXPAND):     [Pods v1 x10] ──R/W(total_usd)──────────────────▶ DB(total_usd, amount_cents NULL)
                                      (ADD COLUMN NULL -> Metadata-only, ~2ms!)
                                                                          │
  Pha 2 (DUAL-WRITE   [Pods v1 -> v1.5] ─Write BOTH; Read COALESCE────▶ DB(Backfill từng lô 1,000 dòng/tx!)
         & BACKFILL):                                                     │
                                                                          ▼
  Pha 3 (SWITCH READ  [Pods v1.5 -> v2] ─v2 Read/Write amount_cents───▶ DB(NOT VALID -> VALIDATE CONSTRAINT)
         & VALIDATE):                     (v1.5 vẫn tương thích 100%!)    │
                                                                          ▼
  Pha 4 (CONTRACT):   [Pods v2 x10] ───R/W(amount_cents)──────────────▶ DB(DROP COLUMN total_usd)
```

:::concept Ma trận Tương thích Lăn & Kỹ thuật Khóa Không Chặn (PostgreSQL 2026)
Trong suốt 4 pha của **Expand and Contract**, mỗi bước triển khai phải đảm bảo nguyên tắc **"N-1 Compatibility"** (ứng dụng phiên bản trước và phiên bản sau đều đọc/ghi hợp lệ trên cùng lược đồ DB hiện tại):
1. **Không bao giờ giữ khóa bảng dài (Dùng `lock_timeout`):** Trước mọi lệnh DDL trên bảng lớn, luôn đặt `SET lock_timeout = '2s'; SET statement_timeout = '5s';`. Nếu một giao dịch đọc dài đang chặn hàng đợi khóa, DDL tự hủy an toàn để thử lại thay vì làm tắc nghẽn dây chuyền toàn bộ lưu lượng `SELECT`/`INSERT` đứng phía sau hàng đợi khóa `ACCESS EXCLUSIVE`!
2. **Backfill Theo Lô Giới hạn (Bounded Batch Backfill):** Nếu bảng có 10 triệu dòng, tuyệt đối không chạy một lệnh `UPDATE orders SET amount_cents = total_usd * 100 WHERE amount_cents IS NULL;` duy nhất (gây khóa hàng loạt bản ghi, phình WAL và kích hoạt autovacuum storm). Hãy cập nhật từng lô `1,000`–`5,000` dòng theo khóa chính kèm nghỉ ngắn `20–50 ms` giữa các lô.
3. **Ép Ràng buộc Không Khóa Đọc/Ghi (`NOT VALID` + `VALIDATE CONSTRAINT`):** Trên PostgreSQL, lệnh `ALTER TABLE orders ADD CONSTRAINT chk_amt CHECK (amount_cents IS NOT NULL) NOT VALID;` chỉ kiểm tra các dòng *mới chèn* nên lấy khóa cực ngắn (`< 5 ms`); sau đó `ALTER TABLE orders VALIDATE CONSTRAINT chk_amt;` quét toàn bảng kiểm tra dữ liệu cũ dưới mức khóa **`SHARE UPDATE EXCLUSIVE`** — cho phép mọi truy vấn `SELECT/INSERT/UPDATE` sản xuất chạy song song bình thường!
:::

Dưới đây là tệp kịch bản SQL hoàn chỉnh cho từng pha triển khai, có thể dùng làm mẫu chuẩn trong mọi quy trình CI/CD:

```sql
-- === PHA 1: EXPAND (An toàn 100% với Pods v1 đang chạy) ===
SET lock_timeout = '2s';
ALTER TABLE orders ADD COLUMN amount_cents BIGINT NULL;
-- Lưu ý: Từ PostgreSQL 11+, ADD COLUMN ... DEFAULT constant (không volatile) cũng chỉ sửa metadata!
-- Nhưng để NULL trong Expand luôn an toàn nhất với mọi động cơ DB và tránh phồng dữ liệu.

-- === PHA 2: DUAL-WRITE (Deploy v1.5) + CHUNKED BACKFILL ===
-- App v1.5: INSERT/UPDATE ghi cả (total_usd, amount_cents); SELECT đọc COALESCE(amount_cents, total_usd * 100).
-- Chạy worker backfill từng lô 1,000 dòng để không làm nghẽn I/O và Lock:
WITH batch AS (
    SELECT id FROM orders
    WHERE amount_cents IS NULL
    ORDER BY id
    LIMIT 1000
    FOR UPDATE SKIP LOCKED
)
UPDATE orders o
SET amount_cents = o.total_usd * 100
FROM batch b
WHERE o.id = b.id;

-- === PHA 3: VALIDATE KHÔNG CHẶN & CHUYỂN ĐỌC SANG v2 ===
SET lock_timeout = '2s';
ALTER TABLE orders ADD CONSTRAINT chk_orders_amt_nn CHECK (amount_cents IS NOT NULL) NOT VALID;
-- Bước này chạy song song bình thường với mọi SELECT / INSERT / UPDATE!
ALTER TABLE orders VALIDATE CONSTRAINT chk_orders_amt_nn;
-- Nếu cần tạo index trên cột mới, LUÔN dùng CONCURRENTLY (không chặn ghi):
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_orders_amount_cents ON orders (amount_cents);
-- Deploy Pods v2: đọc/ghi trực tiếp amount_cents (vẫn bỏ qua total_usd hoặc đánh dấu nullable).

-- === PHA 4: CONTRACT (Chỉ chạy sau khi 100% Pods v1.5 đã tắt hoàn toàn!) ===
SET lock_timeout = '2s';
ALTER TABLE orders ALTER COLUMN total_usd DROP NOT NULL; -- (Nếu trước đó có NOT NULL)
ALTER TABLE orders DROP COLUMN total_usd;
```

### Lớp 3 — Trade-offs của Expand-and-Contract

Nhược điểm duy nhất của Expand-and-Contract là phải chia một thay đổi thành **3–4 đợt deploy nối tiếp nhau** (mất 1–3 ngày thay vì 1 PR duy nhất). Tuy nhiên, chi phí chờ đợi đó vô cùng rẻ so với một sự cố gián đoạn sản xuất hoặc mất dữ liệu. Trong thực tế, nhiều đội ngũ tự động hóa bước Contract bằng các công cụ migration hiện đại (như `pgroll` cho PostgreSQL tạo dual-version views tự động) để vừa giữ an toàn rolling deploy vừa giảm thao tác tay.

---

## 3. Quản lý Phụ thuộc, Xung đột Kim cương, Monorepo & Chuỗi Cung ứng

### Lớp 1 — Bài toán & Trực giác thực tế

Bạn cài hai thư viện tuyệt vời: `auth-sdk` (cần `crypto-core >= 1.2, < 2.0`) và `telemetry-sdk` (vừa nâng cấp đòi `crypto-core >= 2.1`). Hoặc nghiêm trọng hơn: trên máy cá nhân của bạn bộ test chạy xanh vì máy cài phiên bản thư viện từ tháng trước, nhưng trên máy CI sáng nay lệnh `pip install` tự kéo bản vá `PATCH` mới phát hành đêm qua khiến ứng dụng sập vì thư viện bên thứ ba vô tình thay đổi một hành vi biên (lại là **Định luật Hyrum**!).

### Lớp 2 — Giải phẫu Xung đột Kim cương, `SAT`/`PubGrub`, `Monorepo` & `SBOM`/`SLSA`

#### A. Xung đột Phụ thuộc Kim cương (`Diamond Dependency Problem`) & `SAT`/`PubGrub`

```text
          [App của bạn]
           /         \
    [auth-sdk]     [telemetry-sdk]
         \             /
     (>=1.2,<2.0)  (>=2.1,<3.0)
           \         /
         [crypto-core]  <-- ĐỈNH KIM CƯƠNG: Không có 1 phiên bản nào thỏa cả 2!
```

Tại sao quy ước **SemVer (`MAJOR.MINOR.PATCH`)** không tự động giải quyết được vấn đề này? Thứ nhất, vì **Định luật Hyrum**, ngay cả một bản vá `1.4.2 -> 1.4.3` cũng có thể làm hỏng người dùng nếu họ phụ thuộc vào hành vi sửa đổi; thứ hai, nếu hệ sinh thái chỉ cho phép **một phiên bản duy nhất của mỗi gói trong không gian tên** (như Python, Go, Java JVM classpath, Ruby), giao điểm của hai khoảng ràng buộc có thể rỗng! (Trong khi Node/npm hoặc Rust Cargo hỗ trợ *một phần* nhiều phiên bản song song bằng lồng thư mục hoặc name mangling, nhưng lại có nguy cơ lỗi nếu hai phiên bản đó truyền kiểu dữ liệu của nhau qua biên hàm!).

Các trình quản lý gói cũ dùng giải thuật tham lam (greedy) rất hay sập hoặc cài ra trạng thái hỏng ngầm. Các bộ giải hiện đại (như **`PubGrub`** dùng trong Dart `pub`, Python **`uv`**, hoặc bộ giải **CDCL/SAT** trong Rust Cargo, Poetry) giải quyết bài toán thỏa mãn ràng buộc đầy đủ (*Version Resolution as SAT*) kèm cơ chế lưu các bất tương thích đã học (*conflict-driven clause learning*) để vừa tìm ra nghiệm nhanh hơn hàng trăm lần vừa in ra cây nguyên nhân rõ ràng.

Bắt buộc đi kèm với bộ giải phiên bản là **Tệp Khóa Xác định (Deterministic Lockfile)** — như `uv.lock`, `Cargo.lock`, `package-lock.json`, `go.sum`:
- Lockfile không chỉ ghim chính xác số phiên bản (`1.4.2`) mà còn ghim **mã băm mật mã SHA-256** của từng gói nhị phân/mã nguồn tải về, đảm bảo bản build trên máy lập trình viên, trên CI và trên container sản xuất nhận **đúng từng byte giống hệt nhau**.

#### B. Monorepo vs Polyrepo: Chính sách Một Phiên bản (Single Version Policy) & Bazel/Buck2

| Khía cạnh Kỹ thuật | Monorepo (Google, Meta, Uber) | Polyrepo (Mỗi dịch vụ 1 kho Git) |
| :--- | :--- | :--- |
| **Quản lý Phụ thuộc Nội bộ** | **Single Version Policy (Chính sách 1 Phiên bản)**: 1 thay đổi API cập nhật nguyên tử (atomic commit) cả provider lẫn 40 consumer! **Loại bỏ Diamond Dependency nội bộ.** | Mỗi thay đổi thư viện dùng chung phải phát hành gói -> mở 40 PR nâng cấp ở 40 repo -> dễ trôi lệch phiên bản. |
| **Tái cấu trúc Quy mô lớn** | Tuyệt vời: đổi tên chữ ký hàm xuyên toàn bộ công ty trong 1 PR duy nhất. | Rất chậm và tốn công điều phối chéo giữa các nhóm. |
| **Yêu cầu Hạ tầng Build** | **Cực cao:** Bắt buộc cần hệ thống build đồ thị hành động khép kín (**Bazel, Buck2, Turborepo, Nx**) kèm **Remote Cache & Remote Execution**, cùng Git Partial Clone / Sparse Index (xem `git-linux-containers`). | Nhẹ ở quy mô nhỏ: mỗi repo dùng công cụ chuẩn mặc định (`pytest`, `go test`, `cargo build`) chạy nhanh ngay từ đầu. |

#### C. An ninh Chuỗi Cung ứng Phần mềm (`SBOM`, `SLSA` & `Sigstore`)
Năm 2026, kẻ tấn công ít tốn công tìm lỗ hổng zero-day trong code bạn tự viết; chúng nhắm vào **chuỗi cung ứng (Software Supply Chain)**: chiếm tài khoản maintainer một gói npm/PyPI nhỏ, chèn mã độc vào bản phát hành mới (*typosquatting* / *compromised build*), hoặc đánh tráo artifact trên đường đẩy container registry. Ba hàng rào chuẩn mực để tự vệ gồm:
1. **SBOM (Software Bill of Materials — chuẩn CycloneDX / SPDX):** Danh mục kê khai toàn bộ phụ thuộc trực tiếp và bắc cầu nằm trong bản phát hành (ảnh container hoặc binary), giúp rà quét lỗ hổng CVE (như vụ Log4Shell) chỉ trong vài giây thay vì lục tìm hàng trăm kho mã.
2. **SLSA (Supply-chain Levels for Software Artifacts):** Khung cấp độ bảo đảm nguồn gốc: chứng minh artifact được biên dịch bởi hệ thống CI cô lập (ephemeral runner) từ đúng một commit Git cụ thể, **không phải** build từ máy cá nhân của ai đó rồi đẩy tay lên registry.
3. **Sigstore / Cosign Keyless Signing:** Ký số chứng thực nguồn gốc (provenance attestation) lên mỗi OCI container image ngay trong pipeline CI và xác minh chữ ký tại Admission Controller trước khi Kubernetes cho phép Pod khởi chạy.

### Lớp 3 — Trade-offs Chọn Monorepo và Hệ sinh thái Build

Đừng vội bắt chước Google dựng **Bazel Monorepo** khi đội ngũ chỉ có 8 người và 3 dịch vụ — chi phí viết và bảo trì tệp `BUILD.bazel` cùng hệ thống remote cache sẽ ngốn toàn bộ thời gian kỹ sư nền tảng. Thay vào đó, một **Monorepo gọn nhẹ** dùng workspace chuẩn ngôn ngữ (như `uv workspaces` trong Python, `Cargo workspaces` trong Rust, `pnpm/Nx/Turborepo` trong TypeScript) kết hợp thay đổi lọc theo thư mục (`path-filtering`) trên CI mang lại 80% lợi ích của Monorepo với chỉ 10% chi phí vận hành.

---

## 4. Đường ống CI/CD Hiện đại: `TBD`, `Feature Flags`, `Merge Queues` & `Canary`

### Lớp 1 — Bài toán & Trực giác thực tế

Trong các dự án vẫn giữ thói quen tách nhánh `feature/payment-v2` sống kéo dài **3 tuần**, tuần thứ tư luôn là tuần kinh hoàng mang tên **"Merge Hell"**: ba lập trình viên sửa đè cùng một khối nghiệp vụ, 40 xung đột Git xuất hiện cùng lúc, và không ai dám chắc các đoạn ghép lại có còn chạy đúng ngữ nghĩa hay không. Ngược lại, nếu mọi người cùng đẩy thẳng code chưa hoàn thiện lên `main`, khách hàng ngoài production có thể thấy nút bấm hỏng!

### Lớp 2 — Giải phẫu `Trunk-Based Development`, `Merge Queues` & `Progressive Delivery`

#### A. Trunk-Based Development (TBD) + Feature Flags (Tách Deployment khỏi Release)
- **Trunk-Based Development:** Mọi thay đổi được chia nhỏ thành các nhánh sống ngắn (dưới 1–2 ngày) hoặc commit nhỏ kiểm qua review để tích hợp liên tục vào nhánh chính (`main` / `trunk`).
- **Feature Flags (Tách biệt *Triển khai mã* với *Bật tính năng*):** Code chưa hoàn tất vẫn được đẩy an toàn lên production nhưng nằm sau một cờ điều khiển (`if flags.is_enabled("new_pricing_engine", user_ctx): ...`). Lợi ích kép: (1) thử nghiệm nội bộ ngay trên hạ tầng production; (2) nếu có sự cố, tắt cờ (**Kill Switch**) chỉ mất **< 1 giây** không cần chờ build/rollback container mất 10 phút! Tuy nhiên, bắt buộc có **chính sách xóa cờ hết hạn (Flag Debt TTL)** để tránh codebase biến thành rừng câu lệnh `if/else` chết.

#### B. Hàng đợi Hợp nhất (`Merge Queues`): Diệt Xung đột Ngữ nghĩa (`Semantic Conflict`)
Hãy xem lỗi kinh điển mà Git và CI thông thường không chặn nổi:
- Tại thời điểm `T0`, nhánh `main` ở trạng thái xanh (`C0`).
- **PR #101** đổi tên hàm `calc_tax()` thành `compute_vat()`, chạy CI trên `C0 + PR101` $\implies$ **PASS**.
- **PR #102** (tạo cùng lúc từ `C0`) thêm lời gọi mới tới `calc_tax()`, chạy CI trên `C0 + PR102` $\implies$ **PASS**.
- Hai PR lần lượt bấm nút Merge! Không hề có xung đột dòng văn bản Git nào (*0 text conflict*), nhưng nhánh `main` tại `C0 + PR101 + PR102` lập tức **VỠ BIÊN DỊCH / VỠ TEST**!

**Merge Queue** giải quyết triệt để lỗ hổng này bằng cách dựng một hàng đợi kiểm thử đầu cơ (**Speculative Testing**):

```text
  Nhánh main (C0) ◀── [PR #101] ──▶ CI kiểm trên (C0 + #101)               -> Xanh -> Đẩy lên C1!
                  ◀── [PR #102] ──▶ CI tự tạo nhánh tạm (C0 + #101 + #102) -> PHÁT HIỆN LỖI ĐỘC LẬP!
                                    (Loại #102 ra khỏi hàng đợi, giữ main 100% LUÔN XANH!)
```

#### C. Phát hành Lũy tiến (`Blue-Green` vs `Canary Progressive Delivery`)
Khi artifact đã ký SLSA sẵn sàng ra production, có hai chiến lược chuyển lưu lượng chính:
- **Blue-Green Deployment:** Dựng song song cụm `Green` (phiên bản mới 100%) bên cạnh cụm `Blue` (phiên bản cũ 100%), chạy kiểm tra sức khỏe rồi lật công tắc Load Balancer từ `Blue` sang `Green` trong tích tắc. Ưu điểm là **quay lui (rollback) tức thì** và không có tình trạng hai phiên bản phục vụ chung người dùng; nhược điểm là tốn **gấp đôi tài nguyên tính toán** lúc chuyển đổi và bán kính ảnh hưởng nếu có lỗi ẩn là **100% người dùng** ngay lập tức.
- **Canary Deployment (Progressive Delivery):** Chuyển dần **`1%` $\to$ `5%` $\to$ `25%` $\to$ `100%`** lưu lượng sang phiên bản mới. Công cụ điều phối tự động (như Argo Rollouts, Flagger) truy vấn trực tiếp các chỉ số SLO (tỷ lệ lỗi HTTP `5xx`, độ trễ `p99`, tốc độ đốt Error Budget — xem **Google SRE (`google-sre`, Ch.02 & Ch.03)**) sau mỗi bậc; nếu vượt ngưỡng, tự động cắt lưu lượng về `0%` mà không cần con người thức giấc lúc 2 giờ sáng.

### Lớp 3 — Thực tế Đường ống Tiến hóa Năm 2026

:::modern2026 PubGrub, Speculative Merge Queues & Chuỗi Cung ứng Ký số Năm 2026 | status=evolved
So với quy trình CI/CD giai đoạn 2016–2020 (GitFlow nhiều nhánh dài, `pip install` không lockfile hash, script `ALTER TABLE` thủ công lúc nửa đêm), chuẩn mực kỹ nghệ phát hành năm 2026 kết hợp bốn hàng rào tự động hóa chặt chẽ:
1. **Giải xung đột & Khóa Hash Cực nhanh:** Trong hệ sinh thái Python, **`uv`** dùng bộ giải **PubGrub** giải xong đồ thị phụ thuộc phức tạp kèm `uv.lock` đa nền tảng chỉ trong dưới 1 giây — tương đương trải nghiệm `Cargo.lock` của Rust và `pnpm-lock.yaml` của TypeScript.
2. **Di trú Lược đồ Không Gián đoạn:** Mọi PR sửa cấu trúc bảng đều bị linter SQL (như `squawk` / `atlas`) chặn từ vòng review nếu phát hiện lệnh `RENAME`, `DROP` hoặc `ADD CONSTRAINT` giữ khóa bảng mà chưa tách qua chu trình **Expand-and-Contract**.
3. **Merge Queue Đầu cơ Mặc định:** Ở mọi kho mã có trên 10 PR mỗi ngày, Merge Queue gộp lô (batch) kết hợp chạy chọn lọc bộ test bị ảnh hưởng giữ nhánh `main` xanh liên tục 99.9% thời gian.
4. **Chứng thực SLSA + SBOM Tích hợp:** Mọi artifact phát hành đều gắn sẵn tệp chứng thực nguồn gốc Sigstore và danh mục SBOM để rà lỗ hổng tức thời khi có cảnh báo an ninh mới.
:::

---

## Tóm tắt Chương 5 & Bước chuyển sang Chương 6

Chương 5 đã hoàn thiện mảnh ghép tiến hóa: chia nhỏ đại phẫu bằng **Strangler Fig** và **Branch by Abstraction**, đổi cấu trúc cơ sở dữ liệu trực tuyến an toàn tuyệt đối bằng **Expand-and-Contract 4 pha**, giữ môi trường build xác định trước **Diamond Dependency** qua **PubGrub + Lockfiles + SBOM/SLSA**, và vận hành dòng chảy liên tục với **TBD**, **Feature Flags**, **Merge Queues** và **Canary**. Tuy nhiên, ngay cả hệ thống được thiết kế tốt nhất và kiểm thử kỹ nhất vẫn sẽ gặp những kịch bản bất ngờ chưa từng lường trước ngoài production — hay còn gọi là các *Unknown Unknowns* vận hành. Làm thế nào để nhìn xuyên thấu từng milli-giây thực thi của hệ thống phân tán và giữ vững kỷ luật kiến trúc khi đội ngũ tăng tốc bằng AI năm 2026? Chương 6 sẽ khép lại cuốn sách với **Kỹ nghệ Khả năng Quan sát (`OpenTelemetry`)** và **Tổng hợp Toàn vẹn Kiến trúc Kỷ nguyên AI 2026**.
