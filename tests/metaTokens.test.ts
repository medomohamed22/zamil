import { afterEach, describe, expect, it, vi } from "vitest";
import { streamChat } from "@/lib/meta/client";

afterEach(() => vi.unstubAllGlobals());

describe("Muse token cap", () => {
  it("leaves room for thinking on top of the answer, and stays unset when there is no cap", async () => {
    const sent: { max_tokens?: number }[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response('data: {"choices":[{"delta":{"content":"ready"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { headers: { "Content-Type": "text/event-stream" } });
    });
    const ask = (reasoningEffort: string, maxTokens?: number) =>
      streamChat({ apiKey: "k", baseURL: "https://meta.test/v1" }, { model: "muse-ember-1.1", reasoningEffort, maxTokens, messages: [{ role: "user", content: "hi" }] });
    expect((await ask("low", 50)).content).toBe("ready");
    await ask("minimal", 300);
    await ask("medium", 700);
    await ask("medium");
    expect(sent.map((b) => b.max_tokens)).toEqual([1_550, 600, 4_700, undefined]);
  });
});
