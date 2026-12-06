import json
import os
import re
import shutil
import unicodedata
import markdown
from pygments import highlight
from pygments.lexers import get_lexer_by_name, TextLexer
from pygments.formatters import HtmlFormatter

LIBRARY_DIR = "library"
DOCS_DIR = "docs"

STATUS_LABELS = {
    "valid": "Còn nguyên giá trị",
    "evolved": "Tiến hóa / Cập nhật mới",
    "obsolete": "Lỗi thời trước chuẩn mới",
}

CALLOUT_META = {
    "note": (
        "GHI CHÚ TÁC GIẢ",
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
    ),
    "concept": (
        "GIẢI NGHĨA KỸ THUẬT",
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/></svg>'
    ),
    "modern2026": (
        "ĐỐI CHIẾU HIỆN ĐẠI",
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>'
    ),
    "tip": (
        "THỰC HÀNH & MẸO KỸ THUẬT",
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>'
    ),
    "warning": (
        "CẢNH BÁO KỸ THUẬT",
        '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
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
        seg = re.sub(r"\$\$(.+?)\$\$", lambda m: store_match(f"$${m.group(1)}$$"), seg, flags=re.DOTALL)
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
    pretty_map = {
        "cpp": "C++", "c++": "C++", "c": "C",
        "nasm": "x86 Assembly", "asm": "x86 Assembly", "x86": "x86 Assembly",
        "lua": "Lua", "python": "Python", "bash": "Shell",
        "text": "Output / Memory", "": "Plain Text",
    }

    def repl(match):
        lang = (match.group(1) or "").strip().lower()
        code = match.group(2)
        lang_map = {"asm": "nasm", "x86": "nasm", "c++": "cpp", "c": "c"}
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
            f'    <button type="button" class="copy-code-btn">{COPY_SVG}<span>Sao chép</span></button>\n'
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
                title_text = re.sub(r"^Giải nghĩa\s*(Khái niệm)?\s*Kỹ thuật\s*:\s*", "", title_text, flags=re.IGNORECASE).strip()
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

def postprocess_html(html_text, doc_id, diagram_figs):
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

        # Rewrite relative ./assets/... to ./assets/<doc_id>/...
        if src_txt.startswith("./assets/") and not src_txt.startswith(f"./assets/{doc_id}/"):
            rel_sub = src_txt[len("./assets/"):]
            src_txt = f"./assets/{doc_id}/{rel_sub}"

        fname = os.path.basename(src_txt)
        fig_cls = "is-diagram" if fname in diagram_figs else "is-screenshot"
        cap_badge = ""
        cap_body = alt_txt
        cm = re.match(r"^(Hình\s+\d+-\d+)\s*:\s*(.*)$", alt_txt)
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

def extract_search_chunks(doc_id, ch_id, ch_label, ch_title, html_text):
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
                "docId": doc_id,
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
            heading_clean = re.sub(r'<a class="heading-anchor".*?</a>', "", hm.group(2), flags=re.DOTALL)
            current_heading = re.sub(r"<[^>]+>", "", heading_clean).strip()
        else:
            buf.append(part)
    flush()
    return chunks

def discover_chapters(doc_dir, cfg):
    chapters = cfg.get("chapters")
    if chapters:
        return chapters
    # Fallback: auto-discover chapters/*.md if not listed in doc.json
    ch_dir = os.path.join(doc_dir, "chapters")
    discovered = []
    for idx, fname in enumerate(sorted(os.listdir(ch_dir)), 1):
        if not fname.endswith(".md"):
            continue
        cid = f"{idx:02d}"
        title = os.path.splitext(fname)[0]
        with open(os.path.join(ch_dir, fname), "r", encoding="utf-8") as f:
            first_line = f.readline().strip()
            if first_line.startswith("#"):
                title = first_line.lstrip("#").strip()
        discovered.append({
            "id": cid,
            "file": fname,
            "shortLabel": f"Ch.{cid}",
            "title": title,
            "titleEn": "",
            "part": "Nội dung chính",
            "status2026": "valid",
        })
    return discovered

def build_document(doc_dir):
    with open(os.path.join(doc_dir, "doc.json"), "r", encoding="utf-8") as f:
        cfg = json.load(f)

    doc_id = cfg["id"]
    diagram_figs = set(cfg.get("diagramFigs", []))
    out_data_dir = os.path.join(DOCS_DIR, "data", doc_id)
    out_ch_dir = os.path.join(out_data_dir, "chapters")
    os.makedirs(out_ch_dir, exist_ok=True)

    # Copy doc assets if present
    src_assets = os.path.join(doc_dir, "assets")
    if os.path.exists(src_assets):
        dst_assets = os.path.join(DOCS_DIR, "assets", doc_id)
        shutil.copytree(src_assets, dst_assets, dirs_exist_ok=True)

    has_glossary = False
    src_glossary = os.path.join(doc_dir, "glossary.json")
    if os.path.exists(src_glossary):
        shutil.copy2(src_glossary, os.path.join(out_data_dir, "glossary.json"))
        has_glossary = True

    has_landscape = False
    src_landscape = os.path.join(doc_dir, "landscape.json")
    if os.path.exists(src_landscape):
        shutil.copy2(src_landscape, os.path.join(out_data_dir, "landscape.json"))
        has_landscape = True

    chapters_cfg = discover_chapters(doc_dir, cfg)
    manifest_chapters = []
    search_index = []
    total_words = 0
    total_concepts = 0
    total_modern = 0
    total_figures = 0

    for ch in chapters_cfg:
        ch_id = ch["id"]
        md_path = os.path.join(doc_dir, "chapters", ch["file"])
        if not os.path.exists(md_path):
            raise FileNotFoundError(f"[{doc_id}] Thiếu tệp chương: {md_path}")

        with open(md_path, "r", encoding="utf-8") as f:
            raw_md = f.read()

        raw_md = re.sub(r"^\s*#\s+[^\n]+\n+", "", raw_md)
        processed_md, concept_cnt, modern_cnt = process_custom_blocks(raw_md)
        processed_md = preprocess_code_blocks(processed_md)
        math_store = []
        processed_md = protect_math(processed_md, math_store)
        html_raw = markdown.markdown(processed_md, extensions=["tables", "sane_lists"], output_format="html5")
        html_raw = restore_math(html_raw, math_store)
        html_final, toc = postprocess_html(html_raw, doc_id, diagram_figs)

        fig_cnt = len(re.findall(r"<figure\b", html_final))
        plain_text = " ".join(re.sub(r"<[^>]+>", " ", html_final).split())
        word_count = len(plain_text.split())

        total_words += word_count
        total_concepts += concept_cnt
        total_modern += modern_cnt
        total_figures += fig_cnt

        ch_payload = {
            "docId": doc_id,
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

        search_index.extend(extract_search_chunks(doc_id, ch_id, ch["shortLabel"], ch["title"], html_final))
        print(f"  [{doc_id}] ch{ch_id}.json | {word_count:6d} words | {concept_cnt} concepts | {modern_cnt} analyses | {fig_cnt} figs")

    manifest = {
        "id": doc_id,
        "title": cfg["title"],
        "titleEn": cfg.get("titleEn", ""),
        "author": cfg.get("author", ""),
        "publisher": cfg.get("publisher", ""),
        "publishedYear": cfg.get("publishedYear"),
        "analysisYear": cfg.get("analysisYear"),
        "category": cfg.get("category", "Kỹ thuật"),
        "pages": cfg.get("pages", 0),
        "summary": cfg.get("summary", ""),
        "partDescriptions": cfg.get("partDescriptions", {}),
        "hasGlossary": has_glossary,
        "hasLandscape": has_landscape,
        "totalWords": total_words,
        "totalConcepts": total_concepts,
        "totalModern": total_modern,
        "totalFigures": total_figures,
        "chapters": manifest_chapters,
    }
    with open(os.path.join(out_data_dir, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    with open(os.path.join(out_data_dir, "search-index.json"), "w", encoding="utf-8") as f:
        json.dump(search_index, f, ensure_ascii=False)

    return {
        "id": doc_id,
        "title": cfg["title"],
        "titleEn": cfg.get("titleEn", ""),
        "author": cfg.get("author", ""),
        "publisher": cfg.get("publisher", ""),
        "publishedYear": cfg.get("publishedYear"),
        "analysisYear": cfg.get("analysisYear"),
        "category": cfg.get("category", "Kỹ thuật"),
        "pages": cfg.get("pages", 0),
        "summary": cfg.get("summary", ""),
        "hasGlossary": has_glossary,
        "hasLandscape": has_landscape,
        "chapterCount": len(manifest_chapters),
        "totalWords": total_words,
        "totalConcepts": total_concepts,
        "totalModern": total_modern,
        "totalFigures": total_figures,
    }

def main():
    if not os.path.exists(LIBRARY_DIR):
        raise FileNotFoundError("Missing library/ directory")

    # Clean generated docs/data and docs/assets so no stale files remain
    for sub in ["data", "assets"]:
        p = os.path.join(DOCS_DIR, sub)
        if os.path.exists(p):
            shutil.rmtree(p)
        os.makedirs(p, exist_ok=True)

    for fname in ["index.html", "styles.css", "app.js"]:
        shutil.copy2(os.path.join("src", fname), os.path.join(DOCS_DIR, fname))

    with open(os.path.join(DOCS_DIR, ".nojekyll"), "w", encoding="utf-8") as f:
        f.write("")

    catalog_docs = []
    for entry in sorted(os.listdir(LIBRARY_DIR)):
        if entry.startswith("_") or entry.startswith("."):
            continue
        doc_dir = os.path.join(LIBRARY_DIR, entry)
        if os.path.isdir(doc_dir) and os.path.exists(os.path.join(doc_dir, "doc.json")):
            print(f"Building document: {entry}")
            catalog_docs.append(build_document(doc_dir))

    catalog = {
        "siteName": "TechDocs Archive",
        "siteSubtitle": "Thư viện Dịch thuật & Chú giải Tài liệu Kỹ thuật",
        "totalDocuments": len(catalog_docs),
        "totalWords": sum(d["totalWords"] for d in catalog_docs),
        "totalConcepts": sum(d["totalConcepts"] for d in catalog_docs),
        "totalModern": sum(d["totalModern"] for d in catalog_docs),
        "documents": catalog_docs,
    }
    with open(os.path.join(DOCS_DIR, "data", "catalog.json"), "w", encoding="utf-8") as f:
        json.dump(catalog, f, ensure_ascii=False, indent=2)

    print(f"\nDONE: {len(catalog_docs)} document(s), {catalog['totalWords']:,} words total.")

if __name__ == "__main__":
    main()
