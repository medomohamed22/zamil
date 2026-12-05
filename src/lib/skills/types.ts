/**
 * Zamil skills engine — Group 1 (v7).
 *
 * A skill is a small server-side function the live model can call through
 * OpenAI-style function calling (see chatWithMetaTools in lib/ai/meta.ts).
 * The model sees each skill's id, name and description — the description is
 * the trigger text: it must say clearly WHEN to call the skill and what
 * arguments it needs. Handlers run server-side only; their results (and any
 * files they produce) are fed back to the model, which writes the final reply.
 *
 * Files produced by a skill are returned to the client as base64 and kept
 * in memory for the session only — they are never written to localStorage.
 */

export interface ProducedFile {
  name: string;
  mime: string;
  /** Base64-encoded file bytes. Never sent back to the model — only to the client. */
  base64: string;
  size: number;
}

export interface SkillResult {
  /** Short human-readable summary of what happened (sent back to the model). */
  text: string;
  /** Files the skill produced (returned to the client, not to the model). */
  files?: ProducedFile[];
  /** Cited sources, for search-like skills. */
  sources?: { title: string; url: string }[];
}

export interface SkillContext {
  apiKey: string;
  model: string;
  thinking: "minimal" | "low" | "medium" | "high";
  baseURL: string;
}

export interface SkillDef {
  id: string;
  name: string;
  /** The trigger text the model reads: when to call this skill, and with what. */
  description: string;
  /** JSON Schema for the skill's arguments (OpenAI function-calling shape). */
  parameters: Record<string, unknown>;
  handler: (args: Record<string, unknown>, ctx: SkillContext) => Promise<SkillResult>;
}
