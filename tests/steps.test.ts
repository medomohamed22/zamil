import { describe, expect, it, vi } from "vitest";
import { validateArgs } from "@/lib/agent/loop";
import { runProgram, runStepsTool } from "@/lib/agent/steps";
import type { Tool, ToolContext } from "@/lib/agent/types";

const run = (code: string, call: (n: string, a: Record<string, unknown>) => Promise<string> = async (n, a) => `${n}:${JSON.stringify(a)}`, signal?: AbortSignal) =>
  runProgram(code, { names: ["web_fetch", "calculate"], call, signal, cpuMs: 400 });

describe("the program sandbox", () => {
  it("calls tools, together or one after the other, and returns a value", async () => {
    let open = 0;
    let most = 0;
    const r = await run(
      `const a = await Promise.all([1, 2, 3].map((i) => tools.calculate({ expression: String(i) })));
       console.log("first", a.length);
       const last = await tools.web_fetch({ url: a[2] });
       return { a, last };`,
      async (n, x) => {
        most = Math.max(most, ++open);
        await new Promise((go) => setTimeout(go, 15));
        open--;
        return n === "web_fetch" ? "نص" : `=${x.expression}`;
      },
    );
    expect(r).toEqual({ value: { a: ["=1", "=2", "=3"], last: "نص" }, logs: ["first 3"] });
    expect(most).toBe(3);
  });
  it("lets the program handle a failed call, and reports one it didn't handle", async () => {
    const bad = async () => Promise.reject(new Error("site is down"));
    expect((await run(`try { await tools.web_fetch({}) } catch (e) { return e.message }`, bad)).value).toBe("site is down");
    await expect(run(`await tools.web_fetch({}); return 1`, bad)).rejects.toThrow("site is down");
    await expect(run(`return nothing.here`)).rejects.toThrow(/ReferenceError/);
    await expect(run(`return (`)).rejects.toThrow(/SyntaxError/);
  });
  it("has nothing of ours inside", async () => {
    const r = await run(`return [typeof process, typeof require, typeof fetch, typeof setTimeout, typeof globalThis.Buffer,
      (() => { try { return Function("return typeof process")() } catch (e) { return "no" } })(), typeof tools.create_pdf]`);
    expect(r.value).toEqual(["undefined", "undefined", "undefined", "undefined", "undefined", "undefined", "undefined"]);
    await expect(run(`return import("node:fs").then((f) => Object.keys(f).length)`)).rejects.toThrow();
    expect(Object.prototype).not.toHaveProperty("polluted");
    await run(`Object.prototype.polluted = 1; return 1`);
    expect({}).not.toHaveProperty("polluted");
  });
  it("stops endless loops, huge memory and a cancelled request", async () => {
    await expect(run(`while (true) {}`)).rejects.toThrow();
    await expect(run(`await tools.calculate({}); while (true) {}`)).rejects.toThrow();
    await expect(run(`const x = []; while (true) x.push("a".repeat(1e6) + x.length)`)).rejects.toThrow();
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 30);
    await expect(run(`await tools.web_fetch({}); return 1`, () => new Promise(() => undefined), stop.signal)).rejects.toThrow(/stopped/i);
  }, 20_000);
});

const fake = (name: string, run: Tool["run"], props: object = { q: { type: "string" } }): Tool => ({ name, description: name, parameters: { type: "object", properties: props, additionalProperties: false }, run });
const ctx = { imageRefs: new Map(), trustedUrls: new Set() } as unknown as ToolContext;

describe("run_steps", () => {
  const seen: { name: string; ctx: ToolContext }[] = [];
  const note = (name: string, text = name) => fake(name, async (_a, c) => (seen.push({ name, ctx: c }), { text, ...(name === "web_fetch" ? { sources: [{ title: "A", url: "https://a.com/1" }] } : {}) }));
  const danger = vi.fn();
  const tools = [note("web_fetch", "x".repeat(50_000)), note("search_files"), note("weather"), fake("generate_image", danger), fake("record_add", danger)];
  const make = () => runStepsTool({ tools, validate: validateArgs })!;

  it("offers reading tools only", async () => {
    expect(make().description).toContain("weather({q?})");
    expect(make().description).not.toMatch(/generate_image|record_add/);
    await expect(make().run({ code: `return await tools.record_add({})` }, ctx)).rejects.toThrow();
    expect(danger).not.toHaveBeenCalled();
    expect(runStepsTool({ tools: tools.slice(3), validate: validateArgs })).toBeNull();
  });
  it("sends back the short result, not the pages, and only cites links it kept", async () => {
    const r = await make().run({ code: `const p = await tools.web_fetch({}); return { size: p.length, url: "https://a.com/1" }` }, ctx);
    expect(r.text).toBe('{"size":50000,"url":"https://a.com/1"}');
    expect(r.sources).toHaveLength(1);
    expect((await make().run({ code: `await tools.web_fetch({}); return "ok"` }, ctx)).sources).toBeUndefined();
  });
  it("checks arguments and limits calls", async () => {
    await expect(make().run({ code: `return await tools.weather({ nope: 1 })` }, ctx)).rejects.toThrow("additional properties");
    const r = await make().run({ code: `let ok = 0, no = 0; for (let i = 0; i < 40; i++) { try { await tools.web_fetch({}); ok++ } catch { no++ } } return { ok, no }` }, ctx);
    expect(JSON.parse(r.text)).toEqual({ ok: 10, no: 30 });
  });
  it("treats the web as closed after the user's own files were read", async () => {
    seen.length = 0;
    await make().run({ code: `await tools.web_fetch({}); await tools.search_files({}); await tools.web_fetch({}); return 1` }, ctx);
    expect(seen.map((s) => [s.name, Boolean(s.ctx.privateDataSeen)])).toEqual([["web_fetch", false], ["search_files", true], ["web_fetch", true]]);
  });
});

describe("run_steps in a reply", () => {
  it("runs inside the normal loop, shows progress and gives the model only the result", async () => {
    const { runAgent } = await import("@/lib/agent/loop");
    const events: string[] = [];
    let second = "";
    let offered: string[] = [];
    const chat = vi.fn(async (_auth: unknown, req: { messages: { role: string; content?: unknown }[]; tools?: { function: { name: string } }[] }) => {
      if (chat.mock.calls.length === 1) {
        offered = req.tools!.map((t) => t.function.name);
        return { content: "", finishReason: "tool_calls", toolCalls: [{ id: "c1", type: "function", function: { name: "run_steps", arguments: JSON.stringify({ code: `const r = await Promise.all([1,2,3].map(() => tools.web_fetch({}))); return r.join("").length` }) } }] };
      }
      second = String(req.messages.at(-1)?.content);
      return { content: "done", finishReason: "stop", toolCalls: [] };
    });
    const long = (name: string) => fake(name, async () => ({ text: "y".repeat(10_000) }));
    const r = await runAgent({
      auth: { apiKey: "k" }, model: "muse-ember-1.1", thinking: "low", systemPrompt: "s", turns: [{ role: "user", content: "compare" }],
      tools: [long("web_fetch")], toolGroups: [{ name: "live_info", description: "d", tools: [long("weather"), long("news")] }], codeSteps: true,
      emit: (e: { type: string; step?: { name: string; detail?: string; status: string } }) => { if (e.type === "tool") events.push(`${e.step!.status} ${e.step!.detail ?? ""}`.trim()); },
      chat,
    } as unknown as Parameters<typeof runAgent>[0]);
    expect(offered).toContain("run_steps");
    expect(second).toBe('{"ok":true,"result":"30000"}');
    expect(events).toContain("running web_fetch ×3");
    expect(r.toolsUsed).toEqual(["run_steps"]);
  });
});
