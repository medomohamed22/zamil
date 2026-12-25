import { isArabicText } from "@/lib/i18n";

/** Last touches to a finished reply: internal ids and stray English narration must not reach the user. */
export function tidyReply(text: string, question: string): string {
  // Code keeps every character.
  const parts = text.split(/(```[\s\S]*?(?:```|$))/);
  let t = parts
    .map((p, i) => (i % 2 ? p : p.replace(/[ \t]*[[(](?:image id:\s*)?(?:(?:img|upload|scn|prj|app)_[0-9a-f]{6,}|image id:[^\])]*)[\])]/gi, "")))
    .join("");
  // "Tomorrow is Saturday…" before an Arabic answer: a note the model wrote to itself between tools.
  const [first, ...rest] = t.split("\n\n");
  if (rest.length && isArabicText(question) && !/[\u0600-\u06ff]/.test(first) && isArabicText(rest.join(" ")) && first.length < 220 && !/[`|#*]|https?:/.test(first) && /[a-z]{3,} [a-z]{2,} /i.test(first) && !/انجليز|إنجليز|ترجم|بالانجل|english/i.test(question)) {
    t = rest.join("\n\n");
  }
  return t.trim();
}
