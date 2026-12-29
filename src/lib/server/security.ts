/**
 * A short record of refused attempts (wrong tokens, someone trying the owner's pages, rejected payments…).
 * Counted in memory and written together a few seconds later, so a flood costs one database call, not thousands.
 * The database keeps numbers only: the kind, the address on our site and a fingerprint of the visitor, for 30 days.
 * When a kind passes its hourly limit the owner is told (at most once in six hours for each kind).
 */
import { createHash } from "node:crypto";
import { after } from "next/server";
import { clientIp } from "./ipKey";
import { agentDb, dbConfigured, notifyPi, piAppForHost } from "./pi";
import { pushToUsers } from "./push";

export type SecurityKind = "bad_token" | "login_failed" | "admin_refused" | "bad_secret" | "payment_rejected" | "rate_limited" | "admin_open" | "csp";

/** How many in an hour is worth telling the owner about ("csp" and "admin_open" are only for reading). */
export const ALERT_AT: Partial<Record<SecurityKind, number>> = {
  bad_token: 100,
  login_failed: 60,
  admin_refused: 3,
  bad_secret: 10,
  payment_rejected: 5,
  rate_limited: 300,
};

const WORDS: Record<string, { en: string; ar: string }> = {
  bad_token: { en: "forged sign-in tokens", ar: "رموز دخول مزوّرة" },
  login_failed: { en: "failed sign-ins", ar: "محاولات دخول فاشلة" },
  admin_refused: { en: "attempts to open the owner's pages", ar: "محاولات لفتح صفحات الإدارة" },
  bad_secret: { en: "calls to internal addresses", ar: "محاولات على عناوين داخلية" },
  payment_rejected: { en: "rejected payments", ar: "دفعات مرفوضة" },
  rate_limited: { en: "blocked repeated requests", ar: "طلبات متكررة تم منعها" },
};

/** A visitor's fingerprint: tells people apart without keeping their address. */
export function visitorMark(id: string): string {
  return createHash("sha256").update(`${process.env.ZAMIL_SESSION_SECRET ?? ""}:visitor:${id}`).digest("hex").slice(0, 16);
}

interface Item {
  kind: SecurityKind;
  place: string;
  who: string;
  n: number;
}
const waiting = new Map<string, Item>();
const MAX_WAITING = 40;
let planned = false;

export function noteSecurity(kind: SecurityKind, headers: Headers, place: string): void {
  const who = kind === "csp" ? "-" : visitorMark(clientIp(headers));
  let key = `${kind}|${place}|${who}`;
  // Many different visitors at once: the rest are counted together.
  if (!waiting.has(key) && waiting.size >= MAX_WAITING - 8) key = `${kind}|*|*`;
  const had = waiting.get(key);
  if (had) had.n++;
  else waiting.set(key, key.endsWith("|*|*") ? { kind, place: "*", who: "*", n: 1 } : { kind, place: place.slice(0, 80), who, n: 1 });
  if (planned) return;
  planned = true;
  const run = async () => {
    await new Promise((ok) => setTimeout(ok, 2_000));
    await flushSecurity();
  };
  try {
    after(run);
  } catch {
    // Not inside a request (tests): the next request writes it.
    planned = false;
  }
}

export async function flushSecurity(): Promise<void> {
  planned = false;
  const items = [...waiting.values()];
  waiting.clear();
  if (!items.length) return;
  const sum: Record<string, number> = {};
  for (const i of items) sum[i.kind] = (sum[i.kind] ?? 0) + i.n;
  console.warn(JSON.stringify({ event: "security", ...sum }));
  if (!dbConfigured()) return;
  try {
    const r = await agentDb<{ alerts?: { kind: string; n: number; people: number }[] }>("guard_log", { items, limits: ALERT_AT }, AbortSignal.timeout(5_000));
    if (r?.alerts?.length) await tellOwner(r.alerts);
  } catch (e) {
    console.error(JSON.stringify({ event: "security_log_failed", error: e instanceof Error ? e.message.slice(0, 200) : "" }));
  }
}

async function tellOwner(alerts: { kind: string; n: number; people: number }[]): Promise<void> {
  const owner = process.env.ZAMIL_ADMIN_UID?.split(",")[0].trim();
  console.error(JSON.stringify({ event: "security_alert", alerts }));
  if (!owner) return;
  const line = (lang: "en" | "ar") => alerts.map((a) => `${WORDS[a.kind]?.[lang] ?? a.kind}: ${a.n}`).join(lang === "ar" ? "، " : ", ");
  await Promise.all([
    notifyPi(piAppForHost(null), [{ user_uid: owner, title: "Zamil security", body: `In the last hour: ${line("en")}.`, subroute: "/admin" }], AbortSignal.timeout(8_000)),
    pushToUsers([owner], { title: { en: "Zamil security", ar: "أمان زميل" }, body: { en: `In the last hour: ${line("en")}.`, ar: `في آخر ساعة: ${line("ar")}.` }, channel: "general" }),
  ]);
}
