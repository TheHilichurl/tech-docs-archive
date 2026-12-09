# Chương 0: Cẩm nang Cú pháp Thực tế JavaScript & TypeScript — Từ Số 0 đến Tự viết Chương trình

Khi đọc tài liệu kỹ thuật, bạn sẽ thấy **JavaScript (JS — ES2025/2026)** và **TypeScript (TS — 5.x)** luôn song hành: **JavaScript** là ngôn ngữ thực thi chạy trực tiếp trên trình duyệt và server (Node.js, Deno, Bun), còn **TypeScript** là lớp kiểm tra kiểu tĩnh đặt trên JS. Mọi câu lệnh thực thi của hai ngôn ngữ đều giống nhau; TS chỉ bổ sung nhãn kiểu (như `: string`, `: number`) để bắt lỗi gõ nhầm *trước khi* chạy, rồi gỡ bỏ nhãn kiểu đó khi thực thi như JS thuần.

Chương 0 giúp bạn hiểu rõ từng dấu câu, từ khóa và tự viết được chương trình chạy ngay, trước khi đào sâu cơ chế engine ở Chương 1–6.

---

## 1. Cấu trúc Chương trình Tối thiểu, Comment & Nhập/Xuất (I/O)

Khác với Java hay C/C++, JS và TS **không bắt buộc** bọc mã trong hàm `main()` hay `class`: bạn viết lệnh ngay từ dòng đầu tệp `.js` hoặc `.ts` và máy chạy tuần tự từ trên xuống dưới.

- **Chạy JavaScript (`.js` / `.mjs`)**: cài Node.js (22 LTS hoặc 24 LTS trở lên), mở terminal và chạy `node ten-file.mjs`.
- **Chạy TypeScript (`.ts`)**: Node.js 22.18+ / 24+ chạy thẳng cú pháp TS cơ bản bằng `node ten-file.ts`. Với dự án đầy đủ tính năng TS, dùng `npx tsx ten-file.ts`, `bun ten-file.ts`, `deno run ten-file.ts`, hoặc biên dịch bằng `npx tsc`.

```bash
node hello.mjs        # Chạy JavaScript ES Module
node hello.ts         # Chạy TypeScript trực tiếp (Node 22.18+ / 24+)
npx tsx hello.ts      # Hoặc chạy qua công cụ tsx
```

Chương trình dưới đây minh họa comment, đọc dữ liệu từ bàn phím và in chuỗi có định dạng:

```js
// Lưu tệp tên hello.mjs | Chạy: node hello.mjs

// Hai dấu gạch chéo `//` tạo comment một dòng (bị bỏ qua khi chạy)
/*
   Khối comment nhiều dòng bắt đầu bằng gạch chéo-sao và kết thúc bằng sao-gạch chéo.
   Không được lồng hai khối comment nhiều dòng vào nhau.
*/

// `import` nạp công cụ đọc/ghi bàn phím từ thư viện chuẩn của Node.js
import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

console.log("Xin chào từ JavaScript!"); // In văn bản ra màn hình

// Ngoặc nhọn `{ input, output }` gom hai biến thành một đối tượng cấu hình
const rl = readline.createInterface({ input, output });

// `await` tạm dừng tại dòng này để chờ người dùng gõ xong và nhấn Enter
const userName = await rl.question("Tên bạn là gì? ");
const birthYearText = await rl.question("Bạn sinh năm nào? ");
rl.close(); // Đóng luồng nhập để chương trình thoát sạch

const age = 2026 - Number(birthYearText); // Đổi chuỗi sang số để tính toán

// Backtick (`...`) tạo chuỗi mẫu, nhúng biến hoặc phép tính qua `${...}`
console.log(`Chào ${userName.trim()}, năm 2026 bạn khoảng ${age} tuổi.`);
```

**Giải thích nhanh ký hiệu:** `//` chú thích 1 dòng và `/* ... */` chú thích nhiều dòng; `;` kết thúc một câu lệnh (nên giữ để tránh lỗi tách dòng); `(...)` truyền tham số vào hàm; `{ ... }` bọc khối lệnh hoặc đối tượng. Trên **TypeScript**, mã trên chạy y hệt với đuôi `.ts` (có thể thêm nhãn kiểu như `const age: number = ...`). Trên trình duyệt web, thay `readline` bằng hàm `prompt("Tên bạn là gì?")`.

---

## 2. Biến, Hằng số & Các Kiểu Dữ liệu Nền tảng

JS và TS dùng hai từ khóa khai báo biến chính:
- **`const`**: tên biến gắn cố định với giá trị ban đầu, **không gán lại** được. Hãy dùng `const` làm mặc định.
- **`let`**: dùng khi biến **cần gán lại giá trị mới** (bộ đếm, tổng tích lũy, trạng thái thay đổi).
- *(Tránh `var`)*: từ khóa cũ trước 2015 dễ gây lỗi phạm vi ngoài ý muốn.

**Khác biệt JS vs TS:** Trong JS, cùng một biến `let` có thể đổi từ số sang chuỗi lúc chạy; trong TS, bạn gắn kiểu sau dấu hai chấm `: TenKieu` (hoặc để TS tự suy luận kiểu) để cấm gán sai kiểu ngay lúc viết mã.

**Các kiểu nguyên thủy nền tảng:**
1. **`number`**: dùng chung cho **cả số nguyên và số thực** (`42`, `3.14`).
2. **`bigint`**: số nguyên cực lớn vượt ngưỡng 9 triệu tỷ, có hậu tố `n` (`9007199254740995n`).
3. **`boolean`**: logic `true` hoặc `false`.
4. **`string`**: chuỗi văn bản trong `'...'`, `"..."` hoặc `` `...` ``.
5. **`null` & `undefined`**: `undefined` là chưa từng được gán; `null` là chủ động đặt giá trị rỗng. Trong TS, biến có thể rỗng viết kiểu hợp nhất bằng dấu `|`, ví dụ `string | null`.

```ts
// Lưu tệp: variables.ts | Chạy: node variables.ts
const storeName: string = "Kho Mini"; // Chỉ định kiểu tường minh `: string`
let itemCount = 5;                    // TS tự suy luận kiểu `number`
itemCount = 8;                        // Hợp lệ vì dùng `let`

const unitPrice: number = 19.5;
const bigOrderId: bigint = 9007199254740995n;
const isReady: boolean = true;
let note: string | null = null;       // Cho phép `string` hoặc `null`
let pendingReason: string | undefined;

// Chuyển đổi kiểu tường minh (Explicit Conversion)
const qty = Number("42");                      // -> 42
const badNum = Number("abc");                  // -> NaN (Not a Number)
const safeNum = Number.isNaN(badNum) ? 0 : badNum; // Kiểm tra NaN an toàn
const widthPx = Number.parseInt("120px", 10);  // -> 120 (hệ thập phân 10)
const ratio = Number.parseFloat("3.14kg");     // -> 3.14
const priceText = String(unitPrice);           // -> "19.5"
const hasStock = Boolean(itemCount);           // -> true (0, "", null, undefined là false)

console.log(typeof storeName, typeof unitPrice, typeof bigOrderId);
console.log({ storeName, itemCount, note, pendingReason, qty, safeNum, widthPx, ratio, priceText, hasStock });
```

Ở JavaScript thuần (`.js`), chỉ cần bỏ các phần `: string`, `: number`, `: bigint`, `: boolean`, `: string | null`, `: string | undefined` là chạy tương đương.

---

## 3. Toán tử, Rẽ nhánh Điều kiện & Vòng lặp

- **Số học & Gán**: `+`, `-`, `*`, `/` (chia thực: `5 / 2 === 2.5`; lấy phần nguyên dùng `Math.trunc(5 / 2)`), `%` (dư), `**` (lũy thừa), cùng `=`, `+=`, `-=`, `++`, `--`.
- **So sánh**: luôn dùng **`===` và `!==`** (so sánh cả giá trị lẫn kiểu); tránh `==` vì tự ép kiểu ngầm (`0 == ""` lại là `true`).
- **Logic & An toàn rỗng**: `&&` (VÀ), `||` (HOẶC), `!` (PHỦ ĐỊNH). Dùng **`??`** (Nullish Coalescing) để lấy giá trị mặc định chỉ khi vế trái là `null` hoặc `undefined` (giữ nguyên số `0` hay `""` hợp lệ); dùng **`?.`** (`user?.address?.city`) để đọc thuộc tính lồng nhau không sợ crash khi rỗng.
- **Chọn cấu trúc điều khiển**:
  - `if / else if / else`: điều kiện khoảng (`score >= 80`) hoặc kết hợp nhiều biến.
  - `switch / case`: so sánh một biến với các giá trị rời rạc cố định (luôn đặt `break;` cuối mỗi `case`).
  - `for (const x of list)`: **ưu tiên hàng đầu** khi duyệt phần tử mảng hoặc chuỗi.
  - `for (let i = 0; i < n; i++)`: dùng khi cần chỉ số `i` hoặc lặp số lần cố định.
  - `while` / `do...while`: dùng khi lặp đến khi thỏa điều kiện dừng; `break` thoát hẳn vòng lặp, `continue` bỏ qua lượt hiện tại.

```js
// Lưu tệp: control-flow.js | Chạy: node control-flow.js
const scores = [95, 72, -1, 88, 40];
const rawBonus = 0;
const bonus = rawBonus ?? 10; // `??` giữ nguyên `0` hợp lệ (khác với `||` ra 10)

for (const score of scores) {
  if (score < 0) {
    console.log("Bỏ qua điểm âm:", score);
    continue; // Sang phần tử kế tiếp
  }
  let rank;
  if (score >= 90) rank = "Xuất sắc";
  else if (score >= 70) rank = "Đạt";
  else rank = "Cần cố gắng";
  console.log(`Điểm ${score + bonus} -> ${rank}`);
}

const role = "editor";
switch (role) {
  case "admin":
    console.log("Toàn quyền");
    break;
  case "editor":
    console.log("Tạo và sửa bài");
    break;
  default:
    console.log("Chỉ xem");
}

for (let i = 1; i <= 2; i++) console.log(`Bước ${i}`);

let attempts = 0;
while (attempts < 5) {
  attempts++;
  if (attempts === 2) break; // Thoát vòng lặp khi đạt 2
}
console.log("Dừng ở lần thử:", attempts);
```

:::tip Những lỗi người mới rất hay mắc & cách khắc phục
1. **Dùng `==` thay vì `===`**: `0 == ""` hay `"5" == 5` đều trả về `true`. Hãy luôn dùng `===` và `!==`.
2. **Hiểu nhầm `const` với object**: `const u = { name: "An" };` cấm gán lại `u = ...`, nhưng vẫn sửa được `u.name = "Bình"`. Dùng `readonly` trong TS nếu muốn khóa thuộc tính.
3. **Quên `return` ở Arrow Function có `{ }`**: `(x) => { x * 2 }` trả về `undefined`; hãy viết `(x) => x * 2` hoặc `(x) => { return x * 2; }`.
4. **So sánh `x === NaN`**: Luôn trả về `false`! Phải kiểm tra bằng `Number.isNaN(x)` hoặc `Number.isFinite(x)`.
5. **Quên `await` trước hàm bất đồng bộ**: Sẽ nhận `[object Promise]` thay vì giá trị thật.
:::

---

## 4. Định nghĩa Hàm (Function/Procedure) & Tham số

Hai cách khai báo hàm phổ biến:
- **Hàm truyền thống (`function`)**: gọi được cả ở dòng phía trên nơi định nghĩa.
- **Arrow Function (`=>`)**: gọn nhẹ cho hàm ngắn và callback; không có `{ }` thì tự động `return` giá trị biểu thức.

Các tính năng tham số dùng hàng ngày: giá trị mặc định (`qty = 1`), tham số tùy chọn trong TS (`discount?: number`), rest parameter (`...values: number[]`) gom nhiều đối số thành mảng, object destructuring (`{ prefix = "INFO" }`), kiểu trả về `void` (không trả giá trị), **closure** (hàm con nhớ biến bên ngoài), và `async` / `await` (trả về `Promise<T>`) cho tác vụ bất đồng bộ.

```ts
// Lưu tệp: functions.ts | Chạy: node functions.ts
function calcTotal(price: number, qty: number = 1, discount?: number): number {
  if (qty <= 0) return 0; // Thoát sớm khi đầu vào không hợp lệ
  return price * qty - (discount ?? 0);
}

// Arrow function + rest parameter gom đối số thành mảng
const sumAll = (...values: number[]): number =>
  values.reduce((acc, cur) => acc + cur, 0);

// Object destructuring làm tham số giúp truyền theo tên rõ ràng
interface PrintOptions { prefix?: string; uppercase?: boolean; }
function logStyled(text: string, { prefix = "INFO", uppercase = false }: PrintOptions = {}): void {
  const out = uppercase ? text.toUpperCase() : text;
  console.log(`[${prefix}] ${out}`);
}

// Closure: hàm trả về một hàm khác vẫn nhớ biến `count`
function makeCounter(start: number = 0): () => number {
  let count = start;
  return () => ++count;
}

const nextId = makeCounter(100);
console.log("Tổng tiền:", calcTotal(50, 3, 10), "| Cộng dồn:", sumAll(10, 20, 30));
logStyled("hệ thống sẵn sàng", { prefix: "OK", uppercase: true });
console.log("Mã tiếp theo:", nextId(), nextId()); // 101, 102
```

---

## 5. Cấu trúc Dữ liệu Dùng Hàng ngày & Xử lý Chuỗi

1. **Mảng (`T[]`) & Tuple (`[T1, T2]`)**: đánh chỉ số từ `0`, lấy cuối bằng `.at(-1)`. Thao tác tại chỗ bằng `.push()`, `.pop()`, `.splice()`; thao tác tạo mảng mới không sửa mảng gốc bằng spread `[...a, ...b]`, `.filter()`, `.map()`, `.find()`. Tuple trong TS cố định số lượng và kiểu từng vị trí, ví dụ `[string, number]`.
2. **Object (`{ key: value }`) & `Record`**: định nghĩa cấu trúc trong TS bằng `interface` hoặc `type`. Đọc `obj.name`, tách biến nhanh `const { name } = obj`, sao chép & cập nhật `{ ...obj, active: false }`, xóa `delete obj.temp`, duyệt bằng `Object.entries(obj)`.
3. **`Map<K, V>` & `Set<T>`**: `Map` là từ điển tối ưu cho thêm/xóa khóa động (`.set()`, `.get()`, `.has()`, `.delete()`); `Set` lưu tập hợp không trùng lặp (lọc trùng mảng gọn trong 1 dòng: `[...new Set(arr)]`).
4. **Chuỗi (`string`)**: chuỗi luôn bất biến; dùng `.trim()`, `.toLowerCase()`, `.split(",")`, `.join(" | ")`, `.includes()`, `.replaceAll()`, `.slice()`.

```ts
// Lưu tệp: collections.ts | Chạy: node collections.ts
// 1. Array CRUD & filter/map
const tasks: string[] = ["học biến", "viết hàm"];
tasks.push("xử lý lỗi");
tasks[0] = "nắm vững biến";
const longTasks = tasks.filter((t) => t.length > 9);
const numbered = tasks.map((t, i) => `${i + 1}. ${t}`);

// 2. Object, interface, spread & destructuring
interface User { id: number; name: string; active: boolean; }
const user: User = { id: 1, name: "Lan", active: true };
const updated: User = { ...user, name: "Ngọc Lan" };
const { name, active } = updated;

// 3. Map & Set
const stock = new Map<string, number>([["bút", 12], ["vở", 5]]);
stock.set("bút", (stock.get("bút") ?? 0) + 3);
stock.delete("vở");

const tags = new Set(["ts", "js", "ts", "node"]); // Tự loại trùng -> 3 phần tử
tags.add("web");

// 4. Xử lý chuỗi
const rawCsv = "  táo , cam , chuối , táo  ";
const cleaned = rawCsv.trim().split(",").map((s) => s.trim().toLowerCase());
const unique = [...new Set(cleaned)];

console.log({ numbered, longTasks, name, active });
console.log("Bút:", stock.get("bút"), "| Có 'js'?", tags.has("js"));
console.log("Kết quả:", unique.join(" | ").replaceAll("táo", "táo đỏ"));
```

---

## 6. Tổ chức Mã, Xử lý Lỗi Cơ bản & Bài tập Tổng hợp Hoàn chỉnh

### Module (`import` / `export`), `class` & `try / catch`
- **ES Modules (ESM)**: dùng `export` trước `function`, `class`, `const`, `type` để chia sẻ sang tệp khác, và `import { Wallet } from "./wallet.js"` (bắt đầu đường dẫn nội bộ bằng `./` hoặc `../`). Với TS, dùng `import type` khi chỉ nhập kiểu.
- **`class`**: đóng gói dữ liệu và phương thức; trường riêng tư thực sự viết `#balance` (JS & TS đều dùng được), còn `readonly` của TS ngăn gán lại từ bên ngoài.
- **Xử lý lỗi**: phát hiện dữ liệu sai bằng `throw new Error("...")`, bọc đoạn có nguy cơ lỗi trong `try { ... } catch (err) { ... } finally { ... }`. Trong TS, `err` có kiểu `unknown` nên cần kiểm tra `err instanceof Error` trước khi đọc `err.message`.

```ts
// Lưu tệp: oop-errors.ts | Chạy: node oop-errors.ts
export class Wallet {
  readonly owner: string;
  #balance: number; // Thuộc tính riêng tư bắt đầu bằng `#`

  constructor(owner: string, initialBalance = 0) {
    if (initialBalance < 0) throw new Error("Số dư khởi tạo không được âm.");
    this.owner = owner;
    this.#balance = initialBalance;
  }

  deposit(amount: number): void {
    if (amount <= 0) throw new Error("Số tiền nạp phải lớn hơn 0.");
    this.#balance += amount;
  }

  getBalance(): number { return this.#balance; }
}

const myWallet = new Wallet("Minh", 100);
try {
  myWallet.deposit(50);
  myWallet.deposit(-20); // Ném Error -> nhảy xuống `catch`
} catch (err: unknown) {
  console.error("Thất bại:", err instanceof Error ? err.message : String(err));
} finally {
  console.log(`Số dư cuối (${myWallet.owner}): ${myWallet.getBalance()}`);
}
```

### Bài tập Tổng hợp: Trình Thống kê Đơn hàng Mini (41 dòng)
Chương trình hoàn chỉnh dưới đây ghép biến, vòng lặp, hàm có kiểu, xử lý chuỗi, `Map`, bắt lỗi không sập luồng và định dạng xuất:

```ts
// Lưu tệp: order-summary.ts | Chạy: node order-summary.ts (Node 22.18+/24+) hoặc npx tsx order-summary.ts
interface OrderLine { category: string; item: string; qty: number; unitPrice: number; }

function parseOrderLine(raw: string): OrderLine {
  const parts = raw.split("|").map((s) => s.trim());
  if (parts.length !== 4) throw new Error(`Sai định dạng: "${raw}"`);
  const [category, item, qtyText, priceText] = parts;
  const qty = Number(qtyText);
  const unitPrice = Number(priceText);
  if (!item || !qtyText || !priceText || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) {
    throw new Error(`Số lượng/giá không hợp lệ ở "${item || "?"}"`);
  }
  return { category: category.toLowerCase(), item, qty, unitPrice };
}

const rawLines = [
  "Đồ uống | Cà phê sữa | 2 | 35000",
  "Bánh | Bánh mì pate | 3 | 25000",
  "Đồ uống | Trà đào | -1 | 40000",
  "Đồ uống | Matcha đá | 1 | 45000",
  "Dòng bị thiếu cột",
];
const totalsByCategory = new Map<string, number>();
let grandTotal = 0;

for (const line of rawLines) {
  try {
    const { category, qty, unitPrice } = parseOrderLine(line);
    const lineTotal = qty * unitPrice;
    grandTotal += lineTotal;
    totalsByCategory.set(category, (totalsByCategory.get(category) ?? 0) + lineTotal);
  } catch (err: unknown) {
    console.error(`[BỎ QUA] ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log("\n=== BÁO CÁO DOANH THU ===");
for (const [cat, sum] of totalsByCategory) {
  console.log(`- ${cat.toUpperCase()}: ${sum.toLocaleString("vi-VN")} VND`);
}
console.log(`=> Tổng cộng hợp lệ: ${grandTotal.toLocaleString("vi-VN")} VND`);
```

---

## 7. Bảng Tra cứu Nhanh Cú pháp (Viết nhanh theo Ngôn ngữ)

Tra cứu nhanh cú pháp **JavaScript (ES2025/2026)** và **TypeScript (5.x)** đặt song song — các dòng không ghi nhãn riêng là dùng chung y hệt giữa cả hai ngôn ngữ.

| Tác vụ | Cú pháp viết nhanh | Giải nghĩa |
| :--- | :--- | :--- |
| Khởi tạo dự án & gói (`CLI`) | `npm init -y && npm i zod` / `TS: npx tsc --init` | Tạo `package.json`, cài thư viện và sinh tệp cấu hình kiểu `tsconfig.json` cho TypeScript |
| Chạy tệp & kiểm tra kiểu (`CLI`) | `JS: node app.mjs` / `TS: node app.ts` hoặc `npx tsx app.ts`; `npx tsc --noEmit` | Node 22.18+/24+ chạy thẳng `.ts` cơ bản; `tsc --noEmit` kiểm tra kiểu mà không xuất file |
| Chú thích mã nguồn (`Comment`) | `// 1 dòng` / `/* Nhiều dòng */` / `/** JSDoc */` | `//` và `/* ... */` giống nhau ở JS/TS; không được lồng hai khối `/* ... */` vào nhau |
| Nhập / xuất mô-đun (`ESM`) | `import { f } from "./a.js";` / `TS: import type { User } from "./t.js";` | Đường dẫn nội bộ bắt buộc bắt đầu bằng `./` hoặc `../`; `import type` bị xóa sạch lúc chạy |
| Tạo biến khả biến & bất biến | `JS: let count = 0; const id = 1;` / `TS: let count: number = 0;` | Ưu tiên `const` (không gán lại tham chiếu); dùng `let` khi cần gán lại, tránh `var` |
| Khai báo hằng số & khóa sâu | `const PORT = 3000;` / `TS: const ROLES = ["admin", "user"] as const;` | `const` chỉ khóa tham chiếu biến; dùng `Object.freeze()` (JS) hoặc `as const` (TS) để khóa dữ liệu |
| Kiểu cơ bản & giá trị rỗng | `string`, `number`, `boolean`, `null`, `undefined` / `TS: type ID = string \| number;` | So sánh nghiêm ngặt với `===` và `!==` (tránh `==`); trong TS ưu tiên `unknown` thay `any` |
| Ép kiểu & toán tử `null` an toàn | `Number("42")`, `String(n)`, `port ?? 3000`, `user?.addr?.zip` | `??` chỉ thay vế trái khi là `null`/`undefined` (giữ được `0`, `""`); `?.` tránh lỗi đọc nhánh rỗng |
| Xuất dữ liệu & định dạng chuỗi | `` console.log(`Tổng: ${total.toFixed(2)}`); `` | Backtick + `${...}` nhúng biểu thức trực tiếp vào chuỗi; `console.error()` ghi ra luồng lỗi |
| Đọc nhập liệu bàn phím (Node) | `const rl = readline.createInterface({ input, output }); const s = await rl.question("Tên: ");` | Dùng `node:readline/promises` kết hợp `await` và gọi `rl.close()` sau khi đọc xong |
| Rẽ nhánh điều kiện (`if`/`else`) | `if (x > 0) { ... } else if (x === 0) { ... } else { ... }` | Điều kiện bắt buộc bọc trong `(...)`; viết gọn 3 ngôi: `const tag = ok ? "OK" : "Lỗi";` |
| Rẽ nhánh nhiều nhánh (`switch`) | `switch (cmd) { case "a": ... break; default: ... }` | So sánh theo `===`; bắt buộc có `break` (hoặc `return`) để không rơi xuống nhánh dưới |
| Vòng lặp duyệt mảng / chuỗi | `for (const item of items) { ... }` / `for (let i = 0; i < n; i++)` | `for...of` duyệt giá trị phần tử (ưu tiên cho mảng); `for...in` chỉ dùng duyệt khóa object |
| Vòng lặp có điều kiện (`while`) | `while (ok) { ... if (skip) continue; if (stop) break; }` | Kiểm tra điều kiện trước mỗi lượt; `do { ... } while (cond);` luôn chạy ít nhất 1 lần |
| Định nghĩa hàm & tham số mặc định | `JS: function add(a, b = 0) { return a + b; }` / `TS: function add(a: number, b = 0): number` | Hỗ trợ tham số mặc định và rest `(...nums)`; TS kiểm tra kiểu tham số và giá trị trả về |
| Hàm mũi tên (`Arrow` / `Closure`) | `JS: const dbl = (x) => x * 2;` / `TS: const dbl = (x: number): number => x * 2;` | Không mở `{ }` sẽ tự `return`; giữ `this` theo ngữ cảnh ngoài và nhớ biến bao ngoài (closure) |
| Kiểu tự định nghĩa (`class`/`interface`) | `JS: class Box { #v; constructor(v) { this.#v = v; } }` / `TS: interface User { readonly id: number; name: string; }` | `#v` là thuộc tính riêng tư thật lúc chạy; `interface`/`type` của TS bị gỡ bỏ khi chạy thành JS |
| Mảng động & biến đổi bất biến | `arr.push(3); arr.filter(x => x > 1).map(x => x * 2)` | `.push()` sửa mảng gốc; `.filter()`/`.map()` tạo mảng mới; sao chép/cập nhật object với `{ ...u, id: 2 }` |
| Từ điển (`Map`) & Tập hợp (`Set`) | `JS: new Map(); new Set()` / `TS: new Map<string, number>(); new Set<string>()` | `Map` hỗ trợ mọi kiểu khóa và giữ thứ tự chèn; `Set` tự khử trùng; dùng `.get()`, `.set()`, `.has()` |
| Xử lý lỗi (`try`/`catch` & `unknown`) | `try { throw new Error("Lỗi"); } catch (e) { ... } finally { ... }` | Trong TS `catch (e: unknown)` cần kiểm tra `e instanceof Error ? e.message : String(e)` |

:::note Cách đọc tiếp Chương 1–6 từ nền tảng này
Khi đã nắm vững cú pháp thực tế ở Chương 0, bạn đã sẵn sàng bước vào kiến trúc chuyên sâu:
- **Chương 1–2**: đào sâu Lexical Environment, Temporal Dead Zone (`const`/`let`), `satisfies`, `as const`, hệ kiểu cấu trúc TS, `Proxy`, Iterator Helpers và `using`.
- **Chương 3**: xử lý lỗi có cấu trúc (`Error.cause`), ESM vs CommonJS và toolchain tốc độ cao năm 2026 (`tsgo`, Rolldown, Oxc, Biome).
- **Chương 4–6**: giải phẫu V8 Engine (Pointer Compression, Hidden Classes, Inline Caching, JIT 4 tầng), Event Loop, Worker Threads, FFI/Wasm và đánh đổi kiến trúc.
:::
