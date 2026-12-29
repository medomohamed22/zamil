"use client";

import { useState } from "react";
import { piAuthHeader } from "@/lib/client/pi";
import type { UILang } from "@/lib/i18n";
import { Icon } from "./icons";

export interface Note {
  id: number;
  ar: string;
  en: string;
}

/** A short note from Zamil (a gift, a reminder), shown once until it is closed. */
export function OwnerNote({ note, lang }: { note: Note | null; lang: UILang }) {
  const [closed, setClosed] = useState(0);
  if (!note || closed === note.id) return null;
  const words = (lang === "ar" ? note.ar || note.en : note.en || note.ar).trim();
  if (!words) return null;
  const close = () => {
    setClosed(note.id);
    void fetch("/api/pi/me", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify({ seenNote: note.id }), keepalive: true }).catch(() => undefined);
  };
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4rem)] z-30 flex justify-center px-4">
      <div className="pointer-events-auto flex w-full max-w-md items-start gap-2 rounded-2xl border border-black/10 bg-white p-3 ps-4 shadow-xl dark:border-white/15 dark:bg-neutral-900">
        <p dir="auto" className="min-w-0 flex-1 whitespace-pre-line break-words py-1.5 text-start text-sm leading-6">{words}</p>
        <button type="button" onClick={close} aria-label={lang === "ar" ? "إغلاق الرسالة" : "Close the note"} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800">
          <Icon name="close" className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
