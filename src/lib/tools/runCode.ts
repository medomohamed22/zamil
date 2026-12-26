/**
 * run_code: Python or JavaScript on the user's own device (free, and it sees
 * the files they attached). Exact math, data analysis and text processing in
 * ONE call instead of long tool chains. Nothing runs on our servers.
 *
 * Files the code writes to /tmp/out are returned (images are shown in the
 * chat, others as downloads).
 */

import type { ProducedFile, ProducedImage, Tool, ToolContext } from "@/lib/agent/types";
import { askBrowser } from "./clientTool";
import { finalizeImageBuffer, newImageId } from "./images";

const MAX_OUTPUT = 8_000;

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml",
  csv: "text/csv", txt: "text/plain", json: "application/json", md: "text/markdown", html: "text/html",
  pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** The first run downloads Python to the device. */
const BROWSER_WAIT_MS = 85_000;

const clip = (s: string) => (s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT)}\n…[output truncated]` : s);
const NAME = /^[\p{L}\p{N}_.\- ]{1,80}$/u;

/** Files the code wrote: pictures go to the chat, the rest become downloads. */
async function collect(ctx: ToolContext, found: { name: string; buf: Buffer }[]): Promise<{ images: ProducedImage[]; files: ProducedFile[] }> {
  const images: ProducedImage[] = [];
  const files: ProducedFile[] = [];
  for (const { name, buf } of found) {
    const ext = name.split(".").pop()?.toLowerCase() ?? "";
    if (["png", "jpg", "jpeg", "webp"].includes(ext)) {
      const sharp = (await import("sharp")).default;
      const meta = await sharp(buf).metadata();
      images.push(await finalizeImageBuffer(ctx, newImageId(), buf, `output of run_code: ${name}`, { width: meta.width ?? 800, height: meta.height ?? 600 }));
    } else {
      files.push({ name, mime: MIME[ext] ?? "application/octet-stream", base64: buf.toString("base64"), size: buf.length });
    }
  }
  return { images, files };
}

export function browserCodeTool(uid: string): Tool {
  return {
    name: "run_code",
    description:
      "Run Python 3 or plain JavaScript on the user's device and get stdout, errors and any files written to /tmp/out. " +
      "Use it for exact calculations, statistics, data analysis of numbers or CSV text, simulations, text processing. If the user asked for a drawing of the numbers, print them and then call the chart tool (extras group). " +
      "print() the results. Python has the standard library, numpy, pandas and openpyxl, nothing else. Files the user attached (Excel, CSV, JSON, text) are in /tmp/in/ with their own names: read those for exact analysis of the whole file, starting with os.listdir('/tmp/in'). JavaScript has no imports. " +
      'Example: {"language": "python", "code": "import statistics as s\\nxs=[12,15,9,17]\\nprint(s.mean(xs), s.stdev(xs))"}.',
    parameters: {
      type: "object",
      properties: {
        language: { type: "string", enum: ["python", "javascript"] },
        code: { type: "string", maxLength: 30_000, description: "Complete program; print results. Save files to /tmp/out/ to return them." },
      },
      required: ["language", "code"],
      additionalProperties: false,
    },
    maxCallsPerTurn: 3,
    maxResultChars: 9_000,
    preview: (a) => `${a.language}: ${String(a.code ?? "").split("\n")[0].slice(0, 70)}`,
    async run(a, ctx) {
      const code = String(a.code ?? "");
      if (!code.trim()) throw new Error("code is required.");
      const js = a.language === "javascript";
      const r = await askBrowser(uid, { code, ...(js ? { kind: "js" as const } : {}) }, ctx, js ? 30_000 : BROWSER_WAIT_MS);
      if (!r) throw new Error("This device couldn't run the code. Solve it another way: the calculate tool, or the document text in the chat.");
      const found = (r.files ?? []).slice(0, 6).filter((f) => NAME.test(f.name)).map((f) => ({ name: f.name, buf: Buffer.from(f.base64, "base64") }));
      const { images, files } = await collect(ctx, found);
      const text = [
        r.ok ? "finished" : "failed",
        r.stdout ? `stdout:\n${clip(r.stdout)}` : "stdout: (empty — did you print the result?)",
        r.stderr ? `stderr:\n${clip(r.stderr)}` : "",
        found.length ? `files returned: ${found.map((f) => f.name).join(", ")}` : "",
      ].filter(Boolean).join("\n");
      return { text, ...(images.length ? { images } : {}), ...(files.length ? { files } : {}) };
    },
  };
}
