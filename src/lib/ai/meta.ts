import { DEFAULT_THINKING_LEVEL, type ThinkingLevel } from "../agents";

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
  checklist?: { label: string; status: "completed" | "in-progress" | "pending" }[];
  draft?: { subject: string; body: string };
  sources?: Source[];
}

const RESPONSE_CONTRACT = `Respond with ONLY a valid JSON object, no prose, no markdown fences.
Schema:
{
  "text": string (the full answer to the user),
  "checklist": [{"label": string, "status": "completed" | "in-progress" | "pending"}] (optional, 3-5 steps for task-like requests),
  "draft": {"subject": string, "body": string} (only when the user asked for a draft, email or reply)
}
Rules:
- Always reply in the same language as the user's most recent message: Arabic in → Arabic out, English in → English out, any other language in → that language out.
- Structure "text" clearly: a short intro line, then short headings (## Heading) and bullet points (- item) or a numbered list (1. item) wherever they make the answer easier to follow. Use **bold** for key terms. Concise but complete — no filler, no repetition.
- If the user asked for a draft/email/reply, include "draft" and skip "checklist".
- Otherwise include a "checklist" with 3-5 steps when the request is a task; plain "text" only for simple questions.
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
  let text = "";
  const sources: Source[] = [];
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
    }
  }
  return { text, sources: sources.slice(0, 10) };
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
