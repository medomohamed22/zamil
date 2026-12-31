#!/usr/bin/env python3
"""make: new designs from one description, as layered psd, pdf, svg and png that all look the same.

  make build SPEC.json --name NAME [--formats psd,pdf,svg,png]     checks first, saves nothing when something is wrong
  make press FILE.pdf|svg|psd|png --size 90x50 [--bleed 3] [--marks] -o OUT.pdf      cmyk, bleed and trim for a print shop

SPEC: {"width": 90, "height": 50, "unit": "mm"|"px", "background": "#fff" | ["#111", "#333"], "layers": [bottom … top]}
  or {"template": "certificate", "style": 1, "fields": {...}, "colors": {"main": "#…", "accent": "#…", "background": "#…"}}
Layers: {"id", "type": "text"|"rect"|"ellipse"|"line"|"path"|"image", "x", "y", "w", "h", …} in the page's unit.
"""
import argparse, base64, io, json, os, re, subprocess, sys, warnings
from html import escape

warnings.filterwarnings("ignore")
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import numpy as np
from PIL import Image, ImageFont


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
fitz = design.fitz
RTL = re.compile(r"[\u0590-\u08ff\ufb50-\ufeff]")
MM = 96 / 25.4


def stop(msg):
    print(msg)
    sys.exit(1)


# ---------------------------------------------------------------- fonts

_meta = {}


def face(path):
    """(family, weight, italic, postscript name) the way every program knows the font."""
    if path not in _meta:
        from fontTools.ttLib import TTFont

        t = TTFont(path, lazy=True, fontNumber=0)
        n = t["name"]
        _meta[path] = (n.getDebugName(16) or n.getDebugName(1), int(t["OS/2"].usWeightClass), bool(t["OS/2"].fsSelection & 1), n.getDebugName(6))
    return _meta[path]


def pick_font(name, text, notes):
    want = str(name or ("Cairo" if RTL.search(text) else "Montserrat"))
    try:
        path = design.find_font(want)[0]
    except SystemExit:
        path = None
    if path is None or not design.covers(path, text):
        bold = re.search(r"bold|black|heavy", want.lower())
        kind = "Amiri" if re.search(r"serif|amiri|times|garamond|playfair|cinzel|cormorant|vibes|script|lora|allura|pinyon", want.lower()) else "Cairo"
        new = f"{kind if RTL.search(text) else 'Montserrat'}{' Bold' if bold else ''}"
        notes.append(f'"{want}" {"is not installed" if path is None else "has no letters for this text"}, so {new} is used for "{text[:24]}"')
        path = design.find_font(new)[0]
        if not design.covers(path, text):
            path = design.find_font("Noto Sans")[0]
    return path


PLAIN = ["-liga", "-clig", "-dlig"]
_joins = {}


def apart(text, path):
    """Marks (U+E000) where a font would melt two letters into one ("fi"): programs disagree about those, and such
    a letter can't be typed over in a pdf. The drawing program gets a separator there; the files switch it off."""
    f = ImageFont.truetype(path, 200, layout_engine=ImageFont.Layout.RAQM)
    out = ""
    for a, b in zip(text, text[1:] + " "):
        k = (path, a, b)
        if k not in _joins:
            _joins[k] = a.isalpha() and b.isalpha() and (a + b in ("fi", "fl", "ff", "fj", "ft", "fb", "fh", "fk", "Th") or abs(f.getlength(a + b) - f.getlength(a + b, features=PLAIN)) > 0.5)
        out += a + ("\ue000" if _joins[k] else "")
    return out


def measure(text, path, size, track):
    f = ImageFont.truetype(path, 200, layout_engine=ImageFont.Layout.RAQM)
    rtl = bool(RTL.search(text))
    k = size / 200
    kw = {"direction": "rtl"} if rtl else {"features": PLAIN}
    w = f.getlength(text or " ", **kw) * k + (0 if rtl else track * size * max(0, len(text) - 1))
    b = f.getbbox(text or " ", anchor="ls", **kw)
    return w, b[1] * k, b[3] * k  # width, top (negative), bottom of the ink


def breaks(text, path, size, track, room):
    out = []
    for par in str(text).replace("\r\n", "\n").split("\n"):
        line = ""
        for w in par.split(" "):
            t = f"{line} {w}" if line else w
            if line and measure(t, path, size, track)[0] > room:
                out.append(line)
                line = w
            else:
                line = t
        out.append(line)
    return out


def layout(l, u, notes, bad, least):
    """Break and size a text so it stays inside its box; u = css pixels per unit of the page."""
    text = str(l.get("text", "")).strip()
    if l.get("caps"):
        text = text.upper()
    path = pick_font(l.get("font"), text, notes)
    x, y, w, h = (float(l[k]) * u for k in "xywh")
    size0 = size = float(l["size"]) * (96 / 72 if u != 1 else 1)
    track = 0.0 if RTL.search(text) else float(l.get("tracking") or 0) / 1000
    lead = float(l.get("leading") or (1.45 if RTL.search(text) else 1.22))
    while True:
        lines = breaks(text, path, size, track, w)
        ms = [measure(t, path, size, track) for t in lines]
        top, bottom = ms[0][1], (len(lines) - 1) * size * lead + ms[-1][2]
        if max(m[0] for m in ms) <= w * 1.004 and bottom - top <= h * 1.02:
            break
        size *= 0.97
        if size < size0 * 0.4 or size < least:
            bad.append(f'{l["id"]}: "{text[:30]}" doesn\'t fit its box at a readable size. Make the box larger, or the text shorter.')
            break
    if size < size0 * 0.8:
        notes.append(f'{l["id"]}: the text was made {round(size / size0 * 100)}% as large to fit its box')
    al = l.get("align") or ("right" if RTL.search(text) else "left")
    va = l.get("valign") or "middle"
    tall = bottom - top
    y0 = (y if va == "top" else y + h - tall if va == "bottom" else y + (h - tall) / 2) - top
    out = []
    for i, (t, m) in enumerate(zip(lines, ms)):
        lx = x if al == "left" else x + w - m[0] if al == "right" else x + (w - m[0]) / 2
        out.append({"t": t, "x": lx, "y": y0 + i * size * lead, "w": m[0]})
    fam, wt, it, ps = face(path)
    ink = [min(o["x"] for o in out), y0 + top, max(o["x"] + o["w"] for o in out), y0 + bottom]
    return {"lines": out, "size": size, "track": track, "lead": size * lead, "path": path, "family": fam, "weight": wt, "italic": it, "ps": ps, "align": al, "ink": ink, "rtl": bool(RTL.search(text)), "text": "\n".join(lines), "box": [x, y, x + w, y + h]}


# ---------------------------------------------------------------- drawing


def colour(v, default="#222222"):
    v = str(v or default).strip()
    if v.lower() in ("none", "transparent"):
        return "none"
    if re.fullmatch(r"#?[0-9a-fA-F]{3}", v):
        v = "#" + "".join(c * 2 for c in v.lstrip("#"))
    if not re.fullmatch(r"#?[0-9a-fA-F]{6}", v):
        stop(f'"{v}" is not a colour. Write it like #1a2b3c.')
    return "#" + v.lstrip("#").lower()


def fill(v, gid, defs, angle=90, fade=False):
    if isinstance(v, list) and len(v) >= 2:
        a = np.radians(float(angle))
        dx, dy = float(np.cos(a)) / 2, float(np.sin(a)) / 2
        stops = "".join(f'<stop offset="{i / (len(v) - 1):.3f}" stop-color="{colour(c)}"{" stop-opacity=" + chr(34) + "0" + chr(34) if fade and i == 0 else ""}/>' for i, c in enumerate(v))
        defs.append(f'<linearGradient id="{gid}" x1="{0.5 - dx:.4f}" y1="{0.5 - dy:.4f}" x2="{0.5 + dx:.4f}" y2="{0.5 + dy:.4f}">{stops}</linearGradient>')
        return f"url(#{gid})"
    return colour(v[0] if isinstance(v, list) and v else v)


def picture(l):
    try:
        im = Image.open(l["file"])
        im.load()
    except Exception:
        stop(f'{l["id"]}: the picture can\'t be opened.')
    return im


def draw(l, u, defs, own=False):
    """One layer as svg (own: for our drawing program, which needs letters set apart to be placed one by one)."""
    t = l["type"]
    label = f'inkscape:label="{escape(str(l.get("name") or l["id"]))}"'
    op = f' opacity="{float(l["opacity"]):.3f}"' if l.get("opacity") not in (None, 1) else ""
    if t == "text":
        s = l["_"]
        # Right-to-left lines are placed by their middle: programs disagree about where such a line "starts".
        a = {"left": "start", "center": "middle", "right": "end"}[s["align"]] if not s["rtl"] else "middle"
        rows = ""
        for o in s["lines"]:
            x = o["x"] if a == "start" else o["x"] + o["w"] / 2 if a == "middle" else o["x"] + o["w"]
            # The drawing program needs these marks to put numbers in the right order; the finished svg goes without.
            # (And without the last one, the end of a line would join the start of the next.)
            words = f"\u202b{o['t']}\u202c" + ("\u200c" if o is not s["lines"][-1] else "") if s["rtl"] else apart(o["t"], s["path"])
            if own and s["track"] and "\ue000" in words:
                f = ImageFont.truetype(s["path"], 200, layout_engine=ImageFont.Layout.RAQM)
                k, at, xs = s["size"] / 200, o["x"], []
                for i, c in enumerate(o["t"]):
                    n = o["t"][i + 1] if i + 1 < len(o["t"]) else ""
                    xs.append(f"{at:.3f}")
                    at += (f.getlength(c + n, features=PLAIN) - (f.getlength(n, features=PLAIN) if n else 0)) * k + s["track"] * s["size"]
                rows += f'<tspan text-anchor="start" letter-spacing="0" x="{" ".join(xs)}" y="{o["y"]:.3f}">{escape(o["t"])}</tspan>'
                continue
            rows += f'<tspan x="{x:.3f}" y="{o["y"]:.3f}">{escape(words)}</tspan>'
        sp = f' letter-spacing="{s["track"] * s["size"]:.3f}"' if s["track"] else ""
        return f'<text id="{l["id"]}" {label}{op} xml:space="preserve" text-anchor="{a}"{" direction=" + chr(34) + "rtl" + chr(34) if s["rtl"] else ""} font-family="{escape(s["family"])}" font-weight="{s["weight"]}" font-style="{"italic" if s["italic"] else "normal"}" font-size="{s["size"]:.3f}"{sp}{"" if s["rtl"] else " style=" + chr(34) + "font-variant-ligatures:none" + chr(34)} fill="{colour(l.get("color"))}">{rows}</text>'
    x, y, w, h = (float(l.get(k, 0)) * u for k in "xywh")
    st = f' stroke="{colour(l["stroke"])}" stroke-width="{float(l.get("strokeWidth", 0.5)) * u:.3f}"' if l.get("stroke") else ""
    if t == "line":
        return f'<line id="{l["id"]}" {label}{op} x1="{x:.3f}" y1="{y:.3f}" x2="{x + w:.3f}" y2="{y + h:.3f}" stroke="{colour(l.get("color") or l.get("fill"))}" stroke-width="{float(l.get("strokeWidth", 0.4)) * u:.3f}"/>'
    f = fill(l.get("fill") if l.get("fill") is not None else ("none" if l.get("stroke") else l.get("color")), f'g_{l["id"]}', defs, l.get("angle", 90), bool(l.get("fade")))
    if t == "rect":
        r = float(l.get("radius", 0)) * u
        return f'<rect id="{l["id"]}" {label}{op} x="{x:.3f}" y="{y:.3f}" width="{w:.3f}" height="{h:.3f}" rx="{r:.3f}" fill="{f}"{st}/>'
    if t == "ellipse":
        return f'<ellipse id="{l["id"]}" {label}{op} cx="{x + w / 2:.3f}" cy="{y + h / 2:.3f}" rx="{w / 2:.3f}" ry="{h / 2:.3f}" fill="{f}"{st}/>'
    if t == "path":
        d = str(l.get("d", ""))
        if not re.fullmatch(r"[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+", d):
            stop(f'{l["id"]}: "d" must be an svg path.')
        return f'<path id="{l["id"]}" {label}{op} transform="translate({x:.3f} {y:.3f}) scale({u:.6f})" d="{d}" fill="{f}"' + (f' stroke="{colour(l["stroke"])}" stroke-width="{float(l.get("strokeWidth", 0.5)):.3f}"' if l.get("stroke") else "") + "/>"
    if t == "image":
        im = l["_im"]
        fitm = l.get("fit") or ("contain" if im.mode in ("RGBA", "LA", "P") else "cover")
        keep = im.convert("RGBA") if im.mode in ("RGBA", "LA", "P") else im.convert("RGB")
        if fitm == "cover":
            r, q = w / h, keep.width / keep.height
            cw, ch = (keep.height * r, keep.height) if q > r else (keep.width, keep.width / r)
            left, top = (keep.width - cw) / 2, (keep.height - ch) * float(l.get("focusY", 0.4))
            keep = keep.crop((round(left), round(top), round(left + cw), round(top + ch)))
        else:
            k = min(w / keep.width, h / keep.height)
            nw, nh = keep.width * k, keep.height * k
            x, y, w, h = x + (w - nw) / 2, y + (h - nh) / 2, nw, nh
        px = l["_dpi"] / 96
        if keep.width > w * px * 1.3:
            keep = keep.resize((max(1, round(w * px)), max(1, round(h * px))), Image.LANCZOS)
        l["_soft"] = keep.width / (w * px)
        b = io.BytesIO()
        keep.save(b, "PNG") if keep.mode == "RGBA" else keep.save(b, "JPEG", quality=94, subsampling=0)
        clip = ""
        if l.get("round") or l.get("radius"):
            r = min(w, h) / 2 if l.get("round") else float(l["radius"]) * u
            defs.append(f'<clipPath id="c_{l["id"]}"><rect x="{x:.3f}" y="{y:.3f}" width="{w:.3f}" height="{h:.3f}" rx="{r:.3f}"/></clipPath>')
            clip = f' clip-path="url(#c_{l["id"]})"'
        return f'<image id="{l["id"]}" {label}{op}{clip} x="{x:.3f}" y="{y:.3f}" width="{w:.3f}" height="{h:.3f}" preserveAspectRatio="none" xlink:href="data:image/{"png" if keep.mode == "RGBA" else "jpeg"};base64,{base64.b64encode(b.getvalue()).decode()}"/>'
    stop(f'{l["id"]}: there is no layer type "{t}". Use text, rect, ellipse, line, path or image.')


def page_svg(W, H, size, defs, body):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" '
        f'width="{size[0]}" height="{size[1]}" viewBox="0 0 {W:.3f} {H:.3f}"><defs>{"".join(defs)}</defs>{body}</svg>'
    )


def resvg(jobs, fonts):
    """Draw many svgs at once: [(svg text, width in pixels, file)]."""
    js = next(p for p in (os.path.join(HERE, "resvg.cjs"), os.path.join(HERE, ".resvg.cjs")) if os.path.exists(p))
    q = design.tmp(".json")
    json.dump({"fonts": sorted(fonts), "jobs": [{"svg": s.replace("\ue000", "\u200c"), "width": w, "out": o} for s, w, o in jobs]}, open(q, "w"))
    r = subprocess.run(["node", js, q], capture_output=True, text=True, timeout=150)
    if r.returncode:
        stop(f"Drawing failed: {(r.stderr or r.stdout)[-300:]}")


# ---------------------------------------------------------------- checks


def lum(c):
    c = np.asarray(c, float) / 255
    c = np.where(c <= 0.03928, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return float(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2])


def contrast(a, b):
    x, y = sorted((lum(a), lum(b)), reverse=True)
    return (x + 0.05) / (y + 0.05)


def white_rim(px):
    """How many pixels at each side (left, top, right, bottom) are a white hair around a design that goes on in colour."""
    out = []
    a = px[..., :3].astype(np.float32)
    for side in (a.transpose(1, 0, 2), a, a[:, ::-1].transpose(1, 0, 2), a[::-1]):
        n = max(4, int(len(side) * 0.012))
        ref = side[n + 2]
        k = 0
        for i in range(n):
            other = np.abs(side[i] - ref).max(axis=1) > 24
            # Most of what differs has gone white there.
            if other.mean() > 0.25 and side[i][other].min(axis=1).mean() > 225:
                k = i + 1
        out.append(k + 1 if k else 0)
    return out


def alike(a, b):
    """How different two pictures of the page are, forgiving the soft edges two programs draw differently."""
    b = b.resize(a.size, Image.LANCZOS)
    x, y = (np.asarray(i.convert("RGB").resize((a.width // 4, a.height // 4), Image.BOX), np.float32) for i in (a, b))
    d = np.abs(x - y).max(axis=2)
    return float((d > 40).mean()), float(d.mean())


def same_words(a, b, box, size, color=None):
    """Whether one text looks the same in two pictures of the page (box and size in their pixels)."""
    e = max(3, size * 0.25)
    q = [max(0, int(box[0] - e)), max(0, int(box[1] - e)), min(a.width, int(box[2] + e)), min(a.height, int(box[3] + e))]
    if q[2] - q[0] < 4 or q[3] - q[1] < 4:
        return 1.0
    g = []
    for im in (a, b):
        v = np.asarray(im.crop(q).convert("RGB"), np.float32)
        if color is not None:
            # Over a photo: only what has the colour of the letters counts, not the picture behind them.
            v = np.exp(-np.linalg.norm(v - np.array(color, np.float32), axis=2) / 45) * 255
        else:
            v = np.linalg.norm(v - np.median(v.reshape(-1, 3), axis=0), axis=2)
        g.append(design.cv2.GaussianBlur(v, (0, 0), max(0.6, size * 0.06)))
    pad = max(2, int(size * 0.12))
    if min(g[0].shape) <= 2 * pad + 2:
        return 1.0
    return float(design.cv2.matchTemplate(g[0], g[1][pad:-pad, pad:-pad], design.cv2.TM_CCOEFF_NORMED).max())


def words_same(texts, page, two, W, kind, bad):
    k = two.width / W
    one = page.resize(two.size, Image.LANCZOS)
    for l in texts:
        v = same_words(one, two, [c * k for c in l["_"]["ink"]], l["_"]["size"] * k)
        if os.environ.get("ZAMIL_DEBUG"):
            print(kind, l["id"], round(v, 3), file=sys.stderr)
        c = str(l.get("color") or "")
        if v < 0.95 and re.fullmatch(r"#[0-9a-fA-F]{6}", c):
            v = max(v, same_words(one, two, [q * k for q in l["_"]["ink"]], l["_"]["size"] * k, [int(c[i:i + 2], 16) for i in (1, 3, 5)]))
        if v < 0.95:
            bad.append(f'{l["id"]}: "{l["_"]["text"][:30]}" comes out differently in the {kind} (likeness {v:.2f}); try another font')


def build(spec, name, formats):
    notes, bad = [], []
    if spec.get("template"):
        spec = {**helper("templates").fill(spec), **({"adjust": spec["adjust"]} if spec.get("adjust") else {})}
    unit = spec.get("unit") or "mm"
    u = 1.0 if unit == "px" else MM
    try:
        w, h = float(spec["width"]), float(spec["height"])
    except Exception:
        stop('Give "width" and "height" of the page, with "unit": "mm" or "px".')
    if not (5 <= w <= 8000 and 5 <= h <= 8000) or (unit == "mm" and max(w, h) > 1300):
        stop("The page is too small or too large (at most 1300 mm or 8000 px).")
    W, H = w * u, h * u
    dpi = 96 if unit == "px" else 300 if max(w, h) <= 450 else 150
    px = dpi / 96
    layers = [dict(l) for l in spec.get("layers") or []]
    if not layers:
        stop('The design has no layers. Give "layers", or a "template" with "fields".')
    if len(layers) > 80:
        stop("At most 80 layers.")
    for i, l in enumerate(layers):
        l["id"] = re.sub(r"[^A-Za-z0-9_-]", "", str(l.get("id") or "")) or f'{l.get("type", "layer")}{i + 1}'
    by = {}
    for l in layers:
        while l["id"] in by:
            l["id"] += "x"
        by[l["id"]] = l
    for c in spec.get("adjust") or []:
        k = str(c.get("id"))
        if k not in by:
            stop(f'There is no layer "{k}". Layers: {", ".join(by)}')
        by[k].update({a: b for a, b in c.items() if a != "id"})
        if by[k].get("remove"):
            layers.remove(by[k])
    json.dump({k: v for k, v in {**spec, "layers": layers}.items() if k not in ("adjust", "template", "fields")}, open("spec.json", "w"), ensure_ascii=False)
    fonts = set()
    least = 6.5 if unit == "mm" else max(9.0, 0.011 * min(W, H))
    for l in layers:
        if l.get("type") not in ("text", "rect", "ellipse", "line", "path", "image"):
            stop(f'{l["id"]}: "type" must be text, rect, ellipse, line, path or image.')
        need = "xywh" if l["type"] in ("text", "rect", "ellipse", "image") else "xy"
        for k in need:
            try:
                l[k] = float(l[k])
            except Exception:
                stop(f'{l["id"]}: "{k}" is missing (a number in {unit}).')
        if l["type"] == "text":
            if not str(l.get("text", "")).strip():
                stop(f'{l["id"]}: it has no text. Remove the layer or give it words.')
            if not l.get("size"):
                l["size"] = max(6.0, l["h"] * u * 0.7 * (72 / 96 if u != 1 else 1))
            if l.get("below") in by and "_" in by[l["below"]]:
                was = l["y"]
                l["y"] = by[l["below"]]["_"]["ink"][3] / u + float(l.get("gap") or 0)
                l["_shift"] = l["y"] - was
        if l.get("with") in by and "_shift" in by[l["with"]]:
            l["y"] += by[l["with"]]["_shift"]
        if l["type"] == "text":
            l["_"] = layout(l, u, notes, bad, least)
            fonts.add(l["_"]["path"])
        if l["type"] == "image":
            l["_im"], l["_dpi"] = picture(l), dpi
    defs0 = []
    bgv = spec.get("background") or "#ffffff"
    back = f'<rect id="background" inkscape:label="Background" x="0" y="0" width="{W:.3f}" height="{H:.3f}" fill="{fill(bgv, "g_back", defs0, spec.get("backgroundAngle", 90))}"/>'
    parts = [("background", "Background", defs0, back)]
    for l in layers:
        d = []
        parts.append((l["id"], str(l.get("name") or l["id"]), d, draw(l, u, d)))
        if l["type"] == "image" and l["_soft"] < 0.55:
            notes.append(f'{l["id"]}: the picture is small for this size and may look soft in print')
    size = (f"{w:g}px", f"{h:g}px") if unit == "px" else (f"{w:g}mm", f"{h:g}mm")
    pw = max(1, round(W * px))
    os.makedirs("parts", exist_ok=True)
    jobs = [(page_svg(W, H, size, d, draw(by[p], u, [], True) if p in by and by[p]["type"] == "text" else b), pw, f"parts/{i}.png") for i, (p, _, d, b) in enumerate(parts)]
    resvg(jobs, fonts)
    pics = [Image.open(f"parts/{i}.png").convert("RGBA") for i in range(len(parts))]
    page = Image.new("RGBA", pics[0].size, (255, 255, 255, 255))
    under = {}
    for (pid, _, _, _), im in zip(parts, pics):
        l = by.get(pid)
        if l and l["type"] == "text":
            under[pid] = page.convert("RGB")
        page.alpha_composite(im)
    page = page.convert("RGB")
    # what a designer would see at a glance
    safe = 0.03 * min(W, H)
    texts = [l for l in layers if l["type"] == "text"]
    for l in texts:
        q = l["_"]["ink"]
        if q[0] < safe or q[1] < safe or q[2] > W - safe or q[3] > H - safe:
            bad.append(f'{l["id"]}: "{l["_"]["text"][:30]}" is too close to the edge of the page (keep {safe / u:.1f} {unit} free)')
        m = np.asarray(pics[[p[0] for p in parts].index(l["id"])])[..., 3] > 200
        if not m.any():
            bad.append(f'{l["id"]}: nothing of this text can be seen')
            continue
        behind = np.asarray(under[l["id"]])[m]
        mine = tuple(int(colour(l.get("color"))[i:i + 2], 16) for i in (1, 3, 5))
        c = min(contrast(mine, np.percentile(behind, p, axis=0)) for p in (15, 50, 85))
        big = l["_"]["size"] * 72 / 96 >= 18 if unit == "mm" else l["_"]["size"] >= 0.03 * min(W, H)
        if c < (2.0 if l.get("decor") else 2.8 if big else 4.0):
            bad.append(f'{l["id"]}: "{l["_"]["text"][:30]}" is hard to read on what is behind it (contrast {c:.1f}). Change its colour, or put a plain shape behind it.')
        top = np.asarray(page)[m]
        if float((np.abs(top.astype(int) - np.array(mine)).max(axis=1) < 60).mean()) < 0.8 and l.get("opacity") in (None, 1):
            bad.append(f'{l["id"]}: "{l["_"]["text"][:30]}" is covered by a layer above it')
    for i, a in enumerate(texts):
        for b in texts[i + 1:]:
            p, q = a["_"]["ink"], b["_"]["ink"]
            ox, oy = min(p[2], q[2]) - max(p[0], q[0]), min(p[3], q[3]) - max(p[1], q[1])
            if ox > 1 and oy > 0.12 * min(p[3] - p[1], q[3] - q[1]):
                bad.append(f'{a["id"]} and {b["id"]} overlap ("{a["_"]["text"][:20]}" / "{b["_"]["text"][:20]}")')
    small = page.copy()
    small.thumbnail((1500, 1500))
    small.save("full.png")
    listing = [f'{l["id"]} = {l["type"]}' + (f' "{l["_"]["text"][:50]}"' if l["type"] == "text" else "") + f' at {l["x"]:g},{l["y"]:g}' + (f' size {l["w"]:g}×{l["h"]:g}' if "w" in l and "h" in l else "") for l in layers]
    if bad:
        print(json.dumps({"NOT SAVED": bad[:12], **({"notes": notes} if notes else {}), "layers": listing, "look_at": ["full.png"]}, ensure_ascii=False))
        sys.exit(1)
    defs = [x for p in parts for x in p[2]]
    svg = page_svg(W, H, size, defs, "".join(p[3] for p in parts)).replace("\u202b", "").replace("\u202c", "").replace("\ue000", "")
    files, seen = [], []
    page.save(f"{name}.png", dpi=(dpi, dpi))
    if "png" in formats:
        files.append(f"{name}.png")
    open("master.svg", "w").write(svg)
    if "svg" in formats:
        open(f"{name}.svg", "w").write(svg)
        files.append(f"{name}.svg")
        cw = max(1400, min(page.width, 2400))
        design.run("inkscape", f"{name}.svg", "--export-type=png", "--export-filename=check-svg.png", "-w", str(cw))
        two = Image.open("check-svg.png").convert("RGB")
        far, mean = alike(page.resize(two.size, Image.LANCZOS), two)
        words_same(texts, page, two, W, "svg", bad)
        if far > 0.02:
            bad.append(f"the svg looks different in a second program ({far * 100:.1f}% of the page)")
        seen.append("svg")
    if "pdf" in formats:
        ar = [l["id"] for l in texts if l["_"]["rtl"]]
        out = f"{name}.pdf"
        acts = (f"select-by-id:{','.join(ar)};object-to-path;" if ar else "") + f"export-filename:{out};export-type:pdf;export-do"
        design.run("inkscape", "master.svg", f"--actions={acts}")
        d = fitz.open(out)
        z = max(1400, min(page.width, 2400)) / d[0].rect.width
        p = d[0].get_pixmap(matrix=fitz.Matrix(z, z), alpha=False)
        Image.frombytes("RGB", (p.width, p.height), p.samples).save("check-pdf.png")
        far, mean = alike(page.resize((p.width, p.height), Image.LANCZOS), Image.open("check-pdf.png"))
        words_same(texts, page, Image.open("check-pdf.png").convert("RGB"), W, "pdf", bad)
        if far > 0.02:
            bad.append(f"the pdf looks different in a second program ({far * 100:.1f}% of the page)")
        if len(d) != 1 or (unit == "mm" and abs(d[0].rect.width * 25.4 / 72 - w) > 0.6):
            bad.append("the pdf doesn't have the right size")
        flat = lambda t: re.sub(r"[^a-z0-9]", "", t.lower())
        have = flat(d[0].get_text())
        for l in texts:
            if not l["_"]["rtl"] and flat(l["_"]["text"]) not in have and flat(l["_"]["text"]):
                notes.append(f'{l["id"]}: this text can be seen in the pdf but not typed over')
        if any(not d.extract_font(f[0])[3] for f in d[0].get_fonts(full=True)):
            bad.append("a font isn't inside the pdf")
        if ar:
            notes.append("in the pdf arabic words are shapes, so they look right in every program; to type over them use the svg or psd")
        files.append(out)
        seen.append("pdf")
    if "psd" in formats:
        rows = []
        for (pid, label, _, _), im, i in zip(parts, pics, range(len(parts))):
            b = im.getbbox()
            if not b:
                continue
            im.crop(b).save(f"parts/c{i}.png")
            l = by.get(pid)
            r = {"name": (l["_"]["text"].replace("\n", " ")[:60] if l and l["type"] == "text" else label), "png": os.path.abspath(f"parts/c{i}.png"), "left": b[0], "top": b[1]}
            if l and l["type"] == "text":
                s = l["_"]
                ax = {"left": s["box"][0], "right": s["box"][2], "center": (s["box"][0] + s["box"][2]) / 2}[s["align"]]
                c = colour(l.get("color"))
                r["text"] = {"text": s["text"], "x": ax * px, "y": s["lines"][0]["y"] * px, "font": s["ps"], "size": s["size"] * px, "leading": s["lead"] * px, "tracking": round(s["track"] * 1000), "align": s["align"], "rtl": s["rtl"],
                             "color": {"r": int(c[1:3], 16), "g": int(c[3:5], 16), "b": int(c[5:7], 16)}}
            rows.append(r)
        json.dump({"width": page.width, "height": page.height, "dpi": dpi, "composite": os.path.abspath(f"{name}.png"), "layers": rows}, open("psd.json", "w"), ensure_ascii=False)
        js = next(p for p in (os.path.join(HERE, "psd.cjs"), os.path.join(HERE, ".psd.cjs")) if os.path.exists(p))
        r = subprocess.run(["node", js, "make", "psd.json", f"{name}.psd"], capture_output=True, text=True, timeout=150)
        if r.returncode:
            bad.append(f"the psd couldn't be written: {r.stderr[-160:]}")
        else:
            P = helper("psd")
            f = P.PSDImage.open(f"{name}.psd")
            all_ = P.leaves(f)
            if len(all_) != len(rows):
                bad.append("the psd has lost layers")
            words = [P.Words(l).text.replace("\r", "\n") for _, _, l in all_ if l.kind == "type"]
            for l in texts:
                if l["_"]["text"] not in words:
                    bad.append(f'{l["id"]}: its words aren\'t in the psd')
            far, _ = alike(page, P.to_rgb(f, P.render(f, [0, 0, page.width, page.height])))
            if far > 0.01:
                bad.append(f"the psd's layers don't add up to the same picture ({far * 100:.1f}% of the page)")
            files.append(f"{name}.psd")
            seen.append("psd")
    if bad:
        print(json.dumps({"NOT SAVED": bad[:12], "layers": listing, "look_at": ["full.png"]}, ensure_ascii=False))
        sys.exit(1)
    open("made.txt", "w").write("\n".join(files) + "\n")
    print(json.dumps({"saved": files, "page": f"{w:g}×{h:g} {unit}, {page.width}×{page.height} pixels", "layers": listing, **({"notes": notes} if notes else {}),
                      "check": f"all texts fit, can be read and don't overlap; {', '.join(seen) or 'png'} opened again in a second program and look the same", "look_at": ["full.png"]}, ensure_ascii=False))


# ---------------------------------------------------------------- for the print shop


def greys(doc):
    """Pure black and grey text prints with black ink only, not as a mix of four colours."""
    pat = re.compile(rb"(?<![\d.])(\d*\.?\d+)\s+(\d*\.?\d+)\s+(\d*\.?\d+)\s+(rg|RG)\b")

    def swap(m):
        a, b, c = (float(m[i]) for i in (1, 2, 3))
        return b"%.4f %s" % (a, b"g" if m[4] == b"rg" else b"G") if max(a, b, c) - min(a, b, c) < 0.012 and a < 0.75 else m[0]

    for x in range(1, doc.xref_length()):
        try:
            if not doc.xref_is_stream(x):
                continue
            o = doc.xref_object(x, compressed=True)
            if "/Image" in o or "/FontFile" in o or "/Length1" in o or "/ICCBased" in o:
                continue
            s = doc.xref_stream(x)
            if s and (b" rg" in s or b" RG" in s):
                n = pat.sub(swap, s)
                if n != s:
                    doc.update_stream(x, n)
        except Exception:
            continue


def cmd_press(a):
    m = re.fullmatch(r"([\d.]+)x([\d.]+)", a.size.lower().replace("×", "x"))
    mm = (float(m[1]), float(m[2])) if m else design.SIZES.get(a.size.upper())
    if not mm:
        stop("--size: WIDTHxHEIGHT in mm (90x50), or A3, A4, A5, Letter")
    kind, thing, px = design.load(design.resolve(a.file))
    # A thin white rim left by the program that drew the page would show as a line at the cut.
    rim = white_rim(px)
    px = px[rim[1]:px.shape[0] - rim[3], rim[0]:px.shape[1] - rim[2]]
    H0, W0 = px.shape[0] + rim[1] + rim[3], px.shape[1] + rim[0] + rim[2]
    h, w = px.shape[:2]
    if not m and w < h:
        mm = mm[::-1]
    if (mm[0] > mm[1]) != (w > h) and abs(w / h - 1) > 0.05 and abs(mm[0] / mm[1] - 1) > 0.05:
        mm = mm[::-1]
    bl = a.bleed
    P = 72 / 25.4
    off = (bl + (7 if a.marks else 0)) * P
    tw, th, b = mm[0] * P, mm[1] * P, bl * P
    d = fitz.open()
    pg = d.new_page(width=tw + 2 * off, height=th + 2 * off)
    full = fitz.Rect(off - b, off - b, off + tw + b, off + th + b)
    ratio = (w / h) / (mm[0] / mm[1])
    if not 0.8 < ratio < 1.25:
        stop(f"This design is {w / h:.2f}:1 and the paper {mm[0] / mm[1]:.2f}:1: it would lose a large part or get white edges. Choose a size with the same proportions.")
    trim = fitz.Rect(off, off, off + tw, off + th)
    k = max(tw / w, th / h)
    r = fitz.Rect(0, 0, w * k, h * k)
    r += (trim.x0 - (r.width - tw) / 2, trim.y0 - (r.height - th) / 2) * 2
    # The bleed is the design's own edge, mirrored outwards: nothing gets cut off and no white line can show.
    e = int(np.ceil(b / k)) + 2
    # The outermost pixels of a drawn page are half white; the ones next to them are its real edge.
    edge = px.copy()
    edge[:3], edge[-3:] = edge[3:4], edge[-4:-3]
    edge[:, :3], edge[:, -3:] = edge[:, 3:4], edge[:, -4:-3]
    wide = design.cv2.copyMakeBorder(edge, e, e, e, e, design.cv2.BORDER_REFLECT)
    f = design.tmp(".png")
    Image.fromarray(wide).save(f)
    pg.insert_image(r + (-e * k, -e * k, e * k, e * k), filename=f)
    res = None
    if kind == "raster":
        res = w / (r.width / 72)
    else:
        greys(thing)
        # A hair inside its own edge, where the picture below goes on in the same colours: no seam at the cut.
        q0 = thing[0].rect
        sx, sy = q0.width / W0, q0.height / H0
        q0 = fitz.Rect(q0.x0 + rim[0] * sx, q0.y0 + rim[1] * sy, q0.x1 - rim[2] * sx, q0.y1 - rim[3] * sy)
        i = 0.6 / k * sx
        pg.show_pdf_page(r + (0.6, 0.6, -0.6, -0.6), thing, 0, clip=q0 + (i, i, -i, -i), keep_proportion=False)
    # nothing outside the bleed
    for q in (fitz.Rect(0, 0, pg.rect.width, full.y0), fitz.Rect(0, full.y1, pg.rect.width, pg.rect.height), fitz.Rect(0, 0, full.x0, pg.rect.height), fitz.Rect(full.x1, 0, pg.rect.width, pg.rect.height)):
        if q.width > 0.01 and q.height > 0.01:
            pg.draw_rect(q, color=None, fill=(1,), width=0)
    if a.marks:
        for x in (off, off + tw):
            for y0, y1 in ((0.5 * P, off - b - 1), (off + th + b + 1, pg.rect.height - 0.5 * P)):
                pg.draw_line((x, y0), (x, y1), color=(0,), width=0.3)
        for y in (off, off + th):
            for x0, x1 in ((0.5 * P, off - b - 1), (off + tw + b + 1, pg.rect.width - 0.5 * P)):
                pg.draw_line((x0, y), (x1, y), color=(0,), width=0.3)
    one, two = design.tmp(".pdf"), design.tmp(".pdf")
    d.save(one)
    design.run("gs", "-q", "-dNOPAUSE", "-dBATCH", "-dSAFER", "-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.6", "-sColorConversionStrategy=CMYK", "-dProcessColorModel=/DeviceCMYK", "-dEmbedAllFonts=true", "-dSubsetFonts=true",
               "-dAutoFilterColorImages=false", "-dColorImageFilter=/FlateEncode", "-dDownsampleColorImages=false", "-dDownsampleGrayImages=false", "-dAutoRotatePages=/None", f"-sOutputFile={two}", one)
    e = fitz.open(two)
    p = e[0]
    H = p.rect.height
    box = lambda q: "[%.3f %.3f %.3f %.3f]" % (q.x0, H - q.y1, q.x1, H - q.y0)
    e.xref_set_key(p.xref, "TrimBox", box(fitz.Rect(off, off, off + tw, off + th)))
    e.xref_set_key(p.xref, "BleedBox", box(full))
    e.save(a.out, garbage=3, deflate=True)
    # open it again and look
    c = fitz.open(a.out)
    bad = []
    rgb = [x for x in range(1, c.xref_length()) if "/DeviceRGB" in (c.xref_object(x, compressed=True) or "")]
    for x in range(1, c.xref_length()):
        try:
            if c.xref_is_stream(x) and "/Image" not in c.xref_object(x) and re.search(rb"(?<![\d.])\d*\.?\d+ \d*\.?\d+ \d*\.?\d+ rg\b", c.xref_stream(x) or b""):
                rgb.append(x)
        except Exception:
            continue
    if rgb:
        bad.append("some colours are still rgb")
    if any(not c.extract_font(f[0])[3] for f in c[0].get_fonts(full=True)):
        bad.append("a font isn't inside the file")
    sep = subprocess.run(["gs", "-q", "-dNOPAUSE", "-dBATCH", "-dSAFER", "-sDEVICE=png16m", "-dTextAlphaBits=4", "-dGraphicsAlphaBits=4", "-r150", "-sOutputFile=press.png", a.out], capture_output=True, text=True, timeout=120)
    if sep.returncode:
        bad.append("a second program can't open the file")
    else:
        im = Image.open("press.png").convert("RGB")
        s = 150 / 72
        o = Image.fromarray(px)
        cut = im.crop(tuple(round(v * s) for v in (trim.x0, trim.y0, trim.x1, trim.y1)))
        q = [(trim.x0 - r.x0) / r.width * w, (trim.y0 - r.y0) / r.height * h, (trim.x1 - r.x0) / r.width * w, (trim.y1 - r.y0) / r.height * h]
        far, mean = alike(cut, o.crop(tuple(round(v) for v in q)))
        if far > 0.25:
            bad.append("the result looks different from the design")
        im.thumbnail((1500, 1500))
        im.save("full.png")
    if bad:
        print(json.dumps({"NOT SAVED": bad}, ensure_ascii=False))
        if os.path.exists(a.out):
            os.replace(a.out, a.out + ".bad")
        sys.exit(1)
    lost = max(0.0, 1 - (tw * th) / (r.width * r.height))
    notes = []
    if res and res < 200:
        notes.append(f"the picture has only {round(res)} dots per inch at this size; 300 is best. Use the original vector file or a larger picture")
    if lost > 0.12:
        notes.append(f"{round(lost * 100)}% of the design falls outside the cut; look whether anything important is near the edge")
    open("made.txt", "w").write(a.out + "\n")
    print(json.dumps({"saved": [a.out], "trim_mm": list(mm), "bleed_mm": bl, "colours": "CMYK", "marks": a.marks, **({"notes": notes} if notes else {}),
                      "check": "cmyk only, fonts inside, trim and bleed set, opened again in a second program", "look_at": ["full.png"]}, ensure_ascii=False))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    q = s.add_parser("build")
    q.add_argument("spec")
    q.add_argument("--name", default="design")
    q.add_argument("--formats", default="psd,pdf,png")
    q = s.add_parser("press")
    q.add_argument("file")
    q.add_argument("--size", required=True)
    q.add_argument("--bleed", type=float, default=3)
    q.add_argument("--marks", action="store_true")
    q.add_argument("-o", "--out", required=True)
    a = p.parse_args()
    if a.cmd == "press":
        return cmd_press(a)
    build(json.load(open(a.spec)), a.name, [f.strip() for f in a.formats.split(",") if f.strip()])


if __name__ == "__main__":
    main()
