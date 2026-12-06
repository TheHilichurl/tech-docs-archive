# Chương 2: Chấp nhận Rủi ro, Mục tiêu Mức Dịch vụ (SLO) & Ngân sách Lỗi (Error Budget)

> **Định vị kiến trúc:** Chương này phân tích Chương 3 (*Embracing Risk*) và Chương 4 (*Service Level Objectives*) của Google SRE (2016) kết hợp cảnh báo *Multi-Window Multi-Burn-Rate*. Trọng tâm là toán học độ sẵn sàng, phân vị độ trễ đuôi (*tail latency*), phân định SLI/SLO/SLA và quản trị Ngân sách Lỗi bằng PromQL/YAML.

---

## 1. Triết lý Chấp nhận Rủi ro (*Embracing Risk*)

Ngoại trừ các hệ thống sinh tử (máy tạo nhịp tim, phanh ABS), **100% luôn là mục tiêu độ tin cậy sai lầm** cho mọi dịch vụ phần mềm vì hai lý do cốt lõi:

1. **Nhiễu từ chuỗi truyền dẫn phía người dùng:** Thiết bị đầu cuối, Wi-Fi và nhà cung cấp Internet (ISP — tỷ lệ lỗi nền đo được $0.01\%\text{--}1\%$) kém tin cậy hơn máy chủ rất nhiều. Người dùng trên mạng di động $99\%$ không thể nhận ra khác biệt giữa dịch vụ $99.99\%$ và $99.999\%$.
2. **Chi phí tăng phi tuyến theo mỗi "số 9" (*Nines*):** Thêm một số 9 thường đội chi phí lên $10\times\text{--}100\times$ trên cả hai chiều: **chi phí phần cứng dự phòng** (đa vùng, mã xóa, tài nguyên rảnh) và **chi phí cơ hội** (kỹ sư làm dự án chống lỗi thay vì xây tính năng mới).

SRE xem mục tiêu độ sẵn sàng vừa là **ngưỡng tối thiểu**, vừa là **ngưỡng tối đa**. Xét bài toán kinh tế của hệ thống quảng cáo (*Ads*): giả sử doanh thu dịch vụ là \$1.000.000 và mỗi yêu cầu có giá trị ngang nhau. Nếu nâng độ sẵn sàng từ $99.9\%$ lên $99.99\%$ ($\Delta A = 0.09\% = 0.0009$), doanh thu gia tăng chỉ là:

$$\Delta R = \$1.000.000 \times 0.0009 = \$900$$

Nếu chi phí kỹ thuật để đạt thêm một số 9 vượt quá \$900, khoản đầu tư đó phản kinh tế.

### Rủi ro trên hạ tầng dùng chung: Bài học Bigtable & Chubby

Với hạ tầng dùng chung như **Bigtable**, khách hàng trực tuyến (*low-latency*) muốn hàng đợi yêu cầu luôn rỗng để phản hồi tức thì, còn tác vụ lô (*MapReduce*) muốn hàng đợi luôn đầy để tối đa thông lượng (*throughput*). Google giải quyết bằng cách tách hai hạng dịch vụ tường minh trên cùng phần mềm: **cụm độ trễ thấp** (dư nhiều tài nguyên dự phòng) và **cụm thông lượng cao** (chạy sát trần, tiết kiệm $50\text{--}90\%$ chi phí).

Ngược lại, **vượt quá SLO quá xa cũng gây nguy hiểm**. Với dịch vụ khóa **Global Chubby**, vì chạy quá ổn định nên nhiều dịch vụ khác tạo phụ thuộc cứng (*hard dependency*) vào nó và sập dây chuyền khi hiếm hoi xảy ra lỗi. Google SRE đối phó bằng **Chubby Planned Outage**: nếu trong quý Chubby không gặp lỗi tự nhiên đủ tiệm cận SLO, SRE chủ động ngắt dịch vụ có kiểm soát để buộc các đội phụ thuộc bộc lộ và sửa lỗi kiến trúc.

---

## 2. Toán học Độ sẵn sàng (*Availability Mathematics*)

### 2.1. Độ sẵn sàng theo Thời gian vs. theo Yêu cầu (*Yield*)

Truyền thống đo độ sẵn sàng theo tỷ lệ thời gian hoạt động (*Time-based Availability*), biểu diễn qua **MTTF** và **MTTR**:

$$A_{\text{time}} = \frac{\text{uptime}}{\text{uptime} + \text{downtime}} = \frac{\text{MTTF}}{\text{MTTF} + \text{MTTR}}$$

Tuy nhiên, với dịch vụ phân tán toàn cầu, chỉ số theo thời gian trở nên mờ nhạt vì hệ thống gần như luôn hoạt động ở ít nhất một khu vực. SRE chuyển sang **độ sẵn sàng theo yêu cầu (*Request-based Availability / Yield*)** trên cửa sổ trượt:

$$A_{\text{req}} = \frac{\text{successful\_requests}}{\text{total\_valid\_requests}} = 1 - \frac{\text{error\_requests}}{\text{total\_valid\_requests}}$$

Công thức này áp dụng thống nhất cho cả dịch vụ trực tuyến lẫn hệ thống lô (*batch pipelines*, tính theo tỷ lệ bản ghi thành công). Một dịch vụ xử lý $2.5 \times 10^6$ yêu cầu/ngày với mục tiêu $99.99\%$ chỉ được phép có tối đa $250$ lỗi/ngày.

| Mục tiêu (Số 9) | Ngân sách lỗi ($1 - A$) | Downtime / 30 ngày | Downtime / Quý (90 ngày) | Downtime / Năm |
| --- | --- | --- | --- | --- |
| **99% (2 nines)** | $1\%$ ($10^{-2}$) | 7 giờ 12 phút | 21 giờ 36 phút | 3 ngày 15 giờ 36 phút |
| **99.9% (3 nines)** | $0.1\%$ ($10^{-3}$) | 43 phút 12 giây | 2 giờ 9 phút 36 giây | 8 giờ 45 phút 36 giây |
| **99.95% (3.5 nines)** | $0.05\%$ ($5 \times 10^{-4}$) | 21 phút 36 giây | 1 giờ 4 phút 48 giây | 4 giờ 22 phút 48 giây |
| **99.99% (4 nines)** | $0.01\%$ ($10^{-4}$) | 4 phút 19 giây | 12 phút 58 giây | 52 phút 34 giây |
| **99.999% (5 nines)** | $0.001\%$ ($10^{-5}$) | 25,9 giây | 1 phút 18 giây | 5 phút 15 giây |

### 2.2. Chuỗi Phụ thuộc Nối tiếp & Song song

Giả sử lỗi giữa các thành phần độc lập thống kê:
- **Phụ thuộc Nối tiếp (*Series*):** Yêu cầu chỉ thành công khi tất cả $n$ phụ thuộc cứng đồng thời khỏe mạnh:
  $$A_{\text{series}} = \prod_{i=1}^{n} A_i \approx 1 - \sum_{i=1}^{n} \epsilon_i \quad (\text{với } A_i = 1 - \epsilon_i, \; \epsilon_i \ll 1)$$
  Gọi nối tiếp $10$ microservice đạt $99.9\%$ cho độ sẵn sàng tổng chỉ còn $(0.999)^{10} \approx 99.004\%$ — **mất trọn 1 số 9**. Do đó, một dịch vụ không thể tin cậy hơn tích các phụ thuộc cứng trừ khi dùng xuống cấp duyên dáng (*graceful degradation*) hoặc cache dự phòng.
- **Dự phòng Song song (*Parallel*):** Yêu cầu thành công nếu ít nhất một trong $k$ bản sao độc lập hoạt động:
  $$A_{\text{parallel}} = 1 - \prod_{i=1}^{k} (1 - A_i)$$
  Hai vùng độc lập đạt $99.9\%$ ($\epsilon = 10^{-3}$) cho lý thuyết $1 - 10^{-6} = 99.9999\%$ ($6$ nines). Thực tế, **lỗi tương quan chung (*correlated failures*)** như cấu hình lỗi đẩy đồng loạt lên mọi vùng sẽ phá vỡ giả định độc lập và chi phối độ sẵn sàng thực.

---

## 3. Phân định SLI, SLO, SLA & Phân vị Độ trễ (*Tail Latency*)

Google phân tách rành mạch ba khái niệm:
- **SLI (*Service Level Indicator*):** Chỉ số định lượng đo một khía cạnh chất lượng dịch vụ (tỷ lệ HTTP 2xx, độ trễ $p_{99}$, độ bền dữ liệu *durability*). Nên chọn ít (3–5 SLI cốt lõi): *user-facing* đo availability/latency/throughput; *storage* đo latency/availability/durability; *pipelines* đo throughput/end-to-end latency; và mọi hệ thống cần theo dõi *correctness*.
- **SLO (*Service Level Objective*):** Ngưỡng mục tiêu của SLI trên một cửa sổ thời gian ($\text{SLI} \ge \text{target}$), ví dụ: *"99.9% yêu cầu RPC `Get` hoàn tất dưới 100 ms trong 28 ngày trượt."*
- **SLA (*Service Level Agreement*):** Hợp đồng thương mại quy định rõ **hệ quả pháp lý/tài chính** khi vi phạm SLO. Nếu không có chế tài bồi hoàn, đó chỉ là SLO. Luôn đặt **SLO nội bộ chặt hơn SLA** để giữ biên an toàn.

### Chuẩn hóa Đặc tả SLI & Năm Nguyên tắc Chọn Mục tiêu SLO

Để tránh mỗi kỹ sư diễn giải một kiểu, Google chuẩn hóa các mẫu định nghĩa SLI (*SLI templates*) gồm 6 tham số bất biến: cửa sổ tổng hợp (ví dụ trung bình trượt 1 phút), phạm vi tổng hợp (mọi task trong cụm), tần suất lấy mẫu (10 giây), tập yêu cầu hợp lệ (HTTP `GET` từ *prober* hoặc tải thật loại trừ lỗi 4xx phía khách), vị trí đo (máy chủ hay trình duyệt máy khách — rất quan trọng để bắt lỗi JavaScript phía client), và điểm kết thúc độ trễ (*time to last byte*).

Khi thương lượng mục tiêu SLO giữa SRE và quản lý sản phẩm — chẳng hạn phân biệt yêu cầu độ trễ cực chặt của **AdWords** (không được làm chậm trang kết quả tìm kiếm) với yêu cầu mềm hơn hàng trăm mili-giây của **AdSense** (miễn không chặn tốc độ kết xuất trang bên thứ ba) — Google tuân thủ năm nguyên tắc thực chứng:
1. **Không chọn mục tiêu dựa trên hiệu năng hiện tại:** Sao chép con số hiện tại dễ khóa chặt đội ngũ vào một hệ thống mong manh phải dùng nỗ lực anh hùng để duy trì.
2. **Giữ biểu thức đơn giản:** Phép tổng hợp quá phức tạp sẽ che mờ các biến động bất thường của hệ thống.
3. **Tránh các từ tuyệt đối:** "Mở rộng vô hạn" hay "luôn luôn sẵn sàng" đều phi thực tế và lãng phí nguồn lực.
4. **Càng ít SLO càng tốt:** Nếu một SLO không bao giờ giúp bạn thắng một cuộc tranh luận ưu tiên công việc, hãy bỏ nó đi.
5. **Bắt đầu lỏng và siết chặt dần:** Dễ dàng thắt chặt SLO khi hiểu rõ hành vi hệ thống hơn là phải nới lỏng một cam kết bất khả thi.

Khi hình dáng đường cong độ trễ quan trọng, hãy đặt đa mục tiêu cho cùng một SLI (ví dụ: $90\%$ RPC `Get` $< 1\text{ ms}$, $99\%$ $< 10\text{ ms}$ và $99.9\%$ $< 100\text{ ms}$), đồng thời tách riêng SLO cho tải tương tác (*latency-sensitive*) và tải lô (*throughput-oriented*). Mọi SLO vận hành theo **vòng điều khiển 4 bước**: (1) đo lường SLI liên tục, (2) so sánh với SLO, (3) xác định nguyên nhân nếu có xu hướng vi phạm, và (4) hành động khắc phục (mở rộng năng lực, giảm tải hoặc hoàn tác thay đổi).

### Toán học Phân vị Độ trễ ($p_{50}, p_{95}, p_{99}, p_{99.9}$) & Khuếch đại Đuôi

Phân bố độ trễ máy tính luôn lệch phải nặng (*right-skewed*, chặn dưới $0\text{ ms}$, đuôi kéo dài bởi *GC pause*, tranh chấp khóa, mất gói TCP). Nếu $95\%$ yêu cầu mất $50\text{ ms}$ còn $5\%$ mất $1.000\text{ ms}$, trung bình cộng chỉ là $97.5\text{ ms}$ — hoàn toàn che giấu sự sụp đổ ở đuôi.

Nghiêm trọng hơn là **hiệu ứng khuếch đại đuôi (*Tail Latency Amplification*)** khi một frontend gọi song song (*fan-out*) tới $N$ backend độc lập và chờ tất cả trả về. Với $q$ là xác suất một backend đơn lẻ rơi vào đuôi chậm (ví dụ $q = 0.01$ ứng với $p_{99}$), xác suất yêu cầu tổng bị dính ít nhất một cuộc gọi chậm là:

$$P(\text{tail} \mid N) = 1 - (1 - q)^N$$

Với $q = 0.01$: tại $N = 10$ là $9.56\%$; tại $N = 50$ là $39.50\%$; và tại $N = 100$ lên tới $1 - 0.99^{100} \approx \mathbf{63.40\%}$! Ở quy mô *fan-out* lớn, **$p_{99}$ của tầng backend lập tức trở thành trung vị ($p_{50}$) của tầng frontend**.

:::concept Vì sao Không Thể Lấy Trung bình Cộng của Các Phân vị ($p_{99}$)?
Phân vị là toán tử **phi tuyến** và **không khả hợp** (*non-aggregatable*):
$$\operatorname{avg}_i \big(p_{99}(X_i)\big) \neq p_{99}\left(\bigcup_i X_i\right)$$
Nếu 9 máy chủ phục vụ 100 QPS với $p_{99} = 20\text{ ms}$, còn 1 máy chủ quá tải phục vụ 900 QPS với $p_{99} = 2.000\text{ ms}$, trung bình các $p_{99}$ cục bộ chỉ là $218\text{ ms}$ — che lấp hoàn toàn thực tế phần lớn lưu lượng đang chịu độ trễ hàng giây. Chuẩn SRE yêu cầu xuất **bộ đếm theo giỏ (*cumulative histogram buckets*)** với ranh giới lũy thừa (hoặc *Native Histograms*), cộng tổng từng giỏ toàn cụm rồi mới tính `histogram_quantile(0.99, sum by (le) (rate(...)))`.
:::

---

## 4. Ngân sách Lỗi (*Error Budget*) & Cảnh báo Multi-Window Multi-Burn-Rate

### 4.1. Quản trị Ngân sách Lỗi

**Ngân sách Lỗi (*Error Budget*)** là phần bất khả dụng được phép trong cửa sổ $W$ (thường 28–30 ngày trượt hoặc 1 quý):

$$\text{EB} = 1 - \text{SLO}$$

Error Budget hóa giải xung đột Dev–SRE bằng vòng điều khiển dữ liệu trung lập: khi $\text{EB}_{\text{remaining}} > 0$, Dev tự do phát hành nhanh; khi $\text{EB}_{\text{remaining}} \le 0$, chính sách Error Budget tự động đóng băng tính năng mới (chỉ cho phép vá P0 và sửa lỗi gây tiêu hao ngân sách) để dồn nguồn lực gia cố độ tin cậy. Để tránh kiểu bật/tắt cực đoan (*bang-bang control*), các đội SRE áp dụng điều tiết theo bậc (thu hẹp canary, kéo dài thời gian nung nóng khi đã đốt $> 50\%$ ngân sách).

### 4.2. Toán học Burn Rate & Mô hình MWMBR

**Tốc độ Đốt Ngân sách (*Burn Rate* — $B$)** đo tốc độ tiêu thụ ngân sách lỗi nhanh gấp bao nhiêu lần tốc độ bền vững trên cửa sổ $W$:

$$B = \frac{\text{ErrorRate}(t_w)}{1 - \text{SLO}} = \frac{1 - \text{SLI}(t_w)}{\text{EB}}, \qquad T_{\text{exhaust}} = \frac{W}{B}$$

Phần ngân sách tiêu hao trong cửa sổ dài $t_{\text{long}}$ ở tốc độ $B$ là $f_{\text{consumed}} = B \cdot \frac{t_{\text{long}}}{W}$. Với $W = 30\text{ ngày} = 720\text{ giờ}$, để *page* khi $2\%$ ngân sách cháy sạch trong $t_{\text{long}} = 1\text{ giờ}$, ta cần:

$$B = \frac{0.02 \times 720}{1} = 14.4\times \implies T_{\text{exhaust}} = 50\text{ giờ}$$

Để vừa **phát hiện nhanh** vừa **tự tắt cảnh báo nhanh (*fast reset*)** sau khi khắc phục xong, mô hình **Multi-Window Multi-Burn-Rate (MWMBR)** yêu cầu **cả cửa sổ dài ($t_{\text{long}}$) lẫn cửa sổ ngắn ($t_{\text{short}} = t_{\text{long}}/12$)** cùng vượt ngưỡng $B$:

| Mức độ | % EB tiêu hao | $t_{\text{long}}$ | $t_{\text{short}}$ | Burn Rate ($B$) | Cạn 100% EB sau |
| --- | --- | --- | --- | --- | --- |
| **Page (Khẩn cấp)** | $2\%$ | 1 giờ | 5 phút | $14.4\times$ | 50 giờ (~2 ngày) |
| **Page (Nghiêm trọng)** | $5\%$ | 6 giờ | 30 phút | $6.0\times$ | 5 ngày |
| **Ticket (Đốt chậm)** | $10\%$ | 3 ngày | 6 giờ | $1.0\times$ | 30 ngày |

### 4.3. Cấu hình Prometheus MWMBR Thực chiến ($\text{SLO} = 99.9\%$, $\text{EB} = 0.001$)

```yaml
groups:
  - name: slo_shakespeare_recording
    interval: 30s
    rules:
      - record: sli:shakespeare_errors:ratio_rate5m
        expr: |
          sum(rate(http_requests_total{job="shakespeare-api",code=~"5.."}[5m]))
          / sum(rate(http_requests_total{job="shakespeare-api"}[5m]))
      - record: sli:shakespeare_errors:ratio_rate30m
        expr: |
          sum(rate(http_requests_total{job="shakespeare-api",code=~"5.."}[30m]))
          / sum(rate(http_requests_total{job="shakespeare-api"}[30m]))
      - record: sli:shakespeare_errors:ratio_rate1h
        expr: |
          sum(rate(http_requests_total{job="shakespeare-api",code=~"5.."}[1h]))
          / sum(rate(http_requests_total{job="shakespeare-api"}[1h]))
      - record: sli:shakespeare_errors:ratio_rate6h
        expr: |
          sum(rate(http_requests_total{job="shakespeare-api",code=~"5.."}[6h]))
          / sum(rate(http_requests_total{job="shakespeare-api"}[6h]))
      - record: sli:shakespeare_errors:ratio_rate3d
        expr: |
          sum(rate(http_requests_total{job="shakespeare-api",code=~"5.."}[3d]))
          / sum(rate(http_requests_total{job="shakespeare-api"}[3d]))

  - name: slo_shakespeare_mwmbr_alerts
    rules:
      # Page khi burn rate >= 14.4x (1h/5m) hoặc >= 6x (6h/30m)
      - alert: ShakespeareErrorBudgetFastBurn
        expr: |
          (sli:shakespeare_errors:ratio_rate1h > 14.4 * 0.001 and sli:shakespeare_errors:ratio_rate5m > 14.4 * 0.001)
          or
          (sli:shakespeare_errors:ratio_rate6h > 6 * 0.001 and sli:shakespeare_errors:ratio_rate30m > 6 * 0.001)
        labels:
          severity: page
          service: shakespeare-api
        annotations:
          summary: "shakespeare-api đang đốt nhanh Error Budget (SLO 99.9%)"
          runbook_url: "https://runbooks.internal/shakespeare/slo-fast-burn"

      # Ticket khi đốt chậm kéo dài >= 1x (3d/6h)
      - alert: ShakespeareErrorBudgetSlowBurn
        expr: |
          sli:shakespeare_errors:ratio_rate3d > 1 * 0.001
          and sli:shakespeare_errors:ratio_rate6h > 1 * 0.001
        labels:
          severity: ticket
          service: shakespeare-api
        annotations:
          summary: "shakespeare-api tiêu hao chậm Error Budget kéo dài"
```

Để hiển thị trực tiếp **tỷ lệ Ngân sách Lỗi còn lại** ($\text{EB}_{\text{rem}} \in (-\infty, 1]$) trên bảng điều khiển Grafana theo cửa sổ trượt 30 ngày, đội SRE dùng truy vấn PromQL chuẩn sau:

```promql
# Tỷ lệ % Error Budget còn lại trong 30 ngày trượt cho SLO 99.9% (EB = 0.001)
100 * (
  1 - (
    sum(increase(http_requests_total{job="shakespeare-api",code=~"5.."}[30d]))
    /
    (0.001 * sum(increase(http_requests_total{job="shakespeare-api"}[30d])))
  )
)
```

Khi giá trị này tụt về $0\%$ (hoặc âm), đường ống phát hành tự động đọc kết quả truy vấn qua cổng kiểm tra (*release gate*) và khóa quyền đẩy tính năng mới cho đến khi ngân sách hồi phục trở lại trên ngưỡng an toàn.

:::concept Bẫy Lưu lượng Thấp (*Low-Traffic Edge Case*) trong Burn Rate
Với dịch vụ lưu lượng thấp ($0.1\text{ QPS}$, tức 30 yêu cầu trong 5 phút), chỉ một lỗi đơn lẻ tạo tỷ lệ $1/30 = 3.33\% > 1.44\%$, kích hoạt `FastBurn` giả. Khắc phục bằng hai kỹ thuật:
1. Thêm ngưỡng lọc lưu lượng tối thiểu (`and sum(rate(http_requests_total[5m])) > 1`), hoặc chuyển sang **Time-slice SLI (Good Minutes)**: tính tỷ lệ các phút đạt chuẩn thay vì từng yêu cầu rời rạc.
2. Gom nhóm các điểm cuối liên quan thành một hành trình người dùng (*Critical User Journey* — CUJ) để đảm bảo cỡ mẫu thống kê đủ tin cậy.
:::

---

:::modern2026 Chuẩn hóa OpenSLO, Native Histograms & SLO-as-Code (2026) | status=valid
Sau 10 năm, khung **SLI / SLO / Error Budget** và **MWMBR** vẫn giữ nguyên giá trị cốt lõi và trở thành chuẩn mực tự động hóa toàn ngành:

**1. SLO-as-Code với OpenSLO, Sloth và Pyrra:**
Thay vì tự viết hàng chục biểu thức PromQL dễ nhầm hệ số, chuẩn **OpenSLO** cùng công cụ **Sloth / Pyrra** biên dịch trực tiếp đặc tả SLO ngắn gọn sang đầy đủ recording rules, cảnh báo MWMBR đa tầng và dashboard Grafana, kiểm soát phiên bản qua GitOps.

**2. Prometheus Native Histograms & DDSketch:**
Prometheus 3.x **Native Histograms** (giỏ hàm mũ tự động thích nghi) và **DDSketch** (OpenTelemetry) triệt tiêu sai số nội suy tuyến tính ở đuôi $p_{99.9}$ đồng thời cắt giảm mạnh chi phí *cardinality*.

**3. SLO cho AI/LLM & Đóng cổng CI/CD Tự động:**
Ngoài tính sẵn sàng truyền thống, hệ thống AI năm 2026 chuẩn hóa thêm SLI về **TTFT** (*Time To First Token* $p_{95}$), **TPOT** (*Time Per Output Token*) và tỷ lệ tuân thủ lược đồ đầu ra. Đồng thời, các bộ triển khai lũy tiến (Argo Rollouts, Flagger) truy vấn trực tiếp lượng *Error Budget* còn lại làm điều kiện bắt buộc trước khi *promote* bản phát hành mới.
:::
