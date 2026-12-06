# Chương 3: Tiến trình (VI), Gắn Cổng Dịch vụ (VII) & Tính Đồng thời (VIII)

## VI. Tiến trình (Processes)

### Thực thi ứng dụng dưới dạng một hoặc nhiều tiến trình không trạng thái

Ứng dụng được thực thi trong môi trường vận hành dưới dạng một hoặc nhiều *tiến trình* (*processes*).

Trong trường hợp đơn giản nhất, mã nguồn là một kịch bản độc lập (*stand-alone script*), môi trường thực thi là máy tính xách tay cục bộ của lập trình viên có cài đặt sẵn trình thực thi ngôn ngữ, và tiến trình được khởi chạy thông qua dòng lệnh (ví dụ: `python my_script.py`). Ở đầu kia của quang phổ, một bản triển khai sản xuất của một ứng dụng phức tạp có thể sử dụng nhiều [loại tiến trình, được khởi tạo thành không hoặc nhiều tiến trình đang chạy](#viii-tinh-dong-thoi-concurrency) (*process types, instantiated into zero or more running processes*).

**Các tiến trình của ứng dụng mười hai nhân tố là không trạng thái (*stateless*) và [không chia sẻ tài nguyên cục bộ (share-nothing)](http://en.wikipedia.org/wiki/Shared_nothing_architecture).** Bất kỳ dữ liệu nào cần được lưu giữ bền vững (*persist*) đều phải được lưu trữ trong một [dịch vụ hậu phương có trạng thái](#iv-dich-vu-hau-phuong-backing-services) (*stateful backing service*), điển hình là một cơ sở dữ liệu.

Không gian bộ nhớ hoặc hệ thống tệp của tiến trình có thể được sử dụng như một bộ nhớ đệm ngắn hạn, phục vụ trong phạm vi một giao dịch duy nhất (*single-transaction cache*). Ví dụ: tải xuống một tệp lớn, xử lý trên tệp đó, rồi lưu kết quả của phép xử lý vào cơ sở dữ liệu. Ứng dụng mười hai nhân tố **không bao giờ giả định** rằng bất cứ thứ gì được lưu đệm trong bộ nhớ hay trên đĩa cứng sẽ còn khả dụng cho một yêu cầu (*request*) hoặc tác vụ (*job*) trong tương lai — khi có nhiều tiến trình thuộc mỗi loại đang cùng chạy, khả năng rất cao là yêu cầu kế tiếp sẽ được phục vụ bởi một tiến trình khác. Ngay cả khi chỉ chạy một tiến trình duy nhất, một lần khởi động lại (kích hoạt bởi việc triển khai mã mới, thay đổi cấu hình, hoặc môi trường thực thi di dời tiến trình sang một máy vật lý khác) thường sẽ xóa sạch toàn bộ trạng thái cục bộ (như bộ nhớ RAM và hệ thống tệp).

Các công cụ đóng gói tài nguyên tĩnh (*asset packagers*) như [django-assetpackager](http://code.google.com/p/django-assetpackager/) sử dụng hệ thống tệp làm bộ nhớ đệm cho các tài nguyên đã biên dịch. Một ứng dụng mười hai nhân tố ưu tiên thực hiện việc biên dịch này trong [giai đoạn biên dịch](#v-bien-dich-phat-hanh-thuc-thi-build-release-run) (*build stage*). Các công cụ đóng gói tài nguyên như [Jammit](http://documentcloud.github.io/jammit/) và [Rails asset pipeline](http://ryanbigg.com/guides/asset_pipeline.html) đều có thể được cấu hình để đóng gói tài nguyên ngay trong giai đoạn biên dịch.

Một số hệ thống web dựa vào cơ chế **["phiên dính" (sticky sessions)](http://en.wikipedia.org/wiki/Load_balancing_%28computing%29#Persistence)** — tức là lưu đệm dữ liệu phiên làm việc của người dùng trong bộ nhớ của tiến trình ứng dụng và kỳ vọng các yêu cầu tiếp theo từ cùng một khách truy cập sẽ được định tuyến về đúng tiến trình đó. **Sticky sessions là một sự vi phạm nguyên tắc mười hai nhân tố và không bao giờ nên được sử dụng hay phụ thuộc vào.** Dữ liệu trạng thái phiên (*session state data*) là ứng cử viên lý tưởng cho một kho dữ liệu hỗ trợ thời gian hết hạn (*time-expiration*), chẳng hạn như [Memcached](http://memcached.org/) hoặc [Redis](http://redis.io/).

:::concept Kiến trúc Share-Nothing & Bài toán Sticky Session
Trong lý thuyết hệ thống phân tán, kiến trúc **Share-Nothing** yêu cầu mỗi nút xử lý (tiến trình/container) độc lập hoàn toàn về bộ nhớ RAM và ổ đĩa cục bộ, không chia sẻ trạng thái ghi được với các nút ngang hàng khác:

- **Vì sao Sticky Session phá hỏng khả năng mở rộng và chịu lỗi?**
  1. **Mất cân bằng tải (Hot-spotting):** Các người dùng tích cực (power users) bị ghim cứng vào một vài tiến trình nhất định khiến các nút đó quá tải CPU/RAM, trong khi các nút mới vừa được scale-out lại rảnh rỗi.
  2. **Mất phiên hàng loạt khi triển khai hoặc lỗi nút:** Mỗi khi thực hiện *rolling update* hoặc một nút gặp sự cố, toàn bộ người dùng đang gắn với tiến trình đó bị đăng xuất đột ngột hoặc mất giỏ hàng, gây ra cơn bão đăng nhập lại (*thundering herd*).
- **Hai mô hình quản lý phiên chuẩn mực thay thế:**
  - **Externalized Session Store (Redis / Valkey / DynamoDB):** Trình duyệt chỉ giữ một `session_id` ngẫu nhiên mật mã trong cookie `HttpOnly; Secure`; mọi tiến trình web đều tra cứu trạng thái phiên từ kho ngoài có TTL (hỗ trợ thu hồi phiên tức thì khi người dùng đăng xuất hoặc bị xâm nhập).
  - **Self-contained Signed Tokens (JWT / PASETO):** Trạng thái danh tính tối thiểu được ký số và lưu ngay phía client (không tốn vòng tra cứu kho phiên trên mỗi request), kết hợp danh sách thu hồi ngắn hạn (*revocation list*) hoặc *refresh token* lưu tại backing service khi cần kiểm soát chặt chẽ.
:::

---

## VII. Gắn cổng dịch vụ (Port binding)

### Xuất bản dịch vụ thông qua cơ chế gắn cổng

Các ứng dụng web đôi khi được thực thi bên trong một bộ chứa máy chủ web (*webserver container*). Ví dụ, các ứng dụng PHP có thể chạy dưới dạng một module bên trong [Apache HTTPD](http://httpd.apache.org/), hoặc các ứng dụng Java có thể chạy bên trong [Tomcat](http://tomcat.apache.org/).

**Ứng dụng mười hai nhân tố hoàn toàn tự chứa (*completely self-contained*)** và không dựa vào việc tiêm một máy chủ web tại thời điểm thực thi (*runtime injection*) vào môi trường vận hành để tạo ra một dịch vụ hướng web. Ứng dụng web **xuất bản HTTP như một dịch vụ bằng cách gắn vào một cổng mạng (*binding to a port*)**, và lắng nghe các yêu cầu đi tới trên cổng đó.

Trong môi trường phát triển cục bộ, lập trình viên truy cập vào một địa chỉ URL dịch vụ như `http://localhost:5000/` để kết nối tới dịch vụ mà ứng dụng của họ xuất bản. Khi triển khai lên môi trường chạy thực tế, một tầng định tuyến (*routing layer*) sẽ đảm nhận việc định tuyến các yêu cầu từ tên miền công khai (*public-facing hostname*) tới các tiến trình web đã gắn cổng.

Điều này thường được hiện thực hóa bằng cách sử dụng [khai báo phụ thuộc](#ii-thanh-phan-phu-thuoc-dependencies) để thêm một thư viện máy chủ web trực tiếp vào ứng dụng, chẳng hạn như [Tornado](http://www.tornadoweb.org/) cho Python, [Thin](http://code.macournoyer.com/thin/) cho Ruby, hoặc [Jetty](http://www.eclipse.org/jetty/) cho Java và các ngôn ngữ chạy trên JVM khác. Toàn bộ quá trình này diễn ra hoàn toàn trong *không gian người dùng* (*user space*), tức là nằm ngay trong mã nguồn của ứng dụng. Hợp đồng duy nhất với môi trường thực thi là việc gắn vào một cổng để phục vụ yêu cầu.

HTTP không phải là dịch vụ duy nhất có thể được xuất bản thông qua cơ chế gắn cổng. Hầu như bất kỳ loại phần mềm máy chủ nào cũng có thể vận hành thông qua một tiến trình gắn vào một cổng và chờ các yêu cầu đi tới. Các ví dụ bao gồm [ejabberd](http://www.ejabberd.im/) (giao tiếp bằng giao thức [XMPP](http://xmpp.org/)), và [Redis](http://redis.io/) (giao tiếp bằng [giao thức Redis](http://redis.io/topics/protocol)).

Cũng cần lưu ý rằng cách tiếp cận gắn cổng này đồng nghĩa với việc **một ứng dụng có thể trở thành [dịch vụ hậu phương](#iv-dich-vu-hau-phuong-backing-services) cho một ứng dụng khác**, chỉ bằng cách cung cấp URL của ứng dụng hậu phương đó như một đầu mối định danh tài nguyên trong [cấu hình](#iii-cau-hinh-config) của ứng dụng tiêu thụ.

---

## VIII. Tính đồng thời (Concurrency)

### Mở rộng quy mô theo chiều ngang thông qua mô hình tiến trình

Bất kỳ chương trình máy tính nào, một khi được khởi chạy, đều được biểu diễn bằng một hoặc nhiều tiến trình (*processes*). Các ứng dụng web đã trải qua nhiều hình thái thực thi tiến trình khác nhau. Ví dụ, các tiến trình PHP chạy dưới dạng các tiến trình con của Apache, được khởi tạo theo nhu cầu dựa trên lưu lượng yêu cầu. Các tiến trình Java lại đi theo hướng ngược lại, với JVM cung cấp một siêu tiến trình khổng lồ (*massive uberprocess*) chiếm giữ một khối tài nguyên hệ thống lớn (CPU và bộ nhớ) ngay khi khởi động, và quản lý tính đồng thời ở bên trong bằng các luồng (*threads*). Trong cả hai trường hợp, các tiến trình đang chạy chỉ hiển lộ một cách tối thiểu trước mắt các lập trình viên phát triển ứng dụng.

```text
  Workload Diversity (Process Types) --->
  +------------+    +--------------+    +-------------+
  |    web     |    |    worker    |    |    clock    |
  | (HTTP API) |    | (Async Jobs) |    | (Scheduler) |
  +------------+    +--------------+    +-------------+
  | [web.1]    |    | [worker.1]   |    | [clock.1]   |   |
  | [web.2]    |    | [worker.2]   |    +-------------+   | Scale Out
  | [web.3]    |    | [worker.3]   |                      | (Running
  | [web.4]    |    | [worker.4]   |                      | Processes)
  +------------+    | [worker.5]   |                      v
                    +--------------+
```

*(Minh họa nguyên tác: Quy mô được biểu diễn bằng số lượng tiến trình đang chạy; sự đa dạng khối lượng công việc được biểu diễn bằng các loại tiến trình.)*

**Trong ứng dụng mười hai nhân tố, tiến trình là công dân hạng nhất (*first class citizen*).** Các tiến trình trong ứng dụng mười hai nhân tố kế thừa mạnh mẽ từ [mô hình tiến trình Unix dành cho việc chạy các dịch vụ nền (service daemons)](https://adam.herokuapp.com/past/2011/5/9/applying_the_unix_process_model_to_web_apps/). Sử dụng mô hình này, lập trình viên có thể thiết kế kiến trúc ứng dụng để xử lý các khối lượng công việc đa dạng bằng cách phân giao mỗi loại công việc cho một *loại tiến trình* (*process type*). Ví dụ, các yêu cầu HTTP có thể do tiến trình `web` đảm nhiệm, còn các tác vụ chạy nền tốn thời gian do tiến trình `worker` đảm nhiệm.

Điều này không loại trừ việc từng tiến trình đơn lẻ tự xử lý đa nhiệm nội bộ (*internal multiplexing*), thông qua các luồng (*threads*) bên trong máy ảo thực thi, hoặc mô hình bất đồng bộ/hướng sự kiện (*async/evented model*) thấy trong các công cụ như [EventMachine](https://github.com/eventmachine/eventmachine), [Twisted](http://twistedmatrix.com/trac/) hoặc [Node.js](http://nodejs.org/). Nhưng một máy ảo đơn lẻ chỉ có thể mở rộng đến một giới hạn nhất định (*mở rộng theo chiều dọc — vertical scale*), vì vậy ứng dụng cũng bắt buộc phải có khả năng trải rộng trên nhiều tiến trình chạy trên nhiều máy vật lý khác nhau.

Mô hình tiến trình thực sự tỏa sáng khi đến lúc cần mở rộng quy mô theo chiều ngang (*scale out*). Bản chất [không chia sẻ cục bộ và có thể phân hoạch ngang của các tiến trình mười hai nhân tố](#vi-tien-trinh-processes) đồng nghĩa với việc bổ sung thêm năng lực xử lý đồng thời là một thao tác đơn giản và đáng tin cậy. Mảng gồm các loại tiến trình và số lượng tiến trình của mỗi loại được gọi là *đội hình tiến trình* (*process formation*).

Các tiến trình của ứng dụng mười hai nhân tố **[không bao giờ được tự chạy nền (daemonize)](http://dustin.github.com/2010/02/28/running-processes.html) hay tự ghi tệp PID (*PID files*)**. Thay vào đó, hãy giao phó cho trình quản lý tiến trình của hệ điều hành (chẳng hạn như [systemd](https://www.freedesktop.org/wiki/Software/systemd/), một trình quản lý tiến trình phân tán trên nền tảng đám mây, hoặc một công cụ như [Foreman](http://blog.daviddollar.org/2011/05/06/introducing-foreman.html) trong môi trường phát triển) để quản lý [các luồng đầu ra](#xi-nhat-ky-he-thong-logs), phản hồi khi tiến trình gặp sự cố sập, và xử lý các thao tác khởi động lại cũng như tắt máy do người dùng khởi xướng.

:::concept Process Model (web / worker / clock) vs. Đa luồng & Vòng lặp Sự kiện (Async Event Loop)
Một hiểu lầm kinh điển khi đọc Nhân tố VIII là cho rằng 12-Factor cấm dùng đa luồng hoặc lập trình bất đồng bộ. Thực tế, kiến trúc hiệu năng cao luôn kết hợp **hai tầng đồng thời song song**:

1. **Tầng vi mô (Trong một tiến trình — Intra-process Concurrency):** Tối ưu hóa tận dụng CPU và I/O trên một đơn vị thực thi bằng *OS Threads* (Java/C++/Rust), *M:N Green Threads / Coroutines* (Go goroutines, Java 21+ Virtual Threads / Project Loom, Erlang processes), hoặc *Non-blocking Async Event Loop* (Node.js `libuv`, Python `asyncio`/Uvicorn, Rust `tokio`). Tầng này giảm mạnh bộ nhớ tiêu thụ trên mỗi kết nối đồng thời, đặc biệt hiệu quả với khối lượng công việc thiên về I/O (*I/O-bound*).
2. **Tầng vĩ mô (Đa tiến trình phân tán — Inter-process / Process Formation):** Chia ứng dụng thành các vai trò độc lập (`web`, `worker`, `clock`/`scheduler`, `consumer`) và nhân bản chúng trên nhiều máy chủ khác nhau. Khi hàng đợi xử lý video tăng đột biến, bạn chỉ cần tăng số lượng `worker` từ 4 lên 40 mà không phải lãng phí tài nguyên cho `web`.

**Tại sao tuyệt đối không `daemonize` (double-fork) và không ghi PID file?**
Trong kỷ nguyên `systemd` và Container (Docker/Kubernetes), tiến trình ứng dụng chạy ở tiền cảnh (*foreground*) đóng vai trò là **PID 1** (hoặc tiến trình con trực tiếp của trình giám sát). Nếu ứng dụng tự *daemonize* bằng cách `fork()` rồi cho tiến trình cha thoát ra, trình quản lý container (`containerd`/`kubelet`) sẽ tưởng rằng ứng dụng đã kết thúc và lập tức tiêu diệt toàn bộ container! Việc chạy tiền cảnh đảm bảo trình điều phối luôn nắm chính xác trạng thái sống/chết, thu trọn luồng `stdout`/`stderr` và gửi tín hiệu `SIGTERM` trực tiếp.
:::

---

:::modern2026 Stateless Pods, Gateway API/eBPF, KEDA, Serverless & Sự trở lại của Trạng thái qua Durable Execution (2026) | status=valid
Bộ ba Nhân tố VI (Processes), VII (Port Binding) và VIII (Concurrency) là phần **bền bỉ và chính xác bậc nhất** của toàn bộ tuyên ngôn 12-Factor. Chúng gần như trở thành đặc tả kỹ thuật mặc định của Kubernetes và điện toán đám mây hiện đại:

**1. Kubernetes Stateless Pods & Gateway API / Envoy / Cilium eBPF:**
- Kiến trúc triển khai ứng dụng web kiểu nhúng vào Apache `mod_php` hay Tomcat WAR chia sẻ gần như đã biến mất khỏi các hệ thống mới; thay vào đó là mô hình **self-contained port binding** tuyệt đối (Go `net/http`, Rust `axum`, Spring Boot nhúng Tomcat/Netty, Node/Fastify, Python Uvicorn/Granian chạy độc lập trong container và lắng nghe một cổng cố định).
- Tầng định tuyến mà Adam Wiggins nhắc tới ở Nhân tố VII nay tiến hóa thành **Kubernetes Gateway API** kết hợp **Envoy Proxy** và **Cilium eBPF** (Service Mesh không sidecar / Ambient Mesh). Toàn bộ TLS termination, định tuyến L7, cân bằng tải, rate limiting và mTLS được tách rời khỏi mã ứng dụng — ứng dụng chỉ cần gắn đúng một cổng cục bộ thuần túy.

**2. Tự động Co giãn Ngang theo Sự kiện (HPA & KEDA):**
Khái niệm *process formation* (`web`, `worker`) ngày nay ánh xạ trực tiếp sang các tài nguyên Kubernetes `Deployment` riêng biệt có thể tự động co giãn độc lập:
- **HPA (Horizontal Pod Autoscaler):** Co giãn tiến trình `web` theo mức sử dụng CPU, bộ nhớ hoặc chỉ số độ trễ/RPS tùy chỉnh.
- **KEDA (Kubernetes Event-driven Autoscaling):** Co giãn tiến trình `worker` dựa trực tiếp trên độ sâu hàng đợi (Kafka consumer lag, RabbitMQ queue length, AWS SQS messages) và hỗ trợ **scale-to-zero** (giảm về `0` bản sao khi không có việc để tiết kiệm 100% chi phí nhàn rỗi).

**3. Serverless & Edge Compute đẩy Stateless lên cực hạn:**
Các nền tảng như **AWS Lambda** (Firecracker microVMs), **Google Cloud Run** và **Cloudflare Workers / Fastly Compute** (V8 Isolates / WebAssembly) hiện thực hóa triết lý *stateless + port/HTTP contract* đến mức lập trình viên thậm chí không còn phải tự quản lý vòng đời tiến trình hay cổng mạng — nền tảng khởi chạy thực thể trong vài mili-giây theo từng yêu cầu và thu hồi ngay khi rảnh.

**4. Sự trở lại có kiểm soát của Trạng thái Phân tán: Durable Execution & Actors:**
Một xu hướng quan trọng của năm 2026 là sự thừa nhận rằng kiến trúc *stateless thuần túy* rất vất vả khi giải quyết các bài toán luồng nghiệp vụ dài ngày (quy trình thanh toán đa bước, điều phối AI Agent chạy nhiều giờ, ứng dụng cộng tác thời gian thực hay game server). Thay vì quay lại anti-pattern lưu trạng thái mong manh trong RAM như trước 2011, ngành công nghiệp đã phát triển các mô hình **trạng thái có kiểm soát ở tầng nền tảng**:
- **Durable Execution (`Temporal`, `Restate`, `Inngest`):** Mã nghiệp vụ viết như tiến trình tuyến tính bình thường nhưng mọi bước thực thi đều được ghi vào nhật ký sự kiện bền vững (*event history*). Nếu worker chết giữa chừng, một worker khác sẽ tự động phát lại (*replay*) và khôi phục chính xác trạng thái biến cục bộ tại điểm dừng.
- **Distributed Actors & Colocated State (`Cloudflare Durable Objects`, `Microsoft Orleans`, `Akka`):** Gắn trạng thái bền vững đơn luồng (SQLite/KV nhúng được nhân bản tự động) ngay sát nút tính toán tại Edge, vừa đạt độ trễ cực thấp vừa không bị dính rủi ro mất dữ liệu hay tranh chấp đồng thời của Sticky Session cổ điển.
:::
