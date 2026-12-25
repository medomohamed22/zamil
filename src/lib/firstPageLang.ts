/** Remembers the language someone picked, for the server (the app itself uses localStorage). */
export const LANG_COOKIE = "zamil-lang";

/**
 * Language of the first page. In order: the address (?lang=en, from the language button; it works even
 * where cookies are blocked, like Pi Browser on iPhone), an earlier choice, then the phone's own language.
 */
export function firstPageLang(o: { asked?: string | null; chosen?: string; accept?: string | null }): "ar" | "en" {
  for (const v of [o.asked, o.chosen]) if (v === "ar" || v === "en") return v;
  // "ar-EG,ar;q=0.9,en;q=0.8": the first one is the phone's language.
  const first = (o.accept ?? "")
    .split(",")
    .map((p, i) => ({ tag: p.split(";")[0].trim().toLowerCase(), q: Number(/;\s*q=([\d.]+)/.exec(p)?.[1] ?? 1), i }))
    .filter((x) => x.tag && x.tag !== "*" && x.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i)[0];
  return /^ar(-|$)/.test(first?.tag ?? "") ? "ar" : "en";
}
