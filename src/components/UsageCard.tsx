"use client";

import { useEffect, useState } from "react";
import { t, type UILang } from "@/lib/i18n";

type Kind = "message" | "image" | "video" | "code";
interface Usage {
  shared: boolean;
  allowed?: boolean;
  tier: "pro" | "user" | "guest";
  used: Partial<Record<Kind, number>>;
  limits: Record<Kind, number>;
}

/** Today's usage on the shared key (hidden when the user has their own key or there is no shared key). */
export function UsageCard({ lang, authHeader, ownKey }: { lang: UILang; authHeader: () => Promise<Record<string, string>>; ownKey: boolean }) {
  const [usage, setUsage] = useState<Usage | null>(null);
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
  if (ownKey || !usage?.shared || usage.allowed === false) return null;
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
        <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-bold dark:bg-neutral-900">{t(lang, "planFree")}</span>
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
    </section>
  );
}
