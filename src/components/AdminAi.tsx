"use client";

import { useCallback, useEffect, useState } from "react";
import type { UILang } from "@/lib/i18n";
import { piAuthHeader } from "@/lib/client/pi";
import { engineLabel } from "@/lib/ai/models";

interface Config {
  mode: "meta" | "admin" | "percent" | "all";
  percent: number;
  dailyUsd: number;
  search: "meta" | "claude";
}
interface Row {
  day: string;
  kind: string;
  micros: number;
  calls: number;
  users: number;
}
interface EvalRow {
  task: string;
  model: string;
  pass: boolean;
  ms: number;
  micros: number;
  text: string;
  tools: string[];
}
interface Data {
  config: Config;
  claudeReady: boolean;
  claudeEnded: boolean;
  claudeEnds: number | null;
  spend: Row[];
  plan: { task: string; model: string }[];
  estimateUsd: number;
}

/** The scores of the last measurement on this device, to see what a change did. */
const LAST_KEY = "zamil-eval-last";

const L = {
  en: {
    title: "AI models",
    who: "Who uses Claude",
    meta: "Nobody (Meta)",
    admin: "Only me",
    percent: "Some users",
    all: "Everyone",
    cap: "Daily spending cap ($)",
    save: "Save",
    noKey: "ANTHROPIC_API_KEY is missing in Vercel, so everyone is on Meta.",
    until: "Claude is used until {d}. After that everything moves to Muse by itself: Ember, and Spark for hard work.",
    ended: "The Claude period ended on {d}. Everyone is on Muse: Ember, and Spark for hard work.",
    test: "Test the models",
    measure: "Measure the models",
    measureNote: "Runs {n} short tasks and spends about ${usd} of API credit.",
    running: "Running {i} / {n}…",
    spend: "Spending",
    today: "Today",
    week: "Last 7 days",
    model: "Model",
    passed: "Passed",
    avg: "Avg. cost",
    speed: "Avg. time",
    failed: "Failed tasks",
    before: "before:",
    empty: "No spending recorded yet.",
    error: "That didn't work. Try again.",
    capNote: "Past the cap, everyone gets the cheapest model until midnight (Cairo).",
  },
  ar: {
    title: "نماذج الذكاء الاصطناعي",
    who: "مين يستخدم Claude",
    meta: "ولا حد (Meta)",
    admin: "أنا بس",
    percent: "جزء من المستخدمين",
    all: "الكل",
    cap: "أقصى صرف في اليوم ($)",
    save: "حفظ",
    noKey: "المفتاح ANTHROPIC_API_KEY مش موجود في Vercel، فالكل على Meta.",
    until: "Claude شغال لحد {d}. بعدها كل حاجة بتتحول لوحدها على Muse: Ember للعادي وSpark للصعب.",
    ended: "فترة Claude خلصت يوم {d}. الكل على Muse: Ember للعادي وSpark للصعب.",
    test: "اختبار النماذج",
    measure: "قياس النماذج",
    measureNote: "بيشغّل {n} مهمة قصيرة ويصرف حوالي ${usd} من رصيد الـ API.",
    running: "شغال {i} / {n}…",
    spend: "المصروف",
    today: "النهارده",
    week: "آخر 7 أيام",
    model: "النموذج",
    passed: "نجح",
    avg: "متوسط التكلفة",
    speed: "متوسط الوقت",
    failed: "المهام اللي فشلت",
    before: "قبل كده:",
    empty: "لسه مفيش مصروف متسجل.",
    error: "محصلش. جرّب تاني.",
    capNote: "بعد الحد ده الكل بياخد أرخص نموذج لحد نص الليل بتوقيت القاهرة.",
  },
} as const;

const usd = (micros: number) => {
  const n = micros / 1_000_000;
  return `$${n < 0.01 ? n.toFixed(5) : n < 1 ? n.toFixed(3) : n.toFixed(2)}`;
};
const kindName = (k: string) => {
  const [a, b] = k.split(":");
  return b ? `${a} · ${engineLabel(b) || b}` : a;
};

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/admin/ai", { method: "POST", headers: { ...piAuthHeader(), "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(d.error ?? "failed");
  return d;
}

/** Admin → AI models: who gets Claude, the daily cap, the spending ledger and the measurement. */
export function AdminAi({ lang }: { lang: UILang }) {
  const s = L[lang];
  const [data, setData] = useState<Data | null>(null);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tests, setTests] = useState<{ model: string; ok: boolean; ms: number; error?: string }[] | null>(null);
  const [rows, setRows] = useState<EvalRow[]>([]);
  const [before, setBefore] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<[number, number] | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await call<Data>({ action: "get" });
      setData(d);
      setCfg(d.config);
    } catch {
      setError("load");
    }
  }, []);
  useEffect(() => {
    // First load of the settings and the ledger.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "failed");
    } finally {
      setBusy(false);
    }
  };

  const measure = () =>
    act(async () => {
      const plan = data?.plan ?? [];
      const out: EvalRow[] = [];
      setRows([]);
      for (let i = 0; i < plan.length; i++) {
        setProgress([i + 1, plan.length]);
        try {
          out.push((await call<{ result: EvalRow }>({ action: "eval", ...plan[i] })).result);
        } catch (e) {
          out.push({ ...plan[i], pass: false, ms: 0, micros: 0, tools: [], text: e instanceof Error ? e.message : "" });
        }
        setRows([...out]);
      }
      setProgress(null);
      const score = Object.fromEntries(
        [...new Set(out.map((r) => r.model))].flatMap((m) =>
          [false, true].map((hard) => {
            const r = out.filter((x) => x.model === m && x.task.startsWith("h-") === hard);
            return [`${m}${hard}`, `${r.filter((x) => x.pass).length} / ${r.length}`];
          }),
        ),
      );
      try {
        setBefore(JSON.parse(localStorage.getItem(LAST_KEY) ?? "{}") as Record<string, string>);
        localStorage.setItem(LAST_KEY, JSON.stringify(score));
      } catch {
        // No storage: only this run is shown.
      }
      await load();
    });

  if (!data || !cfg) return error ? <p className="mt-3 text-sm text-red-600">{s.error}</p> : null;
  const days = [...new Set(data.spend.map((r) => r.day))].sort().reverse();
  const cairoToday = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
  const weekAgo = new Date(Date.parse(cairoToday) - 6 * 86_400_000).toISOString().slice(0, 10);
  const byKind = new Map<string, { today: number; week: number; calls: number }>();
  for (const r of data.spend) {
    if (r.day < weekAgo) continue;
    const x = byKind.get(r.kind) ?? { today: 0, week: 0, calls: 0 };
    byKind.set(r.kind, { today: x.today + (r.day === cairoToday ? r.micros : 0), week: x.week + r.micros, calls: x.calls + r.calls });
  }
  const kinds = [...byKind].sort((a, b) => b[1].week - a[1].week);
  const total = kinds.reduce((n, [, x]) => ({ today: n.today + x.today, week: n.week + x.week }), { today: 0, week: 0 });
  const models = [...new Set(rows.map((r) => r.model))];
  const card = "mt-3 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-neutral-950";
  const btn = "min-h-10 rounded-full px-4 text-sm font-semibold disabled:opacity-40";
  const field = "min-h-10 rounded-xl border border-black/15 bg-transparent px-3 text-sm dark:border-white/20 dark:bg-black";

  return (
    <section className={card}>
      <h2 className="text-sm font-bold">{s.title}</h2>
      {data.claudeEnds !== null && (
        <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
          {(data.claudeEnded ? s.ended : s.until).replace("{d}", new Date(data.claudeEnds - 1).toLocaleDateString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Cairo" }))}
        </p>
      )}
      {!data.claudeReady && !data.claudeEnded && <p className="mt-2 text-sm text-red-600">{s.noKey}</p>}
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-semibold">
          {s.who}
          <select className={field} value={cfg.mode} onChange={(e) => setCfg({ ...cfg, mode: e.target.value as Config["mode"] })}>
            {(["meta", "admin", "percent", "all"] as const).map((m) => (
              <option key={m} value={m}>
                {s[m]}
              </option>
            ))}
          </select>
        </label>
        {cfg.mode === "percent" && (
          <label className="flex flex-col gap-1 text-xs font-semibold">
            %
            <input className={`${field} w-20`} type="number" min={0} max={100} value={cfg.percent} onChange={(e) => setCfg({ ...cfg, percent: Number(e.target.value) })} />
          </label>
        )}
        <label className="flex flex-col gap-1 text-xs font-semibold">
          {s.cap}
          <input className={`${field} w-28`} type="number" min={0.1} step={0.5} value={cfg.dailyUsd} onChange={(e) => setCfg({ ...cfg, dailyUsd: Number(e.target.value) })} />
        </label>
        <button type="button" disabled={busy} className={`${btn} bg-black text-white dark:bg-white dark:text-black`} onClick={() => void act(async () => setCfg((await call<{ config: Config }>({ action: "set", config: cfg })).config))}>
          {s.save}
        </button>
        <button type="button" disabled={busy} className={`${btn} border border-black/15 dark:border-white/20`} onClick={() => void act(async () => setTests((await call<{ results: NonNullable<typeof tests> }>({ action: "test" })).results))}>
          {s.test}
        </button>
      </div>
      <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">{s.capNote}</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{s.error} <span dir="ltr">{error}</span></p>}
      {tests && (
        <ul dir="ltr" className="mt-3 space-y-1 text-start text-sm">
          {tests.map((x) => (
            <li key={x.model}>
              {x.ok ? "✓" : "✕"} {engineLabel(x.model)} · {(x.ms / 1000).toFixed(1)}s {x.error && <span className="text-red-600">{x.error}</span>}
            </li>
          ))}
        </ul>
      )}

      <h3 className="mt-5 text-sm font-bold">{s.spend}</h3>
      {days.length === 0 ? (
        <p className="mt-1 text-sm text-neutral-500">{s.empty}</p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-[13px] sm:text-sm">
            <thead>
              <tr className="text-xs text-neutral-500 dark:text-neutral-400">
                <th className="px-1 py-1 sm:px-2 text-start" />
                <th className="px-1 py-1 sm:px-2 text-start font-semibold">{s.today}</th>
                <th className="px-1 py-1 sm:px-2 text-start font-semibold">{s.week}</th>
                <th className="px-1 py-1 sm:px-2 text-start font-semibold">#</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              <tr className="font-bold">
                <td className="px-1 py-1 sm:px-2">Σ</td>
                <td className="px-1 py-1 sm:px-2"><span dir="ltr">{usd(total.today)}</span></td>
                <td className="px-1 py-1 sm:px-2"><span dir="ltr">{usd(total.week)}</span></td>
                <td />
              </tr>
              {kinds.map(([k, x]) => (
                <tr key={k} className="border-t border-black/5 dark:border-white/10">
                  <td className="py-1 pe-1 [overflow-wrap:anywhere]"><bdi dir="ltr">{kindName(k)}</bdi></td>
                  <td className="px-1 py-1 sm:px-2"><span dir="ltr">{usd(x.today)}</span></td>
                  <td className="px-1 py-1 sm:px-2"><span dir="ltr">{usd(x.week)}</span></td>
                  <td className="px-1 py-1 sm:px-2">{x.calls}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !data.claudeReady} className={`${btn} border border-black/15 dark:border-white/20`} onClick={() => void measure()}>
          {progress ? s.running.replace("{i}", String(progress[0])).replace("{n}", String(progress[1])) : s.measure}
        </button>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">{s.measureNote.replace("{n}", String(data.plan.length)).replace("{usd}", String(data.estimateUsd))}</p>
      </div>
      {rows.length > 0 && (
        <>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-[13px] sm:text-sm">
              <thead>
                <tr className="text-xs text-neutral-500 dark:text-neutral-400">
                  {[s.model, s.passed, s.avg, s.speed].map((h) => (
                    <th key={h} className="px-1 py-1 sm:px-2 text-start font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {models.flatMap((m) =>
                  [false, true].map((hard) => {
                    const r = rows.filter((x) => x.model === m && x.task.startsWith("h-") === hard);
                    if (!r.length) return null;
                    const avg = (f: (x: EvalRow) => number) => r.reduce((n, x) => n + f(x), 0) / r.length;
                    return (
                      <tr key={`${m}${hard}`} className="border-t border-black/5 dark:border-white/10">
                        <td className="py-1 pe-1 [overflow-wrap:anywhere]"><span dir="ltr">{engineLabel(m)}{hard ? " · hard" : ""}</span></td>
                        <td className="whitespace-nowrap px-1 py-1 sm:px-2"><span dir="ltr">{r.filter((x) => x.pass).length} / {r.length}</span>{!progress && before[`${m}${hard}`] && <span className="ms-1 text-xs text-neutral-500">({s.before} <span dir="ltr">{before[`${m}${hard}`]}</span>)</span>}</td>
                        <td className="px-1 py-1 sm:px-2"><span dir="ltr">{usd(avg((x) => x.micros))}</span></td>
                        <td className="px-1 py-1 sm:px-2"><span dir="ltr">{(avg((x) => x.ms) / 1000).toFixed(1)}s</span></td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer font-semibold">{s.failed} ({rows.filter((r) => !r.pass).length})</summary>
            <ul className="mt-2 space-y-2">
              {rows.filter((r) => !r.pass).map((r) => (
                <li key={`${r.task}${r.model}`}>
                  <p dir="ltr" className="text-start font-semibold">{r.task} · {engineLabel(r.model)} {r.tools.length ? `→ ${r.tools.join(", ")}` : ""}</p>
                  <p dir="auto" className="whitespace-pre-wrap text-neutral-600 dark:text-neutral-400">{r.text}</p>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}
