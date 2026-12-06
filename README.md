# TechDocs Archive — Multi-Document Technical Knowledge Hub

Thư viện tri thức kỹ thuật cá nhân lưu trữ trọn vẹn các cuốn sách, bài báo nghiên cứu và tài liệu kỹ thuật kinh điển bằng tiếng Việt — đi kèm khối **Giải phẫu Cơ chế Tầng thấp** (`:::concept`), **Đánh giá & Cập nhật Công nghệ 2026** (`:::modern2026`), **Từ điển Chung tự động gắn Backlinks**, **6 bộ Theme (Sáng & Tối)** và hệ thống **Mark + Export/Import JSON** đồng bộ giữa PC và điện thoại.

- **Truy cập trực tuyến (GitHub Pages):** https://thehilichurl.github.io/tech-docs-archive/
- **Repository:** https://github.com/TheHilichurl/tech-docs-archive

---

## Kiến trúc Thư mục

```text
.
├── sources.json                      # Danh mục đăng ký & hàng đợi tài liệu (done / in_progress / queued)
├── content/
│   ├── shared-glossary.json          # Từ điển thuật ngữ chung toàn thư viện (tự gắn backlinks khi build)
│   └── books/
│       ├── _template/                # Thư mục mẫu để thêm tài liệu mới
│       ├── game-hacking-2016/        # Nick Cano (2016) — 13 chương, 44 hình WebP
│       ├── phrack-49-stack-smashing/ # Aleph One (1996) — Smashing The Stack + phòng thủ 2026
│       ├── llm-foundations-and-optimization/ # Attention + LoRA + Distillation + 13 hình WebP
│       ├── twelve-factor-app/        # Heroku 12-Factor + Cloud-Native 2026
│       └── agner-optimizing-assembly/# Agner Fog — x86-64 ABI, Pipeline, Cache, SIMD
├── src/
│   ├── index.html                    # Giao diện đa tài liệu, đường dẫn tương đối ./
│   ├── css/                          # tokens.css (6 themes), layout.css, components.css, reader.css
│   └── js/                           # state.js, themes.js, marks.js, search.js, router.js, main.js, views/
├── scripts/
│   ├── ingest_sources.py             # Tự động tải nguồn vào raw_extract/ & cắt nén ảnh WebP <= 1400px
│   ├── build_site.py                 # Biên dịch content/ + src/ -> docs/ (JSON, search, backlinks)
│   └── verify_site.py                # Kiểm định ES module, WebP, LaTeX, ảnh, và rà soát git
├── raw_extract/                      # (Gitignored) PDF, HTML và văn bản thô trích xuất
└── docs/                             # Đầu ra tĩnh triển khai trực tiếp trên GitHub Pages
```

---

## Tính năng Nổi bật

- **Tủ sách Đa Tài liệu & Lọc đa chiều:** Lọc đồng thời nhiều Tag (`#assembly`, `#reverse-engineering`, `#cybersecurity`, `#exploitation`, `#os-internals`, `#machine-learning`, `#ai-llm`, `#operations`, `#low-level`, `#systems`, ...), lọc theo loại (`Book` / `Paper` / `Classic Article`) và tìm kiếm `Ctrl + K` xuyên suốt toàn thư viện.
- **6 Giao diện Theme tức thì (Phím `T`):** **Warm Sepia** (`#F4EFE6` / `#ECE5D8` / `#26211B` / `#9A4D2A`), **Swiss Clean**, **Tungsten Amber**, **Titanium Mono**, **Deep Cobalt**, **Stealth Crimson**.
- **Hệ thống Mark & Đồng bộ JSON:** Lưu dấu trang và trích dẫn theo namespace `mark::<book_id>::<chapter_id>::<block_id>`, tự động chuyển đổi (migrate) dữ liệu cũ, kèm nút **Export / Import JSON** đồng bộ giữa PC và điện thoại.
- **Tương thích ngược Route cũ:** Tự động chuyển hướng `#/overview`, `#/chapter/XX`, `#/analysis`, `#/glossary` và `#/doc/<slug>/...` về `#/book/<slug>/...`.
- **Kho lưu trữ gọn nhẹ lâu dài:** `.gitignore` chặn tuyệt đối `raw_extract/`, `*.pdf`, `*.png`, `__pycache__/`; mọi hình minh họa được tự động nén sang `.webp` (chiều rộng tối đa `1400px`, chất lượng `82`).

---

## Quy trình Mở rộng Tài liệu Mới từ `sources.json`

1. Tải nguồn vào `raw_extract/` (không bị commit lên Git) và tạo khung thư mục sách:
   ```powershell
   python scripts/ingest_sources.py --id <slug> --scaffold
   ```
2. Biên soạn các chương vào `content/books/<slug>/chapters/*.md`, cập nhật `meta.json`, `glossary.json`, `updates.json` và chuyển `"status": "done"` trong `sources.json`.
3. Biên dịch và kiểm định toàn diện:
   ```powershell
   python scripts/build_site.py
   python scripts/verify_site.py
   ```
