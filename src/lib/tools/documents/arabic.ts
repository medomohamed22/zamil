/**
 * Arabic text preparation for pdf-lib — per-word drawing.
 *
 * Why per-word: pdf-lib's encodeText runs fontkit layout(), which REVERSES
 * the whole glyph array when the detected script is RTL. A reshaped whole
 * line fed to drawText therefore comes back with the words in logical order
 * (backwards) and digit tokens character-reversed ("2026" -> "6202") —
 * verified with pdftotext -bbox and rendered PNGs on 2026-12-05.
 *
 * Drawing ONE word per drawText call keeps the reversal inside the word,
 * where it is exactly what we want: a shaped Arabic word's glyphs reversed
 * = the word in correct visual order. A lone number ("2026") or Latin word
 * has no strong script, so fontkit leaves it untouched. Words are laid out
 * in visual order by the caller (see linePieces), so the line reads
 * correctly right-to-left and numbers stay correct.
 *
 * Latin-only lines pass through the same per-word path (words in logical
 * order, drawn left-to-right), which is identical to a single drawText.
 */

import reshaper from "arabic-persian-reshaper";
import { isArabicText } from "@/lib/i18n";

const { ArabicShaper } = reshaper;

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LATIN_RE = /[A-Za-z]/;

/** True when the line needs the Arabic (right-aligned) treatment. */
export function isArabicLine(line: string): boolean {
  return isArabicText(line);
}

/**
 * Paragraph direction from the FIRST strong-script character — the same
 * rule fontkit's script detection uses. Arabic first -> RTL, Latin first
 * -> LTR. Digits, spaces and punctuation are neutral and skipped.
 */
export function lineDirection(line: string): "rtl" | "ltr" {
  for (const ch of line) {
    if (ARABIC_RE.test(ch)) return "rtl";
    if (LATIN_RE.test(ch)) return "ltr";
  }
  return "ltr";
}

/** Reshape an Arabic word to presentation forms; other words unchanged. */
export function shapeWord(word: string): string {
  return ARABIC_RE.test(word) ? ArabicShaper.convertArabic(word) : word;
}

export interface DrawPiece {
  /** Text to pass to drawText (already shaped). */
  text: string;
  /** True when a space gap follows this piece. */
  spaceAfter: boolean;
}

/**
 * Split a logical line into drawable pieces in VISUAL (left-to-right)
 * order. RTL lines: word order reversed; Arabic words shaped; number
 * tokens keep their internal order, with a trailing "." or "،" detached as
 * its own piece to the number's left (in RTL reading the sentence-final
 * full stop / comma comes after the number, i.e. to its left on the page).
 * LTR lines: words in logical order.
 */
/**
 * Word order for an RTL line, left to right on the page: the words are
 * reversed, except that a run of consecutive Latin words ("Pi Network",
 * "Next.js App Router") keeps its own left-to-right order inside the line.
 */
function visualOrderRtl(words: string[]): string[] {
  const isLtr = (w: string) => LATIN_RE.test(w) && !ARABIC_RE.test(w);
  const runs: string[][] = [];
  for (const w of words) {
    const prev = runs[runs.length - 1];
    if (prev && isLtr(w) && isLtr(prev[prev.length - 1])) prev.push(w);
    else runs.push([w]);
  }
  return runs.reverse().flat();
}

export function linePieces(logical: string): DrawPiece[] {
  const words = logical.split(/\s+/).filter((w) => w !== "");
  if (words.length === 0) return [];
  const rtl = lineDirection(logical) === "rtl";
  const ordered = rtl ? visualOrderRtl(words) : words;
  const pieces: DrawPiece[] = [];
  ordered.forEach((word, i) => {
    const last = i === ordered.length - 1;
    const isNumberToken =
      /[0-9]/.test(word) && !ARABIC_RE.test(word) && !LATIN_RE.test(word);
    if (isNumberToken && word.length > 1 && /[.,،]$/.test(word)) {
      // Detach trailing sentence punctuation from a number token so it
      // lands on the correct side of the number: in RTL lines the
      // sentence-final full stop / comma is read after the number, so it
      // sits to the number's left (before it in visual order); in LTR
      // lines it stays after the number.
      const num = word.slice(0, -1);
      const punct = word.slice(-1);
      if (rtl) {
        pieces.push({ text: punct, spaceAfter: false });
        pieces.push({ text: num, spaceAfter: !last });
      } else {
        pieces.push({ text: num, spaceAfter: false });
        pieces.push({ text: punct, spaceAfter: !last });
      }
    } else {
      pieces.push({ text: shapeWord(word), spaceAfter: !last });
    }
  });
  return pieces;
}

/**
 * Width of a logical line as it will be drawn: sum of piece widths plus
 * one space per gap. Piece widths are order-independent (same glyphs),
 * so this equals the drawn width for RTL and LTR lines alike.
 */
export function logicalLineWidth(
  logical: string,
  size: number,
  measure: (text: string, size: number) => number,
): number {
  const pieces = linePieces(logical);
  if (pieces.length === 0) return 0;
  const spaceW = measure(" ", size);
  let total = 0;
  for (const p of pieces) {
    total += measure(p.text, size);
    if (p.spaceAfter) total += spaceW;
  }
  return total;
}

/**
 * Word-wrap logical lines to a max width, measuring with the given
 * measure(text, size) function (pdf-lib font.widthOfTextAtSize).
 * Widths are computed on the drawn (per-word) form so they are accurate.
 */
export function wrapLines(
  text: string,
  maxWidth: number,
  fontSize: number,
  measure: (text: string, size: number) => number,
): string[] {
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "") {
      out.push("");
      continue;
    }
    const words = line.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current === "" ? word : `${current} ${word}`;
      if (logicalLineWidth(candidate, fontSize, measure) <= maxWidth || current === "") {
        current = candidate;
      } else {
        out.push(current);
        current = word;
      }
    }
    if (current !== "") out.push(current);
  }
  return out;
}
