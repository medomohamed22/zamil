"use client";

import katex from "katex";
import "katex/dist/katex.min.css";

/** Render a LaTeX formula (KaTeX escapes input; trust is off). Bad input shows as red source, never throws. */
export function MathTex({ tex, display = false }: { tex: string; display?: boolean }) {
  const html = katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: "ignore", trust: false, output: "html" });
  return display ? (
    <div dir="ltr" className="my-2 overflow-x-auto py-1" dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <span dir="ltr" className="inline-block max-w-full overflow-x-auto align-middle" dangerouslySetInnerHTML={{ __html: html }} />
  );
}

/** Inline math token: $x$ (no space just inside the dollars, not followed by a digit) or \(x\). */
export const INLINE_MATH = /(\$[^\s$](?:[^$\n]*?[^\s$\\])?\$(?!\d)|\\\([^\n]+?\\\))/;

export function inlineMathTex(token: string): string | null {
  if (token.startsWith("\\(") && token.endsWith("\\)")) return token.slice(2, -2);
  if (token.length >= 2 && token.startsWith("$") && token.endsWith("$")) {
    const inner = token.slice(1, -1);
    // "$5" style money: only digits/commas/dots → not math.
    if (/^[\d.,\s]+$/.test(inner)) return null;
    return inner;
  }
  return null;
}
