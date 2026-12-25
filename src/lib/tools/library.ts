/** search_files: the user's permanent file library (text kept in our database, searched by words). */
import type { Tool } from "@/lib/agent/types";
import { indexKeys, queryWords, scoreParts, splitParts } from "@/lib/client/docSearch";
import { agentDb } from "@/lib/server/pi";

export interface LibraryFile {
  id: string;
  name: string;
  info: string;
  parts: number;
}

interface Hit {
  file: string;
  id: string;
  part: number;
  of: number;
  text: string;
  /** One line on what the part is about, with other words for it (see fileNotes). */
  note?: string | null;
}

interface Found {
  total: number;
  df: Record<string, number>;
  rows: Hit[];
}

/** Characters each part repeats from the one before. */
const OVERLAP = 200;

/** A file's text as numbered parts, each with everything it can be found by (its file's name too). */
export function indexParts(text: string, name = ""): { t: string; k: string[] }[] {
  return splitParts(text, OVERLAP).map((t) => ({ t, k: indexKeys(`${name}\n${t}`) }));
}

/** The keys to look for. null when nothing is searchable. */
export function toKeys(q: string): string[] | null {
  const keys = [...new Set(queryWords(q).flatMap((w) => w.map(([k]) => k)))].filter((k) => /^~?[\p{L}\p{N}]+$/u.test(k)).slice(0, 48);
  return keys.length ? keys : null;
}

/** The database picks candidates; the exact order is decided here, by the same measure the tests use. */
export function rankHits(q: string, r: Found, limit = 6): Hit[] {
  const scores = scoreParts(r.rows.map((x) => `${x.file}\n${x.note ?? ""}\n${x.text}`), q, { df: r.df, total: r.total });
  return r.rows.map((row, i) => ({ row, s: scores[i] })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.row);
}

const about = (n?: string | null) => (n?.split(" | ")[0] ? ` — ${n.split(" | ")[0]}` : "");
const show = (rows: Hit[]) => rows.map((r) => `[${r.file} (${r.id}) — part ${r.part}/${r.of}${about(r.note)}]\n${r.text.trim()}`).join("\n\n");

export function searchFilesTool(uid: string, only: string[]): Tool {
  return {
    name: "search_files",
    description:
      "Look in the user's file library (listed under '# File library'). query: 2-6 distinctive words from the question, plus likely synonyms. " +
      "Or file + part to read a part and the two after it (part 1 = the beginning; use it to continue or to get an overview). " +
      "Answer from what it returns and name the file.",
    maxCallsPerTurn: 5,
    maxResultChars: 10_000,
    parameters: {
      type: "object",
      properties: { query: { type: "string" }, file: { type: "string", description: "A file id: search only this file, or read it when part is given." }, part: { type: "integer", minimum: 1 } },
      additionalProperties: false,
    },
    preview: (a) => String(a.query ?? (a.part ? `${a.file} · ${a.part}` : "")),
    async run(a, ctx) {
      const file = typeof a.file === "string" ? a.file : "";
      if (file && only.length && !only.includes(file)) throw new Error("That file isn't one of this assistant's files.");
      if (file && typeof a.part === "number") {
        const rows = await agentDb<Hit[]>("file_read", { uid, id: file, from: a.part, to: a.part + 2 }, ctx.signal);
        if (!rows.length) throw new Error("No such file or part.");
        return { text: show(rows) };
      }
      const q = String(a.query ?? "");
      const keys = toKeys(q);
      if (!keys) throw new Error("Give a query with real words, or file and part.");
      const rows = rankHits(q, await agentDb<Found>("file_find", { uid, keys, ids: file ? [file] : only, limit: 40 }, ctx.signal));
      return { text: rows.length ? show(rows) : "Nothing matches. Try other words or synonyms, or read a file from part 1." };
    },
  };
}

/** What the model knows about the library before searching it. */
const MAX_LISTED = 25;
export function libraryText(files: LibraryFile[]): string {
  return `\n\n# File library\nFiles the user keeps with you. When a question may be answered by them, look with search_files before answering from general knowledge or the web.\n${files
    .slice(0, MAX_LISTED)
    .map((f) => `- ${f.name} (${f.id}, ${f.parts} parts)`)
    .join("\n")}${files.length > MAX_LISTED ? `\n…and ${files.length - MAX_LISTED} more (search covers all).` : ""}`;
}
