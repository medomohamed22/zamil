/**
 * web_search — grounded search through Meta's Responses API (the hosted
 * web_search tool exists only on /responses). Returns a short answer and
 * the sources Meta actually cited; nothing is invented.
 */

import { createResponse } from "@/lib/meta/client";
import { DEFAULT_CHAT_MODEL } from "@/lib/meta/models";
import type { Source, Tool } from "@/lib/agent/types";
import { createHash } from "node:crypto";
import { billed, usageMicros } from "@/lib/ai/chat";
import { DRIVER_MODEL } from "@/lib/ai/models";
import { CLAUDE_SEARCH_MICROS, META_SEARCH_MICROS } from "@/lib/ai/pricing";
import { claudeSearch } from "@/lib/claude/client";
import { dbConfigured, piDb } from "@/lib/server/pi";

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

type Entry = { at: number; text: string; sources: Source[] };
const sharedKey = (key: string) => `search:${createHash("sha256").update(key).digest("hex").slice(0, 32)}`;

async function sharedGet(key: string): Promise<Entry | null> {
  if (!dbConfigured()) return null;
  const r = await piDb<{ value?: Entry } | null>("kv_get", { key: sharedKey(key) }).catch(() => null);
  const e = r?.value;
  return e && typeof e.text === "string" && Array.isArray(e.sources) && Date.now() - e.at < CACHE_TTL_MS ? e : null;
}

async function sharedPut(key: string, value: Entry): Promise<void> {
  if (dbConfigured()) await piDb("kv_put", { key: sharedKey(key), value }).catch(() => {});
}

export function clearSearchCache() {
  cache.clear();
}

/** "[site](url)" → "[3]" when the source has a number, otherwise just the site's name. */
export function citeLinks(text: string, list: { n: number; url: string }[]): string {
  return text.replace(/\s*\[(\d+)\](?!\()/g, "").replace(/\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)/g, (_, name: string, url: string) => {
    const s = list.find((x) => x.url === url);
    return s ? `[${s.n}]` : name ? `(${name})` : "";
  });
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
    // Research needs to know which page each fact came from.
    const linked = args.linked === true;
    const key = cacheKey(linked ? [...queries, "#linked"] : [...queries, "#v2"]);
    /** Links become the reply's [n] numbers: shorter to read, and each fact keeps its source. */
    const give = (e: { text: string; sources: Source[] }) => ({ text: linked ? e.text : citeLinks(e.text, ctx.cite?.(e.sources) ?? []), sources: e.sources });
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return give(hit);
    // Shared by every server instance and user: the same question within the hour is free for all.
    const shared = await sharedGet(key);
    if (shared) {
      cache.set(key, shared);
      return give(shared);
    }
    await ctx.consumeQuota?.("search");

    const recent = args.freshness === "recent";
    const instructions =
          `You are a research assistant. Run exactly one web search per query below (${queries.length} in total, never more: each search costs money), then write one combined brief: ` +
          "the key facts, numbers and dates, grouped by topic, noting when sources disagree and the date of each time-sensitive fact. " +
          (recent ? "Prefer results from the last few weeks. " : "") +
          "Answer in the language of the first query. Be concise (max ~250 words). State nothing you did not find." +
" Right after every fact or number put its source as a markdown link: [site name](full URL)." +
          (linked ? " Don't search again for facts you couldn't find: say they are missing." : "");
    const input = queries.map((q, i) => `${i + 1}. ${q}`).join("\n");
    const viaMeta = async () => {
      const data = (await createResponse(
        { apiKey: ctx.apiKey, baseURL: ctx.baseURL },
        // The search brief is simple work: always the cheap model, even on a "smart" turn.
        { model: DEFAULT_CHAT_MODEL, instructions, input: [{ role: "user", content: input }], tools: [{ type: "web_search" }], reasoning: { effort: "low" } },
        ctx.signal,
      )) as { output?: OutputItem[]; usage?: { input_tokens?: number; output_tokens?: number } };
      const calls = Math.max(1, (data.output ?? []).filter((o) => o.type === "web_search_call").length);
      const u = { prompt_tokens: data.usage?.input_tokens, completion_tokens: data.usage?.output_tokens };
      ctx.spend?.("search:meta", META_SEARCH_MICROS * calls + usageMicros(DEFAULT_CHAT_MODEL, u), calls, billed(DEFAULT_CHAT_MODEL, u));
      return parseSearchOutput(data);
    };
    const viaClaude = async () => {
      const r = await claudeSearch(DRIVER_MODEL, instructions, input, ctx.signal);
      ctx.spend?.("search:claude", CLAUDE_SEARCH_MICROS * r.searches + usageMicros(DRIVER_MODEL, r.usage), r.searches, billed(DRIVER_MODEL, r.usage));
      return r;
    };
    // The chosen provider first; the other one if it fails (Claude only when its key is set).
    const claudeReady = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
    const order = ctx.search?.provider === "claude" ? [viaClaude, viaMeta] : claudeReady ? [viaMeta, viaClaude] : [viaMeta];
    let found: { text: string; sources: Source[] } | null = null;
    let lastError: unknown;
    for (const run of order) {
      try {
        found = await run();
        if (found.text) break;
      } catch (err) {
        if (ctx.signal?.aborted) throw err;
        lastError = err;
      }
    }
    if (!found && lastError) throw lastError;
    const { text } = found ?? { text: "" };
    // Links written in the text count as sources too (not every provider lists them separately).
    const sources = [...(found?.sources ?? [])];
    for (const m of text.matchAll(/\[([^\]\n]{1,120})\]\((https?:\/\/[^\s)]+)\)/g)) {
      if (sources.length < 16 && !sources.some((s) => s.url === m[2])) sources.push({ title: m[1], url: m[2] });
    }
    if (!text) throw new Error("Web search returned no answer.");
    if (cache.size > 500) cache.clear();
    const entry = { at: Date.now(), text, sources };
    cache.set(key, entry);
    void sharedPut(key, entry);
    return give(entry);
  },
};
