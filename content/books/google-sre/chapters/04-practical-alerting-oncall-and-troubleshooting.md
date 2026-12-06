# Chương 4: Cảnh báo Thực tiễn (Borgmon/Prometheus), Trực chiến On-Call & Xử lý Sự cố Khoa học

> **Định vị kiến trúc:** Chương này phân tích Phần III (*Practices*) của Google SRE (2016): Chương 10 (*Practical Alerting from Time-Series Data*), Chương 11 (*Being On-Call*) và Chương 12 (*Effective Troubleshooting*). Trọng tâm là cảnh báo theo triệu chứng, kiến trúc chuỗi thời gian Borgmon–Monarch–Prometheus, toán học thiết kế lịch trực On-Call bền vững và quy trình chẩn đoán giả thuyết–diễn dịch.

---

## 1. Cảnh báo theo Triệu chứng & Kiến trúc Chuỗi thời gian

> *"Chúc các truy vấn luôn thông suốt, và máy nhắn tin mãi im lặng."* (*May the queries flow, and the pager stay silent.*) — Lời chúc truyền thống của Google SRE.

### 1.1. Cảnh báo theo Triệu chứng (*Symptom-Based*) vs. Nguyên nhân (*Cause-Based*)

Hệ thống cảnh báo tốt phân định rành mạch **cái gì đang hỏng (*symptom*)** với **tại sao nó hỏng (*cause*)**. Ở quy mô hàng chục nghìn máy, đánh thức con người vì một lỗi tầng thấp đơn lẻ (1 máy chết hay 1 ổ cứng hỏng) chỉ tạo bão nhiễu vì hạ tầng phân tán vốn đã tự hấp thụ. Quy tắc bất biến: **chỉ gửi *page* dựa trên triệu chứng đang hoặc sắp trực tiếp ảnh hưởng người dùng** (HTTP 5xx vượt ngưỡng, độ trễ phá vỡ SLO, tài nguyên sắp cạn); các chỉ số nguyên nhân chỉ hiển thị trên bảng điều khiển để hỗ trợ chẩn đoán.

Đầu ra giám sát chỉ thuộc đúng 3 kênh: **Pages/Alerts** (hành động ngay), **Tickets** (xử lý trong vài ngày) và **Logging** (chẩn đoán hồi cứu) — **loại bỏ hoàn toàn email alert spam**. Bảng dưới đây minh họa ranh giới triệu chứng và nguyên nhân từ nguyên tác:

| Triệu chứng (*Symptom — Dùng để Page*) | Nguyên nhân (*Cause — Dùng để Chẩn đoán*) |
| --- | --- |
| Dịch vụ trả về HTTP 500 hoặc 404 tăng đột biến | Máy chủ cơ sở dữ liệu từ chối kết nối (*connection refused*) |
| Thời gian phản hồi $p_{99}$ tăng vọt | CPU bão hòa do thuật toán kém hiệu quả hoặc cáp mạng lỗi gây mất gói |
| Người dùng ở một khu vực không tải được nội dung | CDN chặn nhầm dải IP khách hàng hoặc định tuyến BGP sai |
| Nội dung riêng tư bị lộ công khai | Bản đẩy phần mềm mới làm rơi cấu hình kiểm soát truy cập (ACL) |

Trước khi thêm bất kỳ luật *page* nào, SRE kiểm duyệt bằng 5 câu hỏi (liệu điều kiện có cấp bách và ảnh hưởng người dùng thật không? có thể bỏ qua vì vô hại không? đã lọc lưu lượng *drain*/test chưa? hành động có thể tự động hóa không? có đang đánh thức trùng nhiều người không?) và tuân thủ 4 tiêu chuẩn chống *pager fatigue*: (1) **Khẩn cấp (*Urgent*)**, (2) **Hành động được (*Actionable*)**, (3) **Đòi hỏi trí tuệ (*Requires Intelligence* — phản ứng máy móc phải tự động hóa)**, và (4) **Tính mới (*Novel*)**.

### 1.2. Kiến trúc Chuỗi thời gian: Borgmon $\to$ Monarch & Prometheus

Ra đời năm 2003 song hành cùng Borg, **Borgmon** chuyển dịch mô hình giám sát từ chạy kịch bản kiểm tra rời rạc sang **thu thập chuỗi thời gian quy mô lớn và đánh giá luật tập trung** — nền tảng trực tiếp khai sinh **Prometheus** và **Monarch**.

1. **Chuẩn xuất `/varz` $\to$ `/metrics`:** Mọi binary Google tích hợp cổng HTTP xuất biến văn bản thuần tại `/varz` (gồm biến ánh xạ nhãn như `http_responses map:code 200:25 500:12`). Borgmon phát hiện mục tiêu động qua BNS, cào (*scrape*) trải đều trong chu kỳ để tránh bão tải đồng bộ (*lockstep*) và sinh **biến tổng hợp (*synthetic variables*)** ghi nhận phân giải tên, trạng thái thu thập và healthcheck (tương đương chỉ số `up` của Prometheus) — biến chính lỗi *scrape* thành tín hiệu phát hiện task chết.
2. **Time-Series Arena & Toán học Bộ nhớ RAM:** Borgmon lưu cặp $(\text{timestamp}, \text{value})$ trong vùng RAM cố định gọi là **Time-Series Arena** có bộ thu gom xả mẫu cũ nhất theo đường chân trời (*horizon* $H$, mặc định $12\text{ giờ}$ phục vụ chẩn đoán tức thì), và định kỳ lưu dài hạn sang **TSDB**. Với mỗi điểm dữ liệu chiếm $B_{\text{sample}} \approx 24\text{ bytes}$:
   $$M_{\text{RAM}} = N_{\text{series}} \times \frac{H}{\Delta t} \times B_{\text{sample}}$$
   Với $N_{\text{series}} = 10^6$ chuỗi trong $H = 12\text{ giờ} = 720\text{ phút}$ ở chu kỳ $\Delta t = 1\text{ phút}$:
   $$M_{\text{RAM}} = 10^6 \times 720 \times 24\text{ bytes} = 17.28 \times 10^9\text{ bytes} \approx 16.1\text{ GiB}$$
3. **Nhãn (*Labelsets*), Vector & Quy ước đặt tên:** Chuỗi thời gian định danh bằng tập nhãn `key=value` (tối thiểu `var`, `job`, `service`, `zone`, `instance`). Borgmon ưu tiên **Counter** (đơn điệu không giảm, không mất sự kiện giữa hai lần cào) hơn **Gauge**, và chuẩn hóa tên luật tổng hợp 3 phần `level:metric:operations` (`task:http_requests:rate10m`, `dc:http_errors:ratio_rate10m`).
4. **Phân tầng Topology & Alertmanager:** Để mở rộng không nghẽn RAM và tránh SPOF, Borgmon phân 3 tầng: **Scraper Shards** $\to$ **DC Borgmon** (tổng hợp, xả nhãn `instance`) $\to$ **cặp Global Borgmon dự phòng** (truyền *streaming* nhị phân, chỉ lọc giữ chuỗi tổng hợp). Lớp **Black-box Prober** bổ sung kiểm thử giao thức từ bên ngoài (cả trước và sau load balancer). Khi luật đúng xuyên suốt cửa sổ chống *flapping* (`for: 2m`), cảnh báo được gửi tới **Alertmanager** để khử trùng lặp (*deduplicate*), gom nhóm (*fan-in*) và ức chế (*inhibit*) cảnh báo thứ cấp.

:::concept Bất biến Chuỗi thời gian: Bắt buộc `sum(rate(...))`, Cấm `rate(sum(...))`
Khi task bị khởi động lại, OOM-kill hoặc *autoscale*, bộ đếm *counter* của từng instance đột ngột đặt về $0$ (*counter reset*).
- Với `sum(rate(c_i[10m]))`: hàm `rate()` xử lý từng chuỗi riêng lẻ, nhận diện chính xác bước tụt $c_i(t_k) < c_i(t_{k-1})$ là *reset* và bù đúng phần tăng trưởng trước khi cộng tổng cụm.
- Với `rate(sum(c_i)[10m])`: khi 1 trong 100 instance *reset*, tổng $\sum c_i$ tụt giảm nhưng vẫn dương — `rate()` không thể phân biệt đó là *reset* hay sụt tải, làm sai lệch hoàn toàn tốc độ yêu cầu và gây cảnh báo giả.
:::

### 1.3. Cấu hình Thực chiến: Prometheus Rules & Alertmanager YAML

Đối chiếu trực tiếp luật cảnh báo từ Chương 10 nguyên tác sang bộ cấu hình Prometheus + Alertmanager chuẩn sản xuất:

```yaml
# prometheus-rules.yaml (quy ước level:metric:operations & chống flapping 2m)
groups:
  - name: webserver_aggregation_and_alerts
    interval: 30s
    rules:
      - record: task:http_requests:rate10m
        expr: rate(http_requests_total{job="webserver"}[10m])
      - record: dc:http_requests:rate10m
        expr: sum without (instance) (task:http_requests:rate10m{job="webserver"})
      - record: dc:http_errors:rate10m
        expr: sum without (instance, code) (rate(http_responses_total{job="webserver",code!="200"}[10m]))
      - record: dc:http_errors:ratio_rate10m
        expr: dc:http_errors:rate10m{job="webserver"} / dc:http_requests:rate10m{job="webserver"}

      # Page khi đồng thời tỷ lệ lỗi > 1% VÀ tổng lỗi > 1 req/s kéo dài 2 phút
      - alert: ErrorRatioTooHigh
        expr: |
          dc:http_errors:ratio_rate10m{job="webserver"} > 0.01
          and dc:http_errors:rate10m{job="webserver"} > 1
        for: 2m
        labels: { severity: page, job: webserver }
        annotations:
          summary: "Tỷ lệ lỗi webserver vượt 1% ({{ $value | humanizePercentage }})"
```

```yaml
# alertmanager.yaml (Gom nhóm fan-in & ức chế cảnh báo cục bộ khi DC đã drain)
route:
  group_by: ['zone', 'service', 'alertname']
  group_wait: 30s
  group_interval: 5m
  repeat_interval: 4h
  receiver: 'sre-ticket-queue'
  routes:
    - matchers: ['severity="page"']
      receiver: 'sre-primary-pager'

inhibit_rules:
  - source_matchers: ['alertname="DatacenterDrained"']
    target_matchers: ['severity="page"']
    equal: ['zone', 'service']
```

---

## 2. Thiết kế Lịch Trực chiến On-Call Bền vững

Thời gian phản hồi trực chiến (*paging response time*) gắn trực tiếp với SLO: dịch vụ **99.99%** (tối đa $\approx 13\text{ phút}$ gián đoạn/quý) đòi hỏi phản hồi trong **5 phút**; dịch vụ ít nhạy thời gian hơn nới lên **30 phút**. Google giữ lịch trực bền vững qua hai trục: **Số lượng** và **Chất lượng**.

### 2.1. Toán học Cân bằng Số lượng & Chất lượng

- **Cân bằng Số lượng (*Balance in Quantity*):** Bên cạnh tối thiểu $50\%$ kỹ thuật, mỗi SRE dành **tối đa $25\%$ thời gian cho trực on-call** (và $\le 25\%$ cho ops khác). Với mô hình 24/7 gồm 2 vai trò (**Primary** xử lý page, **Secondary** bọc lót/sự kiện không khẩn), quy mô đội tối thiểu tại một địa điểm là:
  $$N_{\min,\text{single-site}} = \frac{2}{0.25} = 8\text{ kỹ sư}$$
  (mỗi người trực 1 tuần/tháng). Với dịch vụ lớn, Google ưu tiên mô hình **đa địa điểm "Follow the Sun"** tối thiểu **6 kỹ sư/site** để triệt tiêu ca đêm vốn tổn hại sức khỏe. Phụ cấp ngoài giờ (nghỉ bù/tiền mặt) đều có **mức trần** để ngăn ôm ca quá mức.
- **Cân bằng Chất lượng (*Balance in Quality*):** Một **sự cố (*incident*)** là chuỗi cảnh báo chung nguyên nhân gốc. Trung bình xử lý trọn vẹn 1 sự cố (khắc phục, tìm gốc, vá lỗi, viết *postmortem*) tốn **$6\text{ giờ}$**, suy ra trần cứng cho ca $12\text{ giờ}$:
  $$I_{\max} = \frac{12\text{ giờ}}{6\text{ giờ/sự cố}} = 2\text{ sự cố / ca } 12\text{ giờ}$$
  Phân bố sự cố phải phẳng với **trung vị (*median*) = 0 sự cố/ca**, đồng thời tinh chỉnh Alertmanager đưa tỷ lệ cảnh báo/sự cố tiệm cận $1:1$.

### 2.2. Tâm lý học Nhận thức, Quá tải & Thiếu tải Vận hành

Theo Daniel Kahneman, con người có hai cơ chế tư duy: **Hệ thống 1** (trực giác, phản xạ nhanh) và **Hệ thống 2** (lý tính, phân tích sâu). Dưới áp lực sự cố, hormone stress (*cortisol*, *CRH*) làm suy giảm Hệ thống 2, đẩy kỹ sư dùng Hệ thống 1 và mắc **thiên kiến xác nhận (*confirmation bias*)**. Để duy trì tư duy lý tính, SRE cần 3 trụ cột an toàn tâm lý: **đường leo thang rõ ràng** (luôn gọi được Dev 24/7), **giao thức quản lý sự cố chuẩn hóa**, và **văn hóa hậu kiểm không đổ lỗi (*Blameless Postmortem*)**.

Hai thái cực cần kiểm soát song song:
- **Quá tải (*Operational Overload*):** Định lượng mục tiêu giảm tải ($< 5$ ticket/ngày, $< 2$ sự cố/ca), bổ sung tạm SRE kinh nghiệm, hoặc áp dụng biện pháp **"trả lại pager" (*give back the pager*)** chuyển lịch trực về đội Dev tới khi dịch vụ đạt chuẩn vận hành.
- **Thiếu tải (*Operational Underload*):** Trực quá ít khiến kỹ sư mất cảm giác sản xuất và lộ hổng kỹ năng khi gặp sự cố thật. Giữ mỗi SRE trực tối thiểu **1–2 lần/quý**, kết hợp diễn tập **Wheel of Misfortune** và diễn tập toàn công ty **DiRT** (*Disaster Recovery Training*).

---

## 3. Chẩn đoán Sự cố Giả thuyết–Diễn dịch (*Hypothetico-Deductive Troubleshooting*)

> *"Cách mọi thứ chạy đúng chỉ là những trường hợp đặc biệt của vô vàn cách chúng có thể chạy sai."* — John Allspaw.

Chẩn đoán sự cố khoa học kết hợp **hiểu biết sâu về hệ thống** với chu trình **Giả thuyết–Diễn dịch** 6 bước:

```text
[1. Problem Report] -> [2. Triage: Stop the Bleeding] -> [3. Examine: Metrics/Logs/Traces]
                                                                      |
[6. Cure & Postmortem] <-- [5. Test & Treat] <-- [4. Diagnose] <------+
                                 |                                    |
                                 +---- (Bác bỏ giả thuyết) -----------+
```

1. **Báo cáo Vấn đề (*Problem Report*):** Nêu rõ *hành vi kỳ vọng*, *thực tế* và *cách tái lập*; luôn mở bug/ticket tra cứu được thay vì nhắn riêng cá nhân.
2. **Phân loại & Cầm máu (*Triage — "Fly the Airplane First"*):** Ưu tiên số 1 khi sự cố lớn không phải tìm nguyên nhân gốc mà là **cầm máu** (chuyển hướng lưu lượng khỏi cụm lỗi, xả tải, tắt tính năng phụ, hoặc đóng băng nếu có nguy cơ hỏng dữ liệu), đồng thời lưu giữ bằng chứng (*logs*, *profiles*) trước khi khởi động lại.
3. **Khảo sát (*Examine*):** Kết hợp **chuỗi thời gian**, **nhật ký có cấu trúc** (bật tăng mức chi tiết động không cần restart, lấy mẫu thống kê $1/1000$), **truy vết phân tán (*Dapper*)** gắn mã định danh xuyên suốt các RPC, và **điểm cuối lộ trạng thái sống** (*live RPC samples*, histogram lỗi).
4. **Chẩn đoán (*Diagnose*):**
   - *Chia để trị (*Bisection*):* Trên đường ống $N$ tầng, kiểm tra điểm giữa giúp cô lập tầng lỗi sau $O(\log_2 N)$ bước thay vì $O(N)$.
   - *Chuỗi "Cái gì – Ở đâu – Tại sao" (*What/Where/Why*):* Ví dụ cụm **Spanner** *timeout* hàng loạt $\to$ CPU 100% $\to$ *profiling* chỉ vào hàm sắp xếp log *checkpoint* $\to$ thủ phạm là *regex backtracking* hàm mũ $\to$ thay bằng **RE2** đảm bảo tuyến tính $O(n)$.
   - *"Ai chạm vào nó sau cùng?" (*What Touched It Last*):* Đánh dấu mốc triển khai mã nguồn và cấu hình trực tiếp trên đồ thị lỗi.
5. **Kiểm chứng & Xử lý (*Test & Treat*):** Thiết kế phép thử loại trừ lẫn nhau, ưu tiên giả thuyết xác suất cao và đơn giản nhất (*Dao cạo Occam* — *"nghe tiếng vó ngựa, nghĩ tới ngựa chứ không phải ngựa vằn"*). Cảnh giác **yếu tố gây nhiễu (*confounding factors*)** (tường lửa chặn từ máy trạm khác với từ máy chủ ứng dụng) và **tác dụng phụ của thử nghiệm chủ động** (bật debug log tự làm tăng độ trễ). Ghi chép mốc thời gian đầy đủ, trân trọng **Kết quả Âm tính (*Negative Results*)** vì chứng minh điều gì *sai* giúp cả tổ chức không lặp lại ngõ cụt.
6. **Chữa trị & Hậu kiểm (*Cure & Postmortem*):** Xác nhận các nhân tố nhân quả đồng thời, khắc phục triệt để và viết *blameless postmortem*.

:::concept Nghiên cứu Tình huống Kinh điển: Bẫy Tương quan Giả trên Google App Engine
Một ứng dụng CMS trên **App Engine** đột ngột tăng độ trễ **$10\times$**, CPU và số instance tăng **$4\times$** vào thứ Bảy (không tăng tải, không deploy, các ứng dụng khác bình thường).
1. **Tương quan giả (*Spurious Correlation*):** Lập trình viên thấy gọi `merge_join` tới datastore tăng trùng thời điểm nên suy đoán thiếu chỉ mục (*composite index*).
2. **Bác bỏ bằng Dapper:** Truy vết yêu cầu cho thấy cả tải **ảnh tĩnh** (không gọi datastore) cũng chậm tương đương, bác bỏ giả thuyết `merge_join`. Dapper lộ ra khoảng trống bí ẩn **$250\text{ ms}$** im lặng trước RPC memcache đầu tiên.
3. **Triage trước Ngày Ra mắt:** SRE tạm nâng lên loại instance CPU mạnh nhất để giữ độ trễ chấp nhận được cho lễ ra mắt.
4. **Nguyên nhân Gốc:** Chèn đo đạc nội bộ phát hiện một lỗi cũ sinh bản ghi *whitelist* vào datastore mỗi khi truy cập đường dẫn đặc biệt. Một **máy quét bảo mật tự động** đã sinh hàng nghìn bản ghi rác trong 30 phút, khiến vòng lặp tuyến tính $O(K)$ quét *whitelist cache* trong RAM trên mọi yêu cầu làm nghẽn CPU mà không phát sinh RPC nào. Bài học: *tương quan không phải nhân quả*, và *tải không đổi số lượng vẫn có thể thay đổi hoàn toàn tính chất*.
:::

---

:::modern2026 Từ Borgmon/Dapper đến Monarch, Continuous Profiling & AIOps (2026) | status=evolved
Kiến trúc cảnh báo chuỗi thời gian, lịch trực bền vững và chẩn đoán giả thuyết–diễn dịch của Google đã nâng cấp mạnh mẽ về công cụ đến năm 2026:

**1. Từ Borgmon Phân tầng sang Monarch, Thanos/Mimir & VictoriaMetrics:**
Google thay Borgmon bằng **Monarch** — cơ sở dữ liệu chuỗi thời gian đa vùng toàn cầu. Ngoài mã nguồn mở, **Prometheus + Thanos / Grafana Mimir / VictoriaMetrics** cung cấp truy vấn toàn cục trên Object Storage với thuật toán nén Gorilla/XOR giảm chi phí từ 24 bytes/mẫu xuống chỉ còn $1.2\text{--}2\text{ bytes/sample}$.

**2. Continuous Profiling (eBPF) lấp đầy "Khoảng trống 250 ms" của Dapper:**
Dapper từng bất lực trước 250 ms CPU nội bộ không sinh RPC. Đến năm 2026, **Continuous Profiling** qua **eBPF** (Parca, Grafana Pyroscope, Cloud Profiler) lấy mẫu ngăn xếp CPU/RAM toàn cụm với phụ phí $< 1\%$, hiển thị ngay *flame graph* trên môi trường sản xuất không cần sửa mã.

**3. On-Call & Chẩn đoán Sự cố có Hỗ trợ AI:**
Trợ lý AI tự động đối chiếu mốc deploy, lọc nhiễu cảnh báo và tóm tắt dấu vết OpenTelemetry khi sự cố xảy ra. Tuy vậy, phương pháp **Giả thuyết–Diễn dịch** càng trở nên cốt lõi: kỹ sư SRE không bao giờ tin mù quáng vào suy đoán xác suất của LLM mà phải kiểm chứng thực nghiệm từng giả thuyết để tránh các bẫy tương quan giả thế hệ mới.
:::
