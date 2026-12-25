"use client";

import { useEffect, useRef, useState } from "react";
import { piAuthHeader } from "@/lib/client/pi";
import type { UILang } from "@/lib/i18n";
import { Icon } from "./icons";

const S = {
  en: {
    title: "What was wrong?",
    reasons: [["wrong", "Wrong information"], ["not_done", "Didn't do what I asked"], ["style", "Language or style"], ["file", "Problem in a file or picture"], ["slow", "Too slow"], ["other", "Something else"]],
    comment: "Tell us more (optional)",
    share: "Attach my message and this reply",
    shareNote: "So the Zamil team can fix it. Emails, phone numbers and link details are removed first; remove other private details yourself or leave this off. Kept 90 days.",
    send: "Send",
    sending: "Sending…",
    thanks: "Thank you. This helps Zamil improve.",
    error: "It wasn't sent. Try again.",
    close: "Close",
  },
  ar: {
    title: "إيه المشكلة في الرد؟",
    reasons: [["wrong", "معلومة غلط"], ["not_done", "ما نفّذش طلبي"], ["style", "اللغة أو الأسلوب"], ["file", "مشكلة في ملف أو صورة"], ["slow", "بطيء"], ["other", "حاجة تانية"]],
    comment: "احكيلنا أكتر (اختياري)",
    share: "أرفق رسالتي وهذا الرد",
    shareNote: "عشان فريق زميل يصلّح المشكلة. بنمسح الإيميلات والأرقام وتفاصيل الروابط أولًا. لو فيها تفاصيل خاصة تانية سيبها مقفولة. بتتحفظ 90 يوم.",
    send: "إرسال",
    sending: "جارٍ الإرسال…",
    thanks: "شكرًا، ده بيساعد زميل يتحسن.",
    error: "ما اتبعتش. حاول مرة تانية.",
    close: "إغلاق",
  },
} as const;

/** Why a reply was disliked. The message and reply are attached only if the person ticks the box. */
export function FeedbackSheet({ lang, question, answer, tools, onClose }: { lang: UILang; question: string; answer: string; tools: string[]; onClose: () => void }) {
  const s = S[lang === "ar" ? "ar" : "en"];
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const [share, setShare] = useState(false);
  const [state, setState] = useState<"" | "sending" | "done" | "error">("");
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  async function send() {
    setState("sending");
    const res = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...piAuthHeader() },
      body: JSON.stringify({ reason, comment, tools, share, ...(share ? { question, answer } : {}) }),
    }).catch(() => null);
    setState(res?.ok ? "done" : "error");
  }
  return (
    <dialog
      ref={dialog}
      dir={lang === "ar" ? "rtl" : "ltr"}
      aria-labelledby="feedback-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current?.close();
      }}
      className="zamil-sheet m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-[1.75rem] bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-black shadow-2xl backdrop:bg-black/50 sm:m-auto sm:max-w-md sm:rounded-[1.75rem] dark:bg-neutral-950 dark:text-white"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="feedback-title" className="text-lg font-bold">{s.title}</h2>
        <button type="button" aria-label={s.close} onClick={() => dialog.current?.close()} className="-me-2 flex h-10 w-10 items-center justify-center rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-900">
          <Icon name="close" className="h-5 w-5" />
        </button>
      </div>
      {state === "done" ? (
        <p role="status" className="flex items-center gap-2 py-6 text-sm font-semibold"><Icon name="check" className="h-5 w-5" />{s.thanks}</p>
      ) : (
        <>
          <div role="radiogroup" aria-labelledby="feedback-title" className="mt-3 flex flex-wrap gap-2">
            {s.reasons.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={reason === id}
                onClick={() => setReason(id)}
                className={`min-h-10 rounded-full border px-4 text-sm font-semibold transition ${reason === id ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-black" : "border-black/15 hover:bg-neutral-50 dark:border-white/20 dark:hover:bg-neutral-900"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <textarea
            dir="auto"
            rows={2}
            maxLength={600}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={s.comment}
            aria-label={s.comment}
            className="mt-4 w-full resize-none rounded-2xl border border-black/15 bg-transparent px-4 py-3 text-base outline-none focus:border-black dark:border-white/20 dark:focus:border-white"
          />
          <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-2xl bg-neutral-100 p-3.5 dark:bg-neutral-900">
            <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-black dark:accent-white" />
            <span>
              <span className="block text-sm font-semibold">{s.share}</span>
              <span className="mt-0.5 block text-xs leading-5 text-neutral-600 dark:text-neutral-400">{s.shareNote}</span>
            </span>
          </label>
          {state === "error" && <p role="alert" className="mt-3 text-sm text-red-600">{s.error}</p>}
          <button type="button" disabled={!reason || state === "sending"} onClick={() => void send()} className="mt-4 min-h-12 w-full rounded-full bg-black px-5 text-[15px] font-bold text-white transition hover:bg-neutral-800 disabled:opacity-40 dark:bg-white dark:text-black">
            {state === "sending" ? s.sending : s.send}
          </button>
        </>
      )}
    </dialog>
  );
}
