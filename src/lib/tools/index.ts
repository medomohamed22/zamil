/**
 * Tool registry. Core tools are always offered; specialised groups are
 * switched on with load_tools (or preloaded by a cheap keyword router), so
 * the model sees a short, accurate tool list and the prompt stays small.
 * The ORDER of core tools never changes, which keeps the prompt prefix
 * cacheable across requests.
 */

import type { ToolGroup } from "@/lib/agent/loop";
import type { Tool } from "@/lib/agent/types";
import { calculateTool } from "./calculate";
import { documentTools } from "./documents";
import { draftEmailTool } from "./draftEmail";
import { imageEditTools } from "./imageEdit";
import { editImageTool, generateImageTool } from "./images";
import { loadSkillTool } from "./loadSkill";
import { memoryForgetTool, memorySaveTool } from "./memory";
import { todoTool } from "./todo";
import { generateVideoTool } from "./video";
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
    ...documentTools,
    draftEmailTool,
    calculateTool,
    todoTool,
    loadSkillTool,
    ...(opts.memory ? [memorySaveTool, memoryForgetTool] : []),
  ];
}

export function buildToolGroups(): ToolGroup[] {
  return [
    {
      name: "image_editing",
      description:
        "precise Photoshop-like edits: write Arabic/English text on images with real fonts, shapes, logos/overlays, crop/resize to social sizes, adjust colors, collages, layered designs (posters, posts, ads), and view_image to check results",
      tools: imageEditTools,
    },
    { name: "video", description: "generate short video clips (slow, costly; only when asked for a video)", tools: [generateVideoTool] },
  ];
}

/**
 * Cheap keyword router (no model call): preload tool groups when the
 * request clearly needs them, saving a load_tools step.
 */
export function routeGroups(text: string, hasImages: boolean): string[] {
  const t = text.toLowerCase();
  const groups: string[] = [];
  const design =
    /(اكتب|حط|ضيف|أضف|اضف).{0,20}(على|ع)\s*(الصور|صور)|بوستر|بوست|تصميم|اعلان|إعلان|لوجو|شعار|غلاف|ثمبنيل|كولاج|قص|كبر|صغر|مقاس|ستوري|خلفية|سطوع|تباين|أبيض وأسود|poster|design|banner|flyer|thumbnail|caption|logo|overlay|crop|resize|collage|watermark|text on|add text/;
  if (design.test(t) || (hasImages && /(عدل|عدّل|غير|غيّر|اكتب|حط|edit|change|put|write)/.test(t))) groups.push("image_editing");
  if (/فيديو|ريل|انيميشن|أنيميشن|video|clip|reel|animation/.test(t)) groups.push("video");
  return groups;
}
