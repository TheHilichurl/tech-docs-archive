# Chương 5: Cú pháp Đồng thời (Concurrency) & Giao tiếp Native (FFI)

Nếu hệ kiểu tĩnh và đánh giá lười tạo nên danh tiếng hàn lâm cho Haskell, thì **Hệ thống Đồng thời (Concurrency Runtime)** và **Software Transactional Memory (STM)** lại chính là lý do khiến nhiều hệ thống hạ tầng mạng, sàn giao dịch và trình biên dịch chọn GHC trong môi trường sản xuất. Ngược lại, biên giới giao tiếp với mã C (**FFI**) là nơi tính thuần khiết và bộ thu gom rác di dời (copying GC) của GHC va chạm trực diện với con trỏ thô của hệ điều hành — đòi hỏi hiểu biết chuẩn xác về `Capability` và bộ nhớ `pinned`.

## 1. M:N Green Threads, Capabilities & Preemptive Scheduling

Khác với mô hình 1:1 OS threads của C++/Rust chuẩn hay mô hình async/await chia đôi hàm có màu (*colored functions*) của JavaScript/Rust Tokio, Haskell cung cấp **hàng triệu luồng nhẹ không gian người dùng (M:N Green Threads)** trực tiếp trong GHC RTS mà hoàn toàn **không có sự tách biệt giữa hàm sync và hàm async**.

Khi biên dịch với cờ `-threaded` và chạy với `+RTS -N` (tự động khớp số nhân CPU vật lý), GHC RTS khởi tạo `N` **Capabilities** (tương ứng `N` luồng hệ điều hành chính thực thi mã Haskell):
- **Chi phí cực thấp**: Tạo một luồng mới bằng `forkIO` chỉ cấp phát một đối tượng `TSO` + `StgStack` ban đầu khoảng **1 KB** trên Heap — mất vài trăm nano-giây. Một tiến trình Haskell có thể duy trì hàng trăm nghìn kết nối TCP đồng thời với phong cách viết code tuần tự đọc-xử lý-ghi cực kỳ trực quan.
- **Lập lịch chiếm quyền tại Safe Points (Preemptive at Allocation)**: Mỗi 20 mili-giây (tinh chỉnh qua `+RTS -C0.005`), bộ đếm thời gian RTS đánh dấu cờ ngắt trên các Capability. Ngay khi luồng hiện tại chạm tới lệnh kiểm tra cấp phát Heap tiếp theo (diễn ra gần như liên tục trong mã Haskell), nó sẽ nhường quyền điều khiển sạch sẽ cho bộ lập lịch work-stealing. Lưu ý ngoại lệ: một vòng lặp chặt hoàn toàn unboxed (`Int#`) không cấp phát bất kỳ byte Heap nào có thể làm chậm thời điểm nhường CPU nếu không bật cờ `-fno-omit-yields`.
- **Non-blocking I/O Manager (`MIO` / `WinIO`)**: Mọi lời gọi đọc/ghi socket hay chờ timer (`threadDelay`) được RTS tự động chuyển sang vòng lặp sự kiện `epoll` (Linux), `kqueue` (macOS/BSD) hoặc **WinIO / IOCP** (Windows, mặc định trên GHC hiện đại). Luồng Haskell bị treo ở trạng thái ngủ gần như không tốn tài nguyên, nhường ngay OS thread cho các green thread sẵn sàng khác.

## 2. Đồng bộ hóa Hai Tầng: `MVar`, `STM` & Structured Concurrency (`async`)

Trong Haskell, bộ nhớ dùng chung mặc định là bất biến nên không cần khóa (lock) khi đọc song song. Khi cần trạng thái thay đổi đồng thời giữa các luồng, GHC cung cấp ba cơ chế chính:
1. **`IORef` & `atomicModifyIORef'`**: Ô tham chiếu đơn giản hỗ trợ thao tác CAS (Compare-And-Swap) phần cứng ở mức lock-free cho một biến độc lập. Luôn dùng bản có dấu nháy `atomicModifyIORef'` (ép chặt giá trị mới) để tránh nhét thunk vào ô tham chiếu.
2. **`MVar a`**: Ô bộ nhớ đồng bộ có thể ở trạng thái *rỗng* hoặc *đầy*. `takeMVar` sẽ chặn luồng nếu ô rỗng; `putMVar` sẽ chặn nếu ô đầy, kèm đảm bảo thứ tự đánh thức **FIFO công bằng (fairness)**. Tuy nhiên, giống mutex truyền thống, `MVar` **không có khả năng tổ hợp (non-composable)**: ghép hai thao tác lấy hai `MVar` khác nhau rất dễ sinh deadlock nếu thứ tự khóa không nhất quán.
3. **`STM` (Software Transactional Memory)**: Thành tựu kiến trúc nổi bật nhất của Haskell cho đồng thời. Các ô nhớ `TVar a` chỉ được đọc/ghi bên trong monad `STM` và thực thi nguyên tử thông qua `atomically :: STM a -> IO a`.
   - **Optimistic Concurrency & TLog**: Trong quá trình chạy khối `STM`, RTS ghi lại toàn bộ các `TVar` đã đọc và giá trị định ghi vào nhật ký giao dịch cục bộ (`TLog`) mà không ghi xuống bộ nhớ thật. Ở pha commit, RTS xác thực xem có `TVar` nào trong tập đọc bị luồng khác sửa đổi không; nếu có, toàn bộ giao dịch tự động **rollback và chạy lại** hoàn toàn trong suốt!
   - **Tính Tổ hợp (Composability) qua `retry` và `orElse`**: Vì hệ kiểu tĩnh **cấm hoàn toàn mọi lệnh `IO` lọt vào bên trong `STM`**, việc rollback luôn an toàn 100% (không bao giờ lỡ gửi hai lần gói tin mạng hay phóng tên lửa hai lần). Lệnh `retry` không phải vòng lặp busy-wait: RTS gắn luồng hiện tại vào hàng đợi chờ của đúng các `TVar` vừa đọc trong `TLog`, rồi đưa luồng vào giấc ngủ sâu cho tới khi một trong các `TVar` đó thay đổi! Toán tử `tx1 \`orElse\` tx2` cho phép ghép hai giao dịch chặn thành một giao dịch nguyên tử duy nhất mà không cần hiểu chi tiết cài đặt bên trong chúng.

```haskell
{-# LANGUAGE GHC2024 #-}

module ConcurrencySTM where

import Control.Concurrent.Async (concurrently, race)
import Control.Concurrent.STM
import Control.Monad (when)

newtype Account = Account (TVar Int)

-- Hai thao tác sơ cấp độc lập trên TVar
withdraw :: Account -> Int -> STM ()
withdraw (Account var) amount = do
  bal <- readTVar var
  when (bal < amount) retry   -- Tự ngủ cho tới khi số dư tăng đủ, không busy-wait!
  writeTVar var (bal - amount)

deposit :: Account -> Int -> STM ()
deposit (Account var) amount = modifyTVar' var (+ amount)

-- TỔ HỢP GIAO DỊCH: Chuyển tiền nguyên tử KHÔNG BAO GIỜ DEADLOCK, không cần thứ tự lock
transfer :: Account -> Account -> Int -> STM ()
transfer from to amount = do
  withdraw from amount
  deposit to amount

-- Tổ hợp nâng cao với `orElse`: thử rút từ tài khoản chính, nếu không đủ thì rút dự phòng
transferWithFallback :: Account -> Account -> Account -> Int -> STM ()
transferWithFallback primary backup dest amount =
  transfer primary dest amount `orElse` transfer backup dest amount

-- Structured Concurrency với `async`: tránh rò rỉ luồng con khi có exception/timeout
runParallelTransfers :: Account -> Account -> Account -> IO ((), ())
runParallelTransfers a b c = do
  -- `concurrently` tự động hủy (cancel qua AsyncException) nhánh còn lại nếu một nhánh lỗi
  concurrently
    (atomically $ transferWithFallback a b c 500)
    (atomically $ deposit a 200)
```

Trong thực chiến sản xuất, thay vì gọi `forkIO` trần (vốn dễ làm rò rỉ luồng mồ côi nếu luồng cha bị hủy hoặc ném ngoại lệ), kỹ sư luôn sử dụng gói **`async`** (`withAsync`, `concurrently`, `race`, `mapConcurrently`). Gói này áp dụng mô hình **Structured Concurrency**, gắn chặt vòng đời luồng con vào phạm vi từ vựng bằng `bracket` và tự động lan truyền ngoại lệ giữa các luồng.

## 3. Giao tiếp Native C FFI: `safe` vs `unsafe` & Pinned vs Unpinned Memory

Haskell cung cấp chuẩn **Foreign Function Interface (FFI)** tích hợp sâu vào compiler để gọi trực tiếp hàm C ABI (`.so`, `.dll`, `.dylib`) và ngược lại (xuất hàm Haskell thành callback C qua `foreign import ccall "wrapper"`).

Quyết định quan trọng hàng đầu khi khai báo `foreign import ccall` là **chế độ an toàn (safety annotation)**:
- **`unsafe`**: Trình biên dịch gọi thẳng hàm C trên chính OS thread của Capability hiện tại với chi phí chỉ vài nano-giây (tương đương một lời gọi hàm C thường). **Cảnh báo nghiêm trọng**: hàm `unsafe` **KHÔNG nhả Capability**. Trong suốt thời gian hàm C đang chạy, không một green thread Haskell nào trên nhân đó được chạy, GC toàn cục sẽ bị chặn đứng nếu cần đồng bộ mọi Capability, và hàm C **tuyệt đối không được gọi ngược lại mã Haskell**. Chỉ dùng `unsafe` cho các hàm C ngắn, không chặn I/O (như `sin`, `memcpy`, băm SHA-256 trên khối nhỏ).
- **`safe` (mặc định)**: Trước khi nhảy vào C, RTS lưu trạng thái STG, **nhả Capability** (để một OS worker thread khác tiếp quản chạy các luồng Haskell và GC song song), thực thi hàm C, rồi xin lại Capability khi hàm C trả về. Tốn thêm khoảng ~50–100 ns chi phí chuyển ngữ cảnh, nhưng bắt buộc dùng cho mọi hàm C có thể block I/O, chạy lâu, hoặc gọi callback ngược về Haskell.
- **`interruptible`**: Tương tự `safe`, nhưng cho phép RTS gửi tín hiệu ngắt hệ điều hành (`pthread_kill` / `CancelSynchronousIo`) để đánh thức các system call đang ngủ khi luồng Haskell nhận Asynchronous Exception (`throwTo`).

```haskell
{-# LANGUAGE GHC2024 #-}
{-# LANGUAGE ForeignFunctionInterface #-}
{-# LANGUAGE CApiFFI #-}

module NativeFFI where

import Data.ByteString (ByteString)
import Data.ByteString.Unsafe (unsafeUseAsCStringLen)
import Foreign.C.Types (CInt(..), CSize(..), CChar)
import Foreign.Ptr (Ptr)
import Foreign.Marshal.Alloc (allocaBytes)

-- 1. `unsafe`: hàm C thuần tính toán nhanh (< vài microsecond), không block, không callback
foreign import ccall unsafe "string.h memchr"
  c_memchr :: Ptr CChar -> CInt -> CSize -> IO (Ptr CChar)

-- 2. `safe` + `capi`: gọi an toàn qua C header wrapper (xử lý được macro/inline C)
-- Nhả Capability trong lúc chạy nên không cản trở GC hay các green thread khác
foreign import capi safe "unistd.h usleep"
  c_usleep :: CInt -> IO CInt

-- 3. Truyền ByteString (vốn dùng Pinned ForeignPtr) trực tiếp sang C không cần copy
findByteOffset :: ByteString -> CChar -> IO (Maybe Int)
findByteOffset bs target =
  unsafeUseAsCStringLen bs $ \(ptr, len) -> do
    found <- c_memchr ptr (fromIntegral target) (fromIntegral len)
    if found == Foreign.Ptr.nullPtr
      then pure Nothing
      else pure (Just (found `minusPtr` ptr))
  where
    -- Giả định import Foreign.Ptr (nullPtr, minusPtr)
    minusPtr p1 p2 = fromIntegral (ptrToIntPtr p1 - ptrToIntPtr p2)
    ptrToIntPtr = Foreign.Ptr.ptrToIntPtr
```

Một cạm bẫy chết người khác ở biên giới FFI đến từ đặc tính **Copying GC** của GHC: các mảng byte thông thường (`ByteArray#` unpinned — được `Data.Text` và `Data.ByteString.Short` sử dụng) có thể bị GC **di dời sang địa chỉ vật lý khác bất cứ lúc nào** trong lúc thu gom rác!

```haskell
{-# LANGUAGE GHC2024 #-}
{-# LANGUAGE MagicHash #-}
{-# LANGUAGE UnliftedFFITypes #-}

module PinnedVsUnpinned where

import Data.Primitive.ByteArray
  ( MutableByteArray, newPinnedByteArray, mutableByteArrayContents, withMutableByteArrayContents )
import Foreign.C.Types (CSize(..))
import Foreign.Ptr (Ptr)
import Data.Word (Word8)

-- Chỉ có thể truyền `ByteArray#` UNPINNED vào FFI `unsafe` (vì GC bị khóa trong lệnh unsafe)
-- Với FFI `safe`, bộ nhớ BẮT BUỘC phải là PINNED để GC không di dời nó khi chạy song song!
foreign import ccall safe "fill_entropy_c"
  c_fill_entropy :: Ptr Word8 -> CSize -> IO ()

generateRandomPinned :: Int -> IO (MutableByteArray RealWorld)
generateRandomPinned nBytes = do
  mba <- newPinnedByteArray nBytes
  -- `withMutableByteArrayContents` vừa lấy Ptr thô vừa ghim sự sống (touch#) của mba
  -- tránh trường hợp GC giải phóng mba ngay trước khi hàm C chạy xong!
  withMutableByteArrayContents mba $ \ptr ->
    c_fill_entropy ptr (fromIntegral nBytes)
  pure mba
```

Chú ý chi tiết tinh vi về **`touch#` (liveness barrier)**: trình tối ưu hóa GHC không hiểu rằng con trỏ thô `Ptr Word8` trỏ vào vùng nhớ của `MutableByteArray`. Nếu biến `mba` không còn được tham chiếu sau dòng lấy con trỏ, GC có thể thu hồi mảng ngay khi hàm C đang ghi dữ liệu vào đó! Hàm `withMutableByteArrayContents` (hay `withForeignPtr`) chèn một primop `keepAlive#` (cải tiến từ GHC 9.2+ thay cho `touch#` vốn từng bị lỗi tối ưu hóa cắt nhánh) để đảm bảo đối tượng sống trọn vẹn trong suốt thời gian lời gọi C.

:::concept Capabilities, Safe vs Unsafe FFI và Bẫy Pinned Memory Fragmentation
Ba quy luật bất di bất dịch khi thiết kế hệ thống đồng thời và FFI trên GHC RTS:
1. **Không gian địa chỉ động của Copying GC**: Mảng `ByteArray#` **unpinned** rất thân thiện với GC (có thể nén chặt bộ nhớ liên tục không phân mảnh), nhưng không bao giờ được truyền địa chỉ thô của nó sang một lời gọi `safe` FFI. Ngược lại, `ByteString` truyền thống luôn cấp phát dưới dạng **pinned** để giao tiếp C zero-copy.
2. **Bẫy Pinned Memory Fragmentation**: Các đối tượng pinned nhỏ (< 3 KB) được GHC cấp phát chung trong các khối 4 KB (megablock chunks). Nếu ứng dụng phân bổ hàng trăm nghìn `ByteString` tạm thời cùng vài `ByteString` sống lâu (như khóa cache) nằm xen kẽ trong cùng các khối 4 KB, chỉ cần **một `ByteString` 16 byte còn sống** cũng sẽ ghim chết cả khối 4 KB không thể giải phóng — làm bộ nhớ RSS tăng vọt gấp 10–100 lần kích thước dữ liệu thật. Giải pháp chuẩn năm 2026 là dùng **`ShortByteString`** (unpinned) hoặc **`Text`** cho dữ liệu nhỏ lưu trữ lâu dài, và chỉ giữ `ByteString` (pinned) ở lớp đệm I/O biên giới.
3. **Giới hạn của STM dưới tranh chấp cao**: Dù `STM` loại bỏ hoàn toàn deadlock, nó dùng kiểm soát đồng thời lạc quan (optimistic concurrency). Một giao dịch dài đọc hàng trăm `TVar` nóng (ví dụ bộ đếm toàn cục) sẽ liên tục bị hủy và thử lại (*livelock / starvation*) khi các giao dịch ngắn chen ngang. Trong thiết kế hiệu năng cao, cần giữ giao dịch STM cực ngắn và phân mảnh (sharding) các `TVar` chịu tải ghi lớn.
:::

Sự kết hợp giữa M:N Green Threads, `STM` có thể tổ hợp và lớp biên giới FFI chặt chẽ giúp Haskell tỏa sáng ở mảng lập trình hệ thống mạng đồng thời cao — miễn là kỹ sư phân định rạch ròi giữa bộ nhớ pinned/unpinned và ranh giới `safe`/`unsafe` khi chạm vào thế giới C.
