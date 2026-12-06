import { DEFAULT_THINKING_LEVEL, type ThinkingLevel } from "../agents";
import type { ProducedFile, SkillDef } from "../skills/types";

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
- Keep text factual. Never invent numbers, names, dates, links or sources.`;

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
  messages: { role: "user" | "assistant"; content: string }[];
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
        reasoning: { effort: input.thinking },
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
  messages: { role: "user" | "assistant"; content: string }[];
  apiKey?: string;
  model?: string;
  /** Reasoning effort for the live model. Default "medium". */
  thinking?: ThinkingLevel;
  /** Default true. When false, live calls skip web search entirely. */
  webSearch?: boolean;
}): Promise<AgentReply> {
  const key = input.apiKey ?? process.env.META_API_KEY;
  const baseURL = process.env.META_API_BASE_URL ?? "https://api.meta.ai/v1";
  const model = input.model ?? process.env.META_MODEL ?? "muse-ember";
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
  const model = input.model ?? process.env.META_MODEL ?? "muse-ember";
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

type ToolLoopMessage =
  | { role: "user" | "assistant"; content: string }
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
  messages: { role: "user" | "assistant"; content: string }[];
  apiKey?: string;
  model?: string;
  thinking?: ThinkingLevel;
  skills: SkillDef[];
}): Promise<AgentReply> {
  const key = input.apiKey ?? process.env.META_API_KEY;
  const baseURL = (process.env.META_API_BASE_URL ?? "https://api.meta.ai/v1").replace(/\/$/, "");
  const model = input.model ?? process.env.META_MODEL ?? "muse-ember";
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
          reasoning: { effort: thinking },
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
        if (result.sources) {
          for (const s of result.sources) {
            if (!sources.some((x) => x.url === s.url)) sources.push(s);
          }
        }
        history.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify({
            ok: true,
            summary: result.text,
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
  | { role: "user" | "assistant"; content: string }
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
  messages: { role: "user" | "assistant"; content: string }[];
  apiKey?: string;
  model?: string;
  thinking?: ThinkingLevel;
  skills: SkillDef[];
  /** Default true — include the hosted web_search tool. */
  webSearch?: boolean;
}): Promise<AgentReply> {
  const key = input.apiKey ?? process.env.META_API_KEY;
  const baseURL = (process.env.META_API_BASE_URL ?? "https://api.meta.ai/v1").replace(/\/$/, "");
  const model = input.model ?? process.env.META_MODEL ?? "muse-ember";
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
        if (result.sources) {
          for (const s of result.sources) {
            if (!sources.some((x) => x.url === s.url)) sources.push(s);
          }
        }
        history.push({
          type: "function_call_output",
          call_id: call.call_id,
          output: JSON.stringify({
            ok: true,
            summary: result.text,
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

/**
 * List the models available to a key via GET /models.
 * Returns the sorted, de-duplicated model ids.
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
      .filter((id): id is string => typeof id === "string" && id.trim() !== "");
    return [...new Set(ids)].sort();
  } finally {
    clearTimeout(timer);
  }
}
