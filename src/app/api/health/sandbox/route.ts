import { sameSecret } from "@/lib/server/pi";
import { NextResponse, type NextRequest } from "next/server";
import { runCodeTool } from "@/lib/tools/runCode";
import type { ToolContext } from "@/lib/agent/types";

export const maxDuration = 120;

/**
 * POST /api/health/sandbox — runs a tiny Python program in Vercel Sandbox to
 * prove run_code works in this deployment. Protected by the media secret
 * (sandboxes are billed), so only the owner can call it.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.ZAMIL_MEDIA_SECRET;
  if (!sameSecret(req.headers.get("x-zamil-secret"), secret)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const ctx: ToolContext = { apiKey: "", baseURL: "", model: "", thinking: "low", imageRefs: new Map(), serverKey: false, clientId: "health", memories: [], emit: () => {}, signal: req.signal };
  const started = Date.now();
  try {
    const r = await runCodeTool.run({ language: "python", code: "import statistics as s, sys\nxs=[12,15,9,17]\nprint('mean', s.mean(xs), 'stdev', round(s.stdev(xs),3), 'py', sys.version.split()[0])" }, ctx);
    return NextResponse.json({ ok: true, ms: Date.now() - started, result: r.text });
  } catch (err) {
    return NextResponse.json({ ok: false, ms: Date.now() - started, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
