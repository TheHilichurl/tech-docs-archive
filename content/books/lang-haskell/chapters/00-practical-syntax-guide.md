# Chương 0: Cẩm nang Cú pháp Thực tế Haskell — Từ Số 0 đến Tự viết Chương trình

Chương này giúp người chưa biết gì về Haskell lẫn lập trình viên từ Python, JS, C/C++ hay Java nắm ngay **từng từ khóa, ký hiệu dùng để làm gì** và viết được chương trình chạy ngay trong vài phút — trước khi đi vào nội tại GHC ở Chương 1–6.

Nguyên tắc cốt lõi: trong Haskell, **biến là bất biến (immutable)** và mọi cấu trúc đều là **biểu thức trả về giá trị**.

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Cài **GHC 9.10+** (qua `ghcup`), sau đó chạy file `.hs`, biên dịch nhị phân, hoặc thử nhanh trong `ghci`:

```bash
ghc --version          # Kiểm tra phiên bản GHC
runghc Main.hs         # Chạy thẳng file .hs
ghc -O2 Main.hs -o app # Biên dịch ra file thực thi ./app (Windows: app.exe)
ghci                   # Mở REPL thử biểu thức (:q để thoát)
```

Lưu mã sau thành `Main.hs` và chạy `runghc Main.hs`:

```haskell
-- Comment 1 dòng
{- Comment nhiều dòng -}

module Main where  -- Module chính để chạy chương trình

import System.IO (hFlush, stdout)

main :: IO ()  -- `::` là "có kiểu là"; `IO ()` là tác vụ nhập/xuất trả về rỗng
main = do      -- `do` thực hiện tuần tự các bước nhập/xuất
  putStrLn "=== Chào mừng đến với Haskell ==="

  putStr "Nhập tên của bạn: "
  hFlush stdout       -- In ngay dòng nhắc trước khi chờ gõ
  ten <- getLine      -- `<-` lấy chuỗi nhập từ `getLine`

  putStr "Bạn sinh năm nào? "
  hFlush stdout
  namStr <- getLine
  let namSinh = read namStr :: Int  -- Chuyển chuỗi -> Int
      tuoi    = 2026 - namSinh      -- Phải thẳng cột với `namSinh`

  putStrLn ("Xin chào " ++ ten ++ "! Năm 2026 bạn khoảng " ++ show tuoi ++ " tuổi.")
```

Giải thích ký hiệu:
- **`module Main where`** & **`main :: IO ()`**: Điểm vào bắt buộc của chương trình; `()` tương đương `void`.
- **`<-` vs `let`**: Dùng `<-` để lấy dữ liệu từ hành động `IO` (`getLine`); dùng `let` cho phép tính thuần túy.
- **`++` & `show`**: `++` nối chuỗi; `show` đổi số thành chuỗi. (`read` báo lỗi nếu nhập chữ; Mục 2 và 6 sẽ thay bằng `readMaybe` an toàn hơn.)

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

Dấu `=` trong Haskell là **định nghĩa bất biến** (như `const` tuyệt đối). Viết `x = x + 1` sẽ gây lặp vô tận; hãy tạo tên mới (`xMoi = x + 1`). Khai báo biến cục bộ dùng **`let ...`** (trong `do`, hoặc `let x = 10 in x * 2` ngoài `do`) và **`where`** (đặt cuối hàm). Haskell **không có `null`/`None`** (thay bằng `Maybe`) và **không tự ép kiểu** giữa số nguyên với số thực.

```haskell
module Main where

import Text.Read (readMaybe)
import Text.Printf (printf)

thueVAT :: Double  -- Hằng số cấp module
thueVAT = 0.10

main :: IO ()
main = do
  let soLuong :: Int         -- Số nguyên 64-bit
      soLuong = 3
      soSieuLon :: Integer   -- Số nguyên lớn vô hạn
      soSieuLon = 8100000000000000000000
      donGia    = 15.5 :: Double
      conHang   = True :: Bool
      hang      = 'A'  :: Char
      tenSP     = "Bàn phím cơ" :: String

  -- Phải ép kiểu `Int` -> `Double` bằng `fromIntegral` trước khi nhân
  let tamTinh     = fromIntegral soLuong * donGia
      tongTien    = tamTinh * (1 + thueVAT)
      tienLamTron = round tongTien :: Int  -- Hoặc: floor, ceiling, truncate

  -- Thay cho `null`: `Maybe` gồm `Just x` hoặc `Nothing`
  let maHopLe = readMaybe "20"  :: Maybe Int  -- Just 20
      maLoi   = readMaybe "abc" :: Maybe Int  -- Nothing

  printf "SP: %s (%c, Còn: %s)\n" tenSP hang (show conHang)
  printf "Tổng: %.2f | Tròn: %d | Lớn: %s\n" tongTien tienLamTron (show soSieuLon)
  putStrLn ("Mã: " ++ show maHopLe ++ " | Lỗi: " ++ show maLoi)
```

Bộ chuyển kiểu hay dùng: `fromIntegral` (`Int` → `Double`), `round`/`floor`/`ceiling` (`Double` → `Int`), `show` (giá trị → `String`), `readMaybe` (`String` → `Maybe a`).

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

- **Toán tử**: `/` chỉ chia số thực; chia lấy nguyên và dư dùng `` `div` `` và `` `mod` `` (vd ``17 `div` 5`` = `3`). So sánh khác là **`/=`** (không phải `!=`). Logic dùng `&&`, `||`, `not`.
- **Thay thế `for`/`while`/`break`**: Dùng **`map`**, **`filter`**, **`foldl'`** hoặc list comprehension `[x * 2 | x <- ds]` để xử lý dữ liệu; dùng **`forM_`** để lặp chạy `IO`; và dùng **đệ quy đuôi** khi cần dừng sớm kiểu `while`/`break`.

```haskell
module Main where

import Data.List (foldl')
import Control.Monad (forM_)

-- 1. `if ... then ... else`: luôn là biểu thức nên bắt buộc có `else`
xepLoai :: Int -> String
xepLoai d = if d >= 50 then "Đạt" else "Chưa đạt"

-- 2. Guards (`|`): xét điều kiện từ trên xuống
hocLuc :: Int -> String
hocLuc d
  | d < 0 || d > 100 = "Không hợp lệ"
  | d >= 85          = "Giỏi"
  | d >= 65          = "Khá"
  | d >= 50          = "Trung bình"
  | otherwise        = "Yếu"

-- 3. `case ... of`: thay cho `switch`/`match`
moTa :: Maybe String -> String
moTa kq = case kq of
  Nothing  -> "Trống"
  Just txt -> "Có: " ++ txt

-- 4. Thay `while` + `break`: đệ quy đuôi dừng trước khi vượt `gioiHan`
congGioiHan :: Int -> [Int] -> Int
congGioiHan gioiHan ds = buoc 0 ds
  where
    buoc tong [] = tong
    buoc tong (x:xs)
      | tong + x > gioiHan = tong
      | otherwise          = buoc (tong + x) xs

main :: IO ()
main = do
  let ds       = [42, 75, 90, 58, 88]
      dat      = filter (>= 50) ds              -- [75, 90, 58, 88]
      cong5    = map (+ 5) dat                  -- [80, 95, 63, 93]
      tong     = foldl' (+) 0 cong5             -- 331
      chan2    = [x * x | x <- [1..6], even x]  -- [4, 16, 36]

  putStrLn ("Học lực 88: " ++ hocLuc 88 ++ " | " ++ moTa (Just "OK"))
  putStrLn ("Tổng: " ++ show tong ++ " | Chẵn^2: " ++ show chan2)
  putStrLn ("Cộng<=100: " ++ show (congGioiHan 100 [30, 40, 50, 10]))

  forM_ (zip ([1..] :: [Int]) dat) $ \(i, d) ->
    putStrLn ("#" ++ show i ++ ": " ++ show d ++ " (" ++ xepLoai d ++ ")")
```

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Gọi hàm bằng khoảng trắng, không ngoặc tròn hay dấu phẩy: `tinhBMI 65 1.72`. Trong chữ ký `A -> B -> C`, kiểu cuối (`C`) là kiểu trả về. Nhờ **Currying**, truyền thiếu tham số (vd `map (* 2)`) tạo ngay hàm mới. Tham số mặc định được mô phỏng bằng `Maybe` + `fromMaybe`.

```haskell
module Main where

import Data.Maybe (fromMaybe)

tinhBMI :: Double -> Double -> Double
tinhBMI kg m = kg / (m * m)

-- Khớp mẫu trực tiếp trên tham số
huong :: String -> String
huong "N" = "Bắc"
huong "S" = "Nam"
huong s   = "Khác: " ++ s

-- Tham số mặc định qua `Maybe`
chao :: Maybe String -> String -> String
chao loiTuyChon ten = fromMaybe "Xin chào" loiTuyChon ++ ", " ++ ten ++ "!"

-- Trả nhiều giá trị bằng Tuple
chiaDu :: Int -> Int -> (Int, Int)
chiaDu a b = (a `div` b, a `mod` b)

nhanDoi :: Int -> Int
nhanDoi = (* 2)  -- Áp dụng từng phần của `\x -> x * 2`

main :: IO ()
main = do
  let (q, r) = chiaDu 17 5
  putStrLn ("BMI: " ++ show (tinhBMI 65 1.72) ++ " | Hướng: " ++ huong "N")
  putStrLn (chao Nothing "An" ++ " | " ++ chao (Just "Chào") "Bình")
  putStrLn ("17 / 5 = " ++ show q ++ " dư " ++ show r)
  putStrLn ("Lambda: " ++ show (map (\x -> x * x + 1) [1..4]))

  -- `.` ghép hàm (phải -> trái); `$` tính vế phải trước để bỏ ngoặc
  putStrLn . show . sum $ map nhanDoi [1, 2, 3]
```

Toán tử **`$`** giúp viết `f $ g $ h x` thay cho `f (g (h x))`; toán tử **`.`** nối hàm thành chuỗi xử lý `(f . g) x = f (g x)`.

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

Thao tác thêm/sửa/xóa luôn trả về **bản sao mới**, giữ nguyên dữ liệu cũ:
- **List `[a]`**: cùng kiểu (`:` thêm đầu, `++` nối hai danh sách).
- **Tuple `(a, b)`**: cố định kích thước, khác kiểu được.
- **Record (`data`)**: cập nhật trường bằng `sp { spGia = 990000 }` (Chương 2 giới thiệu thêm cú pháp `sp.spGia` ở GHC 9.10+).
- **Map & Set**: `Data.Map.Strict` và `Data.Set` có sẵn trong bộ cài GHC (gói `containers`).

```haskell
module Main where

import Data.Char (isSpace, toUpper)
import Data.List (dropWhileEnd, intercalate, isInfixOf)
import qualified Data.Map.Strict as Map
import qualified Data.Set as Set

data SanPham = SanPham { spMa :: String, spGia :: Int } deriving (Show, Eq)

trim :: String -> String
trim = dropWhileEnd isSpace . dropWhile isSpace

main :: IO ()
main = do
  let ds0   = [10, 20, 30]
      ds1   = 5 : ds0                      -- Thêm đầu
      ds2   = ds0 ++ [40]                  -- Nối cuối
      ds3   = filter (/= 20) ds0           -- Xóa 20

  let sp1   = SanPham { spMa = "KB-01", spGia = 1200000 }
      sp1'  = sp1 { spGia = 990000 }       -- Bản sao cập nhật giá

  let kho0  = Map.fromList [("cam", 10), ("tao", 5)] :: Map.Map String Int
      kho1  = Map.insert "xoai" 8 kho0
      kho2  = Map.adjust (+ 3) "cam" kho1
      kho3  = Map.delete "tao" kho2
      tim   = Map.lookup "xoai" kho3       -- Just 8

  let tags  = Set.fromList ["haskell", "fp", "haskell", "ghc"]
      coGHC = Set.member "ghc" tags        -- True

  let sTrim = trim "  cam, tao, xoai  "
      ghep  = intercalate " | " (words "hoc haskell rat vui")
      coTao = "tao" `isInfixOf` sTrim

  putStrLn ("List: " ++ show ds1 ++ " | " ++ show ds2 ++ " | " ++ show ds3)
  putStrLn ("Record: " ++ show sp1')
  putStrLn ("Kho: " ++ show (Map.toList kho3) ++ " | Xoài: " ++ show tim)
  putStrLn ("Set: " ++ show (Set.toList tags) ++ " | GHC: " ++ show coGHC)
  putStrLn ("Chuỗi: '" ++ sTrim ++ "' -> " ++ ghep ++ " | " ++ show coTao ++ " | " ++ map toUpper "ghc")
```

`String` thực chất là `[Char]`; với văn bản lớn trong sản xuất, bạn sẽ chuyển sang `Data.Text` ở Chương 1–3.

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

Đặt tên file trùng tên module (vd `KiemTraDuLieu.hs`) và liệt kê hàm xuất khẩu trong `module TenModule (hamA, hamB) where`. Dùng `import qualified ... as ...` để tránh trùng tên hàm.

Lỗi logic dùng **`Either String a`** (`Left` báo lỗi, `Right` chứa kết quả); lỗi I/O như đọc file dùng **`try`** trong `Control.Exception` (có thể nạp thử bằng `ghci KiemTraDuLieu.hs`):

```haskell
module KiemTraDuLieu (docSoDuong, docFileAnToan) where

import Control.Exception (IOException, try)
import Text.Read (readMaybe)

docSoDuong :: String -> Either String Double
docSoDuong s = case readMaybe s of
  Nothing -> Left ("Không phải số: '" ++ s ++ "'")
  Just n
    | n <= 0    -> Left "Số phải > 0"
    | otherwise -> Right n

docFileAnToan :: FilePath -> IO (Either String String)
docFileAnToan path = do
  kq <- try (readFile path) :: IO (Either IOException String)
  pure $ case kq of
    Left err -> Left ("Lỗi đọc file: " ++ show err)
    Right nd -> Right nd
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Lỗi thụt lề / trộn `Tab` với `Space`**: Luôn đổi `Tab` thành `Space` và căn thẳng cột trong khối `do`, `let`, `where`.
2. **Quên `else` trong `if`**: Trong khối `do` nếu nhánh sai không làm gì, viết `else pure ()` (hoặc dùng `when` từ `Control.Monad`).
3. **Viết `x = x + 1`**: Gây lặp vô tận do bất biến; hãy đặt tên mới (`xMoi = x + 1`).
4. **Trộn `Int` với `Double` hoặc dùng `/` cho số nguyên**: Dùng `fromIntegral` và `` `div` ``.
5. **Gọi `head []` hoặc `read "abc"`**: Dễ crash; luôn thay bằng khớp mẫu `case xs of` và `readMaybe`.
6. **Nhầm `pure` / `return` là thoát hàm sớm**: Chúng chỉ bọc giá trị vào `IO`/`Either`, không dừng hàm giữa chừng.
:::

### Bài tập Tổng hợp: Sổ Chi Tiêu Mini (40 dòng, chạy bằng `runghc Main.hs`)
Kết hợp Record, List, Map, `let`, `Either` + `readMaybe`, vòng lặp đệ quy `vongLap`, `forM_` và `printf` (`>>` nối hai hành động `IO`):

```haskell
module Main where

import Control.Monad (forM_)
import Data.List (foldl')
import qualified Data.Map.Strict as Map
import System.IO (hFlush, stdout)
import Text.Printf (printf)
import Text.Read (readMaybe)

data KhoanChi = KhoanChi { danhMuc :: String, soTien :: Int }

phanTich :: String -> Either String KhoanChi
phanTich dong = case words dong of
  [muc, tienStr] -> case readMaybe tienStr of
    Just tien | tien > 0 -> Right (KhoanChi muc tien)
    _                    -> Left "Số tiền phải > 0."
  _ -> Left "Cú pháp: <mục> <tiền> (vd: an_trua 45000)"

inBaoCao :: [KhoanChi] -> IO ()
inBaoCao ds = do
  let theoMuc = foldl' (\m kc -> Map.insertWith (+) (danhMuc kc) (soTien kc) m) Map.empty ds
  putStrLn "--- BÁO CÁO CHI TIÊU ---"
  forM_ (Map.toList theoMuc) $ \(muc, tien) ->
    printf "  %-14s : %10d VND\n" muc tien
  printf "  TỔNG CỘNG      : %10d VND (%d khoản)\n" (sum (map soTien ds)) (length ds)

vongLap :: [KhoanChi] -> IO ()
vongLap ds = do
  putStr "\nNhập (<mục> <tiền> | 'xem' | 'thoat'): "
  hFlush stdout
  dong <- getLine
  case words dong of
    ["thoat"] -> inBaoCao ds >> putStrLn "Tạm biệt!"
    ["xem"]   -> inBaoCao ds >> vongLap ds
    _ -> case phanTich dong of
      Left loi -> putStrLn ("Lỗi: " ++ loi) >> vongLap ds
      Right kc -> putStrLn ("Đã thêm: " ++ danhMuc kc) >> vongLap (kc : ds)

main :: IO ()
main = putStrLn "=== SỔ CHI TIÊU MINI ===" >> vongLap [KhoanChi "cafe" 35000]
```

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Bảng dưới đây tổng hợp nhanh cú pháp Haskell (GHC 9.10+) cho 14 tác vụ lập trình hàng ngày kèm ý nghĩa và quy tắc cần nhớ:

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi tạo dự án & chạy / biên dịch | `cabal init && cabal run` / `runghc Main.hs` / `ghc -O2 Main.hs -o app` | `cabal` quản lý dự án; `runghc` chạy nhanh 1 file; `ghc -O2` biên dịch native; `ghci` mở REPL |
| Chú thích mã nguồn (Comment) | `-- 1 dòng` / `{- nhiều dòng -}` | `--` comment tới hết dòng; `{- ... -}` lồng được nhiều lớp và dùng cho khối nhiều dòng |
| Khai báo module & nhập thư viện | `module Main where` / `import qualified Data.Map.Strict as Map` | Tên file trùng tên module; `qualified ... as` bắt buộc gọi `Map.lookup` để tránh đụng tên |
| Tạo biến cục bộ & bất biến | `let x = 10 in x * 2` / `f x = y + 1 where y = x * 2` | `=` gắn bất biến, không gán lại; trong khối `do` bỏ `in` và căn thẳng cột |
| Biến có thể thay đổi (`IORef`) | `r <- newIORef 0; modifyIORef' r (+ 1); v <- readIORef r` | Chỉ dùng trong `IO` (`Data.IORef`) khi cần trạng thái khả biến; `modifyIORef'` tính ngay |
| Khai báo hằng số cấp module | `thueVAT :: Double; thueVAT = 0.10` | Hằng số thực chất là hàm không tham số, bất biến và chỉ tính một lần khi dùng |
| Kiểu cơ bản & ép kiểu số | `n :: Int` / `fromIntegral n :: Double` / `round d :: Int` | Không tự trộn `Int` và `Double`; dùng `fromIntegral` ép nguyên sang thực, `/` chỉ chia thực |
| Chuyển đổi chuỗi ↔ số | `show 42` / `readMaybe "42" :: Maybe Int` | `show` đổi sang `String`; ưu tiên `readMaybe` (`Text.Read`) thay `read` để không crash |
| Nhập / Xuất (`I/O`) & định dạng | `putStrLn "Hi"` / `s <- getLine` / `printf "%.2f\n" x` | `<-` rút giá trị từ tác vụ `IO`; gọi `hFlush stdout` trước `getLine` để hiện câu nhắc ngay |
| Rẽ nhánh biểu thức (`if / else`) | `if c then a else b` / `when ok (putStrLn "OK")` | `if` luôn là biểu thức nên bắt buộc có `else`; trong `do` dùng `when` nếu bỏ nhánh sai |
| Guards & Khớp mẫu (`case`) | `f x \| x > 0 = 1 \| otherwise = 0` / `case m of Just v -> v; Nothing -> 0` | Guards (`\|`) kiểm tra điều kiện từ trên xuống; `case ... of` thay `switch` và bóc dữ liệu |
| Biến đổi, lọc & Comprehension | `map (+ 1) xs` / `filter even xs` / `[x * x \| x <- [1..6], even x]` | Thay `for` xử lý dữ liệu; dùng `foldl'` (`Data.List`) để gộp tổng tránh tràn stack |
| Lặp `IO` & đệ quy đuôi | `forM_ xs (\x -> print x)` / `go a [] = a; go a (x:xs) = go (a + x) xs` | `forM_` chạy hành động `IO` cho từng phần tử; đệ quy đuôi thay `while` khi cần dừng sớm |
| Định nghĩa hàm & gọi hàm | `cong :: Int -> Int -> Int; cong a b = a + b` / `cong 2 3` | Gọi bằng khoảng trắng, không ngoặc; kiểu sau dấu `->` cuối cùng là kiểu trả về |
| Ghép hàm & bỏ ngoặc (`.` / `$`) | `(map toUpper . trim) s` / `putStrLn . show $ sum xs` | `.` ghép hàm từ phải sang trái; `$` tính vế phải trước giúp bỏ bớt ngoặc tròn |
| Hàm ẩn danh & áp dụng từng phần | `\x y -> x + y` / `map (* 2) [1, 2, 3]` | `\` là lambda; `(* 2)` là cú pháp *section* tạo ngay hàm nhân đôi |
| Kiểu dữ liệu tự định nghĩa (ADT/Record) | `data Role = Admin \| User String` / `data SP = SP { ma :: String, gia :: Int }` | `\|` tách các nhánh kiểu cộng; tạo bản sao cập nhật Record bằng `sp { gia = 99 }` |
| Danh sách (`List`) & `Tuple` | `0 : [1, 2]` / `xs ++ [3]` / `let (a, b) = (1, "ok")` | `:` gắn đầu `O(1)`; `++` nối 2 list cùng kiểu; Tuple cố định kích thước, chứa nhiều kiểu |
| `Map` & `Set` bất biến | `Map.insert "k" 1 m` / `Map.lookup "k" m` / `Set.member "x" s` | `Data.Map.Strict` và `Data.Set` trả bản sao mới; `Map.lookup` trả `Maybe` an toàn |
| Xử lý lỗi (`Maybe` / `Either` / `try`) | `Left "lỗi"` / `Right val` / `try (readFile p) :: IO (Either IOException String)` | `Maybe`/`Either` thay `null` và bắt lỗi thuần; `try` (`Control.Exception`) bắt ngoại lệ `IO` |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Từ nền tảng cú pháp Chương 0, các chương tiếp theo đi sâu vào thiết kế ngôn ngữ và trình biên dịch GHC:
- **Chương 1 (Cú pháp Cốt lõi)**: Off-side Rule, chuẩn **GHC2024**, kiểu unboxed và hệ kiểu System FC.
- **Chương 2 (Idioms Độc bản)**: **ADT/GADT**, **Typeclasses**, Type Families, record dấu chấm và **Monad / IO**.
- **Chương 3 (Lỗi, Module & Toolchain 2026)**: Async Exceptions, `Cabal 3.12`, `HLS` và kiểm thử `Hedgehog`.
- **Chương 4 (Nội tại Runtime STG)**: Đường ống `Core -> STG -> Cmm`, **Thunk/Blackhole**, Pointer Tagging và GC.
- **Chương 5 (Đồng thời & C FFI)**: **M:N Green Threads**, **STM** và kết nối thư viện C qua FFI.
- **Chương 6 (Phản biện Kỹ thuật 2026)**: Đánh đổi hiệu năng, bẫy rò rỉ bộ nhớ (*space leaks*) và giới hạn thực tế.
:::
