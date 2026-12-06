# Chương 11: Tổng hợp Kiến thức — Xây dựng Bot Tự động (Autonomous Bots)

Mục tiêu cuối cùng của game hacking là tạo ra một bot tự động hoàn chỉnh, có khả năng tự chơi game liên tục hàng giờ liền. Những bot như vậy có thể tự hồi máu, uống bình hồi phục (potion), farm quái vật, nhặt chiến lợi phẩm từ xác quái (loot), di chuyển khắp bản đồ, bán đồ thu được, mua thêm vật tư tiêu hao và làm nhiều tác vụ khác. Để xây dựng được một bot mạnh mẽ ở tầm cỡ này, bạn cần kết hợp các kỹ thuật hook và đọc bộ nhớ đã học với những khái niệm nền tảng như **lý thuyết điều khiển (control theory)**, **máy trạng thái (state machines)** và **thuật toán tìm kiếm đường đi (search algorithms)** — toàn bộ sẽ được trình bày chi tiết trong chương này.

Xuyên suốt các bài học ở đây, bạn cũng sẽ tìm hiểu về những bản hack tự động phổ biến và cách chúng vận hành ở tầng kiến trúc cao. Sau khi nắm vững phần lý thuyết và mã nguồn đứng sau các bản hack tự động, tôi sẽ giới thiệu góc nhìn tổng quan về hai loại bot tiêu biểu dựa trên nền tảng mã nguồn này: **cavebot** — loại bot có khả năng tự khám phá hang động và mang chiến lợi phẩm về, và **warbot** — loại bot trực tiếp giao tranh với kẻ địch thay cho bạn. Khi kết thúc chương này, bạn sẽ sẵn sàng mở bộ công cụ, khởi động môi trường phát triển và bắt tay vào tạo ra những con bot thực sự ấn tượng.

---

## Lý thuyết Điều khiển và Game Hacking

**Lý thuyết điều khiển (Control theory)** là một nhánh kỹ thuật cung cấp phương pháp điều chỉnh hành vi của các hệ thống động (dynamic systems). Lý thuyết điều khiển xác định trạng thái hiện tại của hệ thống thông qua các **cảm biến (sensors)**, sau đó một **bộ điều khiển (controller)** sẽ quyết định tập hợp các hành động cần thiết để đưa hệ thống từ trạng thái hiện tại về một trạng thái mong muốn khác. Sau khi bộ điều khiển thực thi hành động đầu tiên trong tập hợp đó, toàn bộ quy trình — được gọi là **vòng lặp phản hồi (feedback loop)** — sẽ lặp lại (xem **Hình 11-1**).

![Hình 11-1: Vòng lặp phản hồi trong lý thuyết điều khiển](./assets/figures/fig-11-1.png)

Hãy áp dụng vòng lặp phản hồi này vào bài toán game hacking. Để tự động hóa lối chơi bên trong một tựa game (**hệ thống — system**), bot sẽ triển khai các thuật toán (**bộ điều khiển — controller**) hiểu được cách chơi game trong mọi trạng thái quan sát được từ việc đọc bộ nhớ, hook mạng, v.v. (**cảm biến — sensors**). Bộ điều khiển thường nhận thêm một số cấu hình đầu vào từ con người, chẳng hạn như lộ trình cần di chuyển, danh sách quái cần tấn công và vật phẩm cần nhặt. Do đó, để đạt được trạng thái mong muốn, bộ điều khiển phải thực hiện một tập con các thao tác điều khiển khả thi dựa trên trạng thái hiện tại.

Ví dụ: nếu trên màn hình không có quái vật nào và cũng không có xác quái nào để loot, trạng thái mong muốn có thể là đưa nhân vật đi tới vị trí tiếp theo (gọi là **waypoint**) trên lộ trình định sẵn. Trong trường hợp này, bộ điều khiển sẽ di chuyển nhân vật tiến thêm một bước gần hơn tới waypoint ở mỗi vòng lặp. Nếu nhân vật chạm trán một con quái, bộ điều khiển có thể quyết định tấn công nó ở khung hình đầu tiên, rồi ở các khung hình tiếp theo luân phiên giữa việc chạy lùi giữ khoảng cách (gọi là **thả diều — kiting**) và tung phép vào mục tiêu. Khi con quái bị tiêu diệt, bộ điều khiển thực thi chuỗi hành động nhặt đồ trên xác quái rồi tiếp tục tiến tới waypoint kế tiếp.

Nhìn vào ví dụ về cách một vòng lặp phản hồi vận hành như trên, có thể bạn sẽ thấy việc lập trình một hệ thống như vậy khá choáng ngợp. May mắn thay, có một vài mẫu thiết kế (design patterns) giúp công việc này trở nên đơn giản hơn rất nhiều so với vẻ ngoài của nó.

:::concept Giải nghĩa Kỹ thuật: Vòng lặp Phản hồi Khép kín (Closed-loop Feedback) trong Lý thuyết Điều khiển & Bộ điều khiển PID
Trong kỹ thuật điều khiển, sự khác biệt cốt lõi giữa hệ thống không đáng tin cậy và một bot tự động bền bỉ nằm ở kiến trúc **vòng lặp phản hồi khép kín (closed-loop feedback)**:

1. **Điều khiển vòng hở (Open-loop) vs. Vòng kín (Closed-loop):**
   - **Vòng hở** chỉ phát lệnh mù quáng (ví dụ: gửi chuỗi phím bấm macro *"đi thẳng 3 giây, bấm phím 1 hai lần"*). Nếu nhân vật bị kẹt tường, bị choáng (stun) hoặc trễ mạng (lag), toàn bộ kịch bản phía sau sẽ trật khớp hoàn toàn.
   - **Vòng kín** liên tục đo đầu ra thực tế của hệ thống qua cảm biến (đọc tọa độ $(x, y, z)$, HP, trạng thái debuff, vị trí thực thể trong RAM), tính toán **sai số (error)** $e(t) = r(t) - y(t)$ giữa trạng thái mục tiêu $r(t)$ và trạng thái đo được $y(t)$, rồi mới phát tín hiệu hiệu chỉnh qua **bộ chấp hành (actuators)**.

2. **Liên hệ với Bộ điều khiển PID (Proportional–Integral–Derivative):**
   Với các tác vụ điều khiển rời rạc theo lượt/trạng thái (uống bình máu, mở xác quái), bộ điều khiển dạng logic/FSM là đủ. Nhưng với các tác vụ điều khiển liên tục trong không gian 2D/3D (như xoay tâm ngắm mượt mà — *smooth aimbot*, giữ cự ly thả diều ổn định, hoặc lái xe trong game mô phỏng), kỹ thuật kinh điển là **PID**:
   $$u(t) = K_p e(t) + K_i \int_0^t e(\tau)\,d\tau + K_d \frac{de(t)}{dt}$$
   - **Thành phần Tỉ lệ ($K_p$):** Đưa ra lực chỉnh tỉ lệ thuận với khoảng cách sai số hiện tại (tâm ngắm càng xa mục tiêu, tốc độ xoay chuột càng nhanh).
   - **Thành phần Tích phân ($K_i$):** Triệt tiêu sai số xác lập (steady-state error) kéo dài (ví dụ: khi mục tiêu di chuyển đều làm tâm ngắm luôn bị tụt lại một đoạn cố định).
   - **Thành phần Vi phân ($K_d$):** Giảm chấn (damping) dựa trên tốc độ thay đổi sai số, ngăn hiện tượng vọt lố (overshoot) khiến tâm ngắm bị rung lắc qua lại quanh đầu đối thủ.
:::

---

## Máy Trạng thái (State Machines)

**Máy trạng thái (State machines)** là những mô hình toán học của tính toán dùng để mô tả cách một hệ thống hành xử dựa trên dữ liệu đầu vào. **Hình 11-2** minh họa một máy trạng thái đơn giản đọc vào một danh sách các chữ số nhị phân. Máy bắt đầu ở trạng thái khởi tạo `S1`. Khi duyệt qua từng chữ số trong chuỗi đầu vào, nó chuyển đổi trạng thái tương ứng. Trong ví dụ này, các trạng thái `S1` và `S2` lặp lại chính mình khi gặp số `1` và kích hoạt lẫn nhau khi gặp số `0`. Chẳng hạn, với chuỗi chữ số nhị phân `11000111`, trình tự chuyển trạng thái sẽ là `S1`, `S1`, `S2`, `S1`, `S2`, `S2`, `S2`, và cuối cùng là `S2`.

![Hình 11-2: Một máy trạng thái đơn giản](./assets/figures/fig-11-2.png)

Chỉ cần biến tấu nhẹ so với lý thuyết máy trạng thái cổ điển, một máy trạng thái hoàn toàn có thể đóng vai trò làm **bộ điều khiển** trong vòng lặp phản hồi của lý thuyết điều khiển. Phiên bản máy trạng thái được tinh chỉnh này bao gồm một danh sách các trạng thái, các điều kiện biểu thị từng trạng thái, và các hành động cần thực hiện để đạt được từng trạng thái đó.

### Máy Trạng thái và Game Hacking

Một máy trạng thái dùng trong game hacking không chỉ phải duy trì trạng thái nội tại mà còn phải phản hồi (hay tác động — *actuate*) lên môi trường game dựa trên trạng thái đó. Trạng thái tổng thể của game có thể thay đổi do hành động tác động từ bot của bạn, do hành vi của những người chơi khác, và do vô số biến cố khó lường trong thế giới game. Vì lý do đó, việc cố gắng duyệt tuần tự một máy trạng thái cố định dựa trên môi trường quan sát được là điều vô vọng; gần như không thể thiết kế nổi một tập hợp các bước chuyển tiếp cho từng trạng thái để bao phủ mọi quan sát có thể phát sinh giữa hai vòng lặp. Sẽ hợp lý hơn nhiều nếu máy trạng thái đánh giá lại môi trường game như một trang giấy trắng ở mỗi lần kiểm tra đầu vào. Để làm được điều này, máy trạng thái phải tận dụng chính môi trường game làm cơ chế chuyển tiếp giữa các trạng thái — tức là tác động của máy lên môi trường game phải tạo ra hiệu ứng đủ rõ rệt để kích hoạt một trạng thái mới ở những vòng lặp tiếp theo. Về mặt lý thuyết, vẫn có thể thiết kế máy trạng thái cổ điển hoạt động theo cách này, nhưng ở đây chúng ta sẽ "làm phẳng" (flatten) chúng và sử dụng theo một cách đơn giản hơn nhiều mà vẫn cực kỳ mạnh mẽ.

Nếu bạn đã quen thuộc với máy trạng thái cổ điển, cách tiếp cận này ban đầu có thể hơi trái trực giác; nhưng trong các phần tiếp theo, bạn sẽ thấy cách máy trạng thái được biến đổi và ghép nối với lý thuyết điều khiển để đạt được chính xác thứ chúng ta cần.

Điểm khác biệt lớn nhất là: thay vì một trạng thái đơn thuần kích hoạt trạng thái khác, đối với mỗi trạng thái trong máy trạng thái tự động hóa game, bot sẽ thực thi các hành động trong game làm thay đổi trạng thái tổng thể của trò chơi, và từ đó làm thay đổi trạng thái được phát hiện ở lần lặp kế tiếp của vòng lặp phản hồi. Trong mã nguồn, một đối tượng đại diện cho một trạng thái của máy này có thể trông như sau:

```cpp
class StateDefinition {
public:
    StateDefinition(){}
    ~StateDefinition(){}
    bool condition();
    void reach();
};
```

Bạn có thể gom các đối tượng `StateDefinition` thành một máy trạng thái bằng một khai báo `std::vector` đơn giản như sau:

```cpp
std::vector<StateDefinition> stateMachine;
```

Và thế là xong — bạn đã có bộ khung của một máy trạng thái, sẵn sàng tiếp nhận bất kỳ đối tượng `StateDefinition` nào bạn tạo ra. Khi kết hợp với một vòng lặp phản hồi, máy trạng thái này có thể định nghĩa toàn bộ luồng tự động hóa.

Trước tiên, bạn tạo một danh sách các định nghĩa mô hình hóa hành vi mong muốn của bot, sắp xếp trong vector theo **thứ tự mức độ ưu tiên (importance)**. Mỗi đối tượng `StateDefinition` có thể sử dụng thông tin từ các cảm biến làm đầu vào, truyền dữ liệu đó vào hàm `condition()` để xác định xem trạng thái này đã thỏa mãn hay cần kích hoạt hành động. Sau đó, bạn tạo một bộ điều khiển duyệt qua danh sách các trạng thái và gọi hàm `reach()` của trạng thái đầu tiên có hàm `condition()` trả về `false`. Cuối cùng, bạn bọc bộ điều khiển này trong một vòng lặp phản hồi. Nếu bạn chưa hình dung ra vòng lặp phản hồi này chạy thế nào, đừng lo; tôi sẽ trình bày cách viết mã ngay bây giờ.

:::note Ghi chú từ tác giả
Bạn có thể hình dung biểu thức trong hàm `condition()` như một **điều kiện tiên quyết (requirement)** để máy được phép đi tiếp sang trạng thái kế tiếp. Nếu biểu thức trả về `true`, điều đó có nghĩa trạng thái này đã thỏa mãn và không cần tác động (actuation) nào trước khi đánh giá trạng thái tiếp theo trong danh sách và tiếp tục vòng lặp. Nếu biểu thức trả về `false`, điều đó có nghĩa một bộ chấp hành (actuator) nào đó bắt buộc phải hoạt động trước khi quá trình chuyển tiếp có thể diễn ra.
:::

Bạn sẽ tìm thấy toàn bộ mã nguồn ví dụ cho phần tiếp theo và mục *"Hiệu chỉnh Sai số (Error Correction)"* trong thư mục `GameHackingExamples/Chapter11_StateMachines` thuộc bộ tệp mã nguồn của cuốn sách. Các dự án đi kèm có thể biên dịch bằng Visual Studio 2010, nhưng chúng cũng hoạt động tốt với bất kỳ trình biên dịch C++ nào khác. Hãy tải xuống tại `https://www.nostarch.com/gamehacking/` và biên dịch nếu bạn muốn thực hành song song.

:::concept Giải nghĩa Kỹ thuật: Máy Trạng thái Hữu hạn (FSM) & Thiết kế Chuyển trạng thái Tránh kẹt (Deadlock / Oscillation)
Kiến trúc "danh sách trạng thái phẳng xếp theo độ ưu tiên" mà tác giả trình bày thực chất là biến thể thực dụng của **Kiến trúc Phủ quyết (Subsumption Architecture)** trong robot học và **Priority-based Reactive FSM**:

1. **Vì sao FSM cổ điển (Graph-based FSM) dễ hỏng trong Game Bot?**
   Trong FSM cổ điển ($Q, \Sigma, \delta, q_0$), lập trình viên phải định nghĩa rõ các cung chuyển tiếp $\delta(q_i, \text{event}) \to q_j$. Trong game online, nếu bot đang ở trạng thái `Attacking` nhưng bất ngờ bị dịch chuyển (teleported), bị kéo vào góc lag, hoặc quái bị người chơi khác kết liễu mất, các cung chuyển tiếp cứng rất dễ rơi vào một **trạng thái mồ côi** không có lối thoát. Cách đánh giá lại từ đầu danh sách ưu tiên ở mỗi tick (**Stateless Re-evaluation over Game State**) đảm bảo trạng thái sinh tồn cao nhất (như hồi máu) luôn thắng thế tức thì.

2. **Hai lỗi kinh điển cần phòng tránh khi thiết kế `condition()` & `reach()`:**
   - **Dao động lật trạng thái (State Oscillation / Thrashing):** Ví dụ: bot đứng ở ngưỡng 50% máu, hoặc đứng ngay rìa tầm đánh của quái. Một tick nó bước lại gần để đánh, tick sau thấy quá gần liền bước lùi để thả diều, cứ thế giật cục tại chỗ không đánh được phát nào. **Cách xử lý:** Dùng **độ trễ (Hysteresis / Schmitt Trigger)** — ví dụ chỉ bắt đầu lùi khi khoảng cách $< d_{\min}$ và chỉ ngừng lùi khi khoảng cách $> d_{\min} + \Delta d$ — hoặc gắn bộ đếm thời gian hồi tối thiểu (cooldown/lock timer).
   - **Treo cứng (Deadlock / Starvation):** Một trạng thái ưu tiên cao có `condition()` luôn trả về `false` nhưng hành động `reach()` lại thất bại âm thầm (ví dụ: cố mở một xác quái nằm sau bức tường không với tới được, hoặc cố đi tới waypoint bị kẹt vật cản). Vì vòng lặp luôn `break` ngay khi gọi `reach()`, mọi trạng thái phía dưới (kể cả hồi máu nếu xếp sai thứ tự, hoặc `Advance waypoint`) sẽ bị đói tài nguyên (starvation). **Cách xử lý:** Luôn đặt các trạng thái sinh tồn lên đầu, trang bị **timeout/retry counter** cho các hành động tương tác mục tiêu, và thêm trạng thái thoát kẹt (như `Advance waypoint` hoặc blacklist mục tiêu không thể tiếp cận).
:::

---

## Kết hợp Lý thuyết Điều khiển và Máy Trạng thái

Để gắn kết các trạng thái với một vòng lặp phản hồi, trước hết bạn phải cung cấp cho mỗi đối tượng `StateDefinition` một cách thức tổng quát để truy cập vào các cảm biến (sensors) và bộ chấp hành (actuators) mà bạn đã xây dựng. Lớp `StateDefinition` lúc này trở thành:

```cpp
class StateDefinition {
public:
    StateDefinition(){}
    ~StateDefinition(){}
    bool condition(GameSensors* sensors);
    void reach(GameSensors* sensors, GameActuators* actuators);
};
```

Thay đổi này đơn giản là chỉnh sửa các hàm `condition()` và `reach()` để chúng nhận vào thực thể của hai lớp `GameSensors` và `GameActuators` làm tham số. `GameSensors` và `GameActuators` là hai lớp do bạn tự định nghĩa: `GameSensors` chứa kết quả từ việc đọc bộ nhớ, hook mạng và các nguồn dữ liệu khác mà bot chặn bắt được từ game; trong khi `GameActuators` là tập hợp các hàm tác nhân (actor functions) có khả năng thực hiện hành động bên trong game.

Tiếp theo, bạn cần một cách tổng quát để định nghĩa từng trạng thái riêng lẻ. Bạn có thể trừu tượng hóa định nghĩa của mỗi trạng thái thành một lớp con kế thừa `StateDefinition` và cài đặt `condition()` cùng `reach()` dưới dạng hàm ảo (`virtual`). Hoặc, nếu mã nguồn cần gọn gàng trong một không gian hẹp (như trang sách chẳng hạn, nháy mắt), bạn có thể giữ nguyên một lớp duy nhất để biểu diễn mọi định nghĩa và dùng `std::function` để gán phần cài đặt của `condition()` và `reach()` từ bên ngoài lớp.

Theo phương pháp thay thế đó, phiên bản cuối cùng của `StateDefinition` sẽ trông như sau:

```cpp
class StateDefinition {
public:
    StateDefinition(){}
    ~StateDefinition(){}
    std::function<bool(GameSensors*)> condition;
    std::function<void(GameSensors*, GameActuators*)> reach;
};
```

Với phiên bản này của lớp `StateDefinition`, bạn có thể định nghĩa một trạng thái mới bằng cách khởi tạo một thực thể của lớp rồi gán `condition` và `reach` bằng các hàm (hoặc lambda) tương ứng với hành vi mong muốn.

### Máy Trạng thái Hồi máu Cơ bản (A Basic Healer State Machine)

Bước tiếp theo là định nghĩa hành vi thực tế cho bot. Để đoạn mã ví dụ giữ được sự đơn giản, giả sử bạn đang lập trình một **bộ hồi máu tự động (automatic healer)**. Bộ hồi máu này có hai phương thức hồi máu: dùng **hồi máu mạnh (strong healing)** nếu máu nhân vật ở mức từ 50% trở xuống, và dùng **hồi máu nhẹ (weak healing)** nếu máu nhân vật nằm trong khoảng từ 51% đến 70%.

Một máy trạng thái biểu diễn hành vi này cần hai trạng thái: một cho hồi máu mạnh và một cho hồi máu nhẹ. Để bắt đầu, bạn khai báo máy trạng thái là một vector gồm hai đối tượng `StateDefinition`:

```cpp
std::vector<StateDefinition> stateMachine(2);
```

Đoạn mã trên tạo ra một máy trạng thái tên là `stateMachine` và khởi tạo nó với hai đối tượng `StateDefinition` rỗng. Tiếp theo, bạn định nghĩa các hàm `condition` và `reach` cho những trạng thái này. Trạng thái hồi máu mạnh là quan trọng nhất vì nó giữ cho nhân vật không bị chết, nên nó phải đứng đầu tiên trong vector, như minh họa trong **Listing 11-1**.

```cpp
auto curDef = stateMachine.begin();
curDef->condition = [](GameSensors* sensors) {
    return sensors->getHealthPercent() > 50; // (1)
};
curDef->reach = [](GameSensors* sensors, GameActuators* actuators) {
    actuators->strongHeal(); // (2)
};
```
*Listing 11-1: Mã nguồn cho trạng thái hồi máu mạnh*

Đoạn mã này trước tiên tạo một iterator tên `curDef` trỏ tới đối tượng `StateDefinition` đầu tiên trong vector `stateMachine`. Hàm `condition` của đối tượng sau đó được định nghĩa ở `(1)`; nói bằng ngôn ngữ tự nhiên, định nghĩa này có nghĩa là: *"Trạng thái được thỏa mãn nếu phần trăm máu của người chơi lớn hơn 50."* Nếu trạng thái chưa được thỏa mãn (tức trả về `false`), hàm `reach` của đối tượng sẽ gọi hàm tác nhân `strongHeal()` ở `(2)` để thực hiện hồi máu mạnh.

Sau khi đã định nghĩa trạng thái hồi máu mạnh, tiếp theo bạn định nghĩa trạng thái hồi máu nhẹ như trong **Listing 11-2**.

```cpp
curDef++;
curDef->condition = [](GameSensors* sensors) {
    return sensors->getHealthPercent() > 70; // (1)
};
curDef->reach = [](GameSensors* sensors, GameActuators* actuators) {
    actuators->weakHeal(); // (2)
};
```
*Listing 11-2: Mã nguồn cho trạng thái hồi máu nhẹ*

Sau khi tăng `curDef` để trỏ tới đối tượng `StateDefinition` thứ hai trong vector `stateMachine`, đoạn mã định nghĩa hàm `condition` ở `(1)` là: *"Trạng thái được thỏa mãn nếu phần trăm máu của người chơi lớn hơn 70."* Nó cũng định nghĩa hàm `reach` là lời gọi `actuators->weakHeal()` ở `(2)`.

Một khi đã hoàn tất định nghĩa máy trạng thái, bạn phải triển khai **bộ điều khiển (controller)**. Vì bản thân logic hành vi của bộ điều khiển đã nằm gọn bên trong máy trạng thái, bạn chỉ cần thêm một vòng lặp đơn giản để hoàn tất nó:

```cpp
for (auto state = stateMachine.begin(); state != stateMachine.end(); state++) {
    if (!state->condition(&sensors)) { // (1)
        state->reach(&sensors, &actuators);
        break;
    }
}
```

Vòng lặp điều khiển này duyệt qua máy trạng thái, thực thi hàm `reach` của trạng thái đầu tiên có hàm `condition` trả về `false` ở `(1)`, và thoát khỏi vòng lặp (`break`) ngay khi có bất kỳ hàm `reach` nào được gọi. Bước cuối cùng là triển khai vòng lặp phản hồi và đặt vòng lặp điều khiển vào bên trong nó, như minh họa ở **Listing 11-3**.

```cpp
while (true) {
    for (auto state = stateMachine.begin();
         state != stateMachine.end();
         state++) {
        if (!state->condition(&sensors)) {
            state->reach(&sensors, &actuators);
            break;
        }
    }
    Sleep(FEEDBACK_LOOP_TIMEOUT);
}
```
*Listing 11-3: Máy trạng thái hồi máu và vòng lặp phản hồi hoàn chỉnh*

*(Lưu ý kỹ thuật nhỏ: Trong bản in gốc của sách, đoạn Listing 11-3 bị thiếu một dấu ngoặc nhọn đóng `}` cho vòng lặp `for` ngay trước lệnh `Sleep`; bản mã phía trên đã bổ sung đúng cặp ngoặc đóng để có thể biên dịch chuẩn xác).*

Vòng lặp này liên tục thực thi vòng lặp điều khiển và tạm ngủ trong `FEEDBACK_LOOP_TIMEOUT` mili-giây giữa mỗi lần chạy. Lệnh gọi `Sleep()` cho phép máy chủ game kịp nhận và xử lý bất kỳ tác động nào từ lượt lặp trước, đồng thời cho phép game client nhận được kết quả phản hồi từ máy chủ trước khi thực thi vòng lặp điều khiển tiếp theo.

Nếu bạn vẫn còn hơi băn khoăn về cách đoạn mã lặp vô tận trong **Listing 11-3** hoạt động, hãy xem **Hình 11-3**, lưu đồ minh họa luồng chạy của nó. Đầu tiên, chương trình kiểm tra xem điều kiện hồi máu mạnh có đúng (`True`) hay không; nếu đúng, điều kiện hồi máu nhẹ sẽ được kiểm tra tiếp. Nếu điều kiện hồi máu mạnh là sai (`False`), nghĩa là máu nhân vật đang ở mức từ 50% trở xuống, do đó phương thức hồi máu mạnh sẽ được gọi. Nếu kiểm tra điều kiện hồi máu nhẹ là sai (`False`), nghĩa là máu nhân vật đang nằm giữa 51% và 70%, nên phương thức hồi máu nhẹ được thực thi.

![Hình 11-3: Lưu đồ máy trạng thái hồi máu và vòng lặp phản hồi](./assets/figures/fig-11-3.png)

Sau khi gọi một trong hai phương thức, máy sẽ chuyển sang trạng thái ngủ (`Sleep()`). Nếu cả hai phép kiểm tra điều kiện đều trả về đúng, người chơi không cần hồi máu. Máy không làm gì để thay đổi trạng thái mà đi ngủ trước khi quay lại từ đầu vòng lặp `while`.

### Một Máy Trạng thái Giả định Phức tạp (A Complex Hypothetical State Machine)

Hành vi được triển khai trong máy trạng thái hồi máu ở trên khá đơn giản, nên việc đóng gói nó vào cấu trúc điều khiển kiểu này thoạt nhìn có vẻ hơi "dao mổ trâu giết gà", nhưng kiến trúc này phát huy sức mạnh cực lớn khi bạn muốn mở rộng bộ điều khiển. Chẳng hạn, nếu bạn muốn kết hợp máy trạng thái hồi máu với hành vi *"di chuyển, tấn công, nhặt đồ"* mà tôi đã nhắc đến trong phần *"Lý thuyết Điều khiển và Game Hacking"*, cấu trúc điều khiển sẽ phức tạp hơn nhiều. Hãy cùng xem ở mức tổng quan các trạng thái bạn sẽ cần:

- **Strong healing (Hồi máu mạnh):** Điều kiện thỏa mãn nếu máu trên 50%. Đạt được (`Reach`) bằng cách thi triển phép hồi máu mạnh.
- **Weak healing (Hồi máu nhẹ):** Điều kiện thỏa mãn nếu máu trên 70%. Đạt được bằng cách thi triển phép hồi máu nhẹ.
- **Attack spell (Tung chiêu tấn công):** Điều kiện thỏa mãn nếu không có mục tiêu khả dụng hoặc phép tấn công đang trong thời gian hồi chiêu (cooldown). Đạt được bằng cách tung phép tấn công vào mục tiêu.
- **Kite monster (Thả diều quái vật):** Điều kiện thỏa mãn nếu không có mục tiêu hoặc khoảng cách tới mục tiêu đã đủ an toàn. (Định nghĩa thế nào là *"đủ an toàn"* phụ thuộc vào cự ly bạn muốn giữ với kẻ địch khi thả diều). Đạt được bằng cách lùi một bước ra xa mục tiêu.
- **Target monster (Chọn mục tiêu quái):** Điều kiện thỏa mãn nếu không có sinh vật nào để tấn công. Đạt được bằng cách bắt đầu tấn công một sinh vật.
- **Loot item (Nhặt vật phẩm):** Điều kiện thỏa mãn nếu không có xác quái nào đang mở hoặc xác quái đang mở không còn gì để nhặt. Đạt được bằng cách lấy một vật phẩm từ xác quái đang mở.
- **Approach corpse (Tiếp cận xác quái):** Điều kiện thỏa mãn nếu không có xác quái nào cần mở hoặc đã đứng sát cạnh một xác quái. Đạt được bằng cách bước một bước về phía xác quái sắp mở.
- **Open corpse (Mở xác quái):** Điều kiện thỏa mãn nếu nhân vật không đứng cạnh một xác quái có thể mở. Đạt được bằng cách mở xác quái nằm kề bên.
- **Follow path (Bám theo lộ trình):** Điều kiện thỏa mãn nếu nhân vật không thể di chuyển tới waypoint hiện tại hoặc đang đứng ngay trên waypoint hiện tại. Đạt được bằng cách bước một bước về phía waypoint hiện tại.
- **Advance waypoint (Chuyển sang waypoint kế tiếp):** Điều kiện thỏa mãn nếu không còn waypoint nào trong danh sách để đi tiếp. Đạt được bằng cách cập nhật waypoint hiện tại sang waypoint tiếp theo trong danh sách. Nếu nhân vật không thể đi tới waypoint hiện tại vì lý do nào đó (chẳng hạn bị kẹt), trạng thái *Advance waypoint* giúp bot thoát khỏi tình trạng kẹt cứng tại chỗ. Nếu nhân vật đã tới được waypoint hiện tại, *Advance waypoint* chọn waypoint kế tiếp để mọi thứ tiếp tục vận hành trôi chảy.

Máy trạng thái này phức tạp hơn hẳn so với máy trạng thái chỉ hồi máu. Nếu tôi vẽ sơ đồ cho máy trạng thái này, biểu đồ sẽ có tới 23 đối tượng với các mũi tên chạy qua 33 đường điều khiển. Hãy so sánh con số đó với **Hình 11-3**, vốn chỉ có 7 đối tượng và 9 đường điều khiển.

Bạn có thể lập trình hành vi hồi máu đơn thuần mà không cần đến máy trạng thái hay vòng lặp phản hồi, nhưng tôi không thể tưởng tượng nổi làm sao viết gọn gàng một con bot đầy đủ như trên theo cách thủ công đó. Mỗi trạng thái trong số 10 trạng thái này không chỉ phụ thuộc vào điều kiện của chính nó mà còn phụ thuộc vào điều kiện của mọi trạng thái đứng trước nó. Hơn nữa, việc viết cứng (hardcode) toàn bộ logic sẽ đòi hỏi hàng tá câu lệnh `if()` lồng nhau hoặc một chuỗi dài câu lệnh `if()/return()` xếp chồng lên nhau — và dù theo cách nào, nó cũng chỉ hành xử hệt như máy trạng thái nhưng lại **không hề có tính linh hoạt tại thời điểm chạy (runtime flexibility)**.

Tính linh hoạt lúc chạy đề cập đến khả năng tự biến đổi của máy trạng thái. Khác với các câu lệnh kiểm tra điều kiện viết cứng, các định nghĩa trạng thái trong máy trạng thái có thể được di chuyển vị trí, gỡ bỏ và bổ sung một cách linh động. Phương pháp máy trạng thái cho phép bạn "cắm và chạy" (plug and play) các hành vi và tính năng khác nhau tùy theo thiết lập của người dùng.

Để đưa khái niệm này tiến thêm một bước nữa, bạn có thể phơi bày (expose) các cảm biến (`sensors`) và bộ chấp hành (`actuators`) của mình sang một môi trường **Lua**, tạo ra các hàm Lua có khả năng thêm và xóa trạng thái khỏi máy trạng thái, đồng thời chỉnh sửa `StateDefinition` để hàm `condition()` và `reach()` có thể gọi trực tiếp các hàm Lua do môi trường Lua cung cấp. Viết hệ thống điều khiển theo cách này cho phép bạn viết phần lõi hiệu năng cao của bot (hook, đọc bộ nhớ, tác động điều khiển) bằng C++, trong khi vẫn mở ra Lua (một ngôn ngữ động bậc cao) phục vụ lập trình kịch bản tự động hóa.

:::note Ghi chú từ tác giả
Bạn có thể nhúng Lua vào chương trình của riêng mình chỉ bằng cách include vài tệp header và liên kết (link) với thư viện Lua. Quy trình này không khó, nhưng nằm ngoài phạm vi cuốn sách này, vì vậy tôi khuyến khích bạn tham khảo Chương 24 của cuốn *Programming in Lua* do Roberto Ierusalimschy viết (`http://www.lua.org/pil/24.html`) để biết thêm chi tiết.
:::

---

### Hiệu chỉnh Sai số (Error Correction)

Một mảnh ghép khác của lý thuyết điều khiển rất hữu ích cho game hacking là **hiệu chỉnh sai số (error correction)**. Cơ chế hiệu chỉnh sai số trong bộ điều khiển sẽ quan sát kết quả thực tế của hành động tác động, so sánh kết quả đó với kỳ vọng ban đầu, rồi điều chỉnh các phép tính trong tương lai để đưa các kết quả sau sát với mức kỳ vọng hơn. Hiệu chỉnh sai số đặc biệt đắc lực khi bạn làm việc với các **hệ thống ngẫu nhiên (stochastic systems)** — nơi đầu ra sinh ra từ một đầu vào cho trước không thể dự đoán chính xác tuyệt đối.

Xét trên tổng thể, game là những hệ thống mang tính ngẫu nhiên; nhưng may mắn cho các game hacker là kết quả của phần lớn hành động lại mang tính **tất định (deterministic)**. Lấy bộ điều khiển hồi máu làm ví dụ. Trong hầu hết các game, bạn có thể tính toán chính xác một phép hồi máu hồi lại bao nhiêu HP, và từ đó biết chính xác thời điểm cần bơm máu. Nhưng hãy tưởng tượng bạn đang viết một bot hồi máu cho số ít tình huống không thể tính trước lượng máu hồi được — ví dụ, bot được kỳ vọng chạy trên nhiều nhân vật ở đủ mọi cấp độ khác nhau mà không cần người dùng phải nhập thông số thủ công.

Cơ chế hiệu chỉnh sai số có thể giúp bot tự học cách hồi máu tối ưu nhất cho nhân vật. Trong kịch bản này, có hai cách để bạn cài đặt hiệu chỉnh sai số, tùy thuộc vào cách cơ chế hồi máu trong game vận hành.

#### Điều chỉnh theo Tỷ lệ Cố định (Adjusting for a Constant Ratio)

Nếu phép hồi máu luôn hồi theo một tỷ lệ phần trăm máu cố định, bạn chỉ cần tinh chỉnh bộ điều khiển ngay sau lần hồi máu đầu tiên. Giả sử cảm biến của bạn phát hiện được lượng máu vừa được hồi, việc này chỉ tốn thêm vài dòng mã. Bạn có thể dễ dàng sửa đổi trạng thái hồi máu nhẹ trong **Listing 11-2** thành như sau:

```cpp
curDef->condition = [](GameSensors* sensors) -> bool {
    static float healAt = 70;
    static bool hasLearned = false;
    if (!hasLearned && sensors->detectedWeakHeal()) {
        hasLearned = true;
        healAt = 100 - sensors->getWeakHealIncrease();
    }
    return sensors->getHealthPercent() > healAt;
};
```

Thay vì viết cứng con số `70` làm ngưỡng kích hoạt hồi máu nhẹ, đoạn mã này chuyển ngưỡng đó vào một biến tĩnh (`static`) tên là `healAt`. Nó cũng bổ sung một biến tĩnh khác tên là `hasLearned` để ghi nhớ việc "học" đã hoàn tất hay chưa.

Ở mỗi lần gọi hàm `condition()` này, đoạn mã kiểm tra hai điều kiện: biến `hasLearned` vẫn là `false` và cảm biến vừa phát hiện một sự kiện hồi máu nhẹ. Khi phép kiểm tra này đạt, mã gán `hasLearned = true` và cập nhật `healAt` về đúng ngưỡng phần trăm hoàn hảo; nghĩa là nếu phép hồi máu nhẹ của bạn hồi được 20% lượng máu tối đa, `healAt` sẽ được đặt lại thành 80% thay vì 70%, nhờ vậy mỗi lần hồi máu đều đưa nhân vật quay trở về trọn vẹn 100% máu.

#### Triển khai Hiệu chỉnh Sai số Thích nghi (Implementing Adaptable Error Correction)

Nhưng chuyện gì xảy ra nếu sức mạnh hồi máu của bạn tăng dần theo thời gian? Nếu nhân vật lên cấp (level up), cộng điểm kỹ năng hoặc tăng lượng máu tối đa, tỷ lệ máu mà phép đó hồi được có thể thay đổi theo. Chẳng hạn, nếu bạn bật bot trên một nhân vật cấp 10 và để nó treo máy chạy liên tục cho đến khi nhân vật đạt cấp 40, mã hồi máu của bạn buộc phải thích nghi. Một nhân vật cấp 40 mà vẫn hồi máu theo thông số từ hồi cấp 10 sẽ hoặc là hồi thừa máu một cách lãng phí (overheal), hoặc là chết rất nhanh trước các quái vật cùng cấp 40.

Để xử lý tình huống này, bot cần liên tục cập nhật ngưỡng hồi máu để phản ánh lượng hồi máu thực tế quan sát được. **Listing 11-4** cho thấy cách bạn sửa đổi hàm điều kiện hồi máu mạnh trong **Listing 11-1** để làm điều này.

```cpp
curDef->condition = [](GameSensors* sensors) -> bool {
    static float healAt = 50;
    if (sensors->detectedStrongHeal()) { // (1)
        auto newHealAt = 100 - sensors->getStrongHealIncrease();
        healAt = (healAt + newHealAt) / 2.00f; // (2)
        sensors->clearStrongHealInfo(); // (3)
    }
    return sensors->getHealthPercent() > healAt;
};
```
*Listing 11-4: Tinh chỉnh mã điều kiện hồi máu mạnh để tự thích nghi*

Tương tự như hàm hồi máu nhẹ đã sửa ở trên, ngưỡng hồi máu được đưa vào biến tĩnh `healAt`, nhưng lần này logic có chút khác biệt. Vì việc học phải diễn ra liên tục, không cần biến `hasLearned` để đánh dấu bot đã học xong năng lực hồi máu thật hay chưa. Thay vào đó, mã chỉ kiểm tra xem cảm biến có ghi nhận sự kiện hồi máu mạnh nào kể từ lần gọi trước hay không ở `(1)`. Nếu có, mã thay thế `healAt` bằng giá trị trung bình giữa `healAt` cũ và `newHealAt` ở `(2)`, đồng thời gọi hàm xóa thông tin về lần hồi máu mạnh đó trong cảm biến ở `(3)`.

Việc xóa dữ liệu cảm biến là cực kỳ quan trọng, vì nó ngăn đoạn mã liên tục cập nhật `healAt` dựa lặp đi lặp lại trên phản hồi của cùng một lần thi triển phép hồi máu mạnh. Cũng hãy chú ý rằng hàm này không nhảy ngay `healAt` tới giá trị mới mà trượt dần (*slide*) nó về phía giá trị tối ưu quan sát được. Hành vi này khiến hàm mới trở nên lý tưởng trong các tình huống lượng máu hồi thực tế có yếu tố ngẫu nhiên (ví dụ hồi trong khoảng 25%–35%). Nếu bot của bạn cần trượt nhanh hơn về phía giá trị mới, bạn có thể sửa dòng `(2)` thành:

```cpp
healAt = (healAt + newHealAt * 2) / 3.00f;
```

Đoạn mã cập nhật `healAt` này sử dụng trung bình có trọng số nghiêng về phía giá trị `newHealAt`. Tuy nhiên, có một vài điểm tinh tế bạn cần cân nhắc khi áp dụng cách này. Thứ nhất: chuyện gì xảy ra khi bạn **hồi quá mức (overheal)**? Ở một số game, khi bạn hồi chạm trần 100% máu, cảm biến của bạn có thể chỉ nhìn thấy lượng máu **thực sự tăng thêm**, trong khi ở một số game khác cảm biến có thể đọc được giá trị danh nghĩa của phép hồi máu. Nói cách khác, nếu bạn tung một phép hồi 30% máu khi nhân vật đang ở 85% máu, cảm biến của bạn ghi nhận mức hồi là 30% hay chỉ 15%? Nếu câu trả lời là 30%, bạn không cần lo. Nhưng nếu câu trả lời là 15%, mã của bạn sẽ tưởng phép chỉ hồi được 15%, kéo `healAt` lên tận `85` và cần có cơ chế tự hạ ngưỡng xuống.

Một cách để điều chỉnh hạ xuống hợp lý là giảm nhẹ `healAt` mỗi khi cảm biến phát hiện một lần hồi máu đưa nhân vật chạm trần đầy máu, như sau:

```cpp
curDef->condition = [](GameSensors* sensors) -> bool {
    static float healAt = 50;
    if (sensors->detectedStrongHeal()) {
        if (sensors->getStrongHealMaxed()) { // (1)
            healAt--;
        } else {
            auto newHealAt = 100 - sensors->getStrongHealIncrease();
            healAt = (healAt + newHealAt) / 2.00f;
        }
        sensors->clearStrongHealInfo();
    }
    return sensors->getHealthPercent() > healAt;
};
```

Đoạn mã này gần như giống hệt **Listing 11-4**, nhưng bổ sung một nhánh `if()` để giảm `healAt` đi 1 nếu phát hiện hồi chạm trần tối đa ở `(1)`. Ngược lại, hàm vẫn vận hành đúng như **Listing 11-4**.

Hồi máu chỉ là một bài toán nhỏ, nhưng đoạn mã này là minh họa xuất sắc cho cách bạn có thể dùng hiệu chỉnh sai số để cải thiện hành vi của bot một cách linh hoạt. Một ứng dụng nâng cao hơn là hiệu chỉnh các **đòn đánh định hướng (skillshots)** nhằm đón đầu thói quen di chuyển của kẻ địch. Mọi người chơi đều có xu hướng né skillshot theo những mô thức nhất định; vì vậy nếu cảm biến của bạn đo được hướng và khoảng cách kẻ địch thường né khi thấy skillshot bay tới, mã điều khiển có thể tự điều chỉnh điểm ngắm ban đầu của bot. Cũng trong kịch bản đó, cơ chế tự học giúp bot tự bù trừ sự khác biệt về độ trễ máy chủ game (server latency), tốc độ di chuyển của nhân vật và nhiều yếu tố khác.

Khi sử dụng hiệu chỉnh sai số, hãy lưu ý rằng mã nguồn của bạn sẽ sạch sẽ và dễ tái sử dụng (portable) hơn nếu các định nghĩa trạng thái có cơ chế lưu trữ trạng thái nội bộ riêng thay vì lạm dụng biến `static`. Hơn nữa, để tránh làm rối rắm các hàm `StateDefinition`, tôi khuyên bạn nên đóng gói logic hiệu chỉnh sai số vào các mô-đun bên ngoài để dễ dàng gọi lại khi cần.

:::concept Giải nghĩa Kỹ thuật: Xử lý Sai số (Error Correction) & Bù trễ (Latency Compensation)
Dưới góc độ Xử lý Tín hiệu và Điều khiển Thích nghi (Adaptive Control), kỹ thuật hiệu chỉnh sai số trong phần trên chính là ứng dụng thực tế của ba nguyên lý toán học cực kỳ quan trọng:

1. **Bộ lọc Trung bình Trượt Hàm mũ (Exponential Moving Average — EMA):**
   Phép cập nhật `healAt = (healAt + newHealAt) / 2.00f` thực chất là bộ lọc EMA bậc 1 với hệ số học $\alpha = 0.5$:
   $$\hat{x}_t = (1 - \alpha)\hat{x}_{t-1} + \alpha x_t$$
   Còn phiên bản `(healAt + newHealAt * 2) / 3.00f` tương ứng với $\alpha = 2/3 \approx 0.667$.
   - $\alpha$ nhỏ giúp chống nhiễu tốt khi lượng hồi máu hoặc sát thương biến thiên ngẫu nhiên (critical/RNG), nhưng thích nghi chậm khi nhân vật đổi trang bị/lên cấp.
   - $\alpha$ lớn thích nghi nhanh, nhưng dễ bị dao động nếu gặp một cú nhiễu bất thường.

2. **Thiên lệch Cắt cụt do Bão hòa (Saturation / Right-Censoring Bias):**
   Khi hồi máu chạm ngưỡng 100%, giá trị tăng thêm quan sát được $\Delta HP_{\text{obs}} = \min(\Delta HP_{\text{true}}, 100 - HP_{\text{before}})$ bị **bão hòa (clipped)**. Nếu dùng trực tiếp giá trị bị cắt cụt này đưa vào EMA, bộ ước lượng sẽ bị lệch (biased) theo hướng đánh giá thấp sức mạnh phép hồi máu, dẫn tới vòng lặp tự hủy: nâng `healAt` lên cao dần $\to$ càng dễ overheal $\to$ `healAt` càng bị kéo sát 100%. Nhánh kiểm tra `getStrongHealMaxed()` và giảm `healAt--` chính là cơ chế **anti-windup / un-censoring** để kéo ngưỡng ra khỏi vùng bão hòa.

3. **Bù trễ Mạng (Latency Compensation / Dead Reckoning):**
   Trong vòng lặp `Sleep(FEEDBACK_LOOP_TIMEOUT)` và các tác vụ skillshot PvP, dữ liệu bot đọc được từ bộ nhớ luôn bị trễ một khoảng tối thiểu bằng nửa thời gian khứ hồi mạng ($\text{RTT}/2$) cộng với thời gian thực thi chiêu (cast time) và thời gian đạn bay (projectile travel time):
   $$\vec{p}_{\text{aim}} = \vec{p}_{\text{enemy}}(t_0) + \vec{v}_{\text{enemy}} \cdot \left(\frac{\text{RTT}}{2} + t_{\text{cast}} + \frac{\|\vec{p}_{\text{aim}} - \vec{p}_{\text{self}}\|}{v_{\text{proj}}}\right)$$
   Việc đo sai số sau mỗi cú bắn (đối thủ né sang trái hay phải, lùi bao xa so với dự đoán tuyến tính) cho phép bot hiệu chỉnh trực tiếp vector dự đoán thay vì phụ thuộc mù quáng vào giá trị ping thô.
:::

---

## Tìm đường bằng Thuật toán Tìm kiếm (Pathfinding with Search Algorithms)

Một thử thách phổ biến khi viết bot tự động là tính toán lộ trình để nhân vật đi từ vị trí này sang vị trí khác. Bên cạnh thử thách dịch ngược thuần túy để xây dựng các cảm biến đọc được tọa độ nào trên bản đồ game đang chặn bước tiến hay thông thoáng, còn có thử thách về mặt thuật toán để tính ra đường đi tối ưu trên bản đồ đó. Quá trình tính toán đường đi này được gọi là **tìm đường (pathfinding)**, và các game hacker thường giải quyết nó bằng một **thuật toán tìm kiếm (search algorithm)**.

### Hai Kỹ thuật Tìm kiếm Phổ biến

Cho một lưới ô vuông (grid of tiles), điểm xuất phát `a` và điểm đích `b`, thuật toán tìm kiếm sẽ tính ra một đường đi từ `a` tới `b`. Thuật toán thực hiện điều này bằng cách tạo một nút (node) tại `a`, đưa các nút liền kề `a` vào một danh sách các ô chờ được khảo sát (gọi là **đường biên mở rộng — frontier**), cập nhật nút đang xét sang ô tốt nhất trong frontier, và lặp lại quá trình đó cho đến khi chạm tới `b`. Các thuật toán tìm kiếm khác nhau lựa chọn "ô tốt nhất" theo các tiêu chí khác nhau: dựa vào **chi phí thực tế (cost)**, **hàm ước lượng (heuristic)**, hoặc **cả hai**.

Chẳng hạn, **thuật toán Dijkstra** tính chi phí của một ô dựa trên khoảng cách từ nút xuất phát `a` đến ô đó và luôn chọn ô có chi phí thấp nhất. Hãy tưởng tượng một lưới 2D trống rỗng với `a` nằm ở chính giữa. Trong một lượt tìm kiếm theo thuật toán Dijkstra, đường biên frontier sẽ mở rộng ra theo hình tròn đồng tâm quanh `a` cho đến khi `b` nằm trên mép vòng tròn, như minh họa trong **Hình 11-4**.

![Hình 11-4: Đường biên mở rộng của thuật toán Dijkstra (các ô sáng hơn có chi phí cao hơn)](./assets/figures/fig-11-4.png)

Ngược lại, **thuật toán tìm kiếm tham lam tốt nhất đầu tiên (greedy best-first search)** không ưu tiên các nút theo khoảng cách từ điểm xuất phát, mà sử dụng một **hàm heuristic** để ước lượng khoảng cách từ một nút trong frontier tới đích `b`. Thuật toán sau đó chọn nút có khoảng cách ước lượng ngắn nhất. Hãy hình dung thuật toán này trên cùng lưới ô vuông như trước; đường biên frontier lúc này sẽ gần như là một đường thẳng đi thẳng từ `a` tới `b`, như thấy trong **Hình 11-5**.

![Hình 11-5: Đường biên mở rộng của thuật toán tìm kiếm tham lam tốt nhất đầu tiên (các ô sáng hơn có chi phí cao hơn)](./assets/figures/fig-11-5.png)

### Vật cản Làm gián đoạn Tìm kiếm Như thế nào

Sự khác biệt trong cách hành xử của hai thuật toán này lộ rõ ngay khi ta thêm vật cản vào lưới. Ví dụ, nếu có một bức tường chắn giữa `a` và `b`, thuật toán Dijkstra sẽ luôn tìm ra đường đi ngắn nhất, nhưng phải trả một cái giá rất đắt. Bán kính của vùng biên hình tròn quanh `a` sẽ bằng đúng độ dài của đường đi cuối cùng; hãy gọi bán kính đó là $r$. Nếu không bị biên bản đồ cắt bớt, bạn có thể ước tính sơ bộ số lượng nút phải mở ra bằng diện tích hình tròn bán kính $r$. Nếu đường đi vòng qua bức tường dài 50 ô, thuật toán sẽ mở xấp xỉ $7{,}854$ ô, như trong phép tính:

$$\pi \times 50^2 \approx 7{,}854$$

Trong cùng kịch bản đó, tìm kiếm tham lam tốt nhất đầu tiên sẽ cho ra một đường đi **kém tối ưu hơn** (có thể bị đi vòng vèo sau khi đâm vào tường) nhưng mở ra số lượng ô ít hơn đáng kể. Rất khó hình dung chính xác đường biên sẽ lan ra thế nào trong trường hợp đó và lúc này cũng chưa cần đi sâu vào nó. Sau cùng, không thuật toán nào trong hai cái tên kể trên thực sự vừa vặn cho bài toán tìm đường: đường đi tối ưu thì quá chậm, còn đường đi nhanh thì lại không tối ưu.

Để vừa tính nhanh vừa ra được đường đi tối ưu, bạn cần hợp nhất thuật toán Dijkstra với tìm kiếm tham lam tốt nhất đầu tiên. May mắn là đã có người làm điều đó từ lâu, và kết quả chính là "quái vật" mang tên **tìm kiếm A-sao** (thường gọi tắt là **A\***).

A\* sử dụng tổng của chi phí thực tế gọi là $g$ và giá trị ước lượng heuristic gọi là $h$ để lựa chọn nút. Tổng thu được gọi là **điểm số (`score`)**. Nói ngắn gọn:

$$\text{score} = g + h$$

Giống như thuật toán Dijkstra, A\* có thể tính ra đường đi tối ưu nhất từ `a` đến `b`; và giống như tìm kiếm tham lam tốt nhất đầu tiên, nó thực hiện việc đó tương đối nhanh.

:::concept Giải nghĩa Kỹ thuật: So sánh Toán học giữa Dijkstra ($f = g$), Greedy Best-First ($f = h$) và A* ($f = g + h$)
Ba thuật toán tìm kiếm trên đồ thị/lưới đều dùng cùng một khung **Best-First Search** (luôn pop nút có giá trị $f(n)$ nhỏ nhất khỏi hàng đợi ưu tiên), chỉ khác nhau ở công thức hàm đánh giá $f(n)$:

| Thuật toán | Hàm đánh giá $f(n)$ | Bảo đảm đường đi ngắn nhất? | Tốc độ mở rộng nút | Bản chất hành vi |
| :--- | :--- | :--- | :--- | :--- |
| **Dijkstra** | $f(n) = g(n)$ | **Có** (với mọi cạnh có trọng số $\ge 0$) | Chậm nhất — tỏa tròn đều mọi hướng | Chỉ nhìn về quá khứ (chi phí đã đi từ gốc) |
| **Greedy Best-First** | $f(n) = h(n)$ | **Không** (dễ đi đường vòng quanh vật cản) | Nhanh nhất khi ít vật cản | Chỉ nhìn về tương lai (lao thẳng về đích, dễ đâm ngõ cụt) |
| **A\*** | $f(n) = g(n) + h(n)$ | **Có**, nếu $h(n)$ **chấp nhận được (admissible)** | Tối ưu nhất (tập nút mở là tập con của Dijkstra) | Cân bằng giữa chi phí đã trả và khoảng cách còn lại |

**Điều kiện Toán học để A\* luôn Tối ưu (Admissibility & Consistency):**
1. **Tính chấp nhận được (Admissible Heuristic):** Hàm $h(n)$ không bao giờ được phép **đánh giá quá (overestimate)** chi phí thực tế nhỏ nhất $h^*(n)$ để đi từ nút $n$ tới đích:
   $$0 \le h(n) \le h^*(n), \quad \forall n$$
   - Trên lưới **4 hướng** (chỉ đi ngang/dọc với chi phí mỗi bước là `TILE_COST`), **khoảng cách Manhattan** $h(n) = (|\Delta x| + |\Delta y|) \times \text{TILE\_COST}$ luôn $\le h^*(n)$, do đó **chấp nhận được**. Nếu dùng khoảng cách Manhattan trên lưới **8 hướng** (có đi chéo với chi phí $< 2 \times \text{TILE\_COST}$), $h(n)$ sẽ đánh giá quá mức và A\* có thể cho kết quả không tối ưu!
   - Trên lưới **8 hướng** hoặc không gian liên tục, **khoảng cách Euclid** $\sqrt{\Delta x^2 + \Delta y^2} \times \text{TILE\_COST}$ (hoặc **khoảng cách Octile / Diagonal** nếu đi chéo tốn $\sqrt{2}$ hoặc $1.5 \times \text{TILE\_COST}$) mới đảm bảo tính chấp nhận được.
2. **Tính nhất quán (Consistent / Monotonic):** Nếu với mọi nút $n$ và nút con $n'$ có chi phí bước $c(n, n')$, ta có $h(n) \le c(n, n') + h(n')$ (bất đẳng thức tam giác), thì lần đầu tiên một nút được pop ra khỏi `frontier` chắc chắn đã có giá trị $g(n)$ tối ưu và không bao giờ cần mở lại (re-open).
:::

### Xây dựng Thuật toán Tìm kiếm A*

Giờ bạn đã nắm được nguyên lý nền tảng, hãy cùng viết mã nguồn triển khai thuật toán A\*. Bản cài đặt này sẽ chạy trên một lưới hai chiều (2D grid). Ban đầu nó chưa cho phép đi chéo, nhưng lát nữa tôi sẽ trình bày cách chỉnh sửa mã để hỗ trợ cả di chuyển theo đường chéo.

Toàn bộ mã nguồn ví dụ cho phần này nằm trong thư mục `GameHackingExamples/Chapter11_SearchAlgorithms` thuộc bộ tệp mã nguồn của cuốn sách. Các dự án đi kèm biên dịch tốt trên Visual Studio 2010 và các trình biên dịch C++ khác. Hãy tải xuống tại `https://www.nostarch.com/gamehacking/` và biên dịch để theo dõi. Nếu chạy tệp thực thi `Chapter11_SearchAlgorithms.exe`, bạn có thể tự vẽ một lưới `20×20` của riêng mình và quan sát thuật toán tính toán đường đi trực tiếp.

#### Tạo một Nút A* (Creating an A* Node)

Để bắt đầu, hãy định nghĩa một lớp `AStarNode` rỗng như sau:

```cpp
typedef std::shared_ptr<class AStarNode> AStarNodePtr;
class AStarNode
{
public:
};
```

Đoạn mã này định nghĩa lớp `AStarNode` và kiểu định danh `std::shared_ptr` mang tên `AStarNodePtr` giúp việc tạo con trỏ thông minh (smart pointer) an toàn tới lớp này trở nên gọn gàng hơn.

Tiếp theo, trong phạm vi `public` của lớp, khai báo các biến thành viên cho vị trí `x`, vị trí `y`, chi phí `g` và điểm số `score` của nút:

```cpp
int x, y;
int g, score;
```

Ngoài ra, bạn cần một biến thành viên `public` có kiểu `AStarNodePtr` để tham chiếu ngược về nút cha (parent node):

```cpp
AStarNodePtr parent;
```

Sau khi khai báo đủ các biến thành viên, hãy khai báo một hàm tạo (constructor) `public` để khởi tạo chúng ngay khi đối tượng được tạo ra:

```cpp
AStarNode(int x, int y, int cost, AStarNodePtr p, int score = 0)
    : x(x), y(y), g(cost), score(score), parent(p)
{}
```

Bây giờ, để việc tạo các con trỏ an toàn thuận tiện hơn, hãy thêm một hàm trợ giúp tĩnh (static helper) như sau:

```cpp
static AStarNodePtr makePtr(
    int x, int y, int cost,
    AStarNodePtr p,
    int score = 0)
{
    return AStarNodePtr(new AStarNode(x, y, cost, p, score));
}
```

Hàm `makePtr()` này khởi tạo một thực thể `AStarNode` mới và trả về thực thể đó được bọc bên trong một `AStarNodePtr`.

Hãy tóm tắt lại: lớp `AStarNode` có các biến thành viên `x`, `y`, `g`, `score` và `parent`. Khi lớp được khởi tạo, toàn bộ các thành viên này được gán từ tham số truyền vào constructor, ngoại trừ `score` là tùy chọn (vì bạn chỉ dùng nó khi sao chép một thực thể `AStarNode`) và mặc định bằng `0` nếu không truyền vào.

Tiếp theo, định nghĩa một hàm thành viên `public` để tính giá trị heuristic khi nhận tọa độ đích:

```cpp
int heuristic(const int destx, int desty) const
{
    int xd = destx - x;
    int yd = desty - y;
    return abs(xd) + abs(yd); // (1)
}
```

Hàm này trả về **khoảng cách Manhattan** ở `(1)` — một phép tính khoảng cách thiết kế riêng cho các lưới không cho phép di chuyển chéo:

$$|\Delta x| + |\Delta y|$$

Để tính đường đi cho phép **di chuyển theo đường chéo**, bạn sẽ cần sửa đổi hàm này sang sử dụng **khoảng cách Euclid**, có công thức như sau:

$$\sqrt{(\Delta x \times \Delta x) + (\Delta y \times \Delta y)}$$

Lớp này cũng cần một hàm cập nhật điểm `score`. Bạn thêm hàm đó vào phạm vi `public` như sau:

```cpp
#define TILE_COST 1
void updateScore(int endx, int endy)
{
    auto h = this->heuristic(endx, endy) * TILE_COST;
    this->score = g + h;
}
```

Giờ đây, `score` sẽ được cập nhật thành `g + h` mỗi khi truyền vào tọa độ đích để tính `h`.

Cuối cùng, lớp nút cũng cần một hàm tính toán toàn bộ các nút con (child nodes) của nó. Hàm sẽ thực hiện việc này bằng cách tạo ra các nút mới cho từng ô nằm kề với nút hiện tại. Mỗi nút mới trỏ về nút hiện tại như nút cha của nó, vì vậy lớp cần có khả năng tạo ra một `AStarNodePtr` trỏ tới bản sao của nút hiện tại. Đây là cách toàn bộ phần này hoạt động:

```cpp
AStarNodePtr getCopy()
{
    return AStarNode::makePtr(x, y, g, parent, score);
}

std::vector<AStarNodePtr> getChildren(int width, int height)
{
    std::vector<AStarNodePtr> ret;
    auto copy = getCopy();
    if (x > 0)
        ret.push_back(AStarNode::makePtr(x - 1, y, g + TILE_COST, copy)); // (1)
    if (y > 0)
        ret.push_back(AStarNode::makePtr(x, y - 1, g + TILE_COST, copy)); // (2)
    if (x < width - 1)
        ret.push_back(AStarNode::makePtr(x + 1, y, g + TILE_COST, copy)); // (3)
    if (y < height - 1)
        ret.push_back(AStarNode::makePtr(x, y + 1, g + TILE_COST, copy)); // (4)
    return ret;
}
```

Hàm này tạo ra các nút con tại `(x - 1, y)` ở `(1)`, `(x, y - 1)` ở `(2)`, `(x + 1, y)` ở `(3)` và `(x, y + 1)` ở `(4)`. Nút cha của chúng chính là nút đã gọi `getChildren`, và giá trị `g` của chúng bằng `g` của nút cha cộng thêm `TILE_COST`.

Để hỗ trợ di chuyển theo đường chéo, hàm này cần bổ sung thêm các nút con tại `(x - 1, y - 1)`, `(x + 1, y - 1)`, `(x + 1, y + 1)` và `(x - 1, y + 1)`. Thêm vào đó, nếu việc đi chéo tốn nhiều chi phí hơn — tức là nhân vật cần nhiều thời gian hơn để đi một bước chéo — bạn cũng cần thực hiện ba bước sau:

1. Đổi `TILE_COST` thành `10`.
2. Định nghĩa một hằng số `DIAG_TILE_COST` bằng `TILE_COST` nhân với hệ số thời gian tăng thêm. Nếu một bước đi chéo tốn thời gian gấp `1.5` lần, `DIAG_TILE_COST` sẽ là `15` (hoặc `14` để xấp xỉ $\sqrt{2} \times 10 \approx 14.14$).
3. Gán cho các nút con đi chéo giá trị `g` bằng `g` của nút cha cộng `DIAG_TILE_COST`.

Để hoàn thiện `AStarNode`, hãy khai báo các toán tử (operators) so sánh mức độ ưu tiên và tính bằng nhau giữa hai nút. Bạn có thể đặt các khai báo này bên ngoài lớp ở phạm vi toàn cục như sau:

```cpp
bool operator<(const AStarNodePtr &a, const AStarNodePtr &b) // (1)
{
    return a.score > b.score;
}

bool operator==(const AStarNodePtr &a, const AStarNodePtr &b) // (2)
{
    return a.x == b.x && a.y == b.y;
}
```

Các toán tử này cho phép `std::priority_queue` sắp xếp các nút theo `score` ở `(1)` (lưu ý phép đảo dấu `>` để tạo min-heap — nút có `score` nhỏ nhất nằm trên đỉnh hàng đợi) và `std::find` xác định hai nút trùng nhau theo tọa độ ở `(2)`.

*(Lưu ý kỹ thuật khi tự biên dịch từ mã trích đoạn trong sách: Vì `AStarNodePtr` là `std::shared_ptr<AStarNode>`, truy cập thành viên qua con trỏ phải dùng `a->score` và `a->x`, `a->y` thay vì `a.score`, `a.x`, `a.y`. Đồng thời, ở dòng kiểm tra `*found > *c` trong hàm `doAStarSearch` bên dưới, nếu chỉ định nghĩa `operator<`, bạn cần định nghĩa thêm `operator>` tương ứng hoặc viết `(*found)->score > (*c)->score` — trong mã nguồn tải về của sách, các thành viên này được bọc hoặc cài đặt chuẩn chỉnh hơn).*

#### Viết Hàm Tìm kiếm A* (Writing the A* Search Function)

Sau khi đã hoàn tất lớp `AStarNode`, bạn có thể viết hàm tìm kiếm thực sự. Bắt đầu bằng việc khai báo nguyên mẫu hàm:

```cpp
template<int WIDTH, int HEIGHT, int BLOCKING>
bool doAStarSearch(
    int map[WIDTH][HEIGHT],
    int startx, int starty,
    int endx, int endy,
    int path[WIDTH][HEIGHT])
{ }
```

Nguyên mẫu này nhận vào chiều rộng (`WIDTH`), chiều cao (`HEIGHT`) của bản đồ game, cùng giá trị biểu thị một ô bị chặn (`BLOCKING`) dưới dạng tham số template. Hàm `doAStarSearch()` cũng nhận vào bản đồ (`map`), tọa độ bắt đầu (`startx`, `starty`), tọa độ đích (`endx`, `endy`), và một mảng bản đồ rỗng (`path`) để điền lộ trình tính được khi hoàn tất.

:::note Ghi chú từ tác giả
Ba tham số đầu tiên là các tham số template, giúp bạn có thể truyền chúng vào dưới dạng hằng số lúc biên dịch (compile-time constants). Tôi làm vậy trong mã ví dụ để cho phép khai báo kích thước mảng tường minh cho tham số `map` và `path`, cũng như xác định một giá trị cố định đại diện cho ô vật cản trên bản đồ. Trong thực tế, bản đồ bạn đọc từ một tựa game sẽ có kích thước động, và bạn có thể sẽ cần một cách truyền dữ liệu linh hoạt hơn (như `std::vector` hoặc mảng 1D).
:::

Tiếp theo, hàm `doAStarSearch()` cần một danh sách có sắp xếp để lưu đường biên `frontier` và một bộ chứa (container) để theo dõi toàn bộ các nút đã tạo ra, nhờ đó bạn có thể cập nhật `score` và `parent` cho một nút đã tồn tại nếu nó được mở lại như một nút con từ một nút cha khác tốt hơn. Bạn khai báo hai cấu trúc dữ liệu này như sau:

```cpp
std::vector<AStarNodePtr> allNodes;
std::priority_queue<AStarNodePtr> frontier;
```

Đường biên `frontier` được định nghĩa bằng `std::priority_queue` vì nó có thể tự động sắp xếp các nút dựa theo `score`. Bộ chứa nút `allNodes` được định nghĩa bằng `std::vector`.

Bây giờ, hãy tạo nút đầu tiên:

```cpp
auto node = AStarNode::makePtr(startx, starty, 0, nullptr);
node->updateScore(endx, endy);
allNodes.push_back(node);
```

Nút đầu tiên này là một nút gốc (orphan node — không có nút cha, `nullptr`) với chi phí `0` tại vị trí `(startx, starty)`. Nút được gán điểm số dựa trên hàm `updateScore()`, sau đó được đẩy vào bộ chứa `allNodes`.

Khi đã có nút đầu tiên trong bộ chứa, đã đến lúc viết phần cốt lõi của thuật toán A\*, bắt đầu bằng một vòng lặp đơn giản:

```cpp
while (true) {
}
```

Trừ khi có ghi chú khác, phần mã còn lại trong mục này sẽ nằm **bên trong vòng lặp `while (true)` này**, đúng theo thứ tự trình bày.

Từ đây, bước đầu tiên là kiểm tra **trạng thái đích (goal state)**. Trong bài toán này, mục tiêu là tìm đường cho nhân vật đi tới waypoint tiếp theo, điều này xảy ra khi tọa độ của `node` đạt tới `(endx, endy)`. Do đó, để kiểm tra trạng thái đích, chương trình cần xem `node` đã chạm tới cặp tọa độ đó hay chưa:

```cpp
if (node->x == endx && node->y == endy) {
    makeList<WIDTH, HEIGHT>(node, allNodes, path);
    return true;
}
```

Khi trạng thái đích được thỏa mãn, chương trình trả về `true` cho hàm gọi và điền lộ trình cuối cùng vào `path`. Tạm thời hãy giả sử một hàm tên `makeList()` có thể điền `path` giúp bạn; tôi sẽ trình bày hàm này ngay sau đây. Nếu trạng thái đích chưa đạt được, bạn cần mở rộng các nút con của `node`, đây là công đoạn phức tạp nhất:

```cpp
auto children = node->getChildren(WIDTH, HEIGHT);
for (auto c = children.begin(); c != children.end(); c++) {
    if (map[(*c)->x][(*c)->y] == BLOCKING) continue; // (1)

    auto found = std::find(allNodes.rbegin(), allNodes.rend(), *c);
    if (found != allNodes.rend()) { // (2)
        if (*found > *c) { // (3)
            (*found)->g = (*c)->g;
            (*found)->parent = (*c)->parent;
            (*found)->updateScore(endx, endy);
        }
    } else {
        (*c)->updateScore(endx, endy);
        frontier.push(*c); // (4)
        allNodes.push_back(*c); // (5)
    }
}
```

Sau khi gọi `node->getChildren` để sinh ra danh sách các nút có thể thêm vào đường biên frontier, đoạn mã duyệt qua từng nút con và bỏ qua bất kỳ nút nào nằm trên ô vật cản (`BLOCKING`) ở `(1)`. Tiếp đó, với mỗi nút con hợp lệ, mã kiểm tra xem tại cùng tọa độ đó đã có nút nào từng được mở trước đây hay chưa ở `(2)`. Nếu có, và nếu điểm số của nút cũ lớn hơn nút con mới này (tức đường đi mới tốt hơn), nút cũ sẽ được cập nhật lại `parent`, `g` và `score` theo nút con mới ở câu lệnh `if()` tại `(3)`. Nếu nút con mới chưa từng có "người anh em" nào tại tọa độ đó, nó sẽ được tính điểm, đưa vào `frontier` ở `(4)` và lưu vào `allNodes` ở `(5)`.

Cũng hãy để ý rằng `std::find` sử dụng các iterator duyệt ngược `rbegin()` và `rend()` của `allNodes` thay vì iterator xuôi thông thường. Ví dụ làm vậy vì các nút mới được nối vào cuối vector và các nút trùng tọa độ thường nằm gần nhau về mặt thời gian mở rộng, nên phần tử trùng nhiều khả năng nằm gần cuối vector hơn. *(Bước kiểm tra này cũng có thể thực hiện trực tiếp trên `frontier`, nhưng `std::priority_queue` của C++ không hỗ trợ duyệt qua các phần tử bên trong nó, và việc tự viết một hàng đợi ưu tiên sắp xếp tại chỗ sẽ khiến mã nguồn quá dài để in lên trang sách).*

Cuối cùng, có lúc hàm sẽ hết nút con mới để thêm vào frontier (ví dụ khi đích bị bao vây kín); câu lệnh `if()` dưới đây xử lý tình huống đó và lấy nút kế tiếp ra xét:

```cpp
if (frontier.size() == 0) return false;
node = frontier.top(); // (1)
frontier.pop(); // (2)
```

Đoạn mã này trỏ `node` tới nút có chi phí thấp nhất trên đỉnh của `frontier` ở `(1)`, gỡ nút đó khỏi `frontier` ở `(2)`, và để vòng lặp tiếp tục chạy. Nếu `frontier` trở nên rỗng, hàm trả về `false` cho nơi gọi, báo hiệu không còn ô nào để tìm kiếm nữa (không có đường đi tới đích).

#### Tạo Danh sách Đường đi (Creating the Path List)

Cuối cùng, đã tới lúc triển khai hàm `makeList()`:

```cpp
template<int WIDTH, int HEIGHT>
void makeList(
    AStarNodePtr end,
    std::vector<AStarNodePtr> nodes,
    int path[WIDTH][HEIGHT])
{
    for (auto n = nodes.begin(); n != nodes.end(); n++)
        path[(*n)->x][(*n)->y] = 2; // (1)
    auto node = end;
    while (node.get() != nullptr) {
        path[node->x][node->y] = 1; // (2)
        node = node->parent;
    }
}
```

Hàm này cập nhật mảng `path` với cả danh sách các nút đã được khảo sát/đóng ở `(1)` lẫn lộ trình tối ưu tính được ở `(2)`. Trong ví dụ này, giá trị `2` đại diện cho các nút đã duyệt (closed/visited nodes) và giá trị `1` đại diện cho các ô nằm trên đường đi cuối cùng (path nodes). Chương trình lần ngược các nút trên đường đi bằng cách đi theo con trỏ `parent` từ nút đích quay về cho tới khi chạm nút xuất phát — nút gốc vốn có `parent` là `nullptr`.

---

### Khi nào Tìm kiếm A* Đặc biệt Hữu ích

Hãy chắc chắn dành thời gian vọc vạch mã nguồn ví dụ và tệp thực thi của mục trước, bởi đó là cách duy nhất giúp bạn thực sự làm quen với hành vi của thuật toán tìm kiếm A\*. Trong hầu hết các tựa game mới hơn, bạn thường có thể chỉ cần gửi thẳng một gói tin chứa tọa độ đích hoặc giả lập một cú click trên bản đồ tại vị trí mong muốn (vì game client/server đã tích hợp sẵn pathfinding); nhưng khi bạn gặp phải tình huống buộc phải tự tính toán đường đi, bạn sẽ thấy cực kỳ biết ơn vì đã học A\*.

Trên thực tế, có rất nhiều tình huống mà việc tính toán một đường đi mang lại giá trị lớn:

- **Lựa chọn mục tiêu (Selecting targets):** Khi bot đang chọn mục tiêu để tấn công, bạn có thể muốn kiểm tra xem nhân vật có thực sự đi tới chỗ mục tiêu đó được hay không. Nếu không kiểm tra, lỡ một kẻ địch bị kẹt trong căn phòng kín không thể tiếp cận, bot của bạn có thể đứng đực ra tại chỗ cố nhắm vào nó mãi mãi!
- **Lựa chọn xác quái (Selecting corpses):** Khi các trạng thái nhặt đồ (looting states) quyết định nên mở xác quái nào, bạn có thể tối ưu bằng cách luôn ưu tiên đi tới nhặt xác quái có đường đi ngắn nhất (gần nhất về mặt lộ trình thực tế, không chỉ đường chim bay) trước tiên.
- **Giả lập chuyển động chuột (Emulating mouse movements):** Rất hiếm khi, nhưng một số game được bảo vệ cực kỳ chặt chẽ thực sự đối chiếu các hành động trong game với quỹ đạo di chuyển chuột để đảm bảo không có bot đang chạy. Trong trường hợp này, bạn có thể cần giả lập chuyển động chuột. Bằng cách dùng một phiên bản A\* biến tấu — trong đó màn hình là bản đồ, không có ô vật cản, và chi phí mỗi ô được thêm một chút ngẫu nhiên — bạn có thể tính ra những quỹ đạo chuột tự nhiên giống người thật để điều hướng con trỏ khi mô phỏng thao tác.
- **Thả diều quái vật (Kiting monsters):** Nếu bạn từng cần viết mã thả diều quái vật, bạn có thể triển khai A\* với trạng thái đích là đứng cách tất cả sinh vật tối thiểu $N$ đơn vị khoảng cách. Sử dụng đúng cơ chế chi phí đã trình bày trong chương này, hãy tùy biến hàm heuristic để gán chi phí cao hơn cho những ô nằm gần quái vật. Kiting không hẳn là trường hợp sử dụng kinh điển của A\*, và hàm heuristic sẽ đòi hỏi kha khá công sức tinh chỉnh, nhưng một khi đã chạy trơn tru thì nó hoạt động tuyệt vời đến kinh ngạc. Một số bản cài đặt có thể thả diều hàng loạt quái vật cùng lúc mượt mà hơn cả người chơi chuyên nghiệp!
- **Dự đoán hướng di chuyển của kẻ địch (Predicting enemy movements):** Nếu bạn đang viết một bot đối kháng với người chơi khác (PvP), bạn có thể dùng A\* để dự đoán đường chạy của đối thủ và hành động đón đầu. Ví dụ, nếu kẻ địch bắt đầu bỏ chạy, bot có thể giả định chúng đang chạy về căn cứ (base), tính toán tuyến đường của chúng, rồi tung một phép chặn đường hoặc thậm chí dịch chuyển tức thời tới đúng vị trí mà nó dự đoán đối thủ sắp đi qua.

Đó mới chỉ là vài trường hợp ứng dụng tiêu biểu cho tìm kiếm A\*, và chắc chắn bạn sẽ khám phá thêm nhiều ứng dụng nữa khi nâng cấp bot của mình. Trong phần còn lại của chương, tôi sẽ mô tả một số bản hack tự động nổi tiếng mà bạn có thể xây dựng dựa trên các kỹ thuật đã học xuyên suốt cuốn sách này.

:::modern2026 Tiến hóa Công nghệ AI & Điều hướng năm 2026: Behavior Trees, GOAP, Utility AI, NavMesh & Mô phỏng Hành vi Người | status=valid
Toàn bộ nguyên lý trong Chương 11 vẫn giữ nguyên giá trị cốt lõi, nhưng hệ sinh thái kiến trúc AI và điều hướng trong game hiện đại năm 2026 (từ UE5, Unity đến các framework tự động hóa kiểm thử) đã phát triển lên các tầng trừu tượng hóa mạnh mẽ hơn:

1. **Từ FSM phẳng sang Behavior Trees (Cây hành vi), GOAP & Utility AI:**
   - **Behavior Trees (BT):** Kế thừa trực tiếp tư tưởng ưu tiên hóa theo thứ tự như mảng `StateDefinition` của tác giả, nhưng tổ chức dạng cây phân cấp với các nút `Selector` (chọn nhánh thành công đầu tiên — tương đương `for` + `break` trong Listing 11-3), `Sequence` (chạy tuần tự các bước như *Tiếp cận xác $\to$ Mở xác $\to$ Nhặt đồ*), và `Decorator` (điều kiện/cooldown). BT giúp bảo trì các bot có hàng trăm hành vi mà không bị rối mạch ưu tiên.
   - **GOAP (Goal-Oriented Action Planning):** Thay vì lập trình cứng chuỗi hành động, ta chỉ định nghĩa các hành động kèm điều kiện tiên quyết (`preconditions`) và hiệu ứng (`effects`), rồi dùng chính thuật toán **A\*** tìm kiếm trên không gian trạng thái để bot tự lập kế hoạch (ví dụ: hết tiền $\to$ bán đồ $\to$ rút vàng $\to$ mua bình máu $\to$ quay lại hang động).
   - **Utility AI:** Thay vì bật/tắt nhị phân `true`/`false`, mỗi hành động được chấm một điểm hữu dụng liên tục $[0, 1]$ (ví dụ kết hợp độ nguy hiểm, lượng máu, số lượng quái, khoảng cách tới loot), cho phép bot chuyển trạng thái mượt mà và tự nhiên hơn trước các tình huống xám.

2. **Từ Lưới Ô vuông 2D sang Navigation Mesh (NavMesh — Recast & Detour):**
   - Trong thế giới 3D hiện đại có cầu thang, cầu vượt, địa hình dốc và chướng ngại vật phức tạp, lưới 2D (`map[WIDTH][HEIGHT]`) trở nên quá nặng nề về bộ nhớ và tạo ra đường đi dạng răng cưa. Chuẩn công nghiệp năm 2026 là **NavMesh** (phổ biến nhất là thư viện mã nguồn mở **Recast & Detour**): không gian đi được được phân tách thành các **đa giác lồi (convex polygons)**. Thuật toán A\* chạy trên đồ thị các đa giác này (thay vì từng ô pixel), sau đó áp dụng thuật toán **Funnel (String Pulling)** để làm mượt đường đi thẳng tắp tự nhiên. Các dự án bot và game QA hiện đại thường đọc trực tiếp dữ liệu NavMesh của game hoặc dùng **Recast** dựng lại NavMesh từ geometry trích xuất của client.

3. **Mô phỏng Chuột & Chuyển động Tự nhiên Trước Anti-Cheat Hành vi (2026):**
   - Dùng A\* trên màn hình như tác giả gợi ý là bước khởi đầu thú vị, nhưng các hệ thống chống gian lận hiện đại (Behavioral Anti-Cheat / Server-side ML Telemetry) dễ dàng phát hiện quỹ đạo chuột tuyến tính hoặc có nhiễu đều đặn.
   - Chuẩn mô phỏng đầu vào giống con người năm 2026 sử dụng **Đường cong Bézier bậc ba (Cubic Bézier Curves)** kết hợp **quy luật Fitts's Law** (gia tốc nhanh ở đầu, giảm tốc mượt và hơi hiệu chỉnh vi mô ở cuối khi tiến sát mục tiêu), thuật toán **WindMouse** (mô phỏng lực hút về đích kết hợp nhiễu gió vật lý ngẫu nhiên), và ở mức cao cấp hơn là **Imitation Learning / Behavior Cloning** (huấn luyện mô hình mạng nơ-ron nhẹ từ dữ liệu chuột/phím thực tế của người chơi để tái tạo nhịp điệu nhấn phím, thời gian phản xạ và vi chuyển động tự nhiên).
:::

---

## Các Bản Hack Tự động Phổ biến và Thú vị (Common and Cool Automated Hacks)

Giờ bạn đã nắm được các mẫu thiết kế và thuật toán cần thiết để tạo nên những bot hiệu quả, có khả năng tự học; đã đến lúc tìm hiểu một số bản hack tự động phổ biến vượt xa khả năng hồi máu và tìm đường đơn thuần. Hãy cùng nhìn từ độ cao 10.000 feet để khám phá hai nhóm bot tiêu biểu ở tầng kiến trúc tổng quan.

### Thu thập Chiến lợi phẩm với Cavebot (Looting with Cavebots)

Trong quá trình thảo luận về lý thuyết điều khiển, máy trạng thái và thuật toán tìm kiếm, tôi đã nhắc tới ý tưởng về một **cavebot** — loại bot cày cuốc (farming bot) chuyên đi săn quái vật, nhặt chiến lợi phẩm và di chuyển quanh các hang động. Năng lực của các cavebot có thể biến hóa vô cùng đa dạng.

:::note Các Ứng dụng Khác của Thuật toán Tìm kiếm A*
A\* không chỉ dùng để tính toán đường đi trên bản đồ. Chỉ cần trừu tượng hóa thêm bên trên lớp `AStarNode`, bạn có thể điều chỉnh chính thuật toán này để giải quyết bất kỳ bài toán tìm kiếm nào. Thực tế mà nói, A\* đơn thuần là một phép duyệt có trọng số trên một tập dữ liệu đa chiều cho đến khi tìm thấy một đối tượng mục tiêu nào đó; do vậy nó có thể giải mọi bài toán biểu diễn được dưới dạng tập dữ liệu đa chiều. Những ứng dụng nâng cao hơn của A\* bao gồm lập trình AI chơi cờ vua, cờ đam, và — khi kết hợp với hàm heuristic khoảng cách Manhattan ba chiều cùng một bản cài đặt tìm kiếm theo chiều sâu (IDA\*) — thậm chí giải được cả khối lập phương Rubik. Tiếc là tôi sẽ không đi sâu vào các ứng dụng đó ở đây; nếu bạn muốn thật sự thông thạo các thuật toán tìm kiếm, tôi khuyến khích bạn tìm hiểu thêm trên mạng.
:::

#### Gửi Vàng và Bổ sung Vật tư (Depositing Gold and Restocking Supplies)

Nếu bạn muốn treo máy cho nhân vật chạy bot liên tục nhiều ngày liền, bạn sẽ cần một **bộ gửi đồ (depositor)** và một **bộ tiếp tế (refiller)**. Bộ gửi đồ sẽ cất giữ chiến lợi phẩm vào ngân hàng hoặc rương đồ (vault), trong khi bộ tiếp tế mua bổ sung bình máu, rune và các vật tư tiêu hao khác. Những tính năng này có thể được mô tả bằng **sáu trạng thái cơ bản**:

- **Leave spawn (Rời bãi quái):** Điều kiện thỏa mãn nếu nhân vật vẫn đang ở khu vực bãi quái (spawn) hoặc hang động, không có gì để cất gửi, và vẫn còn đủ vật tư. Đạt được trạng thái này bằng cách đi ra khỏi bãi quái hoặc hang động.
- **Walk to town (Đi về thành):** Điều kiện thỏa mãn nếu nhân vật đang ở bãi quái hoặc hang động. Đạt được trạng thái này bằng cách đi bộ từ bãi quái hoặc hang động về thành phố.
- **Deposit (Gửi đồ):** Điều kiện thỏa mãn nếu nhân vật đang ở bãi quái/hang động, hoặc nhân vật đang ở trong thành nhưng không có vật phẩm nào cần gửi. Đạt được trạng thái này bằng cách cất chiến lợi phẩm vào ngân hàng hoặc rương đồ.
- **Withdraw cash (Rút vàng):** Điều kiện thỏa mãn nếu nhân vật đang ở bãi quái/hang động, đang ở trong thành và không có vật tư nào cần mua, hoặc đã mang đủ vàng để mua vật tư. Đạt được trạng thái này bằng cách rút vàng từ ngân hàng hoặc rương đồ.
- **Purchase supplies (Mua vật tư):** Điều kiện thỏa mãn nếu nhân vật đang ở bãi quái/hang động hoặc nhân vật đã có đủ vật tư để bắt đầu đi săn lại. Đạt được bằng cách mua thêm vật tư tại cửa hàng.
- **Enter spawn (Quay lại bãi quái):** Điều kiện thỏa mãn nếu nhân vật đang ở bãi quái hoặc hang động. Đạt được bằng cách đi bộ quay trở lại bãi quái hoặc hang động.

Các trạng thái này sẽ được xếp **trước** nhóm trạng thái bám theo waypoint (tôi đã mô tả một vài trạng thái đó trong mục *"Một Máy Trạng thái Giả định Phức tạp"*) bên trong vector chứa các đối tượng `StateDefinition`. Đặt chúng lên đầu giúp trao quyền ưu tiên cho việc quay về tiếp tế hơn là ở lì trong hang, nhưng vẫn cho phép nhân vật chọn mục tiêu, tiêu diệt và nhặt đồ của các quái vật gặp trên đường quay về thành. Tùy thuộc vào khu vực bạn đang săn và cách bạn muốn bot hành xử, bạn cũng có thể thiết lập cho các trạng thái chọn mục tiêu không tấn công quái nếu nhân vật không đứng trong bãi săn/hang động, và bạn có thể chèn thêm một trạng thái trước *Walk to town* để chỉ tấn công những con quái đang chắn lối đi về thành. Bổ sung trạng thái đó giúp tăng mạnh hiệu suất của bot, vì các chuyến đi về và quay lại thành sẽ nhanh hơn rất nhiều nếu đám quái dọc đường không đáng để dừng lại đánh.

#### Sử dụng Nhân vật làm Mồi nhử (Using the Character as Bait)

Hai tính năng thú vị khác cho cavebot có thể giúp con bot của bạn trở nên bá đạo là **chế độ dụ quái (lure mode)** và **dụ quái động (dynamic lure)**. Bạn sẽ không cài đặt hai tính năng này như các trạng thái riêng rẽ trong một bot phức tạp; thay vào đó, bạn dùng chúng để điều tiết các trạng thái chọn mục tiêu và di chuyển nhằm giúp bot đưa ra quyết định thông minh hơn.

Bạn có thể điều khiển *lure mode* thông qua các waypoint đặc biệt trên lộ trình, và mã của nó sẽ ra lệnh cho các trạng thái chọn mục tiêu chỉ tấn công quái khi bot bị kẹt đường — tương tự cơ chế đã bàn khi đi về hoặc rời thành. Điểm khác biệt là *lure mode* có thể bật và tắt tại những khu vực khác nhau trong hang động, cho phép bạn gom nhiều bầy quái về một vị trí thuận lợi rồi mới đồng loạt xả chiêu tiêu diệt chúng. Điều này giúp tăng hiệu suất farm lên gấp bội, bởi một số lớp nhân vật có khả năng tiêu diệt hàng loạt quái cùng lúc cực kỳ hiệu quả (AoE).

*Dynamic lure* cũng tương tự, nhưng thay vì bật tắt tại các tọa độ cố định qua waypoint, bạn có thể tự động bật chế độ dụ quái mỗi khi xung quanh chưa có đủ số lượng quái. Ví dụ, một bot có tính năng *dynamic lure* sẽ bảo các trạng thái chọn mục tiêu khoan tấn công bất kỳ con quái nào cho tới khi có đủ 5 con xuất hiện trên màn hình. Lúc đó, các trạng thái tấn công và thả diều mới kích hoạt liên tục cho đến khi cả 5 con bị hạ gục, rồi bot lập tức quay trở lại *dynamic lure* cho đến khi gom đủ một bầy mới đạt kích thước mong muốn.

Tuy nhiên, nếu nhân vật của bạn chạy quá nhanh và bỏ xa đám quái, bạn sẽ cần chỉnh sửa các trạng thái di chuyển để nhân vật đi chậm lại khi *lure mode* đang bật và có quái xung quanh. Nếu không, nhân vật của bạn sẽ chạy tuốt bỏ rơi cả bầy quái phía sau mà chẳng giết được con nào. Bạn có thể làm chậm nhân vật bằng cách thêm một trạng thái ngay trước *Follow path* trong định nghĩa máy trạng thái, tạo một khoảng trễ di chuyển nhẹ khi *lure mode* đang bật và có bất kỳ con quái nào bị tụt lại quá xa.

#### Cho phép Người chơi Viết Script Hành vi Tùy chỉnh (Allowing Players to Script Custom Behaviors)

Hầu như mọi cavebot đều tích hợp một giao diện viết kịch bản (**scripting interface**) cho phép người chơi tự bổ sung hành vi của riêng họ. Bạn có thể thiết kế giao diện này để người dùng khai báo các waypoint cần đi, danh sách phép cần tung hoặc vật phẩm cần nhặt. Ở những bot tiên tiến hơn, bạn có thể thiết kế hệ thống chọn mục tiêu, nhặt đồ, di chuyển và dụ quái linh hoạt nhất có thể để người chơi tự thêm các tính năng độc đáo. Nếu bạn triển khai tầng tự động hóa bằng **Lua**, các lập trình viên bên thứ ba có thể dễ dàng mở rộng và nâng cấp năng lực cho bot của bạn.

Thiết kế bot dễ viết script giúp san sẻ cực kỳ nhiều gánh nặng khỏi vai bạn, vì những lập trình viên khác cùng chơi tựa game đó có thể phát hành các bộ script bổ sung bãi săn mới và tối ưu hóa quy trình tự động hóa. Dịch vụ viết script như vậy rất phổ biến trong các cộng đồng botting, và nhiều người chơi thậm chí tạo và bán những bộ script chuyên nghiệp tích hợp trực tiếp với bot.

---

### Tự động hóa Chiến đấu với Warbot (Automating Combat with Warbots)

Một nhóm bot tự động khác được dùng cho chiến đấu **Người chơi đấu với Người chơi (PvP)**. Những **warbot** — hay **PvP bot** — sở hữu nhiều tính năng nằm ở ranh giới của nhóm hack phản xạ (responsive) hoặc ESP, vì chúng tập trung vào việc phản ứng tức thì trước sát thương hay chiêu thức đang lao tới, vạch trần kẻ địch ẩn thân và mang lại cho người chơi lợi thế áp đảo về mặt thông tin.

Các warbot tự động hoàn toàn khá hiếm gặp, nhưng trước đó tôi đã hé lộ sơ qua cách bạn có thể áp dụng các kỹ thuật tự động hóa để làm ra những bộ hồi máu thông minh hơn, dạy bot tung skillshot chuẩn xác hơn, và dự đoán đường chạy của đối thủ để chặn đứng chúng. Hãy cùng khám phá thêm một vài bản hack cực ngầu khác nằm ở giao điểm giữa phản xạ tự động, ESP và tự động hóa hoàn toàn.

:::note Ghi chú từ tác giả
Trong những tựa game thuần túy PvP, chẳng hạn như các chiến trường (battlegrounds) hoặc game chiến thuật thời gian thực (RTS), người chơi thường gọi thẳng chúng là **bots** luôn, vì chiến tranh (war) hay PvP là mục đích duy nhất của bot trong các game đó.
:::

#### Bot Tự động Dựng tường (Autowall Bots)

Nếu nhân vật của bạn sở hữu kỹ năng tạo ra một bức tường chắn tạm thời (như các tướng kiểm soát địa hình trong MOBA), bạn có thể lập trình một bot tự động chặn đường đối thủ ngay khi chúng bước vào hành lang hẹp. Bằng cách áp dụng cơ chế **hiệu chỉnh sai số**, bot có thể tự học xem nên đặt tường trước mặt kẻ địch khoảng cách bao xa là vừa đẹp. Với một chút sáng tạo kỹ thuật sâu hơn, bot thậm chí có thể tự học xem những kẻ địch nào có chiêu nhảy qua tường bằng cách quan sát xem mỗi đối thủ có thoát qua bức tường trước khi nó biến mất hay không.

#### Bot Tự động Bắn tỉa (Autosnipe Bots)

Đối với những nhân vật có kỹ năng định hướng tầm xa hoặc chiêu kết liễu toàn bản đồ (global execution spell), bạn có thể dùng tự động hóa để phát hiện thời điểm một kẻ địch ở tận đầu bên kia bản đồ đang còn thấp máu và tung chiêu kết liễu chúng. Bạn cũng có thể kết hợp **hiệu chỉnh sai số** để đoán chuẩn xác hơn vị trí cần ngắm bắn với các skillshot tầm xa. Nếu bạn không thể tính toán chính xác tuyệt đối lượng sát thương gây ra (do giáp, kháng phép hay bùa lợi thay đổi), hiệu chỉnh sai số còn có thể giúp bot tự xác định lượng sát thương thực tế của chiêu thức và tự điều chỉnh ngưỡng máu kích hoạt chiêu sao cho hợp lý.

#### Bot Tự động Thả diều (Autokite Bots)

Nếu bạn chơi một nhân vật chủ lực (carry) gây phần lớn sát thương ở cự ly gần hoặc trung bình, bạn có thể lập trình một bot để tự động thả diều kẻ địch. Sử dụng một tập các trạng thái tương tự như những gì một cavebot dùng để thả diều quái vật, bạn có thể tạo ra một bot tự động thả diều tướng địch ngay khi bạn ra lệnh tấn công chúng. Khi bạn ngừng nhắm vào kẻ địch, bot cũng tự ngừng thả diều. Bằng cách kết hợp **tìm kiếm A\***, bạn có thể nâng cấp cơ chế thả diều để luồn lách né tránh nhiều kẻ địch cùng lúc, hoặc — nếu bạn vừa muốn rút lui vừa muốn gây sát thương — dẫn đường cho cơ chế thả diều lùi dần về khu vực an toàn, chẳng hạn như căn cứ của đội bạn hoặc một vị trí trung lập.

:::concept Giải nghĩa Kỹ thuật: Chiến lược Kiến trúc Cavebot vs. Warbot
Mặc dù cùng sử dụng vòng lặp phản hồi, FSM và A\*, **Cavebot (Farming Bot)** và **Warbot (PvP Bot)** là hai bài toán kỹ thuật đối lập nhau về ràng buộc hệ thống:

| Tiêu chí Kiến trúc | Cavebot (PvE / Farming Bot) | Warbot (PvP Combat Bot) |
| :--- | :--- | :--- |
| **Chu kỳ vòng lặp (`FEEDBACK_LOOP_TIMEOUT`)** | Chậm – Trung bình ($50\text{–}250\,\text{ms}$). Ưu tiên ổn định lâu dài, ít tốn CPU khi treo nhiều tài khoản. | Cực nhanh ($1\text{–}16\,\text{ms}$, đồng bộ theo tick/frame game). Chậm vài khung hình là mất cơ hội né hoặc trượt skillshot. |
| **Kiến trúc trạng thái** | FSM nhiều tầng vĩ mô (Macro-states: *Deposit $\to$ Withdraw $\to$ Restock $\to$ Hunt $\to$ Loot*) + kịch bản Lua mở rộng. | Vi mô, phản xạ theo sự kiện (Micro-reactive / Event-driven): ưu tiên cắt chiêu, né đạn, combo dồn sát thương trong $< 100\,\text{ms}$. |
| **Bài toán Tìm đường (A\*)** | Bản đồ rộng lớn (hàng nghìn ô/đa giác), waypoint tĩnh kết hợp né chướng ngại vật; tối ưu đường đi ngắn nhất tới xác quái/NPC. | Bản đồ cục bộ hẹp nhưng biến động liên tục: hàm chi phí phải cộng thêm **bản đồ nhiệt nguy hiểm (Threat / Influence Map)** của tầm chiêu và vị trí nhiều kẻ địch để thả diều hoặc tìm góc khuất. |
| **Xử lý Sai số & Dự đoán** | Thích nghi chậm qua nhiều giờ (level up, lượng hồi máu, kiểm tra kẹt waypoint, đếm retry timeout). | Thích nghi theo giây (nội suy vận tốc, bù ping RTT, học thói quen né skillshot của từng đối thủ cụ thể trong trận). |
| **Mức độ Tự động & Rủi ro** | Tự động 100% (AFK nhiều ngày); rủi ro chính là bị kẹt địa hình hoặc bị hệ thống phân tích hành vi phát hiện lặp chu kỳ tuần hoàn (*bot-like telemetry*). | Thường dạng **bán tự động (human-in-the-loop)** hỗ trợ phản xạ/aim/kite; rủi ro lớn nhất là các phản xạ phi nhân tính (reaction time $< 50\,\text{ms}$ hoặc góc quay chuột tức thời). |
:::

---

## Lời kết (Closing Thoughts)

Đến thời điểm này, bạn đã có đủ hành trang để bắt tay vào tạo ra những con bot thực sự ấn tượng. Đừng lo lắng nếu bạn vẫn chưa cảm thấy hoàn toàn nhuần nhuyễn mọi kỹ thuật trong chương này; cách học tốt nhất vẫn là lao thẳng vào thực hành và bắt đầu lập trình thử nghiệm. Hãy tận dụng hàng nghìn dòng mã nguồn ví dụ đi kèm cuốn sách để khởi đầu nhanh chóng mà không phải viết lại mọi thứ từ con số không — và trên hết, hãy tận hưởng niềm vui sáng tạo!

Trong chương tiếp theo, tôi sẽ bàn về các phương thức giúp bot ẩn mình trước những **cơ chế chống gian lận (anti-cheat)** — những hệ thống phần mềm mà các tựa game sử dụng để phát hiện và ngăn chặn người dùng bot.

:::modern2026 Đánh giá Tổng thể 2026: Chương Có Giá trị Trường tồn Cao nhất Sách — Nền tảng cho AI Game, Automated QA & Robot học | status=valid
Xét toàn bộ cuốn *Game Hacking* (2016) dưới lăng kính kỹ thuật năm 2026, **Chương 11 là chương có giá trị trường tồn cao nhất sách (`status=valid`)**:

1. **Tính bất biến của nền tảng thuật toán:** Khác với các công cụ Windows 32-bit hay kỹ thuật đọc/ghi bộ nhớ thô (vốn chịu tác động mạnh từ ASLR 64-bit, kernel anti-cheat hay kiến trúc bảo vệ mới), toàn bộ tư duy **vòng lặp phản hồi khép kín (closed-loop feedback)**, **máy trạng thái ưu tiên hóa (FSM)**, **hiệu chỉnh sai số thích nghi (EMA / overheal anti-windup / latency compensation)** và **thuật toán tìm đường A\*** đều là những chân lý toán học và kỹ thuật phần mềm vượt thời gian.
2. **Giá trị ứng dụng hợp pháp & rộng mở năm 2026:**
   - **Phát triển AI trong Game (Game AI Engineering):** Mọi NPC thông minh, đồng đội AI hay boss chiến đấu trong các engine hiện đại đều vận hành trên cùng nguyên lý cảm biến $\to$ bộ ra quyết định (FSM / BT / GOAP / Utility) $\to$ bộ chấp hành $\to$ A\* trên NavMesh.
   - **Tự động hóa Kiểm thử Game (Automated Game QA Testing):** Các studio lớn năm 2026 xây dựng **QA Playtest Bots** dựa trên chính kiến trúc Chương 11 để tự động đi xuyên bản đồ tìm lỗi kẹt địa hình (NavMesh holes), cày thử nghiệm cân bằng kinh tế game (tương tự Cavebot + Depositor/Refiller), và kiểm tra tải máy chủ (soak testing) suốt hàng nghìn giờ thay cho nhân lực thủ công.
   - **Robot học & Điều khiển Tự hành (Robotics & Autonomous Systems):** Mô hình `Sensors -> State Controller -> Error Correction -> Actuators` cùng biến thể A\* (như D\* Lite, Hybrid A\*) chính là xương sống điều hướng của xe tự hành, drone và robot kho bãi công nghiệp hiện đại.
:::
