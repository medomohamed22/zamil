/** create_pdf / create_docx / create_xlsx / create_pptx tools. */

import { randomBytes } from "node:crypto";
import type { Tool, ToolContext } from "@/lib/agent/types";
import { validateArgs } from "@/lib/agent/validate";
import { lasting } from "../layers";
import { applyPatch, PATCH_PROPS, type Patch } from "../patch";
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
    description: "A cover page. Only for long reports and proposals; never for a CV, invoice, contract, letter, price list or anything that should be one page.",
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
          table: { ...TABLE_SCHEMA, description: "A table under this section. Never write a table as text with | or dashes." },
          image_id: { type: "string", description: "Picture or chart under the section (upload_… or img_…; make a chart with the chart tool first)." },
        },
        additionalProperties: false,
      },
    },
    table: { ...TABLE_SCHEMA, description: "A table at the very end of the document." },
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
    description: `Create a real PDF for the user to download (reports, letters, summaries, CVs). Supports Arabic, a cover page, an accent color, pictures per section, header and page numbers. Example section: {"heading": "الأسعار", "paragraphs": ["الأسعار شاملة الضريبة."], "table": {"headers": ["الصنف", "السعر"], "rows": [["كرسي", "850"]]}}. ${COMMON}`,
    parameters: {
      ...DOC_SCHEMA,
      properties: {
        ...DOC_SCHEMA.properties,
        one_page: { type: "boolean", description: "The user asked for one page: the text is set smaller until it fits. Keep it short too." },
        certificate: {
          type: "object",
          description: "For a certificate of any kind: a framed landscape page. Use it instead of sections; title is the big heading (شهادة تقدير).",
          properties: { intro: { type: "string", description: "The line above the name." }, name: { type: "string" }, text: { type: "string", description: "What it is for, 1-2 sentences." }, signed_by: { type: "string" }, date: { type: "string" } },
          required: ["name", "text"],
          additionalProperties: false,
        },
      },
    },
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
      "A cell that starts with = is a live formula (=C2*D2, =SUM(C2:C40), =SUM('المبيعات'!E2:E200)): use formulas for every calculated cell. The headers are row 1 and data starts at row 2 in every sheet; there is no title row. " +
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
      "Create a real PowerPoint (.pptx). Each slide: title + 3-5 short bullets or text, and where it helps a picture (image_id), " +
      "a native chart (give at least one slide a chart when the topic has numbers) {type: bar|line|pie, title, labels, series: [{name, values}]}, and speaker notes. Accent color styles the deck. " +
      'Example slide: {"title": "المبيعات زادت 25%", "bullets": ["ديسمبر أعلى شهر"], "chart": {"type": "bar", "labels": ["نوفمبر", "ديسمبر"], "series": [{"name": "ألف جنيه", "values": [120, 150]}]}, "notes": "نبدأ بالخبر الجيد…"}. ' +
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

/** Longest content sent back with the chat; a longer document is read with edit_made_file (read). */
export const MAX_SPEC_CHARS = 16_000;

const newDocId = () => `doc_${randomBytes(6).toString("hex")}`;

/** Attached photos live only in their message: keep a copy, so the document can be made again tomorrow. */
async function lastingPictures(v: unknown, ctx: ToolContext): Promise<unknown> {
  if (Array.isArray(v)) return Promise.all(v.map((x) => lastingPictures(x, ctx)));
  if (!v || typeof v !== "object") return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) out[k] = k === "image_id" && typeof x === "string" ? await lasting(ctx, x).catch(() => x) : await lastingPictures(x, ctx);
  return out;
}

/** Keep the content of every document under an id, so a later change touches only what was asked (see edit_made_file). */
function withSpec(tool: Tool): Tool {
  return {
    ...tool,
    async run(args, ctx) {
      const result = await tool.run(args, ctx);
      if (result.files?.length) {
        const id = newDocId();
        const kept = (await lastingPictures(args, ctx)) as Record<string, unknown>;
        ctx.made.keepFile(id, { tool: tool.name, args: kept });
        const full = JSON.stringify({ id, tool: tool.name, args: kept });
        const spec = full.length <= MAX_SPEC_CHARS ? full : JSON.stringify({ id, tool: tool.name, note: "long: see it with edit_made_file read" });
        result.files = result.files.map((f) => ({ ...f, spec }));
        result.text += ` Its id is ${id}: change it later with edit_made_file.`;
      }
      return result;
    },
  };
}

const makers = baseDocumentTools.map(withSpec);

const editMadeFileTool: Tool = {
  name: "edit_made_file",
  description:
    "Change a PDF, Word, Excel or PowerPoint file made here (doc_… in its file spec), giving only what changes; everything else stays exactly as it was. Use it for every change to such a file, instead of writing the file again. " +
    "All changes in one call. read shows the current content (when the spec in the chat is missing or long). A file the user attached is changed with the edit_files tools. " +
    'Example: {"id": "doc_0123456789ab", "replace": [{"find": "850", "replace": "900"}], "remove": ["sections[3]"]}.',
  maxResultChars: 40_000,
  parameters: {
    type: "object",
    properties: { id: { type: "string", description: "doc_…" }, ...PATCH_PROPS, read: { type: "boolean" } },
    required: ["id"],
    additionalProperties: false,
  },
  preview: (a) => (a.replace as { replace?: string }[] | undefined)?.[0]?.replace,
  async run(a, ctx) {
    const made = await ctx.made.file(String(a.id));
    const maker = made && makers.find((t) => t.name === made.tool);
    if (!made || !maker) throw new Error("That file is no longer kept (30 days). If its content is in this chat, make it again from that content.");
    if (a.read === true) return { text: JSON.stringify(made.args) };
    const args = applyPatch(made.args, a as Patch);
    const wrong = validateArgs(maker, args);
    if (wrong) throw new Error(`The file would no longer be valid: ${wrong}. Fix the change and call again.`);
    const r = await maker.run(args, ctx);
    return { ...r, text: `Changed; the new version replaces the earlier one. ${r.text} Say in one line what changed.` };
  },
};

export const documentTools: Tool[] = [...makers, editMadeFileTool];
