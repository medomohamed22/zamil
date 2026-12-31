#!/usr/bin/env python3
"""logo: a logo as one real vector shape: the name is part of the drawing, not a text laid beside a picture.

  logo ideas JOB.json                 up to four directions on one sheet (sheet.png), each with its facts
  logo make JOB.json --pick letter --name NAME      the finished files of one direction

JOB: {"name": "جلال", "second": "Galal", "line": "Design Studio", "symbols": ["star", "pen"], "picture": FILE, "mood": "modern|elegant|geometric|friendly|strong",
      "shape": "circle|shield|hexagon|drop|arch|rounded|diamond", "colors": {"main": "#…", "accent": "#…"}, "ideas": ["letter", "seal", "shape", "side", "initial", "stack"], "font": "…"}
"""
import argparse, glob, io, json, math, os, re, subprocess, sys, tempfile, warnings, zipfile

warnings.filterwarnings("ignore")
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np
import pathops
import uharfbuzz as hb
from fontTools.svgLib.path import parse_path
from PIL import Image, ImageDraw, ImageFont

ICONS = os.environ.get("ZAMIL_ICONS", "/opt/zamil/node_modules/@phosphor-icons/core")
RTL = re.compile(r"[\u0590-\u08ff\ufb50-\ufeff]")
MARKS = re.compile(r"[\u064b-\u065f\u0670\u0640]")


def helper(name):
    try:
        return __import__(name)
    except ImportError:
        import importlib.util

        s = importlib.util.spec_from_file_location(name, os.path.join(HERE, f".{name}.py"))
        m = importlib.util.module_from_spec(s)
        sys.modules[name] = m
        s.loader.exec_module(m)
        return m


design = helper("design")


def stop(msg):
    print(msg)
    sys.exit(1)


# ---------------------------------------------------------------- shapes (y goes down, like in svg)


def new():
    return pathops.Path(fillType=pathops.FillType.WINDING)


def raw(p):
    """The plain drawing steps: M, L, Q, C, Z."""
    V = pathops.PathVerb
    name = {V.MOVE: "M", V.LINE: "L", V.QUAD: "Q", V.CUBIC: "C", V.CLOSE: "Z"}
    q = new()
    p.draw(q.getPen())
    q.convertConicsToQuads()
    for verb, pts in q:
        yield name[verb], pts


def moved(p, a=1, b=0, c=0, d=1, e=0, f=0):
    return p.transform(a, b, c, d, e, f)


def box(p):
    return p.bounds  # tight for simplified paths


def size(p):
    l, t, r, b = box(p)
    return r - l, b - t


def at(p, x, y, w=None, h=None, ax=0.5, ay=0.5):
    """The shape scaled to a width or height and put with its anchor on a point."""
    pw, ph = size(p)
    k = min([v for v in ((w / pw if w else None), (h / ph if h else None)) if v is not None], default=1)
    l, t, r, b = box(p)
    return moved(p, k, 0, 0, k, x - (l + (r - l) * ax) * k, y - (t + (b - t) * ay) * k)


def both(*ps):
    ps = [p for p in ps if p is not None]
    out = new()
    pen = out.getPen()
    for p in ps:
        p.draw(pen)
    out.simplify(fix_winding=True, keep_starting_points=False)
    return out


def cut(a, *bs):
    for b in bs:
        a = pathops.op(a, b, pathops.PathOp.DIFFERENCE)
    return a


def thicker(p, w):
    """The shape and a rim of w around it."""
    s = new()
    p.draw(s.getPen())
    s.stroke(w * 2, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
    s.convertConicsToQuads()
    return both(p, s)


def ellipse(cx, cy, rx, ry=None):
    ry = ry or rx
    k = 0.5522847498
    p = new()
    n = p.getPen()
    n.moveTo((cx + rx, cy))
    n.curveTo((cx + rx, cy + k * ry), (cx + k * rx, cy + ry), (cx, cy + ry))
    n.curveTo((cx - k * rx, cy + ry), (cx - rx, cy + k * ry), (cx - rx, cy))
    n.curveTo((cx - rx, cy - k * ry), (cx - k * rx, cy - ry), (cx, cy - ry))
    n.curveTo((cx + k * rx, cy - ry), (cx + rx, cy - k * ry), (cx + rx, cy))
    n.closePath()
    return p


def svg_path(d):
    p = new()
    parse_path(d, p.getPen())
    p.simplify(fix_winding=True, keep_starting_points=False)
    return p


def rounded(p, r):
    """Corners softened: shrunk by r, then grown again round."""
    s = new()
    p.draw(s.getPen())
    s.stroke(r * 2, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
    s.convertConicsToQuads()
    return thicker(cut(p, both(s)), r)


def rect(l, t, r, b, k=0):
    k = min(k, (r - l) / 2, (b - t) / 2)
    if k <= 0:
        return svg_path(f"M{l},{t}H{r}V{b}H{l}Z")
    return svg_path(f"M{l + k},{t}H{r - k}A{k},{k} 0 0 1 {r},{t + k}V{b - k}A{k},{k} 0 0 1 {r - k},{b}H{l + k}A{k},{k} 0 0 1 {l},{b - k}V{t + k}A{k},{k} 0 0 1 {l + k},{t}Z")


# Frames in a square of 1000; "room" is where words may stand (left, top, right, bottom).
def frame(kind):
    c = 500
    if kind == "shield":
        return svg_path("M500,20C620,95 760,120 900,120V480C900,730 740,890 500,985C260,890 100,730 100,480V120C240,120 380,95 500,20Z"), (175, 180, 825, 740)
    if kind == "hexagon":
        pts = [(c + 490 * math.cos(math.radians(a)), c + 490 * math.sin(math.radians(a))) for a in range(-90, 270, 60)]
        return rounded(svg_path("M" + "L".join(f"{x:.1f},{y:.1f}" for x, y in pts) + "Z"), 40), (135, 215, 865, 785)
    if kind == "drop":
        return svg_path("M500,15C560,180 880,380 880,620A380,370 0 0 1 120,620C120,380 440,180 500,15Z"), (190, 330, 810, 870)
    if kind == "arch":
        return svg_path("M110,985V430C110,250 330,150 500,15C670,150 890,250 890,430V985Z"), (180, 280, 820, 920)
    if kind == "rounded":
        return rect(20, 20, 980, 980, 220), (105, 105, 895, 895)
    if kind == "diamond":
        return rounded(svg_path("M500,-60L1060,500L500,1060L-60,500Z"), 60), (215, 250, 785, 750)
    return ellipse(c, c, 490), (120, 215, 880, 785)


# ---------------------------------------------------------------- letters as shapes

_fonts = {}
MOODS = {
    "kufic": (["Reem Kufi Bold", "Noto Kufi Arabic Black", "El Messiri Bold"], ["Cinzel Bold", "Montserrat Black", "Raleway ExtraBold"]),  # arabic, latin; the first is for the main look, the others give the directions a voice of their own
    "modern": (["Cairo Black", "Almarai ExtraBold", "Tajawal Black"], ["Montserrat ExtraBold", "Poppins Bold", "Raleway Black"]),
    "elegant": (["Aref Ruqaa Bold", "Amiri Bold", "El Messiri Bold"], ["Cinzel Bold", "Playfair Display Bold", "Cormorant Garamond Bold"]),
    "geometric": (["Reem Kufi Bold", "Noto Kufi Arabic Black", "Tajawal Black"], ["Poppins Bold", "Montserrat Black", "Raleway ExtraBold"]),
    "friendly": (["Lemonada Bold", "Changa ExtraBold", "Almarai ExtraBold"], ["Nunito Black", "Poppins Bold", "Pacifico"]),
    "strong": (["Noto Kufi Arabic Black", "Cairo Black", "Changa ExtraBold"], ["Oswald Bold", "Anton", "Montserrat Black"]),
}


def font_for(job, text, i=0):
    want = [job["font"]] if job.get("font") else []
    ar, la = MOODS.get(job.get("mood"), MOODS["modern"])
    names = want + (ar[i % 3:] + ar[: i % 3] if RTL.search(text) else la[i % 3:] + la[: i % 3]) + (["Cairo Bold"] if RTL.search(text) else ["Montserrat Bold"]) + ["Noto Sans"]
    for n in names:
        try:
            f = design.find_font(n)
        except SystemExit:
            continue
        if design.covers(f[0], text):
            return f[0], f"{f[1]} {f[2]}".strip()
    stop(f'No font here has the letters of "{text}".')


LTR_RUN = re.compile(r"[A-Za-z0-9\u0660-\u0669@+#$€£](?:[^\u0590-\u065f\u066e-\u08ff\ufb50-\ufeff]*[A-Za-z0-9\u0660-\u0669%)])?")


def runs(text):
    """[(start, words, right to left)] in reading order: numbers and latin words keep their own direction."""
    out, at_ = [], 0
    for m in LTR_RUN.finditer(text):
        if m.start() > at_:
            out.append((at_, text[at_:m.start()], True))
        out.append((m.start(), m[0], False))
        at_ = m.end()
    if at_ < len(text):
        out.append((at_, text[at_:], True))
    return out


def shape(text, path, track=0.0):
    """[(cluster, shape)] of a line, 1000 units per em, baseline at 0."""
    if path not in _fonts:
        _fonts[path] = hb.Font(hb.Face(hb.Blob.from_file_path(path)))
    font = _fonts[path]
    upem = font.face.upem
    k = 1000 / upem
    mixed = bool(RTL.search(text))
    parts = runs(text) if mixed else [(0, text, False)]
    # Seen from the left, an arabic line begins with its last part; a latin line with an arabic word in it doesn't.
    first = re.search(r"[A-Za-z\u0590-\u08ff\ufb50-\ufeff]", text)
    if mixed and (not first or RTL.match(first[0])):
        parts = parts[::-1]
    elif mixed:
        parts = parts[:1] + parts[1:][::-1]
    out, x = [], 0.0
    for start, words, rtl in parts:
        b = hb.Buffer()
        b.add_str(words)
        b.guess_segment_properties()
        b.direction = "rtl" if rtl else "ltr"
        hb.shape(font, b, {"kern": True, "liga": not track, "calt": True})
        for g, p in zip(b.glyph_infos, b.glyph_positions):
            q = new()
            font.draw_glyph_with_pen(g.codepoint, q.getPen())
            if len(list(q.segments)):
                out.append((start + g.cluster, moved(q, k, 0, 0, -k, (x + p.x_offset) * k, -p.y_offset * k)))
            x += p.x_advance + (track * upem / 1000 if not mixed else 0)
    if not out:
        stop(f'"{text}" could not be drawn.')
    return out


def line(text, path, track=0.0):
    return both(*[s for _, s in shape(text, path, track)])


def pieces(p):
    """The separate parts of a shape: an outline with its own holes."""
    cs = []
    for c in p.contours:
        q = new()
        c.draw(q.getPen())
        cs.append((abs(q.area), q.bounds, q))
    cs.sort(key=lambda v: -v[0])
    out = []
    for a, b, q in cs:
        for o in out:
            l, t, r, d = o["box"]
            if l <= b[0] and t <= b[1] and r >= b[2] and d >= b[3] and pathops.op(o["solid"], q, pathops.PathOp.DIFFERENCE).area < a * 0.05:
                o["parts"].append(q)
                break
        else:
            out.append({"box": b, "solid": q, "parts": [q], "area": a})
    return out


def bend(p, cx, cy, r, top):
    """A line of words bent onto a circle: on top of it, or inside along its foot."""
    l, _, rr, _ = box(p)
    mid = (l + rr) / 2

    def f(pt):
        x, y = pt
        a = (x - mid) / r
        if top:
            q = r - y
            return cx + q * math.sin(a), cy - q * math.cos(a)
        q = r + y
        return cx + q * math.sin(a), cy + q * math.cos(a)

    out = new()
    pen = out.getPen()
    last = start = None
    for verb, pts in raw(p):
        if verb == "M":
            last = start = pts[0]
            pen.moveTo(f(last))
        elif verb == "Z":
            if last != start:
                for i in range(1, 9):
                    pen.lineTo(f((last[0] + (start[0] - last[0]) * i / 8, last[1] + (start[1] - last[1]) * i / 8)))
            pen.closePath()
        else:
            ctl = [last, *pts]
            n = max(4, int(math.hypot(ctl[-1][0] - last[0], ctl[-1][1] - last[1]) / 25))
            for i in range(1, n + 1):
                u = i / n
                v = ctl
                while len(v) > 1:
                    v = [(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u) for a, b in zip(v, v[1:])]
                pen.lineTo(f(v[0]))
            last = pts[-1]
    return both(out)


# ---------------------------------------------------------------- square kufic: letters built from equal squares, as in
# carved brick. "J" goes on to the next letter along the baseline, "E" ends. Rows from the top; the number is the row of
# the baseline counted from the bottom. "T" marks a stem as tall as the whole word.

_loop = ["###", "#.#", "###"]
KUFI = {
    "ا": (None, (["T"], 0)),
    "ل": ((["T"], 0), (["...T", "#..T", "####"], 0)),
    "ب": ((["#", "#", "#"], 0), (["#....#", "#....#", "######"], 0)),
    "ن": ((["#", "#", "#"], 0), (["#...#", "#...#", "#####"], 0)),
    "ى": ((["#", "#", "#"], 0), (["....#", "....#", "#...#", "#####"], 2)),
    "ج": ((["###", "..#", "###"], 0), (["#####", "#....", "#....", "#....", "#####"], 4)),
    "د": (None, (["###", "..#", "###"], 0)),
    "ر": (None, (["..#", "..#", "..#", "###"], 2)),
    "و": (None, (["###", "#.#", "###", "..#", "###"], 2)),
    "ف": ((_loop, 0), (["....###", "#...#.#", "#######"], 0)),
    "ق": ((_loop, 0), (["..###", "..#.#", "#.###", "#...#", "#####"], 2)),
    "م": ((_loop, 0), ([".###", ".#.#", "####", "#...", "#..."], 2)),
    "ه": ((["###", "#.#", "###", "#.#", "###"], 0), (_loop, 0)),
    "ع": ((["###", "#..", "###"], 0), (["###", "#..", "###", "#..", "####"], 2)),
    "ك": ((["#...", "#...", "####", "...#", "####"], 0), (["#...", "#...", "####", "...#", "####"], 0)),
    "س": ((["#.#.#", "#.#.#", "#####"], 0), (["....#.#.#", "#...#.#.#", "#...#####", "#...#....", "#####...."], 2)),
    "ص": ((["..####", "#.#..#", "######"], 0), (["....####", "#...#..#", "#...####", "#...#...", "#####..."], 2)),
    "ط": ((["T###", "T..#", "T###"], 0), (["T###", "T..#", "T###"], 0)),
}
# letter: (its bare shape, dots, above or below)
DOTTED = {"ب": ("ب", 1, -1), "ت": ("ب", 2, 1), "ث": ("ب", 3, 1), "ن": ("ن", 1, 1), "ي": ("ى", 2, -1), "ى": ("ى", 0, 1), "ج": ("ج", 1, -1), "ح": ("ج", 0, 1), "خ": ("ج", 1, 1), "د": ("د", 0, 1), "ذ": ("د", 1, 1), "ر": ("ر", 0, 1), "ز": ("ر", 1, 1),
          "ف": ("ف", 1, 1), "ق": ("ق", 2, 1), "ع": ("ع", 0, 1), "غ": ("ع", 1, 1), "س": ("س", 0, 1), "ش": ("س", 3, 1), "ص": ("ص", 0, 1), "ض": ("ص", 1, 1), "ط": ("ط", 0, 1), "ظ": ("ط", 1, 1), "ة": ("ه", 2, 1), "ه": ("ه", 0, 1),
          "ا": ("ا", 0, 1), "ل": ("ل", 0, 1), "م": ("م", 0, 1), "و": ("و", 0, 1), "ك": ("ك", 0, 1)}


def kufi(word, tall):
    """Cells of a word: ({(x, y)}, dots, stems, width); x grows to the left from the first letter, y upwards."""
    if any(c not in DOTTED for c in word):
        return None
    cells, dots, stems, x, joined = set(), set(), [], 0, False
    for i, ch in enumerate(word):
        bare, n, side = DOTTED[ch]
        J, E = KUFI[bare]
        goes = J is not None and i + 1 < len(word)
        art, base = J if goes else E
        if goes and joined and bare == "ع":
            art = ["###", ".#.", "###"]
        w = max(map(len, art))
        if joined:
            cells.add((x, 0))
            x += 1
        elif i:
            x += 1
        low, high = -base, len(art) - 1 - base
        for r_, row in enumerate(art):
            y = len(art) - 1 - r_ - base
            for k, c in enumerate(row.rjust(w, ".")):
                if c != ".":
                    cells.add((x + w - 1 - k, y))
                    if c == "T":
                        stems.append(x + w - 1 - k)
        x0 = x
        if n:
            if bare == "ج" and not goes:  # inside its belly, or above
                spots = [(x + w - 3, -2)] if side < 0 else [(x + w // 2, high + 2)]
            else:
                y = high + 2 if side > 0 else low - 2
                c = x + (w - 1) // 2
                spots = [(c, y)] if n == 1 else [(c - 1, y), (c + 1, y)] if n == 2 else [(c - 1, y), (c + 1, y), (c, y + 2 * side)]
            # Dots of neighbours keep apart: then the letter moves on a little along the baseline.
            push = 0
            while any(abs(a + push - c_) <= 2 and abs(b - d_) <= 1 for a, b in spots for c_, d_ in dots) and push < 6:
                push += 1
            if push:
                mine = {(a, b) for a, b in cells if a >= x0}
                cells = (cells - mine) | {(a + push, b) for a, b in mine}
                if joined:
                    cells |= {(x0 + q, 0) for q in range(push)}
                stems = [a + push if a >= x0 else a for a in stems]
                x += push
            dots.update((a + push, b) for a, b in spots)
        x += w
        joined = goes
    for s_ in stems:
        for y in range(0, tall):
            cells.add((s_, y))
    lo = min(c[0] for c in cells | dots)
    if lo < 0:
        cells, dots, stems, x = {(a - lo, b) for a, b in cells}, {(a - lo, b) for a, b in dots}, [a - lo for a in stems], x - lo
    # Dots may touch neither a letter nor a dot of another one.
    near = {(a + i, b + j) for a, b in cells for i in (-1, 0, 1) for j in (-1, 0, 1) if not (i and j)}
    return (cells, dots, sorted(set(stems)), max(c[0] for c in cells | dots) + 1) if not dots & near else None


def squares(cells, w, u=100):
    return both(*[svg_path(f"M{(w - 1 - x) * u - 0.5},{-(y + 1) * u - 0.5}h{u + 1}v{u + 1}h{-u - 1}Z") for x, y in cells]) if cells else None


# ---------------------------------------------------------------- the symbol


def find_symbol(words):
    """A drawn symbol by plain English words (Phosphor, MIT licence)."""
    src = open(os.path.join(ICONS, "dist", "index.mjs"), encoding="utf8").read()
    names = {os.path.basename(f)[:-9] for f in glob.glob(os.path.join(ICONS, "assets", "fill", "*-fill.svg"))}
    tags = {}
    for m in re.finditer(r'name:\s*"([a-z0-9-]+)"(.*?)(?=name:\s*"|$)', src, re.S):
        t = re.search(r"tags:\s*\[(.*?)\]", m[2], re.S)
        tags[m[1]] = set(re.findall(r'"([^"*]+)"', t[1])) if t else set()
    near = []
    for w in words:
        w = re.sub(r"[^a-z0-9]+", "-", str(w).lower()).strip("-")
        if not w:
            continue
        got = w if w in names else None
        if not got:
            parts = set(w.split("-"))
            s = sorted(((len(parts & set(n.split("-"))) * 2 + len(parts & {x for t in tags.get(n, ()) for x in re.split(r"[ -]", t.lower())}), -len(n), n) for n in names), reverse=True)
            near += [n for v, _, n in s[:6] if v]
            if s and s[0][0] >= 2:
                got = s[0][2]
        if got:
            svg = open(os.path.join(ICONS, "assets", "fill", f"{got}-fill.svg"), encoding="utf8").read()
            return got, both(*[svg_path(d) for d in re.findall(r'\sd="([^"]+)"', svg)])
    stop(f'No symbol for {words}. Give a plain English thing{", e.g. " + ", ".join(dict.fromkeys(near)) if near else " such as star, leaf, coffee, camera, scissors, storefront"}.')


def trace(file):
    """The user's own mark, or a drawing, as one clean shape."""
    import cv2

    try:
        im = Image.open(file)
        im.load()
    except Exception:
        stop("The picture of the symbol can't be opened.")
    im = im.convert("RGBA")
    a = np.array(im)
    if a[..., 3].min() < 40:
        on = a[..., 3].astype(np.float32)
    else:
        rgb = cv2.GaussianBlur(a[..., :3], (0, 0), 1).astype(np.float32)
        rim = np.concatenate([rgb[:6].reshape(-1, 3), rgb[-6:].reshape(-1, 3), rgb[:, :6].reshape(-1, 3), rgb[:, -6:].reshape(-1, 3)])
        back = np.median(rim, axis=0)
        if np.abs(rim - back).max(axis=1).mean() > 40:
            stop("The picture has no plain background, so its mark can't be told from it. Use a drawing on plain white, or cut the mark out first (edit_photo, background transparent).")
        on = np.abs(rgb - back).max(axis=2)
        on = on / max(1, on.max()) * 255
    on = on.astype(np.uint8)
    k = max(1, 1600 / max(on.shape))
    on = cv2.GaussianBlur(cv2.resize(on, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC), (0, 0), 1.6 * k)
    t, m = cv2.threshold(on, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    share = (m > 0).mean()
    if not 0.004 < share < 0.9:
        stop("No clear mark was found in the picture.")
    d = tempfile.mkdtemp()
    Image.fromarray(255 - m).convert("1").save(f"{d}/a.pbm")
    subprocess.run(["potrace", "-b", "svg", "--flat", "-t", "30", "-a", "1.15", "-O", "0.5", "-o", f"{d}/a.svg", f"{d}/a.pbm"], check=True)
    s = open(f"{d}/a.svg").read()
    p = both(*[svg_path(x) for x in re.findall(r'\sd="([^"]+)"', s, re.S)])
    p = moved(p, 0.1, 0, 0, -0.1, 0, 0)
    n = len(list(p.contours))
    if n > 160:
        stop(f"The picture has too many small details for a logo ({n} parts). Use a simpler, flat, one-colour drawing.")
    return "picture", p


# ---------------------------------------------------------------- the directions
# Each gives [(role, shape, inlay)], back to front. Nothing overlaps in different colours by accident: words in a solid
# shape are real holes, and an accent inside a hole is an inlay that a one-colour print simply leaves out.


class Logo:
    def __init__(self, job):
        self.job = job
        self.name = re.sub(r"\s+", " ", str(job.get("name") or "")).strip()
        if not self.name:
            stop("name is missing: the exact name as the user writes it.")
        if len(self.name) > 40:
            stop("The name is too long for a logo; use its short form, and put the rest into line.")
        self.second = re.sub(r"\s+", " ", str(job.get("second") or "")).strip()[:40]
        self.tag = re.sub(r"\s+", " ", str(job.get("line") or "")).strip()[:60]
        self.sym_name, self.sym = trace(job["picture"]) if job.get("picture") else find_symbol(job.get("symbols") or ["star"])

    def words(self, text, i=0, track=0.0):
        f, n = font_for(self.job, text, i)
        self.fonts.append(n)
        p = line(text, f, track)
        ws = text.split(" ")
        w, h = size(p)
        if len(ws) < 2 or w < h * 5.2:
            return p
        # A long name stands on two lines of about the same length.
        a, b = min(((line(" ".join(ws[:k]), f, track), line(" ".join(ws[k:]), f, track)) for k in range(1, len(ws))), key=lambda v: max(size(v[0])[0], size(v[1])[0]))
        a = at(a, 0, 0, ax=0.5, ay=1)
        return both(a, at(b, 0, h * 0.16, ax=0.5, ay=0))

    def small(self, text, width, high, i=1):
        """A second line under the name: spaced latin capitals, or arabic, never wider than the name."""
        t = text if RTL.search(text) else text.upper()
        # Small words need an open, sturdy face, whatever the name is set in.
        job = {**self.job, "font": None, **({"mood": "modern"} if RTL.search(t) else {})}
        f, n = font_for(job, t, i)
        self.fonts.append(n)
        p = line(t, f)
        w, h = size(p)
        if not RTL.search(t) and len(t) > 2 and w * high / h < width:
            p = line(t, f, min(420, (width * h / high - w) / (len(t) - 1)))
        return at(p, 0, 0, width, high, 0.5, 0)

    def under(self, parts, main, gap=0.2):
        """Second name and line under what is there."""
        l, t, r, b = box(main)
        w, h = r - l, b - t
        y = b + h * gap
        for n, text in enumerate(x for x in (self.second, self.tag) if x):
            p = self.small(text, w * (0.92 if n == 0 else 0.86), max(h, w * 0.16) * (0.26 if n == 0 else 0.19))
            q = moved(p, 1, 0, 0, 1, (l + r) / 2, y)
            parts.append(("accent" if n == 0 else "main", q, False))
            y = box(q)[3] + h * gap * 0.75
        return parts

    # --- the symbol is a part of a letter
    def letter(self, i):
        f, n = font_for(self.job, self.name, i)
        self.fonts.append(n)
        gs = shape(self.name, f)
        whole = both(*[s for _, s in gs])
        W, H = size(whole)
        if RTL.search(self.name):
            ps = pieces(whole)
            ps.sort(key=lambda p: -p["area"])
            body = [p for p in ps if p["area"] > 0.16 * ps[0]["area"]]
            dots = [p for p in ps if p not in body and 0.55 < (p["box"][2] - p["box"][0]) / max(1, p["box"][3] - p["box"][1]) < 2.6]
            if not dots:
                return None
            # Dots that stand together (two or three over one letter) become one symbol.
            groups = []
            for d in sorted(dots, key=lambda d: d["box"][0]):
                l, t, r, b = d["box"]
                g = next((g for g in groups if l < g[2] + 0.07 * H and r > g[0] - 0.07 * H and t < g[3] + 0.12 * H and b > g[1] - 0.12 * H), None)
                if g:
                    g[0], g[1], g[2], g[3] = min(g[0], l), min(g[1], t), max(g[2], r), max(g[3], b)
                    g[4].append(d)
                else:
                    groups.append([l, t, r, b, [d]])
            # Only the dot of a letter with exactly one: a hamza, or one of two dots, would change the spelling.
            starts = sorted({cl for cl, _ in gs})
            owner = lambda x, y: {c for cl, q in gs if q.bounds[0] <= x <= q.bounds[2] and q.bounds[1] <= y <= q.bounds[3]
                                  for c in self.name[cl:next((s for s in starts if s > cl), len(self.name))]}
            single = []
            for g in groups:
                own = owner((g[0] + g[2]) / 2, (g[1] + g[3]) / 2)
                if len(g[4]) == 1 and own & set("بجخذزضظغفن") and not own & set("أإآؤئءتثشقيةپچژ"):
                    single.append(g)
            if not single:
                return None
            g = max(single, key=lambda g: (g[2] - g[0]) * (g[3] - g[1]))
            rest = both(*[q for p in ps if p is not g[4][0] for q in p["parts"]])
            cx, cy = (g[0] + g[2]) / 2, (g[1] + g[3]) / 2
            d0 = max(g[2] - g[0], g[3] - g[1])
            s = None
            for k in (2.5, 2.2, 1.9, 1.65, 1.45):
                for up in (0, 0.25, 0.5, 0.8, -0.25, -0.5, -0.8):
                    c = at(self.sym, cx, cy + (up * d0 * (1 if cy > (box(rest)[1] + box(rest)[3]) / 2 else -1)), d0 * k, d0 * k)
                    if abs(pathops.op(thicker(c, d0 * 0.2), rest, pathops.PathOp.INTERSECTION).area) < 1:
                        s = c
                        break
                if s:
                    break
            if not s or size(s)[0] < W * 0.09:
                return None  # in a long name the symbol would be a speck
            self.fact = f'the dot of a letter in "{self.name}" is the {self.sym_name}'
            return self.under([("main", rest, False), ("accent", s, False)], both(rest, s))
        # Latin: the dot of an i or j, or a round o.
        low = self.name
        hit = next(((k, c) for k, c in enumerate(low) if c in "oO"), None) or next(((k, c) for k, c in enumerate(low) if c in "ij"), None)
        if not hit:
            return None
        k, c = hit
        mine = both(*[s for cl, s in gs if cl == k])
        others = [s for cl, s in gs if cl != k]
        l, t, r, b = box(mine)
        if c in "oO":
            s = at(self.sym, (l + r) / 2, (t + b) / 2, (r - l) * 1.02, (b - t) * 1.02)
            rest = both(*others)
        else:
            ps = sorted(pieces(mine), key=lambda p: p["box"][1])
            if len(ps) < 2:
                return None
            dl, dt, dr, db = ps[0]["box"]
            rest = both(*others, *[q for p in ps[1:] for q in p["parts"]])
            s = at(self.sym, (dl + dr) / 2, db, (dr - dl) * 1.9, (dr - dl) * 1.9, 0.5, 1)
        self.fact = f'the {"letter " + c if c in "oO" else "dot of the " + c} in "{self.name}" is the {self.sym_name}'
        return self.under([("main", rest, False), ("accent", s, False)], both(rest, s))

    # --- the letters themselves are the building
    def kufi(self, i, arch=False):
        words = MARKS.sub("", self.name).replace("أ", "ا").replace("إ", "ا").replace("آ", "ا").split(" ")
        if len(words) > 2 or not RTL.search(self.name) or re.search("[أإآؤئء]", self.name):
            return None
        if arch and len(words) > 1:
            return None
        u, y, body_, marks = 100, 0, [], []
        for w_ in words:
            k = kufi(w_, 8)
            if not k:
                return None
            cells, dots, stems, w = k
            if arch:
                a_ = self.mihrab(cells, dots, stems, w, u)
                if not a_:
                    return None
                body_.append(a_)
            else:
                body_.append(moved(squares(cells, w), 1, 0, 0, 1, -w * u / 2, y))
            if dots:
                d = squares(dots, w)
                marks.append(d if arch else moved(d, 1, 0, 0, 1, -w * u / 2, y))
            y += u * 13
        main = both(*body_)
        parts = [("main", main, False)] + ([("accent", both(*marks), False)] if marks else [])
        self.fonts.append("own square kufic letters")
        if arch:
            self.fact = f'the letters of "{self.name}" are the building: the end of the last letter rises as the wall and closes over the name as a mihrab arch; the base line is the floor'
        else:
            self.fact = f'"{self.name}" in square kufic, built from equal squares like carved brick; the letters themselves are the mark'
        return self.under(parts, both(*[p for _, p, _ in parts]), 0.1)

    def mihrab(self, cells, dots, stems, w, u):
        """The rising end of the last letter grows into a wall and a pointed arch over the word."""
        left = {b for a, b in cells if a == w - 1}
        # Only letters whose end really rises there may do that.
        if self.name[-1] not in "لنبتثيىسشصضفق" or (w - 1) in stems or w < 8:
            return None
        first = max(b for a, b in list(cells) + list(dots) if a <= 2 and a not in stems) if any(a <= 2 and a not in stems for a, _ in cells) else 0
        W = w * u
        mid, R, c = W / 2, W / 2, W * 0.17
        spring = max(first + 4, 6) * u
        y = lambda px, k: spring + math.sqrt(max(0, (R + c - k) ** 2 - (abs(px - mid) + c) ** 2))
        n = 60
        # Points close together where the curve is steep.
        xs = [(1 - math.cos(math.pi * q / n)) / 2 for q in range(n + 1)]
        out = [(W * v, y(W * v, 0)) for v in xs]
        inn = [(u + (W - 2 * u) * v, y(u + (W - 2 * u) * v, u)) for v in xs]
        foot, end = min(left) * u, (first + 2.2) * u
        pts = [(0, foot), *out, (W, end), (W - u, end), *inn[::-1], (u, foot)]
        band = svg_path("M" + "L".join(f"{a:.1f},{-b:.1f}" for a, b in pts) + "Z")
        cols = []
        for s_ in stems:
            l = (w - 1 - s_) * u
            if l < 2 * u - 1 or l > W - 3 * u + 1:
                top = [(l, end - u), (l + u, end - u)]  # under the free end of the arch
            else:
                top = [(l + u * q / 6, y(l + u * q / 6, u) - u) for q in range(7)]
            cols.append(svg_path(f"M{l},{-0.5 * u}" + "".join(f"L{a:.1f},{-b:.1f}" for a, b in top) + f"L{l + u},{-0.5 * u}Z"))
        low = {(a, b) for a, b in cells if a not in stems or b < 1}
        return both(squares(low, w), band, *cols)

    def arch(self, i):
        return self.kufi(i, True)

    # --- a round seal: name cut into it, second line bent along its edge
    def seal(self, i):
        R = 500
        ring = cut(ellipse(0, 0, R), ellipse(0, 0, R - 22))
        disc = ellipse(0, 0, R - 48)
        name = self.words(self.name, i)
        w, h = size(name)
        # The symbol above, the name across the middle, as large as the circle lets it be.
        edge = [x for x in (self.second, self.tag) if x][:2]
        rr = R - 48
        inner = rr * (0.74 if edge else 0.9)
        sh = inner * 0.62
        k = 3.0
        while k > 0.05:
            nh, nw = h * k, w * k
            y0 = inner * 0.10
            if nh < inner * 0.72 and math.hypot(nw / 2, y0 + nh * 0.8) < inner * 1.02 and math.hypot(nw / 2, max(0, nh * 0.2 - y0)) < inner:
                break
            k *= 0.98
        total = sh + inner * 0.12 + nh
        top = -total / 2 - inner * 0.02
        sy = at(self.sym, 0, top, sh * 1.25, sh, 0.5, 0)
        nm = at(name, 0, top + size(sy)[1] + inner * 0.12, nw, None, 0.5, 0)
        holes = [nm]
        parts = [("main", ring, False)]
        r_text = rr * 0.83
        for n, text in enumerate(edge):
            t = text if RTL.search(text) else text.upper()
            f, fname = font_for({**self.job, "font": None, **({"mood": "modern"} if RTL.search(t) else {})}, t, 1)
            self.fonts.append(fname)
            p = line(t, f, 60)
            pw, ph = size(p)
            q = min(rr * 0.115 / ph, r_text * 2.1 / pw)
            p = moved(p, q, 0, 0, q, 0, 0)
            pl, pt, pr, pb = box(p)
            p = moved(p, 1, 0, 0, 1, 0, -(pt + pb) / 2)
            foot = n == 0
            holes.append(bend(p, 0, 0, r_text, not foot))
        if len(edge) == 1:
            a = (size(p)[0] / r_text) / 2 + 0.16
            for s in (-1, 1):
                holes.append(ellipse(math.sin(s * a) * r_text, math.cos(a) * r_text, rr * 0.017))
        parts.append(("main", cut(disc, *holes, sy), False))
        parts.append(("accent", sy, True))
        self.fact = f'the name is cut out of a round seal under the {self.sym_name}' + (f', "{edge[0]}" runs along its edge' if edge else "")
        self.mono_hole = True
        return parts

    # --- the name cut out of a solid shape with the symbol
    def shape(self, i):
        kind = self.job.get("shape") if self.job.get("shape") in ("circle", "shield", "hexagon", "drop", "arch", "rounded", "diamond") else "rounded"
        f, room = frame(kind)
        name = self.words(self.name, i)
        w, h = size(name)
        l, t, r, b = room
        W, H = r - l, b - t
        nw = min(W, w * H * 0.46 / h)
        nh = h * nw / w
        sh = min(H * 0.42, H - nh - H * 0.1)
        if sh < H * 0.18:
            return None
        gap = H * 0.09
        y = t + (H - sh - gap - nh) / 2
        sy = at(self.sym, 500, y, W * 0.7, sh, 0.5, 0)
        nm = at(name, 500, box(sy)[3] + gap, nw, None, 0.5, 0)
        parts = [("main", cut(f, nm, sy), False), ("accent", sy, True)]
        self.fact = f'the name and the {self.sym_name} are cut out of one solid {kind if kind != "rounded" else "tile"}'
        self.mono_hole = True
        return self.under(parts, f, 0.07)

    # --- symbol and name side by side
    def side(self, i):
        name = self.words(self.name, i)
        name = at(name, 0, 0, None, 300, 0, 0)
        stack = self.under([("main", name, False)], name, 0.16)
        l, t, r, b = box(both(*[p for _, p, _ in stack]))
        s = at(self.sym, 0, 0, max(300, (r - l) * 0.52), max(300, b - t) * 1.02, 0.5, 0.5)
        sw, _ = size(s)
        gap = 300 * 0.24
        rtl = bool(RTL.search(self.name))
        s = moved(s, 1, 0, 0, 1, (r + gap + sw / 2) if rtl else (l - gap - sw / 2), (t + b) / 2)
        self.fact = f'the {self.sym_name} stands beside the name, as tall as the words together'
        return [("accent", s, False), *stack]

    # --- the first letter, large, with the symbol cut into its tile
    def initial(self, i):
        ch = self.job.get("letter") or next((c for c in self.name if c.isalnum()), self.name[0])
        if RTL.search(self.name) and self.name.startswith("ال") and len(self.name) > 3 and not self.job.get("letter"):
            ch = self.name[2]
        f, n = font_for(self.job, ch, i)
        self.fonts.append(n)
        big = at(line(ch if RTL.search(ch) else ch.upper(), f), 500, 500, 540, 540)
        tile = rect(20, 20, 980, 980, 230)
        # The symbol sits in the corner with the most air around the letter.
        best = None
        for x in (250, 750):
            for y in (250, 750):
                for k in (340, 300, 260, 220, 180):
                    c = at(self.sym, 500, 500, k, k)
                    cw, ch_ = size(c)
                    # Its outer corner keeps clear of the tile's rim.
                    c = at(c, 125 + cw / 2 if x < 500 else 875 - cw / 2, 125 + ch_ / 2 if y < 500 else 875 - ch_ / 2)
                    if abs(pathops.op(thicker(c, 26), big, pathops.PathOp.INTERSECTION).area) < 1:
                        if best is None or k > best[0]:
                            best = (k, c)
                        break
        if best is None:
            big = at(big, 420, 560, 480, 480)
            c = at(self.sym, 775, 225, 230, 230)
            if abs(pathops.op(thicker(c, 14), big, pathops.PathOp.INTERSECTION).area) > 1:
                return None
            best = (230, c)
        s = best[1]
        name = at(self.words(self.name, i), 500, 1090, 900, 300, 0.5, 0)
        parts = [("main", cut(tile, big, s), False), ("accent", s, True), ("main", name, False)]
        self.fact = f'the first letter "{ch}" is cut out of a tile with the {self.sym_name}; the tile alone works as an app icon'
        self.mono_hole = True
        return self.under(parts, name, 0.22)

    # --- symbol above the name
    def stack(self, i):
        name = at(self.words(self.name, i), 0, 0, 1000, 420, 0.5, 0)
        s = at(self.sym, 0, -90, None, 420, 0.5, 1)
        self.fact = f"the {self.sym_name} stands above the name"
        return self.under([("accent", s, False), ("main", name, False)], name, 0.16)

    def draw(self, kind, i):
        self.fonts, self.fact, self.mono_hole = [], "", False
        parts = getattr(self, kind)(i)
        if not parts:
            return None
        l, t, r, b = box(both(*[p for _, p, _ in parts]))
        m = max(r - l, b - t) * 0.02
        k = 1000 / max(r - l + 2 * m, b - t + 2 * m)
        parts = [(c, moved(p, k, 0, 0, k, (m - l) * k, (m - t) * k), y) for c, p, y in parts]
        return {"kind": kind, "parts": parts, "w": (r - l + 2 * m) * k, "h": (b - t + 2 * m) * k, "fonts": list(dict.fromkeys(self.fonts)), "fact": self.fact}


# ---------------------------------------------------------------- colours and files


def rgb(v):
    return [int(v[i:i + 2], 16) for i in (1, 3, 5)]


def lum(v):
    c = [(x / 255 / 12.92 if x / 255 <= 0.03928 else ((x / 255 + 0.055) / 1.055) ** 2.4) for x in rgb(v)]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def ratio(a, b):
    a, b = sorted((lum(a), lum(b)))
    return (b + 0.05) / (a + 0.05)


def mix(a, b, k):
    return "#" + "".join(f"{round(x * (1 - k) + y * k):02x}" for x, y in zip(rgb(a), rgb(b)))


def until(c, back, least, to):
    k = 0.0
    while ratio(mix(c, to, k), back) < least and k < 1:
        k += 0.04
    return mix(c, to, min(1, k))


def colours(job, notes):
    got = job.get("colors") or {}
    ok = lambda v, d: v.lower() if isinstance(v, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", v) else d
    main, accent = ok(got.get("main"), "#14213d"), ok(got.get("accent"), "#e09f3e")
    m = until(main, "#ffffff", 4.5, "#000000")
    if m != main:
        notes.append(f"main {main} is too pale to read on white, so {m} is used there")
    a = until(accent, "#ffffff", 1.9, "#000000")
    return {"main": m, "accent": a}


def tint(c, back):
    """The same logo on another background."""
    if back == "white":
        return c
    if back == "dark":
        return {"main": "#ffffff", "accent": until(c["accent"], "#111318", 4, "#ffffff")}
    v = "#ffffff" if back == "mono-white" else "#111111"
    return {"main": v, "accent": v}


def d_of(p):
    out = []
    n = lambda v: f"{v:.2f}".rstrip("0").rstrip(".")
    q = lambda pt: f"{n(pt[0])},{n(pt[1])}"
    for verb, pts in raw(p):
        out.append(verb + " ".join(map(q, pts)))
    return "".join(out)


def body(lg, c, mono=False):
    # In one colour an inlay would close its own hole again, so it stays open.
    if "inlay" not in c:
        c = {**c, "inlay": until(c["accent"], c["main"], 2.6, "#ffffff" if lum(c["main"]) < 0.4 else "#000000")}
    return "".join(f'<path id="{role}{n}" fill="{c["inlay" if inlay else role]}" fill-rule="evenodd" d="{d_of(p)}"/>' for n, (role, p, inlay) in enumerate(lg["parts"]) if not (mono and inlay))


def svg(lg, c, mono=False, back=None, pad=0.0, square=False):
    m = pad * max(lg["w"], lg["h"])
    w, h = lg["w"] + 2 * m, lg["h"] + 2 * m
    x, y = -m, -m
    if square:
        s = max(w, h)
        x, y, w, h = x - (s - w) / 2, y - (s - h) / 2, s, s
    bg = f'<rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" fill="{back}"/>' if back else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x:.2f} {y:.2f} {w:.2f} {h:.2f}" width="{w:.0f}" height="{h:.0f}">{bg}{body(lg, c, mono)}</svg>'


def png(s, width, file=None):
    import cairosvg

    b = cairosvg.svg2png(bytestring=s.encode(), output_width=int(width))
    if file:
        open(file, "wb").write(b)
    return Image.open(io.BytesIO(b)).convert("RGBA")


def checks(lg, c):
    """What makes a logo fail in real life."""
    bad = []
    im = np.array(png(svg(lg, tint(c, "mono-black"), True, "#ffffff"), 1000).convert("L"))
    on = im < 128
    if on.mean() < 0.02:
        bad.append("almost nothing is visible in one colour")
    # Still the same thing at the size of a favicon?
    small = Image.fromarray(im).resize((64, max(1, round(64 * im.shape[0] / im.shape[1]))), Image.LANCZOS).resize((im.shape[1], im.shape[0]), Image.BICUBIC)
    lost = float((np.abs(np.array(small, int) - im) > 128).mean() / max(0.01, min(on.mean(), 1 - on.mean())))
    return bad, lost


def fit(im, w, h):
    k = min(w / im.width, h / im.height)
    return im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)


def sheet(lgs, c, file):
    """All directions on one page: on white large, on dark, in one colour, and small."""
    n = len(lgs)
    cols = 1 if n == 1 else 2
    CW, CH = 900, 880
    rows = math.ceil(n / cols)
    page = Image.new("RGB", (CW * cols + 20 * (cols + 1), CH * rows + 20 * (rows + 1)), "#e8e9ec")
    d = ImageDraw.Draw(page)
    try:
        f = ImageFont.truetype(design.find_font("Montserrat Bold")[0], 34)
    except SystemExit:
        f = ImageFont.load_default(34)
    for k, lg in enumerate(lgs):
        x, y = 20 + (k % cols) * (CW + 20), 20 + (k // cols) * (CH + 20)
        d.rectangle([x, y, x + CW, y + CH], fill="white")
        put = lambda im, cx, cy: page.paste(im, (round(cx - im.width / 2), round(cy - im.height / 2)), im)
        put(fit(png(svg(lg, c), 1400), CW - 190, 540), x + CW / 2, y + 325)
        s = y + 650
        third = CW / 3
        d.rectangle([x, s, x + third, y + CH], fill="#111318")
        put(fit(png(svg(lg, tint(c, "dark")), 700), third - 70, CH - 650 - 60), x + third / 2, (s + y + CH) / 2)
        d.rectangle([x + third, s, x + 2 * third, y + CH], fill="#f3f4f6")
        put(fit(png(svg(lg, tint(c, "mono-black"), True), 700), third - 70, CH - 650 - 60), x + third * 1.5, (s + y + CH) / 2)
        d.rectangle([x + 2 * third, s, x + CW, y + CH], fill="#ffffff", outline="#e3e4e8")
        put(fit(png(svg(lg, c), 700), 110, 80), x + third * 2.5, (s + y + CH) / 2)
        d.ellipse([x + 26, y + 26, x + 90, y + 90], fill=c["main"])
        t = "ABCD"[k]
        d.text((x + 58 - d.textlength(t, font=f) / 2, y + 36), t, fill="white", font=f)
    page.save(file)


KINDS = ["letter", "kufi", "arch", "seal", "shape", "side", "initial", "stack"]


def load(path):
    try:
        return json.load(open(path, encoding="utf8"))
    except Exception:
        stop("The job isn't valid json.")


def cmd_ideas(a):
    job = load(a.job)
    notes = []
    c = colours(job, notes)
    lg = Logo(job)
    want = [k for k in dict.fromkeys(job.get("ideas") or []) if k in KINDS]
    out, skipped = [], []
    for k in want + [k for k in (["arch", "kufi", "letter", "seal", "initial", "side", "shape", "stack"] if job.get("mood") == "kufic" else ["letter", "seal", "initial", "side", "shape", "stack"]) if k not in want]:
        if len(out) == (max(1, min(4, len(want))) if want else 4):
            break
        r = lg.draw(k, len(out))
        if r is None:
            skipped.append(k)
            continue
        bad, lost = checks(r, c)
        if bad:
            skipped.append(k)
            continue
        r["lost"] = lost
        out.append(r)
    if not out:
        stop("NOT SAVED: no direction works with this name and symbol. Try another symbol or a shorter name.")
    if "letter" in want and "letter" in skipped:
        notes.append(f'"letter" isn\'t possible: no letter of "{lg.name}" has a single dot or a round shape a symbol can stand for')
    sheet(out, c, "sheet.png")
    open("made.txt", "w").write("sheet.png\n")
    json.dump([r["kind"] for r in out], open("ideas.json", "w"))
    print(json.dumps({"saved": ["sheet.png"], "symbol": lg.sym_name, "colors": c, "directions": {"ABCD"[k]: {"kind": r["kind"], "idea": r["fact"], "fonts": r["fonts"], **({"small": "fine details get lost when very small"} if r["lost"] > 0.5 else {})} for k, r in enumerate(out)}, **({"notes": notes} if notes else {})}, ensure_ascii=False))


def cmd_make(a):
    import cairosvg

    job = load(a.job)
    notes = []
    c = colours(job, notes)
    if a.pick not in KINDS:
        stop(f"There is no direction {a.pick}. There are: {', '.join(KINDS)}.")
    lg = Logo(job)
    r = lg.draw(a.pick, a.voice)
    if r is None:
        stop(f'NOT SAVED: "{a.pick}" isn\'t possible with this name and symbol. Choose another direction.')
    bad, lost = checks(r, c)
    if bad:
        stop("NOT SAVED: " + "; ".join(bad))
    n = a.name
    files = {}
    for back, mono in (("white", False), ("dark", False), ("mono-black", True), ("mono-white", True)):
        tag = {"white": "color", "dark": "for-dark", "mono-black": "black", "mono-white": "white"}[back]
        s = svg(r, tint(c, back), mono)
        open(f"{n}-{tag}.svg", "w", encoding="utf8").write(s)
        png(s, 2400 if r["w"] >= r["h"] else round(2400 * r["w"] / r["h"]), f"{n}-{tag}.png")
        files[tag] = [f"{n}-{tag}.svg", f"{n}-{tag}.png"]
    cairosvg.svg2pdf(bytestring=svg(r, c).encode(), write_to=f"{n}.pdf")
    png(svg(r, c, False, "#ffffff", 0.14, True), 2000).convert("RGB").save(f"{n}.png")
    os.replace(f"{n}-color.svg", f"{n}.svg")
    files["color"][0] = f"{n}.svg"
    # Opened again in another program: the files must show the same picture.
    pdf = design.fitz.open(f"{n}.pdf")
    if pdf[0].get_text().strip() or pdf[0].get_images():
        stop("NOT SAVED: the pdf isn't pure shapes.")
    pm = pdf[0].get_pixmap(matrix=design.fitz.Matrix(800 / pdf[0].rect.width, 800 / pdf[0].rect.width))
    one = np.frombuffer(pm.samples, np.uint8).reshape(pm.height, pm.width, pm.n)[..., :3].astype(int)
    two = np.array(png(svg(r, c, False, "#ffffff"), pm.width).convert("RGB").resize((pm.width, pm.height)), int)
    if (np.abs(one - two).max(axis=2) > 90).mean() > 0.01:
        stop("NOT SAVED: pdf and picture don't look the same.")
    with zipfile.ZipFile(f"{n}.zip", "w", zipfile.ZIP_DEFLATED) as z:
        for f in [f"{n}.png", f"{n}.pdf", *[x for v in files.values() for x in v]]:
            z.write(f)
    sheet([r], c, "sheet.png")
    open("made.txt", "w").write(f"{n}.png\n{n}.svg\n{n}.pdf\n{n}.zip\n")
    print(json.dumps({"saved": [f"{n}.png", f"{n}.svg", f"{n}.pdf", f"{n}.zip"], "zip_has": "colour, for dark backgrounds, all black, all white; each as svg and transparent png 2400 px, and the pdf", "idea": r["fact"], "fonts": r["fonts"], "colors": c, **({"notes": notes} if notes else {})}, ensure_ascii=False))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    q = s.add_parser("ideas")
    q.add_argument("job")
    q = s.add_parser("make")
    q.add_argument("job")
    q.add_argument("--pick", required=True)
    q.add_argument("--voice", type=int, default=0)
    q.add_argument("--name", default="logo")
    a = p.parse_args()
    {"ideas": cmd_ideas, "make": cmd_make}[a.cmd](a)


if __name__ == "__main__":
    main()
