"use client";

import { useEffect, useState } from "react";
import { fetchMe } from "@/lib/client/me";
import { piAuthHeader } from "@/lib/client/pi";
import { track } from "@/lib/client/track";
import type { AssistantRow } from "@/lib/assistants";
import type { UILang } from "@/lib/i18n";
import { goalAssistant, GOALS, WELCOME_TEXT, type GoalId } from "@/lib/welcome";
import { Icon } from "./icons";

/** A new user's first screen: one question, then examples that start the first chat. */
export function Welcome({
  lang,
  name,
  onAsk,
  onAssistant,
  onPlans,
  onDone,
}: {
  lang: UILang;
  name?: string;
  onAsk: (text: string) => void;
  onAssistant: (a: AssistantRow) => void;
  onPlans: () => void;
  /** Finished or skipped: don't show it again. */
  onDone: () => void;
}) {
  const s = WELCOME_TEXT[lang];
  const [goal, setGoal] = useState<GoalId | null>(null);
  const [paid, setPaid] = useState(false);
  const [state, setState] = useState<"" | "busy" | "failed">("");
  useEffect(() => {
    let alive = true;
    void fetchMe<{ user?: { tier?: string } }>(piAuthHeader())
      .then((me) => alive && setPaid(Boolean(me?.user?.tier && me.user.tier !== "free")))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!goal) {
    return (
      <div className="mx-auto flex min-h-full w-full max-w-xl flex-col justify-center px-1 py-6">
        <h1 className="text-center text-2xl font-bold leading-10" dir="auto">
          {s.hello}
          {name ? (lang === "ar" ? ` يا ${name}` : `, ${name}`) : ""} 👋
          <br />
          {s.ask}
        </h1>
        <p className="mt-1.5 text-center text-sm leading-6 text-neutral-500 dark:text-neutral-400">{s.hint}</p>
        <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {GOALS.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                track(`welcome_${g.id}`);
                setGoal(g.id);
              }}
              className="flex min-h-[84px] flex-col items-start justify-between gap-2 rounded-2xl border border-black/10 p-3.5 text-start transition hover:border-black/30 hover:bg-neutral-50 dark:border-white/15 dark:hover:bg-neutral-900"
            >
              <Icon name={g.icon} className="h-5 w-5" />
              <span className="text-sm font-semibold">{g.title[lang]}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            track("welcome_skip");
            onDone();
          }}
          className="mx-auto mt-4 min-h-11 px-6 text-sm font-semibold text-neutral-500 underline-offset-4 hover:underline dark:text-neutral-400"
        >
          {s.skip}
        </button>
      </div>
    );
  }

  const g = GOALS.find((x) => x.id === goal)!;
  const helper = goalAssistant(goal, lang);
  const add = async () => {
    if (!helper) return;
    setState("busy");
    try {
      const row = { ...helper, skills: [], file_ids: [] };
      const res = await fetch("/api/studio", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify({ action: "put_assistant", ...row }) });
      const d = (await res.json()) as { ok?: boolean; id?: string };
      if (!res.ok || !d.ok || !d.id) throw new Error();
      onDone();
      onAssistant({ ...row, id: d.id });
    } catch {
      setState("failed");
    }
  };
  return (
    <div className="mx-auto flex min-h-full w-full max-w-xl flex-col justify-center px-1 py-6">
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-black text-white dark:bg-white dark:text-black">
          <Icon name={g.icon} className="h-6 w-6" />
        </span>
        <h1 className="min-w-0 flex-1 text-xl font-bold">{g.title[lang]}</h1>
        <button type="button" onClick={() => setGoal(null)} className="min-h-10 rounded-full border border-black/15 px-4 text-xs font-semibold dark:border-white/20">
          {s.back}
        </button>
      </div>
      <p className="mt-5 text-sm font-semibold">{s.try}</p>
      <div className="mt-2 flex flex-col gap-2">
        {g.examples[lang].map((q) => (
          <button
            key={q}
            type="button"
            dir="auto"
            onClick={() => {
              track("welcome_example");
              onDone();
              onAsk(q);
            }}
            className="min-h-14 rounded-2xl border border-black/10 px-4 py-2.5 text-start text-[15px] font-semibold leading-6 transition hover:border-black/30 hover:bg-neutral-50 dark:border-white/15 dark:hover:bg-neutral-900"
          >
            {q}
          </button>
        ))}
      </div>
      <p className="mt-2.5 text-sm text-neutral-500 dark:text-neutral-400">{s.own}</p>
      {helper && (
        <div className="mt-5 rounded-2xl bg-neutral-100 p-4 dark:bg-neutral-900">
          <p className="text-sm font-bold">{s.assistant.replace("{n}", helper.name)}</p>
          <p className="mt-0.5 text-sm leading-6 text-neutral-600 dark:text-neutral-400">{helper.description}</p>
          {!paid && <p className="mt-1 text-xs leading-5 text-neutral-500 dark:text-neutral-400">{s.paid}</p>}
          {state === "failed" && <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{s.failed}</p>}
          <button
            type="button"
            disabled={state === "busy"}
            onClick={() => (paid ? void add() : onPlans())}
            className={`mt-3 min-h-10 rounded-full px-5 text-sm font-semibold disabled:opacity-50 ${paid ? "bg-black text-white dark:bg-white dark:text-black" : "border border-black/20 dark:border-white/25"}`}
          >
            {paid ? (state === "busy" ? s.adding : s.add) : s.plans}
          </button>
        </div>
      )}
    </div>
  );
}
