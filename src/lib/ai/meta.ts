import { DEFAULT_THINKING_LEVEL, type ThinkingLevel } from "../agents";
import type { ProducedFile, SkillDef } from "../skills/types";
import { isChatModel, resolveChatModel } from "./models";

/**
 * Meta Model API client (OpenAI-compatible).
 * Base URL from META_API_BASE_URL (default https://api.meta.ai/v1),
 * model from META_MODEL (default muse-ember), key ONLY from
 * META_API_KEY — never hardcoded, never logged.
 *
 * Web search grounding lives on Meta's Responses API only
 * (dev.meta.ai/docs/search-grounding) — the Chat Completions API does not
 * support the web_search tool and rejects it. So live calls with web search
 * enabled go through POST /responses with tools: [{type: "web_search"}];
 * citations arrive as url_citation annotations on the output_text blocks.
 * If the Responses call fails for any reason, the client falls back to a
 * plain Chat Completions call (still live, just without search).
 */
export interface Source {
  title: string;
  url: string;
}

/** A chat message as sent to Meta. Content may be plain text, or (for the
 * user's latest message) text + image parts when the user attached photos —
 * the model sees attached images as vision inputs. */
export type MessageContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };
export type MessageContent = string | MessageContentPart[];
export interface ApiMessage {
  role: "user" | "assistant";
  content: MessageContent;
}

export interface AgentReply {
  text: string;
  draft?: { subject: string; body: string };
  sources?: Source[];
  /** Files produced by a skill call (returned to the client, never to the model). */
  files?: ProducedFile[];
}

const RESPONSE_CONTRACT = `Respond with ONLY a valid JSON object, no prose, no markdown fences.
Schema:
{
  "text": string (the full answer to the user),
  "draft": {"subject": string, "body": string} (only when the user asked for a draft, email or reply)
}
Rules:
- Always reply in the same language as the user's most recent message: Arabic in → Arabic out, English in → English out, any other language in → that language out.
- Structure "text" clearly: a short intro line, then short headings (## Heading) and bullet points (- item) or a numbered list (1. item) wherever they make the answer easier to follow. Use **bold** for key terms. Concise but complete — no filler, no repetition.
- If the user asked for a draft/email/reply, include "draft".
- If the request is ambiguous, ask one short clarifying question in "text" instead of guessing.
- If something is beyond your abilities, say so plainly in "text" and offer what you CAN do instead.
- Keep text factual. Never invent numbers, names, dates, links or sources.
- CITATIONS: when your answer is based on web search results, cite them inline as [1], [2] using the numbers of the sources given to you (numbered sources in tool results, or the order the search results appeared). Never cite a number with no matching source.`;

function stripFences(text: string): string {
  const t = text.trim();
  if (t.startsWith("```")) {
    return t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  }
  return t;
}

/** Parse the model's JSON-contract reply (or plain prose) into an AgentReply. */
function replyFromModelText(content: string, sources: Source[]): AgentReply {
  const withSources = sources.length > 0 ? { sources } : {};
  try {
    const parsed = JSON.parse(stripFences(content)) as AgentReply;
    if (typeof parsed.text !== "string" || parsed.text.trim() === "") {
      throw new Error("Model returned no text");
    }
    return { ...parsed, ...withSources };
  } catch {
    // Model answered in prose despite the contract — keep it as plain text.
    return { text: content.trim(), ...withSources };
  }
}

interface ResponsesOutputBlock {
  type?: string;
  text?: string;
  annotations?: { type?: string; url?: string; title?: string }[];
}

interface ResponsesOutputItem {
  type?: string;
  content?: ResponsesOutputBlock[];
  results?: { url?: string; title?: string }[];
}

interface ResponsesFunctionCall {
  call_id: string;
  name: string;
  arguments: string;
}

/**
 * Pull the answer text, cited sources and any function calls out of a
 * Responses API payload. Sources come from url_citation annotations on
 * output_text blocks, plus any raw hits a web_search_call item carries.
 * Only URLs Meta actually returned are kept — nothing is invented.
 * De-duplicated by URL, capped at 10.
 */
function parseResponsesOutput(data: { output?: ResponsesOutputItem[] }): {
  text: string;
  sources: Source[];
  functionCalls: ResponsesFunctionCall[];
} {
  let text = "";
  const sources: Source[] = [];
  const functionCalls: ResponsesFunctionCall[] = [];
  const seen = new Set<string>();

  function addSource(url: string | undefined, title: string | undefined) {
    if (typeof url !== "string" || url.trim() === "") return;
    const u = url.trim();
    if (seen.has(u)) return;
    seen.add(u);
    sources.push({
      title: typeof title === "string" && title.trim() !== "" ? title.trim() : u,
      url: u,
    });
  }

  for (const item of data.output ?? []) {
    if (item.type === "message" && Array.isArray(item.content)) {
      for (const block of item.content) {
        if ((block.type === "output_text" || block.type === "text") && typeof block.text === "string") {
          text += block.text;
          for (const ann of block.annotations ?? []) {
            if (ann.type === "url_citation") addSource(ann.url, ann.title);
          }
        }
      }
    } else if (item.type === "web_search_call" && Array.isArray(item.results)) {
      for (const r of item.results) addSource(r.url, r.title);
    } else if (
      item.type === "function_call" &&
      typeof (item as { call_id?: unknown }).call_id === "string" &&
      typeof (item as { name?: unknown }).name === "string"
    ) {
      functionCalls.push({
        call_id: (item as { call_id: string }).call_id,
        name: (item as { name: string }).name,
        arguments:
          typeof (item as { arguments?: unknown }).arguments === "string"
            ? (item as { arguments: string }).arguments
            : "{}",
      });
    }
  }
  return { text, sources: sources.slice(0, 10), functionCalls };
}

/**
 * Pull the answer text and the cited sources out of a Responses API payload.
 * Sources come from url_citation annotations on output_text blocks, plus any
 * raw hits a web_search_call item carries. Only URLs Meta actually returned
 * are kept — nothing is invented. De-duplicated by URL, capped at 10.
 */
function parseResponses(data: { output?: ResponsesOutputItem[] }): {
  text: string;
  sources: Source[];
} {
  const { text, sources } = parseResponsesOutput(data);
  return { text, sources };
}

interface LiveCallInput {
  key: string;
  baseURL: string;
  model: string;
  systemPrompt: string;
  thinking: ThinkingLevel;
  messages: ApiMessage[];
}

/** Grounded call via the Responses API (the only wire with web search). */
async function chatWithResponsesSearch(
  input: LiveCallInput & { withFormat: boolean },
): Promise<AgentReply> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  try {
    const res = await fetch(`${input.baseURL.replace(/\/$/, "")}/responses`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.key}`,
      },
      body: JSON.stringify({
        model: input.model,
        instructions: `${input.systemPrompt}\n\n${RESPONSE_CONTRACT}`,
        input: input.messages,
        tools: [{ type: "web_search" }],
        reasoning: { effort: input.thinking },
        temperature: 0.6,
        ...(input.withFormat ? { text: { format: { type: "json_object" } } } : {}),
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Meta Responses API returned ${res.status}`);
    const data = (await res.json()) as { output?: ResponsesOutputItem[] };
    const { text, sources } = parseResponses(data);
    if (!text.trim()) throw new Error("Meta Responses API returned an empty response");
    return replyFromModelText(text, sources);
  } finally {
    clearTimeout(timer);
  }
}

/** Plain call via the Chat Completions API (no hosted tools on this wire). */
async function chatWithChatCompletions(input: LiveCallInput): Promise<AgentReply> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);

  try {
    const res = await fetch(`${input.baseURL.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.key}`,
      },
      body: JSON.stringify({
        model: input.model,
        messages: [
          { role: "system", content: `${input.systemPrompt}\n\n${RESPONSE_CONTRACT}` },
          ...input.messages,
        ],
        response_format: { type: "json_object" },
        reasoning_effort: input.thinking,
        temperature: 0.6,
      }),
      signal: controller.signal,
    });

    if (!res.ok) throw new Error(`Meta API returned ${res.status}`);
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error("Meta API returned an empty response");
    return replyFromModelText(content, []);
  } finally {
    clearTimeout(timer);
  }
}

export async function chatWithMeta(input: {
  systemPrompt: string;
  messages: ApiMessage[];
  apiKey?: string;
  model?: string;
  /** Reasoning effort for the live model. Default "medium". */
  thinking?: ThinkingLevel;
  /** Default true. When false, live calls skip web search entirely. */
  webSearch?: boolean;
}): Promise<AgentReply> {
  const key = input.apiKey ?? process.env.META_API_KEY;
  const baseURL = process.env.META_API_BASE_URL ?? "https://api.meta.ai/v1";
  const model = resolveChatModel(input.model, process.env.META_MODEL);
  if (!key) throw new Error("META_API_KEY is not configured");

  const liveInput: LiveCallInput = {
    key,
    baseURL,
    model,
    systemPrompt: input.systemPrompt,
    thinking: input.thinking ?? DEFAULT_THINKING_LEVEL,
    messages: input.messages,
  };

  // Web search grounding is Responses-only. Try it first when enabled; if the
  // Responses call fails (unsupported model, bad format, …) retry once without
  // the JSON format, then fall back to a plain Chat Completions call — the
  // chat stays live, just without search.
  if (input.webSearch !== false) {
    try {
      return await chatWithResponsesSearch({ ...liveInput, withFormat: true });
    } catch {
      try {
        return await chatWithResponsesSearch({ ...liveInput, withFormat: false });
      } catch {
        // Fall through to plain Chat Completions below.
      }
    }
  }
  return chatWithChatCompletions(liveInput);
}

/**
 * Grounded web search for the web_search skill: one Responses API call with
 * the web_search tool, returning plain text + cited sources. Unlike
 * chatWithResponsesSearch this does not impose the JSON reply contract —
 * the skill feeds the result back to the model as a tool result.
 */
export async function runWebSearch(input: {
  query: string;
  apiKey: string;
  model?: string;
  thinking?: ThinkingLevel;
  baseURL?: string;
}): Promise<{ text: string; sources: Source[] }> {
  const key = input.apiKey;
  const baseURL = (input.baseURL ?? process.env.META_API_BASE_URL ?? "https://api.meta.ai/v1").replace(
    /\/$/,
    "",
  );
  const model = resolveChatModel(input.model, process.env.META_MODEL);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  try {
    const res = await fetch(`${baseURL}/responses`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        instructions:
          "You are a research assistant. Search the web for the user's query and answer concisely with the key facts, in the same language as the query. Cite nothing you did not find.",
        input: [{ role: "user", content: input.query }],
        tools: [{ type: "web_search" }],
        reasoning: { effort: input.thinking ?? DEFAULT_THINKING_LEVEL },
        temperature: 0.3,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Meta Responses API returned ${res.status}`);
    const data = (await res.json()) as { output?: ResponsesOutputItem[] };
    const { text, sources } = parseResponses(data);
    if (!text.trim()) throw new Error("Web search returned an empty response");
    return { text, sources };
  } finally {
    clearTimeout(timer);
  }
}

interface ToolCall {
  id: string;
  type: string;
  function: { name: string; arguments: string };
}

/**
 * Number newly-seen sources globally (1-based, in first-seen order) and
 * return the numbered entries to show the model, so its inline [n]
 * citations match the final sources list the client renders.
 */
function numberNewSources(
  sources: Source[],
  incoming: Source[] | undefined,
): { n: number; title: string; url: string }[] {
  const numbered: { n: number; title: string; url: string }[] = [];
  for (const s of incoming ?? []) {
    let idx = sources.findIndex((x) => x.url === s.url);
    if (idx === -1) {
      sources.push(s);
      idx = sources.length - 1;
    }
    numbered.push({ n: idx + 1, title: s.title, url: s.url });
  }
  return numbered;
}

type ToolLoopMessage =
  | { role: "user" | "assistant"; content: MessageContent }
  | { role: "assistant"; content: string; tool_calls: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

/**
 * OpenAI-style function-calling loop on the Chat Completions wire.
 * The model may call any skill in `skills` (web search, document creation,
 * …); handlers run server-side, their summaries (never file bytes) are fed
 * back as tool results, and the loop continues until the model answers in
 * plain text (max 5 tool iterations, ~50s overall deadline so a Vercel
 * serverless call does not run away). Files produced along the way are
 * collected and returned with the final reply.
 *
 * Throws on transport/model failure so the caller can fall back to the
 * plain chatWithMeta path (Responses search → chat completions).
 */
export async function chatWithMetaTools(input: {
  systemPrompt: string;
  messages: ApiMessage[];
  apiKey?: string;
  model?: string;
  thinking?: ThinkingLevel;
  skills: SkillDef[];
}): Promise<AgentReply> {
  const key = input.apiKey ?? process.env.META_API_KEY;
  const baseURL = (process.env.META_API_BASE_URL ?? "https://api.meta.ai/v1").replace(/\/$/, "");
  const model = resolveChatModel(input.model, process.env.META_MODEL);
  const thinking = input.thinking ?? DEFAULT_THINKING_LEVEL;
  if (!key) throw new Error("META_API_KEY is not configured");
  if (input.skills.length === 0) throw new Error("No skills registered");

  const tools = input.skills.map((s) => ({
    type: "function",
    function: { name: s.id, description: s.description, parameters: s.parameters },
  }));

  const deadline = Date.now() + 50000;
  const history: ToolLoopMessage[] = [...input.messages];
  const files: ProducedFile[] = [];
  const sources: Source[] = [];

  for (let iteration = 0; iteration < 5; iteration++) {
    if (Date.now() > deadline) break;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    let data: { choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[] };
    try {
      const res = await fetch(`${baseURL}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "system", content: input.systemPrompt }, ...history],
          tools,
          tool_choice: "auto",
          reasoning_effort: thinking,
          temperature: 0.6,
        }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Meta API returned ${res.status}`);
      data = (await res.json()) as typeof data;
    } finally {
      clearTimeout(timer);
    }

    const message = data.choices?.[0]?.message;
    if (!message) throw new Error("Meta API returned an empty response");
    const toolCalls = message.tool_calls ?? [];
    if (toolCalls.length === 0) {
      const reply = replyFromModelText(message.content ?? "", sources);
      return { ...reply, ...(files.length > 0 ? { files } : {}) };
    }

    history.push({
      role: "assistant",
      content: message.content ?? "",
      tool_calls: toolCalls,
    });

    for (const call of toolCalls) {
      const skill = input.skills.find((s) => s.id === call.function?.name);
      if (!skill) {
        history.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({ ok: false, error: `Unknown skill: ${call.function?.name}` }),
        });
        continue;
      }
      let args: Record<string, unknown>;
      try {
        args = JSON.parse(call.function.arguments ?? "{}") as Record<string, unknown>;
      } catch {
        history.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({ ok: false, error: "Skill arguments were not valid JSON." }),
        });
        continue;
      }
      try {
        const result = await skill.handler(args, { apiKey: key, model, thinking, baseURL });
        if (result.files) files.push(...result.files);
        const numbered = numberNewSources(sources, result.sources);
        history.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({
            ok: true,
            summary: result.text,
            ...(numbered.length > 0 ? { sources: numbered } : {}),
            files: (result.files ?? []).map((f) => ({ name: f.name, mime: f.mime, size: f.size })),
          }),
        });
      } catch (err) {
        history.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({
            ok: false,
            error: err instanceof Error ? err.message : "Skill failed.",
          }),
        });
      }
    }
  }

  // The model kept calling tools without a final answer: close with a plain
  // summary of what was produced instead of failing the whole turn.
  const produced = files.map((f) => f.name).join(", ");
  return {
    text:
      files.length > 0
        ? `Done — created: ${produced}.`
        : "I worked on your request but could not finish a final answer. Please try again.",
    sources,
    ...(files.length > 0 ? { files } : {}),
  };
}

type ResponsesInputItem =
  | { role: "user" | "assistant"; content: MessageContent }
  | { type: "function_call"; call_id: string; name: string; arguments: string }
  | { type: "function_call_output"; call_id: string; output: string }
  | { type: "message"; role: "assistant"; content: { type: "output_text"; text: string }[] }
  | Record<string, unknown>;

/**
 * Function-calling loop on the Responses API — the wire live requests
 * actually use when web search is on. This is the fallback when the Chat
 * Completions tool loop fails (e.g. the endpoint rejects `tools`): the
 * model gets the same skills here, plus the hosted web_search tool, so a
 * file-creation request still produces a file instead of silently degrading
 * to a tool-less answer with manual instructions.
 *
 * The web_search *function* skill is intentionally left out of this wire's
 * function tools: the hosted web_search tool covers search here, and two
 * search tools would only confuse the model.
 *
 * Throws on transport/model failure so the caller can fall back to the
 * plain chatWithMeta path.
 */
export async function chatWithResponsesTools(input: {
  systemPrompt: string;
  messages: ApiMessage[];
  apiKey?: string;
  model?: string;
  thinking?: ThinkingLevel;
  skills: SkillDef[];
  /** Default true — include the hosted web_search tool. */
  webSearch?: boolean;
}): Promise<AgentReply> {
  const key = input.apiKey ?? process.env.META_API_KEY;
  const baseURL = (process.env.META_API_BASE_URL ?? "https://api.meta.ai/v1").replace(/\/$/, "");
  const model = resolveChatModel(input.model, process.env.META_MODEL);
  const thinking = input.thinking ?? DEFAULT_THINKING_LEVEL;
  if (!key) throw new Error("META_API_KEY is not configured");
  const functionSkills = input.skills.filter((s) => s.id !== "web_search");
  if (functionSkills.length === 0) throw new Error("No skills registered");

  const tools: Record<string, unknown>[] = [
    ...(input.webSearch !== false ? [{ type: "web_search" }] : []),
    ...functionSkills.map((s) => ({
      type: "function",
      name: s.id,
      description: s.description,
      parameters: s.parameters,
    })),
  ];

  const deadline = Date.now() + 50000;
  const history: ResponsesInputItem[] = [...input.messages];
  const files: ProducedFile[] = [];
  const sources: Source[] = [];

  for (let iteration = 0; iteration < 5; iteration++) {
    if (Date.now() > deadline) break;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    let data: { output?: ResponsesOutputItem[] };
    try {
      const res = await fetch(`${baseURL}/responses`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model,
          instructions: input.systemPrompt,
          input: history,
          tools,
          reasoning: { effort: thinking },
          temperature: 0.6,
        }),
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`Meta Responses API returned ${res.status}`);
      data = (await res.json()) as typeof data;
    } finally {
      clearTimeout(timer);
    }

    const { text, sources: found, functionCalls } = parseResponsesOutput(data);
    for (const s of found) {
      if (!sources.some((x) => x.url === s.url)) sources.push(s);
    }
    if (functionCalls.length === 0) {
      if (!text.trim()) throw new Error("Meta Responses API returned an empty response");
      const reply = replyFromModelText(text, sources);
      return { ...reply, ...(files.length > 0 ? { files } : {}) };
    }

    // Echo the model's output items back so the next turn sees its own calls.
    for (const item of data.output ?? []) {
      history.push(item as unknown as ResponsesInputItem);
    }

    for (const call of functionCalls) {
      const skill = functionSkills.find((s) => s.id === call.name);
      if (!skill) {
        history.push({
          type: "function_call_output",
          call_id: call.call_id,
          output: JSON.stringify({ ok: false, error: `Unknown skill: ${call.name}` }),
        });
        continue;
      }
      let args: Record<string, unknown>;
      try {
        args = JSON.parse(call.arguments ?? "{}") as Record<string, unknown>;
      } catch {
        history.push({
          type: "function_call_output",
          call_id: call.call_id,
          output: JSON.stringify({ ok: false, error: "Skill arguments were not valid JSON." }),
        });
        continue;
      }
      try {
        const result = await skill.handler(args, { apiKey: key, model, thinking, baseURL });
        if (result.files) files.push(...result.files);
        const numbered = numberNewSources(sources, result.sources);
        history.push({
          type: "function_call_output",
          call_id: call.call_id,
          output: JSON.stringify({
            ok: true,
            summary: result.text,
            ...(numbered.length > 0 ? { sources: numbered } : {}),
            files: (result.files ?? []).map((f) => ({ name: f.name, mime: f.mime, size: f.size })),
          }),
        });
      } catch (err) {
        history.push({
          type: "function_call_output",
          call_id: call.call_id,
          output: JSON.stringify({
            ok: false,
            error: err instanceof Error ? err.message : "Skill failed.",
          }),
        });
      }
    }
  }

  const produced = files.map((f) => f.name).join(", ");
  return {
    text:
      files.length > 0
        ? `Done — created: ${produced}.`
        : "I worked on your request but could not finish a final answer. Please try again.",
    sources,
    ...(files.length > 0 ? { files } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* Streaming (v9)                                                      */
/*                                                                     */
/* The model answers under the JSON reply contract, so the streamed    */
/* bytes are raw JSON — the client must never see `{"text": "...`.     */
/* These helpers decode just the "text" field as it grows and emit    */
/* plain-text deltas; the final "done" event carries the full         */
/* structured reply (draft, sources, files). Tool calls still work   */
/* over streaming: tool_call deltas are accumulated, the skill runs,  */
/* and the loop continues.                                            */
/* ------------------------------------------------------------------ */

export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "tool"; name: string; phase: "start" | "done" }
  | { type: "done"; reply: AgentReply }
  | { type: "error"; message: string };

/** Async generator over the `data:` payloads of an SSE response body. */
async function* readSse(
  res: Response,
): AsyncGenerator<Record<string, unknown>> {
  if (!res.body) throw new Error("Streaming response has no body");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const rawEvent = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        for (const line of rawEvent.split("\n")) {
          const t = line.trim();
          if (!t.startsWith("data:")) continue;
          const payload = t.slice(5).trim();
          if (payload === "[DONE]") return;
          try {
            yield JSON.parse(payload) as Record<string, unknown>;
          } catch {
            // Ignore a malformed chunk — the next one still parses.
          }
        }
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore.
    }
  }
}

/**
 * Decode a possibly-incomplete JSON string value — the raw content after
 * the opening quote of the "text" field. Returns null when nothing decodes
 * yet (e.g. the chunk ends mid-escape).
 */
function decodeJsonStringFragment(raw: string): string | null {
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === '"') {
      try {
        return JSON.parse(`"${raw.slice(0, i)}"`);
      } catch {
        return null;
      }
    }
    i += 1;
  }
  // No closing quote yet — the tail may end in a partial escape (\u12).
  for (let trim = 0; trim <= 6; trim++) {
    const cand = trim === 0 ? raw : raw.slice(0, -trim);
    try {
      return JSON.parse(`"${cand}"`);
    } catch {
      // Try a shorter tail.
    }
  }
  return null;
}

/**
 * Extract the visible reply text from a partially streamed model response.
 * JSON-contract replies expose only the "text" field while streaming;
 * prose replies pass through as-is.
 */
function extractStreamingText(accumulated: string): string {
  const trimmed = accumulated.trimStart();
  if (!trimmed.startsWith("{")) return accumulated;
  const m = /"text"\s*:\s*"/.exec(accumulated);
  if (!m || m.index === undefined) return "";
  const decoded = decodeJsonStringFragment(accumulated.slice(m.index + m[0].length));
  return decoded ?? "";
}

interface StreamedChatCompletion {
  content: string;
  toolCalls: { id: string; name: string; arguments: string }[];
}

/**
 * One streamed Chat Completions call. `onExtracted` receives the current
 * visible text of this call (growing) after every chunk; the caller turns
 * that into deltas. Tool-call deltas accumulate by index.
 */
async function streamChatCompletionOnce(opts: {
  baseURL: string;
  key: string;
  model: string;
  systemPrompt: string;
  messages: unknown[];
  tools?: unknown[];
  thinking: ThinkingLevel;
  signal?: AbortSignal;
  onExtracted: (visibleText: string) => void;
}): Promise<StreamedChatCompletion> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  if (opts.signal) {
    if (opts.signal.aborted) controller.abort();
    else opts.signal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  try {
    const res = await fetch(`${opts.baseURL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.key}`,
      },
      body: JSON.stringify({
        model: opts.model,
        messages: [{ role: "system", content: opts.systemPrompt }, ...opts.messages],
        ...(opts.tools ? { tools: opts.tools, tool_choice: "auto" } : {}),
        response_format: { type: "json_object" },
        reasoning_effort: opts.thinking,
        temperature: 0.6,
        stream: true,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Meta API returned ${res.status}`);

    let content = "";
    const calls = new Map<number, { id: string; name: string; args: string }>();
    for await (const chunk of readSse(res)) {
      const choice = (
        chunk as {
          choices?: {
            delta?: {
              content?: string;
              tool_calls?: {
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }[];
            };
          }[];
        }
      ).choices?.[0];
      const delta = choice?.delta;
      if (typeof delta?.content === "string" && delta.content !== "") {
        content += delta.content;
        opts.onExtracted(extractStreamingText(content));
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
    return {
      content,
      toolCalls: [...calls.values()]
        .filter((c) => c.name !== "")
        .map((c) => ({ id: c.id, name: c.name, arguments: c.args })),
    };
  } finally {
    clearTimeout(timer);
  }
}

interface StreamedResponsesCall {
  text: string;
  sources: Source[];
  functionCalls: ResponsesFunctionCall[];
  outputItems: ResponsesOutputItem[];
}

/**
 * One streamed Responses API call. Handles output_text deltas, url_citation
 * annotations (added live and on the finished message item), and function
 * call arguments arriving in pieces.
 */
async function streamResponsesOnce(opts: {
  baseURL: string;
  key: string;
  model: string;
  systemPrompt: string;
  input: unknown[];
  tools: Record<string, unknown>[];
  thinking: ThinkingLevel;
  signal?: AbortSignal;
  onExtracted: (visibleText: string) => void;
}): Promise<StreamedResponsesCall> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  if (opts.signal) {
    if (opts.signal.aborted) controller.abort();
    else opts.signal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  try {
    const res = await fetch(`${opts.baseURL}/responses`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.key}`,
      },
      body: JSON.stringify({
        model: opts.model,
        instructions: `${opts.systemPrompt}\n\n${RESPONSE_CONTRACT}`,
        input: opts.input,
        tools: opts.tools,
        reasoning: { effort: opts.thinking },
        temperature: 0.6,
        stream: true,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Meta Responses API returned ${res.status}`);

    let text = "";
    const sources: Source[] = [];
    const seen = new Set<string>();
    const calls = new Map<string, ResponsesFunctionCall>();
    const outputItems: ResponsesOutputItem[] = [];
    let failed = false;

    function addSource(url: string | undefined, title: string | undefined) {
      if (typeof url !== "string" || url.trim() === "") return;
      const u = url.trim();
      if (seen.has(u)) return;
      seen.add(u);
      sources.push({
        title: typeof title === "string" && title.trim() !== "" ? title.trim() : u,
        url: u,
      });
    }

    for await (const event of readSse(res)) {
      const type = event.type as string | undefined;
      if (type === "response.output_text.delta") {
        const delta = event.delta as string | undefined;
        if (typeof delta === "string" && delta !== "") {
          text += delta;
          opts.onExtracted(extractStreamingText(text));
        }
      } else if (type === "response.output_text.annotation.added") {
        const ann = event.annotation as { type?: string; url?: string; title?: string } | undefined;
        if (ann?.type === "url_citation") addSource(ann.url, ann.title);
      } else if (type === "response.output_item.added") {
        const item = event.item as ResponsesOutputItem & {
          call_id?: string;
          name?: string;
        };
        if (item?.type === "function_call" && typeof item.call_id === "string") {
          calls.set(item.call_id, {
            call_id: item.call_id,
            name: typeof item.name === "string" ? item.name : "",
            arguments: "",
          });
        }
      } else if (type === "response.function_call_arguments.delta") {
        const itemId = event.item_id as string | undefined;
        const delta = event.delta as string | undefined;
        if (itemId && typeof delta === "string") {
          const cur = calls.get(itemId) ?? { call_id: itemId, name: "", arguments: "" };
          cur.arguments += delta;
          calls.set(itemId, cur);
        }
      } else if (type === "response.function_call_arguments.done") {
        const itemId = event.item_id as string | undefined;
        const args = event.arguments as string | undefined;
        if (itemId && typeof args === "string") {
          const cur = calls.get(itemId) ?? { call_id: itemId, name: "", arguments: "" };
          cur.arguments = args;
          calls.set(itemId, cur);
        }
      } else if (type === "response.output_item.done") {
        const item = event.item as ResponsesOutputItem & {
          call_id?: string;
          name?: string;
          arguments?: string;
        };
        if (item) {
          outputItems.push(item);
          if (item.type === "message" && Array.isArray(item.content)) {
            for (const block of item.content) {
              for (const ann of block.annotations ?? []) {
                if (ann.type === "url_citation") addSource(ann.url, ann.title);
              }
            }
          }
          if (
            item.type === "function_call" &&
            typeof item.call_id === "string" &&
            typeof item.name === "string"
          ) {
            const cur = calls.get(item.call_id) ?? {
              call_id: item.call_id,
              name: item.name,
              arguments: "",
            };
            cur.name = item.name;
            if (typeof item.arguments === "string" && item.arguments !== "") {
              cur.arguments = item.arguments;
            }
            calls.set(item.call_id, cur);
          }
        }
      } else if (type === "response.completed") {
        const response = event.response as { output?: ResponsesOutputItem[] } | undefined;
        if (response?.output) {
          const parsed = parseResponsesOutput(response);
          for (const s of parsed.sources) addSource(s.url, s.title);
        }
      } else if (type === "response.failed" || type === "response.incomplete") {
        failed = true;
      }
    }
    if (failed) throw new Error("Meta Responses API stream failed");
    if (!text.trim() && calls.size === 0) {
      throw new Error("Meta Responses API returned an empty response");
    }
    return {
      text,
      sources: sources.slice(0, 10),
      functionCalls: [...calls.values()].filter((c) => c.name !== ""),
      outputItems,
    };
  } finally {
    clearTimeout(timer);
  }
}

interface StreamLoopInput {
  systemPrompt: string;
  messages: ApiMessage[];
  apiKey?: string;
  model?: string;
  thinking?: ThinkingLevel;
  skills: SkillDef[];
  signal?: AbortSignal;
  onEvent: (event: StreamEvent) => void;
}

function streamLoopBase(input: StreamLoopInput) {
  const key = input.apiKey ?? process.env.META_API_KEY;
  const baseURL = (process.env.META_API_BASE_URL ?? "https://api.meta.ai/v1").replace(/\/$/, "");
  const model = resolveChatModel(input.model, process.env.META_MODEL);
  const thinking = input.thinking ?? DEFAULT_THINKING_LEVEL;
  if (!key) throw new Error("META_API_KEY is not configured");
  return { key, baseURL, model, thinking };
}

/**
 * Run one skill call inside a streaming loop: emit tool start/done events
 * (the client shows the file-creation animation for create_* skills),
 * collect produced files and globally-numbered sources, and return the
 * tool-result payload to feed back to the model.
 */
async function runSkillForStream(
  skill: SkillDef,
  argsText: string,
  ctx: { apiKey: string; model: string; thinking: ThinkingLevel; baseURL: string },
  sources: Source[],
  files: ProducedFile[],
  onEvent: (event: StreamEvent) => void,
): Promise<string> {
  onEvent({ type: "tool", name: skill.id, phase: "start" });
  try {
    let args: Record<string, unknown>;
    try {
      args = JSON.parse(argsText || "{}") as Record<string, unknown>;
    } catch {
      return JSON.stringify({ ok: false, error: "Skill arguments were not valid JSON." });
    }
    const result = await skill.handler(args, ctx);
    if (result.files) files.push(...result.files);
    const numbered = numberNewSources(sources, result.sources);
    return JSON.stringify({
      ok: true,
      summary: result.text,
      ...(numbered.length > 0 ? { sources: numbered } : {}),
      files: (result.files ?? []).map((f) => ({ name: f.name, mime: f.mime, size: f.size })),
    });
  } catch (err) {
    return JSON.stringify({
      ok: false,
      error: err instanceof Error ? err.message : "Skill failed.",
    });
  } finally {
    onEvent({ type: "tool", name: skill.id, phase: "done" });
  }
}

/**
 * Streaming function-calling loop on the Chat Completions wire — the
 * primary streaming tier. Throws before emitting anything if the wire
 * rejects the call, so the caller can try the next tier.
 */
export async function chatWithMetaToolsStream(input: StreamLoopInput): Promise<void> {
  const { key, baseURL, model, thinking } = streamLoopBase(input);
  if (input.skills.length === 0) throw new Error("No skills registered");

  const tools = input.skills.map((s) => ({
    type: "function",
    function: { name: s.id, description: s.description, parameters: s.parameters },
  }));

  const deadline = Date.now() + 55000;
  const history: ToolLoopMessage[] = [...input.messages];
  const files: ProducedFile[] = [];
  const sources: Source[] = [];
  let visible = "";

  for (let iteration = 0; iteration < 5; iteration++) {
    if (Date.now() > deadline) break;
    let lastExtracted = "";
    const { content, toolCalls } = await streamChatCompletionOnce({
      baseURL,
      key,
      model,
      systemPrompt: input.systemPrompt,
      messages: history,
      tools,
      thinking,
      signal: input.signal,
      onExtracted: (extracted) => {
        if (extracted.length > lastExtracted.length) {
          input.onEvent({ type: "delta", text: extracted.slice(lastExtracted.length) });
          lastExtracted = extracted;
        }
      },
    });
    visible += lastExtracted;

    if (toolCalls.length === 0) {
      if (!content.trim() && visible.trim() === "") {
        throw new Error("Meta API returned an empty response");
      }
      const reply = replyFromModelText(content, sources);
      input.onEvent({
        type: "done",
        reply: { ...reply, ...(files.length > 0 ? { files } : {}) },
      });
      return;
    }

    history.push({
      role: "assistant",
      content,
      tool_calls: toolCalls.map((c) => ({
        id: c.id,
        type: "function",
        function: { name: c.name, arguments: c.arguments },
      })),
    });

    for (const call of toolCalls) {
      const skill = input.skills.find((s) => s.id === call.name);
      if (!skill) {
        history.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({ ok: false, error: `Unknown skill: ${call.name}` }),
        });
        continue;
      }
      const output = await runSkillForStream(
        skill,
        call.arguments,
        { apiKey: key, model, thinking, baseURL },
        sources,
        files,
        input.onEvent,
      );
      history.push({ role: "tool", tool_call_id: call.id, content: output });
    }
  }

  const produced = files.map((f) => f.name).join(", ");
  input.onEvent({
    type: "done",
    reply: {
      text:
        files.length > 0
          ? `Done — created: ${produced}.`
          : "I worked on your request but could not finish a final answer. Please try again.",
      sources,
      ...(files.length > 0 ? { files } : {}),
    },
  });
}

/**
 * Streaming function-calling loop on the Responses API — the tier live
 * requests use when web search is on. Same skills plus the hosted
 * web_search tool; the web_search *function* skill stays out of this wire.
 */
export async function chatWithResponsesToolsStream(
  input: StreamLoopInput & { webSearch?: boolean },
): Promise<void> {
  const { key, baseURL, model, thinking } = streamLoopBase(input);
  const functionSkills = input.skills.filter((s) => s.id !== "web_search");
  if (functionSkills.length === 0) throw new Error("No skills registered");

  const tools: Record<string, unknown>[] = [
    ...(input.webSearch !== false ? [{ type: "web_search" }] : []),
    ...functionSkills.map((s) => ({
      type: "function",
      name: s.id,
      description: s.description,
      parameters: s.parameters,
    })),
  ];

  const deadline = Date.now() + 55000;
  const history: ResponsesInputItem[] = [...input.messages];
  const files: ProducedFile[] = [];
  const sources: Source[] = [];
  let visible = "";

  for (let iteration = 0; iteration < 5; iteration++) {
    if (Date.now() > deadline) break;
    let lastExtracted = "";
    const { text, sources: found, functionCalls, outputItems } = await streamResponsesOnce({
      baseURL,
      key,
      model,
      systemPrompt: input.systemPrompt,
      input: history,
      tools,
      thinking,
      signal: input.signal,
      onExtracted: (extracted) => {
        if (extracted.length > lastExtracted.length) {
          input.onEvent({ type: "delta", text: extracted.slice(lastExtracted.length) });
          lastExtracted = extracted;
        }
      },
    });
    visible += lastExtracted;
    for (const s of found) {
      if (!sources.some((x) => x.url === s.url)) sources.push(s);
    }

    if (functionCalls.length === 0) {
      if (!text.trim() && visible.trim() === "") {
        throw new Error("Meta Responses API returned an empty response");
      }
      const reply = replyFromModelText(text, sources);
      input.onEvent({
        type: "done",
        reply: { ...reply, ...(files.length > 0 ? { files } : {}) },
      });
      return;
    }

    for (const item of outputItems) {
      history.push(item as unknown as ResponsesInputItem);
    }

    for (const call of functionCalls) {
      const skill = functionSkills.find((s) => s.id === call.name);
      if (!skill) {
        history.push({
          type: "function_call_output",
          call_id: call.call_id,
          output: JSON.stringify({ ok: false, error: `Unknown skill: ${call.name}` }),
        });
        continue;
      }
      const output = await runSkillForStream(
        skill,
        call.arguments,
        { apiKey: key, model, thinking, baseURL },
        sources,
        files,
        input.onEvent,
      );
      history.push({ type: "function_call_output", call_id: call.call_id, output });
    }
  }

  const produced = files.map((f) => f.name).join(", ");
  input.onEvent({
    type: "done",
    reply: {
      text:
        files.length > 0
          ? `Done — created: ${produced}.`
          : "I worked on your request but could not finish a final answer. Please try again.",
      sources,
      ...(files.length > 0 ? { files } : {}),
    },
  });
}

/**
 * Streaming plain chat (no tools) — the last-resort streaming tier, used
 * only when both tool wires fail.
 */
export async function chatWithMetaStream(
  input: Omit<StreamLoopInput, "skills">,
): Promise<void> {
  const { key, baseURL, model, thinking } = streamLoopBase({ ...input, skills: [] });
  let lastExtracted = "";
  const { content } = await streamChatCompletionOnce({
    baseURL,
    key,
    model,
    systemPrompt: input.systemPrompt,
    messages: input.messages,
    thinking,
    signal: input.signal,
    onExtracted: (extracted) => {
      if (extracted.length > lastExtracted.length) {
        input.onEvent({ type: "delta", text: extracted.slice(lastExtracted.length) });
        lastExtracted = extracted;
      }
    },
  });
  if (!content.trim() && lastExtracted.trim() === "") {
    throw new Error("Meta API returned an empty response");
  }
  const reply = replyFromModelText(content, []);
  input.onEvent({ type: "done", reply });
}

/**
 * List the models available to a key via GET /models.
 * Returns the sorted, de-duplicated CHAT model ids (image/video/voice
 * models are used by tools, not picked as the chat model).
 * Throws an Error with a `status` property (the Meta HTTP status) on failure.
 * The key is never logged.
 */
export async function listModels(apiKey: string): Promise<string[]> {
  const baseURL = process.env.META_API_BASE_URL ?? "https://api.meta.ai/v1";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(`${baseURL.replace(/\/$/, "")}/models`, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      const error = new Error(`Meta API returned ${res.status}`) as Error & {
        status?: number;
      };
      error.status = res.status;
      throw error;
    }
    const data = (await res.json()) as { data?: { id?: string }[] };
    const ids = (data.data ?? [])
      .map((d) => d?.id)
      .filter((id): id is string => typeof id === "string" && isChatModel(id));
    return [...new Set(ids)].sort();
  } finally {
    clearTimeout(timer);
  }
}
