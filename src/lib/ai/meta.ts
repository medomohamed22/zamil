/**
 * Meta Model API client (OpenAI-compatible).
 * Base URL from META_API_BASE_URL (default https://api.meta.ai/v1),
 * model from META_MODEL (default muse-ember), key ONLY from
 * META_API_KEY — never hardcoded, never logged.
 */
export interface AgentReply {
  text: string;
  checklist?: { label: string; status: "completed" | "in-progress" | "pending" }[];
  draft?: { subject: string; body: string };
}

const RESPONSE_CONTRACT = `Respond with ONLY a valid JSON object, no prose, no markdown fences.
Schema:
{
  "text": string (one short intro line for the user),
  "checklist": [{"label": string, "status": "completed" | "in-progress" | "pending"}] (optional, 3-5 steps for task-like requests),
  "draft": {"subject": string, "body": string} (only when the user asked for a draft, email or reply)
}
Rules:
- If the user asked for a draft/email/reply, include "draft" and skip "checklist".
- Otherwise include a "checklist" with 3-5 steps when the request is a task; plain "text" only for simple questions.
- Keep text short and factual. Never invent numbers, names or dates.`;

function stripFences(text: string): string {
  const t = text.trim();
  if (t.startsWith("```")) {
    return t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  }
  return t;
}

export async function chatWithMeta(input: {
  systemPrompt: string;
  messages: { role: "user" | "assistant"; content: string }[];
}): Promise<AgentReply> {
  const key = process.env.META_API_KEY;
  const baseURL = process.env.META_API_BASE_URL ?? "https://api.meta.ai/v1";
  const model = process.env.META_MODEL ?? "muse-ember";
  if (!key) throw new Error("META_API_KEY is not configured");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);

  try {
    const res = await fetch(`${baseURL.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: `${input.systemPrompt}\n\n${RESPONSE_CONTRACT}` },
          ...input.messages,
        ],
        response_format: { type: "json_object" },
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

    try {
      const parsed = JSON.parse(stripFences(content)) as AgentReply;
      if (typeof parsed.text !== "string" || parsed.text.trim() === "") {
        throw new Error("Model returned no text");
      }
      return parsed;
    } catch {
      // Model answered in prose despite the contract — keep it as plain text.
      return { text: content.trim() };
    }
  } finally {
    clearTimeout(timer);
  }
}
