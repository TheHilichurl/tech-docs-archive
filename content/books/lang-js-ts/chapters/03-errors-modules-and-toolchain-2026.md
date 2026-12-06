# Chương 3: Xử lý Lỗi, Hệ thống Module & Build Toolchain (2026)

Nếu cú pháp cốt lõi của JavaScript tiến hóa tương đối ổn định qua tiêu chuẩn hàng năm của TC39, thì ba mảng **xử lý lỗi**, **hệ thống module** và **chuỗi công cụ biên dịch/đóng gói (build toolchain)** lại là nơi chứng kiến cuộc tái cấu trúc khốc liệt nhất trong giai đoạn 2022–2026. Kỹ sư làm việc với hệ sinh thái JS/TS buộc phải hiểu tường tận ranh giới giữa lỗi đồng bộ/bất đồng bộ, cuộc chuyển giao kéo dài hàng thập kỷ từ CommonJS sang ESM, và làn sóng thay thế công cụ viết bằng JS sang Rust/Go.

## 1. Mô hình Xử lý Lỗi: Exception, `Error.cause` & Result Pattern

JavaScript sử dụng cơ chế **ngoại lệ không kiểm tra (unchecked exceptions)** thông qua `throw` / `try...catch...finally` cho mã đồng bộ, và **Promise rejection** cho mã bất đồng bộ. Điểm nguy hiểm đặc thù của JS là bạn có thể `throw` *bất kỳ giá trị nào* (chuỗi, số, `null`, plain object), không nhất thiết phải là thực thể kế thừa `Error`. Vì vậy, từ TypeScript 4.4+ với cờ `useUnknownInCatchVariables` (bật mặc định trong `strict: true`), biến `err` trong `catch (err)` mang kiểu `unknown`, ép lập trình viên kiểm tra trước khi truy cập `.message`.

Từ ES2025, `Error.isError(value)` giải quyết triệt để lỗ hổng của `value instanceof Error` (vốn trả về `false` sai lệch khi đối tượng lỗi được tạo từ một Realm/iframe hoặc `vm.Context` khác). Để bảo toàn chuỗi nguyên nhân khi bọc lỗi qua nhiều tầng kiến trúc mà không làm mất stack trace gốc, chuẩn ES2022+ cung cấp **`new Error(msg, { cause: err })`** cùng **`AggregateError`** để gom nhiều lỗi song song (như từ `Promise.any()`).

Tuy nhiên, trong mã nghiệp vụ quan trọng (tài chính, parser, RPC), ngoại lệ khiến chữ ký hàm che giấu khả năng thất bại — vì TypeScript không hỗ trợ checked exceptions (`throws IOError`). Idiom ngày càng phổ biến năm 2026 là **Discriminated Union Result Pattern** cho lỗi dự kiến (domain errors), chỉ dùng `throw` cho lỗi bất khả kháng hoặc vi phạm bất biến (bugs/panics):

```ts
export type Result<T, E extends { readonly code: string }> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

type ParseError =
  | { readonly code: "INVALID_JSON"; readonly cause: unknown }
  | { readonly code: "SCHEMA_MISMATCH"; readonly field: string };

export function parseConfig(raw: string): Result<{ timeoutMs: number }, ParseError> {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    return { ok: false, error: { code: "INVALID_JSON", cause: err } };
  }

  if (typeof data !== "object" || data === null || typeof (data as Record<string, unknown>).timeoutMs !== "number") {
    return { ok: false, error: { code: "SCHEMA_MISMATCH", field: "timeoutMs" } };
  }
  return { ok: true, value: { timeoutMs: (data as { timeoutMs: number }).timeoutMs } };
}

// Bọc ranh giới lỗi bất đồng bộ có giữ cause và kiểm tra đa-Realm bằng ES2025 Error.isError
export async function fetchWithContext(url: string): Promise<Response> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`, { cause: { url, status: res.status } });
    return res;
  } catch (err) {
    const wrapped = Error.isError(err) ? err : new Error(String(err));
    throw new Error(`Upstream request failed: ${url}`, { cause: wrapped });
  }
}
```

Một lưu ý sống còn ở tầng runtime: một Promise bị reject mà không có `.catch()` gắn trong cùng vòng lặp microtask sẽ phát sự kiện `unhandledRejection` (trong Node.js hiện đại hành vi mặc định là **làm sập tiến trình** với exit code khác 0, nhằm ngăn rò rỉ trạng thái hỏng im lặng).

## 2. Hệ thống Module: Cuộc Xung đột ESM vs CommonJS & Resolution 2026

Sự phân mảnh lớn nhất của hệ sinh thái JavaScript bắt nguồn từ việc ngôn ngữ ra đời mà không có hệ thống module trong 20 năm đầu. Node.js tiên phong tạo ra **CommonJS (CJS)** (`require()` đồng bộ, `module.exports` là đối tượng khả biến được sao chép theo giá trị), trước khi TC39 chuẩn hóa **ECMAScript Modules (ESM)** (`import`/`export` tĩnh, phân tích đồ thị phụ thuộc bất đồng bộ trước khi chạy, hỗ trợ **live read-only bindings**, **top-level `await`**, và **tree-shaking** chính xác).

| Thuộc tính | CommonJS (CJS) | ECMAScript Modules (ESM) |
|---|---|---|
| Thời điểm nạp | Động lúc thực thi (`require()` đặt được trong `if`) | Tĩnh ở pha phân tích & liên kết trước khi thực thi |
| Ngữ nghĩa export | Sao chép giá trị (copy-by-value) của thuộc tính export | **Live bindings** (tham chiếu trực tiếp chỉ đọc tới biến nguồn) |
| Chu kỳ phụ thuộc | Trả về đối tượng `exports` chưa khởi tạo xong | Liên kết hoisting định danh; truy cập sớm dính TDZ |
| Tree-shaking | Khó, phụ thuộc heuristic của bundler | Tĩnh, loại bỏ dead code chính xác theo đồ thị AST |
| Khai báo mở rộng | Cho phép bỏ đuôi `.js`, hỗ trợ `index.js` ngầm | Bắt buộc đường dẫn tường minh (hoặc `exports` map) |

Cơ chế kiểm soát khả năng hiển thị (visibility) cấp package trong chuẩn hiện đại nằm ở trường **`"exports"`** trong `package.json`. Một khi `"exports"` được khai báo, mọi đường dẫn con không có mặt trong danh sách đều bị runtime **chặn truy cập cứng** (`ERR_PACKAGE_PATH_NOT_EXPORTED`), ngăn người dùng đào sâu vào thư mục nội bộ `pkg/dist/internal/...`. Ngoài ra, trường `"imports"` với tiền tố `#` (`import { db } from "#internal/db"`) thay thế cho các cấu hình path alias mong manh của bundler.

```json
{
  "name": "@acme/telemetry-sdk",
  "version": "2.4.0",
  "type": "module",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js",
      "default": "./dist/index.js"
    },
    "./edge": {
      "types": "./dist/edge.d.ts",
      "workerd": "./dist/edge.js",
      "import": "./dist/edge.js"
    }
  },
  "imports": {
    "#crypto": {
      "node": "./src/crypto-node.ts",
      "default": "./src/crypto-web.ts"
    }
  }
}
```

Từ ES2025, **Import Attributes** (`import pkg from "./package.json" with { type: "json" };`) chính thức chuẩn hóa việc nạp tài nguyên phi-JS an toàn (tránh tấn công MIME confusion khi server trả mã JS giả dạng JSON).

## 3. Thực thi TypeScript Trực tiếp & Cờ `erasableSyntaxOnly`

Một bước ngoặt lớn của giai đoạn 2025–2026 là sự hội tụ giữa các runtime để **chạy trực tiếp tệp `.ts` mà không cần bước biên dịch trước**: Deno hỗ trợ từ đầu, Bun tích hợp transpiler Zig siêu nhanh, và **Node.js (22.6+ thử nghiệm, bật mặc định từ 23.6+ và ổn định trong nhánh 24 LTS)** hỗ trợ **Native Type Stripping** — xóa sạch chú thích kiểu thành khoảng trắng (giữ nguyên số dòng nên không cần source map!) bằng bộ phân tích Amaro/SWC nhúng sẵn.

Tuy nhiên, native type stripping của Node.js chỉ xóa kiểu chứ **không sinh mã chuyển đổi** cho các cú pháp TypeScript có phát sinh mã runtime như `enum`, `namespace` chứa giá trị, hay parameter properties (`constructor(public x: number)`). Để đồng bộ với thực tế này, **TypeScript 5.8** bổ sung cờ **`"erasableSyntaxOnly": true`** trong `tsconfig.json`, cấm ngay tại thời điểm viết code mọi cú pháp TS không thể xóa thuần túy, đồng thời chuẩn hóa `"moduleResolution": "bundler"` (cho dự án đóng gói) và `"nodenext"` (cho thư viện/CLI chạy trực tiếp trên Node).

```json
{
  "compilerOptions": {
    "target": "ES2024",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "verbatimModuleSyntax": true,
    "isolatedDeclarations": true,
    "erasableSyntaxOnly": true,
    "noEmit": true
  }
}
```

Cờ **`noUncheckedIndexedAccess`** là lá chắn thực chiến quan trọng nhất thường bị bỏ sót: nó buộc `arr[i]` và `record[key]` có kiểu `T | undefined`, bịt lỗ hổng `undefined` ngoài biên mảng vốn là nguồn lỗi runtime phổ biến nhất trong ứng dụng TypeScript. Cờ **`isolatedDeclarations`** (TS 5.5+) yêu cầu các hàm/biến `export` phải có chú thích kiểu tường minh để các công cụ đa luồng (như Oxc hay tsgo) có thể sinh tệp `.d.ts` song song mà không cần chạy toàn bộ bộ suy luận kiểu của `tsc`.

:::modern2026 Chuỗi công cụ JS/TS 2026: Đại di cư sang Native (Rust/Go) & `require(esm)` | status=evolved
Giai đoạn 2025–2026 đánh dấu sự chấm dứt kỷ nguyên toolchain viết bằng JavaScript đơn luồng (Webpack, Babel, ESLint bản cũ, `tsc` chậm trên monorepo lớn):
1. **TypeScript Native Port (`tsgo` / Project Corsa)**: Microsoft viết lại trình biên dịch và language server TypeScript bằng **Go** (định hướng TypeScript 7), giúp tốc độ kiểm tra kiểu và tải dự án lớn nhanh hơn ~10 lần so với `tsc` viết trên JS/Node.
2. **Vite + Rolldown & Oxc**: Thay vì tách đôi `esbuild` (dev) và `Rollup` (build production) gây sai lệch hành vi giữa môi trường phát triển và sản phẩm, hệ sinh thái Vite hợp nhất sang **Rolldown** (bundler viết bằng Rust tương thích API Rollup) đặt trên lõi parser/transformer/minifier **Oxc**.
3. **Linting & Formatting hợp nhất**: **Biome** (Rust) và **Oxlint** thay thế tổ hợp ESLint + Prettier vốn tốn hàng chục giây trên CI, đạt tốc độ dưới một giây cho hàng nghìn tệp.
4. **Cởi trói Dual-Package Hazard**: Node.js 22.12+ và 24 LTS bật mặc định **`require(esm)`**, cho phép mã CommonJS gọi `require()` nạp trực tiếp các gói ESM đồng bộ (không dùng top-level `await`), giúp tác giả thư viện cuối cùng có thể xuất bản **ESM-only** mà không phá vỡ người dùng CJS cũ.
5. **Quản lý gói & Kiểm thử**: **pnpm** (content-addressable store liên kết cứng chống phantom dependencies) và **Bun** chiếm lĩnh quản lý phụ thuộc; **Vitest** và trình chạy tích hợp `node --test` thay thế phần lớn Jest vốn vật lộn với ESM.
:::

Bức tranh toolchain năm 2026 vì vậy rất rõ nét: phần nặng nề nhất về CPU (parse, lint, format, bundle, type-check) đã dịch chuyển sang mã gốc Rust/Go đa luồng, trong khi cấu hình TypeScript dịch chuyển về tập con thuần xóa kiểu (`erasableSyntaxOnly` + `verbatimModuleSyntax`) để hòa hợp tuyệt đối với tiêu chuẩn ECMAScript.
