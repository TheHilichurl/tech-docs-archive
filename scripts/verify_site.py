import json
import os
import re
import subprocess

DOCS_DIR = "docs"
FIG_DIR = os.path.join(DOCS_DIR, "assets", "figures")

def main():
    errors = []
    warnings = []

    # 1. Check .nojekyll and core files
    for rel in [".nojekyll", "index.html", "styles.css", "app.js", "data/manifest.json", "data/glossary.json", "data/landscape2026.json", "data/search-index.json"]:
        p = os.path.join(DOCS_DIR, rel)
        if not os.path.exists(p) or (rel != ".nojekyll" and os.path.getsize(p) == 0):
            errors.append(f"Missing or empty file: {p}")

    # 2. Validate index.html uses relative paths
    with open(os.path.join(DOCS_DIR, "index.html"), "r", encoding="utf-8") as f:
        idx_html = f.read()
    for bad in ['href="/', 'src="/']:
        if bad in idx_html:
            errors.append(f"Absolute root path detected in index.html: {bad}")

    # 3. Validate JS syntax via node --check
    res = subprocess.run(["node", "--check", os.path.join(DOCS_DIR, "app.js")], capture_output=True, text=True)
    if res.returncode != 0:
        errors.append(f"JavaScript syntax error in app.js: {res.stderr}")

    # 4. Check 44 figures exist
    fig_files = [f for f in os.listdir(FIG_DIR) if f.endswith(".png") and os.path.getsize(os.path.join(FIG_DIR, f)) > 0]
    if len(fig_files) != 44:
        errors.append(f"Expected 44 figure PNGs, found {len(fig_files)}")

    # 5. Validate glossary terms count >= 60
    with open(os.path.join(DOCS_DIR, "data", "glossary.json"), "r", encoding="utf-8") as f:
        glossary = json.load(f)
    if len(glossary.get("terms", [])) < 60:
        errors.append(f"Glossary has {len(glossary.get('terms', []))} terms, expected >= 60")

    # 6. Validate manifest and all 13 chapters
    with open(os.path.join(DOCS_DIR, "data", "manifest.json"), "r", encoding="utf-8") as f:
        manifest = json.load(f)

    chapters = manifest.get("chapters", [])
    if len(chapters) != 13:
        errors.append(f"Expected 13 chapter entries in manifest, found {len(chapters)}")

    total_words = 0
    referenced_imgs = set()

    for ch in chapters:
        cid = ch["id"]
        ch_path = os.path.join(DOCS_DIR, "data", "chapters", f"ch{cid}.json")
        if not os.path.exists(ch_path):
            errors.append(f"Missing chapter JSON: {ch_path}")
            continue
        with open(ch_path, "r", encoding="utf-8") as f:
            data = json.load(f)

        html = data.get("html", "")
        wc = data.get("wordCount", 0)
        total_words += wc

        if wc < 1500:
            errors.append(f"Chapter {cid} word count suspiciously low ({wc})")
        if cid != "00":
            if data.get("conceptCount", 0) < 3:
                errors.append(f"Chapter {cid} has fewer than 3 concept callouts ({data.get('conceptCount')})")
            if data.get("modernCount", 0) < 2:
                errors.append(f"Chapter {cid} has fewer than 2 modern2026 callouts ({data.get('modernCount')})")

        if ":::" in html or "```" in html:
            errors.append(f"Unrendered markdown marker (':::' or '```') in ch{cid}.json")

        no_code = re.sub(r"<(pre|code)\b.*?</\1>", "", html, flags=re.DOTALL)
        if re.search(r"\$[^$\n]{0,120}</?em>[^$\n]{0,120}\$", no_code):
            errors.append(f"Mangled LaTeX math with <em> tag in ch{cid}.json")

        for m in re.finditer(r'src="([^"]+)"', html):
            src = m.group(1)
            if not src.startswith("./assets/figures/"):
                errors.append(f"Unexpected image path in ch{cid}: {src}")
            else:
                fname = os.path.basename(src)
                referenced_imgs.add(fname)
                if not os.path.exists(os.path.join(FIG_DIR, fname)):
                    errors.append(f"Broken image link in ch{cid}: {src}")

    if total_words < 65000:
        errors.append(f"Total translated word count {total_words} is below minimum threshold 65,000")

    unreferenced = set(fig_files) - referenced_imgs
    if unreferenced:
        warnings.append(f"Unreferenced figure files ({len(unreferenced)}): {sorted(unreferenced)}")

    print(f"Verified 13 chapters | Total words: {total_words:,} | Figures: {len(fig_files)} ({len(referenced_imgs)} referenced)")
    if warnings:
        for w in warnings:
            print("WARNING:", w)
    if errors:
        for e in errors:
            print("ERROR:", e)
        raise SystemExit(1)
    print("ALL CHECKS PASSED SUCCESSFULLY.")

if __name__ == "__main__":
    main()
