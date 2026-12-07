import json
import os
import re
import subprocess

from PIL import Image

DOCS_DIR = "docs"
CONTENT_DIR = "content"
SOURCES_FILE = "sources.json"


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
        "css/labs-ui.css",
        "css/mobile-ux.css",
        "js/main.js",
        "js/router.js",
        "js/marks.js",
        "js/glossary.js",
        "js/labs-engine.js",
        "js/mobile-ux.js",
        "js/pwa-init.js",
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
        "labs/manifest.json",
        "manifest.webmanifest",
        "sw.js",
        "icons/icon-192.png",
        "icons/icon-512.png",
        "icons/apple-touch-icon.png",
    ]
    for rel in required:
        p = os.path.join(DOCS_DIR, rel.replace("/", os.sep))
        if not os.path.exists(p) or (rel != ".nojekyll" and os.path.getsize(p) == 0):
            errors.append(f"Missing or empty build artifact: {p}")

    # Validate Interactive Labs manifest.json and lab HTML targets
    labs_manifest_path = os.path.join(DOCS_DIR, "labs", "manifest.json")
    if os.path.exists(labs_manifest_path):
        try:
            with open(labs_manifest_path, "r", encoding="utf-8") as f:
                lm = json.load(f)
            if not isinstance(lm, dict):
                errors.append("docs/labs/manifest.json must be a JSON object")
            else:
                def check_lab_item(val, key_label):
                    if isinstance(val, dict) and "src" in val:
                        rel_src = str(val["src"]).lstrip("./").replace("/", os.sep)
                        lab_disk = os.path.join(DOCS_DIR, rel_src)
                        if not os.path.exists(lab_disk) or os.path.getsize(lab_disk) == 0:
                            errors.append(f"Lab target missing or empty for [{key_label}]: {lab_disk}")
                        else:
                            with open(lab_disk, "r", encoding="utf-8") as lf:
                                lhtml = lf.read()
                            if "http://" in lhtml or "https://" in lhtml:
                                errors.append(f"Forbidden http(s):// external URL inside lab HTML: {lab_disk}")

                for k, v in lm.items():
                    if isinstance(v, list):
                        for item in v:
                            check_lab_item(item, k)
                    elif isinstance(v, dict):
                        check_lab_item(v, k)
        except Exception as exc:
            errors.append(f"Invalid JSON in docs/labs/manifest.json: {exc}")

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

    # Check PWA SW cache prefix safety
    sw_path = os.path.join(DOCS_DIR, "sw.js")
    if os.path.exists(sw_path):
        with open(sw_path, "r", encoding="utf-8") as f:
            sw_txt = f.read()
        if "startsWith(CACHE_PREFIX)" not in sw_txt and "startsWith('techdocs-')" not in sw_txt:
            errors.append("docs/sw.js must filter cache deletion strictly by techdocs- prefix")
        if "ACTIVE_CACHES" not in sw_txt or "__PWA_BUILD_ID__" in sw_txt:
            errors.append("docs/sw.js invalid ACTIVE_CACHES or unreplaced __PWA_BUILD_ID__")

    # Verify shared glossary & backlinks & upgraded schema
    with open(os.path.join(DOCS_DIR, "data", "shared-glossary.json"), "r", encoding="utf-8") as f:
        sg = json.load(f)
    sg_terms = sg.get("terms", [])
    linked_terms = sum(1 for t in sg_terms if t.get("backlinks"))
    print(f"Verified shared-glossary.json | {len(sg_terms)} terms | {linked_terms} with auto-backlinks")
    if len(sg_terms) < 150:
        errors.append(f"shared-glossary.json expected >= 150 terms, found {len(sg_terms)}")
    if linked_terms < 74:
        errors.append(f"shared-glossary.json expected >= 74 terms with auto-backlinks, found {linked_terms}")

    valid_book_chapters = {}
    for b_meta in json.load(open(os.path.join(DOCS_DIR, "data", "catalog.json"), encoding="utf-8")).get("books", []):
        bm = json.load(open(os.path.join(DOCS_DIR, "data", "books", b_meta["id"], "manifest.json"), encoding="utf-8"))
        valid_book_chapters[b_meta["id"]] = {c["id"] for c in bm.get("chapters", [])}

    for gt in sg_terms:
        gid = gt.get("id", "<missing>")
        if not gt.get("term") or not gt.get("summary") or not gt.get("analogy") or not gt.get("category"):
            errors.append(f"shared-glossary term [{gid}] missing required field (term/summary/analogy/category)")
        if not isinstance(gt.get("caseSensitive"), bool):
            errors.append(f"shared-glossary term [{gid}] missing boolean caseSensitive")
        sa = gt.get("seeAlso")
        if not isinstance(sa, dict) or sa.get("book") not in valid_book_chapters or sa.get("chapter") not in valid_book_chapters[sa.get("book")]:
            errors.append(f"shared-glossary term [{gid}] has invalid seeAlso reference: {sa}")

    # Verify catalog & sync with sources.json
    for leaked_name, leaked_path in (
        ("docs/labs/entries", os.path.join(DOCS_DIR, "labs", "entries")),
        ("docs/data/glossary-entries", os.path.join(DOCS_DIR, "data", "glossary-entries")),
    ):
        if os.path.exists(leaked_path):
            errors.append(f"Build leaked internal checkpoint directory into public build: {leaked_name}")

    with open(os.path.join(DOCS_DIR, "data", "catalog.json"), "r", encoding="utf-8") as f:
        catalog = json.load(f)
    books = catalog.get("books", [])
    if not books:
        errors.append("Catalog contains zero compiled books")

    compiled_ids = {b["id"] for b in books}
    if os.path.exists(SOURCES_FILE):
        with open(SOURCES_FILE, "r", encoding="utf-8") as f:
            src_reg = json.load(f)
        for s in src_reg.get("sources", []):
            if s.get("status") == "done" and s["id"] not in compiled_ids:
                errors.append(f"sources.json marks [{s['id']}] as done, but it is missing from catalog.json")

    book_prereqs_map = {}
    for book_entry in books:
        bid = book_entry["id"]
        btype = book_entry.get("type", "book")
        bdata = os.path.join(DOCS_DIR, "data", "books", bid)
        with open(os.path.join(bdata, "manifest.json"), "r", encoding="utf-8") as f:
            manifest = json.load(f)

        doc_kind = manifest.get("docKind")
        level = manifest.get("level")
        prereqs = manifest.get("prerequisites")
        if doc_kind not in ("language", "adapted-book", "domain-guide"):
            errors.append(f"[{bid}] Invalid or missing docKind: {doc_kind!r}")
        if level not in ("beginner", "intermediate", "advanced"):
            errors.append(f"[{bid}] Invalid or missing level: {level!r}")
        if not isinstance(prereqs, list):
            errors.append(f"[{bid}] prerequisites must be a JSON array, got {type(prereqs).__name__}")
            prereqs = []
        if book_entry.get("docKind") != doc_kind or book_entry.get("level") != level:
            errors.append(f"[{bid}] catalog.json docKind/level mismatch with manifest.json")
        book_prereqs_map[bid] = prereqs

        for p_idx, pr in enumerate(prereqs):
            if not isinstance(pr, dict):
                errors.append(f"[{bid}] prerequisite[{p_idx}] must be an object")
                continue
            if pr.get("priority") not in ("required", "recommended"):
                errors.append(f"[{bid}] prerequisite[{p_idx}] invalid priority: {pr.get('priority')!r}")
            if not isinstance(pr.get("label"), str) or not pr["label"].strip():
                errors.append(f"[{bid}] prerequisite[{p_idx}] missing label")
            if not isinstance(pr.get("reason"), str) or not pr["reason"].strip():
                errors.append(f"[{bid}] prerequisite[{p_idx}] missing reason")
            pch = pr.get("chapters")
            if not isinstance(pch, list) or not pch or not all(isinstance(x, str) and x.strip() for x in pch):
                errors.append(f"[{bid}] prerequisite[{p_idx}] chapters must be a non-empty list of IDs")
                pch = []
            target_book = pr.get("book")
            if target_book is not None:
                if target_book == bid:
                    errors.append(f"[{bid}] prerequisite[{p_idx}] self-dependency detected")
                elif target_book not in valid_book_chapters:
                    errors.append(f"[{bid}] prerequisite[{p_idx}] points to nonexistent book: {target_book!r}")
                else:
                    for req_cid in pch:
                        if req_cid not in valid_book_chapters[target_book]:
                            errors.append(f"[{bid}] prerequisite[{p_idx}] points to nonexistent chapter {target_book}/{req_cid}")
            else:
                pb = pr.get("pendingBook")
                if not isinstance(pb, str) or not pb.strip():
                    errors.append(f"[{bid}] prerequisite[{p_idx}] with book=null must specify non-empty pendingBook")

        # Glossary & Updates gates
        gp = os.path.join(bdata, "glossary.json")
        up = os.path.join(bdata, "updates.json")
        if not manifest.get("hasGlossary") or not os.path.exists(gp):
            errors.append(f"[{bid}] Missing glossary.json")
        else:
            with open(gp, "r", encoding="utf-8") as f:
                gdata = json.load(f)
            min_terms = 12 if btype == "language" else 15
            terms_list = gdata.get("terms", [])
            if len(terms_list) < min_terms:
                errors.append(f"[{bid}] glossary.json has only {len(terms_list)} terms (min {min_terms})")
            if book_entry.get("glossaryCount", 0) != len(terms_list):
                errors.append(f"[{bid}] catalog glossaryCount mismatch ({book_entry.get('glossaryCount')} != {len(terms_list)})")
            if terms_list and "matchTerms" not in terms_list[0]:
                errors.append(f"[{bid}] compiled glossary.json missing precomputed matchTerms")

        if not manifest.get("hasUpdates") or not os.path.exists(up):
            errors.append(f"[{bid}] Missing updates.json")
        else:
            with open(up, "r", encoding="utf-8") as f:
                udata = json.load(f)
            if len(udata.get("pillars", [])) < 4:
                errors.append(f"[{bid}] updates.json has fewer than 4 pillars")

        chapters = manifest.get("chapters", [])
        if not chapters:
            errors.append(f"[{bid}] Zero chapters in manifest")

        # Strict Language Docs & Domain-Guide structural gates
        if btype == "language" and len(chapters) != 7:
            errors.append(f"[{bid}] Language doc must have exactly 7 chapters (00-06), found {len(chapters)}")
        elif btype == "language" and chapters[0].get("id") != "00":
            errors.append(f"[{bid}] Language doc first chapter must have id '00', found {chapters[0].get('id')}")

        is_domain_guide = (doc_kind == "domain-guide" or btype == "domain-guide")
        if is_domain_guide:
            if len(chapters) < 7:
                errors.append(f"[{bid}] domain-guide must have >= 7 chapters (00-06+), found {len(chapters)}")
            elif chapters[0].get("id") != "00":
                errors.append(f"[{bid}] domain-guide first chapter must have id '00', found {chapters[0].get('id')}")

        total_words = 0
        total_concepts = 0
        total_modern = 0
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
            wc = data.get("wordCount", 0)
            cc = data.get("conceptCount", 0)
            mc = data.get("modernCount", 0)
            total_words += wc
            total_concepts += cc
            total_modern += mc

            no_code = re.sub(r"<(pre|code)\b.*?</\1>", "", html, flags=re.DOTALL)
            if ":::" in no_code or "```" in no_code:
                errors.append(f"[{bid}] Unrendered markdown marker (::: or ```) in ch{cid}.json")
            if "MATHPLACEHOLDER" in html:
                errors.append(f"[{bid}] Unrestored MATHPLACEHOLDER in ch{cid}.json")
            for mm in re.finditer(r"(?<!\\)(?<!\$)\$(?!\s)([^$\n]+?)(?<!\\)(?<!\s)\$(?!\$)", no_code):
                if "<em>" in mm.group(1) or "</em>" in mm.group(1):
                    errors.append(f"[{bid}] Mangled LaTeX math containing <em> tag in ch{cid}.json: {mm.group(0)[:80]}")
                    break

            for m in re.finditer(r'<img\b[^>]*\bsrc="([^"]+)"', no_code):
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

            # Language-specific per-chapter anti-truncation & 5-axis critique gates
            if btype == "language":
                if wc < 1100:
                    errors.append(f"[{bid}] ch{cid} too short ({wc} words < 1100 minimum)")
                code_blocks = html.count('class="code-wrapper"')
                if cid == "00" and code_blocks < 4:
                    errors.append(f"[{bid}] ch00 has only {code_blocks} code block(s) (min 4)")
                elif cid in ("01", "02", "03", "04", "05") and code_blocks < 2:
                    errors.append(f"[{bid}] ch{cid} has only {code_blocks} code block(s) (min 2)")
                if cid == "06":
                    h2_headings = [t for t in data.get("toc", []) if t.get("level") == 2]
                    if len(h2_headings) < 5:
                        errors.append(f"[{bid}] ch06 must contain all 5 mandatory critical-review H2 sections (found {len(h2_headings)})")
                    if mc < 1:
                        errors.append(f"[{bid}] ch06 missing :::modern2026 evaluation block")

            # Strict domain-guide per-chapter depth gates
            if is_domain_guide:
                if wc < 2500:
                    errors.append(f"[{bid}] domain-guide ch{cid} too short ({wc} words < 2500 minimum)")
                dg_code_blocks = html.count('class="code-wrapper"')
                if dg_code_blocks < 4:
                    errors.append(f"[{bid}] domain-guide ch{cid} has only {dg_code_blocks} code/diagram block(s) (min 4)")
                if cid == "00":
                    if "callout-tip" not in html:
                        errors.append(f"[{bid}] domain-guide ch00 missing :::tip block")
                    if "callout-note" not in html:
                        errors.append(f"[{bid}] domain-guide ch00 missing :::note block")

        # Document-level anti-truncation gates
        if btype == "language":
            if total_words < 8500:
                errors.append(f"[{bid}] Language doc too shallow ({total_words} words < 8500 minimum)")
            if total_concepts < 3:
                errors.append(f"[{bid}] Language doc has only {total_concepts} :::concept blocks (min 3)")
            if total_modern < 2:
                errors.append(f"[{bid}] Language doc has only {total_modern} :::modern2026 blocks (min 2)")
        else:
            if total_words < 12000:
                errors.append(f"[{bid}] Book/Article too short ({total_words} words < 12000 minimum)")
            if total_concepts < 4:
                errors.append(f"[{bid}] Book/Article has only {total_concepts} :::concept blocks (min 4)")
            if total_modern < 4:
                errors.append(f"[{bid}] Book/Article has only {total_modern} :::modern2026 blocks (min 4)")

        print(f"Verified [{bid:32s}] ({btype:8s}) | {len(chapters):2d} ch | {total_words:7,d} words | {total_concepts:2d}c/{total_modern:2d}m | {referenced_imgs:2d} webp")

    # Gate 3: DFS DAG Cycle Check across Prerequisites Knowledge Graph
    graph_errors = check_prerequisites_dag(book_prereqs_map)
    errors.extend(graph_errors)
    if not graph_errors:
        with_pr = sum(1 for v in book_prereqs_map.values() if v)
        edge_cnt = sum(1 for prs in book_prereqs_map.values() for p in prs if isinstance(p, dict) and p.get("book"))
        print(f"Verified Prerequisites Knowledge Graph | {with_pr}/{len(book_prereqs_map)} books | {edge_cnt} linked edges | DFS DAG Cycle Check PASSED")

    # Verify zero forbidden raw/heavy files inside content/ or docs/
    allowed_icons_dir = os.path.normpath(os.path.join(DOCS_DIR, "icons"))
    for check_root in (CONTENT_DIR, DOCS_DIR):
        for root, _, files in os.walk(check_root):
            norm_root = os.path.normpath(root)
            for fn in files:
                low = fn.lower()
                if low.endswith(".png") and norm_root == allowed_icons_dir:
                    continue
                if low.endswith((".png", ".pdf", ".jpg", ".jpeg")):
                    errors.append(f"Forbidden raw/heavy file inside {check_root}: {os.path.join(root, fn)}")

    # Verify git won't commit raw_extract/ or .pdf or .png (except src/icons & docs/icons)
    st = subprocess.run(["git", "status", "--porcelain"], capture_output=True, text=True)
    for line in st.stdout.splitlines():
        path_part = line[3:].strip().strip('"').replace("\\", "/")
        if path_part.startswith(("src/icons/", "docs/icons/")):
            continue
        if path_part.startswith("raw_extract/") or path_part.lower().endswith((".pdf", ".png")):
            errors.append(f"Git status includes ignored/heavy artifact: {line}")

    if errors:
        for e in errors:
            print("ERROR:", e)
        raise SystemExit(1)

    print("ALL MULTI-DOC HUB QUALITY GATES PASSED SUCCESSFULLY.")


def check_prerequisites_dag(book_prereqs_map):
    state = {}  # 0/None=unvisited, 1=visiting, 2=visited
    stack = []
    cycle_errors = []

    def dfs(node):
        state[node] = 1
        stack.append(node)
        for pr in book_prereqs_map.get(node, []):
            if not isinstance(pr, dict):
                continue
            nxt = pr.get("book")
            if not nxt or nxt not in book_prereqs_map:
                continue
            st = state.get(nxt, 0)
            if st == 1:
                idx = stack.index(nxt)
                cycle = " -> ".join(stack[idx:] + [nxt])
                cycle_errors.append(f"Prerequisites DAG cycle detected: {cycle}")
            elif st == 0:
                dfs(nxt)
        stack.pop()
        state[node] = 2

    for bid in sorted(book_prereqs_map):
        if state.get(bid, 0) == 0:
            dfs(bid)
    return cycle_errors


if __name__ == "__main__":
    main()
