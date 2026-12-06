# Chương 4: Mạng Tích chập (CNN), Chuẩn hóa & Tiến hóa Thị giác Hiện đại

Khi xử lý ảnh RGB $224 \times 224 \times 3$ ($>150{,}000$ đầu vào), một tầng MLP $1{,}000$ nơ-ron đã tiêu tốn hơn 150 triệu tham số ngay tầng đầu và phá hủy cấu trúc không gian 2D. **Mạng Nơ-ron Tích chập (CNN)** khắc phục bằng hai thiên kiến quy nạp vật lý: **đồng biến dịch chuyển (translation equivariance)** nhờ chia sẻ trọng số nhân lọc trên toàn ảnh, và **tính cục bộ (locality)** chỉ gom tương tác trong cửa sổ lân cận nhỏ.

---

## 1. Tích chập 2D: Hình học Không gian, Receptive Field và Thuật toán Thực thi GPU

Trong học sâu, phép toán gọi là "tích chập" thực chất là **tương quan chéo (cross-correlation)** đa kênh (vì nhân lọc được học trực tiếp nên phép lật ma trận không làm thay đổi tập hàm). Với đầu vào $\mathbf{X} \in \mathbb{R}^{C_{\text{in}} \times H \times W}$ và bộ lọc $\mathbf{K} \in \mathbb{R}^{C_{\text{out}} \times C_{\text{in}} \times k_h \times k_w}$:

$$Y_{o, i, j} = b_o + \sum_{c=0}^{C_{\text{in}}-1} \sum_{u=0}^{k_h-1} \sum_{v=0}^{k_w-1} K_{o, c, u, v} \, X_{c,\; i \cdot s_h + u \cdot d_h - p_h,\; j \cdot s_w + v \cdot d_w - p_w}$$

### 1.1. Padding, Stride, Dilation và Trường Tiếp nhận (Receptive Field)

Với đệm biên $p$, bước trượt $s$ và độ giãn nở $d$ (mặc định $d=1$), kích thước không gian đầu ra là:

$$H_{\text{out}} = \left\lfloor \frac{H + 2p_h - d_h(k_h - 1) - 1}{s_h} \right\rfloor + 1, \qquad W_{\text{out}} = \left\lfloor \frac{W + 2p_w - d_w(k_w - 1) - 1}{s_w} \right\rfloor + 1$$

- **Tích chập $1 \times 1$ (Pointwise Convolution):** Tương đương một tầng MLP chia sẻ trọng số tác động độc lập tại từng tọa độ $(i, j)$ dọc theo trục kênh — công cụ tiêu chuẩn để tăng/giảm số chiều kênh (bottleneck) và trộn thông tin liên kênh.
- **Tích chập Nhóm & Tách biệt theo Chiều sâu (Grouped & Depthwise Separable Convolution):** Chia $C_{\text{in}}$ thành $g$ nhóm độc lập giúp giảm số tham số và FLOPs đi $g$ lần. Trường hợp cực hạn $g = C_{\text{in}}$ (*Depthwise Conv*) lọc không gian riêng từng kênh rồi nối tiếp $1 \times 1$ Conv (*Pointwise*) giúp cắt chi phí từ $k^2 C_{\text{in}} C_{\text{out}}$ xuống còn $k^2 C_{\text{in}} + C_{\text{in}} C_{\text{out}}$.
- **Trường Tiếp nhận (Receptive Field — $r_l$):** Là vùng không gian trên ảnh gốc ảnh hưởng tới một phần tử đầu ra ở tầng $l$. Với bước trượt hiệu dụng tích lũy $j_l = j_{l-1} \cdot s_l$ ($j_0 = 1, r_0 = 1$):

$$r_l = r_{l-1} + (k_l - 1) \cdot j_{l-1}$$

Xếp chồng hai tầng $3 \times 3$ (stride 1) cho cùng trường tiếp nhận $5 \times 5$ như một tầng $5 \times 5$ nhưng tốn ít tham số hơn ($2 \times 9 C^2 = 18 C^2$ so với $25 C^2$) và chèn thêm một tầng phi tuyến ở giữa.

:::concept Giải nghĩa Kỹ thuật: Thực thi Tích chập 2D trên GPU — `im2col` GEMM, Implicit GEMM và Winograd
Vòng lặp 6 lớp lồng nhau trực tiếp cực kỳ chậm trên GPU do truy cập bộ nhớ rải rác và không tận dụng được Tensor Core. Thư viện cuDNN / CUTLASS triển khai ba chiến lược tối ưu:
1. **`im2col` + GEMM:** Trải phẳng mỗi vùng ảnh con kích thước $C_{\text{in}} k_h k_w$ trượt qua từng tọa độ đầu ra $(H_{\text{out}} W_{\text{out}})$ thành một cột của ma trận $\tilde{\mathbf{X}} \in \mathbb{R}^{(C_{\text{in}} k_h k_w) \times (H_{\text{out}} W_{\text{out}})}$, rồi tính một phép nhân ma trận duy nhất $\mathbf{Y} = \mathbf{W}_{\text{flat}} \tilde{\mathbf{X}}$ bằng cuBLAS. Nhược điểm: ma trận $\tilde{\mathbf{X}}$ nhân bản dữ liệu gấp $k_h k_w$ lần (ví dụ $9\times$ cho nhân $3\times 3$), tốn rất nhiều VRAM.
2. **Implicit GEMM (chuẩn CUTLASS/cuDNN trên Tensor Core):** Không bao giờ vật chất hóa ma trận $\tilde{\mathbf{X}}$ trong HBM; thay vào đó, kernel tự tính chỉ số $(c, h, w)$ động ngay khi nạp từng tile từ HBM vào Shared Memory để chạy lệnh `mma` của Tensor Core, vừa đạt hiệu năng GEMM vừa tốn **0 byte** bộ nhớ phụ.
3. **Thuật toán Winograd $F(2\times 2, 3\times 3)$:** Với nhân $3\times 3$ và stride 1 (phổ biến nhất trong VGG/ResNet), biến đổi cả ảnh con $4\times 4$ và nhân $3\times 3$ sang miền Winograd bằng các ma trận hằng số nhỏ giúp tính đồng thời $2 \times 2 = 4$ điểm đầu ra chỉ bằng **$16$ phép nhân** thay vì $4 \times 9 = 36$ phép nhân — giảm số phép nhân tới **$2{,}25\times$** (đánh đổi bằng sai số số học lớn hơn ở `FP16` nếu tile lớn).
:::

### 1.2. Pooling và Strided Convolution

**Pooling** (Max/Average Pooling) tóm gọn cửa sổ $k \times k$ không có tham số học để hạ độ phân giải và giảm nhạy cảm với dịch chuyển vi mô. Đặc biệt, **Global Average Pooling (GAP)** lấy trung bình toàn bộ $H \times W$ về $1 \times 1$ trên từng kênh ở cuối mạng — loại bỏ hoàn toàn khối FC nặng hàng chục triệu tham số và hỗ trợ độ phân giải đầu vào linh hoạt. Trong kiến trúc hiện đại (ResNet, ConvNeXt), Pooling trung gian phần lớn được thay bằng **tích chập `stride=2`** để mạng tự học bộ lọc hạ mẫu.

---

## 2. Các Tầng Chuẩn hóa: BatchNorm vs LayerNorm vs RMSNorm

Khi huấn luyện mạng sâu hàng chục tới hàng trăm tầng, phân phối kích hoạt giữa các tầng liên tục trôi dạt và phân kỳ về biên độ, làm mặt phẳng tối ưu bị kéo dãn bất đẳng hướng (ill-conditioned). Chuẩn hóa nội tầng đưa kích hoạt về miền số học ổn định, làm trơn bề mặt hàm mất mát (giảm hằng số Lipschitz của gradient — Santurkar et al., 2018) và cho phép dùng tốc độ học lớn hơn nhiều lần.

### 2.1. Công thức Toán học và Trục Chuẩn hóa

Xét tensor kích hoạt 4D của CNN $\mathbf{X} \in \mathbb{R}^{N \times C \times H \times W}$ (hoặc 3D của chuỗi $\mathbb{R}^{N \times S \times D}$):

1. **Batch Normalization (BN — Ioffe & Szegedy, 2015):** Tính trung bình $\mu_c$ và phương sai $\sigma_c^2$ **dọc theo lô $N$ và toàn bộ tọa độ không gian $(H, W)$**, độc lập cho từng kênh $c$:

$$\hat{x}_{n,c,h,w} = \frac{x_{n,c,h,w} - \mu_c}{\sqrt{\sigma_c^2 + \epsilon}}, \qquad y_{n,c,h,w} = \gamma_c \hat{x}_{n,c,h,w} + \beta_c$$

Trong pha huấn luyện, BN dùng thống kê của lô hiện tại đồng thời cập nhật trung bình trượt hàm mũ (EMA) vào buffer `running_mean` và `running_var`. Ở pha suy luận (`model.eval()`), BN **cố định** dùng hai buffer chạy này để đầu ra của từng mẫu không phụ thuộc vào các mẫu khác trong lô.

2. **Layer Normalization (LN — Ba et al., 2016):** Chuẩn hóa độc lập cho **từng mẫu (hoặc từng token)** dọc theo trục đặc trưng $D$ (với CNN/ConvNeXt là dọc theo trục kênh $C$ tại từng vị trí $(h, w)$):

$$\text{LN}(\mathbf{x}) = \boldsymbol{\gamma} \odot \frac{\mathbf{x} - \mu}{\sqrt{\sigma^2 + \epsilon}} + \boldsymbol{\beta}, \qquad \mu = \frac{1}{D}\sum_{i=1}^D x_i, \quad \sigma^2 = \frac{1}{D}\sum_{i=1}^D (x_i - \mu)^2$$

3. **RMS Normalization (RMSNorm — Zhang & Sennrich, 2019):** Loại bỏ hoàn toàn bước trừ trung bình $\mu$ và tham số bias $\boldsymbol{\beta}$, chỉ chia tỷ lệ theo căn bậc hai trung bình bình phương (Root Mean Square):

$$\text{RMSNorm}(\mathbf{x}) = \boldsymbol{\gamma} \odot \frac{\mathbf{x}}{\sqrt{\frac{1}{D}\sum_{i=1}^D x_i^2 + \epsilon}}$$

| Đặc tính | BatchNorm (BN) | LayerNorm (LN) | RMSNorm |
| :--- | :--- | :--- | :--- |
| **Trục chuẩn hóa** | $(N, H, W)$ cho từng kênh $C$ | Trục đặc trưng $C$ (hoặc $D$) từng mẫu | Trục đặc trưng $D$ từng mẫu |
| **Phụ thuộc kích thước lô $N$** | Có (sụp đổ nếu $N \le 2$; cần `SyncBatchNorm` khi huấn luyện đa GPU) | Không (tuyệt đối độc lập giữa các mẫu) | Không (độc lập tuyệt đối) |
| **Khác biệt train / eval** | Có (dùng `running_mean/var` lúc eval) | Không (hành vi đồng nhất) | Không (hành vi đồng nhất) |
| **Khả năng gộp khi suy luận** | Gộp tuyến tính thẳng vào `Conv2d` (0 ms overhead) | Không gộp được (phụ thuộc động từng mẫu) | Không gộp được, nhưng giảm ~15–30% chi phí bộ nhớ so với LN |
| **Ứng dụng tiêu biểu** | ResNet, EfficientNet, YOLO, CNN tốc độ cao | ViT, BERT, ConvNeXt | Llama, Qwen, Gemma, DeepSeek |

:::concept Giải nghĩa Kỹ thuật: Gộp `Conv2d + BatchNorm2d` (BN Folding) tại Pha Suy luận
Một lợi thế phần cứng độc nhất của BatchNorm khi triển khai CNN trên thiết bị biên (TensorRT, ONNX Runtime) là ở pha `eval()`, phép biến đổi BN trở thành một ánh xạ affine cố định trên từng kênh $c$: $y_c = \gamma_c \frac{z_c - \mu_c}{\sqrt{\sigma_c^2 + \epsilon}} + \beta_c$. Khi đứng ngay sau tầng `Conv2d` có trọng số $\mathbf{W}_c$ và bias $b_c$ (lưu ý khi dùng BN ta thường đặt `Conv2d(..., bias=False)` vì $b_c$ bị triệt tiêu hoàn toàn bởi phép trừ $\mu_c$), ta có thể **hấp thụ trực tiếp BN vào trọng số tích chập**:

$$\mathbf{W}'_c = \frac{\gamma_c}{\sqrt{\sigma_c^2 + \epsilon}} \mathbf{W}_c, \qquad b'_c = \beta_c + \frac{\gamma_c (b_c - \mu_c)}{\sqrt{\sigma_c^2 + \epsilon}}$$

Sau phép gộp này, tầng `BatchNorm2d` biến mất hoàn toàn khỏi đồ thị suy luận — xóa bỏ toàn bộ giao dịch đọc–ghi HBM của một phép toán *memory-bound* mà kết quả toán học khớp chính xác tuyệt đối.
:::

---

## 3. Chuỗi Tiến hóa Kiến trúc Thị giác: Từ LeNet đến ConvNeXt

Lịch sử 30 năm của mạng tích chập không phải tập hợp các mẹo rời rạc mà là một lộ trình tiến hóa mạch lạc về **khả năng mở rộng chiều sâu, mật độ tính toán và cấu trúc khối mô-đun**:

1. **LeNet-5 (1998):** Khai sinh khuôn mẫu cốt lõi `Conv -> Activation (Sigmoid/Tanh) -> AvgPool` lặp lại, theo sau bởi các tầng FC cho nhận dạng chữ số viết tay (ảnh xám $28 \times 28$). Giới hạn bởi phần cứng CPU và hàm kích hoạt bão hòa.
2. **AlexNet (2012):** Bước ngoặt ImageNet nhờ huấn luyện trên GPU CUDA, thay Sigmoid bằng **ReLU** (tăng tốc hội tụ nhiều lần), áp dụng **Dropout** chống quá khớp cho lớp FC khổng lồ (~60M tham số) và tăng cường dữ liệu ảnh. Nhược điểm: nhân lớn ($11 \times 11$, $5 \times 5$) và thiết kế thủ công thiếu tính mô-đun.
3. **VGG (2014):** Thiết lập nguyên lý **thiết kế theo khối đồng nhất**: thay toàn bộ nhân lớn bằng chuỗi xếp chồng nhân $3 \times 3$ (stride 1, padding 1) kèm MaxPool $2 \times 2$ giúp giảm một nửa độ phân giải đồng thời nhân đôi số kênh (64 $\to$ 128 $\to$ 256 $\to$ 512). Nhược điểm: ba tầng FC cuối chiếm hơn 100 triệu trong tổng số 138 triệu tham số của VGG-16.
4. **NiN (2013) & GoogLeNet / Inception (2014):** **Network in Network (NiN)** đưa ra hai ý tưởng mang tính cách mạng: (a) dùng tích chập $1 \times 1$ làm "MLP vi mô" trộn phi tuyến liên kênh và (b) **Global Average Pooling** xóa sổ khối FC nặng nề. **GoogLeNet** hợp nhất thành **khối Inception đa nhánh** chạy song song nhân $1 \times 1$, $3 \times 3$, $5 \times 5$ và MaxPool rồi ghép nối theo kênh, sử dụng nút cổ chai $1 \times 1$ trước các nhân lớn để hạ mạnh FLOPs (~5 triệu tham số nhưng vượt trội VGG).
5. **ResNet (2015) — Đột phá Kết nối Thặng dư (Residual Connection):** Khi xếp chồng quá ~20 tầng CNN thường (plain network), ngay cả **lỗi huấn luyện** cũng tăng vọt (hiện tượng *degradation*, không phải overfitting) do khó tối ưu ánh xạ đồng nhất qua chuỗi tầng phi tuyến. D2L lý giải điều này bằng **lớp hàm lồng nhau (nested function classes)** $\mathcal{F}_1 \subseteq \mathcal{F}_2 \subseteq \dots \subseteq \mathcal{F}_k$: chỉ khi mô hình sâu hơn chứa hẳn mô hình nông hơn (bằng cách cho phép tầng mới dễ dàng học hàm đồng nhất $f(\mathbf{x}) = \mathbf{x}$) thì tăng chiều sâu mới đảm bảo không làm xấu đi nghiệm tối ưu. ResNet tái tham số hóa từng khối thành học phần dư $g(\mathbf{x}) = f(\mathbf{x}) - \mathbf{x}$:

$$\mathbf{x}_{l+1} = \mathbf{x}_l + \mathcal{F}(\mathbf{x}_l; \mathbf{W}_l)$$

Nếu tầng mới thừa, tối ưu hóa chỉ cần kéo trọng số về $0$ để thu được $g(\mathbf{x}) = 0 \implies f(\mathbf{x}) = \mathbf{x}$. Quan trọng hơn, ở pha ngược, đạo hàm truyền trực tiếp xuyên qua đường tắt đồng nhất từ tầng $L$ về tầng $l$ mà không bị suy giảm:

$$\frac{\partial \mathcal{L}}{\partial \mathbf{x}_l} = \frac{\partial \mathcal{L}}{\partial \mathbf{x}_L} \left(\mathbf{I} + \frac{\partial}{\partial \mathbf{x}_l}\sum_{i=l}^{L-1}\mathcal{F}(\mathbf{x}_i; \mathbf{W}_i)\right)$$

Nhờ số hạng $\mathbf{I}$, gradient chạy thẳng như trên "đại lộ siêu tốc" qua mạng sâu 50, 101, 152 hay hơn 1.000 tầng — và trở thành xương sống của cả **Transformer** sau này. (Biến thể **ResNeXt** mở rộng bằng tích chập nhóm nhiều nhánh song song — *cardinality* — giúp cân bằng tham số và FLOPs tốt hơn).
6. **DenseNet (2017):** Thay phép **cộng** $\mathbf{x} + g(\mathbf{x})$ của ResNet bằng phép **ghép nối theo kênh (channel concatenation)** $[\mathbf{x}, g_1(\mathbf{x}), g_2([\mathbf{x}, g_1(\mathbf{x})]), \dots]$. Mọi tầng đều truy cập trực tiếp bản đồ đặc trưng của toàn bộ tầng trước đó (tái sử dụng đặc trưng tối đa, số tham số rất nhỏ), nhưng đánh đổi bằng dung lượng VRAM kích hoạt cao khi lưu trữ các tensor ghép nối.
7. **ConvNeXt (2022) — Hiện đại hóa CNN theo Thiết kế ViT:** Chứng minh sức mạnh của Swin Transformer đến từ **thiết kế vĩ mô và công thức huấn luyện hiện đại** chứ không chỉ từ Self-Attention. Xuất phát từ ResNet-50, Liu et al. cải tiến tuần tự: (1) đổi *stem* sang tích chập $4 \times 4$ stride 4 không chồng lấn ("patchify"); (2) dùng **Depthwise Conv $7 \times 7$** mô phỏng cửa sổ chú ý lớn; (3) đảo cấu trúc cổ chai thành **Inverted Bottleneck $4\times$** bằng $1 \times 1$ Conv; (4) thay ReLU/BatchNorm bằng **ít tầng GELU và LayerNorm hơn** (1 LN + 1 GELU mỗi khối); (5) thêm **LayerScale** ($\boldsymbol{\gamma} \approx 10^{-6}$ lúc khởi tạo) ổn định mạng sâu. Kết quả là CNN thuần túy vượt Swin Transformer cả về độ chính xác ImageNet lẫn thông lượng suy luận.

| Kiến trúc | Năm | Đột phá Kỹ thuật Cốt lõi | Chiến lược Đầu ra / Chuẩn hóa |
| :--- | :---: | :--- | :--- |
| **LeNet-5** | 1998 | `Conv -> Pool -> FC`, chia sẻ trọng số 2D | FC lớn, không chuẩn hóa |
| **AlexNet** | 2012 | GPU CUDA, ReLU, Dropout, Data Augmentation | FC lớn, Local Response Norm |
| **VGG** | 2014 | Khối đồng nhất $3 \times 3$ sâu, giảm độ phân giải / tăng kênh | 3 tầng FC rất nặng |
| **NiN / GoogLeNet** | 2014 | $1 \times 1$ Conv bottleneck, khối Inception đa nhánh | Global Average Pooling (GAP) |
| **ResNet / ResNeXt** | 2015 | Kết nối thặng dư $\mathbf{x} + \mathcal{F}(\mathbf{x})$, Grouped Conv | GAP + BatchNorm |
| **DenseNet** | 2017 | Ghép nối kênh dày đặc giữa mọi tầng trong khối | GAP + BatchNorm + Transition |
| **ConvNeXt** | 2022 | Patchify stem, $7\times 7$ Depthwise, Inverted Bottleneck $4\times$ | GAP + LayerNorm + GELU + LayerScale |

Đoạn mã PyTorch thực chiến dưới đây cài đặt song song khối **ResNet**, khối **ConvNeXt** chuẩn công nghiệp và hàm **gộp `Conv2d + BatchNorm2d`** lúc suy luận:

```python
import torch
import torch.nn as nn
import torch.nn.functional as F

class ResNetBlock(nn.Module):
    """Khối thặng dư ResNet chuẩn (bias=False trước BatchNorm)."""
    def __init__(self, in_ch: int, out_ch: int, stride: int = 1):
        super().__init__()
        self.conv1 = nn.Conv2d(in_ch, out_ch, 3, stride=stride, padding=1, bias=False)
        self.bn1 = nn.BatchNorm2d(out_ch)
        self.conv2 = nn.Conv2d(out_ch, out_ch, 3, stride=1, padding=1, bias=False)
        self.bn2 = nn.BatchNorm2d(out_ch)
        self.shortcut = (
            nn.Sequential(
                nn.Conv2d(in_ch, out_ch, 1, stride=stride, bias=False),
                nn.BatchNorm2d(out_ch),
            )
            if stride != 1 or in_ch != out_ch else nn.Identity()
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        out = F.relu(self.bn1(self.conv1(x)), inplace=True)
        out = self.bn2(self.conv2(out))
        return F.relu(out + self.shortcut(x), inplace=True)

class ConvNeXtBlock(nn.Module):
    """Khối ConvNeXt: 7x7 Depthwise -> LayerNorm -> Inverted Bottleneck 4x -> GELU -> LayerScale."""
    def __init__(self, dim: int, layer_scale_init: float = 1e-6):
        super().__init__()
        self.dwconv = nn.Conv2d(dim, dim, kernel_size=7, padding=3, groups=dim)
        self.norm = nn.LayerNorm(dim, eps=1e-6)
        self.pwconv1 = nn.Linear(dim, 4 * dim)  # Tương đương 1x1 Conv trên layout NHWC
        self.pwconv2 = nn.Linear(4 * dim, dim)
        self.gamma = nn.Parameter(layer_scale_init * torch.ones(dim))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        residual = x
        x = self.dwconv(x).permute(0, 2, 3, 1)  # NCHW -> NHWC để dùng LayerNorm & GEMM Linear
        x = self.pwconv2(F.gelu(self.pwconv1(self.norm(x))))
        x = (self.gamma * x).permute(0, 3, 1, 2)  # NHWC -> NCHW
        return residual + x

@torch.no_grad()
def fuse_conv_bn(conv: nn.Conv2d, bn: nn.BatchNorm2d) -> nn.Conv2d:
    """Hấp thụ BatchNorm2d (eval mode) vào Conv2d để loại bỏ overhead khi suy luận."""
    fused = nn.Conv2d(
        conv.in_channels, conv.out_channels, conv.kernel_size,
        stride=conv.stride, padding=conv.padding, dilation=conv.dilation,
        groups=conv.groups, bias=True,
    ).to(conv.weight.device, conv.weight.dtype)
    scale = bn.weight / torch.sqrt(bn.running_var + bn.eps)
    fused.weight.copy_(conv.weight * scale.view(-1, 1, 1, 1))
    conv_b = conv.bias if conv.bias is not None else torch.zeros_like(bn.running_mean)
    fused.bias.copy_(bn.bias + (conv_b - bn.running_mean) * scale)
    return fused
```

---

:::modern2026 Thị giác Máy tính năm 2026: Hybrid CNN–ViT, Bố cục NHWC và Chuẩn hóa Thế hệ mới | status=evolved
Cuộc tranh luận "CNN hay Vision Transformer sẽ thắng tuyệt đối?" vào năm 2026 đã khép lại với một thực tế kỹ thuật rõ ràng: **hai họ kiến trúc hội tụ thành các hệ thống lai (Hybrid) và bổ trợ theo ràng buộc triển khai**:

- **ViT thống trị mô hình nền tảng đa phương thức (VLM / Foundation Models):** Các bộ mã hóa thị giác trong VLM quy mô lớn (SigLIP-2, DINOv2, EVA-CLIP, bộ mã hóa Native-Resolution ViT tích hợp trong Gemini/Qwen-VL) sử dụng **ViT kết hợp 2D RoPE và RMSNorm/LayerNorm** để nhận ảnh ở độ phân giải và tỷ lệ khung hình động mà không cần cắt méo. Tuy nhiên, chính **kết nối thặng dư (ResNet)** và **tầng stem tích chập** vẫn hiện diện ở phần đầu của hầu hết các bộ mã hóa này.
- **CNN hiện đại (ConvNeXt-V2, FastViT, RepViT, YOLO thế hệ mới) giữ vững ngôi vương trên thiết bị biên & thời gian thực:** Nhờ độ phức tạp tuyến tính $O(HW)$ theo độ phân giải ảnh (thay vì $O((HW)^2)$ của global self-attention) và khả năng **tái tham số hóa cấu trúc (Structural Re-parameterization — gộp nhiều nhánh `Conv+BN` thành một `Conv 3x3` duy nhất lúc suy luận)**, các backbone tích chập và lai CNN–Attention đạt độ trễ mili giây trên GPU nhúng, NPU điện thoại và xe tự hành.
- **Tối ưu phần cứng `channels_last` (NHWC) trên Tensor Core:** Thay vì bố cục NCHW cổ điển của D2L, cuDNN trên GPU Ampere/Hopper/Blackwell tối ưu cực mạnh cho bộ nhớ **NHWC** (`x.to(memory_format=torch.channels_last)`), đảm bảo truy cập liên tục dọc theo trục kênh để Tensor Core chạy Implicit GEMM và ConvNeXt `LayerNorm` ở tốc độ tối đa (thường tăng tốc 15–35% miễn phí trên `BF16`/`FP16`).
:::
