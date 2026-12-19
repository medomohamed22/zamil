/**
 * The agent loop (Claude-style tool use):
 *   model streams text and/or tool calls → tools run (in parallel) →
 *   results go back to the model → repeat until it answers without tools.
 *
 * Everything the user should see is emitted as AgentEvents while it
 * happens; the returned AgentReply is the same content, assembled.
 */

import { streamChat, type MetaAuth, type WireMessage, type WireTool, type Usage } from "@/lib/meta/client";
import type { ThinkingLevel } from "@/lib/agents";
import { truncateForModel } from "./context";
import type {
  AgentEvent,
  AgentReply,
  ChatTurn,
  EmailDraft,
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

export interface RunAgentInput {
  auth: MetaAuth;
  model: string;
  thinking: ThinkingLevel;
  systemPrompt: string;
  turns: ChatTurn[];
  tools: Tool[];
  emit: (event: AgentEvent) => void;
  signal?: AbortSignal;
  /** Max model calls in one turn (each may run several tools). */
  maxSteps?: number;
  /** Image refs (id → data/https URL) known in this chat, for edit tools. */
  imageRefs?: Map<string, string>;
  /** True when running on the shared server key. */
  serverKey?: boolean;
  memories?: MemoryItem[];
  clientId?: string;
  /** Test seam: replaces the streaming call. */
  chat?: typeof streamChat;
}

/** Tool calls run per model step; extra ones get an error result. */
export const MAX_CALLS_PER_STEP = 6;
/** Slow, costly tools allowed once per step. */
const ONCE_PER_STEP = new Set(["generate_video"]);
/** Total characters of tool results fed back in one turn before results are cut short. */
const TURN_RESULT_BUDGET = 120_000;
const TIGHT_RESULT_CHARS = 2_000;

export interface RunAgentResult {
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

function toWireTools(tools: Tool[]): WireTool[] {
  return tools.map((t) => ({
    type: "function",
    function: { name: t.name, description: t.description, parameters: t.parameters },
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

function clip(s: string | undefined, n = 120): string | undefined {
  if (!s) return undefined;
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
}

export async function runAgent(input: RunAgentInput): Promise<RunAgentResult> {
  const chat = input.chat ?? streamChat;
  const maxSteps = input.maxSteps ?? 20;
  const wireTools = toWireTools(input.tools);
  const byName = new Map(input.tools.map((t) => [t.name, t]));

  const messages: WireMessage[] = [
    { role: "system", content: input.systemPrompt },
    ...input.turns.map((t): WireMessage =>
      t.role === "user"
        ? { role: "user", content: t.content }
        : { role: "assistant", content: typeof t.content === "string" ? t.content : "" },
    ),
  ];

  const sources: Source[] = [];
  const files: ProducedFile[] = [];
  const images: ProducedImage[] = [];
  let draft: EmailDraft | undefined;
  let todos: TodoItem[] | undefined;
  const videos: ProducedVideo[] = [];
  let text = "";
  const usage = { prompt: 0, completion: 0, reasoning: 0, cached: 0 };

  const ctx: ToolContext = {
    apiKey: input.auth.apiKey,
    baseURL: input.auth.baseURL ?? "",
    model: input.model,
    thinking: input.thinking,
    signal: input.signal,
    imageRefs: input.imageRefs ?? new Map(),
    serverKey: input.serverKey ?? false,
    clientId: input.clientId ?? "anonymous",
    memories: input.memories ?? [],
    emit: input.emit,
  };

  /** Stream one model call; separate it from earlier step text with a blank line. */
  const callModel = async (withTools: boolean) => {
    let first = true;
    const result = await chat(input.auth, {
      model: input.model,
      messages,
      tools: withTools ? wireTools : undefined,
      reasoningEffort: input.thinking,
      signal: input.signal,
      onDelta: (d) => {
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
    return result;
  };

  let resultChars = 0;
  const runOne = async (call: { id: string; function: { name: string; arguments: string } }): Promise<string> => {
    const tool = byName.get(call.function.name);
    const step: ToolStep = { id: call.id, name: call.function.name, status: "running" };
    if (!tool) {
      input.emit({ type: "tool", step: { ...step, status: "error", summary: "Unknown tool" } });
      return JSON.stringify({ ok: false, error: `Unknown tool "${call.function.name}".` });
    }
    let args: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(call.function.arguments || "{}");
      args = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
      input.emit({ type: "tool", step: { ...step, status: "error", summary: "Invalid arguments" } });
      return JSON.stringify({ ok: false, error: "Arguments were not valid JSON. Call the tool again with valid JSON." });
    }
    step.detail = clip(tool.preview?.(args));
    input.emit({ type: "tool", step: { ...step } });
    try {
      const result: ToolResult = await tool.run(args, ctx);
      if (result.files) files.push(...result.files);
      if (result.images) {
        images.push(...result.images);
        for (const img of result.images) {
          ctx.imageRefs.set(img.id, img.url);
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
      const numbered = numberSources(sources, result.sources);
      resultChars += Math.min(result.text.length, tool.maxResultChars ?? 8_000);
      input.emit({ type: "tool", step: { ...step, status: "done", summary: clip(result.text) } });
      return JSON.stringify({
        ok: true,
        // Once a turn has fed back a lot, later results are kept short so the
        // context window does not overflow mid-task.
        result: truncateForModel(result.text, resultChars > TURN_RESULT_BUDGET ? TIGHT_RESULT_CHARS : tool.maxResultChars),
        ...(numbered.length ? { sources: numbered } : {}),
        ...(result.files?.length ? { files: result.files.map((f) => ({ name: f.name, size: f.size })) } : {}),
        ...(result.images?.length ? { images: result.images.map((i) => ({ image_id: i.id })) } : {}),
        ...(result.videos?.length ? { videos: result.videos.map((v) => ({ video_id: v.id })) } : {}),
      });
    } catch (err) {
      if (input.signal?.aborted) throw err;
      const message = err instanceof Error ? err.message : "Tool failed.";
      input.emit({ type: "tool", step: { ...step, status: "error", summary: clip(message) } });
      return JSON.stringify({ ok: false, error: message });
    }
  };

  let steps = 0;
  let finished = false;
  while (steps < maxSteps) {
    steps += 1;
    const turn = await callModel(wireTools.length > 0);
    if (turn.toolCalls.length === 0) {
      finished = true;
      break;
    }
    messages.push({ role: "assistant", content: turn.content || null, tool_calls: turn.toolCalls });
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
  }

  if (!finished) {
    // Out of steps: one last call without tools so the user gets an answer.
    messages.push({
      role: "user",
      content: "You have used all tool steps for this turn. Summarize what you did and what is left, without calling tools.",
    });
    await callModel(false);
  }

  const reply: AgentReply = {
    text: text.trim(),
    ...(sources.length ? { sources } : {}),
    ...(files.length ? { files } : {}),
    ...(images.length ? { images } : {}),
    ...(draft ? { draft } : {}),
    ...(todos ? { todos } : {}),
    ...(videos.length ? { videos } : {}),
  };
  return { reply, steps, usage };
}
