import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAgent, type LoopCheckpoint } from "@/lib/agent/loop";
import type { Tool } from "@/lib/agent/types";
import { checkFile, scriptErrors } from "@/lib/agent/verify";
import { AGENT_LIMITS, RESEARCH_UNITS, SCHEDULED_CAP_MICROS, SCHEDULED_UNITS, TASK_CAP_MICROS, TASK_UNITS } from "@/lib/agentLimits";
import { costMicros } from "@/lib/ai/pricing";
import { DRIVER_MODEL, EXPERT_MODEL, DEEP_MODEL } from "@/lib/ai/models";
import type { ChatStreamRequest, ChatStreamResult } from "@/lib/meta/client";
import { parsePlan, parseReview, plainTurns, taskTurns, validTick } from "@/lib/server/tasks";
import { automationTools, localToUtc, validTz } from "@/lib/tools/automation";
import { applyEdits } from "@/lib/tools/miniApps";
import { routeGroups } from "@/lib/tools";
import { tierLimits } from "@/lib/server/pi";
import { lockedPage } from "@/lib/lockedPage";
import { miniAppId } from "@/lib/miniAppId";
import { storableChats } from "@/lib/client/chatState";
import { taskPatch, hasNewResults } from "@/lib/client/tasks";

const call = (name: string, args = "{}", id = "t") => ({ id, type: "function" as const, function: { name, arguments: args } });

describe("resumable runs", () => {
  it("continues from the checkpoint as if nothing happened", async () => {
    let ran = 0;
    const step: Tool = { name: "step", description: "s", parameters: { type: "object" }, run: async () => ({ text: `r${++ran}`, sources: [{ title: "S", url: `https://s/${ran}` }] }) };
    const group = { name: "g", description: "g", tools: [{ ...step, name: "extra" }] };
    const requests: ChatStreamRequest[] = [];
    const chat = async (_a: unknown, req: ChatStreamRequest): Promise<ChatStreamResult> => {
      requests.push(JSON.parse(JSON.stringify(req)));
      const n = requests.length;
      const usage = { prompt_tokens: 1_000, completion_tokens: 100 };
      if (n === 1) return { content: "", toolCalls: [call("load_tools", '{"group":"g"}', "a"), call("step", "{}", "b")], finishReason: "tool_calls", usage, raw: [{ type: "tool_use", id: "a", name: "load_tools", input: {} }, { type: "tool_use", id: "b", name: "step", input: {} }] };
      if (n === 2) return { content: "", toolCalls: [call("extra", "{}", "c")], finishReason: "tool_calls", usage };
      req.onDelta?.("finished");
      return { content: "finished", toolCalls: [], finishReason: "stop", usage };
    };
    const base = {
      auth: { apiKey: "k" }, model: DRIVER_MODEL, thinking: "low" as const, systemPrompt: "s", turns: [{ role: "user" as const, content: "go" }],
      tools: [step], toolGroups: [group], emit: () => {}, chat: chat as never,
    };
    let saved: LoopCheckpoint | undefined;
    const first = await runAgent({ ...base, onStep: async (cp) => ((saved = JSON.parse(JSON.stringify(cp))), false) });
    expect(first.paused).toBe(true);
    expect(requests).toHaveLength(1);
    // Another process: only the saved JSON survives.
    const second = await runAgent({ ...base, resume: saved });
    expect(second.paused).toBeUndefined();
    expect(second.reply.text).toBe("finished");
    expect(second.steps).toBe(3);
    expect(second.reply.sources).toHaveLength(2);
    expect(second.usage.prompt).toBe(3_000);
    // Append-only across the pause, and the tool list didn't move.
    expect(requests[1].messages.slice(0, requests[0].messages.length)).toEqual(requests[0].messages);
    expect(requests[2].messages.slice(0, requests[1].messages.length)).toEqual(requests[1].messages);
    expect(requests[1].tools).toEqual(requests[0].tools);
    expect(requests[1].deferredTools).toEqual(requests[0].deferredTools);
    // The loaded group is announced once.
    expect(requests[2].messages.filter((m) => m.role === "tools_loaded")).toHaveLength(1);
  });

  it("sends the work back once when the review finds a problem", async () => {
    let n = 0;
    const chat = async (_a: unknown, req: ChatStreamRequest): Promise<ChatStreamResult> => {
      const text = ++n === 1 ? "half" : "whole";
      req.onDelta?.(text);
      return { content: text, toolCalls: [], finishReason: "stop" };
    };
    const review = vi.fn(async () => "- the table is missing");
    const r = await runAgent({ auth: { apiKey: "k" }, model: DRIVER_MODEL, thinking: "low", systemPrompt: "s", turns: [{ role: "user", content: "go" }], tools: [], emit: () => {}, chat: chat as never, review });
    expect(r.reply.text).toBe("whole");
    expect(review).toHaveBeenCalledTimes(1);
  });

  it("carries the private-data flag from one tool to the next", async () => {
    let seen: boolean | undefined;
    const mail: Tool = { name: "mail", description: "", parameters: { type: "object" }, run: async (_a, ctx) => ((ctx.privateDataSeen = true), { text: "secret" }) };
    const fetcher: Tool = { name: "fetcher", description: "", parameters: { type: "object" }, run: async (_a, ctx) => ((seen = ctx.privateDataSeen), { text: "" }) };
    let n = 0;
    const chat = async (): Promise<ChatStreamResult> => {
      n++;
      return n < 3 ? { content: "", toolCalls: [call(n === 1 ? "mail" : "fetcher")], finishReason: "tool_calls" } : { content: "x", toolCalls: [], finishReason: "stop" };
    };
    await runAgent({ auth: { apiKey: "k" }, model: DRIVER_MODEL, thinking: "low", systemPrompt: "s", turns: [{ role: "user", content: "go" }], tools: [mail, fetcher], emit: () => {}, chat: chat as never });
    expect(seen).toBe(true);
  });
});

describe("checking files", () => {
  const file = (name: string, mime: string, body: string) => ({ name, mime, base64: Buffer.from(body).toString("base64"), size: body.length });
  it("finds placeholders and script errors, and leaves good work alone", async () => {
    expect(await checkFile(file("a.txt", "text/plain", "الاسم: [أدخل الاسم]"))).toHaveLength(1);
    expect(await checkFile(file("a.txt", "text/plain", "تقرير المبيعات لشهر مايو"))).toEqual([]);
    expect(scriptErrors("<script>let a = ;</script>")[0]).toContain("JavaScript error");
    expect(scriptErrors('<script>document.body.onclick=()=>{let a=1;}</script><script type="application/json">{bad</script>')).toEqual([]);
  });
});

describe("mini apps", () => {
  it("survive a reload without their bytes", () => {
    const app = { name: "a.html", mime: "text/html", base64: "PGI+", size: 3, spec: JSON.stringify({ tool: "edit_mini_app", args: { id: "app_0123456789ab", edits: "" } }) };
    expect(miniAppId(app)).toBe("app_0123456789ab");
    const chat = { id: "c", title: "", createdAt: 1, updatedAt: 1, messages: [{ id: "m", role: "agent" as const, createdAt: 1, files: [app, { ...app, name: "b.html", spec: undefined }] }] };
    const kept = storableChats([chat])[0].messages[0].files;
    expect(kept).toHaveLength(1);
    expect(kept?.[0]).toMatchObject({ name: "a.html", base64: "" });
  });
  it("edits only unique text and treats replacements literally", () => {
    expect(applyEdits("<b>1</b><i>2</i>", [{ find: "<b>1</b>", replace: "$&x" }])).toBe("$&x<i>2</i>");
    expect(() => applyEdits("aa", [{ find: "a", replace: "b" }])).toThrow("matches 2 times");
  });
  it("locks the page before any of its own code runs", () => {
    for (const html of ["<!doctype html><html><head><script>x</script></head></html>", "<!doctype html><p>hi</p>", "<p>hi</p>"]) {
      const p = lockedPage(html);
      expect(p.toLowerCase().startsWith("<!doctype html>")).toBe(true);
      expect(p.indexOf("Content-Security-Policy")).toBeGreaterThan(0);
      if (html.includes("<script>x")) expect(p.indexOf("Content-Security-Policy")).toBeLessThan(p.indexOf("<script>x"));
      expect(p).not.toContain("https:");
    }
  });
});

describe("schedules", () => {
  const sent: { action: string; args: Record<string, unknown> }[] = [];
  let answer: unknown = { ok: true, next_run: "2026-12-24T06:00:00Z" };
  beforeEach(() => {
    sent.length = 0;
    Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "http://db", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k", ZAMIL_MEDIA_SECRET: "s3cret" });
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body)) as { p_action: string; p_args: Record<string, unknown> };
      sent.push({ action: b.p_action, args: b.p_args });
      return new Response(JSON.stringify(answer));
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    answer = { ok: true, next_run: "2026-12-24T06:00:00Z" };
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    delete process.env.ZAMIL_MEDIA_SECRET;
  });
  const kick = vi.fn();
  const tool = (name: string, tier: "weekly" | "free" = "weekly") =>
    automationTools({ uid: "u", tier, tz: "Africa/Cairo", lang: "ar", memories: [], turns: [], kick }).find((t) => t.name === name)!;

  it("keeps the user's local time", async () => {
    expect(localToUtc("2026-12-24T08:00", "Africa/Cairo")?.toISOString()).toBe("2026-12-24T06:00:00.000Z");
    expect(localToUtc("2026-07-01T08:00", "Africa/Cairo")?.toISOString()).toBe("2026-07-01T05:00:00.000Z");
    expect(validTz("Mars/Base")).toBe("Africa/Cairo");
    const r = await tool("schedule_create").run({ kind: "task", title: "الميل", prompt: "لخص الميل", time: "08:00" }, {} as never);
    expect(sent[0].args).toMatchObject({ uid: "u", kind: "task", hhmm: "08:00", days: [0, 1, 2, 3, 4, 5, 6], max: AGENT_LIMITS.weekly.schedules });
    expect(r.text).toContain("08:00");
  });
  it("explains the plan's limit", async () => {
    answer = { ok: false, error: "limit", max: 1 };
    await expect(tool("schedule_create").run({ kind: "task", title: "x", prompt: "y", time: "08:00" }, {} as never)).rejects.toThrow("allows 1 active");
  });
  it("starts a background task only on paid passes", async () => {
    await expect(tool("start_background_task", "free").run({ title: "x", task: "y" }, {} as never)).rejects.toThrow("paid passes");
    const r = await tool("start_background_task").run({ title: "تقرير", task: "اعمل تقرير", steps: ["أ", "ب"] }, {} as never);
    expect(r.task?.title).toBe("تقرير");
    expect(kick).toHaveBeenCalledWith(r.task?.id);
  });
  it("accepts only a fresh, signed wake-up", () => {
    const now = 1_798_000_000_000;
    const ts = String(now / 1000);
    const h = (t: string, sig: string) => new Headers({ "x-zamil-ts": t, "x-zamil-sig": sig });
    const good = createHmac("sha256", "s3cret").update(`tick:${ts}`).digest("hex");
    expect(validTick(h(ts, good), now)).toBe(true);
    expect(validTick(h(ts, good), now + 600_000)).toBe(false);
    expect(validTick(h(ts, good.replace(/./, "z")), now)).toBe(false);
    expect(validTick(new Headers(), now)).toBe(false);
  });
});

describe("planning and routing", () => {
  it("reads plans and reviews, and survives bad JSON", () => {
    expect(parsePlan('x {"title":"تقرير","steps":["ابحث","اكتب"]}', "p")).toEqual({ title: "تقرير", steps: ["ابحث", "اكتب"] });
    expect(parsePlan("sorry", "do it").steps).toEqual(["do it"]);
    expect(parseReview('{"ok":true}')).toBeNull();
    expect(parseReview('{"ok":false,"fix":["add prices"]}')).toBe("- add prices");
    expect(parseReview("nonsense")).toBeNull();
  });
  it("keeps the newest turns within the size limit", () => {
    const t = plainTurns([{ role: "user", content: "old".repeat(50) }, { role: "assistant", content: "x" }, { role: "user", content: [{ type: "text", text: "new" }, { type: "image_url" }] }], 520);
    expect(t.at(-1)).toEqual({ role: "user", content: "new\n[image]" });
    expect(taskTurns({ prompt: "p", plan: ["a"] }, "T").at(-1)?.content).toContain("1. a");
  });
  it("loads the right group from the user's words", () => {
    expect(routeGroups("ذكرني بكرة الساعة 5 أكلم أحمد", false)).toContain("automation");
    expect(routeGroups("كل يوم الساعة 8 لخصلي الميل", false)).toContain("automation");
    expect(routeGroups("اعملي حاسبة أقساط", false)).toContain("mini_apps");
    expect(routeGroups("حلل ملف الاكسل ده", false)).toContain("code");
    expect(routeGroups("صباح الخير", false)).toEqual([]);
  });
});

describe("background results in a chat", () => {
  it("fills the message and keeps answered cards", () => {
    const card = { id: "ap_1", message: "", actions: [], details: [], status: "pending" as const };
    const m = { id: "m", role: "agent" as const, createdAt: 1, approvals: [{ ...card, status: "approved" as const }] };
    const p = taskPatch(m, { id: "t", title: "T", kind: "task", status: "done", created_at: "", steps: [], result: { text: "النتيجة", approvals: [card] } });
    expect(p.text).toBe("النتيجة");
    expect(p.approvals?.[0].status).toBe("approved");
    expect(p.task?.status).toBe("done");
    expect(hasNewResults({ tasks: [{ id: "t", title: "", kind: "task", status: "running", created_at: "" }] })).toBe(false);
  });
});

describe("agent work costs no more than the messages it uses", () => {
  // The same message price the plans were built on (tests/budget.test.ts).
  const message = costMicros(DRIVER_MODEL, { prompt: 24_000, cached: 14_000, cacheWrite: 7_000, completion: 1_000 });
  it("tasks and scheduled runs", () => {
    expect(TASK_CAP_MICROS).toBeLessThanOrEqual(TASK_UNITS * message * 1.15);
    expect(SCHEDULED_CAP_MICROS).toBeLessThanOrEqual(SCHEDULED_UNITS * message * 1.15);
  });
  it("deep research (it also uses the day's deep answer)", () => {
    const deep = costMicros(DEEP_MODEL, { prompt: 4_000, cached: 0, completion: 1_800 });
    // Four searches at the most we measured for one (Meta decides how deep it looks).
    const cost = 4 * 9_000 + costMicros(DRIVER_MODEL, { prompt: 4_000, cached: 0, completion: 300 }) + costMicros(EXPERT_MODEL, { prompt: 5_500, cached: 0, completion: 1_800 });
    expect(cost).toBeLessThan(deep + RESEARCH_UNITS * message);
  });
  it("is only for paid passes, research only for Pro", () => {
    expect(AGENT_LIMITS.free).toEqual({ tasks: false, schedules: 0, reminders: 0, research: false, assistants: 0, files: 0, fileChars: 0, records: 0, cards: 0, pages: 0 });
    expect(AGENT_LIMITS.plus.research).toBe(false);
    // Every scheduled task can really run within the day's messages.
    for (const t of ["weekly", "plus", "pro"] as const) expect(AGENT_LIMITS[t].schedules * SCHEDULED_UNITS).toBeLessThan(tierLimits()[t].message / 2);
  });
});
