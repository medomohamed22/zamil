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
import { piDb } from "./pi";

/** Apps offered in Settings and allowed in sessions. Checked at runtime against Composio. */
export const CONNECTOR_TOOLKITS = ["gmail", "googlecalendar", "googledrive", "googlesheets", "googledocs", "notion", "github", "slack"];

/** Bump when the session config changes, so users get a fresh session. */
const SESSION_VERSION = "v2";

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
  const session = await composio().sessions.create(composioUserId(uid), {
    toolkits: CONNECTOR_TOOLKITS,
    manageConnections: { enable: true, callbackUrl },
    // Zamil has its own code sandbox; keep Composio's off (scripts there
    // could also run tools without the approval check).
    workbench: { enable: false },
    // Anything that sends, creates, changes or deletes waits for the user's
    // yes in an approval card (Composio Approvals).
    tags: { requireApproval: ["createHint", "updateHint", "destructiveHint"] },
  });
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
  const r = await session.toolkits({ toolkits: CONNECTOR_TOOLKITS, limit: 50 });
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

/** Calls that act on an app (count toward the daily allowance); search and schema lookups are free. */
const COUNTED = new Set(["COMPOSIO_MULTI_EXECUTE_TOOL"]);

interface OpenAiFunctionTool {
  type: "function";
  function: { name: string; description?: string; parameters?: Record<string, unknown> };
}

/**
 * The session's tools as Zamil tools. `beforeAction` runs before a counted
 * call (daily allowance); its error is shown to the model.
 */
export async function appTools(session: AppSession, beforeAction: () => Promise<void>, uid?: string): Promise<Tool[]> {
  if (uid) owners.set(session, uid);
  const raw = (await session.tools()) as unknown as OpenAiFunctionTool[];
  return raw
    .filter((t) => t?.type === "function" && t.function?.name)
    .map(
      (t): Tool => ({
        name: t.function.name,
        description: t.function.description ?? t.function.name,
        parameters: t.function.parameters ?? { type: "object", properties: {} },
        maxResultChars: 12_000,
        preview: (args) => {
          const s = JSON.stringify(args);
          return s.length > 80 ? `${s.slice(0, 79)}…` : s;
        },
        async run(args, ctx): Promise<ToolResult> {
          if (COUNTED.has(t.function.name)) await beforeAction();
          let r;
          try {
            r = await session.execute(t.function.name, args);
          } catch (err) {
            if (err instanceof ComposioToolInputRequiredError) return askApproval(t.function.name, args, err, ctx, uidOf(session));
            throw err;
          }
          console.info(JSON.stringify({ event: "app_tool", tool: t.function.name, result: r.resultType, logId: r.logId }));
          if (r.resultType !== "completed") {
            throw new Error(`${r.error || "The app call failed."} (Composio log ${r.logId})`);
          }
          return { text: JSON.stringify(r.data) };
        },
      }),
    );
}

/** Words that suggest the user wants one of their apps (preloads the apps group). */
export const APP_WORDS =
  /gmail|e-?mail|inbox|calendar|meeting|event|google drive|\bdrive\b|sheets?|google docs?|notion|github|slack|بريد|ايميل|إيميل|إيميلات|ايميلات|جيميل|رسايل(ي)? |تقويم|كالندر|موعد|مواعيد|اجتماع|ميتنج|درايف|شيت|نوشن|جيت ?هاب|سلاك/i;

/* ------------------------------ Approvals ------------------------------ */

const owners = new WeakMap<object, string>();
function uidOf(session: AppSession): string {
  return owners.get(session) ?? "";
}

/** How long an approval card stays valid. */
const APPROVAL_TTL_MS = 30 * 60 * 1000;

interface StoredApproval {
  uid: string;
  slug: string;
  args: Record<string, unknown>;
  requestState?: string;
  requestIds: string[];
  createdAt: number;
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

/** The readable parts of an action's arguments for the card (never the whole payload). */
export function approvalCard(id: string, message: string, args: Record<string, unknown>): PendingApproval {
  const calls: { slug: string; arguments: Record<string, unknown> }[] = Array.isArray(args.tools)
    ? (args.tools as Record<string, unknown>[]).map((c) => ({
        slug: String(c.tool_slug ?? c.slug ?? ""),
        arguments: (c.arguments ?? {}) as Record<string, unknown>,
      }))
    : [{ slug: String(args.tool_slug ?? ""), arguments: args }];
  const details: { label: string; value: string }[] = [];
  for (const c of calls) {
    for (const [k, v] of Object.entries(c.arguments)) {
      if (details.length >= 8 || v === null || v === undefined || v === "") continue;
      const label = LABELS[k];
      if (!label) continue;
      const value = Array.isArray(v) ? v.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))).join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v);
      details.push({ label, value: value.length > 600 ? `${value.slice(0, 599)}…` : value });
    }
  }
  return {
    id,
    message: message.slice(0, 300),
    actions: calls.map((c) => (c.slug ? human(c.slug) : "")).filter(Boolean).slice(0, 5),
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
): Promise<ToolResult> {
  const id = `ap_${randomBytes(9).toString("hex")}`;
  const requestIds = Object.keys(err.inputRequests ?? {});
  const message = Object.values(err.inputRequests ?? {})[0]?.message ?? "Approve this action?";
  const card = approvalCard(id, message, args);
  const stored: StoredApproval = { uid, slug, args, requestState: err.requestState, requestIds, createdAt: Date.now(), card };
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
  const saved = await piDb<{ value?: StoredApproval | null } | null>("kv_get", { key });
  const a = saved?.value;
  if (!a || a.uid !== uid) return { status: "expired" };
  // One use: clear it before acting.
  await piDb("kv_put", { key, value: null });
  if (Date.now() - a.createdAt > APPROVAL_TTL_MS) return { status: "expired" };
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
