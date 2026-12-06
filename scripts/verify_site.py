import json
import os
import re
import subprocess

DOCS_DIR = "docs"

def main():
    errors = []

    for rel in [".nojekyll", "index.html", "styles.css", "app.js", "data/catalog.json"]:
        p = os.path.join(DOCS_DIR, rel)
        if not os.path.exists(p) or (rel != ".nojekyll" and os.path.getsize(p) == 0):
            errors.append(f"Missing or empty file: {p}")

    with open(os.path.join(DOCS_DIR, "index.html"), "r", encoding="utf-8") as f:
        idx_html = f.read()
    for bad in ['href="/', 'src="/']:
        if bad in idx_html:
            errors.append(f"Absolute root path detected in index.html: {bad}")

    res = subprocess.run(["node", "--check", os.path.join(DOCS_DIR, "app.js")], capture_output=True, text=True)
    if res.returncode != 0:
        errors.append(f"JavaScript syntax error in app.js: {res.stderr}")

    with open(os.path.join(DOCS_DIR, "data", "catalog.json"), "r", encoding="utf-8") as f:
        catalog = json.load(f)

    docs = catalog.get("documents", [])
    if not docs:
        errors.append("Catalog contains zero documents")

    for doc_entry in docs:
        doc_id = doc_entry["id"]
        doc_data_dir = os.path.join(DOCS_DIR, "data", doc_id)
        with open(os.path.join(doc_data_dir, "manifest.json"), "r", encoding="utf-8") as f:
            manifest = json.load(f)

        if manifest.get("hasGlossary"):
            gp = os.path.join(doc_data_dir, "glossary.json")
            if not os.path.exists(gp):
                errors.append(f"[{doc_id}] Missing glossary.json")
        if manifest.get("hasLandscape"):
            lp = os.path.join(doc_data_dir, "landscape.json")
            if not os.path.exists(lp):
                errors.append(f"[{doc_id}] Missing landscape.json")

        chapters = manifest.get("chapters", [])
        if not chapters:
            errors.append(f"[{doc_id}] No chapters found in manifest")

        total_words = 0
        referenced_imgs = 0
        for ch in chapters:
            cid = ch["id"]
            ch_path = os.path.join(doc_data_dir, "chapters", f"ch{cid}.json")
            if not os.path.exists(ch_path):
                errors.append(f"[{doc_id}] Missing chapter JSON: {ch_path}")
                continue
            with open(ch_path, "r", encoding="utf-8") as f:
                data = json.load(f)

            html = data.get("html", "")
            wc = data.get("wordCount", 0)
            total_words += wc

            if ":::" in html or "```" in html:
                errors.append(f"[{doc_id}] Unrendered markdown marker in ch{cid}.json")

            no_code = re.sub(r"<(pre|code)\b.*?</\1>", "", html, flags=re.DOTALL)
            if re.search(r"\$[^$\n]{0,120}</?em>[^$\n]{0,120}\$", no_code):
                errors.append(f"[{doc_id}] Mangled LaTeX math with <em> tag in ch{cid}.json")

            for m in re.finditer(r'src="([^"]+)"', html):
                src = m.group(1)
                if not src.startswith(f"./assets/{doc_id}/"):
                    errors.append(f"[{doc_id}] Unexpected asset path in ch{cid}: {src}")
                else:
                    disk_path = os.path.join(DOCS_DIR, src[2:].replace("/", os.sep))
                    referenced_imgs += 1
                    if not os.path.exists(disk_path) or os.path.getsize(disk_path) == 0:
                        errors.append(f"[{doc_id}] Broken image in ch{cid}: {disk_path}")

        print(f"Verified [{doc_id}] | {len(chapters)} chapters | {total_words:,} words | {referenced_imgs} image refs")

    if errors:
        for e in errors:
            print("ERROR:", e)
        raise SystemExit(1)
    print("ALL MULTI-DOC CHECKS PASSED SUCCESSFULLY.")

if __name__ == "__main__":
    main()
