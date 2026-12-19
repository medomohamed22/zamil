/**
 * Owner dashboard: who may open it, and the Meta cost estimate from the
 * metrics Zamil records per reply (tokens, images, searches, videos).
 */

/** Pi usernames allowed into /admin (server env ZAMIL_ADMIN_USERNAMES can replace the list). */
export const DEFAULT_ADMINS = ["medomohamed22"];

export function adminUsernames(env: string | undefined = process.env.ZAMIL_ADMIN_USERNAMES): string[] {
  const list = (env ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.length ? list : DEFAULT_ADMINS;
}

export function isAdminUsername(username: string | undefined | null, env?: string): boolean {
  return Boolean(username) && adminUsernames(env).includes(String(username).toLowerCase());
}

/** Meta Model API prices in USD (per 1M tokens; per item for media and search). */
export const META_PRICES = {
  ember: { input: 0.07, cached: 0.002, output: 0.35 },
  spark: { input: 1.25, cached: 0.15, output: 4.25 },
  image: 0.01,
  videoPerSecond: 0.08,
  videoSeconds: 8,
  search: 2.5 / 1000,
};

export interface DayModels {
  [model: string]: { runs: number; prompt: number; cached: number; completion: number };
}

export interface DayStats {
  day: string;
  new_users: number;
  active: number;
  messages: number;
  models: DayModels;
  images: number;
  searches: number;
  videos: number;
}

/** Estimated Meta cost of one day, in USD (prompt tokens include the cached ones). */
export function dayCost(d: Pick<DayStats, "models" | "images" | "searches" | "videos">): { tokens: number; media: number; total: number } {
  let tokens = 0;
  for (const [model, m] of Object.entries(d.models ?? {})) {
    const p = /spark/i.test(model) ? META_PRICES.spark : META_PRICES.ember;
    const cached = Math.min(m.cached ?? 0, m.prompt ?? 0);
    tokens += (((m.prompt ?? 0) - cached) * p.input + cached * p.cached + (m.completion ?? 0) * p.output) / 1_000_000;
  }
  const media =
    (d.images ?? 0) * META_PRICES.image +
    (d.videos ?? 0) * META_PRICES.videoPerSecond * META_PRICES.videoSeconds +
    (d.searches ?? 0) * META_PRICES.search;
  return { tokens, media, total: tokens + media };
}
