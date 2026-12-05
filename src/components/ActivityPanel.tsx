"use client";

import { getAgent, type ActivityItem, type AgentTask } from "@/lib/agents";
import { Icon } from "./icons";

export function timeAgo(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

interface ActivityPanelProps {
  activity: ActivityItem[];
  tasks: AgentTask[];
}

export function ActivityPanel({ activity, tasks }: ActivityPanelProps) {
  const activeTask = tasks.find((t) => t.status === "in-progress");

  return (
    <div className="flex h-full min-h-0 flex-col gap-5 overflow-y-auto rounded-2xl bg-neutral-200/70 p-4">
      <section aria-label="Live activity">
        <h2 className="border-b-2 border-black pb-1 text-lg font-bold underline-offset-4">
          Live Activity
        </h2>
        <ul className="mt-3 space-y-2.5">
          {activity.slice(0, 6).map((item) => {
            const agent = getAgent(item.agentId);
            return (
              <li key={item.id} className="rounded-xl border border-black/10 bg-white px-3.5 py-3">
                <p className="text-sm leading-snug">
                  <span className="font-bold">{agent.name}</span> {item.text}
                </p>
                <p className="mt-1 flex items-center gap-1 text-xs text-neutral-500">
                  <Icon name="clock" className="h-3.5 w-3.5" />
                  {timeAgo(item.createdAt)}
                </p>
              </li>
            );
          })}
          {activity.length === 0 && (
            <li className="rounded-xl border border-black/10 bg-white px-3.5 py-3 text-sm text-neutral-500">
              No activity yet. Send your agents a task and watch this feed.
            </li>
          )}
        </ul>
      </section>

      <section aria-label="Task progress">
        <h2 className="text-lg font-bold">Task Progress</h2>
        {activeTask ? (
          <div className="mt-3 rounded-xl border border-black/10 bg-white px-4 py-3.5">
            <p className="text-[15px] font-bold">{activeTask.title}</p>
            <p className="mt-0.5 text-sm text-neutral-500">
              {getAgent(activeTask.agentId).name} · In progress
            </p>
            <div
              className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-neutral-200"
              role="progressbar"
              aria-valuenow={activeTask.progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`${activeTask.title} progress`}
            >
              <div
                className="h-full rounded-full bg-black transition-all duration-700"
                style={{ width: `${activeTask.progress}%` }}
              />
            </div>
            <p className="mt-2 text-sm">
              {activeTask.progress}% complete · {activeTask.stepsDone} of {activeTask.stepsTotal} steps done
            </p>
            {activeTask.estimate && (
              <p className="mt-3 border-t border-black/10 pt-2.5 text-sm">
                Estimated completion: {activeTask.estimate}
              </p>
            )}
          </div>
        ) : (
          <div className="mt-3 rounded-xl border border-black/10 bg-white px-4 py-3.5 text-sm text-neutral-500">
            All tasks complete. Nothing in progress right now.
          </div>
        )}
      </section>
    </div>
  );
}
