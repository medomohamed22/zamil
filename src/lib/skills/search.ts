/**
 * web_search skill — live grounded search via Meta's Responses API.
 * The handler calls runWebSearch (Responses API + web_search tool) and
 * returns the answer text plus cited sources for the final reply.
 */

import { runWebSearch } from "../ai/meta";
import type { SkillDef, SkillResult } from "./types";

export const webSearchSkill: SkillDef = {
  id: "web_search",
  name: "Web search",
  description:
    "Search the live web for current or recent information and return a concise summary with cited sources. " +
    "Call this FIRST when the user asks about current events, recent news, prices, or any fact that may have changed " +
    "since the model's knowledge, or when the user explicitly asks to search the web. " +
    "Arguments: {\"query\": \"the search query, in the user's language\"}.",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "The search query, in the user's language.",
      },
    },
    required: ["query"],
    additionalProperties: false,
  },
  handler: async (args, ctx): Promise<SkillResult> => {
    const query = typeof args.query === "string" ? args.query.trim() : "";
    if (!query) throw new Error("web_search needs a query.");
    if (query.length > 500) throw new Error("Search query is too long.");
    const { text, sources } = await runWebSearch({
      query,
      apiKey: ctx.apiKey,
      model: ctx.model,
      thinking: ctx.thinking,
      baseURL: ctx.baseURL,
    });
    return { text, sources };
  },
};
