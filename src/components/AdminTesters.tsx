"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BETA_EFFORTS, BETA_MODELS, BETA_MODEL_KEYS, isBetaEffort, isBetaModel, LOGIN_RULE, type BetaAccount, type BetaEfforts, type BetaModel } from "@/lib/beta";
import { piAuthHeader } from "@/lib/client/pi";
import type { UILang } from "@/lib/i18n";

interface Data {
  caps: { daily: number; total: number };
  spent: { today: number; total: number };
  accounts: BetaAccount[];
  log: { at: string; action: string; detail: { login?: string; daily?: number; total?: number } }[];
  claude: boolean;
  claudeEnds: number | null;
  claudeEnded: boolean;
  meta: boolean;
}
async function call<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/admin/testers", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify(body) });
  const d = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(d.error ?? "failed");
  return d;
}
const usd = (micros: number) => `$${(micros / 1e6).toFixed(2)}`;

const L = {
  en: {
    caps: "Limit for the whole test", daily: "A day ($)", total: "In all ($)", save: "Save", saved: "Saved", today: "today {a} of {b}", all: "in all {a} of {b}", capNote: "When either is reached, everyone stops until you raise it (or until tomorrow, for the daily one). 0 stops the test now.",
    new: "New tester", create: "Create the account", edit: "Edit", login: "Username", loginHint: "3–30 letters a–z, numbers, dot, dash. No spaces.", limit: "Spending limit ($)", models: "Models this person may use", about: "about {n} messages", effort: "Thinking level", efforts: { auto: "Automatic", low: "Low", medium: "Medium", high: "High", xhigh: "Very high" }, effortNote: "Automatic: low for easy requests, medium for hard ones. Higher levels are slower and cost more, so the money covers fewer messages than shown.", hide: "Hide the names (Model A, Model B)", hideNote: "For a fair opinion. The order differs from person to person.",
    expires: "Stops on (optional)", note: "Your note (only you see it)", cancel: "Cancel", close: "Close", error: "It didn't work. Check the fields and try again.", taken: "That username is taken.", bad_name: "The username isn't valid.", loadError: "Couldn't load. Try again.",
    given: "Give these to the tester", once: "The password is shown only now. They will choose their own at the first sign-in.", copy: "Copy", copied: "Copied", address: "Address", password: "First password",
    people: "Testers", none: "No testers yet. Create the first one.", you: "you", stopped: "Stopped", over: "Used up", ended: "Ended", waiting: "Not signed in yet", last: "Last sign-in {d}", until: "until {d}",
    reset: "New password", resetSure: "Their password stops working now and they are signed out. Go on?", pause: "Stop", pauseSure: "They are signed out within a minute. Go on?", resume: "Allow again", remove: "Delete", removeSure: "Their chats, files and tasks are deleted for good. Go on?", yes: "Yes", no: "No",
    noClaude: "Claude's key is not set for this site: Claude models can't answer yet.", noMeta: "Meta's key is not set for this site: Muse models, pictures and search don't work yet.", ends: "Claude models stop by themselves on {d}, when the credit ends.",
    log: "Changes", did: { beta_created: "Created {l}", beta_changed: "Changed {l}", beta_password: "New password for {l}", beta_removed: "Deleted {l}", beta_caps: "Test limit: {a} a day, {b} in all" },
  },
  ar: {
    caps: "سقف نسخة الاختبار كلها", daily: "في اليوم ($)", total: "الإجمالي ($)", save: "حفظ", saved: "تم الحفظ", today: "اليوم {a} من {b}", all: "الإجمالي {a} من {b}", capNote: "عند الوصول إلى أي منهما يتوقف الجميع حتى ترفعه، أو حتى الغد للسقف اليومي. الرقم 0 يوقف الاختبار الآن.",
    new: "مختبر جديد", create: "إنشاء الحساب", edit: "تعديل", login: "اسم المستخدم", loginHint: "من 3 إلى 30 حرفًا إنجليزيًا أو رقمًا، بدون مسافات.", limit: "حد الصرف ($)", models: "النماذج المسموحة لهذا الشخص", about: "نحو {n} رسالة", effort: "مستوى التفكير", efforts: { auto: "تلقائي", low: "منخفض", medium: "متوسط", high: "عالٍ", xhigh: "عالٍ جدًا" }, effortNote: "تلقائي: منخفض للطلبات السهلة ومتوسط للصعبة. المستويات الأعلى أبطأ وتكلف أكثر، فيكفي الرصيد لرسائل أقل من العدد الظاهر.", hide: "إخفاء الأسماء (النموذج A والنموذج B)", hideNote: "ليكون الرأي محايدًا. الترتيب يختلف من شخص لآخر.",
    expires: "يتوقف في (اختياري)", note: "ملاحظتك (تراها أنت فقط)", cancel: "إلغاء", close: "إغلاق", error: "لم تنجح العملية. راجع البيانات وحاول مرة أخرى.", taken: "اسم المستخدم مستخدم من قبل.", bad_name: "اسم المستخدم غير صالح.", loadError: "تعذّر التحميل. حاول مرة أخرى.",
    given: "سلّم هذه البيانات للمختبر", once: "كلمة المرور تظهر الآن فقط. سيختار كلمته الخاصة عند أول دخول.", copy: "نسخ", copied: "تم النسخ", address: "الرابط", password: "كلمة المرور الأولى",
    people: "المختبرون", none: "لا يوجد مختبرون بعد. أنشئ الأول.", you: "أنت", stopped: "متوقف", over: "انتهى الرصيد", ended: "انتهت المدة", waiting: "لم يدخل بعد", last: "آخر دخول {d}", until: "حتى {d}",
    reset: "كلمة مرور جديدة", resetSure: "ستتوقف كلمته الحالية ويُسجَّل خروجه. هل تتابع؟", pause: "إيقاف", pauseSure: "سيُسجَّل خروجه خلال دقيقة. هل تتابع؟", resume: "السماح مرة أخرى", remove: "حذف", removeSure: "ستُحذف محادثاته وملفاته ومهامه نهائيًا. هل تتابع؟", yes: "نعم", no: "لا",
    noClaude: "مفتاح Claude غير مضاف لهذا الموقع، فنماذج Claude لا تستطيع الرد بعد.", noMeta: "مفتاح Meta غير مضاف لهذا الموقع، فنماذج Muse والصور والبحث لا تعمل بعد.", ends: "نماذج Claude تتوقف وحدها في {d} عند انتهاء الرصيد.",
    log: "التغييرات", did: { beta_created: "إنشاء {l}", beta_changed: "تعديل {l}", beta_password: "كلمة مرور جديدة لـ {l}", beta_removed: "حذف {l}", beta_caps: "سقف الاختبار: {a} في اليوم، {b} إجمالًا" },
  },
} as const;

const box = "rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-neutral-950";
const small = "text-xs leading-5 text-neutral-500 dark:text-neutral-400";
const btn = "min-h-10 rounded-full border border-black/15 px-4 text-xs font-semibold disabled:opacity-40 dark:border-white/20";
const main = "min-h-11 rounded-full bg-black px-5 text-sm font-bold text-white disabled:opacity-40 dark:bg-white dark:text-black";
const input = "mt-1 min-h-11 w-full rounded-xl border border-black/20 bg-transparent px-3 text-base text-neutral-900 dark:border-white/25 dark:text-neutral-100";

type Given = { login: string; password: string };

/** Accounts of the test edition: who may test, with which models, for how much. */
export function AdminTesters({ lang }: { lang: UILang }) {
  const s = L[lang];
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState<BetaAccount | "new" | null>(null);
  const [given, setGiven] = useState<Given | null>(null);
  const load = useCallback(async () => {
    try {
      setD(await call<Data>({ op: "list" }));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    // First load.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  const day = (t: string | number) => new Date(t).toLocaleDateString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo" });
  if (!d) return <p className={`mt-6 text-sm ${failed ? "text-red-600" : "text-neutral-500"}`}>{failed ? s.loadError : "…"}</p>;
  const warn = [!d.meta && s.noMeta, !d.claude && !d.claudeEnded && s.noClaude].filter(Boolean);
  return (
    <div className="mt-4 grid items-start gap-3 lg:grid-cols-[1.7fr_1fr]">
      <section className={box}>
        <div className="flex items-center gap-3">
          <h2 className="me-auto text-base font-bold">{s.people}</h2>
          <button type="button" className={main} onClick={() => setForm("new")}>{s.new}</button>
        </div>
        {warn.map((w) => <p key={String(w)} role="alert" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">{w}</p>)}
        {d.accounts.filter((a) => !a.owner).length === 0 && <p className={`mt-4 ${small}`}>{s.none}</p>}
        <ul className="mt-2 divide-y divide-black/10 dark:divide-white/10">
          {d.accounts.map((a) => <Person key={a.uid} a={a} lang={lang} day={day} onEdit={() => setForm(a)} onChanged={() => void load()} onGiven={setGiven} />)}
        </ul>
      </section>
      <div className="space-y-3">
        <Caps key={`${d.caps.daily}:${d.caps.total}`} d={d} lang={lang} onSaved={() => void load()} />
        {d.claude && d.claudeEnds && <p className={`px-1 ${small}`}>{s.ends.replace("{d}", day(d.claudeEnds))}</p>}
        {d.log.length > 0 && (
          <section className={box}>
            <h2 className="text-sm font-bold">{s.log}</h2>
            <ul className="mt-2 space-y-1.5">
              {d.log.map((l, i) => (
                <li key={i} className="flex items-baseline justify-between gap-3 text-sm">
                  <span>{((s.did as Record<string, string>)[l.action] ?? l.action).replace("{l}", `\u2066${l.detail.login ?? ""}\u2069`).replace("{a}", usd(l.detail.daily ?? 0)).replace("{b}", usd(l.detail.total ?? 0))}</span>
                  <time dateTime={l.at} className={`shrink-0 ${small}`}>{day(l.at)}</time>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {form && <Form a={form === "new" ? null : form} lang={lang} onClose={() => setForm(null)} onDone={(g) => { setForm(null); if (g) setGiven(g); void load(); }} />}
      {given && <Hand g={given} lang={lang} onClose={() => setGiven(null)} />}
    </div>
  );
}

function Person({ a, lang, day, onEdit, onChanged, onGiven }: { a: BetaAccount; lang: UILang; day: (t: string) => string; onEdit: () => void; onChanged: () => void; onGiven: (g: Given) => void }) {
  const s = L[lang];
  const [ask, setAsk] = useState<"reset" | "pause" | "remove" | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  const [now] = useState(() => Date.now());
  const run = async (what: "reset" | "pause" | "remove" | "resume") => {
    setState("busy");
    try {
      const r = await call<{ password?: string }>(what === "reset" || what === "remove" ? { op: what, uid: a.uid } : { op: "update", uid: a.uid, disabled: what === "pause" });
      if (r.password) onGiven({ login: a.login, password: r.password });
      setState("idle");
      setAsk(null);
      onChanged();
    } catch {
      setState("error");
    }
  };
  const mark = a.disabled ? s.stopped : a.expires_at && Date.parse(a.expires_at) <= now ? s.ended : a.spent >= a.limit ? s.over : null;
  const used = Math.min(100, (a.spent / Math.max(1, a.limit)) * 100);
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <bdi dir="ltr" className="font-bold">{a.login}</bdi>
        {a.owner && <span className={small}>({s.you})</span>}
        {mark && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800 dark:bg-red-950 dark:text-red-300">{mark}</span>}
        <span dir="ltr" className="ms-auto text-sm font-semibold tabular-nums">{usd(a.spent)} / {usd(a.limit)}</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-900"><div className={`h-full ${used >= 90 ? "bg-red-600" : "bg-black dark:bg-white"}`} style={{ width: `${used}%` }} /></div>
      <p className={`mt-2 ${small}`}>
        {a.models.filter(isBetaModel).map((m, i) => (
          <span key={m}>{i > 0 && (lang === "ar" ? "، " : ", ")}<bdi dir="ltr">{BETA_MODELS[m].name}</bdi>{isBetaEffort(a.efforts?.[m]) && ` (${s.efforts[a.efforts[m]]})`}</span>
        ))}{a.hide && a.models.length > 0 && " · A/B"}
        {" · "}{a.last_login ? s.last.replace("{d}", day(a.last_login)) : s.waiting}{a.expires_at && ` · ${s.until.replace("{d}", day(a.expires_at))}`}
      </p>
      {a.note && <p dir="auto" className="mt-1 text-start text-sm">{a.note}</p>}
      {ask ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="basis-full text-sm font-semibold">{s[`${ask}Sure`]}</p>
          <button type="button" disabled={state === "busy"} className={`${btn} ${ask === "reset" ? "" : "border-transparent bg-red-600 text-white dark:border-transparent"}`} onClick={() => void run(ask)}>{s.yes}</button>
          <button type="button" disabled={state === "busy"} className={btn} onClick={() => setAsk(null)}>{s.no}</button>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={btn} onClick={onEdit}>{s.edit}</button>
          <button type="button" className={btn} onClick={() => setAsk("reset")}>{s.reset}</button>
          {!a.owner && (a.disabled ? <button type="button" disabled={state === "busy"} className={btn} onClick={() => void run("resume")}>{s.resume}</button> : <button type="button" className={btn} onClick={() => setAsk("pause")}>{s.pause}</button>)}
          {!a.owner && <button type="button" className={`${btn} text-red-600 dark:text-red-400`} onClick={() => setAsk("remove")}>{s.remove}</button>}
        </div>
      )}
      {state === "error" && <p role="alert" className="mt-2 text-sm text-red-600">{s.error}</p>}
    </li>
  );
}

function Caps({ d, lang, onSaved }: { d: Data; lang: UILang; onSaved: () => void }) {
  const s = L[lang];
  const [daily, setDaily] = useState(String(d.caps.daily / 1e6));
  const [total, setTotal] = useState(String(d.caps.total / 1e6));
  const [state, setState] = useState<"idle" | "busy" | "error">("idle");
  const same = Number(daily) * 1e6 === d.caps.daily && Number(total) * 1e6 === d.caps.total;
  const save = async () => {
    setState("busy");
    try {
      await call({ op: "caps", daily: Number(daily), total: Number(total) });
      onSaved();
    } catch {
      setState("error");
    }
  };
  const iso = (x: string) => `\u2066${x}\u2069`;
  return (
    <form className={box} onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h2 className="text-sm font-bold">{s.caps}</h2>
      <p className="mt-1 text-sm">{s.today.replace("{a}", iso(usd(d.spent.today))).replace("{b}", iso(usd(d.caps.daily)))}<br />{s.all.replace("{a}", iso(usd(d.spent.total))).replace("{b}", iso(usd(d.caps.total)))}</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="text-xs font-semibold">{s.daily}<input dir="ltr" type="number" inputMode="decimal" min={0} max={1000} step="any" required value={daily} onChange={(e) => setDaily(e.target.value)} className={input} /></label>
        <label className="text-xs font-semibold">{s.total}<input dir="ltr" type="number" inputMode="decimal" min={0} max={10000} step="any" required value={total} onChange={(e) => setTotal(e.target.value)} className={input} /></label>
      </div>
      <button type="submit" disabled={same || state === "busy"} className={`mt-3 w-full ${main}`}>{s.save}</button>
      {state === "error" && <p role="alert" className="mt-2 text-sm text-red-600">{s.error}</p>}
      <p className={`mt-2 ${small}`}>{s.capNote}</p>
    </form>
  );
}

function Window({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-label={label} onCancel={(e) => { e.preventDefault(); onClose(); }} className="m-auto max-h-[92dvh] w-[min(30rem,calc(100vw-1.5rem))] overflow-y-auto rounded-3xl bg-white p-5 text-neutral-900 backdrop:bg-black/50 dark:bg-neutral-950 dark:text-neutral-100">
      <h2 className="text-lg font-bold">{label}</h2>
      {children}
    </dialog>
  );
}

function Form({ a, lang, onClose, onDone }: { a: BetaAccount | null; lang: UILang; onClose: () => void; onDone: (g: Given | null) => void }) {
  const s = L[lang];
  const [login, setLogin] = useState("");
  const [limit, setLimit] = useState(a ? String(a.limit / 1e6) : "5");
  const [models, setModels] = useState<BetaModel[]>(a ? a.models.filter(isBetaModel) : ["haiku"]);
  const [efforts, setEfforts] = useState<BetaEfforts>(a?.efforts ?? {});
  const [hide, setHide] = useState(a?.hide ?? false);
  const [until, setUntil] = useState(a?.expires_at?.slice(0, 10) ?? "");
  const [note, setNote] = useState(a?.note ?? "");
  const [state, setState] = useState<"idle" | "busy">("idle");
  const [error, setError] = useState("");
  const left = Math.max(0, Number(limit) - (a ? a.spent / 1e6 : 0));
  const save = async () => {
    setState("busy");
    setError("");
    const fields = { limit: Number(limit), models: BETA_MODEL_KEYS.filter((k) => models.includes(k)), efforts: Object.fromEntries(Object.entries(efforts).filter(([k, v]) => v && models.includes(k as BetaModel))), hide, note, expires_at: until ? `${until}T21:59:00Z` : null };
    try {
      if (a) {
        await call({ op: "update", uid: a.uid, ...fields });
        onDone(null);
      } else onDone(await call<Given>({ op: "create", login, ...fields }));
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      setError(code === "taken" || code === "bad_name" ? s[code] : s.error);
      setState("idle");
    }
  };
  const ready = models.length > 0 && limit !== "" && Number(limit) >= 0 && (a || LOGIN_RULE.test(login.trim().toLowerCase()));
  return (
    <Window label={a ? `${s.edit}: ${a.login}` : s.new} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (ready) void save(); }}>
        {!a && (
          <label className="mt-4 block text-sm font-semibold">{s.login}
            <input dir="ltr" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} required maxLength={30} value={login} onChange={(e) => setLogin(e.target.value)} className={input} />
            <span className={`font-normal ${small}`}>{s.loginHint}</span>
          </label>
        )}
        <label className="mt-4 block text-sm font-semibold">{s.limit}
          <input dir="ltr" type="number" inputMode="decimal" min={0} max={500} step="any" required value={limit} onChange={(e) => setLimit(e.target.value)} className={input} />
        </label>
        <fieldset className="mt-4">
          <legend className="text-sm font-semibold">{s.models}</legend>
          {BETA_MODEL_KEYS.map((k) => (
            <div key={k}>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="checkbox" checked={models.includes(k)} onChange={(e) => setModels((m) => (e.target.checked ? [...m, k] : m.filter((x) => x !== k)))} className="h-5 w-5 accent-black dark:accent-white" />
              <bdi dir="ltr">{BETA_MODELS[k].name}</bdi>
              <span className={`ms-auto ${small}`}>{s.about.replace("{n}", Math.round(left / BETA_MODELS[k].perMessage).toLocaleString("en-US"))}</span>
            </label>
            {models.includes(k) && (
              <label className="mb-2 flex items-center gap-2 ps-8 text-xs font-semibold">{s.effort}
                <select
                  value={efforts[k] ?? "auto"}
                  aria-label={`${s.effort}: ${BETA_MODELS[k].name}`}
                  onChange={(e) => {
                    const v = e.target.value;
                    setEfforts((all) => ({ ...all, [k]: isBetaEffort(v) ? v : undefined }));
                  }}
                  className="ms-auto min-h-10 rounded-xl border border-black/20 bg-transparent px-3 text-sm dark:border-white/25 dark:bg-neutral-950"
                >
                  {(["auto", ...BETA_EFFORTS] as const).map((x) => <option key={x} value={x}>{s.efforts[x]}</option>)}
                </select>
              </label>
            )}
            </div>
          ))}
          <p className={`mt-1 ${small}`}>{s.effortNote}</p>
        </fieldset>
        <label className="mt-2 flex min-h-11 items-start gap-3 border-t border-black/10 pt-3 text-sm dark:border-white/10">
          <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} className="h-5 w-5 accent-black dark:accent-white" />
          <span>{s.hide}<span className={`block ${small}`}>{s.hideNote}</span></span>
        </label>
        {!a?.owner && <label className="mt-4 block text-sm font-semibold">{s.expires}<input dir="ltr" type="date" value={until} onChange={(e) => setUntil(e.target.value)} className={input} /></label>}
        <label className="mt-4 block text-sm font-semibold">{s.note}<input dir="auto" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} className={input} /></label>
        {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="mt-5 flex gap-2">
          <button type="submit" disabled={!ready || state === "busy"} className={`flex-1 ${main}`}>{a ? s.save : s.create}</button>
          <button type="button" className={btn} onClick={onClose}>{s.cancel}</button>
        </div>
      </form>
    </Window>
  );
}

function Hand({ g, lang, onClose }: { g: Given; lang: UILang; onClose: () => void }) {
  const s = L[lang];
  const [copied, setCopied] = useState(false);
  const rows: [string, string][] = [[s.address, window.location.origin], [s.login, g.login], [s.password, g.password]];
  return (
    <Window label={s.given} onClose={onClose}>
      <dl className="mt-4 space-y-3 rounded-2xl bg-neutral-100 p-4 dark:bg-neutral-900">
        {rows.map(([k, v]) => <div key={k}><dt className={small}>{k}</dt><dd dir="ltr" className="select-all break-all text-start font-mono text-base font-semibold">{v}</dd></div>)}
      </dl>
      <p className={`mt-3 ${small}`}>{s.once}</p>
      <div className="mt-5 flex gap-2">
        <button type="button" className={`flex-1 ${main}`} onClick={() => void navigator.clipboard.writeText(rows.map(([k, v]) => `${k}: ${v}`).join("\n")).then(() => setCopied(true), () => undefined)}>{copied ? s.copied : s.copy}</button>
        <button type="button" className={btn} onClick={onClose}>{s.close}</button>
      </div>
    </Window>
  );
}
