"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import type { SkillRow } from "@/lib/client/tasks";
import type { UILang } from "@/lib/i18n";
import { Icon } from "./icons";

const L = {
  en: {
    name: "Name",
    desc: "When to use it",
    body: "Instructions",
    save: "Save",
    cancel: "Cancel",
    newTitle: "Save this method?",
    newHint: "Zamil wrote it from the work you just saw. Change anything, then save. Next time, just say its name.",
    better: "Improve this skill?",
    changed: "What changes",
    close: "Close",
  },
  ar: {
    name: "الاسم",
    desc: "متى تُستخدم",
    body: "التعليمات",
    save: "حفظ",
    cancel: "إلغاء",
    newTitle: "حفظ هذه الطريقة؟",
    newHint: "كتبها زميل من الشغل الذي رأيته الآن. عدّل ما تريد ثم احفظ، وفي المرة القادمة يكفي أن تذكر اسمها.",
    better: "تحسين هذه المهارة؟",
    changed: "ما الذي يتغيّر",
    close: "إغلاق",
  },
} as const;

const small = "min-h-10 rounded-full border border-black/15 px-5 text-sm font-semibold disabled:opacity-40 dark:border-white/20";
const field = "mt-1 w-full rounded-xl border border-black/15 bg-transparent px-3 py-2 text-sm font-normal outline-none focus:border-black/40 dark:border-white/20 dark:focus:border-white/40";

/** Name, purpose and instructions of one of the user's own skills. */
export function SkillForm({ skill, lang, lockName, onSave, onCancel }: { skill: SkillRow; lang: UILang; lockName?: boolean; onSave: (s: SkillRow) => Promise<void>; onCancel: () => void }) {
  const s = L[lang];
  const [v, setV] = useState(skill);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        void onSave(v).finally(() => setBusy(false));
      }}
    >
      <label className="block text-xs font-semibold">
        {s.name}
        <input required readOnly={lockName} maxLength={60} dir="auto" className={`${field} read-only:opacity-60`} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      </label>
      <label className="block text-xs font-semibold">
        {s.desc}
        <input maxLength={240} dir="auto" className={field} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
      </label>
      <label className="block text-xs font-semibold">
        {s.body}
        <textarea required rows={10} maxLength={8000} dir="auto" className={`${field} leading-6`} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} />
      </label>
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={`${small} border-transparent bg-black text-white dark:bg-white dark:text-black`}>
          {s.save}
        </button>
        <button type="button" className={small} onClick={onCancel}>
          {s.cancel}
        </button>
      </div>
    </form>
  );
}

/** What Zamil learned from a piece of work, for the user to read, change and approve. */
export function SkillSheet({ draft, lang, improve, onSave, onClose }: { draft: SkillRow & { change?: string }; lang: UILang; improve: boolean; onSave: (s: SkillRow) => Promise<void>; onClose: () => void }) {
  const s = L[lang];
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={improve ? s.better : s.newTitle} dir={lang === "ar" ? "rtl" : "ltr"} className="animate-zamil-sheet max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] dark:bg-neutral-950 sm:rounded-3xl">
        <div className="flex items-start gap-3">
          <h2 className="flex-1 text-lg font-bold">{improve ? s.better : s.newTitle}</h2>
          <button type="button" onClick={onClose} aria-label={s.close} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10">
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>
        {improve && draft.change ? (
          <p dir="auto" className="mb-4 mt-2 rounded-xl bg-neutral-100 px-3 py-2 text-sm leading-6 dark:bg-neutral-900">
            <b>{s.changed}:</b> {draft.change}
          </p>
        ) : (
          <p className="mb-4 mt-1 text-sm leading-6 text-neutral-600 dark:text-neutral-400">{s.newHint}</p>
        )}
        <SkillForm skill={draft} lang={lang} lockName={improve} onSave={onSave} onCancel={onClose} />
      </div>
    </div>,
    document.body,
  );
}
