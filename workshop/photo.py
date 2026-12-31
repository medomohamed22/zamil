#!/usr/bin/env python3
"""photo: change parts of a real photo on its own pixels, like in photoshop. Nothing is drawn again: everything that
isn't asked for stays exactly the same, pixel by pixel, at the photo's full size.

  photo look FILE [--marked COPY]          the photo with a percent grid (preview.png); red marks on COPY are found on FILE
  photo edit FILE JOB.json --name NAME     cut out the objects, make the changes, check; writes NAME.png|jpg, before.png, after.png
  photo patch FILE NEW -o OUT [--area L,T,R,B]   put only the changed part of an ai-edited copy back on the original

JOB.json: {"objects": {"poster": {"box": [l,t,r,b], "points": [[x,y]], "not": [[x,y]], "whole_box": false}}, "changes": [...]}, percent of the photo.
Changes, in order:
  {"do": "move", "what": "poster", "right": 5, "down": 0, "scale": 1, "behind": ["phone"]}     (percent of the photo)
  {"do": "copy", …same…}   {"do": "remove", "what": "poster"}
  {"do": "put", "image": FILE, "box": [l,t,r,b], "behind": [...], "fit": "contain"|"cover"|"stretch"}
  {"do": "recolor", "what": "shirt", "color": "#rrggbb"}   {"do": "adjust", "what"?: "sky", "light": 20, "contrast": 0, "color": 0, "warm": 0, "sharp": 0}  (-100..100)
  {"do": "blur", "what": "face", "amount": 50}   {"do": "blur_background", "keep": ["person"], "amount": 40}
  {"do": "background", "keep": ["person"], "color": "#fff" | "transparent" | "image": FILE}
  {"do": "crop", "box": [l,t,r,b]}   {"do": "rotate", "degrees": 90}   {"do": "flip"}   {"do": "resize", "width": 2000}
"""
import argparse, json, os, re, sys, warnings

warnings.filterwarnings("ignore")
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

Image.MAX_IMAGE_PIXELS = 200_000_000
MODELS = os.environ.get("ZAMIL_MODELS", "/opt/zamil/models")


def stop(msg):
    print(msg)
    sys.exit(1)


def load(path):
    try:
        im = ImageOps.exif_transpose(Image.open(path))
        im.load()
    except Exception:
        stop("This picture can't be opened. Ask for it as jpg or png.")
    return im


def rgb_of(im):
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        page = Image.new("RGBA", im.size, (255, 255, 255, 255))
        page.alpha_composite(im)
        im = page
    return np.array(im.convert("RGB"))


def box_px(v, w, h, what="box"):
    try:
        l, t, r, b = (float(x) for x in v)
    except Exception:
        stop(f"{what}: give [left, top, right, bottom] in percent of the photo.")
    l, r, t, b = max(0, min(l, r)), min(100, max(l, r)), max(0, min(t, b)), min(100, max(t, b))
    q = [int(l * w / 100), int(t * h / 100), int(np.ceil(r * w / 100)), int(np.ceil(b * h / 100))]
    if q[2] - q[0] < 4 or q[3] - q[1] < 4:
        stop(f"{what} is too small.")
    return q


def pct(q, w, h):
    return [round(float(v) / z * 100, 1) for v, z in zip(q, (w, h, w, h))]


# ---------------------------------------------------------------- cutting out

_s = {}


def session(name):
    if name not in _s:
        import onnxruntime as ort

        o = ort.SessionOptions()
        o.log_severity_level = 3
        _s[name] = ort.InferenceSession(os.path.join(MODELS, name), o, providers=["CPUExecutionProvider"])
    return _s[name]


def segment(rgb, box, yes, no):
    """The object in a box (pixels), as a soft mask of the whole photo. Looks at the object from close by."""
    H, W = rgb.shape[:2]
    bw, bh = box[2] - box[0], box[3] - box[1]
    m = int(0.22 * max(bw, bh)) + 8
    c = [max(0, box[0] - m), max(0, box[1] - m), min(W, box[2] + m), min(H, box[3] + m)]
    part = rgb[c[1]:c[3], c[0]:c[2]]
    ph, pw = part.shape[:2]
    x = cv2.resize(part, (1024, 1024), interpolation=cv2.INTER_AREA if max(ph, pw) > 1024 else cv2.INTER_CUBIC).astype(np.float32) / 255
    x = ((x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]).transpose(2, 0, 1)[None].astype(np.float32)
    e = session("vision_encoder.onnx").run(None, {"pixel_values": x})
    fx, fy = 1024 / pw, 1024 / ph
    near = lambda p: [(p[0] - c[0]) * fx, (p[1] - c[1]) * fy]
    clicks = [(near(p), 1) for p in yes] + [(near(p), 0) for p in no]

    def ask(clicks):
        # A box is given to this model as its two corners; clicks say what belongs to the object and what doesn't.
        pts = [near(box[:2]), near(box[2:])] + [p for p, _ in clicks]
        iou, masks, _ = session("prompt_encoder_mask_decoder.onnx").run(
            None,
            {
                "input_points": np.array([[pts]], np.float32),
                "input_labels": np.array([[[2, 3] + [l for _, l in clicks]]], np.int64),
                "input_boxes": np.zeros((1, 0, 4), np.float32),
                **{f"image_embeddings.{i}": e[i] for i in range(3)},
            },
        )
        # Of the three guesses, the one that fills the box best, in one clean piece, and that the model trusts.
        found = []
        k0 = masks.shape[-1]
        qb = [(box[0] - c[0]) / pw * k0, (box[1] - c[1]) / ph * k0, (box[2] - c[0]) / pw * k0, (box[3] - c[1]) / ph * k0]
        for i in range(3):
            g = masks[0, 0, i]
            on = (g > 0).astype(np.uint8)
            if on.sum() < 12:
                continue
            solid = cv2.medianBlur(on, 5)
            ys, xs = np.where(solid if solid.any() else on)
            q = [xs.min(), ys.min(), xs.max() + 1, ys.max() + 1]
            ov = max(0, min(q[2], qb[2]) - max(q[0], qb[0])) * max(0, min(q[3], qb[3]) - max(q[1], qb[1]))
            like = ov / ((q[2] - q[0]) * (q[3] - q[1]) + (qb[2] - qb[0]) * (qb[3] - qb[1]) - ov + 1e-6)
            noise = float((on != solid).sum()) / on.sum()
            found.append((like + 0.6 * float(iou[0, 0, i]) - 1.5 * noise, g, like))
        return max(found, key=lambda f: f[0]) if found else None

    first = ask(clicks)
    if first is None:
        return None, 0.0
    pick = first
    # Asked once more with a click in the middle of what was found: large or patterned things come out whole then.
    d = cv2.distanceTransform(cv2.copyMakeBorder((first[1] > 0).astype(np.uint8), 1, 1, 1, 1, cv2.BORDER_CONSTANT), cv2.DIST_L2, 5)[1:-1, 1:-1]
    y0, x0 = np.unravel_index(int(d.argmax()), d.shape)
    z = 1024 / first[1].shape[0]
    second = ask(clicks + [([float(x0) * z, float(y0) * z], 1)])
    if second and second[0] >= first[0] - 0.05:
        pick = second
    _, g, like = pick
    # Small places inside that the model was only unsure about belong to it (an eye, a shine); clear openings stay open.
    on = (g > 0).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(1 - on, connectivity=4)
    for i in range(1, n):
        x1, y1, w1, h1, a1 = st[i]
        edge = x1 == 0 or y1 == 0 or x1 + w1 >= g.shape[1] or y1 + h1 >= g.shape[0]
        if not edge and a1 < 0.05 * on.sum() and float(np.median(g[lab == i])) > -4.5:
            g = np.where(lab == i, np.maximum(g, 3), g)
    g = cv2.resize(g, (pw, ph), interpolation=cv2.INTER_CUBIC)
    # The model draws at a quarter of what it sees; the photo itself says where the edge really runs.
    k = max(1.0, max(pw, ph) / 256)
    p = 1 / (1 + np.exp(-np.clip(g * 1.4, -30, 30)))
    guide = cv2.cvtColor(part, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255
    a = guided(guide, p.astype(np.float32), max(2, int(round(k * 1.6))), 1e-4)
    a = np.clip((a - 0.12) / 0.76, 0, 1)
    # Soft only along the edge: where the model was unsure over a wide place there would be fog.
    core = (cv2.GaussianBlur(a, (0, 0), max(0.8, k * 0.6)) > 0.5).astype(np.uint8)
    band = max(2.0, k * 2.2)
    far = cv2.distanceTransform(1 - core, cv2.DIST_L2, 5)
    deep = cv2.distanceTransform(core, cv2.DIST_L2, 5)
    a = np.minimum(a, np.clip((band - far) / band * 2, 0, 1))
    a = np.maximum(a, np.clip((deep - band) / band, 0, 1))
    # Only what hangs together with the object: no stray specks.
    n, lab, st, _ = cv2.connectedComponentsWithStats((a > 0.5).astype(np.uint8), connectivity=8)
    if n > 2:
        big = st[1:, 4].max()
        for i in range(1, n):
            if st[i, 4] < 0.0008 * big:
                a[cv2.dilate((lab == i).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0] = 0
    out = np.zeros((H, W), np.float32)
    out[c[1]:c[3], c[0]:c[2]] = np.where(a > 0.985, 1, np.where(a < 0.015, 0, a))
    return out, float(like)


def guided(I, p, r, eps):
    f = lambda v: cv2.blur(v, (2 * r + 1, 2 * r + 1))
    mi, mp = f(I), f(p)
    a = (f(I * p) - mi * mp) / (f(I * I) - mi * mi + eps)
    b = mp - a * mi
    return f(a) * I + f(b)


def select(rgb, name, o, cut=False):
    H, W = rgb.shape[:2]
    if isinstance(o, dict) and o.get("mask"):
        # Touched on the user's own screen: what they saw selected is what is taken, with its edge from the photo.
        try:
            h = np.array(Image.open(o["mask"]).convert("L").resize((W, H), Image.BILINEAR), np.float32) / 255
        except Exception:
            stop(f'The selection of "{name}" can\'t be read.')
        if (h > 0.5).sum() < 30:
            stop(f'NOT SAVED: the selection of "{name}" is empty.')
        n, lab, st, _ = cv2.connectedComponentsWithStats((h > 0.5).astype(np.uint8), connectivity=8)
        if n > 2:
            big = st[1:, 4].max()
            for i in range(1, n):
                if st[i, 4] < 0.3 * big:
                    h[cv2.dilate((lab == i).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0] = 0
        q = bbox(h, 0.5)
        spot = lambda v: [(float(p[0]) * W / 100, float(p[1]) * H / 100) for p in v or []]
        m, _ = segment(rgb, q, spot(o.get("points")), spot(o.get("not")))
        if m is not None:
            a, b = m > 0.5, h > 0.5
            if (a & b).sum() > 0.72 * (a | b).sum():
                return m
        g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255
        r = max(2, round(max(W, H) / 400))
        return np.clip((guided(g, h, r, 1e-4) - 0.12) / 0.76, 0, 1).astype(np.float32)
    if not isinstance(o, dict) or not o.get("box"):
        stop(f'objects.{name}: give "box": [left, top, right, bottom] in percent, drawn closely around it.')
    b = box_px(o["box"], W, H, f"objects.{name}.box")
    if o.get("whole_box") and cut:
        # Something to be moved or taken away is cut out along its edge whenever that works.
        m, like = segment(rgb, b, [], [])
        if m is not None and like > 0.72:
            return m
    if o.get("whole_box"):
        m = np.zeros((H, W), np.float32)
        m[b[1]:b[3], b[0]:b[2]] = 1
        return m
    spot = lambda v: [(float(p[0]) * W / 100, float(p[1]) * H / 100) for p in v or []]
    m, like = segment(rgb, b, spot(o.get("points")), spot(o.get("not")))
    if m is None or (m > 0.5).sum() < 30:
        stop(f'NOT SAVED: nothing could be cut out in the box of "{name}". Look at the grid again and draw the box closely around it.')
    if like < 0.45:
        q = np.where(m > 0.5)
        stop(f'NOT SAVED: in the box of "{name}" ({o["box"]}) only a part or something else was found ({pct([q[1].min(), q[0].min(), q[1].max(), q[0].max()], W, H)}). Correct the box, or add "points" (percent) on the object and "not" points beside it.')
    return m


# ---------------------------------------------------------------- filling what was behind


def grain(f, where):
    """How noisy the photo is, measured only where nothing is drawn: details of things are not noise."""
    g = f.mean(axis=2) if f.ndim == 3 else f
    d = g - cv2.GaussianBlur(g, (0, 0), 1.2)
    sd = np.sqrt(np.maximum(0, cv2.blur(d * d, (9, 9)) - cv2.blur(d, (9, 9)) ** 2))
    v = sd[where]
    return float(np.percentile(v, 12)) if v.size > 200 else 0.0


def fill(rgb, hole, beside=()):
    """Only the hole gets new pixels, made from what is around it; the rest of the photo isn't touched."""
    H, W = rgb.shape[:2]
    out = rgb.copy()
    # Things that touch the hole are hidden from the filler, or it would go on drawing them into it.
    veil = np.zeros((H, W), np.uint8)
    wide = cv2.dilate((hole > 0).astype(np.uint8), np.ones((15, 15), np.uint8))
    for o in beside:
        solid = (o > 0.03).astype(np.uint8)
        if (solid & wide).any():
            veil |= cv2.dilate(solid, np.ones((9, 9), np.uint8))
    g = max(3, int(max(H, W) * 0.02)) | 1
    n, lab, st, _ = cv2.connectedComponentsWithStats(cv2.dilate((hole > 0).astype(np.uint8), np.ones((g, g), np.uint8)), connectivity=8)
    lab = lab * (hole > 0)
    for i in range(1, n):
        x, y, w, h, a = (int(v) for v in st[i])
        if a < 4:
            continue
        side = int(max(w, h) * 1.9) + 40
        cx, cy = x + w // 2, y + h // 2
        x0, y0 = max(0, min(W - side, cx - side // 2)), max(0, min(H - side, cy - side // 2))
        x1, y1 = min(W, x0 + side), min(H, y0 + side)
        part = out[y0:y1, x0:x1]
        m = (lab[y0:y1, x0:x1] == i).astype(np.uint8)
        im = cv2.resize(part, (512, 512), interpolation=cv2.INTER_AREA if side > 512 else cv2.INTER_CUBIC).astype(np.float32) / 255
        mm = (cv2.resize((m | veil[y0:y1, x0:x1]) * 255, (512, 512), interpolation=cv2.INTER_LINEAR) > 8).astype(np.float32)
        r = session("lama.onnx").run(None, {"image": im.transpose(2, 0, 1)[None].astype(np.float32), "mask": mm[None, None]})[0][0].transpose(1, 2, 0)
        r = np.clip(r if r.max() > 2 else r * 255, 0, 255).astype(np.float32)
        r = cv2.resize(r, (x1 - x0, y1 - y0), interpolation=cv2.INTER_CUBIC)
        # The grain of the photo, so the filled place doesn't look smoother than the rest.
        ring = (cv2.dilate(m, np.ones((41, 41), np.uint8)) > 0) & (m == 0)
        if ring.sum() > 200:
            want, own = grain(part.astype(np.float32), ring), grain(r, m > 0)
            if want > own:
                g = np.random.default_rng(7).normal(0, 1, r.shape[:2] + (1,)).astype(np.float32)
                r += g * min(3.0, float(np.sqrt(want ** 2 - own ** 2)) * 1.15)
        s = cv2.GaussianBlur(cv2.dilate(m, np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), 1.0)
        s = np.maximum(s, m)[..., None]
        out[y0:y1, x0:x1] = np.clip(part * (1 - s) + r * s + 0.5, 0, 255).astype(np.uint8)
    return out


def bbox(m, t=0.03):
    ys, xs = np.where(m > t)
    return None if not len(ys) else [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]


def lay(rgb, piece, alpha, at):
    """Put a cut-out on the photo at a pixel place."""
    H, W = rgb.shape[:2]
    h, w = alpha.shape
    x, y = at
    x0, y0, x1, y1 = max(0, x), max(0, y), min(W, x + w), min(H, y + h)
    if x1 <= x0 or y1 <= y0:
        return rgb
    a = alpha[y0 - y:y1 - y, x0 - x:x1 - x][..., None].astype(np.float32)
    p = piece[y0 - y:y1 - y, x0 - x:x1 - x].astype(np.float32)
    rgb[y0:y1, x0:x1] = np.clip(rgb[y0:y1, x0:x1] * (1 - a) + p * a + 0.5, 0, 255).astype(np.uint8)
    return rgb


def clean_edge(rgb, m, q):
    """The cut-out's own colours up to its edge, without a fringe of the old background."""
    part, a = rgb[q[1]:q[3], q[0]:q[2]], m[q[1]:q[3], q[0]:q[2]]
    sure = (a > 0.93).astype(np.uint8)
    if sure.sum() < 20:
        return part.copy(), a
    _, near = cv2.distanceTransformWithLabels(1 - sure, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.where(sure > 0)
    table = np.zeros((near.max() + 1, 3), np.uint8)
    table[near[ys, xs]] = part[ys, xs]
    solid = table[near]
    k = np.clip((a - 0.6) / 0.33, 0, 1)[..., None]
    return np.clip(part * k + solid * (1 - k) + 0.5, 0, 255).astype(np.uint8), a


# ---------------------------------------------------------------- the changes


class Photo:
    def __init__(self, rgb):
        self.rgb, self.masks, self.alpha, self.notes = rgb, {}, None, []
        self.touched = np.zeros(rgb.shape[:2], bool)  # what may differ from the original at the end
        self.moved = False  # the page itself changed (crop, rotate…): then there is nothing to compare

    def get(self, name, key="what"):
        if name not in self.masks:
            stop(f'"{key}": "{name}" isn\'t in objects ({", ".join(self.masks) or "none given"}). Add it there with its box.')
        return self.masks[name]

    def over(self, names, before):
        """Things that stand in front: laid back on top, from the photo as it was."""
        for n in names:
            m = self.get(n, "behind")
            a = m[..., None]
            self.rgb = np.clip(self.rgb * (1 - a) + before * a + 0.5, 0, 255).astype(np.uint8)

    def move(self, c, keep_old=False):
        m = self.get(c.get("what"))
        H, W = m.shape
        q = bbox(m)
        front = [str(x) for x in (c.get("behind") if isinstance(c.get("behind"), list) else [c["behind"]] if c.get("behind") else [])]
        if c.get("what") in front:
            stop("An object can't be behind itself.")
        dx, dy = round(float(c.get("right") or 0) * W / 100), round(float(c.get("down") or 0) * H / 100)
        k = float(c.get("scale") or 1)
        if not 0.1 <= k <= 5:
            stop("scale must be between 0.1 and 5.")
        if not dx and not dy and abs(k - 1) < 0.005 and not front:
            stop(f'Say where "{c.get("what")}" goes: right and down in percent (minus for left and up), or scale.')
        before = self.rgb.copy()
        piece, a = clean_edge(before, m, q)
        if front:
            # Parts of it that other things already hid can't be seen, so they can't be shown at the new place.
            hid = sum(float((cv2.dilate((self.get(f, "behind") > 0.5).astype(np.uint8), np.ones((9, 9), np.uint8))[q[1]:q[3], q[0]:q[2]] * cv2.dilate((a > 0.5).astype(np.uint8), np.ones((9, 9), np.uint8))).sum()) for f in front)
            if hid > 0.01 * (a > 0.5).sum():
                self.notes.append(f'"{c.get("what")}" was partly hidden before; the hidden part is unknown, so check its edge at the new place')
        if not keep_old:
            r = max(3, round(max(H, W) * 0.004))
            hole = cv2.dilate((m > 0.04).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)))
            for n, o in self.masks.items():
                if n != c.get("what"):
                    hole[o > 0.5] = 0  # neighbours keep their own pixels
            self.rgb = fill(self.rgb, hole, [o for n, o in self.masks.items() if n != c.get("what")])
            self.touched |= cv2.dilate(hole, np.ones((9, 9), np.uint8)) > 0
        w, h = max(1, round((q[2] - q[0]) * k)), max(1, round((q[3] - q[1]) * k))
        if k != 1:
            how = cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC
            piece, a = cv2.resize(piece, (w, h), interpolation=how), np.clip(cv2.resize(a, (w, h), interpolation=how), 0, 1)
        # Larger or smaller from its foot, so it keeps standing where it stands.
        x, y = round((q[0] + q[2]) / 2 - w / 2) + dx, q[3] - h + dy
        seen = max(0, min(W, x + w) - max(0, x)) * max(0, min(H, y + h) - max(0, y)) / (w * h)
        edge = q[0] <= 1 or q[1] <= 1 or q[2] >= W - 1 or q[3] >= H - 1
        if seen < 0.5:
            stop(f'NOT SAVED: "{c.get("what")}" would leave the photo. Move it less.')
        if seen < 0.98 and not edge:
            self.notes.append(f'part of "{c.get("what")}" is outside the photo now')
        if edge and (dx or dy):
            self.notes.append(f'"{c.get("what")}" was cut by the edge of the photo; the missing part can\'t be shown')
        self.rgb = lay(self.rgb, piece, a, (x, y))
        new = np.zeros((H, W), np.float32)
        x0, y0, x1, y1 = max(0, x), max(0, y), min(W, x + w), min(H, y + h)
        new[y0:y1, x0:x1] = a[y0 - y:y1 - y, x0 - x:x1 - x]
        if front:
            shown = new.copy()
            for f in front:
                shown *= 1 - self.get(f, "behind")
            if shown.sum() < 0.03 * new.sum():
                stop(f'NOT SAVED: "{c.get("what")}" would be hidden completely. Move it less.')
            self.over(front, before)
        self.touched |= new > 0
        self.masks[c["what"] + (" copy" if keep_old else "")] = new

    def remove(self, c):
        m = self.get(c.get("what"))
        H, W = m.shape
        r = max(4, round(max(H, W) * 0.006))
        hole = cv2.dilate((m > 0.04).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)))
        for n, o in self.masks.items():
            if n != c.get("what"):
                hole[o > 0.5] = 0
        if hole.mean() > 0.35:
            self.notes.append("what was removed is large, so much of the background is a guess")
        self.rgb = fill(self.rgb, hole, [o for n, o in self.masks.items() if n != c.get("what")])
        self.touched |= cv2.dilate(hole, np.ones((9, 9), np.uint8)) > 0
        del self.masks[c["what"]]

    def put(self, c):
        H, W = self.rgb.shape[:2]
        q = box_px(c.get("box"), W, H)
        im = load(c.get("image") or "")
        im = im.convert("RGBA")
        w, h = q[2] - q[0], q[3] - q[1]
        fit = c.get("fit") or "contain"
        if fit == "stretch":
            im = im.resize((w, h), Image.LANCZOS)
        else:
            k = (min if fit == "contain" else max)(w / im.width, h / im.height)
            im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
            if fit == "cover":
                im = im.crop(((im.width - w) // 2, (im.height - h) // 2, (im.width - w) // 2 + w, (im.height - h) // 2 + h))
        p = np.array(im)
        a = p[..., 3].astype(np.float32) / 255 * float(c.get("opacity") or 1)
        at = (q[0] + (w - im.width) // 2, q[1] + (h - im.height) // 2)
        before = self.rgb.copy()
        self.rgb = lay(self.rgb, p[..., :3], a, at)
        front = c.get("behind") if isinstance(c.get("behind"), list) else [c["behind"]] if c.get("behind") else []
        if front:
            self.over([str(f) for f in front], before)
        self.touched[max(0, at[1]):at[1] + im.height, max(0, at[0]):at[0] + im.width] = True

    def area(self, c):
        """Where a change applies: an object, everything but some objects, or the whole photo."""
        if c.get("what"):
            return self.get(c["what"])
        if c.get("keep"):
            m = np.zeros(self.rgb.shape[:2], np.float32)
            for n in c["keep"] if isinstance(c["keep"], list) else [c["keep"]]:
                m = np.maximum(m, self.get(str(n), "keep"))
            return 1 - m
        return None

    def blend(self, new, m):
        if m is None:
            self.rgb = np.clip(new + 0.5, 0, 255).astype(np.uint8)
            self.touched[:] = True
            return
        a = m[..., None]
        self.rgb = np.where(a > 0.004, np.clip(self.rgb * (1 - a) + new * a + 0.5, 0, 255), self.rgb).astype(np.uint8)
        self.touched |= m > 0.004

    def adjust(self, c):
        v = {k: max(-100.0, min(100.0, float(c.get(k) or 0))) for k in ("light", "contrast", "color", "warm", "sharp")}
        if not any(v.values()):
            stop("adjust: give light, contrast, color, warm or sharp (-100 to 100).")
        f = self.rgb.astype(np.float32) / 255
        if v["light"]:
            f = np.power(np.clip(f, 0, 1), 2 ** (-v["light"] / 70))
        if v["contrast"]:
            f = np.clip((f - 0.5) * (1 + v["contrast"] / 100) + 0.5, 0, 1)
        if v["warm"]:
            f = f * (1 + np.array([1, 0.15, -1], np.float32) * v["warm"] / 500)
        if v["color"]:
            g = (f * [0.299, 0.587, 0.114]).sum(axis=2, keepdims=True)
            f = g + (f - g) * (1 + v["color"] / 100)
        f = np.clip(f, 0, 1).astype(np.float32)
        if v["sharp"]:
            s = max(0.8, max(f.shape[:2]) / 1800)
            soft = cv2.GaussianBlur(f, (0, 0), s)
            f = f + (f - soft) * v["sharp"] / 60 if v["sharp"] > 0 else f + (soft - f) * -v["sharp"] / 100
        self.blend(np.clip(f, 0, 1) * 255, self.area(c))

    def recolor(self, c):
        x = re.fullmatch(r"#?([0-9a-fA-F]{6})", str(c.get("color") or ""))
        if not x:
            stop("recolor: write the colour like #1a2b3c.")
        m = self.get(c.get("what"))
        want = cv2.cvtColor(np.uint8([[[int(x[1][i:i + 2], 16) for i in (0, 2, 4)]]]).astype(np.float32) / 255, cv2.COLOR_RGB2LAB)[0, 0]
        lab = cv2.cvtColor(self.rgb.astype(np.float32) / 255, cv2.COLOR_RGB2LAB)
        on = m > 0.6
        mid = float(np.median(lab[..., 0][on]))
        out = lab.copy()
        # Folds, shadows and shine stay: only the colour changes, and how light it is on the whole.
        l = lab[..., 0] - mid
        room = 0.45 + 0.55 * min(1.0, min(want[0], 100 - want[0]) / 35)
        out[..., 0] = np.clip(want[0] + l * room, 0, 100)
        fade = np.clip(1 - np.maximum(0, lab[..., 0] - mid - 35) / 40, 0.15, 1)
        out[..., 1], out[..., 2] = want[1] * fade, want[2] * fade
        # Only what has the object's own colour: a black lens, a chrome edge or a stand on it stay as they are.
        ab = [float(np.median(lab[..., i][on])) for i in (1, 2)]
        own = float(np.hypot(*ab))
        if own > 14:
            along = (lab[..., 1] * ab[0] + lab[..., 2] * ab[1]) / own
            like = np.clip((along / own - 0.18) / 0.3, 0, 1)
        else:
            like = np.clip((55 - np.abs(lab[..., 0] - mid)) / 20, 0, 1)
        like = cv2.GaussianBlur(like.astype(np.float32), (0, 0), max(0.6, max(m.shape) / 3000))
        m = m * like
        self.blend(np.clip(cv2.cvtColor(out.astype(np.float32), cv2.COLOR_LAB2RGB), 0, 1) * 255, m)

    def blur(self, c, back=False):
        a = max(5.0, min(100.0, float(c.get("amount") or 50)))
        if back:
            m = self.area({"keep": c.get("keep") or stop("blur_background: keep: which objects stay sharp?")})
        else:
            m = self.area(c)
        s = a / 100 * max(self.rgb.shape[:2]) * (0.018 if back else 0.03)
        f = self.rgb.astype(np.float32)
        if back:
            # The sharp object must not bleed into the soft background around it.
            w = np.clip(m, 0, 1)[..., None] + 1e-3
            new = cv2.GaussianBlur(f * w, (0, 0), s) / cv2.GaussianBlur(w[..., 0], (0, 0), s)[..., None]
        else:
            new = cv2.GaussianBlur(f, (0, 0), s)
            if m is not None:
                m = np.minimum(m, cv2.GaussianBlur(m, (0, 0), max(1.0, s * 0.8)) * 1.3).clip(0, 1)  # no hard rim
        self.blend(new, m)

    def background(self, c):
        keep = 1 - self.area({"keep": c.get("keep") or stop("background: keep: which objects stay?")})
        H, W = keep.shape
        q = [0, 0, W, H]
        piece, a = clean_edge(self.rgb, keep, q)
        if str(c.get("color")).lower() == "transparent":
            self.rgb, self.alpha = piece, a
        else:
            if c.get("image"):
                im = ImageOps.fit(load(c["image"]).convert("RGB"), (W, H), Image.LANCZOS)
                page = np.array(im)
            else:
                x = re.fullmatch(r"#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})", str(c.get("color") or ""))
                if not x:
                    stop('background: give "color": "#ffffff" or "transparent", or "image".')
                v = x[1] if len(x[1]) == 6 else "".join(d * 2 for d in x[1])
                page = np.full((H, W, 3), [int(v[i:i + 2], 16) for i in (0, 2, 4)], np.uint8)
            self.rgb = lay(page, piece, a, (0, 0))
        self.touched |= keep < 1

    def frame(self, c):
        """Changes of the page itself."""
        H, W = self.rgb.shape[:2]
        d = c["do"]
        all_ = [self.rgb] + list(self.masks.values()) + ([self.alpha] if self.alpha is not None else [])
        if d == "crop":
            q = box_px(c.get("box"), W, H)
            f = lambda v: v[q[1]:q[3], q[0]:q[2]].copy()
        elif d == "flip":
            f = lambda v: v[:, ::-1].copy()
        elif d == "resize":
            w = int(c.get("width") or round(W * float(c.get("height") or 0) / H))
            if not 16 <= w <= 12000:
                stop("resize: give width or height in pixels (16 to 12000).")
            if w > W * 1.05:
                self.notes.append("made larger than the original: it doesn't get more detail by that")
            f = lambda v: cv2.resize(v, (w, max(1, round(H * w / W))), interpolation=cv2.INTER_AREA if w < W else cv2.INTER_LANCZOS4)
        else:
            g = float(c.get("degrees") or 0)
            if not g:
                stop("rotate: give degrees (90 turns clockwise; small numbers straighten).")
            if g % 90 == 0:
                f = lambda v: np.rot90(v, int(-g / 90) % 4).copy()
            else:
                if abs(g) > 45:
                    stop("rotate: use 90, 180, 270, or up to 45 to straighten.")
                M = cv2.getRotationMatrix2D((W / 2, H / 2), -g, 1)
                t = np.radians(abs(g))
                k = min(W / (W * np.cos(t) + H * np.sin(t)), H / (W * np.sin(t) + H * np.cos(t)))
                w, h = int(W * k), int(H * k)
                f = lambda v: cv2.warpAffine(v, M, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)[(H - h) // 2:(H - h) // 2 + h, (W - w) // 2:(W - w) // 2 + w].copy()
                self.notes.append("straightened, so a little of the edges is gone")
        self.rgb = f(all_[0])
        for i, n in enumerate(list(self.masks)):
            self.masks[n] = np.clip(f(all_[1 + i]), 0, 1)
        if self.alpha is not None:
            self.alpha = np.clip(f(all_[-1]), 0, 1)
        self.moved = True


def cmd_edit(a):
    im = load(a.file)
    has = np.array(im.convert("RGBA"))[..., 3] if im.mode in ("RGBA", "LA", "P") else None
    rgb = rgb_of(im)
    try:
        job = json.load(open(a.job))
    except Exception:
        stop("The job isn't valid json.")
    changes = job.get("changes") or []
    if not changes:
        stop("There is nothing in changes.")
    p = Photo(rgb.copy())
    if has is not None and has.min() < 250:
        p.alpha = has.astype(np.float32) / 255
    H, W = rgb.shape[:2]
    objects = job.get("objects") or {}
    for name, o in objects.items():
        p.masks[str(name)] = select(rgb, name, o, any(c.get("what") == name and c.get("do") in ("move", "copy", "remove") for c in changes))
    # Two objects can't own the same pixels: what stands in front keeps them, else the smaller one.
    front = {str(f) for c in changes for f in (c.get("behind") if isinstance(c.get("behind"), list) else [c.get("behind")]) if f}
    names = sorted(p.masks, key=lambda n: (n not in front, p.masks[n].sum()))
    for i, n in enumerate(names):
        for o in names[i + 1:]:
            p.masks[o] = np.clip(p.masks[o] - p.masks[n], 0, 1)
    first = {n: m.copy() for n, m in p.masks.items()}
    picked(rgb, first)
    do = {"move": p.move, "copy": lambda c: p.move(c, True), "remove": p.remove, "put": p.put, "adjust": p.adjust, "recolor": p.recolor, "blur": p.blur,
          "blur_background": lambda c: p.blur(c, True), "background": p.background, "crop": p.frame, "rotate": p.frame, "flip": p.frame, "resize": p.frame}
    for c in changes:
        d = str(c.get("do"))
        if d not in do:
            stop(f'"{d}" isn\'t a change. There are: {", ".join(do)}.')
        do[d](c)
    # The promise, checked: outside the change every pixel is the photo's own.
    said = "the page itself was changed as asked; its pixels are the photo's own"
    if not p.moved:
        off = np.abs(p.rgb.astype(int) - rgb.astype(int)).max(axis=2) > 0
        if (off & ~p.touched).any():
            print(json.dumps({"NOT SAVED": ["something outside the change became different"]}))
            sys.exit(1)
        if not off.any() and p.alpha is None:
            print(json.dumps({"NOT SAVED": ["the photo looks exactly as before; check the boxes and the numbers"]}))
            sys.exit(1)
        same = 100 * (1 - off.mean())
        said = f"{same:.1f}% of the photo is untouched, pixel by pixel; same size {W}×{H}"
    png = p.alpha is not None or os.path.splitext(a.file)[1].lower() == ".png"
    out = f"{a.name}.{'png' if png else 'jpg'}"
    res = Image.fromarray(p.rgb)
    if p.alpha is not None:
        res.putalpha(Image.fromarray((np.clip(p.alpha, 0, 1) * 255 + 0.5).astype(np.uint8)))
    extra = {k: im.info[k] for k in ("icc_profile",) if im.info.get(k)}
    res.save(out, **({"quality": 97, "subsampling": 0} if not png else {}), **extra)
    if not png and os.path.getsize(out) > 24_000_000:
        res.save(out, quality=92, **extra)
    show(rgb, np.array(res.convert("RGB")) if p.alpha is None else checker(p.rgb, p.alpha), p)
    open("made.txt", "w").write(out + "\n")
    print(json.dumps({"saved": [out], "size": [res.width, res.height], "objects": {n: pct(bbox(m, 0.5) or [0, 0, 1, 1], W, H) for n, m in first.items()}, **({"notes": p.notes} if p.notes else {}), "check": said, "look_at": ["compare.png", "picked.png"]}, ensure_ascii=False))


def checker(rgb, a):
    H, W = a.shape
    y, x = np.mgrid[0:H, 0:W]
    s = max(8, max(H, W) // 80)
    b = np.where(((x // s + y // s) % 2)[..., None] > 0, 235, 200).astype(np.float32)
    return np.clip(rgb * a[..., None] + b * (1 - a[..., None]), 0, 255).astype(np.uint8)


def label(im, text, at, col=(0, 90, 255)):
    d = ImageDraw.Draw(im)
    try:
        f = ImageFont.truetype(next(p for p in ("/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf") if os.path.exists(p)), 20)
    except StopIteration:
        f = ImageFont.load_default(20)
    w = d.textlength(text, font=f)
    d.rectangle([at[0], at[1], at[0] + w + 10, at[1] + 26], fill=col)
    d.text((at[0] + 5, at[1] + 1), text, fill="white", font=f)


def picked(rgb, masks):
    """What was cut out, coloured, so a wrong cut is seen at once."""
    if not masks:
        return
    f = rgb.astype(np.float32) * 0.55 + 90
    cols = [(255, 60, 60), (40, 140, 255), (40, 200, 90), (255, 170, 0), (200, 80, 255), (0, 200, 200)]
    for (n, m), c in zip(masks.items(), cols * 4):
        a = m[..., None]
        f = f * (1 - a) + (rgb * 0.62 + np.array(c) * 0.38) * a
    im = Image.fromarray(np.clip(f, 0, 255).astype(np.uint8))
    k = min(1, 1200 / max(im.size))
    im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    for (n, m), c in zip(masks.items(), cols * 4):
        q = bbox(m, 0.5)
        if q:
            label(im, str(n), (max(0, q[0] * k), max(0, q[1] * k - 28)), c)
    im.save("picked.png")


def show(old, new, p):
    """Before and after side by side, from close by when the change is small."""
    a, b = Image.fromarray(old), Image.fromarray(new)
    if not p.moved and a.size == b.size:
        q = bbox(p.touched.astype(np.float32), 0.5)
        if q and (q[2] - q[0]) * (q[3] - q[1]) < 0.55 * a.width * a.height:
            mx, my = int((q[2] - q[0]) * 0.2) + 20, int((q[3] - q[1]) * 0.2) + 20
            q = (max(0, q[0] - mx), max(0, q[1] - my), min(a.width, q[2] + mx), min(a.height, q[3] + my))
            a, b = a.crop(q), b.crop(q)
    wide = a.width >= a.height * 1.3
    for i in (a, b):
        i.thumbnail((1400, 900) if wide else (760, 1300), Image.LANCZOS)
    s = Image.new("RGB", (max(a.width, b.width), a.height + b.height + 12) if wide else (a.width + b.width + 12, max(a.height, b.height)), "white")
    s.paste(a, (0, 0))
    s.paste(b, (0, a.height + 12) if wide else (a.width + 12, 0))
    label(s, "before", (6, 6), (90, 90, 90))
    label(s, "after", (6, a.height + 18) if wide else (a.width + 18, 6))
    s.save("compare.png")
    f = Image.fromarray(new)
    f.thumbnail((1400, 1400))
    f.save("after.png")


# ---------------------------------------------------------------- looking


def align(small, big):
    """Where a marked or cut screenshot lies on the photo (a matrix), or None."""
    k = min(1, 1600 / max(big.shape[:2]))
    B = cv2.resize(cv2.cvtColor(big, cv2.COLOR_RGB2GRAY), None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    j = min(1, 1600 / max(small.shape[:2]))
    S = cv2.resize(cv2.cvtColor(small, cv2.COLOR_RGB2GRAY), None, fx=j, fy=j, interpolation=cv2.INTER_AREA)
    f = cv2.SIFT_create(4000)
    (ka, da), (kb, db) = f.detectAndCompute(S, None), f.detectAndCompute(B, None)
    if da is None or db is None or len(ka) < 8 or len(kb) < 8:
        return None
    good = [m for m, n in (x for x in cv2.BFMatcher().knnMatch(da, db, k=2) if len(x) == 2) if m.distance < 0.72 * n.distance]
    if len(good) < 12:
        return None
    A, on = cv2.estimateAffinePartial2D(np.float32([ka[m.queryIdx].pt for m in good]) / j, np.float32([kb[m.trainIdx].pt for m in good]) / k, ransacReprojThreshold=6 / k)
    return A if A is not None and on.sum() >= 10 else None


def marks(copy, rgb):
    """Red lines somebody drew on a copy, as boxes on the photo (in percent)."""
    A = align(copy, rgb)
    H, W = rgb.shape[:2]
    if A is None:
        return None
    # What is red on the copy but not on the photo underneath.
    under = cv2.warpAffine(rgb, cv2.invertAffineTransform(A), (copy.shape[1], copy.shape[0]), flags=cv2.INTER_AREA, borderValue=(255, 255, 255))
    red = lambda v: (v[..., 0].astype(int) > 120) & (v[..., 0].astype(int) - np.maximum(v[..., 1], v[..., 2]).astype(int) > 55)
    on = (red(copy) & (np.abs(copy.astype(int) - under.astype(int)).max(axis=2) > 45)).astype(np.uint8)
    on = cv2.morphologyEx(on, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(on, connectivity=8)
    out = []
    for i in sorted(range(1, n), key=lambda i: -(st[i, 2] * st[i, 3]))[:6]:
        x, y, w, h, area = st[i]
        if w * h < 0.0015 * copy.shape[0] * copy.shape[1] or area < 40:
            continue
        c = cv2.transform(np.float32([[[x, y], [x + w, y + h]]]), A)[0]
        q = [max(0, c[0][0]), max(0, c[0][1]), min(W, c[1][0]), min(H, c[1][1])]
        if q[2] - q[0] > 5 and q[3] - q[1] > 5:
            out.append(pct(q, W, H))
    return out


def cmd_look(a):
    im = load(a.file)
    rgb = rgb_of(im)
    H, W = rgb.shape[:2]
    res = {"file": a.file, "pixels": [W, H]}
    found = []
    if a.marked:
        found = marks(rgb_of(load(a.marked)), rgb)
        res["marks"] = [f"{chr(65 + i)} = box {b}" for i, b in enumerate(found)] if found else "no red mark could be read from the marked copy: find the place yourself on the grid"
        found = found or []
    v = Image.fromarray(rgb)
    v.thumbnail((1500, 1500), Image.LANCZOS)
    if max(v.size) < 1000:
        k = 1000 / max(v.size)
        v = v.resize((round(v.width * k), round(v.height * k)), Image.LANCZOS)
    d = ImageDraw.Draw(v, "RGBA")
    try:
        f = ImageFont.truetype(next(p for p in ("/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf") if os.path.exists(p)), 15)
    except StopIteration:
        f = ImageFont.load_default(15)
    for i in range(0, 100, 5):
        for ax in (0, 1):
            p = (v.width if ax == 0 else v.height) * i / 100
            ln = [(p, 0), (p, v.height)] if ax == 0 else [(0, p), (v.width, p)]
            d.line(ln, fill=(0, 0, 0, 120 if i % 10 == 0 else 40), width=1)
            d.line([(x + 1, y + 1) for x, y in ln], fill=(255, 255, 255, 150 if i % 10 == 0 else 50), width=1)
            if i % 10 == 0 and i:
                for at in ([(p + 2, 1), (p + 2, v.height - 20)] if ax == 0 else [(1, p + 1), (v.width - 24, p + 1)]):
                    d.rectangle([at, (at[0] + 21, at[1] + 18)], fill=(0, 0, 0, 190))
                    d.text((at[0] + 2, at[1]), str(i), fill=(255, 255, 255, 255), font=f)
    for i, b in enumerate(found):
        q = [b[0] * v.width / 100, b[1] * v.height / 100, b[2] * v.width / 100, b[3] * v.height / 100]
        d.rectangle(q, outline=(255, 0, 0, 255), width=3)
        label(v, chr(65 + i), (q[0], max(0, q[1] - 26)), (255, 0, 0))
    v.save("preview.png")
    res["preview"] = "preview.png (numbers = percent of the photo; from left and from top)"
    print(json.dumps(res, ensure_ascii=False))


def cmd_patch(a):
    """An ai model gives back a new, smaller drawing of everything; only the part that was to change is used."""
    im = load(a.file)
    old = rgb_of(im)
    new = rgb_of(load(a.new))
    H, W = old.shape[:2]
    A = align(new, old)
    if A is not None:
        s, r = float(np.hypot(A[0, 0], A[1, 0])), float(np.degrees(np.arctan2(A[1, 0], A[0, 0])))
        fair = 0.5 < s / (W / new.shape[1]) < 2 and abs(r) < 8
        A = A if fair else None
    if A is None:
        print(json.dumps({"whole": True, "why": "the new picture doesn't lie on the original"}))
        return
    up = cv2.warpAffine(new, A, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    inside = cv2.warpAffine(np.ones(new.shape[:2], np.uint8), A, (W, H), flags=cv2.INTER_NEAREST) > 0
    k = min(1, 900 / max(H, W))
    sm = lambda v: cv2.GaussianBlur(cv2.resize(v, None, fx=k, fy=k, interpolation=cv2.INTER_AREA), (0, 0), 2.2)
    x, y = (cv2.cvtColor(sm(v).astype(np.float32) / 255, cv2.COLOR_RGB2LAB) for v in (old, up))
    d = y - x
    ok = cv2.resize(inside.astype(np.uint8), (x.shape[1], x.shape[0]), interpolation=cv2.INTER_NEAREST) > 0
    # Such models shift all colours a little; that isn't a change somebody asked for.
    d -= np.median(d[ok], axis=0)
    e = np.sqrt((d * d).sum(axis=2))
    # Edges move by a hair between two drawings: compare each point with its surroundings, not only itself.
    lo, hi = cv2.erode(x, np.ones((7, 7), np.uint8)), cv2.dilate(x, np.ones((7, 7), np.uint8))
    yy = y - np.median((y - x)[ok], axis=0)
    e = np.minimum(e, np.sqrt((np.maximum(0, np.maximum(lo - yy, yy - hi)) ** 2).sum(axis=2)) + 0.35 * e)
    m = ((e > 9) & ok).astype(np.uint8)
    if a.area:
        q = [int(float(v) * z / 100) for v, z in zip(re.split(r"[,\s]+", a.area.strip("[] ")), (x.shape[1], x.shape[0]) * 2)]
        g = np.zeros_like(m)
        px, py = int(0.06 * x.shape[1]), int(0.06 * x.shape[0])
        g[max(0, q[1] - py):q[3] + py, max(0, q[0] - px):q[2] + px] = 1
        m &= g
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    if n < 2:
        print(json.dumps({"NOT SAVED": ["the new picture shows no clear change against the original"]}))
        sys.exit(1)
    weight = [float(e[lab == i].sum()) if i else 0 for i in range(n)]
    keep = [i for i in range(1, n) if weight[i] > 0.12 * max(weight)]
    m = np.isin(lab, keep).astype(np.uint8)
    c = [cv2.convexHull(h) for h in cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0]]
    full = np.zeros_like(m)
    for h in cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0]:
        cv2.drawContours(full, [h], -1, 1, -1)
    m = cv2.dilate(full, np.ones((13, 13), np.uint8))
    if m.mean() > 0.62:
        print(json.dumps({"whole": True, "why": f"the change covers {round(m.mean() * 100)}% of the photo"}))
        return
    s = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 4)
    s = np.clip((s - 0.15) / 0.7, 0, 1)
    s = cv2.resize(s, (W, H), interpolation=cv2.INTER_LINEAR) * inside
    # The patch takes on the light and colour of the photo around it.
    ring = (cv2.resize(cv2.dilate(m, np.ones((31, 31), np.uint8)), (W, H), interpolation=cv2.INTER_NEAREST) > 0) & (s < 0.02) & inside
    f = up.astype(np.float32)
    if ring.sum() > 500:
        f += np.clip(np.median(old[ring].astype(np.float32) - f[ring], axis=0), -25, 25)
        g = grain(old.astype(np.float32), ring) - grain(f, ring)
        if g > 0.3:
            f += np.random.default_rng(7).normal(0, 1, (H, W, 1)).astype(np.float32) * min(3, g)
    z = s[..., None]
    out = np.where(z > 0.004, np.clip(old * (1 - z) + f * z + 0.5, 0, 255), old).astype(np.uint8)
    png = os.path.splitext(a.out)[1].lower() == ".png"
    Image.fromarray(out).save(a.out, **({} if png else {"quality": 97, "subsampling": 0}), **({"icc_profile": im.info["icc_profile"]} if im.info.get("icc_profile") else {}))
    kept = float((out == old).all(axis=2).mean()) * 100
    q = bbox(s, 0.5)
    print(json.dumps({"saved": a.out, "size": [W, H], "changed_box": pct(q, W, H) if q else None, "untouched_percent": round(kept, 1)}))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    q = s.add_parser("look")
    q.add_argument("file")
    q.add_argument("--marked")
    q = s.add_parser("edit")
    q.add_argument("file")
    q.add_argument("job")
    q.add_argument("--name", default="photo")
    q = s.add_parser("patch")
    q.add_argument("file")
    q.add_argument("new")
    q.add_argument("-o", "--out", required=True)
    q.add_argument("--area")
    a = p.parse_args()
    {"look": cmd_look, "edit": cmd_edit, "patch": cmd_patch}[a.cmd](a)


if __name__ == "__main__":
    main()
