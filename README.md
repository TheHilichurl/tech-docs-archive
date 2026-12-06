# TechDocs Archive — Multi-Document Technical Knowledge Hub (40 Tài liệu · 1,1M+ Từ)

Thư viện tri thức kỹ thuật cá nhân toàn diện bằng tiếng Việt quy tụ **40 bộ tài liệu chuyên sâu** (`13` sách/bài báo kinh điển về Hệ thống, Hệ điều hành, Dịch ngược, Bảo mật, Toán học ML, Học sâu & SRE + `27` chuyên khảo Ngôn ngữ Lập trình & Nội tại Runtime bao phủ hơn 40 ngôn ngữ từ C23/C++26, Rust, Zig đến CUDA/Triton/WGSL, Mojo, SystemVerilog và Ada/SPARK).

Mọi tài liệu đều được biên soạn có chiều sâu, tách rõ khối **Giải phẫu Cơ chế Tầng thấp** (`:::concept`), **Đánh giá & Cập nhật Thực tế 2026** (`:::modern2026`), liên kết chéo qua **Từ điển Thuật ngữ Chung 74 mục tự động gắn Backlinks**, **6 bộ Theme (Sáng & Tối)**, giao diện tối ưu **Mobile & Desktop** và hệ thống **Mark + Export/Import JSON**.

- **Truy cập trực tuyến (GitHub Pages):** https://thehilichurl.github.io/tech-docs-archive/
- **Repository duy nhất:** https://github.com/TheHilichurl/tech-docs-archive

---

## Danh mục 40 Tài liệu (`40/40 done`)

### 1. Sách, Bài báo & Chuyên khảo Kỹ thuật Nền tảng (13 tài liệu)
- **Hệ thống, Hợp ngữ & Hệ điều hành:**
  - `game-hacking-2016` — *Game Hacking* (Nick Cano, 13 chương, 44 hình WebP)
  - `agner-optimizing-assembly` — *Optimizing Subroutines in Assembly Language* (Agner Fog, 6 chương)
  - `xv6-os` — *MIT xv6 RISC-V Operating System* (Cox, Kaashoek, Morris, 8 chương)
  - `ostep` — *Operating Systems: Three Easy Pieces* (Remzi & Andrea Arpaci-Dusseau, 8 chương)
- **Dịch ngược & Bảo mật Hệ thống / Web:**
  - `phrack-49-stack-smashing` — *Phrack #49: Smashing The Stack For Fun And Profit* (Aleph One, 4 chương)
  - `re4b` — *Reverse Engineering for Beginners* (Dennis Yurichev, 8 chương)
  - `ctf-wiki-re-pwn` — *CTF Wiki: Reverse Engineering & Bảo mật Nhị phân* (8 chương)
  - `owasp-wstg` — *OWASP Web Security Testing Guide (WSTG v4.2+)* (8 chương)
- **Toán học ML, Học sâu & LLM:**
  - `llm-foundations-and-optimization` — *Transformer · LoRA · Knowledge Distillation* (5 chương, 13 hình WebP)
  - `mml-book` — *Mathematics for Machine Learning* (Deisenroth, Faisal, Ong, 8 chương)
  - `d2l` — *Dive into Deep Learning (D2L)* (Zhang, Lipton, Li, Smola, 8 chương)
- **Vận hành Hệ thống & Cloud-Native:**
  - `twelve-factor-app` — *The Twelve-Factor App* (Adam Wiggins / Heroku, 5 chương)
  - `google-sre` — *Site Reliability Engineering: How Google Runs Production Systems* (8 chương)

### 2. Chuyên khảo Ngôn ngữ Lập trình & Nội tại Runtime (`type: "language"` — 27 tài liệu · 6 chương/tài liệu)
Mỗi chuyên khảo tuân thủ nghiêm ngặt cấu trúc **6 chương** (Cú pháp cốt lõi → Idioms độc bản → Lỗi, Module & Toolchain 2026 → Ánh xạ Bộ nhớ & Runtime Internals → Đồng thời & FFI → Phản biện kỹ thuật 5 trục truy nguyên tầng compiler/runtime):
- **Hệ thống & Native:** `lang-c-cpp` (C23 & C++23/26), `lang-rust` (Edition 2024), `lang-zig`, `lang-swift` (Swift 6), `lang-fortran-ada` (Fortran 2023 & Ada/SPARK)
- **Scripting, Web & Managed Runtimes:** `lang-python` (3.13/3.14 & No-GIL), `lang-lua-luau` (Lua 5.4 & Luau), `lang-js-ts` (ES2025/TS & V8), `lang-go` (GMP & Escape Analysis), `lang-jvm-java-kotlin-scala`, `lang-dotnet-csharp-fsharp`, `lang-dart` (Dart 3), `lang-ruby` (3.3/3.4 & YJIT), `lang-php` (8.3/8.4 & Zend Engine), `lang-shell-bash-pwsh` (Bash/POSIX vs PowerShell)
- **Dữ liệu, Sandbox & Actor:** `lang-sql` (ISO SQL:2023 & Query Optimizer), `lang-wasm` (Wasm & WASI Component Model), `lang-beam-erlang-elixir-gleam`
- **Hàm & Logic:** `lang-haskell` (GHC STG & Lazy Thunks), `lang-ocaml` (OCaml 5 Multicore Effects), `lang-lisp-clojure` (Common Lisp, Scheme & Clojure), `lang-prolog-datalog` (WAM & Soufflé/CodeQL)
- **GPU, AI Kernels, Phần cứng & Khoa học:** `lang-gpu-cuda-triton-wgsl`, `lang-mojo` (MLIR & SIMD/GPU), `lang-verilog-sv` (SystemVerilog RTL & UVM), `lang-julia` (Multiple Dispatch & LLVM JIT), `lang-r` (SEXP & NSE)

---

## Kiến trúc Thư mục & Pipeline

```text
.
├── sources.json                      # Danh mục đăng ký 40 tài liệu (100% status: done)
├── .antigravity/pipeline-rules.md    # Quy chuẩn cấu trúc, chất lượng & checkpoint
├── content/
│   ├── shared-glossary.json          # Từ điển chung 74 thuật ngữ tự động gắn backlinks toàn thư viện
│   └── books/<slug>/                 # Tự khép kín: meta.json, chapters/*.md, glossary.json, updates.json, figures/*.webp
├── src/
│   ├── index.html                    # Giao diện đa tài liệu, đường dẫn tương đối ./
│   ├── css/                          # tokens.css (6 themes), layout.css, components.css, reader.css
│   └── js/                           # state.js, themes.js, marks.js, search.js, router.js, main.js, views/
├── scripts/
│   ├── ingest_sources.py             # Trích xuất nguồn vào raw_extract/ & nén WebP <= 1400px (q=82)
│   ├── build_site.py                 # Biên dịch content/ + src/ -> docs/ (JSON, search index, backlinks)
│   ├── verify_site.py                # Cổng kiểm định ES module, WebP, LaTeX, chống cắt xén 6ch/5-trục & Git hygiene
│   └── checkpoint_deploy.py          # Quy trình cuốn chiếu: update sources -> build -> verify -> commit -> push
├── raw_extract/                      # (Gitignored) PDF, ảnh gốc và dữ liệu thô trích xuất
└── docs/                             # Đầu ra tĩnh triển khai trực tiếp trên GitHub Pages
```

---

## Tính năng Nổi bật

- **Tủ sách Đa Tài liệu & Bộ lọc `Language Docs`:** Lọc theo loại (`Book`, `Paper`, `Classic Article`, `Language Docs`), kết hợp đa Tag (`#assembly`, `#reverse-engineering`, `#os-internals`, `#web-sec`, `#math`, `#ai-llm`, `#language-docs`, `#native`, `#vm-jit`, `#concurrency`, `#functional`, `#gpu-hardware`...) và tìm kiếm toàn văn `Ctrl + K`.
- **6 Giao diện Theme tức thì (Phím `T`):** **Warm Sepia** (`#F4EFE6` / `#ECE5D8` / `#26211B` / `#9A4D2A`), **Swiss Clean**, **Tungsten Amber**, **Titanium Mono**, **Deep Cobalt**, **Stealth Crimson**.
- **Tối ưu Mobile & Code Block:** Header tự động cắt gọn không tràn đè nút tìm kiếm; thanh tiêu đề khối mã nhóm chung nút `Sao chép` và `Bookmark` trong flex container tách biệt không chồng lấn.
- **Hệ thống Mark & Đồng bộ JSON:** Lưu dấu trang/trích dẫn theo namespace `mark::<doc_id>::<chapter_id>::<block_id>`, tự động migrate dữ liệu cũ, kèm nút **Export / Import JSON** đồng bộ PC ↔ Điện thoại.
- **Tương thích ngược & Kho lưu trữ nhẹ:** Tự động chuyển hướng các hash route cũ (`#/overview`, `#/chapter/XX`, `#/doc/<slug>/...`); `.gitignore` chặn tuyệt đối `raw_extract/`, `*.pdf`, `*.png`, `__pycache__/`, `.venv/`.

---

## Biên dịch & Kiểm định Cục bộ

```powershell
python scripts/build_site.py
python scripts/verify_site.py
```
