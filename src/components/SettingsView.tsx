"use client";

import type React from "react";

import { THINKING_LEVELS, type ThinkingLevel } from "@/lib/agents";
import { t, type UILang } from "@/lib/i18n";
import type { MemoryItem } from "@/lib/agent/types";
import { Icon } from "./icons";

interface SettingsViewProps {
  /** Extra sections shown under the title (e.g. usage). */
  extra?: React.ReactNode;
  lang: UILang;
  thinking: ThinkingLevel;
  onSetThinking: (level: ThinkingLevel) => void;
  webSearch: boolean;
  onToggleWebSearch: () => void;
  onClearHistory: () => void;
  onSetLang: (lang: UILang) => void;
  theme: "light" | "dark";
  onSetTheme: (theme: "light" | "dark") => void;
  memoryOn: boolean;
  onToggleMemory: () => void;
  memories: MemoryItem[];
  onDeleteMemory: (id: string) => void;
}

const THINKING_LABEL_KEY: Record<ThinkingLevel, "thinkingMinimal" | "thinkingLow" | "thinkingMedium" | "thinkingHigh"> = {
  minimal: "thinkingMinimal",
  low: "thinkingLow",
  medium: "thinkingMedium",
  high: "thinkingHigh",
};

const THINKING_DESC_KEY: Record<ThinkingLevel, "thinkingMinimalDesc" | "thinkingLowDesc" | "thinkingMediumDesc" | "thinkingHighDesc"> = {
  minimal: "thinkingMinimalDesc",
  low: "thinkingLowDesc",
  medium: "thinkingMediumDesc",
  high: "thinkingHighDesc",
};

export function SettingsView({
  lang,
  thinking,
  onSetThinking,
  webSearch,
  onToggleWebSearch,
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
        aria-label={t(lang, "replySettings")}
        className="mt-5 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-black sm:p-5"
      >
        <h3 className="text-base font-bold">{t(lang, "replySettings")}</h3>

        <p className="mt-4 text-sm font-semibold">{t(lang, "thinkingLevel")}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">{t(lang, "thinkingSub")}</p>
        <div
          className="mt-2 grid grid-cols-4 gap-1.5"
          role="group"
          aria-label={t(lang, "thinkingLevel")}
        >
          {THINKING_LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              onClick={() => onSetThinking(level)}
              aria-pressed={thinking === level}
              className={`min-h-11 rounded-lg px-1 text-xs font-semibold transition sm:text-sm ${
                thinking === level
                  ? "bg-black text-white dark:bg-white dark:text-black"
                  : "border border-black/20 bg-white dark:border-white/20 dark:bg-black hover:bg-neutral-100 dark:hover:bg-neutral-900"
              }`}
            >
              {t(lang, THINKING_LABEL_KEY[level])}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">{t(lang, THINKING_DESC_KEY[thinking])}</p>

        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">{t(lang, "webSearch")}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
              {t(lang, "webSearchSub")}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={webSearch}
            aria-label={t(lang, "webSearch")}
            onClick={onToggleWebSearch}
            className={`relative h-6 w-11 shrink-0 rounded-full transition ${
              webSearch ? "bg-black" : "bg-neutral-300 dark:bg-neutral-700"
            }`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                webSearch ? "start-[22px]" : "start-0.5"
              }`}
            />
          </button>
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
        {memories.length === 0 ? (
          <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">{t(lang, "memoryEmpty")}</p>
        ) : (
          <ul className="mt-3 divide-y divide-black/10 rounded-xl border border-black/10 dark:divide-white/10 dark:border-white/10">
            {memories.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                <span className="min-w-0 text-sm leading-relaxed" dir="auto">
                  {m.text}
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
        )}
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
        <a href="/privacy" className="hover:text-black dark:hover:text-white">{t(lang, "privacyPolicy")}</a>
        <a href="/terms" className="hover:text-black dark:hover:text-white">{t(lang, "termsOfService")}</a>
      </p>
    </div>
  );
}