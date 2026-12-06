# Chương 2: Cú pháp Đặc trưng & Idioms Độc bản

Điều khiến tổ hợp Modern JavaScript và TypeScript khác biệt sâu sắc so với Java, Go hay Rust không nằm ở vòng lặp hay biểu thức điều kiện, mà ở hai trụ cột song hành: **mô hình kế thừa nguyên mẫu (prototype delegation) kết hợp lập trình bất đồng bộ/tạo sinh nguyên bản** ở runtime JavaScript, và **hệ thống lập trình ở tầng kiểu (Type-Level Programming)** gần đạt Turing-complete của TypeScript 5.x. Chương này giải phẫu trực diện các idioms đặc trưng nhất định hình kiến trúc phần mềm JS/TS năm 2026.

## 1. Type-Level Programming: Conditional, Mapped & Template Literal Types

Trong TypeScript, kiểu không chỉ là nhãn gắn lên biến; chúng là **hàm số trên tập hợp kiểu** chạy ngay trong trình kiểm tra kiểu (type checker). Bốn viên gạch nền tảng gồm:

1. **Conditional Types (`T extends U ? X : Y`)**: Phân nhánh logic trên kiểu. Khi `T` là một naked type parameter nhận vào một union (`A | B`), conditional type tự động **phân phối** (distributive) qua từng thành phần của union thành `(A extends U ? X : Y) | (B extends U ? X : Y)`. Để tắt tính phân phối, ta bọc tuple: `[T] extends [U] ? X : Y`.
2. **Từ khóa `infer`**: Khai báo biến kiểu cục bộ để bóc tách thành phần bên trong nhánh `extends` (ví dụ trích xuất kiểu trả về của Promise, phần tử đầu tiên của tuple, hoặc tham số URL từ chuỗi đường dẫn).
3. **Mapped Types (`{ [K in keyof T as NewKey]: ... }`)**: Biến đổi toàn bộ cấu trúc đối tượng, có thể thêm/gỡ modifier (`-readonly`, `-?`) và ánh xạ lại khóa bằng mệnh đề `as` (Key Remapping). Nếu mệnh đề `as` trả về `never`, thuộc tính đó bị loại bỏ khỏi kiểu kết quả.
4. **Template Literal Types**: Ghép và phân tích cú pháp chuỗi ngay ở tầng kiểu tĩnh (ví dụ kiểm tra route HTTP `/users/:id/posts/:postId`, tên sự kiện `onClick`, hoặc câu truy vấn CSS/SQL có kiểu).

```ts
// 1. Phân tích tham số động từ chuỗi URL ngay tại thời điểm biên dịch
type ExtractRouteParams<Path extends string> =
  Path extends `${string}:${infer Param}/${infer Rest}`
    ? { [K in Param | keyof ExtractRouteParams<Rest>]: string }
    : Path extends `${string}:${infer Param}`
      ? { [K in Param]: string }
      : Record<never, never>;

// Kết quả suy luận: { orgId: string; repoId: string }
type RepoParams = ExtractRouteParams<"/api/v2/:orgId/repos/:repoId">;

// 2. Mapped Type với Key Remapping & lọc kiểu bằng `as ... ? ... : never`
type EventHandlers<Events extends Record<string, unknown>> = {
  [K in keyof Events as K extends string ? `on${Capitalize<K>}` : never]: (
    payload: Events[K]
  ) => void;
};

type SocketEvents = { connect: { latencyMs: number }; data: Uint8Array; close: number };
type SocketListenerMap = EventHandlers<SocketEvents>;
// -> { onConnect: (p: { latencyMs: number }) => void; onData: (p: Uint8Array) => void; onClose: (p: number) => void }
```

Sức mạnh này cho phép các thư viện hiện đại (tRPC, Hono, Drizzle ORM, Elysia, Prisma) suy luận hợp đồng kiểu end-to-end từ schema cơ sở dữ liệu xuyên qua HTTP API tới tận React component mà **không cần bước sinh mã (codegen)** truyền thống. Tuy nhiên, đệ quy template literal quá sâu sẽ đẩy độ phức tạp bộ kiểm tra kiểu lên cấp số nhân và đụng giới hạn độ sâu khởi tạo (`TS2589: Type instantiation is excessively deep and possibly infinite`).

## 2. Prototype Chain, Private Fields (`#`) & Metaprogramming với `Proxy`

Cú pháp `class` trong JavaScript là lớp bọc cấu trúc chuẩn hóa trên **chuỗi nguyên mẫu (Prototype Chain)**, không phải mô hình lớp tĩnh cố định như C++. Khi truy cập `obj.method`, động cơ tìm trong thuộc tính riêng (own properties) của `obj`, rồi lần theo con trỏ nội bộ `[[Prototype]]` (`Object.getPrototypeOf(obj)`) lên `Class.prototype`, tiếp tục tới `Object.prototype`, cuối cùng dừng ở `null`.

Khác với từ khóa `private` của TypeScript (chỉ tồn tại lúc biên dịch và hoàn toàn có thể đọc ở runtime bằng `(obj as any).secret`), **ECMAScript Private Fields (`#slot`)** là cơ chế đóng gói cứng ở tầng ngôn ngữ. Engine lưu trữ trường `#` như các *private brand slot* tách biệt khỏi chuỗi prototype và không xuất hiện trong `Object.keys()`, `Reflect.ownKeys()` hay `JSON.stringify()`.

Bên cạnh đó, **`Proxy` và `Reflect`** mở ra khả năng metaprogramming ở tầng thao tác đối tượng cơ bản (internal methods `[[Get]]`, `[[Set]]`, `[[Has]]`, `[[Apply]]`). Đây chính là nền tảng kỹ thuật của hệ thống phản ứng hạt mịn (fine-grained reactivity) trong Vue 3, MobX hay Immer (copy-on-write immutable state).

```ts
// Hard private fields (#) kết hợp Proxy tạo Reactive Store có kiểm soát
class SecretVault {
  #keyMaterial: Uint8Array;
  constructor(seed: Uint8Array) {
    this.#keyMaterial = seed.slice(); // Copy phòng thủ
  }
  fingerprint(): number {
    return this.#keyMaterial.reduce((acc, b) => (acc * 31 + b) >>> 0, 17);
  }
}

function observe<T extends object>(target: T, onWrite: (prop: PropertyKey, value: unknown) => void): T {
  return new Proxy(target, {
    set(obj, prop, value, receiver) {
      const ok = Reflect.set(obj, prop, value, receiver);
      if (ok) onWrite(prop, value);
      return ok;
    },
  });
}

// Lưu ý bẫy kinh điển: bọc Proxy quanh object có #private field cần bind receiver đúng target
const state = observe({ retries: 0, active: true }, (k, v) => {
  /* kích hoạt hiệu ứng phụ */
  void k; void v;
});
state.retries = 3;
```

:::concept Bẫy `Proxy` gặp Private Fields (`#`)
Vì trường `#slot` kiểm tra *brand* gắn chặt với tham chiếu đối tượng gốc (`this`), khi một đối tượng chứa `#field` bị bọc bởi `Proxy`, việc gọi `proxy.method()` truyền `this = proxy` thay vì `target`, dẫn tới `TypeError: Cannot read private member #... from an object whose class did not declare it`. Muốn tương thích, trap `get` của `Proxy` phải phát hiện thuộc tính là hàm và `.bind(target)` trước khi trả về — đánh đổi bằng chi phí cấp phát closure trên mỗi lần truy cập phương thức.
:::

## 3. Iterators, Generators, Async Iterators & ES2025 Iterator Helpers

Giao thức lặp (**Iteration Protocol**) dựa trên `Symbol.iterator` và `Symbol.asyncIterator` là xương sống của luồng dữ liệu lười (lazy pipelines) trong JavaScript. Khác với chuỗi gọi `array.map(...).filter(...).slice(...)` vốn cấp phát một mảng trung gian mới ở **mỗi bước** (gây áp lực lớn lên Garbage Collector khi xử lý hàng trăm nghìn phần tử), Generator (`function*`) và bộ **ES2025 Iterator Helpers** thực thi theo mô hình kéo lười (pull-based lazy evaluation) với bộ nhớ $O(1)$.

Từ ES2025, `Iterator.prototype` tích hợp trực tiếp `.map()`, `.filter()`, `.take()`, `.drop()`, `.flatMap()`, `.reduce()`, `.toArray()`, cùng `Iterator.from()` để nâng cấp mọi đối tượng tuân thủ giao thức lặp. Kết hợp với `async function*` và `for await...of`, ta xây dựng được luồng xử lý backpressure tự nhiên cho stream mạng, phân trang cursor DB, hoặc đọc tệp NDJSON dung lượng nhiều gigabyte.

```ts
// ES2025 Iterator Helpers: pipeline lười O(1) bộ nhớ, không cấp phát mảng trung gian
function* fibonacci(): Generator<bigint, void, unknown> {
  let a = 0n, b = 1n;
  while (true) {
    yield a;
    [a, b] = [b, a + b];
  }
}

const firstFiveEvenLargeFibs = fibonacci()
  .filter((n) => (n & 1n) === 0n && n > 1000n)
  .map((n) => n.toString(16))
  .take(5)
  .toArray(); // Chỉ tính đúng số bước cần thiết rồi tự động đóng generator

// Async Generator xử lý stream có backpressure tự nhiên
async function* readNdjsonLines(stream: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line.trim()) yield JSON.parse(line);
      }
    }
    if (buffer.trim()) yield JSON.parse(buffer);
  } finally {
    reader.releaseLock();
  }
}
```

## 4. Explicit Resource Management (`using` / `await using`) & `Temporal` (ES2025/2026)

Trong nhiều thập kỷ, JavaScript thiếu cơ chế RAII xác định như `defer` (Go), `with` (Python) hay `Drop` (Rust), buộc lập trình viên lồng ghép `try { ... } finally { ... }` dày đặc để giải phóng file descriptor, database transaction, hoặc lock. Đề xuất **Explicit Resource Management** (đã được hỗ trợ rộng rãi trong TypeScript 5.2+, V8/Chrome, Node 24+, Deno, Bun) bổ sung hai từ khóa khai báo `using` và `await using` gắn với `Symbol.dispose` và `Symbol.asyncDispose`.

Khi luồng thực thi rời khỏi khối phạm vi (dù kết thúc bình thường hay ném ngoại lệ), runtime tự động gọi hàm dọn dẹp theo thứ tự **LIFO (Last-In, First-Out)**. Nếu cả thân khối lẫn quá trình dọn dẹp đều ném lỗi, các ngoại lệ không bị nuốt mất mà được gói trong `SuppressedError`, bảo toàn toàn bộ vết lỗi.

```ts
class DbTransaction implements AsyncDisposable {
  #committed = false;
  constructor(private readonly id: string) {}

  async commit(): Promise<void> {
    this.#committed = true;
  }

  async [Symbol.asyncDispose](): Promise<void> {
    if (!this.#committed) {
      // Tự động rollback nếu thoát khối sớm hoặc có exception
      await Promise.resolve(`ROLLBACK ${this.id}`);
    }
  }
}

async function transferFunds(txId: string) {
  await using tx = new DbTransaction(txId);
  // Nếu bước ghi sổ ném lỗi, tx[Symbol.asyncDispose]() chắc chắn chạy trước khi hàm thoát
  await tx.commit();
}
```

Song hành với đó, hai bổ sung quan trọng khác định hình idiom 2025–2026 là **`Promise.withResolvers()`** (tạo bộ `{ promise, resolve, reject }` mà không cần hack biến ngoài constructor `new Promise`), **`Promise.try()`** (chuẩn hóa việc gói hàm có thể ném lỗi đồng bộ hoặc trả về Promise vào cùng một chuỗi rejection), và **`Temporal` API** — hệ thống thời gian bất biến, tách biệt rạch ròi giữa `Temporal.Instant` (mốc tuyệt đối UTC), `Temporal.PlainDateTime` (lịch địa phương không múi giờ), và `Temporal.ZonedDateTime` (múi giờ IANA chuẩn xác), thay thế dần đối tượng `Date` đầy lỗi thiết kế từ năm 1995.

## 5. Type Erasure & Xác thực Hợp đồng tại Biên giới Runtime

Idiom kiến trúc quan trọng nhất khi viết TypeScript thực chiến lại nằm ở nhận thức về **giới hạn của chính TypeScript**: mọi annotation kiểu, `interface`, `type`, `readonly`, và generic đều bị **xóa sạch (Type Erasure)** thành JavaScript thuần trước khi chạy. Một hàm nhận `(body: UserPayload)` hoàn toàn không sinh ra bất kỳ câu lệnh kiểm tra kiểu nào tại runtime khi `JSON.parse()` đọc dữ liệu từ socket hay HTTP request.

Do đó, idiom chuẩn năm 2026 là **Schema-First Validation tại I/O Boundary** (dùng các thư viện nhẹ theo chuẩn **Standard Schema** như Zod, Valibot, ArkType hoặc TypeBox): định nghĩa một nguồn chân lý duy nhất (Single Source of Truth) vừa kiểm chứng dữ liệu thô ở runtime, vừa suy luận tự động kiểu TypeScript tĩnh (`z.infer<typeof Schema>`) cho phần lõi ứng dụng bên trong. Khi dữ liệu đã vượt qua lớp xác thực biên giới, phần nghiệp vụ nội bộ được hưởng trọn vẹn tốc độ zero-overhead của mã JavaScript đã xóa kiểu mà vẫn giữ an toàn kiểu chặt chẽ.
