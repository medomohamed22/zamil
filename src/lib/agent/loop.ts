/**
 * The agent loop (Claude-style tool use):
 *   model streams text and/or tool calls → tools run (in parallel) →
 *   results go back to the model → repeat until it answers without tools.
 *
 * Everything the user should see is emitted as AgentEvents while it
 * happens; the returned AgentReply is the same content, assembled.
 */

import { settlePlan } from "@/lib/agent/plan";
import { normalizeUrl, urlsIn } from "./urls";
import { storeProducedFile } from "@/lib/server/media";
import type { MetaAuth, WireMessage, WireTool, Usage } from "@/lib/meta/client";
import { aiChat, billed, usageMicros } from "@/lib/ai/chat";
import { isClaude } from "@/lib/ai/models";
import type { ThinkingLevel } from "@/lib/agents";
import { madeStore } from "@/lib/server/made";
import { validateArgs } from "./validate";
export { validateArgs };
import { isBeta } from "@/lib/edition";
import { Repeats } from "./repeat";
import { promisesMore, asksLike, asksLogo, changesWords, editingDoes, forbidsDrawing, noFileLinks, needsWords, sayDrawn, wantsPictureOnly } from "./words";
import { MetaApiError } from "@/lib/meta/client";
import { truncateForModel } from "./context";
import { runStepsTool } from "./steps";
import { checkFiles } from "./verify";
import type {
  AgentEvent,
  AgentReply,
  ChatTurn,
  EmailDraft,
  MadeStore,
  ProducedFile,
  ProducedImage,
  ProducedVideo,
  MemoryItem,
  Source,
  TodoItem,
  Tool,
  ToolContext,
  ToolResult,
  ToolStep,
} from "./types";


/** Longest a single tool call may run (a stuck call must not hold the function for minutes). */
const TOOL_TIMEOUT_MS: Record<string, number> = { generate_video: 240_000, run_code: 90_000, create_scene: 90_000, computer_list: 60_000, computer_find: 90_000, computer_open: 175_000, computer_write: 175_000, computer_edit: 175_000, computer_move: 175_000, computer_delete: 175_000, computer_undo: 175_000, computer_python: 175_000, computer_pictures: 175_000, remove_background: 110_000, edit_scene: 90_000, edit_media: 90_000, deep_research: 230_000, use_site_tool: 200_000, workshop: 240_000, change_design: 240_000, make_logo: 200_000, brand_kit: 200_000, mockup: 200_000, make_like: 240_000, photo_batch: 270_000, product_ad: 270_000, find_images: 100_000, find_logo: 70_000, create_pdf: 120_000, create_docx: 120_000, create_xlsx: 120_000, create_pptx: 120_000, edit_made_file: 120_000, edit_photo: 240_000, make_design: 240_000, print_ready: 200_000, show_site_picture: 100_000 };
const DEFAULT_TOOL_TIMEOUT_MS = 90_000;

/** Run a tool with its own abort signal: aborted when the request ends or the time limit passes. */
async function runWithTimeout<T>(name: string, run: (signal: AbortSignal) => Promise<T>, parent?: AbortSignal): Promise<T> {
  const ms = TOOL_TIMEOUT_MS[name] ?? DEFAULT_TOOL_TIMEOUT_MS;
  const timeout = AbortSignal.timeout(ms);
  const signal = parent ? AbortSignal.any([parent, timeout]) : timeout;
  let onAbort: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new Error(timeout.aborted ? `${name} took too long (over ${Math.round(ms / 1000)} s) and was stopped.` : "Request cancelled."));
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([run(signal), aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

export interface RunAgentInput {
  auth: MetaAuth;
  model: string;
  /** xhigh: only where the owner chose it for a tester. */
  thinking: ThinkingLevel | "xhigh";
  systemPrompt: string;
  /** End of the system prompt that changes per user or day (memories, date). */
  systemVolatile?: string;
  turns: ChatTurn[];
  tools: Tool[];
  emit: (event: AgentEvent) => void;
  signal?: AbortSignal;
  /** Max model calls in one turn (each may run several tools). */
  maxSteps?: number;
  /** Image refs (id → data/https URL) known in this chat, for edit tools. */
  imageRefs?: Map<string, string>;
  originals?: Map<string, string>;
  /** Earlier work of this user, so it can be changed instead of made again. */
  made?: MadeStore;
  /** True when running on the shared server key. */
  serverKey?: boolean;
  consumeQuota?: ToolContext["consumeQuota"];
  memories?: MemoryItem[];
  projectId?: string;
  clientId?: string;
  /** Tool groups the model can switch on with load_tools (keeps the default tool list small). */
  toolGroups?: ToolGroup[];
  /** Groups to switch on from the start (cheap keyword router). */
  preloadGroups?: string[];
  /** Stop calling tools once a turn has used this many tokens (cost guardrail). */
  maxTurnTokens?: number;
  /** Longest reply per model call (tokens), e.g. for the free trial. */
  maxReplyTokens?: number;
  /** Never switch to the stronger model mid-turn (free trial). */
  noEscalate?: boolean;
  /** Same key for requests that share the system prompt + tools prefix. */
  promptCacheKey?: string;
  /** Model to retry with when the main model fails twice in a row. */
  fallbackModel?: string;
  /** Test seam: replaces the streaming call. */
  chat?: typeof aiChat;
  /** Stop working and answer once this turn has cost this much (micro-dollars). */
  maxTurnMicros?: number;
  /** Offer run_steps: several reading tools called from one small program. */
  codeSteps?: boolean;
  spend?: ToolContext["spend"];
  search?: ToolContext["search"];
  background?: boolean;
  /** Messages the user added while this reply runs (taken once). `last`: the reply was about to end. */
  takeSteer?: (last: boolean) => Promise<string[]>;
  /** Continue a run saved earlier by onStep. */
  resume?: LoopCheckpoint;
  /** After every step: save the run. Return false to stop here and continue later from the checkpoint. */
  onStep?: (cp: LoopCheckpoint) => Promise<boolean>;
  /** Look at the finished work once; a returned text is sent back to the model to fix. */
  review?: (reply: { text: string; files: ProducedFile[] }) => Promise<string | null>;
}

/** Everything needed to continue a run in another process. Plain JSON. */
export interface LoopCheckpoint {
  messages: WireMessage[];
  historyAt: number;
  model: string;
  text: string;
  sources: Source[];
  files: ProducedFile[];
  images: ProducedImage[];
  draft?: EmailDraft;
  todos?: TodoItem[];
  usage: RunAgentResult["usage"];
  micros: number;
  steps: number;
  lastStepStart: number;
  groups: string[];
  calls: [string, number][];
  madeBy: [string, string][];
  used: string[];
  viewed: string[];
  trusted: string[];
  privateDataSeen?: boolean;
  skill?: string;
  reviewed?: boolean;
  toolErrors: number;
  resultChars: number;
}

/** Tool calls run per model step; extra ones get an error result. */
export const MAX_CALLS_PER_STEP = 6;
/** Slow, costly tools allowed once per step. */
const ONCE_PER_STEP = new Set(["generate_video"]);
/** Total characters of tool results fed back in one turn before results are cut short. */
const TURN_RESULT_BUDGET = 120_000;
const TIGHT_RESULT_CHARS = 2_000;

export interface ToolGroup {
  name: string;
  description: string;
  tools: Tool[];
  /** How to use it well: given to the model when the group is loaded. */
  guide?: string;
}

/** Older tool results are trimmed once they are 2+ steps old (observation masking). */
const MASK_AFTER_CHARS = 1_500;

export interface RunAgentResult {
  /** Names of tools called this turn (for metrics). */
  toolsUsed: string[];
  toolErrors: number;
  escalated: boolean;
  /** Claude failed and Meta answered instead: the reason. */
  failedOver?: string;
  /** The model declined to answer and wrote nothing. */
  refused?: boolean;
  /** Stopped by onStep; the last checkpoint continues it. */
  paused?: boolean;
  reply: AgentReply;
  steps: number;
  usage: { prompt: number; completion: number; reasoning: number; cached: number };
}

function addUsage(total: RunAgentResult["usage"], u?: Usage) {
  if (!u) return;
  total.prompt += u.prompt_tokens ?? 0;
  total.completion += u.completion_tokens ?? 0;
  total.reasoning += u.completion_tokens_details?.reasoning_tokens ?? 0;
  total.cached += u.prompt_tokens_details?.cached_tokens ?? 0;
}

/**
 * Tools whose success usually completes the request. The model can put its
 * closing words in the call itself, so no extra step (a whole prompt again) is
 * spent on saying "done".
 */
const CLOSABLE = new Set([
  "generate_image", "edit_image", "image_add_text", "image_crop_resize", "image_adjust", "image_overlay", "image_shape", "design_compose", "edit_design", "edit_made_file", "create_pdf", "create_docx", "create_xlsx", "create_pptx",
  "create_mini_app", "edit_mini_app", "draft_email", "memory_save", "memory_forget", "save_skill", "chart", "qr_code", "schedule_delete", "record_add", "record_change", "flashcards_create", "publish_page", "edit_document", "edit_sheet",
]);

/** Table rows sometimes arrive as objects ({"الوقت": "10:00"}); their values in order are the row. */
export function rowsAsLists(v: unknown): void {
  if (Array.isArray(v)) return v.forEach(rowsAsLists);
  if (!v || typeof v !== "object") return;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (k === "rows" && Array.isArray(x)) {
      (v as Record<string, unknown>)[k] = x.map((r) => {
        if (typeof r === "string") return r.split("|").map((c) => c.trim());
        if (!r || typeof r !== "object" || Array.isArray(r)) return r;
        const cells = Object.values(r as Record<string, unknown>);
        return (cells.length === 1 && Array.isArray(cells[0]) ? cells[0] : cells).map((c) => (c === null || typeof c === "object" ? "" : String(c)));
      });
    } else rowsAsLists(x);
  }
}
/** What it means is explained once, in the system prompt. */
const FINAL_REPLY = { type: "string" };

function toWireTools(tools: Tool[], closing = false): WireTool[] {
  return tools.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: closing && CLOSABLE.has(t.name) ? { ...t.parameters, properties: { ...(t.parameters.properties as object), final_reply: FINAL_REPLY } } : t.parameters,
    },
  }));
}

/** Give each new source a global number so [n] in the text matches the list. */
export function numberSources(all: Source[], incoming: Source[] = []): { n: number; title: string; url: string }[] {
  return incoming.map((s) => {
    let idx = all.findIndex((x) => x.url === s.url);
    if (idx === -1) {
      all.push(s);
      idx = all.length - 1;
    }
    return { n: idx + 1, title: s.title, url: s.url };
  });
}

/** Drop paragraphs the model repeated word for word across steps. */
export function dedupeParagraphs(text: string): string {
  const seen = new Set<string>();
  return text
    .split(/\n{2,}/)
    .filter((p) => {
      const key = p.replace(/\s+/g, " ").trim();
      if (!key || key.length < 12) return true;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join("\n\n");
}

function clip(s: string | undefined, n = 120): string | undefined {
  if (!s) return undefined;
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
}

export async function runAgent(input: RunAgentInput): Promise<RunAgentResult> {
  const chat = input.chat ?? aiChat;
  const maxSteps = input.maxSteps ?? 20;
  const groups = input.toolGroups ?? [];
  const active: Tool[] = [...input.tools];
  const activeGroups = new Set<string>();
  /** Tools switched on since the last model call (Claude is told with a message; its tool list stays fixed). */
  let newlyLoaded: string[] = [];
  const activate = (name: string): boolean => {
    const g = groups.find((x) => x.name === name);
    if (!g || activeGroups.has(name)) return false;
    activeGroups.add(name);
    for (const t of g.tools)
      if (!active.some((a) => a.name === t.name)) {
        active.push(t);
        newlyLoaded.push(t.name);
      }
    return true;
  };
  // The tool list is part of the cached prompt prefix, so it is built the same way
  // every turn: core tools, then load_tools (fixed text), then loaded groups in a
  // fixed order. A group loaded mid-turn is appended; the chat keeps it next turn.
  if (groups.length) {
    const loadTools: Tool = {
      name: "load_tools",
      description:
        "Switch on an extra group of tools for this conversation. If a group's tools are already in your tool list, it is loaded: " +
        "call them directly, don't load it again. Groups: " +
        groups.map((g) => `${g.name} — ${g.description}`).join(" | "),
      parameters: {
        type: "object",
        properties: { group: { type: "string", enum: groups.map((g) => g.name) } },
        required: ["group"],
        additionalProperties: false,
      },
      preview: (a) => String(a.group ?? ""),
      async run(a) {
        const name = String(a.group);
        const g = groups.find((x) => x.name === name);
        if (!g) throw new Error(`No tool group "${name}".`);
        if (activeGroups.has(name)) return { text: `${name} is already loaded: ${g.tools.map((t) => t.name).join(", ")}.` };
        activate(name);
        return { text: `Loaded: ${g.tools.map((t) => t.name).join(", ")}. You can call them now.${g.guide ? `\n\nHow to use them:\n${g.guide}` : ""}` };
      },
    };
    active.push(loadTools);
  }
  /** Id of the running run_steps call, so its progress shows on its own line. */
  let programCall = "";
  if (input.codeSteps) {
    const program = runStepsTool({
      tools: [...active, ...groups.flatMap((g) => g.tools)],
      validate: validateArgs,
      progress: (detail) => input.emit({ type: "tool", step: { id: programCall, name: "run_steps", status: "running", detail } }),
    });
    if (program) active.push(program);
  }
  // Background work is reviewed before delivery, so it never closes early.
  const closing = !input.background;
  const baseTools = toWireTools(active, closing);
  const groupTools = toWireTools(groups.flatMap((g) => g.tools).filter((t, i, all) => !active.some((a) => a.name === t.name) && all.findIndex((x) => x.name === t.name) === i), closing);
  const wanted = new Set(input.preloadGroups ?? []);
  for (const g of groups) if (wanted.has(g.name)) activate(g.name);
  const byName = () => new Map(active.map((t) => [t.name, t]));
  const callsPerTool = new Map<string, number>(input.resume?.calls);

  const cp = input.resume;
  const guides = groups.filter((g) => activeGroups.has(g.name) && g.guide).map((g) => `\n\n# ${g.name} tools\n${g.guide}`).join("");
  const volatile = (input.systemVolatile ?? "") + guides;
  const messages: WireMessage[] = cp?.messages ?? [
    { role: "system", content: input.systemPrompt, ...(volatile ? { volatile } : {}) },
    ...input.turns.map((t): WireMessage =>
      t.role === "user"
        ? { role: "user", content: t.content }
        : { role: "assistant", content: typeof t.content === "string" ? t.content : "" },
    ),
  ];
  const historyAt = cp?.historyAt ?? messages.length - 1;
  /** Always the last message of a step, right before the next model call. */
  const announceLoaded = () => {
    if (newlyLoaded.length) messages.push({ role: "tools_loaded", names: newlyLoaded });
    newlyLoaded = [];
  };
  // A resumed run was already told about its groups; only the list is rebuilt.
  if (cp) {
    for (const g of cp.groups) activate(g);
    newlyLoaded = [];
  } else announceLoaded();

  const sources: Source[] = cp?.sources ?? [];
  const files: ProducedFile[] = cp?.files ?? [];
  const images: ProducedImage[] = cp?.images ?? [];
  let draft: EmailDraft | undefined = cp?.draft;
  let todos: TodoItem[] | undefined = cp?.todos;
  let task: AgentReply["task"];
  const space = new Map<string, NonNullable<ToolResult["space"]>>();
  let skill: string | undefined = cp?.skill;
  const videos: ProducedVideo[] = [];
  let text = cp?.text ?? "";
  const usedAsIngredient = new Set<string>(cp?.used);
  const broughtIn = new Set<string>();
  const viewed = new Set<string>(cp?.viewed);
  /** Tool that made each image of this turn, in order. */
  const madeBy = new Map<string, string>(cp?.madeBy);
  const made = input.made ?? madeStore();
  const usage = cp?.usage ?? { prompt: 0, completion: 0, reasoning: 0, cached: 0 };

  let answering = false;
  const write = (d: string) => {
    text += d;
    input.emit({ type: "delta", text: d });
  };
  /** For the plan at the end: something was left for the person to decide; how the last tool ended. */
  let waiting = false;
  let lastToolOk = false;
  let toldExact = false;
  let toldEdit = false;
  let toldLogo = false;
  let toldLike = false;
  let toldDesign = false;
  const repeats = isBeta() ? new Repeats() : null;
  /** A design that has not reached the user: the reply may not end on "it is ready". */
  let owed: string | null = null;
  let drawn: "part" | "all" | null = null;
  let reminded = 0;
  const ctx: ToolContext = {
    apiKey: input.auth.apiKey,
    baseURL: input.auth.baseURL ?? "",
    model: input.model,
    thinking: input.thinking,
    signal: input.signal,
    imageRefs: input.imageRefs ?? new Map(),
    originals: input.originals,
    made,
    serverKey: input.serverKey ?? false,
    consumeQuota: input.consumeQuota,
    clientId: input.clientId ?? "anonymous",
    memories: input.memories ?? [],
    projectId: input.projectId,
    emit: (e) => {
      if (e.type === "approval" || e.type === "site") waiting = true;
      input.emit(e);
    },
    noteImageUse: (id, how) => (how === "viewed" ? viewed : how === "brought" ? broughtIn : usedAsIngredient).add(id),
    // Shared by every tool call of the turn (each gets a copy of this object).
    privateFrom: new Set(),
    siteUrls: new Set(),
    trustedUrls: new Set(cp?.trusted ?? urlsIn(lastUserText(input.turns))),
    privateDataSeen: cp?.privateDataSeen,
    background: input.background,
    cite: (list) => numberSources(sources, list),
    spend: input.spend,
    search: input.search,
    answer: (d) => {
      if (!d) return;
      if (!answering && text.trim() !== "") write("\n\n");
      answering = true;
      write(d);
    },
  };

  let steps = cp?.steps ?? 0;
  /** Stream one model call; separate it from earlier step text with a blank line.
   * If the main model fails twice (not for auth/rate limits), retry once on
   * the fallback model. */
  let model = cp?.model ?? input.model;
  let failures = 0;
  let failedOver: string | undefined;
  let micros = cp?.micros ?? 0;
  const callModel = async (withTools: boolean) => {
    for (;;) {
      let first = true;
      let streamed = false;
      try {
        const result = await chat(input.auth, {
          model,
          messages,
          ...(isClaude(model)
            ? {
                // Fixed tool list for the whole turn; "no tools" is said with tool_choice.
                tools: baseTools,
                deferredTools: groupTools,
                cacheHistoryAt: historyAt,
                ...(!withTools ? { toolChoice: "none" as const } : {}),
              }
            : { tools: withTools ? toWireTools(active, closing) : undefined }),
          reasoningEffort: input.thinking,
          // A short-reply cap must not cut a tool call's arguments in half.
          ...(input.maxReplyTokens ? { maxTokens: withTools ? Math.max(input.maxReplyTokens, 1_500) : input.maxReplyTokens } : {}),
          promptCacheKey: input.promptCacheKey,
          signal: input.signal,
          onDelta: (d) => {
            streamed = true;
            if (first && text.trim() !== "") {
              text += "\n\n";
              input.emit({ type: "delta", text: "\n\n" });
            }
            first = false;
            text += d;
            input.emit({ type: "delta", text: d });
          },
        });
        addUsage(usage, result.usage);
        const cost = usageMicros(result.model ?? model, result.usage);
        micros += cost;
        input.spend?.(`chat:${result.model ?? model}`, cost, 1, billed(result.model ?? model, result.usage));
        failures = 0;
        return result;
      } catch (err) {
        if (input.signal?.aborted && isClaude(model)) {
          // Stopped mid-reply: still billed, but no usage arrives. Record a rough cost.
          const chars = messages.reduce((n, m) => n + ("content" in m && typeof m.content === "string" ? m.content.length : 0), 0);
          input.spend?.(`chat:${model}`, usageMicros(model, { prompt_tokens: Math.round(chars / 3), completion_tokens: 400 }));
        }
        if (input.signal?.aborted || streamed) throw err;
        const code = err instanceof MetaApiError ? err.code : "upstream_error";
        // Claude is down, out of credit or refusing the request shape: Meta finishes the
        // reply (the SDK has already retried). The user only sees an answer.
        if (isClaude(model) && input.fallbackModel && !isClaude(input.fallbackModel)) {
          console.error(JSON.stringify({ event: "claude_failover", code, status: err instanceof MetaApiError ? err.status : 0, message: err instanceof Error ? err.message.slice(0, 400) : "" }));
          failedOver = code;
          model = input.fallbackModel;
          failures = 0;
          continue;
        }
        if (code === "invalid_key" || code === "rate_limited") throw err;
        failures += 1;
        if (failures >= 2 && input.fallbackModel && model !== input.fallbackModel) {
          model = input.fallbackModel;
          failures = 0;
          continue;
        }
        if (failures >= 2 || (code === "model_not_found" && !input.fallbackModel)) throw err;
      }
    }
  };

  /** Trim big tool results from older steps (they were already used). */
  const maskOldResults = (keepFrom: number) => {
    // Claude checks that earlier messages are unchanged (and cached tokens are nearly free).
    if (isClaude(input.model)) return;
    for (let i = 1; i < keepFrom; i++) {
      const m = messages[i];
      // Images shown for view_image in older steps: keep a note, drop the pixels.
      if (m.role === "user" && Array.isArray(m.content) && i > input.turns.length) {
        const first = m.content[0];
        if (first?.type === "text" && first.text.startsWith("[Images you asked to view")) {
          m.content = "[You viewed image(s) here in an earlier step.]";
        }
        continue;
      }
      if (m.role === "tool" && m.content.length > MASK_AFTER_CHARS && !m.content.endsWith("[older result trimmed]\"}")) {
        m.content = JSON.stringify({ ok: true, result: `${m.content.slice(0, MASK_AFTER_CHARS)}… [older result trimmed]` });
      }
    }
  };

  let resultChars = cp?.resultChars ?? 0;
  let toolErrors = cp?.toolErrors ?? 0;
  let answered = false;
  /** The model's closing words for a call that completed the request. */
  let lastWords = "";
  let stepCalls = 0;
  let reviewed = cp?.reviewed ?? false;
  let paused = false;
  /** Mistakes of the model itself (unknown tool, bad JSON or arguments): these justify a stronger model. */
  let modelErrors = 0;
  let escalatedMidTurn = false;
  const pendingViews: string[] = [];
  const runOne = async (call: { id: string; function: { name: string; arguments: string } }): Promise<string> => {
    const tool = byName().get(call.function.name);
    const step: ToolStep = { id: call.id, name: call.function.name, status: "running" };
    if (!tool) {
      modelErrors += 1;
      input.emit({ type: "tool", step: { ...step, status: "error", summary: "Unknown tool" } });
      return JSON.stringify({ ok: false, error: `Unknown tool "${call.function.name}".` });
    }
    let args: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(call.function.arguments || "{}");
      args = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
      modelErrors += 1;
      input.emit({ type: "tool", step: { ...step, status: "error", summary: "Invalid arguments" } });
      return JSON.stringify({ ok: false, error: "Arguments were not valid JSON. Call the tool again with valid JSON." });
    }
    // A picture from the image model never holds words: when some were asked for, the job isn't done yet.
    const early = tool.name === "generate_image" && needsWords(lastUserText(input.turns));
    const words = typeof args.final_reply === "string" && !early ? args.final_reply.trim() : "";
    delete args.final_reply;
    if (tool.name.startsWith("create_")) rowsAsLists(args);
    const invalid = validateArgs(tool, args);
    if (invalid) {
      modelErrors += 1;
      input.emit({ type: "tool", step: { ...step, status: "error", summary: clip(`Invalid arguments: ${invalid}`) } });
      return JSON.stringify({ ok: false, error: `Invalid arguments: ${invalid}. Fix them and call ${tool.name} again.` });
    }
    // A new picture nobody asked to write on stays clean.
    const writes = tool.name === "image_add_text" || (tool.name === "design_compose" && (args.layers as { type?: string }[] | undefined)?.some((l) => l.type === "text"));
    if (writes && [...madeBy.values()].includes("generate_image") && wantsPictureOnly(recentUserText(input.turns)) && !(isBeta() && namesIt(input.turns))) {
      input.emit({ type: "tool", step: { ...step, status: "done", summary: "" } });
      return JSON.stringify({ ok: false, error: "Not done, on purpose: the user asked for a picture, not for words on it. The picture you made is the finished work. Reply in one short line and offer to add words if they like." });
    }
    const canEdit = groups.some((g) => g.tools.some((t) => t.name === "edit_photo"));
    if (canEdit && (tool.name === "edit_image" || tool.name === "generate_image") && noDrawing(input.turns)) {
      input.emit({ type: "tool", step: { ...step, status: "done", summary: "" } });
      return JSON.stringify({ ok: false, error: "Not allowed: the user asked for editing without any AI drawing. Use edit_photo (tool group workshop) on the ORIGINAL picture the user attached (upload_… id), never on one that AI has redrawn. If it can't be done that way, say so honestly." });
    }
    if (canEdit && tool.name === "edit_image" && !toldEdit && args.whole !== true && editingDoes(String(args.prompt ?? ""))) {
      toldEdit = true;
      input.emit({ type: "tool", step: { ...step, status: "done", summary: "" } });
      return JSON.stringify({ ok: false, error: "Not done, on purpose: this is editing, not drawing. Use edit_photo (tool group workshop) with `file` = the user's original (upload_… id): it moves, removes, recolours or cuts out on the real pixels at full size. Call edit_image again only if edit_photo tried and really couldn't (say why in the reply)." });
    }
    // Words on a finished picture are swapped exactly in the workshop; the image model would redraw all of it.
    if (tool.name === "edit_image" && !toldExact && groups.some((g) => g.tools.some((t) => t.name === "change_design")) && changesWords(String(args.prompt ?? ""))) {
      toldExact = true;
      input.emit({ type: "tool", step: { ...step, status: "done", summary: "" } });
      return JSON.stringify({ ok: false, error: "Not done, on purpose: this would redraw the whole picture and lose its size and letters. Use change_design (tool group workshop) with `file` = this picture's id: it changes only the words, in the same font. (Only for a photo where words are part of the scene: call edit_image again.)" });
    }
    // A logo is drawn as shapes with the name inside it, not painted, and not a text laid on a picture.
    const paints = ["generate_image", "image_add_text", "design_compose", "make_design", "create_scene"].includes(tool.name);
    if (paints && !toldLogo && asksLogo(lastUserText(input.turns)) && groups.some((g) => g.tools.some((t) => t.name === "make_logo"))) {
      toldLogo = true;
      input.emit({ type: "tool", step: { ...step, status: "done", summary: "" } });
      return JSON.stringify({ ok: false, error: "Not done, on purpose: a logo is made with make_logo (tool group workshop): the name becomes part of the mark, as clean vector shapes. Give the exact name and `symbols` (plain things such as star, leaf, camera); if they already have a mark they like, `picture` = its id. Call this tool again only if they want something make_logo can't do." });
    }
    const composes = ["generate_image", "design_compose", "make_design", "create_scene"].includes(tool.name);
    if (composes && !toldLike && ctx.imageRefs.size > 0 && asksLike(lastUserText(input.turns)) && !asksLogo(lastUserText(input.turns)) && groups.some((g) => g.tools.some((t) => t.name === "make_like"))) {
      toldLike = true;
      input.emit({ type: "tool", step: { ...step, status: "done", summary: "" } });
      return JSON.stringify({ ok: false, error: "Not done, on purpose: for a design in the style of a picture they sent there is make_like (tool group workshop). First only `reference` = that picture's id: its slots, colours and shapes come back. Then texts, recolor, look, give. It keeps the style far better than building it from nothing. Call this tool again only if the picture is a photo and not a design." });
    }
    // A designed page comes out far better from the designer's templates than from loose layers.
    if (isBeta() && tool.name === "design_compose" && !toldDesign && !toldLike && needsWords(lastUserText(input.turns)) && !asksLogo(lastUserText(input.turns)) && groups.some((g) => g.tools.some((t) => t.name === "make_design"))) {
      toldDesign = true;
      input.emit({ type: "tool", step: { ...step, status: "done", summary: "" } });
      return JSON.stringify({ ok: false, error: `Not done, on purpose: posts, posters, cards and invitations are made with make_design (tool group workshop): template social_post, poster, flyer, invitation or business_card, the user's words in fields, their saved logo as logo: "brand" if there is one, and a picture from generate_image as photo if it helps. Look, then give: true. Call design_compose again only for something no template fits.` });
    }
    const stuck = repeats?.before(tool.name, args);
    if (stuck) {
      input.emit({ type: "tool", step: { ...step, status: "error", summary: "" } });
      return JSON.stringify({ ok: false, error: stuck });
    }
    // Counted only once the arguments are valid, so a fixed retry isn't refused.
    const used = (callsPerTool.get(tool.name) ?? 0) + 1;
    callsPerTool.set(tool.name, used);
    if (tool.maxCallsPerTurn && used > tool.maxCallsPerTurn) {
      return JSON.stringify({
        ok: false,
        error: `${tool.name} can be used ${tool.maxCallsPerTurn} time(s) per message to save cost. Answer with what you already have.`,
      });
    }
    step.detail = clip(tool.preview?.(args));
    if (tool.name === "run_steps") programCall = call.id;
    input.emit({ type: "tool", step: { ...step } });
    try {
      const own: ToolContext = { ...ctx };
      const result: ToolResult = await runWithTimeout(tool.name, (signal) => tool.run(args, Object.assign(own, { signal })), input.signal).finally(() => {
        // The tool works on its own copy: carry the flag back, or web_fetch's guard never sees it.
        if (own.privateDataSeen) ctx.privateDataSeen = true;
      });
      if (tool.name !== "todo_write") lastToolOk = !result.owed;
      if (result.owed !== undefined) owed = result.owed;
      if (result.drawn) drawn = result.drawn;
      // A design with words was asked for (not just a picture): the picture is only half of it.
      if (tool.name === "generate_image" && result.images?.length && needsWords(recentUserText(input.turns)) && groups.some((g) => g.tools.some((t) => t.name === "make_design"))) {
        result.owed = `the user asked for a design with words, and this is only its picture. Call make_design (tool group workshop; template social_post, poster, flyer or invitation, style 3 or 1) with photo: "${result.images[0].id}" and the user's own words in fields, look, and give it.`;
        result.text += `\nNot finished: ${result.owed}`;
        owed = result.owed;
      }
      // Open what was made and look for problems while the model can still fix them.
      const problems = result.files?.length ? await checkFiles(result.files) : [];
      if (result.files) {
        // Keep a 30-day copy so downloads survive a reload (no-op when storage is off).
        result.files = await Promise.all(result.files.map((f) => storeProducedFile(f, input.signal)));
        if (isBeta() && tool.name === "edit_made_file" && typeof args.id === "string") result.files = result.files.map((f) => ({ ...f, from: args.id as string }));
        for (const f of result.files) {
          // A corrected version made in the same reply replaces the first one: the user gets one file.
          const id = /"id":"((?:scn|prj|app|doc)_[0-9a-f]+)"/.exec(f.spec ?? "")?.[1];
          const old = files.findIndex((x) => (id !== undefined && x.spec?.includes(id)) || (x.name === f.name && x.mime === f.mime));
          if (old >= 0) files.splice(old, 1);
          files.push(f);
        }
      }
      // Which picture or file this one goes on from: the chat shows them as versions.
      if (isBeta() && result.images) {
        const given = [args.file, args.image_id, Array.isArray(args.image_ids) ? args.image_ids[0] : undefined].find((x): x is string => typeof x === "string" && /^(img|upload|up)_/.test(x));
        const from = given?.startsWith("up_") ? ([...(input.originals ?? [])].find(([, v]) => v === given)?.[0] ?? given) : given;
        if (from && !["make_design", "make_logo", "find_images", "mockup", "make_like", "photo_batch", "product_ad"].includes(tool.name)) result.images = result.images.map((i) => (i.id === from || i.from ? i : { ...i, from }));
      }
      if (result.images) {
        images.push(...result.images);
        for (const img of result.images) {
          ctx.imageRefs.set(img.id, img.url);
          made.keepImage(img.id, { url: img.url, ...(img.design ? { design: img.design } : {}) });
          madeBy.set(img.id, tool.name);
          input.emit({ type: "image", image: img });
        }
      }
      if (result.draft) draft = result.draft;
      if (result.videos) {
        videos.push(...result.videos);
        for (const v of result.videos) input.emit({ type: "video", video: v });
      }
      if (result.memory) input.emit({ type: "memory", change: result.memory });
      if (result.todos) {
        todos = result.todos;
        input.emit({ type: "todos", todos: result.todos });
      }
      // Ends the turn only when nothing else was asked for in the same step.
      if (result.answered && stepCalls === 1) answered = true;
      if (words && closing && stepCalls === 1 && !result.owed && !promisesMore(words) && !problems.length && !result.viewImages?.length) lastWords = words;
      if (result.task) task = result.task;
      if (result.space) space.set(`${result.space.kind}:${result.space.id}`, { ...space.get(`${result.space.kind}:${result.space.id}`), ...result.space });
      if (result.skill) skill = result.skill;
      if (result.viewImages?.length) pendingViews.push(...result.viewImages.slice(0, 2));
      for (const s of result.sources ?? []) ctx.trustedUrls?.add(normalizeUrl(s.url));
      const numbered = numberSources(sources, result.sources);
      resultChars += Math.min(result.text.length, tool.maxResultChars ?? 8_000);
      input.emit({ type: "tool", step: { ...step, status: "done", summary: clip(result.text) } });
      const again = repeats?.after(tool.name, args, result.text, true);
      return JSON.stringify({
        ok: true,
        ...(again ? { notice: again } : {}),
        // Once a turn has fed back a lot, later results are kept short so the
        // context window does not overflow mid-task.
        result: truncateForModel(result.text, resultChars > TURN_RESULT_BUDGET ? TIGHT_RESULT_CHARS : tool.maxResultChars),
        ...(problems.length ? { problems_found: problems } : {}),
        ...(numbered.length ? { sources: numbered } : {}),
        ...(result.files?.length ? { files: result.files.map((f) => ({ name: f.name, size: f.size })) } : {}),
        ...(result.images?.length ? { images: result.images.map((i) => ({ image_id: i.id })) } : {}),
        ...(result.videos?.length ? { videos: result.videos.map((v) => ({ video_id: v.id })) } : {}),
      });
    } catch (err) {
      if (tool.name !== "todo_write") lastToolOk = false;
      if (input.signal?.aborted) throw err;
      const message = err instanceof Error ? err.message : "Tool failed.";
      input.emit({ type: "tool", step: { ...step, status: "error", summary: clip(message) } });
      toolErrors += 1;
      const again = repeats?.after(tool.name, args, message, false);
      return JSON.stringify({ ok: false, error: message, ...(again ? { notice: again } : {}) });
    }
  };

  let finished = false;
  let refused = false;
  let cutOff = 0;
  let lastStepStart = cp?.lastStepStart ?? 0;
  const tokenCap = input.maxTurnTokens ?? 400_000;
  /** Hand over what the user added meanwhile. True when there was something (the turn goes on). */
  const steered = async (last: boolean, turn?: { content: string; raw?: unknown[] }): Promise<boolean> => {
    const texts = (await input.takeSteer?.(last).catch(() => [])) ?? [];
    if (!texts.length) return false;
    if (turn) messages.push({ role: "assistant", content: turn.content || "—", ...(turn.raw?.length ? { raw: turn.raw } : {}) });
    messages.push({
      role: "user",
      content: `[The user added this while you were working. ${last ? "Your reply above is already shown: continue from it, and only repeat a part if it must change." : "Take it into account from here on."}]\n${texts.join("\n")}`,
    });
    input.emit({ type: "steered", texts });
    return true;
  };
  while (steps < maxSteps) {
    // Cost guardrail: uncached prompt tokens count fully, cached ones at ~1/4.
    if (usage.prompt - usage.cached * 0.75 + usage.completion > tokenCap) break;
    if (input.maxTurnMicros && micros > input.maxTurnMicros) break;
    steps += 1;
    // Only results from steps before the latest one are trimmed.
    maskOldResults(lastStepStart);
    const turn = await callModel(active.length > 0);
    if (turn.toolCalls.length === 0) {
      // Background work: one look at the result before it is handed over.
      if (input.review && !reviewed && turn.finishReason !== "refusal") {
        reviewed = true;
        const fix = await input.review({ text, files }).catch(() => null);
        if (fix) {
          messages.push({ role: "assistant", content: turn.content || "—", ...(turn.raw?.length ? { raw: turn.raw } : {}) });
          messages.push({ role: "user", content: `[Review of your work before delivery — fix what is really wrong, then give the complete final answer again. The user never sees this note: don't mention a review.\n${fix}]` });
          text = "";
          continue;
        }
      }
      if (owed && reminded < 2 && steps < maxSteps - 1 && turn.finishReason !== "refusal") {
        reminded += 1;
        messages.push({ role: "assistant", content: turn.content || "—", ...(turn.raw?.length ? { raw: turn.raw } : {}) });
        messages.push({ role: "user", content: `[Automatic check, the user never sees it: ${owed} Finish it now with the tool, then write the complete reply again. If it really can't be done, write a reply that says plainly no file was made, and why.]` });
        text = "";
        continue;
      }
      if (await steered(true, turn)) continue;
      finished = true;
      refused = turn.finishReason === "refusal" && !text.trim();
      break;
    }
    lastStepStart = messages.length;
    messages.push({ role: "assistant", content: turn.content || null, tool_calls: turn.toolCalls, ...(turn.raw ? { raw: turn.raw } : {}) });
    // The reply hit its length limit inside a tool call: its arguments are incomplete, so nothing runs.
    if (turn.finishReason === "length") {
      cutOff += 1;
      for (const call of turn.toolCalls) {
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ ok: false, error: "This call was cut off because it was too long, and was not run. Send it again with shorter content." }) });
      }
      if (cutOff >= 2) break;
      continue;
    }
    stepCalls = turn.toolCalls.length;
    const seenOnce = new Set<string>();
    const outputs = await Promise.all(
      turn.toolCalls.map((call, i) => {
        if (i >= MAX_CALLS_PER_STEP) {
          return Promise.resolve(
            JSON.stringify({ ok: false, error: `Too many tool calls in one step (max ${MAX_CALLS_PER_STEP}). Call it again in the next step if still needed.` }),
          );
        }
        if (ONCE_PER_STEP.has(call.function.name)) {
          if (seenOnce.has(call.function.name)) {
            return Promise.resolve(JSON.stringify({ ok: false, error: `${call.function.name} can run once per step.` }));
          }
          seenOnce.add(call.function.name);
        }
        return runOne(call);
      }),
    );
    turn.toolCalls.forEach((call, i) => {
      messages.push({ role: "tool", tool_call_id: call.id, content: outputs[i] });
    });
    if (lastWords) {
      if (text.trim()) write("\n\n");
      write(lastWords);
      lastWords = "";
      answered = true;
    }
    if (answered) {
      if (await steered(true)) {
        answered = false;
        answering = false;
        continue;
      }
      finished = true;
      break;
    }
    await steered(false);
    // Escalate to the stronger model when the cheap one keeps failing tools.
    // (Runtime failures such as quotas, timeouts or app permissions are not the model's fault.)
    if (modelErrors >= 3 && !input.noEscalate && !isClaude(model) && input.fallbackModel && model !== input.fallbackModel) {
      model = input.fallbackModel;
      escalatedMidTurn = true;
    }
    // Recite the open plan at the end of the context (keeps long tasks on track).
    const open = todos?.filter((t) => t.status !== "completed") ?? [];
    if (todos && open.length && turn.toolCalls.some((c) => c.function.name !== "todo_write")) {
      messages.push({ role: "user", content: `[Plan check — still to do: ${open.map((t) => t.content).join(" · ")}. When a step is finished, send todo_write together with your next tool call.]` });
    }
    // view_image: show the requested images to the model on the next step.
    if (pendingViews.length) {
      messages.push({
        role: "user",
        content: [
          { type: "text", text: "[Images you asked to view — check them, then continue. Do not mention this note.]" },
          ...pendingViews.splice(0).map((url) => ({ type: "image_url" as const, image_url: { url } })),
        ],
      });
    }
    announceLoaded();
    if (input.onStep) {
      const saved: LoopCheckpoint = {
        messages, historyAt, model, text, sources, images, usage, micros, steps, lastStepStart, toolErrors, resultChars, reviewed,
        // Stored files keep their link; their bytes would bloat the checkpoint.
        files: files.map((f) => (f.url ? { ...f, base64: "" } : f)),
        groups: [...activeGroups], calls: [...callsPerTool], madeBy: [...madeBy], used: [...usedAsIngredient], viewed: [...viewed],
        trusted: [...(ctx.trustedUrls ?? [])],
        ...(ctx.privateDataSeen ? { privateDataSeen: true } : {}),
        ...(draft ? { draft } : {}),
        ...(todos ? { todos } : {}),
        ...(skill ? { skill } : {}),
      };
      if (!(await input.onStep(saved))) {
        paused = true;
        break;
      }
    }
  }

  if (!finished && !paused) {
    // Out of steps: one last call without tools so the user gets an answer.
    messages.push({
      role: "user",
      content: "You have used all tool steps for this turn. Summarize what you did and what is left, without calling tools.",
    });
    await callModel(false);
  }

  // Show the user the finished images only (like ChatGPT): hide pictures that
  // were ingredients of a later image, and drafts the agent viewed and redid.
  const derived = images.filter((i) => !["generate_image"].includes(madeBy.get(i.id) ?? ""));
  const lastDerived = derived[derived.length - 1]?.id;
  const visibleImages = images.filter((i) => {
    if (usedAsIngredient.has(i.id)) return false;
    // Drawn only to be worked on: the finished picture made from it is what the user asked for.
    if (madeBy.get(i.id) === "generate_image" && broughtIn.has(i.id) && images.some((x, n) => n > images.indexOf(i) && ["edit_photo", "workshop", "make_design", "make_like", "product_ad", "change_design"].includes(madeBy.get(x.id) ?? ""))) return false;
    // A design corrected and handed over again in the same reply: only the last one counts.
    const by = madeBy.get(i.id) ?? "";
    if (/^(change|make)_design$/.test(by) && images.some((x) => x !== i && images.indexOf(x) > images.indexOf(i) && madeBy.get(x.id) === by && x.prompt === i.prompt)) return false;
    if (viewed.has(i.id) && i.id !== lastDerived && madeBy.get(i.id) !== "generate_image") return false;
    return true;
  });
  await made.settle();
  const settled = paused ? todos : settlePlan(todos, { finished: finished && !refused, waiting: waiting || !!draft || !!task, lastToolOk });
  if (settled !== todos && settled) input.emit({ type: "todos", todos: (todos = settled) });
  const reply: AgentReply = {
    text: sayDrawn(noFileLinks(dedupeParagraphs(text.trim())), drawn),
    ...(sources.length ? { sources } : {}),
    ...(files.length ? { files } : {}),
    ...(visibleImages.length ? { images: visibleImages } : {}),
    ...(draft ? { draft } : {}),
    ...(todos ? { todos } : {}),
    ...(videos.length ? { videos } : {}),
    ...(task ? { task } : {}),
      ...(space.size ? { space: [...space.values()].slice(-4) } : {}),
    ...(skill ? { skill } : {}),
    usage: { ...usage, steps, model },
  };
  return {
    reply: activeGroups.size ? { ...reply, toolGroups: [...activeGroups] } : reply,
    steps,
    usage,
    toolsUsed: [...callsPerTool.keys()],
    toolErrors,
    escalated: escalatedMidTurn || model !== input.model,
    ...(failedOver ? { failedOver } : {}),
    ...(refused ? { refused } : {}),
    ...(paused ? { paused } : {}),
  };
}

/** The last two things the user wrote. */
/** "No generating" holds for the request it was said in, and for a short "a bit more" after it. */
function noDrawing(turns: ChatTurn[]): boolean {
  const [last = "", before = ""] = turns.filter((t) => t.role === "user").slice(-2).reverse().map((t) => lastUserText([t]));
  return forbidsDrawing(last) || (last.length < 60 && forbidsDrawing(before) && !/ول[ّ]?د|ارسم|اعمل|ضيف|أضف|لب[ّ]?س|generate|draw|create|add|make/iu.test(last));
}

/** The user has asked for a name or words on it at some point of this chat, or it is a logo: then writing is no mistake. */
function namesIt(turns: ChatTurn[]): boolean {
  const all = turns.filter((t) => t.role === "user").slice(-10).map((t) => lastUserText([t])).join("\n");
  return asksLogo(all) || /(اسم(ي|ه|ها|نا)?|الاسم|باسم)(?!\p{L})|\b(my|the) name\b/u.test(all);
}

function recentUserText(turns: ChatTurn[]): string {
  const users = turns.filter((t) => t.role === "user").slice(-2);
  return users.map((t) => lastUserText([t])).join("\n");
}

function lastUserText(turns: ChatTurn[]): string {
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.role !== "user") continue;
    return typeof t.content === "string" ? t.content : t.content.map((p) => (p.type === "text" ? p.text : "")).join(" ");
  }
  return "";
}
