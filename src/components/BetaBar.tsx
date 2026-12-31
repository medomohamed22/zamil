"use client";

import { useEffect, useState } from "react";
import { PASSWORD_MIN, type BetaMe } from "@/lib/beta";
import { fetchMe } from "@/lib/client/me";
import { betaSignIn } from "@/lib/client/pi";
import type { UILang } from "@/lib/i18n";

const KEY = "zamil-beta-model";
/** The model this device chose; the server checks it is allowed. */
export function chosenModel(): string | undefined {
  try {
    return localStorage.getItem(KEY) ?? undefined;
  } catch {
    return undefined;
  }
}
const usd = (micros: number) => `$${(Math.max(0, micros) / 1e6).toFixed(2)}`;

export const BETA_STOP: Record<UILang, Record<string, string>> = {
  en: { limit: "Your test budget is used up. Thank you! Ask for more if you'd like to go on.", daily: "The test has reached today's limit for everyone. Come back tomorrow.", total: "The test has reached its full budget. Thank you for helping!", disabled: "This account is stopped.", expired: "Your test period is over. Thank you!", none: "This account is no longer active.", model: "This model isn't available right now. Choose another one, or try again soon." },
  ar: { limit: "انتهى رصيد اختبارك. شكرًا لك! اطلب المزيد إذا أردت المتابعة.", daily: "وصل الاختبار إلى حد اليوم لكل المشاركين. عُد غدًا.", total: "انتهت ميزانية الاختبار بالكامل. شكرًا على مساعدتك!", disabled: "هذا الحساب متوقف.", expired: "انتهت مدة اختبارك. شكرًا لك!", none: "هذا الحساب لم يعد نشطًا.", model: "هذا النموذج غير متاح الآن. اختر نموذجًا آخر، أو حاول بعد قليل." },
};

function useBeta(authHeader: () => Promise<Record<string, string>>, refreshKey: number): BetaMe | null {
  const [me, setMe] = useState<BetaMe | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const d = await fetchMe<{ beta?: BetaMe }>(await authHeader(), { force: refreshKey > 0 }).catch(() => null);
      if (alive && d?.beta) setMe(d.beta);
    })();
    return () => {
      alive = false;
    };
  }, [authHeader, refreshKey]);
  return me;
}

/** In the header: which model answers, and what is left to spend. */
export function BetaBar({ lang, authHeader, refreshKey, onOpen, memory }: { lang: UILang; authHeader: () => Promise<Record<string, string>>; refreshKey: number; onOpen: () => void; memory?: React.ReactNode }) {
  const me = useBeta(authHeader, refreshKey);
  const [model, setModel] = useState(chosenModel);
  if (!me) return null;
  const ar = lang === "ar";
  const now = me.models.some((m) => m.key === model) ? model : me.models[0]?.key;
  const left = me.limit - me.spent;
  return (
    <>
      {memory}
      {me.models.length > 1 && (
        <select
          aria-label={ar ? "النموذج" : "Model"}
          value={now}
          onChange={(e) => {
            setModel(e.target.value);
            try {
              localStorage.setItem(KEY, e.target.value);
            } catch {
              // Private mode: the first model is used.
            }
          }}
          className="h-10 max-w-32 shrink rounded-full border border-black/15 bg-transparent px-2.5 text-xs font-semibold sm:max-w-none dark:border-white/20 dark:bg-black"
        >
          {me.models.map((m) => <option key={m.key} value={m.key}>{m.name.length === 1 ? (ar ? `النموذج ${m.name}` : `Model ${m.name}`) : m.name}</option>)}
        </select>
      )}
      <button type="button" onClick={onOpen} aria-label={`${ar ? "المتبقي من رصيد الاختبار" : "Test budget left"}: ${usd(left)}`} className="flex h-10 shrink-0 items-center rounded-full px-2 text-xs font-bold tabular-nums hover:bg-neutral-100 dark:hover:bg-neutral-900">
        <span dir="ltr" className={left < me.limit * 0.1 ? "text-red-600 dark:text-red-400" : ""}>{usd(left)}</span>
      </button>
    </>
  );
}

const C = {
  en: { title: "Your test account", left: "{a} left of {b}", change: "Change password", old: "Current password", next: `New password (${PASSWORD_MIN} characters or more)`, save: "Save", saved: "Saved. Other devices have been signed out.", error: "That didn't work. Check the current password, and choose a new one that is long enough and without your username." },
  ar: { title: "حساب الاختبار", left: "المتبقي {a} من {b}", change: "تغيير كلمة المرور", old: "كلمة المرور الحالية", next: `كلمة المرور الجديدة (${PASSWORD_MIN} أحرف أو أكثر)`, save: "حفظ", saved: "تم الحفظ، وتم تسجيل الخروج من الأجهزة الأخرى.", error: "لم تنجح العملية. تأكد من كلمة المرور الحالية، واختر كلمة جديدة طويلة بما يكفي وبدون اسم المستخدم." },
} as const;

/** Settings: what is left, and the password. */
export function BetaCard({ lang, login, authHeader }: { lang: UILang; login: string; authHeader: () => Promise<Record<string, string>> }) {
  const s = C[lang];
  const me = useBeta(authHeader, 0);
  const [old, setOld] = useState("");
  const [next, setNext] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "saved" | "error">("idle");
  const save = async () => {
    setState("busy");
    try {
      await betaSignIn(login, old, next);
      setOld("");
      setNext("");
      setState("saved");
    } catch {
      setState("error");
    }
  };
  const input = "mt-1 min-h-11 w-full rounded-xl border border-black/20 bg-transparent px-3 text-base dark:border-white/25";
  const used = me ? Math.min(100, (me.spent / Math.max(1, me.limit)) * 100) : 0;
  return (
    <section className="mt-5 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-black sm:p-5">
      <h3 className="text-base font-bold">{s.title} · <bdi dir="ltr">{login}</bdi></h3>
      {me && (
        <>
          <p className="mt-2 text-sm">{s.left.replace("{a}", `\u2066${usd(me.limit - me.spent)}\u2069`).replace("{b}", `\u2066${usd(me.limit)}\u2069`)}</p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-900"><div className={`h-full rounded-full ${used >= 90 ? "bg-red-600" : "bg-black dark:bg-white"}`} style={{ width: `${used}%` }} /></div>
          {me.stop && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{BETA_STOP[lang][me.stop]}</p>}
        </>
      )}
      <details className="mt-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold underline underline-offset-4">{s.change}</summary>
        <form className="max-w-sm" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input type="text" name="username" autoComplete="username" value={login} readOnly hidden />
          <label className="mt-2 block text-xs font-semibold">{s.old}<input dir="ltr" type="password" autoComplete="current-password" required value={old} onChange={(e) => setOld(e.target.value)} className={input} /></label>
          <label className="mt-3 block text-xs font-semibold">{s.next}<input dir="ltr" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} value={next} onChange={(e) => setNext(e.target.value)} className={input} /></label>
          <button type="submit" disabled={state === "busy"} className="mt-3 min-h-11 rounded-full bg-black px-6 text-sm font-bold text-white disabled:opacity-50 dark:bg-white dark:text-black">{s.save}</button>
        </form>
      </details>
      {(state === "saved" || state === "error") && <p role="status" className={`mt-2 text-sm ${state === "error" ? "text-red-600 dark:text-red-400" : ""}`}>{s[state]}</p>}
    </section>
  );
}
