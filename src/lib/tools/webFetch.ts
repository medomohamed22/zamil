/** web_fetch — read a web page (or online PDF) as clean text. */

import { extractHtml, extractPdf, tidy } from "@/lib/extract";
import { safeFetch } from "@/lib/server/safeUrl";
import type { Tool } from "@/lib/agent/types";
import { normalizeUrl } from "@/lib/agent/urls";

const MAX_CHARS = 12_000;

export const webFetchTool: Tool = {
  name: "web_fetch",
  description:
    "Read the content of a specific web page or online PDF by URL and return its main text. " +
    "Call this when the user shares a link or asks about a page, or to read a promising search result in full. " +
    "Do not guess URLs; use ones from the user or from search results.",
  parameters: {
    type: "object",
    properties: { url: { type: "string", description: "Full http(s) URL." } },
    required: ["url"],
    additionalProperties: false,
  },
  maxResultChars: 12_000,
  maxCallsPerTurn: 3,
  preview: (args) => (typeof args.url === "string" ? args.url : undefined),
  async run(args, ctx) {
    const raw = typeof args.url === "string" ? args.url.trim() : "";
    if (!raw) throw new Error("url is required.");
    // After reading the user's apps (mail, files…), a page or email could try to make the
    // agent send that data out inside a URL. Then only URLs the user gave or a search returned can be opened.
    if (ctx.privateDataSeen && !ctx.trustedUrls?.has(normalizeUrl(raw))) {
      throw new Error("Blocked for privacy: after reading the user's apps, only links the user wrote or a search returned can be opened.");
    }
    const page = await safeFetch(raw, { signal: ctx.signal });
    const type = page.contentType.toLowerCase();
    let title: string | undefined;
    let text: string;
    if (type.includes("pdf") || page.url.toLowerCase().endsWith(".pdf")) {
      text = (await extractPdf(page.bytes)).text;
    } else {
      const decoded = new TextDecoder("utf-8", { fatal: false }).decode(page.bytes);
      if (type.includes("html") || /^\s*<(!doctype|html)/i.test(decoded)) {
        const r = extractHtml(decoded, page.url);
        title = r.title;
        text = r.text;
      } else {
        text = tidy(decoded);
      }
    }
    if (!text) throw new Error("The page had no readable text (it may need JavaScript or a login).");
    const clipped = text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS)}\n…[page truncated]` : text;
    return {
      text: `URL: ${page.url}\n${title ? `Title: ${title}\n` : ""}\n${clipped}`,
      sources: [{ title: title || page.url, url: page.url }],
    };
  },
};
