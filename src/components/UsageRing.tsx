"use client";

import { fetchMe } from "@/lib/client/me";
import { useEffect, useRef, useState } from "react";
import { t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";

type Tier = "free" | "weekly" | "plus" | "pro";
type Kind = "message" | "image" | "search";
interface Me {
  user: { tier: Tier; plan_until: string | null; video_credits: number; extra_images: number; extra_messages?: number };
  used: Partial<Record<Kind, number>>;
  limits: Record<Kind, number>;
  videoSeconds: number;
}

/**
 * Header ring: share of today's messages used (free or paid). Tapping it
 * opens a small panel with the details and a button to get a bigger plan.
 */
export function UsageRing({
  lang,
  authHeader,
  refreshKey,
  onOpenPlans,
}: {
  lang: UILang;
  authHeader: () => Promise<Record<string, string>>;
  /** Changes whenever usage may have changed (e.g. a reply finished). */
  refreshKey: number;
  onOpenPlans: () => void;
}) {
  const [me, setMe] = useState<Me | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const data = await fetchMe<Me>(await authHeader(), { force: refreshKey > 0 });
        if (data && alive) setMe(data);
      } catch {
        // Keep the last value.
      }
    })();
    return () => {
      alive = false;
    };
  }, [authHeader, refreshKey]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | TouchEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("touchstart", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("touchstart", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);

  if (!me) return null;
  const used = me.used.message ?? 0;
  const limit = Math.max(1, me.limits.message);
  const pct = Math.min(100, Math.round((used / limit) * 100));
  const r = 13;
  const c = 2 * Math.PI * r;
  const danger = pct >= 90;
  const tierName = t(lang, me.user.tier === "free" ? "planFree" : me.user.tier === "weekly" ? "planWeekly" : me.user.tier === "plus" ? "planPlus" : "planPro");
  const until = me.user.plan_until
    ? new Date(me.user.plan_until).toLocaleDateString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "short" })
    : "";
  // Free trial: one lifetime count of messages; paid plans: today's usage.
  const trial = me.user.tier === "free";
  const rows: [Kind, string][] = trial
    ? [["message", t(lang, "trialMessages")]]
    : [
        ["message", t(lang, "usageMessages")],
        ["image", t(lang, "usageImages")],
        ["search", t(lang, "usageSearch")],
      ];
  const title = t(lang, trial ? "trialTitle" : "usageToday");

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={title}
        title={title}
        className="flex h-10 w-10 items-center justify-center rounded-full transition hover:bg-neutral-100 dark:hover:bg-neutral-900"
      >
        <svg viewBox="0 0 32 32" className="h-8 w-8 -rotate-90" aria-hidden="true">
          <circle cx="16" cy="16" r={r} fill="none" strokeWidth="3" className="stroke-black/10 dark:stroke-white/15" />
          <circle
            cx="16"
            cy="16"
            r={r}
            fill="none"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={`${(pct / 100) * c} ${c}`}
            className={danger ? "stroke-red-600" : "stroke-black dark:stroke-white"}
          />
        </svg>
        <span dir="ltr" className="absolute text-[10px] font-bold tabular-nums">{pct}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={title}
          className="animate-zamil-pop fixed inset-x-3 top-14 z-40 mx-auto max-w-xs rounded-2xl sm:absolute sm:inset-x-auto sm:end-0 sm:top-12 sm:mx-0 sm:w-72 sm:max-w-none border border-black/10 bg-white p-4 shadow-xl dark:border-white/15 dark:bg-neutral-950"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold">{title}</p>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${me.user.tier === "free" ? "bg-neutral-100 dark:bg-neutral-900" : "bg-black text-white dark:bg-white dark:text-black"}`}>
              {tierName}
            </span>
          </div>
          {me.user.tier !== "free" && until && <p className="mt-0.5 text-[11px] text-neutral-500">{t(lang, "planActiveUntil").replace("{d}", until)}</p>}
          <ul className="mt-3 space-y-2.5">
            {rows
              .filter(([k]) => me.limits[k] > 0)
              .map(([k, name]) => {
                const u = me.used[k] ?? 0;
                const l = me.limits[k];
                const p = Math.min(100, Math.round((u / l) * 100));
                return (
                  <li key={k}>
                    <div className="flex justify-between text-xs">
                      <span>{name}</span>
                      <span dir="ltr" className="tabular-nums text-neutral-500">
                        {u}/{l}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-900">
                      <div className={`h-full rounded-full ${p >= 100 ? "bg-red-600" : "bg-black dark:bg-white"}`} style={{ width: `${p}%` }} />
                    </div>
                  </li>
                );
              })}
          </ul>
          {(me.user.extra_images > 0 || (me.user.extra_messages ?? 0) > 0) && (
            <p className="mt-2.5 text-[11px] text-neutral-500">
              {[
                (me.user.extra_messages ?? 0) > 0 && `+${me.user.extra_messages} ${t(lang, "usageMessages")}`,
                me.user.extra_images > 0 && `+${me.user.extra_images} ${t(lang, "usageImages")}`,
              ].filter(Boolean).join(" · ")}
            </p>
          )}
          <p className="mt-2.5 text-[11px] text-neutral-500">{t(lang, "usageResets")}</p>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenPlans();
            }}
            className="mt-3 flex min-h-9 w-full items-center justify-center gap-1.5 rounded-full bg-black px-4 text-xs font-bold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black"
          >
            <Icon name="sparkle" className="h-3.5 w-3.5" />
            {t(lang, me.user.tier === "pro" ? "managePlanShort" : "getMore")}
          </button>
        </div>
      )}
    </div>
  );
}
