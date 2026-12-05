"use client";

import { useState } from "react";
import { getAgent, type AgentTask } from "@/lib/agents";
import { timeAgo } from "./ActivityPanel";
import { StepIcon } from "./ChatPanel";
import { Icon } from "./icons";

interface TasksViewProps {
  tasks: AgentTask[];
}

export function TasksView({ tasks }: TasksViewProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const sorted = [...tasks].sort((a, b) => {
    if (a.status !== b.status) return a.status === "in-progress" ? -1 : 1;
    return b.createdAt - a.createdAt;
  });

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-2 lg:pb-8">
      <h2 className="text-2xl font-bold">Tasks</h2>
      <p className="mt-1 text-sm text-neutral-500">
        Every task your agents are working on, across the whole team.
      </p>
      {sorted.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-black/10 bg-white p-6 text-center">
          <p className="font-bold">No tasks yet</p>
          <p className="mt-1 text-sm text-neutral-500">
            Ask any agent to do something and it will show up here.
          </p>
        </div>
      ) : (
        <ul className="mt-5 space-y-3">
          {sorted.map((task) => {
            const agent = getAgent(task.agentId);
            const done = task.status === "completed";
            return (
              <li
                key={task.id}
                className="rounded-2xl border border-black/10 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.06)] sm:p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-base font-bold leading-snug">{task.title}</p>
                    <p className="mt-0.5 text-sm text-neutral-500">
                      {agent.name} · {agent.role}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                      done ? "bg-black text-white" : "bg-neutral-100 text-black"
                    }`}
                  >
                    {done ? "Completed" : "In progress"}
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
                  {task.progress}% complete · {task.stepsDone} of {task.stepsTotal} steps done
                  {task.estimate && !done ? ` · ${task.estimate}` : ""}
                </p>
                <p className="mt-1 text-xs text-neutral-500">Started {timeAgo(task.createdAt)}</p>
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
                      {openId === task.id ? "Hide steps" : "Show steps"}
                    </button>
                    {openId === task.id && (
                      <ul className="mt-2.5 space-y-2.5 border-t border-black/10 pt-3">
                        {task.steps.map((step) => (
                          <li key={step.id} className="flex items-start gap-3">
                            <StepIcon status={step.status} />
                            <div className="min-w-0">
                              <p className="text-sm font-medium leading-snug">{step.label}</p>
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
