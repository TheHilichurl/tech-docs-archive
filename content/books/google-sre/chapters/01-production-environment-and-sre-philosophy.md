# Chương 1: Triết lý SRE & Môi trường Sản xuất Quy mô Lớn tại Google

> **Định vị kiến trúc:** Chương này phân tích Phần I (*Introduction* & *The Production Environment at Google*) của nguyên tác *Site Reliability Engineering: How Google Runs Production Systems* (O'Reilly, 2016): bản chất kỹ thuật của SRE, đối chiếu với DevOps/Sysadmin, trần 50% kỹ thuật và kiến trúc hạ tầng Borg – tiền thân của Kubernetes.

---

## 1. Bản chất của Site Reliability Engineering (SRE)

> *"Hy vọng không phải là một chiến lược."* (*Hope is not a strategy.*) — Khẩu hiệu kinh điển của Google SRE.

Các hệ thống phân tán quy mô lớn không bao giờ tự vận hành bền vững. Khi dịch vụ tăng trưởng lên hàng trăm nghìn nhân CPU toàn cầu, bài toán trọng tâm là **duy trì độ tin cậy cao mà không để chi phí nhân sự vận hành phình to tuyến tính theo quy mô hệ thống**.

### 1.1. Hai nhóm chi phí của mô hình Sysadmin truyền thống

Mô hình quản trị hệ thống (*Sysadmin*) tách biệt đội Phát triển (*Dev*) và đội Vận hành (*Ops*). Ở quy mô lớn, sự chia tách này tạo ra hai nhóm chi phí chí mạng:

1. **Chi phí trực tiếp — Mở rộng tuyến tính $O(N)$:** Khi quản lý thay đổi và xử lý sự cố dựa vào thao tác thủ công, biên chế đội Ops tăng tuyến tính theo lưu lượng $Q$ (QPS) và số dịch vụ $C$:
   $$H_{\text{ops}}(Q, C) = \alpha \cdot Q + \beta \cdot C + H_0$$
   với $\alpha, \beta > 0$ là hệ số lao động thủ công trên mỗi đơn vị tải và dịch vụ.
2. **Chi phí gián tiếp — Xung đột cấu trúc (*Structural Conflict*):** Dev tối ưu tốc độ phát hành (*velocity*), còn Ops chịu trách nhiệm độ ổn định (*uptime*) khi giữ *pager*. Vì khoảng **70% sự cố sản xuất bắt nguồn từ một thay đổi trên hệ thống đang chạy** (mã nguồn, cấu hình, hình thái lưu lượng), hai đội rơi vào đối đầu trực diện. Ops dựng hàng rào phê duyệt ngày càng dày đặc (*change gates*); Dev lách luật bằng cờ tính năng (*flag flips*), vá lẻ (*cherry-picks*) hoặc chia mảnh dịch vụ. Kết quả là "chiến tranh chiến hào" (*trench warfare*), xói mòn niềm tin và kìm hãm cả tốc độ lẫn ổn định.

### 1.2. Định nghĩa gốc của Benjamin Treynor Sloss & Cơ cấu tuyển dụng

Năm 2003, khi tiếp quản đội Sản xuất 7 người tại Google, Benjamin Treynor Sloss đã xác lập định nghĩa kinh điển:

> **SRE là kết quả xảy ra khi bạn yêu cầu một kỹ sư phần mềm thiết kế một đội ngũ vận hành (*SRE is what happens when you ask a software engineer to design an operations team*).**

Bản chất SRE là **áp dụng kỹ thuật phần mềm cho bài toán vận hành**. Google tuyển SRE theo hai nhánh bổ trợ chặt chẽ:
- **50–60% là Kỹ sư Phần mềm (SWE):** Vượt qua đúng chuẩn phỏng vấn thuật toán và thiết kế hệ thống của Google SWE.
- **40–50% là Kỹ sư Hệ thống (SWE-Systems):** Đạt 85–99% chuẩn SWE kèm chuyên môn sâu về nhân UNIX (*kernel internals*, lập lịch, bộ nhớ ảo) và mạng L1–L3.

Nhờ cơ cấu này, SRE vừa nhanh chóng chán ghét thao tác lặp lại, vừa đủ năng lực viết phần mềm tự động hóa triệt để — hướng tới hệ thống **tự trị (*autonomous*)** chứ không chỉ **được tự động hóa (*automated*)**, đồng thời chia sẻ chung kho mã nguồn và ngôn ngữ kỹ thuật với đội SWE.

### 1.3. Đối chiếu SRE với DevOps truyền thống

Nếu **DevOps** (cuối 2008) là một triết lý văn hóa nhấn mạnh cộng tác Dev–Ops và tự động hóa, thì Google SRE là một **bản cài đặt cụ thể kèm các ràng buộc định lượng** (*class SRE implements DevOps*):

| Tiêu chí | Sysadmin Truyền thống | DevOps (Nguyên lý chung) | Google SRE (Đặc tả kỹ thuật) |
| --- | --- | --- | --- |
| **Xử lý xung đột Dev–Ops** | Tách đội, chặn bằng Change Gates | Văn hóa chia sẻ trách nhiệm | Định lượng bằng **SLO** & **Error Budget** |
| **Định mức lao động Ops** | Không giới hạn (80–100%) | Khuyến khích tự động hóa | **Trần cứng 50% Ops/Toil**, $\ge 50\%$ coding |
| **Mở rộng nhân sự** | Tuyến tính $O(N)$ | Tùy độ trưởng thành tổ chức | **Dưới tuyến tính (*sublinear*)** $O(\log N)$ |
| **Quản trị thất bại** | Né tránh thay đổi, quy lỗi | Học từ sự cố | **Blameless Postmortem** & tối ưu **MTTR** |
| **Van xả áp (*Safety Valve*)** | Không có | Thỏa thuận linh hoạt | Chuyển trả ticket/pager về Dev khi vượt trần |

---

## 2. Phân bổ Nguồn lực 50% & Trách nhiệm Chung Dev–SRE

### 2.1. Trần 50% Kỹ thuật (*50% Engineering Cap*) & Toán học Sublinear Scaling

Không có kỷ luật đo lường, tải vận hành sẽ tự nở ra chiếm trọn 100% quỹ thời gian. Google áp đặt **trần 50% thời gian vận hành** (on-call, ticket, thao tác thủ công) trên toàn đội SRE; tối thiểu **50% thời gian còn lại** phải dành cho phát triển phần mềm nhằm nâng độ tin cậy và triệt tiêu lao động thủ công.

Giả sử dịch vụ tăng trưởng với hệ số $\gamma > 1$ mỗi năm, còn quỹ 50% thời gian lập trình giúp tự động hóa tỷ lệ $\eta \in (0, 1)$ tải vận hành hiện hữu mỗi chu kỳ. Tải vận hành $L_t$ tiến hóa theo:

$$L_{t+1} = \gamma \cdot (1 - \eta) \cdot L_t$$

Điều kiện để giữ $L_t$ ổn định dưới trần vận hành mà không tăng nhân sự tuyến tính là:

$$\gamma \cdot (1 - \eta) \le 1 \iff \eta \ge 1 - \frac{1}{\gamma}$$

Nếu lưu lượng tăng gấp đôi mỗi năm ($\gamma = 2$), đội SRE phải loại bỏ tối thiểu $\eta = 50\%$ tải thủ công mỗi năm bằng phần mềm; nếu đánh mất quỹ 50% coding, $\eta \to 0$ và tải vận hành bùng nổ theo hàm mũ $\gamma^t$.

### 2.2. Trách nhiệm chung Dev–SRE & Cơ chế Van xả áp

Google đo lường liên tục phân bổ thời gian của mọi đội SRE. Khi tỷ lệ vận hành vượt 50% kéo dài, cơ chế **van xả áp (*safety valve*)** chuyển trả phần tải dư (bug, ticket, thậm chí lịch trực *pager*) về cho đội phát triển sản phẩm (*Dev*) cho tới khi tải SRE hạ về $\le 50\%$. Vòng phản hồi này buộc Dev có động cơ trực tiếp xây dựng hệ thống tự phục hồi và giảm độ ồn cảnh báo. Điều kiện sống còn là sự bảo trợ từ lãnh đạo cấp cao để SRE có thực quyền đóng băng phát hành khi cạn *Error Budget* hoặc trả lại *pager*.

### 2.3. Bảy trụ cột vận hành của SRE

Mọi đội SRE chia sẻ 7 nguyên lý thực thi cốt lõi:
1. **Tập trung vào kỹ thuật:** Tối đa trung bình **2 sự cố mỗi ca trực 8–12 giờ**, đủ thời gian khắc phục dứt điểm và viết hậu kiểm (*postmortem*).
2. **Tối đa hóa tốc độ thay đổi trong SLO:** Dùng *Error Budget* ($1 - \text{SLO}$) cân bằng rủi ro và đổi mới.
3. **Giám sát hướng hành động:** Loại bỏ email alert thủ công; đầu ra giám sát chỉ gồm **Alerts** (hành động ngay), **Tickets** (xử lý trong vài ngày) và **Logging** (chẩn đoán hồi cứu).
4. **Ứng phó khẩn cấp bằng Playbook:** Độ tin cậy phụ thuộc **MTTF** và **MTTR**. Chuẩn hóa *Playbook* kèm diễn tập *Wheel of Misfortune* giúp giảm **MTTR khoảng $3\times$**.
5. **Quản lý thay đổi tự động:** Loại con người khỏi vòng lặp phát hành qua triển khai lũy tiến (*progressive rollouts*), phát hiện bất thường nhanh và hoàn tác (*rollback*) tự động.
6. **Dự báo nhu cầu & Hoạch định năng lực:** Kết hợp tăng trưởng hữu cơ (*organic*) và vô cơ (*inorganic*), hiệu chuẩn định kỳ bằng *load testing*.
7. **Cấp phát & Hiệu suất:** SRE kiểm soát cấp phát và tối ưu hiệu năng mã nguồn vì hiệu năng quyết định trực tiếp năng lực chịu tải và chi phí.

:::concept Toán học Hàng đợi: Vì sao Chậm đi tương đương Mất Năng lực
Theo mô hình hàng đợi $M/M/1$ với tốc độ yêu cầu đến $\lambda$, tốc độ phục vụ cực đại $\mu$ và độ bão hòa $\rho = \lambda / \mu < 1$, thời gian đáp ứng trung bình là:
$$E[T] = \frac{1}{\mu - \lambda} = \frac{1/\mu}{1 - \rho}$$
Khi $\rho \to 1^-$, $E[T] \to +\infty$ — hệ thống tắc nghẽn và coi như ngừng phục vụ trước khi CPU chạm 100%. Do đó, tối ưu phần mềm giảm 20% CPU trên mỗi yêu cầu (tăng $\mu$ lên $1.25\times$) mang lại lợi ích kép: cắt giảm trực tiếp 20% chi phí phần cứng và mở rộng biên độ an toàn trước tải đỉnh.
:::

---

## 3. Hạ tầng Sản xuất Quy mô Lớn tại Google

Google vận hành trung tâm dữ liệu như một "Siêu máy tính quy mô nhà kho" (*Warehouse-Scale Computer*).

### 3.1. Phần cứng Đồng nhất & Mạng Trung tâm Dữ liệu

Google tách biệt **Machine** (phần cứng vật lý hoặc máy ảo) với **Server** (tiến trình phần mềm cung cấp dịch vụ). Phần cứng đồng nhất (*homogeneous*) cho phép mọi máy chạy bất kỳ dịch vụ nào. Tô-pô vật lý gồm 5 tầng:

```text
Campus (Các tòa DC lân cận) -> Datacenter Building -> Cluster (Borg Cell) -> Row -> Rack (Top-of-Rack Switch + hàng chục Machines)
```

Với hàng chục nghìn máy trên mỗi cụm, hỏng phần cứng xảy ra liên tục mỗi ngày (hàng nghìn máy và ổ đĩa hỏng mỗi năm), nên lớp phần mềm hệ thống phải trừu tượng hóa hoàn toàn lỗi phần cứng. Về tầng mạng:
- **Jupiter:** Mạng nội bộ DC kiến trúc **Clos fabric** kết nối hàng trăm switch tự thiết kế, đạt băng thông cắt đôi (*bisection bandwidth*) tới **1,3 Pbps**.
- **B4 & BwE:** Mạng WAN liên DC dựa trên **SDN (OpenFlow)** dùng bộ điều khiển trung tâm định tuyến tối ưu, kết hợp **Bandwidth Enforcer (BwE)** cấp phát băng thông đàn hồi theo mức ưu tiên dịch vụ.

### 3.2. Borg — Hệ điều hành Cụm và Dòng dõi tới Kubernetes

**Borg** là hệ điều hành cụm phân tán — tiền thân trực tiếp của **Kubernetes** (2014). Các thực thể cốt lõi của Borg bao gồm:
- **Cell & Cluster:** Một Cluster chứa một **Borg Cell** chính (~10.000 máy) do **BorgMaster** (5 bản sao Paxos) điều phối, giao tiếp với tác nhân **Borglet** trên từng máy.
- **Job & Task:** Một **Job** (dịch vụ chạy vô hạn hoặc tác vụ lô MapReduce) gồm từ một đến hàng nghìn **Task** (tiến trình Linux) giống nhau.
- **Alloc (Allocation):** Tập tài nguyên đặt chỗ trước (CPU, RAM, đĩa, cổng) trên cùng một máy để nhiều Task liên quan chia sẻ cục bộ — tiền thân của **Pod** trong Kubernetes.
- **Cô lập `cgroups` & Xếp thùng (*Bin-packing*):** Google đóng góp **Linux `cgroups`** để Borg giới hạn tài nguyên từng Task, nén đồng thời tải *prod* và *batch* lên chung máy vật lý nhưng rải Task qua nhiều miền lỗi (*rack*, *power domain*) tránh SPOF. Task vượt RAM khai báo bị Borglet OOM-kill và khởi động lại ngay.
- **Borg Naming Service (BNS):** Vì Task liên tục dịch chuyển khi máy lỗi, BNS ánh xạ định danh ổn định `/bns/<cluster>/<user>/<job>/<task_num>` sang `<IP>:<port>` thông qua **Chubby**.

| Google Borg | Kubernetes (2026) | Vai trò kiến trúc |
| --- | --- | --- |
| **BorgMaster** (Paxos) | **Control Plane** (`apiserver`, `etcd` Raft, `scheduler`) | Lưu trạng thái cụm, lập lịch và đối soát |
| **Borglet** | **kubelet** + `containerd` | Quản lý vòng đời tiến trình, cưỡng chế `cgroups` |
| **Cell** | **Kubernetes Cluster** | Miền cô lập lỗi của mặt phẳng điều khiển |
| **Job / Alloc / Task** | **Deployment / Pod / Container** | Phân cấp dịch vụ, gói tài nguyên và tiến trình |
| **BNS** (`/bns/...`) | **Service & CoreDNS / EndpointSlices** | Khám phá dịch vụ độc lập với IP động |

### 3.3. Ngăn xếp Lưu trữ, Khóa Phân tán & Hạ tầng Phần mềm

- **Lưu trữ đa tầng:** **D** (quản lý HDD/SSD trên từng máy) $\to$ **Colossus** (hệ thống tệp cụm kế nhiệm GFS, sao chép & *erasure coding*) $\to$ **Bigtable** (NoSQL petabyte nhất quán sau cùng xuyên DC), **Spanner** (SQL toàn cầu nhất quán mạnh qua Paxos + TrueTime) và **Blobstore**.
- **Chubby:** Dịch vụ khóa phân tán dùng **Paxos**, phục vụ bầu chọn nút chủ (*leader election*) và lưu ánh xạ BNS.
- **GSLB & Stubby:** **GSLB** cân bằng tải toàn cầu ở 3 tầng (DNS địa lý, dịch vụ người dùng, RPC nội bộ). **Stubby** (mã nguồn mở là **gRPC**) dùng **Protobuf** (nhỏ hơn $3\text{--}10\times$, nhanh hơn $20\text{--}100\times$ so với XML). Mọi binary tích hợp cổng HTTP xuất chỉ số cho **Borgmon** và xây dựng trên một *monorepo* chung với kiểm thử liên tục.

---

## 4. Nghiên cứu Tình huống: Dịch vụ Shakespeare & Dự phòng $N+2$

Dịch vụ tìm kiếm **Shakespeare** (MapReduce lập chỉ mục vào Bigtable + cụm frontend/backend 24/7) minh họa luồng xử lý thực tế tại Google:

```text
[Browser] -(1) DNS-> [Google DNS/GSLB] -(2) TCP/TLS-> [GFE Proxy]
  -(3) GSLB+RPC-> [Shakespeare Frontend] -(4) GSLB+BNS-> [Backend] -(5) RPC-> [Bigtable]
```

Mỗi task backend chịu tải tối đa $100\text{ QPS}$. Với tải đỉnh toàn cầu $Q_{\text{peak}} = 3.470\text{ QPS}$, số task tối thiểu là $N = \lceil 3470 / 100 \rceil = 35$. Quy tắc dự phòng **$N+2$** yêu cầu $37$ tasks để chịu đồng thời 1 task tạm ngừng khi cập nhật (*rolling update*) và 1 máy hỏng đột xuất.

Phân bổ theo khu vực (Bắc Mỹ $1.430$, Châu Âu/Phi $1.400$, Châu Á/Úc $350$, Nam Mỹ $290$ QPS), quy tắc $N+2$ cho $17$ tasks ở Mỹ, $16$ ở Châu Âu và $6$ ở Châu Á (rải trên 2–3 cụm). Riêng Nam Mỹ được hạ xuống $N+1 = 4$ tasks để tiết kiệm 20% phần cứng — chấp nhận GSLB điều hướng phần tràn sang Bắc Mỹ. Bigtable được sao chép tại từng vùng để triệt tiêu độ trễ xuyên đại dương.

### Hiện thực hóa Đặc tả Borg trên Kubernetes

Bản YAML dưới đây hiện thực hóa cụm `shakespeare-backend` vùng Bắc Mỹ ($N+2 = 17$, rải miền lỗi theo zone, `cgroups` Guaranteed QoS và `PodDisruptionBudget` giữ chặt $N=15$):

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shakespeare-backend
  namespace: search-prod
spec:
  replicas: 17 # N=15 (1430 QPS / 100 QPS) + 2 dự phòng (N+2)
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxUnavailable: 1
      maxSurge: 1
  selector:
    matchLabels:
      app: shakespeare-backend
  template:
    metadata:
      labels:
        app: shakespeare-backend
      annotations:
        prometheus.io/scrape: "true"
        prometheus.io/port: "9090"
    spec:
      topologySpreadConstraints:
        - maxSkew: 1
          topologyKey: topology.kubernetes.io/zone
          whenUnsatisfiable: DoNotSchedule
          labelSelector:
            matchLabels:
              app: shakespeare-backend
      containers:
        - name: server
          image: registry.internal/search/shakespeare-backend@sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08
          ports:
            - name: grpc
              containerPort: 8080
            - name: metrics
              containerPort: 9090
          resources:
            requests: { cpu: "2000m", memory: "2Gi" }
            limits:   { cpu: "2000m", memory: "2Gi" }
          readinessProbe:
            grpc: { port: 8080 }
            periodSeconds: 5
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: shakespeare-backend-pdb
  namespace: search-prod
spec:
  minAvailable: 15 # Bảo toàn đúng N=15 trong mọi đợt nâng cấp node tự động
  selector:
    matchLabels:
      app: shakespeare-backend
```

:::concept Bảo toàn $N+2$ bằng Guaranteed QoS, `cgroups v2` & `PodDisruptionBudget`
Hai cấu hình then chốt trong bản YAML trên chuyển thể trực tiếp cơ chế cô lập của Borg:
1. **Guaranteed QoS (`requests == limits`):** Cố định hạn mức CPU/RAM trong `cgroups v2` và đặt `oom_score_adj = -997`, buộc nhân Linux luôn tiêu diệt tiến trình ưu tiên thấp trước khi đụng vào dịch vụ sản xuất khi thiếu bộ nhớ.
2. **`PodDisruptionBudget` (`minAvailable: 15`):** Ngăn bộ điều khiển bảo trì node tự động (*Node Upgrade Controller*) trục xuất đồng thời quá 2 bản sao, bảo toàn toán học dự phòng $N+2$ hoàn toàn tự trị.
:::

---

:::modern2026 Từ SRE 2016 đến Platform Engineering, eBPF & Hạ tầng AI (2026) | status=evolved
Sau một thập kỷ, triết lý SRE vẫn giữ nguyên giá trị nền tảng nhưng đã tiến hóa mạnh trên ba trục:

**1. Phân vai SRE và Platform Engineering (IDP):**
Ít doanh nghiệp duy trì nổi *Embedded SRE* cho mọi đội sản phẩm. Chuẩn mực 2026 tách rõ **Platform Engineering** (xây *Internal Developer Platforms* / *Golden Paths* trên Kubernetes, Crossplane, GitOps giúp Dev tự vận hành an toàn) và **SRE** (bảo vệ hệ thống lõi Tier-0/Tier-1, thiết kế kiến trúc đa vùng và khung SLO/Error Budget toàn tổ chức).

**2. Kubernetes hậu-Borg: eBPF và Lập lịch Cụm GPU/AI:**
Tầng mạng cụm chuyển sang **eBPF** (Cilium) thay `iptables` để tránh suy giảm $O(N)$. Đồng thời, bộ lập lịch mở rộng sang cụm GPU/TPU (NVLink, RDMA, *gang scheduling*), nơi lỗi phần cứng im lặng (*silent data corruption*) buộc hệ thống phải tự phát hiện nút lỗi và phục hồi *checkpoint* tự trị ở mức cao hơn Borg cổ điển.

**3. Trần 50% Engineering Cap trước làn sóng AI-Assisted Ops:**
Trợ lý AI rút ngắn đáng kể thời gian tổng hợp ngữ cảnh sự cố và sinh mã tự động hóa, nhưng không thể thay thế kỷ luật kiến trúc. Nếu hệ thống thiếu ranh giới lỗi rõ ràng, thiếu SLO định lượng và tự trị tất định, việc đắp thêm công cụ AI chỉ làm tăng độ phức tạp ngẫu nhiên (*accidental complexity*) thay vì độ tin cậy thực sự.
:::
