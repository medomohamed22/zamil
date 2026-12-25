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
    .replace(/[ىئ]/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ء/g, "")
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/ة/g, "ه")
    .replace(/^(وال|بال|كال|فال|ولل|وبال|لل|ال)(?=\p{L}{2,})/u, "");
}

const STOP = new Set(
  ("the a an of to in on for and or is are was were be by with as at from this that it what which who how why when where do does did can could will would you me my i we our your please much many " +
    "في من على الى إلى عن ما ماذا هل هو هي هذا هذه ذلك تلك التي الذي او أو و ثم كيف لماذا متى اين أين كم لا ان أن إن كان كانت " +
    "ايه إيه عايز عاوز اعرف قولي كام ليه فين ازاي امتى لو ممكن ينفع اللي ده دي دا بتاع بتاعي جدا").split(" ").map(normalizeWord),
);

export function terms(text: string): string[] {
  return (text.match(/[\p{L}\p{N}]+/gu) ?? []).map(normalizeWord).filter((w) => (w.length > 1 || /\d/.test(w)) && !STOP.has(w));
}

/* ---- Word forms: "بغرامة", "الغرامات" and "غرامة" must find each other. ---- */

const AR = /^[\u0621-\u064A]+$/;

function stemArabic(w: string): string {
  const cut = /^(.{3,}?)(?:اتها|اتهم|اته|هما|ات|ها|هم|كم|نا|ون|ين|ان|يه|ه|ي)$/.exec(w);
  let s = cut ? cut[1] : w.length === 3 && w.endsWith("ه") ? w.slice(0, 2) : w;
  // "استقالتي" → "استقالت" → "استقال"
  if (cut && s.length > 3 && s.endsWith("ت")) s = s.slice(0, -1);
  return s;
}

/** The consonants only: broken plurals and verbs share them (عقد/عقود، سعر/أسعار، يدفع/دفع). "" when too short to mean anything. */
function skeleton(stem: string): string {
  const k = stem.replace(/[اوي]/g, "");
  const bare = k.length > 3 && /^[تن]/.test(k) ? k.slice(1) : k;
  return bare.length >= 3 ? bare : "";
}

function stemEnglish(w: string): string {
  let s = w;
  if (s.length > 4 && s.endsWith("ies")) s = `${s.slice(0, -3)}y`;
  else if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss")) s = s.slice(0, -1);
  if (s.length > 5 && s.endsWith("ing")) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith("ed")) s = s.slice(0, -2);
  return s.length > 3 && s.endsWith("e") ? s.slice(0, -1) : s;
}

/** Everything a word can be found by, best first, with how much a match on it is worth. */
export function wordKeys(w: string): [key: string, weight: number][] {
  if (!AR.test(w)) return [[/^[a-z]+$/.test(w) ? stemEnglish(w) : w, 1]];
  const out = new Map<string, number>([[stemArabic(w), 1]]);
  const add = (k: string, v: number) => {
    if (k && !out.has(k)) out.set(k, v);
  };
  // One letter joined to the word: و، ف، ب، ك، ل (and ح/ه for the future in dialect). It may also be part of it, so both count.
  const inner = /^[وفبكلحه]/.test(w) && w.length > 3 ? normalizeWord(w.slice(1)) : "";
  if (inner) add(stemArabic(inner), 0.8);
  // "تأمينًا" without its marks is "تامينا".
  if (w.length > 4 && w.endsWith("ا")) add(stemArabic(w.slice(0, -1)), 0.9);
  add(`~${skeleton(stemArabic(w))}`, 0.5);
  if (inner) add(`~${skeleton(stemArabic(inner))}`, 0.4);
  out.delete("~");
  return [...out];
}

const cache = new Map<string, [string, number][]>();
function keysOf(w: string): [string, number][] {
  let k = cache.get(w);
  if (!k) {
    if (cache.size > 20_000) cache.clear();
    cache.set(w, (k = wordKeys(w)));
  }
  return k;
}

/** All the keys of a text, for the index. */
export function indexKeys(text: string): string[] {
  return [...new Set(terms(text).flatMap((w) => keysOf(w).map(([k]) => k)))];
}

/** The question's words, each with its keys. */
export function queryWords(q: string, max = 12): [string, number][][] {
  return [...new Set(terms(q))].slice(0, max).map(keysOf);
}

/**
 * BM25 over word forms. A question word counts once per part, by its best matching form, rare words
 * count more than common ones, and parts that cover more of the question come first.
 * df/total: how common each key is in the whole library, when `texts` are only the candidates.
 */
export function scoreParts(texts: string[], q: string, library?: { df: Record<string, number>; total: number }): number[] {
  const words = queryWords(q);
  const wanted = new Set(words.flatMap((w) => w.map(([k]) => k)));
  let all = 0;
  const parts = texts.map((t) => {
    const tf = new Map<string, number>();
    const list = terms(t);
    all += list.length;
    for (const w of list) for (const [k] of keysOf(w)) if (wanted.has(k)) tf.set(k, (tf.get(k) ?? 0) + 1);
    return { tf, len: list.length };
  });
  const avg = all / Math.max(1, parts.length) || 1;
  const N = library?.total ?? parts.length;
  const df = new Map([...wanted].map((k) => [k, library?.df[k] ?? parts.filter((p) => p.tf.has(k)).length]));
  return parts.map((p) => {
    let sum = 0;
    let covered = 0;
    for (const w of words) {
      let best = 0;
      for (const [k, weight] of w) {
        const f = p.tf.get(k) ?? 0;
        if (!f) continue;
        const d = Math.min(df.get(k) ?? 0, N);
        best = Math.max(best, (weight * Math.log(1 + (N - d + 0.5) / (d + 0.5)) * f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (p.len / avg))));
      }
      if (best) covered++;
      sum += best;
    }
    return words.length ? sum * (0.5 + (0.5 * covered) / words.length) : 0;
  });
}

/**
 * Split into parts of about PART_CHARS, preferring paragraph, then line, then sentence breaks.
 * overlap: each part also starts with the end of the one before (from a line or sentence start),
 * so an answer that sits on a border is whole in one of them.
 */
export function splitParts(text: string, overlap = 0): string[] {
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
  if (!overlap) return parts;
  return parts.map((p, i) => {
    if (!i) return p;
    const tail = parts[i - 1].slice(-overlap);
    const from = /(?:\n|[.؟!؛] )(?=\S)/.exec(tail);
    return from ? tail.slice(from.index + from[0].length) + p : p;
  });
}

/**
 * The text to send for a document: the whole text when it fits `budget`,
 * otherwise the first part plus the best-matching parts (in document order,
 * gaps marked), labelled so the model knows it sees excerpts.
 */
export function relevantExcerpt(text: string, query: string, budget: number): { text: string; excerpted: boolean } {
  if (text.length <= budget) return { text, excerpted: false };
  const parts = splitParts(text);
  const N = parts.length;
  const asked = queryWords(query).length > 0;
  const scores = scoreParts(parts, query);
  const score = (i: number) => scores[i];
  const ranked = parts.map((_, i) => i).sort((a, b) => score(b) - score(a) || a - b);
  const chosen = new Set<number>([0]);
  let used = parts[0].length;
  for (const i of ranked) {
    if (chosen.has(i)) continue;
    if (asked && score(i) <= 0 && chosen.size > 1) break;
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
