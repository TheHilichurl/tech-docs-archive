# TechDocs Archive — Autonomous Content & Quality Pipeline Rules

## 1. Repository & Asset Invariants
- **Single Repository**: All documents live in `content/books/<slug>/` inside `https://github.com/TheHilichurl/tech-docs-archive` (`main`). Never create separate repositories.
- **Git Hygiene**: `.gitignore` strictly excludes `raw_extract/`, `*.pdf`, `*.png`, `*.jpg`, `*.jpeg`, `__pycache__/`, `.venv/`. Zero files from `raw_extract/` or raw raster images may ever be tracked in Git.
- **WebP-Only Figures**: Every figure under `content/books/<slug>/figures/` and `docs/assets/books/<slug>/figures/` must be `.webp` with `width <= 1400px` and `quality ~ 82`.
- **Relative Web Paths**: All HTML/JS/CSS references use relative paths (`./data/...`, `./assets/...`, `./css/...`, `./js/...`) to work seamlessly on GitHub Pages subpath `/tech-docs-archive/`.
- **Backward Compatibility**: Legacy hash routes (`#/overview`, `#/chapter/XX`, `#/doc/<slug>/...`) and shorthand aliases automatically redirect to `#/book/<slug>/...`. Marks use `mark::<doc_id>::<chapter_id>::<block_id>` with automatic legacy migration and Export/Import JSON sync.

## 2. Self-Contained Document Schema (`content/books/<slug>/`)
- `meta.json`: `id`, `title`, `titleEn`, `author`, `publisher`, `publishedYear`, `analysisYear` (`2026`), `type` (`"book" | "paper" | "article" | "language"`), `lang`, `tags`, `category`, `pages`, `sourceUrl`, `summary`, `partDescriptions`, `diagramFigs`, `chapters`.
- `chapters/*.md`: Starts with `# <Title>`, uses clean Vietnamese technical prose with English terms in parentheses on first use, LaTeX `$...$` / `$$...$$`, and separated callouts (`:::concept ... :::`, `:::modern2026 ... | status=valid|evolved|obsolete ... :::`, `:::note`, `:::tip`, `:::warning`).
- `glossary.json`: Per-document bilingual glossary (`categories`, `terms`).
- `updates.json`: Structured 2026 comparative analysis (`pillars` + `chapterMatrix`).
- `content/shared-glossary.json`: Library-wide cross-domain glossary; `build_site.py` auto-generates cross-book chapter `backlinks`.

## 3. Anti-Truncation Quality Gates (Enforced by `scripts/verify_site.py`)
- **Books / Papers / Classic Articles (`type` in `book`, `paper`, `article`)**:
  - Minimum `12,000` compiled Vietnamese words (target `20,000–35,000+` for full books).
  - Mandatory separated `:::concept` (`>= 4`) and `:::modern2026` (`>= 4`) blocks.
  - Security/exploitation material (`ctf-wiki-re-pwn`, `owasp-wstg`, `phrack-49`) must use rigorous academic vulnerability-mechanics and defensive-engineering framing (never turnkey weaponized exploit scripts).
- **Programming Language Monographs (`type == "language"`)**:
  - Cross-referenced against `raw_extract/learnxinyminutes/` + official 2026 specs/internals.
  - **Exact 6 chapters (`01`..`06`)**:
    1. `01-core-syntax.md` — Cú pháp cốt lõi cô đọng (Core Syntax)
    2. `02-idioms-and-signature-features.md` — Cú pháp đặc trưng & Idioms độc bản
    3. `03-errors-modules-and-toolchain-2026.md` — Xử lý lỗi, Module & Build Toolchain (2026)
    4. `04-memory-layout-and-runtime-internals.md` — Ánh xạ Cú pháp → Bộ nhớ & Runtime (Internals)
    5. `05-concurrency-and-ffi.md` — Cú pháp Đồng thời (Concurrency) & FFI Native
    6. `06-critical-review-and-2026-tradeoffs.md` — Phản biện Kỹ thuật (5 mandatory H2 sections: Architectural Trade-offs, Historical Baggage & Footguns, Performance/Memory Cliffs, Toolchain/Build/ABI Pain, Anti-patterns & 2026 Updates — strictly grounded in compiler/runtime/hardware causes, zero vague clichés).
  - Minimum `8,500` compiled words total (`>= 1,100` words per chapter), `>= 2` highlighted code blocks in each of chapters `01`..`05`, `>= 5` TOC sections in chapter `06`.

## 4. Rolling Checkpoint Protocol
After completing each wave (2 books or 4–5 language monographs), immediately execute:
```powershell
python scripts/checkpoint_deploy.py --mark-done <slug1> <slug2> ... --message "feat(wave): ..."
```
This atomically updates `sources.json`, compiles `docs/`, enforces all `verify_site.py` gates, verifies clean Git index, commits, and pushes to `origin main`.
