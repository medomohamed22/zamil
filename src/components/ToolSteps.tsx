"use client";

import { useEffect, useState } from "react";
import type { TodoItem, ToolStep } from "@/lib/agent/types";
import { t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";
import { toolLabel } from "@/lib/client/toolLabels";

export { toolLabel };

function StatusIcon({ status }: { status: ToolStep["status"] }) {
  if (status === "running") {
    return (
      <svg viewBox="0 0 24 24" className="animate-zamil-spin h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
        <circle cx="12" cy="12" r="9" strokeDasharray="4 5" strokeLinecap="round" />
      </svg>
    );
  }
  if (status === "error") return <Icon name="alert" className="h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />;
  return <Icon name="check" className="h-3.5 w-3.5 shrink-0" />;
}

/**
 * The list of tool calls behind a reply. Collapsed to one summary line
 * once the turn is done; open while tools are running.
 */
function secs(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  return s < 10 ? `${s.toFixed(1)}s` : `${Math.round(s)}s`;
}

export function ToolSteps({ steps, lang, live }: { steps: ToolStep[]; lang: UILang; live: boolean }) {
  const [open, setOpen] = useState(false);
  const running = steps.some((s) => s.status === "running");
  // Tick once a second while a step runs, so the elapsed time stays live.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);
  if (steps.length === 0) return null;
  const first = steps.find((s) => s.startedAt)?.startedAt;
  const last = Math.max(0, ...steps.map((s) => s.endedAt ?? (s.status === "running" ? now : 0)));
  const total = first && last ? secs(last - first) : "";
  // Open for the whole live turn (no jump while the reply streams), then
  // folds away smoothly once it's done.
  const expanded = open || live;
  const summary =
    lang === "ar"
      ? `استخدم ${steps.length === 1 ? "أداة واحدة" : steps.length === 2 ? "أداتين" : `${steps.length} أدوات`}`
      : `Used ${steps.length} tool${steps.length === 1 ? "" : "s"}`;

  return (
    <div className="mt-1.5 text-xs text-neutral-600 dark:text-neutral-300">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={expanded}
        className="flex min-h-7 items-center gap-1.5 rounded-md font-semibold transition hover:text-black dark:hover:text-white"
      >
        {running ? <StatusIcon status="running" /> : <Icon name="sparkle" className="h-3.5 w-3.5" />}
        <span dir="auto" className={running ? "zamil-text-shimmer" : ""}>{running ? t(lang, "working") : summary}</span>
        {total && <span className="font-normal tabular-nums text-neutral-400">· {total}</span>}
        <Icon name="chevron-down" className={`h-3.5 w-3.5 transition ${expanded ? "rotate-180" : ""}`} />
      </button>
      <div className={`zamil-collapse ${expanded ? "is-open" : ""}`} aria-hidden={!expanded}>
        <div className="min-h-0 overflow-hidden">
        <ol className="mt-1 space-y-1 border-s-2 border-black/10 ps-3 dark:border-white/15">
          {steps.map((step) => {
            const { icon, label, showDetail } = toolLabel(step.name, lang, step.detail);
            return (
              <li key={step.id} className="animate-zamil-rise flex items-start gap-1.5">
                <span key={step.status} className={step.status === "running" ? "" : "animate-zamil-pop"}>
                  <StatusIcon status={step.status} />
                </span>
                <Icon name={icon} className="mt-px h-3.5 w-3.5 shrink-0 opacity-70" />
                <span className="min-w-0" dir="auto">
                  <span className={`font-medium ${step.status === "running" ? "zamil-text-shimmer" : ""}`}>{label}</span>
                  {showDetail && step.detail && <span className="text-neutral-500 dark:text-neutral-400"> · {step.detail}</span>}
                  {step.startedAt && (
                    <span className="ms-1 tabular-nums text-neutral-400">
                      {secs((step.endedAt ?? (step.status === "running" ? now : step.startedAt)) - step.startedAt)}
                    </span>
                  )}
                  {step.status === "error" && step.summary && (
                    <span className="block text-red-600 dark:text-red-400">{step.summary}</span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
        </div>
      </div>
    </div>
  );
}

/** The agent's live task plan (todo_write), shown as a checklist. */
export function TodoList({ todos, lang, live }: { todos: TodoItem[]; lang: UILang; live: boolean }) {
  if (todos.length === 0) return null;
  const done = todos.filter((t) => t.status === "completed").length;
  return (
    <div className="mt-2 rounded-xl border border-black/10 bg-white px-3 py-2.5 dark:border-white/10 dark:bg-black">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
        <Icon name="list" className="h-3.5 w-3.5" />
        <span dir="auto">
          {t(lang, "plan")} · {done}/{todos.length}
        </span>
      </p>
      <ol className="mt-1.5 space-y-1">
        {todos.map((item, i) => (
          <li key={i} className="flex items-start gap-2 text-sm">
            {item.status === "completed" ? (
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded bg-black text-white dark:bg-white dark:text-black">
                <Icon name="check" className="h-3 w-3" />
              </span>
            ) : live && item.status === "in_progress" ? (
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                <StatusIcon status="running" />
              </span>
            ) : (
              <span className="mt-0.5 h-4 w-4 shrink-0 rounded border-2 border-black/25 dark:border-white/30" />
            )}
            <span
              dir="auto"
              className={item.status === "completed" ? "text-neutral-400 line-through dark:text-neutral-500" : live && item.status === "in_progress" ? "font-medium" : ""}
            >
              {item.content}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
