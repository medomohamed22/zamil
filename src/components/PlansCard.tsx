"use client";

import { fetchMe } from "@/lib/client/me";
import { useCallback, useEffect, useRef, useState } from "react";
import { track } from "@/lib/client/track";
import { buyWithPi, getQuote, inPiBrowser } from "@/lib/client/pi";
import { passFeatures, type Pass } from "@/lib/planFeatures";
import { t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";

type Tier = "free" | "weekly" | "plus" | "pro";
type Item = "weekly" | "plus" | "pro" | "images" | `msgs${number}`;
type Kind = "message" | "image" | "app" | "search";

interface Me {
  user: { tier: Tier; plan_until: string | null; video_credits: number; extra_images: number; extra_images_until: string | null; extra_messages?: number; extra_messages_until?: string | null };
  used: Partial<Record<Kind, number>>;
  limits: Record<Kind, number>;
  allLimits: Record<Tier, Record<Kind, number>>;
  videoSeconds: number;
  payments: { item: string; amount_pi: number; status: string; created_at: string }[];
}

interface Plans {
  items: { id: Item; days: number; pi: number | null; messages?: number }[];
}

const RANK: Record<Tier, number> = { free: 0, weekly: 1, plus: 2, pro: 3 };

/** Settings → Plans: current pass, today's usage, and buying passes with Pi (live price). */
export function PlansCard({ lang, authHeader }: { lang: UILang; authHeader: () => Promise<Record<string, string>> }) {
  const [me, setMe] = useState<Me | null>(null);
  const [plans, setPlans] = useState<Plans | null>(null);
  const [state, setState] = useState<{ item: Item; phase: "quote" | "paying" | "done" | "error" | "cancelled"; detail?: string } | null>(null);
  const isPi = inPiBrowser();
  const date = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

  const load = useCallback(async (force = false) => {
    const [m, p] = await Promise.all([
      fetchMe<Me>(await authHeader(), { force }),
      fetch("/api/pi/plans").then((r) => (r.ok ? (r.json() as Promise<Plans>) : null)),
    ]).catch(() => [null, null] as const);
    setMe(m);
    setPlans(p);
  }, [authHeader]);

  useEffect(() => {
    // Initial fetch of the plan and prices.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // "Saw the plans" means the card was really on screen, not just further down in Settings.
  const card = useRef<HTMLDivElement>(null);
  const loaded = plans !== null;
  useEffect(() => {
    if (!loaded || !card.current) return;
    const seen = new IntersectionObserver((e) => {
      if (e.some((x) => x.isIntersecting)) {
        track("view_plans");
        seen.disconnect();
      }
    });
    seen.observe(card.current);
    return () => seen.disconnect();
  }, [loaded]);

  async function buy(item: Item) {
    setState({ item, phase: "quote" });
    try {
      const quote = await getQuote(item);
      setState({ item, phase: "paying", detail: `${quote.amount} π` });
      const r = await buyWithPi(quote);
      if (r.status === "completed") {
        setState({ item, phase: "done" });
        await load(true);
      } else if (r.status === "cancelled") {
        setState({ item, phase: "cancelled" });
      } else {
        setState({ item, phase: "error", detail: r.error });
      }
    } catch (e) {
      setState({ item, phase: "error", detail: e instanceof Error ? e.message : "failed" });
    }
  }

  if (!me) return null;
  const tier = me.user.tier;
  const label = (x: Tier | Item) => x.startsWith("msgs") ? t(lang, "packMessages").replace("{n}", x.slice(4)) : t(lang, x === "images" ? "planImages" : x === "weekly" ? "planWeekly" : x === "plus" ? "planPlus" : x === "pro" ? "planPro" : "planFree");
  const rows: [Kind, string][] = [
    ["message", t(lang, "usageMessages")],
    ["image", t(lang, "usageImages")],
    ["search", t(lang, "usageSearch")],
    ...(me.limits.app > 0 ? [["app", t(lang, "usageApps")] as [Kind, string]] : []),
  ];

  const packs = (plans?.items ?? []).filter((it) => !(it.id in RANK));

  return (
    <section ref={card} className="mt-5 rounded-2xl border border-black/10 p-4 dark:border-white/10 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold">{t(lang, "plansTitle")}</h3>
          <p className="mt-0.5 text-xs text-neutral-500">
            {tier === "free" ? t(lang, "planFreeNote") : t(lang, "planActiveUntil").replace("{d}", date(me.user.plan_until))}
          </p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${tier === "free" ? "bg-neutral-100 dark:bg-neutral-900" : "bg-black text-white dark:bg-white dark:text-black"}`}>
          {label(tier)}
        </span>
      </div>

      <ul className="mt-4 space-y-3">
        {rows
          .filter(([k]) => me.limits[k] > 0)
          .map(([k, name]) => {
            const used = me.used[k] ?? 0;
            const limit = me.limits[k];
            const pct = Math.min(100, Math.round((used / limit) * 100));
            return (
              <li key={k}>
                <div className="flex justify-between text-sm">
                  <span>{name}</span>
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
      {me.user.extra_images > 0 && (
        <p className="mt-3 text-xs text-neutral-500">
          {me.user.extra_images > 0 && t(lang, "extraImagesLeft").replace("{n}", String(me.user.extra_images)).replace("{d}", date(me.user.extra_images_until))}
        </p>
      )}

      {(me.user.extra_messages ?? 0) > 0 && (
        <p className="mt-3 text-xs text-neutral-500">
          {t(lang, "extraMessagesLeft").replace("{n}", String(me.user.extra_messages)).replace("{d}", date(me.user.extra_messages_until ?? null))}
        </p>
      )}

      {/* With a pass, what someone looks for here is more messages for today. */}
      <div className="flex flex-col">
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {(plans?.items ?? []).filter((it) => it.id in RANK).map((it) => {
            const lower = RANK[it.id as Tier] < RANK[tier];
            const busy = state?.item === it.id && (state.phase === "quote" || state.phase === "paying");
            return (
              <div key={it.id} className={`flex flex-col rounded-2xl border p-4 ${it.id === "pro" ? "border-black dark:border-white" : "border-black/10 dark:border-white/10"}`}>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-bold">{label(it.id)}</p>
                  <p className="text-xs text-neutral-500">{t(lang, it.days === 7 ? "days7" : "days30")}</p>
                </div>
                <p className="mt-2">
                  <span className="text-2xl font-bold tabular-nums">{it.pi ?? "—"}</span> <span className="text-sm font-semibold">π</span>
                </p>
                <ul className="mt-3 flex-1 space-y-1 text-[13px] text-neutral-600 dark:text-neutral-300">
                  {passFeatures(lang, it.id as Pass, me.allLimits[it.id as Tier]).map((f) => <li key={f}>{f}</li>)}
                </ul>
                <button
                  type="button"
                  disabled={!isPi || lower || busy || !it.pi}
                  onClick={() => void buy(it.id)}
                  className="mt-4 min-h-10 rounded-full bg-black px-4 text-sm font-bold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white dark:text-black"
                >
                  {busy ? t(lang, state?.phase === "quote" ? "payPreparing" : "payConfirmInWallet") : it.id === tier ? t(lang, "extendPlan") : t(lang, "buyWithPi")}
                </button>
              </div>
            );
          })}
        </div>
        {packs.length > 0 && (
          <div className={`mt-6 ${tier === "free" ? "" : "order-first"}`}>
            <h4 className="text-sm font-bold">{t(lang, "packsTitle")}</h4>
            <p className="mt-1 text-xs leading-5 text-neutral-500">{t(lang, "packsNote")}{tier === "free" && ` ${t(lang, "packsNoPass")}`}</p>
            <ul className="mt-3 divide-y divide-black/10 rounded-2xl border border-black/10 dark:divide-white/10 dark:border-white/10">
              {packs.map((it) => {
                const busy = state?.item === it.id && (state.phase === "quote" || state.phase === "paying");
                // Pictures are part of the passes: extra ones are no use without one.
                const needsPass = it.id === "images" && tier === "free";
                return (
                  <li key={it.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold">{label(it.id)}</p>
                      <p className="text-xs text-neutral-500">
                        {needsPass ? t(lang, "packImagesPass") : it.messages && it.pi ? t(lang, "packPer").replace("{p}", (it.pi / it.messages).toFixed(2)) : t(lang, "days30")}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!isPi || busy || !it.pi || needsPass}
                      aria-label={`${t(lang, "buyWithPi")}: ${label(it.id)}`}
                      onClick={() => void buy(it.id)}
                      className="min-h-11 min-w-24 rounded-full bg-black px-4 text-sm font-bold text-white transition hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white dark:text-black"
                    >
                      {busy ? t(lang, state?.phase === "quote" ? "payPreparing" : "payConfirmInWallet") : <span dir="ltr" className="tabular-nums">{it.pi ?? "—"} π</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      {state?.phase === "done" && (
        <p role="status" className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-green-700 dark:text-green-400">
          <Icon name="check" className="h-4 w-4" />
          {t(lang, "payDone")}
        </p>
      )}
      {state?.phase === "error" && <p className="mt-3 text-sm text-red-600">{t(lang, state.detail === "lower_than_current" ? "payLower" : state.detail === "payments_paused" ? "payPaused" : "payError")}</p>}
      {state?.phase === "cancelled" && <p className="mt-3 text-sm text-neutral-500">{t(lang, "payCancelled")}</p>}

      <p className="mt-4 text-xs leading-6 text-neutral-500">
        {isPi ? t(lang, "priceNote") : t(lang, "buyNeedsPiBrowser")}
      </p>

      {me.payments.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold">{t(lang, "payHistory")}</summary>
          <ul className="mt-2 space-y-1 text-xs text-neutral-600 dark:text-neutral-400">
            {me.payments.map((p, i) => (
              <li key={i} className="flex justify-between gap-2">
                <span>{label(p.item as Item)} · {date(p.created_at)}</span>
                <span dir="ltr" className="tabular-nums">
                  {Number(p.amount_pi)} π · {p.status}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
