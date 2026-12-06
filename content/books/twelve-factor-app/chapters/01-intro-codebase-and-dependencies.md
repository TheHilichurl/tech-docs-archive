# Chương 1: Giới thiệu, Cơ sở Mã nguồn (I) & Thành phần Phụ thuộc (II)

> **Lưu ý biên tập:** Toàn bộ nội dung chính văn trong các chương I–XII là bản dịch trung thực, trọn vẹn từ nguyên tác *The Twelve-Factor App* của Adam Wiggins và đội ngũ Heroku (2011–2012). Các khung **Giải nghĩa Kỹ thuật** và **Đối chiếu Hiện đại (2026)** được tách bạch rõ ràng để cung cấp chiều sâu kiến trúc hệ thống và cập nhật thực tiễn Cloud-Native đương đại.

## Giới thiệu (Introduction)

Trong kỷ nguyên hiện đại, phần mềm thường được cung cấp dưới dạng một dịch vụ: gọi là *ứng dụng web* (*web apps*), hoặc *phần mềm dưới dạng dịch vụ* (*software-as-a-service* — SaaS). **Ứng dụng mười hai nhân tố** (*The twelve-factor app*) là một phương pháp luận để xây dựng các ứng dụng phần mềm dưới dạng dịch vụ đáp ứng các tiêu chí sau:

- Sử dụng các định dạng **khai báo** (**declarative**) cho việc tự động hóa thiết lập môi trường, nhằm giảm thiểu thời gian và chi phí khi các lập trình viên mới tham gia dự án;
- Có một **hợp đồng sạch sẽ** (**clean contract**) với hệ điều hành bên dưới, mang lại **khả năng di động tối đa** (**maximum portability**) giữa các môi trường thực thi;
- Phù hợp để **triển khai** (**deployment**) trên các **nền tảng đám mây** (**cloud platforms**) hiện đại, loại bỏ nhu cầu quản trị máy chủ vật lý và quản trị hệ thống thủ công;
- **Giảm thiểu sự sai lệch** (**minimize divergence**) giữa môi trường phát triển và môi trường sản xuất, cho phép **triển khai liên tục** (**continuous deployment**) để đạt độ linh hoạt tối đa;
- Và có thể **mở rộng quy mô** (**scale up**) mà không cần thay đổi đáng kể về công cụ, kiến trúc hay quy trình phát triển.

Phương pháp luận mười hai nhân tố có thể áp dụng cho các ứng dụng viết bằng bất kỳ ngôn ngữ lập trình nào và sử dụng bất kỳ tổ hợp dịch vụ hậu phương (*backing services*) nào (cơ sở dữ liệu, hàng đợi, bộ nhớ đệm, v.v.).

## Bối cảnh ra đời (Background)

Những người đóng góp cho tài liệu này đã trực tiếp tham gia phát triển và triển khai hàng trăm ứng dụng, đồng thời gián tiếp chứng kiến quá trình phát triển, vận hành và mở rộng quy mô của hàng trăm nghìn ứng dụng thông qua công việc của chúng tôi trên nền tảng [Heroku](http://www.heroku.com/).

Tài liệu này tổng hợp toàn bộ kinh nghiệm và quan sát của chúng tôi trên vô số ứng dụng phần mềm dưới dạng dịch vụ trong thực tế. Đây là một phép định vị tam giác (*triangulation*) nhằm xác lập các thực hành lý tưởng cho việc phát triển ứng dụng, đặc biệt chú trọng đến động lực tăng trưởng tự nhiên của một ứng dụng theo thời gian, động lực cộng tác giữa các lập trình viên cùng làm việc trên cơ sở mã nguồn của ứng dụng, và [việc tránh chi phí của sự xói mòn phần mềm (software erosion)](http://blog.heroku.com/archives/2011/6/28/the_new_heroku_4_erosion_resistance_explicit_contracts/).

Động lực của chúng tôi là nâng cao nhận thức về một số vấn đề mang tính hệ thống mà chúng tôi đã chứng kiến trong quá trình phát triển ứng dụng hiện đại, cung cấp một hệ thống từ vựng chung để thảo luận về các vấn đề đó, và đưa ra một tập hợp các giải pháp khái niệm bao quát kèm theo thuật ngữ tương ứng. Hình thức trình bày của tài liệu lấy cảm hứng từ hai cuốn sách kinh điển của Martin Fowler là *[Patterns of Enterprise Application Architecture](https://books.google.com/books/about/Patterns_of_enterprise_application_archi.html?id=FyWZt5DdvFkC)* và *[Refactoring](https://books.google.com/books/about/Refactoring.html?id=1MsETFPD3I0C)*.

## Ai nên đọc tài liệu này? (Who should read this document?)

Bất kỳ lập trình viên nào đang xây dựng các ứng dụng vận hành dưới dạng dịch vụ. Các kỹ sư vận hành (*Ops engineers*) chịu trách nhiệm triển khai hoặc quản lý những ứng dụng như vậy.

## Tổng quan Mười hai Nhân tố (The Twelve Factors)

Trước khi đi sâu vào từng nhân tố, dưới đây là danh mục đầy đủ 12 nguyên tắc cốt lõi tạo nên phương pháp luận:

| Nhân tố | Tên tiếng Anh | Khẩu hiệu nguyên tác |
| --- | --- | --- |
| **I. Cơ sở mã nguồn** | Codebase | Một cơ sở mã nguồn duy nhất được theo dõi trong hệ thống quản lý phiên bản, nhiều bản triển khai |
| **II. Thành phần phụ thuộc** | Dependencies | Khai báo tường minh và cô lập hoàn toàn các thành phần phụ thuộc |
| **III. Cấu hình** | Config | Lưu trữ cấu hình trong biến môi trường |
| **IV. Dịch vụ hậu phương** | Backing services | Xem các dịch vụ hậu phương như các tài nguyên gắn kèm |
| **V. Biên dịch, Phát hành, Thực thi** | Build, release, run | Tách biệt nghiêm ngặt giai đoạn biên dịch và giai đoạn thực thi |
| **VI. Tiến trình** | Processes | Thực thi ứng dụng dưới dạng một hoặc nhiều tiến trình không trạng thái |
| **VII. Gắn cổng dịch vụ** | Port binding | Xuất bản dịch vụ thông qua cơ chế gắn cổng |
| **VIII. Tính đồng thời** | Concurrency | Mở rộng quy mô theo chiều ngang thông qua mô hình tiến trình |
| **IX. Khả năng sẵn sàng thay thế** | Disposability | Tối đa hóa độ bền vững nhờ khởi động nhanh và tắt máy duyên dáng |
| **X. Tương đồng Dev/Prod** | Dev/prod parity | Giữ cho môi trường phát triển, kiểm thử dàn dựng và sản xuất giống nhau nhất có thể |
| **XI. Nhật ký hệ thống** | Logs | Xem nhật ký như các luồng sự kiện liên tục |
| **XII. Tiến trình quản trị** | Admin processes | Chạy các tác vụ quản trị/bảo trì dưới dạng các tiến trình chạy một lần |

---

## I. Cơ sở mã nguồn (Codebase)

### Một cơ sở mã nguồn được theo dõi trong hệ thống quản lý phiên bản, nhiều bản triển khai

Một ứng dụng mười hai nhân tố luôn được theo dõi trong một hệ thống quản lý phiên bản (*version control system*), chẳng hạn như [Git](http://git-scm.com/), [Mercurial](https://www.mercurial-scm.org/) hoặc [Subversion](http://subversion.apache.org/). Một bản sao của cơ sở dữ liệu theo dõi lịch sử phiên bản được gọi là một *kho mã nguồn* (*code repository*), thường được gọi tắt là *code repo* hoặc đơn giản là *repo*.

Một *cơ sở mã nguồn* (*codebase*) là bất kỳ một kho đơn lẻ nào (trong hệ thống quản lý phiên bản tập trung như Subversion), hoặc bất kỳ tập hợp các kho nào có chung một commit gốc (*root commit*, trong hệ thống quản lý phiên bản phân tán như Git).

```text
                       +-----------------------+
                       |   Codebase (1 Repo)   |
                       |   git://.../my-app    |
                       +-----------+-----------+
                                   |
          +------------------------+------------------------+
          |                        |                        |
          v                        v                        v
+-------------------+    +-------------------+    +-------------------+
| Production Deploy |    |  Staging Deploy   |    | Dev Local Deploys |
|   (commit v1.4)   |    |  (commit v1.5rc)  |    | (feature branch)  |
+-------------------+    +-------------------+    +-------------------+
```

*(Minh họa nguyên tác: Một cơ sở mã nguồn ánh xạ tới nhiều bản triển khai khác nhau.)*

Luôn có một mối tương quan **một-đối-một** (*one-to-one correlation*) giữa cơ sở mã nguồn và ứng dụng:

- Nếu có nhiều cơ sở mã nguồn, đó không phải là một ứng dụng — đó là một **hệ thống phân tán** (*distributed system*). Mỗi thành phần trong một hệ thống phân tán là một ứng dụng độc lập, và mỗi ứng dụng đó đều có thể tự tuân thủ phương pháp luận mười hai nhân tố.
- Việc nhiều ứng dụng dùng chung cùng một mã nguồn trực tiếp là một sự vi phạm nguyên tắc mười hai nhân tố. Giải pháp ở đây là tách phần mã dùng chung thành các thư viện (*libraries*) để có thể đưa vào từng ứng dụng thông qua [trình quản lý phụ thuộc](#ii-thanh-phan-phu-thuoc-dependencies) (*dependency manager*).

Chỉ có duy nhất một cơ sở mã nguồn cho mỗi ứng dụng, nhưng sẽ có nhiều *bản triển khai* (*deploys*) của ứng dụng đó. Một *deploy* là một thực thể đang chạy (*running instance*) của ứng dụng. Thông thường đây là một hệ thống sản xuất (*production site*) và một hoặc nhiều hệ thống dàn dựng (*staging sites*). Ngoài ra, mỗi lập trình viên đều có một bản sao của ứng dụng đang chạy trong môi trường phát triển cục bộ của họ, và mỗi bản sao đó cũng được tính là một *deploy*.

Cơ sở mã nguồn là giống hệt nhau trên tất cả các bản triển khai, mặc dù các phiên bản khác nhau có thể đang hoạt động ở từng bản triển khai. Ví dụ, một lập trình viên có vài commit chưa được đưa lên môi trường staging; môi trường staging lại có vài commit chưa được đưa lên production. Nhưng tất cả chúng đều chia sẻ chung một cơ sở mã nguồn, qua đó giúp nhận diện chúng là các bản triển khai khác nhau của cùng một ứng dụng.

:::concept Phân biệt Codebase, Deploy và Release trong Kiến trúc Vận hành
Nhiều đội kỹ thuật nhầm lẫn giữa ba khái niệm nền tảng của 12-Factor App, dẫn đến sai lầm khi thiết kế pipeline CI/CD và quản lý cấu hình:

- **Codebase (Cơ sở mã nguồn):** Chính là lịch sử mã nguồn bất biến nằm trong VCS (ví dụ một kho Git xác định bởi *root commit*). Nó là nguồn chân lý duy nhất (*single source of truth*) về mã lệnh, chưa chứa bí mật hay cấu hình riêng của bất kỳ máy chủ nào.
- **Deploy (Bản triển khai / Môi trường chạy):** Là một thực thể đang vận hành của ứng dụng gắn với một ngữ cảnh hạ tầng cụ thể (`production-us-east`, `staging`, hay `localhost` trên máy lập trình viên). Mỗi deploy sở hữu tập **Config** và tập **Backing Services** riêng biệt.
- **Release (Bản phát hành — sẽ đào sâu ở Nhân tố V):** Là điểm giao cắt bất biến tại một thời điểm giữa một **Build** (tạo ra từ một commit cụ thể của Codebase) và **Config** hiện hành của một Deploy. Một Deploy có thể chạy qua hàng trăm Release liên tiếp theo thời gian (`v101`, `v102`, `v103`), và mỗi Release có thể quay ngược (*rollback*) tức thì.

Tóm gọn: **1 Codebase $\to$ N Deploys $\to$ Chuỗi tuyến tính các Releases bất biến theo thời gian.**
:::

---

## II. Thành phần phụ thuộc (Dependencies)

### Khai báo tường minh và cô lập các thành phần phụ thuộc

Hầu hết các ngôn ngữ lập trình đều cung cấp một hệ thống đóng gói để phân phối các thư viện hỗ trợ, chẳng hạn như [CPAN](http://www.cpan.org/) cho Perl hoặc [Rubygems](http://rubygems.org/) cho Ruby. Các thư viện được cài đặt thông qua hệ thống đóng gói có thể được cài đặt trên toàn hệ thống (gọi là *"site packages"*) hoặc giới hạn phạm vi bên trong thư mục chứa ứng dụng (gọi là *"vendoring"* hoặc *"bundling"*).

**Một ứng dụng mười hai nhân tố không bao giờ dựa vào sự tồn tại ngầm định của các gói thư viện cài đặt toàn hệ thống.** Nó khai báo mọi thành phần phụ thuộc, một cách đầy đủ và chính xác, thông qua một tệp *khai báo phụ thuộc* (*dependency declaration manifest*). Hơn nữa, nó sử dụng một công cụ *cô lập phụ thuộc* (*dependency isolation*) trong quá trình thực thi để đảm bảo không có phụ thuộc ngầm nào *"rò rỉ vào"* (*leak in*) từ hệ thống xung quanh. Đặc tả phụ thuộc đầy đủ và tường minh này được áp dụng đồng nhất cho cả môi trường sản xuất lẫn môi trường phát triển.

Ví dụ, [Bundler](https://bundler.io/) dành cho Ruby cung cấp định dạng tệp khai báo `Gemfile` cho bước khai báo phụ thuộc và lệnh `bundle exec` cho bước cô lập phụ thuộc. Trong Python có hai công cụ riêng biệt cho hai bước này — [Pip](http://www.pip-installer.org/en/latest/) được dùng để khai báo và [Virtualenv](http://www.virtualenv.org/en/latest/) được dùng để cô lập. Ngay cả ngôn ngữ C cũng có [Autoconf](http://www.gnu.org/s/autoconf/) cho khai báo phụ thuộc, và liên kết tĩnh (*static linking*) có thể cung cấp khả năng cô lập phụ thuộc. Bất kể bộ công cụ là gì, khai báo phụ thuộc và cô lập phụ thuộc **phải luôn được sử dụng cùng nhau** — chỉ áp dụng một trong hai là không đủ để đáp ứng chuẩn mười hai nhân tố.

Một lợi ích của việc khai báo phụ thuộc tường minh là nó đơn giản hóa quá trình thiết lập cho các lập trình viên mới tham gia vào ứng dụng. Lập trình viên mới chỉ cần kéo mã nguồn (*check out*) về máy tính phát triển của họ, với điều kiện tiên quyết duy nhất là đã cài đặt trình thực thi ngôn ngữ (*language runtime*) và trình quản lý phụ thuộc. Họ sẽ có thể thiết lập mọi thứ cần thiết để chạy mã của ứng dụng chỉ bằng một *lệnh biên dịch mang tính tất định* (*deterministic build command*). Ví dụ, lệnh dựng cho Ruby/Bundler là `bundle install`, còn đối với Clojure/[Leiningen](https://github.com/technomancy/leiningen#readme) là `lein deps`.

Các ứng dụng mười hai nhân tố cũng **không dựa vào sự tồn tại ngầm định của bất kỳ công cụ hệ thống nào**. Các ví dụ bao gồm việc gọi lệnh shell ra bên ngoài tới ImageMagick hoặc `curl`. Dù những công cụ này có thể tồn tại sẵn trên nhiều hoặc thậm chí phần lớn các hệ thống, không có gì đảm bảo rằng chúng sẽ tồn tại trên mọi hệ thống mà ứng dụng có thể chạy trong tương lai, hoặc liệu phiên bản tìm thấy trên một hệ thống tương lai có còn tương thích với ứng dụng hay không. Nếu ứng dụng cần gọi ra một công cụ hệ thống, công cụ đó nên được đóng gói kèm (*vendored*) vào bên trong ứng dụng.

:::concept Cơ chế Cô lập Phụ thuộc: Tầng Ứng dụng vs. Tầng Hệ điều hành
Khi Adam Wiggins viết tài liệu này năm 2011–2012 (trước khi Docker bùng nổ năm 2013), việc cô lập phụ thuộc chủ yếu diễn ra ở **tầng ứng dụng (user-space runtime)**:

- **Cô lập tầng ứng dụng:** Các công cụ như `virtualenv`/`venv` (Python), `bundle exec` (Ruby), `node_modules` cục bộ (Node.js) thao tác trên biến môi trường đường dẫn tìm kiếm thư viện (`PATH`, `PYTHONPATH`, `GEM_PATH`, `NODE_PATH`) để trình thông dịch chỉ nạp gói từ thư mục cục bộ thay vì `/usr/lib`. Tuy nhiên, cơ chế này **không cô lập được thư viện chia sẻ mức hệ điều hành** (`glibc`, `libssl`, `libpq`, `ffmpeg`, `ImageMagick`). Đây chính là lý do nguyên tác phải nhấn mạnh quy tắc "vendor cả công cụ hệ thống", một yêu cầu cực kỳ khó khăn khi chạy trực tiếp trên máy chủ Linux dùng chung.
- **Cô lập tầng hệ điều hành (OS-level isolation):** Công nghệ Container trên Linux giải quyết triệt để ranh giới này bằng cách kết hợp **Mount Namespace (`mnt`)** + **`pivot_root` / OverlayFS** (mỗi tiến trình nhìn thấy một hệ thống tệp gốc `/` đóng gói sẵn đúng phiên bản `glibc`, `openssl`, `curl`, runtime và thư viện ứng dụng), **PID/Network/IPC Namespaces**, và **cgroups v2** (giới hạn tài nguyên CPU/RAM). Nhờ đó, hợp đồng với hệ điều hành bên dưới được thu hẹp xuống mức duy nhất: giao diện **Linux Kernel ABI** (syscalls).
:::

---

:::modern2026 Monorepo, OCI Container Images, Lockfiles Tái lập & Bảo mật Chuỗi cung ứng (2026) | status=evolved
Cả Nhân tố I và Nhân tố II đều chứng kiến sự tiến hóa sâu sắc sau 14 năm khi quy mô tổ chức kỹ thuật và yêu cầu an ninh chuỗi cung ứng phần mềm thay đổi căn bản:

**1. Monorepo thách thức giáo điều "1-repo-1-app" cổ điển:**
Nguyên tác năm 2012 quy định nghiêm ngặt "1 ứng dụng = 1 kho Git" để tránh mã nguồn chồng chéo. Tuy nhiên, đến năm 2026, rất nhiều tổ chức kỹ thuật lớn lẫn startup công nghệ (Google, Meta, Uber, Vercel, các đội nền tảng dùng TypeScript/Go/Rust) vận hành mô hình **Monorepo** với các hệ thống build phân tán thông minh như **Bazel**, **Nx**, **Turborepo** hay **Pants**.
- *Điểm tinh tế:* Monorepo hiện đại **không vi phạm tinh thần của Nhân tố I** nếu ranh giới giữa các ứng dụng vẫn được thực thi bằng đồ thị phụ thuộc tường minh (*explicit dependency graph* / *visibility rules*). Thay vì tách ở cấp độ kho Git vật lý, mỗi ứng dụng là một **đơn vị build và deploy độc lập** (*build target* / *deployable unit*) trong cùng một cây mã nguồn. Các thư viện dùng chung nằm trong thư mục `libs/` hoặc `packages/` có ranh giới phiên bản nội bộ rõ ràng, cho phép thực hiện các thay đổi nguyên tử (*atomic cross-service refactoring*) và tái sử dụng *Remote Build Cache* mà không phải chịu địa ngục đồng bộ phiên bản đa kho (*polyrepo version hell*).

**2. OCI Container Images hoàn thiện tuyệt đối Nhân tố II:**
Lời khuyên năm 2012 về việc *vendor* ImageMagick hay `curl` nay trở nên hoàn toàn tự nhiên nhờ **OCI Container Images** (Docker, BuildKit, Podman) với mô hình **Multi-stage Build** và **Distroless / Scratch images**:
- Tầng *builder* chứa đầy đủ trình biên dịch và công cụ dựng; tầng *runtime* cuối cùng chỉ chứa tệp nhị phân tĩnh (Go/Rust) hoặc bộ runtime tối giản kèm đúng các thư viện chia sẻ cần thiết — loại bỏ cả shell (`/bin/sh`) lẫn `curl` thừa thãi để thu nhỏ bề mặt tấn công (*attack surface*).

**3. Lockfiles Tái lập Tuyệt đối (Cryptographic Reproducibility):**
Khai báo `requirements.txt` hay `Gemfile` kiểu cũ không đủ ngăn các bản vá phụ (*transitive dependencies*) tự động thay đổi giữa hai lần build. Tiêu chuẩn 2026 bắt buộc sử dụng **Lockfile có mã băm mật mã (SHA-256)** và trình quản lý gói tất định tốc độ cao: **`uv`** (`uv.lock` thay thế dần `pip` + `virtualenv` rời rạc trong Python), **`Cargo.lock`** (Rust), **`pnpm-lock.yaml`** (Node.js/TypeScript), **`go.sum`** (Go), hoặc cao hơn nữa là **Nix Flakes** cho phép đóng băng toàn bộ cây phụ thuộc từ mức thư viện C đến trình biên dịch.

**4. Bảo mật Chuỗi cung ứng Phần mềm (Software Supply Chain Security):**
Năm 2012, Nhân tố II chỉ lo ứng dụng "chạy được giống nhau mọi nơi". Năm 2026, sau hàng loạt cuộc tấn công chuỗi cung ứng (SolarWinds, XZ Utils, typosquatting trên npm/PyPI), việc quản lý phụ thuộc bắt buộc phải đi kèm kiểm chứng mật mã:
- **SBOM (Software Bill of Materials):** Tự động xuất bảng kê toàn bộ thư viện trực tiếp và bắc cầu theo chuẩn **CycloneDX** hoặc **SPDX** gắn liền với mỗi ảnh OCI.
- **SLSA (Supply-chain Levels for Software Artifacts):** Đính kèm chứng thực nguồn gốc (*provenance attestation*) chứng minh artifact được biên dịch trên hệ thống CI độc lập từ đúng commit Git nào, không bị can thiệp thủ công.
- **Ký và Xác thực ảnh bằng Sigstore / Cosign:** Sử dụng chữ ký không khóa dài hạn (*keyless OIDC signing*) kết hợp nhật ký minh bạch Rekor; cụm Kubernetes kiểm tra chữ ký qua admission controller (**Kyverno** / **OPA Gatekeeper**) trước khi cho phép Pod khởi chạy.
:::
