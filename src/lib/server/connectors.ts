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

import { Composio } from "@composio/core";
import type { Tool, ToolResult } from "@/lib/agent/types";
import { piDb } from "./pi";

/** Apps offered in Settings and allowed in sessions. Checked at runtime against Composio. */
export const CONNECTOR_TOOLKITS = ["gmail", "googlecalendar", "googledrive", "googlesheets", "googledocs", "notion", "github", "slack"];

/** Bump when the session config changes, so users get a fresh session. */
const SESSION_VERSION = "v1";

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
    // Zamil has its own code sandbox; keep Composio's off.
    workbench: { enable: false },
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
export async function appTools(session: AppSession, beforeAction: () => Promise<void>): Promise<Tool[]> {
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
        async run(args): Promise<ToolResult> {
          if (COUNTED.has(t.function.name)) await beforeAction();
          const r = await session.execute(t.function.name, args);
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
