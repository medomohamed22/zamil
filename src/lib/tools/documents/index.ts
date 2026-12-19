/** create_pdf / create_docx / create_xlsx / create_pptx tools. */

import type { Tool } from "@/lib/agent/types";
import { createDocx, createPdf, createPptx, createXlsx } from "./documents";

const TABLE_SCHEMA = {
  type: "object",
  description: "Optional table.",
  properties: {
    headers: { type: "array", items: { type: "string" } },
    rows: { type: "array", items: { type: "array", items: { type: "string" } } },
  },
  additionalProperties: false,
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
        },
        additionalProperties: false,
      },
    },
    table: TABLE_SCHEMA,
  },
  required: ["title"],
  additionalProperties: false,
};

const COMMON =
  "Write the full content (not a summary of what it would contain) in the user's language. " +
  "After it is created, tell the user in one or two lines what is in it — the download button is shown automatically.";

const titlePreview = (args: Record<string, unknown>) =>
  typeof args.title === "string" ? args.title : undefined;

export const documentTools: Tool[] = [
  {
    name: "create_pdf",
    description: `Create a real PDF file for the user to download (reports, letters, summaries). Supports Arabic. ${COMMON}`,
    parameters: DOC_SCHEMA,
    preview: titlePreview,
    run: (args) => createPdf(args),
  },
  {
    name: "create_docx",
    description: `Create a real, editable Word (.docx) document for the user to download. ${COMMON}`,
    parameters: DOC_SCHEMA,
    preview: titlePreview,
    run: (args) => createDocx(args),
  },
  {
    name: "create_xlsx",
    description: `Create a real Excel (.xlsx) spreadsheet for the user to download. Give headers and rows. ${COMMON}`,
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Sheet title (also the file name)." },
        headers: { type: "array", items: { type: "string" } },
        rows: { type: "array", items: { type: "array", items: { type: "string" } } },
        table: TABLE_SCHEMA,
      },
      required: ["title"],
      additionalProperties: false,
    },
    preview: titlePreview,
    run: (args) => createXlsx(args),
  },
  {
    name: "create_pptx",
    description: `Create a real PowerPoint (.pptx) presentation for the user to download. Keep each slide short (at most 6 bullets). ${COMMON}`,
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Presentation title (title slide and file name)." },
        slides: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              bullets: { type: "array", items: { type: "string" } },
              text: { type: "string" },
            },
            additionalProperties: false,
          },
        },
      },
      required: ["title"],
      additionalProperties: false,
    },
    preview: titlePreview,
    run: (args) => createPptx(args),
  },
];
