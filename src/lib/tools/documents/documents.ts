/**
 * Document-creation skills: create_pdf / create_docx / create_xlsx / create_pptx.
 *
 * Each handler takes structured content from the model (title, sections with
 * headings/paragraphs/bullets, an optional table, slides for PPTX) and builds
 * a REAL file with the matching library. DOCX/XLSX/PPTX handle Arabic
 * natively (RTL flags set per paragraph/sheet/slide). PDF is the hard case:
 * pdf-lib's standard fonts have no Arabic glyphs and do no shaping, so
 * Arabic words are reshaped (arabic-persian-reshaper) and drawn ONE WORD
 * per drawText call with an embedded subset Amiri font (OFL, base64 in
 * ./fonts/amiri.ts) — see ./arabic.ts for why whole lines do not work
 * (fontkit reverses RTL glyph runs, which un-reverses whole lines).
 *
 * All handlers validate their arguments server-side and cap sizes so a
 * runaway model cannot produce a multi-megabyte file in a serverless call.
 */

import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import ExcelJS from "exceljs";
import PptxGenJS from "pptxgenjs";
import { isArabicLine, linePieces, logicalLineWidth, wrapLines } from "./arabic";
import { isArabicText } from "@/lib/i18n";
import type { ProducedFile, ToolResult } from "@/lib/agent/types";

/* ------------------------------------------------------------------ */
/* Shared argument validation                                          */
/* ------------------------------------------------------------------ */

const MAX_TITLE = 200;
const MAX_SECTIONS = 20;
const MAX_ITEMS = 40;
const MAX_ROWS = 200;
const MAX_COLS = 8;
const MAX_CELL = 500;
const MAX_SLIDES = 20;

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asStr(value: unknown, max: number): string {
  const s = asString(value).trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function asStrArray(value: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => asStr(v, maxLen))
    .filter((s) => s !== "")
    .slice(0, maxItems);
}

export interface DocSection {
  heading: string;
  paragraphs: string[];
  bullets: string[];
}

export interface DocTable {
  headers: string[];
  rows: string[][];
}

function asSections(value: unknown): DocSection[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_SECTIONS).map((raw) => {
    const s = (raw ?? {}) as Record<string, unknown>;
    return {
      heading: asStr(s.heading, MAX_TITLE),
      paragraphs: asStrArray(s.paragraphs, MAX_ITEMS, 2000),
      bullets: asStrArray(s.bullets, MAX_ITEMS, 500),
    };
  });
}

function asTable(value: unknown): DocTable | null {
  if (!value || typeof value !== "object") return null;
  const t = value as Record<string, unknown>;
  const headers = asStrArray(t.headers, MAX_COLS, 200);
  if (!Array.isArray(t.rows)) return headers.length > 0 ? { headers, rows: [] } : null;
  const rows = t.rows.slice(0, MAX_ROWS).map((r) =>
    (Array.isArray(r) ? r : []).slice(0, MAX_COLS).map((c) => asStr(c, MAX_CELL)),
  );
  if (headers.length === 0 && rows.length === 0) return null;
  return { headers, rows };
}

function asSlides(value: unknown): { title: string; bullets: string[]; text: string }[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_SLIDES).map((raw) => {
    const s = (raw ?? {}) as Record<string, unknown>;
    return {
      title: asStr(s.title, MAX_TITLE),
      bullets: asStrArray(s.bullets, 12, 500),
      text: asStr(s.text, 2000),
    };
  });
}

/** Filename stem from a title. Keeps letters in any script ("تقرير المبيعات"
 * → "تقرير-المبيعات") — the file is downloaded client-side via a.download,
 * so Unicode names are safe. Falls back to "document" when no letter is left. */
export function slugify(title: string): string {
  const slug = title
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return /\p{L}/u.test(slug) ? slug : "document";
}

interface LayoutGlyph {
  id: number;
  codePoints: number[];
  advanceWidth: number;
}

/**
 * pdf-lib (non-subset embedding) builds the font's ToUnicode map and width
 * table only from glyphs reachable through the font's cmap. Amiri's layout
 * substitutes some glyphs (e.g. the period after Latin letters becomes an
 * alternate glyph), so those were missing: copy-paste showed "ኹ" instead
 * of "." and viewers used a default width. This hook records every glyph
 * the layout produces and adds missing ones to the embedder's glyph list
 * (kept sorted by id), before the font is written on save.
 */
function trackLayoutGlyphs(font: PDFFont): void {
  const embedder = (font as unknown as {
    embedder?: {
      font?: { layout: (t: string, f?: unknown) => { glyphs: LayoutGlyph[] } };
      fontFeatures?: unknown;
      glyphCache?: { access: () => LayoutGlyph[] };
      encodeText: (t: string) => unknown;
    };
  }).embedder;
  if (!embedder?.font || !embedder.glyphCache) return;
  const cache = embedder.glyphCache.access();
  const known = new Set(cache.map((g) => g.id));
  const original = embedder.encodeText.bind(embedder);
  embedder.encodeText = (text: string) => {
    for (const g of embedder.font!.layout(text, embedder.fontFeatures).glyphs) {
      if (known.has(g.id) || g.codePoints.length === 0) continue;
      known.add(g.id);
      let i = cache.length;
      while (i > 0 && cache[i - 1].id > g.id) i--;
      cache.splice(i, 0, g);
    }
    return original(text);
  };
}

function toFile(name: string, mime: string, bytes: Uint8Array): ProducedFile {
  const buf = Buffer.from(bytes);
  return { name, mime, base64: buf.toString("base64"), size: buf.length };
}

function hasContent(sections: DocSection[], table: DocTable | null): boolean {
  return (
    sections.some((s) => s.heading || s.paragraphs.length > 0 || s.bullets.length > 0) ||
    table !== null
  );
}

/* ------------------------------------------------------------------ */
/* PDF (pdf-lib + embedded Amiri + reshaped Arabic)                    */
/* ------------------------------------------------------------------ */

const PAGE_W = 595.28; // A4
const PAGE_H = 841.89;
const MARGIN = 56;
const CONTENT_W = PAGE_W - MARGIN * 2;

interface PdfCursor {
  page: ReturnType<PDFDocument["addPage"]>;
  y: number;
}

function newPdfPage(doc: PDFDocument): PdfCursor {
  return { page: doc.addPage([PAGE_W, PAGE_H]), y: PAGE_H - MARGIN };
}

export async function createPdf(args: Record<string, unknown>): Promise<ToolResult> {
  const title = asStr(args.title, MAX_TITLE);
  const sections = asSections(args.sections);
  const table = asTable(args.table);
  if (!title && !hasContent(sections, table)) {
    throw new Error("create_pdf needs a title and at least one section or a table.");
  }

  // Lazy-load the font bytes only when a PDF is actually generated.
  const { AMIRI_FONT_BASE64 } = await import("./fonts/amiri");
  const doc = await PDFDocument.create();
  // fontkit must be registered on the instance before embedding a custom font.
  doc.registerFontkit(fontkit);
  const font: PDFFont = await doc.embedFont(Buffer.from(AMIRI_FONT_BASE64, "base64"), {
    // IMPORTANT: subset must be FALSE. pdf-lib's fontkit subsetting corrupts
    // Arabic presentation-form glyphs (verified visually: most glyphs render
    // blank/fragmented with subset:true, perfect with subset:false). The
    // embedded font is already pre-subset with fontTools (305KB), so whole
    // embedding costs ~310KB per PDF — acceptable for correct Arabic.
    subset: false,
  });
  trackLayoutGlyphs(font);
  const measure = (text: string, size: number) => font.widthOfTextAtSize(text, size);

  let cursor = newPdfPage(doc);
  const needSpace = (height: number) => {
    if (cursor.y - height < MARGIN) cursor = newPdfPage(doc);
  };

  /** Draw one logical line, per word (see ./arabic.ts). RTL lines are
   *  right-aligned against rightX; LTR lines start at leftX. */
  function drawLine(logical: string, leftX: number, rightX: number, y: number, size: number): void {
    const pieces = linePieces(logical);
    if (pieces.length === 0) return;
    const spaceW = measure(" ", size);
    let total = 0;
    for (const p of pieces) {
      total += measure(p.text, size) + (p.spaceAfter ? spaceW : 0);
    }
    let x = isArabicLine(logical) ? rightX - total : leftX;
    for (const p of pieces) {
      cursor.page.drawText(p.text, {
        x,
        y,
        size,
        font,
        color: rgb(0, 0, 0),
      });
      x += measure(p.text, size) + (p.spaceAfter ? spaceW : 0);
    }
  }

  /** Draw one wrapped logical paragraph. Returns the new y. */
  function drawParagraph(text: string, size: number, lineHeight: number, indent = 0): void {
    const width = CONTENT_W - indent;
    const lines = wrapLines(text, width, size, measure);
    for (const logical of lines) {
      needSpace(lineHeight);
      drawLine(logical, MARGIN + indent, MARGIN + indent + width, cursor.y - size, size);
      cursor.y -= lineHeight;
    }
  }

  function drawBullet(text: string, size: number): void {
    const rtl = isArabicLine(text);
    const lineHeight = size * 1.55;
    // Text area: bullet column (16pt) + gap on the bullet side.
    const width = rtl ? CONTENT_W - 32 : CONTENT_W - 16;
    const lines = wrapLines(text, width, size, measure);
    for (const logical of lines) {
      needSpace(lineHeight);
      if (rtl) {
        // Bullet at the right edge, text right-aligned inside.
        cursor.page.drawText("•", {
          x: PAGE_W - MARGIN - measure("•", size),
          y: cursor.y - size,
          size,
          font,
          color: rgb(0, 0, 0),
        });
        drawLine(logical, MARGIN + 16, PAGE_W - MARGIN - 16, cursor.y - size, size);
      } else {
        cursor.page.drawText("•", {
          x: MARGIN,
          y: cursor.y - size,
          size,
          font,
          color: rgb(0, 0, 0),
        });
        drawLine(logical, MARGIN + 16, PAGE_W - MARGIN, cursor.y - size, size);
      }
      cursor.y -= lineHeight;
    }
  }

  function drawTable(t: DocTable): void {
    const cols = Math.max(t.headers.length, ...t.rows.map((r) => r.length));
    if (cols === 0) return;
    const colW = CONTENT_W / cols;
    const rowH = 22;
    const headerH = 24;
    const cell = (text: string, size: number) => {
      let v = text;
      if (logicalLineWidth(v, size, measure) > colW - 12) {
        // Truncate to fit one line.
        while (v.length > 1 && logicalLineWidth(`${v}…`, size, measure) > colW - 12) {
          v = v.slice(0, -1);
        }
        v = `${v}…`;
      }
      return v;
    };
    const drawRow = (values: string[], isHeader: boolean) => {
      needSpace(isHeader ? headerH : rowH);
      const h = isHeader ? headerH : rowH;
      const top = cursor.y;
      if (isHeader) {
        cursor.page.drawRectangle({
          x: MARGIN,
          y: top - h,
          width: CONTENT_W,
          height: h,
          color: rgb(0.92, 0.92, 0.92),
        });
      }
      values.forEach((raw, i) => {
        const text = cell(raw, 11);
        drawLine(text, MARGIN + i * colW + 6, MARGIN + (i + 1) * colW - 6, top - h + 7, 11);
      });
      cursor.y -= h;
    };
    if (t.headers.length > 0) drawRow(t.headers, true);
    for (const row of t.rows) {
      const padded = [...row];
      while (padded.length < cols) padded.push("");
      drawRow(padded, false);
    }
    cursor.y -= 6;
  }

  // Title
  if (title) {
    needSpace(34);
    drawLine(title, MARGIN, PAGE_W - MARGIN, cursor.y - 22, 22);
    cursor.y -= 40;
  }

  for (const section of sections) {
    if (section.heading) {
      needSpace(26);
      cursor.y -= 6;
      drawParagraph(section.heading, 15, 22);
      cursor.y -= 2;
    }
    for (const p of section.paragraphs) drawParagraph(p, 12, 19);
    for (const b of section.bullets) drawBullet(b, 12);
    if (section.paragraphs.length > 0 || section.bullets.length > 0) cursor.y -= 4;
  }
  if (table) drawTable(table);

  const bytes = await doc.save();
  const name = `${slugify(title || "document")}.pdf`;
  const file = toFile(name, "application/pdf", bytes);
  return {
    text: `Created PDF "${name}" (${(file.size / 1024).toFixed(1)} KB).`,
    files: [file],
  };
}

/* ------------------------------------------------------------------ */
/* DOCX (docx)                                                         */
/* ------------------------------------------------------------------ */

function docxPara(text: string, opts: { heading?: number; bullet?: boolean } = {}): Paragraph {
  const rtl = isArabicText(text);
  return new Paragraph({
    heading: opts.heading === 2 ? HeadingLevel.HEADING_2 : undefined,
    alignment: rtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
    bidirectional: rtl,
    bullet: opts.bullet ? { level: 0 } : undefined,
    spacing: { after: 120 },
    children: [new TextRun({ text, size: opts.heading === 2 ? 28 : 24 })],
  });
}

export async function createDocx(args: Record<string, unknown>): Promise<ToolResult> {
  const title = asStr(args.title, MAX_TITLE);
  const sections = asSections(args.sections);
  const table = asTable(args.table);
  if (!title && !hasContent(sections, table)) {
    throw new Error("create_docx needs a title and at least one section or a table.");
  }

  const children: (Paragraph | Table)[] = [];
  if (title) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.TITLE,
        alignment: isArabicText(title) ? AlignmentType.RIGHT : AlignmentType.LEFT,
        bidirectional: isArabicText(title),
        children: [new TextRun({ text: title, size: 44 })],
      }),
    );
  }
  for (const section of sections) {
    if (section.heading) children.push(docxPara(section.heading, { heading: 2 }));
    for (const p of section.paragraphs) children.push(docxPara(p));
    for (const b of section.bullets) children.push(docxPara(b, { bullet: true }));
  }
  if (table) {
    const cols = Math.max(table.headers.length, ...table.rows.map((r) => r.length));
    const cellWidth = Math.floor(9360 / Math.max(cols, 1));
    const mkCell = (text: string, isHeader: boolean) =>
      new TableCell({
        width: { size: cellWidth, type: WidthType.DXA },
        shading: isHeader ? { type: ShadingType.CLEAR, fill: "EDEDED" } : undefined,
        borders: {
          top: { style: BorderStyle.SINGLE, size: 4 },
          bottom: { style: BorderStyle.SINGLE, size: 4 },
          left: { style: BorderStyle.SINGLE, size: 4 },
          right: { style: BorderStyle.SINGLE, size: 4 },
        },
        children: [
          new Paragraph({
            alignment: isArabicText(text) ? AlignmentType.RIGHT : AlignmentType.LEFT,
            bidirectional: isArabicText(text),
            children: [new TextRun({ text, size: 22, bold: isHeader })],
          }),
        ],
      });
    const rows: TableRow[] = [];
    if (table.headers.length > 0) {
      rows.push(
        new TableRow({
          tableHeader: true,
          children: [...table.headers, ...Array(Math.max(0, cols - table.headers.length)).fill("")].map(
            (h) => mkCell(h, true),
          ),
        }),
      );
    }
    for (const row of table.rows) {
      const padded = [...row];
      while (padded.length < cols) padded.push("");
      rows.push(new TableRow({ children: padded.map((c) => mkCell(c, false)) }));
    }
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows,
      }),
    );
  }

  const doc = new Document({ sections: [{ children }] });
  const buf = await Packer.toBuffer(doc);
  const name = `${slugify(title || "document")}.docx`;
  const file = toFile(
    name,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buf,
  );
  return {
    text: `Created Word document "${name}" (${(file.size / 1024).toFixed(1)} KB).`,
    files: [file],
  };
}

/* ------------------------------------------------------------------ */
/* XLSX (exceljs)                                                      */
/* ------------------------------------------------------------------ */

export async function createXlsx(args: Record<string, unknown>): Promise<ToolResult> {
  const title = asStr(args.title, MAX_TITLE);
  const table = asTable(args.table);
  const headers = asStrArray(args.headers, MAX_COLS, 200);
  const rows = Array.isArray(args.rows)
    ? args.rows.slice(0, MAX_ROWS).map((r) =>
        (Array.isArray(r) ? r : []).slice(0, MAX_COLS).map((c) => asStr(c, MAX_CELL)),
      )
    : [];
  const effectiveTable =
    table ?? (headers.length > 0 || rows.length > 0 ? { headers, rows } : null);
  if (!title && !effectiveTable) {
    throw new Error("create_xlsx needs a title and headers/rows, or a table.");
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = "Zamil";
  const sheetName = slugify(title || "sheet").slice(0, 31) || "Sheet1";
  const ws = wb.addWorksheet(sheetName);
  const allText = [title, ...(effectiveTable?.headers ?? []), ...(effectiveTable?.rows ?? []).flat()];
  const rtl = allText.some((v) => isArabicText(v));
  ws.views = [{ rightToLeft: rtl }];

  let rowIdx = 1;
  if (title) {
    ws.mergeCells(rowIdx, 1, rowIdx, Math.max(effectiveTable?.headers.length ?? 1, 1));
    const cell = ws.getCell(rowIdx, 1);
    cell.value = title;
    cell.font = { size: 14, bold: true };
    cell.alignment = { horizontal: rtl ? "right" : "left" };
    rowIdx += 2;
  }
  if (effectiveTable && effectiveTable.headers.length > 0) {
    const headerRow = ws.getRow(rowIdx);
    effectiveTable.headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = { bold: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEDEDED" } };
      cell.alignment = { horizontal: isArabicText(h) ? "right" : "left" };
    });
    rowIdx += 1;
  }
  for (const row of effectiveTable?.rows ?? []) {
    const r = ws.getRow(rowIdx);
    row.forEach((v, i) => {
      const cell = r.getCell(i + 1);
      cell.value = v;
      cell.alignment = { horizontal: isArabicText(v) ? "right" : "left" };
    });
    rowIdx += 1;
  }
  // Column widths from content, capped.
  const colCount = Math.max(effectiveTable?.headers.length ?? 1, 1);
  for (let i = 1; i <= colCount; i++) {
    let max = 12;
    ws.eachRow({ includeEmpty: false }, (row) => {
      const v = row.getCell(i).value;
      if (typeof v === "string") max = Math.max(max, Math.min(v.length + 2, 45));
    });
    ws.getColumn(i).width = max;
  }

  const buf = await wb.xlsx.writeBuffer();
  const name = `${slugify(title || "spreadsheet")}.xlsx`;
  const file = toFile(
    name,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    new Uint8Array(buf as ArrayBuffer),
  );
  return {
    text: `Created Excel spreadsheet "${name}" (${(file.size / 1024).toFixed(1)} KB).`,
    files: [file],
  };
}

/* ------------------------------------------------------------------ */
/* PPTX (pptxgenjs)                                                    */
/* ------------------------------------------------------------------ */

export async function createPptx(args: Record<string, unknown>): Promise<ToolResult> {
  const title = asStr(args.title, MAX_TITLE);
  const slides = asSlides(args.slides);
  const sections = asSections(args.sections);
  if (!title && slides.length === 0 && !hasContent(sections, null)) {
    throw new Error("create_pptx needs a title and slides or sections.");
  }

  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "WIDE", width: 13.33, height: 7.5 });
  pptx.layout = "WIDE";
  pptx.author = "Zamil";
  pptx.title = title || "Presentation";

  const addTitleSlide = () => {
    const slide = pptx.addSlide();
    slide.background = { color: "FFFFFF" };
    const rtl = isArabicText(title);
    slide.addText(title || "Presentation", {
      x: 0.8,
      y: 2.6,
      w: 11.7,
      h: 1.4,
      fontSize: 40,
      bold: true,
      color: "000000",
      align: rtl ? "right" : "left",
      rtlMode: rtl,
    });
    slide.addText("Zamil", {
      x: 0.8,
      y: 4.2,
      w: 11.7,
      h: 0.6,
      fontSize: 18,
      color: "666666",
      align: rtl ? "right" : "left",
      rtlMode: rtl,
    });
  };

  const addContentSlide = (heading: string, bullets: string[], text: string) => {
    const slide = pptx.addSlide();
    slide.background = { color: "FFFFFF" };
    const all = [heading, text, ...bullets].join(" ");
    const rtl = isArabicText(all);
    if (heading) {
      slide.addText(heading, {
        x: 0.7,
        y: 0.5,
        w: 11.9,
        h: 0.9,
        fontSize: 28,
        bold: true,
        color: "000000",
        align: rtl ? "right" : "left",
        rtlMode: rtl,
      });
    }
    const lines: string[] = [];
    if (text) lines.push(text);
    for (const b of bullets) lines.push(`•  ${b}`);
    if (lines.length > 0) {
      slide.addText(lines.join("\n"), {
        x: 0.7,
        y: 1.6,
        w: 11.9,
        h: 5.2,
        fontSize: 18,
        color: "222222",
        align: rtl ? "right" : "left",
        rtlMode: rtl,
        valign: "top",
        lineSpacingMultiple: 1.4,
      });
    }
  };

  addTitleSlide();
  if (slides.length > 0) {
    for (const s of slides) addContentSlide(s.title, s.bullets, s.text);
  } else {
    for (const s of sections) {
      addContentSlide(s.heading, s.bullets, s.paragraphs.join("\n"));
    }
  }

  const base64 = (await pptx.write({ outputType: "base64" })) as string;
  const name = `${slugify(title || "presentation")}.pptx`;
  const file: ProducedFile = {
    name,
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    base64,
    size: Buffer.from(base64, "base64").length,
  };
  return {
    text: `Created PowerPoint presentation "${name}" (${(file.size / 1024).toFixed(1)} KB).`,
    files: [file],
  };
}
