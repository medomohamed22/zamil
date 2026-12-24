/**
 * Small interactive pages (calculators, games, dashboards, forms) shown live in
 * the chat. The page runs in a locked-down frame in the user's browser: no
 * network, no access to Zamil. The code is kept 30 days so it can be edited by
 * small changes instead of being written again.
 */
import { randomBytes } from "node:crypto";
import type { ProducedFile, Tool, ToolResult } from "@/lib/agent/types";
import { scriptErrors } from "@/lib/agent/verify";
import { piDb } from "@/lib/server/pi";

const MAX_CHARS = 70_000;
interface Saved {
  title: string;
  html: string;
}

export function applyEdits(html: string, edits: { find: string; replace: string }[], reader = "read_mini_app"): string {
  let out = html;
  edits.forEach((e, i) => {
    const n = e.find ? out.split(e.find).length - 1 : 0;
    if (n !== 1) throw new Error(`Edit ${i + 1}: "find" must match exactly once (it matches ${n} times). Call ${reader} to see the current code.`);
    out = out.replace(e.find, () => e.replace);
  });
  return out;
}

function toFile(id: string, app: Saved): ProducedFile {
  const bytes = Buffer.from(app.html, "utf8");
  return {
    name: `${app.title.replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 60) || "app"}.html`,
    mime: "text/html",
    base64: bytes.toString("base64"),
    size: bytes.length,
    spec: JSON.stringify({ tool: "edit_mini_app", args: { id, edits: "[{find, replace}]" } }),
  };
}

const newId = () => `app_${randomBytes(6).toString("hex")}`;

/** The saved page, for showing it again after a reload. */
export async function loadMiniApp(uid: string, id: string): Promise<string | null> {
  if (!/^app_[0-9a-f]{12}$/.test(id)) return null;
  const r = await piDb<{ value?: Saved } | null>("kv_get", { key: `app:${uid}:${id}` });
  return r?.value?.html ?? null;
}

export function miniAppTools(uid: string, publish?: (o: { title: string; html: string; key: string; page?: string }) => Promise<{ id: string; url: string }>): Tool[] {
  const key = (id: string) => `app:${uid}:${id}`;
  const load = async (id: string): Promise<Saved> => {
    const r = /^app_[0-9a-f]{12}$/.test(id) ? await piDb<{ value?: Saved } | null>("kv_get", { key: key(id) }) : null;
    if (!r?.value?.html) throw new Error("That page is no longer available (kept 30 days). Create it again.");
    return r.value;
  };
  const save = async (id: string, app: Saved): Promise<ToolResult> => {
    if (app.html.length > MAX_CHARS) throw new Error(`The page is too large (max ${MAX_CHARS} characters). Make it simpler.`);
    const errors = scriptErrors(app.html);
    if (errors.length) throw new Error(`Not saved: ${errors.join("; ")}. Fix the code and call again.`);
    await piDb("kv_put", { key: key(id), value: app });
    return { text: `Shown to the user as a live page (id ${id}). To change it later use edit_mini_app with small edits. Reply with one or two short lines; don't paste the code.`, files: [toFile(id, app)] };
  };
  return [
    {
      name: "create_mini_app",
      description:
        "Build a small interactive page that runs right inside the chat: calculator, game, quiz, tracker, dashboard, form, visual explanation. One complete HTML file with inline CSS and JavaScript only: " +
        "no external files, libraries, fonts, images or network calls (they are blocked), and no localStorage. " +
        "Make it work on a 360px phone with touch, with large buttons, clean modern design, light and dark support, and dir=\"rtl\" for Arabic. Every button must work.",
      maxCallsPerTurn: 3,
      parameters: {
        type: "object",
        properties: { title: { type: "string" }, html: { type: "string", description: "The whole document, starting with <!doctype html>." } },
        required: ["title", "html"],
        additionalProperties: false,
      },
      preview: (a) => String(a.title ?? ""),
      run: (a) => save(newId(), { title: String(a.title), html: String(a.html) }),
    },
    {
      name: "edit_mini_app",
      description: "Change a page made earlier with exact find/replace edits (cheaper than rewriting). Each find must appear exactly once in the current code; read_mini_app shows it.",
      maxCallsPerTurn: 5,
      parameters: {
        type: "object",
        properties: {
          id: { type: "string" },
          edits: { type: "array", minItems: 1, maxItems: 20, items: { type: "object", properties: { find: { type: "string" }, replace: { type: "string" } }, required: ["find", "replace"], additionalProperties: false } },
        },
        required: ["id", "edits"],
        additionalProperties: false,
      },
      async run(a) {
        const app = await load(String(a.id));
        // A new id, so the earlier version in the chat stays as it was.
        return save(newId(), { ...app, html: applyEdits(app.html, a.edits as { find: string; replace: string }[]) });
      },
    },
    {
      name: "read_mini_app",
      description: "Get the current code of a page made earlier, before editing it.",
      maxResultChars: MAX_CHARS,
      parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
      run: async (a) => ({ text: (await load(String(a.id))).html }),
    },
    ...(publish
      ? [
          {
            name: "publish_page",
            description:
              "Put a page made here on a public link anyone can open. Only when the user asks to publish or share it. Pages can't collect or send data, so never publish something that asks visitors for personal details or passwords. " +
              "page: the code at the end of an earlier link (/p/…), to update that page and keep its link.",
            maxCallsPerTurn: 2,
            parameters: { type: "object", properties: { id: { type: "string", description: "app_…" }, title: { type: "string" }, page: { type: "string" } }, required: ["id"], additionalProperties: false },
            async run(a: Record<string, unknown>): Promise<ToolResult> {
              const app = await load(String(a.id));
              const title = String(a.title ?? app.title);
              const r = await publish({ title, html: app.html, key: String(a.id), page: typeof a.page === "string" ? a.page : undefined });
              return { text: `Published: ${r.url} (anyone with the link can open it). Give the user the link; they can take it down in My space.`, space: { kind: "page", id: r.id, title, url: r.url } };
            },
          } satisfies Tool,
        ]
      : []),
  ];
}
