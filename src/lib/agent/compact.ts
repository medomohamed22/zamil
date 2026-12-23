/**
 * Conversation compaction: when old messages no longer fit the token
 * budget, summarise them ONCE with a cheap call; the client keeps the
 * summary and sends it instead of those messages from then on.
 */

import type { MetaAuth } from "@/lib/meta/client";
import { aiChat, billed, usageMicros } from "@/lib/ai/chat";
import { turnsAsText } from "./context";
import type { ChatTurn, ToolContext } from "./types";

export async function summarizeTurns(
  auth: MetaAuth,
  model: string,
  previous: string | null,
  dropped: ChatTurn[],
  signal?: AbortSignal,
  spend?: ToolContext["spend"],
): Promise<string> {
  const r = await aiChat(auth, {
    model,
    reasoningEffort: "minimal",
    maxTokens: 700,
    promptCacheKey: "zamil-summary-v1",
    signal,
    messages: [
      {
        role: "system",
        content:
          "Summarise the earlier part of a chat for the assistant's own future reference. Keep: the user's goals, decisions, facts and numbers, " +
          "preferences, open tasks, and ids of images/files mentioned (img_…, upload_…). Max 180 words, bullet points, in the chat's main language. No preamble.",
      },
      {
        role: "user",
        content: `${previous ? `Existing summary:\n${previous}\n\n` : ""}Messages to add:\n${turnsAsText(dropped)}`,
      },
    ],
  });
  spend?.(`summary:${model}`, usageMicros(r.model ?? model, r.usage), 1, billed(r.model ?? model, r.usage));
  return r.content.trim();
}

export function summaryTurns(summary: string): ChatTurn[] {
  return [
    { role: "user", content: `[Summary of the earlier part of this chat]\n${summary}` },
    { role: "assistant", content: "Noted — I have the earlier context." },
  ];
}
