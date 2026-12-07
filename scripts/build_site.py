from datetime import datetime
import json
import os
import re
import shutil
import textwrap
import unicodedata

import markdown
from PIL import Image
from pygments import highlight
from pygments.formatters import HtmlFormatter
from pygments.lexers import TextLexer, get_lexer_by_name

CONTENT_DIR = "content"
BOOKS_DIR = os.path.join(CONTENT_DIR, "books")
SHARED_GLOSSARY_FILE = os.path.join(CONTENT_DIR, "shared-glossary.json")
SOURCES_FILE = "sources.json"
SRC_DIR = "src"
DOCS_DIR = "docs"

STATUS_LABELS = {
    "valid": "Còn nguyên giá trị",
    "evolved": "Tiến hóa / Cập nhật 2026",
    "obsolete": "Lỗi thời trước chuẩn 2026",
}

CALLOUT_META = {
    "note": (
        "GHI CHÚ TÁC GIẢ",
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
    ),
    "concept": (
        "GIẢI PHẪU KỸ THUẬT",
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/></svg>',
    ),
    "modern2026": (
        "ĐỐI CHIẾU & CẬP NHẬT 2026",
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>',
    ),
    "tip": (
        "THỰC HÀNH & MẸO KỸ THUẬT",
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    ),
    "warning": (
        "CẢNH BÁO KỸ THUẬT",
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    ),
}

COPY_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>'
ZOOM_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>'


def slugify(text):
    text = text.replace("đ", "d").replace("Đ", "D")
    nfkd = unicodedata.normalize("NFKD", text)
    ascii_str = "".join(c for c in nfkd if not unicodedata.combining(c))
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", ascii_str).strip("-").lower()
    return slug or "section"


def escape_html_attr(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def protect_math(text, math_store):
    segments = re.split(r'(<div class="code-wrapper">.*?</div>\n?|`[^`\n]+`)', text, flags=re.DOTALL)
    out = []

    def store_match(raw_math):
        idx = len(math_store)
        escaped = raw_math.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        math_store.append(escaped)
        return f"MATHPLACEHOLDER{idx}END"

    for seg in segments:
        if seg.startswith('<div class="code-wrapper">') or (seg.startswith("`") and seg.endswith("`")):
            out.append(seg)
            continue
        seg = re.sub(r"(?<!\\)\$\$(.+?)(?<!\\)\$\$", lambda m: store_match(f"$${m.group(1)}$$"), seg, flags=re.DOTALL)
        seg = re.sub(r"(?<!\\)(?<!\$)\$(?!\s)([^$\n]+?)(?<!\\)(?<!\s)\$(?!\$)", lambda m: store_match(f"${m.group(1)}$"), seg)
        out.append(seg)
    return "".join(out)


def restore_math(html_text, math_store):
    for idx, expr in enumerate(math_store):
        html_text = html_text.replace(f"MATHPLACEHOLDER{idx}END", expr)
    return html_text


def render_md_fragment(md_text):
    math_store = []
    safe_md = protect_math(md_text, math_store)
    html = markdown.markdown(
        safe_md,
        extensions=["tables", "sane_lists", "nl2br"],
        output_format="html5",
    )
    return restore_math(html, math_store)


def preprocess_code_blocks(md_text):
    pattern = re.compile(r"^[ \t]*```([a-zA-Z0-9_+-]*)[ \t]*\r?\n(.*?)^[ \t]*```[ \t]*$", re.MULTILINE | re.DOTALL)
    formatter = HtmlFormatter(nowrap=False, cssclass="codehilite")
    pretty_map = {
        "cpp": "C++", "c++": "C++", "c": "C",
        "nasm": "x86-64 Assembly", "asm": "Assembly", "x86": "x86 Assembly", "gas": "GAS Assembly", "riscv": "RISC-V Assembly",
        "rust": "Rust", "rs": "Rust", "zig": "Zig", "go": "Go",
        "lua": "Lua / Luau", "luau": "Luau", "python": "Python", "py": "Python",
        "javascript": "JavaScript", "js": "JavaScript", "typescript": "TypeScript", "ts": "TypeScript",
        "java": "Java", "kotlin": "Kotlin", "kt": "Kotlin", "scala": "Scala",
        "csharp": "C#", "cs": "C#", "fsharp": "F#", "fs": "F#",
        "swift": "Swift", "dart": "Dart", "sql": "SQL",
        "wat": "WebAssembly (WAT)", "wasm": "WebAssembly", "wit": "Wasm WIT",
        "erlang": "Erlang", "erl": "Erlang", "elixir": "Elixir", "ex": "Elixir", "gleam": "Gleam",
        "haskell": "Haskell", "hs": "Haskell", "ocaml": "OCaml", "ml": "OCaml",
        "lisp": "Common Lisp", "common-lisp": "Common Lisp", "scheme": "Scheme", "clojure": "Clojure", "clj": "Clojure",
        "cuda": "CUDA C++", "cu": "CUDA C++", "triton": "Triton Python", "wgsl": "WebGPU WGSL",
        "mojo": "Mojo", "verilog": "Verilog", "v": "Verilog", "systemverilog": "SystemVerilog", "sv": "SystemVerilog",
        "prolog": "Prolog", "datalog": "Datalog", "julia": "Julia", "jl": "Julia",
        "r": "R", "ruby": "Ruby", "rb": "Ruby", "php": "PHP",
        "bash": "Bash / POSIX Shell", "sh": "POSIX Shell", "shell": "Shell", "powershell": "PowerShell", "pwsh": "PowerShell", "ps1": "PowerShell",
        "fortran": "Fortran", "f90": "Fortran", "ada": "Ada / SPARK",
        "yaml": "YAML", "yml": "YAML", "json": "JSON", "toml": "TOML", "dockerfile": "Dockerfile", "cmake": "CMake", "makefile": "Makefile", "http": "HTTP",
        "text": "Output / Diagram", "": "Plain Text",
    }

    def repl(match):
        lang = (match.group(1) or "").strip().lower()
        code = textwrap.dedent(match.group(2))
        lang_map = {
            "asm": "nasm", "x86": "nasm", "riscv": "gas", "gas": "gas",
            "c++": "cpp", "c": "c", "rs": "rust", "luau": "lua",
            "py": "python", "triton": "python", "mojo": "python",
            "js": "javascript", "ts": "typescript", "kt": "kotlin",
            "cs": "csharp", "fs": "fsharp", "wat": "wast", "wasm": "wast", "wit": "rust",
            "erl": "erlang", "ex": "elixir", "gleam": "rust",
            "hs": "haskell", "ml": "ocaml", "clj": "clojure",
            "cu": "cuda", "wgsl": "rust", "v": "verilog", "sv": "systemverilog",
            "datalog": "prolog", "jl": "julia", "rb": "ruby",
            "sh": "bash", "shell": "bash", "pwsh": "powershell", "ps1": "powershell",
            "f90": "fortran", "yml": "yaml",
        }
        lex_name = lang_map.get(lang, lang or "text")
        try:
            lexer = get_lexer_by_name(lex_name, stripall=False)
        except Exception:
            lexer = TextLexer()
        highlighted = highlight(code, lexer, formatter)
        pretty_lang = escape_html_attr(pretty_map.get(lang, lang.upper() or "TEXT"))
        return (
            f'\n<div class="code-wrapper">\n'
            f'  <div class="code-bar">\n'
            f'    <div class="code-bar-left"><span class="code-dots"><i></i><i></i><i></i></span><span class="code-lang">{pretty_lang}</span></div>\n'
            f'    <div class="code-bar-actions"><button type="button" class="copy-code-btn">{COPY_SVG}<span>Sao chép</span></button></div>\n'
            f'  </div>\n'
            f'  <div class="code-scroll">{highlighted}</div>\n'
            f'</div>\n'
        )

    return pattern.sub(repl, md_text)


def process_custom_blocks(md_text):
    lines = md_text.splitlines()
    out_lines = []
    i = 0
    concept_count = 0
    modern_count = 0

    while i < len(lines):
        line = lines[i]
        m = re.match(r"^:::(note|tip|warning|concept|modern2026)\s*(.*)$", line.strip())
        if m:
            kind = m.group(1)
            header_raw = m.group(2).strip()
            body_lines = []
            i += 1
            while i < len(lines) and lines[i].strip() != ":::":
                body_lines.append(lines[i])
                i += 1
            if i < len(lines) and lines[i].strip() == ":::":
                i += 1

            body_md = "\n".join(body_lines)
            body_md = preprocess_code_blocks(body_md)
            body_html = render_md_fragment(body_md)

            kicker, icon_svg = CALLOUT_META[kind]
            badge_html = ""
            title_text = header_raw

            if kind == "concept":
                concept_count += 1
                title_text = re.sub(r"^Giải\s*(nghĩa|phẫu)\s*(Khái niệm)?\s*Kỹ thuật\s*:\s*", "", title_text, flags=re.IGNORECASE).strip()
                if not title_text:
                    title_text = "Giải phẫu Cơ chế Kỹ thuật"
            elif kind == "modern2026":
                modern_count += 1
                status = "evolved"
                sm = re.search(r"\|\s*status\s*=\s*(valid|evolved|obsolete)", header_raw)
                if sm:
                    status = sm.group(1)
                    title_text = header_raw[:sm.start()].strip()
                badge_label = STATUS_LABELS.get(status, STATUS_LABELS["evolved"])
                badge_html = f'<span class="status-badge status-{status}"><span class="status-dot"></span>{badge_label}</span>'
            elif kind == "note":
                if not title_text or title_text.lower() == "ghi chú từ tác giả":
                    title_text = "Lưu ý chuyên môn"
            elif kind == "tip":
                if not title_text:
                    title_text = "Thực hành gợi ý"
            elif kind == "warning":
                if not title_text:
                    title_text = "Lưu ý quan trọng"

            block_html = (
                f'\n<aside class="callout callout-{kind}">\n'
                f'  <div class="callout-header">\n'
                f'    <div class="callout-title-wrap">\n'
                f'      <span class="callout-icon">{icon_svg}</span>\n'
                f'      <div class="callout-title-meta">\n'
                f'        <span class="callout-kicker">{kicker}</span>\n'
                f'        <strong class="callout-title">{escape_html_attr(title_text)}</strong>\n'
                f'      </div>\n'
                f'    </div>\n'
                f'    {badge_html}\n'
                f'  </div>\n'
                f'  <div class="callout-body">{body_html}</div>\n'
                f'</aside>\n'
            )
            out_lines.append(block_html)
            continue

        out_lines.append(line)
        i += 1

    return "\n".join(out_lines), concept_count, modern_count


def postprocess_html(html_text, book_id, diagram_figs):
    toc = []
    used_ids = {}

    def heading_repl(match):
        level = int(match.group(1))
        inner = match.group(2)
        plain = re.sub(r"<[^>]+>", "", inner).strip()
        base_id = slugify(plain)
        cnt = used_ids.get(base_id, 0)
        used_ids[base_id] = cnt + 1
        hid = base_id if cnt == 0 else f"{base_id}-{cnt}"
        toc.append({"level": level, "id": hid, "text": plain})
        return f'<h{level} id="{hid}">{inner}<a class="heading-anchor" href="javascript:void(0)" data-scroll-to="{hid}" aria-label="Liên kết mục">#</a></h{level}>'

    html_text = re.sub(r"<h([23])>(.*?)</h\1>", heading_repl, html_text, flags=re.DOTALL)

    def img_repl(match):
        attrs = match.group(1)
        alt_m = re.search(r'alt="([^"]*)"', attrs)
        alt_txt = alt_m.group(1) if alt_m else ""
        src_m = re.search(r'src="([^"]*)"', attrs)
        src_txt = src_m.group(1) if src_m else ""

        if src_txt.startswith("./figures/"):
            fname = os.path.basename(src_txt)
            stem = os.path.splitext(fname)[0]
            src_txt = f"./assets/books/{book_id}/figures/{stem}.webp"
        elif src_txt.startswith("./assets/figures/"):
            fname = os.path.basename(src_txt)
            stem = os.path.splitext(fname)[0]
            src_txt = f"./assets/books/{book_id}/figures/{stem}.webp"

        fname = os.path.basename(src_txt)
        fig_cls = "is-diagram" if (fname in diagram_figs or "*all*" in diagram_figs) else "is-screenshot"
        cap_badge = ""
        cap_body = alt_txt
        cm = re.match(r"^(Hình\s+\d+(?:-\d+)?)\s*:\s*(.*)$", alt_txt)
        if cm:
            cap_badge = f'<span class="fig-badge">{cm.group(1)}</span> '
            cap_body = cm.group(2)
        return (
            f'<figure class="book-figure {fig_cls}">'
            f'  <div class="figure-img-frame" title="Nhấn để phóng to">'
            f'    <img src="{src_txt}" alt="{alt_txt}" loading="lazy" />'
            f'  </div>'
            f'  <figcaption>'
            f'    <div class="fig-caption-text">{cap_badge}{cap_body}</div>'
            f'    <div class="fig-actions">'
            f'      <button type="button" class="fig-btn" data-toggle-fig-bg>Nền gốc</button>'
            f'      <button type="button" class="fig-btn" data-zoom-fig>{ZOOM_SVG}<span>Phóng to</span></button>'
            f'    </div>'
            f'  </figcaption>'
            f'</figure>'
        )

    html_text = re.sub(r"<p>\s*<img\s+([^>]+?)/?>\s*</p>", img_repl, html_text)
    html_text = re.sub(r"(<table\b.*?</table>)", r'<div class="table-scroll">\1</div>', html_text, flags=re.DOTALL)

    return html_text, toc


def extract_search_chunks(book_id, book_title, book_tags, book_type, ch_id, ch_label, ch_title, html_text):
    chunks = []
    parts = re.split(r'(<h[23]\s+id="[^"]+">.*?</h[23]>)', html_text, flags=re.DOTALL)
    current_heading = ch_title
    current_hid = ""
    buf = []

    def flush():
        plain = re.sub(r"<[^>]+>", " ", " ".join(buf))
        plain = " ".join(plain.split())
        if plain:
            chunks.append({
                "kind": "chapter",
                "bookId": book_id,
                "bookTitle": book_title,
                "tags": book_tags,
                "type": book_type,
                "chapterId": ch_id,
                "chapterLabel": ch_label,
                "title": ch_title,
                "heading": current_heading,
                "headingId": current_hid,
                "text": plain[:1000],
            })

    for part in parts:
        hm = re.match(r'<h[23]\s+id="([^"]+)">(.*?)</h[23]>', part, flags=re.DOTALL)
        if hm:
            flush()
            buf = []
            current_hid = hm.group(1)
            heading_clean = re.sub(r'<a class="heading-anchor".*?</a>', "", hm.group(2), flags=re.DOTALL)
            current_heading = re.sub(r"<[^>]+>", "", heading_clean).strip()
        else:
            buf.append(part)
    flush()
    return chunks


def copy_figures_as_webp(src_fig_dir, dst_fig_dir):
    if not os.path.exists(src_fig_dir):
        return 0
    os.makedirs(dst_fig_dir, exist_ok=True)
    count = 0
    for fname in sorted(os.listdir(src_fig_dir)):
        in_path = os.path.join(src_fig_dir, fname)
        if not os.path.isfile(in_path):
            continue
        ext = os.path.splitext(fname)[1].lower()
        stem = os.path.splitext(fname)[0]
        out_path = os.path.join(dst_fig_dir, f"{stem}.webp")
        if ext == ".webp":
            with Image.open(in_path) as im:
                if im.width > 1400:
                    new_h = round(im.height * 1400 / im.width)
                    im.resize((1400, new_h), Image.Resampling.LANCZOS).save(out_path, format="WEBP", quality=82, method=6)
                else:
                    shutil.copy2(in_path, out_path)
            count += 1
        elif ext in (".png", ".jpg", ".jpeg", ".bmp", ".tiff"):
            with Image.open(in_path) as im:
                if im.mode not in ("RGB", "RGBA"):
                    im = im.convert("RGB")
                if im.width > 1400:
                    new_h = round(im.height * 1400 / im.width)
                    im = im.resize((1400, new_h), Image.Resampling.LANCZOS)
                im.save(out_path, format="WEBP", quality=82, method=6)
            count += 1
    return count


def normalize_updates(data):
    pillars = []
    for p in data.get("pillars", []):
        pillars.append({
            "id": p.get("id", slugify(p.get("title", "pillar"))),
            "title": p.get("title", ""),
            "status": p.get("status", "evolved"),
            "statusLabel": p.get("statusLabel", ""),
            "originalText": p.get("originalText") or p.get("book2016") or "",
            "reality2026": p.get("reality2026", ""),
            "verdict": p.get("verdict", ""),
        })
    matrix = []
    for row in data.get("chapterMatrix", []):
        matrix.append({
            "ch": row.get("ch", ""),
            "title": row.get("title", ""),
            "originalTopic": row.get("originalTopic") or row.get("topic2016") or "",
            "status2026": row.get("status2026", "evolved"),
            "modern2026": row.get("modern2026", ""),
        })
    return {
        "title": data.get("title", "Báo cáo Đối chiếu & Cập nhật 2026"),
        "subtitle": data.get("subtitle", ""),
        "pillars": pillars,
        "chapterMatrix": matrix,
    }


GLOSSARY_STOPWORDS = {
    "the", "and", "for", "with", "from", "into", "over", "under", "mode", "modes", "model", "models",
    "system", "systems", "data", "type", "types", "code", "file", "files", "error", "errors",
    "memory", "function", "functions", "value", "values",
    "class", "classes", "object", "objects", "module", "modules", "state", "states", "user",
    "server", "client", "web", "api", "app", "test", "testing", "key", "keys", "loop",
    "tree", "trees", "list", "lists", "map", "maps", "set", "sets", "table", "tables", "layer", "layers",
    "level", "levels", "block", "blocks", "call", "calls", "time", "base", "core",
    "modern", "standard", "fast", "safe", "unsafe", "static", "dynamic", "global", "local", "shared",
    "native", "language", "library", "framework", "protocol", "architecture",
    "interface", "interfaces", "pattern", "patterns", "method", "methods", "property", "properties",
    "variable", "variables", "array", "arrays", "string", "strings", "number",
    "integer", "float", "boolean", "struct", "enum", "impl", "async", "await", "return",
    "check", "checking", "control", "flow", "graph", "node", "nodes", "edge", "edges", "vector", "vectors",
    "matrix", "matrices", "linear", "optimization", "learning", "network", "networks", "deep",
    "security", "attack", "attacks", "defense", "vulnerability", "vulnerabilities", "service", "services",
    "stream", "streams", "event", "events",
    "instruction", "instructions",
    "program", "execution", "virtual", "physical", "address", "addresses", "offset", "offsets",
    "machine", "supervisor", "basis", "rank", "norm", "metric", "gram", "schmidt", "rotations",
    "frame", "script", "scripts", "query", "queries",
    "hệ", "thống", "bộ", "nhớ", "cơ", "chế", "kiểu", "dữ", "liệu", "hàm", "lớp", "đối", "tượng", "mô", "hình",
    "cấu", "trúc", "thuật", "toán", "mạng", "bảo", "mật", "tối", "ưu", "hóa", "phân", "tích", "kiến", "trúc",
    "chương", "phần", "ngôn", "ngữ", "lập", "trình", "biên", "dịch", "thực", "thi", "tiến", "luồng",
}

PURE_ACRONYM_RE = re.compile(r"^[A-Z][A-Z0-9]{1,5}$")
MIXED_COLLIDE_CS = {"CoW", "RoPE", "OoO", "SoA", "AoS", "Smi", "L1d", "L1i", "W^X", "Drop", "Pod", "Eio", "MoE"}

TRAILING_NOISE_SUFFIXES = (
    " Byte Order",
    " Floating-Point",
    " Register",
    " CSR",
    " Instruction Prefixes",
    " Addressing Bytes",
)


def extract_term_match_phrases(term_obj):
    out = []
    seen = set()

    def add(raw_s, from_alias=False):
        s = re.sub(r"\s+", " ", (raw_s or "").strip(" \t\n\r—–-:;,./()[]\"'"))
        if not s or len(s) < 2 or len(s) > 54:
            return
        low = s.lower()
        if low in seen or low in GLOSSARY_STOPWORDS:
            return
        if " " not in s:
            if from_alias:
                if len(s) == 2 and not PURE_ACRONYM_RE.match(s):
                    return
            else:
                if len(s) < 3:
                    return
                is_upper_or_mixed = bool(re.search(r"[A-Z]{2,}|[a-z][A-Z]|[0-9_.<>/#+-]", s))
                is_long_en_tech = bool(re.match(r"^[A-Za-z]{8,}$", s))
                if not (is_upper_or_mixed or is_long_en_tech):
                    return
        seen.add(low)
        out.append(s)

    for alias in term_obj.get("aliases", []):
        add(alias, from_alias=True)

    raw_vi = term_obj.get("term", "")
    raw_en = term_obj.get("en", "")
    for src in (raw_vi, raw_en):
        base = re.sub(r"\([^)]*\)", "", src).strip()
        for part in re.split(r"\s*(?:/|&|,|\s+—\s+|\s+–\s+|\s+vs\.?\s+|\s+và\s+)\s*", base):
            if 1 <= len(part.split()) <= 6:
                add(part)
                for suf in TRAILING_NOISE_SUFFIXES:
                    if part.endswith(suf):
                        add(part[: -len(suf)])
        for paren in re.findall(r"\(([^)]+)\)", src):
            for part in re.split(r"\s*(?:/|&|,|;|\s+—\s+|\s+–\s+|\s+vs\.?\s+|\s+và\s+)\s*", paren):
                if 1 <= len(part.split()) <= 6:
                    add(part)
                    for suf in TRAILING_NOISE_SUFFIXES:
                        if part.endswith(suf):
                            add(part[: -len(suf)])

    out.sort(key=lambda x: (-len(x), x))
    return out[:18]


def build_book(book_dir, global_search, chapter_corpus):
    with open(os.path.join(book_dir, "meta.json"), "r", encoding="utf-8") as f:
        cfg = json.load(f)

    book_id = cfg["id"]
    book_tags = cfg.get("tags", [])
    book_type = cfg.get("type", "book")
    diagram_figs = set(cfg.get("diagramFigs", []))

    out_data_dir = os.path.join(DOCS_DIR, "data", "books", book_id)
    out_ch_dir = os.path.join(out_data_dir, "chapters")
    os.makedirs(out_ch_dir, exist_ok=True)

    # Copy figures as WebP
    dst_fig_dir = os.path.join(DOCS_DIR, "assets", "books", book_id, "figures")
    copy_figures_as_webp(os.path.join(book_dir, "figures"), dst_fig_dir)

    has_glossary = False
    glossary_count = 0
    glossary_search_entries = []
    src_glossary = os.path.join(book_dir, "glossary.json")
    if os.path.exists(src_glossary):
        with open(src_glossary, "r", encoding="utf-8") as f:
            g_data = json.load(f)
        for gt in g_data.get("terms", []):
            gt["matchTerms"] = extract_term_match_phrases(gt)
            glossary_search_entries.append({
                "kind": "book-glossary",
                "termId": gt.get("id", ""),
                "bookId": book_id,
                "bookTitle": cfg["title"],
                "tags": book_tags,
                "type": "glossary",
                "chapterId": (gt.get("chapters") or [""])[0],
                "chapterLabel": f"Từ điển sách · {gt.get('category', 'Thuật ngữ')}",
                "title": gt.get("term", ""),
                "heading": f"{gt.get('term', '')} ({gt.get('en', '')})",
                "headingId": gt.get("id", ""),
                "text": f"{gt.get('en', '')} — {gt.get('summary', '')} {gt.get('deepDive', '')}"[:900],
            })
        glossary_count = len(g_data.get("terms", []))
        with open(os.path.join(out_data_dir, "glossary.json"), "w", encoding="utf-8") as f:
            json.dump(g_data, f, ensure_ascii=False, indent=2)
        has_glossary = True

    has_updates = False
    src_updates = os.path.join(book_dir, "updates.json")
    if os.path.exists(src_updates):
        with open(src_updates, "r", encoding="utf-8") as f:
            upd_raw = json.load(f)
        with open(os.path.join(out_data_dir, "updates.json"), "w", encoding="utf-8") as f:
            json.dump(normalize_updates(upd_raw), f, ensure_ascii=False, indent=2)
        has_updates = True

    chapters_cfg = cfg.get("chapters", [])
    manifest_chapters = []
    book_search = []
    total_words = 0
    total_concepts = 0
    total_modern = 0
    total_figures = 0

    for ch in chapters_cfg:
        ch_id = ch["id"]
        md_path = os.path.join(book_dir, "chapters", ch["file"])
        if not os.path.exists(md_path):
            raise FileNotFoundError(f"[{book_id}] Missing chapter markdown: {md_path}")

        with open(md_path, "r", encoding="utf-8") as f:
            raw_md = f.read()

        raw_md = re.sub(r"^\s*#\s+[^\n]+\n+", "", raw_md)
        processed_md, concept_cnt, modern_cnt = process_custom_blocks(raw_md)
        processed_md = preprocess_code_blocks(processed_md)
        math_store = []
        processed_md = protect_math(processed_md, math_store)
        html_raw = markdown.markdown(processed_md, extensions=["tables", "sane_lists"], output_format="html5")
        html_raw = restore_math(html_raw, math_store)
        html_final, toc = postprocess_html(html_raw, book_id, diagram_figs)

        fig_cnt = len(re.findall(r"<figure\b", html_final))
        plain_text = " ".join(re.sub(r"<[^>]+>", " ", html_final).split())
        word_count = len(plain_text.split())

        total_words += word_count
        total_concepts += concept_cnt
        total_modern += modern_cnt
        total_figures += fig_cnt

        ch_payload = {
            "bookId": book_id,
            "id": ch_id,
            "shortLabel": ch["shortLabel"],
            "title": ch["title"],
            "titleEn": ch.get("titleEn", ""),
            "part": ch.get("part", "Nội dung"),
            "status2026": ch.get("status2026", "valid"),
            "wordCount": word_count,
            "conceptCount": concept_cnt,
            "modernCount": modern_cnt,
            "toc": toc,
            "html": html_final,
        }
        with open(os.path.join(out_ch_dir, f"ch{ch_id}.json"), "w", encoding="utf-8") as f:
            json.dump(ch_payload, f, ensure_ascii=False)

        manifest_chapters.append({
            "id": ch_id,
            "shortLabel": ch["shortLabel"],
            "title": ch["title"],
            "titleEn": ch.get("titleEn", ""),
            "part": ch.get("part", "Nội dung"),
            "status2026": ch.get("status2026", "valid"),
            "wordCount": word_count,
            "conceptCount": concept_cnt,
            "modernCount": modern_cnt,
        })

        chunks = extract_search_chunks(book_id, cfg["title"], book_tags, book_type, ch_id, ch["shortLabel"], ch["title"], html_final)
        book_search.extend(chunks)
        global_search.extend(chunks)

        chapter_corpus.append({
            "bookId": book_id,
            "bookTitle": cfg["title"],
            "chapterId": ch_id,
            "shortLabel": ch["shortLabel"],
            "chapterTitle": ch["title"],
            "plain": plain_text,
            "plainLower": plain_text.lower(),
        })
        print(f"  [{book_id}] ch{ch_id}.json | {word_count:6d} words | {concept_cnt:2d} concepts | {modern_cnt:2d} 2026 | {fig_cnt} figs")

    doc_kind = cfg.get("docKind") or (
        "domain-guide" if book_type == "domain-guide"
        else ("language" if book_type == "language" else "adapted-book")
    )
    level = cfg.get("level", "beginner" if doc_kind == "language" else "intermediate")
    prerequisites = cfg.get("prerequisites", [])

    manifest = {
        "id": book_id,
        "title": cfg["title"],
        "titleEn": cfg.get("titleEn", ""),
        "author": cfg.get("author", ""),
        "publisher": cfg.get("publisher", ""),
        "publishedYear": cfg.get("publishedYear"),
        "analysisYear": cfg.get("analysisYear", 2026),
        "type": book_type,
        "docKind": doc_kind,
        "level": level,
        "prerequisites": prerequisites,
        "lang": cfg.get("lang", "en"),
        "tags": book_tags,
        "category": cfg.get("category", "Kỹ thuật"),
        "pages": cfg.get("pages", 0),
        "sourceUrl": cfg.get("sourceUrl", ""),
        "summary": cfg.get("summary", ""),
        "partDescriptions": cfg.get("partDescriptions", {}),
        "hasGlossary": has_glossary,
        "glossaryCount": glossary_count,
        "hasUpdates": has_updates,
        "totalWords": total_words,
        "totalConcepts": total_concepts,
        "totalModern": total_modern,
        "totalFigures": total_figures,
        "chapters": manifest_chapters,
    }
    with open(os.path.join(out_data_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    book_search.extend(glossary_search_entries)
    global_search.extend(glossary_search_entries)

    with open(os.path.join(out_data_dir, "search-index.json"), "w", encoding="utf-8") as f:
        json.dump(book_search, f, ensure_ascii=False)

    return {
        "id": book_id,
        "title": cfg["title"],
        "titleEn": cfg.get("titleEn", ""),
        "author": cfg.get("author", ""),
        "publisher": cfg.get("publisher", ""),
        "publishedYear": cfg.get("publishedYear"),
        "analysisYear": cfg.get("analysisYear", 2026),
        "type": book_type,
        "docKind": doc_kind,
        "level": level,
        "prerequisites": prerequisites,
        "lang": cfg.get("lang", "en"),
        "tags": book_tags,
        "category": cfg.get("category", "Kỹ thuật"),
        "pages": cfg.get("pages", 0),
        "sourceUrl": cfg.get("sourceUrl", ""),
        "summary": cfg.get("summary", ""),
        "hasGlossary": has_glossary,
        "glossaryCount": glossary_count,
        "hasUpdates": has_updates,
        "firstChapterId": manifest_chapters[0]["id"] if manifest_chapters else "01",
        "chapterCount": len(manifest_chapters),
        "totalWords": total_words,
        "totalConcepts": total_concepts,
        "totalModern": total_modern,
        "totalFigures": total_figures,
    }


def build_shared_glossary(chapter_corpus, global_search):
    if not os.path.exists(SHARED_GLOSSARY_FILE):
        return 0
    with open(SHARED_GLOSSARY_FILE, "r", encoding="utf-8") as f:
        sg = json.load(f)

    total_backlinks = 0
    for term in sg.get("terms", []):
        # Precompute clean matchTerms for O(text) 2-Regex frontend highlighting
        term["matchTerms"] = extract_term_match_phrases(term)
        keywords = list(dict.fromkeys(
            [term.get("en", "")] + list(term.get("aliases", [])) + list(term["matchTerms"])
        ))
        patterns = []
        for kw in keywords:
            kw_s = (kw or "").strip()
            if len(kw_s) < 2 or kw_s.lower() in GLOSSARY_STOPWORDS:
                continue
            kw_cs = bool(PURE_ACRONYM_RE.match(kw_s) or kw_s in MIXED_COLLIDE_CS)
            flags = 0 if kw_cs else re.IGNORECASE
            esc = re.escape(kw_s)
            if re.match(r"^[A-Za-z0-9_+-]+$", kw_s):
                patterns.append(re.compile(rf"(?<![A-Za-z0-9_]){esc}(?![A-Za-z0-9_])", flags))
            else:
                patterns.append(re.compile(rf"(?<!\w){esc}(?!\w)", flags))

        book_map = {}
        for ch in chapter_corpus:
            if any(p.search(ch["plain"]) for p in patterns):
                bid = ch["bookId"]
                if bid not in book_map:
                    book_map[bid] = {"bookId": bid, "bookTitle": ch["bookTitle"], "chapters": []}
                book_map[bid]["chapters"].append({
                    "id": ch["chapterId"],
                    "shortLabel": ch["shortLabel"],
                    "title": ch["chapterTitle"],
                })
                total_backlinks += 1

        term["backlinks"] = list(book_map.values())

    out_path = os.path.join(DOCS_DIR, "data", "shared-glossary.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(sg, f, ensure_ascii=False, indent=2)
    print(f"Built shared-glossary.json | {len(sg.get('terms', []))} terms | {total_backlinks} chapter backlinks")
    return len(sg.get("terms", []))


def copy_frontend_sources():
    for stale in ["styles.css", "app.js", "css", "js", "labs", "icons", "manifest.webmanifest", "sw.js"]:
        p = os.path.join(DOCS_DIR, stale)
        if os.path.isdir(p):
            shutil.rmtree(p)
        elif os.path.isfile(p):
            os.remove(p)

    shutil.copy2(os.path.join(SRC_DIR, "index.html"), os.path.join(DOCS_DIR, "index.html"))
    shutil.copytree(os.path.join(SRC_DIR, "css"), os.path.join(DOCS_DIR, "css"))
    shutil.copytree(os.path.join(SRC_DIR, "js"), os.path.join(DOCS_DIR, "js"))
    src_labs = os.path.join(SRC_DIR, "labs")
    if os.path.isdir(src_labs):
        shutil.copytree(src_labs, os.path.join(DOCS_DIR, "labs"), ignore=shutil.ignore_patterns("entries", "_books", ".tmp-*"))
    for leaked in (os.path.join(DOCS_DIR, "labs", "entries"), os.path.join(DOCS_DIR, "data", "glossary-entries")):
        if os.path.exists(leaked):
            shutil.rmtree(leaked)

    src_icons = os.path.join(SRC_DIR, "icons")
    if os.path.isdir(src_icons):
        shutil.copytree(src_icons, os.path.join(DOCS_DIR, "icons"))

    src_manifest = os.path.join(SRC_DIR, "manifest.webmanifest")
    if os.path.exists(src_manifest):
        shutil.copy2(src_manifest, os.path.join(DOCS_DIR, "manifest.webmanifest"))

    src_sw = os.path.join(SRC_DIR, "sw.js")
    if os.path.exists(src_sw):
        build_id = datetime.now().strftime("techdocs-%Y%m%d-%H%M%S")
        with open(src_sw, "r", encoding="utf-8") as f:
            sw_code = f.read().replace("__PWA_BUILD_ID__", build_id)
        with open(os.path.join(DOCS_DIR, "sw.js"), "w", encoding="utf-8") as f:
            f.write(sw_code)


def main():
    if not os.path.exists(BOOKS_DIR):
        raise FileNotFoundError(f"Missing {BOOKS_DIR} directory")

    os.makedirs(DOCS_DIR, exist_ok=True)
    for sub in ["data", "assets"]:
        p = os.path.join(DOCS_DIR, sub)
        if os.path.exists(p):
            shutil.rmtree(p)
        os.makedirs(p, exist_ok=True)

    copy_frontend_sources()

    with open(os.path.join(DOCS_DIR, ".nojekyll"), "w", encoding="utf-8") as f:
        f.write("")

    sources_order = []
    if os.path.exists(SOURCES_FILE):
        shutil.copy2(SOURCES_FILE, os.path.join(DOCS_DIR, "data", "sources.json"))
        with open(SOURCES_FILE, "r", encoding="utf-8") as f:
            sources_reg = json.load(f)
            sources_order = [s["id"] for s in sources_reg.get("sources", [])]

    global_search = []
    chapter_corpus = []
    catalog_books = []

    entries = [
        e for e in sorted(os.listdir(BOOKS_DIR))
        if not e.startswith("_") and not e.startswith(".")
        and os.path.isdir(os.path.join(BOOKS_DIR, e))
        and os.path.exists(os.path.join(BOOKS_DIR, e, "meta.json"))
    ]
    entries.sort(key=lambda x: sources_order.index(x) if x in sources_order else 999)

    for entry in entries:
        print(f"Building book: {entry}")
        catalog_books.append(build_book(os.path.join(BOOKS_DIR, entry), global_search, chapter_corpus))

    shared_term_count = build_shared_glossary(chapter_corpus, global_search)

    with open(os.path.join(DOCS_DIR, "data", "global-search.json"), "w", encoding="utf-8") as f:
        json.dump(global_search, f, ensure_ascii=False)

    tag_counts = {}
    for b in catalog_books:
        for t in b.get("tags", []):
            tag_counts[t] = tag_counts.get(t, 0) + 1

    catalog = {
        "siteName": "TechDocs Archive",
        "siteSubtitle": "Thư viện Tri thức Kỹ thuật Đa Tài liệu",
        "totalBooks": len(catalog_books),
        "totalChapters": sum(b["chapterCount"] for b in catalog_books),
        "totalWords": sum(b["totalWords"] for b in catalog_books),
        "totalConcepts": sum(b["totalConcepts"] for b in catalog_books),
        "totalModern": sum(b["totalModern"] for b in catalog_books),
        "totalFigures": sum(b["totalFigures"] for b in catalog_books),
        "sharedGlossaryCount": shared_term_count,
        "tagCounts": tag_counts,
        "books": catalog_books,
    }
    with open(os.path.join(DOCS_DIR, "data", "catalog.json"), "w", encoding="utf-8") as f:
        json.dump(catalog, f, ensure_ascii=False, indent=2)

    print(f"\nDONE: {len(catalog_books)} book(s), {catalog['totalChapters']} chapters, {catalog['totalWords']:,} words, {len(global_search)} search chunks.")


if __name__ == "__main__":
    main()
