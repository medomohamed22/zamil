/**
 * What each call costs us, in micro-dollars (1 USD = 1,000,000). Token prices
 * are USD per million tokens, so micros = tokens × price.
 * `prompt` always includes cached and cache-written tokens.
 */
export interface TokenUse {
  prompt: number;
  cached: number;
  cacheWrite?: number;
  /** The part of cacheWrite kept for an hour (costs twice the input price). */
  cacheWrite1h?: number;
  completion: number;
}

interface Rate {
  input: number;
  read: number;
  write: number;
  output: number;
}

const RATES: [RegExp, Rate][] = [
  [/^claude-haiku-5-5/, { input: 0.1, read: 0.01, write: 0.125, output: 0.5 }],
  [/^claude-sonnet-5/, { input: 2, read: 0.1, write: 2.5, output: 10 }],
  [/^claude-opus/, { input: 4, read: 0.2, write: 5, output: 20 }],
  [/spark/, { input: 1.25, read: 0.15, write: 1.25, output: 4.25 }],
  [/ember/, { input: 0.07, read: 0.002, write: 0.07, output: 0.35 }],
];
/** Prices checked against platform.claude.com/docs/en/about-claude/pricing on 2026-12-23. */
/** Haiku 5.5 costs five times more once a prompt passes 100K tokens. */
const HAIKU_LONG = 100_000;

/** Input and output cost in micro-dollars, not rounded. */
export function costSplit(model: string, u: TokenUse): { input: number; output: number } {
  // An unknown model is priced like the most expensive one, so it can't slip under a budget.
  const rate = RATES.find(([re]) => re.test(model))?.[1] ?? RATES[2][1];
  const k = /^claude-haiku-5-5/.test(model) && u.prompt > HAIKU_LONG ? 5 : 1;
  const write = u.cacheWrite ?? 0;
  const fresh = Math.max(0, u.prompt - u.cached - write);
  return { input: k * (fresh * rate.input + u.cached * rate.read + write * rate.write + (u.cacheWrite1h ?? 0) * (2 * rate.input - rate.write)), output: k * u.completion * rate.output };
}

export function costMicros(model: string, u: TokenUse): number {
  const c = costSplit(model, u);
  return Math.round(c.input + c.output);
}

/** Per-item prices (Meta): an image, a web search. Claude's own search costs four times more. */
export const IMAGE_MICROS = 10_000;
export const META_SEARCH_MICROS = 2_500;
export const CLAUDE_SEARCH_MICROS = 10_000;
