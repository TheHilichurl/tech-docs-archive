# Chương 8: Thao túng Luồng Điều khiển (Control Flow) trong Game

Việc ép một tựa game thực thi mã ngoại lai (foreign code) rõ ràng rất mạnh mẽ, nhưng sẽ ra sao nếu bạn có thể thay đổi chính cách game thực thi mã nguồn của bản thân nó? Sẽ thế nào nếu bạn có thể buộc game bỏ qua đoạn mã vẽ sương mù chiến tranh (fog of war), đánh lừa nó khiến kẻ địch hiện rõ xuyên tường, hoặc can thiệp vào các tham số mà game truyền vào hàm? **Thao túng luồng điều khiển (control flow manipulation)** cho phép bạn làm chính xác những điều đó — cho phép bạn thay đổi hành vi của một tiến trình bằng cách chặn bắt quá trình thực thi mã để giám sát, chỉnh sửa hoặc ngăn chặn nó.

Có nhiều cách để thao túng luồng điều khiển của một tiến trình, nhưng hầu hết đều đòi hỏi bạn phải chỉnh sửa mã hợp ngữ (assembly code) của tiến trình đó. Tùy thuộc vào mục tiêu, bạn sẽ cần hoặc loại bỏ hoàn toàn mã khỏi tiến trình (gọi là **NOPing**), hoặc buộc tiến trình chuyển hướng thực thi sang các hàm được tiêm vào (gọi là **hooking**). Ở phần đầu của chương này, bạn sẽ tìm hiểu về kỹ thuật NOPing, một số phương pháp hooking phổ biến và các kỹ thuật thao túng luồng điều khiển khác. Sau khi đã giải thích xong các nguyên lý cơ bản, tôi sẽ trình bày cách tôi áp dụng những nguyên lý này vào các thư viện game thông dụng như Adobe AIR và Direct3D.

Hãy mở thư mục `GameHackingExamples/Chapter8_ControlFlow` trong bộ tệp tài nguyên đi kèm cuốn sách để xem mã nguồn mẫu đầy đủ cho phần tiếp theo và phần *"Hooking để Chuyển hướng Thực thi Game"*.

---

## Kỹ thuật NOPing để Loại bỏ Mã không Mong muốn

Chương 7 đã trình bày cách tiêm mã mới vào game, nhưng chiều ngược lại — loại bỏ mã khỏi game — cũng hữu ích không kém. Một số bản hack đòi hỏi bạn phải ngăn không cho một phần mã gốc của game được thực thi, và để làm được điều đó, bạn sẽ phải xóa bỏ nó. Một cách để loại bỏ mã khỏi tiến trình game là **NOPing**, kỹ thuật ghi đè lên mã hợp ngữ x86 gốc bằng các lệnh `NOP` (No Operation — không làm gì cả).

### Khi nào nên dùng NOP (When to NOP)

Hãy xem xét một tựa game không hiển thị thanh máu (health bar) của những kẻ địch đang tàng hình (cloaked). Việc phát hiện kẻ địch tàng hình đang tiến đến là khá khó, và bạn sẽ có lợi thế cực lớn trong giao tranh nếu ít nhất có thể nhìn thấy thanh máu của chúng. Đoạn mã vẽ thanh máu thường trông giống như **Listing 8-1**.

```cpp
for (int i = 0; i < creatures.size(); i++) {
    auto c = creatures[i];
    if (c.isEnemy && c.isCloaked) continue;
    drawHealthBar(c.healthBar);
}
```
*Listing 8-1: Vòng lặp trích từ hàm `drawCreatureHealthBarExample()`*

Khi vẽ thanh máu, một tựa game có sinh vật tàng hình có thể dùng vòng lặp `for` để kiểm tra xem các sinh vật nằm trong phạm vi màn hình có đang tàng hình hay không. Nếu một kẻ địch không tàng hình, vòng lặp gọi một hàm nào đó (`drawHealthBar()` trong ví dụ này) để hiển thị thanh máu của kẻ địch đó.

Nếu có mã nguồn gốc, bạn có thể ép game vẽ thanh máu của cả những kẻ địch tàng hình chỉ bằng cách xóa dòng `if (c.isEnemy && c.isCloaked) continue;` khỏi mã. Nhưng với tư cách là một game hacker, bạn chỉ có mã hợp ngữ chứ không có mã nguồn. Khi được đơn giản hóa, đoạn hợp ngữ tương ứng với **Listing 8-1** sẽ trông giống như mã giả hợp ngữ dưới đây:

```nasm
startOfLoop:                        ; for
    MOV i, 0                        ; int i = 0
    JMP condition                   ; lần lặp đầu tiên, bỏ qua bước tăng i
increment:
    ADD i, 1                        ; i++
condition:
    CMP i, creatures.Size()         ; i < creatures.size()
    JNB endOfLoop                   ; thoát vòng lặp nếu i >= creatures.size()
body:
    MOV c, creatures[i]             ; auto c = creatures[i]
    TEST c.isEnemy, c.isEnemy       ; if c.isEnemy
    JZ drawHealthBar                ; vẽ thanh máu nếu c.isEnemy == false
    TEST c.isCloaked, c.isCloaked   ; && c.isCloaked
    JZ drawHealthBar                ; vẽ thanh máu nếu c.isCloaked == false
    JMP increment                   ; [1] continue
drawHealthBar:
    CALL drawHealthBar(c.healthBar) ; drawHealthBar(c.healthBar)
    JMP increment                   ; continue
endOfLoop:
```

Để đánh lừa game vẽ thanh máu của toàn bộ kẻ địch bất kể trạng thái tàng hình, bạn cần loại bỏ lệnh `JMP increment` (`[1]`), vốn được thực thi khi biểu thức `c.isEnemy && c.isCloaked` trả về `true`. Tuy nhiên, trong hợp ngữ, việc thay thế đoạn mã không mong muốn bằng các lệnh không làm gì cả dễ hơn nhiều so với việc xóa hẳn mã (vì xóa mã sẽ làm dịch chuyển toàn bộ địa chỉ phía sau). Đó chính là lúc lệnh `NOP` phát huy tác dụng. Vì `NOP` chỉ chiếm đúng 1 byte (`0x90`), bạn có thể ghi đè lệnh `JMP increment` dài 2 byte bằng hai lệnh `NOP`. Khi bộ xử lý đi tới hai lệnh `NOP` này, nó chỉ việc trượt qua chúng và rơi thẳng xuống nhánh `drawHealthBar()`, ngay cả khi `c.isEnemy && c.isCloaked` có giá trị `true`.

### Cách thực hiện NOP (How to NOP)

Bước đầu tiên để NOP một khối mã hợp ngữ là làm cho vùng nhớ chứa đoạn mã đó có thể ghi được (writable). Tuy nhiên, đoạn mã nằm trên cùng trang nhớ (memory page) đó vẫn có thể đang được thực thi ngay trong lúc bạn ghi các lệnh `NOP`, vì vậy bạn cũng cần đảm bảo vùng nhớ đó vẫn duy trì quyền thực thi (executable). Bạn có thể đạt được cả hai mục tiêu này bằng cách đặt quyền bảo vệ vùng nhớ thành `PAGE_EXECUTE_READWRITE`. Sau khi vùng nhớ đã được cấp quyền phù hợp, bạn có thể ghi các lệnh `NOP` vào là xong. Về mặt kỹ thuật, việc để nguyên quyền ghi cho vùng nhớ cũng không gây hại ngay lập tức, nhưng thực hành tốt nhất (best practice) là khôi phục lại quyền bảo vệ ban đầu sau khi hoàn tất.

Giả sử bạn đã có sẵn các hàm tiện ích để ghi và thay đổi quyền bảo vệ bộ nhớ (như đã mô tả ở Chương 6), bạn có thể viết một hàm như trong **Listing 8-2** để ghi các lệnh `NOP` vào bộ nhớ game. (Hãy theo dõi bằng cách mở tệp `NOPExample.cpp` trong dự án mẫu).

```cpp
template<int SIZE>
void writeNop(DWORD address)
{
    auto oldProtection =
        protectMemory<BYTE[SIZE]>(address, PAGE_EXECUTE_READWRITE);
    for (int i = 0; i < SIZE; i++)
        writeMemory<BYTE>(address + i, 0x90);
    protectMemory<BYTE[SIZE]>(address, oldProtection);
}
```
*Listing 8-2: Kỹ thuật NOP chuẩn xác, đi kèm xử lý bảo vệ bộ nhớ*

Trong ví dụ này, hàm `writeNop()` thiết lập quyền bảo vệ bộ nhớ phù hợp, ghi một số lượng lệnh `NOP` bằng với `SIZE`, và áp dụng lại mức bảo vệ bộ nhớ ban đầu.

Hàm `writeNop()` nhận số lượng lệnh `NOP` cần chèn dưới dạng một tham số khuôn mẫu (template parameter), vì các hàm thao tác bộ nhớ ở Chương 6 yêu cầu biết kích thước kiểu dữ liệu ngay tại thời điểm biên dịch (compile time). Việc truyền một số nguyên `SIZE` cho phép các hàm bộ nhớ làm việc trên kiểu `BYTE[SIZE]` lúc biên dịch. Nếu muốn chỉ định kích thước động tại thời điểm chạy (runtime), bạn chỉ cần bỏ template đi và gọi `protectMemory<BYTE>()` hoặc trực tiếp `VirtualProtect()` với vùng kích thước từ `address` đến `address + SIZE`. Miễn là kích thước không vượt quá một trang nhớ (và thực sự thì bạn không bao giờ nên NOP cả một trang nhớ), cách làm này đảm bảo vùng nhớ được bảo vệ chính xác ngay cả khi nó nằm vắt qua ranh giới hai trang nhớ (page boundary).

Hãy gọi hàm này với địa chỉ nơi bạn muốn đặt các lệnh `NOP` và số lượng lệnh `NOP` cần ghi:

```cpp
writeNop<2>(0xDEADBEEF);
```

Hãy nhớ rằng số lượng lệnh `NOP` phải khớp chính xác với kích thước tính bằng byte của lệnh hợp ngữ bị loại bỏ. Lời gọi `writeNop()` ở trên sẽ ghi hai lệnh `NOP` tại địa chỉ `0xDEADBEEF`.

### Thực hành NOPing (Practice NOPing)

Nếu bạn chưa mở `NOPExample.cpp` trong bộ mã nguồn ví dụ của chương này, hãy mở nó ngay bây giờ và thử nghịch một chút. Bạn sẽ tìm thấy một bản cài đặt hoàn chỉnh của hàm `writeNop()` cùng một hàm thú vị tên là `getAddressforNOP()` chuyên quét bộ nhớ của chương trình mẫu để tìm vị trí cần đặt lệnh `NOP`.

Để tận mắt thấy lệnh `NOP` hoạt động, hãy chạy chương trình `NOPapplication` đã biên dịch bên trong trình gỡ lỗi của Visual Studio với các breakpoint đặt tại điểm đầu và điểm cuối của hàm `writeNop()`. Khi breakpoint thứ nhất dừng lại, nhấn tổ hợp phím **Alt-8** để mở cửa sổ **Disassembly**, nhập giá trị `address` vào ô tìm kiếm rồi nhấn **Enter**. Thao tác này đưa bạn tới đúng địa chỉ đích của lệnh `NOP`, nơi bạn sẽ thấy đoạn mã hợp ngữ gốc vẫn còn nguyên vẹn. Nhấn **F5** để tiếp tục thực thi, chương trình sẽ dừng tại breakpoint thứ hai sau khi đã đặt các lệnh `NOP`. Cuối cùng, quay lại `address` trong tab Disassembly để quan sát đoạn mã gốc đã bị thay thế hoàn toàn bằng các lệnh `NOP`.

Bạn có thể biến tấu đoạn mã này để làm nhiều trò thú vị khác. Ví dụ, bạn có thể thử đặt `NOP` lên các lệnh so sánh (`TEST`/`CMP`) thay vì lệnh nhảy (`JMP`), hoặc thậm chí sửa đổi loại lệnh nhảy (ví dụ đổi `JZ` thành `JNZ`) hay đích nhảy của nó.

Những cách tiếp cận thay thế này có thể hoạt động, nhưng lưu ý rằng chúng dễ phát sinh lỗi hơn so với việc chỉ ghi đè một lệnh `JMP` duy nhất bằng các lệnh `NOP`. Khi chỉnh sửa mã ngoại lai, hãy thay đổi càng ít càng tốt để giảm thiểu tối đa khả năng gây lỗi (crash).

:::concept Giải nghĩa Kỹ thuật: Lệnh NOP (`0x90`), Ranh giới Lệnh & Rủi ro Lệch Stack khi Xóa Mã
Trong kiến trúc x86/x64, opcode `0x90` (`NOP`) thực chất là tên viết tắt (alias) của lệnh `XCHG EAX, EAX` (hoán đổi thanh ghi `EAX` với chính nó), một thao tác không làm thay đổi bất kỳ thanh ghi đa dụng hay cờ trạng thái (`EFLAGS`/`RFLAGS`) nào ngoài việc tăng con trỏ lệnh `EIP`/`RIP` lên 1 byte. Vì tập lệnh x86 có **độ dài biến thiên (variable-length instructions)** từ 1 đến 15 byte, việc ghi đè mã đòi hỏi phải tuân thủ nghiêm ngặt hai nguyên tắc sống còn:

1. **Khớp chính xác ranh giới lệnh (Instruction Boundary)**: Nếu lệnh gốc dài 5 byte (ví dụ `CALL 0x...`) mà bạn chỉ ghi 2 byte `0x90`, CPU sẽ thực thi 2 lệnh `NOP` rồi giải mã 3 byte còn lại của lệnh `CALL` cũ thành một chuỗi opcode rác hoàn toàn khác, gần như chắc chắn gây lỗi `ACCESS_VIOLATION` hoặc `ILLEGAL_INSTRUCTION`.
2. **Rủi ro lệch Stack (Stack Imbalance) & Hỏng Thanh ghi**: Bạn chỉ được phép NOP các lệnh điều kiện nhảy hoặc những lệnh **không có tác dụng phụ (side-effect)** lên ngăn xếp hay thanh ghi dùng sau đó. Nếu bạn NOP một lệnh `CALL` dùng quy ước `__stdcall` hoặc `__thiscall` (nơi hàm được gọi tự dọn tham số khỏi stack bằng `RET N`), nhưng lại quên NOP các lệnh `PUSH` đẩy tham số trước đó, con trỏ ngăn xếp `ESP` sẽ bị lệch vĩnh viễn sau mỗi vòng lặp và làm sập tiến trình ngay tại lệnh `RET` của hàm cha. Tương tự, nếu hàm gốc trả về giá trị trên `EAX` (hoặc đặt cờ `ZF`/`CF`) mà mã phía sau sử dụng, việc NOP lệnh `CALL` hoặc lệnh `TEST`/`CMP` có thể khiến nhánh logic phía sau đọc giá trị rác.
:::

---

## Kỹ thuật Hooking để Chuyển hướng Thực thi Game

Cho đến nay, tôi đã hướng dẫn bạn cách thao túng game bằng cách thêm mã mới vào tiến trình, chiếm đoạt luồng (hijacking threads), tạo luồng mới và thậm chí loại bỏ mã hiện có khỏi luồng thực thi. Bản thân từng phương pháp này đã rất mạnh mẽ, nhưng khi kết hợp lại, chúng tạo nên một phương thức thao túng còn lợi hại hơn nữa gọi là **hooking**. Hooking cho phép bạn chặn bắt những nhánh thực thi chính xác và chuyển hướng chúng sang đoạn mã tiêm vào do bạn tự viết nhằm quyết định game phải làm gì tiếp theo — và nó tồn tại dưới nhiều hình thức khác nhau. Trong phần này, tôi sẽ hướng dẫn bạn bốn phương pháp hooking mạnh mẽ nhất trong game hacking: **call hooking**, **virtual function (VF) table hooking**, **import address table (IAT) hooking**, và **jump hooking**.

### Call Hooking

Một **call hook** trực tiếp sửa đổi đích đến của một lệnh `CALL` để trỏ tới một đoạn mã mới. Có một vài biến thể của lệnh `CALL` trong hợp ngữ x86, nhưng call hook thường chỉ được áp dụng trên một loại duy nhất: **near call** (gọi gần), loại lệnh nhận một địa chỉ tức thời (immediate address) làm toán hạng.

#### Làm việc với Near Call trong Bộ nhớ

Trong một chương trình hợp ngữ, một lệnh near call trông như sau:

```nasm
CALL 0x0BADF00D
```

Lệnh near call này được biểu diễn bởi byte opcode `0xE8`, vì vậy bạn có thể lầm tưởng rằng nó được lưu trong bộ nhớ như thế này:

```text
0xE8 0x0BADF00D
```

Hoặc, khi tách thành từng byte đơn lẻ và đảo ngược theo thứ tự little-endian:

```text
0xE8 0x0D 0xF0 0xAD 0x0B
```

Nhưng cấu trúc giải phẫu của một near call trong bộ nhớ không đơn giản như vậy. Thay vì lưu địa chỉ tuyệt đối của hàm được gọi (callee), một near call lưu trữ **độ dời tương đối (relative offset)** tới hàm đích tính từ **địa chỉ nằm ngay sau lệnh `CALL`**. Vì một lệnh near call dài 5 byte, địa chỉ ngay sau lệnh `CALL` nằm cách đó 5 byte trong bộ nhớ. Từ đó, giá trị offset được lưu trữ sẽ được tính như sau:

$$\text{offset} = \text{calleeAddress} - (\text{callAddress} + 5)$$

Nếu lệnh `CALL 0x0BADF00D` nằm tại địa chỉ `0xDEADBEEF` trong bộ nhớ, thì giá trị 4 byte nằm ngay sau `0xE8` sẽ là:

```text
0x0BADF00D – (0xDEADBEEF + 5) = 0x2D003119
```

*(Lưu ý phép trừ không dấu 32-bit bị tràn vòng / wrap-around modulo $2^{32}$: `0x0BADF00D - 0xDEADBEF4 = 0x2D003119`).*

Do đó, trong bộ nhớ, lệnh `CALL` đó thực sự trông như sau (theo thứ tự little-endian):

```text
0xE8 0x19 0x31 0x00 0x2D
```

Để hook một near call, trước hết bạn cần thay đổi phần offset đứng sau byte `0xE8` (tức dãy little-endian `0x19 0x31 0x00 0x2D`) để nó trỏ tới hàm mới của bạn.

#### Đặt Hook lên Near Call (Hooking a Near Call)

Tuân theo đúng các quy tắc bảo vệ bộ nhớ đã trình bày trong **Listing 8-2**, bạn có thể hook một near call như sau (hãy theo dõi bằng cách mở tệp `CallHookExample.cpp`):

```cpp
DWORD callHook(DWORD hookAt, DWORD newFunc)
{
    DWORD newOffset = newFunc - hookAt - 5;
    auto oldProtection =
        protectMemory<DWORD>(hookAt + 1, PAGE_EXECUTE_READWRITE);
    DWORD originalOffset = readMemory<DWORD>(hookAt + 1);
    writeMemory<DWORD>(hookAt + 1, newOffset); // [1]
    protectMemory<DWORD>(hookAt + 1, oldProtection);
    return originalOffset + hookAt + 5; // [2]
}
```

Hàm này nhận vào địa chỉ của lệnh `CALL` cần hook (`hookAt`) và địa chỉ cần chuyển hướng thực thi tới (`newFunc`), rồi dùng chúng để tính toán offset cần thiết nhằm gọi tới đoạn mã tại địa chỉ chứa trong `newFunc`. Sau khi áp dụng đúng quyền bảo vệ bộ nhớ, hàm `callHook()` ghi giá trị offset mới vào vùng nhớ tại `hookAt + 1` (`[1]`), khôi phục lại quyền bảo vệ bộ nhớ cũ, tính toán lại địa chỉ tuyệt đối của hàm được gọi ban đầu (`[2]`) và trả về giá trị đó cho bên gọi.

Dưới đây là cách bạn sử dụng thực tế một hàm như vậy trong một bản hack game:

```cpp
DWORD origFunc = callHook(0xDEADBEEF, (DWORD)&someNewFunction);
```

Lời gọi này hook lệnh near call trỏ tới `0x0BADF00D` tại địa chỉ `0xDEADBEEF` và chuyển hướng nó tới địa chỉ của `someNewFunction` — tức đoạn mã mà bản hack của bạn sẽ thực thi. Sau khi lệnh này chạy xong, biến `origFunc` sẽ nắm giữ giá trị `0x0BADF00D`.

#### Dọn dẹp Ngăn xếp (Cleaning Up the Stack)

Hàm đích mới (`newFunc`) cũng phải xử lý ngăn xếp đúng cách, bảo toàn các thanh ghi và truyền lại đúng giá trị trả về. Tối thiểu, điều này có nghĩa là hàm thay thế của bạn phải khớp với hàm gốc của game về cả **quy ước gọi hàm (calling convention)** lẫn **số lượng tham số (argument count)**.

Giả sử đây là toàn bộ đoạn mã gọi hàm gốc trong hợp ngữ:

```nasm
PUSH 1
PUSH 456
PUSH 321
CALL 0x0BADF00D
ADD ESP, 0x0C
```

Bạn có thể nhận ra hàm này sử dụng quy ước gọi **`__cdecl`** của C++ bởi vì ngăn xếp đang được dọn dẹp bởi chính **bên gọi (caller)** (thông qua lệnh `ADD ESP, 0x0C` ngay sau `CALL`). Ngoài ra, `0x0C` byte (tức 12 byte) được dọn khỏi ngăn xếp cho thấy hàm có 3 tham số, mà bạn có thể tính như sau:

$$\frac{\text{0x0C}}{\text{sizeof(DWORD)}} = 3$$

Tất nhiên, bạn cũng có thể xác định số lượng tham số bằng cách đếm xem có bao nhiêu giá trị được đẩy lên ngăn xếp: có ba lệnh `PUSH`, mỗi lệnh tương ứng với một tham số.

#### Viết một Call Hook hoàn chỉnh

Trong mọi trường hợp, hàm đích mới `someNewFunction` bắt buộc phải tuân theo quy ước `__cdecl` và nhận ba tham số. Dưới đây là bộ khung mẫu cho hàm đích mới:

```cpp
DWORD __cdecl someNewFunction(DWORD arg1, DWORD arg2, DWORD arg3)
{

}
```

Trong Visual Studio, các chương trình C++ mặc định sử dụng quy ước `__cdecl`, nên về mặt kỹ thuật bạn có thể lược bỏ từ khóa này trong phần định nghĩa hàm; tuy nhiên, tôi thấy viết rõ ràng ra vẫn tốt hơn để bạn hình thành thói quen chỉ định tường minh. Cũng hãy nhớ rằng nếu bên gọi kỳ vọng nhận được một giá trị trả về, kiểu trả về (return type) của hàm bạn viết cũng phải khớp tương ứng. Ví dụ này giả định kiểu trả về luôn là `DWORD` hoặc nhỏ hơn. Vì các kiểu trả về trong ngưỡng kích thước này đều được truyền lại qua thanh ghi `EAX`, các ví dụ tiếp theo cũng sẽ dùng kiểu trả về là `DWORD`.

Trong đa số trường hợp, một hook sẽ kết thúc bằng việc gọi lại hàm gốc và trả giá trị trả về của hàm gốc đó cho bên gọi. Dưới đây là cách toàn bộ mảnh ghép khớp lại với nhau:

```cpp
typedef DWORD (__cdecl _origFunc)(DWORD arg1, DWORD arg2, DWORD arg3);
_origFunc* originalFunction =
    (_origFunc*)callHook(0xDEADBEEF, (DWORD)&someNewFunction);

DWORD __cdecl someNewFunction(DWORD arg1, DWORD arg2, DWORD arg3)
{
    return originalFunction(arg1, arg2, arg3);
}
```

*(Lưu ý: Trong văn bản gốc ở đoạn mã trên tác giả viết nhầm tên hàm là `hookCall` thay vì `callHook` đã định nghĩa ở mục trước).*

Ví dụ này sử dụng `typedef` để khai báo một kiểu dữ liệu đại diện cho nguyên mẫu (prototype) của hàm gốc và tạo một con trỏ hàm thuộc kiểu này trỏ tới hàm gốc. Sau đó `someNewFunction()` dùng con trỏ này để gọi hàm gốc với các tham số ban đầu và chuyển tiếp giá trị trả về cho bên gọi.

Hiện tại, tất cả những gì `someNewFunction()` làm mới chỉ là gọi lại và trả về kết quả từ hàm gốc. Nhưng từ đây bạn có thể làm bất cứ điều gì mình muốn bên trong `someNewFunction()`. Bạn có thể chỉnh sửa các tham số trước khi truyền vào hàm gốc, hoặc chặn bắt và lưu lại những tham số thú vị để dùng về sau. Nếu biết chắc bên gọi không cần giá trị trả về (hoặc nếu bạn biết cách giả mạo giá trị trả về), bạn thậm chí có thể bỏ qua luôn hàm gốc và thay thế, mô phỏng hoặc cải tiến hoàn toàn chức năng của nó ngay bên trong hàm đích mới. Một khi đã thành thạo kỹ năng này, bạn có thể chèn mã C hoặc C++ nguyên bản của riêng mình vào bất kỳ vị trí nào trong game mà bạn muốn.

:::concept Giải nghĩa Kỹ thuật: Công thức Tính Offset Tương đối cho Near Call & Near Jump (`target - source - 5`)
Tại sao lệnh `CALL rel32` (`0xE8`) và `JMP rel32` (`0xE9`) trên x86/x64 lại phải trừ thêm `5` khi tính độ dời tương đối?

Điều này bắt nguồn từ chu kỳ nạp-giải mã-thực thi (Fetch-Decode-Execute) của CPU:
1. Khi CPU giải mã xong một lệnh `CALL` hoặc `JMP` gần có mã máy dài **5 byte** (1 byte opcode `0xE8`/`0xE9` + 4 byte `rel32` có dấu), thanh ghi bộ đếm chương trình (**`EIP` / `RIP`**) đã tự động tăng lên để trỏ tới **lệnh kế tiếp nằm ngay sau nó**, tức là `source + 5`.
2. Khi thực thi bước nhảy tương đối, CPU tính địa chỉ đích bằng phép cộng:
   $$\text{Target} = \text{EIP}_{\text{next}} + \text{rel32} = (\text{source} + 5) + \text{rel32}$$
3. Suy ngược lại để tìm giá trị `rel32` cần ghi vào 4 byte sau opcode (`source + 1`), ta có công thức bất biến:
   $$\text{rel32} = \text{target} - (\text{source} + 5) = \text{target} - \text{source} - 5$$
4. Ngược lại, khi đọc `originalOffset` tại `source + 1` để khôi phục địa chỉ hàm gốc, ta đảo ngược phép tính:
   $$\text{originalTarget} = \text{source} + 5 + \text{originalOffset}$$

Lưu ý: Kiểu `rel32` là **số nguyên 32-bit có dấu (signed 32-bit integer, `int32_t`)**, cho phép nhảy lùi (khi `target < source + 5`, kết quả là số âm bù 2) hoặc nhảy tiến trong phạm vi khoảng $\pm 2\text{ GB}$ ($-2^{31}$ đến $+2^{31}-1$). Trên tiến trình 32-bit (không gian địa chỉ người dùng tối đa 2GB–4GB), phép trừ số học modulo $2^{32}$ bằng `DWORD` vẫn cho ra đúng bit pattern bù 2 hợp lệ; nhưng trên 64-bit (`x64`), `rel32` bắt buộc phải kiểm tra xem khoảng cách có nằm trong phạm vi $\pm 2\text{ GB}$ hay không.
:::

### VF Table Hooking

Không giống như call hook, **virtual function (VF) table hook** (hook bảng hàm ảo) không chỉnh sửa mã hợp ngữ. Thay vào đó, chúng sửa đổi các địa chỉ hàm được lưu bên trong bảng VF (VF table) của các lớp (class). (Nếu bạn cần ôn lại kiến thức về bảng VF, hãy xem phần *"A Class with Virtual Functions"* ở trang 75). Tất cả các thực thể (instance) thuộc cùng một kiểu lớp đều dùng chung một bảng VF tĩnh, vì vậy VF table hook sẽ chặn bắt **mọi lời gọi** tới một hàm thành viên ảo (virtual member function), bất kể game gọi hàm đó từ thực thể lớp nào. Điều này vừa cực kỳ mạnh mẽ vừa tiềm ẩn nhiều điểm lắt léo.

#### Viết một VF Table Hook

Trước khi đi sâu hơn vào cách đặt một VF table hook, chúng ta cần nói lại về vấn đề quy ước gọi hàm (calling convention) đầy phiền toái. Bảng VF được các thực thể lớp sử dụng để gọi các hàm thành viên ảo, và toàn bộ các hàm thành viên đều sử dụng quy ước **`__thiscall`**. Tên gọi `__thiscall` bắt nguồn từ con trỏ `this` mà các hàm thành viên dùng để tham chiếu tới thực thể lớp đang hoạt động. Do đó, các hàm thành viên được truyền con trỏ `this` như một tham số ẩn (pseudoparameter) thông qua thanh ghi **`ECX`**.

:::note Ghi chú từ tác giả: Sự thật về Bảng Hàm Ảo (The Truth About VF Tables)
Để đơn giản hóa phần giải thích, tôi đã nói hơi quá một chút khi bảo rằng VF table hook có thể chặn *mọi* lời gọi tới một hàm. Trên thực tế, bảng VF chỉ được duyệt (traversed) khi một hàm ảo được gọi theo cách khiến trình biên dịch không thể chắc chắn tuyệt đối về kiểu dữ liệu động (có tính đa hình / type ambiguity). Ví dụ, bảng VF sẽ được duyệt khi hàm được gọi thông qua dạng `inst->function()` (qua con trỏ). Bảng VF sẽ **không** được duyệt khi hàm ảo được gọi theo cách mà trình biên dịch biết chắc chắn kiểu của đối tượng, chẳng hạn `inst.function()` trên biến giá trị trực tiếp, vì lúc đó trình biên dịch đã biết sẵn địa chỉ hàm tĩnh để gọi trực tiếp (devirtualization). Ngược lại, gọi `inst.function()` trong một phạm vi nơi `inst` được truyền vào dưới dạng tham chiếu (`&`) vẫn sẽ kích hoạt việc duyệt bảng VF. Trước khi triển khai VF table hooking, hãy đảm bảo các lời gọi hàm mà bạn muốn hook thực sự đi qua bảng hàm ảo (có sự mơ hồ về kiểu tại thời điểm biên dịch).
:::

Bạn hoàn toàn có thể khớp với nguyên mẫu của `__thiscall` bằng cách khai báo một lớp đóng vai trò bộ chứa (container) cho toàn bộ các hàm callback `__thiscall`, nhưng tôi không thích cách đó. Thay vào đó, tôi thấy việc kiểm soát dữ liệu bằng **inline assembly** (hợp ngữ nội tuyến) dễ dàng hơn nhiều. Hãy cùng tìm hiểu cách bạn kiểm soát dữ liệu khi đặt VF hook lên một lớp có cấu trúc như sau:

```cpp
class someBaseClass {
    public:
        virtual DWORD someFunction(DWORD arg1) {}
};

class someClass : public someBaseClass {
    public:
        virtual DWORD someFunction(DWORD arg1) {}
};
```

Lớp `someBaseClass` chỉ có một thành viên (một hàm ảo công khai), còn lớp `someClass` kế thừa từ `someBaseClass` và ghi đè (override) thành viên `someBaseClass::someFunction`. Để hook `someClass::someFunction`, bạn mô phỏng lại nguyên mẫu hàm đó trong VF table hook của mình, như minh họa ở **Listing 8-3** (hãy theo dõi trong tệp `VFHookExample.cpp` của dự án).

```cpp
DWORD __stdcall someNewVFFunction(DWORD arg1)
{
    static DWORD _this; // [1]
    __asm MOV _this, ECX
}
```
*Listing 8-3: Phần mở đầu của một VF table hook*

Hàm này hoạt động được như một hook bởi vì `__thiscall` chỉ khác **`__stdcall`** ở đúng một điểm: `__thiscall` nhận con trỏ `this` qua thanh ghi `ECX` (cả hai đều do hàm được gọi dọn stack). Để dung hòa sự khác biệt nhỏ này, hàm callback sử dụng inline assembly (đánh dấu bằng từ khóa `__asm`) để sao chép `this` từ `ECX` vào một biến tĩnh `_this` (`[1]`). Vì biến `static` thực chất được cấp phát như biến toàn cục (không chiếm chỗ trên stack), đoạn mã duy nhất thực thi trước lệnh `MOV _this, ECX` là phần mã thiết lập khung ngăn xếp (stack frame prologue) — và đoạn mã đó không bao giờ đụng tới `ECX`. Điều đó đảm bảo giá trị đúng của con trỏ `this` vẫn còn nguyên vẹn trong `ECX` khi lệnh hợp ngữ của bạn được thực thi.

:::note Ghi chú từ tác giả
Nếu nhiều luồng (threads) bắt đầu gọi cùng một hàm ảo đồng thời, hook `someNewVFFunction()` sẽ bị lỗi (race condition) vì biến tĩnh `_this` có thể bị một lời gọi ở luồng này ghi đè trong khi luồng kia vẫn đang dùng nó. Cá nhân tôi chưa từng gặp vấn đề này vì các game thường không truyền đi truyền lại nhiều thực thể của các lớp quan trọng giữa các luồng, nhưng một cách khắc phục hiệu quả là lưu `_this` vào vùng nhớ cục bộ của luồng (**Thread Local Storage — TLS**, ví dụ `__declspec(thread)` hoặc `thread_local`), đảm bảo mỗi luồng đều có bản sao riêng của mình.
:::

Trước khi trả về (return), hàm callback của VF table cũng bắt buộc phải khôi phục lại `ECX` để tuân thủ đúng quy ước `__thiscall`. Quá trình đó trông như sau:

```cpp
DWORD __stdcall someNewVFFunction(DWORD arg1)
{
    static DWORD _this;
    __asm MOV _this, ECX
    // Thực hiện các thao tác chỉnh sửa game tại đây
    __asm MOV ECX, _this // [1]
}
```

Sau khi thực thi mã hack game, phiên bản `someNewVFFunction()` này khôi phục lại `ECX` (`[1]`) bằng lệnh `MOV` đảo ngược so với lệnh đầu tiên ở **Listing 8-3**.

Tuy nhiên, không giống như các hàm `__cdecl`, bạn không nên gọi các hàm sử dụng quy ước `__thiscall` từ mã C++ thuần chỉ bằng con trỏ hàm và `typedef` (như cách bạn làm với call hook). Khi gọi lại hàm gốc từ bên trong một VF table hook, bạn **phải dùng inline assembly** — đó là cách duy nhất đảm bảo bạn đang truyền dữ liệu (cụ thể là `_this` vào `ECX`) một cách chính xác. Ví dụ, đây là cách bạn tiếp tục hoàn thiện hook `someNewVFFunction()`:

```cpp
DWORD __stdcall someNewVFFunction(DWORD arg1)
{
    static DWORD _this, _ret;
    __asm MOV _this, ECX
    // Thực hiện xử lý trước khi gọi hàm gốc (pre-call) tại đây
    __asm {
        PUSH arg1
        MOV ECX, _this
        CALL [originalVFFunction] // [1]
        MOV _ret, EAX             // [2]
    }
    // Thực hiện xử lý sau khi gọi hàm gốc (post-call) tại đây
    __asm MOV ECX, _this          // [3]
    return _ret;
}
```

Lúc này, `someNewVFFunction()` lưu `this` vào biến `_this`, cho phép thực thi một số đoạn mã tiền xử lý, gọi hàm gốc của game đang bị hook (`[1]`), lưu giá trị trả về của hàm gốc vào `_ret` (`[2]`), thực thi thêm một số mã hậu xử lý, khôi phục `this` vào lại `ECX` (`[3]`), và cuối cùng trả về giá trị đã lưu trong `_ret`. Bởi vì bên được gọi (callee) tự dọn dẹp ngăn xếp đối với quy ước `__thiscall`, không giống như call hook, tham số `arg1` đã `PUSH` không cần phải tự xóa khỏi stack nữa.

:::note Ghi chú từ tác giả
Nếu tại bất kỳ thời điểm nào bạn muốn tự tay loại bỏ một tham số đơn đã đẩy lên stack, hãy sử dụng lệnh hợp ngữ `ADD ESP, 0x4` vì kích thước của một tham số 32-bit là 4 byte.
:::

#### Sử dụng VF Table Hook (Using a VF Table Hook)

Khi đã nắm vững quy ước gọi hàm và có sẵn bộ khung hàm callback, giờ là lúc bước vào phần thú vị: thực sự triển khai một VF table hook. Con trỏ trỏ tới bảng VF của một lớp chính là thành viên đầu tiên nằm ở offset `0x00` trong mọi thực thể của lớp đó, vì vậy việc đặt một VF table hook chỉ đòi hỏi **địa chỉ của một thực thể lớp** và **chỉ số (index) của hàm cần hook**. Chỉ với hai thông tin này, bạn chỉ cần một đoạn mã khá ngắn gọn để đặt hook, như ví dụ dưới đây:

```cpp
DWORD hookVF(DWORD classInst, DWORD funcIndex, DWORD newFunc)
{
    DWORD VFTable = readMemory<DWORD>(classInst); // [1]
    DWORD hookAt = VFTable + funcIndex * sizeof(DWORD);
    auto oldProtection =
        protectMemory<DWORD>(hookAt, PAGE_READWRITE);
    DWORD originalFunc = readMemory<DWORD>(hookAt);
    writeMemory<DWORD>(hookAt, newFunc);
    protectMemory<DWORD>(hookAt, oldProtection);
    return originalFunc;
}
```

Hàm `hookVF()` tìm bảng VF bằng cách đọc thành viên đầu tiên của thực thể lớp (`[1]`) và lưu vào biến `VFTable`. Vì bảng VF đơn giản là một mảng các địa chỉ có kích thước `DWORD`, đoạn mã này tìm địa chỉ ô chứa con trỏ hàm cần hook bằng cách nhân chỉ số hàm trong bảng VF (`funcIndex`) với kích thước của một `DWORD` (tức 4 byte) rồi cộng vào địa chỉ của `VFTable`. Từ đó, `hookVF()` hoạt động tương tự một call hook: nó đảm bảo vùng nhớ có thể truy cập ghi bằng cách đặt quyền bảo vệ phù hợp (`PAGE_READWRITE`), lưu lại địa chỉ hàm gốc để dùng sau, ghi đè địa chỉ hàm mới vào bảng, và cuối cùng khôi phục quyền bảo vệ bộ nhớ ban đầu.

Thông thường bạn sẽ hook bảng VF của một lớp đã được game khởi tạo sẵn, và lời gọi một hàm như `hookVF()` để đặt VF table hook sẽ trông như sau:

```cpp
DWORD origVFFunction =
    hookVF(classInstAddr, 0, (DWORD)&someNewVFFunction);
```

Như thường lệ, bạn cần tìm trước `classInstAddr` (địa chỉ đối tượng) và tham số `funcIndex` (vị trí hàm trong vtable).

Có những tình huống rất đặc thù (niche) mà VF table hook tỏ ra cực kỳ hữu dụng, dù việc tìm đúng con trỏ lớp và các hàm có thể khá khó khăn. Vì vậy, thay vì đưa ra các ví dụ gượng ép, tôi sẽ quay lại áp dụng VF table hook trong phần *"Áp dụng Jump Hook và VF Hook cho Direct3D"* ở trang 175, sau khi đã trình bày xong các loại hook còn lại.

Nếu muốn thực hành với VF hook trước khi đọc tiếp, hãy thử thêm các hàm ảo mới vào các lớp ví dụ trong bộ tệp tài nguyên của sách và tập hook chúng. Bạn thậm chí có thể tạo một lớp thứ hai kế thừa từ `someBaseClass` và đặt hook lên bảng ảo của nó để tự chứng minh cách bạn có thể đặt hai VF hook hoàn toàn tách biệt trên hai lớp kế thừa cùng một lớp cơ sở.

:::concept Giải nghĩa Kỹ thuật: Bố cục Bộ nhớ Đối tượng C++, Con trỏ `vptr`/`vftable` & Quy ước `__thiscall`
Trong mô hình đối tượng của trình biên dịch MSVC (Microsoft Visual C++):
1. **Con trỏ ẩn `vptr` (Virtual Table Pointer)**: Bất kỳ lớp nào có ít nhất một hàm `virtual` đều được trình biên dịch âm thầm chèn một con trỏ `vptr` vào **offset `0x00`** của đối tượng trong bộ nhớ (kích thước 4 byte trên x86, 8 byte trên x64). Con trỏ này trỏ tới một bảng chỉ đọc (thường nằm trong phân đoạn `.rdata` của file PE) gọi là **`vftable`** — chứa mảng liên tiếp các con trỏ tới hàm ảo của lớp đó.
2. **Cơ chế phân giải động (Dynamic Dispatch)**: Khi mã máy thực thi `obj->Method(arg1)`, CPU thực hiện ba bước:
   - Đọc `vptr` từ `[obj]` (và nạp `obj` vào `ECX` làm `this`).
   - Tra cứu địa chỉ hàm tại `[vptr + funcIndex * sizeof(void*)]`.
   - Gọi `CALL [reg]` tới địa chỉ vừa tra được.
3. **Tính chất dùng chung & Bảo toàn**: Vì toàn bộ các thực thể (instances) thuộc cùng một lớp trỏ chung về một `vftable` duy nhất trong `.rdata`, việc ghi đè 1 entry trong `vftable` sẽ ảnh hưởng tới **mọi đối tượng thuộc lớp đó** trong tiến trình. Khi gỡ hook hoặc dọn dẹp, bạn phải ghi trả lại `originalFunc` vào đúng `VFTable[funcIndex]` để tránh trỏ về vùng nhớ đã giải phóng nếu DLL bị `FreeLibrary()`. Ngoài ra, trong **C++ hiện đại hoặc thủ thuật VTable Shadowing (VMT Hook)**, thay vì sửa trực tiếp bảng `.rdata` dùng chung (dễ bị quét toàn vẹn bộ nhớ), người ta thường cấp phát một bản sao `vftable` giả trên heap rồi chỉ sửa `vptr` của riêng một thực thể mục tiêu trỏ tới bảng giả đó.
:::

---

### IAT Hooking

**IAT hook** thực chất thay thế các địa chỉ hàm nằm trong một dạng bảng VF đặc biệt gọi là **bảng địa chỉ nhập (Import Address Table — IAT)**. Mỗi module được nạp vào một tiến trình đều chứa một IAT bên trong phần tiêu đề PE (PE header) của nó. IAT của một module lưu trữ danh sách toàn bộ các module khác mà nó phụ thuộc (dependencies), cùng với danh sách các hàm mà module đó sử dụng từ từng thư viện phụ thuộc. Hãy hình dung IAT giống như một bảng tra cứu (lookup table) để các API gọi lẫn nhau.

Khi một module được nạp vào bộ nhớ, các module phụ thuộc của nó cũng được nạp theo. Quá trình nạp phụ thuộc diễn ra đệ quy cho đến khi toàn bộ thư viện phụ thuộc của mọi module đều đã được nạp xong. Khi từng thư viện phụ thuộc được nạp, hệ điều hành sẽ tìm tất cả các hàm mà module cha sử dụng và điền địa chỉ thực tế của các hàm đó vào những ô trống trong IAT của module cha. Sau đó, mỗi khi một module gọi một hàm từ thư viện phụ thuộc, nó thực hiện lời gọi bằng cách phân giải địa chỉ của hàm đó từ bảng IAT.

#### Đánh đổi để có Tính Di động (Paying for Portability)

Vì địa chỉ hàm luôn được phân giải từ IAT tại thời điểm chạy, việc hook IAT rất giống với hook bảng VF. Do con trỏ hàm được lưu trong IAT đi kèm ngay bên cạnh tên thực tế của chúng, bạn không cần phải dịch ngược hay quét bộ nhớ tìm chữ ký byte; chỉ cần biết tên hàm API muốn hook là bạn có thể hook được nó! Hơn nữa, IAT hooking cho phép bạn dễ dàng hook các lời gọi Windows API theo phạm vi từng module riêng biệt, giúp hook của bạn chỉ chặn các lời gọi API xuất phát từ module chính của game.

Tuy nhiên, tính di động (portability) này có cái giá của nó: đoạn mã để đặt một IAT hook phức tạp hơn nhiều so với những gì bạn đã thấy từ đầu chương tới giờ. Trước tiên, bạn cần định vị PE header của module chính trong game. Vì PE header là cấu trúc đầu tiên trong bất kỳ tệp nhị phân thực thi nào trên Windows, bạn có thể tìm thấy nó ngay tại địa chỉ nền (base address) của mỗi module, như trong **Listing 8-4** (hãy theo dõi trong tệp `IATHookExample.cpp` của dự án).

```cpp
DWORD baseAddr = (DWORD)GetModuleHandle(NULL);
```
*Listing 8-4: Lấy địa chỉ nền (base address) của module*

Một khi đã tìm thấy địa chỉ nền, bạn phải xác minh xem PE header có hợp lệ hay không. Bước kiểm tra này rất quan trọng, vì một số game cố gắng ngăn chặn kiểu hook này bằng cách làm xáo trộn (scrambling) hoặc xóa các phần không thiết yếu trong PE header sau khi nạp xong. Một PE header hợp lệ được mở đầu bởi một **DOS header**, cho biết tệp là dạng thực thi DOS MZ; DOS header được nhận diện bởi giá trị ma thuật (magic value) **`0x5A4D`** (tức hai ký tự ASCII `'M'` và `'Z'`). Một trường thành viên của DOS header tên là `e_lfanew` sau đó trỏ tới **NT header / Optional header**, vốn chứa các thông số như kích thước mã, số phiên bản, v.v., và Optional header (bản 32-bit PE32) được nhận diện bởi giá trị ma thuật **`0x10B`**.

Windows API cung cấp sẵn các cấu trúc PE là `IMAGE_DOS_HEADER` và `IMAGE_OPTIONAL_HEADER` tương ứng với DOS header và optional header. Bạn có thể dùng chúng để xác thực PE header với đoạn mã như **Listing 8-5**.

```cpp
auto dosHeader = pointMemory<IMAGE_DOS_HEADER>(baseAddr);
if (dosHeader->e_magic != 0x5A4D)
    return 0;
auto optHeader =
    pointMemory<IMAGE_OPTIONAL_HEADER>(baseAddr + dosHeader->e_lfanew + 24);
if (optHeader->Magic != 0x10B)
    return 0;
```
*Listing 8-5: Xác nhận DOS header và optional header là hợp lệ*

Các lời gọi `pointMemory()` tạo ra các con trỏ tới hai phần header cần kiểm tra. *(Giải thích thêm: hằng số `+ 24` chính là độ lệch từ đầu `IMAGE_NT_HEADERS` bỏ qua 4 byte chữ ký `"PE\0\0"` và 20 byte của cấu trúc `IMAGE_FILE_HEADER` để chạm tới `IMAGE_OPTIONAL_HEADER`)*. Nếu một trong hai câu lệnh `if()` trả về `0`, điều đó có nghĩa là header tương ứng có magic number sai, đồng nghĩa PE header không hợp lệ.

Các tham chiếu tới IAT từ mã hợp ngữ đều được mã hóa cứng (hardcoded — ví dụ `CALL DWORD PTR [iat_slot_addr]`), nghĩa là mã máy không duyệt qua PE header mỗi lần gọi API để tìm IAT. Thay vào đó, mỗi lời gọi hàm có sẵn một vị trí tĩnh trỏ thẳng tới ô chứa địa chỉ hàm trong IAT. Điều này có nghĩa là việc ghi đè lên PE header để khai báo rằng tệp không có bảng import là một cách khả thi để chống lại IAT hook, và một số game thực sự áp dụng cơ chế bảo vệ này.

Để xử lý trường hợp đó, bạn cũng cần đảm bảo rằng IAT của game vẫn thực sự tồn tại. **Listing 8-6** minh họa cách thêm bước kiểm tra này vào đoạn mã ở **Listing 8-5**.

```cpp
auto IAT = optHeader->DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT];
if (IAT.Size == 0 || IAT.VirtualAddress == 0)
    return 0;
```
*Listing 8-6: Kiểm tra xem IAT có thực sự tồn tại hay không*

PE header chứa nhiều phần mục lưu thông tin về mã nguồn ứng dụng, tài nguyên nhúng, bảng định vị lại (relocations), v.v. Đoạn mã trong **Listing 8-6** đặc biệt quan tâm đến phần thư mục dữ liệu, nơi — như bạn có thể đoán — lưu trữ nhiều loại bảng dữ liệu khác nhau. Mỗi loại dữ liệu được quản lý qua một mục riêng, và trường `DataDirectory` của `IMAGE_OPTIONAL_HEADER` là một mảng các tiêu đề thư mục mô tả kích thước (`Size`) và địa chỉ ảo tương đối (`VirtualAddress`) của từng bảng dữ liệu. Windows API định nghĩa hằng số `IMAGE_DIRECTORY_ENTRY_IMPORT`, chính là chỉ số (index `1`) của bảng Import Descriptor trong mảng `DataDirectory`.

Do đó, đoạn mã này sử dụng `optHeader->DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT]` để lấy thông tin tiêu đề của bảng Import và kiểm tra xem `Size` và `VirtualAddress` đều khác 0 hay không — về cơ bản là xác nhận sự tồn tại của nó.

#### Duyệt qua IAT (Traversing the IAT)

Một khi đã biết IAT vẫn còn nguyên vẹn, bạn có thể bắt đầu duyệt qua nó — và đây là chỗ việc viết IAT hook bắt đầu trở nên "rối rắm" hơn. Bảng Import được tổ chức thành một mảng các cấu trúc gọi là **import descriptor** (bộ mô tả nhập). Có đúng một import descriptor cho mỗi DLL phụ thuộc, mỗi import descriptor trỏ tới một mảng các cấu trúc gọi là **thunk**, và mỗi thunk đại diện cho một hàm được nhập từ DLL phụ thuộc đó.

May mắn là Windows API định nghĩa sẵn cả import descriptor lẫn thunk thông qua hai cấu trúc tương ứng là `IMAGE_IMPORT_DESCRIPTOR` và `IMAGE_THUNK_DATA`. Việc có sẵn các cấu trúc này giúp bạn không phải tự khai báo lại, dù nó không làm đoạn mã duyệt IAT trở nên gọn gàng hơn chút nào. Để hiểu ý tôi, hãy xem **Listing 8-7**, phần mã xây dựng tiếp trên **Listing 8-4** đến **8-6**.

```cpp
auto impDesc =
    pointMemory<IMAGE_IMPORT_DESCRIPTOR>(baseAddr + IAT.VirtualAddress); // [1]
while (impDesc->FirstThunk) { // [2]
    auto thunkData =
        pointMemory<IMAGE_THUNK_DATA>(baseAddr + impDesc->OriginalFirstThunk); // [3]
    int n = 0;
    while (thunkData->u1.Function) { // [4]
        // Đoạn mã đặt hook sẽ nằm ở đây
        n++;
        thunkData++;
    }
    impDesc++;
}
```
*Listing 8-7: Duyệt qua IAT để tìm một hàm*

Lưu ý rằng các import descriptor sử dụng địa chỉ ảo tương đối (RVA) tính từ đầu PE header (base address), đoạn mã này cộng địa chỉ nền của module với `VirtualAddress` tìm được trong DataDirectory của bảng Import (`[1]`), tạo ra con trỏ `impDesc` trỏ tới import descriptor đầu tiên của module.

Các import descriptor được lưu thành một mảng tuần tự liên tiếp, và một descriptor có trường `FirstThunk` bằng `NULL` (0) báo hiệu kết thúc mảng. Biết được điều này, mã dùng vòng lặp `while` (`[2]`) chạy cho đến khi `impDesc->FirstThunk` bằng `NULL`, tăng con trỏ sang descriptor kế tiếp bằng `impDesc++` sau mỗi vòng lặp.

Với mỗi import descriptor, đoạn mã tạo một con trỏ tên là `thunkData` (`[3]`) trỏ tới thunk đầu tiên bên trong descriptor (thuộc bảng tên gốc — Import Name Table / `OriginalFirstThunk`). Sử dụng một vòng lặp quen thuộc, mã duyệt qua từng thunk (`[4]`) cho đến khi gặp một phần tử có trường `u1.Function` bằng `NULL`. Vòng lặp cũng dùng một biến nguyên `n` để theo dõi chỉ số (index) của thunk hiện tại, bởi vì chỉ số này cực kỳ quan trọng khi đặt hook.

#### Đặt IAT Hook (Placing the IAT Hook)

Từ bước này, việc đặt hook chỉ còn là tìm đúng tên hàm và thay thế địa chỉ hàm. Bạn có thể tìm tên hàm bên trong vòng lặp `while` lồng nhau như ở **Listing 8-8**.

```cpp
char* importFunctionName =
    pointMemory<char>(baseAddr + (DWORD)thunkData->u1.AddressOfData + 2);
```
*Listing 8-8: Tìm tên hàm được nhập*

Tên hàm cho mỗi thunk nằm tại vị trí `thunkData->u1.AddressOfData + 2` byte tính từ đầu module *(bởi vì `AddressOfData` trỏ tới cấu trúc `IMAGE_IMPORT_BY_NAME`, trong đó 2 byte đầu tiên là trường `WORD Hint`, ngay sau đó mới là chuỗi ký tự `Name`)*, vì vậy bạn cộng giá trị đó với địa chỉ nền của module để định vị chuỗi tên hàm trong bộ nhớ.

*(Lưu ý kỹ thuật: Nếu một hàm được import theo số thứ tự — Ordinal — thay vì theo tên, bit cao nhất của `AddressOfData` sẽ bằng 1; khi kiểm tra thực tế trên các file nhị phân phức tạp nên kiểm tra `!(thunkData->u1.Ordinal & IMAGE_ORDINAL_FLAG)` trước khi đọc chuỗi tên để tránh lỗi truy cập bộ nhớ).*

Sau khi lấy được con trỏ tới tên hàm, hãy dùng `strcmp()` để kiểm tra xem đó có phải hàm mục tiêu hay không:

```cpp
if (strcmp(importFuncName, funcName) == 0) {
    // Bước cuối cùng sẽ diễn ra tại đây
}
```

Khi đã định vị được hàm mục tiêu qua tên của nó, bạn chỉ cần ghi đè địa chỉ hàm bằng địa chỉ hàm mới của bạn. Khác với tên hàm (nằm ở bảng `OriginalFirstThunk`), các địa chỉ hàm thực tế được lưu trong một mảng nằm ở `FirstThunk` của mỗi import descriptor. Sử dụng biến chỉ số `n` từ vòng lặp thunk, cuối cùng bạn có thể đặt hook như minh họa ở **Listing 8-9**.

```cpp
auto vfTable = pointMemory<DWORD>(baseAddr + impDesc->FirstThunk);
DWORD original = vfTable[n];
auto oldProtection = protectMemory<DWORD>((DWORD)&vfTable[n], PAGE_READWRITE); // [1]
vfTable[n] = newFunc; // [2]
protectMemory<DWORD>((DWORD)&vfTable[n], oldProtection);
```
*Listing 8-9: Tìm và ghi đè địa chỉ hàm trong IAT*

Đoạn mã này định vị bảng địa chỉ hàm (hoạt động tương tự VF table) của descriptor hiện tại bằng cách cộng RVA của `FirstThunk` với địa chỉ nền của module. Bảng này là một mảng các địa chỉ hàm, nên đoạn mã dùng biến `n` làm chỉ số để tìm tới ô địa chỉ của hàm mục tiêu.

Khi đã tìm thấy địa chỉ, đoạn mã trong **Listing 8-9** hoạt động hệt như một VF hook thông thường: nó lưu lại địa chỉ hàm gốc, đặt quyền bảo vệ cho phần tử thứ `n` trong bảng thành `PAGE_READWRITE` (`[1]`), chèn địa chỉ hàm mới vào bảng (`[2]`), và cuối cùng khôi phục quyền bảo vệ cũ.

Nếu ghép nối các đoạn mã từ **Listing 8-4** đến **Listing 8-9** lại với nhau, hàm IAT hooking hoàn chỉnh sẽ trông như **Listing 8-10**.

```cpp
DWORD hookIAT(const char* funcName, DWORD newFunc)
{
    DWORD baseAddr = (DWORD)GetModuleHandle(NULL);
    auto dosHeader = pointMemory<IMAGE_DOS_HEADER>(baseAddr);
    if (dosHeader->e_magic != 0x5A4D)
        return 0;
    auto optHeader =
        pointMemory<IMAGE_OPTIONAL_HEADER>(baseAddr + dosHeader->e_lfanew + 24);
    if (optHeader->Magic != 0x10B)
        return 0;
    auto IAT =
        optHeader->DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT];
    if (IAT.Size == 0 || IAT.VirtualAddress == 0)
        return 0;
    auto impDesc =
        pointMemory<IMAGE_IMPORT_DESCRIPTOR>(baseAddr + IAT.VirtualAddress);
    while (impDesc->FirstThunk) {
        auto thunkData =
            pointMemory<IMAGE_THUNK_DATA>(baseAddr + impDesc->OriginalFirstThunk);
        int n = 0;
        while (thunkData->u1.Function) {
            char* importFuncName = pointMemory<char>
                (baseAddr + (DWORD)thunkData->u1.AddressOfData + 2);
            if (strcmp(importFuncName, funcName) == 0) {
                auto vfTable = pointMemory<DWORD>(baseAddr + impDesc->FirstThunk);
                DWORD original = vfTable[n];
                auto oldProtection =
                    protectMemory<DWORD>((DWORD)&vfTable[n], PAGE_READWRITE);
                vfTable[n] = newFunc;
                protectMemory<DWORD>((DWORD)&vfTable[n], oldProtection);
                return original;
            }
            n++;
            thunkData++;
        }
        impDesc++;
    }
    return 0;
}
```
*Listing 8-10: Hàm IAT hooking hoàn chỉnh*

Đây là đoạn mã phức tạp nhất mà chúng ta đã viết từ đầu sách đến giờ, và nó khá khó đọc khi bị nén vào một trang giấy. Nếu bạn vẫn chưa nắm bắt hết cách nó vận hành, bạn nên nghiên cứu kỹ tệp mã nguồn ví dụ đi kèm tài nguyên của cuốn sách trước khi tiếp tục.

#### Dùng IAT Hook để Đồng bộ hóa với Luồng Game (Using an IAT Hook to Sync with a Game Thread)

Với đoạn mã trong **Listing 8-10**, việc hook bất kỳ hàm Windows API nào trở nên đơn giản chỉ cần biết tên hàm và đúng nguyên mẫu của nó. Hàm `Sleep()` là một API rất hay được hook trong game hacking, vì các bot có thể tận dụng hook `Sleep()` để đồng bộ hóa luồng (thread-sync) với vòng lặp chính của game.

Dưới đây là một cách sử dụng `hookIAT()` để hook API `Sleep()`:

```cpp
VOID WINAPI newSleepFunction(DWORD ms)
{
    // Thực hiện các tác vụ nhạy cảm với luồng tại đây
    originalSleep(ms);
}

typedef VOID (WINAPI _origSleep)(DWORD ms);
_origSleep* originalSleep =
    (_origSleep*)hookIAT("Sleep", (DWORD)&newSleepFunction);
```

Đây là lý do cách này hiệu quả: ở cuối mỗi vòng lặp chính của game, nó thường gọi `Sleep()` để nghỉ cho đến khi sẵn sàng vẽ khung hình (frame) tiếp theo. Vì luồng chính của game đang tạm dừng trong hàm của bạn, bạn có thể làm bất cứ điều gì mình muốn một cách an toàn mà không phải lo lắng về vấn đề xung đột đồng bộ hóa. Một số game có thể không gọi `Sleep()`, hoặc gọi `Sleep()` từ nhiều luồng khác nhau, và những game đó sẽ đòi hỏi một phương pháp khác.

Một lựa chọn thay thế mang tính di động cao hơn là hook hàm API **`PeekMessageA()`**, bởi vì các game trên Windows thường xuyên gọi hàm đó ngay trong vòng lặp chính khi chờ nhận dữ liệu đầu vào (input). Khi đó, bot của bạn có thể thực hiện các thao tác nhạy cảm về luồng ngay bên trong hook `PeekMessageA()`, đảm bảo chúng luôn chạy trên đúng luồng chính của game. Bạn cũng có thể áp dụng phương pháp này để hook hai hàm API mạng là **`send()`** và **`recv()`**, vì việc chặn bắt hai hàm này cho phép bạn tạo ra một công cụ nghe lén gói tin (packet sniffer) một cách tương đối đơn giản.

:::note Ghi chú từ tác giả: Đồng bộ hóa với Luồng chính của Game (Getting in Sync with Thread Sync)
Mã tiêm vào của bạn chắc chắn sẽ phải đồng bộ hóa với vòng lặp chính của game, nếu không nó sẽ không thể hoạt động ổn định. Ví dụ, khi bạn đang đọc hoặc ghi một khối dữ liệu lớn hơn 4 byte (không nguyên tử / non-atomic), việc chạy lệch nhịp cho phép game đọc hoặc ghi vùng dữ liệu đó cùng lúc với bạn. Bạn sẽ "giẫm chân" lên game và ngược lại, dẫn đến hàng loạt lỗi tranh chấp dữ liệu (race conditions) và hỏng dữ liệu (data corruption). Tương tự, nếu bạn cố gọi một hàm nội bộ của game từ luồng riêng do bạn tự tạo, bạn có nguy cơ làm sập game nếu hàm đó không an toàn luồng (not thread-safe).

Vì IAT hook là một phép chỉnh sửa an toàn luồng trên cấu trúc PE đã nạp, chúng có thể được đặt từ bất kỳ luồng nào. Bằng cách đặt một IAT hook lên một hàm được gọi trước hoặc sau vòng lặp chính của game, bạn có thể đồng bộ hóa hiệu quả với luồng chính của game. Tất cả những gì bạn cần làm là đặt hook và thực thi mọi đoạn mã nhạy cảm về luồng ngay từ bên trong hàm callback của hook đó.
:::

:::concept Giải nghĩa Kỹ thuật: Giải phẫu PE Headers & Chuỗi Truy vết Bảng Import
Để viết hoặc đọc hiểu bất kỳ công cụ phân tích/hooking PE nào trên Windows, bạn cần nắm rõ chuỗi liên kết con trỏ từ địa chỉ nền (`baseAddr`) tới hai bảng song song **INT** và **IAT**:

1. **`IMAGE_DOS_HEADER`** (tại `baseAddr`):
   - `e_magic`: Phải bằng `0x5A4D` (`"MZ"`).
   - `e_lfanew`: Độ dời (offset) từ `baseAddr` trỏ tới `IMAGE_NT_HEADERS`.
2. **`IMAGE_NT_HEADERS`** (tại `baseAddr + e_lfanew`):
   - `Signature`: `0x00004550` (`"PE\0\0"`, 4 byte).
   - `FileHeader` (`IMAGE_FILE_HEADER`, 20 byte): Chứa kiến trúc máy (`Machine`: `0x014C` cho x86, `0x8664` cho x64) và số lượng section.
   - `OptionalHeader` (`IMAGE_OPTIONAL_HEADER32/64`, bắt đầu tại `+24` byte sau `e_lfanew`): Có `Magic` là `0x10B` (PE32) hoặc `0x20B` (PE32+ / 64-bit). Mảng `DataDirectory[16]` ở cuối cấu trúc này chứa RVA và Size của các bảng quan trọng; mục số 1 (`IMAGE_DIRECTORY_ENTRY_IMPORT`) trỏ tới bảng Import.
3. **`IMAGE_IMPORT_DESCRIPTOR`** (mảng tại `baseAddr + DataDirectory[1].VirtualAddress`):
   Mỗi phần tử đại diện cho một DLL được import (ví dụ `KERNEL32.dll`, `USER32.dll`) và sở hữu **hai con trỏ mảng thunk song song**:
   - **`OriginalFirstThunk` (Import Name Table — INT)**: Chỉ chứa thông tin tên hàm (`IMAGE_IMPORT_BY_NAME`) hoặc Ordinal; **không bị Windows Loader ghi đè** khi nạp tiến trình.
   - **`FirstThunk` (Import Address Table — IAT)**: Trước khi nạp, nội dung giống hệt INT; **sau khi Windows Loader nạp xong**, từng phần tử `IMAGE_THUNK_DATA` trong mảng này bị ghi đè thành **địa chỉ thực tế** của hàm trong DLL tương ứng (nằm ở phần tử có cùng chỉ số `n`).
4. **Cơ chế hoạt động của IAT Hook**: Duyệt song song `OriginalFirstThunk` (để đối chiếu tên hàm ở chỉ số `n`) và `FirstThunk` (để đọc/ghi địa chỉ hàm ở đúng chỉ số `n` đó). Lưu ý: trên các bản Windows hiện đại, trang chứa IAT thường được đặt cờ `PAGE_READONLY` (nhờ tính năng Read-Only IAT hoặc `/BIND`), nên luôn cần gọi `VirtualProtect` sang `PAGE_READWRITE` trước khi sửa.
:::

### Jump Hooking

**Jump hooking** cho phép bạn hook mã tại những vị trí không hề có lệnh rẽ nhánh hay gọi hàm sẵn để thao túng. Một jump hook thay thế trực tiếp đoạn mã cần hook bằng một lệnh nhảy không điều kiện (`JMP`) trỏ tới một **hàm cầu nối (trampoline function)**. Khi luồng thực thi chạm tới lệnh nhảy đó, hàm trampoline sẽ lưu lại toàn bộ giá trị thanh ghi (registers) và cờ trạng thái (flags) hiện tại, gọi một hàm callback do bạn tùy chọn, khôi phục các thanh ghi, khôi phục các cờ, thực thi lại đúng những lệnh gốc đã bị hook ghi đè, và cuối cùng nhảy quay trở lại đoạn mã nằm ngay bên dưới vị trí đặt hook. Quy trình này được minh họa trong **Hình 8-1**.

![Hình 8-1: Cơ chế hoạt động của Jump Hook (Figure 8-1)](./assets/figures/fig-8-1.png)

Để tiện đối chiếu từng lệnh trong sơ đồ **Hình 8-1**, bốn khối mã hợp ngữ tương ứng trong hình được trình bày chi tiết dưới đây:

```nasm
; === Original Code (Mã gốc) ===       ; === Hooked Code (Mã sau khi hook) ===
SUB EAX, 1                             SUB EAX, 1
ADD EBX, EAX                           ADD EBX, EAX
PUSH EBX                               PUSH EBX
MOV ECX, ESI                           MOV ECX, ESI
CALL function                          CALL function
POP EAX                                JMP trampoline   ; Ghi đè 4 lệnh bên dưới
MOV AL, 1                              RETN
POP EDI
POP ESI
RETN

; === Trampoline (Cầu nối) ===          ; === Callback (Hàm xử lý của bạn) ===
PUSHFD                                 // Thực hiện các tác vụ của bạn
PUSHAD                                 RETN
CALL callback
POPAD
POPFD
POP EAX         ; Thực thi lại
MOV AL, 1       ; các lệnh gốc
POP EDI         ; đã bị ghi đè
POP ESI
JMP restore     ; Nhảy về ngay sau JMP trampoline (tại RETN)
```

Khối **Original Code** cho thấy một ví dụ về mã hợp ngữ nguyên bản bạn có thể bắt gặp trong game, còn khối **Hooked Code** cho thấy đoạn mã đó trông như thế nào sau khi bị gắn jump hook. Khối **Trampoline** minh họa một hàm trampoline mẫu bằng hợp ngữ, và khối **Callback** đại diện cho đoạn mã mà bạn muốn thực thi thông qua việc hooking. Ở mã gốc, hợp ngữ thực thi tuần tự từ trên xuống dưới. Ở mã đã bị hook, để đi từ lệnh `SUB EAX, 1` tới lệnh `RETN`, luồng thực thi bắt buộc phải đi theo đường dẫn mũi tên nét đứt qua `Trampoline` và `Callback`.

:::note Ghi chú từ tác giả
Nếu mã callback của bạn đơn giản, nó có thể được tích hợp thẳng vào bên trong trampoline thay vì tách ra hàm riêng. Ngoài ra, không phải lúc nào cũng bắt buộc phải lưu và khôi phục toàn bộ thanh ghi cùng cờ trạng thái, nhưng làm như vậy là một thói quen tốt (best practice) để tránh làm hỏng trạng thái tính toán của game.
:::

#### Đặt một Lệnh Nhảy (Placing a Jump)

Mã byte của một lệnh nhảy không điều kiện gần (near unconditional jump) rất giống với near call, ngoại trừ byte đầu tiên là **`0xE9`** thay vì `0xE8`. (Xem lại phần *"Làm việc với Near Call trong Bộ nhớ"* để ôn lại cách tính offset). Trong **Hình 8-1**, lệnh nhảy không điều kiện `JMP trampoline` đã thay thế bốn lệnh sau:

```nasm
POP EAX
MOV AL, 1
POP EDI
POP ESI
```

Trong trường hợp này, bạn phải thay thế nhiều lệnh tuần tự liên tiếp để đủ chỗ chứa 5 byte kích thước của lệnh nhảy không điều kiện `JMP`. Bạn cũng có thể bắt gặp những trường hợp tổng kích thước của một (hoặc nhiều) lệnh bị thay thế **lớn hơn 5 byte** (vì không được cắt ngang giữa chừng một lệnh). Khi điều đó xảy ra, hãy lấp đầy những byte dư thừa còn lại bằng các lệnh `NOP`.

Bây giờ, hãy xem cách thay thế những lệnh đó bằng mã nguồn. **Listing 8-11** trình bày hàm dùng để đặt một jump hook.

```cpp
DWORD hookWithJump(DWORD hookAt, DWORD newFunc, int size)
{
    if (size > 12) // Không bao giờ nên phải thay thế từ 12+ byte trở lên
        return 0;
    DWORD newOffset = newFunc - hookAt - 5; // [1]
    auto oldProtection =
        protectMemory<DWORD[3]>(hookAt + 1, PAGE_EXECUTE_READWRITE);
    writeMemory<BYTE>(hookAt, 0xE9); // [2]
    writeMemory<DWORD>(hookAt + 1, newOffset); // [3]
    for (unsigned int i = 5; i < size; i++)
        writeMemory<BYTE>(hookAt + i, 0x90);
    protectMemory<DWORD[3]>(hookAt + 1, oldProtection);
    return hookAt + 5;
}
```
*Listing 8-11: Cách đặt một jump hook*

Hàm này nhận vào địa chỉ cần đặt hook (`hookAt`), địa chỉ hàm đích (`newFunc` — tức trampoline), và kích thước vùng nhớ cần ghi đè tính bằng byte (`size`). Đầu tiên, nó tính toán độ dời tương đối giữa điểm đặt hook và trampoline rồi lưu kết quả vào `newOffset` (`[1]`). Tiếp theo, quyền `PAGE_EXECUTE_READWRITE` được áp dụng cho vùng nhớ sắp sửa đổi. Lệnh nhảy không điều kiện (`0xE9`) (`[2]`) và độ dời tới địa chỉ hàm trampoline (`[3]`) sau đó được ghi vào bộ nhớ, rồi một vòng lặp `for` sẽ ghi các lệnh `NOP` (`0x90`) vào bất kỳ byte thừa nào bị bỏ lại (từ vị trí thứ 5 đến `size - 1`). Sau khi khôi phục quyền bảo vệ bộ nhớ cũ, `hookWithJump()` trả về địa chỉ quay lại ngay sau lệnh nhảy (`hookAt + 5`, hoặc trong thực tế khi có NOP đệm sau lệnh nhảy có thể trả về `hookAt + size`, cả hai đều rơi xuống lệnh tiếp theo sau vùng NOP).

Hãy để ý rằng hàm `hookWithJump()` kiểm tra chắc chắn `size` không vượt quá `12` trước khi đặt nhảy. Kiểm tra này rất quan trọng bởi vì một lệnh nhảy chiếm 5 byte, nghĩa là nó có thể đè lên tối đa 5 lệnh nếu 4 lệnh đầu tiên mỗi lệnh dài 1 byte. Nếu 4 lệnh đầu mỗi lệnh 1 byte, thì lệnh thứ năm phải dài hơn 8 byte mới làm kích hoạt điều kiện `if (size > 12)`. Vì các lệnh x86 dài từ 9 byte trở lên là cực kỳ, cực kỳ hiếm, `12` là một ngưỡng giới hạn an toàn nhưng vẫn đủ linh hoạt. Có bước kiểm tra này giúp ngăn chặn hàng loạt lỗi thảm khốc, đặc biệt nếu bot của bạn tự động dò kích thước tham số `size` tại thời điểm chạy. Chẳng hạn, nếu bot tính sai và truyền vào `size` bằng `500,000,000`, chốt chặn này sẽ ngăn bạn "NOP cả vũ trụ".

#### Viết Hàm Trampoline (Writing the Trampoline Function)

Sử dụng hàm trong **Listing 8-11**, bạn có thể tái hiện lại đúng mô hình hook ở **Hình 8-1**, nhưng trước hết bạn cần tạo hàm trampoline như sau:

```cpp
DWORD restoreJumpHook = 0;

void __declspec(naked) myTrampoline()
{
    __asm {
        PUSHFD                  // [1]
        PUSHAD                  // [2]
        CALL jumpHookCallback   // [3]
        POPAD                   // [4]
        POPFD                   // [5]
        POP EAX                 // [6]
        MOV AL, 1
        POP EDI
        POP ESI                 // [7]
        JMP [restoreJumpHook]   // [8]
    }
}
```

Giống hệt trampoline được mô tả bên cạnh **Hình 8-1**, hàm trampoline này lưu toàn bộ cờ trạng thái (`[1]`) và các thanh ghi hiện tại (`[2]`), gọi hàm callback (`[3]`), khôi phục các thanh ghi (`[4]`), khôi phục các cờ (`[5]`), thực thi lại những lệnh gốc đã bị hook thay thế từ (`[6]`) đến (`[7]`), và cuối cùng nhảy trở về đoạn mã gốc ngay bên dưới lệnh nhảy và các lệnh `NOP` (`[8]`).

:::note Ghi chú từ tác giả
Để đảm bảo trình biên dịch không tự động sinh ra bất kỳ mã phụ trợ nào (như mã thiết lập/dọn dẹp stack frame — prologue/epilogue) bên trong hàm trampoline, hãy luôn khai báo hàm trampoline với thuộc tính **`__declspec(naked)`**.
:::

#### Hoàn thiện Jump Hook (Finishing the Jump Hook)

Một khi đã tạo xong trampoline, hãy định nghĩa hàm callback và gắn hook như sau:

```cpp
void jumpHookCallback() {
    // Thực hiện các tác vụ tại đây
}

restoreJumpHook = hookWithJump(0xDEADBEEF, (DWORD)&myTrampoline, 5);
```

Cuối cùng, bên trong hàm `jumpHookCallback()`, bạn thực thi đoạn mã dựa trên hook này. Nếu mã của bạn cần đọc hoặc ghi giá trị của các thanh ghi đúng như trạng thái lúc hook được kích hoạt, bạn thật sự gặp may rồi đấy. Lệnh `PUSHAD` đẩy các thanh ghi lên ngăn xếp theo đúng thứ tự: `EAX`, `ECX`, `EDX`, `EBX`, `ESP` gốc, `EBP`, `ESI`, và `EDI` (nghĩa là trên đỉnh stack, theo chiều đọc tham số C `__cdecl` từ thấp lên cao, chúng xuất hiện theo thứ tự ngược lại). Vì trampoline gọi `PUSHAD` ngay trước lệnh `CALL jumpHookCallback()`, bạn có thể tham chiếu trực tiếp tới các giá trị thanh ghi như những tham số của hàm callback như sau:

```cpp
void jumpHookCallback(DWORD EDI, DWORD ESI, DWORD EBP, DWORD ESP,
                      DWORD EBX, DWORD EDX, DWORD ECX, DWORD EAX) {
    // Thực hiện các tác vụ tại đây
}

restoreJumpHook = hookWithJump(0xDEADBEEF, (DWORD)&myTrampoline, 5);
```

Bởi vì trampoline sử dụng `POPAD` để khôi phục trực tiếp các thanh ghi từ chính những giá trị nằm trên ngăn xếp này, mọi thay đổi bạn thực hiện lên các tham số trong `jumpHookCallback()` sẽ được áp dụng thẳng vào các thanh ghi CPU thực tế khi chúng được khôi phục khỏi ngăn xếp! *(Lưu ý kỹ thuật nhỏ: Vì `jumpHookCallback` theo mặc định là `__cdecl`, địa chỉ trả về của lệnh `CALL` nằm ngay trên `EDI` và bên gọi không dọn stack khi quay lại trampoline nếu không có `ADD ESP, ...` — trong trường hợp thực tế khi khai báo tham số trên stack của `PUSHAD` không có lệnh dọn, `POPAD` sẽ lấy lại đúng giá trị trên stack miễn là `jumpHookCallback` không tự ý `RET N`, tuy nhiên cần lưu ý không thay đổi số byte trên stack và chỉ sửa giá trị các tham số tại chỗ `[ESP+offset]`).*

---

:::modern2026 Tiến hóa Hooking trên Kiến trúc x64 & Các Thư viện Chuẩn mực năm 2026 | status=evolved
Toàn bộ các đoạn mã trong Chương 8 gốc được viết cho kiến trúc **x86 32-bit (`DWORD`)** và trình biên dịch MSVC cổ điển. Khi chuyển sang môi trường game và phần mềm **x64 (64-bit)** hiện đại năm 2026, kỹ thuật hooking đã tiến hóa mạnh mẽ ở các điểm cốt lõi sau:

1. **Giới hạn ±2 GB của Nhảy Tương đối 5-byte (`0xE8`/`0xE9`)**:
   Trên x64, không gian địa chỉ ảo người dùng trải dài tới 128 TB (`0x00000000'00000000` – `0x00007FFF'FFFFFFFF`), trong khi lệnh `JMP rel32` (`0xE9`) hay `CALL rel32` (`0xE8`) vẫn chỉ dùng offset 32-bit có dấu (`±2 GB`). Nếu DLL/trampoline của bạn được hệ điều hành cấp phát cách địa chỉ hàm đích quá 2 GB, phép trừ `newFunc - hookAt - 5` sẽ bị tràn (truncate) và nhảy vào địa chỉ lỗi gây crash tức thì.
   - **Giải pháp cấp phát gần (Near Allocation)**: Quét các vùng nhớ trống quanh địa chỉ mục tiêu bằng `VirtualQuery()` và cấp phát trampoline trong phạm vi `±2 GB` để giữ nguyên được hook 5 byte.
   - **Giải pháp Nhảy Tuyệt đối 12–14 byte (Absolute Jump)**: Khi không thể cấp phát gần hoặc cần nhảy xa vượt ngưỡng 2 GB, bắt buộc phải ghi chuỗi lệnh nhảy tuyệt đối 64-bit:
     - **12 byte** (làm bẩn thanh ghi `RAX`): `48 B8 <8-byte addr>` (`MOV RAX, imm64`) + `FF E0` (`JMP RAX`).
     - **14 byte** (không làm bẩn bất kỳ thanh ghi nào — chuẩn mực an toàn): `FF 25 00 00 00 00 <8-byte addr>` (`JMP QWORD PTR [RIP+0]`, kế tiếp ngay sau là 8 byte địa chỉ đích 64-bit).
2. **Không còn Inline Assembly (`__asm`) & `__declspec(naked)` trên MSVC x64**:
   Trình biên dịch MSVC x64 đã loại bỏ hoàn toàn từ khóa `__asm` và `__declspec(naked)`. Nếu cần viết trampoline hoặc stub hợp ngữ thuần trên x64, lập trình viên phải dùng tệp `.asm` riêng biệt với **MASM (`ml64.exe`)**, dùng bộ biên dịch nhúng như **AsmJit**, hoặc viết trực tiếp mã máy vào vùng nhớ `PAGE_EXECUTE_READWRITE` / `RX`.
3. **Các Thư viện Hooking Chuẩn mực năm 2026**:
   Trong thực tế hiện đại, việc tự tính tay `size` của lệnh hay tự viết trampoline bằng `PUSHAD`/`POPAD` (vốn đã bị xóa bỏ trên x64) rất dễ sai sót do phải di dời các lệnh phụ thuộc `RIP-relative` (lệnh `LEA`/`MOV`/`CALL` tương đối theo `RIP`). Thay vào đó, các kỹ sư sử dụng **disassembler engine** (như Zydis, Capstone) tích hợp sẵn trong các thư viện chuẩn mực:
   - **MinHook**: Nhẹ, mã nguồn tối giản, hỗ trợ cả x86 và x64, tự động cấp phát trampoline trong ngưỡng ±2GB kèm relay jump.
   - **Microsoft Detours 4.x**: Thư viện chính chủ của Microsoft, ổn định cao, hỗ trợ đầy đủ x86/x64/ARM64 và di dời lệnh RIP-relative chuẩn xác.
   - **PolyHook 2**: Kiến trúc C++ hiện đại hỗ trợ đa dạng chiến lược (Detour x86/x64, VMT/VFTable Shadowing, IAT/EAT Hook, Vectored Exception Handling / Hardware Breakpoint Hook).
:::

:::modern2026 Khả năng Sống sót năm 2026: Patching Vùng `.text`, IAT Hook dưới Góc nhìn Toàn vẹn Trang nhớ, HVCI & CFG | status=obsolete
Các kỹ thuật chỉnh sửa trực tiếp mã lệnh và bảng địa chỉ trong bộ nhớ người dùng (User-mode patching) như **NOPing**, **Call Hook**, **Jump Hook** (sửa phân đoạn `.text`) và **IAT Hooking** (sửa bảng Import) hiện nay **gần như vô hiệu hoặc bị phát hiện tức thì** trước các lớp phòng thủ năm 2026:

1. **Kiểm tra Toàn vẹn Trang mã từ Ring 0 (Kernel Anti-Cheat CRC / SHA Integrity Checks)**:
   Các hệ thống anti-cheat nhân (như Vanguard, Easy Anti-Cheat, BattlEye, ACE) liên tục băm (CRC32/SHA-256) toàn bộ các trang thuộc phân đoạn `.text`, `.rdata` (chứa `vftable`), và bảng **IAT** của tiến trình game rồi đối chiếu với ảnh gốc trên đĩa hoặc bảng chuẩn trên máy chủ. Chỉ cần 1 byte `0x90` (NOP), `0xE8`/`0xE9` (Call/Jump Hook), hay một con trỏ bị thay đổi trong IAT/vftable là hệ thống sẽ gắn cờ gian lận ngay lập tức. Ngoài ra, anti-cheat còn kiểm tra thuộc tính trang nhớ (`VirtualQuery`) để phát hiện các trang `.text` từng bị đổi quyền sang `PAGE_EXECUTE_READWRITE` hoặc bị tách khỏi **Shared Working Set (Copy-on-Write)**.
2. **HVCI (Hypervisor-Protected Code Integrity / Memory Integrity)**:
   Khi **VBS / HVCI** được bật trên Windows 11 (mặc định trên đa số máy chơi game hiện đại và bắt buộc bởi nhiều anti-cheat như Vanguard/FACEIT), Hypervisor (Ring -1) thực thi chính sách **W^X (Write XOR Execute)** ở cấp độ bảng trang EPT/SLAT: một trang nhớ đã từng có quyền ghi sẽ không thể được cấp quyền thực thi tùy tiện bởi mã không có chữ ký hợp lệ, và các trang mã đã ký không thể bị sửa đổi mà không bị chặn hoặc lộ dấu vết chuyển đổi quyền trang.
3. **Control Flow Guard (CFG) & Extended Flow Guard (XFG)**:
   Với các tệp thực thi biên dịch bật **CFG** (`/guard:cf`), mọi lời gọi hàm gián tiếp (`CALL [iat_slot]` hoặc `CALL [vftable_slot]`) đều đi qua hàm kiểm tra `__guard_check_icall_fptr` trước khi nhảy. Nếu bạn ghi đè địa chỉ trong **IAT** hoặc **VFTable** bằng một hàm nằm trong vùng nhớ tự cấp phát (`VirtualAlloc`) hoặc DLL chưa được đăng ký trong bảng bitmap mục tiêu hợp lệ của CFG, tiến trình sẽ kích hoạt ngoại lệ `STATUS_STACK_BUFFER_OVERRUN` (`0xC0000409`) và sập ngay lập tức. Với **XFG**, bộ xử lý còn kiểm tra khớp chữ ký băm 55-bit của nguyên mẫu hàm đích, khiến việc thay thế con trỏ hàm càng trở nên khắt khe hơn.
:::

## Áp dụng Call Hook lên Adobe AIR (Applying Call Hooks to Adobe AIR)

**Adobe AIR** là một nền tảng phát triển cho phép xây dựng các trò chơi đa nền tảng trong một môi trường tương tự như Adobe Flash. AIR từng là một framework phổ biến cho game trực tuyến, bởi nó cho phép lập trình viên viết mã đa nền tảng bằng một ngôn ngữ bậc cao linh hoạt có tên **ActionScript**. Tuy nhiên, ActionScript là ngôn ngữ thông dịch (*interpreted language*) và AIR thực thi mã này bên trong một máy ảo (*virtual machine*), khiến việc hook trực tiếp vào mã riêng của từng trò chơi chạy trên AIR trở nên bất khả thi. Thay vào đó, cách làm dễ dàng hơn nhiều là **hook thẳng vào chính runtime của Adobe AIR**.

Mã nguồn ví dụ cho phần này nằm trong thư mục `GameHackingExamples/Chapter8_AdobeAirHook` thuộc bộ tệp mã nguồn đi kèm cuốn sách. Đoạn mã này xuất phát từ một dự án cũ của tôi và hoạt động tốt trên mọi trò chơi sử dụng `Adobe AIR.dll` phiên bản `3.7.0.1530`. Tôi cũng từng cho nó chạy được trên vài phiên bản khác, nhưng không thể đảm bảo nó tương thích với các bản quá mới hoặc quá cũ — vì vậy hãy xem đây là một bài nghiên cứu tình huống (*case study*) điển hình.

### Khai thác Mỏ vàng RTMP (Accessing the RTMP Goldmine)

**Real Time Messaging Protocol (RTMP)** là một giao thức mạng dạng văn bản mà ActionScript sử dụng để tuần tự hóa (*serialize*) và gửi toàn bộ đối tượng (*object*) qua mạng. RTMP nằm trên tầng **HyperText Transfer Protocol (HTTP)**, còn phiên bản bảo mật của nó là **RTMPS** nằm trên tầng **HTTP Secure (HTTPS)**. RTMPS cho phép nhà phát triển game dễ dàng gửi và nhận nguyên vẹn các thể hiện đối tượng (*object instance*) qua kết nối được mã hóa mà không tốn nhiều công sức xử lý, biến nó thành giao thức mạng ưa thích cho mọi tựa game chạy trên nền tảng AIR.

:::note Ghi chú từ tác giả
Dữ liệu gửi qua RTMP/RTMPS được tuần tự hóa thông qua định dạng **Action Message Format (AMF)**; việc phân tích cú pháp (*parse*) các gói tin AMF nằm ngoài phạm vi của cuốn sách này. Nếu bạn tìm kiếm trực tuyến với từ khóa `"AMF3 Parser"`, bạn sẽ thấy rất nhiều mã nguồn có sẵn thực hiện việc đó.
:::

:::note Các Thư viện API Hooking Chuyên nghiệp (Professional API Hooking Libraries)
Hiện có nhiều thư viện hooking viết sẵn — chẳng hạn như **Microsoft Detours** và **MadCHook** — chỉ sử dụng *jump hook*. Các thư viện này có thể tự động phát hiện và đi theo các hook khác đã tồn tại, biết chính xác cần thay thế bao nhiêu câu lệnh, đồng thời tự động sinh hàm *trampoline* giúp bạn. Chúng làm được điều này vì tích hợp bộ giải mã hợp ngữ (*disassembler*) để duyệt qua từng câu lệnh máy nhằm xác định độ dài lệnh, đích nhảy (*jump destination*), v.v. Nếu bạn cần sử dụng các hook mạnh mẽ đến mức đó, lựa chọn sử dụng một trong các thư viện chuyên nghiệp này nhìn chung sẽ tốt hơn là tự viết lại từ đầu.
:::

Dữ liệu truyền qua RTMP và RTMPS cực kỳ giàu thông tin. Các gói tin mang theo đầy đủ dữ liệu về kiểu đối tượng, tên biến và giá trị của chúng. Đây thực sự là một **mỏ vàng**. Nếu có thể đánh chặn (*intercept*) luồng dữ liệu này theo thời gian thực, bạn có thể phản hồi tức thì trước mọi thay đổi của trạng thái game, quan sát vô số thông tin trọng yếu mà không cần đọc trực tiếp từ bộ nhớ, thậm chí phát hiện ra những mẩu dữ liệu hữu ích mà trước đó bạn không hề biết là có tồn tại.

Trước đây, tôi từng phát triển một công cụ đòi hỏi cái nhìn sâu sắc về toàn bộ trạng thái của một tựa game. Việc trích xuất lượng dữ liệu khổng lồ đó trực tiếp từ RAM gần như là bất khả thi hoặc cực kỳ gian nan. Sau một thời gian nghiên cứu, tôi nhận ra trò chơi sử dụng RTMPS để giao tiếp với máy chủ — và phát hiện đó đã thúc đẩy tôi bắt tay vào khai thác mỏ vàng này.

Vì RTMPS được mã hóa, tôi biết mình phải tìm cách hook vào các hàm mật mã (*cryptographic functions*) do AIR sử dụng trước khi có thể thu được dữ liệu đọc được. Sau khi tìm kiếm trên mạng, tôi tìm thấy mã nguồn của một công cụ nhỏ tên là **airlog**, được tạo ra bởi một game hacker khác cũng muốn ghi log các gói tin gửi qua RTMPS giống như tôi. Dù công cụ này hook đúng hai hàm mà tôi cần, mã nguồn của nó đã lỗi thời, lộn xộn, và tệ nhất là không chạy được trên phiên bản Adobe AIR mà tôi đang nhắm tới.

Dù vậy, nó không hề vô dụng. `airlog` không chỉ chỉ ra hai hàm mục tiêu, mà còn định vị chúng bằng cách quét các **mẫu byte (*byte pattern*)** đặc trưng bên trong thư viện Adobe AIR. Tuy nhiên, các mẫu byte này đã cũ tới ba năm nên không còn khớp nữa: các phiên bản Adobe AIR mới hơn đã thay đổi đủ nhiều khiến chuỗi byte hợp ngữ không còn giống hệt như trước. Sự khác biệt byte này là rào cản với mã nguồn của `airlog`, nhưng không làm khó được tôi.

Bên trong một khối hợp ngữ nội tuyến (*inline assembly block*), bạn có thể chèn các byte thô bằng chỉ thị sau:

```cpp
_emit BYTE
```

Nếu bạn thay `BYTE` bằng một giá trị như `0x03`, trình biên dịch sẽ xuất thẳng `0x03` như một byte trong mã máy hợp ngữ, bất chấp nó có hợp nghĩa hay không. Tận dụng mẹo này, tôi biên dịch ngược lại các mảng byte mẫu của `airlog` thành mã hợp ngữ trong một ứng dụng giả (*dummy application*). Đoạn mã đó chẳng làm gì cả và cũng không nhằm để chạy; thủ thuật này đơn giản chỉ giúp tôi gắn **OllyDBG** vào ứng dụng giả và quan sát dãy byte dưới dạng mã hợp ngữ đã dịch ngược (*disassembly*) sạch sẽ, dễ đọc.

Vì các byte đó đại diện cho đoạn mã bao quanh những hàm tôi cần, nên cấu trúc hợp ngữ của chúng cũng phản ánh đúng ngữ cảnh xung quanh hàm. Phần khung lệnh khá tiêu chuẩn và ít có khả năng thay đổi nhiều, nên tôi chuyển sự chú ý sang các **hằng số (*constants*)**. Đoạn mã có một vài giá trị tức thời (*immediate value*) được truyền làm độ lệch (*offset*) trong các câu lệnh. Hiểu rằng những hằng số offset này rất hay thay đổi giữa các bản biên dịch, tôi viết lại thuật toán khớp mẫu của `airlog` để hỗ trợ ký tự đại diện (*wildcard*), cập nhật các mẫu byte để biến mọi hằng số thành wildcard, rồi chạy tìm kiếm lại. Sau vài lần tinh chỉnh mẫu và rà soát qua một số kết quả trùng lặp, tôi đã lần ra chính xác hai hàm cần hook. Tôi đặt tên cho chúng là `encode()` và `decode()`, rồi bắt đầu xây dựng một công cụ tương tự `airlog` — nhưng tốt hơn.

:::concept Giải nghĩa Kỹ thuật: Giao thức RTMP/RTMPS & Kỹ thuật Plaintext Hooking trước/sau tầng mã hóa
**RTMP** (và biến thể bọc TLS là **RTMPS**) truyền tải các đối tượng ActionScript được tuần tự hóa bằng định dạng nhị phân **AMF0/AMF3**, trong đó vẫn giữ nguyên **tên lớp, tên thuộc tính (property name) và kiểu dữ liệu** dưới dạng chuỗi rõ ràng. Khi một ứng dụng sử dụng RTMPS, toàn bộ lưu lượng trên đường truyền mạng (bắt được qua Wireshark hay proxy TCP) đều bị mã hóa bằng TLS/SSL nên không thể đọc được nếu không có khóa phiên hoặc chứng chỉ tin cậy.

**Plaintext Hooking (Hook dữ liệu rõ trước mã hóa / sau giải mã)** giải quyết triệt để bài toán này bằng cách không cố phá vỡ thuật toán mã hóa, mà đứng tại ranh giới giữa tầng ứng dụng và thư viện mật mã trong bộ nhớ tiến trình:
* **Chiều gửi đi (*Outbound*):** Hook ngay tại đầu vào của hàm mã hóa (`encode()` / `SSL_write()`). Tại thời điểm hàm mới được gọi, bộ đệm (*buffer*) vẫn chứa **dữ liệu rõ (plaintext)** trước khi bị biến đổi thành bản mã (*ciphertext*).
* **Chiều nhận về (*Inbound*):** Cho phép hàm giải mã gốc (`decode()` / `SSL_read()`) chạy xong trước, sau đó mới đọc vùng đệm đầu ra — lúc này bản mã vừa được giải mã thành dữ liệu rõ ngay trong bộ nhớ.

Nhờ phương pháp này, hacker bỏ qua hoàn toàn cơ chế SSL Pinning hay trao đổi khóa phức tạp mà vẫn thu được toàn bộ gói tin AMF tự mô tả theo thời gian thực.
:::

### Hook Hàm `encode()` của RTMPS (Hooking the RTMPS `encode()` Function)

Tôi phát hiện rằng hàm `encode()` — chịu trách nhiệm mã hóa dữ liệu cho các gói tin gửi đi — là một hàm thành viên không ảo (*non-virtual*) dùng quy ước gọi `__thiscall`, nghĩa là nó được gọi thông qua một lệnh **near call**. Hơn nữa, lời gọi hàm này nằm bên trong một vòng lặp. Toàn bộ vòng lặp trông giống như **Listing 8-12**, được lấy trực tiếp từ khung giải mã (*disassembly pane*) của OllyDBG.

```nasm
loop:
    MOV EAX, [ESI+3C58]
    SUB EAX, EDI
    PUSH EAX
(1) LEA EAX, [ESI+EDI+1C58]
    PUSH EAX
    MOV ECX, ESI
(2) CALL encode
    CMP EAX, -1
(3) JE SHORT endLoop
    ADD EDI, EAX
(4) CMP EDI, [ESI+3C58]
    JL loop
endLoop:
```
*Listing 8-12: Vòng lặp gọi hàm `encode()`*

Qua phân tích kết hợp với gợi ý từ `airlog`, tôi xác định được hàm `encode()` được gọi tại `(2)` nhận vào hai tham số trên ngăn xếp là một mảng byte và độ dài bộ đệm (ta gọi lần lượt là `buffer` và `size`). Hàm trả về `-1` nếu thất bại, ngược lại trả về `size` (số byte đã xử lý). Hàm này xử lý theo từng khối (*chunk*) `4.096` byte, đó là lý do lời gọi nằm trong một vòng lặp.

Khi chuyển thành mã giả (*pseudocode*) dễ đọc hơn, vòng lặp gọi `encode()` có dạng như sau (các số đánh dấu tương ứng với các lệnh hợp ngữ trong **Listing 8-12**):

```cpp
for (EDI = 0; EDI < /*(4)*/ [ESI+3C58]; ) {
    EAX = /*(2)*/ encode(/*(1)*/ &[ESI+EDI+1C58], [ESI+3C58] - EDI);
    if (EAX == -1) /*(3)*/ break;
    EDI += EAX;
}
```

Tôi không quan tâm bản thân `encode()` thực hiện thuật toán gì bên trong, nhưng tôi cần toàn bộ vùng đệm mà nó đang duyệt qua — và hook `encode()` chính là phương tiện để lấy được vùng đệm đó. Quan sát vòng lặp thực tế ở **Listing 8-12**, tôi biết chắc rằng toàn bộ vùng đệm của thể hiện đối tượng đang gọi nằm tại `ESI+0x1C58`, tổng kích thước nằm tại `ESI+0x3C58`, và `EDI` giữ biến đếm vòng lặp (*loop counter*). Tôi thiết kế hook dựa trên các dữ kiện này, kết quả là một **hook hai phần**.

Phần đầu tiên của hook là hàm `reportEncode()`, dùng để ghi nhận toàn bộ vùng đệm ngay ở vòng lặp đầu tiên. Dưới đây là mã nguồn đầy đủ của `reportEncode()`:

```cpp
DWORD __stdcall reportEncode(
    const unsigned char* buffer,
    unsigned int size,
    unsigned int loopCounter)
{
    if (loopCounter == 0)
        printBuffer(buffer, size);
    return origEncodeFunc;
}
```

Hàm này nhận `buffer`, `size` và `loopCounter` làm tham số, rồi trả về địa chỉ của hàm mà tôi đặt tên là `encode()`. Tuy nhiên, trước khi gọi đến `reportEncode()`, phần thứ hai của hook — hàm `myEncode()` — phải gánh toàn bộ công việc "tay chân" ở tầng thấp để trích xuất `buffer`, `size` và `loopCounter` như sau:

```cpp
void __declspec(naked) myEncode()
{
    __asm {
        MOV EAX, DWORD PTR SS:[ESP + 0x4]     // get buffer
        MOV EDX, DWORD PTR DS:[ESI + 0x3C58]  // get full size
        PUSH ECX           // store ecx
        PUSH EDI           // push current pos (loop counter)
        PUSH EDX           // push size
        PUSH EAX           // push buffer
        CALL reportEncode  // report the encode call
        POP ECX            // restore ecx
        JMP EAX            // jump to encode
    }
}
```

Hàm `myEncode()` là một hàm thuần hợp ngữ (`__declspec(naked)`) thay thế lời gọi hàm `encode()` gốc thông qua một **near call hook**. Sau khi cất `ECX` (chứa con trỏ `this` của `__thiscall`) lên stack, `myEncode()` lấy `buffer`, tổng kích thước `size` và `loopCounter` (`EDI`) rồi truyền chúng vào `reportEncode()`. Sau khi `reportEncode()` chạy xong và trả về địa chỉ hàm gốc trong `EAX`, `myEncode()` khôi phục lại `ECX` và nhảy thẳng (`JMP EAX`) vào đầu hàm `encode()`, giúp hàm gốc thực thi và trả về vòng lặp một cách hoàn toàn tự nhiên.

Vì `myEncode()` dọn dẹp sạch mọi thứ mình đã đẩy lên stack trước đó (và `reportEncode()` dùng quy ước `__stdcall` nên tự dọn tham số của nó), stack vẫn giữ nguyên các tham số ban đầu và địa chỉ trả về (*return address*) tại đúng vị trí hợp lệ sau khi `myEncode()` chạy xong. Đó là lý do `myEncode()` nhảy thẳng vào `encode()` thay vì dùng lệnh `CALL`: ngăn xếp đã được thiết lập sẵn địa chỉ trả về và các tham số chuẩn xác, khiến `encode()` tin rằng mọi chuyện vẫn diễn ra hoàn toàn bình thường.

### Hook Hàm `decode()` của RTMPS (Hooking the RTMPS `decode()` Function)

Hàm tôi đặt tên là `decode()` — dùng để giải mã dữ liệu nhận về — cũng là một hàm `__thiscall` được gọi bên trong một vòng lặp. Nó cũng xử lý từng khối `4.096` byte và nhận `buffer` cùng `size` làm tham số. Vòng lặp của nó phức tạp hơn khá nhiều, chứa nhiều lời gọi hàm, các vòng lặp lồng nhau và các nhánh thoát vòng lặp, nhưng cách hook lại gần như tương tự khi hook hàm `encode()`. Nguyên nhân của sự phức tạp đó không liên quan đến kỹ thuật hooking, nhưng nó khiến đoạn mã rất khó tóm gọn, nên tôi sẽ không đưa mã nguồn vòng lặp gốc vào đây. Điểm cốt lõi là: một khi gạt bỏ mọi phần rườm rà, vòng lặp `decode()` chính là vòng lặp `encode()` chạy theo chiều ngược lại.

Một lần nữa, tôi thiết kế một **near call hook hai phần**. Phần thứ nhất là `reportDecode()` như sau:

```cpp
void __stdcall reportDecode(const unsigned char* buffer, unsigned int size)
{
    printBuffer(buffer, size);
}
```

Hàm này ghi log mọi gói tin đi qua. Vì lúc đó tôi chưa trích xuất được chỉ số vòng lặp, tôi quyết định ghi log từng phần gói tin (*partial packet*) riêng lẻ cũng hoàn toàn chấp nhận được.

Phần thứ hai của hook là hàm `myDecode()`, đóng vai trò hàm được gọi mới (*callee*) và thực hiện toàn bộ phần xử lý hợp ngữ:

```cpp
void __declspec(naked) myDecode()
{
    __asm {
        MOV EAX, DWORD PTR SS:[ESP + 0x4] // get buffer
        MOV EDX, DWORD PTR SS:[ESP + 0x8] // get size
        PUSH EDX                          // push size
        PUSH EAX                          // push buffer
    (1) CALL [origDecodeFunc]
        MOV EDX, DWORD PTR SS:[ESP + 0x4] // get the buffer
        PUSH EAX                          // store eax (return value)
        PUSH ECX                          // store ecx
        PUSH EAX                          // push size
        PUSH EDX                          // push buffer
        CALL reportDecode                 // report the results now
        POP ECX                           // restore ecx
    (2) POP EAX                           // restore eax (return value)
    (3) RETN 8                            // return and clean stack
    }
}
```

Tôi biết vùng đệm được giải mã tại chỗ (*decrypted in place*), tức là khối dữ liệu đang bị mã hóa sẽ bị ghi đè bằng dữ liệu đã giải mã ngay sau khi lời gọi `decode()` hoàn tất. Điều này buộc `myDecode()` phải gọi hàm `decode()` gốc `(1)` **trước** khi gọi `reportDecode()`, để `reportDecode()` đọc được kết quả sau khi đã giải mã. Cuối cùng, `myDecode()` cũng phải trả về đúng giá trị mà hàm `decode()` gốc trả về và tự dọn dẹp ngăn xếp — hai lệnh `POP EAX` `(2)` và `RETN 8` `(3)` ở cuối đảm nhiệm trọn vẹn việc đó.

### Đặt các Hook vào Bộ nhớ (Placing the Hooks)

Vấn đề tiếp theo tôi gặp phải là các hook này nhắm vào mã nằm bên trong module `Adobe AIR.dll`, chứ không phải module thực thi chính của trò chơi. Vì vị trí mã nằm trong DLL riêng, tôi cần tìm địa chỉ nền (*base address*) theo cách hơi khác. Thêm vào đó, vì cần các hook này hoạt động trên nhiều phiên bản Adobe AIR khác nhau, tôi cũng phải tìm được đúng địa chỉ cho từng phiên bản. Thay vì cố sưu tầm thủ công toàn bộ các phiên bản Adobe AIR, tôi tiếp tục học theo cách làm của `airlog` và quyết định tự động định vị địa chỉ bằng cách viết một bộ quét bộ nhớ (*memory scanner*) nhỏ gọn. Trước khi viết bộ quét, tôi cần cả địa chỉ nền (`base`) và kích thước (`size`) của `Adobe AIR.dll` để giới hạn vùng tìm kiếm chỉ nằm trong phạm vi module này.

Tôi lấy được hai giá trị đó bằng `Module32First()` và `Module32Next()` như sau:

```cpp
MODULEENTRY32 entry;
entry.dwSize = sizeof(MODULEENTRY32);
HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE, NULL);
DWORD base, size;
if (Module32First(snapshot, &entry) == TRUE) {
(1) while (Module32Next(snapshot, &entry) == TRUE) {
        std::wstring binaryPath = entry.szModule;
    (2) if (binaryPath.find("Adobe AIR.dll") != std::wstring::npos) {
            size = (DWORD)entry.modBaseSize;
            base = (DWORD)entry.modBaseAddr;
            break;
        }
    }
}
CloseHandle(snapshot);
```

Đoạn mã này duyệt qua mọi module trong tiến trình cho đến khi gặp `Adobe AIR.dll` `(1)`. Khi tìm thấy đúng mục nhập module tương ứng `(2)`, nó trích xuất hai thuộc tính `modBaseSize` và `modBaseAddr` rồi thoát vòng lặp ngay lập tức.

Bước tiếp theo là tìm ra một chuỗi byte đặc trưng để nhận diện chính xác từng hàm. Tôi quyết định sử dụng mã byte bao quanh mỗi lệnh gọi hàm. Tôi cũng phải đảm bảo mỗi chuỗi là duy nhất trong module, đồng thời tránh đưa các hằng số dễ thay đổi vào mẫu để đảm bảo khả năng tương thích đa phiên bản. **Listing 8-13** cho thấy hai chuỗi byte mà tôi đã chọn.

```cpp
const char encodeSeq[16] = {
    0x8B, 0xCE,                   // MOV ECX, ESI
    0xE8, 0xA6, 0xFF, 0xFF, 0xFF, // CALL encode
    0x83, 0xF8, 0xFF,             // CMP EAX, -1
    0x74, 0x16,                   // JE SHORT endLoop
    0x03, 0xF8,                   // ADD EDI, EAX
    0x3B, 0xBE};                  // part of CMP EDI, [ESI+0x3C58]

const char decodeSeq[12] = {
    0x8B, 0xCE,                   // MOV ECX, ESI
    0xE8, 0x7F, 0xF7, 0xFF, 0xFF, // CALL decode
    0x83, 0xF8, 0xFF,             // CMP EAX, -1
    0x89, 0x86};                  // part of MOV [ESI+0x1C54], EAX
```
*Listing 8-13: Các chuỗi byte của `encode()` và `decode()`*

Hãy chú ý lệnh `CALL` (`0xE8 ...`) trong mỗi mẫu; đây chính là hai lời gọi tới các hàm của Adobe AIR mà tôi đặt tên là `encode()` và `decode()`. Tôi quét tìm các chuỗi này bằng hàm sau:

```cpp
DWORD findSequence(
    DWORD base, DWORD size,
    const char* sequence,
    unsigned int seqLen){
    for (DWORD adr = base; adr <= base + size - seqLen; adr++) {
        if (memcmp((LPVOID)sequence, (LPVOID)adr, seqLen) == 0)
            return adr;
    }
    return 0;
}
```

Coi vùng nhớ của `Adobe AIR.dll` như một mảng byte, hàm `findSequence()` tìm kiếm chuỗi byte mẫu như một mảng con bên trong mảng byte lớn đó và trả về địa chỉ của lần khớp đầu tiên. Khi đã có hàm `findSequence()`, việc tìm địa chỉ cần hook cho `encode()` và `decode()` trở nên cực kỳ đơn giản:

```cpp
DWORD encodeHookAt =
    findSequence(base, size, encodeSeq, 16) + 2;
DWORD decodeHookAt =
    findSequence(base, size, decodeSeq, 12) + 2;
```

Do lệnh `CALL` mục tiêu nằm cách đầu mỗi chuỗi tìm kiếm đúng 2 byte (sau 2 byte của lệnh `MOV ECX, ESI` là `0x8B, 0xCE`), tất cả những gì tôi cần làm là định vị mỗi chuỗi và cộng thêm `2`. Sau đó, bước cuối cùng chỉ là đặt hook bằng phương pháp đã trình bày ở mục **"Call Hooking"** (phần đầu Chương 8).

Khi hook hoàn tất, tôi có thể nhìn thấy từng mẩu dữ liệu đi lại giữa client của trò chơi và máy chủ. Hơn nữa, vì giao thức RTMPS truyền đi các đối tượng ActionScript đã được tuần tự hóa, bản thân dữ liệu gần như tự giải thích ý nghĩa của chính nó (*self-documenting*): mỗi mảnh thông tin đều đi kèm tên biến, mỗi biến nằm gọn gàng như một thành viên của đối tượng được mô tả rõ ràng, và mỗi đối tượng đều mang một tên gọi nhất quán. Như tôi đã nói — đó thực sự là một mỏ vàng.

:::modern2026 Thực trạng 2026: Adobe AIR & RTMPS đã bị khai tử — Chuyển dịch sang TLS 1.3, QUIC & Plaintext Hooking hiện đại | status=obsolete
Tại thời điểm 2026, hệ sinh thái **Adobe Flash / Adobe AIR** cho game thương mại đã bị khai tử hoàn toàn:
* Adobe đã ngừng hỗ trợ Flash Player từ cuối năm 2020 và chuyển giao quyền phát triển AIR cho HARMAN (chỉ còn tồn tại ở một số ứng dụng di sản hoặc công nghiệp nhỏ). Các tựa game từng nổi tiếng với client Adobe AIR như *League of Legends* (vốn là động lực khiến cộng đồng viết các công cụ kiểu `airlog` trước đây) đã bị Riot Games loại bỏ hoàn toàn từ năm 2017 để chuyển sang **League Client Update (LCU)** nền tảng Chromium Embedded Framework (CEF) sử dụng HTTPS/WebSocket.
* Các game trực tuyến hiện đại năm 2026 sử dụng **TLS 1.3** (qua OpenSSL, BoringSSL, Schannel), **QUIC**, hoặc giao thức UDP mã hóa **AEAD** tùy biến (như Valve GameNetworkingSockets, Epic Online Services) kết hợp Protocol Buffers / FlatBuffers thay vì AMF trên RTMP.
* **Giá trị trường tồn của nguyên lý:** Dù `Adobe AIR.dll` và AMF3 đã lùi vào quá khứ, kỹ thuật **Plaintext Hooking** (hook ngay trước khi mã hóa và sau khi giải mã) vẫn là phương pháp cốt lõi trong nghiên cứu bảo mật và phân tích giao thức hiện đại — ví dụ dùng **Frida** hoặc C++ hook các hàm `SSL_write` / `SSL_read` trong `libssl` / BoringSSL hoặc `EncryptMessage` / `DecryptMessage` của Windows SSPI để vượt qua Certificate Pinning và ghi nhận dữ liệu rõ.
:::

## Áp dụng Jump Hook và VF Hook lên Direct3D (Applying Jump Hooks and VF Hooks to Direct3D)

Khác với hook Adobe AIR vừa trình bày, các kỹ thuật hook nhắm vào **Direct3D** (thành phần đồ họa 3D thuộc bộ API DirectX của Microsoft) lại vô cùng phổ biến và có tài liệu hướng dẫn rất dồi dào. Direct3D xuất hiện ở khắp mọi nơi trong thế giới game PC: đại đa số trò chơi máy tính đều dùng thư viện này, đồng nghĩa với việc hook vào nó mang lại cho bạn một phương pháp cực kỳ mạnh mẽ để đánh chặn dữ liệu và thao túng tầng đồ họa trên rất nhiều tựa game khác nhau. Bạn có thể dùng hook Direct3D cho vô số tác vụ như phát hiện vị trí kẻ địch đang ẩn nấp, tăng độ sáng ở những khu vực tối trong game, hay hiển thị mượt mà các thông tin đồ họa bổ sung ngay lên màn hình. Để khai thác hiệu quả hook Direct3D, bạn cần làm quen với API của nó — nhưng nội dung trong cuốn sách này dư sức giúp bạn khởi đầu vững chắc.

Trong phần này, trước hết tôi sẽ giới thiệu ở mức tổng quan về một vòng lặp game sử dụng Direct3D trước khi đi thẳng vào phần cài đặt mã hook Direct3D. Thay vì mổ xẻ sâu cấu trúc nội bộ và kể lại quá trình điều tra như ở phần Adobe AIR, tôi sẽ trình bày phương pháp hook Direct3D phổ biến nhất — vì nó đã được kiểm chứng kỹ lưỡng và được phần lớn giới game hacker sử dụng.

Tài nguyên trực tuyến đi kèm cuốn sách cung cấp hai dự án mã nguồn mẫu cho phần này; bạn hãy mở chúng ngay nếu muốn thực hành theo. Phần thứ nhất — một ứng dụng Direct3D 9 mẫu để bạn thử nghiệm hack — nằm trong thư mục `GameHackingExamples/Chapter8_Direct3DApplication`. Phần thứ hai — mã nguồn hook thực tế — nằm trong `Chapter8_Direct3DHook`.

Tại bất kỳ thời điểm nào cũng có nhiều phiên bản Direct3D cùng được sử dụng, và mỗi phiên bản có cách hook riêng. Trong cuốn sách này, tôi tập trung vào hook **Direct3D 9**, bởi đây là phiên bản phổ biến duy nhất vẫn được Windows XP hỗ trợ.

:::note Ghi chú từ tác giả
Dù Windows XP đã ngừng vòng đời hỗ trợ (*end of life*), nhiều người chơi ở các quốc gia đang phát triển vẫn sử dụng nó làm hệ thống chơi game chính. Direct3D 9 chạy được trên mọi phiên bản Windows và sở hữu sức mạnh gần tương đương các thế hệ kế nhiệm, nên nhiều hãng game vẫn ưu tiên dùng nó thay vì các phiên bản mới hơn vốn thiếu tính tương thích ngược.
:::

### Vòng lặp Vẽ (The Drawing Loop)

Hãy bắt đầu ngay với một khóa cấp tốc về cách Direct3D vận hành. Bên trong mã nguồn của một trò chơi Direct3D, bạn sẽ luôn bắt gặp một vòng lặp vô hạn dùng để xử lý đầu vào (*input*) và dựng hình ảnh (*render*). Mỗi vòng lặp trong chu trình vẽ này được gọi là một **khung hình (*frame*)**. Nếu gạt bỏ mọi đoạn mã rườm rà và chỉ giữ lại bộ khung tối giản nhất, ta có thể hình dung vòng lặp chính của một game qua đoạn mã sau:

```cpp
int WINAPI WinMain(args)
{
    /* Some code here would be called
       to set up Direct3D and initialize
       the game. Leaving it out for brevity. */
    MSG msg;
    while(TRUE) {
        /* Some code would be here to handle incoming
           mouse and keyboard messages. */
        drawFrame(); // this is the function we care about
    }
    /* Some code here would be called to
       clean up everything before exiting. */
}
```

Hàm `WinMain` chính là điểm khởi đầu (*entry point*) của trò chơi. Nói ngắn gọn, nó khởi tạo game rồi đi vào vòng lặp chính. Bên trong vòng lặp chính, nó thực thi phần mã xử lý sự kiện nhập liệu từ người dùng trước khi gọi `drawFrame()` để vẽ lại toàn bộ màn hình bằng Direct3D. *(Hãy xem mã nguồn trong `GameHackingExamples/Chapter8_Direct3DApplication` để quan sát một vòng lặp game hoàn chỉnh có thể chạy được.)*

Mỗi lần được gọi, hàm `drawFrame()` sẽ vẽ lại toàn bộ màn hình. Đoạn mã bên trong trông đại khái như sau:

```cpp
void drawFrame()
{
(1) device->Clear(0, NULL, D3DCLEAR_TARGET, D3DCOLOR_XRGB(0, 0, 0), 1.0f, 0);
    device->BeginScene();
    // drawing will happen here
    device->EndScene();
    device->Present(NULL, NULL, NULL, NULL);
}
```

Sau khi xóa sạch màn hình bằng `device->Clear()` `(1)`, hàm `drawFrame()` gọi `device->BeginScene()` để mở khóa cảnh dựng (*scene*) cho phép vẽ. Tiếp theo, nó thực thi các lệnh vẽ (chi tiết các lệnh vẽ này làm gì chưa quan trọng lúc này) rồi khóa cảnh dựng lại bằng lời gọi `device->EndScene()`. Sau cùng, nó đẩy cảnh đã vẽ lên màn hình bằng cách gọi hàm `device->Present()`.

Hãy chú ý rằng tất cả các hàm trên đều được gọi như các hàm thành viên (*member function*) của một thể hiện đối tượng mang tên `device`. Đây đơn giản là đối tượng đại diện cho **Direct3D device**, thứ dùng để triệu gọi mọi lệnh dựng hình. Cũng đừng bận tâm khi thấy hàm minh họa trên chưa có lệnh vẽ vật thể thực thụ nào — ở thời điểm này, điều thực sự quan trọng là bạn nắm được các khái niệm cốt lõi ở tầng cao về vòng lặp vẽ, khung hình và Direct3D device. Tóm lại, vòng lặp chính của game đảm nhận hai nhiệm vụ:

* Xử lý các thông điệp đầu vào gửi tới cửa sổ game
* Vẽ trò chơi ra màn hình

Mỗi lần lặp lại chu trình đó tạo thành một *frame*, và mỗi *frame* đều được vẽ bởi một `device`. Việc chiếm quyền kiểm soát `device` cho phép bạn tiếp cận những chi tiết mô tả sâu sắc và nhạy cảm nhất về trạng thái của trò chơi; nói cách khác, bạn có thể nhìn thấu trạng thái game ngay sau khi dữ liệu đã được phân tích, xử lý và chuẩn bị hiển thị lên màn hình. Hơn thế nữa, bạn còn có thể chỉnh sửa đầu ra của trạng thái đó — hai siêu năng lực này mở đường cho bạn tạo ra đủ loại hack ấn tượng.

:::concept Giải nghĩa Kỹ thuật: Vòng lặp Dựng hình (Render Loop) & Cơ chế Double Buffering
Trong lập trình đồ họa thời gian thực (Direct3D/OpenGL/Vulkan), hình ảnh không bao giờ được vẽ trực tiếp lên bộ nhớ màn hình đang hiển thị, vì người dùng sẽ thấy hiện tượng nhấp nháy hoặc xé hình (*screen tearing*). Thay vào đó, GPU sử dụng tối thiểu hai bộ đệm gọi là **Double Buffering** (hoặc Triple Buffering):
1. **Front Buffer:** Bộ đệm đang được màn hình quét và hiển thị tới mắt người chơi.
2. **Back Buffer:** Bộ đệm ẩn nơi CPU/GPU thực hiện các lệnh vẽ (`Clear` -> `BeginScene` -> các lệnh `DrawPrimitive` -> `EndScene`).
3. **`Present()`:** Hoán đổi con trỏ (hoặc sao chép) *Back Buffer* ra *Front Buffer* để hiển thị khung hình hoàn chỉnh.

**Tại sao hacker thường hook `EndScene()` (hoặc `Present()`)?**
* Tại thời điểm `EndScene()` vừa được gọi (trước `origEndScene` chạy), game đã vẽ xong toàn bộ thế giới 3D, nhân vật và bản đồ lên *Back Buffer*, nhưng khung hình vẫn chưa được đẩy ra màn hình.
* Nếu bạn chèn mã vẽ (ESP box, đường ngắm, menu overlay, văn bản) ngay trước khi gọi `origEndScene()`, lớp đồ họa tùy biến của bạn sẽ nằm **đè lên trên cùng** hình ảnh game trong chính *Back Buffer* đó trước khi `Present()` xuất ra màn hình — mượt mà, không chớp giật và đồng bộ tuyệt đối với tốc độ khung hình (FPS) của game.
:::

### Tìm kiếm Thiết bị Direct3D (Finding the Direct3D Device)

Để kiểm soát một Direct3D device, bạn cần hook các hàm thành viên nằm trong **bảng hàm ảo (*VF table*)** của chính device đó. Tuy nhiên, có một trở ngại: việc dùng Direct3D API để tự khởi tạo một thể hiện mới của cùng lớp device từ bên trong mã tiêm (*injected code*) không đồng nghĩa với việc bạn sẽ dùng chung VF table với thể hiện device của game. Các Direct3D device sử dụng một cơ chế cài đặt VF table tùy biến tại thời điểm chạy (*runtime*), và **mỗi device được cấp một VF table riêng biệt**. Ngoài ra, các device đôi khi còn tự ghi đè lại VF table của chính nó, vô tình xóa sạch mọi hook của bạn và khôi phục địa chỉ hàm gốc. Cả hai đặc thù này của Direct3D buộc bạn chỉ còn một con đường duy nhất: **phải tìm ra địa chỉ của chính `device` thuộc về game và chỉnh sửa trực tiếp VF table của nó**.

Quy trình thực hiện gồm 4 bước:

1. Tự tạo một Direct3D device tạm và duyệt qua VF table của nó để tìm ra địa chỉ thực tế trong bộ nhớ của hàm `EndScene()`.
2. Đặt một **jump hook tạm thời** ngay tại đầu hàm `EndScene()`.
3. Khi hàm callback của jump hook được thực thi (do chính game gọi tới), lưu lại con trỏ `device` đã truyền vào hàm, gỡ bỏ jump hook và khôi phục luồng thực thi bình thường.
4. Từ thời điểm này, sử dụng **VF hook** trên `device` vừa thu được để hook bất kỳ hàm thành viên nào của Direct3D device.

#### Jump Hook hàm `EndScene()` (Jump Hooking `EndScene()`)

Vì mọi device đều sẽ gọi `EndScene()` ở cuối mỗi khung hình, bạn có thể đặt một jump hook lên `EndScene()` để bắt gọn tham số `device` của game ngay bên trong callback. Dù các thể hiện device khác nhau có những vùng nhớ VF table riêng biệt, nhưng các bảng này **vẫn trỏ tới cùng một địa chỉ mã máy của các hàm thực thi trong `d3d9.dll`**; do đó, bạn hoàn toàn có thể lấy được địa chỉ của `EndScene()` từ VF table của một device bất kỳ tự tạo. Sử dụng các lời gọi Direct3D API tiêu chuẩn, bạn có thể tạo một device cho riêng mình như sau:

```cpp
LPDIRECT3D9 pD3D = Direct3DCreate9(D3D_SDK_VERSION);
if (!pD3D) return 0;
D3DPRESENT_PARAMETERS d3dpp;
ZeroMemory( &d3dpp, sizeof(d3dpp) );
d3dpp.Windowed = TRUE;
d3dpp.SwapEffect = D3DSWAPEFFECT_DISCARD;
d3dpp.hDeviceWindow = hWnd;
LPDIRECT3DDEVICE9 device;
HRESULT res = pD3D->CreateDevice(
    D3DADAPTER_DEFAULT,
    D3DDEVTYPE_HAL,
    hWnd,
    D3DCREATE_SOFTWARE_VERTEXPROCESSING,
    &d3dpp, &device);
if (FAILED(res)) return 0;
```

Việc giải thích chi tiết mọi tham số của Direct3D nằm ngoài phạm vi cuốn sách này; bạn chỉ cần biết rằng đoạn mã trên tạo ra một Direct3D device hợp lệ có chứa hàm thành viên `EndScene()`. Địa chỉ của `EndScene()` nằm tại **chỉ mục (*index*) `42`** trong VF table của `device` (xem hộp *"Ý nghĩa của Device, Direct3D và VF Hook"* bên dưới để biết cách tìm ra chỉ mục này), và bạn có thể đọc địa chỉ đó bằng một phần đoạn mã VF table hook đã học ở mục **"Sử dụng VF Table Hook"** phần đầu chương:

```cpp
DWORD getVF(DWORD classInst, DWORD funcIndex)
{
    DWORD VFTable = readMemory<DWORD>(classInst);
    DWORD hookAddress = VFTable + funcIndex * sizeof(DWORD);
    return readMemory<DWORD>(hookAddress);
}
DWORD EndSceneAddress = getVF((DWORD)device, 42);
```

Một khi đã lấy được địa chỉ hàm, "thiết bị trinh sát" (*discovery device*) của bạn đã hoàn thành sứ mệnh và có thể bị hủy bỏ bằng lời gọi `Release()`:

```cpp
pD3D->Release();
device->Release();
```

Khi đã nắm trong tay địa chỉ `EndSceneAddress`, bạn sẵn sàng đặt hook vào bộ nhớ. Nhưng vì lúc này bạn mới chỉ có địa chỉ thô của hàm chứ chưa có con trỏ `device` của game, lựa chọn duy nhất của bạn là đặt một **jump hook** ngay tại đầu hàm `EndScene()`.

:::note Ý nghĩa của Device, Direct3D và VF Hook (The Meaning of Device, Direct3D, and VF Hooks)
Nếu bạn thắc mắc làm sao tôi biết chỉ mục của hàm `EndScene()` là `42`, hộp ghi chú này sẽ giải đáp cho bạn. Vì Direct3D 9 là một thư viện phát hành rộng rãi kèm SDK, bạn có thể nhìn thấy khá rõ những gì diễn ra bên dưới. Tệp header chính của thư viện là `d3d9.h`. Nếu mở tệp này trong trình soạn thảo và tìm kiếm `"EndScene"`, bạn sẽ rơi vào giữa một định nghĩa lớp đồ sộ khai báo hàng loạt hàm bằng các macro C. Đây chính là lớp cơ sở (`IDirect3DDevice9`) cho mọi cài đặt thiết bị Direct3D 9, định nghĩa toàn bộ các hàm ảo được lớp sử dụng.

Bảng VF table được trình biên dịch xây dựng theo **đúng thứ tự các hàm được khai báo trong mã nguồn**, vì vậy bạn có thể xác định chỉ mục của bất kỳ hàm thành viên nào chỉ bằng cách đếm dòng. Hãy cuộn lên đầu phần khai báo các phương thức của lớp (dòng `426` trong phiên bản thư viện của tôi, và nhiều khả năng cũng tương tự ở bản của bạn), ghi nhận dòng khai báo hàm đầu tiên (dòng `429`), sau đó cuộn xuống định nghĩa `EndScene()` và ghi nhận số dòng (dòng `473`). Cuối cùng, đếm số dòng trống hoặc dòng chú thích ở giữa (với tôi là `2` dòng) và làm một phép trừ đơn giản: `473 - 429 - 2 = 42`.

Xong xuôi! Hàm `EndScene()` là hàm thứ `43` được khai báo, nên nó nằm ở **vị trí chỉ mục `42`** (tính từ `0`) trong VF table. Một lợi thế khác khi có tệp header này là bạn thấy được chính xác tên hàm, kiểu tham số, tên tham số và kiểu trả về của từng hàm thành viên trong lớp device — nhờ đó về sau khi viết các hook mới, bạn luôn biết chính xác phải tra cứu ở đâu.
:::

:::concept Giải nghĩa Kỹ thuật: Kỹ thuật tạo Dummy Device để truy xuất bảng VFTable của `IDirect3DDevice9`
Tại sao ta phải tốn công tạo một `IDirect3DDevice9` giả (*Dummy Device* / *Discovery Device*) rồi lại hủy ngay lập tức?
1. **Vấn đề:** Con trỏ `IDirect3DDevice9*` thực sự của game thường được lưu trong một biến cục bộ, thành viên lớp hoặc vùng heap động sâu bên trong engine game — mỗi game mỗi khác, tìm qua Pointer Chain mất rất nhiều thời gian đảo ngược.
2. **Tính bất biến của mã máy trong `d3d9.dll`:** Dù mỗi đối tượng `IDirect3DDevice9` có thể trỏ tới một vùng nhớ bảng vtable khác nhau (hoặc bị wrapper bởi Steam/Discord/Anti-Cheat), bản thân đoạn mã thực thi của `CD3DBase::EndScene` trong `d3d9.dll` nằm tại cùng một địa chỉ ảo trong tiến trình đó.
3. **Chiến lược "Mượn đường bắt cóc":** Ta gọi `Direct3DCreate9` -> `CreateDevice` trên một cửa sổ ẩn/tạm (`hWnd`) để Direct3D runtime tự tạo ra một đối tượng `IDirect3DDevice9` hợp lệ. Đọc vtable của đối tượng giả ở index `42` cho ta ngay **địa chỉ tuyệt đối của `EndScene`**. Sau khi lấy xong địa chỉ thì hủy ngay Dummy Device để tránh rò rỉ tài nguyên GPU, rồi dùng địa chỉ đó đặt một *inline jump hook* chớp nhoáng: ngay khung hình đầu tiên game gọi `EndScene(pDevice)`, tham số đầu tiên trên stack chính là **con trỏ `pDevice` thật của game**!
:::

#### Đặt và Gỡ bỏ Jump Hook (Placing and Removing the Jump Hook)

Vì bạn chỉ dùng jump hook này đúng một lần duy nhất để bắt lấy `device` của game, bạn chỉ cần nó kích hoạt một lần. Ngay sau khi lấy được con trỏ `device`, bạn sẽ gỡ bỏ jump hook và khôi phục lại đoạn mã ở đầu hàm `EndScene()` để vòng lặp vẽ tiếp tục hoạt động bình thường. Tin hay không tùy bạn, nhưng điều này giúp mọi thứ đơn giản đi rất nhiều. Vì mã gốc sẽ được hoàn nguyên ngay lập tức, hàm trampoline của bạn không cần phải thực thi lại các câu lệnh đã bị ghi đè bởi lệnh nhảy, và cũng chẳng cần chèn thêm các byte `NOP` để căn lề lệnh. Tất cả những gì bạn cần làm là lưu lại các byte gốc và đặt hook. Để làm điều đó, hãy dùng một phiên bản chỉnh sửa nhẹ của đoạn mã jump hook trong **Listing 8-11**:

```cpp
unsigned char* hookWithJump(DWORD hookAt, DWORD newFunc)
{
    DWORD newOffset = newFunc - hookAt - 5;
(1) auto oldProtection = protectMemory<BYTE[5]>(hookAt, PAGE_EXECUTE_READWRITE);
    unsigned char* originals = new unsigned char[5];
    for (int i = 0; i < 5; i++)
    (2) originals[i] = readMemory<unsigned char>(hookAt + i);
(3) writeMemory<BYTE>(hookAt, 0xE9);
    writeMemory<DWORD>(hookAt + 1, newOffset);
    protectMemory<BYTE[5]>(hookAt, oldProtection);
    return originals;
}
```

Giống hàm trong **Listing 8-11**, hàm này mở quyền ghi cho vùng nhớ `(1)`, đặt lệnh nhảy `JMP` dài 5 byte `(3)`, rồi khôi phục quyền bảo vệ bộ nhớ ban đầu. Điểm khác biệt là trước khi ghi đè hook, nó cấp phát một bộ đệm 5 byte tên `originals` `(2)` và sao chép 5 byte gốc vào đó, rồi trả con trỏ `originals` về cho hàm gọi.

Khi đến lúc gỡ bỏ hook, hãy truyền `originals` vào hàm sau:

```cpp
void unhookWithJump(DWORD hookAt, unsigned char* originals)
{
    auto oldProtection = protectMemory<BYTE[5]>(hookAt, PAGE_EXECUTE_READWRITE);
    for (int i = 0; i < 5; i++)
        writeMemory<BYTE>(hookAt + i, originals[i]);
    protectMemory<BYTE[5]>(hookAt, oldProtection);
    delete [] originals;
}
```

Hàm này đơn giản duyệt qua mảng `originals` và lặng lẽ ghi trả lại đúng 5 byte ban đầu về vị trí cũ để mọi thứ trở lại nguyên vẹn khi luồng thực thi quay về đầu `EndScene()`. Khi sẵn sàng, bạn có thể đặt và gỡ hook chỉ bằng hai dòng lệnh sau:

```cpp
auto originals = hookWithJump(EndSceneAddress, (DWORD)&endSceneTrampoline);
unhookWithJump(EndSceneAddress, originals);
```

Một khi đã có hai hàm `hookWithJump()` và `unhookWithJump()`, bước tiếp theo là chuẩn bị callback để tìm ra `device`.

#### Viết Hàm Callback và Trampoline (Writing the Callback and Trampoline)

Mặc dù bạn lấy được địa chỉ `EndScene()` từ một VF table, bản thân `EndScene()` thực tế lại **không sử dụng quy ước gọi `__thiscall`**. Các lớp Direct3D thực chất là lớp bọc mỏng (*wrapper*) quanh một API viết theo chuẩn C (COM interface), và mọi lời gọi hàm thành viên đều được chuyển tiếp theo quy ước `__stdcall` nhận con trỏ thể hiện lớp (`this` / `pDevice`) làm **tham số đầu tiên trên stack**. Điều này có nghĩa là hàm trampoline của bạn chỉ cần lấy con trỏ `device` từ ngăn xếp, truyền nó cho hàm callback, rồi nhảy ngược trở lại đầu `EndScene()`. Hàm callback chỉ việc lưu lại con trỏ và gỡ bỏ jump hook trước khi trả về cho trampoline.

Mã hoàn chỉnh cho callback và trampoline của jump hook này trông như sau:

```cpp
LPDIRECT3DDEVICE9 discoveredDevice;
DWORD __stdcall reportInitEndScene(LPDIRECT3DDEVICE9 device)
{
    discoveredDevice = device;
    unhookWithJump(EndSceneAddress, originals);
    return EndSceneAddress;
}

__declspec(naked) void endSceneTrampoline()
{
    __asm {
        MOV EAX, DWORD PTR SS:[ESP + 0x4]
        PUSH EAX  // give the device to the callback
    (1) CALL reportInitEndScene
        JMP EAX   // jump to the start of EndScene
    }
}
```

Sử dụng `hookWithJump()`, bạn đặt một jump hook tại `EndScene()` trỏ tới hàm `endSceneTrampoline()`. Khi `device` của game gọi `EndScene()`, trampoline sẽ gọi hàm `reportInitEndScene()` `(1)`. Hàm `reportInitEndScene()` lưu con trỏ `device` vừa bắt được vào biến toàn cục `discoveredDevice`, gỡ hook bằng cách gọi `unhookWithJump()`, rồi trả địa chỉ `EndSceneAddress` về cho trampoline qua thanh ghi `EAX`. Cuối cùng, trampoline nhảy thẳng vào `EAX` — lúc này đã trỏ về phần đầu hoàn toàn nguyên vẹn của `EndScene()`.

:::note Ghi chú từ tác giả
Bạn hoàn toàn có thể dùng jump hook để bỏ qua bước VF table hook mà tôi sắp trình bày, nhưng việc dùng các jump hook "ngây thơ" (*"dumb" jump hooks*) trực tiếp lên những hàm API hay bị nhiều phần mềm khác hook sẽ cực kỳ thiếu ổn định. Để đạt kết quả ổn định lâu dài nếu chỉ dùng thuần jump hook, bạn cần tới các thư viện hooking chuyên nghiệp; còn ở đây, tôi muốn dạy bạn cách tự tay kiểm soát hoàn toàn mọi thứ từ gốc.
:::

Tới đây, công việc còn lại chỉ là hook vào VF table của `discoveredDevice` để bắt đầu hack game. Hai phần tiếp theo sẽ hướng dẫn bạn viết hook cho hai hàm `EndScene()` và `Reset()`, bộ đôi bắt buộc phải có nếu bạn muốn một hệ thống hook ổn định.

### Viết Hook cho `EndScene()` (Writing a Hook for `EndScene()`)

Hook hàm `EndScene()` đặc biệt hữu ích vì nó cho phép bạn chặn lại một khung hình vừa được dựng xong ngay trước khi nó được đưa đi hiển thị; nói cách khác, bạn có thể thực thi mã vẽ đồ họa của riêng mình ngay bên trong vòng lặp của game. Như bạn đã thấy khi tìm địa chỉ hàm ở mục **"Jump Hook hàm `EndScene()`"**, hàm này nằm ở chỉ mục `42` trong VF table. Bạn có thể hook `EndScene()` bằng VF hook như sau:

```cpp
typedef HRESULT (WINAPI* _endScene)(LPDIRECT3DDEVICE9 pDevice);
_endScene origEndScene =
    (_endScene)hookVF((DWORD)discoveredDevice, 42, (DWORD)&myEndScene);

HRESULT WINAPI myEndScene(LPDIRECT3DDEVICE9 pDevice)
{
    // draw your own stuff here
    return origEndScene(pDevice);
}
```

Đoạn mã trên dùng hàm `hookVF()` từ mục **"Sử dụng VF Table Hook"** (phần đầu Chương 8) để hook `EndScene()` tại chỉ mục `42` của `discoveredDevice`, sử dụng `myEndScene()` làm hàm callback. Tuy nhiên, một Direct3D device thỉnh thoảng sẽ tự vá lại (*repatch*) VF table của chính nó và khôi phục các địa chỉ hàm gốc. Hành động này thường diễn ra ngay bên trong hàm `EndScene()`, nghĩa là bạn cũng phải ghi đè lại VF table sau khi gọi `origEndScene()`. Ta có thể điều chỉnh lại đôi chút để xử lý triệt để vấn đề này, như trình bày trong **Listing 8-14**.

```cpp
_endScene origEndScene = NULL;

void placeHooks()
{
    auto ret = hookVF((DWORD)discoveredDevice, 42, (DWORD)&myEndScene);
    if (ret != (DWORD)&myEndScene) // don't point to your hook
        origEndScene = (_endScene)ret;
}

placeHooks();

HRESULT WINAPI myEndScene(LPDIRECT3DDEVICE9 pDevice)
{
    // draw your own stuff here
    auto ret = origEndScene(pDevice);
    placeHooks(); // update hooks
    return ret;
}
```
*Listing 8-14: Mã hoàn chỉnh để hook `EndScene()`*

Đoạn mã đặt hook đã được tách vào hàm `placeHooks()` để có thể gọi lặp lại một cách dễ dàng. Hàm callback `myEndScene()` vẫn chuyển tiếp lời gọi sang hàm gốc, nhưng luôn nhớ gọi `placeHooks()` trước khi trả về. Điều này đảm bảo hook của bạn luôn duy trì trạng thái kích hoạt, ngay cả khi bản thân hàm `EndScene()` gốc vừa xóa nó đi.

Một điểm đáng chú ý nữa là `placeHooks()` cập nhật lại giá trị `origEndScene` mỗi khi hook được đặt lại, miễn là địa chỉ do `hookVF()` trả về không trùng với địa chỉ của chính `myEndScene()`. Cách kiểm tra này mang lại hai lợi ích rõ rệt:
1. Nó cho phép các ứng dụng khác (ví dụ các trình overlay hợp lệ) cũng hook được `EndScene()` mà không giẫm chân lên nhau, vì `origEndScene` luôn được cập nhật theo con trỏ đang có trong VF table.
2. Nó đảm bảo `origEndScene` không bao giờ trỏ vào chính callback của chúng ta, ngăn ngừa nguy cơ **vòng lặp đệ quy vô tận (*infinite loop*)** gây tràn stack. Vòng lặp vô tận hoàn toàn có thể xảy ra nếu thiếu điều kiện này, bởi vì `origEndScene()` không phải lúc nào cũng reset lại VF table của device — dẫn đến tình huống `placeHooks()` được gọi khi trong VF table vẫn đang chứa sẵn địa chỉ `myEndScene()`.

### Viết Hook cho `Reset()` (Writing a Hook for `Reset()`)

Khi triển khai hook Direct3D vào thực tế, bạn sẽ thực hiện đủ mọi tác vụ như vẽ văn bản tùy chỉnh, hiển thị hình ảnh cho bot, và tương tác với các hàm dựng hình của game. Những tác vụ này đòi hỏi bạn phải tạo các đối tượng Direct3D của riêng mình gắn liền với `device` của game — và đây có thể trở thành một cái bẫy chết người. Thỉnh thoảng, trò chơi sẽ đặt lại (*reset*) hoàn toàn thiết bị đồ họa thông qua hàm `Reset()`. Khi thiết bị bị reset, bạn bắt buộc phải cập nhật lại mọi đối tượng (phổ biến nhất là font chữ và sprite) mà bạn đã tạo gắn với device đó thông qua các phương thức thành viên `OnLostDevice()` của chúng (và giải phóng/tái tạo lại nếu cần).

Vì `Reset()` cũng được gọi thông qua VF table của `device`, bạn có thể hook vào nó để nhận biết chính xác thời điểm thiết bị bị reset. `Reset()` nhận hai tham số và nằm ở **chỉ mục `16`** trong VF table. Bạn có thể bổ sung đoạn mã sau vào hàm `placeHooks()` trong **Listing 8-14** để hook `Reset()`:

```cpp
auto ret = hookVF((DWORD)discoveredDevice, 16, (DWORD)&myReset);
if (ret != (DWORD)&myReset)
    origReset = (_reset)ret;
```

Và đây là khai báo kiểu hàm dùng cho `origReset`:

```cpp
typedef HRESULT (WINAPI* _reset)(
    LPDIRECT3DDEVICE9 pDevice,
    D3DPRESENT_PARAMETERS* pPresentationParameters);
_reset origReset = NULL;
```

Khi quá trình reset thành công, hàm gốc trả về `D3D_OK`. Hàm hook của bạn sẽ kiểm tra giá trị trả về này và gọi `OnLostDevice()` tương ứng:

```cpp
HRESULT WINAPI myReset(
    LPDIRECT3DDEVICE9 pDevice,
    D3DPRESENT_PARAMETERS* pPresentationParameters)
{
    auto result = origReset(pDevice, pPresentationParameters);
    if (result == D3D_OK) {
        // call onLostDevice() for all of your objects
    }
    return result;
}
```

Sau khi điền phần mã xử lý vào bên trong khối `if()`, mọi đối tượng đồ họa của bạn sẽ sẵn sàng hoạt động trở lại bình thường sau sự cố mất thiết bị.

:::concept Giải nghĩa Kỹ thuật: Vai trò của `Reset()` khi Alt-Tab hoặc thay đổi độ phân giải & Quản lý tài nguyên `D3DPOOL_DEFAULT`
Trong Direct3D 9, mỗi khi người chơi nhấn **Alt+Tab** thoát khỏi chế độ toàn màn hình (*Fullscreen Exclusive*), khóa màn hình Windows (UAC/Win+L), hoặc **thay đổi độ phân giải / chế độ hiển thị** trong phần cài đặt game, thiết bị đồ họa rơi vào trạng thái **Lost Device** (`D3DERR_DEVICELOST`). Lúc này, toàn bộ tài nguyên cấp phát trong vùng nhớ GPU mặc định (`D3DPOOL_DEFAULT` — bao gồm `ID3DXFont`, `ID3DXSprite`, `ID3DXLine`, các render target và vertex/index buffer động) đều trở nên mất hiệu lực.

Theo quy tắc nghiêm ngặt của Direct3D 9, hàm `IDirect3DDevice9::Reset()` **sẽ thất bại hoàn toàn** nếu còn bất kỳ tài nguyên `D3DPOOL_DEFAULT` nào chưa được giải phóng trước khi reset:
* **Trước khi `origReset()` chạy:** Mọi đối tượng đồ họa do bot/overlay tạo trong `D3DPOOL_DEFAULT` phải gọi `OnLostDevice()` (hoặc `Release()`).
* **Sau khi `origReset()` trả về `D3D_OK`:** Gọi `OnResetDevice()` (hoặc khởi tạo lại tài nguyên) để phục hồi font/sprite khớp với khung hình mới.
* Nếu bỏ qua hook `Reset()`, game sẽ bị treo màn hình đen, văng lỗi `D3DERR_DEVICELOST` hoặc **crash ngay lập tức** mỗi khi người dùng Alt-Tab hoặc chỉnh độ phân giải.
:::

### Bước Tiếp theo là Gì? (What's Next?)

Giờ đây bạn đã nắm được cách chiếm quyền điều khiển Direct3D device của một trò chơi, hẳn bạn đang tự hỏi mình có thể làm gì với nó. Khác với những ví dụ trước trong sách, mã nguồn trong phần này và dự án mẫu không tương ứng từng dòng một-một (*one-to-one*), nhưng chức năng tổng thể là hoàn toàn giống nhau. Dưới đây là bản đồ đối chiếu tổng quan giữa phần lý thuyết trong chương này và mã nguồn thực tế của dự án mẫu `Chapter8_Direct3DHook`:

* Tệp `DirectXHookCallbacks.h` chứa các hàm callback cho `EndScene()` và `Reset()`, hai callback cho một số hàm phổ biến khác, cùng các hàm trampoline và reporter cho jump hook tạm thời. Tất cả các hàm này gần như giống hệt mô tả trong chương này, ngoại trừ việc chúng chuyển tiếp lời gọi vào một lớp **singleton** được định nghĩa trong `DirectXHook.h` và `DirectXHook.cpp`. Lớp singleton này chịu trách nhiệm chuyển tiếp cuộc gọi về các hàm gốc.
* Lớp `DirectXHook` cũng gánh vác toàn bộ phần xử lý nặng nhọc: nó chứa mã tạo thiết bị trinh sát (*discovery device*), đặt các hook, vẽ văn bản, xử lý reset thiết bị và hiển thị hình ảnh. Hơn nữa, nó còn cho phép mã bên ngoài đăng ký các hàm callback tùy biến cho từng hook, như bạn có thể thấy trong `main.cpp`.
* Bên trong `main.cpp`, bạn sẽ thấy hàng loạt callback khác nhau đảm nhiệm việc vẽ chữ tùy chỉnh, chèn thêm ảnh lên màn hình, và thay đổi kết cấu (*texture*) của các mô hình 3D do game dựng lên. Tôi khuyên bạn nên tự đọc qua mã nguồn để hiểu sâu hơn cách mọi thứ vận hành — nhưng đừng vội sa đà quá xa. Chúng ta sẽ mổ xẻ chi tiết đoạn mã này trong **Chương 9** để bàn về hàng loạt kỹ thuật hack cực kỳ thú vị mà nó có thể thực hiện.

:::note Các Bản vá Tùy chọn cho Độ ổn định (Optional Fixes for Stability)
Các hook `Reset()` và `EndScene()` được trình bày trong chương này hoạt động ổn thỏa trên phần lớn trò chơi dùng Direct3D 9, nhưng vẫn tiềm ẩn một chút mất ổn định ở khoảnh khắc đặt hook. Nếu trò chơi tình cờ thực thi `EndScene()` đúng vào mili-giây bạn đang ghi đè 5 byte của jump hook, game sẽ **crash** vì mã máy đang bị sửa dở dang giữa chừng. Có hai cách khắc phục triệt để vấn đề tranh chấp luồng (*race condition*) này:
1. **Đặt jump hook từ bên trong một IAT hook lên `PeekMessage()`:** Cách này hiệu quả vì thao tác ghi đè IAT hook là nguyên tử/an toàn luồng (*thread-safe*), nhưng dựa trên giả định rằng `PeekMessage()` được gọi trên **cùng một luồng (*thread*)** thực hiện việc vẽ Direct3D.
2. **Tạm dừng toàn bộ luồng (an toàn hơn nhưng phức tạp hơn):** Duyệt qua mọi luồng đang chạy trong tiến trình game (tương tự kỹ thuật *thread hijacking*) và gọi `SuspendThread()` để tạm dừng tất cả các luồng (tất nhiên trừ chính luồng đang thực hiện việc đặt hook). Trước khi đặt hook, bạn cần kiểm tra thanh ghi `EIP` của từng luồng để chắc chắn không có luồng nào đang dừng ngay tại 5 byte đầu tiên của `EndScene()`. Sau khi đặt hook xong xuôi, gọi `ResumeThread()` để khôi phục thực thi với hook đã nằm gọn ở vị trí.
:::

:::modern2026 Thực trạng 2026: Direct3D 9 (`EndScene`/`Reset`) đã nhường chỗ cho DX11/DX12, Vulkan & Giám sát Overlay của Anti-Cheat | status=obsolete
Đến năm 2026, kiến trúc đồ họa PC và hệ thống phòng thủ game đã thay đổi sâu sắc so với kỷ nguyên Direct3D 9:
* **Sự thoái trào của Direct3D 9:** Gần như toàn bộ game PC hiện đại đều chạy trên **Direct3D 11**, **Direct3D 12** hoặc **Vulkan** (64-bit). Trong các API mới này, hàm `EndScene()` và mô hình `D3DPOOL_DEFAULT` kiểu cũ không còn tồn tại:
  * Với **DX11 / DX12**, điểm hook chuẩn để vẽ overlay là **`IDXGISwapChain::Present`** (và `ResizeBuffers` thay cho `Reset`), kết hợp với **`ID3D12CommandQueue::ExecuteCommandLists`** trên DX12 để lấy đúng hàng đợi lệnh (*command queue*) trước khi dựng khung hình.
  * Với **Vulkan**, các công cụ hook nhắm vào **`vkQueuePresentKHR`** và dựng command buffer / render pass riêng.
  * Thay cho `ID3DXFont`/`ID3DXSprite` cũ kỹ của D3DX9, cộng đồng năm 2026 sử dụng gần như thống nhất thư viện **Dear ImGui** (với các backend `imgui_impl_dx11`, `imgui_impl_dx12`, `imgui_impl_vulkan`) để dựng menu, ESP và công cụ debug hiệu năng cao.
* **Kiểm soát gắt gao từ Anti-Cheat:** Các hệ thống Anti-Cheat hiện đại (Vanguard, EAC, BattlEye, Ricochet) liên tục quét kiểm tra tính toàn vẹn của **VFTable**, phát hiện **inline jump hook** trên `dxgi.dll` / `d3d11.dll` / `d3d12.dll`, và xác minh chữ ký số (*code signing*) của mọi module tham gia vẽ overlay. Ngay cả kỹ thuật **Overlay Hijacking** (lợi dụng hoặc tiêm mã vào overlay hợp pháp của Discord, Steam, NVIDIA GeForce Experience / NVIDIA App) ngày nay cũng bị các Anti-Cheat theo dõi chặt chẽ thông qua kiểm tra hash bộ nhớ, luồng không rõ nguồn gốc và bảo vệ tiến trình.
:::

## Lời kết (Closing Thoughts)

Thao túng luồng thực thi (*control flow manipulation*) là một kỹ năng cực kỳ quan trọng trong game hacking, và rất nhiều kỹ thuật hack xuyên suốt cuốn sách này đều dựa vào nó. Trong hai chương tiếp theo, bạn sẽ học cách xây dựng những bản hack phổ biến dựa trên chính nền tảng hook Direct3D vừa thiết lập, qua đó hình dung rõ ràng hơn các kịch bản ứng dụng thực tế của kỹ thuật hooking. Ngay cả khi hiện tại bạn vẫn còn cảm thấy hơi lúng túng đôi chút, hãy tự tin bước tiếp sang **Chương 9** — toàn bộ các ví dụ mã nguồn ở đó đều xoay quanh hook Direct3D và sẽ giúp bạn thành thạo các kỹ thuật hooking hơn nữa.

