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
HEADERS = {"User-Agent": "TechDocsArchive-Ingestor/2.0 (+https://github.com/TheHilichurl/tech-docs-archive)"}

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


def download_bytes(url, timeout=90):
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


def split_pdf_by_toc(pdf_path, raw_dir, level=1):
    doc = pymupdf.open(pdf_path)
    toc_l = [(title, pno) for lvl, title, pno in doc.get_toc() if lvl == level]
    if not toc_l:
        extract_pdf_text_to_file(pdf_path, os.path.join(raw_dir, "full_text.txt"))
        return []
    summary = []
    for idx, (title, start_p) in enumerate(toc_l, 1):
        end_p = toc_l[idx][1] if idx < len(toc_l) else len(doc)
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
    return summary


def download_github_zip(owner, repo, branches=("main", "master")):
    for br in branches:
        url = f"https://codeload.github.com/{owner}/{repo}/zip/refs/heads/{br}"
        try:
            r = download_bytes(url, timeout=120)
            print(f"  Downloaded {owner}/{repo} ({br}, {len(r.content)/1024/1024:.2f} MB)")
            return r.content, br
        except Exception:
            continue
    raise RuntimeError(f"Could not download GitHub zip for {owner}/{repo}")


def ingest_xv6(entry):
    raw_dir = os.path.join(RAW_ROOT, entry["id"])
    os.makedirs(raw_dir, exist_ok=True)
    pdf_path = os.path.join(raw_dir, "book-riscv-rev4.pdf")
    if not os.path.exists(pdf_path):
        r = download_bytes("https://pdos.csail.mit.edu/6.828/2024/xv6/book-riscv-rev4.pdf", timeout=90)
        with open(pdf_path, "wb") as f:
            f.write(r.content)
    summary = split_pdf_by_toc(pdf_path, raw_dir, level=1)
    if not summary:
        extract_pdf_text_to_file(pdf_path, os.path.join(raw_dir, "full_text.txt"))
    # Also extract LaTeX sources from mit-pdos/xv6-riscv-book (branch xv6-riscv)
    tex_dir = os.path.join(raw_dir, "tex")
    if not os.path.exists(tex_dir):
        zbytes, _ = download_github_zip("mit-pdos", "xv6-riscv-book", branches=("xv6-riscv", "main", "master"))
        with zipfile.ZipFile(io.BytesIO(zbytes)) as zf:
            for m in zf.infolist():
                if m.is_dir():
                    continue
                rel = m.filename.split("/", 1)[1] if "/" in m.filename else m.filename
                if rel.endswith(".tex"):
                    dst = os.path.join(tex_dir, rel.replace("/", os.sep))
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                    with zf.open(m) as sf, open(dst, "wb") as df:
                        df.write(sf.read())
    print(f"  [xv6-os] Extracted PDF ({len(summary)} TOC slices) + LaTeX sources -> {raw_dir}")


def ingest_re4b(entry):
    """Uses open CC-BY-SA-4.0 edition at github.com/Cactus-proj/RE-for-Beginners (never accesses /paywall/)."""
    raw_dir = os.path.join(RAW_ROOT, entry["id"])
    os.makedirs(raw_dir, exist_ok=True)
    zbytes, _ = download_github_zip("Cactus-proj", "RE-for-Beginners", branches=("main", "master"))
    extracted = 0
    en_files = []
    with zipfile.ZipFile(io.BytesIO(zbytes)) as zf:
        for m in zf.infolist():
            if m.is_dir():
                continue
            rel = m.filename.split("/", 1)[1] if "/" in m.filename else m.filename
            low = rel.lower()
            if not (low.endswith("_en.tex") or low.endswith("/main_en.tex") or rel in ("main.tex", "RE4B-EN.tex") or low.endswith((".c", ".cpp", ".asm", ".s"))):
                continue
            dst = os.path.join(raw_dir, rel.replace("/", os.sep))
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with zf.open(m) as sf, open(dst, "wb") as df:
                df.write(sf.read())
            extracted += 1
            if low.endswith("_en.tex"):
                en_files.append(rel)
    with open(os.path.join(raw_dir, "en_index.json"), "w", encoding="utf-8") as f:
        json.dump(sorted(en_files), f, indent=2)
    print(f"  [re4b] Extracted {extracted} CC-BY-SA-4.0 English TeX & code files -> {raw_dir}")


def ingest_ctf_wiki(entry):
    raw_dir = os.path.join(RAW_ROOT, entry["id"])
    os.makedirs(raw_dir, exist_ok=True)
    zbytes, _ = download_github_zip("ctf-wiki", "ctf-wiki", branches=("master", "main"))
    extracted = 0
    manifest = []
    with zipfile.ZipFile(io.BytesIO(zbytes)) as zf:
        for m in zf.infolist():
            if m.is_dir():
                continue
            rel = m.filename.split("/", 1)[1] if "/" in m.filename else m.filename
            if not rel.endswith(".md"):
                continue
            if not (rel.startswith("docs/zh/docs/reverse/") or rel.startswith("docs/zh/docs/pwn/")):
                continue
            sub = rel[len("docs/zh/docs/"):]
            dst = os.path.join(raw_dir, sub.replace("/", os.sep))
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with zf.open(m) as sf, open(dst, "wb") as df:
                df.write(sf.read())
            manifest.append(sub)
            extracted += 1
    with open(os.path.join(raw_dir, "files_index.json"), "w", encoding="utf-8") as f:
        json.dump(sorted(manifest), f, ensure_ascii=False, indent=2)
    print(f"  [ctf-wiki-re-pwn] Extracted {extracted} Reverse/Pwn markdown files -> {raw_dir}")


def ingest_ostep(entry):
    raw_dir = os.path.join(RAW_ROOT, entry["id"])
    os.makedirs(raw_dir, exist_ok=True)
    base = "https://pages.cs.wisc.edu/~remzi/OSTEP/"
    core_pdfs = [
        "intro.pdf", "cpu-intro.pdf", "cpu-api.pdf", "cpu-mechanisms.pdf",
        "cpu-sched.pdf", "cpu-sched-mlfq.pdf", "cpu-sched-lottery.pdf", "cpu-sched-multi.pdf",
        "vm-intro.pdf", "vm-api.pdf", "vm-mechanism.pdf", "vm-segmentation.pdf", "vm-freespace.pdf",
        "vm-paging.pdf", "vm-tlbs.pdf", "vm-smalltables.pdf", "vm-beyondphys.pdf", "vm-beyondphys-policy.pdf",
        "threads-intro.pdf", "threads-api.pdf", "threads-locks.pdf", "threads-locks-usage.pdf",
        "threads-cv.pdf", "threads-sema.pdf", "threads-bugs.pdf", "threads-events.pdf",
        "file-devices.pdf", "file-disks.pdf", "file-raid.pdf", "file-intro.pdf",
        "file-implementation.pdf", "file-ffs.pdf", "file-journaling.pdf", "file-lfs.pdf", "file-ssd.pdf", "file-integrity.pdf",
    ]
    pillars = {
        "pillar1_cpu.txt": [p for p in core_pdfs if p.startswith(("intro", "cpu-"))],
        "pillar2_vm.txt": [p for p in core_pdfs if p.startswith("vm-")],
        "pillar3_concurrency.txt": [p for p in core_pdfs if p.startswith("threads-")],
        "pillar4_persistence.txt": [p for p in core_pdfs if p.startswith("file-")],
    }
    pdf_dir = os.path.join(raw_dir, "pdfs")
    os.makedirs(pdf_dir, exist_ok=True)
    for out_name, pdf_list in pillars.items():
        chunks = []
        for fn in pdf_list:
            lp = os.path.join(pdf_dir, fn)
            if not os.path.exists(lp):
                try:
                    r = download_bytes(urljoin(base, fn), timeout=30)
                    with open(lp, "wb") as f:
                        f.write(r.content)
                except Exception as e:
                    print(f"    Skip {fn}: {e}")
                    continue
            doc = pymupdf.open(lp)
            chunks.append(f"\n========== {fn} ({len(doc)} pages) ==========\n")
            for pno, page in enumerate(doc, 1):
                chunks.append(f"\n--- {fn} p.{pno} ---\n" + page.get_text("text"))
        out_p = os.path.join(raw_dir, out_name)
        with open(out_p, "w", encoding="utf-8") as f:
            f.write("".join(chunks))
        print(f"  [ostep] Bundled {out_name} ({len(pdf_list)} chapters)")


def ingest_owasp_wstg(entry):
    raw_dir = os.path.join(RAW_ROOT, entry["id"])
    os.makedirs(raw_dir, exist_ok=True)
    zbytes, _ = download_github_zip("OWASP", "wstg", branches=("master", "main"))
    extracted = 0
    manifest = []
    with zipfile.ZipFile(io.BytesIO(zbytes)) as zf:
        for m in zf.infolist():
            if m.is_dir():
                continue
            rel = m.filename.split("/", 1)[1] if "/" in m.filename else m.filename
            if not rel.endswith(".md"):
                continue
            if not rel.startswith("document/4-Web_Application_Security_Testing/"):
                continue
            sub = rel[len("document/4-Web_Application_Security_Testing/"):]
            dst = os.path.join(raw_dir, sub.replace("/", os.sep))
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with zf.open(m) as sf, open(dst, "wb") as df:
                df.write(sf.read())
            manifest.append(sub)
            extracted += 1
    with open(os.path.join(raw_dir, "files_index.json"), "w", encoding="utf-8") as f:
        json.dump(sorted(manifest), f, indent=2)
    print(f"  [owasp-wstg] Extracted {extracted} WSTG testing markdown guides -> {raw_dir}")


def ingest_mml_book(entry):
    raw_dir = os.path.join(RAW_ROOT, entry["id"])
    os.makedirs(raw_dir, exist_ok=True)
    pdf_path = os.path.join(raw_dir, "mml-book.pdf")
    if not os.path.exists(pdf_path):
        r = download_bytes("https://mml-book.github.io/book/mml-book.pdf", timeout=120)
        with open(pdf_path, "wb") as f:
            f.write(r.content)
    summary = split_pdf_by_toc(pdf_path, raw_dir, level=1)
    if len(summary) < 6:
        summary = split_pdf_by_toc(pdf_path, raw_dir, level=2)
    print(f"  [mml-book] Extracted {len(summary)} chapter slices -> {raw_dir}")


def ingest_d2l(entry):
    raw_dir = os.path.join(RAW_ROOT, entry["id"])
    os.makedirs(raw_dir, exist_ok=True)
    zbytes, _ = download_github_zip("d2l-ai", "d2l-en", branches=("master", "main"))
    extracted = 0
    manifest = []
    with zipfile.ZipFile(io.BytesIO(zbytes)) as zf:
        for m in zf.infolist():
            if m.is_dir():
                continue
            rel = m.filename.split("/", 1)[1] if "/" in m.filename else m.filename
            if not rel.endswith(".md") or not rel.startswith("chapter_"):
                continue
            dst = os.path.join(raw_dir, rel.replace("/", os.sep))
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with zf.open(m) as sf, open(dst, "wb") as df:
                df.write(sf.read())
            manifest.append(rel)
            extracted += 1
    with open(os.path.join(raw_dir, "files_index.json"), "w", encoding="utf-8") as f:
        json.dump(sorted(manifest), f, indent=2)
    print(f"  [d2l] Extracted {extracted} chapter markdown files -> {raw_dir}")


def ingest_google_sre(entry):
    raw_dir = os.path.join(RAW_ROOT, entry["id"])
    os.makedirs(raw_dir, exist_ok=True)
    parts = {
        "part1_intro_and_principles.txt": [
            "introduction", "production-environment", "embracing-risk",
            "service-level-objectives", "eliminating-toil", "monitoring-distributed-systems",
            "automation-at-google", "release-engineering", "simplicity",
        ],
        "part2_incidents_and_ops.txt": [
            "practical-alerting", "being-on-call", "effective-troubleshooting",
            "emergency-response", "managing-incidents", "postmortem-culture",
            "tracking-outages", "testing-reliability", "software-engineering-in-sre",
        ],
        "part3_distributed_systems.txt": [
            "load-balancing-frontend", "load-balancing-datacenter", "handling-overload",
            "addressing-cascading-failures", "managing-critical-state",
            "distributed-periodic-scheduling", "data-processing-pipelines",
            "data-integrity", "reliable-product-launches",
        ],
        "part4_management_and_conclusions.txt": [
            "accelerating-sre-on-call", "dealing-with-interrupts", "operational-overload",
            "communication-and-collaboration", "evolving-sre-engagement-model",
            "lessons-learned", "conclusion", "availability-table", "example-postmortem",
        ],
    }
    for out_name, slugs in parts.items():
        buf = []
        for slug in slugs:
            url = f"https://sre.google/sre-book/{slug}/"
            try:
                html = download_bytes(url, timeout=30).text
                tree = lxml.html.fromstring(html)
                main_nodes = tree.xpath("//main | //article | //div[@id='maia-main']")
                node = main_nodes[0] if main_nodes else tree
                txt = "\n".join(l.strip() for l in node.text_content().splitlines() if l.strip())
                buf.append(f"\n========== SRE CHAPTER: {slug} ==========\n{txt}\n")
            except Exception as e:
                print(f"    Skip sre/{slug}: {e}")
        out_p = os.path.join(raw_dir, out_name)
        with open(out_p, "w", encoding="utf-8") as f:
            f.write("".join(buf))
        print(f"  [google-sre] Bundled {out_name} ({len(slugs)} chapters)")


def main():
    parser = argparse.ArgumentParser(description="Ingest sources from sources.json into raw_extract/")
    parser.add_argument("--id", type=str, help="Ingest a single source by id")
    parser.add_argument("--batch", type=int, help="Ingest all sources matching batch number")
    args = parser.parse_args()

    with open(SOURCES_FILE, "r", encoding="utf-8") as f:
        reg = json.load(f)

    handlers = {
        "xv6-os": ingest_xv6,
        "re4b": ingest_re4b,
        "ctf-wiki-re-pwn": ingest_ctf_wiki,
        "ostep": ingest_ostep,
        "owasp-wstg": ingest_owasp_wstg,
        "mml-book": ingest_mml_book,
        "d2l": ingest_d2l,
        "google-sre": ingest_google_sre,
    }

    targets = [
        s for s in reg["sources"]
        if (args.id and s["id"] == args.id) or (args.batch is not None and s.get("batch") == args.batch)
    ]
    for entry in targets:
        sid = entry["id"]
        fn = handlers.get(sid)
        if not fn:
            print(f"  [{sid}] No download handler needed (uses learnxinyminutes or already ingested)")
            continue
        print(f"\n=== Ingesting [{sid}] ===")
        fn(entry)

    print("\nINGESTION COMPLETE.")


if __name__ == "__main__":
    main()
