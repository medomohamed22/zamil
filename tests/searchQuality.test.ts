import { describe, expect, it } from "vitest";
import { scoreParts } from "@/lib/client/docSearch";
import { DOCS, NEW_DOC, NEW_PARTS, NEW_QUESTIONS, QUESTIONS, type Question } from "./fixtures/searchCorpus";

/** The words-only search this replaced found 26 of 36 (and 3 of 6 with no shared words) in the first three. */
const parts = Object.entries({ ...DOCS, [NEW_DOC]: NEW_PARTS }).flatMap(([doc, ps]) => ps.map((text, i) => ({ id: `${doc}:${i + 1}`, text: `${doc}\n${text}` })));

function placeOf(x: Question): number {
  const s = scoreParts(parts.map((p) => p.text), x.q);
  const at = parts.findIndex((p) => p.id === x.a);
  if (at < 0) throw new Error(`no such part: ${x.a}`);
  return s[at] > 0 ? s.filter((v, i) => v > s[at] || (v === s[at] && i < at)).length + 1 : Infinity;
}

describe("file search quality", () => {
  const rows = QUESTIONS.map((x) => ({ ...x, place: placeOf(x) }));
  const words = rows.filter((r) => !r.syn);
  const found = (list: typeof rows, k: number) => list.filter((r) => r.place <= k).length;
  it("finds the answer among the first results", () => {
    const report = `words @1 ${found(words, 1)}/${words.length} @3 ${found(words, 3)}/${words.length} · synonyms @3 ${found(rows.filter((r) => r.syn), 3)}/6 · not in 3: ${rows.filter((r) => r.place > 3).map((r) => `${r.q} (${r.place})`).join(" / ")}`;
    if (process.env.SHOW) console.info(report);
    expect(found(words, 3), report).toBeGreaterThanOrEqual(34);
    expect(found(words, 1), report).toBeGreaterThanOrEqual(29);
  });
  it("does as well on a document it was not adjusted to", () => {
    const fresh = NEW_QUESTIONS.map((x) => ({ ...x, place: placeOf(x) }));
    const report = `new @1 ${found(fresh, 1)}/${fresh.length} @3 ${found(fresh, 3)}/${fresh.length} · not in 3: ${fresh.filter((r) => r.place > 3).map((r) => `${r.q} (${r.place})`).join(" / ")}`;
    if (process.env.SHOW) console.info(report);
    expect(found(fresh, 3), report).toBeGreaterThanOrEqual(8);
  });
});
