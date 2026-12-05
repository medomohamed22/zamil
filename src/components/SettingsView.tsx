"use client";

import { useState } from "react";
import { AGENTS } from "@/lib/agents";
import { Icon } from "./icons";

const DEFAULT_MODELS = ["muse-ember"];

interface SettingsViewProps {
  mode: "live" | "demo" | null;
  model: string;
  aiKey: string;
  aiModel: string;
  webSearch: boolean;
  onToggleWebSearch: () => void;
  onSaveAi: (key: string, model: string) => void;
  onClearAi: () => void;
  onClearHistory: () => void;
}

function uniqueModels(list: string[]): string[] {
  return [...new Set(list.map((m) => m.trim()).filter((m) => m !== ""))];
}

export function SettingsView({
  mode,
  model,
  aiKey,
  aiModel,
  webSearch,
  onToggleWebSearch,
  onSaveAi,
  onClearAi,
  onClearHistory,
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
      setRefreshError("Enter your API key first.");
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
      if (!data.models.includes(selectedModel)) setSelectedModel(data.models[0]);
    } catch {
      setRefreshError("Couldn't load models — check your key and try again.");
    } finally {
      setRefreshing(false);
    }
  }

  function save() {
    const key = keyInput.trim();
    const chosen = selectedModel.trim() || "muse-ember";
    onSaveAi(key, chosen);
    setModels((prev) => uniqueModels([chosen, ...prev]));
    setSavedMsg(
      key ? "Saved — chats will now use your key." : "Saved — no key set, chats stay in demo mode.",
    );
  }

  function clear() {
    onClearAi();
    setKeyInput("");
    setSelectedModel("muse-ember");
    setModels([...DEFAULT_MODELS]);
    setRefreshError(null);
    setSavedMsg("Key removed — chats are back in demo mode.");
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-2 lg:pb-8">
      <h2 className="text-2xl font-bold">Settings</h2>
      <p className="mt-1 text-sm text-neutral-500">Model, mode and your agent team.</p>

      <section aria-label="Model" className="mt-5 rounded-2xl border border-black/10 bg-white p-4 sm:p-5">
        <h3 className="text-base font-bold">Model</h3>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-neutral-500">Provider</dt>
            <dd className="font-semibold">Meta Model API</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-neutral-500">Model</dt>
            <dd className="font-semibold">{model}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-neutral-500">Mode</dt>
            <dd>
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  mode === "live" ? "bg-black text-white" : "bg-neutral-100 text-black"
                }`}
              >
                {mode === "live" ? "Live" : mode === "demo" ? "Demo mode" : "Not connected yet"}
              </span>
            </dd>
          </div>
        </dl>
        {mode !== "live" && (
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-neutral-100 p-3 text-sm leading-relaxed">
            <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Demo mode — replies are generated locally on this device. Add your key in AI
              Connection below, or set{" "}
              <code className="rounded bg-white px-1.5 py-0.5 text-[13px] font-semibold">META_API_KEY</code>{" "}
              in the environment. The key is never stored in the code.
            </span>
          </p>
        )}
      </section>

      <section
        aria-label="AI Connection"
        className="mt-5 rounded-2xl border border-black/10 bg-white p-4 sm:p-5"
      >
        <h3 className="text-base font-bold">AI Connection</h3>
        <p className="mt-1 text-sm leading-relaxed text-neutral-500">
          Use your own Meta API key to chat with the live model — no server setup needed.
        </p>

        <label htmlFor="ai-key" className="mt-4 block text-sm font-semibold">
          API key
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
            placeholder="Paste your Meta API key"
            autoComplete="off"
            spellCheck={false}
            className="min-h-12 w-full rounded-xl border border-black/20 bg-white py-3 pl-4 pr-12 text-sm outline-none transition placeholder:text-neutral-500 focus:ring-2 focus:ring-black"
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            aria-label={showKey ? "Hide API key" : "Show API key"}
            aria-pressed={showKey}
            className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-600 transition hover:bg-neutral-100"
          >
            <Icon name={showKey ? "eye-off" : "eye"} className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-3">
          <button
            type="button"
            onClick={refreshModels}
            disabled={refreshing}
            className="flex min-h-11 items-center gap-2 rounded-lg border border-black/20 bg-white px-4 text-sm font-semibold transition hover:bg-neutral-100 disabled:cursor-default disabled:opacity-50"
          >
            <Icon
              name="refresh"
              className={`h-4 w-4 ${refreshing ? "animate-zamil-spin" : ""}`}
            />
            {refreshing ? "Loading..." : "Refresh models"}
          </button>
          {refreshError && (
            <p
              role="alert"
              className="mt-2 flex items-start gap-2 rounded-xl bg-neutral-100 p-3 text-sm leading-relaxed"
            >
              <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{refreshError}</span>
            </p>
          )}
        </div>

        <label htmlFor="ai-model" className="mt-4 block text-sm font-semibold">
          Model
        </label>
        <select
          id="ai-model"
          value={selectedModel}
          onChange={(e) => {
            setSelectedModel(e.target.value);
            setSavedMsg(null);
          }}
          className="mt-1.5 min-h-12 w-full rounded-xl border border-black/20 bg-white px-3 text-sm outline-none transition focus:ring-2 focus:ring-black"
        >
          {options.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <p className="mt-1.5 text-xs text-neutral-500">
          Model id: <code className="font-semibold text-black">{selectedModel}</code>
        </p>

        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Web search</p>
            <p className="mt-0.5 text-xs leading-relaxed text-neutral-500">
              Let the live model search the web and cite its sources.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={webSearch}
            aria-label="Web search"
            onClick={onToggleWebSearch}
            className={`relative h-6 w-11 shrink-0 rounded-full transition ${
              webSearch ? "bg-black" : "bg-neutral-300"
            }`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                webSearch ? "left-[22px]" : "left-0.5"
              }`}
            />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={save}
            className="min-h-11 rounded-lg bg-black px-5 text-sm font-semibold text-white transition hover:bg-neutral-800"
          >
            Save
          </button>
          <button
            type="button"
            onClick={clear}
            className="flex min-h-11 items-center gap-2 rounded-lg border border-black/20 bg-white px-4 text-sm font-semibold transition hover:bg-neutral-100"
          >
            <Icon name="trash" className="h-4 w-4" />
            Remove key
          </button>
        </div>
        {savedMsg && (
          <p role="status" className="mt-2.5 flex items-start gap-2 text-sm font-medium">
            <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{savedMsg}</span>
          </p>
        )}

        <p className="mt-4 text-sm text-neutral-500">
          Active model: <span className="font-semibold text-black">{model}</span> · Last reply:{" "}
          <span className="font-semibold text-black">
            {mode === "live" ? "Live" : mode === "demo" ? "Demo" : "Not tested yet"}
          </span>
        </p>

        <p className="mt-3 flex items-start gap-2 rounded-xl bg-neutral-100 p-3 text-sm leading-relaxed">
          <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Your key is stored only in this browser and is sent only to this site&apos;s server to
            call Meta&apos;s API.
          </span>
        </p>
      </section>

      <section aria-label="Your agents" className="mt-5 rounded-2xl border border-black/10 bg-white p-4 sm:p-5">
        <h3 className="text-base font-bold">Your agents</h3>
        <ul className="mt-3 divide-y divide-black/10">
          {AGENTS.map((agent) => (
            <li key={agent.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-neutral-100">
                <Icon name="bot" className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold">{agent.name}</p>
                <p className="text-sm text-neutral-500">{agent.role}</p>
                <p className="mt-0.5 text-sm leading-relaxed text-neutral-600">{agent.description}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Chat history" className="mt-5 rounded-2xl border border-black/10 bg-white p-4 sm:p-5">
        <h3 className="text-base font-bold">Chat history</h3>
        <p className="mt-1 text-sm leading-relaxed text-neutral-500">
          Chats are stored only in this browser (localStorage). Clearing them cannot be undone.
        </p>
        <button
          type="button"
          onClick={onClearHistory}
          className="mt-3 flex min-h-11 items-center gap-2 rounded-lg border border-black/20 bg-white px-4 text-sm font-semibold transition hover:bg-neutral-100"
        >
          <Icon name="trash" className="h-4 w-4" />
          Clear all chat history
        </button>
      </section>
    </div>
  );
}
