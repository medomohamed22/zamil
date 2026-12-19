/** create_pdf / create_docx / create_xlsx / create_pptx tools. */

import type { Tool, ToolContext } from "@/lib/agent/types";
import { loadImageBuffer } from "../images";
import { createDocx, createPdf, createPptx, createXlsx, docOptions } from "./documents";

const TABLE_SCHEMA = {
  type: "object",
  description: "Optional table.",
  properties: {
    headers: { type: "array", items: { type: "string" } },
    rows: { type: "array", items: { type: "array", items: { type: "string" } } },
  },
  additionalProperties: false,
};

/** Look-and-feel options shared by all document tools. */
const STYLE_PROPS = {
  accent_color: { type: "string", description: "Brand/accent color as hex, e.g. #1F4E79 (headings, table headers, cover)." },
  cover: {
    type: "object",
    description: "Add a cover page (reports, proposals, CVs, decks).",
    properties: { subtitle: { type: "string" }, author: { type: "string" }, date: { type: "string" } },
    additionalProperties: false,
  },
};

const DOC_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Document title (also used as the file name)." },
    sections: {
      type: "array",
      description: "Content sections in order.",
      items: {
        type: "object",
        properties: {
          heading: { type: "string" },
          paragraphs: { type: "array", items: { type: "string" } },
          bullets: { type: "array", items: { type: "string" } },
          image_id: { type: "string", description: "Optional picture under the section (upload_… or img_…)." },
        },
        additionalProperties: false,
      },
    },
    table: TABLE_SCHEMA,
    ...STYLE_PROPS,
  },
  required: ["title"],
  additionalProperties: false,
};

const COMMON =
  "Write the full content (not a summary of what it would contain) in the user's language. " +
  "After it is created, tell the user in one or two lines what is in it — the download button is shown automatically.";

const titlePreview = (args: Record<string, unknown>) => (typeof args.title === "string" ? args.title : undefined);
const opts = (args: Record<string, unknown>, ctx: ToolContext) => docOptions(args, (id) => loadImageBuffer(ctx, id));

const baseDocumentTools: Tool[] = [
  {
    name: "create_pdf",
    description: `Create a real PDF for the user to download (reports, letters, summaries, CVs). Supports Arabic, a cover page, an accent color, pictures per section, header and page numbers. ${COMMON}`,
    parameters: DOC_SCHEMA,
    preview: titlePreview,
    run: (args, ctx) => createPdf(args, opts(args, ctx)),
  },
  {
    name: "create_docx",
    description: `Create a real, editable Word (.docx) document: cover page, accent color, pictures, header and page numbers; the result is re-read to verify it. ${COMMON}`,
    parameters: DOC_SCHEMA,
    preview: titlePreview,
    run: (args, ctx) => createDocx(args, opts(args, ctx)),
  },
  {
    name: "create_xlsx",
    description:
      "Create a real Excel (.xlsx) workbook. Numbers in cells become real numbers (1,250 → 1250, 15% → percent). " +
      "Use `sheets` for several sheets; set totals: true to add a SUM row. Header row is styled, frozen and filterable. " +
      'Example: {"title": "مصاريف الشهر", "headers": ["البند", "المبلغ"], "rows": [["إيجار", "5000"], ["أكل", "3000"]], "totals": true}. ' +
      COMMON,
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Workbook title (also the file name)." },
        headers: { type: "array", items: { type: "string" } },
        rows: { type: "array", items: { type: "array", items: { type: "string" } } },
        totals: { type: "boolean" },
        table: TABLE_SCHEMA,
        sheets: {
          type: "array",
          maxItems: 10,
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              headers: { type: "array", items: { type: "string" } },
              rows: { type: "array", items: { type: "array", items: { type: "string" } } },
              totals: { type: "boolean" },
            },
            additionalProperties: false,
          },
        },
        accent_color: STYLE_PROPS.accent_color,
      },
      required: ["title"],
      additionalProperties: false,
    },
    preview: titlePreview,
    run: (args, ctx) => createXlsx(args, opts(args, ctx)),
  },
  {
    name: "create_pptx",
    description:
      "Create a real PowerPoint (.pptx). Each slide: title + 3-5 short bullets or text, and optionally a picture (image_id), " +
      "a native chart {type: bar|line|pie, title, labels, series: [{name, values}]}, and speaker notes. Accent color styles the deck. " +
      COMMON,
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Presentation title (title slide and file name)." },
        subtitle: { type: "string" },
        slides: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              bullets: { type: "array", items: { type: "string" } },
              text: { type: "string" },
              image_id: { type: "string" },
              notes: { type: "string", description: "Speaker notes." },
              chart: {
                type: "object",
                properties: {
                  type: { type: "string", enum: ["bar", "line", "pie"] },
                  title: { type: "string" },
                  labels: { type: "array", items: { type: "string" } },
                  series: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: { name: { type: "string" }, values: { type: "array", items: { type: "number" } } },
                      required: ["values"],
                      additionalProperties: false,
                    },
                  },
                },
                required: ["labels", "series"],
                additionalProperties: false,
              },
            },
            additionalProperties: false,
          },
        },
        ...STYLE_PROPS,
      },
      required: ["title"],
      additionalProperties: false,
    },
    preview: titlePreview,
    run: (args, ctx) => createPptx(args, opts(args, ctx)),
  },
];

/** Longest spec kept with a file (bigger specs are not offered for editing). */
export const MAX_SPEC_CHARS = 16_000;

/** Attach {tool, args} to every file a document tool makes (see ProducedFile.spec). */
function withSpec(tool: Tool): Tool {
  return {
    ...tool,
    async run(args, ctx) {
      const result = await tool.run(args, ctx);
      const spec = JSON.stringify({ tool: tool.name, args });
      if (spec.length <= MAX_SPEC_CHARS && result.files) result.files = result.files.map((f) => ({ ...f, spec }));
      return result;
    },
  };
}

export const documentTools: Tool[] = baseDocumentTools.map(withSpec);
