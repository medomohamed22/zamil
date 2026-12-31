"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatConversation } from "@/lib/agents";
import type { UILang } from "@/lib/i18n";

const S = {
  en: {
    label: "Memory of this chat",
    text: "Zamil reads this much of the chat word for word. When it is full, the older part is tidied into notes by itself: what we work on, your decisions, corrections, and every file.",
    notes: "What it noted",
    none: "Nothing had to be tidied yet.",
    tidy: "Tidy with my next message",
    on: "It will tidy with your next message",
  },
  ar: {
    label: "ذاكرة هذه المحادثة",
    text: "يقرأ زميل هذا القدر من المحادثة كلمة بكلمة. عندما تمتلئ يرتّب الجزء الأقدم وحده في ملاحظات: ما نعمل عليه، وقراراتك، وما صححته له، وكل الملفات.",
    notes: "ما دوّنه",
    none: "لم يحتج إلى ترتيب شيء بعد.",
    tidy: "رتّبها مع رسالتي القادمة",
    on: "سيرتّبها مع رسالتك القادمة",
  },
} as const;

/** A small ring in the header: how full the chat's window is, and what was noted down from before it. */
export function ChatMemory({ lang, chat, onTidy }: { lang: UILang; chat: ChatConversation; onTidy: (on: boolean) => void }) {
  const s = S[lang];
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    for (const n of ["mousedown", "touchstart", "keydown"]) window.addEventListener(n, close);
    return () => {
      for (const n of ["mousedown", "touchstart", "keydown"]) window.removeEventListener(n, close);
    };
  }, [open]);
  const c = chat.context;
  if (!c) return null;
  const share = Math.min(1, c.used / c.limit);
  const pct = Math.round(share * 100);
  const round = 2 * Math.PI * 9;
  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`${s.label}: ${pct}%`} title={`${s.label}: ${pct}%`} className="flex h-10 w-9 items-center justify-center rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-900">
        <svg viewBox="0 0 24 24" className="h-5 w-5 -rotate-90" fill="none" strokeWidth="3" aria-hidden="true">
          <circle cx="12" cy="12" r="9" className="stroke-black/15 dark:stroke-white/20" />
          <circle cx="12" cy="12" r="9" className={share > 0.85 ? "stroke-amber-500" : "stroke-current"} strokeDasharray={`${Math.max(0.5, share * round)} ${round}`} strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <div role="dialog" aria-label={s.label} className="fixed inset-x-3 top-16 z-50 max-h-[70dvh] overflow-y-auto rounded-2xl border border-black/10 bg-white p-4 shadow-xl dark:border-white/15 dark:bg-neutral-950 sm:absolute sm:inset-x-auto sm:end-0 sm:top-11 sm:w-96">
          <p className="flex items-center justify-between text-sm font-bold">{s.label}<span dir="ltr" className="tabular-nums">{pct}%</span></p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800"><div className={`h-full rounded-full ${share > 0.85 ? "bg-amber-500" : "bg-black dark:bg-white"}`} style={{ width: `${Math.max(2, pct)}%` }} /></div>
          <p className="mt-3 text-xs leading-5 text-neutral-600 dark:text-neutral-400">{s.text}</p>
          <button type="button" disabled={share < 0.2} aria-pressed={chat.compactNext === true} onClick={() => onTidy(!chat.compactNext)} className="mt-3 min-h-11 w-full rounded-full border border-black/15 px-4 text-sm font-semibold hover:bg-neutral-100 disabled:opacity-40 dark:border-white/20 dark:hover:bg-neutral-900">
            {chat.compactNext ? `✓ ${s.on}` : s.tidy}
          </button>
          <p className="mt-4 text-xs font-bold">{s.notes}</p>
          <div dir="auto" className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-neutral-700 dark:text-neutral-300">{chat.summary ? chat.summary.text.replace(/^## /gm, "• ") : s.none}</div>
        </div>
      )}
    </div>
  );
}
