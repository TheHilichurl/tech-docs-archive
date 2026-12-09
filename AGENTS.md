# AGENTS.md — TechDocs Archive Operating Playbook

Tài liệu này là **Nguồn sự thật duy nhất (Single Source of Truth)** điều phối mọi AI Agent (Orchestrator & Sub-Agent) khi biên soạn tài liệu mới, sinh Interactive Labs, cập nhật Từ điển Khái niệm (`glossary.json`), nâng cấp giao diện PWA hoặc deploy **TechDocs Archive** lên GitHub Pages.

> **Triết lý cốt lõi của sản phẩm:** Thư viện tri thức kỹ thuật tĩnh, siêu nhẹ, **Mobile-first (`360px`)**, đọc **Offline (PWA `standalone`)**, không phình nặng (KHÔNG nhồi compiler/WASM runtime nặng nề). Mỗi tài liệu phải đồng thời phục vụ tốt **người mới** (nhập môn trực quan qua `Ch.00` + chạm giải nghĩa tại chỗ) lẫn **người có chuyên môn** (giải phẫu cơ chế tầng thấp + Interactive Labs xác thực bằng số liệu thật + đối chiếu thực tế năm 2026).

---

## 1. Luật Bất Khả Xâm Phạm (Hard Invariants)

Mọi phiên chạy đều phải tuân thủ tuyệt đối các ràng buộc sau:

1. **Tự trị 100% (Zero-Touch):** Không dừng hỏi xác nhận giữa chừng, không tạo các file `.md` báo cáo rác hoặc file nháp lưu vĩnh viễn trong repo.
2. **Bảo toàn tài sản cũ:**
   - **CẤM** sửa đổi nội dung các tài liệu đã hoàn thành trong `content/books/` trừ khi người dùng yêu cầu đích danh.
   - **CẤM** đánh số lại các chương cũ (`01`..`0N`) và **CẤM** làm mất các Interactive Labs hiện có trong `src/labs/manifest.json` (khóa lab neo cứng theo `<bookId>/<chapterId>/<blockId>`). Đó là lý do mọi chương nhập môn bắt buộc mang mã **`00`**.
3. **Bảo vệ ngữ cảnh của Orchestrator (Context Hygiene):**
   - Khi chạy lô từ 2 tài liệu trở lên, Orchestrator **KHÔNG** đọc toàn bộ nội dung chi tiết các chương vào ngữ cảnh chính.
   - Orchestrator chỉ đọc cấu trúc mẫu (`_template`), kiểm tra checkpoint, điều phối **Sub-Agent (Fan-out)** xử lý độc lập từng cuốn, sau đó thực hiện bước Merge → Build → Verify → Deploy ở cuối.
4. **Chống xung đột ghi song song (Checkpoint-First):**
   - Các Sub-Agent **TUYỆT ĐỐI KHÔNG** ghi trực tiếp vào các file dùng chung (`src/labs/manifest.json`, `src/data/glossary.json`, `docs/`) và không chạy `build_site.py` riêng lẻ.
   - Mọi tiến độ phải lưu qua thư mục checkpoint riêng của từng cuốn để hỗ trợ **Resumable Workflow** (ngắt giữa chừng hoặc đổi tài khoản chạy lại vẫn tiếp tục mượt mà từ điểm dừng).
5. **Cách ly khỏi bản build public (`docs/`):** `scripts/build_site.py` và `scripts/verify_site.py` phải bỏ qua `AGENTS.md`, `.agent/`, `src/labs/entries/`, `src/data/glossary-entries/` và mọi file `.tmp-*`.
6. **Quy tắc Tài liệu Sống (Living Spec):** Nếu Agent thay đổi tên script trong `scripts/`, thay đổi schema `meta.json` / `manifest.json` / `glossary.json`, hoặc bổ sung cổng kiểm thử mới, bắt buộc cập nhật lại file `AGENTS.md` này trong cùng một commit.

---

## 2. Bản đồ Kiến trúc Thư mục

```text
TechDocs Archive/
├── AGENTS.md                        # File quy chuẩn tổng (đọc đầu tiên)
├── content/
│   └── books/
│       ├── _template/               # Khuôn mẫu chuẩn (đối chiếu trước khi viết)
│       └── <book-slug>/             # Mỗi tài liệu độc lập (meta.json, sources.json, ch00..ch0N)
├── src/
│   ├── index.html                   # SPA + PWA Shell
│   ├── sw.js                        # Service Worker (có mã __PWA_BUILD_ID__)
│   ├── js/                          # ES Modules (labs-engine.js, glossary.js, search.js, ...)
│   ├── data/
│   │   └── glossary-entries/        # Checkpoint thuật ngữ tách riêng theo nhóm/sách (merge -> content/shared-glossary.json)
│   └── labs/
│       ├── manifest.json            # Bảng ánh xạ tổng hợp toàn bộ Interactive Labs
│       ├── <book>-ch<xx>-<lab>.html # File lab độc lập 100% Vanilla HTML/CSS/SVG/JS
│       └── entries/
│           ├── _books/              # Checkpoint hoàn tất biên soạn sách (<book-slug>.done.json)
│           └── <book-slug>.json     # Checkpoint hoàn tất Labs của từng cuốn
├── content/shared-glossary.json     # Nguồn từ điển khái niệm lõi (build -> docs/data/shared-glossary.json)
├── scripts/                         # Bộ công cụ build, merge, audit tĩnh, Playwright, deploy
└── docs/                            # Thư mục đầu ra tĩnh deploy lên GitHub Pages (KHÔNG sửa tay)
```

---

## 3. Giai đoạn 0: Khảo sát & Lọc Checkpoint 3 Tầng (Orchestrator)

Trước khi sinh bất kỳ Sub-Agent nào, Orchestrator bắt buộc chạy 3 bước:

1. **Đối chiếu mã nguồn sống (Ground Truth):** Đọc nhanh `content/books/_template/`, 1 cuốn mẫu gần nhất trong `content/books/` (kiểm tra chính xác schema `meta.json`, `sources.json`, định dạng Markdown chương, cú pháp block ID, tag chuẩn), và danh sách script đang tồn tại trong `scripts/`. Không đoán tên file hay schema từ trí nhớ.
2. **Đảm bảo cây checkpoint:** Tạo sẵn nếu chưa có:
   - `src/labs/entries/_books/`
   - `src/labs/entries/`
   - `src/data/glossary-entries/`
3. **Kiểm tra trạng thái 3 tầng cho từng `<slug>` mục tiêu:**
   - **Tầng 1 (Nội dung sách):** Đã có `src/labs/entries/_books/<slug>.done.json` VÀ đủ file hợp lệ trong `content/books/<slug>/` → **BỎ QUA Giai đoạn 1**.
   - **Tầng 2 (Interactive Labs):** Đã có `src/labs/entries/<slug>.json` hợp lệ → **BỎ QUA Giai đoạn 2**.
   - **Tầng 3 (Glossary Extraction):** Đã có `src/data/glossary-entries/<slug>.json` hợp lệ → **BỎ QUA Giai đoạn 3**.
   - Dọn sạch mọi file tạm `.tmp-*` còn sót từ phiên bị ngắt ngang trước đó nhưng **giữ nguyên** các checkpoint hợp lệ.

---

## 4. Giai đoạn 1: Quy chuẩn Biên soạn Tài liệu (Đảm bảo Chất lượng & Thân thiện)

Giao cho **1 Sub-Agent độc lập cho mỗi cuốn** để tạo `content/books/<slug>/` bám sát 100% schema của `_template`.

### 4.1. Chuẩn 3 Loại Tài liệu (`docKind`) & Cấu trúc `Ch.00` + `Ch.01..0N`

- **`language` (27 cuốn `lang-*`):** `Ch.00` là *Cẩm nang Cú pháp Thực chiến* (cài toolchain tối thiểu, giải thích từng phần từ biến/kiểu/luồng điều khiển/hàm/struct/lỗi, quản lý gói/build, 1 bài toán 40–60 dòng chạy được ngay, **bảng tra cứu nhanh cú pháp 3 cột `| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |`**, và lộ trình đọc `Ch.01+`); `Ch.01`–`Ch.06` đi sâu mô hình kiểu, quản lý bộ nhớ, runtime/compiler, ABI/FFI, đồng thời và phản biện 2026.
- **`adapted-book` (13 cuốn chuyển thể/gốc: `ostep`, `xv6-os`, `re4b`, `game-hacking-2016`, `phrack-49-stack-smashing`, `ctf-wiki-re-pwn`, `agner-optimizing-assembly`, `owasp-wstg`, `d2l`, `mml-book`, `llm-foundations-and-optimization`, `google-sre`, `twelve-factor-app`):** Giữ nguyên mạch chương và nội dung gốc (`CẤM` sửa `chapters/*.md` hoặc đổi `chapter.id`); dẫn đường kiến thức tiền đề qua trường `prerequisites` trong `meta.json`.
- **`domain-guide` (mọi sách chuyên đề tự biên soạn từ đợt 12 cuốn tới trở đi):** Bắt buộc có `Ch.00` mở đầu trực quan (hành trình End-to-End, bản đồ kiến thức + bảng cú pháp/lệnh viết nhanh 3 cột nếu là chuyên đề thao tác/ngôn ngữ, 3–5 lệnh tự kiểm chứng, đủ `:::tip` và `:::note`) + `Ch.01`–`Ch.06+` phân tầng 3 lớp (tối thiểu 7 chương `00`–`06`), mỗi chương **`>= 2,500` từ** và **`>= 4` khối code/lệnh/sơ đồ**.

| Loại tài liệu (`docKind`) | Yêu cầu bắt buộc cho `Ch.00` | Yêu cầu cho các chương `Ch.01` – `Ch.0N` |
| :--- | :--- | :--- |
| **`language` (`lang-*`)** | **Cẩm nang Cú pháp Thực chiến từ số 0:** Cài toolchain tối thiểu (1–2 lệnh); giảng giải trực tiếp cách tạo biến, hằng, kiểu dữ liệu, luồng điều khiển, hàm, struct/class, xử lý lỗi; quản lý gói/build; **1 bài toán thực tế hoàn chỉnh (40–60 dòng)** chạy được ngay; và **Bảng Tra cứu Nhanh Cú pháp 3 cột (`Tác vụ \| Cú pháp viết nhanh \| Giải nghĩa`)** đặt ở cuối chương để viết nhanh ngay khi tra cứu (kèm lộ trình đọc `Ch.01+`). *(Với bộ gộp nhiều ngôn ngữ, hiển thị song song cú pháp từng ngôn ngữ trong cột `Cú pháp viết nhanh`).* | Đi sâu vào mô hình kiểu, quản lý bộ nhớ, ABI/FFI, đồng thời/bất đồng bộ, runtime/VM/JIT, tối ưu hóa thực chiến và hệ sinh thái 2026. |
| **`adapted-book` (13 cuốn nền tảng)** | Bảo toàn nguyên trạng mạch chương gốc (không tự ý chèn hay đánh số lại chương). Gắn đầy đủ `level` và `prerequisites` trong `meta.json` để điều hướng người đọc học phần đệm trước khi vào sách. | Giữ nguyên cấu trúc và `chapter.id` đã nghiệm thu; cập nhật tri thức mới qua các khối đối chiếu 2026 và `updates.json`. |
| **`domain-guide` (Chuyên đề tự biên soạn mới)** | **Khung Nhập môn Trực quan End-to-End:** Trình bày bức tranh đầu–cuối theo mạch *Tại sao tồn tại → Vận hành ra sao → Mental Model*, bản đồ kiến thức, **3–5 lệnh tự kiểm chứng** thực hành được ngay, và bắt buộc có cả **`:::tip`** lẫn **`:::note`**. Tối thiểu `2,500` từ và `4` khối code/sơ đồ. | Tối thiểu 6 chương chuyên sâu (`01`–`06+`, tổng `>= 7` chương từ `00`), phân tầng 3 lớp rõ ràng, mỗi chương **`>= 2,500` từ** và **`>= 4` khối code/lệnh/sơ đồ**. |

#### Quy chuẩn Bảng Tra cứu Nhanh Cú pháp trong `Ch.00` (bắt buộc cho `language`)
Mỗi tài liệu `language` (`lang-*`) bắt buộc có **1 bảng tra cứu nhanh cú pháp** trong `Ch.00` (ưu tiên mục `## 7.` ở cuối chương để mở nhanh từ Mục lục) giúp người học tra tức thì để tự viết code theo ngôn ngữ đó:
- **Cấu trúc 3 cột cố định:** `| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |`
  - **Cột 1 (`Tác vụ`):** Tên hành động lập trình ngắn gọn, rõ ràng (vd: *Tạo biến / hằng số*, *Định nghĩa hàm*, *Nhập thư viện*...).
  - **Cột 2 (`Cú pháp viết nhanh`):** Hiển thị trực tiếp mẫu cú pháp ngắn gọn, đúng chuẩn biên dịch/chạy hiện hành (đặt trong backtick `` `...` ``; với tài liệu gộp nhiều ngôn ngữ, ghi rõ nhãn ngắn gọn từng ngôn ngữ như `C:` / `C++:`, `Java:` / `Kt:` / `Sc:`; nhớ escape ký tự `\|` nếu nằm trong nội dung ô).
  - **Cột 3 (`Giải nghĩa`):** Giải thích ngắn gọn ý nghĩa, quy tắc mặc định hoặc bẫy cần nhớ ngay bên cạnh mẫu cú pháp.
- **14 nhóm cú pháp cốt lõi bắt buộc phủ đủ (tối thiểu `16–22` dòng; điều chỉnh sát đặc thù với ngôn ngữ khai báo/phần cứng như SQL, Prolog, Verilog, Wasm, GPU):**
  1. Khởi tạo dự án & chạy / biên dịch (`CLI`).
  2. Chú thích mã nguồn (*Comment* 1 dòng & nhiều dòng).
  3. Nhập thư viện / mô-đun (`import` / `use` / `#include` / `require`).
  4. Tạo biến (bất biến vs khả biến / suy luận kiểu).
  5. Khai báo hằng số (`const` / `final` / `constexpr`).
  6. Kiểu dữ liệu cơ bản & ép kiểu tường minh.
  7. Nhập / Xuất (`I/O`) & định dạng chuỗi.
  8. Rẽ nhánh điều kiện (`if`/`else`, `switch`/`match`/`when`).
  9. Vòng lặp (`for`, `while`, duyệt bộ sưu tập / đệ quy).
  10. Định nghĩa hàm / thủ tục, tham số & giá trị trả về.
  11. Hàm ẩn danh (`Lambda` / `Closure`).
  12. Kiểu dữ liệu tự định nghĩa (`struct` / `class` / `record` / `enum` / `interface` / `table`).
  13. Cấu trúc dữ liệu cốt lõi (Danh sách/Mảng động & Map/Từ điển).
  14. Xử lý lỗi (`try`/`catch`, `Result`/`Option`/`?`, `if err != nil`, giao dịch `ROLLBACK`...).

### 4.2. Luật Phân tầng 3 Lớp (Progressive Disclosure) trong từng Mục lớn
Để cùng một trang tài liệu mà người mới không bị "ngợp" còn người đi làm không thấy "nông", mỗi mục trọng tâm trong `Ch.01+` phải đi theo đúng thứ tự:

1. **Lớp 1 — Bài toán & Cách dùng ngay (Trực giác trước thuật ngữ):** Giải quyết vấn đề gì ngoài thực tế? Ví dụ/thao tác tối thiểu để nhìn thấy kết quả ngay trước khi tung khái niệm tầng thấp.
2. **Lớp 2 — Giải phẫu cơ chế (Deep-Dive Dissection):** Bóc tách chính xác byte layout, con trỏ, thanh ghi, luồng gói tin, trạng thái máy ảo hoặc biến đổi cấu trúc dữ liệu. Ghi chú con số, địa chỉ, công thức cụ thể (đây là điểm neo lý tưởng để Giai đoạn 2 gắn Interactive Lab).
3. **Lớp 3 — Đánh giá 2026 & Trade-offs:** Đối chiếu chuẩn công nghệ thực tế năm 2026, bẫy hiệu năng/bảo mật hay gặp ngoài production, và khi nào nên chọn giải pháp thay thế.

### 4.3. Tiêu chuẩn Hành văn & Chống viết trùng
- **Ngôn ngữ:** Tiếng Việt kỹ thuật chuẩn xác, súc tích, không dịch máy gượng ép; giữ nguyên thuật ngữ tiếng Anh chuyên ngành chuẩn (`Heap`, `Stack Frame`, `Borrow Checker`, `Zero-Copy`, `Write-Ahead Log`...).
- **Cụ thể thay vì mô tả sáo rỗng:** Dùng bảng dữ liệu, sơ đồ ASCII/luồng bước, mã nguồn chạy được và số liệu thực thay cho các đoạn khen ngợi chung chung.
- **Chống lặp nội dung xuyên kho:** Kiểm tra danh mục sách đang có trong `content/books/`. Nếu chủ đề đã được mổ xẻ sâu ở cuốn khác (vd: Slotted Page/MVCC của PostgreSQL ở `lang-sql`, vi kiến trúc x86-64 ở `agner-optimizing-assembly`), chỉ tóm tắt nguyên lý tổng quát và **tham chiếu chéo** thay vì viết lặp lại.
- **Nghiệm thu & Checkpoint Giai đoạn 1:** Kiểm tra cú pháp JSON/Markdown của riêng `content/books/<slug>/` bằng terminal → Ghi `src/labs/entries/_books/<slug>.done.json` (`{"status":"done","slug":"<slug>","chapters":<N>}`) → Trả về Orchestrator đúng 1 dòng: `BOOK_DONE: <slug> (<N> chapters)`.

### 4.4. Hệ thống `level` & `prerequisites` (Knowledge Graph) trong `meta.json`
Để dẫn đường học tập rõ ràng mà vẫn giữ tương thích ngược 100% với bộ lọc `type` (`book`, `paper`, `article`, `language`, `domain-guide`) trên UI, mọi `meta.json` phải khai báo:
- **`docKind`**: `"language"` | `"adapted-book"` | `"domain-guide"`.
- **`level`**: `"beginner"` | `"intermediate"` | `"advanced"`.
- **`prerequisites`**: mảng rỗng `[]` (không yêu cầu tiền đề) hoặc danh sách các object chuẩn:
  ```json
  {
    "priority": "required | recommended",
    "book": "<slug_tồn_tại_hoặc_null>",
    "pendingBook": "<slug_dự_kiến_khi_book_là_null>",
    "chapters": ["00"],
    "label": "Tên ngắn kỹ năng / chủ đề cần nắm",
    "reason": "1 câu giải thích rõ thiếu phần này sẽ tắc ở đâu trong sách."
  }
  ```
- **Quy tắc nhất quán:** Khi `book != null` thì `book` và toàn bộ phần tử trong `chapters` phải tồn tại thật trong `content/books/`, đồ thị phụ thuộc toàn kho phải là **DAG không chu trình**; khi `book == null` bắt buộc có `pendingBook` không rỗng để UI render thẻ tĩnh *"Sắp bổ sung"* không gây link chết.

---

## 5. Giai đoạn 2: Quy trình Sinh Interactive Labs Xác thực Số liệu

Giao cho **1 Sub-Agent độc lập cho mỗi cuốn** đã hoàn tất Giai đoạn 1.

### 5.1. Bộ lọc Tinh hoa theo Rubric (Thang điểm 0–10)
Không tạo lab tràn lan cho đủ số lượng. Quét các block trong `Ch.01..0N` (bỏ qua `Ch.00` thuần cú pháp cơ bản) và chấm điểm:
- **`+4`:** Cơ chế có biến đổi trạng thái rõ ràng qua nhiều bước (xoay cây, pipeline CPU, bắt tay TCP, bầu Leader Raft, GC đánh dấu/nén, dịch chuyển con trỏ/stack).
- **`+3`:** Cấu trúc bộ nhớ, bitfield, đồ thị hoặc bảng ánh xạ khó hình dung bằng chữ chay.
- **`+3`:** Điểm nút người học rất dễ hiểu sai bản chất nếu chỉ đọc văn bản.
- **`-5` (Loại thẳng):** Lý thuyết thuần, lịch sử, nguyên lý quản lý chung, bảng liệt kê lệnh/tùy chọn CLI.
- **Ngưỡng chốt:** Chỉ chọn block đạt **`>= 9/10`**. Mục tiêu **3 lab xuất sắc nhất mỗi cuốn** (tối đa 2 lab/chương). Nếu tài liệu thuần nguyên lý không có block đạt chuẩn, ghi checkpoint `{"status":"done","skipped":true,"labs":{}}` (`SKIP: 0 labs`).

### 5.2. Xác thực Terminal & Khóa Dữ liệu (Cấm Tự Nhẩm)
1. Viết và chạy script Python hoặc Node trên terminal để **tính toán 100% số liệu thật** (địa chỉ hex, offset struct, bit Tag/Index/Offset, trọng số đồ thị, chuỗi Seq/Ack, trạng thái log, giá trị hash/modulo từng bước) rồi xuất ra `.tmp-verified-<labSlug>.json`.
2. Khóa kịch bản gồm **4–5 bước tuần tự** (mỗi bước đi kèm đúng **2 câu giải thích tiếng Việt sắc gọn**) và **1 nút gạt/tham số tương tác** (so sánh 2 chế độ hoặc 2 kịch bản, toàn bộ dữ liệu đã tính sẵn trong JSON).

### 5.3. Quy chuẩn Kỹ thuật File Lab (`src/labs/<bookSlug>-ch<xx>-<labSlug>.html`)
- **100% Vanilla HTML/CSS/SVG/JS trong 1 file duy nhất.**
- **Cấm tuyệt đối URL ngoài:** Không xuất hiện `http://` hoặc `https://` (không CDN, không Google Fonts, không ảnh ngoài) để chạy tức thì 100% Offline.
- **Chữ ký dữ liệu khóa cứng:** Nhúng nguyên khối JSON đã xác thực ngay đầu `<script>`:
  ```javascript
  const LAB_DATA = /* @LAB_DATA_START */ { /* y hệt .tmp-verified-<labSlug>.json */ } /* @LAB_DATA_END */;
  ```
  Mọi con số, địa chỉ, bảng và nhãn SVG bắt buộc đọc động từ `LAB_DATA`.
- **Mobile-first (`360px`):**
  - Mọi `<svg>` phải có `viewBox` co giãn responsive; không đặt `width` cố định `> 360px` mà thiếu `max-width: 100%`.
  - Bố cục thoáng, chữ dễ đọc, **tuyệt đối không để các thẻ `<text>` chồng đè nhau** ở màn hình `360px`.
  - Thanh điều khiển (`← Trước | Bước X/N | Tiếp → | Đặt lại`) có nút bấm cao tối thiểu `40px`, khoảng chạm thoải mái cho ngón tay.
- **Đồng bộ 6 Theme (`TECHDOCS_THEME`):**
  - Dùng biến CSS (`--bg`, `--surface`, `--text`, `--muted`, `--accent`, `--border`, `--code-bg`, mặc định tông **Sepia ấm**).
  - Lắng nghe `window.addEventListener('message', ...)` nhận thông điệp `TECHDOCS_THEME` từ trang cha để đổi bảng màu tức thì.

### 5.4. Kiểm toán Tự động (Zero-Read Audit) & Fail-Safe
- Chạy lệnh Node kiểm tra từng file HTML vừa sinh:
  1. Trích `<script>` chạy `node --check` (0 lỗi cú pháp).
  2. Kiểm tra không chứa `http://` hay `https://`, có `TECHDOCS_THEME`, mọi `<svg` đều có `viewBox`.
  3. Trích JSON giữa `/* @LAB_DATA_START */` và `/* @LAB_DATA_END */`, xác nhận `assert.deepStrictEqual` khớp 100% với `.tmp-verified-<labSlug>.json`.
- **Fail-Safe:** Nếu trượt bất kỳ điều kiện nào → sửa đúng lỗi và kiểm toán lại tối đa 1 lần; nếu vẫn trượt → xóa file HTML đó và bỏ qua block.
- Xóa sạch `.tmp-verified-*.json`, ghi checkpoint vào `src/labs/entries/<slug>.json` theo đúng schema `manifest.json`, trả về Orchestrator đúng 1 dòng: `LABS_DONE: <slug> (<X> labs)`.

---

## 6. Giai đoạn 3: Trích xuất Thuật ngữ vào Từ điển Khái niệm (Glossary)

Áp dụng cho mọi tài liệu mới sau khi hệ thống `src/data/glossary.json` đã được kích hoạt (bỏ qua nếu dự án chưa bật module Glossary):

1. Sub-Agent đọc danh sách `id` và `term` hiện có trong `content/shared-glossary.json`.
2. Lọc ra **8–12 khái niệm nền tảng mới tinh** xuất hiện trong cuốn `<slug>` (những khái niệm mà người mới đọc vào có thể khựng lại), xuất ra file checkpoint `src/data/glossary-entries/<slug>.json`.
3. **Schema chuẩn cho mỗi mục:**
   ```json
   {
     "id": "lsm-tree",
     "term": "LSM-Tree",
     "aliases": ["Log-Structured Merge-Tree"],
     "caseSensitive": true,
     "category": "Cơ sở dữ liệu & Hệ thống",
     "summary": "2–3 câu giải thích tiếng Việt đời thường, dễ hiểu với người chưa có nền tảng, đi thẳng vào bản chất.",
     "analogy": "1 dòng so sánh trực quan ngắn gọn giúp tạo hình ảnh trong đầu ngay lập tức.",
     "seeAlso": { "label": "Tên sách / chương liên quan", "book": "<bookId_có_thật>", "chapter": "<chapterId_có_thật>" }
   }
   ```
4. **Quy tắc chống khớp nhầm bắt buộc:**
   - **CHỈ đặt `"caseSensitive": true`** cho các từ viết tắt **IN HOA hoàn toàn** khớp `/^[A-Z][A-Z0-9]{1,5}$/` (như `OS`, `VM`, `GC`, `ABI`, `API`, `CPU`, `GPU`, `RAM`, `DMA`, `JIT`, `AST`, `SSA`, `TLB`, `WAL`, `BGP`, `TLS`, `AES`, `RSA`, `DAG`, `ELF`, `GOT`, `PLT`, `SIMD`, `MMU`, `IPC`, `RPC`, `CLI`, `FFI`, `ARC`, `COW`, `LRU`, `JWT`, `IRQ`, `PTE`). Toàn bộ thuật ngữ chữ thường/Title Case (như `Heap`, `Stack`, `Page`, `Lock`, `Pipe`, `Fork`, `Cache`, `Hook`, `Trap`) dùng `"caseSensitive": false`.
   - **Cấm** thêm các từ phổ thông gây tô nhầm cả đoạn văn (`data`, `code`, `file`, `type`, `class`, `list`, `node`, `key`, `value`, `state`, `loop`).
   - 100% trường `seeAlso` phải trỏ tới `book` và `chapter` có thật trong `content/books/`.
5. **Quy chuẩn Engine hiển thị (`src/js/glossary.js`, `src/js/state.js` & `src/js/search.js`):**
   - Dùng `TreeWalker` với tối đa 2 Regex gộp (`caseSensitive` / `caseInsensitive`), đánh dấu **mọi lần xuất hiện hợp lệ** trong `<p>`, `<li>`, `<td>`, `<th>`, `<blockquote>`, `<dd>` (không giới hạn 1 lần/mục H2); với `<code>` **nội dòng** không nằm trong `<pre>`, chỉ gắn `.glossary-term.glossary-code-term` khi `textContent.trim()` **khớp chính xác 100%** một khóa trong từ điển; **CẤM** tuyệt đối bên trong `<pre>`, `<a>`, `<button>`, `<svg>`, `<math>`, `.katex`, `<h1>`–`<h6>` và vùng nút mở Lab.
   - Ưu tiên khớp cụm dài trước (`lock-free`, `copy-on-write`, `off-by-null`), dùng biên từ Unicode `(?<![\p{L}\p{N}_])...(?![\p{L}\p{N}_])` để các từ ghép có gạch nối (`on-heap`, `off-heap`) vẫn gạch chân được thuật ngữ gốc.
   - Hỗ trợ nút **"✓ Đánh dấu đã biết"** (kèm nút **"Hoàn tác"** trên toast thông báo) lưu trong `localStorage` (`techdocs_known_terms`), đồng bộ tức thì với Tab `Từ điển` trong hộp tra cứu `🔍` (giữ nguyên Tab `Tài liệu` gốc).

---

## 7. Giai đoạn 4: Quy chuẩn Thiết kế, Merge, Kiểm định & Deploy Live (Orchestrator)

Khi toàn bộ Sub-Agent hoàn tất, Orchestrator chạy tuần tự 5 bước cổng chất lượng (Quality Gates):

### Bước 1: Merge Dữ liệu Chung (Bảo toàn Dữ liệu Cũ)
- Gộp toàn bộ `src/labs/entries/*.json` (loại trừ `_books/`) vào `src/labs/manifest.json` bằng script merge chuẩn (`merge_labs_manifest.mjs`), xác nhận tổng số labs `>=` số cũ (không bị mất lab cũ).
- Nếu có `src/data/glossary-entries/*.json`, gộp vào `content/shared-glossary.json`: bảo toàn 100% `id` và backlinks cũ, bổ sung `analogy`, `caseSensitive` và `seeAlso` hợp lệ.

### Bước 2: Build Tĩnh & Làm mới Cache PWA
- Chạy `scripts/build_site.py` biên dịch toàn bộ tài liệu sang `docs/`, đồng bộ `docs/labs/` và `docs/data/`.
- Đảm bảo `docs/sw.js` tự động tăng mã phiên bản `__PWA_BUILD_ID__`, đưa `data/shared-glossary.json` vào cache app shell, và chỉ xóa các cache cũ mang tiền tố `techdocs-` (`key.startsWith('techdocs-') && !ACTIVE_CACHES.includes(key)`) để không ảnh hưởng app khác dùng chung origin.
- **Quy chuẩn UI/UX chung nếu có sửa giao diện:** Giữ phong cách tối giản, thoáng mắt, đồng bộ đủ 6 theme (mặc định Sepia ấm), Desktop dùng Modal (`880px`), Mobile (`<= 640px`) dùng Bottom Sheet (`82dvh` cho Labs, `<= 46dvh` cho Glossary Card) hỗ trợ `safe-area-inset-bottom`.

### Bước 3: Kiểm định Tĩnh (Static Quality Gate)
- Chạy `scripts/verify_site.py`: bắt buộc pass 100% toàn bộ tài liệu trong `content/books/`, kiểm tra 0 link nội bộ gãy, 0 lỗi schema và 100% file trong `docs/labs/` vượt qua bài audit tĩnh (`BAD: 0`), đồng thời vượt qua đủ **3 cổng Knowledge Graph & `domain-guide`**:
  1. **Cổng `domain-guide`:** Bắt buộc `chapters[0].id == "00"`, tối thiểu `7` chương (`00`–`06`), mỗi chương `>= 2,500` từ và `>= 4` khối `code-wrapper`, riêng `ch00` có đủ `callout-tip` và `callout-note`.
  2. **Cổng xác thực `prerequisites`:** Mọi mục `book != null` phải trỏ tới `slug` và các `chapters` có thật trong `content/books/` (không tự phụ thuộc chính mình); mọi mục `book == null` bắt buộc có `pendingBook` không rỗng.
  3. **DFS DAG Cycle Check:** Kiểm tra đồ thị phụ thuộc (`book != null`) trên toàn kho sách không chứa chu trình (`A -> ... -> A`).

### Bước 4: Kiểm thử Trình duyệt Thật bằng Playwright
Chạy Playwright trực tiếp trên bản build `docs/` ở cả 2 viewport **`360x800` (Mobile)** và **`1280x800` (Desktop)**:
1. `verify_all_labs_playwright.py`: Xác nhận 100% labs cũ + mới đạt `pageerrors=0, overflow=0`, render SVG, bấm nút bước, toggle và đồng bộ `TECHDOCS_THEME` hoạt động đúng.
2. **Kiểm tra chống đè chữ SVG (`getBBox`):** Với tất cả file lab mới tạo, đo bounding box các thẻ `<text>` đang hiển thị trong `<svg>` ở viewport `360x800`. Nếu phát hiện 2 nhãn `<text>` giao nhau vượt ngưỡng → tự sửa tọa độ / `font-size` trên file lab đó, rebuild và kiểm tra lại.
3. `verify_mobile_ux_playwright.py`: Xác nhận SPA mở mượt, chuyển chương `Ch.00 → Ch.01` chuẩn, bộ lọc tag hoạt động, Bottom Sheet kéo mở ổn định, không lỗi console (và kiểm tra Popover + "Đánh dấu đã biết" nếu Glossary đang hoạt động).

### Bước 5: Dọn dẹp, Push GitHub Pages & Xác thực Live
1. Xác nhận `git status` sạch, không có `.tmp-*` hay file báo cáo rác (giữ lại `AGENTS.md` và các thư mục checkpoint `entries/`).
2. Chạy `scripts/checkpoint_deploy.py` (hoặc commit & push sạch lên `origin/main`).
3. Kiểm tra trạng thái GitHub Pages build thành công (`HTTP 200` trên `labs/manifest.json`, `data/glossary.json` nếu có, và 1 file lab mới).
4. **Báo cáo kết thúc ngắn gọn:** Trả về 1 bảng duy nhất gồm: `Slug | Số chương (gồm Ch.00) | Tổng từ | Labs mới | Glossary mới | Trạng thái Verify & Live`, kèm tổng thống kê toàn thư viện.

---

## 8. Mẫu Lệnh Kích hoạt Nhanh cho Người dùng

Sau khi đặt file này vào gốc repo, mỗi lần muốn mở rộng thư viện bạn chỉ cần gửi 1 đoạn lệnh ngắn (khuyên dùng cấu hình Orchestrator `Neon High` + Executor `Hydrogen Extra High`):

- **Thêm 1 hoặc nhiều tài liệu mới (Full Pipeline):**
  > Đọc `AGENTS.md` và chạy trọn gói quy trình bổ sung các tài liệu sau: `<slug-1>`, `<slug-2>`, ... (đủ `Ch.00`, cấu trúc 3 lớp, Interactive Labs xác thực terminal, trích xuất Glossary nếu đã có, kiểm định Playwright + `getBBox` và deploy live).
- **Chạy tiếp khi bị ngắt quota giữa chừng:**
  > Đọc `AGENTS.md`, kiểm tra checkpoint 3 tầng hiện có và chạy tiếp phần còn lại cho lô `<danh sách slug>` cho tới khi deploy live hoàn tất.