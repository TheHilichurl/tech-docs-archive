# Chương 5: Hệ thống Tệp Lớp `OverlayFS`, Ảnh OCI & Mạng Container (`veth` · `bridge` · NAT)

Một tiến trình đã có `Namespaces` và `cgroups v2` (Ch.04) nhưng nếu chạy 50 bản sao của cùng một dịch vụ web bằng cách sao chép toàn bộ thư mục gốc `ubuntu-rootfs` (400 MB) ra 50 bản riêng biệt, bạn sẽ tốn 20 GB dung lượng đĩa chỉ cho hệ điều hành giống hệt nhau và tốn hàng chục giây khởi tạo mỗi container! Hơn nữa, một tiến trình trong `net` namespace mới hoàn toàn bị cô lập chỉ với card mạng ảo `lo` (`127.0.0.1`) câm lặng — làm sao nó giao tiếp được với các container khác và đi ra Internet?

Chương 5 giải mã hai hệ thống nền tảng biến những mảnh ghép cô lập thành **một hạ tầng container dùng được ngay**:
1. **Hệ thống Tệp Hợp nhất `OverlayFS` & Định dạng Ảnh OCI:** Cách chia sẻ lớp ảnh nền chỉ-đọc giữa hàng trăm container trong khi vẫn cho phép từng container ghi sửa tự do bằng Copy-on-Write.
2. **Kiến trúc Mạng Container (`veth` · `bridge` · `nftables` NAT):** Hành trình từng gói tin L2/L3 từ `eth0` bên trong container đi qua cầu nối máy chủ và bộ dịch địa chỉ NAT ra ngoài mạng.

---

## 5.1. `OverlayFS` (Copy-Up · Whiteout · Opaque Dir) & Cấu trúc Ảnh OCI

### Lớp 1 — Bài toán & Trực giác Thực tế

Hãy nhìn vào một `Dockerfile` kinh điển:
- Layer 1: Hệ điều hành nền `debian:bookworm-slim` (~75 MB)
- Layer 2: Cài đặt Python 3.12 (~45 MB)
- Layer 3: Cài đặt thư viện ứng dụng & mã nguồn (~20 MB)

Khi kéo ảnh về máy và chạy **10 container** từ cùng ảnh đó, điều kỳ diệu xảy ra: container khởi động trong chưa đầy 100 mili-giây, toàn bộ 10 container cộng lại chỉ chiếm **140 MB** đĩa gốc + vài kilobyte dữ liệu mới mà mỗi container tự ghi, và nếu Container #1 xóa tệp `/etc/motd` hoặc sửa `/etc/hosts`, Container #2 vẫn thấy phiên bản gốc nguyên vẹn!

Cơ chế đứng sau phép màu đó là **Union Mount** do **`OverlayFS`** thực hiện trực tiếp bên trong VFS của nhân Linux. Giống như xếp các tấm phim nhựa trong suốt chồng lên nhau: mắt bạn nhìn từ trên xuống qua điểm gắn **`merged`** sẽ thấy bức ảnh tổng hợp; bất kỳ nét bút nào bạn vẽ thêm đều chỉ vẽ lên tấm phim trên cùng (**`upperdir`**) mà không bao giờ làm xước các tấm phim gốc phía dưới (**`lowerdir`**).

### Lớp 2 — Giải phẫu 4 Thư mục `OverlayFS`, Copy-Up, Whiteout & OCI Image JSON

#### A. Bốn Thành phần của một Mount `OverlayFS`
Lệnh gắn kết một hệ thống tệp `OverlayFS` luôn chỉ định 4 đường dẫn:

```text
  mount -t overlay overlay \
    -o lowerdir=/layers/l3:/layers/l2:/layers/l1,upperdir=/rw/upper,workdir=/rw/work \
    /container/merged

  Thứ tự ưu tiên khi tra cứu từ trên xuống:
  ┌─────────────────────────────────────────────────────────────────────┐
  │  merged/    ◀── Điểm gắn hợp nhất mà Container nhìn thấy làm '/'    │
  └─────────────────────────────────────────────────────────────────────┘
         ▲                    ▲                              ▲
         │                    │                              │
  ┌──────┴──────────┐  ┌──────┴──────────┐            ┌──────┴──────────┐
  │ upperdir (RW)   │  │ lowerdir (RO)   │            │ workdir (RW)    │
  │ Lưu MỌI ghi mới │  │ l3 (trên cùng)  │            │ Bắt buộc cùng   │
  │ Copy-up &       │  │ l2 (giữa)       │            │ filesystem với  │
  │ Whiteout (0,0)  │  │ l1 (dưới cùng)  │            │ upperdir để làm │
  └─────────────────┘  └─────────────────┘            │ atomic rename() │
                                                      └─────────────────┘
```

- **`lowerdir`:** Danh sách một hoặc nhiều thư mục **chỉ-đọc (Read-Only)** cách nhau bằng dấu `:`, xếp từ **trên xuống dưới** (tệp nằm ở `l3` che khuất tệp trùng tên ở `l2` và `l1`). Linux hỗ trợ xếp chồng hàng trăm tầng `lowerdir` (tối đa ~500 tầng).
- **`upperdir`:** Thư mục **đọc-ghi (Read-Write)** duy nhất dành riêng cho container đang chạy.
- **`workdir`:** Một thư mục trống nằm **trên cùng một hệ thống tệp (mount/filesystem)** với `upperdir`! Khi nhân thực hiện Copy-Up một tệp từ `lowerdir` lên `upperdir`, nó chuẩn bị xong xuôi dữ liệu trong `workdir` rồi mới dùng phép `rename()` nguyên tử đẩy sang `upperdir` — bảo đảm ngay cả khi mất điện giữa chừng, không bao giờ tồn tại tệp nửa vời bị hỏng bên trong `upperdir`!
- **`merged`:** Điểm gắn kết cuối cùng nơi VFS hợp nhất cây `upperdir` + `lowerdir` (lưu ý: bạn không được ghi trực tiếp vào `upperdir` hay `lowerdir` trong khi `overlay` đang được mount!).

:::concept Ba Ngữ nghĩa Sống còn của OverlayFS: Copy-Up, Whiteout (0/0) & Opaque Dir
Khi tiến trình trong container thao tác trên `merged/`, VFS của `OverlayFS` xử lý khác nhau cho 4 tình huống:

1. **Đọc tệp nằm ở `lowerdir` (Zero-Copy Page Cache Sharing):**
   Tiến trình mở `/usr/lib/libc.so.6` ở chế độ chỉ đọc (`O_RDONLY`). `OverlayFS` trỏ thẳng về `inode` thật của tệp đó trong `lowerdir`. Nhờ vậy, **100 container chạy cùng ảnh dùng chung đúng 1 bản sao trên Unified Page Cache của RAM** — tiết kiệm hàng gigabyte bộ nhớ!
2. **Sửa tệp đang nằm ở `lowerdir` (`Copy-Up`):**
   Giả sử ở `lowerdir` có một tệp nhật ký hoặc file SQLite nặng **500 MB**. Tiến trình bên trong container mở tệp đó ở chế độ ghi (`O_WRONLY` / `O_RDWR` / `O_APPEND`) dù chỉ để **nối thêm 10 byte** (hoặc thậm chí chỉ chạy `chmod` / `chown` sửa metadata!). Vì `lowerdir` là bất biến, nhân Linux lập tức kích hoạt **`Copy-Up`**:
   - Khóa tệp, sao chép **TOÀN BỘ 500 MB** dữ liệu cùng thuộc tính `xattr` vào `workdir`, tạo một **inode mới hoàn toàn** trên `upperdir`, rồi mới mở inode mới đó cho tiến trình ghi 10 byte!
   - *Hệ quả hiệu năng:* Lần `open()` ghi đầu tiên vào một tệp lớn ở `lowerdir` sẽ bị **khựng đột ngột** trong thời gian copy toàn bộ tệp (lần ghi thứ hai trở đi đã nằm trên `upperdir` nên nhanh bình thường). Ngoài ra, **inode number (`st_ino`) của tệp thay đổi sau Copy-Up**, và thao tác `chown -R` trong `Dockerfile` lên thư mục ảnh nền cũ sẽ nhân đôi kích thước toàn bộ thư mục đó ở layer mới!
3. **Xóa tệp nằm ở `lowerdir` (`Whiteout` Character Device `0/0`):**
   Khi tiến trình gọi `unlink("/merged/etc/motd")`, `OverlayFS` không thể xóa tệp gốc trong `lowerdir`. Thay vào đó, nó tạo một **Character Device rỗng có số Major = 0, Minor = 0** mang đúng tên tệp đó bên trong `upperdir`! Khi duyệt cây thư mục `merged`, `OverlayFS` thấy ký hiệu đặc biệt `c--------- 0, 0` sẽ hiểu đây là "tệp ma che khuất" (**whiteout**) và ẩn hoàn toàn `/etc/motd` khỏi người dùng.
4. **Xóa thư mục và Tạo lại Thư mục Cùng tên (`Opaque Directory`):**
   Giả sử `lowerdir` có thư mục `app/` chứa `secret.key`. Container chạy `rm -rf /merged/app && mkdir /merged/app`. Nếu chỉ tạo thư mục rỗng `upperdir/app`, `OverlayFS` vẫn hợp nhất nội dung bên dưới làm `secret.key` tái xuất hiện! Do đó, khi tạo lại thư mục trùng tên đã bị xóa, `OverlayFS` gắn thêm Extended Attribute **`trusted.overlay.opaque = "y"`** (hoặc **`user.overlay.opaque = "y"`** khi bật `userxattr` cho rootless container) lên `upperdir/app` — đánh dấu đây là **thư mục chắn sáng (opaque)**, cấm nhân tìm xuyên xuống `lowerdir/app`!
:::

Hãy tự tay thực nghiệm ngay `OverlayFS` trên Linux (lưu ý `userxattr` cho phép chạy cả trong môi trường rootless userns từ Linux 5.11+):

```bash
mkdir -p /tmp/ovl/{l1,l2,upper,work,merged}
echo "from layer 1" > /tmp/ovl/l1/base.txt
echo "secret v1"    > /tmp/ovl/l1/old.txt
echo "from layer 2" > /tmp/ovl/l2/app.conf

sudo mount -t overlay overlay \
  -o lowerdir=/tmp/ovl/l2:/tmp/ovl/l1,upperdir=/tmp/ovl/upper,workdir=/tmp/ovl/work \
  /tmp/ovl/merged

# Kích hoạt Copy-Up bằng append & kích hoạt Whiteout bằng rm
echo " + modified" >> /tmp/ovl/merged/base.txt
rm /tmp/ovl/merged/old.txt

ls -la /tmp/ovl/upper/
# Kết quả: base.txt nằm hoàn chỉnh trong upper, và old.txt là char device 0, 0 (c--------- 1 root root 0, 0)!
sudo umount /tmp/ovl/merged
```

#### B. Cấu trúc Chuẩn OCI Image Specification (Merkle CAS trên Đĩa & Registry)
Khi quay lại câu hỏi *"Docker/OCI Image lưu trên Registry thực chất là gì?"*, ta thấy sự hội tụ hoàn hảo với kiến trúc Git ở Chương 1: **mỗi OCI Image chính là một cây đối tượng JSON định địa chỉ bằng SHA-256**!

```text
  index.json (Image Index — hỗ trợ đa kiến trúc amd64 / arm64)
     │ digest: sha256:aaa111... (linux/amd64)
     ▼
  Image Manifest JSON (application/vnd.oci.image.manifest.v1+json)
     ├── config: { digest: "sha256:bbb222...", size: 1420 }
     └── layers: [
           { digest: "sha256:ccc333...", mediaType: "...tar+gzip" },  ──▶ l1 (RO)
           { digest: "sha256:ddd444...", mediaType: "...tar+zstd" }   ──▶ l2 (RO)
         ]
          │
          ▼ đối chiếu với Image Config JSON (sha256:bbb222...)
  Image Config JSON
     ├── architecture: "amd64", os: "linux"
     ├── config: { Env: ["PATH=..."], Entrypoint: ["/app"], WorkingDir: "/" }
     └── rootfs: { type: "layers", diff_ids: ["sha256:eee555...", "sha256:fff666..."] }
```

Điểm tinh tế cần nắm rõ là sự khác nhau giữa **`layer.digest`** trong Manifest và **`rootfs.diff_ids`** trong Config:
- **`layer.digest`:** Là SHA-256 của **tệp nén** (`.tar.gz` hoặc `.tar.zst`) dùng để tải và kiểm tra toàn vẹn qua mạng từ Registry.
- **`rootfs.diff_ids`:** Là SHA-256 của **tệp `.tar` ĐÃ GIẢI NÉN** tương ứng từng layer! Lý do: hai máy nén `gzip` và `zstd` tạo ra các gói nén có `layer.digest` khác nhau nhưng khi giải nén ra tarball để đặt vào `OverlayFS lowerdir` phải khớp y hệt `diff_id` định danh nội dung gốc! Trong tarball OCI, các thao tác xóa tệp ở layer trên được chuẩn hóa dưới dạng tệp rỗng mang tiền tố **`.wh.<filename>`** (và `.wh..wh..opq` cho opaque directory) trước khi `containerd` bung ra thành character device `0/0` của `OverlayFS`.

### Lớp 3 — Đánh giá 2026: `metacopy=on`, `Composefs` (`fs-verity`) & Lazy Pulling

Hệ sinh thái lưu trữ container năm 2026 đã giải quyết hai nút thắt lớn của `OverlayFS` truyền thống:
1. **`metacopy=on` & `Native Overlay in UserNS`:** Khi chạy `chown`/`chmod` trên tệp lớn ở `lowerdir` với cờ `metacopy=on`, `OverlayFS` chỉ tạo một inode rỗng chứa metadata mới trên `upperdir` kèm xattr `trusted.overlay.metacopy` trỏ ngược dữ liệu xuống `lowerdir`, **không còn copy-up hàng trăm MB dữ liệu vô ích**! Đồng thời từ Linux 5.11+, rootless container (`Podman` / `Docker Rootless`) chạy trực tiếp native `OverlayFS` trong User Namespace thay cho `fuse-overlayfs` chậm chạp.
2. **`Composefs` (Linux 6.2+ — 2026):** Kết hợp `OverlayFS` + `EROFS` (read-only image metadata) + **`fs-verity`** (cây Merkle băm SHA-256 từng block 4 KB do nhân kiểm tra khi đọc page). Kẻ tấn công dù sửa một byte trên ổ đĩa image ở `lowerdir` cũng bị nhân từ chối đọc với lỗi `EIO`!
3. **Lazy Pulling (`eStargz` / `Nydus` / `AWS SOCI`):** Thay vì phải tải xong 100% tarball 2 GB mới khởi động được container (thời gian pull chiếm 76% tổng thời gian khởi động Pod!), các định dạng ảnh có chỉ mục seekable cho phép gắn `OverlayFS`/`FUSE` khởi động container tức thì và **tải theo yêu cầu (on-demand range fetch)** đúng ~5–10% tệp thực sự được chương trình mở.

---

## 5.2. Mạng Container từ Đầu: `veth` Pairs, Linux `bridge`, ARP/Routing & `nftables` NAT

### Lớp 1 — Bài toán & Trực giác Thực tế

Khi tạo một Network Namespace mới (`CLONE_NEWNET`), container được sinh ra trong sự cô lập hoàn toàn: nó có bảng định tuyến rỗng, không có địa chỉ IP, chỉ có đúng một thiết bị loopback `lo`. Làm thế nào:
1. Container A (`10.88.0.2`) gửi gói tin tới Container B (`10.88.0.3`) trên cùng một máy chủ?
2. Container A truy cập được máy chủ Internet `1.1.1.1:443` dù IP `10.88.0.2` là địa chỉ nội bộ không hợp lệ trên Internet?
3. Người dùng bên ngoài truy cập `http://<IP_Host>:8080` lại chui đúng vào cổng `80` của Container A?

### Lớp 2 — Giải phẫu Đường đi Gói tin: `veth`, Linux `bridge`, ARP & `nftables` NAT

Kiến trúc mạng mặc định của container trên Linux được dựng từ **3 khối xây dựng nhân hoàn toàn thuần túy**:

```text
  ┌──────────────────────────┐             ┌──────────────────────────┐
  │ netns: ctr-A             │             │ netns: ctr-B             │
  │  eth0: 10.88.0.2/24      │             │  eth0: 10.88.0.3/24      │
  │  default via 10.88.0.1   │             │  default via 10.88.0.1   │
  └────────────┬─────────────┘             └────────────┬─────────────┘
               │ (veth pair A)                          │ (veth pair B)
  ═════════════╪════════════════════════════════════════╪═══════════════ (Ranh giới netns)
               ▼                                        ▼
        ┌──────────────┐                         ┌──────────────┐
        │   veth-A-h   │                         │   veth-B-h   │
        └──────┬───────┘                         └──────┬───────┘
               └──────────────┐           ┌─────────────┘
                              ▼           ▼
                    ┌───────────────────────────────┐
                    │ Linux Bridge: cni0 / docker0  │  ◀── Root NetNS (Host)
                    │ IP Gateway: 10.88.0.1/24      │
                    └───────────────┬───────────────┘
                                    │ (L3 ip_forward = 1)
                                    ▼
                    ┌───────────────────────────────┐
                    │ nftables / netfilter NAT:     │
                    │  - POSTROUTING MASQUERADE     │
                    │  - PREROUTING DNAT (8080->80) │
                    │  - conntrack state table      │
                    └───────────────┬───────────────┘
                                    ▼
                          NIC vật lý Host: ens3 (192.168.1.50) ──▶ Internet
```

Hãy lần theo từng micro-giây vận hành của 3 luồng gói tin qua kiến trúc trên:

#### Luồng 1: Giao tiếp giữa Hai Container cùng Bridge (`10.88.0.2` → `10.88.0.3`) — Tầng L2
1. **`veth` pair (Virtual Ethernet Pair):** Luôn được tạo thành một cặp hai đầu nối thẳng nhau (`ip link add veth-a type veth peer name veth-a-h`). Mọi frame Ethernet đi vào đầu này lập tức chui ra ở đầu kia không qua chỉnh sửa. Runtime di chuyển đầu `veth-a` vào `netns` của `ctr-A` (thường đổi tên thành `eth0`, gắn IP `10.88.0.2/24`), còn đầu `veth-a-h` giữ lại ở root netns và cắm vào cổng của **`Linux Bridge cni0`** (`ip link set veth-a-h master cni0`).
2. **ARP & L2 Switching:** Khi `ctr-A` ping `10.88.0.3`, nó kiểm tra subnet `/24` thấy cùng mạng nội bộ nên phát gói **ARP Request** (`Who has 10.88.0.3?`). Frame đi qua `veth-a` → `veth-a-h` → `cni0` phát quảng bá (*flood*) sang `veth-b-h` → `ctr-B` trả về **ARP Reply** kèm địa chỉ MAC của `ctr-B`. `Linux Bridge cni0` học cặp `(MAC_B -> port veth-b-h)` vào bảng MAC nội bộ (**FDB — Forwarding Database**), từ đó toàn bộ các gói tin sau đi thẳng giữa hai cổng bridge ở tầng L2 **không cần đi qua bảng định tuyến L3 hay NAT**!

#### Luồng 2: Container Đi ra Internet (`10.88.0.2` → `1.1.1.1:443`) — IP Forwarding & MASQUERADE SNAT
1. Thấy `1.1.1.1` nằm ngoài subnet `10.88.0.0/24`, `ctr-A` gửi gói tới **Default Gateway `10.88.0.1`** (chính là IP gắn trên giao diện ảo `cni0` ở host!).
2. Nhân Linux trên host nhận gói tại `cni0`. Nhờ tham số sysctl **`net.ipv4.ip_forward = 1`** (mặc định bằng 0 trên Linux nếu không bật!), nhân định tuyến gói từ `cni0` sang giao diện mạng vật lý `ens3` (`192.168.1.50`).
3. Nếu đẩy thẳng gói có địa chỉ nguồn `10.88.0.2` ra mạng ngoài, router Internet sẽ vứt bỏ hoặc không biết đường trả về! Tại hook **`POSTROUTING`** của **`nftables` / `iptables`**, quy tắc **MASQUERADE (Source NAT động)** viết lại **Source IP từ `10.88.0.2` → `192.168.1.50`** (cùng cổng nguồn tạm nếu trùng), đồng thời lưu một bản ghi vào bảng trạng thái **`conntrack`** của nhân Linux. Khi máy chủ `1.1.1.1` gửi phản hồi về `192.168.1.50`, `conntrack` tra ngược bản ghi để tự động đổi Destination IP về lại `10.88.0.2` và đẩy qua `cni0` → `veth-a-h` → `ctr-A`!

#### Luồng 3: Ánh xạ Cổng Vào (`docker run -p 8080:80`) — PREROUTING DNAT
Khi gói tin từ mạng ngoài đi vào cổng `8080` của IP máy chủ `192.168.1.50`:
- Tại hook **`PREROUTING`** (ngay trước bước quyết định định tuyến trong nhân), quy tắc **DNAT (Destination NAT)** khớp `tcp dport 8080` và **viết lại Destination IP:Port thành `10.88.0.2:80`**, rồi ghi nhớ vào `conntrack` để gói trả lời từ container tự động đổi Source IP:Port ngược thành `192.168.1.50:8080`. Sau DNAT, nhân mới tra bảng định tuyến thấy đích `10.88.0.2` nằm ở `cni0` và đẩy xuống `veth-a-h` → `ctr-A`.

Dưới đây là tập lệnh `iproute2` + `nftables` hoàn chỉnh (chạy được trên Linux) dựng nối mạng cho một container thủ công không cần Docker:

```bash
# 1. Tạo Bridge cni0 trên host và kích hoạt IP Forwarding
sudo ip link add cni0 type bridge
sudo ip addr add 10.88.0.1/24 dev cni0
sudo ip link set cni0 up
sudo sysctl -w net.ipv4.ip_forward=1

# 2. Tạo netns ctrA và cặp dây veth
sudo ip netns add ctrA
sudo ip link add veth-a type veth peer name veth-a-h
sudo ip link set veth-a netns ctrA
sudo ip link set veth-a-h master cni0
sudo ip link set veth-a-h up

# 3. Cấu hình bên trong netns ctrA (lưu ý bật 'lo'!)
sudo ip netns exec ctrA ip link set lo up
sudo ip netns exec ctrA ip link set veth-a name eth0
sudo ip netns exec ctrA ip addr add 10.88.0.2/24 dev eth0
sudo ip netns exec ctrA ip link set eth0 up
sudo ip netns exec ctrA ip route add default via 10.88.0.1

# 4. Bật MASQUERADE NAT & Port Mapping 8080 -> 10.88.0.2:80 bằng nftables
WAN_IF=$(ip route show default | awk '/default/ {print $5; exit}')
sudo nft add table ip ctr_nat
sudo nft 'add chain ip ctr_nat postrouting { type nat hook postrouting priority srcnat; policy accept; }'
sudo nft "add rule ip ctr_nat postrouting ip saddr 10.88.0.0/24 oifname \"$WAN_IF\" masquerade"
sudo nft 'add chain ip ctr_nat prerouting { type nat hook prerouting priority dstnat; policy accept; }'
sudo nft 'add rule ip ctr_nat prerouting tcp dport 8080 dnat to 10.88.0.2:80'
```

### Lớp 3 — Đánh giá 2026: `pasta` (Rootless), `Composefs` & Cuộc cách mạng eBPF Cilium

:::modern2026 Hạ tầng Lưu trữ Lớp & Mạng Container Chuẩn 2026 | status=evolved
Hai trụ cột `OverlayFS` và `veth` + `bridge` vẫn là xương sống cho mọi máy chủ phát triển và nút đơn, nhưng môi trường sản xuất năm 2026 đã nâng cấp mạnh ở cả tầng đĩa lẫn tầng mạng:
- **Lưu trữ lớp (`metacopy`, `Composefs` & Lazy Pulling):** Tùy chọn `metacopy=on` tránh sao chép dữ liệu khi `chown`/`chmod` ở tầng dưới; **Composefs** kết hợp `OverlayFS` + `EROFS` + `fs-verity` xác thực Merkle SHA-256 từng page đọc từ đĩa; còn **eStargz / Nydus / AWS SOCI** cho phép khởi động container tức thì bằng tải theo nhu cầu (~5–10% tệp thực dùng).
- **Mạng Rootless & eBPF CNI:** Công cụ **`pasta`** thay thế `slirp4netns` chậm chạp trong Podman/Docker Rootless; còn trên cụm Kubernetes, **Cilium eBPF** gắn trực tiếp vào hook `tc`/`XDP` trên `veth` để định tuyến trong $O(1)$ qua `BPF_MAP_TYPE_HASH`, **bỏ qua hoàn toàn Linux Bridge và chuỗi `iptables`/`nftables` O(N)**, cắt giảm 30%–50% độ trễ mạng.
:::

---

Tới đây, toàn bộ 6 trụ cột của Linux Container — Tiến trình/`clone3`, `pivot_root`, Capabilities/`seccomp`, 8 Namespaces, `cgroups v2`, `OverlayFS` và `veth`/`bridge`/NAT — đã nằm gọn trong tay bạn. Ở chương cuối cùng (**Chương 6**), ta sẽ ghép tất cả lại thành một **Container Runtime tự viết hoàn chỉnh**, mở hộp đen **`runc`/`crun`/`config.json`**, và khép lại bằng bức tranh bảo mật & Git/Container thực chiến năm 2026!
