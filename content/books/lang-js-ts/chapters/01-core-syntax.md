# Chương 1: Cú pháp Cốt lõi Cô đọng (Core Syntax)

Modern JavaScript (chuẩn ECMAScript 2025/2026) kết hợp với TypeScript 5.x tạo thành một cặp song sinh kiến trúc độc đáo: JavaScript định nghĩa ngữ nghĩa thực thi động trên các động cơ JIT (V8, JavaScriptCore, SpiderMonkey), còn TypeScript phủ lên trên một hệ thống kiểu cấu trúc (structural type system) chỉ tồn tại tại thời điểm biên dịch. Để làm chủ ngôn ngữ ở tầng kỹ sư hệ thống, ta cần nhìn xuyên qua bề mặt cú pháp kiểu C để thấy cách mỗi cấu trúc ánh xạ xuống phạm vi từ vựng (lexical environment), biểu diễn kiểu và biên giới xóa kiểu (type erasure).

## 1. Khai báo Biến, Bất biến & Temporal Dead Zone

JavaScript hiện đại loại bỏ hoàn toàn `var` (phạm vi hàm, hoisted và khởi tạo ngầm thành `undefined`) để dùng `const` và `let` có phạm vi khối (block-scoped). Cả `const` lẫn `let` đều được trình phân tích cú pháp đưa vào Lexical Environment khi bước vào khối, nhưng ở trạng thái *chưa khởi tạo* (uninitialized) cho đến khi thực thi qua dòng khai báo. Khoảng trống này gọi là **Temporal Dead Zone (TDZ)**; mọi truy cập trong TDZ ném `ReferenceError` thay vì trả về `undefined`.

Điều quan trọng về mặt bộ nhớ: `const` chỉ khóa **ràng buộc định danh** (binding immutability), không khóa nội dung đối tượng trên Heap. Để tạo bất biến thực sự ở tầng runtime, JavaScript cần `Object.freeze()` (nông — shallow) hoặc đóng băng đệ quy; còn ở tầng kiểm tra tĩnh, TypeScript cung cấp `readonly`, `Readonly<T>`, và hậu tố `as const` để thu hẹp kiểu thành giá trị hằng (literal types) kèm cờ bất biến sâu ở compile-time.

```ts
// Binding const không ngăn đột biến Heap; `as const` khóa kiểu tĩnh sâu
const config = {
  host: "127.0.0.1",
  ports: [8080, 8443],
} as const satisfies { readonly host: string; readonly ports: readonly number[] };

// config.ports.push(9000); // Lỗi biên dịch TS: Property 'push' does not exist on readonly [8080, 8443]
Object.freeze(config);      // Khóa thực sự ở runtime (chỉ tầng nông, config.ports vẫn mutable nếu không freeze sâu)

// Block scope & TDZ: tránh bug closure chia sẻ biến lặp như `var`
const callbacks: Array<() => number> = [];
for (let i = 0; i < 3; i++) {
  // Mỗi vòng lặp cấp phát một Lexical Environment binding mới cho `i`
  callbacks.push(() => i);
}
```

Toán tử `satisfies` (TypeScript 4.9+, chuẩn mực ở 5.x) giải quyết bài toán cũ của việc gán kiểu tường minh (`const x: Config = ...`): nó kiểm chứng biểu thức thỏa mãn ràng buộc kiểu mà **không làm mất đi kiểu cụ thể** (narrowed literal type) vừa được suy luận.

## 2. Hệ Kiểu Nguyên thủy, Số học IEEE-754 & Structural Typing

JavaScript chỉ có 7 kiểu nguyên thủy (primitive) bất biến truyền theo giá trị: `undefined`, `null`, `boolean`, `number`, `bigint`, `string`, `symbol`, cùng một kiểu tham chiếu duy nhất là `object` (bao gồm `Function`, `Array`, `TypedArray`, `Map`, `Set`).

- **`number`**: Luôn là số thực dấu phẩy động 64-bit chuẩn IEEE-754 (`double`). Phần định trị (mantissa) có 52 bit ẩn 1 bit dẫn, nên dải số nguyên chính xác tuyệt đối nằm trong đoạn $[-(2^{53} - 1), 2^{53} - 1]$ (`Number.MIN_SAFE_INTEGER` đến `Number.MAX_SAFE_INTEGER`, xấp xỉ $\pm 9 \times 10^{15}$). Vượt ngưỡng này xảy ra sai số làm tròn im lặng (`9007199254740992 === 9007199254740993` trả về `true`).
- **`bigint`**: Số nguyên độ chính xác tùy ý (arbitrary-precision), viết kèm hậu tố `n` (`0xffff_ffff_ffff_ffffn`), không thể trộn lẫn trực tiếp với `number` trong toán tử số học (`1n + 1` ném `TypeError`). Rất quan trọng khi làm việc với ID 64-bit, timestamp nano giây hoặc FFI `int64_t`.
- **Phép toán bit (Bitwise)**: Ép `number` về số nguyên có dấu 32-bit (`ToInt32`) trước khi dịch bit, riêng `>>>` ép sang không dấu 32-bit (`ToUint32`). Do đó `x | 0` từng là mẹo ép kiểu 32-bit cổ điển trong asm.js.

:::concept TypeScript là Structural Type System, không phải Nominal Type System
Khác với Java, C# hay Rust (kiểu danh nghĩa — hai struct cùng trường nhưng khác tên là hai kiểu khác nhau), TypeScript kiểm tra tương thích dựa trên **hình dạng tập thuộc tính** (structural subtyping). Nếu `UserId` và `OrderId` đều là `string`, trình biên dịch cho phép truyền nhầm `OrderId` vào hàm đòi `UserId`. Để mô phỏng kiểu danh nghĩa (nominal / branded types) không tốn chi phí runtime, kỹ sư TypeScript dùng thuộc tính phantom mang khóa `unique symbol` — thứ biến mất hoàn toàn sau biên dịch.
:::

```ts
declare const BrandSymbol: unique symbol;
type Brand<T, Name extends string> = T & { readonly [BrandSymbol]: Name };

type UserId = Brand<string, "UserId">;
type TenantId = Brand<string, "TenantId">;

function asUserId(raw: string): UserId {
  if (!raw.startsWith("usr_")) throw new RangeError(`Invalid UserId: ${raw}`);
  return raw as UserId;
}

function loadProfile(id: UserId): void { /* ... */ }

const uid = asUserId("usr_9f2a");
const tid = "ten_110b" as TenantId;
loadProfile(uid); // Hợp lệ
// loadProfile(tid); // Lỗi biên dịch: Type '"TenantId"' is not assignable to type '"UserId"'
```

Ở tầng hệ kiểu tĩnh, TypeScript còn có hai kiểu biên cực quan trọng: `unknown` (top type an toàn — bắt buộc thu hẹp kiểu trước khi sử dụng, thay thế hoàn toàn `any`) và `never` (bottom type — biểu diễn nhánh không thể đạt tới, hàm luôn ném lỗi, hoặc kiểm tra cạn kiệt trong `switch`).

## 3. Chuỗi UTF-16, TypedArray & Collections Hiện đại

Chuỗi trong JavaScript là chuỗi bất biến các đơn vị mã **UTF-16 (code units)**, không phải Unicode code points hay UTF-8 bytes. Hệ quả trực tiếp: `"🚀".length` bằng `2` (một cặp surrogate pair UTF-16), và `str[0]` trả về nửa surrogate bị hỏng thay vì ký tự hoàn chỉnh. Khi duyệt ký tự Unicode chính xác, phải lặp bằng `for...of` (dựa trên `Symbol.iterator` nhảy theo code point) hoặc dùng `Intl.Segmenter` cho cụm grapheme (như emoji ghép ZWJ hay tiếng Việt có dấu tổ hợp). Khi giao tiếp mạng hoặc tệp nhị phân, luôn mã hóa/giải mã tường minh qua `TextEncoder` / `TextDecoder` sang `Uint8Array`.

Với dữ liệu nhị phân và tính toán mật độ cao, `Array<number>` thông thường có chi phí boxing/tagging lớn và bố cục bộ nhớ có thể thoái hóa. Thay vào đó, ES cung cấp bộ **TypedArray** (`Uint8Array`, `Int32Array`, `Float64Array`, `BigUint64Array`) làm khung nhìn (view) trực tiếp lên vùng nhớ liên tục `ArrayBuffer` hoặc `SharedArrayBuffer`, cùng `DataView` cho đọc/ghi kiểm soát thứ tự byte (endianness: little-endian vs big-endian).

Về cấu trúc tập hợp, JavaScript hiện đại tách bạch rõ:
- `Array`: Danh sách tuần tự đánh chỉ số, có thể thưa (sparse) — điều cần tránh vì làm thoái hóa biểu diễn mảng trong V8.
- `Map` & `Set`: Bảng băm chuẩn bảo toàn thứ tự chèn (insertion order), hỗ trợ khóa là mọi kiểu giá trị (kể cả object reference), tra cứu trung bình $O(1)$ mà không bị ô nhiễm bởi chuỗi prototype như plain object `{}`. Từ ES2025, `Set.prototype` bổ sung sẵn các phép toán tập hợp chuẩn: `union()`, `intersection()`, `difference()`, `symmetricDifference()`, `isSubsetOf()`, `isDisjointFrom()`.
- `WeakMap` & `WeakSet`: Giữ tham chiếu yếu tới khóa (object hoặc non-registered symbol), cho phép Garbage Collector thu hồi mục nhập tự động khi khóa không còn tham chiếu mạnh nơi nào khác — lý tưởng cho metadata cache gắn với vòng đời đối tượng DOM hoặc AST node.

## 4. Luồng Điều khiển, Destructuring & Thu hẹp Kiểu (Narrowing)

JavaScript hiện chưa chuẩn hóa cú pháp `match` (TC39 Pattern Matching vẫn đang tiến hóa ở các giai đoạn đề xuất), nhưng sự kết hợp giữa **Destructuring**, **Nullish Coalescing (`??`)**, **Optional Chaining (`?.`)**, và **Discriminated Unions** của TypeScript tạo nên luồng điều khiển chặt chẽ và có kiểm tra cạn kiệt (exhaustiveness checking) tại thời điểm biên dịch.

Cần phân biệt rạch ròi toán tử `||` và `??`: `||` nhảy sang nhánh phải với mọi giá trị *falsy* (`0`, `""`, `false`, `NaN`, `null`, `undefined`), gây lỗi kinh điển khi giá trị hợp lệ là `0` hoặc chuỗi rỗng. Ngược lại, `??` chỉ kích hoạt với `null` hoặc `undefined`.

```ts
type Frame =
  | { readonly kind: "data"; readonly seq: number; readonly payload: Uint8Array }
  | { readonly kind: "ping"; readonly ts: bigint }
  | { readonly kind: "close"; readonly code: number; readonly reason?: string };

function assertNever(x: never): never {
  throw new Error(`Unhandled discriminant: ${JSON.stringify(x)}`);
}

function handleFrame(frame: Frame): number {
  switch (frame.kind) {
    case "data": {
      const { seq, payload } = frame; // Control-flow narrowing tự xác định đúng nhánh
      return seq + payload.byteLength;
    }
    case "ping":
      return Number(frame.ts & 0xffffn);
    case "close": {
      const reason = frame.reason ?? "normal"; // Không nuốt chuỗi rỗng ""
      return reason.length > 0 ? frame.code : 1000;
    }
    default:
      // Nếu thêm một union member mới vào Frame mà quên case, dòng này báo lỗi biên dịch ngay
      return assertNever(frame);
  }
}
```

## 5. Hàm, Closure, `this` Binding & Generics

Trong JavaScript, hàm là đối tượng hạng nhất (first-class callable object) mang theo một **Closure** — con trỏ tới `LexicalEnvironment` nơi nó được định nghĩa. Điểm khác biệt sống còn giữa `function` truyền thống và **Arrow Function (`=>`)** không chỉ nằm ở độ ngắn gọn:
1. `function` tạo ra binding `this` động quyết định tại thời điểm gọi (call-site: method call, `.call`/`.apply`/`.bind`, hay `new`), kèm biến `arguments` và có thể làm constructor.
2. Arrow function **không có `this` riêng**; nó bắt `this` theo phạm vi từ vựng (lexical `this`) từ hàm bao ngoài, không có `arguments`, không có `prototype`, và ném `TypeError` nếu gọi với `new`. Điều này loại bỏ hoàn toàn hạng lỗi mất ngữ cảnh `this` khi truyền method làm callback.

Ở tầng TypeScript 5.x, Generics kết hợp **ràng buộc `extends`**, **tham số kiểu `const`** (`<const T>` trong TS 5.0+ tự giữ literal type cho đối số mà không bắt người gọi viết `as const`), **Inferred Type Predicates** (TS 5.5+ tự suy luận `x is T` cho các hàm lọc đơn giản trong `.filter()`), và **chú thích phương sai** (`in` cho contravariant, `out` cho covariant) giúp trình kiểm tra kiểu vừa nhanh hơn vừa bắt chính xác lỗi biến đổi kiểu.

```ts
// TS 5.0+ `const` type parameter giữ nguyên tuple literal mà không cần `as const` tại call-site
function createRouter<const Routes extends readonly string[]>(routes: Routes) {
  type Route = Routes[number];
  const table = new Map<Route, () => void>();
  return {
    register(path: Route, handler: () => void) {
      table.set(path, handler);
    },
    dispatch(path: Route): boolean {
      const fn = table.get(path);
      if (!fn) return false;
      fn();
      return true;
    },
  };
}

const router = createRouter(["/health", "/metrics", "/v1/query"]);
router.register("/metrics", () => {});
// router.register("/unknown", () => {}); // Lỗi biên dịch ngay lập tức

// TS 5.5+: Inferred Type Predicate — không cần viết tay `(x): x is string => ...`
const rawInputs: Array<string | null | undefined> = ["alpha", null, "beta"];
const validStrings: string[] = rawInputs.filter((v) => v != null);
```

Cú pháp cốt lõi của Modern JS/TS vì vậy mang tính hai mặt rõ rệt: gọn gàng và biểu đạt cao nhờ cấu trúc bậc cao (destructuring, arrow closure, structural generics), nhưng ẩn bên dưới là hai lớp ngữ nghĩa tách biệt hoàn toàn — tập hợp quy tắc kiểm chứng tĩnh bị xóa bỏ trước khi chạy, và mô hình đối tượng động sẽ quyết định chi phí thực thi thực sự ở các chương sau.
