/**
 * Skills registry — Group 1 (v7).
 * The model sees each skill's id + description (the trigger text). To add a
 * skill, write its handler and add it to SKILLS; the catalog prompt, the
 * function-calling loop and the route pick it up automatically.
 */

import { createDocx, createPdf, createPptx, createXlsx } from "./documents";
import { webSearchSkill } from "./search";
import type { SkillDef } from "./types";

const DOC_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Document title." },
    sections: {
      type: "array",
      description: "Content sections in order.",
      items: {
        type: "object",
        properties: {
          heading: { type: "string", description: "Section heading (optional)." },
          paragraphs: {
            type: "array",
            items: { type: "string" },
            description: "Full paragraphs of text.",
          },
          bullets: {
            type: "array",
            items: { type: "string" },
            description: "Bullet points.",
          },
        },
        additionalProperties: false,
      },
    },
    table: {
      type: "object",
      description: "Optional table.",
      properties: {
        headers: { type: "array", items: { type: "string" } },
        rows: { type: "array", items: { type: "array", items: { type: "string" } } },
      },
      additionalProperties: false,
    },
  },
  required: ["title"],
  additionalProperties: false,
};

export const SKILLS: SkillDef[] = [
  webSearchSkill,
  {
    id: "create_pdf",
    name: "Create PDF",
    description:
      "Create a real PDF file and return it to the user as a download. " +
      "Call this when the user asks for a PDF file, a report, or a document as PDF. " +
      "Provide the title and the full content as sections (heading, paragraphs, bullets) and optionally a table. " +
      "Write the content in the user's language. Do NOT just describe the file — call the skill so the file is actually produced.",
    parameters: DOC_SCHEMA,
    handler: createPdf,
  },
  {
    id: "create_docx",
    name: "Create Word document",
    description:
      "Create a real Word (.docx) file and return it to the user as a download. " +
      "Call this when the user asks for a Word file, a .docx, or an editable document. " +
      "Provide the title and the full content as sections (heading, paragraphs, bullets) and optionally a table. " +
      "Write the content in the user's language. Do NOT just describe the file — call the skill so the file is actually produced.",
    parameters: DOC_SCHEMA,
    handler: createDocx,
  },
  {
    id: "create_xlsx",
    name: "Create Excel spreadsheet",
    description:
      "Create a real Excel (.xlsx) spreadsheet and return it to the user as a download. " +
      "Call this when the user asks for an Excel file, a spreadsheet, or a table of data as a file. " +
      "Provide a title and either a table {headers, rows} or top-level headers + rows. " +
      "Write headers and values in the user's language. Do NOT just describe the file — call the skill so the file is actually produced.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Spreadsheet title." },
        headers: {
          type: "array",
          items: { type: "string" },
          description: "Column headers.",
        },
        rows: {
          type: "array",
          items: { type: "array", items: { type: "string" } },
          description: "Data rows, one array per row.",
        },
        table: {
          type: "object",
          description: "Alternative to headers+rows.",
          properties: {
            headers: { type: "array", items: { type: "string" } },
            rows: { type: "array", items: { type: "array", items: { type: "string" } } },
          },
          additionalProperties: false,
        },
      },
      required: ["title"],
      additionalProperties: false,
    },
    handler: createXlsx,
  },
  {
    id: "create_pptx",
    name: "Create PowerPoint presentation",
    description:
      "Create a real PowerPoint (.pptx) presentation and return it to the user as a download. " +
      "Call this when the user asks for a presentation, slides, or a .pptx file. " +
      "Provide a title and slides: each slide has a title and bullet points (or a short text). " +
      "The first slide is a title slide; keep each slide short (at most ~6 bullets). " +
      "Write the content in the user's language. Do NOT just describe the presentation — call the skill so the file is actually produced.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Presentation title." },
        slides: {
          type: "array",
          description: "Slides in order (after the title slide).",
          items: {
            type: "object",
            properties: {
              title: { type: "string", description: "Slide title." },
              bullets: {
                type: "array",
                items: { type: "string" },
                description: "Bullet points on the slide.",
              },
              text: { type: "string", description: "Short paragraph instead of bullets." },
            },
            additionalProperties: false,
          },
        },
      },
      required: ["title"],
      additionalProperties: false,
    },
    handler: createPptx,
  },
];

/** The skill catalog text appended to the system prompt (model-visible).
 * This is the ONLY place that tells the model about tools — it is appended
 * only on paths that actually offer function calling, so a tool-less
 * fallback never promises the model tools it does not have. */
export function skillCatalogPrompt(): string {
  const lines = SKILLS.map(
    (s) => `- ${s.id} — ${s.name}: ${s.description}`,
  );
  return (
    `TOOLS YOU CAN CALL (function calling):\n${lines.join("\n")}` +
    "\n\nWhen the user asks for a file — a PDF, Word document, Excel spreadsheet, " +
    "or PowerPoint presentation — CALL the matching tool with the full content and " +
    "produce the file; never just describe what the file would contain. When the " +
    "user asks about current events, recent news, prices, or anything that may have " +
    "changed, call web_search FIRST and use what it returns. After a tool produces " +
    "a file, tell the user the file is ready to download and summarize what is in it."
  );
}
