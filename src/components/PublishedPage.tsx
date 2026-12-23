"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { detectInitialLang, isArabicText, type UILang } from "@/lib/i18n";

const L = {
  en: { made: "Made with Zamil by a user", report: "Report", why: "What is wrong with this page?", send: "Send report", cancel: "Cancel", thanks: "Thank you. We will look at it.", gone: "This page isn't available.", home: "What is Zamil?" },
  ar: { made: "صفحة صنعها مستخدم بزميل", report: "إبلاغ", why: "ما المشكلة في هذه الصفحة؟", send: "إرسال البلاغ", cancel: "إلغاء", thanks: "شكرًا لك. سنراجع الصفحة.", gone: "هذه الصفحة غير متاحة.", home: "ما هو زميل؟" },
} as const;

/** The frame has no origin and can't open anything else; the bar around it is always ours. */
export function PublishedPage({ id, title, html }: { id: string; title: string; html: string | null }) {
  const [lang, setLang] = useState<UILang>("en");
  const [report, setReport] = useState<"" | "open" | "sent">("");
  const [reason, setReason] = useState("");
  useEffect(() => {
    // After hydration: the language of the page itself, or the visitor's.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLang(isArabicText(title) ? "ar" : detectInitialLang());
    if (title) document.title = `${title} · Zamil`;
  }, [title]);
  const s = L[lang];
  if (!html) {
    return (
      <main dir={lang === "ar" ? "rtl" : "ltr"} className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg font-semibold">{s.gone}</p>
        <Link href="/" className="text-sm font-semibold underline underline-offset-4">{s.home}</Link>
      </main>
    );
  }
  return (
    <main dir={lang === "ar" ? "rtl" : "ltr"} className="flex h-dvh flex-col bg-white dark:bg-black">
      <iframe srcDoc={html} sandbox="allow-scripts" title={title} className="min-h-0 w-full flex-1 border-0 bg-white" />
      <footer className="border-t border-black/10 px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-xs dark:border-white/15">
        {report === "open" ? (
          <form
            className="flex flex-col gap-2 py-1"
            onSubmit={(e) => {
              e.preventDefault();
              void fetch("/api/pages/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, reason }) }).catch(() => undefined);
              setReport("sent");
            }}
          >
            <label className="font-semibold">
              {s.why}
              <input autoFocus maxLength={300} dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-black/15 bg-transparent px-3 text-base font-normal dark:border-white/20" />
            </label>
            <div className="flex gap-2">
              <button type="submit" className="min-h-10 rounded-full bg-black px-5 font-semibold text-white dark:bg-white dark:text-black">{s.send}</button>
              <button type="button" onClick={() => setReport("")} className="min-h-10 rounded-full border border-black/15 px-5 font-semibold dark:border-white/20">{s.cancel}</button>
            </div>
          </form>
        ) : (
          <div className="flex items-center gap-3">
            <Link href="/" className="min-w-0 flex-1 truncate text-neutral-500 dark:text-neutral-400">{s.made}</Link>
            {report === "sent" ? (
              <span role="status">{s.thanks}</span>
            ) : (
              <button type="button" onClick={() => setReport("open")} className="min-h-9 px-2 font-semibold underline underline-offset-4">{s.report}</button>
            )}
          </div>
        )}
      </footer>
    </main>
  );
}
