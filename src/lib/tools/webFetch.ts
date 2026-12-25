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
    const video = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i.exec(raw)?.[1];
    if (video) return youtube(video, ctx.signal);
    const page = await safeFetch(raw, { signal: ctx.signal }).catch((e: unknown) => {
      if (/getaddrinfo|ENOTFOUND|EBUSY|EAI_AGAIN/.test(e instanceof Error ? e.message : "")) throw new Error("There is no website at this address (check the spelling). Say it simply, without technical codes.");
      throw e;
    });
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

/** What a video page says about itself. Its speech can't be read, and the model must say so. */
async function youtube(id: string, signal?: AbortSignal) {
  const url = `https://www.youtube.com/watch?v=${id}`;
  const about = await safeFetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, { signal })
    .then((p) => JSON.parse(new TextDecoder().decode(p.bytes)) as { title?: string; author_name?: string })
    .catch(() => null);
  if (!about?.title) throw new Error("This video doesn't exist or is private.");
  const html = await safeFetch(url, { signal }).then((p) => new TextDecoder().decode(p.bytes)).catch(() => "");
  const pick = (re: RegExp) => {
    const m = re.exec(html)?.[1];
    try {
      return m ? (JSON.parse(`"${m}"`) as string) : "";
    } catch {
      return "";
    }
  };
  const description = pick(/"shortDescription":"((?:[^"\\]|\\.)*)"/).slice(0, 6_000);
  const seconds = Number(pick(/"lengthSeconds":"(\d+)"/));
  return {
    text: `YouTube video: ${about.title}\nChannel: ${about.author_name ?? ""}${seconds ? `\nLength: ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : ""}\n${description ? `Description:\n${description}` : "No description could be read."}\n\n[Only this information is available, not what is said in the video. Summarise from it (one web_search may add more) and say so in one short line. Don't offer to connect YouTube.]`,
    sources: [{ title: about.title, url }],
  };
}
