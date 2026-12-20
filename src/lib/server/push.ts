/**
 * Push notifications to the Android app (Firebase Cloud Messaging, HTTP v1).
 * Off until FIREBASE_SERVICE_ACCOUNT (the service-account JSON) is set in
 * Vercel; then every call here sends. Tokens Firebase no longer knows are removed.
 */
import { createSign } from "node:crypto";
import { piDb } from "./pi";

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

function account(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!raw) return null;
  try {
    const a = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8")) as ServiceAccount;
    return a.project_id && a.client_email && a.private_key ? a : null;
  } catch {
    return null;
  }
}

export const pushEnabled = () => account() !== null;

let cached: { token: string; exp: number } | null = null;

async function accessToken(a: ServiceAccount): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: a.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const sig = createSign("RSA-SHA256").update(unsigned).sign(a.private_key).toString("base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }),
    signal: AbortSignal.timeout(10_000),
  });
  const d = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!d.access_token) throw new Error("fcm auth failed");
  cached = { token: d.access_token, exp: Date.now() + (d.expires_in ?? 3600) * 1000 };
  return d.access_token;
}

export interface PushMessage {
  /** Per-language text; the phone's saved language picks one. */
  title: { en: string; ar: string };
  body: { en: string; ar: string };
  /** Android notification channel: replies | approvals | plan | general. */
  channel: "replies" | "approvals" | "plan" | "general";
  data?: Record<string, string>;
}

/** Send to every phone of these users. Never throws. Returns how many were sent. */
export async function pushToUsers(uids: string[], msg: PushMessage): Promise<number> {
  const a = account();
  if (!a || !uids.length) return 0;
  try {
    const devices = await piDb<{ token: string; uid: string; lang: string }[]>("devices_get", { uids: [...new Set(uids)] });
    if (!devices?.length) return 0;
    const token = await accessToken(a);
    let sent = 0;
    await Promise.all(
      devices.map(async (dev) => {
        const lang = dev.lang === "ar" ? "ar" : "en";
        const res = await fetch(`https://fcm.googleapis.com/v1/projects/${a.project_id}/messages:send`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            message: {
              token: dev.token,
              notification: { title: msg.title[lang].slice(0, 100), body: msg.body[lang].slice(0, 240) },
              data: { ...(msg.data ?? {}), channel: msg.channel },
              android: {
                priority: msg.channel === "approvals" ? "HIGH" : "NORMAL",
                notification: { channel_id: msg.channel, ...(msg.channel === "approvals" ? { click_action: "approval" } : {}) },
              },
            },
          }),
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null);
        if (res?.ok) sent++;
        else if (res && (res.status === 404 || res.status === 400)) {
          // Unknown or invalid token: the app was removed or the token changed.
          await piDb("device_del", { uid: null, token: dev.token }).catch(() => {});
        }
      }),
    );
    return sent;
  } catch (err) {
    console.error(JSON.stringify({ event: "push_failed", error: err instanceof Error ? err.message.slice(0, 200) : String(err) }));
    return 0;
  }
}
