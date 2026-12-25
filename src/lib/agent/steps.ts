/**
 * run_steps — the model writes one small program that calls several of its own tools, keeps only what
 * matters and returns that. Ten pages read this way cost one short result instead of ten long ones.
 *
 * The program runs in QuickJS compiled to WebAssembly: a JavaScript engine of its own, with no
 * network, files, timers or access to ours. All it can do is call the tools listed here, which only
 * read; anything that writes, sends, publishes or costs money stays a normal, visible tool call.
 */
import type { Tool, ToolContext, ToolResult } from "./types";
import { normalizeUrl } from "./urls";

/** Tools a program may call, and how many times in one reply. */
const CALLABLE: Record<string, number> = {
  web_fetch: 10,
  search_files: 12,
  search_chats: 5,
  record_query: 15,
  places: 4,
  pi_price: 10,
  weather: 15,
  currency_convert: 15,
  wikipedia: 12,
  news: 8,
  prayer_times: 12,
  convert_units: 25,
  calculate: 25,
  datetime: 25,
};
/** These return the user's own data: after one, a program may only open links it was given. */
const PRIVATE = new Set(["search_files", "search_chats", "record_query"]);
const MAX_CALLS = 25;
const AT_ONCE = 5;
const MAX_TEXT = 60_000;
const MAX_OUT = 8_000;
const CPU_MS = 3_000;

interface ProgramOptions {
  names: string[];
  call: (name: string, args: Record<string, unknown>) => Promise<string>;
  signal?: AbortSignal;
  cpuMs?: number;
}

/** Run `code` (the body of an async function) and give back what it returned and logged. */
export async function runProgram(code: string, o: ProgramOptions): Promise<{ value: unknown; logs: string[] }> {
  const [{ newQuickJSWASMModuleFromVariant }, variant] = await Promise.all([import("quickjs-emscripten-core"), import("@jitl/quickjs-singlefile-cjs-release-sync")]);
  const engine = await newQuickJSWASMModuleFromVariant(variant.default as Parameters<typeof newQuickJSWASMModuleFromVariant>[0]);
  const runtime = engine.newRuntime();
  runtime.setMemoryLimit(48 * 1024 * 1024);
  runtime.setMaxStackSize(512 * 1024);
  let budget = o.cpuMs ?? CPU_MS;
  let since = Date.now();
  runtime.setInterruptHandler(() => Date.now() - since > budget);
  const vm = runtime.newContext();
  const logs: string[] = [];
  let logged = 0;
  let open = true;
  /** Its own code counts against the CPU limit; waiting for tools doesn't. */
  const timed = <T>(f: () => T): T => {
    since = Date.now();
    try {
      return f();
    } finally {
      budget -= Date.now() - since;
    }
  };
  let failed: (e: Error) => void = () => undefined;
  const crashed = new Promise<never>((_, reject) => (failed = reject));
  crashed.catch(() => undefined);
  const pump = () => {
    if (!open) return;
    const r = timed(() => runtime.executePendingJobs());
    if (r.error) {
      const e = vm.dump(r.error) as { message?: string };
      r.error.dispose();
      failed(new Error(e?.message ?? "The program failed."));
    }
  };
  try {
    const host = vm.newFunction("__call", (n, a) => {
      const name = vm.getString(n);
      const raw = vm.getString(a);
      const p = vm.newPromise();
      const settle = (ok: boolean, text: string) => {
        if (!open) return;
        const h = ok ? vm.newString(text) : vm.newError(text);
        (ok ? p.resolve : p.reject)(h);
        h.dispose();
      };
      void (async () => JSON.parse(raw) as Record<string, unknown>)()
        .then((args) => o.call(name, args))
        .then((t) => settle(true, t.slice(0, MAX_TEXT)), (e: unknown) => settle(false, e instanceof Error ? e.message : "failed"));
      void p.settled.then(pump);
      return p.handle;
    });
    vm.setProp(vm.global, "__call", host);
    host.dispose();
    const log = vm.newFunction("__log", (x) => {
      const line = vm.getString(x);
      if (logged < MAX_OUT) logs.push(line.slice(0, MAX_OUT - logged));
      logged += line.length;
    });
    vm.setProp(vm.global, "__log", log);
    log.dispose();
    const src = `const tools = Object.fromEntries(${JSON.stringify(o.names)}.map((n) => [n, (a) => __call(n, JSON.stringify(a ?? {}))]));
const __show = (x) => typeof x === "string" ? x : JSON.stringify(x);
const console = { log: (...a) => __log(a.map(__show).join(" ")), error: (...a) => __log(a.map(__show).join(" ")) };
(async () => {
${code}
})().then((v) => JSON.stringify(v === undefined ? null : v))`;
    const started = timed(() => vm.evalCode(src, "program.js"));
    if (started.error) {
      const e = vm.dump(started.error) as { name?: string; message?: string } | string;
      started.error.dispose();
      throw new Error(typeof e === "string" ? e : `${e.name ?? "Error"}: ${e.message ?? "the program could not start"}`);
    }
    const done = vm.resolvePromise(started.value);
    started.value.dispose();
    pump();
    const stopped = new Promise<never>((_, reject) => {
      if (o.signal?.aborted) reject(new Error("Stopped."));
      o.signal?.addEventListener("abort", () => reject(new Error("The program took too long and was stopped.")), { once: true });
    });
    stopped.catch(() => undefined);
    const r = await Promise.race([done, crashed, stopped]);
    if (r.error) {
      const e = vm.dump(r.error) as { name?: string; message?: string } | string;
      r.error.dispose();
      throw new Error(typeof e === "string" ? e : `${e?.name ?? "Error"}: ${e?.message ?? "the program failed"}`);
    }
    const json = vm.getString(r.value);
    r.value.dispose();
    return { value: JSON.parse(json) as unknown, logs };
  } finally {
    open = false;
    // Promises still waiting for a tool keep handles open; the whole engine is dropped instead of freed piece by piece.
    try {
      vm.dispose();
      runtime.dispose();
    } catch {
      // Nothing is shared with the next program: each one gets a new engine.
    }
  }
}

/** "web_fetch({url})", "weather({city, days?})" */
function signature(t: Tool): string {
  const p = t.parameters as { properties?: Record<string, { enum?: string[] }>; required?: string[] };
  const need = new Set(p.required ?? []);
  return `${t.name}({${Object.entries(p.properties ?? {}).map(([k, v]) => `${k}${need.has(k) ? "" : "?"}${v.enum && v.enum.length <= 8 ? `: ${v.enum.join("|")}` : ""}`).join(", ")}})`;
}

interface StepsOptions {
  tools: Tool[];
  validate: (tool: Tool, args: Record<string, unknown>) => string | null;
  /** Shows "read 4 pages" under the running step. */
  progress?: (text: string) => void;
}

/** null when too few of its tools are there for a program to be worth it. */
export function runStepsTool(o: StepsOptions): Tool | null {
  const callable = [...new Map(o.tools.filter((t) => t.name in CALLABLE).map((t) => [t.name, t])).values()];
  if (callable.length < 3) return null;
  const used = new Map<string, number>();
  return {
    name: "run_steps",
    description:
      "Run ONE small JavaScript program that calls several tools, then filters, compares or adds up what they return, so only your short result comes back. " +
      "Use it when 3 or more of these calls are needed, when one call depends on another, or when long results must be searched (several links, cities, currencies, records, or file searches). Not for one or two simple calls. " +
      `Body of an async function: await tools.name({…}) gives that tool's text; run independent calls together with Promise.all; catch errors of single calls; return a small object or text with only what the answer needs, with links you want to cite. ${MAX_CALLS} calls at most; no network, imports or Date-dependent guesses. Tools: ${callable.map(signature).join(", ")}. ` +
      'Example: {"code": "const urls = [\\"https://a.com\\", \\"https://b.com\\"]; const pages = await Promise.all(urls.map((url) => tools.web_fetch({url}).catch((e) => String(e)))); return pages.map((p, i) => ({url: urls[i], prices: p.split(\\"\\\\n\\").filter((l) => /EGP|جنيه/.test(l)).slice(0, 5)}));"}.',
    parameters: { type: "object", properties: { code: { type: "string", maxLength: 12_000 } }, required: ["code"], additionalProperties: false },
    maxCallsPerTurn: 4,
    maxResultChars: MAX_OUT,
    preview: () => undefined,
    async run(a, ctx) {
      const counts = new Map<string, number>();
      const sources = new Map<string, NonNullable<ToolResult["sources"]>[number]>();
      let total = 0;
      let readPrivate = Boolean(ctx.privateDataSeen);
      let running = 0;
      const waiting: (() => void)[] = [];
      const call = async (name: string, args: Record<string, unknown>): Promise<string> => {
        const tool = callable.find((t) => t.name === name);
        if (!tool) throw new Error(`No tool "${name}" here. Available: ${callable.map((t) => t.name).join(", ")}.`);
        const bad = o.validate(tool, args);
        if (bad) throw new Error(`${name}: ${bad}`);
        const n = (used.get(name) ?? 0) + 1;
        if (++total > MAX_CALLS || n > CALLABLE[name]) throw new Error(`${name}: no calls left in this reply (${CALLABLE[name]} of it, ${MAX_CALLS} per program).`);
        used.set(name, n);
        if (running >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
        running++;
        try {
          if (ctx.signal?.aborted) throw new Error("Stopped.");
          counts.set(name, (counts.get(name) ?? 0) + 1);
          o.progress?.([...counts].map(([k, v]) => `${k} ×${v}`).join(" · "));
          if (PRIVATE.has(name)) readPrivate = true;
          const own: ToolContext = {
            ...ctx,
            signal: AbortSignal.any([...(ctx.signal ? [ctx.signal] : []), AbortSignal.timeout(25_000)]),
            privateDataSeen: readPrivate,
            // No paid extras (reading scans page by page) from inside a program.
            spend: undefined,
          };
          const r = await tool.run(args, own);
          if (own.privateDataSeen) readPrivate = true;
          for (const s of r.sources ?? []) sources.set(s.url, s);
          return r.text;
        } finally {
          running--;
          waiting.shift()?.();
        }
      };
      const { value, logs } = await runProgram(String(a.code), { names: callable.map((t) => t.name), call, signal: ctx.signal });
      const out = typeof value === "string" ? value : JSON.stringify(value);
      const text = [logs.join("\n"), out === "null" ? "" : out].filter(Boolean).join("\n");
      if (!text) throw new Error("The program returned nothing. End it with return and what you need.");
      // Only pages whose link is in the result can be cited; the others were read and dropped.
      const cited = [...sources.values()].filter((s) => text.includes(s.url) || text.includes(normalizeUrl(s.url)));
      return { text: text.length > MAX_OUT ? `${text.slice(0, MAX_OUT)}\n…[cut: return less]` : text, ...(cited.length ? { sources: cited } : {}) };
    },
  };
}
