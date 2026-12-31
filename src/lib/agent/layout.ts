/** Arabic typed while the keyboard was on English: "hgolsi fs" is "الخمسه بس". */
const KEYS: Record<string, string> = {
  q: "ض", w: "ص", e: "ث", r: "ق", t: "ف", y: "غ", u: "ع", i: "ه", o: "خ", p: "ح", "[": "ج", "]": "د",
  a: "ش", s: "س", d: "ي", f: "ب", g: "ل", h: "ا", j: "ت", k: "ن", l: "م", ";": "ك", "'": "ط",
  z: "ئ", x: "ء", c: "ؤ", v: "ر", b: "لا", n: "ى", m: "ة", ",": "و", ".": "ز", "/": "ظ", "`": "ذ",
};
const decode = (s: string) => [...s.toLowerCase()].map((c) => KEYS[c] ?? c).join("");
/** No English word looks like this: five consonants together, no vowel at all, or the letters of "ال" at the start. */
const odd = (w: string) => {
  const t = w.toLowerCase().replace(/[^a-z]/g, "");
  return t.length > 1 && (/^hg(?!tv)/.test(t) || /[bcdfghjklmnpqrstvwxz]{5}/.test(t) || (!/[aeiouy]/.test(t) && t.length < 9));
};
const KNOWN = /^(ppt|pptx|pdf|psd|png|jpg|html|css|sql|xml|mp3|mp4|gps|sms|tv|pc|cv|hr|vs|kg|km|cm|mm|gb|mb|hd|dr|mr|mrs|ms|nft|btc|php|js|ts|npm|svg|rgb|cmyk|ltd|wtf|brb|thx|pls|hmm|xl|xs|ddr|ssd|hdd|cpu|gpu|vpn|dns|ssh|http|https|www|tcp|csv|txt|zip|gpt|llm|mcp|sdk|api)$/i;

/** What the person probably meant, or null. */
export function wrongLayout(text: string): string | null {
  if (text.length > 400 || /https?:|```|[{}<>=]/.test(text)) return null;
  const runs = text.match(/[a-z;',.\/[\]`]+(?: +[a-z;',.\/[\]`]+)*/gi) ?? [];
  let best: string | null = null;
  for (const run of runs) {
    const words = run.split(/ +/).filter((w) => !KNOWN.test(w) && /[a-z]/i.test(w));
    const letters = words.join("").length;
    const bad = words.filter(odd);
    if (letters < 5 || !bad.length || bad.join("").length < letters * 0.5) continue;
    const meant = run.split(/ +/).map((w) => (KNOWN.test(w) ? w : decode(w))).join(" ");
    best = best ? `${best} … ${meant}` : meant;
  }
  return best;
}
