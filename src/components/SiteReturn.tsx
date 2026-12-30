"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { siteCall } from "@/lib/client/sites";
import { detectInitialLang, type UILang } from "@/lib/i18n";

const L = {
  en: { busy: "Finishing the connection…", ok: "{n} is connected", tools: "Zamil can now use its {t} tools for you.", back: "You can close this page and go back to your chat.", chat: "Open Zamil", failed: "It wasn't connected", why: { denied: "The sign-in was cancelled on the site.", expired: "This sign-in took too long, was already used, or was started in another browser or account. Press Connect again in the chat.", auth_required: "You aren't signed in to Zamil in this browser. Open Zamil here, then press Connect again.", other: "The site didn't accept the connection. Press Connect again in the chat, or try later." } },
  ar: { busy: "جارٍ إكمال الربط…", ok: "تم ربط {n}", tools: "يستطيع زميل الآن استخدام أدواته لك، وعددها {t}.", back: "يمكنك إغلاق هذه الصفحة والرجوع إلى المحادثة.", chat: "افتح زميل", failed: "لم يتم الربط", why: { denied: "أُلغي تسجيل الدخول في الموقع.", expired: "انتهت مهلة هذا الدخول، أو استُخدم من قبل، أو بدأ من متصفح أو حساب آخر. اضغط «ربط» مرة أخرى في المحادثة.", auth_required: "لست مسجّلًا في زميل على هذا المتصفح. افتح زميل هنا ثم اضغط «ربط» مرة أخرى.", other: "لم يقبل الموقع الربط. اضغط «ربط» مرة أخرى في المحادثة، أو حاول لاحقًا." } },
} as const;

export function SiteReturn() {
  const [lang, setLang] = useState<UILang>("en");
  const [done, setDone] = useState<{ name: string; tools: number } | null>(null);
  const [error, setError] = useState<keyof (typeof L)["en"]["why"] | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    setLang(detectInitialLang());
    const q = new URLSearchParams(window.location.search);
    // The one-time code doesn't stay in the address or the history.
    history.replaceState(null, "", window.location.pathname);
    const code = q.get("code");
    const state = q.get("state");
    const finish = code && state ? siteCall<{ name: string; tools: number }>({ op: "finish", code, state, iss: q.get("iss") ?? undefined }) : Promise.reject(new Error(q.get("error") === "access_denied" ? "denied" : "other"));
    finish.then(setDone, (e: Error) => setError(e.message in L.en.why ? (e.message as keyof (typeof L)["en"]["why"]) : "other"));
  }, []);
  const s = L[lang];
  return (
    <main dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} className="flex min-h-dvh items-center justify-center bg-white px-6 text-center dark:bg-black">
      <div role="status" className="max-w-sm">
        <h1 className="text-xl font-bold">{done ? s.ok.replace("{n}", `\u2068${done.name}\u2069`) : error ? s.failed : s.busy}</h1>
        {done && <p className="mt-3 text-[15px] leading-7">{s.tools.replace("{t}", String(done.tools))} {s.back}</p>}
        {error && <p className="mt-3 text-[15px] leading-7">{s.why[error]}</p>}
        {(done || error) && <Link href="/chat" className="mt-6 inline-flex min-h-11 items-center rounded-full bg-black px-6 text-sm font-semibold text-white dark:bg-white dark:text-black">{s.chat}</Link>}
      </div>
    </main>
  );
}
