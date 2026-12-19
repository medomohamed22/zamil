/**
 * web_search — grounded search through Meta's Responses API (the hosted
 * web_search tool exists only on /responses). Returns a short answer and
 * the sources Meta actually cited; nothing is invented.
 */

import { createResponse } from "@/lib/meta/client";
import { DEFAULT_CHAT_MODEL } from "@/lib/meta/models";
import type { Source, Tool } from "@/lib/agent/types";

interface OutputItem {
  type?: string;
  content?: { type?: string; text?: string; annotations?: { type?: string; url?: string; title?: string }[] }[];
  results?: { url?: string; title?: string }[];
}

/** Text + cited sources from a Responses payload (deduplicated, max 10). */
export function parseSearchOutput(data: { output?: OutputItem[] }): { text: string; sources: Source[] } {
  let text = "";
  const sources: Source[] = [];
  const seen = new Set<string>();
  const add = (url?: string, title?: string) => {
    const u = typeof url === "string" ? url.trim() : "";
    if (!/^https?:\/\//i.test(u) || seen.has(u)) return;
    seen.add(u);
    sources.push({ url: u, title: typeof title === "string" && title.trim() ? title.trim() : u });
  };
  for (const item of data.output ?? []) {
    if (item.type === "message") {
      for (const block of item.content ?? []) {
        if ((block.type === "output_text" || block.type === "text") && typeof block.text === "string") {
          text += block.text;
          for (const a of block.annotations ?? []) if (a.type === "url_citation") add(a.url, a.title);
        }
      }
    } else if (item.type === "web_search_call") {
      for (const r of item.results ?? []) add(r.url, r.title);
    }
  }
  return { text: text.trim(), sources: sources.slice(0, 10) };
}

/* One-hour in-memory cache (per server instance): the same search in the
 * same hour costs nothing. Keyed by the normalized query list. */
const CACHE_TTL_MS = 60 * 60 * 1000;
const cache = new Map<string, { at: number; text: string; sources: Source[] }>();

function cacheKey(queries: string[]): string {
  return queries.map((q) => q.toLowerCase().replace(/\s+/g, " ").trim()).sort().join(" | ");
}

export function clearSearchCache() {
  cache.clear();
}

export const webSearchTool: Tool = {
  name: "web_search",
  description:
    "Search the live web — ONE call per user message, so make it count. Use it for current events, news, prices, schedules, " +
    "recent releases or any fact that may have changed, and whenever the user asks to search. " +
    "Put 1-3 complementary queries in `queries` (different angles of the same question, e.g. the topic + 'latest 2026' + an official source); " +
    "they are all searched in the same call. Write queries in the language that finds the best sources. Cite results inline as [n]. " +
    'Example: {"queries": ["سعر الذهب اليوم في مصر", "gold price Egypt today 21k per gram"], "freshness": "recent"}.',
  parameters: {
    type: "object",
    properties: {
      queries: {
        type: "array",
        items: { type: "string" },
        minItems: 1,
        maxItems: 3,
        description: "1-3 search queries covering the question.",
      },
      query: { type: "string", description: "Single query (same as queries: [query])." },
      freshness: { type: "string", enum: ["any", "recent"], description: "'recent' prefers results from the last weeks." },
    },
    additionalProperties: false,
  },
  maxCallsPerTurn: 1,
  maxResultChars: 10_000,
  preview: (args) => {
    const q = Array.isArray(args.queries) ? (args.queries as unknown[]).map(String) : [String(args.query ?? "")];
    return q.filter(Boolean).join(" · ");
  },
  async run(args, ctx) {
    const raw = Array.isArray(args.queries) ? (args.queries as unknown[]) : [args.query];
    const queries = raw
      .filter((q): q is string => typeof q === "string" && q.trim() !== "")
      .map((q) => q.trim().slice(0, 300))
      .slice(0, 3);
    if (queries.length === 0) throw new Error("web_search needs at least one query.");
    const key = cacheKey(queries);
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return { text: hit.text, sources: hit.sources };

    const recent = args.freshness === "recent";
    const data = await createResponse(
      { apiKey: ctx.apiKey, baseURL: ctx.baseURL },
      {
        // The search brief is simple work: always the cheap model, even on a "smart" turn.
        model: DEFAULT_CHAT_MODEL,
        instructions:
          "You are a research assistant. Search the web for ALL of the queries below in this one turn, then write one combined brief: " +
          "the key facts, numbers and dates, grouped by topic, noting when sources disagree and the date of each time-sensitive fact. " +
          (recent ? "Prefer results from the last few weeks. " : "") +
          "Answer in the language of the first query. Be concise (max ~250 words). State nothing you did not find.",
        input: [{ role: "user", content: queries.map((q, i) => `${i + 1}. ${q}`).join("\n") }],
        tools: [{ type: "web_search" }],
        reasoning: { effort: "low" },
      },
      ctx.signal,
    );
    const { text, sources } = parseSearchOutput(data as { output?: OutputItem[] });
    if (!text) throw new Error("Web search returned no answer.");
    if (cache.size > 500) cache.clear();
    cache.set(key, { at: Date.now(), text, sources });
    return { text, sources };
  },
};
