"use client";

import { AGENTS } from "@/lib/agents";
import { Icon } from "./icons";

interface SettingsViewProps {
  mode: "live" | "demo" | null;
  model: string;
  onClearHistory: () => void;
}

export function SettingsView({ mode, model, onClearHistory }: SettingsViewProps) {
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
              Demo mode — replies are generated locally on this device. Set{" "}
              <code className="rounded bg-white px-1.5 py-0.5 text-[13px] font-semibold">META_API_KEY</code>{" "}
              in the environment to connect the live model. The key is never stored in the code.
            </span>
          </p>
        )}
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
