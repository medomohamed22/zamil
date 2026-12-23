import ExcelJS from "exceljs";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";

const db: Record<string, unknown>[] = [];
let reply: (a: Record<string, unknown>) => unknown = () => ({ ok: true });
vi.mock("@/lib/server/pi", async (orig) => ({
  ...(await orig<object>()),
  agentDb: async (_n: string, a: Record<string, unknown>) => (db.push(a), reply(a)),
  piDb: async () => null,
}));
let verdict = '{"ok": true}';
vi.mock("@/lib/ai/chat", async (orig) => ({ ...(await orig<object>()), aiChat: async () => ({ content: verdict, toolCalls: [], finishReason: "stop" }) }));

import { messagesForApi } from "@/lib/client/chatState";
import { extractFile } from "@/lib/extract";
import { lockedPage } from "@/lib/lockedPage";
import { toNumber } from "@/lib/numbers";
import { publishPage } from "@/lib/server/pages";
import { fieldsOf, toCsv, totals } from "@/lib/spaceText";
import { routeGroups } from "@/lib/tools";
import { editOffice, editPdf, editSheet, pageList } from "@/lib/tools/editFiles";
import { flashcardTools } from "@/lib/tools/flashcards";
import { kmBetween, placesTool, tagFor, tagList } from "@/lib/tools/places";
import { recordTools, summarize } from "@/lib/tools/records";

afterEach(() => {
  db.length = 0;
  reply = () => ({ ok: true });
  vi.unstubAllGlobals();
});
const rows = [
  { id: 1, at: "2026-11-30", data: { البند: "بنزين", المبلغ: 100 } },
  { id: 2, at: "2026-12-02", data: { البند: "بنزين", المبلغ: "150 جنيه" } },
  { id: 3, at: "2026-12-05", data: { البند: "أكل", المبلغ: "٩٠٫٥" } },
];

describe("records", () => {
  it("understand numbers however they are written", () => {
    expect(["1,250", "١٬٢٥٠", "٩٠٫٥", "150 جنيه", "-3", 7].map(toNumber)).toEqual([1250, 1250, 90.5, 150, -3, 7]);
    expect(["بنزين", "2026-12-01", "12 34", ""].map(toNumber)).toEqual([null, null, null, null]);
  });
  it("are totalled here, not by the model", () => {
    const r = summarize(rows, { measure: "المبلغ", group_by: "البند" });
    expect(r.all).toMatchObject({ count: 3, sum: 340.5, average: 113.5 });
    expect(r.groups).toMatchObject([{ key: "بنزين", sum: 250 }, { key: "أكل", sum: 90.5 }]);
    expect(summarize(rows, { group_by: "month" }).groups?.map((g) => [g.key, g.count])).toEqual([["2026-11", 1], ["2026-12", 2]]);
    expect(summarize(rows, { where: { البند: "بنز", المبلغ: 150 } }).kept.map((x) => x.id)).toEqual([2]);
  });
  it("are saved with today's date unless one is given", async () => {
    reply = () => ({ ok: true, ids: [1, 2] });
    const [add] = recordTools({ uid: "u", tz: "Africa/Cairo", max: 9, lists: [] });
    const r = await add.run({ list: "مصروفات", rows: [{ fields: { البند: "قهوة", المبلغ: 40, x: null } }, { date: "2026-12-01", fields: { البند: "نت" } }] }, {} as never);
    const sent = db[0].rows as { at: string; data: object }[];
    expect(sent[0].at).toBe(new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }));
    expect(sent[0].data).toEqual({ البند: "قهوة", المبلغ: 40 });
    expect(sent[1].at).toBe("2026-12-01");
    expect(r.space).toMatchObject({ kind: "records", title: "مصروفات" });
  });
  it("total only after entries of the same step are saved", async () => {
    const saved: string[] = [];
    reply = async (a) => {
      if (a.do === "rec_add") await new Promise((r) => setTimeout(r, 20));
      saved.push(String(a.do));
      return a.do === "rec_add" ? { ok: true, ids: [1] } : rows;
    };
    const [add, query] = recordTools({ uid: "u", tz: "Africa/Cairo", max: 9, lists: [] });
    await Promise.all([add.run({ list: "x", rows: [{ fields: { a: 1 } }] }, {} as never), query.run({ list: "x" }, {} as never)]);
    expect(saved).toEqual(["rec_add", "rec_rows"]);
  });
  it("show totals and export safely", () => {
    const f = fieldsOf(rows as never);
    expect(totals(rows as never, f, "2026-12")).toEqual([{ field: "المبلغ", month: 240.5, all: 340.5 }]);
    expect(toCsv([{ id: 1, at: "2026-12-01", data: { a: '=HYPERLINK("x")', b: -5 } }], ["a", "b"], "date")).toContain(`"'=HYPERLINK(""x"")","-5"`);
  });
});

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
async function docx(body: string) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file("_rels/.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file("word/document.xml", `<w:document ${W}><w:body>${body}</w:body></w:document>`);
  return zip.generateAsync({ type: "uint8array" });
}
const readDoc = async (b: Uint8Array) => (await JSZip.loadAsync(b)).file("word/document.xml")!.async("string");

describe("editing the user's Word file", () => {
  const body = `<w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>قيمة الإيجار 7</w:t></w:r><w:r><w:t>000 جنيه &amp; تأمين</w:t></w:r></w:p><w:p><w:r><w:t>بند قديم</w:t></w:r></w:p>`;
  it("changes words across formatting and keeps the look", async () => {
    const out = await editOffice(await docx(body), "docx", { changes: [{ find: "7000 جنيه & ", replace: "8500 جنيه < " }], paragraphs: [{ after: "قيمة الإيجار", text: "بند جديد" }, { remove: "بند قديم" }] });
    const xml = await readDoc(out);
    expect(xml).toContain("<w:b/>");
    expect(xml).toContain("8500 جنيه &lt; ");
    expect(xml).not.toContain("بند قديم");
    expect(xml).toMatch(/<w:jc w:val="right"\/><\/w:pPr><w:r><w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve">بند جديد/);
    const { text } = await extractFile(out, "a.docx", "");
    expect(text).toContain("قيمة الإيجار 8500 جنيه < تأمين");
  });
  it("saves nothing when some words aren't there", async () => {
    await expect(editOffice(await docx(body), "docx", { changes: [{ find: "7000", replace: "1" }, { find: "مش موجود", replace: "x" }] })).rejects.toThrow("مش موجود");
  });
  it("replaces every place only when asked, without looping", async () => {
    const d = await docx(`<w:p><w:r><w:t>a a a</w:t></w:r></w:p>`);
    expect(await readDoc(await editOffice(d, "docx", { changes: [{ find: "a", replace: "aa", all: true }] }))).toContain("aa aa aa");
    expect(await readDoc(await editOffice(d, "docx", { changes: [{ find: "a", replace: "b" }] }))).toContain(">b a a<");
  });
});

describe("editing the user's Excel file", () => {
  async function book() {
    const wb = new ExcelJS.Workbook();
    const s = wb.addWorksheet("مبيعات");
    s.addRow(["الصنف", "سعر"]);
    s.addRow(["شاي", 10]);
    s.getCell("B2").numFmt = "0.00";
    s.getCell("B2").font = { bold: true };
    return new Uint8Array(await wb.xlsx.writeBuffer());
  }
  it("sets cells and formulas, and adds rows in the same style", async () => {
    const r = await editSheet(await book(), { set: [{ cell: "b2", value: 12 }], append: [{ rows: [["سكر", "25"], ["مجموع", "=SUM(B2:B3)"]] }] });
    expect(r.text).toContain("B2: 10");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(r.bytes!) as never);
    const s = wb.worksheets[0];
    expect([s.getCell("B2").value, s.getCell("B3").value, s.getCell("B4").formula]).toEqual([12, 25, "SUM(B2:B3)"]);
    expect(s.getCell("B3").numFmt).toBe("0.00");
    expect(s.getCell("B3").font.bold).toBe(true);
  });
  it("shows addresses, and won't lose charts silently", async () => {
    expect((await editSheet(await book(), { read: {} })).text).toContain("A2=شاي | B2=10");
    const zip = await JSZip.loadAsync(await book());
    zip.file("xl/charts/chart1.xml", "<c/>");
    await expect(editSheet(await zip.generateAsync({ type: "uint8array" }), { set: [{ cell: "A1", value: "x" }] })).rejects.toThrow("charts");
  });
});

describe("editing PDFs", () => {
  async function pdf(pages: number, form = false) {
    const d = await PDFDocument.create();
    for (let i = 0; i < pages; i++) d.addPage([300 + i, 400]);
    if (form) {
      const f = d.getForm();
      f.createTextField("name").addToPage(d.getPage(0), { x: 50, y: 300, width: 180, height: 22 });
      f.createTextField("city").addToPage(d.getPage(0), { x: 50, y: 250, width: 180, height: 22 });
      f.createCheckBox("agree").addToPage(d.getPage(0), { x: 50, y: 200, width: 15, height: 15 });
    }
    return d.save();
  }
  it("merges, picks and reorders pages", async () => {
    const m = await editPdf([await pdf(2), await pdf(1)], { action: "merge" });
    expect((await PDFDocument.load(m.bytes!)).getPageCount()).toBe(3);
    const k = await PDFDocument.load((await editPdf([await pdf(3)], { action: "keep_pages", pages: "3,1" })).bytes!);
    expect(k.getPages().map((p) => p.getWidth())).toEqual([302, 300]);
    expect(pageList("1-3, 5", 5)).toEqual([0, 1, 2, 4]);
    expect(() => pageList("4", 3)).toThrow("3 pages");
  });
  it("fills in forms, Arabic too", async () => {
    const f = await pdf(1, true);
    expect((await editPdf([f], { action: "form_fields" })).text).toContain('"name":"agree","type":"checkbox"');
    const out = await PDFDocument.load((await editPdf([f], { action: "fill_form", values: { name: "محمد علي", city: "Cairo", agree: true } })).bytes!);
    expect(out.getForm().getTextField("city").getText()).toBe("Cairo");
    expect(out.getForm().getCheckBox("agree").isChecked()).toBe(true);
    // Drawn on the page instead: form fonts can't show Arabic.
    expect(out.getForm().getFieldMaybe("name")).toBeUndefined();
    expect(out.getPage(0).node.Annots()?.size()).toBe(2);
    await expect(editPdf([f], { action: "fill_form", values: { nope: "x" } })).rejects.toThrow("nope");
  });
  it("writes on a page without fields", async () => {
    const r = await editPdf([await pdf(1)], { action: "write", text: [{ page: 1, x: 90, y: 10, text: "القاهرة 2026" }] });
    expect((await extractFile(r.bytes!, "a.pdf", "")).text.replace(/\s/g, "")).toMatch(/2026/);
  });
});

describe("study cards, pages and places", () => {
  it("save a deck with a button to review it", async () => {
    reply = () => ({ ok: true, id: "dk_1", cards: 12 });
    const r = await flashcardTools({ uid: "u", max: 200 })[0].run({ deck: "كيمياء", cards: [{ q: " س ", a: "ج" }, { q: "", a: "x" }] }, {} as never);
    expect(db[0].cards).toEqual([{ q: "س", a: "ج" }]);
    expect(r.space).toMatchObject({ kind: "deck", id: "dk_1" });
  });
  it("publish only what passes the check, and keep the link when published again", async () => {
    const o = { uid: "u", max: 2, title: "حاسبة", html: "<p>1</p>", key: "app_1", meter: { add: () => {} } };
    const a = await publishPage(o);
    expect(a.url).toMatch(/\/p\/[a-z0-9]{10}$/);
    expect((await publishPage({ ...o, html: "<p>2</p>" })).id).toBe(a.id);
    db.length = 0;
    for (const v of ['{"ok": false, "reason": "تقليد محفظة"}', "sure!", '{"ok": "true"}']) {
      verdict = v;
      await expect(publishPage(o)).rejects.toThrow("can't be published");
    }
    verdict = '{"ok": true}';
    expect(db).toEqual([]);
    await expect(publishPage({ ...o, max: 0 })).rejects.toThrow("paid");
  });
  it("lock a page before any of its own code, wherever its head is", () => {
    const p = lockedPage('<!doctype html><script>fetch("x")</script><html dir="rtl"><head></head>');
    expect(p.indexOf("Content-Security-Policy")).toBeLessThan(p.indexOf('fetch("x")'));
    expect(p.match(/<!doctype/gi)).toHaveLength(1);
  });
  it("find places by everyday words, nearest first", async () => {
    expect(tagFor("أقرب صيدلية")).toContain("pharmacy");
    expect(tagFor("جامعة القاهرة")).toContain("university");
    expect(tagFor("جامع قريب")).toContain("muslim");
    expect(kmBetween({ lat: 30.0444, lon: 31.2357 }, { lat: 31.2001, lon: 29.9187 })).toBeCloseTo(179, -1);
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (u: string, o?: { body?: string }) => {
      asked.push(u + decodeURIComponent(o?.body ?? ""));
      return new Response(JSON.stringify({ elements: [{ lat: 30.06, lon: 31.24, tags: { name: "بعيدة" } }, { center: { lat: 30.045, lon: 31.236 }, tags: { name: "قريبة", opening_hours: "24/7" } }] }));
    });
    const r = await placesTool.run({ action: "nearby", what: "صيدلية", near: "📍 موقعي: 30.0444, 31.2357" }, {} as never);
    expect(JSON.parse(r.text).places.map((p: { name: string }) => p.name)).toEqual(["قريبة", "بعيدة"]);
    // Only a rounded point leaves, and nothing else about the user.
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("30.044,31.236");
  });
  it("use another map service when the first is busy", async () => {
    expect(tagList(tagFor("عيادة")!)).toEqual(["amenity:clinic", "amenity:doctors"]);
    vi.stubGlobal("fetch", async (u: string) =>
      u.includes("overpass") ? new Response("", { status: 504 }) : new Response(JSON.stringify({ features: [{ geometry: { coordinates: [31.236, 30.045] }, properties: { name: "صيدلية النور", street: "شارع 1" } }] })),
    );
    const r = await placesTool.run({ action: "nearby", what: "صيدلية", near: "30.0444, 31.2357" }, {} as never);
    expect(JSON.parse(r.text).places[0]).toMatchObject({ name: "صيدلية النور", km: 0.07 });
  });
  it("are switched on by the words people use", () => {
    const on = (t: string) => routeGroups(t, false);
    expect(on("سجّل 150 بنزين")).toContain("records");
    expect(on("صرفت كام الشهر ده")).toContain("records");
    expect(on("عدّل العقد ده وخلي القيمة 8000")).toContain("edit_files");
    expect(on("ادمج ملفات الـ pdf دي")).toContain("edit_files");
    expect(on("اعملي بطاقات مذاكرة من الدرس")).toContain("study");
    expect(on("فين أقرب صيدلية")).toContain("places");
    expect(on("ازيك عامل ايه").filter((g) => ["records", "edit_files", "study", "places"].includes(g))).toEqual([]);
  });
  it("let an edited file be edited again", () => {
    const out = messagesForApi([{ id: "1", role: "agent", text: "تم", createdAt: 1, files: [{ name: "عقد (معدّل).docx", mime: "x", base64: "", size: 1, upload: "up_x" }] }, { id: "2", role: "user", text: "كمان", createdAt: 2 }]);
    expect(JSON.stringify(out)).toContain("file id: up_x");
  });
});
