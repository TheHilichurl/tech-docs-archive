# Chương 1: Kho Đối tượng Bất biến `.git/objects`, Đồ thị Merkle DAG & Packfile

Nếu hỏi phần lớn lập trình viên: *"Thư mục ẩn `.git/` trong dự án của bạn thực chất là một phần mềm thuộc loại nào?"*, câu trả lời thường là *"một công cụ quản lý phiên bản theo dõi từng dòng thay đổi"*. Câu trả lời đó chỉ mô tả phần giao diện bên ngoài (*Porcelain commands* như `git commit`, `git diff`, `git log`). Ở tầng lõi bên dưới (*Plumbing*), **Git thực chất là một Hệ thống Tệp Định địa chỉ Theo Nội dung (Content-Addressable Filesystem)** ghép với một bộ máy nén lịch sử thông minh.

Mục tiêu của chương này là bóc tách 100% lớp vỏ Porcelain đó để bạn nhìn thấy từng byte nằm trong `.git/objects/`: từ hàm băm SHA-1/SHA-256 của một `blob`, bố cục nhị phân 20-byte thô của `tree`, cấu trúc đồ thị có hướng không chu trình (**Merkle DAG**) của `commit`/`tag`, cho tới cơ chế đóng gói nén sai khác (**Packfile** `.pack` / `.idx` / `.bitmap`) giúp Git lưu trữ hàng trăm nghìn phiên bản mà không làm nổ tung ổ cứng.

---

## 1.1. Content-Addressable Storage (CAS) & Giải phẫu Đối tượng `blob`

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy tưởng tượng bạn cần xây dựng một kho lưu trữ chứa 10.000 phiên bản của một dự án gồm 1.000 tệp, trong đó mỗi lần sửa chỉ động vào 1 hoặc 2 tệp. Nếu đặt tên lưu trữ theo *vị trí đường dẫn* (như `v1/src/main.c`, `v2/src/main.c`...), bạn đối mặt với hai vấn đề chết người:
1. **Trùng lặp khổng lồ:** 998 tệp không đổi bị sao chép lặp đi lặp lại qua 10.000 thư mục.
2. **Không có bằng chứng toàn vẹn:** Nếu một sector ổ đĩa bị lỗi bit (*bit rot*) hoặc kẻ xấu lén sửa nội dung `v1/src/main.c`, tên tệp không hề thay đổi để báo động.

Giải pháp của **Content-Addressable Storage (CAS)** lật ngược hoàn toàn cách đánh địa chỉ: **không lưu dữ liệu theo tên gọi do con người đặt, mà dùng chính hàm băm mật mã của dữ liệu làm khóa tra cứu duy nhất (Object ID — OID)**. Trong mô hình này:
- Hai tệp giống hệt nhau từng bit (dù nằm ở hai thư mục khác nhau hay hai thời điểm cách nhau năm năm) **luôn sinh ra cùng một OID**, nên chỉ tốn đúng một chỗ lưu trữ duy nhất (**tự động khử trùng lặp — deduplication**).
- Chỉ cần đổi một dấu cách hay một bit trong tệp, OID thay đổi hoàn toàn theo hiệu ứng tuyết lở (*avalanche effect*) của hàm băm mật mã.

Trong Git, đối tượng đơn giản nhất chứa thuần nội dung byte của một tệp gọi là **`blob`** (*binary large object*). Đáng chú ý: **một `blob` không hề lưu tên tệp, không lưu thời gian sửa đổi và không lưu quyền truy cập** — nó chỉ là một chuỗi byte vô danh thuần túy.

### Lớp 2 — Giải phẫu Định dạng Byte của Loose Object (`blob`)

Khi Git tạo một đối tượng rời (*loose object*) trong `.git/objects/`, nó không băm trực tiếp nội dung gốc của tệp. Thay vào đó, Git ghép thêm một đoạn **header** chuẩn hóa ngay phía trước nội dung gốc:

```text
  Cấu trúc Byte Chưa Nén (Uncompressed Git Object):
  ┌────────────┬──────┬───────────────┬──────┬──────────────────────────────┐
  │ <type>     │ 0x20 │ <size ASCII>  │ 0x00 │ <content bytes>              │
  │ "blob"     │ ' '  │ "25"          │ '\0' │ "print('hello container')\n" │
  └────────────┴──────┴───────────────┴──────┴──────────────────────────────┘
    4 bytes      1B      2 bytes       1B      25 bytes   => Tổng: 33 bytes
```

Quy trình biến nội dung tệp thành tệp trên đĩa diễn ra qua 4 bước tất định:
1. **Tạo chuỗi tiền tố:** Nối tên loại đối tượng (`blob`, `tree`, `commit`, hoặc `tag`), một ký tự khoảng trắng `0x20`, kích thước phần nội dung viết dưới dạng chuỗi thập phân ASCII, và **đúng một byte NUL `0x00`** làm dấu phân cách.
2. **Tính định danh OID:** Đưa toàn bộ chuỗi `header + content` qua hàm băm **SHA-1** (tạo chuỗi 20 byte = 40 ký tự hex) hoặc **SHA-256** (32 byte = 64 ký tự hex ở chế độ mới).
3. **Nén zlib (Deflate):** Đưa toàn bộ `header + content` qua bộ nén chuẩn **zlib (RFC 1950)** — hai byte đầu thường là `0x78 0x9c` (mức nén mặc định) hoặc `0x78 0x01` (nén nhanh).
4. **Cất vào kho phân mảnh 256 nhánh:** Tách **2 ký tự hex đầu** làm tên thư mục con (tạo tối đa $16^2 = 256$ thư mục `00`..`ff` nhằm tránh dồn hàng trăm nghìn tệp vào một thư mục duy nhất gây chậm hệ thống tệp), và **38 ký tự còn lại** (hoặc 62 ký tự với SHA-256) làm tên tệp với quyền chỉ-đọc `0444`.

Hãy kiểm chứng bằng một script Python ngắn tính toán chính xác từng byte cho hai chuỗi mẫu `"hello git\n"` (10 byte) và `"print('hello container')\n"` (25 byte), sau đó đối chiếu với đầu ra thực tế của `git hash-object`:

```python
import hashlib
import zlib

def build_git_blob(payload: bytes) -> tuple[str, str, bytes]:
    header = f"blob {len(payload)}\0".encode("ascii")
    store = header + payload
    oid_sha1 = hashlib.sha1(store).hexdigest()
    oid_sha256 = hashlib.sha256(store).hexdigest()
    compressed = zlib.compress(store)
    return oid_sha1, oid_sha256, compressed

for sample in [b"hello git\n", b"print('hello container')\n"]:
    s1, s256, zbytes = build_git_blob(sample)
    print(f"Payload ({len(sample):2d}B): {sample!r}")
    print(f"  SHA-1  : {s1}")
    print(f"  SHA-256: {s256}")
    print(f"  zlib   : len={len(zbytes)}B, head=0x{zbytes[:4].hex()}")
```

Chạy đoạn mã trên cho ra các giá trị xác thực tuyệt đối:
- Với `"hello git\n"` (10 byte): `store` dài 18 byte (`b"blob 10\x00hello git\n"`), **SHA-1 = `8d0e41234f24b6da002d962a26c2495ea16a425f`**, **SHA-256 = `0cee7efe07c21236b086b48ae6219ee4f894e991da7faaf821aa1601faade115`**, tệp zlib chỉ dài **26 byte** (bắt đầu bằng `789c4bcac94f`).
- Với `"print('hello container')\n"` (25 byte): `store` dài 33 byte, **SHA-1 = `22418d9d074b007cc40c2922a2ea0171d5ebd7c3`**, **SHA-256 = `d469f40fdcd39e112a44e2fa22e34580847eba856f1f75f815a53f38725643df`**, tệp zlib dài **41 byte**.

Tại sao Git nhất quyết phải đưa chuỗi `"<type> <size>\0"` vào bên trong phép băm chứ không chỉ băm nội dung tệp? Có hai lý do kỹ thuật sâu sắc: thứ nhất, tránh nhầm lẫn loại (*type confusion*): một tệp văn bản thuần có nội dung viết y hệt một commit không bao giờ sinh trùng OID với một đối tượng `commit` thật; thứ hai, phòng thủ cổ điển trước các tấn công nối độ dài (*length extension*) hoặc cắt cụt dữ liệu khi đọc luồng nén từ ổ đĩa hoặc mạng.

### Lớp 3 — Đánh giá 2026 & Trade-offs: SHA-1 vs SHA-256

Khi Linus Torvalds thiết kế Git vào năm 2005, SHA-1 (160-bit) là tiêu chuẩn công nghiệp nhanh và an toàn. Tuy nhiên, bước ngoặt xảy ra năm 2017 khi nhóm nghiên cứu Google & CWI Amsterdam công bố cuộc tấn công **SHAttered** tạo thành công hai tệp PDF khác nhau có cùng mã băm SHA-1, và đến năm 2020 chi phí tấn công *chosen-prefix collision* trên SHA-1 giảm xuống dưới 50.000 USD.

Từ Git 2.29 trở đi và trưởng thành hoàn toàn trên dòng **Git 2.45–2.51+ năm 2026**, Git hỗ trợ chính thức kho dùng **SHA-256** qua cờ `git init --object-format=sha256` (bạn cũng có thể nâng cấp chế độ băm phòng thủ trên kho SHA-1 hiện có bằng thuật toán chống đụng độ **SHA-1DC** vốn được Git bật mặc định từ lâu để phát hiện chữ ký của tấn công SHAttered!). Điểm đánh đổi thực tế năm 2026:
- **Kho SHA-256 thuần:** An toàn mật mã lâu dài, mỗi entry trong `tree` hay `.idx` tăng từ 20 byte lên 32 byte (tăng ~60% kích thước siêu dữ liệu tham chiếu), hỗ trợ chuyển đổi tương tác giới hạn giữa local SHA-256 và remote SHA-1 qua bảng ánh xạ thử nghiệm (`compatObjectFormat`), nhưng hệ sinh thái Forge lớn (GitHub, GitLab công cộng) vẫn đang trong lộ trình di trú dần từ SHA-1 sang SHA-256 để tránh gãy hàng tỷ liên kết commit lịch sử.

---

## 1.2. `tree`, `commit` & Annotated `tag`: Xây dựng Đồ thị Merkle DAG

### Lớp 1 — Bài toán & Trực giác Thực tế

Một `blob` chỉ biết chính chuỗi byte bên trong nó — không tên, không thư mục, không tác giả, không thứ tự thời gian. Nếu dự án có hai tệp `src/app.py` và `backup/app.py` cùng nội dung, cả hai đều trỏ vào đúng một `blob`. Vậy Git lưu tên tệp, cấu trúc thư mục lồng nhau và lịch sử tiến hóa qua thời gian ở đâu?

Câu trả lời nằm ở ba loại đối tượng còn lại trong `.git/objects/`:
- **`tree`**: Đóng vai trò như một **thư mục (directory)** — bảng ánh xạ nối tên tệp/thư mục con và chế độ quyền (`mode`) tới OID của `blob` hoặc `tree` con khác.
- **`commit`**: Đóng vai trò như một **ảnh chụp thời gian (snapshot checkpoint)** — trỏ tới duy nhất **một `tree` gốc (root tree)** đại diện cho toàn bộ dự án tại thời điểm đó, kèm theo 0, 1 hoặc nhiều `commit` cha (`parent`), thông tin tác giả và thông điệp commit.
- **Annotated `tag`**: Một điểm neo đặt tên cố định gắn chữ ký/thông điệp trỏ tới một commit cụ thể (khác với *lightweight tag* chỉ là một tệp văn bản 41 byte trong `.git/refs/tags/`).

Toàn bộ cấu trúc này tạo thành một **Đồ thị Có hướng Không chu trình (Directed Acyclic Graph — DAG)** đồng thời là một **Cây Merkle (Merkle Tree)**:

```text
  [refs/heads/main] ──▶ Commit2 (f0e49d10...)
                          ├── parent ──▶ Commit1 (cf25d9da...)
                          │                └── tree ──▶ Tree1 (2f207b2b...)
                          │                               └── 100644 app.py ──▶ Blob1 (22418d9d...)
                          └── tree ────▶ Tree2 (15d665f2...)
                                           └── 100644 app.py ──▶ Blob2 (82c25a9d...)

  [refs/tags/v1.0]  ──▶ Annotated Tag Object ──▶ Commit1 (cf25d9da...)
```

### Lớp 2 — Giải phẫu Định dạng Nhị phân của `tree` & Văn bản của `commit`/`tag`

Rất nhiều kỹ sư tự viết công cụ đọc `.git/objects` bị vấp ngay tại đối tượng **`tree`** vì tưởng nhầm định dạng của nó là văn bản thuần như `git cat-file -p` hiển thị! Thực tế, **`tree` có nội dung nhị phân (binary format)** chứ không phải mã hex ASCII 40 ký tự.

Mỗi bản ghi (entry) bên trong phần thân của một đối tượng `tree` tuân thủ cấu trúc chặt chẽ sau (lặp lại liên tiếp không có dấu xuống dòng ngăn cách):

```text
  Cấu trúc Nhị phân của 1 Entry trong Git Tree:
  ┌──────────────┬──────┬─────────────────┬──────┬──────────────────────────┐
  │ Mode (ASCII) │ 0x20 │ Filename (UTF8) │ 0x00 │ Raw OID (20B hoặc 32B)   │
  │ "100644"     │ ' '  │ "app.py"        │ '\0' │ 0x22 0x41 0x8d ... 0xc3  │
  └──────────────┴──────┴─────────────────┴──────┴──────────────────────────┘
    5-6 bytes      1B     N bytes          1B      20 bytes (RAW BINARY!)
```

:::concept Bố cục Entry Nhị phân & Các Giá trị Mode Chuẩn trong Git `tree`
1. **Định dạng Raw 20-byte OID:** Khi `git cat-file -p 2f207b2b` in ra màn hình chuỗi `100644 blob 22418d9d074b007cc40c2922a2ea0171d5ebd7c3    app.py`, lệnh `cat-file` đã tự giải mã và dịch từ nhị phân sang chữ cho bạn đọc! Bên trong tệp nén thực tế của `tree`, từ `"blob"` không hề tồn tại và 20 byte SHA-1 nằm nguyên dạng nhị phân ngay sau byte `0x00` kết thúc tên tệp. Nhờ đó, toàn bộ thân của một `tree` chứa `100644 app.py` dài chỉ **34 byte** (`6B mode + 1B space + 6B name + 1B NUL + 20B SHA-1`), tiết kiệm đúng 20 byte trên mỗi mục so với chuỗi hex 40 ký tự!
2. **Thứ tự sắp xếp bắt buộc:** Mọi entry trong một `tree` **bắt buộc phải được sắp xếp tăng dần theo thứ tự byte (lexicographical)**, trong đó các entry là thư mục (`040000`) được so sánh như thể có một dấu `/` ảo ở cuối tên (ví dụ `foo-bar` đứng trước thư mục `foo/` vì `'-'` (`0x2D`) nhỏ hơn `'/'` (`0x2F`)!). Hai công cụ khác nhau tạo cùng một thư mục mà sắp xếp sai thứ tự sẽ sinh ra hai mã `tree` khác nhau.
3. **Năm giá trị Mode hợp lệ duy nhất của Git:** Git cố ý loại bỏ phân quyền chi tiết `rwx` (`0755`, `0640`, `0600`) của POSIX và chỉ giữ lại **5 giá trị mode** hợp lệ:

| Mode trong `git ls-tree` | Mode lưu thực trong byte `tree` | Loại đối tượng | Ý nghĩa kỹ thuật |
| :--- | :--- | :--- | :--- |
| `100644` | `100644` | `blob` | Tệp thường không có quyền thực thi (`-rw-r--r--`). |
| `100755` | `100755` | `blob` | Tệp thường có bit thực thi (`-rwxr-xr-x`, ví dụ script hoặc binary). |
| `120000` | `120000` | `blob` | **Symbolic Link** (nội dung `blob` lưu đúng chuỗi đường dẫn đích, không có ký tự NUL). |
| `040000` | `40000` *(bỏ số `0` đầu!)* | `tree` | Thư mục con (lưu ý: chuỗi ASCII trong raw `tree` chỉ dài 5 byte `"40000"`, không có số `0` ở đầu!). |
| `160000` | `160000` | `commit` | **Gitlink / Submodule** — trỏ tới một commit OID trong kho con khác. |
:::

Hãy kiểm chứng trực tiếp bằng Python trên `Tree1` trỏ tới `Blob1` (`22418d9d...`) và `Commit1` / `Commit2`:

```python
import hashlib

blob1_sha1_bytes = bytes.fromhex("22418d9d074b007cc40c2922a2ea0171d5ebd7c3")
tree_body = b"100644 app.py\0" + blob1_sha1_bytes
tree_raw = f"tree {len(tree_body)}\0".encode() + tree_body
tree1_oid = hashlib.sha1(tree_raw).hexdigest()
print("Tree1 len :", len(tree_body), "bytes")
print("Tree1 OID :", tree1_oid)
print("Tree1 hex :", tree_raw.hex())

commit1_body = (
    f"tree {tree1_oid}\n"
    "author Dev <dev@example.com> 1770000000 +0700\n"
    "committer Dev <dev@example.com> 1770000000 +0700\n"
    "\n"
    "Initial commit: add app.py\n"
).encode("utf-8")
commit1_raw = f"commit {len(commit1_body)}\0".encode() + commit1_body
commit1_oid = hashlib.sha1(commit1_raw).hexdigest()
print("Commit1 len:", len(commit1_body), "bytes | OID:", commit1_oid)
```

Kết quả tính toán chính xác từng bit:
- `Tree1` có phần thân dài `34` byte (`7472656520333400` = `"tree 34\0"`, nối với `"100644 app.py\0"` và 20 byte nhị phân `22418d9d...d7c3`), cho ra **`Tree1 OID = 2f207b2bbfd617c530a57789547fed221f1bf95d`**.
- `Commit1` có phần thân văn bản dài `169` byte, cho ra **`Commit1 OID = cf25d9da48063ca738ee9591b44c02ff7c9b1b6f`**.
- Nếu ở lần chỉnh sửa thứ hai ta đổi `app.py` thành `"print('hello container v2')\n"`, `Blob2` mới mang mã **`82c25a9d5592cfe56810a3439784f494a76d1ab8`**, kéo theo `Tree2` thành **`15d665f2ff6ac16fc8ee5fca98df22bbd0594dd9`** và `Commit2` (chứa dòng `parent cf25d9da48063ca738ee9591b44c02ff7c9b1b6f`) mang mã **`f0e49d1077eb4f487d1cc5993cb934c0b92cd016`**.

Khác với `tree`, đối tượng **`commit`** và **annotated `tag`** dùng hoàn toàn văn bản thuần UTF-8:
- **`commit`** gồm các dòng header bắt buộc: `tree <oid>`, 0 hoặc nhiều dòng `parent <oid>` (0 cho *root commit*, 1 cho commit thường, 2+ cho *merge commit*), `author <Tên> <<Email>> <Unix_timestamp> <Timezone>`, `committer ...`, tùy chọn `gpgsig ...` (chữ ký PGP/SSH nhiều dòng thụt lề 1 dấu cách), một dòng trống `\n`, và cuối cùng là thông điệp commit.
- **Annotated `tag`** gồm: `object <target_oid>`, `type commit` (hoặc `tree`/`blob`/`tag`), `tag <tag_name>`, `tagger <Tên> <<Email>> <Unix_timestamp> <Timezone>`, dòng trống, thông điệp tag và chữ ký tùy chọn. Khác với *lightweight tag* (chỉ là bí danh con trỏ), annotated tag là một đối tượng thật nằm trong `.git/objects/` có mã hash riêng!

### Lớp 3 — Tính Chất Merkle DAG & Chống Giả mạo Lịch sử

Bởi vì `Commit2` chứa mã băm của `Commit1` trong trường `parent` và mã băm của `Tree2` trong trường `tree`, còn `Tree2` lại chứa mã băm nhị phân của từng `Blob` và thư mục con bên dưới, toàn bộ lịch sử Git hình thành nên một **Cây/Đồ thị Merkle hoàn chỉnh**. Hệ quả thực tiễn cực kỳ quan trọng:
1. **Không thể sửa lịch sử âm thầm:** Muốn sửa lại một byte trong một tệp của 5 năm trước mà giữ nguyên `Commit2` hiện tại ở nhánh `main`, kẻ tấn công buộc phải phá được hàm băm mật mã trên cả chuỗi `Blob` → mọi `Tree` trung gian → mọi `Commit` hậu duệ!
2. **Chữ ký SSH/GPG trên một commit đầu nhánh (`git commit -S`) bảo vệ toàn bộ cây lịch sử:** Chỉ cần xác thực chữ ký của `HEAD`, bạn gián tiếp xác thực tính toàn vẹn mật mã của toàn bộ tệp và mọi commit tổ tiên dẫn tới nó.
3. **So sánh hai cây thư mục rộng hàng trăm nghìn tệp trong $O(1)$ nhánh con:** Khi `git diff` hay `git status` đối chiếu hai commit, nếu OID của một thư mục con `vendor/` giống hệt nhau ở cả hai `tree`, Git **bỏ qua ngay lập tức** không cần mở bất kỳ tệp nào bên trong thư mục đó!

---

## 1.3. Loose Objects vs Packfile (`.pack` / `.idx`): Nén Delta & Bitmap Index

### Lớp 1 — Bài toán & Trực giác Thực tế

Thiết kế mỗi đối tượng một tệp riêng (*loose object*) hoạt động rất đẹp khi bạn chỉ sửa những tệp nhỏ và kho còn vài trăm commit. Bây giờ hãy xét một tình huống thực tế: dự án có một tệp dữ liệu cấu hình hoặc mã nguồn dài **2 MB**, bạn sửa **đúng 1 dòng (50 byte)** và lặp lại điều đó qua **500 commit**.

Dù tệp nén zlib tốt đến đâu, 500 phiên bản vẫn tạo ra **500 loose `blob` độc lập**, mỗi tệp vài trăm KB, ngốn hàng trăm MB dung lượng đĩa và làm chậm thao tác quét thư mục `.git/objects/` lẫn truyền qua mạng khi `git clone`.

Để giải quyết nghịch lý đó mà vẫn giữ nguyên mô hình snapshot ở tầng logic, Git dùng cơ chế **Packfile**: gom hàng nghìn loose object vào **duy nhất một tệp `.pack`** và **một tệp chỉ mục `.idx`** (trong `.git/objects/pack/`), đồng thời áp dụng kỹ thuật **Delta Compression** — chỉ lưu đoạn sai khác giữa các phiên bản tương đồng.

### Lớp 2 — Giải phẫu `.pack`, `.idx` v2 & Chuỗi `OFS_DELTA` / `REF_DELTA`

Một cặp Packfile gồm hai tệp đồng hành:
1. **`pack-<sha>.pack`** (chứa phần header 12 byte + luồng các đối tượng nén nối tiếp + 20 byte checksum ở cuối):
   - **Bytes 0..3:** Magic signature **`PACK`** (`0x50 0x41 0x43 0x4b`).
   - **Bytes 4..7:** Phiên bản định dạng (**`2`**, big-endian 32-bit `0x00000002`).
   - **Bytes 8..11:** Tổng số đối tượng bên trong tệp `.pack` (big-endian 32-bit).
   - **Chuỗi Entries:** Mỗi entry không còn chứa chuỗi `"blob 25\0"` nữa, mà dùng **Header mã hóa độ dài biến thiên (Variable-Length Integer — Varint)** cực gọn:

```text
  Byte đầu tiên của 1 Entry Header trong .pack:
  ┌─────┬───────────┬─────────────────────┐
  │ MSB │ Type (3b) │ Size low 4 bits     │   Nếu MSB = 1: đọc tiếp các byte sau
  │ [7] │ [6  5  4] │ [3   2   1   0]     │   lấy 7 bit thấp ghép dần (MSB=0 là hết)
  └─────┴───────────┴─────────────────────┘
  Giá trị Type (3-bit):
    1 = OBJ_COMMIT   2 = OBJ_TREE   3 = OBJ_BLOB   4 = OBJ_TAG
    6 = OBJ_OFS_DELTA (offset âm trỏ về base object nằm TRƯỚC trong cùng .pack)
    7 = OBJ_REF_DELTA (20-byte SHA-1 của base object nằm ở đầu payload)
```

Hãy chú ý **hai chi tiết kiến trúc tinh tế** tạo nên tốc độ huyền thoại của Git Packfile:
- **Chiều Delta Ngược (Reverse Delta — Mới làm Base, Cũ làm Delta):** Trái với trực giác thông thường, khi đóng gói `git repack`, Git thường giữ **phiên bản MỚI nhất (`Blob_v500`) làm đối tượng gốc nguyên vẹn (undeltified base)**, còn các phiên bản cũ (`Blob_v499`, `Blob_v498`...) lưu dưới dạng delta ngược so với phiên bản mới hơn! Lý do cực kỳ thực dụng: 99% thao tác hàng ngày của lập trình viên là `checkout`, `status`, `build` ở nhánh hiện tại (`HEAD`). Giữ bản mới nhất nguyên vẹn giúp đọc trực tiếp sau **1 lần giải nén zlib**, không phải giải chuỗi delta 50 bước, trong khi `git log` hay `git blame` lùi về quá khứ ít xảy ra hơn nhiều.
- **Thuật toán Sắp xếp Heuristic tìm Base tốt nhất (`--window=10 --depth=50`):** Git **không** chỉ so sánh delta giữa các phiên bản của cùng một lịch sử commit. Trước khi đóng gói, Git gom tất cả đối tượng và sắp xếp theo **(Loại đối tượng, Tên tệp ở đuôi đường dẫn, Kích thước giảm dần)** rồi trượt một cửa sổ mặc định **10 đối tượng liền kề** (`--window=10`) để tính kích thước delta nhỏ nhất, giới hạn độ sâu chuỗi lồng tối đa **50 bước** (`--depth=50`) để tránh thời gian dựng lại tệp vượt ngưỡng chấp nhận!
- **`OFS_DELTA` (Type 6) vs `REF_DELTA` (Type 7):** Nếu đối tượng gốc (*base*) nằm sẵn trong cùng tệp `.pack`, `OFS_DELTA` chỉ lưu **khoảng lệch byte ngược (negative relative offset)** tính từ vị trí bắt đầu entry hiện tại tới entry gốc — vừa gọn chỉ tốn vài byte thay vì 20 byte SHA-1, vừa cho phép đọc thẳng bằng phép trừ offset không cần tra chỉ mục! Ngược lại, trong các gói *"thin pack"* gửi qua mạng khi `git fetch`/`git push`, đối tượng gốc nằm sẵn ở kho người nhận chứ không nằm trong gói gửi đi, nên Git buộc dùng `REF_DELTA` kèm 20 byte SHA-1 của base.

Khi bên trong một entry là kiểu `OFS_DELTA` hoặc `REF_DELTA`, luồng dữ liệu giải nén zlib chứa một chuỗi các **lệnh tạo bản sao (Delta Instructions)**:
- Khởi đầu bằng 2 số nguyên biến thiên: kích thước base object (`src_size`) và kích thước đối tượng đích (`dst_size`).
- Tiếp theo là danh sách các chỉ thị 1-byte đầu:
  - Nếu **MSB = 1** (`0x80..0xff`): Lệnh **`COPY`** từ `base` — các bit còn lại bật cờ báo hiệu có bao nhiêu byte chỉ định `offset` và `size` để sao chép nguyên một mảng byte từ base object!
  - Nếu **MSB = 0** (`0x01..0x7f`): Lệnh **`INSERT`** — chép thẳng $N$ byte mới đứng ngay sau byte lệnh (giá trị `0x00` được dành riêng, không dùng).

Vậy muốn tìm đúng một OID cụ thể trong hàng triệu đối tượng của `.pack` mà không quét tuần tự từ đầu tệp, Git dùng tệp chỉ mục **`.idx` v2** (phiên bản chuẩn hiện hành):

```text
  Cấu trúc Nhị phân .idx v2 (Tìm kiếm O(log N) trên Packfile):
  ┌──────────────────────────────────────────────────────────────────────┐
  │ 1. Header (8B): Magic 0xff744f63 ("\377tOc") + Version = 2           │
  ├──────────────────────────────────────────────────────────────────────┤
  │ 2. Fanout Table (256 × 4B = 1024 B):                                 │
  │    fanout[b] = tổng số object có byte đầu SHA <= b (0x00 .. 0xff)    │
  ├──────────────────────────────────────────────────────────────────────┤
  │ 3. Sorted OID Table (N × 20B):                                       │
  │    Mảng toàn bộ N mã SHA-1 đã sắp xếp tăng dần -> Binary Search      │
  ├──────────────────────────────────────────────────────────────────────┤
  │ 4. CRC32 Table (N × 4B): Mã kiểm tra từng entry để reuse an toàn     │
  ├──────────────────────────────────────────────────────────────────────┤
  │ 5. 4-Byte Offset Table (N × 4B): Vị trí byte của entry trong .pack   │
  │    (Nếu MSB = 1, 31 bit thấp là index trỏ sang bảng 64-bit bên dưới) │
  ├──────────────────────────────────────────────────────────────────────┤
  │ 6. 8-Byte Large Offset Table (tùy chọn cho packfile > 2 GiB)         │
  ├──────────────────────────────────────────────────────────────────────┤
  │ 7. Packfile SHA-1 (20B) + Index Checksum SHA-1 (20B)                 │
  └──────────────────────────────────────────────────────────────────────┘
```

Nhờ bảng **Fanout 256 mục** nằm ở byte thứ 8..1031, để tìm OID bắt đầu bằng `0x22...`, Git đọc đúng 2 số 32-bit ở `fanout[0x21]` và `fanout[0x22]`, lập tức khoanh vùng chính xác phạm vi chỉ số chứa các OID bắt đầu bằng `0x22` (giảm không gian tìm kiếm nhị phân xuống 256 lần!), tìm ra vị trí trong mảng OID đã sắp xếp, rồi lấy đúng offset ở bảng #5 để `lseek()` thẳng vào tệp `.pack`!

### Lớp 3 — Đánh giá 2026: Reachability Bitmaps, MIDX & Commit-Graph

Trên các kho mã nguồn khổng lồ (*monorepo* hàng triệu đối tượng của Chromium, Linux Kernel, hoặc doanh nghiệp năm 2026), ngay cả `.idx` v2 đơn lẻ vẫn gặp hai nút cổ chai lớn:
1. **Bài toán `git clone` / `git fetch` ("Counting objects"):** Máy chủ phải biết từ `HEAD` hiện tại cần gom bao nhiêu triệu `blob`/`tree` để đóng gói gửi về cho client. Nếu cứ duyệt lại đồ thị DAG từ đầu mỗi lần ai đó chạy `git clone`, CPU máy chủ sẽ cháy rụi!
   - **Giải pháp chuẩn 2026 — Reachability Bitmaps (`.bitmap`):** Git tính trước các **EWAH Compressed Bitmaps** cho một tập commit chọn lọc trên đồ thị: mỗi bit thứ $k$ trong bitmap cho biết đối tượng thứ $k$ của packfile có truy cập được (*reachable*) từ commit đó hay không. Khi client hỏi *"tôi đã có commit A, hãy gửi cho tôi mọi thứ đến commit B"*, máy chủ chỉ cần lấy phép toán bit **`Bitmap(B) AND NOT Bitmap(A)`** chạy trong vài mili-giây thay vì duyệt hàng triệu nút cây!
2. **Nhiều tệp `.pack` chồng chéo — Multi-Pack Index (`MIDX`):** Thay vì mỗi lần có thêm packfile nhỏ lại phải nhập chung hết thành 1 packfile khổng lồ tốn I/O, tệp **`objects/pack/multi-pack-index`** gộp chỉ mục của hàng chục tệp `.pack` vào một bảng tra cứu thống nhất (kết hợp với multi-pack `.bitmap`).
3. **Commit-Graph (`objects/info/commit-graph`):** Lưu sẵn bảng cạnh `parent`, mã băm `root tree`, timestamp và đặc biệt là **Topological Generation Numbers** dưới dạng nhị phân phẳng (không cần giải nén zlib hàng trăm nghìn `commit` object khi chạy `git log --graph` hay tìm tổ tiên chung `merge-base`).

:::modern2026 Tối ưu Kho Lưu trữ Git Quy mô Lớn Năm 2026 (MIDX · Commit-Graph · Scalar) | status=evolved
Cấu trúc lõi 4 đối tượng (`blob`, `tree`, `commit`, `tag`) và Packfile delta vẫn là nền tảng bất biến của Git sau hơn 20 năm. Tuy nhiên, trên môi trường sản xuất năm 2026:
- Định dạng băm đang từng bước chuyển dịch từ **SHA-1** sang **SHA-256** (`objectFormat = sha256`) để loại bỏ rủi ro đụng độ mật mã.
- Công cụ **`git maintenance`** (và lệnh **`scalar`** tích hợp sẵn từ Git 2.38+) tự động chạy nền định kỳ việc xây `commit-graph`, cập nhật `multi-pack-index` kèm `bitmap`, và kết hợp **Partial Clone (`--filter=blob:none`)** giúp kỹ sư chỉ tải lịch sử `commit`/`tree` về máy, còn nội dung `blob` chỉ tải đúng những tệp thực sự được checkout!
:::

Với bức tranh hoàn chỉnh về kho đối tượng bất biến `.git/objects` và Packfile, ở Chương 2 ta sẽ bước lên tầng giao tiếp trực tiếp với lập trình viên: cách `.git/index` theo dõi trạng thái làm việc, vai trò của `HEAD`/`refs`, bản chất toán học của `reset`/`restore`/`rebase` và bí mật cứu dữ liệu từ `reflog` trước khi `git gc` ra tay.
