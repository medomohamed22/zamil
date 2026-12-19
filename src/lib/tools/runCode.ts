/**
 * run_code — execute Python or JavaScript in an isolated Vercel Sandbox
 * (Firecracker microVM). Exact math, data analysis, text processing and
 * file conversion in ONE call instead of long tool chains (CodeAct).
 *
 * Safety: a fresh VM per call, no network unless packages must be
 * installed, hard time limits, output size caps. Files the code writes to
 * /tmp/out are returned (images are shown in the chat, others as downloads).
 * Auth: Vercel OIDC (automatic on Vercel; locally VERCEL_OIDC_TOKEN).
 */

import type { ProducedFile, ProducedImage, Tool } from "@/lib/agent/types";
import { rateLimit } from "@/lib/server/rateLimit";
import { finalizeImageBuffer, newImageId } from "./images";

const MAX_OUTPUT = 8_000;
const RUN_TIMEOUT_MS = 60_000;
const SERVER_KEY_RUNS_PER_DAY = 20;

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml",
  csv: "text/csv", txt: "text/plain", json: "application/json", md: "text/markdown", html: "text/html",
  pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export function sandboxAvailable(): boolean {
  return Boolean(process.env.VERCEL || process.env.VERCEL_OIDC_TOKEN || process.env.VERCEL_TOKEN);
}

export const runCodeTool: Tool = {
  name: "run_code",
  description:
    "Run Python 3 or JavaScript (Node) code in a secure sandbox and get stdout, errors and any files written to /tmp/out. " +
    "Use it for exact calculations, statistics, data analysis of numbers or CSV text, simulations, text processing, generating files or plots. " +
    "print() the results. Python has the standard library; list extra pip packages in `packages` only if really needed (slower). " +
    'Example: {"language": "python", "code": "import statistics as s\\nxs=[12,15,9,17]\\nprint(s.mean(xs), s.stdev(xs))"}.',
  parameters: {
    type: "object",
    properties: {
      language: { type: "string", enum: ["python", "javascript"] },
      code: { type: "string", description: "Complete program; print results. Save files to /tmp/out/ to return them." },
      packages: { type: "array", items: { type: "string" }, maxItems: 4, description: "Optional pip/npm packages, e.g. ['pandas','matplotlib']." },
    },
    required: ["language", "code"],
    additionalProperties: false,
  },
  maxCallsPerTurn: 3,
  maxResultChars: 9_000,
  preview: (a) => `${a.language}: ${String(a.code ?? "").split("\n")[0].slice(0, 70)}`,
  async run(a, ctx) {
    if (!sandboxAvailable()) throw new Error("Code execution is not available in this environment. Solve it another way (calculate tool).");
    const language = a.language === "javascript" ? "javascript" : "python";
    const code = String(a.code ?? "");
    if (!code.trim()) throw new Error("code is required.");
    if (code.length > 30_000) throw new Error("Code is too long (max 30,000 characters).");
    const packages = (Array.isArray(a.packages) ? a.packages : [])
      .map((p) => String(p).trim())
      .filter((p) => /^[A-Za-z0-9_.\-[\]=<>]{1,60}$/.test(p))
      .slice(0, 4);
    if (ctx.serverKey && ctx.consumeQuota) await ctx.consumeQuota("code");
    else if (ctx.serverKey) {
      const r = rateLimit(`code:${ctx.clientId}`, SERVER_KEY_RUNS_PER_DAY, 86400_000);
      if (!r.ok) throw new Error("Daily code-run limit reached on the shared key.");
    }

    const { Sandbox } = await import("@vercel/sandbox");
    const sandbox = await Sandbox.create({
      image: language === "python" ? "vercel/sandbox/python:3.14" : "vercel/sandbox/node:24",
      timeout: 3 * 60_000,
      resources: { vcpus: 1 },
      // Network only while installing packages.
      networkPolicy: packages.length ? "allow-all" : "deny-all",
    });
    try {
      if (packages.length) {
        const install = language === "python"
          ? await sandbox.runCommand({ cmd: "pip", args: ["install", "--quiet", "--disable-pip-version-check", ...packages], signal: ctx.signal })
          : await sandbox.runCommand({ cmd: "npm", args: ["install", "--silent", "--no-audit", "--no-fund", ...packages], signal: ctx.signal });
        if (install.exitCode !== 0) throw new Error(`Installing ${packages.join(", ")} failed: ${(await install.stderr()).slice(0, 500)}`);
        // Cut the network before the user's code runs, so it can't send data out.
        await sandbox.updateNetworkPolicy("deny-all", { signal: ctx.signal });
      }
      const file = language === "python" ? "/tmp/main.py" : "/tmp/main.mjs";
      await sandbox.writeFiles([{ path: file, content: Buffer.from(code) }]);
      await sandbox.runCommand({ cmd: "mkdir", args: ["-p", "/tmp/out"] });
      const started = Date.now();
      const result = await sandbox.runCommand({
        cmd: language === "python" ? "python3" : "node",
        args: [file],
        cwd: "/tmp",
        signal: AbortSignal.any([ctx.signal ?? new AbortController().signal, AbortSignal.timeout(RUN_TIMEOUT_MS)]),
      });
      const [stdout, stderr] = await Promise.all([result.stdout(), result.stderr()]);
      const clip = (s: string) => (s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT)}\n…[output truncated]` : s);

      // Collect files from /tmp/out.
      const images: ProducedImage[] = [];
      const files: ProducedFile[] = [];
      const ls = await sandbox.runCommand({ cmd: "ls", args: ["-1", "/tmp/out"] });
      const names = (await ls.stdout()).split("\n").map((n) => n.trim()).filter((n) => /^[\w.\- ]{1,80}$/.test(n)).slice(0, 6);
      for (const name of names) {
        const buf = await sandbox.readFileToBuffer({ path: `/tmp/out/${name}` });
        if (!buf || buf.length > 8_000_000) continue;
        const ext = name.split(".").pop()?.toLowerCase() ?? "";
        if (["png", "jpg", "jpeg", "webp"].includes(ext)) {
          const sharp = (await import("sharp")).default;
          const meta = await sharp(buf).metadata();
          images.push(await finalizeImageBuffer(ctx, newImageId(), buf, `output of run_code: ${name}`, { width: meta.width ?? 800, height: meta.height ?? 600 }));
        } else {
          files.push({ name, mime: MIME[ext] ?? "application/octet-stream", base64: buf.toString("base64"), size: buf.length });
        }
      }
      const parts = [
        `exit code ${result.exitCode} (${((Date.now() - started) / 1000).toFixed(1)}s)`,
        stdout ? `stdout:\n${clip(stdout)}` : "stdout: (empty — did you print the result?)",
        stderr ? `stderr:\n${clip(stderr)}` : "",
        names.length ? `files returned: ${names.join(", ")}` : "",
      ].filter(Boolean);
      return { text: parts.join("\n"), ...(images.length ? { images } : {}), ...(files.length ? { files } : {}) };
    } finally {
      await sandbox.stop().catch(() => {});
    }
  },
};
