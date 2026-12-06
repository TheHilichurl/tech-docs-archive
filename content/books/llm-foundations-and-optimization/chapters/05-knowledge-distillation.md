# Chương 5: Chưng cất Tri thức trong Mạng Nơ-ron (Distilling the Knowledge in a Neural Network)

:::note Xuất xứ Học thuật
**Bài báo gốc:** *Distilling the Knowledge in a Neural Network* — Geoffrey Hinton\*†, Oriol Vinyals†, Jeff Dean (Google Inc., Mountain View; \*đồng công tác tại University of Toronto & CIFAR; †đóng góp ngang nhau). Công bố trên `arXiv:1503.02531v1` (ngày 9 tháng 3 năm 2015; trình bày tại *NIPS 2014 Deep Learning and Representation Learning Workshop*).
:::

## Tóm tắt (Abstract)

Một phương pháp vô cùng đơn giản để cải thiện hiệu năng của hầu hết mọi thuật toán học máy là huấn luyện nhiều mô hình khác nhau trên cùng một tập dữ liệu rồi lấy trung bình các dự đoán của chúng (Dietterich, 2000). Đáng tiếc là việc suy luận bằng cả một **tổ hợp mô hình (ensemble)** rất cồng kềnh và có thể quá tốn kém về mặt tính toán để triển khai tới số lượng lớn người dùng — đặc biệt khi mỗi mô hình thành phần đều là những mạng nơ-ron sâu đồ sộ.

Caruana và các cộng sự (Buciluǎ, Caruana & Niculescu-Mizil, 2006) đã chứng minh rằng có thể nén tri thức bên trong một tổ hợp mô hình vào một mô hình đơn lẻ dễ triển khai hơn nhiều, và chúng tôi phát triển hướng tiếp cận đó tiến xa hơn bằng một kỹ thuật nén mới. Chúng tôi đạt được những kết quả đầy bất ngờ trên tập **MNIST**, đồng thời chứng minh có thể cải thiện đáng kể mô hình âm học (acoustic model) của một hệ thống thương mại lưu lượng cực lớn bằng cách chưng cất tri thức từ một tổ hợp 10 mô hình vào một mô hình đơn duy nhất. Chúng tôi cũng giới thiệu một loại tổ hợp mới bao gồm một hoặc vài mô hình tổng quát (full/generalist models) kết hợp với rất nhiều **mô hình chuyên gia (specialist models)** chuyên phân biệt các lớp chi tiết dễ gây nhầm lẫn mà mô hình tổng quát hay mắc lỗi. Khác với kiến trúc hỗn hợp chuyên gia cổ điển (*mixture of experts*), các mô hình chuyên gia này có thể được huấn luyện cực nhanh và hoàn toàn song song.

## 1. Giới thiệu (Introduction)

Nhiều loài côn trùng sở hữu một **hình thái ấu trùng (larval form)** được tối ưu hóa riêng cho việc hấp thụ năng lượng và dưỡng chất từ môi trường, và một **hình thái trưởng thành (adult form)** hoàn toàn khác biệt được tối ưu hóa cho những đòi hỏi khác hẳn về di chuyển và sinh sản. Trong học máy quy mô lớn, chúng ta lại thường sử dụng những mô hình gần như giống hệt nhau cho cả **giai đoạn huấn luyện (training stage)** và **giai đoạn triển khai (deployment stage)** bất chấp yêu cầu đối nghịch giữa chúng: đối với các bài toán như nhận dạng giọng nói và nhận dạng vật thể, giai đoạn huấn luyện phải chắt lọc cấu trúc từ các tập dữ liệu khổng lồ, độ dư thừa cao, nhưng không cần vận hành theo thời gian thực và được phép tiêu tốn lượng tài nguyên tính toán khổng lồ. Ngược lại, giai đoạn triển khai tới hàng trăm triệu người dùng lại chịu những ràng buộc khắc nghiệt về độ trễ (latency) và tài nguyên tính toán.

Phép ẩn dụ từ thế giới côn trùng gợi ý rằng chúng ta nên sẵn sàng huấn luyện những **mô hình cực kỳ cồng kềnh (cumbersome models)** nếu điều đó giúp việc trích xuất cấu trúc từ dữ liệu trở nên dễ dàng hơn. Mô hình cồng kềnh này có thể là một tổ hợp gồm nhiều mô hình huấn luyện độc lập, hoặc một mô hình đơn cực lớn được huấn luyện cùng một bộ điều chuẩn rất mạnh như dropout (Srivastava et al., 2014). Một khi mô hình cồng kềnh đã được huấn luyện xong, ta có thể sử dụng một hình thức huấn luyện khác — mà chúng tôi gọi là **"chưng cất" (distillation)** — để chuyển giao tri thức từ mô hình cồng kềnh sang một mô hình nhỏ gọn phù hợp hơn nhiều cho việc triển khai thực tế. Một phiên bản tiên phong của chiến lược này đã được Rich Caruana và cộng sự khởi xướng (2006), chứng minh đầy thuyết phục rằng tri thức tích lũy trong một tổ hợp mô hình lớn có thể được truyền sang một mô hình đơn nhỏ bé.

Một rào cản tư duy từng kìm hãm việc nghiên cứu sâu hơn hướng đi đầy hứa hẹn này là thói quen đồng nhất **"tri thức" (knowledge)** bên trong một mô hình đã huấn luyện với **các giá trị tham số (weights)** mà nó học được — khiến ta khó hình dung làm thế nào có thể thay đổi hoàn toàn hình hài kiến trúc mô hình mà vẫn giữ nguyên vẹn tri thức ấy. Một góc nhìn trừu tượng hơn — giải phóng tri thức khỏi bất kỳ hiện thân vật lý cụ thể nào — là xem tri thức như **một ánh xạ đã học từ các vector đầu vào sang các vector đầu ra**.

Đối với các mô hình cồng kềnh học phân biệt giữa một số lượng lớn các lớp, mục tiêu huấn luyện thông thường là cực đại hóa trung bình log-xác suất của đáp án đúng; nhưng một tác dụng phụ vô giá của quá trình học là mô hình đã huấn luyện cũng gán xác suất cho **toàn bộ các đáp án sai**, và ngay cả khi các xác suất ấy rất nhỏ, một số lớp sai vẫn có xác suất cao hơn hàng nghìn lần so với những lớp sai khác. **Tỷ lệ tương đối giữa xác suất của các đáp án sai** — thứ được cộng đồng gọi là **Tri thức Ẩn (Dark Knowledge)** — tiết lộ rất nhiều về cách mô hình cồng kềnh tổng quát hóa. Chẳng hạn, một bức ảnh chụp xe BMW có xác suất cực nhỏ bị nhầm thành xe chở rác, nhưng sự nhầm lẫn đó vẫn có khả năng xảy ra cao hơn gấp bội so với việc nhầm nó thành một củ cà rốt.

Giới học máy thừa nhận rộng rãi rằng hàm mục tiêu dùng khi huấn luyện nên phản ánh sát nhất mục tiêu thực sự của người dùng. Bất chấp điều đó, mô hình thường chỉ được huấn luyện để tối ưu hiệu năng trên tập huấn luyện, trong khi mục tiêu thực sự là **tổng quát hóa tốt sang dữ liệu mới**. Rõ ràng sẽ tốt hơn nhiều nếu có thể trực tiếp dạy mô hình cách tổng quát hóa đúng đắn, song thông tin đó thường không tồn tại sẵn. Tuy nhiên, khi chưng cất tri thức từ một mô hình lớn sang một mô hình nhỏ, ta hoàn toàn có thể huấn luyện mô hình nhỏ **tổng quát hóa theo đúng cách của mô hình lớn**. Nếu mô hình cồng kềnh tổng quát hóa tốt (ví dụ vì nó là trung bình của một tổ hợp lớn nhiều mô hình khác nhau), thì một mô hình nhỏ được dạy bắt chước cách tổng quát hóa ấy thường sẽ đạt hiệu năng trên tập kiểm thử vượt xa một mô hình nhỏ cùng kích thước được huấn luyện theo cách thông thường trên cùng tập dữ liệu gốc.

Một cách tự nhiên để chuyển giao năng lực tổng quát hóa của mô hình cồng kềnh sang mô hình nhỏ là sử dụng chính phân phối xác suất lớp do mô hình cồng kềnh sinh ra làm **"nhãn mềm" (soft targets)** để huấn luyện mô hình nhỏ. Cho giai đoạn chuyển giao này, ta có thể dùng lại tập huấn luyện ban đầu hoặc một **"tập truyền tải" (transfer set)** riêng biệt. Khi mô hình cồng kềnh là một tổ hợp lớn gồm nhiều mô hình đơn giản hơn, ta có thể dùng trung bình cộng (arithmetic mean) hoặc trung bình nhân (geometric mean) của các phân phối dự đoán thành phần làm nhãn mềm. Khi nhãn mềm có **entropy cao**, chúng cung cấp lượng thông tin trên mỗi mẫu huấn luyện dồi dào hơn rất nhiều so với nhãn cứng (hard targets) và tạo ra phương sai gradient giữa các mẫu nhỏ hơn hẳn — nhờ đó mô hình nhỏ thường có thể được huấn luyện trên **lượng dữ liệu ít hơn nhiều** và với **tốc độ học (learning rate) cao hơn hẳn**.

Tuy nhiên, đối với những bài toán như **MNIST** — nơi mô hình cồng kềnh gần như luôn dự đoán đáp án đúng với độ tự tin cực cao — phần lớn thông tin về hàm ánh xạ đã học lại ẩn náu trong **tỷ số của những xác suất siêu nhỏ** trong nhãn mềm. Ví dụ, một nét chữ số `2` có thể được gán xác suất $10^{-6}$ là số `3` và $10^{-9}$ là số `7`, trong khi một nét chữ số `2` khác lại đảo ngược tỷ lệ này. Đây là thông tin cực kỳ quý giá định hình cấu trúc tương đồng phong phú trên không gian dữ liệu (tức chỉ ra chữ `2` nào giống `3` và chữ `2` nào giống `7`), nhưng nó lại hầu như **không tạo ra bất kỳ ảnh hưởng nào lên hàm mất mát Cross-Entropy** ở giai đoạn truyền tải vì các xác suất đều quá sát $0$.

Caruana và cộng sự (2006) đã lách qua trở ngại này bằng cách sử dụng trực tiếp các **logit** (đầu vào ngay trước tầng softmax cuối cùng) thay vì xác suất sau softmax làm mục tiêu huấn luyện mô hình nhỏ, và cực tiểu hóa bình phương sai khác giữa logit của mô hình cồng kềnh với logit của mô hình nhỏ. Giải pháp tổng quát hơn của chúng tôi — mang tên **"chưng cất" (distillation)** — là **nâng nhiệt độ $T$ (temperature)** của tầng softmax cuối cùng lên cho đến khi mô hình cồng kềnh sinh ra một bộ nhãn mềm có độ mượt phù hợp. Sau đó, ta dùng chính mức nhiệt độ cao ấy khi huấn luyện mô hình nhỏ khớp theo các nhãn mềm đó. Chúng tôi sẽ chứng minh ở Mục 2.1 rằng phương pháp khớp logit của Caruana thực chất chỉ là **một trường hợp đặc biệt** của chưng cất.

Tập truyền tải dùng để huấn luyện mô hình nhỏ có thể bao gồm hoàn toàn dữ liệu không gán nhãn, hoặc sử dụng chính tập huấn luyện gốc. Chúng tôi nhận thấy dùng tập huấn luyện gốc hoạt động rất hiệu quả, đặc biệt nếu bổ sung thêm một số hạng phụ nhỏ vào hàm mục tiêu để khuyến khích mô hình nhỏ vừa dự đoán đúng nhãn thật vừa khớp với nhãn mềm của mô hình cồng kềnh. Thông thường, mô hình nhỏ không thể khớp tuyệt đối hoàn hảo với nhãn mềm, nên việc "lệch nhẹ" về phía đáp án đúng tỏ ra vô cùng hữu ích.

## 2. Cơ chế Chưng cất (Distillation)

Các mạng nơ-ron thường sinh ra xác suất lớp thông qua một tầng đầu ra **softmax**, chuyển đổi giá trị logit $z_i$ tính cho từng lớp thành xác suất $q_i$ bằng cách so sánh $z_i$ với tất cả các logit còn lại:

$$q_i = \frac{\exp(z_i / T)}{\sum_j \exp(z_j / T)} \tag{1}$$

trong đó $T$ là **nhiệt độ (temperature)**, thông thường được đặt bằng $1$. Việc sử dụng giá trị $T$ lớn hơn sẽ tạo ra một phân phối xác suất **mềm hơn (softer — entropy cao hơn)** trên các lớp, làm nổi rõ cấu trúc tương đối giữa các lớp có xác suất nhỏ.

Ở dạng chưng cất đơn giản nhất, tri thức được truyền sang mô hình chưng cất (student) bằng cách huấn luyện nó trên một tập truyền tải với các phân phối nhãn mềm sinh ra bởi mô hình cồng kềnh (teacher) tại một nhiệt độ cao $T$. Chính mức nhiệt độ cao $T$ đó cũng được áp dụng trong softmax của mô hình chưng cất suốt quá trình huấn luyện; nhưng **sau khi huấn luyện xong, mô hình chưng cất sẽ quay về dùng nhiệt độ $T = 1$** khi suy luận.

Khi biết nhãn đúng cho toàn bộ hoặc một phần tập truyền tải, phương pháp này có thể được cải thiện đáng kể bằng cách đồng thời huấn luyện mô hình chưng cất dự đoán cả nhãn đúng. Một cách là dùng nhãn đúng để hiệu chỉnh trực tiếp nhãn mềm, nhưng chúng tôi nhận thấy cách tốt hơn là dùng **trung bình có trọng số của hai hàm mục tiêu khác nhau**:

1. **Hàm mục tiêu thứ nhất:** Cross-Entropy với **nhãn mềm (soft targets)**, được tính tại cùng một mức nhiệt độ cao $T$ trong softmax của cả mô hình chưng cất lẫn mô hình cồng kềnh.
2. **Hàm mục tiêu thứ hai:** Cross-Entropy với **nhãn đúng (hard targets)**, được tính từ chính các logit đó của mô hình chưng cất nhưng tại nhiệt độ $T = 1$.

Chúng tôi nhận thấy kết quả tốt nhất thường đạt được khi đặt trọng số nhỏ hơn đáng kể cho hàm mục tiêu thứ hai (nhãn cứng). Bởi vì **độ lớn của các gradient sinh ra bởi nhãn mềm co giãn theo tỷ lệ $1/T^2$**, nên **cực kỳ quan trọng là phải nhân chúng với $T^2$** khi kết hợp sử dụng cả nhãn cứng và nhãn mềm. Điều này đảm bảo tỷ trọng đóng góp tương đối giữa nhãn cứng và nhãn mềm giữ nguyên gần như bất biến khi ta thay đổi nhiệt độ $T$ trong quá trình tinh chỉnh siêu tham số.

### 2.1. Khớp Logit là Trường hợp Đặc biệt của Chưng cất (Matching Logits is a Special Case of Distillation)

Mỗi mẫu trong tập truyền tải đóng góp một gradient Cross-Entropy $\frac{\partial C}{\partial z_i}$ theo từng logit $z_i$ của mô hình chưng cất. Gọi $v_i$ là các logit của mô hình cồng kềnh sinh ra các xác suất nhãn mềm $p_i$, và quá trình truyền tải được thực hiện ở nhiệt độ $T$. Khi đó, gradient được cho bởi Phương trình (2):

$$\frac{\partial C}{\partial z_i} = \frac{1}{T}(q_i - p_i) = \frac{1}{T}\left(\frac{e^{z_i / T}}{\sum_j e^{z_j / T}} - \frac{e^{v_i / T}}{\sum_j e^{v_j / T}}\right) \tag{2}$$

Nếu nhiệt độ $T$ rất lớn so với độ lớn của các logit ($T \gg |z_i|, |v_i|$), ta áp dụng khai triển Taylor bậc nhất $e^{x/T} \approx 1 + x/T$ để xấp xỉ Phương trình (2) thành Phương trình (3):

$$\frac{\partial C}{\partial z_i} \approx \frac{1}{T}\left(\frac{1 + z_i / T}{N + \sum_j z_j / T} - \frac{1 + v_i / T}{N + \sum_j v_j / T}\right) \tag{3}$$

trong đó $N$ là tổng số lớp. Bây giờ, giả sử các logit được **chuẩn hóa trung bình về 0 (zero-meaned)** riêng cho từng mẫu truyền tải sao cho $\sum_j z_j = \sum_j v_j = 0$. Khi đó Phương trình (3) rút gọn ngoạn mục thành Phương trình (4):

$$\frac{\partial C}{\partial z_i} \approx \frac{1}{N T^2}(z_i - v_i) \tag{4}$$

Như vậy, **ở giới hạn nhiệt độ cao ($T \to \infty$), chưng cất tương đương toán học với việc cực tiểu hóa sai số bình phương $\frac{1}{2}(z_i - v_i)^2$**, với điều kiện các logit được đưa về trung bình 0 cho từng mẫu!

Ngược lại, **ở các mức nhiệt độ trung bình hoặc thấp hơn**, chưng cất **ít quan tâm hơn nhiều tới việc ép khớp những logit quá âm so với mức trung bình**. Điều này có khả năng mang lại lợi ích lớn, bởi các logit cực âm đó hầu như không hề bị ràng buộc bởi hàm mất mát khi huấn luyện mô hình cồng kềnh nên chúng có thể chứa rất nhiều nhiễu. Mặt khác, các logit rất âm đôi khi vẫn có thể mang thông tin hữu ích về tri thức mà mô hình cồng kềnh đã lĩnh hội. Hiệu ứng nào chiếm ưu thế là một câu hỏi thực nghiệm. Chúng tôi chứng minh rằng **khi mô hình chưng cất quá nhỏ để hấp thụ toàn bộ tri thức trong mô hình cồng kềnh, các mức nhiệt độ trung gian cho hiệu năng tốt nhất** — bằng chứng thực nghiệm mạnh mẽ cho thấy việc bỏ qua các logit cực âm nhiều nhiễu thực sự có lợi.

:::concept Giải nghĩa Kỹ thuật: KL Divergence vs Cross-Entropy và Định lý Nhân hệ số $T^2$
Trong cài đặt thực tế bằng PyTorch hay JAX hiện đại, hàm mất mát chưng cất thường được viết qua **phân kỳ Kullback–Leibler (KL Divergence)** giữa phân phối giáo viên $P^{(T)} = \text{softmax}(v/T)$ và phân phối học trò $Q^{(T)} = \text{softmax}(z/T)$:

$$D_{\text{KL}}\big(P^{(T)} \,\|\, Q^{(T)}\big) = \sum_{i=1}^{N} p_i^{(T)} \ln \frac{p_i^{(T)}}{q_i^{(T)}} = \underbrace{-\sum_{i=1}^{N} p_i^{(T)} \ln q_i^{(T)}}_{H(P^{(T)},\, Q^{(T)})} - \underbrace{\left(-\sum_{i=1}^{N} p_i^{(T)} \ln p_i^{(T)}\right)}_{H(P^{(T)})}$$

Bởi trọng số giáo viên bị đóng băng nên entropy của giáo viên $H(P^{(T)})$ là một **hằng số** đối với tham số $\theta_S$ của mô hình học trò. Do đó, đạo hàm theo $\theta_S$ của KL Divergence và Cross-Entropy nhãn mềm là **đồng nhất tuyệt đối**:

$$\nabla_{\theta_S} D_{\text{KL}}\big(P^{(T)} \,\|\, Q^{(T)}\big) = \nabla_{\theta_S} H\big(P^{(T)}, Q^{(T)}\big)$$

Từ Phương trình (4) ở trên, khi tính đạo hàm của $D_{\text{KL}}(P^{(T)} \| Q^{(T)})$ theo logit học trò $z_i$, một nhân tử $\frac{1}{T}$ xuất hiện từ quy tắc dây chuyền $\frac{\partial (z_i / T)}{\partial z_i} = \frac{1}{T}$, và thêm một nhân tử $\frac{1}{T}$ nữa xuất hiện từ chênh lệch $q_i^{(T)} - p_i^{(T)} \approx \frac{z_i - v_i}{NT}$. Tổng cộng, **gradient của nhánh nhãn mềm suy giảm theo $1/T^2$**!

Vì vậy, hàm mất mát tổng hợp chuẩn mực bắt buộc phải có dạng:

$$\mathcal{L}_{\text{KD}} = \alpha \cdot T^2 \cdot D_{\text{KL}}\left(\text{softmax}\left(\frac{v}{T}\right) \,\Big\|\, \text{softmax}\left(\frac{z}{T}\right)\right) + (1 - \alpha) \cdot \mathcal{L}_{\text{CE}}\big(y,\ \text{softmax}(z)\big)$$

Nếu lập trình viên quên nhân hệ số $T^2$ khi đặt $T = 10$, tín hiệu gradient từ giáo viên sẽ bị co nhỏ đi **100 lần** so với nhánh nhãn cứng — khiến quá trình chưng cất âm thầm sụp đổ về huấn luyện nhãn cứng thông thường mà không báo lỗi!
:::

## 3. Thí nghiệm Sơ bộ trên tập MNIST (Preliminary Experiments on MNIST)

Để kiểm chứng hiệu quả của chưng cất, chúng tôi huấn luyện một mạng nơ-ron đơn lớn có **hai tầng ẩn, mỗi tầng 1.200 đơn vị ReLU** trên toàn bộ 60.000 ảnh huấn luyện MNIST. Mạng này được điều chuẩn rất mạnh bằng **dropout** và các **ràng buộc chuẩn trọng số (weight-constraints)** theo Hinton et al. (2012) — trong đó dropout có thể được xem như cách huấn luyện một tổ hợp lớn theo cấp số mũ gồm các mạng dùng chung trọng số. Ngoài ra, các ảnh đầu vào còn được **dịch chuyển ngẫu nhiên (jittered) tối đa 2 pixel** theo mọi hướng.

Kết quả đối chiếu trên tập kiểm thử (10.000 ảnh):

- **Mạng giáo viên lớn (2 × 1.200 ReLU, có dropout + ràng buộc trọng số + jitter ảnh):** chỉ mắc **67 lỗi kiểm thử**.
- **Mạng học trò nhỏ (2 × 800 ReLU, không điều chuẩn, huấn luyện nhãn cứng thuần):** mắc tới **146 lỗi kiểm thử**.
- **Mạng học trò nhỏ được chưng cất (2 × 800 ReLU, không dùng bất kỳ điều chuẩn nào khác ngoài việc thêm mục tiêu khớp nhãn mềm của mạng lớn ở nhiệt độ $T = 20$):** số lỗi giảm ngoạn mục xuống còn **74 lỗi kiểm thử**!

Kết quả này chứng tỏ nhãn mềm có thể chuyển giao một lượng tri thức khổng lồ cho mô hình chưng cất — **bao gồm cả tri thức về cách tổng quát hóa bất biến dịch chuyển học được từ dữ liệu ảnh bị dịch pixel, ngay cả khi tập truyền tải hoàn toàn không chứa bất kỳ ảnh dịch chuyển nào!**

**Ảnh hưởng của dung lượng học trò tới nhiệt độ tối ưu:** Khi mạng chưng cất có từ **300 đơn vị trở lên** ở mỗi trong hai tầng ẩn, mọi mức nhiệt độ $T > 8$ đều cho kết quả khá tương đồng. Nhưng khi thu nhỏ dung lượng xuống cực thấp — chỉ còn **30 đơn vị mỗi tầng** — các mức nhiệt độ trung gian trong khoảng **$T \in [2{,}5;\ 4]$** hoạt động vượt trội rõ rệt so với cả nhiệt độ cao hơn lẫn thấp hơn (xác nhận trực tiếp dự đoán lý thuyết của Mục 2.1).

**Thí nghiệm kinh điển: Loại bỏ hoàn toàn chữ số `3` khỏi tập truyền tải!** Tiếp theo, chúng tôi thử loại bỏ **toàn bộ các ảnh mẫu của chữ số `3`** khỏi tập truyền tải. Nói cách khác, dưới góc nhìn của mô hình chưng cất, chữ số `3` là một "chữ số huyền thoại" mà nó chưa từng trông thấy một lần nào trong đời. Bất chấp điều đó:

- Mô hình chưng cất chỉ mắc **206 lỗi** trên toàn bộ 10.000 ảnh kiểm thử, trong đó có **133 lỗi** rơi vào 1.010 ảnh chữ số `3` của tập kiểm thử.
- Phần lớn các lỗi này đơn giản chỉ vì hệ số thiên lệch (**bias**) học được cho lớp `3` quá thấp (do chưa từng thấy nhãn thật là `3`). Khi tăng riêng bias của lớp `3` lên thêm **`+3,5`** (tối ưu hiệu năng tổng thể trên tập kiểm thử), tổng số lỗi của mô hình chưng cất tụt xuống chỉ còn **109 lỗi**, và chỉ còn vỏn vẹn **14 lỗi trên 1.010 chữ số `3`**!
- Nói cách khác, với bias hiệu chỉnh đúng, **mô hình chưng cất nhận dạng chính xác tới 98,6% các chữ số `3` trên tập kiểm thử mặc dù chưa bao giờ nhìn thấy một chữ số `3` nào trong suốt quá trình huấn luyện!**

Thậm chí ở kịch bản cực đoan hơn nữa: khi tập truyền tải **chỉ chứa duy nhất các ảnh số `7` và `8`** từ tập huấn luyện, mô hình chưng cất mắc **47,3%** lỗi kiểm thử trên cả 10 chữ số; nhưng ngay khi hạ bias của hai lớp `7` và `8` xuống `7,6` để tối ưu hiệu năng, tỷ lệ lỗi rơi mạnh xuống chỉ còn **13,2%** trên toàn bộ 10 chữ số!

## 4. Thí nghiệm Nhận dạng Giọng nói (Experiments on Speech Recognition — ASR)

Trong mục này, chúng tôi khảo sát hiệu quả của việc tổ hợp các mô hình âm học mạng nơ-ron sâu (**DNN acoustic models**) sử dụng trong Nhận dạng Giọng nói Tự động (**Automatic Speech Recognition — ASR**). Chúng tôi chứng minh chiến lược chưng cất đề xuất đạt đúng mục tiêu nén một tổ hợp 10 mô hình vào **một mô hình đơn lẻ** hoạt động tốt hơn rõ rệt so với một mô hình cùng kích thước được học trực tiếp từ cùng tập dữ liệu huấn luyện.

Các hệ thống ASR dẫn đầu hiện thời dùng DNN để ánh xạ một ngữ cảnh thời gian ngắn gồm các đặc trưng trích xuất từ dạng sóng âm thanh sang một phân phối xác suất trên các trạng thái rời rạc của một Mô hình Markov Ẩn (**Hidden Markov Model — HMM**, Hinton et al., 2012). Cụ thể hơn, tại mỗi khung thời gian, DNN sinh ra phân phối xác suất trên các cụm trạng thái ba-âm vị (tri-phone states), rồi một bộ giải mã (decoder) tìm đường đi qua các trạng thái HMM sao cho cân bằng tối ưu giữa xác suất trạng thái âm học cao và xác suất phiên âm cao dưới mô hình ngôn ngữ (language model).

Mặc dù về lý thuyết có thể (và rất đáng mong muốn) huấn luyện DNN có tính đến cả bộ giải mã và mô hình ngôn ngữ bằng cách biên hóa trên mọi đường đi khả dĩ, trên thực tế phổ biến là huấn luyện DNN thực hiện phân loại từng khung hình (frame-by-frame) bằng cách cực tiểu hóa cục bộ Cross-Entropy giữa dự đoán của mạng và nhãn trạng thái thu được qua căn chỉnh cưỡng bức (forced alignment) với chuỗi từ chuẩn:

$$\theta = \arg\max_{\theta'} P(h_t \mid s_t; \theta')$$

trong đó $\theta$ là tham số của mô hình âm học ánh xạ quan sát âm học $s_t$ tại thời điểm $t$ sang xác suất $P(h_t \mid s_t; \theta')$ của trạng thái HMM "đúng" $h_t$. Mô hình được huấn luyện bằng thuật toán hạ gradient ngẫu nhiên phân tán (distributed SGD).

**Cấu hình kiến trúc & Dữ liệu thương mại:** Chúng tôi sử dụng kiến trúc gồm **8 tầng ẩn**, mỗi tầng chứa **2.560 đơn vị ReLU**, kết thúc bằng tầng softmax có **14.000 nhãn** (các trạng thái HMM $h_t$). Đầu vào gồm **26 khung hình** chứa 40 hệ số băng lọc thang Mel (Mel-scaled filter-bank coefficients) với bước trượt 10 ms/khung, dự đoán trạng thái HMM tại khung thứ 21. Tổng số tham số vào khoảng **85 triệu** — đây là phiên bản hơi cũ một chút của chính mô hình âm học đang chạy trong hệ thống **Android Voice Search**, nên là một đường cơ sở (baseline) thương mại cực mạnh. Tập dữ liệu huấn luyện gồm khoảng **2.000 giờ tiếng Anh nói**, tương đương xấp xỉ **700 triệu mẫu huấn luyện**. Hệ thống cơ sở đạt độ chính xác phân loại khung hình (**Frame Accuracy**) là **58,9%** và tỷ lệ lỗi từ (**Word Error Rate — WER**) là **10,9%** trên tập phát triển.

### 4.1. Kết quả Thực nghiệm ASR (Results)

Chúng tôi huấn luyện **10 mô hình độc lập** dự đoán $P(h_t \mid s_t; \theta)$ với cùng kiến trúc và quy trình huấn luyện như mô hình cơ sở, chỉ khác nhau ở giá trị **khởi tạo tham số ngẫu nhiên**. Chúng tôi nhận thấy chỉ riêng khác biệt khởi tạo ngẫu nhiên đã đủ tạo ra độ đa dạng cần thiết để dự đoán trung bình của tổ hợp vượt trội rõ rệt từng mô hình riêng lẻ (thử nghiệm thay đổi tập con dữ liệu cho từng mô hình không tạo khác biệt đáng kể nên chúng tôi giữ cách đơn giản hơn). Cho bước chưng cất, chúng tôi thử các nhiệt độ $T \in [1, 2, 5, 10]$ (với **$T = 2$** là giá trị tối ưu được báo cáo trong Bảng 1) và sử dụng trọng số tương đối **0,5** cho hàm mất mát Cross-Entropy trên nhãn cứng.

| Hệ thống (System) | Độ chính xác khung kiểm thử (Test Frame Accuracy) | Tỷ lệ lỗi từ (WER) |
| :--- | :---: | :---: |
| Mô hình cơ sở đơn lẻ (Baseline) | 58,9% | 10,9% |
| Tổ hợp 10 mô hình (10× Ensemble) | 61,1% | 10,7% |
| **Mô hình đơn đã chưng cất (Distilled Single Model)** | **60,8%** | **10,7%** |

*Bảng 1: Độ chính xác phân loại khung hình và tỷ lệ lỗi từ WER cho thấy mô hình đơn đã chưng cất đạt hiệu năng xấp xỉ ngang ngửa tổ hợp trung bình của 10 mô hình dùng để sinh nhãn mềm.*

Bảng 1 khẳng định phương pháp chưng cất của chúng tôi trích xuất được nhiều thông tin hữu ích từ tập huấn luyện hơn hẳn việc chỉ dùng nhãn cứng huấn luyện một mô hình đơn lẻ. **Hơn 80% mức cải thiện độ chính xác phân loại khung hình** mà tổ hợp 10 mô hình mang lại ($1{,}9 / 2{,}2 \approx 86{,}4\%$) đã được chuyển giao trọn vẹn vào mô hình chưng cất đơn lẻ — nhất quán với những gì quan sát thấy trên MNIST. Trên mục tiêu cuối cùng là WER (đánh giá trên tập kiểm thử 23.000 từ), mức cải thiện của tổ hợp nhỏ hơn do độ lệch giữa hàm mất mát từng khung và độ đo WER, nhưng một lần nữa, **100% mức cải thiện WER của tổ hợp 10 mô hình (từ 10,9% xuống 10,7%) đã được bảo toàn hoàn hảo trong mô hình đơn chưng cất!**

Chúng tôi cũng ghi nhận một công trình liên quan gần đây học mô hình âm học cỡ nhỏ bằng cách khớp xác suất lớp từ một mô hình lớn hơn đã huấn luyện sẵn (Li et al., Interspeech 2014). Tuy nhiên, nhóm tác giả đó chưng cất ở nhiệt độ **$T = 1$** trên một tập dữ liệu không nhãn lớn, và mô hình chưng cất tốt nhất của họ chỉ thu hẹp được **28%** khoảng cách tỷ lệ lỗi giữa mô hình lớn và mô hình nhỏ.

## 5. Huấn luyện Tổ hợp Chuyên gia trên Tập dữ liệu Khổng lồ (Training Ensembles of Specialists on Very Big Datasets)

Huấn luyện một tổ hợp mô hình là cách rất đơn giản để tận dụng tính toán song song, và trở ngại truyền thống về chi phí suy luận quá cao lúc triển khai nay đã có thể giải quyết bằng chưng cất. Tuy vậy, vẫn còn một trở ngại lớn thứ hai của tổ hợp mô hình: **khi bản thân mỗi mô hình thành phần đã là một mạng nơ-ron cực lớn và tập dữ liệu huấn luyện cực kỳ đồ sộ, tổng chi phí tính toán trong giai đoạn huấn luyện trở nên quá sức chịu đựng** ngay cả khi có thể song song hóa.

Trong mục này, chúng tôi trình bày một ví dụ thực tiễn về tập dữ liệu quy mô đó và chỉ ra cách huấn luyện các **mô hình chuyên gia (specialist models)** — mỗi chuyên gia chỉ tập trung vào một tập con các lớp rất dễ nhầm lẫn với nhau — có thể cắt giảm mạnh mẽ tổng chi phí huấn luyện tổ hợp. Thách thức chính của các chuyên gia chuyên phân biệt chi tiết tinh vi là chúng **rất dễ quá khớp (overfit)**, và chúng tôi sẽ trình bày cách ngăn chặn hiện tượng này bằng nhãn mềm.

### 5.1. Tập dữ liệu JFT (The JFT Dataset)

**JFT** là một tập dữ liệu hình ảnh nội bộ của Google chứa **100 triệu ảnh có gán nhãn** thuộc **15.000 lớp**. Tại thời điểm chúng tôi thực hiện công trình này, mô hình cơ sở của Google cho JFT là một mạng nơ-ron tích chập sâu (tương tự Krizhevsky et al., 2012) đã phải huấn luyện ròng rã khoảng **6 tháng** bằng hạ gradient ngẫu nhiên bất đồng bộ (asynchronous SGD) trên một số lượng lõi CPU khổng lồ (DistBelief — Dean et al., 2012). Quá trình huấn luyện này sử dụng hai tầng song song hóa:

1. **Song song hóa dữ liệu (Data parallelism):** Nhiều bản sao (replicas) của mạng chạy trên các nhóm lõi khác nhau, xử lý các mini-batch khác nhau, tính gradient trung bình rồi gửi về một máy chủ tham số phân mảnh (sharded parameter server) để nhận lại tham số mới nhất.
2. **Song song hóa mô hình (Model parallelism):** Bản thân mỗi bản sao lại được chia trải trên nhiều lõi bằng cách phân bổ các tập con nơ-ron khác nhau lên từng lõi.

Huấn luyện một tổ hợp nhiều mô hình là tầng song song hóa thứ ba có thể bọc ngoài hai tầng trên — nhưng chỉ khả thi nếu có thêm vô số lõi tính toán. Chờ đợi **nhiều năm trời** để huấn luyện xong một tổ hợp mô hình đầy đủ hoàn toàn không phải là lựa chọn khả thi; do đó chúng tôi cần một phương pháp cải thiện mô hình cơ sở nhanh hơn gấp nhiều lần.

### 5.2. Các Mô hình Chuyên gia (Specialist Models)

Khi số lượng lớp rất lớn (15.000 lớp), một giải pháp tự nhiên là xây dựng mô hình cồng kềnh dưới dạng một tổ hợp gồm **một mô hình tổng quát (generalist model)** huấn luyện trên toàn bộ dữ liệu và **nhiều "mô hình chuyên gia" (specialist models)**, trong đó mỗi chuyên gia được huấn luyện trên dữ liệu giàu đặc thù các mẫu thuộc một tập con lớp rất dễ nhầm lẫn (ví dụ các loài nấm khác nhau). Tầng softmax của mỗi chuyên gia có thể thu gọn nhỏ đi rất nhiều bằng cách **gộp toàn bộ các lớp mà nó không quan tâm vào chung một lớp "thùng rác" (dustbin class)** duy nhất.

Để hạn chế quá khớp và kế thừa công sức học các bộ dò đặc trưng tầng thấp, **mỗi mô hình chuyên gia được khởi tạo bằng chính trọng số của mô hình tổng quát**. Sau đó, các trọng số này được tinh chỉnh nhẹ bằng cách huấn luyện chuyên gia trên hỗn hợp dữ liệu gồm **50% mẫu lấy từ tập con lớp chuyên biệt của nó** và **50% mẫu lấy ngẫu nhiên từ phần còn lại của tập huấn luyện**. Sau khi huấn luyện xong, ta hiệu chỉnh lại độ lệch phân phối do việc lấy mẫu quá mức (oversampling) bằng cách **cộng thêm logarit của tỷ lệ lấy mẫu quá mức của tập chuyên biệt vào logit của lớp dustbin**.

### 5.3. Phân nhóm Lớp cho các Chuyên gia (Assigning Classes to Specialists)

Để tìm ra các nhóm danh mục vật thể dành cho từng chuyên gia, chúng tôi quyết định tập trung vào những danh mục mà mạng tổng quát thường xuyên nhầm lẫn với nhau. Mặc dù có thể tính trực tiếp ma trận nhầm lẫn (confusion matrix) từ nhãn thật để phân cụm, chúng tôi lựa chọn một cách đơn giản hơn **hoàn toàn không đòi hỏi nhãn thật**:

Cụ thể, chúng tôi áp dụng thuật toán phân cụm lên **ma trận hiệp phương sai (covariance matrix) các dự đoán của mô hình tổng quát**, sao cho một tập lớp $S^m$ thường xuyên được dự đoán đồng thời cùng nhau sẽ trở thành tập mục tiêu cho mô hình chuyên gia thứ $m$. Chúng tôi chạy phiên bản trực tuyến của thuật toán **K-means** lên các cột của ma trận hiệp phương sai và thu được các cụm lớp hết sức hợp lý (minh họa trong Bảng 2). Nhiều thuật toán phân cụm khác cũng cho kết quả tương tự.

| Cụm chuyên gia | Các lớp tiêu biểu trong cụm (từ phân cụm ma trận hiệp phương sai) |
| :--- | :--- |
| **JFT 1** | Tea party; Easter; Bridal shower; Baby shower; Easter Bunny; ... |
| **JFT 2** | Bridge; Cable-stayed bridge; Suspension bridge; Viaduct; Chimney; ... |
| **JFT 3** | Toyota Corolla E100; Opel Signum; Opel Astra; Mazda Familia; ... |

*Bảng 2: Ví dụ các cụm lớp dễ gây nhầm lẫn được sinh tự động bởi thuật toán phân cụm trên ma trận hiệp phương sai dự đoán của mô hình tổng quát.*

### 5.4. Suy luận Hai bước với Tổ hợp Chuyên gia (Performing Inference with Ensembles of Specialists)

Trước khi khảo sát bước chưng cất ngược các chuyên gia, chúng tôi đánh giá trước hiệu năng của chính tổ hợp chứa các chuyên gia. Bên cạnh các chuyên gia, hệ thống luôn duy trì một mô hình tổng quát để xử lý những lớp không có chuyên gia nào phụ trách và để quyết định kích hoạt chuyên gia nào. Với một ảnh đầu vào $x$, phép phân loại top-1 diễn ra theo **hai bước**:

- **Bước 1:** Với mỗi mẫu kiểm thử, tìm $n$ lớp có xác suất cao nhất theo mô hình tổng quát; gọi tập lớp này là $k$. Trong các thí nghiệm của chúng tôi, chọn $n = 1$.
- **Bước 2:** Thu thập tất cả các mô hình chuyên gia $m$ mà tập lớp dễ nhầm lẫn $S^m$ của nó có giao khác rỗng với $k$, gọi đây là **tập chuyên gia hoạt động** $A_k$ (lưu ý $A_k$ có thể rỗng). Sau đó, tìm phân phối xác suất đầy đủ $q$ trên toàn bộ 15.000 lớp sao cho cực tiểu hóa Phương trình (5):

$$\text{KL}(p^g, q) + \sum_{m \in A_k} \text{KL}(p^m, q) \tag{5}$$

trong đó $\text{KL}$ ký hiệu phân kỳ Kullback–Leibler, còn $p^g$ và $p^m$ lần lượt là phân phối xác suất của mô hình tổng quát và mô hình chuyên gia thứ $m$. Do $p^m$ chỉ là phân phối trên các lớp chuyên biệt của $m$ cộng với một lớp *dustbin* duy nhất, nên khi tính $\text{KL}(p^m, q)$ từ phân phối đầy đủ $q$, ta cộng gộp toàn bộ xác suất mà $q$ gán cho tất cả các lớp nằm trong tập *dustbin* của $m$.

Phương trình (5) không có nghiệm đóng tổng quát (dù trong trường hợp mọi mô hình đều xuất xác suất riêng cho từng lớp không gộp dustbin, nghiệm sẽ là trung bình cộng hoặc trung bình nhân tùy vào ta dùng $\text{KL}(p, q)$ hay $\text{KL}(q, p)$). Chúng tôi tham số hóa $q = \text{softmax}(z)$ (với $T = 1$) và chạy **hạ gradient (gradient descent)** để tối ưu trực tiếp các logit $z$ theo Phương trình (5) cho từng bức ảnh kiểm thử.

### 5.5. Kết quả trên Tập dữ liệu JFT (Results)

Khởi đầu từ mạng tổng quát đã huấn luyện sẵn, các mô hình chuyên gia **hội tụ cực kỳ nhanh — chỉ mất vài ngày thay vì nhiều tuần hay nhiều tháng trên JFT**, và toàn bộ các chuyên gia được huấn luyện **độc lập song song hoàn toàn**. Chúng tôi huấn luyện tổng cộng **61 mô hình chuyên gia**, mỗi chuyên gia phụ trách **300 lớp** (cộng thêm 1 lớp *dustbin*).

| Hệ thống (System) | Độ chính xác kiểm thử có điều kiện (Conditional Test Accuracy) | Độ chính xác kiểm thử toàn cục (Test Accuracy) |
| :--- | :---: | :---: |
| Mô hình tổng quát cơ sở (Baseline) | 43,1% | 25,0% |
| **Baseline + 61 mô hình Chuyên gia** | **45,9%** | **26,1%** |

*Bảng 3: Độ chính xác phân loại (top-1) trên tập phát triển JFT. "Conditional Test Accuracy" chỉ xét các mẫu thuộc nhóm lớp chuyên gia và giới hạn dự đoán trong tập con lớp đó. Nhìn chung, việc bổ sung 61 chuyên gia mang lại mức tăng tương đối **+4,4%** trên toàn bộ tập kiểm thử.*

Bởi tập lớp của các chuyên gia không rời nhau hoàn toàn, nhiều lớp ảnh được bao phủ đồng thời bởi nhiều chuyên gia. Bảng 4 phân rã mức cải thiện độ chính xác top-1 theo số lượng chuyên gia cùng bao phủ lớp đúng trên tập kiểm thử JFT:

| Số chuyên gia bao phủ lớp đúng | Số mẫu kiểm thử | Tăng thêm số mẫu đúng top-1 ($\Delta$) | Mức tăng độ chính xác tương đối |
| :---: | :---: | :---: | :---: |
| 0 | 350.037 | 0 | 0,0% |
| 1 | 141.993 | +1.421 | +3,4% |
| 2 | 67.161 | +1.572 | +7,4% |
| 3 | 38.801 | +1.124 | +8,8% |
| 4 | 26.298 | +835 | +10,5% |
| 5 | 16.474 | +561 | +11,1% |
| 6 | 10.682 | +362 | +11,3% |
| 7 | 7.376 | +232 | +12,8% |
| 8 | 4.703 | +182 | +13,6% |
| 9 | 4.706 | +208 | +16,6% |
| $\ge 10$ | 9.082 | +324 | +14,1% |

*Bảng 4: Mức cải thiện độ chính xác top-1 theo số lượng mô hình chuyên gia bao phủ lớp đúng trên tập kiểm thử JFT.*

Xu hướng tổng thể vô cùng khích lệ: **càng có nhiều chuyên gia bao phủ một lớp cụ thể, độ chính xác cải thiện càng mạnh** (từ +3,4% với 1 chuyên gia lên tới +16,6% với 9 chuyên gia), trong khi việc huấn luyện thêm nhiều chuyên gia độc lập lại vô cùng dễ song song hóa.

## 6. Nhãn mềm như một Bộ điều chuẩn (Soft Targets as Regularizers)

Một trong những luận điểm trọng tâm của chúng tôi về nhãn mềm so với nhãn cứng là: **nhãn mềm chuyên chở một lượng thông tin hữu ích khổng lồ mà không thể nào mã hóa nổi trong một nhãn cứng one-hot đơn lẻ**. Để chứng minh sức mạnh khổng lồ của hiệu ứng này, chúng tôi thử dùng **lượng dữ liệu ít hơn rất nhiều** để huấn luyện chính mô hình âm học 85 triệu tham số ở Mục 4.

Cụ thể, chúng tôi chỉ lấy **3% tập dữ liệu huấn luyện ASR** (khoảng 20 triệu mẫu thay vì 700 triệu mẫu):

| Hệ thống & tập dữ liệu huấn luyện | Độ chính xác khung huấn luyện (Train Frame Accuracy) | Độ chính xác khung kiểm thử (Test Frame Accuracy) |
| :--- | :---: | :---: |
| Baseline (100% tập huấn luyện, nhãn cứng) | 63,4% | 58,9% |
| Baseline (3% tập huấn luyện, nhãn cứng + early stopping) | 67,3% | 44,5% |
| **Nhãn mềm (3% tập huấn luyện, giáo viên từ 100% dữ liệu)** | **65,4%** | **57,0%** |

*Bảng 5: Nhãn mềm cho phép một mô hình mới tổng quát hóa xuất sắc chỉ từ 3% tập dữ liệu huấn luyện. Các nhãn mềm được sinh ra bởi mô hình giáo viên huấn luyện trên toàn bộ 100% dữ liệu.*

Bảng 5 phơi bày một kết quả gây sửng sốt: với vỏn vẹn 3% dữ liệu, việc huấn luyện mô hình 85 triệu tham số bằng **nhãn cứng** dẫn tới **quá khớp trầm trọng** (chúng tôi buộc phải dùng dừng sớm — *early stopping* — vì độ chính xác kiểm thử lao dốc mạnh ngay sau khi chạm đỉnh 44,5%). Trái lại, chính mô hình đó khi huấn luyện trên cùng 3% dữ liệu bằng **nhãn mềm** đã **khôi phục gần như trọn vẹn tri thức của toàn bộ tập dữ liệu gốc 100% (đạt 57,0%, chỉ kém 1,9% so với mô hình học từ 100% dữ liệu)**! Thậm chí ấn tượng hơn nữa: **chúng tôi không hề phải dùng early stopping** — hệ thống huấn luyện với nhãn mềm tự nhiên "hội tụ" êm ái tại 57,0%. Điều này chứng tỏ nhãn mềm là một cơ chế điều chuẩn siêu hạng, truyền đạt hiệu quả các quy luật tổng quát hóa mà mô hình lớn đã khám phá từ toàn bộ dữ liệu sang một mô hình khác.

### 6.1. Dùng Nhãn mềm ngăn chặn Quá khớp cho các Mô hình Chuyên gia (Using Soft Targets to Prevent Specialists from Overfitting)

Các mô hình chuyên gia chúng tôi triển khai trên tập JFT đã gộp toàn bộ các lớp ngoài phạm vi chuyên môn vào một lớp *dustbin* duy nhất. Tuy nhiên, nếu giữ cho chuyên gia một tầng softmax đầy đủ trên tất cả các lớp, có một cách chống quá khớp tốt hơn nhiều so với dừng sớm. Một chuyên gia được huấn luyện trên tập dữ liệu đặc thù giàu mẫu thuộc các lớp chuyên biệt — nghĩa là kích thước tập huấn luyện hiệu dụng nhỏ hơn nhiều nên nó có xu hướng quá khớp rất mạnh. Ta không thể giải quyết bằng cách thu nhỏ mô hình chuyên gia đi nhiều, vì làm vậy sẽ đánh mất hiệu ứng truyền tải đặc trưng (transfer effects) quý báu từ việc mô hình hóa tất cả các lớp còn lại.

Thí nghiệm 3% dữ liệu giọng nói ở trên gợi ý rõ ràng rằng: nếu khởi tạo chuyên gia từ trọng số của mô hình tổng quát, ta có thể giúp nó **bảo toàn gần như trọn vẹn tri thức về các lớp ngoài chuyên môn** bằng cách huấn luyện nó đồng thời với **nhãn mềm từ mô hình tổng quát cho các lớp ngoài chuyên môn** bên cạnh nhãn cứng cho các lớp chuyên biệt.

## 7. Mối liên hệ với Hỗn hợp Chuyên gia (Relationship to Mixtures of Experts)

Việc sử dụng các mô hình chuyên gia huấn luyện trên từng tập con dữ liệu có nét tương đồng rõ nét với kiến trúc **Hỗn hợp Chuyên gia (Mixtures of Experts — MoE)** của Jacobs, Jordan, Nowlan & Hinton (1991), vốn sử dụng một **mạng cổng định tuyến (gating network)** để tính xác suất gán mỗi mẫu dữ liệu cho từng chuyên gia. Song song với việc các chuyên gia học xử lý những mẫu được giao, mạng cổng cũng học cách lựa chọn chuyên gia nào cho mẫu nào dựa trên năng lực phân biệt tương đối của các chuyên gia trên chính mẫu đó.

Sử dụng năng lực phân biệt của các chuyên gia để tự học cách phân công rõ ràng ưu việt hơn việc chỉ phân cụm thô các vector đầu vào rồi gán mỗi cụm cho một chuyên gia; nhưng nó lại khiến **quá trình huấn luyện MoE cực kỳ khó song song hóa** ở thời điểm đó vì hai nguyên nhân:

1. **Tập huấn luyện có trọng số của mỗi chuyên gia liên tục biến đổi** một cách phụ thuộc chặt chẽ vào tất cả các chuyên gia còn lại.
2. **Mạng cổng phải so sánh hiệu năng của nhiều chuyên gia khác nhau trên cùng một mẫu** để biết cách cập nhật xác suất định tuyến.

Chính những rào cản đồng bộ hóa này đã khiến Mixtures of Experts hiếm khi được ứng dụng ở đúng nơi nó lẽ ra tỏa sáng nhất: các bài toán có tập dữ liệu khổng lồ chứa nhiều miền con phân biệt rõ rệt.

Ngược lại, việc song song hóa quá trình huấn luyện nhiều mô hình chuyên gia theo cách của chúng tôi dễ dàng hơn rất nhiều: trước hết huấn luyện một mô hình tổng quát, sau đó dùng ma trận hiệp phương sai/nhầm lẫn để định nghĩa sẵn các tập con cho chuyên gia; một khi các tập con đã cố định, **mọi chuyên gia đều có thể huấn luyện độc lập song song 100%**. Khi suy luận, ta dùng dự đoán của mô hình tổng quát để xác định chỉ những chuyên gia nào liên quan và **chỉ cần chạy đúng những chuyên gia đó**.

## 8. Thảo luận (Discussion)

Chúng tôi đã chứng minh rằng chưng cất hoạt động cực kỳ hiệu quả trong việc chuyển giao tri thức từ một tổ hợp mô hình hoặc từ một mô hình đơn cỡ lớn được điều chuẩn mạnh sang một mô hình nhỏ gọn hơn. Trên tập MNIST, chưng cất hoạt động ấn tượng đến khó tin ngay cả khi tập truyền tải hoàn toàn thiếu vắng mọi ví dụ của một hoặc nhiều lớp. Đối với một mô hình âm học sâu thương mại (phiên bản của hệ thống Android Voice Search), chúng tôi chứng minh gần như toàn bộ mức cải thiện hiệu năng của tổ hợp 10 mạng nơ-ron sâu có thể được chưng cất gọn gàng vào duy nhất một mạng cùng kích thước, giúp triển khai thực tế dễ dàng hơn gấp bội.

Đối với những mạng nơ-ron siêu lớn nơi ngay cả việc huấn luyện một tổ hợp đầy đủ cũng bất khả thi, chúng tôi chỉ ra rằng hiệu năng của một mạng lớn duy nhất đã huấn luyện lâu ngày vẫn có thể được cải thiện đáng kể bằng cách học thêm hàng chục mạng chuyên gia, mỗi mạng học phân biệt các lớp trong một cụm rất dễ nhầm lẫn. Một câu hỏi mở mà chúng tôi chưa chứng minh trong công trình này là liệu có thể **chưng cất ngược tri thức từ toàn bộ các mô hình chuyên gia quay trở lại một mạng tổng quát đơn lớn duy nhất hay không**.

*(Lời cảm ơn: Nhóm tác giả cảm ơn Yangqing Jia vì hỗ trợ huấn luyện các mô hình trên ImageNet, cùng Ilya Sutskever và Yoram Singer vì những thảo luận sâu sắc.)*

---

:::modern2026 Chưng cất Tri thức LLM và Sự trỗi dậy của Sparse MoE năm 2026 | status=valid
Hơn một thập kỷ sau bài báo đặt nền móng của Hinton, Vinyals & Dean (2015), **mọi nguyên lý cốt lõi của Chưng cất Tri thức** — từ khái niệm *Dark Knowledge*, nhiệt độ softmax $T$, vai trò điều chuẩn của nhãn mềm cho tới tầm nhìn tách biệt pha huấn luyện cồng kềnh và pha triển khai gọn nhẹ — **không những giữ nguyên giá trị mà còn trở thành trụ cột bắt buộc của toàn ngành công nghiệp LLM năm 2026**, mở rộng theo ba mũi nhọn đột phá:

- **Sequence-Level KD, Reverse KL và On-Policy Distillation (`MiniLLM`, `Gemma-2/3`):**
  - Trong bài toán sinh văn bản tự hồi quy (autoregressive LLM), dùng **Forward KL** cổ điển $D_{\text{KL}}(P_{\text{teacher}} \| P_{\text{student}})$ mang tính **phủ hết mọi chế độ (mode-covering)**: nó ép một mô hình học trò nhỏ phải trải đều xác suất lên toàn bộ các khả năng mà giáo viên lớn nghĩ tới, dễ gây tăng entropy và sinh ảo giác (hallucination).
  - Các nghiên cứu hiện đại như **MiniLLM** (Gu et al., 2024) chứng minh **Reverse KL** $D_{\text{KL}}(P_{\text{student}} \| P_{\text{teacher}})$ mang tính **chọn lọc chế độ (mode-seeking)**: cho phép mô hình học trò tập trung sắc nét vào các nhánh trả lời chất lượng cao nhất của giáo viên thay vì ôm đồm vượt quá dung lượng.
  - Đặc biệt, **On-Policy Distillation** (được Google DeepMind ứng dụng thành công trên dòng **`Gemma-2` và `Gemma-3`**, cũng như `Qwen`) khắc phục triệt để sai lệch tiếp xúc (*exposure bias*): thay vì chỉ học trên văn bản tĩnh, mô hình học trò **tự sinh ra chuỗi token theo chính sách hiện tại của mình**, rồi mô hình giáo viên chấm điểm phân phối logit token-by-token ngay trên chính quỹ đạo mà học trò vừa tạo ra! Kết quả là những mô hình nhỏ như `Gemma-2 9B` hay `Gemma-3 12B/27B` đạt chất lượng tiệm cận các mô hình lớn gấp nhiều lần mà chỉ tốn chi phí suy luận tối thiểu.
- **Chưng cất Chuỗi Suy luận (Reasoning / Chain-of-Thought Distillation — DeepSeek-R1, QwQ):** Một trong những bước ngoặt lớn nhất năm 2025–2026 là sự ra đời của **Chưng cất Suy luận (Reasoning Distillation)**. Thay vì chỉ khớp phân phối logit trên đáp án cuối cùng, các mô hình suy luận khổng lồ huấn luyện bằng Học tăng cường (như **DeepSeek-R1 671B**, OpenAI `o1/o3`) sinh ra các chuỗi tư duy dài hàng nghìn token (*long Chain-of-Thought*) chứa đựng đầy đủ hành vi tự kiểm chứng, quay lui (backtracking) và phân rã bài toán. Khi chưng cất trực tiếp tập dữ liệu CoT chất lượng cao này sang các mô hình đặc cỡ nhỏ **7B / 14B / 32B** (`DeepSeek-R1-Distill-Qwen-32B`, `Llama-8B/70B`), **mô hình chưng cất 32B vượt xa hoàn toàn chính mô hình 32B đó nếu huấn luyện RL trực tiếp từ đầu** — xác nhận ở tầm vóc mới phát hiện của Hinton (2015) rằng *"học cách tổng quát hóa và suy luận từ một giáo viên lớn hiệu quả hơn nhiều so với tự mày mò từ nhãn cứng"*.
- **Hiện thực hóa Tầm nhìn Mục 7 — Kỷ nguyên Toàn thịnh của Kiến trúc `Sparse MoE`:** Trong Mục 7 (2015), Hinton et al. nhận xét rằng Mixtures of Experts rất khó song song hóa lúc huấn luyện. Chỉ hai năm sau (2017), chính Noam Shazeer, Geoffrey Hinton & Jeff Dean đã công bố *Sparsely-Gated MoE*, mở đường cho cuộc cách mạng **Sparse MoE** thống trị mọi LLM tiên phong năm 2026 (`Mixtral 8×7B/8×22B`, **`DeepSeek-V3` / `R1` 671B tổng tham số nhưng chỉ kích hoạt 37B tham số mỗi token**, `Qwen3-MoE`, `Llama-4` MoE). Nhờ **Song song hóa Chuyên gia (Expert Parallelism)** với giao tiếp `All-to-All` tốc độ cao trên NVLink/InfiniBand, thiết kế **Chuyên gia mịn (Fine-Grained Experts) + Chuyên gia dùng chung (Shared Experts)** và **Cân bằng tải không cần hàm phạt phụ (Auxiliary-Loss-Free Load Balancing)**, ngành AI năm 2026 đã giải quyết trọn vẹn bài toán mà Hinton đặt ra năm 2015 — đồng thời kết hợp cả hai thế giới: **huấn luyện một mô hình Sparse MoE khổng lồ làm Giáo viên, rồi chưng cất sang các mô hình đặc hoặc MoE gọn nhẹ cho triển khai diện rộng!**
:::
