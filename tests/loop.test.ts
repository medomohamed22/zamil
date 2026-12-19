import { describe, expect, it } from "vitest";
import { runAgent } from "@/lib/agent/loop";
import type { AgentEvent, Tool } from "@/lib/agent/types";
import type { ChatStreamRequest, ChatStreamResult } from "@/lib/meta/client";

type Script = (req: ChatStreamRequest, call: number) => ChatStreamResult;

function fakeChat(script: Script) {
  let call = 0;
  const requests: ChatStreamRequest[] = [];
  const chat = async (_auth: unknown, req: ChatStreamRequest): Promise<ChatStreamResult> => {
    requests.push(JSON.parse(JSON.stringify({ ...req, onDelta: undefined, signal: undefined })));
    const r = script(req, call++);
    if (r.content) req.onDelta?.(r.content);
    return r;
  };
  return { chat, requests };
}

const echoTool: Tool = {
  name: "echo",
  description: "echo",
  parameters: { type: "object", properties: { v: { type: "string" } } },
  preview: (a) => String(a.v),
  run: async (args) => ({ text: `echo:${args.v}`, sources: [{ title: "S", url: "https://s.example" }] }),
};

const failTool: Tool = {
  name: "fail",
  description: "fail",
  parameters: { type: "object" },
  run: async () => {
    throw new Error("boom");
  },
};

function base(tools: Tool[], chat: ReturnType<typeof fakeChat>["chat"], events: AgentEvent[]) {
  return {
    auth: { apiKey: "k" },
    model: "muse-ember-1.1",
    thinking: "low" as const,
    systemPrompt: "sys",
    turns: [{ role: "user" as const, content: "hi" }],
    tools,
    emit: (e: AgentEvent) => events.push(e),
    chat: chat as never,
  };
}

describe("runAgent", () => {
  it("answers directly when the model calls no tools", async () => {
    const events: AgentEvent[] = [];
    const { chat } = fakeChat(() => ({ content: "Hello!", toolCalls: [], finishReason: "stop" }));
    const r = await runAgent(base([echoTool], chat, events));
    expect(r.reply.text).toBe("Hello!");
    expect(r.steps).toBe(1);
    expect(events).toEqual([{ type: "delta", text: "Hello!" }]);
  });

  it("runs parallel tool calls, feeds results back and numbers sources", async () => {
    const events: AgentEvent[] = [];
    const { chat, requests } = fakeChat((_req, n) =>
      n === 0
        ? {
            content: "Checking.",
            toolCalls: [
              { id: "a", type: "function", function: { name: "echo", arguments: '{"v":"1"}' } },
              { id: "b", type: "function", function: { name: "fail", arguments: "{}" } },
            ],
            finishReason: "tool_calls",
          }
        : { content: "Done [1].", toolCalls: [], finishReason: "stop" },
    );
    const r = await runAgent(base([echoTool, failTool], chat, events));
    expect(r.reply.text).toBe("Checking.\n\nDone [1].");
    expect(r.reply.sources).toEqual([{ title: "S", url: "https://s.example" }]);
    const second = requests[1].messages;
    const toolMsgs = second.filter((m) => m.role === "tool") as { tool_call_id: string; content: string }[];
    expect(toolMsgs.map((m) => m.tool_call_id)).toEqual(["a", "b"]);
    expect(JSON.parse(toolMsgs[0].content)).toMatchObject({ ok: true, result: "echo:1", sources: [{ n: 1 }] });
    expect(JSON.parse(toolMsgs[1].content)).toEqual({ ok: false, error: "boom" });
    const steps = events.filter((e) => e.type === "tool").map((e) => (e as { step: { status: string } }).step.status);
    expect(steps.sort()).toEqual(["done", "error", "running", "running"]);
  });

  it("reports bad JSON arguments to the model instead of crashing", async () => {
    const events: AgentEvent[] = [];
    const { chat, requests } = fakeChat((_r, n) =>
      n === 0
        ? { content: "", toolCalls: [{ id: "x", type: "function", function: { name: "echo", arguments: "{bad" } }], finishReason: "tool_calls" }
        : { content: "ok", toolCalls: [], finishReason: "stop" },
    );
    await runAgent(base([echoTool], chat, events));
    const tool = requests[1].messages.find((m) => m.role === "tool") as { content: string };
    expect(JSON.parse(tool.content).ok).toBe(false);
  });

  it("stops after maxSteps and asks for a summary without tools", async () => {
    const events: AgentEvent[] = [];
    const { chat, requests } = fakeChat((req) =>
      req.tools
        ? { content: "", toolCalls: [{ id: "l", type: "function", function: { name: "echo", arguments: '{"v":"x"}' } }], finishReason: "tool_calls" }
        : { content: "Summary.", toolCalls: [], finishReason: "stop" },
    );
    const r = await runAgent({ ...base([echoTool], chat, events), maxSteps: 3 });
    expect(r.steps).toBe(3);
    expect(requests).toHaveLength(4);
    expect(requests[3].tools).toBeUndefined();
    expect(r.reply.text).toBe("Summary.");
  });
});

describe("per-step limits", () => {
  it("runs at most 6 calls per step and rejects the rest", async () => {
    const events: AgentEvent[] = [];
    const calls = Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, type: "function" as const, function: { name: "echo", arguments: `{"v":"${i}"}` } }));
    const { chat, requests } = fakeChat((_r, n) =>
      n === 0 ? { content: "", toolCalls: calls, finishReason: "tool_calls" } : { content: "ok", toolCalls: [], finishReason: "stop" },
    );
    await runAgent(base([echoTool], chat, events));
    const results = requests[1].messages.filter((m) => m.role === "tool").map((m) => JSON.parse((m as { content: string }).content));
    expect(results.filter((r) => r.ok)).toHaveLength(6);
    expect(results[7].error).toMatch(/Too many tool calls/);
  });
});

describe("tool list stays the same across turns", () => {
  const groupTool = (name: string): Tool => ({ name, description: name, parameters: { type: "object" }, run: async () => ({ text: name }) });
  const groups = [
    { name: "files", description: "files", tools: [groupTool("create_pdf")] },
    { name: "extras", description: "extras", tools: [groupTool("chart")] },
  ];
  const toolNames = async (preload: string[]) => {
    const { chat, requests } = fakeChat(() => ({ content: "ok", toolCalls: [], finishReason: "stop" }));
    const r = await runAgent({ ...base([echoTool], chat, []), toolGroups: groups, preloadGroups: preload });
    return { wire: JSON.stringify(requests[0].tools), groups: r.reply.toolGroups };
  };
  it("builds the same list whatever order groups are asked in, and reports them", async () => {
    const a = await toolNames(["extras", "files"]);
    const b = await toolNames(["files", "extras", "files"]);
    expect(a.wire).toBe(b.wire);
    expect(a.groups).toEqual(["files", "extras"]);
  });
  it("keeps the load_tools text identical whichever groups are loaded", async () => {
    const pick = (wire: string) => (JSON.parse(wire) as { function: { name: string; description: string } }[]).find((t) => t.function.name === "load_tools")!.function.description;
    expect(pick((await toolNames([])).wire)).toBe(pick((await toolNames(["files"])).wire));
  });
});
