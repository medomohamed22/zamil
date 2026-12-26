"use client";

import { useRef, useState } from "react";
import { piAuthHeader } from "@/lib/client/pi";
import type { UILang } from "@/lib/i18n";
import { Icon } from "./icons";

const L = {
  en: {
    title: "Delete account",
    note: "Removes your Zamil account and everything saved with it.",
    open: "Delete my account and all my data",
    ask: "Delete everything for good?",
    lose: [
      "Chats, memory and projects",
      "Records, study cards, assistants, files and published pages",
      "Tasks, reminders and saved skills",
      "Your current pass, if you have one. Pi you paid can't be returned",
    ],
    apps: "Your connected apps are disconnected. Your Pi account and Pi Wallet are not affected.",
    stays: "Pictures, files and share links made by Zamil are deleted within 30 days of being made. If you use Zamil's Android app, sign out there too.",
    undo: "This can't be undone.",
    type: "Type {w} to confirm",
    word: "DELETE",
    cancel: "Cancel",
    yes: "Delete for good",
    working: "Deleting…",
    errors: {
      payment_open: "A payment is still being completed. Try again in an hour, so you don't lose it.",
      apps_failed: "Your connected apps couldn't be disconnected, so nothing was deleted. Try again in a moment.",
      rate_limited: "Too many tries. Wait an hour and try again.",
      other: "Your account wasn't deleted. Check your connection and try again.",
    },
  },
  ar: {
    title: "حذف الحساب",
    note: "يحذف حسابك في زميل وكل ما هو محفوظ معه.",
    open: "حذف حسابي وكل بياناتي",
    ask: "حذف كل شيء نهائيًا؟",
    lose: [
      "المحادثات والذاكرة والمشاريع",
      "السجلات وبطاقات المذاكرة والمساعدون والملفات والصفحات المنشورة",
      "المهام والتذكيرات والمهارات المحفوظة",
      "باقتك الحالية إن وُجدت، ولا يمكن استرجاع ما دفعته من Pi",
    ],
    apps: "تُفصل تطبيقاتك المتصلة. لا يتأثر حسابك في Pi ولا محفظتك.",
    stays: "الصور والملفات وروابط المشاركة التي صنعها زميل تُحذف خلال 30 يومًا من إنشائها. إذا كنت تستخدم تطبيق زميل لأندرويد فسجّل الخروج منه أيضًا.",
    undo: "لا يمكن التراجع عن هذه الخطوة.",
    type: "اكتب {w} للتأكيد",
    word: "حذف",
    cancel: "إلغاء",
    yes: "حذف نهائي",
    working: "جارٍ الحذف…",
    errors: {
      payment_open: "هناك عملية دفع لم تكتمل بعد. حاول بعد ساعة حتى لا تخسرها.",
      apps_failed: "تعذّر فصل تطبيقاتك المتصلة، لذلك لم يُحذف أي شيء. حاول بعد قليل.",
      rate_limited: "محاولات كثيرة. انتظر ساعة ثم حاول مرة أخرى.",
      other: "لم يُحذف حسابك. تأكد من الاتصال ثم حاول مرة أخرى.",
    },
  },
} as const;

/** Settings → the last section: delete the account, after a clear list and a typed word. */
export function DeleteAccount({ lang, onDeleted }: { lang: UILang; onDeleted: () => Promise<void> }) {
  const s = L[lang];
  const dialog = useRef<HTMLDialogElement>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = typed.trim().toUpperCase() === s.word;

  async function remove() {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/account/delete", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify({ confirm: "DELETE" }) }).catch(() => null);
    if (res?.ok) {
      await onDeleted();
      window.location.replace("/");
      return;
    }
    const code = ((await res?.json().catch(() => null)) as { error?: string } | null | undefined)?.error ?? "other";
    setError(code in s.errors ? s.errors[code as keyof typeof s.errors] : s.errors.other);
    setBusy(false);
  }

  return (
    <section aria-label={s.title} className="mt-5 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-black sm:p-5">
      <h3 className="text-base font-bold">{s.title}</h3>
      <p className="mt-1 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">{s.note}</p>
      <button
        type="button"
        onClick={() => {
          setTyped("");
          setError(null);
          dialog.current?.showModal();
        }}
        className="mt-3 flex min-h-11 items-center gap-2 rounded-lg border border-red-300 px-4 text-sm font-semibold text-red-700 transition hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
      >
        <Icon name="trash" className="h-4 w-4" />
        {s.open}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="delete-account-title"
        onCancel={(e) => busy && e.preventDefault()}
        className="m-auto max-h-[92dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-3xl bg-white p-5 text-black shadow-2xl backdrop:bg-black/50 dark:bg-neutral-950 dark:text-white"
      >
        <h2 id="delete-account-title" className="text-xl font-bold">{s.ask}</h2>
        <ul className="mt-3 space-y-2 text-sm leading-6">
          {s.lose.map((x) => (
            <li key={x} className="flex items-start gap-2">
              <Icon name="close" className="mt-1 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <span>{x}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm leading-6">{s.apps}</p>
        <p className="mt-2 text-xs leading-5 text-neutral-500 dark:text-neutral-400">{s.stays}</p>
        <p className="mt-3 text-sm font-bold">{s.undo}</p>
        <label className="mt-3 block text-sm font-semibold">
          {s.type.split("{w}")[0]}
          <bdi className="rounded bg-neutral-100 px-1.5 py-0.5 dark:bg-neutral-800">{s.word}</bdi>
          {s.type.split("{w}")[1]}
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            disabled={busy}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="mt-2 block min-h-12 w-full rounded-xl border border-black/20 bg-transparent px-4 text-base dark:border-white/25"
          />
        </label>
        {error && <p role="alert" className="mt-3 text-sm leading-6 text-red-700 dark:text-red-400">{error}</p>}
        <div className="mt-4 flex gap-2.5">
          <button type="button" disabled={busy} onClick={() => dialog.current?.close()} className="min-h-12 flex-1 rounded-full border border-black/20 px-4 text-[15px] font-bold disabled:opacity-60 dark:border-white/25">{s.cancel}</button>
          <button type="button" disabled={!ready || busy} onClick={() => void remove()} className="min-h-12 flex-1 rounded-full bg-red-600 px-4 text-[15px] font-bold text-white disabled:opacity-40">{busy ? s.working : s.yes}</button>
        </div>
      </dialog>
    </section>
  );
}
