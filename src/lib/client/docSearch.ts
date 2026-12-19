/**
 * "Ask your file": when a document is longer than the space a message has
 * for it, send the parts most relevant to the user's question instead of
 * just the beginning. Pure and cheap (BM25 over ~1,500-char parts), runs in
 * the browser, no model call. The first part (title, contents) is always kept.
 */

const PART_CHARS = 1500;

/** Arabic-aware normalisation: no diacritics/tatweel, one alef/ya/ha form, no "ال". */
export function normalizeWord(w: string): string {
  return w
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/^(وال|بال|كال|فال|لل|ال)(?=\p{L}{2,})/u, "");
}

const STOP = new Set(
  "the a an of to in on for and or is are was were be by with as at from this that it what which who how why when where do does can you me my i we our your please في من على الى إلى عن ما ماذا هل هو هي هذا هذه ذلك التي الذي او أو و ثم كيف لماذا متى اين أين ايه إيه عايز اعرف قولي".split(
    " ",
  ).map(normalizeWord),
);

export function terms(text: string): string[] {
  return (text.match(/[\p{L}\p{N}]+/gu) ?? []).map(normalizeWord).filter((w) => w.length > 1 && !STOP.has(w));
}

/** Split into parts of about PART_CHARS, preferring paragraph, then line, then sentence breaks. */
export function splitParts(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > PART_CHARS) {
    const window = rest.slice(0, PART_CHARS);
    let cut = Math.max(window.lastIndexOf("\n\n"), window.lastIndexOf("\f"));
    if (cut < PART_CHARS * 0.5) cut = window.lastIndexOf("\n");
    if (cut < PART_CHARS * 0.5) cut = Math.max(window.lastIndexOf(". "), window.lastIndexOf("。"), window.lastIndexOf("؟ "), window.lastIndexOf("! "));
    if (cut < PART_CHARS * 0.5) cut = PART_CHARS;
    parts.push(rest.slice(0, cut + 1));
    rest = rest.slice(cut + 1);
  }
  if (rest.trim()) parts.push(rest);
  return parts;
}

/**
 * The text to send for a document: the whole text when it fits `budget`,
 * otherwise the first part plus the best-matching parts (in document order,
 * gaps marked), labelled so the model knows it sees excerpts.
 */
export function relevantExcerpt(text: string, query: string, budget: number): { text: string; excerpted: boolean } {
  if (text.length <= budget) return { text, excerpted: false };
  const parts = splitParts(text);
  const q = [...new Set(terms(query))];
  const tf = parts.map((p) => {
    const m = new Map<string, number>();
    for (const t of terms(p)) m.set(t, (m.get(t) ?? 0) + 1);
    return m;
  });
  const avgLen = parts.reduce((n, p) => n + p.length, 0) / parts.length;
  const df = new Map(q.map((t) => [t, tf.filter((m) => m.has(t)).length]));
  const N = parts.length;
  const score = (i: number) =>
    q.reduce((s, t) => {
      const f = tf[i].get(t) ?? 0;
      if (!f) return s;
      const idf = Math.log(1 + (N - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));
      return s + (idf * f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (parts[i].length / avgLen)));
    }, 0);
  const ranked = parts.map((_, i) => i).sort((a, b) => score(b) - score(a) || a - b);
  const chosen = new Set<number>([0]);
  let used = parts[0].length;
  for (const i of ranked) {
    if (chosen.has(i)) continue;
    if (q.length > 0 && score(i) <= 0 && chosen.size > 1) break;
    // Neighbouring parts give context; add the next one when there is room.
    for (const j of [i, i + 1]) {
      if (j >= N || chosen.has(j) || used + parts[j].length > budget) continue;
      chosen.add(j);
      used += parts[j].length;
    }
    if (used >= budget * 0.95) break;
  }
  const order = [...chosen].sort((a, b) => a - b);
  let out = `[Long document: showing ${order.length} of ${N} parts — the beginning and the parts most relevant to the question. If something is missing, say which part or page you need.]\n`;
  order.forEach((i, k) => {
    if (k > 0 && order[k - 1] !== i - 1) out += "\n[…]\n";
    out += `\n[part ${i + 1}/${N}]\n${parts[i].trim()}\n`;
  });
  return { text: out, excerpted: true };
}
