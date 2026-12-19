/**
 * Tool registry. To add a tool: write it (see Tool in lib/agent/types.ts)
 * and list it here — the loop, the system prompt and the UI pick it up.
 */

import type { Tool } from "@/lib/agent/types";
import { documentTools } from "./documents";
import { draftEmailTool } from "./draftEmail";
import { editImageTool, generateImageTool } from "./images";
import { calculateTool } from "./calculate";
import { loadSkillTool } from "./loadSkill";
import { todoTool } from "./todo";
import { webFetchTool } from "./webFetch";
import { webSearchTool } from "./webSearch";

export interface ToolOptions {
  webSearch: boolean;
}

export function buildTools(opts: ToolOptions): Tool[] {
  return [
    ...(opts.webSearch ? [webSearchTool, webFetchTool] : []),
    generateImageTool,
    editImageTool,
    ...documentTools,
    draftEmailTool,
    calculateTool,
    todoTool,
    loadSkillTool,
  ];
}
