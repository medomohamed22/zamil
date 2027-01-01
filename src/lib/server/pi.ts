/**
 * Pi Network integration (server side).
 *
 * - Identity: the Pi access token (from Pi.authenticate in Pi Browser, or
 *   Pi Sign-in in any browser) is verified with GET /v2/me. We then mint our
 *   own session token. It goes in the Authorization header, never a cookie,
 *   because the Pi Browser runs apps in an iframe and iOS blocks its cookies.
 * - Payments: User-to-App payments approved and completed with the Server API
 *   Key. Prices are set in USD and converted to Pi at the live OKX PI-USDT
 *   price when the payment is created.
 * - Data: everything goes through the zamil_pi_call() SQL function (guarded by
 *   the shared secret) over Supabase REST.
 *
 * Env (Vercel):
 *   PI_API_KEY             Server API Key of the main (Mainnet) app
 *   PI_VALIDATION_KEY      Domain validation key of the main app
 *   PI_TESTNET_HOST        optional host served as the Testnet app (e.g. zamil-testnet.vercel.app)
 *   PI_API_KEY_TESTNET     optional Server API Key of the Testnet app
 *   PI_VALIDATION_KEY_TESTNET optional validation key of the Testnet app
 *   ZAMIL_SESSION_SECRET   HMAC key for our session tokens
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { isBeta } from "@/lib/edition";
import { noteSecurity } from "./security";

export const PI_API = "https://api.minepi.com/v2";

/* ------------------------------ Per-host app config ------------------------------ */

export interface PiApp {
  network: "mainnet" | "testnet";
  apiKey?: string;
  validationKey?: string;
}

export function piAppForHost(host: string | null | undefined): PiApp {
  const h = (host ?? "").toLowerCase().split(":")[0];
  const testHost = process.env.PI_TESTNET_HOST?.trim().toLowerCase();
  if (testHost && h === testHost) {
    return { network: "testnet", apiKey: process.env.PI_API_KEY_TESTNET?.trim(), validationKey: process.env.PI_VALIDATION_KEY_TESTNET?.trim() };
  }
  return { network: "mainnet", apiKey: process.env.PI_API_KEY?.trim(), validationKey: process.env.PI_VALIDATION_KEY?.trim() };
}

/* ------------------------------ Identity ------------------------------ */

export interface PiMe {
  uid: string;
  username?: string;
  scopes: string[];
}

/** Verify a Pi access token with the Pi Platform API (/v2/me). */
export async function verifyPiAccessToken(accessToken: string, signal?: AbortSignal): Promise<PiMe | null> {
  if (!accessToken || accessToken.length < 10 || accessToken.length > 4096) return null;
  try {
    const res = await fetch(`${PI_API}/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
      cache: "no-store",
    });
    if (!res.ok) return null;
    const d = (await res.json()) as { uid?: string; username?: string; credentials?: { scopes?: string[] }; user?: { uid?: string; username?: string } };
    const uid = d.uid ?? d.user?.uid;
    if (!uid) return null;
    return { uid, username: d.username ?? d.user?.username, scopes: d.credentials?.scopes ?? [] };
  } catch {
    return null;
  }
}

/* ------------------------------ Our session tokens ------------------------------ */

export interface Session {
  uid: string;
  username: string;
  net: PiApp["network"];
  exp: number; // unix seconds
  /** Random id of this sign-in, so signing out can revoke just this token. */
  sid?: string;
}

const SESSION_DAYS = 30;

function sessionKey(): Buffer {
  const s = process.env.ZAMIL_SESSION_SECRET ?? "";
  if (s.length < 32) throw new Error("ZAMIL_SESSION_SECRET is missing or too short.");
  return Buffer.from(s, "utf8");
}

const b64url = (b: Buffer) => b.toString("base64url");

export function signSession(data: Omit<Session, "exp" | "sid"> & { sid?: string }, now = Date.now()): string {
  const payload: Session = { ...data, sid: data.sid ?? randomBytes(12).toString("base64url"), exp: Math.floor(now / 1000) + SESSION_DAYS * 86400 };
  const body = b64url(Buffer.from(JSON.stringify(payload), "utf8"));
  const sig = b64url(createHmac("sha256", sessionKey()).update(`zs1.${body}`).digest());
  return `zs1.${body}.${sig}`;
}

export function verifySession(token: string | null | undefined, now = Date.now()): Session | null {
  if (!token || !token.startsWith("zs1.")) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let expected: Buffer;
  try {
    expected = createHmac("sha256", sessionKey()).update(`zs1.${parts[1]}`).digest();
  } catch {
    return null;
  }
  const given = Buffer.from(parts[2], "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const s = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Session;
    if (!s.uid || typeof s.exp !== "number" || s.exp * 1000 < now) return null;
    return s;
  } catch {
    return null;
  }
}

/** The signed-in Pi user for a request (Authorization: Bearer zs1...), or null. */
export function sessionFromHeaders(headers: Headers): Session | null {
  const auth = headers.get("authorization") ?? "";
  const m = /^Bearer\s+(zs1\.\S+)$/i.exec(auth);
  const s = m ? verifySession(m[1]) : null;
  // A testnet session (paid with test-Pi) must never unlock the mainnet app, or the reverse.
  if (s && (s.net ?? "mainnet") !== piAppForHost(headers.get("host")).network) return null;
  return s;
}

/** A token that was never ours (an old one that simply ran out isn't suspicious). */
function forged(headers: Headers): boolean {
  const t = /^Bearer\s+(\S+)$/i.exec(headers.get("authorization") ?? "")?.[1];
  return Boolean(t) && !verifySession(t, 0);
}

/** Seconds since this sign-in happened. */
export const sessionAge = (s: Pick<Session, "exp">, now = Date.now()): number => Math.floor(now / 1000) - (s.exp - SESSION_DAYS * 86400);

/* ------------------------------ Revocation ------------------------------ */

/** Per-instance cache: sid → revoked?, with when it was checked. */
const revokedCache = new Map<string, { revoked: boolean; at: number }>();
const REVOKE_CHECK_MS = 60_000;

/**
 * The signed-in user for a request, unless that sign-in was revoked (signed out).
 * Checked against the database at most once a minute per token and server instance.
 */
export async function authSession(headers: Headers): Promise<Session | null> {
  const s = sessionFromHeaders(headers);
  if (!s && forged(headers)) noteSecurity("bad_token", headers, "token");
  if (!s) return null;
  const id = s.sid ?? `uid:${s.uid}:${s.exp}`;
  const hit = revokedCache.get(id);
  if (hit && (hit.revoked || Date.now() - hit.at < REVOKE_CHECK_MS)) return hit.revoked ? null : s;
  try {
    // Signed out, or signed in before the account was deleted.
    const r = await agentDb<{ revoked?: boolean } | null>("account_session", { uid: s.uid, sid: s.sid ?? null, iat: s.exp - SESSION_DAYS * 86400 });
    const revoked = r?.revoked === true;
    if (revokedCache.size > 5_000) revokedCache.clear();
    revokedCache.set(id, { revoked, at: Date.now() });
    return revoked ? null : s;
  } catch {
    // Database unreachable: don't lock everyone out (the token is still signed and unexpired).
    return s;
  }
}

/** Sign out: this token stops working on every server instance within a minute. */
export async function revokeSession(s: Session): Promise<void> {
  if (!s.sid) return;
  revokedCache.set(s.sid, { revoked: true, at: Date.now() });
  await piDb("kv_put", { key: `revoked:${s.sid}`, value: { uid: s.uid, exp: s.exp } });
}

/** After an account is deleted this server asks the database again for every token. */
export const forgetSessions = () => revokedCache.clear();

/** Constant-time comparison of two secrets of any length. */
export function sameSecret(given: string | null | undefined, expected: string | undefined): boolean {
  if (!expected || !given) return false;
  const h = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(h(given), h(expected));
}

/* ------------------------------ Database (zamil_pi_call) ------------------------------ */

export const dbConfigured = () => Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY && process.env.ZAMIL_MEDIA_SECRET);

export function piDb<T = unknown>(action: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  return rpc<T>(isBeta() ? "zamil_beta_pi_call" : "zamil_pi_call", action, args, signal);
}

/** Tasks, schedules, saved skills and chat search. */
export function agentDb<T = unknown>(action: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  return rpc<T>(isBeta() ? "zamil_beta_agent_call" : "zamil_agent_call", action, args, signal);
}

/** The test edition's accounts and limits. */
export function betaDb<T = unknown>(action: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  return rpc<T>("zamil_beta_call", action, args, signal);
}

/** Other sites a person connected (see lib/server/sites). */
export function siteDb<T = unknown>(action: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  return rpc<T>(isBeta() ? "zamil_beta_sites" : "zamil_sites_call", action, args, signal, "a");
}

/** Saved brands and lessons from disliked replies. */
export function extraDb<T = unknown>(action: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  return rpc<T>(isBeta() ? "zamil_beta_extra" : "zamil_extra_call", action, args, signal, "a");
}

async function rpc<T>(fn: string, action: string, args: Record<string, unknown>, signal?: AbortSignal, argsName = "p_args"): Promise<T> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.ZAMIL_MEDIA_SECRET;
  if (!url || !key || !secret) throw new Error("Database is not configured.");
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_secret: secret, p_action: action, [argsName]: args }),
    signal,
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`db ${action} failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

export interface PiUser {
  uid: string;
  username: string | null;
  tier: Tier;
  plan: string;
  plan_until: string | null;
  video_credits: number;
  extra_images: number;
  extra_images_until: string | null;
  extra_messages: number;
  extra_messages_until: string | null;
  notify: boolean;
}

/* ------------------------------ Plans and limits ------------------------------ */

export type Tier = "free" | "weekly" | "plus" | "pro";
export type Item = "weekly" | "plus" | "pro" | "msgs50" | "msgs150" | "msgs400" | "images";
/** code, smart and deep are no longer sold (kept at 0 for older apps). */
export type LimitKind = "message" | "image" | "code" | "smart" | "app" | "search" | "deep";

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : d;
};

/** Daily limits per tier, set so a pass used to the limit every day still costs less than its price
 * (checked in tests/budget.test.ts, enforced by lib/ai/budget.ts). Override with ZAMIL_LIMIT_<TIER>_<KIND>, e.g. ZAMIL_LIMIT_PRO_MESSAGE=60. */
export function tierLimits(): Record<Tier, Record<LimitKind, number>> {
  // Testers are limited by money, not by a daily count (see lib/server/beta).
  if (isBeta()) {
    const all = { message: 1_000, image: 200, code: 0, smart: 0, app: 300, search: 300, deep: 20 };
    return { free: { ...all, message: 0 }, weekly: all, plus: all, pro: all };
  }
  const e = process.env;
  const t = (tier: string, kind: string, d: number) => Math.round(num(e[`ZAMIL_LIMIT_${tier}_${kind}`], d));
  return {
    // Free = a one-time trial of a few short messages (lifetime, not daily): no images, web search, code or apps.
    free: { message: t("FREE", "MESSAGE", 10), image: t("FREE", "IMAGE", 0), code: 0, smart: 0, app: t("FREE", "APP", 0), search: t("FREE", "SEARCH", 0), deep: t("FREE", "DEEP", 0) },
    weekly: { message: t("WEEKLY", "MESSAGE", 25), image: t("WEEKLY", "IMAGE", 2), code: 0, smart: 0, app: t("WEEKLY", "APP", 8), search: t("WEEKLY", "SEARCH", 3), deep: t("WEEKLY", "DEEP", 0) },
    plus: { message: t("PLUS", "MESSAGE", 30), image: t("PLUS", "IMAGE", 2), code: 0, smart: 0, app: t("PLUS", "APP", 12), search: t("PLUS", "SEARCH", 4), deep: t("PLUS", "DEEP", 0) },
    pro: { message: t("PRO", "MESSAGE", 50), image: t("PRO", "IMAGE", 4), code: 0, smart: 0, app: t("PRO", "APP", 25), search: t("PRO", "SEARCH", 6), deep: t("PRO", "DEEP", 0) },
  };
}

export interface CatalogItem {
  id: Item;
  usd: number;
  days: number;
  /** Extra chat messages in a pack (the database adds the same number: zamil_message_packs). */
  messages?: number;
}

/** What can be bought, priced in USD (override with ZAMIL_PRICE_<ITEM>_USD). */
export function catalog(): CatalogItem[] {
  const e = process.env;
  return [
    { id: "weekly", usd: num(e.ZAMIL_PRICE_WEEKLY_USD, 1.49), days: 7 },
    { id: "plus", usd: num(e.ZAMIL_PRICE_PLUS_USD, 4.49), days: 30 },
    { id: "pro", usd: num(e.ZAMIL_PRICE_PRO_USD, 9.99), days: 30 },
    // A message costs us about $0.0026: packs earn at least twice that.
    { id: "msgs50", usd: num(e.ZAMIL_PRICE_MSGS50_USD, 0.49), days: 30, messages: 50 },
    { id: "msgs150", usd: num(e.ZAMIL_PRICE_MSGS150_USD, 0.99), days: 30, messages: 150 },
    { id: "msgs400", usd: num(e.ZAMIL_PRICE_MSGS400_USD, 2.49), days: 30, messages: 400 },
    { id: "images", usd: num(e.ZAMIL_PRICE_IMAGES_USD, 0.99), days: 30 },
  ];
}

/** What was bought, for the Pi Wallet and notifications (English). */
export function itemName(id: string): string {
  const pack = catalog().find((c) => c.id === id)?.messages;
  if (pack) return `+${pack} messages (30 days)`;
  return { images: "+50 images", weekly: "Weekly pass (7 days)", plus: "Plus (30 days)", pro: "Pro (30 days)" }[id] ?? id;
}

export const VIDEO_SECONDS = 8;

/* ------------------------------ Live Pi price (OKX) ------------------------------ */

let lastPrice: { price: number; at: number } | null = null;
const PRICE_MAX_AGE_MS = 5 * 60 * 1000;

/** Parse OKX's /market/ticker response; null when it isn't a sane PI-USDT price. */
export function parseOkxTicker(d: unknown): number | null {
  const row = (d as { code?: string; data?: { instId?: string; last?: string }[] })?.data?.[0];
  if ((d as { code?: string })?.code !== "0" || row?.instId !== "PI-USDT") return null;
  const p = Number(row.last);
  return Number.isFinite(p) && p > 0.0001 && p < 10_000 ? p : null;
}

const PRICE_FRESH_MS = 60 * 1000;
const PRICE_KEY = "okx:PI-USDT";

/** Price shared by every server instance (Supabase), so OKX is called about once a minute in total. */
async function sharedPrice(signal?: AbortSignal): Promise<{ price: number; at: number } | null> {
  try {
    const r = await piDb<{ value?: { price?: number }; age_s?: number } | null>("kv_get", { key: PRICE_KEY }, signal);
    const price = Number(r?.value?.price);
    if (!r || !Number.isFinite(price) || price <= 0) return null;
    return { price, at: Date.now() - Number(r.age_s ?? 1e9) * 1000 };
  } catch {
    return null;
  }
}

/**
 * Live PI-USDT price. Order: this instance's price under a minute old → the
 * shared price under a minute old → OKX (then shared) → any price under 5
 * minutes old. A sudden jump over 30% against a recent price is treated as a bad tick.
 */
export async function piPriceUsd(signal?: AbortSignal): Promise<{ price: number; source: "okx" | "cache" }> {
  if (lastPrice && Date.now() - lastPrice.at < PRICE_FRESH_MS) return { price: lastPrice.price, source: "cache" };
  const shared = await sharedPrice(signal);
  if (shared && (!lastPrice || shared.at > lastPrice.at)) lastPrice = shared;
  if (lastPrice && Date.now() - lastPrice.at < PRICE_FRESH_MS) return { price: lastPrice.price, source: "cache" };
  try {
    const res = await fetch("https://www.okx.com/api/v5/market/ticker?instId=PI-USDT", { signal, cache: "no-store" });
    const p = res.ok ? parseOkxTicker(await res.json()) : null;
    if (p) {
      if (lastPrice && Date.now() - lastPrice.at < PRICE_MAX_AGE_MS && Math.abs(p - lastPrice.price) / lastPrice.price > 0.3) {
        return { price: lastPrice.price, source: "cache" };
      }
      lastPrice = { price: p, at: Date.now() };
      await piDb("kv_put", { key: PRICE_KEY, value: { price: p } }, signal).catch(() => {});
      return { price: p, source: "okx" };
    }
  } catch {
    // Fall through to a recent price.
  }
  if (lastPrice && Date.now() - lastPrice.at < PRICE_MAX_AGE_MS) return { price: lastPrice.price, source: "cache" };
  throw new Error("price_unavailable");
}

/** Pi amount for a USD price, rounded up to 2 decimals (the user never pays less than the price). */
export function piAmount(usd: number, piPriceUsd: number): number {
  return Math.ceil((usd / piPriceUsd) * 100) / 100;
}

export function newQuoteId(): string {
  return `q_${randomBytes(12).toString("hex")}`;
}

/* ------------------------------ Payments (Platform API) ------------------------------ */

export interface PiPayment {
  identifier: string;
  user_uid: string;
  amount: number;
  memo: string;
  metadata: Record<string, unknown> | null;
  network: string;
  status: { developer_approved: boolean; transaction_verified: boolean; developer_completed: boolean; cancelled: boolean; user_cancelled: boolean };
  transaction: null | { txid: string; verified: boolean };
}

export async function piPaymentsApi<T>(app: PiApp, path: string, init: { method?: string; body?: unknown } = {}, signal?: AbortSignal): Promise<T> {
  if (!app.apiKey) throw new Error("pi_not_configured");
  const res = await fetch(`${PI_API}${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Key ${app.apiKey}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal,
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; error_message?: string };
  if (!res.ok) throw new Error(`Pi API ${res.status}: ${data.error_message ?? data.error ?? "error"}`);
  return data;
}

/* ------------------------------ In-app notifications ------------------------------ */

export interface PiNotification {
  user_uid: string;
  title: string;
  body: string;
  subroute: string;
}

/** Best effort: users who didn't grant the in_app_notifications scope are skipped by Pi. */
export async function notifyPi(app: PiApp, notifications: PiNotification[], signal?: AbortSignal): Promise<number> {
  if (!app.apiKey || notifications.length === 0) return 0;
  let delivered = 0;
  for (let i = 0; i < notifications.length; i += 256) {
    try {
      const res = await fetch(`${PI_API}/in_app_notifications/notify`, {
        method: "POST",
        headers: { Authorization: `Key ${app.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          notifications: notifications.slice(i, i + 256).map((n) => ({
            ...n,
            title: n.title.slice(0, 80),
            body: n.body.slice(0, 240),
            subroute: n.subroute.startsWith("/") ? n.subroute : `/${n.subroute}`,
          })),
        }),
        signal,
        cache: "no-store",
      });
      if (res.ok) {
        const d = (await res.json()) as { delivered_notifications?: unknown[] };
        delivered += d.delivered_notifications?.length ?? 0;
      }
    } catch {
      // Notifications never block the main flow.
    }
  }
  return delivered;
}

/* ------------------------------ Quotas ------------------------------ */

export interface PiQuota {
  ok: boolean;
  used: number;
  limit: number;
  tier: Tier;
  error?: string;
  /** Paid from a pack, not from the pass. */
  fromPack?: boolean;
}

/** Count `amount` of `kind` for a Pi user against their tier's daily limit (atomic, in Supabase). */
export async function piQuota(
  uid: string,
  kind: LimitKind,
  amount = 1,
  signal?: AbortSignal,
  limits: Record<Tier, Record<LimitKind, number>> = tierLimits(),
): Promise<PiQuota> {
  const r = await piDb<Partial<PiQuota> & { from_pack?: boolean }>("quota_use", { uid, kind, amount, limits }, signal);
  const tier = (["free", "weekly", "plus", "pro"] as const).includes(r.tier as Tier) ? (r.tier as Tier) : "free";
  // A limit reached is worth counting (see lib/events); it must never get in the way.
  if (r.ok !== true && !r.error && kind !== ("stash" as LimitKind)) {
    await agentDb("track", { uid, events: [`stop_${kind}`] }, AbortSignal.timeout(2_000)).catch(() => undefined);
  }
  return { ok: r.ok === true, used: r.used ?? 0, limit: r.limit ?? 0, tier, error: r.error, fromPack: r.from_pack === true };
}

/** Files stored so Pi Browser can download them (per user, per day). */
export function piStashQuota(uid: string, signal?: AbortSignal): Promise<PiQuota> {
  const per = (n: number) => ({ message: 0, image: 0, code: 0, smart: 0, app: 0, stash: n });
  const limits = { free: per(10), weekly: per(40), plus: per(60), pro: per(100) } as unknown as Record<Tier, Record<LimitKind, number>>;
  return piQuota(uid, "stash" as LimitKind, 1, signal, limits);
}

export interface PiChatGate extends PiQuota {
  retryAfter?: number;
}

/** Messages per window per user, shared by all server instances. */
export const CHAT_RATE = { limit: isBeta() ? 120 : 30, windowS: 3600 };

/**
 * One database call per chat message: burst limit and the daily message quota, then
 * the user's message pack (first for someone without a pass, or with packFirst).
 */
export async function piChatGate(uid: string, o: { pack: boolean; packFirst: boolean }, signal?: AbortSignal): Promise<PiChatGate> {
  const r = await piDb<Partial<PiQuota> & { retry_after?: number; from_pack?: boolean }>(
    "chat_gate",
    { uid, limits: tierLimits(), rate: CHAT_RATE.limit, window_s: CHAT_RATE.windowS, pack: o.pack, pack_first: o.packFirst },
    signal,
  );
  const tier = (["free", "weekly", "plus", "pro"] as const).includes(r.tier as Tier) ? (r.tier as Tier) : "free";
  return { ok: r.ok === true, used: r.used ?? 0, limit: r.limit ?? 0, tier, error: r.error, fromPack: r.from_pack === true, retryAfter: r.retry_after };
}

/** How many chats each plan keeps synced (older chats stay on the device). Env: ZAMIL_CHATS_<TIER>. */
/** Free trial: longest message the user can send, and the longest reply (tokens). */
export const FREE_TRIAL = {
  inputChars: Number(process.env.ZAMIL_FREE_INPUT_CHARS) || 500,
  replyTokens: Number(process.env.ZAMIL_FREE_REPLY_TOKENS) || 400,
};

export function chatCaps(): Record<Tier, number> {
  const n = (name: string, d: number) => {
    const v = Number(process.env[`ZAMIL_CHATS_${name}`]);
    return Number.isInteger(v) && v > 0 ? v : d;
  };
  return { free: n("FREE", 30), weekly: n("WEEKLY", 100), plus: n("PLUS", 200), pro: n("PRO", 300) };
}

/** The app owner (admin) gets Pro's app allowance on any plan, to test connected apps. */
export function appLimitsFor(username: string, isAdmin: (u: string) => boolean): Record<Tier, Record<LimitKind, number>> {
  const l = tierLimits();
  if (!isAdmin(username)) return l;
  const pro = l.pro.app;
  return { free: { ...l.free, app: pro }, weekly: { ...l.weekly, app: pro }, plus: { ...l.plus, app: pro }, pro: l.pro };
}

/** Message the model sees when a tool hits a limit, so it can tell the user plainly. */
export function piQuotaToolError(kind: LimitKind | "video", tier: Tier, limit?: number): string {
  if (kind === "video") {
    return tier === "pro"
      ? "This month's video is already used (Zamil Pro includes one 8-second video per 30-day pass). Tell the user it renews with their next Pro pass."
      : "Video generation is only in Zamil Pro (one 8-second video per 30-day pass). Tell the user they can get Pro from Settings → Plans.";
  }
  const what =
    kind === "image" ? "images" : kind === "app" ? "connected-app actions" : kind === "search" ? "web searches" : "messages";
  return `Daily limit for ${what} reached on the ${tier} plan (${limit ?? 0}/day). It resets tomorrow. Tell the user plainly; a bigger pass is in Settings → Plans.`;
}
