#!/usr/bin/env python3
"""design: exact edits of finished designs (certificates, cards, posters, invoices…), without redrawing them.

  design info FILE                      what is in it, and preview.png with a percent grid
  design replace FILE -o OUT --box L,T,R,B --text NEW [--old OLD] [--font NAME] [--color #hex] [--align auto|left|center|right] [--scale 1.0]
  design erase FILE -o OUT --box L,T,R,B
  design write FILE -o OUT --box L,T,R,B --text NEW --font NAME [--color #hex] [--align …]
  design place FILE -o OUT --box L,T,R,B --image LOGO.png
  design fonts --box L,T,R,B --old OLD FILE   the installed fonts that look most like the old text
  design export FILE -o OUT [--size keep|A4|A3|A5|Letter|WxH(mm)] [--fit cover|contain] [--dpi 300] [--page 1]

Boxes are percent of the page (left,top,right,bottom), drawn loosely AROUND the text: the exact ink inside is
found by itself. Anything that crosses the edge of the box (lines, background shapes) is left alone.
Vector files (pdf, ai, eps, svg) stay vector when OUT is pdf or svg; pictures keep every pixel outside the text.
Give --old (the text that is there now): then the font, size and baseline are matched to it.
"""
import argparse, json, os, re, subprocess, sys, tempfile
from html import escape

import cv2
import fitz
import numpy as np
from PIL import Image, ImageDraw, ImageFont

RASTER = {"png", "jpg", "jpeg", "webp", "tif", "tiff", "bmp"}
SIZES = {"A3": (420, 297), "A4": (297, 210), "A5": (210, 148), "LETTER": (279.4, 215.9)}
Image.MAX_IMAGE_PIXELS = 200_000_000


def ext(p):
    return os.path.splitext(p)[1].lower().lstrip(".")


def run(*a):
    r = subprocess.run(a, capture_output=True, text=True, timeout=150)
    if r.returncode:
        sys.exit(f"{a[0]} failed: {(r.stderr or r.stdout)[-400:]}")
    return r.stdout


def tmp(suffix):
    f = tempfile.NamedTemporaryFile(suffix=suffix, delete=False)
    f.close()
    return f.name


def open_vector(path):
    """Any vector design as a PDF document."""
    e = ext(path)
    if e == "eps" or e == "ps" or (e == "ai" and open(path, "rb").read(4) != b"%PDF"):
        out = tmp(".pdf")
        run("gs", "-q", "-dNOPAUSE", "-dBATCH", "-dSAFER", "-dEPSCrop", "-sDEVICE=pdfwrite", f"-sOutputFile={out}", path)
        path = out
    elif e in ("svg", "svgz"):
        out = tmp(".pdf")
        run("inkscape", path, "--export-type=pdf", f"--export-filename={out}")
        path = out
    return fitz.open(path, filetype="pdf")


def is_raster(p):
    return ext(p) in RASTER


def pixels(page, width=3000):
    z = width / page.rect.width
    p = page.get_pixmap(matrix=fitz.Matrix(z, z), alpha=False)
    return np.frombuffer(p.samples, np.uint8).reshape(p.height, p.width, 3).copy()


def load(path, page=1):
    """(kind, document or RGBA picture, RGB pixels to look at)"""
    if is_raster(path):
        im = Image.open(path)
        im = im.convert("RGBA") if im.mode in ("RGBA", "LA", "P") else im.convert("RGB")
        return "raster", im, np.array(im.convert("RGB"))
    doc = open_vector(path)
    return "vector", doc, pixels(doc[page - 1])


def box_of(s, w, h):
    v = [float(x) for x in re.split(r"[,\s]+", s.strip("[]() "))]
    if len(v) != 4 or not (0 <= v[0] < v[2] <= 100 and 0 <= v[1] < v[3] <= 100):
        sys.exit("--box is left,top,right,bottom in percent, e.g. 25,40,75,52")
    return [int(round(v[0] * w / 100)), int(round(v[1] * h / 100)), int(round(v[2] * w / 100)), int(round(v[3] * h / 100))]


def ink(px, b, colour=None):
    """Mask of the text inside a box, its exact bounds, its colour and the colour behind it."""
    x0, y0, x1, y1 = b
    part = px[y0:y1, x0:x1].astype(np.float32)
    if min(part.shape[:2]) < 4:
        sys.exit("The box is too small.")
    m = max(2, min(part.shape[:2]) // 25)
    rim = np.concatenate([part[:m].reshape(-1, 3), part[-m:].reshape(-1, 3), part[:, :m].reshape(-1, 3), part[:, -m:].reshape(-1, 3)])
    bg = np.median(rim, axis=0)
    far = np.linalg.norm(part - bg, axis=2)
    if far.max() < 30:
        sys.exit("There is nothing written in that box. Look at preview.png again and choose the box from its grid.")
    grey = np.clip(far, 0, 255).astype(np.uint8)
    t, _ = cv2.threshold(grey, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    mask = (far > max(18, t * 0.55)).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    H, W = mask.shape
    keep = np.zeros_like(mask)
    for i in range(1, n):
        x, y, w, h, a = st[i]
        crosses = x <= 0 or y <= 0 or x + w >= W or y + h >= H
        rule = w > 0.55 * W and h < max(6, 0.06 * H)  # a line under or over the text
        if not crosses and not rule and a >= 4:
            keep[lab == i] = 1
    if keep.sum() < 20:
        sys.exit("The text touches the edge of the box. Draw the box a little larger around it, without taking in other shapes.")
    ys, xs = np.where(keep)
    core = part[cv2.erode(keep, np.ones((3, 3), np.uint8)) > 0]
    if len(core) < 10:
        core = part[keep > 0]
    d = np.linalg.norm(core - bg, axis=1)
    col = np.median(core[d >= np.percentile(d, 60)], axis=0)
    return keep, [x0 + int(xs.min()), y0 + int(ys.min()), x0 + int(xs.max()) + 1, y0 + int(ys.max()) + 1], col.astype(int), bg.astype(int), float(np.std(rim, axis=0).max())


def hexed(c):
    return "#%02x%02x%02x" % tuple(int(v) for v in c)


# ---------------------------------------------------------------- text

_fonts = None


def fonts():
    global _fonts
    if _fonts is None:
        _fonts = []
        for line in subprocess.run(["fc-list", "--format", "%{file}\t%{family[0]}\t%{style[0]}\n"], capture_output=True, text=True).stdout.splitlines():
            f, fam, style = (line.split("\t") + ["", ""])[:3]
            if f.lower().endswith((".ttf", ".otf")):
                _fonts.append((f, fam, style))
        _fonts.sort()
    return _fonts


def find_font(name):
    if os.path.exists(name):
        run("cp", name, os.path.expanduser("~/.fonts/")) if os.path.isdir(os.path.expanduser("~/.fonts")) else None
        f = ImageFont.truetype(name, 20)
        return name, f.getname()[0], f.getname()[1]
    want = re.sub(r"[^a-z0-9]", "", name.lower())
    best = None
    for f, fam, style in fonts():
        full = re.sub(r"[^a-z0-9]", "", (fam + style).lower())
        famn = re.sub(r"[^a-z0-9]", "", fam.lower())
        s = 3 if full == want or (famn == want and style.lower() in ("regular", "")) else 2 if famn == want else 1 if want in full else 0
        if s and (best is None or s > best[0]):
            best = (s, (f, fam, style))
    if not best:
        sys.exit(f'No font called "{name}". See: fc-list : family | sort -u')
    return best[1]


def ink_image(path, text, size):
    """The text alone (black on white, cropped) and where its baseline is below the top of the ink."""
    f = ImageFont.truetype(path, size)
    l, t, r, b = f.getbbox(text, anchor="ls")
    if r - l < 2 or b - t < 2:
        return None
    im = Image.new("L", (r - l + 8, b - t + 8), 0)
    ImageDraw.Draw(im).text((4 - l, 4 - t), text, font=f, fill=255, anchor="ls")
    a = np.array(im)
    ys, xs = np.where(a > 100)
    if not len(ys):
        return None
    return a[ys.min():ys.max() + 1, xs.min():xs.max() + 1], (4 - t) - ys.min(), xs.min() - (4 - l)


def covers(path, text):
    from fontTools.ttLib import TTFont

    try:
        cmap = TTFont(path, lazy=True, fontNumber=0).getBestCmap()
        return all(ord(c) in cmap for c in text if not c.isspace())
    except Exception:
        return False


def match_fonts(mask_crop, old, top=6):
    """Installed fonts by how much the old text, set in them, looks like what is in the design."""
    H = 160
    h, w = mask_crop.shape
    W = max(20, int(w * H / h))
    target = cv2.GaussianBlur(cv2.resize(mask_crop.astype(np.float32) * 255, (W, H), interpolation=cv2.INTER_AREA), (0, 0), 2.2)
    tn = target - target.mean()
    out = []
    for f, fam, style in fonts():
        if "Noto" in fam and "Arabic" not in fam and "Naskh" not in fam and "Kufi" not in fam and fam not in ("Noto Sans", "Noto Serif"):
            continue
        if not covers(f, old):
            continue
        try:
            r = ink_image(f, old, 150)
        except Exception:
            continue
        if r is None:
            continue
        a = r[0]
        shape = (a.shape[1] / a.shape[0]) / (w / h)
        s = cv2.GaussianBlur(cv2.resize(a.astype(np.float32), (W, H), interpolation=cv2.INTER_AREA), (0, 0), 2.2)
        sn = s - s.mean()
        sim = float((sn * tn).sum() / (np.sqrt((sn ** 2).sum() * (tn ** 2).sum()) + 1e-6))
        out.append((sim - 0.5 * abs(np.log(shape)), f, fam, style))
    out.sort(reverse=True)
    seen, best = set(), []
    for s, f, fam, style in out:
        if (fam, style) not in seen:
            seen.add((fam, style))
            best.append((round(s, 3), f, fam, style))
    return best[:top]


def text_pdf(text, font, colour, size_px=400):
    """The text as outlines on its own PDF page (shaping, kerning and Arabic by Pango); returns (doc, ink rect)."""
    _, fam, style = font
    s = style.lower()
    weight = 100 if "thin" in s else 200 if "extralight" in s else 300 if "light" in s else 500 if "medium" in s else 600 if "semibold" in s or "demibold" in s else 800 if "extrabold" in s else 900 if "black" in s else 700 if "bold" in s else 400
    italic = "italic" if "italic" in s or "oblique" in s else "normal"
    rtl = bool(re.search(r"[\u0590-\u08ff\ufb50-\ufeff]", text))
    W, H = max(4000, int(len(text) * size_px * 1.4)), size_px * 5
    svg = tmp(".svg")
    open(svg, "w").write(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}"><text x="{W/2}" y="{H*0.6}" text-anchor="middle" '
        f'{"direction=" + chr(34) + "rtl" + chr(34) if rtl else ""} xml:space="preserve" style="font-family:\'{escape(fam)}\';font-weight:{weight};font-style:{italic};font-size:{size_px}px;fill:{colour}">{escape(text)}</text></svg>'
    )
    pdf = tmp(".pdf")
    run("inkscape", svg, "--export-type=pdf", "--export-text-to-path", f"--export-filename={pdf}")
    d = fitz.open(pdf)
    k = d[0].rect.width / W
    r = fitz.Rect()
    for x in d[0].get_drawings():
        r |= x["rect"]
    if r.is_empty:
        sys.exit("That font has no letters for this text. Choose another one.")
    return d, r, H * 0.6 * k, size_px * k


def plan(px, b, a):
    """Where the new text goes: its rectangle in pixels, the font and the colour."""
    mask, r, col, bg, noise = ink(px, b)
    crop = mask[r[1] - b[1]:r[3] - b[1], r[0] - b[0]:r[2] - b[0]]
    note = []
    if a.font:
        font = find_font(a.font)
    elif a.old:
        best = match_fonts(crop, a.old)
        if not best:
            sys.exit("Give --font: no installed font has the letters of --old.")
        font = best[0][1:]
        note.append("closest fonts: " + ", ".join(f"{x[2]} {x[3]} ({x[0]})" for x in best[:4]))
        if best[0][0] < 0.55:
            note.append("no close match: compare, and choose --font yourself if it looks wrong")
    else:
        sys.exit("Give --old with the text that is there now (then the font is matched), or --font.")
    colour = a.color or hexed(col)
    d, ir, base, unit = text_pdf(a.text, font, colour)
    ow, oh = r[2] - r[0], r[3] - r[1]
    if a.old:
        o = ink_image(font[0], a.old, 600)
        if o is None:
            sys.exit("--old can't be set in this font.")
        k_old = ow / o[0].shape[1]
        size = 600 * k_old  # font size in pixels of the design
        baseline = r[1] + o[1] * (oh / o[0].shape[0])
    else:
        size = unit * oh / ir.height
        baseline = r[1] + (base - ir.y0) * oh / ir.height
    size *= a.scale
    k = size / unit
    w, room = ir.width * k, (b[2] - b[0]) * 1.0
    if w > room:
        note.append(f"made {round(room / w * 100)}% as large, to stay inside the box")
        k *= room / w
        w = room
    cx = (r[0] + r[2]) / 2
    align = a.align
    if align == "auto":
        align = "center"
    x0 = cx - w / 2 if align == "center" else r[0] if align == "left" else r[2] - w
    y0 = baseline - (base - ir.y0) * k
    return {"mask": mask, "old": r, "bg": bg, "noise": noise, "doc": d, "ink": ir, "to": [x0, y0, x0 + w, y0 + ir.height * k], "font": f"{font[1]} {font[2]}", "colour": colour, "note": note}


# ---------------------------------------------------------------- changing the file


def clear_raster(im, b, mask):
    """Paint out only the text: a smooth background is rebuilt from around it, a busy one is inpainted."""
    a = np.array(im)
    x0, y0, x1, y1 = b
    pad = max(2, round(max(im.size) / 700))
    m = cv2.dilate(mask, np.ones((2 * pad + 1, 2 * pad + 1), np.uint8))
    part = a[y0:y1, x0:x1, :3].copy()
    around = (cv2.dilate(m, np.ones((6 * pad + 1, 6 * pad + 1), np.uint8)) > 0) & (m == 0)
    if around.any() and part[around].astype(np.float32).std(axis=0).max() < 9:
        w = (m == 0).astype(np.float32)
        s = max(3.0, min(part.shape[:2]) / 6)
        num = cv2.GaussianBlur(part.astype(np.float32) * w[..., None], (0, 0), s)
        den = cv2.GaussianBlur(w, (0, 0), s)[..., None]
        part = np.where((m > 0)[..., None], np.where(den > 1e-3, num / np.maximum(den, 1e-3), np.median(part[around], axis=0)), part).clip(0, 255).astype(np.uint8)
    else:
        part = cv2.cvtColor(cv2.inpaint(cv2.cvtColor(part, cv2.COLOR_RGB2BGR), m, 3 + pad, cv2.INPAINT_TELEA), cv2.COLOR_BGR2RGB)
    a[y0:y1, x0:x1, :3] = part
    return Image.fromarray(a, im.mode)


def clear_vector(page, r, scale):
    """Take out the letters (live text, or outlines that lie wholly inside); shapes that go beyond stay."""
    pad = 1.5
    rect = fitz.Rect(r[0] / scale - pad, r[1] / scale - pad, r[2] / scale + pad, r[3] / scale + pad)
    page.add_redact_annot(rect, fill=False, cross_out=False)
    page.apply_redactions(images=fitz.PDF_REDACT_IMAGE_NONE, graphics=fitz.PDF_REDACT_LINE_ART_REMOVE_IF_COVERED, text=fitz.PDF_REDACT_TEXT_REMOVE)


def put_raster(im, d, ir, to):
    w, h = max(1, round(to[2] - to[0])), max(1, round(to[3] - to[1]))
    z = 2 * w / ir.width
    p = d[0].get_pixmap(matrix=fitz.Matrix(z, z), clip=ir, alpha=True)
    t = Image.frombytes("RGBA", (p.width, p.height), p.samples).resize((w, h), Image.LANCZOS)
    base = im.convert("RGBA")
    base.alpha_composite(t, (max(0, round(to[0])), max(0, round(to[1]))))
    return base if im.mode == "RGBA" else base.convert("RGB")


def save(kind, thing, out, dpi=300, pno=1):
    e = ext(out)
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    if kind == "raster":
        if e == "pdf":
            d = fitz.open()
            f = tmp(".png")
            thing.save(f)
            pg = d.new_page(width=thing.width * 72 / dpi, height=thing.height * 72 / dpi)
            pg.insert_image(pg.rect, filename=f)
            d.save(out, deflate=True)
        elif e in ("jpg", "jpeg"):
            thing.convert("RGB").save(out, quality=96, subsampling=0, dpi=(dpi, dpi))
        else:
            thing.save(out, dpi=(dpi, dpi)) if e == "png" else thing.save(out, quality=96)
        return
    if e in RASTER:
        z = dpi / 72
        long = max(thing[pno - 1].rect.width, thing[pno - 1].rect.height) * z
        z *= max(1, 3000 / long) if long < 3000 else min(1, 9000 / long)
        p = thing[pno - 1].get_pixmap(matrix=fitz.Matrix(z, z), alpha=False)
        Image.frombytes("RGB", (p.width, p.height), p.samples).save(out, **({"quality": 96} if e != "png" else {}))
        return
    pdf = out if e == "pdf" else tmp(".pdf")
    thing.save(pdf, garbage=3, deflate=True)
    if e == "svg":
        run("inkscape", pdf, "--export-type=svg", "--export-plain-svg", f"--export-filename={out}")
    elif e != "pdf":
        sys.exit("OUT can be pdf, svg, png, jpg or webp.")


def shot(kind, thing, pno, b, name="after.png"):
    """The changed part, large, to check with the eyes."""
    px = np.array(thing.convert("RGB")) if kind == "raster" else pixels(thing[pno - 1])
    h, w = px.shape[:2]
    mx, my = int((b[2] - b[0]) * 0.25), int((b[3] - b[1]) * 0.6)
    c = Image.fromarray(px[max(0, b[1] - my):min(h, b[3] + my), max(0, b[0] - mx):min(w, b[2] + mx)])
    c.thumbnail((1400, 1000))
    c.save(name)
    full = Image.fromarray(px)
    full.thumbnail((1400, 1400))
    full.save("full.png")


def cmd_info(a):
    kind, thing, px = load(a.file, a.page)
    h, w = px.shape[:2]
    d = {"file": a.file, "kind": kind}
    if kind == "raster":
        d["pixels"] = [w, h]
        d["prints_well_up_to_cm_at_300dpi"] = [round(w / 300 * 2.54, 1), round(h / 300 * 2.54, 1)]
    else:
        pg = thing[a.page - 1]
        d.update(pages=len(thing), size_mm=[round(pg.rect.width * 25.4 / 72, 1), round(pg.rect.height * 25.4 / 72, 1)])
        W, H = pg.rect.width, pg.rect.height
        lines = []
        for bl in pg.get_text("dict")["blocks"]:
            for ln in bl.get("lines", []):
                t = "".join(s["text"] for s in ln["spans"]).strip()
                if t:
                    x = ln["bbox"]
                    s = ln["spans"][0]
                    lines.append({"text": t[:120], "box": [round(x[0] / W * 100, 1), round(x[1] / H * 100, 1), round(x[2] / W * 100, 1), round(x[3] / H * 100, 1)], "font": s["font"], "pt": round(s["size"], 1), "colour": "#%06x" % s["color"]})
        d["live_text"] = lines[:60]
        if not lines:
            d["note"] = "The letters are outlines (normal in stock designs). design replace handles them."
        d["pictures"] = len(pg.get_images())
    im = Image.fromarray(px)
    im.thumbnail((1500, 1500))
    dr = ImageDraw.Draw(im, "RGBA")
    f = ImageFont.truetype(find_font("Inter")[0], 13)
    for i in range(0, 100, 5):
        for v in (0, 1):
            p = (im.width if v == 0 else im.height) * i / 100
            dr.line([(p, 0), (p, im.height)] if v == 0 else [(0, p), (im.width, p)], fill=(255, 0, 90, 130 if i % 10 == 0 else 45), width=1)
            if i % 10 == 0 and i:
                at = (p + 2, 1) if v == 0 else (1, p + 1)
                dr.rectangle([at, (at[0] + 20, at[1] + 15)], fill=(255, 255, 255, 210))
                dr.text(at, str(i), fill=(220, 0, 80, 255), font=f)
    im.save("preview.png")
    d["preview"] = "preview.png (grid = percent of the page)"
    print(json.dumps(d, ensure_ascii=False, indent=1))


def cmd_change(a):
    kind, thing, px = load(a.file, a.page)
    h, w = px.shape[:2]
    b = box_of(a.box, w, h)
    said = {}
    if a.cmd == "place":
        logo = Image.open(a.image).convert("RGBA")
        k = min((b[2] - b[0]) / logo.width, (b[3] - b[1]) / logo.height)
        nw, nh = logo.width * k, logo.height * k
        x, y = (b[0] + b[2] - nw) / 2, (b[1] + b[3] - nh) / 2
        if kind == "raster":
            base = thing.convert("RGBA")
            base.alpha_composite(logo.resize((round(nw), round(nh)), Image.LANCZOS), (round(x), round(y)))
            thing = base if thing.mode == "RGBA" else base.convert("RGB")
        else:
            s = w / thing[a.page - 1].rect.width
            f = tmp(".png")
            logo.save(f)
            thing[a.page - 1].insert_image(fitz.Rect(x / s, y / s, (x + nw) / s, (y + nh) / s), filename=f)
    elif a.cmd == "write":
        font = find_font(a.font)
        d, ir, base, unit = text_pdf(a.text, font, a.color or "#222222")
        k = min((b[2] - b[0]) / ir.width, (b[3] - b[1]) / ir.height) * a.scale
        nw, nh = ir.width * k, ir.height * k
        x = b[0] if a.align == "left" else b[2] - nw if a.align == "right" else (b[0] + b[2] - nw) / 2
        to = [x, (b[1] + b[3] - nh) / 2]
        to += [to[0] + nw, to[1] + nh]
        thing = put(kind, thing, a.page, w, d, ir, to)
        said["font"] = f"{font[1]} {font[2]}"
    else:
        if a.cmd == "erase":
            mask, r, _, _, _ = ink(px, b)
        else:
            p = plan(px, b, a)
            mask, r = p["mask"], p["old"]
            said = {"font": p["font"], "colour": p["colour"], **({"notes": p["note"]} if p["note"] else {})}
        if kind == "raster":
            thing = clear_raster(thing, b, mask)
        else:
            s = w / thing[a.page - 1].rect.width
            clear_vector(thing[a.page - 1], r, s)
            left = pixels(thing[a.page - 1])[r[1]:r[3], r[0]:r[2]].astype(int)
            was = px[r[1]:r[3], r[0]:r[2]].astype(int)
            m = mask[r[1] - b[1]:r[3] - b[1], r[0] - b[0]:r[2] - b[0]] > 0
            same = float((np.abs(left - was).max(axis=2)[m] < 25).mean())
            if same > 0.25:
                # The words are part of a picture or of one large outline: go on with pixels.
                kind, thing = "raster", Image.fromarray(pixels(thing[a.page - 1], 5000))
                k = thing.width / w
                b = [round(v * k) for v in b]
                a.scale, px = a.scale, np.array(thing)
                if a.cmd == "replace":
                    p = plan(px, b, a)
                    mask = p["mask"]
                else:
                    mask = ink(px, b)[0]
                thing = clear_raster(thing, b, mask)
                said["notes"] = said.get("notes", []) + ["these letters couldn't be separated as vectors, so the page was turned into a 5000 px picture"]
                w = thing.width
        if a.cmd == "replace":
            thing = put(kind, thing, a.page, w, p["doc"], p["ink"], p["to"])
    save(kind, thing, a.out, pno=a.page)
    shot(kind, thing, a.page, b)
    print(json.dumps({"saved": a.out, "kind": kind, **said, "look_at": ["after.png (the changed part, large)", "full.png"]}, ensure_ascii=False))


def put(kind, thing, pno, w, d, ir, to):
    if kind == "raster":
        return put_raster(thing, d, ir, to)
    page = thing[pno - 1]
    s = w / page.rect.width
    page.show_pdf_page(fitz.Rect(*[v / s for v in to]), d, 0, clip=ir, keep_proportion=False)
    return thing


def cmd_fonts(a):
    _, _, px = load(a.file, a.page)
    h, w = px.shape[:2]
    b = box_of(a.box, w, h)
    mask, r, col, _, _ = ink(px, b)
    for s, f, fam, style in match_fonts(mask[r[1] - b[1]:r[3] - b[1], r[0] - b[0]:r[2] - b[0]], a.old, 10):
        print(f"{s}\t{fam} {style}")
    print("colour", hexed(col))


def cmd_export(a):
    kind, thing, px = load(a.file, a.page)
    if a.size.lower() != "keep":
        h, w = px.shape[:2]
        m = re.match(r"^([\d.]+)\s*[x×]\s*([\d.]+)$", a.size)
        size = (float(m[1]), float(m[2])) if m else SIZES.get(a.size.upper())
        if not size:
            sys.exit("--size: keep, A3, A4, A5, Letter or WIDTHxHEIGHT in mm")
        if not m and w < h:
            size = size[::-1]
        d = fitz.open()
        pg = d.new_page(width=size[0] * 72 / 25.4, height=size[1] * 72 / 25.4)
        k = (max if a.fit == "cover" else min)(pg.rect.width / w, pg.rect.height / h)
        r = fitz.Rect(0, 0, w * k, h * k) + ((pg.rect.width - w * k) / 2, (pg.rect.height - h * k) / 2, (pg.rect.width - w * k) / 2, (pg.rect.height - h * k) / 2)
        if kind == "raster":
            f = tmp(".png")
            thing.save(f)
            pg.insert_image(r, filename=f)
        else:
            pg.show_pdf_page(r, thing, a.page - 1)
        kind, thing, a.page = "vector", d, 1
        lost = 1 - (pg.rect.width * pg.rect.height) / (r.width * r.height) if a.fit == "cover" else 0
        if lost > 0.03:
            print(f"note: {round(lost * 100)}% of the design is cut off at the edges; --fit contain shows all of it with margins")
    save(kind, thing, a.out, a.dpi, a.page)
    if ext(a.out) == "pdf":
        thing = fitz.open(a.out)
        p = Image.fromarray(pixels(thing[0], 1400))
        p.save("full.png")
    print(json.dumps({"saved": a.out, "bytes": os.path.getsize(a.out)}))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    for name in ("info", "replace", "erase", "write", "place", "fonts", "export"):
        q = s.add_parser(name)
        q.add_argument("file")
        q.add_argument("--page", type=int, default=1)
        if name not in ("info", "fonts"):
            q.add_argument("-o", "--out", required=True)
        if name in ("replace", "erase", "write", "place", "fonts"):
            q.add_argument("--box", required=True)
        if name in ("replace", "write"):
            q.add_argument("--text", required=True)
            q.add_argument("--font", required=name == "write")
            q.add_argument("--color")
            q.add_argument("--align", default="auto", choices=["auto", "left", "center", "right"])
            q.add_argument("--scale", type=float, default=1.0)
        if name in ("replace", "fonts"):
            q.add_argument("--old", required=name == "fonts")
        if name == "place":
            q.add_argument("--image", required=True)
        if name == "export":
            q.add_argument("--size", default="keep")
            q.add_argument("--fit", default="cover", choices=["cover", "contain"])
            q.add_argument("--dpi", type=int, default=300)
    a = p.parse_args()
    if not os.path.exists(a.file):
        sys.exit(f"No file {a.file}. Files here: {', '.join(sorted(os.listdir('.')))[:400]}")
    {"info": cmd_info, "fonts": cmd_fonts, "export": cmd_export}.get(a.cmd, cmd_change)(a)


main()
