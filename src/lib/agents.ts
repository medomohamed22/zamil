import type { PendingApproval, ProducedFile, ProducedImage, ProducedVideo, TodoItem, ToolStep } from "@/lib/agent/types";

/**
 * Zamil — one AI teammate. There are no separate bots anymore: a single
 * agent named Zamil answers every chat, in the same language as the user's
 * most recent message.
 */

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

/** A file produced by a tool, kept in memory for the session only. */
export type ChatFile = ProducedFile;

/** A previous answer kept when the user regenerates or adjusts a reply. */
export type ReplyVersion = Pick<
  ChatMessage,
  "text" | "images" | "files" | "sources" | "videos" | "suggestions" | "usage" | "steps" | "draft" | "createdAt"
>;

export interface ChatMessage {
  id: string;
  role: "user" | "agent";
  text?: string;
  draft?: Draft;
  /** Real sources cited by the live model (web search), if any. */
  sources?: { title: string; url: string }[];
  /** Files produced by a tool for this reply (in-memory only, not persisted). */
  files?: ChatFile[];
  /** Files the user attached to this message (images carry a data URL in memory;
   * data URLs are stripped before persistence). */
  attachments?: Attachment[];
  /** The user's reaction to this reply (persisted with the chat). */
  feedback?: "like" | "dislike";
  /** True while this reply is still streaming in (transient, never persisted). */
  streaming?: boolean;
  /** Name of the tool currently running for this reply, if any (transient). */
  activeTool?: string;
  /** Tool calls made for this reply, in order (Claude-style step list). */
  steps?: ToolStep[];
  /** Images generated or edited for this reply (url is "" until loaded from IndexedDB). */
  images?: ProducedImage[];
  /** Follow-up suggestions shown as buttons under the reply. */
  suggestions?: string[];
  /** Token usage of this reply. */
  usage?: { prompt: number; cached: number; completion: number; reasoning: number; steps: number; model: string; expert?: string; cost?: import("@/lib/agent/types").ReplyCost };
  /** Memory changes made during this reply (shown as small chips). */
  memoryNotes?: { action: "saved" | "forgot"; text: string }[];
  /** Connected-app actions waiting for (or after) the user's approval. */
  approvals?: PendingApproval[];
  /** Other sites this message asks the user to connect. */
  sites?: import("@/lib/sites").SiteCard[];
  /** What connected sites answered while this was written, in short (for the model's memory; not shown). */
  trail?: string[];
  /** What the user added while this reply was running; ok = it reached the model. */
  added?: { text: string; ok: boolean }[];
  /** The user's own skill this reply followed. */
  skill?: string;
  /** Offer to turn this work into a skill, or to improve the skill it used. */
  learn?: { type: "new" | "improve"; skill?: string };
  /** A plan to approve, or a background task whose progress and result this message shows. */
  task?: TaskRef;
  /** Records, cards or pages this reply saved. */
  space?: import("@/lib/agent/types").SpaceCard[];
  /** The agent's task plan for this reply (todo_write). */
  todos?: TodoItem[];
  /** Videos made for this reply (url is a browser object URL once downloaded). */
  videos?: ProducedVideo[];
  /** Videos being made right now (placeholders, transient). */
  pendingVideos?: { id: string; width: number; height: number; progress: number }[];
  /** Images being made right now (placeholders, transient). */
  pendingImages?: { id: string; width: number; height: number }[];
  /** Earlier answers to the same question (regenerate / adjust), oldest first. */
  versions?: ReplyVersion[];
  /** Which version is shown (index into versions); undefined = the latest. */
  versionView?: number;
  /** Set when the shared key's daily limit stopped this turn (guest → offer sign-in). */
  quota?: "guest" | "user" | "pro";
  /** Set when the turn failed, so the UI can offer a retry. */
  error?: boolean;
  createdAt: number;
}

/** Agent mode: a draft plan first, then a background task on the server. */
export interface TaskRef {
  id: string;
  title: string;
  status: "draft" | "queued" | "running" | "done" | "failed" | "stopped";
  /** Draft only: the steps the user can edit before approving. */
  plan?: string[];
  /** Draft only: the original request. */
  prompt?: string;
  error?: string;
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
  /** Upload id: the server has (had) the original file. */
  file?: string;
  /** Text read from a document (PDF, Word, Excel, CSV…); kept in IndexedDB. */
  text?: string;
  /** e.g. "PDF, 12 pages". */
  textInfo?: string;
  /** Reading state for documents. */
  extract?: "reading" | "ready" | "failed";
  extractError?: string;
}

export interface ChatConversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  /** Pinned to the top of the sidebar. */
  pinned?: boolean;
  /** Project (folder with instructions) this chat belongs to. */
  projectId?: string;
  /** Specialised assistant this chat is with. */
  assistant?: import("@/lib/assistants").ChatAssistant;
  /** Temporary chat: not saved and no memory. */
  temporary?: boolean;
  /** Server-made summary of the oldest messages (up to and including upToId). */
  summary?: { text: string; upToId: string };
  context?: { used: number; limit: number };
  /** Asked to tidy the memory with the next message. */
  compactNext?: boolean;
  /** Tool groups this chat has used; sent back so the tool list (cached prompt prefix) stays stable. */
  toolGroups?: string[];
  createdAt: number;
  updatedAt: number;
}
