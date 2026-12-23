"use client";

import { greeting, t, type UILang } from "@/lib/i18n";
import { ASSISTANT_ICONS, type ChatAssistant } from "@/lib/assistants";
import { Icon, type IconName } from "./icons";
import type { ToolHint } from "./ToolMenu";

export interface StarterCard {
  icon: IconName;
  title: { en: string; ar: string };
  /** Text put in the composer (the user finishes it). */
  prompt: { en: string; ar: string };
  hint?: ToolHint;
}

/** Ordered by what people use assistants for most (see PRODUCT_PLAN.md §1). */
export const STARTERS: StarterCard[] = [
  { icon: "pen", title: { en: "Write a message", ar: "اكتب رسالة" }, prompt: { en: "Write a polite message to ", ar: "اكتب رسالة مهذبة إلى " } },
  { icon: "sparkle", title: { en: "Design an image", ar: "صمّم صورة" }, prompt: { en: "Design a poster for ", ar: "صمّم بوستر لـ " }, hint: "image" },
  { icon: "graduation", title: { en: "Study with me", ar: "ذاكر معايا" }, prompt: { en: "Explain step by step: ", ar: "اشرح لي خطوة بخطوة: " }, hint: "study" },
  { icon: "heart", title: { en: "Health question", ar: "سؤال صحي" }, prompt: { en: "I have a health question: ", ar: "عندي سؤال صحي: " } },
  { icon: "file", title: { en: "Make a file", ar: "اعمل ملف" }, prompt: { en: "Make a PDF report about ", ar: "اعمل تقرير PDF عن " }, hint: "file" },
  { icon: "camera", title: { en: "Translate a photo", ar: "ترجم صورة" }, prompt: { en: "Translate the text in this photo: ", ar: "ترجم الكلام اللي في الصورة دي: " } },
];

export function StartScreen({
  lang,
  name,
  needsKey,
  onPick,
  onOpenSettings,
  children,
  assistant,
  onAsk,
}: {
  lang: UILang;
  name?: string;
  needsKey: boolean;
  onPick: (card: StarterCard) => void;
  onOpenSettings: () => void;
  /** Extra cards (e.g. the "Today" card). */
  children?: React.ReactNode;
  /** A chat with a specialised assistant: its name, purpose and suggested questions. */
  assistant?: ChatAssistant;
  onAsk?: (text: string) => void;
}) {
  if (assistant) {
    return (
      <div className="mx-auto flex min-h-full w-full max-w-xl flex-col items-center justify-center px-1 py-6 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-black text-white dark:bg-white dark:text-black">
          <Icon name={((ASSISTANT_ICONS as readonly string[]).includes(assistant.icon) ? assistant.icon : "sparkle") as IconName} className="h-7 w-7" />
        </span>
        <h1 dir="auto" className="mt-4 text-2xl font-bold">{assistant.name}</h1>
        <p dir="auto" className="mt-1.5 text-base leading-7 text-neutral-500 dark:text-neutral-400">{assistant.description}</p>
        <div className="mt-6 flex w-full flex-col gap-2">
          {assistant.starters.map((q) => (
            <button key={q} type="button" dir="auto" onClick={() => onAsk?.(q)} className="min-h-12 rounded-2xl border border-black/10 px-4 text-start text-sm font-semibold transition hover:border-black/25 hover:bg-neutral-50 dark:border-white/15 dark:hover:bg-neutral-900">
              {q}
            </button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col justify-center px-1 py-6">
      <h1 className="text-center text-[26px] font-bold leading-tight sm:text-3xl" dir="auto">
        {greeting(lang)}
        {name ? (lang === "ar" ? ` يا ${name}` : `, ${name}`) : ""}
      </h1>
      <p className="mt-2 text-center text-base text-neutral-500 dark:text-neutral-400">{t(lang, "greetingSub")}</p>

      {needsKey && (
        <div className="mt-6 rounded-2xl border border-black/10 bg-neutral-50 p-4 dark:border-white/15 dark:bg-neutral-900">
          <p className="flex items-center gap-2 text-sm font-bold">
            <Icon name="key" className="h-4 w-4" />
            {t(lang, "onboardTitle")}
          </p>
          <ol className="mt-2 list-decimal space-y-1 ps-5 text-sm text-neutral-600 dark:text-neutral-300">
            <li>{t(lang, "onboardStep1")}</li>
            <li>{t(lang, "onboardStep2")}</li>
            <li>{t(lang, "onboardStep3")}</li>
          </ol>
          <button
            type="button"
            onClick={onOpenSettings}
            className="mt-3 min-h-10 rounded-xl bg-black px-4 text-sm font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black"
          >
            {t(lang, "onboardCta")}
          </button>
        </div>
      )}

      {children}

      <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {STARTERS.map((c) => (
          <button
            key={c.title.en}
            type="button"
            onClick={() => onPick(c)}
            className="flex min-h-[72px] flex-col items-start gap-1.5 rounded-2xl border border-black/10 bg-white p-3 text-start transition hover:border-black/25 hover:bg-neutral-50 dark:border-white/15 dark:bg-black dark:hover:bg-neutral-900"
          >
            <Icon name={c.icon} className="h-5 w-5" />
            <span className="text-sm font-semibold" dir="auto">
              {lang === "ar" ? c.title.ar : c.title.en}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
