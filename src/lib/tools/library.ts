/** search_files: the user's permanent file library (text kept in our database, searched by words). */
import type { Tool } from "@/lib/agent/types";
import { splitParts, terms } from "@/lib/client/docSearch";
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
}

/** A file's text as numbered parts, each with its searchable words. */
export function indexParts(text: string): { t: string; w: string }[] {
  return splitParts(text).map((t) => ({ t, w: terms(t).join(" ") }));
}

/** Any of the words, matching beginnings too ("ايجار" finds "ايجاريه"). null when nothing is searchable. */
export function toQuery(q: string): string | null {
  const words = [...new Set(terms(q))].filter((w) => /^[\p{L}\p{N}]+$/u.test(w)).slice(0, 12);
  return words.length ? words.map((w) => (w.length > 2 ? `${w}:*` : w)).join(" | ") : null;
}

const show = (rows: Hit[]) => rows.map((r) => `[${r.file} (${r.id}) — part ${r.part}/${r.of}]\n${r.text.trim()}`).join("\n\n");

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
      const q = toQuery(String(a.query ?? ""));
      if (!q) throw new Error("Give a query with real words, or file and part.");
      const rows = await agentDb<Hit[]>("file_search", { uid, q, ids: file ? [file] : only, limit: 6 }, ctx.signal);
      return { text: rows.length ? show(rows) : "Nothing matches. Try other words or synonyms, or read a file from part 1." };
    },
  };
}
