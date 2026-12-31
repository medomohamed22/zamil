"""Ready layouts for make.py. Each turns plain fields into layers; every layer can be adjusted afterwards by its id."""
import re
import sys

RTL = re.compile(r"[\u0590-\u08ff\ufb50-\ufeff]")


def stop(msg):
    print(msg)
    sys.exit(1)


def T(i, text, x, y, w, h, size, font, color, align="center", **k):
    return {"id": i, "type": "text", "text": text, "x": x, "y": y, "w": w, "h": h, "size": size, "font": font, "color": color, "align": align, **k}


def R(i, x, y, w, h, fill, **k):
    return {"id": i, "type": "rect", "x": x, "y": y, "w": w, "h": h, "fill": fill, **k}


def light(c):
    c = c.lstrip("#")
    r, g, b = (int(c[i:i + 2], 16) for i in (0, 2, 4))
    return 0.299 * r + 0.587 * g + 0.114 * b > 150


def mix(a, b, t):
    a, b = a.lstrip("#"), b.lstrip("#")
    return "#" + "".join("%02x" % round(int(a[i:i + 2], 16) * (1 - t) + int(b[i:i + 2], 16) * t) for i in (0, 2, 4))


def shine(c):
    c = c.lstrip("#")
    v = [int(c[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    v = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in v]
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]


def ratio(a, b):
    x, y = sorted((shine(a), shine(b)), reverse=True)
    return (x + 0.05) / (y + 0.05)


def read_on(c, bg, least=4.6):
    """The same colour, made darker or lighter until it reads well on this background."""
    to = "#000000" if ratio("#000000", bg) > ratio("#ffffff", bg) else "#ffffff"
    for i in range(21):
        v = mix(c, to, i / 20)
        if ratio(v, bg) >= least:
            return v
    return to


def best(bg):
    return "#ffffff" if ratio("#ffffff", bg) >= 3.6 or ratio("#ffffff", bg) > ratio("#111111", bg) else "#111111"


def single(f):
    """The same words twice on one page look like a mistake: the smaller place gives way."""
    n = lambda v: re.sub(r"[\W_]+", "", str(v or "")).lower()
    top = n(f.get("title"))
    for k in ("subtitle", "kicker", "intro", "body"):
        others = [top] + [n(f.get(o)) for o in ("organization", "subtitle", "date", "place", "name") if o != k]
        if n(f.get(k)) and any(n(f[k]) == o or (o == top and n(f[k]) in o) for o in others if o):
            f[k] = " "
    if top and not f.get("subtitle") and "appreciation" in top + n(f.get("title")) or (f.get("title") and "subtitle" not in f):
        f["subtitle"] = " "  # the usual second line belongs to the usual title
    if isinstance(f.get("details"), list):
        foot = n(f"{f.get('date', '')}{f.get('place', '')}")
        rest = [d for d in f["details"] if n(d) and n(d) not in foot and n(d) not in (top, n(f.get("subtitle")), n(f.get("cta")))]
        f["details"] = list(dict.fromkeys(map(str, rest)))
    return f


class Fields:
    def __init__(self, spec, colors, style):
        self.f = single(dict(spec.get("fields") or {}))
        self.ar = any(RTL.search(str(v)) for v in self.f.values()) if spec.get("arabic") is None else bool(spec["arabic"])
        c = {**colors, **{k: v for k, v in (spec.get("colors") or {}).items() if v}}
        for k, v in c.items():
            if not re.fullmatch(r"#?[0-9a-fA-F]{6}", str(v)):
                stop(f'colors.{k}: "{v}" is not a colour. Write it like #1a2b3c.')
        self.c = {k: "#" + str(v).lstrip("#") for k, v in c.items()}
        self.style = style
        self.logo, self.photo = spec.get("logo"), spec.get("photo")
        self.out = []

    def get(self, k, en="", ar=""):
        v = self.f.get(k)
        return str(v).strip() if v not in (None, "") else (ar if self.ar else en)

    def need(self, k, what):
        v = self.get(k)
        if not v:
            stop(f'fields.{k} is missing ({what}). Write it as the user gave it; for an empty template write a placeholder there yourself.')
        return v

    def add(self, *ls):
        self.out += [l for l in ls if l and (l["type"] != "text" or str(l["text"]).strip())]


def certificate(s, st):
    W, H = 297, 210
    base = {1: {"main": "#1f2d4d", "accent": "#b08d3c", "background": "#fffdf6"}, 2: {"main": "#14171f", "accent": "#d9a441", "background": "#f7f7f5"}}[st]
    f = Fields(s, base, st)
    m, a, bg = f.c["main"], f.c["accent"], f.c["background"]
    soft = read_on(mix(m, bg, 0.25), bg)
    head = "Amiri Bold" if f.ar else "Cinzel"
    text = "Amiri" if f.ar else "EB Garamond"
    name = "Aref Ruqaa" if RTL.search(f.get("name", "", "اسم")) else "Great Vibes"
    if st == 1:
        f.add(R("frame", 8, 8, W - 16, H - 16, None, stroke=a, strokeWidth=1.1), R("frame2", 11, 11, W - 22, H - 22, None, stroke=m, strokeWidth=0.3))
        for i, (x, y) in enumerate(((8, 8), (W - 8, 8), (8, H - 8), (W - 8, H - 8))):
            f.add({"id": f"corner{i + 1}", "type": "path", "x": x, "y": y, "fill": bg, "stroke": a, "strokeWidth": 0.6, "d": "M0 -7 L7 0 L0 7 L-7 0 Z"}, {"id": f"gem{i + 1}", "type": "path", "x": x, "y": y, "fill": a, "d": "M0 -3 L3 0 L0 3 L-3 0 Z"})
        x, w, top = 35, W - 70, 24
    else:
        f.add({"id": "panel", "type": "path", "x": 0, "y": 0, "fill": m, "d": f"M0 0 H58 L22 {H} H0 Z"}, {"id": "stripe", "type": "path", "x": 0, "y": 0, "fill": [a, mix(a, "#ffffff", 0.35)], "angle": 60, "d": f"M58 0 H70 L34 {H} H22 Z"},
              {"id": "panel2", "type": "path", "x": 0, "y": 0, "fill": m, "d": f"M{W} {H - 34} V{H} H{W - 60} Z"}, {"id": "stripe2", "type": "path", "x": 0, "y": 0, "fill": a, "d": f"M{W} {H - 39} V{H - 34} L{W - 60} {H} H{W - 69} Z"})
        x, w, top = 74, W - 74 - 20, 24
    cx = x + w / 2
    if f.logo:
        f.add({"id": "logo", "type": "image", "file": f.logo, "x": cx - 16, "y": top - 6, "w": 32, "h": 20, "fit": "contain"})
        top += 14
    else:
        org = f.get("organization")
        if org:
            f.add(T("organization", org, x, top - 6, w, 9, 14, text, soft, tracking=80))
            top += 4
    f.add(
        T("title", f.get("title", "CERTIFICATE", "شهادة"), x, top + 1, w, 21, 62 if f.ar else 46, head, m, tracking=60),
        T("subtitle", f.get("subtitle", "OF APPRECIATION", "شكر وتقدير"), x, top + 23, w, 10, 18, text, read_on(a, bg, 3.4), tracking=160),
        T("presented", f.get("presented", "This certificate is proudly presented to", "تُمنح هذه الشهادة إلى"), x, top + 42, w, 8, 14, text, soft),
        T("name", f.need("name", "who gets the certificate"), x + 6, top + 52, w - 12, 26, 50, name, m),
        {"id": "nameline", "type": "line", "x": cx - w * 0.32, "y": top + 81, "w": w * 0.64, "h": 0, "color": a, "strokeWidth": 0.4},
        T("body", f.get("body", "in recognition of outstanding work and dedication", "تقديراً لجهوده المتميزة وعطائه المستمر"), x + w * 0.1, top + 86, w * 0.8, 24, 14, text, soft, valign="top"),
    )
    y = H - 44 if st == 1 else H - 40
    half = w * 0.32
    left, right = (x + w * 0.04, x + w * 0.64) if st == 1 else (x + w * 0.0, x + w * 0.46)
    d, sg = f.get("date"), f.get("signer")
    a1, a2 = (right, left) if f.ar else (left, right)
    f.add(T("date", d, a1, y - 1, half, 9, 14, text, m), {"id": "dateline", "type": "line", "x": a1, "y": y + 10, "w": half, "h": 0, "color": soft, "strokeWidth": 0.3}, T("datelabel", f.get("date_label", "Date", "التاريخ"), a1, y + 11.5, half, 7, 11, text, soft),
          T("signer", sg, a2, y - 1, half, 9, 14, text, m), {"id": "signline", "type": "line", "x": a2, "y": y + 10, "w": half, "h": 0, "color": soft, "strokeWidth": 0.3}, T("signlabel", f.get("signer_title", "Signature", "التوقيع"), a2, y + 11.5, half, 7, 11, text, soft))
    return W, H, "mm", bg, f.out


def business_card(s, st):
    W, H = 90, 50
    base = {1: {"main": "#0f3d5c", "accent": "#f2a33a", "background": "#ffffff"}, 2: {"main": "#ffffff", "accent": "#c9a45c", "background": "#17191e"}}[st]
    f = Fields(s, base, st)
    m, a, bg = f.c["main"], f.c["accent"], f.c["background"]
    al = "right" if f.ar else "left"
    hf, tf = ("Cairo Bold", "Cairo") if f.ar else ("Montserrat Bold", "Montserrat")
    soft = mix(m, bg, 0.2 if light(bg) else 0.25)
    company = f.get("company")
    mark = f.get("mark") or "".join(re.sub(r"^ال(?=..)", "", w)[0] for w in re.findall(r"\S+", company or f.get("name", "Z", "ز")) if w.lower() not in ("the", "شركة", "مؤسسة", "مكتب", "محل"))[: 1 if f.ar else 2].upper()
    if st == 1:
        px = 0 if f.ar else W - 28
        on = best(m)
        f.add(R("panel", px, 0, 28, H, m), R("band", 28 if f.ar else px - 1.6, 0, 1.6, H, a))
        if f.logo:
            f.add({"id": "logo", "type": "image", "file": f.logo, "x": px + 5, "y": 9, "w": 18, "h": 18, "fit": "contain"})
        else:
            f.add({"id": "ring", "type": "ellipse", "x": px + 6.5, "y": 10, "w": 15, "h": 15, "fill": None, "stroke": a, "strokeWidth": 0.7}, T("mark", mark, px + 8, 11.5, 12, 12, 17, hf, on))
        f.add(T("company", company, px + 2.5, 29, 23, 13, 8.5, hf, on))
        x, w = (34 if f.ar else 6), W - 28 - 12
    else:
        f.add({"id": "shape", "type": "path", "x": 0, "y": 0, "fill": mix(bg, a, 0.16), "d": f"M{0 if f.ar else W} 0 V{H} H{26 if f.ar else W - 26} L{44 if f.ar else W - 44} 0 Z"}, R("rule", W - 6 - 12 if f.ar else 10 - 4, 23.6, 12, 0.7, a))
        if f.logo:
            f.add({"id": "logo", "type": "image", "file": f.logo, "x": 6 if f.ar else W - 22, "y": 6, "w": 16, "h": 14, "fit": "contain"})
        else:
            f.add(T("company", company, 5 if f.ar else W - 41, 4.5, 36, 7, 8.5, hf, read_on(a, bg), "left" if f.ar else "right"))
        x, w = 6, 74
    f.add(T("name", f.need("name", "whose card it is"), x, 7.5 if st == 1 else 12.5, w, 9, 14, hf, m, al), T("role", f.get("role"), x, 17 if st == 1 else 25.6, w, 6, 8.5, tf, read_on(a, bg), al))
    rows = [("phone", f.get("phone")), ("email", f.get("email")), ("website", f.get("website")), ("address", f.get("address"))]
    rows = [r for r in rows if r[1]][:4]
    y = 45 - 5 * len(rows)
    if st == 2:
        rows = rows[:3]
        y = 46 - 4.6 * len(rows)
    for k, v in rows:
        f.add(R(f"{k}dot", x + w - 1.6 if f.ar else x, y + 1.7, 1.6, 1.6, a), T(k, v, x if f.ar else x + 3.6, y, w - 3.6, 4.9, 7.6, tf, soft, al))
        y += 5 if st == 1 else 4.6
    return W, H, "mm", bg, f.out


def poster(s, st, W=297, H=420, unit="mm"):
    base = {1: {"main": "#101426", "accent": "#ff7a2f", "background": "#101426"}, 2: {"main": "#123b33", "accent": "#e2b04a", "background": "#f6f1e6"}, 3: {"main": "#ffffff", "accent": "#ffd23f", "background": "#1c2340"}}[st]
    f = Fields(s, base, st)
    m, a, bg = f.c["main"], f.c["accent"], f.c["background"]
    k = W / 297
    v = H / 420
    pt = (1 if unit == "mm" else 25.4 / 72) * k  # type sizes: points on paper, pixels on a screen
    al = "right" if f.ar else "left"
    hf, tf, sf = ("Cairo Black", "Cairo", "Cairo Bold") if f.ar else ("Montserrat ExtraBold", "Montserrat", "Montserrat Bold") if st != 2 else ("Playfair Display Bold", "Montserrat", "Montserrat SemiBold")
    X, w = 24 * k, W - 48 * k
    ink = read_on(m if light(bg) else "#ffffff", bg, 7)
    soft = mix(ink, bg, 0.22)
    cta = f.get("cta")
    details = f.f.get("details") or []
    details = [details] if isinstance(details, str) else [str(d) for d in details][:5]
    if st == 1:
        if f.photo:
            f.add({"id": "photo", "type": "image", "file": f.photo, "x": 0, "y": 0, "w": W, "h": 205 * v, "fit": "cover"}, R("fade", 0, 0, W, 206 * v, [bg, bg], opacity=0.12), R("bar", 0, 205 * v, W, 3 * k, a))
        else:
            f.add({"id": "sun", "type": "ellipse", "x": W * 0.38, "y": -W * 0.22, "w": W * 0.86, "h": W * 0.86, "fill": [a, mix(a, bg, 0.55)], "angle": 60}, {"id": "ring", "type": "ellipse", "x": W * 0.3, "y": -W * 0.3, "w": W * 1.02, "h": W * 1.02, "fill": None, "stroke": mix(a, bg, 0.6), "strokeWidth": 0.8 * k},
                  {"id": "wave", "type": "path", "x": 0, "y": 0, "fill": mix(bg, a, 0.14), "d": f"M0 {150 * v:.2f} C{W * 0.3:.2f} {120 * v:.2f} {W * 0.55:.2f} {215 * v:.2f} {W:.2f} {165 * v:.2f} V{205 * v:.2f} H0 Z"})
        y = 222 * v
    elif st == 3:
        if f.photo:
            f.add({"id": "photo", "type": "image", "file": f.photo, "x": 0, "y": 0, "w": W, "h": H, "fit": "cover"}, R("shade", 0, 0, W, H, bg, opacity=0.18), R("shade2", 0, 60 * v, W, 180 * v, [bg, bg], fade=True, opacity=0.84), R("shade3", 0, 240 * v, W, H - 240 * v, bg, opacity=0.84))
        else:
            q = W * 0.27
            for i, (cx, cy, s2, c) in enumerate(((0.80, 0.09, 1.0, a), (0.52, 0.09, 1.0, mix(a, bg, 0.55)), (0.80, 0.285, 1.0, mix(a, bg, 0.78)), (0.24, 0.09, 1.0, mix(a, bg, 0.88)), (0.52, 0.285, 1.0, mix(a, bg, 0.9)))):
                x0, y0 = (1 - cx) * W if f.ar else cx * W, cy * H
                f.add({"id": f"tile{i + 1}", "type": "ellipse" if i % 2 else "rect", "x": x0 - q / 2, "y": y0 - q / 2 + 6 * k, "w": q, "h": q, "fill": c, **({} if i % 2 else {"radius": q * 0.12})})
        y = 206 * v
    else:
        f.add(R("head", 0, 0, W, 170 * v, m))
        if f.photo:
            f.add({"id": "photo", "type": "image", "file": f.photo, "x": X, "y": 24 * k, "w": w, "h": 160 * v, "fit": "cover", "radius": 5 * k})
        else:
            for i in range(3):
                q = (150 - i * 38) * k
                f.add({"id": f"arch{i + 1}", "type": "path", "x": W / 2 - q / 2, "y": 170 * v, "fill": [a, mix(a, m, 0.35), mix(a, m, 0.7)][2 - i], "d": f"M0 0 V{-q * 0.55:.2f} A{q / 2:.2f} {q / 2:.2f} 0 0 1 {q:.2f} {-q * 0.55:.2f} V0 Z"})
        y = 200 * v
    if f.logo:
        f.add({"id": "logo", "type": "image", "file": f.logo, "x": W - X - 40 * k if not f.ar else X, "y": 12 * k, "w": 40 * k, "h": 26 * k, "fit": "contain"})
    f.add(T("kicker", f.get("kicker"), X, y, w, 12 * v, 20 * pt, sf, read_on(a, bg), al, tracking=120))
    y += 14 * v if f.get("kicker") else 0
    few = len(details) < 2
    f.add(T("title", f.need("title", "the main words"), X, y, w, (84 if few else 62) * v, (96 if few else 74) * pt, hf, ink, al, leading=1.35 if f.ar else 1.05, valign="top"))
    y += (88 if few else 66) * v
    sub = f.get("subtitle")
    f.add(T("subtitle", sub, X, y, w, 24 * v, (30 if few else 24) * pt, tf, soft, al, valign="top", below="title", gap=8 * v))
    y += 25 * v if sub else 3 * v
    lead = {"below": "subtitle" if sub else "title", "gap": 10 * v}
    end = H - 52 * v
    step = min(13 * v, (end - y) / max(1, len(details)))
    for i, d in enumerate(details):
        f.add(T(f"detail{i + 1}", d, X if f.ar else X + 8 * k, y, w - 8 * k, step, 19 * pt, tf, ink, al, **(lead if i == 0 else {"with": "detail1"})), R(f"dot{i + 1}", X + w - 3 * k if f.ar else X, y + step / 2 - 1.5 * k, 3 * k, 3 * k, a, **{"with": "detail1"}))
        y += step
    y = H - 44 * v
    when = " · ".join(x for x in (f.get("date"), f.get("place")) if x)
    f.add({"id": "footline", "type": "line", "x": X, "y": y - 5 * v, "w": w, "h": 0, "color": mix(ink, bg, 0.7), "strokeWidth": 0.5 * k})
    bw = 84 * k if cta else 0
    f.add(T("when", when, X + (bw + 6 * k if f.ar and cta else 0), y, w - bw - (6 * k if cta else 0), 12 * v, 19 * pt, sf, ink, al), T("contact", f.get("contact"), X + (bw + 6 * k if f.ar and cta else 0), y + 13 * v, w - bw - (6 * k if cta else 0), 10 * v, 15 * pt, tf, soft, al))
    if cta:
        bx = X if f.ar else X + w - bw
        f.add(R("button", bx, y, bw, 22 * v, a, radius=11 * v), T("cta", cta, bx + 5 * k, y + 2 * v, bw - 10 * k, 18 * v, 20 * pt, sf, best(a)))
    return W, H, unit, bg, f.out


def flyer(s, st):
    return poster(s, st, 148, 210)


def invitation(s, st):
    W, H = 150, 210
    base = {1: {"main": "#5b1230", "accent": "#b8893b", "background": "#fffaf3"}, 2: {"main": "#f7e9cf", "accent": "#d8b066", "background": "#4a1027"}, 3: {"main": "#2f4a3c", "accent": "#c2925a", "background": "#f4f1ea"}}[st]
    f = Fields(s, base, st)
    m, a, bg = f.c["main"], f.c["accent"], f.c["background"]
    ink, gold = read_on(m, bg, 6), read_on(a, bg)
    big, tf = ("Aref Ruqaa Bold", "Amiri") if f.ar else ("Great Vibes", "EB Garamond")
    if st == 3:
        for i, (x, y, r) in enumerate(((0, 0, 38), (W, 0, 26), (0, H, 26), (W, H, 38))):
            f.add({"id": f"leaf{i + 1}", "type": "ellipse", "x": x - r, "y": y - r, "w": 2 * r, "h": 2 * r, "fill": mix(m, bg, 0.72 if i % 3 else 0.55)}, {"id": f"ring{i + 1}", "type": "ellipse", "x": x - r - 5, "y": y - r - 5, "w": 2 * r + 10, "h": 2 * r + 10, "fill": None, "stroke": a, "strokeWidth": 0.35})
    else:
        f.add(R("frame", 7, 7, W - 14, H - 14, None, stroke=a, strokeWidth=0.9, radius=2), R("frame2", 9.5, 9.5, W - 19, H - 19, None, stroke=a, strokeWidth=0.25, radius=1.2))
        arch = f"M0 0 C{14} {-9} {30} {-9} {36} 0 C{42} {-9} {58} {-9} {72} 0"
        f.add({"id": "ornament", "type": "path", "x": W / 2 - 36, "y": 30, "fill": None, "stroke": a, "strokeWidth": 0.7, "d": arch}, {"id": "gem", "type": "path", "x": W / 2, "y": 30, "fill": a, "d": "M0 -3.4 L3.4 0 L0 3.4 L-3.4 0 Z"})
    X, w = 20, W - 40
    f.add(T("kicker", f.get("kicker", "You are invited", "دعوة"), X, 37, w, 10, 17, tf, gold, tracking=100),
          T("title", f.need("title", "whose event it is, such as the couple's names"), X - 2, 50, w + 4, 34, 46, big, ink, leading=1.5 if f.ar else 1.1),
          T("intro", f.get("intro", "request the pleasure of your company", "يتشرفان بدعوتكم لحضور حفلهما"), X, 88, w, 16, 15, tf, read_on(mix(ink, bg, 0.12), bg)),
          {"id": "line1", "type": "line", "x": W / 2 - 22, "y": 109, "w": 44, "h": 0, "color": a, "strokeWidth": 0.5},
          T("date", f.get("date"), X, 113, w, 12, 21, tf + " Bold", ink), T("time", f.get("time"), X, 126, w, 9, 16, tf, ink),
          {"id": "line2", "type": "line", "x": W / 2 - 22, "y": 139, "w": 44, "h": 0, "color": a, "strokeWidth": 0.5},
          T("place", f.get("place"), X, 143, w, 12, 20, tf + " Bold", ink), T("address", f.get("address"), X, 156, w, 9, 13.5, tf, read_on(mix(ink, bg, 0.12), bg)),
          T("closing", f.get("closing"), X, 170, w, 14, 14.5, tf, gold))
    return W, H, "mm", bg, f.out


def social_post(s, st):
    return poster(s, st, 1080, 1350, "px")


def number(v, what):
    v = str(v).translate(str.maketrans("٠١٢٣٤٥٦٧٨٩٫", "0123456789.")).replace(",", "").replace("٬", "")
    try:
        return float(re.sub(r"[^\d.\-]", "", v))
    except ValueError:
        stop(f'{what}: "{v}" is not a number.')


def invoice(s, st):
    W, H = 210, 297
    base = {1: {"main": "#173a5e", "accent": "#2f9e8f", "background": "#ffffff"}, 2: {"main": "#222222", "accent": "#c8553d", "background": "#ffffff"}}[st]
    f = Fields(s, base, st)
    m, a, bg = f.c["main"], f.c["accent"], f.c["background"]
    ar = f.ar
    al, ot = ("right", "left") if ar else ("left", "right")
    hf, tf, sf = ("Cairo Bold", "Cairo", "Cairo SemiBold") if ar else ("Montserrat Bold", "Inter", "Inter SemiBold")
    soft, pale = mix("#333333", bg, 0.15), mix(m, bg, 0.93)
    X, w = 16, W - 32
    items = f.f.get("items") or []
    if not isinstance(items, list) or not items:
        stop('fields.items is missing: a list of {"name", "qty", "price"}.')
    if len(items) > 14:
        stop("At most 14 items fit on one page.")
    cur = f.get("currency", "", "")
    money = lambda v: (f"{v:,.2f}" if abs(v - round(v)) > 0.004 else f"{v:,.0f}") + (f" {cur}" if cur else "")
    fx = lambda x, ww: W - x - ww if ar else x
    if st == 1:
        f.add(R("top", 0, 0, W, 40, m), R("topline", 0, 40, W, 1.4, a))
        on, y0 = (best(m)), 10
    else:
        f.add(R("top", 0, 0, W, 4, a))
        on, y0 = m, 14
    nx = X
    if f.logo:
        f.add({"id": "logo", "type": "image", "file": f.logo, "x": fx(X, 24), "y": y0, "w": 24, "h": 20, "fit": "contain"})
        nx = X + 28
    f.add(T("company", f.need("company", "who sends the invoice"), fx(nx, 95), y0 + 1, 95, 11, 20, hf, on, al), T("companyinfo", f.get("company_info"), fx(nx, 95), y0 + 12.5, 95, 9, 9.5, tf, read_on(mix(on, m if st == 1 else bg, 0.2), m if st == 1 else bg), al, valign="top"),
          T("title", f.get("title", "INVOICE", "فاتورة"), fx(W - X - 60, 60), y0 + 3, 60, 14, 26, hf, on, ot))
    y = 52
    f.add(T("tolabel", f.get("to_label", "Bill to", "فاتورة إلى"), fx(X, 90), y, 90, 6, 9.5, sf, read_on(a, bg), al), T("client", f.need("client", "who the invoice is for"), fx(X, 95), y + 6, 95, 8, 14, sf, "#222222", al), T("clientinfo", f.get("client_info"), fx(X, 95), y + 14.5, 95, 10, 9.5, tf, soft, al, valign="top"))
    meta = [("number", f.get("number_label", "Invoice no.", "رقم الفاتورة"), f.get("number")), ("date", f.get("date_label", "Date", "التاريخ"), f.get("date")), ("due", f.get("due_label", "Due", "تاريخ الاستحقاق"), f.get("due"))]
    yy = y
    for k, lab, v in meta:
        if v:
            f.add(T(f"{k}label", lab, fx(W - X - 74, 36), yy, 36, 7, 9.5, tf, soft, al), T(k, v, fx(W - X - 37, 37), yy, 37, 7, 10, sf, "#222222", ot))
            yy += 7.5
    y = 84
    cols = [("item", "Description", "البيان", 0, 86, al), ("qty", "Qty", "الكمية", 88, 20, "center"), ("price", "Price", "السعر", 110, 32, ot), ("sum", "Total", "الإجمالي", 143, 32, ot)]
    f.add(R("tablehead", X, y, w, 10, m, radius=1.2))
    for k, en, arr, cx, cw, ca in cols:
        f.add(T(f"h_{k}", arr if ar else en, fx(X + 3 + cx, cw - 3), y + 1, cw - 3, 8, 10, sf, best(m), ca))
    y += 11
    step = min(11.0, 118 / len(items))
    total = 0.0
    for i, it in enumerate(items):
        if not isinstance(it, dict) or not it.get("name"):
            stop('Every item needs "name", "qty" and "price".')
        q, p = number(it.get("qty", 1), "qty"), number(it.get("price", 0), "price")
        total += q * p
        if i % 2:
            f.add(R(f"row{i + 1}", X, y, w, step, pale))
        for (k, _, _, cx, cw, ca), v in zip(cols, (str(it["name"]), f"{q:g}", money(p), money(q * p))):
            f.add(T(f"{k}{i + 1}", v, fx(X + 3 + cx, cw - 3), y + 0.6, cw - 3, step - 1.2, 10, tf if k != "sum" else sf, "#222222", ca))
        y += step
    f.add({"id": "endline", "type": "line", "x": X, "y": y + 1, "w": w, "h": 0, "color": mix(m, bg, 0.6), "strokeWidth": 0.3})
    y += 5
    disc = number(f.f.get("discount") or 0, "discount")
    tax = number(f.f.get("tax_percent") or 0, "tax_percent")
    net = total - disc
    lines = [("subtotal", "Subtotal", "المجموع", total)] if disc or tax else []
    if disc:
        lines.append(("discount", "Discount", "الخصم", -disc))
    if tax:
        lines.append(("tax", f"Tax {tax:g}%", f"الضريبة {tax:g}%", net * tax / 100))
    for k, en, arr, v in lines:
        f.add(T(f"{k}label", arr if ar else en, fx(W - X - 82, 40), y, 40, 7, 10, tf, soft, al), T(k, money(v), fx(W - X - 40, 37), y, 37, 7, 10, sf, "#222222", ot))
        y += 7.5
    grand = net * (1 + tax / 100)
    f.add(R("totalbox", fx(W - X - 86, 86), y + 1, 86, 13, a if st == 1 else m, radius=1.5))
    onb = best(a if st == 1 else m)
    f.add(T("totallabel", f.get("total_label", "Total due", "الإجمالي المستحق"), fx(W - X - 82, 40), y + 2.5, 40, 10, 12, sf, onb, al), T("total", money(grand), fx(W - X - 42, 38), y + 2.5, 38, 10, 14, hf, onb, ot))
    f.add(T("notes", f.get("notes"), fx(X, 85), min(y + 1, 246), 85, 22, 9.5, tf, soft, al, valign="top"), {"id": "footline", "type": "line", "x": X, "y": 278, "w": w, "h": 0, "color": mix(m, bg, 0.7), "strokeWidth": 0.3}, T("footer", f.get("footer", "Thank you for your business", "شكراً لتعاملكم معنا"), X, 280, w, 7, 9.5, tf, soft))
    return W, H, "mm", bg, f.out


ALL = {"certificate": certificate, "business_card": business_card, "poster": poster, "flyer": flyer, "social_post": social_post, "invoice": invoice, "invitation": invitation}


_P = "kicker title subtitle details date place cta contact"
KNOWN = {
    "certificate": "name title subtitle presented body date date_label signer signer_title organization",
    "business_card": "name role company phone email website address mark",
    "poster": _P, "flyer": _P, "social_post": _P,
    "invitation": "kicker title intro date time place address closing",
    "invoice": "title company company_info client client_info to_label number number_label date date_label due due_label currency items discount tax_percent notes footer total_label",
}


def fill(spec):
    k = str(spec["template"])
    if k not in ALL:
        stop(f'There is no template "{k}". There are: {", ".join(ALL)}. Or describe the page yourself with width, height and layers.')
    st = int(spec.get("style") or 1)
    many = 3 if k in ("poster", "flyer", "social_post", "invitation") else 2
    if not 1 <= st <= many:
        stop(f"{k} has styles 1 to {many}.")
    lost = [x for x in (spec.get("fields") or {}) if x not in KNOWN[k].split()]
    if lost:
        stop(f"{k} has no fields called {', '.join(lost)}. Its fields: {KNOWN[k].replace(' ', ', ')}. Put the words in one of these, or add a text layer.")
    size = {"A3": (297, 420), "A4": (210, 297), "A5": (148, 210), "A6": (105, 148), "Letter": (216, 279)}.get(str(spec.get("paper") or ""))
    if size and k in ("poster", "flyer"):
        W, H, unit, bg, layers = poster(spec, st, *size)
    else:
        W, H, unit, bg, layers = ALL[k](spec, st)
    return {"width": W, "height": H, "unit": unit, "background": bg, "layers": layers + (spec.get("layers") or [])}
