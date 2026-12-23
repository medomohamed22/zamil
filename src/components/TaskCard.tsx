"use client";

import { useState } from "react";
import type { TaskRef } from "@/lib/agents";
import { TASK_UNITS } from "@/lib/agentLimits";
import type { UILang } from "@/lib/i18n";
import { Icon } from "./icons";

const L = {
  en: {
    plan: "Plan",
    hint: "Edit any step, then start. Zamil works on it in the background; you can close the app.",
    cost: `Uses ${TASK_UNITS} messages`,
    start: "Approve and start",
    starting: "Starting…",
    cancel: "Cancel",
    add: "Add a step",
    remove: "Remove step",
    step: "Step",
    queued: "Starting…",
    running: "Working in the background",
    away: "You can close the app; you'll get a notification.",
    stop: "Stop",
    done: "Finished in the background",
    failed: "Not finished",
    stopped: "Stopped",
    again: "Try again",
  },
  ar: {
    plan: "الخطة",
    hint: "عدّل أي خطوة ثم ابدأ. سيعمل زميل عليها في الخلفية، ويمكنك إغلاق التطبيق.",
    cost: `تستهلك ${TASK_UNITS} رسائل`,
    start: "موافقة وبدء",
    starting: "جارٍ البدء…",
    cancel: "إلغاء",
    add: "أضف خطوة",
    remove: "حذف الخطوة",
    step: "خطوة",
    queued: "جارٍ البدء…",
    running: "يعمل في الخلفية",
    away: "يمكنك إغلاق التطبيق، وسيصلك إشعار.",
    stop: "إيقاف",
    done: "اكتملت في الخلفية",
    failed: "لم تكتمل",
    stopped: "أُوقفت",
    again: "حاول مرة أخرى",
  },
} as const;

/** Agent mode in the chat: the plan to approve, then the background run's state. */
export function TaskCard({
  task,
  lang,
  onStart,
  onStop,
  onCancel,
}: {
  task: TaskRef;
  lang: UILang;
  onStart?: (plan: string[]) => Promise<void>;
  onStop?: () => Promise<void>;
  onCancel?: () => void;
}) {
  const s = L[lang];
  const [steps, setSteps] = useState<string[]>(task.plan ?? []);
  const [busy, setBusy] = useState(false);
  const act = async (fn?: () => Promise<void>) => {
    if (!fn) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  if (task.status === "draft") {
    const ready = steps.map((x) => x.trim()).filter(Boolean);
    return (
      <section className="mt-1 rounded-2xl border border-black/15 bg-white p-4 dark:border-white/20 dark:bg-neutral-950" aria-label={s.plan}>
        <h3 dir="auto" className="flex items-center gap-2 text-[15px] font-bold">
          <Icon name="list" className="h-4 w-4 shrink-0" />
          {task.title}
        </h3>
        <p className="mt-1 text-[13px] leading-6 text-neutral-600 dark:text-neutral-400">{s.hint}</p>
        <ol className="mt-3 space-y-2">
          {steps.map((step, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className="mt-2 w-5 shrink-0 text-center text-xs font-bold tabular-nums text-neutral-500">{i + 1}</span>
              <textarea
                value={step}
                dir="auto"
                rows={Math.min(5, Math.max(1, Math.ceil(step.length / 26)))}
                aria-label={`${s.step} ${i + 1}`}
                onChange={(e) => setSteps(steps.map((x, j) => (j === i ? e.target.value : x)))}
                className="min-h-9 min-w-0 flex-1 resize-none [field-sizing:content] rounded-xl border border-black/10 bg-neutral-50 px-3 py-1.5 text-sm leading-6 outline-none focus:border-black/40 dark:border-white/15 dark:bg-neutral-900 dark:focus:border-white/40"
              />
              <button
                type="button"
                aria-label={`${s.remove} ${i + 1}`}
                onClick={() => setSteps(steps.filter((_, j) => j !== i))}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <Icon name="close" className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ol>
        {steps.length < 10 && (
          <button type="button" onClick={() => setSteps([...steps, ""])} className="ms-7 mt-2 flex min-h-9 items-center gap-1.5 text-sm font-semibold text-neutral-600 dark:text-neutral-300">
            <Icon name="plus" className="h-4 w-4" />
            {s.add}
          </button>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || !ready.length}
            onClick={() => void act(onStart && (() => onStart(ready)))}
            className="min-h-10 rounded-full bg-black px-5 text-sm font-bold text-white disabled:opacity-40 dark:bg-white dark:text-black"
          >
            {busy ? s.starting : s.start}
          </button>
          <button type="button" disabled={busy} onClick={onCancel} className="min-h-10 rounded-full border border-black/15 px-4 text-sm font-semibold dark:border-white/20">
            {s.cancel}
          </button>
          <span className="text-xs text-neutral-500 dark:text-neutral-400">{s.cost}</span>
        </div>
        {task.error && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{task.error}</p>}
      </section>
    );
  }

  const live = task.status === "queued" || task.status === "running";
  const failed = task.status === "failed";
  return (
    <div role="status" className={`mt-1 flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 ${failed ? "border-red-300 dark:border-red-900" : "border-black/10 dark:border-white/15"}`}>
      {live ? (
        <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
      ) : (
        <Icon name={task.status === "done" ? "check" : failed ? "alert" : "stop"} className="h-4 w-4 shrink-0" />
      )}
      <span className="min-w-0 flex-1">
        <span dir="auto" className="block truncate text-sm font-semibold">{task.title}</span>
        <span className="block text-xs leading-5 text-neutral-500 dark:text-neutral-400">
          {live ? `${task.status === "queued" ? s.queued : s.running} · ${s.away}` : task.status === "done" ? s.done : failed ? (task.error ?? s.failed) : s.stopped}
        </span>
      </span>
      {live && onStop && (
        <button type="button" disabled={busy} onClick={() => void act(onStop)} className="min-h-9 shrink-0 rounded-full border border-black/15 px-3.5 text-xs font-semibold disabled:opacity-40 dark:border-white/20">
          {s.stop}
        </button>
      )}
      {failed && onStart && (
        <button type="button" disabled={busy} onClick={() => void act(() => onStart(task.plan ?? []))} className="min-h-9 shrink-0 rounded-full border border-black/15 px-3.5 text-xs font-semibold disabled:opacity-40 dark:border-white/20">
          {s.again}
        </button>
      )}
    </div>
  );
}
