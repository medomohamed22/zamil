"use client";

import type React from "react";

import { t, type UILang } from "@/lib/i18n";
import { MEMORY_KINDS, type MemoryItem } from "@/lib/agent/types";
import { Icon } from "./icons";

interface SettingsViewProps {
  /** Extra sections shown under the title (e.g. usage). */
  extra?: React.ReactNode;
  lang: UILang;
  onClearHistory: () => void;
  onSetLang: (lang: UILang) => void;
  theme: "light" | "dark";
  onSetTheme: (theme: "light" | "dark") => void;
  memoryOn: boolean;
  onToggleMemory: () => void;
  memories: MemoryItem[];
  onDeleteMemory: (id: string) => void;
}

export function SettingsView({
  lang,
  onClearHistory,
  onSetLang,
  theme,
  onSetTheme,
  memoryOn,
  onToggleMemory,
  memories,
  onDeleteMemory,
  extra,
}: SettingsViewProps) {
  // Memories about the user (project memories live in each project).
  const about = memories.filter((m) => !m.projectId);
  const grouped: Record<string, MemoryItem[]> = {};
  for (const m of about) (grouped[m.kind ?? "other"] ??= []).push(m);
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-8 pt-2">
      <h2 className="text-2xl font-bold">{t(lang, "settings")}</h2>
      <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">{t(lang, "settingsSub")}</p>
      {extra}

      <section
        aria-label={t(lang, "language")}
        className="mt-5 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-black sm:p-5"
      >
        <h3 className="text-base font-bold">{t(lang, "language")}</h3>
        <p className="mt-1 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">{t(lang, "languageSub")}</p>
        <div className="mt-3 flex gap-2" role="group" aria-label={t(lang, "language")}>
          {(["en", "ar"] as const).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => onSetLang(code)}
              aria-pressed={lang === code}
              className={`min-h-11 rounded-lg px-5 text-sm font-semibold transition ${
                lang === code
                  ? "bg-black text-white dark:bg-white dark:text-black"
                  : "border border-black/20 bg-white dark:border-white/20 dark:bg-black hover:bg-neutral-100 dark:hover:bg-neutral-900"
              }`}
            >
              {code === "en" ? t(lang, "english") : t(lang, "arabic")}
            </button>
          ))}
        </div>
      </section>

      <section
        aria-label={t(lang, "theme")}
        className="mt-5 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-black sm:p-5"
      >
        <h3 className="text-base font-bold">{t(lang, "theme")}</h3>
        <p className="mt-1 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">{t(lang, "themeSub")}</p>
        <div className="mt-3 flex gap-2" role="group" aria-label={t(lang, "theme")}>
          {(["light", "dark"] as const).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => onSetTheme(code)}
              aria-pressed={theme === code}
              className={`min-h-11 rounded-lg px-5 text-sm font-semibold transition ${
                theme === code
                  ? "bg-black text-white dark:bg-white dark:text-black"
                  : "border border-black/20 bg-white dark:border-white/20 dark:bg-black hover:bg-neutral-100 dark:hover:bg-neutral-900"
              }`}
            >
              {code === "light" ? t(lang, "themeLight") : t(lang, "themeDark")}
            </button>
          ))}
        </div>
      </section>



      <section
        aria-label={t(lang, "memorySection")}
        className="mt-5 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-black sm:p-5"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-base font-bold">
              <Icon name="brain" className="h-4 w-4" />
              {t(lang, "memorySection")}
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">{t(lang, "memoryNote")}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={memoryOn}
            aria-label={t(lang, "memorySection")}
            onClick={onToggleMemory}
            className={`relative h-6 w-11 shrink-0 rounded-full transition ${memoryOn ? "bg-black dark:bg-white" : "bg-neutral-300 dark:bg-neutral-700"}`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all dark:bg-black ${memoryOn ? "start-[22px]" : "start-0.5"}`}
            />
          </button>
        </div>
        {about.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">{t(lang, "memoryEmpty")}</p>
        ) : (
          <div className="mt-3 space-y-3">
            {MEMORY_KINDS.filter((k) => grouped[k]?.length).map((k) => (
              <div key={k}>
                <p className="mb-1.5 text-xs font-semibold text-neutral-500 dark:text-neutral-400">{t(lang, `memKind_${k}` as Parameters<typeof t>[1])}</p>
                <ul className="divide-y divide-black/10 rounded-xl border border-black/10 dark:divide-white/10 dark:border-white/10">
                  {grouped[k].map((m) => (
                    <li key={m.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                      <span className="min-w-0 text-sm leading-relaxed" dir="auto">
                        {m.text}
                        {m.source === "auto" && (
                          <span className="ms-2 rounded-full bg-neutral-100 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-neutral-500 dark:bg-neutral-900 dark:text-neutral-400">
                            {t(lang, "memoryAuto")}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteMemory(m.id)}
                        aria-label={t(lang, "memoryDelete")}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-500 transition hover:bg-black/5 hover:text-black dark:hover:bg-white/10 dark:hover:text-white"
                      >
                        <Icon name="trash" className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            {about.some((m) => m.source === "auto") && (
              <button
                type="button"
                onClick={() => about.filter((m) => m.source === "auto").forEach((m) => onDeleteMemory(m.id))}
                className="text-xs font-semibold text-neutral-500 underline underline-offset-2 hover:text-black dark:text-neutral-400 dark:hover:text-white"
              >
                {t(lang, "memoryClearAuto")}
              </button>
            )}
          </div>
        )}
        <p className="mt-3 text-xs text-neutral-500 dark:text-neutral-400">{t(lang, "memoryProjectsNote")}</p>
      </section>

      <section
        aria-label={t(lang, "historySection")}
        className="mt-5 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-black sm:p-5"
      >
        <h3 className="text-base font-bold">{t(lang, "historySection")}</h3>
        <p className="mt-1 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">{t(lang, "historyNote")}</p>
        <button
          type="button"
          onClick={onClearHistory}
          className="mt-3 flex min-h-11 items-center gap-2 rounded-lg border border-black/20 bg-white dark:border-white/20 dark:bg-black px-4 text-sm font-semibold transition hover:bg-neutral-100 dark:hover:bg-neutral-900"
        >
          <Icon name="trash" className="h-4 w-4" />
          {t(lang, "clearHistory")}
        </button>
      </section>

      <p className="mt-6 flex justify-center gap-4 pb-6 text-xs font-semibold text-neutral-500">
        <a href="/app" className="font-semibold text-black hover:underline dark:text-white">{lang === "ar" ? "تطبيق أندرويد" : "Android app"}</a>
        <a href="/privacy" className="hover:text-black dark:hover:text-white">{t(lang, "privacyPolicy")}</a>
        <a href="/terms" className="hover:text-black dark:hover:text-white">{t(lang, "termsOfService")}</a>
      </p>
    </div>
  );
}