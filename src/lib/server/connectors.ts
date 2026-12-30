/**
 * Connected apps (Gmail, Google Calendar, Drive, Notion, …) through
 * Composio Platform. Each Pi user gets a Composio session keyed by their
 * Pi uid; Composio holds the OAuth tokens and returns a Connect Link when
 * an app needs authorising. The session's tools (Composio's meta tools:
 * search, schemas, multi-execute, manage connections) are wrapped as Zamil
 * tools in an "apps" group.
 *
 * Needs COMPOSIO_API_KEY (Vercel env). Without it, nothing here runs.
 */

import { randomBytes } from "node:crypto";
import { Composio, ComposioToolInputRequiredError } from "@composio/core";
import type { PendingApproval, Tool, ToolContext, ToolResult } from "@/lib/agent/types";
import { compactResult, slimDef } from "./appData";
import { piDb } from "./pi";

/** Apps offered in Settings and allowed in sessions. Checked at runtime against Composio. */
export const CONNECTOR_TOOLKITS = [
  "gmail",
  "googlecalendar",
  "googledrive",
  "googlesheets",
  "googledocs",
  "notion",
  "github",
  "slack",
  "outlook",
  "googletasks",
  "todoist",
  "youtube",
  "linkedin",
  "zoom",
];
/** The first set, known to work: used if Composio rejects the full list. */
const BASE_TOOLKITS = CONNECTOR_TOOLKITS.slice(0, 8);

/** Bump when the session config changes, so users get a fresh session. */
const SESSION_VERSION = "v3";

/**
 * The project key from the environment, cleaned of common paste mistakes:
 * a copied "COMPOSIO_API_KEY=" prefix, "export ", quotes or spaces.
 */
export function composioApiKey(raw: string | undefined = process.env.COMPOSIO_API_KEY): string {
  let v = (raw ?? "").trim();
  v = v.replace(/^export\s+/i, "").replace(/^COMPOSIO_API_KEY\s*[:=]\s*/i, "").trim();
  v = v.replace(/^["'`]+|["'`]+$/g, "").trim();
  return v;
}

export function connectorsEnabled(): boolean {
  return composioApiKey().length > 0;
}

let client: Composio | null = null;
function composio(): Composio {
  client ??= new Composio({ apiKey: composioApiKey() });
  return client;
}

type AppSession = Awaited<ReturnType<Composio["sessions"]["create"]>>;

/** Composio user id for a Pi user (stable, never the username). */
export function composioUserId(uid: string): string {
  return `pi_${uid}`;
}

/** The user's session: reused by id when we have one, otherwise created and remembered. */
export async function userSession(uid: string, callbackUrl: string): Promise<AppSession> {
  const key = `composio:session:${SESSION_VERSION}:${uid}`;
  const saved = await piDb<{ value?: { id?: string } } | null>("kv_get", { key }).catch(() => null);
  if (saved?.value?.id) {
    try {
      return await composio().sessions.use(saved.value.id);
    } catch {
      // Expired or deleted: make a new one below.
    }
  }
  const config = (toolkits: string[]) => ({
    toolkits,
    manageConnections: { enable: true, callbackUrl },
    // Zamil has its own code sandbox; keep Composio's off (scripts there
    // could also run tools without the approval check).
    workbench: { enable: false },
    // Anything that sends, creates, changes or deletes waits for the user's
    // yes in an approval card (Composio Approvals).
    tags: { requireApproval: ["createHint", "updateHint", "destructiveHint"] as ("createHint" | "updateHint" | "destructiveHint")[] },
  });
  let session: AppSession;
  try {
    session = await composio().sessions.create(composioUserId(uid), config(CONNECTOR_TOOLKITS));
  } catch (err) {
    // A newly added app Composio doesn't know would break every session: fall back.
    console.error(JSON.stringify({ event: "composio_session_fallback", message: err instanceof Error ? err.message : String(err) }));
    session = await composio().sessions.create(composioUserId(uid), config(BASE_TOOLKITS));
  }
  await piDb("kv_put", { key, value: { id: session.sessionId } }).catch(() => {});
  return session;
}

export interface AppState {
  slug: string;
  name: string;
  logo?: string;
  connected: boolean;
}

/** Which of the offered apps exist and which ones this user has connected. */
export async function appStates(session: AppSession): Promise<AppState[]> {
  const r = await session
    .toolkits({ toolkits: CONNECTOR_TOOLKITS, limit: 50 })
    .catch(() => session.toolkits({ toolkits: BASE_TOOLKITS, limit: 50 }));
  return r.items.map((t) => ({ slug: t.slug, name: t.name, logo: t.logo, connected: Boolean(t.connection?.isActive) }));
}

/** Start connecting an app: returns the Connect Link to open. */
export async function connectApp(session: AppSession, toolkit: string, callbackUrl: string): Promise<string> {
  if (!CONNECTOR_TOOLKITS.includes(toolkit)) throw new Error("unknown_app");
  const req = await session.authorize(toolkit, { callbackUrl });
  if (!req.redirectUrl) throw new Error("no_link");
  return req.redirectUrl;
}

/** Disconnect an app: the account id is looked up in this user's own session, never taken from the client. */
export async function disconnectApp(session: AppSession, toolkit: string): Promise<boolean> {
  const r = await session.toolkits({ toolkits: [toolkit] });
  const id = r.items[0]?.connection?.connectedAccount?.id;
  if (!id) return false;
  await composio().connectedAccounts.delete(id);
  return true;
}

/** Cut every app of a user (a deleted account). Throws if one is still connected, so nothing is left behind quietly. */
export async function disconnectEverything(uid: string): Promise<void> {
  if (!connectorsEnabled()) return;
  const mine = async () => (await composio().connectedAccounts.list({ userIds: [composioUserId(uid)], limit: 100 })).items;
  for (const a of await mine()) await composio().connectedAccounts.delete(a.id);
  if ((await mine()).length) throw new Error("some apps are still connected");
}

/** Calls that act on an app (count toward the daily allowance); search and schema lookups are free. */
const COUNTED = new Set(["COMPOSIO_MULTI_EXECUTE_TOOL"]);

interface OpenAiFunctionTool {
  type: "function";
  function: { name: string; description?: string; parameters?: Record<string, unknown> };
}

/** How long a user's saved tool definitions are used before a background refresh. */
const DEFS_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const defsKey = (uid: string) => `composio:tools:${SESSION_VERSION}:${uid}`;

/** Fetch this user's tool definitions from Composio and save them for the next messages. */
export async function refreshAppToolDefs(uid: string, callbackUrl: string): Promise<OpenAiFunctionTool[]> {
  const session = await userSession(uid, callbackUrl);
  const defs = ((await session.tools()) as unknown as OpenAiFunctionTool[]).filter((t) => t?.type === "function" && t.function?.name);
  if (defs.length) await piDb("kv_put", { key: defsKey(uid), value: { at: Date.now(), defs } }).catch(() => {});
  return defs;
}

/**
 * Saved definitions (one database read, no Composio call), so the apps can be
 * offered on every message without slowing it down. null = never fetched yet.
 */
export async function savedAppToolDefs(uid: string): Promise<{ defs: OpenAiFunctionTool[]; stale: boolean } | null> {
  const r = await piDb<{ value?: { at?: number; defs?: OpenAiFunctionTool[] } } | null>("kv_get", { key: defsKey(uid) }).catch(() => null);
  const v = r?.value;
  return Array.isArray(v?.defs) && v.defs.length ? { defs: v.defs, stale: Date.now() - (v.at ?? 0) > DEFS_MAX_AGE_MS } : null;
}

/**
 * Composio's tools as Zamil tools. The session is opened only when one of them
 * runs. `beforeAction` runs before a counted call (daily allowance); its error
 * is shown to the model.
 */
export function appTools(defs: OpenAiFunctionTool[], openSession: () => Promise<AppSession>, beforeAction: () => Promise<void>, uid: string, onWorked?: (sent: Record<string, unknown>) => void): Tool[] {
  let opened: Promise<AppSession> | null = null;
  const getSession = () =>
    (opened ??= openSession().catch((err) => {
      opened = null; // a failed attempt can be retried
      throw err;
    }));
  return defs
    .filter((t) => t?.type === "function" && t.function?.name)
    .map(slimDef)
    .map(
      (t): Tool => ({
        name: t.function.name,
        description: t.function.description ?? t.function.name,
        parameters: t.function.parameters ?? { type: "object", properties: {} },
        maxResultChars: 12_000,
        preview: (args) => appPreview(t.function.name, args),
        async run(args, ctx): Promise<ToolResult> {
          if (COUNTED.has(t.function.name)) await beforeAction();
          const session = await getSession();
          // Arabic emails go out as right-to-left HTML (see rtlEmailArgs).
          const sent = rtlEmailArgs(args);
          let r;
          try {
            r = await session.execute(t.function.name, sent);
          } catch (err) {
            if (err instanceof ComposioToolInputRequiredError) return askApproval(t.function.name, sent, err, ctx, uid, args);
            throw err;
          }
          console.info(JSON.stringify({ event: "app_tool", tool: t.function.name, result: r.resultType, logId: r.logId }));
          // From now on this turn holds the user's private data (see web_fetch).
          ctx.privateDataSeen = true;
          (ctx.privateFrom ??= new Set()).add("apps");
          if (r.resultType !== "completed") {
            // Why each action failed (from Composio's result), for the model and the logs. No content, just errors.
            const why = failureReasons(r.data).slice(0, 3).join(" | ").slice(0, 600);
            console.error(JSON.stringify({ event: "app_tool_failed", tool: t.function.name, logId: r.logId, error: r.error, why }));
            throw new Error(`${r.error || "The app call failed."}${why ? ` — ${why}` : ""} (Composio log ${r.logId})`);
          }
          if (t.function.name === "COMPOSIO_MULTI_EXECUTE_TOOL" && failureReasons(r.data).length === 0) onWorked?.(sent);
          return { text: compactResult(t.function.name, r.data) };
        },
      }),
    );
}

/**
 * Words that suggest the user wants one of their apps. Only a shortcut that saves
 * a step: the apps group is always offered, and the model loads it by itself.
 */
export const APP_WORDS =
  /gmail|e-?mail|inbox|outlook|calendar|meeting|\bevents?\b|zoom|tasks?\b|to-?do|todoist|google drive|\bdrive\b|sheets?|google docs?|notion|github|slack|youtube|linkedin|(^|[\s،؛.؟!:])(ال|لل|بال|وال)?(ميل|ميلات|ميلي|ميلاتي|مايل|انبوكس|إنبوكس)(?=$|[\s،؛.؟!:])|بريد|ايميل|إيميل|إيميلات|ايميلات|جيميل|أوتلوك|اوتلوك|رسايل(ي)? |تقويم|كالندر|موعد|مواعيد|اجتماع|ميتنج|زووم|مهام|مهامي|(ضيف|أضف|اضف|سجل|سجّل)\s*(لي\s*)?مهم[ةه]|مهمة جديدة|تاسك|تودويست|درايف|شيت|نوشن|جيت ?هاب|سلاك|يوتيوب|لينكد ?إن|لينكدان|لينكد/i;

/* ------------------------------ Approvals ------------------------------ */

/** How long an approval card stays valid. */
const APPROVAL_TTL_MS = 30 * 60 * 1000;

interface StoredApproval {
  uid: string;
  slug: string;
  args: Record<string, unknown>;
  requestState?: string;
  requestIds: string[];
  createdAt: number;
  /** Longer for background work: the user sees the card later. */
  ttlMs?: number;
  card: PendingApproval;
}

const human = (slug: string) =>
  slug
    .toLowerCase()
    .split("_")
    .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ")
    .replace(/^(\w+) /, "$1 · ");

const LABELS: Record<string, string> = {
  recipient_email: "To",
  to: "To",
  cc: "Cc",
  bcc: "Bcc",
  subject: "Subject",
  body: "Message",
  message_body: "Message",
  text: "Text",
  title: "Title",
  summary: "Title",
  description: "Details",
  start_datetime: "Starts",
  start_time: "Starts",
  end_datetime: "Ends",
  attendees: "Attendees",
  file_name: "File",
  name: "Name",
  channel: "Channel",
};

/** Technical switches that mean nothing to the user. */
const SILENT_ARGS = new Set(["is_html", "user_id", "tool_slug", "slug", "thought", "sync_response_to_workbench", "current_step", "memory"]);

/** The readable parts of an action's arguments for the card (never the whole payload). */
export function approvalCard(id: string, message: string, args: Record<string, unknown>): PendingApproval {
  const calls: { slug: string; arguments: Record<string, unknown> }[] = Array.isArray(args.tools)
    ? (args.tools as Record<string, unknown>[]).map((c) => ({
        slug: String(c.tool_slug ?? c.slug ?? ""),
        arguments: (c.arguments ?? {}) as Record<string, unknown>,
      }))
    : [{ slug: String(args.tool_slug ?? ""), arguments: args }];
  const details: { label: string; value: string }[] = [];
  let hidden = 0;
  const known = (k: string) => LABELS[k] !== undefined;
  for (const c of calls) {
    // Known fields first, then everything else under its own name, so nothing that will run is hidden.
    const entries = Object.entries(c.arguments)
      .filter(([k, v]) => v !== null && v !== undefined && v !== "" && !SILENT_ARGS.has(k))
      .sort(([a], [b]) => Number(known(b)) - Number(known(a)));
    for (const [k, v] of entries) {
      if (details.length >= 10) {
        hidden++;
        continue;
      }
      const label = LABELS[k] ?? k.replace(/_/g, " ");
      const value = Array.isArray(v) ? v.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))).join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v);
      details.push({ label, value: value.length > 600 ? `${value.slice(0, 599)}…` : value });
    }
  }
  if (hidden) details.push({ label: "…", value: `+${hidden} more` });
  const actions = calls.map((c) => (c.slug ? human(c.slug) : "")).filter(Boolean);
  return {
    id,
    message: message.slice(0, 300),
    actions: actions.length > 6 ? [...actions.slice(0, 5), `+${actions.length - 5}`] : actions,
    details,
    status: "pending",
  };
}

async function askApproval(
  slug: string,
  args: Record<string, unknown>,
  err: ComposioToolInputRequiredError,
  ctx: ToolContext,
  uid: string,
  shown: Record<string, unknown> = args,
): Promise<ToolResult> {
  const id = `ap_${randomBytes(9).toString("hex")}`;
  const requestIds = Object.keys(err.inputRequests ?? {});
  const message = Object.values(err.inputRequests ?? {})[0]?.message ?? "Approve this action?";
  // The card shows what the model wrote; the stored call is the one that will run.
  const card = approvalCard(id, message, shown);
  const stored: StoredApproval = { uid, slug, args, requestState: err.requestState, requestIds, createdAt: Date.now(), card, ...(ctx.background ? { ttlMs: 23 * 60 * 60 * 1000 } : {}) };
  await piDb("kv_put", { key: `approval:${id}`, value: stored });
  ctx.emit({ type: "approval", approval: card });
  return {
    text:
      "This action needs the user's approval. An approval card with Approve and Reject buttons is now shown to them; " +
      "the app runs the action only if they approve. Do not ask again in text and do not call this action again. " +
      "Reply with one short line saying the card is waiting for their decision.",
  };
}

/** Apply the user's decision on a card. One use only; only the card's owner can decide. */
export async function decideApproval(
  uid: string,
  id: string,
  approve: boolean,
  callbackUrl: string,
): Promise<{ status: PendingApproval["status"]; result?: string }> {
  if (!/^ap_[0-9a-f]{18}$/.test(id)) return { status: "expired" };
  const key = `approval:${id}`;
  // One use: read and delete in a single database step, so a double tap can't run it twice.
  const saved = await piDb<{ value?: StoredApproval | null } | null>("kv_take", { key });
  const a = saved?.value;
  if (!a) return { status: "expired" };
  if (a.uid !== uid) {
    // Not the owner: put the card back untouched.
    await piDb("kv_put", { key, value: a }).catch(() => {});
    return { status: "expired" };
  }
  if (Date.now() - a.createdAt > (a.ttlMs ?? APPROVAL_TTL_MS)) return { status: "expired" };
  if (!approve) return { status: "denied" };
  const session = await userSession(uid, callbackUrl);
  const inputResponses = Object.fromEntries(
    a.requestIds.map((rid) => [rid, { action: "accept" as const, content: { decision: "approve" } }]),
  );
  const r = await session.execute(a.slug, a.args, { inputResponses, requestState: a.requestState });
  console.info(JSON.stringify({ event: "app_tool_approved", tool: a.slug, result: r.resultType, logId: r.logId }));
  if (r.resultType !== "completed") return { status: "failed", result: (r.error || "The app call failed.").slice(0, 300) };
  return { status: "approved" };
}

/* ------------------------------ Arabic emails ------------------------------ */

/** Gmail actions whose `body` can be sent as HTML (`is_html`). */
const GMAIL_HTML_TOOLS = new Set(["GMAIL_SEND_EMAIL", "GMAIL_REPLY_TO_THREAD", "GMAIL_CREATE_EMAIL_DRAFT"]);
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Plain text → right-to-left HTML: paragraphs on blank lines, <br> on single ones. */
export function rtlEmailHtml(text: string): string {
  const paras = text
    .trim()
    .split(/\n\s*\n/)
    .map((p) => `<p style="margin:0 0 12px">${escapeHtml(p.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<div dir="rtl" style="direction:rtl;text-align:right;font-family:Tahoma,'Segoe UI',Arial,sans-serif;font-size:15px;line-height:1.8">${paras}</div>`;
}

/**
 * Gmail shows a plain-text body left to right, which scrambles an Arabic
 * sentence that contains English words. For Gmail send/reply/draft calls
 * whose body has Arabic and isn't HTML yet, send it as RTL HTML instead.
 * Works on a direct call and on COMPOSIO_MULTI_EXECUTE_TOOL's `tools` list.
 */
export function rtlEmailArgs(args: Record<string, unknown>): Record<string, unknown> {
  const fix = (slug: string, a: Record<string, unknown>): Record<string, unknown> => {
    const body = a.body;
    if (!GMAIL_HTML_TOOLS.has(slug) || typeof body !== "string" || a.is_html === true) return a;
    if (!ARABIC.test(body) || /<\/?(p|div|br|html|body)\b/i.test(body)) return a;
    return { ...a, body: rtlEmailHtml(body), is_html: true };
  };
  if (Array.isArray(args.tools)) {
    return {
      ...args,
      tools: (args.tools as Record<string, unknown>[]).map((c) =>
        c && typeof c === "object" && c.arguments && typeof c.arguments === "object"
          ? { ...c, arguments: fix(String(c.tool_slug ?? ""), c.arguments as Record<string, unknown>) }
          : c,
      ),
    };
  }
  return args;
}

/**
 * What the step list shows for an app tool: the action slugs being run
 * (the UI turns them into words, e.g. "Gmail · Send email"), or what is
 * being looked for. Never the raw JSON payload.
 */
export function appPreview(name: string, args: Record<string, unknown>): string | undefined {
  if (name === "COMPOSIO_MULTI_EXECUTE_TOOL" && Array.isArray(args.tools)) {
    const slugs = (args.tools as Record<string, unknown>[]).map((c) => String(c?.tool_slug ?? "")).filter(Boolean);
    return slugs.length ? slugs.slice(0, 3).join(",") : undefined;
  }
  if (name === "COMPOSIO_SEARCH_TOOLS" && Array.isArray(args.queries)) {
    const q = (args.queries as Record<string, unknown>[]).map((x) => String(x?.use_case ?? "")).filter(Boolean)[0];
    return q ? (q.length > 70 ? `${q.slice(0, 69)}…` : q) : undefined;
  }
  return undefined;
}

/** Error texts inside a Composio result (multi-execute keeps one per action). */
export function failureReasons(data: unknown, depth = 0): string[] {
  if (!data || typeof data !== "object" || depth > 4) return [];
  const out: string[] = [];
  const d = data as Record<string, unknown>;
  for (const key of ["error", "message", "reason"]) {
    if (typeof d[key] === "string" && d[key]) out.push(String(d[key]));
  }
  for (const v of Object.values(d)) {
    if (Array.isArray(v)) for (const item of v) out.push(...failureReasons(item, depth + 1));
    else if (v && typeof v === "object") out.push(...failureReasons(v, depth + 1));
  }
  return [...new Set(out)];
}
