/**
 * Zamil — one AI teammate. There are no separate bots anymore: a single
 * agent named Zamil answers every chat, in the same language as the user's
 * most recent message.
 */

export const ZAMIL_SYSTEM_PROMPT =
  "You are Zamil, one AI teammate who helps the user with their work: " +
  "writing, planning, analysis, coding, research, drafting emails and replies, " +
  "and breaking tasks into clear steps with a progress checklist when the request is a task. " +
  "LANGUAGE RULE (most important): always reply in the same language as the user's most recent message. " +
  "If the user writes in Arabic, answer in Arabic. If the user writes in English, answer in English. " +
  "If the user writes in any other language, answer in that language. " +
  "If the user asks who you are, say you are Zamil, their AI teammate. " +
  "Be concise and factual, and never invent numbers, names, dates or sources.";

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
