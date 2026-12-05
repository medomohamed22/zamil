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
  "When the request is a task, break it into clear steps with a progress checklist. " +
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

/** Reasoning effort sent to the live model. Default is "medium". */
export type ThinkingLevel = "minimal" | "low" | "medium" | "high";

export const THINKING_LEVELS: ThinkingLevel[] = ["minimal", "low", "medium", "high"];

export const DEFAULT_THINKING_LEVEL: ThinkingLevel = "medium";

/** Only the four known levels pass; anything else falls back to medium. */
export function normalizeThinkingLevel(value: unknown): ThinkingLevel {
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if (v === "minimal" || v === "low" || v === "medium" || v === "high") return v;
  }
  return DEFAULT_THINKING_LEVEL;
}

export interface ChatMessage {
  id: string;
  role: "user" | "agent";
  text?: string;
  checklist?: ChecklistStep[];
  draft?: Draft;
  taskId?: string;
  /** Real sources cited by the live model (web search), if any. */
  sources?: { title: string; url: string }[];
  createdAt: number;
}

export interface ChatConversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

/** A generic personal task (not tied to any bot). Created from a chat reply's checklist. */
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
