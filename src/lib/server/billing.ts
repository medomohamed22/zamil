/**
 * Paid plan via Polar (merchant of record: Polar collects and pays the
 * taxes). Checkout and the customer portal use the Polar API; plan changes
 * arrive as Standard-Webhooks-signed events and are stored in Supabase.
 *
 * Vercel env: POLAR_ACCESS_TOKEN, POLAR_WEBHOOK_SECRET, POLAR_PRODUCT_ID,
 * optional POLAR_SERVER=sandbox for testing.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { callMediaFunction } from "./quota";

function apiBase(): string {
  return process.env.POLAR_SERVER === "sandbox" ? "https://sandbox-api.polar.sh" : "https://api.polar.sh";
}

export function billingConfigured(): boolean {
  return Boolean(process.env.POLAR_ACCESS_TOKEN && process.env.POLAR_PRODUCT_ID);
}

async function polar<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${apiBase()}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.POLAR_ACCESS_TOKEN}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    signal,
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as T & { detail?: unknown };
  if (!res.ok) throw new Error(`Polar ${res.status}: ${JSON.stringify(data.detail ?? data).slice(0, 300)}`);
  return data;
}

/** A hosted checkout for the Pro plan, tied to this Zamil account. */
export async function createCheckout(user: { id: string; email: string }, origin: string, signal?: AbortSignal): Promise<string> {
  const data = await polar<{ url?: string }>(
    "/v1/checkouts/",
    {
      products: [process.env.POLAR_PRODUCT_ID],
      external_customer_id: user.id,
      customer_email: user.email || undefined,
      success_url: `${origin}/chat?upgraded=1`,
      metadata: { zamil_user_id: user.id },
    },
    signal,
  );
  if (!data.url) throw new Error("Polar returned no checkout URL.");
  return data.url;
}

/** Link to Polar's customer portal (manage or cancel the subscription). */
export async function customerPortal(userId: string, signal?: AbortSignal): Promise<string> {
  const data = await polar<{ customer_portal_url?: string }>("/v1/customer-sessions/", { external_customer_id: userId }, signal);
  if (!data.customer_portal_url) throw new Error("Polar returned no portal URL.");
  return data.customer_portal_url;
}

/**
 * Verify a Standard Webhooks signature: base64(HMAC-SHA256(secret, `${id}.${timestamp}.${body}`)).
 * Polar's secret is used as raw bytes; a `whsec_` (base64) secret is also accepted.
 */
export function verifyWebhook(body: string, headers: Headers, secret: string, now = Date.now()): boolean {
  const id = headers.get("webhook-id");
  const ts = headers.get("webhook-timestamp");
  const sigHeader = headers.get("webhook-signature");
  if (!id || !ts || !sigHeader || !secret) return false;
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > 300) return false;
  const keys = [Buffer.from(secret, "utf8")];
  if (secret.startsWith("whsec_")) keys.push(Buffer.from(secret.slice(6), "base64"));
  const signed = `${id}.${ts}.${body}`;
  const given = sigHeader
    .split(" ")
    .map((p) => p.split(",")[1])
    .filter(Boolean)
    .map((s) => Buffer.from(s, "base64"));
  return keys.some((key) => {
    const expected = createHmac("sha256", key).update(signed).digest();
    return given.some((g) => g.length === expected.length && timingSafeEqual(g, expected));
  });
}

interface PolarSubscription {
  id?: string;
  status?: string;
  product_id?: string;
  current_period_end?: string | null;
  cancel_at_period_end?: boolean;
  metadata?: Record<string, unknown>;
  customer?: { external_id?: string | null };
}

/** Plan update to store, from a subscription.* event (null for other events). */
export function planFromEvent(event: { type?: string; data?: PolarSubscription }): Record<string, unknown> | null {
  if (!event.type?.startsWith("subscription.") || !event.data) return null;
  const s = event.data;
  const userId = (s.customer?.external_id ?? (s.metadata?.zamil_user_id as string | undefined)) || null;
  if (!userId || !s.status) return null;
  const status = event.type === "subscription.revoked" ? "revoked" : s.status;
  return {
    user_id: userId,
    status,
    subscription_id: s.id,
    product_id: s.product_id,
    current_period_end: s.current_period_end ?? null,
    cancel_at_period_end: s.cancel_at_period_end === true,
  };
}

export async function storePlan(plan: Record<string, unknown>): Promise<boolean> {
  const res = await callMediaFunction("billing_upsert", plan);
  return Boolean(res?.ok);
}
