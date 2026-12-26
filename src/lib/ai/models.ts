/** Which models Zamil uses for what (safe to import anywhere; no keys here). */

/** Runs the chat and the tools: cheap, fast. */
export const DRIVER_MODEL = "claude-haiku-5-5";

/**
 * The Claude credit is used until the end of 11 January 2027 (Cairo). From then on everything
 * runs on Meta's everyday model by itself.
 */
export const CLAUDE_UNTIL = "2027-01-11T22:00:00Z";

export const isClaude = (model: string | undefined): boolean => /^claude-/.test(model ?? "");

/** Short name shown under a reply. */
export function engineLabel(model: string | undefined): string {
  const m = /^claude-(haiku|sonnet|opus)-(\d+)-(\d+)/.exec(model ?? "");
  if (m) return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}.${m[3]}`;
  const u = /^muse-(ember|spark)-([\d.]+)/.exec(model ?? "");
  return u ? `Muse ${u[1][0].toUpperCase()}${u[1].slice(1)}` : "";
}
