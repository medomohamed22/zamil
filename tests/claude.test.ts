import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildClaudeRequest, streamClaude, toClaudeMessages } from "@/lib/claude/client";
import { runAgent, type ToolGroup } from "@/lib/agent/loop";
import { expertTool } from "@/lib/tools/expert";
import { MetaApiError, toMetaMessages, type ChatStreamRequest, type ChatStreamResult, type WireMessage } from "@/lib/meta/client";
import type { AgentEvent, Tool } from "@/lib/agent/types";

const tool = (name: string, text = "ok"): Tool => ({ name, description: name, parameters: { type: "object", properties: {} }, run: async () => ({ text }) });
const call = (name: string, args = "{}", id = "t1") => ({ id, type: "function" as const, function: { name, arguments: args } });

function run(script: (req: ChatStreamRequest, n: number) => ChatStreamResult, extra: Record<string, unknown> = {}) {
  const requests: ChatStreamRequest[] = [];
  const events: AgentEvent[] = [];
  const spent: [string, number][] = [];
  const chat = async (_a: unknown, req: ChatStreamRequest) => {
    requests.push(JSON.parse(JSON.stringify({ ...req, signal: undefined })));
    const r = script(req, requests.length);
    if (r.content) req.onDelta?.(r.content);
    return r;
  };
  const result = runAgent({
    auth: { apiKey: "k" },
    model: "claude-haiku-5-5",
    thinking: "low",
    systemPrompt: "sys",
    systemVolatile: " today",
    turns: [{ role: "user", content: "hi" }],
    tools: [tool("a")],
    emit: (e) => events.push(e),
    fallbackModel: "muse-ember-1.1",
    spend: (k, m) => spent.push([k, m]),
    chat: chat as never,
    ...extra,
  });
  return { result, requests, events, spent };
}

const group: ToolGroup = { name: "files", description: "files", tools: [tool("create_pdf")] };

describe("Claude in the agent loop", () => {
  it("keeps the tool list fixed and announces a loaded group instead", async () => {
    const raw = [{ type: "thinking", thinking: "", signature: "s" }, { type: "tool_use", id: "t1", name: "load_tools", input: { group: "files" } }];
    const { result, requests } = run(
      (_r, n) => (n === 1 ? { content: "", toolCalls: [call("load_tools", '{"group":"files"}')], finishReason: "tool_calls", raw } : { content: "done", toolCalls: [], finishReason: "stop" }),
      { toolGroups: [group] },
    );
    await result;
    expect(requests[1].tools).toEqual(requests[0].tools);
    expect(requests[1].deferredTools?.map((t) => t.function.name)).toEqual(["create_pdf"]);
    // Append-only: the first request is a prefix of the second.
    expect(requests[1].messages.slice(0, requests[0].messages.length)).toEqual(requests[0].messages);
    const sent = toClaudeMessages(requests[1].messages, requests[1].cacheHistoryAt);
    expect(sent[1]).toEqual({ role: "assistant", content: raw });
    expect(sent.at(-1)).toEqual({ role: "system", content: [{ type: "tool_addition", tool: { type: "tool_reference", name: "create_pdf" } }] });
  });

  it("lets Meta finish the reply when Claude fails", async () => {
    const { result, requests } = run((req) => {
      if (req.model.startsWith("claude")) throw new MetaApiError(529, "overloaded");
      return { content: "from backup", toolCalls: [], finishReason: "stop" };
    });
    const r = await result;
    expect(r.reply.text).toBe("from backup");
    expect(r.failedOver).toBe("upstream_error");
    expect(requests.map((q) => q.model)).toEqual(["claude-haiku-5-5", "muse-ember-1.1"]);
    expect(requests[1].deferredTools).toBeUndefined();
  });

  it("never runs a tool call that was cut off", async () => {
    let ran = 0;
    const t: Tool = { ...tool("a"), run: async () => ({ text: String(++ran) }) };
    const { result } = run((_q, n) => (n === 1 ? { content: "", toolCalls: [call("a")], finishReason: "length" } : { content: "ok", toolCalls: [], finishReason: "stop" }), { tools: [t] });
    expect((await result).reply.text).toBe("ok");
    expect(ran).toBe(0);
  });

  it("stops working once the reply's budget is spent", async () => {
    const { result, requests } = run(
      () => ({ content: "", toolCalls: [call("a")], finishReason: "tool_calls", usage: { prompt_tokens: 100_000, completion_tokens: 0 } }),
      { maxTurnMicros: 15_000 },
    );
    await result;
    // Two paid steps, then one last answer without tools.
    expect(requests).toHaveLength(3);
    expect(requests[2].toolChoice).toBe("none");
    expect(requests[2].tools).toEqual(requests[0].tools);
  });

  it("reports a refusal", async () => {
    const { result } = run(() => ({ content: "", toolCalls: [], finishReason: "refusal" }));
    expect((await result).refused).toBe(true);
  });
});

describe("conversion", () => {
  it("joins tool results in one user message and flags failures", () => {
    const msgs: WireMessage[] = [
      { role: "system", content: "s" },
      { role: "user", content: "q" },
      { role: "assistant", content: null, tool_calls: [call("a", "{}", "1"), call("b", "{}", "2")] },
      { role: "tool", tool_call_id: "1", content: '{"ok":true}' },
      { role: "tool", tool_call_id: "2", content: '{"ok":false,"error":"x"}' },
    ];
    const out = toClaudeMessages(msgs, 1);
    expect(out).toHaveLength(3);
    expect(out[2].content).toEqual([
      { type: "tool_result", tool_use_id: "1", content: '{"ok":true}' },
      { type: "tool_result", tool_use_id: "2", content: '{"ok":false,"error":"x"}', is_error: true, cache_control: { type: "ephemeral" } },
    ]);
    // The end of the history is a cache point of its own.
    expect(out[0].content).toEqual([{ type: "text", text: "q", cache_control: { type: "ephemeral" } }]);
  });

  it("builds requests each model accepts", () => {
    const base = { messages: [{ role: "system" as const, content: "fixed", volatile: "date" }, { role: "user" as const, content: "q" }] };
    const haiku = buildClaudeRequest({ ...base, model: "claude-haiku-5-5", reasoningEffort: "minimal", cacheHistoryAt: 1 });
    expect(haiku.thinking).toEqual({ type: "disabled" });
    expect(haiku.system).toEqual([{ type: "text", text: "fixed", cache_control: { type: "ephemeral", ttl: "1h" } }, { type: "text", text: "date" }]);
    const opus = buildClaudeRequest({ ...base, model: "claude-opus-5-6", reasoningEffort: "minimal" });
    expect(opus.thinking).toBeUndefined();
    expect(opus.fallbacks).toBe("default");
  });

  it("sends Meta only what Meta understands", () => {
    expect(toMetaMessages([{ role: "system", content: "a", volatile: "b" }, { role: "assistant", content: "x", raw: [1] }, { role: "tools_loaded", names: ["t"] }])).toEqual([
      { role: "system", content: "ab" },
      { role: "assistant", content: "x" },
    ]);
  });
});

describe("over the wire (real SDK, local server)", () => {
  let server: Server;
  const bodies: Record<string, unknown>[] = [];
  const headers: string[] = [];
  const sse = (events: Record<string, unknown>[]) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = "";
      req.on("data", (d) => (raw += d));
      req.on("end", () => {
        const body = JSON.parse(raw) as { model: string };
        bodies.push(body);
        headers.push(String(req.headers["anthropic-beta"] ?? ""));
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.end(
          sse([
            { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, cache_read_input_tokens: 90, cache_creation_input_tokens: 5, output_tokens: 1 } } },
            { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
            { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "الحل " } },
            { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "42" } },
            { type: "content_block_stop", index: 0 },
            { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 20 } },
            { type: "message_stop" },
          ]),
        );
      });
    });
    await new Promise<void>((r) => server.listen(0, r));
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    process.env.ANTHROPIC_API_KEY = "sk-test";
  });
  afterAll(() => {
    server.close();
    delete process.env.ANTHROPIC_BASE_URL;
    delete process.env.ANTHROPIC_API_KEY;
  });

  it("streams text and counts cached tokens", async () => {
    let got = "";
    const r = await streamClaude({ apiKey: "" }, { model: "claude-haiku-5-5", messages: [{ role: "user", content: "q" }], onDelta: (d) => (got += d) });
    expect(got).toBe("الحل 42");
    expect(r).toMatchObject({ content: "الحل 42", finishReason: "stop", usage: { prompt_tokens: 105, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 90, cache_write_tokens: 5 } } });
  });

  it("the expert writes straight to the user and ends the turn", async () => {
    const used: string[] = [];
    const expert = expertTool({ deep: true, message: { role: "user", content: "سؤال صعب" }, use: async (k) => (used.push(k), k === "smart") });
    const { result, requests, spent } = run(() => ({ content: "", toolCalls: [call("ask_expert", '{"task":"solve"}')], finishReason: "tool_calls" }), { tools: [expert], forceTool: "ask_expert" });
    const r = await result;
    expect(r.reply.text).toBe("الحل 42");
    expect(requests).toHaveLength(1);
    expect(requests[0].toolChoice).toEqual({ name: "ask_expert" });
    // Deep was used up, so the regular expert answered.
    expect(used).toEqual(["deep", "smart"]);
    expect(r.reply.usage?.expert).toBe("claude-sonnet-5-6");
    expect(spent.some(([k, m]) => k === "expert:claude-sonnet-5-6" && m > 0)).toBe(true);
    expect(headers.at(-1)).toContain("server-side-fallback");
    expect(JSON.stringify(bodies.at(-1)?.messages)).toContain("سؤال صعب");
  });
});
