/**
 * Best-effort in-memory rate limiter (fixed window, per key).
 *
 * Used only when a request runs on the SERVER's Meta key (META_API_KEY) —
 * users who bring their own key in Settings pay for their own calls.
 * In-memory state is per serverless instance, so this is a guard against
 * casual abuse, not a hard quota. A shared store (Supabase / Redis) replaces
 * it once accounts exist.
 */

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
): RateLimitResult {
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size >= MAX_BUCKETS) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
      if (buckets.size >= MAX_BUCKETS) buckets.clear();
    }
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }
  bucket.count += 1;
  const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
  return { ok: bucket.count <= limit, remaining: Math.max(0, limit - bucket.count), retryAfter };
}

/** Client IP from the proxy headers (Vercel sets x-forwarded-for). */
export function clientIp(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return headers.get("x-real-ip") ?? "unknown";
}

/** Test helper. */
export function resetRateLimits(): void {
  buckets.clear();
}
