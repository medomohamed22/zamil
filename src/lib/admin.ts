/**
 * Owner dashboard: who may open it, and the cost estimate from the
 * metrics Zamil records per reply (tokens, images, searches, videos).
 */
import { costMicros, IMAGE_MICROS, META_SEARCH_MICROS } from "@/lib/ai/pricing";

/** Pi usernames allowed into /admin (server env ZAMIL_ADMIN_USERNAMES can replace the list). */
export const DEFAULT_ADMINS = ["medomohamed22"];

export function adminUsernames(env: string | undefined = process.env.ZAMIL_ADMIN_USERNAMES): string[] {
  const list = (env ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.length ? list : DEFAULT_ADMINS;
}

export function isAdminUsername(username: string | undefined | null, env?: string): boolean {
  return Boolean(username) && adminUsernames(env).includes(String(username).toLowerCase());
}

/** Per-item prices in USD (tokens are priced in lib/ai/pricing). */
export const MEDIA_PRICES = { image: IMAGE_MICROS / 1e6, videoPerSecond: 0.08, videoSeconds: 8, search: META_SEARCH_MICROS / 1e6 };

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

/** Estimated cost of one day, in USD (prompt tokens include the cached ones). */
export function dayCost(d: Pick<DayStats, "models" | "images" | "searches" | "videos">): { tokens: number; media: number; total: number } {
  let tokens = 0;
  for (const [model, m] of Object.entries(d.models ?? {})) {
    tokens += costMicros(model, { prompt: m.prompt ?? 0, cached: Math.min(m.cached ?? 0, m.prompt ?? 0), completion: m.completion ?? 0 }) / 1_000_000;
  }
  const media =
    (d.images ?? 0) * MEDIA_PRICES.image +
    (d.videos ?? 0) * MEDIA_PRICES.videoPerSecond * MEDIA_PRICES.videoSeconds +
    (d.searches ?? 0) * MEDIA_PRICES.search;
  return { tokens, media, total: tokens + media };
}
