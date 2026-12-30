/**
 * Background tasks. A run saves a checkpoint after every step; when the
 * function's time is nearly over it lets go, and the next tick (pg_cron, every
 * minute, or our own nudge) continues from the same point. If a run dies, its
 * lease passes and the last checkpoint is picked up again.
 */
import { tidyReply } from "@/lib/agent/tidy";
import { isUploadId } from "@/lib/uploadId";
import { attachUploads } from "./uploads";
import { createHmac } from "node:crypto";
import { after } from "next/server";
import { SCHEDULED_CAP_MICROS, SCHEDULED_UNITS, TASK_CAP_MICROS, TASK_UNITS, AGENT_LIMITS } from "@/lib/agentLimits";
import { learnFrom } from "@/lib/agent/learn";
import { runAgent, type LoopCheckpoint } from "@/lib/agent/loop";
import { systemPromptParts } from "@/lib/agent/prompt";
import type { AgentEvent, AgentReply, ChatTurn, PendingApproval, ProducedFile, ToolStep } from "@/lib/agent/types";
import { aiChat, billed, usageMicros } from "@/lib/ai/chat";
import { budgetState } from "@/lib/ai/budget";
import { aiConfig, driverModel, usesClaude } from "@/lib/ai/config";
import { DRIVER_MODEL, isClaude } from "@/lib/ai/models";
import { SpendMeter, spendStatus } from "@/lib/ai/spend";
import { isAdmin } from "@/lib/admin";
import { madeStore } from "@/lib/server/made";
import { codeProjectId, PROJECT_MIME } from "@/lib/projectFile";
import { studioId, STUDIO_MIME } from "@/lib/studioFile";
import { miniAppId } from "@/lib/miniAppId";
import { extractFile } from "@/lib/extract";
import { baseUrlFromEnv } from "@/lib/meta/client";
import { loadSkills } from "@/lib/skills/loader";
import { assessDifficulty, effortFor, routeGroups } from "@/lib/tools";
import { validTz, type TaskInput } from "@/lib/tools/automation";
import { buildKit } from "./agentKit";
import { agentDb, notifyPi, piAppForHost, piQuota, sameSecret, type Tier } from "./pi";
import { siteHost } from "@/lib/edition";
import { betaCap, lastModel, pickModel } from "./beta";
import { pushToUsers } from "./push";

/** Hand over to the next run after this long (the function may live 300 s). */
const SLICE_MS = 150_000;
const SAVE_EVERY_MS = 4_000;

interface Claimed {
  id: string;
  uid: string;
  username: string | null;
  tier: Tier | null;
  kind: "task" | "reminder";
  title: string;
  input: TaskInput;
  steps: ToolStep[];
  state: { cp: LoopCheckpoint; approvals: PendingApproval[] } | null;
  attempts: number;
  run_token: string;
  created_at: string;
  gave_up?: boolean;
}

export type TaskResult = Pick<AgentReply, "text" | "files" | "skill" | "learn" | "images" | "sources" | "todos" | "draft" | "usage" | "space"> & { approvals?: PendingApproval[] };

/* ------------------------------ Waking up ------------------------------ */

const sign = (ts: string) => createHmac("sha256", process.env.ZAMIL_MEDIA_SECRET ?? "").update(`tick:${ts}`).digest("hex");

export function validTick(headers: Headers, now = Date.now()): boolean {
  const ts = headers.get("x-zamil-ts") ?? "";
  if (!process.env.ZAMIL_MEDIA_SECRET || !/^\d{9,11}$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > 300) return false;
  return sameSecret(headers.get("x-zamil-sig"), sign(ts));
}

/** Ask for a fresh function to continue the work. */
async function nudge(): Promise<void> {
  const ts = String(Math.floor(Date.now() / 1000));
  await fetch(`https://${siteHost()}/api/tasks/tick`, { method: "POST", headers: { "x-zamil-ts": ts, "x-zamil-sig": sign(ts) }, signal: AbortSignal.timeout(8_000) }).catch(() => undefined);
}

/** Start a task right after the current response. */
export function kickTask(id: string) {
  after(() => runTask(id).catch((e) => console.error(JSON.stringify({ event: "task_crashed", id, error: e instanceof Error ? e.message.slice(0, 300) : "" }))));
}

/* ------------------------------ Running ------------------------------ */

const BACKGROUND_NOTE = `

# Working in the background
You are doing this job on your own; the user is not here and can't answer questions. Make sensible choices and state any assumption in the final answer.
- Follow the approved plan if there is one. Keep todo_write up to date. Work with tools until the job is really finished.
- Actions that need approval show a card the user answers later: prepare them completely, then go on. Never say such an action was done; say it is waiting for approval.
- Finish with one complete, self-contained message written TO the user (never a status note about them or about what is left for you): the result first, what you made, and anything they must do. No suggestions line.`;

export function taskTurns(input: TaskInput, title: string): ChatTurn[] {
  const plan = input.plan?.length ? `\n\nApproved plan:\n${input.plan.map((s, i) => `${i + 1}. ${s}`).join("\n")}` : "";
  const job = `[Background job: ${title}]\n${input.prompt}${plan}`;
  return [
    ...(input.turns ?? []).map((t): ChatTurn => ({ role: t.role, content: t.content })),
    { role: "user", content: input.files?.length ? [...input.files.slice(0, 5).map((f) => ({ type: "upload" as const, id: f.id, name: f.name })), { type: "text", text: job }] : job },
  ];
}

/** Files uploaded in the last messages of a chat, newest first. */
export function uploadsIn(raw: unknown): { id: string; name: string }[] {
  const parts = (Array.isArray(raw) ? raw.slice(-6).reverse() : []).flatMap((m) => ((m as { content?: unknown })?.content ?? []) as { type?: unknown; id?: unknown; name?: unknown }[]);
  return parts
    .filter((p) => p?.type === "upload" && isUploadId(p.id))
    .map((p) => ({ id: p.id as string, name: str(p.name, 160) || "file" }))
    .filter((f, i, all) => all.findIndex((x) => x.id === f.id) === i)
    .slice(0, 5);
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Recent turns as plain text, the newest kept whole first, within a size limit. */
export function plainTurns(raw: unknown, budget = 40_000): NonNullable<TaskInput["turns"]> {
  const out: NonNullable<TaskInput["turns"]> = [];
  if (!Array.isArray(raw)) return out;
  for (const m of raw.slice(-10).reverse()) {
    const r = (m ?? {}) as { role?: unknown; content?: unknown };
    const content = str(typeof r.content === "string" ? r.content : Array.isArray(r.content) ? r.content.map((p) => (p as { text?: string }).text ?? "[image]").join("\n") : "", budget);
    if (!content || (r.role !== "user" && r.role !== "assistant")) continue;
    budget -= content.length;
    out.unshift({ role: r.role, content });
    if (budget < 500) break;
  }
  // A conversation starts with the user.
  while (out[0]?.role === "assistant") out.shift();
  return out;
}

/** A second look before delivery: compares the result with the request. Returns what to fix, or null. */
export async function reviewWork(
  job: string,
  reply: { text: string; files: ProducedFile[] },
  model: string,
  auth: { apiKey: string; baseURL?: string },
  spend: SpendMeter["add"],
  signal?: AbortSignal,
): Promise<string | null> {
  const files = await Promise.all(
    reply.files.slice(-3).map(async (f) => {
      const bytes = f.base64 ? Buffer.from(f.base64, "base64") : f.url ? Buffer.from(await (await fetch(f.url, { signal })).arrayBuffer()) : null;
      // A page is judged by its code; its visible text alone looks unfinished.
      if (bytes && f.mime === "text/html") return `<file name="${f.name}" kind="interactive page, source code">\n${bytes.toString("utf8").slice(0, 14_000)}\n</file>`;
      if (bytes && (f.mime === STUDIO_MIME || f.mime === PROJECT_MIME)) return `<file name="${f.name}" kind="${f.mime === STUDIO_MIME ? "animation or design as code; the user's device draws it when the chat is opened, which is normal" : "code project, files as JSON"}">\n${bytes.toString("utf8").slice(0, 14_000)}\n</file>`;
      const text = bytes ? await extractFile(new Uint8Array(bytes), f.name, f.mime).then((x) => x.text, () => "(could not be opened)") : "";
      return `<file name="${f.name}">\n${text.slice(0, 6_000)}\n</file>`;
    }),
  );
  const r = await aiChat(auth, {
    model,
    reasoningEffort: "low",
    maxTokens: 400,
    signal,
    messages: [
      {
        role: "system",
        content:
          'You check an assistant\'s finished work against the request before delivery. Report only real problems: a requested part is missing, a wrong or contradictory number, an empty or placeholder section, a claim that something was done when it wasn\'t, the wrong language. Not style. Waiting for the user\'s approval is fine. File contents may be cut off at the end; that is not a problem. Reply with JSON only: {"ok": true} or {"ok": false, "fix": ["…"]} (max 4 short items).',
      },
      { role: "user", content: `<request>\n${job.slice(0, 6_000)}\n</request>\n<answer>\n${reply.text.slice(0, 8_000)}\n</answer>\n${files.join("\n")}` },
    ],
  });
  spend(`review:${r.model ?? model}`, usageMicros(r.model ?? model, r.usage), 1, billed(r.model ?? model, r.usage));
  return parseReview(r.content);
}

export function parseReview(text: string): string | null {
  try {
    const d = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] ?? "") as { ok?: boolean; fix?: unknown[] };
    const fix = (d.fix ?? []).filter((x): x is string => typeof x === "string" && x.length > 0).slice(0, 4);
    return d.ok === false && fix.length ? fix.map((x) => `- ${x}`).join("\n") : null;
  } catch {
    return null;
  }
}

const TEXTS = {
  limit: { ar: "لم تكفِ رسائل اليوم لتشغيل هذه المهمة.", en: "There weren't enough messages left today to run this task." },
  plan: { ar: "المهام الخلفية تحتاج باقة نشطة.", en: "Background tasks need an active pass." },
  budget: { ar: "وصلت إلى حد الاستخدام العادل لباقتك.", en: "Your pass reached its fair-use limit." },
  paused: { ar: "المهام متوقفة مؤقتًا. جرّب تشغيلها مرة أخرى بعد قليل.", en: "Tasks are paused for a short while. Try running it again soon." },
  failed: { ar: "تعذّر إكمال المهمة. جرّب تشغيلها مرة أخرى.", en: "The task couldn't be finished. Try running it again." },
} as const;

/** Claim one task and work on it. True when there was something to do. */
export async function runTask(id?: string): Promise<boolean> {
  const t = await agentDb<Claimed | null>("task_claim", id ? { id } : {});
  if (!t) return false;
  if (t.gave_up) return true;
  const lang = t.input.lang === "en" ? "en" : "ar";
  const meter = new SpendMeter();
  const save = (patch: Record<string, unknown>) => agentDb<{ ok: boolean }>("task_save", { id: t.id, token: t.run_token, ...patch });
  const fail = async (why: keyof typeof TEXTS) => {
    await save({ status: "failed", error: TEXTS[why][lang] });
    if (t.input.scheduled) await notify(t, TEXTS[why]);
    return true;
  };

  if (t.kind === "reminder") {
    await save({ status: "done", result: { text: t.title } });
    await notify(t, { ar: "تذكير من زميل", en: "A reminder from Zamil" });
    return true;
  }
  const tier = t.tier ?? "free";
  if (!AGENT_LIMITS[tier].tasks) return fail("plan");

  const ctrl = new AbortController();
  const steps: ToolStep[] = [...t.steps];
  const approvals: PendingApproval[] = [...(t.state?.approvals ?? [])];
  let dirty = false;
  // Progress for the card, and the way a Stop reaches us.
  const beat = setInterval(() => {
    if (!dirty) return;
    dirty = false;
    void save({ steps }).then((r) => !r.ok && ctrl.abort(), () => undefined);
  }, SAVE_EVERY_MS);
  const stopCheck = setInterval(() => void save({}).then((r) => !r.ok && ctrl.abort(), () => undefined), 15_000);

  try {
    const user = { uid: t.uid, username: t.username };
    const [cfg, spent] = await Promise.all([aiConfig(), spendStatus(t.uid)]);
    const budget = budgetState(tier, spent);
    if (budget === "stop") return await fail("budget");
    if (cfg.off.chat) return await fail("paused");
    if (!t.state && t.attempts === 1) {
      const paid = await piQuota(t.uid, "message", t.input.scheduled ? SCHEDULED_UNITS : TASK_UNITS);
      if (!paid.ok) return await fail("limit");
    }
    const pick = spent?.beta ? await pickModel(t.uid, spent.beta, await lastModel(t.uid)) : null;
    if (spent?.beta && !pick) return await fail("failed");
    const onClaude = pick ? isClaude(pick.id) : usesClaude(cfg, user) && (spent?.today_all ?? 0) < cfg.dailyUsd * 1e6;
    const model = pick?.id ?? (onClaude ? DRIVER_MODEL : driverModel(false));
    const auth = { apiKey: process.env.META_API_KEY?.trim() ?? "", baseURL: baseUrlFromEnv() };
    const tz = validTz(t.input.tz);
    const memories = t.input.memories ?? [];
    const turns = await attachUploads(taskTurns(t.input, t.title), { uid: t.uid, see: onClaude, question: t.input.prompt, meter });
    const kit = await buildKit({
      uid: t.uid,
      username: t.username,
      tier,
      signal: ctrl.signal,
      meter,
      callbackUrl: `https://${siteHost()}/connected`,
      onClaude,
      off: cfg.off,
      room: spent?.beta?.room,
      memoryOn: false,
      message: turns[turns.length - 1],
      typed: `${t.title} ${t.input.prompt}`,
      tz,
      lang,
      memories,
      turns: [],
      kick: () => {},
      later: () => {},
      assistantId: t.input.assistantId,
      background: true,
    });
    const system = systemPromptParts(kit.tools, loadSkills(), new Date(), memories, tz);
    const started = Date.now();
    const known = memories.length ? `\n\n# What you know about the user\n${memories.map((m) => `- ${m.text}`).join("\n")}` : "";
    const emit = (e: AgentEvent) => {
      if (e.type === "tool") {
        const i = steps.findIndex((s) => s.id === e.step.id);
        const now = Date.now();
        if (i < 0) steps.push({ ...e.step, startedAt: now, ...(e.step.status !== "running" ? { endedAt: now } : {}) });
        else steps[i] = { ...steps[i], ...e.step, ...(e.step.status !== "running" ? { endedAt: now } : {}) };
        dirty = true;
      } else if (e.type === "approval") approvals.push(e.approval);
    };
    const result = await runAgent({
      auth,
      model,
      thinking: pick?.effort ?? effortFor(assessDifficulty(t.input.prompt)),
      systemPrompt: system.fixed,
      systemVolatile: kit.roleNote + system.volatile + known + kit.skillsNote + BACKGROUND_NOTE,
      turns,
      tools: kit.tools,
      toolGroups: kit.groups,
      made: madeStore(t.uid),
      codeSteps: true,
      preloadGroups: [...routeGroups(`${t.title} ${t.input.prompt}`, false), ...(kit.appsReady ? ["apps"] : [])],
      emit,
      signal: ctrl.signal,
      serverKey: true,
      consumeQuota: kit.consumeQuota,
      clientId: t.uid,
      memories,
      maxSteps: 30,
      maxTurnMicros: spent?.beta ? betaCap(spent.beta, true) : t.input.scheduled ? SCHEDULED_CAP_MICROS : TASK_CAP_MICROS,
      spend: meter.add,
      search: { provider: cfg.search },
      background: true,
      // Also for a job that began on Claude and goes on after the credit ended.
      fallbackModel: pick ? undefined : driverModel(false),
      promptCacheKey: `zamil-task-${t.id}`,
      resume: t.state?.cp,
      onStep: async (cp) => {
        const more = Date.now() - started < Math.min(SLICE_MS, t.input.sliceMs ?? SLICE_MS);
        const r = await save({ steps, state: { cp, approvals }, ...(more ? {} : { status: "queued" }) });
        if (!r.ok) ctrl.abort();
        return more;
      },
      review: (reply) => reviewWork(`${t.title}\n${t.input.prompt}${t.input.plan?.length ? `\nPlan: ${t.input.plan.join("; ")}` : ""}`, reply, model, auth, meter.add, ctrl.signal),
    });
    if (result.paused) {
      await nudge();
      return true;
    }
    const { reply } = result;
    const text = tidyReply(reply.text.replace(/\n*<<suggest:[^>]*>>[\s"'»”.]*$/, ""), t.input.prompt);
    if (!text && !reply.files?.length && !reply.images?.length) return await fail("failed");
    const learn = t.input.scheduled ? undefined : learnFrom({ tools: steps.filter((s) => s.status === "done").map((s) => s.name).filter((n, i, all) => all.indexOf(n) === i), toolErrors: result.toolErrors, skillUsed: reply.skill, userText: "", paid: true });
    const done: TaskResult = {
      text,
      ...(reply.files?.length ? { files: reply.files.map((f) => (f.url || miniAppId(f) || studioId(f) || codeProjectId(f) ? { ...f, base64: "" } : f)) } : {}),
      ...(reply.images?.length ? { images: reply.images } : {}),
      ...(reply.sources ? { sources: reply.sources } : {}),
      ...(reply.todos ? { todos: reply.todos } : {}),
      ...(reply.draft ? { draft: reply.draft } : {}),
      ...(reply.skill ? { skill: reply.skill } : {}),
      ...(reply.space ? { space: reply.space } : {}),
      ...(learn ? { learn } : {}),
      ...(approvals.length ? { approvals } : {}),
      ...(reply.usage ? { usage: isAdmin(t) ? { ...reply.usage, cost: meter.bill() } : { ...reply.usage, model: "", expert: undefined } } : {}),
    };
    const saved = await save({ status: "done", steps, result: done, micros: meter.bill().micros });
    // Someone who is watching doesn't need a notification for a job of a few seconds.
    if (saved.ok && (t.input.scheduled || Date.now() - Date.parse(t.created_at) > 20_000)) {
      const line = (approvals.length ? { ar: "بانتظار موافقتك: ", en: "Needs your approval: " } : { ar: "", en: "" });
      const preview = text.replace(/[#*_`>|[\]]/g, "").replace(/\s+/g, " ").slice(0, 160);
      await notify(t, { ar: line.ar + preview, en: line.en + preview });
    }
    return true;
  } catch (err) {
    if (ctrl.signal.aborted) return true; // stopped by the user, or taken over
    console.error(JSON.stringify({ event: "task_failed", id: t.id, attempt: t.attempts, error: err instanceof Error ? err.message.slice(0, 300) : "" }));
    // A passing problem: try again from the last checkpoint, a few times.
    if (t.attempts < 6) {
      await save({ status: "queued", steps }).catch(() => undefined);
      return true;
    }
    return await fail("failed").catch(() => true);
  } finally {
    clearInterval(beat);
    clearInterval(stopCheck);
    await meter.flush(t.uid);
  }
}

async function notify(t: Claimed, body: { ar: string; en: string }) {
  const lang = t.input.lang === "en" ? "en" : "ar";
  await Promise.all([
    notifyPi(piAppForHost(null), [{ user_uid: t.uid, title: t.title, body: body[lang], subroute: "/chat?view=tasks" }]),
    pushToUsers([t.uid], { title: { ar: t.title, en: t.title }, body, channel: "replies" }),
  ]).catch(() => undefined);
}

/* ------------------------------ Planning ------------------------------ */

const PLANNER = `You plan a job for Zamil, an AI agent that will do it alone in the background. Its abilities: web search and reading pages, deep reasoning, making PDF/Word/Excel/PowerPoint files, making and editing images, charts, running Python, small interactive web pages, and the user's connected apps (mail, calendar, Drive, Notion…; sending or changing anything waits for the user's approval).
Reply with JSON only: {"title": "2-6 words", "steps": ["…"]}. 2-7 concrete steps in the user's language, each one sentence saying what is done and what comes out of it, in order; the last step is the final result. No step for asking questions, and nothing the abilities can't do.`;

export async function makePlan(uid: string, username: string | null | undefined, prompt: string, turns: TaskInput["turns"]): Promise<{ title: string; steps: string[] }> {
  const claude = usesClaude(await aiConfig(), { uid, username });
  const model = driverModel(claude);
  const meter = new SpendMeter();
  try {
    const r = await aiChat(
      { apiKey: process.env.META_API_KEY?.trim() ?? "", baseURL: baseUrlFromEnv() },
      {
        model,
        reasoningEffort: "low",
        maxTokens: 700,
        messages: [
          { role: "system", content: PLANNER },
          { role: "user", content: `${turns?.length ? `Conversation so far:\n${turns.map((t) => `${t.role}: ${t.content.slice(0, 1_500)}`).join("\n")}\n\n` : ""}Job: ${prompt}` },
        ],
      },
    );
    meter.add(`plan:${r.model ?? model}`, usageMicros(r.model ?? model, r.usage), 1, billed(r.model ?? model, r.usage));
    return parsePlan(r.content, prompt);
  } finally {
    await meter.flush(uid);
  }
}

export function parsePlan(text: string, prompt: string): { title: string; steps: string[] } {
  let d: { title?: unknown; steps?: unknown } = {};
  try {
    d = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] ?? "") as typeof d;
  } catch {
    // Fall back to the request itself as one step.
  }
  const steps = (Array.isArray(d.steps) ? d.steps : []).filter((s): s is string => typeof s === "string" && s.trim() !== "").map((s) => s.trim().slice(0, 300)).slice(0, 8);
  const short = prompt.replace(/\s+/g, " ").trim();
  return { title: (typeof d.title === "string" && d.title.trim() ? d.title.trim() : short).slice(0, 80), steps: steps.length ? steps : [short.slice(0, 300)] };
}
