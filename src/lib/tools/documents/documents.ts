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
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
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
  /** Optional picture (upload_… or img_… id) shown under the section. */
  imageId?: string;
}

/** Look-and-feel options shared by every document type. */
export interface DocOptions {
  /** Accent color as rrggbb (no #). */
  accent: string;
  cover: { subtitle: string; author: string; date: string } | null;
  /** Resolves an image id to bytes (provided by the tool layer). */
  loadImage?: (id: string) => Promise<Buffer>;
}

export function docOptions(args: Record<string, unknown>, loadImage?: (id: string) => Promise<Buffer>): DocOptions {
  const raw = typeof args.accent_color === "string" ? args.accent_color.trim().replace(/^#/, "") : "";
  const accent = /^[0-9a-f]{6}$/i.test(raw) ? raw.toUpperCase() : "1F4E79";
  const c = args.cover;
  const cover =
    c === true || (c && typeof c === "object")
      ? {
          subtitle: asStr((c as Record<string, unknown>)?.subtitle ?? args.subtitle, 300),
          author: asStr((c as Record<string, unknown>)?.author ?? args.author, 120),
          date: asStr((c as Record<string, unknown>)?.date, 60),
        }
      : null;
  return { accent, cover, loadImage };
}

function hexRgb(hex: string): [number, number, number] {
  return [parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255];
}

/** A light tint of the accent (for table headers). */
function tint(hex: string, amount = 0.85): string {
  return [0, 2, 4]
    .map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) + (255 - parseInt(hex.slice(i, i + 2), 16)) * amount))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

/** Picture bytes as PNG (pdf-lib/docx/pptx cannot read WebP), max 1400 px. */
async function pngOf(opts: DocOptions, id: string | undefined): Promise<{ png: Buffer; width: number; height: number } | null> {
  if (!id || !opts.loadImage) return null;
  try {
    const sharp = (await import("sharp")).default;
    const { data, info } = await sharp(await opts.loadImage(id))
      .rotate()
      .resize(1400, 1400, { fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer({ resolveWithObject: true });
    return { png: data, width: info.width, height: info.height };
  } catch {
    return null;
  }
}

/** Re-read a created file and confirm the expected headings are in it. */
async function verifyText(base64: string, name: string, mime: string, expected: string[]): Promise<string> {
  const want = expected.filter((e) => e && e.length > 1);
  if (want.length === 0) return "";
  try {
    const { extractFile } = await import("@/lib/extract");
    const { text } = await extractFile(new Uint8Array(Buffer.from(base64, "base64")), name, mime);
    const norm = (v: string) => v.replace(/\s+/g, " ").trim();
    const body = norm(text);
    const missing = want.filter((w) => !body.includes(norm(w)));
    return missing.length === 0
      ? `Verified: all ${want.length} headings are in the file.`
      : `Warning: ${missing.length} heading(s) missing after re-reading: ${missing.slice(0, 3).join(", ")}.`;
  } catch {
    return "";
  }
}

/** Headings outline shown on the file card in the chat. */
function outlineOf(title: string, sections: DocSection[]): string[] {
  return [title, ...sections.map((s) => s.heading)].filter(Boolean).slice(0, 12);
}

export interface DocTable {
  headers: string[];
  rows: string[][];
}

function asSections(value: unknown): DocSection[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_SECTIONS).map((raw) => {
    const s = (raw ?? {}) as Record<string, unknown>;
    const imageId = asStr(s.image_id, 64);
    return {
      heading: asStr(s.heading, MAX_TITLE),
      paragraphs: asStrArray(s.paragraphs, MAX_ITEMS, 2000),
      bullets: asStrArray(s.bullets, MAX_ITEMS, 500),
      ...(imageId ? { imageId } : {}),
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

interface SlideSpec {
  title: string;
  bullets: string[];
  text: string;
  imageId?: string;
  notes?: string;
  chart?: { type: "bar" | "line" | "pie"; title: string; labels: string[]; series: { name: string; values: number[] }[] };
}

function asChart(value: unknown): SlideSpec["chart"] {
  if (!value || typeof value !== "object") return undefined;
  const c = value as Record<string, unknown>;
  const labels = asStrArray(c.labels, 30, 80);
  const series = Array.isArray(c.series)
    ? c.series.slice(0, 6).map((raw) => {
        const r = (raw ?? {}) as Record<string, unknown>;
        return {
          name: asStr(r.name, 80) || "Series",
          values: (Array.isArray(r.values) ? r.values : []).slice(0, 30).map((v) => Number(v) || 0),
        };
      })
    : [];
  if (!labels.length || !series.length) return undefined;
  const type = c.type === "line" || c.type === "pie" ? c.type : "bar";
  return { type, title: asStr(c.title, 120), labels, series };
}

function asSlides(value: unknown): SlideSpec[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_SLIDES).map((raw) => {
    const s = (raw ?? {}) as Record<string, unknown>;
    const imageId = asStr(s.image_id, 64);
    const notes = asStr(s.notes, 3000);
    const chart = asChart(s.chart);
    return {
      title: asStr(s.title, MAX_TITLE),
      bullets: asStrArray(s.bullets, 12, 500),
      text: asStr(s.text, 2000),
      ...(imageId ? { imageId } : {}),
      ...(notes ? { notes } : {}),
      ...(chart ? { chart } : {}),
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

export async function createPdf(args: Record<string, unknown>, opts: DocOptions = docOptions(args)): Promise<ToolResult> {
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

  const [ar, ag, ab] = hexRgb(opts.accent);
  const accent = rgb(ar, ag, ab);
  const [tr, tg, tb] = hexRgb(tint(opts.accent));
  let cursor = newPdfPage(doc);
  const needSpace = (height: number) => {
    if (cursor.y - height < MARGIN + 18) cursor = newPdfPage(doc);
  };
  let lineColor = rgb(0, 0, 0);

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
        color: lineColor,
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
          color: rgb(tr, tg, tb),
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

  // Cover page
  if (opts.cover) {
    const page = cursor.page;
    page.drawRectangle({ x: 0, y: PAGE_H * 0.55, width: PAGE_W, height: PAGE_H * 0.45, color: accent });
    lineColor = rgb(1, 1, 1);
    const titleLines = wrapLines(title || "Document", CONTENT_W, 30, measure).slice(0, 3);
    let y = PAGE_H * 0.55 + 60 + (titleLines.length - 1) * 40;
    for (const l of titleLines) {
      drawLine(l, MARGIN, PAGE_W - MARGIN, y, 30);
      y -= 40;
    }
    lineColor = rgb(0.25, 0.25, 0.25);
    let y2 = PAGE_H * 0.55 - 50;
    for (const [txt, size] of [[opts.cover.subtitle, 16], [opts.cover.author, 13], [opts.cover.date, 12]] as const) {
      if (!txt) continue;
      for (const l of wrapLines(txt, CONTENT_W, size, measure).slice(0, 3)) {
        drawLine(l, MARGIN, PAGE_W - MARGIN, y2, size);
        y2 -= size * 1.7;
      }
    }
    lineColor = rgb(0, 0, 0);
    cursor = newPdfPage(doc);
  }

  // Title
  if (title) {
    needSpace(40);
    lineColor = accent;
    drawLine(title, MARGIN, PAGE_W - MARGIN, cursor.y - 22, 22);
    lineColor = rgb(0, 0, 0);
    cursor.page.drawRectangle({ x: MARGIN, y: cursor.y - 34, width: CONTENT_W, height: 2, color: accent });
    cursor.y -= 48;
  }

  for (const section of sections) {
    if (section.heading) {
      needSpace(26);
      cursor.y -= 6;
      lineColor = accent;
      drawParagraph(section.heading, 15, 22);
      lineColor = rgb(0, 0, 0);
      cursor.y -= 2;
    }
    for (const p of section.paragraphs) drawParagraph(p, 12, 19);
    for (const b of section.bullets) drawBullet(b, 12);
    const pic = await pngOf(opts, section.imageId);
    if (pic) {
      const img = await doc.embedPng(pic.png);
      const scale = Math.min(CONTENT_W / pic.width, 300 / pic.height, 1);
      const w = pic.width * scale;
      const h = pic.height * scale;
      needSpace(h + 12);
      cursor.page.drawImage(img, { x: MARGIN + (CONTENT_W - w) / 2, y: cursor.y - h - 6, width: w, height: h });
      cursor.y -= h + 16;
    }
    if (section.paragraphs.length > 0 || section.bullets.length > 0) cursor.y -= 4;
  }
  if (table) drawTable(table);

  // Header and page numbers on every content page.
  const pages = doc.getPages();
  const first = opts.cover ? 1 : 0;
  const totalContent = pages.length - first;
  for (let i = first; i < pages.length; i++) {
    cursor = { page: pages[i], y: 0 };
    lineColor = rgb(0.45, 0.45, 0.45);
    const num = `${i - first + 1} / ${totalContent}`;
    cursor.page.drawText(num, { x: (PAGE_W - measure(num, 9)) / 2, y: 24, size: 9, font, color: lineColor });
    if (title && (i > first || opts.cover)) {
      const short = title.length > 70 ? `${title.slice(0, 69)}…` : title;
      drawLine(short, MARGIN, PAGE_W - MARGIN, PAGE_H - 32, 9);
    }
  }
  lineColor = rgb(0, 0, 0);

  const bytes = await doc.save();
  const name = `${slugify(title || "document")}.pdf`;
  const file = { ...toFile(name, "application/pdf", bytes), outline: outlineOf(title, sections) };
  return {
    text: `Created PDF "${name}" (${(file.size / 1024).toFixed(1)} KB, ${pages.length} page(s)${opts.cover ? ", with cover" : ""}).`,
    files: [file],
  };
}

/* ------------------------------------------------------------------ */
/* DOCX (docx)                                                         */
/* ------------------------------------------------------------------ */

function docxPara(text: string, opts: { heading?: number; bullet?: boolean; color?: string } = {}): Paragraph {
  const rtl = isArabicText(text);
  return new Paragraph({
    heading: opts.heading === 2 ? HeadingLevel.HEADING_2 : undefined,
    alignment: rtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
    bidirectional: rtl,
    bullet: opts.bullet ? { level: 0 } : undefined,
    spacing: { after: 120, before: opts.heading ? 240 : 0 },
    children: [new TextRun({ text, size: opts.heading === 2 ? 28 : 24, bold: opts.heading === 2, color: opts.color, rightToLeft: rtl })],
  });
}

export async function createDocx(args: Record<string, unknown>, opts: DocOptions = docOptions(args)): Promise<ToolResult> {
  const title = asStr(args.title, MAX_TITLE);
  const sections = asSections(args.sections);
  const table = asTable(args.table);
  if (!title && !hasContent(sections, table)) {
    throw new Error("create_docx needs a title and at least one section or a table.");
  }

  const children: (Paragraph | Table)[] = [];
  const rtlTitle = isArabicText(title);
  if (opts.cover) {
    const line = (text: string, size: number, color: string, bold = false, before = 0) =>
      new Paragraph({
        alignment: AlignmentType.CENTER,
        bidirectional: isArabicText(text),
        spacing: { before },
        children: [new TextRun({ text, size, color, bold, rightToLeft: isArabicText(text) })],
      });
    children.push(line(title || "Document", 56, opts.accent, true, 3600));
    if (opts.cover.subtitle) children.push(line(opts.cover.subtitle, 30, "555555", false, 240));
    if (opts.cover.author) children.push(line(opts.cover.author, 24, "333333", false, 1200));
    if (opts.cover.date) children.push(line(opts.cover.date, 22, "777777", false, 120));
    children.push(new Paragraph({ children: [new PageBreak()] }));
  }
  if (title) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.TITLE,
        alignment: rtlTitle ? AlignmentType.RIGHT : AlignmentType.LEFT,
        bidirectional: rtlTitle,
        children: [new TextRun({ text: title, size: 44, color: opts.accent, bold: true, rightToLeft: rtlTitle })],
      }),
    );
  }
  for (const section of sections) {
    if (section.heading) children.push(docxPara(section.heading, { heading: 2, color: opts.accent }));
    for (const p of section.paragraphs) children.push(docxPara(p));
    for (const b of section.bullets) children.push(docxPara(b, { bullet: true }));
    const pic = await pngOf(opts, section.imageId);
    if (pic) {
      const w = Math.min(600, pic.width);
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [new ImageRun({ type: "png", data: pic.png, transformation: { width: w, height: Math.round((pic.height * w) / pic.width) } })],
        }),
      );
    }
  }
  if (table) {
    const cols = Math.max(table.headers.length, ...table.rows.map((r) => r.length));
    const cellWidth = Math.floor(9360 / Math.max(cols, 1));
    const mkCell = (text: string, isHeader: boolean) =>
      new TableCell({
        width: { size: cellWidth, type: WidthType.DXA },
        shading: isHeader ? { type: ShadingType.CLEAR, fill: tint(opts.accent) } : undefined,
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

  const headerText = title.length > 80 ? `${title.slice(0, 79)}…` : title;
  const doc = new Document({
    sections: [
      {
        properties: { titlePage: Boolean(opts.cover) },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: rtlTitle ? AlignmentType.RIGHT : AlignmentType.LEFT,
                bidirectional: rtlTitle,
                children: [new TextRun({ text: headerText, size: 18, color: "888888", rightToLeft: rtlTitle })],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES], size: 18, color: "888888" })],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
  const buf = await Packer.toBuffer(doc);
  const name = `${slugify(title || "document")}.docx`;
  const file = {
    ...toFile(name, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buf),
    outline: outlineOf(title, sections),
  };
  const check = await verifyText(file.base64, name, file.mime, [title, ...sections.map((s) => s.heading)]);
  return {
    text: `Created Word document "${name}" (${(file.size / 1024).toFixed(1)} KB${opts.cover ? ", with cover" : ""}). ${check}`,
    files: [file],
  };
}

/* ------------------------------------------------------------------ */
/* XLSX (exceljs)                                                      */
/* ------------------------------------------------------------------ */

interface SheetSpec {
  name: string;
  headers: string[];
  rows: string[][];
  totals: boolean;
}

/** "1,250" → 1250, "12.5%" → 0.125 (shown as %), others stay text. */
function cellValue(v: string): { value: string | number; percent?: boolean } {
  const t = v.trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) || /^-?\d+(\.\d+)?$/.test(t)) return { value: Number(t.replace(/,/g, "")) };
  if (/^-?\d+(\.\d+)?%$/.test(t)) return { value: Number(t.slice(0, -1)) / 100, percent: true };
  return { value: v };
}

function asRows(value: unknown): string[][] {
  return Array.isArray(value)
    ? value.slice(0, MAX_ROWS).map((r) => (Array.isArray(r) ? r : []).slice(0, MAX_COLS).map((c) => asStr(c, MAX_CELL)))
    : [];
}

export async function createXlsx(args: Record<string, unknown>, opts: DocOptions = docOptions(args)): Promise<ToolResult> {
  const title = asStr(args.title, MAX_TITLE);
  const sheets: SheetSpec[] = [];
  if (Array.isArray(args.sheets)) {
    for (const raw of args.sheets.slice(0, 10)) {
      const r = (raw ?? {}) as Record<string, unknown>;
      sheets.push({ name: asStr(r.name, 31), headers: asStrArray(r.headers, MAX_COLS, 200), rows: asRows(r.rows), totals: r.totals === true });
    }
  }
  if (sheets.length === 0) {
    const table = asTable(args.table);
    const headers = table?.headers ?? asStrArray(args.headers, MAX_COLS, 200);
    const rows = table?.rows ?? asRows(args.rows);
    if (headers.length || rows.length) sheets.push({ name: "", headers, rows, totals: args.totals === true });
  }
  if (!title && sheets.length === 0) throw new Error("create_xlsx needs a title and headers/rows, sheets, or a table.");

  const wb = new ExcelJS.Workbook();
  wb.creator = "Zamil";
  const usedNames = new Set<string>();
  for (const [si, sheet] of (sheets.length ? sheets : [{ name: "", headers: [], rows: [], totals: false }]).entries()) {
    let sheetName = (sheet.name || (si === 0 ? title : `Sheet ${si + 1}`) || "Sheet1").replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || `Sheet${si + 1}`;
    while (usedNames.has(sheetName)) sheetName = `${sheetName.slice(0, 28)} ${si + 1}`;
    usedNames.add(sheetName);
    const ws = wb.addWorksheet(sheetName);
    const allText = [title, ...sheet.headers, ...sheet.rows.flat()];
    const rtl = allText.some((v) => isArabicText(v));
    const cols = Math.max(sheet.headers.length, ...sheet.rows.map((r) => r.length), 1);

    let rowIdx = 1;
    if (title && si === 0) {
      ws.mergeCells(rowIdx, 1, rowIdx, cols);
      const cell = ws.getCell(rowIdx, 1);
      cell.value = title;
      cell.font = { size: 14, bold: true, color: { argb: `FF${opts.accent}` } };
      cell.alignment = { horizontal: rtl ? "right" : "left" };
      rowIdx += 2;
    }
    const headerRowIdx = sheet.headers.length ? rowIdx : 0;
    if (sheet.headers.length) {
      const headerRow = ws.getRow(rowIdx);
      sheet.headers.forEach((h, i) => {
        const cell = headerRow.getCell(i + 1);
        cell.value = h;
        cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${opts.accent}` } };
        cell.alignment = { horizontal: isArabicText(h) ? "right" : "center", vertical: "middle" };
      });
      headerRow.height = 22;
      rowIdx += 1;
    }
    const firstData = rowIdx;
    const numericCols = new Set<number>();
    for (const row of sheet.rows) {
      const r = ws.getRow(rowIdx);
      row.forEach((v, i) => {
        const cell = r.getCell(i + 1);
        const cv = cellValue(v);
        cell.value = cv.value;
        if (typeof cv.value === "number") {
          numericCols.add(i + 1);
          cell.numFmt = cv.percent ? "0.0%" : Number.isInteger(cv.value) ? "#,##0" : "#,##0.00";
        } else {
          cell.alignment = { horizontal: isArabicText(v) ? "right" : "left", wrapText: v.length > 40 };
        }
      });
      if ((rowIdx - firstData) % 2 === 1) {
        for (let c = 1; c <= cols; c++) r.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${tint(opts.accent, 0.92)}` } };
      }
      rowIdx += 1;
    }
    const lastData = rowIdx - 1;
    if (sheet.totals && sheet.rows.length && numericCols.size) {
      const r = ws.getRow(rowIdx);
      r.getCell(1).value = rtl ? "الإجمالي" : "Total";
      r.font = { bold: true };
      for (const c of numericCols) {
        if (c === 1) continue;
        const col = ws.getColumn(c).letter;
        r.getCell(c).value = { formula: `SUM(${col}${firstData}:${col}${lastData})` };
        r.getCell(c).numFmt = "#,##0.##";
      }
      r.eachCell((cell) => (cell.border = { top: { style: "thin" } }));
    }
    if (headerRowIdx) {
      ws.views = [{ state: "frozen", ySplit: headerRowIdx, rightToLeft: rtl }];
      if (sheet.rows.length) ws.autoFilter = { from: { row: headerRowIdx, column: 1 }, to: { row: lastData, column: cols } };
    } else {
      ws.views = [{ rightToLeft: rtl }];
    }
    for (let i = 1; i <= cols; i++) {
      let max = 10;
      ws.eachRow({ includeEmpty: false }, (row) => {
        const v = row.getCell(i).value;
        const len = typeof v === "string" ? v.length : typeof v === "number" ? String(v).length + 3 : 0;
        max = Math.max(max, Math.min(len + 2, 50));
      });
      ws.getColumn(i).width = max;
    }
  }

  const buf = await wb.xlsx.writeBuffer();
  const name = `${slugify(title || "spreadsheet")}.xlsx`;
  const file = {
    ...toFile(name, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", new Uint8Array(buf as ArrayBuffer)),
    outline: [title, ...sheets.map((sh, i) => `${sh.name || `Sheet ${i + 1}`}: ${sh.rows.length} rows`)].filter(Boolean),
  };
  const check = await verifyText(file.base64, name, file.mime, sheets.flatMap((sh) => sh.headers).slice(0, 10));
  return {
    text: `Created Excel spreadsheet "${name}" (${(file.size / 1024).toFixed(1)} KB, ${sheets.length || 1} sheet(s), ${sheets.reduce((n, sh) => n + sh.rows.length, 0)} rows). ${check}`,
    files: [file],
  };
}

/* ------------------------------------------------------------------ */
/* PPTX (pptxgenjs)                                                    */
/* ------------------------------------------------------------------ */

export async function createPptx(args: Record<string, unknown>, opts: DocOptions = docOptions(args)): Promise<ToolResult> {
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

  const subtitle = opts.cover?.subtitle || asStr(args.subtitle, 300);
  const addTitleSlide = () => {
    const slide = pptx.addSlide();
    slide.background = { color: opts.accent };
    const rtl = isArabicText(title);
    slide.addText(title || "Presentation", {
      x: 0.8,
      y: 2.4,
      w: 11.7,
      h: 1.6,
      fontSize: 40,
      bold: true,
      color: "FFFFFF",
      align: rtl ? "right" : "left",
      rtlMode: rtl,
    });
    slide.addText(subtitle || opts.cover?.author || " ", {
      x: 0.8,
      y: 4.2,
      w: 11.7,
      h: 0.6,
      fontSize: 18,
      color: "E8E8E8",
      align: rtl ? "right" : "left",
      rtlMode: rtl,
    });
  };

  const addContentSlide = async (spec: SlideSpec) => {
    const { title: heading, bullets, text } = spec;
    const slide = pptx.addSlide();
    slide.background = { color: "FFFFFF" };
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 0.12, fill: { color: opts.accent }, line: { color: opts.accent } });
    const all = [heading, text, ...bullets].join(" ");
    const rtl = isArabicText(all);
    if (heading) {
      slide.addText(heading, {
        x: 0.7,
        y: 0.45,
        w: 11.9,
        h: 0.9,
        fontSize: 28,
        bold: true,
        color: opts.accent,
        align: rtl ? "right" : "left",
        rtlMode: rtl,
      });
    }
    const pic = await pngOf(opts, spec.imageId);
    const hasVisual = Boolean(pic || spec.chart);
    // With a picture or chart, text takes one half and the visual the other.
    const textBox = hasVisual ? { x: rtl ? 6.9 : 0.7, w: 5.7 } : { x: 0.7, w: 11.9 };
    const visualBox = { x: rtl ? 0.7 : 6.9, y: 1.6, w: 5.7, h: 5.2 };
    const lines: string[] = [];
    if (text) lines.push(text);
    for (const b of bullets) lines.push(`•  ${b}`);
    if (lines.length > 0) {
      slide.addText(lines.join("\n"), {
        x: textBox.x,
        y: 1.6,
        w: textBox.w,
        h: 5.2,
        fontSize: hasVisual ? 16 : 18,
        color: "222222",
        align: rtl ? "right" : "left",
        rtlMode: rtl,
        valign: "top",
        lineSpacingMultiple: 1.4,
      });
    }
    if (spec.chart) {
      const type = spec.chart.type === "line" ? pptx.ChartType.line : spec.chart.type === "pie" ? pptx.ChartType.pie : pptx.ChartType.bar;
      const data = spec.chart.series.map((sr) => ({ name: sr.name, labels: spec.chart!.labels, values: sr.values }));
      slide.addChart(type, data, {
        ...(lines.length ? visualBox : { x: 0.9, y: 1.5, w: 11.5, h: 5.4 }),
        showTitle: Boolean(spec.chart.title),
        title: spec.chart.title,
        showLegend: data.length > 1 || spec.chart.type === "pie",
        legendPos: "b",
        chartColors: [opts.accent, tint(opts.accent, 0.4), "F39C12", "27AE60", "8E44AD", "C0392B"],
        showValue: spec.chart.type !== "line",
        dataLabelFontSize: 11,
      });
    } else if (pic) {
      const box = lines.length ? visualBox : { x: 0.9, y: 1.5, w: 11.5, h: 5.4 };
      const scale = Math.min(box.w / pic.width, box.h / pic.height);
      const w = pic.width * scale;
      const h = pic.height * scale;
      slide.addImage({ data: `data:image/png;base64,${pic.png.toString("base64")}`, x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h, rounding: false });
    }
    if (spec.notes) slide.addNotes(spec.notes);
  };

  addTitleSlide();
  if (slides.length > 0) {
    for (const sl of slides) await addContentSlide(sl);
  } else {
    for (const sec of sections) {
      await addContentSlide({ title: sec.heading, bullets: sec.bullets, text: sec.paragraphs.join("\n"), imageId: sec.imageId });
    }
  }

  const base64 = (await pptx.write({ outputType: "base64" })) as string;
  const name = `${slugify(title || "presentation")}.pptx`;
  const outline = [title, ...(slides.length ? slides.map((sl) => sl.title) : sections.map((sec) => sec.heading))].filter(Boolean).slice(0, 12);
  const file: ProducedFile = {
    name,
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    base64,
    size: Buffer.from(base64, "base64").length,
    outline,
  };
  const charts = slides.filter((sl) => sl.chart).length;
  const pics = slides.filter((sl) => sl.imageId).length;
  return {
    text: `Created PowerPoint presentation "${name}" (${(file.size / 1024).toFixed(1)} KB, ${1 + (slides.length || sections.length)} slides${charts ? `, ${charts} chart(s)` : ""}${pics ? `, ${pics} picture(s)` : ""}).`,
    files: [file],
  };
}
