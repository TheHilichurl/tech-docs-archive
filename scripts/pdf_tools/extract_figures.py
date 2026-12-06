import os
import re
import pymupdf

PDF_PATH = "Game Hacking - Developing Autonomous Bots For Online Games (2016).pdf"
OUT_DIR = os.path.join("docs", "assets", "figures")

def extract_all_figures():
    os.makedirs(OUT_DIR, exist_ok=True)
    doc = pymupdf.open(PDF_PATH)
    extracted = []

    for p_idx, page in enumerate(doc):
        p_num = p_idx + 1
        blocks = page.get_text("blocks")
        blocks_sorted = sorted(blocks, key=lambda b: (b[1], b[0]))

        cap_blocks = []
        for b in blocks_sorted:
            txt = " ".join(b[4].split())
            m = re.match(r"^Figure (\d+-\d+):\s*(.*)", txt)
            if m:
                cap_blocks.append((m.group(1), b, txt))

        if not cap_blocks:
            continue

        # Special side-by-side case on PDF page 259 (Figure 11-4 and Figure 11-5)
        if p_num == 259:
            rects = {
                "11-4": pymupdf.Rect(115, 342, 290, 511),
                "11-5": pymupdf.Rect(295, 342, 465, 511),
            }
            for fig_id, clip_rect in rects.items():
                pix = page.get_pixmap(clip=clip_rect, dpi=220)
                out_path = os.path.join(OUT_DIR, f"fig-{fig_id}.png")
                pix.save(out_path)
                extracted.append((fig_id, p_num, out_path, pix.width, pix.height))
            continue

        imgs = page.get_image_info()
        drawings = page.get_drawings()

        for fig_id, cap_b, cap_txt in cap_blocks:
            cx0, cy0, cx1, cy1 = cap_b[0], cap_b[1], cap_b[2], cap_b[3]

            # Special side-wrapped figure on page 113 (Figure 4-7: stack sits on right x>=325 next to prose on left)
            if fig_id == "4-7":
                clip_rect = pymupdf.Rect(330, 130, 462, 242)
                pix = page.get_pixmap(clip=clip_rect, dpi=220)
                out_path = os.path.join(OUT_DIR, f"fig-{fig_id}.png")
                pix.save(out_path)
                extracted.append((fig_id, p_num, out_path, pix.width, pix.height))
                continue

            # Find top_y from blocks above cy0
            top_y = 38.0
            for ob in blocks_sorted:
                if ob is cap_b:
                    continue
                ox0, oy0, ox1, oy1 = ob[0], ob[1], ob[2], ob[3]
                if oy1 >= cy0 - 3:
                    continue
                otxt = " ".join(ob[4].split())
                width = ox1 - ox0
                is_caption = bool(re.match(r"^(Figure|Table|Listing)\s+\d+-\d+:", otxt))
                is_note = otxt.startswith("N o t e") or otxt.startswith("Note ")
                is_prose = width > 235 and not re.match(r"^(SUB|ADD|PUSH|MOV|CALL|POP|JMP|RETN|int|void|char|bool)\b", otxt)
                is_heading = (60 <= ox0 <= 128) and width > 60 and len(otxt) > 8 and not otxt.startswith("0x") and not re.match(r"^[0-9A-F]{4,}$", otxt)
                if otxt in ("Original Code", "Hooked Code", "Trampoline", "Callback", "Register", "Memory", "Empty z-buffer", "Filled z-buffer", "Action System output Controller System"):
                    is_heading = False
                if is_caption or is_note or is_prose or is_heading:
                    if oy1 + 3 > top_y:
                        top_y = oy1 + 3

            # Check raster images whose vertical midpoint falls in [top_y - 12, cy0]
            band_imgs = []
            for im in imgs:
                ix0, iy0, ix1, iy1 = im["bbox"]
                ymid = (iy0 + iy1) / 2.0
                if ymid <= cy0 and ymid >= top_y - 10:
                    band_imgs.append(im["bbox"])

            band_draws = [
                d["rect"] for d in drawings
                if d["rect"].y1 <= cy0 + 6 and d["rect"].y0 >= top_y - 6 and d["rect"].width < 430
            ]

            if band_imgs:
                # Include both raster images and any callout/annotation drawings/text overlapping the image band
                bx0 = min(b[0] for b in band_imgs)
                by0 = min(b[1] for b in band_imgs)
                bx1 = max(b[2] for b in band_imgs)
                by1 = max(b[3] for b in band_imgs)
                for dr in band_draws:
                    if dr.y1 >= by0 - 8 and dr.y0 <= by1 + 8:
                        bx0 = min(bx0, dr.x0)
                        by0 = min(by0, dr.y0)
                        bx1 = max(bx1, dr.x1)
                        by1 = max(by1, dr.y1)
                clip_rect = pymupdf.Rect(
                    max(20.0, bx0 - 6),
                    max(28.0, by0 - 6),
                    min(page.rect.width - 20.0, bx1 + 6),
                    min(cy0 - 2, by1 + 6),
                )
            else:
                # Vector diagram with text labels
                inner_rects = list(band_draws)
                for ob in blocks_sorted:
                    if ob is cap_b:
                        continue
                    if ob[1] >= top_y - 2 and ob[3] <= cy0 - 2:
                        inner_rects.append(pymupdf.Rect(ob[0], ob[1], ob[2], ob[3]))
                if inner_rects:
                    ux0 = min(r.x0 for r in inner_rects)
                    uy0 = min(r.y0 for r in inner_rects)
                    ux1 = max(r.x1 for r in inner_rects)
                    uy1 = max(r.y1 for r in inner_rects)
                    clip_rect = pymupdf.Rect(
                        max(24.0, ux0 - 8),
                        max(30.0, min(top_y, uy0) - 4),
                        min(page.rect.width - 24.0, ux1 + 8),
                        min(cy0 - 2, uy1 + 6),
                    )
                else:
                    clip_rect = pymupdf.Rect(48.0, top_y, 468.0, cy0 - 2)

            if clip_rect.height < 20 or clip_rect.width < 20:
                clip_rect = pymupdf.Rect(48.0, max(36.0, cy0 - 220), 468.0, cy0 - 2)

            pix = page.get_pixmap(clip=clip_rect, dpi=220)
            out_path = os.path.join(OUT_DIR, f"fig-{fig_id}.png")
            pix.save(out_path)
            extracted.append((fig_id, p_num, out_path, pix.width, pix.height))

    print(f"Extracted {len(extracted)} figures:")
    for item in extracted:
        print(f"  fig-{item[0]}.png (p.{item[1]}) -> {item[3]}x{item[4]}")

if __name__ == "__main__":
    extract_all_figures()
