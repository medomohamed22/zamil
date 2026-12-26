/**
 * Change the user's own files and hand them back: Word and PowerPoint keep their exact look
 * (only the words inside change), Excel keeps its formats and formulas, PDF pages are moved,
 * merged, filled in or written on. The original is never touched; each edit makes a new copy.
 */
import type { ProducedFile, Tool, ToolResult } from "@/lib/agent/types";
import { kindOf } from "@/lib/extract";
import { isUploadId } from "@/lib/uploadId";
import { assertRealFile } from "@/lib/extract/safe";
import { keepUpload, originalOf } from "@/lib/server/uploads";
import { isArabicLine, linePieces } from "./documents/arabic";
import { measureWith, pdfFace, type PdfFace } from "./documents/documents";

const MIME = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");

export interface TextChange {
  find: string;
  replace: string;
  all?: boolean;
}

/** Replace words inside the paragraphs of one Office XML part; formatting runs stay as they are. */
export function changeText(xml: string, ns: "w" | "a", changes: TextChange[], done: number[]): string {
  const para = new RegExp(`<${ns}:p[ >][\\s\\S]*?</${ns}:p>`, "g");
  const run = new RegExp(`(<${ns}:t(?:\\s[^>]*)?>)([^<]*)(</${ns}:t>)`, "g");
  return xml.replace(para, (p) => {
    changes.forEach((c, ci) => {
      let from = 0;
      for (;;) {
        if (!c.all && done[ci] > 0) return;
        const runs = [...p.matchAll(run)].map((m) => ({ at: m.index, open: m[1], text: unesc(m[2]), end: m[3], len: m[0].length }));
        const whole = runs.map((r) => r.text).join("");
        const hit = whole.indexOf(c.find, from);
        if (hit < 0) return;
        const stop = hit + c.find.length;
        let pos = 0;
        let placed = false;
        const next = runs.map((r) => {
          const a = pos;
          const b = (pos += r.text.length);
          if (b <= hit || a >= stop) return r.text;
          const kept = r.text.slice(0, Math.max(0, hit - a)) + (placed ? "" : c.replace) + r.text.slice(Math.min(r.text.length, stop - a));
          placed = true;
          return kept;
        });
        for (let i = runs.length - 1; i >= 0; i--) {
          if (next[i] === runs[i].text) continue;
          const open = ns === "w" && !/xml:space/.test(runs[i].open) ? runs[i].open.replace(/>$/, ' xml:space="preserve">') : runs[i].open;
          p = p.slice(0, runs[i].at) + open + esc(next[i]) + runs[i].end + p.slice(runs[i].at + runs[i].len);
        }
        done[ci] += 1;
        from = hit + c.replace.length;
      }
    });
    return p;
  });
}

/** A new paragraph after (or instead of) the one holding some words, in the same style. */
export function changeParagraphs(xml: string, ops: { after?: string; text?: string; remove?: string }[], done: boolean[]): string {
  for (const [i, op] of ops.entries()) {
    const key = op.after ?? op.remove;
    if (!key || done[i]) continue;
    for (const m of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
      const p = m[0];
      const text = [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((x) => unesc(x[1])).join("");
      if (!text.includes(key)) continue;
      // Text boxes nest paragraphs: cutting there would break the file.
      if (/<w:p[ >]/.test(p.slice(4)) || /<w:sectPr/.test(p)) continue;
      const end = m.index + p.length;
      if (op.remove) xml = xml.slice(0, m.index) + xml.slice(end);
      else {
        const style = /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(p)?.[0] ?? "";
        const look = /<w:r[ >][\s\S]*?<\/w:r>/.exec(p)?.[0].match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
        const added = (op.text ?? "").split("\n").map((t) => `<w:p>${style}<w:r>${look}<w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`).join("");
        xml = xml.slice(0, end) + added + xml.slice(end);
      }
      done[i] = true;
      break;
    }
  }
  return xml;
}

const names = (zip: { files: Record<string, unknown> }, re: RegExp) => Object.keys(zip.files).filter((p) => re.test(p));

export async function editOffice(bytes: Uint8Array, kind: "docx" | "pptx", a: { changes?: TextChange[]; paragraphs?: { after?: string; text?: string; remove?: string }[] }): Promise<Uint8Array> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(bytes);
  const changes = (a.changes ?? []).filter((c) => c.find);
  const paragraphs = kind === "docx" ? (a.paragraphs ?? []) : [];
  if (!changes.length && !paragraphs.length) throw new Error("Nothing to change: give changes (find, replace).");
  const done = changes.map(() => 0);
  const pdone = paragraphs.map(() => false);
  const parts = kind === "docx" ? names(zip, /^word\/(document|header\d*|footer\d*|footnotes)\.xml$/) : names(zip, /^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/);
  for (const p of parts) {
    const xml = await zip.file(p)!.async("string");
    let next = changeText(xml, kind === "docx" ? "w" : "a", changes, done);
    if (p === "word/document.xml") next = changeParagraphs(next, paragraphs, pdone);
    if (next !== xml) zip.file(p, next);
  }
  const missed = [...changes.filter((_, i) => !done[i]).map((c) => `"${c.find.slice(0, 80)}"`), ...paragraphs.filter((_, i) => !pdone[i]).map((c) => `"${(c.after ?? c.remove ?? "").slice(0, 80)}"`)];
  if (missed.length) throw new Error(`Not saved: these words aren't in one paragraph of the file exactly as written: ${missed.join(", ")}. Copy them letter for letter from the document text (a shorter piece is safer) and call again with all the changes.`);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

interface SheetArgs {
  read?: { sheet?: string; range?: string };
  set?: { sheet?: string; cell: string; value: string | number | boolean | null }[];
  append?: { sheet?: string; rows: (string | number | null)[][] }[];
  delete_rows?: { sheet?: string; from: number; count?: number }[];
  accept_chart_loss?: boolean;
}
const cellValue = (v: unknown): unknown => (typeof v === "string" && v.startsWith("=") ? { formula: v.slice(1) } : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) && !/^0\d/.test(v) ? Number(v) : v);

export async function editSheet(bytes: Uint8Array, a: SheetArgs): Promise<{ bytes?: Uint8Array; text: string }> {
  const { default: JSZip } = await import("jszip");
  const inside = Object.keys((await JSZip.loadAsync(bytes)).files);
  const loses = inside.some((p) => /^xl\/(charts|pivotTables)\//.test(p));
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  const sheet = (name?: string) => {
    const s = name ? wb.worksheets.find((w) => w.name.trim() === name.trim()) : wb.worksheets[0];
    if (!s) throw new Error(`No sheet called "${name}". Sheets: ${wb.worksheets.map((w) => w.name).join(", ")}.`);
    return s;
  };
  const show = (c: { value: unknown; formula?: string; text: string }) => (c.formula ? `=${c.formula}` : c.value === null || c.value === undefined ? "" : c.text);
  if (a.read) {
    const s = sheet(a.read.sheet);
    const m = /^([A-Z]{1,3})(\d+):([A-Z]{1,3})(\d+)$/i.exec(a.read.range ?? "");
    const col = (x: string) => s.getColumn(x.toUpperCase()).number;
    const [c1, r1, c2, r2] = m ? [col(m[1]), Number(m[2]), col(m[3]), Number(m[4])] : [1, 1, Math.min(s.columnCount, 20), 40];
    const out: string[] = [];
    for (let r = r1; r <= Math.min(r2, r1 + 120, s.rowCount); r++) {
      const row: string[] = [];
      for (let c = c1; c <= Math.min(c2, c1 + 30); c++) {
        const v = show(s.getCell(r, c));
        if (v !== "") row.push(`${s.getCell(r, c).address}=${v.slice(0, 80)}`);
      }
      if (row.length) out.push(row.join(" | "));
    }
    return { text: `Sheets: ${wb.worksheets.map((w) => `${w.name} (${w.rowCount} rows)`).join(", ")}\n"${s.name}":\n${out.join("\n")}` };
  }
  if (!a.set?.length && !a.append?.length && !a.delete_rows?.length) throw new Error("Nothing to change: give read, set, append or delete_rows.");
  if (loses && !a.accept_chart_loss) throw new Error("This workbook has charts or pivot tables, which would be lost in the edited copy. Tell the user, and only if they agree call again with accept_chart_loss: true. Or offer a separate new file with the results.");
  const log: string[] = [];
  for (const x of a.set ?? []) {
    if (!/^[A-Z]{1,3}\d{1,7}$/i.test(x.cell)) throw new Error(`"${x.cell}" isn't a cell address like B7.`);
    const c = sheet(x.sheet).getCell(x.cell.toUpperCase());
    const before = show(c);
    c.value = cellValue(x.value) as never;
    log.push(`${c.address}: ${before || "(empty)"} → ${show(c) || "(empty)"}`);
  }
  // From the bottom up, so row numbers stay right.
  for (const x of [...(a.delete_rows ?? [])].sort((p, q) => q.from - p.from)) {
    sheet(x.sheet).spliceRows(x.from, x.count ?? 1);
    log.push(`deleted row ${x.from}${(x.count ?? 1) > 1 ? `–${x.from + (x.count ?? 1) - 1}` : ""}`);
  }
  for (const x of a.append ?? []) {
    const s = sheet(x.sheet);
    let last = s.rowCount;
    while (last > 0 && !s.getRow(last).hasValues) last--;
    for (const r of x.rows) {
      const like = s.getRow(last);
      const row = s.getRow(++last);
      r.forEach((v, i) => {
        const c = row.getCell(i + 1);
        c.value = cellValue(v) as never;
        c.style = { ...like.getCell(i + 1).style };
      });
      log.push(`row ${last} added`);
    }
  }
  // Results stored for formulas are now old: the spreadsheet app works them out again on opening.
  wb.calcProperties.fullCalcOnLoad = true;
  return { bytes: new Uint8Array(await wb.xlsx.writeBuffer()), text: log.slice(0, 40).join("\n") };
}

/** "1-3, 5" → zero-based page indexes, in the order written. */
export function pageList(spec: string, total: number): number[] {
  const out: number[] = [];
  for (const part of spec.split(/[,،\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    const a = Number(m?.[1]);
    const b = Number(m?.[2] ?? m?.[1]);
    if (!m || a < 1 || b > total || a > b) throw new Error(`"${part}" isn't a valid page or range (the file has ${total} pages).`);
    for (let i = a; i <= b; i++) out.push(i - 1);
  }
  if (!out.length) throw new Error('Give pages, e.g. "1-3,5".');
  return out;
}

interface PdfArgs {
  action: "merge" | "keep_pages" | "delete_pages" | "rotate" | "form_fields" | "fill_form" | "write";
  pages?: string;
  angle?: number;
  values?: Record<string, unknown>;
  text?: { page: number; x: number; y: number; text: string; size?: number }[];
}

function draw(page: import("pdf-lib").PDFPage, face: PdfFace, text: string, box: { x: number; right: number; y: number }, size: number) {
  const measure = measureWith(face);
  const pieces = linePieces(text);
  const space = measure(" ", size);
  const total = pieces.reduce((n, p) => n + measure(p.text, size) + (p.spaceAfter ? space : 0), 0);
  let x = isArabicLine(text) ? box.right - total : box.x;
  for (const p of pieces) {
    const t = face.fix(p.text);
    if (t) page.drawText(t, { x, y: box.y, size, font: face.font });
    x += measure(p.text, size) + (p.spaceAfter ? space : 0);
  }
}

export async function editPdf(files: Uint8Array[], a: PdfArgs): Promise<{ bytes?: Uint8Array; text: string }> {
  const { PDFDocument, PDFTextField, PDFCheckBox, PDFDropdown, PDFRadioGroup, PDFOptionList, degrees } = await import("pdf-lib");
  const { default: fontkit } = await import("@pdf-lib/fontkit");
  const open = (b: Uint8Array) =>
    PDFDocument.load(b, { updateMetadata: false }).catch((e: Error) => {
      throw new Error(/encrypt/i.test(e.message) ? "This PDF is locked with a password, so it can't be changed. Ask the user for an unlocked copy." : "This PDF is damaged and can't be changed.");
    });
  if (a.action === "merge") {
    if (files.length < 2) throw new Error("Merging needs at least two files.");
    const out = await PDFDocument.create();
    for (const f of files) {
      const d = await open(f);
      for (const p of await out.copyPages(d, d.getPageIndices())) out.addPage(p);
    }
    return { bytes: await out.save(), text: `Merged ${files.length} files: ${out.getPageCount()} pages.` };
  }
  const doc = await open(files[0]);
  const total = doc.getPageCount();
  if (a.action === "keep_pages" || a.action === "delete_pages") {
    const picked = pageList(a.pages ?? "", total);
    const keep = a.action === "keep_pages" ? picked : doc.getPageIndices().filter((i) => !picked.includes(i));
    if (!keep.length) throw new Error("That would leave no pages.");
    const out = await PDFDocument.create();
    for (const p of await out.copyPages(doc, keep)) out.addPage(p);
    return { bytes: await out.save(), text: `The new file has ${keep.length} of ${total} pages.` };
  }
  if (a.action === "rotate") {
    const angle = a.angle ?? 90;
    if (angle % 90) throw new Error("angle must be 90, 180 or 270.");
    for (const i of a.pages ? pageList(a.pages, total) : doc.getPageIndices()) doc.getPage(i).setRotation(degrees((doc.getPage(i).getRotation().angle + angle + 360) % 360));
    return { bytes: await doc.save(), text: "Rotated." };
  }
  if (a.action === "form_fields") {
    const fields = doc.getForm().getFields();
    if (!fields.length) return { text: `This PDF has no fillable fields (${total} pages). To fill it, use action "write" and place each text on the page.` };
    return {
      text: JSON.stringify(
        fields.slice(0, 150).map((f) => ({
          name: f.getName(),
          ...(f instanceof PDFTextField ? { type: "text", value: f.getText() } : f instanceof PDFCheckBox ? { type: "checkbox", value: f.isChecked() } : f instanceof PDFDropdown || f instanceof PDFRadioGroup || f instanceof PDFOptionList ? { type: "choice", options: f.getOptions(), value: f.getSelected() } : { type: "other" }),
        })),
      ),
    };
  }
  doc.registerFontkit(fontkit);
  const face = await pdfFace(doc, (await import("./documents/fonts/cairo")).CAIRO_REGULAR_BASE64);
  if (a.action === "write") {
    if (!a.text?.length) throw new Error("Give text: [{page, x, y, text}].");
    for (const t of a.text.slice(0, 100)) {
      if (!(t.page >= 1 && t.page <= total)) throw new Error(`There is no page ${t.page}.`);
      const page = doc.getPage(t.page - 1);
      const { width, height } = page.getSize();
      const size = Math.min(60, Math.max(6, t.size ?? 11));
      const x = (Math.min(100, Math.max(0, t.x)) / 100) * width;
      const y = height - (Math.min(100, Math.max(0, t.y)) / 100) * height;
      // Arabic starts at the point and runs to the left, like handwriting on the form.
      t.text.split("\n").forEach((line, i) => draw(page, face, line, { x, right: x, y: y - i * size * 1.5 }, size));
    }
    return { bytes: await doc.save(), text: `Wrote ${a.text.length} text(s) on the page.` };
  }
  // fill_form
  const form = doc.getForm();
  const values = Object.entries(a.values ?? {});
  if (!values.length) throw new Error("Give values: {field name: value}. form_fields lists the names.");
  const log: string[] = [];
  for (const [name, v] of values) {
    const f = form.getFieldMaybe(name);
    if (!f) throw new Error(`Not saved: no field called "${name}". Call form_fields for the names.`);
    if (f instanceof PDFCheckBox) {
      if (v === true || /^(true|yes|نعم|x|✓)$/i.test(String(v))) f.check();
      else f.uncheck();
    } else if (f instanceof PDFDropdown || f instanceof PDFRadioGroup || f instanceof PDFOptionList) {
      const option = f.getOptions().find((x) => x.trim() === String(v).trim());
      if (!option) throw new Error(`Not saved: "${name}" accepts only: ${f.getOptions().join(", ")}.`);
      f.select(option);
    } else if (f instanceof PDFTextField) {
      const text = String(v ?? "");
      if (/[^\u0000-\u00ff]/.test(text)) {
        // Form fonts have no Arabic letters: the value is drawn in the field's place instead.
        const spots = f.acroField.getWidgets().map((w) => {
          const page = doc.getPages().find((p) => p.ref === w.P()) ?? doc.getPages().find((p) => p.node.Annots()?.asArray().some((r) => doc.context.lookup(r) === w.dict));
          return { page, r: w.getRectangle() };
        });
        const refs = f.acroField.getWidgets().map((w) => doc.context.getObjectRef(w.dict));
        form.removeField(f);
        // The library leaves the page pointing at what it removed; strict readers complain.
        for (const p of doc.getPages()) {
          const annots = p.node.Annots();
          for (let i = (annots?.size() ?? 0) - 1; i >= 0; i--) if (refs.some((r) => r && annots?.get(i) === r)) annots?.remove(i);
        }
        for (const { page, r } of spots) {
          if (!page) continue;
          let size = Math.min(12, Math.max(7, r.height * 0.6));
          const wide = measureWith(face)(text, size);
          if (wide > r.width - 6) size = Math.max(6, (size * (r.width - 6)) / wide);
          draw(page, face, text, { x: r.x + 3, right: r.x + r.width - 3, y: r.y + (r.height - size) / 2 + size * 0.2 }, size);
        }
      } else f.setText(text);
    }
    log.push(name);
  }
  return { bytes: await doc.save(), text: `Filled: ${log.join(", ")}.` };
}

/* ------------------------------ Tools ------------------------------ */

const FILE = { type: "string", description: "File id (up_…) shown with the attached or edited file." };

export function editFileTools(uid: string): Tool[] {
  const load = async (id: unknown, want: (keyof typeof MIME)[]) => {
    if (!isUploadId(id)) throw new Error("Give the file id (up_…) shown with the file. If there is none, ask the user to attach the file again.");
    const f = await originalOf(uid, id);
    if (!f) throw new Error("The original of this file is no longer kept (about a day). Ask the user to attach it again.");
    const kind = kindOf(f.name, f.mime);
    if (!kind || !(want as string[]).includes(kind)) throw new Error(`"${f.name}" is not a ${want.join(" or ")} file.`);
    assertRealFile(f.bytes, kind);
    return { ...f, kind: kind as keyof typeof MIME };
  };
  const give = async (name: string, kind: keyof typeof MIME, bytes: Uint8Array, text: string): Promise<ToolResult> => {
    const base = name.replace(/\.[^.]+$/, "").replace(/ \((?:edited|معدّل)(?: \d+)?\)$/, "");
    const out = `${base} (${/[\u0600-\u06ff]/.test(base) ? "معدّل" : "edited"}).${kind}`;
    // Kept a day as well, so the next change can start from this version.
    const id = await keepUpload(uid, bytes, out, MIME[kind]).catch(() => undefined);
    const file: ProducedFile = { name: out, mime: MIME[kind], base64: Buffer.from(bytes).toString("base64"), size: bytes.length, ...(id ? { upload: id } : {}) };
    return { text: `${text}\nThe edited copy is shown to the user with a download button${id ? ` (file id ${id}, use it for further changes)` : ""}. Say in one or two lines what changed.`, files: [file] };
  };
  return [
    {
      name: "edit_document",
      description:
        "Change a Word (.docx) or PowerPoint (.pptx) file the user attached, keeping its exact look. changes: replace words (find must match the file's text letter for letter, inside one paragraph; keep it short but unique; all: true for every place). " +
        "paragraphs (Word only): add text after the paragraph containing some words, or remove that paragraph. Put all changes in one call.",
      parameters: {
        type: "object",
        properties: {
          file: FILE,
          changes: { type: "array", maxItems: 80, items: { type: "object", properties: { find: { type: "string" }, replace: { type: "string" }, all: { type: "boolean" } }, required: ["find", "replace"], additionalProperties: false } },
          paragraphs: { type: "array", maxItems: 40, items: { type: "object", properties: { after: { type: "string" }, text: { type: "string" }, remove: { type: "string" } }, additionalProperties: false } },
        },
        required: ["file"],
        additionalProperties: false,
      },
      async run(a) {
        const f = await load(a.file, ["docx", "pptx"]);
        const bytes = await editOffice(f.bytes, f.kind as "docx" | "pptx", a as { changes?: TextChange[]; paragraphs?: { after?: string; text?: string; remove?: string }[] });
        return give(f.name, f.kind, bytes, "Done: all changes were made.");
      },
    },
    {
      name: "edit_sheet",
      description:
        'Change an Excel (.xlsx) file the user attached, keeping its formats and formulas. First read (sheet, range) to see cell addresses; then set cells ("=B2*C2" is a formula), append rows (they copy the style of the last row) or delete_rows, all in one call.',
      parameters: {
        type: "object",
        properties: {
          file: FILE,
          read: { type: "object", properties: { sheet: { type: "string" }, range: { type: "string", description: "e.g. A1:F40" } }, additionalProperties: false },
          set: { type: "array", maxItems: 300, items: { type: "object", properties: { sheet: { type: "string" }, cell: { type: "string" }, value: { type: ["string", "number", "boolean", "null"] } }, required: ["cell", "value"], additionalProperties: false } },
          append: { type: "array", maxItems: 10, items: { type: "object", properties: { sheet: { type: "string" }, rows: { type: "array", maxItems: 300, items: { type: "array", items: { type: ["string", "number", "null"] } } } }, required: ["rows"], additionalProperties: false } },
          delete_rows: { type: "array", maxItems: 50, items: { type: "object", properties: { sheet: { type: "string" }, from: { type: "integer" }, count: { type: "integer" } }, required: ["from"], additionalProperties: false } },
          accept_chart_loss: { type: "boolean" },
        },
        required: ["file"],
        additionalProperties: false,
      },
      maxResultChars: 9_000,
      async run(a) {
        const f = await load(a.file, ["xlsx"]);
        const r = await editSheet(f.bytes, a as SheetArgs);
        return r.bytes ? give(f.name, "xlsx", r.bytes, r.text) : { text: r.text };
      },
    },
    {
      name: "edit_pdf",
      description:
        "Work on PDFs the user attached: merge files (in the order given), keep_pages / delete_pages (also to split or reorder: pages \"3,1-2\"), rotate, form_fields (list) then fill_form (values), " +
        "or write text on a page that has no fields (x, y in percent from the top-left corner; Arabic runs left from x). After write, tell the user to check the positions. The words already printed in a PDF can't be changed.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["merge", "keep_pages", "delete_pages", "rotate", "form_fields", "fill_form", "write"] },
          files: { type: "array", minItems: 1, maxItems: 10, items: FILE },
          pages: { type: "string", description: 'e.g. "1-3,5"' },
          angle: { type: "integer", description: "90, 180, 270" },
          values: { type: "object", additionalProperties: true },
          text: { type: "array", maxItems: 100, items: { type: "object", properties: { page: { type: "integer" }, x: { type: "number" }, y: { type: "number" }, text: { type: "string" }, size: { type: "number" } }, required: ["page", "x", "y", "text"], additionalProperties: false } },
        },
        required: ["action", "files"],
        additionalProperties: false,
      },
      maxResultChars: 9_000,
      async run(a) {
        const list = await Promise.all((a.files as string[]).map((id) => load(id, ["pdf"])));
        const r = await editPdf(list.map((f) => f.bytes), a as unknown as PdfArgs);
        return r.bytes ? give(list[0].name, "pdf", r.bytes, r.text) : { text: r.text };
      },
    },
  ];
}
