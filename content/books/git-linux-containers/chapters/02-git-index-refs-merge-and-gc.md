# Chương 2: Định dạng `.git/index`, Con trỏ `HEAD`, Merge/Rebase/Reset & Phục hồi Reflog

Ở Chương 1, ta đã thấy `.git/objects/` là một kho lưu trữ **hoàn toàn bất biến**: một khi `blob` hay `commit` được ghi xuống, không ai có thể sửa đổi dù chỉ một bit mà không tạo ra đối tượng mới. Nhưng lập trình viên không gõ code trực tiếp vào các tệp nén zlib! Làm thế nào Git kết nối các tệp đang sửa trong thư mục làm việc (*Working Tree*) với đồ thị bất biến trong `.git/objects/`, làm sao `git status` chạy trong vài mili-giây trên hàng chục nghìn tệp, và chuyện gì thực sự xảy ra khi bạn chạy `git reset`, `git rebase`, hoặc lỡ tay xóa mất nhánh đang làm việc?

Chương 2 sẽ giải phẫu trọn vẹn tầng **trạng thái biến đổi (mutable state)** của Git: tệp nhị phân `.git/index`, hệ thống con trỏ `HEAD` và `refs`, tam giác Ba Cây (`HEAD` – `Index` – `Working Tree`), thuật toán Merge 3 chiều đối chiếu Rebase, cùng lưới an toàn `reflog` và trình thu gom rác `git gc`.

---

## 2.1. Vùng đệm Staging (`.git/index`): Bố cục Nhị phân, Stat Cache & Stage Conflict

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy đặt ra hai câu hỏi tưởng chừng đơn giản nhưng hé lộ toàn bộ kiến trúc của `.git/index`:
1. Khi bạn gõ `git status` trong một dự án có **30.000 tệp**, Git có phải đọc lại toàn bộ 30.000 tệp trên đĩa, tính lại 30.000 mã băm SHA-1 rồi so sánh với `HEAD` không? Nếu làm vậy, mỗi lần `git status` sẽ tốn hàng chục giây I/O! Thực tế nó chỉ mất vài chục mili-giây.
2. Khi bạn chạy `git merge` và xảy ra xung đột (*conflict*) ở `app.py`, Git lấy dữ liệu ở đâu để hiển thị cả 3 phiên bản (gốc chung, bản của ta, bản của họ) và ngăn bạn lỡ tay `git commit` khi chưa giải quyết xong xung đột?

Câu trả lời cho cả hai câu hỏi là tệp nhị phân **`.git/index`** (thường gọi là *Staging Area* hay *Index*). Nó đóng cùng lúc **3 vai trò sống còn**:
- **Bản thiết kế cho đối tượng `tree` kế tiếp:** Lưu danh sách phẳng (đã sắp xếp) toàn bộ tệp sẽ được đóng gói khi chạy `git commit`.
- **Bộ nhớ đệm `stat()` siêu tốc:** Lưu siêu dữ liệu hệ thống tệp (`mtime`, `ctime`, kích thước, `inode`) của từng tệp ở lần `git add`/`checkout` gần nhất để `git status` bỏ qua việc băm lại nội dung nếu thông số `lstat()` chưa thay đổi.
- **Bảng trạng thái đa giai đoạn (Stage 0/1/2/3):** Khi merge đụng độ, `.git/index` đồng thời giữ tối đa 3 phiên bản ứng với một đường dẫn tệp duy nhất!

### Lớp 2 — Giải phẫu Byte-level của `.git/index` (v2 / v3 / v4)

Khác với `.git/HEAD` là tệp văn bản thuần, `.git/index` là một **tệp nhị phân big-endian** có chữ ký mở đầu là **`DIRC`** (*Directory Cache*). Bạn có thể kiểm tra trực tiếp nội dung giải mã của nó bằng lệnh `git ls-files --stage --debug`.

```text
  Cấu trúc Nhị phân Tệp .git/index (DIRC):
  ┌──────────────────────────────────────────────────────────────────────┐
  │ HEADER (12 Bytes)                                                    │
  │   [0..3]  Signature: "DIRC" (0x44 0x49 0x52 0x43)                     │
  │   [4..7]  Version  : uint32 (2, 3, hoặc 4)                           │
  │   [8..11] Entries  : uint32 (Tổng số index entries sắp xếp theo tên) │
  ├──────────────────────────────────────────────────────────────────────┤
  │ DANH SÁCH INDEX ENTRIES (N bản ghi nối tiếp nhau)                    │
  │   +0x00 (8B): ctime seconds (4B) + ctime nanoseconds (4B)            │
  │   +0x08 (8B): mtime seconds (4B) + mtime nanoseconds (4B)            │
  │   +0x10 (4B): dev (device ID)                                        │
  │   +0x14 (4B): ino (inode number)                                     │
  │   +0x18 (4B): mode (0100644, 0100755, 0120000)                       │
  │   +0x1C (4B): uid | +0x20 (4B): gid | +0x24 (4B): file size (32-bit) │
  │   +0x28 (20B): SHA-1 Object ID (hoặc 32B nếu repo dùng SHA-256)      │
  │   +0x3C (2B): 16-bit Flags:                                          │
  │       [15] assume-valid | [14] extended (v3+) | [13..12] STAGE (0-3) │
  │       [11..0] name length (tối đa 0xFFF = 4095 bytes)                │
  │   (+2B nếu extended=1 ở v3: skip-worktree, intent-to-add flags)      │
  │   Path string (NUL-terminated, căn chỉnh bội 8 byte ở v2/v3)         │
  ├──────────────────────────────────────────────────────────────────────┤
  │ EXTENSIONS (tùy chọn, vd: 'TREE' cache, 'REUC' resolve undo, 'UNTR') │
  ├──────────────────────────────────────────────────────────────────────┤
  │ CHECKSUM (20B cuối): SHA-1 (hoặc 32B SHA-256) toàn bộ phần trên      │
  └──────────────────────────────────────────────────────────────────────┘
```

:::concept 4 Cơ chế Tinh vi Bên trong `.git/index`: Stat Cache, Racy Git & 4 Stage Conflict
1. **Cách `git status` tăng tốc bằng Stat Cache:** Với mỗi entry trong `.git/index`, Git gọi một lệnh `lstat()` lên Working Tree và so sánh `ctime`, `mtime`, `size`, `ino`, `mode`, `uid`, `gid`. Nếu tất cả khớp nhau, Git kết luận ngay tệp chưa sửa mà **không hề mở tệp hay tính SHA-1**! Nếu khác (vd bạn vừa lưu tệp làm thay `mtime` nhưng đổi nội dung rồi lại hoàn tác về y hệt cũ), Git mới đọc tệp, tính lại SHA-1 của `blob` và đối chiếu với 20 byte SHA-1 lưu sẵn trong index.
2. **Bài toán Racy Git (Sửa tệp trong cùng 1 tích tắc đồng hồ):** Giả sử một script chạy `git add app.py` rồi 2 mili-giây sau ghi đè `app.py` (cùng độ dài byte, ví dụ đổi `"foo"` thành `"bar"`!) trên một hệ thống tệp cũ chỉ có độ phân giải timestamp 1 giây — lúc này `mtime` và `file_size` đều trùng khít với bản trong index! Để chặn đứng lỗ hổng bỏ sót thay đổi (*Racy Git*), Git kiểm tra: **nếu `mtime` của entry trùng (hoặc mới hơn) `mtime` của chính tệp `.git/index`**, Git đánh dấu entry đó là **"racily clean"** (hoặc đặt `size = 0` trong index nếu cùng giây) để **ép buộc băm lại nội dung thực tế** ở lần kiểm tra tiếp theo!
3. **Bốn giá trị Stage (`[13..12]` = 2 bit) khi Merge Conflict:** Trong trạng thái bình thường, mỗi đường dẫn tệp có đúng 1 entry với **`Stage = 0`**. Ngay khi `git merge` gặp xung đột ở `config.yml`, Git xóa entry Stage 0 và chèn tới **3 entry cho cùng một đường dẫn `config.yml`** vào `.git/index`:
   - **`Stage 1` (Common Ancestor / Base):** OID của phiên bản tổ tiên chung gần nhất.
   - **`Stage 2` (Ours / `HEAD`):** OID của phiên bản trên nhánh hiện tại.
   - **`Stage 3` (Theirs / `MERGE_HEAD`):** OID của phiên bản trên nhánh đang ghép vào.
   Chừng nào `.git/index` còn chứa bất kỳ entry nào có `Stage != 0`, Git **cấm tuyệt đối lệnh `git commit`** (`error: Committing is not possible because you have unmerged files`). Khi bạn sửa xong xung đột và chạy `git add config.yml`, Git mới xóa 3 entry `1/2/3` và ghi lại một entry **`Stage 0`** duy nhất!
4. **Tiến hóa v2 → v3 → v4:** Phiên bản **v2** là mặc định phổ thông; **v3** bổ sung cờ mở rộng (`skip-worktree` phục vụ *sparse-checkout* và `intent-to-add` cho `git add -N`); phiên bản **v4** loại bỏ phần đệm NUL căn chỉnh 8 byte và dùng **nén tiền tố đường dẫn (prefix-compression)** (entry sau chỉ lưu độ dài phần đầu trùng với đường dẫn đứng trước + phần đuôi khác biệt), giúp thu gọn kích thước `.git/index` từ 30%–50% trong các kho lớn.
:::

Hãy kiểm tra các stage và giải mã header 12 byte của `.git/index` bằng lệnh thực hành:

```bash
# 1. Xem chi tiết từng entry kèm stage (0, 1, 2, 3) và stat cache
git ls-files --stage --debug

# 2. Đọc trực tiếp 12 byte header và 20 byte checksum cuối của .git/index
python3 -c "
import struct
data = open('.git/index', 'rb').read()
sig, ver, count = struct.unpack('>4sII', data[:12])
print(f'Signature={sig.decode()} | Version={ver} | Entries={count} | TotalBytes={len(data)}')
print('Trailing SHA-1 checksum:', data[-20:].hex())
"
```

### Lớp 3 — Đánh giá 2026: Sparse Index, Untracked Cache & FSMonitor

Trong các monorepo doanh nghiệp năm 2026 chứa hơn **500.000 đến 3.000.000 tệp**, ngay cả việc gọi `lstat()` lên toàn bộ index vẫn tạo ra độ trễ hàng giây và kích thước `.git/index` lên tới hàng trăm MB. Hệ sinh thái Git hiện đại giải quyết bài toán này bằng ba lớp tăng tốc phối hợp:
- **Sparse Index (`git sparse-checkout init --cone` + `index.sparse=true`):** Thay vì liệt kê từng tệp nằm ngoài phạm vi làm việc của bạn, `.git/index` lưu thẳng **một entry duy nhất đại diện cho toàn bộ thư mục con `services/billing/` (dưới dạng `sparse directory` tree entry)**, thu nhỏ tệp `.git/index` xuống còn vài kilobyte!
- **FSMonitor Daemon (`git fsmonitor--daemon` tích hợp sẵn từ Git 2.37+):** Lắng nghe trực tiếp sự kiện thay đổi hệ thống tệp từ nhân OS (`inotify` trên Linux, `FSEvents` trên macOS, `ReadDirectoryChangesW` trên Windows) để báo ngay cho Git danh sách vài tệp thực sự vừa bị chạm vào, tránh quét `lstat()` toàn cây thư mục.
- **Untracked Cache (`core.untrackedCache = true`):** Lưu mã thời gian `mtime` của các thư mục vào extension `UNTR` trong `.git/index` để bỏ qua việc quét `readdir()` trên những thư mục không có tệp mới.

---

## 2.2. Tham chiếu `HEAD`, Detached HEAD & Tam giác Ba Cây (`reset` vs `restore`)

### Lớp 1 — Bài toán & Trực giác Thực tế

Kho `.git/objects` chứa một mạng lưới hàng nghìn commit nối đuôi nhau, nhưng đâu là **"bạn đang đứng ở đâu"**? Con trỏ trung tâm xác định vị trí làm việc hiện tại chính là tệp **`.git/HEAD`**. Mọi thao tác chuyển nhánh, đặt lại lịch sử hay hoàn tác thay đổi thực chất là **sự phối hợp dịch chuyển giữa Ba Cây (Three Trees)**:
1. **`HEAD`:** Commit đóng vai trò cha của lần commit tiếp theo (ảnh chụp chuẩn đã lưu).
2. **`Index` (`.git/index`):** Ảnh chụp đang được chuẩn bị cho lần commit kế tiếp.
3. **`Working Tree`:** Các tệp thực sự đang nằm trên đĩa mà trình soạn thảo của bạn đang mở.

### Lớp 2 — Symbolic Ref, Detached HEAD, `reset` (`--soft`/`--mixed`/`--hard`) & `restore`

Trong trạng thái bình thường (gọi là **Attached HEAD**), tệp `.git/HEAD` không hề chứa mã băm 40 ký tự! Nó chứa một **Symbolic Reference (Tham chiếu tượng trưng)**:

```text
  $ cat .git/HEAD
  ref: refs/heads/main

  $ cat .git/refs/heads/main
  f0e49d1077eb4f487d1cc5993cb934c0b92cd016
```

Khi bạn chạy `git commit`, Git đọc `.git/HEAD`, lần theo `refs/heads/main`, lấy mã `f0e49d10...` làm `parent` cho commit mới (giả sử sinh ra `a1b2c3d4...`), rồi ghi đè **duy nhất 41 byte** (`a1b2c3d4...\n`) vào tệp `.git/refs/heads/main` — bản thân tệp `.git/HEAD` không cần sửa!

Ngược lại, nếu bạn chạy `git checkout cf25d9da` (hoặc checkout một tag/remote branch như `origin/main`), `.git/HEAD` bị ghi thẳng thành chuỗi hex **`cf25d9da48063ca738ee9591b44c02ff7c9b1b6f`** — không còn tiền tố `ref:`. Đây là trạng thái **Detached HEAD**:
- Nếu bạn tạo thêm commit mới trong trạng thái này, `HEAD` sẽ tự cập nhật trực tiếp lên commit mới, nhưng **không có bất kỳ nhánh nào trong `refs/heads/` trỏ tới nó**. Nếu bạn lập tức chạy `git switch main`, các commit vừa tạo bị bỏ lại phía sau như những nút mồ côi (*dangling commits*) — bạn phải tạo một nhánh mới (`git switch -c fix-hotfix`) hoặc dùng `reflog` để cứu chúng.

Để tránh hiểu nhầm tai hại giữa `git reset`, `git checkout` và `git restore`, hãy xem chính xác cây nào bị dịch chuyển qua bảng và sơ đồ dưới đây:

```text
  Giả sử lịch sử:  C1 (cf25d9da) ◀── C2 (f0e49d10) [main ◀── HEAD]
  Bạn đang sửa code dở dang trong Working Tree và đã git add một phần vào Index.

  Lệnh: git reset <flag> C1 (cf25d9da)
  ┌──────────────────┬────────────────────────┬───────────────────┬─────────────────────┐
  │ Chế độ           │ Nhánh của HEAD (main)  │ Index (.git/index)│ Working Tree (Đĩa)  │
  ├──────────────────┼────────────────────────┼───────────────────┼─────────────────────┤
  │ --soft           │ Di chuyển về C1        │ GIỮ NGUYÊN        │ GIỮ NGUYÊN          │
  │ --mixed (mặcđịnh)│ Di chuyển về C1        │ CẬP NHẬT theo C1  │ GIỮ NGUYÊN          │
  │ --hard           │ Di chuyển về C1        │ CẬP NHẬT theo C1  │ GHI ĐÈ SẠCH theo C1 │
  └──────────────────┴────────────────────────┴───────────────────┴─────────────────────┘
```

- **`git reset --soft HEAD~1`:** Chỉ lùi con trỏ nhánh `main` về `C1`. Mọi thay đổi của `C2` tự động hiện lên dưới dạng **"đã staged sẵn trong `Index`"** — cực kỳ hữu ích khi muốn gộp nhiều commit nhỏ hoặc sửa lại commit message.
- **`git reset --mixed HEAD~1`** (hoặc chỉ gõ `git reset HEAD~1`): Lùi nhánh `main` về `C1` và đồng bộ `Index` về `C1`, nhưng giữ nguyên mã trên đĩa. Thay đổi của `C2` giờ thành **"đã sửa trong Working Tree nhưng chưa stage"**.
- **`git reset --hard HEAD~1`:** Lùi nhánh `main` về `C1`, đồng bộ `Index` về `C1` **VÀ ghi đè sạch Working Tree theo `C1`**. Mọi thay đổi chưa từng commit/stage trên đĩa sẽ bị mất!
- **Khi truyền đường dẫn tệp (`git reset -- <file>` vs `git restore`):** Lưu ý rằng khi truyền tên tệp, `git reset` **không bao giờ di chuyển `HEAD`**, nó chỉ chép `blob` của tệp đó từ `HEAD` vào `Index` (tương đương unstage). Vì lệnh `git checkout` cũ ôm đồm quá nhiều nghĩa (vừa đổi nhánh vừa khôi phục tệp), từ Git 2.23+ đã tách sạch hai vai trò bằng **`git switch`** (chỉ chuyển nhánh/tạo nhánh) và **`git restore`**:
  - `git restore app.py`: Chép `app.py` từ **`Index` → `Working Tree`** (hủy sửa đổi cục bộ chưa `git add`).
  - `git restore --staged app.py`: Chép `app.py` từ **`HEAD` → `Index`** (bỏ khỏi Staging Area, giữ nguyên `Working Tree`).
  - `git restore --source=HEAD~2 --staged --worktree app.py`: Kéo thẳng phiên bản cũ vào cả `Index` và `Working Tree`.

### Lớp 3 — Lưu trữ Tham chiếu ở Quy mô Lớn: Packed-Refs & Reftable (2026)

Khi một kho có 50.000 tags hoặc nhánh, việc tạo 50.000 tệp 41 byte rời rạc trong `.git/refs/` làm cạn inode và chậm thao tác duyệt thư mục. Git giải quyết bằng:
1. **`.git/packed-refs`:** Lệnh `git pack-refs --all` gộp các tham chiếu tĩnh thành **một tệp văn bản sắp xếp theo tên** chứa cặp `<oid> <refname>` (kèm dòng bắt đầu bằng `^<peeled_oid>` cho annotated tags để biết ngay commit đích mà khỏi mở tag object).
2. **Backend `reftable` (chính thức từ Git 2.45+ — 2026):** Trước năm 2024, mô hình tệp `.git/refs/` gặp ba lỗi kiến trúc kinh điển: (a) xung đột tên nhánh phân biệt hoa/thường trên macOS/Windows (`feature/Auth` và `feature/auth` đè nhau!), (b) không thể tạo nhánh `refs/heads/foo/bar` khi đã tồn tại tệp `refs/heads/foo` (*directory/file conflict*), và (c) xóa một tham chiếu buộc phải ghi lại toàn bộ tệp `packed-refs` hàng chục MB gây tranh chấp lockfile trên CI/CD! Định dạng nhị phân **Reftable** (lưu dưới dạng chuỗi block bất biến giống LSM-Tree, nén tiền tố tên ref, lưu cả lịch sử reflog bên trong và tách biệt hoàn toàn khỏi case-sensitivity của OS) đã giải quyết triệt để cả ba vấn đề trên. Bạn có thể kích hoạt ngay bằng `git init --ref-format=reftable` hoặc `git refs migrate --ref-format=reftable`.

---

## 2.3. Merge 3-Chiều, Rebase (Tái tạo OID), Reflog & Thu gom Rác `git gc`

### Lớp 1 — Bài toán & Trực giác Thực tế

Khi hai lập trình viên tách từ cùng một điểm chung để phát triển hai nhánh `main` và `feature`, đến lúc hội tụ ta có hai lựa chọn chiến lược:
- **`git merge`:** Bảo tồn nguyên vẹn đồ thị lịch sử phân nhánh bằng cách tạo một **Merge Commit có 2 cha**.
- **`git rebase`:** Nhổ toàn bộ chuỗi commit trên nhánh `feature` và **"dựng lại"** lên đỉnh mới nhất của `main` để tạo một đường lịch sử thẳng tắp.

Thoạt nhìn `merge` và `rebase` đều đưa cây thư mục đích tới cùng một trạng thái cuối cùng, nhưng bên dưới `.git/objects/` và hệ thống OID, chúng hành xử khác nhau một trời một vực!

### Lớp 2 — Giải phẫu 3-Way Merge, Quy trình Rebase, Reflog & Reachability GC

#### A. Thuật toán 3-Way Merge & Merge-ORT
Tại sao Git không chỉ so sánh hai nhánh `Ours` (`main`) và `Theirs` (`feature`)? Nếu chỉ nhìn hai tệp khác nhau ở dòng 10 (`A` vs `B`), không thuật toán nào biết được bên nào mới là người đã sửa dòng đó còn bên nào giữ nguyên bản cũ!

Git buộc phải tìm điểm tổ tiên chung gần nhất (**Lowest Common Ancestor — LCA**, gọi là **`Base`**) thông qua đồ thị `parent`:
- Nếu `Base == Ours` và `Base != Theirs`: **Không xung đột**, lấy `Theirs`!
- Nếu `Base != Ours` và `Base == Theirs`: **Không xung đột**, giữ `Ours`!
- Nếu cả `Ours` và `Theirs` đều sửa cùng một vùng byte khác với `Base` (và khác nhau): Git ghi dấu **`Stage 1/2/3`** vào `.git/index` và chèn cặp ký hiệu `<<<<<<<`, `=======`, `>>>>>>>` (thêm `||||||| base` nếu bật `merge.conflictStyle = zdiff3`) để con người phân xử.

Nếu trên đồ thị có tình huống **Criss-Cross Merge** (hai nhánh từng merge chéo qua lại tạo ra tới **2 điểm LCA ngang hàng nhau**), thuật toán **Recursive Merge** (và người kế nhiệm **Merge-ORT** mặc định từ Git 2.34+) tự động gộp đệ quy hai điểm LCA đó thành một **Virtual Merge Base** trong bộ nhớ rồi mới tiến hành merge 3 chiều!

#### B. Rebase dưới Lăng kính `.git/objects`: Tại sao Commit OID Bị Viết Lại?
Lệnh `git rebase main` trên nhánh `feature` (gồm hai commit `F1` và `F2` mọc từ `C1`, trong khi `main` đã tiến tới `C2`) **không hề di chuyển** các commit cũ `F1`, `F2`! Vì commit trong Git là bất biến, bất kỳ thay đổi nào về `parent` hay `tree` đều sinh mã băm mới. Thực chất `rebase` thực hiện chuỗi `cherry-pick` tuần tự:

```text
  TRƯỚC REBASE:                          SAU `git rebase main`:
        F1 (9a1c...) ◀── F2 (4b7e...) [feature]   F1 (9a1c...) ◀── F2 (4b7e...) (dangling, trong Reflog!)
       /                                          /
  C1 ◀── C2 [main]                           C1 ◀── C2 [main] ◀── F1' (d308...) ◀── F2' (8f12...) [feature]
```

Hãy quan sát điều xảy ra với `F1'` và `F2'`:
1. Git kiểm tra độ lệch (*diff*) giữa `F1` và cha nó `C1`, rồi áp dụng phép merge 3 chiều lên đỉnh `C2` để tạo `Tree` mới và commit mới **`F1'`**.
2. Ngay cả khi nội dung mã nguồn của `F1'` không đụng độ gì, **`F1'` luôn có Commit OID hoàn toàn mới** vì ít nhất hai trường trong header của commit đã thay đổi: `parent` đổi từ `C1` sang `C2`, và `committer` timestamp đổi sang thời điểm hiện tại!
3. Sau khi dựng xong `F2'` từ `F1'`, Git cập nhật con trỏ nhánh `refs/heads/feature` nhảy từ `F2` sang `F2'`. Hai commit cũ `F1` và `F2` **vẫn nằm nguyên trong `.git/objects/`** dưới dạng nút không có nhánh nào trỏ tới!

> **Cảnh báo thực chiến:** Nếu bạn đã `git push` nhánh `feature` lên máy chủ chung mà người khác đang làm việc dựa trên `F2`, việc `rebase` tạo ra `F1'`, `F2'` buộc bạn phải `push --force-with-lease` và khiến lịch sử đồng nghiệp bị phân tách (diverged). Quy tắc vàng: **không bao giờ rebase các commit đã chia sẻ lên nhánh dùng chung**.

#### C. Lưới An toàn Reflog & Chu kỳ Thu gom Rác `git gc`

Vì Git gần như không bao giờ xóa ngay đối tượng trong `.git/objects/`, làm sao biết được tọa độ của `F2` cũ hoặc commit vừa mất sau cú `git reset --hard HEAD~3`? Câu trả lời là **Reflog** nằm trong `.git/logs/HEAD` và `.git/logs/refs/heads/<nhánh>`: mỗi khi `HEAD` hoặc một nhánh cục bộ di chuyển, Git ghi thêm một dòng nhật ký thuần append-only:

```text
  Cấu trúc 1 dòng trong .git/logs/HEAD:
  <old_oid> <new_oid> <committer_name> <<email>> <timestamp> <tz>\t<action_msg>

  Ví dụ thực tế:
  f0e49d10... a1b2c3d4... Dev <dev@example.com> 1770000900 +0700	commit: Add auth
  a1b2c3d4... f0e49d10... Dev <dev@example.com> 1770001200 +0700	reset: moving to HEAD~1
```

Dựa vào `git reflog` (hoặc `git fsck --lost-found` đối với các `blob` đã `git add` nhưng chưa kịp `commit`), bạn phục hồi 100% nhánh bị xóa nhầm hoặc phiên bản trước rebase chỉ bằng:

```bash
# Kiểm tra vết di chuyển HEAD gần đây
git reflog -n 10
# Hoặc xem toàn bộ mốc thời gian: git reflog show main@{yesterday}

# Khôi phục lại nhánh tại trạng thái trước khi reset/rebase sai
git switch -c recovery-branch HEAD@{1}
```

Vậy khi nào các đối tượng mồ côi này mới thực sự bị xóa khỏi đĩa? Chỉ khi **`git gc`** (Garbage Collector) chạy theo quy trình **Mark-and-Sweep (Đánh dấu Khả đạt & Quét dọn)**:
1. **Đánh dấu (Reachability Traversal):** Git xuất phát từ toàn bộ **Reachability Roots** — bao gồm mọi tham chiếu trong `refs/*`, `HEAD`, `.git/index`, và các mục còn hạn trong `reflog` (mặc định `gc.reflogExpire = 90 days` cho commit còn nối từ nhánh hiện tại, và `gc.reflogExpireUnreachable = 30 days` cho commit treo!).
2. **Đóng gói (`git repack`):** Gom tất cả đối tượng reachable vào `.pack`/`.idx` và xóa các bản loose dư thừa.
3. **Quét dọn (`git prune`):** Chỉ xóa những loose object **không reachable từ bất kỳ root nào** VÀ có thời gian sửa đổi `mtime` **cũ hơn ngưỡng ân hạn `gc.pruneExpire` (mặc định `2.weeks.ago` = 14 ngày)**! Nhờ độ trễ an toàn 14 ngày này, ngay cả một `git gc --auto` chạy ngầm cũng không bao giờ vô tình xóa mất đối tượng mà một tiến trình Git khác đang viết dở dang, hay một nhánh bạn vừa lỡ tay xóa hôm qua.

### Lớp 3 — Đánh giá 2026: Merge-ORT, Reftable & Background Maintenance

:::modern2026 Chuẩn Hiệu năng & Lưu trữ Trạng thái Git Năm 2026 | status=evolved
Từ Git 2.34–2.51+ năm 2026, tầng trạng thái biến đổi của Git đã được nâng cấp toàn diện cho quy mô doanh nghiệp và monorepo lớn:
- **Thuật toán `merge-ort`:** Mặc định thay thế `merge-recursive`, tái sử dụng cache nhận diện đổi tên tệp trong quá trình `git rebase` hoặc `cherry-pick` chuỗi dài, đạt tốc độ **nhanh hơn 10×–500×** và giảm mạnh cấp phát bộ nhớ tạm.
- **Định dạng `Reftable` (Git 2.45+):** Lưu trữ toàn bộ nhánh, tag và lịch sử reflog trong các khối nhị phân nén tiền tố bất biến, xóa bỏ xung đột hoa/thường trên macOS/Windows và triệt tiêu contention lockfile so với `.git/refs/` hay `packed-refs`.
- **Bảo trì nền & Theo dõi thay đổi OS:** Lệnh `git maintenance start` cùng `fsmonitor--daemon` và `Sparse Index` giữ cho `git status` và `git rebase` luôn mượt mà ở mức dưới vài trăm mili-giây mà không làm treo terminal khi `git gc` chạy.
:::

---

Khi đã làm chủ hoàn toàn tầng lưu trữ mã nguồn bất biến và đồ thị lịch sử của Git ở Chương 1–2, ở Chương 3 ta sẽ chuyển sang nửa thứ hai của bức tranh: bước vào bên trong nhân Linux để giải phẫu VFS, `clone()`, `pivot_root`, Capabilities và `seccomp-bpf` — những viên gạch đầu tiên dựng nên một Linux Container thực thụ.
