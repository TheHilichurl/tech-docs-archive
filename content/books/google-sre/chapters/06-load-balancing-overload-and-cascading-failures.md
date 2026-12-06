# Chương 6: Cân bằng Tải Đa tầng, Chống Quá tải & Ngăn chặn Sụp đổ Dây chuyền (Cascading Failures)

> *"Nếu lần đầu chưa thành công, hãy lùi theo hàm mũ (exponential backoff)."* — Dan Sandler  
> *"Tại sao mọi người lúc nào cũng quên phải thêm một chút nhiễu ngẫu nhiên (jitter)?"* — Ade Oshineye

Ở quy mô hàng chục triệu truy vấn mỗi giây, ngay cả một siêu máy tính mạnh vô hạn cũng bất lực trước hai rào cản vật lý bất biến: **tốc độ ánh sáng trong cáp quang** (quyết định độ trễ khứ hồi RTT theo khoảng cách địa lý) và **điểm lỗi đơn (Single Point of Failure)**. Do đó, kiến trúc sản xuất hiện đại bắt buộc phải phân tán lưu lượng xuyên suốt nhiều lớp từ rìa Internet vào tới từng tiến trình backend trong trung tâm dữ liệu. Tuy nhiên, chính các cơ chế cân bằng tải, hàng đợi và thử lại (retry) nếu thiết kế thiếu kỷ luật lại trở thành "máy khuếch đại phản hồi dương", biến một trục trặc cục bộ nhỏ thành **sụp đổ dây chuyền toàn cầu (Global Cascading Failure)**.

Chương 6 tổng hợp và giải phẫu bốn chương kỹ thuật hệ thống đỉnh cao của sách Google SRE (Chương 19–22): từ **Cân bằng tải Frontend (DNS/Anycast/Maglev ECMP)**, **Cân bằng tải trong Datacenter (Deterministic Subsetting & Weighted Round Robin)**, **Cơ chế Chống Quá tải theo Mức độ Trọng yếu & Adaptive Throttling**, cho tới **Nghệ thuật Triệt tiêu Sụp đổ Dây chuyền**.

---

## 6.1. Cân bằng Tải Frontend: DNS, Anycast, VIP & Kiến trúc Maglev ECMP

Lưu lượng từ trình duyệt hay ứng dụng di động phải vượt qua **hai tầng cân bằng tải Frontend** trước khi chạm tới máy chủ ứng dụng (như Google Frontend — GFE): tầng định tuyến toàn cầu bằng **DNS** và tầng phân phối gói tin ở địa chỉ **VIP (Virtual IP)** bằng bộ cân bằng tải mạng phần mềm (**Maglev**).

```text
[ Người dùng cuối ]
        |
        | 1. Truy vấn DNS (kèm EDNS0 Client Subnet)
        v
[ Recursive DNS Resolver (ISP / 8.8.8.8) ] --(Cache theo TTL)--> [ Authoritative DNS Anycast ]
        |                                                        (Tích hợp trạng thái tải/năng lực DC)
        | 2. Trả về VIP gần nhất còn dư năng lực
        v
[ Internet / BGP Anycast ] ---> [ Edge Router (ECMP Hash 5-tuple) ]
                                     /          |          \
                                    v           v           v
                            [ Maglev #1 ]  [ Maglev #2 ]  [ Maglev #3 ]   <-- Network LB (VIP)
                            (Consistent Hashing + Connection Tracking)
                                    |
                                    | 3. Đóng gói IP + GRE Encapsulation (+24 bytes)
                                    v
                            [ GFE / Backend Pool ] ===(Direct Server Return)===> [ Người dùng ]
```

*Hình 6.1: Luồng cân bằng tải Frontend đa tầng từ DNS + EDNS0 qua BGP Anycast/ECMP, Maglev Consistent Hashing và đóng gói GRE.*

### Tầng 1: Cân bằng tải bằng DNS và Ba cạm bẫy của "Người trung gian"

DNS là lớp cân bằng tải sớm nhất trước cả khi kết nối TCP được thiết lập. Tuy nhiên, người dùng cuối hiếm khi nói chuyện trực tiếp với máy chủ tên miền thẩm quyền (Authoritative Nameserver) mà đi qua **Recursive DNS Resolver** của nhà mạng (ISP). Điều này tạo ra ba thách thức kinh điển:

1. **Định vị sai địa lý do Recursive Resolution**: Máy chủ thẩm quyền chỉ thấy IP của Resolver (có thể đặt tại trụ sở ISP cách người dùng hàng nghìn km) thay vì IP người dùng. Giải pháp là sử dụng phần mở rộng **EDNS0 Client Subnet (ECS)** để Resolver đính kèm tiền tố mạng của người dùng cuối vào truy vấn DNS, kết hợp với **BGP Anycast** cho chính các máy chủ DNS thẩm quyền.
2. **Ước lượng bán kính ảnh hưởng và Bộ đệm TTL**: Một phản hồi DNS có thể phục vụ 1 người dùng hoặc hàng triệu người dùng phía sau một ISP lớn, và Authoritative Nameserver **không thể xóa bộ đệm (flush cache)** của Resolver. Do đó, Google phải duy trì bản đồ định lượng quy mô từng Resolver, tích hợp trực tiếp máy chủ DNS với hệ thống điều phối năng lực toàn cầu (Global Traffic Controller) để không bao giờ đẩy lưu lượng vào trung tâm dữ liệu đang cạn tài nguyên hoặc lỗi mạng, đồng thời đặt **TTL thấp** (thường 30–300 giây, dù vẫn phải dự phòng các Resolver phớt lờ TTL).
3. **Giới hạn 512 byte (RFC 1035)**: Một gói phản hồi DNS qua UDP truyền thống chỉ chứa được số lượng bản ghi A/AAAA rất hạn chế (vài đến hơn chục IP), hoàn toàn không đủ để liệt kê hàng nghìn máy chủ backend — buộc phải đi kèm tầng thứ hai là **VIP**.

### Tầng 2: Cân bằng tải VIP — Maglev, ECMP, Consistent Hashing và Đóng gói GRE

Từ góc nhìn người dùng, mỗi **VIP** chỉ là một địa chỉ IP bình thường, nhưng phía sau nó là cả một cụm bộ định tuyến BGP sử dụng **ECMP (Equal-Cost Multi-Path)** chia gói tin theo hàm băm 5-tuple tới một dàn máy chủ cân bằng tải phần mềm **Maglev** chạy trên phần cứng phổ thông.

- **Tại sao `hash(packet) mod N` thất bại thảm hại?** Nếu dùng hàm chia dư theo số lượng backend $N$, chỉ cần 1 trong $N$ máy chủ gặp sự cố ($N \to N - 1$), gần như **toàn bộ** kết nối TCP đang mở sẽ bị băm lệch sang máy chủ khác và bị ngắt đột ngột (TCP RST)!
- **Consistent Hashing kết hợp Connection Tracking**: Maglev duy trì bảng theo dõi kết nối nội bộ để giữ nguyên đích đến cho các kết nối đang sống, đồng thời sử dụng **Bảng băm nhất quán Maglev (Maglev Consistent Hashing)** làm nền tảng (và làm cơ chế dự phòng phi trạng thái khi bảng theo dõi bị quá tải dưới tấn công DDoS). Khi một backend bị loại bỏ, chỉ khoảng $1/N$ số kết nối bị ảnh hưởng thay vì gần $100\%$.
- **Chuyển tiếp gói tin: NAT vs. L2 DSR vs. IP+GRE Encapsulation**:
  - *NAT truyền thống* buộc LB phải lưu trạng thái toàn bộ kết nối và gánh cả luồng phản hồi (vốn lớn gấp nhiều lần luồng yêu cầu HTTP).
  - *Direct Server Return (DSR) ở Tầng 2* chỉ sửa địa chỉ MAC đích để backend trả lời thẳng về người dùng, nhưng đòi hỏi LB và mọi backend phải nằm chung một miền quảng bá (L2 broadcast domain) — không thể mở rộng ở quy mô datacenter lớn.
  - *Giải pháp của Google (Maglev)* là **đóng gói gói tin bằng IP+GRE (Generic Routing Encapsulation)**: LB bọc gói tin gốc vào một vỏ IP+GRE hướng tới IP backend, backend bóc vỏ và xử lý như nhận trực tiếp trên giao diện VIP rồi trả lời thẳng về client (L3 DSR). Cái giá phải trả là phần tiêu đề tăng thêm **24 byte (với IPv4+GRE)**, đòi hỏi hạ tầng mạng nội bộ cấu hình **MTU lớn (Jumbo Frames)** để tránh phân mảnh gói tin (fragmentation).

---

## 6.2. Cân bằng Tải trong Datacenter: Lame Duck, Deterministic Subsetting & Weighted Round Robin

Khi yêu cầu đã đi vào trong trung tâm dữ liệu, bài toán chuyển từ tối ưu độ trễ địa lý sang **tối ưu hóa mức độ sử dụng tài nguyên đồng đều** giữa hàng trăm đến hàng nghìn tiến trình backend (*backend tasks*).

### Toán học về Năng lực Lãng phí do Mất cân bằng Tải

Gọi $\text{CPU}[i]$ là mức tiêu thụ CPU của tiến trình backend thứ $i$ (với $i = 0, \dots, M-1$) và giả sử tiến trình $0$ là tiến trình chịu tải cao nhất ($\text{CPU}[0] = \max_i \text{CPU}[i]$). Bộ cân bằng tải toàn cục bắt buộc phải dừng bơm thêm lưu lượng vào cụm ngay khi $\text{CPU}[0]$ chạm trần an toàn — nếu không, tiến trình $0$ sẽ sập và kích hoạt dây chuyền. Tổng năng lực tính toán đã đặt chỗ nhưng bị **lãng phí (wasted capacity)** là:

$$\text{CPU}_{\text{wasted}} = \sum_{i=0}^{M-1} \left( \text{CPU}[0] - \text{CPU}[i] \right)$$

Nếu chính sách cân bằng tải kém khiến độ trải tải giữa máy rảnh nhất và máy bận nhất chênh lệch $2\times$, bạn có thể đặt chỗ $1.000$ lõi CPU nhưng thực tế chỉ khai thác được khoảng $650$–$700$ lõi!

### Quản lý Sức khỏe Tiến trình: Trạng thái "Vịt Què" (Lame Duck State)

Một cơ chế kiểm soát luồng thô sơ (giới hạn số yêu cầu đang chạy — ví dụ 100 RPC/kết nối) dễ gây phản tác dụng với các yêu cầu chạy lâu. Thay vào đó, Google chuẩn hóa ba trạng thái backend từ góc nhìn client: *Healthy*, *Refusing connections* và **Lame Duck** (tiến trình vẫn đang lắng nghe cổng và xử lý nốt các yêu cầu đang dở dang, nhưng phát tín hiệu chủ động yêu cầu mọi client — cả client TCP đang hoạt động lẫn client không hoạt động qua UDP health check — ngừng gửi yêu cầu mới trong vòng 1–2 RTT).

Quy trình tắt máy không lỗi (graceful shutdown) diễn ra theo chuỗi: nhận `SIGTERM` → chuyển sang **Lame Duck** → hoàn tất các yêu cầu đang bay (in-flight) về `0` → thoát sạch sau khoảng chờ cấu hình (thường **10s đến 150s**). Tương tự, tiến trình Java mới khởi động có thể giữ trạng thái Lame Duck để làm nóng JIT compiler và bộ đệm trước khi nhận lưu lượng thật.

### Giới hạn Kết nối bằng Deterministic Subsetting

Khi một dịch vụ có $1.000$ client và $1.000$ backend, mô hình kết nối đầy đủ (*full mesh*) sinh ra $1.000.000$ kết nối TCP dài hạn, ngốn khổng lồ bộ nhớ kernel và CPU kiểm tra sức khỏe. Giải pháp là **Subsetting**: mỗi client chỉ kết nối tới một tập con gồm $S$ backend (thường $S \in [20, 100]$).

Tuy nhiên, **Random Subsetting** (mỗi client tự xáo trộn ngẫu nhiên danh sách backend rồi lấy $S$ phần tử đầu) gây phân phối tải cực kỳ méo mó: với 300 client, 300 backend và tập con $10\%$ ($S = 30$), backend rảnh nhất chỉ nhận **50%** số kết nối trung bình (15 kết nối) trong khi backend bận nhất phải gánh tới **150%** (45 kết nối)!

Google giải quyết triệt để bài toán này bằng **Deterministic Subsetting**: chia các client thành các "vòng" (*rounds*), mỗi vòng gồm $\text{subset\_count} = \lfloor N_{\text{backends}} / S \rfloor$ client liên tiếp dùng chung một hạt giống xáo trộn `round`, sao cho trong mỗi vòng, **mỗi backend được gán cho đúng 1 client duy nhất**; còn các vòng khác nhau dùng hạt giống khác nhau để nếu 1 backend chết, tải của nó được tản đều lên toàn cụm chứ không dồn cục bộ vào cùng một nhóm nhỏ.

```python
import random
from typing import List

def deterministic_subset(backends: List[str], client_id: int, subset_size: int) -> List[str]:
    """
    Thuật toán Deterministic Subsetting chuẩn Google SRE (Chương 20).
    Bảo đảm độ lệch số kết nối giữa backend nhiều nhất và ít nhất <= 1.
    """
    subset_count = len(backends) // subset_size
    if subset_count == 0:
        return list(backends)

    # Nhóm client vào các 'round'; mỗi round dùng một seed xáo trộn riêng biệt
    round_id = client_id // subset_count
    shuffled = list(backends)
    rng = random.Random(round_id)
    rng.shuffle(shuffled)

    # Trong cùng một round, các client nhận các lát cắt hoàn toàn rời nhau
    subset_id = client_id % subset_count
    start = subset_id * subset_size
    return shuffled[start : start + subset_size]
```

### Tiến hóa Chính sách Chọn Backend: Từ Round Robin đến Weighted Round Robin

| Chính sách cân bằng tải | Cơ chế quyết định ở Client | Điểm yếu chí mạng ở quy mô lớn |
| :--- | :--- | :--- |
| **Simple Round Robin** | Gửi xoay vòng đều tới các backend khỏe trong subset. | Chênh lệch CPU lên tới **$2\times$** do: chi phí truy vấn chênh $1.000\times$, phần cứng không đồng nhất (khác thế hệ CPU), *hàng xóm thù địch* (noisy neighbor giảm 20% hiệu năng) và tải JIT khi mới restart. |
| **Least-Loaded Round Robin** | Chọn xoay vòng trong nhóm backend có số yêu cầu đang bay (in-flight) từ chính client đó nhỏ nhất. | Dễ dính bẫy **Traffic Sinkholing** (backend hỏng trả lỗi 500 cực nhanh trong 0.5ms nên in-flight luôn bằng 0 và hút sạch lưu lượng!). Hơn nữa, đếm in-flight không phản ánh chi phí CPU của tác vụ chờ I/O và client không thấy tải từ các client khác. |
| **Weighted Round Robin (WRR)** | Mỗi phản hồi RPC/health-check từ backend đính kèm **báo cáo tải thực tế** (CPU utilization, QPS, tỷ lệ lỗi). Client liên tục tính điểm năng lực (*capability score*) và phân phối tỷ lệ thuận, phạt mạnh các backend sinh lỗi. | Khắc phục đồng thời chênh lệch phần cứng, noisy neighbor, chi phí truy vấn và sinkholing; kéo sát khoảng cách CPU giữa backend bận nhất và rảnh nhất xuống cực nhỏ. |

:::concept Bẫy "Hố đen Lưu lượng" (Traffic Sinkholing) và Tầm quan trọng của Phản hồi Tải Chủ động
Trong các thuật toán chọn đích dựa trên độ trễ nhỏ nhất (Least Latency) hoặc số kết nối mở ít nhất (Least Connections / Least-Loaded RR), tồn tại một kịch bản tự sát nổi tiếng: một máy chủ backend bị lỗi cấu hình hoặc mất kết nối DB nên lập tức từ chối mọi yêu cầu bằng `HTTP 503` chỉ trong **0.2 ms**, trong khi các máy chủ khỏe mạnh mất **40 ms** để xử lý thật.

Do phản hồi nhanh gấp $200\times$, số yêu cầu đang chờ trên máy chủ lỗi gần như luôn bằng `0`. Bộ cân bằng tải ngây thơ tưởng rằng máy chủ này "siêu nhanh và rảnh rỗi", liền đổ dồn phần lớn lưu lượng toàn cụm vào đúng máy chủ đang chết — biến một lỗi đơn lẻ trên 1% hạm đội thành sự cố mất 50–80% lưu lượng! Cách phòng thủ chuẩn mực gồm hai lớp: **(1) Tính các lỗi gần nhất như yêu cầu đang chạy (error penalty)** hoặc cô lập chủ động (**Outlier Detection**), và **(2) chuyển sang Weighted Round Robin** dựa trên tỷ lệ thành công trên đơn vị chi phí CPU thực tế.
:::

---

## 6.3. Xử lý Quá tải (Handling Overload): Criticality, Quotas & Client-Side Adaptive Throttling

Không có thuật toán cân bằng tải nào ngăn được quá tải vĩnh viễn (ví dụ khi mất toàn bộ một vùng dữ liệu hoặc lưu lượng tăng đột biến $10\times$). Mục tiêu vàng của Chương 21 rất rõ ràng: **một tiến trình backend được cấp phát để gánh mức tải $C$ phải tiếp tục phục vụ ổn định ở mức $C$ mà không tăng đột biến độ trễ hay bị sập, ngay cả khi lưu lượng dội vào gấp $2\times$ hay $10\times$ năng lực của nó**.

### Tại sao "QPS" là Thước đo Sai lầm và Giải pháp Tài nguyên GCU

Một sai lầm phổ biến là đặt ngưỡng giới hạn theo số truy vấn mỗi giây (QPS). Thực tế, một truy vấn nặng có thể ngốn CPU gấp $1.000\times$ truy vấn nhẹ, và tỷ lệ đó thay đổi sau mỗi lần triển khai mã nguồn. Google đo lường năng lực và đặt hạn mức (**Per-Customer Global Quotas**) trực tiếp bằng **tài nguyên tiêu thụ chuẩn hóa** — đơn vị **GCU (Google Compute Units)** cho CPU, kết hợp tín hiệu cục bộ bảo vệ từng tiến trình gọi là **Executor Load Average** (đếm số luồng đang chạy hoặc sẵn sàng chạy, làm mượt bằng suy giảm hàm mũ để bỏ qua các xung ngắn nhưng lập tức xả tải khi quá tải kéo dài).

### Xả tải theo Mức độ Trọng yếu (Criticality-Based Load Shedding)

Google đưa khái niệm **Criticality** thành thuộc tính hạng nhất của giao thức RPC với đúng **4 cấp độ chuẩn hóa**:

1. **`CRITICAL_PLUS`**: Quan trọng nhất — thất bại gây tổn hại nghiêm trọng trực tiếp tới người dùng (ví dụ: xác thực thanh toán, lệnh ghi lõi).
2. **`CRITICAL`**: Mặc định cho lưu lượng sản xuất tương tác; hệ thống phải cấp phát đủ năng lực cho toàn bộ `CRITICAL` và `CRITICAL_PLUS`.
3. **`SHEDDABLE_PLUS`**: Chấp nhận gián đoạn cục bộ (ví dụ: tác vụ chạy nền theo lô có thể thử lại sau vài phút hoặc vài giờ).
4. **`SHEDDABLE`**: Chấp nhận gián đoạn thường xuyên hoặc tắt hoàn toàn khi hệ thống căng thẳng (ví dụ: gợi ý tìm kiếm tự động khi đang gõ, tải trước bộ đệm).

Hai đặc tính kiến trúc tối quan trọng của Criticality:
- **Trực giao với Độ trễ/QoS**: Gợi ý tìm kiếm (*search-as-you-type*) đòi hỏi độ trễ cực thấp (QoS cao) nhưng lại thuộc nhóm `SHEDDABLE` (khi quá tải thì bỏ qua hoàn toàn để cứu truy vấn tìm kiếm chính).
- **Lan truyền tự động (Automatic Propagation)**: Criticality được gán sát người dùng nhất (tại tầng HTTP Frontend) và tự động truyền xuyên suốt toàn bộ cây RPC tới tận tầng lưu trữ. Khi một backend ở tầng sâu bị quá tải, nó xả sạch `SHEDDABLE` trước, rồi tới `SHEDDABLE_PLUS`, bảo vệ nguyên vẹn `CRITICAL` và `CRITICAL_PLUS`.

### Client-Side Adaptive Throttling: Công thức Toán học Chống "Quá tải vì Từ chối"

Ngay cả khi backend từ chối yêu cầu vượt hạn mức rất nhanh, bản thân việc giải mã gói tin, kiểm tra hạn mức và trả lỗi vẫn tiêu tốn CPU. Nếu lưu lượng xấu tăng gấp $20\times$, backend có thể **đốt 100% CPU chỉ để trả về thông báo lỗi**, đánh sập luôn cả lưu lượng hợp lệ!

Giải pháp đột phá là **Client-Side Adaptive Throttling** (được cài đặt hoàn toàn cục bộ tại từng client, không tốn độ trễ phối hợp mạng): mỗi client duy trì hai bộ đếm trong cửa sổ trượt **2 phút gần nhất** (tách riêng theo từng cấp Criticality):
- $\text{requests}$: Tổng số yêu cầu tầng ứng dụng cố gắng gửi đi (bao gồm cả yêu cầu bị tự từ chối cục bộ).
- $\text{accepts}$: Tổng số yêu cầu được backend thực sự chấp nhận.

Khi tỷ lệ $\text{requests} > K \cdot \text{accepts}$, client bắt đầu **tự từ chối cục bộ ngay trước khi chạm mạng** với xác suất:

$$P_{\text{reject}} = \max\left( 0,\; \frac{\text{requests} - K \cdot \text{accepts}}{\text{requests} + 1} \right)$$

Ý nghĩa sâu sắc của tham số nhân $K$:
- **Mặc định Google chọn $K = 2$**: Cho phép tối đa khoảng 1 yêu cầu bị từ chối trên mỗi 1 yêu cầu được chấp nhận đi tới backend. Dù hơi "tốn" một phần băng thông thăm dò, giá trị $K = 2$ giúp client phát hiện rất nhanh ngay khi backend hồi phục và ngừng từ chối.
- **Giảm $K \to 1.1$**: Dùng cho các dịch vụ (như RAM cache cực nhanh) nơi chi phí từ chối gần bằng chi phí xử lý — khi đó chỉ 1 trên 10 yêu cầu đi lọt lên backend bị từ chối, giúp bảo vệ backend gắt gao hơn.
- Mẫu số $\text{requests} + 1$ đảm bảo an toàn chia cho 0 và giữ $P_{\text{reject}} < 1$ để luôn có một dòng thăm dò cực nhỏ giúp hệ thống tự phục hồi khi sự cố chấm dứt.

```go
// adaptive_throttler.go — Cài đặt Client-Side Adaptive Throttling chuẩn Google SRE
package resilience

import (
	"math"
	"math/rand"
	"sync"
)

type AdaptiveThrottler struct {
	mu       sync.Mutex
	k        float64 // Hệ số nhân K (thường 2.0, hoặc 1.1 cho dịch vụ chi phí từ chối cao)
	requests float64 // Đếm tổng yêu cầu trong cửa sổ trượt 2 phút (đã làm mượt/rolling bucket)
	accepts  float64 // Đếm tổng yêu cầu được backend chấp nhận trong cửa sổ trượt 2 phút
}

func (t *AdaptiveThrottler) ShouldDrop() bool {
	t.mu.Lock()
	defer t.mu.Unlock()

	t.requests++ // Luôn tăng requests kể cả khi yêu cầu sắp bị drop cục bộ
	prob := math.Max(0.0, (t.requests-t.k*t.accepts)/(t.requests+1.0))
	return rand.Float64() < prob
}

func (t *AdaptiveThrottler) RecordResult(accepted bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if accepted {
		t.accepts++
	}
}
```

---

## 6.4. Ngăn chặn Sụp đổ Dây chuyền (Cascading Failures) & Bão Thử lại (Retry Storm)

**Sụp đổ dây chuyền** xảy ra khi một lỗi ban đầu kích hoạt **vòng phản hồi dương (positive feedback loop)** khiến xác suất sập của các phần còn lại tăng dần cho tới khi toàn bộ hệ thống sụp đổ hoàn toàn. Một đặc tính tàn nhẫn của trạng thái này là **tính trễ (hysteresis)**: nếu hệ thống khỏe mạnh ở $10.000$ QPS nhưng bắt đầu sập dây chuyền ở $11.000$ QPS và chỉ còn $10\%$ máy chủ sống sót, việc hạ tải xuống $9.000$ QPS sẽ **không thể cứu được hệ thống** — bạn buộc phải hạ tải xuống dưới $1.000$ QPS (hoặc cắt hẳn lưu lượng) để các máy chủ hồi sinh rồi mới mở van từ từ.

```text
[1 Cụm / 1 Vài Pod Sập] --> [LB dồn tải sang Pod còn lại] --> [CPU chạm trần / GC Death Spiral]
           ^                                                               |
           |                                                               v
[Toàn Cụm Crash-Loop] <-- [Retry Storm + Hết Thread vì Bimodal Latency] <-- [Độ trễ vọt, Lỗi Healthcheck]
```

*Hình 6.2: Vòng xoáy phản hồi dương của Sụp đổ Dây chuyền (Cascading Failure).*

### Bảy cơ chế Phòng thủ Cốt lõi Chống Sụp đổ Dây chuyền

1. **Quản trị Hàng đợi Thông minh (Small Queues, LIFO & CoDel)**: Hàng đợi quá dài là kẻ thù của độ trễ. Nếu hàng đợi lớn gấp $10\times$ số luồng xử lý và mỗi yêu cầu tốn 100ms, yêu cầu ở cuối hàng đợi phải chờ tới $1.1$ giây — khi đến lượt xử lý thì người dùng đã bỏ đi hoặc client đã timeout! Quy tắc SRE: giữ độ dài hàng đợi nhỏ ($\le 50\%$ số worker thread, thậm chí **queueless** như Gmail để đẩy failover sang máy khác tức thì), ưu tiên **LIFO** hoặc thuật toán **CoDel (Controlled Delay)** xả bỏ sớm các yêu cầu đã nằm lâu trong hàng đợi.
2. **Triệt tiêu Bẫy Độ trễ Hai Đỉnh (Bimodal Latency)**: Giả sử cụm Frontend có 10 máy chủ $\times$ 100 luồng $= 1.000$ luồng, chạy 1.000 QPS với độ trễ chuẩn 100 ms (bình thường chỉ dùng $1.000 \times 0.1 = 100$ luồng). Giả sử chỉ **5% yêu cầu** bị treo chạm **deadline 100 giây** do một phân vùng DB mất kết nối. Chỉ riêng 5% yêu cầu hỏng này sẽ ngốn $50 \text{ QPS} \times 100\text{s} = 5.000$ luồng — vượt xa $1.000$ luồng sẵn có! Tỷ lệ yêu cầu phục vụ được sụp xuống chỉ còn $\frac{1.000}{5.000 + 95} \approx 19.6\%$, biến lỗi 5% thành **tỷ lệ lỗi 80.4% toàn dịch vụ**. Cách chặn: không bao giờ đặt deadline lớn gấp nhiều bậc độ lớn so với độ trễ trung bình, bật **fail-fast**, và giới hạn tỷ lệ luồng tối đa cho mỗi phân vùng khóa/khách hàng (ví dụ trần 25%).
3. **Lan truyền Hạn chót (Deadline Propagation) & Hủy bỏ (Cancellation Propagation)**: *"Không ai chấm điểm cho bài tập nộp muộn trong RPC."* Nếu Frontend đặt deadline tổng 10s, xử lý hết 8s rồi gọi xuống Backend B, RPC đi ra **bắt buộc phải kế thừa phần thời gian còn lại (2s)** (trừ hao chút độ trễ mạng) thay vì gán cứng deadline mới 20s! Trước mỗi công đoạn tốn tài nguyên, máy chủ phải kiểm tra hạn chót còn lại; nếu đã hết hạn thì hủy ngay lập tức. Khi dùng **Hedged Requests** (gửi yêu cầu dự phòng sang bản sao thứ hai nếu bản sao đầu chậm) hoặc khi nhánh con gặp lỗi nghiêm trọng không thể cứu, phải lập tức lan truyền tín hiệu hủy (**Cancellation Propagation**) xuống toàn bộ cây gọi.
4. **Cảnh giác Khởi động Chậm & Bộ đệm Lạnh (Latency Cache vs. Capacity Cache)**: Phân biệt rạch ròi giữa **Latency Cache** (mất cache chỉ chậm hơn nhưng hệ thống vẫn chịu được tải) và **Capacity Cache** (mất cache là sập dây chuyền ngay lập tức vì 100% miss đổ thẳng xuống DB). Khi đưa cụm mới hoặc cụm vừa bảo trì vào phục vụ, phải mở tải tăng dần (warm-up ramp) từng bước nhỏ (`1% → 10% → 30% → 50% → 100%`).
5. **Luôn đi xuống theo chiều ngăn xếp (Always Go Downward in the Stack)**: Tuyệt đối tránh giao tiếp ngang hàng (intra-layer proxying) giữa các backend dùng chung một thread pool — đây là công thức hoàn hảo tạo ra **deadlock phân tán** khi toàn cụm căng tải. Nếu Frontend gọi nhầm backend, backend hãy trả mã chỉ dẫn để Frontend tự gọi lại đúng nơi.
6. **Chống Bão Thử lại (Retry Storm) và Hiệu ứng Đàn Trâu (Thundering Herd)**:
   - **Exponential Backoff + Full Jitter**: Nếu thiếu nhiễu ngẫu nhiên (jitter), một cú chớp mạng ngắn sẽ đồng bộ hóa hàng chục nghìn client thử lại vào đúng cùng một mili-giây, tạo sóng xung kích lặp lại ngày càng lớn. Với lần thử thứ $a$ ($a = 0, 1, 2, \dots$), khoảng chờ chuẩn **Full Jitter** là:
     $$t_{\text{sleep}}(a) = \text{Uniform}\!\left(0,\; \min\left(T_{\max},\; T_{\text{base}} \cdot 2^a\right)\right)$$
   - **Ngân sách Thử lại Hai tầng (Per-Request & Per-Client Retry Budget)**: Giới hạn tối đa **3 lần thử mỗi yêu cầu** kết hợp với **ngân sách thử lại toàn tiến trình ở mức 10%** (chỉ được phép retry khi tỷ lệ retry/tổng yêu cầu $< 10\%$). Nhờ tầng thứ hai này, trong kịch bản tồi tệ nhất khi cả cụm đang quá tải, tổng lưu lượng bị khuếch đại giảm từ gần **$3X$** xuống chỉ còn **$1.1X$**!
   - **Chặn Khuếch đại Tổ hợp Đa tầng**: Nếu tầng JS, Frontend, Backend A và Backend B đều tự retry 3 lần (4 lượt gọi/tầng), một cú bấm của người dùng sẽ biến thành $4^4 = 256$ truy vấn dội thẳng xuống cơ sở dữ liệu đang hấp hối! Quy tắc sắt: **chỉ tầng ngay phía trên tầng bị lỗi mới được phép retry**, và khi backend phát hiện histogram số lần thử lại trong metadata tăng vọt, nó phải trả về mã đặc biệt **`overloaded; don't retry`** để lỗi truyền thẳng lên trên mà không kích hoạt thêm bất kỳ lượt thử lại nào.
7. **Proxy Tách biệt cho Tải Batch (Batch Proxy Fuse)**: Các tác vụ xử lý lô lớn khởi động đồng loạt hàng nghìn worker sẽ gây bão thiết lập kết nối TCP mới. Cho toàn bộ lưu lượng batch đi qua một lớp *Batch Proxy* đóng vai trò "cầu chì" vừa bảo vệ backend chính vừa gom kết nối gọn gàng.

:::concept Tại sao Per-Client Retry Budget (10%) là "Cầu chì" Quan trọng nhất trong Mạng Vi dịch vụ?
Nhiều đội ngũ kỹ thuật chỉ cấu hình `max_retries = 3` kèm Exponential Backoff mà vẫn hứng chịu sập dây chuyền khi DB chậm lại. Lý do là khi **một phần lớn cụm backend cùng quá tải** (thay vì chỉ 1–2 pod lỗi cục bộ), việc mỗi yêu cầu tự thử lại 3 lần vẫn bơm thêm tới $+200\%$ lưu lượng thừa vào hệ thống đang ngạt thở — đẩy thời gian hồi phục lên vô hạn.

Ngược lại, **Per-Client Retry Budget (trần 10%)** tự động phân biệt hai chế độ lỗi chỉ bằng thống kê cục bộ:
- Nếu chỉ **1–2% pod** gặp lỗi tạm thời: tỷ lệ retry thực tế chỉ khoảng 1–2% ($\ll 10\%$), mọi yêu cầu xui xẻo đều được thử lại sang pod khỏe và người dùng không thấy lỗi nào.
- Nếu **50% cụm** đang quá tải: tỷ lệ retry lập tức chạm trần 10% và đóng van tự động — lưu lượng tổng chỉ tăng tối đa $1.1\times$, giữ cho 50% năng lực còn lại sống sót để xử lý lưu lượng `CRITICAL_PLUS` thay vì kéo cả hệ thống xuống vực.
:::

### Cấu hình Thực chiến: Bảo vệ Quá tải & Retry Budget trong Envoy Proxy

Đoạn cấu hình Envoy sản xuất dưới đây hiện thực hóa trực tiếp các nguyên lý Google SRE Chương 20–22: **Retry Budget 10%**, **Outlier Detection chống Sinkholing**, **Circuit Breaking giới hạn hàng đợi** và **Adaptive Concurrency Filter**:

```yaml
# envoy-cluster-resilience.yaml
static_resources:
  clusters:
    - name: checkout_backend_service
      connect_timeout: 0.25s
      type: EDS
      lb_policy: LEAST_REQUEST            # Sử dụng thuật toán P2C (Power of Two Choices)
      least_request_lb_config:
        choice_count: 2
        active_request_bias:
          default_value: 1.0
      circuit_breakers:
        thresholds:
          - priority: DEFAULT             # Tương ứng CRITICAL
            max_connections: 1024
            max_pending_requests: 256     # Giữ hàng đợi nhỏ, fail-fast khi bão hòa
            max_requests: 1024
            retry_budget:
              budget_percent:
                value: 10.0               # Per-client Retry Budget trần 10% (Google SRE Ch.21)
              min_retry_concurrency: 3    # Cho phép retry tối thiểu khi lưu lượng rất thấp
          - priority: HIGH                # Tương ứng CRITICAL_PLUS
            max_connections: 2048
            max_pending_requests: 512
            max_requests: 2048
      outlier_detection:                  # Chặn đứng bẫy Traffic Sinkholing
        consecutive_5xx: 5
        interval: 10s
        base_ejection_time: 30s
        max_ejection_percent: 30          # Không bao giờ loại quá 30% cụm (tránh sập dây chuyền!)
        enforcing_consecutive_5xx: 100
      # Khi route định nghĩa retry_policy: chỉ retry 503/reset, có jitter và tôn trọng header x-envoy-overloaded
```

---

## 6.5. Đối chiếu Thực tế Hệ sinh thái Cân bằng Tải & Chống Quá tải Năm 2026

:::modern2026 Từ Maglev/Stubby nội bộ (2016) đến eBPF XDP, Envoy/gRPC ORCA và Adaptive Concurrency (2026) | status=evolved
Gần như toàn bộ lý thuyết cốt lõi trong Chương 19–22 của Google SRE — từ **Consistent Hashing**, **Deterministic Subsetting**, **Weighted Round Robin**, **Adaptive Throttling**, **Deadline Propagation** tới **Retry Budget** — đã rời khỏi nội bộ Google và trở thành chuẩn mực mã nguồn mở thống trị hạ tầng Cloud-Native năm 2026:

1. **Tầng L4 Frontend: Cilium eBPF / XDP & Katran thay thế phần cứng LB đắt đỏ**:
   - Ý tưởng Maglev (Consistent Hashing + L3 DSR đóng gói gói tin chạy trên máy chủ phổ thông) đã được mã hóa trực tiếp vào nhân Linux thông qua **eBPF và XDP (eXpress Data Path)**. Các triển khai sản xuất năm 2026 như **Cilium** (tích hợp sẵn thuật toán bảng băm Maglev trong eBPF map) và **Meta Katran** xử lý hàng chục triệu gói tin/giây trên mỗi lõi CPU với chi phí phần cứng cực thấp, thay thế triệt để các thiết bị cân bằng tải chuyên dụng và cơ chế `iptables` $O(N)$ cũ kỹ của Kubernetes `kube-proxy`.
2. **Tầng L7 Datacenter: Envoy Proxy & gRPC Open Request Cost Aggregation (ORCA)**:
   - Cơ chế **Weighted Round Robin** phản hồi tải từ backend trong Chương 20 đã được chuẩn hóa thành giao thức mở **xDS / ORCA (Open Request Cost Aggregation)** trong **gRPC** và **Envoy Proxy**: máy chủ backend báo cáo trực tiếp chỉ số CPU, bộ nhớ và chi phí ứng dụng tùy chỉnh (*application utilization*) theo từng phản hồi RPC hoặc luồng ngoài băng để client tính trọng số thời gian thực.
   - Bên cạnh Deterministic Subsetting (được hỗ trợ trong Envoy/xDS cho cụm hàng nghìn pod), chiến lược **P2C (Power of Two Random Choices) kết hợp EWMA độ trễ đỉnh (Peak EWMA)** giúp phân tán tải cực mượt mà không cần trạng thái tập trung, đồng thời tích hợp sẵn **Kubernetes Topology Aware Routing / Traffic Distribution** ưu tiên lưu lượng nội vùng (same-AZ) để giảm cả độ trễ lẫn chi phí băng thông liên vùng.
3. **Chống Quá tải Tự thích ứng không cần cấu hình tĩnh (Dynamic Concurrency Limits)**:
   - Thay vì phải tự ước lượng bằng tay giới hạn luồng hay hàng đợi cho từng dịch vụ, năm 2026 các bộ lọc **Adaptive Concurrency Control** trong **Envoy**, **Netflix Concurrency Limits** (dùng thuật toán kiểm soát tắc nghẽn TCP Vegas/Gradient2 điều chỉnh động giới hạn in-flight dựa trên độ trễ tối thiểu `minRTT`), kết hợp **Priority-based Fair Queuing (PFQ)** và **gRPC Deadline/Cancellation Propagation** mặc định qua `context.Context` (Go) hay OpenTelemetry Baggage đã biến bảo vệ quá tải thành năng lực sẵn có ở tầng nền tảng.
4. **Cảnh giác mới năm 2026 — Quá tải Dịch vụ Suy luận AI/LLM (Token-based Overload)**:
   - Bài học *"đừng đo tải bằng QPS"* của Chương 21 trở nên sống còn hơn bao giờ hết với các cụm **GPU LLM Inference** năm 2026: một yêu cầu prompt dài 100.000 token kèm suy luận chuỗi dài có thể ngốn bộ nhớ KV-Cache và thời gian tính toán gấp hàng trăm lần câu hỏi ngắn. Các bộ cân bằng tải chuyên dụng cho AI (**Gateway API Inference Extension**, **vLLM / SGLang Router**) đã mở rộng trực tiếp tư duy của Google SRE: định tuyến theo **KV-Cache locality**, **prefix-cache awareness**, **độ sâu hàng đợi token** và xả tải theo cấp độ Criticality của từng luồng agent/người dùng.
:::
