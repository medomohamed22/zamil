"use client";

import { useEffect, useState } from "react";
import { planProfit, unitCosts, type CalcData, type PlanDraft } from "@/lib/adminTools";
import { itemLabel, money } from "@/lib/adminUsers";
import type { UILang } from "@/lib/i18n";
import { tool } from "./AdminActions";

const L = {
  en: {
    title: "Pass calculator", hint: "Try prices and daily limits before changing them. Nothing here changes the site.", price: "Price ($)", message: "Messages a day", image: "Pictures a day", search: "Searches a day",
    share: "How much of the limits people use", full: "Everything, every day", usual: "At {n}%", cost: "Cost", profit: "Profit", reset: "Back to today's", good: "Safe", tight: "Tight", bad: "Loses money", error: "Couldn't load. Try again.",
    units: "One message costs {m}, a picture {i}, a search {s}. Measured on the last 30 days ({n} messages).", note: "Not included: Vercel and Supabase fees, connected-app actions, and changes in the Pi price after a sale.",
  },
  ar: {
    title: "حاسبة الباقات", hint: "جرّب الأسعار والحدود قبل تغييرها. لا شيء هنا يغيّر الموقع.", price: "السعر ($)", message: "رسائل يوميًا", image: "صور يوميًا", search: "بحث يوميًا",
    share: "كم يستخدم الناس من الحدود", full: "كل شيء، كل يوم", usual: "عند {n}%", cost: "التكلفة", profit: "الربح", reset: "رجوع إلى الحالي", good: "آمن", tight: "ضيق", bad: "خسارة", error: "تعذّر التحميل. حاول مرة أخرى.",
    units: "الرسالة تكلف {m}، والصورة {i}، والبحث {s}. القياس على آخر 30 يومًا ({n} رسالة).", note: "لا تشمل: اشتراكات Vercel وSupabase، وعمليات التطبيقات المتصلة، وتغيّر سعر Pi بعد البيع.",
  },
} as const;
type Plan = PlanDraft & { id: string };
const box = "rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-neutral-950";
const small = "text-xs text-neutral-500 dark:text-neutral-400";
const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toFixed(2)}`;

/** What a pass earns with other prices and limits. */
export function AdminCalc({ lang }: { lang: UILang }) {
  const s = L[lang];
  const [d, setD] = useState<{ data: CalcData; image: number; plans: Plan[] } | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [share, setShare] = useState(40);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    tool<{ data: CalcData; image: number; plans: Plan[] }>({ op: "calc" }).then((r) => {
      if (!alive) return;
      setD(r);
      setPlans(r.plans);
    }, () => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);
  if (!d) return <p className={`mt-6 text-sm ${failed ? "text-red-600" : "text-neutral-500"}`}>{failed ? s.error : "…"}</p>;
  const u = unitCosts(d.data, d.image);
  const set = (id: string, k: keyof PlanDraft, v: string) => setPlans((all) => all.map((p) => (p.id === id ? { ...p, [k]: Math.min(Math.max(Number(v) || 0, 0), 10_000) } : p)));
  return (
    <section className="mt-4">
      <div className={box}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="me-auto text-base font-bold">{s.title}</h2>
          <button type="button" onClick={() => setPlans(d.plans)} className="min-h-9 rounded-full border border-black/15 px-3.5 text-xs font-semibold dark:border-white/20">{s.reset}</button>
        </div>
        <p className={`mt-1 ${small}`}>{s.hint}</p>
        <label className="mt-4 block text-sm font-semibold">
          {s.share}: <bdi dir="ltr" className="tabular-nums">{share}%</bdi>
          <input type="range" min={5} max={100} step={5} value={share} onChange={(e) => setShare(Number(e.target.value))} className="mt-2 block h-8 w-full accent-black dark:accent-white" />
        </label>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        {plans.map((p) => {
          const full = planProfit(p, u, 1);
          const usual = planProfit(p, u, share / 100);
          const mark = full.margin >= 0.2 ? s.good : full.margin >= 0 ? s.tight : s.bad;
          return (
            <div key={p.id} className={box}>
              <h3 className="flex items-center justify-between font-bold">{itemLabel(p.id, lang)}<span className={`rounded-full px-2.5 py-0.5 text-[11px] ${full.margin >= 0.2 ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" : full.margin >= 0 ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" : "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"}`}>{mark}</span></h3>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {(["usd", "message", "image", "search"] as const).map((k) => (
                  <label key={k} className={small}>{k === "usd" ? s.price : s[k]}
                    <input type="number" inputMode="decimal" dir="ltr" min={0} step={k === "usd" ? 0.5 : 1} value={p[k]} onChange={(e) => set(p.id, k, e.target.value)} className="mt-1 min-h-10 w-full rounded-xl border border-black/15 bg-transparent px-3 text-base font-semibold tabular-nums text-neutral-900 dark:border-white/20 dark:text-neutral-100" />
                  </label>
                ))}
              </div>
              <table className="mt-3 w-full text-sm">
                <thead><tr className={small}><th /><th className="py-1 text-end font-semibold">{s.cost}</th><th className="py-1 text-end font-semibold">{s.profit}</th></tr></thead>
                <tbody>
                  {([[s.full, full], [s.usual.replace("{n}", String(share)), usual]] as const).map(([name, x]) => (
                    <tr key={name} className="border-t border-black/5 dark:border-white/10">
                      <td className="py-1.5">{name}</td>
                      <td dir="ltr" className="py-1.5 text-end tabular-nums rtl:text-left">{usd(x.cost)}</td>
                      <td dir="ltr" className={`py-1.5 text-end font-bold tabular-nums rtl:text-left ${x.profit < 0 ? "text-red-600 dark:text-red-400" : ""}`}>{usd(x.profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
      <p className={`mt-3 leading-5 ${small}`}>{s.units.replace("{m}", `\u2066${money(u.message)}\u2069`).replace("{i}", `\u2066${money(u.image)}\u2069`).replace("{s}", `\u2066${money(u.search)}\u2069`).replace("{n}", String(d.data.messages))} {s.note}</p>
    </section>
  );
}
