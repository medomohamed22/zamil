/**
 * Best-effort in-memory rate limiter (fixed window, per key).
 *
 * Used only when a request runs on the SERVER's Meta key (META_API_KEY) —
 * users who bring their own key in Settings pay for their own calls.
 * In-memory state is per serverless instance, so this is a guard against
 * casual abuse, not a hard quota. A shared store (Supabase / Redis) replaces
 * it once accounts exist.
 */

import { ipv6Hextets } from "./ip";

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
 * Client key for rate limits. On Vercel, x-forwarded-for is set by the
 * platform (the first entry is the real client). IPv6 clients are keyed by
 * their /64, since one user usually controls a whole /64.
 */
export function clientIp(headers: Headers): string {
  const raw = (headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown").trim();
  if (raw.includes(":")) {
    const h = ipv6Hextets(raw);
    if (h) return `${h.slice(0, 4).map((x) => x.toString(16)).join(":")}::/64`;
  }
  return raw;
}

/** Test helper. */
export function resetRateLimits(): void {
  buckets.clear();
}
