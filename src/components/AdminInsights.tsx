"use client";

import { useCallback, useEffect, useState } from "react";
import { piAuthHeader } from "@/lib/client/pi";
import { biggestDrop, eventName, FUNNEL, groupOf, type EventGroup, type InsightEvent, type Insights } from "@/lib/events";
import type { UserFilter } from "@/lib/adminUsers";
import type { UILang } from "@/lib/i18n";

const L = {
  en: {
    title: "How people use Zamil",
    d7: "7 days",
    d30: "30 days",
    me: "Count my account",
    note: "Counts only, never what anyone wrote. Kept 90 days.",
    since: "Screens and limits are counted since {d}.",
    empty: "No other users in this period yet. Turn on “Count my account” to see your own.",
    path: "From sign-in to paying",
    pathHint: "People who joined in this period, and how far each step was reached.",
    drop: "biggest drop",
    conv: "Free to paid",
    rate: "of everyone paid",
    payers: "paid at least once",
    renewed: "bought again",
    lapsed: "didn't renew",
    speed: "days until paying (typical)",
    back: "came back another day",
    active: "active people",
    before: "before",
    features: "Features used",
    people: "People",
    times: "Times",
    stops: "Where people stop",
    stopsHint: "“Paid after” = bought within 7 days of reaching it.",
    paidAfter: "Paid after",
    errors: "Errors people saw",
    welcome: "Welcome screen: what people came for",
    places: "Screens and devices",
    none: "Nothing yet.",
    error: "Couldn't load these numbers.",
  },
  ar: {
    title: "الناس بتستخدم زميل إزاي",
    d7: "7 أيام",
    d30: "30 يوم",
    me: "احسب حسابي",
    note: "أعداد فقط، من غير أي كلام كتبه حد. بتتمسح بعد 90 يوم.",
    since: "الصفحات والحدود بتتحسب من {d}.",
    empty: "لسه مفيش مستخدمين غيرك في الفترة دي. شغّل «احسب حسابي» عشان تشوف أرقامك.",
    path: "من الدخول لحد الدفع",
    pathHint: "اللي انضموا في الفترة دي، وكام واحد وصل لكل خطوة.",
    drop: "أكبر نزول",
    conv: "من مجاني لمدفوع",
    rate: "من الكل دفعوا",
    payers: "دفعوا مرة على الأقل",
    renewed: "اشتروا تاني",
    lapsed: "ماجددوش",
    speed: "يوم لحد الدفع (المعتاد)",
    back: "رجعوا في يوم تاني",
    active: "ناس نشطة",
    before: "قبلها",
    features: "الميزات المستخدمة",
    people: "ناس",
    times: "مرات",
    stops: "الناس بتقف فين",
    stopsHint: "«دفعوا بعدها» = اشتروا خلال 7 أيام من ما وصلوا للحد.",
    paidAfter: "دفعوا بعدها",
    errors: "أخطاء ظهرت للناس",
    welcome: "شاشة الترحيب: الناس جاية ليه",
    places: "الصفحات والأجهزة",
    none: "لسه مفيش.",
    error: "مقدرتش أجيب الأرقام دي.",
  },
} as const;

const box = "rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-neutral-950";
const hint = "text-xs text-neutral-500 dark:text-neutral-400";

/** Which features are used, where people stop, and how many go from free to paid. */
/** The people behind each step, as a list on the People tab. */
const PEOPLE: Partial<Record<keyof Insights["funnel"], [filter: UserFilter, en: string, ar: string]>> = {
  chat: ["silent", "who never wrote", "من لم يكتب شيئًا"],
  trial_done: ["trial_done", "see them", "اعرضهم"],
  plans: ["saw_plans", "who didn't buy", "من لم يشترِ"],
  checkout: ["stalled", "who didn't finish", "من لم يكمل"],
  paid: ["paid", "see them", "اعرضهم"],
};

export function AdminInsights({ lang, onList }: { lang: UILang; onList: (f: UserFilter) => void }) {
  const s = L[lang];
  const [days, setDays] = useState<7 | 30>(30);
  const [me, setMe] = useState(false);
  const [d, setD] = useState<Insights | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/insights", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify({ days, me }) });
      if (!res.ok) throw new Error();
      setD((await res.json()) as Insights);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [days, me]);
  useEffect(() => {
    // First load, and again when the period changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const of = (g: EventGroup[]) => d?.events.filter((e) => g.includes(groupOf(e.event))) ?? [];
  const worst = d ? biggestDrop(d.funnel) : null;
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
  const rows = (list: InsightEvent[], total: number, paid = false) =>
    list.length === 0 ? (
      <p className={`mt-3 ${hint}`}>{s.none}</p>
    ) : (
      <ul className="mt-3 space-y-2.5">
        <li className={`flex gap-3 ${hint}`}>
          <span className="flex-1" />
          <span className="w-12 text-end">{s.people}</span>
          <span className="w-14 text-end">{paid ? s.paidAfter : s.times}</span>
        </li>
        {list.map((e) => (
          <li key={e.event}>
            <div className="flex items-baseline gap-3 text-sm">
              <span className="min-w-0 flex-1">{eventName(e.event, lang)}</span>
              <span className="w-12 text-end font-semibold tabular-nums">{e.users}</span>
              <span className="w-14 text-end tabular-nums text-neutral-500 dark:text-neutral-400">{paid ? (e.event.startsWith("stop_") ? e.paid_after : "—") : e.n}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-900">
              <div className="h-full rounded-full bg-black dark:bg-white" style={{ width: `${Math.min(100, (e.users / Math.max(1, total)) * 100)}%` }} />
            </div>
          </li>
        ))}
      </ul>
    );

  return (
    <section className="mt-6" aria-label={s.title}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="me-auto text-lg font-bold">{s.title}</h2>
        {([7, 30] as const).map((n) => (
          <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)} className={`min-h-9 rounded-full border px-3.5 text-xs font-semibold ${days === n ? "border-transparent bg-black text-white dark:bg-white dark:text-black" : "border-black/15 dark:border-white/20"}`}>
            {n === 7 ? s.d7 : s.d30}
          </button>
        ))}
        <label className="flex min-h-9 items-center gap-1.5 text-xs font-semibold">
          <input type="checkbox" checked={me} onChange={(e) => setMe(e.target.checked)} className="h-4 w-4 accent-black dark:accent-white" />
          {s.me}
        </label>
      </div>
      <p className={`mt-1 ${hint}`}>
        {s.note} {d?.since && s.since.replace("{d}", d.since)}
      </p>
      {failed && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{s.error}</p>}
      {!d && !failed && <p className="mt-3 text-sm text-neutral-500">…</p>}
      {d && d.active === 0 && d.funnel.signup === 0 && <p className={`${box} mt-3 text-sm`}>{s.empty}</p>}
      {d && (d.active > 0 || d.funnel.signup > 0) && (
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div className={box}>
            <h3 className="text-sm font-bold">{s.path}</h3>
            <p className={`mt-0.5 ${hint}`}>{s.pathHint}</p>
            <ol className="mt-3 space-y-2.5">
              {FUNNEL.map((f) => (
                <li key={f.key}>
                  <div className="flex items-baseline gap-2 text-sm">
                    <span className="min-w-0 flex-1">
                      {f[lang]}
                      {worst === f.key && <span className="ms-2 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800 dark:bg-red-950 dark:text-red-300">{s.drop}</span>}
                      {PEOPLE[f.key] && <button type="button" onClick={() => onList(PEOPLE[f.key]![0])} className="ms-2 min-h-8 text-xs underline underline-offset-4">{PEOPLE[f.key]![lang === "ar" ? 2 : 1]}</button>}
                    </span>
                    <span className="font-semibold tabular-nums">{d.funnel[f.key]}</span>
                    <span className="w-10 text-end tabular-nums text-neutral-500 dark:text-neutral-400">{pct(d.funnel[f.key], d.funnel.signup)}</span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-900">
                    <div className="h-full rounded-full bg-black dark:bg-white" style={{ width: `${(d.funnel[f.key] / Math.max(1, d.funnel.signup)) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className={box}>
            <h3 className="text-sm font-bold">{s.conv}</h3>
            <p className="mt-2">
              <span dir="ltr" className="text-3xl font-bold tabular-nums">{pct(d.conversion.payers, d.conversion.users)}</span> <span className="text-sm">{s.rate}</span>
            </p>
            <dl className="mt-3 space-y-1.5 text-sm">
              {(
                [
                  [s.payers, `${d.conversion.payers} / ${d.conversion.users}`],
                  [s.renewed, d.conversion.renewed],
                  [s.lapsed, d.conversion.lapsed],
                  [s.speed, d.conversion.days_to_pay ?? "—"],
                  [s.back, `${d.returned.n} / ${d.returned.of}`],
                  [`${s.active} (${s.before}: ${d.active_prev})`, d.active],
                ] as [string, string | number][]
              ).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt>{k}</dt>
                  <dd dir="ltr" className="font-semibold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className={box}>
            <h3 className="text-sm font-bold">{s.features}</h3>
            {rows(of(["feature"]), d.active)}
          </div>
          <div className="space-y-3">
            <div className={box}>
              <h3 className="text-sm font-bold">{s.stops}</h3>
              <p className={`mt-0.5 ${hint}`}>{s.stopsHint}</p>
              {rows(of(["stop"]), d.active, true)}
            </div>
            {of(["welcome"]).length > 0 && (
              <div className={box}>
                <h3 className="text-sm font-bold">{s.welcome}</h3>
                {rows(of(["welcome"]), d.active)}
              </div>
            )}
            {of(["error"]).length > 0 && (
              <div className={box}>
                <h3 className="text-sm font-bold">{s.errors}</h3>
                {rows(of(["error"]), d.active)}
              </div>
            )}
            <div className={box}>
              <h3 className="text-sm font-bold">{s.places}</h3>
              {rows(of(["device", "place"]), d.active)}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
