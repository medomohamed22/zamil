"use client";

/**
 * Shared, short-lived cache for POST /api/pi/me (plan + today's usage), so the
 * header ring and Settings → Plans don't each call the server when opened
 * together. force: true skips the cache (after a reply or a purchase).
 */
const TTL_MS = 15_000;
let cache: { key: string; at: number; data: unknown } | null = null;
let inflight: { key: string; promise: Promise<unknown> } | null = null;

export async function fetchMe<T>(headers: Record<string, string>, opts: { force?: boolean } = {}): Promise<T | null> {
  const key = headers.Authorization ?? "";
  if (!key) return null;
  if (!opts.force && cache && cache.key === key && Date.now() - cache.at < TTL_MS) return cache.data as T;
  if (!opts.force && inflight && inflight.key === key) return (await inflight.promise) as T | null;
  const promise = fetch("/api/pi/me", { method: "POST", headers })
    .then(async (r) => {
      if (!r.ok) return null;
      const data: unknown = await r.json();
      cache = { key, at: Date.now(), data };
      return data;
    })
    .finally(() => {
      if (inflight?.promise === promise) inflight = null;
    });
  inflight = { key, promise };
  return (await promise) as T | null;
}

export function clearMeCache() {
  cache = null;
  inflight = null;
}
