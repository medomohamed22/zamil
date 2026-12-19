/**
 * web_search — grounded search through Meta's Responses API (the hosted
 * web_search tool exists only on /responses). Returns a short answer and
 * the sources Meta actually cited; nothing is invented.
 */

import { createResponse } from "@/lib/meta/client";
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

export const webSearchTool: Tool = {
  name: "web_search",
  description:
    "Search the live web. Call this FIRST for current events, news, prices, schedules, recent releases, " +
    "or any fact that may have changed recently, and whenever the user asks you to search or check online. " +
    "Write the query in the language that will find the best results. Cite results inline as [n].",
  parameters: {
    type: "object",
    properties: {
      query: { type: "string", description: "The search query." },
    },
    required: ["query"],
    additionalProperties: false,
  },
  preview: (args) => (typeof args.query === "string" ? args.query : undefined),
  async run(args, ctx) {
    const query = typeof args.query === "string" ? args.query.trim() : "";
    if (!query) throw new Error("web_search needs a query.");
    if (query.length > 500) throw new Error("The search query is too long (max 500 characters).");
    const data = await createResponse(
      { apiKey: ctx.apiKey, baseURL: ctx.baseURL },
      {
        model: ctx.model,
        instructions:
          "You are a research assistant. Search the web for the query and answer with the key facts, " +
          "dates and numbers, concisely, in the language of the query. Do not state anything you did not find.",
        input: [{ role: "user", content: query }],
        tools: [{ type: "web_search" }],
        reasoning: { effort: "low" },
      },
      ctx.signal,
    );
    const { text, sources } = parseSearchOutput(data as { output?: OutputItem[] });
    if (!text) throw new Error("Web search returned no answer.");
    return { text, sources };
  },
};
