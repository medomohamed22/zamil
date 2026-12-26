/** Things Zamil does later or by itself: background tasks, schedules, reminders, and the user's saved skills. */
import { randomBytes } from "node:crypto";
import { AGENT_LIMITS, SCHEDULED_UNITS, TASK_UNITS, type PlanTier } from "@/lib/agentLimits";
import type { MemoryItem, Tool } from "@/lib/agent/types";
import { agentDb } from "@/lib/server/pi";

export const newTaskId = () => `tsk_${randomBytes(12).toString("hex")}`;
const newScheduleId = () => `sch_${randomBytes(10).toString("hex")}`;

export interface TaskInput {
  prompt: string;
  plan?: string[];
  /** Recent conversation, as plain text turns. */
  turns?: { role: "user" | "assistant"; content: string }[];
  /** Files from the conversation, by upload id: the job opens them itself. */
  files?: { id: string; name: string }[];
  memories?: MemoryItem[];
  lang?: "ar" | "en";
  tz?: string;
  scheduled?: boolean;
  assistantId?: string;
  /** Hand over to a new function sooner than usual (used to test continuing). */
  sliceMs?: number;
}

export interface AutomationEnv {
  uid: string;
  tier: PlanTier;
  tz: string;
  lang: "ar" | "en";
  memories: MemoryItem[];
  turns: NonNullable<TaskInput["turns"]>;
  /** What the user typed now. */
  asked?: string;
  assistantId?: string;
  files?: TaskInput["files"];
  /** Start working on a task now (after the response). */
  kick: (id: string) => void;
}

export function validTz(tz: unknown): string {
  try {
    if (typeof tz === "string" && tz.length < 60) return new Intl.DateTimeFormat("en", { timeZone: tz }).resolvedOptions().timeZone;
  } catch {
    // Unknown zone.
  }
  return "Africa/Cairo";
}

/** "2027-01-05T08:00" in the user's zone → an exact moment. */
export function localToUtc(local: string, tz: string): Date | null {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(local);
  if (!m) return null;
  const guess = Date.parse(`${m[1]}T${m[2]}:00Z`);
  if (!Number.isFinite(guess)) return null;
  const offset = (at: number) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(at).map((x) => [x.type, x.value]),
    );
    return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`) - at;
  };
  const first = guess - offset(guess);
  // Once more, in case the clock changes between the two.
  return new Date(guess - offset(first));
}

export async function createTask(env: Pick<AutomationEnv, "uid" | "tier">, title: string, input: TaskInput): Promise<string> {
  if (!AGENT_LIMITS[env.tier].tasks) throw new Error("Background tasks are part of the paid passes (Settings → Plans).");
  const id = newTaskId();
  const r = await agentDb<{ ok: boolean; error?: string }>("task_create", { uid: env.uid, id, title, input });
  if (!r.ok) throw new Error("Three tasks are already running. Wait for one to finish or stop it in Tasks.");
  return id;
}

/** What the user reads after a reminder or schedule is saved (no extra model call). */
export function confirmation(o: { kind: "reminder" | "task"; title: string; next: Date; days: number[] | null; tz: string; lang: "ar" | "en"; now?: Date }): string {
  const loc = o.lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
  const key = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: o.tz });
  const now = o.now ?? new Date();
  const time = o.next.toLocaleTimeString(loc, { timeZone: o.tz, hour: "numeric", minute: "2-digit" });
  const today = key(o.next) === key(now);
  const tomorrow = key(o.next) === key(new Date(now.getTime() + 86_400_000));
  const date = o.next.toLocaleDateString(loc, { timeZone: o.tz, weekday: "long", day: "numeric", month: "long" });
  const names = (o.days ?? []).map((d) => new Date(Date.UTC(2023, 0, 1 + d)).toLocaleDateString(loc, { timeZone: "UTC", weekday: "long" }));
  if (o.lang === "ar") {
    const day = today ? "اليوم" : tomorrow ? "غدًا" : date;
    if (!o.days) return `تم ✅ ${o.kind === "reminder" ? "سأذكّرك" : "سأنفّذ"} «${o.title}» ${day} الساعة ${time}.`;
    return `تم ✅ «${o.title}» ${names.length === 7 ? "كل يوم" : `كل ${names.join(" و")}`} الساعة ${time}. أول مرة: ${day}.\n\nيمكنك إيقافه أو حذفه من صفحة «المهام».`;
  }
  const day = today ? "today" : tomorrow ? "tomorrow" : `on ${date}`;
  if (!o.days) return `Done ✅ ${o.kind === "reminder" ? "I'll remind you" : "I'll run"}: “${o.title}” ${day} at ${time}.`;
  return `Done ✅ “${o.title}” ${names.length === 7 ? "every day" : `every ${names.join(", ")}`} at ${time}. First time: ${day}.\n\nYou can pause or delete it in Tasks.`;
}

export function automationTools(env: AutomationEnv): Tool[] {
  const lim = AGENT_LIMITS[env.tier];
  return [
    {
      name: "start_background_task",
      description:
        "Hand a long job (many steps, several files, checking many things) to the background: it keeps working after the user closes the app and notifies them. " +
        `Use it when the user asks for that, or the job clearly needs more than about 8 tool steps. Uses ${TASK_UNITS} of today's messages. Not for quick requests.`,
      maxCallsPerTurn: 1,
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Short name, in the user's language." },
          task: { type: "string", description: "The complete job with every detail needed; the background run can't ask questions." },
          steps: { type: "array", items: { type: "string" }, maxItems: 8, description: "The plan." },
        },
        required: ["title", "task"],
        additionalProperties: false,
      },
      preview: (a) => String(a.title ?? ""),
      async run(a) {
        const title = String(a.title).slice(0, 100);
        const id = await createTask(env, title, {
          prompt: String(a.task).slice(0, 12_000),
          plan: Array.isArray(a.steps) ? a.steps.map((s) => String(s).slice(0, 300)).slice(0, 8) : undefined,
          turns: env.turns,
          files: env.files,
          memories: env.memories,
          lang: env.lang,
          tz: env.tz,
          assistantId: env.assistantId,
        });
        env.kick(id);
        return { text: "Started. A progress card is shown in the chat and the user gets a notification when it's done. Reply with one short line; don't do the job here.", task: { id, title } };
      },
    },
    {
      name: "schedule_create",
      description:
        "Do something at a set time, once or repeatedly. kind=reminder: just notifies the user with the title (free). kind=task: Zamil runs the prompt then " +
        `(reading mail, news, prices, writing a report…) and notifies the user with the result (uses ${SCHEDULED_UNITS} messages per run). ` +
        `Times are in the user's time zone (${env.tz}). Repeating: time + days. Once: at, or in_minutes for a wait like "in 10 minutes" (never look up the current time for it). This plan allows ${lim.schedules} scheduled task(s) and ${lim.reminders} reminders. ` +
        'Examples: {"kind": "reminder", "title": "Turn off the oven", "in_minutes": 10} · {"kind": "task", "title": "Morning news", "prompt": "Summarise the 5 main business stories", "time": "08:00", "days": [0, 1, 2, 3, 4]}. Write title and prompt in the language of the request.',
      parameters: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["reminder", "task"] },
          title: { type: "string", description: "Short, in the user's language. For a reminder this is what they will read." },
          prompt: { type: "string", description: "kind=task: the full instruction to run each time." },
          time: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$", description: "Repeating: HH:MM, 24-hour." },
          days: { type: "array", items: { type: "integer", minimum: 0, maximum: 6 }, description: "Repeating: weekdays, 0 = Sunday … 6 = Saturday. Omit for every day." },
          at: { type: "string", description: "Once: local date and time, YYYY-MM-DDTHH:MM." },
          in_minutes: { type: "integer", minimum: 1, maximum: 525600, description: "Once: this many minutes from now." },
          only_request: { type: "boolean", description: "true when this is all the user asked for: the app then confirms it to them and the turn ends." },
        },
        required: ["kind", "title"],
        additionalProperties: false,
      },
      preview: (a) => `${a.title ?? ""} · ${a.time ?? a.at ?? ""}`,
      async run(a, ctx) {
        const kind = a.kind === "task" ? "task" : "reminder";
        // Asked in one language, answered in it: the reminder is what they read later.
        if (/[a-z]/i.test(env.asked ?? "") && !/[\u0600-\u06FF]/.test(env.asked ?? "") && /[\u0600-\u06FF]/.test(String(a.title))) throw new Error("The user didn't write in Arabic: give title and prompt in the language of their message.");
        if (kind === "task" && !String(a.prompt ?? "").trim()) throw new Error("A scheduled task needs a prompt.");
        const once = typeof a.in_minutes === "number" ? new Date(Date.now() + a.in_minutes * 60_000) : typeof a.at === "string" && a.at ? localToUtc(a.at, env.tz) : null;
        if (!once && typeof a.time !== "string") throw new Error("Give time (repeating), or at / in_minutes (once).");
        const id = newScheduleId();
        const r = await agentDb<{ ok: boolean; error?: string; max?: number; next_run?: string }>("schedule_put", {
          uid: env.uid,
          id,
          kind,
          title: String(a.title),
          prompt: String(a.prompt || a.title),
          input: { memories: env.memories, lang: env.lang, ...(env.assistantId ? { assistantId: env.assistantId } : {}) },
          tz: env.tz,
          max: kind === "task" ? lim.schedules : lim.reminders,
          ...(once ? { once_at: once.toISOString() } : { hhmm: a.time, days: Array.isArray(a.days) && a.days.length ? a.days : [0, 1, 2, 3, 4, 5, 6] }),
        });
        if (!r.ok) {
          throw new Error(
            r.error === "limit"
              ? `This plan allows ${r.max ?? 0} active ${kind === "task" ? "scheduled tasks" : "reminders"}. The user can pause or delete one in Tasks, or get a bigger plan.`
              : "That time has already passed. Ask for another time.",
          );
        }
        if (a.only_request === true && r.next_run && ctx.answer) {
          ctx.answer(confirmation({ kind, title: String(a.title), next: new Date(r.next_run), days: once ? null : Array.isArray(a.days) && a.days.length ? (a.days as number[]) : [0, 1, 2, 3, 4, 5, 6], tz: env.tz, lang: env.lang }));
          return { text: `Saved (id ${id}) and confirmed to the user.`, answered: true };
        }
        const next = r.next_run ? new Date(r.next_run).toLocaleString("en-GB", { timeZone: env.tz, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "";
        return { text: `Saved (id ${id}). First run: ${next} (${env.tz}). The user can pause or delete it in Tasks. Confirm in one short line with the day and time.` };
      },
    },
    {
      name: "schedule_list",
      description: "List the user's schedules and reminders (ids, times, next run) and their recent background tasks.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
      async run() {
        const o = await agentDb<{ tasks: Record<string, unknown>[]; schedules: Record<string, unknown>[] }>("overview", { uid: env.uid });
        return {
          text: JSON.stringify({
            time_zone: env.tz,
            schedules: o.schedules.map((s) => ({ id: s.id, kind: s.kind, title: s.title, time: s.hhmm, days: s.days, once_at: s.once_at, next_run: s.next_run, enabled: s.enabled })),
            tasks: o.tasks.slice(0, 10).map((t) => ({ title: t.title, status: t.status, finished_at: t.finished_at })),
          }),
        };
      },
    },
    {
      name: "schedule_delete",
      description: "Delete one schedule or reminder by id (from schedule_list).",
      parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
      async run(a) {
        const r = await agentDb<{ ok: boolean }>("schedule_delete", { uid: env.uid, id: String(a.id) });
        if (!r.ok) throw new Error("No schedule with that id.");
        return { text: "Deleted." };
      },
    },
    {
      name: "save_skill",
      description:
        "Save a way of working as the user's own skill, to run later by name: when they say to save this method, format or template. " +
        "Write the instructions so they work without this chat: steps, format, tone, tools to use, and which inputs to ask for. Same name = replace.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Short name in the user's language, e.g. تقرير الأسبوع." },
          description: { type: "string", description: "When to use it, one sentence." },
          instructions: { type: "string", description: "Complete instructions." },
        },
        required: ["name", "description", "instructions"],
        additionalProperties: false,
      },
      preview: (a) => String(a.name ?? ""),
      async run(a) {
        const r = await agentDb<{ ok: boolean }>("skill_put", { uid: env.uid, name: String(a.name).trim(), description: a.description, body: a.instructions });
        if (!r.ok) throw new Error("The user already has 30 skills. They can delete some in Tasks → Skills.");
        return { text: `Saved. The user can now just say its name ("${String(a.name).trim()}") in any chat.` };
      },
    },
  ];
}

export function searchChatsTool(uid: string, chatId: string | undefined, tz: string): Tool {
  return {
    name: "search_chats",
    description:
      "Search the user's earlier conversations with Zamil. Use it when they refer to something from another chat (\"what did we agree on\", \"the plan from last week\", \"زي ما قلتلك قبل كده\"). " +
      "Search with 1-4 distinctive words, not a sentence; try other words if nothing fits.",
    maxCallsPerTurn: 3,
    maxResultChars: 9_000,
    parameters: {
      type: "object",
      properties: { query: { type: "string" }, days: { type: "integer", minimum: 1, maximum: 3650, description: "Only chats changed in the last N days." } },
      required: ["query"],
      additionalProperties: false,
    },
    preview: (a) => String(a.query ?? ""),
    async run(a, ctx) {
      const rows = await agentDb<{ chat: string; at: number; role: string; text: string }[]>(
        "chat_search",
        { uid, q: String(a.query).slice(0, 200), not_chat: chatId ?? "", ...(typeof a.days === "number" ? { since: Date.now() - a.days * 86_400_000 } : {}) },
        ctx.signal,
      );
      if (!rows.length) return { text: "Nothing found in earlier chats (only chats saved to the account are searched)." };
      return {
        text: rows
          .map((r) => `[${new Date(Number(r.at)).toLocaleDateString("en-CA", { timeZone: tz })}] chat "${r.chat}" — ${r.role === "user" ? "user" : "Zamil"}: ${r.text.replace(/\s+/g, " ")}`)
          .join("\n\n"),
      };
    },
  };
}
