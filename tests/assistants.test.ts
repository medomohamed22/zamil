import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAgent } from "@/lib/agent/loop";
import type { AgentEvent, Tool } from "@/lib/agent/types";
import { costMicros } from "@/lib/ai/pricing";
import { SpendMeter } from "@/lib/ai/spend";
import { templates, ASSISTANT_ICONS } from "@/lib/assistants";
import { messagesForApi } from "@/lib/client/chatState";
import type { ChatStreamRequest, ChatStreamResult } from "@/lib/meta/client";
import { systemPromptParts } from "@/lib/agent/prompt";
import { buildKit } from "@/lib/server/agentKit";
import { compact, compactResult, knownNote, learnActions, slimDef } from "@/lib/server/appData";
import { buildTools } from "@/lib/tools";
import { indexParts, rankHits, searchFilesTool, toKeys } from "@/lib/tools/library";
import { loadSkills } from "@/lib/skills/loader";

const call = (name: string, args: object = {}, id = "t") => ({ id, type: "function" as const, function: { name, arguments: JSON.stringify(args) } });
const image: Tool = { name: "generate_image", description: "d", parameters: { type: "object", properties: { prompt: { type: "string" } }, required: ["prompt"], additionalProperties: false }, run: async () => ({ text: "made" }) };

function start(script: (req: ChatStreamRequest, n: number) => ChatStreamResult, extra: Record<string, unknown> = {}) {
  const seen: ChatStreamRequest[] = [];
  const events: AgentEvent[] = [];
  const chat = async (_a: unknown, req: ChatStreamRequest) => {
    seen.push(JSON.parse(JSON.stringify(req)));
    const r = script(req, seen.length);
    if (r.content) req.onDelta?.(r.content);
    return r;
  };
  const done = runAgent({ auth: { apiKey: "k" }, model: "claude-haiku-5-5", thinking: "low", systemPrompt: "s", turns: [{ role: "user", content: "x" }], tools: [image], emit: (e) => events.push(e), chat: chat as never, ...extra });
  return { done, seen, events };
}
const say = (content: string): ChatStreamResult => ({ content, toolCalls: [], finishReason: "stop" });
const use = (...toolCalls: ReturnType<typeof call>[]): ChatStreamResult => ({ content: "", toolCalls, finishReason: "tool_calls" });

describe("closing words", () => {
  it("finish the turn in one model call", async () => {
    const { done, seen } = start(() => use(call("generate_image", { prompt: "cat", final_reply: "جاهزة!" })));
    expect((await done).reply.text).toBe("جاهزة!");
    expect(seen).toHaveLength(1);
  });
  it("are ignored when the call failed or wasn't alone", async () => {
    const bad: Tool = { ...image, run: async () => { throw new Error("no"); } };
    const a = start((_q, n) => (n === 1 ? use(call("generate_image", { prompt: "cat", final_reply: "done!" })) : say("It failed.")), { tools: [bad] });
    expect((await a.done).reply.text).toBe("It failed.");
    const b = start((_q, n) => (n === 1 ? use(call("generate_image", { prompt: "a", final_reply: "one" }, "1"), call("generate_image", { prompt: "b", final_reply: "two" }, "2")) : say("Both.")));
    expect((await b.done).reply.text).toBe("Both.");
  });
  it("aren't offered to background work, which is reviewed first", async () => {
    const { done, seen } = start(() => say("ok"), { background: true });
    await done;
    expect(JSON.stringify(seen[0].tools)).not.toContain("final_reply");
  });
});

describe("adding to a running reply", () => {
  it("reaches the model before its next step, and is acknowledged", async () => {
    const queue = [["بالعربي"], []];
    const { done, seen, events } = start((_q, n) => (n === 1 ? use(call("generate_image", { prompt: "cat" })) : say("تمام")), { takeSteer: async () => queue.shift() ?? [] });
    await done;
    expect(JSON.stringify(seen[1].messages.at(-1))).toContain("بالعربي");
    expect(events).toContainEqual({ type: "steered", texts: ["بالعربي"] });
  });
  it("continues a reply that was just ending, keeping history append-only", async () => {
    const queue = [["وزود مثال"], []];
    const { done, seen } = start((_q, n) => say(n === 1 ? "الشرح." : "المثال."), { takeSteer: async (last: boolean) => (last ? (queue.shift() ?? []) : []) });
    expect((await done).reply.text).toBe("الشرح.\n\nالمثال.");
    expect(seen[1].messages.slice(0, seen[0].messages.length)).toEqual(seen[0].messages);
    expect(seen[1].messages.at(-2)).toMatchObject({ role: "assistant", content: "الشرح." });
  });
  it("stays with the question it belonged to in later turns", () => {
    const out = messagesForApi([
      { id: "1", role: "user", text: "اشرح", createdAt: 1 },
      { id: "2", role: "agent", text: "شرح", createdAt: 2, added: [{ text: "بمثال", ok: true }, { text: "ضايعة", ok: false }] },
      { id: "3", role: "user", text: "شكرا", createdAt: 3 },
    ]);
    expect(out[0].content).toContain("بمثال");
    expect(JSON.stringify(out)).not.toContain("ضايعة");
  });
});

describe("app traffic", () => {
  it("drops noise and keeps what matters", () => {
    const mail = { data: { messages: [{ subject: "Hi", messageText: `<html><style>x{}</style><body><p>Hello&nbsp;Ali</p><br>${"word ".repeat(900)}</body></html>`, raw: "A".repeat(5_000), labels: [], x: null, link: `https://a.com/${"b".repeat(500)}` }] } };
    const out = compactResult("COMPOSIO_MULTI_EXECUTE_TOOL", mail);
    expect(out).toContain("Hello Ali");
    expect(out).toContain("5000 characters of data");
    expect(out).toContain("https://a.com/");
    expect(out).not.toMatch(/style|labels|null/);
    expect(out.length).toBeLessThan(3_500);
  });
  it("keeps arguments that happen to be called title", () => {
    const schema = { properties: { title: { type: "string", title: "Title", examples: ["a"], description: "The title" } }, required: ["title"], title: "Req" };
    expect(compact(schema, { text: 500, schema: true })).toEqual({ properties: { title: { type: "string", description: "The title" } }, required: ["title"] });
  });
  it("remembers which actions worked, without any of the user's data", () => {
    const known = learnActions({}, { tools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: { query: "from:ali@secret.com", max_results: 1 } }, { tool_slug: "bad slug", arguments: {} }] }, 5)!;
    expect(known).toEqual({ GMAIL_FETCH_EMAILS: { args: "query: string, max_results: number", at: 5 } });
    expect(knownNote(known)).toContain("- GMAIL_FETCH_EMAILS {query: string, max_results: number}");
    expect(learnActions(known, { tools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: { query: "x", max_results: 3 } }] }, 6)).toBeNull();
    expect(knownNote({})).toBe("");
  });
  it("shortens the tools we know and passes on the others", () => {
    const def = { type: "function" as const, function: { name: "COMPOSIO_SEARCH_TOOLS", description: "x".repeat(4_000), parameters: {} } };
    expect(JSON.stringify(slimDef(def)).length).toBeLessThan(1_600);
    const other = { type: "function" as const, function: { name: "COMPOSIO_NEW", description: "y", parameters: {} } };
    expect(slimDef(other)).toBe(other);
  });
});

describe("file library", () => {
  it("indexes and searches Arabic by word forms", () => {
    expect(toKeys("ما هي قيمة الإيجار؟")).toEqual(expect.arrayContaining(["ايجار"]));
    expect(toKeys("؟؟ !")).toBeNull();
    expect(toKeys("a'b | c\\ & drop:* !x")?.join("")).not.toMatch(/['&!:\\]/);
    const parts = indexParts("العقد الأول.\n\n".repeat(300));
    expect(parts.length).toBeGreaterThan(2);
    expect(parts[0].k).toContain("عقد");
    const row = (part: number, text: string, note?: string) => ({ file: "a.pdf", id: "f", part, of: 3, text, note });
    const found = { total: 300, df: { شركه: 250 }, rows: [row(1, "الشركة والشركة والشركة"), row(2, "تلتزم الشركة بغرامة"), row(3, "تصرف في اليوم الأخير", "موعد الصرف | الراتب، المرتب")] };
    expect(rankHits("غرامات الشركة", found)[0].part).toBe(2);
    expect(rankHits("الراتب بينزل امتى", found).map((r) => r.part)).toEqual([3]);
  });
  it("keeps an assistant inside its own files", async () => {
    await expect(searchFilesTool("u", ["f_1"]).run({ file: "f_2", part: 1 }, {} as never)).rejects.toThrow("isn't one of");
  });
});

describe("assistants", () => {
  let kit: unknown;
  beforeEach(() => {
    Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "http://db", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k", ZAMIL_MEDIA_SECRET: "s" });
    vi.stubGlobal("fetch", async (u: string) => new Response(JSON.stringify(/zamil_sites_call/.test(u) ? [] : /zamil_extra_call/.test(u) ? null : kit)));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "ZAMIL_MEDIA_SECRET"]) delete process.env[k];
  });
  const base = { uid: "u", meter: new SpendMeter(), callbackUrl: "", onClaude: true, memoryOn: false, typed: "", tz: "Africa/Cairo", lang: "ar" as const, memories: [], turns: [], kick: () => {}, later: () => {} };
  const files = [{ id: "f_1", name: "عقد.pdf", info: "", parts: 3 }, { id: "f_2", name: "سري.pdf", info: "", parts: 2 }];

  it("get their role, skills and only their files", async () => {
    kit = { skills: [{ name: "تقرير", description: "d", body: "b" }], assistant: { id: "a", name: "محاسب", instructions: "دقيق", skills: ["تقرير", "محذوفة"], file_ids: ["f_1", "gone"], starters: [], icon: "list", description: "" }, files };
    const k = await buildKit({ ...base, tier: "plus", assistantId: "a" });
    expect(k.roleNote).toContain("محاسب");
    expect(k.roleNote).toContain("عقد.pdf");
    expect(k.roleNote).not.toMatch(/سري|محذوفة/);
    expect(k.tools.some((t) => t.name === "search_files")).toBe(true);
  });
  it("cost nothing when they aren't used", async () => {
    kit = { skills: [], assistant: null, files: [] };
    const k = await buildKit({ ...base, tier: "plus" });
    expect(k.roleNote).not.toMatch(/Your role|saved brand|Learned from/);
    expect(k.tools.some((t) => t.name === "search_files")).toBe(false);
  });
  it("ready-made ones are complete in both languages", () => {
    for (const lang of ["ar", "en"] as const) {
      expect(templates(lang)).toHaveLength(6);
      for (const x of templates(lang)) {
        expect(ASSISTANT_ICONS as readonly string[]).toContain(x.icon);
        expect(x.starters).toHaveLength(3);
        expect(x.instructions.length).toBeGreaterThan(200);
      }
    }
  });
});

describe("prompt size", () => {
  it("stays small: every step of every reply carries it", () => {
    const tools = buildTools({ webSearch: true, memory: true });
    expect(systemPromptParts(tools, loadSkills(), new Date(), []).fixed.length).toBeLessThan(9_200);
    // Which models run behind Zamil is private.
    expect(systemPromptParts(tools, [], new Date(), []).fixed).not.toMatch(/anthropic|claude|muse|\bmeta\b/i);
  });
  it("prices the hour-long cache at twice the input", () => {
    expect(costMicros("claude-haiku-5-5", { prompt: 10_000, cached: 0, cacheWrite: 10_000, cacheWrite1h: 10_000, completion: 0 })).toBe(2_000);
    expect(costMicros("claude-haiku-5-5", { prompt: 10_000, cached: 0, cacheWrite: 10_000, completion: 0 })).toBe(1_250);
  });
});
