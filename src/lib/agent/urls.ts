/** URL helpers shared by the agent loop and web_fetch. */
/** URLs written in a piece of text, normalised for comparison. */
export function urlsIn(text: string): string[] {
  return (text.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? []).map(normalizeUrl);
}

export function normalizeUrl(u: string): string {
  return u.trim().replace(/[.,;:!?]+$/, "").replace(/\/$/, "").toLowerCase();
}
