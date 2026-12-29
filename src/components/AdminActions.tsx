"use client";

import { useEffect, useRef, useState } from "react";
import { giftNote, GIFTS, type GiftKind } from "@/lib/adminTools";
import type { UserFilter } from "@/lib/adminUsers";
import { piAuthHeader } from "@/lib/client/pi";
import type { UILang } from "@/lib/i18n";

/** One call to the owner's tools; the error is a code the caller has words for. */
export async function tool<T = { ok: boolean }>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/admin/tools", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify(body) });
  const d = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(d.error ?? "failed");
  return d;
}

export type Action = { type: "gift"; uid: string; name: string } | { type: "message"; uid?: string; name: string; filter?: UserFilter };

const L = {
  en: {
    gift: "Gift for {n}", messages: "Extra messages", days: "Days of a pass", daysNote: "Without a pass they get Plus for these days; with one, it lasts longer.", cost: "Costs you about ${c} if they use it all.", costDays: "Costs you at most about ${c} a day.",
    willRead: "They will read this when they open Zamil:", send: "Send the gift", sure: "Yes, send it", message: "Message to {n}", ar: "Arabic", en: "English", hint: "Write in one language or both; each person sees their own.", people: "{n} people will get it.", nobody: "Nobody to send to: they had a message in the last 3 days, or the group is empty.",
    count: "Counting…", sendMsg: "Send", done: "Done.", doneMsg: "Sent to {n}. It shows when they open Zamil. Pi notifications delivered: {p}.", cancel: "Cancel", close: "Close", error: "It didn't work. Nothing was sent.", limit: "Today's gift limit is reached (300 messages, 15 days).",
    ready: "Start from a ready one", presets: [["Unfinished purchase", "هل واجهتك مشكلة أثناء شراء الباقة؟ يمكنك المحاولة مرة أخرى من الإعدادات، والسعر يتحدث مع سعر Pi.", "Did something go wrong while buying your pass? You can try again from Settings; the price follows the Pi price."], ["Trial finished", "انتهت رسائلك المجانية. يمكنك إضافة 50 رسالة بـ Pi، أو اختيار باقة من الإعدادات.", "Your free messages are finished. You can add 50 messages with Pi or choose a pass in Settings."], ["Never started", "أهلًا بك في زميل! جرّب أن تكتب: «صمّم بوستر لمحل قهوة» أو «لخّص لي هذا الملف».", "Welcome to Zamil! Try asking: “Write a message to my customer” or “Turn these numbers into a PDF report”."]],
  },
  ar: {
    gift: "هدية إلى {n}", messages: "رسائل إضافية", days: "أيام باقة", daysNote: "من ليس لديه باقة يحصل على Plus لهذه المدة، ومن لديه باقة تطول مدتها.", cost: "تكلفك نحو ${c} إذا استخدمها كلها.", costDays: "تكلفك نحو ${c} في اليوم كحد أقصى.",
    willRead: "سيقرأ هذا عند فتح زميل:", send: "إرسال الهدية", sure: "نعم، أرسلها", message: "رسالة إلى {n}", ar: "العربية", en: "الإنجليزية", hint: "اكتب بلغة واحدة أو بالاثنتين، وكل شخص يرى لغته.", people: "عدد من ستصلهم: {n}.", nobody: "لا يوجد من تصله: إما وصلتهم رسالة خلال آخر 3 أيام، أو المجموعة فارغة.",
    count: "جارٍ العد…", sendMsg: "إرسال", done: "تم.", doneMsg: "أُرسلت إلى {n}. تظهر عند فتح زميل. إشعارات Pi التي وصلت: {p}.", cancel: "إلغاء", close: "إغلاق", error: "لم تنجح العملية، ولم يُرسل شيء.", limit: "وصلت إلى حد الهدايا اليومي (300 رسالة و15 يومًا).",
    ready: "ابدأ من رسالة جاهزة", presets: [["شراء لم يكتمل", "هل واجهتك مشكلة أثناء شراء الباقة؟ يمكنك المحاولة مرة أخرى من الإعدادات، والسعر يتحدث مع سعر Pi.", "Did something go wrong while buying your pass? You can try again from Settings; the price follows the Pi price."], ["انتهت التجربة", "انتهت رسائلك المجانية. يمكنك إضافة 50 رسالة بـ Pi، أو اختيار باقة من الإعدادات.", "Your free messages are finished. You can add 50 messages with Pi or choose a pass in Settings."], ["لم يبدأ بعد", "أهلًا بك في زميل! جرّب أن تكتب: «صمّم بوستر لمحل قهوة» أو «لخّص لي هذا الملف».", "Welcome to Zamil! Try asking: “Write a message to my customer” or “Turn these numbers into a PDF report”."]],
  },
} as const;

const main = "min-h-11 flex-1 rounded-full bg-black px-5 text-sm font-bold text-white disabled:opacity-40 dark:bg-white dark:text-black";
const plain = "min-h-11 rounded-full border border-black/15 px-5 text-sm font-semibold dark:border-white/20";
const chip = (on: boolean) => `min-h-10 min-w-12 rounded-full px-3.5 text-sm font-semibold ${on ? "bg-black text-white dark:bg-white dark:text-black" : "border border-black/15 dark:border-white/20"}`;

/** The gift and message windows. Both show exactly what will happen, then ask once more. */
export function ActionDialog({ action, lang, onClose, onDone }: { action: Action; lang: UILang; onClose: () => void; onDone: () => void }) {
  const s = L[lang];
  const box = useRef<HTMLDialogElement>(null);
  // One key for this window: pressing twice, or a retry after a lost answer, is still one gift.
  const [key] = useState(() => crypto.randomUUID());
  const [what, setWhat] = useState<GiftKind>("messages");
  const [n, setN] = useState<number>(10);
  const [ar, setAr] = useState("");
  const [en, setEn] = useState("");
  const [count, setCount] = useState<number | null>(action.type === "message" && action.uid ? 1 : null);
  const [sure, setSure] = useState(false);
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [note, setNote] = useState("");

  useEffect(() => {
    box.current?.showModal();
  }, []);
  const filter = action.type === "message" && !action.uid ? action.filter : undefined;
  useEffect(() => {
    if (!filter) return;
    let alive = true;
    tool<{ count: number }>({ op: "message", filter, preview: true }).then((r) => alive && setCount(r.count), () => alive && setCount(0));
    return () => {
      alive = false;
    };
  }, [filter]);

  const go = async () => {
    if (!sure) return setSure(true);
    setState("busy");
    setNote("");
    try {
      if (action.type === "gift") {
        await tool({ op: "gift", uid: action.uid, what, n, key });
        setNote(s.done);
      } else {
        const r = await tool<{ count: number; notified: number }>({ op: "message", ...(action.uid ? { uid: action.uid } : { filter }), ar, en, key });
        setNote(s.doneMsg.replace("{n}", String(r.count)).replace("{p}", String(r.notified)));
      }
      setState("done");
      onDone();
    } catch (e) {
      setNote(e instanceof Error && e.message === "gift_limit" ? s.limit : s.error);
      setState("idle");
      setSure(false);
    }
  };
  const cost = (what === "messages" ? n * 0.0026 : 0.15).toFixed(2);
  const words = ar.trim().length + en.trim().length >= 3;
  const area = "mt-1 min-h-20 w-full rounded-2xl border border-black/15 bg-transparent p-3 text-base sm:text-sm dark:border-white/20";

  return (
    <dialog ref={box} aria-labelledby="action-title" onCancel={(e) => { e.preventDefault(); if (state !== "busy") onClose(); }} className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-3xl bg-white p-5 text-neutral-900 backdrop:bg-black/50 dark:bg-neutral-950 dark:text-neutral-100">
      <h2 id="action-title" className="text-lg font-bold">{(action.type === "gift" ? s.gift : s.message).replace("{n}", action.name)}</h2>
      {state !== "done" && action.type === "gift" && (
        <>
          <div className="mt-4 flex flex-wrap gap-2">
            {(["messages", "days"] as const).map((k) => <button key={k} type="button" aria-pressed={what === k} className={chip(what === k)} onClick={() => { setWhat(k); setN(k === "messages" ? 10 : 1); setSure(false); }}>{s[k]}</button>)}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {GIFTS[what].map((x) => <button key={x} type="button" aria-pressed={n === x} className={chip(n === x)} onClick={() => { setN(x); setSure(false); }}>{x}</button>)}
          </div>
          <p className="mt-3 text-xs leading-5 text-neutral-500 dark:text-neutral-400">{what === "days" && `${s.daysNote} `}{(what === "days" ? s.costDays : s.cost).replace("{c}", cost)}</p>
          <p className="mt-4 text-xs font-semibold">{s.willRead}</p>
          <p className="mt-1 rounded-2xl bg-neutral-100 p-3 text-sm dark:bg-neutral-900">{giftNote(what, n)[lang]}</p>
        </>
      )}
      {state !== "done" && action.type === "message" && (
        <>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{count === null ? s.count : count === 0 ? s.nobody : action.uid ? s.hint : `${s.people.replace("{n}", String(count))} ${s.hint}`}</p>
          <p className="mt-3 text-xs font-semibold">{s.ready}</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {s.presets.map((p) => <button key={p[0]} type="button" className="min-h-9 rounded-full border border-black/15 px-3 text-xs font-semibold dark:border-white/20" onClick={() => { setAr(p[1]); setEn(p[2]); setSure(false); }}>{p[0]}</button>)}
          </div>
          <label className="mt-3 block text-xs font-semibold">{s.ar}<textarea dir="rtl" maxLength={400} value={ar} onChange={(e) => { setAr(e.target.value); setSure(false); }} className={area} /></label>
          <label className="mt-2 block text-xs font-semibold">{s.en}<textarea dir="ltr" maxLength={400} value={en} onChange={(e) => { setEn(e.target.value); setSure(false); }} className={area} /></label>
        </>
      )}
      {note && <p role="status" className={`mt-4 text-sm ${state === "done" ? "" : "text-red-600 dark:text-red-400"}`}>{note}</p>}
      <div className="mt-5 flex gap-2">
        {state === "done" ? <button type="button" className={main} onClick={onClose}>{s.close}</button> : (
          <>
            <button type="button" className={main} disabled={state === "busy" || (action.type === "message" && (!words || !count))} onClick={() => void go()}>{sure ? s.sure : action.type === "gift" ? s.send : s.sendMsg}</button>
            <button type="button" className={plain} disabled={state === "busy"} onClick={onClose}>{s.cancel}</button>
          </>
        )}
      </div>
    </dialog>
  );
}
