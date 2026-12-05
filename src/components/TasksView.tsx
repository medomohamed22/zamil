"use client";

import { useState } from "react";
import type { AgentTask } from "@/lib/agents";
import { startedText, t, taskProgressLine, type UILang } from "@/lib/i18n";
import { StepIcon } from "./ChatPanel";
import { Icon } from "./icons";

interface TasksViewProps {
  lang: UILang;
  tasks: AgentTask[];
}

export function TasksView({ lang, tasks }: TasksViewProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const sorted = [...tasks].sort((a, b) => {
    if (a.status !== b.status) return a.status === "in-progress" ? -1 : 1;
    return b.createdAt - a.createdAt;
  });

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-8 pt-2">
      <h2 className="text-2xl font-bold">{t(lang, "tasks")}</h2>
      <p className="mt-1 text-sm text-neutral-500">{t(lang, "tasksSubtitle")}</p>
      {sorted.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-black/10 bg-white p-6 text-center">
          <p className="font-bold">{t(lang, "noTasks")}</p>
          <p className="mt-1 text-sm text-neutral-500">{t(lang, "noTasksSub")}</p>
        </div>
      ) : (
        <ul className="mt-5 space-y-3">
          {sorted.map((task) => {
            const done = task.status === "completed";
            return (
              <li
                key={task.id}
                className="rounded-2xl border border-black/10 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.06)] sm:p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-base font-bold leading-snug" dir="auto">
                      {task.title}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                      done ? "bg-black text-white" : "bg-neutral-100 text-black"
                    }`}
                  >
                    {done ? t(lang, "completed") : t(lang, "inProgress")}
                  </span>
                </div>
                <div
                  className="mt-3.5 h-2.5 w-full overflow-hidden rounded-full bg-neutral-200"
                  role="progressbar"
                  aria-valuenow={task.progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${task.title} progress`}
                >
                  <div
                    className="h-full rounded-full bg-black transition-all duration-700"
                    style={{ width: `${task.progress}%` }}
                  />
                </div>
                <p className="mt-2 text-sm text-neutral-600">
                  {taskProgressLine(lang, task.progress, task.stepsDone, task.stepsTotal)}
                  {task.estimate && !done ? ` · ${task.estimate}` : ""}
                </p>
                <p className="mt-1 text-xs text-neutral-500">{startedText(lang, task.createdAt)}</p>
                {task.steps.length > 0 && (
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() => setOpenId(openId === task.id ? null : task.id)}
                      aria-expanded={openId === task.id}
                      className="flex items-center gap-1.5 text-xs font-semibold transition hover:underline"
                    >
                      <Icon
                        name="chevron-right"
                        className={`h-3.5 w-3.5 transition-transform ${
                          openId === task.id ? "rotate-90" : ""
                        }`}
                      />
                      {openId === task.id ? t(lang, "hideSteps") : t(lang, "showSteps")}
                    </button>
                    {openId === task.id && (
                      <ul className="mt-2.5 space-y-2.5 border-t border-black/10 pt-3">
                        {task.steps.map((step) => (
                          <li key={step.id} className="flex items-start gap-3">
                            <StepIcon status={step.status} />
                            <div className="min-w-0">
                              <p className="text-sm font-medium leading-snug" dir="auto">
                                {step.label}
                              </p>
                              {step.detail && (
                                <p className="mt-0.5 text-xs text-neutral-500">{step.detail}</p>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
