"use client";

import { useEffect, useState } from "react";

/** Bottom message pill for short notices (toast()). */
export function Toaster() {
  const [msg, setMsg] = useState<{ text: string; id: number; action?: { label: string; run: () => void } } | null>(null);
  useEffect(() => {
    let timer = 0;
    const on = (e: Event) => {
      const { text, ms, action } = (e as CustomEvent<{ text: string; ms: number; action?: { label: string; run: () => void } }>).detail;
      setMsg({ text, id: Date.now(), action });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setMsg(null), ms);
    };
    window.addEventListener("zamil-toast", on);
    return () => {
      window.removeEventListener("zamil-toast", on);
      window.clearTimeout(timer);
    };
  }, []);
  if (!msg) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-4" role="status" aria-live="polite">
      <div
        key={msg.id}
        className="animate-zamil-pop pointer-events-auto flex max-w-sm items-center gap-3 rounded-2xl bg-black px-4 py-2.5 text-sm font-medium text-white shadow-lg dark:bg-white dark:text-black"
      >
        <p dir="auto" className="min-w-0 flex-1">
          {msg.text}
        </p>
        {msg.action && (
          <button
            type="button"
            onClick={() => {
              msg.action?.run();
              setMsg(null);
            }}
            className="shrink-0 rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold dark:bg-black/10"
          >
            {msg.action.label}
          </button>
        )}
      </div>
    </div>
  );
}
