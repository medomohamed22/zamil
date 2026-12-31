#!/usr/bin/env python3
"""psd: change photoshop files layer by layer; everything that isn't asked for keeps its own bytes.

  psd info FILE.psd                  every layer, numbered, and preview.png with the same numbers
  psd edit FILE.psd --ops OPS.json --name NAME [--paper A4]
  psd flat FILE.psd -o OUT.png        the whole page as one picture
  psd check FILE.psd                 opens the file with a second, independent program

OPS.json: a list of {"n": layer number, and any of:
  "now": new text, "was": old text (with only a colour: the one line to colour), "font": family, "scale": 0.9, "color": "#rrggbb",
  "hide": true, "show": true, "image": picture file, "fit": "cover"|"contain", "move": [dx, dy] in percent of the page}
Writes NAME.psd (NAME.zip when large) and NAME.png, and after.png / full.png to look at. Saves nothing when a check fails.
"""
import argparse, io, json, os, re, subprocess, sys, warnings, zipfile

warnings.filterwarnings("ignore")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image, ImageCms, ImageDraw, ImageFont
from psd_tools import PSDImage
from psd_tools.api.layers import Group
from psd_tools.composite import composite
from psd_tools.constants import ChannelID, ColorMode, Compression, Resource, Tag
from psd_tools.psd import engine_data as ed

try:
    import design
except ImportError:
    import importlib.util

    _s = importlib.util.spec_from_file_location("design", os.path.join(os.path.dirname(os.path.abspath(__file__)), ".design.py"))
    design = importlib.util.module_from_spec(_s)
    _s.loader.exec_module(design)

Image.MAX_IMAGE_PIXELS = 400_000_000
RTL = re.compile(r"[\u0590-\u08ff\ufb50-\ufeff]")


def stop(msg):
    print(msg)
    sys.exit(1)


# ---------------------------------------------------------------- reading


def leaves(psd):
    """Every layer from top to bottom with its number, as (n, depth, layer)."""
    out = []

    def walk(g, depth):
        for l in reversed(list(g)):
            out.append((len(out) + 1, depth, l))
            if isinstance(l, Group):
                walk(l, depth + 1)

    walk(psd, 0)
    return out


def shown(l):
    while l is not None and hasattr(l, "visible"):
        if not l.visible:
            return False
        l = getattr(l, "parent", None)
        if isinstance(l, PSDImage):
            break
    return True


def dtype(depth):
    return {8: np.dtype("u1"), 16: np.dtype(">u2"), 32: np.dtype(">f4")}[depth]


def top_value(depth):
    return {8: 255.0, 16: 65535.0, 32: 1.0}[depth]


def planes(psd, l):
    """{channel id: values 0..1 exactly as stored} for one layer."""
    rec = l.low_level
    w, h = rec.right - rec.left, rec.bottom - rec.top
    out = {}
    if w <= 0 or h <= 0:
        return out
    for info, ch in zip(rec.channel_info, l._channels):
        if int(info.id) < -1:
            continue
        raw = ch.get_data(w, h, psd.depth, psd.version)
        out[int(info.id)] = np.frombuffer(raw, dtype(psd.depth)).reshape(h, w).astype(np.float32) / top_value(psd.depth)
    return out


def store(psd, l, left, top, vals):
    """Give a layer new pixels ({channel id: 0..1 array}, all of one size) and place."""
    rec = l.low_level
    h, w = next(iter(vals.values())).shape
    rec.left, rec.top, rec.right, rec.bottom = int(left), int(top), int(left + w), int(top + h)
    have = {int(i.id): k for k, i in enumerate(rec.channel_info)}
    for cid, v in vals.items():
        if cid not in have:
            continue
        k = have[cid]
        ch = l._channels[k]
        if psd.depth != 8 and ch.compression in (Compression.RAW, Compression.RLE):
            ch.compression = Compression.ZIP_WITH_PREDICTION
        elif psd.depth == 8:
            ch.compression = Compression.RLE
        ch.set_data((np.clip(v, 0, 1) * top_value(psd.depth) + (0.5 if psd.depth < 32 else 0)).astype(dtype(psd.depth)).tobytes(), w, h, psd.depth, psd.version)
        rec.channel_info[k].length = len(ch.data) + 2


def icc(psd):
    r = psd.image_resources.get_data(Resource.ICC_PROFILE)
    return r if isinstance(r, (bytes, bytearray)) and r else None


_cms = {}


def native(psd, im):
    """An RGB picture in the file's own colours, as a list of 0..1 planes the way photoshop stores them."""
    im = im.convert("RGB")
    if psd.color_mode == ColorMode.CMYK:
        prof = icc(psd)
        if prof:
            t = _cms.setdefault("in", ImageCms.buildTransform(ImageCms.createProfile("sRGB"), ImageCms.ImageCmsProfile(io.BytesIO(prof)), "RGB", "CMYK", 1))
            c = np.asarray(ImageCms.applyTransform(im, t), np.float32) / 255
        else:
            rgb = np.asarray(im, np.float32) / 255
            k = 1 - rgb.max(axis=2, keepdims=True)
            c = np.concatenate([(1 - rgb - k) / np.maximum(1 - k, 1e-4), k], axis=2)
        c = 1 - c
    elif psd.color_mode == ColorMode.GRAYSCALE:
        c = np.asarray(im.convert("L"), np.float32)[..., None] / 255
    else:
        c = np.asarray(im, np.float32) / 255
    return [c[..., i] for i in range(c.shape[2])]


def merged(psd):
    """The picture of the whole page as it is stored: planes 0..1."""
    hd = psd.low_level.header
    data = psd.low_level.image_data.get_data(hd)
    return np.stack([np.frombuffer(d, dtype(hd.depth)).reshape(hd.height, hd.width) for d in data]).astype(np.float32) / top_value(hd.depth)


def to_rgb(psd, arr):
    """Stored planes (H, W, C) as an ordinary RGB picture."""
    a = np.clip(arr, 0, 1)
    if psd.color_mode == ColorMode.CMYK:
        c = Image.fromarray(((1 - a[..., :4]) * 255 + 0.5).astype(np.uint8), "CMYK")
        prof = icc(psd)
        if prof:
            t = _cms.setdefault("out", ImageCms.buildTransform(ImageCms.ImageCmsProfile(io.BytesIO(prof)), ImageCms.createProfile("sRGB"), "CMYK", "RGB", 1))
            return ImageCms.applyTransform(c, t)
        return c.convert("RGB")
    a = (a * 255 + 0.5).astype(np.uint8)
    if psd.color_mode == ColorMode.GRAYSCALE:
        return Image.fromarray(a[..., 0], "L").convert("RGB")
    im = Image.fromarray(a[..., :3], "RGB")
    prof = icc(psd)
    if prof:
        try:
            im = ImageCms.profileToProfile(im, ImageCms.ImageCmsProfile(io.BytesIO(prof)), ImageCms.createProfile("sRGB"), 1)
        except Exception:
            pass
    return im


def page_rgb(psd):
    m = merged(psd)
    n = {ColorMode.CMYK: 4, ColorMode.GRAYSCALE: 1}.get(psd.color_mode, 3)
    if m.shape[0] < n:
        stop("This photoshop file has a colour mode that can't be edited here (only RGB, CMYK and greyscale). Ask for it saved as RGB or CMYK.")
    return to_rgb(psd, np.moveaxis(m[:n], 0, -1))


def open_psd(path):
    try:
        psd = PSDImage.open(path)
    except Exception as e:
        stop(f"This photoshop file can't be opened: {str(e)[:160]}")
    if psd.color_mode not in (ColorMode.RGB, ColorMode.CMYK, ColorMode.GRAYSCALE) or psd.depth not in (8, 16, 32):
        stop(f"This photoshop file is in {psd.color_mode.name} mode, {psd.depth} bit. Only RGB, CMYK and greyscale can be edited. Ask for it saved as RGB or CMYK.")
    return psd


# ---------------------------------------------------------------- text

_ps = None


def by_postscript(name):
    """The installed font with this photoshop font name: (file, exact)."""
    global _ps
    if _ps is None:
        _ps = {}
        for line in subprocess.run(["fc-list", "--format", "%{postscriptname}\t%{file}\t%{variable}\n"], capture_output=True, text=True).stdout.splitlines():
            n, f, v = (line.split("\t") + ["", ""])[:3]
            if f.lower().endswith((".ttf", ".otf")) and v != "True":
                _ps.setdefault(re.sub(r"[^a-z0-9]", "", n.lower().replace("regular", "")), f)
    return _ps.get(re.sub(r"[^a-z0-9]", "", name.lower().replace("regular", "")))


def close_font(name, text):
    """No such font here: one of the same kind, by its name."""
    n = name.lower()
    bold = "Bold" if re.search(r"bold|black|heavy|semi|demi", n) else "Regular"
    if RTL.search(text):
        script = re.search(r"script|vibes|brush|hand|sign|callig|cursive|allura|allison|amsterdam", n)
        order = ["Aref Ruqaa" if script else "Amiri" if re.search(r"naskh|amiri|times|trad|serif|diwan|thuluth|garamond|roman|baskerville|didot|bodoni|playfair|trajan|caslon", n) else "Cairo", "Tajawal"]
    elif re.search(r"script|vibes|brush|hand|signature|sign|callig|cursive", n):
        order, bold = ["Great Vibes", "Allura"], "Regular"
    elif re.search(r"times|garamond|serif|roman|minion|georgia|baskerville|didot|bodoni|playfair|trajan|caslon", n) and "sans" not in n:
        order = ["Cinzel"] if "trajan" in n else ["EB Garamond", "Lora", "Playfair Display"]
    elif re.search(r"bebas|impact|league|condensed|oswald", n):
        order = ["Bebas Neue", "Oswald"]
    elif re.search(r"gotham|montserrat|avenir|futura|gilroy", n):
        order = ["Montserrat"]
    else:
        order = ["Inter", "Open Sans", "Roboto"]
    for fam in order + ["Montserrat", "Cairo"]:
        try:
            f = design.find_font(f"{fam} {bold}")
            if f[1].lower() == fam.lower() and design.covers(f[0], text):
                return f[0]
        except SystemExit:
            continue
    return design.find_font("Noto Sans")[0]


def set_line(text, path, px, track):
    """One line as a coverage mask; returns (mask, baseline from the top, left bearing)."""
    f = ImageFont.truetype(path, max(1.0, px), layout_engine=ImageFont.Layout.RAQM)
    pad = int(px * 1.2) + 4
    rtl = bool(RTL.search(text))
    if rtl or not track:
        w = int(f.getlength(text)) + 2 * pad
    else:
        w = int(f.getlength(text) + track * px * len(text)) + 2 * pad
    h = int(px * 2.6) + 8
    base = int(px * 1.55) + 4
    im = Image.new("L", (max(w, 8), h), 0)
    d = ImageDraw.Draw(im)
    if rtl or not track:
        d.text((pad, base), text, font=f, fill=255, anchor="ls", **({"direction": "rtl"} if rtl else {}))
    else:
        x = float(pad)
        for i, c in enumerate(text):
            g = Image.new("L", im.size, 0)
            ImageDraw.Draw(g).text((x, base), c, font=f, fill=255, anchor="ls")
            im = Image.fromarray(np.maximum(np.asarray(im), np.asarray(g)))
            nxt = text[i + 1] if i + 1 < len(text) else ""
            x += f.getlength(c + nxt) - f.getlength(nxt) + track * px
    return np.asarray(im, np.float32) / 255, base


def wrap(text, path, px, track, room):
    f = ImageFont.truetype(path, max(1.0, px), layout_engine=ImageFont.Layout.RAQM)
    out, line = [], ""
    for w in text.split(" "):
        t = f"{line} {w}" if line else w
        if line and f.getlength(t) + track * px * len(t) > room:
            out.append(line)
            line = w
        else:
            line = t
    return out + [line]


def rows_of(lines, just):
    """Where each line of a block begins and ends (rows of the mask), to colour one of them."""
    out, last = [], 0
    for i in range(1, len(lines) + 1):
        m, _ = set_block([dict(l, text=" ") if j >= i else l for j, l in enumerate(lines)], just)
        b = box_of(m)
        end = b[3] if b else last
        out.append((last, end))
        last = end
    return out


def set_block(lines, just):
    """Lines of {text, path, px, track, lead} → (mask, y of the first baseline)."""
    done = [set_line(l["text"] or " ", l["path"], l["px"], l["track"]) for l in lines]
    W = max(m.shape[1] for m, _ in done)
    y, spots = done[0][1], []
    for i, (l, (m, b)) in enumerate(zip(lines, done)):
        if i:
            y += l["lead"]
        spots.append(y)
    H = int(max(s + m.shape[0] - b for s, (m, b) in zip(spots, done))) + 2
    out = np.zeros((H, W), np.float32)
    for s, (m, b), l in zip(spots, done, lines):
        x = 0 if just == "left" else W - m.shape[1] if just == "right" else (W - m.shape[1]) // 2
        y0 = int(round(s - b))
        cut = max(0, -y0)
        part = m[cut:]
        out[y0 + cut:y0 + cut + part.shape[0], x:x + m.shape[1]] = np.maximum(out[y0 + cut:y0 + cut + part.shape[0], x:x + m.shape[1]], part[: H - y0 - cut])
    return out, spots[0]


def box_of(mask, t=0.12):
    ys, xs = np.where(mask > t)
    return None if not len(ys) else (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)


def plain(v):
    return str(getattr(v, "value", v))


class Words:
    """The text of a type layer with its styles, as photoshop keeps it."""

    def __init__(self, l):
        self.l = l
        self.block = l.low_level.tagged_blocks.get_data(Tag.TYPE_TOOL_OBJECT_SETTING)
        self.engine = l._engine_data
        self.dict = self.engine["EngineDict"]
        self.text = plain(self.dict["Editor"]["Text"]).rstrip("\r\n")
        t = self.block.transform
        self.sx, self.sy = float(np.hypot(t[0], t[1])), float(np.hypot(t[2], t[3]))
        self.angle = float(np.degrees(np.arctan2(t[1], t[0])))
        self.runs = [(int(n), r["StyleSheet"]["StyleSheetData"]) for n, r in zip(self.dict["StyleRun"]["RunLengthArray"], self.dict["StyleRun"]["RunArray"])]
        self.pars = [(int(n), r) for n, r in zip(self.dict["ParagraphRun"]["RunLengthArray"], self.dict["ParagraphRun"]["RunArray"])]
        res = self.engine.get("ResourceDict") or self.engine.get("DocumentResources")
        self.res = res
        self.names = [plain(f["Name"]) for f in res["FontSet"]]
        base = res["StyleSheetSet"][int(res.get("TheNormalStyleSheet", 0) or 0)]["StyleSheetData"] if "StyleSheetSet" in res else {}
        self.base = base
        j = None
        try:
            j = self.pars[0][1]["ParagraphSheet"]["Properties"].get("Justification")
        except Exception:
            pass
        self.just = {0: "left", 1: "right", 2: "center"}.get(int(j) if j is not None else 0, "center")
        self.box = None
        try:
            c = self.dict["Rendered"]["Shapes"]["Children"][0]
            if int(c["ShapeType"]) == 1:
                bb = [float(v) for v in c["Cookie"]["Photoshop"]["BoxBounds"]]
                self.box = (bb[2] - bb[0]) * self.sx
        except Exception:
            pass
        w = self.block.warp
        self.warped = False
        try:
            self.warped = b"warpNone" not in bytes(w[b"warpStyle"].enum)
        except Exception:
            pass

    def style(self, at, key, default=None):
        n = 0
        for k, st in self.runs:
            n += k
            if at < n:
                v = st.get(key)
                break
        else:
            v = self.runs[-1][1].get(key)
        if v is None and self.base:
            v = self.base.get(key)
        return default if v is None else v

    def split(self, text):
        return re.split(r"[\r\n\x03]", text)

    def lines(self, text, font=None, k=1.0):
        """Lines ready to be set; a new text takes the style of the old line in the same place."""
        old = self.split(self.text)
        starts = [0]
        for o in old[:-1]:
            starts.append(starts[-1] + len(o) + 1)
        out, exact = [], True
        for i, t in enumerate(self.split(text)):
            at = starts[min(i, len(starts) - 1)]
            name = self.names[int(self.style(at, "Font", 0))]
            path = design.find_font(font)[0] if font else by_postscript(name)
            if int(self.style(at, "FontCaps", 0)) == 2:
                t = t.upper()
            if not path or not design.covers(path, t):
                exact = False
                path = close_font(name, t)
            px = float(self.style(at, "FontSize", 12)) * self.sy * k
            track = float(self.style(at, "Tracking", 0)) / 1000
            auto = self.style(at, "AutoLeading", True)
            lead = px * 1.2 if auto else float(self.style(at, "Leading", 0)) * self.sy * k or px * 1.2
            for s in wrap(t, path, px, track, self.box) if self.box else [t]:
                out.append({"text": s, "path": path, "px": px, "track": track, "lead": lead})
        return out, exact

    def write(self, text, k=1.0, colour=None, font=None, only=None):
        """Put the new words, sizes and colour into the layer's own data."""
        old_starts, n = [0], 0
        for o in self.split(self.text)[:-1]:
            n += len(o) + 1
            old_starts.append(n)

        def at(runs, pos):
            n = 0
            for ln, r in runs:
                n += ln
                if pos < n:
                    return r
            return runs[-1][1]

        parts = self.split(text)
        words = "\r".join(parts)
        runs, lens, pruns, plens = [], [], [], []
        for i, p in enumerate(parts):
            ln = len(p.encode("utf-16-le")) // 2 + 1
            st = at([(a, b) for a, b in self.runs], old_starts[min(i, len(old_starts) - 1)])
            pr = at(self.pars, old_starts[min(i, len(old_starts) - 1)])
            runs.append(copy(st))
            lens.append(ln)
            pruns.append(copy(pr))
            plens.append(ln)
        if font:
            fs = self.res["FontSet"]
            new = copy(fs[0])
            new["Name"] = ed.String(ps_name(design.find_font(font)[0]))
            fs.append(new)
        for i, st in enumerate(runs):
            size = st.get("FontSize") if "FontSize" in st else self.base.get("FontSize", 12)
            if abs(k - 1) > 0.001:
                st["FontSize"] = ed.Float(round(float(size) * k, 4))
                if st.get("Leading") is not None:
                    st["Leading"] = ed.Float(round(float(st["Leading"]) * k, 4))
            if colour is not None and (only is None or i in only):
                c = colour["engine"]
                st["FillColor"] = ed.Dict.frombytes(("<< /Type %d /Values [ %s ] >>" % (c[0], " ".join("%.5f" % v for v in c[1]))).encode())
                st["FillFlag"] = ed.Bool(True)
            if font:
                st["Font"] = ed.Integer(len(self.res["FontSet"]) - 1)
        self.dict["Editor"]["Text"] = ed.String(words + "\r")
        sr, pr = self.dict["StyleRun"], self.dict["ParagraphRun"]
        proto = copy(sr["RunArray"][0])
        arr = ed.List()
        for st in runs:
            r = copy(proto)
            r["StyleSheet"]["StyleSheetData"] = st
            arr.append(r)
        sr["RunArray"] = arr
        sr["RunLengthArray"] = ints(lens)
        arr = ed.List()
        for r in pruns:
            arr.append(r)
        pr["RunArray"] = arr
        pr["RunLengthArray"] = ints(plens)
        self.block.text_data[b"Txt "].value = words
        name = words.replace("\r", " ")
        if self.l.name.strip() and self.l.name.strip()[:20] == self.text.replace("\r", " ").strip()[:20]:
            self.l.name = name[:200]


def ps_name(path):
    from fontTools.ttLib import TTFont

    return TTFont(path, lazy=True, fontNumber=0)["name"].getDebugName(6)


def ints(v):
    out = ed.List()
    for x in v:
        out.append(ed.Integer(x))
    return out


def copy(v):
    import copy as c

    return c.deepcopy(v)


# ---------------------------------------------------------------- changes


def hexed(v):
    m = re.fullmatch(r"#?([0-9a-fA-F]{6})", str(v).strip())
    if not m:
        stop(f'"{v}" is not a colour. Write it like #1a2b3c.')
    return tuple(int(m[1][i:i + 2], 16) for i in (0, 2, 4))


def ink_of(psd, rgb):
    """A colour in the file's own planes, and the way a text layer writes it."""
    v = [float(p[0, 0]) for p in native(psd, Image.new("RGB", (1, 1), rgb))]
    if psd.color_mode == ColorMode.CMYK:
        return {"planes": v, "engine": (2, [1.0] + [1 - x for x in v])}
    if psd.color_mode == ColorMode.GRAYSCALE:
        return {"planes": v, "engine": (0, [1.0] + v)}
    return {"planes": v, "engine": (1, [1.0] + v)}


def main_colour(pl):
    """The layer's own colour (planes), and whether it has only one."""
    a = pl.get(-1)
    ids = sorted(i for i in pl if i >= 0)
    solid = a > 0.95 if a is not None else np.ones_like(pl[ids[0]], bool)
    if solid.sum() < 5:
        solid = a >= a.max() * 0.8
    v = [float(np.median(pl[i][solid])) for i in ids]
    one = all(float(np.percentile(np.abs(pl[i][solid] - c), 95)) < 0.04 for i, c in zip(ids, v))
    return v, one


def others(psd, l):
    """Boxes of the other visible texts."""
    return [o.low_level for _, _, o in leaves(psd) if o is not l and o.kind == "type" and shown(o)]


def change_text(psd, l, op):
    w = Words(l)
    now = str(op["now"]).replace("\r\n", "\n").replace("\n", "\r").strip("\r") if op.get("now") else w.text
    note = []
    pl = planes(psd, l)
    rec = l.low_level
    if -1 not in pl or box_of(pl[-1]) is None:
        stop(f"Layer {op['n']} has no visible letters, so their place can't be measured. Choose another layer.")
    if w.warped:
        note.append("this text is bent (warp): the preview shows it straight, photoshop bends it again when it opens the file")
    a = pl[-1]
    real = box_of(a)
    rx0, ry0, rx1, ry1 = rec.left + real[0], rec.top + real[1], rec.left + real[2], rec.top + real[3]
    old_l, exact = w.lines(w.text)
    m, base = set_block(old_l, w.just)
    turn = abs(w.angle) > 0.3
    if turn:
        m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).rotate(-w.angle, expand=True, resample=Image.BICUBIC), np.float32) / 255
    b = box_of(m)
    fit = (ry1 - ry0) / (b[3] - b[1])
    wide = (rx1 - rx0) / (b[2] - b[0])
    if exact and not (0.93 < fit < 1.07 and 0.9 < wide < 1.1):
        exact = False
    if exact:
        fit = 1.0
    k = fit * float(op.get("scale") or 1)
    new_l, ok = w.lines(now, op.get("font"), k)
    ls_font = new_l[0]["path"]
    if not exact or not ok or op.get("font"):
        missing = [n for n in {w.names[int(s.get("Font", 0) or 0)] for _, s in w.runs} if not by_postscript(n)]
        if missing and not op.get("font"):
            note.append(f"the font {', '.join(missing)} isn't here: the preview uses a similar one; the layer keeps its own font, so whoever has it sees the original")
        elif not ok:
            note.append("the design's font has no letters for this text, so the preview uses a similar one; photoshop chooses its own when it opens the file")
    W, H = psd.width, psd.height
    cx = (rx0 + rx1) / 2
    side = w.just

    def place(kk):
        ls, _ = w.lines(now, op.get("font"), fit * kk)
        nm, nb = set_block(ls, side)
        if turn:
            nm = np.asarray(Image.fromarray((nm * 255).astype(np.uint8)).rotate(-w.angle, expand=True, resample=Image.BICUBIC), np.float32) / 255
        q = box_of(nm)
        if q is None:
            stop("The new text has nothing visible. Check it.")
        nw = q[2] - q[0]
        x = cx - nw / 2 if side == "center" else rx0 if side == "left" else rx1 - nw
        y = (ry0 + ry1) / 2 - (q[3] - q[1]) / 2 if turn else ry0 + (base - b[1]) * fit - (nb - q[1])
        return nm[q[1]:q[3], q[0]:q[2]], int(round(x)), int(round(y))

    kk = float(op.get("scale") or 1)
    neighbours = others(psd, l)
    margin = 0.03 * W
    first = None
    while True:
        nm, x, y = place(kk)
        nh, nw = nm.shape
        out = x < min(margin, rx0) or x + nw > max(W - margin, rx1) or y < 0 or y + nh > H
        hit = False
        for o in neighbours:
            ov = min(x + nw, o.right) - max(x, o.left), min(y + nh, o.bottom) - max(y, o.top)
            was = min(rx1, o.right) - max(rx0, o.left), min(ry1, o.bottom) - max(ry0, o.top)
            if min(ov) > 2 and not min(was) > 2:
                hit = True
        if not out and not hit:
            break
        first = first or kk
        kk *= 0.95
        if kk < 0.45 * first:
            stop(f"NOT SAVED: the new text for layer {op['n']} doesn't fit there at a readable size. Shorten it.")
    if first:
        note.append(f"made {round(kk / first * 100)}% as large, to fit its place")
    flat, one = main_colour(pl)
    colour, only = None, None
    if op.get("color") and op.get("was") and not op.get("now"):
        # "was" names one line of several: only that one gets the colour.
        f = lambda t: re.sub(r"\s+", "", t).lower()
        parts = w.split(w.text)
        hit = [i for i, t in enumerate(parts) if f(str(op["was"])) == f(t)]
        if len(parts) > 1 and hit and not w.box and not turn:
            only = set(hit)
            old_c = flat
    if op.get("color"):
        colour = ink_of(psd, hexed(op["color"]))
        flat = colour["planes"]
    elif not one:
        note.append("the letters had several colours; the preview uses the main one")
    ids = sorted(i for i in pl if i >= 0)
    vals = {i: np.full(nm.shape, c, np.float32) for i, c in zip(ids, flat)}
    vals[-1] = nm
    if only is not None:
        ls, _ = w.lines(now, op.get("font"), fit * kk)
        q = box_of(set_block(ls, side)[0])
        for i, (a0, a1) in enumerate(rows_of(ls, side)):
            if i not in only:
                for c, v in zip(ids, old_c):
                    vals[c][max(0, a0 - q[1]):max(0, a1 - q[1])] = v
    use = op.get("font")
    if not use and not ok and RTL.search(now):
        # The layer gets a font that has these letters, or photoshop would pick one by itself.
        path = ls_font
        use = " ".join(str(x) for x in ImageFont.truetype(path, 20).getname())
        note = [x for x in note if "no letters" not in x and "similar one" not in x] + [f"the design's own font has no arabic letters, so the layer uses {ImageFont.truetype(path, 20).getname()[0]} (free from Google Fonts)"]
    w.write(now, kk, colour, use, only)
    store(psd, l, x, y, vals)
    return {"layer": op["n"], "was": w.text.replace("\r", " / "), "now": now.replace("\r", " / "), "font": op.get("font") or w.names[int(w.style(0, "Font", 0))], **({"notes": note} if note else {})}


def change_colour(psd, l, op):
    pl = planes(psd, l)
    if not pl:
        stop(f"Layer {op['n']} has no pixels to colour. Choose a shape or a text.")
    _, one = main_colour(pl)
    if not one:
        stop(f"Layer {op['n']} has several colours (a photo, a gradient or a drawing). It can't get one colour without spoiling it. Choose a plain shape or text.")
    c = ink_of(psd, hexed(op["color"]))
    ids = sorted(i for i in pl if i >= 0)
    for i, v in zip(ids, c["planes"]):
        pl[i] = np.full(pl[i].shape, v, np.float32)
    rec = l.low_level
    store(psd, l, rec.left, rec.top, pl)
    solid = rec.tagged_blocks.get_data(Tag.SOLID_COLOR_SHEET_SETTING)
    if solid is not None:
        from psd_tools.psd.descriptor import Descriptor, Double

        d = Descriptor(name="", classID=b"RGBC")
        for key, v in zip((b"Rd  ", b"Grn ", b"Bl  "), hexed(op["color"])):
            d[key] = Double(float(v))
        solid[b"Clr "] = d
    return {"layer": op["n"], "name": l.name, "colour": op["color"]}


def change_picture(psd, l, op):
    if l.kind not in ("pixel", "smartobject", "shape"):
        stop(f"Layer {op['n']} is a {l.kind} layer; a picture can only replace a picture.")
    pl = planes(psd, l)
    if not pl:
        stop(f"Layer {op['n']} is empty, so there is no place to put the picture.")
    rec = l.low_level
    try:
        im = Image.open(op["image"])
        im.load()
    except Exception:
        stop("The new picture can't be opened.")
    im = im.convert("RGBA")
    w, h = rec.right - rec.left, rec.bottom - rec.top
    clear = np.asarray(im)[..., 3].min() < 250
    fit = op.get("fit") or ("contain" if clear else "cover")
    k = (min if fit == "contain" else max)(w / im.width, h / im.height)
    sized = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    page = Image.new("RGBA", (w, h), (255, 255, 255, 0))
    page.paste(sized, ((w - sized.width) // 2, (h - sized.height) // 2))
    vals = {i: p for i, p in enumerate(native(psd, page.convert("RGB")))}
    alpha = np.asarray(page, np.float32)[..., 3] / 255
    old = pl.get(-1)
    vals[-1] = alpha * old if old is not None and fit == "cover" else alpha
    vals = {i: v for i, v in vals.items() if i in pl}
    store(psd, l, rec.left, rec.top, vals)
    note = []
    if l.kind == "smartobject":
        for t in (Tag.SMART_OBJECT_LAYER_DATA1, Tag.SMART_OBJECT_LAYER_DATA2, Tag.PLACED_LAYER1, Tag.PLACED_LAYER2):
            if t in rec.tagged_blocks:
                del rec.tagged_blocks[t]
        note.append("it was a smart object and is an ordinary picture layer now")
    small = min(sized.width / w, sized.height / h) if k > 1.6 else 0
    if small:
        note.append(f"the new picture is small and was enlarged {k:.1f} times: it may look soft")
    return {"layer": op["n"], "name": l.name, "picture": fit, **({"notes": note} if note else {})}


def rect_of(l):
    if isinstance(l, Group):
        rs = [rect_of(c) for c in l]
        rs = [r for r in rs if r]
        return [min(r[0] for r in rs), min(r[1] for r in rs), max(r[2] for r in rs), max(r[3] for r in rs)] if rs else None
    r = l.low_level
    return [r.left, r.top, r.right, r.bottom] if r.right > r.left and r.bottom > r.top else None


def render(psd, box):
    c, _, _ = composite(psd, viewport=tuple(box), force=False)
    return np.asarray(c, np.float32)


def cmd_edit(a):
    psd = open_psd(a.file)
    before = PSDImage.open(a.file)
    ops = json.load(open(a.ops))
    lays = {n: l for n, _, l in leaves(psd)}
    W, H = psd.width, psd.height
    dirty, said, touched, words = [], [], set(), {}
    for op in ops:
        l = lays.get(int(op.get("n", 0)))
        if l is None:
            stop(f"There is no layer {op.get('n')}. The numbers go from 1 to {len(lays)}; see design info.")
        n = int(op["n"])
        locked = rect_of(l)
        if locked and shown(l):
            dirty.append(locked)
        did = False
        if op.get("now") or (l.kind == "type" and (op.get("font") or op.get("scale"))):
            if l.kind != "type":
                texts = "; ".join(f"{i} = {t.text[:40]!r}" for i, t in lays.items() if t.kind == "type")
                stop(f"Layer {n} ({l.name}) isn't text. Text layers: {texts or 'none: the words in this file are pictures'}.")
            old = Words(l).text
            was = str(op.get("was") or "")
            if was:
                f = lambda t: re.sub(r"\s+", "", t).lower()
                if f(was) not in f(old) and f(old) not in f(was):
                    stop(f"NOT SAVED: layer {n} says {old!r}, not {was!r}. Use the right number.")
            said.append(change_text(psd, l, op))
            words[n] = Words(l).text
            did = True
        elif op.get("color"):
            said.append(change_text(psd, l, op) if l.kind == "type" else change_colour(psd, l, op))
            did = True
        if op.get("image"):
            said.append(change_picture(psd, l, op))
            did = True
        if op.get("move"):
            dx, dy = round(float(op["move"][0]) * W / 100), round(float(op["move"][1]) * H / 100)
            for x in [l] if not isinstance(l, Group) else [c for c in l.descendants() if not isinstance(c, Group)]:
                x.left, x.top = x.left + dx, x.top + dy
            said.append({"layer": n, "name": l.name, "moved": op["move"]})
            did = True
        if op.get("hide") or op.get("show"):
            l.visible = bool(op.get("show"))
            said.append({"layer": n, "name": l.name, "now": "shown" if op.get("show") else "hidden (still in the file, can be shown again)"})
            did = True
        if not did:
            stop(f"Nothing to do for layer {n}. Give now, color, image, move, hide or show.")
        touched.add(n)
        for d in l.descendants() if isinstance(l, Group) else []:
            touched.update(k for k, v in lays.items() if v is d)
        r = rect_of(l)
        if r and (shown(l) or op.get("hide")):
            dirty.append(r)
    if words:
        # Photoshop keeps a second copy of all text; without it, it reads the layers again.
        blocks = psd.tagged_blocks
        if blocks is not None and Tag.TEXT_ENGINE_DATA in blocks:
            del blocks[Tag.TEXT_ENGINE_DATA]
    pad = 40
    if not dirty:
        dirty = [[0, 0, W, H]]
    z = [max(0, min(r[0] for r in dirty) - pad), max(0, min(r[1] for r in dirty) - pad), min(W, max(r[2] for r in dirty) + pad), min(H, max(r[3] for r in dirty) + pad)]
    if z[2] <= z[0] or z[3] <= z[1]:
        stop("NOT SAVED: the change lies outside the page.")
    r0, r1 = render(before, z), render(psd, z)
    m = merged(psd)
    n = min(r0.shape[2], m.shape[0])
    here = np.moveaxis(m[:n, z[1]:z[3], z[0]:z[2]], 0, -1)
    trust = float(np.abs(here - r0[..., :n]).mean())
    diff = np.abs(r1 - r0).max(axis=2) > 1 / 400
    if not diff.any():
        stop("NOT SAVED: the page looks exactly as before. The layer is hidden or covered by another one; choose another layer, or show it.")
    new = np.where(diff[..., None], r1[..., :n], here)
    m[:n, z[1]:z[3], z[0]:z[2]] = np.moveaxis(new, -1, 0)
    hd = psd.low_level.header
    psd.low_level.image_data.compression = Compression.RLE if hd.depth <= 16 else Compression.RAW
    psd.low_level.image_data.set_data([(np.clip(p, 0, 1) * top_value(hd.depth) + (0.5 if hd.depth < 32 else 0)).astype(dtype(hd.depth)).tobytes() for p in m], hd)
    notes = []
    if trust > 0.03:
        notes.append("this file uses effects that are only roughly shown here; photoshop shows them exactly")
    out = f"{a.name}.psd"
    buf = io.BytesIO()
    psd.low_level.write(buf)
    problems = verify(before, buf.getvalue(), touched, words, z)
    pic = to_rgb(psd, np.moveaxis(m[: {ColorMode.CMYK: 4, ColorMode.GRAYSCALE: 1}.get(psd.color_mode, 3)], 0, -1))
    px = np.asarray(pic)
    design.shot("raster", pic, 1, [max(0, v) for v in (z[0] + pad, z[1] + pad, z[2] - pad, z[3] - pad)] if z[2] - z[0] < 0.9 * W else [0, 0, W, H])
    if problems:
        print(json.dumps({"NOT SAVED": problems, "changes": said}, ensure_ascii=False))
        sys.exit(1)
    open(out, "wb").write(buf.getvalue())
    files = [out]
    p2 = check(out)
    if p2.get("error") or p2["layers"] != len(lays):
        os.replace(out, out + ".bad")
        print(json.dumps({"NOT SAVED": ["the second program can't read the result: " + str(p2.get("error") or "layers are missing")], "changes": said}, ensure_ascii=False))
        sys.exit(1)
    for k, t in words.items():
        if re.sub(r"\s+", "", t) not in re.sub(r"\s+", "", " ".join(p2["texts"])):
            os.replace(out, out + ".bad")
            print(json.dumps({"NOT SAVED": [f"layer {k}: the second program reads other words"], "changes": said}, ensure_ascii=False))
            sys.exit(1)
    if os.path.getsize(out) > 20_000_000:
        with zipfile.ZipFile(f"{a.name}.zip", "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
            zf.write(out)
        files = [f"{a.name}.zip"]
        notes.append("the psd is large, so it is packed in a zip")
    dpi = 300
    pic.save(f"{a.name}.png", dpi=(dpi, dpi))
    files.append(f"{a.name}.png")
    if a.paper:
        k, t, _, _ = design.sized("raster", pic, px, 1, a.paper, "cover")
        design.save(k, t, f"{a.name}.pdf")
        files.append(f"{a.name}.pdf")
    open("made.txt", "w").write("\n".join(files) + "\n")
    print(json.dumps({"saved": files, "kind": "photoshop file with all its layers", "changes": said, **({"notes": notes} if notes else {}),
                      "check": f"all {len(lays)} layers are there, the untouched ones are byte for byte the same, and a second program reads the same words", "look_at": ["after.png", "full.png"],
                      **({"photoshop": "on opening it asks to update text layers: choose Update"} if words else {})}, ensure_ascii=False))


def verify(before, data, touched, words, z):
    """Open the result again: same layers, untouched ones identical, the page unchanged outside the edit."""
    bad = []
    try:
        now = PSDImage.open(io.BytesIO(data))
    except Exception as e:
        return [f"the result can't be opened again: {str(e)[:120]}"]
    a, b = leaves(before), leaves(now)
    if len(a) != len(b):
        return ["the number of layers changed"]
    for (n, _, x), (_, _, y) in zip(a, b):
        if n in words and y.kind == "type" and Words(y).text != words[n]:
            bad.append(f"layer {n}: the words weren't kept")
        if n in touched:
            continue
        if x.name != y.name or x.kind != y.kind or x.visible != y.visible or (not isinstance(x, Group) and rect_of(x) != rect_of(y)):
            bad.append(f"layer {n} ({x.name}) changed too")
        elif [c.data for c in getattr(x, "_channels", []) or []] != [c.data for c in getattr(y, "_channels", []) or []]:
            bad.append(f"the pixels of layer {n} ({x.name}) changed too")
    p, q = merged(before), merged(now)
    same = np.abs(p - q).max(axis=0) > 1 / 200
    same[z[1]:z[3], z[0]:z[2]] = False
    if same.any():
        bad.append("something else on the page changed too")
    return bad


def check(path):
    """What ag-psd, a program with nothing in common with the one used here, sees in the file."""
    here = os.path.dirname(os.path.abspath(__file__))
    js = next(p for p in (os.path.join(here, "psd.cjs"), os.path.join(here, ".psd.cjs")) if os.path.exists(p))
    r = subprocess.run(["node", js, "read", path], capture_output=True, text=True, timeout=120)
    try:
        return json.loads(r.stdout)
    except Exception:
        return {"error": (r.stderr or r.stdout)[-200:], "layers": 0, "texts": []}


def cmd_info(a):
    psd = open_psd(a.file)
    im = page_rgb(psd)
    W, H = psd.size
    res = psd.image_resources.get_data(Resource.RESOLUTION_INFO)
    im.thumbnail((1500, 1500))
    k = im.width / W
    dr = ImageDraw.Draw(im, "RGBA")
    f = ImageFont.truetype(design.find_font("Inter")[0], 17)
    rows, tags = [], []
    all_ = leaves(psd)
    for n, depth, l in all_:
        r = rect_of(l)
        d = f"{n} = {'  ' * depth}[{ {'type': 'text', 'pixel': 'picture', 'smartobject': 'smart picture', 'shape': 'shape', 'group': 'group'}.get(l.kind, l.kind) }] "
        if l.kind == "type":
            w = Words(l)
            names = sorted({w.names[int(s.get("Font", 0) or 0)] for _, s in w.runs})
            c, _ = main_colour(planes(psd, l)) if planes(psd, l) else ([0] * 3, True)
            hx = "#%02x%02x%02x" % to_rgb(psd, np.array([[c]], np.float32)).getpixel((0, 0))
            d += json.dumps(w.text.replace("\r", "\n"), ensure_ascii=False) + f"  font {', '.join(names)}{'' if all(by_postscript(x) for x in names) else ' (not installed here)'}  {hx}"
        else:
            d += l.name
        if r and not isinstance(l, Group):
            d += f"  box {','.join(str(v) for v in design.pct(r, W, H))}"
        if not l.visible:
            d += "  HIDDEN"
        if l.clipping if hasattr(l, "clipping") else False:
            d += "  (clipped to the layer below)"
        rows.append(d)
        if r and shown(l) and not isinstance(l, Group) and (l.kind == "type" or (r[2] - r[0]) * (r[3] - r[1]) < 0.8 * W * H) and len(tags) < 45:
            tags.append((n, [v * k for v in r], l.kind))
    for n, r, kind in sorted(tags, key=lambda t: t[2] == "type"):
        col = (0, 90, 255) if kind == "type" else (230, 100, 0)
        dr.rectangle([r[0] - 3, r[1] - 2, r[2] + 3, r[3] + 2], outline=col + (230,), width=2)
        t = str(n)
        x = r[0] - 9 - 10 * len(t)
        x = x if x > 0 else min(im.width - 30, r[2] + 4)
        y = min(im.height - 24, max(0, (r[1] + r[3]) / 2 - 11 if kind == "type" else r[1]))
        dr.rectangle([x, y, x + 7 + 10 * len(t), y + 22], fill=col + (255,))
        dr.text((x + 3, y + 1), t, fill=(255, 255, 255, 255), font=f)
    im.save("preview.png")
    print(json.dumps({"file": a.file, "kind": "photoshop file, edited layer by layer", "pixels": [W, H], "colours": psd.color_mode.name, "bits": psd.depth, "layers": rows[:70],
                      **({"more": f"{len(rows) - 70} more layers"} if len(rows) > 70 else {}), "preview": "preview.png (blue = text layers, orange = pictures and shapes; the number is the layer's)"}, ensure_ascii=False, indent=1))


def cmd_flat(a):
    psd = open_psd(a.file)
    r = psd.image_resources.get_data(Resource.RESOLUTION_INFO)
    dpi = 300
    try:
        dpi = round(r.horizontal / 65536) if r.horizontal > 5000 else round(float(r.horizontal))
    except Exception:
        pass
    page_rgb(psd).save(a.out, dpi=(dpi or 300, dpi or 300))
    print(json.dumps({"saved": a.out, "pixels": list(psd.size)}))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    for n in ("info", "edit", "check", "flat"):
        q = s.add_parser(n)
        q.add_argument("file")
        if n == "flat":
            q.add_argument("-o", "--out", required=True)
        if n == "edit":
            q.add_argument("--ops", required=True)
            q.add_argument("--name", default="design")
            q.add_argument("--paper")
    a = p.parse_args()
    if not os.path.exists(a.file):
        stop(f"No file {a.file}.")
    if a.cmd == "check":
        print(json.dumps(check(a.file), ensure_ascii=False))
    else:
        {"info": cmd_info, "edit": cmd_edit, "flat": cmd_flat}[a.cmd](a)


if __name__ == "__main__":
    main()
