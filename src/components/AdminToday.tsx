"use client";

import { useCallback, useEffect, useState } from "react";
import { oddities, reportText, type DayReport } from "@/lib/adminTools";
import { money, type UserFilter } from "@/lib/adminUsers";
import type { UILang } from "@/lib/i18n";
import { ActionDialog, tool, type Action } from "./AdminActions";

type SwitchName = "chat" | "images" | "search" | "payments";
interface Person {
  uid: string;
  username: string | null;
  at: string;
  until?: string | null;
  share?: number;
  micros?: number;
  n?: number;
}
interface Today {
  groups: { kind: string; total: number; people: Person[] }[];
  report: DayReport;
  log: { at: string; action: string; uid: string | null; username: string | null; n: number; detail: { part?: SwitchName; to?: string } }[];
  off: Record<SwitchName, boolean>;
  reportOn: boolean;
}

const L = {
  en: {
    title: "Needs your attention", calm: "All good. Nothing needs you right now.", all: "Message the group", more: "See all {n}", open: "Details", gift: "Gift", message: "Message", hide: "Hide for a week",
    kinds: { stalled: ["Started buying and didn't finish", "A short message or a small gift often brings them back."], expiring: ["Pass ends within 3 days", "Remind them to renew."], trial_done: ["Used all the free messages", "They liked it enough to finish. A few more messages may turn into a pass."], loss: ["Cost is close to the price they paid", "Zamil stops by itself before a loss."], spike: ["Cost jumped today", "Far more than their usual day."], silent: ["Signed in, never wrote", "Show them what to try first."], errors: ["Ran into problems", "Errors or replies they disliked, today or yesterday."] },
    share: "{n}% of the price", errors: "{n} times", until: "ends {d}",
    ask: "Ask about your numbers", askHint: "For example: who cost me the most this week?", askButton: "Ask", asking: "Working it out…", askNote: "Read only. Names are hidden from the AI provider.", askError: "No answer this time. Try again.",
    yesterday: "Yesterday", fine: "Nothing unusual.", daily: "Morning report every day",
    switches: "Emergency switches", switchNote: "Takes effect within half a minute. The chat stays open for you.", on: "Working", off: "Paused", pause: "Pause", resume: "Resume", sure: "Pause for everyone?", yes: "Yes, pause", no: "No",
    parts: { chat: "Chat and tasks", images: "Making pictures", search: "Web search", payments: "New purchases" },
    log: "What you changed", empty: "Nothing yet.", error: "Couldn't load. Try again.",
    did: { gift_messages: "Gave {n} messages", gift_days: "Gave {n} days", message_sent: "Sent a message to {n}", paused: "Paused: {p}", resumed: "Resumed: {p}" },
  },
  ar: {
    title: "يحتاج انتباهك", calm: "كل شيء جيد، ولا يوجد ما يحتاجك الآن.", all: "راسل المجموعة", more: "عرض الكل ({n})", open: "التفاصيل", gift: "هدية", message: "رسالة", hide: "إخفاء أسبوعًا",
    kinds: { stalled: ["بدأ الشراء ولم يكمل", "رسالة قصيرة أو هدية صغيرة كثيرًا ما تعيده."], expiring: ["باقته تنتهي خلال 3 أيام", "ذكّره بالتجديد."], trial_done: ["أنهى الرسائل المجانية", "أعجبه زميل لدرجة أنه أكمل التجربة. رسائل قليلة أخرى قد تتحول إلى باقة."], loss: ["تكلفته اقتربت من سعر باقته", "زميل يتوقف وحده قبل الخسارة."], spike: ["تكلفته ارتفعت اليوم", "أعلى بكثير من يومه المعتاد."], silent: ["سجّل ولم يكتب شيئًا", "اقترح عليه ما يجربه أولًا."], errors: ["واجه مشاكل", "أخطاء أو ردود لم تعجبه، اليوم أو أمس."] },
    share: "{n}% من السعر", errors: "العدد: {n}", until: "تنتهي {d}",
    ask: "اسأل عن أرقامك", askHint: "مثلًا: من أكثر شخص كلّفني هذا الأسبوع؟", askButton: "اسأل", asking: "جارٍ الحساب…", askNote: "للقراءة فقط. الأسماء مخفية عن مزود الذكاء الاصطناعي.", askError: "لم تصل إجابة هذه المرة. حاول مرة أخرى.",
    yesterday: "أمس", fine: "لا يوجد شيء غير معتاد.", daily: "تقرير صباحي كل يوم",
    switches: "مفاتيح الطوارئ", switchNote: "تعمل خلال نصف دقيقة. تبقى المحادثة مفتوحة لك أنت.", on: "يعمل", off: "متوقف", pause: "إيقاف", resume: "تشغيل", sure: "إيقافه عن الجميع؟", yes: "نعم، أوقفه", no: "لا",
    parts: { chat: "المحادثة والمهام", images: "إنشاء الصور", search: "البحث في الويب", payments: "عمليات الشراء الجديدة" },
    log: "ما غيّرته", empty: "لا يوجد شيء بعد.", error: "تعذّر التحميل. حاول مرة أخرى.",
    did: { gift_messages: "هدية: {n} رسائل", gift_days: "هدية: {n} أيام", message_sent: "رسالة إلى {n}", paused: "أوقفت: {p}", resumed: "شغّلت: {p}" },
  },
} as const;

const box = "rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-neutral-950";
const small = "text-xs text-neutral-500 dark:text-neutral-400";
const btn = "min-h-9 rounded-full border border-black/15 px-3.5 text-xs font-semibold disabled:opacity-40 dark:border-white/20";
/** Groups that are also a list on the People tab. */
const LISTS = ["stalled", "expiring", "trial_done", "silent"];

/** The first screen: what to do now. */
export function AdminToday({ lang, onPerson, onList }: { lang: UILang; onPerson: (uid: string) => void; onList: (f: UserFilter) => void }) {
  const s = L[lang];
  const [d, setD] = useState<Today | null>(null);
  const [failed, setFailed] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const load = useCallback(async () => {
    try {
      setD(await tool<Today>({ op: "today" }));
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
  const when = (t: string) => new Date(t).toLocaleString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Cairo" });
  const hide = async (uid: string, kind: string) => {
    setD((x) => x && { ...x, groups: x.groups.map((g) => (g.kind === kind ? { ...g, total: g.total - 1, people: g.people.filter((p) => p.uid !== uid) } : g)).filter((g) => g.total > 0) });
    await tool({ op: "dismiss", uid, kind }).catch(() => load());
  };
  if (!d) return <p className={`mt-6 text-sm ${failed ? "text-red-600" : "text-neutral-500"}`}>{failed ? s.error : "…"}</p>;

  const odd = oddities(d.report, lang);
  const more = (p: Person) => [p.share && s.share.replace("{n}", String(p.share)), p.micros && money(p.micros), p.n && s.errors.replace("{n}", String(p.n))].filter(Boolean).join(" · ");
  return (
    <>
      <div className="mt-4 grid items-start gap-3 lg:grid-cols-[1.6fr_1fr]">
        <section className={box}>
          <h2 className="text-base font-bold">{s.title}</h2>
          {d.groups.length === 0 && <p className="mt-3 text-sm">{s.calm}</p>}
          <div className="mt-3 divide-y divide-black/10 dark:divide-white/10">
            {d.groups.map((g) => {
              const [name, tip] = (s.kinds as Record<string, readonly [string, string]>)[g.kind] ?? [g.kind, ""];
              const listed = LISTS.includes(g.kind);
              return (
                <div key={g.kind} className="py-4 first:pt-1">
                  <h3 className="flex items-center gap-2 text-sm font-bold">{name}<span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs tabular-nums dark:bg-neutral-900">{g.total}</span></h3>
                  <p className={`mt-0.5 ${small}`}>{tip}</p>
                  <ul className="mt-2 space-y-3">
                    {g.people.map((p) => (
                      <li key={p.uid}>
                        <p className="flex items-baseline justify-between gap-2 text-sm"><bdi dir="ltr" className="min-w-0 truncate font-semibold">@{p.username ?? "?"}</bdi><span className={`shrink-0 ${small}`}>{more(p) || (g.kind === "expiring" && p.until ? s.until.replace("{d}", when(p.until)) : when(p.at))}</span></p>
                        <div className="mt-1.5 flex flex-wrap gap-2">
                          <button type="button" className={btn} onClick={() => onPerson(p.uid)}>{s.open}</button>
                          <button type="button" className={btn} onClick={() => setAction({ type: "message", uid: p.uid, name: `@${p.username ?? "?"}` })}>{s.message}</button>
                          {!["loss", "spike"].includes(g.kind) && <button type="button" className={btn} onClick={() => setAction({ type: "gift", uid: p.uid, name: `@${p.username ?? "?"}` })}>{s.gift}</button>}
                          {listed && <button type="button" className={`${btn} border-transparent text-neutral-500 dark:border-transparent dark:text-neutral-400`} onClick={() => void hide(p.uid, g.kind)}>{s.hide}</button>}
                        </div>
                      </li>
                    ))}
                  </ul>
                  {listed && g.total > 1 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" className={btn} onClick={() => setAction({ type: "message", filter: g.kind as UserFilter, name })}>{s.all}</button>
                      {g.total > g.people.length && <button type="button" className={btn} onClick={() => onList(g.kind as UserFilter)}>{s.more.replace("{n}", String(g.total))}</button>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <div className="space-y-3">
          <Ask lang={lang} />
          <section className={box}>
            <h2 className="text-sm font-bold">{s.yesterday}</h2>
            <p className="mt-2 text-sm leading-6">{reportText(d.report, lang)}</p>
            {odd.length === 0 && <p className={`mt-1 ${small}`}>{s.fine}</p>}
            <label className="mt-3 flex min-h-9 items-center gap-2 text-sm">
              <input type="checkbox" checked={d.reportOn} className="h-4 w-4 accent-black dark:accent-white" onChange={(e) => { const report = e.target.checked; setD({ ...d, reportOn: report }); void tool({ op: "switch", report }).catch(() => load()); }} />
              {s.daily}
            </label>
          </section>
          <Switches lang={lang} off={d.off} onChanged={() => void load()} />
          <section className={box}>
            <h2 className="text-sm font-bold">{s.log}</h2>
            {d.log.length === 0 && <p className={`mt-2 ${small}`}>{s.empty}</p>}
            <ul className="mt-2 space-y-2">
              {d.log.map((l) => (
                <li key={`${l.at}${l.action}`} className="flex items-baseline justify-between gap-3 text-sm">
                  <span>{((s.did as Record<string, string>)[l.action] ?? l.action).replace("{n}", String(l.n)).replace("{p}", l.detail.part ? s.parts[l.detail.part] : "")}{l.username && <> · <bdi dir="ltr">@{l.username}</bdi></>}</span>
                  <time dateTime={l.at} className={`shrink-0 ${small}`}>{when(l.at)}</time>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      {action && <ActionDialog action={action} lang={lang} onClose={() => setAction(null)} onDone={() => void load()} />}
    </>
  );
}

function Ask({ lang }: { lang: UILang }) {
  const s = L[lang];
  const [q, setQ] = useState("");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    if (q.trim().length < 3 || busy) return;
    setBusy(true);
    setAnswer("");
    setAnswer(await tool<{ answer: string }>({ op: "ask", q }).then((r) => r.answer, () => s.askError));
    setBusy(false);
  };
  return (
    <section className={box}>
      <h2 className="text-sm font-bold">{s.ask}</h2>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
        <input value={q} maxLength={400} dir="auto" aria-label={s.ask} placeholder={s.askHint} onChange={(e) => setQ(e.target.value)} className="min-h-11 min-w-0 flex-1 rounded-full border border-black/15 bg-transparent px-4 text-base sm:text-sm dark:border-white/20" />
        <button type="submit" disabled={busy || q.trim().length < 3} className="min-h-11 rounded-full bg-black px-4 text-sm font-bold text-white disabled:opacity-40 dark:bg-white dark:text-black">{s.askButton}</button>
      </form>
      <div role="status">{(busy || answer) && <p dir="auto" className="mt-3 whitespace-pre-wrap rounded-2xl bg-neutral-100 p-3 text-start text-sm leading-6 dark:bg-neutral-900">{busy ? s.asking : answer.replace(/\*\*/g, "")}</p>}</div>
      <p className={`mt-2 ${small}`}>{s.askNote}</p>
    </section>
  );
}

function Switches({ lang, off, onChanged }: { lang: UILang; off: Today["off"]; onChanged: () => void }) {
  const s = L[lang];
  const [ask, setAsk] = useState<SwitchName | null>(null);
  const [busy, setBusy] = useState(false);
  const set = async (k: SwitchName, value: boolean) => {
    setBusy(true);
    await tool({ op: "switch", off: { [k]: value } }).catch(() => undefined);
    setBusy(false);
    setAsk(null);
    onChanged();
  };
  return (
    <section className={`${box} ${Object.values(off).some(Boolean) ? "border-red-400 dark:border-red-800" : ""}`}>
      <h2 className="text-sm font-bold">{s.switches}</h2>
      <p className={`mt-0.5 ${small}`}>{s.switchNote}</p>
      <ul className="mt-2 divide-y divide-black/5 dark:divide-white/10">
        {(Object.keys(s.parts) as SwitchName[]).map((k) => (
          <li key={k} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className="min-w-0 flex-1">{s.parts[k]} <span className={`ms-1 text-xs font-semibold ${off[k] ? "text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400"}`}>{off[k] ? s.off : s.on}</span></span>
            {ask === k ? (
              <span className="flex items-center gap-2">
                <span className="text-xs font-semibold">{s.sure}</span>
                <button type="button" disabled={busy} className={`${btn} border-transparent bg-red-600 text-white dark:border-transparent`} onClick={() => void set(k, true)}>{s.yes}</button>
                <button type="button" disabled={busy} className={btn} onClick={() => setAsk(null)}>{s.no}</button>
              </span>
            ) : (
              <button type="button" disabled={busy} className={btn} onClick={() => (off[k] ? void set(k, false) : setAsk(k))}>{off[k] ? s.resume : s.pause}</button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
