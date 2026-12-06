import os
import re
import pymupdf

PDF_PATH = "Game Hacking - Developing Autonomous Bots For Online Games (2016).pdf"
OUT_DIR = "raw_extract"

UNITS = [
    ("00_front.txt", [7] + list(range(17, 27)), "Front Matter, Foreword, Acknowledgments, Introduction"),
    ("01_ch01.txt", list(range(29, 49)), "Chapter 1: Scanning Memory Using Cheat Engine"),
    ("02_ch02.txt", list(range(49, 74)), "Chapter 2: Debugging Games with OllyDbg"),
    ("03_ch03.txt", list(range(75, 88)), "Chapter 3: Reconnaissance with Process Monitor and Process Explorer"),
    ("04a_ch04_part1.txt", list(range(91, 105)), "Chapter 4 Part 1: Variables, Data Structures, Unions, Classes & VF Tables"),
    ("04b_ch04_part2.txt", list(range(104, 123)), "Chapter 4 Part 2: x86 Assembly Crash Course & Closing Thoughts"),
    ("05_ch05.txt", list(range(123, 145)), "Chapter 5: Advanced Memory Forensics"),
    ("06_ch06.txt", list(range(145, 157)), "Chapter 6: Reading from and Writing to Game Memory"),
    ("07_ch07.txt", list(range(159, 174)), "Chapter 7: Code Injection"),
    ("08a_ch08_part1.txt", list(range(175, 195)), "Chapter 8 Part 1: NOPing & Hooking (Call, VF Table, IAT, Jump)"),
    ("08b_ch08_part2.txt", list(range(195, 212)), "Chapter 8 Part 2: Adobe AIR Hooks, Direct3D Hooks & Closing Thoughts"),
    ("09_ch09.txt", list(range(215, 229)), "Chapter 9: Using Extrasensory Perception to Ward Off Fog of War"),
    ("10_ch10.txt", list(range(229, 246)), "Chapter 10: Responsive Hacks"),
    ("11_ch11.txt", list(range(247, 271)), "Chapter 11: Putting It All Together: Writing Autonomous Bots"),
    ("12_ch12.txt", list(range(271, 290)), "Chapter 12: Staying Hidden"),
]

def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    doc = pymupdf.open(PDF_PATH)
    for filename, pages, title in UNITS:
        chunks = [f"TITLE: {title}", f"PDF_PAGES: {pages[0]}..{pages[-1]}" if len(pages) > 1 else f"PDF_PAGES: {pages}", ""]
        figs, tbls, lsts = [], [], []
        for p_num in pages:
            text = doc[p_num - 1].get_text()
            chunks.append(f"=== PDF PAGE {p_num} ===")
            chunks.append(text.strip())
            chunks.append("")
            for line in text.splitlines():
                s = line.strip()
                if re.match(r"^Figure \d+-\d+:", s):
                    figs.append(s)
                elif re.match(r"^Table \d+-\d+:", s):
                    tbls.append(s)
                elif re.match(r"^Listing \d+-\d+:", s):
                    lsts.append(s)
        header_meta = [
            f"FIGURES_IN_RANGE: {figs}",
            f"TABLES_IN_RANGE: {tbls}",
            f"LISTINGS_IN_RANGE: {lsts}",
            "=" * 60,
            ""
        ]
        out_path = os.path.join(OUT_DIR, filename)
        with open(out_path, "w", encoding="utf-8") as f:
            f.write("\n".join(chunks[:3] + header_meta + chunks[3:]))
        words = sum(len(doc[p - 1].get_text().split()) for p in pages)
        print(f"Wrote {out_path} ({len(pages)} pages, ~{words} words, {len(figs)} figs, {len(tbls)} tbls, {len(lsts)} lsts)")

if __name__ == "__main__":
    main()
