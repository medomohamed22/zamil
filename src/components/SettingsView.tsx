"use client";

import type React from "react";

import { useState } from "react";
import { THINKING_LEVELS, type ThinkingLevel } from "@/lib/agents";
import { t, type UILang } from "@/lib/i18n";
import type { MemoryItem } from "@/lib/agent/types";
import { DEFAULT_CHAT_MODEL, resolveChatModel } from "@/lib/meta/models";
import { Icon } from "./icons";

const DEFAULT_MODELS = [DEFAULT_CHAT_MODEL];

interface SettingsViewProps {
  /** Extra sections shown under the title (e.g. usage). */
  extra?: React.ReactNode;
  lang: UILang;
  mode: "live" | "demo" | null;
  model: string;
  aiKey: string;
  aiModel: string;
  thinking: ThinkingLevel;
  onSetThinking: (level: ThinkingLevel) => void;
  webSearch: boolean;
  onToggleWebSearch: () => void;
  onSaveAi: (key: string, model: string) => void;
  onClearAi: () => void;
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

function uniqueModels(list: string[]): string[] {
  return [...new Set(list.map((m) => m.trim()).filter((m) => m !== ""))];
}

export function SettingsView({
  lang,
  mode,
  model,
  aiKey,
  aiModel,
  thinking,
  onSetThinking,
  webSearch,
  onToggleWebSearch,
  onSaveAi,
  onClearAi,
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
  const [keyInput, setKeyInput] = useState(aiKey);
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<string[]>(() => uniqueModels([aiModel, ...DEFAULT_MODELS]));
  const [selectedModel, setSelectedModel] = useState(aiModel);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const options = uniqueModels([selectedModel, ...models]);

  async function refreshModels() {
    const key = keyInput.trim();
    if (!key) {
      setRefreshError(t(lang, "enterKeyFirst"));
      return;
    }
    setRefreshing(true);
    setRefreshError(null);
    setSavedMsg(null);
    try {
      const res = await fetch("/api/ai/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: key }),
      });
      const data = (await res.json()) as { models?: string[] };
      if (!res.ok || !Array.isArray(data.models) || data.models.length === 0) {
        throw new Error("load failed");
      }
      setModels(data.models);
      if (!data.models.includes(selectedModel)) {
        setSelectedModel(data.models.includes(DEFAULT_CHAT_MODEL) ? DEFAULT_CHAT_MODEL : data.models[0]);
      }
    } catch {
      setRefreshError(t(lang, "loadModelsError"));
    } finally {
      setRefreshing(false);
    }
  }

  function save() {
    const key = keyInput.trim();
    const chosen = resolveChatModel(selectedModel);
    onSaveAi(key, chosen);
    setModels((prev) => uniqueModels([chosen, ...prev]));
    setSavedMsg(key ? t(lang, "savedWithKey") : t(lang, "savedNoKey"));
  }

  function clear() {
    onClearAi();
    setKeyInput("");
    setSelectedModel(DEFAULT_CHAT_MODEL);
    setModels([...DEFAULT_MODELS]);
    setRefreshError(null);
    setSavedMsg(t(lang, "keyRemoved"));
  }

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
        aria-label={t(lang, "modelSection")}
        className="mt-5 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-black sm:p-5"
      >
        <h3 className="text-base font-bold">{t(lang, "modelSection")}</h3>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-neutral-500 dark:text-neutral-400">{t(lang, "provider")}</dt>
            <dd className="font-semibold">Meta Model API</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-neutral-500 dark:text-neutral-400">{t(lang, "modelLabel")}</dt>
            <dd className="font-semibold">{model}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-neutral-500 dark:text-neutral-400">{t(lang, "modeLabel")}</dt>
            <dd>
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  mode === "live" ? "bg-black text-white dark:bg-white dark:text-black" : "bg-neutral-100 text-black dark:bg-neutral-800 dark:text-white"
                }`}
              >
                {mode === "live"
                  ? t(lang, "live")
                  : mode === "demo"
                    ? t(lang, "demoMode")
                    : t(lang, "notConnected")}
              </span>
            </dd>
          </div>
        </dl>
        {mode !== "live" && (
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 p-3 text-sm leading-relaxed">
            <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {t(lang, "demoNote").split("META_API_KEY")[0]}
              <code className="rounded bg-white px-1.5 dark:bg-neutral-800 py-0.5 text-[13px] font-semibold">
                META_API_KEY
              </code>
              {t(lang, "demoNote").split("META_API_KEY")[1]}
            </span>
          </p>
        )}
      </section>

      <section
        aria-label={t(lang, "aiConnection")}
        className="mt-5 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-black sm:p-5"
      >
        <h3 className="text-base font-bold">{t(lang, "aiConnection")}</h3>
        <p className="mt-1 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
          {t(lang, "aiConnectionSub")}
        </p>

        <label htmlFor="ai-key" className="mt-4 block text-sm font-semibold">
          {t(lang, "apiKey")}
        </label>
        <div className="relative mt-1.5">
          <input
            id="ai-key"
            type={showKey ? "text" : "password"}
            value={keyInput}
            onChange={(e) => {
              setKeyInput(e.target.value);
              setSavedMsg(null);
            }}
            placeholder={t(lang, "apiKeyPlaceholder")}
            autoComplete="off"
            spellCheck={false}
            className="min-h-12 w-full rounded-xl border border-black/20 bg-white dark:border-white/20 dark:bg-black py-3 ps-4 pe-12 text-sm outline-none transition placeholder:text-neutral-500 dark:text-neutral-400 dark:placeholder:text-neutral-400 focus:ring-2 focus:ring-black dark:focus:ring-white"
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            aria-label={showKey ? t(lang, "hideKey") : t(lang, "showKey")}
            aria-pressed={showKey}
            className="absolute end-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-600 dark:text-neutral-400 transition hover:bg-neutral-100 dark:hover:bg-neutral-900"
          >
            <Icon name={showKey ? "eye-off" : "eye"} className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-3">
          <button
            type="button"
            onClick={refreshModels}
            disabled={refreshing}
            className="flex min-h-11 items-center gap-2 rounded-lg border border-black/20 bg-white dark:border-white/20 dark:bg-black px-4 text-sm font-semibold transition hover:bg-neutral-100 dark:hover:bg-neutral-900 disabled:cursor-default disabled:opacity-50"
          >
            <Icon name="refresh" className={`h-4 w-4 ${refreshing ? "animate-zamil-spin" : ""}`} />
            {refreshing ? t(lang, "loading") : t(lang, "refreshModels")}
          </button>
          {refreshError && (
            <p
              role="alert"
              className="mt-2 flex items-start gap-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 p-3 text-sm leading-relaxed"
            >
              <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{refreshError}</span>
            </p>
          )}
        </div>

        <label htmlFor="ai-model" className="mt-4 block text-sm font-semibold">
          {t(lang, "modelLabel")}
        </label>
        <select
          id="ai-model"
          value={selectedModel}
          onChange={(e) => {
            setSelectedModel(e.target.value);
            setSavedMsg(null);
          }}
          className="mt-1.5 min-h-12 w-full rounded-xl border border-black/20 bg-white dark:border-white/20 dark:bg-black px-3 text-sm outline-none transition focus:ring-2 focus:ring-black dark:focus:ring-white"
        >
          {options.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <p className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
          {t(lang, "modelId")} <code className="font-semibold text-black dark:text-white">{selectedModel}</code>
        </p>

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

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={save}
            className="min-h-11 rounded-lg bg-black px-5 text-sm font-semibold text-white dark:bg-white dark:text-black transition hover:bg-neutral-800 dark:hover:bg-neutral-200"
          >
            {t(lang, "save")}
          </button>
          <button
            type="button"
            onClick={clear}
            className="flex min-h-11 items-center gap-2 rounded-lg border border-black/20 bg-white dark:border-white/20 dark:bg-black px-4 text-sm font-semibold transition hover:bg-neutral-100 dark:hover:bg-neutral-900"
          >
            <Icon name="trash" className="h-4 w-4" />
            {t(lang, "removeKey")}
          </button>
        </div>
        {savedMsg && (
          <p role="status" className="mt-2.5 flex items-start gap-2 text-sm font-medium">
            <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{savedMsg}</span>
          </p>
        )}

        <p className="mt-4 text-sm text-neutral-500 dark:text-neutral-400">
          {t(lang, "activeModel")}{" "}
          <span className="font-semibold text-black dark:text-white">{model}</span> · {t(lang, "thinkingLabel")}{" "}
          <span className="font-semibold text-black dark:text-white">
            {t(lang, THINKING_LABEL_KEY[thinking])}
          </span>{" "}
          · {t(lang, "lastReply")}{" "}
          <span className="font-semibold text-black dark:text-white">
            {mode === "live"
              ? t(lang, "liveReply")
              : mode === "demo"
                ? t(lang, "demoReply")
                : t(lang, "notTested")}
          </span>
        </p>

        <p className="mt-3 flex items-start gap-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 p-3 text-sm leading-relaxed">
          <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t(lang, "keyNote")}</span>
        </p>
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