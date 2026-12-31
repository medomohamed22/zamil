/**
 * Core agent types shared by the server loop, the tools and the client.
 * This file has no server-only imports, so the client can import it.
 */

import type { ThinkingLevel } from "@/lib/agents";

export interface Source {
  title: string;
  url: string;
}

/** A file produced by a tool. Bytes go to the client only, never to the model. */
export interface ProducedFile {
  name: string;
  mime: string;
  /** Base64-encoded file bytes. */
  base64: string;
  size: number;
  /** Headings / slide titles / sheets, shown on the file card. */
  outline?: string[];
  /** How it was made: {tool, args} as JSON, so the model can change it later
   *  by calling the same tool again with edited arguments. */
  spec?: string;
  /** The version before this one (doc_…). */
  from?: string;
  /** An edited copy of the user's file: its id for further edits (kept about a day). */
  upload?: string;
  /** Stored copy (Supabase, 30 days) so the file survives a reload. */
  id?: string;
  url?: string;
  expiresAt?: string;
}

/** An image produced by a tool (generated or edited). */
export interface ProducedImage {
  /** Stable id the model can refer to later (e.g. to edit this image). */
  id: string;
  /** data: URL or https URL the browser can show. */
  url: string;
  mime: string;
  width?: number;
  height?: number;
  /** The prompt actually used (after the model rewrote the user's ask). */
  prompt: string;
  /** The picture under the words and shapes, as it was before them. */
  clean?: string;
  /** The picture this one was made from (the version before it). */
  from?: string;
  /** Its layers, when words or shapes were put on it (changed later with edit_design). */
  design?: unknown;
}

/** A video made by a tool. Bytes are fetched by the client from /api/media/video. */
export interface ProducedVideo {
  /** Meta's video id (video_…). */
  id: string;
  width: number;
  height: number;
  seconds: number;
  prompt: string;
  /** Object URL in the browser once downloaded (client only). */
  url?: string;
}

export const MEMORY_KINDS = ["profile", "preference", "style", "work", "project", "other"] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

export interface MemoryItem {
  id: string;
  text: string;
  /** What the memory is about (shown as a label; groups the prompt). */
  kind?: MemoryKind;
  /** Set for a memory that belongs to one project only. */
  projectId?: string;
  /** "auto" when Zamil noticed it by itself, "user" when asked to remember. */
  source?: "auto" | "user";
  updatedAt?: number;
  /** True since (ms). */
  at?: number;
  /** Only true until then (an exam, a trip, a deadline). */
  until?: number;
  /** What it was before life changed, newest first. */
  was?: { text: string; from?: number; until: number }[];
}

export type MemoryChange = { action: "saved"; item: MemoryItem } | { action: "forgot"; id: string };

export interface TodoItem {
  content: string;
  status: "pending" | "in_progress" | "completed";
}

export interface EmailDraft {
  subject: string;
  body: string;
  to?: string;
}

/** Tokens of a model call and what each side cost (micro-dollars). Input includes the cached part. */
export interface BilledTokens {
  input: number;
  cached: number;
  output: number;
  inMicros: number;
  outMicros: number;
}

/** What one reply cost us; sent only to the owner's account. */
export interface ReplyCost {
  micros: number;
  /** One line per model or service, e.g. "chat:<model>", "image". */
  lines: ({ kind: string; calls: number; micros: number } & Partial<BilledTokens>)[];
}

/** What a tool hands back after it runs. */
/** Something saved in the user's space, shown under the reply with a button to open it. */
export interface SpaceCard {
  kind: "records" | "deck" | "page";
  id: string;
  title: string;
  note?: string;
  url?: string;
}

export interface ToolResult {
  /** Work that has not reached the user yet (a finished design not handed over, or one that failed). null: nothing owed any more. */
  owed?: string | null;
  /** How much of the picture an image model drew: the user is told by the app itself, whatever the reply says. */
  drawn?: "part" | "all";
  /** Short result for the model (kept small; trimmed before sending). */
  text: string;
  files?: ProducedFile[];
  images?: ProducedImage[];
  sources?: Source[];
  draft?: EmailDraft;
  todos?: TodoItem[];
  videos?: ProducedVideo[];
  memory?: MemoryChange;
  /** Images (data URLs) the model asked to look at; shown to it on the next step. */
  viewImages?: string[];
  /** The tool already wrote the answer to the user (ctx.answer): the turn is complete. */
  answered?: boolean;
  /** A background task the tool started (its card is shown in the chat). */
  task?: { id: string; title: string };
  /** One of the user's own skills was loaded. */
  skill?: string;
  space?: SpaceCard;
}

/** Text or vision parts, in the OpenAI-compatible shape Meta accepts. */
export type MessageContentPart =
  | { type: "text"; text: string }
  /** `ref` is the client's stable attachment id (stripped before Meta). */
  | { type: "image_url"; image_url: { url: string }; ref?: string; original?: string }
  /** A file the user uploaded, by its upload id (resolved by server/uploads before any model sees it). */
  | { type: "upload"; id: string; name: string }
  /** A file Claude can open; `text` is for models that can't. */
  | { type: "document"; file_id: string; name: string; text: string };
export type MessageContent = string | MessageContentPart[];

export interface ChatTurn {
  role: "user" | "assistant";
  content: MessageContent;
  /** Client message id (used to tell the client which messages a summary covers). */
  id?: string;
}

/** The final reply of one agent turn. */
export interface AgentReply {
  text: string;
  draft?: EmailDraft;
  sources?: Source[];
  files?: ProducedFile[];
  images?: ProducedImage[];
  todos?: TodoItem[];
  videos?: ProducedVideo[];
  /** Follow-up suggestions shown as buttons under the reply. */
  suggestions?: string[];
  /** Tool groups loaded in this turn; the client sends them back so the tool list stays the same next turn. */
  toolGroups?: string[];
  /** Token usage of the turn (shown as a small cost line). */
  usage?: { prompt: number; cached: number; completion: number; reasoning: number; steps: number; model: string; expert?: string; cost?: ReplyCost };
  /** The user's own skill this reply followed. */
  skill?: string;
  /** Offer to save this way of working as a skill, or to improve the one that was used. */
  learn?: { type: "new" | "improve"; skill?: string };
  /** A background task started in this turn. */
  task?: { id: string; title: string };
  space?: SpaceCard[];
  /** Summary of older turns the client should keep and send next time. */
  summary?: { text: string; upToId: string };
  /** How full the chat's window is (tokens, estimated). */
  context?: { used: number; limit: number };
}

/** One tool call as the UI shows it (Claude-style step list). */
export interface ToolStep {
  id: string;
  name: string;
  status: "running" | "done" | "error";
  /** Short human-readable argument preview, e.g. the search query. */
  detail?: string;
  /** Short result or error text. */
  summary?: string;
  /** Client-side timing (ms since epoch). */
  startedAt?: number;
  endedAt?: number;
}

/** Server → client stream events (SSE `data:` payloads). */
/** Asks the user's own browser to run something (see lib/tools/clientTool). */
export interface ClientToolEvent {
  type: "client_tool";
  id: string;
  code: string;
  /** Missing = Python. */
  kind?: "python" | "js" | "studio" | "cutout" | "desktop";
  /** desktop: what Zamil for Windows should do. */
  tool?: string;
  args?: Record<string, unknown>;
  /** cutout: the photo. */
  image?: string;
  job?: import("@/lib/studioFile").StudioJob;
}

export type AgentEvent =
  | { type: "delta"; text: string }
  | { type: "tool"; step: ToolStep }
  | { type: "image_pending"; id: string; width: number; height: number }
  | { type: "image"; image: ProducedImage }
  | { type: "todos"; todos: TodoItem[] }
  | { type: "video_pending"; id: string; width: number; height: number; progress: number }
  | { type: "video"; video: ProducedVideo }
  | { type: "memory"; change: MemoryChange }
  | { type: "approval"; approval: PendingApproval }
  /** Asks the user to connect another site (test edition). */
  | { type: "site"; site: import("@/lib/sites").SiteCard }
  /** What a connected site answered, in short: kept with the message so later ones remember it. */
  | { type: "trail"; text: string }
  /** Code the user's own browser runs; the answer comes back through /api/ai/client-result. */
  | ClientToolEvent
  /** What the user added while the reply was running has reached the model. */
  | { type: "steered"; texts: string[] }
  | { type: "done"; reply: AgentReply }
  | { type: "error"; code: AgentErrorCode; message: string };

/** A connected-app action waiting for the user's yes/no (shown as a card). */
export interface PendingApproval {
  id: string;
  /** What Composio asks (e.g. "Approve GMAIL_SEND_EMAIL?"). */
  message: string;
  /** Readable action names, e.g. ["Gmail · Send email"]. */
  actions: string[];
  /** The main fields of the action (recipient, subject, body…), shortened. */
  details: { label: string; value: string }[];
  status: "pending" | "approved" | "denied" | "failed" | "expired";
  /** An action on a site the user connected themselves: decided through /api/sites, and the chat goes on by itself. */
  site?: { name: string; host: string };
  /** Short outcome shown after the decision. */
  result?: string;
  /** When the card reached this device (ms); cards expire on the server after 30 minutes. */
  at?: number;
}

export type AgentErrorCode =
  | "invalid_key"
  | "model_not_found"
  | "rate_limited"
  | "upstream_error"
  | "bad_request"
  | "too_large"
  | "aborted";

/* What was made earlier, by id (lib/server/made). */
export interface MadeImage {
  url: string;
  /** Layers (DesignSpec) when the picture was composed; absent for a plain picture. */
  design?: unknown;
}
export interface MadeFile {
  tool: string;
  args: Record<string, unknown>;
}
export interface MadeStore {
  image(id: string): Promise<MadeImage | null>;
  keepImage(id: string, made: MadeImage): void;
  file(id: string): Promise<MadeFile | null>;
  keepFile(id: string, made: MadeFile): void;
  /** Wait until everything is saved (before the reply ends). */
  settle(): Promise<void>;
}

export interface ToolContext {
  apiKey: string;
  baseURL: string;
  /** The chat model driving the loop (tools may use it, e.g. web search). */
  model: string;
  thinking: ThinkingLevel | "xhigh";
  signal?: AbortSignal;
  /** Images the user attached or the agent made in this chat, by id. */
  imageRefs: Map<string, string>;
  /** Attached pictures (upload_…) → the upload holding the photo as it came from the phone, at full size. */
  originals?: Map<string, string>;
  /** Everything made for this user, by id: earlier pictures with their layers, documents with their content. */
  made: MadeStore;
  /** True when the request runs on the shared server key (stricter limits). */
  serverKey: boolean;
  /** Stable per-client id for rate limits (IP for now). */
  clientId: string;
  /** What the agent remembers about the user (sent by the client). */
  memories: MemoryItem[];
  /** The project this chat belongs to, if any (project-scoped memories). */
  projectId?: string;
  /** Record that an image was used as an ingredient of a new one (or only viewed). */
  noteImageUse?: (id: string, how: "ingredient" | "viewed" | "brought") => void;
  /** Shared-key daily limits; throws a model-readable error when the limit is reached. */
  consumeQuota?: (kind: "image" | "video" | "search", amount?: number) => Promise<void>;
  /** Record what a tool's own model call or paid service cost (micro-dollars). */
  spend?: (kind: string, micros: number, calls?: number, tokens?: BilledTokens) => void;
  /** Which web search to try first. */
  search?: { provider: "meta" | "claude" };
  /** Write straight into the reply (used by deep research, so its report isn't rewritten). */
  answer?: (delta: string) => void;
  /** Give sources their numbers in this reply before the text that cites them is written. */
  cite?: (sources: Source[]) => { n: number; title: string; url: string }[];
  /** Working in the background: nobody is there to answer, approval cards wait longer. */
  background?: boolean;
  /** Let a tool tell the UI something before it finishes (e.g. an image placeholder). */
  emit: (event: AgentEvent) => void;
  /** Set once a connected app returned the user's private data in this turn. */
  privateDataSeen?: boolean;
  /** Where it came from: "apps", or the id of a connected site. */
  privateFrom?: Set<string>;
  /** Addresses connected sites gave in this turn: the only ones whose files may be fetched. */
  siteUrls?: Set<string>;
  /** URLs the user typed or a search returned: the only ones web_fetch may open after private data was read. */
  trustedUrls?: Set<string>;
}

export interface Tool {
  name: string;
  /** What the model reads: WHEN to call it and with what. */
  description: string;
  /** JSON Schema of the arguments. */
  parameters: Record<string, unknown>;
  /** Max calls of this tool in one user turn (cost control), e.g. 1 for web_search. */
  maxCallsPerTurn?: number;
  /** Max characters of the result text sent back to the model (default 8000). */
  maxResultChars?: number;
  /** One-line preview of the arguments for the step list (no secrets). */
  preview?: (args: Record<string, unknown>) => string | undefined;
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult>;
}
