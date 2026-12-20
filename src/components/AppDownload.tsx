"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { inPiBrowser, openExternal } from "@/lib/client/pi";
import { Icon, type IconName } from "./icons";

/** The APK is published as a GitHub release; this link always points to the newest one. */
const APK_URL = "https://github.com/medomohamed22/zamil/releases/latest/download/zamil.apk";

const COPY = {
  en: {
    title: "Zamil for Android",
    lead: "Everything from the website, as a real Android app: faster, with voice, notifications and your phone's features.",
    download: "Download for Android",
    note: "Android 8 or newer · free · signs in with your Pi account",
    stepsTitle: "Install in three steps",
    steps: [
      "Tap Download and open the file when it finishes.",
      "If Android asks, allow installing apps from your browser (only this once).",
      "Open Zamil and sign in with Pi — your chats are already there.",
    ],
    featuresTitle: "Made for your phone",
    features: [
      ["mic", "Talk to Zamil", "Voice typing and live voice chat with Android's own speech — Arabic included."],
      ["clock", "Notifications", "Know when a long reply is ready or an action needs your approval."],
      ["share", "Share to Zamil", "Send a photo, PDF or text from any app straight into a new chat."],
      ["key", "Fingerprint lock", "Lock Zamil with your fingerprint or face, and hide chats from screenshots."],
      ["download", "Save anywhere", "Images go to your gallery, files to the folder you choose."],
      ["sparkle", "Shortcuts", "Long-press the icon for a new chat, voice or an image."],
    ] as [IconName, string, string][],
    piNote: "In the Pi Browser, the download opens in your phone's browser.",
    back: "Back to Zamil",
    lang: "العربية",
  },
  ar: {
    title: "زميل لأندرويد",
    lead: "كل ما في الموقع، كتطبيق أندرويد حقيقي: أسرع، مع الصوت والإشعارات ومميزات هاتفك.",
    download: "تحميل لأندرويد",
    note: "أندرويد 8 أو أحدث · مجاني · تسجيل الدخول بحساب Pi",
    stepsTitle: "التثبيت في ثلاث خطوات",
    steps: [
      "اضغط تحميل وافتح الملف بعد انتهائه.",
      "إذا طلب أندرويد، اسمح بتثبيت التطبيقات من المتصفح (مرة واحدة فقط).",
      "افتح زميل وسجّل الدخول بـ Pi — ستجد محادثاتك كما هي.",
    ],
    featuresTitle: "مصمم لهاتفك",
    features: [
      ["mic", "تحدث مع زميل", "الكتابة بالصوت والمحادثة الصوتية بمحرك أندرويد نفسه — والعربية مدعومة."],
      ["clock", "الإشعارات", "اعرف متى يجهز رد طويل أو تحتاج عملية إلى موافقتك."],
      ["share", "شارك إلى زميل", "أرسل صورة أو PDF أو نصًا من أي تطبيق مباشرة إلى محادثة جديدة."],
      ["key", "القفل بالبصمة", "اقفل زميل ببصمتك أو وجهك، وأخفِ المحادثات من لقطات الشاشة."],
      ["download", "احفظ أينما تريد", "الصور إلى المعرض، والملفات إلى المجلد الذي تختاره."],
      ["sparkle", "اختصارات", "اضغط مطولًا على الأيقونة لمحادثة جديدة أو صوت أو صورة."],
    ] as [IconName, string, string][],
    piNote: "في متصفح Pi، يُفتح التحميل في متصفح هاتفك.",
    back: "العودة إلى زميل",
    lang: "English",
  },
};

export function AppDownload() {
  const [lang, setLang] = useState<"en" | "ar">("en");
  const [pi, setPi] = useState(false);
  useEffect(() => {
    // Language and Pi Browser are only known in the browser.
    /* eslint-disable react-hooks/set-state-in-effect */
    setLang(localStorage.getItem("zamil-ui-lang") === "ar" || navigator.language.startsWith("ar") ? "ar" : "en");
    setPi(inPiBrowser());
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  const c = COPY[lang];
  return (
    <main dir={lang === "ar" ? "rtl" : "ltr"} className="min-h-dvh bg-white text-black dark:bg-black dark:text-white">
      <div className="mx-auto flex max-w-3xl flex-col gap-12 px-5 py-10 sm:py-16">
        <div className="flex items-center justify-between">
          <Link href="/chat" className="font-display text-2xl font-semibold">
            Zamil
          </Link>
          <button type="button" onClick={() => setLang(lang === "ar" ? "en" : "ar")} className="rounded-full border border-black/15 px-4 py-1.5 text-sm font-semibold dark:border-white/20">
            {c.lang}
          </button>
        </div>
        <section className="flex flex-col items-center gap-5 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- static app icon */}
          <img src="/icon-512.png" alt="" width={96} height={96} className="h-24 w-24 rounded-[22px] shadow-lg" />
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">{c.title}</h1>
          <p className="max-w-xl text-lg text-neutral-600 dark:text-neutral-400">{c.lead}</p>
          <a
            href={APK_URL}
            onClick={(e) => {
              if (pi) {
                e.preventDefault();
                void openExternal(APK_URL);
              }
            }}
            className="mt-2 inline-flex min-h-14 items-center gap-3 rounded-full bg-black px-8 text-base font-semibold text-white transition active:scale-95 dark:bg-white dark:text-black"
          >
            <Icon name="download" className="h-5 w-5" />
            {c.download}
          </a>
          <p className="text-sm text-neutral-500">{c.note}</p>
          {pi && <p className="text-sm text-neutral-500">{c.piNote}</p>}
        </section>
        <section className="rounded-3xl border border-black/10 p-6 dark:border-white/15">
          <h2 className="mb-4 text-lg font-bold">{c.stepsTitle}</h2>
          <ol className="flex flex-col gap-3">
            {c.steps.map((s, i) => (
              <li key={i} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black text-sm font-bold text-white dark:bg-white dark:text-black">{i + 1}</span>
                <span className="pt-0.5 text-[15px] leading-relaxed">{s}</span>
              </li>
            ))}
          </ol>
        </section>
        <section>
          <h2 className="mb-5 text-2xl font-bold">{c.featuresTitle}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {c.features.map(([icon, title, body]) => (
              <div key={title} className="flex gap-4 rounded-2xl border border-black/10 p-4 dark:border-white/15">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral-100 dark:bg-neutral-900">
                  <Icon name={icon} className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-semibold">{title}</p>
                  <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">{body}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
        <Link href="/chat" className="self-center text-sm font-semibold underline">
          {c.back}
        </Link>
      </div>
    </main>
  );
}
