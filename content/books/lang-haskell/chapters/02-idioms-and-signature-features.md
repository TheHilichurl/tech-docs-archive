# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Nếu Chương 1 đặt nền móng về biểu thức thuần hàm và hệ kiểu tĩnh, thì bản sắc thực sự làm nên sức mạnh — và cả độ dốc học tập — của Haskell nằm ở bốn trụ cột thiết kế: **Kiểu dữ liệu Đại số & GADT**, **Typeclasses & Type Families**, **Hệ phân cấp Functor/Applicative/Monad (đặc biệt là `IO`)**, và **Nghệ thuật điều khiển Laziness**. Đây không phải các mẫu thiết kế (design patterns) rời rạc, mà là các cấu trúc ngôn ngữ liên kết chặt chẽ với nhau xuống tận ngôn ngữ trung gian Core của GHC.

## 1. Algebraic Data Types (ADTs), Record Hiện đại & GADTs

Trong các ngôn ngữ OOP truyền thống, lập trình viên thường mô hình hóa trạng thái bằng kế thừa lớp hoặc hàng loạt trường `nullable`, dẫn đến vô số trạng thái phi logic vẫn hợp lệ lúc biên dịch. Haskell giải quyết triệt để vấn đề này bằng **Algebraic Data Types (ADTs)** — sự kết hợp trực tiếp giữa **Product Types** (bộ trường đồng thời, tương ứng phép nhân tập hợp) và **Sum Types** (các nhánh loại trừ lẫn nhau, tương ứng phép cộng tập hợp). Nguyên lý tối thượng là *"Make illegal states unrepresentable"*.

Ở thực tế sản xuất, record truyền thống của Haskell từng nổi tiếng vướng mắc vì các accessor hàm tạo ra đụng độ tên toàn cục. Từ GHC 9.2 đến **GHC 9.10/9.12**, bộ ba extension `DuplicateRecordFields`, `OverloadedRecordDot` (cú pháp `user.address.city`) và `NoFieldSelectors` (không tự động phát sinh hàm top-level trùng tên) đã hiện đại hóa hoàn toàn thao tác record. Đồng thời, pragma `StrictData` thường được bật mặc định ở cấp package để mọi trường trong `data` tự động chặt (`!`), loại bỏ nguồn rò rỉ thunk âm thầm bên trong các struct dữ liệu.

Nâng cấp từ ADT thông thường lên một bậc là **GADTs (Generalized Algebraic Data Types)**. Trong ADT thường, mọi constructor phải trả về đúng kiểu tổng quát `Expr a`. Với GADT, từng constructor có thể **thu hẹp (refine) tham số kiểu trả về** thành một kiểu cụ thể như `Expr Int` hay `Expr Bool`. Khi pattern match trên một GADT, GHC tự động đưa bằng chứng đẳng thức kiểu (`a ~ Int`) vào ngữ cảnh cục bộ, cho phép viết trình thông dịch hoặc máy trạng thái được kiểm chứng kiểu tĩnh (type-safe interpreter) mà không cần kiểm tra tag lúc chạy hay bọc kết quả trong `Either`.

```haskell
{-# LANGUAGE GHC2024 #-}
{-# LANGUAGE GADTs #-}
{-# LANGUAGE StrictData #-}
{-# LANGUAGE OverloadedRecordDot #-}
{-# LANGUAGE NoFieldSelectors #-}
{-# LANGUAGE DuplicateRecordFields #-}

module AdtsAndGadts where

import Data.Text (Text)

-- Record hiện đại với GHC2024 + OverloadedRecordDot + StrictData
data Endpoint = Endpoint
  { host :: Text
  , port :: Int
  } deriving stock (Eq, Show)

data ServiceConfig = ServiceConfig
  { name     :: Text
  , endpoint :: Endpoint
  } deriving stock (Eq, Show)

formatTarget :: ServiceConfig -> Text
formatTarget cfg = cfg.name <> " -> " <> cfg.endpoint.host

-- GADT: AST có kiểm chứng kiểu tĩnh ngay trong pha type-checking
data Expr a where
  LitInt  :: Int -> Expr Int
  LitBool :: Bool -> Expr Bool
  Add     :: Expr Int -> Expr Int -> Expr Int
  EqInt   :: Expr Int -> Expr Int -> Expr Bool
  IfThen  :: Expr Bool -> Expr a -> Expr a -> Expr a

-- Trình đánh giá toàn phần (total evaluator): không thể xảy ra lỗi sai kiểu runtime!
eval :: Expr a -> a
eval = \case
  LitInt n       -> n
  LitBool b      -> b
  Add x y        -> eval x + eval y
  EqInt x y      -> eval x == eval y
  IfThen c t f   -> if eval c then eval t else eval f
```

## 2. Typeclasses, Coherence & Type Families

Typeclass trong Haskell thường bị nhầm với `interface` của Java hoặc Go, nhưng cơ chế hoạt động và ràng buộc thiết kế hoàn toàn khác biệt:
1. **Tách rời dữ liệu và hành vi (Open-world Ad-hoc Polymorphism)**: Ta có thể định nghĩa một `instance` của typeclass `ToJSON` cho một kiểu dữ liệu thuộc thư viện bên thứ ba mà không cần sửa mã nguồn thư viện đó.
2. **Dictionary Passing (Truyền từ điển ở Core)**: Một hàm đa hình ràng buộc `sort :: Ord a => [a] -> [a]` không dùng vtable gắn cố định trong header của mỗi phần tử. Thay vào đó, GHC biên dịch nó thành hàm nhận thêm một tham số ẩn `$dOrd :: OrdDict a` (chứa con trỏ tới các phương thức `compare`, `<=`, v.v.). Khi kiểu `a` được biết cụ thể tại điểm gọi (hoặc qua pragma `{-# SPECIALIZE #-}` / `{-# INLINABLE #-}`), GHC nội tuyến toàn bộ dictionary, triệt tiêu hoàn toàn chi phí gián tiếp (zero-cost abstraction giống monomorphization của Rust/C++).
3. **Coherence (Tính nhất quán toàn cục)**: Với bất kỳ cặp `(Typeclass, Type)` nào, toàn chương trình chỉ được phép tồn tại **duy nhất một instance**. Nhờ vậy, hợp nhất hai `Map k v` từ hai module khác nhau luôn đảm bảo dùng chung đúng một phép so sánh `Ord k`, tránh hỏng cấu trúc cây nhị phân — điều mà Scala implicits hay OOP comparator truyền tay rất dễ gặp phải. Quy tắc này cũng sinh ra cảnh báo chống **Orphan Instances** (khai báo instance ngoài module định nghĩa typeclass lẫn module định nghĩa kiểu dữ liệu).

Khi cần tính toán ở tầng kiểu (type-level programming), Haskell cung cấp **Type Families** (hàm trên kiểu) và **Associated Data Families**. Chúng cho phép ánh xạ một kiểu đầu vào sang một kiểu đầu ra hoặc biểu diễn lưu trữ tối ưu riêng biệt — ví dụ kiểu mảng liên hợp `ElementOf ByteString = Word8` hay tối ưu biểu diễn bộ nhớ của `Data.Vector.Unboxed`.

```haskell
{-# LANGUAGE GHC2024 #-}
{-# LANGUAGE TypeFamilies #-}

module TypeclassesAndFamilies where

import Data.Kind (Type)
import Data.Word (Word8)
import qualified Data.ByteString as BS
import qualified Data.Text as T

-- Typeclass kết hợp Associated Type Family
class Chunked c where
  type Elem c :: Type
  chunkLen  :: c -> Int
  chunkHead :: c -> Maybe (Elem c)

instance Chunked BS.ByteString where
  type Elem BS.ByteString = Word8
  chunkLen = BS.length
  chunkHead bs = if BS.null bs then Nothing else Just (BS.head bs)

instance Chunked T.Text where
  type Elem T.Text = Char
  chunkLen = T.length
  chunkHead txt = if T.null txt then Nothing else Just (T.head txt)

-- Associated Data Family: chọn cấu trúc lưu trữ chuyên biệt theo kiểu khóa
class KeyedMap k where
  data KMap k :: Type -> Type
  kEmpty  :: KMap k v
  kLookup :: k -> KMap k v -> Maybe v

instance KeyedMap Bool where
  -- Với khóa Bool, không cần cây hay bảng băm: chỉ cần 2 ô bộ nhớ cố định!
  data KMap Bool v = BoolMap !(Maybe v) !(Maybe v)
  kEmpty = BoolMap Nothing Nothing
  kLookup False (BoolMap f _) = f
  kLookup True  (BoolMap _ t) = t
```

## 3. Functor, Applicative, Monad & Bản chất của `IO`

Hệ phân cấp `Functor => Applicative => Monad` không phải toán học hàn lâm xa rời thực tế, mà là ba mức độ kiểm soát luồng dữ liệu trong ngữ cảnh hiệu ứng (computational context):
- **`Functor` (`fmap` / `<$>`)**: Biến đổi giá trị bên trong ngữ cảnh mà giữ nguyên cấu trúc ngữ cảnh.
- **`Applicative` (`pure`, `<*>`)**: Kết hợp nhiều tính toán **độc lập nhau** về mặt cấu trúc. Vì nhánh sau không phụ thuộc kết quả nhánh trước, trình biên dịch hoặc thư viện có thể phân tích tĩnh, tích lũy toàn bộ lỗi validation cùng lúc, hoặc tự động chạy song song (ví dụ thư viện **Haxl** của Meta dùng `ApplicativeDo` để gộp hàng chục truy vấn mạng thành một batch duy nhất).
- **`Monad` (`>>=` bind)**: Cho phép tính toán kế tiếp **phụ thuộc động vào kết quả giá trị** của bước trước đó. Cú pháp `do`-notation đơn thuần là syntactic sugar được GHC desugar trực tiếp thành chuỗi lệnh `(>>=)` và `(>>)` (hoặc `<*>` khi bật `ApplicativeDo`).

Trong hệ phân cấp này, **`IO a`** là kiểu mô tả một **chương trình tương tác thế giới thực chưa chạy** sẽ trả về giá trị kiểu `a`. Việc định nghĩa `action = putStrLn "hi"` hoàn toàn thuần khiết: bạn có thể đặt `action` vào danh sách `[action, action]` mà không có byte nào được ghi ra stdout. Chỉ khi `main :: IO ()` được RTS (Runtime System) thực thi, chuỗi hành động mới diễn ra theo đúng thứ tự phụ thuộc dữ liệu.

## 4. Kiến trúc Hiệu ứng (Transformers vs Algebraic Effects) & Kiểm soát Laziness

Để kết hợp nhiều ngữ cảnh (đọc cấu hình `Reader`, ghi log, quản lý lỗi, thực thi `IO`), hệ sinh thái Haskell truyền thống dùng **Monad Transformers** (`ReaderT`, `ExceptT`, `StateT` trong `transformers` và bộ typeclass `mtl`). Tuy nhiên, chồng nhiều tầng transformer (`StateT s (ExceptT e (ReaderT r IO))`) làm tăng chi phí cấp phát closure mỗi lần `bind` và gây bùng nổ boilerplate $O(n^2)$ instance.

Vì vậy, mẫu hình **ReaderT Design Pattern** (chỉ giữ một lớp `ReaderT Env IO` duy nhất chứa các tham chiếu `IORef`/`TVar` và handle bất biến) đã thống trị các hệ thống backend hiệu năng cao suốt thập kỷ qua. Đến giai đoạn 2024–2026, các thư viện **Effect System tốc độ cao chạy trực tiếp trên nền `IO`** như **`effectful`** và **`bluefin`** (tận dụng cơ chế `ReaderT` động + mảng hiệu ứng nội bộ) đã kết hợp được tốc độ sát `IO` trần với khả năng mock/cách ly hiệu ứng cực kỳ sạch sẽ trong kiểm thử.

```haskell
{-# LANGUAGE GHC2024 #-}
{-# LANGUAGE ApplicativeDo #-}

module MonadsAndLaziness where

import Control.Monad.IO.Class (MonadIO, liftIO)
import Data.List (foldl')

-- 1. Applicative validation: gom kết quả mà không phụ thuộc tuyến tính
data UserInput = UserInput !String !Int deriving stock (Show)

parseAge :: String -> Either String Int
parseAge s = case reads s of
  [(n, "")] | n >= 0 && n <= 150 -> Right n
  _                              -> Left ("Tuổi không hợp lệ: " <> s)

parseUser :: String -> String -> Either String UserInput
parseUser rawName rawAge = do
  -- Với ApplicativeDo, GHC tự desugar khối này dùng (<$>) và (<*>) thay vì (>>=)
  name <- if null rawName then Left "Tên rỗng" else Right rawName
  age  <- parseAge rawAge
  pure (UserInput name age)

-- 2. Sức mạnh Laziness: Dòng vô hạn & Knot-tying (tự tham chiếu chia sẻ)
fibs :: [Integer]
fibs = 0 : 1 : zipWith (+) fibs (tail fibs)

-- 3. Kiểm soát độ chặt: `foldl'` ép accumulator về WHNF bằng `seq` ở mỗi bước
-- Nếu thay bằng `foldl`, danh sách 10 triệu phần tử sẽ xây cây thunk gây tràn stack/heap
meanStrict :: [Double] -> Double
meanStrict xs =
  let Pair total count = foldl' step (Pair 0.0 0) xs
  in if count == 0 then 0.0 else total / fromIntegral count
  where
    step (Pair !s !c) !x = Pair (s + x) (c + 1)

-- Product type chặt để GHC mở hộp (UNPACK) cả hai trường vào thanh ghi
data Pair = Pair {-# UNPACK #-} !Double {-# UNPACK #-} !Int
```

Chú ý chi tiết tinh vi ở ví dụ `meanStrict`: nếu dùng tuple chuẩn `(Double, Int)` thay vì `data Pair = Pair !Double !Int`, ngay cả khi dùng `foldl'`, `seq` chỉ ép tới lớp vỏ ngoài cùng `(,)`, để mặc hai thành phần bên trong tích lũy hai dây thunk khổng lồ `(((0 + x1) + x2) ...)` và `(((0 + 1) + 1) ...)`. Khai báo ADT có bang `!` cùng `{-# UNPACK #-}` (hoặc `-funbox-strict-fields`) ép GHC giải nén cả hai trường thẳng vào cấu trúc phẳng, loại bỏ hoàn toàn cấp phát heap trung gian trong vòng lặp.

:::concept Dictionary Passing, Existential Packaging và IO RealWorld Token
Ở tầng mã trung gian **Core**, ba cơ chế "kỳ diệu" nhất của Haskell đều quy về những biến đổi cơ học hoàn toàn trong suốt:
1. **Dictionary Passing**: Mọi ràng buộc `C a => ...` được biến thành một đối số giá trị bình thường mang một record chứa các hàm thành viên. Khi cần đóng gói đa hình dị loại (heterogeneous list kiểu `[SomeShow]`), ta dùng **Existential Quantification** (`data SomeShow = forall a. Show a => SomeShow a`): lúc này constructor `SomeShow` mới thực sự lưu con trỏ tới `ShowDict` kèm giá trị `a` trên heap — cấu trúc tương đương một fat pointer/trait object của Rust.
2. **Bản chất của `IO a`**: Trong `GHC.Types`, kiểu `IO` được định nghĩa hoàn toàn bằng cú pháp Haskell chuẩn:
   `newtype IO a = IO (State# RealWorld -> (# State# RealWorld, a #))`
   Mỗi hàm `IO` thực chất là một hàm thuần nhận một token giả định đại diện cho toàn bộ trạng thái vũ trụ (`State# RealWorld`) và trả về một **Unboxed Tuple** gồm token thế giới mới cùng kết quả `a`. Toán tử bind `(>>=)` truyền token đầu ra của bước 1 làm đầu vào của bước 2, tạo ra ràng buộc phụ thuộc dữ liệu buộc trình tối ưu hóa GHC không thể đảo thứ tự hay loại bỏ lời gọi I/O.
3. **Zero-Width Token**: Kiểu `State# RealWorld` có kích thước **0 byte** trong backend STG/Cmm. Sau khi pha tối ưu hóa Core hoàn tất, toàn bộ tham số và giá trị trả về `State# RealWorld` bị xóa sạch khỏi thanh ghi và stack, chỉ còn lại chuỗi lệnh máy thực thi tuần tự không tốn một chu kỳ CPU thừa nào.
:::

Nhờ hợp nhất ADT/GADT, dictionary passing, token trạng thái 0-byte và đánh giá lười có kiểm soát vào chung một nhân Core tối giản, Haskell đạt được mức độ trừu tượng hóa gần với toán học mà vẫn mở ra con đường tối ưu hóa sát mã máy khi lập trình viên nắm vững biên giới giữa lazy và strict.
