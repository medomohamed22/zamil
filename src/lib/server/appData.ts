/**
 * Keeps connected-app traffic small. Composio's tools arrive with long
 * descriptions and long answers, and both travel with every step; here they are
 * cut to what the model needs, and actions that worked before are remembered so
 * the search step can be skipped.
 */

interface Def {
  type: "function";
  function: { name: string; description?: string; parameters?: Record<string, unknown> };
}

const SLIM: Record<string, { description: string; parameters: Record<string, unknown> }> = {
  COMPOSIO_SEARCH_TOOLS: {
    description:
      "Find the action (tool_slug), its arguments and the connection status for something the user wants done in their apps. One query per separate action; include the app's name. Skip it when the action is already listed under 'Actions that worked before'.",
    parameters: {
      type: "object",
      properties: {
        queries: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            properties: {
              use_case: { type: "string", description: "The action in English, without personal data. E.g. 'fetch latest emails in gmail'." },
              known_fields: { type: "string", description: "Known inputs as 'key:value, key:value'." },
            },
            required: ["use_case"],
            additionalProperties: false,
          },
        },
        session: { type: "object", description: "{generate_id:true} for a new task, or {id} to continue one.", properties: { id: { type: "string" }, generate_id: { type: "boolean" } }, additionalProperties: false },
        search_strategy: { type: "string", enum: ["auto", "tool_search"], description: "tool_search only if auto didn't find the right action." },
      },
      required: ["queries"],
      additionalProperties: false,
    },
  },
  COMPOSIO_MULTI_EXECUTE_TOOL: {
    description: "Run one or more independent app actions at once. Use only slugs and argument names from COMPOSIO_SEARCH_TOOLS or from 'Actions that worked before'; never invent them. Ask for only as many items as needed.",
    parameters: {
      type: "object",
      properties: {
        tools: {
          type: "array",
          minItems: 1,
          maxItems: 20,
          items: { type: "object", properties: { tool_slug: { type: "string" }, arguments: { type: "object", additionalProperties: true } }, required: ["tool_slug", "arguments"], additionalProperties: false },
        },
        session_id: { type: "string", description: "From COMPOSIO_SEARCH_TOOLS, if you have one." },
      },
      required: ["tools"],
      additionalProperties: false,
    },
  },
  COMPOSIO_MANAGE_CONNECTIONS: {
    description: "Check an app's connection or get a link for the user to connect it. Show the link to the user as a markdown link.",
    parameters: {
      type: "object",
      properties: { toolkits: { type: "array", items: { type: "string" }, description: "App slugs, e.g. gmail, googlecalendar, notion." }, reinitiate_all: { type: "boolean", description: "true only to reconnect a broken connection." }, session_id: { type: "string" } },
      required: ["toolkits"],
      additionalProperties: false,
    },
  },
  COMPOSIO_GET_TOOL_SCHEMAS: {
    description: "Full argument list of actions found by COMPOSIO_SEARCH_TOOLS, when the search didn't include it.",
    parameters: { type: "object", properties: { tool_slugs: { type: "array", items: { type: "string" } }, session_id: { type: "string" } }, required: ["tool_slugs"], additionalProperties: false },
  },
};

/** Our short wording for the tools we know; anything new from Composio is passed on as it is. */
export function slimDef<T extends Def>(d: T): T {
  const s = SLIM[d.function.name];
  return s ? { ...d, function: { ...d.function, ...s } } : d;
}

/** Schema decoration that doesn't change how a tool is called. */
const DECOR = new Set(["title", "examples", "example", "human_parameter_name", "human_parameter_description", "file_uploadable"]);

function plain(s: string): string {
  if (!/<(?:html|body|div|table|p|br|span|style)\b/i.test(s)) return s;
  return s
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(?:p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/** Drop what is empty or decorative, turn HTML into text, and shorten very long texts and lists. */
export function compact(v: unknown, o: { text: number; schema?: boolean }, depth = 0): unknown {
  if (typeof v === "string") {
    // Encoded bytes (attachments, raw messages) mean nothing to the model.
    if (v.length > 400 && !/\s/.test(v.slice(0, 400)) && !/^https?:/.test(v)) return `[${v.length} characters of data]`;
    const s = plain(v).replace(/[ \t\u200b-\u200f\u034f\u00ad]+/g, " ").replace(/\s*\n\s*(?:\n\s*)+/g, "\n").trim();
    return s.length > o.text ? `${s.slice(0, o.text)}… [${s.length - o.text} more characters]` : s;
  }
  if (Array.isArray(v)) return v.slice(0, 60).map((x) => compact(x, o, depth + 1)).filter((x) => x !== undefined);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      // A property can be *named* "title"; only strings and lists under these keys are decoration.
      if (o.schema && DECOR.has(k) && (typeof x === "string" || Array.isArray(x) || typeof x === "boolean")) continue;
      const c = compact(x, o, depth + 1);
      if (c === null || c === undefined || c === "" || (Array.isArray(c) && !c.length) || (typeof c === "object" && !Array.isArray(c) && !Object.keys(c as object).length)) continue;
      out[k] = c;
    }
    return out;
  }
  return v;
}

export const compactResult = (tool: string, data: unknown) =>
  JSON.stringify(compact(data, /SEARCH_TOOLS|GET_TOOL_SCHEMAS/.test(tool) ? { text: 500, schema: true } : { text: 2_500 }));

/* ------------------------------ Actions that worked ------------------------------ */

/** slug → its argument names with types. Never any values: those are the user's data. */
export type KnownActions = Record<string, { args: string; at: number }>;
const MAX_KNOWN = 14;

export function learnActions(known: KnownActions, sent: Record<string, unknown>, now = Date.now()): KnownActions | null {
  const calls = Array.isArray(sent.tools) ? (sent.tools as { tool_slug?: unknown; arguments?: unknown }[]) : [];
  let changed = false;
  const next = { ...known };
  for (const c of calls) {
    if (typeof c?.tool_slug !== "string" || !/^[A-Z][A-Z0-9_]{3,80}$/.test(c.tool_slug)) continue;
    const args = Object.entries((c.arguments ?? {}) as Record<string, unknown>)
      .filter(([k]) => /^[\w.-]{1,40}$/.test(k))
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? "list" : typeof v}`)
      .join(", ");
    if (next[c.tool_slug]?.args === args && now - next[c.tool_slug].at < 86_400_000) continue;
    next[c.tool_slug] = { args, at: now };
    changed = true;
  }
  if (!changed) return null;
  return Object.fromEntries(Object.entries(next).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_KNOWN));
}

export function knownNote(known: KnownActions | null | undefined): string {
  const rows = Object.entries(known ?? {});
  if (!rows.length) return "";
  return `\n\nActions that worked before for this user (their apps are connected; run them directly with COMPOSIO_MULTI_EXECUTE_TOOL, no search needed; if one fails, search):\n${rows.map(([slug, x]) => `- ${slug} {${x.args}}`).join("\n")}`;
}
