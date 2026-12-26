import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryForgetTool, memorySaveTool } from "@/lib/tools/memory";
import { generateVideoTool } from "@/lib/tools/video";
import { parseMemories } from "@/lib/agent/request";
import { buildSystemPrompt } from "@/lib/agent/prompt";
import { buildTools } from "@/lib/tools";
import { madeStore } from "@/lib/server/made";
import type { AgentEvent, ToolContext } from "@/lib/agent/types";

function ctx(over: Partial<ToolContext> = {}): ToolContext & { events: AgentEvent[] } {
  const events: AgentEvent[] = [];
  return {
    apiKey: "k",
    baseURL: "https://meta.test/v1",
    model: "muse-ember-1.1",
    thinking: "low",
    imageRefs: new Map(),
    made: madeStore(),
    serverKey: false,
    clientId: "c",
    memories: [],
    emit: (e) => events.push(e),
    events,
    ...over,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("memory tools", () => {
  it("saves, then forgets", async () => {
    const c = ctx();
    const saved = await memorySaveTool.run({ fact: "  Works as a   designer in Cairo " }, c);
    expect(saved.memory).toMatchObject({ action: "saved", item: { text: "Works as a designer in Cairo" } });
    const id = (saved.memory as { item: { id: string } }).item.id;
    expect(id).toMatch(/^m_[a-z0-9]{10}$/);
    const forgot = await memoryForgetTool.run({ id }, c);
    expect(forgot.memory).toEqual({ action: "forgot", id });
    expect(c.memories).toHaveLength(0);
  });
  it("refuses card numbers and a full memory", async () => {
    await expect(memorySaveTool.run({ fact: "My card is 4111 1111 1111 1111" }, ctx())).rejects.toThrow(/card/);
    const full = ctx({ memories: Array.from({ length: 50 }, (_, i) => ({ id: `m_${i}abcd`, text: "x" })) });
    await expect(memorySaveTool.run({ fact: "new" }, full)).rejects.toThrow(/full/);
  });
  it("parses only well-formed memories and shows them in the prompt when on", () => {
    const mem = parseMemories([{ id: "m_abc123", text: "Prefers Egyptian Arabic" }, { id: "bad", text: "x" }, "junk"]);
    expect(mem).toEqual([{ id: "m_abc123", text: "Prefers Egyptian Arabic" }]);
    const on = buildSystemPrompt(buildTools({ webSearch: false, memory: true }), [], new Date(), mem);
    expect(on).toContain("- [m_abc123] Prefers Egyptian Arabic");
    const off = buildSystemPrompt(buildTools({ webSearch: false, memory: false }), [], new Date(), mem);
    expect(off).not.toContain("Prefers Egyptian Arabic");
  });
});

describe("generate_video", () => {
  it("creates a job, polls until completed and reports progress", async () => {
    vi.useFakeTimers();
    const statuses = ["in_progress", "completed"];
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push(`${init.method ?? "POST"} ${url}`);
        const body =
          init.method === "GET"
            ? { id: "video_abcdef123456", status: statuses.shift(), progress: 50, seconds: "5" }
            : { id: "video_abcdef123456", status: "queued", progress: 0 };
        return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    const c = ctx();
    const p = generateVideoTool.run({ prompt: "a boat", ratio: "9:16", duration: 30 }, c);
    await vi.runAllTimersAsync();
    const r = await p;
    expect(calls[0]).toBe("POST https://meta.test/v1/videos");
    expect(calls.filter((x) => x.startsWith("GET"))).toHaveLength(2);
    expect(r.videos?.[0]).toMatchObject({ id: "video_abcdef123456", width: 720, height: 1280, seconds: 5 });
    expect(c.events[0]).toMatchObject({ type: "video_pending", progress: 0 });
  });
});
