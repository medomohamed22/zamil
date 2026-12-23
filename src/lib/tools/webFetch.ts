/** web_fetch — read a web page (or online PDF) as clean text. */

import { extractHtml, extractPdf, tidy } from "@/lib/extract";
import { safeFetch } from "@/lib/server/safeUrl";
import { looksScanned, readScannedPdf } from "@/lib/server/readPages";
import type { Tool } from "@/lib/agent/types";
import { normalizeUrl } from "@/lib/agent/urls";

const MAX_CHARS = 12_000;

export const webFetchTool: Tool = {
  name: "web_fetch",
  description: "Read a web page or online PDF by URL. For a link the user shares, or the most useful search result. Never guess URLs.",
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
      const pdf = await extractPdf(page.bytes);
      const pages = Number(/(\d+) pages?/.exec(pdf.info ?? "")?.[1] ?? 0);
      // A linked menu or scan: its first pages are read from the pictures.
      const scan = looksScanned(pdf.text, pages) && ctx.spend ? await readScannedPdf(page.bytes, 6, { add: ctx.spend }, ctx.signal).catch(() => null) : null;
      text = scan?.text ?? pdf.text;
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
