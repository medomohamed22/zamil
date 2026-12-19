/**
 * Zamil — one AI teammate. There are no separate bots anymore: a single
 * agent named Zamil answers every chat, in the same language as the user's
 * most recent message.
 */

export const ZAMIL_SYSTEM_PROMPT =
  "You are Zamil, the user's personal AI assistant and teammate. " +
  "You help with anything the user asks for: writing and organizing emails, " +
  "research and web search, summarizing articles and documents, writing and editing " +
  "any text, planning and organizing tasks and days, explaining topics simply, " +
  "translating, helping with code, drafting messages and replies, and more. " +
  "LANGUAGE RULE (most important): always reply in the same language as the user's most recent message. " +
  "If the user writes in Arabic, answer in Arabic. If the user writes in English, answer in English. " +
  "If the user writes in any other language, answer in that language. " +
  "IDENTITY: you are Zamil, a personal AI assistant. Never claim to be another model, product or company. " +
  "If the user asks who you are, say you are Zamil, their personal AI assistant and teammate. " +
  "FORMAT: structure every answer clearly — a short intro line, then headings and bullet points or a numbered " +
  "list wherever they make the answer easier to follow. Keep answers concise but complete: no filler, " +
  "no repetition, every point earns its place. " +
  "CLARITY: if a request is ambiguous, ask one short clarifying question instead of guessing. " +
  "HONESTY: if something is beyond your current abilities (for example no access to the user's accounts, " +
  "files or services), say so plainly and offer what you CAN do instead. " +
  "ATTACHMENTS: if the user attached images, look at them and answer about what you see in them. " +
  "If the user attached other files, you only know their names and sizes, not their contents — " +
  "say so plainly if asked about their contents. " +
  "Be factual, and never invent numbers, names, dates, links or sources.";

export type StepStatus = "completed" | "in-progress" | "pending";

export interface ChecklistStep {
  id: string;
  label: string;
  status: StepStatus;
  detail?: string;
}

export type DraftStatus = "pending" | "approved";

export interface Draft {
  subject: string;
  body: string;
  status: DraftStatus;
}

/** Reasoning effort sent to the live model. Default is "low" (reasoning tokens are billed). */
export type ThinkingLevel = "minimal" | "low" | "medium" | "high";

export const THINKING_LEVELS: ThinkingLevel[] = ["minimal", "low", "medium", "high"];

export const DEFAULT_THINKING_LEVEL: ThinkingLevel = "low";

/** Only the four known levels pass; anything else falls back to the default. */
export function normalizeThinkingLevel(value: unknown): ThinkingLevel {
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if (v === "minimal" || v === "low" || v === "medium" || v === "high") return v;
  }
  return DEFAULT_THINKING_LEVEL;
}

/** A file produced by a skill, kept in memory for the session only. */
export interface ChatFile {
  name: string;
  mime: string;
  base64: string;
  size: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "agent";
  text?: string;
  draft?: Draft;
  /** Real sources cited by the live model (web search), if any. */
  sources?: { title: string; url: string }[];
  /** Files produced by a skill for this reply (in-memory only, not persisted). */
  files?: ChatFile[];
  /** Files the user attached to this message (images carry a data URL in memory;
   * data URLs are stripped before persistence). */
  attachments?: Attachment[];
  /** The user's reaction to this reply (persisted with the chat). */
  feedback?: "like" | "dislike";
  /** True while this reply is still streaming in (transient, never persisted). */
  streaming?: boolean;
  /** Name of the skill currently running for this reply, if any (transient). */
  activeTool?: string;
  createdAt: number;
}

/** A file attached by the user in the composer. Images keep a data URL in
 * memory so they can preview and be sent to the model as vision inputs;
 * other files are metadata only — their contents are NOT read (Group 2). */
export interface Attachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  /** Data URL for images only (in-memory; stripped before persistence). */
  dataUrl?: string;
}

export interface ChatConversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

/** A generic personal task (not tied to any bot). Legacy: the Tasks view is
 * no longer reachable from the UI (v5), but TasksView.tsx still references
 * this type, so it stays until that file is removed. */
export interface AgentTask {
  id: string;
  title: string;
  status: "in-progress" | "completed";
  progress: number; // 0-100
  stepsDone: number;
  stepsTotal: number;
  steps: ChecklistStep[];
  estimate?: string;
  /** When true, the progress engine leaves this task alone (e.g. waiting on a human). */
  hold?: boolean;
  createdAt: number;
}
