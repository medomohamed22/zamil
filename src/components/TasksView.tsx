"use client";

import { useCallback, useEffect, useState } from "react";
import type { UILang } from "@/lib/i18n";
import { markTasksSeen, taskApi, taskErrorText, type ScheduleRow, type SkillRow, type TaskFull, type TaskOverview, type TaskRow } from "@/lib/client/tasks";
import { Icon } from "./icons";

const L = {
  en: {
    tabs: ["Results", "Schedules", "Skills"],
    noTasks: "Nothing here yet.",
    noTasksHint: "Pick “Agent mode” from + in a chat, or ask Zamil to do something every day.",
    noSched: "No schedules yet.",
    noSchedHint: "Ask in a chat: “Every morning at 8, summarise my email” or “Remind me tomorrow at 5 to call Ahmed”.",
    noSkills: "No saved skills yet.",
    noSkillsHint: "After a result you like, say: “Save this method as Weekly report”. Then just say its name in any chat.",
    open: "Open",
    del: "Delete",
    stop: "Stop",
    use: "Use",
    edit: "Edit",
    save: "Save",
    cancel: "Cancel",
    newSkill: "New skill",
    name: "Name",
    desc: "When to use it",
    body: "Instructions",
    next: "Next",
    paused: "Paused",
    ended: "Ended",
    every: "Every day",
    reminder: "Reminder",
    task: "Task",
    status: { queued: "Starting", running: "Running", done: "Done", failed: "Not finished", stopped: "Stopped", draft: "" },
    limits: "Your plan: {s} scheduled tasks and {r} reminders",
    paid: "Scheduled tasks, agent mode and skills are part of the paid passes.",
    plans: "See plans",
    days: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  },
  ar: {
    tabs: ["النتائج", "المواعيد", "المهارات"],
    noTasks: "لا يوجد شيء هنا بعد.",
    noTasksHint: "اختر «وضع Agent» من زر + في المحادثة، أو اطلب من زميل شيئًا يفعله كل يوم.",
    noSched: "لا توجد مواعيد بعد.",
    noSchedHint: "اطلب في المحادثة: «كل يوم الساعة 8 لخّص بريدي» أو «ذكّرني بكرة الساعة 5 أكلم أحمد».",
    noSkills: "لا توجد مهارات محفوظة بعد.",
    noSkillsHint: "بعد نتيجة أعجبتك قل: «احفظ الطريقة دي باسم تقرير الأسبوع». بعدها يكفي أن تذكر اسمها في أي محادثة.",
    open: "فتح",
    del: "حذف",
    stop: "إيقاف",
    use: "استخدم",
    edit: "تعديل",
    save: "حفظ",
    cancel: "إلغاء",
    newSkill: "مهارة جديدة",
    name: "الاسم",
    desc: "متى تُستخدم",
    body: "التعليمات",
    next: "القادم",
    paused: "متوقف",
    ended: "انتهى",
    every: "كل يوم",
    reminder: "تذكير",
    task: "مهمة",
    status: { queued: "تبدأ", running: "تعمل الآن", done: "اكتملت", failed: "لم تكتمل", stopped: "أُوقفت", draft: "" },
    limits: "باقتك: {s} مهام مجدولة و{r} تذكيرًا",
    paid: "المهام المجدولة ووضع Agent والمهارات متاحة في الباقات المدفوعة.",
    plans: "عرض الباقات",
    days: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
  },
} as const;

const card = "rounded-2xl border border-black/10 p-3.5 dark:border-white/15";
const small = "min-h-9 rounded-full border border-black/15 px-3.5 text-xs font-semibold disabled:opacity-40 dark:border-white/20";
const field = "w-full rounded-xl border border-black/15 bg-transparent px-3 py-2 text-sm outline-none focus:border-black/40 dark:border-white/20 dark:focus:border-white/40";

/** Tasks: results of background work, schedules and reminders, and the user's own skills. */
export function TasksView({
  lang,
  onOpenTask,
  onUseSkill,
  onPlans,
}: {
  lang: UILang;
  onOpenTask: (t: TaskFull) => void;
  onUseSkill: (name: string) => void;
  onPlans: () => void;
}) {
  const s = L[lang];
  const [tab, setTab] = useState(0);
  const [data, setData] = useState<TaskOverview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState<SkillRow | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await taskApi<TaskOverview>({ action: "overview" }));
      setError("");
      markTasksSeen();
    } catch (e) {
      setError(taskErrorText(e, lang === "ar"));
    }
  }, [lang]);
  const live = data?.tasks.some((t) => t.status === "queued" || t.status === "running") ?? false;
  useEffect(() => {
    // First load, then faster while something is running.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const id = window.setInterval(() => document.visibilityState === "visible" && void load(), live ? 5_000 : 60_000);
    return () => window.clearInterval(id);
  }, [load, live]);

  const act = async (id: string, body: Record<string, unknown>, then?: (r: unknown) => void) => {
    setBusy(id);
    setError("");
    try {
      const r = await taskApi<{ ok?: boolean; error?: string; max?: number }>(body);
      if (r && r.ok === false && r.error === "limit") setError(lang === "ar" ? `باقتك تسمح بـ ${r.max} فقط.` : `Your plan allows ${r.max}.`);
      then?.(r);
      await load();
    } catch (e) {
      setError(taskErrorText(e, lang === "ar"));
    } finally {
      setBusy("");
    }
  };

  const when = (iso: string | null | undefined) =>
    iso ? new Date(iso).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
  const repeat = (x: ScheduleRow) => {
    if (x.once_at) return when(x.once_at);
    const time = x.hhmm ? new Date(`2020-01-01T${x.hhmm}`).toLocaleTimeString(lang === "ar" ? "ar-EG" : "en-GB", { hour: "numeric", minute: "2-digit" }) : "";
    return `${x.days.length === 7 ? s.every : x.days.map((d) => s.days[d]).join(lang === "ar" ? "، " : ", ")} · ${time}`;
  };
  const empty = (a: string, b: string) => (
    <div className="py-14 text-center">
      <p className="font-semibold">{a}</p>
      <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-neutral-500 dark:text-neutral-400">{b}</p>
    </div>
  );
  const taskRow = (x: TaskRow) => {
    const running = x.status === "queued" || x.status === "running";
    return (
      <li key={x.id} className={`${card} flex items-center gap-3`}>
        <span className="min-w-0 flex-1">
          <span dir="auto" className="block truncate text-sm font-semibold">{x.title}</span>
          <span className={`block text-xs leading-5 ${x.status === "failed" ? "text-red-600 dark:text-red-400" : "text-neutral-500 dark:text-neutral-400"}`}>
            {x.kind === "reminder" ? s.reminder : s.status[x.status]} · {when(x.finished_at ?? x.created_at)}
            {x.status === "failed" && x.error ? ` · ${x.error}` : ""}
          </span>
        </span>
        {x.status === "done" && x.kind === "task" && (
          <button type="button" disabled={busy === x.id} className={`${small} border-transparent bg-black text-white dark:bg-white dark:text-black`} onClick={() => void act(x.id, { action: "get", id: x.id }, (r) => r && onOpenTask(r as TaskFull))}>
            {s.open}
          </button>
        )}
        {running ? (
          <button type="button" disabled={busy === x.id} className={small} onClick={() => void act(x.id, { action: "stop", id: x.id })}>{s.stop}</button>
        ) : (
          <button type="button" disabled={busy === x.id} aria-label={`${s.del}: ${x.title}`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-900" onClick={() => void act(x.id, { action: "delete", id: x.id })}>
            <Icon name="trash" className="h-4 w-4" />
          </button>
        )}
      </li>
    );
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-10">
      <div role="tablist" className="flex gap-1 rounded-full bg-neutral-100 p-1 dark:bg-neutral-900">
        {s.tabs.map((name, i) => (
          <button key={name} type="button" role="tab" aria-selected={tab === i} onClick={() => setTab(i)} className={`min-h-9 flex-1 rounded-full text-sm font-semibold ${tab === i ? "bg-white shadow-sm dark:bg-black" : "text-neutral-500 dark:text-neutral-400"}`}>
            {name}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {data && !data.limits.tasks && (
        <div className={`${card} mt-4 flex items-center gap-3 text-sm`}>
          <span className="flex-1">{s.paid}</span>
          <button type="button" onClick={onPlans} className={small}>{s.plans}</button>
        </div>
      )}
      {!data && !error && <p className="py-14 text-center text-sm text-neutral-500">…</p>}

      {data && tab === 0 && (data.tasks.length ? <ul className="mt-4 space-y-2">{data.tasks.map(taskRow)}</ul> : empty(s.noTasks, s.noTasksHint))}

      {data && tab === 1 && (
        <>
          {data.limits.tasks && <p className="mt-3 text-xs text-neutral-500 dark:text-neutral-400">{s.limits.replace("{s}", String(data.limits.schedules)).replace("{r}", String(data.limits.reminders))}</p>}
          {data.schedules.length ? (
            <ul className="mt-3 space-y-2">
              {data.schedules.map((x) => (
                <li key={x.id} className={`${card} flex items-center gap-3 ${x.enabled ? "" : "opacity-60"}`}>
                  <Icon name={x.kind === "reminder" ? "clock" : "refresh"} className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block text-sm font-semibold">{x.title}</span>
                    <span className="block text-xs leading-5 text-neutral-500 dark:text-neutral-400">
                      {repeat(x)}
                      {x.enabled && !x.once_at && x.next_run ? ` · ${s.next}: ${when(x.next_run)}` : ""}
                      {!x.enabled ? ` · ${x.once_at ? s.ended : s.paused}` : ""}
                    </span>
                  </span>
                  {!x.once_at && (
                    <button type="button" role="switch" aria-checked={x.enabled} aria-label={x.title} disabled={busy === x.id} onClick={() => void act(x.id, { action: "toggle_schedule", id: x.id, enabled: !x.enabled, kind: x.kind })} className={`relative h-6 w-10 shrink-0 rounded-full transition ${x.enabled ? "bg-black dark:bg-white" : "bg-neutral-300 dark:bg-neutral-700"}`}>
                      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all dark:bg-black ${x.enabled ? "start-[18px]" : "start-0.5"}`} />
                    </button>
                  )}
                  <button type="button" disabled={busy === x.id} aria-label={`${s.del}: ${x.title}`} onClick={() => void act(x.id, { action: "delete_schedule", id: x.id })} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-900">
                    <Icon name="trash" className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            empty(s.noSched, s.noSchedHint)
          )}
        </>
      )}

      {data && tab === 2 && (
        <>
          {editing ? (
            <form
              className={`${card} mt-4 space-y-3`}
              onSubmit={(e) => {
                e.preventDefault();
                void act("skill", { action: "put_skill", ...editing }, () => setEditing(null));
              }}
            >
              {(["name", "description", "body"] as const).map((k) => (
                <label key={k} className="block text-xs font-semibold">
                  {k === "name" ? s.name : k === "description" ? s.desc : s.body}
                  {k === "body" ? (
                    <textarea required rows={8} maxLength={8000} dir="auto" className={`${field} mt-1 font-normal leading-6`} value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} />
                  ) : (
                    <input required={k === "name"} maxLength={k === "name" ? 60 : 240} dir="auto" className={`${field} mt-1 font-normal`} value={editing[k]} onChange={(e) => setEditing({ ...editing, [k]: e.target.value })} />
                  )}
                </label>
              ))}
              <div className="flex gap-2">
                <button type="submit" disabled={busy === "skill"} className={`${small} border-transparent bg-black text-white dark:bg-white dark:text-black`}>{s.save}</button>
                <button type="button" className={small} onClick={() => setEditing(null)}>{s.cancel}</button>
              </div>
            </form>
          ) : (
            data.limits.tasks && (
              <button type="button" className={`${small} mt-4 flex items-center gap-1.5`} onClick={() => setEditing({ name: "", description: "", body: "" })}>
                <Icon name="plus" className="h-4 w-4" />
                {s.newSkill}
              </button>
            )
          )}
          {data.skills.length ? (
            <ul className="mt-3 space-y-2">
              {data.skills.map((x) => (
                <li key={x.name} className={card}>
                  <p dir="auto" className="text-sm font-semibold">{x.name}</p>
                  <p dir="auto" className="mt-0.5 text-xs leading-5 text-neutral-500 dark:text-neutral-400">{x.description}</p>
                  <div className="mt-2.5 flex gap-2">
                    <button type="button" className={small} onClick={() => onUseSkill(x.name)}>{s.use}</button>
                    <button type="button" className={small} onClick={() => setEditing(x)}>{s.edit}</button>
                    <button type="button" disabled={busy === x.name} className={small} onClick={() => void act(x.name, { action: "delete_skill", name: x.name })}>{s.del}</button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            !editing && empty(s.noSkills, s.noSkillsHint)
          )}
        </>
      )}
    </div>
  );
}
