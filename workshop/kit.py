#!/usr/bin/env python3
"""kit: ready sets from one description.

  kit brand JOB.json --name N        business card, letterhead, covers, profile, post, story, watermark, guide: zip and overview
  kit mockup JOB.json --name N       a design on a mug, shirt, bag, phone, shop sign, cards, billboard
  kit study FILE                     colours, places and words of a design somebody likes
  kit batch JOB.json --name N        many photos at once: watermark, one tone, sizes
  kit product JOB.json --name N      a product photo to a clean shot, ads in three sizes and a short video
"""
import argparse, glob, io, json, math, os, re, subprocess, sys, tempfile, warnings, zipfile

warnings.filterwarnings("ignore")
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

Image.MAX_IMAGE_PIXELS = 200_000_000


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


L = helper("logo")
RTL = L.RTL


def stop(msg):
    print(msg)
    sys.exit(1)


def load(path):
    try:
        return json.load(open(path, encoding="utf8"))
    except Exception:
        stop("The job isn't valid json.")


def picture(path, what="picture"):
    try:
        im = ImageOps.exif_transpose(Image.open(path))
        im.load()
        return im
    except Exception:
        stop(f"The {what} can't be opened. Use png, jpg or webp.")


def finish(name, files, info, zipped=True):
    """Everything in one zip, the overview first."""
    if zipped:
        with zipfile.ZipFile(f"{name}.zip", "w", zipfile.ZIP_DEFLATED) as z:
            for f in files:
                z.write(f)
        out = [f"{name}-overview.png", f"{name}.zip"]
    else:
        out = files
    open("made.txt", "w").write("\n".join(out) + "\n")
    print(json.dumps({"saved": out, **info}, ensure_ascii=False))


def overview(ims, file, cols=3, cell=(620, 460), back="#e9eaed", pad=26):
    rows = math.ceil(len(ims) / cols)
    page = Image.new("RGB", (cols * (cell[0] + pad) + pad, rows * (cell[1] + pad) + pad), back)
    for k, im in enumerate(ims):
        im = im.convert("RGBA")
        im.thumbnail(cell, Image.LANCZOS)
        x, y = pad + (k % cols) * (cell[0] + pad), pad + (k // cols) * (cell[1] + pad)
        page.paste(im, (x + (cell[0] - im.width) // 2, y + (cell[1] - im.height) // 2), im)
    page.save(file)


# ---------------------------------------------------------------- drawing with outlines


class Page:
    def __init__(self, w, h, unit="", back=None, mood="modern", font=None):
        self.w, self.h, self.unit, self.body, self.job = w, h, unit, [], {"mood": mood, "font": font}
        if back:
            self.rect(0, 0, w, h, back)

    def rect(self, x, y, w, h, fill, r=0, o=1):
        self.body.append(f'<rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" rx="{r}" fill="{fill}" opacity="{o}"/>')

    def circle(self, x, y, r, fill, o=1):
        self.body.append(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{r:.2f}" fill="{fill}" opacity="{o}"/>')

    def text(self, t, x, y, size, color, align="left", room=None, i=0, o=1, valign="base"):
        """One line; x is the side it holds on to. Made smaller to stay within its room."""
        t = re.sub(r"\s+", " ", str(t or "")).strip()
        if not t:
            return 0
        f, _ = L.font_for(self.job, t, i)
        p = L.line(t, f)
        k = size / 1000
        l, top, r, b = L.box(p)
        if room and (r - l) * k > room:
            k = room / (r - l)
        dx = {"left": -l * k, "center": -(l + r) / 2 * k, "right": -r * k}[align]
        dy = -(top + b) / 2 * k if valign == "middle" else 0
        self.body.append(f'<path fill="{color}" opacity="{o}" fill-rule="evenodd" d="{L.d_of(L.moved(p, k, 0, 0, k, x + dx, y + dy))}"/>')
        return (r - l) * k

    def lines(self, t, x, y, size, color, align, room, lead=1.4, most=4, i=0):
        f, _ = L.font_for(self.job, str(t), i)
        out, cur = [], ""
        for w in re.sub(r"\s+", " ", str(t)).strip().split(" "):
            n = f"{cur} {w}".strip()
            if cur and L.size(L.line(n, f))[0] * size / 1000 > room:
                out.append(cur)
                cur = w
            else:
                cur = n
        out.append(cur)
        if len(out) > most and size > 8:
            return self.lines(t, x, y, size * 0.9, color, align, room, lead, most, i)
        for k, l in enumerate(out):
            self.text(l, x, y + k * size * lead, size, color, align, room, i)
        return len(out) * size * lead

    def art(self, svg, x, y, w, h, ax=0.5, ay=0.5, o=1):
        """A drawn logo inside a box."""
        m = re.search(r'viewBox="([-\d. ]+)"', svg)
        vx, vy, vw, vh = (float(v) for v in m[1].split())
        k = min(w / vw, h / vh)
        inner = re.sub(r"^.*?<svg[^>]*>|</svg>\s*$", "", svg, flags=re.S)
        self.body.append(f'<g opacity="{o}" transform="translate({x + (w - vw * k) * ax:.3f} {y + (h - vh * k) * ay:.3f}) scale({k:.6f}) translate({-vx} {-vy})">{inner}</g>')

    def image(self, im, x, y, w, h):
        import base64

        b = io.BytesIO()
        im.save(b, "PNG")
        self.body.append(f'<image x="{x}" y="{y}" width="{w}" height="{h}" preserveAspectRatio="none" href="data:image/png;base64,{base64.b64encode(b.getvalue()).decode()}"/>')

    def svg(self):
        return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {self.w} {self.h}" width="{self.w}{self.unit}" height="{self.h}{self.unit}">{"".join(self.body)}</svg>'

    def png(self, width, file=None):
        return L.png(self.svg(), width, file)

    def pdf(self, file):
        import cairosvg

        cairosvg.svg2pdf(bytestring=self.svg().encode(), write_to=file)


# ---------------------------------------------------------------- brand


def cmd_brand(a):
    j = load(a.job)
    n = a.name
    c = L.colours({"colors": j.get("colors")}, [])
    main, accent = c["main"], c["accent"]
    logo = j.get("logo") or {}
    if not logo.get("color"):
        stop("The brand has no logo yet: make_logo first.")
    colour, white, black = logo["color"], logo.get("white") or logo["color"], logo.get("black") or logo["color"]
    dark = logo.get("dark") or white
    who = {k: re.sub(r"\s+", " ", str(v)).strip() for k, v in (j.get("contact") or {}).items() if v}
    rtl = bool(RTL.search(" ".join([str(j.get("name") or ""), *who.values()])))
    side, S = ("right", 1) if rtl else ("left", 0)
    mood = j.get("mood") or "modern"
    files, seen = [], []
    os.makedirs(n, exist_ok=True)

    def put(p, name, width, pdf=False, show=True):
        f = f"{n}/{name}.png"
        im = p.png(width, f)
        files.append(f)
        if pdf:
            p.pdf(f"{n}/{name}.pdf")
            files.append(f"{n}/{name}.pdf")
        if show:
            seen.append(im)

    # Business card, both sides
    f = Page(90, 55, "mm", main, mood)
    f.art(dark if L.lum(main) < 0.4 else colour, 18, 11, 54, 33)
    put(f, "business-card-front", 1800, True)
    b = Page(90, 55, "mm", "#ffffff", mood)
    b.rect(0 if rtl else 86.5, 0, 3.5, 55, main)
    edge = 82 if rtl else 8
    b.art(colour, 10 if rtl else 58, 7, 22, 15, 0 if rtl else 1, 0)
    y = 16
    b.text(who.get("person") or j.get("name"), edge, y, 6.4, main, side, 46)
    if who.get("role") or j.get("line"):
        b.text(who.get("role") or j.get("line"), edge, y + 6, 3.4, accent, side, 46, 1)
    y = 35
    for k in ("phone", "email", "website", "address"):
        if who.get(k):
            b.text(who[k], edge, y, 3.1, "#333333", side, 72, 1)
            y += 5
    put(b, "business-card-back", 1800, True)

    # Letterhead: to print, and as a word file to write in
    p = Page(210, 297, "mm", "#ffffff", mood)
    p.art(colour, 130 if rtl else 20, 14, 60, 26, S, 0.5)
    p.rect(20, 46, 170, 0.5, accent)
    foot = "   ·   ".join(who[k] for k in ("phone", "email", "website", "address") if who.get(k))
    p.rect(0, 291, 210, 6, main)
    p.text(foot, 105, 285, 3.2, "#555555", "center", 170, 1)
    p.art(colour, 55, 110, 100, 90, o=0.05)
    put(p, "letterhead", 1240, True)
    try:
        from docx import Document
        from docx.enum.text import WD_ALIGN_PARAGRAPH
        from docx.shared import Mm, Pt, RGBColor

        d = Document()
        s = d.sections[0]
        s.page_width, s.page_height, s.left_margin, s.right_margin, s.top_margin, s.bottom_margin = Mm(210), Mm(297), Mm(20), Mm(20), Mm(50), Mm(28)
        q = s.header.paragraphs[0]
        q.alignment = WD_ALIGN_PARAGRAPH.RIGHT if rtl else WD_ALIGN_PARAGRAPH.LEFT
        t = io.BytesIO()
        L.png(colour, 1000).save(t, "PNG")
        t.seek(0)
        w, h = Image.open(t).size
        t.seek(0)
        q.add_run().add_picture(t, height=Mm(min(26, 60 * h / w)))
        q = s.footer.paragraphs[0]
        q.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = q.add_run(foot)
        r.font.size, r.font.color.rgb = Pt(9), RGBColor(0x55, 0x55, 0x55)
        d.add_paragraph()
        d.save(f"{n}/letterhead.docx")
        files.append(f"{n}/letterhead.docx")
    except ImportError:
        pass

    def cover(w, h, name, show):
        q = Page(w, h, "", main, mood)
        q.circle(w * (0.08 if rtl else 0.92), h * 0.1, h * 0.75, accent, 0.16)
        q.circle(w * (0.2 if rtl else 0.8), h * 1.15, h * 0.5, "#ffffff", 0.06)
        light = dark if L.lum(main) < 0.4 else colour
        words = j.get("slogan") or j.get("line")
        ink = "#ffffff" if L.lum(main) < 0.4 else "#111111"
        if words and not logo.get("has_line"):
            q.art(light, w * 0.08 if not rtl else w * 0.56, h * 0.18, w * 0.36, h * 0.64, S, 0.5)
            q.text(words, w * (0.5 if rtl else 0.5), h * 0.52, h * 0.11, ink, "right" if rtl else "left", w * 0.4, 1, valign="middle") if not rtl else q.text(words, w * 0.5, h * 0.52, h * 0.11, ink, "right", w * 0.4, 1, valign="middle")
        else:
            q.art(light, w * 0.25, h * 0.16, w * 0.5, h * 0.68)
        put(q, name, w, show=show)

    cover(1640, 624, "facebook-cover", True)
    cover(1500, 500, "x-cover", False)
    cover(1584, 396, "linkedin-cover", False)
    cover(2560, 1440, "youtube-banner", False)
    q = Page(1080, 1080, "", main, mood)
    q.art(dark if L.lum(main) < 0.4 else colour, 200, 200, 680, 680)
    put(q, "profile-picture", 1080)
    ink = "#ffffff" if L.lum(main) < 0.4 else "#111111"
    for w, h, name in ((1080, 1350, "post-template"), (1080, 1920, "story-template")):
        q = Page(w, h, "", "#ffffff", mood)
        q.rect(0, h - 170, w, 170, main)
        q.rect(60, 60, w - 120, h - 290, L.mix(main, "#ffffff", 0.93), 40)
        q.art(dark if L.lum(main) < 0.4 else colour, w - 60 - 300 if rtl else 60, h - 150, 300, 130, S, 0.5)
        q.text(who.get("phone") or who.get("website") or "", 60 if rtl else w - 60, h - 85, 40, ink, "left" if rtl else "right", 520, 1, valign="middle")
        q.rect(w - 60 - 220 if rtl else 60, 60, 220, 14, accent, 7)
        put(q, name, w)
    for tag, art in (("white", white), ("black", black)):
        L.png(art, 1600, f"{n}/watermark-{tag}.png")
        files.append(f"{n}/watermark-{tag}.png")
    # The guide: one page that says how to use it
    g = Page(1600, 1000, "", "#ffffff", mood)
    ar = rtl
    x0 = 1520 if ar else 80
    g.text(("دليل الهوية · " if ar else "Brand guide · ") + str(j.get("name")), x0, 100, 46, "#111111", side, 1300)
    g.rect(80, 140, 700, 420, "#f6f6f7", 24)
    g.art(colour, 160, 180, 540, 340)
    g.rect(820, 140, 700, 420, main, 24)
    g.art(dark if L.lum(main) < 0.4 else colour, 900, 180, 540, 340)
    for k, (v, t) in enumerate(((main, "اللون الأساسي" if ar else "Main"), (accent, "لون التمييز" if ar else "Accent"), (L.mix(main, "#ffffff", 0.9), "خلفية هادئة" if ar else "Soft background"), ("#111318", "داكن" if ar else "Dark"))):
        x = 80 + k * 365
        g.rect(x, 600, 345, 150, v, 20)
        g.text(t, x + 172, 800, 26, "#111111", "center", 330, 1)
        g.text(v.upper(), x + 172, 838, 24, "#666666", "center", 330, 1)
    g.text("اترك حول الشعار مسافة بعرض الرمز، ولا تغيّر ألوانه ولا تضعه على خلفية مزدحمة." if ar else "Keep clear space around the logo, don't change its colours, and don't put it on a busy picture.", x0, 920, 28, "#444444", side, 1430, 1)
    put(g, "brand-guide", 1600, True)
    for tag, art in (("logo-color", colour), ("logo-for-dark", dark), ("logo-black", black), ("logo-white", white)):
        open(f"{n}/{tag}.svg", "w", encoding="utf8").write(art)
        files.append(f"{n}/{tag}.svg")
    overview(seen, f"{n}-overview.png")
    finish(n, files, {"has": "business card (both sides), letterhead (pdf, word), covers for facebook, x, linkedin, youtube, profile picture, post and story frames, watermarks, brand guide, all logos", "colors": c, "missing": [k for k in ("phone", "email", "website", "address") if not who.get(k)]})


# ---------------------------------------------------------------- mockups

# Corners of the place for the design, in parts of the picture: left top, right top, right bottom, left bottom.
SCENES = {
    "mug": {"quad": [(0.30, 0.42), (0.685, 0.42), (0.685, 0.80), (0.30, 0.80)], "round": 0.03, "fill": 0.86},
    "shirt": {"quad": [(0.33, 0.24), (0.67, 0.24), (0.67, 0.62), (0.33, 0.62)], "fill": 0.9, "cloth": True},
    "bag": {"quad": [(0.268, 0.40), (0.711, 0.40), (0.711, 0.828), (0.262, 0.81)], "fill": 0.72},
    "phone": {"quad": [(0.331, 0.238), (0.703, 0.238), (0.703, 0.811), (0.331, 0.811)], "fill": 1, "cover": True, "mask": True},
    "shop": {"quad": [(0.2195, 0.242), (0.803, 0.242), (0.803, 0.382), (0.2195, 0.382)], "fill": 0.82, "glow": True},
    "cards": {"quad": [(0.1175, 0.349), (0.462, 0.349), (0.462, 0.648), (0.1175, 0.648)], "second": [(0.538, 0.349), (0.885, 0.349), (0.885, 0.648), (0.538, 0.648)], "fill": 0.72},
    "billboard": {"quad": [(0.155, 0.264), (0.80, 0.057), (0.829, 0.581), (0.126, 0.66)], "fill": 0.8, "cover": True, "ratio": 2.0},
}


def trim(im):
    """The design without empty space; a plain light background counts as empty."""
    im = im.convert("RGBA")
    a = np.array(im)
    if a[..., 3].min() < 250:
        on = a[..., 3] > 8
    else:
        rim = np.concatenate([a[:3, :, :3].reshape(-1, 3), a[-3:, :, :3].reshape(-1, 3)])
        b = np.median(rim, axis=0)
        if np.abs(rim - b).max() > 14:
            return im, False
        diff = np.abs(a[..., :3].astype(int) - b).max(axis=2)
        on = diff > 14
        if b.min() > 235:
            # White paper disappears on a white thing.
            k = np.clip(diff / 40, 0, 1)
            a = np.dstack([a[..., :3], (np.maximum(k, on) * 255).astype(np.uint8)])
            im = Image.fromarray(a)
        else:
            return im, False
    ys, xs = np.where(on)
    if not len(ys):
        return im, False
    return im.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)), True


def on_scene(kind, art, sheet, second=None):
    s = SCENES[kind]
    base = picture(sheet, "scene").convert("RGB")
    k = 1600 / max(base.size)
    base = base.resize((round(base.width * k), round(base.height * k)), Image.LANCZOS)
    B = np.array(base).astype(np.float32)
    H, W = B.shape[:2]
    out = B.copy()
    for quad, im in ((s["quad"], art), *(((s["second"], second or art),) if s.get("second") else ())):
        q = np.float32([(x * W, y * H) for x, y in quad])
        w = int(max(np.hypot(*(q[1] - q[0])), np.hypot(*(q[2] - q[3]))) * 1.6)
        h = int(max(np.hypot(*(q[3] - q[0])), np.hypot(*(q[2] - q[1]))) * 1.6)
        if s.get("ratio"):
            h = int(w / s["ratio"])
        body, loose = trim(im)
        page = Image.new("RGBA", (w, h), (255, 255, 255, 0))
        if loose or not s.get("cover") and body.width / body.height > 0 and kind in ("mug", "shirt", "bag", "shop"):
            f = s["fill"]
            r = min(w * f / body.width, h * f / body.height)
            b = body.resize((max(1, round(body.width * r)), max(1, round(body.height * r))), Image.LANCZOS)
            page.alpha_composite(b, ((w - b.width) // 2, (h - b.height) // 2))
        else:
            # A finished page fills the place.
            same = abs(body.width / body.height / (w / h) - 1) < 0.35
            b = ImageOps.fit(body, (w, h), Image.LANCZOS) if s.get("cover") or same else ImageOps.contain(body, (w, h), Image.LANCZOS)
            page.alpha_composite(b, ((w - b.width) // 2, (h - b.height) // 2))
        P = np.array(page).astype(np.float32)
        P[..., :3] *= P[..., 3:] / 255
        if s.get("round"):
            # Around a cylinder: narrower towards its sides, and bent like its rim.
            xx, yy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
            u = (xx / w - 0.5) * 2 * 0.9
            t = np.arcsin(np.clip(u, -1, 1)) / math.asin(0.9)
            bend = (1 - np.sqrt(np.maximum(0, 1 - u * u))) * s["round"] * H * 1.6 / (np.hypot(*(q[3] - q[0])) / h)
            P = cv2.remap(P, ((t / 2 + 0.5) * w).astype(np.float32), (yy + bend * 0.5).astype(np.float32), cv2.INTER_CUBIC, borderValue=0)
        if s.get("cloth"):
            g = cv2.GaussianBlur(cv2.cvtColor(np.array(base), cv2.COLOR_RGB2GRAY).astype(np.float32), (0, 0), 6)
        M = cv2.getPerspectiveTransform(np.float32([(0, 0), (w, 0), (w, h), (0, h)]), q)
        X = np.clip(cv2.warpPerspective(P, M, (W, H), flags=cv2.INTER_AREA), 0, 255)
        if s.get("cloth"):
            gx, gy = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=5) / 60, cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=5) / 60
            xx, yy = np.meshgrid(np.arange(W, dtype=np.float32), np.arange(H, dtype=np.float32))
            X = cv2.remap(X, xx + np.clip(gx, -5, 5), yy + np.clip(gy, -5, 5), cv2.INTER_LINEAR)
        a = X[..., 3:] / 255
        col = X[..., :3] / np.maximum(a, 1e-3)
        if s.get("mask"):
            light = (B.min(axis=2) > 205).astype(np.uint8)
            _, lab = cv2.connectedComponents(light)
            m = (lab == lab[int(q[:, 1].mean()), int(q[:, 0].mean())]).astype(np.uint8)
            m = cv2.GaussianBlur(cv2.dilate(m, np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), 0.8)
            a = a * m[..., None]
        # The light and shade of the thing stay on the print.
        inside = cv2.fillConvexPoly(np.zeros((H, W), np.uint8), q.astype(np.int32), 1) > 0
        lum = B.mean(axis=2)
        shade = lum / max(1, np.percentile(lum[inside], 85))
        shade = np.clip(cv2.GaussianBlur(shade, (0, 0), 0.8), 0.25, 1.06)[..., None]
        if s.get("glow"):
            shade = 0.35 + 0.65 * shade
        ink = np.clip(col * shade, 0, 255)
        out = out * (1 - a * 0.97) + ink * a * 0.97
    return Image.fromarray(np.clip(out + 0.5, 0, 255).astype(np.uint8))


def cmd_mockup(a):
    j = load(a.job)
    art = picture(j["image"], "design")
    second = picture(j["second"], "design") if j.get("second") else None
    want = [k for k in j.get("scenes") or ["mug", "shirt", "shop"] if k in SCENES] or ["mug", "shirt", "shop"]
    files, ims = [], []
    for k in dict.fromkeys(want):
        im = on_scene(k, art, f"mock-{k}.webp", second)
        f = f"{a.name}-{k}.jpg"
        im.save(f, quality=94)
        files.append(f)
        ims.append(im)
    overview(ims, "look.png", 2 if len(ims) > 1 else 1, (740, 740))
    open("made.txt", "w").write("\n".join(files) + "\n")
    print(json.dumps({"saved": files, "scenes": want, "there_are": list(SCENES)}))


# ---------------------------------------------------------------- a design somebody likes


def hexof(c):
    return "#" + "".join(f"{int(round(v)):02x}" for v in c)


def outline(m):
    """A shape as a smooth path in the picture's own pixels."""
    t = tempfile.mkdtemp()
    big = cv2.GaussianBlur(cv2.resize(m * 255, None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC), (0, 0), 2.4)
    Image.fromarray((255 - (big > 127).astype(np.uint8) * 255).astype(np.uint8)).convert("1").save(f"{t}/a.pbm")
    subprocess.run(["potrace", "-b", "svg", "--flat", "-t", "20", "-a", "1.0", "-O", "0.6", "-o", f"{t}/a.svg", f"{t}/a.pbm"], check=True)
    s = open(f"{t}/a.svg").read()
    d = re.findall(r'\sd="([^"]+)"', s, re.S)
    if not d:
        return ""
    p = L.both(*[L.svg_path(x) for x in d])
    return L.d_of(L.moved(p, 0.1 / 3, 0, 0, -0.1 / 3, 0, m.shape[0]))


def study(file):
    im = picture(file).convert("RGB")
    im.thumbnail((1400, 1400), Image.LANCZOS)
    A = np.array(im)
    H, W = A.shape[:2]
    lab = cv2.cvtColor(A, cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
    pick = lab[np.random.default_rng(1).choice(len(lab), min(30000, len(lab)), replace=False)]
    _, lb, ce = cv2.kmeans(pick, 7, None, (3, 30, 0.5), 3, cv2.KMEANS_PP_CENTERS)
    share = np.bincount(lb.ravel(), minlength=7) / len(lb)
    pal = []
    for i in np.argsort(-share):
        c = cv2.cvtColor(np.uint8([[ce[i]]]), cv2.COLOR_LAB2RGB)[0, 0]
        if all(np.linalg.norm(ce[i] - p[2]) > 16 for p in pal):
            pal.append((hexof(c), round(float(share[i]) * 100), ce[i]))
    # Words, with their place and size
    t = tempfile.mkdtemp()
    big = im.resize((W * 2, H * 2), Image.LANCZOS)
    big.save(f"{t}/a.png")
    rows = {}
    try:
        r = subprocess.run(["tesseract", f"{t}/a.png", "-", "-l", "ara+eng", "--psm", "11", "tsv"], capture_output=True, text=True, timeout=60).stdout
        for line in r.split("\n")[1:]:
            c = line.split("\t")
            if len(c) < 12 or not c[11].strip() or float(c[10]) < 45:
                continue
            key = (c[2], c[3], c[4])
            x, y, w, h = (int(v) / 2 for v in c[6:10])
            o = rows.setdefault(key, {"w": [], "b": [x, y, x + w, y + h]})
            o["w"].append(c[11])
            b = o["b"]
            o["b"] = [min(b[0], x), min(b[1], y), max(b[2], x + w), max(b[3], y + h)]
    except (FileNotFoundError, subprocess.TimeoutExpired):
        pass
    words = []
    for o in sorted(rows.values(), key=lambda o: o["b"][1]):
        x0, y0, x1, y1 = (int(v) for v in o["b"])
        part = A[max(0, y0):y1, max(0, x0):x1].reshape(-1, 3).astype(np.float32)
        if len(part) < 60 or y1 - y0 < 8:
            continue
        _, l2, c2 = cv2.kmeans(part, 2, None, (3, 15, 1), 2, cv2.KMEANS_PP_CENTERS)
        ink = c2[int(np.bincount(l2.ravel(), minlength=2).argmin())]
        mid = (x0 + x1) / 2 / W
        words.append({"text": " ".join(o["w"])[:80], "box": [round(x0 / W * 100, 1), round(y0 / H * 100, 1), round(x1 / W * 100, 1), round(y1 / H * 100, 1)], "size_percent_of_height": round((y1 - y0) / H * 100, 1), "color": hexof(ink), "align": "center" if abs(mid - 0.5) < 0.05 else "right" if mid > 0.5 else "left"})
    # Lines that begin at the same place belong to that side, whatever their middle is.
    for w in words:
        same = [o for o in words if o is not w and abs(o["box"][0] - w["box"][0]) < 1.5]
        ends = [o for o in words if o is not w and abs(o["box"][2] - w["box"][2]) < 1.5]
        if same and len(same) >= len(ends):
            w["align"] = "left"
        elif ends:
            w["align"] = "right"
    # Without the words: what is left are shapes (few even colours) or pictures (many).
    mask = np.zeros((H, W), np.uint8)
    for w in words:
        b = w["box"]
        e = max(3, int(w["size_percent_of_height"] * H / 100 * 0.35))
        mask[max(0, int(b[1] * H / 100) - e):int(b[3] * H / 100) + e, max(0, int(b[0] * W / 100) - e):int(b[2] * W / 100) + e] = 255
    B = cv2.inpaint(A, mask, 5, cv2.INPAINT_TELEA) if mask.any() else A
    S = cv2.medianBlur(B, 5)
    lb2 = cv2.cvtColor(S, cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
    dist = np.linalg.norm(lb2[:, None] - np.array([p[2] for p in pal])[None], axis=2)
    q = dist.argmin(axis=1).reshape(H, W).astype(np.uint8)
    err = cv2.blur((dist.min(axis=1).reshape(H, W) > 9).astype(np.float32), (35, 35))
    n, lab_, st, _ = cv2.connectedComponentsWithStats(cv2.morphologyEx((err > 0.3).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8)))
    pics, busy = [], np.zeros((H, W), bool)
    for k in range(1, n):
        x, y, w, h, area = st[k]
        if area > 0.04 * W * H:
            pics.append([round(x / W * 100, 1), round(y / H * 100, 1), round((x + w) / W * 100, 1), round((y + h) / H * 100, 1)])
            busy[y:y + h, x:x + w] = True
    rim = np.bincount(np.concatenate([q[0], q[-1], q[:, 0], q[:, -1]]), minlength=len(pal))
    ground = int(np.argmax(rim * 1.0 + np.bincount(q[~busy].ravel(), minlength=len(pal)) / max(1, W + H)))
    shapes = []
    for i, p in enumerate(pal):
        if i == ground:
            continue
        m = (q == i) & ~busy
        # Thin rims between two colours are no shapes of their own.
        core = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, np.ones((7, 7), np.uint8))
        n, lab_, st, _ = cv2.connectedComponentsWithStats(core)
        for k in range(1, n):
            x, y, w, h, area = st[k]
            if area < 0.0012 * W * H:
                continue
            one = cv2.dilate((lab_ == k).astype(np.uint8), np.ones((5, 5), np.uint8)) & cv2.dilate(m.astype(np.uint8), np.ones((3, 3), np.uint8))
            shapes.append({"color": p[0], "box": [round(x / W * 100, 1), round(y / H * 100, 1), round((x + w) / W * 100, 1), round((y + h) / H * 100, 1)], "area": int(area), "d": outline(one)})
    shapes = sorted(shapes, key=lambda s: -s["area"])[:24]
    d_ = {"ground": pal[ground][0]}
    return {"shape": [im.width, im.height], "palette": [{"color": p[0], "percent": p[1]} for p in pal], "ground": d_["ground"], "areas": shapes, "words": words[:16], "busy_places": pics[:4]}


def cmd_study(a):
    d = study(a.file)
    for i, w in enumerate(d["words"]):
        w["slot"] = i + 1
    json.dump(d, open("study.json", "w"), ensure_ascii=False)
    for s in d["areas"]:
        s.pop("d")
    print(json.dumps(d, ensure_ascii=False))


def cmd_like(a):
    """A new design with the colours and the order of the one they like, and none of its words or pictures."""
    j = load(a.job)
    d = load("study.json")
    W = 1080
    H = round(W * d["shape"][1] / d["shape"][0])
    pal = [p["color"] for p in d["palette"]]
    swap = {str(k).lower(): v for k, v in (j.get("recolor") or {}).items()}
    col = lambda c: swap.get(c.lower(), c)
    back = col(j.get("background") or d["ground"])
    texts = j.get("texts") or {}
    # Arabic reads from the right: the whole order is turned round with it.
    said = " ".join(str(t.get("text") if isinstance(t, dict) else t) for t in texts.values())
    turn = bool(RTL.search(said)) and not any(RTL.search(w["text"]) for w in d["words"])
    side = lambda b: [100 - b[2], b[1], 100 - b[0], b[3]] if turn else b
    px = lambda b: [b[0] * W / 100, b[1] * H / 100, (b[2] - b[0]) * W / 100, (b[3] - b[1]) * H / 100]
    k_ = W / d["shape"][0]
    layers = []
    for i, s in enumerate(d["areas"]):
        if not s["d"] or f"area{i + 1}" in (j.get("without") or []):
            continue
        p = L.svg_path(s["d"])
        p = L.moved(p, -k_ if turn else k_, 0, 0, k_, W if turn else 0, 0)
        x0, y0, x1, y1 = L.box(p)
        layers.append({"id": f"area{i + 1}", "type": "path", "d": L.d_of(p), "x": 0, "y": 0, "w": x1 - x0, "h": y1 - y0, "fill": col(s["color"]), "stroke": col(s["color"]), "strokeWidth": 0.8})
    spots = [side(b) for b in d["busy_places"]]
    if j.get("photo"):
        b = j.get("photo_box") or (max(spots, key=lambda b: (b[2] - b[0]) * (b[3] - b[1])) if spots else [10, 35, 90, 75])
        x, y, w, h = px(b)
        layers.append({"id": "photo", "type": "image", "file": j["photo"], "x": x, "y": y, "w": w, "h": h, "fit": "cover", "radius": j.get("radius") or 0})
    known = {str(w.get("slot", i + 1)): w for i, w in enumerate(d["words"])}
    if not texts:
        stop('Give "texts": {"1": "the new words for slot 1", …}.')
    for k, t in texts.items():
        w = known.get(str(k))
        extra = t if isinstance(t, dict) else {}
        t = str(extra.get("text") if extra else t).strip()
        if not t:
            continue
        box = extra.get("box") or (w and side(w["box"]))
        if not box:
            stop(f"There is no slot {k}. Give it a box: [left, top, right, bottom] in percent.")
        x, y, bw, bh = px(box)
        size = max(18, (w["size_percent_of_height"] if w else (box[3] - box[1]) * 0.8) * H / 100 / (0.95 if w and re.search("[gjpqy]", w["text"]) else 0.76))
        al = extra.get("align") or (w["align"] if w else "center")
        if turn and not extra.get("align"):
            al = {"left": "right", "right": "left"}.get(al, al)
        # Words on a button stay in its middle.
        for r in d["areas"]:
            b = side(r["box"])
            if b[2] - b[0] < 45 and b[3] - b[1] < 14 and b[0] <= box[0] + 1 and b[2] >= box[2] - 1 and b[1] <= box[1] + 1 and b[3] >= box[3] - 1:
                al = "center"
                x, bw = b[0] * W / 100, (b[2] - b[0]) * W / 100
                break
        # Room for longer words, within the page.
        grow = max(bw, min(W * 0.86, len(t) * size * 0.62))
        x = {"center": x + bw / 2 - grow / 2, "right": x + bw - grow, "left": x}[al]
        x = min(max(W * 0.05, x), W * 0.95 - grow) if grow < W * 0.9 else W * 0.05
        c = extra.get("color") or col(w["color"] if w else "#111111")
        font = extra.get("font") or (j.get("title_font") if size > H * 0.045 else j.get("body_font")) or ("Cairo Bold" if RTL.search(t) else "Montserrat Bold")
        layers.append({"id": f"text{k}", "type": "text", "text": t, "x": x, "y": y + bh / 2 - max(bh, size) * 0.95, "w": grow, "h": max(bh, size) * 1.9, "size": size, "font": font, "color": c, "align": al})
    if j.get("logo"):
        x, y, w, h = px(j.get("logo_box") or [70, 3, 95, 12])
        layers.append({"id": "logo", "type": "image", "file": j["logo"], "x": x, "y": y, "w": w, "h": h, "fit": "contain"})
    json.dump({"width": W, "height": H, "unit": "px", "background": back, "layers": layers, "adjust": j.get("adjust") or []}, open("in.json", "w"), ensure_ascii=False)
    print(json.dumps({"layers": [{"id": l["id"], **({"text": l["text"], "size": round(l["size"])} if l["type"] == "text" else {}), "box": [round(l[k]) for k in ("x", "y", "w", "h")]} for l in layers]}, ensure_ascii=False))


# ---------------------------------------------------------------- many photos


def tone(im, how, like=None):
    A = np.array(im.convert("RGB")).astype(np.float32)
    lab = cv2.cvtColor(A / 255, cv2.COLOR_RGB2LAB)
    if how in ("even", "warm", "clean"):
        # One light and one white for all, carefully: at most a small step for each photo.
        l = lab[..., 0]
        lo, mid, hi = np.percentile(l, (1, 50, 99))
        l = (l - lo) * min(1.18, 97 / max(30, hi - lo))
        g = np.clip(math.log(0.52) / math.log(np.clip(np.percentile(l, 50) / 100, 0.05, 0.95)), 0.75, 1.3)
        lab[..., 0] = 100 * np.power(np.clip(l / 100, 0, 1), g)
        soft = np.hypot(lab[..., 1], lab[..., 2]) < 14
        if soft.mean() > 0.03:
            for k in (1, 2):
                lab[..., k] -= np.clip(np.median(lab[..., k][soft]), -6, 6) * 0.7
        if how == "warm":
            lab[..., 1] += 2
            lab[..., 2] += 6
    if how == "match" and like is not None:
        ref = cv2.cvtColor(np.array(like.convert("RGB").resize((400, 400))).astype(np.float32) / 255, cv2.COLOR_RGB2LAB)
        for k in range(3):
            s = np.clip(ref[..., k].std() / max(1, lab[..., k].std()), 0.75, 1.3)
            lab[..., k] = (lab[..., k] - lab[..., k].mean()) * (1 + (s - 1) * 0.7) + lab[..., k].mean() * 0.3 + ref[..., k].mean() * 0.7
    if how == "bw":
        lab[..., 1:] = 0
    return Image.fromarray(np.clip(cv2.cvtColor(lab, cv2.COLOR_LAB2RGB) * 255 + 0.5, 0, 255).astype(np.uint8))


SIZES = {"square": (1080, 1080), "portrait": (1080, 1350), "story": (1080, 1920), "landscape": (1920, 1080)}


def subject(im):
    """Where the interesting part is, for cropping."""
    g = cv2.cvtColor(np.array(im.convert("RGB").resize((240, 240))), cv2.COLOR_RGB2LAB).astype(np.float32)
    e = sum(np.abs(g[..., k] - cv2.GaussianBlur(g[..., k], (0, 0), 24)) for k in range(3))
    e = cv2.GaussianBlur(e, (0, 0), 10)
    e = np.where(e > np.percentile(e, 80), e, 0)
    yy, xx = np.mgrid[0:240, 0:240]
    return float((e * xx).sum() / e.sum() / 240), float((e * yy).sum() / e.sum() / 240)


def stamp(im, marks, place, size, opacity):
    W, H = im.size
    w = max(24, round(min(W, H * 1.6) * size / 100))
    m = marks["white"]
    h = round(m.height * w / m.width)
    if h > H * 0.3:
        h = round(H * 0.3)
        w = round(m.width * h / m.height)
    g = round(min(W, H) * 0.035)
    x = {"l": g, "c": (W - w) // 2, "r": W - w - g}[place[1]]
    y = {"t": g, "m": (H - h) // 2, "b": H - h - g}[place[0]]
    under = np.array(im.convert("L").crop((x, y, x + w, y + h))).astype(np.float32)
    # White or black, whichever reads better there.
    mark = marks["black"] if under.mean() > 165 else marks["white"]
    mark = mark.resize((w, h), Image.LANCZOS)
    a = np.array(mark)[..., 3].astype(np.float32) / 255 * opacity
    ink = 0 if under.mean() > 165 else 255
    if under.std() > 38:
        glow = Image.fromarray((np.array(mark)[..., 3] * 0.55 * opacity).astype(np.uint8)).filter(ImageFilter.GaussianBlur(max(2, w // 60)))
        im.paste(Image.new("RGB", (w, h), "black" if ink else "white"), (x, y), glow)
    im.paste(Image.new("RGB", (w, h), (ink,) * 3), (x, y), Image.fromarray((a * 255).astype(np.uint8)))
    return im


def cmd_batch(a):
    j = load(a.job)
    src = [f for f in j.get("files") or [] if os.path.exists(f)]
    if j.get("zip"):
        os.makedirs("in", exist_ok=True)
        with zipfile.ZipFile(j["zip"]) as z:
            total = 0
            for i in z.infolist():
                b = os.path.basename(i.filename)
                if i.is_dir() or not re.search(r"\.(jpe?g|png|webp)$", b, re.I) or b.startswith((".", "_")):
                    continue
                total += i.file_size
                if len(src) >= 80 or total > 600_000_000:
                    break
                p = f"in/{len(src):03d}_{re.sub(r'[^-.a-zA-Z0-9_]+', '_', b)[-60:]}"
                open(p, "wb").write(z.read(i))
                src.append(p)
    if not src:
        stop("There are no photos (jpg, png, webp) to work on.")
    how = j.get("tone") if j.get("tone") in ("even", "warm", "clean", "bw", "match") else None
    like = picture(j["like"]) if how == "match" and j.get("like") else None
    marks = None
    w = j.get("watermark") or {}
    if w.get("file"):
        m = picture(w["file"], "watermark").convert("RGBA")
        A = np.array(m)
        if A[..., 3].min() > 200:
            m, ok = trim(m)
            A = np.array(m)
            if not ok:
                stop("The watermark needs a transparent or plain white background.")
        al = A[..., 3]
        ys, xs = np.where(al > 10)
        al = al[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        marks = {k: Image.fromarray(np.dstack([np.full(al.shape + (3,), v, np.uint8), al])) for k, v in (("white", 255), ("black", 0))}
    elif w.get("text"):
        p = Page(1000, 200, "", None, j.get("mood") or "modern")
        n = p.text(w["text"], 500, 100, 130, "#ffffff", "center", 980, valign="middle")
        im = p.png(2000)
        im = im.crop(im.getbbox())
        al = np.array(im)[..., 3]
        marks = {k: Image.fromarray(np.dstack([np.full(al.shape + (3,), v, np.uint8), al])) for k, v in (("white", 255), ("black", 0))}
    place = {"top-left": "tl", "top-right": "tr", "bottom-left": "bl", "bottom-right": "br", "center": "mc", "bottom": "bc", "top": "tc"}.get(w.get("place"), "br")
    sizes = [s for s in j.get("sizes") or [] if s in SIZES]
    os.makedirs(a.name, exist_ok=True)
    files, seen, bad = [], [], []
    for f in src:
        try:
            im = ImageOps.exif_transpose(Image.open(f))
            icc = im.info.get("icc_profile")
            im = im.convert("RGB")
        except Exception:
            bad.append(os.path.basename(f))
            continue
        if how:
            im = tone(im, how, like)
        base = re.sub(r"^\d{3}_", "", os.path.splitext(os.path.basename(f))[0])
        out = []
        if j.get("original", True) or not sizes:
            out.append(("", im.copy()))
        if sizes:
            cx, cy = subject(im)
            for s in sizes:
                out.append((f"-{s}", ImageOps.fit(im, SIZES[s], Image.LANCZOS, centering=(min(1, max(0, (cx - 0.5) * 1.5 + 0.5)), min(1, max(0, (cy - 0.5) * 1.5 + 0.5))))))
        for tag, o in out:
            if marks:
                o = stamp(o, marks, place, float(w.get("size") or 18), max(0.1, min(1, float(w.get("opacity") or 0.65))))
            p = f"{a.name}/{len(files) + 1:03d}-{base}{tag}.jpg"
            o.save(p, quality=95, subsampling=0, **({"icc_profile": icc} if icc and not how else {}))
            files.append(p)
            if len(seen) < 12:
                t = o.copy()
                t.thumbnail((620, 460))
                seen.append(t)
    if not files:
        stop("None of the photos could be opened.")
    overview(seen, f"{a.name}-overview.png", 3 if len(seen) > 2 else len(seen))
    finish(a.name, files, {"photos": len(src) - len(bad), "files": len(files), **({"not_opened": bad} if bad else {})})


# ---------------------------------------------------------------- product to ad


def shadow(alpha, w, h, k=1.0):
    """A soft shadow where the thing stands."""
    ys, xs = np.where(alpha > 128)
    s = np.zeros((h, w), np.float32)
    if not len(ys):
        return s
    foot = ys.max()
    band = alpha[max(0, foot - int((foot - ys.min()) * 0.08)):foot + 1].max(axis=0) > 128
    x = np.where(band)[0]
    c, r = (x.min() + x.max()) / 2, max(8, (x.max() - x.min()) / 2)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    s = np.exp(-(((xx - c) / (r * 1.05)) ** 2) ** 2) * np.exp(-((yy - foot) / (r * 0.10 + 4)) ** 2) * 0.55 * k
    return s + np.exp(-(((xx - c) / (r * 1.35)) ** 2)) * np.exp(-((yy - foot) / (r * 0.24 + 6)) ** 2) * 0.22 * k


def with_shadow(page, cut, box):
    """The cut-out on a page, standing on its shadow."""
    x, y, w, h = box
    k = min(w / cut.width, h / cut.height)
    c = cut.resize((max(1, round(cut.width * k)), max(1, round(cut.height * k))), Image.LANCZOS)
    px, py = round(x + (w - c.width) / 2), round(y + h - c.height)
    full = Image.new("L", page.size, 0)
    full.paste(c.getchannel("A"), (px, py))
    s = shadow(np.array(full), *page.size)
    P = np.array(page.convert("RGB")).astype(np.float32) * (1 - np.clip(s, 0, 0.8))[..., None]
    out = Image.fromarray(np.clip(P, 0, 255).astype(np.uint8)).convert("RGBA")
    out.alpha_composite(c, (px, py)) if px >= 0 and py >= 0 else out.paste(c, (px, py), c)
    return out


def cmd_product(a):
    j = load(a.job)
    P = helper("photo")
    im = picture(j["photo"], "photo")
    rgb = P.rgb_of(im)
    H, W = rgb.shape[:2]
    has = np.array(im.convert("RGBA"))[..., 3]
    if has.min() < 40 and (has > 200).mean() < 0.9:
        m = has.astype(np.float32) / 255
    else:
        b = P.box_px(j["box"], W, H) if j.get("box") else [int(W * 0.06), int(H * 0.06), int(W * 0.94), int(H * 0.94)]
        pts = [(float(p[0]) * W / 100, float(p[1]) * H / 100) for p in j.get("points") or []] or ([] if j.get("box") else [(W / 2, H / 2)])
        m, like = P.segment(rgb, b, pts, [])
        if m is None or not 0.01 < (m > 0.5).mean() < 0.93:
            stop('NOT SAVED: the product could not be told from its background. Give "box": [left, top, right, bottom] in percent, closely around it.')
    q = P.bbox(m, 0.5)
    piece, al = P.clean_edge(rgb, m, q)
    cut = Image.fromarray(np.dstack([piece, (np.clip(al, 0, 1) * 255).astype(np.uint8)]))
    # A little lighter if the photo was dark; the product's own colours stay.
    l = float(np.median(np.array(cut.convert("L"))[al > 0.6]))
    n = a.name
    c = L.colours({"colors": j.get("colors")}, [])
    main, accent = c["main"], c["accent"]
    ink = "#ffffff" if L.lum(main) < 0.4 else "#111111"
    words = {k: re.sub(r"\s+", " ", str(j.get(k) or "")).strip() for k in ("title", "line", "price", "old_price", "badge", "cta", "contact")}
    rtl = bool(RTL.search(words["title"] + words["line"] + words["cta"]))
    side = "right" if rtl else "left"
    files, seen = [], []
    os.makedirs(n, exist_ok=True)
    cut.save(f"{n}/product-transparent.png")
    files.append(f"{n}/product-transparent.png")
    page = Image.new("RGB", (2000, 2000), "#ffffff")
    clean = with_shadow(page, cut, (260, 200, 1480, 1560)).convert("RGB")
    clean.save(f"{n}/product-white.jpg", quality=95)
    files.append(f"{n}/product-white.jpg")
    seen.append(clean)
    logo = open(j["logo"], encoding="utf8").read() if j.get("logo") else None

    def back(w, h):
        g = np.linspace(0, 1, h)[:, None, None]
        top, low = np.array(L.rgb(L.mix(main, "#ffffff", 0.10)), float), np.array(L.rgb(L.mix(main, "#000000", 0.28)), float)
        A = np.broadcast_to(top * (1 - g) + low * g, (h, w, 3)).copy()
        yy, xx = np.mgrid[0:h, 0:w]
        d = np.exp(-(((xx - w / 2) / (w * 0.42)) ** 2 + ((yy - h * 0.55) / (h * 0.27)) ** 2))[..., None]
        return Image.fromarray(np.clip(A + (np.array(L.rgb(L.mix(accent, "#ffffff", 0.35))) - A) * d * 0.42, 0, 255).astype(np.uint8))

    def layout(w, h):
        """Places for one size: words on top, the product in the middle, price and call below."""
        u = w / 1080
        t = h * (0.10 if h > 1.6 * w else 0.055)
        return {"u": u, "title": t + 62 * u, "line": t + 145 * u, "box": (90 * u, t + 190 * u, w - 180 * u, h - (t + 190 * u) - 285 * u - (h * 0.06 if h > 1.6 * w else 0)), "low": h - 215 * u - (h * 0.06 if h > 1.6 * w else 0)}

    def over(w, h, part=("title", "price", "cta")):
        p, z = Page(w, h, "", None, j.get("mood") or "modern"), layout(w, h)
        u = z["u"]
        x = w - 80 * u if rtl else 80 * u
        if "title" in part:
            p.text(words["title"], x, z["title"], 82 * u, ink, side, w - (420 if logo else 160) * u)
            p.text(words["line"], x, z["line"], 40 * u, L.mix(ink, main, 0.18), side, w - 160 * u, 1)
            if logo:
                p.art(logo, 80 * u if rtl else w - 300 * u, z["title"] - 80 * u, 220 * u, 120 * u, 0 if rtl else 1, 0.5)
        if "price" in part and words["price"]:
            wd = max(330 * u, min(520 * u, (len(words["price"]) * 44 + 90) * u))
            px = w - 80 * u - wd if rtl else 80 * u
            p.rect(px, z["low"], wd, 130 * u, accent, 65 * u)
            p.text(words["price"], px + wd / 2, z["low"] + 65 * u, 66 * u, "#111111" if L.lum(accent) > 0.35 else "#ffffff", "center", wd - 50 * u, valign="middle")
            if words["old_price"]:
                ox = px + wd / 2
                n_ = p.text(words["old_price"], ox, z["low"] - 32 * u, 36 * u, ink, "center", wd, 1, 0.85)
                p.rect(ox - n_ / 2 - 8 * u, z["low"] - 46 * u, n_ + 16 * u, 4 * u, ink, 0, 0.85)
        if "cta" in part:
            cx = 80 * u if rtl else w - 80 * u
            al2 = "left" if rtl else "right"
            p.text(words["cta"], cx, z["low"] + 58 * u, 46 * u, ink, al2, w * 0.46)
            p.text(words["contact"], cx, z["low"] + 118 * u, 38 * u, ink, al2, w * 0.46, 1, 0.9)
            if words["badge"]:
                r = 105 * u
                bx, by = (80 * u + r if rtl else w - 80 * u - r), z["line"] + 60 * u + r
                p.circle(bx, by, r, accent)
                p.text(words["badge"], bx, by, 50 * u, "#111111" if L.lum(accent) > 0.35 else "#ffffff", "center", r * 1.65, valign="middle")
        return p.png(w)

    for w, h, tag in ((1080, 1080, "square"), (1080, 1350, "portrait"), (1080, 1920, "story")):
        im = with_shadow(back(w, h), cut, layout(w, h)["box"])
        im.alpha_composite(over(w, h))
        im = im.convert("RGB")
        im.save(f"{n}/ad-{tag}.jpg", quality=95)
        files.append(f"{n}/ad-{tag}.jpg")
        seen.append(im)
    video = None
    if j.get("video", True):
        w, h, fps, sec = 720, 1280, 24, 7
        B = np.array(back(w, h)).astype(np.float32)
        z = layout(w, h)
        parts = [np.array(over(w, h, (k,))).astype(np.float32) for k in ("title", "price", "cta")]
        bx, by, bw, bh = z["box"]
        k = min(bw / cut.width, bh / cut.height)
        full = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        cc = cut.resize((max(1, round(cut.width * k)), max(1, round(cut.height * k))), Image.LANCZOS)
        full.paste(cc, (round(bx + (bw - cc.width) / 2), round(by + bh - cc.height)))
        F = np.array(full).astype(np.float32)
        F[..., :3] *= F[..., 3:] / 255
        sh = shadow(np.array(full.getchannel("A")), w, h)
        foot = (w / 2, by + bh)
        video = f"{n}/ad-video.mp4"
        ff = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(fps), "-i", "-", "-c:v", "libx264", "-preset", "fast", "-crf", "19", "-pix_fmt", "yuv420p", "-movflags", "+faststart", video], stdin=subprocess.PIPE)
        ease = lambda t: 1 - (1 - min(1, max(0, t))) ** 3
        spring = lambda t: 1 if t >= 1 else 0 if t <= 0 else 1 - math.exp(-6 * t) * math.cos(9 * t)
        for i in range(fps * sec):
            t = i / fps
            f = B.copy()
            q1 = ease((t - 0.15) / 0.9)
            s = 0.82 + 0.18 * q1 + 0.05 * t / sec
            M = np.float32([[s, 0, foot[0] * (1 - s)], [0, s, foot[1] * (1 - s) + (1 - q1) * 160]])
            X = cv2.warpAffine(F, M, (w, h), flags=cv2.INTER_LINEAR)
            f *= (1 - np.clip(sh * q1, 0, 0.8))[..., None]
            f = f * (1 - X[..., 3:] / 255 * q1) + X[..., :3] * q1
            for p, start, kind in ((parts[0], 0.7, "slide"), (parts[1], 1.5, "pop"), (parts[2], 2.2, "slide")):
                e = (t - start) / 0.7
                if e <= 0:
                    continue
                if kind == "slide":
                    d = (1 - ease(e)) * 60 * (1 if rtl else -1)
                    M = np.float32([[1, 0, d], [0, 1, 0]])
                    v = ease(e)
                else:
                    g = max(0.01, spring(e))
                    cx, cy = (w - 190 if rtl else 190), z["low"] + 45
                    M = np.float32([[g, 0, cx * (1 - g)], [0, g, cy * (1 - g)]])
                    v = min(1, e * 4)
                o = cv2.warpAffine(p, M, (w, h), flags=cv2.INTER_LINEAR)
                al2 = o[..., 3:] / 255 * v
                f = f * (1 - al2) + o[..., :3] * al2
            # A shine that passes once
            if 3.4 < t < 4.4:
                xx = np.arange(w)[None, :] + np.arange(h)[:, None] * 0.35
                g = np.exp(-(((xx - (t - 3.4) * (w + h * 0.35) * 1.1) / 46) ** 2)) * 70
                f += g[..., None] * X[..., 3:] / 255
            ff.stdin.write(np.clip(f, 0, 255).astype(np.uint8).tobytes())
        ff.stdin.close()
        if ff.wait() != 0:
            video = None
        else:
            files.append(video)
    overview(seen, f"{n}-overview.png", 4, (480, 760))
    with zipfile.ZipFile(f"{n}.zip", "w", zipfile.ZIP_DEFLATED) as zf:
        for f in files:
            zf.write(f)
    import shutil

    out = [f"{n}-overview.png"]
    for f, t in ((f"{n}/ad-portrait.jpg", f"{n}-ad.jpg"), (video, f"{n}-video.mp4")):
        if f:
            shutil.copy(f, t)
            out.append(t)
    out.append(f"{n}.zip")
    open("made.txt", "w").write("\n".join(out) + "\n")
    print(json.dumps({"saved": out, "zip_has": "product on white, transparent cut-out, ads square, portrait and story, video", "product_box": P.pct(q, W, H), **({"note": "the photo is rather dark: better light would sell more"} if l < 55 else {})}, ensure_ascii=False))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    for k in ("brand", "mockup", "batch", "product", "like"):
        q = s.add_parser(k)
        q.add_argument("job")
        q.add_argument("--name", default=k)
    q = s.add_parser("study")
    q.add_argument("file")
    a = p.parse_args()
    {"brand": cmd_brand, "mockup": cmd_mockup, "study": cmd_study, "like": cmd_like, "batch": cmd_batch, "product": cmd_product}[a.cmd](a)


if __name__ == "__main__":
    main()
