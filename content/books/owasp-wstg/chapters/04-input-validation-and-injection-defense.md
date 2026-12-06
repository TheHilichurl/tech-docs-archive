# Chương 4: Kiểm định Đầu vào Phần 1 — Cơ chế Tiêm mã Phía Máy chủ (SQLi · NoSQL · Command · SSTI · SSRF)

## 4.1. Nguyên lý Nền tảng: Tách bạch Tuyệt đối *Mã lệnh (Code)* khỏi *Dữ liệu (Data)*

Mọi lỗ hổng tiêm mã (*Injection*) phía máy chủ — từ SQL Injection, NoSQL Injection, OS Command Injection, Server-Side Template Injection (SSTI) cho đến Server-Side Request Forgery (SSRF) — đều xuất phát từ **một nguyên nhân gốc rễ duy nhất trong khoa học máy tính**: sự hòa trộn giữa **Mặt phẳng Điều khiển (*Control Plane / Code*)** và **Mặt phẳng Dữ liệu (*Data Plane / Untrusted Input*)** trước khi bộ phân tích cú pháp (*parser*) hoặc trình thông dịch của hệ thống đích xử lý.

Trong chuẩn OWASP WSTG, toàn bộ miền kiểm thử này thuộc nhóm **`WSTG-INPV`** (*Input Validation Testing* trong v4.2, được tái cấu trúc và mở rộng thành **`WSTG-INJT`** — *Injection Testing* trong phiên bản WSTG cập nhật mới nhất).

### Vì sao Bộ lọc Danh sách Đen (*Denylist / Regex Filtering*) Luôn Thất bại?

Một phản xạ phổ biến nhưng sai lầm về bản chất kiến trúc khi đối mặt với lỗi tiêm mã là cố gắng viết bộ lọc chuỗi để xóa hoặc chặn các từ khóa hay ký tự "nguy hiểm" (như chặn từ khóa SQL, chặn dấu chấm phẩy hay chặn chuỗi `127.0.0.1`). Cách tiếp cận **danh sách đen (*denylist*)** chắc chắn thất bại vì ba lý do lý thuyết lẫn thực tiễn:

1. **Độ phức tạp của Ngữ pháp Hình thức (*Formal Grammars*):** Các ngôn ngữ đích như SQL, JavaScript, Bash, Jinja2 hay bộ phân tích cú pháp URL/IP sở hữu hàng chục cách biểu diễn tương đương về mặt ngữ nghĩa cho cùng một cấu trúc lệnh (mã hóa đa lớp, chú thích nội tuyến, ký tự khoảng trắng phi chuẩn, chuẩn hóa Unicode, toán tử thay thế). Một biểu thức chính quy đơn giản không thể phân tích tương đương một bộ phân tích cú pháp phi ngữ cảnh (*Context-Free Grammar parser*).
2. **Sai lệch Bộ phân tích Cú pháp (*Parser Differentials*):** Tường lửa ứng dụng web (WAF) ở tầng biên và bộ xử lý lõi ở tầng backend (Cơ sở dữ liệu, Shell, HTTP client) diễn giải cùng một chuỗi byte đầu vào theo các quy tắc khác nhau, tạo ra khe hở cho đầu vào hợp lệ qua mắt bộ lọc nhưng vẫn kích hoạt ngữ nghĩa điều khiển tại đích.
3. **Phá hỏng Dữ liệu Nghiệp vụ Hợp lệ:** Việc chặn cứng các ký tự thông thường như dấu nháy đơn (`O'Connor`), dấu ngoặc nhọn hay từ khóa thông dụng trong văn bản kỹ thuật làm suy giảm chất lượng sản phẩm mà vẫn không giải quyết được căn nguyên lỗ hổng.

```mermaid
flowchart LR
    subgraph Bad["Mô hình Lỗi: Ghép chuỗi (Trộn Code + Data)"]
        direction LR
        U1["Dữ liệu Không Tin cậy"] --> C1["Nối chuỗi động\n(String Concatenation)"]
        T1["Khung Mã lệnh"] --> C1
        C1 --> P1["Parser / Interpreter đích\n(Phân tích lại toàn bộ chuỗi\n=> Dữ liệu biến thành Mã lệnh!)"]
    end

    subgraph Good["Mô hình An toàn: Tách bạch Cấu trúc (Structured API)"]
        direction LR
        T2["Khung Mã lệnh Tĩnh"] --> AST["Biên dịch / Cố định AST\n(Hoặc mảng argv / Template tĩnh)"]
        U2["Dữ liệu Không Tin cậy\n(Đã qua Schema Allowlist)"] -->|"Truyền kênh dữ liệu tách biệt"| Bind["Ràng buộc Giá trị (Bind)\nChỉ mang ngữ nghĩa Dữ liệu thuần"]
        AST --> Exec["Thực thi An toàn"]
        Bind --> Exec
    end
```

Do đó, chiến lược phòng thủ kiến trúc cho toàn bộ lớp lỗ hổng tiêm mã luôn tuân theo **Ba Nguyên tắc Bất biến**:
1. **Sử dụng Giao diện Có Cấu trúc (*Structured / Parameterized APIs*):** Tách cứng đường truyền mã lệnh và đường truyền dữ liệu ở cấp độ giao thức hoặc lời gọi hệ thống (*Prepared Statements*, `execve` dạng mảng đối số, biến ngữ cảnh của bộ máy khuôn mẫu tĩnh).
2. **Kiểm định Đầu vào theo Lược đồ Danh sách Cho phép (*Strict Schema Allowlist Validation*):** Ép buộc kiểu dữ liệu nguyên thủy (*primitive types*), giới hạn độ dài, phạm vi giá trị và bảng ánh xạ định danh hợp lệ ngay tại biên ứng dụng (bổ trợ chiều sâu, đặc biệt bắt buộc tại các vị trí cú pháp không thể tham số hóa).
3. **Nguyên tắc Đặc quyền Tối thiểu (*Least Privilege*) tại Đích Thực thi:** Tài khoản kết nối DB không có quyền DDL/File/Superuser, tiến trình ứng dụng chạy phi đặc quyền trong container chỉ đọc, và mạng đi ra (*egress*) bị chặn mặc định tới vùng mạng nội bộ và metadata đám mây.

---

## 4.2. Giải phẫu SQL Injection & Cơ chế Parameterized Queries (`WSTG-INPV-05` / `WSTG-INJT-04`)

**SQL Injection (SQLi)** xảy ra khi đầu vào không tin cậy được nội suy trực tiếp vào văn bản câu lệnh SQL trước khi gửi tới hệ quản trị cơ sở dữ liệu (PostgreSQL, MySQL, Oracle, SQL Server). Trong phương pháp luận kiểm thử WSTG, SQLi được phân loại theo kênh quan sát phản hồi gồm ba nhóm:
- **In-band SQLi (*Error-based* & *Union-based*):** Kết quả truy vấn hoặc thông báo lỗi cấu trúc cơ sở dữ liệu trả thẳng về trên cùng kênh HTTP phản hồi.
- **Inferential / Blind SQLi (*Boolean-based* & *Time-based*):** Ứng dụng không trả dữ liệu trực tiếp hay thông báo lỗi, nhưng sự khác biệt về trạng thái phản hồi đúng/sai hoặc độ trễ thời gian thực thi của truy vấn cho phép suy luận từng bit thông tin.
- **Out-of-Band SQLi (OAST):** Hệ quản trị cơ sở dữ liệu bị kích hoạt phát sinh kết nối mạng phụ (DNS/HTTP) ra ngoài khi các hàm mạng mở rộng chưa bị vô hiệu hóa.

### Cơ chế Tầng thấp của Prepared Statements / Parameterized Queries

Tại sao **Parameterized Queries (Prepared Statements)** lại loại bỏ **100% SQL Injection trên vùng giá trị** mà không cần bất kỳ hàm thoát ký tự (*escaping*) thủ công nào? Câu trả lời nằm ở **giao thức tầng dây (*Binary Wire Protocol*)** giữa trình điều khiển (*DB Driver*) và máy chủ cơ sở dữ liệu (như *Extended Query Protocol* của PostgreSQL gồm các thông điệp `Parse` $\rightarrow$ `Bind` $\rightarrow$ `Execute`, hay giao thức nhị phân `COM_STMT_PREPARE` $\rightarrow$ `COM_STMT_EXECUTE` của MySQL):

1. **Pha 1 — Biên dịch Cấu trúc (`Parse / Prepare`):** Ứng dụng gửi khung câu lệnh chỉ chứa các ký hiệu giữ chỗ (*placeholders* như `$1, $2` trên PostgreSQL hoặc `?` trên MySQL/SQLite):
   `SELECT id, total_cents FROM invoices WHERE tenant_id = $1 AND status = $2`
   Hệ quản trị CSDL phân tích từ vựng, phân tích cú pháp, xây dựng **Cây Cú pháp Trừu tượng (AST)** và lập kế hoạch thực thi (*execution plan*). Tại thời điểm này, **ngữ pháp và cấu trúc cây AST đã bị đóng băng vĩnh viễn**.
2. **Pha 2 — Ràng buộc Tham số (`Bind`) và Thực thi (`Execute`):** Trình điều khiển gửi riêng các giá trị dữ liệu người dùng dưới dạng gói tin nhị phân kèm độ dài và kiểu dữ liệu rõ ràng (`TEXT`, `INT8`, `UUID`). Máy chủ CSDL đưa trực tiếp các giá trị đó vào các nút lá (*literal leaf nodes*) của cây AST đã biên dịch mà **không bao giờ gọi lại bộ phân tích cú pháp SQL**. Mọi dấu nháy đơn, dấu chấm phẩy hay từ khóa SQL nằm trong tham số chỉ đơn thuần được so khớp như những chuỗi ký tự bình thường.

:::concept Giải nghĩa Kỹ thuật: Cạm bẫy "Emulated Prepared Statements" và Xử lý Định danh Động
Hai điểm mù phổ biến khiến hệ thống tưởng rằng mình đã an toàn trước SQLi nhưng thực tế vẫn tiềm ẩn rủi ro:
1. **Prepared Statements Giả lập phía Client (*Client-Side Emulation*):** Một số trình điều khiển cũ (điển hình như PHP PDO MySQL mặc định `PDO::ATTR_EMULATE_PREPARES => true`) không gửi hai pha tách biệt xuống máy chủ DB mà tự động nối chuỗi và thoát ký tự ngay tại tầng client. Trong một số cấu hình bảng mã đa byte kế thừa (như GBK/Shift_JIS) hoặc khi cấu hình `charset` không nhất quán giữa client và server, cơ chế giả lập này từng phát sinh lỗi thoát ký tự. Quy tắc chuẩn là **luôn tắt chế độ giả lập** (`ATTR_EMULATE_PREPARES => false`) và dùng **Native Server-Side Prepared Statements** trên kết nối `UTF-8` (`utf8mb4`).
2. **Định danh Động (*Dynamic Identifiers*) Không Thể Tham số hóa:** Chuẩn SQL không cho phép đặt placeholder (`$1`, `?`) cho tên bảng, tên cột trong mệnh đề `ORDER BY`, hay hướng sắp xếp (`ASC`/`DESC`). Nếu lập trình viên nối thẳng tham số `sort_by` từ query string vào `ORDER BY`, SQLi lập tức xuất hiện trở lại! Giải pháp duy nhất an toàn là **Ánh xạ Danh sách Cho phép Tĩnh (*Static Allowlist Map*)**: chỉ chấp nhận khóa hợp lệ nằm trong từ điển cố định phía máy chủ rồi lấy tên cột nội bộ tương ứng.
:::

### Bẫy ORM Injection (`WSTG-INJT-04.7`) và Mã Nguồn Phòng thủ Chuẩn

Các bộ ánh xạ đối tượng–quan hệ (**ORM** như SQLAlchemy, Django ORM, Hibernate/JPA, Prisma, TypeORM, ActiveRecord) tự động tham số hóa hầu hết truy vấn CRUD chuẩn, nhưng **KHÔNG phải lá chắn tuyệt đối**. **ORM Injection** phát sinh khi lập trình viên:
- Dùng hàm thoát hiểm truy vấn thô (`Model.objects.raw(f"...")`, `sequelize.query(...)`, `prisma.$queryRawUnsafe(...)`, `entityManager.createQuery("... " + input)`) để viết báo cáo phức tạp hoặc truy vấn HQL/JPQL/DQL động bằng phép nối chuỗi.
- Truyền trực tiếp tên trường lọc hoặc trường sắp xếp do người dùng kiểm soát vào phương thức ORM (`order_by(user_field)` hoặc bộ lọc dictionary `**request.json` trong Django ORM có thể cho phép đi xuyên quan hệ khóa ngoại như `owner__password__startswith` để rút trích dữ liệu nhạy cảm theo kiểu *ORM Leak*).

```python
# Ví dụ Phòng thủ Chuẩn (PostgreSQL + psycopg3):
# Kết hợp Native Parameterized Query cho giá trị + Static Allowlist Map cho định danh động
ALLOWED_SORT_COLUMNS = {
    "created_at": "created_at",
    "amount": "total_cents",
    "status": "status",
}
ALLOWED_DIRECTIONS = {"asc": "ASC", "desc": "DESC"}

def list_tenant_invoices(conn, tenant_id: str, status_filter: str, sort_key: str, direction: str):
    # 1. Định danh động phải ánh xạ tuyệt đối qua bảng tĩnh (từ chối hoặc rơi về mặc định an toàn)
    safe_col = ALLOWED_SORT_COLUMNS.get(sort_key, "created_at")
    safe_dir = ALLOWED_DIRECTIONS.get(direction.lower(), "DESC")

    # 2. Mọi giá trị dữ liệu bắt buộc đi qua placeholder tham số hóa (%s / $1)
    query = f"""
        SELECT id, invoice_number, total_cents, status, created_at
        FROM invoices
        WHERE tenant_id = %s AND status = %s
        ORDER BY {safe_col} {safe_dir}
        LIMIT 50
    """
    with conn.cursor() as cur:
        cur.execute(query, (tenant_id, status_filter))
        return cur.fetchall()
```

---

## 4.3. Phòng thủ NoSQL Operator Injection (`WSTG-INPV-05.6` / `WSTG-INJT-04.6`)

Một ngộ nhận phổ biến là *"chuyển sang cơ sở dữ liệu NoSQL dạng tài liệu (MongoDB, CouchDB) sẽ miễn nhiễm với lỗi tiêm mã truy vấn vì không có cú pháp SQL"*. Thực tế hoàn toàn ngược lại: các cơ sở dữ liệu NoSQL biểu diễn truy vấn bằng chính cấu trúc đối tượng **JSON/BSON**, trong đó các toán tử truy vấn được phân biệt chỉ bằng tiền tố ký tự `$` (chẳng hạn `$ne`, `$gt`, `$in`, `$regex`, `$or`, `$where`).

### Cơ chế Gốc rễ: Nhầm lẫn Kiểu Dữ liệu (*Type Confusion*) & Thực thi Kịch bản Phía Máy chủ

NoSQL Operator Injection thường phát sinh từ hai mẫu kiến trúc lỗi:
1. **Nhầm lẫn Kiểu Dữ liệu giữa `string` và `object`:** Trong Node.js/Express hoặc PHP, các bộ phân tích JSON (`express.json()`) và query string lồng nhau (`qs`) tự động chuyển đổi cấu trúc khóa-giá trị thành đối tượng lồng (*nested object*). Nếu backend viết `db.users.findOne({ username: req.body.username, token: req.body.token })` với giả định `req.body.token` luôn là một chuỗi, nhưng client gửi vào một đối tượng JSON chứa toán tử so sánh (như toán tử khác rỗng `$ne` hoặc biểu thức chính quy `$regex`), trình điều khiển MongoDB sẽ diễn giải đối tượng đó là **biểu thức điều kiện truy vấn (Control Plane)** thay vì giá trị so khớp (Data Plane) — dẫn tới vượt qua kiểm tra điều kiện hoặc trích xuất dữ liệu từng ký tự bằng `$regex`.
2. **Nối chuỗi vào Bộ Đánh giá JavaScript phía Máy chủ:** Khi ứng dụng sử dụng các toán tử cho phép thực thi JavaScript bên trong tiến trình cơ sở dữ liệu (như `$where`, `$function`, `$accumulator` hoặc `mapReduce` trong MongoDB) kết hợp nối chuỗi đầu vào người dùng, kẻ tấn công có thể tiêm mã JavaScript thực thi trực tiếp trên động cơ truy vấn và gây cạn kiệt tài nguyên (ReDoS / CPU exhaustion).

### Kiến trúc Phòng thủ NoSQL 4 Lớp

```typescript
import { z } from "zod";

// Lớp 1: Kiểm định Lược đồ Nghiêm ngặt — ép buộc kiểu nguyên thủy (từ chối tuyệt đối object/array)
const LookupOrderSchema = z.object({
  orderCode: z.string().trim().regex(/^[A-Z0-9-]{6,32}$/),
  customerEmail: z.string().trim().email().max(254),
});

async function findOrderSafely(db: any, rawInput: unknown, tenantId: string) {
  const parsed = LookupOrderSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new Error("Dữ liệu đầu vào không khớp lược đồ hợp lệ");
  }

  // Lớp 2: Sử dụng toán tử so khớp bằng tường minh ($eq) — đảm bảo giá trị luôn là hằng số dữ liệu
  return db.collection("orders").findOne({
    tenantId: { $eq: tenantId },
    orderCode: { $eq: parsed.data.orderCode },
    customerEmail: { $eq: parsed.data.customerEmail },
  });
}
```

Song song với mã nguồn trên, cấu hình vận hành MongoDB bắt buộc bổ sung hai lớp bảo vệ hạ tầng:
- **Lớp 3 — Tắt hoàn toàn JavaScript phía máy chủ:** Cấu hình `security.javascriptEnabled: false` trong `mongod.conf` (hoặc cờ `--noscripting`), vô hiệu hóa vĩnh viễn `$where`, `$function` và `mapReduce` trên toàn cụm.
- **Lớp 4 — Chống ReDoS và Làm sạch Khóa Đầu vào:** Không bao giờ truyền trực tiếp đầu vào người dùng vào `$regex` mà không thoát toàn bộ siêu ký tự biểu thức chính quy và đặt giới hạn thời gian thực thi truy vấn (`maxTimeMS`), đồng thời áp dụng quy tắc từ chối mọi khóa JSON người dùng gửi lên bắt đầu bằng `$` hoặc chứa dấu chấm `.` (trừ khi lược đồ yêu cầu tường minh).

---

## 4.4. OS Command Injection & Nguyên lý Cô lập Tầng Syscall (`WSTG-INPV-12` / `WSTG-INJT-11`)

**OS Command Injection** là một trong những lỗ hổng có mức độ nghiêm trọng cao nhất vì nó trao trực tiếp quyền thực thi lệnh hệ điều hành trong ngữ cảnh tiến trình ứng dụng.

### Vì sao `sh -c` Nguy hiểm và `execve` Mảng Đối số Lại An toàn?

Để hiểu bản chất gốc rễ, hãy đối chiếu cách hệ điều hành POSIX (Linux/macOS) khởi tạo tiến trình con qua hai mô hình API:

| Đặc tính Kiến trúc | API Qua Trình Thông dịch Shell (`sh -c` / `cmd.exe /c`) | API Trực tiếp Tầng System Call (`execve` với mảng `argv[]`) |
|---|---|---|
| **Hàm tiêu biểu** | Python `os.system()`, `subprocess.run(..., shell=True)`; Node.js `child_process.exec()`; C `system()`, `popen()`; PHP `shell_exec()`. | Python `subprocess.run([...], shell=False)`; Node.js `child_process.execFile()`; Go `exec.Command()`; Java `ProcessBuilder`. |
| **Luồng thực thi nhân HĐH** | Khởi chạy tiến trình `/bin/sh` và đưa toàn bộ chuỗi ghép nối cho shell phân tích lại từ đầu. | Gọi thẳng lời gọi hệ thống `execve(pathname, argv[], envp[])` nạp tệp nhị phân đích với danh sách đối số tách rời sẵn trong bộ nhớ. |
| **Xử lý siêu ký tự Shell** | Shell diễn giải dấu phân cách lệnh, đường ống, chuyển hướng, thay thế biến môi trường và thực thi lệnh con. | **Không có trình thông dịch shell nào được khởi chạy.** Mọi ký tự đặc biệt trong phần tử `argv[i]` chỉ là mảng byte dữ liệu thuần túy. |

### Ba Tầng Phòng thủ OS Command Injection (Bao gồm Chống Argument Injection)

1. **Tầng 1 — Loại bỏ Hoàn toàn Lời gọi Tiến trình Ngoài (Ưu tiên tối đa):** Trước khi gọi bất kỳ tiện ích CLI nào (`convert`, `tar`, `curl`, `nslookup`, `openssl`), hãy đặt câu hỏi: *Ngôn ngữ lập trình có thư viện gốc tin cậy đảm nhiệm tác vụ này không?* Dùng thư viện gốc (ví dụ `Pillow`/`libvips` thay vì gọi CLI xử lý ảnh, `tarfile` thay vì `tar`, `dnspython` thay vì `dig`) triệt tiêu hoàn toàn bề mặt tấn công tiến trình con.
2. **Tầng 2 — Bắt buộc Dùng Mảng Đối số (`shell=False`) với Đường dẫn Nhị phân Tuyệt đối:** Khi bắt buộc gọi chương trình ngoài (như `ffmpeg` hoặc `exiftool`), truyền đường dẫn tuyệt đối của tệp thực thi (`/usr/bin/exiftool`), không dựa vào biến môi trường `$PATH` không kiểm soát, đặt `shell=False` và thiết lập giới hạn tài nguyên (`timeout`, môi trường `env` tối giản).
3. **Tầng 3 — Chống Tiêm Tham số Cờ (*Argument Injection*):** Ngay cả khi dùng `shell=False` an toàn trước siêu ký tự shell, một lớp lỗ hổng tinh vi vẫn tồn tại nếu đầu vào người dùng bắt đầu bằng dấu gạch ngang `-` (ví dụ một tên tệp hoặc tên nhánh bắt đầu bằng `-` được truyền vào `git`, `tar`, `rsync` hoặc `grep`). Chương trình đích sẽ diễn giải phần tử `argv[i]` đó như một **tùy chọn cờ điều khiển (*command-line flag*)** thay vì dữ liệu.
   - **Khắc phục bắt buộc:** Luôn chèn dấu phân cách kết thúc tùy chọn **`--`** (theo chuẩn POSIX Utility Syntax Guidelines) trước mọi đối số đến từ dữ liệu người dùng, đồng thời kiểm định chặt đầu vào theo mẫu allowlist (cấm dấu `-` ở đầu và cấm đường dẫn tương đối).

```python
import re
import subprocess
from pathlib import Path

SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
MEDIA_ROOT = Path("/srv/media/safe").resolve(strict=True)

def inspect_media_metadata(media_id: str) -> str:
    if not SAFE_ID_RE.fullmatch(media_id):
        raise ValueError("Mã định danh phương tiện không hợp lệ")

    target_file = (MEDIA_ROOT / f"{media_id}.mp4").resolve()
    if not target_file.is_relative_to(MEDIA_ROOT) or not target_file.is_file():
        raise FileNotFoundError("Không tìm thấy tệp hợp lệ")

    # An toàn tầng syscall: shell=False, đường dẫn nhị phân tuyệt đối, dấu '--' chặn Argument Injection
    result = subprocess.run(
        ["/usr/bin/ffprobe", "-v", "error", "-show_format", "-of", "json", "--", str(target_file)],
        shell=False,
        capture_output=True,
        text=True,
        timeout=10,
        check=True,
        env={"LC_ALL": "C"},  # Môi trường tối giản, không truyền biến bí mật ứng dụng xuống tiến trình con
    )
    return result.stdout
```

---

## 4.5. Server-Side Template Injection — SSTI (`WSTG-INPV-18` / `WSTG-INJT-17`)

Các bộ máy khuôn mẫu phía máy chủ (**Template Engines** như Jinja2/Python, Twig/PHP, Freemarker & Thymeleaf/Java, ERB/Ruby, Razor/.NET) được thiết kế để kết hợp một **Khuôn mẫu Tĩnh (Code)** với **Dữ liệu Động (Data)** nhằm kết xuất HTML, email hoặc văn bản PDF.

**SSTI** xảy ra khi lập trình viên phá vỡ ranh giới giữa hai thành phần này bằng cách **nối trực tiếp đầu vào người dùng vào chuỗi mã nguồn khuôn mẫu** (thay vì truyền nó dưới dạng biến tham số vào hàm kết xuất). Ví dụ kinh điển là việc xây dựng thông báo chào mừng hoặc thông báo lỗi bằng cách ghép chuỗi `f"Xin chào {user_input}!"` rồi đưa cả chuỗi đó vào hàm `render_template_string()`. Bộ máy khuôn mẫu khi đó biên dịch và đánh giá các dấu phân cách biểu thức trong `user_input` như mã chương trình thực thụ; vì hầu hết template engine đầy đủ tính năng đều cho phép truy cập thuộc tính đối tượng, chuỗi kế thừa lớp (*Method Resolution Order / Reflection*) hoặc biến toàn cục cấu hình, SSTI thường leo thang thẳng tới rò rỉ bí mật ứng dụng hoặc Thực thi Mã Từ xa (RCE).

### Bảng Kiến trúc Chọn lọc và Phòng thủ Template Engine

| Nhu cầu Nghiệp vụ | Kiến trúc Phòng thủ Bắt buộc | Lý do Kỹ thuật |
|---|---|---|
| **Hiển thị trang web / Email nội bộ thông thường** | **Chỉ tải tệp template tĩnh từ thư mục mã nguồn cố định** (`render_template("welcome.html", name=user_input)`), bật **Auto-Escaping** mặc định cho ngữ cảnh HTML/XML. | Dữ liệu người dùng chỉ đi vào bảng ký hiệu ngữ cảnh (*context dictionary*) — không bao giờ qua trình phân tích cú pháp template. |
| **Cho phép người dùng cuối tự thiết kế mẫu (Email Marketing, Mẫu Hóa đơn SaaS)** | Bắt buộc dùng **Logicless Template Engine** (**Mustache**, **Liquid**, hoặc **Handlebars** với tùy chọn nghiêm ngặt chặn truy cập prototype). | Các bộ máy *Logicless* bị giới hạn ngôn ngữ ở mức thay thế biến đơn thuần và vòng lặp cơ bản; chúng không có năng lực gọi phương thức tùy ý, không hỗ trợ reflection và không cho phép duyệt chuỗi lớp đối tượng. |
| **Bắt buộc cần biểu thức động nâng cao từ người dùng** | Không tin tưởng hoàn toàn vào `SandboxedEnvironment` đơn lẻ (sandbox tầng ngôn ngữ thường có lịch sử bị vượt qua qua gadget chuỗi thuộc tính mới). Phải kết hợp **Sandbox + Cho phép danh sách thuộc tính tường minh + Cô lập Thực thi** trong tiến trình/container riêng biệt (hoặc WebAssembly/V8 Isolate) không có quyền truy cập biến môi trường, tệp hệ thống hay mạng nội bộ. | Giảm bán kính tác động xuống bằng 0 ngay cả khi xuất hiện lỗ hổng thoát sandbox mới (*sandbox escape*). |

---

## 4.6. Server-Side Request Forgery — SSRF & Bảo vệ Cloud Metadata (`WSTG-INPV-19` / `WSTG-INJT-18`)

**SSRF** xuất hiện khi một tính năng ứng dụng yêu cầu máy chủ tự khởi tạo kết nối mạng đi ra (*outbound HTTP/TCP request*) dựa trên URL hoặc tên miền do người dùng cung cấp — rất phổ biến trong các tính năng hiện đại như **đăng ký Webhook**, **xem trước liên kết (*Link Preview / OpenGraph*)**, **nhập dữ liệu/ảnh đại diện từ URL**, **chuyển đổi HTML sang PDF/ảnh chụp màn hình**, hay **tự động khám phá cấu hình OIDC/SAML**.

Điểm khiến SSRF đặc biệt nguy hiểm trong kiến trúc Đám mây và Microservices là **Mối quan hệ Tin cậy Theo Tô-pô Mạng (*Network-Topology Trust*)**: các dịch vụ hạ tầng nội bộ (dịch vụ siêu dữ liệu đám mây **IMDS** tại `169.254.169.254`, cổng quản trị localhost, Kubernetes API, Redis/Elasticsearch nội bộ, hệ thống quản trị không lộ ra Internet) thường không thể truy cập từ ngoài nhưng lại tin tưởng hoặc cho phép kết nối trực tiếp từ bên trong mạng VPC/Pod của máy chủ ứng dụng.

```mermaid
flowchart TB
    User["Người dùng / Đầu vào URL"] --> App["Máy chủ Ứng dụng\n(Webhook / PDF Gen / URL Importer)"]
    App --> V1["Lớp 1: Kiểm định Scheme (chỉ https)\n& Domain Allowlist"]
    V1 --> V2["Lớp 2: Phân giải DNS 1 Lần\nKiểm tra Toàn bộ IPv4/IPv6\n(Chặn RFC1918, Loopback, 169.254/16)\n+ Ghim IP Socket (Chống DNS Rebinding)\n+ Tắt Redirect tự động"]
    V2 --> Proxy["Lớp 3: Dedicated Egress Proxy\n(VD: Smokescreen trong Subnet Cô lập\nDefault-Deny tới VPC nội bộ)"]
    Proxy -->|"Chỉ cho phép IP công cộng hợp lệ"| Ext["Dịch vụ Đích Bên Ngoài"]
    App -. "CHẶN CỨNG ở cả App + NetworkPolicy + IMDSv2 HopLimit=1" .-> Meta["Vùng Cấm:\n- 169.254.169.254 (Cloud IMDS)\n- 127.0.0.0/8 & ::1 (Loopback)\n- 10/8, 172.16/12, 192.168/16 (VPC)"]
```

### Bốn Cạm bẫy Kỹ thuật Phá vỡ Bộ lọc SSRF Sơ sài

Khi đánh giá phòng thủ theo `WSTG-INJT-18`, một hàm kiểm tra URL viết vội kiểu `if "127.0.0.1" in url or "169.254" in url: reject()` luôn thất bại trước bốn cơ chế giao thức chuẩn:

1. **Biến thể Biểu diễn Địa chỉ IP & Sai lệch Trình Phân tích URL (*URL Parser Differentials*):** Địa chỉ IPv4 có thể biểu diễn hợp lệ dưới dạng số nguyên 32-bit thập phân, bát phân, thập lục phân, dạng rút gọn, hoặc ánh xạ trong IPv6 (`::ffff:169.254.169.254` / `::ffff:127.0.0.1`). Ngoài ra, nếu hàm kiểm tra dùng một thư viện phân tích URL khác với thư viện HTTP client thực sự gửi yêu cầu (đặc biệt với các cấu trúc chứa ký tự `@`, `\`, nhiều dấu `#` hoặc tên miền quốc tế hóa IDNA), phần *host* được kiểm tra và phần *host* được kết nối có thể hoàn toàn khác nhau.
2. **Vượt rào bằng Chuyển hướng HTTP (*HTTP 301/302/307 Redirect*):** Máy chủ ứng dụng kiểm tra URL ban đầu thấy trỏ tới tên miền công cộng hợp lệ nên cho qua, nhưng thư viện HTTP client có mặc định `follow_redirects=True` sẽ tự động đi theo header `Location` mà máy chủ ngoài trả về trỏ thẳng vào mạng nội bộ hoặc dịch vụ metadata mà không hề chạy lại bộ lọc IP.
3. **DNS Rebinding — Lỗ hổng TOCTOU (*Time-of-Check to Time-of-Use*):**
   - **Thời điểm $t_1$ (Check):** Mã kiểm tra gọi `socket.getaddrinfo("dynamic.example")` $\rightarrow$ nhận IP công cộng hợp lệ (`93.184.216.34`) với `TTL = 0` $\rightarrow$ đánh dấu *An toàn*.
   - **Thời điểm $t_2$ (Use):** Vài mili-giây sau, HTTP client thực thi yêu cầu và tự gọi lại phân giải DNS $\rightarrow$ máy chủ DNS thẩm quyền của tên miền đó trả về bản ghi thứ hai là `169.254.169.254` hoặc `127.0.0.1` $\rightarrow$ kết nối thực sự đi thẳng vào đích nội bộ!
4. **Kênh Ẩn, Trình Tạo PDF & Tác vụ Bất đồng bộ (*Blind SSRF*):** Trong tính năng xuất PDF từ HTML (sử dụng Headless Chromium / wkhtmltopdf / WeasyPrint), các thẻ tài nguyên nhúng (`<img>`, `<iframe>`, CSS `url()`, SVG) có thể tự kích hoạt yêu cầu nội bộ hoặc đọc tệp `file://` nếu không tắt truy cập tệp cục bộ và không cô lập mạng cho tiến trình kết xuất. Tương tự, tính năng webhook lưu URL trước rồi cập nhật qua `PUT`/`PATCH` cần đảm bảo quy trình xác minh chạy lại tại **chính thời điểm gửi đi (*delivery time*)**, không chỉ lúc đăng ký.

:::concept Giải nghĩa Kỹ thuật: Vì sao Phải Ghim IP (DNS Pinning) ở Tầng Transport Để Triệt tiêu DNS Rebinding?
Giải pháp duy nhất ở tầng ứng dụng loại bỏ triệt để lỗ hổng TOCTOU DNS Rebinding là hợp nhất bước *Check* và bước *Use* thành **một thao tác nguyên tử (*atomic connect*)**:
1. Tắt hoàn toàn tự động theo dõi redirect (`allow_redirects=False`). Nếu nghiệp vụ cần theo redirect (tối đa 2–3 bước), lặp lại toàn bộ quy trình kiểm tra từ đầu cho từng URL `Location`.
2. Phân giải DNS một lần duy nhất thu về danh sách địa chỉ IP; chuyển đổi chuẩn hóa mọi địa chỉ IPv6 dạng *IPv4-mapped* (`ip.ipv4_mapped`) về IPv4 gốc rồi kiểm tra bằng hàm chuẩn (`ip.is_global` và không thuộc mọi dải Private, Loopback, Link-Local, Multicast, Reserved, CGNAT `100.64.0.0/10`, Unspecified `0.0.0.0/8`).
3. **Mở kết nối TCP trực tiếp tới chính địa chỉ IP đã vượt qua kiểm định** (thông qua custom Dialer/Transport trong Go `net.Dialer.Control`, hoặc custom `Transport`/socket hook trong Python/Node.js) đồng thời giữ nguyên tên miền gốc cho HTTP `Host` header và TLS **SNI** (cùng xác minh chứng chỉ TLS khớp tên miền gốc).
4. Quan trọng hơn cả: kết hợp lớp tầng ứng dụng này với một **Dedicated Egress Proxy** (như Stripe Smokescreen) và luật tường lửa mạng **Default-Deny Egress** để ngay cả khi tồn tại lỗi trong thư viện bên thứ ba (như Headless Chrome sinh PDF), gói tin vẫn không thể định tuyến tới mạng nội bộ.
:::

### Mẫu Kiểm định Kết nối Chống SSRF Nguyên tử (Go `net.Dialer.Control`)

Ngôn ngữ Go cung cấp móc nối `Control` ngay trước lời gọi hệ thống `connect()` trên địa chỉ IP đã phân giải cuối cùng — đây là mô hình mẫu mực nhất để loại bỏ cả DNS Rebinding lẫn sai lệch bộ phân tích URL:

```go
package safenet

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/netip"
	"syscall"
	"time"
)

var (
	cgnatPrefix = netip.MustParsePrefix("100.64.0.0/10")
	ErrBlockedIP = errors.New("địa chỉ đích thuộc vùng mạng nội bộ hoặc vùng cấm")
)

func isPublicRoutableIP(addr netip.Addr) bool {
	// Chuẩn hóa địa chỉ IPv4-mapped IPv6 (ví dụ ::ffff:169.254.169.254 -> 169.254.169.254)
	addr = addr.Unmap()
	if !addr.IsValid() || !addr.IsGlobalUnicast() {
		return false
	}
	if addr.IsPrivate() || addr.IsLoopback() || addr.IsLinkLocalUnicast() ||
		addr.IsLinkLocalMulticast() || addr.IsMulticast() || addr.IsUnspecified() {
		return false
	}
	if cgnatPrefix.Contains(addr) {
		return false
	}
	return true
}

func NewSSRFSafeHTTPClient() *http.Client {
	dialer := &net.Dialer{
		Timeout:   5 * time.Second,
		KeepAlive: 15 * time.Second,
		// Kiểm tra địa chỉ IP thực tế ngay trước syscall connect() -> Triệt tiêu TOCTOU DNS Rebinding
		Control: func(network, address string, c syscall.RawConn) error {
			host, _, err := net.SplitHostPort(address)
			if err != nil {
				return err
			}
			ip, err := netip.ParseAddr(host)
			if err != nil || !isPublicRoutableIP(ip) {
				return ErrBlockedIP
			}
			return nil
		},
	}

	return &http.Client{
		Timeout: 10 * time.Second,
		Transport: &http.Transport{
			DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
				return dialer.DialContext(ctx, network, addr)
			},
		},
		// Tắt tự động theo dõi chuyển hướng để tránh Redirect Bypass sang IP nội bộ
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}
```

### Bảo vệ Chuyên sâu Dịch vụ Siêu dữ liệu Đám mây (AWS · GCP · Azure & Kubernetes)

Vì mục tiêu leo thang đặc quyền giá trị nhất của SSRF trên hạ tầng đám mây là đánh cắp chứng chỉ IAM tạm thời từ dịch vụ siêu dữ liệu, đội ngũ nền tảng (*Cloud Platform / DevSecOps*) bắt buộc áp dụng các cấu hình cứng hóa sau theo từng nhà cung cấp:

| Nền tảng Đám mây / Điều phối | Bề mặt Metadata Cần Bảo vệ | Biện pháp Cứng hóa Kiến trúc Bắt buộc |
|---|---|---|
| **AWS EC2 (IMDSv2)** | `169.254.169.254/latest/meta-data/` | Bắt buộc kích hoạt **`HttpTokens=required` (IMDSv2 Only)** trên mọi Launch Template và chính sách SCP cấp tổ chức AWS (vô hiệu hóa hoàn toàn IMDSv1 chỉ cần `GET`). Đồng thời đặt **`HttpPutResponseHopLimit=1`** để mọi container chạy sau cầu nối mạng Docker/Kubernetes hoặc Reverse Proxy không thể vượt qua bước lấy token `PUT`. Tắt luôn IMDS (`HttpEndpoint=disabled`) nếu máy chủ không cần dùng. |
| **AWS ECS / Fargate & EKS** | ECS Task Endpoint `169.254.170.2`, EKS Pod Identity `169.254.170.23`, tệp token IRSA `/var/run/secrets/...` | Không bao giờ dùng chung quyền IAM rộng cho nhiều dịch vụ; áp dụng đặc quyền tối thiểu cho từng Task Role / ServiceAccount; ngăn chặn tuyệt đối lỗi đọc tệp cục bộ (`/proc/self/environ` làm lộ `AWS_CONTAINER_CREDENTIALS_RELATIVE_URI` hoặc đường dẫn token IRSA); không gắn quyền IAM của Node EC2 cho Pod bằng cách đặt `HopLimit=1`. |
| **Google Cloud Platform (GCP / GKE)** | `metadata.google.internal` (`169.254.169.254`) | Vô hiệu hóa hoàn toàn các điểm cuối kế thừa (`disable-legacy-endpoints=true`) để ép buộc mọi truy vấn metadata phải đính kèm header tùy chỉnh `Metadata-Flavor: Google`. Trên GKE, bắt buộc sử dụng **GKE Workload Identity Federation** (cô lập từng Kubernetes ServiceAccount vào một IAM Service Account riêng biệt thay vì dùng quyền Node Compute mặc định) và bật *GKE Metadata Server* để chặn truy cập trực tiếp vào metadata máy chủ gốc. |
| **Microsoft Azure (VM / AKS)** | `169.254.169.254/metadata/instance` | Giao thức IMDS Azure bắt buộc header `Metadata: true` (chặn SSRF dạng GET thuần không điều khiển được header); tuy nhiên phải phòng chống lỗi tiêm header (*CRLF / Header Injection*) ở client đi ra. Trên AKS, thay thế hoàn toàn quyền Managed Identity gắn vào VMSS node bằng **Microsoft Entra Workload ID** và áp dụng `NetworkPolicy` chặn egress tới `169.254.169.254/32` đối với các pod xử lý đầu vào URL không tin cậy. |

---

## 4.7. Đánh giá Năm 2026 về Phòng thủ Tiêm mã Phía Máy chủ

:::modern2026 Đánh giá năm 2026: Nguyên lý Tách Code–Data Bất biến, Kiểu Hóa Chặt, Egress Proxy Zero-Trust & IMDSv2 Mặc định | status=valid
Nguyên lý cốt lõi của `WSTG-INPV` / `WSTG-INJT` — **tách bạch tuyệt đối Mã lệnh khỏi Dữ liệu** — là một định lý kiến trúc vĩnh cửu và **hoàn toàn giữ nguyên giá trị trong năm 2026**. Tuy nhiên, cách thực thi nguyên lý này ở quy mô doanh nghiệp đã trưởng thành vượt bậc theo bốn hướng:

1. **An toàn theo Thiết kế (*Secure-by-Design / Safe Coding Wrappers*):** Các tổ chức kỹ thuật hàng đầu chuyển từ việc "đào tạo lập trình viên nhớ tránh SQLi/Command Injection" sang việc **loại bỏ hoàn toàn các API nguy hiểm ngay ở tầng biên dịch và linter**. Bằng cách sử dụng kiểu dữ liệu tin cậy (*Trusted SQL Template Types* như `sql.Template` trong Go/TypeScript/Java, hay quy tắc Semgrep/CodeQL chặn cứng `shell=True`, `$queryRawUnsafe`, `render_template_string` trên nhánh `main`), lỗi tiêm mã bị chặn ngay trước khi mã nguồn được hợp nhất.
2. **Mặc định Bảo vệ Cloud Metadata trên Toàn Hệ sinh thái:** AWS đã chuyển `IMDSv2` thành mặc định trên hàng loạt AMI hiện đại kết hợp AWS Organizations SCP cưỡng bức không cho khởi tạo EC2 chạy IMDSv1; GKE Workload Identity và Azure Entra Workload ID cùng Kubernetes Cilium eBPF NetworkPolicy đã thu hẹp mạnh bề mặt leo thang đặc quyền từ SSRF trên môi trường đám mây bản địa.
3. **Mở rộng Bề mặt Kiểm thử sang Prompt-to-Tool Injection trong Ứng dụng Tích hợp AI:** Một biến thể mới nổi cực kỳ đáng chú ý của năm 2026 là khi các tác nhân AI (*LLM Agents / MCP Tools*) sinh câu lệnh SQL, gọi tham số CLI hoặc truy xuất URL từ dữ liệu văn bản không tin cậy (*Indirect Prompt Injection $\rightarrow$ SQLi / Command Injection / SSRF*). Dù lớp khởi phát nằm ở ngôn ngữ tự nhiên, **tuyến phòng thủ cuối cùng và chắc chắn nhất vẫn chính là các kiểm soát cổ điển của Chương 4**: truy vấn tham số hóa chỉ đọc cho công cụ AI, `shell=False` với allowlist hành động tĩnh, và Egress Proxy chặn mạng nội bộ cho mọi công cụ duyệt web/tải URL của tác nhân AI.
4. **Cô lập Tác vụ Kết xuất bằng MicroVM / WebAssembly:** Các tác vụ có nguy cơ SSRF và tiêm mã cao như chuyển đổi HTML sang PDF, xử lý ảnh/video hoặc thực thi mẫu báo cáo tùy biến do người dùng tải lên đang được tách hẳn khỏi ứng dụng lõi để chạy trong các **sandbox nhẹ (Firecracker MicroVM, gVisor hoặc WASI WebAssembly)** không có giao diện mạng nội bộ và không mang theo bất kỳ bí mật ứng dụng nào.
:::

---

## 4.8. Danh mục Kiểm chứng Phòng thủ Chương 4

- [ ] **Chống SQLi & ORM Injection (`WSTG-INJT-04`):** 100% câu truy vấn sử dụng Native Server-Side Prepared Statements (tắt chế độ giả lập phía client); mọi định danh động (`ORDER BY`, tên cột/bảng) ánh xạ qua bảng danh sách cho phép tĩnh; cấm nối chuỗi trong các hàm truy vấn thô của ORM; áp dụng tài khoản DB đặc quyền tối thiểu.
- [ ] **Chống NoSQL Injection (`WSTG-INJT-04.6`):** Mọi đầu vào đi qua Schema Validation ép chặt kiểu nguyên thủy (`string`/`number`, cấm kiểu `object` lồng toán tử); dùng toán tử `$eq` tường minh; tắt JavaScript phía máy chủ trong MongoDB (`javascriptEnabled: false`); thoát siêu ký tự và đặt `maxTimeMS` cho truy vấn `$regex`.
- [ ] **Chống OS Command & Argument Injection (`WSTG-INJT-11`):** Ưu tiên thư viện gốc thay vì gọi CLI; khi bắt buộc gọi tiến trình ngoài, dùng đường dẫn nhị phân tuyệt đối, mảng đối số với `shell=False`, chèn dấu `--` trước đối số dữ liệu, lọc allowlist chặt và truyền biến môi trường tối giản.
- [ ] **Chống SSTI (`WSTG-INJT-17`):** Tuyệt đối không tạo chuỗi mã nguồn template từ dữ liệu người dùng; chỉ dùng tệp template tĩnh kèm biến ngữ cảnh và bật Auto-Escaping; bắt buộc dùng bộ máy *Logicless Template* (Mustache/Liquid) và cô lập môi trường thực thi nếu cho phép người dùng tự soạn mẫu.
- [ ] **Chống SSRF & Bảo vệ Cloud Metadata (`WSTG-INJT-18`):** Chỉ cho phép giao thức `https://` và domain allowlist nếu khả thi; phân giải DNS một lần kết hợp chặn toàn bộ dải IP nội bộ/link-local/CGNAT/IPv4-mapped IPv6 và ghim IP ở tầng kết nối (chống DNS Rebinding); tắt tự động chuyển hướng; định tuyến qua Egress Proxy cô lập; cưỡng bức AWS `IMDSv2` (`HttpTokens=required`, `HttpPutResponseHopLimit=1`), tắt GCP legacy metadata, và sử dụng Workload Identity tối thiểu quyền trên Kubernetes/Cloud.
