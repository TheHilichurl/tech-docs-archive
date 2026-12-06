# Chương 9: Sử dụng Nhận thức Ngoại cảm (ESP) để Phá bỏ Sương mù Chiến tranh

**Sương mù chiến tranh (Fog of war)** (thường được gọi tắt là *fog*) là một cơ chế mà các nhà phát triển game thường sử dụng để giới hạn khả năng nhận thức tình huống của người chơi và che giấu thông tin về môi trường trong game. Trong các tựa game đấu trường trực tuyến nhiều người chơi (MOBA), sương mù thường là sự thiếu hụt tầm nhìn theo đúng nghĩa đen, nhưng khái niệm này còn bao hàm bất kỳ sự thiếu hụt hoặc che khuất nào đối với thông tin gameplay quan trọng. Những nhân vật tàng hình, căn phòng tối tăm và kẻ địch ẩn nấp sau bức tường đều là các dạng của sương mù chiến tranh.

Người làm hack game (game hacker) có thể giảm bớt hoặc thậm chí loại bỏ hoàn toàn sương mù bằng cách sử dụng **ESP hack** — viết tắt của *extrasensory perception* (nhận thức ngoại cảm). Một bản ESP hack sử dụng kỹ thuật hooking, thao túng bộ nhớ hoặc kết hợp cả hai để ép game phải hiển thị những thông tin vốn bị ẩn đi. Các bản hack này khai thác thực tế là một số loại sương mù thường được triển khai ở **phía client (client-side)** thay vì phía server (server-side), đồng nghĩa với việc client của game vẫn đang nắm giữ thông tin (một phần hoặc toàn bộ) về những gì đang bị che giấu.

Trong chương này, bạn sẽ học cách triển khai nhiều loại ESP hack khác nhau. Đầu tiên, bạn sẽ học cách thắp sáng những môi trường tối tăm. Tiếp theo, bạn sẽ tạo ra "tầm nhìn X-quang" để nhìn xuyên tường. Cuối cùng, bạn sẽ tìm hiểu về zoom hack, tinh chỉnh màn hình hiển thị thông số (HUD) và các bản ESP hack đơn giản khác có thể phơi bày đủ loại thông tin hữu ích (nhưng bị ẩn) về tựa game bạn đang chơi.

---

## Kiến thức Nền tảng

Chương này đánh dấu bước chuyển từ giai đoạn phân tích, điều khiển và dịch ngược sang giai đoạn trực tiếp viết mã nguồn. Từ đây trở đi, bạn sẽ học cách tự tay lập trình các bản hack của riêng mình. Để giữ đúng trọng tâm, mọi kỹ thuật tôi đã trình bày từ đầu sách đến nay sẽ được xem là kiến thức nền tảng. Nếu bạn bắt gặp một kỹ thuật được sử dụng mà chưa nhớ rõ — chẳng hạn như quét bộ nhớ (memory scanning), đặt điểm ngắt bộ nhớ (memory breakpoint), hooking hay ghi bộ nhớ — hãy lật lại các chương liên quan để ôn tập thêm trước khi tiếp tục. Xuyên suốt nội dung chương, bạn sẽ thấy các ghi chú nhắc lại nơi có thể tra cứu từng chủ đề cụ thể.

Cụ thể hơn, chương này sẽ đề cập rất nhiều đến **Direct3D**. Trong mục *"Applying Jump Hooks and VF Hooks to Direct3D"* (Áp dụng Jump Hook và VF Hook cho Direct3D) ở trang 175, tôi đã giải thích cách hook vào vòng lặp vẽ (drawing loop) Direct3D của một game. Mã nguồn ví dụ đi kèm cuốn sách cung cấp sẵn một bộ công cụ Direct3D hooking hoàn chỉnh trong thư mục `GameHackingExamples/Chapter8_Direct3DHook`. Rất nhiều bản hack trong chương này được xây dựng dựa trên hook đó, và mã nguồn ví dụ của chúng nằm trong tệp `main.cpp` thuộc bộ mã Direct3D hook này. Bạn có thể chạy ứng dụng đã biên dịch tại `GameHackingExamples/Chapter8_DirectDApplication` (lưu ý trong sách gốc ghi là `GameHackingExamples/Chapter8_Direct3DApplication`) để quan sát các bản hack hoạt động thực tế trên một ứng dụng thử nghiệm.

---

## Phơi bày Chi tiết Ẩn với Lighthack

**Lighthack** làm tăng cường độ ánh sáng trong các môi trường tối, cho phép bạn nhìn rõ kẻ địch, rương kho báu, lối đi và mọi thứ khác vốn bị bóng tối che khuất. Ánh sáng thường là một hiệu ứng bề mặt mang tính thẩm mỹ được thêm vào tại tầng đồ họa (graphical layer) của game, và thông thường ta có thể sửa đổi trực tiếp hiệu ứng này thông qua một hook đặt tại tầng đồ họa.

Thiết lập ánh sáng tối ưu phụ thuộc vào góc quay camera, bố cục môi trường và thậm chí cả đặc tính riêng của từng game engine; bạn có thể can thiệp vào bất kỳ yếu tố nào trong số đó để tạo ra lighthack. Tuy nhiên, cách đơn giản nhất chỉ là thêm nhiều ánh sáng hơn vào căn phòng.

### Thêm một Nguồn sáng Môi trường Trung tâm

Tài nguyên trực tuyến đi kèm cuốn sách cung cấp hai ví dụ lighthack nhỏ. Ví dụ đầu tiên là hàm `enableLightHackDirectional()` trong `main.cpp`, được trình bày ở **Listing 9-1**.

```cpp
void enableLightHackDirectional(LPDIRECT3DDEVICE9 pDevice)
{
    D3DLIGHT9 light;
    ZeroMemory(&light, sizeof(light));
    light.Type = D3DLIGHT_DIRECTIONAL;
    light.Diffuse = D3DXCOLOR(0.5f, 0.5f, 0.5f, 1.0f);
    light.Direction = D3DXVECTOR3(-1.0f, -0.5f, -1.0f);
    pDevice->SetLight(0, &light);
    pDevice->LightEnable(0, TRUE);
}
```
*Listing 9-1: Một lighthack có hướng (directional lighthack)*

Đoạn mã này được gọi từ bên trong hook `EndScene()` và bổ sung ánh sáng cho khung cảnh bằng cách tạo ra một nguồn sáng có tên `light`. Mã đặt `light.Type` thành kiểu có hướng (`D3DLIGHT_DIRECTIONAL`), nghĩa là nguồn sáng sẽ hoạt động như một đèn rọi (spotlight) chiếu ánh sáng theo một hướng xác định. Tiếp đó, mã gán các giá trị đỏ, xanh lục và xanh dương (RGB) của `light.Diffuse` thành `0.5`, `0.5` và `0.5`, tạo cho ánh sáng độ phản chiếu màu trắng ngà khi hắt từ bề mặt vật thể. Kế tiếp, nó đặt `light.Direction` trỏ tới một vector hướng tùy ý trong không gian ba chiều. Cuối cùng, đoạn mã sử dụng Direct3D device của game để thiết lập nguồn sáng tại chỉ mục `0` và kích hoạt hiệu ứng chiếu sáng (`LightEnable(0, TRUE)`).

:::note Ghi chú từ tác giả
Trong ứng dụng ví dụ, nguồn sáng chiếu hướng lên trên và sang phải từ góc dưới bên trái của khung cảnh. Bạn có thể cần điều chỉnh hướng này tùy thuộc vào cách tựa game mục tiêu của bạn được dựng hình (render).
:::

Lưu ý rằng việc chèn nguồn sáng vào chỉ mục `0` hoạt động tốt trong bản thử nghiệm khái niệm (proof of concept) này, nhưng không phải lúc nào cũng hiệu quả. Các game thường định nghĩa sẵn nhiều nguồn sáng khác nhau, và việc ghi đè nguồn sáng của bạn vào đúng chỉ mục mà game đang sử dụng có thể làm hỏng các hiệu ứng chiếu sáng quan trọng. Trên thực tế, bạn nên thử gán chỉ mục là một con số lớn tùy ý. Tuy vậy, kiểu lighthack này vẫn tồn tại một nhược điểm: ánh sáng có hướng sẽ bị chặn bởi các vật thể như tường, sinh vật và địa hình, đồng nghĩa với việc bóng đổ (shadow) vẫn có thể xuất hiện. Ánh sáng có hướng phát huy tác dụng rất tốt trong không gian rộng mở, nhưng lại kém hiệu quả trong các hành lang quanh co chật hẹp hoặc hang động dưới lòng đất.

### Tăng Ánh sáng Môi trường Tuyệt đối

Phương pháp lighthack thứ hai, thể hiện qua hàm `enableLightHackAmbient()`, có mức độ can thiệp mạnh mẽ hơn nhiều so với **Listing 9-1**. Nó tác động lên cường độ ánh sáng ở phạm vi toàn cục (global) thay vì thêm một nguồn sáng phụ. Đoạn mã trông như sau:

```cpp
void enableLightHackAmbient(LPDIRECT3DDEVICE9 pDevice)
{
    pDevice->SetRenderState(D3DRS_AMBIENT, D3DCOLOR_XRGB(100, 100, 100));
}
```

Bản lighthack này thiết lập ánh sáng môi trường tuyệt đối (được chỉ định bằng cách truyền `D3DRS_AMBIENT` vào hàm `SetRenderState()`) thành màu trắng có cường độ trung bình. Macro `D3DCOLOR_XRGB` thiết lập cường độ đó bằng cách nhận giá trị `100` làm tham số cho ba kênh màu đỏ, xanh lục và xanh dương. Thao tác này thắp sáng mọi vật thể bằng một nguồn sáng trắng đa hướng (omnidirectional), phơi bày hiệu quả toàn bộ khung cảnh nhưng đổi lại sẽ làm mất đi bóng đổ và các chi tiết dựa trên độ tương phản ánh sáng.

### Tạo các Loại Lighthack Khác

Có rất nhiều cách khác để tạo lighthack, nhưng chúng khác nhau tùy theo từng game. Một cách sáng tạo để tác động lên ánh sáng trong game là **NOP** đoạn mã mà game dùng để gọi hàm `device->SetRenderState()`. Vì hàm này được dùng để thiết lập cường độ ánh sáng môi trường toàn cục, việc vô hiệu hóa các lệnh gọi tới nó sẽ giữ Direct3D ở thiết lập ánh sáng mặc định và khiến mọi thứ trở nên rõ ràng. Đây có lẽ là loại lighthack mạnh mẽ nhất, nhưng nó đòi hỏi bot của bạn phải biết chính xác địa chỉ đoạn mã xử lý ánh sáng để chèn NOP.

Ngoài ra còn có các lighthack dựa trên bộ nhớ (memory-based lighthack). Trong một số game, người chơi và sinh vật phát ra ánh sáng với màu sắc và cường độ khác nhau, thường phụ thuộc vào các thuộc tính như trang bị, thú cưỡi hoặc phép thuật đang kích hoạt. Nếu nắm được cấu trúc danh sách sinh vật (creature list) của game, bạn có thể sửa đổi trực tiếp các giá trị quy định mức phát sáng của một sinh vật.

Ví dụ, hãy tưởng tượng một tựa game nơi các nhân vật phát ra quầng sáng xanh lam khi chịu tác dụng của phép hồi máu hoặc cường hóa. Ở đâu đó trong bộ nhớ của game tồn tại các giá trị gắn với từng sinh vật để báo cho game biết màu sắc và cường độ ánh sáng mà sinh vật đó cần phát ra. Nếu tìm được những giá trị này trong bộ nhớ, bạn có thể sửa đổi chúng để mọi sinh vật thực chất trở thành những quả cầu phát sáng. Loại lighthack này thường được dùng trong các game phong cách 2D nhìn từ trên xuống (top-down), vì quầng sáng quanh từng sinh vật vừa tạo hiệu ứng thẩm mỹ thú vị vừa soi sáng những khu vực quan trọng trên màn hình. Tuy nhiên, trong game 3D, kiểu hack này chỉ biến các sinh vật thành những khối sáng lơ lửng chạy qua chạy lại.

Bạn cũng có thể hook hàm thành viên `SetLight()` tại chỉ mục **51** trong bảng hàm ảo (VF table) của Direct3D device trong game. Khi đó, mỗi lần hàm callback của hook được gọi, bạn có thể chỉnh sửa các thuộc tính của cấu trúc ánh sáng `D3DLIGHT9` vừa chặn được trước khi chuyển tiếp nó cho hàm gốc. Chẳng hạn, bạn có thể đổi mọi nguồn sáng sang loại `D3DLIGHT_POINT`, khiến tất cả nguồn sáng hiện có trong game tỏa sáng ra mọi hướng như một bóng đèn sợi đốt. Loại lighthack này rất mạnh và chính xác, nhưng có thể tạo ra những hình ảnh khá kỳ dị. Nó cũng dễ bị vô hiệu trong các môi trường hoàn toàn không có nguồn sáng sẵn, và các vật cản đặc (opaque) vẫn sẽ chặn ánh sáng điểm.

Lighthack rất hữu ích, nhưng chúng không thể phơi bày mọi thứ. Nếu thông tin bị che khuất bởi một vật cản vật lý thay vì bóng tối, bạn sẽ cần đến **wallhack** để nhìn thấy nó.

:::concept Giải nghĩa Kỹ thuật: Đường ống Dựng hình Cố định (Fixed-Function Pipeline) & Chiếu sáng trong Direct3D 9
Trong thế hệ Direct3D 9 (và OpenGL 1.x–2.x), GPU sử dụng mô hình **Fixed-Function Pipeline (FFP)** — một chuỗi các bước xử lý đồ họa được phần cứng cố định sẵn, nơi lập trình viên điều khiển hành vi dựng hình bằng cách bật/tắt các công tắc trạng thái toàn cục thay vì tự viết mã Shader:

1. **Quản lý Trạng thái qua `SetRenderState(State, Value)`**: Direct3D 9 lưu một bảng trạng thái máy (state machine) bên trong `IDirect3DDevice9`. Khi gọi `SetRenderState(D3DRS_AMBIENT, color)`, ta đang sửa trực tiếp thanh ghi màu nền môi trường trong công thức tính sáng mặc định của FFP:
   $$\text{Color}_{\text{lit}} = \text{Ambient}_{\text{global}} \times \text{Material}_{\text{ambient}} + \sum_{i} \text{Light}_i(\text{Diffuse}, \text{Specular}, \text{Attenuation})$$
   Do `D3DRS_AMBIENT` không phụ thuộc vào góc pháp tuyến bề mặt ($\vec{N}$) hay hướng tia sáng ($\vec{L}$), nó chiếu sáng đều mọi điểm ảnh kể cả mặt khuất.
2. **Định nghĩa Nguồn sáng `D3DLIGHT9` & `SetLight(Index, &light)`**:
   - `D3DLIGHT_DIRECTIONAL`: Nguồn sáng đặt ở vô cực (như mặt trời), chỉ cần vector hướng `Direction`, không bị suy giảm theo khoảng cách.
   - `D3DLIGHT_POINT`: Nguồn sáng điểm đặt tại tọa độ `Position`, tỏa đều mọi hướng và suy giảm theo khoảng cách (`Attenuation0/1/2`).
   - Do `SetLight` nằm ở slot thứ **51** và `EndScene` nằm ở slot thứ **42** trong vtable của `IDirect3DDevice9` (tính theo thứ tự khai báo giao diện COM trong `d3d9.h`, kế thừa từ `IUnknown` gồm 3 hàm đầu), việc hook VFT cho phép bot can thiệp trạng thái GPU ngay trước khi khung hình kết thúc hoặc ngay lúc game nạp tham số đèn.
:::

---

## Phơi bày Kẻ địch Lén lút với Wallhack

Bạn có thể sử dụng **wallhack** để hiển thị những kẻ địch đang ẩn nấp sau tường, sàn nhà và các vật cản khác. Có vài cách để tạo ra loại hack này, nhưng phương pháp phổ biến nhất tận dụng một cơ chế dựng hình gọi là **z-buffering**.

### Dựng hình với Cơ chế Z-Buffering

Hầu hết các engine đồ họa, bao gồm cả Direct3D, đều hỗ trợ **z-buffering** — một kỹ thuật đảm bảo rằng khi có nhiều vật thể chồng lấn lên nhau trong khung cảnh, chỉ vật thể nằm trên cùng (gần mắt người nhìn nhất) mới được vẽ ra. Z-buffering hoạt động bằng cách "vẽ" khung cảnh vào một mảng hai chiều mô tả khoảng cách từ vật thể tại mỗi điểm ảnh (pixel) trên màn hình tới người quan sát. Hãy hình dung các chỉ số của mảng giống như các trục tọa độ: chúng tương ứng với trục $x$ (trái và phải) và trục $y$ (lên và xuống) cho từng pixel trên màn hình. Mỗi giá trị lưu bên trong ô mảng chính là giá trị trục $z$ (độ sâu) của pixel đó.

Khi một vật thể mới xuất hiện, việc nó có thực sự được vẽ lên màn hình hay không sẽ do mảng z-buffer quyết định. Nếu vị trí ứng với tọa độ $x$ và $y$ của vật thể đó đã có dữ liệu trong mảng, điều đó có nghĩa là đã có một vật thể khác nằm tại pixel đó trên màn hình. Vật thể mới sẽ chỉ xuất hiện nếu nó có giá trị trục $z$ **nhỏ hơn** (tức là nằm gần người quan sát hơn) so với pixel đang lưu sẵn tại đó. Khi toàn bộ khung cảnh đã được vẽ xong vào mảng, kết quả sẽ được đẩy (flush) ra màn hình.

Để minh họa cho cơ chế này, hãy tưởng tượng một không gian ba chiều cần được vẽ lên một khung vẽ hai chiều bởi một game có kích thước viewport là $4\times 4$ pixel. Lúc ban đầu, z-buffer cho kịch bản này sẽ trông giống như **Hình 9-1**.

![Hình 9-1: Một z-buffer rỗng](./assets/figures/fig-9-1.png)

Để bắt đầu, game vẽ một nền màu xanh dương phủ kín toàn bộ viewport và nằm ở vị trí xa nhất có thể trên trục $z$; giả sử giá trị $z$ lớn nhất là `100`. Tiếp theo, game vẽ một hình vuông màu đỏ kích thước $2\times 2$ pixel tại vị trí `(0,0)` với độ sâu $z = 5$. Cuối cùng, game vẽ một hình vuông màu xanh lục kích thước $2\times 2$ pixel tại vị trí `(1,1)` với độ sâu $z = 3$. Lúc này, z-buffer sẽ trông giống như **Hình 9-2**.

![Hình 9-2: Một z-buffer đã được điền dữ liệu](./assets/figures/fig-9-2.png)

Z-buffer đã xử lý gọn gàng các vật thể chồng lấn dựa trên vị trí trục $z$ của chúng. Hình vuông màu xanh lục nằm gần nhất trên trục $z$ đè lên một phần hình vuông màu đỏ nằm xa hơn một chút, và cả hai hình vuông đều nằm đè lên nền xanh dương ở rất xa phía sau.

Cơ chế này cho phép game cứ thế vẽ bản đồ, người chơi, sinh vật, chi tiết môi trường và hiệu ứng hạt mà không cần bận tâm trước xem thứ gì thực sự lọt vào tầm mắt người chơi. Đây là một bước tối ưu hóa khổng lồ cho các nhà phát triển game, nhưng đồng thời cũng mở ra một bề mặt tấn công (area of attack) rất lớn. Bởi vì mọi mô hình trong game luôn được gửi tới engine đồ họa để xử lý, bạn có thể dùng hook để phát hiện những đối tượng mà lẽ ra người chơi không thể nhìn thấy.

### Tạo một Direct3D Wallhack

Bạn có thể tạo ra các wallhack thao túng z-buffering trong Direct3D bằng cách đặt hook lên hàm `DrawIndexedPrimitive()` — hàm được gọi mỗi khi game vẽ một mô hình 3D lên màn hình. Khi mô hình của một kẻ địch được vẽ, loại wallhack này sẽ tắt z-buffering, gọi hàm gốc để vẽ mô hình, rồi bật lại z-buffering. Thao tác này khiến mô hình kẻ địch được vẽ đè lên trên mọi thứ khác trong khung cảnh, bất kể vật cản nào đang chắn phía trước nó. Một số wallhack còn có thể tô các mô hình chỉ định bằng một màu thuần (solid color), chẳng hạn màu đỏ cho kẻ địch và màu xanh lục cho đồng minh.

#### Bật/Tắt Z-Buffering

Đoạn Direct3D hook trong tệp `main.cpp` thuộc thư mục `GameHackingExamples/Chapter8_Direct3DHook` có chứa một ví dụ wallhack trong hàm `onDrawIndexedPrimitive()`:

```cpp
void onDrawIndexedPrimitive(
    DirectXHook* hook,
    LPDIRECT3DDEVICE9 device,
    D3DPRIMITIVETYPE primType,
    INT baseVertexIndex, UINT minVertexIndex,
    UINT numVertices, UINT startIndex, UINT primCount)
{
    if (numVertices == 24 && primCount == 12) {
        // it's an enemy, do the wallhack
    }
}
```

Hàm này đóng vai trò là callback cho hook đặt tại hàm `DrawIndexedPrimitive()` ở chỉ mục VF **82** của Direct3D device trong game. Mọi mô hình mà game vẽ đều đi qua hàm này, kèm theo các thuộc tính đặc trưng của từng mô hình. Bằng cách kiểm tra một tập con các thuộc tính đó — cụ thể là hai giá trị `numVertices` và `primCount` — hook phát hiện được thời điểm một mô hình kẻ địch chuẩn bị được vẽ và kích hoạt wallhack. Trong ví dụ này, cặp giá trị đại diện cho mô hình kẻ địch là `24` và `12`.

Phép màu thực sự diễn ra bên trong câu lệnh `if()`. Chỉ với vài dòng mã, wallhack vẽ mô hình theo cách bỏ qua hoàn toàn z-buffering như sau:

```cpp
device->SetRenderState(D3DRS_ZENABLE, false); // disable z-buffering
DirectXHook::origDrawIndexedPrimitive(        // draw model
    device, primType, baseVertexIndex,
    minVertexIndex, numVertices, startIndex, primCount);
device->SetRenderState(D3DRS_ZENABLE, true);  // enable z-buffering
```

Hiểu một cách đơn giản, đoạn mã này tắt z-buffering khi vẽ mô hình kẻ địch và bật lại ngay sau đó. Khi z-buffering bị tắt, kẻ địch sẽ được vẽ đè lên phía trước tất cả mọi thứ.

#### Thay đổi Texture của Kẻ địch

Khi một mô hình được dựng lên màn hình, một **texture** (vân bề mặt) sẽ được dùng để bọc lấy mô hình đó. Texture là những hình ảnh 2D được trải căng lên xung quanh các mô hình 3D nhằm tạo màu sắc và hoa văn cấu thành nên hình khối nghệ thuật của mô hình. Để thay đổi diện mạo của kẻ địch khi nó được vẽ qua wallhack của bạn, bạn có thể ép nó sử dụng một texture khác, như trong ví dụ sau:

```cpp
// when hook initializes
LPDIRECT3DTEXTURE9 red;
D3DXCreateTextureFromFile(device, "red.png", &red);

// just before drawing the primitive
device->SetTexture(0, red);
```

Khối mã đầu tiên nạp texture từ tệp trên đĩa và chỉ thực thi đúng một lần — khi hook khởi tạo. Trong mã nguồn đầy đủ của ví dụ, việc này nằm trong hàm `initialize()`, vốn được gọi ở lần đầu tiên callback của hook `EndScene()` thực thi. Khối mã thứ hai chạy ngay trước lời gọi tới hàm gốc `DrawIndexedPrimitive()` bên trong wallhack, khiến mô hình được vẽ bằng texture tùy chỉnh đó.

:::concept Giải nghĩa Kỹ thuật: Cơ chế Z-Buffering (Depth Test vs. Depth Write) & Kỹ thuật Chams
Để hiểu trọn vẹn cơ chế wallhack trong Direct3D, cần phân biệt hai thao tác trên bộ đệm độ sâu (**Depth Buffer / Z-Buffer**, thường lưu giá trị chuẩn hóa $z_{\text{ndc}} \in [0.0, 1.0]$ với độ chính xác 24-bit cùng 8-bit Stencil theo định dạng `D24S8`):

1. **`D3DRS_ZENABLE` (Depth Testing)**: Khi bật (`D3DZB_TRUE` / `TRUE`), với mỗi fragment (pixel ứng viên) do Rasterizer tạo ra, GPU so sánh độ sâu của fragment mới ($z_{\text{frag}}$) với giá trị đang lưu tại tọa độ tương ứng trong Z-Buffer ($z_{\text{stored}}$) theo hàm so sánh `D3DRS_ZFUNC` (mặc định là `D3DCMP_LESSEQUAL`: tức $z_{\text{frag}} \le z_{\text{stored}}$ thì mới cho phép vẽ). Khi bạn đặt `SetRenderState(D3DRS_ZENABLE, FALSE)`, phép kiểm tra này bị bỏ qua hoàn toàn — mọi pixel của mô hình kẻ địch đều vượt qua bài kiểm tra và ghi thẳng lên Framebuffer bất chấp bức tường phía trước đang có $z_{\text{stored}}$ nhỏ hơn.
2. **`D3DRS_ZWRITEENABLE` (Depth Writing) & Chams Hai Lượt (Two-Pass Chams)**: Nếu chỉ tắt `D3DRS_ZENABLE` và vẽ lại bằng texture màu đỏ, khi kẻ địch đứng *ngoài* tầm nhìn bị khuất thì cả thân hình sẽ màu đỏ, nhưng khi kẻ địch đứng *trước mặt* bạn, nó cũng bị phủ màu đỏ gây mất tự nhiên. Do đó, các bản hack **Chams** chuyên nghiệp thường vẽ **2 lượt**:
   - **Lượt 1** (phần bị khuất sau tường): Tắt `D3DRS_ZENABLE = FALSE` (và thường tắt cả `D3DRS_ZWRITEENABLE = FALSE` để không làm sai lệch Z-Buffer cho các vật thể vẽ sau), gán texture màu đỏ/vàng (hoặc tắt đèn `D3DRS_LIGHTING = FALSE`), gọi `origDrawIndexedPrimitive`.
   - **Lượt 2** (phần lộ diện trước mặt): Bật lại `D3DRS_ZENABLE = TRUE` và `D3DRS_ZWRITEENABLE = TRUE`, gán texture màu xanh lục (hoặc khôi phục texture gốc của game), gọi `origDrawIndexedPrimitive` lần hai. Kết quả: phần cơ thể bị tường che có màu đỏ, phần nhô ra ngoài tường có màu xanh lục.
:::

### Lấy Dấu vân tay (Fingerprinting) cho Mô hình Cần Phơi bày

Phần hóc búa nhất khi tạo một wallhack tốt là tìm ra đúng cặp giá trị `numVertices` và `primCount`. Để làm được việc này, bạn có thể viết một công cụ ghi nhận (log) mọi tổ hợp duy nhất của hai biến này và cho phép bạn duyệt qua danh sách đó bằng bàn phím. Mã nguồn chạy sẵn cho công cụ này sẽ không có ích nhiều trên ứng dụng ví dụ nhỏ của chương, nhưng tôi sẽ cung cấp cho bạn chi tiết triển khai ở mức tổng quan.

Đầu tiên, trong phạm vi toàn cục (global scope), bạn khai báo một cấu trúc (`struct`) chứa các thành viên để lưu trữ:

- `numVertices` và `primCount`
- Một `std::set` chứa cấu trúc này (gọi là `seenParams`)
- Một thực thể của cấu trúc này (gọi là `currentParams`)

Do `std::set` yêu cầu có bộ so sánh (comparator) cho kiểu cấu trúc tự định nghĩa, bạn cũng cần khai báo một hàm tử so sánh (comparison functor) gọi `memcmp()` để đối chiếu hai cấu trúc với nhau. Mỗi lần callback `DrawIndexedPrimitive()` được gọi, công cụ của bạn sẽ tạo một đối tượng cấu trúc chứa các giá trị vừa chặn được rồi truyền vào hàm `seenParams.insert()`, hàm này chỉ chèn cặp tham số vào danh sách nếu cặp đó chưa tồn tại.

Sử dụng hàm Windows API `GetAsyncKeyState()`, bạn có thể phát hiện thời điểm phím cách (spacebar) được nhấn và thực thi đoạn mã giả tương tự như sau:

```cpp
auto current = seenParams.find(currentParam);
if (current == seenParams.end())
    current = seenParams.begin();
else
    current++;
currentParams = *current;
```

Đoạn mã này sẽ chuyển `currentParams` sang cặp giá trị kế tiếp trong `seenParams` mỗi khi phím cách được nhấn. Khi đã có đoạn mã này, bạn có thể áp dụng logic tương tự wallhack để đổi texture của những mô hình khớp với `currentParams.numVertices` và `currentParams.primCount`. Công cụ cũng có thể vẽ trực tiếp hai giá trị đó lên màn hình để bạn quan sát và ghi chép lại.

Với một công cụ như vậy, việc tìm đúng các mô hình mục tiêu trở nên hết sức đơn giản: bạn chỉ cần mở game ở một chế độ mà nhân vật không bị chết (đấu tập với bạn bè, chế độ tùy chỉnh v.v.), chạy bot và nhấn phím cách lần lượt cho đến khi từng mô hình bạn cần đều sáng lên nổi bật. Khi đã có trong tay các giá trị cho mô hình mục tiêu, bạn chỉ việc sửa lại điều kiện kiểm tra `numVertices` và `primCount` trong wallhack để nó biết cần làm nổi bật những mô hình nào.

:::note Ghi chú từ tác giả
Các mô hình nhân vật thường được ghép từ nhiều mô hình nhỏ tương ứng với từng bộ phận cơ thể, và game cũng hay hiển thị các mô hình khác nhau của cùng một nhân vật tùy theo khoảng cách (mức độ chi tiết — LOD). Điều đó có nghĩa là một game có thể có tới 20 mô hình hoặc hơn chỉ cho một loại nhân vật. Ngay cả trong trường hợp đó, việc chỉ chọn ra một mô hình (chẳng hạn phần thân trên — torso của kẻ địch) để hiển thị trong wallhack thường cũng đã đủ dùng.
:::

:::concept Giải nghĩa Kỹ thuật: Fingerprinting Mô hình 3D qua `DrawIndexedPrimitive` & `Stride`
Trong thực tế lập trình game Direct3D 9, chỉ kiểm tra `numVertices` và `primCount` đôi khi vẫn gây nhận diện nhầm (false positive) nếu hai vật thể khác nhau (ví dụ một thùng gỗ và thân nhân vật) tình cờ có cùng số đỉnh và số tam giác. Để "lấy dấu vân tay" (**Model Recognition / Stride Logger**) chính xác hơn, các công cụ chuyên nghiệp sử dụng thêm thông tin từ **Vertex Buffer Stream**:

1. **Ý nghĩa các tham số trong `DrawIndexedPrimitive`**:
   - `NumVertices`: Tổng số đỉnh (vertices) trong đoạn bộ đệm đỉnh đang được tham chiếu để vẽ lượt gọi này (`Draw Call`).
   - `primCount` (`PrimitiveCount`): Số lượng hình cơ sở (thường là số tam giác — `D3DPT_TRIANGLELIST`) được lắp ghép từ Index Buffer.
   - `StartIndex` & `BaseVertexIndex`: Vị trí bắt đầu trong Index Buffer và độ lệch đỉnh (hữu ích khi nhiều mesh được gộp chung vào một Vertex/Index Buffer lớn).
2. **`Stride` (Kích thước mỗi Đỉnh tính bằng Byte)**: Gọi `device->GetStreamSource(0, &pStreamData, &OffsetInBytes, &Stride)` bên trong hook `DrawIndexedPrimitive()`. Một mô hình nhân vật có xương (skinned mesh) thường chứa vị trí (XYZ), pháp tuyến (Normal), tọa độ UV, trọng số xương (Bone Weights/Indices) nên có `Stride` lớn (ví dụ `32`, `36`, `44` hoặc `52` bytes), khác hẳn với `Stride` của các khối cảnh tĩnh hay UI (`16`, `20`, `24` bytes). Kết hợp bộ ba `(Stride, numVertices, primCount)` giúp phân tách chính xác mô hình nhân vật, vũ khí hoặc đầu (headshot hitbox) ở từng cấp độ LOD (Level of Detail).
:::

---

## Mở rộng Tầm nhìn với Zoomhack

Nhiều tựa game thuộc thể loại MOBA và chiến thuật thời gian thực (RTS) sử dụng góc nhìn 3D từ trên xuống (top-down) khiến chúng miễn nhiễm với wallhack. Chúng cũng dùng bóng tối trên bản đồ như một dạng sương mù chiến tranh, nhưng việc thắp sáng các vùng tối bằng lighthack không đem lại thêm thông tin gì; các mô hình ẩn trong sương mù chỉ có server game mới biết, chứ không tồn tại trên client.

Phong cách thiết kế này khiến phần lớn các loại ESP hack trở nên vô dụng: có rất ít thông tin ẩn chưa biết để phơi bày, nên các bản hack này chỉ giúp mở rộng góc quan sát những thông tin bạn vốn đã có thể nhìn thấy. Tuy nhiên, có một loại ESP hack vẫn tỏ ra cực kỳ hữu ích: **zoomhack** cho phép bạn thu nhỏ camera ra xa hơn nhiều so với giới hạn thông thường của game, từ đó bao quát một phần rộng lớn của bản đồ mà lẽ ra bạn không thể nhìn thấy — qua đó lách qua khả năng miễn nhiễm wallhack và lighthack của game.

### Sử dụng Zoomhack bằng Kỹ thuật NOP

Các game MOBA và RTS thường cho phép người chơi thu phóng camera trong một biên độ giới hạn nhất định. Loại zoomhack đơn giản nhất là tìm giá trị của **hệ số thu phóng (zoom factor)** — một hệ số nhân thay đổi theo mức zoom, thường có kiểu `float` hoặc `double` — rồi ghi đè nó bằng một giá trị lớn hơn.

Để tìm hệ số thu phóng, hãy mở Cheat Engine và quét tìm một giá trị `float` với giá trị khởi tạo chưa biết (*unknown initial value*). (Để ôn lại về Cheat Engine, hãy xem mục *"Cheat Engine’s Memory Scanner"* ở trang 5.) Với các lần quét lại (rescan), hãy lặp lại quy trình sau cho đến khi chỉ còn lại vài giá trị ứng viên:

1. Chuyển sang cửa sổ game và phóng to camera vào gần (zoom in).
2. Tìm kiếm giá trị **tăng lên** (*increased value*) trong Cheat Engine.
3. Chuyển sang cửa sổ game và thu nhỏ camera ra xa (zoom out).
4. Tìm kiếm giá trị **giảm xuống** (*decreased value*) trong Cheat Engine.

Hãy cố gắng thu hẹp danh sách kết quả xuống còn duy nhất một tùy chọn. Để xác nhận giá trị còn lại chính là hệ số thu phóng, hãy đóng băng (freeze) nó trong Cheat Engine và quan sát cách camera phản hồi trong game; đóng băng đúng giá trị sẽ làm vô hiệu hóa thao tác zoom. Nếu không tìm thấy hệ số thu phóng bằng tìm kiếm kiểu `float`, hãy thử lại với kiểu `double`. Nếu cả hai lần tìm đều thất bại, hãy thử lặp lại nhưng đảo ngược quy ước: gắn việc zoom in với giá trị giảm xuống và zoom out với giá trị tăng lên. Khi đã tìm thấy hệ số thu phóng trong bộ nhớ, bạn có thể viết một bot nhỏ để ghi đè lên nó bằng mức zoom phù hợp nhất với mình.

Các bản zoomhack nâng cao hơn sẽ **NOP** đoạn mã trong game chịu trách nhiệm đảm bảo hệ số thu phóng nằm trong một khoảng giới hạn định sẵn. Bạn có thể tìm thấy đoạn mã này bằng OllyDbg. Hãy đặt một điểm ngắt ghi bộ nhớ (*memory on-write breakpoint*) lên địa chỉ chứa hệ số thu phóng, thực hiện thao tác zoom trong game để kích hoạt breakpoint, rồi kiểm tra đoạn mã tại vị trí ngắt. (Để rèn luyện kỹ năng đặt memory breakpoint trong OllyDbg, hãy xem lại mục *"Controlling OllyDbg Through the Command Line"* ở trang 43.) Bạn sẽ thấy đoạn mã đã sửa đổi hệ số thu phóng. Đoạn mã giới hạn zoom thường rất dễ nhận ra: các hằng số khớp với mức zoom tối thiểu và tối đa là dấu hiệu lộ liễu không thể nhầm lẫn.

Nếu không tìm thấy đoạn mã giới hạn bằng cách này, rất có thể giới hạn zoom được áp dụng tại thời điểm đồ họa được vẽ lại theo mức zoom mới, thay vì tại thời điểm hệ số thu phóng thay đổi. Trong trường hợp đó, hãy chuyển breakpoint của bạn sang dạng đọc bộ nhớ (*memory on-read*) và tìm kiếm những dấu hiệu tương tự.

### Khám phá Sơ bộ về Zoomhack bằng Hooking

Bạn cũng có thể tạo zoomhack bằng cách đặt một Direct3D hook lên hàm `device->SetTransform(type, matrix)`, nhưng cách này đòi hỏi sự hiểu biết sâu sắc về cách game thiết lập góc nhìn (perspective) của người chơi. Có nhiều cách khác nhau để quản lý góc nhìn, nhưng mức độ zoom thường được kiểm soát thông qua phép biến đổi góc nhìn (**view**, với kiểu biến đổi `D3DTS_VIEW`) hoặc phép biến đổi chiếu (**projection**, với kiểu biến đổi `D3DTS_PROJECTION`).

Việc thao túng chính xác các ma trận biến đổi điều khiển view và projection đòi hỏi kiến thức khá chuyên sâu về toán học đứng sau đồ họa 3D, vì vậy tôi luôn né tránh phương pháp này bằng mọi giá — và thực tế tôi cũng chưa bao giờ gặp khó khăn gì khi chỉ thao tác trực tiếp lên biến hệ số thu phóng. Tuy nhiên, nếu bạn hứng thú với kiểu hack này, tôi khuyên bạn nên đọc một cuốn sách lập trình game 3D để nắm vững toán học 3D trước đã.

Dẫu vậy, đôi khi ngay cả một bản zoomhack cũng chưa đủ. Một số thông tin hữu ích có thể vẫn ẩn bên trong trạng thái nội bộ của game, hoặc đơn giản là quá khó để người chơi tự tính toán trong tích tắc. Với những tình huống như thế, **màn hình hiển thị thông số (HUD)** chính là công cụ bạn cần.

---

## Hiển thị Dữ liệu Ẩn bằng HUD

**Heads-up display (HUD)** là một loại ESP hack hiển thị các thông tin quan trọng của game trên một lớp phủ (overlay). HUD thường có giao diện tương tự hệ thống hiển thị sẵn của game để cung cấp những dữ liệu như lượng đạn còn lại, bản đồ thu nhỏ (mini-map), lượng máu hiện tại, thời gian hồi chiêu của các kỹ năng đang kích hoạt v.v. HUD thường trình bày dữ liệu lịch sử hoặc dữ liệu tổng hợp, và chúng được sử dụng phổ biến nhất trong các tựa game nhập vai trực tuyến nhiều người chơi (MMORPG). Phần lớn HUD hiển thị dưới dạng văn bản, nhưng một số cũng chứa ảnh sprite, hình khối và các hiệu ứng trực quan nhỏ khác.

Loại HUD bạn có thể tạo ra phụ thuộc vào những dữ liệu đang sẵn có trong game. Các điểm dữ liệu phổ biến bao gồm:

- Lượng kinh nghiệm nhận được mỗi giờ (`exp/h`)
- Số sinh vật tiêu diệt được mỗi giờ (`KPH` — *Kills Per Hour*)
- Sát thương gây ra mỗi giây (`DPS` — *Damage Per Second*)
- Lượng vàng nhặt được mỗi giờ (`GPH` — *Gold Per Hour*)
- Lượng hồi máu mỗi phút
- Thời gian ước tính cho đến khi lên cấp tiếp theo
- Tổng số vàng đã chi cho vật phẩm tiêu hao (supplies)
- Tổng giá trị quy ra vàng của các vật phẩm đã nhặt được

Những bản HUD tùy chỉnh cao cấp hơn có thể hiển thị cả các bảng lớn liệt kê từng vật phẩm đã nhặt, lượng vật phẩm tiêu hao đã dùng, số lượt tiêu diệt ứng với từng loại sinh vật, và tên của những người chơi vừa mới lướt qua gần đây.

Ngoài những gì bạn đã học về đọc bộ nhớ, hook engine đồ họa và hiển thị dữ liệu tùy biến, không còn nhiều điều phức tạp khác để hướng dẫn về cách tạo một HUD. Đa số game có kiến trúc đủ đơn giản để bạn dễ dàng trích xuất hầu hết thông tin cần thiết từ bộ nhớ. Sau đó, bạn chỉ cần thực hiện vài phép tính theo giờ, tính phần trăm hoặc tính tổng cơ bản để đưa dữ liệu về dạng dễ đọc.

### Tạo một HUD Theo dõi Kinh nghiệm

Hãy tưởng tượng bạn muốn một HUD hiển thị cấp độ hiện tại, lượng kinh nghiệm kiếm được mỗi giờ và bạn sẽ phải chơi thêm bao lâu nữa mới lên cấp. Trước tiên, bạn có thể dùng Cheat Engine để tìm các biến lưu trữ cấp độ và lượng kinh nghiệm của mình. Khi đã có hai giá trị đó, bạn có thể sử dụng thuật toán đặc thù của game hoặc một bảng tra cứu kinh nghiệm cố định (hardcoded experience table) để tính lượng kinh nghiệm cần thiết nhằm đạt cấp độ tiếp theo.

Một khi đã biết cần bao nhiêu kinh nghiệm để lên cấp, bạn có thể tính lượng kinh nghiệm mỗi giờ. Viết dưới dạng mã giả (pseudocode), quá trình đó trông như sau:

```cpp
// ví dụ này giả định thời gian được lưu theo đơn vị mili-giây
// nếu tính bằng giây, hãy bỏ phần "1000 * "
timeUnitsPerHour = 1000 * 60 * 60
timePassed = (currentTime - startTime)
timePassedToHourRatio = timeUnitsPerHour / timePassed   // ①
expGained = (currentExp - startExp)                     // ②
hourlyExp = expGained * timePassedToHourRatio
remainingExp = nextExp - currentExp                     // ③
hoursToGo = remainingExp / hourlyExp                    // ④
```

Để tìm lượng kinh nghiệm mỗi giờ `hourlyExp`, bạn lưu lại lượng kinh nghiệm và mốc thời gian ngay khi HUD mới khởi động; đó lần lượt là `startExp` và `startTime`. Ví dụ này cũng giả định `currentLevel` và `currentExp` đã được xác định từ trước, trong đó `currentLevel` là cấp độ hiện tại của nhân vật và `currentExp` là lượng kinh nghiệm hiện tại.

Với những giá trị này, `hourlyExp` được tính bằng cách lấy tỷ lệ **①** giữa số đơn vị thời gian trong một giờ với khoảng thời gian đã trôi qua, rồi nhân với lượng kinh nghiệm đã kiếm được kể từ `startTime` **②**. Trong trường hợp này, đơn vị thời gian là mili-giây, nên số đơn vị thời gian được nhân thêm `1000`.

Tiếp theo, `currentExp` được trừ khỏi `nextExp` để xác định lượng kinh nghiệm còn thiếu **③** để lên cấp. Để tính xem còn bao nhiêu giờ nữa thì thăng cấp, bạn lấy lượng kinh nghiệm còn thiếu chia cho lượng kinh nghiệm kiếm được mỗi giờ **④**.

Khi đã có đầy đủ thông tin này, cuối cùng bạn có thể hiển thị nó lên màn hình. Sử dụng bộ công cụ Direct3D hooking đi kèm mã nguồn ví dụ của cuốn sách, bạn vẽ dòng chữ bằng lời gọi sau bên trong callback của hook `EndScene()`:

```cpp
hook->drawText(
    10, 10,
    D3DCOLOR_ARGB(255, 255, 0, 0),
    "Will reach level %d in %0.20f hours (%d exp per hour)",
    currentLevel, hoursToGo, hourlyExp);
```

Chỉ bấy nhiêu là đủ cho một HUD theo dõi kinh nghiệm hoạt động hoàn chỉnh. Các biến thể của cùng những công thức này có thể được dùng để tính KPH, DPS, GPH và nhiều chỉ số theo thời gian hữu ích khác. Hơn nữa, bạn có thể dùng hàm `drawText()` của Direct3D hook để hiển thị bất kỳ thông tin nào bạn tìm và chuẩn hóa được. Bộ hook này cũng chứa các hàm `addSpriteImage()` và `drawSpriteImage()` cho phép bạn tự vẽ các hình ảnh tùy chỉnh, giúp HUD của bạn trở nên sinh động tùy thích.

### Sử dụng Hook để Định vị Dữ liệu

Đọc bộ nhớ không phải là cách duy nhất để thu thập dữ liệu cho một HUD tùy chỉnh. Bạn cũng có thể gom thông tin bằng cách đếm số lần một mô hình cụ thể được vẽ bởi hàm `DrawIndexedPrimitive()`, hook các hàm nội bộ của game chuyên đảm nhiệm việc vẽ một số loại văn bản nhất định, hoặc thậm chí chặn bắt các lời gọi hàm xử lý gói tin (packet) gửi về từ server game. Phương pháp bạn sử dụng sẽ khác biệt hoàn toàn giữa các game, và việc tìm ra chúng đòi hỏi bạn phải kết hợp mọi kiến thức đã học trong cuốn sách này cùng sự nhạy bén và tư duy lập trình của riêng mình.

Chẳng hạn, để tạo một HUD hiển thị số lượng kẻ địch đang có mặt trên bản đồ, bạn có thể dùng phương pháp lấy dấu vân tay mô hình (model-fingerprinting) giống như wallhack để đếm số kẻ địch rồi xuất con số đó ra màn hình. Cách này ưu việt hơn so với việc tìm cách đọc danh sách kẻ địch từ bộ nhớ, vì nó không đòi hỏi phải cập nhật lại địa chỉ bộ nhớ mới mỗi khi game ra bản vá (patch).

Một ví dụ khác là hiển thị danh sách thời gian hồi chiêu (cooldown) của kẻ địch — việc này đòi hỏi bạn phải chặn bắt các gói tin đến (incoming packets) thông báo cho client biết cần hiển thị hiệu ứng phép thuật nào. Sau đó, bạn đối chiếu từng phép thuật với từng kẻ địch dựa trên vị trí phép thuật, vị trí kẻ địch, loại phép thuật v.v., rồi dùng dữ liệu đó để theo dõi các kỹ năng mà mỗi kẻ địch vừa sử dụng. Nếu kết hợp dữ liệu vừa thu được với một cơ sở dữ liệu lưu thời gian hồi chiêu gốc, bạn có thể hiển thị chính xác thời điểm mỗi kỹ năng của kẻ địch sẵn sàng dùng lại. Kỹ thuật này đặc biệt lợi hại bởi vì đa số các game không hề lưu trữ thời gian hồi chiêu của kẻ địch trong bộ nhớ client.

:::concept Giải nghĩa Kỹ thuật: Toán học Chiếu 3D → 2D (`World-to-Screen`) cho HUD & ESP Hiện đại
Trong các tựa game 3D hiện đại, việc vẽ chữ hay khung chữ nhật (2D Bounding Box, thanh máu, xương nhân vật) bám theo đúng vị trí nhân vật trong thế giới 3D đòi hỏi phép biến đổi **World-to-Screen (W2S)** thông qua **Ma trận View-Projection**:

1. **Không gian Thế giới → Không gian Cắt (World Space → Clip Space)**:
   Giả sử kẻ địch có tọa độ 3D trong thế giới là $P_{\text{world}} = (x, y, z, 1)^T$. Game engine (hoặc GPU Vertex Shader) nhân tọa độ này với ma trận hợp nhất **View-Projection** $\mathbf{M}_{VP} = \mathbf{M}_{\text{Proj}} \times \mathbf{M}_{\text{View}}$ kích thước $4 \times 4$:
   $$P_{\text{clip}} = \begin{pmatrix} x_c \\ y_c \\ z_c \\ w_c \end{pmatrix} = \mathbf{M}_{VP} \cdot \begin{pmatrix} x \\ y \\ z \\ 1 \end{pmatrix}$$
   *(Lưu ý: Tùy theo quy ước Row-Major như DirectXMath hay Column-Major như GLM/OpenGL, thứ tự nhân ma trận là $P^T \cdot \mathbf{M}_{VP}$ hoặc $\mathbf{M}_{VP} \cdot P$).*
2. **Kiểm tra Phía trước Camera ($w_c > 0$)**:
   Thành phần $w_c$ tỷ lệ thuận với khoảng cách chiều sâu từ mặt phẳng camera tới vật thể. Nếu $w_c < 0.001$ (vật thể nằm sau lưng camera), ta **bắt buộc phải loại bỏ** (`return false`) trước khi chia, nếu không tọa độ màn hình sẽ bị lộn ngược đối xứng qua tâm màn hình.
3. **Phép chia Phối cảnh (Perspective Divide) → Tọa độ Thiết bị Chuẩn hóa (NDC)**:
   $$x_{\text{ndc}} = \frac{x_c}{w_c}, \quad y_{\text{ndc}} = \frac{y_c}{w_c} \quad \text{với } x_{\text{ndc}}, y_{\text{ndc}} \in [-1, 1]$$
4. **Ánh xạ NDC → Tọa độ Màn hình (Screen Coordinates)**:
   Với màn hình có độ phân giải $(W, H)$ (gốc $(0, 0)$ ở góc trên bên trái):
   $$X_{\text{screen}} = \frac{W}{2} \cdot (1 + x_{\text{ndc}}), \quad Y_{\text{screen}} = \frac{H}{2} \cdot (1 - y_{\text{ndc}})$$
   Nhờ tìm được con trỏ tới ma trận $\mathbf{M}_{VP}$ (ViewMatrix) trong bộ nhớ hoặc Constant Buffer của Shader, các bản ESP HUD hiện đại tính được chính xác vị trí pixel của đầu, chân và từng khớp xương (bone) để vẽ khung 2D/3D mà không cần tắt Z-Buffer trên toàn bộ mô hình.
:::

---

## Tổng quan về các Loại ESP Hack Khác

Bên cạnh các bản hack đã thảo luận trong chương này, còn có hàng loạt ESP hack không có tên gọi phổ biến chung mà gắn chặt với những thể loại game cụ thể hoặc thậm chí chỉ một tựa game duy nhất. Tôi sẽ điểm qua nhanh lý thuyết, nền tảng và kiến trúc của một số bản hack như vậy.

### Range Hack (Hiển thị Tầm đánh)

**Range hack** sử dụng phương pháp tương tự wallhack để phát hiện thời điểm mô hình của các loại tướng (champion hoặc hero) khác nhau được vẽ lên màn hình. Sau đó, chúng vẽ các vòng tròn trên mặt đất xung quanh từng mô hình tướng. Bán kính của mỗi vòng tròn tương ứng với tầm đánh tối đa của vị tướng đó, giúp hiển thị trực quan những vùng nguy hiểm nơi bạn có thể bị từng kẻ địch gây sát thương.

### HUD Màn hình Chờ (Loading-Screen HUD)

**Loading-screen HUD** rất phổ biến trong các game MOBA và RTS vốn bắt buộc mọi người chơi phải ngồi chờ tại màn hình tải trận trong lúc game khởi động cho tất cả. Những bản hack này tận dụng thực tế là các tựa game đó thường có những trang web cho phép tra cứu dữ liệu thống kê lịch sử của người chơi. Bạn có thể viết một bot tự động truy vấn thống kê của từng người chơi trong trận đấu và hiển thị mượt mà các thông tin đó dưới dạng lớp phủ ngay trên màn hình chờ, giúp bạn nghiên cứu đối thủ trước khi bước vào giao tranh.

### HUD Giai đoạn Chọn tướng (Pick-Phase HUD)

**Pick-phase HUD** khá giống với người anh em loading-screen HUD, nhưng được hiển thị trong giai đoạn trước trận đấu khi mỗi người chơi đang lựa chọn tướng để điều khiển. Thay vì hiện thông số của kẻ địch, pick-phase HUD hiển thị thông số lịch sử của đồng đội. Điều này giúp bạn nhanh chóng đánh giá điểm mạnh, điểm yếu của đồng đội để đưa ra quyết định chọn nhân vật phù hợp hơn.

### Floor Spy Hack (Hack Soi Tầng)

**Floor spy hack** phổ biến trong các game 2D nhìn từ trên xuống đời cũ có nhiều tầng hoặc nhiều mặt sàn tách biệt. Nếu đang đứng ở tầng trên cùng, có thể bạn sẽ muốn biết chuyện gì đang diễn ra ở tầng dưới trước khi lao xuống. Bạn có thể viết một floor spy hack để sửa đổi giá trị tầng hiện tại (thường là kiểu `unsigned int`) sang một tầng khác ở trên hoặc dưới bạn, cho phép bạn quan sát lén các tầng khác.

Các tựa game thường tính toán lại giá trị tầng hiện tại ở mỗi khung hình dựa trên vị trí của người chơi, do đó đôi khi cần chèn thêm các lệnh **NOP** để ngăn giá trị đó bị đặt lại mỗi lần khung hình được vẽ lại. Quá trình tìm giá trị tầng hiện tại và đoạn mã cần chèn NOP tương tự như cách tìm hệ số thu phóng đã bàn trong mục *"Sử dụng Zoomhack bằng Kỹ thuật NOP"* ở trang 197.

---

:::modern2026 Fixed-Function Pipeline D3D9 đã Biến mất trên DirectX 11/12 & Vulkan | status=evolved
Kiến trúc đồ họa năm 2026 hoàn toàn khác biệt so với mô hình Direct3D 9 Fixed-Function Pipeline được trình bày trong Chương 9. Toàn bộ chuỗi hàm `SetRenderState(D3DRS_ZENABLE, ...)`, `SetLight()`, `SetTransform(D3DTS_VIEW, ...)` và `DrawIndexedPrimitive()` đã bị loại bỏ kể từ DirectX 10/11 trở đi:

1. **Mất Fixed-Function & Xuất hiện Shader Khả trình (HLSL/SPIR-V) + Pipeline State Object (PSO)**:
   - Trên **DirectX 11**, ánh sáng không còn là các cấu trúc `D3DLIGHT9` cố định mà được lập trình hoàn toàn bên trong **Pixel/Vertex Shader (HLSL)**; việc bật/tắt kiểm tra độ sâu phải thông qua đối tượng trạng thái bất biến `ID3D11DepthStencilState` (`OMSetDepthStencilState`), và lời gọi vẽ là `ID3D11DeviceContext::DrawIndexed()`.
   - Trên **DirectX 12** và **Vulkan**, mọi trạng thái đường ống (Blend, Rasterizer, Depth-Stencil, Shader bytecode DXIL/SPIR-V) được biên dịch đóng gói cứng thành một **Pipeline State Object (PSO)** bất biến trước khi vẽ. Do đó, việc tùy tiện bật/tắt một cờ đơn lẻ kiểu `D3DRS_ZENABLE = FALSE` ngay giữa khung hình trở nên cồng kềnh và dễ làm treo GPU hoặc bị Anti-Cheat phát hiện qua kiểm tra tính toàn vẹn của SwapChain/CommandList.
2. **Cách ESP Hiện đại Hoạt động (View-Projection + Dear ImGui / External Overlay)**:
   - Thay vì làm wallhack kiểu thay đổi Z-Buffer trên mô hình gốc (dễ bị giới hạn bởi Shader phức tạp như Deferred Shading / PBR), đa số ESP hiện đại đọc tọa độ 3D và bộ xương (Bone Matrix) của thực thể cùng ma trận View-Projection từ bộ nhớ game, áp dụng phép chiếu **World-to-Screen** để vẽ trực tiếp khung hộp 2D/3D, khung xương (Skeleton), thanh máu và tên lên màn hình.
   - Lớp hiển thị được vẽ bằng thư viện **Dear ImGui** thông qua hook `IDXGISwapChain::Present()` (hỗ trợ đồng bộ trên DX11/DX12/Vulkan), hoặc tách hẳn sang một **Cửa sổ Overlay ngoài (External Transparent Topmost Window)** không tiêm DLL vào tiến trình game (hoặc lạm dụng overlay hợp lệ của GPU driver/Discord) kết hợp đọc bộ nhớ từ kernel driver hoặc phần cứng **DMA (Direct Memory Access)** để né sự kiểm soát của Anti-Cheat hiện đại.
:::

:::modern2026 Cách mạng Chống Wallhack & Maphack từ Phía Máy chủ (Server-Side Fog-of-War & Anti-Wallhack Occlusion Culling) | status=evolved
Ở phần mở đầu chương, tác giả nhận định rằng nhiều dạng sương mù chiến tranh được triển khai ở *phía client*, khiến client vẫn giữ dữ liệu kẻ địch trong bộ nhớ. Đến năm 2026, nhận định này không còn đúng với các tựa game PvP cạnh tranh hàng đầu:

1. **Tính toán Tầm nhìn & Độ che khuất Phía Máy chủ (Server-Side PVS / Visibility Culling)**:
   - Trong các game FPS/Tactical Shooter như **Valorant** (hệ thống Fog of War của Riot) hay **Counter-Strike 2 (CS2)**, và các game MOBA như **League of Legends**, **Dota 2**, máy chủ liên tục tính toán tập hợp khả kiến (**PVS — Potentially Visible Set**) hoặc bắn tia (**raycast / occlusion culling**) giữa góc nhìn của từng người chơi với vị trí các đối thủ trên bản đồ.
   - Nếu đối thủ nằm ngoài tầm nhìn hoặc đứng khuất hoàn toàn sau một bức tường đặc và không có khả năng xuất hiện trong khung hình tiếp theo (dựa trên vận tốc di chuyển và độ trễ mạng), **server sẽ KHÔNG gửi gói tin cập nhật tọa độ/trạng thái của đối thủ đó về máy client** (hoặc gửi vị trí đóng băng cũ trước khi khuất).
2. **Hệ quả Thực tế với Maphack, Wallhack & Anti-Blind**:
   - **Maphack & Wallhack xuyên toàn bản đồ bị triệt tiêu ở tầng mạng**: Vì dữ liệu tọa độ không hề tồn tại trong RAM của client lẫn bộ nhớ GPU, mọi kỹ thuật hook `DrawIndexedPrimitive`, tắt Z-Buffer, đọc bộ nhớ bằng Cheat Engine hay thậm chí thiết bị DMA phần cứng tối tân nhất đều hoàn toàn "mù" đối với kẻ địch đang ẩn trong vùng Fog-of-War phía server.
   - **Giới hạn mới của ESP**: ESP trong các game có Server-Side Fog-of-War chỉ còn tác dụng ở cự ly gần (khi kẻ địch sắp bước ra khỏi góc khuất và lọt vào vùng biên dự đoán PVS của server) hoặc dựa vào tín hiệu phụ như gói tin âm thanh bước chân/tiếng súng. Tương tự, các hiệu ứng gây mù màn hình (**Anti-Blind / Flashbang**) ngày nay cũng có xu hướng kiểm tra trạng thái ở server hoặc kết hợp shader hậu kỳ (post-processing) gắn liền với xác thực khung hình để ngăn chặn việc vô hiệu hóa cục bộ dễ dàng.
:::

---

## Lời kết

ESP hack là những phương pháp cực kỳ mạnh mẽ giúp bạn thu thập thêm thông tin về một tựa game. Một số kỹ thuật có thể được thực hiện khá dễ dàng thông qua các Direct3D hook hoặc chỉnh sửa bộ nhớ đơn giản. Số khác lại đòi hỏi bạn phải tìm hiểu sâu về các cấu trúc dữ liệu nội bộ của game và đặt hook vào những hàm độc quyền (proprietary functions), mang đến cho bạn cơ hội vận dụng tối đa kỹ năng dịch ngược của mình.

Nếu muốn thực hành thử nghiệm với ESP hack, hãy nghiên cứu và tinh chỉnh bộ mã nguồn ví dụ của chương này. Để rèn luyện thêm với những loại ESP hack chuyên biệt hơn, tôi khuyến khích bạn hãy tự tìm vài tựa game thực tế để vọc vạch và thử nghiệm.
