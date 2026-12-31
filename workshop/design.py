#!/usr/bin/env python3
"""design: exact edits of finished designs (certificates, cards, posters, invoices…), without redrawing them.

  design info FILE                      every line of text, numbered, and preview.png with the same numbers
  design replace FILE --set "7=New text" [--set "9=…"] -o OUT.pdf [-o OUT.png] [--print A4]
         options for the new text: [--old "7=what is written there"] [--font NAME] [--color #hex] [--align left|center|right] [--scale 1.0]
         or --box L,T,R,B --text NEW --old OLD, for something info has no number for
  design erase FILE --line 7 -o OUT      (or --box L,T,R,B)
  design write FILE -o OUT --box L,T,R,B --text NEW --font NAME [--color #hex] [--align …]
  design place FILE -o OUT --box L,T,R,B --image LOGO.png
  design fonts FILE --line 7 [--old "TEXT"]   the installed fonts that look most like it
  design open FILE                      what to work on: the best design inside a zip
  design export FILE -o OUT [--size keep|A4|A3|A5|Letter|WxH(mm)] [--fit cover|contain] [--dpi 300] [--page 1]

replace finds font, size, colour, baseline and side by itself, checks its own work, and fails (saving nothing) when
old letters would stay visible. Vector files (pdf, ai, eps, svg) stay vector when OUT is pdf or svg.
Boxes are percent of the page: left,top,right,bottom.
"""
import argparse, json, os, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher
from html import escape

import cv2

try:
    import pymupdf as fitz
except ImportError:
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
    pg = doc[page - 1]
    # A picture inside a pdf is looked at in its own size, so nothing gets coarser when it is edited.
    big = max([x[2] for x in pg.get_images()] or [0]) if len(pg.get_images()) == 1 and len(pg.get_drawings()) < 3 else 0
    return "vector", doc, pixels(pg, min(6000, max(3000, big)))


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


# ---------------------------------------------------------------- finding the lines of text


def pieces_vector(page, px):
    """Letters drawn as outlines: small filled shapes, with their exact bounds (in pixels of px)."""
    s = px.shape[1] / page.rect.width
    H, W = px.shape[:2]
    out, seen = [], set()
    for g in page.get_drawings():
        c = g.get("fill")
        q = g["rect"]
        x0, y0, x1, y1 = q.x0 * s, q.y0 * s, q.x1 * s, q.y1 * s
        w, h = x1 - x0, y1 - y0
        if c is None or h < 0.003 * H or h > 0.25 * H or w > 0.8 * W or w < 1 or x0 < -2 or y0 < -2 or x1 > W + 2 or y1 > H + 2:
            continue
        if len(g["items"]) < 3 and h < 0.006 * H:
            continue  # a rule
        if w > 0.12 * W and len(g["items"]) < 40:
            continue  # a plain shape, not a word drawn as one outline
        key = (round(x0), round(y0), round(x1), round(y1))
        if key in seen:
            continue
        col = np.array([v * 255 for v in (c if len(c) == 3 else (c[0],) * 3)])
        part = px[max(0, int(y0)):int(np.ceil(y1)), max(0, int(x0)):int(np.ceil(x1))].reshape(-1, 3).astype(float)
        if not len(part) or (np.linalg.norm(part - col, axis=1) < 40).mean() < 0.06:
            continue  # covered by something else
        seen.add(key)
        out.append({"r": [x0, y0, x1, y1], "c": col})
    return out


def pieces_raster(px):
    """Letters in a picture: small patches of one colour that stand out from what is around them."""
    H, W = px.shape[:2]
    k = min(1.0, 2000 / max(H, W))
    im = cv2.resize(px, (round(W * k), round(H * k)), interpolation=cv2.INTER_AREA) if k < 1 else px
    h, w = im.shape[:2]
    small = cv2.resize(im, (max(8, w // 4), max(8, h // 4)), interpolation=cv2.INTER_AREA)
    n = max(5, (min(small.shape[:2]) // 9) | 1)
    bg = cv2.resize(cv2.medianBlur(small, min(n, 101)), (w, h), interpolation=cv2.INTER_LINEAR)
    far = np.linalg.norm(im.astype(np.float32) - bg.astype(np.float32), axis=2)
    mask = (far > 45).astype(np.uint8)
    cnt, lab, st, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    out = []
    for i in range(1, min(cnt, 6000)):
        x, y, bw, bh, a = st[i]
        if bh < 0.006 * h or bh > 0.25 * h or bw > 0.7 * w or a < 12 or x == 0 or y == 0 or x + bw >= w or y + bh >= h:
            continue
        fill = a / (bw * bh)
        if (bw > 12 * bh and fill > 0.5) or fill > 0.97 and bw > 3 * bh:
            continue  # a rule or a bar
        m = lab[y:y + bh, x:x + bw] == i
        d = far[y:y + bh, x:x + bw][m]
        col = np.median(im[y:y + bh, x:x + bw][m][d >= np.percentile(d, 60)], axis=0)
        out.append({"r": [x / k, y / k, (x + bw) / k, (y + bh) / k], "c": col.astype(float)})
    return out


def group(pieces, near=45):
    """Pieces of one colour next to each other, at one height, are a line of text."""
    left = sorted(pieces, key=lambda p: p["r"][0])
    lines = []
    for p in left:
        x0, y0, x1, y1 = p["r"]
        best = None
        for ln in lines:
            if np.linalg.norm(ln["c"] - p["c"]) > near:
                continue
            hs = ln["h"]
            tail = ln["p"][-6:]
            ty0, ty1 = float(np.median([q["r"][1] for q in tail])), float(np.median([q["r"][3] for q in tail]))
            over = min(y1, ty1) - max(y0, ty0)
            if over < 0.45 * min(y1 - y0, ty1 - ty0):
                continue
            big, low = max(hs, y1 - y0), min(hs, y1 - y0)
            gap = x0 - ln["x1"]
            if gap > 1.9 * hs + 0.2 * big or (low < 0.12 * big):
                continue
            if best is None or gap < best[0]:
                best = (gap, ln)
        if best:
            ln = best[1]
            ln["p"].append(p)
            ln["x1"] = max(ln["x1"], x1)
            ln["h"] = float(np.median([q["r"][3] - q["r"][1] for q in ln["p"]]))
        else:
            lines.append({"p": [p], "x1": x1, "h": y1 - y0, "c": p["c"]})
    # Dots, accents and commas belong to the line whose bounds they touch.
    lines.sort(key=lambda ln: -len(ln["p"]))
    kept = []
    for ln in lines:
        ln["r"] = bounds(ln["p"])
        home = None
        if len(ln["p"]) <= 2:
            for k in kept:
                a, b = ln["r"], k["r"]
                if np.linalg.norm(k["c"] - ln["c"]) <= near and a[0] >= b[0] - k["h"] and a[2] <= b[2] + k["h"] and a[1] >= b[1] - 0.6 * k["h"] and a[3] <= b[3] + 0.6 * k["h"] and a[3] - a[1] < 1.1 * (b[3] - b[1]):
                    home = k
                    break
        if home:
            home["p"] += ln["p"]
            home["r"] = bounds(home["p"])
        else:
            kept.append(ln)
    return kept


def bounds(ps):
    return [min(p["r"][0] for p in ps), min(p["r"][1] for p in ps), max(p["r"][2] for p in ps), max(p["r"][3] for p in ps)]


def line_mask(px, ln):
    """The letters' own pixels: (mask, its whole-pixel rectangle)."""
    H, W = px.shape[:2]
    r = ln["r"]
    b = [max(0, int(r[0]) - 1), max(0, int(r[1]) - 1), min(W, int(np.ceil(r[2])) + 1), min(H, int(np.ceil(r[3])) + 1)]
    part = px[b[1]:b[3], b[0]:b[2]].astype(np.float32)
    inside = np.zeros(part.shape[:2], bool)
    for p in ln["p"]:
        q = p["r"]
        inside[max(0, int(q[1]) - b[1]):int(np.ceil(q[3])) - b[1] + 1, max(0, int(q[0]) - b[0]):int(np.ceil(q[2])) - b[0] + 1] = True
    dc = np.linalg.norm(part - ln["c"], axis=2)
    away = part[dc > 90]
    bg = np.median(away, axis=0) if len(away) else 255 - ln["c"]
    ln["bg"] = bg
    return ((dc < np.linalg.norm(part - bg, axis=2)) & inside).astype(np.uint8), b


def wipe_mask(px, ln, lines):
    """Everything to take away: the letters and also full stops, dots and commas too small to count as letters."""
    m0, b0 = line_mask(px, ln)
    e = max(3, round(0.35 * ln["h"]))
    b = [max(0, b0[0] - e), max(0, b0[1] - e), min(px.shape[1], b0[2] + e), min(px.shape[0], b0[3] + e)]
    m = np.zeros((b[3] - b[1], b[2] - b[0]), np.uint8)
    m[b0[1] - b[1]:b0[3] - b[1], b0[0] - b[0]:b0[2] - b[0]] = m0
    bits = []
    part = px[b[1]:b[3], b[0]:b[2]].astype(np.float32)
    rest = ((np.linalg.norm(part - ln["c"], axis=2) < 0.8 * np.linalg.norm(part - ln["bg"], axis=2)) & (m == 0)).astype(np.uint8)
    for o in lines:
        if o is ln:
            continue
        for p in o["p"]:
            q = p["r"]
            x0, y0, x1, y1 = int(q[0]) - b[0], int(q[1]) - b[1], int(np.ceil(q[2])) - b[0], int(np.ceil(q[3])) - b[1]
            if x1 > 0 and y1 > 0:
                rest[max(0, y0):y1 + 1, max(0, x0):x1 + 1] = 0
    n, lab, st, _ = cv2.connectedComponentsWithStats(rest, connectivity=8)
    H, W = m.shape
    for i in range(1, n):
        x, y, w, h, _ = st[i]
        if x > 0 and y > 0 and x + w < W and y + h < H and max(w, h) < 0.6 * ln["h"]:
            m[lab == i] = 1
            bits.append([b[0] + x, b[1] + y, b[0] + x + w, b[1] + y + h])
    return m, b, bits


def read(px, ln):
    """What the line says, as far as it can be read by machine: (text, confidence)."""
    m, _ = line_mask(px, ln)
    k = 60 / max(6, min(m.shape[0], 2.2 * ln["h"]))
    im = cv2.resize((1 - m) * 255, None, fx=k, fy=k, interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC)
    im = cv2.copyMakeBorder(im, 25, 25, 25, 25, cv2.BORDER_CONSTANT, value=255)
    f = tmp(".png")
    cv2.imwrite(f, im)
    best = ("", 0.0)
    for lang in ("eng", "ara"):
        try:
            tsv = subprocess.run(["tesseract", f, "-", "-l", lang, "--psm", "7", "tsv"], capture_output=True, text=True, timeout=20, env={**os.environ, "OMP_THREAD_LIMIT": "1"}).stdout
        except Exception:
            break
        ws = [(c[11], float(c[10])) for c in (x.split("\t") for x in tsv.splitlines()[1:]) if len(c) > 11 and c[11].strip()]
        if ws:
            t, c = " ".join(w for w, _ in ws), sum(v for _, v in ws) / len(ws)
            if c > best[1]:
                best = (t, c)
        if best[1] > 75:
            break
    return best


def text_lines(kind, thing, pno, px):
    """All lines of text on the page, top to bottom, numbered from 1."""
    H, W = px.shape[:2]
    lines = []
    if kind == "vector":
        page = thing[pno - 1]
        s = W / page.rect.width
        for bl in page.get_text("dict")["blocks"]:
            for l in bl.get("lines", []):
                sp = [x for x in l["spans"] if x["text"].strip()]
                if not sp:
                    continue
                c = sp[0]["color"]
                col = np.array([c >> 16 & 255, c >> 8 & 255, c & 255], float)
                ps = [{"r": [v * s for v in x["bbox"]], "c": col} for x in sp]
                lines.append({"p": ps, "r": bounds(ps), "c": col, "h": sp[0]["size"] * s * 0.6, "live": True, "text": "".join(x["text"] for x in l["spans"]).strip(), "conf": 100, "font": sp[0]["font"], "size": sp[0]["size"] * s, "base": sp[0]["origin"][1] * s})
        found = group(pieces_vector(page, px))
        if len(found) + len(lines) < 2 and page.get_images():
            found = group(pieces_raster(px), 80)
            for ln in found:
                ln["picture"] = True
    else:
        found = group(pieces_raster(px), 80)
    found = [ln for ln in found if len(ln["p"]) >= 2 or ln["r"][2] - ln["r"][0] > 2.5 * (ln["r"][3] - ln["r"][1])]
    found.sort(key=lambda ln: -(ln["r"][2] - ln["r"][0]) * ln["h"])
    found = found[:45]
    with ThreadPoolExecutor(4) as ex:
        for ln, (t, c) in zip(found, ex.map(lambda ln: read(px, ln), found)):
            ln["text"], ln["conf"] = t, round(c)
    for ln in found:
        letters = len(re.sub(r"[\W\d_]", "", ln["text"])) + len(re.sub(r"\D", "", ln["text"]))
        wide = (ln["r"][2] - ln["r"][0]) > 2.2 * (ln["r"][3] - ln["r"][1])
        if (letters >= 2 and ln["conf"] >= 35) or (len(ln["p"]) >= 4 and wide):
            lines.append(ln)
    lines.sort(key=lambda ln: (round((ln["r"][1] + ln["r"][3]) / 2 / (0.012 * H)), ln["r"][0]))
    for i, ln in enumerate(lines, 1):
        ln["n"] = i
    return lines


def pct(r, w, h):
    return [round(r[0] / w * 100, 1), round(r[1] / h * 100, 1), round(r[2] / w * 100, 1), round(r[3] / h * 100, 1)]


def side_of(ln, lines, W):
    """Which side the line is set to (the one it shares with its neighbours), and the width its column has."""
    x0, x1 = ln["r"][0], ln["r"][2]
    tol = 0.012 * W
    votes = {"center": [], "right": [], "left": []}
    for o in lines:
        if o is ln or o["conf"] < 35:
            continue
        a, b = o["r"][0], o["r"][2]
        if min(x1, b) - max(x0, a) <= 0:
            continue
        d = {"center": abs((a + b) - (x0 + x1)) / 2, "right": abs(b - x1), "left": abs(a - x0)}
        k = min(d, key=d.get)
        if d[k] < tol:
            votes[k].append(o)
    side = max(votes, key=lambda k: len(votes[k]))
    if not votes[side]:
        side = "center"
    mates = votes[side] + [ln]
    room = max(o["r"][2] - o["r"][0] for o in mates)
    return side, max(room, (x1 - x0) * (1.0 if len(mates) > 1 else 1.1))


# ---------------------------------------------------------------- text

_fonts = None


def fonts():
    global _fonts
    if _fonts is None:
        _fonts = []
        for line in subprocess.run(["fc-list", "--format", "%{file}\t%{family[0]}\t%{style[0]}\n"], capture_output=True, text=True).stdout.splitlines():
            f, fam, style = (line.split("\t") + ["", ""])[:3]
            if f.lower().endswith((".ttf", ".otf")) and not re.search(r"D050000L|Symbol|Dingbat|Emoji|Math", fam):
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


def heft(ink):
    """How thick the strokes are, compared with the height of the words."""
    m = (ink > 0).astype(np.uint8)
    edge = int(cv2.morphologyEx(m, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)).sum())
    return 4.0 * float(m.sum()) / max(1, edge) / m.shape[0]


def match_fonts(mask_crop, old, top=6):
    """Installed fonts by how much the old text, set in them, looks like what is in the design."""
    H = 160
    h, w = mask_crop.shape
    W = max(20, int(w * H / h))
    target = cv2.GaussianBlur(cv2.resize(mask_crop.astype(np.float32) * 255, (W, H), interpolation=cv2.INTER_AREA), (0, 0), 2.2)
    tn = target - target.mean()
    big = cv2.resize(mask_crop, (max(20, int(w * 150 / h)), 150), interpolation=cv2.INTER_NEAREST)
    thick = heft(big)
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
        # When no font is the same one, the closest in thickness looks right; a hairline script never does.
        k = 150 / a.shape[0]
        same = cv2.resize(a, (max(20, int(a.shape[1] * k)), 150), interpolation=cv2.INTER_AREA) > 100
        out.append((sim - 0.5 * abs(np.log(shape)) - 0.45 * max(0.0, abs(np.log(max(1e-3, heft(same)) / thick)) - 0.1), f, fam, style))
    out.sort(reverse=True)
    seen, best = set(), []
    for s, f, fam, style in out:
        if (fam, style) not in seen:
            seen.add((fam, style))
            best.append((round(s, 3), f, fam, style))
    return best[:top]


def by_letters(px, ln, old, top=6):
    """Fonts compared letter by letter: works also when the letters are spaced or joined in another way."""
    chars = [c for c in old if not c.isspace()]
    ps = sorted(ln["p"], key=lambda p: (p["r"][0] + p["r"][2]) / 2)
    if ln.get("live") or not 3 <= len(chars) <= 40 or len(ps) != len(chars) or re.search(r"[\u0590-\u08ff]", old):
        return []
    m, b = line_mask(px, ln)
    N, want = 48, []
    tall = max(p["r"][3] - p["r"][1] for p in ps)
    for p in ps:
        q = [int(p["r"][0]) - b[0], int(p["r"][1]) - b[1], int(np.ceil(p["r"][2])) - b[0], int(np.ceil(p["r"][3])) - b[1]]
        g = m[max(0, q[1]):q[3] + 1, max(0, q[0]):q[2] + 1].astype(np.float32)
        if g.size < 9:
            return []
        want.append((cv2.GaussianBlur(cv2.resize(g, (N, N), interpolation=cv2.INTER_AREA), (0, 0), 1.6), (p["r"][2] - p["r"][0]) / max(1, p["r"][3] - p["r"][1]), (p["r"][3] - p["r"][1]) / tall))
    out = []
    for f, fam, style in fonts():
        if ("Noto" in fam and fam not in ("Noto Sans", "Noto Serif")) or not covers(f, old):
            continue
        try:
            gl = {c: ink_image(f, c, 90) for c in set(chars)}
        except Exception:
            continue
        if any(v is None for v in gl.values()):
            continue
        t = max(v[0].shape[0] for v in gl.values())
        s = 0.0
        for c, (g, ar, ht) in zip(chars, want):
            a = gl[c][0]
            k = cv2.GaussianBlur(cv2.resize(a.astype(np.float32) / 255, (N, N), interpolation=cv2.INTER_AREA), (0, 0), 1.6)
            x, y = k - k.mean(), g - g.mean()
            s += float((x * y).sum() / (np.sqrt((x ** 2).sum() * (y ** 2).sum()) + 1e-6)) - 0.35 * abs(np.log(a.shape[1] / a.shape[0] / ar)) - 0.35 * abs(np.log(a.shape[0] / t / ht))
        out.append((round(s / len(chars), 3), f, fam, style))
    out.sort(reverse=True)
    return out[:top]


# The same words as real letters, for files that stay vector: whoever opens the pdf in a design program can type over them.
LIVE = {}


def text_pdf(text, font, colour, size_px=400, spacing=0.0):
    """The text as outlines on its own PDF page (shaping, kerning and Arabic by Pango); returns (doc, ink rect)."""
    _, fam, style = font
    s = style.lower()
    weight = 100 if "thin" in s else 200 if "extralight" in s else 300 if "light" in s else 500 if "medium" in s else 600 if "semibold" in s or "demibold" in s else 800 if "extrabold" in s else 900 if "black" in s else 700 if "bold" in s else 400
    italic = "italic" if "italic" in s or "oblique" in s else "normal"
    rtl = bool(re.search(r"[\u0590-\u08ff\ufb50-\ufeff]", text))
    W, H = max(4000, int(len(text) * size_px * 1.4)), size_px * 5
    # Capitals stay plain letters: some fonts would join them into fancy pairs.
    caps = "font-feature-settings:'liga' 0,'dlig' 0,'clig' 0;" if text.upper() == text and not rtl else ""
    svg = tmp(".svg")
    open(svg, "w").write(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}"><text x="{W/2}" y="{H*0.6}" text-anchor="middle" '
        f'{"direction=" + chr(34) + "rtl" + chr(34) if rtl else ""} xml:space="preserve" style="font-family:\'{escape(fam)}\';font-weight:{weight};font-style:{italic};font-size:{size_px}px;letter-spacing:{spacing * size_px:.2f}px;{caps}fill:{colour}">{escape(text)}</text></svg>'
    )
    pdf = tmp(".pdf")
    run("inkscape", svg, "--export-type=pdf", "--export-text-to-path", f"--export-filename={pdf}")
    d = fitz.open(pdf)
    if not rtl:
        real = tmp(".pdf")
        run("inkscape", svg, "--export-type=pdf", f"--export-filename={real}")
        LIVE[id(d)] = fitz.open(real)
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
        note.append("closest fonts: " + ", ".join(f"{x[2]} {x[3]} ({x[0]})" for x in best[:5]))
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


def plan_line(px, ln, lines, text, a, old):
    tint = dict(split(v) for v in getattr(a, "tint", None) or [])
    """The new text for one numbered line: font, size, baseline, side and place, all taken from the old one."""
    W = px.shape[1]
    mask, b = line_mask(px, ln)
    ys, xs = np.where(mask)
    if len(ys) < 20:
        sys.exit(f"Line {ln['n']} can't be seen on the page.")
    r = [b[0] + int(xs.min()), b[1] + int(ys.min()), b[0] + int(xs.max()) + 1, b[1] + int(ys.max()) + 1]
    crop = mask[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    note, score, letters = [], 1.0, False
    own = None
    if ln.get("live") and not a.font:
        try:
            own = find_font(re.sub(r"^[A-Z]{6}\+", "", ln["font"]).replace("-", " "))
        except SystemExit:
            pass
    if own:
        font = own
    elif a.font:
        font = find_font(a.font)
        score = 0.0
        if old and covers(font[0], old):
            o = ink_image(font[0], old, 150)
            score = 0.9 if o is not None and abs(np.log(o[0].shape[1] / o[0].shape[0] / (crop.shape[1] / crop.shape[0]))) < 0.12 else 0.0
    else:
        if not old:
            sys.exit(f'Line {ln["n"]} could not be read by machine. Look at preview.png and add --old "{ln["n"]}=what is written there" (the font is matched from it).')
        one, two = by_letters(px, ln, old), match_fonts(crop, old)
        whole = two[0][0] if two else -1
        best = two if whole > 0.85 or not one or whole > one[0][0] else one
        if not best:
            sys.exit("Give --font: no installed font has these letters.")
        score, font = best[0][0], best[0][1:]
        note.append("closest fonts: " + ", ".join(f"{x[2]} {x[3]} ({x[0]})" for x in best[:5]))
        if score < 0.7:
            note.append("the exact font isn't installed; the closest one was used")
        letters = best is one and score > 0.62
        score = whole if best is two else min(score, 0.6)
    if not covers(font[0], text):
        plainish = re.search(r"sans|inter|poppins|montserrat|roboto|lato|raleway|oswald|bebas|anton|nunito|work|arial|helvet", (font[1] + " " + font[2]).lower())
        font = next((f for f in (find_font(n) for n in (["Cairo"] if plainish else ["Amiri"]) + ["Noto Sans"]) if covers(f[0], text)), font)
        note.append(f"the design's font has no letters for this text, so {font[1]} was used")
        score = 0.0
    colour = tint.get(str(ln["n"])) or a.color or hexed(ln["c"])
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", colour):
        sys.exit("Write a colour like #1a2b3c.")
    ow, oh = r[2] - r[0], r[3] - r[1]
    spacing = 0.0
    if letters and score:
        # The same font with the letters set apart: measure size and spacing from the letters themselves.
        ps = sorted(ln["p"], key=lambda p: (p["r"][0] + p["r"][2]) / 2)
        em = float(np.median([(p["r"][3] - p["r"][1]) / ink_image(font[0], c, 600)[0].shape[0] for p, c in zip(ps, [c for c in old if not c.isspace()])]))
        plain = ink_image(font[0], old, 600)[0].shape[1]
        spacing = (ow - plain * em) / max(1, len(old) - 1) / (600 * em)
        spacing = spacing if 0.01 < spacing < 1 and not re.search(r"[\u0590-\u08ff]", text) else 0.0
    d, ir, base, unit = text_pdf(text, font, colour, spacing=spacing)
    same = ink_image(font[0], old, 600) if old and score > 0.75 else None
    if letters and score:
        size, baseline = 600 * em, float(np.median([p["r"][3] for p in ln["p"]]))
    elif own and ln.get("size"):
        size, baseline = ln["size"], ln["base"]
    elif same is not None:
        size, baseline = 600 * ow / same[0].shape[1], r[1] + same[1] * (oh / same[0].shape[0])
    else:
        # Another font: letters as high as the old ones, standing on the same line.
        hs = [p["r"][3] - p["r"][1] for p in ln["p"]]
        if len(ln["p"]) >= 4 and not ln.get("live") and len(ln["p"]) == len(re.sub(r"\s", "", old or "")):
            baseline = float(np.median([p["r"][3] for p in ln["p"]]))
            of = old if old and covers(font[0], old) else text
            ref = [v[0].shape[0] for v in (ink_image(font[0], c, 600) for c in of if not c.isspace()) if v is not None]
            size = 600 * float(np.median(hs)) / float(np.median(ref))
        elif old and covers(font[0], old) and not ln.get("live"):
            # Joined letters: as wide as the old words would be, standing where most of the ink ends.
            size = 600 * ow / ink_image(font[0], old, 600)[0].shape[1]
            rows = crop.sum(axis=1).astype(float)
            baseline = r[1] + int(np.where(rows > 0.4 * rows.max())[0].max()) + 1
        else:
            size, baseline = unit * oh / ir.height, r[1] + (base - ir.y0) * oh / ir.height
    size *= a.scale
    k = size / unit
    side, room = side_of(ln, lines, W)
    if a.align != "auto":
        side = a.align
    w = ir.width * k
    if w > room:
        note.append(f"made {round(room / w * 100)}% as large, to fit its column")
        k *= room / w
        w = room
    x0 = r[0] if side == "left" else r[2] - w if side == "right" else (r[0] + r[2] - w) / 2
    y0 = baseline - (base - ir.y0) * k
    # Tails and tall letters must not run into the lines above and below: a little smaller, on the same baseline.
    H = px.shape[0]
    near = np.zeros((H, W), np.uint8)
    for o in lines:
        if o is not ln:
            for p in o["p"]:
                q = p["r"]
                near[max(0, int(q[1])):int(np.ceil(q[3])), max(0, int(q[0])):int(np.ceil(q[2]))] = 1
    gap = max(2, round(0.004 * H))
    near = cv2.dilate(near, np.ones((2 * gap + 1, 2 * gap + 1), np.uint8))
    pw = d[0].get_pixmap(matrix=fitz.Matrix(1200 / ir.width, 1200 / ir.width), clip=ir, colorspace=fitz.csGRAY, alpha=True)
    solid = np.frombuffer(pw.samples, np.uint8).reshape(pw.height, pw.width, 2)[:, :, 1]
    f = 1.0
    while f > 0.72:
        fw, fh = w * f, ir.height * k * f
        fx = r[0] if side == "left" else r[2] - fw if side == "right" else (r[0] + r[2] - fw) / 2
        fy = baseline - (baseline - y0) * f
        m = cv2.resize(solid, (max(1, round(fw)), max(1, round(fh))), interpolation=cv2.INTER_AREA) > 60
        x_, y_ = max(0, round(fx)), max(0, round(fy))
        under = near[y_:y_ + m.shape[0], x_:x_ + m.shape[1]]
        if not (m[:under.shape[0], :under.shape[1]] & (under > 0)).any():
            break
        f -= 0.04
    if 0.72 < f < 1:
        x0, y0, w, k = fx, fy, w * f, k * f
        note.append(f"made {round(f * 100)}% as large, to keep clear of the lines next to it")
    return {"mask": mask, "at": b, "old": r, "doc": d, "ink": ir, "to": [x0, y0, x0 + w, y0 + ir.height * k], "said": {"line": ln["n"], "was": old or ln["text"], "now": text, "font": f"{font[1]} {font[2]}", "colour": colour, "side": side, **({"notes": note} if note else {})}}


# ---------------------------------------------------------------- changing the file


def clear_line(kind, thing, pno, px, ln, mask, b, busy=None):
    """Take out exactly this line's letters, each by its own bounds."""
    if kind == "raster":
        m = 12
        H, W = px.shape[:2]
        at = [max(0, b[0] - m), max(0, b[1] - m), min(W, b[2] + m), min(H, b[3] + m)]
        big = np.zeros((at[3] - at[1], at[2] - at[0]), np.uint8)
        big[b[1] - at[1]:b[3] - at[1], b[0] - at[0]:b[2] - at[0]] = mask
        return clear_raster(thing, at, big, None if busy is None else busy[at[1]:at[3], at[0]:at[2]])
    page = thing[pno - 1]
    s = px.shape[1] / page.rect.width
    for p in ln["p"]:
        x0, y0, x1, y1 = [v / s for v in p["r"]]
        if ln.get("live"):
            t = (y1 - y0) * 0.3
            page.add_redact_annot(fitz.Rect(x0 + 0.1, y0 + t, x1 - 0.1, y1 - t), fill=False, cross_out=False)
        else:
            page.add_redact_annot(fitz.Rect(x0 - 0.6, y0 - 0.6, x1 + 0.6, y1 + 0.6), fill=False, cross_out=False)
    live = ln.get("live")
    page.apply_redactions(images=fitz.PDF_REDACT_IMAGE_NONE, graphics=fitz.PDF_REDACT_LINE_ART_NONE if live else fitz.PDF_REDACT_LINE_ART_REMOVE_IF_COVERED, text=fitz.PDF_REDACT_TEXT_REMOVE if live else fitz.PDF_REDACT_TEXT_NONE)
    return thing


def seen_px(kind, thing, pno, width):
    return np.array(thing.convert("RGB")) if kind == "raster" else pixels(thing[pno - 1], width)


def stays(before, after, mask, b, least=5):
    """How much of the old letters can still be seen (0 to 1)."""
    x, y = before[b[1]:b[3], b[0]:b[2]].astype(int), after[b[1]:b[3], b[0]:b[2]].astype(int)
    # One letter left standing is as bad as all of them.
    n, lab, st, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    kept = np.abs(x - y).max(axis=2) < 25
    for i in range(1, n):
        if st[i][4] < least:
            continue
        x0, y0, w, h = [int(v) for v in st[i][:4]]
        c = lab[y0:y0 + h, x0:x0 + w] == i
        if kept[y0:y0 + h, x0:x0 + w][c].mean() > 0.6:
            big = np.pad(c.astype(np.uint8), 4)
            ring = (cv2.dilate(big, np.ones((7, 7), np.uint8)) > 0) & (big == 0)
            around = np.pad(x[y0:y0 + h, x0:x0 + w], ((4, 4), (4, 4), (0, 0)), constant_values=-999)[ring]
            around = around[around[:, 0] >= 0]
            own = np.median(x[y0:y0 + h, x0:x0 + w][c], axis=0)
            if len(around) and (np.abs(around - own).max(axis=1) > 40).mean() > 0.4:
                return 1.0
    core = cv2.erode(mask, np.ones((3, 3), np.uint8)) > 0
    core = core if core.sum() > 50 else mask > 0
    return float((np.abs(x - y).max(axis=2)[core] < 25).mean())


def cmd_lines(a, kind, thing, px, jobs, lines):
    """Replace or erase numbered lines, then check the result before anything is saved."""
    W = px.shape[1]
    done, problems, zones = [], [], []
    plans = []
    for ln, text, old in jobs:
        if text is None:
            plans.append((ln, {"said": {"line": ln["n"], "erased": ln["text"]}}))
        else:
            plans.append((ln, plan_line(px, ln, lines, text, a, old)))
    for ln, p in plans:
        p["mask"], p["at"], p["bits"] = wipe_mask(px, ln, lines)
    busy = np.zeros(px.shape[:2], np.uint8)
    for o in lines:
        for q in (x["r"] for x in o["p"]):
            busy[max(0, int(q[1]) - 7):int(q[3]) + 8, max(0, int(q[0]) - 7):int(q[2]) + 8] = 1
    if kind == "vector" and any(ln.get("picture") for ln, _ in plans):
        kind, thing = "raster", Image.fromarray(px)
        done.append("this page is a picture inside a pdf, so it was edited as a picture")
    for ln, p in plans:
        thing = clear_line(kind, thing, a.page, px, ln, p["mask"], p["at"], busy)
        for q in p["bits"] if kind == "vector" and not ln.get("live") else []:
            clear_vector(thing[a.page - 1], q, W / thing[a.page - 1].rect.width, live=False)
    clean = seen_px(kind, thing, a.page, W)
    if kind == "vector":
        again = [(ln, p) for ln, p in plans if not ln.get("live") and stays(px, clean, p["mask"], p["at"], 3) > 0.05]
        for ln, p in again:
            # Letters joined into one outline: take what lies inside the whole line.
            clear_vector(thing[a.page - 1], line_mask(px, ln)[1], W / thing[a.page - 1].rect.width, live=False)
        clean = seen_px(kind, thing, a.page, W) if again else clean
    if kind == "vector" and any(stays(px, clean, p["mask"], p["at"]) > 0.05 for _, p in plans):
        # Part of one large outline, or drawn in an unusual way: go on with the page as a large picture.
        kind, thing = "raster", Image.fromarray(px)
        done.append("these letters can't be separated as vectors, so the page became a picture of %d px" % W)
        for ln, p in plans:
            thing = clear_line(kind, thing, a.page, px, ln, p["mask"], p["at"], busy)
        clean = seen_px(kind, thing, a.page, W)
    for ln, p in plans:
        left = stays(px, clean, p["mask"], p["at"])
        if left > 0.05:
            problems.append(f"line {ln['n']}: old letters are still visible")
        elif kind == "raster" and ghost(clean, p["mask"], p["at"]) > 5:
            problems.append(f"line {ln['n']}: a faint shadow of the old letters is left on this picture; use the original file (zip, ai, eps, pdf) if there is one")
        zones.append(p["at"])
    for ln, p in plans:
        if "doc" in p:
            thing = put(kind, thing, a.page, W, p["doc"], p["ink"], p["to"])
    after = seen_px(kind, thing, a.page, W)
    H = px.shape[0]
    outside = np.abs(after.astype(int) - px.astype(int)).max(axis=2) > 24
    for ln, p in plans:
        z = p["at"]
        outside[max(0, z[1] - 9):z[3] + 9, max(0, z[0] - 9):z[2] + 9] = False
        if "to" in p:
            t = [int(p["to"][0]), int(p["to"][1]), int(np.ceil(p["to"][2])), int(np.ceil(p["to"][3]))]
            zones.append(t)
            outside[max(0, t[1] - 4):t[3] + 4, max(0, t[0] - 4):t[2] + 4] = False
            if t[0] < 0 or t[1] < 0 or t[2] > W or t[3] > H:
                problems.append(f"line {ln['n']}: the new text runs off the page; use a smaller --scale")
            for o in lines:
                if any(o is x for x, _ in plans):
                    continue
                q = o["r"]
                ox, oy = min(t[2], q[2]) - max(t[0], q[0]), min(t[3], q[3]) - max(t[1], q[1])
                if ox > 0 and oy > 0.35 * (q[3] - q[1]):
                    new = np.abs(after[int(q[1]):int(q[3]), int(q[0]):int(q[2])].astype(int) - clean[int(q[1]):int(q[3]), int(q[0]):int(q[2])].astype(int)).max(axis=2) > 40
                    m, mb = line_mask(px, o)
                    m = m[int(q[1]) - mb[1]:, int(q[0]) - mb[0]:][:new.shape[0], :new.shape[1]] > 0
                    if m.sum() and (new[:m.shape[0], :m.shape[1]] & m).sum() > 0.02 * m.sum():
                        problems.append(f"line {ln['n']}: the new text covers line {o['n']} ({o['text'][:30]}); use a smaller --scale")
    if outside.sum() > 0.0002 * H * W:
        problems.append("something else on the page changed too")
    z = [min(v[0] for v in zones), min(v[1] for v in zones), max(v[2] for v in zones), max(v[3] for v in zones)]
    shot(kind, thing, a.page, [max(0, v) for v in z])
    res = {"changes": [p["said"] for _, p in plans], **({"notes": done} if done else {})}
    if problems:
        print(json.dumps({"NOT SAVED": problems, **res, "look_at": ["after.png"]}, ensure_ascii=False))
        sys.exit(1)
    store(kind, thing, a, px)
    print(json.dumps({"saved": a.out, "kind": kind, **res, "check": "the old letters are gone, the new text is on the page, nothing else changed", "look_at": ["after.png", "full.png"]}, ensure_ascii=False))


def store(kind, thing, a, px):
    for out in a.out:
        if ext(out) == "pdf" and getattr(a, "print", None):
            k, t, _, lost = sized(kind, thing, px, a.page, a.print, "cover")
            if lost > 0.12:
                k, t, _, lost = sized(kind, thing, px, a.page, a.print, "contain")
            save(k, t, out)
        else:
            save(kind, thing, out, pno=a.page)


def pick(lines, v):
    m = re.match(r"^#?(\d+)$", str(v).strip())
    ln = next((x for x in lines if m and x["n"] == int(m[1])), None)
    if not ln:
        sys.exit(f"There is no line {v}. " + listing(lines))
    return ln


def listing(lines):
    return "Lines: " + "; ".join(f"{x['n']} = {x['text'] or '(not readable by machine)'}" for x in lines[:40])


def find_line(lines, old, box=None):
    """The line that says this, or that lies in the box."""
    if box:
        inside = []
        for ln in lines:
            r = ln["r"]
            cx, cy = (r[0] + r[2]) / 2, (r[1] + r[3]) / 2
            ox = max(0, min(r[2], box[2]) - max(r[0], box[0])) / max(1, r[2] - r[0])
            if box[1] <= cy <= box[3] and ox > 0.5:
                inside.append(ln)
        if len(inside) == 1:
            return inside[0]
        lines = inside
    if old:
        n = lambda t: re.sub(r"\s+", "", t).lower()
        s = sorted(((SequenceMatcher(None, n(old), n(ln["text"])).ratio(), ln["n"], ln) for ln in lines), reverse=True, key=lambda x: x[:2])
        if s and s[0][0] > 0.6:
            return s[0][2]
    return None


def paper(part, m, around):
    """The background under the letters, if it is plain or a soft gradient: worked out from the clean pixels only."""
    if around.sum() < 60:
        return None
    H, W = m.shape
    ys, xs = np.where(around)
    if len(ys) > 40000:
        pick = np.random.default_rng(1).choice(len(ys), 40000, replace=False)
        ys, xs = ys[pick], xs[pick]
    v = part[ys, xs].astype(np.float64)
    # Other lines and rules nearby are not background.
    good = np.abs(v - np.median(v, axis=0)).max(axis=1) < 45
    f = lambda x, y: np.stack([np.ones_like(x), x, y, x * x, x * y, y * y], axis=1)
    X = f(xs / W - 0.5, ys / H - 0.5)
    for _ in range(4):
        if good.sum() < 40:
            return None
        k, *_ = np.linalg.lstsq(X[good], v[good], rcond=None)
        off = np.abs(v - X @ k).max(axis=1)
        good = off < max(3.0, 2.5 * float(np.median(off[good])))
    if good.mean() < 0.55 or float(off[good].std()) > 4:
        return None
    yy, xx = np.mgrid[0:H, 0:W]
    return (f((xx.ravel() / W - 0.5), (yy.ravel() / H - 0.5)) @ k).reshape(H, W, 3)


def ghost(clean, mask, b):
    """How far the cleaned place still differs from what is right around the letters (a faint shadow of them)."""
    e = 10
    H, W = clean.shape[:2]
    big = np.pad(mask, e)
    part = clean[max(0, b[1] - e):b[3] + e, max(0, b[0] - e):b[2] + e].astype(float)
    if part.shape[:2] != big.shape:
        return 0.0
    ring = (cv2.dilate(big, np.ones((17, 17), np.uint8)) > 0) & (cv2.dilate(big, np.ones((9, 9), np.uint8)) == 0)
    n, lab, st, _ = cv2.connectedComponentsWithStats(big, connectivity=8)
    worst = 0.0
    for i in range(1, n):
        if st[i][4] < 60:
            continue
        x, y, w, h = [int(v) for v in st[i][:4]]
        s = np.s_[max(0, y - e):y + h + e, max(0, x - e):x + w + e]
        rr = ring[s]
        if rr.sum() < 40:
            continue
        near = part[s][rr]
        if near.std(axis=0).max() > 9:
            continue  # a busy background: a difference says nothing
        worst = max(worst, float(np.abs(part[s][lab[s] == i].mean(axis=0) - np.median(near, axis=0)).max()))
    return worst


def clear_raster(im, b, mask, other=None):
    """Paint out only the text: a smooth background is rebuilt from around it, a busy one is inpainted."""
    a = np.array(im)
    x0, y0, x1, y1 = b
    pad = max(3, round(max(im.size) / 700))
    m = cv2.dilate(mask, np.ones((2 * pad + 1, 2 * pad + 1), np.uint8))
    part = a[y0:y1, x0:x1, :3].copy()
    wide = cv2.dilate(m, np.ones((2 * pad + 1, 2 * pad + 1), np.uint8))
    calm = (cv2.dilate(wide, np.ones((4 * pad + 1, 4 * pad + 1), np.uint8)) > 0) & (wide == 0)
    if other is not None and (calm & (other == 0)).sum() > 60:
        calm &= other == 0  # the edges of neighbouring lines are not background
    if calm.any():
        off = np.abs(part.astype(np.float32) - np.median(part[calm], axis=0)).max(axis=2)
        m = m | ((wide > 0) & (off > 3) & (off < 60)).astype(np.uint8)
    around = (cv2.dilate(m, np.ones((6 * pad + 1, 6 * pad + 1), np.uint8)) > 0) & (m == 0)
    if other is not None and (around & (other == 0)).sum() > 200:
        around &= other == 0
    surface = paper(part, m, around)
    if surface is not None:
        part = np.where((m > 0)[..., None], np.rint(surface), part).clip(0, 255).astype(np.uint8)
    else:
        part = cv2.cvtColor(cv2.inpaint(cv2.cvtColor(part, cv2.COLOR_RGB2BGR), m, 3 + pad, cv2.INPAINT_TELEA), cv2.COLOR_BGR2RGB)
    a[y0:y1, x0:x1, :3] = part
    return Image.fromarray(a, im.mode)


def clear_vector(page, r, scale, live=True):
    """Take out the letters (live text, or outlines that lie wholly inside); shapes that go beyond stay."""
    pad = 1.5
    rect = fitz.Rect(r[0] / scale - pad, r[1] / scale - pad, r[2] / scale + pad, r[3] / scale + pad)
    page.add_redact_annot(rect, fill=False, cross_out=False)
    page.apply_redactions(images=fitz.PDF_REDACT_IMAGE_NONE, graphics=fitz.PDF_REDACT_LINE_ART_REMOVE_IF_COVERED, text=fitz.PDF_REDACT_TEXT_REMOVE if live else fitz.PDF_REDACT_TEXT_NONE)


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
        d["pictures"] = len(pg.get_images())
    lines = text_lines(kind, thing, a.page, px)
    im = Image.fromarray(px)
    im.thumbnail((1500, 1500))
    k = im.width / w
    dr = ImageDraw.Draw(im, "RGBA")
    f, g = ImageFont.truetype(find_font("Inter")[0], 11), ImageFont.truetype(find_font("Inter")[0], 17)
    for i in range(10, 100, 10):
        for v in (0, 1):
            p = (im.width if v == 0 else im.height) * i / 100
            dr.line([(p, 0), (p, im.height)] if v == 0 else [(0, p), (im.width, p)], fill=(255, 0, 90, 60), width=1)
            dr.text((p + 2, 1) if v == 0 else (1, p + 1), str(i), fill=(220, 0, 80, 255), font=f)
    for ln in lines:
        r = [v * k for v in ln["r"]]
        dr.rectangle([r[0] - 3, r[1] - 2, r[2] + 3, r[3] + 2], outline=(0, 90, 255, 230), width=2)
        t = str(ln["n"])
        x = r[0] - 9 - 10 * len(t)
        x = x if x > 0 else r[2] + 4
        y = (r[1] + r[3]) / 2 - 11
        dr.rectangle([x, y, x + 7 + 10 * len(t), y + 22], fill=(0, 90, 255, 255))
        dr.text((x + 3, y + 1), t, fill=(255, 255, 255, 255), font=g)
    im.save("preview.png")
    d["preview"] = "preview.png (blue numbers = lines of text; pink grid = percent of the page)"
    d["lines"] = [f"{x['n']} = {x['text'] or '(not readable by machine: read it in preview.png)'}{'  [read with doubt: compare with preview.png]' if x['text'] and x['conf'] < 88 else ''}  box {','.join(str(v) for v in pct(x['r'], w, h))}  {hexed(x['c'])}{'  live text, ' + x['font'] if x.get('live') else ''}" for x in lines]
    if not lines:
        d["note"] = "No lines of text were found: use --box."
    print(json.dumps(d, ensure_ascii=False, indent=1))


def split(v):
    n, _, t = v.partition("=")
    if not re.match(r"^#?\d+$", n.strip()) or not t.strip():
        sys.exit('Write it as "7=New text": the number from design info, then the words.')
    return n.strip().lstrip("#"), t.strip()


def cmd_change(a):
    kind, thing, px = load(a.file, a.page)
    h, w = px.shape[:2]
    if a.cmd in ("replace", "erase"):
        lines = text_lines(kind, thing, a.page, px)
        olds = dict(split(v) for v in a.old or [] if re.match(r"^#?\d+=", v)) if a.cmd == "replace" else {}
        plain = next((v for v in (a.old or []) if not re.match(r"^#?\d+=", v)), None) if a.cmd == "replace" else None
        jobs = []
        if a.cmd == "erase":
            jobs = [(pick(lines, v), None, None) for v in a.line or []]
        for v in (a.set or []) if a.cmd == "replace" else []:
            n, t = split(v)
            ln = pick(lines, n)
            jobs.append((ln, t, olds.get(n) or (plain if len(a.set) == 1 else None) or (ln["text"] if ln["conf"] >= 88 else None)))
        jobs += [(pick(lines, v), None, None) for v in getattr(a, "drop", None) or []]
        if not jobs:
            ln = pick(lines, a.line[0]) if a.line else find_line(lines, plain, box_of(a.box, w, h) if a.box else None)
            if ln:
                jobs = [(ln, a.text if a.cmd == "replace" else None, plain or (ln["text"] if ln["conf"] >= 88 else None))]
        if jobs:
            if a.cmd == "replace" and not a.drop and any(not t for _, t, _ in jobs):
                sys.exit('Say what to write: --set "7=New text".')
            return cmd_lines(a, kind, thing, px, jobs, lines)
        if not a.box:
            sys.exit("Which line? " + listing(lines))
        a.old = plain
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
    if a.cmd in ("replace", "erase"):
        now = seen_px(kind, thing, a.page, w)
        ghost = 0 if a.cmd == "replace" else stays(px, now, mask, b) if now.shape == px.shape and mask.shape == (b[3] - b[1], b[2] - b[0]) else 0
        if ghost > 0.05:
            shot(kind, thing, a.page, b)
            sys.exit("NOT SAVED: part of the old letters is still visible. Draw the box larger around all of them.")
    store(kind, thing, a, px)
    shot(kind, thing, a.page, b)
    print(json.dumps({"saved": a.out, "kind": kind, **said, "look_at": ["after.png (the changed part, large)", "full.png"]}, ensure_ascii=False))


def put(kind, thing, pno, w, d, ir, to):
    if kind == "raster":
        return put_raster(thing, d, ir, to)
    page = thing[pno - 1]
    s = w / page.rect.width
    e = ir + (-0.15 * ir.height, -0.15 * ir.height, 0.15 * ir.height, 0.15 * ir.height)
    fx, fy = (to[2] - to[0]) / s / ir.width, (to[3] - to[1]) / s / ir.height
    at = fitz.Rect(to[0] / s + (e.x0 - ir.x0) * fx, to[1] / s + (e.y0 - ir.y0) * fy, to[2] / s + (e.x1 - ir.x1) * fx, to[3] / s + (e.y1 - ir.y1) * fy)
    page.show_pdf_page(at, LIVE.get(id(d), d), 0, clip=e, keep_proportion=False)
    return thing


def cmd_fonts(a):
    kind, thing, px = load(a.file, a.page)
    h, w = px.shape[:2]
    old = split(a.old[0])[1] if a.old and re.match(r"^#?\d+=", a.old[0]) else a.old[0] if a.old else None
    lines = text_lines(kind, thing, a.page, px)
    ln = pick(lines, a.line[0]) if a.line else find_line(lines, old, box_of(a.box, w, h) if a.box else None)
    if ln:
        old = old or ln["text"]
        m, _ = line_mask(px, ln)
        ys, xs = np.where(m)
        two = match_fonts(m[ys.min():ys.max() + 1, xs.min():xs.max() + 1], old, 10)
        res, col = (two if two and two[0][0] > 0.8 else by_letters(px, ln, old, 10) or two), ln["c"]
    elif a.box and old:
        b = box_of(a.box, w, h)
        m, r, col, _, _ = ink(px, b)
        res = match_fonts(m[r[1] - b[1]:r[3] - b[1], r[0] - b[0]:r[2] - b[0]], old, 10)
    else:
        sys.exit("Which line? " + listing(lines))
    for s, f, fam, style in res:
        print(f"{s}\t{fam} {style}")
    print("colour", hexed(col))


def sized(kind, thing, px, pno, size, fit):
    """The page on paper of a given size: (kind, document, page number, part cut off)."""
    h, w = px.shape[:2]
    m = re.match(r"^([\d.]+)\s*[x×]\s*([\d.]+)$", size)
    mm = (float(m[1]), float(m[2])) if m else SIZES.get(size.upper())
    if not mm:
        sys.exit("Paper size: A3, A4, A5, Letter or WIDTHxHEIGHT in mm")
    if not m and w < h:
        mm = mm[::-1]
    d = fitz.open()
    pg = d.new_page(width=mm[0] * 72 / 25.4, height=mm[1] * 72 / 25.4)
    k = (max if fit == "cover" else min)(pg.rect.width / w, pg.rect.height / h)
    r = fitz.Rect(0, 0, w * k, h * k) + ((pg.rect.width - w * k) / 2, (pg.rect.height - h * k) / 2, (pg.rect.width - w * k) / 2, (pg.rect.height - h * k) / 2)
    if kind == "raster":
        f = tmp(".png")
        thing.save(f)
        pg.insert_image(r, filename=f)
    else:
        pg.show_pdf_page(r, thing, pno - 1)
    return "vector", d, 1, 1 - (pg.rect.width * pg.rect.height) / (r.width * r.height) if fit == "cover" else 0


def cmd_export(a):
    kind, thing, px = load(a.file, a.page)
    if a.size.lower() != "keep":
        kind, thing, a.page, lost = sized(kind, thing, px, a.page, a.size, a.fit)
        if lost > 0.03:
            print(f"note: {round(lost * 100)}% of the design is cut off at the edges; --fit contain shows all of it with margins")
    for out in a.out:
        save(kind, thing, out, a.dpi, a.page)
    a.out = a.out[-1]
    if ext(a.out) == "pdf":
        thing = fitz.open(a.out)
        p = Image.fromarray(pixels(thing[0], 1400))
        p.save("full.png")
    print(json.dumps({"saved": a.out, "bytes": os.path.getsize(a.out)}))


def resolve(path, flat=True):
    """A download as it comes: the best design inside a zip, and photoshop files as a flat picture."""
    if ext(path) == "zip":
        import zipfile

        where = os.path.splitext(path)[0] + "_files"
        with zipfile.ZipFile(path) as z:
            if sum(i.file_size for i in z.infolist()) > 1_500_000_000:
                sys.exit("This zip is too large to open.")
            z.extractall(where)
        rank = ["ai", "eps", "svg", "pdf", "psd", "png", "tif", "tiff", "jpg", "jpeg", "webp"]
        all_ = [os.path.join(d, f) for d, _, fs in os.walk(where) for f in fs if ext(f) in rank and not f.startswith(".") and "__MACOSX" not in d]
        if not all_:
            sys.exit("There is no design in this zip.")
        all_.sort(key=lambda f: (rank.index(ext(f)), -os.path.getsize(f)))
        for f in all_:
            try:
                if ext(f) in ("ai", "eps", "svg", "pdf"):
                    open_vector(f)
                print(f"opened from the zip: {f}" + (f" (also inside: {', '.join(x for x in all_ if x != f)[:300]})" if len(all_) > 1 else ""))
                return resolve(f, flat)
            except (SystemExit, Exception):
                continue
        sys.exit("No design in this zip could be opened.")
    if ext(path) == "psd" and flat:
        out = os.path.splitext(path)[0] + "_flat.png"
        if not os.path.exists(out):
            here = os.path.dirname(os.path.abspath(__file__))
            py = next(p for p in (os.path.join(here, "psd.py"), os.path.join(here, ".psd.py")) if os.path.exists(p))
            run(sys.executable, "-W", "ignore", py, "flat", path, "-o", out)
        return out
    return path


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    for name in ("info", "replace", "erase", "write", "place", "fonts", "export"):
        q = s.add_parser(name)
        q.add_argument("file")
        q.add_argument("--page", type=int, default=1)
        if name not in ("info", "fonts"):
            q.add_argument("-o", "--out", required=True, action="append")
        if name in ("replace", "erase", "write", "place", "fonts"):
            q.add_argument("--box", required=name in ("write", "place"))
        if name in ("replace", "erase", "fonts"):
            q.add_argument("--line", action="append")
        if name in ("replace", "erase", "write", "place"):
            q.add_argument("--print", metavar="A4")
        if name in ("replace", "write"):
            q.add_argument("--text", required=name == "write")
            q.add_argument("--font", required=name == "write")
            q.add_argument("--color")
            q.add_argument("--align", default="auto", choices=["auto", "left", "center", "right"])
            q.add_argument("--scale", type=float, default=1.0)
        if name in ("replace", "fonts"):
            q.add_argument("--old", action="append")
        if name == "replace":
            q.add_argument("--set", action="append", metavar="N=TEXT")
            q.add_argument("--drop", action="append", metavar="N")
            q.add_argument("--tint", action="append", metavar="N=#hex")
        if name == "place":
            q.add_argument("--image", required=True)
        if name == "export":
            q.add_argument("--size", default="keep")
            q.add_argument("--fit", default="cover", choices=["cover", "contain"])
            q.add_argument("--dpi", type=int, default=300)
    q = s.add_parser("open")
    q.add_argument("file")
    a = p.parse_args()
    if a.cmd == "open":
        f = resolve(a.file, flat=False)
        return print("FILE " + f)
    if not os.path.exists(a.file):
        sys.exit(f"No file {a.file}. Files here: {', '.join(sorted(os.listdir('.')))[:400]}")
    a.file = resolve(a.file)
    {"info": cmd_info, "fonts": cmd_fonts, "export": cmd_export}.get(a.cmd, cmd_change)(a)


if __name__ == "__main__":
    main()
