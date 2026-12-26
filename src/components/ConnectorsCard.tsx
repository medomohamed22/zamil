"use client";

import { useCallback, useEffect, useState } from "react";
import { openExternal, piAuthHeader } from "@/lib/client/pi";
import type { UILang } from "@/lib/i18n";

interface App {
  slug: string;
  name: string;
  logo?: string;
  connected: boolean;
}

const L = {
  en: {
    title: "Apps",
    note: "Optional: Zamil works without this. Connect your apps so Zamil can read and act on them for you — e.g. “summarise my unread emails” or “what's on my calendar tomorrow?”. Zamil always asks before sending or changing anything. You can disconnect any time.",
    connect: "Connect",
    disconnect: "Disconnect",
    connected: "Connected",
    opening: "Opening…",
    back: "After signing in, come back here and tap Refresh.",
    refresh: "Refresh",
    error: "Couldn't load your apps. Try again.",
    off: "Apps aren't available right now.",
    locked: "Connecting apps is part of the paid passes (Weekly, Plus, Pro). Get one in Plans above.",
    perDay: "{n} app actions a day on your plan",
  },
  ar: {
    title: "التطبيقات",
    note: "اختياري: زميل بيشتغل من غيرها. وصّل تطبيقاتك عشان زميل يقرأ منها ويشتغل عليها — مثلاً «لخّصلي الإيميلات اللي ما اتقرتش» أو «إيه مواعيدي بكرة؟». زميل بيسألك دايماً قبل ما يبعت أو يغيّر أي حاجة. وتقدر تفصل أي تطبيق في أي وقت.",
    connect: "توصيل",
    disconnect: "فصل",
    connected: "متصل",
    opening: "بيفتح…",
    back: "بعد ما تسجل دخول، ارجع هنا واضغط تحديث.",
    refresh: "تحديث",
    error: "مقدرتش أجيب التطبيقات. جرّب تاني.",
    off: "التطبيقات مش متاحة دلوقتي.",
    locked: "توصيل التطبيقات متاح في الباقات المدفوعة (أسبوعي، Plus، Pro). تقدر تشترك من الباقات اللي فوق.",
    perDay: "{n} عملية على التطبيقات يوميًا في باقتك",
  },
} as const;

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/connectors", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...piAuthHeader() },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as T;
}

/** Settings → Apps: connect Gmail, Calendar, Drive… (Composio). */
export function ConnectorsCard({ lang }: { lang: UILang }) {
  const s = L[lang];
  const [apps, setApps] = useState<App[] | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [locked, setLocked] = useState(false);
  const [limit, setLimit] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const d = await call<{ enabled: boolean; locked?: boolean; limit?: number; apps: App[] }>({ op: "list" });
      setEnabled(d.enabled);
      setLocked(d.locked === true);
      setLimit(d.limit ?? 0);
      setApps(d.apps);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // Coming back from the sign-in page: refresh the list.
    const onFocus = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, [load]);

  async function connect(slug: string) {
    setBusy(slug);
    try {
      const { url } = await call<{ url: string }>({ op: "connect", toolkit: slug });
      await openExternal(url);
      setHint(true);
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  }

  async function disconnect(slug: string) {
    setBusy(slug);
    try {
      await call({ op: "disconnect", toolkit: slug });
      await load();
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  }

  if (!enabled) return null;
  return (
    <section
      aria-label={s.title}
      className="mt-5 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-black sm:p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-bold">{s.title}</h3>
        <button type="button" onClick={() => void load()} className="text-xs font-semibold text-neutral-500 underline underline-offset-2">
          {s.refresh}
        </button>
      </div>
      <p className="mt-1 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">{s.note}</p>
      {locked && <p className="mt-3 rounded-xl bg-neutral-100 px-3 py-2.5 text-sm font-medium dark:bg-neutral-900">{s.locked}</p>}
      {!locked && limit > 0 && <p className="mt-1 text-xs text-neutral-500">{s.perDay.replace("{n}", String(limit))}</p>}
      {error && <p className="mt-2 text-sm text-red-600">{s.error}</p>}
      {hint && <p className="mt-2 text-sm font-medium">{s.back}</p>}
      {apps && (
        <ul className="mt-3 divide-y divide-black/10 rounded-xl border border-black/10 dark:divide-white/10 dark:border-white/10">
          {apps.map((a) => (
            <li key={a.slug} className="flex items-center gap-3 px-3 py-2.5">
              {a.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.logo} alt="" className="h-7 w-7 shrink-0 rounded-md object-contain" />
              ) : (
                <span className="h-7 w-7 shrink-0 rounded-md bg-neutral-100 dark:bg-neutral-900" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{a.name}</span>
                {a.connected && <span className="text-xs text-green-700 dark:text-green-400">{s.connected}</span>}
              </span>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void (a.connected ? disconnect(a.slug) : connect(a.slug))}
                className={`min-h-9 shrink-0 rounded-full px-4 text-xs font-semibold disabled:opacity-40 ${
                  a.connected ? "border border-black/15 dark:border-white/20" : "bg-black text-white dark:bg-white dark:text-black"
                }`}
              >
                {busy === a.slug ? s.opening : a.connected ? s.disconnect : s.connect}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
