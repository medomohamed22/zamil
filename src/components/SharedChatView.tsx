"use client";

import Link from "next/link";
import type { SharedChat } from "@/lib/server/media";
import { isArabicText } from "@/lib/i18n";
import { MarkdownText } from "./Markdown";

/** Public, read-only view of a shared chat. */
export function SharedChatView({ chat }: { chat: SharedChat | null }) {
  const ar = chat ? isArabicText(chat.messages.map((m) => m.text).join(" ").slice(0, 400)) : true;
  const lang = ar ? "ar" : "en";
  return (
    <div dir={ar ? "rtl" : "ltr"} lang={lang} className="min-h-dvh bg-white dark:bg-black">
      <header className="sticky top-0 z-10 flex h-14 items-center justify-between border-b border-black/10 bg-white/90 px-4 backdrop-blur dark:border-white/10 dark:bg-black/90">
        <Link href="/" className="font-display text-2xl font-semibold">
          Zamil
        </Link>
        <Link href="/" className="rounded-full bg-black px-4 py-2 text-xs font-semibold text-white dark:bg-white dark:text-black">
          {ar ? "جرّب زميل" : "Try Zamil"}
        </Link>
      </header>
      {!chat ? (
        <p className="px-6 py-20 text-center text-sm text-neutral-500">
          {ar ? "هذا الرابط غير موجود أو انتهت صلاحيته (تُحفظ المشاركات 30 يومًا)." : "This link doesn't exist or has expired (shares are kept 30 days)."}
        </p>
      ) : (
        <main className="mx-auto max-w-3xl px-4 py-6">
          <h1 dir="auto" className="text-xl font-bold">{chat.title || (ar ? "محادثة مع زميل" : "A chat with Zamil")}</h1>
          <p className="mt-1 text-xs text-neutral-500">
            {new Date(chat.createdAt).toLocaleDateString(ar ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "long", year: "numeric" })}
          </p>
          <ul className="mt-6 space-y-6">
            {chat.messages.map((m, i) =>
              m.role === "user" ? (
                <li key={i} className="flex">
                  <p dir="auto" className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-3xl bg-black px-4 py-2.5 text-[15px] text-white dark:bg-white dark:text-black">
                    {m.text}
                  </p>
                </li>
              ) : (
                <li key={i}>
                  {m.text && <MarkdownText text={m.text} lang={lang} />}
                  {m.images && (
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {m.images.map((img) => (
                        // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                        <img key={img.url} src={img.url} alt={img.prompt} className="w-full rounded-xl border border-black/10" />
                      ))}
                    </div>
                  )}
                  {m.files && (
                    <ul className="mt-2 space-y-1">
                      {m.files.map((f) => (
                        <li key={f.url}>
                          <a href={f.url} className="text-sm font-semibold underline" dir="auto">
                            {f.name}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ),
            )}
          </ul>
        </main>
      )}
    </div>
  );
}
