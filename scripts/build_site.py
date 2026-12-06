import json
import os
import re
import shutil
import unicodedata
import markdown
from pygments import highlight
from pygments.lexers import get_lexer_by_name, TextLexer
from pygments.formatters import HtmlFormatter

CHAPTER_DEFS = [
    ("00", "00-front-matter.md", "Mở đầu", "Lời tựa, Cảm ơn & Giới thiệu", "Foreword, Acknowledgments & Introduction", "Mở đầu", "evolved"),
    ("01", "01-cheat-engine.md", "Ch.01", "Chương 1: Quét Bộ nhớ với Cheat Engine", "Chapter 1: Scanning Memory Using Cheat Engine", "Phần 1: Bộ công cụ Chuyên dụng", "evolved"),
    ("02", "02-ollydbg.md", "Ch.02", "Chương 2: Gỡ lỗi Game với OllyDbg", "Chapter 2: Debugging Games with OllyDbg", "Phần 1: Bộ công cụ Chuyên dụng", "obsolete"),
    ("03", "03-reconnaissance.md", "Ch.03", "Chương 3: Trinh sát Tiến trình với Process Monitor & Process Explorer", "Chapter 3: Reconnaissance with Process Monitor and Process Explorer", "Phần 1: Bộ công cụ Chuyên dụng", "evolved"),
    ("04", "04-code-to-memory.md", "Ch.04", "Chương 4: Từ Mã nguồn đến Bộ nhớ & Nhập môn Hợp ngữ x86", "Chapter 4: From Code to Memory: A General Primer", "Phần 2: Giải phẫu Trò chơi", "evolved"),
    ("05", "05-memory-forensics.md", "Ch.05", "Chương 5: Pháp y Bộ nhớ Nâng cao & Cấu trúc STL", "Chapter 5: Advanced Memory Forensics", "Phần 2: Giải phẫu Trò chơi", "evolved"),
    ("06", "06-reading-writing-memory.md", "Ch.06", "Chương 6: Đọc/Ghi Bộ nhớ Game, Bảo vệ Trang nhớ & ASLR", "Chapter 6: Reading from and Writing to Game Memory", "Phần 2: Giải phẫu Trò chơi", "obsolete"),
    ("07", "07-code-injection.md", "Ch.07", "Chương 7: Tiêm Mã lệnh (Code Injection)", "Chapter 7: Code Injection", "Phần 3: Điều khiển Tiến trình", "obsolete"),
    ("08", "08-control-flow.md", "Ch.08", "Chương 8: Thao túng Luồng Điều khiển (Hooking)", "Chapter 8: Manipulating Control Flow in a Game", "Phần 3: Điều khiển Tiến trình", "obsolete"),
    ("09", "09-esp-hacks.md", "Ch.09", "Chương 9: Kỹ thuật ESP Xuyên Sương mù", "Chapter 9: Using Extrasensory Perception to Ward Off Fog of War", "Phần 4: Chế tạo Bot Tự hành", "evolved"),
    ("10", "10-responsive-hacks.md", "Ch.10", "Chương 10: Hack Phản xạ Tự động", "Chapter 10: Responsive Hacks", "Phần 4: Chế tạo Bot Tự hành", "evolved"),
    ("11", "11-autonomous-bots.md", "Ch.11", "Chương 11: Xây dựng Bot Tự hành Hoàn chỉnh", "Chapter 11: Putting It All Together: Writing Autonomous Bots", "Phần 4: Chế tạo Bot Tự hành", "valid"),
    ("12", "12-staying-hidden.md", "Ch.12", "Chương 12: Ẩn mình & Cuộc chiến Anti-Cheat", "Chapter 12: Staying Hidden", "Phần 4: Chế tạo Bot Tự hành", "obsolete"),
]

STATUS_LABELS = {
    "valid": "Còn nguyên giá trị nền tảng",
    "evolved": "Đã tiến hóa công cụ & kiến trúc",
    "obsolete": "Đã lỗi thời trước Anti-Cheat 2026",
}

def slugify(text):
    text = text.replace("đ", "d").replace("Đ", "D")
    nfkd = unicodedata.normalize("NFKD", text)
    ascii_str = "".join(c for c in nfkd if not unicodedata.combining(c))
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", ascii_str).strip("-").lower()
    return slug or "section"

def protect_math(text, math_store):
    # Skip HTML code blocks already rendered (<div class="code-wrapper">...</div>) and inline `...` spans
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
        # Block math $$...$$
        seg = re.sub(r"\$\$(.+?)\$\$", lambda m: store_match(f"$${m.group(1)}$$"), seg, flags=re.DOTALL)
        # Inline math $...$ on single line without leading/trailing space
        seg = re.sub(r"(?<!\$)\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\$)", lambda m: store_match(f"${m.group(1)}$"), seg)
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
    pattern = re.compile(r"^```([a-zA-Z0-9_+-]*)[ \t]*\r?\n(.*?)^```[ \t]*$", re.MULTILINE | re.DOTALL)
    formatter = HtmlFormatter(nowrap=False, cssclass="codehilite")

    def repl(match):
        lang = (match.group(1) or "text").strip().lower()
        code = match.group(2)
        lang_map = {"asm": "nasm", "x86": "nasm", "c++": "cpp", "c": "c"}
        lex_name = lang_map.get(lang, lang)
        try:
            lexer = get_lexer_by_name(lex_name, stripall=False)
        except Exception:
            lexer = TextLexer()
        highlighted = highlight(code, lexer, formatter)
        label = escape_html_attr(lang.upper() or "TEXT")
        return (
            f'\n<div class="code-wrapper">\n'
            f'  <div class="code-bar"><span>{label}</span><button type="button" class="copy-code-btn">Sao chép</button></div>\n'
            f'  <div class="code-scroll">{highlighted}</div>\n'
            f'</div>\n'
        )

    return pattern.sub(repl, md_text)

def escape_html_attr(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")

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
            # Consume closing :::
            if i < len(lines) and lines[i].strip() == ":::":
                i += 1

            body_md = "\n".join(body_lines)
            body_md = preprocess_code_blocks(body_md)
            body_html = render_md_fragment(body_md)

            badge_html = ""
            title_text = header_raw
            if kind == "concept":
                concept_count += 1
                if not title_text:
                    title_text = "Giải nghĩa Khái niệm Kỹ thuật"
            elif kind == "modern2026":
                modern_count += 1
                status = "evolved"
                sm = re.search(r"\|\s*status\s*=\s*(valid|evolved|obsolete)", header_raw)
                if sm:
                    status = sm.group(1)
                    title_text = header_raw[:sm.start()].strip()
                badge_label = STATUS_LABELS.get(status, STATUS_LABELS["evolved"])
                badge_html = f'<span class="status-badge status-{status}">{badge_label}</span>'
            elif kind == "note":
                if not title_text:
                    title_text = "Ghi chú từ tác giả"
            elif kind == "tip":
                if not title_text:
                    title_text = "Bài thực hành / Mẹo kỹ thuật"
            elif kind == "warning":
                if not title_text:
                    title_text = "Cảnh báo kỹ thuật"

            block_html = (
                f'\n<div class="callout callout-{kind}">\n'
                f'  <div class="callout-header"><span>{escape_html_attr(title_text)}</span>{badge_html}</div>\n'
                f'  <div class="callout-body">{body_html}</div>\n'
                f'</div>\n'
            )
            out_lines.append(block_html)
            continue

        out_lines.append(line)
        i += 1

    return "\n".join(out_lines), concept_count, modern_count

def postprocess_html(html_text):
    # 1. Assign unique IDs to h2 and h3 and collect TOC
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
        return f'<h{level} id="{hid}">{inner}</h{level}>'

    html_text = re.sub(r"<h([23])>(.*?)</h\1>", heading_repl, html_text, flags=re.DOTALL)

    # 2. Wrap standalone <img> tags in <figure class="book-figure">
    def img_repl(match):
        attrs = match.group(1)
        alt_m = re.search(r'alt="([^"]*)"', attrs)
        alt_txt = alt_m.group(1) if alt_m else ""
        src_m = re.search(r'src="([^"]*)"', attrs)
        src_txt = src_m.group(1) if src_m else ""
        return (
            f'<figure class="book-figure">'
            f'<div class="figure-img-frame" title="Nhấn để phóng to"><img src="{src_txt}" alt="{alt_txt}" loading="lazy" /></div>'
            f'<figcaption>{alt_txt}</figcaption>'
            f'</figure>'
        )

    html_text = re.sub(r"<p>\s*<img\s+([^>]+?)/?>\s*</p>", img_repl, html_text)

    # 3. Wrap <table> in <div class="table-scroll">
    html_text = re.sub(r"(<table\b.*?</table>)", r'<div class="table-scroll">\1</div>', html_text, flags=re.DOTALL)

    return html_text, toc

def extract_search_chunks(ch_id, ch_label, ch_title, html_text):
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
                "chapterId": ch_id,
                "chapterLabel": ch_label,
                "title": ch_title,
                "heading": current_heading,
                "headingId": current_hid,
                "text": plain[:1800],
            })

    for part in parts:
        hm = re.match(r'<h[23]\s+id="([^"]+)">(.*?)</h[23]>', part, flags=re.DOTALL)
        if hm:
            flush()
            buf = []
            current_hid = hm.group(1)
            current_heading = re.sub(r"<[^>]+>", "", hm.group(2)).strip()
        else:
            buf.append(part)
    flush()
    return chunks

def main():
    docs_dir = "docs"
    data_dir = os.path.join(docs_dir, "data")
    ch_out_dir = os.path.join(data_dir, "chapters")
    os.makedirs(ch_out_dir, exist_ok=True)

    # Copy static frontend files
    for fname in ["index.html", "styles.css", "app.js"]:
        shutil.copy2(os.path.join("src", fname), os.path.join(docs_dir, fname))

    # Create .nojekyll for GitHub Pages
    with open(os.path.join(docs_dir, ".nojekyll"), "w", encoding="utf-8") as f:
        f.write("")

    # Copy global JSON datasets
    for gname in ["glossary.json", "landscape2026.json"]:
        shutil.copy2(os.path.join("content", gname), os.path.join(data_dir, gname))

    manifest_chapters = []
    search_index = []
    total_words = 0
    total_concepts = 0
    total_modern = 0

    for ch_id, fname, short_label, title_vi, title_en, part_name, status2026 in CHAPTER_DEFS:
        md_path = os.path.join("content", "chapters", fname)
        if not os.path.exists(md_path):
            raise FileNotFoundError(f"Thiếu file chương: {md_path}")

        with open(md_path, "r", encoding="utf-8") as f:
            raw_md = f.read()

        # Strip optional leading single H1 if author included one (header renders H1)
        raw_md = re.sub(r"^\s*#\s+[^\n]+\n+", "", raw_md)

        processed_md, concept_cnt, modern_cnt = process_custom_blocks(raw_md)
        processed_md = preprocess_code_blocks(processed_md)
        math_store = []
        processed_md = protect_math(processed_md, math_store)
        html_raw = markdown.markdown(processed_md, extensions=["tables", "sane_lists"], output_format="html5")
        html_raw = restore_math(html_raw, math_store)
        html_final, toc = postprocess_html(html_raw)

        plain_text = " ".join(re.sub(r"<[^>]+>", " ", html_final).split())
        word_count = len(plain_text.split())

        total_words += word_count
        total_concepts += concept_cnt
        total_modern += modern_cnt

        ch_payload = {
            "id": ch_id,
            "shortLabel": short_label,
            "title": title_vi,
            "titleEn": title_en,
            "part": part_name,
            "status2026": status2026,
            "wordCount": word_count,
            "conceptCount": concept_cnt,
            "modernCount": modern_cnt,
            "toc": toc,
            "html": html_final,
        }
        with open(os.path.join(ch_out_dir, f"ch{ch_id}.json"), "w", encoding="utf-8") as f:
            json.dump(ch_payload, f, ensure_ascii=False)

        manifest_chapters.append({
            "id": ch_id,
            "shortLabel": short_label,
            "title": title_vi,
            "titleEn": title_en,
            "part": part_name,
            "status2026": status2026,
            "wordCount": word_count,
            "conceptCount": concept_cnt,
            "modernCount": modern_cnt,
        })

        search_index.extend(extract_search_chunks(ch_id, short_label, title_vi, html_final))
        print(f"Built ch{ch_id}.json | {word_count:6d} words | {concept_cnt} concepts | {modern_cnt} modern2026 | {len(toc)} toc items")

    manifest = {
        "bookTitle": "Game Hacking: Developing Autonomous Bots for Online Games",
        "author": "Nick Cano",
        "publishedYear": 2016,
        "analysisYear": 2026,
        "totalWords": total_words,
        "totalConcepts": total_concepts,
        "totalModern": total_modern,
        "chapters": manifest_chapters,
    }
    with open(os.path.join(data_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    with open(os.path.join(data_dir, "search-index.json"), "w", encoding="utf-8") as f:
        json.dump(search_index, f, ensure_ascii=False)

    print(f"\nDONE: {len(manifest_chapters)} chapters, {total_words} words total, {total_concepts} concepts, {total_modern} 2026 analyses.")

if __name__ == "__main__":
    main()
