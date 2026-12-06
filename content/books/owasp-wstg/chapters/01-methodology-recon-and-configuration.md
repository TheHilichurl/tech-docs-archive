# Chương 1: Phương pháp luận Kiểm thử OWASP, Trinh sát Bề mặt & Cấu hình Hạ tầng (INFO & CONF)

## 1.1. Tổng quan Khung Kiểm thử Bảo mật Web OWASP WSTG

Trong kỹ nghệ phần mềm hiện đại, việc kiểm thử bảo mật ứng dụng web không còn là một cổng kiểm duyệt đơn lẻ diễn ra ngay trước ngày phát hành (*pre-release gate*), mà là một tập hợp các hoạt động kiểm chứng liên tục, đồng bộ và có cấu trúc trong suốt vòng đời phát triển phần mềm bảo mật (*Secure Software Development Lifecycle — SSDLC*). **OWASP Web Security Testing Guide (WSTG)** là chuẩn mực mở hàng đầu cung cấp cả phương pháp luận tổng thể (*The OWASP Testing Framework*) lẫn danh mục kịch bản kiểm thử chuyên sâu cho ứng dụng web, API và hạ tầng triển khai.

Khác với các danh mục kiểm tra (*checklist*) tuyến tính cứng nhắc, khung kiểm thử WSTG tổ chức bảo mật thành **6 nhóm hoạt động cốt lõi** vận hành theo chu kỳ lặp và phản hồi hai chiều:

1. **Rà soát Yêu cầu và Chính sách Bảo mật (*Requirements & Policy Review*):** Thiết lập đường cơ sở kiểm soát (*security baseline*) dựa trên **OWASP ASVS** (*Application Security Verification Standard*) và chuẩn tuân thủ (PCI DSS v4.0, ISO/IEC 27001, SOC 2, GDPR). Mọi yêu cầu nghiệp vụ liên quan đến định danh, phân quyền, quản lý phiên, mật mã học, bảo mật chuỗi cung ứng và hạ tầng dạng mã (*IaC*) đều phải được lượng hóa thành tiêu chí chấp nhận kiểm thử được.
2. **Đánh giá Kiến trúc, Thiết kế và Mô hình hóa Mối đe dọa (*Design, Architecture & Threat Modeling*):** Phân tích ranh giới tin cậy (*trust boundaries*) giữa client SPA, API Gateway, microservices, dịch vụ đám mây và bên thứ ba. Thực hiện mô hình hóa mối đe dọa theo phương pháp **STRIDE** (*Spoofing, Tampering, Repudiation, Information Disclosure, Denial of Service, Elevation of Privilege*) ở cả hai cấp độ: toàn hệ thống khi thay đổi kiến trúc và cấp độ hạng mục công việc (*work-item threat modeling*) cho từng tính năng mới.
3. **Phân tích và Rà soát Mã nguồn (*Code-Level Review & Analysis*):** Kết hợp rà soát thủ công ở các điểm nóng (logic phân quyền, mật mã, xử lý phiên, bộ phân tích cú pháp) với tự động hóa ngay trong IDE và pipeline CI: **SAST** (*Static Application Security Testing*), **SCA** (*Software Composition Analysis*) phát hiện thư viện tồn tại CVE, và **Secret Scanning** ngăn chặn rò rỉ khóa bí mật trước khi commit vào kho mã nguồn.
4. **Kiểm thử Động và Kiểm thử Xâm nhập Phòng thủ (*Dynamic Testing & Defensive Penetration Testing*):** Vận hành **DAST** (*Dynamic Application Security Testing*) để rà quét tự động trên môi trường thực thi, đồng thời thực hiện kiểm thử thủ công theo kịch bản WSTG nhằm đánh giá lỗi logic nghiệp vụ, tương tác giữa các tầng hạ tầng và xác nhận mức độ khả thi thực tế của lỗ hổng.
5. **Tích hợp Kiểm thử Liên tục trong Pipeline CI/CD (*Continuous Integration Pipeline Testing*):** Gắn các cổng kiểm soát chất lượng bảo mật (*security quality gates*) theo từng pha: kiểm tra SAST/SCA/Secret Scanning ở pha *Build*; quét ảnh container, IaC và DAST ở môi trường *Staging*; và áp dụng ngưỡng chặn phát hành (*deployment blocking threshold*) dựa trên mức độ nghiêm trọng trước khi đẩy lên *Production*.
6. **Kiểm thử Liên tục và Kiểm thử Cộng đồng (*Continuous & Crowd-Sourced Testing*):** Duy trì giám sát vận hành (SIEM, phát hiện trôi cấu hình — *configuration drift*), tái kiểm định định kỳ và vận hành chương trình *Bug Bounty* hoặc *Vulnerability Disclosure Policy (VDP)* để phát hiện các biên huống mới xuất hiện khi mã nguồn và hạ tầng tiến hóa.

```mermaid
flowchart LR
    A["1. Yêu cầu & Chính sách\n(OWASP ASVS / Compliance)"] --> B["2. Thiết kế & Threat Modeling\n(STRIDE / Trust Boundaries)"]
    B --> C["3. Mã nguồn & Build CI\n(SAST · SCA · Secret Scan)"]
    C --> D["4. Staging & IaC/Container\n(DAST · Config Audit)"]
    D --> E["5. Kiểm thử Xâm nhập\n(WSTG Manual Verification)"]
    E --> F["6. Vận hành & Bug Bounty\n(SIEM · Drift Detection · VDP)"]
    F -.->|"Vòng phản hồi\nCập nhật Threat Model & Baseline"| A
    E -.->|"Bổ sung Rule SAST / Test Case"| C
```

### Ma trận Phân bổ Trách nhiệm và Chu kỳ Kiểm thử trong SSDLC

| Hoạt động Kiểm thử | Chu kỳ Thực hiện | Đơn vị Chủ trì | Mục tiêu Phát hiện Chính |
|---|---|---|---|
| Rà soát Yêu cầu & ASVS Baseline | Khi khởi tạo tính năng hoặc thay đổi pháp lý | Product + AppSec | Thiếu cơ chế kiểm soát kiến trúc ngay từ đặc tả |
| Mô hình hóa Mối đe dọa (STRIDE) | Khi thay đổi kiến trúc / từng User Story lớn | Architect + Dev + AppSec | Lỗ hổng thiết kế, ranh giới tin cậy mơ hồ |
| SAST, SCA, Secret Scanning | Liên tục trên mọi Commit / Pull Request | Developer + CI Automation | Mẫu mã không an toàn, thư viện có CVE, lộ khóa bí mật |
| Quét IaC, Container & Cấu hình | Mỗi bản dựng triển khai lên Staging | DevSecOps + Platform | Sai lệch cấu hình đám mây, đặc quyền quá rộng |
| DAST & Kiểm thử Thủ công WSTG | Theo chu kỳ phát hành / định kỳ hàng quý | AppSec / Pentester độc lập | Lỗi chuỗi khai thác, logic nghiệp vụ, sai lệch runtime |
| Giám sát Liên tục & Bug Bounty | 24/7 trên môi trường Production | SecOps + Cộng đồng nghiên cứu | Trôi cấu hình (*drift*), lỗ hổng zero-day và biên huống mới |

Trong phương pháp luận WSTG, kiểm thử được phân chia theo mức độ thông tin cung cấp cho kiểm thử viên: **Hộp đen (*Black-box*)** mô phỏng góc nhìn của thực thể bên ngoài không có mã nguồn; **Hộp xám (*Gray-box*)** kết hợp tài khoản người dùng nhiều vai trò, tài liệu đặc tả OpenAPI/GraphQL và sơ đồ kiến trúc — đây là mô hình đạt hiệu suất phát hiện lỗ hổng trên mỗi giờ kiểm thử cao nhất cho đội ngũ AppSec nội bộ; và **Hộp trắng (*White-box*)** có toàn quyền truy cập mã nguồn, cấu hình IaC và nhật ký máy chủ nhằm đảm bảo độ phủ tuyệt đối.

:::concept Giải nghĩa Kỹ thuật: Bản chất của Mô hình Phản hồi Hai chiều trong WSTG
Một sai lầm kinh điển khi áp dụng kiểm thử bảo mật là coi quy trình gồm các giai đoạn *Thu thập thông tin $\rightarrow$ Kiểm thử cấu hình $\rightarrow$ Kiểm thử xác thực $\rightarrow$ Kiểm thử tiêm mã* như một đường ống một chiều. Trong thực tế, kiểm thử WSTG là một **đồ thị lặp hướng đích**: một phát hiện ở giai đoạn `CONF` (chẳng hạn phát hiện tên miền phụ cũ hoặc tệp cấu hình sao lưu) sẽ mở rộng tức thì bản đồ bề mặt tấn công của giai đoạn `INFO`, từ đó làm lộ ra các điểm vào API hoặc cổng quản trị mới cần kiểm tra lại ở giai đoạn `ATHN` và `ATHZ`. Ngược lại, các phát hiện ở giai đoạn kiểm thử động phải được chuyển hóa thành luật kiểm tra tĩnh (như custom Semgrep rules) hoặc chính sách IaC (như OPA/Rego) để loại trừ vĩnh viễn lớp lỗi tương tự trong tương lai.
:::

---

## 1.2. Trinh sát Bề mặt Tấn công và Thu thập Thông tin (`WSTG-INFO-01` .. `WSTG-INFO-10`)

Trước khi đánh giá bất kỳ lỗ hổng kỹ thuật nào, đội ngũ phòng thủ phải trả lời câu hỏi nền tảng: *"Tổ chức của chúng ta thực sự đang phơi bày những gì ra Internet?"* Phân nhóm **Information Gathering (`WSTG-INFO`)** định nghĩa quy trình lập bản đồ toàn diện bề mặt tấn công (*Attack Surface Mapping*). Lưu ý rằng trong lịch sử chuẩn hóa WSTG (từ v4.2 sang nhánh cập nhật v5), một số hạng mục đã được tinh gọn và hợp nhất (ví dụ hợp nhất rà soát tên miền phụ và ứng dụng thành `WSTG-INFO-04: Attack Surface Identification`), nhưng toàn bộ 10 miền tri thức nền tảng từ `WSTG-INFO-01` đến `WSTG-INFO-10` đều giữ nguyên giá trị cốt lõi.

### Bảng Ánh xạ Hệ thống Các Hạng mục `WSTG-INFO`

| Mã WSTG | Tên Miền Kiểm thử | Mục tiêu Phòng thủ & Dữ liệu Cần Kiểm kê |
|---|---|---|
| `WSTG-INFO-01` | Trinh sát qua Công cụ Tìm kiếm (*Search Engine Reconnaissance*) | Phát hiện trang nội bộ, tài liệu nhạy cảm, thông số cấu hình hoặc tệp nhật ký vô tình bị chỉ mục hóa (*indexed*) bởi các bộ máy tìm kiếm công cộng. |
| `WSTG-INFO-02` | Nhận diện Dấu vân tay Máy chủ Web (*Fingerprint Web Server*) | Đánh giá mức độ rò rỉ thông tin chủng loại và phiên bản phần mềm máy chủ qua header `Server`, thứ tự header HTTP, phản hồi mã lỗi chuẩn và hành vi xử lý giao thức. |
| `WSTG-INFO-03` | Rà soát Siêu tệp Máy chủ Web (*Review Webserver Metafiles*) | Kiểm tra các tệp siêu dữ liệu chuẩn như `robots.txt`, `sitemap.xml`, `security.txt`, `/.well-known/*` xem có vô tình liệt kê đường dẫn quản trị hoặc điểm cuối chưa công khai hay không. |
| `WSTG-INFO-04` | Nhận diện Bề mặt Tấn công & Ứng dụng (*Attack Surface / Enumerate Applications*) | Khám phá đầy đủ tên miền, tên miền phụ (*subdomains*), máy chủ ảo (*Virtual Hosts*), cổng dịch vụ phi chuẩn và ứng dụng nằm ở đường dẫn gốc khác nhau (*base URL*). |
| `WSTG-INFO-05` | Rà soát Nội dung Trang Web (*Review Web Page Content*) | Kiểm tra mã nguồn HTML, nhận xét (*comments*), gói JavaScript (*JS bundles*), tệp `.map` (*source maps*) để phát hiện khóa API, đường dẫn ẩn, tham số gỡ lỗi hoặc thông tin kiến trúc nội bộ. |
| `WSTG-INFO-06` | Định danh Điểm vào Ứng dụng (*Identify Application Entry Points*) | Liệt kê toàn bộ kênh dữ liệu đi từ phía người dùng vào máy chủ: query string, path parameter, form body, JSON/XML/GraphQL payload, HTTP headers, cookies và tệp tải lên. |
| `WSTG-INFO-07` | Lập Bản đồ Luồng Thực thi (*Map Execution Paths*) | Dựng sơ đồ luồng chuyển trạng thái nghiệp vụ, định tuyến phía client (*SPA routes*), luồng xác thực nhiều bước và các nhánh xử lý có điều kiện. |
| `WSTG-INFO-08` | Nhận diện Framework Ứng dụng Web (*Fingerprint Web Framework*) | Xác định bộ khung phát triển (Spring, Django, Rails, Next.js, Laravel...) thông qua cookie mặc định, header đặc thù (`X-Powered-By`), cấu trúc đường dẫn tĩnh và mã lỗi đặc trưng. |
| `WSTG-INFO-09` | Nhận diện Ứng dụng Web Đóng gói (*Fingerprint Web Application*) | Phân biệt thành phần mã nguồn mở/thương mại (CMS, cổng thanh toán, kho quản trị) để đối chiếu chính xác với cơ sở dữ liệu lỗ hổng đã công bố (CVE). |
| `WSTG-INFO-10` | Lập Bản đồ Kiến trúc Ứng dụng (*Map Application Architecture*) | Tổng hợp toàn bộ sơ đồ lớp hạ tầng: DNS, CDN/WAF, Reverse Proxy, Load Balancer, Application Server, API Gateway, hàng đợi thông điệp và tầng dữ liệu. |

### Ba Nhân tố Khiến Tài sản Bị "Ẩn" Khỏi Tầm Nhìn Phòng thủ (`WSTG-INFO-04`)

Trong hạ tầng đám mây và lưu trữ chia sẻ hiện đại, mối quan hệ 1-1 giữa một địa chỉ IP và một ứng dụng web đã hoàn toàn biến mất. Theo phân tích của `WSTG-INFO-04`, một địa chỉ IP đơn lẻ có thể che giấu nhiều ứng dụng chưa được kiểm soát do ba nhân tố kỹ thuật:

1. **Khác biệt về Đường dẫn Gốc (*Different Base URL*):** Một máy chủ có thể không đặt ứng dụng ở gốc `/` mà gắn nhiều ứng dụng độc lập tại `/portal`, `/legacy-billing`, hoặc `/staging-api`. Nếu đội ngũ quản trị chỉ quét URL gốc, các ứng dụng con này trở thành "điểm mù" dễ bị lãng quên cập nhật vá lỗi.
2. **Cổng Dịch vụ Phi chuẩn (*Non-standard Ports*):** Dịch vụ HTTP/HTTPS không bắt buộc chỉ lắng nghe trên cổng `80` và `443`. Các cổng quản trị trung gian (`8000`, `8080`, `8443`, `9000`, `9090` cho giao diện metrics/actuator) thường bị mở nhầm trên nhóm bảo mật (*Security Group*) công cộng. Đánh giá phòng thủ cần kiểm kê toàn bộ không gian cổng TCP ($0..65535$) đối với các IP biên (*edge IPs*) thuộc phạm vi cho phép và xác minh danh tính giao thức thực sự đằng sau mỗi cổng mở.
3. **Máy chủ Ảo dựa trên HTTP `Host` Header và TLS SNI (*Virtual Hosts*):** Một địa chỉ IP duy nhất có thể phục vụ hàng chục ứng dụng thông qua phân giải trường `Host` ở tầng HTTP/1.1 (RFC 9110) và trường **SNI** (*Server Name Indication*) ở tầng bắt tay TLS. Nếu chỉ truy cập trực tiếp bằng địa chỉ IP, máy chủ thường trả về trang mặc định hoặc lỗi `404`, che khuất hoàn toàn các ứng dụng quản trị hoặc môi trường thử nghiệm đang chạy song song.

### Trinh sát Thụ động và Minh bạch Chứng chỉ (*Certificate Transparency*)

Trong công tác kiểm kê tài sản phòng thủ (*External Attack Surface Management — EASM*), phương pháp **trinh sát thụ động (*Passive Reconnaissance*)** được ưu tiên ở giai đoạn đầu vì không tạo tải lên hạ tầng sản xuất nhưng vẫn phát hiện được "tài sản bóng" (*Shadow IT*):

- **Nhật ký Minh bạch Chứng chỉ (*Certificate Transparency — CT Logs*, RFC 6962):** Mọi chứng chỉ TLS công cộng do các CA đáng tin cậy phát hành đều phải được ghi vào sổ cái công khai bất biến (*append-only logs*). Bằng cách theo dõi định kỳ các bản ghi CT cho tên miền của tổ chức, đội ngũ AppSec có thể phát hiện ngay lập tức khi một nhóm phát triển tự ý dựng tên miền phụ mới (ví dụ `dev-payment.example.com`) mà chưa đi qua quy trình đánh giá bảo mật.
- **Phân tích Bản ghi DNS công khai:** Rà soát toàn diện các bản ghi `A`, `AAAA`, `CNAME`, `MX`, `NS`, `TXT` (đặc biệt là cấu hình SPF/DMARC/DKIM và các mã xác minh sở hữu tên miền của nhà cung cấp SaaS bên thứ ba — thường vô tình tiết lộ toàn bộ hệ sinh thái công cụ nội bộ mà tổ chức đang sử dụng).
- **Kiểm tra Siêu tệp và Tệp đóng gói Frontend (`WSTG-INFO-03`, `WSTG-INFO-05`):**
  - Tệp `robots.txt` là chỉ dẫn cho trình thu thập dữ liệu (*crawlers*), tuyệt đối **không phải cơ chế kiểm soát truy cập**. Đưa các đường dẫn quản trị bí mật vào chỉ thị `Disallow:` thực chất là công bố công khai bản đồ những khu vực nhạy cảm nhất.
  - Tệp `/.well-known/security.txt` (RFC 9116) là thực hành phòng thủ được khuyến nghị để cung cấp kênh liên hệ chuẩn hóa và khóa PGP cho các nhà nghiên cứu bảo mật báo cáo lỗ hổng có trách nhiệm.
  - Trong ứng dụng SPA hiện đại (React, Vue, Angular), việc quên tắt xuất bản **Source Maps (`*.js.map`)** lên môi trường Production sẽ cho phép bất kỳ ai khôi phục toàn bộ mã nguồn TypeScript gốc, bao gồm chú thích nội bộ, cấu trúc định tuyến ẩn và hằng số cấu hình.

### Chuẩn hóa Đầu ra Giai đoạn Trinh sát: Ma trận Điểm vào và Sơ đồ Kiến trúc

Kết quả của pha `WSTG-INFO` không phải là một danh sách tệp log rời rạc, mà phải là **Mô hình Điểm vào (*Entry Point Inventory*)** và **Sơ đồ Kiến trúc Thực tế (*As-Built Architecture Map*)**:
- Với mỗi điểm cuối (*endpoint*), ghi nhận rõ: phương thức HTTP, loại nội dung (`Content-Type`), danh sách tham số đầu vào, yêu cầu xác thực, vai trò tối thiểu được phép truy cập, và cơ chế phân tích cú pháp phía backend.
- Xác định rõ chuỗi chuyển tiếp (*hop chain*) từ biên mạng vào lõi ứng dụng: *Browser $\rightarrow$ CDN/WAF $\rightarrow$ Ingress/Reverse Proxy $\rightarrow$ API Gateway $\rightarrow$ Microservice $\rightarrow$ Database/External API*. Việc nắm chính xác chuỗi này là tiền đề sống còn để kiểm thử các lỗi lệch pha phân tích cú pháp (*parser differentials*), lỗi tách header *hop-by-hop*, hay lỗi đầu độc bộ nhớ đệm (*Web Cache Poisoning*).

---

## 1.3. Kiểm thử Cấu hình Hạ tầng, Nền tảng & Rò rỉ Tệp Sao lưu (`WSTG-CONF-01` .. `WSTG-CONF-07`)

Một ứng dụng có mã nguồn hoàn hảo vẫn có thể bị xâm phạm hoàn toàn nếu nền tảng vận hành, máy chủ web, dịch vụ mạng hoặc quy trình triển khai tồn tại sai lệch cấu hình (*Security Misconfiguration*). Phân nhóm `WSTG-CONF` tập trung kiểm chứng tính chặt chẽ của toàn bộ ngăn xếp triển khai.

### Rà soát Hạ tầng Mạng, Nền tảng Ứng dụng và Phương thức HTTP (`WSTG-CONF-01`, `02`, `04`, `05`, `07`)

1. **Cấu hình Hạ tầng Mạng & Cổng Quản trị (`WSTG-CONF-01`, `WSTG-CONF-04`):**
   - Nguyên tắc phòng thủ tối thượng là **tách biệt mặt phẳng quản trị (*Management Plane*) khỏi mặt phẳng dữ liệu công cộng (*Data Plane*)**. Các giao diện quản trị hạ tầng (Kubernetes Dashboard, Spring Boot Actuator `/actuator/*`, Jenkins, Grafana, phpMyAdmin, cổng SSH/RDP, cơ sở dữ liệu) không bao giờ được phơi bày trực tiếp ra Internet công cộng. Chúng phải được cô lập trong mạng riêng (*Private Subnet*) và chỉ truy cập qua VPN có xác thực đa yếu tố hoặc cổng Zero-Trust Network Access (ZTNA).
   - Kiểm tra các cấu hình mặc định của nền tảng (*Application Platform Configuration* — `WSTG-CONF-02`): chế độ gỡ lỗi (`DEBUG=True` trong Django, `APP_DEBUG=true` trong Laravel, trang lỗi chi tiết stack trace của ASP.NET/Express), trang chào mừng mặc định, tệp cấu hình mẫu và các tài khoản mặc định chưa vô hiệu hóa.
2. **Kiểm soát Phương thức HTTP (`WSTG-CONF-05`):**
   - Ngoài các phương thức chuẩn phục vụ nghiệp vụ (`GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`), máy chủ web cần vô hiệu hóa hoàn toàn các phương thức thừa hoặc nguy hiểm như `TRACE` (tiềm ẩn rủi ro rò rỉ header nhạy cảm trong kịch bản *Cross-Site Tracing* trên môi trường cũ), `CONNECT` (biến máy chủ thành proxy mở nếu cấu hình sai) và các phương thức WebDAV mở rộng (`PROPFIND`, `MKCOL`, `MOVE`, `COPY`) khi ứng dụng không sử dụng WebDAV.
   - **Lỗi *HTTP Verb Tampering*:** Một sai lầm cấu hình phổ biến ở tầng Reverse Proxy hoặc bộ lọc bảo mật (*Security Filter*) là chỉ ràng buộc kiểm tra xác thực/phân quyền trên các phương thức cụ thể (ví dụ chỉ bảo vệ `GET` và `POST` cho `/admin/*`), trong khi ứng dụng backend lại xử lý linh hoạt `HEAD`, `PUT` hoặc các header ghi đè phương thức (`X-HTTP-Method-Override`, `X-Method-Override`). Quy tắc kiến trúc chuẩn là **từ chối mặc định (*default-deny*) mọi phương thức không nằm trong danh sách cho phép (*allowlist*)** tại cả cổng biên lẫn bộ định tuyến ứng dụng.
3. **Quyền Hệ thống Tệp (*File Permissions* — `WSTG-CONF-07`):**
   - Áp dụng nguyên tắc đặc quyền tối thiểu (*Principle of Least Privilege*) ở tầng hệ điều hành và container: tiến trình ứng dụng web phải chạy dưới người dùng phi đặc quyền (*non-root user*), chỉ có quyền **đọc** đối với thư mục mã nguồn và tệp cấu hình, và chỉ có quyền **ghi** giới hạn vào thư mục lưu trữ tạm hoặc thư mục tải tệp tách biệt (được gắn cờ `noexec` và tuyệt đối không nằm trong vùng máy chủ web thực thi mã kịch bản).

### Rà soát Lộ Tệp Cấu hình, Tệp Sao lưu và Tệp Không Tham chiếu (`WSTG-CONF-03`)

Trong quá trình vận hành và phát triển, các tệp nhạy cảm thường bị bỏ sót ngay trong thư mục gốc phục vụ web (*web root*), khiến máy chủ trả về nguyên văn mã nguồn hoặc mật khẩu kết nối cơ sở dữ liệu dưới dạng văn bản thuần (`text/plain`):

- **Siêu dữ liệu Hệ thống Quản lý Phiên bản:** Thư mục `.git/` (đặc biệt `.git/HEAD`, `.git/config`, `.git/index`), `.svn/`, `.hg/`. Nếu thư mục `.git/` có thể truy cập qua HTTP, toàn bộ lịch sử mã nguồn và các bí mật từng bị xóa trong commit cũ đều có thể bị tái dựng.
- **Tệp Biến Môi trường và Cấu hình:** `.env`, `.env.local`, `.env.production`, `config.php.bak`, `web.config.old`, `application.yml`, `docker-compose.yml`.
- **Tệp Tạm của Trình Soạn thảo và Lưu trữ Sao lưu:** Tệp hoán đổi của Vim (`*.swp`, `*.swo`), bản sao tự động (`*~`), tệp nén sao lưu do quản trị viên tạo tạm trên máy chủ (`backup.tar.gz`, `db_dump.sql`, `site.zip`).
- **Tệp Nhật ký và Hồ sơ Hiệu năng:** `error.log`, `access.log`, `debug.log`, heap dump hoặc core dump chứa token phiên của người dùng.

**Biện pháp Khắc phục Kiến trúc:**
1. Tách hoàn toàn thư mục công khai (*public web root*, ví dụ `/var/www/app/public`) khỏi thư mục chứa mã nguồn, tệp cấu hình và thư viện.
2. Cấu hình quy tắc chặn cấp máy chủ web đối với toàn bộ tệp ẩn (bắt đầu bằng dấu chấm `.` ngoại trừ `/.well-known/`) và các phần mở rộng sao lưu/cấu hình:

```nginx
# Cấu hình phòng thủ Nginx ngăn chặn rò rỉ tệp ẩn và tệp sao lưu
location ~ /\.(?!well-known/) {
    deny all;
    return 404;
}

location ~* \.(bak|old|orig|save|swp|swo|sql|env|ini|log|yml|yaml|toml|dist)$ {
    deny all;
    return 404;
}
```

3. Sử dụng đóng gói bất biến (*immutable container builds*) với `.dockerignore` loại bỏ tuyệt đối `.git/`, `.env*`, khóa cục bộ và tệp sao lưu trước khi tạo ảnh triển khai.

---

## 1.4. Hệ sinh thái HTTP Security Headers và Kiểm soát Phía Trình duyệt (`WSTG-CONF-06`, `10`, `12`)

Các **HTTP Security Headers** là lớp phòng thủ chiều sâu (*Defense-in-Depth*) trực tiếp chỉ thị cho trình duyệt áp đặt các chính sách cách ly và bảo vệ ngay tại môi trường thực thi phía client. WSTG phân bổ ba mục riêng biệt cho nhóm kiểm soát trọng yếu này: `WSTG-CONF-06` (HSTS), `WSTG-CONF-10` (CSP) và `WSTG-CONF-12` (Các cơ chế bảo mật trình duyệt bổ sung và SRI).

### 1. HTTP Strict Transport Security — HSTS (`WSTG-CONF-06`)

Ngay cả khi máy chủ có chuyển hướng `301 Moved Permanently` từ HTTP sang HTTPS, yêu cầu HTTP đầu tiên vẫn đi qua mạng ở dạng bản rõ, tạo cơ hội cho tấn công hạ cấp giao thức (*SSL Stripping / MITM*). **HSTS (RFC 6797)** giải quyết triệt để vấn đề này bằng cách yêu cầu trình duyệt ghi nhớ chỉ kết nối qua HTTPS trong khoảng thời gian `max-age` (tính bằng giây):

```http
Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
```

- **Tiêu chuẩn kiểm định:**
  - Header HSTS chỉ có hiệu lực khi được gửi qua kênh **HTTPS hợp lệ** (trình duyệt bắt buộc bỏ qua nếu nhận qua HTTP thuần).
  - Giá trị `max-age` khuyến nghị tối thiểu 1 năm (`31536000` giây) và tối ưu 2 năm (`63072000` giây) nếu muốn đăng ký vào danh sách **HSTS Preload** tích hợp sẵn trong trình duyệt (loại bỏ luôn rủi ro ở lần truy cập đầu tiên — *Trust On First Use*).
  - Chỉ thị `includeSubDomains` bảo vệ toàn bộ tên miền phụ khỏi bị hạ cấp giao thức hoặc chèn cookie qua HTTP thuần (nhưng chỉ kích hoạt khi chắc chắn mọi tên miền phụ nội bộ/ngoại bộ đều đã hỗ trợ HTTPS ổn định).

### 2. Content Security Policy — CSP (`WSTG-CONF-10`)

**CSP** là cơ chế danh sách cho phép mang tính khai báo (*declarative allow-list*), đóng vai trò hàng rào phòng thủ chiều sâu mạnh mẽ nhất chống lại XSS, tiêm mã kịch bản bên thứ ba và Clickjacking. Tuy nhiên, theo WSTG-CONF-10, kiểm thử viên không bao giờ chỉ kiểm tra "có tồn tại header CSP hay không", mà phải thẩm định **độ chặt thực chất của chính sách**.

**Các sai lầm cấu hình CSP làm vô hiệu hóa lớp phòng thủ:**
- **Chỉ triển khai `Content-Security-Policy-Report-Only`:** Chế độ này chỉ ghi nhận vi phạm mà hoàn toàn không chặn thực thi; nhiều tổ chức bật để thử nghiệm rồi bỏ quên vĩnh viễn trên Production.
- **Sử dụng `'unsafe-inline'` hoặc `'unsafe-eval'` trong `script-src`:** Cho phép thực thi mã JavaScript nội tuyến hoặc đánh giá chuỗi động (`eval()`, `new Function()`), triệt tiêu mục đích chống XSS của CSP.
- **Danh sách nguồn quá rộng hoặc chứa máy chủ cung cấp JSONP/CDN mở:** Các giá trị đại diện (`*`, `https:`) hoặc cho phép cả tên miền lưu trữ nội dung người dùng tạo ra sẽ tạo ra "tiện ích vượt rào" (*CSP bypass gadgets*).
- **Tái sử dụng Nonce hoặc Nonce dễ đoán:** Khi dùng CSP dựa trên `nonce`, mỗi phản hồi HTTP bắt buộc phải sinh một giá trị ngẫu nhiên mật mã mới tối thiểu 128 bit ($\ge 16$ byte mã hóa Base64); tuyệt đối không được đưa trang có chứa `nonce` vào bộ nhớ đệm CDN dùng chung giữa nhiều người dùng.
- **Thiếu các chỉ thị nền tảng bắt buộc:** Bỏ quên `object-src 'none'` (cho phép nhúng plugin/object cũ), `base-uri 'none'` (cho phép thẻ `<base>` đánh lạc hướng đường dẫn tương đối của script), hoặc `frame-ancestors 'none'` (cho phép nhúng iframe Clickjacking).
- **Khai báo CSP qua thẻ `<meta http-equiv>` thay vì HTTP Header:** Thẻ `<meta>` không hỗ trợ các chỉ thị quan trọng như `frame-ancestors`, `report-to`, `sandbox`, đồng thời dễ tạo xung đột nếu tồn tại song song với HTTP header.

**Kiến trúc CSP Nghiêm ngặt (*Strict CSP*) kết hợp Trusted Types (Chuẩn khuyến nghị):**

```http
Reporting-Endpoints: csp-endpoint="https://security-telemetry.example.com/csp-reports"
Content-Security-Policy: default-src 'none'; script-src 'nonce-<CSPRNG_128BIT>' 'strict-dynamic' https:; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://api.example.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; upgrade-insecure-requests; require-trusted-types-for 'script'; trusted-types app-sanitizer dompurify; report-to csp-endpoint
```

Trong cấu hình trên:
- `'strict-dynamic'` cho phép các script hợp lệ mang đúng `nonce` được phép nạp động các mô-đun con đáng tin cậy, đồng thời yêu cầu trình duyệt hiện đại **bỏ qua** danh sách nguồn dựa trên tên miền (tránh lỗi JSONP/CDN gadget), trong khi `https:` chỉ đóng vai trò tương thích ngược cho trình duyệt cũ.
- `require-trusted-types-for 'script'` kích hoạt **Trusted Types API**, ép buộc mọi điểm đích nguy hiểm của DOM (*DOM XSS sinks* như `innerHTML`, `document.write`) chỉ được nhận đối tượng đã qua bộ lọc kiểm định (`TrustedHTML`/`TrustedScript`) thay vì chuỗi thô.

### 3. Các Header Bảo mật Trình duyệt Bổ sung, Cô lập Tiến trình và SRI (`WSTG-CONF-12`)

| Header Bảo mật | Giá trị Khuyến nghị | Cơ chế Phòng thủ & Rủi ro Khi Thiếu |
|---|---|---|
| `X-Content-Type-Options` | `nosniff` | Ngăn trình duyệt tự ý suy đoán kiểu MIME (*MIME-sniffing*) biến tệp văn bản/ảnh do người dùng tải lên thành HTML hoặc JavaScript thực thi được. |
| `X-Frame-Options` | `DENY` (hoặc `SAMEORIGIN`) | Lớp tương thích ngược chống Clickjacking song hành cùng chỉ thị CSP `frame-ancestors 'none'`. Tuyệt đối không dùng `ALLOW-FROM` (đã bị khai tử). |
| `Referrer-Policy` | `strict-origin-when-cross-origin` hoặc `no-referrer` | Ngăn rò rỉ đường dẫn nội bộ và tham số nhạy cảm (như token đặt lại mật khẩu, mã phiên trong URL) qua header `Referer` khi người dùng nhấp liên kết ra ngoài. |
| `Permissions-Policy` | `geolocation=(), camera=(), microphone=(), payment=()` | Vô hiệu hóa quyền truy cập các API phần cứng và cảm biến trình duyệt không cần thiết, thu hẹp tác động nếu trang hoặc iframe bên thứ ba bị thỏa hiệp. |
| `Cross-Origin-Opener-Policy` (COOP) | `same-origin` | Cô lập nhóm ngữ cảnh duyệt web (*browsing context group*), cắt đứt tham chiếu `window.opener` giữa các nguồn gốc khác nhau, ngăn chặn tấn công XS-Leaks và chia sẻ tiến trình bộ nhớ. |
| `Cross-Origin-Embedder-Policy` (COEP) | `require-corp` (hoặc `credentialless`) | Yêu cầu mọi tài nguyên nhúng liên nguồn phải xác nhận tường minh qua CORS hoặc `Cross-Origin-Resource-Policy` (CORP). Kết hợp `COOP` + `COEP` kích hoạt trạng thái **Cross-Origin Isolation**, chống rò rỉ dữ liệu liên miền qua kênh kề phần cứng (như Spectre) và cấp quyền sử dụng an toàn `SharedArrayBuffer`. |
| `Clear-Site-Data` | `"cache", "cookies", "storage"` | Chỉ phát tại các điểm chuyển trạng thái nhạy cảm như đăng xuất (`/logout`) để buộc trình duyệt xóa sạch dữ liệu phiên cục bộ, bộ nhớ đệm và Web Storage. |
| `X-XSS-Protection` | **Không sử dụng / Gỡ bỏ** | Header đã bị khai tử trên toàn bộ trình duyệt hiện đại; trên trình duyệt cũ thậm chí từng gây ra lỗ hổng rò rỉ dữ liệu và XSS ngược. Phải thay thế hoàn toàn bằng Strict CSP. |

#### Subresource Integrity (SRI) và `Integrity-Policy`

Khi ứng dụng tải mã JavaScript hoặc bảng định kiểu CSS từ CDN hoặc nhà cung cấp bên thứ ba, đoạn mã đó chạy với **toàn bộ đặc quyền trong nguồn gốc (*Origin*) của ứng dụng chính**. Nếu CDN bị xâm phạm (tấn công chuỗi cung ứng kiểu Magecart), toàn bộ dữ liệu trang và phiên người dùng sẽ bị đánh cắp. **Subresource Integrity (SRI)** buộc trình duyệt đối chiếu hàm băm mật mã (`SHA-384` hoặc `SHA-512`) của tài nguyên tải về trước khi thực thi:

```html
<script src="https://cdn.example.com/lib/2.4.1/sdk.min.js"
        integrity="sha384-oqVuAfXRKap7fdgcCY5uykM6+R9GqQ8K/uxy9rx7HNQlGYl1kPzQho1wx4JwY8wC"
        crossorigin="anonymous"></script>
```

Lưu ý quan trọng khi kiểm thử `WSTG-CONF-12`:
- Thuộc tính `crossorigin="anonymous"` là **bắt buộc** cho tài nguyên liên nguồn để kích hoạt kiểm tra CORS trước khi tính băm; nếu thiếu, trình duyệt sẽ bỏ qua xác minh SRI hoặc chặn tải.
- Yêu cầu **PCI DSS v4.0 Mục 6.4.3** bắt buộc các trang thanh toán phải duy trì danh mục toàn bộ script thực thi, lý do nghiệp vụ và cơ chế đảm bảo toàn vẹn (như SRI kết hợp `Integrity-Policy` và CSP).

#### Cảnh giác Lỗi Xung đột Header và Tách Header *Hop-by-Hop*

Một phát hiện kiến trúc tinh vi được WSTG-CONF-12 nhấn mạnh là **Hop-by-Hop Header Stripping** (RFC 9110 Mục 7.6.1). Chuẩn HTTP cho phép client liệt kê tên các header chỉ có hiệu lực cho một chặng kết nối duy nhất trong trường `Connection: ...`. Nếu Reverse Proxy hoặc Load Balancer ở biên máy móc tuân thủ yêu cầu xóa bỏ các header bị liệt kê trong `Connection` trước khi chuyển tiếp xuống backend, một yêu cầu không tin cậy có thể khiến proxy vô tình gỡ bỏ các header bảo mật nội bộ như `X-Forwarded-For` hoặc `X-Authenticated-User`, làm sai lệch cơ chế kiểm soát IP hoặc nhận diện danh tính ở tầng sau.

**Biện pháp phòng thủ:** Reverse Proxy phải lọc sạch danh sách *hop-by-hop* đầu vào từ client (chỉ cho phép các giá trị chuẩn như `keep-alive`, `close`, `upgrade`), đồng thời ghi đè cưỡng bức các header tin cậy nội bộ (`X-Real-IP`, `X-Forwarded-Proto`, danh tính xác thực) ở tầng biên sau khi đã xóa hoàn toàn giá trị do client gửi lên.

---

## 1.5. Bảo mật Lưu trữ Đám mây (`WSTG-CONF-09`)

Các dịch vụ lưu trữ đối tượng đám mây (**Amazon S3**, **Azure Blob Storage**, **Google Cloud Storage — GCS**) là xương sống của kiến trúc web hiện đại. Dù cả ba nhà cung cấp lớn đều đặt trạng thái mặc định là **riêng tư (*Private*)**, sai lệch trong chính sách truy cập (*Bucket Policy/IAM*), danh sách kiểm soát truy cập kế thừa (*Legacy ACL*), URL ký sẵn (*Signed/Presigned URLs*) và chính sách vòng đời dữ liệu vẫn là nguyên nhân hàng đầu gây rò rỉ dữ liệu quy mô lớn.

### Bốn Miền Kiểm định Phòng thủ cho Cloud Storage

| Miền Kiểm định | Rủi ro Kiến trúc Điển hình | Tiêu chuẩn Kiểm soát & Khắc phục |
|---|---|---|
| **1. Truy cập Công khai Cấp Bucket/Container** | Mở quyền `List` hoặc `Read/Write` cho công chúng (`AllUsers` trên S3, mức `Container` trên Azure Blob, `allUsers` trên GCS), hoặc nhầm lẫn nhóm `AuthenticatedUsers` / `allAuthenticatedUsers` là "chỉ người dùng của ứng dụng" (thực tế là **mọi tài khoản AWS/Google trên toàn thế giới**). | Bật cưỡng bức **S3 Block Public Access** ở cấp độ toàn tài khoản AWS; đặt Azure Container về `Private` và vô hiệu hóa *Allow Blob Anonymous Access*; bật **Uniform Bucket-Level Access** và **Public Access Prevention (`enforced`)** trên GCS; tắt hoàn toàn ACL kế thừa. |
| **2. Phạm vi & Thời hạn Signed / Presigned URLs** | Cấp S3 Presigned URL, Azure SAS Token hoặc GCS Signed URL có thời hạn quá dài (nhiều ngày/tháng), phạm vi quá rộng (Azure Account-level SAS thay vì Blob-level SAS), hoặc tái sử dụng cùng một URL cho nhiều người dùng. URL ký sẵn bị rò rỉ trong nhật ký proxy/trình duyệt trở thành khóa truy cập ẩn danh không thể thu hồi riêng lẻ. | Giới hạn thời hạn ngắn nhất có thể (tính bằng phút, ví dụ 5–15 phút); ràng buộc chặt một đối tượng duy nhất, một phương thức HTTP duy nhất (`GET` hoặc `PUT`) và ràng buộc `Content-Type` + kích thước tệp tối đa khi tải lên; đặt `Referrer-Policy: no-referrer` và không ghi query string vào log tập trung. |
| **3. Phiên bản hóa & Vòng đời (*Versioning & Lifecycle*)** | Đã xóa tệp nhạy cảm hoặc ghi đè khóa cũ, nhưng **Object Versioning** (hoặc Azure Soft Delete / Snapshots) vẫn lưu giữ phiên bản trước đó và có thể truy xuất qua `VersionId`. Ngoài ra, luật vòng đời chuyển dữ liệu sang bucket lưu trữ lạnh (*archive*) có chính sách truy cập lỏng lẻo hơn. | Đảm bảo chính sách IAM chặn quyền `s3:GetObjectVersion` đối với các thực thể không cần thiết; quy trình xóa dữ liệu theo yêu cầu tuân thủ (như quyền được lãng quên GDPR) phải thực hiện xóa vĩnh viễn toàn bộ phiên bản và bản sao nhân bản liên vùng (*cross-region replicas*). |
| **4. Phân tách Dữ liệu Công khai và Dữ liệu Riêng tư** | Lưu lẫn tài sản tĩnh công khai (ảnh sản phẩm, CSS) cùng thư mục chứng từ/sao lưu người dùng trong cùng một bucket, dẫn đến sai sót khi viết quy tắc tiền tố (*prefix policy*). | Tách biệt vật lý thành hai bucket/tài khoản lưu trữ độc lập: bucket công khai chỉ phân phối qua CDN (sử dụng AWS CloudFront **OAC — Origin Access Control**, giữ nguyên bucket S3 ở trạng thái Private tuyệt đối), và bucket riêng tư mã hóa bằng khóa quản lý bởi khách hàng (**KMS/CMEK**). |

---

## 1.6. Bảo vệ Chống Chiếm đoạt Tên miền Phụ (`WSTG-CONF-08`) và Kiểm soát Đặc quyền CI/CD

### Cơ chế Gốc rễ và Bán kính Tác động của Subdomain Takeover (`WSTG-CONF-08`)

**Subdomain Takeover** xảy ra khi tồn tại đồng thời hai điều kiện:
1. Bản ghi DNS thuộc vùng tên miền của tổ chức (`CNAME`, `A`, `NS`, `MX`) trỏ tới một tài nguyên bên ngoài (dịch vụ PaaS/SaaS/Cloud như S3 bucket, Azure App Service, GitHub Pages, Vercel, Netlify, Heroku, hoặc một tên miền phụ thuộc đã hết hạn) nhưng tài nguyên đích đó đã bị xóa hoặc hủy cấp phát (*deprovisioned*) — gọi là **Bản ghi DNS Treo (*Dangling DNS Record*)**.
2. Nhà cung cấp dịch vụ đích cho phép một tài khoản bất kỳ khác đăng ký lại chính tên tài nguyên hoặc tên miền tùy chỉnh đó mà không xác minh quyền sở hữu tên miền gốc.

```mermaid
sequenceDiagram
    participant OrgDNS as DNS Tổ chức (victim.example)
    participant Cloud as Nền tảng PaaS / Cloud Storage
    participant App as Ứng dụng Chính (app.victim.example)
    Note over OrgDNS,Cloud: 1. Trạng thái ban đầu hợp lệ
    OrgDNS->>Cloud: CNAME legacy.victim.example -> old-app.paas.example
    Note over Cloud: 2. Đội phát triển xóa dịch vụ old-app<br/>nhưng QUÊN xóa bản ghi CNAME
    Note over OrgDNS,Cloud: 3. Dangling DNS: Bản ghi treo trỏ tới đích vô chủ
    Note over App: 4. Bán kính tác động nếu bị chiếm đoạt:<br/>- Đọc/Ghi cookie phạm vi Domain=.victim.example<br/>- Vượt chính sách CORS tin cậy *.victim.example<br/>- Vượt CSP cho phép *.victim.example<br/>- Đánh cắp OAuth code nếu redirect_uri lỏng lẻo
```

Như WSTG-CONF-08 phân tích, rủi ro của Subdomain Takeover **nghiêm trọng hơn rất nhiều so với việc chỉ hiển thị nội dung giả mạo trên một tên miền phụ lẻ**. Bởi vì tên miền phụ chia sẻ cùng ranh giới **Site** với tên miền cha, việc mất quyền kiểm soát một tên miền phụ kéo theo bốn hệ quả dây chuyền đối với ứng dụng chính:
- **Rò rỉ và Tiêm nhiễm Cookie (*Cookie Theft & Cookie Tossing*):** Mọi cookie của ứng dụng chính có gắn thuộc tính phạm vi rộng `Domain=.example.com` sẽ tự động được trình duyệt gửi tới tên miền phụ bị chiếm đoạt. Ngược lại, tên miền phụ này có thể gieo cookie giả cho toàn bộ tên miền cha (gây *Session Fixation* hoặc ghi đè mã chống CSRF). Do đó, cookie phiên phải là *host-only* (không đặt `Domain`) và sử dụng tiền tố `__Host-`.
- **Phá vỡ Chính sách CORS và CSP:** Nếu ứng dụng chính cấu hình CORS tin cậy bất kỳ nguồn gốc nào khớp mẫu `*.example.com`, hoặc CSP cho phép tải script từ `*.example.com`, tên miền phụ bị kiểm soát lập tức trở thành điểm phát động yêu cầu có xác thực hoặc chèn mã kịch bản hợp lệ.
- **Lạm dụng OAuth `redirect_uri`:** Các cấu hình OAuth cho phép hậu tố tên miền rộng có thể vô tình chuyển hướng mã ủy quyền (*authorization code*) về tên miền phụ treo.
- **Khuếch đại bởi Wildcard CNAME và Bản ghi `NS`:** Một bản ghi đại diện `*.example.com CNAME target.paas.example` bị treo sẽ mở rộng phạm vi ảnh hưởng tới vô hạn tên miền phụ; trong khi bản ghi `NS` trỏ tới máy chủ tên miền đã hết hạn là biến thể nghiêm trọng nhất vì cho phép kiểm soát toàn bộ phân vùng DNS ủy quyền.

Ngoài DNS, mô hình tương tự còn xuất hiện dưới dạng **Broken Link Hijacking (BLH)**: khi trang web nhúng script, tệp lưu trữ đám mây, kho mã nguồn hoặc gói thư viện bên ngoài đã bị xóa và có thể bị đăng ký lại bởi bên thứ ba.

**Kiến trúc Phòng thủ Subdomain Takeover:**
1. **Quy trình Hủy cấp phát Nguyên tử (*Atomic Deprovisioning*) bằng IaC:** Quản lý DNS và hạ tầng đám mây trong cùng một trạng thái **Infrastructure-as-Code** (Terraform/OpenTofu/Pulumi). Luôn tuân thủ thứ tự bắt buộc: **Xóa bản ghi DNS trước $\rightarrow$ Chờ hết thời gian TTL $\rightarrow$ Hủy tài nguyên Cloud/PaaS sau**.
2. **Xác minh Quyền sở hữu Tên miền (*Domain Verification*):** Ưu tiên sử dụng các tính năng xác thực tên miền qua bản ghi `TXT` (như Azure Custom Domain Verification ID, GitHub Domain Verification) để khóa quyền đăng ký tên miền tùy chỉnh ở cấp độ tổ chức.
3. **Giám sát Dangling DNS Liên tục:** Tự động đối chiếu toàn bộ vùng DNS (*DNS Zone Export*) mỗi ngày với kho kiểm kê tài nguyên đám mây thực tế, cảnh báo ngay khi phát hiện bản ghi `CNAME`/`NS` trả về `NXDOMAIN`, `SERVFAIL`, lỗi khớp chứng chỉ TLS hoặc phản hồi tài nguyên không tồn tại.

### Phân tách Đặc quyền trong Pipeline CI/CD

Hạ tầng CI/CD là "bệ phóng đặc quyền cao nhất" của tổ chức vì nó sở hữu quyền đọc toàn bộ mã nguồn, nắm giữ khóa ký sản phẩm và quyền triển khai lên Production. Trong phạm vi kiểm thử cấu hình triển khai, kiến trúc phòng thủ phải đáp ứng bốn nguyên tắc cốt lõi:

1. **Liên kết Danh tính Ngắn hạn (*Workload Identity Federation / OIDC*) thay cho Khóa Tĩnh:** Loại bỏ hoàn toàn `AWS_ACCESS_KEY_ID` hay Service Account JSON tĩnh lưu trong biến môi trường CI. Thay vào đó, trình chạy CI (GitHub Actions, GitLab CI) xuất trình mã JWT OIDC được ký theo từng job tới nhà cung cấp đám mây (AWS STS / GCP Workload Identity / Azure Federated Credentials), ràng buộc chặt vào đúng kho lưu trữ (`repository`), nhánh bảo vệ (`refs/heads/main`) và môi trường (`environment: production`), chỉ đổi lấy chứng chỉ tạm sống trong vài phút.
2. **Tách biệt Quyền theo Môi trường và Theo Nhánh (*Environment & Branch Isolation*):** Các job chạy trên Pull Request từ nhánh ngoài (*untrusted PR*) chỉ được phép sử dụng runner cô lập, quyền `GITHUB_TOKEN` chỉ đọc (`contents: read`), và tuyệt đối không được truy cập bí mật (*secrets*) của Staging hay Production.
3. **Ghim Phiên bản Phụ thuộc Pipeline theo Hàm băm Đầy đủ (*Commit SHA Pinning*):** Mọi Action/Plugin CI bên thứ ba phải được tham chiếu bằng chuỗi băm Git SHA 40 ký tự bất biến thay vì nhãn di động như `@v2` hoặc `@main`, ngăn chặn tấn công chuỗi cung ứng thay đổi mã nguồn Action sau khi đã kiểm duyệt.
4. **Cơ chế Phê duyệt Hai người (*Two-Person Rule*) và Bảo vệ Môi trường Đích:** Triển khai lên Production yêu cầu tối thiểu hai chữ ký phê duyệt độc lập, nhánh được bảo vệ (*branch protection*) bắt buộc ký commit, và nhật ký kiểm toán bất biến cho mọi lần thay đổi cấu hình pipeline.

:::concept Giải nghĩa Kỹ thuật: Path Confusion & Web Cache Poisoning (`WSTG-CONF-11`, `14`)
Trong kiến trúc đa tầng hiện đại gồm CDN/Reverse Proxy đứng trước Application Server, hai lớp lỗ hổng cấu hình tinh vi nhất là **Path Confusion / Web Cache Deception (`WSTG-CONF-11`)** và **Web Cache Poisoning (`WSTG-CONF-14`)**:
- **Cơ chế gốc rễ của Path Confusion:** Xảy ra khi bộ nhớ đệm biên (*Edge Cache*) và máy chủ ứng dụng giải mã đường dẫn URL theo quy tắc khác nhau (ví dụ xử lý dấu phân tách `;`, ký tự mã hóa `%2F`, hoặc suy đoán tệp tĩnh theo đuôi `.css`/`.js`). Nếu ứng dụng bỏ qua hậu tố thừa trên đường dẫn `/account/profile/nonexistent.css` và trả về trang hồ sơ người dùng động, nhưng CDN thấy đuôi `.css` nên lưu phản hồi đó vào bộ nhớ đệm công khai, dữ liệu cá nhân sẽ bị phơi bày cho người dùng khác.
- **Cơ chế gốc rễ của Web Cache Poisoning:** Xảy ra khi một đầu vào HTTP không nằm trong *Cache Key* (*unkeyed input*, chẳng hạn header `X-Forwarded-Host`, `X-Forwarded-Scheme` hoặc tham số theo dõi UTM) lại được ứng dụng sử dụng để tạo ra nội dung phản hồi (như đường dẫn `<script src="...">` hoặc chuyển hướng) rồi được CDN lưu trữ và phân phát cho toàn bộ người dùng khác.
- **Khắc phục kiến trúc:** Không bao giờ quyết định lưu bộ nhớ đệm dựa trên đuôi mở rộng URL; chỉ lưu cache dựa trên header `Cache-Control` tường minh từ máy chủ gốc (`Cache-Control: private, no-store` cho mọi phản hồi có xác thực); chuẩn hóa đường dẫn nhất quán ở tầng biên; và vô hiệu hóa hoặc đưa vào *Cache Key* mọi header chuyển tiếp có ảnh hưởng đến đầu ra phản hồi.
:::

---

## 1.7. Kiểm thử Hợp tác Con người – AI và Góc nhìn Phòng thủ Hiện đại

Một bổ sung đáng chú ý trong thế hệ mới nhất của OWASP WSTG là mô hình **Human-AI Collaborative Testing** (Kiểm thử Hợp tác giữa Chuyên gia và AI). Công cụ AI hỗ trợ đắc lực trong việc tổng hợp bề mặt tấn công lớn, đối chiếu hàng trăm tệp cấu hình IaC/CSP/Nginx với chuẩn ASVS và đề xuất kịch bản kiểm thử biên huống. Tuy nhiên, trách nhiệm thẩm định ngữ cảnh nghiệp vụ, xác minh ranh giới tin cậy và loại trừ báo động giả (*false positives*) luôn thuộc về chuyên gia AppSec. Mọi quy trình tích hợp AI vào hoạt động đánh giá bảo mật phải tuân thủ nghiêm ngặt ranh giới bảo mật dữ liệu (không gửi bí mật hạ tầng, khóa riêng tư hay dữ liệu cá nhân PII ra mô hình đám mây không được cấp phép).

:::modern2026 Đánh giá năm 2026: SBOM, Cloud Posture (CSPM/CNAPP), Zero-Trust Edge WAF & Security-as-Code | status=evolved
So với thời điểm WSTG v4.0 hình thành khi việc kiểm thử cấu hình còn dựa nhiều vào rà soát thủ công từng máy chủ riêng lẻ, bối cảnh kiến trúc phòng thủ năm 2026 đã tiến hóa sang mô hình **tự động hóa, bất biến và xác minh liên tục** trên bốn trụ cột:

1. **SBOM (Software Bill of Materials) và VEX bắt buộc:** Các chuẩn định dạng **CycloneDX** và **SPDX** kết hợp tài liệu **VEX** (*Vulnerability Exploitability eXchange*) đã trở thành yêu cầu tiêu chuẩn trong pipeline build (thúc đẩy bởi Đạo luật Chống chịu Mạng EU CRA và khung NIST SSDF). Thay vì chỉ chạy SCA đối chiếu phiên bản tĩnh, tổ chức theo dõi cây phụ thuộc chuyển tiếp, kiểm chứng chữ ký nguồn gốc (*SLSA Provenance* / Sigstore Cosign) và xác định khả năng tiếp cận mã lỗi (*reachability analysis*) để giảm 70–85% nhiễu cảnh báo giả.
2. **CSPM và CNAPP thay thế Kiểm toán Đám mây Định kỳ:** Việc kiểm thử cấu hình Cloud Storage (`WSTG-CONF-09`) và IAM không còn thực hiện thủ công mỗi năm một lần bằng CLI. Các nền tảng **CSPM** (*Cloud Security Posture Management*) và **CNAPP** (*Cloud-Native Application Protection Platform*) liên tục xây dựng đồ thị tấn công (*attack path graph*) kết nối từ cấu hình mạng công khai, lỗ hổng container, vai trò IAM tới dữ liệu nhạy cảm, đồng thời phát hiện và tự động khắc phục trôi cấu hình (*drift remediation*) trong vòng vài phút.
3. **Zero-Trust Edge WAF & WAAP:** Tường lửa ứng dụng web truyền thống dựa trên biểu thức chính quy (*regex signature WAF*) đã tiến hóa thành **WAAP** (*Web Application and API Protection*) tại mạng biên Zero-Trust: kết hợp tự động kiểm tra lược đồ OpenAPI/GraphQL (*positive security model / schema enforcement*), chống bot hành vi, cách ly đầu vào *hop-by-hop* và tích hợp mTLS cho kết nối dịch vụ-tới-dịch vụ.
4. **Security-as-Code và Policy-as-Code:** Mọi kiểm soát trong `WSTG-CONF` — từ HTTP Security Headers, chính sách CSP, quy tắc chặn S3 public access, đến phân tách đặc quyền CI/CD — đều được mã hóa thành chính sách kiểm chứng tự động bằng **Open Policy Agent (OPA/Rego)** hoặc **Kyverno** chạy song song ở cả pha pre-commit (kiểm tra Terraform/Kubernetes manifests) và pha Admission Control (chặn triển khai vi phạm ngay tại cụm Kubernetes).
:::

---

## 1.8. Danh mục Kiểm chứng Phòng thủ Chương 1

Trước khi chuyển sang kiểm thử định danh và xác thực, đội ngũ AppSec và DevSecOps cần xác nhận đạt toàn bộ các tiêu chí đầu ra sau:

- [ ] **Kiểm kê bề mặt tấn công hoàn chỉnh (`WSTG-INFO-04..10`):** Có bản đồ cập nhật toàn bộ tên miền, tên miền phụ (đối chiếu CT Logs), cổng dịch vụ mở, Virtual Hosts, điểm cuối API và sơ đồ chuỗi proxy biên.
- [ ] **Chống rò rỉ siêu dữ liệu & tệp sao lưu (`WSTG-INFO-03`, `05`, `WSTG-CONF-03`):** Không công khai `.git/`, `.env`, source map `.js.map`, tệp sao lưu hay thông tin stack trace trên môi trường Production.
- [ ] **Cấu hình HTTP Security Headers chặt chẽ (`WSTG-CONF-06`, `10`, `12`):** Bật HSTS (`max-age >= 31536000; includeSubDomains`), triển khai Strict CSP dạng thực thi (không dùng `unsafe-inline`/`unsafe-eval`, có `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `COOP/COEP` phù hợp và SRI cho mọi script/CSS bên thứ ba.
- [ ] **Bảo vệ Lưu trữ Đám mây (`WSTG-CONF-09`):** Bật chặn truy cập công khai cấp tài khoản, loại bỏ ACL cũ, tách bucket công khai/riêng tư, giới hạn phạm vi và thời hạn ngắn cho Signed URLs, kiểm soát chặt Object Versioning.
- [ ] **Phòng chống Subdomain Takeover & Bảo mật CI/CD (`WSTG-CONF-08`):** Không tồn tại bản ghi DNS treo (`CNAME`/`NS`), quản lý DNS chung vòng đời IaC, áp dụng OIDC Workload Identity thay khóa tĩnh và ghim SHA cho mọi thành phần CI bên thứ ba.
