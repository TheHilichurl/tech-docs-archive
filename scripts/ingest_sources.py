import argparse
import io
import json
import os
import re
import zipfile
from urllib.parse import urljoin

import lxml.html
import pymupdf
import requests
from PIL import Image

SOURCES_FILE = "sources.json"
RAW_ROOT = "raw_extract"
BOOKS_ROOT = os.path.join("content", "books")
HEADERS = {"User-Agent": "TechDocsArchive-Ingestor/1.0 (+https://github.com/TheHilichurl/tech-docs-archive)"}

ARXIV_FIGURE_CROPS = {
    "1706.03762": [
        ("attn-fig-1.webp", 3, (188, 66, 424, 400)),
        ("attn-fig-2.webp", 4, (138, 66, 476, 271)),
        ("attn-fig-3.webp", 13, (102, 76, 510, 308)),
        ("attn-fig-4.webp", 14, (102, 114, 510, 610)),
        ("attn-fig-5.webp", 15, (102, 128, 510, 598)),
    ],
    "2106.09685": [
        ("lora-fig-1.webp", 1, (384, 506, 508, 634)),
        ("lora-fig-2.webp", 8, (105, 452, 506, 584)),
        ("lora-fig-3.webp", 11, (105, 266, 504, 396)),
        ("lora-fig-4.webp", 12, (105, 82, 504, 215)),
        ("lora-fig-5.webp", 17, (105, 360, 504, 569)),
        ("lora-fig-6.webp", 25, (105, 82, 504, 448)),
        ("lora-fig-7.webp", 26, (105, 82, 504, 264)),
        ("lora-fig-8.webp", 26, (105, 536, 504, 680)),
    ],
}


def save_webp_from_pixmap(pix, out_path, max_width=1400, quality=82):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    mode = "RGBA" if pix.alpha else "RGB"
    im = Image.frombytes(mode, (pix.width, pix.height), pix.samples)
    if im.width > max_width:
        new_h = round(im.height * max_width / im.width)
        im = im.resize((max_width, new_h), Image.Resampling.LANCZOS)
    im.save(out_path, format="WEBP", quality=quality, method=6)
    return im.width, im.height, os.path.getsize(out_path)


def download_bytes(url, timeout=60):
    resp = requests.get(url, headers=HEADERS, timeout=timeout, allow_redirects=True)
    resp.raise_for_status()
    return resp


def extract_pdf_text_to_file(pdf_path, txt_path):
    doc = pymupdf.open(pdf_path)
    parts = []
    for idx, page in enumerate(doc, 1):
        parts.append(f"\n===== PAGE {idx} =====\n")
        parts.append(page.get_text("text"))
    with open(txt_path, "w", encoding="utf-8") as f:
        f.write("".join(parts))
    return len(doc)


def ingest_phrack(entry):
    raw_dir = os.path.join(RAW_ROOT, entry["id"])
    os.makedirs(raw_dir, exist_ok=True)
    url = entry["url"]
    resp = download_bytes(url, timeout=30)
    html_text = resp.text

    # Follow <meta http-equiv="refresh"> or <link rel="canonical"> redirects (Phrack Astro redirect)
    if len(html_text) < 2500:
        m = re.search(r'url=([^"\'>\s]+)', html_text, flags=re.IGNORECASE)
        if not m:
            m = re.search(r'rel="canonical"\s+href="([^"]+)"', html_text, flags=re.IGNORECASE)
        if m:
            next_url = urljoin(resp.url, m.group(1))
            print(f"  Following redirect -> {next_url}")
            resp = download_bytes(next_url, timeout=30)
            html_text = resp.text

    with open(os.path.join(raw_dir, "source.html"), "w", encoding="utf-8") as f:
        f.write(html_text)

    tree = lxml.html.fromstring(html_text)
    pres = tree.xpath('//article//pre') or tree.xpath('//pre')
    if pres:
        article_text = max((el.text_content() for el in pres), key=len)
    else:
        article_text = tree.text_content()

    out_txt = os.path.join(raw_dir, "article.txt")
    with open(out_txt, "w", encoding="utf-8") as f:
        f.write(article_text)
    print(f"  [phrack] Saved {len(article_text):,} chars -> {out_txt}")


def ingest_llm_papers(entry):
    raw_dir = os.path.join(RAW_ROOT, entry["id"])
    fig_dir = os.path.join(BOOKS_ROOT, entry["id"], "figures")
    os.makedirs(raw_dir, exist_ok=True)
    os.makedirs(fig_dir, exist_ok=True)

    url_map = {
        "1706.03762": "attention_text.txt",
        "2106.09685": "lora_text.txt",
        "1503.02531": "distillation_text.txt",
    }

    for url in entry.get("urls", [entry["url"]]):
        arxiv_id = url.rstrip("/").split("/")[-1].replace(".pdf", "")
        pdf_path = os.path.join(raw_dir, f"{arxiv_id}.pdf")
        if not os.path.exists(pdf_path):
            print(f"  Downloading {url}...")
            resp = download_bytes(url, timeout=60)
            with open(pdf_path, "wb") as f:
                f.write(resp.content)

        txt_name = url_map.get(arxiv_id, f"{arxiv_id}_text.txt")
        txt_path = os.path.join(raw_dir, txt_name)
        pages = extract_pdf_text_to_file(pdf_path, txt_path)
        print(f"  [arxiv:{arxiv_id}] Extracted {pages} pages -> {txt_path}")

        if arxiv_id in ARXIV_FIGURE_CROPS:
            doc = pymupdf.open(pdf_path)
            for fname, pno, (x0, y0, x1, y1) in ARXIV_FIGURE_CROPS[arxiv_id]:
                page = doc[pno - 1]
                pix = page.get_pixmap(clip=pymupdf.Rect(x0, y0, x1, y1), dpi=240)
                w, h, sz = save_webp_from_pixmap(pix, os.path.join(fig_dir, fname))
                print(f"    Saved figure {fname} ({w}x{h}, {sz/1024:.1f} KB)")


def ingest_github_repo(entry):
    raw_dir = os.path.join(RAW_ROOT, entry["id"])
    os.makedirs(raw_dir, exist_ok=True)
    m = re.match(r"https?://github\.com/([^/]+)/([^/]+)", entry["url"].rstrip("/"))
    if not m:
        raise ValueError(f"Unsupported GitHub URL: {entry['url']}")
    owner, repo = m.group(1), m.group(2)

    zip_bytes = None
    for branch in ("main", "master"):
        zip_url = f"https://codeload.github.com/{owner}/{repo}/zip/refs/heads/{branch}"
        try:
            resp = download_bytes(zip_url, timeout=90)
            zip_bytes = resp.content
            print(f"  Downloaded GitHub zip ({branch}, {len(zip_bytes)/1024:.1f} KB)")
            break
        except Exception:
            continue
    if zip_bytes is None:
        raise RuntimeError(f"Failed to download GitHub archive for {owner}/{repo}")

    extracted_cnt = 0
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
        for member in zf.infolist():
            if member.is_dir():
                continue
            parts = member.filename.split("/", 1)
            rel = parts[1] if len(parts) > 1 else parts[0]
            if entry["id"] == "twelve-factor-app":
                if not rel.startswith("content/en/") or not rel.endswith(".md"):
                    continue
                target = os.path.join(raw_dir, os.path.basename(rel))
            else:
                target = os.path.join(raw_dir, rel.replace("/", os.sep))
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with zf.open(member) as src_f, open(target, "wb") as dst_f:
                dst_f.write(src_f.read())
            extracted_cnt += 1
    print(f"  [{entry['id']}] Extracted {extracted_cnt} files -> {raw_dir}")


def ingest_agner_fog(entry):
    raw_dir = os.path.join(RAW_ROOT, entry["id"])
    os.makedirs(raw_dir, exist_ok=True)
    pdf_path = os.path.join(raw_dir, "optimizing_assembly.pdf")

    if not os.path.exists(pdf_path):
        url = entry["url"]
        try:
            resp = download_bytes(url, timeout=60)
        except Exception:
            # Fallback: scrape https://www.agner.org/optimize/ for assembly PDF
            idx = download_bytes("https://www.agner.org/optimize/", timeout=30).text
            m = re.search(r'href="([^"]*optimizing_assembly[^"]*\.pdf)"', idx, flags=re.IGNORECASE)
            if not m:
                raise
            resp = download_bytes(urljoin("https://www.agner.org/optimize/", m.group(1)), timeout=60)
        with open(pdf_path, "wb") as f:
            f.write(resp.content)

    doc = pymupdf.open(pdf_path)
    toc_l1 = [(title, pno) for lvl, title, pno in doc.get_toc() if lvl == 1]
    summary = []
    for idx, (title, start_p) in enumerate(toc_l1, 1):
        end_p = toc_l1[idx][1] if idx < len(toc_l1) else len(doc)
        buf = [f"# {title} (PDF pages {start_p}-{end_p})\n"]
        for p in range(start_p, min(end_p + 1, len(doc) + 1)):
            buf.append(f"\n--- PAGE {p} ---\n")
            buf.append(doc[p - 1].get_text("text"))
        ch_file = os.path.join(raw_dir, f"ch{idx:02d}.txt")
        text = "".join(buf)
        with open(ch_file, "w", encoding="utf-8") as f:
            f.write(text)
        summary.append({"index": idx, "title": title, "startPage": start_p, "endPage": end_p, "chars": len(text), "file": f"ch{idx:02d}.txt"})

    with open(os.path.join(raw_dir, "toc_summary.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)
    print(f"  [agner] Split {len(doc)} pages into {len(summary)} chapter text slices -> {raw_dir}")


def ingest_generic_pdf_or_web(entry):
    raw_dir = os.path.join(RAW_ROOT, entry["id"])
    os.makedirs(raw_dir, exist_ok=True)
    url = entry["url"]
    if "github.com/" in url:
        ingest_github_repo(entry)
        return
    resp = download_bytes(url, timeout=90)
    if url.lower().endswith(".pdf") or resp.headers.get("Content-Type", "").startswith("application/pdf"):
        pdf_path = os.path.join(raw_dir, f"{entry['id']}.pdf")
        with open(pdf_path, "wb") as f:
            f.write(resp.content)
        pages = extract_pdf_text_to_file(pdf_path, os.path.join(raw_dir, "full_text.txt"))
        print(f"  [{entry['id']}] Downloaded PDF ({pages} pages) -> {raw_dir}")
    else:
        html_path = os.path.join(raw_dir, "index.html")
        with open(html_path, "w", encoding="utf-8") as f:
            f.write(resp.text)
        print(f"  [{entry['id']}] Saved HTML ({len(resp.text):,} chars) -> {html_path}")


def scaffold_book_dir(entry):
    bdir = os.path.join(BOOKS_ROOT, entry["id"])
    os.makedirs(os.path.join(bdir, "chapters"), exist_ok=True)
    os.makedirs(os.path.join(bdir, "figures"), exist_ok=True)
    meta_path = os.path.join(bdir, "meta.json")
    if not os.path.exists(meta_path):
        meta = {
            "id": entry["id"],
            "title": entry["title"],
            "titleEn": entry.get("titleEn", entry["title"]),
            "author": entry.get("author", ""),
            "publisher": "",
            "publishedYear": 2024,
            "analysisYear": 2026,
            "type": entry.get("type", "book"),
            "lang": entry.get("lang", "en"),
            "tags": entry.get("tags", []),
            "category": "Kỹ thuật",
            "pages": 0,
            "sourceUrl": entry["url"],
            "summary": "",
            "partDescriptions": {},
            "diagramFigs": [],
            "chapters": [],
        }
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)
    print(f"  Scaffolded {bdir}")


def main():
    parser = argparse.ArgumentParser(description="Ingest sources from sources.json into raw_extract/ and WebP figures")
    parser.add_argument("--batch", type=int, help="Ingest all sources matching batch number (e.g. 1)")
    parser.add_argument("--id", type=str, help="Ingest a single source by id")
    parser.add_argument("--all-queued", action="store_true", help="Ingest all sources with status=queued")
    parser.add_argument("--scaffold", action="store_true", help="Also scaffold content/books/<id>/ skeleton")
    args = parser.parse_args()

    with open(SOURCES_FILE, "r", encoding="utf-8") as f:
        reg = json.load(f)

    targets = []
    for s in reg["sources"]:
        if args.id and s["id"] == args.id:
            targets.append(s)
        elif args.batch is not None and s.get("batch") == args.batch:
            targets.append(s)
        elif args.all_queued and s.get("status") == "queued":
            targets.append(s)

    if not targets:
        print("No matching sources selected. Use --batch 1, --id <slug>, or --all-queued.")
        return

    for entry in targets:
        sid = entry["id"]
        print(f"\n=== Ingesting [{sid}] ===")
        if sid == "phrack-49-stack-smashing":
            ingest_phrack(entry)
        elif sid == "llm-foundations-and-optimization":
            ingest_llm_papers(entry)
        elif sid == "twelve-factor-app":
            ingest_github_repo(entry)
        elif sid == "agner-optimizing-assembly":
            ingest_agner_fog(entry)
        else:
            ingest_generic_pdf_or_web(entry)
        if args.scaffold:
            scaffold_book_dir(entry)

    print("\nINGESTION COMPLETE.")


if __name__ == "__main__":
    main()
