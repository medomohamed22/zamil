import { NextResponse, type NextRequest } from "next/server";
import { runProgram } from "@/lib/agent/steps";
import { clientIp, rateLimit } from "@/lib/server/rateLimit";

/** GET /api/health/program — a fixed little program, to prove the program sandbox works in this deployment. */
export async function GET(req: NextRequest) {
  if (!rateLimit(`health:${clientIp(req.headers)}`, 20, 3_600_000).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const started = Date.now();
  try {
    const r = await runProgram("const x = await Promise.all([20, 22].map((n) => tools.echo({ n }))); return x.reduce((a, b) => a + Number(b), 0);", { names: ["echo"], call: async (_n, a) => String(a.n) });
    return NextResponse.json({ ok: r.value === 42, ms: Date.now() - started }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message.slice(0, 200) : "failed" }, { status: 500 });
  }
}
