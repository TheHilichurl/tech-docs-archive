# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Haskell không phải là một ngôn ngữ mệnh lệnh được khoác thêm lớp vỏ hàm (functional wrapper); nó là một ngôn ngữ thuần hàm, định kiểu tĩnh mạnh (strongly statically typed), đánh giá lười (non-strict / lazy by default) được thiết kế trực tiếp trên nền tảng phép tính lambda có kiểu (System FC trong GHC). Mọi cấu trúc cú pháp trong Haskell — từ khai báo biến, rẽ nhánh cho tới vòng lặp — đều là **biểu thức (expression)** trả về giá trị, không tồn tại câu lệnh (statement) thay đổi trạng thái tại chỗ theo nghĩa thông thường.

## 1. Biến, Bất biến Tuyệt đối & Quy tắc Bố cục (Layout Rule)

Trong Haskell, ký hiệu `=` là **định nghĩa đẳng thức toán học (equational binding)** chứ không phải phép gán phá hủy bộ nhớ. Một định danh khi đã gắn với biểu thức thì bất biến vĩnh viễn trong phạm vi từ vựng (lexical scope) của nó. Thay vì cập nhật biến lặp `i = i + 1`, mọi phép biến đổi trạng thái được diễn đạt qua đệ quy, tổ hợp hàm bậc cao hoặc luồng dữ liệu bất biến.

GHC hỗ trợ cú pháp nhạy khoảng trắng gọi là **Off-side Rule** (tự động chèn `{`, `;`, `}` vào luồng token sau các từ khóa `where`, `let`, `do`, `of`). Có hai cơ chế gắn kết cục bộ: `let ... in` (là một biểu thức hoàn chỉnh, có thể xuất hiện ở mọi nơi nhận biểu thức) và `where` (gắn liền với các nhánh định nghĩa hàm hoặc guards, phạm vi phủ toàn bộ các guard cùng vế trái). Từ phiên bản **GHC 9.10**, ngôn ngữ chuẩn mặc định mới **GHC2024** bật sẵn hàng loạt tiện ích hiện đại như `BangPatterns`, `LambdaCase`, `TupleSections`, `TypeApplications`, `ScopedTypeVariables` và `DerivingStrategies`, giúp mã nguồn sản xuất gọn và tường minh hơn hẳn chuẩn `Haskell2010` cũ.

```haskell
{-# LANGUAGE GHC2024 #-}
{-# LANGUAGE MagicHash #-}
{-# LANGUAGE UnboxedTuples #-}

module CoreSyntax where

import GHC.Exts (Int(..), Int#, (+#), (*#))
import Data.List (foldl')
import Data.Word (Word64)

-- Khai báo hàm kèm chữ ký kiểu tường minh (chuẩn production)
-- Bất biến tuyệt đối: không thể tái gán `scale` hay `offset`
affineTransform :: Double -> Double -> Double -> Double
affineTransform scale offset x = scaled + offset
  where
    scaled = scale * x

-- `let ... in` là biểu thức, có thể lồng trực tiếp vào toán hạng
clampAndNormalize :: Double -> Double -> Double -> Double
clampAndNormalize lo hi val =
  let bounded = max lo (min hi val)
      spanLen = hi - lo
  in if spanLen <= 0 then 0 else (bounded - lo) / spanLen

-- Phân biệt `type` (alias), `newtype` (zero-cost wrapper) và `data` (heap ADT)
type Meter = Double                     -- Chỉ đổi tên ở compile-time
newtype Millis = Millis { unMillis :: Word64 }
  deriving stock (Eq, Ord, Show)
  deriving newtype (Num)                -- Không tạo thêm wrapper trên Heap

-- Kiểu nguyên thủy không đóng hộp (Unboxed primitive) tránh cấp phát Heap
fastDotUnboxed :: Int# -> Int# -> Int# -> Int# -> Int#
fastDotUnboxed x1 y1 x2 y2 = (x1 *# x2) +# (y1 *# y2)

fastDot :: Int -> Int -> Int -> Int -> Int
fastDot (I# x1) (I# y1) (I# x2) (I# y2) =
  I# (fastDotUnboxed x1 y1 x2 y2)
```

Sự phân biệt giữa `type`, `newtype` và `data` có hệ quả trực tiếp xuống mã máy:
- `type` chỉ là từ đồng nghĩa ở pha kiểm tra kiểu; hai alias của `Double` có thể truyền lẫn cho nhau mà compiler không báo lỗi.
- `newtype` bắt buộc có đúng **một constructor với đúng một trường**. Ở pha Core/STG, GHC xóa sạch constructor này thông qua cơ chế `Coercion` (System FC) nên chi phí bộ nhớ và CPU là **bằng 0**, đồng thời vẫn cung cấp rào chắn kiểu tuyệt đối (type safety).
- `data` tạo ra một kiểu dữ liệu đại số thực thụ có biểu diễn đóng gói (boxed) trên Heap với info-table pointer riêng.

## 2. Hệ Kiểu Tĩnh, Unboxed Primitives & Bẫy Chuỗi `String`

Hệ kiểu của Haskell xây dựng trên thuật toán suy luận kiểu **Hindley-Milner** mở rộng (OutsideIn(X) trong GHC) cho phép suy diễn kiểu toàn cục mà không cần ghi chú rườm rà, dù trong kỹ thuật phần mềm thực chiến mọi hàm top-level luôn viết chữ ký kiểu rõ ràng để làm tài liệu sống và khoanh vùng lỗi biên dịch.

Ở tầng số học và văn bản, kỹ sư hệ thống phải nắm rõ ranh giới hiệu năng giữa các kiểu cơ bản:
1. **`Int` vs `Integer`**: `Int` là số nguyên có dấu kích thước một machine word (64-bit trên x86_64/AArch64), nhưng ở trạng thái mặc định nó vẫn là một đối tượng **boxed** (`data Int = I# Int#`) có thể chứa một thunk chưa được tính. `Integer` là số nguyên độ chính xác tùy ý (arbitrary-precision) cài đặt trên `ghc-bignum` (GMP hoặc backend thuần C/Native), tự động nâng cấp từ nhánh `IS Int#` (nhỏ) sang `IP/IN ByteArray#` (lớn).
2. **`Int#`, `Double#`, `ByteArray#` (Unlifted / Unboxed Types)**: Khi bật `MagicHash`, hậu tố `#` chỉ các kiểu nguyên thủy nằm trực tiếp trong thanh ghi CPU hoặc trên stack, **không thể mang giá trị `bottom` ($\bot$ / thunk chưa định giá)**. Nhờ loại bỏ indirection qua con trỏ heap, các vòng lặp lõi dùng `Int#` đạt tốc độ ngang C.
3. **Bẫy hiệu năng kinh điển `String = [Char]`**: Trong `Prelude`, `String` là một danh sách liên kết đơn lười của từng ký tự Unicode (`Char` 32-bit). Mỗi nút cons `(:)` trên hệ 64-bit tiêu tốn 3 word (24 byte) cộng thêm tối thiểu 2 word (16 byte) cho `Char` nếu không trỏ vào bảng ký tự tĩnh — tức là **24 đến 40 byte cho mỗi ký tự đơn lẻ**, gây vỡ CPU cache nghiêm trọng. Trong mọi hệ thống thực tế, phải dùng:
   - **`Data.Text`** (từ `text-2.0+`): mảng byte UTF-8 liền kề dựa trên unpinned `ByteArray#`, hỗ trợ stream fusion.
   - **`Data.ByteString`**: mảng byte thô nhị phân dựa trên `ForeignPtr Word8` (pinned memory, giao tiếp thẳng C/POSIX I/O không cần copy).
   - **`Data.ByteString.Short`**: mảng byte unpinned `ByteArray#`, không gây phân mảnh heap khi giữ hàng triệu chuỗi ngắn dài hạn.

## 3. Collection Thực Chiến & Chiến lược Cấu trúc Dữ liệu

Danh sách liên kết `[a]` trong Haskell không nên được nhìn như một cấu trúc lưu trữ dữ liệu (container) để truy cập ngẫu nhiên (`(!!)` tốn $O(n)$), mà là một **luồng điều khiển lười (lazy control structure)** cho phép kết hợp các bước biến đổi dữ liệu mà không cấp phát mảng trung gian thông qua kỹ thuật **Shortcut Fusion (`build/foldr`)** của GHC. Khi cần lưu trữ dữ liệu truy cập nhanh trong bộ nhớ, các thư viện chuẩn sản xuất cung cấp bộ cấu trúc chuyên biệt:

| Cấu trúc dữ liệu | Thư viện | Tổ chức bộ nhớ | Độ phức tạp chính | Ứng dụng thực chiến |
| :--- | :--- | :--- | :--- | :--- |
| `[a]` (List) | `base` | Singly-linked heap cons cells | Cons $O(1)$, Index $O(n)$ | Luồng sinh dữ liệu lười, fusion pipeline |
| `Vector a` (Boxed) | `vector` | Mảng liền kề con trỏ heap (`Array#`) | Index $O(1)$, Slice $O(1)$ | Mảng đa hình tổng quát, hỗ trợ slice không copy |
| `Unboxed.Vector a` | `vector` | Mảng giá trị phẳng (`ByteArray#`) | Index $O(1)$, không GC scan | Số học, đồ họa, ML, xử lý tín hiệu hiệu năng cao |
| `Map k v` / `IntMap v` | `containers` | Size-balanced tree / Patricia trie | Lookup/Insert $O(\log n)$ | Persistent map thuần hàm, chia sẻ cấu trúc (structural sharing) |
| `HashMap k v` | `unordered-containers` | HAMT (Hash Array Mapped Trie) | Lookup/Insert $\approx O(1)$ | Bảng băm bất biến tốc độ cao cho JSON, router, cache |
| `Seq a` | `containers` | 2-3 Finger Tree | Push/Pop 2 đầu $O(1)$, Concat $O(\log \min)$ | Hàng đợi hai đầu (deque) thuần hàm |

Lưu ý quan trọng: luôn ưu tiên các module **`.Strict`** (`Data.Map.Strict`, `Data.HashMap.Strict`) trừ khi có lý do rõ ràng để giữ thunk bên trong giá trị của map. Một `Data.Map.Lazy` tích lũy phép cộng `insertWith (+) k 1` sẽ xây dựng chuỗi thunk khổng lồ ngay tại ô giá trị, gây rò rỉ bộ nhớ (space leak).

```haskell
{-# LANGUAGE GHC2024 #-}
{-# LANGUAGE OverloadedStrings #-}

module CollectionsAndMatching where

import qualified Data.Map.Strict as Map
import qualified Data.Text as T
import qualified Data.Vector.Unboxed as VU

-- Đếm tần suất từ dùng Text (UTF-8) và Map.Strict để tránh thunk leak
wordFreq :: T.Text -> Map.Map T.Text Int
wordFreq input =
  foldl' step Map.empty (T.words (T.toLower input))
  where
    -- insertWith trên Map.Strict ép đánh giá (+) tới WHNF ngay khi chèn
    step !acc !word = Map.insertWith (+) word 1 acc

-- Unboxed Vector: lưu trữ Double phẳng liên tiếp trong ByteArray#, không có con trỏ GC
l2Norm :: VU.Vector Double -> Double
l2Norm vec = sqrt (VU.foldl' (\acc x -> acc + x * x) 0.0 vec)

-- Tuple bình thường (boxed) vs Pattern Matching giàu biểu cảm
data Packet
  = Ping !Word
  | Payload { pktSeq :: !Word, pktBytes :: !Int, pktUrgent :: !Bool }
  | Close

classifyPacket :: Packet -> T.Text
classifyPacket = \case
  Ping n | n == 0             -> "heartbeat-init"
         | otherwise          -> "heartbeat"
  Payload{pktUrgent = True}   -> "priority-data"
  Payload{pktBytes = b}
    | b > 65535               -> "jumbo-frame"
    | b > 0                   -> "normal-frame"
    | otherwise               -> "empty-frame"
  Close                       -> "teardown"
```

## 4. Pattern Matching, Đánh giá Lười vs Chặt & Kiểm tra Bao phủ

Khác với `switch` trong C/Java, pattern matching trong Haskell là phép **giải cấu trúc (destructuring) đồng thời ép đánh giá (forcing)** biểu thức mục tiêu tới dạng **Weak Head Normal Form (WHNF)** — tức là tính vừa đủ để biết constructor ngoài cùng là gì. Tuy nhiên, ngôn ngữ cho phép tinh chỉnh chính xác ngữ nghĩa đánh giá ngay tại mẫu:

- **Strict Pattern (`!p` với `BangPatterns`)**: Ép đối số về WHNF trước khi đi vào thân hàm ngay cả khi biến đó không bị match constructor. Đây là vũ khí chính để chặn rò rỉ thunk trong biến tích lũy (accumulator).
- **Irrefutable / Lazy Pattern (`~p`)**: Trì hoãn việc match cho tới khi một thành phần bên trong thực sự bị đọc. Nếu khớp `~(a, b) = expr`, hàm không ép `expr` ngay lúc gọi; nó tạo ra các selector thunk `fst expr` và `snd expr`. Điều này cực kỳ hữu ích khi viết hàm đệ quy lõi vòng (knot-tying) nhưng có thể gây lỗi runtime muộn nếu pattern không khớp với sum type.
- **View Patterns & Pattern Synonyms**: Cho phép chạy một hàm biến đổi ngay trong vế trái pattern hoặc định nghĩa mẫu trừu tượng che giấu biểu diễn nội bộ của ADT mà vẫn giữ được tính năng kiểm tra vét cạn (exhaustiveness check) qua pragma `{-# COMPLETE ... #-}`.

Trình kiểm tra mẫu của GHC (cài đặt thuật toán Lower Your Guards) phân tích đồng thời constructor, guard và ràng buộc kiểu (GADT) để cảnh báo nhánh thiếu (`-Wincomplete-patterns`) hoặc nhánh chết (`-Woverlapping-patterns`) ngay lúc biên dịch.

## 5. Hàm, Currying, Closures (PAP) & Đa hình Nâng cao

Trong Haskell, **mọi hàm đều nhận đúng một đối số**. Chữ ký `f :: A -> B -> C` thực chất được nhóm phải thành `A -> (B -> C)`: hàm nhận `A` và trả về một hàm mới nhận `B` để sinh `C`. Nhờ cơ chế **Currying** tự nhiên này, việc áp dụng từng phần (partial application) không cần cú pháp bổ sung nào: `map (+ 10)` hay `filter (> 0)` tạo ra ngay một **PAP (Partial Application)** closure trên heap nếu chưa đủ số đối số (arity) mà hàm yêu cầu.

Các toán tử kết hợp cốt lõi giúp viết mã theo phong cách hướng đường ống (point-free / compositional) mà không lồng ngoặc:
- **Hợp hàm `(.) :: (b -> c) -> (a -> b) -> a -> c`**: `(f . g) x = f (g x)`.
- **Áp dụng hàm quyền ưu tiên thấp `($) :: (a -> b) -> a -> b`**: cho phép bỏ ngoặc phải, ví dụ `sum $ filter even $ take 100 [1..]`.
- **Áp dụng chặt `($!) :: (a -> b) -> a -> b`**: ép đối số về WHNF trước khi truyền vào hàm, tránh đẩy thunk chưa tính xuống hàm đích.

```haskell
{-# LANGUAGE GHC2024 #-}
{-# LANGUAGE RankNTypes #-}

module FunctionsAndPolymorphism where

import Data.List (foldl')

-- Currying & Partial Application tạo closure PAP khi thiếu đối số
scaleAll :: Num a => a -> [a] -> [a]
scaleAll factor = map (* factor)

-- Đa hình tham số bậc cao (Rank-2 Polymorphism):
-- Tham số `f` bắt buộc phải đa hình cho MỌI kiểu `a`, không cố định bởi người gọi
applyToPair :: (forall a. [a] -> Int) -> ([Int], [Char]) -> (Int, Int)
applyToPair measure (xs, cs) = (measure xs, measure cs)

-- Explicit Type Applications (@Type) chọn trực tiếp tham số kiểu cho hàm đa hình
parsedValue :: Either String Int
parsedValue = case reads @Int "4096" of
  [(n, "")] -> Right n
  _         -> Left "parse-error"

-- So sánh foldl' (strict accumulator) kết hợp toán tử chặt ($!)
strictSum :: [Int] -> Int
strictSum = go 0
  where
    go !acc []     = acc
    go !acc (x:xs) = go (acc + x) xs
```

:::concept Referential Transparency, Purity và System FC
Một ngôn ngữ được gọi là **thuần hàm (purely functional)** không phải vì nó "không làm được I/O", mà vì nó bảo toàn **Tính trong suốt tham chiếu (Referential Transparency)**: mọi biểu thức `e` luôn có thể được thay thế bằng giá trị của nó (và ngược lại) mà không làm thay đổi ngữ nghĩa quan sát được của chương trình.

Trong trình biên dịch GHC, toàn bộ cú pháp Haskell giàu tiện ích (pattern matching, typeclasses, GADTs, type families, `do`-notation) được biên dịch xuống một ngôn ngữ trung gian cực nhỏ có định kiểu tường minh tên là **Core** — một biến thể của **System FC** (System F mở rộng với các chứng minh đẳng thức kiểu `Coercion`). Chính nhờ tính thuần khiết, GHC có thể tự do thực hiện các phép tối ưu hóa mạnh mẽ mà trình biên dịch C/C++ hay Java không dám làm đại trà:
- **Inlining & Beta-reduction không cần phân tích hiệu ứng phụ (side-effect analysis)** vì thứ tự đánh giá không làm thay đổi kết quả toán học.
- **Common Subexpression Elimination (CSE)** và **Float-out / Let-floating** (đẩy các biểu thức bất biến ra khỏi vòng lặp).
- **Rewrite Rules (`{-# RULES ... #-}`)**: cho phép tác giả thư viện viết các quy tắc đại số như `map f (map g xs) = map (f . g) xs`, loại bỏ hoàn toàn các cấu trúc trung gian (deforestation / stream fusion) trước khi sinh mã STG.
:::

Bằng việc thu gọn toàn bộ ngôn ngữ về biểu thức thuần hàm và hệ kiểu System FC chặt chẽ, cú pháp cốt lõi của Haskell vừa đạt độ cô đọng cao cho kỹ sư, vừa trao cho trình biên dịch đủ bằng chứng toán học để biến đổi sâu cấu trúc chương trình trước khi chạm xuống phần cứng.
