/**
 * Rate limits. `rateLimit` counts in this server's memory (a quick guard against bursts);
 * `sharedLimit` counts across all servers, for what costs money or could be abused.
 */

import { agentDb, dbConfigured } from "./pi";
import { visitorMark } from "./security";

export { clientIp } from "./ipKey";

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  /** Seconds until the window resets. */
  retryAfter: number;
}

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
  cost = 1,
): RateLimitResult {
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (bucket) buckets.delete(key);
    if (buckets.size >= MAX_BUCKETS) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
      // Still full: evict the oldest buckets (Map keeps insertion order),
      // never everyone's — clearing all would reset every quota.
      for (const k of buckets.keys()) {
        if (buckets.size < MAX_BUCKETS) break;
        buckets.delete(k);
      }
    }
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  if (bucket.count + cost > limit) {
    return { ok: false, remaining: Math.max(0, limit - bucket.count), retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  }
  bucket.count += cost;
  const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  return { ok: bucket.count <= limit, remaining: Math.max(0, limit - bucket.count), retryAfter };
}

/**
 * The same limit counted across every server (in the database), for windows up to an hour.
 * This server's own count comes first, so a flood is stopped without touching the database, and
 * it is what remains if the database doesn't answer. `every`: for frequent calls, ask the database
 * once every so many requests.
 */
export async function sharedLimit(name: string, id: string, limit: number, windowMs: number, every = 1): Promise<RateLimitResult> {
  const here = rateLimit(`${name}:${id}`, limit, windowMs);
  if (!here.ok || !dbConfigured()) return here;
  if (every > 1 && (limit - here.remaining - 1) % every !== 0) return here;
  try {
    const r = await agentDb<{ ok?: boolean; left?: number; retry_after?: number }>(
      "guard_hit",
      { key: `${name}:${visitorMark(id)}`, limit, window_s: Math.round(windowMs / 1000), cost: every },
      AbortSignal.timeout(2_500),
    );
    return { ok: r?.ok !== false, remaining: Math.min(here.remaining, r?.left ?? here.remaining), retryAfter: r?.retry_after ?? here.retryAfter };
  } catch {
    return here;
  }
}

/** Test helper. */
export function resetRateLimits(): void {
  buckets.clear();
}
