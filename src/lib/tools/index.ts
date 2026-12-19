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
import { memoryForgetTool, memorySaveTool } from "./memory";
import { generateVideoTool } from "./video";
import { todoTool } from "./todo";
import { webFetchTool } from "./webFetch";
import { webSearchTool } from "./webSearch";

export interface ToolOptions {
  webSearch: boolean;
  /** Memory tools are offered only when the user has memory turned on. */
  memory?: boolean;
}

export function buildTools(opts: ToolOptions): Tool[] {
  return [
    ...(opts.webSearch ? [webSearchTool, webFetchTool] : []),
    generateImageTool,
    editImageTool,
    generateVideoTool,
    ...documentTools,
    draftEmailTool,
    calculateTool,
    todoTool,
    loadSkillTool,
    ...(opts.memory ? [memorySaveTool, memoryForgetTool] : []),
  ];
}
