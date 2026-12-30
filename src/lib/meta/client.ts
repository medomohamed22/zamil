/**
 * Meta Model API client (OpenAI-compatible, https://api.meta.ai/v1).
 *
 * One place for every HTTP call to Meta: auth header, timeouts, retries,
 * SSE parsing and error mapping. The key comes from the caller (the user's
 * own key from Settings, or META_API_KEY) and is never logged.
 */

import { randomUUID } from "node:crypto";
import type { AgentErrorCode, MessageContent } from "@/lib/agent/types";
import { isChatModel } from "./models";

export const DEFAULT_BASE_URL = "https://api.meta.ai/v1";

export function baseUrlFromEnv(): string {
  return (process.env.META_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

export class MetaApiError extends Error {
  readonly status: number;
  readonly code: AgentErrorCode;
  constructor(status: number, message: string, apiCode?: string | null) {
    super(message);
    this.name = "MetaApiError";
    this.status = status;
    this.code = mapErrorCode(status, apiCode);
  }
}

function mapErrorCode(status: number, apiCode?: string | null): AgentErrorCode {
  if (apiCode === "model_not_found") return "model_not_found";
  if (status === 401 || status === 403) return "invalid_key";
  if (status === 404) return "model_not_found";
  if (status === 429) return "rate_limited";
  if (status === 400 || status === 422) return "bad_request";
  return "upstream_error";
}

export interface MetaAuth {
  apiKey: string;
  baseURL?: string;
}

interface FetchOptions {
  signal?: AbortSignal;
  /** Abort if no response headers arrive in time. */
  timeoutMs?: number;
  /** Retries for 429/5xx/network errors, before any byte is consumed. */
  retries?: number;
}

const RETRYABLE = new Set([429, 500, 502, 503, 504]);

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });
}

/** Link an outer signal (client disconnect) to a fresh controller. */
function linkedController(outer?: AbortSignal): AbortController {
  const c = new AbortController();
  if (outer) {
    if (outer.aborted) c.abort(outer.reason);
    else outer.addEventListener("abort", () => c.abort(outer.reason), { once: true });
  }
  return c;
}

async function errorFromResponse(res: Response): Promise<MetaApiError> {
  let message = `Meta API returned ${res.status}`;
  let code: string | null = null;
  try {
    const data = (await res.json()) as { error?: { message?: string; code?: string | null } };
    if (data.error?.message) message = data.error.message;
    code = data.error?.code ?? null;
  } catch {
    // Body was not JSON.
  }
  return new MetaApiError(res.status, message, code);
}

/**
 * POST/GET to Meta with retries. Returns the OK response; the caller reads
 * the body. `controller` stays linked so a stream can be aborted later.
 */
export async function metaFetch(
  auth: MetaAuth,
  path: string,
  init: { method?: string; body?: unknown },
  opts: FetchOptions = {},
): Promise<{ res: Response; controller: AbortController }> {
  const url = `${(auth.baseURL ?? baseUrlFromEnv()).replace(/\/+$/, "")}${path}`;
  const retries = opts.retries ?? 2;
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = linkedController(opts.signal);
    const timer = setTimeout(() => controller.abort(new Error("timeout")), opts.timeoutMs ?? 60_000);
    try {
      const res = await fetch(url, {
        method: init.method ?? "POST",
        headers: {
          Authorization: `Bearer ${auth.apiKey}`,
          ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) return { res, controller };
      const err = await errorFromResponse(res);
      if (!RETRYABLE.has(res.status) || attempt === retries) throw err;
      lastError = err;
      const retryAfter = Number(res.headers.get("retry-after"));
      const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : 600 * 2 ** attempt;
      await sleep(wait, opts.signal);
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof MetaApiError) throw err;
      if (opts.signal?.aborted) throw err;
      lastError = err;
      if (attempt === retries) break;
      await sleep(600 * 2 ** attempt, opts.signal);
    }
  }
  if (lastError instanceof MetaApiError) throw lastError;
  throw new MetaApiError(502, lastError instanceof Error ? lastError.message : "Could not reach Meta's API");
}

/** Async iterator over the JSON `data:` payloads of an SSE body. */
export async function* readSse(
  body: ReadableStream<Uint8Array>,
  idleMs: number,
  controller: AbortController,
): AsyncGenerator<Record<string, unknown>> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let idle = setTimeout(() => controller.abort(new Error("idle timeout")), idleMs);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      clearTimeout(idle);
      idle = setTimeout(() => controller.abort(new Error("idle timeout")), idleMs);
      buf += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.search(/\r?\n\r?\n/)) >= 0) {
        const raw = buf.slice(0, idx);
        buf = buf.slice(idx).replace(/^\r?\n\r?\n/, "");
        for (const line of raw.split(/\r?\n/)) {
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (payload === "[DONE]") return;
          try {
            yield JSON.parse(payload) as Record<string, unknown>;
          } catch {
            // Skip a malformed chunk.
          }
        }
      }
    }
  } finally {
    clearTimeout(idle);
    reader.releaseLock();
  }
}

/* ------------------------------ Chat ------------------------------ */

export interface WireToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export type WireMessage =
  /** `volatile` (memories, date) changes more often than `content`, so it is cached separately. */
  | { role: "system"; content: string; volatile?: string }
  | { role: "user"; content: MessageContent }
  /** `raw`: the provider's own content blocks, sent back unchanged to that provider only. */
  | { role: "assistant"; content: string | null; tool_calls?: WireToolCall[]; raw?: unknown[] }
  | { role: "tool"; tool_call_id: string; content: string }
  /** Tools switched on at this point of the turn (Claude keeps its tool list fixed). */
  | { role: "tools_loaded"; names: string[] };

/** The messages as Meta's API expects them (provider-specific parts removed). */
export function toMetaMessages(messages: WireMessage[]): Record<string, unknown>[] {
  return messages.flatMap((m): Record<string, unknown>[] => {
    if (m.role === "tools_loaded") return [];
    if (m.role === "system") return [{ role: m.role, content: m.content + (m.volatile ?? "") }];
    if (m.role === "assistant") return [{ role: m.role, content: m.content, ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}) }];
    // Files only Claude can open travel as their text.
    if (typeof m.content !== "string" && m.content.some((p) => p.type === "document" || p.type === "upload")) {
      return [{ ...m, content: m.content.flatMap((p): Record<string, unknown>[] => (p.type === "document" ? [{ type: "text", text: p.text || `[Attached file: ${p.name} — it could not be opened.]` }] : p.type === "upload" ? [] : [p])) }];
    }
    return [m];
  });
}

export interface WireTool {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  completion_tokens_details?: { reasoning_tokens?: number };
  prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number; cache_write_1h_tokens?: number };
}

export interface ChatStreamResult {
  content: string;
  toolCalls: WireToolCall[];
  /** stop | tool_calls | length (cut off) | refusal */
  finishReason: string | null;
  usage?: Usage;
  /** Provider content blocks to send back with the tool results. */
  raw?: unknown[];
  /** The model that really answered (a safety fallback can change it). */
  model?: string;
}

export interface ChatStreamRequest {
  model: string;
  messages: WireMessage[];
  tools?: WireTool[];
  toolChoice?: "auto" | "none" | { name: string };
  /** Claude: tools declared but hidden until a tools_loaded message shows them. */
  deferredTools?: WireTool[];
  /** Claude: index of the message that ends the chat history (a cache point). Also turns caching on. */
  cacheHistoryAt?: number;
  reasoningEffort?: string;
  temperature?: number;
  maxTokens?: number;
  /** Routes requests that share a prompt prefix to the same cache. */
  promptCacheKey?: string;
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
}

interface ChatChunk {
  choices?: {
    delta?: {
      content?: string | null;
      tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
    };
    finish_reason?: string | null;
  }[];
  usage?: Usage;
}

/** Extra tokens for Muse to think in, on top of the answer. */
function thinkingRoom(effort?: string): number {
  return effort === "minimal" ? 300 : effort === "low" ? 1_500 : 4_000;
}

/** One streamed Chat Completions call. Tool-call deltas are merged by index. */
export async function streamChat(auth: MetaAuth, req: ChatStreamRequest): Promise<ChatStreamResult> {
  const hasTools = req.tools && req.tools.length > 0;
  // Long thinking arrives as silence.
  const quiet = req.reasoningEffort === "xhigh" ? 200_000 : 90_000;
  const { res, controller } = await metaFetch(
    auth,
    "/chat/completions",
    {
      body: {
        model: req.model,
        messages: toMetaMessages(req.messages),
        ...(hasTools ? { tools: req.tools, tool_choice: typeof req.toolChoice === "string" ? req.toolChoice : "auto" } : {}),
        ...(req.reasoningEffort ? { reasoning_effort: req.reasoningEffort } : {}),
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
        // Thinking counts toward this limit: without room for it, a small cap comes back with no text at all.
        ...(req.maxTokens ? { max_tokens: req.maxTokens + thinkingRoom(req.reasoningEffort) } : {}),
        ...(req.promptCacheKey ? { prompt_cache_key: req.promptCacheKey } : {}),
        stream: true,
        stream_options: { include_usage: true },
      },
    },
    { signal: req.signal, timeoutMs: quiet },
  );
  if (!res.body) throw new MetaApiError(502, "Streaming response has no body");

  let content = "";
  let finishReason: string | null = null;
  let usage: Usage | undefined;
  const calls = new Map<number, { id: string; name: string; args: string }>();
  for await (const raw of readSse(res.body, quiet, controller)) {
    const chunk = raw as ChatChunk;
    if (chunk.usage) usage = chunk.usage;
    const choice = chunk.choices?.[0];
    if (!choice) continue;
    if (choice.finish_reason) finishReason = choice.finish_reason;
    const delta = choice.delta;
    if (typeof delta?.content === "string" && delta.content !== "") {
      content += delta.content;
      req.onDelta?.(delta.content);
    }
    for (const tc of delta?.tool_calls ?? []) {
      const idx = typeof tc.index === "number" ? tc.index : 0;
      const cur = calls.get(idx) ?? { id: "", name: "", args: "" };
      if (tc.id) cur.id = tc.id;
      if (tc.function?.name) cur.name += tc.function.name;
      if (tc.function?.arguments) cur.args += tc.function.arguments;
      calls.set(idx, cur);
    }
  }
  const toolCalls: WireToolCall[] = [...calls.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, c]) => c)
    .filter((c) => c.name !== "")
    .map((c) => ({
      id: c.id || `call_${randomUUID()}`,
      type: "function" as const,
      function: { name: c.name, arguments: c.args || "{}" },
    }));
  return { content, toolCalls, finishReason, usage };
}

/* ---------------------------- Responses ---------------------------- */

/** Non-streamed Responses API call (used by web search grounding). */
export async function createResponse(
  auth: MetaAuth,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const { res } = await metaFetch(auth, "/responses", { body }, { signal, timeoutMs: 90_000 });
  return (await res.json()) as Record<string, unknown>;
}

/* ----------------------------- Models ----------------------------- */

/** Chat model ids available to a key, sorted. */
export async function listChatModels(auth: MetaAuth, signal?: AbortSignal): Promise<string[]> {
  const { res } = await metaFetch(auth, "/models", { method: "GET" }, { signal, timeoutMs: 15_000, retries: 1 });
  const data = (await res.json()) as { data?: { id?: unknown }[] };
  const ids = (data.data ?? [])
    .map((d) => d?.id)
    .filter((id): id is string => typeof id === "string" && isChatModel(id));
  return [...new Set(ids)].sort();
}

/* ------------------------------ Images ----------------------------- */

export interface GeneratedImageData {
  /** Base64 bytes. */
  b64: string;
  mime: string;
  size?: string;
}

interface ImagesResponse {
  data?: { b64_json?: string; url?: string; revised_prompt?: string }[];
  output_format?: string;
  size?: string;
}

function imagesFrom(data: ImagesResponse): GeneratedImageData[] {
  const fmt = data.output_format === "png" || data.output_format === "jpeg" ? data.output_format : "webp";
  const out = (data.data ?? [])
    .filter((d) => typeof d.b64_json === "string" && d.b64_json.length > 0)
    .map((d) => ({ b64: d.b64_json as string, mime: `image/${fmt}`, size: data.size }));
  if (out.length === 0) throw new MetaApiError(502, "The image model returned no image.");
  return out;
}

export interface ImageRequest {
  model: string;
  prompt: string;
  /** "WIDTHxHEIGHT", each side a multiple of 16. */
  size?: string;
  n?: number;
  outputFormat?: "webp" | "png" | "jpeg";
  signal?: AbortSignal;
}

/** POST /images/generations (muse-image-2.0 returns b64_json). */
export async function generateImages(auth: MetaAuth, req: ImageRequest): Promise<GeneratedImageData[]> {
  const { res } = await metaFetch(
    auth,
    "/images/generations",
    {
      body: {
        model: req.model,
        prompt: req.prompt,
        ...(req.size ? { size: req.size } : {}),
        ...(req.n && req.n > 1 ? { n: req.n } : {}),
        output_format: req.outputFormat ?? "webp",
      },
    },
    { signal: req.signal, timeoutMs: 120_000, retries: 1 },
  );
  return imagesFrom((await res.json()) as ImagesResponse);
}

/** POST /images/edits with one or more source images as data/https URLs. */
export async function editImages(
  auth: MetaAuth,
  req: ImageRequest & { images: string[] },
): Promise<GeneratedImageData[]> {
  const { res } = await metaFetch(
    auth,
    "/images/edits",
    {
      body: {
        model: req.model,
        prompt: req.prompt,
        images: req.images.map((url) => ({ image_url: url })),
        ...(req.size ? { size: req.size } : {}),
        output_format: req.outputFormat ?? "webp",
      },
    },
    { signal: req.signal, timeoutMs: 120_000, retries: 1 },
  );
  return imagesFrom((await res.json()) as ImagesResponse);
}

/* ------------------------------ Videos ----------------------------- */

export interface VideoJob {
  id: string;
  status: "queued" | "in_progress" | "completed" | "failed" | string;
  progress?: number;
  size?: string;
  seconds?: string;
  error?: { message?: string } | null;
}

/** POST /videos — starts an async muse-video-2.0 job. */
export async function createVideo(
  auth: MetaAuth,
  req: { model: string; prompt: string; duration: number; ratio: string; referenceImages?: string[]; signal?: AbortSignal },
): Promise<VideoJob> {
  const { res } = await metaFetch(
    auth,
    "/videos",
    {
      body: {
        model: req.model,
        prompt: req.prompt,
        duration: req.duration,
        ratio: req.ratio,
        ...(req.referenceImages?.length ? { reference_images: req.referenceImages.map((u) => ({ image_url: u })) } : {}),
      },
    },
    { signal: req.signal, timeoutMs: 60_000, retries: 1 },
  );
  return (await res.json()) as VideoJob;
}

export async function getVideo(auth: MetaAuth, id: string, signal?: AbortSignal): Promise<VideoJob> {
  const { res } = await metaFetch(auth, `/videos/${encodeURIComponent(id)}`, { method: "GET" }, { signal, timeoutMs: 30_000, retries: 2 });
  return (await res.json()) as VideoJob;
}

/** GET /videos/{id}/content — the MP4 as a stream (not buffered). */
export async function videoContent(auth: MetaAuth, id: string, signal?: AbortSignal): Promise<Response> {
  const { res } = await metaFetch(
    auth,
    `/videos/${encodeURIComponent(id)}/content`,
    { method: "GET" },
    { signal, timeoutMs: 60_000, retries: 1 },
  );
  return res;
}
