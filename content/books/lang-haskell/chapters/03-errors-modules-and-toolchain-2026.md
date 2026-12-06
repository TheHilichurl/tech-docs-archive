# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Trong hệ thống thực tế, độ tin cậy của mã nguồn không chỉ đến từ thuật toán đúng mà còn từ cách xử lý lỗi ở biên giới I/O, cách đóng gói biên giới module và tính lặp lại (reproducibility) của chuỗi công cụ biên dịch. Haskell có một mô hình xử lý lỗi hai tầng rất đặc thù — đặc biệt là khái niệm **Asynchronous Exceptions** — đòi hỏi kỷ luật kỹ thuật cao, đi cùng một hệ sinh thái build đã trưởng thành vượt bậc vào giai đoạn 2025–2026.

## 1. Xử lý Lỗi Hai Tầng: Pure Typed Errors vs Runtime Exceptions

Haskell tách bạch rõ ràng giữa **lỗi nghiệp vụ có thể dự liệu (expected domain errors)** và **ngoại lệ bất thường ở tầng hệ thống/tài nguyên (exceptional runtime failures)**:

1. **Tầng Thuần hàm (`Maybe`, `Either e a`, `ExceptT`)**: Lỗi được biểu diễn trực tiếp như một giá trị trả về trong chữ ký kiểu. Trình biên dịch ép buộc mọi người gọi phải xử lý nhánh `Nothing` hoặc `Left e` thông qua pattern matching hoặc tổ hợp `Monad`/`Applicative`. Đây là chuẩn bắt buộc cho parser, validation, giao thức mạng và luật nghiệp vụ.
2. **Tầng `IO` (`Control.Exception`)**: Các lỗi I/O (mất kết nối socket, hết đĩa, file không tồn tại) và lỗi phần cứng/runtime (chia cho 0, cạn bộ nhớ) được ném dưới dạng exception mở rộng theo kiểu động qua typeclass `Exception` (dựa trên `Typeable` + existential wrapper `SomeException`). Kể từ **GHC 9.10**, mọi exception có thể gắn kèm **`ExceptionContext`** (chứa backtrace từ `HasCallStack`, IPE hoặc cost-centre stack) một cách tự động, khắc phục nỗi đau kéo dài hàng thập kỷ về việc ngoại lệ trong Haskell không rõ dòng mã phát sinh.

Điểm khác biệt quan trọng nhất — và cũng nguy hiểm nhất — của GHC RTS so với JVM hay Rust là **Asynchronous Exceptions**. Một luồng bất kỳ có thể gọi `throwTo targetThreadId MyCancelException` để tiêm ngoại lệ trực tiếp vào giữa luồng đích (ví dụ khi áp dụng `timeout`, hủy yêu cầu HTTP, hay nhận `SIGINT`). Nếu luồng đích đang giữ lock hoặc vừa mở file descriptor mà chưa kịp đăng ký handler dọn dẹp, ngoại lệ bất đồng bộ có thể chen vào đúng khe hở giữa hai lệnh, gây rò rỉ tài nguyên (resource leak).

Để bảo vệ mã nguồn an toàn trước ngoại lệ bất đồng bộ, Haskell cung cấp cơ chế **`mask`** (tạm hoãn việc giao nhận async exception tại các vùng nhạy cảm) và tổ hợp chuẩn **`bracket`**:

```haskell
{-# LANGUAGE GHC2024 #-}

module ErrorHandling2026 where

import Control.Exception
  ( Exception(..), SomeException, bracket, mask, try, throwIO, catch )
import Data.Text (Text)
import GHC.Stack (HasCallStack, callStack, prettyCallStack)
import System.IO (Handle, IOMode(..), openFile, hClose, hGetLine)

-- 1. Lỗi nghiệp vụ thuần: ép người gọi xử lý qua kiểu tĩnh
data ConfigError
  = MissingKey !Text
  | InvalidPort !Text !String
  deriving stock (Eq, Show)

-- 2. Ngoại lệ IO tùy chỉnh có đính kèm ngữ cảnh
data StorageException = DiskQuotaExceeded !FilePath !Int
  deriving stock (Show)

instance Exception StorageException

-- 3. `bracket` bảo đảm tài nguyên luôn được đóng kể cả khi dính Async Exception
-- Giai đoạn acquire và release chạy trong vùng `mask`, còn thân `use` được `restore`
readFirstLineSafe :: HasCallStack => FilePath -> IO (Either String String)
readFirstLineSafe path =
  try @IOError (bracket (openFile path ReadMode) hClose hGetLine) >>= \case
    Right line -> pure (Right line)
    Left err   -> pure (Left $ show err <> "\n" <> prettyCallStack callStack)

-- 4. Quy tắc vàng khi bắt SomeException: KHÔNG nuốt AsyncException!
-- (Trong thực chiến nên dùng gói `safe-exceptions` hoặc `unliftio`)
withSafeCleanup :: IO a -> (a -> IO ()) -> (a -> IO b) -> IO b
withSafeCleanup acquire release action =
  mask $ \restore -> do
    res <- acquire
    r <- restore (action res) `catch` \(_ :: SomeException) -> do
      release res
      throwIO (DiskQuotaExceeded "cleanup-rethrow" 0)
    release res
    pure r
```

Trong dự án thực tế năm 2026, cộng đồng thống nhất dùng gói **`safe-exceptions`** hoặc **`unliftio`** thay cho `Control.Exception.catch` thô mỗi khi muốn bắt `SomeException`, vì chúng phân tách rõ *synchronous* và *asynchronous* exception (`SomeAsyncException`), đảm bảo `catchAny` không bao giờ vô tình nuốt tín hiệu `ThreadKilled` hay `UserInterrupt`. Ngoài ra, ràng buộc **`HasCallStack`** (cài đặt bằng Implicit Parameter `?callStack :: CallStack`) giúp ghi lại chính xác chuỗi lời gọi có đánh dấu tệp và số dòng mà không cần bật cờ profiling nặng nề.

## 2. Hệ thống Module, Encapsulation & Quản lý Phiên bản (PVP)

Module là đơn vị biên dịch độc lập và cũng là biên giới đóng gói (encapsulation) duy nhất trong Haskell. Không giống các ngôn ngữ OOP đặt từ khóa `private`/`public` trên từng hàm, Haskell kiểm soát tầm nhìn hoàn toàn thông qua **danh sách export** ở đầu tệp:
- **Smart Constructor Pattern**: Nếu một module export `UserId` thay vì `UserId(..)` (dấu `..` nghĩa là xuất mọi data constructor), mã bên ngoài chỉ có thể cầm giá trị kiểu `UserId` nhưng không thể tự khởi tạo hay pattern match phá vỡ bất biến; nó bắt buộc phải đi qua hàm kiểm tra `mkUserId :: Text -> Either ValidationError UserId`.
- **Import kỷ luật**: Trong mã nguồn quy mô lớn, ngoại trừ `Prelude` (hoặc một custom prelude như `Relude` / `RIO`), chuẩn mực là sử dụng `import qualified Data.Text as T` (hoặc cú pháp hiện đại `ImportQualifiedPost`: `import Data.Text qualified as T` đã chuẩn hóa trong GHC2024) kết hợp import tường minh các định danh cần thiết để tránh xung đột tên khi nâng cấp thư viện.
- **Internal Modules & PVP**: Các thư viện chuẩn mực theo **Package Versioning Policy (PVP)** đánh số phiên bản 4 phần `A.B.C.D` (trong đó `A.B` thay đổi cho breaking API change, `C` cho bổ sung tương thích ngược, `D` cho vá lỗi thuần túy). Những chi tiết cài đặt nhạy cảm nhưng đôi khi người dùng nâng cao cần chạm tới được đặt trong các module `*.Internal` (kèm khuyến cáo không bảo đảm ổn định giữa các bản `C`), hoặc ẩn hoàn toàn trong mục `other-modules` của tệp `.cabal`.
- **Backpack (Mixin Package System)**: Tính năng ít được biết tới nhưng rất mạnh của GHC/Cabal cho phép định nghĩa các **module signature (`.hsig`)** giống ML functors. Một thư viện có thể lập trình chống lại một chữ ký chuỗi trừu tượng (`Str`), rồi ở pha biên dịch được hiện thực hóa (instantiate) thành `Text` hoặc `ByteString` với độ tối ưu hóa **inline xuyên module 100%**, không tốn chi phí typeclass dictionary lúc chạy.

## 3. Build Toolchain, Linting & Testing Chuẩn 2026

Hệ sinh thái công cụ Haskell từng mang tiếng phân mảnh giữa Cabal cũ (gây "Cabal hell") và Stack. Bước sang năm 2026, bối cảnh đã hội tụ rất rõ ràng và ổn định quanh bộ công cụ hợp nhất:

```cabal
cabal-version: 3.12
name:          order-engine
version:       0.4.2.0
build-type:    Simple

common warnings
  default-language: GHC2024
  ghc-options:
    -Wall
    -Wcompat
    -Widentities
    -Wincomplete-record-updates
    -Wincomplete-uni-patterns
    -Wredundant-constraints
    -Wpartial-fields
    -Wunused-packages
    -O2
    -threaded
    -rtsopts
    "-with-rtsopts=-N -T"

library
  import:          warnings
  hs-source-dirs:  src
  exposed-modules:
    Engine.OrderBook
    Engine.Risk
  other-modules:
    Engine.Internal.Matching
  build-depends:
    , base       >= 4.19 && < 4.22
    , containers >= 0.7  && < 0.8
    , text       >= 2.1  && < 2.2
    , vector     >= 0.13 && < 0.14

test-suite order-engine-test
  import:          warnings
  type:            exitcode-stdio-1.0
  hs-source-dirs:  test
  main-is:         Spec.hs
  build-depends:
    , base
    , hedgehog   >= 1.4
    , order-engine
    , tasty      >= 1.5
    , tasty-hedgehog >= 1.4
```

Các thành phần chuẩn mực của một quy trình kỹ thuật Haskell năm 2026 gồm:
1. **`ghcup`**: Trình quản lý phiên bản thống nhất cho GHC (nhánh ổn định 9.10 / 9.12), `cabal-install` (3.12+), `stack`, và `HLS` (Haskell Language Server). Môi trường CI/CD thường kết hợp `ghcup` hoặc **Nix flakes** (`haskell.nix` / `nixpkgs`) để đạt build hoàn toàn xác định kèm binary cache.
2. **`cabal-install` (Nix-style Local Builds `v2-*`)**: Đã chấm dứt hoàn toàn "Cabal hell" từ nhiều năm trước bằng cách lưu gói biên dịch trong store đánh hash theo đồ thị phụ thuộc (`~/.cabal/store`). Lệnh `cabal freeze` sinh tệp `cabal.project.freeze` khóa chặt toàn bộ cây phiên bản cho môi trường production. `Stack` vẫn được duy trì nhờ các bộ snapshot tuyển chọn (**Stackage LTS**), và ngày nay nhiều dự án dùng trực tiếp danh sách ràng buộc của Stackage bên trong `cabal.project` (qua `import: https://www.stackage.org/lts-.../cabal.config`).
3. **IDE & Phân tích tĩnh**: **Haskell Language Server (HLS)** tích hợp sâu với GHC để cung cấp type-on-hover, auto-import, đánh giá code inline (Eval plugin), và nhúng trực tiếp **HLint** (gợi ý refactor thành ngữ) cùng bộ định dạng mã không cần tranh cãi **Ormolu** / **Fourmolu**. Công cụ **`weeder`** phân tích tệp `.hie` do GHC sinh ra (`-fwrite-ide-info`) để phát hiện chính xác mã chết (dead code) trên toàn bộ dự án.
4. **Kiểm thử Dựa trên Thuộc tính (Property-Based Testing)**: Điểm sáng bậc nhất của hệ sinh thái Haskell là **`QuickCheck`** và **`Hedgehog`** (chạy dưới harness **`Tasty`** hoặc **`Hspec`**). Thay vì chỉ viết vài unit test thủ công, kỹ sư định nghĩa các bất biến toán học (ví dụ `decode (encode x) == Right x`, hoặc kiểm tra tính bảo toàn tổng số dư trong sổ lệnh). Khi phát hiện đầu vào gây lỗi, `Hedgehog` tự động thu nhỏ (integrated shrinking) mẫu thử xuống trường hợp tối giản nhất giúp tái hiện bug trong vài giây.

:::modern2026 GHC 9.10/9.12, GHC2024 Edition và Hệ sinh thái Build/Effect 2026 | status=evolved
So với giai đoạn Haskell 2010–2018, bộ công cụ và chuẩn ngôn ngữ năm 2026 đã giải quyết được phần lớn rào cản gia nhập trong môi trường sản xuất:
- **Chuẩn `GHC2024`**: Chính thức gom các thực hành tốt nhất suốt một thập kỷ (bao gồm `DataKinds`, `DerivingStrategies`, `LambdaCase`, `MonoLocalBinds`, `RoleAnnotations`, `TypeApplications`, `ImportQualifiedPost`) thành một dòng `default-language: GHC2024` duy nhất, chấm dứt cảnh phải dán 20 dòng `{-# LANGUAGE ... #-}` ở đầu mọi tệp.
- **Exception Backtraces tự động (GHC 9.10+)**: Cơ chế `ExceptionContext` và cờ `-finfo-table-map` kết hợp `HasCallStack` giúp thu thập dấu vết lỗi trong production gần tương đương ngôn ngữ JVM/Go mà không cần biên dịch lại toàn bộ cây phụ thuộc ở chế độ profiling.
- **Hội tụ Build & Effect Systems**: `cabal` + `ghcup` + `Stackage freeze` trở thành đường ray mặc định cho đa số nhóm phát triển mới, trong khi `effectful` và `bluefin` thay thế dần các chồng `mtl` transformer cồng kềnh nhờ hiệu năng sát `IO` trần và khả năng kiểm soát tài nguyên an toàn qua kiểu tuyến tính/phạm vi.
- **Kiểm tra cảnh báo nghiêm ngặt**: Các cờ `-Wunused-packages`, `-Wpartial-fields` và `-Wincomplete-uni-patterns` (cùng cảnh báo hàm partial như `head`/`tail` trong `base` từ GHC 9.8+) biến compiler thành một lớp kiểm duyệt kiến trúc cực kỳ khắc nghiệt trước khi mã kịp chạm vào môi trường chạy.
:::

Bức tranh tổng thể ở Chương 3 cho thấy: khi kết hợp hệ kiểu chặt với `GHC2024`, xử lý ngoại lệ bất đồng bộ có kỷ luật bằng `bracket`/`safe-exceptions` và kiểm thử thuộc tính với `Hedgehog`, Haskell không chỉ là ngôn ngữ viết thuật toán đẹp mà còn là một nền tảng kỹ thuật hệ thống có độ bền rất cao — với điều kiện kỹ sư hiểu rõ cách mã nguồn đó ánh xạ xuống Heap và Runtime ở Chương 4.
