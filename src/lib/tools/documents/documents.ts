/**
 * Document-creation skills: create_pdf / create_docx / create_xlsx / create_pptx.
 *
 * Each handler takes structured content from the model (title, sections with
 * headings/paragraphs/bullets, an optional table, slides for PPTX) and builds
 * a REAL file with the matching library. DOCX/XLSX/PPTX handle Arabic
 * natively (RTL flags set per paragraph/sheet/slide). PDF is the hard case:
 * pdf-lib's standard fonts have no Arabic glyphs and do no shaping, so
 * Arabic words are reshaped (arabic-persian-reshaper) and drawn ONE WORD
 * per drawText call with embedded Cairo Regular/Bold (OFL, base64 in
 * ./fonts/cairo.ts) — see ./arabic.ts for why whole lines do not work
 * (fontkit reverses RTL glyph runs, which un-reverses whole lines).
 *
 * All handlers validate their arguments server-side and cap sizes so a
 * runaway model cannot produce a multi-megabyte file in a serverless call.
 */

import { isBeta } from "@/lib/edition";
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import {
  AlignmentType,
  BorderStyle,
  CharacterSet,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  LineRuleType,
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
import { evaluate, type Grid } from "./formula";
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
/** Sheets are wider and longer than tables on a page. */
const SHEET_COLS = 26;
const SHEET_ROWS = 1_000;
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
  table?: DocTable;
}

/** Look-and-feel options shared by every document type. */
export interface DocOptions {
  /** Accent color as rrggbb (no #). */
  accent: string;
  cover: { subtitle: string; author: string; date: string } | null;
  /** Shown under the title when there is no cover page. */
  subtitle?: string;
  /** Resolves an image id to bytes (provided by the tool layer). */
  loadImage?: (id: string) => Promise<Buffer>;
}

const NO_COVER = /فاتور|سير[ةه] ذاتي|عقد|خطاب|قائم[ةه]|شهاد|إيصال|ايصال|عرض سعر|جدول|محضر|\b(invoice|cv|resume|contract|letter|price list|certificate|receipt|quotation|agenda|menu)\b/i;
function longEnough(args: Record<string, unknown>): boolean {
  return !NO_COVER.test(asStr(args.title, MAX_TITLE)) && JSON.stringify([args.sections ?? [], args.table ?? ""]).length > 3_500;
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
  // A whole page with only a title suits a long report, not an invoice, a CV or one page of text.
  if (cover && !Array.isArray(args.slides) && !longEnough(args)) return { accent, cover: null, subtitle: cover.subtitle, loadImage };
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
    const table = asTable(s.table);
    return {
      heading: asStr(s.heading, MAX_TITLE),
      paragraphs: asStrArray(s.paragraphs, MAX_ITEMS, 2000),
      bullets: asStrArray(s.bullets, MAX_ITEMS, 500),
      ...(imageId ? { imageId } : {}),
      ...(table ? { table } : {}),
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
    sections.some((s) => s.heading || s.paragraphs.length > 0 || s.bullets.length > 0 || s.table) ||
    table !== null
  );
}

/* ------------------------------------------------------------------ */
/* PDF (pdf-lib + embedded Cairo + reshaped Arabic)                    */
/* ------------------------------------------------------------------ */

const PAGE_W = 595.28; // A4
const PAGE_H = 841.89;
const MARGIN = 54;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BOTTOM = 64; // keep clear of the footer

interface PdfCursor {
  page: ReturnType<PDFDocument["addPage"]>;
  y: number;
}

/**
 * A pdf-lib font plus the glyphs it lacks. Cairo has every initial, medial
 * and final Arabic presentation form but not the ISOLATED ones; an isolated
 * form is drawn as its base letter instead (NFKC maps FExx → base), which
 * the font renders as the isolated shape. Used for drawing AND measuring.
 */
export interface PdfFace {
  font: PDFFont;
  fix: (text: string) => string;
}

export async function pdfFace(doc: PDFDocument, base64: string): Promise<PdfFace> {
  const bytes = Buffer.from(base64, "base64");
  // subset must be FALSE: pdf-lib's fontkit subsetting corrupts Arabic
  // presentation-form glyphs. Cairo is small (~95 KB) so whole embedding is fine.
  const font = await doc.embedFont(bytes, { subset: false });
  trackLayoutGlyphs(font);
  const probe = fontkit.create(bytes) as unknown as { hasGlyphForCodePoint: (cp: number) => boolean };
  const cache = new Map<string, string>();
  const fix = (text: string) => {
    let out = "";
    for (const ch of text) {
      let m = cache.get(ch);
      if (m === undefined) {
        const cp = ch.codePointAt(0) ?? 0;
        m = probe.hasGlyphForCodePoint(cp) ? ch : ch.normalize("NFKC");
        if ([...m].some((c) => !probe.hasGlyphForCodePoint(c.codePointAt(0) ?? 0))) m = /\s/.test(ch) ? " " : "";
        cache.set(ch, m);
      }
      out += m;
    }
    return out;
  };
  return { font, fix };
}

export const measureWith = (face: PdfFace) => (text: string, size: number) => face.font.widthOfTextAtSize(face.fix(text), size);

/** k: text size. A few lines left over on a second page are pulled back by setting the text a little smaller. */
export async function createPdf(args: Record<string, unknown>, opts: DocOptions = docOptions(args), k = 1): Promise<ToolResult> {
  const title = asStr(args.title, MAX_TITLE);
  const sections = asSections(args.sections);
  const table = asTable(args.table);
  if (!title && !hasContent(sections, table)) {
    throw new Error("create_pdf needs a title and at least one section or a table.");
  }

  // Lazy-load the font bytes only when a PDF is actually generated.
  const { CAIRO_REGULAR_BASE64, CAIRO_BOLD_BASE64 } = await import("./fonts/cairo");
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(title || "Document");
  doc.setCreator("Zamil");
  if (opts.cover?.author) doc.setAuthor(opts.cover.author);
  const regular = await pdfFace(doc, CAIRO_REGULAR_BASE64);
  const bold = await pdfFace(doc, CAIRO_BOLD_BASE64);
  const mReg = measureWith(regular);
  const mBold = measureWith(bold);

  const [ar, ag, ab] = hexRgb(opts.accent);
  const accent = rgb(ar, ag, ab);
  const [zr, zg, zb] = hexRgb(tint(opts.accent, 0.95));
  const ink = rgb(0.13, 0.14, 0.16);
  const body = rgb(0.24, 0.26, 0.29);
  const muted = rgb(0.5, 0.52, 0.55);
  const hairline = rgb(0.88, 0.89, 0.9);
  const docRtl = isArabicLine([title, ...sections.map((s) => s.heading)].join(" "));

  const newPage = (): PdfCursor => {
    const page = doc.addPage([PAGE_W, PAGE_H]);
    // Slim accent band at the top of every content page.
    page.drawRectangle({ x: 0, y: PAGE_H - 6, width: PAGE_W, height: 6, color: accent });
    return { page, y: PAGE_H - MARGIN };
  };
  let cursor = newPage();
  const needSpace = (height: number) => {
    if (cursor.y - height < BOTTOM) cursor = newPage();
  };

  /** Draw one logical line, per word (see ./arabic.ts). RTL lines are
   *  right-aligned against rightX; LTR lines start at leftX ("center" centers). */
  function drawLine(
    logical: string,
    leftX: number,
    rightX: number,
    y: number,
    size: number,
    face: PdfFace,
    color = body,
    align: "auto" | "center" | "right" | "left" = "auto",
  ): void {
    const measure = measureWith(face);
    const pieces = linePieces(logical);
    if (pieces.length === 0) return;
    const spaceW = measure(" ", size);
    let total = 0;
    for (const p of pieces) total += measure(p.text, size) + (p.spaceAfter ? spaceW : 0);
    const right = align === "right" || (align === "auto" && isArabicLine(logical));
    let x = align === "center" ? leftX + (rightX - leftX - total) / 2 : right ? rightX - total : leftX;
    for (const p of pieces) {
      const text = face.fix(p.text);
      if (text) cursor.page.drawText(text, { x, y, size, font: face.font, color });
      x += measure(p.text, size) + (p.spaceAfter ? spaceW : 0);
    }
  }

  function drawParagraph(text: string, full: number, fullLine: number, face: PdfFace, color = body, indent = 0): void {
    const [size, lineHeight] = [full * k, fullLine * k];
    const width = CONTENT_W - indent;
    const rtl = isArabicLine(text);
    const left = MARGIN + (rtl ? 0 : indent);
    for (const logical of wrapLines(text, width, size, measureWith(face))) {
      needSpace(lineHeight);
      drawLine(logical, left, left + width, cursor.y - size, size, face, color);
      cursor.y -= lineHeight;
    }
  }

  function drawBullet(text: string, full: number): void {
    const size = full * k;
    // An English item in an Arabic list stays on the list's side.
    const rtl = docRtl || isArabicLine(text);
    const lineHeight = size * 1.75;
    const gutter = 18;
    const width = CONTENT_W - gutter;
    wrapLines(text, width, size, mReg).forEach((logical, i) => {
      needSpace(lineHeight);
      const baseline = cursor.y - size;
      if (i === 0) {
        const cx = rtl ? PAGE_W - MARGIN - 4 : MARGIN + 4;
        cursor.page.drawCircle({ x: cx, y: baseline + size * 0.32, size: 2.6, color: accent });
      }
      const left = rtl ? MARGIN : MARGIN + gutter;
      drawLine(logical, left, left + width, baseline, size, regular, body, rtl ? "right" : "auto");
      cursor.y -= lineHeight;
    });
  }

  function drawHeading(text: string): void {
    const size = 15.5 * k;
    const lines = wrapLines(text, CONTENT_W - 14, size, mBold);
    needSpace(lines.length * size * 1.6 + 30);
    cursor.y -= 12;
    const rtl = isArabicLine(text);
    const top = cursor.y;
    for (const logical of lines) {
      const left = rtl ? MARGIN : MARGIN + 14;
      drawLine(logical, left, left + CONTENT_W - 14, cursor.y - size, size, bold, ink);
      cursor.y -= size * 1.6;
    }
    // Accent marker on the reading side of the heading.
    const barX = rtl ? PAGE_W - MARGIN - 4 : MARGIN;
    cursor.page.drawRectangle({ x: barX, y: cursor.y + size * 0.35, width: 4, height: top - cursor.y - size * 0.35, color: accent });
    cursor.y -= 4;
  }

  function drawTable(t: DocTable): void {
    const cols = Math.max(t.headers.length, ...t.rows.map((r) => r.length));
    if (cols === 0) return;
    const size = 10.5 * k;
    const lineH = 15.5 * k;
    const rtl = isArabicLine([...t.headers, ...t.rows.flat()].join(" "));
    // Columns get width by what they hold (within limits), and long cells wrap instead of being cut.
    const need = Array.from({ length: cols }, (_, i) => {
      const w = [t.headers[i] ?? "", ...t.rows.map((x) => x[i] ?? "")].map((v, n) => logicalLineWidth(v, size, n ? mReg : mBold) + 16);
      return Math.min(Math.max(...w, 44), CONTENT_W * 0.6);
    });
    const sum = need.reduce((a, b) => a + b, 0);
    const spare = CONTENT_W - sum;
    const colWs = need.map((w) => (spare >= 0 ? w + spare / cols : Math.max((w * CONTENT_W) / sum, 38)));
    const fitted = CONTENT_W / colWs.reduce((a, b) => a + b, 0);
    colWs.forEach((w, i) => (colWs[i] = w * fitted));
    // Columns run right-to-left in an Arabic table.
    const colX = (i: number) => {
      const before = colWs.slice(0, i).reduce((a, b) => a + b, 0);
      return rtl ? MARGIN + CONTENT_W - before - colWs[i] : MARGIN + before;
    };
    const drawRow = (values: string[], kind: "head" | "odd" | "even") => {
      const face = kind === "head" ? bold : regular;
      const lines = values.map((v, i) => (v ? wrapLines(v, colWs[i] - 14, size, measureWith(face)).slice(0, 8) : []));
      const rowH = Math.max(1, ...lines.map((l) => l.length)) * lineH + 10.5 * k;
      needSpace(rowH);
      const top = cursor.y;
      if (kind !== "even") {
        cursor.page.drawRectangle({ x: MARGIN, y: top - rowH, width: CONTENT_W, height: rowH, color: kind === "head" ? accent : rgb(zr, zg, zb) });
      }
      lines.forEach((cell, i) => {
        const x = colX(i);
        cell.forEach((line, n) => drawLine(line, x + 7, x + colWs[i] - 7, top - 17 * k - n * lineH, size, face, kind === "head" ? rgb(1, 1, 1) : body, rtl ? "right" : "auto"));
      });
      if (kind !== "head") {
        cursor.page.drawLine({ start: { x: MARGIN, y: top - rowH }, end: { x: MARGIN + CONTENT_W, y: top - rowH }, thickness: 0.5, color: hairline });
      }
      cursor.y -= rowH;
    };
    cursor.y -= 10;
    if (t.headers.length > 0) drawRow([...t.headers, ...Array(Math.max(0, cols - t.headers.length)).fill("")], "head");
    t.rows.forEach((row, i) => {
      const padded = [...row];
      while (padded.length < cols) padded.push("");
      drawRow(padded, i % 2 === 0 ? "even" : "odd");
    });
    cursor.y -= 12;
  }

  // A certificate: one page on its side, framed, everything centred.
  const cert = args.certificate && typeof args.certificate === "object" ? (args.certificate as Record<string, unknown>) : null;
  if (cert) {
    const page = cursor.page;
    const [cw, chh] = [PAGE_H, PAGE_W];
    page.setSize(cw, chh);
    page.drawRectangle({ x: 22, y: 22, width: cw - 44, height: chh - 44, borderColor: accent, borderWidth: 5 });
    page.drawRectangle({ x: 33, y: 33, width: cw - 66, height: chh - 66, borderColor: accent, borderWidth: 1 });
    for (const [x, y] of [[33, 33], [cw - 33, 33], [33, chh - 33], [cw - 33, chh - 33]]) page.drawCircle({ x, y, size: 9, color: accent });
    let y = chh - 118;
    const centre = (txt: string, size: number, face: PdfFace, color = body, gap = 1.6) => {
      for (const l of wrapLines(txt, cw - 200, size, measureWith(face)).slice(0, 5)) {
        drawLine(l, 100, cw - 100, y, size, face, color, "center");
        y -= size * gap;
      }
    };
    centre((title || "").replace(asStr(cert.name, 120), "").replace(/[\s\-–—:،]+$/, "").trim() || (isArabicText(asStr(cert.name, 200)) ? "شهادة تقدير" : "Certificate"), 40, bold, accent, 1.5);
    page.drawRectangle({ x: cw / 2 - 45, y: y + 22, width: 90, height: 3, color: accent });
    y -= 14;
    if (cert.intro) centre(asStr(cert.intro, 200), 16, regular, muted);
    y -= 34;
    centre(asStr(cert.name, 120), 34, bold, ink, 1.6);
    y -= 2;
    centre(asStr(cert.text, 500), 16, regular, body, 1.75);
    const sides: [string, number][] = [[asStr(cert.date, 60), docRtl ? 90 : cw - 290], [asStr(cert.signed_by, 80), docRtl ? cw - 290 : 90]];
    for (const [txt, x] of sides) {
      page.drawLine({ start: { x, y: 104 }, end: { x: x + 200, y: 104 }, thickness: 0.8, color: muted });
      if (txt) drawLine(txt, x, x + 200, 84, 13, regular, body, "center");
    }
    const bytes = await doc.save();
    const name = `${slugify(title || "certificate")}.pdf`;
    const file = { ...toFile(name, "application/pdf", bytes), outline: [title, asStr(cert.name, 120)].filter(Boolean) };
    return { text: `Created the certificate "${name}" (one landscape page).`, files: [file] };
  }

  // Cover page: full accent background, large white title, soft circles.
  if (opts.cover) {
    const page = cursor.page;
    page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: accent });
    page.drawCircle({ x: PAGE_W - 40, y: PAGE_H - 60, size: 190, color: rgb(1, 1, 1), opacity: 0.07 });
    page.drawCircle({ x: 60, y: 120, size: 120, color: rgb(1, 1, 1), opacity: 0.06 });
    const titleLines = wrapLines(title || "Document", CONTENT_W, 34, mBold).slice(0, 4);
    let y = PAGE_H * 0.56 + (titleLines.length - 1) * 46;
    for (const l of titleLines) {
      drawLine(l, MARGIN, PAGE_W - MARGIN, y, 34, bold, rgb(1, 1, 1));
      y -= 46;
    }
    const barX = docRtl ? PAGE_W - MARGIN - 70 : MARGIN;
    page.drawRectangle({ x: barX, y: y + 18, width: 70, height: 4, color: rgb(1, 1, 1), opacity: 0.85 });
    y -= 20;
    if (opts.cover.subtitle) {
      for (const l of wrapLines(opts.cover.subtitle, CONTENT_W, 16, mReg).slice(0, 3)) {
        drawLine(l, MARGIN, PAGE_W - MARGIN, y, 16, regular, rgb(1, 1, 1));
        y -= 26;
      }
    }
    let y2 = 110;
    for (const [txt, face, size] of [[opts.cover.author, bold, 13], [opts.cover.date, regular, 11.5]] as const) {
      if (!txt) continue;
      drawLine(txt, MARGIN, PAGE_W - MARGIN, y2, size, face, rgb(1, 1, 1));
      y2 -= 22;
    }
    cursor = newPage();
  }

  // Title block
  if (title && !opts.cover) {
    const size = 24;
    const lines = wrapLines(title, CONTENT_W, size, mBold);
    needSpace(lines.length * size * 1.45 + 30);
    for (const l of lines) {
      drawLine(l, MARGIN, PAGE_W - MARGIN, cursor.y - size, size, bold, ink);
      cursor.y -= size * 1.45;
    }
    const barX = docRtl ? PAGE_W - MARGIN - 56 : MARGIN;
    cursor.page.drawRectangle({ x: barX, y: cursor.y - 4, width: 56, height: 3.5, color: accent });
    cursor.y -= 20;
    if (opts.subtitle) drawParagraph(opts.subtitle, 12.5, 20, regular, muted);
    cursor.y -= 6;
  }

  for (const section of sections) {
    if (section.heading) drawHeading(section.heading);
    for (const p of section.paragraphs) {
      drawParagraph(p, 11.5, 20.5, regular);
      cursor.y -= 6;
    }
    for (const b of section.bullets) drawBullet(b, 11.5);
    const pic = await pngOf(opts, section.imageId);
    if (pic) {
      const img = await doc.embedPng(pic.png);
      const scale = Math.min(CONTENT_W / pic.width, 300 / pic.height, 1);
      const w = pic.width * scale;
      const h = pic.height * scale;
      needSpace(h + 16);
      cursor.page.drawImage(img, { x: MARGIN + (CONTENT_W - w) / 2, y: cursor.y - h - 6, width: w, height: h });
      cursor.y -= h + 18;
    }
    if (section.table) drawTable(section.table);
    cursor.y -= 6;
  }
  if (table) drawTable(table);

  const used = doc.getPageCount() - (opts.cover ? 1 : 0);
  if (k === 1 && used === 2 && (args.one_page === true || cursor.y > PAGE_H * 0.68)) {
    for (const size of args.one_page === true ? [0.87, 0.78, 0.7] : [0.87]) {
      const tighter = await createPdf(args, opts, size);
      if (tighter.text.includes(`, ${doc.getPageCount() - 1} page(s)`)) return tighter;
    }
  }

  // Footer on every content page: hairline, short title, page number.
  const pages = doc.getPages();
  const first = opts.cover ? 1 : 0;
  const totalContent = pages.length - first;
  for (let i = first; i < pages.length; i++) {
    cursor = { page: pages[i], y: 0 };
    cursor.page.drawLine({ start: { x: MARGIN, y: 44 }, end: { x: PAGE_W - MARGIN, y: 44 }, thickness: 0.6, color: hairline });
    const num = `${i - first + 1} / ${totalContent}`;
    const numX = docRtl ? MARGIN : PAGE_W - MARGIN - mReg(num, 9);
    cursor.page.drawText(num, { x: numX, y: 28, size: 9, font: regular.font, color: muted });
    if (title) {
      const short = title.length > 60 ? `${title.slice(0, 59)}…` : title;
      const left = docRtl ? MARGIN + 60 : MARGIN;
      drawLine(short, left, left + CONTENT_W - 60, 28, 9, regular, muted);
    }
  }

  const bytes = await doc.save();
  const name = `${slugify(title || "document")}.pdf`;
  const file = { ...toFile(name, "application/pdf", bytes), outline: outlineOf(title, sections) };
  return {
    text: `Created PDF "${name}" (${(file.size / 1024).toFixed(1)} KB, ${pages.length} page(s)${opts.cover ? ", with cover" : ""}).`,
    files: [file],
  };
}

/* ------------------------------------------------------------------ */
/* DOCX (docx) — Cairo embedded, RTL-aware, modern styles              */
/* ------------------------------------------------------------------ */

const DOCX_FONT = "Cairo";
/** Segoe UI covers Latin and Arabic on Windows and looks modern; other
 *  systems substitute their default UI font. XLSX/PPTX cannot embed fonts. */
const DECK_FONT = "Segoe UI";
const INK = "1F2328";
const BODY = "3D4148";
const MUTED = "8A8F98";
const LINE = "E3E5E8";

/** A run with both Latin and complex-script (Arabic) size/bold set, so
 *  Arabic text gets the same size and weight as Latin text in Word. */
function docxRun(text: string, o: { size?: number; bold?: boolean; color?: string } = {}): TextRun {
  const size = o.size ?? 22;
  return new TextRun({
    text,
    font: DOCX_FONT,
    size,
    sizeComplexScript: size,
    bold: o.bold,
    boldComplexScript: o.bold,
    color: o.color,
    rightToLeft: isArabicText(text),
  });
}

function docxPara(
  text: string,
  o: { size?: number; bold?: boolean; color?: string; heading?: boolean; bullet?: boolean; before?: number; after?: number; line?: number; center?: boolean; accent?: string; rtl?: boolean } = {},
): Paragraph {
  const rtl = o.rtl || isArabicText(text);
  return new Paragraph({
    heading: o.heading ? HeadingLevel.HEADING_2 : undefined,
    alignment: o.center ? AlignmentType.CENTER : rtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
    bidirectional: rtl,
    bullet: o.bullet ? { level: 0 } : undefined,
    keepNext: o.heading,
    spacing: { before: o.before ?? 0, after: o.after ?? 140, line: o.line ?? 320, lineRule: LineRuleType.AUTO },
    border: o.heading && o.accent ? { bottom: { style: BorderStyle.SINGLE, size: 6, color: LINE, space: 4 } } : undefined,
    children: [docxRun(text, { size: o.size, bold: o.bold, color: o.color ?? BODY })],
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
  const rtlDoc = isArabicText([title, ...sections.map((s) => s.heading)].join(" "));
  const addTable = (table: DocTable) => {
    const cols = Math.max(table.headers.length, ...table.rows.map((r) => r.length));
    const cellWidth = Math.floor(9360 / Math.max(cols, 1));
    const rtlTable = isArabicText([...table.headers, ...table.rows.flat()].join(" "));
    const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
    const mkCell = (text: string, kind: "head" | "odd" | "even") =>
      new TableCell({
        width: { size: cellWidth, type: WidthType.DXA },
        shading:
          kind === "head"
            ? { type: ShadingType.CLEAR, fill: opts.accent, color: "auto" }
            : kind === "odd"
              ? { type: ShadingType.CLEAR, fill: tint(opts.accent, 0.94), color: "auto" }
              : undefined,
        margins: { top: 90, bottom: 90, left: 140, right: 140 },
        borders: { top: none, left: none, right: none, bottom: { style: BorderStyle.SINGLE, size: 4, color: LINE } },
        children: [
          new Paragraph({
            alignment: rtlTable ? AlignmentType.RIGHT : AlignmentType.LEFT,
            bidirectional: rtlTable,
            spacing: { after: 0, line: 276 },
            children: [docxRun(text, { size: 20, bold: kind === "head", color: kind === "head" ? "FFFFFF" : BODY })],
          }),
        ],
      });
    const rows: TableRow[] = [];
    if (table.headers.length > 0) {
      rows.push(
        new TableRow({
          tableHeader: true,
          children: [...table.headers, ...Array(Math.max(0, cols - table.headers.length)).fill("")].map((h) => mkCell(h, "head")),
        }),
      );
    }
    table.rows.forEach((row, i) => {
      const padded = [...row];
      while (padded.length < cols) padded.push("");
      rows.push(new TableRow({ cantSplit: true, children: padded.map((c) => mkCell(c, i % 2 === 1 ? "odd" : "even")) }));
    });
    children.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
    children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, visuallyRightToLeft: rtlTable, rows }));
    children.push(new Paragraph({ spacing: { after: 160 }, children: [] }));
  };
  if (opts.cover) {
    children.push(new Paragraph({ spacing: { before: 3000 }, children: [] }));
    children.push(docxPara(title || "Document", { size: 60, bold: true, color: opts.accent, line: 360, after: 200 }));
    children.push(
      new Paragraph({
        alignment: rtlDoc ? AlignmentType.RIGHT : AlignmentType.LEFT,
        bidirectional: rtlDoc,
        border: { bottom: { style: BorderStyle.SINGLE, size: 24, color: opts.accent, space: 1 } },
        indent: { right: 7600 }, // in a bidi paragraph "right" is the visual left
        children: [],
      }),
    );
    if (opts.cover.subtitle) children.push(docxPara(opts.cover.subtitle, { size: 30, color: BODY, before: 300 }));
    if (opts.cover.author) children.push(docxPara(opts.cover.author, { size: 24, bold: true, color: INK, before: 2400, after: 60 }));
    if (opts.cover.date) children.push(docxPara(opts.cover.date, { size: 22, color: MUTED }));
    children.push(new Paragraph({ children: [new PageBreak()] }));
  } else if (title) {
    children.push(docxPara(title, { size: 44, bold: true, color: INK, line: 360, after: 80 }));
    children.push(
      new Paragraph({
        alignment: rtlDoc ? AlignmentType.RIGHT : AlignmentType.LEFT,
        bidirectional: rtlDoc,
        border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: opts.accent, space: 1 } },
        indent: { right: 8200 },
        spacing: { after: opts.subtitle ? 120 : 360 },
        children: [],
      }),
    );
    if (opts.subtitle) children.push(docxPara(opts.subtitle, { size: 24, color: MUTED, after: 280 }));
  }
  for (const section of sections) {
    if (section.heading) {
      children.push(docxPara(section.heading, { heading: true, size: 30, bold: true, color: opts.accent, before: 360, after: 160, accent: opts.accent }));
    }
    for (const p of section.paragraphs) children.push(docxPara(p, { after: 160 }));
    for (const b of section.bullets) children.push(docxPara(b, { bullet: true, after: 80, rtl: rtlDoc }));
    const pic = await pngOf(opts, section.imageId);
    if (pic) {
      const w = Math.min(600, pic.width);
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 160, after: 160 },
          children: [new ImageRun({ type: "png", data: pic.png, transformation: { width: w, height: Math.round((pic.height * w) / pic.width) } })],
        }),
      );
    }
    if (section.table) addTable(section.table);
  }
  if (table) addTable(table);

  const headerText = title.length > 80 ? `${title.slice(0, 79)}…` : title;
  const { CAIRO_REGULAR_BASE64, CAIRO_BOLD_BASE64 } = await import("./fonts/cairo");
  const doc = new Document({
    creator: "Zamil",
    title: title || "Document",
    // Cairo is embedded so Arabic and English look the same on any machine
    // (Word and LibreOffice use embedded fonts; others fall back cleanly).
    fonts: [
      {
        name: DOCX_FONT,
        data: Buffer.from(CAIRO_REGULAR_BASE64, "base64"),
        bold: Buffer.from(CAIRO_BOLD_BASE64, "base64"),
        characterSet: CharacterSet.ARABIC,
      },
    ],
    styles: {
      default: {
        document: {
          run: { font: DOCX_FONT, size: 22, sizeComplexScript: 22, color: BODY },
          paragraph: { spacing: { line: 320 } },
        },
        heading2: {
          run: { font: DOCX_FONT, size: 30, sizeComplexScript: 30, bold: true, boldComplexScript: true, color: opts.accent },
        },
      },
    },
    sections: [
      {
        properties: {
          titlePage: Boolean(opts.cover),
          page: { margin: { top: 1300, bottom: 1200, left: 1300, right: 1300 } },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: rtlDoc ? AlignmentType.RIGHT : AlignmentType.LEFT,
                bidirectional: rtlDoc,
                border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: LINE, space: 6 } },
                children: [docxRun(headerText, { size: 16, color: MUTED })],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES], font: DOCX_FONT, size: 16, color: MUTED })],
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
    ? value.slice(0, SHEET_ROWS).map((r) => (Array.isArray(r) ? r : []).slice(0, SHEET_COLS).map((c) => asStr(c, MAX_CELL)))
    : [];
}

export async function createXlsx(args: Record<string, unknown>, opts: DocOptions = docOptions(args)): Promise<ToolResult> {
  const title = asStr(args.title, MAX_TITLE);
  const sheets: SheetSpec[] = [];
  if (Array.isArray(args.sheets)) {
    for (const raw of args.sheets.slice(0, 10)) {
      const r = (raw ?? {}) as Record<string, unknown>;
      sheets.push({ name: asStr(r.name, 31), headers: asStrArray(r.headers, SHEET_COLS, 200), rows: asRows(r.rows), totals: r.totals === true });
    }
  }
  if (sheets.length === 0) {
    const table = asTable(args.table);
    const headers = table?.headers ?? asStrArray(args.headers, SHEET_COLS, 200);
    const rows = table?.rows ?? asRows(args.rows);
    if (headers.length || rows.length) sheets.push({ name: "", headers, rows, totals: args.totals === true });
  }
  if (!title && sheets.length === 0) throw new Error("create_xlsx needs a title and headers/rows, sheets, or a table.");

  const wb = new ExcelJS.Workbook();
  wb.creator = "Zamil";
  const list = sheets.length ? sheets : [{ name: "", headers: [], rows: [], totals: false }];
  const usedNames = new Set<string>();
  const names = list.map((sheet, si) => {
    let n = (sheet.name || (si === 0 ? title : `Sheet ${si + 1}`) || "Sheet1").replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || `Sheet${si + 1}`;
    while (usedNames.has(n)) n = `${n.slice(0, 28)} ${si + 1}`;
    usedNames.add(n);
    return n;
  });
  // Formulas count rows from the header in row 1, so a title row above it would shift them all.
  const isFormula = (v: string) => /^=./.test(v);
  const withFormulas = list.some((sh) => sh.rows.some((row) => row.some(isFormula)));
  // Adding up a price per piece, a rate or a phone number means nothing.
  const summable = (h: string | undefined) => !/سعر|معدل|نسب[ةه]|متوسط|رقم|تليفون|هاتف|موبايل|كود|سن[ةه]|تاريخ|price|rate|average|percent|%|phone|\bid\b|\bno\b|code|year|date/i.test(h ?? "") || /إجمالي|اجمالي|total/i.test(h ?? "");
  const letter = (c: number) => String.fromCharCode(64 + c);
  const grids: Grid[] = list.map((sh, si) => ({ name: names[si], rows: [...(sh.headers.length ? [sh.headers] : []), ...sh.rows.map((row) => row.map((v) => (isFormula(v) ? v : cellValue(v).value)))] }));
  const { values, problems } = withFormulas ? evaluate(grids) : { values: new Map<string, string | number | null>(), problems: [] };
  wb.calcProperties.fullCalcOnLoad = true;
  for (const [si, sheet] of list.entries()) {
    const sheetName = names[si];
    const ws = wb.addWorksheet(sheetName, { properties: { tabColor: { argb: `FF${opts.accent}` } } });
    const allText = [title, ...sheet.headers, ...sheet.rows.flat()];
    const rtl = allText.some((v) => isArabicText(v));
    const cols = Math.max(sheet.headers.length, ...sheet.rows.map((r) => r.length), 1);

    let rowIdx = 1;
    if (title && si === 0 && !withFormulas) {
      ws.mergeCells(rowIdx, 1, rowIdx, cols);
      const cell = ws.getCell(rowIdx, 1);
      cell.value = title;
      cell.font = { size: 16, bold: true, color: { argb: `FF${INK}` } };
      cell.alignment = { horizontal: rtl ? "right" : "left", vertical: "middle" };
      ws.getRow(rowIdx).height = 32;
      for (let c = 1; c <= cols; c++) ws.getCell(rowIdx, c).border = { bottom: { style: "medium", color: { argb: `FF${opts.accent}` } } };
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
        cell.alignment = { horizontal: rtl ? "right" : "left", vertical: "middle", indent: 1 };
      });
      headerRow.height = 28;
      rowIdx += 1;
    }
    const firstData = rowIdx;
    const numericCols = new Set<number>();
    const percentCols = new Set<number>();
    for (const [ri, row] of sheet.rows.entries()) {
      const r = ws.getRow(rowIdx);
      row.forEach((v, i) => {
        const cell = r.getCell(i + 1);
        if (isFormula(v)) {
          const result = values.get(`${sheetName}!${ri + (sheet.headers.length ? 1 : 0)}:${i}`);
          cell.value = { formula: v.slice(1), ...(result === null || result === undefined ? {} : { result }) } as ExcelJS.CellFormulaValue;
          if (typeof result !== "string") numericCols.add(i + 1);
          const share = /نسب|هامش|%|margin|percent/i.test(`${sheet.headers[i] ?? ""} ${i ? row[0] : ""}`) && typeof result === "number" && Math.abs(result) <= 5;
          if (share) percentCols.add(i + 1);
          cell.numFmt = share ? "0.0%" : "#,##0.##";
          cell.alignment = { horizontal: "right", vertical: "middle", indent: 1 };
          return;
        }
        const cv = cellValue(v);
        cell.value = cv.value;
        if (typeof cv.value === "number") {
          numericCols.add(i + 1);
          if (cv.percent) percentCols.add(i + 1);
          cell.numFmt = cv.percent ? "0.0%" : Number.isInteger(cv.value) ? "#,##0" : "#,##0.00";
        } else {
          cell.alignment = { horizontal: rtl ? "right" : "left", vertical: "middle", indent: 1, wrapText: v.length > 40 };
        }
      });
      r.height = 22;
      for (let c = 1; c <= cols; c++) {
        const cell = r.getCell(c);
        cell.border = { bottom: { style: "thin", color: { argb: `FF${LINE}` } } };
        if (typeof cell.value === "number") cell.alignment = { horizontal: "right", vertical: "middle", indent: 1 };
        if ((rowIdx - firstData) % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${tint(opts.accent, 0.94)}` } };
      }
      rowIdx += 1;
    }
    const lastData = rowIdx - 1;
    if (sheet.totals && sheet.rows.length && numericCols.size) {
      const r = ws.getRow(rowIdx);
      r.getCell(1).value = rtl ? "الإجمالي" : "Total";
      r.font = { bold: true };
      for (const c of numericCols) {
        if (c === 1 || percentCols.has(c) || !summable(sheet.headers[c - 1])) continue; // a sum of percentages means nothing
        const col = letter(c);
        // Save the result too, so viewers that don't recalculate still show the total.
        let sum = 0;
        for (let rr = firstData; rr <= lastData; rr++) {
          const v = ws.getRow(rr).getCell(c).value;
          if (typeof v === "number") sum += v;
          else if (v && typeof v === "object" && "result" in v && typeof v.result === "number") sum += v.result;
        }
        r.getCell(c).value = { formula: `SUM(${col}${firstData}:${col}${lastData})`, result: sum };
        r.getCell(c).numFmt = "#,##0.##";
      }
      r.height = 24;
      for (let c = 1; c <= cols; c++) {
        const cell = r.getCell(c);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${tint(opts.accent, 0.85)}` } };
        cell.border = { top: { style: "medium", color: { argb: `FF${opts.accent}` } } };
        cell.alignment = { horizontal: c === 1 ? (rtl ? "right" : "left") : "right", vertical: "middle", indent: 1 };
      }
    }
    if (headerRowIdx) {
      ws.views = [{ state: "frozen", ySplit: headerRowIdx, rightToLeft: rtl, showGridLines: false }];
      if (sheet.rows.length) ws.autoFilter = { from: { row: headerRowIdx, column: 1 }, to: { row: lastData, column: cols } };
    } else {
      ws.views = [{ rightToLeft: rtl, showGridLines: false }];
    }
    for (let i = 1; i <= cols; i++) {
      let max = 10;
      ws.eachRow({ includeEmpty: false }, (row) => {
        const v = row.getCell(i).value;
        const len = typeof v === "string" ? v.length : typeof v === "number" ? String(v).length + 3 : v ? 12 : 0;
        max = Math.max(max, Math.min(len + 2, 50));
      });
      ws.getColumn(i).width = max + 2;
    }
    // One modern font for every cell, keeping each cell's weight and color.
    ws.eachRow({ includeEmpty: false }, (row) =>
      row.eachCell({ includeEmpty: true }, (cell) => {
        cell.font = { name: DECK_FONT, size: 11, color: { argb: `FF${BODY}` }, ...cell.font };
        if (!cell.font.name) cell.font = { ...cell.font, name: DECK_FONT };
      }),
    );
  }

  const buf = await wb.xlsx.writeBuffer();
  const name = `${slugify(title || "spreadsheet")}.xlsx`;
  const file = {
    ...toFile(name, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", new Uint8Array(buf as ArrayBuffer)),
    outline: [title, ...sheets.map((sh, i) => `${sh.name || `Sheet ${i + 1}`}: ${sh.rows.length} rows`)].filter(Boolean),
  };
  const check = await verifyText(file.base64, name, file.mime, sheets.flatMap((sh) => sh.headers).slice(0, 10));
  return {
    text: `Created Excel spreadsheet "${name}" (${(file.size / 1024).toFixed(1)} KB, ${sheets.length || 1} sheet(s), ${sheets.reduce((n, sh) => n + sh.rows.length, 0)} rows). ${check}${problems.length ? `\nproblems_found: ${problems.slice(0, 6).join("; ")}. Row 1 is the header row, data starts at row 2, and each sheet starts again at row 1. Fix these and call create_xlsx again.` : ""}`,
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
  pptx.theme = { headFontFace: DECK_FONT, bodyFontFace: DECK_FONT };

  const deckRtl = isArabicText([title, ...slides.map((s) => s.title), ...sections.map((s) => s.heading)].join(" "));
  const subtitle = opts.cover?.subtitle || asStr(args.subtitle, 300);
  const W = 13.33;
  const H = 7.5;
  const PAD = 0.75;

  const addTitleSlide = () => {
    const slide = pptx.addSlide();
    slide.background = { color: opts.accent };
    // Soft decorative circles.
    slide.addShape(pptx.ShapeType.ellipse, { x: W - 4.6, y: -2.2, w: 6.4, h: 6.4, fill: { color: "FFFFFF", transparency: 90 }, line: { type: "none" } });
    slide.addShape(pptx.ShapeType.ellipse, { x: -1.6, y: H - 2.6, w: 4, h: 4, fill: { color: "FFFFFF", transparency: 92 }, line: { type: "none" } });
    const rtl = isArabicText(title) || deckRtl;
    const align = rtl ? "right" : "left";
    slide.addText(title || "Presentation", {
      x: PAD + 0.2, y: 2.1, w: W - 2 * PAD - 0.4, h: 1.9,
      fontFace: DECK_FONT, fontSize: 44, bold: true, color: "FFFFFF", align, valign: "bottom", rtlMode: rtl, fit: "shrink",
    });
    slide.addShape(pptx.ShapeType.rect, {
      x: rtl ? W - PAD - 0.2 - 1.2 : PAD + 0.2, y: 4.2, w: 1.2, h: 0.07, fill: { color: "FFFFFF", transparency: 15 }, line: { type: "none" },
    });
    if (subtitle) {
      slide.addText(subtitle, {
        x: PAD + 0.2, y: 4.45, w: W - 2 * PAD - 0.4, h: 0.9,
        fontFace: DECK_FONT, fontSize: 20, color: "FFFFFF", transparency: 10, align, valign: "top", rtlMode: rtl,
      });
    }
    const by = [opts.cover?.author, opts.cover?.date].filter(Boolean).join("  ·  ");
    if (by) {
      slide.addText(by, { x: PAD + 0.2, y: H - 1.1, w: W - 2 * PAD - 0.4, h: 0.4, fontFace: DECK_FONT, fontSize: 13, color: "FFFFFF", align, rtlMode: rtl });
    }
  };

  let slideNo = 1;
  const addContentSlide = async (spec: SlideSpec) => {
    const { title: heading, bullets, text } = spec;
    const slide = pptx.addSlide();
    slideNo += 1;
    slide.background = { color: "FFFFFF" };
    const all = [heading, text, ...bullets].join(" ");
    const rtl = all.trim() ? isArabicText(all) : deckRtl;
    const align = rtl ? "right" : "left";
    // Accent edge on the reading side.
    slide.addShape(pptx.ShapeType.rect, { x: rtl ? W - 0.12 : 0, y: 0, w: 0.12, h: H, fill: { color: opts.accent }, line: { type: "none" } });
    if (heading) {
      slide.addText(heading, {
        x: PAD, y: 0.45, w: W - 2 * PAD, h: 0.95,
        fontFace: DECK_FONT, fontSize: 30, bold: true, color: INK, align, valign: "bottom", rtlMode: rtl, fit: "shrink",
      });
      slide.addShape(pptx.ShapeType.rect, { x: rtl ? W - PAD - 0.9 : PAD, y: 1.5, w: 0.9, h: 0.06, fill: { color: opts.accent }, line: { type: "none" } });
    }
    const pic = await pngOf(opts, spec.imageId);
    const hasVisual = Boolean(pic || spec.chart);
    const top = 1.85;
    const bodyH = H - top - 0.85;
    // With a picture or chart, text takes one half and the visual the other.
    const half = (W - 2 * PAD - 0.4) / 2;
    // A few short points beside a photo: larger letters, and the photo gets the larger part.
    const airy = isBeta() && Boolean(pic) && !spec.chart && (text?.length ?? 0) + bullets.join("").length < 420;
    const photoW = airy ? W - 2 * PAD - 0.4 - half * 0.9 : half;
    const textBox = airy ? { x: rtl ? W - PAD - half * 0.9 : PAD, w: half * 0.9 } : hasVisual ? { x: rtl ? W - PAD - half : PAD, w: half } : { x: PAD, w: W - 2 * PAD };
    const visualBox = { x: rtl ? PAD : W - PAD - photoW, y: top, w: photoW, h: bodyH };
    const paras: PptxGenJS.TextProps[] = [];
    const base = { fontFace: DECK_FONT, color: BODY, align, rtlMode: rtl } as const;
    if (text) paras.push({ text, options: { ...base, fontSize: airy ? 20 : hasVisual ? 16 : 18, breakLine: true, paraSpaceAfter: airy ? 14 : 10 } });
    for (const b of bullets) {
      paras.push({ text: b, options: { ...base, fontSize: airy ? 20 : hasVisual ? 16 : 19, bullet: { indent: 22 }, breakLine: true, paraSpaceAfter: airy ? 14 : 8 } });
    }
    // Bullets alone would leave most of the slide white: they become numbered cards that fill it.
    const cards = !hasVisual && !text && bullets.length >= 2 && bullets.length <= 6 && bullets.every((b) => b.length <= 170);
    if (cards) {
      const across = bullets.length <= 3 ? 1 : 2;
      const down = Math.ceil(bullets.length / across);
      const gap = 0.28;
      const cw = (W - 2 * PAD - gap * (across - 1)) / across;
      const ch = Math.min((bodyH - gap * (down - 1)) / down, across === 1 ? 1.45 : 2);
      bullets.forEach((b, i) => {
        const col = i % across;
        const x = PAD + (rtl ? across - 1 - col : col) * (cw + gap);
        const y = top + 0.1 + Math.floor(i / across) * (ch + gap);
        slide.addShape(pptx.ShapeType.roundRect, { x, y, w: cw, h: ch, rectRadius: 0.12, fill: { color: tint(opts.accent, 0.92) }, line: { type: "none" } });
        const d = 0.62;
        const bx = rtl ? x + cw - 0.3 - d : x + 0.3;
        slide.addShape(pptx.ShapeType.ellipse, { x: bx, y: y + (ch - d) / 2, w: d, h: d, fill: { color: opts.accent }, line: { type: "none" } });
        slide.addText(String(i + 1), { x: bx, y: y + (ch - d) / 2, w: d, h: d, margin: 0, align: "center", valign: "middle", fontFace: DECK_FONT, fontSize: 18, bold: true, color: "FFFFFF" });
        slide.addText(b, { x: rtl ? x + 0.2 : bx + d + 0.2, y, w: cw - d - 0.7, h: ch, margin: 0, fontFace: DECK_FONT, fontSize: 20, color: INK, align, valign: "middle", rtlMode: rtl, fit: "shrink" });
      });
    } else if (paras.length > 0) {
      slide.addText(paras, { x: textBox.x, y: top, w: textBox.w, h: bodyH, valign: airy ? "middle" : "top", lineSpacingMultiple: 1.15, fit: "shrink" });
    }
    if (spec.chart) {
      const type = spec.chart.type === "line" ? pptx.ChartType.line : spec.chart.type === "pie" ? pptx.ChartType.pie : pptx.ChartType.bar;
      const data = spec.chart.series.map((sr) => ({ name: sr.name, labels: spec.chart!.labels, values: sr.values }));
      const palette = [opts.accent, tint(opts.accent, 0.45), "F59E0B", "10B981", "8B5CF6", "EF4444"];
      slide.addChart(type, data, {
        ...(paras.length ? visualBox : { x: PAD, y: top, w: W - 2 * PAD, h: bodyH }),
        showTitle: Boolean(spec.chart.title),
        title: spec.chart.title,
        titleFontFace: DECK_FONT,
        titleFontSize: 14,
        titleColor: INK,
        showLegend: data.length > 1 || spec.chart.type === "pie",
        legendPos: "b",
        legendFontFace: DECK_FONT,
        legendFontSize: 11,
        chartColors: spec.chart.type === "pie" ? palette : palette.slice(0, data.length),
        showValue: spec.chart.type !== "line",
        dataLabelFontSize: 11,
        dataLabelFontFace: DECK_FONT,
        dataLabelColor: BODY,
        dataLabelFormatCode: "#,##0",
        catAxisLabelFontFace: DECK_FONT,
        catAxisLabelFontSize: 12,
        catAxisLabelColor: BODY,
        valAxisLabelFontFace: DECK_FONT,
        valAxisLabelFontSize: 10,
        valAxisLabelColor: MUTED,
        valAxisLabelFormatCode: "#,##0",
        valGridLine: { color: LINE, size: 0.75 },
        catAxisLineShow: false,
        valAxisLineShow: false,
        barGapWidthPct: 60,
        // Bars start at zero so their heights compare honestly.
        ...(spec.chart.type === "bar" && spec.chart.series.every((sr) => sr.values.every((v) => v >= 0)) ? { valAxisMinVal: 0 } : {}),
        lineSize: 3,
        lineDataSymbolSize: 8,
      });
    } else if (pic) {
      const box = paras.length ? visualBox : { x: PAD, y: top, w: W - 2 * PAD, h: bodyH };
      const scale = Math.min(box.w / pic.width, box.h / pic.height);
      const w = pic.width * scale;
      const h = pic.height * scale;
      slide.addImage({ data: `data:image/png;base64,${pic.png.toString("base64")}`, x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h, rounding: false });
    }
    // Footer: deck title and slide number.
    const footY = H - 0.55;
    if (title) {
      slide.addText(title.length > 70 ? `${title.slice(0, 69)}…` : title, {
        x: rtl ? W - PAD - 8 : PAD, y: footY, w: 8, h: 0.3, fontFace: DECK_FONT, fontSize: 10, color: MUTED, align, rtlMode: rtl,
      });
    }
    slide.addText(String(slideNo), { x: rtl ? PAD : W - PAD - 1, y: footY, w: 1, h: 0.3, fontFace: DECK_FONT, fontSize: 10, color: MUTED, align: rtl ? "left" : "right" });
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
