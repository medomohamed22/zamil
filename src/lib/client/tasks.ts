"use client";

import type { ChatMessage, TaskRef } from "@/lib/agents";
import type { AgentReply, PendingApproval, ToolStep } from "@/lib/agent/types";
import { piAuthHeader } from "./pi";
import { replyPatch } from "./chatState";

export interface TaskRow {
  id: string;
  title: string;
  kind: "task" | "reminder";
  status: TaskRef["status"];
  error?: string | null;
  schedule_id?: string | null;
  created_at: string;
  finished_at?: string | null;
}

export interface TaskFull extends TaskRow {
  steps: ToolStep[];
  result: (AgentReply & { approvals?: PendingApproval[] }) | null;
}

export interface ScheduleRow {
  id: string;
  kind: "task" | "reminder";
  title: string;
  prompt: string;
  hhmm: string | null;
  days: number[];
  tz: string;
  once_at: string | null;
  next_run: string | null;
  enabled: boolean;
}

export interface SkillRow {
  name: string;
  description: string;
  body: string;
}

export interface TaskOverview {
  tasks: TaskRow[];
  schedules: ScheduleRow[];
  skills: SkillRow[];
  limits: { tasks: boolean; schedules: number; reminders: number; research: boolean };
  tier: string;
}

export class TaskError extends Error {
  constructor(
    readonly code: string,
    readonly data: { needs?: number; left?: number; tier?: string } = {},
  ) {
    super(code);
  }
}

export async function taskApi<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify(body) });
  const d = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new TaskError(d?.error ?? "failed", d as never);
  return d;
}

export const deviceTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Cairo";

export function taskErrorText(e: unknown, ar: boolean): string {
  const code = e instanceof TaskError ? e.code : "";
  const d = e instanceof TaskError ? e.data : {};
  if (code === "paid_only") return ar ? "المهام الخلفية متاحة في الباقات المدفوعة." : "Background tasks are part of the paid passes.";
  if (code === "not_enough") return ar ? `المهمة تحتاج ${d.needs} رسائل، والمتبقي لك اليوم ${d.left}.` : `A task uses ${d.needs} messages; you have ${d.left} left today.`;
  if (code === "quota_exceeded") return ar ? "انتهت رسائل اليوم." : "Today's messages are used up.";
  if (code === "too_many") return ar ? "لديك 3 مهام تعمل الآن. انتظر انتهاء واحدة أو أوقفها." : "Three tasks are already running. Wait for one or stop it.";
  if (code === "auth_required") return ar ? "سجّل الدخول أولًا." : "Sign in first.";
  return ar ? "تعذّر الاتصال. حاول مرة أخرى." : "Couldn't connect. Please try again.";
}

/** What a chat message shows for the task's current state. */
export function taskPatch(m: ChatMessage, t: TaskFull): Partial<ChatMessage> {
  const task: TaskRef = { id: t.id, title: t.title, status: t.status, ...(t.error ? { error: t.error } : {}) };
  if (t.status !== "done" || !t.result) return { task, steps: t.steps };
  const { task: _none, ...patch } = replyPatch(t.result);
  void _none;
  const known = new Map((m.approvals ?? []).map((a) => [a.id, a]));
  return {
    ...patch,
    task,
    steps: t.steps,
    // A card already answered keeps its answer.
    ...(t.result.approvals ? { approvals: t.result.approvals.map((a) => known.get(a.id) ?? { ...a, at: Date.now() }) } : {}),
  };
}

/* "Save this method" is offered again only a few days after the user says no. */
const REST = "zamil-learn-rest";
export const restLearning = () => {
  try {
    localStorage.setItem(REST, String(Date.now() + 3 * 86_400_000));
  } catch {
    // Ignore storage errors.
  }
};
export const learningRests = () => {
  try {
    return (Number(localStorage.getItem(REST)) || 0) > Date.now();
  } catch {
    return false;
  }
};

const SEEN = "zamil-tasks-seen";
export const markTasksSeen = () => {
  try {
    localStorage.setItem(SEEN, String(Date.now()));
  } catch {
    // Ignore storage errors.
  }
};
export function hasNewResults(o: Pick<TaskOverview, "tasks">): boolean {
  let seen = 0;
  try {
    seen = Number(localStorage.getItem(SEEN)) || 0;
  } catch {
    // Ignore storage errors.
  }
  return o.tasks.some((t) => t.finished_at && t.status !== "stopped" && Date.parse(t.finished_at) > seen);
}
