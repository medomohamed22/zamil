/**
 * Text extraction for web pages and user files: HTML (Readability),
 * PDF (unpdf), Word .docx (mammoth), Excel .xlsx (exceljs), CSV/TXT/MD/JSON.
 */

import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";

export interface Extracted {
  title?: string;
  text: string;
  /** e.g. "pdf, 12 pages". */
  info?: string;
}

/** Collapse whitespace but keep paragraph breaks. */
export function tidy(text: string): string {
  return text
    .replace(/\r/g, "")
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Readable text from HTML: block elements become lines, headings get "#". */
function blockText(root: Element): string {
  const out: string[] = [];
  const walk = (el: Element) => {
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === 3) {
        out.push(node.textContent ?? "");
        continue;
      }
      if (node.nodeType !== 1) continue;
      const child = node as Element;
      const tag = child.tagName.toLowerCase();
      if (["script", "style", "noscript", "svg", "nav", "footer", "form", "iframe"].includes(tag)) continue;
      const h = /^h([1-6])$/.exec(tag);
      if (h) {
        out.push(`\n\n${"#".repeat(Number(h[1]))} ${(child.textContent ?? "").trim()}\n`);
        continue;
      }
      if (tag === "li") out.push("\n- ");
      else if (tag === "br") out.push("\n");
      else if (["p", "div", "section", "article", "tr", "table", "ul", "ol", "blockquote", "pre"].includes(tag)) out.push("\n");
      else if (tag === "td" || tag === "th") out.push(" | ");
      walk(child);
      if (["p", "div", "section", "article", "table", "blockquote", "pre"].includes(tag)) out.push("\n");
    }
  };
  walk(root);
  return tidy(out.join(""));
}

export function extractHtml(html: string, url?: string): Extracted {
  const { document } = parseHTML(html);
  const title = document.querySelector("title")?.textContent?.trim() || undefined;
  try {
    const article = new Readability(document as unknown as Document, { charThreshold: 200 }).parse();
    if (article?.content && (article.textContent ?? "").trim().length > 200) {
      const { document: doc } = parseHTML(`<div id="r">${article.content}</div>`);
      const root = doc.getElementById("r");
      if (root) return { title: article.title || title, text: blockText(root as unknown as Element) };
    }
  } catch {
    // Fall back to the whole body.
  }
  void url;
  const fresh = parseHTML(html).document;
  const body = fresh.body as unknown as Element | null;
  return { title, text: body ? blockText(body) : tidy(fresh.documentElement?.textContent ?? "") };
}

export async function extractPdf(bytes: Uint8Array): Promise<Extracted> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  const pages = (Array.isArray(text) ? text : [text]).map((t, i) => `--- page ${i + 1} ---\n${tidy(t)}`);
  return { text: pages.join("\n\n"), info: `PDF, ${totalPages} page${totalPages === 1 ? "" : "s"}` };
}

export async function extractDocx(bytes: Uint8Array): Promise<Extracted> {
  const mammoth = await import("mammoth");
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
  return { text: tidy(value), info: "Word document" };
}

export async function extractXlsx(bytes: Uint8Array): Promise<Extracted> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  const parts: string[] = [];
  wb.eachSheet((sheet) => {
    const rows: string[] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const values = (row.values as unknown[]).slice(1).map((v) => {
        if (v === null || v === undefined) return "";
        if (typeof v === "object") {
          const o = v as { text?: unknown; result?: unknown; richText?: { text: string }[] };
          if (o.richText) return o.richText.map((r) => r.text).join("");
          if (o.result !== undefined) return String(o.result);
          if (o.text !== undefined) return String(o.text);
          if (v instanceof Date) return v.toISOString().slice(0, 10);
          return JSON.stringify(v);
        }
        return String(v);
      });
      rows.push(values.join(" | "));
    });
    parts.push(`## Sheet: ${sheet.name} (${sheet.rowCount} rows)\n${rows.join("\n")}`);
  });
  return { text: parts.join("\n\n"), info: `Excel, ${wb.worksheets.length} sheet(s)` };
}

export type FileKind = "pdf" | "pptx" | "docx" | "xlsx" | "text" | "html";

export function kindOf(name: string, mime: string): FileKind | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (mime === "application/pdf" || ext === "pdf") return "pdf";
  if (ext === "docx" || mime.includes("wordprocessingml")) return "docx";
  if (ext === "pptx" || mime.includes("presentationml")) return "pptx";
  if (ext === "xlsx" || mime.includes("spreadsheetml")) return "xlsx";
  if (ext === "html" || ext === "htm" || mime === "text/html") return "html";
  if (
    mime.startsWith("text/") ||
    ["txt", "md", "csv", "tsv", "json", "xml", "yaml", "yml", "log", "js", "ts", "tsx", "jsx", "py", "java", "go", "rs", "sql", "css"].includes(ext) ||
    mime === "application/json"
  ) {
    return "text";
  }
  return null;
}

/** PowerPoint: the words of each slide, in slide order. */
export async function extractPptx(bytes: Uint8Array): Promise<Extracted> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(bytes);
  const n = (p: string) => Number(/(\d+)\.xml$/.exec(p)?.[1] ?? 0);
  const slides = Object.keys(zip.files).filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p)).sort((a, b) => n(a) - n(b));
  const decode = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  const out: string[] = [];
  for (const [i, p] of slides.entries()) {
    const xml = await zip.files[p].async("string");
    const lines = xml.split("</a:p>").map((x) => [...x.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => decode(m[1])).join("")).filter((x) => x.trim());
    out.push(`--- slide ${i + 1} ---\n${lines.join("\n")}`);
  }
  return { text: out.join("\n\n"), info: `PowerPoint, ${slides.length} slides` };
}

export async function extractFile(bytes: Uint8Array, name: string, mime: string): Promise<Extracted> {
  const kind = kindOf(name, mime);
  if (kind === "pdf") return extractPdf(bytes);
  if (kind === "docx" || kind === "xlsx" || kind === "pptx") assertSafeZip(bytes);
  if (kind === "pptx") return extractPptx(bytes);
  if (kind === "docx") return extractDocx(bytes);
  if (kind === "xlsx") return extractXlsx(bytes);
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (kind === "html") return extractHtml(text);
  if (kind === "text") return { text: text.replace(/\r/g, "").trim(), info: name.split(".").pop()?.toUpperCase() };
  throw new Error("This file type can't be read yet (supported: PDF, Word .docx, Excel .xlsx, PowerPoint .pptx, CSV, TXT, Markdown, JSON, code).");
}

/** Max total uncompressed size of a .docx/.xlsx (zip) we agree to open. */
export const MAX_UNZIPPED_BYTES = 60 * 1024 * 1024;

/**
 * Read a zip's central directory and return the total uncompressed size of
 * its entries, or null when it is not a readable zip. Used to refuse
 * "zip bombs" before mammoth/exceljs inflate the whole file into memory.
 */
export function zipUncompressedSize(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const min = Math.max(0, bytes.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= min; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  let off = view.getUint32(eocd + 16, true);
  if (count === 0xffff || off === 0xffffffff) return Number.POSITIVE_INFINITY; // zip64: refuse
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (off + 46 > bytes.length || view.getUint32(off, true) !== 0x02014b50) return null;
    const size = view.getUint32(off + 24, true);
    if (size === 0xffffffff) return Number.POSITIVE_INFINITY;
    total += size;
    off += 46 + view.getUint16(off + 28, true) + view.getUint16(off + 30, true) + view.getUint16(off + 32, true);
  }
  return total;
}

function assertSafeZip(bytes: Uint8Array) {
  const size = zipUncompressedSize(bytes);
  if (size === null) throw new Error("The file is damaged or not a real Office file.");
  if (size > MAX_UNZIPPED_BYTES) throw new Error("The file expands to too much data to read safely.");
}
