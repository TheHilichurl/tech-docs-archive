# Chương 2: Bộ máy Chỉ mục B-Tree, B+ Tree & B-Link Tree

Khi bảng dữ liệu tăng từ vài nghìn lên hàng trăm triệu hàng, việc quét tuần tự từng Slotted Page từ đầu đến cuối mất hàng phút. Để tìm chính xác một bản ghi `order_id = 904812` trong 1 tỷ hàng chỉ với 3–4 lần đọc trang đĩa, mọi cơ sở dữ liệu quan hệ giao dịch đều dựa vào cấu trúc cây cân bằng nhiều nhánh trên đĩa: **B+ Tree**.

Chương này giải phẫu lý do kiến trúc B+ Tree đánh bại B-Tree cổ điển trên phần cứng đĩa, thuật toán tách/nhập nút (**Node Split & Merge/Redistribution**) chính xác từng khóa, cách nhiều luồng CPU chạy song song trên cùng một cây mà không bị hỏng con trỏ hay bế tắc bằng **Latch Crabbing (Bi quan & Lạc quan)**, biến thể đỉnh cao **B-Link Tree (Lehman–Yao)** đang chạy trong PostgreSQL, và những kỹ thuật nén khóa cùng tối ưu bộ nhớ hiện đại năm 2026.

## 1. Tại sao B+ Tree Thắng Tuyệt đối B-Tree Cổ điển trên Đĩa?

### Lớp 1 — Bài toán & Trực giác thực tế

Nếu bạn từng học cây tìm kiếm nhị phân (AVL hoặc Red-Black Tree trong *DSA Chương 2*), mỗi nút chỉ chứa đúng 1 khóa và 2 con trỏ. Nếu lưu 1 tỷ bản ghi trong cây nhị phân, chiều cao cây lên tới $\log_2(10^9) \approx 30$ tầng. Trên RAM mỗi bước nhảy mất vài chục nano-giây còn chịu được, nhưng nếu mỗi nút nằm trên một trang đĩa tách rời (đọc mất 50 µs trên NVMe hoặc 8 ms trên HDD), việc nhảy 30 lần qua đĩa là thảm họa. Hơn nữa, mỗi lần đọc trang đĩa bắt buộc phải nạp tối thiểu **4 KB – 16 KB**: đọc một trang 16 KB chỉ để lấy 1 khóa 8 byte và 2 con trỏ rồi vứt bỏ 99.8% trang đó là sự lãng phí băng thông kinh khủng.

Ý tưởng thiên tài của **B-Tree** (Bayer & McCreight, 1972) là làm cho mỗi nút vừa khít một trang đĩa (4 KB–16 KB) và chứa hàng trăm khóa dẫn đường (hệ số nhánh **Fanout $M$** rất lớn) để ép chiều cao cây xuống còn **3–4 tầng**. Tuy nhiên, **B-Tree nguyên bản** đặt toàn bộ phần dữ liệu (Payload / Tuple hoặc RID) ở **cả nút trong (Internal Nodes) lẫn nút lá (Leaf Nodes)**. Ngược lại, **B+ Tree** đẩy **100% dữ liệu thật xuống tầng nút lá**, chỉ giữ lại các **khóa phân tách (Separator Keys)** và **con trỏ trang con (`PageID`)** bên trong các nút trung gian, đồng thời nối tất cả các trang lá thành một danh sách liên kết đôi (**Sibling Pointers**).

### Lớp 2 — Giải phẫu Cơ chế: Phép tính Fanout & Quét Dải (Range Scan)

Sự khác biệt tưởng chừng nhỏ này tạo ra hai ưu thế áp đảo về mặt toán học và phần cứng cho B+ Tree:

```text
B-TREE CỔ ĐIỂN (Payload nằm ở mọi tầng):
  Internal Node (16KB): [K=50, Payload 200B, PtrL, PtrR] [K=120, Payload 200B...]
  -> Mỗi entry tốn ~224B => Fanout chỉ đạt ~70 nhánh!
  -> Truy vấn RANGE [40..150] phải duyệt In-order nhảy lên nhảy xuống giữa nhiều trang!

B+ TREE HIỆN ĐẠI (Chỉ tách khóa dẫn đường ở nút trong; Payload 100% ở lá):
                 [ Root Page #1 (Internal):  30 | 70 ]
                 /              |               \
                v               v                v
      [ Leaf #2 ] <====> [ Leaf #3 ] <====> [ Leaf #4 ]   <-- Doubly-Linked List
      [10, 20, 25]       [30, 45, 50]       [70, 85, 90]       (Sibling Pointers)

  -> Internal Entry chỉ cần [Key 8B + PageID 8B] = 16B => Fanout ~1,000 nhánh!
  -> Toàn bộ 3 tầng nút trong chứa 10^9 khóa chỉ tốn ~150 MB -> Nằm gọn trong RAM!
  -> Truy vấn RANGE [25..85]: Đi xuống Leaf #2 một lần, rồi trượt thẳng sang Leaf #3 -> Leaf #4!
```

Hãy tính định lượng bằng công thức cụ thể trên trang 16 KB (`16,384 bytes`, trừ 64 bytes Header còn `16,320 bytes`):
- Giả sử mỗi bản ghi ở bảng thực dài trung bình **256 bytes** (Clustered Index như InnoDB), còn khóa chính `BIGINT` dài **8 bytes** và `PageID` dài **8 bytes**.
- Trong **B-Tree cổ điển**, mỗi mục nút trong ngốn `8 + 256 + 8 = 272 bytes`, nên hệ số nhánh tối đa chỉ là $\lfloor 16320 / 272 \rfloor = 60$. Với độ đầy trung bình 69%, 3 tầng chỉ chứa khoảng $41^3 \approx 68,900$ bản ghi — muốn lên 100 triệu bản ghi phải leo lên 5–6 tầng!
- Trong **B+ Tree**, mỗi mục nút trong chỉ ngốn `8 + 8 = 16 bytes`, nên hệ số nhánh tối đa vọt lên $\lfloor 16320 / 16 \rfloor = 1,020$ (**gấp 17 lần!**). Với cùng độ đầy 69% (fanout hiệu dụng ~700), chỉ riêng 3 tầng nút trong đã định tuyến tới $700^3 = 343,000,000$ trang lá, đủ sức quản lý hàng **nghìn tỷ bản ghi** trong một cây cao 4 tầng! Quan trọng hơn, vì mỗi tầng nút trong chứa rất ít trang (tầng 1: 1 trang, tầng 2: ~700 trang = 11 MB), toàn bộ đường dẫn nút trong gần như **nằm thường trực trong Buffer Pool**, biến chi phí đọc đĩa thực tế cho một truy vấn điểm xuống còn đúng **0 hoặc 1 lần đọc I/O cho trang lá**.

### Lớp 3 — Đánh giá 2026 & Trade-offs: Clustered Index vs Secondary Index (Double Lookup)

Trên thực tế có hai cách gắn dữ liệu vào lá của B+ Tree:
1. **Heap + Non-Clustered Index (PostgreSQL, Oracle mặc định):** Lá của B+ Tree lưu cặp `(Key, RID)`, trong đó `RID = (HeapPageID, SlotID)`. Mọi chỉ mục (Primary lẫn Secondary) đều bình đẳng trỏ thẳng tới vị trí Slotted Page trong tệp Heap. Ưu điểm là các chỉ mục phụ trỏ một nhảy là tới bản ghi, nhưng nhược điểm là bản ghi trên Heap không xếp theo thứ tự khóa chính (nếu quét dải theo khóa chính vẫn bị nhảy ngẫu nhiên vào nhiều trang Heap trừ khi có Index-Only Scan).
2. **Clustered Index / Index-Organized Table (MySQL InnoDB, SQLite `WITHOUT ROWID`, SQL Server):** Toàn bộ các cột của dòng dữ liệu nằm trực tiếp ngay bên trong trang lá của cây B+ Tree khóa chính (`Primary Key`). Cách này giúp truy vấn điểm hoặc quét dải theo khóa chính đạt tốc độ tối thượng vì dữ liệu đã sắp sẵn kế nhau. Tuy nhiên, nó trả giá bằng hai chi phí: (a) các **Secondary Index** không thể lưu địa chỉ trang vật lý (vì trang lá B+ Tree bị tách liên tục khi chèn khóa chính mới!) nên buộc phải lưu **Primary Key** làm con trỏ -> truy vấn qua chỉ mục phụ phải tra cứu **hai cây B+ Tree liên tiếp (Double Lookup)**; và (b) nếu chọn `UUIDv4` ngẫu nhiên làm khóa chính cho Clustered Index, mỗi lần `INSERT` rơi vào một trang lá ngẫu nhiên khác nhau gây ra thảm họa **Page Split** hàng loạt và phân mảnh 50% trang đĩa! (Đây là lý do năm 2026 các hệ thống dùng InnoDB bắt buộc chuyển sang `UUIDv7` tăng đơn điệu theo thời gian hoặc `BIGINT` tuần tự).

## 2. Thuật toán Node Split, Merge & Redistribution Chính xác từng Khóa

### Lớp 1 — Bài toán & Trực giác thực tế

Một B+ Tree bậc $M$ (Order $M$ — số con tối đa của mỗi nút trong, tương ứng tối đa $M-1$ khóa; ở ví dụ minh họa dưới đây dùng ngưỡng tối đa $K_{\max}$ khóa cho cả nút lá và nút trong để tách biệt rõ ràng) phải luôn bảo toàn **hai bất biến cân bằng tuyệt đối**:
1. Mọi nút lá đều nằm ở **cùng một độ sâu** tính từ gốc (cây cân bằng hoàn hảo về chiều cao).
2. Mọi nút (trừ nút Gốc) phải duy trì tỷ lệ lấp đầy tối thiểu ít nhất **50%** ($\ge \lceil K_{\max} / 2 \rceil$ khóa).

Khi chèn thêm khóa khiến một trang vượt quá $K_{\max}$, trang bị tràn phải **tách đôi (Split)** và đẩy một khóa dẫn đường lên cha. Ngược lại, khi xóa khóa khiến một trang tụt xuống dưới mức tối thiểu (**Underflow**), cây phải **vay mượn (Redistribute)** từ trang anh em kề cạnh hoặc **gộp chung (Merge)** hai trang lại và rút khóa dẫn đường ở cha xuống.

### Lớp 2 — Giải phẫu Cơ chế: Copy-Up (Lá) vs Push-Up (Nút trong) & Code Hoàn chỉnh

Một điểm rất hay bị nhầm lẫn khi tự cài đặt B+ Tree là **cách xử lý khóa giữa lúc Split ở Leaf Node hoàn toàn khác với lúc Split ở Internal Node**:
- **Tách Nút Lá (Leaf Split — Copy-Up):** Toàn bộ dữ liệu thật bắt buộc phải còn lại ở tầng lá! Khi một nút lá đầy (đã có $K_{\max}$ khóa và ta chèn thêm khóa mới thành $K_{\max}+1$ khóa), ta cắt đôi danh sách khóa thành hai nửa: nửa trái giữ $\lfloor (K_{\max}+1)/2 \rfloor$ khóa đầu, nửa phải nhận phần còn lại; nối con trỏ đôi `prev/next` giữa lá trái – lá mới – lá kế tiếp; sau đó **SAO CHÉP (Copy-Up)** khóa đầu tiên của lá phải lên nút cha làm ranh giới định tuyến (khóa đó **vẫn tồn tại** ở lá phải!).
- **Tách Nút Trong (Internal Split — Push-Up):** Nút trong không lưu bản ghi thật mà chỉ lưu khóa định tuyến. Khi nút trong bị đẩy thêm khóa từ dưới lên làm số khóa đạt $K_{\max}+1$, ta lấy **khóa chính giữa** ở vị trí `mid = (K_max + 1) // 2` **ĐẨY HẲN LÊN CHA (Push-Up)** — khóa `mid` **biến mất** khỏi cả nút trong trái lẫn nút trong phải (vì các con bên trái của nút mới đi qua con trỏ cuối của nửa trái, còn các con bên phải đi qua con trỏ đầu của nửa phải). Nếu việc đẩy lên lan tới tận Root khiến Root tràn, một Root mới chứa đúng 1 khóa vừa đẩy lên được tạo ra, làm chiều cao toàn cây tăng thêm đúng 1 tầng.

```text
1. LEAF SPLIT (Copy-Up) với MaxKeys = 3 (chèn khóa 25 vào lá [10, 20, 30, 40]):
   Trước:  Leaf A [10, 20, 30]  <-- chèn 25 --> tạm [10, 20, 25, 30] (tràn!)
   Tách:   Leaf A [10, 20]  <==>  Leaf A' [25, 30]
           Copy khóa đầu của A' (25) lên Parent: Parent thêm [25 | ptr(A')]
           (Chú ý: 25 VẪN NẰM ở Leaf A'!)

2. INTERNAL SPLIT (Push-Up) với MaxKeys = 3 (Parent có [10, 30, 50] nhận thêm 25):
   Tạm:    [ p0 | 10 | p1 | 25 | p2 | 30 | p3 | 50 | p4 ]  (4 khóa: 10, 25, 30, 50 -> tràn!)
   Mid = index 1 (hoặc 2 tùy quy ước, ví dụ đẩy khóa 25 hoặc 30 lên trên; với mid=2 là khóa 30):
   Tách:   Left  Internal: [ p0 | 10 | p1 | 25 | p2 ]
           Right Internal: [ p3 | 50 | p4 ]
           PUSH-UP khóa 30 lên GrandParent (30 KHÔNG còn nằm trong Left hay Right!)
```

Khi xóa khóa gây **Underflow** (số khóa tụt xuống dưới $\lceil K_{\max} / 2 \rceil$):
1. **Redistribution (Vay mượn từ anh em):** Kiểm tra nút anh em liền trái hoặc liền phải (chung cha). Nếu anh em có **nhiều hơn mức tối thiểu** ($\ge \text{minKeys} + 1$), chuyển 1 khóa ranh giới sang nút đang thiếu và cập nhật lại khóa phân tách ở nút cha (với nút trong, khóa phân tách ở cha kéo xuống nút thiếu rồi khóa biên của anh em đẩy lên thay thế vị trí ở cha). Chỉ thay đổi cục bộ 3 nút, không lan lên trên.
2. **Merge (Gộp hai nút):** Nếu cả anh em trái lẫn phải đều đang ở đúng ngưỡng tối thiểu, gộp nút thiếu với một anh em thành một trang duy nhất (với nút trong, kéo cả khóa phân tách trên cha kẹp vào giữa hai nửa!). Sau đó xóa khóa phân tách đó khỏi nút cha — nếu nút cha lại bị Underflow, quá trình lặp đệ quy ngược lên gốc (nếu Root chỉ còn 0 khóa và 1 con duy nhất, xóa Root và hạ chiều cao cây đi 1 tầng).

Dưới đây là bản cài đặt Python hoàn chỉnh của B+ Tree hỗ trợ chèn (Copy-Up Leaf Split + Push-Up Internal Split), kiểm tra bất biến cấu trúc và quét dải qua liên kết lá:

```python
# bplustree_engine.py — python3 bplustree_engine.py
class Node:
    def __init__(self, is_leaf: bool):
        self.is_leaf = is_leaf
        self.keys: list[int] = []
        self.children: list = []   # với leaf: chứa payload/RID; với internal: chứa child Node
        self.next: "Node | None" = None
        self.prev: "Node | None" = None


class BPlusTree:
    def __init__(self, max_keys: int = 3):
        assert max_keys >= 2
        self.max_keys = max_keys
        self.root = Node(is_leaf=True)

    def find_leaf(self, key: int) -> Node:
        curr = self.root
        while not curr.is_leaf:
            # Tìm con trỏ đi xuống bằng binary/linear scan
            idx = 0
            while idx < len(curr.keys) and key >= curr.keys[idx]:
                idx += 1
            curr = curr.children[idx]
        return curr

    def insert(self, key: int, value: str):
        path = []
        curr = self.root
        while not curr.is_leaf:
            idx = 0
            while idx < len(curr.keys) and key >= curr.keys[idx]:
                idx += 1
            path.append((curr, idx))
            curr = curr.children[idx]

        # Chèn vào nút lá theo thứ tự tăng dần
        pos = 0
        while pos < len(curr.keys) and curr.keys[pos] < key:
            pos += 1
        if pos < len(curr.keys) and curr.keys[pos] == key:
            curr.children[pos] = value  # Cập nhật tại chỗ nếu trùng khóa
            return

        curr.keys.insert(pos, key)
        curr.children.insert(pos, value)

        if len(curr.keys) <= self.max_keys:
            return

        # LEAF SPLIT (Copy-Up)
        mid = (len(curr.keys) + 1) // 2
        right = Node(is_leaf=True)
        right.keys = curr.keys[mid:]
        right.children = curr.children[mid:]
        curr.keys = curr.keys[:mid]
        curr.children = curr.children[:mid]

        right.next = curr.next
        right.prev = curr
        if curr.next:
            curr.next.prev = right
        curr.next = right

        promo_key = right.keys[0]
        right_child: Node = right
        left_child: Node = curr

        # Lan truyền tách nút ngược lên nút cha (Push-Up)
        while path:
            parent, child_idx = path.pop()
            parent.keys.insert(child_idx, promo_key)
            parent.children.insert(child_idx + 1, right_child)
            if len(parent.keys) <= self.max_keys:
                return
            # INTERNAL SPLIT (Push-Up: khóa mid rời hẳn khỏi cả hai nửa)
            imid = len(parent.keys) // 2
            up_key = parent.keys[imid]
            new_right = Node(is_leaf=False)
            new_right.keys = parent.keys[imid + 1:]
            new_right.children = parent.children[imid + 1:]
            parent.keys = parent.keys[:imid]
            parent.children = parent.children[:imid + 1]
            promo_key = up_key
            left_child = parent
            right_child = new_right

        # Tạo Root mới làm tăng chiều cao cây thêm 1 tầng
        new_root = Node(is_leaf=False)
        new_root.keys = [promo_key]
        new_root.children = [left_child, right_child]
        self.root = new_root

    def range_scan(self, low: int, high: int) -> list[tuple[int, str]]:
        leaf = self.find_leaf(low)
        res = []
        while leaf:
            for k, v in zip(leaf.keys, leaf.children):
                if k > high:
                    return res
                if k >= low:
                    res.append((k, v))
            leaf = leaf.next
        return res


if __name__ == "__main__":
    tree = BPlusTree(max_keys=3)
    for k in [10, 20, 30, 40, 25, 35, 5, 15, 27]:
        tree.insert(k, f"RID({k})")
    print("Root keys:", tree.root.keys)
    print("Internal children keys:", [c.keys for c in tree.root.children])
    print("Range [15..35]:", tree.range_scan(15, 35))
```

### Lớp 3 — Đánh giá 2026 & Trade-offs: Chuyện gì xảy ra với Merge trong Thực tế Production?

Mặc dù sách giáo khoa luôn dạy thuật toán **Merge & Redistribution** đối xứng với Split khi xóa khóa, hầu hết các hệ quản trị cơ sở dữ liệu sản xuất (PostgreSQL, MySQL InnoDB) **cố tình trì hoãn hoặc bỏ qua việc Merge ngay lập tức** ở ngưỡng 50%. Thay vào đó, chúng chỉ xóa bản ghi trong trang lá và đánh dấu là trống (hoặc đặt mức ngưỡng thấp hơn nhiều, ví dụ < 25%–30% mới gộp khi chạy nền `VACUUM`/`Purge`).

Lý do rất thực tế: trên một hệ thống có hàng nghìn luồng ghi/xóa đồng thời quanh cùng một dải khóa, nếu vừa tụt xuống 49% lại Merge rồi ngay 2 ms sau có lệnh `INSERT` làm tràn lên 101% lại Split, cây sẽ rơi vào trạng thái **Split–Merge Thrashing** đốt sạch CPU vào khóa cây! Việc chấp nhận các trang lá đôi khi đầy dưới 50% (chấp nhận chút phân mảnh dung lượng tạm thời) đổi lấy sự ổn định tuyệt đối về độ trễ và tránh leo X-Latch lên nút cha.

## 3. Đồng thời trên Cây Chỉ mục: Latch Crabbing (Lock Coupling) & B-Link Tree

### Lớp 1 — Bài toán & Trực giác thực tế

Giả sử Luồng A đang tìm khóa `45` bằng cách đi từ Root xuống con trỏ thứ hai, nhưng đúng 100 nano-giây trước khi Luồng A đọc trang con đó, Luồng B vừa thực hiện **Leaf Split** làm trang con bị tách đôi và một phần khóa (bao gồm cả `45`!) đã dời sang một trang mới vừa được gắn vào nút cha! Nếu không có cơ chế đồng bộ hóa cấu trúc trang (**Latches**), Luồng A sẽ đọc sai trang, theo nhầm con trỏ rác hoặc vĩnh viễn kết luận khóa `45` không tồn tại dù nó vừa được ghi xong.

Nhưng nếu dùng một `RWLock` duy nhất khóa toàn bộ cây B+ Tree mỗi khi đọc hoặc ghi, 64 nhân CPU hiện đại sẽ phải xếp hàng nối đuôi nhau qua một cái cổ chai duy nhất — thông lượng tụt xuống như máy đơn nhân thập niên 1980. Ta cần một giao thức khóa ở mức từng trang riêng lẻ sao cho nhiều luồng vừa đi qua cây đồng thời được, vừa **không bao giờ tạo Deadlock**.

### Lớp 2 — Giải phẫu Cơ chế: Latch Crabbing (Bi quan vs Lạc quan) & B-Link Tree (Lehman–Yao)

:::concept Giải phẫu Giao thức Latch Crabbing (Bi quan vs Lạc quan)
**Latch Crabbing** (còn gọi là **Lock Coupling**) điều phối hai loại khóa vật lý trên từng trang trong Buffer Pool: **`S-Latch`** (Shared — nhiều luồng đọc cùng lúc) và **`X-Latch`** (Exclusive — duy nhất một luồng được sửa). Quy tắc cốt lõi đảm bảo **100% không bao giờ Deadlock** là mọi luồng chỉ được phép xin Latch theo **một chiều duy nhất từ trên xuống dưới (Parent -> Child)** — đồ thị chờ Latch luôn là một cây không chu trình!

1. **Chế độ Đọc (`Search`):** Xin `S-Latch` trên Root -> tìm trang con $C$ -> xin `S-Latch` trên $C$ -> **nhả ngay `S-Latch` trên Root** -> tiếp tục "bước cua" xuống lá. Luôn chỉ giữ tối đa 2 latch tại một thời điểm.
2. **Chế độ Ghi Bi quan (`Pessimistic Insert/Delete`):** Xin `X-Latch` trên cha -> xuống con và xin `X-Latch` trên con -> kiểm tra xem con có **"An toàn" (Safe)** không:
   - Khi **Insert**, nút con an toàn nếu chưa đầy (`num_keys < max_keys`), tức dù có nhận thêm 1 khóa từ dưới đẩy lên cũng chắc chắn **không bị Split**.
   - Khi **Delete**, nút con an toàn nếu đang trên mức tối thiểu (`num_keys > min_keys`), tức dù bị rút đi 1 khóa cũng chắc chắn **không bị Merge**.
   - Nếu nút con **An toàn**, luồng **nhả toàn bộ `X-Latch` của tất cả tổ tiên phía trên** (vì tách/gộp chắc chắn dừng tại đây!). Nếu không an toàn, bắt buộc giữ `X-Latch` của tổ tiên để phòng khi phải sửa đổi ngược lên.
   - *Nhược điểm chí mạng:* Khi bắt đầu ghi, luồng luôn phải xin **`X-Latch` ngay trên Root Page** vì chưa biết đường xuống có an toàn hay không — khiến Root bị độc chiếm ở bước đầu của mọi lệnh ghi!
3. **Chế độ Ghi Lạc quan (`Optimistic Latch Crabbing`):** Nhận xét thống kê thực tế rằng với hệ số nhánh $M \approx 500 - 1,000$, xác suất một lệnh `INSERT` gây ra tách nút lá chỉ là $\sim 0.1\% - 0.2\%$, và xác suất tách lan tới nút cha trên nữa chỉ là $1 / 1000^2 = 0.0001\%$! Do đó ở chế độ Lạc quan:
   - Luồng đi xuống toàn bộ các tầng nút trong **chỉ bằng `S-Latch`** (giống hệt như đang đọc — không hề chặn các luồng khác tại Root!), chỉ đến **tầng Lá cuối cùng mới xin `X-Latch`**.
   - Nếu trang lá còn chỗ (99.8% trường hợp): chèn ngay và xong! Không một nút trong nào bị chặn bởi `X-Latch`.
   - Nếu trang lá thực sự bị đầy (0.2% trường hợp): luồng **nhả sạch mọi Latch, quay lại gốc cây và chạy lại đúng 1 lần theo chế độ Bi quan** để tách nút an toàn.
:::

Tuy nhiên, **Latch Crabbing** vẫn đòi hỏi ở mỗi bước đi xuống phải giữ đồng thời 2 Latch (cha và con) trong vài chục nano-giây và khi chuyển sang Bi quan vẫn khóa tổ tiên. Năm 1981, Philip Lehman và S. Bing Yao đề xuất một cấu trúc xuất sắc loại bỏ hoàn toàn nhu cầu giữ khóa cha–con: **B-Link Tree**.

```text
B-LINK TREE (Lehman-Yao): Thêm High-Key (HK) & Right-Link (R) ở MỌI TẦNG!

  [Parent: ... | HK=50 | R-> ]
                   |
   +---------------+------------------------+  (Luồng đọc đi từ Parent xuống Leaf A
   v                                        |   KHÔNG CẦN giữ Latch trên Parent!)
[Leaf A (cũ): 10, 20 | HK=25 | R --> ] ===> [Leaf B (vừa split): 30, 40 | HK=50 | R-->]
                         ^
  Kịch bản Race Condition được hóa giải tự nhiên:
   1. Reader muốn tìm khóa 35: ở Parent thấy 35 nằm giữa nhánh của Leaf A (lúc Parent chưa cập nhật).
   2. Reader nhả Parent Latch, xuống xin S-Latch Leaf A.
   3. Đúng lúc đó Writer đã tách xong Leaf A -> Leaf B (High-Key của Leaf A tụt về 25, Right-Link trỏ Leaf B).
   4. Reader đọc Leaf A, thấy 35 > High-Key (25) -> đi ngang sang Right-Link tới Leaf B -> TÌM THẤY 35!
```

Nhờ hai trường dữ liệu bổ sung trên **mọi trang (cả Internal lẫn Leaf)** — gồm **`High-Key`** (giá trị khóa lớn nhất mà nhánh cây con này có thể chứa) và con trỏ **`Right-Link`** trỏ sang trang anh em bên phải ở cùng tầng — một luồng đi xuống cây **chỉ cần giữ đúng 1 Latch tại một thời điểm** (nhả Latch nút cha *trước khi* xin Latch nút con!). Khi nút anh em bị tách ngay giữa lúc di chuyển, nút cũ luôn chia theo chiều tăng sang bên phải (`Right-Link`) nên luồng đọc chỉ cần kiểm tra `search_key > page.high_key` và lần theo `Right-Link` qua phải là luôn bắt kịp khóa mục tiêu!

### Lớp 3 — Đánh giá 2026 & Trade-offs: OLC (Optimistic Lock Coupling) & Pointer Swizzling

:::modern2026 OLC (Optimistic Lock Coupling), Bw-Tree & B-Link Tree Năm 2026 | status=evolved
Đến năm 2026, kỹ thuật đồng thời trên cây chỉ mục OLTP đã tiến xa khỏi mô hình Latch Crabbing giữ khóa cha–con cổ điển:
- **PostgreSQL `nbtree` & B-Link Tree:** Triển khai trực tiếp thuật toán **B-Link Tree (Lehman–Yao)** kết hợp kỹ thuật loại bỏ nút chết và tối ưu nén khóa trùng lặp (deduplication), phục vụ hàng chục nghìn kết nối song song mà không bị nghẽn Root.
- **Optimistic Lock Coupling (OLC — LeanStore / Umbra):** Thay vì dùng `RWLock`/`S-Latch` vốn vẫn phải **ghi (atomic increment/decrement)** vào một biến đếm chung trong Cache Line mỗi khi có luồng đọc đi qua (gây bão **Cache Line Bouncing** giữa 64 nhân CPU!), OLC thay `S-Latch` bằng một số nguyên **`version_counter` (64-bit) đọc không khóa**. Luồng đọc đọc `v1 = node.version` (kiểm tra bit thấp nhất `locked == 0`), đọc khóa bình thường trên trang mà **không ghi một bit nào lên RAM**, rồi đọc lại `v2 = node.version` trước khi bước xuống con. Nếu `v1 != v2`, có người vừa sửa trang -> thử lại trong vài nano-giây; nếu `v1 == v2`, đọc hoàn toàn hợp lệ với **0 lần tranh chấp Cache Line**!
- **Bài học từ Bw-Tree (Microsoft Hekaton):** Cấu trúc cây hoàn toàn Lock-Free dùng bảng ánh xạ Delta Chains từng hứa hẹn đánh bại Latch, nhưng thực tế benchmark (Wang et al.) chứng minh **B+ Tree với OLC nhanh hơn Bw-Tree từ 2× đến 5×** nhờ thân thiện CPU Cache Line và không phải đi qua chuỗi con trỏ delta dài.
:::

## 4. Tối ưu Trang B+ Tree: Prefix Compression, Suffix Truncation & Chi phí Ghi

### Lớp 1 — Bài toán & Trực giác thực tế

Trong thực tế ứng dụng, khóa của chỉ mục hiếm khi chỉ là số nguyên 8 byte gọn gàng. Hãy hình dung một bảng lưu URL, mã định danh đa vùng (`tenant_000184:order:2026-04:991234`), hoặc địa chỉ email (`engineering+alerts+us-east-1@...`). Nếu mỗi khóa dài 80 byte, một trang nút trong 16 KB chỉ chứa được vỏn vẹn ~180 khóa — hệ số nhánh sụt giảm thê thảm và bộ nhớ đệm bị tiêu tốn phần lớn cho những đoạn tiền tố giống hệt nhau lặp đi lặp lại hàng nghìn lần!

### Lớp 2 — Giải phẫu Cơ chế: Suffix Truncation & Prefix Compression

Các B+ Tree hiện đại (như WiredTiger, SQLite4/RocksDB index block, PostgreSQL `nbtree` v13+ deduplication, DuckDB ART/B-Tree) dùng hai kỹ thuật nén khóa không làm giảm tốc độ tìm kiếm nhị phân:

1. **Suffix Truncation (Cắt Đuôi Khóa ở Nút Trong):** Khi tách hai trang lá `[user:alice_anderson, ...]` và `[user:alice_brown, ...]`, nút trong không hề cần lưu cả chuỗi `user:alice_brown` dài 16 byte để phân biệt hai lá. Nó chỉ cần cắt ngắn giữ lại tiền tố phân biệt tối thiểu: `user:alice_b` (12 byte)! Trong nhiều trường hợp như `aaaa...` và `bbbb...`, khóa định tuyến trong nút trong thu gọn chỉ còn đúng 1–2 byte, đẩy hệ số nhánh tăng gấp 3–5 lần.
2. **Prefix Compression (Nén Tiền tố theo Khối / Restart Points):** Bên trong cùng một trang lá đã sắp xếp, các khóa nằm liền kề thường chia sẻ chung 70%–90% tiền tố đầu (ví dụ `tenant_42/2026/04/01/001` và `tenant_42/2026/04/01/002`). Thay vì lưu nguyên chuỗi, trang chỉ lưu toàn bộ khóa tại một số **Restart Points** định kỳ (ví dụ cứ 16 khóa đặt 1 điểm neo đầy đủ để hỗ trợ tìm kiếm nhị phân nhảy thẳng vào các điểm neo), còn các khóa nằm giữa chỉ lưu `(shared_prefix_len, suffix_len, suffix_bytes)`.

```text
Ví dụ nén khóa trên trang lá (Restart Interval = 4):
  Khóa thô (mỗi khóa ~28B):
    [0] https://api.example.com/v1/a   (28B)
    [1] https://api.example.com/v1/b   (28B)
    [2] https://api.example.com/v1/c   (28B)
    [3] https://api.example.com/v1/d   (28B)  -> Tổng = 112 bytes

  Sau Prefix Compression:
    [0] <RESTART> shared=0,  suffix="https://api.example.com/v1/a" (28B)
    [1]           shared=27, suffix="b" (3B metadata + byte)
    [2]           shared=27, suffix="c" (3B)
    [3]           shared=27, suffix="d" (3B)  -> Tổng = 37 bytes (tiết kiệm 67%!)
```

### Lớp 3 — Đánh giá 2026 & Trade-offs: Điểm gãy Write Amplification của B+ Tree

Dù B+ Tree là kiệt tác về tốc độ đọc điểm, quét dải và độ ổn định độ trễ cho OLTP, nó vẫn tồn tại **ba điểm gãy vật lý cố hữu** trên tải ghi lớn:
1. **Khuếch đại Ghi 10×–100× (Update-in-Place):** Khi chèn một bản ghi ngẫu nhiên 100 byte vào bảng 500 GB không nằm vừa RAM, B+ Tree thường phải: (a) đọc trang lá 16 KB từ đĩa lên Buffer Pool (Read-Modify-Write!), (b) ghi bản ghi WAL/FPI, và (c) xả toàn bộ trang bẩn 16 KB (+ 16 KB Doublewrite Buffer) xuống SSD. Một thao tác sửa 100 byte gây ra **32 KB – 64 KB I/O đĩa**.
2. **Suy giảm Độ đầy Trang (~69% trung bình):** Tách nút liên tục trên khóa ngẫu nhiên để lại 30%–40% dung lượng trang trống rải rác trong tệp dữ liệu, vừa lãng phí dung lượng đĩa vừa làm giảm mật độ Buffer Pool trong RAM.
3. **Tranh chấp Ghi tại Phía Cuối Độc nhất (Rightmost Leaf Contention):** Ngược lại, nếu dùng khóa tuần tự như `AUTO_INCREMENT` hay `UUIDv7`, 100% các luồng `INSERT` đều nhắm vào **duy nhất trang lá ngoài cùng bên phải** (Rightmost Leaf Page), gây tranh chấp `X-Latch` dữ dội giữa hàng chục worker (PostgreSQL giải quyết một phần bằng việc cache con trỏ trang ngoài cùng bên phải ở cấp phiên làm việc).

Chính ba điểm gãy về khuếch đại ghi ngẫu nhiên và phân mảnh trang này đã mở đường cho sự trỗi dậy mạnh mẽ của triết lý đối lập ở Chương 3: **LSM-Tree**.
