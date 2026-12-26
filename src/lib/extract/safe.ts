/**
 * Checks on a file before any library opens it: that it is what its name says, that it doesn't
 * expand to far more than it claims, and that a web page isn't built to hang whoever reads it.
 */
import { inflateRawSync } from "node:zlib";
import { Parser, Tokenizer } from "htmlparser2";

/** Max total uncompressed size of an Office file (a zip) we agree to open. */
export const MAX_UNZIPPED_BYTES = 60 * 1024 * 1024;
const MAX_ENTRIES = 5_000;

const DAMAGED = "The file is damaged or not a real Office file.";
const TOO_BIG = "The file expands to too much data to read safely.";

/**
 * Opens every part of the zip with a hard ceiling and returns the names inside. The size written in
 * the file isn't trusted: a "zip bomb" can claim to be small.
 */
export function openZipSafely(bytes: Uint8Array, max = MAX_UNZIPPED_BYTES): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error(DAMAGED);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff || count > MAX_ENTRIES) throw new Error(TOO_BIG); // zip64 or absurdly many parts
  // First what the file claims (cheap), then what it really holds.
  const parts: { from: number; packed: number; method: number }[] = [];
  const names: string[] = [];
  let claimed = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw new Error(DAMAGED);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLen = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    if (packed === 0xffffffff || size === 0xffffffff || local === 0xffffffff) throw new Error(TOO_BIG);
    claimed += size;
    if (claimed > max) throw new Error(TOO_BIG);
    names.push(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen)));
    if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) throw new Error(DAMAGED);
    const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (from + packed > bytes.length) throw new Error(DAMAGED);
    parts.push({ from, packed, method: view.getUint16(at + 10, true) });
    at += 46 + nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  let left = max;
  for (const p of parts) {
    if (p.method === 0) left -= p.packed;
    else if (p.method === 8) {
      if (left <= 0) throw new Error(TOO_BIG);
      try {
        left -= inflateRawSync(bytes.subarray(p.from, p.from + p.packed), { maxOutputLength: left }).length;
      } catch (e) {
        throw new Error((e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? TOO_BIG : DAMAGED);
      }
    } else throw new Error(DAMAGED);
    if (left < 0) throw new Error(TOO_BIG);
  }
  return names;
}

const starts = (b: Uint8Array, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x);
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
const OFFICE = { docx: "word/", xlsx: "xl/", pptx: "ppt/" } as const;

/** Throws unless the bytes really are this kind of document. */
export function assertRealFile(bytes: Uint8Array, kind: "pdf" | "docx" | "xlsx" | "pptx" | "text" | "html"): void {
  if (kind === "pdf") {
    // Some programs write a few bytes before the header; readers accept it in the first 1,024.
    if (!ascii(bytes, 0, 1024).includes("%PDF-")) throw new Error("This is not a real PDF file.");
  } else if (kind === "text" || kind === "html") {
    const utf16 = starts(bytes, [0xff, 0xfe]) || starts(bytes, [0xfe, 0xff]);
    if (!utf16 && bytes.subarray(0, 8192).includes(0)) throw new Error("This is not a text file.");
  } else {
    const folder = OFFICE[kind];
    if (!openZipSafely(bytes).some((n) => n.startsWith(folder))) throw new Error(DAMAGED);
  }
}

/** Whether the bytes match the type they were sent with (pictures, video and documents people save). */
export function matchesMime(b: Uint8Array, mime: string): boolean {
  if (mime === "image/png") return starts(b, [0x89, 0x50, 0x4e, 0x47]);
  if (mime === "image/jpeg") return starts(b, [0xff, 0xd8, 0xff]);
  if (mime === "image/webp") return ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP";
  if (mime === "video/mp4") return ascii(b, 4, 8) === "ftyp";
  const kind = mime === "application/pdf" ? "pdf" : mime.includes("wordprocessingml") ? "docx" : mime.includes("spreadsheetml") ? "xlsx" : mime.includes("presentationml") ? "pptx" : mime.startsWith("text/") ? "text" : null;
  if (!kind) return false;
  try {
    assertRealFile(b, kind);
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------ Web pages ------------------------------ */

const MAX_DEPTH = 250;
const MAX_TAGS = 60_000;
const UNREAD = new Set(["script", "style", "noscript", "svg", "template"]);

/**
 * Runs over a page with the same parser the reader uses, without building the tree.
 * `ok` is false when it is nested so deeply, or has so many tags, that the tree would take
 * minutes; `words` then holds its plain words.
 */
export function scanPage(html: string): { ok: boolean; words: string } {
  let depth = 0;
  let tags = 0;
  let ok = true;
  const parser = new Parser({
    onopentag() {
      if (++depth > MAX_DEPTH || ++tags > MAX_TAGS) {
        ok = false;
        parser.pause();
      }
    },
    onclosetag() {
      depth--;
    },
  });
  // In pieces, so it stops soon after the limit.
  for (let i = 0; ok && i < html.length; i += 16_384) parser.write(html.slice(i, i + 16_384));
  if (ok) return { ok, words: "" };
  const words: string[] = [];
  let skip = "";
  const reader = new Tokenizer({ decodeEntities: false }, {
    onopentagname(a, b) {
      const n = html.slice(a, b).toLowerCase();
      if (!skip && UNREAD.has(n)) skip = n;
      words.push(" ");
    },
    onclosetag(a, b) {
      if (skip && html.slice(a, b).toLowerCase() === skip) skip = "";
      words.push(" ");
    },
    ontext(a, b) {
      if (!skip) words.push(html.slice(a, b));
    },
    onselfclosingtag() {},
    onattribdata() {},
    onattribentity() {},
    onattribend() {},
    onattribname() {},
    oncdata() {},
    oncomment() {},
    ondeclaration() {},
    onend() {},
    onopentagend() {},
    onprocessinginstruction() {},
    ontextentity() {},
  });
  reader.write(html);
  reader.end();
  return { ok, words: words.join("") };
}
