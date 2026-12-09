# Chương 5: Đường đi Gói tin Nhân Linux — Ring Buffer, `sk_buff`, XDP/eBPF & `nftables`

Mọi tối ưu hóa ở tầng ứng dụng (HTTP/3, gRPC, Connection Pool) hay tầng định tuyến bên ngoài cuối cùng đều phải đi qua một cánh cổng hẹp duy nhất: **Ngăn xếp Mạng của Nhân Linux (Linux Kernel Network Stack)**. Khi card mạng 10 GbE hoặc 100 GbE nhận hàng chục triệu khung Ethernet mỗi giây, chỉ một quyết định thiết kế sai — như để gói DDoS lọt qua giai đoạn cấp phát bộ đệm `sk_buff`, làm tràn bảng trạng thái `nf_conntrack`, hoặc đặt luật lọc tường lửa ở sai móc Netfilter — đủ sức đẩy 100% CPU vào trạng thái bão ngắt mềm (`ksoftirqd` 100%) và đánh sập máy chủ dù băng thông cáp quang vẫn còn trống một nửa.

Lưu ý rằng kiến thức tạo giao diện ảo `veth pair` và cầu nối Linux Bridge cho container đã được trình bày chi tiết trong tài liệu **Git & Containers (`git-linux-containers`, Ch.05)**; chương này sẽ không lặp lại phần dựng lab bridge cơ bản đó mà đi thẳng vào **nội tạng lõi bên trong nhân Linux**: hành trình từng bước từ **DMA Ring Buffer** của card mạng qua **NAPI**, cấu trúc bộ nhớ **`struct sk_buff`**, điểm bứt phá tốc độ dây **XDP / TC eBPF**, và cây móc chặn **`Netfilter / nftables / conntrack`**.

---

## 1. Từ Cáp quang tới Nhân CPU: NIC RX Ring Buffer, DMA & Cơ chế NAPI Poll

### Lớp 1 — Bài toán & Trực giác thực tế

Hãy làm một phép tính tốc độ dây (*Line Rate*) cho một cổng mạng **10 Gbps (10GbE)** khi phải hứng chịu bão gói nhỏ **64 byte** (ví dụ tấn công SYN Flood hoặc lưu lượng DNS/VoIP):
- Mỗi khung Ethernet tối thiểu `64 byte` trên dây thực tế chiếm `64 + 8 (Preamble/SFD) + 12 (Inter-Frame Gap) = 84 byte = 672 bit`.
- Tốc độ gói tối đa trên đường truyền 10 Gbps là:
  $$\text{Max PPS} = \frac{10 \times 10^9\text{ bit/s}}{672\text{ bit/gói}} \approx \mathbf{14{,}88\text{ triệu gói/giây (Mpps)}}$$
- Thời gian tối đa cho phép xử lý **1 gói tin** trước khi gói kế tiếp ập tới là:
  $$T_{\text{budget}} = \frac{1\text{ giây}}{14{,}88 \times 10^6} \approx \mathbf{67{,}2\text{ nano-giây}}$$

Trên một nhân CPU xung nhịp `3.0 GHz` (`0.33 ns/chu kỳ`), **`67,2 ns` tương đương vỏn vẹn ~201 chu kỳ xung nhịp CPU**! Trong khi đó, chỉ riêng một lần **ngắt phần cứng (Hardware Interrupt — HardIRQ)** để lưu thanh ghi, chuyển ngữ cảnh sang trình xử lý ngắt của nhân Linux và trả về đã tiêu tốn hàng trăm chu kỳ CPU. Nếu card mạng cứ nhận 1 gói lại gõ cửa báo ngắt CPU 1 lần ở tốc độ `14,88 Mpps`, CPU sẽ chết cứng trong trạng thái **Interrupt Storm (Bão Ngắt — Receive Livelock)** mà không làm nổi bất kỳ việc gì khác!

### Lớp 2 — Giải phẫu Cơ chế: DMA Ring Buffer, RSS & Vòng lặp NAPI

Nhân Linux và card mạng hiện đại giải quyết bài toán trên bằng sự phối hợp của ba cơ chế phần cứng–phần mềm:

```text
[Card mạng NIC (10GbE/100GbE)]
  ├── 1. RSS Hash (5-tuple) -> Phân phối vào 1 trong K hàng đợi RX Queue (1 nhân CPU / queue)
  ├── 2. DMA Engine ghi thẳng khung Ethernet vào trang RAM đã cấp phát sẵn trong RX Ring Buffer
  └── 3. Bắn 1 HardIRQ duy nhất (nếu NAPI chưa chạy) -> Kích hoạt NET_RX_SOFTIRQ!
          │
          ▼
[CPU Core #i — Vòng lặp NAPI (napi_poll)]
  ├── TẮT HardIRQ trên RX Queue #i (Chuyển từ Interrupt-driven -> Polling!)
  ├── Vòng lặp xử lý TỐI ĐA 'budget' gói (mặc định net.core.netdev_budget = 300, max 64/lần gọi driver)
  │     └── Tại mỗi gói trong RX Ring:
  │           ├── [MÓC XDP]: Chạy NGAY trên DMA buffer trước khi tạo sk_buff!
  │           └── Nếu XDP_PASS -> Cấp phát sk_buff -> GRO gộp gói -> netif_receive_skb()
  └── Nếu hết gói trong Ring -> Bật lại HardIRQ (napi_complete_done)
      Nếu vẫn còn gói và hết budget -> Nhường sang ksoftirqd/i chạy tiếp!
```

Quá trình vận hành cụ thể gồm 4 bước chính xác từng tầng:
1. **Khởi tạo RX Ring Buffer:** Khi driver card mạng (`ixgbe`, `mlx5_core`, `virtio_net`) khởi động, nó cấp phát trước một **mảng vòng mô tả (Ring Buffer)** trong RAM (xem/chỉnh kích thước qua `ethtool -g/-G eth0`, thường `512` đến `4096` ô mô tả *descriptors*), mỗi ô trỏ sẵn tới một vùng nhớ DMA (`4 KB` page hoặc fragment) đã ánh xạ sẵn cho thiết bị phần cứng.
2. **DMA Zero-CPU Copy & RSS (Receive Side Scaling):** Khi gói tin đến cổng quang, chip NIC tự tính hàm băm Toeplitz trên 4-tuple/5-tuple để chọn đúng **RX Queue** gắn với **1 nhân CPU riêng biệt (IRQ Affinity)** nhằm tránh khóa tranh chấp (*lock contention*) giữa các nhân và giữ nóng L1/L2 Cache. Sau đó bộ điều khiển **DMA** trên NIC tự đẩy thẳng các byte khung Ethernet vào trang nhớ RAM tương ứng trong RX Ring mà **không làm phiền CPU**.
3. **NAPI (New API — Interrupt Mitigation):** Chỉ khi RX Ring chuyển từ trạng thái rỗng sang có gói đầu tiên, NIC mới phát một tín hiệu **HardIRQ**. Trình xử lý ngắt cực ngắn chỉ làm đúng hai việc: **tắt ngắt tiếp theo trên queue đó** và đặt cờ chạy **`NET_RX_SOFTIRQ`** (`__napi_schedule`). Nhân Linux lập tức chuyển sang trạng thái **Polling** qua hàm `net_rx_action()` → `driver->poll(napi, 64)`, hút hàng chục/hàng trăm gói liên tiếp trong một lần gọi không bị ngắt làm phiền!
4. **GRO (Generic Receive Offload):** Ngay trước khi đẩy lên tầng TCP/IP, nhân thử gộp nhiều gói TCP liên tiếp thuộc cùng một luồng (ví dụ 10 gói `1500B`) thành **một siêu gói `sk_buff` logic `15 KB`**, giảm `10 lần` chi phí duyệt cây định tuyến, `nftables` và socket phía trên! (Và ở chiều ngược lại là **TSO/GSO**, nhân đẩy siêu gói `64 KB` xuống để NIC tự cắt nhỏ thành các khung `1500B` bằng phần cứng).

### Lớp 3 — Đánh giá 2026 & Trade-offs: Busy Polling, `io_uring` & Bẫy `RX Ring Drop`

Nếu quan sát `ethtool -S eth0` hoặc `ip -s link show eth0` thấy bộ đếm **`rx_dropped`** hoặc **`rx_missed_errors`** tăng dù CPU tổng thể chỉ ở mức 30%, rất có thể **1 nhân CPU** đang hứng quá nhiều lưu lượng (lệch RSS hash, ví dụ từ một đường hầm GRE/WireGuard duy nhất dùng chung 1 5-tuple!) làm **tràn RX Ring** trước khi `napi_poll` kịp hút lên, hoặc giới hạn **`net.core.netdev_max_backlog`** (hàng đợi trung gian trước tầng L3) bị đầy.

Ngược lại, với các hệ thống giao dịch tài chính siêu thấp độ trễ năm 2026 không muốn chờ ngắt `HardIRQ` hay đánh thức `ksoftirqd`, Linux hỗ trợ **`SO_BUSY_POLL`** và **`NAPI threaded/busy-poll`**, cho phép vòng lặp ứng dụng `epoll` tự thăm dò trực tiếp RX Ring của card mạng để cắt giảm độ trễ xuống mức dưới `5 µs`, đánh đổi bằng mức tiêu thụ CPU liên tục trên nhân đó.

---

## 2. Giải phẫu Cấu trúc `struct sk_buff`: Phép thuật Con trỏ Không Sao chép

### Lớp 1 — Bài toán & Trực giác thực tế

Một gói tin đi từ card mạng lên ứng dụng (hoặc từ ứng dụng đi xuống qua đường hầm WireGuard → VLAN → Ethernet → NIC) liên tục phải **bóc vỏ header** ở chiều nhận và **bọc thêm header** ở chiều gửi (14B Ethernet + 20B IPv4 + 8B UDP + 32B WireGuard + ...). Nếu mỗi tầng giao thức trong nhân lại cấp phát một mảng mới rồi gọi `memcpy()` toàn bộ 1.500 byte dữ liệu sang mảng mới đó, hiệu năng mạng của Linux sẽ tụt dốc thảm hại!

Kiến trúc sư nhân Linux thiết kế **`struct sk_buff` (viết tắt là `skb`)** — cấu trúc dữ liệu nặng khoảng **240 byte** đóng vai trò "hồ sơ hộ chiếu" theo sát mọi gói tin xuyên suốt ngăn xếp mạng — để giải quyết bài toán thêm/bớt header hoàn toàn bằng **số học con trỏ trong $O(1)$ không cần `memcpy`**.

### Lớp 2 — Giải phẫu Cơ chế: 4 Con trỏ Vàng, `skb_shared_info` & Thao tác `push/pull`

Hãy nhìn thẳng vào sơ đồ bố cục bộ nhớ của một `struct sk_buff` (tệp `include/linux/skbuff.h` trong mã nguồn nhân Linux):

```text
+-----------------------+
| struct sk_buff (~240B)|  (sk_buff metadata: dev, len, data_len, protocol, _nfct, ...)
|   *head, *data,       |
|   *tail, *end         |
+-----------------------+
    │        │          │                │
    ▼        ▼          ▼                ▼
[ HEADROOM ][  ETH (14B) ][ IPv4 (20B) ][ TCP (20B) ][ Payload ... ][ TAILROOM ][ skb_shared_info (~320B) ]
▲           ▲                                                      ▲            ▲
│           │                                                      │            │
skb->head   skb->data (dịch chuyển bằng skb_push / skb_pull!)      skb->tail    skb->end
```

Bí mật nằm ở **4 con trỏ quản lý vùng đệm dữ liệu tuyến tính (*linear data buffer*)** và phần đuôi mở rộng:
1. **`head` và `end`:** Đóng đinh hai đầu cố định của vùng nhớ RAM đã cấp phát cho dữ liệu gói tin.
   - Khoảng trống từ `head` đến `data` là **Headroom** (thường được driver/nhân chừa sẵn ít nhất `64–256 byte` để các tầng như WireGuard, IP-in-IP hay VLAN có chỗ chèn header vào phía trước mà không phải xin cấp phát lại bộ nhớ!).
   - Khoảng trống từ `tail` đến `end` là **Tailroom** (dùng để chèn thêm **16 byte Auth Tag Poly1305** của WireGuard hoặc padding ở cuối gói!).
2. **`data` và `tail`:** Đóng khung **dữ liệu thực tế hiện hành (`skb->len`)** đang nằm trong gói tin ở tầng giao thức hiện tại!
   - **Bóc vỏ khi gói đi LÊN từ NIC (`skb_pull(skb, len)`):** Khi tầng L2 Ethernet bóc xong header 14 byte để đẩy lên L3 IPv4, nhân chỉ làm đúng phép cộng con trỏ:
     `skb->data += 14; skb->len -= 14;` (0 byte bị sao chép!).
   - **Đóng vỏ khi gói đi XUỐNG từ Socket / WireGuard (`skb_push(skb, len)`):** Khi WireGuard cần chèn thêm `32 byte` tiêu đề Type=4 và `20 byte` IPv4 ngoài + `8 byte` UDP ngoài vào trước gói IP gốc, nhân chỉ trừ ngược con trỏ vào vùng *Headroom*:
     `skb->data -= 60; skb->len += 60;` (vẫn 0 byte payload bị sao chép!).
   - **Thêm dữ liệu vào cuối (`skb_put(skb, len)`):** Dịch `skb->tail += len; skb->len += len;` (ví dụ gắn 16 byte thẻ xác thực Poly1305 vào cuối).
3. **`struct skb_shared_info` (ở ngay sau `skb->end`, ~320 byte):** Nếu gói tin quá lớn (như GRO `64 KB`) hoặc dùng scatter-gather I/O, phần payload không nằm hết trong vùng tuyến tính `[data..tail]` mà nằm rải rác trên tối đa `MAX_SKB_FRAGS` (thường 17) trang nhớ rời trong mảng `frags[]`, cùng với con trỏ `frag_list` và bộ đếm tham chiếu `dataref` phục vụ **Zero-Copy `skb_clone()`** (sao chép chỉ `struct sk_buff` 240 byte cho `tcpdump` hoặc multicast mà dùng chung toàn bộ buffer dữ liệu!).

:::concept Chi phí Ẩn của `alloc_skb()` & Lý do XDP Phải Chạy Trước `sk_buff`
Dù `skb_push`/`skb_pull` nhanh $O(1)$, bản thân việc **khởi tạo và hủy `struct sk_buff` (`alloc_skb` / `kfree_skb`)** vẫn là thao tác cực kỳ đắt đỏ trên đường dẫn nóng của nhân:
- Phải xin cấp phát `~240 byte` từ SLUB/SLAB allocator cho `struct sk_buff` và khởi tạo hàng chục trường (reset về 0, gắn `skb_shared_info` `~320 byte` ở cuối buffer, khởi tạo `atomic_t users = 1`).
- Trên máy chủ 10–100GbE chịu tấn công SYN flood hoặc chuyển tiếp gói L4 đơn giản (chỉ cần đọc 54 byte đầu Ethernet+IP+TCP rồi vứt đi hoặc đẩy ra cổng khác), việc cấp phát và điền sạch gần **560 byte siêu dữ liệu `sk_buff`** rồi ngay lập tức gọi `kfree_skb()` xóa bỏ nó đốt tới **180–250 chu kỳ CPU mỗi gói** — vượt quá toàn bộ ngân sách `67,2 ns` (`~201 chu kỳ`) của đường truyền 10GbE 64B!
:::

---

## 3. Cuộc cách mạng eBPF trong Nhân: XDP (Trước `sk_buff`) vs TC Hook

### Lớp 1 — Bài toán & Trực giác thực tế

Nếu một gói tin độc hại chuẩn bị bị tường lửa từ chối (*drop*), hoặc một bộ cân bằng tải L4 DSR chỉ cần bọc IP-in-IP rồi đá gói tin ra ngay khỏi card mạng, tại sao ta phải tốn công tạo cấu trúc `sk_buff`, chạy qua hàm giải mã L3/L4 của nhân và làm phiền Netfilter? Lý tưởng nhất là được **nhúng một đoạn mã an toàn chạy ngay bên trong vòng lặp `napi_poll` của driver NIC trên khung DMA thô trước khi `sk_buff` ra đời**!

Trước năm 2016, muốn làm điều này kỹ sư phải vứt bỏ toàn bộ ngăn xếp mạng Linux để dùng **DPDK** (chiếm độc quyền card mạng ở user-space, đốt 100% nhân CPU, mất hết công cụ Linux như `ip`, `ss`, `tcpdump`). **XDP (eXpress Data Path)** và **TC (Traffic Control) eBPF** ra đời để mang sức mạnh xử lý gói tin ở tốc độ dây vào thẳng nhân Linux tiêu chuẩn mà không đánh mất hệ sinh thái công cụ Linux.

### Lớp 2 — Giải phẫu Cơ chế: XDP (`struct xdp_md`) vs TC eBPF (`struct __sk_buff`)

```text
[DMA RX Ring Buffer (Raw Ethernet Frame + 256B XDP_PACKET_HEADROOM)]
       │
       ▼  (napi_poll trong NIC Driver — TRƯỚC KHI TẠO sk_buff!)
┌────────────────────────────────────────────────────────────────────┐
│  [1. XDP HOOK (Driver Mode / Native)]  Đầu vào: struct xdp_md      │
│    ├── XDP_DROP     ──▶ Hủy ngay tại RX Ring (~45 cycles / 66 Mpps)│
│    ├── XDP_TX       ──▶ Sửa gói & bắn ngược ra đúng NIC (L4 DSR!) │
│    ├── XDP_REDIRECT ──▶ Đẩy sang NIC khác, CPU khác, hoặc AF_XDP   │
│    └── XDP_PASS     ──▶ Cho đi tiếp lên nhân Linux                 │
└──────────────────────────────────┬─────────────────────────────────┘
                                   │ (Chỉ các gói XDP_PASS mới tới đây!)
                                   ▼
                     [ Cấp phát struct sk_buff (~240B) + GRO ]
                                   │
                                   ▼
┌────────────────────────────────────────────────────────────────────┐
│  [2. TC / TCX EBPF INGRESS HOOK]       Đầu vào: struct __sk_buff   │
│    (Có đủ skb metadata, hỗ trợ cả Ingress LẪN Egress & veth Pod!) │
└──────────────────────────────────┬─────────────────────────────────┘
                                   │
                                   ▼
            [3. Netfilter / nftables Hooks & Routing L3 (Phần 4)]
```

Hãy quan sát hai móc eBPF quan trọng này qua lăng kính cấu trúc dữ liệu và chương trình C thực tế:
1. **XDP (`SEC("xdp")`) — Làm việc trên `struct xdp_md` siêu nhẹ:**
   `struct xdp_md` chỉ vỏn vẹn 5 con trỏ 32-bit (`data`, `data_meta`, `data_end`, `ingress_ifindex`, `rx_queue_index`). Chương trình eBPF thậm chí có thể dùng helper `bpf_xdp_adjust_head(ctx, -20)` để dịch ngược con trỏ `data` vào vùng `256B XDP_PACKET_HEADROOM` nhằm bọc header IP-in-IP cho L4 DSR mà vẫn chưa hề tạo `sk_buff`!
   Lưu ý cực kỳ quan trọng: **Trình kiểm chứng nhân eBPF (Kernel Verifier)** bắt buộc bạn phải viết lệnh kiểm tra biên bộ nhớ tường minh (`if ((void *)(iph + 1) > data_end) return XDP_PASS;`) trước mọi lần giải tham chiếu con trỏ, nếu không nhân Linux từ chối nạp chương trình để đảm bảo không bao giờ xảy ra lỗi tràn bộ đệm trong Ring 0!

Dưới đây là mã nguồn C eBPF XDP hoàn chỉnh tự động kiểm tra bảng tra cứu `BPF_MAP_TYPE_HASH` để **drop tức thì ở tốc độ dây** mọi gói TCP `SYN` đến từ danh sách IP tấn công:

```c
#include <linux/bpf.h>
#include <linux/if_ether.h>
#include <linux/ip.h>
#include <linux/tcp.h>
#include <bpf/bpf_helpers.h>
#include <bpf/bpf_endian.h>

struct {
    __uint(type, BPF_MAP_TYPE_HASH);
    __uint(max_entries, 65536);
    __type(key, __u32);    // IPv4 source address (network byte order)
    __type(value, __u64);  // Dropped packet counter
} syn_blocklist SEC(".maps");

SEC("xdp")
int xdp_syn_ddos_drop(struct xdp_md *ctx) {
    void *data_end = (void *)(long)ctx->data_end;
    void *data     = (void *)(long)ctx->data;

    // 1. Kiểm tra biên Ethernet header (14B) — Bắt buộc để qua eBPF Verifier!
    struct ethhdr *eth = data;
    if ((void *)(eth + 1) > data_end)
        return XDP_PASS;
    if (eth->h_proto != bpf_htons(ETH_P_IP))
        return XDP_PASS;

    // 2. Kiểm tra biên IPv4 header tối thiểu + IHL thực tế
    struct iphdr *iph = (void *)(eth + 1);
    if ((void *)(iph + 1) > data_end)
        return XDP_PASS;
    if (iph->protocol != IPPROTO_TCP)
        return XDP_PASS;
    __u32 ip_hdr_len = iph->ihl * 4;
    if (ip_hdr_len < sizeof(*iph) || (void *)iph + ip_hdr_len > data_end)
        return XDP_PASS;

    // 3. Kiểm tra TCP SYN (SYN=1, ACK=0) & tra cứu BPF Map O(1)
    struct tcphdr *tcph = (void *)iph + ip_hdr_len;
    if ((void *)(tcph + 1) > data_end)
        return XDP_PASS;

    if (tcph->syn && !tcph->ack) {
        __u32 src_ip = iph->saddr;
        __u64 *cnt = bpf_map_lookup_elem(&syn_blocklist, &src_ip);
        if (cnt) {
            __sync_fetch_and_add(cnt, 1);
            return XDP_DROP; // Rớt gói ngay trong driver RX Ring, 0 byte sk_buff!
        }
    }
    return XDP_PASS;
}
char _license[] SEC("license") = "GPL";
```

2. **TC / TCX eBPF (`SEC("tc")`) — Làm việc trên `struct __sk_buff`:**
   XDP có một giới hạn tự nhiên: nó **chỉ chạy ở chiều Ingress** (khi NIC nhận gói vào), hoàn toàn không nhìn thấy gói đi ra từ socket cục bộ của máy chủ (*Egress*). Ngược lại, **TC eBPF** chạy ở **cả hai chiều Ingress lẫn Egress** (nhờ nằm sau bước tạo `sk_buff` trên NIC vật lý hoặc giao diện ảo `veth` của Pod!). Nhờ có đầy đủ `sk_buff` (biết được `mark`, `priority`, `hash`, `cgroup_id`), TC eBPF (và phiên bản kế nhiệm **TCX** dùng `bpf_link` an toàn từ Linux 6.6+) là công cụ lý tưởng cho **Cilium CNI** chỉnh sửa đường đi gói tin container mà bỏ qua hoàn toàn tầng Netfilter/`iptables` bên dưới!

| Tiêu chí So sánh | XDP (Native Driver Mode) | TC / TCX eBPF |
| :--- | :--- | :--- |
| **Thời điểm chạy** | Ngay trong `napi_poll`, **TRƯỚC `alloc_skb()`** | **SAU `alloc_skb()`**, trước Netfilter |
| **Chiều hỗ trợ** | **Chỉ Ingress** (và `XDP_TX`/`XDP_REDIRECT`) | **Cả Ingress lẫn Egress** |
| **Thông lượng trên 1 nhân** | Cực cao (~20–66 Mpps drop, ~10–25 Mpps forward) | Cao (~5–12 Mpps, chịu chi phí `sk_buff`) |
| **Truy cập Metadata** | Hạn chế (chỉ raw bytes + headroom + interface index) | Đầy đủ (`skb->mark`, socket/cgroup info, GSO/GRO) |
| **Ứng dụng điển hình** | Chống DDoS (`XDP_DROP`), L4 LB DSR (`XDP_TX`), `AF_XDP` | CNI Container Routing (Cilium), QoS Shaping, Egress NAT |

---

## 4. Netfilter 5 Hooks, `nftables` Bytecode & Bẫy Tràn Bảng `conntrack`

### Lớp 1 — Bài toán & Trực giác thực tế

Khi gói tin vượt qua XDP (`XDP_PASS`) và TC eBPF để đi vào đường dẫn IPv4/IPv6 chính thống của nhân Linux, nó bước vào **Netfilter** — hệ thống khung sườn chịu trách nhiệm làm tường lửa trạng thái (*Stateful Firewall*), định tuyến mạng ẩn (**NAT / MASQUERADE / DNAT**) và chỉnh sửa gói tin. Nhưng từ đây nảy sinh hai bài toán lớn trong vận hành thực tế: sự chuyển đổi từ **`iptables`** cũ sang **`nftables`**, và căn bệnh "thầm lặng đánh sập cả cụm máy chủ" mang tên **tràn bảng trạng thái `nf_conntrack`**.

### Lớp 2 — Giải phẫu Cơ chế: 5 Điểm Móc Netfilter, Kiến trúc `nftables` & `nf_conntrack`

Mọi gói tin chạy qua tầng L3 của nhân Linux đều đi qua tối đa **5 điểm móc (Hooks)** cố định của Netfilter, kết hợp với hàm **Routing Decision** (quyết định gói đi vào máy chủ hay đi qua máy chủ sang card mạng khác):

```text
                       [Gói từ XDP / TC Ingress đi vào]
                                      │
                                      ▼
                        (1) NF_INET_PRE_ROUTING (DNAT!)
                                      │
                                      ▼
                        [ === ROUTING DECISION === ]
                         /                        \
            (Đích là IP của Host)          (Đích là IP bên ngoài / Container)
                       /                            \
                      ▼                              ▼
         (2) NF_INET_LOCAL_IN (INPUT)      (3) NF_INET_FORWARD
                      │                              │
                      ▼                              │
          [ Socket Layer / App ]                     │
                      │                              │
                      ▼                              │
            [ ROUTING DECISION ]                     │
                      │                              │
                      ▼                              │
         (4) NF_INET_LOCAL_OUT (OUTPUT)              │
                      \                              /
                       \                            /
                        ▼                          ▼
                       (5) NF_INET_POST_ROUTING (SNAT / MASQUERADE!)
                                      │
                                      ▼
                            [ TC Egress -> NIC TX Ring ]
```

Hãy nắm vững **2 sự nâng cấp cốt lõi** từ `iptables` sang **`nftables`** và **cái bẫy của `conntrack`**:
1. **`nftables` thay thế `iptables`:**
   - Trong `iptables` cổ điển, mỗi giao thức phải chạy một daemon/bảng tách rời (`iptables` cho IPv4, `ip6tables` cho IPv6, `arptables`, `ebtables`), các chuỗi luật được biên dịch thành một mảng tuyến tính khổng lồ: muốn thêm 1 luật phải **khóa toàn bộ bảng, sao chép lại toàn bộ tập luật từ nhân lên user-space rồi ghi đè nguyên cục xuống lại nhân**! Khi Kubernetes sinh `10.000` Service, cập nhật 1 luật làm kẹt CPU nhiều giây và độ trễ tra cứu là **$O(N)$ tuyến tính**!
   - **`nftables`** dùng một **máy ảo thanh ghi gọn nhẹ (Netfilter Register VM)** trong nhân: nhiều điều kiện (IP nguồn + dải cổng + giao diện) biên dịch thành **một luật bytecode duy nhất**; hỗ trợ bảng hợp nhất `inet` dùng chung IPv4/IPv6; cho phép cập nhật nguyên tử từng luật không khóa cả bảng; và đặc biệt dùng **`Set` / `Map` dựa trên bảng băm (*rhashtable*) hoặc cây khoảng (*rbtree*)**, hạ độ phức tạp khớp hàng chục nghìn IP/port xuống **$O(1)$**!
2. **Bẫy Tràn Bảng `nf_conntrack` (`nf_conntrack: table full, dropping packet`):**
   - Để làm được Stateful Firewall (`ct state established,related accept`) hoặc bất kỳ phép NAT nào (`SNAT`/`DNAT`/`MASQUERADE`), Netfilter phải theo dõi trạng thái mỗi kết nối 5-tuple trong một bảng băm toàn cục trong nhân gọi là **`nf_conntrack`**.
   - Mỗi bản ghi `struct nf_conn` nặng khoảng **300–350 byte** RAM nhân không thể swap ra đĩa và có trần cứng **`net.netfilter.nf_conntrack_max`** (mặc định thường là `65.536` hoặc `262.144`).
   - Khi hệ thống chịu bão **SYN Flood giả IP** hoặc mở hàng trăm nghìn kết nối UDP/TCP ngắn hạn (như máy chủ DNS hoặc Reverse Proxy L7), mỗi gói SYN tạo ngay một bản ghi trạng thái `SYN_RECV` sống hàng chục giây trong `nf_conntrack`. Chỉ trong `1–2 giây`, bảng `nf_conntrack` chạm ngưỡng `max`! Từ khoảnh khắc đó, **mọi gói tin kết nối MỚI hợp pháp của người dùng đều bị nhân Linux vứt bỏ thẳng tay không thương tiếc** — trong khi CPU vẫn thấp và RAM trống vẫn còn hàng chục gigabyte!

### Lớp 3 — Đánh giá 2026 & Trade-offs: Vô hiệu hóa `conntrack` bằng `notrack` & Tăng tốc Tầng dưới

Với các máy chủ biên chịu tải lớn (như DNS server, L4 LB DSR hoặc máy chủ Web sau Load Balancer đã có stateful firewall bảo vệ ở ngoài) trong năm **2026**, kỹ sư hệ thống áp dụng nguyên tắc vàng: **không chạy `nf_conntrack` ở những nơi không thực sự cần NAT hoặc trạng thái!**
Bạn có thể dùng hook **`raw` (ưu tiên `-300`, chạy ngay trước `conntrack` ở priority `-200`)** trong `nftables` để gắn nhãn **`notrack`**, bỏ qua hoàn toàn bảng `conntrack` cho lưu lượng lớn:

```text
table inet raw_bypass {
    chain prerouting {
        type filter hook prerouting priority raw; policy accept;
        # Lưu lượng DNS (UDP/53) và HTTP/HTTPS (TCP 80,443) tới VIP không cần qua conntrack!
        udp dport 53 notrack
        tcp dport { 80, 443 } notrack
    }
    chain output {
        type filter hook output priority raw; policy accept;
        udp sport 53 notrack
        tcp sport { 80, 443 } notrack
    }
}
```

:::modern2026 So sánh Ngân sách Chu kỳ CPU: XDP Drop vs `nftables` + `conntrack` năm 2026 | status=evolved
Phép đo thực nghiệm trên đường truyền **10GbE ở tốc độ dây (14,88 Mpps · 64B · giới hạn 67,2 ns/gói tại 3.0 GHz)** giải thích dứt điểm lộ trình kiến trúc nhân mạng Linux năm **2026**:
- **Đường đi Cổ điển (`NAPI` → `alloc_skb` → `nf_conntrack_in` → `nft_do_chain`):** Tiêu tốn tổng cộng **`~703 chu kỳ CPU` (`~234,3 ns/gói`)** — chậm gấp **3,49 lần** ngân sách `67,2 ns`, dẫn tới tràn RX Ring và sập mạng dưới DDoS quy mô trung bình.
- **Đường đi eBPF/XDP (`NAPI` → `XDP` Hash Lookup → `XDP_DROP`):** Chỉ tốn **`~45 chu kỳ CPU` (`~15,0 ns/gói`)** trên mỗi nhân — đạt tới **66,7 Mpps/core**, thừa sức hấp thụ bão gói ở tốc độ dây với tỷ lệ mất gói sạch bằng `0%`.
Do đó trong năm **2026**, `nftables` giữ vai trò quản trị tường lửa/NAT rõ ràng, dễ kiểm soát ở mức tải vừa và nhỏ hoặc chạy ở nút biên có bảo vệ `notrack`; còn mọi bài toán chống DDoS tầng thấp, chuyển tiếp L4 DSR (Katran) và điều phối cụm container lớn (Cilium) đều đã di chuyển xuống tầng **XDP và TC/TCX eBPF**!
:::

---

Chúng ta đã đi hết đường ống xử lý từ ngoài Internet vào tận từng con trỏ `skb->data` bên trong nhân Linux. Ở **Chương 6** — chương khép lại cuốn sách — bạn sẽ cầm trên tay bộ dụng cụ chẩn đoán hệ thống thực chiến (`tcpdump`, `ss`, `mtr`, `bpftool`) và chứng kiến cách **Cilium eBPF Service Mesh**, **`SO_REUSEPORT`** và **`AF_XDP`** ghép nối toàn bộ kiến trúc này thành hạ tầng sản xuất tiêu chuẩn của năm 2026.
