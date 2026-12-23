/** 1,250 · ١٬٢٥٠٫٥ · "150 جنيه" → a number, or null. */
export function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const s = v
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/٫/g, ".")
    .replace(/[٬,](?=\d{3})/g, "");
  const m = /^\s*(-?\d+(?:\.\d+)?)(?:\s*[^\d\s\-/:.][^\d]*)?$/.exec(s);
  return m ? Number(m[1]) : null;
}
