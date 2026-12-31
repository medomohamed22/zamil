#!/usr/bin/env python3
"""office: look at a word, excel, powerpoint or pdf file the way the reader will see it.

  office check FILE [--calc OUT.xlsx]     pages.png (what it looks like) and what is wrong with it;
                                          --calc: the same workbook with the results of its formulas written in
"""
import argparse, json, os, re, shutil, subprocess, sys, tempfile, warnings, zipfile

warnings.filterwarnings("ignore")
import fitz
from PIL import Image, ImageDraw, ImageFont

ERR = re.compile(r"#(REF|DIV/0|NAME|VALUE|N/A|NUM|NULL)[!?]?")


def convert(file, to, out):
    d = tempfile.mkdtemp()
    r = subprocess.run(["soffice", f"-env:UserInstallation=file://{d}", "--headless", "--norestore", "--convert-to", to, "--outdir", out, file], capture_output=True, text=True, timeout=100)
    shutil.rmtree(d, ignore_errors=True)
    p = os.path.join(out, os.path.splitext(os.path.basename(file))[0] + "." + to.split(":")[0])
    if not os.path.exists(p):
        print("The file could not be opened by an office program: " + (r.stderr or r.stdout)[-200:])
        sys.exit(1)
    return p


def overlap(a, b):
    w, h = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    return max(0, w) * max(0, h)


def short(t):
    return re.sub(r"\s+", " ", t).strip()[:50]


def look(doc, kind, bad):
    n = len(doc)
    word = {"pptx": "slide", "xlsx": "printed page"}.get(kind, "page")
    for i, page in enumerate(doc):
        W, H = page.rect.width, page.rect.height
        lines = [(l["bbox"], "".join(s["text"] for s in l["spans"])) for b in page.get_text("dict")["blocks"] if b["type"] == 0 for l in b["lines"]]
        lines = [(b, t) for b, t in lines if t.strip()]
        for b, t in lines:
            if b[0] < -2 or b[1] < -2 or b[2] > W + 2 or b[3] > H + 2:
                bad.append(f'{word} {i + 1}: "{short(t)}" runs off the edge')
        if kind != "xlsx":
            for k, (a, s) in enumerate(lines):
                for b, t in lines[k + 1:]:
                    # Ink, not the airy line box: two lines of a paragraph touch by design.
                    ia, ib = [(q[0], q[1] + (q[3] - q[1]) * 0.24, q[2], q[3] - (q[3] - q[1]) * 0.24) for q in (a, b)]
                    # On one line: a dot, a number or a bracket beside arabic is reported a little into its neighbour.
                    if abs((ia[1] + ia[3]) - (ib[1] + ib[3])) < 0.7 * min(ia[3] - ia[1], ib[3] - ib[1]) and min(len(re.sub(r"\W", "", s)), len(re.sub(r"\W", "", t))) < 6:
                        continue
                    small = min((ia[2] - ia[0]) * (ia[3] - ia[1]), (ib[2] - ib[0]) * (ib[3] - ib[1]))
                    if small > 0 and overlap(ia, ib) > 0.3 * small:
                        bad.append(f'{word} {i + 1}: "{short(s)}" and "{short(t)}" lie on each other')
        pics = page.get_image_info()
        text = sum(len(t.strip()) for _, t in lines)
        if not text and not pics and len(page.get_drawings()) < 3:
            bad.append(f"{word} {i + 1} is empty")
        elif kind in ("docx", "pdf") and i == n - 1 and n > 1 and text < 90 and not pics and kind == "docx":
            bad.append(f"the last page holds almost nothing ({short(' '.join(t for _, t in lines))}): shorten the text a little")
        if kind == "pptx":
            if text > 900:
                bad.append(f"slide {i + 1} has too many words to be read from a seat ({text} letters)")
            tiny = [s["size"] for b in page.get_text("dict")["blocks"] if b["type"] == 0 for l in b["lines"] for s in l["spans"] if len(s["text"].strip()) > 12]
            if tiny and min(tiny) < 9:
                bad.append(f"slide {i + 1} has text of only {min(tiny):.0f} points")
        if any(re.fullmatch(r"#{3,}", t.strip()) for _, t in lines):
            bad.append(f"{word} {i + 1}: a column is too narrow, its numbers show as ####")
        if len(bad) > 12:
            break


def sheet(doc, file):
    """The pages side by side, so all is seen in one look."""
    n = len(doc)
    pick = list(range(n)) if n <= 6 else [0, 1, 2, 3, n // 2, n - 1]
    ims = []
    land = doc[0].rect.width > doc[0].rect.height
    w = {1: 1100, 2: 740}.get(len(pick), 740 if land else 490)
    for i in pick:
        p = doc[i]
        pm = p.get_pixmap(matrix=fitz.Matrix(w / p.rect.width, w / p.rect.width))
        im = Image.frombytes("RGB", (pm.width, pm.height), pm.samples)
        if im.height > 1500:
            im = im.crop((0, 0, im.width, 1500))
        d = ImageDraw.Draw(im)
        d.rectangle([0, 0, 44, 26], fill="#d11")
        d.text((8, 3), str(i + 1), fill="white", font=ImageFont.load_default(18))
        ims.append(im)
    cols = 1 if len(ims) == 1 else 2 if land or len(ims) in (2, 4) else 3
    rows = [ims[k:k + cols] for k in range(0, len(ims), cols)]
    g = 14
    out = Image.new("RGB", (max(sum(i.width + g for i in r) for r in rows) + g, sum(max(i.height for i in r) + g for r in rows) + g), "#8a8f98")
    y = g
    for r in rows:
        x = g
        for i in r:
            out.paste(i, (x, y))
            x += i.width + g
        y += max(i.height for i in r) + g
    out.save(file)


def calc(src, done, out, bad):
    """Write each formula's result into the original workbook; nothing else in it is touched."""
    from lxml import etree
    from openpyxl import load_workbook

    vals = load_workbook(done, data_only=True)
    names = load_workbook(src).sheetnames
    N = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
    zin = zipfile.ZipFile(src)
    rels = {r.get("Id"): r.get("Target") for r in etree.fromstring(zin.read("xl/_rels/workbook.xml.rels"))}
    where = {}
    for s in etree.fromstring(zin.read("xl/workbook.xml")).iter(N + "sheet"):
        t = rels[s.get(R)]
        where[t.lstrip("/") if t.startswith("/") else "xl/" + t] = s.get("name")
    count = 0
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for it in zin.infolist():
            data = zin.read(it.filename)
            if it.filename in where and where[it.filename] in names:
                ws = vals[where[it.filename]]
                root = etree.fromstring(data)
                for c in root.iter(N + "c"):
                    if c.find(N + "f") is None:
                        continue
                    v = ws[c.get("r")].value
                    count += 1
                    old = c.find(N + "v")
                    if old is not None:
                        c.remove(old)
                    c.attrib.pop("t", None)
                    if v is None:
                        continue
                    e = etree.SubElement(c, N + "v")
                    if isinstance(v, bool):
                        c.set("t", "b")
                        e.text = "1" if v else "0"
                    elif isinstance(v, (int, float)):
                        e.text = repr(v)
                    elif isinstance(v, str):
                        if ERR.match(v):
                            c.set("t", "e")
                            if len(bad) < 12:
                                bad.append(f"{where[it.filename]}!{c.get('r')}: the formula ={c.find(N + 'f').text or ''} gives {v}")
                        else:
                            c.set("t", "str")
                        e.text = v
                    else:
                        c.remove(e)  # a date: the program works it out when it opens
                data = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
            z.writestr(it, data)
    load_workbook(out)
    return count


def cmd_check(a):
    kind = os.path.splitext(a.file)[1].lower().lstrip(".")
    bad, res = [], {}
    d = tempfile.mkdtemp()
    if kind == "pdf":
        doc = fitz.open(a.file)
    else:
        doc = fitz.open(convert(a.file, "pdf", d))
        if kind == "xlsx" and a.calc:
            os.makedirs(d + "/x", exist_ok=True)
            n = calc(a.file, convert(a.file, "xlsx:Calc MS Excel 2007 XML", d + "/x"), a.calc, bad)
            res["formulas"] = n
            if not n:
                os.remove(a.calc)
    look(doc, kind, bad)
    sheet(doc, "pages.png")
    res.update({"pages": len(doc), "found": list(dict.fromkeys(bad))[:10]})
    print(json.dumps(res, ensure_ascii=False))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    q = s.add_parser("check")
    q.add_argument("file")
    q.add_argument("--calc")
    cmd_check(p.parse_args())


if __name__ == "__main__":
    main()
