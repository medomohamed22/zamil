/**
 * Projects of several files (a website, a bot, a script with its config), written, changed and
 * searched like in a code editor. The files live on the server for 30 days; the browser shows
 * the page and packs the ZIP.
 */
import { randomBytes } from "node:crypto";
import { Script } from "node:vm";
import type { ProducedFile, Tool, ToolResult } from "@/lib/agent/types";
import { piDb } from "@/lib/server/pi";
import { PROJECT_MIME, previewPage, type CodeProject } from "@/lib/projectFile";
import { applyEdits } from "./miniApps";

const MAX_CHARS = 400_000;
const MAX_FILES = 60;
const PATH = /^(?!\/)(?!.*\.\.)[\p{L}\p{N}_.@()\-/ ]{1,120}$/u;
const ID = /^prj_[0-9a-f]{12}$/;

export async function loadCodeProject(uid: string, id: string): Promise<CodeProject | null> {
  return ID.test(id) ? ((await piDb<{ value?: CodeProject } | null>("kv_get", { key: `app:${uid}:${id}` }))?.value ?? null) : null;
}

/** Mistakes that can be found without running anything. */
export function projectProblems(files: Record<string, string>): string[] {
  const out: string[] = [];
  for (const [p, text] of Object.entries(files)) {
    if (p.endsWith(".json")) {
      try {
        JSON.parse(text);
      } catch (e) {
        out.push(`${p}: ${(e as Error).message}`);
      }
    } else if (/\.(c?js)$/.test(p) && !/^\s*(import|export)\s/m.test(text)) {
      try {
        new Script(text.replace(/^#!.*/, ""));
      } catch (e) {
        const line = /evalmachine\.<anonymous>:(\d+)/.exec((e as Error).stack ?? "")?.[1];
        if (!/await is only valid/.test((e as Error).message)) out.push(`${p}${line ? ` line ${line}` : ""}: ${(e as Error).message}`);
      }
    } else if (p.endsWith(".html")) {
      for (const m of text.matchAll(/\b(?:src|href)=["'](?!https?:|data:|#|\/\/|mailto:|tel:)([^"'?#]+)/g)) {
        const f = m[1].replace(/^\.?\//, "");
        const dir = p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "";
        if (/\.(css|js|svg|html)$/.test(f) && !(f in files) && !(dir + f in files)) out.push(`${p} uses ${m[1]}, which doesn't exist`);
      }
    }
  }
  return out.slice(0, 10);
}

export function codeProjectTools(uid: string): Tool[] {
  const load = async (id: unknown) => {
    const p = await loadCodeProject(uid, String(id));
    if (!p) throw new Error("That project is no longer available (kept 30 days).");
    return p;
  };
  const save = async (id: string, p: CodeProject, did: string): Promise<ToolResult> => {
    const names = Object.keys(p.files);
    if (names.length > MAX_FILES) throw new Error(`Too many files (max ${MAX_FILES}).`);
    if (names.reduce((n, f) => n + p.files[f].length, 0) > MAX_CHARS) throw new Error("The project is too large (400,000 characters).");
    await piDb("kv_put", { key: `app:${uid}:${id}`, value: p });
    const problems = projectProblems(p.files);
    const file: ProducedFile = { name: `${p.title.replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 60) || "project"}.project`, mime: PROJECT_MIME, base64: Buffer.from(JSON.stringify(p)).toString("base64"), size: JSON.stringify(p.files).length, spec: JSON.stringify({ tool: "project_edit", args: { id } }) };
    return {
      text: `${did} Project ${id}: ${names.join(", ")}.${problems.length ? ` PROBLEMS, fix them: ${problems.join("; ")}.` : ""} The user sees the files${previewPage(p.files) ? ", a live preview" : ""} and a ZIP button; don't paste the code.`,
      files: [file],
    };
  };
  const id = { type: "string", description: "prj_…" };
  return [
    {
      name: "project_write",
      description:
        "Create a code project of several files (website, bot, script, app source), or add and replace whole files in one (give id). Complete, working files with real content; a README when it needs steps to run. The code is not run here except the page preview, which has no network: say so if it needs a server.",
      parameters: {
        type: "object",
        properties: { id, title: { type: "string" }, files: { type: "array", minItems: 1, maxItems: 20, items: { type: "object", properties: { path: { type: "string", description: "e.g. src/app.js" }, text: { type: "string" } }, required: ["path", "text"], additionalProperties: false } } },
        required: ["files"],
        additionalProperties: false,
      },
      preview: (a) => String(a.title ?? (a.files as { path: string }[])?.map((f) => f.path).join(", ")),
      async run(a) {
        const old = a.id ? await load(a.id) : { title: String(a.title ?? "project"), files: {} };
        const files = { ...old.files };
        for (const f of a.files as { path: string; text: string }[]) {
          if (!PATH.test(f.path)) throw new Error(`"${f.path}" isn't a valid path inside the project.`);
          files[f.path] = f.text;
        }
        return save(a.id ? String(a.id) : `prj_${randomBytes(6).toString("hex")}`, { title: String(a.title ?? old.title), files }, `Saved ${(a.files as unknown[]).length} file(s).`);
      },
    },
    {
      name: "project_edit",
      description: "Change files of a project with exact find/replace edits (each find must appear once in its file), or delete files.",
      parameters: {
        type: "object",
        properties: {
          id,
          edits: { type: "array", maxItems: 40, items: { type: "object", properties: { path: { type: "string" }, find: { type: "string" }, replace: { type: "string" } }, required: ["path", "find", "replace"], additionalProperties: false } },
          delete: { type: "array", items: { type: "string" } },
        },
        required: ["id"],
        additionalProperties: false,
      },
      async run(a) {
        const p = await load(a.id);
        const files = { ...p.files };
        for (const e of (a.edits ?? []) as { path: string; find: string; replace: string }[]) {
          if (!(e.path in files)) throw new Error(`There is no file ${e.path}.`);
          files[e.path] = applyEdits(files[e.path], [e], "project_read");
        }
        for (const d of (a.delete ?? []) as string[]) delete files[d];
        return save(String(a.id), { ...p, files }, "Changed.");
      },
    },
    {
      name: "project_read",
      description: "Read files of a project, or find text in all of them (search) before editing.",
      maxResultChars: 30_000,
      parameters: { type: "object", properties: { id, paths: { type: "array", items: { type: "string" } }, search: { type: "string" } }, required: ["id"], additionalProperties: false },
      async run(a) {
        const p = await load(a.id);
        if (a.search) {
          const hits = Object.entries(p.files).flatMap(([f, t]) => t.split("\n").flatMap((l, i) => (l.toLowerCase().includes(String(a.search).toLowerCase()) ? [`${f}:${i + 1}: ${l.trim().slice(0, 160)}`] : [])));
          return { text: hits.slice(0, 80).join("\n") || "Nothing found." };
        }
        const want = (a.paths as string[] | undefined)?.length ? (a.paths as string[]) : null;
        if (!want) return { text: Object.entries(p.files).map(([f, t]) => `${f} (${t.split("\n").length} lines)`).join("\n") };
        return { text: want.map((f) => `=== ${f}\n${p.files[f] ?? "(no such file)"}`).join("\n\n") };
      },
    },
  ];
}
