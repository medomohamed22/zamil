/**
 * Daily usage limits on the shared server key, per signed-in account (or per
 * hashed IP for guests). Counted atomically in Supabase through the
 * zamil-media function; if that store is unreachable, an in-memory limiter
 * keeps a smaller safety cap so the shared key is never unbounded.
 */
import { createHash } from "node:crypto";
import { rateLimit } from "./rateLimit";

export type QuotaKind = "message" | "image" | "video" | "code";
export type Tier = "pro" | "user" | "guest";

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : d;
};

/** Daily limits (override on Vercel with ZAMIL_LIMIT_<TIER>_<KIND>, e.g. ZAMIL_LIMIT_USER_MESSAGE=60). */
export function dailyLimits(): Record<Tier, Record<QuotaKind, number>> {
  const e = process.env;
  return {
    pro: {
      message: num(e.ZAMIL_LIMIT_PRO_MESSAGE, 300),
      image: num(e.ZAMIL_LIMIT_PRO_IMAGE, 40),
      video: num(e.ZAMIL_LIMIT_PRO_VIDEO, 5),
      code: num(e.ZAMIL_LIMIT_PRO_CODE, 50),
    },
    user: {
      message: num(e.ZAMIL_LIMIT_USER_MESSAGE, 50),
      image: num(e.ZAMIL_LIMIT_USER_IMAGE, 8),
      video: num(e.ZAMIL_LIMIT_USER_VIDEO, 1),
      code: num(e.ZAMIL_LIMIT_USER_CODE, 10),
    },
    guest: {
      message: num(e.ZAMIL_LIMIT_GUEST_MESSAGE, 8),
      image: num(e.ZAMIL_LIMIT_GUEST_IMAGE, 1),
      video: num(e.ZAMIL_LIMIT_GUEST_VIDEO, 0),
      code: num(e.ZAMIL_LIMIT_GUEST_CODE, 2),
    },
  };
}

export interface Caller {
  /** Supabase access token from the Authorization header, if any. */
  token?: string;
  /** Hashed client IP (guests). */
  ipHash: string;
}

export function callerOf(headers: Headers, ip: string): Caller {
  const auth = headers.get("authorization") ?? "";
  const token = /^Bearer\s+(\S{20,})$/i.exec(auth)?.[1];
  const salt = process.env.ZAMIL_MEDIA_SECRET ?? "zamil";
  return { token, ipHash: createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32) };
}

export interface QuotaResult {
  ok: boolean;
  used: number;
  limit: number;
  tier: Tier;
}

async function callFn(action: string, body: unknown, signal?: AbortSignal): Promise<Response | null> {
  const url = process.env.ZAMIL_MEDIA_FUNCTION_URL?.trim();
  const secret = process.env.ZAMIL_MEDIA_SECRET;
  if (!url || !secret) return null;
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), 6000);
  signal?.addEventListener("abort", () => c.abort(), { once: true });
  try {
    return await fetch(`${url}?action=${action}`, {
      method: "POST",
      headers: { "x-zamil-secret": secret, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: c.signal,
      cache: "no-store",
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Count `amount` of `kind` for this caller; ok=false when it would pass today's limit. */
export async function consumeQuota(caller: Caller, kind: QuotaKind, amount = 1, signal?: AbortSignal): Promise<QuotaResult> {
  const limits = dailyLimits();
  const res = await callFn("quota_use", { token: caller.token, ip: caller.ipHash, kind, amount, limits }, signal);
  if (res?.ok) {
    const d = (await res.json()) as Partial<QuotaResult>;
    if (typeof d.ok === "boolean") {
      return { ok: d.ok, used: d.used ?? 0, limit: d.limit ?? 0, tier: d.tier === "pro" || d.tier === "user" ? d.tier : "guest" };
    }
  }
  // Store unreachable: fall back to a per-instance cap at guest level.
  const limit = limits.guest[kind];
  const r = rateLimit(`q:${kind}:${caller.token ? caller.token.slice(-24) : caller.ipHash}`, Math.max(limit, 1), 86_400_000, Date.now(), amount);
  const verified = caller.token ? await verifyToken(caller.token, signal) : false;
  return { ok: r.ok && limit > 0, used: 0, limit, tier: verified ? "user" : "guest" };
}

export { callFn as callMediaFunction };

export async function quotaStatus(caller: Caller, signal?: AbortSignal): Promise<{ tier: Tier; used: Partial<Record<QuotaKind, number>>; limits: Record<QuotaKind, number> } | null> {
  const res = await callFn("quota_status", { token: caller.token, ip: caller.ipHash }, signal);
  if (!res?.ok) return null;
  const d = (await res.json()) as { tier?: string; used?: Record<string, number> };
  const tier: Tier = d.tier === "pro" || d.tier === "user" ? d.tier : "guest";
  return { tier, used: d.used ?? {}, limits: dailyLimits()[tier] };
}

/** Message the model sees when a tool hits the limit (so it can tell the user plainly). */
export function quotaToolError(kind: QuotaKind, r: QuotaResult): string {
  const what = kind === "image" ? "images" : kind === "video" ? "videos" : kind === "code" ? "code runs" : "messages";
  return r.tier === "guest"
    ? `Daily limit for ${what} reached for guests (${r.limit}/day). Tell the user to sign in with Google (bottom of the menu) to get more, or add their own Meta key in Settings.`
    : `Daily limit for ${what} reached (${r.limit}/day). It resets tomorrow. Tell the user plainly; they can also add their own Meta key in Settings for unlimited use.`;
}

/** The signed-in user for an access token (checked with Supabase Auth), or null. */
export async function userFromToken(token: string, signal?: AbortSignal): Promise<{ id: string; email: string } | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  try {
    const res = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` }, signal, cache: "no-store" });
    if (!res.ok) return null;
    const u = (await res.json()) as { id?: string; email?: string; is_anonymous?: boolean };
    return u.id && !u.is_anonymous ? { id: u.id, email: u.email ?? "" } : null;
  } catch {
    return null;
  }
}

/** Fallback check of a Supabase access token directly against Supabase Auth. */
async function verifyToken(token: string, signal?: AbortSignal): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return false;
  try {
    const res = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: `Bearer ${token}` }, signal, cache: "no-store" });
    if (!res.ok) return false;
    const u = (await res.json()) as { id?: string; is_anonymous?: boolean };
    return Boolean(u.id) && !u.is_anonymous;
  } catch {
    return false;
  }
}

/** Private beta: when ZAMIL_ALLOWED_EMAILS is set, only those accounts may use the AI. */
export function isAllowedEmail(email: string | undefined): boolean {
  const list = (process.env.ZAMIL_ALLOWED_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (list.length === 0) return true;
  return !!email && list.includes(email.trim().toLowerCase());
}
