# Chương 8: Hiệu năng Tính toán, Trình biên dịch Đồ thị & Huấn luyện Phân tán (2026)

Chương cuối này kết nối Chương 13 (*Computational Performance*) của *Dive into Deep Learning* với thực chiến Deep Learning Systems năm 2026. Một định luật khắc nghiệt của phần cứng AI hiện đại là **tốc độ tính toán (FLOPs) tăng nhanh hơn nhiều lần tốc độ băng thông HBM và liên kết mạng**. Viết mã PyTorch Eager không tối ưu có thể khiến GPU B200/H200 dành tới 80% thời gian chỉ để chờ đọc/ghi bộ nhớ HBM và chờ CPU phát lệnh CUDA.

Ta sẽ giải phẫu **mô hình Roofline**, bước nhảy từ `TorchScript` cũ sang **`torch.compile` (TorchDynamo + AOTAutograd + TorchInductor/Triton)**, **Mixed Precision (BF16/FP8/FP4)**, thuật toán **FlashAttention IO-aware**, và bản đồ **huấn luyện phân tán 3D/4D/5D (DDP, ZeRO/FSDP2, TP, PP, CP, EP)**.

---

## 8.1. Phân cấp Bộ nhớ GPU, Mô hình Roofline & Thực thi Bất đồng bộ

Mọi lời gọi phép tính PyTorch trên GPU đều chạy **bất đồng bộ** qua hàng đợi **CUDA Stream**: CPU đẩy yêu cầu vào hàng đợi rồi lập tức chạy tiếp mà không chờ GPU xong, trừ khi mã gặp rào cản đồng bộ như `.item()`, `.cpu()` hay `torch.cuda.synchronize()`. Để tối ưu hiệu năng ở mức phần cứng, kỹ sư phải nắm rõ bốn tầng phân cấp bộ nhớ trên GPU hiện đại (minh họa NVIDIA H100/B200):

| Tầng Bộ nhớ GPU | Dung lượng điển hình | Băng thông ước tính | Vai trò trong Kernel Học sâu |
| :--- | :--- | :--- | :--- |
| **Thanh ghi (Registers)** | ~256 KB / SM | $> 100$ TB/s (toàn chip) | Lưu biến tích lũy MMA của từng luồng CUDA |
| **Shared Memory / SRAM** | 228–256 KB / SM (~30–50 MB) | $\sim 20 - 33$ TB/s | Lưu khối (*tiles*) $\mathbf{Q}_i, \mathbf{K}_j, \mathbf{V}_j$ của FlashAttention & GEMM |
| **L2 Cache** | 50–128 MB (dùng chung) | $\sim 12$ TB/s | Giảm lặp đọc HBM giữa các SM trong phép nhân ma trận lớn |
| **HBM3 / HBM3e (VRAM)** | 80–192 GB / GPU | $3.35 - 8.0$ TB/s | Lưu trọng số, gradient, trạng thái optimizer, KV Cache & activation |

Hiệu năng tối đa của một kernel bị ràng buộc bởi **Cường độ Số học (Arithmetic Intensity — AI)**:

$$\text{AI} = \frac{\text{FLOPs}}{\text{Bytes}_{\text{HBM}}}, \qquad \text{Perf} \le \min\!\left(\text{Peak FLOPs},\;\; \text{AI} \times \text{Bandwidth}_{\text{HBM}}\right)$$

Trên NVIDIA H100 SXM5 ($\sim 989$ TFLOPs BF16, băng thông $3.35$ TB/s), điểm gãy phần cứng $\text{AI}^* \approx 295\text{ FLOPs/Byte}$:
- **GEMM lớn** có $\text{AI} \gg \text{AI}^*$ (**Compute-Bound**): khai thác tối đa Tensor Cores.
- **Elementwise & chuẩn hóa** (`SiLU`, `Dropout`, `RMSNorm`, `Softmax`, phép cộng `+`) có $\text{AI} \approx 1 - 5 \ll \text{AI}^*$ (**Memory-Bandwidth-Bound**): chạy rời rạc khiến dữ liệu đi ra–vào HBM hàng chục lần vô ích. Giải pháp cốt lõi là **Kernel Fusion** — nạp dữ liệu vào SRAM/thanh ghi đúng 1 lần, tính liền mạch trên chip rồi mới ghi ra HBM.

Để đo lường hiệu quả thực sự của toàn bộ hệ thống huấn luyện, ngành sử dụng thước đo chuẩn **MFU (Model FLOPs Utilization)** — tỷ lệ giữa thông lượng tính toán hữu ích (xấp xỉ $6\Psi$ FLOPs cho mỗi token gồm $2\Psi$ lượt xuôi và $4\Psi$ lượt ngược, chưa tính phần attention $12 L H T d_h$) so với đỉnh lý thuyết của GPU:

$$\text{MFU} = \frac{6\Psi \cdot \text{Tokens/giây}}{N_{\text{GPU}} \cdot \text{Peak FLOPs}_{\text{GPU}}}$$

Một cụm huấn luyện LLM đạt MFU từ **45% đến 60%** trên H100/B200 được xem là đẳng cấp sản xuất; nếu MFU dưới 25%, nút cổ chai chắc chắn nằm ở nạp dữ liệu CPU, Graph Breaks, thiếu Kernel Fusion hoặc đồng bộ mạng kém gối đầu.

---

## 8.2. Từ Hybridization (`TorchScript`) sang `torch.compile` & Triton

D2L (2023) giới thiệu **Hybridization** (`TorchScript` / `HybridBlock`) để biên dịch mã mệnh lệnh sang đồ thị tĩnh. Tuy nhiên `TorchScript` đã **chính thức lỗi thời** vì ép viết tập con Python gò bó, dễ lỗi với luồng điều khiển động và thư viện ngoài. **PyTorch 2.x `torch.compile`** thay thế hoàn toàn bằng kiến trúc 3 tầng trong suốt:

1. **TorchDynamo (Bắt đồ thị mức Bytecode — PEP 523)**: Móc trực tiếp vào bộ thực thi CPython để trích xuất đồ thị **FX Graph** sạch. Khi gặp mã Python ngoại lai không biên dịch được, Dynamo tạo **Graph Break** trả về Python chạy bình thường rồi tiếp tục biên dịch phần Tensor ngay sau đó, bảo vệ bởi các điều kiện kiểm tra nhanh (**Guards**).
2. **AOTAutograd**: Truy vết trước cả đồ thị lượt xuôi lẫn đạo hàm ngược thành đồ thị liên hợp, dùng thuật toán phân hoạch **Min-Cut** tối ưu chọn lọc tensor nào nên lưu và tensor nào nên tính lại để tiết kiệm VRAM.
3. **TorchInductor & OpenAI Triton**: Tự động dịch đồ thị sang các **kernel OpenAI Triton** gộp toán tử (*fusion*), tinh chỉnh kích thước khối (*autotuning*) và có thể bọc toàn bộ chuỗi kernel thành **CUDA Graphs** (`mode="reduce-overhead"`) để giảm chi phí phát lệnh CPU về gần $0\,\mu\text{s}$.

### Hiện thực Triton Thực chiến: Fused RMSNorm Kernel (1 Lần Đọc, 1 Lần Ghi HBM)

```python
import torch
import triton
import triton.language as tl


@triton.jit
def fused_rmsnorm_kernel(X_ptr, W_ptr, Y_ptr, stride_x, stride_y, N_COLS: tl.constexpr, EPS: tl.constexpr, BLOCK: tl.constexpr):
    row = tl.program_id(0)
    cols = tl.arange(0, BLOCK)
    mask = cols < N_COLS
    # Đọc toàn bộ 1 hàng vào thanh ghi/SRAM đúng 1 lần duy nhất
    x = tl.load(X_ptr + row * stride_x + cols, mask=mask, other=0.0).to(tl.float32)
    w = tl.load(W_ptr + cols, mask=mask, other=0.0).to(tl.float32)
    rstd = tl.rsqrt(tl.sum(x * x, axis=0) / N_COLS + EPS)
    y = (x * rstd) * w
    tl.store(Y_ptr + row * stride_y + cols, y.to(X_ptr.dtype.element_ty), mask=mask)


def fused_rmsnorm(x: torch.Tensor, weight: torch.Tensor, eps: float = 1e-6) -> torch.Tensor:
    y = torch.empty_like(x)
    x2, y2 = x.reshape(-1, x.shape[-1]), y.reshape(-1, x.shape[-1])
    fused_rmsnorm_kernel[(x2.shape[0],)](
        x2, weight, y2, x2.stride(0), y2.stride(0),
        N_COLS=x2.shape[1], EPS=eps, BLOCK=triton.next_power_of_2(x2.shape[1]),
    )
    return y
```

---

## 8.3. Độ chính xác Hỗn hợp: BF16, FP8 & NVFP4 / MXFP4

| Định dạng | Bit (S/E/M) | Dải động | Thực chiến Hệ thống 2026 |
| :--- | :--- | :--- | :--- |
| **`FP32`** | 1 / 8 / 23 | $3.4\times 10^{38}$ | Tích lũy (accumulator), master weights, bộ đệm optimizer |
| **`FP16`** | 1 / 5 / 10 | $65\,504$ | Dải hẹp dễ tràn/triệt tiêu; bắt buộc dùng **Loss Scaling (`GradScaler`)** |
| **`BF16`** | 1 / 8 / 7 | $3.4\times 10^{38}$ | Chung 8 bit mũ với `FP32` → **không cần `GradScaler`**; mặc định cho LLM/ViT |
| **`FP8`** (`E4M3`/`E5M2`) | 1/4/3 & 1/5/2 | $448$ / $57\,344$ | `E4M3` cho Forward, `E5M2` cho Backward; nhanh $2\times$ `BF16` nhờ **co giãn khối mịn ($1\times 128$ / $128\times 128$)** chặn outlier |
| **`FP4`** (`NVFP4`/`MXFP4`) | 1 / 2 / 1 + scale | Khối 16–32 số | Tăng tốc $2\times$ tiếp theo trên **Blackwell (B200/GB200)** với microscaling từng khối nhỏ |

Trong thực chiến PyTorch, chuyển từ `FP32` sang `BF16` chỉ cần bọc lượt xuôi bằng `torch.amp.autocast("cuda", dtype=torch.bfloat16)` — các phép GEMM/Conv tự động chạy `BF16` trên Tensor Cores, còn các toán tử nhạy số học (`softmax`, `cross_entropy`, `RMSNorm`) tự động giữ `FP32`. Với `FP8` (thông qua `torchao.float8` hoặc `TransformerEngine`), hệ thống thay `nn.Linear` bằng lớp `Float8Linear` tự động tính hệ số co giãn động (*amax scaling*) theo khối mịn cho activation, trọng số và gradient `dY` mà vẫn duy trì sai số hội tụ tương đương `BF16` dưới 0.1% Perplexity.

---

## 8.4. FlashAttention: Attention Nhận thức Phân cấp Bộ nhớ (IO-Awareness)

Attention chuẩn hiện thực hóa ma trận điểm $\mathbf{S} = \mathbf{Q}\mathbf{K}^\top \in \mathbb{R}^{N\times N}$ và xác suất $\mathbf{P} = \operatorname{softmax}(\mathbf{S})$ trên HBM, tiêu tốn $\Theta(N^2)$ dung lượng và băng thông HBM. **FlashAttention** (Dao et al.) giữ **kết quả chính xác tuyệt đối** bằng hai kỹ thuật:

1. **Chia khối vào SRAM (Tiling)**: Tải từng khối nhỏ $\mathbf{Q}_i, \mathbf{K}_j, \mathbf{V}_j$ vào on-chip SRAM (băng thông $\sim 20$ TB/s, nhanh gấp $6\times$–$10\times$ HBM) và không bao giờ ghi ma trận $N\times N$ ra HBM.
2. **Online Softmax**: Duy trì cực đại trượt $m$ và tổng mẫu số $l$ khi quét qua từng khối $j$, tự động co giãn lại đầu ra tích lũy $\mathbf{O}_i$:

$$m^{\text{new}} = \max(m^{\text{old}}, \tilde{m}_{ij}), \quad l^{\text{new}} = e^{m^{\text{old}}-m^{\text{new}}}l^{\text{old}} + e^{\tilde{m}_{ij}-m^{\text{new}}}\tilde{l}_{ij}, \quad \mathbf{O}_i^{\text{new}} = \frac{l^{\text{old}}e^{m^{\text{old}}-m^{\text{new}}}\mathbf{O}_i^{\text{old}} + e^{\tilde{m}_{ij}-m^{\text{new}}}\tilde{\mathbf{P}}_{ij}\mathbf{V}_j}{l^{\text{new}}}$$

:::concept Độ phức tạp I/O của FlashAttention & Nghịch lý "Tính thêm FLOPs để Chạy nhanh hơn"
Ở lượt ngược, thay vì lưu ma trận $\mathbf{P} \in \mathbb{R}^{N\times N}$ từ lượt xuôi, FlashAttention chỉ lưu vector log-sum-exp $O(N)$ rồi **tính lại (recompute)** $\mathbf{S}_{ij}, \mathbf{P}_{ij}$ ngay trong SRAM. Tuy số FLOPs tăng nhẹ, nhưng lượng đọc/ghi HBM giảm từ $\Theta(N^2)$ xuống $\Theta(N^2 d^2 / M)$ ($M$ là dung lượng SRAM) và VRAM giảm xuống **$O(N)$** — giúp chạy nhanh hơn $3\times$–$6\times$! Trên Hopper, **FlashAttention-3** tách nhóm Warp nạp TMA bất đồng bộ với nhóm Warp chạy WGMMA (Warp Specialization) + `FP8`, chạm ~75% đỉnh phần cứng (>1.2 PFLOPs FP8/H100).
:::

---

## 8.5. Huấn luyện Phân tán 3D/4D/5D: DDP, FSDP2, TP, PP, CP & EP

Một mô hình $\Psi = 70\text{B}$ tham số huấn luyện hỗn hợp AdamW cần tối thiểu **$16\Psi \approx 1.120$ GB VRAM** tĩnh ($2\Psi$ trọng số `BF16` + $2\Psi$ gradient + $4\Psi$ master weights `FP32` + $8\Psi$ trạng thái optimizer `FP32`), vượt xa dung lượng 1 GPU. Huấn luyện hiện đại thay thế Parameter Server của D2L bằng **Song song Đa chiều**:

1. **DDP → ZeRO (1/2/3) & PyTorch FSDP2 (`fully_shard`)**: DDP nhân bản toàn bộ $16\Psi$ trên mỗi GPU và đồng bộ gradient bằng `AllReduce`. **ZeRO-3 / FSDP2** phân mảnh đồng đều cả trọng số, gradient và optimizer xuống còn **$\frac{16\Psi}{N_d}$** mỗi GPU, gọi `AllGather` gom trọng số trước từng tầng rồi giải phóng ngay sau khi tính, và `ReduceScatter` gradient ở lượt ngược. **FSDP2** quản lý từng tham số bằng **`DTensor`** chuẩn hóa thay vì `FlatParameter`, tương thích trọn vẹn với `torch.compile` và `FP8`.
2. **Tensor Parallelism (TP) & Sequence Parallelism (SP)**: Xẻ dọc từng ma trận trọng số (Column-Parallel cho tầng đầu, Row-Parallel cho tầng sau kèm 1 lần `AllReduce`) trên $N_t$ GPU nối NVLink siêu nhanh; SP chia nốt activation của `RMSNorm`/`Dropout` dọc chiều chuỗi $T$.
3. **Pipeline Parallelism (PP)**: Chia các tầng mô hình qua nhiều máy chủ, dùng lịch trình **1F1B**, **Interleaved 1F1B** hoặc **DualPipe** (bơm micro-batch hai chiều gối đầu hoàn toàn giao tiếp với tính toán) để triệt tiêu bong bóng nhàn rỗi.
4. **Context Parallelism (CP) & Expert Parallelism (EP)**: CP chia chiều độ dài chuỗi $T$ cho ngữ cảnh $128\text{K} - 1\text{M}$ bằng **Ring Attention** (luân chuyển khối KV gối đầu tính toán) hoặc **DeepSpeed-Ulysses** (`All-to-All` đổi trục chuỗi sang trục đầu Attention). EP phân tán các chuyên gia Sparse MoE lên các GPU và định tuyến token bằng `All-to-All`.

### Giao tiếp Tập thể (NCCL Collectives) & Selective Activation Checkpointing

Mọi trục song song đều quy về 4 nguyên thủy giao tiếp tập thể trên $N$ GPU với kích thước dữ liệu $S$ byte:

| Nguyên thủy Collective | Hành vi Dữ liệu | Chi phí Băng thông Ring (mỗi GPU) | Trục Song song sử dụng |
| :--- | :--- | :--- | :--- |
| **`AllReduce`** | Tổng hợp & phát kết quả cho mọi GPU | $2\frac{N-1}{N} S$ | DDP, Tensor Parallelism (Row-Linear) |
| **`AllGather`** | Gom mảnh từ mọi GPU tạo bản đầy đủ | $\frac{N-1}{N} S$ | FSDP2 (trước mỗi tầng), Sequence Parallelism |
| **`ReduceScatter`** | Tổng hợp rồi chia mảnh trả từng GPU | $\frac{N-1}{N} S$ | FSDP2 (lượt ngược), Sequence Parallelism |
| **`All-to-All`** | Mọi GPU gửi mảnh riêng cho mọi GPU khác | $\frac{N-1}{N} S$ | Expert Parallelism (MoE), Ulysses CP |

(Lưu ý đẳng thức đẹp: một phép `AllReduce` chính xác bằng `ReduceScatter` nối tiếp `AllGather` — đó là lý do ZeRO-3/FSDP2 có tổng lượng truyền mạng chỉ gấp $1.5\times$ DDP nhưng giảm VRAM tĩnh xuống $N_d\times$!)

Cuối cùng, bên cạnh $16\Psi$ bộ nhớ tĩnh, bộ nhớ **Activation** của mạng $L$ tầng phình tuyến tính theo $L \cdot B \cdot T \cdot d$. Kỹ thuật **Activation Checkpointing (Rematerialization)** chỉ lưu đầu vào tại ranh giới tầng và tính lại phần bên trong khi lan truyền ngược, hạ bộ nhớ activation từ $O(L)$ xuống $O(\sqrt{L})$ với chi phí phụ ~33% FLOPs (tổng $8\Psi$ thay vì $6\Psi$). Chuẩn 2026 dùng **Selective Activation Checkpointing**: chỉ tính lại các toán tử tốn bộ nhớ nhưng ít FLOPs (như `RMSNorm`, `SwiGLU`, `Softmax`) và giữ nguyên kết quả các phép GEMM đắt đỏ — giảm 60–70% VRAM activation mà chỉ tốn chưa tới 5–10% thời gian tính thêm!

### Hiện thực PyTorch 2.x Thực chiến: `DeviceMesh` + FSDP2 (`DTensor`) + `torch.compile`

```python
import os
import torch
import torch.distributed as dist
from torch.distributed.device_mesh import init_device_mesh
from torch.distributed.fsdp import fully_shard, MixedPrecisionPolicy


def build_fsdp2_compiled(model: torch.nn.Module):
    """Huấn luyện chuẩn PyTorch 2.5+: FSDP2 (DTensor) + BF16 + torch.compile từng tầng."""
    torch.cuda.set_device(int(os.environ["LOCAL_RANK"]))
    dist.init_process_group(backend="nccl")
    mesh = init_device_mesh("cuda", (dist.get_world_size(),), mesh_dim_names=("fsdp",))
    mp = MixedPrecisionPolicy(param_dtype=torch.bfloat16, reduce_dtype=torch.float32)

    for i, block in enumerate(model.layers):
        model.layers[i] = torch.compile(block)
        fully_shard(model.layers[i], mesh=mesh, mp_policy=mp)
    fully_shard(model, mesh=mesh, mp_policy=mp)
    return model
```

:::concept Nguyên tắc Sắp xếp Trục Song song theo Tô-pô Mạng Phần cứng
Đặt nhầm trục song song khiến MFU (*Model FLOPs Utilization*) lao dốc từ 55% xuống dưới 15%:
- **Nội bộ miền NVLink / NVSwitch (900–1.800 GB/s/GPU)**: Đặt các trục giao tiếp dày đặc, nhạy độ trễ là **Tensor Parallelism (TP)** (ưu tiên số 1), **Sequence Parallelism (SP)** và **Expert Parallelism (EP)** trong miền NVLink 8–72 GPU.
- **Liên máy chủ (InfiniBand NDR/XDR 400–800 Gbps / RoCEv2)**: Đặt **FSDP2 / HSDP**, **Pipeline Parallelism (PP)** và **Context Parallelism (CP)** nơi chi phí truyền thông nhỏ hơn và dễ dàng gối đầu ẩn sau thời gian tính toán.
:::

:::modern2026 Hạ tầng AI năm 2026: Blackwell NVL72, TorchTitan, FP8/NVFP4 & Disaggregated Serving | status=evolved
So với đa GPU sơ khai của D2L (2023), hệ thống học sâu sản xuất năm 2026 hội tụ trên ba cột mốc kỹ thuật:

1. **Miền NVLink Quy mô Tủ Rack (GB200/GB300 NVL72)**: Hợp nhất 72 GPU với >13 TB HBM3e trên một miền NVLink ngang hàng (~1.8 TB/s/GPU), mở khóa chạy TP và Expert Parallelism (MoE All-to-All) quy mô lớn mà không chạm nút cổ chai InfiniBand.
2. **Ngăn xếp Mở Chuẩn hóa (`TorchTitan` + `FSDP2` + `Async TP` + `Float8/NVFP4`)**: Kết hợp liền mạch song song 4D/5D, `torch.compile`, gối đầu GEMM với giao tiếp bộ nhớ đối xứng (NVSHMEM) và lượng tử hóa khối mịn FP8/NVFP4 ngay trong PyTorch thuần, đạt MFU bền vững 50–60% trên hàng chục nghìn GPU.
3. **Suy luận Tách rời (Disaggregated Prefill–Decode Serving)**: Các engine sản xuất (`vLLM`, `SGLang`, `TensorRT-LLM`) tách riêng cụm GPU **Prefill** (Compute-Bound) khỏi cụm GPU **Decode** (Memory-Bandwidth-Bound), truyền thẳng KV Cache qua RDMA/NVLink cùng **PagedAttention**, **Radix Prefix Caching** và **Speculative Decoding (MTP)** — hạ chi phí phục vụ mỗi triệu token hàng chục lần so với năm 2023.
:::

---

## 8.6. Tổng kết Chương 8

- **Mô hình Roofline** phân định rõ vùng Compute-Bound (GEMM) và Memory-Bandwidth-Bound (elementwise/norm/decode).
- **`torch.compile` (TorchDynamo + AOTAutograd + Inductor/Triton)** thay thế `TorchScript`, tự động gộp kernel và giảm chi phí CPU.
- **BF16/FP8/NVFP4**, **FlashAttention IO-aware** và **Song song Đa chiều 4D/5D (`FSDP2` + TP + PP + CP + EP)** là nền tảng vật lý cho mọi mô hình nền tảng quy mô lớn năm 2026.
