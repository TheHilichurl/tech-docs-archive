import json
import os
import re
import subprocess

from PIL import Image

DOCS_DIR = "docs"
CONTENT_DIR = "content"


def check_es_module(js_path):
    with open(js_path, "rb") as f:
        src = f.read()
    res = subprocess.run(
        ["node", "--input-type=module", "--check"],
        input=src,
        capture_output=True,
    )
    if res.returncode != 0:
        return res.stderr.decode("utf-8", errors="replace").strip()
    return None


def main():
    errors = []

    required = [
        ".nojekyll",
        "index.html",
        "css/tokens.css",
        "css/layout.css",
        "css/components.css",
        "css/reader.css",
        "js/main.js",
        "js/router.js",
        "js/marks.js",
        "js/search.js",
        "js/themes.js",
        "js/state.js",
        "js/views/catalog.js",
        "js/views/book.js",
        "js/views/reader.js",
        "data/catalog.json",
        "data/sources.json",
        "data/shared-glossary.json",
        "data/global-search.json",
    ]
    for rel in required:
        p = os.path.join(DOCS_DIR, rel.replace("/", os.sep))
        if not os.path.exists(p) or (rel != ".nojekyll" and os.path.getsize(p) == 0):
            errors.append(f"Missing or empty build artifact: {p}")

    # Check relative paths in index.html
    idx_path = os.path.join(DOCS_DIR, "index.html")
    if os.path.exists(idx_path):
        with open(idx_path, "r", encoding="utf-8") as f:
            idx_html = f.read()
        for bad in ['href="/', 'src="/']:
            if bad in idx_html:
                errors.append(f"Absolute root path detected in docs/index.html: {bad}")

    # Syntax-check every ES module under docs/js/
    js_root = os.path.join(DOCS_DIR, "js")
    js_count = 0
    for root, _, files in os.walk(js_root):
        for fn in files:
            if fn.endswith(".js"):
                js_count += 1
                full = os.path.join(root, fn)
                err = check_es_module(full)
                if err:
                    errors.append(f"JS ES module syntax error in {full}: {err}")
    print(f"Verified {js_count} ES modules via Node --input-type=module --check")

    # Verify shared glossary & backlinks
    with open(os.path.join(DOCS_DIR, "data", "shared-glossary.json"), "r", encoding="utf-8") as f:
        sg = json.load(f)
    linked_terms = sum(1 for t in sg.get("terms", []) if t.get("backlinks"))
    print(f"Verified shared-glossary.json | {len(sg.get('terms', []))} terms | {linked_terms} with auto-backlinks")
    if linked_terms == 0:
        errors.append("shared-glossary.json has zero auto-generated backlinks")

    # Verify catalog & every book + chapter + WebP image
    with open(os.path.join(DOCS_DIR, "data", "catalog.json"), "r", encoding="utf-8") as f:
        catalog = json.load(f)
    books = catalog.get("books", [])
    if not books:
        errors.append("Catalog contains zero compiled books")

    for book_entry in books:
        bid = book_entry["id"]
        bdata = os.path.join(DOCS_DIR, "data", "books", bid)
        with open(os.path.join(bdata, "manifest.json"), "r", encoding="utf-8") as f:
            manifest = json.load(f)

        if manifest.get("hasGlossary") and not os.path.exists(os.path.join(bdata, "glossary.json")):
            errors.append(f"[{bid}] Missing glossary.json")
        if manifest.get("hasUpdates") and not os.path.exists(os.path.join(bdata, "updates.json")):
            errors.append(f"[{bid}] Missing updates.json")

        chapters = manifest.get("chapters", [])
        if not chapters:
            errors.append(f"[{bid}] Zero chapters in manifest")

        total_words = 0
        referenced_imgs = 0
        for ch in chapters:
            cid = ch["id"]
            ch_path = os.path.join(bdata, "chapters", f"ch{cid}.json")
            if not os.path.exists(ch_path):
                errors.append(f"[{bid}] Missing chapter JSON: {ch_path}")
                continue
            with open(ch_path, "r", encoding="utf-8") as f:
                data = json.load(f)

            html = data.get("html", "")
            total_words += data.get("wordCount", 0)

            if ":::" in html or "```" in html:
                errors.append(f"[{bid}] Unrendered markdown marker (::: or ```) in ch{cid}.json")
            if "MATHPLACEHOLDER" in html:
                errors.append(f"[{bid}] Unrestored MATHPLACEHOLDER in ch{cid}.json")

            no_code = re.sub(r"<(pre|code)\b.*?</\1>", "", html, flags=re.DOTALL)
            for mm in re.finditer(r"(?<!\\)(?<!\$)\$(?!\s)([^$\n]+?)(?<!\\)(?<!\s)\$(?!\$)", no_code):
                if "<em>" in mm.group(1) or "</em>" in mm.group(1):
                    errors.append(f"[{bid}] Mangled LaTeX math containing <em> tag in ch{cid}.json: {mm.group(0)[:80]}")
                    break

            for m in re.finditer(r'src="([^"]+)"', html):
                src = m.group(1)
                if not src.startswith(f"./assets/books/{bid}/figures/"):
                    errors.append(f"[{bid}] Unexpected image path in ch{cid}: {src}")
                elif not src.endswith(".webp"):
                    errors.append(f"[{bid}] Non-WebP image referenced in ch{cid}: {src}")
                else:
                    disk_path = os.path.join(DOCS_DIR, src[2:].replace("/", os.sep))
                    referenced_imgs += 1
                    if not os.path.exists(disk_path) or os.path.getsize(disk_path) == 0:
                        errors.append(f"[{bid}] Broken image in ch{cid}: {disk_path}")
                    else:
                        with Image.open(disk_path) as im:
                            if im.width > 1400:
                                errors.append(f"[{bid}] WebP exceeds 1400px width ({im.width}px): {disk_path}")

        print(f"Verified [{bid}] | {len(chapters)} chapters | {total_words:,} words | {referenced_imgs} WebP refs")

    # Verify zero .png / .pdf files inside content/ or docs/
    for check_root in (CONTENT_DIR, DOCS_DIR):
        for root, _, files in os.walk(check_root):
            for fn in files:
                low = fn.lower()
                if low.endswith((".png", ".pdf", ".jpg", ".jpeg")):
                    errors.append(f"Forbidden raw/heavy file inside {check_root}: {os.path.join(root, fn)}")

    # Verify git won't commit raw_extract/ or .pdf
    st = subprocess.run(["git", "status", "--porcelain"], capture_output=True, text=True)
    for line in st.stdout.splitlines():
        path_part = line[3:].strip().strip('"')
        if path_part.startswith("raw_extract/") or path_part.lower().endswith(".pdf"):
            errors.append(f"Git status includes ignored/heavy artifact: {line}")

    if errors:
        for e in errors:
            print("ERROR:", e)
        raise SystemExit(1)

    print("ALL MULTI-DOC HUB CHECKS PASSED SUCCESSFULLY.")


if __name__ == "__main__":
    main()
