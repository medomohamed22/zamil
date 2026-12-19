"use client";

import { useEffect, useState } from "react";
import { t, type UILang } from "@/lib/i18n";
import { openBilling } from "@/lib/client/billing";

type Kind = "message" | "image" | "video" | "code";
interface Usage {
  shared: boolean;
  billing?: boolean;
  proLimits?: Record<Kind, number>;
  tier: "pro" | "user" | "guest";
  used: Partial<Record<Kind, number>>;
  limits: Record<Kind, number>;
}

/** Today's usage on the shared key (hidden when the user has their own key or there is no shared key). */
export function UsageCard({ lang, authHeader, ownKey }: { lang: UILang; authHeader: () => Promise<Record<string, string>>; ownKey: boolean }) {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const go = async (kind: "checkout" | "portal") => {
    setBusy(true);
    setErr("");
    const e = await openBilling(kind, authHeader);
    if (e) {
      setErr(t(lang, "billingError"));
      setBusy(false);
    }
  };
  useEffect(() => {
    if (ownKey) return;
    let alive = true;
    void (async () => {
      try {
        const res = await fetch("/api/ai/usage", { method: "POST", headers: await authHeader() });
        const d = (await res.json()) as Usage;
        if (alive && res.ok) setUsage(d);
      } catch {
        // Hidden on error.
      }
    })();
    return () => {
      alive = false;
    };
  }, [ownKey, authHeader]);
  if (ownKey || !usage?.shared) return null;
  const rows: [Kind, string][] = [
    ["message", t(lang, "usageMessages")],
    ["image", t(lang, "usageImages")],
    ["video", t(lang, "usageVideos")],
    ["code", t(lang, "usageCode")],
  ];
  return (
    <section className="mt-5 rounded-2xl border border-black/10 p-4 dark:border-white/10 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-bold">{t(lang, "usageToday")}</h3>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${usage.tier === "pro" ? "bg-black text-white dark:bg-white dark:text-black" : "bg-neutral-100 dark:bg-neutral-900"}`}>
          {usage.tier === "pro" ? "Pro" : t(lang, "planFree")}
        </span>
      </div>
      <ul className="mt-3 space-y-3">
        {rows
          .filter(([k]) => usage.limits[k] > 0)
          .map(([k, label]) => {
            const used = usage.used[k] ?? 0;
            const limit = usage.limits[k];
            const pct = Math.min(100, Math.round((used / limit) * 100));
            return (
              <li key={k}>
                <div className="flex justify-between text-sm">
                  <span>{label}</span>
                  <span dir="ltr" className="tabular-nums text-neutral-500">
                    {used} / {limit}
                  </span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-900">
                  <div className={`h-full rounded-full ${pct >= 100 ? "bg-red-600" : "bg-black dark:bg-white"}`} style={{ width: `${pct}%` }} />
                </div>
              </li>
            );
          })}
      </ul>
      <p className="mt-3 text-xs text-neutral-500">{usage.tier === "guest" ? t(lang, "usageGuestHint") : t(lang, "usageResets")}</p>
      {usage.billing && usage.tier === "user" && (
        <div className="mt-4 rounded-xl bg-neutral-50 p-4 dark:bg-neutral-900">
          <p className="text-sm font-bold">{t(lang, "proTitle")}</p>
          <p className="mt-1 text-xs leading-6 text-neutral-600 dark:text-neutral-400">
            {t(lang, "proBody")
              .replace("{m}", String(usage.proLimits?.message ?? ""))
              .replace("{i}", String(usage.proLimits?.image ?? ""))}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void go("checkout")}
            className="mt-3 min-h-11 w-full rounded-full bg-black px-5 text-sm font-bold text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-black"
          >
            {busy ? t(lang, "loading") : t(lang, "upgradePro")}
          </button>
        </div>
      )}
      {usage.billing && usage.tier === "pro" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void go("portal")}
          className="mt-4 min-h-10 rounded-full border border-black/15 px-4 text-sm font-semibold disabled:opacity-50 dark:border-white/20"
        >
          {t(lang, "managePlan")}
        </button>
      )}
      {err && <p className="mt-2 text-xs text-red-600">{err}</p>}
    </section>
  );
}
