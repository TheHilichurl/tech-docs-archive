# Chương 2: Cấu hình (III), Dịch vụ Hậu phương (IV) & Build–Release–Run (V)

## III. Cấu hình (Config)

### Lưu trữ cấu hình trong môi trường

*Cấu hình* (*config*) của một ứng dụng là tất cả mọi thứ có khả năng thay đổi giữa các [bản triển khai](#i-co-so-ma-nguon-codebase) (*deploys* — như staging, production, môi trường lập trình viên, v.v.). Điều này bao gồm:

- Các đầu mối định danh tài nguyên (*resource handles*) trỏ tới cơ sở dữ liệu, Memcached và các [dịch vụ hậu phương](#iv-dich-vu-hau-phuong-backing-services) khác;
- Thông tin xác thực (*credentials*) truy cập vào các dịch vụ bên ngoài như Amazon S3 hoặc Twitter;
- Các giá trị đặc thù theo từng bản triển khai, chẳng hạn như tên miền chuẩn (*canonical hostname*) của bản triển khai đó.

Đôi khi các ứng dụng lưu trữ cấu hình dưới dạng các hằng số ngay trong mã nguồn. Đây là một sự vi phạm nguyên tắc mười hai nhân tố, vốn đòi hỏi **sự tách biệt nghiêm ngặt giữa cấu hình và mã nguồn**. Cấu hình thay đổi đáng kể giữa các bản triển khai, trong khi mã nguồn thì không.

Một phép thử quỳ (*litmus test*) để kiểm tra xem một ứng dụng đã tách toàn bộ cấu hình ra khỏi mã nguồn đúng cách hay chưa là: **liệu cơ sở mã nguồn đó có thể được công khai thành mã nguồn mở (*open source*) vào bất kỳ thời điểm nào mà không làm lộ bất kỳ thông tin xác thực nào hay không.**

Lưu ý rằng định nghĩa về *"cấu hình"* này **không** bao gồm cấu hình nội bộ của ứng dụng, chẳng hạn như tệp `config/routes.rb` trong Rails, hoặc cách [các module mã nguồn được kết nối với nhau](http://docs.spring.io/spring/docs/current/spring-framework-reference/html/beans.html) trong [Spring](http://spring.io/). Loại cấu hình này không thay đổi giữa các bản triển khai, và do đó tốt nhất nên đặt ngay trong mã nguồn.

Một cách tiếp cận khác đối với cấu hình là sử dụng các tệp cấu hình không được đưa vào hệ thống quản lý phiên bản (*revision control*), chẳng hạn như `config/database.yml` trong Rails. Đây là một bước tiến lớn so với việc dùng các hằng số lưu trong kho mã nguồn, nhưng vẫn còn nhiều điểm yếu: rất dễ vô tình commit nhầm tệp cấu hình lên kho mã nguồn; các tệp cấu hình có xu hướng nằm rải rác ở nhiều vị trí và theo nhiều định dạng khác nhau, khiến việc quan sát và quản lý tập trung toàn bộ cấu hình trở nên khó khăn. Hơn nữa, các định dạng này thường phụ thuộc vào từng ngôn ngữ hoặc framework cụ thể.

**Ứng dụng mười hai nhân tố lưu trữ cấu hình trong các *biến môi trường*** (*environment variables*, thường gọi tắt là *env vars* hoặc *env*). Biến môi trường rất dễ thay đổi giữa các bản triển khai mà không cần sửa bất kỳ dòng mã nào; không giống như tệp cấu hình, gần như không có nguy cơ vô tình commit nhầm chúng vào kho mã nguồn; và khác với các tệp cấu hình tùy biến hay những cơ chế cấu hình đặc thù như Java System Properties, biến môi trường là một chuẩn mực độc lập với cả ngôn ngữ lập trình lẫn hệ điều hành.

Một khía cạnh khác của quản lý cấu hình là việc nhóm cấu hình (*grouping*). Đôi khi các ứng dụng gom cấu hình thành các nhóm đặt tên sẵn (thường gọi là các *"environments"*) đặt theo tên các bản triển khai cụ thể, chẳng hạn như môi trường `development`, `test` và `production` trong Rails. Phương pháp này không thể mở rộng một cách gọn gàng: khi ngày càng có nhiều bản triển khai được tạo ra, lại phải sinh thêm các tên môi trường mới như `staging` hay `qa`. Khi dự án lớn hơn nữa, lập trình viên có thể tạo thêm các môi trường đặc biệt của riêng họ như `joes-staging`, dẫn đến hiện tượng bùng nổ tổ hợp cấu hình (*combinatorial explosion*) khiến việc quản lý các bản triển khai trở nên cực kỳ mong manh và dễ vỡ.

Trong một ứng dụng mười hai nhân tố, các biến môi trường là các nút điều khiển chi tiết (*granular controls*), mỗi biến hoàn toàn trực giao (*orthogonal*) với các biến môi trường khác. Chúng không bao giờ được gom nhóm thành các *"environments"*, mà thay vào đó được quản lý độc lập cho từng bản triển khai. Đây là một mô hình có thể mở rộng mượt mà khi ứng dụng tự nhiên phát triển thành nhiều bản triển khai hơn trong suốt vòng đời của nó.

---

## IV. Dịch vụ hậu phương (Backing services)

### Xem các dịch vụ hậu phương như các tài nguyên gắn kèm

Một *dịch vụ hậu phương* (*backing service*) là bất kỳ dịch vụ nào mà ứng dụng tiêu thụ qua mạng như một phần trong hoạt động bình thường của nó. Các ví dụ bao gồm hệ quản trị dữ liệu (*datastores* như [MySQL](http://dev.mysql.com/) hay [CouchDB](http://couchdb.apache.org/)), hệ thống truyền tin/hàng đợi (*messaging/queueing systems* như [RabbitMQ](http://www.rabbitmq.com/) hay [Beanstalkd](https://beanstalkd.github.io)), dịch vụ SMTP cho email gửi đi (như [Postfix](http://www.postfix.org/)), và hệ thống bộ nhớ đệm (như [Memcached](http://memcached.org/)).

Các dịch vụ hậu phương như cơ sở dữ liệu theo truyền thống thường do chính đội ngũ quản trị hệ thống triển khai môi trường chạy của ứng dụng trực tiếp quản lý. Bên cạnh những dịch vụ quản lý cục bộ (*locally-managed services*) này, ứng dụng cũng có thể sử dụng các dịch vụ do bên thứ ba cung cấp và vận hành. Các ví dụ bao gồm dịch vụ SMTP (như [Postmark](http://postmarkapp.com/)), dịch vụ thu thập số liệu giám sát (như [New Relic](http://newrelic.com/) hay [Loggly](http://www.loggly.com/)), dịch vụ lưu trữ tài sản nhị phân (như [Amazon S3](http://aws.amazon.com/s3/)), và thậm chí cả các dịch vụ hướng người dùng truy cập qua API (như [Twitter](http://dev.twitter.com/), [Google Maps](https://developers.google.com/maps/) hoặc [Last.fm](http://www.last.fm/api)).

**Mã nguồn của một ứng dụng mười hai nhân tố không tạo ra bất kỳ sự phân biệt nào giữa dịch vụ cục bộ và dịch vụ của bên thứ ba.** Đối với ứng dụng, cả hai đều là các *tài nguyên gắn kèm* (*attached resources*), được truy cập thông qua một URL hoặc một bộ định vị/thông tin xác thực khác lưu trong [cấu hình](#iii-cau-hinh-config). Một [bản triển khai](#i-co-so-ma-nguon-codebase) của ứng dụng mười hai nhân tố phải có khả năng hoán đổi một cơ sở dữ liệu MySQL cục bộ sang một cơ sở dữ liệu do bên thứ ba quản lý (như [Amazon RDS](http://aws.amazon.com/rds/)) mà không cần bất kỳ thay đổi nào đối với mã nguồn ứng dụng. Tương tự, một máy chủ SMTP cục bộ có thể được hoán đổi bằng một dịch vụ SMTP bên thứ ba (như Postmark) mà không phải sửa mã. Trong cả hai trường hợp, thứ duy nhất cần thay đổi là đầu mối định danh tài nguyên (*resource handle*) trong cấu hình.

Mỗi dịch vụ hậu phương riêng biệt là một *tài nguyên* (*resource*). Ví dụ, một cơ sở dữ liệu MySQL là một tài nguyên; hai cơ sở dữ liệu MySQL (được dùng cho việc phân mảnh dữ liệu — *sharding* — ở tầng ứng dụng) được tính là hai tài nguyên riêng biệt. Ứng dụng mười hai nhân tố xem các cơ sở dữ liệu này là những *tài nguyên gắn kèm*, thể hiện sự liên kết lỏng lẻo (*loose coupling*) của chúng với bản triển khai mà chúng đang được gắn vào.

```text
                        +------------------------+
                        |   Production Deploy    |
                        |  (Web / Worker App)    |
                        +-----------+------------+
                                    |
         +--------------+-----------+-----------+--------------+
         |              |                       |              |
   DATABASE_URL    CACHE_URL               SMTP_URL        S3_BUCKET_URL
         |              |                       |              |
         v              v                       v              v
  [Local / RDS]    [Memcached /          [Postfix /       [Amazon S3 /
   PostgreSQL]        Redis]              Postmark]       Object Store]
```

*(Minh họa nguyên tác: Một bản triển khai sản xuất được gắn kết lỏng lẻo với bốn dịch vụ hậu phương thông qua các resource handles trong cấu hình.)*

Các tài nguyên có thể được gắn vào (*attach*) và tháo rời (*detach*) khỏi các bản triển khai một cách tùy ý. Ví dụ, nếu cơ sở dữ liệu của ứng dụng gặp trục trặc do lỗi phần cứng, người quản trị ứng dụng có thể khởi tạo một máy chủ cơ sở dữ liệu mới được khôi phục từ bản sao lưu gần nhất. Cơ sở dữ liệu sản xuất hiện tại có thể được tháo ra, và cơ sở dữ liệu mới được gắn vào — tất cả đều không cần bất kỳ thay đổi nào đối với mã nguồn.

:::concept Nguyên lý Đảo ngược Phụ thuộc Hạ tầng (Infrastructure Dependency Inversion)
Nhân tố IV thực chất chính là hiện thân của nguyên lý **Đảo ngược Phụ thuộc (Dependency Inversion Principle)** trong thiết kế hướng đối tượng, nhưng được nâng lên tầm **kiến trúc hệ thống phân tán**:

- **Anti-pattern gắn chặt hạ tầng:** Ứng dụng đọc trực tiếp đường dẫn ổ đĩa cục bộ (ví dụ `/var/data/uploads/`), phụ thuộc vào Unix domain socket cố định trên localhost (`/var/run/mysqld/mysqld.sock`), hoặc chứa nhánh rẽ `if env == "prod": use_s3() else: use_local_disk()`. Kiểu thiết kế này phá vỡ khả năng di động và gây sai lệch nghiêm trọng giữa môi trường phát triển và sản xuất.
- **Giao ước qua giao thức mạng & URI chuẩn hóa:** Ứng dụng chỉ lập trình dựa trên một giao thức chuẩn (PostgreSQL wire protocol, Redis RESP, S3-compatible HTTP API, AMQP/Kafka protocol) và nhận điểm cuối kết nối (*endpoint*) từ cấu hình bên ngoài (`DATABASE_URL=postgres://...`, `S3_ENDPOINT=https://...`). Việc phía sau điểm cuối đó là một container MinIO trên laptop, một cụm Ceph tự vận hành trong trung tâm dữ liệu nội bộ, hay dịch vụ AWS S3 đa vùng địa lý trở nên hoàn toàn trong suốt đối với mã nghiệp vụ.
:::

---

## V. Biên dịch, Phát hành, Thực thi (Build, release, run)

### Tách biệt nghiêm ngặt giai đoạn biên dịch và giai đoạn thực thi

Một [cơ sở mã nguồn](#i-co-so-ma-nguon-codebase) được chuyển hóa thành một bản triển khai (không phải môi trường phát triển cục bộ) thông qua ba giai đoạn:

- **Giai đoạn biên dịch (*build stage*)** là một phép biến đổi chuyển kho mã nguồn thành một gói thực thi được gọi là một *bản dựng* (*build*). Sử dụng phiên bản mã nguồn tại một commit cụ thể do quy trình triển khai chỉ định, giai đoạn biên dịch tải về và đóng gói các [thành phần phụ thuộc](#ii-thanh-phan-phu-thuoc-dependencies), đồng thời biên dịch các tệp nhị phân và tài nguyên tĩnh (*assets*).
- **Giai đoạn phát hành (*release stage*)** lấy bản dựng do giai đoạn biên dịch tạo ra và kết hợp nó với [cấu hình](#iii-cau-hinh-config) hiện tại của bản triển khai. *Bản phát hành* (*release*) thu được chứa cả bản dựng lẫn cấu hình và sẵn sàng để thực thi ngay lập tức trong môi trường chạy.
- **Giai đoạn thực thi (*run stage*, còn gọi là *"runtime"*)** chạy ứng dụng trong môi trường thực thi bằng cách khởi chạy một tập hợp các [tiến trình](#vi-tien-trinh-processes) của ứng dụng dựa trên một bản phát hành được chọn.

```text
+----------+    Build Stage     +-------+    Release Stage    +---------+    Run Stage    +-----------+
| Codebase | -----------------> | Build | +-----------------> | Release | --------------> | Running   |
| (commit) |  fetch deps &      | (pkg) |   ^                 | (v100)  |  launch procs   | Processes |
+----------+  compile assets    +-------+   |                 +---------+                 +-----------+
                                            |
                                       +--------+
                                       | Config |
                                       +--------+
```

*(Minh họa nguyên tác: Mã nguồn trở thành một bản dựng, sau đó kết hợp với cấu hình để tạo ra một bản phát hành sẵn sàng thực thi.)*

**Ứng dụng mười hai nhân tố sử dụng sự tách biệt nghiêm ngặt giữa ba giai đoạn biên dịch, phát hành và thực thi.** Ví dụ, không thể thực hiện các thay đổi đối với mã nguồn ngay tại thời điểm thực thi (*runtime*), bởi vì không có cách nào lan truyền những thay đổi đó ngược trở lại giai đoạn biên dịch.

Các công cụ triển khai thường cung cấp các công cụ quản lý bản phát hành, đáng chú ý nhất là khả năng quay ngược về một bản phát hành trước đó (*rollback*). Ví dụ, công cụ triển khai [Capistrano](https://github.com/capistrano/capistrano/wiki) lưu trữ các bản phát hành trong một thư mục con tên là `releases`, trong đó bản phát hành hiện hành là một liên kết tượng trưng (*symlink*) trỏ tới thư mục của bản phát hành đang hoạt động. Lệnh `rollback` của nó giúp nhanh chóng quay về một bản phát hành trước đó một cách dễ dàng.

Mỗi bản phát hành phải luôn có một mã định danh duy nhất (*unique release ID*), chẳng hạn như dấu thời gian của lần phát hành (ví dụ `2011-04-06-20:32:17`) hoặc một số thứ tự tăng dần (ví dụ `v100`). Các bản phát hành tạo thành một **sổ cái chỉ-thêm-mới** (*append-only ledger*) và **một bản phát hành không thể bị chỉnh sửa sau khi đã được tạo ra**. Mọi thay đổi đều bắt buộc phải tạo ra một bản phát hành mới.

Giai đoạn biên dịch do các lập trình viên chủ động khởi xướng mỗi khi có mã nguồn mới cần triển khai. Ngược lại, quá trình thực thi tại runtime có thể diễn ra một cách tự động trong các tình huống như máy chủ khởi động lại, hoặc một tiến trình bị sập được trình quản lý tiến trình tự động khởi động lại. Vì vậy, **giai đoạn thực thi phải được giữ với ít thành phần chuyển động nhất có thể**, bởi bất kỳ trục trặc nào ngăn ứng dụng khởi chạy đều có thể khiến hệ thống sụp đổ vào lúc nửa đêm khi không có lập trình viên nào trực sẵn. Giai đoạn biên dịch có thể phức tạp hơn, vì mọi lỗi phát sinh ở đây luôn diễn ra ngay trước mắt lập trình viên đang điều khiển quá trình triển khai.

:::concept Tính Bất biến (Immutability) của Bản phát hành & Phòng chống Trôi dạt Cấu hình
Quy tắc *"một Release không bao giờ bị đột biến, mọi thay đổi tạo ra một Release mới"* đặt nền móng cho triết lý **Hạ tầng Bất biến (Immutable Infrastructure)**:

1. **Xóa sổ "Snowflake Servers" & Configuration Drift:** Khi kỹ sư SSH vào máy chủ production để sửa nóng một tệp `.py`, chạy thêm `pip install` hay vá trực tiếp tệp cấu hình, trạng thái thực tế của máy chủ bị lệch (*drift*) khỏi kho mã nguồn và công cụ triển khai. Lần tự động co giãn (*auto-scale*) tiếp theo hoặc khi máy chủ khởi động lại, sự thay đổi đó sẽ biến mất hoặc gây lỗi không thể tái hiện.
2. **Rollback tất định (Deterministic Rollback):** Vì bản phát hành là sự kết hợp bất biến giữa `(Build Artifact bất biến + Snapshot Config bất biến)`, việc rollback từ `v102` về `v101` không cần biên dịch lại mã nguồn, không phụ thuộc vào việc kho gói bên ngoài (`npm`, `PyPI`) có còn hoạt động vào lúc 3 giờ sáng hay không — hệ thống chỉ cần trỏ runtime quay lại gói `v101` đã được kiểm chứng.
3. **Phân tách lỗi tiền cảnh vs. hậu cảnh:** Bất kỳ bước tải gói mạng, biên dịch asset (Webpack/Vite), hay tối ưu hóa nặng nào nếu để xảy ra ở *Run stage* đều là quả bom nổ chậm khi cụm tự hồi phục (*self-healing*). Đẩy toàn bộ độ phức tạp về *Build stage* giúp *Run stage* trở nên đơn giản, nhanh chóng và đáng tin cậy tuyệt đối.
:::

---

:::modern2026 Bảo mật Bí mật 2026 (Vượt qua Env Vars thuần), Kubernetes Operators & GitOps | status=evolved
Ba nhân tố III, IV và V là khu vực có sự dịch chuyển mạnh mẽ nhất về mặt kỹ thuật bảo mật và tự động hóa nền tảng trong giai đoạn 2012–2026:

**1. Cảnh báo Bảo mật Nhân tố III: Vì sao KHÔNG NÊN lưu bí mật trực tiếp vào Biến môi trường thuần?**
Nguyên tác năm 2011 đề xuất đặt cả cấu hình thông thường lẫn bí mật (*credentials*, API keys, mật khẩu DB) vào biến môi trường (`env vars`). Ở thời điểm 2026, cách làm này cho **cấu hình không nhạy cảm** vẫn hoàn toàn hợp lệ, nhưng đối với **bí mật nhạy cảm (secrets)** lại bị xem là một lỗ hổng kiến trúc đáng kể:
- **Rò rỉ qua hệ thống tệp tiến trình & bộ nhớ:** Trên Linux, toàn bộ biến môi trường của một tiến trình được phơi bày dưới dạng văn bản thuần tại `/proc/self/environ` (và `/proc/<pid>/environ`). Chỉ cần một lỗ hổng đọc tệp cục bộ (*LFI / Path Traversal*) cũng đủ đánh cắp toàn bộ khóa API và mật khẩu cơ sở dữ liệu.
- **Kế thừa không kiểm soát sang tiến trình con:** Theo mặc định của lời gọi hệ thống `fork()`/`execve()`, mọi tiến trình con (như plugin bên thứ ba, công cụ CLI phụ trợ, script xử lý tệp) đều tự động thừa hưởng toàn bộ bảng biến môi trường của tiến trình cha.
- **Lộ qua Crash Dumps, Stack Traces & Giao diện gỡ lỗi:** Nhiều framework, công cụ APM/báo lỗi (Sentry cấu hình sai) hoặc trang chẩn đoán (`/debug`, `printenv`, `kubectl describe pod`) vô tình ghi toàn bộ biến môi trường vào nhật ký hoặc bảng điều khiển.
- **Khó xoay vòng bí mật (Secret Rotation):** Biến môi trường chỉ được nạp lúc tiến trình khởi tạo; muốn đổi mật khẩu DB bắt buộc phải khởi động lại toàn bộ tiến trình.

**Tiêu chuẩn Quản lý Bí mật năm 2026:**
- **Không dùng khóa tĩnh (Secretless / Workload Identity):** Chuẩn mực cao nhất là loại bỏ hoàn toàn API key tĩnh bằng **OIDC Workload Identity Federation** (AWS IAM Roles for Service Accounts / Pod Identity, GCP Workload Identity, Azure Workload Identity) và định danh mật mã ngắn hạn **SPIFFE / SPIRE** (chứng chỉ X.509 SVID tự xoay vòng mỗi vài giờ).
- **Bí mật động (Dynamic Secrets):** Dùng **HashiCorp Vault** (hoặc OpenBao) tự động sinh tài khoản và mật khẩu cơ sở dữ liệu độc nhất có thời hạn ngắn (TTL vài giờ) cho từng Pod, tự động thu hồi khi Pod bị hủy.
- **Gắn tệp bí mật trong RAM (`tmpfs`):** Dùng **External Secrets Operator (ESO)** hoặc **Secrets Store CSI Driver** đồng bộ bí mật từ AWS Secrets Manager / GCP Secret Manager / Vault và gắn vào container dưới dạng tệp chỉ-đọc nằm hoàn toàn trên bộ nhớ RAM (`tmpfs`, quyền `0400`), không bao giờ ghi xuống đĩa cứng vật lý và có thể xoay vòng động (*hot-reload*).

**2. Kubernetes `ConfigMap` & Operator Pattern cho Nhân tố IV (Backing Services):**
Trong hệ sinh thái Kubernetes 2026, cấu hình phi nhạy cảm được tách vào `ConfigMap`, còn vòng đời của Backing Services (khởi tạo, sao lưu, nâng cấp phiên bản, chuyển đổi dự phòng HA) được tự động hóa hoàn toàn bằng **Kubernetes Operators** (ví dụ **CloudNativePG** cho PostgreSQL, **Strimzi** cho Kafka) hoặc **Crossplane** / **AWS ACK** để cấp phát dịch vụ đám mây (RDS, S3, SQS) bằng mã khai báo YAML. Thông số kết nối được tự động chiếu (*project*) vào ứng dụng thông qua **Service Binding Specification** mà không cần quản trị viên sao chép thủ công.

**3. GitOps (`ArgoCD` / `FluxCD`) hiện thực hóa tuyệt đối Build–Release–Run:**
Thay cho Capistrano và symlink thư mục của năm 2012, chuẩn công nghiệp 2026 triển khai Nhân tố V thông qua **OCI Image Digest + GitOps**:
- **Build Stage:** CI dựng ảnh OCI bất biến và đẩy lên Registry với mã băm mật mã không thể giả mạo (`ghcr.io/org/app@sha256:9f86d0...`), tuyệt đối không dựa vào thẻ di động như `:latest`.
- **Release Stage:** Một kho Git khai báo cấu hình (*GitOps repo* dùng Helm/Kustomize) ghi nhận cặp `(image digest + ConfigMap/ExternalSecret refs)`. Mỗi commit trên nhánh môi trường chính là một mục bất biến trong **sổ cái Release** (*append-only ledger*) mà Adam Wiggins mô tả.
- **Run Stage:** Bộ điều phối **ArgoCD** hoặc **FluxCD** liên tục đối chiếu (*reconcile*) trạng thái thực tế của cụm Kubernetes với Git. Mọi chỉnh sửa thủ công trực tiếp trên cụm (*drift*) đều bị phát hiện và tự động hoàn nguyên; còn rollback chỉ đơn giản là một lệnh `git revert`.
:::
