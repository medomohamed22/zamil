"use client";

import { useEffect, useState } from "react";

/** Bottom message pill for short notices (toast()). */
export function Toaster() {
  const [msg, setMsg] = useState<{ text: string; id: number } | null>(null);
  useEffect(() => {
    let timer = 0;
    const on = (e: Event) => {
      const { text, ms } = (e as CustomEvent<{ text: string; ms: number }>).detail;
      setMsg({ text, id: Date.now() });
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
      <p key={msg.id} dir="auto" className="animate-zamil-pop max-w-sm rounded-2xl bg-black px-4 py-2.5 text-center text-sm font-medium text-white shadow-lg dark:bg-white dark:text-black">
        {msg.text}
      </p>
    </div>
  );
}
