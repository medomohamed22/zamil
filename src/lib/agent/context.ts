/**
 * Context window management: keep the newest turns that fit a token budget
 * instead of a fixed message count. Token counts are estimates (no
 * tokenizer for Muse is published): ~3 chars per token for mixed
 * Arabic/English text, and a flat cost per image.
 */

import { isBeta } from "@/lib/edition";
import type { ChatTurn, MessageContent } from "./types";

export const IMAGE_TOKENS = 1_000;

export function estimateTextTokens(text: string): number {
  if (!isBeta()) return Math.ceil(text.length / 3);
  // Measured on real chats: arabic takes about three tokens for four letters, the rest about one for three and a half.
  const ar = text.length - text.replace(/[\u0600-\u06ff]/g, "").length;
  return Math.ceil(ar * 0.77 + (text.length - ar) / 3.5);
}

export function estimateContentTokens(content: MessageContent): number {
  if (typeof content === "string") return estimateTextTokens(content) + 4;
  let total = 4;
  for (const p of content) {
    // A file is counted lightly: it must never push the conversation around it out.
    total += p.type === "text" ? estimateTextTokens(p.text) : IMAGE_TOKENS;
  }
  return total;
}

/** Replace image parts with a short text marker (for older turns). */
function withoutImages(content: MessageContent): MessageContent {
  if (typeof content === "string") return content;
  const text = content
    .map((p) => (p.type === "text" ? p.text : p.type === "document" ? p.text || `[the file ${p.name} was attached here earlier]` : "[an image was attached here earlier]"))
    .join("\n");
  return text;
}

export interface FitOptions {
  /** Token budget for the history (system prompt and tools excluded). */
  budget: number;
  /** Keep real image parts only on this many most recent user turns. */
  keepImagesForLastUserTurns?: number;
}

/**
 * Return the newest turns that fit the budget. The last user turn is always
 * kept (trimmed if it alone is too large). The result starts with a user
 * turn so the model never sees an orphan assistant reply first.
 */
export function fitToBudget(turns: ChatTurn[], opts: FitOptions): ChatTurn[] {
  const keepImages = opts.keepImagesForLastUserTurns ?? 2;
  let userSeen = 0;
  const prepared: ChatTurn[] = [];
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.role === "user") userSeen += 1;
    const content = t.role === "user" && userSeen > keepImages ? withoutImages(t.content) : t.content;
    prepared.unshift({ role: t.role, content });
  }

  const out: ChatTurn[] = [];
  let used = 0;
  for (let i = prepared.length - 1; i >= 0; i--) {
    const cost = estimateContentTokens(prepared[i].content);
    if (out.length > 0 && used + cost > opts.budget) break;
    out.unshift(prepared[i]);
    used += cost;
  }
  while (out.length > 1 && out[0].role !== "user") out.shift();
  return out;
}

/** Trim a tool result before it goes back to the model. */
export function truncateForModel(text: string, maxChars = 8_000): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n…[truncated ${text.length - maxChars} characters]`;
}

/** Plain text of turns for summarising (images become a marker). */
export function turnsAsText(turns: ChatTurn[], maxChars = 24_000): string {
  const lines = turns.map((t) => {
    const body =
      typeof t.content === "string"
        ? t.content
        : t.content.map((p) => (p.type === "text" ? p.text : p.type === "image_url" ? "[image]" : `[file ${p.name}]`)).join("\n");
    return `${t.role === "user" ? "User" : "Assistant"}: ${body.replace(/<document[\s\S]*?<\/document>/g, "[document]")}`;
  });
  const text = lines.join("\n\n");
  return text.length > maxChars ? text.slice(text.length - maxChars) : text;
}
