/**
 * Claude through Anthropic's official SDK, behind the same streaming call the
 * agent loop already uses for Meta (streamChat).
 *
 * Rules this file keeps, because Claude checks them:
 *  - history is append-only: assistant blocks (thinking included) go back exactly as received;
 *  - the tool list never changes during a turn: groups are declared up front but
 *    hidden (defer_loading), and shown with a tool_addition message;
 *  - all tool results of a step go back in one user message.
 *
 * Caching: the system prompt + tools are shared by every user; the chat history
 * and the current tool loop each get their own cache point.
 */
import Anthropic, { toFile } from "@anthropic-ai/sdk";
import type { AgentErrorCode, MessageContent, Source } from "@/lib/agent/types";
import { MetaApiError, type ChatStreamRequest, type ChatStreamResult, type MetaAuth, type Usage, type WireMessage, type WireTool } from "@/lib/meta/client";

type Params = Anthropic.Beta.MessageCreateParamsStreaming;
type MessageParam = Anthropic.Beta.BetaMessageParam;
type Block = Anthropic.Beta.BetaContentBlockParam;

const TOOL_CHANGES = "mid-conversation-tool-changes-2026-07-01";
const SAFETY_FALLBACK = "server-side-fallback-2026-07-01";
const CACHE = { type: "ephemeral" } as const;
/** Instructions and tools are the same for everyone: kept an hour, so a quiet spell doesn't mean paying for them again. */
const SHARED_CACHE = { type: "ephemeral", ttl: "1h" } as const;
/** Longest one model call may take. */
const CALL_TIMEOUT_MS = 240_000;

export class ClaudeApiError extends MetaApiError {
  constructor(status: number, message: string, code?: AgentErrorCode) {
    super(status, message, code === "model_not_found" ? code : null);
    this.name = "ClaudeApiError";
  }
}

let client: Anthropic | null = null;
function sdk(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) throw new ClaudeApiError(401, "ANTHROPIC_API_KEY is not set");
  if (!client || client.apiKey !== apiKey) client = new Anthropic({ apiKey, maxRetries: 2, timeout: CALL_TIMEOUT_MS });
  return client;
}

function toError(err: unknown): unknown {
  if (err instanceof Anthropic.APIUserAbortError) return new DOMException("Aborted", "AbortError");
  if (err instanceof Anthropic.NotFoundError) return new ClaudeApiError(404, err.message, "model_not_found");
  if (err instanceof Anthropic.APIConnectionError) {
    // The SDK says only "Connection error."; the reason is one or two causes down.
    const why = [err.cause, (err.cause as { cause?: unknown } | undefined)?.cause].map((c) => (c instanceof Error ? `${(c as { code?: string }).code ?? c.name}: ${c.message}` : "")).filter(Boolean);
    return new ClaudeApiError(502, [err.message, ...why].join(" | ").slice(0, 300));
  }
  if (err instanceof Anthropic.APIError) return new ClaudeApiError(typeof err.status === "number" ? err.status : 502, err.message);
  return err instanceof Error && err.name === "AbortError" ? err : new ClaudeApiError(502, err instanceof Error ? err.message : "Claude call failed");
}

/** Give Claude a file to look at; returns its id. The copy expires by itself. */
export async function uploadToClaude(bytes: Uint8Array, name: string, mime: string, days: number): Promise<string> {
  try {
    const file = await toFile(bytes, name.replace(/[<>:"|?*\\/\u0000-\u001f]/g, "_").slice(-120), { type: mime });
    return (await sdk().files.upload({ file, expires_in_seconds: days * 86_400 })).id;
  } catch (err) {
    throw toError(err);
  }
}

/* ------------------------------ Conversion ------------------------------ */

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;

function userBlocks(content: MessageContent): Block[] {
  if (typeof content === "string") return content.trim() ? [{ type: "text", text: content }] : [];
  return content.flatMap((p): Block[] => {
    if (p.type === "text") return p.text.trim() ? [{ type: "text", text: p.text }] : [];
    if (p.type === "document") return [{ type: "document", source: { type: "file", file_id: p.file_id }, title: p.name.slice(0, 200) }];
    if (p.type === "upload") return [];
    const url = p.image_url.url;
    const m = /^data:([^;,]+);base64,([\s\S]+)$/.exec(url);
    // Parts of a scanned PDF (see server/readPages).
    if (m?.[1] === "application/pdf") return [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: m[2] } }];
    if (m) {
      const media = IMAGE_TYPES.find((t) => t === m[1]);
      return media ? [{ type: "image", source: { type: "base64", media_type: media, data: m[2] } }] : [];
    }
    return url.startsWith("https://") ? [{ type: "image", source: { type: "url", url } }] : [];
  });
}

/** Put a cache point on the last block of a message that can carry one. */
function withCache(m: MessageParam): MessageParam {
  if (!Array.isArray(m.content) || !m.content.length) return m;
  const content = [...m.content] as Block[];
  const last = content[content.length - 1];
  if (last.type === "text" || last.type === "tool_result" || last.type === "image") content[content.length - 1] = { ...last, cache_control: CACHE };
  return { ...m, content } as MessageParam;
}

/** Our messages → Claude's. `historyAt` = index (in `messages`) of the message that ends the chat history. */
export function toClaudeMessages(messages: WireMessage[], historyAt?: number): MessageParam[] {
  const out: MessageParam[] = [];
  let historyOut = -1;
  /** Tools shown so far but not yet placed: the notice must come right before the next assistant message, or last. */
  let loaded: string[] = [];
  const placeLoaded = () => {
    if (loaded.length) out.push({ role: "system", content: loaded.map((name) => ({ type: "tool_addition" as const, tool: { type: "tool_reference" as const, name } })) });
    loaded = [];
  };
  messages.forEach((m, i) => {
    if (m.role === "system") return;
    if (m.role === "tools_loaded") {
      loaded.push(...m.names);
      return;
    }
    if (m.role === "assistant") {
      placeLoaded();
      const content = (m.raw as Block[] | undefined) ?? [
        ...(m.content?.trim() ? [{ type: "text" as const, text: m.content }] : []),
        ...(m.tool_calls ?? []).map((c) => ({ type: "tool_use" as const, id: c.id, name: c.function.name, input: safeJson(c.function.arguments) })),
      ];
      // An empty reply can't be sent; a dash keeps the turns alternating.
      out.push({ role: "assistant", content: content.length ? content : [{ type: "text", text: "—" }] });
    } else if (m.role === "tool") {
      const block: Block = { type: "tool_result", tool_use_id: m.tool_call_id, content: m.content, ...(m.content.startsWith('{"ok":false') ? { is_error: true } : {}) };
      const prev = out[out.length - 1];
      const prevContent = prev?.role === "user" && Array.isArray(prev.content) ? prev.content : null;
      if (prevContent?.[0]?.type === "tool_result") prevContent.push(block);
      else out.push({ role: "user", content: [block] });
    } else {
      const blocks = userBlocks(m.content);
      out.push({ role: "user", content: blocks.length ? blocks : [{ type: "text", text: "…" }] });
    }
    if (i === historyAt) historyOut = out.length - 1;
  });
  const tail = out.length - 1;
  placeLoaded();
  if (historyAt === undefined) return out;
  return out.map((m, i) => (m.role === "user" && (i === historyOut || i === tail) ? withCache(m) : m));
}

function safeJson(s: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(s || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function toClaudeTools(tools: WireTool[] = [], deferred: WireTool[] = []): Anthropic.Beta.BetaTool[] {
  const one = (t: WireTool, hidden: boolean): Anthropic.Beta.BetaTool => ({
    name: t.function.name,
    description: t.function.description,
    input_schema: { ...t.function.parameters, type: "object" },
    ...(hidden ? { defer_loading: true } : {}),
  });
  return [...tools.map((t) => one(t, false)), ...deferred.map((t) => one(t, true))];
}

/** Our effort levels → Claude's. "minimal" turns thinking off on Haiku (Sonnet and Opus always think). */
function thinkingFor(model: string, effort: string | undefined): Pick<Params, "thinking" | "output_config"> {
  if (effort === "minimal") {
    return /haiku/.test(model) ? { thinking: { type: "disabled" }, output_config: { effort: "low" } } : { output_config: { effort: "low" } };
  }
  return { output_config: { effort: effort === "xhigh" ? "xhigh" : effort === "high" ? "high" : effort === "medium" ? "medium" : "low" } };
}

export function buildClaudeRequest(req: ChatStreamRequest): Params {
  const system = req.messages.find((m) => m.role === "system");
  const caching = req.cacheHistoryAt !== undefined;
  const tools = toClaudeTools(req.tools, req.deferredTools);
  const hidden = Boolean(req.deferredTools?.length);
  const big = /sonnet|opus/.test(req.model);
  const betas = [...(hidden ? [TOOL_CHANGES] : []), ...(big ? [SAFETY_FALLBACK] : [])];
  return {
    model: req.model,
    stream: true,
    // Thinking counts toward this limit, so small caps get some room.
    max_tokens: req.maxTokens ? req.maxTokens + (req.reasoningEffort === "minimal" ? 200 : 1_200) : req.reasoningEffort === "xhigh" ? 32_000 : 16_000,
    ...thinkingFor(req.model, req.reasoningEffort),
    ...(system?.role === "system"
      ? {
          system: [
            { type: "text" as const, text: system.content, ...(caching ? { cache_control: SHARED_CACHE } : {}) },
            ...(system.volatile?.trim() ? [{ type: "text" as const, text: system.volatile }] : []),
          ],
        }
      : {}),
    messages: toClaudeMessages(req.messages, req.cacheHistoryAt),
    ...(tools.length
      ? {
          tools,
          tool_choice:
            typeof req.toolChoice === "object" ? { type: "tool" as const, name: req.toolChoice.name } : { type: req.toolChoice === "none" ? ("none" as const) : ("auto" as const) },
        }
      : {}),
    ...(betas.length ? { betas } : {}),
    // If a safety filter wrongly declines, Anthropic re-runs the request on a sibling model.
    ...(big ? { fallbacks: "default" as const } : {}),
  };
}

function usageOf(u: Anthropic.Beta.BetaUsage): Usage {
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  return {
    prompt_tokens: (u.input_tokens ?? 0) + read + write,
    completion_tokens: u.output_tokens ?? 0,
    prompt_tokens_details: { cached_tokens: read, cache_write_tokens: write, cache_write_1h_tokens: u.cache_creation?.ephemeral_1h_input_tokens ?? 0 },
  };
}

const FINISH: Record<string, string> = { end_turn: "stop", stop_sequence: "stop", tool_use: "tool_calls", max_tokens: "length", refusal: "refusal" };

/** One streamed call. Same shape as Meta's streamChat, so the agent loop doesn't care who answers. */
export async function streamClaude(_auth: MetaAuth, req: ChatStreamRequest): Promise<ChatStreamResult> {
  try {
    const timeout = AbortSignal.timeout(CALL_TIMEOUT_MS);
    const stream = sdk().beta.messages.stream(buildClaudeRequest(req), { signal: req.signal ? AbortSignal.any([req.signal, timeout]) : timeout });
    if (req.onDelta) stream.on("text", req.onDelta);
    const msg = await stream.finalMessage();
    const finish = FINISH[msg.stop_reason ?? ""] ?? "stop";
    return {
      content: msg.content.map((b) => (b.type === "text" ? b.text : "")).join(""),
      // A call from a declined reply must never run. One that was cut off is
      // returned (finishReason "length") so the loop can answer it with an error.
      toolCalls:
        finish === "tool_calls" || finish === "length"
          ? msg.content.flatMap((b) => (b.type === "tool_use" ? [{ id: b.id, type: "function" as const, function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }] : []))
          : [],
      finishReason: finish,
      usage: usageOf(msg.usage),
      raw: msg.content,
      model: msg.model,
    };
  } catch (err) {
    if (req.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    throw toError(err);
  }
}

/** Tokens a request would use on Claude (free call). */
export async function countClaudeTokens(model: string, system: string, tools: WireTool[], text: string): Promise<number> {
  try {
    const r = await sdk().messages.countTokens({
      model,
      system,
      tools: tools.map((t) => ({ name: t.function.name, description: t.function.description, input_schema: { ...t.function.parameters, type: "object" as const } })),
      messages: [{ role: "user", content: text }],
    });
    return r.input_tokens;
  } catch (err) {
    throw toError(err);
  }
}

/* ------------------------------ Web search ------------------------------ */

/** Claude's own web search: the backup when Meta's cheaper one isn't available. */
export async function claudeSearch(
  model: string,
  instructions: string,
  queries: string,
  signal?: AbortSignal,
): Promise<{ text: string; sources: Source[]; usage: Usage; searches: number }> {
  try {
    const messages: Anthropic.MessageParam[] = [{ role: "user", content: queries }];
    const total = { prompt: 0, completion: 0, read: 0, write: 0, searches: 0 };
    let text = "";
    const sources: Source[] = [];
    // A long search can pause; continue it at most twice.
    for (let i = 0; i < 3; i++) {
      const r = await sdk().messages.create(
        {
          model,
          max_tokens: 4_000,
          system: instructions,
          output_config: { effort: "low" },
          tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 2 }],
          messages,
        },
        { signal, timeout: 80_000 },
      );
      total.prompt += r.usage.input_tokens + (r.usage.cache_read_input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0);
      total.read += r.usage.cache_read_input_tokens ?? 0;
      total.write += r.usage.cache_creation_input_tokens ?? 0;
      total.completion += r.usage.output_tokens;
      total.searches += r.usage.server_tool_use?.web_search_requests ?? 0;
      for (const b of r.content) {
        if (b.type !== "text") continue;
        text += b.text;
        for (const c of b.citations ?? []) {
          if (c.type !== "web_search_result_location") continue;
          let n = sources.findIndex((s) => s.url === c.url);
          if (n < 0) n = sources.push({ title: c.title ?? c.url, url: c.url }) - 1;
          if (!text.endsWith(`[${n + 1}]`)) text += ` [${n + 1}]`;
        }
      }
      if (r.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: r.content });
    }
    return {
      text: text.trim(),
      sources,
      searches: total.searches,
      usage: { prompt_tokens: total.prompt, completion_tokens: total.completion, prompt_tokens_details: { cached_tokens: total.read, cache_write_tokens: total.write } },
    };
  } catch (err) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    throw toError(err);
  }
}
